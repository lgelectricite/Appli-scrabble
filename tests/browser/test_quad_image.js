/*
 * « Crampons », l’image pour de bon : la vraie partie, dessinée, aux endroits les plus chargés des trois terrains (relevés le 24 décembre 2026).
 *   - par image, ombres comprises : 180 appels de dessin et 350 000 triangles au plus (docs/JEU-QUAD.md, § 6.1) ;
 *   - ce que Safari réserverait à chaque image reste petit (tests/outils/memoire-safari.js ; le piège est raconté dans docs/JEUX-3D.md, § 4.4) ;
 *   - aucun nuanceur ne lit plus d’images qu’un iPhone n’en permet (tests/outils/limites-iphone.js) : le sol en lit seize sur seize ;
 *   - les maisons du bord des pistes sont bâties en volume, remplacent celles du décor commun et tiennent leurs propres plafonds (§ 6.3) ;
 *   - quand le téléphone peine, ce que l’image a déjà ôté ne revient pas ; on voit vraiment quelque chose, aucune erreur, et tout est rangé quand on quitte.
 *
 *   GG_URL=http://localhost:8642/index.html node tests/browser/test_quad_image.js [barnabe] [esterel] [esteron] [eco|normale|haute] [fine] [sanglier|grillon|sauterelle|tarasque] [partout|partout=1/3] [vieille]
 *
 * Sans rien : les trois terrains, en « normale », la qualité que prend un iPhone ; la Tarasque à l’Estérel, le Sanglier ailleurs. On compte sans peindre (tests/outils/dessin-muet.js), sauf une image par lieu, regardée : une à deux minutes par
 * terrain sans carte graphique. « fine » : avec la haute finesse (photo à 20 cm, relief à 50 cm, grandes matières), comme sur un téléphone qui l’a prise. « partout » : en plus, on suit toutes les pistes du terrain à 72 km/h, et chaque image doit tenir (dix minutes ; « partout=1/3 » : le premier tiers des pistes, à lancer
 * côte à côte avec les deux autres). La forêt a toujours le temps de se planter (l’horloge de la page est ralentie pendant que l’on compte) : les chiffres ne dépendent pas de la vitesse de la machine.
 * Pour finir, un terrain sur une vieille puce (« vieille » : lui seul) : celle de l’iPhone simulé d’Apple, qui ne sait ni comparer deux profondeurs ni garder les réductions des images serrées.
 * Le 26 décembre 2026, 50,8 km de l’Estérel en « haute » et haute finesse, maisons et pays au-delà du bord compris : 293 682 triangles et 77 appels au pire, 240 836 en moyenne.
 */
const path = require('path');
const { chromium } = require('playwright');
const SITE = process.env.GG_URL || 'http://localhost:8642/index.html', demande = process.argv.slice(2);
const QUALITE = demande.find(q => /^(eco|normale|haute)$/.test(q)) || 'normale', FINE = demande.indexOf('fine') >= 0, MACHINE = demande.find(q => /^(sanglier|grillon|sauterelle|tarasque)$/.test(q)), PARTOUT = /^partout(?:=(\d+)\/(\d+))?$/.exec(demande.find(q => /^partout/.test(q)) || '');
/* x, z (repère du monde), cap : là où l’image coûte le plus */
const LIEUX = {
  barnabe: { heure: 8.5, vehicule: 'sanglier', l: [['le lapiaz', -14572.5, -10721.5, 240], ['le hameau', -13917, -11092, 200], ['entre les maisons', -13560, -10953, 90]] },
  esterel: { heure: 13, vehicule: 'tarasque', l: [['la spéciale, au mètre 1191', -21363, 18436, 48], ['la spéciale, au mètre 242', -21643, 19144, 55], ['vers la mer', -21290, 18352, 38], ['l’avenue des villas', -20784, 17400, 45]] },
  esteron: { heure: 17, vehicule: 'sanglier', l: [['au-dessus des gorges', -2162, -18116, 250], ['le gué', -2875, -19089, 20], ['au pied du village', -2463, -18673, 45]] }
};
let failures = 0, essayees = 0;
/* et au bord de la carte, là où le pays qui continue au-delà coûte le plus */
for (const [c, x, z, cap] of [['barnabe', -15205, -9843, 140], ['esterel', -22722.8, 19396.6, 355], ['esteron', -4120.2, -17523.9, 23]]) LIEUX[c].l.push(['au bord de la carte', x, z, cap]);
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e).slice(0, 600) : '')); }
}
const attends = ms => new Promise(ok => setTimeout(ok, ms));

