/* Ciel d’Azur : la météo (js/sim/avion-meteo.js), testée seule, puis avec le vrai modèle de vol et le vrai relief. */
'use strict';
const fs = require('fs'), path = require('path'), v8 = require('v8'), vm = require('vm');
const R = path.join(__dirname, '..');
const O = require(R + '/js/sim/outils.js'), V = require(R + '/js/sim/avion-vol.js'), M = require(R + '/js/sim/avion-meteo.js'), W = require(R + '/js/sim/monde.js');
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
const T0 = Date.now(), DEG = 180 / Math.PI, KT = V.KT;
const f = (x, d) => x.toFixed(d === undefined ? 1 : d), borne = (v, a, b) => v < a ? a : v > b ? b : v;
let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n + (e ? '  [' + e + ']' : '')); else { failures++; console.log('  FAIL ' + n + (e ? '  [' + e + ']' : '')); } }
const s = { x: 0, y: 0, z: 0 }, FIXE = { relief: false, remous: 0 };
const RAFALE = (x) => M.creer({ type: 'beau', graine: 2, options: Object.assign({ vent: { de: 0, force: 3, rafales: 0 }, rafales: [Object.assign({ x: 0, z: 0, force: 17, rayon: 900, debut: 0, duree: 600, vitesse: 0 }, x)] }, FIXE) });

/* le vrai relief, sans image */
const D = R + '/data/cote-azur/', donnees = { monde: JSON.parse(fs.readFileSync(D + 'monde.json')) };
['relief', 'rivage', 'vegetation', 'batiments', 'routes', 'loin'].forEach(n => { const b = fs.readFileSync(D + n + '.bin'); donnees[n] = O.lirePaquet(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); });
const monde = W.physique(donnees);
/* un type de temps, seul dans un Node tout neuf : voir cout() */
if (process.argv[2] === '--objets') { console.log(octets(ventDe(process.argv[3]))); process.exit(0); }

/* ================================================================== 0. le ciel de l’orage, au crépuscule */
console.log('Ciel');
{
  /* luminance du ciel juste au-dessus et juste au-dessous de l’horizon, dos au soleil : c’est leur écart qui dessine l’horizon */
  const ciel = (h, nuages, visibilite, base) => {
    const so = { x: 0, y: 0, z: 0 }, lu = { x: 0, y: 0, z: 0 }, a = W.atmosphere(), c = [0, 0, 0]; W.astre(h, 12.5, 0, so); W.astre(h, 24.5, 7 / DEG, lu); const l = Math.hypot(so.x, so.z), k = borne((so.y + 0.15) / 0.16, 0, 1);
    a.preparer({ y0: 300, sel: so.y, visibilite: visibilite, nuages: nuages, base: base, nuit: 1 - k * k * (3 - 2 * k), lune: borne(lu.y * 1.6, 0, 1) }); for (let j = 0; j < a.lignes; j++) a.ligne(j); a.finir();
    return [0.03, -0.05].map((y) => { a.lire(-so.x / l * Math.sqrt(1 - y * y), y, -so.z / l * Math.sqrt(1 - y * y), so.x / l, so.z / l, c); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; });
  };
  const o = ciel(19, 1, 9000, 750), n = ciel(23, 0.2, 40000, 1300);
  check('orage au crépuscule : une trouée claire dessine l’horizon', o[0] > 2 * o[1] && o[0] > 0.02, f(o[0], 3) + ' au-dessus, ' + f(o[1], 3) + ' au-dessous');
  check('nuit claire : inchangée', n[0] > 0.015 && n[0] < 0.045 && n[1] < n[0], f(n[0], 3) + ' et ' + f(n[1], 3));
}

