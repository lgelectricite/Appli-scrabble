/*
 * « Crampons » à hauteur de joueur : les missions jouées dans le vrai jeu, à l’image, par le conducteur simulé, et de chacune une planche de quatre photos, écran compris (de dos, de dos, dans l’œil du pilote,
 * de côté). À regarder : ce n’est pas un essai de plus, c’est l’œil. La nuit voilée par la poussière, un rival de la même couleur que nous : aucun chiffre ne les avait dits.
 *
 *   GG_URL=http://localhost:8642/index.html node tests/outils/tour-quad.js <dossier> [mission …]      sans mission : les vingt-sept
 *
 * Dans le dossier : <mission>.png, et bilan.txt (une ligne par mission : temps, issue, phrases lues). La machine a la couleur du jeu neuf, la haute finesse est prise. Sans carte graphique, de deux à dix
 * minutes par mission : en lancer deux de front, avec chacune sa part. Le temps n’avance qu’à la main : ce que l’on voit ne dépend pas de la vitesse de la machine d’essai.
 */
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const SITE = process.env.GG_URL || 'http://localhost:8642/index.html', DOSSIER = process.argv[2], ICI = path.join(__dirname, '..', '..');
if (!DOSSIER) { console.log('GG_URL=… node tests/outils/tour-quad.js <dossier> [mission …]'); process.exit(2); }

/* avant la page : tant que window.PEINDRE est faux, l’écran n’est pas peint ; ce que la carte graphique prépare pour le sol l’est toujours. (dessin-muet.js tait tout : le sol, en retard, serait coupé net.)
 * Et l’horloge de la page suit celle du jeu, que l’on avance à la main : une phrase reste à l’écran le temps qu’elle y resterait en jouant */
function pinceau() {
  let T, W, k = 0; const vrai = performance.now.bind(performance); performance.now = () => vrai() + k; window.HEURE = s => { k = s * 1000 - vrai(); }; window.PEINDRE = true;
  const garde = K => function (o) { const r = new K(o), rend = r.render; r.render = function () { if (window.PEINDRE || r.getRenderTarget()) return rend.apply(r, arguments); }; return r; };
  Object.defineProperty(window, 'THREE', { configurable: true, get: () => T, set: v => { T = v; Object.defineProperty(v, 'WebGLRenderer', { configurable: true, enumerable: true, get: () => W, set: K => { W = garde(K); } }); } });
}
/* dans la page : partir comme le fait le menu, puis donner les commandes au conducteur simulé */
async function partir(id) {
  const Q = GG.byId.quad, f = JSON.parse(JSON.stringify(Q.MISSIONS.find(m => m.id === id))), l = [f.vehicule].concat(f.avec || []); f.couleur = Q.MACHINES[f.vehicule].couleur;
  await GG.sim.charge.scripts(['inclinaison', 'ecran', 'commandes']); GG.sim.reglages = {}; GG.sim.ecran.preparer({ titre: f.nom, sousTitre: '', astuces: ['Un tour'], surAnnuler: () => { } });
  const donnees = await GG.sim.charge.jeu('quad', {}), paquets = await GG.sim.quadCharge.jeu({ carte: f.carte, vehicules: l.filter((v, i) => l.indexOf(v) === i), suite: false, hd: true });
  const reglages = { commande: 'doigt', inclinaison: false, sensibilite: 1, aide: 'assiste', boite: 'auto', posture: 'auto', qualite: 'haute', vue: 'auto', gaucher: false, son: 0, musique: 0, vibre: false, vus: { pedales: 1, reculer: 1, 'prise-en-main': 1, roue: 1 } };
  await GG.sim.quadJeu.lancer({ mission: id, fiche: f, libre: null, tour: null, ensemble: null, reglages, donnees, paquets, accord: null, fantome: '', franchis: '', connue: true, qualite: 'haute', echelleFixe: 1,
    noter: () => ({ etoiles: [], gagnees: 0, record: false, suivante: null }), regler: () => { }, surFin: () => { } });
  const T = GG.sim.test; for (let i = 0; i < 600 && !(T.jeu() && T.etat().phase === 'route'); i++) await new Promise(ok => setTimeout(ok, 100));
  const P = T.jeu(), pi = new PiloteQuad(P.M, P.S, P.moi.v); T.geler(true); T.commander(dt => pi.agir(dt)); window.PASSE = 0; window.DEPART = performance.now() / 1000; window.PHRASES = {};
}
/* dans la page : rouler jusqu’à cette seconde (ou jusqu’à l’arrivée), sans peindre ; puis peindre quelques images dans la vue voulue */
async function rouler([but, vue]) {
  const T = GG.sim.test, P = T.jeu(), dort = ms => new Promise(ok => setTimeout(ok, ms)); if (vue) T.camera(vue); window.PEINDRE = false;
  for (let n = 1; PASSE < but && P.phase !== 'fin'; n++) { T.avancer(1 / 30, true); PASSE += 1 / 30; HEURE(DEPART + PASSE); if (n % 3 === 0) P.H.image(0.1); if (n % 15 === 0) { const m = P.H.dit(); if (m) PHRASES[m] = 1; if (n % 30 === 0) await dort(0); } }
  window.PEINDRE = true; if (vue && P.phase !== 'fin') { await dort(500); for (let i = 0; i < 6; i++) { T.avancer(1 / 30, true); PASSE += 1 / 30; HEURE(DEPART + PASSE); P.H.image(1 / 30); P.dessiner(1 / 30); await new Promise(requestAnimationFrame); } }
  return { secondes: Math.round(PASSE * 10) / 10, fin: P.phase === 'fin', etat: P.M.etat, penalites: P.M.penalites, phrases: Object.keys(PHRASES) };
}