/* dans la page : une horloge que l’on ralentit. Ce qui se prépare « tant de millisecondes par image » (les plantes, le sol) a alors toute la place qu’il lui faut, même sur une machine d’essai surchargée */
function horloge() {
  const vrai = performance.now.bind(performance); let t = vrai(), b = t, k = 1;
  performance.now = () => b + (vrai() - t) * k;
  window.__allure = q => { const n = performance.now(); t = vrai(); b = n; k = q; };
}
/* dans la page : une carte graphique comme celle que Safari trouve dans l’iPhone simulé d’Apple. Toute comparaison de profondeurs répond « à l’ombre » ; des images serrées, les réductions se perdent (ASTC : celles en sRVB ; ETC2 : toutes) */
function vieillePuce() {
  window.__vieillePuce = g => {
    const regle = g.texParameteri; g.texParameteri = function (cible, nom, v) { return regle.call(this, cible, nom, nom === 0x884D ? 0x0200 : v); };
    for (const [k, i] of [['compressedTexImage2D', 2], ['compressedTexSubImage2D', 6], ['compressedTexImage3D', 2], ['compressedTexSubImage3D', 8]]) { const f = g[k]; g[k] = function (...a) {
      const rien = a[1] > 0 && (a[i] >= 0x93D0 && a[i] <= 0x93DD || a[i] >= 0x9270 && a[i] <= 0x9279), astc = a[i] >= 0x93D0;
      return f.apply(this, a.map(x => { if (!rien || !ArrayBuffer.isView(x)) return x; const o = new Uint8Array(x.byteLength); if (astc) for (let j = 0; j < o.length; j += 16) o.set([0xFC, 0xFD, 255, 255, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 255, 255], j); return o; }));
    }; }
  };
}
/* dans la page : une image comptée, toutes passes et toutes ombres ensemble. Le jeu remet le compteur du moteur à zéro au début de chaque image, jamais entre deux passes (info.autoReset = false) :
 * après chaque passe, le moteur dit donc le total depuis le début de l’image. Les additionner compterait plusieurs fois les premières */
function compteur() {
  const P = GG.sim.test.jeu(), R = P.e.renderer, rend = R.render, I = R.info; let a = 0, t = 0, d = [];
  R.render = function () { const n = rend.apply(R, arguments), i = I.render; d.push((i.calls - a) + '/' + (i.triangles - t)); a = i.calls; t = i.triangles; return n; };
  window.__image = dt => { a = t = 0; d = []; P.dessiner(dt); window.__safari.clore(); return { appels: a, triangles: t, passes: d.join(' + '), cumul: !I.autoReset }; };
  window.__image.fin = () => { R.render = rend; };
}