/* ================================================================== 1. les champs */
console.log('Champs de vent');
{
  /* divergence et plus forte pente du champ, par différences centrées */
  function divergence(t, x, y, z, T, e) {
    const g = [[e, 0, 0], [0, e, 0], [0, 0, e]].map(d => { t.vent(x + d[0], y + d[1], z + d[2], T, s); const a = [s.x, s.y, s.z]; t.vent(x - d[0], y - d[1], z - d[2], T, s); return [(a[0] - s.x) / 2 / e, (a[1] - s.y) / 2 / e, (a[2] - s.z) / 2 / e]; });
    let n = 0; g.forEach(l => l.forEach(q => { n += q * q; }));
    return [g[0][0] + g[1][1] + g[2][2], Math.sqrt(n)];
  }
  const cas = {
    'rafale descendante': RAFALE(), 'front de rafales': M.creer({ type: 'beau', options: Object.assign({ front: { x: 0, z: 0, debut: -400, force: 12, vitesse: 5 } }, FIXE) }),
    'inversion': M.creer({ type: 'inversion', graine: 4, options: FIXE }), 'cellule orageuse': M.creer({ type: 'beau', options: Object.assign({ cellules: [{ x: 0, z: 0, force: 1, debut: -900, vitesse: 0 }] }, FIXE) }),
    'cellule et remous': M.creer({ type: 'beau', options: { relief: false, cellules: [{ x: 0, z: 0, force: 1, debut: -900, vitesse: 0 }] } }), 'ondes du mistral': M.creer({ type: 'mistral', graine: 7, monde: monde, options: { remous: 0 } })
  };
  Object.keys(cas).forEach(n => {
    const h = O.hasard(5); let sd = 0, sg = 0, k = 0;
    for (let i = 0; i < 1500; i++) {
      const onde = n === 'ondes du mistral', loin = onde ? 20000 : 3000, x = (h() - 0.5) * 2 * loin, z = (h() - 0.5) * 2 * loin;
      /* les ondes prennent le relais du vent de pente de monde.vent : on les juge seules au-dessus de 1 200 m du sol */
      const r = divergence(cas[n], x, (onde ? monde.hauteur(x, z) + 1200 : 60) + h() * 1600, z, 250, 1);
      sd += r[0] * r[0]; sg += r[1] * r[1]; k++;
    }
    sd = Math.sqrt(sd / k); sg = Math.sqrt(sg / k);
    check(n + ' : l’air ne se crée ni ne se perd', sg > 1e-5 && sd < 0.07 * sg, 'divergence ' + (100 * sd / sg).toFixed(2) + ' % des variations du vent (' + f(sg * 1000, 2) + ' m/s par km)');
  });

  /* rafale descendante : intensités et ordre des événements sur un axe d’approche */
  [10, 17, 25].forEach(F => {
    const t = RAFALE({ force: F }); let pt = 0, pd = 0, hp = 0;
    for (let y = 5; y < 1500; y += 5) for (let x = 0; x < 2600; x += 40) { t.vent(x, y, 0, 240, s); if (s.x > pt) { pt = s.x; hp = y; } pd = Math.min(pd, s.y); }
    check('rafale de ' + F + ' m/s : le vent annoncé est bien celui du champ', Math.abs(pt - F) < 0.09 * F && hp > 25 && hp < 90 && pd < -0.6 * F && pd > -1.6 * F, 'pointe ' + f(pt) + ' m/s à ' + hp + ' m du sol, descendante jusqu’à ' + f(pd) + ' m/s');
  });
  const t = RAFALE(), ligne = [2200, 1300, 700, 0, -700, -1300, -2200].map(z => { t.vent(0, 100, z, 240, s); return [z, s.z, s.y]; });          /* on vole vers le nord : z décroît ; vent vers le sud (+z) = de face */
  check('traversée dans l’ordre : vent de face, descendante, vent arrière', ligne[2][1] > 12 && ligne[3][2] < -4 && Math.abs(ligne[3][1]) < 1 && ligne[4][1] < -12, ligne.map(l => 'à ' + l[0] + ' m : ' + f(l[1]) + ' / ' + f(l[2])).join(' ; '));
  t.vent(0, 0, 700, 240, s);
  check('au ras du sol, l’air ne traverse pas la piste', s.y === 0 && Math.abs(s.x) + Math.abs(s.z) < 1);
  const vie = [0, 60, 120, 240, 360, 480, 600, 700].map(T => { let m = 0; for (let z = 0; z < 2500; z += 50) { t.vent(0, 60, z, T, s); m = Math.max(m, s.z); } return m; });
  check('elle naît, mûrit et meurt en dix minutes', vie[0] === 0 && vie[3] > 15 && vie[5] < 0.75 * vie[3] && vie[6] === 0 && vie[7] === 0, vie.map(q => f(q)).join(' → ') + ' m/s');
  const g = RAFALE({ vitesse: 5, route: 90 }); let ou = 0, best = 0;
  for (let x = -3000; x < 4000; x += 50) { g.vent(x, 300, 0, 300, s); if (s.y < best) { best = s.y; ou = x; } }
  check('elle se déplace', Math.abs(ou - 1500) < 120, 'après 300 s à 5 m/s : ' + ou + ' m');

  /* front : le vent tourne et forcit d’un coup */
  const fr = cas['front de rafales'], x0 = 1800 + 5 * 640, avant = fr.vent(x0 + 700, 50, 0, 240, {}), apres = fr.vent(x0 - 700, 50, 0, 240, {}), nez = fr.vent(x0 + 90, 500, 0, 240, {});
  check('front de rafales : calme devant, vent fort derrière, air soulevé au passage', Math.abs(avant.x) < 0.5 && apres.x > 5 && nez.y > 0.6, 'devant ' + f(avant.x) + ', derrière ' + f(apres.x) + ' m/s, ascendance ' + f(nez.y) + ' m/s');
  /* inversion */
  const iv = M.creer({ type: 'inversion', graine: 4 }), q = iv.inversion, bas = iv.vent(100, q.y - 90, 0, 0, {}), haut = iv.vent(100, q.y + 90, 0, 0, {}), nh = Math.hypot(haut.x, haut.z), nb = Math.hypot(bas.x, bas.z);
  check('inversion : un autre vent au-dessus', nb < 0.5 && Math.abs(nh - q.force) < 1, f(nb) + ' m/s dessous, ' + f(nh) + ' m/s au-dessus de ' + f(q.y, 0) + ' m');
  /* cellule */
  const ce = cas['cellule orageuse']; let up = 0, dn = 0;
  for (let x = -5000; x <= 5000; x += 200) for (let z = -5000; z <= 5000; z += 200) { ce.vent(x, 4000, z, 250, s); up = Math.max(up, s.y); ce.vent(x, 800, z, 250, s); dn = Math.min(dn, s.y); }
  check('orage : ascendance en altitude, air qui retombe dessous', up > 12 && up < 25 && dn < -4 && dn > -15, '+' + f(up) + ' m/s à 4 000 m, ' + f(dn) + ' m/s à 800 m');
  /* remous */
  const rm = cas['cellule et remous']; let e2 = 0; for (let i = 0; i < 4000; i++) { rm.vent(200 + i * 3, 1500, 100, 250, s); const a = [s.x, s.y, s.z]; ce.vent(200 + i * 3, 1500, 100, 250, s); if (i < 500) e2 += ((a[0] - s.x) ** 2 + (a[1] - s.y) ** 2 + (a[2] - s.z) ** 2) / 3; }
  check('au cœur de l’orage, de vraies turbulences', Math.sqrt(e2 / 500) > 2.5 && Math.sqrt(e2 / 500) < 8, f(Math.sqrt(e2 / 500)) + ' m/s efficaces par axe');
  rm.remous(0, 1500, 0); check('remous() le dit', rm.remous(0, 1500, 0) > 3 && RAFALE().remous(9000, 100, 9000) === 0);

  /* ondes */
  const on = cas['ondes du mistral']; let mi = 0, ma = 0, pres = 0;
  for (let x = -27000; x <= 27000; x += 600) for (let z = -19000; z <= 19000; z += 600) { on.vent(x, 1500, z, 0, s); mi = Math.min(mi, s.y); ma = Math.max(ma, s.y); on.vent(x, monde.hauteur(x, z) + 15, z, 0, s); pres = Math.max(pres, Math.abs(s.y)); }
  check('mistral : rabattants sous le vent des reliefs, sans doublon près du sol', mi < -2.5 && mi > -9 && ma > 2 && pres < 0.6, f(mi) + ' à +' + f(ma) + ' m/s à 1 500 m ; ' + f(pres, 2) + ' m/s au plus à 15 m du sol (la pente est déjà dans monde.vent)');
}

/* ================================================================== 2. la Comète en approche */
console.log('La Comète en approche, vrai modèle de vol');
/*
 * conduite : 'plan' (le plan de descente au manche, la vitesse aux gaz), 'rien' (commandes figées à l’entrée de la rafale),
 * 'gaz-figes' (on tient le plan au manche sans toucher aux gaz), 'remise' (plan, puis deux secondes et demie après l’alerte :
 * pleins gaz et 15° d’assiette, sans rien rentrer).
 */
