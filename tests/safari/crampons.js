/*
 * « Crampons » dans le vrai Safari : node tests/safari/crampons.js mac|iphone
 * Quatre missions prises dans le menu et conduites en temps réel par le conducteur simulé (tests/outils/pilote-quad.js) : les trois terrains, la nuit, l’eau, les trois qualités,
 * avec et sans la haute finesse. Puis « Rouler ensemble », avec deux amis simulés et le relais du dépôt, qui tourne ici (il faut « ws »). On regarde ce qu’aucun autre essai ne voit : les programmes de la carte graphique traduits et compilés par Apple, l’image qu’ils donnent
 * (relue dans la carte graphique), la peinture des machines face à leurs fichiers, un vrai doigt sur la pédale, la cadence, la mémoire des processus, une page qui tombe,
 * et ce qui reste une fois revenu au menu ; la première mission se rejoue trois fois de suite sans recharger la page.
 *   GG_PARTIES   des noms de PARTIES, séparés par une espace (défaut : toutes)         GG_SECONDES   conduite par mission (défaut : 30)
 * La cadence est écrite, jamais jugée : c’est celle d’une machine virtuelle, pas d’un téléphone.
 */
'use strict';
const P = require('./pilote.js'), fs = require('fs'), path = require('path'), { monitorEventLoopDelay } = require('perf_hooks'), C = process.env.GG_CAPTURES || path.join(__dirname, 'captures');
const SUR = process.argv[2] || 'mac', SECONDES = +process.env.GG_SECONDES || 30, t0 = Date.now(), sec = () => ((Date.now() - t0) / 1000).toFixed(0) + ' s';
const PARTIES = [
  { nom: 'plateau', mission: 'tour-plateau', qualite: 'auto', fine: false },                      // un premier départ : la qualité que l’appli choisit seule, sans la haute finesse
  { nom: 'riviere', mission: 'remontee', qualite: 'normale', fine: true },                         // le buggy, les gués
  { nom: 'nuit', mission: 'nuit-monges', qualite: 'haute', fine: true },                           // les phares
  { nom: 'mer', mission: 'balcon', qualite: 'eco', fine: false },
  { nom: 'amis', mission: '', qualite: 'normale', fine: false }                                    // « Rouler ensemble »
].filter(p => !process.env.GG_PARTIES || process.env.GG_PARTIES.split(/\s+/).includes(p.nom));
let W, U, ratees = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n); else { ratees++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e).slice(0, 3000) : '')); } return !!c; }
const mem = quoi => { const m = P.memoire(); console.log('    ' + sec() + ', ' + quoi + ' : page ' + m.page + ' Mo, puce ' + m.puce + ' Mo'); return m; };

/* ------------------------------------------------------------------ dans la page */
/* un appui fait par la page, comme le ferait un doigt : sur l’iPhone simulé, la bulle de bienvenue de Safari avale ceux du pilote */
const TOUCHE = sel => {
  const e = typeof sel === 'string' ? document.querySelector(sel) : null; if (!e) throw new Error('rien à toucher : ' + sel); e.scrollIntoView({ block: 'center' });
  const b = e.getBoundingClientRect(), o = { bubbles: true, cancelable: true, composed: true, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2, pointerId: 77, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1 };
  e.dispatchEvent(new PointerEvent('pointerdown', o)); e.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 }))); e.dispatchEvent(new MouseEvent('click', o)); return true;
};
/* les Mac virtuels de GitHub n’accélèrent pas les toiles : rien ne s’y relit, et une image décodée arrive vide à la carte graphique. Une toile « de lecture » vit dans la mémoire du
   processeur, et là tout se relit ; les images y passent, et partent en simples octets. Une machine qui sait dessiner (un vrai Mac, un téléphone) garde les siennes. */
