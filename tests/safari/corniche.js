/*
 * « Corniche » dans le vrai Safari : node tests/safari/corniche.js mac|iphone
 *   GG_JEUX  : missions menées par le conducteur automatique des tests (défaut : sprint cles cousin) ; GG_TOURS : combien de fois la suite (défaut : 2)
 *   GG_ROUTE : secondes de route par partie (défaut : 70) ; GG_SANS=sons.bin : sans les moteurs enregistrés, pour comparer (corniche_calcule.js)
 * À chaque partie : la page tient-elle, entend-on le moteur, combien de mémoire (page et puce graphique, comme l’iPhone les compte), quelles erreurs.
 * Une page tombée se reconnaît à son signe effacé (window.__vie) ou à la session perdue ; le rapport d’incident de macOS va dans les captures.
 */
'use strict';
const P = require('./pilote.js'), path = require('path'), C = process.env.GG_CAPTURES || path.join(__dirname, 'captures');
const SUR = process.argv[2] || 'mac', JEUX = (process.env.GG_JEUX || 'sprint cles cousin').split(/[ ,]+/), TOURS = +process.env.GG_TOURS || 2, ROUTE = +process.env.GG_ROUTE || 70;
const MISSIONS = 'cles marche creneau oeufs boulanger taxi glaces noces album cap goutte cinema guide sprint dixsept gomme cones cousin orage freins lune reserve rochers bateau regularite tour'.split(' ');
const CHAPITRES = ['', 'volant', 'services', 'carte', 'sensations', 'sangfroid', 'voyage'], t0 = Date.now(), sec = () => ((Date.now() - t0) / 1000).toFixed(0) + ' s';
let W, U, tombees = 0, parties = 0; const erreurs = new Set(), plafond = { page: 0, puce: 0 };

const mem = quoi => { const m = P.memoire(); plafond.page = Math.max(plafond.page, m.page); plafond.puce = Math.max(plafond.puce, m.puce); console.log('    ' + sec() + ', ' + quoi + ' : page ' + m.page + ' Mo, puce ' + m.puce + ' Mo'); return m; };
async function accueil() {
  await W.va(U);
  await W.ev((l) => {
    const m = {}; l.forEach(x => { m[x] = { e: [1, 1, 1], s: 100, t: 100, n: 1 }; });
    localStorage.setItem('gg-voiture', JSON.stringify({ m, reglages: { qualite: 'normale', commande: 'doigt', essaiFait: true } })); localStorage.setItem('essai-oreille', '1'); return 1;
  }, MISSIONS);
  await W.va(U); await W.attends(() => !!document.querySelector('.game-tile[data-g="voiture"]')); await P.attends(1200);
  await W.ev(() => { window.__vie = 'debout'; const x = [...document.querySelectorAll('.game-tile[data-g="voiture"]')].find(e => e.getBoundingClientRect().width > 0); x.id = 'tuile-essai'; x.scrollIntoView({ block: 'center' }); return 1; });
  await P.attends(400); await W.clique('#tuile-essai'); await W.attends(() => !!document.querySelector('.co-mission, [data-a="onglet"]'));
}
async function choisis(id) {
  for (let i = 0; i < 4 && !await W.ev(() => !!document.querySelector('.co-mission')); i++) { await W.ev(() => { const b = document.querySelector('[data-a="retour"], [data-a="onglet"][data-v="missions"], [data-a="accueil"]'); if (b) b.click(); return 1; }); await P.attends(500); }
  for (const c of CHAPITRES) {
    if (c) { await W.ev(c => { const b = document.querySelector('[data-a="chapitre"][data-v="' + c + '"]'); if (b) b.click(); return 1; }, c); await P.attends(250); }
    if (await W.ev(id => !!document.querySelector('.co-mission[data-v="' + id + '"]'), id)) break;
  }
  await W.clique('.co-mission[data-v="' + id + '"]'); await W.attends(() => !!document.querySelector('[data-a="demarrer"]')); await P.attends(400);
}
/* le bouton que l’on voit, touché pour de vrai : c’est ce geste qui permet le son */
async function touche(a) {
  await W.ev(a => { document.querySelectorAll('#touche-essai').forEach(x => x.removeAttribute('id')); const l = [...document.querySelectorAll('[data-a="' + a + '"]')].filter(x => x.getBoundingClientRect().width > 0), x = l[l.length - 1]; x.id = 'touche-essai'; x.scrollIntoView({ block: 'center' }); return 1; }, a);
  await P.attends(250); await W.clique('#touche-essai');
}
async function demarre() {
  await touche('demarrer');
  await W.attends(() => !!(document.querySelector('[data-a="telecharger"]') || document.getElementById('sim-plein') || document.querySelector('.co-erreur')), 60000);
  if (await W.ev(() => !!document.querySelector('[data-a="telecharger"]'))) { await touche('telecharger'); await W.attends(() => !!document.querySelector('[data-a="demarrer"]'), 240000); await touche('demarrer'); }
  await W.attends(() => { const e = GG.sim.test && GG.sim.test.etat && GG.sim.test.etat(); return !!(e && e.mission); }, 180000);
  await W.attends(() => { const e = GG.sim.test.etat(); return !!e && e.phase === 'route'; }, 60000);
}
const conducteur = async () => W.evp(async () => {
  if (!window.PiloteVoiture) await new Promise((ok, non) => { const s = document.createElement('script'); s.src = 'tests/outils/pilote-voiture.js'; s.onload = ok; s.onerror = non; document.head.appendChild(s); });
  if (!window.CONDUIS) {
    const source = await (await fetch('tests/outils/conducteur-missions.js')).text(), m = { exports: {} };
    const req = n => n === 'path' ? { join: function () { return [].join.call(arguments, '/'); } } : /conduite/.test(n) ? GG.sim.conduite : /missions/.test(n) ? GG.sim.missionsVoiture : window.PiloteVoiture;
    new Function('module', 'require', '__dirname', 'exports', source)(m, req, 'x', m.exports); window.CONDUIS = m.exports.conduis;
  }
  let Q = null, f = null;
  GG.sim.test.commander((dt, q) => { if (q !== Q) { Q = q; f = window.CONDUIS({ partie: q, mission: q.mission, route: q.route, profil: 'moyen', niveau: q.niveau, inclinaison: GG.sim.inclinaison, graine: 3 }); } return f(dt); });
  return 1;
});
const releve = () => W.ev(() => { const e = GG.sim.test.etat(), j = GG.sim.test.jeu(); return e && j ? { vie: window.__vie, phase: e.phase, km: e.km, tours: Math.round(e.regime), v: Math.round(e.vitesse * 3.6), secteurs: e.secteurs, appels: e.appels, qualite: e.qualite, son: j.son ? j.son.stats() : null, vrais: j.son && j.son.vrais ? j.son.vrais() : '', refus: GG.sim.sons.vrais ? GG.sim.sons.vrais.refus : '-', niveau: window.ENTEND ? ENTEND() : -1, images: window.__images } : { vie: window.__vie }; });

