/* Ce que sait faire le Safari de la machine : node tests/safari/sonde.js mac|iphone. Versions, puce graphique, son, cache, mémoire, une image. */
'use strict';
const P = require('./pilote.js'), path = require('path'), C = process.env.GG_CAPTURES || path.join(__dirname, 'captures');
/* Répéter une petite toile (createPattern), ce qui levait « The object is in an invalid state. » sur un Mac et empêchait de décoller ; et ce qui la remplace */
const DESSINS = () => {
  const toile = (n, o) => { const c = document.createElement('canvas'); c.width = c.height = n; c.x = c.getContext('2d', o); return c; };
  const grain = c => { const n = c.width, d = c.x.createImageData(n, n); for (let i = 0; i < n * n * 4; i += 4) { d.data[i] = 200; d.data[i + 1] = 100; d.data[i + 2] = 50; d.data[i + 3] = 255; } c.x.putImageData(d, 0, 0); return c; };
  const point = c => Array.from(c.x.getImageData(c.width >> 1, c.height >> 1, 1, 1).data).join('.');
  const essaie = (nom, f) => { let r; try { r = f(); } catch (e) { r = e.name + ' ' + e.message; } return nom + ' : ' + r; };
  const motif = g => { const c = toile(512), m = c.x.createPattern(g, 'repeat'); if (!m) return 'rien'; c.x.fillStyle = m; c.x.fillRect(0, 0, 512, 512); return point(c); };
  return [
    essaie('motif, points posés, 256', () => motif(grain(toile(256)))),
    essaie('motif, points posés, 160', () => motif(grain(toile(160)))),
    essaie('motif, points posés, 64', () => motif(grain(toile(64)))),
    essaie('motif, points posés, 512', () => motif(grain(toile(512)))),
    essaie('motif, toile peinte', () => { const g = toile(256); g.x.fillStyle = 'rgb(200,100,50)'; g.x.fillRect(0, 0, 256, 256); return motif(g); }),
    essaie('motif, toile relue', () => { const g = grain(toile(256)); g.x.getImageData(0, 0, 1, 1); return motif(g); }),
    essaie('motif, toile de lecture (willReadFrequently)', () => motif(grain(toile(256, { willReadFrequently: true })))),
    essaie('motif, toile sans page (OffscreenCanvas)', () => { const g = new OffscreenCanvas(256, 256); g.x = g.getContext('2d'); return motif(grain(g)); }),
    essaie('motif, deux fois la même toile', () => { const g = grain(toile(256)); let a; try { a = motif(g); } catch (e) { a = e.name; } return a + ' puis ' + motif(g); }),
    essaie('image collée (drawImage), points posés', () => { const g = grain(toile(256)), c = toile(512); c.x.drawImage(g, 0, 0, 512, 512); return point(c); }),
    essaie('toile en texte', () => grain(toile(256)).toDataURL().length + ' caractères'),
    essaie('texture', () => { const g = grain(toile(256)), w = document.createElement('canvas').getContext('webgl2'); w.bindTexture(w.TEXTURE_2D, w.createTexture()); w.texImage2D(w.TEXTURE_2D, 0, w.RGBA, w.RGBA, w.UNSIGNED_BYTE, g); return 'erreur ' + w.getError(); })
  ];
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
    (await W.ev(DESSINS)).forEach(l => console.log('dessin', l));
    console.log('cache', JSON.stringify(await W.evp(async () => { const r = await navigator.serviceWorker.getRegistration(), e = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; return { sw: !!r, actif: !!(r && r.active), place: e, noms: await caches.keys() }; }).catch(e => String(e))));
    console.log('erreurs', JSON.stringify(await W.ev(() => [window.__erreurs, window.__dehors])));
    console.log('mémoire', JSON.stringify(P.memoire()));
    await W.image(path.join(C, 'accueil-' + W.sur + '.png'));
  } finally { await W.fermer(); console.log(W.dit.join('').slice(0, 2000)); }
  process.exit(0);          /* le serveur de l’essai tourne à côté : sans cela, il tiendrait la machine une heure */
})().catch(e => { console.log('ÉCHEC', e.stack); process.exit(1); });