const TOILES = () => {
  const G = HTMLCanvasElement.prototype.getContext; if (G.doux) return 'de lecture';
  const t = document.createElement('canvas'); t.width = t.height = 8; const x = t.getContext('2d'); x.fillRect(0, 0, 8, 8); try { if (x.getImageData(1, 1, 1, 1).data[3] === 255) return 'ordinaires'; } catch (e) { /* une machine virtuelle */ }
  HTMLCanvasElement.prototype.getContext = function (n, o) { return n === '2d' ? G.call(this, n, Object.assign({}, o, { willReadFrequently: true })) : G.apply(this, arguments); }; HTMLCanvasElement.prototype.getContext.doux = true;
  const R = WebGL2RenderingContext.prototype, TAILLE = { texImage2D: [3, 4], texSubImage2D: [4, 5], texImage3D: [3, 4], texSubImage3D: [5, 6] }, CANAUX = { 6403: 1, 33319: 2, 6407: 3, 6408: 4 };
  Object.keys(TAILLE).forEach(k => {
    const f = R[k], T = TAILLE[k]; R[k] = function () {
      const a = [].slice.call(arguments), n = a.length - 1, q = a[n], bitmap = q instanceof ImageBitmap, m = CANAUX[a[n - 2]]; if (!q || !(bitmap || q instanceof HTMLCanvasElement) || a[n - 1] !== this.UNSIGNED_BYTE || !m) return f.apply(this, a);
      const court = n < 7, l = court ? q.width : a[T[0]], h = court ? q.height : a[T[1]]; let c = q; if (!l || !h) return f.apply(this, a);
      if (bitmap) { c = document.createElement('canvas'); c.width = l; c.height = h; c.getContext('2d').drawImage(q, 0, 0); }
      const d = c.getContext('2d').getImageData(0, 0, l, h).data; let o = new Uint8Array(d.buffer); if (m < 4) { o = new Uint8Array(l * h * m); for (let i = 0; i < l * h; i++) for (let j = 0; j < m; j++) o[i * m + j] = d[i * 4 + j]; } if (bitmap) c.width = c.height = 0;
      a[n] = o; if (court) a.splice(T[0], 0, ...(k === 'texImage2D' ? [l, h, 0] : [l, h]));
      const S = [this.UNPACK_FLIP_Y_WEBGL, this.UNPACK_PREMULTIPLY_ALPHA_WEBGL, this.UNPACK_ALIGNMENT], avant = S.map(s => this.getParameter(s)); if (bitmap) { this.pixelStorei(S[0], false); this.pixelStorei(S[1], false); } this.pixelStorei(S[2], 1);
      try { return f.apply(this, a); } finally { S.forEach((s, i) => this.pixelStorei(s, avant[i])); }
    };
  });
  const B = window.createImageBitmap;                                                              // sitôt décodée, une image passe sur une toile, qui la remplace : gardée telle quelle, elle se vide au bout d’un moment
  window.createImageBitmap = async function (q, x, y, l, h, o) {
    const coupe = typeof x === 'number', op = (coupe ? o : x) || {}, im = q instanceof Blob ? await B.call(this, q, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) : q; if (!coupe) { x = y = 0; l = im.width; h = im.height; }
    const c = document.createElement('canvas'); c.width = op.resizeWidth || Math.round(l * (op.resizeHeight || h) / h); c.height = op.resizeHeight || Math.round(h * c.width / l);
    c.getContext('2d').drawImage(im, x, y, l, h, 0, 0, c.width, c.height); if (im !== q) im.close(); c.close = () => { c.width = c.height = 0; }; return c;
  };
  return 'de lecture';
};
/* le long message d’un programme refusé, le pas de chaque image, et, pour une partie en haute finesse, ses fichiers tout de suite, sans attendre que le fond les apporte */
const PREPARE = fine => {
  if (!window.__erreurs) {      // le vrai site n’a pas le script que serveur.js glisse dans la page : ses erreurs sont gardées d’ici, à partir du menu
    const E = window.__erreurs = [], tait = /three\.min\.js" are deprecated|Photo lointaine remise à plus tard/, f = console.error; console.error = function () { const m = [].slice.call(arguments).map(String).join(' '); if (E.length < 200 && !tait.test(m)) E.push('console.error : ' + m.slice(0, 400)); return f.apply(console, arguments); };
    addEventListener('error', e => { E.push('erreur : ' + (e.message || e.target && (e.target.src || e.target.href) || '?') + ' ' + (e.filename || '').split('/').pop() + ':' + (e.lineno || '')); }, true);
    addEventListener('unhandledrejection', e => { E.push('promesse : ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)); });
  }
  window.__longues = []; const dit = console.error; console.error = function () { if (window.__longues.length < 20) window.__longues.push([].slice.call(arguments).map(String).join(' ').slice(0, 9000)); return dit.apply(console, arguments); };
  if (!window.__coupures) {      // chaque image coupée : quand, et ce que la barre disait ; chaque attente de plus d’une demi-seconde après la carte graphique : au-delà d’un certain temps, Safari la croit perdue
    window.__coupures = []; window.__vues = 0; window.__lents = []; const G = HTMLCanvasElement.prototype.getContext, R = WebGL2RenderingContext.prototype;
    ['readPixels', 'getError', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getUniformLocation', 'getActiveUniform', 'checkFramebufferStatus', 'getExtension', 'getParameter', 'finish', 'clientWaitSync', 'getSyncParameter'].forEach(k => {
      const f = R[k]; R[k] = function () { const a = performance.now(), v = f.apply(this, arguments), d = performance.now() - a; if (d > 500 && window.__lents.length < 200) window.__lents.push([new Date().toISOString().slice(11, 23), k + (k === 'readPixels' ? ' ' + arguments[2] + ' × ' + arguments[3] : ''), Math.round(d), (document.querySelector('.sim-voile-etat') || {}).textContent]); return v; };
    });
    HTMLCanvasElement.prototype.getContext = function (n) { const g = G.apply(this, arguments); if (/^webgl/.test(n) && g && !this.__suivi) { this.__suivi = 1; this.addEventListener('webglcontextlost', e => { if (!this.isConnected || !document.getElementById('sim-plein')) return; window.__coupures.push({ quand: new Date().toISOString().slice(11, 23), etape: (document.querySelector('.sim-voile-etat') || {}).textContent, dit: e.statusMessage || '' }); }); } return g; };
  }
  window.__pas = []; let a = 0; requestAnimationFrame(function une(t) { if (a) window.__pas.push(t - a); a = t; requestAnimationFrame(une); });
  if (fine) { const i = setInterval(() => { const Q = window.GG && GG.sim && GG.sim.quadCharge; if (!Q) return; clearInterval(i); const jeu = Q.jeu; Q.jeu = c => jeu(Object.assign({}, c, { hd: true })); }, 5); }
  return 1;
};
const RELEVE = () => {
  const j = GG.sim.test && GG.sim.test.jeu && GG.sim.test.jeu(); if (!j) return null; const r = j.e.renderer, g = r.getContext(), e = GG.sim.test.etat(), q = window.__pas.splice(0).sort((a, b) => a - b), c = p => q.length ? +q[Math.min(q.length - 1, Math.floor(q.length * p))].toFixed(1) : 0, d = {};
  for (const k in j.mesure) d[k] = +j.mesure[k].toFixed(2);
  return { phase: j.phase, x: e.x, z: e.z, vitesse: Math.round(e.vitesse * 3.6), passage: e.mission && e.mission.passage + ' sur ' + e.mission.passages, dessin: g.drawingBufferWidth + ' × ' + g.drawingBufferHeight, echelle: +j.e.echelle.toFixed(2), qualite: j.e.qualite, images: q.length,
    pas: { median: c(0.5), lent: c(0.95), pire: c(1) }, appels: e.appels, triangles: e.triangles, programmes: e.programmes, textures: e.textures, mo: Math.round(e.megaoctets), ombres: j.D && j.D.uniformes.uFixeR.value.w ? 'd’une carte' : 'calculées', feuilles: j.n && j.n.stats().serre ? 'serrées' : 'ordinaires', mesure: d, fautes: g.getError(), perdu: g.isContextLost() };
};
/* les programmes que la carte graphique n’a pas voulus, ou sur lesquels elle a quelque chose à dire */
const PROGRAMMES = () => { const r = GG.sim.test.jeu().e.renderer, g = r.getContext(); return r.info.programs.map(p => ({ nom: (p.name || '') + ' ' + (p.type || ''), lie: !!g.getProgramParameter(p.program, g.LINK_STATUS), dit: (g.getProgramInfoLog(p.program) || '').trim().slice(0, 1500) })).filter(p => !p.lie || p.dit); };
/* l’image du jeu, relue dans la carte graphique sitôt dessinée : sur l’image du pilote, elle peut manquer */
const VUE = () => {
  const j = GG.sim.test.jeu(), g = j.e.renderer.getContext(); j.dessiner(0);
  const l = g.drawingBufferWidth, h = g.drawingBufferHeight, f = g.getParameter(g.READ_FRAMEBUFFER_BINDING), b = g.getParameter(g.PIXEL_PACK_BUFFER_BINDING), p = new Uint8Array(l * h * 4);
  g.bindFramebuffer(g.READ_FRAMEBUFFER, null); g.bindBuffer(g.PIXEL_PACK_BUFFER, null); g.readPixels(0, 0, l, h, g.RGBA, g.UNSIGNED_BYTE, p); g.bindFramebuffer(g.READ_FRAMEBUFFER, f); g.bindBuffer(g.PIXEL_PACK_BUFFER, b);
  const t = document.createElement('canvas'), x = (t.width = l, t.height = h, t.getContext('2d', { willReadFrequently: true })), d = x.createImageData(l, h), teintes = new Set(), s = [0, 0, 0], tous = Math.max(1, Math.floor(l * h / 20000)) * 4;
  for (let y = 0; y < h; y++) d.data.set(p.subarray((h - 1 - y) * l * 4, (h - y) * l * 4), y * l * 4);
  for (let i = 0; i < d.data.length; i += 4) { d.data[i + 3] = 255; s[0] += d.data[i]; s[1] += d.data[i + 1]; s[2] += d.data[i + 2]; if (i % tous === 0) teintes.add((d.data[i] >> 3) << 10 | (d.data[i + 1] >> 3) << 5 | d.data[i + 2] >> 3); }
  x.putImageData(d, 0, 0); return { l, h, teintes: teintes.size, ton: s.map(v => Math.round(v / l / h)).join('.'), fautes: g.getError(), image: t.toDataURL('image/jpeg', 0.86).split(',')[1] };
};

/* la peinture de chaque machine et de chaque pilote, relue dans la carte graphique, face au fichier lu par le processeur : l’écart moyen des trois couleurs, sur 255 */
const PEINTURES = async () => {
  const r = GG.sim.test.jeu().e.renderer, l = [], cote = 64, cible = new THREE.WebGLRenderTarget(cote, cote, { depthBuffer: false }), geo = new THREE.BufferGeometry(), lu = new Uint8Array(cote * cote * 4), avant = r.getRenderTarget(), efface = r.autoClear;
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: null } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: 'in vec3 position; void main() { gl_Position = vec4( position, 1.0 ); }',
    fragmentShader: 'precision highp float; uniform highp sampler2D t; out vec4 c; void main() { vec3 q = textureLod( t, gl_FragCoord.xy / 64.0, 3.0 ).rgb; c = vec4( mix( q * 12.92, 1.055 * pow( max( q, 1e-5 ), vec3( 0.41666 ) ) - 0.055, step( 0.0031308, q ) ), 1.0 ); }' }), m = new THREE.Mesh(geo, mat); m.frustumCulled = false;
  const relit = t => { mat.uniforms.t.value = t; r.autoClear = true; r.setRenderTarget(cible); r.render(m, new THREE.Camera()); r.readRenderTargetPixels(cible, 0, 0, cote, cote, lu); r.setRenderTarget(avant); r.autoClear = efface; };
  for (const V of GG.sim.quadModeles.interne.reserves) for (const k in V.table) {
    const R = V.table[k]; if (!R.u.coul.value) continue; relit(R.u.coul.value);
    const i = await createImageBitmap(await (await fetch('data/quad/vehicules/' + R.nom + '-couleur.webp')).blob()), c = document.createElement('canvas'); c.width = c.height = cote; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, cote, cote); const d = x.getImageData(0, 0, cote, cote).data;
    const e = [0, 0, 0], a = [0, 0, 0], b = [0, 0, 0]; for (let q = 0; q < d.length; q += 4) for (let j = 0; j < 3; j++) { e[j] += Math.abs(d[q + j] - lu[q + j]); a[j] += d[q + j]; b[j] += lu[q + j]; }
    const n = v => v.map(q => Math.round(q / cote / cote)), p = { nom: k, fine: !!R.fin, serree: !!R.couches, ecart: Math.max(...n(e)), fichier: n(a).join('.'), carte: n(b).join('.') }; l.push(p);
    if (p.ecart >= 14) {      // perdue : la même image, envoyée maintenant par le même moteur, arrive-t-elle ?
      const t = new THREE.Texture(await createImageBitmap(await (await fetch('data/quad/vehicules/' + R.nom + '-couleur.webp')).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; r.initTexture(t); relit(t); t.dispose();
      const s = [0, 0, 0]; for (let q = 0; q < lu.length; q += 4) for (let j = 0; j < 3; j++) s[j] += lu[q + j]; p.renvoyee = n(s).join('.');
    }
  }
  cible.dispose(); geo.dispose(); mat.dispose(); return l;
};

