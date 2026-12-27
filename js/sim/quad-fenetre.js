/*
 * GGgames — Crampons (quads et buggys) : la fenêtre fine du sol, recopiée sur la carte graphique.
 * Cahier : docs/JEU-QUAD.md, § 6.4. Le sol (quad-decor.js) et la nature (quad-nature.js) lisent les mêmes textures.
 *
 *   var W = GG.sim.quadFenetre.creer({THREE, renderer, sol:S})
 *   W.tH (R32F 512², hauteur)   W.tN (RGBA8, comme F.N : normale x et z, eau, ombre propre)   W.tT (RG8 : nature, tassement)
 *                                  tores : le texel (i & 511, j & 511) est le point (i, j) compté depuis (x0, z0), au pas de 12,5 cm
 *   W.uniformes                    {uFenH, uFenN, uFenT, uFenO (x0, z0, pas, 512), uFenC (i, j du premier point, i, j du dernier : ce que la carte graphique tient, d’un seul tenant)} : objets partagés, jamais remplacés
 *   W.maj(ms) → blocs envoyés      à chaque image, après S.fenetre.suivre ; en roulant jamais plus de W.plafond (1 ms), deux blocs au moins (trois s’il en attend plus de six), sauf si ms ≥ 50 (préparation) : tout part
 *   W.sur[s]                       la clé (F.qui) du bloc que la carte graphique montre à la place s ; −1 : rien encore. Un bloc que les roues retouchent y reste bon à voir en attendant sa retouche
 *   W.octets, W.detruire()
 *
 * Idées directrices :
 *   — le sol calcule des blocs de 64 × 64 points et les signale dans F.sales ; seuls ces blocs partent, un par un, et l’on s’arrête dès que le temps est écoulé ;
 *   — un bloc qui attend reste dans F.sales, avec F.sale[s] = 1 : tant qu’il y est, sa place sur la carte graphique montre encore autre chose ;
 *   — les blocs neufs d’abord, du plus proche au plus lointain ; ceux que les roues retouchent passent avec les plus lointains, puis avant eux dès qu’ils attendent : l’ornière peut arriver trois images plus tard, le sol jamais ;
 *   — l’horloge de Safari avance d’une milliseconde entière à la fois : le temps peut être « écoulé » dès le premier bloc. D’où deux ou trois blocs au moins, quoi qu’elle dise ;
 *   — aucune allocation en roulant : la nature et le tassement s’entrelacent dans un tampon d’un bloc, fait une fois pour toutes ;
 *   — le tassement voyage avec la nature : l’herbe se couche où l’on a roulé, sans autre lecture.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  var BLOC = 64;

  function maintenant() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }

  function creer(o) {
    var THREE = o.THREE || root.THREE, renderer = o.renderer, S = o.sol, F = S.fenetre, n = F.n, nb = F.nb, gl = renderer.getContext(), mort = false;
    var duo = new Uint8Array(BLOC * BLOC * 2), tous = new Uint8Array(n * n * 2), ordre = new Float64Array(nb * nb), age = new Uint8Array(nb * nb);

    function texture(d, format, type, lineaire) {
      var t = new THREE.DataTexture(d, n, n, format, type);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = lineaire ? THREE.LinearFilter : THREE.NearestFilter;
      t.generateMipmaps = false; t.unpackAlignment = 1; t.flipY = false; t.needsUpdate = true;
      renderer.initTexture(t);
      return t;
    }
    /* un bloc sur deux canaux ; F.C manque aux vieilles fenêtres : le sol y est alors tenu pour intact */
    function meler(x, y, cible, large, cx, cy) {
      var T = F.T, C = F.C, i, j, p, q;
      for (j = 0; j < BLOC; j++) for (i = 0, p = (y + j) * n + x, q = ((cy + j) * large + cx) * 2; i < BLOC; i++, p++, q += 2) { cible[q] = T[p]; cible[q + 1] = C ? C[p] : 0; }
    }
    for (var b = 0; b < nb; b++) for (var a = 0; a < nb; a++) meler(a * BLOC, b * BLOC, tous, n, a * BLOC, b * BLOC);

    var W = { fenetre: F, plafond: 1, envoyes: 0, attente: 0, ms: 0, octets: n * n * 10, sur: new Int32Array(F.qui) };
    W.tH = texture(F.H, THREE.RedFormat, THREE.FloatType, false);
    W.tN = texture(F.N, THREE.RGBAFormat, THREE.UnsignedByteType, true);
    W.tT = texture(tous, THREE.RGFormat, THREE.UnsignedByteType, false);
    W.tT.image = { data: null, width: n, height: n }; tous = null;            /* la copie entière n’a servi qu’une fois */
    W.uniformes = {
      uFenH: { value: W.tH }, uFenN: { value: W.tN }, uFenT: { value: W.tT },
      uFenO: { value: new THREE.Vector4(S.x0, S.z0, F.pas, n) }, uFenC: { value: new THREE.Vector4(0, 0, -1, -1) }
    };
    F.vide();

    function lier(t) { renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(t).__webglTexture); }
    /* le rang d’un bloc : neuf, sa distance au milieu de la fenêtre ; retouché par une roue, avec les neufs du bord, puis avant eux s’il attend */
    function rang(s) {
      if (W.sur[s] === F.qui[s]) return 18 - 5 * age[s];
      var i0 = F.i0 >> 6, j0 = F.j0 >> 6, x = ((s % nb) - i0 & nb - 1) + 0.5 - nb / 2, y = (((s / nb) | 0) - j0 & nb - 1) + 0.5 - nb / 2;
      return x * x + y * y;
    }

    /*
     * Ce que la carte graphique tient, en rectangle : la fenêtre, moins les bords qui attendent leurs blocs. L’eau et la poussière s’y fient. Il disait « tout » ou « rien » : la rive d’un gué
     * et la poussière au sol changeaient d’aspect à chaque bloc qui attendait, donc sans arrêt dès que les roues creusent
     */
    function manque(x, y) { x += F.i0 >> 6; y += F.j0 >> 6; var s = (y & nb - 1) * nb + (x & nb - 1); return F.tient(x, y) && W.sur[s] === F.qui[s] ? 0 : 1; }
    function tenu() {
      var a = 0, b = 0, c = nb - 1, d = nb - 1, i, j, g, h, k, l, m;
      while (a <= c && b <= d) {
        for (g = h = k = l = 0, j = b; j <= d; j++) { g += manque(a, j); h += manque(c, j); }
        for (i = a; i <= c; i++) { k += manque(i, b); l += manque(i, d); }
        m = Math.max(g, h, k, l); if (!m) break;
        if (m === g) a++; else if (m === h) c--; else if (m === k) b++; else d--;
      }
      for (j = b; j <= d; j++) for (i = a; i <= c; i++) if (manque(i, j)) c = a - 1;      // un trou au milieu : rien n’est sûr
      W.uniformes.uFenC.value.set(F.i0 + a * BLOC, F.j0 + b * BLOC, F.i0 + (c + 1) * BLOC - 1, F.j0 + (d + 1) * BLOC - 1);
    }

    W.maj = function (ms) {
      var q = F.nSales, L = F.sales, t0, fin, k, i, m, s, x, y, fait = 0, r;
      W.envoyes = 0; W.ms = 0;
      if (mort || (gl.isContextLost && gl.isContextLost())) return 0;
      if (q) {
        t0 = maintenant(); fin = t0 + (ms >= 50 ? 1e9 : Math.min(ms > 0 ? ms : W.plafond, W.plafond));
        for (k = 0; k < q; k++) ordre[k] = rang(L[k]);
        renderer.state.activeTexture(gl.TEXTURE0);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        while (fait < q) {
          m = fait; for (k = fait + 1; k < q; k++) if (ordre[k] < ordre[m]) m = k;
          s = L[m]; r = ordre[m]; L[m] = L[fait]; ordre[m] = ordre[fait]; L[fait] = s; ordre[fait] = r;
          x = (s % nb) * BLOC; y = ((s / nb) | 0) * BLOC;
          /* le premier point donné par son rang, non par des octets à sauter : Safari les recopierait aussi, trente fois le bloc */
          gl.pixelStorei(gl.UNPACK_ROW_LENGTH, n);
          lier(W.tH); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, BLOC, BLOC, gl.RED, gl.FLOAT, F.H, y * n + x);
          lier(W.tN); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, BLOC, BLOC, gl.RGBA, gl.UNSIGNED_BYTE, F.N, (y * n + x) * 4);
          gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
          meler(x, y, duo, BLOC, 0, 0); lier(W.tT); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, BLOC, BLOC, gl.RG, gl.UNSIGNED_BYTE, duo);
          F.sale[s] = 0; W.sur[s] = F.qui[s]; age[s] = 0; fait++;
          if (fait > (q > 6 ? 2 : 1) && maintenant() >= fin) break;
        }
        /* ceux qui attendent passent en tête de liste */
        for (k = fait, i = 0; k < q; k++, i++) { L[i] = L[k]; if (age[L[k]] < 255) age[L[k]]++; }
        F.nSales = i;
        renderer.state.unbindTexture(); W.ms = maintenant() - t0;
      }
      W.envoyes = fait; W.attente = F.nSales;
      tenu();
      return fait;
    };
    W.detruire = function () { if (mort) return; mort = true; W.tH.dispose(); W.tN.dispose(); W.tT.dispose(); W.fenetre = F = null; W.maj = function () { return 0; }; };
    return W;
  }

  var api = { creer: creer };
  GG.sim.quadFenetre = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
