/*
 * L’Europe du jeu d’avion (js/sim/europe.js, docs/EUROPE.md § 3 à 5.1) : le repère, la base relue fiche par fiche, la recherche, les familles de tuiles, le sol d’une partie
 * (continuité, pistes, eau, bord de la zone détaillée, glissement de l’origine), puis le chargeur, avec un faux réseau, un faux téléphone et une Europe miniature fabriquée ici.
 *
 *   node tests/test_europe.js            ne lit que data/europe/base.bin, data/cote-azur/ et tests/donnees/europe/ ; aucun réseau
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib');
const { monde, base, physique, octets, lis, lieux, EU, O, RACINE } = require('./aide_europe.js'), LIEUX = lieux();

let ok = 0; const rates = [], depart = performance.now();
function verifie(cond, nom, detail) {
  if (cond) { ok++; console.log('  ok   ' + nom + (detail !== undefined && detail !== '' ? '  (' + detail + ')' : '')); }
  else { rates.push(nom); console.log('  RATE ' + nom + (detail !== undefined ? '  (' + detail + ')' : '')); }
}
function titre(t) { console.log('\n--- ' + t + ' ---'); }
function proche(a, b, e) { return Math.abs(a - b) <= e; }
function quelques(l) { return l.length + (l.length ? ' : ' + l.slice(0, 5).join(', ') : ''); }
const hasard = O.hasard(20261223);

/* ================================================================== 1. repère */
titre('Le repère');
{
  const P = EU.versMonde(3, 46.5);
  verifie(proche(P.x, 700000 - 1038672, 1e-3) && proche(P.z, 6293480 - 6600000, 1e-3), 'le point d’origine du Lambert 93 (3° E, 46,5° N) tombe juste', P.x.toFixed(4) + ' ' + P.z.toFixed(4));
  let pire = 0, pireM = 0;
  for (let k = 0; k < 4000; k++) {
    const lon = -30 + 75 * hasard(), lat = 27 + 45 * hasard(), p = EU.versMonde(lon, lat), g = EU.versGeo(p.x, p.z), q = EU.versMonde(g.lon, g.lat);
    pire = Math.max(pire, Math.abs(g.lon - lon), Math.abs(g.lat - lat)); pireM = Math.max(pireM, Math.hypot(q.x - p.x, q.z - p.z));
  }
  verifie(pire < 1e-8 && pireM < 1e-3, 'aller et retour, des Canaries au cap Nord', pire.toExponential(1) + '°, ' + pireM.toExponential(1) + ' m');
  const Z = EU.versGeo(0, 0); verifie(proche(Z.lat, 43.66, 0.03) && proche(Z.lon, 7.2, 0.05), 'l’origine est à Nice', Z.lat.toFixed(4) + ' ' + Z.lon.toFixed(4));
  /* gamma : l’angle entre le nord vrai et le haut du quadrillage, retrouvé en avançant d’un rien vers le nord */
  pire = 0;
  for (let k = 0; k < 300; k++) { const lon = -25 + 65 * hasard(), lat = 30 + 40 * hasard(), a = EU.versMonde(lon, lat), b = EU.versMonde(lon, lat + 1e-4); pire = Math.max(pire, Math.abs(Math.atan2(b.x - a.x, a.z - b.z) * 180 / Math.PI + EU.gamma(lon))); }
  verifie(pire < 1e-3, 'gamma est bien la convergence des méridiens', pire.toExponential(1) + '°');
  verifie(EU.nord(0, 0) === 0 && EU.nord(-28672, 20480) === 0 && EU.nord(28673, 0) !== 0, 'nord : 0 dans la zone détaillée, et seulement là');
  verifie(EU.dansZone(28672, -20480) && !EU.dansZone(28673, 0) && !EU.dansZone(0, 20481), 'dansZone');
  verifie([[2.55, 49, 1.7], [-3.6, 40.5, 0.2], [-22.6, 64, -9], [25, 60, 9], [-21.9, 64.1, -11]].every((q) => proche(EU.declinaison(q[0], q[1]), q[2], q[2] < -10 ? 1.5 : 3)), 'déclinaison : Paris, Madrid, Reykjavik, Helsinki', [[2.55, 49], [-3.6, 40.5], [-22.6, 64], [25, 60]].map((q) => EU.declinaison(q[0], q[1]).toFixed(1)).join(' '));
}