/* ce que le système a écrit autour de l’instant où l’image s’est coupée (hh:mm:ss) : la page et la puce de WebKit, une ligne de chaque sorte */
function journal(quand) {
  const h = new Date(new Date().toISOString().slice(0, 11) + quand + 'Z').getTime(), l = d => { const q = new Date(h + d * 1000), z = n => String(n).padStart(2, '0'); return q.getFullYear() + '-' + z(q.getMonth() + 1) + '-' + z(q.getDate()) + ' ' + z(q.getHours()) + ':' + z(q.getMinutes()) + ':' + z(q.getSeconds()); };
  const t = P.sh((W.telephone ? 'xcrun simctl spawn ' + W.telephone.id + ' ' : '') + "log show --start '" + l(-45) + "' --end '" + l(4) + "' --info --debug --style compact --predicate 'process CONTAINS \"WebKit\" OR process == \"MobileSafari\" OR process == \"Safari\"' 2>&1 | tail -c 50000000", 280000);
  fs.mkdirSync(C, { recursive: true }); fs.writeFileSync(path.join(C, 'journal-' + quand.replace(/\W/g, '') + '.txt'), t); const vus = {};
  const u = t.split('\n').filter(x => /lost|time.?out|timed|unrespons|terminat|\bexit|crash|kill|abort|error|fault|fail|invalid|hang|jetsam|memory|command buffer/i.test(x) && !/CFNetwork|CloudKit|cloudkit|NSURL|Compilation (BEGIN|SUCCESS)|networkd|nw_|libsystem_info/.test(x)).filter(x => { const k = x.replace(/^\S+ \S+ /, '').replace(/0x[0-9a-f]+|\d+/g, '#').slice(0, 160); vus[k] = (vus[k] || 0) + 1; return vus[k] < 3; });
  console.log('    le journal, ' + t.split('\n').length + ' lignes, dont ' + u.length + ' à lire :'); u.slice(-70).forEach(x => console.log('      ' + x.slice(0, 330)));
}

