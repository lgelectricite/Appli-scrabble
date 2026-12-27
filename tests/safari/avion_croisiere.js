/*
 * La vue de croisière de « Ciel d’Azur » dans le vrai Safari : node tests/safari/avion_croisiere.js mac|iphone
 * Les mesures de tests/browser/test_avion_croisiere.js, refaites par la puce graphique d’Apple : ses nuanceurs se compilent, chaque nuage du lointain est celui que l’on bâtit de près dans la même
 * cellule, la mer ne se répète pas et ne clignote pas au ras des côtes ; et ce que coûte une image à la taille du téléphone, avec et sans ces nuages. Le site en ligne (GG_URL) peut n’avoir ni les uns ni l’autre : on le dit.
 * L’iPhone simulé tourne sur une machine souvent débordée, et sa carte graphique peut lâcher la page en route : ce qu’on lirait ensuite ne voudrait rien dire. On recommence alors cette partie-là à
 * neuf, trois fois au plus.
 */
'use strict';
const P = require('./pilote.js'), fs = require('fs'), path = require('path'), { outils, COTES } = require('../browser/test_avion_croisiere.js');
const SUR = process.argv[2] || 'mac', C = process.env.GG_CAPTURES || path.join(__dirname, 'captures'), t0 = Date.now(), sec = () => ((Date.now() - t0) / 1000).toFixed(0) + ' s';
const EN_LIGNE = 'https://lgelectricite.github.io/Appli-scrabble/', IMAGES = +process.env.GG_IMAGES || 15; let echecs = 0, ou = 'au départ', dits = null; P.garde(40, () => ou);
const dit = (n, c, e) => { if (!c) echecs++; console.log((c ? '  OK  ' : '  FAIL ') + n + (e === undefined ? '' : ' : ' + JSON.stringify(e))); }, check = (...a) => { if (dits) dits.push(a); else dit(...a); };

