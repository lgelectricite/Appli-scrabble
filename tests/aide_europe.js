/*
 * Une vraie Europe dans Node, sans navigateur ni THREE : la base publiée, la physique de la zone détaillée, et les tuiles les plus fines d’un coin.
 *
 *   const { monde } = require('./aide_europe.js');
 *   const M = monde({ aero: 'LOWI' });                   // ou { lon, lat }, ou { x, z } (absolu)
 *
 *   monde(lieu, {rayon, tout, B, detail}) → M
 *     rayon   mètres autour du lieu où l’on pose les tuiles (24 000 à défaut)
 *     tout    vrai : tout data/europe/t (en développement ; ce dossier n’existe pas sur les machines d’essai) ; sinon l’échantillon versionné,
 *             tests/donnees/europe/echantillon.bin : les lieux de lieux(), du niveau 9 au plus fin, sans leurs photos
 *     B       une autre base que celle de data/europe/base.bin ; detail : fonction (id) → Promise<détail | null>, pour les voies de circulation et les aires (aucune à défaut)
 *   M a les fonctions du sol de GG.sim.monde (hauteur, normale, sol, vent, distRivage, vegetation, densiteVille, pistes, zone, reglerVent…) et celles de l’Europe
 *     (origine, base, solPret, couleurSol, climat, deplacer, suivre, nord) ; M.E : le sol de l’Europe ; M.ph : la physique de la zone ;
 *     M.poser(X, Z, rayon) → nombre de tuiles posées, M.lieu : {x, z} absolu ; M.obstacle ne touche jamais rien.
 *     M.solPret : hors de l’échantillon, rien de plus fin ne viendra, comme sur un téléphone hors ligne ; M.E.solPret, lui, attend tout ce que la base annonce.
 *   L’origine est choisie comme dans le jeu : (0, 0) près de la zone, un multiple de 4 096 sinon.
 *
 *   lieux() → [{aero | x, z, r}]     les lieux de l’échantillon, et à quelle distance de chacun (m) il a toutes les tuiles
 *
 *   node tests/aide_europe.js     refait l’échantillon d’après data/europe/t : à lancer chaque fois que les données changent. Il tient en 1,5 Mo, quitte à resserrer les rayons.
 */
'use strict';
const fs = require('fs'), path = require('path');
const RACINE = path.join(__dirname, '..');
const O = require(path.join(RACINE, 'js/sim/outils.js'));
const EU = require(path.join(RACINE, 'js/sim/europe.js'));
const MO = require(path.join(RACINE, 'js/sim/monde.js'));