/* ------------------------------------------------------------------ le joueur */
const clique = async (sel, delai) => { await W.attends(s => !!document.querySelector(s), delai || 60000, sel); await P.attends(900); return W.ev(TOUCHE, sel); };        // un écran qui vient d’arriver refuse un appui trop prompt
/* sur un iPhone neuf, Safari montre une bulle d’aide par-dessus la page : elle couvre la pédale et avale les doigts. On touche sa croix ; un voile reçoit le doigt s’il n’y a pas de bulle */
async function bulle() {
  for (let k = 0; k < 3; k++) {
    const l = await W.ev(() => { let v = document.getElementById('essai-voile'); if (!v) { v = document.body.appendChild(document.createElement('div')); v.id = 'essai-voile'; v.style.cssText = 'position:fixed;inset:0;z-index:2147483647'; v.addEventListener('pointerdown', () => { v.touche = 1; }); } v.touche = 0; return innerWidth; });
    await W.vraiDoigt(l - 97, 174, 120); await P.attends(1500); if (await W.ev(() => document.getElementById('essai-voile').touche === 1)) break;
  }
  await W.ev(() => { document.getElementById('essai-voile').remove(); return 1; });
}
const debout = async () => { if (await W.ev(() => window.__vie) !== 'debout') throw new Error('LA PAGE A ÉTÉ RECHARGÉE'); };
async function menu(p) {
  await W.va(U);
  await W.attends(() => !!(window.GG && GG.byId && GG.byId.quad), 60000);
  await W.ev((id, qualite, finesse) => {
    const g = GG.byId.quad, q = { m: {}, ouverts: {}, sorties: 5, km: 3, vus: { 'suite-non': 1, 'prise-en-main': 1, pedales: 1, reculer: 1, roue: 1 }, reglages: { commande: 'doigt', qualite, finesse, son: 0.8 } };
    g.MISSIONS.forEach(m => { if (m.id !== id) q.m[m.id] = { e: [1, 1, 1], s: 1, t: 100, n: 1 }; }); g.CHAPITRES.forEach(c => { q.ouverts[c.id] = 1; }); localStorage.setItem('gg-quad', JSON.stringify(q)); return 1;
  }, p.mission, p.qualite, p.fine ? 'haute' : 'essentielle');
  if (p.relais) await W.ev(u => { localStorage.setItem('gg-relais', u); localStorage.setItem('gg-profil', JSON.stringify({ nom: 'Papa', av: 0, teinte: 0 })); return 1; }, p.relais);
  await W.va(U);
  for (let i = 1; ; i++) {                                                                         // la première visite installe le service worker, et la page peut se recharger d’elle-même : on retape alors la tuile
    await W.attends(() => [...document.querySelectorAll('.game-tile[data-g="quad"]')].some(e => e.getBoundingClientRect().width > 0), 90000); await P.attends(i === 1 ? 3000 : 800);
    await W.ev(() => { window.__vie = 'debout'; [...document.querySelectorAll('.game-tile[data-g="quad"]')].find(e => e.getBoundingClientRect().width > 0).click(); return 1; });
    try { await W.attends(() => window.__vie === 'debout' && !!document.querySelector('.qd .qd-go'), 15000); break; } catch (e) { if (i > 5) throw new Error('le menu ne s’ouvre pas'); }
  }
  p.toiles = await W.ev(TOILES); await W.ev(PREPARE, p.fine);
}
/* GG_FREIN : autant de tâches sans fin pendant que la partie s’ouvre, pour jouer un téléphone lent (crampons_lent.js) */
let freins = []; const freine = oui => { freins.forEach(x => x.kill('SIGKILL')); freins = []; for (let i = 0; oui && i < +(process.env.GG_FREIN || 0); i++) freins.push(require('child_process').spawn('yes', [], { stdio: 'ignore' })); }; process.on('exit', () => freine(false));
/* du menu à la piste, en acceptant le téléchargement */
async function part(p) {
  const libre = s => W.ev(s => !!document.querySelector(s), s), chapitre = await W.ev(id => GG.byId.quad.MISSIONS.find(m => m.id === id).chapitre, p.mission);
  if (!await libre('.o-fiche .qd-go')) {      // d’une mission que l’on quitte, le menu rouvre la fiche
    await clique('[data-a="onglet"][data-v="missions"]'); await P.attends(500);
    if (!await libre('[data-a="fiche"][data-v="' + p.mission + '"]')) await clique('[data-a="chapitre"][data-v="' + chapitre + '"]');
    await clique('[data-a="fiche"][data-v="' + p.mission + '"]');
  }
  await clique('.o-fiche .qd-go'); const a = Date.now();
  await W.attends(() => !!document.querySelector('.o-prep [data-a="telecharger"]:enabled, .o-prep [data-a="partir-pret"]:enabled, #sim-plein, .qd-erreur'), 120000);
  if (await libre('.o-prep [data-a="telecharger"]:enabled')) { await clique('.o-prep [data-a="telecharger"]'); await W.attends(() => !!document.querySelector('.o-prep [data-a="partir-pret"]:enabled, #sim-plein, .qd-erreur'), 240000); }
  p.telecharge = Date.now() - a; if (await libre('.o-prep [data-a="partir-pret"]:enabled')) await clique('.o-prep [data-a="partir-pret"]'); const b = Date.now(); freine(true);
  for (let k = 0; ; k++) {
    const r = await W.attends(() => { if (document.querySelector('.qd-erreur')) throw new Error('le menu dit : ' + document.querySelector('.qd-erreur').textContent); if (window.__coupures.length > window.__vues) return 'coupee'; const T = window.GG.sim && GG.sim.test, j = T && T.jeu && T.jeu(); return !!j && (j.phase === 'route' || j.phase === 'expose') && 'prete'; }, process.env.GG_FREIN ? 900000 : 280000); if (r === 'prete') break;
    await P.attends(3000); const x = await W.ev(() => { window.__vues = window.__coupures.length; const b = [...document.querySelectorAll('.sim-panneau button')].find(b => b.textContent === 'Réessayer'), d = (document.querySelector('.sim-panneau') || {}).textContent; if (b) b.click(); return [window.__coupures[window.__vues - 1], d, !!b]; });
    check('l’image tient pendant le chargement', false, x); journal(x[0].quand); if (!x[2] || k > 2) throw new Error('l’image coupée ne revient pas');
  }
  freine(false); p.ouvre = Date.now() - b; const l = await W.ev(() => window.__lents.splice(0)); if (l.length) console.log('    longues attentes : ' + l.map(q => q[0] + ' ' + q[1] + ', ' + q[2] + ' ms, « ' + q[3] + ' »').join(' ; ').slice(0, 4000));
  if (await libre('.qj-depart button')) await clique('.qj-depart button'); await W.attends(() => GG.sim.test.jeu().phase === 'route', 30000);
}
async function photo(p, nom) {
  const d = await W.ev(VUE), f = path.join(C, p.nom + '-' + nom + '.jpg'); fs.mkdirSync(C, { recursive: true }); fs.writeFileSync(f, Buffer.from(d.image, 'base64'));
  check(nom + ' : une vraie image (' + d.l + ' × ' + d.h + ', ' + d.teintes + ' teintes, ton moyen ' + d.ton + '), sans faute de la carte graphique', d.teintes > 100 && !d.fautes, { teintes: d.teintes, fautes: d.fautes });
}
async function quitte(menu, mot) {
  await clique('.sim-cmd [data-id="pause"]'); await W.attends(() => !!document.querySelector('.qj-pause'), 20000); await P.attends(900);
  await W.ev(mot => { const l = [...document.querySelectorAll('.qj-pause button')], b = l.find(b => b.textContent.indexOf(mot) >= 0); if (!b) throw new Error('pas de « ' + mot + ' » : ' + l.map(b => b.textContent)); b.id = 'essai-quitter'; return 1; }, mot || 'Quitter'); await clique('#essai-quitter');
  await P.attends(600); if (await W.ev(() => !!document.querySelector('.qj-pause .bas [data-a="terminer"]'))) await clique('.qj-pause .bas [data-a="terminer"]');      // « Il faudra repartir du début » : on confirme
  menu = menu || '.qd .qd-go'; await W.attends(menu => !document.getElementById('sim-plein') && !!document.querySelector(menu), 40000, menu); await P.attends(4000); await debout(); await W.ev(() => { window.__pilote = null; return 1; });
}
/* en temps réel, le conducteur simulé au guidon */
async function roule(p, s, quoi) {
  await W.ev(() => { const j = GG.sim.test.jeu(); if (!window.__pilote) { window.__pilote = new PiloteQuad(j.M, j.S, j.moi.v); GG.sim.test.commander(dt => window.__pilote.agir(dt)); } j.mesurer = true; window.__pas.length = 0; return 1; });
  const a = Date.now(); while (Date.now() - a < s * 1000) { await P.attends(2000); await debout(); }
  const r = await W.ev(RELEVE), n = (Date.now() - a) / 1000; if (!r) throw new Error('la partie s’est arrêtée'); console.log('    ' + sec() + ', ' + quoi + ' : ' + (r.images / n).toFixed(0) + ' images/s, ' + JSON.stringify(r)); return r;
}
/* un vrai doigt, posé au milieu de la pédale puis tout en haut : où la page le reçoit, ce que la machine en fait, et la pédale qui remonte quand il se lève. Tout ce que la page entend du doigt est noté, à la milliseconde */
async function pouce() {
  await W.ev(() => {
    if (window.__doigts) return 1; const D = window.__doigts = []; D.dit = (k, v) => { if (D.length < 400) D.push([Math.round(performance.now()), k, v]); };
    ['pointerdown', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture', 'touchstart', 'touchend', 'touchcancel', 'contextmenu', 'blur'].forEach(k => addEventListener(k, e => D.dit(k, e.touches ? e.touches.length + ' posé(s)' : e.pointerId === undefined ? '' : 'n° ' + e.pointerId), true));
    addEventListener('pointerdown', e => { const p = window.__pouce; if (!p.clos) p.recu.push([Math.round(e.clientX), Math.round(e.clientY), e.pointerType]); }, true);
    ['pointerup', 'pointercancel'].forEach(k => addEventListener(k, () => { const p = window.__pouce; if (p.recu.length) p.quand = performance.now(); }, true)); return 1;      // le lever d’avant, s’il arrive en retard, n’est pas le nôtre
  });
  const l = []; for (const k of [0.5, 0.06]) {
    const r = await W.ev(k => {
      const r = document.querySelector('.sim-pedale.gaz').getBoundingClientRect(), p = window.__pouce = { gaz: 0, fin: 1, recu: [], quand: 0, lache: null, pas: 0 }; let vu = 0;
      GG.sim.test.commander((dt, j) => { p.pas++; if (j.gaz > p.gaz) p.gaz = j.gaz; p.fin = j.gaz; if (!j.gaz !== !vu) window.__doigts.dit('gaz', +j.gaz.toFixed(2)); vu = j.gaz; if (p.quand && !j.gaz && p.lache === null) p.lache = Math.round(performance.now() - p.quand); return { direction: 0, gaz: 0, freins: 0 }; });
      window.__doigts.dit('--- le pilote pose le doigt', ''); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height * k)];
    }, k);
    const lache = () => W.attends(() => window.__pouce.fin === 0, 4000).then(() => true, () => false);
    await W.vraiDoigt(r[0], r[1], 700); await W.ev(() => { window.__doigts.dit('--- le pilote l’a levé', ''); return 1; }); await P.attends(500);
    if (!await lache() && W.telephone && !await W.ev(() => window.__pouce.quand)) {      // le pilote de l’iPhone simulé garde parfois le lever pour lui, et ne le livre qu’au geste suivant : on touche le ciel, loin des boutons
      await W.ev(() => { window.__pouce.clos = true; window.__doigts.dit('--- pas de lever : le pilote touche ailleurs', ''); return 1; }); await W.vraiDoigt(...await W.ev(() => [Math.round(innerWidth * 0.5), Math.round(innerHeight * 0.3)]), 60); await lache();
    }
    l.push(Object.assign({ pose: r }, await W.ev(() => window.__pouce)));
  }
  await W.ev(() => { GG.sim.test.commander(null); return 1; });
  if (!check('un vrai doigt sur la pédale : ' + l.map(q => q.gaz.toFixed(2)).join(' au milieu, ') + ' en haut, plus rien ' + l.map(q => q.lache).join(' et ') + ' ms après qu’il se lève', l.every(q => q.recu.length === 1 && Math.hypot(q.recu[0][0] - q.pose[0], q.recu[0][1] - q.pose[1]) < 3 && q.fin === 0) && l[0].gaz > 0.4 && l[0].gaz < 0.7 && l[1].gaz > 0.95, l) || W.telephone) {
    const d = await W.ev(() => window.__doigts.splice(0)), z = d.length ? d[0][0] : 0; console.log('    le doigt, vu par la page : ' + d.map(q => (q[0] - z) + ' ' + q[1] + (q[2] === '' ? '' : ' ' + q[2])).join(' ; ').slice(0, 5000));
  }
}
async function joue(p) {
  console.log('--- ' + p.mission + ', qualité ' + p.qualite + (p.fine ? ', haute finesse' : '') + ' ---');
  await menu(p); if (p === PARTIES[0]) { if (SUR === 'iphone') await bulle(); await W.image(path.join(C, 'menu.png')); mem('menu'); }
  await part(p); console.log('    ' + sec() + ', toiles ' + p.toiles + ', téléchargement ' + (p.telecharge / 1000).toFixed(1) + ' s, ouverture ' + (p.ouvre / 1000).toFixed(1) + ' s');
  await W.evp(() => new Promise((ok, non) => { if (window.PiloteQuad) return ok(1); const s = document.createElement('script'); s.src = 'tests/outils/pilote-quad.js'; s.onload = () => ok(1); s.onerror = () => non(new Error('le conducteur simulé ne se charge pas')); document.head.appendChild(s); }));
  const d = await W.ev(RELEVE); await photo(p, 'depart'); const c = await W.evp(PEINTURES);
  check('la peinture des machines et des pilotes arrive entière : ' + c.map(q => q.nom + (q.fine ? ' (fine)' : q.serree ? ' (serrée)' : '') + ' à ' + q.ecart + ' près').join(', '), c.length > 1 && c.every(q => q.ecart < 14), c);
  if (p.fine) {      // l’essai du jeu : cette carte graphique rend-elle de vraies images ASTC ?
    const oui = await W.ev(() => GG.sim.quadImages.gere(THREE, GG.sim.test.jeu().e.renderer));
    if (oui || !W.telephone) check('la haute finesse est prise : ' + c.filter(q => q.fine).map(q => q.nom).join(', '), oui && c.every(q => q.fine), c); else console.log('    cet iPhone simulé rend mal les vraies images ASTC : le jeu s’en aperçoit, et garde les images de base');
  }
  if (p === PARTIES[0]) await pouce();
  const r = await roule(p, SECONDES / 2, 'en poursuite'); await photo(p, 'poursuite'); await W.image(path.join(C, p.nom + '-ecran.png')); const m = mem('en route');
  await W.ev(() => GG.sim.test.camera('pilote')); const q = await roule(p, SECONDES / 2, 'vue du pilote'); await photo(p, 'pilote');
  await W.ev(() => GG.sim.test.camera('franchir')); await P.attends(2500); await photo(p, 'franchir'); await W.ev(() => GG.sim.test.camera('poursuite'));
  const x = await W.ev(PROGRAMMES), l = await W.ev(() => window.__longues.splice(0)), e = await W.ev(() => window.__erreurs.splice(0));
  check('la machine roule (' + Math.round(Math.hypot(q.x - d.x, q.z - d.z)) + ' m du départ, porte ' + q.passage + ')', Math.hypot(q.x - d.x, q.z - d.z) > 15, [d, q]);
  check('la carte graphique d’Apple prend les ' + r.programmes + ' programmes sans un mot', !x.length && !l.length && !r.fautes && !q.fautes && !r.perdu && !q.perdu, { programmes: x, messages: l, fautes: [r.fautes, q.fautes, r.perdu, q.perdu] });
  check('aucune erreur dans la page', !e.some(t => /^(erreur|promesse|console\.error)/.test(t)), e); e.forEach(t => console.log('    dit : ' + t.slice(0, 400)));
  await quitte(); const f = mem('rentré au menu'); check('revenu au menu, le jeu a rendu ses toiles', await W.ev(() => !document.querySelector('canvas'))); p.memoire = [m.page, f.page];
  if (p !== PARTIES[0]) return;
  const suite = [f.page]; for (let k = 2; k < 4; k++) { await part(p); await P.attends(8000); await debout(); await quitte(); suite.push(mem('rentré au menu, sortie ' + k).page); }
  check('trois sorties sans recharger la page : la mémoire ne monte pas (' + suite.join(' → ') + ' Mo)', suite[2] < suite[0] + 150, suite);
}