/* ================================================================== 2. la base */
titre('La base, fiche par fiche');
const B = base();
{
  const T = JSON.parse(fs.readFileSync(path.join(RACINE, 'data/europe/europe.json'), 'utf8')), u = fs.readFileSync(path.join(RACINE, 'data/europe/base.bin'));
  verifie(u.length === T.base && (crc(u) & 65535) === T.controle && T.version === B.version, 'europe.json décrit bien base.bin', T.version + ', ' + u.length + ' octets');
  verifie([0, 7].includes(T.aeroports - B.aeroports.length) && !B.aeroport('X4808E3773') && !B.aeroport('X5134E0135') && T.familles === B.familles.n && B.aeroports.length > 7000, 'aéroports et familles : le compte y est, sans les sept terrains fermés pour de bon ou jamais confirmés', B.aeroports.length + ', ' + B.familles.n);
  verifie(B.piste('LFPG-09R-27L') && B.piste('nice-22l') === null && B.piste('nice-04r') && B.piste('LFPG-01-19') === null && B.piste('') === null && B.piste(undefined) === null && B.piste('LFPG-09R-27L') === B.pistes('LFPG').find((q) => q.id === 'LFPG-09R-27L'), 'une piste se retrouve par son identifiant, sans avoir lu son aéroport');
  const L = B.limites, ids = new Set(), pays = [], double = [], bizarre = [], dehors = [], sansNom = [], compte = [], renvoi = [], noms = [], opposes = [], caps = [], fausses = [], tailles = [], pentes = [], portees = [], hauts = [], loin = [], sur = [], raides = [], fermes = []; let nb = 0, sens = 0;
  function dedans(p) { return p.x >= L.x0 && p.x <= L.x1 && p.z >= L.z0 && p.z <= L.z1; }
  B.aeroports.forEach((a, rang) => {
    if (ids.has(a.id)) double.push(a.id); ids.add(a.id);
    if (/[^A-Z0-9-]/.test(a.id) || a.rang !== rang || B.aeroport(a.id) !== a || a.iata && !/^[A-Z]{3}$/.test(a.iata)) bizarre.push(a.id);
    if (!B.nomPays(a.pays)) pays.push(a.id); if (!a.nom || !a.ville || !B.lieu(a) || !B.titre(a)) sansNom.push(a.id); if (!dedans(a)) dehors.push(a.id);
    const l = B.pistes(a); if (!l.length || l.length !== a.n || B.pistes(a.id) !== l) compte.push(a.id);
    let ouvert = 0; nb += l.length;
    l.forEach((q) => {
      if (ids.has(q.id)) double.push(q.id); ids.add(q.id);
      if (/\//.test(q.id) || q.terrain !== a.id || B.piste(q.id) !== q || !a.zone && q.id !== a.id + '-' + q.noms.join('-')) renvoi.push(q.id);
      const n = q.noms.map((z) => (/^(0[1-9]|[12]\d|3[0-6])[LRCW]?$/.test(z) ? parseInt(z, 10) : NaN));
      if (!(n[0] > 0 && n[1] > 0)) noms.push(q.id); else if (Math.abs(n[0] - n[1]) !== 18) opposes.push(q.id);
      const dx = q.b.x - q.a.x, dz = q.b.z - q.a.z; if (!proche(q.longueur, Math.hypot(dx, dz), 0.6) || !proche(((q.cap - Math.atan2(dx, -dz) * 180 / Math.PI) % 360 + 540) % 360, 180, 0.6)) fausses.push(q.id);
      const e = ((q.cap + EU.nord((q.a.x + q.b.x) / 2, (q.a.z + q.b.z) / 2) - 10 * n[0]) % 360 + 540) % 360 - 180; if (Math.abs(e) > 25) caps.push(q.id + ' ' + e.toFixed(0) + '°');
      if (!(q.longueur > 150 && q.longueur < 6000 && q.largeur >= 5 && q.largeur <= 150 && q.avant.every((v) => v >= 0 && v < 2000) && ['dur', 'herbe', 'terre', 'neige'].includes(q.surface))) tailles.push(q.id);
      if (q.pentes) q.pentes.forEach((p, k) => { sens++; if (p && !(p >= 3 && p <= 6.5)) pentes.push(q.id + ' ' + p); if (p) { ouvert++; if (!(q.portees[k] >= 500)) portees.push(q.id); } }); else ouvert++;
      [q.a, q.b].forEach((p) => { if (!dedans(p)) dehors.push(q.id); if (!(p.y >= 1.5 && p.y < 3500)) hauts.push(q.id + ' ' + p.y); if (Math.hypot(p.x - a.x, p.z - a.z) > 8200) loin.push(q.id); if (p.y > a.sur) sur.push(q.id); });
      if (Math.abs(q.a.y - q.b.y) > 0.21 * q.longueur) raides.push(q.id);
    });
    if (!ouvert) fermes.push(a.id);
  });
  verifie(!double.length, 'identifiants uniques, aéroports et pistes confondus', quelques(double) || ids.size); verifie(!bizarre.length, 'codes et rangs en règle', quelques(bizarre));
  verifie(!pays.length && !sansNom.length, 'chacun a un nom, une ville, un pays, un lieu et un titre', quelques(pays.concat(sansNom)));
  verifie(!compte.length && nb > 9000, 'chacun a ses pistes, toujours les mêmes objets', nb + ' pistes ' + quelques(compte)); verifie(!renvoi.length, 'identifiants de piste sans « / », retrouvés par B.piste', quelques(renvoi));
  verifie(!dehors.length && !loin.length, 'aéroports et seuils dans les limites, seuils à moins de 8,2 km de leur aéroport', quelques(dehors.concat(loin)));
  verifie(!noms.length, 'noms de piste : 01 à 36, L, R, C ou W', quelques(noms)); verifie(opposes.length < 30, 'les deux noms se tournent le dos (18 de différence), à quelques fiches près', quelques(opposes));
  verifie(!fausses.length, 'cap et longueur d’accord avec les seuils', quelques(fausses)); verifie(caps.length < nb / 500, 'cap magnétique d’accord avec le nom à 25° près, à quelques relevés près', quelques(caps)); verifie(!tailles.length, 'longueurs, largeurs, seuils décalés et surfaces plausibles', quelques(tailles));
  verifie(!pentes.length && sens > 18000, 'pentes de descente : 0 (barré) ou de 3 à 6,5°', sens + ' sens, ' + quelques(pentes)); verifie(!portees.length, 'un sens ouvert a une portée d’au moins 500 m', quelques(portees)); verifie(fermes.length < 5, 'presque aucun terrain fermé des deux côtés', quelques(fermes));
  verifie(!hauts.length && !sur.length && !raides.length, 'altitudes plausibles, sous l’altitude sûre ; aucune piste à plus de 21 % de pente', quelques(hauts.concat(sur, raides)));

  /* chaque nombre est celui du fichier, à sa place */
  const F0 = O.lirePaquet(lis(path.join(RACINE, 'data/europe/base.bin'))), ecarts = [], fiches = Buffer.from(F0.atexte).toString('utf8').split('\n').map((l) => l.split('\t')[0]); let rang0 = 0, otes = 0;
  fiches.forEach((id, i) => {
    const a = B.aeroport(id); if (!a) { otes++; rang0 += F0.ap[i]; return; }
    if ((a.x + 4e6) * 4 !== F0.axh[i] * 65536 + F0.axl[i] || (a.z + 4e6) * 4 !== F0.azh[i] * 65536 + F0.azl[i] || a.sur !== 50 * F0.as[i] || a.genre !== (F0.aq[i] & 3) || a.zone !== (F0.aq[i] & 8) > 0 || a.ligne !== (F0.aq[i] & 16) > 0 || a.detail !== F0.al[i] > 0) ecarts.push(a.id);
    if (!a.zone) B.pistes(a).forEach((q, j) => {
      const k = rang0 + j, dit = [4 * (q.a.x - a.x), 4 * (q.a.z - a.z), 4 * (q.b.x - a.x), 4 * (q.b.z - a.z), q.largeur, ['dur', 'herbe', 'terre', 'neige'].indexOf(q.surface) + (q.balisee ? 8 : 0), q.avant[0], q.avant[1], Math.round(10 * q.pentes[0]), Math.round(10 * q.pentes[1]), q.portees[0] / 100, q.portees[1] / 100];
      if (dit.some((v, c) => v !== F0[['pax', 'paz', 'pbx', 'pbz', 'pl', 'ps', 'pva', 'pvb', 'pga', 'pgb', 'pta', 'ptb'][c]][k])) ecarts.push(q.id);
    });
    rang0 += F0.ap[i];
  });
  verifie(!ecarts.length && [0, 7].includes(otes) && rang0 === F0.pax.length, 'positions, seuils, largeurs, surfaces, pentes et portées : au chiffre près ceux du fichier', quelques(ecarts));

  /* deux pistes d’un même terrain qui se croisent ont la même altitude au croisement */
  let croisees = 0, ecart = 0, ou = '';
  B.aeroports.forEach((a) => {
    const l = B.pistes(a); if (a.zone) return;
    l.forEach((p, i) => l.slice(i + 1).forEach((q) => {
      const ux = (p.b.x - p.a.x) / p.longueur, uz = (p.b.z - p.a.z) / p.longueur, vx = (q.b.x - q.a.x) / q.longueur, vz = (q.b.z - q.a.z) / q.longueur, wx = q.a.x - p.a.x, wz = q.a.z - p.a.z, d = ux * vz - uz * vx; if (Math.abs(d) < 0.05) return;
      const t = (wx * vz - wz * vx) / d, u = (wx * uz - wz * ux) / d; if (t < 0 || u < 0 || t > p.longueur || u > q.longueur) return;
      const e = Math.abs(O.altPiste(p, t) - O.altPiste(q, u)); croisees++; if (e > ecart) { ecart = e; ou = p.id + ' ' + q.id; }
    }));
  });
  verifie(croisees > 700 && ecart < 0.05, 'pistes croisées : même altitude à leur rencontre', croisees + ' croisements, au pire ' + ecart.toFixed(3) + ' m, ' + ou);

  /* la zone détaillée : exactement ses cinq pistes */
  const M = JSON.parse(fs.readFileSync(path.join(RACINE, 'data/cote-azur/monde.json'), 'utf8')).pistes, F = []; Object.keys(EU.PISTES_ZONE).forEach((id) => EU.PISTES_ZONE[id].forEach((q) => F.push(q)));
  function trie(o) { return JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((r, c) => { r[c] = v[c]; return r; }, {}) : v)); }
  verifie(F.length === 5 && M.length === 5 && M.every((q) => { const f = F.find((x) => x.id === q.id), r = {}; if (!f) return false; Object.keys(f).forEach((k) => { r[k] = q[k]; }); return trie(r) === trie(f); }), 'PISTES_ZONE : les cinq pistes de data/cote-azur/monde.json, chiffre pour chiffre');
  verifie(['LFMN', 'LFMD', 'FR-0254'].every((id) => B.aeroport(id).zone && B.pistes(id).every((q) => q.terrain === id && !q.pentes)) && B.piste('nice-04r').aero === 'nice' && B.piste('LFPG-09R-27L').aero === 'LFPG', 'terrain et aero : ceux du contrat');

  /* autour d’un point */
  const P = B.aeroport('LFPG'), l = B.pres(P.x, P.z, 60000), m = B.aeroports.filter((a) => Math.hypot(a.x - P.x, a.z - P.z) <= 60000);
  verifie(l.length === m.length && l[0].a === P && l.every((e, k) => !k || e.d >= l[k - 1].d) && B.pres(P.x, P.z, 60000, 5).length === 5, 'pres : tous, du plus proche au plus loin', l.length + ' à moins de 60 km de Roissy');
  verifie(B.pistesPres(P.x, P.z, 60000, 12).length >= 12 && B.pistesPres(P.x, P.z, 60000, 12).length < 25 && B.pistesPres(P.x, P.z, 60000).length > 25 && B.pistesPres(P.x, P.z, 1, 9)[0].terrain === 'LFPG' && B.pres(3.5e6, -3.3e6, 1000).length === 0, 'pistesPres, et rien au bout du monde');
  verifie([1, 5].every((n) => B.bandesPres(P.x, P.z, 40000, n).length === 10 * B.pistesPres(P.x, P.z, 40000, 1e9).length), 'bandesPres : les mêmes, en chiffres');
  const vues = [['LFPG', 1], ['LFPG', 2], ['BINF', 3], ['BINF', 4], ['EG-0017', 5], ['EG-0017', 7]].map(([id, n]) => B.bandesPres(B.aeroport(id).x, B.aeroport(id).z, 1, n).filter((_, k) => k % 10 === 9).join('')); verifie(vues.join() === '1111,0000,1,0,1,0', 'et si la tuile est la plus fine à montrer cette piste', vues.join(' '));

  /* sommets, carte */
  const mt = EU.versMonde(6.865, 45.8326), a1 = EU.versMonde(5.9, 45.6), a2 = EU.versMonde(7.4, 45.9);
  verifie(B.sommet(mt.x, mt.z, mt.x, mt.z, 0) >= 4650 && B.sommet(mt.x, mt.z, mt.x, mt.z, 0) <= 4900 && B.sommet(a1.x, a1.z, a2.x, a2.z, 9000) >= 4650, 'sommet : le mont Blanc, seul puis au passage d’une route', B.sommet(mt.x, mt.z, mt.x, mt.z, 0) + ' m');
  const V = B.villes, R = B.reperes, dansL = (q) => { for (let k = 0; k < q.n; k++) if (q.x[k] < L.x0 - 1e5 || q.x[k] > L.x1 + 1e5 || q.z[k] < L.z0 - 1e5 || q.z[k] > L.z1 + 1e5 || !q.nom(k)) return false; return true; };
  verifie(V.n > 1000 && dansL(V) && R.n > 100 && dansL(R) && B.pays.n > 40 && B.frontieres.debut[B.frontieres.n] === B.frontieres.x.length, 'villes, repères, pays et frontières', V.n + ', ' + R.n + ', ' + B.pays.n + ', ' + B.frontieres.n);
  const appels = (q) => { const l = []; for (let k = 0; k < q.n; k++) l.push(q.nom(k)); return l; }, tous = appels(V), etranges = tous.concat(appels(R)).filter((t) => /[\/,`‘]| ou |[\u200b-\u200f\u202a-\u202e]| (Belediyesi|Merkezi|linn)$|^\s|\s$/.test(t));
  verifie(!etranges.length && ['Malmö', 'Rzeszów', 'Porto Torres', 'Sivas', 'Tallinn', 'Tartu', 'Manouba'].every((t) => tous.filter((q) => q === t).length === 1) && ['Malmö ou Malmoe', 'Résovie', 'Posthudorra', 'Sivas Belediyesi'].every((t) => tous.indexOf(t) < 0) && appels(R).indexOf('Punta La Marmora') >= 0, 'un lieu de la carte n’a qu’un nom, celui de son aéroport', etranges.slice(0, 5).join(', '));
  const place = (q, nom) => { for (let k = 0; k < q.n; k++) if (q.nom(k) === nom) return k; return -1; }, paris = place(V, 'Paris'), lyon = place(V, 'Lyon'), blanc = place(R, 'Mont Blanc'), leman = place(R, 'Lac Léman'), pp = EU.versMonde(2.35, 48.856);
  verifie(V.rang[paris] === 0 && V.capitale[paris] === 1 && V.rang[lyon] === 1 && V.capitale[lyon] === 0 && Math.hypot(V.x[paris] - pp.x, V.z[paris] - pp.z) < 5000 && R.genre[blanc] === 0 && R.rang[blanc] === 0 && proche(R.alt[blanc], 4807, 5) && Math.hypot(R.x[blanc] - mt.x, R.z[blanc] - mt.z) < 1000 && R.genre[leman] === 2 && B.nomPays('FR') === 'France' && B.nomPays('ZZ') === '', 'Paris est une capitale, Lyon non ; le mont Blanc, un sommet, à sa place ; le Léman, un lac');

  /* l’index des tuiles */
  const I = B.familles, orphelines = []; let desordre = 0, legeres = 0;
  for (let k = 0; k < I.n; k++) {
    const n = I.niveau[k], f = B.famille(n, I.i[k], I.j[k]); if (n < 10 && B.tuile(n, I.i[k], I.j[k]) !== 2) orphelines.push(n + '/' + I.i[k] + '/' + I.j[k]); if (!(f.octets > 60) || !f.etats.some((e) => e)) legeres++;
    if (k && (I.niveau[k] - I.niveau[k - 1] || I.j[k] - I.j[k - 1] || I.i[k] - I.i[k - 1]) <= 0) desordre++;
  }
  verifie(!desordre && !legeres && B.famille(3, 9999, 9999) === null && B.tuile(0, 9999, 9999) === 0, 'index des familles : rangé, sans vide'); verifie(orphelines.length <= I.n / 50, 'une famille a sa tuile mère', quelques(orphelines));
  verifie([1, 2, 3, 4].map((n) => [n % 2 - 1, (n > 2) - 1]).every((q) => B.famille(10, q[0], q[1])), 'les quatre racines sont là'); verifie(B.plusFine(mt.x, mt.z) >= 0 && B.plusFine(B.aeroport('LFPG').x, B.aeroport('LFPG').z) <= 1 && B.plusFine(-3.2e6, -3.3e6) === -1 || B.plusFine(-3.2e6, -3.3e6) >= 5, 'plusFine');
}

/* ================================================================== 3. la recherche et les noms */
titre('La recherche');
{
  const attendus = { London: 'EGLL', londres: 'EGLL', Roma: 'LIRF', Rome: 'LIRF', Firenze: 'LIRQ', München: 'EDDM', Munchen: 'EDDM', Wien: 'LOWW', Vienna: 'LOWW', Praha: 'LKPR', Lisboa: 'LPPT', Napoli: 'LIRN', Venezia: 'LIPZ', København: 'EKCH', Warszawa: 'EPWA', Athina: 'LGAV', Milano: 'LIMC', Bruxelles: 'EBBR', Köln: 'EDDK', Genève: 'LSGG', Zürich: 'LSZH',
    Moskva: 'UUEE', Göteborg: 'ESGG', Sevilla: 'LEZL', Mallorca: 'LEPA', Kraków: 'EPKK', București: 'LROP', Beograd: 'LYBE', Corfou: 'LGKR', Santorini: 'LGSR', Malte: 'LMML', Bergamo: 'LIME', Salzburg: 'LOWS', CDG: 'LFPG', lfpg: 'LFPG', 'saint-exupéry': 'LFLL', nice: 'LFMN', courchevel: 'LFLJ', innsbruck: 'LOWI', 'la mole': 'LFTZ' };
  const faux = Object.keys(attendus).filter((t) => !B.chercher(t, 3).slice(0, t === 'Moskva' ? 3 : 1).some((a) => a.id === attendus[t] || t === 'Moskva' && /^UU/.test(a.id)));
  verifie(!faux.length, Object.keys(attendus).length + ' noms usuels, de London à Santorini, mènent au bon terrain', faux.map((t) => t + ' → ' + (B.chercher(t, 1)[0] || {}).id).join(', '));
  verifie(B.chercher('').length === 0 && B.chercher('xqzw').length === 0 && B.chercher('a', 4).length === 4 && EU.simple('Đà Łódź-Ærø Straße') === 'da lodz aero strasse', 'rien, trop, et les lettres d’ailleurs');
  const t = process.hrtime.bigint(); for (let k = 0; k < 20; k++) B.chercher('saint' + 'abcdefghij'[k % 10]); verifie(true, 'une recherche', (Number(process.hrtime.bigint() - t) / 2e7).toFixed(1) + ' ms');
  const L = { LFPG: ['Paris', 'Paris Charles de Gaulle'], LFLL: ['Lyon', 'Lyon Saint-Exupéry'], LIMC: ['Milan', 'Milan Malpensa'], EBBR: ['Bruxelles', 'Bruxelles'], LFML: ['Marseille', 'Marseille Provence'], EPKK: ['Cracovie', 'Cracovie Jean-Paul II'], LGSR: ['Santorin', 'Santorin'], LLMZ: ['Bar Yehuda', 'Bar Yehuda'], EENA: ['Narva', 'Narva'], UMOO: ['Moguilev', 'Moguilev'], 'DE-0426': ['Wittstock', 'Wittstock Freyenstein'], LFMN: ['Nice', 'Nice-Côte d’Azur'],
    LFLU: ['Valence', 'Valence-Chabeuil'], LFOE: ['Évreux', 'Évreux-Fauville'], EGGW: ['Londres', 'Londres Luton'], LFRM: ['Le Mans', 'Le Mans-Arnage'], LFDP: ['Saint-Pierre-d’Oléron', 'Saint-Pierre-d’Oléron'], LSZH: ['Zurich', 'Zurich'], LKPR: ['Prague', 'Prague Václav Havel'], ENBR: ['Bergen', 'Bergen Flesland'], LEPA: ['Palma de Majorque', 'Palma de Majorque'], DAUA: ['Adrar', 'Adrar Touat'] };
  verifie(Object.keys(L).every((id) => B.lieu(B.aeroport(id)) === L[id][0] && B.titre(B.aeroport(id)) === L[id][1]), 'lieu et titre : la ville que l’on connaît, pas la commune du terrain', Object.keys(L).map((id) => B.titre(B.aeroport(id))).join(', '));
  const laids = B.aeroports.filter((a) => / \/ |, | - |  |^D’|^\s|\s$/.test(B.titre(a)) || / \/ |, | - |  |^D’|^\s|\s$/.test(B.lieu(a)) || a.pays === 'FR' && /^De [A-Z]|\bSte? [A-Z]/.test(B.titre(a))).map((a) => B.titre(a)); verifie(!laids.length, 'aucun nom ne garde la ponctuation des fiches', quelques(laids));
  const anglais = B.aeroports.filter((a) => !/^(GB|IE|IM|JE|GG|GI|MT)$/.test(a.pays) && / (Field|Private|Army|Naval|East|West|North|South|Strip|Base)$/.test(B.titre(a))).map((a) => B.titre(a)); verifie(!anglais.length && B.titre(B.aeroport('LOAN')) === 'Wiener Neustadt Est' && B.titre(B.aeroport('EGLC')).indexOf('City') > 0 && B.lieu(B.aeroport('FR-0900')) === 'Lecros', 'ni l’anglais des fiches, hors des îles Britanniques', quelques(anglais));
}

function crc(u) { let c = -1; for (let i = 0; i < u.length; i++) { c ^= u[i]; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xEDB88320 : c >>> 1; } return ~c >>> 0; }

/* ================================================================== 4. les familles de tuiles */
titre('Les familles de l’échantillon');
const CLES = [];
{
  const I = B.familles, fautes = [], n = { filles: 0, mers: 0, vides: 0, eau: 0, relief: 0 }; let octetsLus = 0, pire = 0;
  for (let k = 0; k < I.n; k++) if (octets(I.niveau[k], I.i[k], I.j[k])) CLES.push([I.niveau[k], I.i[k], I.j[k]]);
  CLES.forEach(([q, i, j]) => {
    const u = octets(q, i, j), etats = B.famille(q, i, j).etats, t0 = performance.now(), l = EU.lireFamille(u, q, i, j); octetsLus += u.byteLength; pire = Math.max(pire, performance.now() - t0);
    if (l.length !== 4) fautes.push(q + '/' + i + '/' + j + ' longueur');
    l.forEach((t, k) => {
      const cle = (q - 1) + '/' + (2 * i + (k & 1)) + '/' + (2 * j + (k >> 1)), C = 2048 * Math.pow(2, q); function faute(x) { fautes.push(cle + ' ' + x); }
      if (t === null) { n.vides++; return; } if (t === 'mer') { n.mers++; if (etats[k] !== 1) faute('mer ?'); return; }
      n.filles++; if (etats[k] !== 2 || t.cle !== cle || t.C !== C || t.x0 !== t.i * C || t.z0 !== t.j * C || t.mere !== q + '/' + i + '/' + j || t.mer !== false) faute('place');
      if (!t.relief && q > 2) faute('relief'); if (t.relief) { n.relief++; if (t.relief.points !== 65 && t.relief.points !== 129 || t.relief.v.length !== t.relief.points * t.relief.points) faute('points'); }
      if (t.eau) n.eau++; [['eau', 128, 31], ['bati', t.batiCote, 15], ['bois', 64, 7], ['champs', 64, 7]].forEach(([c, m, haut]) => { if (t[c] && (t[c].length !== m * m || t[c].some((v) => v > haut))) faute(c); });
      if (!t.octetsPhoto || !t.octetsPhoto.length || !/^image\/(avif|webp)$/.test(t.typePhoto)) faute('photo');
    });
  });
  verifie(CLES.length > 60 && !fautes.length && n.filles > 100, CLES.length + ' familles dépliées : place, relief, eau, villes, bois, champs', n.filles + ' tuiles, ' + n.mers + ' de pleine mer, ' + (octetsLus / 1e6).toFixed(2) + ' Mo ; au pire ' + pire.toFixed(0) + ' ms ' + quelques(fautes));
  const [q, i, j] = CLES[0], u = octets(q, i, j); function code(f) { try { f(); return ''; } catch (e) { return e.code; } }
  const v = u.slice(0), w = new Uint8Array(v); w.fill(0, w.length >> 1);
  verifie([() => EU.lireFamille(u.slice(0, u.byteLength - 40), q, i, j), () => EU.lireFamille(u.slice(0, 9), q, i, j), () => EU.lireFamille(new ArrayBuffer(3000), q, i, j), () => EU.lireFamille(v, q, i, j)].every((f) => code(f) === 'abime'), 'un fichier coupé, vide ou abîmé se dit « abime »');
}

/* ================================================================== 5. le sol d’une partie */
titre('Le sol');
const UN = 4096, EPS = 1e-3, mondes = LIEUX.map((l) => monde(l)), nomDe = (l) => l.aero || l.x + ',' + l.z;
/* une tuile telle qu’on la voit : sa maille, et le niveau de ses eaux, comme europe-sol.js les range pour le nuanceur */
require(path.join(RACINE, 'js/sim/europe-sol.js'));
function dessin(t) {
  const S = GG.sim.europeSol, plein = (h) => S.etendre(h, t.points, new Float32Array(16641)), s = S.serrer(plein(t.h), t.lac ? plein(t.lac) : null, new Uint32Array(16641));
  const lire = (o) => { const y = (s[o] >>> 14) * 0.025 - 500, l = s[o] & 16383; return [y, l ? y + l * 0.25 - 3600.25 : 0]; };
  return (X, Z) => {
    const u = (X - t.x0) / t.C * 128, v = (Z - t.z0) / t.C * 128, i = Math.min(127, Math.floor(u)), j = Math.min(127, Math.floor(v)), f = u - i, g = v - j, o = j * 129 + i, p = [1 - Math.max(f, g), Math.abs(f - g), Math.min(f, g)], c = [o, f > g ? o + 1 : o + 129, o + 130].map(lire);
    return [0, 1].map((k) => c[0][k] * p[0] + c[1][k] * p[1] + c[2][k] * p[2]);
  };
}
{
  let trous = 0, pasPret = 0, nb = 0, grossier = 0, folles = 0, faux = 0; const fautes = [];
  mondes.forEach((M, k) => {
    const r = LIEUX[k].r, E = M.E;
    for (let q = 0; q < 1500; q++) {
      const X = M.lieu.x + (2 * hasard() - 1) * r, Z = M.lieu.z + (2 * hasard() - 1) * r, x = X - E.origine.x, z = Z - E.origine.z, h = E.hauteur(x, z); nb++;
      if (!(h >= 0 && h < 4900)) trous++; if (!E.solPret(x, z)) pasPret++; if (!E.dedans(x, z) && E.niveau(x, z) !== B.plusFine(X, Z) && B.plusFine(X, Z) >= 0 && !(E.tuile(E.niveau(x, z), Math.floor(X / UN / 2 ** E.niveau(x, z)), Math.floor(Z / UN / 2 ** E.niveau(x, z))) || {}).mer) grossier++;
      const s = E.sol(x, z), n = E.normale(x, z); if (s.y !== h || !['mer', 'piste', 'herbe', 'foret', 'ville', 'terre', 'voie', 'eau'].includes(s.type)) folles++; if (Math.abs(Math.hypot(n.x, n.y, n.z) - 1) > 1e-6 || n.y <= 0 || n.x !== s.nx || n.z !== s.nz) faux++;
    }
  });
  verifie(!trous && !folles && !faux, nb + ' points : une hauteur, un type de sol, une normale partout', [trous, folles, faux].join(' ')); verifie(!pasPret && !grossier, 'la tuile la plus fine répond, et solPret le dit', pasPret + ' ' + grossier);

  let bornees = 0; const horsBornes = [];
  mondes.forEach((M) => CLES.forEach(([n, i, j]) => { for (let k = 0; k < 4; k++) {
    const t = M.E.tuile(n - 1, 2 * i + (k & 1), 2 * j + (k >> 1)); if (!t || t.mer) continue;
    let bas = 1e9, haut = 0; t.h.forEach((v) => { if (v < bas) bas = v; if (v > haut) haut = v; }); bornees++; if (t.mini !== Math.max(0, bas) || t.maxi !== haut) horsBornes.push(t.cle);
  } }));
  verifie(bornees > 120 && !horsBornes.length, 'mini et maxi disent ce que la tuile montre, l’eau à 0', bornees + ' tuiles' + (horsBornes.length ? ' ; ' + quelques(horsBornes) : ''));

  /* un étage sans relief à lui relit celui du niveau 2 (ici sans l’eau ni les pistes) : la même altitude aux points communs */
  const relues = { n: 0, points: 0, ecart: 0, ou: '', plis: [0, 0], nb: [0, 0] };
  CLES.filter((c) => c[0] <= 2).forEach(([n, i, j]) => EU.lireFamille(octets(n, i, j), n, i, j).forEach((t) => {
    if (!t || t === 'mer' || t.relief) return; t.eau = null;
    const f = 2 ** (2 - t.n), ai = Math.floor(t.i / f), aj = Math.floor(t.j / f), u = octets(3, Math.floor(ai / 2), Math.floor(aj / 2)); if (!u) return;
    const R = EU.lireFamille(u, 3, Math.floor(ai / 2), Math.floor(aj / 2))[(ai & 1) + 2 * (aj & 1)].relief, h = EU.finir({ bandesPres: () => [] }, t, { n: 2, i: ai, j: aj, relief: R }).h, m = (R.points - 1) / f, pas = 128 / m; relues.n++;
    for (let y = 0; y <= m; y++) for (let x = 0; x <= m; x++) { const e = Math.abs(h[y * pas * 129 + x * pas] - Math.max(0.8, R.base + R.pas * R.v[((t.j - aj * f) * m + y) * R.points + (t.i - ai * f) * m + x])); relues.points++; if (e > relues.ecart) { relues.ecart = e; relues.ou = t.cle; } }
    for (let y = 0; y <= 128; y += pas) for (let x = 1; x < 128; x++) { const q = x % pas ? 1 : 0, o = y * 129 + x; relues.nb[q]++; relues.plis[q] += Math.abs(h[o - 1] - 2 * h[o] + h[o + 1]); }
  }));
  verifie(relues.n > 12 && relues.ecart < 0.01, 'sans relief à elle, une tuile relit celui du niveau 2', relues.n + ' tuiles, ' + relues.points + ' points communs, au pire ' + relues.ecart.toFixed(4) + ' m ' + relues.ou);
  { const [a, b] = relues.plis.map((s, q) => s / relues.nb[q]); verifie(a < 6 * b, 'en courbe douce, sans facettes : le sol tourne aussi entre les anciens points', 'pli moyen ' + a.toFixed(2) + ' m dessus, ' + b.toFixed(2) + ' m entre eux'); }

  /* la normale suit la pente du sol */
  let pire = 0; mondes.slice(0, 3).forEach((M) => { for (let q = 0; q < 800; q++) { const x = M.lieu.x - M.origine.x + (hasard() - 0.5) * 6000, z = M.lieu.z - M.origine.z + (hasard() - 0.5) * 6000, n = M.normale(x, z), a = M.hauteur(x, z), dx = M.hauteur(x + 0.01, z) - a, dz = M.hauteur(x, z + 0.01) - a; pire = Math.max(pire, Math.min(Math.abs(-n.x / n.y - dx / 0.01) + Math.abs(-n.z / n.y - dz / 0.01), Math.abs(-n.x / n.y - (a - M.hauteur(x - 0.01, z)) / 0.01) + Math.abs(-n.z / n.y - (a - M.hauteur(x, z - 0.01)) / 0.01))); if (pire > 0.5) fautes.push(q); } });
  verifie(fautes.length < 12, 'la normale est celle des triangles', quelques(fautes));

  /* d’une tuile à sa voisine */
  const S = {};
  mondes.forEach((M, k) => {
    const E = M.E, r = LIEUX[k].r, O = E.origine; function bord(x, z, x2, z2) {
      if (E.dedans(x, z) || E.dedans(x2, z2)) return; const a = E.niveau(x, z), b = E.niveau(x2, z2), c = Math.min(E.distRivage(x, z), E.distRivage(x2, z2)) > 100 ? 'terre' : 'rive', e = Math.abs(E.hauteur(x, z) - E.hauteur(x2, z2)), s = S[c] = S[c] || { n: 0, som: 0, lisse: 0, max: 0, ou: '' }; s.n++; s.som += e; if (e < 1) s.lisse++; if (e > s.max) { s.max = e; s.ou = nomDe(LIEUX[k]) + ' ' + a + '/' + b; }
    }
    for (let g = Math.ceil((M.lieu.x - r) / UN) * UN; g < M.lieu.x + r; g += UN) for (let t = -r; t < r; t += 17) bord(g - EPS - O.x, M.lieu.z + t - O.z, g + EPS - O.x, M.lieu.z + t - O.z);
    for (let g = Math.ceil((M.lieu.z - r) / UN) * UN; g < M.lieu.z + r; g += UN) for (let t = -r; t < r; t += 17) bord(M.lieu.x + t - O.x, g - EPS - O.z, M.lieu.x + t - O.x, g + EPS - O.z);
  });
  verifie(S.terre.n > 9000 && S.terre.max < 1 && S.terre.som / S.terre.n < 0.002, 'le sol est continu d’une tuile à l’autre, au même niveau ou non', S.terre.n + ' points, ' + (S.terre.som / S.terre.n).toFixed(4) + ' m en moyenne, au pire ' + S.terre.max.toFixed(2) + ' m ' + S.terre.ou);
  verifie(S.rive.lisse / S.rive.n > 0.9, 'au bord de l’eau aussi, sauf où un étage voit la falaise et l’autre la mer', S.rive.n + ' points, ' + (100 * S.rive.lisse / S.rive.n).toFixed(1) + ' % à moins d’un mètre, au pire ' + S.rive.max.toFixed(1) + ' m ' + S.rive.ou);

  /* les pistes */
  let bandes = 0, ecart = 0, ou = '', cote = 0, ouCote = ''; const types = [];
  mondes.forEach((M, k) => {
    const E = M.E; M.pistes.filter((p) => !p.zone && !E.dedans(p.a.x, p.a.z) && Math.hypot(p.a.x + E.origine.x - M.lieu.x, p.a.z + E.origine.z - M.lieu.z) < LIEUX[k].r).forEach((p) => {
      const ux = (p.b.x - p.a.x) / p.longueur, uz = (p.b.z - p.a.z) / p.longueur; bandes++;
      for (let t = 0.5 - p.avant[0]; t < p.longueur + p.avant[1]; t += 7) {
        [-0.49, 0, 0.49].forEach((s) => { const x = p.a.x + ux * t - uz * s * p.largeur, z = p.a.z + uz * t + ux * s * p.largeur, e = Math.abs(E.hauteur(x, z) - O.altPiste(p, t)); if (e > ecart) { ecart = e; ou = p.id + ' ' + (t | 0); } const q = E.sol(x, z); if (q.type !== 'piste' || !q.piste || q.surface !== B.piste(q.piste).surface) types.push(p.id); });
        [-1, 1].forEach((c) => { const s = c * (p.largeur / 2 + 60), x = p.a.x + ux * t - uz * s, z = p.a.z + uz * t + ux * s; if (E.distRivage(x, z) < 60 || E.sol(x, z).type === 'piste') return; const e = Math.abs(E.hauteur(x, z) - O.altPiste(p, t)); if (e > cote) { cote = e; ouCote = p.id + ' ' + (t | 0); } });
      }
    });
  });
  verifie(bandes >= 9 && ecart < 0.02 && !types.length, 'les pistes : la chaussée est exactement à l’altitude de sa piste, et le sol le sait', bandes + ' pistes, au pire ' + ecart.toFixed(4) + ' m ' + ou + ' ' + quelques(types));
  verifie(cote < 1.5, 'autour, le sol reste à leur hauteur : à 60 m du bord', 'au pire ' + cote.toFixed(2) + ' m ' + ouCote);

  /* une piste gagnée sur l’eau a son remblai : la même tuile de Roissy, toute en eau */
  const p = B.pistes('LFPG')[0], X0 = (p.a.x + p.b.x) / 2, Z0 = (p.a.z + p.b.z) / 2, ti = Math.floor(X0 / UN), tj = Math.floor(Z0 / UN), noyee = EU.lireFamille(octets(1, ti >> 1, tj >> 1), 1, ti >> 1, tj >> 1)[(ti & 1) + 2 * (tj & 1)], quai = EU.creer({ base: B, physique: physique(), detail: null }), secs = [0, 0, 0];
  noyee.eau = new Uint8Array(16384); noyee.relief = null; quai.poser(EU.finir(B, noyee, null)); const ux = (p.b.x - p.a.x) / p.longueur, uz = (p.b.z - p.a.z) / p.longueur;
  for (let q = -40; q <= 40; q++) [0, p.largeur / 2 + 20, p.largeur / 2 + 200].forEach((s, k) => { const x = X0 + ux * q * 10 - uz * s, z = Z0 + uz * q * 10 + ux * s; if (Math.floor(x / UN) !== ti || Math.floor(z / UN) !== tj) return; const autre = B.bandesPres(x, z, 9000).length && quai.piste(x, z, 100); secs[k] += k < 2 ? (quai.distRivage(x, z) > 0 && quai.sol(x, z).type !== 'mer' ? 0 : 1) : (autre || quai.distRivage(x, z) < 0 && quai.sol(x, z).type === 'mer' ? 0 : 1); });
  verifie(secs.join() === '0,0,0', 'une piste gagnée sur l’eau : au sec avec ses abords, l’eau plus loin', secs.join(' '));
  /* et celles que rien de plus fin ne montre : au fond d’un fjord, sur un îlot, au bord d’une lagune, des mailles de 256 à 1 024 m. La même tuile toute en eau, à zéro, puis en lac douze mètres au-dessus d’elles */
  const larges = { n: 0, eau: 0, vide: 0, dessus: 0, niveaux: [] };
  ['BINF', 'DK-0039', 'EG-0017'].forEach((id) => [0, 12].forEach((haut) => {
    const p = B.pistes(id)[0], lg = p.longueur, ux = (p.b.x - p.a.x) / lg, uz = (p.b.z - p.a.z) / lg, n = B.plusFine((p.a.x + p.b.x) / 2, (p.a.z + p.b.z) / 2), C = UN << n, i = Math.floor((p.a.x + p.b.x) / 2 / C), j = Math.floor((p.a.z + p.b.z) / 2 / C), E = EU.creer({ base: B, physique: physique(), detail: null, origine: { x: i * C, z: j * C } });
    const t = EU.finir(B, { cle: n + '/' + i + '/' + j, n, i, j, C, x0: i * C, z0: j * C, mer: false, mere: n + 1 + '/' + (i >> 1) + '/' + (j >> 1), eau: new Uint8Array(16384), relief: { points: 129, base: haut && Math.ceil(p.a.y) + haut, pas: 1, v: new Uint16Array(16641) } }, null); E.poser(t); if (!haut) larges.niveaux.push(n);
    const plan = Float32Array.from(t.h, (y, k) => (t.lac && t.lac[k] === t.lac[k] ? t.lac[k] : y > 0 && ![-130, -129, -1, 1, 129, 130].some((d) => t.h[k + d] <= 0) ? y : 0));          // le niveau de l’eau aux sommets, comme le nuanceur le reçoit
    const lit = (T, x, z) => { const u = x / t.pas, v = z / t.pas, a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, o = b * 129 + a; return f > g ? T[o] + (T[o + 1] - T[o]) * f + (T[o + 130] - T[o + 1]) * g : T[o] + (T[o + 129] - T[o]) * g + (T[o + 130] - T[o + 129]) * f; };
    for (let s = 1; s < lg; s += 5) [-0.49, 0, 0.49].forEach((e) => {
      const x = p.a.x + ux * s - uz * e * p.largeur - i * C, z = p.a.z + uz * s + ux * e * p.largeur - j * C, d = lit(t.h, x, z) - O.altPiste(p, s); if (x < 0 || z < 0 || x >= C || z >= C) return;
      larges.n++; if (!(E.distRivage(x, z) > 0)) larges.eau++; larges.vide = Math.max(larges.vide, -d); larges.dessus = Math.max(larges.dessus, d, lit(plan, x, z) - O.altPiste(p, s));
    });
  }));
  verifie(larges.niveaux.join() === '3,4,5' && larges.n > 3000 && !larges.eau, 'une piste que seule une tuile large montre a son remblai aussi : pas d’eau sous elle', larges.n + ' points, dont ' + larges.eau + ' dans l’eau');
  verifie(larges.vide < 0.02 && larges.dessus < 0.02, 'elle n’y est ni en l’air, ni sous le sol, ni sous un lac plus haut qu’elle', 'au pire ' + larges.vide.toFixed(2) + ' m de vide, ' + larges.dessus.toFixed(2) + ' m par-dessus');
  { const [eau, sol] = [3, 5].map((n) => { const C = UN << n, i = Math.floor(X0 / C), j = Math.floor(Z0 / C), u = Math.round((X0 / C - i) * 128), v = Math.round((Z0 / C - j) * 128), t = EU.finir(B, { cle: n + '/' + i + '/' + j, n, i, j, C, x0: i * C, z0: j * C, mer: false, mere: n + 1 + '/' + (i >> 1) + '/' + (j >> 1), eau: n < 5 ? new Uint8Array(16384) : null, relief: { points: 129, base: 1, pas: 1, v: new Uint16Array(16641) } }, null); return n < 5 ? t.eau[Math.min(127, v) * 128 + Math.min(127, u)] : t.h[v * 129 + u]; });
    verifie(eau === 0 && sol === 1, 'où plus fin existe, la carte et le relief vus de loin ne changent pas : Roissy, toute en eau, puis au ras du sol', eau + ' ' + sol); }
}
{
  /* l’eau, les villes, les bois, le climat */
  const de = (id) => mondes[LIEUX.findIndex((l) => l.aero === id)];
  function moyenne(M, r, f) { let s = 0; for (let k = 0; k < 900; k++) s += f(M, M.lieu.x - M.origine.x + ((k % 30) / 15 - 1) * r, M.lieu.z - M.origine.z + (Math.floor(k / 30) / 15 - 1) * r); return s / 900; }
  let haute = 0, nMer = 0, autres = 0; [de('LPMA'), de('LGSR')].forEach((M) => { for (let k = 0; k < 20000; k++) { const x = M.lieu.x - M.origine.x + (hasard() - 0.5) * 8000, z = M.lieu.z - M.origine.z + (hasard() - 0.5) * 8000; if (M.distRivage(x, z) < -30 && !M.E.piste(x, z, 200)) { nMer++; if (M.hauteur(x, z) > 0) haute++; if (M.sol(x, z).type !== 'mer') autres++; } } });
  verifie(nMer > 10000 && haute < nMer / 1000 && !autres, 'la mer est à zéro, jusqu’au pied des falaises', nMer + ' points, dont ' + haute + ' plus hauts');
  const lac = de('LSGG'), g = EU.versMonde(6.2, 46.27), niveaux = []; lac.poser(g.x, g.z, 3000); for (let k = 0; k < 200; k++) niveaux.push(lac.hauteur(g.x - lac.origine.x + (hasard() - 0.5) * 800, g.z - lac.origine.z + (hasard() - 0.5) * 800));
  verifie(Math.max(...niveaux) - Math.min(...niveaux) < 4 && Math.min(...niveaux) > 340 && Math.max(...niveaux) < 400, 'le Léman est plat, et à son altitude', Math.min(...niveaux).toFixed(1) + ' à ' + Math.max(...niveaux).toFixed(1) + ' m');
  let mouilles = 0, creux = 0; for (let k = 0; k < 20000; k++) { const x = g.x - lac.origine.x + (hasard() - 0.5) * 9000, z = g.z - lac.origine.z + (hasard() - 0.5) * 9000; if (lac.distRivage(x, z) > -5) continue; mouilles++; const y = lac.hauteur(x, z); if (y < 366 || y > 376) creux++; } verifie(mouilles > 5000 && !creux, 'et le reste jusqu’à ses rives', mouilles + ' points, ' + creux + ' plus bas ou plus hauts');
  const ville = moyenne(de('LFPG'), 3800, (m, x, z) => m.densiteVille(x, z)), mont = moyenne(de('LFLJ'), 3800, (m, x, z) => m.densiteVille(x, z)); verifie(ville > 0.1 && ville < 0.9 && mont < ville / 2, 'densité de ville : autour de Roissy, à Courchevel', ville.toFixed(2) + ' ' + mont.toFixed(2));
  let saut = 0, relief = 0; { const m = de('LFPG'), x0 = Math.floor(m.lieu.x) - m.origine.x, z0 = m.lieu.z - m.origine.z; for (let k = -3000; k < 3000; k++) { if (!((Math.floor(m.lieu.x) + k + 1) % UN)) continue; const a = m.densiteVille(x0 + k, z0 + 700), b = m.densiteVille(x0 + k + 1, z0 + 700); saut = Math.max(saut, Math.abs(a - b)); relief += Math.abs(a - b); } } verifie(saut < 0.03 && relief > 1, 'elle passe en douceur d’une case de sa tuile à l’autre', 'au plus ' + saut.toFixed(3) + ' par mètre');
  const bois = [0, 0, 0, 0]; let couvert = 0; moyenne(de('LOWI'), 4800, (m, x, z) => { const v = m.vegetation(x, z); couvert += (v & 63) / 63 / 900; if (v & 63) bois[v >> 6]++; if (v > 255 || v < 0) couvert = 99; return 0; });
  verifie(couvert > 0.15 && couvert < 0.9 && bois[1] > bois[0] && !bois[2], 'forêts d’Innsbruck : surtout des conifères', couvert.toFixed(2) + ' ' + bois.join(' '));
  const nu = EU.creer({ base: B, physique: physique(), detail: null }), clim = (lon, lat) => { const P = EU.versMonde(lon, lat); return nu.climat(P.x, P.z); }, c = [[5.4, 43.1], [18, 39], [2.3, 48.8], [13, 55.6], [18.9, 69.6]].map((q) => clim(q[0], q[1]));
  verifie(c.every((v, k) => v >= 0 && v <= 1 && (k < 2 || v > c[k - 1])) && c[0] < 0.1 && c[4] > 0.95 && de('LFLJ').climat(de('LFLJ').lieu.x - de('LFLJ').origine.x, de('LFLJ').lieu.z - de('LFLJ').origine.z) > 0.6, 'climat : Marseille, le Salento, Paris, Malmö, Tromsø, et Courchevel plus haut que Paris', c.map((v) => v.toFixed(2)).join(' '));
  verifie(nu.hauteur(-2e6, -1e6) === 0 && !nu.solPret(-2e6, -1e6) && nu.niveau(-2e6, -1e6) === -1 && nu.couleurSol(-2e6, -1e6) === -1 && nu.distRivage(-2e6, -1e6) === -254, 'sans aucune tuile : rien, et solPret le dit');

  /* la zone détaillée : au bit près la même */
  const M = monde({ x: 0, z: 0 }), ph = M.ph; let diff = 0; const s1 = {}, s2 = {}, a1 = { x: 0, y: 0, z: 0 }, a2 = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < 20000; k++) {
    const x = (2 * hasard() - 1) * 28671, z = (2 * hasard() - 1) * 20479, y = ph.hauteur(x, z);
    if (M.hauteur(x, z) !== y || M.distRivage(x, z) !== ph.distRivage(x, z) || M.densiteVille(x, z) !== ph.densiteVille(x, z) || M.vegetation(x, z) !== ph.vegetation(x, z) || !M.solPret(x, z)) diff++;
    ph.sol(x, z, s1); M.sol(x, z, s2); if (s1.y !== s2.y || s1.type !== s2.type || s1.piste !== s2.piste || s1.nx !== s2.nx || s1.nz !== s2.nz) diff++;
    if (k % 10 === 0 && Math.abs(x) < 27000 && Math.abs(z) < 18800) { M.vent(x, y + 200, z, k / 7, a2); ph.vent(x, y + 200, z, k / 7, a1); if (a1.x !== a2.x || a1.y !== a2.y || a1.z !== a2.z) diff++; }
  }
  verifie(!diff && M.origine.x === 0 && M.origine.z === 0, 'la zone détaillée est inchangée : hauteur, sol, normale, rivage, ville, arbres, vent', '20 000 points');
  /* son bord : pas de marche, et pas de fossé derrière */
  let marche = 0, nb = 0; mondes.slice(-2).forEach((m, k) => {
    const L = LIEUX[LIEUX.length - 2 + k]; for (let t = -L.r; t < L.r; t += 5) [[L.x, L.z + t, 1, 0], [L.x + t, L.z, 0, 1]].forEach((q) => { if (Math.abs(q[0]) > 28672 || Math.abs(q[1]) > 20480 || q[2] && Math.abs(q[0]) !== 28672 || q[3] && Math.abs(q[1]) !== 20480) return; nb++; marche = Math.max(marche, Math.abs(m.hauteur(q[0] - q[2] * EPS, q[1] - q[3] * EPS) - m.hauteur(q[0] + q[2] * EPS, q[1] + q[3] * EPS))); });
  });
  verifie(nb > 2000 && marche < 0.02, 'le bord de la zone se passe sans marche', nb + ' points, au pire ' + marche.toFixed(4) + ' m');
  { /* la tuile n’a qu’un sommet tous les 128 m : elle ne dessine pas les plis de la zone. Passé 24 m, on marche donc sur elle, telle qu’on la voit */
    let pire = 0, n = 0, plis = 0; mondes.slice(-2).forEach((m, k) => {
      const L = LIEUX[LIEUX.length - 2 + k], vus = new Map(), o = m.origine;
      for (let t = -L.r; t < L.r; t += 2) { const d = 24 + 104 * hasard(); [[L.x + Math.sign(L.x) * d, L.z + t, L.x, L.z + t], [L.x + t, L.z - d, L.x + t, L.z]].forEach(([X, Z, bx, bz], cote) => {
        if (cote ? L.z !== -20480 || Math.abs(X) > 28672 : Math.abs(Z) > 20480) return;
        const q = m.E.niveau(X - o.x, Z - o.z), C = UN * 2 ** q, t = q < 0 ? null : m.E.tuile(q, Math.floor(X / C), Math.floor(Z / C)); if (!t || t.mer) return;
        if (!vus.has(t.cle)) vus.set(t.cle, dessin(t)); const vu = vus.get(t.cle); n++;
        if (Math.abs(m.ph.hauteur(bx, bz) - Math.max(...vu(bx, bz))) > 3) plis++; pire = Math.max(pire, Math.abs(m.hauteur(X - o.x, Z - o.z) - Math.max(...vu(X, Z)))); }); }
    });
    verifie(n > 3000 && plis > 300 && pire < 0.3, 'passé 24 m du bord de la zone, on marche sur la tuile telle qu’on la voit', n + ' points, au pire ' + pire.toFixed(2) + ' m ; au bord même, ' + plis + ' plis de plus de 3 m'); }
  { /* un lac inventé, à 600 m d’altitude, touche la zone : sa surface aussi la rejoint, et s’en sépare sur 3 km */
    const E = EU.creer({ base: B, physique: ph, detail: null }), lac = { cle: '0/7/0', n: 0, i: 7, j: 0, C: UN, x0: 28672, z0: 0, mer: false, mere: '1/3/0', eau: new Uint8Array(16384), relief: { points: 129, base: 600, pas: 1, v: new Uint16Array(16641) } }; E.poser(EU.finir(B, lac, null)); let pire = 0, loin = 0;
    for (let z = 100; z < 4000; z += 50) { pire = Math.max(pire, Math.abs(E.hauteur(28672 + 200, z) - ph.hauteur(28672, z) - (600 - ph.hauteur(28672, z)) * O.lisse(0, 3000, 200))); loin = Math.max(loin, Math.abs(E.hauteur(28672 + 3100, z) - 600)); }
    verifie(pire < 2 && loin < 1e-3 && E.sol(28672 + 2000, 2000).type === 'mer', 'un lac au bord de la zone la rejoint aussi', 'au pire ' + pire.toFixed(2) + ' m'); }
  { /* des pistes en pente, seules ou qui se croisent, sur un relief inventé de chaque sorte de maille */
    const terrains = B.aeroports.filter((a) => !a.zone && B.pistes(a).some((p, k, l) => l.some((q) => q !== p && Math.abs(p.a.y - p.b.y) / p.longueur + Math.abs(q.a.y - q.b.y) / q.longueur > 0.03 && dehors(p, (q.a.x + q.b.x) / 2, (q.a.z + q.b.z) / 2) < 100))), seuls = B.aeroports.filter((a) => !a.zone && B.pistes(a).length === 1 && Math.abs(B.pistes(a)[0].a.y - B.pistes(a)[0].b.y) > 20); let nb = 0, faux = 0, marche = 0, pire = '';
    function dehors(p, X, Z) { const dx = p.b.x - p.a.x, dz = p.b.z - p.a.z, L = Math.hypot(dx, dz), t = ((X - p.a.x) * dx + (Z - p.a.z) * dz) / L; dehors.t = t; return Math.max(Math.abs((Z - p.a.z) * dx - (X - p.a.x) * dz) / L - p.largeur / 2, -(p.avant[0] || 0) - t, t - L - (p.avant[1] || 0)); }
    for (let k = 0; k < 60; k++) {
      const n = [1, 3, 6][k % 3], l = k % 6 === 5 ? seuls : terrains, a = l[Math.floor(k * l.length / 60)], C = UN << n, P = B.pistes(a), E = EU.creer({ base: B, physique: ph, detail: null, origine: { x: Math.round(a.x / UN) * UN, z: Math.round(a.z / UN) * UN } }), bas = Math.floor(Math.min(...P.map((p) => Math.min(p.a.y, p.b.y)))) - 3;
      for (let i = Math.floor((a.x - 3000) / C); i <= (a.x + 3000) / C; i++) for (let j = Math.floor((a.z - 3000) / C); j <= (a.z + 3000) / C; j++) E.poser(EU.finir(B, { cle: n + '/' + i + '/' + j, n, i, j, C, x0: i * C, z0: j * C, mer: false, mere: n + 1 + '/' + (i >> 1) + '/' + (j >> 1), eau: null, relief: { points: 129, base: Math.max(1, bas), pas: 1, v: new Uint16Array(16641).map((_, q) => q * 7 % 11) } }, null));
      P.forEach((p) => { const L = Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z), ux = (p.b.x - p.a.x) / L, uz = (p.b.z - p.a.z) / L; let avant = null;
        for (const e of [-0.49, 0, 0.35]) for (let s = 1, y0 = null; s < L; s += 3) { const X = p.a.x + ux * s - uz * e * p.largeur, Z = p.a.z + uz * s + ux * e * p.largeur, y = E.hauteur(X - E.origine.x, Z - E.origine.z), l = [O.altPiste(p, s)]; P.forEach((q) => { if (q !== p && dehors(q, X, Z) < 40) l.push(O.altPiste(q, dehors.t)); });
          nb++; if (!(y > Math.min(...l) - 0.03 && y < Math.max(...l) + 0.03)) { faux++; pire = pire || p.id + ' ' + n + ' ' + s; } if (y0 !== null) marche = Math.max(marche, Math.abs(y - y0) - 3 * Math.abs(p.a.y - p.b.y) / L); y0 = y; } });
    }
    verifie(terrains.length > 30 && nb > 20000 && !faux && marche < 0.4, 'pistes en pente, seules ou qui se croisent, sur des mailles fines ou très larges : chaque chaussée garde son altitude, sans marche de l’une à l’autre', terrains.length + ' terrains, ' + nb + ' points, ' + faux + ' faux ' + pire + ', au plus ' + marche.toFixed(2) + ' m de plus que la pente en trois mètres'); }
  { /* la roue qui passe d’une piste en pente à celle qui la croise n’y trouve pas de marche, si petite soit-elle : on roule tous les quarts de mètre, dans l’axe et de part et d’autre */
    let pire = 0, ou = '', nb = 0;
    for (const id of ['LFTP', 'FR-0830', 'GB-0783', 'LGRD', 'GB-0018', 'FR-1010']) {
      const a = B.aeroport(id), C = UN << 1, P = B.pistes(a), E = EU.creer({ base: B, physique: ph, detail: null, origine: { x: Math.round(a.x / UN) * UN, z: Math.round(a.z / UN) * UN } }), bas = Math.floor(Math.min(...P.map((p) => Math.min(p.a.y, p.b.y)))) - 3;
      for (let i = Math.floor((a.x - 3000) / C); i <= (a.x + 3000) / C; i++) for (let j = Math.floor((a.z - 3000) / C); j <= (a.z + 3000) / C; j++) E.poser(EU.finir(B, { cle: '1/' + i + '/' + j, n: 1, i, j, C, x0: i * C, z0: j * C, mer: false, mere: '2/' + (i >> 1) + '/' + (j >> 1), eau: null, relief: { points: 129, base: Math.max(1, bas), pas: 1, v: new Uint16Array(16641).map((_, q) => q * 7 % 11) } }, null));
      P.forEach((p) => { const L = Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z), ux = (p.b.x - p.a.x) / L, uz = (p.b.z - p.a.z) / L, pente = Math.abs(p.b.y - p.a.y) / L; for (const e of [-0.25, 0, 0.25]) for (let s = 0, y0 = null; s <= L; s += 0.25) { const y = E.hauteur(p.a.x + ux * s - uz * e * p.largeur - E.origine.x, p.a.z + uz * s + ux * e * p.largeur - E.origine.z); nb++; if (y0 !== null && Math.abs(y - y0) - pente / 4 > pire) { pire = Math.abs(y - y0) - pente / 4; ou = p.id + ' à ' + s + ' m'; } y0 = y; } });
    }
    verifie(nb > 40000 && pire < 0.025, 'une roue passe d’une piste à celle qui la croise sans marche', nb + ' points, au pire ' + (100 * pire).toFixed(1) + ' cm en un quart de mètre, ' + ou); }
  { /* l’eau telle qu’on la voit : un fleuve étroit, qui ne laisse qu’un creux dans la carte de l’eau ; un lac dont la carte déborde sur la falaise */
    const E = EU.creer({ base: B, physique: ph, detail: null }), creux = new Uint8Array(16384), trou = new Uint8Array(16384), lac = new Uint8Array(16384), falaise = new Uint16Array(16641), axe = (x, z) => 0.8 * x + 0.6 * z - 2800;
    for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) { creux[j * 128 + i] = Math.min(31, 17 + Math.round(Math.abs(axe(i * 32 + 16, j * 32 + 16)) / 8)); trou[j * 128 + i] = Math.min(31, 17 + Math.round(Math.hypot(i * 32 - 2032, j * 32 - 2032) / 8)); lac[j * 128 + i] = Math.max(0, Math.min(31, 16 + Math.round((i * 32 + 16 - 2070) / 8))); }
    for (let k = 0; k < 16641; k++) falaise[k] = k % 129 > 64 ? 100 : 0;
    [[100, creux, new Uint16Array(16641)], [102, lac, falaise], [104, trou, new Uint16Array(16641)]].forEach(([i, eau, v]) => E.poser(EU.finir(B, { cle: '0/' + i + '/-60', n: 0, i: i, j: -60, C: UN, x0: i * UN, z0: -60 * UN, mer: false, mere: '1/' + (i >> 1) + '/-30', eau: eau, relief: { points: 129, base: 600, pas: 1, v: v } }, null)));
    let sec = 0, noye = 0, bas = 1e9, tort = 0, berges = 0;
    for (let k = 0; k < 20000; k++) { const x = 300 + hasard() * 3500, z = 300 + hasard() * 3500, d = Math.abs(axe(x, z)), X = 100 * UN + x, Z = z - 60 * UN, s = E.sol(X, Z); bas = Math.min(bas, E.distRivage(X, Z)); if (d < 5 && s.type !== 'mer') sec++; if (d > 16 && s.type === 'mer') noye++; }
    for (let k = 0; k < 2000; k++) if (E.sol(104 * UN + 1950 + hasard() * 200, 1950 + hasard() * 200 - 60 * UN).type === 'mer') noye++;
    verifie(bas > 0 && !sec && !noye, 'un fleuve plus étroit qu’une case de la carte de l’eau est mouillé quand même, sur sa largeur seulement ; un simple creux, non', 'rivage lu au plus près : ' + bas.toFixed(0) + ' m');
    for (let k = 0; k < 4000; k++) { const x = 1900 + hasard() * 250, z = 300 + hasard() * 3500, X = 102 * UN + x, Z = z - 60 * UN, s = E.sol(X, Z), eau = E.distRivage(X, Z) < 0; if (eau && s.y > 603) berges++; if ((s.type === 'mer') !== (eau && s.y < 601.4) && Math.abs(s.y - 602) > 1) tort++; }
    verifie(berges > 100 && !tort, 'plus haut que l’eau, c’est la berge', berges + ' points'); }
  { /* de l’eau qui penche n’en est pas : une nappe sur le flanc d’un glacier ; à côté, un lac de montagne et la rivière au fond de sa vallée. De près et vu de loin (niveaux 0 et 2) */
    const reste = [];
    [0, 2].forEach((n) => {
      const eau = new Uint8Array(16384), v = new Uint16Array(16641), e = 1 << n, nappe = (x, z) => Math.hypot(x - 700, z - 1100) - 260, lac = (x, z) => Math.hypot(x - 2900, z - 900) - 300, lit = (x, z) => Math.max(Math.abs(x - 2900) - 24, 2300 - z), code = (d) => Math.max(0, Math.min(31, 16 + Math.round(d / 8)));
      for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) { const x = i * 32 + 16, z = j * 32 + 16; eau[j * 128 + i] = code(Math.min(nappe(x, z), lac(x, z), lit(x, z))); }
      for (let j = 0; j < 129; j++) for (let i = 0; i < 129; i++) { const x = i * 32, z = j * 32; v[j * 129 + i] = e * (x < 1600 ? 0.35 * x : z < 1700 ? 500 + 0.5 * Math.max(0, lac(x, z)) : 500 + 0.6 * Math.abs(x - 2900) - 0.04 * (z - 1700)); }
      const avant = eau.slice(), C = UN << n, t = EU.finir(B, { cle: n + '/108/-60', n, i: 108, j: -60, C, x0: 108 * C, z0: -60 * C, mer: false, mere: n + 1 + '/54/-30', eau, relief: { points: 129, base: 1300, pas: 1, v } }, null).eau;
      let ote = 0, garde = 0, touche = 0; for (let k = 0; k < 16384; k++) { const gauche = (k & 127) < 50; if (gauche) { if (avant[k] < 16) ote++; if (t[k] < 31) touche++; } else { if (avant[k] < 16) garde++; if (t[k] !== avant[k]) touche++; } }
      reste.push([ote, garde, touche]);
    });
    verifie(reste.every((r) => r[0] > 150 && r[1] > 250 && !r[2]), 'de l’eau qui penche n’en est pas : elle s’efface d’un glacier, pas d’un lac de montagne ni d’une rivière', reste.map((r) => r[0] + ' cases ôtées, ' + r[1] + ' gardées, ' + r[2] + ' fautes').join(' ; ')); }
  { /* un fleuve que le modèle d’altitude descend par marches de 12 m, puis la mer : à l’écran, une pente douce ; le bout de la tuile et la mer ne changent pas */
    const eau = new Uint8Array(16384), v = new Uint16Array(16641), brut = (i, j) => j > 100 ? 0 : 10 * (9 - Math.floor(j / 12)), dedans = (i, j) => Math.abs(i - 64) < 5 || j > 100;
    for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) eau[j * 128 + i] = dedans(i, j) ? 8 : 24;
    for (let j = 0; j < 129; j++) for (let i = 0; i < 129; i++) v[j * 129 + i] = brut(i, j) + (dedans(i, j) ? 0 : 20);
    const t = EU.finir(B, { cle: '0/108/-60', n: 0, i: 108, j: -60, C: UN, x0: 108 * UN, z0: -60 * UN, mer: false, mere: '1/54/-30', eau, relief: { points: 129, base: 0, pas: 1, v } }, null); let marche = 0, fautes = 0, monte = 0;
    for (let j = 6; j < 98; j++) for (let i = 61; i < 67; i++) { const h = t.lac[j * 129 + i], b = t.lac[j * 129 + 129 + i]; if (!(h > 0)) continue; if (b > 0) marche = Math.max(marche, Math.abs(h - b)); if (b > h + 0.01) monte++; if (h > brut(i, j) + 1) fautes++; }
    for (let k = 0; k < 129; k++) if (t.h[128 * 129 + k] !== 0 || Math.abs(k - 64) < 4 && t.h[k] !== brut(k, 0)) fautes++;
    verifie(marche > 0.5 && marche < 4 && !fautes && !monte, 'un fleuve descend en pente douce, jamais par un mur d’eau', 'marches de 10 m ramenées à ' + marche.toFixed(1) + ' m, ' + fautes + ' et ' + monte + ' fautes'); }
  { /* « pleine mer » dans l’index, mais la mère y montre un grand lac (à l’ouest) ou le bout d’une île (au nord-est) : pas de tuile de mer */
    const h = new Float32Array(16641); for (let j = 0; j < 129; j++) for (let i = 0; i < 129; i++) h[j * 129 + i] = i < 65 ? 367 : i > 90 && i < 94 && j < 20 ? 12 : 0;
    const mere = { points: 129, h }, vus = [[0, 0], [1, 0], [0, 1], [1, 1]].map((q) => EU.tuileMer(1, -8 + q[0], -38 + q[1], mere));
    verifie(!vus[0] && !vus[1] && !vus[2] && vus[3].mer && vus[3].cle === '1/-7/-37' && EU.tuileMer(1, -8, -38).x0 === -65536, 'ni le milieu d’un grand lac d’altitude, ni le bout d’une île ne sont la mer'); }
  { /* un étang de cinq cases que la maille n’a pas creusé, sur un terrain qui penche de 10 % : il est à plat, au niveau de son point le plus bas, et rien ne bouge plus loin ; sur un versant raide, la même tache n’est qu’une ombre : elle s’efface */
    const eau = new Uint8Array(16384), v = new Uint16Array(16641), brut = (i) => 160 * Math.min(i, 75) + 720 * Math.max(0, i - 75), rond = (x, z, a) => Math.hypot(x - a, z - 1616) - 36, H = (t, i, j) => t.h[j * 129 + i], coins = (a) => [[0, 1], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2], [3, 1], [3, 2], [0, 2], [1, 3], [2, 3]].map((q) => [a + q[0], 49 + q[1]]);
    for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) { const x = i * 32 + 16, z = j * 32 + 16; eau[j * 128 + i] = Math.max(0, Math.min(31, 16 + Math.round(Math.min(rond(x, z, 1616), rond(x, z, 3216)) / 8))); }
    for (let j = 0; j < 129; j++) for (let i = 0; i < 129; i++) v[j * 129 + i] = brut(i);
    const t = EU.finir(B, { cle: '0/108/-60', n: 0, i: 108, j: -60, C: UN, x0: 108 * UN, z0: -60 * UN, mer: false, mere: '1/54/-30', eau, relief: { points: 129, base: 500, pas: 0.02, v } }, null), bas = 500 + brut(49) / 50, plat = coins(49).filter(([i, j]) => Math.abs(t.lac[j * 129 + i] - bas) > 0.01 || H(t, i, j) > bas + 0.01).length, raide = H(t, 102, 50) - H(t, 99, 50);
    let loin = 0; for (let j = 0; j < 129; j++) for (let i = 0; i < 129; i++) if (Math.hypot(i - 50.5, j - 50.5) > 4 && Math.hypot(i - 100.5, j - 50.5) > 4 && Math.abs(H(t, i, j) - 500 - brut(i) / 50) > 0.01) loin++;
    verifie(!plat && !loin && raide > 40 && t.eau[50 * 128 + 50] < 16 && t.eau[50 * 128 + 100] > 30, 'un étang que la maille n’a pas creusé est à plat, pas peint sur la pente ; sur un versant raide, ce n’en est pas un', plat + ' et ' + loin + ' fautes ; sur le versant raide, ' + raide.toFixed(0) + ' m d’un bout à l’autre'); }
  { /* un lac derrière son barrage : au sommet suivant, la vallée est plus basse que l’eau. Le sol calculé y suit le talus que l’on voit, pas le fond */
    const C = 4 * UN, eau = new Uint8Array(16384), v = new Uint16Array(16641);
    for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) eau[j * 128 + i] = Math.max(0, Math.min(31, 14 + 4 * Math.max(40 - i, i - 59, 40 - j, j - 90)));
    for (let j = 0; j < 129; j++) for (let i = 0; i < 129; i++) v[j * 129 + i] = i > 58 ? 40 : 100 + Math.max(0, 2 * Math.max(38 - i, 38 - j, j - 93));
    const t = EU.finir(B, { cle: '2/108/-60', n: 2, i: 108, j: -60, C, x0: 108 * C, z0: -60 * C, mer: false, mere: '3/54/-30', eau, relief: { points: 129, base: 300, pas: 1, v } }, null), E = EU.creer({ base: B, physique: physique(), detail: null, origine: { x: t.x0, z: t.z0 } }); E.poser(t);
    const vu = dessin(t); let talus = 0, pire = 0;
    for (let q = 0; q < 40000; q++) { const x = (30 + q * 0.6180339 % 70) * 128, z = (30 + q * 0.7548776 % 70) * 128, [sol, niveau] = vu(t.x0 + x, t.z0 + z); if (niveau > sol + 1) talus++; pire = Math.max(pire, Math.abs(E.hauteur(x, z) - Math.max(sol, niveau))); }
    verifie(talus > 500 && pire < 0.3, 'au pied d’un lac plus haut que la vallée, on marche sur le talus que l’on voit', talus + ' points sur le talus, au pire ' + pire.toFixed(2) + ' m d’écart'); }
  { /* l’ombre d’une paroi, prise pour de l’eau au bord commun de deux tuiles, en travers d’un versant raide : on ne creuse pas la montagne pour elle */
    const C = 4 * UN, brut = (j) => 700 + 57.6 * Math.max(0, Math.min(16, j + 8)), [n, s] = [0, 1].map((k) => {
      const eau = new Uint8Array(16384).fill(31), v = new Uint16Array(16641);
      for (let j = 0; j < 128; j++) for (let i = 40; i < 72; i++) if (k ? j < 4 : j > 123) eau[j * 128 + i] = k ? i % 9 === 4 && j < 2 ? 16 : j > 2 ? 18 : 17 : j < 125 ? 19 : 18;
      for (let j = 0; j < 129; j++) for (let i = 0; i < 129; i++) v[j * 129 + i] = 10 * brut(k ? j : j - 128);
      return EU.finir(B, { cle: '2/108/' + (k - 61), n: 2, i: 108, j: k - 61, C, x0: 108 * C, z0: (k - 61) * C, mer: false, mere: '3/54/' + (k - 31), eau, relief: { points: 129, base: 0, pas: 0.1, v } }, null);
    });
    let creux = 0, marche = 0; for (let i = 0; i < 129; i++) { marche = Math.max(marche, Math.abs(n.h[128 * 129 + i] - s.h[i])); for (let j = 0; j < 12; j++) creux = Math.max(creux, brut(j) - s.h[j * 129 + i], brut(-j) - n.h[(128 - j) * 129 + i]); }
    verifie(creux < 2 && marche < 0.5, 'une ombre prise pour de l’eau en travers d’un versant n’y creuse pas un cratère', 'creusé de ' + creux.toFixed(1) + ' m, marche de ' + marche.toFixed(1) + ' m au bord commun');
    /* la même ombre, accrochée à une vraie rivière : d’un seul tenant sur la carte. La rivière garde son eau, le versant sa forme */
    const eau = new Uint8Array(16384).fill(31), v = new Uint16Array(16641), sol = (i, j) => 600 + 64 * Math.min(20, Math.abs(j - 64.5)) - i;
    for (let i = 0; i < 128; i++) for (let d = -3; d <= 3; d++) eau[(64 + d) * 128 + i] = Math.min(31, 14 + 4 * Math.abs(d));
    for (let j = 44; j < 64; j++) for (let d = -3; d <= 3; d++) eau[j * 128 + 60 + d] = Math.min(eau[j * 128 + 60 + d], 15 + 4 * Math.abs(d));
    for (let j = 0; j < 129; j++) for (let i = 0; i < 129; i++) v[j * 129 + i] = 10 * sol(i, j);
    const t = EU.finir(B, { cle: '2/108/-60', n: 2, i: 108, j: -60, C, x0: 108 * C, z0: -60 * C, mer: false, mere: '3/54/-30', eau, relief: { points: 129, base: 0, pas: 0.1, v } }, null); let pire = 0, sec = 0;
    for (let j = 40; j < 62; j++) for (let i = 50; i < 72; i++) pire = Math.max(pire, sol(i, j) - t.h[j * 129 + i]);
    for (let i = 1; i < 128; i++) { const o = 64 * 129 + i; if (!(t.lac[o] < 640 && t.h[o] < t.lac[o])) sec++; }
    verifie(pire < 80 && !sec, 'ni quand cette ombre touche une vraie rivière, qui, elle, coule toujours', 'tranchée de ' + pire.toFixed(0) + ' m au plus, ' + sec + ' sommets de rivière à sec'); }
  { /* le même le long du bord commun de deux tuiles, chacune sa rive ; le remblai d’une piste a gonflé le relief jusque dans la mer. Les deux tuiles tombent d’accord */
    const brut = (j) => j > 102 ? 0 : j > 100 ? 16 : 10 * (9 - Math.floor(j / 12)), [g, d] = [0, 1].map((k) => {
      const eau = new Uint8Array(16384), v = new Uint16Array(16641), loin = (i) => k ? i : 128 - i, dedans = (i, j) => loin(i) < 5 || j > 100;
      for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) eau[j * 128 + i] = dedans(i + 0.5, j) ? 8 : 24;
      for (let j = 0; j < 129; j++) for (let i = 0; i < 129; i++) v[j * 129 + i] = (loin(i) < 9 ? brut(j) : j > 100 ? 0 : brut(j)) + (dedans(i, j) ? 0 : 20);
      return EU.finir(B, { cle: '0/' + (108 + k) + '/-60', n: 0, i: 108 + k, j: -60, C: UN, x0: (108 + k) * UN, z0: -60 * UN, mer: false, mere: '1/54/-30', eau, relief: { points: 129, base: 0, pas: 1, v } }, null);
    }), y = (t, i, j) => { const o = j * 129 + i, l = t.lac && t.lac[o]; return l === l && l ? l : Math.max(0, t.h[o]); };
    let ecart = 0, marche = 0, mer = 0; for (let j = 0; j < 129; j++) { ecart = Math.max(ecart, Math.abs(y(g, 128, j) - y(d, 0, j))); if (j > 5 && j < 96) for (const [t, i] of [[g, 127], [g, 128], [d, 0], [d, 1]]) marche = Math.max(marche, Math.abs(y(t, i, j) - y(t, i, j + 1))); if (j > 100) mer = Math.max(mer, y(g, 128, j), y(d, 0, j)); }
    verifie(!ecart && mer < 5 && marche > 0.5 && marche < 4, 'au bord commun de deux tuiles aussi, et chacune y trouve la même eau', 'écart ' + ecart + ' m, marches ramenées à ' + marche.toFixed(1) + ' m, bosse de 16 m dans la mer à ' + mer.toFixed(1) + ' m'); }

  { /* une rivière de 60 m au fond d’une gorge, vue par des mailles de 128 m : elle coule d’un seul tenant, d’une tuile à l’autre, et l’eau reste dans son lit */
    const C = 4 * UN, axe = (x) => 8200 + 2300 * Math.sin(x / 2900) + 500 * Math.sin(x / 700), E = EU.creer({ base: B, physique: ph, detail: null }), fil = []; for (let x = -600; x < 2 * C + 600; x += 24) fil.push([x, axe(x)]);
    const loin = (x, z) => { let d = 1e9; for (let k = Math.max(0, Math.floor((x + 600) / 24) - 60); k < Math.min(fil.length, Math.floor((x + 600) / 24) + 60); k++) d = Math.min(d, Math.hypot(fil[k][0] - x, fil[k][1] - z)); return d; };
    const [g, d] = [0, 1].map((k) => {
      const eau = new Uint8Array(16384), v = new Uint16Array(16641);
      for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) eau[j * 128 + i] = Math.max(0, Math.min(31, 16 + Math.round((loin(k * C + i * 128 + 64, j * 128 + 64) - 30) / 32)));
      for (let j = 0; j < 129; j++) for (let i = 0; i < 129; i++) { const x = k * C + i * 128; v[j * 129 + i] = 10 * (400 - 0.004 * x + 0.5 * Math.min(600, Math.max(0, loin(x, j * 128) - 30))); }
      const t = EU.finir(B, { cle: '2/' + (108 + k) + '/-60', n: 2, i: 108 + k, j: -60, C, x0: (108 + k) * C, z0: -60 * C, mer: false, mere: '3/54/-30', eau, relief: { points: 129, base: 0, pas: 0.1, v } }, null); E.poser(t); return t;
    });
    let sec = 0, vus = 0, suite = 0, pire = 0, noye = 0, ecart = 0, versant = 0;
    for (let x = 300; x < 2 * C - 300; x += 4) { const z = axe(x), eau = E.sol(108 * C + x, z - 60 * C).type === 'mer'; vus++; if (eau) suite = 0; else { sec++; pire = Math.max(pire, ++suite); } }
    for (let k = 0; k < 6000; k++) { const x = 300 + hasard() * (2 * C - 600), z = 4000 + hasard() * 8400, s = E.sol(108 * C + x, z - 60 * C), q = loin(x, z); if (q > 130 && s.type === 'mer') noye++; if (q > 420) versant = Math.max(versant, Math.abs(s.y - (400 - 0.004 * x + 0.5 * Math.min(600, q - 30)))); }
    for (let j = 1; j < 128; j++) ecart = Math.max(ecart, Math.abs(g.h[j * 129 + 128] - d.h[j * 129]));
    verifie(sec < 0.02 * vus && pire < 30 && !noye, 'une rivière plus étroite que la maille coule d’un seul tenant dans sa gorge, d’une tuile à l’autre', (100 * sec / vus).toFixed(1) + ' % à sec, au plus ' + 4 * pire + ' m de suite, ' + noye + ' points noyés hors du lit');
    verifie(ecart < 10 && versant < 25, 'son lit se creuse pareil des deux côtés du bord commun, et le versant garde sa forme', 'écart ' + ecart.toFixed(1) + ' m au bord, ' + versant.toFixed(0) + ' m au plus à 420 m de l’axe'); }
  /* le glissement de l’origine : mêmes hauteurs, mêmes vents, mêmes pistes au même endroit de la Terre */
  const G = monde({ aero: 'LFPG' }), avant = [], pistesAvant = G.pistes.map((p) => [p.id, p.a.x + G.origine.x, p.b.z + G.origine.z]), objet = G.pistes[0], points = []; G.reglerVent({ de: 240, force: 9, rafales: 6 });
  for (let k = 0; k < 400; k++) points.push([G.lieu.x + (hasard() - 0.5) * 7000, 60 + 300 * hasard(), G.lieu.z + (hasard() - 0.5) * 7000, 50 * hasard()]);
  function releve(M) { return points.map((p) => { const x = p[0] - M.origine.x, z = p[2] - M.origine.z, v = M.vent(x, p[1], z, p[3]), s = M.sol(x, z); return [M.hauteur(x, z), v.x, v.y, v.z, s.nx, s.nz, M.distRivage(x, z), M.densiteVille(x, z), M.vegetation(x, z), M.climat(x, z), s.type === 'piste' ? 1 : 0]; }); }
  avant.push(...releve(G)); const o0 = [G.origine.x, G.origine.z]; G.deplacer(8192, -12288); const apres = releve(G); let ecart = 0; avant.forEach((l, k) => l.forEach((v, q) => { ecart = Math.max(ecart, Math.abs(v - apres[k][q])); }));
  verifie(ecart < 1e-9 && G.origine.x === o0[0] + 8192 && G.origine.z === o0[1] - 12288, 'l’origine glisse : mêmes hauteurs, mêmes vents, mêmes sols', 'écart ' + ecart.toExponential(1)); verifie(Math.hypot(...avant[0].slice(1, 4)) > 0.5, 'et il y avait du vent');
  verifie(G.pistes[0] === objet && G.pistes.every((p, k) => p.id === pistesAvant[k][0] && proche(p.a.x + G.origine.x, pistesAvant[k][1], 1e-6) && proche(p.b.z + G.origine.z, pistesAvant[k][2], 1e-6)), 'les pistes de la liste vivante suivent, sans changer d’objet');

  /* la liste vivante */
  const V = monde({ aero: 'LSGG' }), liste = V.pistes, a = B.aeroport('LFLL'), ge = liste[0], attendues = (X, Z) => B.pistesPres(X, Z, 60000, 160).slice(0, 160).map((p) => p.id).join();
  verifie(liste.length > 5 && liste[0].terrain === 'LSGG' && liste[0] !== B.piste(liste[0].id) && liste.map((p) => p.id).join() === attendues(V.lieu.x, V.lieu.z), 'liste vivante : tout ce qui est à 60 km, au plus près d’abord, en copies', liste.length + ' pistes');
  verifie(V.suivre(V.lieu.x - V.origine.x + 3000, V.lieu.z - V.origine.z) === false, 'à 3 km de là, elle ne bouge pas');
  verifie(V.suivre(a.x - V.origine.x, a.z - V.origine.z) === true && V.pistes === liste && liste[0].terrain === 'LFLL' && proche(liste[0].a.x, B.piste(liste[0].id).a.x - V.origine.x, 1e-6) && liste.map((p) => p.id).join() === attendues(a.x, a.z), 'à Lyon, la même liste porte d’autres pistes', liste.length + ' pistes, ' + liste[0].id);
  V.suivre(V.lieu.x - V.origine.x, V.lieu.z - V.origine.z); verifie(liste[0].id === ge.id, 'et elle revient');
  V.suivre(V.lieu.x - V.origine.x + 12000, V.lieu.z - V.origine.z); verifie(liste.map((p) => p.id).join() === attendues(V.lieu.x + 12000, V.lieu.z), 'à 12 km, elle est à jour');

  /* une tuile s’en va, une tuile revient : la réponse change aussitôt, et rien n’a été retouché deux fois */
  { const lx = V.lieu.x - V.origine.x, lz = V.lieu.z - V.origine.z, n = V.E.niveau(lx, lz), C = UN * 2 ** n, t = V.E.tuile(n, Math.floor(V.lieu.x / C), Math.floor(V.lieu.z / C)), h = t.h.slice(), y = V.hauteur(lx, lz); V.E.oter(t.n, t.i, t.j); const sansElle = V.E.niveau(lx, lz), y2 = V.hauteur(lx, lz); V.E.poser(t);
    verifie(sansElle > n && y2 > 300 && y2 < 600 && V.E.niveau(lx, lz) === n && V.hauteur(lx, lz) === y && t.h.every((v, k) => v === h[k]), 'une tuile s’en va, sa mère répond ; elle revient, à l’identique', 'niveaux ' + n + ' et ' + sansElle); }
  const nice = monde({ aero: 'LFMN' }); verifie(['nice-04r', 'nice-04l', 'cannes-17', 'cannes-04', 'cipieres-07'].every((id) => nice.pistes.some((p) => p.id === id)), 'autour de Nice, les cinq pistes de la zone y sont');

  /* les voies de circulation et les aires, quand le détail arrive */
  const D = { id: 'LFPG', tour: null, voies: [{ l: 20, nom: 'A', p: Float32Array.of(-300, -300, 300, -300, 300, -100) }], aires: [{ s: 0, p: Float32Array.of(-100, 0, 100, 0, 100, 100, -100, 100) }], batiments: [], postes: [] }, W = monde({ aero: 'LFPG' }), A = B.aeroport('LFPG'), ici = (x, z) => W.sol(A.x + x - W.origine.x, A.z + z - W.origine.z);
  const sans = ici(0, -295).type; W.E.poserDetail(D);
  verifie(sans !== 'voie' && [[0, -300], [0, -291], [-309, -300], [300, -200], [0, 50], [99, 1]].every((q) => { const s = ici(q[0], q[1]); return s.type === 'voie' && s.surface === 'dur' && s.piste === null; }) && [[0, -288], [320, -200], [0, -50], [120, 50]].every((q) => ici(q[0], q[1]).type !== 'voie'), 'voies et aires : du dur, et rien autour');

  /* les couleurs du sol, et la lisière des bois : lues au bon endroit de la photo */
  { const I = de('LOWI'), n = I.E.niveau(I.lieu.x - I.origine.x, I.lieu.z - I.origine.z), C = UN * 2 ** n, t = I.E.tuile(n, Math.floor(I.lieu.x / C), Math.floor(I.lieu.z / C)), couvert = () => { let s = 0; for (let k = 0; k < 2500; k++) s += I.vegetation(t.x0 + (k % 50 + 0.5) * C / 50 - I.origine.x, t.z0 + (Math.floor(k / 50) + 0.5) * C / 50 - I.origine.z) & 63; return s; };
    t.teinte = Uint16Array.from({ length: 16384 }, (v, k) => k); const vues = [[37, 90], [0, 0], [127, 3]].map((q) => I.couleurSol(t.x0 + (q[0] + 0.5) * C / 128 - I.origine.x, t.z0 + (q[1] + 0.5) * C / 128 - I.origine.z));
    /* fondue : au milieu d’un point, sa couleur ; entre deux, leur moyenne ; au bord de la tuile, le dernier point */
    t.teinte = Uint16Array.from({ length: 16384 }, (v, k) => k & 1 ? 20 << 11 | 40 << 5 | 6 : 10 << 11 | 20 << 5 | 26); const fondue = (a, b) => { const c = I.couleurSol(t.x0 + a * C / 128 - I.origine.x, t.z0 + b * C / 128 - I.origine.z, true); return [c >> 16, c >> 8 & 255, c & 255].join(); };
    const F = [fondue(36.5, 90.5), fondue(37.5, 90.5), fondue(37, 90.2), fondue(0, 0), fondue(127.99, 127.99)]; t.teinte = null;
    const c = [0, 127, 254].map((v) => { t.sombre = new Uint8Array(16384).fill(v); return couvert(); }); t.sombre = null; c.push(couvert());
    verifie(vues.join() === [90 * 128 + 37, 0, 3 * 128 + 127].join() && c[0] < c[1] && c[1] < c[2] && c[1] === c[3], 'la couleur du sol se lit au bon endroit de la photo, et ses taches sombres dessinent la lisière des bois', c.join(' '));
    verifie(F.join(' ') === '84,82,212 164,162,52 124,122,132 84,82,212 164,162,52', '… et, fondue, elle passe d’un point à l’autre comme le sol à l’écran', F.join(' ')); }

  /* la vitesse */
  const X = [], Z = [], N = 200000; for (let k = 0, x = 0, z = 0; k < N; k++) { if (k % 50 === 0) { x = (hasard() - 0.5) * 8000; z = (hasard() - 0.5) * 8000; } x += hasard() * 20; z += hasard() * 20; X.push(x + V.lieu.x - V.origine.x); Z.push(z + V.lieu.z - V.origine.z); }
  let mieux = 1e9; for (let q = 0; q < 6; q++) { const t = performance.now(); let s = 0; for (let k = 0; k < N; k++) s += V.hauteur(X[k], Z[k]); mieux = Math.min(mieux, (performance.now() - t) / N * 1000); if (!s) mieux = 1e9; }
  verifie(mieux < 1, 'hauteur() est rapide', mieux.toFixed(3) + ' µs');
}

/* ================================================================== 6. le chargeur */
/* un navigateur de poche : un réseau et un téléphone en mémoire, et des attentes dix fois plus courtes */
const SITE = 'https://essai.test/', net = { enLigne: true, fichiers: new Map(), demandes: [], actifs: 0, deFront: 0, arretes: 0, delai: 0, panne: null, lien: undefined }, tel = { caches: {}, limite: Infinity, avif: true, ouvertes: 0, fermees: 0 };
let avance = 0;
{
  const pose = (nom, v) => Object.defineProperty(globalThis, nom, { value: v, configurable: true, writable: true }), delai = setTimeout, date = Date.now, url = (u) => (typeof u === 'string' ? new URL(u, SITE).href : u.url);
  pose('setTimeout', (f, d, ...a) => delai(f, (d || 0) / 10, ...a)); Date.now = () => date() + avance;
  pose('navigator', { get onLine() { return net.enLigne; }, get connection() { return net.lien; } });
  pose('caches', {
    delete: (nom) => { const la = !!tel.caches[nom]; delete tel.caches[nom]; return Promise.resolve(la); },
    open: (nom) => {
      const c = tel.caches[nom] = tel.caches[nom] || new Map();
      return Promise.resolve({
        match: (u) => Promise.resolve(c.has(url(u)) ? new Response(c.get(url(u))) : undefined), keys: () => Promise.resolve([...c.keys()].map((k) => ({ url: k }))), delete: (u) => Promise.resolve(c.delete(url(u))),
        put: (u, r) => r.arrayBuffer().then((b) => { let n = b.byteLength; Object.keys(tel.caches).forEach((q) => tel.caches[q].forEach((x) => { n += x.length; })); if (n > tel.limite) throw new Error('QuotaExceededError'); c.set(url(u), new Uint8Array(b)); })
      });
    }
  });
  /* net.panne(chemin, combien de fois on l’a déjà demandé) → 'coupe', 'muet', 'court', un numéro d’erreur, ou d’autres octets */
  pose('fetch', (u, o) => {
    const p = new URL(url(u)), nom = decodeURIComponent(p.pathname.slice(1)), signal = o && o.signal, fois = net.demandes.filter((d) => d.nom === nom).length, mal = net.panne && net.panne(nom, fois);
    net.demandes.push({ nom, v: p.searchParams.get('v'), marque: !!(o && o.headers && o.headers['x-gg-charge']), cache: o && o.cache }); if (!/outils/.test(nom)) { net.actifs++; net.deFront = Math.max(net.deFront, net.actifs); }
    return new Promise((oui, non) => {
      const arret = () => { net.arretes++; non(new Error('abort')); }; if (signal) { if (signal.aborted) { arret(); return; } signal.addEventListener('abort', arret); }
      if (mal === 'muet') return;
      (net.delai ? (f) => delai(f, net.delai) : setImmediate)(() => {
        let b = net.fichiers.get(nom);
        if (!net.enLigne || mal === 'coupe') non(new TypeError('Failed to fetch')); else if (typeof mal === 'number' || !b) oui(new Response('', { status: mal || 404 }));
        else { if (mal instanceof Uint8Array) b = mal; oui(new Response(mal === 'court' ? b.subarray(0, b.length >> 1) : b, { headers: { 'content-length': String(b.length) } })); }
      });
    }).finally(() => { if (!/outils/.test(nom)) net.actifs--; });
  });
  pose('createImageBitmap', (b) => { if (b.size < 12 || b.type === 'image/avif' && !tel.avif) return Promise.reject(new Error('type')); tel.ouvertes++; return Promise.resolve({ width: b.type === 'image/avif' && b.size > 200 && b.size < 400 ? 8 : 512, height: 512, close: () => { tel.fermees++; } }); });
  /* une toile où toute image est un dégradé vert plus sombre à gauche */
  const crayon = () => ({ drawImage: () => {}, getImageData: () => { const d = new Uint8ClampedArray(65536); for (let k = 0; k < 16384; k++) { d[4 * k] = 40 + (k & 127) / 2; d[4 * k + 1] = 80 + (k & 127) / 2; d[4 * k + 2] = 40; d[4 * k + 3] = 255; } d.set([50, 60, 64, 255], 65532); return { data: d }; } });      // le dernier point : une forêt à l’ombre
  pose('OffscreenCanvas', function () { this.getContext = crayon; });
  pose('document', { baseURI: SITE + 'index.html', createElement: () => ({ getContext: crayon }) });
}
/* un paquet GGP1, l’inverse de GG.sim.outils.lirePaquet */
function paquet(meta, champs) {
  const sections = [], corps = []; let debut = 0;
  Object.keys(champs).forEach((nom) => {
    const a = champs[nom], type = a instanceof Uint8Array ? 'u8' : a instanceof Int16Array ? 'i16' : 'u16', n = a.length, b = Buffer.alloc(type === 'u8' ? n : 2 * n); if (!n) return;
    for (let i = 0, v = 0; i < n; i++) { const d = (a[i] - v) & 65535; v = a[i]; b[i] = d & 255; if (type !== 'u8') b[n + i] = d >> 8; }
    const z = zlib.deflateSync(b, { level: 1 }); sections.push({ nom, type, n, debut, taille: z.length }); debut += z.length; corps.push(z);
  });
  return entete('GGP1', { meta, sections }, corps);
}
function entete(marque, t, corps) { const j = Buffer.from(JSON.stringify(t)), h = Buffer.alloc(8); h.write(marque, 'latin1'); h.writeUInt32LE(j.length, 4); return Buffer.concat([h, j, ...corps]); }
/* une Europe miniature : la vraie base, mais les seules familles et les seuls détails qu’on lui donne ({cle: octets}) */
const brute = O.lirePaquet(lis(path.join(RACINE, 'data/europe/base.bin')));
function miniature(familles, details) {
  const l = Object.keys(familles).map((c) => c.split('/').map(Number)).sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]), p = {}, f = new Map(), n = l.length; let octetsF = 0, octetsD = 0;
  Object.keys(brute).forEach((k) => { if (k !== 'meta') p[k] = brute[k]; });
  p.fn = new Uint8Array(n); p.fi = new Int16Array(n); p.fj = new Int16Array(n); p.fe = new Uint8Array(n); p.fl = new Uint16Array(n); p.fh = new Uint8Array(n); p.fc = new Uint16Array(n); p.al = new Uint16Array(brute.al.length); p.ac = new Uint16Array(brute.al.length);
  l.forEach((q, k) => {
    const c = q.join('/'), u = familles[c], t = u.toString('latin1', 0, 4) === 'GGE1' ? JSON.parse(u.toString('utf8', 8, 8 + u.readUInt32LE(4))).k : [{ e: 2 }, { e: 2 }, { e: 2 }, { e: 2 }];
    p.fn[k] = q[0]; p.fi[k] = q[1]; p.fj[k] = q[2]; t.forEach((e, m) => { p.fe[k] |= e.e << (2 * m); }); p.fl[k] = u.length & 65535; p.fh[k] = u.length >> 16; p.fc[k] = crc(u) & 65535; octetsF += u.length; f.set('data/europe/t/' + c + '.bin', u);
  });
  Object.keys(details).forEach((id) => { const u = details[id], r = B.aeroport(id).rang; p.al[r] = u.length; p.ac[r] = crc(u) & 65535; octetsD += u.length; f.set('data/europe/a/' + id.slice(0, 2) + '/' + id + '.bin', u); });
  const version = crc(Buffer.concat([Buffer.from(p.fc.buffer), Buffer.from(p.ac.buffer)])).toString(16), base = paquet(Object.assign({}, brute.meta, { version, familles: n, octets: octetsF, details: Object.keys(details).length, octetsDetails: octetsD }), p);
  const T = { version, base: base.length, controle: crc(base) & 65535, octets: octetsF, familles: n, aeroports: brute.al.length, pistes: brute.pl.length };
  f.set('data/europe/base.bin', base); f.set('data/europe/europe.json', Buffer.from(JSON.stringify(T))); f.set('data/europe/azur.webp', Buffer.from('RIFF1234WEBP' + 'x'.repeat(5000))); f.set('js/sim/outils.js', fs.readFileSync(path.join(RACINE, 'js/sim/outils.js')));
  return { T, fichiers: f, octets: octetsF + octetsD + base.length };
}
/* la même famille, au même contenu, dans un autre fichier (`poids` octets de plus) */
function autre(u, poids) { const l = u.readUInt32LE(4), t = JSON.parse(u.toString('utf8', 8, 8 + l)); t.autre = 1; return entete('GGE1', t, [u.subarray(8 + l), Buffer.alloc(poids || 0, 7)]); }

async function chargeur() {
  require(path.join(RACINE, 'js/sim/charge.js'));
  const C = EU.charge, A = B.aeroport('LFPG'), cle = (l) => l.join('/'), F1 = {}, chemin = (c) => 'data/europe/t/' + c + '.bin', CACHE = 'gggames-europe-1';
  CLES.forEach((k) => { const u = F1[cle(k)] = Buffer.from(octets(...k)), l = u.readUInt32LE(4); if (k[0] < 6) u.write(u.toString('latin1', 8, 8 + l).replace(/webp/g, 'avif'), 8, 'latin1'); });      // comme dans les vraies données : AVIF jusqu’au niveau 4
  const D1 = { LFPG: paquet({ id: 'LFPG', tour: [10, 20, 80] }, { vn: Uint8Array.of(3, 2), vl: Uint8Array.of(20, 15), vx: Int16Array.of(-1200, 1200, 1200, 0, 0), vz: Int16Array.of(-1200, -1200, -400, 4000, 4400), vr: new Uint8Array(Buffer.from('A\nB1')), en: Uint16Array.of(4), es: Uint8Array.of(1), ex: Int16Array.of(-400, 400, 400, -400), ez: Int16Array.of(0, 0, 400, 400),
    bn: Uint16Array.of(4), bh: Uint8Array.of(30), bg: Uint8Array.of(1), bx: Int16Array.of(-400, 400, 400, -400), bz: Int16Array.of(800, 800, 1200, 1200), gx: Int16Array.of(40), gz: Int16Array.of(-80), gc: Uint8Array.of(64), gt: Uint8Array.of(2), gr: new Uint8Array(Buffer.from('E21')) }) };
  const E1 = miniature(F1, D1), code = (p) => p.then(() => 'arrivé', (e) => e.code || String(e)), dem = () => net.demandes.map((d) => d.nom.replace('data/europe/', '')), range = () => tel.caches[CACHE] || new Map(), poidsRange = () => { let n = 0; range().forEach((u, k) => { if (!/json$/.test(k)) n += u.length; }); return n; };
  const sert = (E) => { net.fichiers = E.fichiers; }, relance = () => { C.oublier(); net.demandes = []; net.deFront = 0; net.panne = null; net.enLigne = true; net.delai = 0; net.arretes = 0; }, neuf = () => { tel.caches = {}; tel.limite = Infinity; relance(); };
  const rangee = (c) => [...range().keys()].some((k) => k.includes('/t/' + c + '.bin')), par = (n) => CLES.filter((k) => k[0] === n), attends = async (f) => { for (let k = 0; k < 1500 && !f(); k++) await new Promise((q) => setTimeout(q, 20)); return f(); };
  let p, q, r;

  titre('Le chargeur : la première fois');
  sert(E1); p = await C.poids({ route: [], rayon: 0 }); const vrais = B.familles; let socle = 330000; for (let k = 0; k < vrais.n; k++) if (vrais.niveau[k] > 7) socle += B.famille(vrais.niveau[k], vrais.i[k], vrais.j[k]).octets;
  verifie(p.baseManquants === p.base && Math.abs(p.base - E1.T.base - socle) < 0.12 * socle && p.garde === 0 && p.plafond === 150e6 && C.prete() === null && dem().join() === 'europe.json', 'le poids se dit avant tout téléchargement, à peu près juste pour la vraie Europe', (p.base / 1e6).toFixed(2) + ' Mo');
  relance(); const pas = [], [b1, b2] = await Promise.all([C.base({ progres: (part, texte, o) => pas.push([part, texte, o]) }), C.base()]);
  verifie(b1 === b2 && b1 === C.prete() && b1.version === E1.T.version && b1.aeroport('LFPG') && dem()[0] === 'europe.json' && dem()[1] === 'base.bin', 'europe.json, puis base.bin, puis les étages larges ; deux demandeurs, un seul téléchargement', net.demandes.length + ' demandes');
  verifie(new Set(dem()).size === net.demandes.length && dem().filter((c) => c[0] === 't').every((c) => /^t\/(8|9|10)\//.test(c)) && dem().filter((c) => c[0] === 't').length === par(8).length + par(9).length + par(10).length && dem().includes('azur.webp') && net.demandes.every((d) => d.marque), 'rien d’autre que la base, rien deux fois, toujours l’en-tête x-gg-charge');
  verifie(net.deFront <= 6 && pas.every((x, k) => (!k || x[0] >= pas[k - 1][0]) && x[1]) && pas[0][0] < 0.1 && pas[pas.length - 1][0] === 1 && pas.some((x) => x[2] && x[2].total > 0 && x[2].octets <= x[2].total), 'au plus six à la fois, et la barre ne recule jamais', net.deFront + ' de front, ' + pas.length + ' pas');
  p = await C.place(); q = [...range().keys()]; verifie(p.octets === poidsRange() && p.fichiers === q.filter((k) => !/json$/.test(k)).length && q.some((k) => /europe\.json$/.test(k)) && p.plafond === 150e6 && p.tout === E1.octets && p.toutManquants === p.tout - p.octets + 5012, 'place : ce qui est rangé, au dernier octet', p.fichiers + ' fichiers, ' + p.octets + ' octets');
  net.demandes = []; await C.base(); p = await C.poids({ route: [], rayon: 0 }); verifie(!net.demandes.length && p.baseManquants === 0 && p.base === p.garde, 'ensuite, plus rien à télécharger');

  titre('Le chargeur : ce qu’il rend');
  const L1 = cle(CLES.find((k) => k[0] === 1 && EU.lireFamille(octets(...k), ...k).some((t) => t && t.n === 0 && !t.relief))), L2 = cle(par(2)[1]), L3 = cle(par(3)[1]), L5 = cle(par(5)[1]), numeros = (c) => c.split('/').map(Number);
  function direct(c) {                                 // les mêmes tuiles, lues sans le chargeur
    const [n, i, j] = numeros(c); return EU.lireFamille(octets(n, i, j), n, i, j).map((t) => {
      if (!t || t === 'mer') return t; let a = null; if (!t.relief) { const s = 2 - t.n, m = EU.lireFamille(octets(3, t.i >> (s + 1), t.j >> (s + 1)), 3, t.i >> (s + 1), t.j >> (s + 1)).find((x) => x && x.i === t.i >> s && x.j === t.j >> s); a = { n: 2, i: m.i, j: m.j, relief: m.relief }; }
      return EU.finir(b1, t, a);
    });
  }
  function pareil(l, c) {
    const d = direct(c); return l.length === 4 && l.every((t, k) => {
      if (!t || t === 'mer') return t === d[k]; const e = d[k]; if (t.cle !== e.cle || t.points !== e.points || t.pas !== e.pas || t.mini !== e.mini || t.maxi !== e.maxi || t.mere !== c || !t.photo || t.octetsPhoto) return false;
      return ['h', 'eau', 'bati', 'bois', 'champs', 'lac'].every((x) => (!t[x] && !e[x]) || t[x] && e[x] && t[x].length === e[x].length && t[x].every((v, m) => v === e[x][m] || v !== v && e[x][m] !== e[x][m]));
    });
  }
  net.demandes = []; r = await C.famille(...numeros(L1), { priorite: 1 });
  verifie(pareil(r, L1), 'une famille de niveau 1 : quatre tuiles finies, les hauteurs lues dans l’ancêtre', L1 + ' : ' + dem().join(', ')); verifie(r.every((t) => !t || t === 'mer' || t.teinte && t.teinte.length === 16384 && t.sombre[5] > 127 && t.sombre[122] < 127), 'avec leurs couleurs moyennes et leurs taches sombres');
  { const c = r.filter((t) => t && t.teinte).map((t) => [t.teinte[5], t.teinte[16383]]), v = c[0][1] >> 5 & 63, b = c[0][1] & 31; verifie(c.every((x) => x[0] === (42 >> 3 << 11 | 82 >> 2 << 5 | 5) && x[1] === c[0][1]) && v * 4 > 74 && b * 8 < 0.9 * v * 4 && (c[0][1] >> 11) * 8 > 60, 'la couleur du sol est celle que l’on dessine : une forêt à l’ombre le jour de la photo retrouve sa clarté, une autre ne change pas', [c[0][1] >> 11, v, b].join(' ')); }
  r = []; for (const c of [L2, L3, L5, cle(par(7)[0]), cle(par(10)[1])]) r.push(pareil(await C.famille(...numeros(c)), c)); verifie(r.every((x) => x), 'et à tous les étages');
  { const deux = CLES.find((k) => k[0] > 2 && direct(cle(k)).filter((x) => x && x.h).length > 1), tout = direct(cle(deux)), v = tout.findIndex((x) => x && x.h); r = tel.ouvertes; q = await C.famille(...deux, { filles: 1 << v }); verifie(q.every((x, k) => (k === v ? x.photo && x.h.every((y, m) => y === tout[k].h[m]) : x === null)) && tel.ouvertes - r === 1, 'filles : seulement celles que l’on veut, sans déplier les autres'); }
  net.demandes = []; const im1 = await C.images(...numeros(L3)), im2 = await C.images(...numeros(L3)); verifie(!net.demandes.length && im1.some((x) => x && x.width === 512) && im1.every((x, k) => !x || x === 'mer' || x !== im2[k]), 'images : les photos seules, neuves à chaque appel');
  const dt = await C.detail('LFPG'); verifie(dt === await C.detail('LFPG') && dt.voies.length === 2 && dt.voies[0].l === 20 && dt.voies[1].nom === 'B1' && dt.voies[0].p.join() === '-300,-300,300,-300,300,-100' && dt.aires[0].s === 1 && dt.batiments[0].g === 1 && dt.batiments[0].h === 15 && dt.postes[0].cap === 90 && dt.postes[0].nom === 'E21' && dt.tour[2] === 80 && await C.detail('LFPO') === null, 'détail d’un aéroport : voies, aires, bâtiments, postes, tour ; null sans détail');
  verifie(await code(C.famille(3, 9999, 9999)) === 'absent' && (await C.azur()).width === 512, 'une famille qui n’existe pas se dit « absent » ; azur.webp');
  const V = EU.creer({ base: b1, physique: physique(), origine: { x: Math.round(A.x / 4096) * 4096, z: Math.round(A.z / 4096) * 4096 } }), vx = A.x - V.origine.x, vz = A.z - V.origine.z; V.suivre(vx + 7000, vz);
  verifie(await attends(() => V.sol(vx, vz - 300).type === 'voie'), 'en partie, les voies de circulation arrivent toutes seules, à 7 km du terrain');

  { let coupe = true, n = 0; const heure = Date.now, S = EU.creer({ base: b1, physique: physique(), detail: (id) => (n++, coupe ? Promise.reject(new Error('réseau')) : C.detail(id)), origine: { x: V.origine.x, z: V.origine.z } }), ici = async () => { S.suivre(vx, vz); await new Promise((ok) => setTimeout(ok, 20)); return S.sol(vx, vz - 300).type; };
    const l = [await ici(), await ici()], n0 = n; coupe = false; Date.now = () => heure() + 9000; l.push(await ici(), await ici()); Date.now = heure; verifie(n0 > 0 && l[1] !== 'voie' && l[3] === 'voie', 'un détail que le réseau a perdu est redemandé un peu plus tard, sans bouger de là', n0 + ' puis ' + (n - n0) + ' demandes, ' + l.join(', ')); }

  titre('Le chargeur : quand ça se passe mal');
  const reste = CLES.filter((k) => k[0] > 2 && k[0] < 8).map(cle).filter((c) => !rangee(c)); let ici = 0; const prends = () => reste[ici++], fam = (c, o) => C.famille(...numeros(c), o), prendre = async (c) => { const l = await fam(c); await attends(() => rangee(c)); return l; }, sur = (c, f) => { net.demandes = []; net.panne = (nom, fois) => (nom === chemin(c) ? f(fois) : null); }, combien = (c) => net.demandes.filter((d) => d.nom === chemin(c)).length;
  let c = prends(); sur(c, (k) => (k < 2 ? 'coupe' : null)); verifie(pareil(await fam(c), c) && combien(c) === 3, 'deux coupures : il insiste, et elle arrive');
  c = prends(); sur(c, (k) => (k < 1 ? 'court' : null)); verifie(pareil(await fam(c), c) && combien(c) === 2, 'un fichier arrivé à moitié est repris');
  c = prends(); sur(c, (k) => (k < 1 ? 'muet' : null)); verifie(pareil(await fam(c), c) && combien(c) === 2, 'plus rien depuis 25 secondes : la demande est refaite');
  c = prends(); sur(c, () => 'coupe'); r = await code(fam(c)); verifie(r === 'reseau' && combien(c) === 3 && C.refusee(...numeros(c)) && !rangee(c), 'le réseau reste coupé : « reseau », et solPret n’attend plus'); avance += 46000; q = C.refusee(...numeros(c)); net.panne = null; verifie(!q && pareil(await fam(c), c) && !C.refusee(...numeros(c)), 'une minute après, elle se redemande et arrive');
  c = prends(); sur(c, () => 404); r = [await code(fam(c)), combien(c), await code(fam(c)), combien(c)]; verifie(r.join() === 'absent,1,absent,1', 'introuvable (404) : ni insistance, ni nouvelle demande', r.join()); avance += 601000; net.panne = null; verifie(pareil(await fam(c), c), 'dix minutes après, on y revient');
  c = prends(); const faux = Buffer.from(F1[c]); faux[faux.length - 9] ^= 255; sur(c, (k) => (k < 1 ? new Uint8Array(faux) : null)); verifie(pareil(await fam(c), c) && combien(c) === 2 && net.demandes.filter((d) => d.nom === chemin(c))[1].cache === 'reload', 'contrôle faux : repris une fois, sans se fier à la mémoire du navigateur');
  c = prends(); sur(c, () => new Uint8Array(faux)); r = [await code(fam(c)), combien(c), dem().filter((x) => x === 'europe.json').length, rangee(c), C.refusee(...numeros(c))]; avance += 46000; net.panne = null; q = !C.refusee(...numeros(c));
  verifie(r.join() === 'abime,2,1,false,true' && q && pareil(await fam(c), c), 'contrôle faux à chaque fois, et l’index du site n’a pas bougé : abîmé en route ; rien n’est gardé, et une minute après on y revient', r.join());
  { c = prends(); const N = miniature(Object.assign({}, F1, { [c]: autre(F1[c]) }), D1); sur(c, () => null); net.fichiers = N.fichiers; r = [await code(fam(c)), combien(c), await code(fam(c)), combien(c), rangee(c)]; net.fichiers = E1.fichiers; verifie(r.join() === 'change,2,change,2,false', 'le site vient d’être mis à jour, son index le prouve : « change », sans redemander', r.join()); }
  c = prends(); const page = new Uint8Array(Buffer.from('<!DOCTYPE html><html><title>Bienvenue sur le wifi</title>' + ' '.repeat(3000))); sur(c, () => page); r = [await code(fam(c)), combien(c), rangee(c)]; avance += 46000; net.panne = null; verifie(r.join() === 'reseau,3,false' && !C.refusee(...numeros(c)) && pareil(await fam(c), c), 'une page du wifi de l’hôtel à la place du fichier : c’est le réseau qui manque, et une minute après elle arrive', r.join());
  c = prends(); await prendre(c); range().set([...range().keys()].find((k) => k.includes(c + '.bin')), new Uint8Array(faux)); net.demandes = []; net.panne = null; verifie(pareil(await fam(c), c) && combien(c) === 1, 'abîmé sur le téléphone : on le reprend'); range().delete([...range().keys()].find((k) => k.includes(c + '.bin'))); net.demandes = []; verifie(pareil(await prendre(c), c) && combien(c) === 1 && rangee(c), 'effacé par le téléphone : aussi');
  {
    /* illisible une fois (la mémoire manquait) n’est pas perdu : si rien ne peut le remplacer, on le garde, et il se relit */
    c = prends(); await prendre(c); const k = [...range().keys()].find((x) => x.includes(c + '.bin')), vrai = range().get(k), une = async () => { range().set(k, new Uint8Array(faux)); net.demandes = []; const l = [await code(fam(c)), range().has(k), C.refusee(...numeros(c))]; range().set(k, vrai); avance += 46000; l.push(pareil(await fam(c), c), combien(c)); return l.join(); };
    net.enLigne = false; r = [await une()]; net.enLigne = true; net.panne = () => 'coupe'; r.push(await une()); net.panne = null;
    verifie(r.every((x) => x === 'abime,true,true,true,0'), 'illisible une fois sans Internet, ou sur un Wi-Fi qui ne mène nulle part : elle reste sur le téléphone, et une minute après elle se lit', r.join(' ; '));
    const kb = [...range().keys()].find((x) => /base\.bin/.test(x)), base = range().get(kb); C.oublier(); net.enLigne = false; range().set(kb, new Uint8Array(base.length)); q = await C.base().catch((e) => e); r = [q.code, range().has(kb)]; range().set(kb, base); r.push(!!(await C.base().catch(() => null)));
    net.enLigne = true; verifie(r.join() === 'abime,true,true' && /reconnectez-vous un instant/.test(q.message), 'la base de l’Europe aussi : « Réessayer » suffit, toujours sans Internet', r.join() + ' : ' + q.message); await C.base();
  }
  c = prends(); q = [new AbortController(), new AbortController()]; net.demandes = []; net.arretes = 0; net.delai = 30; r = [code(fam(c, { signal: q[0].signal })), fam(c, { signal: q[1].signal })]; setTimeout(() => q[0].abort(), 50); r = [await r[0], pareil(await r[1], c)]; verifie(r[0] === 'annule' && r[1] && combien(c) === 1 && !net.arretes, 'deux demandeurs, l’un renonce : l’autre est servi');
  c = prends(); q = new AbortController(); r = code(fam(c, { signal: q.signal })); setTimeout(() => q.abort(), 50); r = await r; await new Promise((f) => setTimeout(f, 600)); verifie(r === 'annule' && net.arretes === 1 && !rangee(c), 'tous renoncent : la demande s’arrête');
  net.demandes = []; r = [reste[ici], reste[ici + 1], reste[ici + 2], reste[ici + 3], reste[ici + 4], reste[ici + 5], reste[ici + 6], reste[ici + 7], reste[ici + 8]]; q = new AbortController(); r = r.map((x, k) => code(fam(x, { priorite: [5, 5, 5, 5, 5, 5, 900, 100, 300][k], signal: k === 8 ? q.signal : null }))); setTimeout(() => q.abort(), 30); r = await Promise.all(r);
  verifie(r[8] === 'annule' && dem().length === 8 && dem()[6] === 't/' + reste[ici + 7] + '.bin' && dem()[7] === 't/' + reste[ici + 6] + '.bin' && net.deFront === 6, 'file d’attente : six de front, puis les plus proches ; qui renonce n’est jamais demandé', r.join(' ')); net.delai = 0;
  {
    /* des données bien arrivées mais illisibles */
    const casse = Object.assign({}, F1), z = cle(par(6)[2]); casse[z] = Buffer.concat([F1[z].subarray(0, 700), Buffer.alloc(F1[z].length - 700, 3)]); neuf(); sert(miniature(casse, D1)); await C.base(); net.demandes = [];
    r = [await code(fam(z)), combien(z), await code(fam(z)), combien(z), C.refusee(...numeros(z))]; verifie(r.join() === 'abime,2,abime,2,true' && tel.ouvertes - tel.fermees < 400, 'illisible : repris une fois, puis refusé sans redemander', r.join()); sert(E1);
  }

  titre('Le chargeur : hors ligne, et fermé en plein chargement');
  neuf(); net.enLigne = false; r = await C.base().catch((e) => e); verifie(r.code === 'hors-ligne' && /hors ligne/.test(r.message) && !/undefined|NaN/.test(r.message) && (await code(C.poids({ route: [], rayon: 0 }))) === 'hors-ligne', 'hors ligne la première fois : il le dit', r.message);
  neuf(); net.delai = 4; q = new AbortController(); r = C.base({ signal: q.signal, progres: () => { if (net.demandes.length > 12) q.abort(); } }); r = await code(r); await attends(() => [...range().keys()].length > 2); const deja = [...range().keys()].length; verifie(r === 'annule' && C.prete() === null && deja > 2 && ![...range().keys()].some((k) => /europe\.json/.test(k)), 'fermé en plein chargement : tout s’arrête, ce qui est arrivé reste', deja + ' fichiers');
  p = await C.poids({ route: [], rayon: 0 }); net.demandes = []; net.delai = 0; await C.base(); verifie(p.baseManquants < p.base && net.demandes.length < 2 + par(8).length + par(9).length + par(10).length && !dem().includes('base.bin'), 'rouvert : il reprend où il en était', net.demandes.length + ' demandes');
  net.enLigne = false; r = await C.garderRoute({ route: [B.aeroport('LOWI'), B.aeroport('LSGG')], rayon: 40000 }).catch((e) => e); q = await C.toutGarder({ force: true }).catch((e) => e); net.enLigne = true; verifie([r, q].every((e) => e.code === 'hors-ligne' && /déjà arrivé est gardé/.test(e.message) && !/pas encore/.test(e.message)), 'garder une route, ou tout, sans réseau : la carte est là, on ne dit pas que l’Europe manque', r.message);
  await C.plafond(150e6); await prendre(L3); relance(); net.enLigne = false; await C.base(); r = [pareil(await fam(L3), L3), pareil(await fam(cle(par(9)[0])), cle(par(9)[0])), await code(fam(L5)), C.refusee(...numeros(L5)), C.refusee(...numeros(L3))]; verifie(!net.demandes.length && r.join() === 'true,true,hors-ligne,true,false', 'hors ligne ensuite : on vole avec ce qui est là, sans une seule demande', r.join());

  titre('Le chargeur : garder une route, garder tout');
  neuf(); const R = [B.aeroport('LOWI'), B.aeroport('LSGG')], RT = { route: R, rayon: 40000 }; await C.base(); p = await C.poids(RT); const avant = await C.place(); net.demandes = []; net.deFront = 0; pas.length = 0; q = await C.garderRoute({ route: R, rayon: 40000, progres: (part, texte, o) => pas.push([part, o]) }); r = await C.poids(RT);
  const liste = C._deRoute(C.prete(), R, 40000); verifie(liste.length > 8 && ['LOWI', 'LSGG'].every((id) => { const a = B.aeroport(id); return [1, 2, 3, 4, 5, 6, 7].every((n) => { const k = n + '/' + Math.floor(a.x / 4096 / 2 ** n) + '/' + Math.floor(a.z / 4096 / 2 ** n); return !F1[k] || liste.some((f) => f.cle === 't/' + k); }); }) && !liste.some((f) => /LFPG/.test(f.cle)), 'une route prend tous les étages à ses deux bouts, et rien à 400 km de là', liste.length + ' fichiers');
  verifie(p.route > 0 && p.routeManquants === p.route && q.complet && q.octets === p.route && r.routeManquants === 0 && r.garde === avant.octets + p.route && net.deFront <= 4 && pas[pas.length - 1][0] === 1 && pas.every((x, k) => !k || x[0] >= pas[k - 1][0]), 'garderRoute : exactement ce que poids annonçait', p.route + ' octets');
  relance(); net.enLigne = false; await C.base(); r = []; for (const f of liste.filter((x) => x.cle[0] === 't')) r.push(await code(C.famille(...numeros(f.cle.slice(2))))); verifie(r.every((x) => x === 'arrivé'), 'et hors ligne, toute la route s’ouvre', r.length + ' familles');
  relance(); const gros = (n) => { const l = Object.assign({}, F1); CLES.filter((k) => k[0] > 2 && k[0] < 7).forEach((k) => { l[cle(k)] = autre(F1[cle(k)], n); }); return l; }, G1 = gros(1.5e6), EG = miniature(G1, D1); neuf(); sert(EG); await C.base(); await C.garderRoute(RT); C.autour(A.x, A.z);
  const bords = CLES.filter((k) => k[0] > 2 && k[0] < 7 && !rangee(cle(k)) && Math.hypot((k[1] + 0.5) * 4096 * 2 ** k[0] - A.x, (k[2] + 0.5) * 4096 * 2 ** k[0] - A.z) > 3 * 4096 * 2 ** k[0]).slice(0, 4).map(cle), proches = CLES.filter((k) => k[0] > 0 && k[0] < 8 && Math.floor(A.x / 4096 / 2 ** k[0]) === k[1] && Math.floor(A.z / 4096 / 2 ** k[0]) === k[2]).map(cle);
  for (const x of proches) await prendre(x); for (const x of bords) { avance += 60000; await prendre(x); } p = await C.place(); for (const x of bords.slice(0, 2)) { avance += 60000; await fam(x); }
  r = await C.plafond(p.octets - 2e6); verifie(r.octets <= p.octets - 2e6 && r.plafond === p.octets - 2e6 && !rangee(bords[2]) && !rangee(bords[3]) && rangee(bords[0]) && rangee(bords[1]), 'le plafond baisse : le moins récemment servi s’en va d’abord', (p.octets / 1e6).toFixed(1) + ' → ' + (r.octets / 1e6).toFixed(1) + ' Mo');
  r = await C.plafond(1e6); verifie(!rangee(bords[0]) && !rangee(bords[1]) && proches.every(rangee) && liste.every((f) => [...range().keys()].some((k) => k.includes(f.cle.slice(2) + '.bin') || f.cle[0] === 'a')) && [...range().keys()].filter((k) => /t\/(8|9|10)\/|base\.bin|azur|europe\.json/.test(k)).length === 3 + par(8).length + par(9).length + par(10).length, 'mais jamais la base, ni la route gardée, ni ce qui entoure l’avion', (r.octets / 1e6).toFixed(1) + ' Mo');
  await C.plafond(r.octets + 2e6); avance += 1000; for (const x of bords.slice(0, 3)) { avance += 1000; await prendre(x); } await attends(() => !rangee(bords[0])); r = await C.place(); verifie(r.octets < r.plafond && !rangee(bords[0]) && rangee(bords[2]), 'au-delà du plafond, le ménage se fait tout seul', (r.octets / 1e6).toFixed(1) + ' sur ' + (r.plafond / 1e6).toFixed(1) + ' Mo');
  net.lien = { saveData: true }; q = await C.toutGarder({}); net.lien = undefined; verifie(q.attend === true && !q.complet, 'garder toute l’Europe attend une bonne connexion'); q = await C.toutGarder({ force: true }); r = await C.place(); verifie(q.complet && r.toutManquants === 0 && r.octets > r.plafond && CLES.every((k) => rangee(cle(k))), 'sauf si on insiste : tout y est, plafond ou pas', (r.octets / 1e6).toFixed(1) + ' Mo');
  r = await C.plafond(150e6); await C.plafond(1e6); verifie(r.octets > 1e7 && (await C.place()).octets < r.octets, 'choisir un plafond, c’est ne plus tout garder');
  {
    /* « toute l’Europe » interrompue : rien de ce qui est arrivé ne s’efface, même la place permise dépassée, l’appli rouverte et une tuile neuve ; la reprise ne prend que le reste */
    neuf(); sert(EG); await C.base(); await C.plafond(1e6); net.delai = 3; q = new AbortController(); r = await code(C.toutGarder({ force: true, signal: q.signal, progres: (part) => { if (part > 0.5) q.abort(); } })); net.delai = 0; await new Promise((f) => setTimeout(f, 60)); const arrives = [...range().keys()].filter((k) => !/json$/.test(k));
    relance(); await C.base(); p = await C.place(); const neuve = CLES.map(cle).find((k) => !rangee(k)); await prendre(neuve); await new Promise((f) => setTimeout(f, 60)); const reste = arrives.every((k) => range().has(k)); net.demandes = []; q = await C.toutGarder({ force: true });
    verifie(r === 'annule' && p.octets > 2 * p.plafond && p.toutManquants > 0 && reste && q.complet && q.octets < 0.6 * EG.octets && net.demandes.length < CLES.length + 1 - arrives.length + 4, 'arrêté en route : ce qui est arrivé reste d’une partie à l’autre, et la reprise ne prend que le reste', [r, (p.octets / 1e6).toFixed(1) + ' Mo gardés', reste, (q.octets / 1e6).toFixed(1) + ' Mo repris', net.demandes.length + ' demandes'].join(', '));
    neuf(); sert(EG); await C.base(); await C.plafond(poidsRange() + 2e6); tel.limite = poidsRange() + 12e6; r = await code(C.toutGarder({ force: true })); p = await C.place(); q = JSON.parse(Buffer.from(range().get(SITE + 'data/europe/usage.json')).toString());
    verifie(r === 'place' && p.octets <= p.plafond && p.octets === poidsRange() && q.tout === false, 'le téléphone n’a pas la place pour tout : il le dit, et rend celle qu’il a prise', [r, (p.octets / 1e6).toFixed(1) + ' sur ' + (p.plafond / 1e6).toFixed(1) + ' Mo'].join(', '));
  }

  neuf(); sert(EG); await C.base(); await C.garderRoute(RT); for (const x of bords.concat(bords[0])) { avance += 60000; await prendre(x); } await C.plafond(149e6); relance(); await C.base(); p = await C.place(); r = await C.plafond(p.octets - 2e6);
  verifie(p.plafond === 149e6 && !rangee(bords[1]) && !rangee(bords[2]) && rangee(bords[0]) && rangee(bords[3]) && liste.every((f) => f.cle[0] === 'a' || rangee(f.cle.slice(2))), 'd’une partie à l’autre, il se souvient de la place permise, des routes gardées et de ce qui a servi');

  titre('Le chargeur : téléphone plein');
  neuf(); sert(EG); await C.base(); tel.limite = poidsRange() + 4e6; for (const x of bords.slice(0, 2)) { avance += 1000; await prendre(x); } avance += 1000; await prendre(bords[2]); r = rangee(bords[2]) && !rangee(bords[0]); verifie(r && rangee(cle(par(9)[0])), 'plus de place : les plus anciens s’en vont, le nouveau entre');
  neuf(); tel.limite = 3e5; sert(E1); await C.base(); net.demandes = []; r = [pareil(await fam(L1), L1), pareil(await fam(cle(par(9)[0])), cle(par(9)[0])), await code(C.garderRoute(RT))]; verifie(r.join() === 'true,true,place' && !dem().some((x) => /^t\/(8|9|10)\//.test(x)) && ![...range().keys()].some((k) => /europe\.json/.test(k)), 'plus du tout de place : on joue quand même, et « garder » dit pourquoi il refuse', r.join());
  { const vrai = globalThis.caches; neuf(); globalThis.caches = undefined; C.oublier(); await C.base(); r = [pareil(await fam(L1), L1), await code(C.garderRoute(RT)), (await C.place()).octets]; globalThis.caches = vrai; verifie(r.join() === 'true,place,0', 'navigation privée, sans cache : pareil', r.join()); }

  titre('Le chargeur : deux versions des données');
  neuf(); sert(E1); await C.base(); await prendre(L3); await prendre(L5); const F2 = Object.assign({}, F1), n9 = cle(par(9)[1]); F2[L3] = autre(F1[L3]); F2[n9] = autre(F1[n9]); const E2 = miniature(F2, D1), E3 = miniature(Object.assign({}, F2, { [n9]: autre(F2[n9], 90) }), D1), quelle = () => JSON.parse(Buffer.from(range().get(SITE + 'data/europe/europe.json')).toString()).version;
  relance(); sert(E2); r = await C.base(); verifie(r.version === E2.T.version && quelle() === E2.T.version && dem().sort().join() === ['azur.webp', 'base.bin', 'europe.json', 't/' + n9 + '.bin'].join(), 'une mise à jour ne reprend que ce qui a changé', dem().join(', ')); q = [...range().keys()]; verifie(!q.some((k) => k.includes(E1.T.version)) && q.filter((k) => k.includes('/' + n9 + '.')).length === 1 && !rangee(L3) && rangee(L5), 'l’ancien s’en va, l’inchangé reste');
  relance(); sert(E3); net.panne = (nom) => (nom === chemin(n9) ? 'coupe' : null); r = await C.base(); verifie(r.version === E2.T.version && quelle() === E2.T.version && pareil(await fam(n9), n9), 'la nouvelle version n’arrive pas en entier : on vole avec l’ancienne'); relance(); r = await C.base(); verifie(r.version === E3.T.version && quelle() === E3.T.version && ![...range().keys()].some((k) => k.includes(E2.T.version)), 'la fois d’après, elle arrive');
  relance(); net.panne = (nom) => (/europe\.json/.test(nom) ? 500 : null); r = await C.base(); relance(); net.panne = (nom) => (/europe\.json/.test(nom) ? 'muet' : null); const muet = performance.now(); q = await C.base(); verifie(r.version === E3.T.version && q.version === E3.T.version, 'europe.json en panne ou muet : la version du téléphone sert'); verifie(performance.now() - muet < 3000, 'et elle sert au bout de 2,5 secondes, sans attendre trois fois 25 secondes');
  neuf(); sert(E3); net.panne = (nom) => (/base\.bin/.test(nom) ? new Uint8Array(E2.fichiers.get('data/europe/base.bin')) : null); r = await C.base().catch((e) => e); net.panne = null; q = await C.base(); verifie(r.code === 'abime' && /Réessayez dans un moment/.test(r.message) && q.version === E3.T.version, 'site en pleine mise en ligne, l’index déjà neuf et la base encore vieille : il propose d’attendre un moment, et « Réessayer » réessaie', r.message);
  neuf(); sert(E3); net.panne = (nom, fois) => (/europe\.json/.test(nom) && !fois ? new Uint8Array(E2.fichiers.get('data/europe/europe.json')) : null); r = await C.base().catch((e) => e); net.panne = null; q = await C.base(); verifie(r.code === 'change' && /mises à jour/.test(r.message) && q.version === E3.T.version, 'l’index change pendant le chargement : il le dit, et « Réessayer » prend le nouveau', r.message);
  neuf(); sert(E3); net.panne = (nom) => (/base\.bin/.test(nom) ? page : null); r = await C.base().catch((e) => e); net.panne = null; q = await C.base(); verifie(r.code === 'reseau' && !/mises à jour|abîmé/.test(r.message) && q.version === E3.T.version, 'la page du wifi à la place de la base : il manque du réseau, rien d’autre', r.message);

  titre('Le chargeur : vider, et les vieux téléphones');
  relance(); await C.base(); await C.plafond(80e6); net.delai = 5; r = code(C.garderRoute(RT)); await new Promise((f) => setTimeout(f, 100)); await C.vider(); r = await r; await new Promise((f) => setTimeout(f, 200)); p = await C.place(); verifie(r === 'annule' && C.prete() === null && p.octets === 0 && p.fichiers === 0 && p.plafond === 80e6 && [...range().keys()].length === 1, 'vider : tout s’arrête et s’efface, la place permise reste', r);
  r = C.base(); await new Promise((f) => setTimeout(f, 30)); await C.vider(); r = await code(r); net.delai = 0; verifie(r === 'annule' && (await C.base()) === C.prete(), 'même en pleine ouverture ; et tout se redemande');
  { /* sans AVIF, chaque photo fine est un morceau de celle de l’étage 5, pris au bon endroit avec un point de plus tout autour ; le reste de la tuile ne change pas */
    const dessins = [], cree = document.createElement; document.createElement = () => { const x = cree().getContext(), q = { getContext: () => x }; x.fillRect = () => {}; x.drawImage = (...a) => { if (a.length === 9) { q.pris = a.slice(1); dessins.push(a[0]); } }; return q; };
    neuf(); tel.avif = false; await C.base(); const l = await Promise.all([L1, L2, L3, L5].map(fam)); r = [await C.avif(), l.every((x, k) => pareil(x, [L1, L2, L3, L5][k])), await code(C.images(...numeros(L5))), C.refusee(...numeros(L5)), pareil(await fam(cle(par(6)[0])), cle(par(6)[0]))];
    verifie(r.join() === 'false,true,absent,false,true', 'sans AVIF (iPhone d’avant iOS 16) : toutes les tuiles, avec la photo de l’étage 5', r.join());
    let faux = 0, vus = 0; for (const t of l.flat()) if (t && t !== 'mer') { const s = 512 >> (5 - t.n), e = 5 - t.n, [x, y, w, h, a, b, c, d] = t.photo.pris; vus++; if (x + 1 !== (t.i & (1 << e) - 1) * s || y + 1 !== (t.j & (1 << e) - 1) * s || w !== s + 2 || h !== w || a !== -256 / s || b !== a || c !== 256 - 2 * a || d !== c || t.photo.width !== 256) faux++; }
    verifie(!faux && vus > 3 && new Set(dessins).size <= 4, 'chacune y prend son morceau, et l’étage 5 ne se déplie qu’une fois', vus + ' tuiles, ' + new Set(dessins).size + ' photos larges'); tel.avif = true; document.createElement = cree;
  }

  titre('Le chargeur : l’ouvrier');
  /* un ouvrier à part, qui n’a rien de la page : son propre monde, ses messages copiés */
  const { resolveObjectURL } = require('buffer'); let crees = 0, tombe = false, perd = null;
  globalThis.Worker = function (u) {
    crees++; const w = this, monde = vm.createContext({ TextDecoder, Blob, setTimeout, console }), copie = (m, cede) => structuredClone(m, { transfer: (cede || []).filter((x) => x && x.byteLength !== undefined) }); let fini = false;
    monde.self = monde; monde.OffscreenCanvas = globalThis.OffscreenCanvas; monde.createImageBitmap = (b) => (b.type === 'image/avif' && !tel.avif ? Promise.reject(new Error('type')) : Promise.resolve({ width: 512, height: 512 })); monde.postMessage = (m, cede) => { const d = copie(m, cede); if (perd && d.r) d.r.filles.forEach((t) => { if (t && t.photo) perd(t); }); setImmediate(() => { if (!fini) w.onmessage({ data: d }); }); };
    const pret = resolveObjectURL(u).text().then((src) => { vm.runInContext(src, monde); }); w.postMessage = (m, cede) => { const d = copie(m, cede); pret.then(() => { if (tombe) w.onerror({ preventDefault: () => {} }); else if (!fini) monde.onmessage({ data: d }); }); }; w.terminate = () => { fini = true; };
  };
  neuf(); await C.base(); r = []; for (const x of [L1, L2, L3, L5, cle(par(7)[0])]) r.push(pareil(await fam(x), x)); const mot = await fam(L3); q = await C.detail('LFPG'); verifie(crees === 1 && r.every((x) => x) && mot.some((t) => t && t.teinte && t.sombre) && q.voies[0].p.join() === '-300,-300,300,-300,300,-100' && q.batiments.length === 1, 'dans l’ouvrier, exactement les mêmes tuiles et les mêmes détails, sans rien emprunter à la page', r.join());
  tel.avif = false; r = await fam(cle(par(6)[1])); tel.avif = true; verifie(pareil(r, cle(par(6)[1])), 'une photo que l’ouvrier ne sait pas lire se lit sur la page'); { const casse = Object.assign({}, F1); casse[L5] = Buffer.concat([F1[L5].subarray(0, 700), Buffer.alloc(F1[L5].length - 700, 3)]); neuf(); sert(miniature(casse, D1)); await C.base(); verifie(await code(fam(L5)) === 'abime' && pareil(await fam(L3), L3), 'un fichier illisible ne l’arrête pas'); sert(E1); }
  /* Safari sur une machine sans carte graphique : l’image déjà dépliée n’arrive pas, ou arrive vide. La tuile n’en est pas abîmée : son fichier reste, et la page relit la photo */
  { const lit = async (f) => { neuf(); await C.base(); perd = f; const n = net.demandes.length, l = await Promise.all([L1, L2, L3, L5].map((x) => fam(x).then((y) => pareil(y, x)))); perd = null; return l.join() + ', ' + (net.demandes.length - n) + ' demandes, ' + C.refusee(...numeros(L5)); }, sain = await lit(null);
    for (const [mot2, f] of [['absente', (t) => { t.photo = null; }], ['vide', (t) => { t.photo = { width: 0, height: 0 }; }]]) { r = await lit(f); verifie(/^true,true,true,true, /.test(r) && r === sain, 'l’image de l’ouvrier arrive ' + mot2 + ' : la page la relit, sans rien redemander', r + ' ; sain : ' + sain); } }
  neuf(); await C.base(); tombe = true; r = await Promise.all([L1, L2, L3].map((x) => fam(x).then((l) => pareil(l, x)))); verifie(r.join() === 'true,true,true' && pareil(await fam(L5), L5), 'l’ouvrier tombe : la page prend le relais'); delete globalThis.Worker;

  let sol = null; try { sol = require(path.join(RACINE, 'js/sim/europe-sol.js')) || GG.sim.europeSol; } catch (e) { sol = GG.sim.europeSol; }
  if (sol && sol.portee) verifie([1, 2, 3, 4, 5, 6, 7].every((n) => proche(sol.portee(n), C._portee[n] * 4096 * 2 ** n, 1)), 'une route gardée va aussi loin que ce que le sol affine');
}
let fini = false;
process.on('exit', () => { if (!fini) { console.log('\n1 ÉCHEC(S) : le chargeur attend encore quelque chose qui ne viendra plus'); process.exitCode = 1; } });
chargeur().catch((e) => verifie(false, 'le chargeur s’est arrêté', e && e.stack || e)).then(() => {
  fini = true; console.log('\n' + (rates.length ? rates.length + ' ÉCHEC(S) : ' + rates.join(' ; ') : 'L’Europe : tout est bon (' + ok + ').') + '  ' + ((performance.now() - depart) / 1000).toFixed(1) + ' s'); process.exit(rates.length ? 1 : 0);
});
