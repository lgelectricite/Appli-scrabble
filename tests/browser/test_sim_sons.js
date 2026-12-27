/*
 * Le son des jeux 3D (js/sim/sons.js) : muet et sans erreur dans Node ou sans
 * audio, boucles sans raccord, fréquences justes (explosions, pales, soufflante),
 * niveaux et timbres, aucun nœud créé en régime établi, et bonne entente avec
 * l'appli : même contexte audio, réglages Sons / volume, musique coupée pendant
 * le vol, pause, arrière-plan, voix de la tour.
 */
const path = require('path');
const { chromium } = require('playwright');
const URL_APP = (process.env.GG_URL || 'http://localhost:8642/index.html');
const SCRIPT = new URL('js/sim/sons.js', URL_APP).href;
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const pause = ms => new Promise(r => setTimeout(r, ms));
const dB = x => Math.round(200 * Math.log10(Math.max(1e-9, x))) / 10;

/* amplitude d'une fréquence dans un tableau (Goertzel, fenêtre de Hann) */
function raie(d, fe, f) {
  let s0 = 0, s1 = 0, s2 = 0;
  const w = 2 * Math.PI * f / fe, c = 2 * Math.cos(w), n = d.length;
  for (let i = 0; i < n; i++) { s0 = d[i] * (1 - Math.cos(2 * Math.PI * i / n)) + c * s1 - s2; s2 = s1; s1 = s0; }
  return 2 * Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / n;
}
/* la fréquence la plus forte d'un intervalle */
function pic(d, fe, a, b, pas) {
  let m = 0, f = 0;
  for (let x = a; x <= b; x += pas) { const v = raie(d, fe, x); if (v > m) { m = v; f = x; } }
  return f;
}

