/*
 * Ciel d’Azur : urgences, notes et carrière (js/sim/avion-urgences.js). Pur calcul, sans navigateur :
 *   les dix-huit missions neuves (forme, textes, lieux, pannes, gestes), le tirage « Atterrissage d’urgence » (5 000 graines), l’urgence du
 *   jour, la note de l’instructeur, les grades et le carnet.
 *
 *   node tests/test_avion_urgences.js
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), D = path.join(ROOT, 'data', 'cote-azur'), FICHIER = path.join(ROOT, 'js', 'sim', 'avion-urgences.js');
const O = require(ROOT + '/js/sim/outils.js'), V = require(ROOT + '/js/sim/avion-vol.js'), W = require(ROOT + '/js/sim/monde.js');
const S = require(ROOT + '/js/sim/avion-systemes.js'), J = require(ROOT + '/js/sim/avion-jeu.js');
const UR = require(FICHIER);

let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n + (e !== undefined && e !== '' && !Array.isArray(e) ? '  [' + e + ']' : '')); else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + (Array.isArray(e) ? e.slice(0, 6).join(' | ') + (e.length > 6 ? ' … (' + e.length + ')' : '') : e) : '')); } }
const T0 = Date.now(), AVIONS = Object.keys(UR.PERF), RAD = Math.PI / 180;
const fige = JSON.stringify([UR.MISSIONS, UR.PANNES, UR.METEOS, UR.POSITIONS, UR.GRADES]);

/* ============ décor réel ============ */
const donnees = { monde: JSON.parse(fs.readFileSync(path.join(D, 'monde.json'), 'utf8')) };
['relief', 'rivage', 'vegetation', 'batiments', 'routes', 'loin'].forEach(n => { const b = fs.readFileSync(path.join(D, n + '.bin')); donnees[n] = O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); });
const ph = W.physique(donnees), pistes = donnees.monde.pistes;
const sommet = (x, z) => { let m = 0; for (const [a, b] of [[0, 0], [200, 0], [-200, 0], [0, 200], [0, -200]]) m = Math.max(m, ph.hauteur(x + a, z + b)); return m; };

/* ============ typographie ============ */
const bruts = t => t.replace(/<[^>]*>/g, '');
const moche = t => /'/.test(t) || /[^\u00a0\u202f\s\d]? [;:!?»]/.test(bruts(t)) || /« /.test(t) || /\{\w+\}/.test(t) || /undefined|NaN|\[object/.test(t) || /  /.test(t) || /(^|\s)(de|à) le (Mistral|Pélican|Zénith)/.test(t);
const ramasse = (o, l) => { if (typeof o === 'string') l.push(o); else if (o && typeof o === 'object') Object.keys(o).forEach(k => { if (!/^(id|cle|type|sens|piste|pistes|avion|chapitre|voix|combi|sensation)$/.test(k)) ramasse(o[k], l); }); return l; };
/* nom d’avion ou de marque réels : rien de tout cela dans les textes du jeu */
const MARQUES = /airbus|boeing|cessna|piper|embraer|bombardier|dassault|canadair|antonov|tupolev|lockheed|air france|easyjet|ryanair|lufthansa|concorde/i;

/* ============ forme d’une mission ============ */
const ETAPES = ['decoller', 'altitude', 'vitesse', 'anneaux', 'pylones', 'cap', 'larguer', 'ecoper', 'feux', 'radeaux', 'figure', 'panne', 'atterrir', 'arreter'];
const NEUVES = ['attendre', 'procedure', 'tenir', 'descendre', 'dos', 'amerrir', 'automate', 'ellipse'];
const TESTS = ['fini', 'temps', 'touche', 'axe', 'zone', 'score', 'precision', 'sans-choc', 'anneaux', 'altmax', 'altmin', 'pylones', 'largages'];
const TESTS_NEUFS = ['reaction', 'descente', 'plancher', 'gmax', 'ecartSol', 'ecartAlt', 'axeArret', 'reste', 'zoneEau', 'erreurs', 'note'];
const CHAPS = UR.CHAPITRES.map(c => c.id).concat('tirage');
const cles = {}; AVIONS.forEach(id => { cles[id] = {}; S.cles(id).forEach(c => { cles[id][c.cle] = c; }); });
const GESTES_PILOTE = ['gaz', 'train', 'volets', 'aerofreins', 'freins', 'inverseurs', 'pilote'];
const sensConnus = {}; pistes.forEach(p => p.noms.forEach(n => { sensConnus[p.id + '/' + n] = p; }));