function approche(mode, conduite, o) {
  const P = V.AVIONS.comete, hR = V.preparer('comete').hRepos, sol = { y: 0, nx: 0, ny: 1, nz: 0, type: 'herbe', piste: null }, dt = 1 / 60;
  const t = M.creer({ type: 'beau', graine: o.graine || 1, options: { relief: false, vent: { de: 0, force: 3, rafales: 0 }, piste: { x: 0, z: 0, cap: 0 }, rafales: o.force ? [{ avant: 2500, force: o.force, rayon: 900, debut: -200, duree: 900, vitesse: 0, cote: o.cote || 0 }] : [] } });
  const m = {
    pistes: [{ id: 'p', a: { x: 0, y: 0, z: 0 }, b: { x: 0, y: 0, z: -3000 }, largeur: 45, longueur: 3000, cap: 0, surface: 'dur' }],
    sol: (x, z) => { const p = Math.abs(x) < 22.5 && z < 60 && z > -3060; sol.type = p ? 'piste' : 'herbe'; sol.piste = p ? 'p' : null; return sol; },
    vent: t.brancher((x, y, z, T, w) => { w.x = w.y = 0; w.z = 3 * Math.min(1.4, Math.log(Math.max(y, 0.3) / 0.03 + 1) / Math.log(10 / 0.03 + 1)); return w; })
  };
  const a = V.creer('comete', { x: 0, y: hR + 7300 * Math.tan(3 / DEG), z: 7000, cap: 0, vitesse: P.vitesses.vref + 3, pente: -3, volets: 1, train: true, assistance: mode, graine: 3 });
  const c = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, freins: 0, volets: 1, train: true }, r = { hmin: 1e9, vmin: 1e9, vmax: 0, alerte: null, preavis: 0, force: 0, h: 0, issue: 'passé' };
  let it = 0, ig = a.gaz, rem = false, fige = null;
  for (let T = 0; T < 150; T += dt) {
    t.maj(dt, a);
    const k = t.cisaillement(a), vs = a.vsol, q = a.w.x * DEG, dedans = a.z < 4700, gam = Math.atan2(a.vz, vs) * DEG;
    if (k.alerte && r.alerte === null) { r.alerte = T; r.preavis = k.preavis; r.h = a.hauteur; r.texte = k.texte; }
    r.force = Math.max(r.force, k.force);
    if (conduite === 'remise' && r.alerte !== null && T > r.alerte + (o.reaction || 2.5)) rem = true;
    if (rem) {
      c.gaz = 1; c.roulis = borne(-a.roulis * 0.06 + a.w.z * 0.35, -1, 1);
      if (mode === 'assiste') c.tangage = 1; else { const qC = borne(((a.avertisseur ? a.tangage - 3 : 15) - a.tangage) * 0.7, -3, 3); it = borne(it + (qC - q) * 0.05 * dt, -0.5, 0.6); c.tangage = borne(it + (qC - q) * 0.12, -1, 1); }
      if (a.z < 0) { r.issue = 'sauvé'; break; }
    } else {
      const ev = P.vitesses.vref + 2.5 - a.vi;
      if (conduite === 'plan' || conduite === 'remise' || !dedans) { ig = borne(ig + ev * 0.0102 * dt, 0, 1); c.gaz = fige = borne(ig + ev * 0.016, 0, 1); fige = ig; } else c.gaz = fige;
      if (conduite === 'rien' && dedans) c.tangage = c.roulis = 0;
      else {
        const gC = borne(-Math.atan2(a.y - hR, Math.max(30, a.z + 300)) * DEG, -7, 1);
        if (mode === 'assiste') { const g = gC + (gC - gam) * 0.8, x = Math.min(1, Math.abs(g) / (g > 0 ? P.assiste.monte : P.assiste.descend)), u = (-0.6 + Math.sqrt(0.36 + 1.6 * x)) / 0.8; c.tangage = borne(g > 0 ? u : -u, -1, 1); }
        else { const vzC = Math.max(vs * Math.tan(gC / DEG), a.hauteur < 26 ? -0.7 - 0.12 * a.hauteur : -99), qC = borne((vzC - a.vz) / vs * DEG * 0.75, -4, 4);          /* à vingt-six mètres elle arrondit : personne ne le fait à sa place */
          it = borne(it + (qC - q) * 0.06 * dt, -0.5, 0.6); c.tangage = borne(it + (qC - q) * 0.15, -1, 1); }
        c.roulis = borne(-a.roulis * 0.06 + a.w.z * 0.35, -1, 1);
      }
    }
    V.pas(a, c, m, dt);
    if (dedans) { r.vmin = Math.min(r.vmin, a.vi); r.vmax = Math.max(r.vmax, a.vi); r.hmin = Math.min(r.hmin, a.hauteur); }
    if (a.casse) { r.issue = 'perdu'; r.z = a.z; r.cause = a.casse; break; }
    if (a.auSol) { r.issue = 'posé'; r.z = a.z; break; }
  }
  return r;
}
{
  const dire = r => r.issue + (r.z !== undefined ? ' à ' + f(r.z, 0) + ' m du seuil' : '') + ', au plus bas ' + f(r.hmin, 0) + ' m, ' + f(r.vmin / KT, 0) + ' à ' + f(r.vmax / KT, 0) + ' kt' + (r.alerte !== null ? ', alerte ' + f(r.preavis, 0) + ' s avant (hauteur ' + f(r.h, 0) + ' m, F ' + f(r.force, 2) + ')' : ', pas d’alerte');
  ['realiste', 'assiste'].forEach(mode => {
    const nom = mode === 'realiste' ? 'réaliste' : 'assisté', calme = approche(mode, 'plan', { force: 0 });
    check(nom + ', air calme : la même approche se pose, sans fausse alerte', calme.issue === 'posé' && calme.alerte === null, dire(calme));
    const rien = approche(mode, 'rien', { force: 17 }), calmeRien = approche(mode, 'rien', { force: 0 });
    check(nom + ', rafale de 17 m/s, on ne fait rien : perdu avant la piste', rien.issue === 'perdu' && rien.z > 300, dire(rien) + ' ; sans rafale, les mêmes commandes figées mènent à ' + f(calmeRien.z, 0) + ' m');
    const fige = approche(mode, 'gaz-figes', { force: 17 });
    /* le train tient mieux qu’avant (version 85) : l’avion peut rester entier, mais posé dans la nature, un kilomètre et demi trop tôt. À Nice, c’est la mer */
    check(nom + ', on tient le plan sans remettre les gaz : on n’arrive pas à la piste non plus', fige.issue === 'perdu' || fige.issue === 'posé' && fige.z > 300, dire(fige));
    [14, 17, 20].forEach(F => {
      const r = approche(mode, 'remise', { force: F });
      check(nom + ', rafale de ' + F + ' m/s, gaz remis à l’alerte : sauvé avec de la marge', r.issue === 'sauvé' && r.hmin > 100 && r.preavis > 12, dire(r));
    });
    const delai = mode === 'realiste' ? 38 : 28, tard = approche(mode, 'remise', { force: 17, reaction: delai });          /* mains exactes en réaliste, manche tiré à fond en assisté */
    check(nom + ', gaz remis ' + delai + ' secondes après l’alerte : encore rattrapable, de justesse', tard.issue === 'sauvé' && tard.hmin < 200, dire(tard));
  });
  /* l’alerte ne crie pas pour rien */
  const seuil = approche('realiste', 'plan', { force: 5 });
  check('petite rafale de 5 m/s : pas d’alerte, on se pose', seuil.alerte === null && seuil.issue === 'posé', dire(seuil));
}