(async () => {
  /* sans service worker : à la première visite, il recharge la page */
  const U = await P.serveur('/sw\\.js'), W = await P.ouvrir({ sur: SUR, essais: 30, calme: true });
  try {
    const M = async (nom, ...a) => { ou = nom + ' ' + JSON.stringify(a); return W.evp((n, a) => window.CROISIERE[n].apply(null, a), nom, a); };
    const garde = async nom => { fs.mkdirSync(C, { recursive: true }); fs.writeFileSync(path.join(C, SUR + '-' + nom + '.jpg'), Buffer.from(await M('png', 'image/jpeg'), 'base64')); };
    const mem = quoi => { const m = P.memoire(); console.log('    ' + sec() + ', ' + quoi + ' : page ' + m.page + ' Mo, puce ' + m.puce + ' Mo'); };
    console.log('Safari ' + W.capacites.browserVersion + (W.telephone ? ', ' + W.telephone.nom + ', iOS ' + W.telephone.ios : ''));
    const debut = async () => {
      await W.va(U); await P.attends(6000); if (process.env.GG_URL) { await W.va(U); await P.attends(4000); }
      await W.attends(() => !!(window.GG && GG.sim && GG.sim.charge), 90000); const toiles = await W.ev(P.toilesDeLecture); await W.ev('function () { (' + outils + ')(); return 1; }'); await M('ouvre', 956, 440); return toiles;
    };
    const partie = async f => {
      for (let i = 1; ; i++) {
        let faute = null; dits = []; try { await f(); } catch (e) { faute = e; }
        const l = dits, la = ou, mal = await M('sante').catch(e => 'muette (' + e.message.slice(0, 120) + ')'); dits = null;
        if (mal && i < 3) { console.log('    ' + sec() + ', la carte graphique est ' + mal + ' ; on en était à ' + la + (faute ? ', ' + faute.message.slice(0, 160) : '') + '. On recommence à neuf (charge ' + P.sh('sysctl -n vm.loadavg') + ')'); await P.attends(20000); await debut(); continue; }
        l.forEach(a => dit(...a)); if (mal) dit('la carte graphique répond', false, mal);
        if (faute || l.some(a => !a[1])) console.log('    ce que la carte graphique refuse : ' + JSON.stringify([await M('fautes').catch(e => e.message.slice(0, 300)), await W.ev(() => (window.__erreurs || []).slice(-6)).catch(() => 'muette')]).slice(0, 5000));
        if (faute) { ou = la; throw faute; } return;
      }
    };
    const PRET = SUR === 'iphone' ? 150 : 15;      // la patience, en secondes : l’iPhone simulé met des minutes à tout charger, et photographiait un ciel vide
    console.log('    toiles ' + await debut()); console.log('    ' + sec() + ', ' + await W.ev(() => { const g = document.querySelector('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); }));

    console.log('— La mer, vue de haut'); await partie(async () => {
      await M('monde', 'normale', false, {}); await M('place', 3000, 205, -34); await M('pret', PRET); mem('mer');
      for (const [y, pas] of [[3000, 12], [6000, 20], [10000, 30]]) {
        await M('place', y, 205, -34); await M('vit', 4, .2); const q = await M('motif', pas); await garde('mer-' + y); check('à ' + y + ' m, aucun carreau de vagues ne se répète', q.contraste > 4 && (y === 3000 ? q.c127 < .045 : q.e641 < .17), q);
      }
    });

    if (SUR === 'mac') { console.log('— La mer au ras des côtes : la même image, redessinée, est la même'); await partie(async () => {
      const vue = async (i, garder) => {
        const [, lieu, y, cap, tangage, seule] = COTES[i]; await M('monde', 'normale', false, {}, lieu, seule); await M('place', y, cap, tangage); await M('pret'); await M('vit', 4, .2); const q = await M('constante', 9); if (garder) await garde('cotes-' + y);
        await M('taille', 1912, 880); await M('duree', 1); q.ms = []; for (let k = 0; k < 3; k++) q.ms.push(await M('duree', IMAGES)); await M('taille', 956, 440); return q;
      };
      const ici = []; for (let i = 0; i < COTES.length; i++) { ici.push(await vue(i, true)); check(COTES[i][0] + ', aucun point ne clignote', ici[i].points === 0, ici[i]); }
      /* un témoin, à lire à côté : la version en ligne, sur la même puce */
      const lit = async (a, o) => Promise.all(['monde', 'europe-sol'].map(async n => { const q = await fetch(a + 'js/sim/' + n + '.js', o); if (!q.ok) throw new Error(n + ' : ' + q.status); return q.text(); }));
      if (!process.env.GG_URL) try { await M('version', await lit(EN_LIGNE, { cache: 'no-store' })); for (let i = 0; i < COTES.length; i++) console.log('    la version en ligne, ' + COTES[i][0] + ' : ' + JSON.stringify(await vue(i))); } catch (e) { console.log('    la version en ligne ne se laisse pas lire : ' + e.message.slice(0, 200)); } finally { await M('version', ['monde', 'europe-sol'].map(n => fs.readFileSync(path.join(__dirname, '../../js/sim/' + n + '.js'), 'utf8'))); }
    }); }

    for (const qualite of SUR === 'mac' ? ['normale', 'eco'] : ['normale']) {
      console.log('— Les nuages jusqu’à l’horizon (' + qualite + ')'); await partie(async () => { await M('monde', qualite, true, { nuages: .5, visibilite: 60000 }); await M('place', 10500, 205, -9); await M('pret', PRET); await M('vit', 50, .1);
      const e = await M('etat'); await garde('nuages-' + qualite); mem('nuages');
      if (!e) console.log('    pas de nuages du lointain dans cette version'); else {
        check('ceux du lointain sont là', e.vu, e); const q = await M('pareils', [.6, .72, .84]);
        check('chacun est celui que l’on bâtit de près : même place, même taille', q.pres > (qualite === 'eco' ? 14 : 30) && q.loin > (qualite === 'eco' ? 3 : 15) && !q.seuls && !q.orphelins && q.ecart < 2 && q.taille < .002, q);
        const j = await M('jusquou'), loin = qualite === 'eco' ? 60 : 100; check('il y en a jusqu’à ' + loin + ' km', j.max > loin - 6 && j.max <= loin + 1, j);
        await M('garde'); await M('place', 10500, 205, -9, 12); await M('vit', 1, .05); const d = await M('depuis'); check('aucun ne paraît ni ne disparaît d’un coup', d.communs > 300 && d.saut < .08 && d.bouge < 3, d);
      }
      await M('taille', 1912, 880); await M('duree', 1); const t = []; for (let i = 0; i < 3; i++) t.push([await M('duree', IMAGES), await M('duree', IMAGES, true)]); await M('taille', 956, 440);
      console.log('    une image de 1912 × 880, en ms (avec, sans ceux du lointain) : ' + t.map(q => q.join(' et ')).join(' ; ')); });
    }
    const fautes = (await W.ev(() => (window.__erreurs || []).slice())).filter(x => !/service ?worker|sw\.js|build\/three/i.test(x)); check('aucune erreur dans la page', !fautes.length, fautes.slice(0, 6));
    P.incidents(t0, C).forEach(i => { echecs++; console.log('  TOMBÉ : ' + JSON.stringify([i.processus, i.exception, i.fin, (i.pile || []).slice(0, 8)]).slice(0, 1500)); });
  } finally { await W.fermer(); }
  console.log(echecs ? echecs + ' échec(s)' : 'Vue de croisière dans Safari : tout est bon (' + sec() + ').'); process.exit(echecs ? 1 : 0);
})().catch(e => { console.log('ÉCHEC, ' + ou + ' : ' + e.stack); P.incidents(t0, C).forEach(i => console.log('  TOMBÉ : ' + JSON.stringify([i.processus, i.exception, i.fin, (i.pile || []).slice(0, 8)]).slice(0, 1500))); process.exit(1); });
