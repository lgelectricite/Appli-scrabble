/*
 * Crampons — les maisons du bord des pistes (js/sim/quad-maisons.js ; docs/JEU-QUAD.md, § 6.3), sans image : le plan d’une maison et son maillage.
 *   - une boîte fabriquée d’abord, où l’on sait ce qu’il faut trouver : la porte du côté où l’on arrive, rien dans un mur mitoyen, rien sous terre sur une pente ;
 *   - puis les trois vraies cartes : les murs sont ceux de la boîte où l’on se cogne, rien ne dépasse à hauteur de machine, chaque ouverture donne à l’air libre, la même boîte donne la même maison, deux
 *     voisines n’ont pas le même crépi, aucune n’entre chez l’autre (gouttières, avant-toits), l’ombre que l’une fait à l’autre est la bonne, et tout tient dans les plafonds de triangles et de mémoire, le long de toutes les pistes.
 * Le temps de calcul se dit et s’alerte ; il ne fait jamais échouer (les machines d’essai ne se valent pas).
 *
 *   node tests/test_quad_maisons.js [barnabe] [esterel] [esteron]
 */
'use strict';
const QM = require('../js/sim/quad-maisons.js'), PQ = require('./outils/pilote-quad.js');
let ok = 0; const rates = [];
function verifie(cond, nom, detail) { if (cond) { ok++; console.log('  ok   ' + nom + (detail ? '  (' + detail + ')' : '')); } else { rates.push(nom); console.log('  RATE ' + nom + (detail ? '  (' + detail + ')' : '')); } }
const f = (v, n) => v.toFixed(n === undefined ? 1 : n).replace('.', ','), lent = (x, vise) => x < vise ? '' : ' ; LENT : ' + vise + ' visé';

/* un point du mur m : a le long, d vers le dehors */
const point = (m, a, d) => [m.ox + m.rx * a + m.nx * d, m.oz + m.rz * a + m.nz * d];
/* le plus haut de ce qui se dresse là : le sol, ou une autre maison */
function dresse(sol, boites, x, z, sauf) { let h = sol(x, z); boites.forEach((b, i) => { if (i !== sauf && Math.abs(b.x - x) + Math.abs(b.z - z) < 90) h = Math.max(h, QM.dessus(b, x, z, 0)); }); return h; }

/* ce que toute maison respecte ; rend les fautes */
function fautes(P, sol, boites, numero) {
  const l = [];
  P.murs.forEach(m => {
    let bas = 1e9; for (let i = 0; i <= 40; i++) { const [x, z] = point(m, m.W * i / 40, 0); bas = Math.min(bas, sol(x, z)); }
    if (m.bas > bas - 0.1) l.push('mur ' + m.k + ' suspendu à ' + f(m.bas - bas, 2) + ' m du sol');
    m.ouv.forEach(o => {
      const a0 = o.a - o.l / 2, a1 = o.a + o.l / 2, qui = 'mur ' + m.k + ', ' + o.genre + ' à ' + f(o.a);
      if (a0 < 0.2 || a1 > m.W - 0.2) l.push(qui + ' : au bord du mur');
      if (o.y + o.h > Math.min(QM.arase(P, m.k, a0), QM.arase(P, m.k, a1)) - 0.05) l.push(qui + ' : dans le toit');
      if (o.l < 0.4 || o.h < 0.4) l.push(qui + ' : trop petite, ' + f(o.l) + ' × ' + f(o.h));
      for (const a of [a0, o.a, a1]) {
        const [x0, z0] = point(m, a, 0.02), [x1, z1] = point(m, a, 0.5), seuil = o.genre === 'porte' || o.genre === 'garage' || o.genre === 'baie';
        if (sol(x0, z0) > o.y + (seuil ? 0.12 : 0.02)) l.push(qui + ' : enterrée de ' + f(sol(x0, z0) - o.y, 2) + ' m');
        if (dresse(sol, boites, x1, z1, numero) > o.y + 0.62) l.push(qui + ' : bouchée (mur mitoyen ou talus)');
      }
      if (o.auvent) {
        const y = o.y + o.h, w = o.l / 2 + 0.42, t = Math.max(...[-w, 0, w].map(a => dresse(sol, boites, ...point(m, o.a + a, 0.66), numero)));
        if (y + 0.10 - t < 2.05) l.push(qui + ' : auvent à ' + f(y + 0.10 - t, 2) + ' m du sol'); if (o.a - w < 0 || o.a + w > m.W || y + 0.56 > QM.arase(P, m.k, o.a - w) || y + 0.56 > QM.arase(P, m.k, o.a + w)) l.push(qui + ' : auvent hors du mur');
        m.ouv.forEach(q => { if (q !== o && Math.abs(q.a - o.a) < w + q.l / 2 && q.y < y + 0.56 && q.y + q.h > y + 0.19) l.push(qui + ' : auvent devant ' + q.genre); });
      }
      m.ouv.forEach(q => { if (q !== o && Math.abs(q.a - o.a) < (q.l + o.l) / 2 && q.y < o.y + o.h && o.y < q.y + q.h) l.push(qui + ' : chevauche ' + q.genre); });
    });
  });
  return l;
}