/* rien que de l’eau sur tout le rond, à 60 m au moins du rivage */
const auLarge = (z, r) => { for (let a = 0; a < 360; a += 30) for (const k of [0, 0.5, 1]) if (ph.distRivage(z.x + Math.sin(a * RAD) * r * k, z.z - Math.cos(a * RAD) * r * k) > -60) return false; return true; };
function defauts(m) {
  const l = [], dit = (c, t) => { if (!c) l.push(m.id + ' : ' + t); };
  dit(typeof m.id === 'string' && /^[a-z0-9-]+$/.test(m.id), 'identifiant');
  dit(m.nom && m.nom.length <= 40, 'nom'); dit(CHAPS.indexOf(m.chapitre) >= 0, 'chapitre ' + m.chapitre);
  dit(AVIONS.indexOf(m.avion) >= 0, 'avion'); dit(m.niveau >= 1 && m.niveau <= 5, 'niveau'); dit(m.heure >= 0 && m.heure < 24, 'heure'); dit(m.duree >= 2 && m.duree <= 8, 'durée ' + m.duree);
  const t = m.meteo;
  dit(t && t.nom && t.nuages >= 0 && t.nuages <= 1 && t.base > 0 && t.visibilite >= 400 && t.pluie >= 0 && t.pluie <= 1 && t.houle >= 0 && t.houle <= 1 && t.vent.de >= 0 && t.vent.de < 360 && t.vent.force >= 0 && t.vent.force < 20 && t.vent.rafales >= 0, 'météo');
  dit(m.brief.length >= 80 && m.brief.length <= 260, 'briefing de ' + m.brief.length + ' caractères');
  dit(m.lieu && m.carte && Math.abs(m.carte.x) < 40000 && Math.abs(m.carte.z) < 40000, 'lieu ou carte');
  const d = m.depart; dit(d && (d.piste ? !!sensConnus[d.piste + '/' + d.sens] : [d.x, d.z, d.y, d.cap, d.vitesse].every(v => v - v === 0)), 'départ');
  if (d && !d.piste) {
    dit(d.vitesse > 1.1 * UR.PERF[m.avion].vref || d.vitesse === 0, 'vitesse de départ ' + d.vitesse);
    dit(d.y - ph.hauteur(d.x, d.z) > 60, 'départ trop près du sol'); dit(!d.carburant || d.carburant > 0, 'carburant');
  }
  dit(m.etapes.length >= 1, 'aucune étape');
  m.etapes.forEach((e, i) => {
    const q = 'étape ' + (i + 1) + ' (' + e.type + ')';
    dit(ETAPES.indexOf(e.type) >= 0 || NEUVES.indexOf(e.type) >= 0, q + ' inconnue'); dit(e.txt && e.txt.length <= 60, q + ' : texte de ' + (e.txt || '').length); dit(!e.reel || e.reel.length <= 60 && e.reel !== e.txt, q + ' : texte « réaliste »');
    dit(!e.voix || UR.VOIX[e.voix] || e.voix === 'lampe', q + ' : voix ' + e.voix); dit(!e.radio || e.radio.length <= 170, q + ' : radio de ' + (e.radio || '').length);
    if (e.type === 'atterrir' || e.type === 'automate') {
      const ss = [].concat(e.sens || []), pp = e.pistes || [e.piste];
      dit(pp.length && pp.every(p => pistes.some(x => x.id === p)), q + ' : piste ' + pp);
      dit(ss.every(s => pp.some(p => sensConnus[p + '/' + s])), q + ' : sens ' + ss);
    }
    if (e.type === 'procedure') {
      dit(e.gestes && e.gestes.length && e.gestes.length <= 8, q + ' : gestes');
      (e.gestes || []).forEach(g => { dit(g.txt && g.txt.length <= 48, q + ' : geste ' + g.txt); dit(cles[m.avion][g.cle] || GESTES_PILOTE.indexOf(g.cle) >= 0, q + ' : commande ' + g.cle + ' absente de cet avion'); });
    }
    if (e.type === 'amerrir') dit(auLarge(e.zone, e.zone.r), q + ' : plan d’eau');
  });
  (m.pannes || []).forEach(p => {
    const c = S.CATALOGUE[p.id]; dit(c || UR.MAISON[p.id], 'panne ' + p.id + ' inconnue'); dit(!c || c.avions.indexOf(m.avion) >= 0, 'panne ' + p.id + ' impossible sur cet avion');
    dit(p.quand && Object.keys(p.quand).length, 'panne sans déclencheur'); const g = p.options && p.options.gravite; dit(g === undefined || (g >= 1 && g <= 5), 'gravité');
    const n = p.options && p.options.moteur; dit(n === undefined || (n >= 1 && n <= UR.PERF[m.avion].n), 'moteur ' + n);
  });
  (m.repliques || []).forEach(r => dit(r.quand && r.txt && r.txt.length <= 170, 'réplique'));
  dit(m.objectifs.length === 3 && m.objectifs[0].txt === 'Mission accomplie' && m.objectifs[0].test.type === 'fini', 'objectifs');
  const types = m.etapes.map(e => e.type), a = x => types.indexOf(x) >= 0;
  m.objectifs.forEach(o => {
    const k = o.test.type; dit(o.txt && o.txt.length <= 64, 'objectif long : ' + o.txt); dit((TESTS.indexOf(k) >= 0 || TESTS_NEUFS.indexOf(k) >= 0) && (k === 'fini' || k === 'sans-choc' || o.test.valeur > 0), 'objectif ' + k);
    if (['touche', 'axe', 'zone', 'note', 'reste', 'axeArret'].indexOf(k) >= 0) dit(a('atterrir') || a('amerrir'), 'objectif d’atterrissage sans atterrissage');
    if (k === 'zoneEau') dit(a('amerrir'), 'objectif d’eau sans amerrissage'); if (k === 'erreurs' || k === 'reaction') dit(a('procedure') || a('attendre') || (m.pannes || []).length, 'objectif de procédure sans panne');
    if (k === 'descente') dit(a('descendre'), 'objectif de descente'); if (k === 'ecartAlt') dit(m.etapes.some(e => e.ecartAlt), 'écart d’altitude jamais mesuré'); if (k === 'plancher') dit(m.etapes.some(e => e.plancher) || a('dos') || a('tenir'), 'plancher jamais mesuré');
  });
  dit(new Set(m.objectifs.map(o => o.txt)).size === 3, 'deux objectifs pareils');
  dit(m.conseils && m.conseils.defaut && Object.keys(m.conseils).every(k => m.conseils[k].length <= 200), 'conseil');
  return l;
}

