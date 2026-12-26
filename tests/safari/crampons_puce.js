/*
 * Sonde de « Crampons » : ce que la puce graphique d’Apple lit des images serrées (ASTC et ETC2, des blocs unis et les vrais fichiers du jeu, envoyés de plusieurs façons), et ce qu’elle fait du
 * serrage que le jeu lui demande au premier départ (js/sim/quad-modeles.js, serrer).
 *   node tests/safari/crampons_puce.js mac|iphone
 * Chaque étape a son contexte à elle, et l’on regarde s’il y survit : un contexte perdu, c’est l’image du jeu qui se coupe. Puis ce que le système a écrit pendant ce temps.
 */
'use strict';
const P = require('./pilote.js'), fs = require('fs'), path = require('path'), SUR = process.argv[2] || 'mac', C = process.env.GG_CAPTURES || path.join(__dirname, 'captures'), t0 = Date.now();
/* la même parade que crampons.js sur les Mac virtuels */
const TOILES = /const TOILES = (\(\) => \{[\s\S]*?\n\});/.exec(fs.readFileSync(path.join(__dirname, 'crampons.js'), 'utf8'))[1];

/* ------------------------------------------------------------------ dans la page */
const PREPARE = async () => {
  const script = s => new Promise((ok, non) => { const e = document.createElement('script'); e.src = s; e.onload = ok; e.onerror = () => non(new Error('introuvable : ' + s)); document.head.appendChild(e); });
  if (!window.THREE) await script('vendor/three.min.js'); if (!GG.sim.outils) await script('js/sim/outils.js').catch(() => 0); if (!GG.sim.quadImages) await script('js/sim/quad-images.js'); if (!GG.sim.quadNature) await script('js/sim/quad-nature.js'); if (!GG.sim.quadDecor) await script('js/sim/quad-decor.js');
  const t = await (await fetch('js/sim/quad-modeles.js')).text(); (0, eval)(t.replace('interne: { detacher: detacher,', 'interne: { serrer: serrer, blocs: blocs, fidele: fidele, couleur: SERRE_COULEUR, relief: SERRE_RELIEF, detacher: detacher,'));
  const im = await createImageBitmap(await (await fetch('data/quad/vehicules/sanglier-couleur.webp')).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), c = document.createElement('canvas');
  const S = window.__S = { I: GG.sim.quadModeles.interne, octets: {}, l: [] };
  for (const n of [64, 256, 512, 1024]) { c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, n, n); S.octets[n] = new Uint8Array(x.getImageData(0, 0, n, n).data); }
  const paquet = async f => GG.sim.quadImages.lire(await (await fetch('data/quad/' + f)).arrayBuffer()); S.machine = await paquet('vehicules/sanglier-hd.bin'); S.matieres = await paquet('matieres/matieres-hd.bin');
  /* une image, lue à une réduction donnée : le ton moyen, le plus sombre et le plus clair ; k : l’étage d’une image en couches */
  S.moyen = (g, K, niveau, etage) => {
    const n = 32; S.programme(g, '#version 300 es\nprecision highp float; precision highp sampler2DArray; uniform sampler2D' + (K === g.TEXTURE_2D_ARRAY ? 'Array' : '') + ' t; out vec4 c; void main() { vec2 u = gl_FragCoord.xy / 32.0; c = vec4( textureLod( t, ' + (K === g.TEXTURE_2D_ARRAY ? 'vec3( u, ' + (etage || 0) + '.0 )' : 'u') + ', ' + niveau + '.0 ).rgb, 1.0 ); }'); S.cible(g, n, n, g.RGBA8);
    g.drawArrays(g.TRIANGLES, 0, 3); const lu = new Uint8Array(n * n * 4); g.readPixels(0, 0, n, n, g.RGBA, g.UNSIGNED_BYTE, lu); const m = [0, 0, 0]; let a = 255, b = 0; for (let i = 0; i < lu.length; i++) if (i % 4 < 3) { m[i % 4] += lu[i]; a = Math.min(a, lu[i]); b = Math.max(b, lu[i]); } return m.map(v => Math.round(v / n / n)).join('.') + ' (' + a + ' à ' + b + ')';
  };
  /* une image d’un paquet, envoyée à la main : ses niveaux à partir de n, nb au plus ; facon : 'place' (la place d’abord) ou rien ; o.uni : le même bloc uni partout ; o.ordinaire : sans la courbe sRVB */
  S.vrai = (g, P, nom, n, nb, facon, o) => {
    o = o || {}; const f = P.fiche.images[nom], x = g.getExtension('WEBGL_compressed_texture_astc'), F = x['COMPRESSED_' + (f.srgb && !o.ordinaire ? 'SRGB8_ALPHA8' : 'RGBA') + '_ASTC_' + f.bloc + 'x' + f.bloc + '_KHR'], K = f.couches ? g.TEXTURE_2D_ARRAY : g.TEXTURE_2D, t = g.createTexture(), N = f.niveaux.slice(n, n + nb), c = f.couches || 1;
    g.activeTexture(g.TEXTURE0); g.bindTexture(K, t); const L = Math.max(1, f.l >> n), H = Math.max(1, f.h >> n); if (facon === 'place') { if (K === g.TEXTURE_2D) g.texStorage2D(K, N.length, F, L, H); else g.texStorage3D(K, N.length, F, L, H, c); }
    N.forEach(([d, q], i) => { let z = P.corps(d, q); const l = Math.max(1, L >> i), h = Math.max(1, H >> i); if (o.uni) { z = new Uint8Array(q); for (let j = 0; j < q; j += 16) z.set(GRIS.astc, j); } if (K === g.TEXTURE_2D) { if (facon === 'place') g.compressedTexSubImage2D(K, i, 0, 0, l, h, F, z); else g.compressedTexImage2D(K, i, F, l, h, 0, z); } else if (facon === 'place') g.compressedTexSubImage3D(K, i, 0, 0, 0, l, h, c, F, z); else g.compressedTexImage3D(K, i, F, l, h, c, 0, z); });
    g.texParameteri(K, g.TEXTURE_MAX_LEVEL, N.length - 1); g.texParameteri(K, g.TEXTURE_MIN_FILTER, N.length > 1 ? g.LINEAR_MIPMAP_LINEAR : g.LINEAR); g.texParameteri(K, g.TEXTURE_MAG_FILTER, g.LINEAR); const e = g.getError(); return [K, N.length, e ? ', ERREUR ' + e : ''];
  };
  S.dit = (g, r) => { const l = []; for (let i = 0; i < r[1]; i += Math.max(1, Math.floor(r[1] / 4))) l.push(i + ' : ' + S.moyen(g, r[0], i, 1)); return l.join(' ; ') + r[2]; };
  const TOUT = '#version 300 es\nprecision highp float;\nin vec2 p; void main() { gl_Position = vec4( p, 0.0, 1.0 ); }';
  S.programme = (g, f) => {
    const p = g.createProgram(), s = [[g.VERTEX_SHADER, TOUT], [g.FRAGMENT_SHADER, f]].map(([k, t]) => { const s = g.createShader(k); g.shaderSource(s, t); g.compileShader(s); g.attachShader(p, s); return s; });
    g.bindAttribLocation(p, 0, 'p'); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error('refusé : ' + s.map(s => g.getShaderInfoLog(s)).join(' ') + (g.getProgramInfoLog(p) || '')); g.useProgram(p);
    const b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0); return p;
  };
  S.cible = (g, l, h, f, k, y) => { const t = g.createTexture(), b = g.createFramebuffer(); g.activeTexture(g.TEXTURE3); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, f, l, h); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST); g.bindFramebuffer(g.FRAMEBUFFER, b); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); g.viewport(0, 0, l, h); return g.checkFramebufferStatus(g.FRAMEBUFFER) === g.FRAMEBUFFER_COMPLETE ? 'cible complète' : 'cible refusée'; };
  /* un ton uni : ce qu’une image rend, du plus sombre au plus clair ; couches : une image à deux étages */
  S.lit = (g, couches) => {
    S.programme(g, '#version 300 es\nprecision highp float; precision highp sampler2DArray; uniform sampler2D' + (couches ? 'Array' : '') + ' t; out vec4 c; void main() { vec2 u = gl_FragCoord.xy / 16.0; c = vec4( textureLod( t, ' + (couches ? 'vec3( u, 1.0 )' : 'u') + ', 0.0 ).rgb, 1.0 ); }'); S.cible(g, 16, 16, g.RGBA8);
    g.drawArrays(g.TRIANGLES, 0, 3); const lu = new Uint8Array(1024); g.readPixels(0, 0, 16, 16, g.RGBA, g.UNSIGNED_BYTE, lu); let a = 255, b = 0; for (let i = 0; i < 1024; i++) if (i % 4 < 3) { a = Math.min(a, lu[i]); b = Math.max(b, lu[i]); } return 'premier point ' + lu.slice(0, 3).join('.') + ', de ' + a + ' à ' + b;
  };
  const GRIS = { etc: [0x80, 0x80, 0x80, 2, 0, 0, 0, 0], astc: [0xFC, 0xFD, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x86, 0x86, 0x86, 0x86, 0x86, 0x86, 0xFF, 0xFF], eac: [0x86, 0x1D, 0, 0, 0, 0, 0, 0] };
  /* une image unie de 64 × 64 et ses six réductions, dans le format f (blocs de 8 ou 16 octets), la place d’abord : ce que rend chacune */
  S.pile = (g, f, B) => { const K = g.TEXTURE_2D, t = g.createTexture(); g.activeTexture(g.TEXTURE0); g.bindTexture(K, t); g.texStorage2D(K, 7, f, 64, 64); for (let i = 0; i < 7; i++) { const n = 64 >> i, m = Math.ceil(n / 4) ** 2, d = new Uint8Array(m * B.length); for (let j = 0; j < m; j++) d.set(B, j * B.length); g.compressedTexSubImage2D(K, i, 0, 0, n, n, f, d); } g.texParameteri(K, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); const e = g.getError(); return S.dit(g, [K, 7, e ? ', ERREUR ' + e : '']); };
  S.GRIS = GRIS;
  /* une image unie de n × n, dans le format f, envoyée de trois façons */
  S.uni = (g, f, bloc, n, facon, mode) => {
    const B = GRIS[bloc], N = n * n / 16, d = new Uint8Array(N * B.length); for (let i = 0; i < N; i++) d.set(B, i * B.length); const t = g.createTexture(), K = facon === 'couches' ? g.TEXTURE_2D_ARRAY : g.TEXTURE_2D; g.activeTexture(g.TEXTURE0); g.bindTexture(K, t);
    if (facon === 'couches') { g.texStorage3D(K, 1, f, n, n, 2); g.compressedTexSubImage3D(K, 0, 0, 0, 1, n, n, 1, f, d); } else if (facon === 'place') { g.texStorage2D(K, 1, f, n, n); g.compressedTexSubImage2D(K, 0, 0, 0, n, n, f, d); } else g.compressedTexImage2D(K, 0, f, n, n, 0, d);
    g.texParameteri(K, g.TEXTURE_MIN_FILTER, mode || g.NEAREST); g.texParameteri(K, g.TEXTURE_MAG_FILTER, mode || g.NEAREST); return S.lit(g, facon === 'couches') + (g.getError() ? ', ERREUR' : '');
  };
  return 1;
};
/* une étape, dans un contexte neuf ; ce qu’elle dit, sa durée, et si le contexte a survécu */
const ETAPE = async nom => {
  const S = window.__S, c = document.createElement('canvas'); c.width = c.height = 16; let g, r, dit = '', perdu = ''; c.addEventListener('webglcontextlost', e => { perdu = 'événement après ' + Math.round(performance.now() - t) + ' ms' + (e.statusMessage ? ' (' + e.statusMessage + ')' : ''); });
  const etc = () => g.getExtension('WEBGL_compressed_texture_etc'), astc = () => g.getExtension('WEBGL_compressed_texture_astc'), entiers = (l, h) => { S.programme(g, '#version 300 es\nprecision highp float; precision highp int; out uvec4 o; void main() { o = uvec4( uint( gl_FragCoord.x ), uint( gl_FragCoord.y ), 7u, 4000000000u ); }'); const q = S.cible(g, l, h, g.RGBA32UI); g.drawArrays(g.TRIANGLES, 0, 3); const lu = new Uint32Array(4 * l * h); g.readPixels(0, 0, l, h, g.RGBA_INTEGER, g.UNSIGNED_INT, lu); return q + ', dernier point ' + lu.slice(-4).join('.'); };
  const vrai = (n, genre) => { r = new THREE.WebGLRenderer({ canvas: c, antialias: false }); g = r.getContext(); r.autoClear = false; const t = new THREE.DataTexture(n > 1024 ? new Uint8Array(n * n * 4).fill(120) : S.octets[n], n, n); if (!genre) t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; r.initTexture(t); const a = performance.now(), N = S.I.blocs(THREE, r, {}, t, n, n, genre, true); return 'serrée en ' + Math.round(performance.now() - a) + ' ms, premier bloc ' + (N ? Array.from(N[0].data.subarray(0, 8)).map(v => v.toString(16)).join(' ') + ', pleins ' + Math.round(100 * N[0].data.reduce((a, v) => a + (v ? 1 : 0), 0) / N[0].data.length) + ' %' : 'refusé'); };
  const R = (P, nom, n, nb, facon, o) => () => S.dit(g, S.vrai(g, S[P], nom, n, nb, facon, o));
  /* comme le jeu, moteur compris */
  const jeu = (P, nom, o) => () => { r = new THREE.WebGLRenderer({ canvas: c, antialias: false }); g = r.getContext(); const t = GG.sim.quadImages.texture(THREE, r, S[P], nom, Object.assign({ aniso: 4 }, o)), K = t.isCompressedArrayTexture ? g.TEXTURE_2D_ARRAY : g.TEXTURE_2D; r.resetState(); g.activeTexture(g.TEXTURE0); g.bindTexture(K, r.properties.get(t).__webglTexture); let v = []; const lire = g.readPixels; g.readPixels = function () { lire.apply(g, arguments); if (arguments[6] && arguments[6].length === 48) v = Array.from(arguments[6]).filter((x, i) => i % 4 < 3); }; return 'essai du jeu ' + (GG.sim.quadImages.gere(THREE, r) ? 'réussi' : 'refusé (' + v.join(' ') + ')') + ' ; ' + (g.activeTexture(g.TEXTURE0), g.bindTexture(K, r.properties.get(t).__webglTexture), S.dit(g, [K, t.mipmaps.length, ''])); };
  /* du travail donné d’avance à la puce, puis une réponse qu’on lui demande : au bout de combien d’attente Safari croit-il l’image perdue ? */
  const attente = (s, vide) => () => {
    const lu = new Uint8Array(4), lit = () => { const a = performance.now(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, lu); return performance.now() - a; }; let d = 0, n = 1;
    S.programme(g, '#version 300 es\nprecision highp float; out vec4 c; void main() { float x = gl_FragCoord.x * 0.013 + gl_FragCoord.y * 0.37; for ( int i = 0; i < 3000; i ++ ) x = fract( sin( x ) * 437.5453 + 0.1 ); c = vec4( x ); }'); S.cible(g, 256, 256, g.RGBA8); const un = () => { g.drawArrays(g.TRIANGLES, 0, 3); g.flush(); };
    un(); lit(); for (; d < 400 && n < 4000; n *= 2) { const a = performance.now(); for (let i = 0; i < n; i++) un(); lit(); d = performance.now() - a; if (d >= 400) break; }
    const N = Math.min(60000, Math.ceil(n * s * 1000 / d)); for (let i = 0; i < N && !g.isContextLost(); i++) un(); const a = performance.now(); if (vide) { g.finish(); g.getError(); } const y = performance.now() - a, x = lit(); return (vide ? 'finish et getError rendent la main après ' + (y / 1000).toFixed(1) + ' s ; ' : '') + N + ' fois ' + (d / n).toFixed(1) + ' ms, réponse après ' + (x / 1000).toFixed(1) + ' s' + (g.isContextLost() ? ', PERDU' : '');
  };
  const E = {
    'machine, comme le jeu': jeu('machine', 'couleur', { repete: false }), 'relief de machine, comme le jeu': jeu('machine', 'relief', { repete: false }),
    'machine, à la main, place puis envoi': R('machine', 'couleur', 0, 12, 'place'), 'machine, à la main, envoi simple': R('machine', 'couleur', 0, 12), 'machine, sans la courbe': R('machine', 'couleur', 0, 12, 'place', { ordinaire: 1 }), 'machine, un seul niveau de 2048²': R('machine', 'couleur', 0, 1, 'place'), 'machine, un seul niveau de 256²': R('machine', 'couleur', 3, 1, 'place'), 'machine, un seul niveau de 8²': R('machine', 'couleur', 8, 1, 'place'), 'machine, à partir de 256²': R('machine', 'couleur', 3, 12, 'place'),
    'machine, bloc uni partout': R('machine', 'couleur', 0, 12, 'place', { uni: 1 }), 'relief de machine, à la main': R('machine', 'relief', 0, 12, 'place'), 'relief de machine, bloc uni partout': R('machine', 'relief', 0, 12, 'place', { uni: 1 }),
    ...Object.assign({}, ...Object.keys(S.matieres.fiche.images).slice(0, 3).map(n => { const f = S.matieres.fiche.images[n], q = n + ' (' + f.bloc + ' × ' + f.bloc + ', ' + f.l + '², ' + (f.couches || 1) + ' couches' + (f.srgb ? ', sRVB' : '') + ')'; return { ['matières, ' + q + ', comme le jeu']: jeu('matieres', n), ['matières, ' + q + ', à la main']: R('matieres', n, 0, 14, 'place'), ['matières, ' + q + ', à partir de 256²']: R('matieres', n, Math.max(0, Math.log2(f.l) - 8), 14, 'place') }; })),
    'feuilles, comme le jeu': () => { r = new THREE.WebGLRenderer({ canvas: c, antialias: false }); g = r.getContext(); return GG.sim.quadNature.essayerSerre(THREE, r) ? 'serrées, réductions justes' : 'images ordinaires'; },
    'ombres, comme le jeu': () => { r = new THREE.WebGLRenderer({ canvas: c, antialias: false }); return GG.sim.quadDecor.compare(THREE, r) ? 'la carte compare les profondeurs' : 'elle ne sait pas : ombres calculées'; },
    'ETC2 sRVB et ses réductions': () => S.pile(g, etc().COMPRESSED_SRGB8_ETC2, S.GRIS.etc), 'ETC2 sRVB avec opacité et ses réductions': () => S.pile(g, etc().COMPRESSED_SRGB8_ALPHA8_ETC2_EAC, S.GRIS.eac.concat(S.GRIS.etc)), 'ETC2 avec opacité et ses réductions': () => S.pile(g, etc().COMPRESSED_RGBA8_ETC2_EAC, S.GRIS.eac.concat(S.GRIS.etc)),
    'ETC2, 32², envoi simple': () => S.uni(g, etc().COMPRESSED_RGB8_ETC2, 'etc', 32), 'ETC2, 32², place puis envoi': () => S.uni(g, etc().COMPRESSED_RGB8_ETC2, 'etc', 32, 'place'), 'ETC2 sRVB, 32², place puis envoi': () => S.uni(g, etc().COMPRESSED_SRGB8_ETC2, 'etc', 32, 'place'), 'ETC2, 512², place puis envoi': () => S.uni(g, etc().COMPRESSED_RGB8_ETC2, 'etc', 512, 'place'),
    'ETC2, 512², en couches': () => S.uni(g, etc().COMPRESSED_RGB8_ETC2, 'etc', 512, 'couches'), 'EAC, 32², place puis envoi': () => S.uni(g, etc().COMPRESSED_R11_EAC, 'eac', 32, 'place'), 'ASTC, 32², place puis envoi': () => S.uni(g, astc().COMPRESSED_RGBA_ASTC_4x4_KHR, 'astc', 32, 'place'), 'ASTC, 512², en couches': () => S.uni(g, astc().COMPRESSED_RGBA_ASTC_4x4_KHR, 'astc', 512, 'couches'),
    'entiers de 32 bits, 16 × 16': () => entiers(16, 16), 'entiers de 32 bits, 128 × 341': () => entiers(128, 341), 'entiers de 32 bits, 512 × 1023': () => entiers(512, 1023),
    'le nuanceur de la couleur, seul': () => { S.programme(g, '#version 300 es\n' + S.I.couleur); return 'compilé'; }, 'le nuanceur du relief, seul': () => { S.programme(g, '#version 300 es\n' + S.I.relief); return 'compilé'; },
    'couleur, 64²': () => vrai(64, 0), 'couleur, 256²': () => vrai(256, 0), 'couleur, 512²': () => vrai(512, 0), 'couleur, 1024²': () => vrai(1024, 0), 'relief, 256²': () => vrai(256, 1), 'relief, 1024²': () => vrai(1024, 1), 'relief, 2048²': () => vrai(2048, 1),
    /* à la fin : une image perdue peut priver la page de toutes les suivantes */
    'attente, 4 s de dessins, la file vidée par finish': attente(4, 1), 'attente, 13 s de dessins': attente(13), 'attente, 17 s de dessins': attente(17)
  };
  if (!nom) return Object.keys(E);
  const t = performance.now(); try { if (!/^(couleur|relief),|comme le jeu$/.test(nom)) g = c.getContext('webgl2', { antialias: false }); dit = E[nom](); } catch (e) { dit = 'ARRÊT : ' + String(e && e.message || e).slice(0, 300); }
  const ms = Math.round(performance.now() - t); await new Promise(ok => setTimeout(ok, 600)); const mort = !!g && g.isContextLost(), faute = g && !mort ? g.getError() : 0; try { if (r) r.dispose(); if (g && !mort) g.getExtension('WEBGL_lose_context').loseContext(); } catch (e) { /* déjà rendu */ }
  return nom + ' : ' + dit + ' [' + ms + ' ms]' + (faute ? ', faute ' + faute : '') + (mort || perdu ? ', CONTEXTE PERDU ' + perdu : '');
};

