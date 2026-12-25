#!/usr/bin/env node
/*
 * GGgames - l'Europe du jeu d'avion : les plans de descente relus sur le sol définitif, étape 11.
 *
 *   node degager.js <degage.json> [processus à la fois]        data/europe du dépôt doit être la sortie complète de l'étape 10
 *
 * approches.py lit le relief brut à 200 m près et commence à 500 m du seuil : une butte au ras de la piste lui échappe. Ici, chaque sens ouvert est relu sur le sol même du jeu, de 40 m du seuil à
 * 14 km, pour l'avion qui vise le plus court. Celui qui passerait à moins de 3 m du sol (1,5 m tout près du seuil) reçoit la plus petite pente qui le dégage, ou se ferme s'il lui faut plus de 6,5°.
 * Écrit {identifiant de piste: [[pente, portée] vers a, [pente, portée] vers b]}, que degager.py reporte dans approches.pkl ; puis l'étape 10 se refait.
 */
'use strict';
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const PARTS = 20, LOIN = 14000, RAIDE = 6.5;
/* de combien le plan passe au moins au-dessus du sol (m), selon la distance au seuil (m) */
const D = [40, 150, 500, 1500, 4000, 9000], H = [2, 2, 5, 20, 60, 80];
function garde(d) { let k = 0; while (k < 4 && d > D[k + 1]) k++; return H[k] + (H[k + 1] - H[k]) * Math.min(1, (d - D[k]) / (D[k + 1] - D[k])); }

/* le sol sous l'axe d'un sens : [distance au seuil, hauteur au-dessus de lui]…, tous les 20 m près de la piste, 40 m plus loin */
function profil(M, q, s) {
  const dx = q.b.x - q.a.x, dz = q.b.z - q.a.z, L = Math.hypot(dx, dz), T = s ? q.b : q.a, ux = (s ? dx : -dx) / L, uz = (s ? dz : -dz) / L, l = [];
  for (let d = 40; d <= Math.min(q.portees[s], LOIN); d += d < 2000 ? 20 : 40) l.push([d, M.E.hauteur(T.x + ux * d - M.origine.x, T.z + uz * d - M.origine.z) - T.y]);
  return l;
}
/* → [pente, portée] s'il faut les changer, sinon null */
function degager(l, q, s) {
  const vise = q.longueur > 900 ? 90 : 60, tan = Math.tan(q.pentes[s] * Math.PI / 180), bout = Math.min(q.portees[s], LOIN);
  if (!l.some(([d, h]) => (d + vise) * tan - h < Math.min(3, 1 + d / 75))) return null;
  let pire = 0, pente = 0, portee = 0;
  for (const [d, h] of l) {
    pire = Math.max(pire, Math.atan((h + garde(d)) / (d + vise)) * 180 / Math.PI);
    const p = Math.max(q.pentes[s], Math.ceil(pire * 10 - 1e-6) / 10); if (p <= RAIDE) { pente = p; portee = d; }
  }
  if (portee >= bout - 40) return pente > q.pentes[s] ? [pente, q.portees[s]] : null;
  return portee < 1500 ? [0, 0] : [pente, Math.floor(portee / 100) * 100];
}

/* une part des aéroports, voisins ensemble : ils partagent leurs tuiles */
function part(n) {
  const A = require(path.join(__dirname, '../../tests/aide_europe.js')), B = A.base(), out = {}, c = (v) => Math.floor(v / 131072); let sens = 0;
  const tous = B.aeroports.filter((a) => !a.zone).sort((a, b) => c(a.x) - c(b.x) || c(a.z) - c(b.z) || a.z - b.z);
  tous.slice(Math.floor(n * tous.length / PARTS), Math.floor((n + 1) * tous.length / PARTS)).forEach((a) => {
    const P = B.pistes(a), M = A.monde({ aero: a.id }, { rayon: Math.min(LOIN, Math.max(...P.map((q) => Math.max(...q.portees)))) + 4000, tout: true });
    P.forEach((q) => [0, 1].forEach((s) => {
      const r = q.pentes[s] ? (sens++, degager(profil(M, q, s), q, s)) : null;
      if (r) (out[q.id] = out[q.id] || [0, 1].map((k) => [q.pentes[k], q.portees[k]]))[s] = r;
    }));
  });
  process.stdout.write(JSON.stringify({ sens, out }));
}
/* chaque part dans son processus : les tuiles de toute l'Europe ne tiennent pas ensemble en mémoire */
function tout(sortie, front) {
  const out = {}; let n = 0, reste = PARTS, sens = 0;
  function suivante() {
    if (n === PARTS) return;
    const p = spawn(process.execPath, [__filename, '--part', String(n++)], { stdio: ['ignore', 'pipe', 'inherit'] }), l = [];
    p.stdout.on('data', (d) => l.push(d));
    p.on('close', (code) => {
      if (code) process.exit(1);
      const r = JSON.parse(Buffer.concat(l).toString('utf8')); sens += r.sens; Object.assign(out, r.out);
      if (--reste) return suivante();
      const ids = Object.keys(out).sort(); fs.writeFileSync(sortie, JSON.stringify(ids.reduce((o, id) => { o[id] = out[id]; return o; }, {})));
      console.log(sens + ' sens relus, ' + ids.length + ' pistes à corriger');
    });
  }
  for (let k = 0; k < front; k++) suivante();
}

if (process.argv[2] === '--part') part(+process.argv[3]);
else if (process.argv[2]) tout(process.argv[2], +process.argv[3] || 2);
else { console.log('node degager.js <degage.json> [processus à la fois]'); process.exit(1); }
