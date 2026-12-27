/*
 * Audio : vrais bruitages (cartes, jetons, dés…) selon le jeu, musique
 * d'ambiance qui suit l'écran, réglages, pause en arrière-plan, et aucune
 * erreur sur un appareil sans audio.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const URL_APP = (process.env.GG_URL || 'http://localhost:8642/index.html');
const RACINE = path.join(__dirname, '..', '..');
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const pause = ms => new Promise(r => setTimeout(r, ms));

// 4 s de la3 très doux en WAV : remplace les .m4a pendant les tests, pour
// vérifier l'enchaînement des morceaux sans attendre 2 min 30 (et sur un
// Chromium qui ne lit pas l'AAC)
function wavTest(secondes) {
  const fe = 22050, n = Math.round(fe * secondes), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(fe, 24); b.writeUInt32LE(fe * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / fe) * 2000), 44 + i * 2);
  return b;
}

// familles de bruitages déclarées dans js/sfx.js et sw.js
function familles(src, nomVar) {
  const m = src.match(new RegExp('var ' + nomVar + ' = \\{([\\s\\S]*?)\\};'));
  const o = {};
  if (m) m[1].replace(/'([a-z-]+)': (\d+)/g, (x, f, n) => { o[f] = +n; });
  return o;
}

(async () => {
  console.log('--- Les fichiers audio sont là, et partout les mêmes ---');
  const sfxJs = fs.readFileSync(path.join(RACINE, 'js/sfx.js'), 'utf8');
  const swJs = fs.readFileSync(path.join(RACINE, 'sw.js'), 'utf8');
  const dansSfx = familles(sfxJs, 'FICHIERS'), dansSw = familles(swJs, 'BRUITAGES');
  const surDisque = {};
  fs.readdirSync(path.join(RACINE, 'audio/sfx')).forEach(f => {
    const m = f.match(/^([a-z-]+)-(\d+)\.wav$/);
    if (m) surDisque[m[1]] = Math.max(surDisque[m[1]] || 0, +m[2]);
  });
  check('js/sfx.js décrit tous les bruitages du disque', JSON.stringify(Object.keys(dansSfx).sort().map(k => k + dansSfx[k])) ===
    JSON.stringify(Object.keys(surDisque).sort().map(k => k + surDisque[k])), { dansSfx, surDisque });
  check('le service worker installe les mêmes bruitages', JSON.stringify(dansSw) === JSON.stringify(
    Object.keys(dansSw).reduce((o, k) => { o[k] = dansSfx[k]; return o; }, {})) &&
    Object.keys(dansSw).length === Object.keys(dansSfx).length);
  const tailleSfx = fs.readdirSync(path.join(RACINE, 'audio/sfx'))
    .reduce((t, f) => t + fs.statSync(path.join(RACINE, 'audio/sfx', f)).size, 0);
  check('bruitages légers (< 2,5 Mo en tout)', tailleSfx < 2.5e6, tailleSfx);
  check('crédits : Kenney et Kevin MacLeod (CC BY 4.0)', (() => {
    const h = fs.readFileSync(path.join(RACINE, 'index.html'), 'utf8');
    return /Kenney/.test(h) && /Kevin MacLeod \(incompetech\.com\)/.test(h) && /By Attribution 4\.0/.test(h);
  })());

  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--autoplay-policy=user-gesture-required']
  });
  async function telephone(opts) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 780 }, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { try { localStorage.setItem('gg-bienvenue-vu', 'true'); } catch (e) {} });
    if (opts && opts.sansAudio) {
      await ctx.addInitScript(() => { delete window.AudioContext; delete window.webkitAudioContext; });
    }
    if (opts && opts.auLever) await ctx.addInitScript(() => { // un lecteur neuf ne part que quand le doigt se lève, pas quand il se pose
      const vrai = HTMLMediaElement.prototype.play, libres = new WeakSet(); let leve = false; window.__refus = 0;
      ['pointerup', 'touchend', 'click', 'keydown'].forEach(t => window.addEventListener(t, e => { if (e.isTrusted) { leve = true; setTimeout(() => { leve = false; }, 0); } }, true));
      HTMLMediaElement.prototype.play = function () { if (leve) libres.add(this); if (libres.has(this)) return vrai.call(this); window.__refus++; return Promise.reject(new DOMException('au lever seulement', 'NotAllowedError')); };
    });
    const p = await ctx.newPage();
    p.on('pageerror', e => { failures++; console.log('  FAIL JS: ' + e.message); });
    await p.goto(URL_APP);
    await p.waitForSelector('#catalog .game-tile');
    const wav = wavTest(4);
    await ctx.route(/\/audio\/musique\/[a-z-]+\.m4a$/, r => r.fulfill({ status: 200, contentType: 'audio/wav', body: wav }));
    await p.reload();
    await p.waitForSelector('#catalog .game-tile');
    return p;
  }
  const etat = p => p.evaluate(() => GG.musique.etat());

  {
    const p = await telephone();
    const pistes = await p.evaluate(() => GG.musique.pistes());
    const toutes = [...new Set([].concat(...Object.values(pistes)))];
    const tailles = {};
    for (const t of toutes) {
      try { tailles[t] = fs.statSync(path.join(RACINE, 'audio/musique', t + '.m4a')).size; } catch (e) { tailles[t] = 0; }
    }
    const servies = await p.evaluate(async l => {
      const o = {};
      for (const t of l) {
        const r = await fetch('audio/musique/' + t + '.m4a');
        o[t] = r.ok ? (await r.arrayBuffer()).byteLength : 0;
      }
      return o;
    }, toutes);
    check('toutes les musiques d’ambiance existent (' + toutes.length + ')',
      toutes.length >= 10 && Object.values(tailles).every(n => n > 200000), tailles);
    check('et sont servies', Object.values(servies).every(n => n > 0), servies);
    // les vrais fichiers (sans le WAV de test) : AAC lisible et décodable
    const decode = await p.evaluate(async l => {
      if (!document.createElement('audio').canPlayType('audio/mp4; codecs="mp4a.40.2"')) return 'sans-aac';
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const o = {};
      for (const t of l) {
        try {
          const buf = await ac.decodeAudioData(await (await fetch('audio/musique/' + t + '.m4a?vrai')).arrayBuffer());
          o[t] = Math.round(buf.duration);
        } catch (e) { o[t] = 0; }
      }
      ac.close();
      return o;
    }, toutes);
    if (decode === 'sans-aac') console.log('  --  (ce Chromium ne lit pas l’AAC : décodage réel non vérifié)');
    else check('les vraies musiques se décodent (60 à 150 s)', Object.values(decode).every(d => d >= 60 && d <= 151), decode);

    console.log('--- L’ambiance suit l’écran ---');
    check('accueil : « accueil »', (await etat(p)).ambiance === 'accueil', await etat(p));
    check('pas de musique avant le premier geste', !(await etat(p)).lecture);
    await p.click('.game-tile[data-g="poker"]');
    await pause(200);
    check('Poker : ambiance casino', (await etat(p)).ambiance === 'casino', await etat(p));
    await p.waitForFunction(() => GG.musique.etat().lecture, null, { timeout: 8000 }).catch(() => {});
    let e = await etat(p);
    check('après un geste, la musique joue (' + e.piste + ')', e.lecture && /bossa-antigua|airport-lounge/.test(e.piste), e);
    check('à bon volume (réglage 55 %)', Math.abs(e.volume - 0.9 * 0.55 * 0.55) < 0.02, e.volume);
    // morceau fini : le suivant de la même ambiance enchaîne
    const premier = e.piste;
    await p.waitForFunction(pr => GG.musique.etat().piste !== pr, premier, { timeout: 12000 }).catch(() => {});
    e = await etat(p);
    check('fin du morceau : le suivant enchaîne (' + premier + ' → ' + e.piste + ')',
      e.piste !== premier && /bossa-antigua|airport-lounge/.test(e.piste) && e.ambiance === 'casino', e);
    await p.click('#screen-mini-setup [data-back]');
    await pause(200);
    check('retour à l’accueil : « accueil »', (await etat(p)).ambiance === 'accueil');
    await p.click('.game-tile[data-g="manoir"]');
    await pause(200);
    check('Manoir : ambiance mystère', (await etat(p)).ambiance === 'manoir');
    await p.click('#screen-mini-setup [data-back]');
    await p.click('.game-tile[data-g="mots"]');
    await pause(200);
    check('Words : ambiance réflexion', (await etat(p)).ambiance === 'reflexion', await etat(p));
    const inconnus = await p.evaluate(() => {
      const ids = [...document.querySelectorAll('#catalog .game-tile')].map(t => t.dataset.g);
      return ids.filter(id => GG.musique.ambianceDuJeu(id) === 'accueil');
    });
    check('chaque jeu du catalogue a son ambiance', inconnus.length === 0, inconnus);

    console.log('--- Vrais bruitages selon le jeu ---');
    await p.evaluate(() => GG.sfx.contexte('poker'));
    await p.waitForFunction(() => ['carte-glisse', 'carte-pose', 'jeton-pose', 'jetons-main']
      .every(f => GG.sfx.enregistres().indexOf(f) !== -1), null, { timeout: 8000 }).catch(() => {});
    check('Poker : cartes et jetons chargés', await p.evaluate(() => GG.sfx.enregistres().length >= 5),
      await p.evaluate(() => GG.sfx.enregistres()));
    const joue = async (nom, jeu) => p.evaluate(([n, j]) => {
      GG.sfx.contexte(j);
      const ok = GG.sfx.play(n);
      return { ok, d: GG.sfx.dernier() };
    }, [nom, jeu]);
    let r = await joue('deal', 'poker');
    check('Poker : la donne = une vraie carte qui glisse', r.ok && r.d.enregistre === 'carte-glisse', r);
    r = await joue('chip', 'poker');
    check('Poker : une mise = un vrai jeton', r.ok && r.d.enregistre === 'jeton-pose', r);
    r = await joue('drop', 'poker');
    check('Poker : tapis = on pousse toute sa pile', r.ok && r.d.enregistre === 'jetons-main', r);
    r = await joue('hit', 'blackjack');
    check('Blackjack : le « bust » reste un effet (pas un bruit de carte)', r.ok && r.d.enregistre === null, r);
    r = await joue('shuffle', 'bonbons');
    check('Bonbons : le mélange reste un effet (pas un paquet de cartes)', r.ok && r.d.enregistre === null, r);
    r = await joue('deal', '');
    check('hors d’un jeu : sons de synthèse', r.ok && r.d.enregistre === null, r);
    // pas encore chargé : la synthèse prend le relais, sans attendre
    r = await p.evaluate(() => { GG.sfx.contexte('yams'); const ok = GG.sfx.play('dice'); return { ok, d: GG.sfx.dernier() }; });
    check('famille pas encore chargée : le son part quand même', r.ok, r);
    await p.waitForFunction(() => GG.sfx.enregistres().indexOf('des-lancer') !== -1, null, { timeout: 8000 }).catch(() => {});
    r = await joue('dice', 'yams');
    check('Yams : de vrais dés', r.ok && r.d.enregistre === 'des-lancer', r);
    const voixMax = await p.evaluate(() => {
      GG.sfx.contexte('poker');
      for (let i = 0; i < 12; i++) { GG.sfx.play('deal'); }
      return GG.sfx.voix();
    });
    check('une donne rapide ne sature pas (voix plafonnées)', voixMax <= 12, voixMax);

    console.log('--- Musique : fanfare, arrière-plan ---');
    await p.click('#screen-mots-home [data-back]').catch(() => {});
    const avant = (await etat(p)).volume;
    await p.evaluate(() => GG.sfx.play('win'));
    await pause(400);
    const pendant = (await etat(p)).volume;
    check('la musique se fait discrète pendant une fanfare', pendant < avant * 0.6, { avant, pendant });
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await pause(300);
    check('appli en arrière-plan : la musique s’arrête', !(await etat(p)).lecture);
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await p.waitForFunction(() => GG.musique.etat().lecture, null, { timeout: 5000 }).catch(() => {});
    check('de retour : elle reprend', (await etat(p)).lecture);

    console.log('--- Réglages ---');
    await p.goto(URL_APP);
    await p.waitForSelector('#catalog .game-tile');
    await p.click('#btn-reglages');
    await p.waitForSelector('#screen-reglages.active');
    check('interrupteur Musique affiché et activé', await p.locator('#rg-musique.on').count() === 1);
    check('curseurs de volume (effets 80, musique 55)', await p.inputValue('#rg-vol-effets') === '80' &&
      await p.inputValue('#rg-vol-musique') === '55');
    await p.click('#rg-musique');
    await pause(700);
    check('musique coupée : plus rien ne joue', !(await etat(p)).lecture);
    await p.locator('#rg-vol-musique').evaluate(el => { el.value = '30'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.locator('#rg-vol-effets').evaluate(el => { el.value = '60'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.reload();
    await p.waitForSelector('#catalog .game-tile');
    const R = await p.evaluate(() => JSON.parse(localStorage.getItem('gg-reglages')));
    check('réglages gardés (musique non, volumes 0,6 / 0,3)', R.musique === false && R.volume === 0.6 && R.volumeMusique === 0.3, R);
    await p.click('#btn-reglages');
    check('après rechargement : interrupteur éteint, curseurs à jour', await p.locator('#rg-musique.on').count() === 0 &&
      await p.inputValue('#rg-vol-musique') === '30' && await p.isDisabled('#rg-vol-musique'));
    await p.click('#rg-musique');
    check('rallumée', await p.evaluate(() => GG.reglages.get('musique')) === true);
    await p.waitForFunction(() => GG.musique.etat().lecture, null, { timeout: 8000 }).catch(() => {});
    check('rallumée : la musique repart', (await etat(p)).lecture);
    // couper le son coupe aussi la musique
    await p.click('#rg-son');
    await pause(700);
    check('son coupé : musique arrêtée, curseurs grisés', !(await etat(p)).lecture &&
      await p.isDisabled('#rg-vol-effets') && await p.isDisabled('#rg-vol-musique'));
    await p.click('#rg-son');

    console.log('--- Menu en jeu : 🎵 et 🔊 ---');
    await p.click('#screen-reglages [data-back]');
    await p.click('.game-tile[data-g="p4"]');
    await p.click('#btn-mini-solo');
    await p.click('#btn-msolo-start');
    await p.waitForSelector('.p4-cell');
    await p.click('#btn-mini-menu');
    check('le menu propose Musique et Sons', await p.locator('#btn-menu-musique[aria-pressed=true]').count() === 1 &&
      await p.locator('#btn-menu-sons[aria-pressed=true]').count() === 1);
    await p.click('#btn-menu-musique');
    check('🎵 coupe la musique (et seulement elle)', await p.evaluate(() => GG.reglages.get('musique')) === false &&
      await p.evaluate(() => GG.reglages.get('son')) === true &&
      await p.locator('#btn-menu-musique[aria-pressed=false]').count() === 1);
    await p.click('#btn-menu-musique');
    check('🎵 la remet', await p.evaluate(() => GG.reglages.get('musique')) === true);
    const bb = await p.locator('#btn-menu-musique').boundingBox();
    check('boutons faciles à toucher (≥ 44 px)', bb && bb.height >= 44, bb);
    await p.click('#btn-menu-quit');
    await p.click('#btn-confirm-yes');

    /* une partie 3D prend le silence, puis le rend en se fermant (js/sim/sons.js, puis js/sim/ecran.js) : la musique du menu repartait, et se taisait une demi-seconde après */
    await p.waitForFunction(() => GG.musique.etat().lecture, null, { timeout: 8000 }).catch(() => {}); const jouait = (await etat(p)).lecture;
    await p.evaluate(() => { GG.musique.ambiance('silence'); GG.sfx.partager(true, true); }); await pause(1500); const taite = !(await etat(p)).lecture;
    await p.evaluate(() => { GG.sfx.partager(false); GG.musique.ambiance('avion'); }); await pause(2500);
    check('une partie 3D se ferme : la musique du menu revient, et reste', jouait && taite && (await etat(p)).lecture, [jouait, taite, await etat(p)]);
    await p.evaluate(() => { GG.reglages.set('musique', false); setTimeout(() => GG.reglages.set('musique', true), 150); }); await pause(2500); check('coupée puis remise aussitôt : elle joue', (await etat(p)).lecture, await etat(p));
    await p.evaluate(() => GG.reglages.set('musique', false)); await pause(700); check('… et la couper l’arrête toujours', !(await etat(p)).lecture, await etat(p)); await p.evaluate(() => GG.reglages.set('musique', true));

    /* sur un iPhone en silencieux, les bruitages ne s'entendent que si un lecteur <audio> a joué : le premier geste les prépare aussi quand la musique est coupée */
    await p.evaluate(() => GG.reglages.set('musique', false)); await p.reload(); await p.waitForSelector('#catalog .game-tile');
    await p.click('#btn-reglages'); await p.waitForFunction(() => GG.sfx.etat() === 'running', null, { timeout: 8000 }).catch(() => {}); await pause(300);
    check('musique coupée : le premier geste prépare quand même les lecteurs (iPhone en silencieux), sans musique', (await etat(p)).prete && !(await etat(p)).lecture && await p.evaluate(() => GG.sfx.play('drop')), await etat(p));
    await p.context().close();
  }

  for (const auLever of [false, true]) {
    /* appli ouverte son coupé, son remis dans la pause d'un jeu 3D : c'est lui qui ouvre le contexte. De retour au menu, la musique attendait une demi-minute de silence, puis un toucher.
       Et sur un téléphone qui refuse la lecture au doigt qui se pose, on la redemande au même toucher, quand il se lève : refusée une fois, elle ne revenait plus */
    const p = await telephone({ auLever });
    await p.evaluate(() => GG.reglages.set('son', false)); await p.reload(); await p.waitForSelector('#catalog .game-tile'); await p.click('#btn-reglages'); await pause(300);
    const avant = await p.evaluate(() => GG.sfx.etat());
    await p.evaluate(() => { GG.musique.ambiance('silence'); GG.reglages.set('son', true); GG.sfx.partager(true, true); }); await p.waitForFunction(() => GG.sfx.etat() === 'running', null, { timeout: 8000 }).catch(() => {});
    await p.mouse.click(5, 300); await pause(300); const pendant = await etat(p);
    await p.evaluate(() => { GG.sfx.partager(false); GG.musique.ambiance('avion'); }); await p.mouse.click(5, 300); await pause(2500);
    check(auLever ? '… et de même quand le téléphone n’accorde la lecture qu’au doigt levé' : 'son remis pendant une partie 3D : de retour au menu, la musique vient au premier toucher',
      avant === 'absent' && !pendant.prete && (await etat(p)).lecture && (!auLever || (await p.evaluate(() => window.__refus)) > 0), [avant, pendant, await etat(p), await p.evaluate(() => window.__refus)]);
    await p.context().close();
  }

  console.log('--- Appareil sans audio : aucune erreur ---');
  {
    const p = await telephone({ sansAudio: true });
    await p.click('.game-tile[data-g="poker"]');
    await p.click('#screen-mini-setup [data-back]');
    await p.click('#btn-reglages');
    await p.click('#rg-musique');
    await p.click('#rg-musique');
    await p.locator('#rg-vol-musique').evaluate(el => { el.value = '20'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    const e = await etat(p);
    check('pas de lecteur, pas d’erreur', e.prete === false && e.lecture === false, e);
    check('play() répond non sans lever', await p.evaluate(() => GG.sfx.play('deal') === false));
    await p.context().close();
  }

  await browser.close();
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nTests audio OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
