/* usage : node outils/sons/rendre.js <arbre> <scenario.json> <sortie.wav> [--sons <autre sons.js>] [--paquet <fichier -sons.bin>]
 *
 * Fait jouer hors ligne le vrai moteur de son du jeu (GG.sim.sons.rendre, dans Chromium) et ecrit un WAV 16 bits stereo.
 * scenario = { secondes, fe (44100), volume (1), moteur: 'auto4' | 'auto6' | 'electrique', vrais: 'pitchoun' (facultatif : range d'abord
 *              data/corniche/voitures/<vrais>-sons.bin, et circulation-sons.bin s'il existe),
 *              points: [[t, { tours, charge, interieur, distance, vitesse, marche, rapport... }], ...]  (entre deux points : en ligne droite),
 *              paliers: true  (aucune ligne droite : chaque etat dure jusqu'au suivant),
 *              demarrer: seconde (facultatif : lance le demarreur), sons: [{ t, nom, volume, hauteur }] }
 * --sons : prend un autre sons.js que celui de l'arbre (par exemple celui de la version 69, pour comparer).
 * --paquet : prend ce fichier-la pour la voiture « vrais », au lieu de celui de l'arbre (pour essayer un paquet avant de l'inscrire).
 * Il faut : NODE_PATH vers playwright, CHROMIUM_PATH vers le navigateur. Rien ne sort sur le reseau.
 */
'use strict';
var fs = require('fs'), path = require('path');
var a = process.argv.slice(2);
function option(nom) { var i = a.indexOf(nom), v = null; if (i >= 0) { v = a[i + 1]; a.splice(i, 2); } return v; }
var autre = option('--sons'), essai = option('--paquet');
if (a.length < 3) { console.error('usage : node outils/sons/rendre.js <arbre> <scenario.json> <sortie.wav> [--sons <autre sons.js>] [--paquet <fichier -sons.bin>]'); process.exit(2); }
var sc = JSON.parse(fs.readFileSync(a[1], 'utf8')), chromium = require('playwright').chromium;

function paquet(id) {
  var f = essai && id === sc.vrais ? essai : path.join(a[0], 'data/corniche/voitures', id + '-sons.bin');
  return fs.existsSync(f) ? fs.readFileSync(f).toString('base64') : null;
}
function wav(b, fe, voies) {
  var h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + b.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(voies, 22);
  h.writeUInt32LE(fe, 24); h.writeUInt32LE(fe * voies * 2, 28); h.writeUInt16LE(voies * 2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(b.length, 40);
  return Buffer.concat([h, b]);
}
(async function () {
  var nav = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] }), page = await nav.newPage(), r, f, code = 0;
  try {
    page.on('pageerror', function (e) { console.error('page : ' + e.message); code = 1; });
    await page.addScriptTag({ path: path.join(a[0], 'js/sim/outils.js') });
    await page.addScriptTag({ path: autre || path.join(a[0], 'js/sim/sons.js') });
    r = await page.evaluate(async function (o) {
      var sc = o.sc, S = GG.sim.sons, P = sc.points || [], mots = [], k, ex = {};
      function ranger(id, b64) {
        var s = atob(b64), u = new Uint8Array(s.length), i; for (i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
        mots.push(id + ' : ' + (S.vrais ? S.vrais(id, GG.sim.outils.lirePaquet(u.buffer)) + ' ' + (S.vrais.refus || '') : 'ce sons.js ne connait pas les vrais sons'));
      }
      for (k in o.paquets) ranger(k, o.paquets[k]);
      function etat(t) {
        var i = 0, A, B, x, c;
        while (i + 1 < P.length && P[i + 1][0] <= t) i++;
        A = P[i][1]; B = P[Math.min(i + 1, P.length - 1)]; x = B[0] > P[i][0] ? Math.max(0, Math.min(1, (t - P[i][0]) / (B[0] - P[i][0]))) : 0; B = B[1];
        for (c in A) ex[c] = !sc.paliers && typeof A[c] === 'number' && typeof B[c] === 'number' && c !== 'rapport' ? A[c] + (B[c] - A[c]) * x : A[c];
        return ex;
      }
      var d = {}, b, n, v, i, j, s, y, crete = 0;
      for (k in sc) if (k !== 'points' && k !== 'secondes') d[k] = sc[k];
      d.etat = etat; if (sc.volume === undefined) d.volume = 1; if (sc.vrais && !d.options) d.options = { vrais: sc.vrais };
      b = await S.rendre(d, sc.secondes); n = b.length; v = b.numberOfChannels; y = new Int16Array(n * v);
      for (j = 0; j < v; j++) { s = b.getChannelData(j); for (i = 0; i < n; i++) { crete = Math.max(crete, Math.abs(s[i])); y[i * v + j] = Math.round(Math.max(-1, Math.min(1, s[i])) * 32767); } }
      y = new Uint8Array(y.buffer); s = []; for (i = 0; i < y.length; i += 32768) s.push(String.fromCharCode.apply(null, y.subarray(i, i + 32768)));
      return { fe: b.sampleRate, voies: v, son: btoa(s.join('')), mots: mots, crete: crete };
    }, { sc: sc, paquets: (function () { var p = {}, l = sc.vrais ? [sc.vrais, 'circulation'] : [], k, b; for (k = 0; k < l.length; k++) if ((b = paquet(l[k]))) p[l[k]] = b; return p; })() });
    f = Buffer.from(r.son, 'base64'); fs.writeFileSync(a[2], wav(f, r.fe, r.voies));
    console.log(a[2] + ' : ' + (f.length / 2 / r.voies / r.fe).toFixed(2) + ' s, ' + r.fe + ' Hz, crete ' + r.crete.toFixed(3) + (r.mots.length ? ' | ' + r.mots.join(' | ') : ''));
  } finally { await nav.close(); }
  process.exit(code);
})().catch(function (e) { console.error(String(e && e.message || e)); process.exit(1); });
