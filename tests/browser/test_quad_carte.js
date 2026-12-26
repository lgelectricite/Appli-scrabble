/*
 * La carte de Crampons (js/sim/quad-carte.js) : muette et sans erreur dans Node ; son relief à 50 cm est celui du sol ; dans un vrai navigateur, une vraie carte se peint à
 * trois échelles, montre les franchissements d’une sortie libre (creux à faire, pleins réussis) et les autres joueurs, même hors de la vue, et répond à de vrais doigts : nom qui paraît, toucher, retoucher, glisser, pincer.
 *   GG_CARTE=esterel : un autre terrain (barnabe) ; GG_CAPTURES=dossier : garde les images
 * Les durées sont dites, jamais jugées : la machine d’essai peut être très occupée.
 */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const URL_APP = (process.env.GG_URL || 'http://localhost:8642/index.html'), CARTE = process.env.GG_CARTE || 'barnabe', RACINE = path.join(__dirname, '../../');
const ICI = n => new URL(n, URL_APP).href;
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const pause = ms => new Promise(r => setTimeout(r, ms)), L = 844, H = 390;
const paquet = n => { const b = fs.readFileSync(path.join(RACINE, 'data/quad/cartes/' + CARTE + '-' + n + '.bin')); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

(async () => {
  console.log('--- Dans Node : ni écran, ni erreur ; le relief est le vrai ---');
  {
    ['outils', 'quad-relief'].forEach(n => require(path.join(RACINE, 'js/sim/' + n + '.js')));
    const QS = require(path.join(RACINE, 'js/sim/quad-sol.js')), Q = require(path.join(RACINE, 'js/sim/quad-carte.js'));
    const c = await QS.decoder({ relief: paquet('relief'), sol: paquet('sol'), fin: paquet('fin'), id: CARTE }, {}), S = QS.creer(c, { humidite: 0.2 });
    let ok = true, err = '';
    try { const C = Q.creer({ sol: S }), v = { x: S.x0 + 900, z: S.z0 + 900, echelle: 1.6 }; C.dessiner(null, v); C.toucher(3, 3, null, v); C.reposer(); C.detruire(); C.detruire(); await C.pret; } catch (e) { ok = false; err = String(e && e.stack || e); }
    check('creer, dessiner, toucher, reposer, detruire : rien, en silence', ok, err);
    const r = c.relief, d = { h: r.h, n: r.n, unite: r.unite, zero: r.zero, fin: r.fin }; let pire = 0, n = 0;
    for (let k = 21; k < 380; k += 37) { const i0 = 256 * (k % 20), j0 = 256 * (k / 20 | 0); if (!i0 || !j0 || i0 > 4600 || j0 > 4600) continue; const h = Q._relever50(d, i0, j0); for (let j = 0; j < 258; j += 13) for (let i = 0; i < 258; i += 11) { n++; pire = Math.max(pire, Math.abs(r.zero + r.unite * d.r50 + h[j * 258 + i] * 0.005 - S.base(S.x0 + (i0 - 1 + i) / 2, S.z0 + (j0 - 1 + j) / 2))); } }
    check('de tout près, le relief peint est celui où l’on roule (' + n + ' points, ' + (pire * 1000).toFixed(1) + ' mm d’écart au plus)', n > 2000 && pire < 0.02, pire);
  }

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: L, height: H }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  p.setDefaultTimeout(120000); p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
  const image = async n => { if (process.env.GG_CAPTURES) await p.screenshot({ path: path.join(process.env.GG_CAPTURES, 'carte-quad-' + n + '.png') }); };
  await p.goto(URL_APP); await p.waitForSelector('#catalog .game-tile'); for (const n of ['outils', 'quad-relief', 'quad-sol', 'quad-carte']) await p.addScriptTag({ url: ICI('js/sim/' + n + '.js') });

  console.log('--- La carte se peint ---');
  const fond = await p.evaluate(async ([id, dossier]) => {
    const O = n => fetch(new URL('data/quad/cartes/' + id + '-' + n + '.bin', dossier)).then(r => r.arrayBuffer()), [relief, sol, fin] = await Promise.all([O('relief'), O('sol'), O('fin')]);
    window.S = GG.sim.quadSol.creer(await GG.sim.quadSol.decoder({ relief, sol, fin, id }, {}), { humidite: 0.2 });
    const c = window.cv = document.createElement('canvas'); c.width = 1688; c.height = 780; c.style.cssText = 'position:fixed;left:0;top:0;width:844px;height:390px;z-index:99999;touch-action:none'; document.body.appendChild(c);
    /* trois franchissements : le véhicule au milieu, un à 170 m à droite, un déjà réussi 100 m à gauche, un plus loin en bas */
    window.X = S.x0 + 1280; window.Z = S.z0 + 1280; window.F = [{ nom: 'La marche', x: X + 170, z: Z - 60, r: 9, fait: false }, { nom: 'Le pierrier', x: X - 100, z: Z + 40, r: 12, fait: true }, { nom: 'Le grand gué', x: X + 40, z: Z + 230, r: 15, fait: false }];
    window.V = { x: X, z: Z, echelle: 1.6, densite: 2, cap: 40, vehicule: { x: X, z: Z, cap: 40 }, cible: null, repere: null, franchir: F, marges: { g: 30, d: 90, h: 30, b: 30 } };
    const t = performance.now(); window.C = GG.sim.quadCarte.creer({ sol: S }); C.dessiner(cv, V); await C.pret; return { ms: Math.round(performance.now() - t), st: C.stats() };
  }, [CARTE, URL_APP]);
  check('le fond est prêt : ' + fond.st.pris.toFixed(0) + ' ms de calcul en ' + fond.ms + ' ms, plus longue tranche ' + fond.st.plusLong.toFixed(0) + ' ms ; ' + fond.st.courbes + ' courbes, ' + fond.st.noms + ' noms', fond.st.avancement === 1 && fond.st.courbes > 50 && fond.st.noms > 5, fond);
  const peint = e => p.evaluate(async e => {
    V.echelle = e; V.x = X; V.z = Z; let n = 0; const t = performance.now(); while (!C.dessiner(cv, V) && n < 4000) { n++; await new Promise(f => setTimeout(f, 4)); }
    const P = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, T = new Set(); let gris = 0; for (let i = 0; i < P.length; i += 4 * 211) { T.add(P[i] >> 4 << 8 | P[i + 1] >> 4 << 4 | P[i + 2] >> 4); gris += P[i + 1]; }
    return { fini: n < 4000, teintes: T.size, clarte: Math.round(gris / (P.length / 844)), ms: Math.round(performance.now() - t), st: C.stats() };
  }, e);
  for (const [nom, e] of [['tout-pres', 0.4], ['pres', 1.6], ['tout', 6.5]]) { const r = await peint(e); check('à ' + e + ' m par point : nette, variée (' + r.teintes + ' teintes, ' + r.ms + ' ms)', r.fini && r.teintes > 40 && r.clarte > 90 && r.clarte < 245, r); await image(nom); }

  console.log('--- Les franchissements ---');
  await peint(1.6);
  const point = (k, dx, dy) => p.evaluate(([k, dx, dy]) => { const x = 422 + (F[k].x - V.x) / V.echelle + dx, y = 195 + (F[k].z - V.z) / V.echelle + dy, d = cv.getContext('2d').getImageData(Math.round(x * 2), Math.round(y * 2), 1, 1).data; return [d[0], d[1], d[2]]; }, [k, dx, dy]);
  const creux = await point(0, 0, 0), plein = await point(1, 0, -6);
  check('à faire : un losange creux ; réussi : plein et vert', creux.every(v => v > 235) && plein[1] > plein[0] + 25 && plein[1] < 190, { creux, plein });
  await p.evaluate(() => { F[0].fait = true; C.dessiner(cv, V); }); const devenu = await point(0, 0, -6); await p.evaluate(() => { F[0].fait = false; C.dessiner(cv, V); });
  check('… il se remplit dès qu’il est réussi, sans rien refaire', devenu[1] > devenu[0] + 25 && devenu[1] < 190, devenu);
  const vise = await p.evaluate(() => { const x = 422 + (F[0].x - V.x) / V.echelle, y = 195 + (F[0].z - V.z) / V.echelle, a = C.viser(x + 25, y + 12, cv, V), b = C.viser(x + 60, y + 30, cv, V), t = C.toucher(x + 25, y + 12, cv, V); V.cible = { x: a.x, z: a.z }; const d = C.viser(x, y, cv, V); V.cible = null; return { a: [a.x === F[0].x && a.z === F[0].z, a.nom, a.franchir === F[0], !!a.deja], b: [b.nom || null, !!b.franchir], t: Math.abs(t.x - F[0].x - 25 * 1.6) < 0.01, d: !!d.deja }; });
  check('à un doigt près, c’est lui : centre exact, nom, et « deja » si la flèche y mène', vise.a[0] && vise.a[1] === 'La marche' && vise.a[2] && !vise.a[3] && vise.b[0] === null && !vise.b[1] && vise.t && vise.d, vise);

  const liste = await p.evaluate(() => {
    const R = GG.byId.quad.FRANCHIS[S.id].map(q => q[0]), n = R.length, G = []; for (let i = 0; i < n; i++) G.push({ x: X + (i - 4) * 90, z: Z + 40, rayon: 10, n: i + 1, etat: i === 1 ? 'passee' : 'avenir' });
    const W = Object.assign({}, V, { franchir: null, portes: G }); C.dessiner(cv, W); const a = C.viser(422 + (G[1].x - W.x) / W.echelle, 195 + 40 / W.echelle, cv, W), f = C.stats().franchir, autres = G.map(g => C.viser(422 + (g.x - W.x) / W.echelle, 195 + 40 / W.echelle, cv, W).nom).filter((q, i) => q !== R[i]);
    W.portes = G.map(g => Object.assign({ cap: 90, largeur: 4 }, g)); C.dessiner(cv, W); const t = C.stats().franchir; C.dessiner(cv, V); return { nom: a.nom, fait: !!a.franchir && a.franchir.fait, f, t, n, ici: C.stats().franchir, autres };
  });
  check('la même liste donnée en « portes » sans cap : mêmes losanges, sous leurs noms (« ' + liste.nom + ' ») ; de vraies portes restent des portes', !!liste.nom && liste.fait && liste.f === liste.n && liste.t === 0 && liste.ici === 3, liste);
  check('… les noms de la carte sont ceux du menu, mot pour mot', liste.n > 5 && !liste.autres.length, liste);

  console.log('--- Les autres joueurs ---');
  /* Léa à 900 m, Hugo à 940 m : hors de la vue, presque dans la même direction ; Tom à deux pas */
  const autres = await p.evaluate(() => {
    const A = [{ x: X + 900, z: Z + 20, cap: 90, nom: 'Léa', couleur: '#2f7fd0' }, { x: X + 940, z: Z - 30, cap: 0, nom: 'Hugo', couleur: '#7f9468' }, { x: X + 60, z: Z - 80, cap: 0, nom: 'Tom', couleur: '#e0a020' }], c = cv.getContext('2d'), f = c.fillText, dits = []; let tom = null;
    c.fillText = function (t, x, y) { dits.push(String(t).replace(/\u00a0/g, ' ')); if (t === 'Tom') tom = [x - c.measureText(t).width * (c.textAlign === 'center' ? 0.5 : c.textAlign === 'right' ? 1 : 0) - 3, y]; return f.apply(c, arguments); };
    V.autres = A; C.dessiner(cv, V); delete c.fillText; const ou = a => [422 + (a.bx - V.x) / V.echelle, 195 + (a.bz - V.z) / V.echelle], p = [ou(A[0]), ou(A[1])], teinte = (q, d) => Array.from(c.getImageData(Math.round(q[0] * 2) - 2 * d, Math.round(q[1] * 2), 1, 1).data).slice(0, 3);
    const r = { bord: A.map(a => !!a.bord), p, teintes: [teinte(p[0], 10), teinte(p[1], 10)], dits: dits.filter(t => /Léa|Hugo|Tom/.test(t)), fond: tom && teinte(tom, 0) }; A[0].x = X + 40; C.dessiner(cv, V); r.revenue = !!A[0].bord; V.autres = null; C.dessiner(cv, V); return r;
  });
  const [bl, bh] = autres.p, dedans = q => q[0] > 700 && q[0] <= 844 - 90 && q[1] > 30 && q[1] < 360, pres = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 14);
  check('un ami hors de la vue : une pastille au bord, à sa couleur, avec son prénom et sa distance (« ' + autres.dits[0] + ' »)', autres.bord.join() === 'true,true,false' && dedans(bl) && dedans(bh) && pres(autres.teintes[0], [47, 127, 208]) && pres(autres.teintes[1], [127, 148, 104]) && /^Léa +900 m$/.test(autres.dits.find(t => /Léa/.test(t))) && /^Hugo +940 m$/.test(autres.dits.find(t => /Hugo/.test(t))) && autres.dits.includes('Tom'), autres);
  check('… deux dans la même direction se rangent l’une sous l’autre ; revenu dans la vue, plus de pastille', Math.abs(bl[1] - bh[1]) >= 33 && !autres.revenue, autres);

  check('un prénom se lit même par-dessus un nom de lieu : un fond clair le porte', !!autres.fond && autres.fond.every(v => v > 215), autres.fond);

  /* les boutons, en haut à droite, ne cachent que leur coin. Zoé roule plus bas qu’eux, Max sous eux, Ana et Bob plus loin que l’écran ; puis la carte d’une mission qui longe le bord du pays, comme « La remontée » */
  const coin = await p.evaluate(() => {
    const e = V.echelle, avant = V.marges, A = [['Zoé', 774, 250], ['Max', 774, 70], ['Ana', 1500, 250], ['Bob', 1500, -300]].map(q => ({ nom: q[0], x: V.x + (q[1] - 422) * e, z: V.z + (q[2] - 195) * e, cap: 0, couleur: '#2f7fd0' }));
    V.marges = { g: 30, d: 114, h: 30, b: 30, coin: 114 }; V.autres = A; C.dessiner(cv, V); const r = { places: A.map(a => a.bord ? [422 + (a.bx - V.x) / e, 195 + (a.bz - V.z) / e].map(Math.round) : null) }; V.autres = null;
    const c = document.createElement('canvas'), moi = { x: S.x0 + 2470, z: S.z0 + 1885, cap: 337 }, porte = { x: S.x0 + 2424, z: S.z0 + 1802 }; c.width = 730; c.height = 374; const W = { x: 0, z: 0, echelle: 1, densite: 1, marges: V.marges, vehicule: moi, autres: [{ x: moi.x, z: moi.z, nom: '' }, { x: porte.x, z: porte.z, nom: '' }] };
    C.cadrer(W, [porte, { x: S.x0 + 1802, z: S.z0 + 917 }, moi], c); C.dessiner(c, W); r.mission = W.autres.map(a => !!a.bord); V.marges = avant; C.dessiner(cv, V); return r;
  });
  const [zoe, max, ana, bob] = coin.places, libre = q => !!q && q[0] + 16 <= 844 - 118;
  check('sous les boutons, la carte se voit jusqu’au bord : qui y roule est à sa place, sans pastille', zoe === null && coin.mission.join() === 'false,false', coin);
  check('… à leur hauteur, rien ne se cache derrière eux ; plus bas, les pastilles vont au bord', libre(max) && libre(bob) && !!ana && ana[0] > 770 && ana[0] < 800 && ana[1] > 132, coin);

  console.log('--- De vrais doigts ---');
  await p.evaluate(() => { window.POSES = []; window.D = C.mener(cv, V, { surPose: q => { POSES.push({ nom: q.nom || null, k: q.franchir ? F.indexOf(q.franchir) : -1, deja: !!q.deja }); V.cible = q.deja ? null : { x: q.x, z: q.z }; D.redessiner(); } }); });
  const touche = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q[0], y: q[1], id: i })) }), ecran = k => p.evaluate(k => [422 + (F[k].x - V.x) / V.echelle, 195 + (F[k].z - V.z) / V.echelle], k), lu = () => p.evaluate(() => ({ nom: C.stats().approche, poses: POSES.length, der: POSES[POSES.length - 1], v: [V.x, V.z, V.echelle] }));
  const attend = async f => { for (let i = 0; i < 60; i++) { const r = await lu(); if (f(r)) return r; await pause(50); } return lu(); };
  let m = await ecran(0), r;
  await touche('touchStart', [[m[0] + 20, m[1] + 16]]); r = await attend(r => r.nom); check('le doigt approche : le nom paraît (« ' + r.nom + ' »)', r.nom === 'La marche' && !r.poses, r); await pause(900); await image('approche');
  await touche('touchEnd', []); r = await attend(r => r.poses === 1); check('le lever, même après l’avoir tenu, le choisit', r.poses === 1 && r.der.k === 0 && !r.der.deja && r.nom === null, r); await pause(150); await image('choisi');
  await touche('touchStart', [m]); await pause(60); await touche('touchEnd', []); r = await attend(r => r.poses === 2); check('retouché : « deja », pour l’éteindre', r.poses === 2 && r.der.k === 0 && r.der.deja, r);
  const a = r.v; await touche('touchStart', [m]); for (let i = 1; i <= 10; i++) { await touche('touchMove', [[m[0] - i * 12, m[1] + i * 5]]); await pause(16); } r = await lu(); const nomParti = r.nom === null; await pause(200); await touche('touchEnd', []); await pause(500); r = await lu();
  check('glisser depuis un losange y renonce : rien de posé, la carte suit le doigt', nomParti && r.poses === 2 && Math.abs((r.v[0] - a[0]) / a[2] - 120) < 22 && Math.abs((a[1] - r.v[1]) / a[2] - 50) < 14, { a, r });
  m = await ecran(0); await touche('touchStart', [[m[0] - 60, m[1]], [m[0] + 20, m[1] + 20]]); for (let i = 1; i <= 8; i++) { await touche('touchMove', [[m[0] - 60 - i * 6, m[1]], [m[0] + 20 + i * 6, m[1] + 20]]); await pause(16); } await touche('touchEnd', []); await pause(400); const z = await lu();
  check('pincer rapproche (' + r.v[2].toFixed(2) + ' puis ' + z.v[2].toFixed(2) + ' m par point) et ne pose rien', z.v[2] < r.v[2] * 0.7 && z.v[2] > r.v[2] * 0.25 && z.poses === 2, z);
  const fin = await p.evaluate(async () => { D.fermer(); C.reposer(); C.detruire(); C.detruire(); await new Promise(f => setTimeout(f, 300)); const s = C.stats(); return { dessine: !!C.dessiner(cv, V), feuilles: s.feuilles, fins: s.fins }; });
  check('fermée, détruite : plus une feuille, et dessiner ne casse rien', !fin.dessine && fin.feuilles === 0 && fin.fins === 0, fin);
  await browser.close();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nCarte de Crampons OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