/* « Rouler ensemble » : la page reçoit Léa au salon et l’on part ; puis Papi l’invite chez lui par un lien. Les amis sont simulés sous Node (tests/outils/amis-quad.js), et le relais est celui
   du dépôt, qui tourne ici, avec « ws » ; jamais celui de l’appli, qui sert à toute une famille : une page qui en chercherait un autre serait arrêtée net */
async function ensemble(p) {
  console.log('--- rouler ensemble, qualité ' + p.qualite + ' ---');
  if (/^https:/.test(U)) { console.log('    le vrai site est en https, le relais d’ici ne l’est pas : « Rouler ensemble » ne se joue que sur le serveur d’ici'); return; }
  const A = require('../outils/amis-quad.js'), relais = await A.relais(), lit = (m, s, d) => W.attends((m, s) => { const e = document.querySelector(s); return !!e && new RegExp(m).test(e.innerText.replace(/\s+/g, ' ')); }, d || 120000, m, s), texte = s => W.ev(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').slice(0, 300) : ''; }, s);
  /* le courrier : chaque état de machine qui part ou qui arrive, et quand ; la page et l’ami vivent sur le même ordinateur, à la même heure */
  const facteur = (l, sens, d) => { if (l.length < 6000 && String(d).indexOf('"t":"e"') > 0) { const e = JSON.parse(d).d.e; l.push([sens, Date.now(), Array.isArray(e) ? e[e.length - 1] : e]); } };
  const garde = () => W.ev((u, facteur) => {
    const S = window.WebSocket, note = (0, eval)('(' + facteur + ')'); window.__autres = []; window.__courrier = [];
    window.WebSocket = class extends S { constructor(v, q) { if (String(v).indexOf(u) !== 0) { window.__autres.push(String(v)); throw new Error('relais interdit pendant les essais : ' + v); } super(v, q); this.addEventListener('message', e => note(window.__courrier, 'recu', e.data)); } send(d) { note(window.__courrier, 'envoye', d); super.send(d); } };
    let a = performance.now(); window.__lente = 0; setInterval(() => { const b = performance.now(); window.__lente = Math.max(window.__lente, b - a - 50); a = b; }, 50); return 1;
  }, relais.url, String(facteur));
  /* de l’un à l’autre : ce que met une nouvelle (ms ; d’ordinaire, neuf fois sur dix, au pire), et le plus long silence, chez qui écrit puis chez qui lit */
  const trajet = (l, m, a, b) => {
    const part = l.filter(q => q[0] === 'envoye' && q[1] >= a && q[1] <= b), vient = m.filter(q => q[0] === 'recu' && q[1] >= a && q[1] <= b), quand = new Map(part.map(q => [q[2], q[1]])), d = vient.filter(q => quand.has(q[2])).map(q => q[1] - quand.get(q[2])).sort((x, y) => x - y);
    const trou = k => { let s = 0; for (let i = 1; i < k.length; i++) s = Math.max(s, k[i][1] - k[i - 1][1]); return s; }, c = k => d.length ? d[Math.min(d.length - 1, Math.floor(d.length * k))] : -1; return { partis: part.length, arrives: d.length, met: [c(0.5), c(0.9), c(1)], silence: [trou(part), trou(vient)] };
  };
  const AMI = n => { const P = GG.sim.test.jeu(), a = P && P.ens && P.ens.etat().amis.find(q => q.nom === n), v = P && P.moi.v; return a ? { visible: a.visible, present: +a.present.toFixed(2), distance: +a.distance.toFixed(1), x: a.x, z: a.z, nom: +a.nom_vu.toFixed(2), modele: a.modele, moi: [v.x, v.z] } : null; };
  const ouverte = () => W.attends(() => { const P = window.GG.sim && GG.sim.test && GG.sim.test.jeu && GG.sim.test.jeu(); return !!P && P.phase === 'route' && !P.fige && !!P.ens; }, 280000), pret = async () => { if (await W.ev(() => !!document.querySelector('[data-a="s-pret"]'))) await clique('[data-a="s-pret"]'); };
  /* l’ami part douze mètres devant moi et suit la piste ; je le suis ; de chaque côté, où l’on voit l’autre et où il est : à 6 m/s, une image de retard et le trajet des nouvelles,
     mesuré (sur un Mac débordé, elles mettent une seconde).
     La page répond à un moment que l’on ignore, entre la demande et la réponse (un iPhone simulé met jusqu’à une demi-seconde) : on compare donc au chemin fait entre les deux */
  const ecart = (x, z, a, b) => { const u = b[0] - a[0], v = b[1] - a[1], l = u * u + v * v, k = l ? Math.max(0, Math.min(1, ((x - a[0]) * u + (z - a[1]) * v) / l)) : 0; return Math.hypot(x - a[0] - k * u, z - a[1] - k * v); };
  const roulent = async (ami, nom) => {
    const e = await W.ev(() => { const v = GG.sim.test.jeu().moi.v; return [v.x, v.z, v.cap]; }), c = ami.S.pistePres(e[0], e[1], 80, {}), k = Math.cos((c.cap - e[2]) * Math.PI / 180) < 0 ? -1 : 1, q = ami.S.surPiste(c.piste, c.s + k * 12, {}); ami.poser(q.x, q.z, (q.cap + (k > 0 ? 0 : 180)) % 360).fait('piste', 6).tourne().entre();
    await W.attends(n => { const P = GG.sim.test.jeu(), a = P.ens.etat().amis.find(q => q.nom === n); return !!a && a.visible && a.present > 0.95; }, 60000, nom);
    await W.ev(() => { GG.sim.test.commander((dt, j, m) => { const S = GG.sim.test.jeu().S, r = S.pistePres(m.x, m.z, 60, {}); if (!r) return { direction: 0, gaz: 0, freins: 0.5 }; const k = Math.cos((r.cap - m.cap) * Math.PI / 180) < 0 ? -1 : 1, q = S.surPiste(r.piste, r.s + k * (4 + Math.abs(m.vitesse) * 0.7), {}), a = ((Math.atan2(q.x - m.x, m.z - q.z) * 180 / Math.PI - m.cap) % 360 + 540) % 360 - 180; return { direction: Math.max(-1, Math.min(1, a / 25)), gaz: m.vitesse < 5 ? 0.7 : 0.1, freins: m.vitesse > 6.5 ? 0.4 : 0 }; }); window.__pas.length = 0; window.__courrier.length = window.__lente = 0; return 1; });
    const lettres = [], debut = Date.now(), lui = monitorEventLoopDelay({ resolution: 10 }); ami.courrier = (sens, d) => facteur(lettres, sens, d); lui.enable();
    const loin = [], elle = [], la = [], ou = () => { const h = ami.vus[Object.keys(ami.vus)[0]]; return [[ami.v.x, ami.v.z], h ? [h.x, h.z] : null]; }; for (let i = 0; i < SECONDES; i++) { await P.attends(700); await debout(); const b = ou(), a = await W.ev(AMI, nom), d = ou(); if (!a) throw new Error(nom + ' n’est plus là'); la.push(a.present); loin.push(ecart(a.x, a.z, b[0], d[0])); if (b[1] && d[1]) elle.push(ecart(a.moi[0], a.moi[1], b[1], d[1])); }
    const fin = Date.now(), [page, lente] = await W.ev(() => [window.__courrier.splice(0), Math.round(window.__lente)]); lui.disable(); ami.courrier = null; const vers = trajet(lettres, page, debut, fin), retour = trajet(page, lettres, debut, fin), dit = q => q.arrives + ' nouvelles sur ' + q.partis + ', ' + q.met.join(', ') + ' ms, silence ' + q.silence.join(' et ') + ' ms';
    console.log('    le courrier, ' + nom + ' → la page : ' + dit(vers) + ' ; la page → ' + nom + ' : ' + dit(retour) + ' ; au pire, ' + nom + ' en retard de ' + Math.round(lui.max / 1e6) + ' ms, la page de ' + lente + ' ms');
    const x = await W.ev(AMI, nom), r = await W.ev(RELEVE), m = l => +l.sort((a, b) => a - b)[Math.floor(l.length * 0.9)].toFixed(1), v = [m(loin), elle.length ? m(elle) : -1], permis = q => +(3 + 6 * (Math.min(1, Math.max(0.2, q.met[1] / 1000)) + r.pas.lent / 1000)).toFixed(1), sur = la.filter(k => k > 0.95).length; console.log('    ' + sec() + ', avec ' + nom + ' : ' + JSON.stringify(r)); await photo(p, nom === 'Léa' ? 'lea' : 'papi');
    /* permis : à 6 m/s, une image de retard et le trajet des nouvelles, 200 ms ou ce qu’on vient de lui mesurer (un iPhone simulé essoufflé en a mis 728, neuf fois sur dix : 4,8 m) */
    /* bien là tout du long, et pas seulement au dernier regard : quand ses nouvelles tardent trop, il s’efface et reparaît à sa place, ce qu’un iPhone simulé essoufflé fait voir une fois ou deux */
    check(nom + ' roule avec moi : bien là ' + sur + ' fois sur ' + la.length + ', vu à ' + v[0] + ' m de sa vraie place, il me voit à ' + v[1] + ' m de la mienne', sur >= 0.8 * la.length && v[0] < permis(vers) && v[1] >= 0 && v[1] < permis(retour), [x, la, permis(vers), permis(retour), loin, elle]); return r;
  };
  try {
    p.relais = relais.url; await menu(p); await garde(); await clique('[data-a="ensemble"]'); await clique('[data-a="s-creer"]'); await lit('[A-Z]', '.qd-code'); await W.image(path.join(C, 'salon.png'));
    const lea = await A.ami({ code: (await texte('.qd-code')).replace(/\s/g, ''), nom: 'Léa', vehicule: 'sauterelle', couleur: '#2f7fd0' }); await clique('[data-a="s-regle"][data-c="carte"][data-v="barnabe"]'); await clique('[data-a="s-regle"][data-c="jeu"][data-v="balade"]'); await lit('Léa', '.o-salon');
    if (/Télécharger/.test(await texte('.qd-bas'))) await pret(); await lit('En route', '.qd-bas', 240000); await clique('[data-a="s-partir"]'); const parti = await A.jusque(() => lea.E.sortie === 1, 60); await lea.terrain('barnabe'); await ouverte();
    check('je reçois : « En route » ouvre la partie, et Léa reçoit le départ', parti); await W.evp(() => 1); await roulent(lea, 'Léa'); const m = mem('à deux'); await quitte('.o-salon', 'Au salon'); await lit('Léa', '.o-salon'); lea.part(); p.memoire = [m.page, mem('rentré au menu').page];

    const papi = await A.ami({ role: 'h', nom: 'Papi', vehicule: 'tarasque', couleur: '#e0a020', reglages: { carte: 'barnabe', heure: 10, meteo: 'beau', jeu: 'balade', parcours: '', depart: 'lune' } });
    await W.va(U + '?jeu=quad&de=Papi#c=' + papi.E.code); await W.attends(() => !!document.querySelector('.o-rejoindre .qd-main'), 90000); await W.ev(() => { window.__vie = 'debout'; return 1; }); await garde(); await W.ev(TOILES); await W.ev(PREPARE, false); await W.image(path.join(C, 'invite.png'));
    await clique('[data-a="s-rejoindre"]'); await lit('Papi', '.o-salon'); await P.attends(1500); await pret(); check('un lien m’invite chez Papi : il me voit prêt', await A.jusque(() => papi.E.joueurs.some(j => !j.moi && j.pret), 120), papi.E.joueurs);
    await papi.terrain('barnabe'); papi.E.partir(); await ouverte(); await roulent(papi, 'Papi'); await quitte('.o-salon', 'Au salon');
    const e = await W.ev(() => window.__erreurs.splice(0)), x = await W.ev(() => window.__autres); check('aucune erreur dans la page, et rien n’a cherché un autre relais que celui d’ici', !x.length && !A.interdites.length && !e.some(t => /^(erreur|promesse|console\.error)/.test(t)), [x, A.interdites, e]);
  } finally { await A.fin(); }
}
/* une machine qui allume un iPhone simulé laisse parfois une première demande sans réponse : on recommence, sur un pilote neuf */
async function ouvre() {
  const vite = (q, ms) => Promise.race([q, P.attends(ms).then(() => { throw new Error('rien au bout de ' + ms / 1000 + ' s'); })]);
  for (let k = 0; ; k++) {
    let w = null;
    try { w = await P.ouvrir({ sur: SUR, appareil: process.env.GG_APPAREIL, essais: 30, port: 4455 + k, calme: true }); await vite(w.va(U), 150000); return w; } catch (e) {
      console.log('    ' + sec() + ', le pilote ne suit pas (' + e.message.split('\n')[0].slice(0, 160) + ')'); if (w) await vite(w.fermer(), 20000).catch(() => 0); if (k > 2) throw e; await P.attends(5000);
    }
  }
}

(async () => {
  U = await P.serveur(process.env.GG_SANS); W = await ouvre();
  try {
    if (SUR === 'mac') await W.taille(956, 530); else { await P.attends(3000); console.log('    ' + sec() + ', couché : ' + await P.couche(W)); }
    await W.va(U); console.log('Safari ' + W.capacites.browserVersion + (W.telephone ? ', ' + W.telephone.nom + ', iOS ' + W.telephone.ios : ', macOS ' + W.capacites['safari:platformVersion']) + ', page ' + JSON.stringify(await W.ev(() => [innerWidth, innerHeight, devicePixelRatio])));
    for (const p of PARTIES) {
      const a = Date.now();
      try { await (p.nom === 'amis' ? ensemble : joue)(p); } catch (e) {
        const vie = await W.ev(() => window.__vie).catch(x => 'page perdue (' + x.message.slice(0, 80) + ')');
        check((p.mission || p.nom) + ' : joué jusqu’au bout', false, { quoi: e.message.slice(0, 500), page: vie === 'debout' ? 'debout' : 'LA PAGE EST TOMBÉE : ' + vie, messages: await W.ev(() => [window.__longues, window.__erreurs, (document.querySelector('.sim-panneau, .qd-erreur, .o-prep') || {}).textContent]).catch(() => []) });
        await W.image(path.join(C, p.nom + '-arret.png')).catch(() => 0);
      }
      const i = P.incidents(a, C); if (i.length) check('aucun processus tombé', !i.some(q => /WebContent|GPU/.test(q.processus || '')), i.map(q => [q.processus, q.exception, (q.pile || []).slice(0, 12)]));
    }
    const l = PARTIES.filter(p => p.memoire); console.log('    mémoire de la page, en route puis au menu : ' + l.map(p => p.nom + ' ' + p.memoire.join(' → ') + ' Mo').join(', '));
  } finally { await W.fermer(); if (ratees) console.log(W.dit.join('').slice(0, 2000)); }
  console.log(ratees ? '\nCRAMPONS DANS SAFARI : ' + ratees + ' ÉCHECS' : '\nCRAMPONS DANS SAFARI : TOUT EST BON'); process.exit(ratees ? 1 : 0);
})().catch(e => { console.log('ÉCHEC', e.stack); process.exit(1); });