/* ------------------------------------------------------------------ ce que le système a écrit */
function journal(W, minutes) {
  const qui = 'process CONTAINS "WebKit" OR process CONTAINS "Safari" OR process CONTAINS "MTL" OR process CONTAINS "Metal"', ou = W.telephone ? 'xcrun simctl spawn ' + W.telephone.id + ' ' : '';
  const t = P.sh(ou + 'log show --last ' + minutes + "m --info --style compact --predicate '" + qui + "' 2>&1 | tail -c 40000000", 280000); fs.mkdirSync(C, { recursive: true }); fs.writeFileSync(path.join(C, 'journal-' + SUR + '.txt'), t);
  const l = t.split('\n').filter(x => /webgl|contextgl|context.{0,20}lost|lost.{0,20}context|command buffer|metal|mtl|gpu ?process.{0,40}(exit|crash|terminat|unrespons|invalid|clos)|unrespons|timed? ?out|jetsam|assert|abort|kIOGPU|page ?fault|hang/i.test(x) && !/timeoutInterval|NSURL|CFNetwork/.test(x));
  console.log('--- le journal : ' + t.split('\n').length + ' lignes, dont ' + l.length + ' à lire'); const vus = {}; l.forEach(x => { const k = x.replace(/^\S+ \S+ /, '').replace(/0x[0-9a-f]+|\d+/g, '#').slice(0, 200); vus[k] = (vus[k] || 0) + 1; if (vus[k] < 3) console.log('  ' + x.slice(0, 420)); });
}