(async () => {
  console.log('--- Dans Node : muet, sans erreur, et les boucles se calculent ---');
  const S = require(path.join(__dirname, '../../js/sim/sons.js'));
  {
    let ok = true, err = '';
    try {
      const s = S.creer();
      s.moteur('piston'); s.maj({ regime: 0.5 }); ok = s.jouer('train') === false && s.dire('Bonjour') === false;
      s.pause(true); s.pause(false); s.detruire(); s.maj({ regime: 1 }); s.moteur(null);
      ok = ok && s.stats().actif === false && (await S.rendre({}, 1)) === null && S.voix() === false;
    } catch (e) { ok = false; err = String(e); }
    check('creer, moteur, maj, jouer, dire, pause, detruire, rendre : no-op silencieux', ok, err);

    const mauvaises = [], sautes = [];
    let octets = 0;
    const t0 = Date.now();
    for (const nom of S.boucles.concat(S.noms)) {
      const t = S.table(nom);
      t.canaux.forEach(d => {
        let m = 0, e = 0, saut = 0;
        for (let i = 0; i < d.length; i++) {
          const a = Math.abs(d[i]); if (!(a < 4)) { m = NaN; break; }
          if (a > m) m = a; e += d[i] * d[i];
          if (i) saut = Math.max(saut, Math.abs(d[i] - d[i - 1]));
        }
        octets += d.length * 4;
        if (!(m > 0.05) || !(Math.sqrt(e / d.length) > 0.01)) mauvaises.push(nom);
        // le passage de la fin au début n'est pas plus brusque que l'intérieur de la boucle
        if (S.boucles.includes(nom) && Math.abs(d[0] - d[d.length - 1]) > saut * 1.02) sautes.push(nom);
        if (!S.boucles.includes(nom) && (Math.abs(d[0]) > 0.02 || Math.abs(d[d.length - 1]) > 0.02)) sautes.push(nom);
      });
    }
    check(S.boucles.length + ' boucles et ' + S.noms.length + ' bruitages : valeurs saines (' + (Date.now() - t0) + ' ms, ' + (octets / 1e6).toFixed(0) + ' Mo)', !mauvaises.length, mauvaises);
    check('aucun raccord audible (fin → début)', !sautes.length, sautes);

    // fréquences attendues à la vitesse nominale de chaque boucle
    const mesurer = (nom, a, b) => { const t = S.table(nom); return pic(t.canaux[0], t.fe, a, b, 0.25); };
    const attendu = [
      ['p4-haut', 60, 110, 2500 / 60 * 2, 'quatre cylindres à 2 500 tr/min : 83,3 explosions par seconde'],
      ['p6-haut', 100, 150, 2500 / 60 * 3, 'six cylindres à 2 500 tr/min : 125 par seconde'],
      ['p4-helice', 100, 150, 2500 / 60 * 3, 'hélice tripale à 2 500 tr/min : 125 passages par seconde'],
      ['tp-helice', 90, 150, 1200 / 60 * 6, 'hélice à six pales à 1 200 tr/min : 120 passages par seconde'],
      ['a4-haut', 120, 220, 5000 / 60 * 2, 'voiture 4 cylindres à 5 000 tr/min : 166,7 Hz'],
      ['a6-haut', 220, 380, 6000 / 60 * 3, 'voiture 6 cylindres à 6 000 tr/min : 300 Hz'],
      ['jet-soufflante', 1300, 1500, 70 * 20, 'soufflante de 20 aubes à 4 200 tr/min : 1 400 Hz']
    ];
    for (const [nom, a, b, f, txt] of attendu) { const m = mesurer(nom, a, b); check(txt, Math.abs(m - f) / f < 0.012, m); }
  }

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  async function telephone(opts) {
    opts = opts || {};
    const ctx = await browser.newContext({ viewport: { width: 412, height: 780 }, serviceWorkers: 'block' });
    await ctx.addInitScript(o => {
      try { localStorage.setItem('gg-bienvenue-vu', 'true'); if (o.reglages) localStorage.setItem('gg-reglages', JSON.stringify(o.reglages)); } catch (e) {}
      if (o.sansAudio) { delete window.AudioContext; delete window.webkitAudioContext; delete window.OfflineAudioContext; return; }
      // Playwright compte comme un geste : on simule un téléphone que l'on n'a pas encore touché
      let geste = false;
      ['pointerdown', 'pointerup'].forEach(n => window.addEventListener(n, () => { geste = true; }, true));
      Object.defineProperty(navigator, 'userActivation', { configurable: true, get: () => ({ hasBeenActive: geste, isActive: geste }) });
      // compteurs : contextes ouverts, nœuds créés, rampes programmées
      window.COMPTE = { contextes: 0, noeuds: 0, rampes: 0 };
      const Vrai = window.AudioContext;
      window.AudioContext = function (a) { window.COMPTE.contextes++; return new Vrai(a); };
      window.AudioContext.prototype = Vrai.prototype;
      Object.getOwnPropertyNames(BaseAudioContext.prototype).filter(n => /^create/.test(n)).forEach(n => {
        const f = BaseAudioContext.prototype[n];
        BaseAudioContext.prototype[n] = function () { if (this instanceof Vrai) window.COMPTE.noeuds++; return f.apply(this, arguments); };
      });
      const r = AudioParam.prototype.setTargetAtTime;
      AudioParam.prototype.setTargetAtTime = function () { window.COMPTE.rampes++; return r.apply(this, arguments); };
    }, opts);
    const p = await ctx.newPage();
    p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
    if (opts.nue) { // une page sans js/sfx.js : le module se débrouille seul
      await p.route('**/nue.html', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><button>x</button>' }));
      await p.goto(new URL('nue.html', URL_APP).href);
    } else {
      await p.goto(URL_APP);
      await p.waitForSelector('#catalog .game-tile');
    }
    await p.addScriptTag({ url: SCRIPT });
    return p;
  }

  console.log('--- En vol, branché sur l’appli ---');
  {
    const p = await telephone();
    const avant = await p.evaluate(() => { window.s = GG.sim.sons.creer(); s.moteur('cigale'); s.maj({ regime: 1 }); return { c: COMPTE.contextes, j: s.jouer('train'), st: s.stats() }; });
    check('avant le premier geste : aucun contexte audio, aucun son', avant.c === 0 && avant.j === false && !avant.st.actif, avant);
    await p.mouse.click(5, 5);
    await p.waitForFunction(() => GG.sfx.etat() === 'running' && s.stats().actif, null, { timeout: 8000 }).catch(() => {});
    const apres = await p.evaluate(() => ({ c: COMPTE.contextes, sfx: GG.sfx.etat(), st: s.stats() }));
    check('après un geste : un seul contexte, celui de l’appli', apres.c === 1 && apres.sfx === 'running' && apres.st.actif, apres);
    await p.evaluate(() => GG.sim.sons.preparer('cigale'));
    check('toutes les boucles sont prêtes', (await p.evaluate(() => s.stats().preparation)) === 0);

    // 60 images par seconde pendant 4 s, régime et vitesse qui bougent
    const vol = await p.evaluate(() => new Promise(ok => {
      const o = { regime: 0.3, charge: 0.2, vitesse: 20, vitesseSol: 20, interieur: 1, volets: 0.3, train: 1, sol: 1, surface: 'piste', decrochage: 0, pluie: 0 };
      let i = 0, temps = 0, base = null;
      (function image() {
        o.regime = 0.6 + 0.35 * Math.sin(i / 40); o.charge = 0.65 + 0.35 * Math.sin(i / 25); o.vitesse = 45 + 12 * Math.sin(i / 60);
        const t0 = performance.now(); s.maj(o); temps += performance.now() - t0;
        if (++i === 60) { base = Object.assign({}, COMPTE); temps = 0; }
        if (i < 240) return setTimeout(image, 16);
        ok({ noeuds: COMPTE.noeuds - base.noeuds, rampes: (COMPTE.rampes - base.rampes) / 180, ms: temps / 180, st: s.stats() });
      })();
    }));
    check('régime établi : aucun nœud créé', vol.noeuds === 0, vol);
    check('au plus 32 nœuds actifs (' + vol.st.noeuds + ', dont ' + vol.st.sources + ' boucles)', vol.st.noeuds > 10 && vol.st.noeuds <= 32, vol.st);
    check('maj() légère : ' + vol.ms.toFixed(3) + ' ms et ' + vol.rampes.toFixed(1) + ' rampes par image', vol.ms < 0.6 && vol.rampes < 14, vol);
    check('la musique se tait pendant le vol', !(await p.evaluate(() => GG.musique.etat().lecture)));

    const sons = await p.evaluate(() => GG.sim.sons.noms.filter(n => !s.jouer(n, { volume: 0.2 })));
    check('tous les bruitages partent', !sons.length, sons);
    check('un nom inconnu ne casse rien', await p.evaluate(() => s.jouer('pouet') === false && s.jouer() === false));
    const poly = await p.evaluate(() => { for (let i = 0; i < 40; i++) s.jouer('anneau'); return s.stats().noeuds; });
    check('polyphonie bornée (' + poly + ' nœuds)', poly <= 48, poly);
    const alea = await p.evaluate(() => { try { [null, {}, { regime: NaN, vitesse: 'x', volets: undefined, train: Infinity }, { regime: 9, vitesse: -5, charge: -1, interieur: 7 }].forEach(e => s.maj(e)); return true; } catch (e) { return String(e); } });
    check('des états farfelus ne cassent rien', alea === true, alea);

    // réglages
    await p.evaluate(() => GG.reglages.set('son', false));
    await pause(350);
    let st = await p.evaluate(() => ({ st: s.stats(), j: s.jouer('choc'), etat: GG.sfx.etat() }));
    check('Sons coupés dans les réglages : plus rien, et le contexte dort', !st.st.actif && st.j === false && st.etat === 'suspended', st);
    await p.evaluate(() => GG.reglages.set('son', true));
    await p.waitForFunction(() => GG.sfx.etat() === 'running' && s.stats().actif, null, { timeout: 5000 }).catch(() => {});
    st = await p.evaluate(() => ({ st: s.stats(), j: s.jouer('choc', { volume: 0.2 }) }));
    check('Sons rétablis : le vol sonne de nouveau', st.st.actif && st.j, st);

    // pause
    await p.evaluate(() => s.pause(true));
    await pause(300);
    st = await p.evaluate(() => ({ st: s.stats(), j: s.jouer('choc'), ui: GG.sfx.play('tap'), m: GG.musique.etat().lecture }));
    check('pause : le graphe est débranché, les sons de l’interface marchent encore', !st.st.actif && !st.j && st.ui && !st.m, st);
    await p.evaluate(() => s.pause(false));
    await pause(100);
    check('reprise', await p.evaluate(() => s.stats().actif));

    // arrière-plan
    await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForFunction(() => GG.sfx.etat() === 'suspended', null, { timeout: 4000 }).catch(() => {});
    check('arrière-plan : le contexte dort', (await p.evaluate(() => GG.sfx.etat())) === 'suspended');
    await p.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForFunction(() => GG.sfx.etat() === 'running', null, { timeout: 4000 }).catch(() => {});
    check('retour : il se réveille tout seul', (await p.evaluate(() => GG.sfx.etat())) === 'running');

    // changement d'avion, puis fin de partie
    const chg = await p.evaluate(async () => { const r = []; for (const m of ['jet', 'pelican', 'mistral', 'auto4', 'electrique', null, 'comete']) { s.moteur(m); await GG.sim.sons.preparer(m); for (let i = 0; i < 6; i++) { s.maj({ regime: 0.7, vitesse: 40, train: 0 }); await new Promise(r => setTimeout(r, 30)); } r.push(s.stats().sources); } return r; });
    check('changer de moteur en cours de route (' + chg.join(', ') + ' boucles)', chg[5] < chg[6] && Math.min(...chg) >= 1 && Math.max(...chg) <= 10, chg);
    await p.evaluate(() => { s.detruire(); s.maj({ regime: 1 }); s.jouer('choc'); s.pause(true); s.detruire(); });
    await p.waitForFunction(() => GG.musique.etat().lecture, null, { timeout: 15000 }).catch(() => {});
    const fin = await p.evaluate(() => ({ st: s.stats(), m: GG.musique.etat(), c: COMPTE.contextes }));
    check('fin de partie : le son du jeu s’arrête, la musique d’ambiance revient', !fin.st.actif && (fin.m.lecture || !!fin.m.ambiance) && fin.c === 1, fin);
    await p.context().close();
  }

  console.log('--- La voix de la tour ---');
  {
    const p = await telephone();
    await p.mouse.click(5, 5);
    const v = await p.evaluate(async () => {
      const r = {}, dits = [];
      r.sansVoix = GG.sim.sons.dire('Cigale, autorisé au décollage');
      const faux = { getVoices: () => [{ lang: 'en-US', localService: true, name: 'a' }, { lang: 'fr-FR', localService: false, name: 'réseau' }, { lang: 'fr_CA', localService: true, name: 'b' }, { lang: 'fr-FR', localService: true, name: 'c' }], speak: u => { dits.push(u); setTimeout(() => u.onend && u.onend(), 50); }, cancel: () => {} };
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: faux });
      window.SpeechSynthesisUtterance = function (t) { this.text = t; };
      window.s = GG.sim.sons.creer(); s.moteur('piston');
      r.avec = s.dire('Cigale, autorisé au décollage'); await new Promise(r => setTimeout(r, 400));
      r.voix = dits[0] && dits[0].voice.name; r.n = dits.length; r.volume = dits[0] && dits[0].volume;
      r.off = GG.sim.sons.voix(false) || s.dire('Encore'); r.on = GG.sim.sons.voix(true) && GG.sim.sons.voix();
      GG.reglages.set('son', false); r.muet = s.dire('Encore'); GG.reglages.set('son', true);
      s.detruire(); return r;
    });
    check('sans voix française : pas de voix, pas d’erreur', v.sansVoix === false, v);
    check('voix française locale choisie, une seule phrase dite', v.avec === true && v.voix === 'c' && v.n === 1 && v.volume > 0 && v.volume <= 1, v);
    check('désactivable, et muette si les sons sont coupés', v.off === false && v.on === true && v.muet === false, v);
    await p.context().close();
  }

  console.log('--- Rendu hors ligne : ce que l’on entendrait ---');
  {
    const p = await telephone();
    // rend un état fixe et renvoie le signal (mono, 0,5 s d'établissement retirée)
    const rendu = async (moteur, etat, sec, sons) => {
      const b64 = await p.evaluate(async ([moteur, etat, sec, sons]) => {
        const b = await GG.sim.sons.rendre({ moteur, etat, sons }, sec), L = b.getChannelData(0), R = b.getChannelData(1), d = new Float32Array(L.length);
        for (let i = 0; i < d.length; i++) d[i] = (L[i] + R[i]) / 2;
        const u = new Uint8Array(d.buffer); let s = '';
        for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
        return btoa(s);
      }, [moteur, etat, sec, sons]);
      const o = Buffer.from(b64, 'base64');
      return new Float32Array(o.buffer.slice(o.byteOffset, o.byteOffset + o.length));
    };
    const eff = d => { let s = 0; for (const x of d) s += x * x; return Math.sqrt(s / d.length); };
    const crete = d => { let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); return m; };
    const aigu = d => { let s = 0; for (let i = 1; i < d.length; i++) s += (d[i] - d[i - 1]) ** 2; return Math.sqrt(s / d.length) / eff(d); }; // clarté du timbre
    const petit = d => { let y = 0, z = 0, x1 = 0, y1 = 0, s = 0; const k = Math.exp(-2 * Math.PI * 450 / 44100); for (const x of d) { y = k * (y1 + x - x1); x1 = x; const w = k * (z + y - y1); y1 = y; z = w; s += w * w; } return Math.sqrt(s / d.length); }; // haut-parleur de téléphone
    const D = 22050;

    // niveau des coups les plus forts (10 % des tranches de 10 ms) au-dessus de 450 Hz : ce qui perce sur un téléphone
    const coups = d => { const e = []; for (let i = 0; i + 441 < d.length; i += 441) e.push(petit(d.subarray(Math.max(0, i - 200), i + 441))); e.sort((x, y) => y - x); const n = Math.ceil(e.length / 10); return Math.sqrt(e.slice(0, n).reduce((x, y) => x + y * y, 0) / n); };

    const a = (await rendu('cigale', { tours: 2700, charge: 1, interieur: 0, vitesse: 0 }, 3)).subarray(D);
    const f = pic(a, 44100, 70, 110, 0.25);
    check('Cigale à 2 700 tr/min : 90 explosions par seconde (' + f + ' Hz)', Math.abs(f - 90) < 1.2, f);
    const pale = pic(a, 44100, 125, 145, 0.25);
    check('et 135 passages de pale par seconde (' + pale + ' Hz)', Math.abs(pale - 135) < 1.8, pale);
    const sommet = raie(a, 44100, f), demi = Math.max(raie(a, 44100, 67.5), raie(a, 44100, 112.5), raie(a, 44100, 157.5)), entre = (raie(a, 44100, 79) + raie(a, 44100, 124) + raie(a, 44100, 169)) / 3;
    check('demi-ordres du moteur présents (cylindres inégaux) : ' + (dB(demi) - dB(sommet)).toFixed(0) + ' dB sous la fondamentale', demi > entre * 2, [demi, entre]);

    const niv = {};
    for (const [id, i0] of [['cigale', 0.26], ['mistral', 0.28], ['pelican', 0.6], ['comete', 0.22], ['auto4', 0.13], ['auto6', 0.1]]) {
      const r = (await rendu(id, { regime: i0, charge: 0, interieur: 1, vitesse: 0 }, 2.5)).subarray(D);
      const g = (await rendu(id, { regime: 1, charge: 1, interieur: 1, vitesse: 40 }, 2.5)).subarray(D);
      const e = (await rendu(id, { regime: 1, charge: 1, interieur: 0, vitesse: 40 }, 2.5)).subarray(D);
      niv[id] = { ralenti: dB(eff(r)), plein: dB(eff(g)), dehors: dB(eff(e)), petit: dB(petit(g)), crete: +Math.max(crete(g), crete(e)).toFixed(2), clair: +(aigu(e) / aigu(g)).toFixed(2), avion: !/auto/.test(id) };
    }
    console.log('      ' + JSON.stringify(niv));
    const N = Object.values(niv);
    check('plein gaz nettement plus fort que le ralenti (6 à 20 dB)', N.every(x => x.plein - x.ralenti > 6 && x.plein - x.ralenti < 20), niv);
    check('moteurs équilibrés entre eux (4 dB d’écart au plus)', Math.max(...N.map(x => x.plein)) - Math.min(...N.map(x => x.plein)) < 4, niv);
    check('audibles sur un haut-parleur de téléphone (> −32 dB au-dessus de 450 Hz)', N.every(x => x.petit > -32), niv);
    check('jamais saturés (crête < 0,85)', N.every(x => x.crete < 0.85), niv);
    check('timbre plus ouvert dehors que dans la cabine', N.every(x => x.clair > (x.avion ? 1.15 : 1.04)), niv);

    const coupe = (await rendu('cigale', { marche: false, vitesse: 34, interieur: 1 }, 2.5)).subarray(D);
    const vite = (await rendu(null, { vitesse: 60, interieur: 1 }, 2.5)).subarray(D), lent = (await rendu(null, { vitesse: 20, interieur: 1 }, 2.5)).subarray(D);
    check('moteur coupé : il reste le vent (' + dB(eff(coupe)) + ' dB)', dB(eff(coupe)) < niv.cigale.ralenti - 2 && dB(eff(coupe)) > -45, dB(eff(coupe)));
    check('le vent monte avec la vitesse', dB(eff(vite)) - dB(eff(lent)) > 8, [dB(eff(lent)), dB(eff(vite))]);
    const fond = { regime: 0.6, charge: 0.4, interieur: 1, vitesse: 90 };
    const calme = coups((await rendu('comete', fond, 2.5)).subarray(D));
    for (const [nom, plus] of [['terrain', { terrain: true }], ['survitesse', { survitesse: true }], ['décrochage', { decrochage: 0.7 }]]) {
      const x = coups((await rendu('comete', Object.assign({}, fond, plus), 2.5)).subarray(D));
      check('alarme ' + nom + ' : ressort du fond (+' + (dB(x) - dB(calme)).toFixed(1) + ' dB sur un téléphone)', dB(x) - dB(calme) > 2.5);
    }
    check('état nul : silence complet', crete(await rendu(null, { vitesse: 0 }, 1)) === 0);

    // à-coups de régime et de caméra : aucun clic (pointe brève très au-dessus de l'aigu ambiant)
    const pires = await p.evaluate(async () => {
      const r = {};
      for (const m of ['cigale', 'mistral', 'pelican', 'comete', 'auto4', 'auto6', 'electrique']) {
        const b = await GG.sim.sons.rendre({ moteur: m, etat: t => ({ regime: Math.floor(t * 1.3) % 2 ? 1 : 0.3, charge: Math.floor(t * 1.3) % 2, interieur: Math.floor(t / 2) % 2, vitesse: 40 }) }, 6);
        const d = b.getChannelData(0), n = 88, e = [];
        for (let i = 3; i + n < d.length; i += n) { let s = 0; for (let k = i; k < i + n; k++) { const x = d[k] - 3 * d[k - 1] + 3 * d[k - 2] - d[k - 3]; s += x * x; } e.push(Math.sqrt(s / n)); }
        let pire = 0;
        for (let i = 60; i < e.length - 60; i++) { const v = e.slice(i - 60, i + 60).sort((a, b) => a - b)[60]; pire = Math.max(pire, e[i] / (v + 3e-4)); }
        r[m] = +pire.toFixed(1);
      }
      return r;
    });
    check('aucun clic quand le régime et la caméra sautent', Object.values(pires).every(v => v < 14), pires);

    console.log('--- Les vrais enregistrements des voitures ---');
    await p.addScriptTag({ url: new URL('js/sim/outils.js', URL_APP).href });
    const la = await p.evaluate(async () => {
      const f = Object.keys((await (await fetch('data/corniche/corniche.json')).json()).fichiers).filter(n => /-sons\.bin$/.test(n)), r = [];
      for (const n of f) { const id = /(\w+)-sons/.exec(n)[1], q = GG.sim.outils.lirePaquet(await (await fetch('data/corniche/' + n)).arrayBuffer()), v = window.PAQ = window.PAQ || {}; v[id] = q; r.push({ id, ok: GG.sim.sons.vrais(id, q), refus: GG.sim.sons.vrais.refus, moteur: q.meta.moteur && { genre: q.meta.moteur.genre, ralenti: q.meta.moteur.ralenti, maxi: q.meta.moteur.maxi } }); }
      return r;
    });
    check('les paquets livrés s’ouvrent : ' + la.map(x => x.id).join(', '), la.length > 0 && la.every(x => x.ok), la);
    for (const x of la.filter(y => y.moteur)) {
      // une voiture à la fois reste en mémoire : on la range à nouveau avant de l'entendre
      const joue = async (etat, sec) => { await p.evaluate(id => GG.sim.sons.vrais(id, PAQ[id]), x.id); const g = await p.evaluate(async ([id, type, etat, sec]) => { const b = await GG.sim.sons.rendre({ moteur: type, options: { vrais: id }, etat }, sec), d = Array.from(b.getChannelData(0)); return d; }, [x.id, { girelle: 'auto6', nacre: 'electrique' }[x.id] || 'auto4', etat, sec]); return Float32Array.from(g).subarray(D); };
      const haut = Math.round(x.moteur.maxi * 0.9), mi = Math.round(x.moteur.maxi * 0.55);
      if (x.moteur.genre === 'electrique') { const s = await joue({ tours: haut, charge: 0.7, interieur: 1, vitesse: 0 }, 1.5), z = await joue({ tours: 0, charge: 0, interieur: 1, vitesse: 0 }, 1.5), c = await joue({ tours: 0, charge: 0, interieur: 1, vitesse: 0, marche: 0 }, 1.5), N3 = [s, z, c].map(d => dB(eff(d))); check(x.id + ' : électrique, elle chante en roulant, ses pompes murmurent à l’arrêt, et plus rien contact coupé', N3[0] > -48 && N3[1] > -56 && N3[1] < Math.min(-38, N3[0] - 15) && N3[2] < -70, N3); continue; }
      const h = await joue({ tours: haut, charge: 1, interieur: 0, vitesse: 0 }, 2.5), l = await joue({ tours: haut, charge: 0, interieur: 0, vitesse: 0 }, 2.5), m = await joue({ tours: mi, charge: 1, interieur: 1, vitesse: 0 }, 2.5), r = await joue({ tours: x.moteur.ralenti, charge: 0, interieur: 1, vitesse: 0 }, 2.5);
      const ordre = x.id === 'girelle' ? 3 : 2, juste = (d, tr) => { const v = tr / 60 * ordre; return pic(d, 44100, v * 0.96, v * 1.04, v / 2000) / v; }, e = [juste(h, haut), juste(m, mi)], N2 = [r, m, l, h].map(d => dB(eff(d)));
      check(x.id + ' : à ' + mi + ' et ' + haut + ' tr/min, les explosions tombent juste (à 0,5 % près)', e.every(v => Math.abs(v - 1) < 0.005), e);
      check(x.id + ' : ralenti, mi-régime, pied levé, à fond : ' + N2.join(', ') + ' dB', N2[3] - N2[2] > 3 && N2[3] - N2[0] > 8 && N2[0] > -48 && N2[3] < -10, N2);
      check(x.id + ' : jamais saturée', crete(h) < 0.85, crete(h));
    }
    await p.context().close();
  }

  console.log('--- Cas limites ---');
  {
    const p = await telephone({ sansAudio: true });
    await p.mouse.click(5, 5);
    const r = await p.evaluate(async () => { const s = GG.sim.sons.creer(); s.moteur('jet'); s.maj({ regime: 1 }); const j = s.jouer('train'); s.pause(true); s.pause(false); s.detruire(); return { j, r: await GG.sim.sons.rendre({}, 1) }; });
    check('appareil sans Web Audio : tout se tait, rien ne casse', r.j === false && r.r === null, r);
    await p.context().close();
  }
  {
    const p = await telephone({ reglages: { son: false } });
    await p.mouse.click(5, 5);
    const r = await p.evaluate(() => { const s = GG.sim.sons.creer(); s.moteur('piston'); s.maj({ regime: 1 }); const x = { j: s.jouer('train'), c: COMPTE.contextes, st: s.stats().actif }; s.detruire(); return x; });
    check('sons coupés dès le départ : pas même un contexte audio', r.j === false && r.c === 0 && !r.st, r);
    await p.context().close();
  }
  {
    /* iPhone en silencieux : Web Audio ne s’entend que si l’appli se dit lecteur, et après un appel reçu js/sfx.js n’y suffit plus */
    const p = await telephone({});
    await p.evaluate(() => { let t = 'auto'; Object.defineProperty(navigator, 'audioSession', { configurable: true, value: { get type() { return t; }, set type(v) { t = v; } } }); });
    await p.mouse.click(5, 5);
    const r = await p.evaluate(() => { const S = GG.sim.sons, r = [], dit = () => r.push(navigator.audioSession.type), a = S.creer(); a.moteur('piston'); dit(); GG.reglages.set('son', false); dit(); GG.reglages.set('son', true); dit(); const b = S.creer(); b.moteur('jet'); a.detruire(); dit(); b.detruire(); dit(); return r; });
    check('un jeu 3D ouvert : l’appli se dit lecteur, le temps de la partie, et seulement si nos sons sont mis', r.join() === 'playback,auto,playback,playback,auto', r);
    await p.context().close();
  }
  {
    const p = await telephone({ nue: true });
    await p.mouse.click(5, 5);
    await p.evaluate(() => { window.s = GG.sim.sons.creer(); s.moteur('piston'); });
    await p.waitForFunction(() => s.stats().contexte === 'running', null, { timeout: 5000 }).catch(() => {});
    const r = await p.evaluate(() => ({ st: s.stats(), j: s.jouer('bip'), c: COMPTE.contextes }));
    check('sans js/sfx.js : son propre contexte', r.st.actif && r.j && r.c === 1, r);
    await p.context().close();
  }

  await browser.close();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nSon des jeux 3D OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
