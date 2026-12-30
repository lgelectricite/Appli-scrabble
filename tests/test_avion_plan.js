/*
 * Le plan de vol en Europe, côté menu (docs/EUROPE.md, § 5.10), sur la vraie base et la vraie navigation : un plan relu du téléphone est toujours valide,
 * les voyages tout prêts se volent et durent ce qu’ils annoncent, les gestes du joueur font ce qu’ils disent, la mission remise au simulateur est complète,
 * et chaque état de chaque page se lit : ni « undefined », ni apostrophe droite, ni balise ouverte, ni nom venu de tiers pris pour du code.
 *
 *   node tests/test_avion_plan.js            Il ne lit que data/europe/base.bin : les paysages n’existent pas sur les machines d’essai.
 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), T0 = Date.now();
let failures = 0;
function check(nom, ok, extra) {
  if (ok) console.log('  OK  ' + nom);
  else { failures++; console.log('  FAIL ' + nom + (extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 900) : '')); }
}
const boite = {};
global.localStorage = { getItem: k => (k in boite ? boite[k] : null), setItem: (k, v) => { boite[k] = String(v); }, removeItem: k => { delete boite[k]; } };
const bulle = { textContent: '', className: '', classList: { add() {}, remove() {} } };                       // le petit mot du bas de l’écran
global.document = { getElementById: id => (id === 'toast' ? bulle : null) };
global.scrollTo = () => {};
['js/games/registry.js', 'js/sim/outils.js', 'js/sim/charge.js', 'js/sim/europe.js', 'js/sim/avion-vol.js', 'js/sim/avion-pilote.js', 'js/sim/navigation.js', 'js/sim/avion-urgences.js'].forEach(f => require(path.join(ROOT, f)));
const mod = require(path.join(ROOT, 'js/games/avion.js')), GG = global.GG, EU = GG.sim.europe;
const lu = fs.readFileSync(path.join(ROOT, 'data/europe/base.bin')), B = EU.lireBase(lu.buffer.slice(lu.byteOffset, lu.byteOffset + lu.length));
let laBase = B;                                                       // null : l’Europe n’est pas encore sur ce téléphone
EU.charge.prete = () => laBase;
GG.sim.charge.scripts = () => Promise.resolve([]);
const P = mod._plan, X = P.X, E = P.E, copie = o => JSON.parse(JSON.stringify(o)), propre = copie({ X, E });
let graine = 7; const hasard = () => { graine = (graine * 1103515245 + 12345) & 0x7fffffff; return graine / 0x7fffffff; };
const pige = l => l[Math.floor(hasard() * l.length)];
/* une progression toute neuve ; q : ce que l’on change au vol libre */
function neuf(q) {
  Object.assign(X, copie(propre.X), { etat: 'la' }); Object.assign(E, copie(propre.E)); laBase = B;
  const p = mod._vide(); Object.assign(p.libre, q || {});
  mod._html(p, 'plan');                                              // le menu a maintenant cette progression en main
  return p;
}
const kmDe = r => r.vol.longueur / 1000, minDe = r => r.vol.duree / 60, plan = (de, vers, q) => mod._planValide(Object.assign({ de, vers }, q));

/* ============ le plan relu du téléphone ============ */
console.log('--- Un plan relu du téléphone ---');
const bon = plan('LFPG', 'LFMN', { deP: '08L', versP: '04R', par: [{ aero: 'LFLL', nom: 'Lyon' }, { x: 12.4, z: -8e5, nom: 'Le lac' }], debut: 'vol', noms: { de: 'Paris', vers: 'Nice' }, km: 701.6 });
check('un plan entier ressort entier', JSON.stringify(bon) === JSON.stringify({ de: 'LFPG', deP: '08L', vers: 'LFMN', versP: '04R', par: [{ aero: 'LFLL', nom: 'Lyon' }, { x: 12, z: -8e5, nom: 'Le lac' }], debut: 'vol', noms: { de: 'Paris', vers: 'Nice' }, km: 702 }), bon);
const RIEN = [null, undefined, 0, 'LFPG', [], {}, true, NaN, { de: 5, vers: {} }, { de: '<b>', vers: 'lfpg' }, { de: '', vers: '' }, { de: 'A', vers: 'TROPLONGPOURUNCODE' }, { par: [{ aero: 'LFPG' }] }];
check('d’Antalya à Moscou par les Açores, plus de dix mille kilomètres : le plan se relit pareil', (() => { const q = neuf({ avion: 'comete' }); q.libre.plan = plan('LTAI', 'UUEE'); P.passePar({ aero: 'LPLA', nom: 'Terceira' }, B.aeroport('LPLA')); P.passePar({ aero: 'LGIR', nom: 'Héraklion' }, B.aeroport('LGIR')); P.passePar({ x: -2.5e6, z: 1.5e6, nom: '' }, { x: -2.5e6, z: 1.5e6 }); const l = q.libre.plan; return l.km > 9999 && JSON.stringify(mod._planValide(copie(l))) === JSON.stringify(l); })());
check('huit étapes au plus', plan('LFPG', 'LFMN', { par: Array.from({ length: 14 }, (x, k) => ({ x: k * 1000, z: 0, nom: 'Étape ' + k })) }).par.map(e => e.nom.slice(6)).join('') === '01234567');
check('ce qui n’est pas un plan est oublié', RIEN.every(q => mod._planValide(q) === null), RIEN.map(q => mod._planValide(q)));
const MOTS = [null, undefined, '', 'LFPG', 'LFMN', 'LFLL', 'XX-0001', '08L', '04R', '17C', '99', 'piste', 'vol', 'approche', 'constructor', '__proto__', '<img src=x onerror=alert(1)>', '&"\'', '\u0000\n\t', 'é'.repeat(300), 0, -1, 1e99, NaN, Infinity, 12.7, true, [], {}, { de: 'Paris', vers: 5 }];
function nimporte(n) { const o = {}; ['de', 'deP', 'vers', 'versP', 'debut', 'noms', 'km', 'par'].forEach(k => { if (hasard() < 0.8) o[k] = pige(MOTS); }); if (n && hasard() < 0.6) o.par = Array.from({ length: Math.floor(hasard() * 14) }, () => hasard() < 0.3 ? pige(MOTS) : { aero: pige(MOTS), x: pige(MOTS), z: pige(MOTS), nom: pige(MOTS) }); return o; }
const tordus = []; let gardes = 0;
for (let k = 0; k < 20000; k++) {
  const o = nimporte(1), a = mod._planValide(o), t = JSON.stringify(a); if (!a) continue; gardes++;
  const sain = a.par.length <= 8 && a.par.every(e => e.aero ? /^[A-Z0-9-]{2,12}$/.test(e.aero) && e.nom.length <= 44 : isFinite(e.x) && isFinite(e.z) && Math.abs(e.x) < 4e6) && ['piste', 'vol', 'approche'].indexOf(a.debut) >= 0 && (a.debut !== 'approche' || a.vers) && (a.debut !== 'vol' || a.de) &&
    (a.de || a.vers) && (!a.de || a.noms.de) && (!a.vers || a.noms.vers) && a.noms.de.length <= 44 && a.noms.vers.length <= 44 && a.km >= 0 && a.km <= 99999 && !/[\u0000-\u001f]/.test(a.noms.de + a.noms.vers) && (a.de || !a.deP) && (a.vers || !a.versP);
  if (!sain || JSON.stringify(mod._planValide(JSON.parse(t))) !== t) tordus.push([o, a]);
}
check('20 000 plans abîmés : ' + gardes + ' gardés, tous sains, et relus deux fois ils ne bougent plus', gardes > 3000 && !tordus.length, tordus[0]);
const vieux = mod._assainit({ libre: { ou: 'azur', avion: 'mistral', depart: 'monaco', heure: 10, panne: 'surprise' } }).libre, garde86 = mod._assainit({ libre: { ou: 'azur', avion: 'comete', plan: copie(bon) } }).libre, voisin = mod._assainit({ libre: { ou: 'lune', plan: 'Rome' } }).libre, tout = mod._assainit({ libre: { ou: 'europe', plan: copie(bon) } });
check('qui volait sur la Côte d’Azur garde son avion, son heure et son plan ; le reste s’oublie', vieux.avion === 'mistral' && vieux.heure === 10 && vieux.plan === null && JSON.stringify(garde86.plan) === JSON.stringify(bon) && voisin.plan === null && [vieux, garde86, voisin].every(l => Object.keys(l).sort().join() === 'avion,casse,ciel,froid,heure,plan,vent'), [vieux, garde86, voisin]);
check('le plan se garde d’une fois sur l’autre', JSON.stringify(tout.libre.plan) === JSON.stringify(bon) && JSON.stringify(mod._assainit(copie(tout))) === JSON.stringify(tout));
check('sans plan, pas de vol', mod._libre(neuf()) === null);

/* ============ les voyages tout prêts ============ */
console.log('--- Les voyages tout prêts ---');
const V = mod.VOYAGES, soucis = [], dits = [];
V.forEach(v => {
  const p = neuf(), dit = (ok, t) => { if (!ok) soucis.push(v.id + ' : ' + t); };
  dit(B.aeroport(v.de) && B.aeroport(v.vers), 'aéroport inconnu'); dit(!v.deP || B.pistes(v.de).some(q => q.noms.indexOf(v.deP) >= 0), 'piste ' + v.deP + ' inconnue');
  P.voyage(v); const r = P.calcule(), l = p.libre;
  dit(l.avion === v.avion && l.heure === v.heure && l.ciel === v.ciel, 'avion, heure ou ciel'); dit(!r.refus && r.vol, 'refusé : ' + r.refus); if (r.refus) return;
  dit(!r.alertes.length, 'alerte : ' + r.alertes); dit(r.depart.piste && r.destination.piste, 'piste');
  dit(Math.abs(kmDe(r) / v.km - 1) < 0.15, 'annoncé ' + v.km + ' km, volé ' + kmDe(r).toFixed(0)); dit(Math.abs(minDe(r) / v.min - 1) < 0.15, 'annoncé ' + v.min + ' min, volé ' + minDe(r).toFixed(0));
  dit(l.plan.noms.de === v.noms[0] && l.plan.noms.vers === v.noms[1] && mod._libre(p).nom === v.noms.join(' → '), 'noms'); dit(mod._libre(p).nom.length <= 40, 'nom trop long'); dit(v.txt.length > 30 && v.txt.length < 90, 'texte de ' + v.txt.length + ' signes');
  ['calme', 'soutenu', 'mistral'].forEach(w => { l.vent = w; const o = P.calcule(); dit(!o.refus && !o.alertes.length, 'par vent ' + w + ' : ' + (o.refus || o.alertes)); }); l.vent = 'brise';
  l.ciel = 'reelle'; P.voyage(v); dit(l.ciel === 'reelle', 'le vrai temps doit rester choisi');
  dits.push(v.id + ' ' + kmDe(r).toFixed(0) + ' km ' + minDe(r).toFixed(0) + ' min');
});
check('onze voyages, au moins deux par avion, identifiants et trajets tous différents, la Côte d’Azur en tête', V.length === 11 && Object.keys(mod.AVIONS).every(k => V.filter(v => v.avion === k).length >= 2) && new Set(V.map(v => v.id)).size === 11 && new Set(V.map(v => v.de + v.vers)).size === 11 && V[0].de === 'LFMN' && V[0].vers === 'LFMD');
check('tous se volent, par tous les vents et sans une alerte, à 15 % près de ce qu’ils annoncent (' + dits.join(' ; ') + ')', !soucis.length, soucis);