async function partout(p, part, parts) {
  return p.evaluate(async ([part, parts]) => {
    const T = GG.sim.test, P = T.jeu(), QP = GG.sim.quadPhysique, S = P.S, hauts = [], o = { images: 0, metres: 0, trop: 0, appels: 0, triangles: 0, somme: 0 };
    window.__muet = true; window.__allure(0.1);
    try {
      for (const [k, q] of S.pistes.entries()) {
        if (k % parts !== part - 1) continue;
        const l = q.pts, n = l.length / 2, cap = i => { const a = Math.max(0, Math.min(n - 2, i)); return (Math.atan2(l[2 * a + 2] - l[2 * a], l[2 * a + 1] - l[2 * a + 3]) * 180 / Math.PI + 360) % 360; };
        T.geler(false); await T.aller(l[0], l[1], cap(0)); T.geler(true);
        for (let i = 0; i < 4; i++) window.__image(0.1);
        for (let i = 0; i < n; i++) {
          QP.replacer(P.moi.v, { x: l[2 * i], z: l[2 * i + 1], cap: cap(i), vitesse: 20 }); S.fenetre.suivre(l[2 * i], l[2 * i + 1], 4, 0, 0);
          const r = window.__image(0.1); o.images++; o.metres += 2; o.somme += r.triangles; if (r.triangles > 350000) o.trop++; o.appels = Math.max(o.appels, r.appels); o.triangles = Math.max(o.triangles, r.triangles);
          if (r.triangles > 320000 && (!hauts.length || r.triangles > hauts[hauts.length - 1].triangles || hauts.length < 40)) { hauts.push(Object.assign(r, { piste: q.nom, x: Math.round(l[2 * i]), z: Math.round(l[2 * i + 1]), cap: Math.round(cap(i)) })); hauts.sort((a, b) => b.triangles - a.triangles); hauts.length = Math.min(hauts.length, 40); }
          if (i % 12 === 0) await new Promise(f => setTimeout(f, 0));
        }
      }
    } finally { window.__muet = false; window.__allure(1); }
    o.moyenne = Math.round(o.somme / Math.max(1, o.images)); o.hauts = hauts; return o;
  }, [part, parts]);
}