(async () => {
  const U = await P.serveur(process.env.GG_SANS); let W = null;
  for (let k = 0; !W; k++) {      // comme crampons.js : une première demande reste parfois sans réponse, et sa session doit se fermer avant la suivante
    let w = null; try { w = await P.ouvrir({ sur: SUR, essais: 30, port: 4455 + k }); await Promise.race([w.va(U), P.attends(150000).then(() => { throw new Error('rien au bout de 150 s'); })]); W = w; } catch (e) { console.log('  le pilote ne suit pas (' + e.message.slice(0, 160) + ')'); if (w) await Promise.race([w.fermer(), P.attends(20000)]).catch(() => 0); if (k > 2) throw e; await P.attends(5000); }
  }
  try {
    console.log('Safari ' + W.capacites.browserVersion + (W.telephone ? ', ' + W.telephone.nom + ', iOS ' + W.telephone.ios : '')); await W.attends(() => !!(window.GG && GG.byId && GG.byId.quad), 90000); await P.attends(4000);
    const t = await W.ev('(' + TOILES + ')'); await W.evp(PREPARE); console.log('  toiles ' + t);
    for (const n of await W.evp(ETAPE, '')) { const h = new Date().toISOString().slice(11, 23); let x; try { x = await W.evp(ETAPE, n); } catch (e) { x = n + ' : LE PILOTE : ' + e.message.slice(0, 200); } console.log('  ' + h + '  ' + x); }
    P.incidents(t0, C).forEach(i => console.log('  TOMBÉ : ' + JSON.stringify([i.processus, i.exception, i.fin, i.asi, i.fil, (i.pile || []).slice(0, 14)]).slice(0, 3000)));
    journal(W, Math.min(15, Math.ceil((Date.now() - t0) / 60000)));
  } finally { await W.fermer(); }
  process.exit(0);
})().catch(e => { console.log('ÉCHEC', e.stack); process.exit(1); });
