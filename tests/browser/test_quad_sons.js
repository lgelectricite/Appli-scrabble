/*
 * Le son de Crampons (js/sim/quad-sons.js) : muet et sans erreur dans Node ou sans audio, sons fabriqués vite, valeurs saines, explosions au bon rythme ;
 * dans l'appli, un seul contexte, aucun nœud créé en roulant, pause et libération complètes, silence si la partie se fige ; hors ligne, niveaux, écrêtage, clics, et chaque
 * sol se distingue.
 */
const path = require('path');
const { chromium } = require('playwright');
const URL_APP = (process.env.GG_URL || 'http://localhost:8642/index.html');
const ICI = n => new URL('js/sim/' + n, URL_APP).href;
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const pause = ms => new Promise(r => setTimeout(r, ms));
/* une durée visée : dépassée, on le dit ; ce n’est un échec que très au-delà (la machine d’essai peut être très occupée) */
const lent = (v, vise) => v > vise ? ', LENT : ' + vise + ' visées' : '';
const dB = x => Math.round(200 * Math.log10(Math.max(1e-9, x))) / 10;
const eff = d => { let s = 0; for (const x of d) s += x * x; return Math.sqrt(s / d.length); };
const crete = d => { let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); return m; };
/* clarté du timbre : la part d'aigu */
const aigu = d => { let s = 0; for (let i = 1; i < d.length; i++) s += (d[i] - d[i - 1]) ** 2; return Math.sqrt(s / d.length) / eff(d); };
/* ce que rend un haut-parleur de téléphone : tout sauf le grave (passe-haut à 450 Hz, deux pôles) */
const petit = (d, fe) => { let y = 0, z = 0, x1 = 0, y1 = 0, s = 0; const k = Math.exp(-2 * Math.PI * 450 / fe); for (const x of d) { y = k * (y1 + x - x1); x1 = x; const w = k * (z + y - y1); y1 = y; z = w; s += w * w; } return Math.sqrt(s / d.length); };
/* le rythme d'un son : la répétition la plus nette de son enveloppe entre f0 et f1 (battements par seconde) */
function rythme(d, fe, f0, f1) {
  const n = Math.floor(fe / 1000), e = []; for (let i = 0; i + n <= d.length; i += n) { let s = 0; for (let k = i; k < i + n; k++) s += d[k] * d[k]; e.push(Math.sqrt(s / n)); }
  const m = e.reduce((a, b) => a + b, 0) / e.length, x = e.map(v => v - m); let best = -1, f = 0;
  for (let r = Math.floor(1000 / f1); r <= Math.ceil(1000 / f0); r++) { let s = 0; for (let i = 0; i + r < x.length; i++) s += x[i] * x[i + r]; s /= x.length - r; if (s > best) { best = s; f = 1000 / r; } }
  return f;
}

/* un véhicule qui roule comme on le lui dit (même forme que quad-physique.js) */
function FAUX(o) {
  o = Object.assign({ vitesse: 0, tours: 1450, charge: 0, nature: 6, glisse: 0, mode: '2rm', treuil: null, eau: 0, faits: {}, racle: 0, course: 0.02 }, o);
  const roues = [0, 1, 2, 3].map(i => ({ x: i & 1 ? 0.5 : -0.5, y: 0.3, z: i < 2 ? -0.6 : 0.6, course: 0, omega: 0, charge: 1000, glisse: 0, derive: 0, enfonce: 0, contact: true, nature: o.nature, moteur: 0, patine: 0, eau: 0 }));
  const v = { id: o.id || 'sanglier', x: 0, y: 0.6, z: 0, v: { x: 0, y: 0, z: 0 }, cap: 0, tangage: 0, roulis: 0, vitesse: 0, auSol: 4, air: 0, retourne: false, racle: 0, effort: 0, roues, moteur: { tours: 1450, regime: 0.2, charge: 0, marche: true, noye: 0 }, boite: { rapport: 'H', gamme: 'H', ratio: 30 }, transmission: { mode: '2rm', avant: false, arriere: true, engage: 1 }, pilote: { ejecte: false }, treuil: null, eau: { profondeur: 0, flotte: 0 }, evenements: [] };
  let n = -1;
  return function (t) {
    const f = x => typeof x === 'function' ? x(t) : x, vit = f(o.vitesse), i = Math.floor(t * 60 + 1e-6);
    v.vitesse = vit; v.v.z = -vit; v.z = -vit * t; v.moteur.tours = f(o.tours); v.moteur.regime = v.moteur.tours / 7050; v.moteur.charge = f(o.charge); v.transmission.mode = f(o.mode); v.transmission.avant = v.transmission.mode !== '2rm'; v.racle = f(o.racle); v.eau.profondeur = f(o.eau); v.treuil = o.treuil ? o.treuil(t) : null;
    roues.forEach((r, k) => { r.glisse = f(o.glisse); r.omega = (vit + Math.abs(r.glisse) * 4) / 0.32; r.patine = Math.min(1, Math.abs(r.glisse)); r.moteur = 40 * v.moteur.charge; r.course = f(o.course) * Math.sin(t * 9 + k) * Math.min(1, vit / 4); r.charge = 1000 + 300 * Math.sin(t * 9 + k) * Math.min(1, vit / 4); r.eau = v.eau.profondeur; });
    v.evenements = i !== n && o.faits[i] ? o.faits[i] : []; n = i; return v;
  };
}

