/*
 * « Ciel d’Azur » dans le vrai Safari : node tests/safari/avion_europe.js mac|iphone
 * De Nice à Marseille en vol libre, comme le joueur : l’Europe téléchargée depuis le menu, la piste de Nice, la carte en vol, « Y aller », l’arrivée, en temps réel aux moments lourds.
 * La page tient-elle, combien de mémoire (page et puce graphique, comme l’iPhone les compte), quelles erreurs. GG_TOURS : combien de fois (défaut : 2).
 */
'use strict';
const P = require('./pilote.js'), path = require('path'), C = process.env.GG_CAPTURES || path.join(__dirname, 'captures');
const SUR = process.argv[2] || 'mac', TOURS = +process.env.GG_TOURS || 2, t0 = Date.now(), sec = () => ((Date.now() - t0) / 1000).toFixed(0) + ' s';
let W, U, tombees = 0; P.garde(33, () => sec()); const erreurs = new Set(), plafond = { page: 0, puce: 0 };
const mem = quoi => { const m = P.memoire(); plafond.page = Math.max(plafond.page, m.page); plafond.puce = Math.max(plafond.puce, m.puce); console.log('    ' + sec() + ', ' + quoi + ' : page ' + m.page + ' Mo, puce ' + m.puce + ' Mo'); return m; };
/* l’image de la page, et ce que dessine le jeu */
/* derrière une carte ouverte, le jeu ne redessine pas : relue là, l’image du jeu est noire, celle de l’écran suffit */
const photo = async (nom, carte) => { await W.image(path.join(C, nom + '.png')); if (!carte) console.log('    image ' + nom + ' : ' + await W.vue(path.join(C, nom + '-3d.jpg')).catch(e => e.message.slice(0, 120))); (await W.fautes()).forEach(f => console.log('    faute : ' + f.slice(0, 1100))); };
/* ce que contiennent, dans la carte graphique, les photos du sol en deux morceaux (« photosEnDeux », js/sim/monde.js) : clarté et teinte, à trois étages. Des zéros, et le sol est bleu */
const SOL = async () => {
  const j = GG.sim.test.jeu(), e = j.e, r = e.renderer, g = r.getContext(), l = [], vues = new Set();
  /* la scène ne se donne pas : on la prend au passage, à l’image suivante */
  const scenes = new Set(), dessine = r.render; r.render = function (s) { scenes.add(s); return dessine.apply(this, arguments); };
  await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ok, 0)))); r.render = dessine; if (!scenes.size) return ['aucune scène dessinée'];
  const f = g.createFramebuffer(), nom = c => ({ [g.FRAMEBUFFER_COMPLETE]: 'complet' })[c] || '0x' + c.toString(16);
  const lit = (t, etage, cote) => {
    const id = r.properties.get(t).__webglTexture; if (!id) return 'pas envoyée'; const p = new Uint8Array(4), avant = g.getParameter(g.READ_FRAMEBUFFER_BINDING); while (g.getError());
    g.bindFramebuffer(g.READ_FRAMEBUFFER, f); g.framebufferTexture2D(g.READ_FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, id, etage); const etat = nom(g.checkFramebufferStatus(g.READ_FRAMEBUFFER));
    const c = Math.max(1, cote >> etage) >> 1; g.readPixels(c, c, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); const x = g.getError(); g.framebufferTexture2D(g.READ_FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, null, 0); g.bindFramebuffer(g.READ_FRAMEBUFFER, avant); return p.join('.') + ' ' + etat + (x ? ' erreur ' + x : '');
  };
  scenes.forEach(s => s.traverse(o => { const m = o.material, u = m && m.uniforms; if (!u || !u.uPhotoA || l.length > 14) return; const t = u.uPhotoA.value; if (!t || vues.has(t)) return; vues.add(t); const w = t.image && t.image.width; l.push('photo ' + w + (t.teinte ? ', clarté ' + [0, 2, 5].map(n => lit(t, n, w)).join(' | ') + ', teinte ' + [0, 2, 5].map(n => lit(t.teinte, n, w >> 1)).join(' | ') : ', d’un bloc ' + lit(t, 0, w))); }));
  /* en Europe, une couche par tuile dans deux piles de textures (js/sim/europe-sol.js) */
  const pile = new Set(); scenes.forEach(s => s.traverse(o => { const u = o.material && o.material.uniforms; if (u && u.uClarte && u.uClarte.value && !pile.has(u.uClarte.value)) { pile.add(u.uClarte.value);
    const lu = (t, etage, couche, cote) => { const id = r.properties.get(t).__webglTexture; if (!id) return 'pas envoyée'; const p = new Uint8Array(4), avant = g.getParameter(g.READ_FRAMEBUFFER_BINDING); g.bindFramebuffer(g.READ_FRAMEBUFFER, f); g.framebufferTextureLayer(g.READ_FRAMEBUFFER, g.COLOR_ATTACHMENT0, id, etage, couche); const c = Math.max(1, cote >> etage) >> 1; g.readPixels(c, c, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); g.bindFramebuffer(g.READ_FRAMEBUFFER, avant); return p[0] + '.' + p[1]; };
    const n = u.uClarte.value.image.depth, dit = []; for (let k = 0; k < n; k += 4) dit.push(k + ' : ' + [0, 4].map(e => lu(u.uClarte.value, e, k, 512)).join('|') + ' et ' + [0, 3].map(e => lu(u.uTeinte.value, e, k, 256)).join('|')); while (g.getError()); l.push('Europe, ' + n + ' couches (clarté, étages 0 et 4, et teinte, 0 et 3) ; ' + dit.join(' ; ')); } }));
  g.deleteFramebuffer(f); return l.length ? l : ['aucune photo du sol'];
};
const debout = async () => { if (await W.ev(() => window.__vie) !== 'debout') throw new Error('la page a été rechargée'); };
async function accueil() {
  await W.va(U);
  await W.ev(() => { localStorage.setItem('gg-avion', JSON.stringify({ m: {}, vols: 3, reglages: { commande: 'doigt', assistance: 'realiste' }, libre: { avion: 'comete', heure: 11, ciel: 'beau', vent: 'calme', plan: { de: 'LFMN', noms: { de: 'Nice', vers: '' } } }, vus: {} })); localStorage.setItem('essai-oreille', '1'); return 1; });
  await W.va(U); await W.attends(() => !!(window.GG && GG.sim && GG.sim.charge)); console.log('    toiles ' + await W.ev(P.toilesDeLecture)); await W.guette(); await P.entre(W, 'avion', '[data-a="onglet"][data-v="libre"]', path.join(C, 'accueil.png'));
}
async function decolle() {
  await W.clique('[data-a="onglet"][data-v="libre"]'); await W.attends(() => !!document.querySelector('[data-a="eu-prend"], [data-a="decoller"]'), 60000); await P.attends(500);
  if (await W.ev(() => !!document.querySelector('[data-a="eu-prend"]'))) await W.clique('[data-a="eu-prend"]');
  await W.attends(() => !!document.querySelector('[data-a="decoller"]:not([disabled])'), 120000); await P.attends(500);
  await W.clique('[data-a="decoller"]'); await W.attends(() => !!(document.querySelector('[data-a="telecharger"]') || document.getElementById('sim-plein')), 60000);
  if (await W.ev(() => !!document.querySelector('[data-a="telecharger"]'))) { await W.clique('[data-a="telecharger"]'); await W.attends(() => !!document.querySelector('[data-a="decoller"]'), 240000); await P.attends(300); await W.clique('[data-a="decoller"]'); }
  await W.attends(() => !!(window.GG.sim && GG.sim.test && GG.sim.test.etat && GG.sim.test.etat()) || !document.getElementById('sim-plein') && !!document.querySelector('.az-erreur'), 180000);
  if (await W.ev(() => !(GG.sim.test && GG.sim.test.etat && GG.sim.test.etat()))) throw new Error('le vol n’a pas pu partir');
}
const lis = () => W.ev(() => { const j = GG.sim.test.jeu(); if (!j) return null; const P = j.P, a = P.a, o = j.m.origine || { x: 0, z: 0 }; return { europe: !!P.europe, phase: P.phase, cause: P.cause, X: Math.round(a.x + o.x), Z: Math.round(a.z + o.z), y: Math.round(a.y), vi: Math.round(a.vi), auSol: a.auSol, qualite: j.e.qualite, niveau: window.ENTEND ? +ENTEND().toFixed(4) : -1, images: window.__images }; });
/* en temps réel, dessin et son compris */
async function vole(s, quoi) { const i = (await lis()).images, a = Date.now(); let haut = 0; while (Date.now() - a < s * 1000) { await P.attends(2500); await debout(); const q = await lis(); haut = Math.max(haut, q.niveau); } const q = await lis(); console.log('    ' + quoi + ' : ' + ((q.images - i) / (Date.now() - a) * 1000).toFixed(0) + ' images/s, son ' + haut.toFixed(3) + ', ' + JSON.stringify(q)); mem(quoi); return q; }
const droit = h => W.ev(h => { const b = (x, a, c) => Math.max(a, Math.min(c, x)); GG.sim.test.commander((dt, P) => { const a = P.a; return { tangage: b((h - a.y) / 250 - a.vz / 12, -0.4, 0.4), roulis: b(-a.roulis / 25, -0.6, 0.6), lacet: 0, gaz: 0.7, freins: 0, actions: [] }; }); return 1; }, h);
async function quitte() { await W.clique('.sim-cmd [data-id="pause"]'); await W.attends(() => !!document.querySelector('.av-pause [data-a="quitter"]')); await P.attends(700); await W.clique('.av-pause [data-a="quitter"]'); await W.attends(() => !document.getElementById('sim-plein'), 30000); await P.attends(4000); mem('rentré au menu'); }

