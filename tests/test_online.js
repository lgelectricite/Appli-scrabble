/*
 * Le jeu en ligne vu du téléphone (js/online.js), avec le vrai relais sous Node, sans navigateur.
 *   un hôte dont le réseau est mort sans un mot, puis qui rouvre l’appli, retrouve ses invités tout de suite, même ceux qui jouent à cet instant ;
 *   deux pages du même téléphone à la même place ne se la prennent pas sans fin ;
 *   une seule reprise, ou un réseau haché, ne chassent personne ;
 *   deux onglets que l’on regarde tour à tour : celui que l’on regarde a la place ;
 *   l’hôte a repris la partie dans une autre page : l’ancienne, qui a vieilli, ne revient pas ;
 *   l’hôte revient trop tard : l’invité a lu « L’hôte a quitté la partie. », l’avis et « Reconnecter » restent ;
 *   une partie qui n’existe plus : on attend l’hôte, puis on dit qu’il n’y a plus rien sur ce code, sans accuser Internet.
 *
 *   node tests/test_online.js
 *   GG_ONLINE=/chemin/online.js …    essayer une autre version du module
 */
const path = require('path');
const WS = require('ws');
const { demarrer } = require('./relais-local.js');
let ko = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { ko++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const pause = ms => new Promise(r => setTimeout(r, ms));
async function jusqua(c, ms) { for (let t = Date.now(); Date.now() - t < ms;) { if (c()) return true; await pause(20); } return !!c(); }

(async () => {
  let relais = await demarrer(0, { grace: 20000 });
  /* jamais le vrai relais : seulement celui de cet essai */
  let ouvertes = 0;
  const muets = new Set();
  globalThis.WebSocket = class extends WS {
    constructor(u) {
      if (!u.startsWith(relais.url + '/')) throw new Error('un essai ne parle qu’à son relais : ' + u);
      super(u); ouvertes++; this.on('error', () => {});
    }
  };
  globalThis.localStorage = { getItem: k => (k === 'gg-relais' ? relais.url : null), setItem() {}, removeItem() {} };
  /* une page de l’appli : le module, chargé pour elle seule, et le moment où on la regarde */
  function page() {
    const chemin = require.resolve(process.env.GG_ONLINE ? path.resolve(process.env.GG_ONLINE) : '../js/online.js'), regards = [];
    delete require.cache[chemin]; globalThis.GG = {}; globalThis.addEventListener = () => {};
    globalThis.document = { visibilityState: 'visible', addEventListener: (n, f) => { if (n === 'visibilitychange') regards.push(f); } };
    return { O: require(chemin), regarder: () => regards.forEach(f => f()) };
  }
  const O = page().O;

  /* un téléphone : ce qu’il reçoit, ce qu’on lui a dit, et « bonjour » à chaque connexion, comme js/app.js */
  function invite(nom, code, cle, autre) {
    const t = { nom, recus: [], bonjours: 0, fin: '', etats: [] };
    t.lien = (autre || O).rejoindre({
      code, cle,
      onPair: p => { t.pair = p; p.onOpen = () => { t.bonjours++; p.send({ t: 'hello', nom }); }; p.onMessage = m => t.recus.push(m); },
      onErreur: (txt, definitif) => { if (definitif) t.fin = txt; }, onEtat: x => t.etats.push(x)
    });
    return t;
  }
  function hote(code, cle, ailleurs) {
    const t = { noms: [], pairs: [], recus: [], fin: '' };
    t.lien = O.heberger({
      code, cle, ailleurs, onPret: c => { t.code = c; },
      onPair: p => { t.pairs.push(p); p.onMessage = m => { t.recus.push(m); if (m.t === 'hello') t.noms.push(m.nom); }; },
      onErreur: (txt, definitif) => { if (definitif) t.fin = txt; }, onEtat() {}
    });
    return t;
  }
  /* la page est partie et le réseau est mort : plus rien ne sort, plus rien n’entre, et le relais n’en sait rien */
  function meurt(t) {
    const l = t.lien, ws = l.ws;
    l.ferme = true; l._arreter(); muets.add(ws);
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; ws.on('error', () => {});
    ws._socket.pause();
  }

  console.log('--- L’hôte rouvre l’appli, son ancienne connexion morte sans un mot ---');
  let H = hote();
  await jusqua(() => H.code, 5000);
  const code = H.code, cle = H.lien.cle, A = invite('Manon', code), B = invite('Paul', code);
  check('deux invités entrent, un seul bonjour chacun', await jusqua(() => H.noms.length === 2, 5000) && A.bonjours === 1 && B.bonjours === 1, [H.noms, A.bonjours, B.bonjours]);
  await pause(300);
  meurt(H);
  await pause(2300);
  check('personne n’a été prévenu : pour le relais, l’hôte est toujours là', !A.lien.hoteAbsent && !B.lien.hoteAbsent, [A.etats, B.etats]);
  const t0 = Date.now(); H = hote(code, cle);
  await jusqua(() => H.lien.estOuvert(), 3000); await pause(250); A.pair.send({ t: 'coup', n: 1 });      // Manon joue avant qu’on lui ait demandé qui elle est
  check('l’hôte retrouve ses deux invités tout de suite', await jusqua(() => H.noms.includes('Manon') && H.noms.includes('Paul'), 5000), { noms: H.noms, ms: Date.now() - t0 });
  await pause(500);
  check('… une seule fois chacun', H.noms.length === 2 && A.bonjours === 2 && B.bonjours === 2, [H.noms, A.bonjours, B.bonjours]);
  check('… sans qu’aucun jeu ne voie passer la question', !A.recus.concat(B.recus).some(m => m.t === 'qui'), A.recus);
  A.pair.send({ t: 'coup', n: 4 });
  check('… et le coup joué ensuite arrive', await jusqua(() => H.recus.some(m => m.t === 'coup' && m.n === 4), 3000));

  console.log('--- Coupure ordinaire de l’hôte : pas de double bonjour ---');
  const avant = A.bonjours;
  H.lien.ws.terminate();
  await jusqua(() => A.lien.hoteAbsent, 3000);
  check('l’invité sait que l’hôte s’est absenté, puis qu’il est revenu', await jusqua(() => A.etats.length && !A.lien.hoteAbsent && H.lien.estOuvert(), 6000), A.etats);
  await pause(1700);
  check('il a redit bonjour une fois, pas deux', A.bonjours - avant === 1, A.bonjours - avant);

  console.log('--- Deux pages du même téléphone, à la même place ---');
  const n0 = ouvertes, A2 = invite('Manon', code, A.lien.cle);
  check('la première finit par laisser la place, et le dit', await jusqua(() => A.fin || A2.fin, 9000), { fin: [A.fin, A2.fin], connexions: ouvertes - n0 });
  const reste = A.fin ? A2 : A, partie = A.fin ? A : A2;
  check('… en clair', /autre écran/.test(partie.fin), partie.fin);
  await jusqua(() => reste.lien.estOuvert(), 3000);
  const n1 = ouvertes; await pause(4000);
  check('ensuite, plus une seule reconnexion (' + (n1 - n0) + ' en tout)', ouvertes === n1 && n1 - n0 <= 8, [n1 - n0, ouvertes - n1]);
  const m0 = H.recus.length; reste.pair.send({ t: 'coup', n: 9 });
  check('celle qui reste joue', await jusqua(() => H.recus.slice(m0).some(m => m.t === 'coup' && m.n === 9), 3000) && !reste.fin, reste.fin);

  console.log('--- Une reprise isolée ne chasse personne ---');
  const bis = new WebSocket(B.lien._url()); bis.on('error', () => {});      // sa propre première connexion, arrivée en retard
  await jusqua(() => bis.readyState === 1, 3000); await pause(1500);
  check('Paul reprend sa place', B.lien.estOuvert() && !B.fin && bis.readyState === 3, [B.lien.estOuvert(), B.fin, bis.readyState]);

  console.log('--- Un réseau haché : des demandes abandonnées arrivent après la bonne ---');
  let reprises = 0;
  for (let k = 0; k < 4; k++) {
    B.lien._ouvrir(); B.lien._ouvrir();                                    // réveil et réseau retrouvé, coup sur coup : la première demande est abandonnée…
    await jusqua(() => B.lien.estOuvert(), 3000);
    const tard = new WebSocket(B.lien._url());                             // … et arrive quand même, plus tard : elle prend la place, un instant
    if (await jusqua(() => tard.readyState === 3 && B.lien.estOuvert(), 4000)) reprises++;
    if (B.fin) break;
  }
  check('Paul garde sa place : on ne lui parle pas d’un autre écran', reprises === 4 && B.lien.estOuvert() && !B.fin, [reprises, B.lien.estOuvert(), B.fin]);

  console.log('--- Deux onglets que l’on regarde tour à tour ---');
  /* comme sur un téléphone : celui que l’on ne regarde pas est figé, il n’apprend qu’à son réveil qu’on lui a pris la place, juste avant ou juste après avoir su qu’on le regarde */
  const onglets = [page(), page()].map(q => ({ page: q, t: null })), cleZoe = 'zoe-zoe-zoe-zoe'; let vus = 0;
  for (let k = 0; k < 8; k++) {
    const o = onglets[k % 2], avant = onglets[1 - k % 2];
    if (avant.t && avant.t.lien.ws) avant.t.lien.ws._socket.pause();
    if (!o.t) o.t = invite('Zoé', code, cleZoe, o.page.O);
    else { o.t.lien.ws._socket.resume(); if (k % 4 > 1) await pause(60); o.page.regarder(); await pause(120); }
    if (!await jusqua(() => o.t.fin || o.t.lien.estOuvert(), 4000) || o.t.fin) break;
    const m = H.recus.length; o.t.pair.send({ t: 'coup', n: 100 + k }); if (await jusqua(() => H.recus.slice(m).some(x => x.t === 'coup' && x.n === 100 + k), 3000)) vus++;
  }
  check('celui que l’on regarde a la place, à chaque fois', vus === 8, [vus, onglets.map(o => o.t && o.t.fin)]);

  console.log('--- L’hôte a repris la partie dans une autre page ---');
  let autrePage = false; const H3 = hote(undefined, undefined, () => autrePage);
  await jusqua(() => H3.code, 5000); H3.lien.ws.terminate(); await pause(100);
  check('coupé, et la partie est toujours à lui : il la rejoint', await jusqua(() => H3.lien.estOuvert(), 5000) && !H3.fin, H3.fin);
  autrePage = true; const n3 = ouvertes; H3.lien.ws.terminate();
  check('coupé, et une autre page l’a reprise : celle-ci a vieilli, elle ne revient pas, et le dit', await jusqua(() => H3.fin, 6000) && /autre écran/.test(H3.fin) && H3.lien.cede === true && ouvertes === n3, [H3.fin, H3.lien.cede, ouvertes - n3]);

  console.log('--- L’hôte quitte à peine revenu ---');
  const avantFin = H.lien.appel; H.lien.ws.terminate();
  const revenu = await jusqua(() => H.lien.appel !== avantFin, 6000);
  H.lien.close();
  check('sa question ne partira pas : aucune minuterie ne reste derrière lui', revenu && !!H.lien.appel && H.lien.appel._destroyed === true, [revenu, !!H.lien.appel]);

  console.log('--- L’hôte revient trop tard ---');
  {
    const long = relais; relais = await demarrer(0, { grace: 300 });
    let h = hote(); await jusqua(() => h.code, 5000); const c = h.code, k = h.lien.cle, Z = invite('Zoé', c);
    await jusqua(() => h.noms.length === 1, 3000); h.lien.ferme = true; h.lien._arreter(); h.lien.ws.terminate();
    check('il n’est pas revenu à temps : l’invitée le lit', await jusqua(() => Z.fin, 4000) && /a quitté/.test(Z.fin), Z.fin);
    const n = Z.etats.length, b = Z.bonjours; h = hote(c, k); await jusqua(() => h.lien.estOuvert(), 3000); await pause(1800);
    check('… il revient quand même : l’avis reste, elle a « Reconnecter » pour retrouver sa place', Z.etats.length === n && Z.bonjours === b && !Z.lien.ws, [Z.etats.slice(n), Z.bonjours - b, !!Z.lien.ws]);
    const Z2 = invite('Zoé', c, Z.lien.cle); check('… et le toucher la lui rend', await jusqua(() => h.noms.includes('Zoé'), 4000), h.noms);
    for (const t of [Z, Z2, h]) t.lien.close(); await relais.arreter(); relais = long;
  }

  console.log('--- Une partie qui n’existe plus ---');
  {
    const long = relais, port = +/:(\d+)$/.exec((relais = await demarrer(0, { grace: 300 })).url)[1], rejoint = o => {
      const t = { etats: [], fin: '', pourquoi: '' };
      t.lien = O.rejoindre(Object.assign({ onPair: p => { p.onOpen = () => p.send({ t: 'hello', nom: 'Zoé' }); }, onEtat: x => t.etats.push(x), onErreur: (txt, definitif, pourquoi) => { if (definitif) { t.fin = txt; t.pourquoi = pourquoi; } } }, o));
      return t;
    };
    /* la place gardée d’une partie finie depuis : le relais répond, lui. Quatre minutes d’attente, puis « Vérifiez la connexion Internet » : c’était faux */
    const D = rejoint({ code: 'PLUME7', reprise: true }), attend = /^L’hôte n’est pas là… on l’attend\.$/;
    check('une place gardée, la partie finie depuis : on attend l’hôte, sans accuser Internet', await jusqua(() => D.etats.some(x => attend.test(x)), 4000) && !D.etats.includes('Reconnexion…'), D.etats);
    D.lien.debutPanne -= 250000;
    check('… et au bout de l’attente, on dit ce qu’il en est', await jusqua(() => D.fin, 8000) && /^Aucune partie sur ce code/.test(D.fin) && D.pourquoi === 'inconnu', [D.fin, D.pourquoi]);
    /* en pleine partie, le relais a tout oublié et l’hôte n’est jamais revenu */
    const h = hote(); await jusqua(() => h.code, 5000); const E = rejoint({ code: h.code }); await jusqua(() => h.noms.length === 1, 4000);
    h.lien.ferme = true; h.lien._arreter(); await relais.arreter(); relais = await demarrer(port, { grace: 300 });
    const vu = await jusqua(() => E.etats.some(x => attend.test(x)), 12000); E.lien.debutPanne -= 250000;
    check('en pleine partie, l’hôte ne revient pas : « L’hôte a quitté la partie. »', vu && await jusqua(() => E.fin, 8000) && E.fin === 'L’hôte a quitté la partie.', [E.etats, E.fin]);
    for (const t of [D, E, h]) t.lien.close(); await relais.arreter(); relais = long;
  }

  for (const ws of muets) ws.terminate();
  for (const t of [H, H3, A, A2, B].concat(onglets.map(o => o.t))) if (t) t.lien.close();
  await relais.arreter();
  console.log(ko ? '\n' + ko + ' ÉCHEC(S)' : '\nJeu en ligne, côté téléphone : tout est bon.');
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