/* ================================================================== 3. types sûrs, épreuves, déterminisme */
console.log('Types de temps');
{
  const SURS = ['beau', 'voile', 'couvert', 'brouillard', 'pluie', 'orage', 'mistral', 'givre', 'averses', 'levante'], EPREUVES = ['rafale', 'inversion', 'brume'];
  check('les huit types de l’interface et cinq de plus', ['beau', 'voile', 'couvert', 'brouillard', 'pluie', 'orage', 'mistral', 'givre'].every(q => M.TYPES[q]) && Object.keys(M.TYPES).length === 13 && EPREUVES.every(q => M.TYPES[q].epreuve) && SURS.every(q => !M.TYPES[q].epreuve));
  /* sur les axes de Nice et de Cannes, quinze minutes durant : ni cisaillement dangereux, ni cellule */
  const axes = [[326, 1379, 41.89, 2.8], [2302, -825, 221.89, 3.3], [-19515, 12799, 169.79, 4]];
  SURS.forEach(ty => {
    let pireF = 0, pireP = 0, moins = 0, cel = 0, pireV = 0;
    for (let g = 1; g <= 40; g++) {
      const t = M.creer({ type: ty, graine: g, monde: g <= 4 ? monde : null, options: { front: null } });          /* le front, annoncé, est jugé à part */
      cel += t.cellules.length;
      for (let T = 30; T <= 900; T += 145) {
        t.maj(T - t.temps > 5 ? 5 : 1, { x: 0, y: 300, z: 3000, temps: T });
        axes.forEach(x => {
          const ux = Math.sin(x[2] / DEG), uz = -Math.cos(x[2] / DEG), e = [];
          for (let d = 7000; d >= -200; d -= 100) { t.vent(x[0] - ux * d, x[3] + 20 + Math.max(0, d) * 0.0524, x[1] - uz * d, T, s); e.push([s.x * ux + s.z * uz, s.y]); pireV = Math.max(pireV, Math.abs(s.y)); }
          for (let i = 0; i + 10 < e.length; i++) { let w = 0; for (let j = 0; j <= 10; j++) w += e[i + j][1] / 11; const F = 70 / 9.81 * (e[i + 10][0] - e[i][0]) / 1000 - w / 70; pireF = Math.max(pireF, F); }
          pireP = Math.max(pireP, t.cellules.length ? t.pluie(x[0] - ux * 3000, x[1] - uz * 3000) - t.monde.pluie * 0 : 0);
        });
      }
      if (['orage'].includes(ty) && t.cellules.length < 2) moins++;
    }
    check('« ' + ty + ' » : quarante tirages sans piège en approche', pireF < 0.1 && (ty === 'orage' || ty === 'averses' ? pireP < 0.5 : true) && !moins, 'facteur F au pire ' + f(pireF, 3) + ', vertical ' + f(pireV) + ' m/s' + (cel ? ', ' + f(cel / 40) + ' cellules, pluie sur l’axe au plus ' + f(pireP, 2) : ''));
  });
  /* le front annoncé d’un orage : il passe sur l’aéroport entre la 5e et la 10e minute, forcit d’un coup, sans être un piège */
  let tot = 1e9, tard = 0, vMin = 9, vMax = 0, Fm = 0;
  for (let g = 1; g <= 40; g++) {
    const t = M.creer({ type: 'orage', graine: g }), ux = Math.sin(41.89 / DEG), uz = -Math.cos(41.89 / DEG); let quand = null, vx = 0;
    for (let T = 0; T <= 900; T += 5) {
      t.vent(800, 30, 0, T, s); const w = Math.hypot(s.x, s.z); vx = Math.max(vx, w); if (quand === null && w > 3) quand = T;
      const e = []; for (let d = 5000; d >= -200; d -= 100) { t.vent(326 - ux * d, 23 + Math.max(0, d) * 0.0524, 1379 - uz * d, T, s); e.push([s.x * ux + s.z * uz, s.y]); }
      for (let i = 0; i + 10 < e.length; i++) { let q = 0; for (let j = 0; j <= 10; j++) q += e[i + j][1] / 11; Fm = Math.max(Fm, 70 / 9.81 * (e[i + 10][0] - e[i][0]) / 1000 - q / 70); }
    }
    if (quand === null) tard = 1e9; else { tot = Math.min(tot, quand); tard = Math.max(tard, quand); } vMin = Math.min(vMin, vx); vMax = Math.max(vMax, vx);
  }
  check('orage : le front annoncé balaie l’aéroport entre la 5e et la 10e minute, sans piège', tot > 270 && tard < 640 && vMin > 3.5 && vMax < 9 && Fm < 0.1, 'de ' + tot + ' à ' + tard + ' s, ' + f(vMin) + ' à ' + f(vMax) + ' m/s de plus, F au pire ' + f(Fm, 3));
  let n = 0; for (let g = 1; g <= 30; g++) { const t = M.creer({ type: 'rafale', graine: g }), ux = Math.sin(41.89 / DEG), uz = -Math.cos(41.89 / DEG), d = 5600, a = { x: 326 - ux * d, y: 300, z: 1379 - uz * d, v: { x: ux * 70, y: -3.6, z: uz * 70 }, vsol: 70, vv: 70, hauteur: 300 }; t.maj(0, a); t.maj(1, { x: a.x, y: 300, z: a.z, temps: 120 }); if (t.cisaillement(a).alerte) n++; }
  check('« rafale » : l’alerte sonne à 5 km du seuil, à chaque tirage', n === 30, n + ' sur 30');

  /* déterminisme et indépendance de la cadence */
  Object.keys(M.TYPES).forEach(ty => {
    const a = M.creer({ type: ty, graine: 9 }), b = M.creer({ type: ty, graine: 9 }), c = M.creer({ type: ty, graine: 10 }), ea = [], eb = []; let d = 0, diff = JSON.stringify(a.monde) !== JSON.stringify(c.monde);
    for (let i = 0; i < 6000; i++) { a.maj(0.05); while (a.eclairs.length) { const q = a.eclairs.shift(); ea.push([q.temps, q.x, q.energie]); } }
    for (let i = 0; i < 2500; i++) { b.maj(0.12); while (b.eclairs.length) { const q = b.eclairs.shift(); eb.push([q.temps, q.x, q.energie]); } }
    for (let i = 0; i < 300; i++) { const x = (i * 377 % 16000) - 8000, z = (i * 911 % 16000) - 8000, y = 20 + i * 7; const u = a.vent(x, y, z, 290, {}), v = b.vent(x, y, z, 290, {}); d = Math.max(d, Math.abs(u.x - v.x) + Math.abs(u.y - v.y) + Math.abs(u.z - v.z)); }
    const mem = ea.length === eb.length && ea.every((q, i) => Math.abs(q[0] - eb[i][0]) < 1e-6 && q[1] === eb[i][1] && q[2] === eb[i][2]);
    if (d || !mem || !diff) check('« ' + ty + ' » : même graine, même temps', false, 'écart ' + d + ', éclairs ' + ea.length + '/' + eb.length);
  });
  check('même graine, même temps, à 8 comme à 20 images par seconde ; autre graine, autre temps', true, '13 types, 300 points chacun, éclairs compris');

  /* une météo de mission passe telle quelle */
  const met = { nom: 'Coup de vent', nuages: 0.75, base: 600, visibilite: 9000, vent: { de: 110, force: 9, rafales: 4 }, pluie: 0.15, houle: 0.65 }, tm = M.creer({ graine: 3, options: met });
  for (let i = 0; i < 100; i++) tm.maj(0.1, { x: 0, y: 200, z: 0 });
  check('une météo de mission existante donne exactement le même ciel', JSON.stringify(tm.monde) === JSON.stringify(met) && tm.versionMonde === 1 && tm.type === 'levante', tm.type);
}