(async () => {
  console.log('--- Dans Node : muet, sans erreur, et les sons se calculent ---');
  const Q = require(path.join(__dirname, '../../js/sim/quad-sons.js'));
  {
    let ok = true, err = '';
    try { const q = Q.creer({ vehicule: 'sanglier' }), e = FAUX({}); q.maj(e(0), 1 / 60); q.autre(0, e(0)); q.jouer('crabot'); q.reglages({ volume: 0.5 }); q.pause(true); q.pause(false); q.detruire(); q.maj(e(1), 1 / 60); ok = q.stats().actif === false && (await Q.rendre({}, 1)) === null; } catch (e) { ok = false; err = String(e && e.stack || e); }
    check('creer, maj, autre, jouer, reglages, pause, detruire, rendre : rien, en silence', ok, err);
    // ce que calcule le chargement d'une machine : ses explosions, et tout ce qui est commun (temps de calcul, pas de montre : la machine peut être occupée)
    const c0 = process.cpuUsage(); Q.boucles.concat(Q.noms).filter(n => !/\//.test(n) || /^sanglier/.test(n)).forEach(n => Q.table(n)); const u = process.cpuUsage(c0), calcul = Math.round((u.user + u.system) / 1000);
    const mauvais = [], sautes = []; let octets = 0;
    for (const nom of Q.boucles.concat(Q.noms)) {
      const t = Q.table(nom), boucle = Q.boucles.includes(nom);
      t.canaux.forEach(d => {
        let m = 0, saut = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (!(a < 4)) { m = NaN; break; } if (a > m) m = a; if (i) saut = Math.max(saut, Math.abs(d[i] - d[i - 1])); }
        octets += d.length * 4; if (!(m > (/\//.test(nom) ? 1e-4 : 0.03))) mauvais.push(nom);      // les explosions sont remises à niveau par le pot
        if (boucle ? Math.abs(d[0] - d[d.length - 1]) > saut * 1.05 : Math.abs(d[d.length - 1]) > 0.02) sautes.push(nom);
      });
    }
    check(Q.boucles.length + ' boucles et ' + Q.noms.length + ' bruits : valeurs saines (' + calcul + ' ms de calcul pour une machine, ' + (octets / 1e6).toFixed(0) + ' Mo)', !mauvais.length, mauvais);
    check('aucun raccord audible', !sautes.length, sautes);
    check('moins de 25 Mo de sons, calculés vite (' + calcul + ' ms de processeur' + lent(calcul, 800) + ')', octets < 25e6 && calcul < 4000, [octets, calcul]);
    const faux = []; Object.keys(Q.MOTEURS).forEach(id => { const M = Q.MOTEURS[id]; M.noeuds.forEach((tr, k) => { const t = Q.table(id + '/' + k), n = t.canaux[0].length / t.fe * tr / 120; if (Math.abs(n - Math.round(n)) > 0.02) faux.push([id, tr, n]); }); });
    check('chaque boucle de moteur contient un nombre entier de cycles', !faux.length, faux);
  }

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  async function telephone(o) {
    o = o || {};
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, serviceWorkers: 'block' });
    await ctx.addInitScript(o => {
      try { localStorage.setItem('gg-bienvenue-vu', 'true'); } catch (e) {}
      if (o.sansAudio) { delete window.AudioContext; delete window.webkitAudioContext; delete window.OfflineAudioContext; return; }
      let geste = false; ['pointerdown', 'pointerup'].forEach(n => window.addEventListener(n, () => { geste = true; }, true));      // un téléphone que l'on n'a pas encore touché
      Object.defineProperty(navigator, 'userActivation', { configurable: true, get: () => ({ hasBeenActive: geste, isActive: geste }) });
      window.COMPTE = { contextes: 0, noeuds: 0, rampes: 0 };
      const Vrai = window.AudioContext; window.AudioContext = function (a) { window.COMPTE.contextes++; return new Vrai(a); }; window.AudioContext.prototype = Vrai.prototype;
      Object.getOwnPropertyNames(BaseAudioContext.prototype).filter(n => /^create/.test(n)).forEach(n => { const f = BaseAudioContext.prototype[n]; BaseAudioContext.prototype[n] = function () { if (this instanceof Vrai) window.COMPTE.noeuds++; return f.apply(this, arguments); }; });
      const r = AudioParam.prototype.setTargetAtTime; AudioParam.prototype.setTargetAtTime = function () { window.COMPTE.rampes++; return r.apply(this, arguments); };
    }, o);
    const p = await ctx.newPage(); p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
    await p.goto(URL_APP); await p.waitForSelector('#catalog .game-tile'); await p.addScriptTag({ url: ICI('sons.js') }); await p.addScriptTag({ url: ICI('quad-sons.js') }); await p.addScriptTag({ content: FAUX.toString() });
    return p;
  }

  console.log('--- Dans l’appli ---');
  {
    const p = await telephone();
    const avant = await p.evaluate(() => { window.s = GG.sim.sons.creer(); window.q = GG.sim.quadSons.creer({ sons: s, vehicule: 'sanglier', heure: 11 }); window.e = FAUX({}); q.maj(e(0), 1 / 60); return { c: COMPTE.contextes, st: q.stats() }; });
    check('avant le premier geste : aucun contexte audio', avant.c === 0 && !avant.st.actif, avant);
    await p.mouse.click(5, 5);
    await p.evaluate(() => GG.sim.quadSons.preparer('sanglier'));
    await p.waitForFunction(() => { q.maj(e(0), 1 / 60); return GG.sfx.etat() === 'running' && q.stats().actif; }, null, { timeout: 30000, polling: 50 }).catch(() => {});
    const apres = await p.evaluate(() => ({ c: COMPTE.contextes, etat: GG.sfx.etat(), st: q.stats() }));
    check('après un geste : un seul contexte, celui de l’appli', apres.c === 1 && apres.etat === 'running' && apres.st.actif, apres);
    const f = await p.evaluate(() => ({ ms: GG.sim.quadSons.duree(), pire: GG.sim.quadSons.pire() })); console.log('      les sons d’une machine : ' + Math.round(f.ms) + ' ms en petites tranches, la plus longue de ' + Math.round(f.pire) + ' ms (montre en main, machine partagée)');
    // roule `sec` secondes après 2 s d'établissement, et compte ce qui a été créé
    const route = (o, sec) => p.evaluate(([o, sec]) => new Promise(ok => {
      Object.keys(o).forEach(k => { if (typeof o[k] === 'string') o[k] = eval('(' + o[k] + ')'); });
      const e = FAUX(o), T = [], d = performance.now(); let base = null; q.reglages({ ambiance: 0 });      // sans les oiseaux
      (function image() {
        const t = (performance.now() - d) / 1000, a = performance.now(); q.maj(e(t), 1 / 60); T.push(performance.now() - a);
        if (!base && t > 2) base = Object.assign({}, COMPTE); if (t < 2 + sec) return setTimeout(image, 16);
        T.sort((a, b) => a - b); ok({ noeuds: COMPTE.noeuds - base.noeuds, parSeconde: (COMPTE.rampes - base.rampes) / (t - 2), ms: T[T.length >> 1], st: q.stats() });
      })();
    }), [o, sec]);
    const egal = await route({ course: 0.004, vitesse: 9, tours: 4200, charge: 0.5, nature: 3, glisse: 0.1 }, 3);
    check('en régime : aucun nœud créé', egal.noeuds === 0, egal);
    const vif = await route({ course: 0.004, vitesse: 't=>7+3*Math.sin(t)', tours: 't=>4000+1500*Math.sin(t*1.3)', charge: 't=>0.5+0.4*Math.sin(t*2)', nature: 3, glisse: 't=>0.2+0.2*Math.sin(t*3)' }, 4);
    check('en conduite vive : ' + vif.noeuds + ' nœuds en 4 s (une boucle qui se réveille), ' + vif.ms.toFixed(2) + ' ms par appel' + lent(vif.ms, 0.6) + ', ' + vif.parSeconde.toFixed(0) + ' réglages par seconde, ' + vif.st.sources + ' boucles', vif.noeuds <= 12 && vif.ms < 5 && vif.parSeconde < 900 && vif.st.sources < 28, vif);
    check('la musique se tait pendant la partie', !(await p.evaluate(() => GG.musique.etat().lecture)));
    const alea = await p.evaluate(() => { try { const v = FAUX({})(9); q.maj(v, NaN); v.vitesse = NaN; v.moteur.tours = undefined; v.roues[0].glisse = Infinity; v.roues[1].nature = 99; q.maj(v, 1 / 60); q.jouer('pouet'); q.jouer(); q.autre(3, null); for (let i = 0; i < 60; i++) q.jouer('jante', { volume: 0.05 }); return true; } catch (x) { return String(x.stack); } });
    check('des valeurs farfelues ne cassent rien', alea === true, alea);
    await p.evaluate(() => q.pause(true)); await pause(300);
    const w = await p.evaluate(() => { const a = q.stats(), n = COMPTE.noeuds; q.maj(e(3), 1 / 60); return { a, n: COMPTE.noeuds - n, ui: GG.sfx.play('tap') }; });
    check('pause : le graphe est débranché, l’interface sonne encore', !w.a.actif && w.n === 0 && w.ui !== false, w);
    await p.evaluate(() => q.pause(false)); await p.waitForFunction(() => { q.maj(e(4), 1 / 60); return q.stats().actif; }, null, { timeout: 15000, polling: 50 }).catch(() => {});
    check('reprise', await p.evaluate(() => q.stats().actif && q.stats().sources > 4));
    // la partie se fige sans rien dire (image coupée par le téléphone, avarie) : le moteur ne tient pas sa note derrière le panneau
    const fige = await p.evaluate(() => new Promise(ok => { const d = performance.now(); q.maj(e(4), 1 / 60); (function voit() { const s = (performance.now() - d) / 1000, a = q.stats().actif; if (!a || s > 15) ok({ s, a }); else setTimeout(voit, 40); })(); }));
    check('plus une image, et personne n’a dit « pause » : silence (' + fige.s.toFixed(1) + ' s)', !fige.a && fige.s > 0.2, fige);
    check('… la première image d’après rend le son', await p.evaluate(() => { q.maj(e(4), 1 / 60); return q.stats().actif; }));
    const hoquet = await p.evaluate(() => new Promise(ok => setTimeout(() => { q.maj(e(4), 1 / 60); const d = performance.now(); while (performance.now() - d < 900) ; setTimeout(() => ok(q.stats().actif), 0); }, 60)));
    check('… et un hoquet de presque une seconde ne le coupe pas', hoquet);
    const fin = await p.evaluate(() => { q.detruire(); q.detruire(); s.detruire(); q.maj(e(5), 1 / 60); q.pause(true); return { st: q.stats(), c: COMPTE.contextes }; });
    check('fin de partie : tout est rendu', !fin.st.actif && fin.st.sources === 0 && fin.c === 1, fin);
    await p.context().close();
  }

  console.log('--- Hors ligne : ce que l’on entendrait ---');
  {
    const p = await telephone();
    const rendu = async (o, sec, s) => {
      const b64 = await p.evaluate(async ([o, sec, s]) => {
        ['vitesse', 'tours', 'charge', 'glisse', 'treuil', 'racle', 'mode', 'eau'].forEach(k => { if (typeof o[k] === 'string' && o[k].startsWith('t=>')) o[k] = eval('(' + o[k] + ')'); });
        if (s.cable) s.cable = eval('(' + s.cable + ')');
        const b = await GG.sim.quadSons.rendre(Object.assign({ vehicule: o.id || 'sanglier', etat: FAUX(o), lance: true, fe: 44100 }, s), sec), L = b.getChannelData(0), R = b.getChannelData(1), d = new Float32Array(L.length * 2); d.set(L); d.set(R, L.length);
        const u = new Uint8Array(d.buffer); let t = ''; for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(t);
      }, [o, sec, s || {}]);
      const o2 = Buffer.from(b64, 'base64'), f = new Float32Array(o2.buffer.slice(o2.byteOffset, o2.byteOffset + o2.length)), n = f.length / 2, m = new Float32Array(n - 22050); for (let i = 0; i < m.length; i++) m[i] = (f[i + 22050] + f[n + i + 22050]) / 2;
      return { m, pic: crete(f) };
    };
    const FE = 44100, niv = {}; let pire = 0;
    for (const [id, tr, tours, cyl] of [['sanglier', 1450, 5500, 1], ['grillon', 1500, 6000, 1], ['sauterelle', 1700, 7500, 1], ['tarasque', 1300, 6500, 2]]) {
      const r = await rendu({ id, tours: tr }, 4), g = await rendu({ id, tours, charge: 1, vitesse: 14 }, 2.5), f = rythme(r.m, FE, 7, 30 * cyl), v = tr / 120 * cyl; pire = Math.max(pire, r.pic, g.pic);
      niv[id] = { ralenti: dB(eff(r.m)), plein: dB(eff(g.m)), petit: dB(petit(g.m, FE)), petitRalenti: dB(petit(r.m, FE)), rythme: +f.toFixed(1), voulu: +v.toFixed(1) };
    }
    console.log('      ' + JSON.stringify(niv)); const N = Object.values(niv);
    check('au ralenti, on compte les explosions : une tous les deux tours par cylindre', N.every(x => [1, 2, 0.5].some(k => Math.abs(x.rythme / x.voulu - k) < 0.09)), niv);
    check('plein gaz plus fort que le ralenti (3 à 14 dB)', N.every(x => x.plein - x.ralenti > 3 && x.plein - x.ralenti < 14), niv);
    check('audibles sur un haut-parleur de téléphone', N.every(x => x.petit > -30 && x.petitRalenti > -42), niv);
    check('machines équilibrées entre elles (5 dB d’écart au plus)', Math.max(...N.map(x => x.plein)) - Math.min(...N.map(x => x.plein)) < 5, niv);

    const sols = {}; for (const [nom, nature, glisse] of [['roche', 0, 0.1], ['cailloux', 2, 0.1], ['gravier', 3, 0.1], ['sable', 5, 0.1], ['herbe', 7, 0.1], ['boue', 9, 0.8]]) { const r = await rendu({ nature, vitesse: 6, tours: 3500, charge: 0.4, glisse }, 2.5, { seul: 'sol' }); pire = Math.max(pire, r.pic); sols[nom] = { eff: dB(eff(r.m)), clair: +aigu(r.m).toFixed(2) }; }
    console.log('      ' + JSON.stringify(sols));
    check('chaque sol s’entend, et ils diffèrent : le sable feutré, l’herbe qui siffle, la boue grasse et forte', Object.values(sols).every(x => x.eff > -32 && x.eff < -10) && sols.cailloux.eff > sols.sable.eff + 3 && sols.herbe.clair > 1.4 * sols.sable.clair && sols.gravier.clair > 1.2 * sols.sable.clair && sols.boue.clair < 0.6 * sols.gravier.clair, sols);
    const treuil = "t=>t<1?{sens:0,force:0,longueur:12,tendu:false}:{sens:1,force:6000,longueur:12-t*0.1,tendu:true}", a = await rendu({ treuil, faits: { 90: [{ t: 'choc', force: 3, x: 0, y: 0, z: 0, roue: 0 }] } }, 3), b = await rendu({}, 3); pire = Math.max(pire, a.pic);
    check('le treuil sous charge s’entend par-dessus le ralenti (+' + (dB(petit(a.m.subarray(33075), FE)) - dB(petit(b.m.subarray(33075), FE))).toFixed(1) + ' dB sur un téléphone)', petit(a.m.subarray(33075), FE) > 1.4 * petit(b.m.subarray(33075), FE));
    const tire = await rendu({}, 3, { cable: treuil }), t3 = [a, tire, b].map(x => dB(petit(x.m.subarray(33075), FE))); pire = Math.max(pire, tire.pic);
    check('un ami me tire : j’entends son câble (+' + (t3[1] - t3[2]).toFixed(1) + ' dB), moins fort que mon propre treuil', t3[1] > t3[2] + 2 && t3[1] < t3[0] - 0.5, t3);
    // les coups : à moteur mi-chargé, un vrai choc ressort dans la bande d'un téléphone ; la roue qui prend une arête s'entend aussi, sans que la physique ait rien dit
    const coup = await rendu({ tours: 3200, charge: 0.4, vitesse: 5, nature: 0, faits: { 90: [{ t: 'choc', force: 3, x: 0, y: 0, z: 0, roue: 0 }], 135: [{ t: 'choc', force: 3, x: 0, y: 0, z: 0, roue: -1 }] } }, 3);
    const saute = await rendu({ tours: 3200, charge: 0.4, vitesse: 5, nature: 0, course: 't=>t>1.5&&t<1.8?0.14:0.004' }, 3), fort = (d, t) => dB(petit(d.subarray((t - 0.5) * FE | 0, (t - 0.45) * FE | 0), FE)), calme = d => dB(petit(d.subarray(0.3 * FE, 0.9 * FE), FE));
    const sorties = [fort(coup.m, 1.5) - calme(coup.m), fort(coup.m, 2.25) - calme(coup.m)]; pire = Math.max(pire, coup.pic, saute.pic);
    check('un choc de roue et un choc de caisse ressortent (+' + sorties.map(x => x.toFixed(1)).join(' et +') + ' dB)', sorties.every(x => x > 2.5), sorties);
    // plein gaz aussi : le choc monte avec la charge et creuse un instant le moteur
    const plein = await rendu({ tours: 5500, charge: 1, vitesse: 9, nature: 6, faits: { 90: [{ t: 'choc', force: 4, x: 0, y: 0, z: 0, roue: 0 }] } }, 3), monte = fort(plein.m, 1.5) - calme(plein.m); pire = Math.max(pire, plein.pic);
    check('plein gaz, un choc de roue ressort encore (+' + monte.toFixed(1) + ' dB)', monte > 1, monte);
    const N0 = await p.evaluate(() => { const G = GG.sim.quadSons._Graphe, l = G.prototype.lancer, L = []; G.prototype.lancer = function (n) { L.push(n); return l.apply(this, arguments); }; const e = FAUX({ vitesse: 5, nature: 0, course: t => t > 1.5 && t < 1.8 ? 0.14 : 0.004 }), g = new G(new OfflineAudioContext(2, 48000, 48000), 1, true, { vehicule: 'sanglier', ambiance: 0 }); for (let i = 0; i < 180; i++) g.maj(e(i / 60), 1 / 60, null, i / 60); G.prototype.lancer = l; return L.filter(n => n === 'pneu').length; });
    check('une roue qui prend une arête : le pneu cogne (' + N0 + ' fois)', N0 >= 1 && N0 <= 8, N0);
    check('jamais saturé (crête ' + pire.toFixed(2) + ')', pire < 0.92, pire);

    // à-coups de gaz, de sol et de vitesse : aucun clic (pointe brève très au-dessus de l'aigu ambiant)
    const c = await rendu({ tours: 't=>Math.floor(t*1.3)%2?6500:1500', charge: 't=>Math.floor(t*1.3)%2', vitesse: 't=>Math.floor(t)%2?12:0', nature: 6 }, 5), n = 88, E = [];
    for (let i = 3; i + n < c.m.length; i += n) { let s = 0; for (let k = i; k < i + n; k++) { const x = c.m[k] - 3 * c.m[k - 1] + 3 * c.m[k - 2] - c.m[k - 3]; s += x * x; } E.push(Math.sqrt(s / n)); }
    let clic = 0; for (let i = 60; i < E.length - 60; i++) { const v = E.slice(i - 60, i + 60).sort((x, y) => x - y)[60]; clic = Math.max(clic, E[i] / (v + 6e-4)); }
    check('aucun clic quand le régime et la vitesse sautent (' + clic.toFixed(1) + ')', clic < 14, clic);
    await p.context().close();
  }
  {
    const p = await telephone({ sansAudio: true }); await p.mouse.click(5, 5);
    const r = await p.evaluate(async () => { const q = GG.sim.quadSons.creer({ sons: GG.sim.sons.creer(), vehicule: 'tarasque' }), e = FAUX({ id: 'tarasque' }); q.maj(e(0), 1 / 60); q.jouer('crabot'); q.pause(true); q.pause(false); q.detruire(); await GG.sim.quadSons.preparer('tarasque'); return (await GG.sim.quadSons.rendre({}, 1)) === null; });
    check('appareil sans son : rien ne casse', r === true, r); await p.context().close();
  }
  await browser.close();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nSon de Crampons OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
