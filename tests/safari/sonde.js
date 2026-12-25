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
    await W.ev(P.toilesDeLecture, true); (await W.evp(DESSINS)).forEach(l => console.log('dessin, toiles de lecture partout', l));
    console.log('cache', JSON.stringify(await W.evp(async () => { const r = await navigator.serviceWorker.getRegistration(), e = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; return { sw: !!r, actif: !!(r && r.active), place: e, noms: await caches.keys() }; }).catch(e => String(e))));
    console.log('erreurs', JSON.stringify(await W.ev(() => [window.__erreurs, window.__dehors])));
    console.log('mémoire', JSON.stringify(P.memoire()));
    await W.image(path.join(C, 'accueil-' + W.sur + '.png'));
  } finally { await W.fermer(); console.log(W.dit.join('').slice(0, 2000)); }
  process.exit(0);          /* le serveur de l’essai tourne à côté : sans cela, il tiendrait la machine une heure */
})().catch(e => { console.log('ÉCHEC', e.stack); process.exit(1); });