(async () => {
  fs.mkdirSync(DOSSIER, { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let liste = process.argv.slice(3), perdues = 0;
  for (let i = 0; i < Math.max(1, liste.length); i++) {
    const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage(), erreurs = [], photos = [], debut = Date.now();
    p.setDefaultTimeout(1800000); p.on('pageerror', e => erreurs.push(e.message)); p.on('console', m => { if (/repère absent/.test(m.text()) || m.type() === 'error' && !/Failed to load resource/.test(m.text())) erreurs.push(m.text().slice(0, 300)); });
    await p.addInitScript(pinceau); await p.addInitScript(() => { delete Element.prototype.requestFullscreen; delete Element.prototype.webkitRequestFullscreen; });
    await p.route(/open-meteo\.com/, r => r.abort()); await p.goto(SITE); await p.waitForFunction(() => window.GG && GG.byId && GG.byId.quad && GG.sim && GG.sim.quadCharge);
    if (!liste.length) liste = await p.evaluate(() => GG.byId.quad.MISSIONS.map(m => m.id));
    const id = liste[i]; await p.addScriptTag({ path: path.join(ICI, 'tests/outils/pilote-quad.js') }); await p.evaluate(partir, id);
    const duree = await p.evaluate(id => GG.sim.quadMissions.TEMPS[id], id); let r;
    for (const [part, vue] of [[0.12, 'poursuite'], [0.35, 'poursuite'], [0.6, 'pilote'], [0.85, 'franchir']]) { r = await p.evaluate(rouler, [part * duree, vue]); if (r.fin) break; photos.push((await p.screenshot()).toString('base64')); }
    r = await p.evaluate(rouler, [900, null]); if (r.etat !== 'gagne' || erreurs.length) perdues++;
    await ctx.close();
    const q = await b.newPage({ viewport: { width: 1694, height: 786 } }); await q.setContent('<body style="margin:0;background:#fff;display:grid;grid-template-columns:844px 844px;gap:6px">' + photos.map(x => '<img src="data:image/png;base64,' + x + '">').join('')); await q.screenshot({ path: path.join(DOSSIER, id + '.png') }); await q.close();
    const dit = id + ' : ' + r.etat + ' en ' + r.secondes + ' s (d’habitude ' + duree + '), pénalités ' + r.penalites + (erreurs.length ? ', ERREURS ' + erreurs.join(' | ') : '') + ' ; ' + r.phrases.join(' / '); fs.appendFileSync(path.join(DOSSIER, 'bilan.txt'), dit + '\n'); console.log(dit + '  [' + Math.round((Date.now() - debut) / 1000) + ' s]');
  }
  await b.close(); process.exit(perdues ? 1 : 0);
})().catch(e => { console.log(e.stack || e); process.exit(1); });