async function marseille(tour) {
  await decolle(); await vole(6, 'Nice, sur la piste'); await photo('piste-' + tour); (await W.evp(SOL)).forEach(l => console.log('    sol : ' + l)); await droit(2400);
  /* en l’air, à trente kilomètres à l’ouest de Nice, cap sur Marseille */
  await W.ev(() => { const j = GG.sim.test.jeu(), P = j.P, a = P.a, o = j.m.origine || { x: 0, z: 0 }, n = GG.sim.europe.charge.prete().aeroport('LFMN'); GG.sim.vol.replacer(a, { x: n.x - 30000 - o.x, y: 2400, z: n.z - o.z, cap: 262, vitesse: P.fiche.vitesses.vref * 2, pente: 0, gaz: 0.7, volets: 0, train: false, carburant: a.carburant, assistance: P.assiste ? 'assiste' : 'realiste' }); P.enVol = 1; P.c.train = false; P.c.volets = 0; return 1; });
  await vole(25, 'en vol, au-dessus de l’Europe'); await photo('europe-' + tour); (await W.evp(SOL)).filter(l => /Europe/.test(l)).forEach(l => console.log('    sol : ' + l));
  await W.clique('.sim-cmd [data-id="carte"]'); await W.attends(() => !!document.querySelector('.av-carte')); await P.attends(700); await W.clique('.av-carte [data-a="moins"]'); await P.attends(1000);
  const v = await W.ev(() => { const c = GG.sim.test.jeu().carte(), a = GG.sim.europe.charge.prete().aeroport('LFML'), v = c.C.vue(), t = document.querySelector('.av-ca-toile'); const x = t.clientWidth / 2 + (a.x - v.x) / v.mpp, y = t.clientHeight / 2 + (a.z - v.z) / v.mpp, r = t.getBoundingClientRect(), couche = r.width > r.height === t.clientWidth > t.clientHeight; return couche ? [r.left + x, r.top + y] : [r.right - y, r.top + x]; });
  await W.doigt(v[0], v[1]); await W.attends(() => !!document.querySelector('.av-carte.fiche'), 15000); await P.attends(600); await photo('marseille-' + tour, true);
  await W.clique('.av-carte [data-a="aller"]'); await W.attends(() => !!document.querySelector('.av-carte [data-a="laisser"]')); await W.clique('.av-carte [data-a="laisser"]'); await W.attends(() => GG.sim.test.jeu().P.pilote.etat.engage); await W.clique('.av-carte [data-a="fermer"]'); await W.ev(() => { GG.sim.test.commander(null); return 1; });
  let q; for (let i = 0; i < 60; i++) { await W.ev(() => { for (let k = 0; k < 6; k++) GG.sim.test.avancer(10, true); return 1; }); q = i % 3 === 2 ? await vole(5, 'vers Marseille') : await lis(); await debout(); if (q.phase !== 'vol' || q.auSol && q.vi < 25) break; }
  await vole(8, 'à Marseille'); await photo('pose-' + tour); if (q.phase !== 'vol' || !q.auSol) erreurs.add('pas posé à Marseille : ' + JSON.stringify(q)); (await W.ev(() => (window.__erreurs || []).splice(0))).forEach(e => erreurs.add(e)); await quitte();
}