/* ================================================================== une maison fabriquée */
console.log('\nUne maison sur mesure');
{
  const boite = (x, z, cap, l, L, y0, y1) => ({ x, z, cap, l, L, y0, y1 }), plat = () => 100, pente = x => 100 + 0.22 * x;
  const A = boite(0, 0, 0, 8, 12, 99.5, 106.2), B = boite(8.05, 0, 0, 8, 12, 99.5, 106), V = [QM.repere(B)];                       // B touche A par l’est
  let bons = 0, mitoyen = 0, cote = 0, total = 0, sousTerre = [], plates = [];
  for (let g = 1; g <= 60; g++) {
    const P = QM.plan(A, { sol: plat, voisins: V, arrivee: { x: -14, z: 0 }, graine: g * 7919, hameau: 8 });
    total++; plates = plates.concat(fautes(P, plat, V, -1)); if (P.facade >= 0) { const m = P.murs[P.facade], p = m.ouv.find(o => o.genre === 'porte' || o.genre === 'garage'); if (p) bons++; if (m.nx < -0.9) cote++; }
    P.murs.forEach(m => { if (m.nx > 0.9) mitoyen += m.ouv.filter(o => o.y < 106).length; });
    sousTerre = sousTerre.concat(fautes(QM.plan(boite(0, 0, 25, 8, 12, 97, 106), { sol: pente, voisins: [], arrivee: { x: -14, z: 0 }, graine: g * 104729 }), pente, [], -1));
  }
  verifie(bons === total, 'toute maison a sa porte', bons + ' sur ' + total);
  verifie(cote >= total * 0.95, 'du côté où l’on arrive', cote + ' sur ' + total);
  verifie(mitoyen === 0, 'aucune ouverture dans le mur mitoyen', String(mitoyen));
  verifie(!plates.length, 'à plat, rien d’enterré, de bouché ni de chevauché', plates.slice(0, 3).join(' | '));
  verifie(!sousTerre.length, 'sur une pente de vingt-deux pour cent non plus', sousTerre.slice(0, 3).join(' | '));
  const un = JSON.stringify(QM.plan(A, { sol: plat, voisins: V })), deux = JSON.stringify(QM.plan(A, { sol: plat, voisins: V }));
  let chez = 0, libres = 0, tuyaux = 0;
  for (let g = 1; g <= 60; g++) QM.plan(A, { sol: plat, voisins: [QM.repere(boite(8.05, 0, 0, 8, 13, 99.5, 109))], arrivee: { x: -14, z: 0 }, graine: g * 7919, hameau: 8 }).murs.forEach(m => { const b = m.nx > 0.9; if (b && (!m.mitoyen || m.debord > 0.03)) chez++; if (!b && m.mitoyen) libres++; if (b && m.tuyau >= 0) tuyaux++; });
  verifie(!chez && !libres && !tuyaux, 'contre une voisine plus haute, ni avant-toit ni gouttière ; ailleurs, rien ne change', [chez, libres, tuyaux].join(', '));
  verifie(un === deux, 'même place, même maison'); verifie(un !== JSON.stringify(QM.plan(boite(3, 0, 0, 8, 12, 99.5, 106.2), { sol: plat, voisins: V })), 'autre place, autre maison');
  const bois = new Uint8Array(64 * 64), r = QM.inscrire(bois, 64, 128, -64, -64, [A], plat, 0.106), c = r[32 * 64 + 32] * 0.106;
  verifie(bois.every(v => v === 0) && c > 6 && c < 8.5 && r[2] === 0, 'au loin, elle fait de l’ombre de toute sa hauteur, et la carte des bois reste intacte', f(c) + ' m');
}