/* ============ les gestes ============ */
console.log('--- Les gestes ---');
const A = id => B.aeroport(id);
let p = neuf();
check('au début, on attend un départ', E.actif === 'de' && p.libre.plan === null && P.calcule() === null);
P.touche(A('LFPG'), {}); const g1 = copie(p.libre.plan), a1 = E.actif; P.touche(A('LFMN'), {}); const g2 = p.libre.plan, r2 = P.calcule();
check('un doigt : le départ ; un autre : l’arrivée ; et le vol est prêt', g1.de === 'LFPG' && !g1.vers && a1 === 'vers' && g2.de === 'LFPG' && g2.vers === 'LFMN' && E.actif === '' && !r2.refus && r2.vol && r2.depart.piste && r2.destination.piste && Math.abs(g2.km - kmDe(r2)) < 1, [g1, g2]);
check('les noms sont ceux que l’on dit, pas la commune du terrain', g2.noms.de === 'Paris' && g2.noms.vers === 'Nice', g2.noms);
P.touche(A('LFLL'), { autres: [A('LFLY'), A('LFLL')] });
check('ensuite on regarde, sans rien changer', p.libre.plan.de === 'LFPG' && p.libre.plan.vers === 'LFMN' && E.fiche === 'LFLL' && E.autres.join() === 'LFLY');
P.passePar({ aero: 'LFLL', nom: 'Lyon' }, A('LFLL')); P.passePar({ aero: 'LFLD', nom: 'Bourges' }, A('LFLD')); const etapes = p.libre.plan.par.map(e => e.nom).join(), km2 = p.libre.plan.km;
check('« Passer par ici » range l’étape là où elle allonge le moins', etapes === 'Bourges,Lyon' && km2 > g2.km && P.calcule().vol.points.some(q => q.nom === 'Lyon'), [etapes, km2]);
for (let k = 0; k < 12; k++) P.passePar({ x: 0, z: -4e5 - k * 1000, nom: '' }, { x: 0, z: -4e5 - k * 1000 });
check('huit étapes au plus, et on le dit', p.libre.plan.par.length === 8 && /Huit étapes au plus/.test(bulle.textContent), bulle.textContent);
const avant = copie(p.libre.plan); P.inverse(); const inv = copie(p.libre.plan); P.inverse();
check('« Inverser » retourne tout, deux fois ne change rien', inv.de === 'LFMN' && inv.vers === 'LFPG' && inv.noms.de === 'Nice' && inv.par[7].nom === avant.par[0].nom && ['de', 'vers', 'par', 'noms', 'debut'].every(k => JSON.stringify(p.libre.plan[k]) === JSON.stringify(avant[k])));
{ // les pistes choisies pour l’aller ne valent rien au retour ; un bout du plan qui change ne redemande pas l’autre
  p = neuf(); P.touche(A('LFPG'), {}); P.touche(A('LFMN'), {}); p.libre.plan.deP = '08L'; p.libre.plan.versP = '04R'; P.inverse();
  check('« Inverser » oublie les pistes choisies pour l’aller', p.libre.plan.de === 'LFMN' && p.libre.plan.deP === '' && p.libre.plan.versP === '' && !P.calcule().refus, p.libre.plan);
  P.prend('de', 'LFBO'); check('un nouveau départ garde l’arrivée, et l’on n’attend plus rien', p.libre.plan.de === 'LFBO' && p.libre.plan.vers === 'LFPG' && E.actif === '');
  p.libre.plan.debut = 'approche'; P.prend('de', 'LFLL'); check('« Partir d’ici » : on part de la piste, plus de l’approche', p.libre.plan.debut === 'piste' && !!P.calcule().depart.piste);
  p = neuf(); P.prend('de', 'pas un code'); check('un identifiant impossible ne casse rien', p.libre.plan === null && E.actif === 'de');
}
{ // rien de périmé : le même plan se recalcule quand l’avion, le vent ou l’aide changent
  p = neuf({ avion: 'comete', ciel: 'beau', vent: 'calme' }); P.touche(A('LFPG'), {}); P.touche(A('LIRF'), {});
  const un = P.calcule(); p.libre.avion = 'zenith'; const deux = P.calcule(); p.libre.avion = 'comete'; p.libre.vent = 'soutenu'; const trois = P.calcule(); p.libre.vent = 'calme'; const quatre = P.calcule();
  check('le vol suit l’avion et le vent', deux.vol.consomme > 2 * un.vol.consomme && un.depart.sens !== trois.depart.sens && quatre.depart.sens === un.depart.sens && quatre.vol.consomme === un.vol.consomme, [un, trois].map(x => x.depart.sens));
  const N = GG.sim.navigation, vent = { de: 120, force: 1 }; let raide = null;
  B.aeroports.some(a => B.pistes(a).some(q => [0, 1].some(i => { if (q.pentes && !q.pentes[i] || !/forte pente/.test(N.utilisable('mistral', q, i, { vent }).raison) || N.utilisable('mistral', q, i, { vent, realiste: true }).raison) return false; raide = [a.id, q.noms[i]]; return true; })));
  const dit = aide => { p = neuf({ avion: 'mistral', ciel: 'beau', vent: 'calme' }); p.reglages.assistance = aide; p.libre.plan = plan('', raide[0], { versP: raide[1], debut: 'approche' }); return P.calcule().alertes.join(); };
  const doux = dit('assiste'); p.reglages.assistance = 'realiste'; const dur = P.calcule().alertes.join();
  check('… et l’aide choisie', /forte pente/.test(doux) && !/forte pente/.test(dur), [raide, doux, dur]);
}
p = neuf(); P.touche(A('LFMN'), { piste: B.pistes('LFMN')[0].id + '/' + B.pistes('LFMN')[0].noms[1] }); const nomP = B.pistes('LFMN')[0].noms[1];
check('un numéro de piste touché sur la carte est celui d’où l’on part', p.libre.plan.deP === nomP && P.calcule().depart.sens === nomP);
P.bout(B.pistes('LFMN')[0].id + '/' + nomP); check('retouché, le choix redevient automatique', p.libre.plan.deP === '' && P.calcule().depart.piste);
check('sans arrivée, on se promène : pas de route, mais une piste d’où partir', P.calcule().vol === null && !P.calcule().refus && P.calcule().depart.piste && mod._libre(p).nom === 'Autour de Nice', mod._libre(p).nom);
P.touche(A('LFMN'), {}); check('le même aéroport ne devient pas aussi l’arrivée', !p.libre.plan.vers && E.actif === 'vers');
P.touche(null, { x: 1e5, z: -3e5, nom: 'Mont Blanc' }); check('un doigt à côté : l’endroit, et rien de cassé', E.fiche === '' && E.lieu.nom === 'Mont Blanc' && p.libre.plan.de === 'LFMN');
{ // là où aucun aéroport n’est sous le doigt : les plus proches, d’un geste ; et une étape touchée se retire
  const pres = h => (h.match(/data-a="aero" data-v="[^"]+"/g) || []).map(t => t.slice(22, -1)), n = A('LFMN'); p = neuf(); P.touche(null, { x: n.x + 9000, z: n.z + 9000, nom: '' }); const h0 = mod._html(p, 'plan');
  check('à côté, sans plan encore : les aéroports les plus proches sont là', pres(h0)[0] === 'LFMN' && pres(h0).length === 3 && !/plan-par/.test(h0), pres(h0));
  P.touche(A('LFPG'), {}); P.touche(null, { x: n.x + 9000, z: n.z + 9000, nom: '' }); const h1 = mod._html(p, 'plan'); check('… et ensuite aussi, avec « Passer par ici »', pres(h1)[0] === 'LFMN' && /data-a="plan-par" data-v=""/.test(h1));
  P.touche(A('LFMN'), {}); P.passePar({ x: 0, z: -4e5, nom: '' }, { x: 0, z: -4e5 }); P.touche(null, { x: 1, z: -4e5, nom: '', etape: 0 }); const h2 = mod._html(p, 'plan');
  check('une étape touchée sur la carte se retire', /Étape 1<\/h3>/.test(h2) && /plan-ote" data-v="0">Ne plus y passer/.test(h2) && !/plan-par/.test(h2));
  P.passePar({ aero: 'LFLL', nom: 'Lyon' }, A('LFLL')); P.touche(A('LFLL'), {}); check('… même quand c’est un aéroport', /Ne plus y passer/.test(mod._html(p, 'plan')) && !/plan-par/.test(mod._html(p, 'plan')));
}
{ // les touches de la page, une par une
  const T = P.action, pl = () => p.libre.plan, loin = () => { const c = P.calcule(), w = B.piste(c.destination.piste), e = w.noms.indexOf(c.destination.sens) ? w.b : w.a; return Math.hypot(c.depart.x - e.x, c.depart.z - e.z) / 1000; };
  p = neuf({ avion: 'comete' }); P.touche(A('LFMN'), {}); P.touche(A('LFPG'), {}); T('plan-ils', 'LFPG'); const ligne = loin(), la = pl().debut === 'approche' && pl().de === 'LFMN' && !P.calcule().depart.piste;
  T('plan-ils', 'LFPG'); const revenu = pl().debut === 'piste' && pl().vers === 'LFPG'; T('plan-ils', 'LFLL'); p.libre.avion = 'cigale'; const petit = loin();
  check('« M’y poser à l’ILS » : en finale, deux fois plus loin pour un avion de ligne que pour un petit (' + [ligne, petit].map(x => x.toFixed(1) + ' km').join(', ') + ') ; retouché, on repart de la piste', la && revenu && pl().vers === 'LFLL' && ligne > 16 && ligne < 19 && petit > 8 && petit < 10);
  T('plan-prend', 'LFLL', 'vers'); check('« Arriver ici » : le vol entier, plus seulement l’approche', pl().debut === 'piste' && pl().de === 'LFMN' && pl().vers === 'LFLL');
  T('plan-prend', 'LFLL', 'vers'); check('retouché, le bouton rend l’arrivée, et on en attend une autre', pl().de === 'LFMN' && pl().vers === '' && E.actif === 'vers');
  P.touche(A('LFPG'), {}); T('plan-par', 'LFLL'); const passe = pl().par.map(x => x.aero).join(); T('plan-ote', '0'); check('« Passer par ici », puis « Ne plus y passer »', passe === 'LFLL' && pl().par.length === 0 && P.calcule().vol.points.every(x => x.nom !== 'Lyon'));
  P.touche(null, { x: 1e5, z: -4e5, nom: '' }); T('plan-par', ''); check('… même là où il n’y a pas d’aéroport', pl().par.length === 1 && pl().par[0].x === 1e5 && E.lieu === null);
  T('plan-debut', 'vol'); check('« En vol » : déjà en l’air', !P.calcule().depart.piste && P.calcule().depart.y > 300); T('plan-debut', 'piste');
  T('plan-role', 'de'); const attend = E.actif; T('plan-role', 'de'); check('toucher « Départ » : le prochain aéroport touché le remplace ; retoucher : on ne fait que regarder', attend === 'de' && E.actif === '' && E.fiche === 'LFMN');
  T('plan-inverse'); check('⇄ : l’arrivée devient le départ', pl().de === 'LFPG' && pl().vers === 'LFMN'); T('plan-ferme'); check('✕ ferme la fiche', E.fiche === '' && E.lieu === null);
}
{ // un sens que le relief barre : on n’y arrive pas, on peut en partir
  const barre = B.aeroports.map(a => B.pistes(a)).reduce((s, l) => s.concat(l), []).filter(q => q.pentes && (!q.pentes[0] !== !q.pentes[1])).slice(0, 12), mal = [];
  barre.forEach(q => { const s = q.pentes[0] ? 1 : 0, id = q.id.replace(/-[^-]*$/, ''), a = B.aeroport(q.aero || id) || B.aeroports.find(u => B.pistes(u).some(w => w.id === q.id)); if (!a) return;
    p = neuf({ avion: 'cigale' }); E.actif = 'vers'; P.prend('vers', a.id); E.fiche = a.id; P.bout(q.id + '/' + q.noms[s]); const r = P.calcule();
    if (p.libre.plan.versP === q.noms[s]) mal.push(a.id + ' ' + q.noms[s]); if (r && r.destination && r.destination.piste === q.id && r.destination.sens === q.noms[s]) mal.push('posé sur ' + q.noms[s]); });
  check('un sens barré par le relief ne se choisit pas pour se poser (' + barre.length + ' pistes)', barre.length > 5 && !mal.length, mal);
}
{ // au hasard
  const vrai = Math.random, mal = [], temps = []; let alertes = 0, n = 0; Math.random = hasard;
  Object.keys(mod.AVIONS).forEach(k => { for (let i = 0; i < 12; i++) { p = neuf({ avion: k }); const t = Date.now(), ok = P.hasard(), r = P.calcule(); temps.push(Date.now() - t); n++;
    if (!ok || !r || r.refus || !r.vol || p.libre.avion !== k || p.libre.plan.de === p.libre.plan.vers) { mal.push([k, ok, r && r.refus]); continue; } [p.libre.plan.de, p.libre.plan.vers].forEach(id => { if (/^(BY|IL|IQ|LB|LY|MD|PS|RU|SY|UA)$/.test(A(id).pays)) mal.push([k, id, A(id).pays]); }); alertes += r.alertes.length ? 1 : 0; if (minDe(r) < 8 || minDe(r) > 95) mal.push([k, p.libre.plan.noms, minDe(r).toFixed(0) + ' min']); } });
  Math.random = vrai; temps.sort((a, b) => a - b);
  check('« Au hasard » : ' + n + ' vols pour les cinq avions, tous possibles, ' + alertes + ' avec une alerte (' + temps[n >> 1] + ' ms, ' + temps[n - 1] + ' ms au pire)', !mal.length && alertes <= 1, [alertes, mal]);
}

/* ============ la mission remise au simulateur ============ */
console.log('--- La mission ---');
const vues = [], laids = [], SEULS = /^(br|img|input|path|circle|hr|line|rect|use|stop|ellipse|polyline|polygon)$/;
p = neuf({ avion: 'comete', heure: 10, ciel: 'nuages', vent: 'soutenu', froid: true }); P.touche(A('LFPG'), {}); P.touche(A('LFMN'), {});
let m = mod._libre(p);
check('tout y est : avion, heure, ciel, plan recopié, navigation', m.libre && m.europe && m.id === 'libre' && m.nom === 'Paris → Nice' && /^Paris, piste\u00a0\d\d/.test(m.lieu) && m.avion === 'comete' && m.heure === 10 && m.meteo.vent.force > 0 && m.meteo.nom && !m.vrai && m.froid === true &&
  JSON.stringify(m.plan) === JSON.stringify(p.libre.plan) && m.plan !== p.libre.plan && m.navigation.vol.points.length > 1 && m.navigation.depart.piste && m.navigation.destination.piste, Object.keys(m));
{ // le ciel et le vent choisis sont ceux du vol
  const mv = (ciel, vent) => { p.libre.ciel = ciel; p.libre.vent = vent; return mod._libre(p).meteo; }, t = ['beau', 'nuages', 'couvert', 'pluie', 'orage', 'givre', 'brume'].map(c => mv(c, 'calme')), v = ['calme', 'brise', 'soutenu', 'mistral'].map(q => mv('beau', q).vent.force);
  check('le ciel choisi est celui du vol : pluie, orage, givre, brouillard ; et le vent aussi', t.map(q => q.visibilite).join() === '45000,28000,14000,7000,13000,8000,1200' && t[4].type === 'orage' && t[5].type === 'givre' && t[3].pluie > 0.5 && t[6].base < 100 && v.every((q, i) => !i || q > v[i - 1]), [t, v]);
  p.libre.ciel = 'nuages'; p.libre.vent = 'soutenu';
}
P.prend('vers', 'LFMN'); p.libre.plan.debut = 'vol'; m = mod._libre(p);
check('en vol : on est déjà en l’air, moteurs en marche', !m.navigation.refus && !m.navigation.depart.piste && isFinite(m.navigation.depart.y) && !m.froid && m.lieu === 'En route vers Nice', [m.lieu, m.navigation.depart]);
p.libre.plan.debut = 'approche'; m = mod._libre(p); const d = m.navigation.depart, q = B.piste(m.navigation.destination.piste);
check('en approche : devant la piste, dans l’axe', m.nom === 'Arrivée à Nice' && /^En approche, piste\u00a0/.test(m.lieu) && !d.piste && Math.hypot(d.x - q.a.x, d.z - q.a.z) < 40000 && d.vitesse > 40, [m.nom, m.lieu, d]);
p = neuf({ avion: 'cigale' }); E.actif = 'vers'; P.touche(A('LIRF'), {}); p.libre.plan.debut = 'approche';
check('une approche se passe de départ', !!mod._libre(p) && mod._libre(p).nom === 'Arrivée à Rome');
p = neuf({ avion: 'cigale' }); P.touche(A('LFMN'), {}); P.action('plan-prend', 'LFMN', 'vers'); const tour = mod._libre(p), boucle = (P.passePar({ x: A('LFMN').x, z: A('LFMN').z - 3e4, nom: '' }, { x: A('LFMN').x, z: A('LFMN').z - 3e4 }), mod._libre(p));
check('partir et revenir : un tour de piste, ou une boucle s’il y a une étape', tour && tour.nom === 'Tour de piste à Nice' && tour.navigation.vol.duree < 1500 && tour.navigation.depart.piste === tour.navigation.destination.piste && boucle && boucle.nom === 'Boucle depuis Nice' && boucle.navigation.vol.longueur > 6e4, [tour && tour.nom, boucle && boucle.nom, P.calcule()]);
p.libre.plan.debut = 'vol'; check('… et commencé en vol, il ne met pas le cap sur l’aéroport qu’il survole', /Déjà en l’air, au-dessus de Nice\./.test(mod._html(p, 'plan')) && !!mod._libre(p), P.calcule());
p = neuf({ avion: 'cigale', ciel: 'reelle' }); P.touche(A('LFMN'), {}); check('le vrai temps se demande au simulateur', mod._libre(p).vrai === true);
p = neuf({ avion: 'zenith' }); P.touche(A('ENEV'), {}); P.touche(A('ENLK'), {}); const non = P.calcule(), hr = mod._html(p, 'libre'), hp = mod._html(p, 'plan');
check('un avion trop grand : pas de mission, la raison, et l’avion qu’il faut', mod._libre(p) === null && /1\u202f038/.test(non.refus) && [hr, hp].every(h => /role="alert">Leknes/.test(h) && /data-c="avion" data-v="pelican">Prendre le Pélican/.test(h) && !/data-a="decoller"/.test(h)), non);
p = neuf({ avion: 'cigale' }); p.libre.plan = mod._planValide({ de: 'ZZZZ', vers: 'LFMN' }); check('un aéroport qui n’existe plus se dit, sans casser la page', /n’est plus sur la carte/.test(P.calcule().refus) && /n’est plus sur la carte/.test(mod._html(p, 'plan')) && mod._libre(p) === null);
{ // des noms entiers, courts, et qui disent où l’on va
  const suite = (t, n) => n === t || n.indexOf(t) === 0 && !/[\p{L}\d]/u.test(n.charAt(t.length)), coupes = B.aeroports.filter(a => !suite(P.court(a), B.lieu(a)) || / (de|du|des|la|le|les|sur|en|et|à)$/i.test(P.court(a))), L = B.aeroports.filter(a => a.ligne || a.genre), mal = [];
  for (let k = 0; k < 3000; k++) { const a = pige(L), b = pige(L), t = a === b ? '' : P.nom({ de: a.id, vers: b.id, noms: { de: P.court(a), vers: P.court(b) }, par: [], debut: 'piste' }), l = t.split(' → '), memes = P.court(a) === P.court(b), u = memes ? B.titre(a) : P.court(a), v = memes ? B.titre(b) : P.court(b); if (t && (l[0] === l[1] || !suite(l[0], u) || !suite(l[1], v) || t.length > 40 && !l.some(x => x.length > 18 && !/[ -]/.test(x)))) mal.push(t); }
  check('le nom d’un vol : jamais un mot coupé, quarante lettres au plus, jamais « Londres → Londres »', !coupes.length && !mal.length && /^Londres Heathrow → Londres Gatwick$/.test(P.nom({ de: 'EGLL', vers: 'EGKK', noms: { de: 'Londres', vers: 'Londres' }, par: [], debut: 'piste' })), [coupes.slice(0, 5).map(P.court), mal.slice(0, 5)]);
}
{ // aucun refus sans sortie : la grande touche mène en un appui à un vol qui part, et dit tout ce qu’elle change
  const petits = B.aeroports.filter(a => !a.ligne), grands = B.aeroports.filter(a => a.ligne), PERDU = 'X9999E9999', N = GG.sim.navigation, vrai = N.preparer, mal = [], sortes = {}, loin = []; let refus = 0, appels = 0, pire = 0, total = 0;
  const article = (n, le, les, sinon) => /^Le /.test(n) ? le + n.slice(3) : /^Les /.test(n) ? les + n.slice(4) : sinon + n, a_ = n => article(n, 'au ', 'aux ', 'à '), de_ = n => article(n, 'du ', 'des ', /^[aeiouàâéèêëîïôöùûüœæ]/i.test(n) ? 'd’' : 'de ');
  const essaie = (avion, q, quoi) => {
    p = neuf({ avion, vent: pige(['calme', 'brise', 'soutenu', 'mistral']) }); if (hasard() < 0.4) p.reglages.assistance = 'realiste'; p.libre.plan = plan(q.de, q.vers, q); if (!p.libre.plan) return '';
    ['de', 'vers'].forEach(k => { if (A(p.libre.plan[k])) p.libre.plan.noms[k] = P.court(A(p.libre.plan[k])); });
    appels = 0; const h = mod._html(p, 'plan'), r = P.calcule(), bas = h.slice(h.lastIndexOf('<div class="az-bas"')), t = /az-go(?: long)?" data-a="(libre|plan-issue|plan-hasard)"(?: data-c="avion" data-v="(\w+)")?>([^<]+)</.exec(bas); if (!r || !r.refus) { if (t) mal.push(['sans raison', t[3]]); return ''; }
    refus++; total += appels; pire = Math.max(pire, appels); const v = p.libre.plan, dit = t ? t[3].replace(/&amp;/g, '&') : ''; if (!t || (bas.match(/az-go/g) || []).length !== 1) { mal.push(['pas une touche', quoi, avion, JSON.stringify(q), r.refus]); return ''; }
    if (t[1] === 'libre') { p.libre.avion = t[2]; } else P.action(t[1]);
    const w = p.libre.plan, s = P.calcule(), apres = mod._html(p, 'plan'), sans = dit.replace(new RegExp(' en ' + mod.AVIONS[p.libre.avion].nom + '$'), '');
    if (!s || s.refus || !/data-a="decoller"/.test(apres) || !mod._libre(p)) mal.push(['refusé encore', dit, s && s.refus]);
    /* ce qui a changé, et rien d’autre, est sur la touche */
    const noms = id => [P.court(A(id)), B.titre(A(id))], deux = (f, id) => noms(id).map(f), c = ['de', 'vers', 'deP', 'versP', 'debut'].filter(k => w[k] !== v[k]), change = k => c.indexOf(k) >= 0, bouts = change('de') || change('vers'); let bon;
    if (t[1] === 'plan-hasard') bon = dit === 'Un vol au hasard' && !A(v.de) && !A(v.vers) && w.de && w.vers;
    else if (t[1] === 'libre') bon = t[2] !== avion && !c.length && w.par.length === v.par.length && /^Prendre l[ae] /.test(dit) && dit.slice(11) === mod.AVIONS[t[2]].nom;
    else if ((p.libre.avion !== avion) !== (sans !== dit)) bon = false;
    else if (!w.vers && v.vers) bon = !w.par.length && !w.deP && (deux(n => 'Autour ' + de_(n), w.de).concat(w.debut === 'vol' ? deux(n => 'Voler au-dessus ' + de_(n), w.de) : [])).indexOf(sans) >= 0;
    else if (w.debut === 'approche' && bouts) bon = deux(n => 'Se poser ' + a_(n), w.vers).indexOf(sans) >= 0 && (!change('de') || !A(v.de));
    else if (w.de && w.de === w.vers) bon = deux(n => (w.par.length ? 'Boucle depuis ' + n : 'Tour de piste ' + a_(n)), w.de).indexOf(sans) >= 0;
    else if (change('de') && change('vers')) bon = noms(w.de).some(x => noms(w.vers).some(y => sans === x + ' → ' + y || sans.indexOf(' → ') > 0 && (x + ' → ' + y).indexOf(sans.split(' → ')[0]) === 0 && y.indexOf(sans.split(' → ')[1]) === 0));
    else if (bouts) bon = deux(n => (change('de') ? 'Partir ' + de_(n) : 'Arriver ' + a_(n)), change('de') ? w.de : w.vers).some(x => x === sans || x.indexOf(sans) === 0);
    else if (change('deP') || change('versP')) bon = w.par.length === v.par.length && sans === (change('deP') && change('versP') ? 'Prendre les pistes ' + s.depart.sens + ' et ' + s.destination.sens : change('deP') ? 'Partir piste\u00a0' + s.depart.sens : 'Se poser piste\u00a0' + s.destination.sens);
    else bon = v.par.length > 0 && !w.par.length && sans === 'Y aller sans étape';
    if (!bon || !bouts && w.par.length !== v.par.length && sans !== 'Y aller sans étape' && !/^Tour/.test(sans)) mal.push(['la touche ne dit pas ce qu’elle fait', dit, avion + ' → ' + p.libre.avion, JSON.stringify(v), JSON.stringify(w)]);
    /* le grand aéroport voisin, pas un autre : à plus de 200 km, seulement si cet avion n’a rien à sa taille plus près */
    ['de', 'vers'].forEach(k => { const x = A(v[k]), y = A(w[k]); if (x && y && x !== y && !(k === 'de' && t[1] !== 'plan-issue') && Math.hypot(x.x - y.x, x.z - y.z) > 2e5) loin.push([dit, Math.round(Math.hypot(x.x - y.x, x.z - y.z) / 1000), B.pres(x.x, x.z, 1e5).filter(e => e.a.ligne && N.meilleurePiste(p.libre.avion, e.a, { de: 0, force: 0 }, B) && N.meilleurePiste(p.libre.avion, e.a, { de: 0, force: 0 }, B, { decollage: true })).length]); });
    const sorte = t[1] === 'libre' ? 'autre avion' : t[1] === 'plan-hasard' ? 'au hasard' : /^Autour|^Voler/.test(sans) ? 'autour' : /étape/.test(sans) ? 'sans étape' : /piste\u00a0|pistes /.test(sans) ? 'autre piste' : /^Se poser/.test(sans) ? 'autre arrivée' : 'autre aéroport'; sortes[sorte] = (sortes[sorte] || 0) + 1; return dit;
  };
  N.preparer = o => { appels++; return vrai(o); }; const vraiHasard = Math.random; Math.random = hasard;
  for (let n = 0; n < 420; n++) { // comme au doigt : n’importe où, une piste choisie à la main, des étapes, pas d’arrivée, une approche, un aéroport qui a disparu
    const x = pige(n % 3 ? petits : grands), y = pige(n % 2 ? petits : grands), q = { de: x.id, vers: y.id, debut: pige(['piste', 'piste', 'vol', 'approche']) }, u = hasard(), sens = e => { const l = B.pistes(e); return l.length ? pige(pige(l).noms) : ''; }; if (x === y) continue;
    if (hasard() < 0.25) q.deP = sens(x); if (hasard() < 0.25) q.versP = sens(y); if (hasard() < 0.25) q.par = [0, 1].slice(hasard() < 0.5 ? 1 : 0).map(() => { const e = pige(grands); return { aero: e.id, nom: P.court(e) }; });
    if (u < 0.12) { q.vers = ''; q.debut = 'piste'; } else if (u < 0.2) { q.de = ''; q.debut = 'approche'; } else if (u < 0.24) q.vers = x.id; else if (u < 0.27) q.de = PERDU; else if (u < 0.3) q.vers = PERDU; else if (u < 0.31) q.de = q.vers = PERDU;
    essaie(pige(Object.keys(mod.AVIONS)), q, 'hasard ' + n);
  }
  check('aucun refus sans sortie : ' + refus + ' refus, une touche à chacun, essayée ; elle dit ce qu’elle change, et le vol part (' + Object.keys(sortes).map(k => sortes[k] + ' ' + k).join(', ') + ')', !mal.length && refus > 200 && ['autre avion', 'autre piste', 'sans étape', 'autre aéroport', 'autre arrivée', 'autour', 'au hasard'].every(k => sortes[k] > 0), mal.slice(0, 5));
  check('… l’aéroport proposé est voisin : à plus de 200 km (' + loin.length + ' fois) seulement quand il n’y en a pas à moins de 100', loin.every(l => !l[2]), loin.filter(l => l[2]).slice(0, 4));
  check('… sans faire attendre : ' + (total / refus).toFixed(1) + ' vols calculés par refus, ' + pire + ' au pire', total < 9 * refus && pire <= 45, [total, refus, pire]);
  const dits = [['comete', { de: 'LFPG', vers: 'LFMD', versP: '22' }, 'Se poser piste\u00a017'], ['mistral', { de: 'LFLP', vers: 'LTAI' }, 'Partir de Genève en Comète'], ['comete', { de: 'LFMN', vers: PERDU }, 'Autour de Nice'], ['comete', { de: PERDU, vers: 'LFMN' }, 'Se poser à Nice'], ['zenith', { de: PERDU, vers: 'LFMN', debut: 'approche' }, 'Se poser à Nice'], ['cigale', { de: PERDU, vers: PERDU }, 'Un vol au hasard'], ['zenith', { de: 'ENEV', vers: 'ENLK' }, 'Prendre le Pélican']].map(c => [c[2], essaie(c[0], c[1], c[2])]);
  check('… le plus petit changement : la piste d’à côté avant un autre avion, l’avion avant l’aéroport ; et ce qui reste d’un plan dont un aéroport a disparu', dits.every(d => d[0] === d[1]) && !mal.length, [dits.filter(d => d[0] !== d[1]), mal.slice(0, 2)]);
  N.preparer = vrai; Math.random = vraiHasard;
}
{ // la Côte d’Azur en détail ne se télécharge que pour les vols qui y passent
  const vol = (de, vers, q) => { p = neuf({ avion: 'comete' }); p.libre.plan = plan(de, vers, q); return mod._libre(p); }, loin = (...q) => P.loin(vol(...q)), prep = (l, poids) => mod._html(p, 'prep', null, { su: true, occupe: false, pret: false, cible: { europe: true, avion: 'comete' }, loin: l, poids });
  check('un vol loin de la Côte d’Azur se passe de ses photos ; celui qui passe à moins de 60 km, non', loin('LFPG', 'LFLL') && loin('EGLL', 'LGAV') && loin('', 'LFPG', { debut: 'approche' }) && loin('LFPG', '') && !loin('LFPG', 'LFMN') && !loin('LFLL', 'LIRF') && !loin('LFML', 'LIMJ') && !loin('LFMN', '') && !P.loin(mod._libre(mod._vide())));
  const la = prep(true, { octets: 1e7, manquants: 1e7, postes: 3e6, vide: true }), ici = prep(false, { octets: 1.6e7, manquants: 1.6e7, postes: 3e6, vide: true }), reste = prep(true, { octets: 1e7, manquants: 2e6, postes: 1e6, vide: false }); laids.push(...moche('premier vol, loin', la), ...moche('premier vol, ici', ici), ...moche('premier vol, reste', reste)); Object.assign(mod._vue(), { poids: null, loin: false, cible: null });
  check('… et la page le dit, au bon poids, sans promettre de voler partout sans réseau', /postes de pilotage\u00a0: <b>10\u00a0Mo<\/b>/.test(la) && !/Côte d’Azur/.test(la) && /Télécharger \(10\u00a0Mo\)/.test(la) && /Côte d’Azur en détail\u00a0: <b>16\u00a0Mo/.test(ici) && /Il reste <b>2,0\u00a0Mo/.test(reste) && ![la, ici, reste].some(h => /sans Internet/.test(h)), [la, reste].map(h => h.replace(/<[^>]+>/g, ' ').slice(0, 300)));
}
/* ce que la page propose : un avion sous l’alerte (et la durée annoncée), un sur la grande touche, un avion de ligne plus rapide */
function propose(h) {
  const u = (r, k) => (r.exec(h) || [])[k || 1] || '', alerte = /data-v="(\w+)">Prendre l[ae] \S+\u00a0: ≈\u00a0([^<]+)</;
  return { alerte: u(alerte), duree: u(alerte, 2), grand: u(/az-go" data-a="libre" data-c="avion" data-v="(\w+)">Prendre l[ae] /), vite: u(/data-v="(\w+)">L[ae] \S+ le fait en /) };
}
p = neuf({ avion: 'cigale' }); P.touche(A('LFPG'), {}); P.touche(A('LFMN'), {}); const nice = propose(mod._html(p, 'plan'));
check('de Paris à Nice en petit avion, un avion de ligne est proposé : le plus petit des deux, une seule fois', [nice.alerte, nice.vite].join('') === 'comete', nice);
const TAILLES = ['cigale', 'mistral', 'pelican', 'comete', 'zenith'], MONTS = ['LFMN', 'LSGG', 'LFLB', 'LOWI', 'LSGS', 'LSZS', 'ENEV', 'ENLK', 'LFPG', 'LIRF', 'EGLC', 'LFKJ', 'LFKC', 'LEBL', 'EGLL', 'LGAV'].filter(id => A(id)), torts = [], vus = { refus: 0, alerte: 0, seule: 0, vite: 0 };
const trajets = [['mistral', 'LFLL', 'LIRF'], ['comete', 'LFPG', 'LOWI'], ['cigale', 'LFPG', 'LSGG']];       // trop loin ; un seul avion sans alerte, bien trop lent ; le premier avion de ligne a une alerte, pas le second
while (trajets.length < 90) { const t = [pige(TAILLES), pige(MONTS), pige(MONTS)]; if (t[1] !== t[2]) trajets.push(t); }
trajets.forEach(([moi, de, vers]) => {
  p = neuf(); p.libre.plan = plan(de, vers); const page = t => { p.libre.avion = t; return mod._html(p, 'plan'); }, long = o => o.r.vol.duree, tort = (oui, quoi) => { if (oui) torts.push([quoi, moi, de, vers, JSON.stringify(q)].join(' ')); };
  const lus = TAILLES.map((t, i) => { p.libre.avion = t; const r = P.calcule(); return { t, r, loin: Math.abs(i - TAILLES.indexOf(moi)), net: !r.refus && !r.alertes.length }; }), ici = lus.find(o => o.t === moi), q = propose(page(moi));
  const autres = lus.filter(o => o !== ici && !o.r.refus), nets = autres.filter(o => o.net), dit = ici.r.refus ? q.grand : q.alerte, lui = autres.find(o => o.t === dit), vite = autres.find(o => o.t === q.vite), cout = o => o.loin + long(o) / 3600;
  tort(q.vite && !(vite && long(vite) < 0.6 * long(ici) && (vite.net || !nets.some(o => TAILLES.indexOf(o.t) > 2 && long(o) < 0.6 * long(ici)))), 'pas plus vite, ou avec une alerte'); if (vite) vus.vite++;
  if (ici.net) { tort(q.grand || q.alerte, 'sans raison'); return; }
  vus[ici.r.refus ? 'refus' : dit ? 'alerte' : 'seule']++;
  tort(dit && !lui, 'il ne peut pas'); tort(dit && dit === q.vite, 'deux fois le même'); if (!lui) { tort(ici.r.refus ? autres.length : nets.some(o => long(o) < 2 * long(ici) && o.loin < 2), 'personne, alors qu’il y en a'); return; }
  tort(!lui.net && nets.length, 'un autre n’a pas d’alerte'); tort((lui.net ? nets : autres).some(o => cout(o) < cout(lui) - 0.01), 'un autre est plus proche');
  if (!ici.r.refus) { tort(!lui.net || long(lui) > 2.5 * long(ici), 'pas mieux'); tort(page(dit).indexOf('≈\u00a0' + q.duree + '<') < 0, 'pas la durée annoncée'); }
});
check('l’avion proposé fait ce vol, sans alerte s’il en est un ; nul autre n’est plus proche, une heure de vol comptant autant qu’une taille : ' + [vus.refus + ' refus', vus.alerte + ' alertes', vus.seule + ' alertes sans avion à proposer', vus.vite + ' avions plus rapides'].join(', '), !torts.length && vus.refus > 5 && vus.alerte > 2 && vus.vite > 5, torts.length ? torts : vus);
p = neuf({ avion: 'cigale' }); P.touche(A('LFMN'), {}); P.touche(A('LFKB'), {}); check('… et jamais pour un vol qui dure ce qu’il faut', !/le fait en /.test(mod._html(p, 'plan')) && minDe(P.calcule()) > 40 && minDe(P.calcule()) < 90, minDe(P.calcule()));

/* ============ les pages, dans tous leurs états ============ */
console.log('--- Les pages ---');
function moche(nom, h) {
  const t = h.replace(/<[^>]*>/g, '\n').replace(/&(amp|lt|gt|quot|#39);/g, 'e'), dits = (h.match(/(?:aria-label|placeholder|alt|title)="[^"]*"/g) || []).join('\n'), o = [], pile = [];
  if (/undefined|NaN|\[object|Infinity|\bnull\b/.test(h)) o.push('mot de machine : ' + h.match(/.{0,50}(undefined|NaN|\[object|Infinity|\bnull\b).{0,30}/)[0]);
  if (/'/.test(t + dits)) o.push('apostrophe droite : ' + (t + dits).match(/.{0,30}'.{0,30}/)[0]);
  if (/[^\u00a0\u202f\s][;:!?»](?=\s|$)/m.test(t.replace(/\d[:]\d/g, '').replace(/[?!](?=[?!])/g, '')) || / [;:!?»]|« /.test(t)) o.push('espace : ' + (t.match(/.{0,30}(?:[^\u00a0\u202f\s][;:!?»](?=\s|$)| [;:!?»]|« ).{0,20}/m) || [''])[0]);
  if (/\d{4,}(?!\d*[A-Z-])/.test(t.replace(/\b[A-Z]{2}-\d+/g, '').replace(/20\d\d/g, ''))) o.push('milliers : ' + t.match(/.{0,20}\d{4,}.{0,10}/)[0]);
  (h.match(/<\/?[a-z][a-z0-9]*[^>]*>/g) || []).forEach(b => { const n = b.match(/[a-z][a-z0-9]*/)[0]; if (SEULS.test(n) || /\/>$/.test(b)) return; if (b[1] !== '/') pile.push(n); else if (pile.pop() !== n) o.push('balises : ' + b); });
  if (pile.length) o.push('balises restées ouvertes : ' + pile);
  if (/<button(?![^>]*type="button")/.test(h)) o.push('bouton sans type');
  (h.match(/<\w+[^>]* role="(radiogroup|group|progressbar)"[^>]*>/g) || []).forEach(b => { if (!/aria-label="[^"]/.test(b)) o.push('groupe sans nom : ' + b); });
  (h.match(/<button[^>]*>.*?<\/button>/g) || []).forEach(b => { if (!/^<button[^>]*aria-label="[^"]*\p{L}/u.test(b) && !/[\p{L}\d]/u.test(b.replace(/<[^>]*>/g, ''))) o.push('bouton qui ne dit rien : ' + b); });
  vues.push(nom); return o.map(x => nom + ' : ' + x);
}
const voit = (nom, prog, onglet, etat) => { const h = mod._html(prog, onglet, null, etat); laids.push(...moche(nom, h)); return h; };
{ // avant d’avoir l’Europe
  const etats = [['', 0], ['cherche', 0], ['manque', 3.6e6], ['manque', 0], ['charge', 3.6e6], ['non', 3.6e6]];
  etats.forEach(([etat, manque]) => [null, copie(bon)].forEach(pl => { p = neuf({ plan: pl }); laBase = null; ['libre', 'plan'].forEach(o => voit('sans la base, ' + etat + ' ' + o, p, o, { europe: { etat, manque, total: etat === 'charge' ? manque : 0, recu: 1e6, part: 0.3, txt: 'Téléchargement…', erreur: 'Internet ne répond pas.' } })); }));
  p = neuf(); laBase = null; const h = mod._html(p, 'libre', null, { europe: { etat: 'manque', manque: 3.6e6 } });
  check('première visite : ce que l’on télécharge, combien, une seule fois', /data-a="eu-prend">Télécharger l’Europe<small>3,6\u00a0Mo, une seule fois<\/small>/.test(h) && !/data-a="decoller"/.test(h));
}
const cas = { vide: () => null, depart: () => P.touche(A('LFPG'), {}), vol: () => { P.touche(A('LFPG'), {}); P.touche(A('LIRF'), {}); }, arrivee: () => { E.actif = 'vers'; P.touche(A('LFMN'), {}); }, etapes: () => { P.touche(A('LFPG'), {}); P.touche(A('LIRF'), {}); P.passePar({ aero: 'LSGG', nom: 'Genève' }, A('LSGG')); P.passePar({ x: 2e5, z: -2e5, nom: '' }, { x: 2e5, z: -2e5 }); },
  approche: () => { E.actif = 'vers'; P.touche(A('LOWI'), {}); mod._assainit({}); p.libre.plan.debut = 'approche'; }, enVol: () => { P.touche(A('LFPG'), {}); P.touche(A('EGLL'), {}); p.libre.plan.debut = 'vol'; }, refus: () => { P.touche(A('LFLJ'), {}); P.touche(A('LFLP'), {}); }, lieu: () => { P.touche(A('LFPG'), {}); P.touche(null, { x: 0, z: -3e5, nom: '' }); }, mer: () => P.touche(null, { x: -1.2e6, z: -1e6, nom: '' }) };
Object.keys(cas).forEach(c => Object.keys(mod.AVIONS).forEach(k => ['metrique', 'aviation'].forEach(u => ['reelle', 'pluie'].forEach(ciel => {
  p = neuf({ avion: k, ciel }); p.reglages.unites = u === 'aviation' ? 'aviation' : p.reglages.unites; cas[c]();
  const nom = c + ' ' + k + ' ' + u + ' ' + ciel; voit(nom, p, 'plan'); voit(nom + ' (Vol libre)', p, 'libre');
}))));
[{ route: 2.3e7, routeManque: 2.1e7 }, { route: 2.3e7, routeManque: 0 }, { tient: { nom: 'Paris → Rome', part: 0.4, recu: 8e6, total: 2e7 } }, { route: 5e6, routeManque: 5e6, avis: 'Internet ne répond pas.' }].forEach((x, i) => { p = neuf(); cas.vol(); const h = voit('paysage ' + i, p, 'plan', { europe: x }); if (i < 2) check(i ? 'route déjà gardée : rien à télécharger' : 'ce que le vol téléchargera est annoncé, et peut se garder', i ? /est sur ce téléphone/.test(h) && !/à télécharger|eu-tient/.test(h) : /≈\u00a021\u00a0Mo de paysage à télécharger/.test(h) && /data-a="eu-tient"/.test(h));
  if (x.tient) check('une route que l’on garde dit laquelle', /On garde «\u00a0Paris → Rome\u00a0»\u00a0: <b>8,0\u00a0Mo<\/b> sur 20\u00a0Mo/.test(h), h.match(/On garde.{0,80}/)); });
{ // sans réseau, on ne promet pas de télécharger : on dit ce qui manquera
  const avant = Object.getOwnPropertyDescriptor(globalThis, 'navigator'); Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
  p = neuf(); cas.vol(); const h = voit('sans réseau', p, 'plan', { europe: { route: 2.3e7, routeManque: 2.1e7 } });
  if (avant) Object.defineProperty(globalThis, 'navigator', avant); else delete globalThis.navigator;
  check('sans réseau : on dit ce qui manquera, sans proposer de télécharger', /Pas de réseau\u00a0: il manque ≈\u00a021\u00a0Mo à cette route/.test(h) && !/eu-tient|à télécharger/.test(h));
  const sourd = GG.sim.charge.sourd; GG.sim.charge.sourd = () => true; p = neuf(); cas.vol(); const w = voit('Wi-Fi sans Internet', p, 'plan', { europe: { route: 2.3e7, routeManque: 2.1e7 } }); GG.sim.charge.sourd = sourd;
  check('… et de même quand le téléphone se croit en ligne, mais que rien ne répond', /Pas de réseau\u00a0: il manque/.test(w) && !/eu-tient|à télécharger/.test(w));
}
{ // le simulateur n’a pas pu partir : la raison se lit, même quand le plan du menu est refusé, vide ou inachevé
  const raison = 'Une piste de ce vol n’est plus dans la carte de l’Europe. Choisissez un autre plan de vol.', muets = [];
  Object.keys(cas).forEach(c => ['cigale', 'zenith'].forEach(k => ['libre', 'plan'].forEach(o => {
    p = neuf({ avion: k }); cas[c](); const h = voit('vol refusé, ' + c + ' ' + k + ' ' + o, p, o, { erreur: raison }), i = h.indexOf('role="alert">' + raison + '</p>'), j = h.indexOf('az-go', h.indexOf('<div class="az-bas">'));
    if (i < 0 || h.indexOf(raison, i + 99) > 0 || j > 0 && j < i || h.split('<p class="az-bas-tx').length !== 2) muets.push(c + ' ' + k + ' ' + o);
  })));
  const garde = JSON.stringify({ v: 1, quand: Date.now(), cible: { europe: true, avion: 'cigale', nom: 'Paris → Nice' }, reste: 9e4 });
  ['', 'laissé'].forEach(vol => {      // l’Europe n’est plus sur ce téléphone : la raison est dans la carte du vol à reprendre, sinon au-dessus de « Télécharger »
    if (vol) localStorage.setItem('gg-avion-vol', garde);
    p = neuf(); laBase = null; const h = voit('vol refusé, sans la base ' + vol, p, 'libre', { erreur: raison, europe: { etat: 'manque', manque: 3.6e6, erreur: '' } }), i = h.indexOf('role="alert">' + raison + '</p>'); laBase = B; localStorage.removeItem('gg-avion-vol');
    if (i < 0 || h.indexOf(raison, i + 99) > 0 || h.lastIndexOf(vol ? '<section class="az-conseil az-reprise">' : '<div class="az-bas">', i) < 0 || h.indexOf(vol ? 'data-a="reprend"' : 'data-a="eu-prend"', i) < 0 || vol && h.indexOf('</section>') < i) muets.push('sans la base ' + vol);
  });
  ['avec', 'sans'].forEach(base => {      // un autre vol attend : la raison ne se dit pas deux fois
    localStorage.setItem('gg-avion-vol', garde); p = neuf(); if (base === 'avec') cas.vol(); else laBase = null; const h = voit('vol refusé, un autre attend, ' + base + ' la base', p, 'libre', { erreur: raison }); laBase = B; localStorage.removeItem('gg-avion-vol');
    if (h.split(raison).length !== 2 || !/data-a="reprend"/.test(h)) muets.push('un autre vol attend, ' + base + ' la base');
  });
  /* la démonstration, elle, n’a pas besoin de l’Europe : sa raison à elle se lit à côté de sa touche, même si l’Europe manque, se charge ou vient d’échouer */
  [['manque', ''], ['charge', ''], ['non', 'L’Europe n’a pas pu s’ouvrir.']].forEach(([etat, erreur]) => ['', 'laissé'].forEach(vol => {
    if (vol) localStorage.setItem('gg-avion-vol', garde);
    p = neuf(); laBase = null; const h = voit('démonstration refusée ' + etat + ' ' + vol, p, 'libre', { erreur: raison, deDemo: true, europe: { etat, manque: 3.6e6, erreur } }); laBase = B; localStorage.removeItem('gg-avion-vol');
    if (h.indexOf('role="alert">' + raison + '</p><button type="button" class="az-ligne az-demo"') < 0 || h.split(raison).length !== 2 || erreur && h.indexOf(erreur) < 0) muets.push('démonstration ' + etat + ' ' + vol);
  }));
  check('un vol qui n’a pas pu partir : la raison se lit une fois, juste au-dessus de la touche, quel que soit le plan du menu', !muets.length, muets);
}
{ // ce que la page dit est ce qui arrivera
  p = neuf({ avion: 'comete' }); cas.vol(); const v = P.calcule().vol, puces = () => mod._html(p, 'plan').match(/<div class="az-puces az-chiffres">.*?<\/div>/)[0].replace(/<[^>]+>/g, ' '), t = puces(); p.reglages.unites = 'aviation'; const nm = puces();
  check('distance, durée et carburant du vol, en kilomètres ou en milles', t.indexOf(Math.round(v.longueur / 1000).toString().replace(/\B(?=(\d{3})+$)/g, '\u202f') + '\u00a0km') > 0 && /1\u00a0h\u00a0\d\d/.test(t) && t.indexOf('⛽\u00a0' + (v.consomme / 1000).toFixed(1).replace('.', ',') + '\u00a0t') > 0 && nm.indexOf(Math.round(v.longueur / 1852) + '\u00a0NM') > 0, [t, nm]);
  p = neuf({ avion: 'comete', froid: true }); cas.vol(); const froid = mod._html(p, 'plan'); p.libre.froid = false; const chaud = mod._html(p, 'plan'); p.libre.froid = true; p.libre.plan.debut = 'vol'; const vol = mod._html(p, 'plan');
  check('moteurs éteints ou en marche : la page le dit', /moteurs éteints/.test(froid) && !/en marche/.test(froid) && /en marche/.test(chaud) && !/éteints/.test(chaud) && !/éteints|en marche/.test(vol));
  p = neuf({ ciel: 'beau' }); const vents = (mod._html(p, 'libre').match(/data-c="vent"[^>]*>[^<]*/g) || []).map(t => t.replace(/.*>/, ''));
  check('le vent le plus fort s’appelle « Fort » : le mistral ne souffle qu’en Provence', vents.length === 4 && vents[3] === 'Fort', vents);
}
{ // les réglages ne promettent pas un vol libre hors ligne tant que la carte de l’Europe manque, et « Tout garder » la compte
  const la = { su: true, muet: false, manquants: 0, postes: 0, hd: 1.6e7 }, page = (base, hdManquants, manque) => { p = neuf(); laBase = base; const h = voit('hors ligne ' + !!base + ' ' + hdManquants + ' ' + manque, p, 'reglages', Object.assign({ hdManquants, europe: { manque, place: { octets: 0, plafond: 1.5e8 } } }, la)).match(/<div class="az-decor">.*?<\/div>/)[0]; laBase = B; return h; };
  const t = [page(null, 0, 3.6e6), page(null, 1.6e7, 3.6e6), page(null, 0, -1), page(B, 1.6e7, 0), page(B, 0, 0)]; la.manquants = 1.6e7; const jamais = page(null, 1.6e7, 3.6e6);
  check('« Tout garder hors ligne » compte la carte de l’Europe ; le vol libre sans réseau n’est promis que quand elle est là', /avant le vol, une seule fois\. Le vol libre demande aussi la carte de l’Europe\..*hors ligne \(36\u00a0Mo\)/.test(jamais) && /demande aussi la carte de l’Europe.*Tout garder hors ligne \(3,6\u00a0Mo\)/.test(t[0]) && /demande aussi la carte de l’Europe.*hors ligne \((19,6|20)\u00a0Mo\)/.test(t[1]) && /demande aussi la carte de l’Europe.*Tout garder hors ligne<\/button>/.test(t[2]) && /hors ligne \(16\u00a0Mo\)/.test(t[3]) && !/l’Europe/.test(t[3]) && /vol libre marchent même sans réseau/.test(t[4]) && !/<button/.test(t[4]) && !t.slice(0, 4).some(h => /même sans réseau/.test(h)), t.concat(jamais));
}
{ // un téléphone qui ne lit pas les photos les plus fines : c’est dit une fois, là où l’Europe s’obtient et là où elle se range
  const phrase = /Ce téléphone ne lit pas les photos les plus fines/g, ou = flou => { p = neuf(); laBase = null; const h = voit('invitation', p, 'libre', { europe: { etat: 'manque', manque: 3.6e6, flou } }); laBase = B; return [h, voit('place', p, 'reglages', { europe: { flou, place: { octets: 3.5e6, plafond: 1.5e8 } } })].map(t => (t.match(phrase) || []).length).join(); };
  check('un téléphone trop ancien pour les photos fines le dit, les autres non', ou(true) === '1,1' && ou(false) === '0,0', [ou(true), ou(false)]);
  p = neuf({ avion: 'comete' }); check('la croisière annoncée est celle des grands vols', /830\u00a0km\/h en croisière/.test(mod._html(p, 'libre')) && (p.libre.avion = 'zenith', /880\u00a0km\/h en croisière/.test(mod._html(p, 'libre'))) && (p.libre.avion = 'cigale', !/8[38]0\u00a0km\/h/.test(mod._html(p, 'libre'))));
}
{ // ce que dit la fiche, l’avion le fait : chaque chiffre est repris du modèle de vol sur lequel le joueur vole
  const V = GG.sim.vol, faux = [], fiches = Object.keys(mod.AVIONS).map(k => {
    const M = V.AVIONS[k], v = M.vitesses, n = M.moteur.x.length;
    const monte = y => { let m = 0; for (let w = 1.1 * v.vs1; w < 0.8 * v.vne; w += 2) m = Math.max(m, w * Math.sin(V.trimer(k, { altitude: y, vitesse: w, pente: 40 }).pente * Math.PI / 180)); return m; };
    const vrai = {
      'Croisière': () => 3.6 * (v.mmo ? 0.93 * v.mmo * V.son(V.densite(11000) / V.densite(0)) : v.croisiere), 'Approche': () => 3.6 * v.vref, 'Décrochage': () => 3.6 * v.vs0, 'Écopage': q => 3.6 * Math.max(v.ecope[0], Math.min(v.ecope[1], q / 3.6)),
      'Montée': () => (monte(300) + monte(1300)) / 2, 'Masse': () => (M.masseMax || M.masse) / 1000, 'Moteur': () => M.moteur.puissance / 735.5, 'Moteurs': () => n, 'Eau': () => M.eauMax, 'Envergure': () => M.envergure, 'Limites': () => M.charge.max,
      'Plané': () => { let m = 0; for (let w = 1.1 * v.vs1; w < 0.8 * v.vne; w++) m = Math.max(m, -1 / Math.tan(V.trimer(k, { altitude: 1500, vitesse: w, moteur: false }).pente * Math.PI / 180)); return m; }
    };
    mod.AVIONS[k].fiche.forEach(f => { const dit = typeof f[1] === 'number' ? f[1] : +f[1].replace(/[\u00a0\u202f](?=\d)/g, '').match(/\d+(,\d+)?/)[0].replace(',', '.'), d = vrai[f[0]] ? vrai[f[0]](dit) : NaN; if (!(Math.abs(dit - d) <= (f[0] === 'Montée' ? 0.08 : 0.025) * d)) faux.push(M.nom + ', ' + f[0] + ' : ' + f[1] + ', l’avion fait ' + d.toFixed(1)); });
    return mod.AVIONS[k].fiche.length;
  });
  check('les fiches disent la vérité du simulateur (' + fiches.reduce((a, b) => a + b, 0) + ' chiffres)', fiches.length === 5 && !faux.length, faux);
  const T = unites => { p = neuf({ avion: 'comete' }); p.reglages.unites = unites; const h = mod._html(p, 'libre'); return (h.match(/Montée<\/small><b>([^<]*)/) || [])[1]; };
  check('la montée se lit dans les unités du joueur', T('metrique') === '25\u00a0m/s' && T('aviation') === '4\u202f900\u00a0ft/min', [T('metrique'), T('aviation')]);
}
{ // les réglages
  p = neuf(); const R = x => voit('réglages', p, 'reglages', { europe: Object.assign({ place: null, tout: null, vide: false, avis: '' }, x) });
  const rien = R({ place: { octets: 0, fichiers: 0, plafond: 1.5e8 } }), un = R({ place: { octets: 3.5e6, fichiers: 70, plafond: 1.5e8, tout: 1.4e8, toutManquants: 1.33e8 } }), vider = R({ place: { octets: 3.5e6, plafond: 1.5e8, tout: 1.4e8, toutManquants: 1.33e8 }, vide: true }),
    entier = R({ place: { octets: 1.4e8, plafond: 1.5e8, tout: 1.4e8, toutManquants: 0 } }), enCours = R({ place: { octets: 5e7, plafond: 1.5e8 }, tout: { part: 0.3, recu: 4e7, total: 1.33e8 } }); R({}); R({ place: { octets: 5e7, plafond: 3e8 }, avis: 'Il ne reste plus assez de place.' });
  check('réglages : place occupée, plafond, « Vider » qui demande confirmation, « Garder toute l’Europe »', /Pas encore sur ce téléphone/.test(rien) && /<b>3,5\u00a0Mo<\/b> sur ce téléphone/.test(un) && /class="on"[^>]*data-v="150"/.test(un) && /data-a="eu-tout">Garder toute l’Europe \(133\u00a0Mo\)/.test(un) && /data-a="eu-vide">Vider/.test(un) &&
    /data-a="eu-vide-oui"/.test(vider) && !/data-a="eu-vide-oui"/.test(un) && /Toute l’Europe est sur ce téléphone/.test(entier) && !/data-a="eu-tout"/.test(entier) && /40\u00a0Mo<\/b> sur 133\u00a0Mo/.test(enCours) && /data-a="eu-tout-stop"/.test(enCours));
}
{ // toutes sortes d’aéroports : les plus grands, les plus petits, ceux que le relief gêne, la neige, l’herbe, et un sur cent
  const L = B.aeroports, bizarre = a => B.pistes(a).some(q => q.surface === 'neige' || q.pentes && (!q.pentes[0] || !q.pentes[1] || q.pentes[0] > 3.05)), choix = L.slice(0, 60).concat(L.slice(-60), L.filter(bizarre).slice(0, 150), L.filter((a, i) => i % 100 === 3)), manque = []; let bouts = 0, barres = 0, raides = 0;
  p = neuf({ avion: 'mistral' });
  choix.forEach(a => {
    const h = mod._html(p, 'plan', null, { page: { fiche: a.id, bout: '', lieu: null, autres: L.slice(0, 2).map(u => u.id) } }), Q = B.pistes(a), f = h.slice(h.indexOf('<section class="az-aero">'), h.indexOf('</section>', h.indexOf('<section class="az-aero">'))); laids.push(...moche('fiche ' + a.id, h));
    if (f.split('data-a="plan-bout"').length - 1 !== 2 * Q.length) manque.push(a.id + ' : ' + Q.length + ' pistes');
    Q.forEach(q => { if (f.indexOf('<b>' + String(Math.round(q.longueur)).replace(/\B(?=(\d{3})+$)/g, '\u202f') + '\u00a0m</b>') < 0) manque.push(a.id + ' : longueur ' + q.longueur); q.noms.forEach((n, s) => { const w = f.split('data-v="' + q.id + '/' + n + '"')[1] || '', t = w.slice(0, w.indexOf('</button>')), pente = q.pentes ? q.pentes[s] : 3; bouts++;
      if (pente ? !/<small>ILS/.test(t) : !/barré par le relief/.test(t)) manque.push(a.id + ' ' + n + ' : ' + t); if (!pente) barres++; else if (pente > 3.05) { raides++; if (!/ILS \d+(,\d)?°/.test(t)) manque.push(a.id + ' ' + n + ' sans sa pente'); } }); });
    ['Partir d’ici', 'Arriver ici', 'M’y poser à l’ILS'].forEach(t => { if (f.indexOf(t) < 0) manque.push(a.id + ' sans « ' + t + ' »'); });
  });
  check('la fiche d’un aéroport : chaque piste, sa longueur, un ILS à chaque bout (' + choix.length + ' aéroports, ' + bouts + ' bouts dont ' + raides + ' plus raides et ' + barres + ' barrés)', bouts > 700 && barres > 10 && raides > 50 && !manque.length, manque.slice(0, 5));
}
{ // la recherche
  p = neuf(); const cherche = t => { E.cherche = t; E.saisie = true; const h = P.trouve(); laids.push(...moche('recherche ' + t, h)); return (h.match(/data-v="[^"]*"/g) || []).map(x => x.slice(8, -1)); }, premier = t => cherche(t)[0], h0 = (cherche(''), P.trouve()), exemples = (h0.match(/data-a="plan-mot" data-v="[^"]*"/g) || []).map(x => x.slice(24, -1));
  check('une ville, un nom, un code, avec ou sans accents', premier('CDG') === 'LFPG' && premier('lirf') === 'LIRF' && premier('nice') === 'LFMN' && cherche('munchen').indexOf('EDDM') >= 0 && cherche('Athènes').indexOf('LGAV') >= 0 && cherche('londres').indexOf('EGLL') >= 0 && cherche('  heathrow ')[0] === 'EGLL', [premier('CDG'), premier('nice')]);
  check('un pays, une ville sans aéroport : on propose les plus proches', cherche('croatie').length >= 5 && cherche('croatie').every(id => A(id).pays === 'HR') && /<h3>Croatie<\/h3>/.test((cherche('croatie'), P.trouve())) && cherche('islande').some(id => /^BI/.test(id)) && cherche('monaco').slice(0, 5).indexOf('LFMN') >= 0 && /Monaco, aux alentours/.test((cherche('monaco'), P.trouve())), cherche('monaco'));
  /* écrit comme on l’entend, ou trop vite ; une région, un autre nom de pays, plusieurs mots */
  const FAUTES = 'Lisbone:LPPT|Barcelonne:LEBL|Amsterdame:EHAM|Bruxelle:EBBR|Genéve:LSGG|Marsseille:LFML|Bordaux:LFBD|Toulousse:LFBO|Strasbour:LFST|Nisse:LFMN|Nantte:LFRS|Venize:LIPZ|Florance:LIRQ|Budapeste:LHBP|Stokholm:ESSA|Coppenhague:EKCH|Helsinky:EFHK|Edimbour:EGPH|Dublain:EIDW|Séville:LEZL|Santorain:LGSR|Mikonos:LGMK|Parris:LFPG|Milant:LIMC',
    REGIONS = 'angleterre:EGLL|écosse:EGPH|bretagne:LFRB|normandie:LFRK|toscane:LIRQ|sicile:LICJ|sardaigne:LIEO|andalousie:LEZL|bavière:EDDM|hollande:EHAM|vatican:LIRF|monte-carlo:LFMN|st tropez:LFTZ|genève suisse:LSGG|moscou domodedovo:UUDD|aéroport de nice:LFMN', pas = l => l.split('|').map(x => x.split(':')).filter(x => cherche(x[0]).slice(0, 6).indexOf(x[1]) < 0).map(x => [x[0], cherche(x[0])]);
  check('un nom écrit de travers se devine, une région mène à ses aéroports', !pas(FAUTES).length && !pas(REGIONS).length && /<h3>Vouliez-vous dire Lisbonne\u00a0\?<\/h3>/.test((cherche('Lisbone'), P.trouve())), pas(FAUTES).concat(pas(REGIONS)));
  const presse = []; let touches = 0; B.aeroports.filter(a => a.ligne).slice(0, 40).forEach(a => { const t = B.titre(a); for (let n = 1; n <= t.length; n++, touches++) if (cherche(t.slice(0, n)).length && /Vouliez-vous/.test(P.trouve())) presse.push(t.slice(0, n)); });
  check('… sans jamais couper la parole à qui écrit juste (' + touches + ' touches)', !presse.length, presse);
  { const vus = []; ['corse', 'france', 'sicile', 'monaco', 'lisbone', 'nice', 'portugal'].forEach(t => { const l = cherche(t); if (new Set(l).size !== l.length) vus.push([t, l]); }); check('le même aéroport n’est jamais proposé deux fois', !vus.length, vus); }
  check('chaque exemple proposé trouve quelque chose', exemples.length >= 10 && exemples.every(t => cherche(t).length > 0), exemples);
  const drole = ['<img src=x onerror=alert(1)>', '"&\'', '\\', '(', '[a-z', '%', '\u0000', ' ', 'zzzzzz', 'a'.repeat(400), '日本', '🛩️', '__proto__', 'constructor']; let pire = 0;
  drole.concat('abcdefghijklmnopqrstuvwxyz'.split(''), ['pa', 'par', 'saint', 'le', 'de la', 'aero', 'san ']).forEach(t => { const d0 = Date.now(); cherche(t); pire = Math.max(pire, Date.now() - d0); });
  check('quoi qu’on tape, la recherche répond (' + pire + ' ms au pire)', pire < 400 && /Aucun aéroport à ce nom/.test((cherche('zzzzzz'), P.trouve())));
}
{ // des noms venus de tiers, pris pour du code
  const MAL = '<img src=x onerror=alert(1)>"&\'', garde = [B.lieu, B.titre, B.nomPays], h = []; B.lieu = B.titre = B.nomPays = () => MAL;
  p = neuf({ avion: 'comete' }); P.touche(A('LFPG'), { autres: [A('LFPO')] }); P.touche(A('LIRF'), {}); P.passePar({ aero: 'LSGG', nom: MAL }, A('LSGG')); E.fiche = 'LSGG'; E.autres = ['LFPO']; h.push(mod._html(p, 'plan'), mod._html(p, 'libre'), (E.cherche = 'paris', P.trouve()));
  p.libre.plan.debut = 'vol'; h.push(mod._html(p, 'plan')); p.libre.plan.debut = 'approche'; h.push(mod._html(p, 'plan'));
  P.touche(null, { x: 0, z: 0, nom: MAL }); h.push(mod._html(p, 'plan')); laBase = null; h.push(mod._html(p, 'libre', null, { europe: { etat: 'non', erreur: MAL } }), mod._html(p, 'libre', null, { europe: { etat: 'charge', txt: MAL } })); laBase = B;
  localStorage.setItem('gg-avion-vol', JSON.stringify({ v: 1, quand: Date.now(), cible: { europe: true, avion: 'cigale', nom: MAL }, reste: MAL })); h.push(mod._html(p, 'libre')); localStorage.removeItem('gg-avion-vol');
  [B.lieu, B.titre, B.nomPays] = garde;
  check('un nom qui ressemble à du code reste un nom (' + h.length + ' vues)', h.every(t => !/<img src=x/.test(t) && !/"&'/.test(t)) && h.filter(t => /&lt;img/.test(t)).length === h.length, h.map(t => /<img src=x/.test(t)));
}
/* ============ un vol laissé en route ============ */
{
  const vol = q => JSON.stringify(Object.assign({ v: 1, quand: Date.now() - 36e5, cible: { europe: true, avion: 'zenith', nom: 'Paris → Rome' }, reste: 412300 }, q)), voir = t => { if (t === null) localStorage.removeItem('gg-avion-vol'); else localStorage.setItem('gg-avion-vol', t); p = neuf(); const h = voit('reprise', p, 'libre'); return /data-a="reprend"/.test(h) ? h : ''; };
  const la = voir(vol()), sansReste = voir(vol({ reste: undefined }));
  check('un vol laissé en route se propose pendant deux jours', /Paris → Rome/.test(la) && /il restait 412\u00a0km/.test(la) && /data-a="oublie"/.test(la) && /un vol vous attend/.test(sansReste) && !voir(vol({ quand: Date.now() - 49 * 36e5 })) && !voir(vol({ quand: Date.now() + 9e5 })));
  /* un vol sans destination (parti de Nice, on se promène) se reprend aussi. Il n’a pas de « il restait » : la carte dit où il s’est arrêté */
  const promene = (x, z, q) => voir(vol(Object.assign({ cible: { europe: true, avion: 'comete', nom: 'Vol libre' }, reste: null, passages: [{ x: 0, z: 0 }, { x, z }] }, q))), lyon = A('LFLL'), pres = promene(lyon.x, lyon.z);
  check('un vol sans destination se reprend aussi, et dit où il est', /<b>Vol libre<\/b><p>Comète · près de Lyon<\/p>/.test(pres) && /Reprendre ce vol/.test(pres), pres.match(/az-reprise.{0,160}/));
  check('… sans position lisible, ou l’Europe pas encore dépliée, il vous attend', [promene('x', null), promene(0, 0, { passages: null }), promene(0, 0, { passages: [] }), (laBase = null, localStorage.setItem('gg-avion-vol', vol({ cible: { europe: true, avion: 'comete', nom: 'Vol libre' }, reste: null })), mod._html(p, 'libre'))].every(t => /Comète · un vol vous attend/.test(t))); laBase = B;
  check('… et jamais s’il est abîmé', [null, '', '{', 'null', '5', '[]', '{"v":1}', vol({ v: 2 }), vol({ cible: null }), vol({ cible: { avion: 'zenith' } }), vol({ cible: { europe: true, avion: 'fusee' } }), vol({ quand: 'hier' })].every(t => !voir(t)));
}
{ // la page Vol libre : l’Europe, et rien d’autre à choisir ; ce que l’on aimait de l’ancienne page y est encore
  p = neuf({ avion: 'comete' }); const la = mod._html(p, 'libre'); laBase = null; const pas = mod._html(p, 'libre', null, { europe: { etat: 'manque', manque: 3.6e6 } }); laBase = B; p.libre.avion = 'zenith'; const grand = mod._html(p, 'libre');
  check('Vol libre s’ouvre droit sur la carte d’Europe : plus de « Côte d’Azur » à choisir', [la, pas].every(h => !/data-c="(ou|depart|panne)"/.test(h) && !/Côte d’Azur/.test(h.replace(/<[^>]*>/g, ' '))) && /data-a="plan"/.test(la) && /data-a="eu-prend"/.test(pas));
  check('… « Il se pose tout seul » et la fiche de l’avion y sont', /data-a="demo".*La Comète arrive à Nice/.test(la) && /data-a="demo"/.test(pas) && /data-a="demo".*Le Zénith arrive à Nice/.test(grand) && /Sa fiche technique<\/summary><p class="az-brief">[^<]{30}/.test(la) && (la.match(/ sur 5"/g) || []).length >= 3);
  const loinDeLa = mod._libre((P.voyage(V[0]), p)); check('… et une balade de Nice à Cannes, au départ de la vraie piste', loinDeLa.nom === 'Nice → Cannes' && loinDeLa.avion === 'cigale' && !P.loin(loinDeLa), loinDeLa.nom);
  p = neuf({ casse: false, avion: 'cigale' }); P.touche(A('LFMN'), {}); const coupee = mod._libre(p).incassable; p.libre.casse = true; check('la rupture coupée part avec le vol', coupee === true && mod._libre(p).incassable === false);
  p.libre.heure = -1; const mt = mod._libre(p), n = new Date(), e = Math.abs(mt.heure - n.getHours() - n.getMinutes() / 60); check('« Maintenant » : l’heure du téléphone', mt.heure >= 0 && mt.heure < 24 && (e < 0.05 || e > 23.9), mt.heure);
}
{ // un enfant qui touche à tout : le moindre bouton des pages, un aéroport, une piste, un endroit de la carte, dans n’importe quel ordre
  const GRANDS = B.aeroports.filter(a => a.genre || a.ligne), AILLEURS = /^(plan|plan-zoom|plan-cadre|plan-efface|plan-ciel|decoller|retour|eu-.*)$/, clair = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), plaintes = []; let vols = 0, refus = 0, n = 0;
  for (let suite = 0; suite < 9; suite++) {
    p = neuf({ avion: pige(Object.keys(mod.AVIONS)), ciel: pige(['beau', 'orage', 'reelle']), vent: pige(['calme', 'brise', 'mistral']) }); p.reglages.assistance = pige(['assiste', 'realiste']); const l = p.libre, fait = [], mal = t => plaintes.push(t + ' après ' + fait.slice(-6).join(' ; '));
    for (let k = 0; k < 36; k++, n++) {
      const boutons = (mod._html(p, 'plan').match(/<button[^>]*>/g) || []).filter(t => !/ disabled/.test(t)).map(t => ['a', 'v', 'c'].map(x => clair((t.match(' data-' + x + '="([^"]*)"') || ['', ''])[1]))).filter(q => q[0] && !AILLEURS.test(q[0]));
      if (hasard() < 0.4 || !boutons.length) {
        const a = pige(hasard() < 0.7 ? GRANDS : B.aeroports), q = pige(B.pistes(a)), bout = q && hasard() < 0.25 ? q.id + '/' + pige(q.noms) : null;
        if (hasard() < 0.8) { fait.push('doigt ' + (bout || a.id)); P.touche(a, { x: a.x, z: a.z, nom: '', piste: bout, autres: B.pres(a.x, a.z, 3e4, 5).map(v => v.a), etape: null }); }
        else { fait.push('carte près de ' + a.id); P.touche(null, { x: a.x + 3e4, z: a.z, nom: '', piste: null, autres: [], etape: l.plan && l.plan.par.length && hasard() < 0.5 ? 0 : null }); }
      } else {
        const [quoi, v, c] = pige(boutons); fait.push(quoi + ' ' + v + ' ' + c);
        if (quoi === 'libre') l[c] = c === 'heure' ? +v : c === 'froid' ? v === 'oui' : v; else P.action(quoi, v, c);
      }
      const q = l.plan, r = P.calcule(), m = mod._libre(p), avant = JSON.stringify([X, E, p]), pages = ['plan', 'libre'].map(o => voit('n’importe quoi, ' + o, p, o));
      if (q && JSON.stringify(mod._planValide(copie(q))) !== JSON.stringify(q)) mal('plan qui bouge quand on le relit');
      if (!r !== !(q && (q.de || q.debut === 'approche'))) mal('plan complet sans réponse, ou le contraire');
      if (r && r.refus && (r.refus.length < 12 || /ne se calcule pas/.test(r.refus))) mal('refus : ' + r.refus);
      if (!m !== !(r && !r.refus) || m && (m.navigation !== r || !m.lieu || m.nom.length > 40)) mal('mission : ' + (m && m.nom));
      if (pages.some(h => (h.match(/data-a="decoller"/g) || []).length !== (m ? 1 : 0) || r && r.refus && h.indexOf(GG.esc(r.refus)) < 0)) mal('ce que disent les pages');
      if (JSON.stringify([X, E, p]) !== avant) mal('lire une page la change');
      if (r) { if (r.refus) refus++; else vols++; }
    }
  }
  check('on touche à tout, ' + n + ' fois : ' + vols + ' vols possibles, ' + refus + ' refus dits, jamais une impasse', vols > 60 && refus > 20 && !plaintes.length, [plaintes.length, ...plaintes.slice(0, 3)]);
}
check('chaque page, dans chaque état : pas un mot de machine, typographie, balises (' + vues.length + ' vues)', vues.length > 500 && !laids.length, [laids.length, ...new Set(laids.map(t => t.slice(0, 200)))].slice(0, 6));

/* ============ le vrai temps : à l’aéroport, jamais chez le joueur ============ */
console.log('--- Le vrai temps, les sources ---');
(async () => {
  const demandes = []; GG.sim.meteo = { reelle: o => { demandes.push(o); return Promise.resolve({ nom: 'Pluie faible', etat: 'reel', temperature: 11.4, vent: o.lieu.id === 'LOWW' ? { de: 130, force: 6, rafales: 0 } : { de: 220, force: 7, rafales: 0 }, fond: 'pluie', nuages: 0.9, base: 700, visibilite: 9000, pluie: 0.4, houle: 0.2, releve: '14\u00a0h' }); } };
  await new Promise(f => setTimeout(f, 20)); demandes.length = 0;        // ce que les essais d’avant avaient demandé
  p = neuf({ avion: 'comete', ciel: 'reelle' }); P.touche(A('EDDM'), {}); P.touche(A('LOWW'), {}); await new Promise(f => setTimeout(f, 20));
  const NAV = GG.sim.navigation, prepare = NAV.preparer, recus = []; NAV.preparer = q => { recus.push(q); return prepare(q); };
  const o = demandes[0] && demandes[0].lieu, h = mod._html(p, 'plan'); NAV.preparer = prepare;
  check('chaque bout du vol a son vent', recus.length > 0 && recus.every(q => q.vent.de === 220 && q.vent.force === 7 && q.ventArrivee && q.ventArrivee.de === 130 && q.ventArrivee.force === 6), recus.map(q => [q.vent, q.ventArrivee])); laids.length = 0; laids.push(...moche('vrai temps', h));
  check('demandé une fois à l’aéroport de départ, une fois à celui de l’arrivée, et nulle part ailleurs', demandes.map(q => q.lieu.id).join() === 'EDDM,LOWW' && Math.abs(o.lat - 48.35) < 0.05 && Math.abs(o.lon - 11.79) < 0.05 && Math.abs(o.alt - 450) < 25 && Math.abs(o.gamma) < 10 && Object.keys(o).sort().join() === 'alt,gamma,id,lat,lon,nom', demandes);
  check('il se lit sur la page, et choisit la piste face au vent', /À Munich\u00a0: pluie faible, 11\u00a0°C/.test(h) && /<br>\S+ À Vienne\u00a0: pluie faible, 11\u00a0°C<\/p>/.test(h) && !laids.length && /^26/.test(P.calcule().depart.sens) && mod._libre(p).meteo.nom === 'Pluie faible', [P.calcule().depart, laids]);
  p = neuf({ avion: 'comete', ciel: 'reelle' }); E.actif = 'vers'; p.libre.plan = plan('EGLL', 'LPMA', { debut: 'approche' }); P.passePar({ x: 0, z: 0, nom: '' }, { x: 0, z: 0 }); await new Promise(f => setTimeout(f, 20));
  check('en approche, c’est le temps de l’arrivée', demandes.length === 3 && demandes[2].lieu.id === 'LPMA', demandes.map(q => q.lieu.id));

  const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), licences = page.slice(page.indexOf('class="licences"'), page.indexOf('Tout le reste')).replace(/\s+/g, ' '), credits = mod._html(mod._vide(), 'reglages').replace(/<[^>]*>/g, '');
  const SOURCES = ['© ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium', 'CC BY 4.0', 'Copernicus DEM', '© DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018', 'l’Union européenne et l’ESA', 'OpenStreetMap', 'Overture Maps', 'ODbL', 'data/europe/base.bin', 'OurAirports', 'Natural Earth', 'domaine public'];
  const absents = SOURCES.filter(t => licences.indexOf(t) < 0).map(t => 'accueil : ' + t).concat(SOURCES.filter(t => t !== 'l’Union européenne et l’ESA' && credits.indexOf(t) < 0).map(t => 'jeu : ' + t));
  check('les sources de l’Europe sont citées à l’accueil et dans le jeu', !absents.length && /Union européenne et ESA/.test(credits), absents);
  check('et l’on dit que ces guidages ILS sont ceux du jeu', [licences, credits, mod.regles].every(t => /ILS/.test(t) && /pas (ceux|celles) de la réalité/.test(t)));
  /* l’aide suit le tableau : une touche ajoutée au pilote automatique sans un mot dans l’aide se voit ici */
  const tableau = fs.readFileSync(path.join(ROOT, 'js/sim/avion-console.js'), 'utf8'), noms = (tableau.match(/titre: '[A-ZÉ]+', nom: '[^']*'|\['[A-Z]+', '[^']*', function \(\) \{ (?:Q\.t|var [rm]) =/g) || []).map(t => t.match(/[A-ZÉ]{3,}/)[0]);
  check('l’aide explique les quatre molettes et les quatre touches du pilote automatique, le plan de vol et l’ILS', noms.sort().join() === 'ALTITUDE,APPROCHE,CAP,MONTÉE,PILOTE,REMISE,ROUTE,VITESSE' && noms.concat('plan de vol', 'ILS').every(t => mod.regles.indexOf('<strong>' + t + '</strong>') >= 0), noms.concat('plan de vol', 'ILS').filter(t => mod.regles.indexOf('<strong>' + t + '</strong>') < 0).concat(noms));
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nTout est bon. (' + ((Date.now() - T0) / 1000).toFixed(0) + ' s)');
  process.exit(failures ? 1 : 0);
})();
