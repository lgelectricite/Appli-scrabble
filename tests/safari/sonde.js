/* Ce que sait faire le Safari de la machine : node tests/safari/sonde.js mac|iphone. Versions, puce graphique, son, cache, mémoire, une image. */
'use strict';
const P = require('./pilote.js'), path = require('path'), C = process.env.GG_CAPTURES || path.join(__dirname, 'captures');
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
    console.log('cache', JSON.stringify(await W.evp(async () => { const r = await navigator.serviceWorker.getRegistration(), e = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; return { sw: !!r, actif: !!(r && r.active), place: e, noms: await caches.keys() }; }).catch(e => String(e))));
    console.log('erreurs', JSON.stringify(await W.ev(() => [window.__erreurs, window.__dehors])));
    console.log('mémoire', JSON.stringify(P.memoire()));
    await W.image(path.join(C, 'accueil-' + W.sur + '.png'));
  } finally { await W.fermer(); console.log(W.dit.join('').slice(0, 2000)); }
  process.exit(0);          /* le serveur de l’essai tourne à côté : sans cela, il tiendrait la machine une heure */
})().catch(e => { console.log('ÉCHEC', e.stack); process.exit(1); });