function lis(f) { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }
let laBase = null, laPhysique = null;
function base() { return laBase || (laBase = EU.lireBase(lis(path.join(RACINE, 'data/europe/base.bin')))); }
/* la zone détaillée, comme dans tests/test_avion_missions.js */
function physique() {
  if (laPhysique) return laPhysique;
  const D = path.join(RACINE, 'data/cote-azur/'), d = { monde: JSON.parse(fs.readFileSync(D + 'monde.json', 'utf8')) };
  ['relief', 'rivage', 'vegetation', 'batiments', 'routes', 'loin'].forEach((n) => { d[n] = O.lirePaquet(lis(D + n + '.bin')); });
  return (laPhysique = MO.physique(d));
}
/* ce que contient l’échantillon : une vallée des Alpes, un altiport, une île, une falaise au bord de l’Atlantique, une grande plaine et ses pistes, un lac, un polder, les bords de la zone */
const LIEUX = [{ aero: 'LOWI', r: 5000 }, { aero: 'LFLJ', r: 4000 }, { aero: 'LGSR', r: 4000 }, { aero: 'LPMA', r: 4000 }, { aero: 'LFPG', r: 4000 }, { aero: 'LSGG', r: 4000 }, { aero: 'EHAM', r: 3000 }, { x: -28672, z: -20480, r: 5000 }, { x: 28672, z: -6144, r: 4000 }];
const ECHANTILLON = path.join(RACINE, 'tests/donnees/europe/echantillon.bin');
let echantillon = null, resserre = 1;
function ouvre() {
  if (echantillon) return;
  const b = lis(ECHANTILLON), l = new DataView(b).getUint32(0, true), t = JSON.parse(Buffer.from(b, 4, l).toString('utf8')); echantillon = {}; resserre = t.resserre;
  Object.keys(t.familles).forEach((k) => { const q = t.familles[k]; echantillon[k] = b.slice(4 + l + q[0], 4 + l + q[0] + q[1]); });
}
function lieux() { ouvre(); return LIEUX.map((l) => Object.assign({}, l, { r: l.r * resserre })); }
/* une famille : {cle: octets} de l’échantillon, ou un fichier de data/europe/t */
function octets(n, i, j, tout) {
  if (tout) { const f = path.join(RACINE, 'data/europe/t', String(n), String(i), j + '.bin'); return fs.existsSync(f) ? lis(f) : null; }
  ouvre();
  return echantillon[n + '/' + i + '/' + j] || null;
}
const reliefs = {}, familles = {};
function famille(B, n, i, j, tout) {
  const cle = (tout ? 'T' : 'E') + n + '/' + i + '/' + j;
  if (familles[cle]) return familles[cle];
  const f = B.famille(n, i, j) && octets(n, i, j, tout);
  if (!f) return null;
  return (familles[cle] = EU.lireFamille(f, n, i, j).map((t, k) => {
    if (!t) return null;
    if (t === 'mer') return EU.tuileMer(n - 1, 2 * i + (k & 1), 2 * j + (k >> 1));
    let a = null;
    if (t.relief) reliefs[t.cle] = { n: t.n, i: t.i, j: t.j, relief: t.relief };
    else for (let m = Math.max(2, t.n + 1); m < 10 && !a; m++) { const c = [t.i >> (m - t.n), t.j >> (m - t.n)]; if (!reliefs[m + '/' + c[0] + '/' + c[1]]) famille(B, m + 1, c[0] >> 1, c[1] >> 1, tout); a = reliefs[m + '/' + c[0] + '/' + c[1]] || null; }
    t.octetsPhoto = null;
    return EU.finir(B, t, a);
  }));
}
function lieuDe(B, o) {
  if (o.aero) { const a = B.aeroport(o.aero); return { x: a.x, z: a.z }; }
  if (o.lat !== undefined) return EU.versMonde(o.lon, o.lat);
  return { x: o.x, z: o.z };
}
function monde(lieu, o) {
  o = o || {};
  const B = o.B || base(), ph = physique(), P = lieuDe(B, lieu), pres = Math.abs(P.x) < 57344 && Math.abs(P.z) < 49152;
  const E = EU.creer({ base: B, physique: ph, origine: pres ? { x: 0, z: 0 } : { x: Math.round(P.x / 4096) * 4096, z: Math.round(P.z / 4096) * 4096 }, detail: o.detail || null });
  /* toutes les tuiles qui touchent le carré demandé, des plus larges aux plus fines, comme europe-sol.js les pose */
  function poser(X, Z, rayon) {
    let nb = 0;
    function descend(n, i, j) {
      const C = 4096 * Math.pow(2, n), l = i * C <= X + rayon && (i + 1) * C >= X - rayon && j * C <= Z + rayon && (j + 1) * C >= Z - rayon ? famille(B, n, i, j, o.tout) : null;
      if (l) l.forEach((t, k) => { if (t && t.mer) t = EU.tuileMer(t.n, t.i, t.j, E.tuile(n, i, j)); if (!t) return; if (!E.tuile(t.n, t.i, t.j)) { E.poser(t); nb++; } if (!t.mer && t.n > 0) descend(n - 1, 2 * i + (k & 1), 2 * j + (k >> 1)); });
    }
    for (let i = -1; i < 1; i++) for (let j = -1; j < 1; j++) descend(10, i, j);
    return nb;
  }
  poser(P.x, P.z, o.rayon || 24000);
  E.suivre(P.x - E.origine.x, P.z - E.origine.z);
  const aVenir = {};
  function solPret(x, z) {
    if (E.solPret(x, z)) return true;
    const n = E.niveau(x, z), C = 4096 * Math.pow(2, n), q = [n, Math.floor((x + E.origine.x) / C), Math.floor((z + E.origine.z) / C)];
    if (aVenir[q] === undefined) aVenir[q] = n < 0 || !!octets(...q, o.tout);
    return !aVenir[q];
  }
  return {
    europe: true, E, ph, base: B, lieu: P, poser, origine: E.origine, pistes: E.pistes, zone: ph.zone,
    hauteur: E.hauteur, normale: E.normale, sol: E.sol, vent: E.vent, reglerVent: ph.reglerVent, distRivage: E.distRivage, vegetation: E.vegetation, densiteVille: E.densiteVille,
    solPret, couleurSol: E.couleurSol, climat: E.climat, suivre: E.suivre, deplacer: E.deplacer, nord: () => EU.nord(E.origine.x, E.origine.z), obstacle: () => null
  };
}
/* l’échantillon : les filles qui touchent un des lieux, leurs couches telles quelles, une image d’un point à la place des photos */
function prelever(resserre) {
  const B = base(), garde = {}, image = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');
  LIEUX.forEach((q) => {
    const P = lieuDe(B, q), r = q.r * resserre;
    function descend(n, i, j) {
      const C = 2048 * Math.pow(2, n);
      if (!B.famille(n, i, j)) return;
      for (let k = 0; k < 4; k++) {
        const a = 2 * i + (k & 1), b = 2 * j + (k >> 1);
        if (a * C > P.x + r || (a + 1) * C < P.x - r || b * C > P.z + r || (b + 1) * C < P.z - r || !B.tuile(n - 1, a, b)) continue;
        (garde[n + '/' + i + '/' + j] = garde[n + '/' + i + '/' + j] || {})[k] = true;
        if (n > 1) descend(n - 1, a, b);
      }
    }
    for (let i = -1; i < 1; i++) for (let j = -1; j < 1; j++) descend(10, i, j);
  });
  const table = {}, blocs = []; let debut = 0;
  Object.keys(garde).sort().forEach((cle) => {
    const u = Buffer.from(octets(...cle.split('/').map(Number), true)), l = u.readUInt32LE(4), t = JSON.parse(u.toString('utf8', 8, 8 + l)), corps = [image]; let ou = image.length;
    t.k = t.k.map((e, k) => {
      if (!garde[cle][k] || e.e !== 2) return garde[cle][k] ? e : { e: 0 };
      e.photo = [0, image.length, 1, 'webp'];
      ['relief', 'eau', 'bati', 'bois', 'champs'].forEach((c) => { if (!e[c]) return; corps.push(u.subarray(8 + l + e[c][0], 8 + l + e[c][0] + e[c][1])); e[c][0] = ou; ou += e[c][1]; });
      return e;
    });
    const tete = Buffer.from(JSON.stringify(t)), debutTete = Buffer.alloc(8); debutTete.write('GGE1', 'latin1'); debutTete.writeUInt32LE(tete.length, 4);
    const b = Buffer.concat([debutTete, tete, ...corps]); table[cle] = [debut, b.length]; debut += b.length; blocs.push(b);
  });
  const t = Buffer.from(JSON.stringify({ resserre, familles: table })), l = Buffer.alloc(4); l.writeUInt32LE(t.length, 0);
  return { n: blocs.length, u: Buffer.concat([l, t, ...blocs]) };
}
function echantillonne() {
  let f = 1, e = prelever(f);
  while (e.u.length > 1.5e6 && f > 0.3) { f = Math.round(100 * f - 5) / 100; e = prelever(f); }
  fs.mkdirSync(path.dirname(ECHANTILLON), { recursive: true }); fs.writeFileSync(ECHANTILLON, e.u);
  console.log(e.n + ' familles, ' + e.u.length + ' octets, rayons × ' + f + ' : ' + ECHANTILLON);
}
module.exports = { monde, base, physique, famille, octets, lis, lieux, EU, O, RACINE };
if (require.main === module) echantillonne();
