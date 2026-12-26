/*
 * Une image du jeu arrive-t-elle entière dans la carte graphique d’Apple ? node tests/safari/crampons_images.js mac|iphone
 * La peinture d’une machine de « Crampons » y est envoyée par chaque chemin que le jeu emploie, dans chaque format, puis relue : un point, l’étage 3, l’étage d’un seul point (sa couleur moyenne).
 */
'use strict';
const P = require('./pilote.js'), SUR = process.argv[2] || 'mac';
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
(async () => {
  const u = await P.serveur(), W = await P.ouvrir({ sur: SUR, essais: 30 });
  try { await W.va(u); await P.attends(4000); console.log('Safari ' + W.capacites.browserVersion); (await W.evp(SONDE)).forEach(x => console.log('  ' + x)); } finally { await W.fermer(); }
  process.exit(0);
})().catch(e => { console.log('ÉCHEC', e.stack); process.exit(1); });