(async () => {
  U = await P.serveur(process.env.GG_SANS); console.log('essayé : ' + U); const ouvre = async () => { W = await P.ouvrir({ sur: SUR, appareil: process.env.GG_APPAREIL }); if (SUR === 'mac') await W.taille(956, 530); await accueil(); if (SUR !== 'mac') console.log('    couché : ' + await P.couche(W)); };
  await ouvre(); console.log('Safari ' + W.capacites.browserVersion + (W.telephone ? ', ' + W.telephone.nom + ', iOS ' + W.telephone.ios : ', macOS ' + W.capacites['safari:platformVersion']) + ', page ' + JSON.stringify(await W.ev(() => [innerWidth, innerHeight, devicePixelRatio]))); mem('menu');
  for (let tour = 1; tour <= TOURS; tour++) {
    try { await marseille(tour); console.log('  OK  ' + tour + ' de Nice à Marseille, ' + sec()); } catch (e) {
      (await W.fautes()).forEach(f => console.log('    faute : ' + f.slice(0, 1100)));
      const vie = await W.ev(() => window.__vie).catch(x => 'session perdue (' + x.message.slice(0, 80) + ')'), tombe = vie !== 'debout'; if (tombe) tombees++; else erreurs.add(e.message.slice(0, 300));
      console.log('  FAIL ' + tour + ' : ' + (tombe ? 'LA PAGE EST TOMBÉE' : 'arrêt') + ', ' + sec() + ' : ' + e.message.slice(0, 300) + ' [' + vie + ']'); await W.image(path.join(C, 'arret-' + tour + '.png')).catch(() => {}); await W.fermer(); await P.attends(4000); if (tour < TOURS) await ouvre();
    }
  }
  await W.fermer(); await P.attends(3000); const inc = P.incidents(t0, path.join(C, 'incidents')).filter(x => /WebKit|Safari/.test(x.processus || x.fichier)); inc.forEach(x => console.log('incident ' + JSON.stringify(x, null, 1)));
  erreurs.forEach(e => console.log('  erreur : ' + e.slice(0, 400)));
  console.log('\n' + TOURS + ' vol(s), ' + tombees + ' page(s) tombée(s), ' + erreurs.size + ' erreur(s), ' + inc.length + ' rapport(s) d’incident ; au plus haut : page ' + plafond.page + ' Mo, puce ' + plafond.puce + ' Mo'); process.exit(tombees || erreurs.size ? 1 : 0);
})().catch(e => { console.log('ÉCHEC', e.stack); process.exit(1); });