async function terrain(b, carte, vieille) {
  const L = LIEUX[carte];
  console.log('--- ' + carte + ', qualité ' + QUALITE + (FINE ? ', haute finesse' : '') + (vieille ? ', sur une vieille puce' : '') + ' ---');
  const ctx = await b.newContext({ viewport: { width: 667, height: 331 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage(), erreurs = [];
  p.setDefaultTimeout(900000);
  p.on('pageerror', e => erreurs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text()) || /repère absent/.test(m.text())) erreurs.push(m.text().slice(0, 300)); });      /* « repère absent » : le monde commun a changé, et une retouche du quad ne s’y pose plus */
  await p.addInitScript(horloge); await p.addInitScript(vieillePuce); if (vieille) await p.addInitScript(() => window.__vieillePuce(WebGL2RenderingContext.prototype));
  await p.addInitScript(require(path.join(__dirname, '..', 'outils', 'dessin-muet.js')));
  await p.addInitScript(require(path.join(__dirname, '..', 'outils', 'memoire-safari.js')));
  await p.addInitScript(require(path.join(__dirname, '..', 'outils', 'limites-iphone.js')));
  await p.addInitScript(() => { delete Element.prototype.requestFullscreen; delete Element.prototype.webkitRequestFullscreen; });
  /* une image haute comme sur un téléphone, et qui le reste : quand la machine d’essai peine, le jeu réduit l’image ; le quad, devenu petit, passerait dans sa version de loin, plus légère de 60 000 triangles */
  await p.addInitScript(() => { const i = setInterval(() => { const E = window.GG && GG.sim && GG.sim.ecran; if (!E) return; const ouvrir = E.ouvrir; E.ouvrir = o => ouvrir(Object.assign({}, o, { echelleFixe: 1.6 })); clearInterval(i); }, 2); });
  if (FINE) await p.addInitScript(() => { const i = setInterval(() => { const Q = window.GG && GG.sim && GG.sim.quadCharge; if (!Q) return; const jeu = Q.jeu; Q.jeu = c => jeu(Object.assign({}, c, { hd: true })); clearInterval(i); }, 2); });      // tout de suite, sans attendre que le fond l’apporte
  await p.route(/open-meteo\.com/, r => r.abort());
  await p.goto(SITE);
  await p.evaluate(([carte, qualite, L]) => localStorage.setItem('gg-quad', JSON.stringify({ m: { 'premiers-tours': { e: [1, 1, 1] }, 'quatre-roues': { e: [1, 1, 1] } }, sorties: 3, reglages: { qualite, commande: 'doigt', son: 0 },
    libre: { carte, vehicule: L.vehicule, heure: L.heure, ciel: 'beau' } })), [carte, QUALITE, Object.assign({}, L, MACHINE ? { vehicule: MACHINE } : {})]);
  await p.reload(); await p.click('.game-tile[data-g="quad"]'); await p.click('[data-a="onglet"][data-v="libre"]'); await attends(400);
  const toiles = await p.evaluate(() => document.querySelectorAll('canvas').length);
  await p.click('[data-a="balade"]');
  /* le terrain se télécharge si l’on n’a jamais joué ici, puis la partie s’ouvre */
  for (let i = 0; i < 2; i++) {
    await p.waitForFunction(() => document.querySelector('[data-a="telecharger"]:enabled, [data-a="partir-pret"]:enabled') || document.getElementById('sim-plein')); await attends(500);
    for (const a of ['telecharger', 'partir-pret']) if (await p.locator('[data-a="' + a + '"]:enabled').count() && !await p.locator('#sim-plein').count()) { await p.click('[data-a="' + a + '"]'); await attends(500); }
    if (await p.locator('#sim-plein').count()) break;
  }
  await p.waitForFunction(() => window.GG.sim && GG.sim.test && GG.sim.test.etat && GG.sim.test.etat() && GG.sim.test.etat().phase === 'route');
  await p.evaluate(() => { GG.sim.test.geler(true); });
  const charge = await p.evaluate(() => { window.__safari.clore(); return window.__safari.lis(); });
  check('pendant le chargement, chaque image réserve peu (' + charge.reecrit + ' Mo d’indices, ' + charge.copies + ' Mo de copies au pire)', charge.reecrit < 20 && charge.copies < 40, charge);

  if (FINE) check('la haute finesse est là : la photo fine est dans le sol', await p.evaluate(() => { const s = GG.sim.test.jeu().D.stats(); return !!s.photo; }), await p.evaluate(() => GG.sim.test.jeu().D.stats()));
  await p.evaluate(compteur);
  let maisons = 0, ombre = 0;
  for (const [nom, x, z, cap] of vieille ? L.l.slice(0, 1) : L.l) {
    const r = await p.evaluate(async ([x, z, cap]) => {
      const T = GG.sim.test, P = T.jeu(), S = window.__safari, R = P.e.renderer, o = { appels: 0, triangles: 0, images: 0, passes: '', cumul: true, maisons: 0, ombre: 0 };
      T.geler(false); await T.aller(x, z, cap); T.geler(true); T.commander(() => ({ direction: 0, gaz: 0.5, freins: 0 }));
      window.__muet = true; window.__allure(0.1);
      try {
        for (let i = 0; i < 24; i++) { T.avancer(0.1, true); window.__image(0.1); }                                                     // le paysage se remplit autour de la machine
        o.reste = P.n.stats().attente; S.vider();
        for (let i = 0; i < 48; i++) {                                                                                                  // et l’on roule, image par image
          P.avance(1 / 30, 40); const q = window.__image(1 / 30);
          if (q.triangles > o.triangles) { o.triangles = q.triangles; o.passes = q.passes; } o.appels = Math.max(o.appels, q.appels); o.cumul = o.cumul && q.cumul; o.images++; if (P.D.maisons) { const m = P.D.maisons.stats(); o.maisons = Math.max(o.maisons, m.triangles + m.ombre); o.ombre = Math.max(o.ombre, m.ombre); }
          if (i % 8 === 0) await new Promise(f => setTimeout(f, 0));
        }
      } finally { window.__muet = false; window.__allure(1); }
      P.dessiner(0);
      const c = document.createElement('canvas'); c.width = 160; c.height = 80; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(R.domElement, 0, 0, 160, 80);
      const px = g.getImageData(0, 0, 160, 80).data, teintes = new Set(); for (let i = 0; i < px.length; i += 28) teintes.add((px[i] >> 3) << 10 | (px[i + 1] >> 3) << 5 | px[i + 2] >> 3);
      o.teintes = teintes.size; o.safari = S.lis(); return o;
    }, [x, z, cap]);
    check(nom + ' : l’image n’est pas vide (' + r.teintes + ' teintes)', r.teintes > 60, r.teintes);
    check('  ' + r.appels + ' appels sur 180, ' + r.triangles + ' triangles sur 350 000 (' + r.passes + ' ; ' + r.reste + ' plantes en attente)', r.cumul && r.appels > 10 && r.triangles > 50000 && r.appels <= 180 && r.triangles <= 350000, r);
    maisons = Math.max(maisons, r.maisons); ombre = Math.max(ombre, r.ombre);
    check('  sur un iPhone, chaque image réserve peu (' + r.safari.reecrit + ' Mo d’indices, ' + r.safari.copies + ' Mo de copies au pire)', r.safari.images >= 24 && r.safari.reecrit < 20 && r.safari.copies < 8, r.safari);
  }
  if (vieille) {
    const v = await p.evaluate(() => { const D = GG.sim.test.jeu().D, U = D.uniformes; return [D.monde.lumiereSoleil.castShadow, U.uFixeR.value.w, !!U.uFixe.value, !!U.uFine.value]; });
    check('sur une puce qui ne sait pas comparer les profondeurs, le jeu calcule ses ombres : rien n’est à l’ombre à tort', !v.some(Boolean), v);
    await p.evaluate(() => { window.__image.fin(); GG.sim.test.geler(false); GG.sim.test.jeu().quitter(); }); check('aucune erreur', !erreurs.length, erreurs.slice(0, 4)); await ctx.close(); return;
  }
  /* les maisons du bord des pistes : bâties, aucune boîte du décor commun dessous, et dans leurs plafonds */
  const bati = await p.evaluate(() => { const P = GG.sim.test.jeu(), M = window.__maisons = P.D.maisons; return M ? Object.assign({ fixe: !!M.objet().userData.fixe }, M.stats()) : null; });
  check('les maisons sont bâties : ' + (bati ? bati.maisons + ', dont ' + bati.caches + ' ôtées au décor commun, ' + Math.round(bati.octets / 1e4) / 100 + ' Mo de géométrie, ' + Math.round(bati.textures / 1e4) / 100 + ' Mo d’images' : 'aucune'), bati && bati.maisons > 30 && bati.caches >= bati.maisons && bati.fixe && bati.octets <= 4 * 1048576 && bati.textures <= 2.2 * 1048576 && (!FINE || bati.images), bati);
  check('  elles coûtent ' + maisons + ' triangles au pire, ombres comprises, et projettent (' + ombre + ')', maisons > 500 && maisons <= 22000 && (ombre > 0 || QUALITE === 'eco'), bati);
  /* au-delà du carré, le pays continue : le sol montré un demi-mètre après le bord, contre celui d’un demi-mètre avant ; puis au bout, où il rejoint le relief commun */
  const bord = await p.evaluate(() => {
    const P = GG.sim.test.jeu(), S = P.S, m = P.D.monde, C = S.cote, O = m.quad.ourlet, cm = v => Math.round(v * 100) / 100; let marche = 0, bout = 0;
    for (let u = 4; u < C; u += 8) for (const [x, z, a, b] of [[u, 0, 0, -1], [u, C, 0, 1], [0, u, -1, 0], [C, u, 1, 0]]) {
      const X = S.x0 + x, Z = S.z0 + z, h = d => m.hauteur(X + a * d, Z + b * d);
      marche = Math.max(marche, Math.abs(h(0.5) - S.base(X - a * 0.5, Z - b * 0.5))); bout = Math.max(bout, Math.abs(h(O - 0.5) - h(O)));
    }
    /* chaque plante semée là-bas tient au sol que l’on y voit (en éco, le jeu en sème moins, et moins loin) ; en mer, rien ne sort de l’eau (à l’Estéron, cette eau-là est un lac, à 94 m) */
    const o = { marche: cm(marche), bout: cm(bout), plantes: 0, ecart: 0, mer: 0, terre: 0, montee: 0 }, dehors = (x, z) => Math.max(S.x0 - x, x - S.x0 - C, S.z0 - z, z - S.z0 - C);
    P.n.semees((x, y, z) => { if (dehors(x, z) > 0) { o.plantes++; o.ecart = Math.max(o.ecart, cm(Math.abs(y - m.hauteur(x, z)))); } });
    for (let x = S.x0 - O + 16; x < S.x0 + C + O; x += 32) for (let z = S.z0 - O + 16; z < S.z0 + C + O; z += 32) if (dehors(x, z) > 64 && m.distRivage(x, z) < -48) o[m.hauteur(x, z) < 0 ? 'mer' : 'terre']++;
    /* une route qui sort ne grimpe pas comme un toboggan : son reflet, suivi depuis le bord, tant qu’on le montre ; la montée sur vingt-quatre mètres */
    for (const q of S.pistes) if (q.largeur >= 3.5) for (const s of [1, -1]) {
      const l = [], y = []; for (let i = 0; i < q.pts.length; i += 2) l.push([q.pts[i], q.pts[i + 1]]); if (s < 0) l.reverse();
      const [a, b] = l[0], d = -dehors(a, b), kx = d === a - S.x0 ? 2 * S.x0 : d === S.x0 + C - a ? 2 * (S.x0 + C) : 0, kz = d === b - S.z0 ? 2 * S.z0 : 2 * (S.z0 + C); if (d > 12) continue;
      for (let i = 1, r = 0; i < l.length; i++) {
        const u = l[i][0] - l[i - 1][0], v = l[i][1] - l[i - 1][1], n = Math.hypot(u, v);
        for (; r < n; r += 4) { let x = l[i - 1][0] + u * r / n, z = l[i - 1][1] + v * r / n; if (kx) x = kx - x; else z = kz - z; const e = dehors(x, z); y.push(e < 0 || e > O - 12 || m.quad.grimpe(x - S.x0, z - S.z0) ? null : [m.hauteur(x, z), e]); } r -= n;
      }
      for (let i = 6; i < y.length; i++) if (y[i] && y[i - 6] && y[i][1] > y[i - 6][1]) o.montee = Math.max(o.montee, cm((y[i][0] - y[i - 6][0]) / 24));
    }
    o.bande = [2850, 2896, 2930].map(x => m.quad.grimpe(x, 2560));                       // à l’Estérel : la crête que l’on voit du balcon, face à la mer
    return o;
  });
  check('au bord de la carte, le pays continue sans marche (' + bord.marche + ' m au pire ; ' + bord.bout + ' m au bout)', bord.marche < 1.5 && bord.bout < 3, bord);
  check('  ses plantes tiennent au sol (' + bord.plantes + ', à ' + bord.ecart + ' m près) ; ses routes montent de ' + Math.round(bord.montee * 100) + ' % au plus' + (carte === 'esterel' ? ' ; la mer reste la mer (' + bord.mer + ' endroits) ; pas de carré clair entre deux bois sur la crête' : ''), bord.plantes > (QUALITE === 'eco' ? 100 : 500) && bord.ecart < 1 && bord.montee <= 0.3 && (carte !== 'esterel' || bord.mer > 100 && bord.terre === 0 && bord.bande.every(Boolean)), bord);
  /*
   * Les arbres lointains que quad-decor.js laisse de côté (elaguer) sont bien ceux que le nuanceur efface : tout autour, et sans les plantes proches qui les cachent, la même image avec eux ; une autre s’il en manquait la moitié.
   * Un carré vide compte s’il a été rangé d’ici ; sinon c’est que l’horizon le cache, depuis un autre endroit, et ses arbres n’ont pas à paraître.
   * La machine est reposée au bord de la carte, frein serré : où elle s’arrête après avoir roulé dépend de son moteur, et d’un creux on ne verrait aucun arbre.
   * Et si une crête les cache tous (Estérel : selon ce qui est déjà chargé, de 0 à 47 points à voir), l’épreuve ne dirait rien : on va au lieu d’avant, jusqu’à en voir. Aucun lieu visité n’a droit à un écart.
   */
  const loin = { dessines: 0, semes: 0, ecart: 0, moitie: 0, lieux: [] };
  for (const lieu of L.l.slice().reverse()) {
    const q = await p.evaluate(async ([x, z, cap]) => {
      const T = GG.sim.test; T.geler(false); await T.aller(x, z, cap); T.geler(true); T.commander(() => ({ direction: 0, gaz: 0, freins: 1 })); for (let i = 0; i < 6; i++) { T.avancer(0.1, true); window.__image(0.1); }
      const P = T.jeu(), R = P.e.renderer, gl = R.getContext(), L = gl.drawingBufferWidth, H = gl.drawingBufferHeight, cam = P.K.cam, Y = new THREE.Vector3(0, 1, 0); let s = P.moi.m.groupe; while (s.parent) s = s.parent;
      const pres = s.getObjectByName('nature'), ici = f => Math.abs(f.x + P.S.x0 - cam.position.x) + Math.abs(f.y - cam.position.y) + Math.abs(f.z + P.S.z0 - cam.position.z) < 25, somme = t => t.reduce((x, y) => x + y, 0);
      const l = s.getObjectByName('decor').children.filter(q => q.name === 'arbres' && q.userData.rang && (q.visible || !q.geometry.instanceCount && ici(q.userData.rang)));
      const n = l.map(q => q.geometry.instanceCount), tous = l.map(q => q.userData.rang.n), o = { dessines: somme(n), semes: somme(tous), ecart: 0, moitie: 0 };
      const voir = t => {
        l.forEach((q, i) => { const g = q.geometry; g.instanceCount = t[i]; q.visible = t[i] > 0; for (const x of [g.attributes.iA, g.attributes.iB]) { x.updateRanges[0].count = Math.max(4, t[i] * 4); x.needsUpdate = true; } });
        R.render(s, cam); const px = new Uint8Array(L * H * 4); gl.readPixels(0, 0, L, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return new Uint32Array(px.buffer);
      };
      pres.visible = false;
      for (let k = 0; k < 4; k++) {
        cam.rotateOnWorldAxis(Y, Math.PI / 2); const a = voir(n), ecart = t => a.reduce((x, y, i) => x + (y !== t[i]), 0);
        if (!o.moitie) o.moitie = ecart(voir(n.map(x => x >> 1))); o.ecart += ecart(voir(tous));
      }
      pres.visible = true; return o;
    }, lieu.slice(1));
    loin.lieux.push(lieu[0]); loin.ecart += q.ecart; loin.moitie = q.moitie; loin.dessines = q.dessines; loin.semes = q.semes; if (q.moitie || q.ecart) break;
  }
  check('  les arbres lointains, ' + loin.lieux[loin.lieux.length - 1] + ' : ' + loin.dessines + ' dessinés sur ' + loin.semes + ' semés, la même image (' + loin.ecart + ' points d’écart ; ' + loin.moitie + ' s’il en manquait la moitié)', loin.ecart === 0 && loin.moitie > 0 && loin.dessines < loin.semes, loin);
  if (PARTOUT) {
    const o = await partout(p, +PARTOUT[1] || 1, +PARTOUT[2] || 1);
    check((PARTOUT[2] ? 'les pistes, part ' + PARTOUT[1] + ' sur ' + PARTOUT[2] + ', ' : 'toutes les pistes, ') + Math.round(o.metres / 100) / 10 + ' km : ' + o.appels + ' appels et ' + o.triangles + ' triangles au pire, ' + o.moyenne + ' en moyenne, ' + o.trop + ' images de trop sur ' + o.images, o.images > 500 && o.trop === 0 && o.appels <= 180, o.hauts.slice(0, 8));
    if (process.env.HAUTS) require('fs').writeFileSync(process.env.HAUTS, JSON.stringify(o, null, 1));
  }
  const lu = await p.evaluate(() => window.__limites(GG.sim.test.jeu().e.renderer));
  check('sur un iPhone, les ' + lu.nuanceurs + ' nuanceurs se relient : seize images et 1 024 vecteurs au plus par étage', lu.nuanceurs > 20 && !lu.images.length && !lu.uniformes.length, lu);
  if (QUALITE !== 'eco') {
    /* le téléphone peine : la partie demande un cran, alors que l’image en avait déjà pris deux */
    const cran = await p.evaluate(() => { const P = GG.sim.test.jeu(), n = P.n, f = n.alleger, l = []; n.alleger = k => { l.push(k); f(k); }; window.__muet = true; try { P.D.alleger(2); window.__image(1 / 30); P.D.alleger(0); window.__image(1 / 30); const avant = l[l.length - 1]; n.alleger(1); P.D.alleger(1); window.__image(1 / 30); return [avant, l[l.length - 1], l]; } finally { window.__muet = false; n.alleger = f; } });
    check('quand le téléphone peine, les arbres que l’image avait ôtés ne reviennent pas', cran[0] === 2 && cran[1] === 2, cran);
  }
  await p.evaluate(() => { window.__image.fin(); GG.sim.test.geler(false); GG.sim.test.jeu().quitter(); });
  await p.waitForFunction(() => !document.getElementById('sim-plein') && !(GG.sim.ecran.actuel && GG.sim.ecran.actuel()));
  const apres = await p.evaluate(() => ({ toiles: document.querySelectorAll('canvas').length, sim: document.querySelectorAll('.sim-voile, .sim-panneau, .qj-hud').length, maisons: window.__maisons && (window.__maisons.objet() || window.__maisons.liste.length) ? 1 : 0 }));
  check('en quittant, tout est rangé', apres.toiles === toiles && apres.sim === 0 && !apres.maisons, [toiles, apres]);
  if (!essayees++) {
    /* une carte graphique qui ne rend que les tons unis, ou qui ressemble à celle de l’iPhone simulé d’Apple, doit garder les images de base ; et la seconde, les ombres calculées */
    const v = await p.evaluate(() => ['juste', 'unis seulement', 'vieille puce'].map(carte => {
      const R = new THREE.WebGLRenderer({ antialias: false }), gl = R.getContext(), S = GG.sim, noir = d => { const o = new Uint8Array(d); for (let i = 0; i < o.length; i += 16) if (o[i] !== 0xFC) o.set([0xFC, 0xFD, 255, 255, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 255, 255], i); return o; };
      if (carte === 'vieille puce') window.__vieillePuce(gl); if (carte === 'unis seulement') for (const k of ['compressedTexSubImage3D', 'compressedTexImage3D']) { const f = gl[k]; gl[k] = (...a) => f.apply(gl, a.map(x => ArrayBuffer.isView(x) ? noir(x) : x)); }
      const r = [S.quadImages.gere(THREE, R), !!S.quadNature.essayerSerre(THREE, R), S.quadDecor.compare(THREE, R)], e = gl.getError(); R.dispose(); R.forceContextLoss(); return e || r.join();
    }));
    check('la haute finesse n’est prise que si la carte graphique rend de vraies images, réductions comprises, et pas seulement un ton uni', /^true/.test(v[0]) && /^false/.test(v[1]) && /^false/.test(v[2]), v);
    check('les feuilles ne sont serrées, et les ombres tirées d’une carte, que si la carte graphique en est capable', v[0] === 'true,true,true' && v[2] === 'false,false,false', v);
  }
  check('aucune erreur', !erreurs.length, erreurs.slice(0, 4));
  await ctx.close();
}

(async () => {
  const cartes = Object.keys(LIEUX).filter(c => !demande.some(d => LIEUX[d]) || demande.indexOf(c) >= 0);
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try { for (const c of demande.indexOf('vieille') < 0 ? cartes : []) await terrain(b, c); if (!demande.length || demande.indexOf('vieille') >= 0) await terrain(b, cartes[0], true); } finally { await b.close(); }
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nL’image tient ses budgets.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