/* ================================================================== les trois cartes */
const PLAFOND = { loin: 260, pres: 1800, bord: 2600, geometrie: 4 * 1048576, triangles: 22000 }, PRES = QM.PORTEES[2], BORD = QM.PORTEES[3];
async function carte(id) {
  console.log('\n' + id);
  const S = await PQ.monde(id), murs = S.carte.lesMurs, boites = murs.map(QM.repere), sol = S.base; let t = process.cpuUsage().user;
  const C = QM.Plans(S, S.carte, {}), L = C.liste, parNumero = {}; for (let i = 0; i < C.n; i++) C.un(i); L.forEach(P => { parNumero[P.numero] = P; });
  const E = QM.Plume(9000); E.x0 = S.x0; E.z0 = S.z0; L.forEach(P => { P.nv = [0, 1, 2].map(n => { E.k = 0; return QM.mailler(P, E, n, QM.Sortie()); }); }); t = (process.cpuUsage().user - t) / 1000;
  console.log('  ' + L.length + ' maisons sur ' + murs.length + ' boîtes, plans et maillages en ' + f(t, 0) + ' ms' + lent(t, 500));

  /* une boîte tout entière dans une autre, sous son toit : on ne la bâtit pas, mais on ne l’oublie pas non plus */
  const cachees = {}; let visibles = 0; C.avalees.forEach(b => { cachees[b.numero] = 1; if (!L.some(P => b.y1 < QM.dessus(P, b.x, b.z, 0) && [-0.5, 0.5].every(u => [-0.5, 0.5].every(v => QM.versBoite(P, b.x + b.s * u * b.L + b.c * v * b.l, b.z - b.c * u * b.L + b.s * v * b.l) < 0.06)))) visibles++; });
  verifie(!visibles && C.avalees.every(b => !parNumero[b.numero]), 'on ne laisse de côté que les boîtes tout entières dans une autre', C.avalees.length + ' boîte(s)');
  const r = {}, oubliees = boites.filter((b, i) => { if (parNumero[i] || cachees[i]) return false; const q = S.pistePres(b.x, b.z, 45, r); return q && QM.versBoite(b, q.x, q.z) < 25; });
  verifie(L.length > 30 && !oubliees.length, 'toute boîte à moins de vingt-cinq mètres d’une piste est bâtie', oubliees.length + ' oubliée(s)');
  let ecart = 0; L.forEach(P => { const w = murs[P.numero], b = boites[P.numero]; ecart = Math.max(ecart, Math.abs(P.y1 - w.y1), Math.abs(P.l - w.l), Math.abs(P.L - w.L)); P.murs.forEach(m => { for (const a of [0, m.W]) { const [x, z] = point(m, a, -0.001), dx = x - b.x, dz = z - b.z; ecart = Math.max(ecart, Math.abs(Math.abs(dx * b.s - dz * b.c) - b.L / 2), Math.abs(Math.abs(dx * b.c + dz * b.s) - b.l / 2)); } }); });
  verifie(ecart < 0.01, 'les murs sont ceux de la boîte où l’on se cogne, au centimètre', f(ecart * 100, 2) + ' cm');
  let F = []; L.forEach(P => { F = F.concat(fautes(P, sol, boites, P.numero).map(q => 'n° ' + P.numero + ', ' + q)); });
  verifie(!F.length, 'chaque ouverture est à l’air : ni enterrée, ni bouchée, ni dans un mur mitoyen ; aucun mur suspendu', F.length ? F.length + ' : ' + F.slice(0, 4).join(' | ') : L.reduce((n, P) => n + P.murs.reduce((k, m) => k + m.ouv.length, 0), 0) + ' ouvertures');

  /* les faces : tournées vers le dehors, et rien qui dépasse à hauteur de machine */
  let retournees = 0, dehors = 0, pire = 0, pleine = 0;
  L.forEach(P => {
    for (let n = 0; n < 3; n++) {
      E.k = 0; E.plein = false; QM.mailler(P, E, n, P.nv[n]); if (E.plein) pleine++; const p = E.position;
      for (let q = 0; q < E.k; q += 4) {
        const c = i => [p[(q + i) * 3], p[(q + i) * 3 + 1], p[(q + i) * 3 + 2]], a = c(0), g = [E.aN[q * 4], E.aN[q * 4 + 1], E.aN[q * 4 + 2]];
        for (const [i, j] of [[1, 2], [2, 3]]) { const b = c(i), d = c(j), u = b.map((v, k) => v - a[k]), w = d.map((v, k) => v - a[k]), x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], s = Math.hypot(...x); if (s > 1e-6 && (x[0] * g[0] + x[1] * g[1] + x[2] * g[2]) / s / 127 < 0.5) retournees++; }
        for (let i = 0; i < 4; i++) { const v = c(i), x = v[0] + S.x0, z = v[2] + S.z0, h = v[1] - sol(x, z); if (h > 0.1 && h < 2.2 && v[1] < P.y1 - 0.75) { const e = QM.versBoite(P, x, z); if (e > pire) pire = e; if (e > 0.085) dehors++; } }
      }
    }
  });
  verifie(!retournees && !pleine, 'toutes les faces regardent dehors', retournees + ' retournée(s)');
  verifie(!dehors, 'rien ne dépasse du mur de plus de huit centimètres à hauteur de machine', f(pire * 100) + ' cm au plus');

  /* entre voisines : aucune descente dans la maison d’à côté, aucun avant-toit qui barre une de ses fenêtres */
  let descentes = 0; const chezElle = [], barrees = [];
  L.forEach(P => {
    const V = boites.filter((b, i) => i !== P.numero && !cachees[i] && Math.hypot(b.x - P.x, b.z - P.z) < 45), T = L.filter(Q => Q !== P && Q.toit.forme !== 'plat' && Math.hypot(Q.x - P.x, Q.z - P.z) < 45);
    P.murs.forEach(m => {
      if (m.tuyau >= 0) { descentes++; const [x, z] = point(m, m.tuyau, 0.05); if (V.some(b => QM.dessus(b, x, z, 0) > QM.solDe(m, m.tuyau) + 0.5)) chezElle.push(P.numero + '/' + m.k); }
      m.ouv.forEach(o => T.forEach(Q => { for (const a of [o.a - o.l / 2, o.a, o.a + o.l / 2]) {
        const [x, z] = point(m, a, 0.05); if (QM.versBoite(Q, x, z) <= 0) continue;
        for (const w of Q.murs) { const dx = x - w.ox, dz = z - w.oz, d = dx * w.nx + dz * w.nz, l = dx * w.rx + dz * w.rz; if (d < 0 || d > w.debord || l < 0 || l > w.W) continue; const y = w.k & 1 && Q.toit.forme !== 'quatre' ? QM.arase(Q, w.k, l) : Q.y1; if (y + 0.2 > o.y + 0.05 && y - 0.15 < o.y + o.h - 0.05) { barrees.push(P.numero + '/' + m.k + ' par ' + Q.numero); return; } }
      } }));
    });
  });
  verifie(!chezElle.length && descentes > 20, 'aucune descente de gouttière dans une voisine', chezElle.length + ' sur ' + descentes + ' ' + chezElle.slice(0, 4).join(', '));
  verifie(!barrees.length, 'aucun avant-toit de voisine en travers d’une fenêtre', barrees.slice(0, 4).join(', '));

  /* l’ombre des voisines : les trois boîtes de la table disent-elles la même chose que toutes les boîtes ? Soleil du matin, de midi, du soir */
  const N = QM.Voisines(L, murs, S.x0, S.z0, C.avalees), manque = [[95, 12], [180, 42], [262, 12]].map(([az, el]) => {
    const a = az * Math.PI / 180, e = el * Math.PI / 180, s = { x: Math.sin(a) * Math.cos(e), y: Math.sin(e), z: -Math.cos(a) * Math.cos(e) }; let pts = 0, faux = 0;
    L.forEach((P, i) => {
      N.un(i, s); if (i > 253) return; const t = N.table.subarray(i * 36, i * 36 + 36), pres = []; for (let j = 0; j < murs.length; j++) if (j !== P.numero && !cachees[j] && Math.abs(boites[j].x - P.x) < 120 && Math.abs(boites[j].z - P.z) < 120) pres.push(j * 12);
      const pris = pres.filter(q => [0, 12, 24].some(k => t[k + 4] > 0 && t[k] === N.boites[q] && t[k + 1] === N.boites[q + 1]));
      P.murs.forEach(m => { if (m.nx * s.x + m.nz * s.z > 0) for (let u = 0; u < 5; u++) for (let v = 0; v < 3; v++) { const b = m.W * (u + 0.5) / 5, [x, z] = point(m, b, 0.03), y = QM.solDe(m, b) + (P.y1 - QM.solDe(m, b)) * (v + 0.5) / 3, vu = q => N.cache(q, x - S.x0, y, z - S.z0, s); if (y < sol(x, z)) continue; pts += m.W; if (pres.some(vu) !== pris.some(vu)) faux += m.W; } });
    }); return faux / pts;
  });
  verifie(Math.max(...manque) < 0.04 && N.table.length === N.rangs * 36 && N.table.subarray(-36).every(v => v === 0), 'l’ombre des voisines : trois boîtes suffisent, au soleil bas comme à midi', manque.map(v => f(100 * v, 2)).join(' ; ') + ' % des murs au soleil s’y trompent');

  /* la même boîte donne la même maison, deux voisines n’ont pas le même crépi, pas de façade aveugle le long d’une piste */
  verifie(JSON.stringify(QM.plans(S, S.carte, {}).map(P => [P.genre, P.mur, P.toit, P.crepi, P.couleurs, P.murs.map(m => m.ouv)])) === JSON.stringify(L.map(P => [P.genre, P.mur, P.toit, P.crepi, P.couleurs, P.murs.map(m => m.ouv)])), 'même carte, mêmes maisons');
  let pareilles = 0, paires = 0; L.forEach((P, i) => { for (let j = 0; j < i; j++) { const Q = L[j]; if (!/crepi|vieux/.test(P.mur) || !/crepi|vieux/.test(Q.mur) || Math.hypot(P.x - Q.x, P.z - Q.z) - (P.L + Q.L) / 2 > 20) continue; paires++; if (P.crepi === Q.crepi) pareilles++; } });
  verifie(pareilles <= paires * 0.02, 'deux voisines n’ont pas le même crépi', pareilles + ' paire(s) sur ' + paires);
  let vus = 0; const aveugles = []; L.forEach(P => P.murs.forEach(m => { const [x, z] = point(m, m.W / 2, 0), q = S.pistePres(x + m.nx * 12, z + m.nz * 12, 45, r); if (!q || m.libre <= 0.5 || m.W <= 3.2 || P.genre === 'cabanon' || (q.x - x) * m.nx + (q.z - z) * m.nz < 1.5 || Math.hypot(q.x - x, q.z - z) > 45) return; vus++; if (!m.ouv.length) aveugles.push(P.numero); }));
  verifie(aveugles.length <= vus * 0.03, 'aucune façade aveugle le long d’une piste', aveugles.length + ' sur ' + vus);

  /* les plafonds : par maison, dans la réserve, dans la mémoire, et devant l’œil, tous les six mètres de piste et dans huit directions */
  const max = n => L.reduce((m, P) => Math.max(m, P.nv[n].faces), 0), loin = L.reduce((n, P) => n + P.nv[0].faces, 0), volume = L.reduce((n, P) => { for (let q = 1; q < P.nv[0].nv; q += 2) n += P.nv[0].volume[q]; return n; }, 0), place = QM.reserve(loin, volume, false, L.length), octets = (loin + place) * 200 + volume * 24 + N.table.byteLength;
  verifie(max(0) <= PLAFOND.loin && max(1) <= PLAFOND.pres && max(2) <= PLAFOND.bord, 'faces d’une maison : de loin, de près, bord des tuiles', max(0) + ', ' + max(1) + ', ' + max(2));
  verifie(octets <= PLAFOND.geometrie, 'quatre mégaoctets de géométrie au plus', f(octets / 1048576, 2) + ' Mo, dont ' + loin + ' faces de loin');
  let reserve = 0, economie = 0, triangles = 0, ou = ''; const T = Math.tan(38 * Math.PI / 180);
  const devant = (P, X, x, z) => { let n = 0; for (let j = 0; j < 5; j++) { const g = X.groupes, k = j * 6; if (j === 4 || (x - g[k + 4]) * g[k + 2] + (z - g[k + 5]) * g[k + 3] > 0) n += g[k + 1]; } return n * 2; };
  S.pistes.forEach(q => { for (let i = 0; i < q.pts.length; i += 6) {
    const x = q.pts[i], z = q.pts[i + 1], pres = L.filter(P => Math.abs(P.x - x) + Math.abs(P.z - z) < 900); if (!pres.some(P => QM.versBoite(P, x, z) < PRES)) continue;
    const D = pres.map(P => { const d = QM.versBoite(P, x, z); return { P, d, n: d < PRES ? devant(P, P.nv[1], x, z) + (d < BORD ? devant(P, P.nv[2], x, z) : 0) : devant(P, P.nv[0], x, z) }; }), prise = D.reduce((n, o) => n + (o.d < PRES ? o.P.nv[1].faces : 0) + (o.d < BORD ? o.P.nv[2].faces : 0), 0); if (prise > reserve) reserve = prise; economie = Math.max(economie, D.reduce((n, o) => n + (o.d < QM.PORTEES[0] ? o.P.nv[1].faces : 0), 0));
    for (let c = 0; c < 8; c++) { const s = Math.sin(c * Math.PI / 4), o = Math.cos(c * Math.PI / 4); let n = 0; D.forEach(q => { const dx = q.P.x - x, dz = q.P.z - z, av = dx * s - dz * o, co = Math.abs(dx * o + dz * s), R = (q.P.L + q.P.l) / 2; if (q.d === 0 || co < av * T + R * 1.3) if (av > -R) n += q.n; }); if (n > triangles) { triangles = n; ou = x.toFixed(0) + ' ' + z.toFixed(0) + ', cap ' + c * 45; } }
  } });
  verifie(reserve <= place, 'la réserve suffit partout le long des pistes', reserve + ' faces sur ' + place);
  verifie(economie <= QM.reserve(loin, volume, true, L.length), 'en économie aussi', economie + ' faces sur ' + QM.reserve(loin, volume, true, L.length));
  verifie(triangles <= PLAFOND.triangles, 'triangles de maisons devant l’œil, au pire', triangles + ' à ' + ou);
}

(async () => {
  const voulues = process.argv.slice(2).filter(q => /^(barnabe|esterel|esteron)$/.test(q));
  for (const id of voulues.length ? voulues : ['barnabe', 'esterel', 'esteron']) await carte(id);
  console.log('\n' + ok + ' vérifications passées, ' + rates.length + ' ratée(s)'); rates.forEach(q => console.log('  RATE ' + q)); process.exit(rates.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