console.log('--- Les dix-huit missions neuves ---');
const M = UR.MISSIONS, anciennes = (() => { try { global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }; require(ROOT + '/js/games/registry.js'); return require(ROOT + '/js/games/avion.js').MISSIONS.filter(m => m.n <= 15); } catch (e) { return []; } })();
check('dix-huit missions, numérotées de 16 à 33', M.length === 18 && M.every((m, i) => m.n === 16 + i));
check('identifiants et noms uniques, les quinze premières comprises', anciennes.length === 15 && new Set(M.concat(anciennes).map(m => m.id)).size === 33 && new Set(M.concat(anciennes).map(m => m.nom)).size === 33, anciennes.length + ' anciennes');
const mal = [].concat(...M.map(defauts));
check('forme, étapes, pistes, commandes, pannes, objectifs', !mal.length, mal);
check('trois chapitres neufs de six missions', UR.CHAPITRES.length === 3 && UR.CHAPITRES.every(c => c.nom && M.filter(m => m.chapitre === c.id).length === 6), UR.CHAPITRES.map(c => c.nom).join(', '));
const parAvion = {}; M.forEach(m => { parAvion[m.avion] = (parAvion[m.avion] || 0) + 1; });
check('les cinq avions volent, aucun ne prend plus de la moitié', AVIONS.every(a => parAvion[a]) && Object.values(parAvion).every(n => n <= 9), JSON.stringify(parAvion).replace(/"/g, ''));
const moyenne = l => l.reduce((s, m) => s + m.niveau, 0) / l.length;
check('la difficulté monte de chapitre en chapitre', moyenne(M.slice(0, 6)) <= moyenne(M.slice(6, 12)) && moyenne(M.slice(6, 12)) <= moyenne(M.slice(12)), [M.slice(0, 6), M.slice(6, 12), M.slice(12)].map(l => moyenne(l).toFixed(1)).join(' → '));
const signature = m => m.etapes.map(e => e.type).join() + '/' + (m.pannes || []).map(p => p.id).sort().join();
check('dix-huit idées de jeu : aucune même suite d’étapes et de pannes', new Set(M.map(signature)).size === 18);
check('durées annoncées : de 2 à 6 minutes', M.every(m => m.duree >= 2 && m.duree <= 6), M.map(m => m.duree).join(' '));
const textesM = ramasse([M, UR.CHAPITRES, UR.VOIX, UR.GRADES, UR.METEOS], []), mochesM = textesM.filter(moche);
check(textesM.length + ' textes : apostrophes, insécables, aucun gabarit oublié', !mochesM.length, mochesM);
check('ni marque, ni modèle réel', !textesM.some(t => MARQUES.test(t)), textesM.filter(t => MARQUES.test(t)));

console.log('--- Chiffres des avions et des lieux ---');
const ecarts = [];
AVIONS.forEach(id => {
  const A = V.AVIONS[id], p = UR.PERF[id]; if (!A) return;
  if (Math.abs(A.vitesses.vref - p.vref) > 0.03 * p.vref) ecarts.push(id + ' vref ' + A.vitesses.vref.toFixed(1) + ' ≠ ' + p.vref);
  const fin = (volets, train) => -1 / Math.tan(V.trimer(id, { altitude: 600, vitesse: volets ? Math.min(A.vitesses.vref * 1.2, A.vitesses.vfe * 0.95) : A.vitesses.vplane, volets, train, moteur: false }).pente * RAD);
  const f = fin(0, p.rentrant ? 0 : 1); if (Math.abs(f - p.plane) > 0.12 * p.plane) ecarts.push(id + ' finesse ' + f.toFixed(1) + ' ≠ ' + p.plane);
  if (A.moteur.x.length !== p.n) ecarts.push(id + ' moteurs'); if (!!A.trainRentrant !== p.rentrant) ecarts.push(id + ' train');
});
check('PERF : vitesses et finesses du vrai modèle de vol', !ecarts.length, ecarts.length ? ecarts : AVIONS.filter(a => V.AVIONS[a]).length + ' avions contrôlés' + (V.AVIONS.zenith ? '' : ', Zénith absent d’avion-vol.js'));
const malP = [];
Object.keys(UR.PISTES).forEach(s => { const p = UR.PISTES[s], q = pistes.find(x => x.id === p.id); if (!q || q.noms.indexOf(s) < 0) { malP.push(s); return; } const v = J.sensPiste(q, s, p.vise); if (Math.hypot(v.x - p.x, v.z - p.z) > 3 || Math.abs(v.y - p.y) > 1.5 || Math.abs(v.longueur - p.longueur) > 5 || Math.abs((v.cap - p.cap + 540) % 360 - 180) > 0.3) malP.push(s + ' ' + [v.x, v.z, v.y, v.longueur, v.cap].map(n => n.toFixed(1))); });
check('PISTES : seuils, altitudes, longueurs et caps de monde.json', !malP.length, malP.length ? malP : Object.keys(UR.PISTES).join(' '));
check('EAUX : rien que de l’eau à 1 100 m à la ronde', UR.EAUX.every(e => auLarge(e, 1100)), UR.EAUX.map(e => auLarge(e, 1100)).join(' '));
/* chaque géométrie de départ du tirage : le chemin vers la piste ne touche pas le relief */
const geo = {};
UR.combien({}, (c, f) => { if (c.sens === 'mer') return; const w = f.marges, pl = UR.PANNES[c.panne].plane, k = [c.avion, c.sens, c.position, w.d, w.c, pl ? 'plane' : ''].join(' '); if (geo[k] === undefined || w.hauteur < geo[k].h) geo[k] = { h: w.hauteur, c: { ...c }, d: w.d, k: w.c, pl }; });
let pireRelief = 1e9, pireOu = '';
Object.keys(geo).forEach(cle => {
  const g = geo[cle], p = UR.PERF[g.c.avion], Q = UR.POSITIONS[g.c.position], R = UR.PISTES[g.c.sens], r = R.cap * RAD, ux = Math.sin(r), uz = -Math.cos(r), loin = p.rapide && !g.pl;
  [1, -1].forEach(cote => { if (cote < 0 && !Q.sorti) return; /* en finale, un léger décalage tiré d’un côté ou de l’autre */
    const pts = [[g.d, g.k * cote]], far = 52 * p.vref;
    if (Q.mi || g.c.position === 'verticale') pts.push([far, Q.mi ? g.k : g.k - 15 * p.vref], [far, 0]); else if (Math.abs(Q.tourne) > 80) pts.push([g.d, 0]); else if (Math.abs(Q.tourne) > 20) pts.push([loin ? 6500 : 0.5 * g.d, 0]);
    pts.push([0, 0]);
    const xy = pts.map(q => [R.x - ux * q[0] - uz * q[1], R.z - uz * q[0] + ux * q[1]]), seg = xy.slice(1).map((q, i) => Math.hypot(q[0] - xy[i][0], q[1] - xy[i][1])), total = seg.reduce((a, b) => a + b, 0); let reste = total;
    seg.forEach((l, i) => { for (let d = 0; d < l; d += 100) { const f = d / l, x = xy[i][0] + (xy[i + 1][0] - xy[i][0]) * f, z = xy[i][1] + (xy[i + 1][1] - xy[i][1]) * f, q = reste - d; if (q < 1300) continue; const alt = R.y + (g.pl ? g.h * q / total : Math.min(g.h, (q + R.vise) * Math.tan(3 * RAD))), m = alt - sommet(x, z); if (m < pireRelief) { pireRelief = m; pireOu = cle + ', à ' + Math.round(q) + ' m du seuil'; } } reste -= l; });
  });
});
const nGeo = Object.keys(geo).length;
check(nGeo + ' géométries de départ : toujours 60 m au moins au-dessus du relief', pireRelief >= 60, pireRelief.toFixed(0) + ' m au plus juste (' + pireOu.trim() + ')');

console.log('--- « Atterrissage d’urgence » : le tirage ---');
const N = 1000, vues = {}, malT = [], infaisables = [], mochesT = new Set(); let nT = 0, t1 = Date.now(), lents = 0;
for (let niveau = 1; niveau <= 5; niveau++) {
  const st = { combis: new Set(), noms: new Set(), textes: new Set(), sens: {}, avions: {}, pannes: new Set(), meteos: new Set(), heures: new Set(), positions: new Set(), sensPiste: new Set(), suite: 0, prec: null, recent: [] , proches: 0 };
  for (let g = 1; g <= N; g++) {
    let a = Date.now(); const m = UR.tirage({ niveau, graine: g }); nT++;
    /* même graine, même calcul : un tirage n’est lent que s’il l’est trois fois de suite, sinon c’est la machine qui était occupée */
    let ms = Date.now() - a; for (let k = 0; k < 2 && ms > 40; k++) { a = Date.now(); UR.tirage({ niveau, graine: g }); ms = Math.min(ms, Date.now() - a); } if (ms > 40) lents++;
    const c = m.combi, f = UR.faisable(c); if (!f.ok) infaisables.push(niveau + '/' + g + ' ' + f.raison);
    malT.push(...defauts(m)); ramasse([m.nom, m.brief, m.lieu, m.meteo, m.etapes, m.objectifs, m.conseils, m.repliques || []], []).forEach(t => { if (moche(t) || MARQUES.test(t)) mochesT.add(t); st.textes.add(t); });
    st.combis.add([c.avion, c.panne, c.panne2, c.meteo, c.heure, c.sens, c.position].join()); st.noms.add(m.nom); st.sens[m.sensation] = (st.sens[m.sensation] || 0) + 1; st.avions[c.avion] = (st.avions[c.avion] || 0) + 1;
    st.pannes.add(c.panne); st.meteos.add(c.meteo); st.heures.add(c.heure); st.positions.add(c.position); st.sensPiste.add(c.sens);
    if (m.sensation === st.prec) st.suite++; st.prec = m.sensation;
  }
  vues[niveau] = st;
}
check(nT + ' graines : aucune combinaison infaisable', !infaisables.length, infaisables.length ? infaisables : (Date.now() - t1) / 1000 + ' s');
check('missions tirées : même forme que les autres, sans défaut', !malT.length, malT);
check(Object.values(vues).reduce((s, v) => s + v.textes.size, 0) + ' textes tirés : typographie et accords', !mochesT.size, [...mochesT]);
check('un tirage se fait sans qu’on l’attende', lents <= 3, lents + ' au-dessus de 40 ms');
check('presque jamais deux fois le même vol en mille parties', Object.values(vues).every(v => v.combis.size >= 750) && vues[5].combis.size >= 940, Object.values(vues).map(v => v.combis.size).join(' '));
check('deux parties de suite ne se ressemblent pas : la sensation change', Object.values(vues).every(v => v.suite <= 2), Object.values(vues).map(v => v.suite).join(' '));
check('au moins 8, puis 20 sensations, tirées à parts égales', Object.keys(vues[1].sens).length >= 8 && [3, 4, 5].every(n => Object.keys(vues[n].sens).length >= 20) && Object.values(vues).every(v => { const l = Object.values(v.sens); return Math.max(...l) < 1.6 * Math.min(...l); }), Object.values(vues).map(v => Object.keys(v.sens).length).join(' '));
check('les cinq avions à chaque niveau, toutes les positions dès le niveau 2', Object.values(vues).every(v => Object.keys(v.avions).length === 5) && [2, 3, 4, 5].every(n => vues[n].positions.size === Object.keys(UR.POSITIONS).length), Object.values(vues).map(v => Object.keys(v.avions).length + '/' + v.positions.size).join(' '));
check('toutes les pannes, tous les temps, toutes les heures sortent', new Set([].concat(...Object.values(vues).map(v => [...v.pannes]))).size === Object.keys(UR.PANNES).length && new Set([].concat(...Object.values(vues).map(v => [...v.meteos]))).size === Object.keys(UR.METEOS).length && new Set([].concat(...Object.values(vues).map(v => [...v.heures]))).size === Object.keys(UR.HEURES).length, Object.keys(UR.PANNES).length + ' pannes, ' + Object.keys(UR.METEOS).length + ' temps, ' + Object.keys(UR.HEURES).length + ' heures');
check('même graine, même mission ; autre graine, autre mission', JSON.stringify(UR.tirage({ niveau: 4, graine: 77 })) === JSON.stringify(UR.tirage({ niveau: 4, graine: 77 })) && JSON.stringify(UR.tirage({ niveau: 4, graine: 77 })) !== JSON.stringify(UR.tirage({ niveau: 4, graine: 78 })));
const avT = []; for (const a of AVIONS) for (let g = 1; g <= 60; g++) for (const n of [1, 3, 5]) { const m = UR.tirage({ niveau: n, graine: g, avion: a }); if (m.avion !== a) avT.push(a); }
check('avion choisi par le joueur : respecté, à tous les niveaux', !avT.length, avT);
const bizarres = [undefined, {}, { niveau: 0 }, { niveau: 99 }, { niveau: 'x', graine: 'y' }, { graine: -5 }, { graine: 4294967295 }, { graine: 1.7 }, { avion: 'inconnu' }, { sensation: 'inconnue' }].map(o => { try { return defauts(UR.tirage(o)).length === 0; } catch (e) { return false; } });
check('demandes bizarres : une mission valable quand même', bizarres.every(Boolean), bizarres.join(' '));

console.log('--- Les règles de faisabilité ---');
let nC = 0; const refusees = [], par = {};
for (let niveau = 1; niveau <= 5; niveau++) {
  par[niveau] = UR.combien({ niveau }, (c, f) => {
    nC++; const p = UR.PERF[c.avion], K = UR.PANNES[c.panne], S2 = c.panne2 ? UR.PANNES[c.panne2] : null, w = f.marges, dit = (ok, t) => { if (!ok && refusees.length < 50) refusees.push(t + ' : ' + [c.avion, c.panne, c.panne2, c.meteo, c.heure, c.sens, c.position].join()); };
    dit(K.avions.indexOf(c.avion) >= 0 && (!S2 || S2.avions.indexOf(c.avion) >= 0), 'panne d’un autre avion');
    if (c.sens !== 'mer') { dit(w.arret <= 0.94 * w.longueur + 1, 'piste trop courte'); dit(w.travers <= p.travers + 0.05, 'travers'); dit(-w.face <= p.arriere, 'vent arrière'); }
    if (K.plane) { dit(w.hauteur * p.plane >= 1.12 * w.chemin, 'plané trop long'); dit(w.hauteur * p.sale <= 1.4 * w.chemin, 'plané trop haut'); dit(!S2, 'deux pannes en plané'); }
    if (UR.METEOS[c.meteo].ils) dit(!K.vue && !K.plane && ['04R', '04L', '22L', '22R'].indexOf(c.sens) >= 0, 'brouillard sans guidage');
    if (K.froid) dit(UR.METEOS[c.meteo].froid, 'givre au chaud'); if (UR.HEURES[c.heure].sombre) dit(c.sens !== '04' && c.sens !== 'mer', 'nuit sans balisage');
    if (p.rapide) dit(!UR.POSITIONS[c.position].mi && c.position !== 'verticale', 'avion de ligne en tour de piste');
    dit(f.points >= UR.BORNES[niveau][0] && f.points <= UR.BORNES[niveau][1], 'niveau');
  });
}
const total = UR.combien({});
check(total + ' combinaisons distinctes, relues une par une : pistes, vents, planés, vues', !refusees.length && total > 100000, refusees.length ? refusees : 'par niveau ' + Object.values(par).join(' ') + ' ; ' + nC + ' contrôles');
check('des milliers à chaque niveau, de plus en plus', par[1] > 2000 && par[1] < par[2] && par[2] < par[3] && par[3] < par[4]);
const R = c => UR.faisable(Object.assign({ avion: 'cigale', panne: 'vitre', panne2: null, meteo: 'beau', heure: 'midi', sens: '04R', position: 'finale' }, c)).raison;
const refusAttendus = [['zenith sur la petite piste', R({ avion: 'zenith', sens: '35' }), 'piste'], ['givre par grand beau', R({ avion: 'comete', panne: 'givre' }), 'temps'], ['amerrir la nuit', R({ avion: 'pelican', panne: 'mer', sens: 'mer', heure: 'nuit' }), 'heure'], ['planer depuis la finale courte', R({ avion: 'cigale', panne: 'silence', position: 'courte', sens: '22L' }), 'energie'],
  ['mistral de travers en Cigale', R({ meteo: 'mistral', sens: '04R' }), 'vent'], ['petite piste la nuit', R({ sens: '04', heure: 'nuit' }), 'vue'], ['Comète sans volets, piste de Cannes', R({ avion: 'comete', panne: 'volets', sens: '35' }), 'longueur'], ['relief de Cannes', R({ sens: '17', position: 'verticale' }), 'relief']];
const refusFaux = refusAttendus.filter(x => x[1] !== x[2]).map(x => x[0] + ' → « ' + x[1] + ' »');
check('les impossibles sont refusés, et pour la bonne raison', !refusFaux.length, refusFaux);

console.log('--- L’urgence du jour ---');
const jours = []; for (let i = 0; i < 730; i++) { const d = new Date(Date.UTC(2026, 0, 1) + i * 864e5); jours.push(d.toISOString().slice(0, 10)); }
const dj = jours.map(k => UR.duJour(k)), cleC = m => JSON.stringify(m.combi);
check('la même pour tous : ni l’heure, ni le fuseau, ni l’ordre des appels ne comptent', JSON.stringify(UR.duJour('2026-07-14')) === JSON.stringify(UR.duJour(new Date(2026, 6, 14, 0, 1))) && JSON.stringify(UR.duJour('2026-07-14')) === JSON.stringify(UR.duJour(new Date(2026, 6, 14, 23, 59))) && JSON.stringify(dj[200]) === JSON.stringify(UR.duJour(jours[200])));
check('deux ans : aucune infaisable, aucune malformée', dj.every(m => UR.faisable(m.combi).ok && !defauts(m).length), dj.filter(m => defauts(m).length).map(m => defauts(m)[0]));
let suiteS = 0, suiteA = 0; for (let i = 1; i < 730; i++) { if (dj[i].sensation === dj[i - 1].sensation) suiteS++; if (dj[i].avion === dj[i - 1].avion) suiteA++; }
check('jamais deux jours de suite la même sensation, ni le même avion', suiteS === 0 && suiteA === 0, suiteS + ' ; ' + suiteA);
check('en deux ans, presque jamais deux fois le même vol', new Set(dj.map(cleC)).size >= 700 && new Set(dj.map(m => m.id)).size === 730, new Set(dj.map(cleC)).size + ' combinaisons');
check('la semaine monte jusqu’au dimanche', [0, 1, 2, 3, 4, 5, 6].map(i => dj[jours.indexOf('2026-03-02') + i].niveau).join('') === '1223345', [0, 1, 2, 3, 4, 5, 6].map(i => dj[jours.indexOf('2026-03-02') + i].niveau).join(' '));

console.log('--- La note de l’instructeur ---');
const base = (id, x) => { const p = UR.PERF[id], q = { touche: { vz: 0.6, axe: 0.5, zone: 260, vitesse: p.vref * 1.02, vs: p.vref / 1.23, tangage: 4, roulis: 0.5, g: 1.15, rebonds: 0, train: 1, volets: id === 'mistral' ? null : 1, travers: 1 }, arret: { reste: 900, decel: 2 }, piste: { longueur: 2960, largeur: 45, vise: 300 }, a: id, s: null, temps: 100 }; Object.keys(x || {}).forEach(k => { const o = k.split('.'); if (o.length > 1) q[o[0]][o[1]] = x[k]; else q[k] = x[k]; }); return q; };
const notes = AVIONS.map(id => UR.note(base(id)).total);
check('le même beau toucher vaut la même note dans les cinq avions', Math.max(...notes) - Math.min(...notes) <= 2 && Math.min(...notes) >= 97, notes.join(' '));
const monotone = (cle, vals, sensB) => { const pb = []; AVIONS.forEach(id => { let p = null; vals.forEach(v => { const n = UR.note(base(id, { [cle]: v })).total; if (p !== null && (sensB ? n < p : n > p)) pb.push(id + ' ' + cle + ' ' + v + ' : ' + p + ' → ' + n); p = n; }); }); return pb; };
const suite = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n), pbM = [].concat(monotone('touche.vz', suite(0, 6, 120)), monotone('touche.axe', suite(0, 40, 160)), monotone('touche.axe', suite(0, -40, 160)), monotone('touche.zone', suite(120, 2900, 200)), monotone('touche.zone', suite(120, -400, 200)), monotone('touche.roulis', suite(0, 20, 80)), monotone('touche.roulis', suite(0, -20, 80)), monotone('touche.g', suite(1, 4, 60)), monotone('touche.rebonds', [0, 1, 2, 3, 4]), monotone('touche.vitesse', suite(100, 200, 100)), monotone('touche.tangage', suite(3, 20, 80)), monotone('touche.tangage', suite(3, -10, 80)), monotone('arret.reste', suite(0, 2000, 100), true), monotone('arret.decel', suite(1, 9, 80)), monotone('touche.travers', suite(0, 30, 60)));
check('chaque ligne ne peut que baisser quand on s’éloigne de l’idéal', !pbM.length, pbM);
const h = O.hasard ? O.hasard(11) : Math.random, pbB = []; let minN = 101, maxN = -1, phrases = new Set(), nBeurre = 0;
for (let i = 0; i < 6000; i++) {
  const id = AVIONS[i % 5], q = base(id, { 'touche.vz': 6 * h() * h(), 'touche.axe': 60 * (h() - 0.5), 'touche.zone': 3000 * h() - 300, 'touche.roulis': 24 * (h() - 0.5), 'touche.tangage': 22 * h() - 6, 'touche.g': 1 + 2.5 * h(), 'touche.rebonds': Math.floor(3 * h() * h()), 'touche.vitesse': UR.PERF[id].vref * (0.8 + 0.8 * h()), 'arret.reste': 2000 * h() - 100, 'arret.decel': 1 + 6 * h(), s: h() < 0.3 ? { suivies: Math.floor(4 * h()), total: 3, erreurs: Math.floor(2 * h()) } : null, temps: i });
  if (h() < 0.1) q.arret = null; if (h() < 0.1) delete q.touche.tangage; const n = UR.note(q), pts = n.lignes.reduce((s, l) => s + l.points, 0), sur = n.lignes.reduce((s, l) => s + l.sur, 0);
  minN = Math.min(minN, n.total); maxN = Math.max(maxN, n.total); phrases.add(n.phrase); if (n.beurre) nBeurre++;
  if (!(n.total >= 0 && n.total <= 100 && Number.isInteger(n.total)) || Math.abs(n.total - 100 * pts / sur) > 0.51 || !n.lettre || !n.phrase || n.lignes.some(l => !(l.points >= 0 && l.points <= l.sur) || !l.txt || !l.valeur || !l.aide || moche(l.valeur) || moche(l.aide) || moche(l.txt)) || moche(n.phrase) || (n.conseil && moche(n.conseil))) pbB.push(JSON.stringify(n).slice(0, 200));
}
check('6 000 atterrissages au hasard : entre 0 et 100, le total est la somme des lignes', !pbB.length, pbB.length ? pbB : 'de ' + minN + ' à ' + maxN);
check('barème sur 100, neuf lignes expliquées', UR.note(base('cigale')).lignes.reduce((s, l) => s + l.sur, 0) === 100 && UR.note(base('cigale')).lignes.length === 9, UR.note(base('cigale')).lignes.map(l => l.id + ' ' + l.sur).join(', '));
check('« Beurre » se mérite : 0,3 m/s oui ; 0,9 m/s, un rebond, ou avant la piste, non', UR.note(base('comete', { 'touche.vz': 0.3 })).beurre && UR.note(base('comete', { 'touche.vz': 0.3 })).mention === 'Beurre' && !UR.note(base('comete', { 'touche.vz': 0.9 })).beurre && !UR.note(base('comete', { 'touche.vz': 0.3, 'touche.rebonds': 1 })).beurre && !UR.note(base('comete', { 'touche.vz': 0.3, 'touche.zone': -20 })).beurre);
check('l’instructeur varie ses phrases', phrases.size >= 25, phrases.size);
const dur = UR.note(base('zenith', { 'touche.vz': 3.8, 'touche.axe': 25, 'touche.zone': 1900, 'touche.vitesse': 125, 'touche.g': 2.6, 'touche.rebonds': 2, 'arret.reste': 20 }));
check('un vilain atterrissage reste une note, avec un conseil et sans reproche', dur.total < 45 && dur.conseil && dur.lettre === 'E', dur.total + ', « ' + dur.phrase + ' »');
/* une secousse sans rebond recevait « Après un rebond… » dix-sept fois sur vingt-trois ; et en « assisté », où l’avion arrondit lui-même, relever le nez de loin l’empêche de se poser */
const mots = (x, assiste) => { const l = new Set(); AVIONS.forEach(id => { for (let v = 0.3; v < 4.5; v += 0.07) l.add(UR.note(Object.assign(base(id, Object.assign({ 'touche.vz': v }, x)), { assiste: !!assiste })).conseil); }); return [...l].filter(Boolean); };
const secs = [mots({ 'touche.g': 2.6 }), mots({ 'touche.g': 2.6 }, true)], bonds = [mots({ 'touche.rebonds': 2 }), mots({ 'touche.rebonds': 2 }, true)];
check('un conseil sur le rebond seulement s’il y a eu un rebond', secs.every(l => l.length && !l.some(t => /rebond/.test(t))) && bonds.every(l => l.some(t => /rebond/.test(t))), secs[0].concat(bonds[0]));
check('en « assisté », jamais « relevez le nez » ni « arrondissez plus tôt » : l’avion se pose tout seul', !secs[1].concat(bonds[1]).some(t => /arrondi un peu|elevez doucement|remplit la vitre/.test(t)) && secs[1].some(t => /tout seul/.test(t)) && secs[0].some(t => /arrondi un peu|elevez doucement/.test(t)), secs[1]);
/* et rien que l’avion ne puisse suivre : « remettez des gaz » moteur coupé, « sortez le train » en Cigale, dont les roues sont fixes, ou en se posant sur l’eau */
const FAUTES = [{ 'touche.zone': -150 }, { 'touche.vz': 3.2 }, { 'touche.vitesse': 0.7 }, { 'touche.vitesse': 1.5 }, { 'touche.tangage': -4 }, { 'touche.tangage': 14 }, { 'touche.volets': 0 }, { 'touche.train': 0 }, { 'touche.travers': 9 }, { 'touche.rebonds': 2 }, { 'touche.zone': 2200 }, { 'touche.axe': 30 }, { 'touche.roulis': 12 }];
const conseilsDe = (ids, plus) => { const l = []; ids.forEach(id => FAUTES.forEach(f => [true, false].forEach(assiste => { for (let i = 0; i < 12; i++) { const x = Object.assign({}, f); if (x['touche.vitesse']) x['touche.vitesse'] *= UR.PERF[id].vref; const n = UR.note(Object.assign(base(id, Object.assign(x, { temps: i })), { assiste, fiche: V.AVIONS[id] }, plus)); if (n.conseil && l.indexOf(n.conseil) < 0) l.push(n.conseil); } }))); return l; };
const fixes = AVIONS.filter(id => !V.AVIONS[id].trainRentrant), sansMoteur = conseilsDe(AVIONS, { panne: true }), roues = conseilsDe(fixes, {}), eau = conseilsDe(['pelican'], { eau: true, piste: null });
check('moteur coupé, aucun conseil ne parle de gaz ; train fixe ou posé sur l’eau, aucun ne parle de train', fixes.length > 0 && sansMoteur.length > 8 && roues.length > 8 && eau.length > 4 && !sansMoteur.some(t => /gaz|réduisez/i.test(t)) && sansMoteur.some(t => /Sans moteur/.test(t)) && !roues.concat(eau).some(t => /train/i.test(t)) && conseilsDe(['comete'], {}).some(t => /gaz/i.test(t)), sansMoteur.concat(roues, eau).filter(t => /gaz|réduisez/i.test(t) && sansMoteur.indexOf(t) >= 0 || /train/i.test(t) && roues.concat(eau).indexOf(t) >= 0).slice(0, 3));
const vitesses = n => { const l = []; AVIONS.forEach(id => { for (let i = 0; i < 24; i++) l.push(UR.note(Object.assign(base(id, { 'touche.vitesse': 1.5 * UR.PERF[id].vref, 'touche.volets': n, temps: i }), { fiche: V.AVIONS[id] })).conseil); }); return l; };
check('volets bloqués, aucun conseil ne demande de les sortir', vitesses(1).some(t => /volets/i.test(t)) && !vitesses(null).some(t => /volets/i.test(t)) && vitesses(null).every(Boolean), [...new Set(vitesses(null))]);
check('petite piste : la même précision vaut autant, à l’échelle de la piste', Math.abs(UR.note(base('cigale', { piste: { longueur: 640, largeur: 18, vise: 60 }, 'touche.zone': 70, 'touche.axe': 0.5, 'arret.reste': 200, 'arret.decel': 1.8 })).total - UR.note(base('cigale')).total) <= 3);
check('données absentes ou absurdes : jamais d’erreur', [undefined, null, {}, { touche: {} }, { touche: { vz: NaN }, a: null }, { touche: { vz: 1 }, piste: null, arret: null }, { a: { id: 'zenith' }, touche: { vz: 0.5 } }].every(q => { try { const n = UR.note(q); return n.total >= 0 && n.total <= 100 && Array.isArray(n.lignes); } catch (e) { return false; } }));

/* le carnet de l’instructeur suit une partie : toucher, rebond, arrêt ; herbe ; eau */
const seuil = UR.PISTES['04R'], ux = Math.sin(seuil.cap * RAD), uz = -Math.cos(seuil.cap * RAD), sp = pistes.find(p => p.id === seuil.id);
function pose(o) {
  const P = { a: { id: 'comete', x: 0, y: 3, z: 0, vi: 70, vsol: 70, vs: 56, tangage: 4, roulis: 0, route: seuil.cap, cap: seuil.cap, g: 1.1, train: 1, volets: 1, auSol: false, hauteur: 20 }, contact: null, temps: 0, fiche: { crans: [0, 1] }, etape: { type: o.eau ? 'amerrir' : 'atterrir' }, moteurCoupe: () => !!P.a.panne, piste: { s: J.sensPiste(sp, '04R', 300) }, surPasse: () => sp.noms.map(n => J.sensPiste(sp, n, 300)) }, j = UR.juge(P), va = (d, c) => { P.a.x = seuil.x + ux * d - uz * c; P.a.z = seuil.z + uz * d + ux * c; };
  j.recommencer(); P.a.panne = !!o.panne; va(o.zone, o.cote || 0); P.a.auSol = true; P.a.hauteur = 0; P.contact = { vz: o.vz, x: P.a.x, z: P.a.z, piste: o.piste === undefined ? sp.id : o.piste }; j.pas(1 / 60);
  if (o.rebond) { P.a.auSol = false; P.a.hauteur = 1; j.pas(0.5); P.a.auSol = true; P.a.hauteur = 0; P.contact = { vz: 1.1, x: P.a.x, z: P.a.z, piste: sp.id }; j.pas(1 / 60); }
  if (o.remise) { P.a.auSol = false; P.a.hauteur = 60; j.pas(1); return j.note(); }
  for (let i = 0; i < 120; i++) { va(o.zone + 9 * i, 0); P.a.vsol = Math.max(0, 70 - 0.6 * i); j.pas(0.15); }
  if (o.coupe) P.a.panne = true;
  return j.note();
}
const n1 = pose({ zone: 280, vz: 0.4 }), n2 = pose({ zone: 280, vz: 0.4, rebond: true }), n3 = pose({ zone: 300, vz: 1, cote: 120, piste: null }), n4 = pose({ zone: 0, vz: 0.6, eau: true, piste: null });
check('le juge voit le toucher, le rebond, l’herbe, l’eau, et oublie une remise des gaz', n1 && n1.total >= 90 && n1.beurre && n2 && n2.total < n1.total && !n2.beurre && n3 && n3.lignes.find(l => l.id === 'axe').points === 0 && n4 && !n4.lignes.some(l => l.id === 'axe' || l.id === 'freinage') && pose({ zone: 280, vz: 0.4, remise: true }) === null, [n1, n2, n3, n4].map(n => n && n.total).join(' '));

const n5 = pose({ zone: 5, vz: 0.6, panne: true }), n6 = pose({ zone: 5, vz: 0.6, coupe: true });
check('moteurs coupés après l’arrêt, comme il faut : l’instructeur ne parle pas d’un atterrissage sans moteur', /Sans moteur/.test(n5.conseil) && n6.conseil && !/Sans moteur/.test(n6.conseil), [n5.conseil, n6.conseil]);

console.log('--- Après un échec ---');
const causes = ['Atterrissage trop dur : le train a cédé', 'L’avion est tombé à la mer', 'Une aile a touché le sol', 'Posé sur le ventre, train rentré', 'L’avion a percuté le relief', 'Une cause inconnue', '', null], conseils = [];
M.concat(UR.tirage({ niveau: 3, graine: 5 })).forEach(m => causes.forEach(c => { const t = UR.conseilEchec(m, c, null); if (typeof t !== 'string' || t.length < 20 || moche(t)) conseils.push(m.id + ' ' + c + ' ' + t); }));
check('toujours un conseil utile, quelle que soit la cause', !conseils.length, conseils);
const baie = ['L’avion a percuté le relief', 'Le train sorti a accroché l’eau', 'L’avion est tombé à la mer'].map(c => UR.conseilEchec(M.find(m => m.id === 'mouettes'), c, null));
check('dans la baie des Anges : la colline, le train sorti et la chute ont chacun leur phrase', /colline/.test(baie[0]) && /train sorti/.test(baie[1]) && !/colline|train/.test(baie[2]), baie);
const tristes = textesM.concat(...Object.values(vues).map(v => [...v.textes])).filter(x => /(^|[\s’])(morts?|mortels?|mourir|tués?|bless[ée]s?|cadavres?|sang|victimes?|crash)(?![\wéèà])/i.test(x));
check('un ton pour la famille : ni mort, ni blessé, ni victime', !tristes.length, tristes);

console.log('--- Grades et carnet ---');
check('onze grades, seuils croissants, de 0 à 99 étoiles pour 33 missions', UR.GRADES.length === 11 && UR.GRADES[0][0] === 0 && UR.GRADES[10][0] === 99 && UR.GRADES.every((g, i) => g[1] && g[2].txt && (!i || g[0] > UR.GRADES[i - 1][0])), UR.GRADES.map(g => g[0]).join(' '));
check('le début ne recule pas : mêmes quatre premiers seuils qu’avant', [0, 4, 10, 18].every((s, i) => UR.GRADES[i][0] === s));
let rangs = []; for (let e = 0; e <= 99; e++) rangs.push(UR.grade(e).rang);
check('sans carnet, le grade ne dépend que des étoiles et ne descend jamais', rangs[0] === 0 && rangs[99] === 10 && rangs.every((r, i) => !i || r >= rangs[i - 1]));
const vol = (n, x) => Object.assign({ avion: 'comete', nom: 'Essai', secondes: 200, nuit: false, notes: [{ total: n, beurre: n > 95 }], gagne: true, urgence: true, date: '2026-05-01' }, x);
let c0 = UR.carnet.vide(), c1 = UR.carnet.ajoute(c0, vol(76)), g54 = UR.grade(60, c1);
check('les grands grades demandent aussi de belles notes, et le jeu dit combien', g54.nom === 'Commandant de bord' && g54.suivant.notes === 2 && /2 atterrissages notés 75 ou mieux/.test(g54.suivant.txt), g54.suivant.txt);
let c2 = c1; for (let i = 0; i < 12; i++) c2 = UR.carnet.ajoute(c2, vol(92, { jour: '2026-05-' + String(i + 1).padStart(2, '0') }));
check('avec les notes, le grade suit', UR.grade(99, c2).nom === 'Légende d’Azur' && UR.grade(99, c2).suivant === null && UR.grade(85, c2).nom === 'Pilote d’essai');
check('le carnet ajoute sans toucher à l’ancien', c0.vols === 0 && c1.vols === 1 && c2.vols === 13 && c2.secondes === 2600 && c2.derniers.length === 12 && c2.poses === 13 && c2.meilleure.note === 92 && c2.urgences === 13);
check('série des urgences du jour : elle monte, et repart à un après un jour manqué', c2.jour.serie === 12 && c2.jour.record === 12 && UR.carnet.ajoute(c2, vol(90, { jour: '2026-05-20' })).jour.serie === 1 && UR.carnet.ajoute(c2, vol(90, { jour: '2026-05-20' })).jour.record === 12 && UR.carnet.ajoute(c2, vol(95, { jour: '2026-05-12' })).jour.serie === 12);
check('le carnet s’enregistre en texte et se relit pareil', JSON.stringify(UR.carnet.lire(JSON.parse(JSON.stringify(c2)))) === JSON.stringify(c2), JSON.stringify(c2).length + ' caractères');
check('un carnet abîmé est réparé, jamais refusé', [null, 5, 'x', [], { vols: -3, tranches: 'non', avions: { ufo: {}, cigale: { s: 'x' } }, derniers: [null, 5, { a: 'ufo' }], jour: { cle: '<b>' } }].every(q => { try { const c = UR.carnet.lire(q); return c.vols === 0 && c.tranches.length === 21 && c.jour.cle === '' && Array.isArray(UR.carnet.resume(q)); } catch (e) { return false; } }));
const page = UR.carnet.resume(c2), malR = page.filter(l => !l.id || !l.txt || !l.valeur || moche(l.txt) || moche(l.valeur));
check('la page du carnet se lit', page.length >= 6 && !malR.length, page.map(l => l.txt + ' : ' + l.valeur).join(' ; '));

console.log('--- Le fichier ---');
const code = fs.readFileSync(FICHIER, 'utf8'), nu = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
const es6 = (nu.match(/=>|\blet\b|\bconst\b|`|\bclass\b|\.\.\.|\bawait\b|\basync\b|\bfor\s*\([^;)]*\bof\b|\.(includes|padStart|padEnd|repeat|startsWith|endsWith|fill|find|findIndex|flat|flatMap|entries|assign|values|from)\(/g) || []);
check('ES5 pur', !es6.length, es6);
const dehors = nu.match(/\b(document|window|localStorage|sessionStorage|THREE|fetch|XMLHttpRequest|setTimeout|setInterval|requestAnimationFrame|Math\.random|performance)\b/g) || [];
check('ni page, ni THREE, ni réseau, ni stockage, ni hasard de la machine', !dehors.length, dehors);
check('les tables ressortent intactes de tous ces essais', JSON.stringify([UR.MISSIONS, UR.PANNES, UR.METEOS, UR.POSITIONS, UR.GRADES]) === fige);

console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nTout est bon. (' + ((Date.now() - T0) / 1000).toFixed(0) + ' s)');
process.exit(failures ? 1 : 0);
