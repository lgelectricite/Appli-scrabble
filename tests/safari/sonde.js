/* Ce que sait faire le Safari de la machine : node tests/safari/sonde.js mac|iphone. Versions, puce graphique, son, cache, mémoire, une image. */
'use strict';
const P = require('./pilote.js'), path = require('path'), C = process.env.GG_CAPTURES || path.join(__dirname, 'captures');
/* Ce que cette machine sait dessiner sur une toile. Les Mac virtuels de GitHub n’en sont pas tous capables : là où « relire » ou « coller » échoue, un jeu qui peint ses textures ne peut pas démarrer, et cela ne dit rien d’un vrai Mac ni d’un iPhone */
const DESSINS = async () => {
  const toile = (n, o) => { const c = document.createElement('canvas'); c.width = c.height = n; c.x = c.getContext('2d', o); return c; };
  const peint = (n, o) => { const c = toile(n, o); c.x.fillStyle = 'rgb(200,100,50)'; c.x.fillRect(0, 0, n, n); return c; };
  const point = c => Array.from(c.x.getImageData(c.width >> 1, c.height >> 1, 1, 1).data).join('.');
  const l = [], essaie = async (nom, f) => { let r; try { r = await f(); } catch (e) { r = e.name + ' ' + e.message; } l.push(nom + ' : ' + r); };
  const sur = f => { const c = toile(64); f(c.x); return point(c); };
  await essaie('peindre et relire', () => point(peint(64)));
  await essaie('peindre et relire, un point', () => point(peint(1)));
  await essaie('peindre et relire, toile de lecture', () => point(peint(64, { willReadFrequently: true })));
  await essaie('poser des points et relire', () => sur(x => { const d = x.createImageData(64, 64); d.data.fill(255); x.putImageData(d, 0, 0); }));
  await essaie('coller une toile (drawImage)', () => sur(x => x.drawImage(peint(64), 0, 0)));
  await essaie('coller une toile qui est dans la page', () => { const g = peint(64); document.body.appendChild(g); const r = sur(x => x.drawImage(g, 0, 0)); g.remove(); return r; });
  await essaie('répéter une toile (createPattern)', () => sur(x => { x.fillStyle = x.createPattern(peint(16), 'repeat'); x.fillRect(0, 0, 64, 64); }));
  await essaie('toile en texte (toDataURL)', () => peint(64).toDataURL().length + ' caractères');
  await essaie('image du jeu (createImageBitmap) puis collée', async () => { const r = await fetch('icons/icon-192.png'), b = await createImageBitmap(await r.blob()); return b.width + ' × ' + b.height + ', ' + sur(x => x.drawImage(b, 0, 0, 64, 64)); });
  await essaie('image de la page collée', async () => { const i = new Image(); i.src = 'icons/icon-192.png'; await i.decode(); return sur(x => x.drawImage(i, 0, 0, 64, 64)); });
  const envoie = q => {
    const w = document.createElement('canvas').getContext('webgl2'), t = w.createTexture(), p = new Uint8Array(4), f = w.createFramebuffer(); w.bindTexture(w.TEXTURE_2D, t); w.texImage2D(w.TEXTURE_2D, 0, w.RGBA, w.RGBA, w.UNSIGNED_BYTE, q);
    w.bindFramebuffer(w.FRAMEBUFFER, f); w.framebufferTexture2D(w.FRAMEBUFFER, w.COLOR_ATTACHMENT0, w.TEXTURE_2D, t, 0); w.readPixels(32, 32, 1, 1, w.RGBA, w.UNSIGNED_BYTE, p); return Array.from(p).join('.') + ', erreur ' + w.getError();
  };
  await essaie('toile envoyée à la carte graphique, relue', () => envoie(peint(64)));
  await essaie('image du jeu envoyée à la carte graphique, relue', async () => envoie(await createImageBitmap(await (await fetch('icons/icon-192.png')).blob())));
  await essaie('bande d’une image du jeu envoyée à la carte graphique, relue', async () => envoie(await createImageBitmap(await createImageBitmap(await (await fetch('icons/icon-192.png')).blob()), 0, 64, 192, 64, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })));
  return l;
};
/* Les images : une photo AVIF (celles de l’Europe) lue par la page, par un ouvrier, par une balise ; une image réduite, une image coupée */
const IMAGES = async avif => {
  const l = [], essaie = async (nom, f) => { let r; const a = performance.now(); try { r = await Promise.race([f(), new Promise(ok => setTimeout(() => ok('toujours rien'), 4000))]); } catch (e) { r = (e.name || '') + ' ' + (e.message || e); } l.push(nom + ' : ' + r + ' (' + (performance.now() - a).toFixed(0) + ' ms)'); };
  const s = atob(avif), u = new Uint8Array(s.length); for (let i = 0; i < u.length; i++) u[i] = s.charCodeAt(i); const b = new Blob([u], { type: 'image/avif' }), op = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  const dit = im => { const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = c.height = 8; x.drawImage(im, 0, 0, 8, 8); return (im.width || im.naturalWidth) + ' × ' + (im.height || im.naturalHeight) + ', ' + Array.from(x.getImageData(4, 4, 1, 1).data).join('.'); };
  await essaie('AVIF, dans la page', async () => dit(await createImageBitmap(b, op)));
  await essaie('AVIF, dans la page, sans réglage', async () => dit(await createImageBitmap(b)));
  /* comme le jeu : l’ouvrier déplie, regarde, et rend l’image au fond d’un objet ; ce qu’il en voit, lui, et ce qui arrive ici */
  await essaie('AVIF, dans un ouvrier', () => new Promise((ok, non) => { const w = new Worker(URL.createObjectURL(new Blob(['onmessage = e => createImageBitmap(e.data, { premultiplyAlpha: "none", colorSpaceConversion: "none" }).then(b => { let v; try { const x = new OffscreenCanvas(8, 8).getContext("2d", { willReadFrequently: true }); x.drawImage(b, 0, 0, 8, 8); v = Array.from(x.getImageData(4, 4, 1, 1).data).join("."); } catch (q) { v = String(q); } const l = b.width; postMessage({ v, l, r: [{ photo: b }] }, [b]); }).catch(x => postMessage({ v: String(x) }));']))); w.onerror = e => non(new Error(e.message)); w.onmessage = e => { w.terminate(); const d = e.data, f = d.r && d.r[0].photo; let ici; try { ici = f ? dit(f) : 'rien (' + typeof f + ')'; } catch (q) { ici = f.width + ' × ' + f.height + ', ' + q; } ok('là-bas ' + d.l + ', ' + d.v + ' ; ici ' + ici); }; w.postMessage(b); }));
  await essaie('AVIF, par une balise', () => new Promise((ok, non) => { const i = new Image(); i.onload = () => ok(dit(i)); i.onerror = () => non(new Error('refusée')); i.src = URL.createObjectURL(b); }));
  const png = await (await fetch('icons/icon-192.png')).blob(), im = await createImageBitmap(png);
  await essaie('une image du jeu', async () => dit(im)); await essaie('… réduite', async () => dit(await createImageBitmap(im, { resizeWidth: 96, resizeHeight: 96, resizeQuality: 'medium' }))); await essaie('… coupée', async () => dit(await createImageBitmap(im, 0, 64, 192, 64, op)));
  await essaie('un fichier, réduit en le lisant', async () => dit(await createImageBitmap(png, { resizeWidth: 96, resizeHeight: 96 })));
  return l;
};
/* Ce que cette machine sait faire de ses textures : dessiner dans chaque étage de chaque sorte, puis le trajet des photos du sol (« photosEnDeux », js/sim/monde.js), de l’image à sa clarté et à sa teinte */
const TEXTURES = async () => {
  const l = [], c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('webgl2', { antialias: false }); if (!g) return ['pas de WebGL2'];
  const V = '#version 300 es\nin vec2 p; void main() { gl_Position = vec4( p, 0.0, 1.0 ); }', F = t => '#version 300 es\nprecision highp float; uniform sampler2D s; uniform ivec3 n; out vec4 c;\nvoid main() { ' + t + ' }';
  const programme = t => { const p = g.createProgram(); [[g.VERTEX_SHADER, V], [g.FRAGMENT_SHADER, F(t)]].forEach(([k, s]) => { const x = g.createShader(k); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) l.push('nuanceur refusé : ' + g.getShaderInfoLog(x)); g.attachShader(p, x); }); g.bindAttribLocation(p, 0, 'p'); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) l.push('programme refusé : ' + g.getProgramInfoLog(p)); return p; };
  const vao = g.createVertexArray(), b = g.createBuffer(); g.bindVertexArray(vao); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
  const cadre = g.createFramebuffer(), lecture = g.createFramebuffer();
  const texture = (n, f) => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, Math.log2(n) + 1, f, n, n); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR); return t; };
  const lit = (t, etage, n) => { const p = new Uint8Array(4); g.bindFramebuffer(g.FRAMEBUFFER, lecture); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, etage); const s = g.checkFramebufferStatus(g.FRAMEBUFFER) === g.FRAMEBUFFER_COMPLETE; const k = Math.max(1, n >> etage) >> 1; g.readPixels(k, k, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); return p.join('.') + (s ? '' : ' (cadre incomplet)'); };
  const erreur = () => { let e, s = ''; while ((e = g.getError())) s += ' erreur ' + e; return s; };
  const N = 512, formats = { R8: g.R8, RG8: g.RG8, RGBA8: g.RGBA8, SRGB8_ALPHA8: g.SRGB8_ALPHA8 };
  const uni = programme('c = vec4( 0.4, 0.6, 0.8, 1.0 );');
  for (const k in formats) {                                       // dessiner une couleur unie dans chaque étage, puis relire
    const t = texture(N, formats[k]), r = []; for (let n = 0; N >> n; n++) { g.bindFramebuffer(g.FRAMEBUFFER, cadre); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, n); g.viewport(0, 0, N >> n, N >> n); g.useProgram(uni); g.drawArrays(g.TRIANGLES, 0, 3); }
    [0, 1, 3, 6, 9].forEach(n => r.push(lit(t, n, N))); l.push('dessiner dans ' + k + ' (étages 0, 1, 3, 6, 9) : ' + r.join(' | ') + erreur());
    const z = texture(N, formats[k]); g.bindFramebuffer(g.FRAMEBUFFER, cadre); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, z, 0); g.clearColor(0.4, 0.6, 0.8, 1); g.clear(g.COLOR_BUFFER_BIT); l.push('effacer ' + k + ' : ' + lit(z, 0, N) + erreur());
  }
  for (const k of ['R8', 'RG8']) {                                 // dessiner dans une couche d’une pile de textures : les photos de l’Europe (js/sim/europe-sol.js)
    const T = g.createTexture(), r = [], q = new Uint8Array(4); g.bindTexture(g.TEXTURE_2D_ARRAY, T); g.texStorage3D(g.TEXTURE_2D_ARRAY, 10, formats[k], N, N, 6); g.useProgram(uni);
    for (let n = 0; N >> n; n++) { g.bindFramebuffer(g.FRAMEBUFFER, cadre); g.framebufferTextureLayer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, T, n, 4); g.viewport(0, 0, N >> n, N >> n); g.drawArrays(g.TRIANGLES, 0, 3); }
    [[0, 4], [3, 4], [9, 4], [0, 3]].forEach(([n, c]) => { g.bindFramebuffer(g.FRAMEBUFFER, lecture); g.framebufferTextureLayer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, T, n, c); const m = Math.max(1, N >> n) >> 1; g.readPixels(m, m, 1, 1, g.RGBA, g.UNSIGNED_BYTE, q); r.push(q.join('.')); });
    l.push('dessiner dans une couche ' + k + ' (étages 0, 3, 9, puis la couche d’à côté) : ' + r.join(' | ') + erreur());
  }
  const im = document.createElement('canvas'); im.width = im.height = N; const x = im.getContext('2d', { willReadFrequently: true }); x.fillStyle = 'rgb(200,100,50)'; x.fillRect(0, 0, N, N);
  const octets = new Uint8Array(N * N * 4); for (let i = 0; i < octets.length; i += 4) { octets[i] = 200; octets[i + 1] = 100; octets[i + 2] = 50; octets[i + 3] = 255; }
  const sources = { 'des octets': t => g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, N, N, g.RGBA, g.UNSIGNED_BYTE, octets), 'une toile de lecture': t => g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, g.RGBA, g.UNSIGNED_BYTE, im) };
  try { const bm = await createImageBitmap(im); sources['une image du jeu'] = t => g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, g.RGBA, g.UNSIGNED_BYTE, bm); } catch (e) { l.push('image du jeu : ' + e.message); }
  const clarte = programme('vec3 r = sqrt( texelFetch( s, ivec2( gl_FragCoord.xy ) - ivec2( 0, n.y ), n.x ).rgb ); vec2 t = vec2( r.r - r.b, r.g - 0.5 * ( r.r + r.b ) ); c = n.z < 1 ? vec4( dot( r, vec3( 0.25, 0.5, 0.25 ) ), 0.0, 0.0, 1.0 ) : vec4( 0.50196 + ( n.z < 2 ? t : 0.5 * t ), 0.0, 1.0 );');
  for (const q in sources) {                                       // le trajet du jeu : l’image, ses étages, puis la clarté et la teinte, étage par étage
    const T = texture(N, g.SRGB8_ALPHA8); g.bindTexture(g.TEXTURE_2D, T); g.pixelStorei(g.UNPACK_ALIGNMENT, 4); sources[q](T); const e1 = erreur(); g.generateMipmap(g.TEXTURE_2D); const e2 = erreur(), y = texture(N, g.R8), t = texture(N >> 1, g.RG8);
    const l0 = lit(T, 0, N), l3 = lit(T, 3, N);
    g.useProgram(clarte); g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, T); g.uniform1i(g.getUniformLocation(clarte, 's'), 0); g.bindFramebuffer(g.FRAMEBUFFER, cadre);
    for (let k = 0; k < 2; k++) for (let n = k; N >> n; n++) { g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, k ? t : y, n - k); g.viewport(0, 0, N >> n, N >> n); g.uniform3i(g.getUniformLocation(clarte, 'n'), n, 0, k); g.drawArrays(g.TRIANGLES, 0, 3); }
    l.push('trajet du jeu, depuis ' + q + ' : reçue ' + l0 + e1 + ', étage 3 ' + l3 + e2 + ' ; clarté ' + [0, 3, 8].map(n => lit(y, n, N)).join(' | ') + ' ; teinte ' + [0, 3, 7].map(n => lit(t, n, N >> 1)).join(' | ') + erreur());
  }
  return l;
};
(async () => {
  const U = await P.serveur();
  const W = await P.ouvrir({ sur: process.argv[2] || 'mac', appareil: process.argv[3] });
  try {
    console.log('téléphone', JSON.stringify(W.telephone), 'essais', W.essais); console.log('capacités', JSON.stringify(W.capacites));
    if (W.sur === 'mac') await W.taille(900, 560);
    await W.va(U); await W.attends(() => document.readyState === 'complete' && !!document.querySelector('.game-tile[data-g="voiture"]'), 60000); await P.attends(1500);
    console.log('page', JSON.stringify(await W.ev(() => ({ ua: navigator.userAgent, l: innerWidth, h: innerHeight, dpr: devicePixelRatio, doigts: navigator.maxTouchPoints, sw: 'serviceWorker' in navigator, caches: typeof caches, sur: isSecureContext, coeurs: navigator.hardwareConcurrency }))));
    console.log('puce', JSON.stringify(await W.ev(() => { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return null; const d = g.getExtension('WEBGL_debug_renderer_info'); return { rendu: d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER), version: g.getParameter(g.VERSION), texture: g.getParameter(g.MAX_TEXTURE_SIZE), extensions: g.getSupportedExtensions() }; })));
    await W.ev(() => { const b = document.createElement('button'); b.id = 'sonde'; b.textContent = 'son'; b.style.cssText = 'position:fixed;left:40px;top:120px;width:120px;height:60px;z-index:99999'; b.onclick = () => { const c = window.__c = new AudioContext(), o = c.createOscillator(); window.__a = c.createAnalyser(); o.connect(window.__a); window.__a.connect(c.destination); o.start(); c.resume(); b.remove(); }; document.body.appendChild(b); return 1; });
    await W.clique('#sonde'); await P.attends(2500);
    console.log('son', JSON.stringify(await W.ev(() => { const c = window.__c; if (!c) return 'le bouton n’a pas été touché'; const t = new Float32Array(2048); window.__a.getFloatTimeDomainData(t); return { etat: c.state, frequence: c.sampleRate, heure: c.currentTime, niveau: Math.max.apply(null, t) }; })));
    (await W.evp(DESSINS)).forEach(l => console.log('dessin', l));
    const AVIF = /AVIF *= *'([^']+)'/.exec(require('fs').readFileSync(path.join(__dirname, '../../js/sim/europe.js'), 'utf8'))[1]; (await W.evp(IMAGES, AVIF)).forEach(l => console.log('image', l));
    (await W.evp(TEXTURES)).forEach(l => console.log('texture', l));
    await W.ev(P.toilesDeLecture, true); (await W.evp(DESSINS)).forEach(l => console.log('dessin, toiles de lecture partout', l));
    (await W.evp(IMAGES, AVIF)).forEach(l => console.log('image, toiles de lecture partout', l));
    (await W.evp(TEXTURES)).filter(l => /trajet/.test(l)).forEach(l => console.log('texture, toiles de lecture partout', l));
    console.log('cache', JSON.stringify(await W.evp(async () => { const r = await navigator.serviceWorker.getRegistration(), e = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; return { sw: !!r, actif: !!(r && r.active), place: e, noms: await caches.keys() }; }).catch(e => String(e))));
    console.log('erreurs', JSON.stringify(await W.ev(() => [window.__erreurs, window.__dehors])));
    console.log('mémoire', JSON.stringify(P.memoire()));
    await W.image(path.join(C, 'accueil-' + W.sur + '.png'));
  } finally { await W.fermer(); console.log(W.dit.join('').slice(0, 2000)); }
  process.exit(0);          /* le serveur de l’essai tourne à côté : sans cela, il tiendrait la machine une heure */
})().catch(e => { console.log('ÉCHEC', e.stack); process.exit(1); });