/* ================================================================== 4. pluie, givre, brume, radar, éclairs */
console.log('Pluie, givre, brume, radar, éclairs');
{
  const g = M.creer({ type: 'givre', graine: 3 }), C = g.config, dans = C.base + 160;
  g.maj(1, { x: 0, y: 500, z: 0 });
  check('givre : rien au sol, fort dans le nuage froid, rien dans l’air sec au-dessus', g.givrage(0, 5, 0) === 0 && g.givrage(0, dans, 0) > 0.4 && g.givrage(0, C.base + 900, 0) < 0.05, 'nuage à ' + f(g.temperature(dans)) + ' °C : ' + f(g.givrage(0, dans, 0), 2) + ' ; au-dessus : ' + f(g.givrage(0, C.base + 900, 0), 2));
  const e = M.creer({ type: 'pluie', graine: 3 }); e.maj(1, { x: 0, y: 500, z: 0 });
  check('pluie tiède : pas de givre à basse altitude', e.givrage(0, 600, 0) === 0 && e.pluie(0, 0) > 0.25 && e.pluie(0, 0) < 0.9, f(e.temperature(0)) + ' °C au sol, pluie ' + f(e.pluie(0, 0), 2));
  g.maj(0.1, { x: 0, y: dans, z: 0 }, 0); const vuNon = g.givrage(0, dans, 0); g.maj(0.1, { x: 0, y: dans, z: 0 }, 1);
  check('« dans un nuage » vu par l’image a le dernier mot autour de l’avion', vuNon < g.givrage(0, dans, 0) && g.nuage(0, dans, 0) === 1);
  const cv = M.creer({ type: 'couvert', graine: 1 });
  check('température : elle baisse d’environ 6,5 °C par kilomètre', Math.abs(cv.temperature(0) - cv.temperature(1000) - 6.5) < 0.1 && Math.abs(cv.temperature(3000) - cv.temperature(4000) - 6.5) < 0.1);
  const iv = M.creer({ type: 'inversion', graine: 1 }); check('inversion : il fait plus doux au-dessus', iv.temperature(iv.inversion.y + 120) > iv.temperature(20) + 2, f(iv.temperature(20)) + ' °C au sol, ' + f(iv.temperature(iv.inversion.y + 120)) + ' °C au-dessus');

  /* brume de mer */
  const b = M.creer({ type: 'brume', graine: 4, monde: monde }), B = b.bancDeBrume, bord = (T) => { b.caler(T); for (let d = 12000; d > -12000; d -= 50) if (b.brume(800 + B.dx * d, 20, B.dz * d) > 0.5) return d; return -12000; };
  const p0 = bord(0), p1 = bord(300);
  check('brume de mer : elle avance', p1 - p0 > 300 * B.vitesse - 700 && p1 - p0 < 300 * B.vitesse + 700, f(p1 - p0, 0) + ' m en 300 s, vitesse ' + f(B.vitesse) + ' m/s');
  b.caler(1500); const mer = [800 - B.dx * 6000, -B.dz * 6000];
  check('dedans on ne voit rien, au-dessus il fait beau', b.visibilite(mer[0], 30, mer[1]) < 700 && b.visibilite(mer[0], B.haut + 120, mer[1]) > 20000, f(b.visibilite(mer[0], 30, mer[1]), 0) + ' m contre ' + f(b.visibilite(mer[0], B.haut + 120, mer[1]) / 1000, 0) + ' km');
  let v0 = b.versionMonde; for (let i = 0; i < 1800; i++) b.maj(1 / 60, { x: mer[0], y: 400 - i * 0.2, z: mer[1] });
  check('le ciel à montrer suit l’avion qui descend dans la brume, sans être refait sans cesse', b.monde.visibilite < 900 && b.versionMonde - v0 <= 15 && b.versionMonde > v0, 'visibilité ' + b.monde.visibilite + ' m, ' + (b.versionMonde - v0) + ' mises à jour en 30 s');

  /* radar : une cellule devant, une autre cachée derrière */
  const cel = (l) => { const t = M.creer({ type: 'beau', options: Object.assign({ pluie: 0, cellules: l }, FIXE) }); t.maj(1, { x: 0, y: 1500, z: 0, temps: 100 }); return t; };
  const avant = { x: 0, z: -9000, force: 1, rayon: 2600, vitesse: 0, debut: -900 }, arriere = { x: 0, z: -20000, force: 0.8, rayon: 2200, vitesse: 0, debut: -900 }, compte = (im, n, j0, j1) => { const c = [0, 0, 0, 0, 0]; for (let j = j0; j < j1; j++) for (let i = 0; i < n; i++) c[im[j * n + i]]++; return c; };
  const N = 120, un = compte(cel([arriere]).radar(0, 0, 0, 30000, N), N, 0, 60), deux = cel([avant, arriere]), im = deux.radar(0, 0, 0, 30000, N), cd = compte(im, N, 60, 110), cc = compte(im, N, 0, 60);
  check('radar : vert, jaune, rouge, l’avion en bas, le nord en haut', im instanceof Uint8Array && im.length === N * N && cd[1] > 50 && cd[2] > 50 && cd[3] > 8 && cd[4] === 0, 'cellule à 9 km : ' + cd.slice(1, 4).join(' / ') + ' points');
  check('atténuation : l’orage caché derrière un cœur violent disparaît en partie', un[2] + un[3] > 40 && cc[2] + cc[3] < 0.5 * (un[2] + un[3]), 'jaune et rouge de la seconde cellule : ' + (un[2] + un[3]) + ' points seule, ' + (cc[2] + cc[3]) + ' cachée');
  const est = cel([{ x: 9000, z: 0, force: 1, rayon: 2000, vitesse: 0, debut: -900 }]), a90 = compte(est.radar(0, 0, 90, 30000, N), N, 0, N), a270 = compte(est.radar(0, 0, 270, 30000, N), N, 0, N);
  check('l’image tourne avec le cap', a90[3] > 5 && a270[1] + a270[2] + a270[3] === 0);
  const memeIm = deux.radar(0, 0, 0, 30000, N); let mm = 9, mM = -9; for (let i = 0; i < 300; i++) { deux.maj(0.1); deux.radar(0, 0, 0, 30000, N); mm = Math.min(mm, deux.balayage); mM = Math.max(mM, deux.balayage); }
  check('l’antenne balaie de −60° à +60°, dans le même tableau', mm < -0.95 && mM > 0.95 && memeIm === deux.radar(0, 0, 0, 30000, N));
  const rf = RAFALE({ z: -4000 }); rf.maj(1, { x: 0, y: 200, z: 0, temps: 240 }); const cm = compte(rf.radar(0, 0, 0, 12000, N), N, 0, N); rf.maj(0.1, { x: 0, y: 3000, z: 0 }); const ch = compte(rf.radar(0, 0, 0, 12001, N), N, 0, N);
  check('magenta : le cisaillement se dessine près du sol, pas depuis 3 000 m', cm[4] > 15 && ch[4] === 0, cm[4] + ' points');

  /* éclairs */
  const o = M.creer({ type: 'orage', graine: 7 }), l = []; let maxL = 0; o.maj(0, { x: 800, y: 500, z: 0 });
  for (let i = 0; i < 60 * 600; i++) { o.maj(1 / 60); maxL = Math.max(maxL, o.lueur); while (o.eclairs.length) { const q = o.eclairs.shift(); l.push([q.temps, q.distance, q.delai, q.energie, q.sol, o.temps]); } }
  check('éclairs : fréquents, jamais en retard, tonnerre au bon moment', l.length > 30 && l.length < 400 && l.every(q => Math.abs(q[2] - q[1] / 340) < 1e-9 && q[5] - q[0] < 0.018 && q[3] > 0 && q[3] <= 1) && l.some(q => q[4]) && l.some(q => !q[4]), l.length + ' en dix minutes, du plus proche ' + f(Math.min.apply(null, l.map(q => q[1])) / 1000) + ' km (tonnerre ' + f(Math.min.apply(null, l.map(q => q[2])), 0) + ' s après) ; lueur au plus ' + f(maxL, 2));
  const pl = M.creer({ type: 'orage', graine: 7 }); for (let i = 0; i < 40000; i++) pl.maj(0.05); check('file d’éclairs bornée si personne ne la vide', pl.eclairs.length <= 12);
  const rj = M.creer({ type: 'orage', graine: 7 }); for (let i = 0; i < 2400; i++) rj.maj(0.05, { x: 0, y: 100, z: 0, temps: i * 0.05 }); const p1x = rj.cellules[0].cx; rj.maj(0.05, { x: 0, y: 100, z: 0, temps: 0 }); check('« Recommencer » : l’horloge de l’avion revient à zéro, l’orage aussi', rj.temps === 0 && Math.abs(rj.cellules[0].cx - p1x) > 100 && rj.eclairs.length === 0);
}