(async () => {
  U = await P.serveur(process.env.GG_SANS); const ouvre = async () => { W = await P.ouvrir({ sur: SUR, appareil: process.env.GG_APPAREIL }); if (SUR === 'mac') await W.taille(860, 480); await accueil(); if (SUR !== 'mac') console.log('    couché : ' + await P.couche(W)); };
  await ouvre(); console.log('Safari ' + W.capacites.browserVersion + (W.telephone ? ', ' + W.telephone.nom + ', iOS ' + W.telephone.ios : ', macOS ' + W.capacites['safari:platformVersion']) + ', page ' + JSON.stringify(await W.ev(() => [innerWidth, innerHeight, devicePixelRatio]))); mem('menu');
  for (let tour = 1; tour <= TOURS; tour++) for (const id of JEUX) {
    let etape = 'la fiche'; parties++;
    try {
      await choisis(id); etape = 'l’ouverture'; const a = Date.now(); await demarre(); const ouverture = Date.now() - a; etape = 'la route'; await conducteur();
      const b = Date.now(); let r = await releve(), i0 = r.images, forts = 0, n = 0, haut = 0, dernier = 0;
      while (Date.now() - b < ROUTE * 1000) {
        await P.attends(2500); r = await releve(); if (r.vie !== 'debout') throw new Error('la page a été rechargée'); if (!r.phase || r.phase === 'fin') break;
        n++; if (r.niveau > 0.002) forts++; haut = Math.max(haut, r.niveau); if (Date.now() - dernier > 20000) { dernier = Date.now(); mem(id + ', ' + r.v + ' km/h, ' + r.tours + ' tr/min'); }
        if (n === 6) await W.image(path.join(C, 'route-' + id + '-' + tour + '.png'));
      }
      console.log('  OK  ' + tour + ' ' + id + ' : ouverte en ' + (ouverture / 1000).toFixed(1) + ' s, ' + (r.km || 0).toFixed(2) + ' km, ' + ((r.images - i0) / (Date.now() - b) * 1000).toFixed(0) + ' images/s, son ' + (r.son ? r.son.contexte : '?') + ', enregistré « ' + r.vrais + ' » (refus ' + JSON.stringify(r.refus) + '), entendu ' + forts + ' fois sur ' + n + ', au plus fort ' + haut.toFixed(3) + ', ' + r.qualite);
      if (!forts) erreurs.add('aucun son dans ' + id); etape = 'la sortie';
      (await W.ev(() => window.__erreurs.splice(0))).forEach(e => erreurs.add(e));
      if (await W.ev(() => !!document.querySelector('.sim-cmd [data-id="pause"]'))) { await W.clique('.sim-cmd [data-id="pause"]'); await W.attends(() => !!document.querySelector('[data-a="quitter"]'), 20000); await P.attends(700); await touche('quitter'); }
      await W.attends(() => !document.getElementById('sim-plein'), 30000); await P.attends(4000); mem('sortie de ' + id);
    } catch (e) {
      const vie = await W.ev(() => window.__vie).catch(x => 'session perdue (' + x.message.slice(0, 80) + ')'), tombe = vie !== 'debout'; if (tombe) tombees++;
      console.log('  FAIL ' + tour + ' ' + id + ' : ' + (tombe ? 'LA PAGE EST TOMBÉE' : 'arrêt') + ' pendant ' + etape + ', ' + sec() + ' : ' + e.message.slice(0, 300) + ' [' + vie + ']'); if (!tombe) erreurs.add(e.message.slice(0, 200));
      await W.image(path.join(C, 'arret-' + id + '-' + tour + '.png')).catch(() => {}); await W.fermer(); await P.attends(4000); await ouvre();
    }
  }
  await W.fermer(); await P.attends(3000); const inc = P.incidents(t0, path.join(C, 'incidents')).filter(x => /WebKit|Safari/.test(x.processus || x.fichier)); inc.forEach(x => console.log('incident ' + JSON.stringify(x, null, 1)));
  erreurs.forEach(e => console.log('  erreur : ' + e.slice(0, 400)));
  console.log('\n' + parties + ' parties, ' + tombees + ' page(s) tombée(s), ' + erreurs.size + ' erreur(s), ' + inc.length + ' rapport(s) d’incident ; au plus haut : page ' + plafond.page + ' Mo, puce ' + plafond.puce + ' Mo'); process.exit(tombees || erreurs.size ? 1 : 0);
})().catch(e => { console.log('ÉCHEC', e.stack); process.exit(1); });
