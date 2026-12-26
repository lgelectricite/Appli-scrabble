/*
 * Une image du jeu arrive-t-elle entière dans la carte graphique d’Apple ? node tests/safari/crampons_images.js mac|iphone
 * La peinture d’une machine de « Crampons » y est envoyée par chaque chemin que le jeu emploie, dans chaque format, puis relue : un point, l’étage 3, l’étage d’un seul point (sa couleur moyenne).
 * Puis la même image suit toute la chaîne du jeu (js/sim/quad-modeles.js) : envoyée par three.js, serrée en ETC2 par la carte graphique, comparée ; chaque étape est relue.
 */
'use strict';
const P = require('./pilote.js'), SUR = process.argv[2] || 'mac';
/* la même parade que crampons.js sur les Mac virtuels */
const TOILES = /const TOILES = (\(\) => \{[\s\S]*?\n\});/.exec(require('fs').readFileSync(require('path').join(__dirname, 'crampons.js'), 'utf8'))[1];
const SONDE = async () => {
  const l = [], op = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }, b = await (await fetch('data/quad/vehicules/sanglier-couleur.webp')).blob(), attends = ms => new Promise(f => setTimeout(f, ms));
  const toile = (q, o) => { const c = document.createElement('canvas'); c.width = q.width; c.height = q.height; c.getContext('2d', o).drawImage(q, 0, 0); return c; }, DOUX = { willReadFrequently: true };
  const ref = await createImageBitmap(b, op), N = ref.width, sol = toile(ref, DOUX), id = sol.getContext('2d', DOUX).getImageData(0, 0, N, N), d = id.data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k];
  const X = 300, Y = 500, p0 = 4 * (Y * N + X); l.push('sur le processeur : ' + N + ' points, au point choisi ' + d[p0] + '.' + d[p0 + 1] + '.' + d[p0 + 2] + '.' + d[p0 + 3] + ', moyenne ' + s.map(v => Math.round(v / N / N)).join('.'));
  const g = document.createElement('canvas').getContext('webgl2'), cadre = g.createFramebuffer(), octets = new Uint8Array(d), rouge = new Uint8Array(N * N); for (let i = 0; i < rouge.length; i++) rouge[i] = d[4 * i];
  const lit = (t, n, x, y) => { const p = new Uint8Array(4); g.bindFramebuffer(g.FRAMEBUFFER, cadre); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, n); g.readPixels(x, y, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); g.bindFramebuffer(g.FRAMEBUFFER, null); return Array.from(p).join('.'); };
  const im = new Image(); im.src = URL.createObjectURL(b); await im.decode();
  const chemins = {
    'une image décodée (le chemin du jeu), fermée aussitôt': async f => { const q = await createImageBitmap(b, op); f(q); q.close(); }, 'une image décodée, gardée ouverte': async f => f(await createImageBitmap(b, op)), 'une image décodée sans réglage': async f => f(await createImageBitmap(b)),
    'une toile de lecture, vidée aussitôt': async f => { const c = toile(ref, DOUX); f(c); c.width = c.height = 0; }, 'une toile de lecture, gardée': async f => f(toile(ref, DOUX)), 'une toile ordinaire': async f => f(toile(ref)), 'des points (ImageData)': async f => f(id), 'une balise image': async f => f(im), 'des octets': async f => f(null)
  };
  for (const F of ['RGBA8', 'SRGB8_ALPHA8', 'R8']) for (const n in chemins) {
    try {
      const t = g.createTexture(), seul = F === 'R8', fmt = seul ? g.RED : g.RGBA; g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, Math.log2(N) + 1, g[F], N, N); g.pixelStorei(g.UNPACK_ALIGNMENT, seul ? 1 : 4);
      await chemins[n](q => { g.bindTexture(g.TEXTURE_2D, t); if (q) g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, fmt, g.UNSIGNED_BYTE, q); else g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, N, N, fmt, g.UNSIGNED_BYTE, seul ? rouge : octets); });
      const e = g.getError(); g.bindTexture(g.TEXTURE_2D, t); g.generateMipmap(g.TEXTURE_2D); l.push(F + ', ' + n + ' : ' + lit(t, 0, X, Y) + ' | étage 3 ' + lit(t, 3, X >> 3, Y >> 3) + ' | moyenne ' + lit(t, Math.log2(N), 0, 0) + (e ? ', erreur ' + e : '') + ((x => x ? ', puis erreur ' + x : '')(g.getError()))); g.deleteTexture(t);
    } catch (x) { l.push(F + ', ' + n + ' : ' + x.name + ' ' + x.message); }
    await attends(20);
  }
  return l;
};
const CHAINE = async toiles => {
  const l = [], script = s => new Promise((ok, non) => { const e = document.createElement('script'); e.src = s; e.onload = ok; e.onerror = () => non(new Error('introuvable : ' + s)); document.head.appendChild(e); }); if (!window.THREE) await script('vendor/three.min.js');
  const texte = await (await fetch('js/sim/quad-modeles.js')).text(), ouvre = texte.replace('interne: { detacher: detacher,', 'interne: { serrer: serrer, blocs: blocs, fidele: fidele, detacher: detacher,'); (0, eval)(ouvre); const I = GG.sim.quadModeles.interne, b = await (await fetch('data/quad/vehicules/sanglier-couleur.webp')).blob(), op = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  const im = await createImageBitmap(b, op), n = im.width, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); const octets = new Uint8Array(x.getImageData(0, 0, n, n).data);
  l.push('toiles ' + toiles); const r = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false }), g = (r.autoClear = false, r.getContext()), i = g.getExtension('WEBGL_debug_renderer_info'); l.push('carte graphique : ' + (i ? g.getParameter(i.UNMASKED_RENDERER_WEBGL) : '?') + ', ETC2 ' + !!g.getExtension('WEBGL_compressed_texture_etc') + ', ASTC ' + !!g.getExtension('WEBGL_compressed_texture_astc'));
  /* la moyenne d’un étage d’une image, codée comme à l’écran */
  const cible = new THREE.WebGLRenderTarget(64, 64, { depthBuffer: false }), geo = new THREE.BufferGeometry(), lu = new Uint8Array(16384); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: null }, e: { value: 0 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: 'in vec3 position; void main() { gl_Position = vec4( position, 1.0 ); }', fragmentShader: 'precision highp float; uniform highp sampler2D t; uniform float e; out vec4 c; void main() { c = vec4( sqrt( textureLod( t, gl_FragCoord.xy / 64.0, e ).rgb ), 1.0 ); }' }), m = new THREE.Mesh(geo, mat); m.frustumCulled = false;
  const etage = (t, e) => { mat.uniforms.t.value = t; mat.uniforms.e.value = e; r.setRenderTarget(cible); r.render(m, new THREE.Camera()); r.readRenderTargetPixels(cible, 0, 0, 64, 64, lu); r.setRenderTarget(null); const s = [0, 0, 0]; for (let q = 0; q < lu.length; q += 4) for (let k = 0; k < 3; k++) s[k] += lu[q + k]; return s.map(v => Math.round(v / 4096)).join('.'); }, etages = t => [0, 1, 3, 6].map(e => etage(t, e)).join(' | ');
  const faute = () => { const e = g.getError(); return e ? ', ERREUR ' + e : ''; }, regle = t => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; r.initTexture(t); return t; };
  /* un bloc écrit à la main : gris 134 partout */
  for (const [nom, s] of [['ETC2 linéaire', THREE.NoColorSpace], ['ETC2 en sRVB', THREE.SRGBColorSpace]]) { const d = new Uint8Array(32 * 32 / 2); for (let q = 0; q < d.length; q += 8) d.set([0x80, 0x80, 0x80, 2, 0, 0, 0, 0], q); const t = new THREE.CompressedTexture([{ data: d, width: 32, height: 32 }], 32, 32, THREE.RGB_ETC2_Format, THREE.UnsignedByteType); t.colorSpace = s; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; r.initTexture(t); l.push('un gris connu, ' + nom + ' : ' + etage(t, 0) + faute()); t.dispose(); }
  const relief = new THREE.DataTexture(new Uint8Array(256 * 256 * 4).map((v, q) => 60 + q * 7919 % 140), 256, 256); relief.generateMipmaps = true; relief.minFilter = THREE.LinearMipmapLinearFilter; relief.magFilter = THREE.LinearFilter; relief.needsUpdate = true; r.initTexture(relief);
  for (const [nom, fait] of [['octets (DataTexture)', () => regle(new THREE.DataTexture(octets, n, n))], ['image décodée (le chemin du jeu)', () => regle(new THREE.Texture(im))]]) {
    const t = fait(); l.push(nom + ' : étages 0, 1, 3, 6 : ' + etages(t) + faute()); const V = {}, N = I.blocs(THREE, r, V, t, n, n, 0, true); r.setRenderTarget(null); l.push('  blocs : ' + (N ? N.map(q => q.width + ':' + q.data.reduce((a, v) => a + (v ? 1 : 0), 0) + '/' + q.data.length).slice(0, 5).join(' ') + ', premier ' + Array.from(N[2].data.subarray(0, 8)).map(v => v.toString(16)).join(' ') : 'refusés') + faute());
    if (N) for (const [nom, s] of [['sRVB', THREE.SRGBColorSpace], ['linéaire', THREE.NoColorSpace]]) { const q = new THREE.CompressedTexture(N, n, n, THREE.RGB_ETC2_Format, THREE.UnsignedByteType); q.colorSpace = s; q.minFilter = THREE.LinearMipmapLinearFilter; q.magFilter = THREE.LinearFilter; q.needsUpdate = true; r.initTexture(q); l.push('  serrée, ' + nom + ' : ' + etages(q) + faute()); q.dispose(); }
    const S = I.serrer(THREE, r, V, t, n, n, relief, 256, true); l.push('  la chaîne entière : ' + (S ? 'gardée, ' + etages(S.coul) : 'refusée') + ', écarts ' + JSON.stringify(I.serrer.ecarts) + faute()); if (S) S.rendre(); t.dispose();
  }
  return l;
};
(async () => {
  const u = await P.serveur(), W = await P.ouvrir({ sur: SUR, essais: 30 });
  try { await W.va(u); await P.attends(4000); console.log('Safari ' + W.capacites.browserVersion); (await W.evp(SONDE)).forEach(x => console.log('  ' + x)); const t = await W.ev('(' + TOILES + ')'); (await W.evp(CHAINE, t)).forEach(x => console.log('  ' + x)); } finally { await W.fermer(); }
  process.exit(0);
})().catch(e => { console.log('ÉCHEC', e.stack); process.exit(1); });