/* ================================================================== 5. bulletins */
console.log('Bulletins');
{
  const o = M.creer({ type: 'orage', graine: 7 }), av = o.bulletin({ unites: 'aviation' }), me = o.bulletin({});
  check('orage, unités d’aviation', /^Orage (au|à l’)[^,]* à \d+\u00a0milles, vent \d+° \d+\u00a0nœuds, rafales \d+\u00a0nœuds\./.test(av.texte), av.texte.slice(0, 90));
  check('orage, unités familières', /km\/h/.test(me.texte) && !/nœud|pied/.test(me.texte + me.avis.join()), me.texte.slice(0, 90));
  let mauvais = [];
  Object.keys(M.TYPES).forEach(ty => { for (let g = 1; g <= 25; g++) ['aviation', 'metrique'].forEach(u => { const b = M.creer({ type: ty, graine: g }).bulletin({ unites: u }), x = [b.titre, b.texte].concat(b.avis).join(' | '); if (/undefined|NaN|null|'| [:;!?]|\d (km|m|nœuds|pieds|milles|°C)\b|\s\s/.test(x) || !/^[A-ZÀ-Ü]/.test(b.texte)) mauvais.push(ty + ' : ' + x); }); });
  check('650 bulletins : apostrophes, espaces insécables, aucun mot perdu', !mauvais.length, mauvais.slice(0, 2).join(' // '));
  check('vent nul : « vent calme »', /Vent calme\./.test(M.creer({ options: { vent: { de: 0, force: 0.2, rafales: 0 } } }).bulletin({}).texte));
}

/* ================================================================== 6. météo réelle, sur des réponses FABRIQUÉES d’après la documentation du service */
async function reel() {
  console.log('Météo réelle (réponses fabriquées)');
  const heure = 1766400000000, rep = (c, h) => ({ latitude: 43.66, longitude: 7.21, timezone: 'Europe/Paris', current_units: {}, current: Object.assign({ time: '2026-06-22T18:45', interval: 900, temperature_2m: 24.3, relative_humidity_2m: 58, precipitation: 0, weather_code: 1, cloud_cover: 22, wind_speed_10m: 4.2, wind_direction_10m: 185, wind_gusts_10m: 7.9 }, c), hourly: Object.assign({ time: ['2026-06-22T18:00'], visibility: [24140], cloud_cover_low: [10], cloud_cover_mid: [5], cloud_cover_high: [20], freezing_level_height: [3900] }, h) });
  const boite = () => { const m = {}; return { m: m, getItem: k => k in m ? m[k] : null, setItem: (k, x) => { m[k] = String(x); } }; };
  const va = (corps, st, x) => { const q = { n: 0, url: '', params: null }; q.fetch = (u, p) => { q.n++; q.url = u; q.params = p; return x ? x(u, p) : Promise.resolve({ ok: !st || st === 200, status: st || 200, json: () => typeof corps === 'function' ? corps() : Promise.resolve(corps) }); }; return q; };
  const lire = (corps, st, bt, t, x) => { const q = va(corps, st, x); return M.reelle({ fetch: q.fetch, stockage: bt || boite(), maintenant: () => t || heure, delai: 80 }).then(o => ({ o: o, q: q })); };

  let r = await lire(rep());
  check('beau temps lu', r.o.etat === 'direct' && r.o.fond === 'beau' && r.o.vent.de === 185 && r.o.vent.force === 4.2 && Math.abs(r.o.vent.rafales - 3.7) < 1e-9 && r.o.temperature === 24.3 && r.o.heure === 18.75 && r.o.releve === '18\u00a0h\u00a045' && r.o.iso0 === 3900 && r.o.pluie === 0, JSON.stringify({ nuages: r.o.nuages, base: r.o.base, visibilite: r.o.visibilite }));
  check('mention de la source à afficher', /Open-Meteo/.test(r.o.source) && /CC BY 4\.0/.test(r.o.source) && r.o.url === 'https://open-meteo.com/');
  const u = new URL(r.q.url);
  check('la requête ne porte que les coordonnées fixes de l’aéroport', u.origin + u.pathname === 'https://api.open-meteo.com/v1/forecast' && u.searchParams.get('latitude') === '43.66' && u.searchParams.get('longitude') === '7.21' && [...u.searchParams.keys()].sort().join() === 'current,forecast_hours,hourly,latitude,longitude,timezone,wind_speed_unit' && r.q.params.credentials === 'omit' && r.q.params.referrerPolicy === 'no-referrer' && !r.q.params.headers && !/geolocation/.test(fs.readFileSync(R + '/js/sim/avion-meteo.js', 'utf8')));
  let t = M.creer({ type: 'reelle', graine: 1, options: r.o });
  check('elle donne un ciel complet', t.type === 'reelle' && t.monde.vent.de === 185 && t.monde.visibilite === r.o.visibilite && t.bulletin({}).source === r.o.source, t.bulletin({}).texte);

  const cas = [
    ['orage de grêle', rep({ weather_code: 96, precipitation: 3.2, cloud_cover: 95, wind_gusts_10m: 14 }), o => o.fond === 'orage' && o.cellules === 4], ['pluie forte', rep({ weather_code: 65, precipitation: 2.4, cloud_cover: 100, wind_speed_10m: 7, wind_gusts_10m: 12 }, { cloud_cover_low: [96], visibility: [4200] }), o => o.fond === 'pluie' && o.pluie >= 0.6 && o.nuages > 0.8 && o.visibilite <= 6500],
    ['brouillard', rep({ weather_code: 45, relative_humidity_2m: 100, wind_speed_10m: 1 }, { visibility: [300] }), o => o.fond === 'brouillard' && o.base === 90 && o.visibilite === 700], ['mistral', rep({ wind_speed_10m: 13, wind_direction_10m: 312, wind_gusts_10m: 21 }), o => o.fond === 'mistral' && o.vent.rafales === 8],
    ['gel', rep({ temperature_2m: 1.5, relative_humidity_2m: 92, weather_code: 3, cloud_cover: 100 }, { cloud_cover_low: [100], freezing_level_height: [260] }), o => o.fond === 'givre' && o.iso0 === 260], ['couvert', rep({ weather_code: 3, cloud_cover: 100 }, { cloud_cover_low: [90] }), o => o.fond === 'couvert'],
    ['tempête record : vent borné', rep({ wind_speed_10m: 45, wind_gusts_10m: 70, wind_direction_10m: 100, precipitation: 9, weather_code: 82 }), o => o.vent.force === 21 && o.vent.rafales === 12], ['sans les valeurs horaires', Object.assign(rep(), { hourly: undefined }), o => o.etat === 'direct' && o.visibilite === 25000], ['valeurs horaires nulles', rep({}, { visibility: [null], cloud_cover_low: [null], freezing_level_height: [null] }), o => o.etat === 'direct' && o.visibilite === 25000]
  ];
  for (const c of cas) { r = await lire(c[1]); t = M.creer({ type: 'reelle', graine: 3, options: r.o }); t.maj(1, { x: 0, y: 500, z: 0 }); t.vent(0, 200, 3000, 1, s); check(c[0], c[2](r.o) && isFinite(s.x + s.y + s.z) && !/NaN|undefined/.test(t.bulletin({}).texte), r.o.fond + ' : ' + t.bulletin({ unites: 'aviation' }).texte); }

  const fous = [
    ['quota dépassé (429), réponse réellement reçue du service le jour des essais', { reason: 'Daily API request limit exceeded. Please try again tomorrow.', error: true }, 429], ['erreur 400', { error: true, reason: 'Cannot initialize WeatherVariable' }, 400], ['erreur avec un code 200', { error: true, reason: 'x' }, 200], ['page HTML', () => Promise.reject(new SyntaxError('Unexpected token <')), 200], ['null', null, 200], ['liste', [], 200], ['texte', 'bonjour', 200], ['current absent', { hourly: {} }, 200],
    ['température en texte', rep({ temperature_2m: '24' }), 200], ['valeurs absurdes', rep({ temperature_2m: 900 }), 200], ['vent manquant', rep({ wind_speed_10m: null }), 200]
  ];
  for (const c of fous) { r = await lire(c[1], c[2]); check(c[0] + ' : absorbé', r.o.etat === 'defaut' && r.o.fond === 'beau' && isFinite(M.creer({ type: 'reelle', options: r.o }).monde.nuages) && !r.o.source); }
  r = await lire(null, 0, null, 0, () => Promise.reject(new TypeError('Failed to fetch'))); check('réseau coupé : temps de saison', r.o.etat === 'defaut', r.o.nom);
  r = await lire(null, 0, null, 0, () => { throw new Error('interdit'); }); check('fetch qui lève aussitôt', r.o.etat === 'defaut');
  /* un délai de 80 ms contre une attente de 2 s : l’ordre des deux ne dépend pas de la machine, une durée si */
  let coupe = false, tard = false; const trop = setTimeout(() => { tard = true; }, 2000); r = await lire(null, 0, null, 0, (x, p) => new Promise(() => { p.signal.addEventListener('abort', () => { coupe = true; }); })); clearTimeout(trop); check('serveur muet : on n’attend pas', r.o.etat === 'defaut' && !tard && coupe);

  const bt = boite(); await lire(rep(), 200, bt);
  r = await lire(rep({ temperature_2m: 1 }), 200, bt, heure + 29 * 60000); check('avant 30 minutes : le cache, sans requête', r.o.etat === 'cache' && r.q.n === 0 && r.o.temperature === 24.3);
  r = await lire(rep({ temperature_2m: 18 }), 200, bt, heure + 31 * 60000); check('après 30 minutes : nouvelle requête', r.o.etat === 'direct' && r.q.n === 1 && r.o.temperature === 18);
  r = await lire(null, 0, bt, heure + 50 * 3600000, () => Promise.reject(new Error('hors ligne'))); check('hors ligne : dernière météo connue, avec sa date', r.o.etat === 'ancienne' && r.o.temperature === 18 && r.o.date === heure + 31 * 60000 && /Open-Meteo/.test(r.o.source));
  for (const x of ['{', 'null', '{"v":1,"t":1}', '{"v":1,"t":' + heure + ',"o":{"vent":{}}}', '{"v":9}']) { const b2 = boite(); b2.m[M._cle] = x; r = await lire(rep(), 200, b2); if (r.o.etat !== 'direct') check('cache abîmé : ' + x, false); }
  check('cache abîmé : ignoré', true); r = await M.reelle({ fetch: va(rep()).fetch, stockage: { getItem() { throw new Error('interdit'); }, setItem() { throw new Error('plein'); } }, maintenant: () => heure }); check('stockage interdit ou plein : la météo arrive quand même', r.etat === 'direct');
}

/* ================================================================== 7. coût, mémoire */
function ventDe(type) { const t = M.creer({ type: type, graine: 7, monde: monde }); t.maj(5, { x: 0, y: 300, z: 3000, temps: 300 }); return t.vent; }
function tour(fn, n) { for (let i = 0; i < n; i++) fn(-3000 + i * 0.05, 200 + i * 0.002, 4000 - i * 0.05, 300 + i * 1e-3, s); }
/* octets laissés par appel, une fois la fonction compilée : cinq cents appels à la fois, trop peu pour que le ramasse-miettes passe au milieu */
function octets(fn) { let o = 0; tour(fn, 60000); for (let k = 0; k < 9; k++) { gc(); const m0 = process.memoryUsage().heapUsed; tour(fn, 500); o = (process.memoryUsage().heapUsed - m0) / 500; } return o; }
function cout() {
  console.log('Coût');
  const lignes = [], gros = []; let pire = 0, pireO = 0, cre = 0;
  ['beau', 'rafale', 'inversion', 'mistral', 'orage', 'averses'].forEach(ty => {
    let h = process.hrtime.bigint(), ns = 1e9, oc; const vent = ventDe(ty); cre = Math.max(cre, Number(process.hrtime.bigint() - h) / 1e6);
    tour(vent, 50000); for (let k = 0; k < 5; k++) { h = process.hrtime.bigint(); tour(vent, 20000); ns = Math.min(ns, Number(process.hrtime.bigint() - h) / 20000); }
    /* quatre nombres à virgule rangés dans le tas de V8 (pas dans celui de Safari) font 63 octets ; le plus petit objet {x, y, z} en ajoute 96. Dans ce
       Node qui a déjà tout joué, la compilation laisse parfois traîner d’autres nombres : au-delà de 120, on recompte dans un Node tout neuf, où le compte est toujours le même */
    oc = octets(vent); if (oc > 120) { const r = require('child_process').spawnSync(process.execPath, [__filename, '--objets', ty], { encoding: 'utf8' }); gros.push(ty + ' ' + f(oc, 0)); oc = r.status === 0 ? parseFloat(r.stdout) : 1e9; }
    pire = Math.max(pire, ns); pireO = Math.max(pireO, oc); lignes.push(ty + ' ' + f(ns / 1000, 2) + ' µs');
  });
  check('vent : une fraction de microseconde à quelques-unes par appel', pire < 8000, lignes.join(', '));
  check('vent : aucun objet créé', pireO < 120, f(pireO, 0) + ' octets de nombres par appel au plus' + (gros.length ? ' (recompté à part : ' + gros.join(', ') + ')' : ''));
  const t = M.creer({ type: 'orage', graine: 7, monde: monde }), a = { x: -2000, y: 250, z: 4000, v: { x: 46, y: -3.6, z: -51 }, vsol: 69, vv: 69, hauteur: 250, temps: 300 };
  const image = (n) => { for (let i = 0; i < n; i++) { a.temps += 1 / 60; t.maj(1 / 60, a); t.cisaillement(a); t.givrage(a.x, a.y, a.z); t.pluie(a.x, a.z); if (i % 6 === 0) t.radar(a.x, a.z, 40, 30000, 96); t.eclairs.length = 0; } };
  let us = 1e9, o = 1e9; image(3000); /* la meilleure de cinq mesures : une machine occupée ne fait que ralentir */
  for (let k = 0; k < 5; k++) { gc(); const m0 = process.memoryUsage().heapUsed, h = process.hrtime.bigint(); image(1000); us = Math.min(us, Number(process.hrtime.bigint() - h) / 1e6); o = Math.min(o, (process.memoryUsage().heapUsed - m0) / 1000); }
  check('une image complète (météo, alerte, givre, radar à 10 Hz) pendant un orage', us < 1500 && o < 12000, f(us, 0) + ' µs, ' + f(o / 1024, 1) + ' Ko de nombres passagers ; création au plus ' + f(cre, 0) + ' ms');
}

reel().then(cout).catch(e => { failures++; console.log('  FAIL ' + (e && e.stack || e)); }).then(() => {
  console.log((failures ? failures + ' ÉCHEC(S)' : '\nTests de la météo OK.') + ' (' + ((Date.now() - T0) / 1000).toFixed(1) + ' s)');
  process.exit(failures ? 1 : 0);
});
