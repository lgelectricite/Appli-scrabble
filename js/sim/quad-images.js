/*
 * GGgames — Crampons : les images de la haute finesse (docs/JEU-QUAD.md, § 3.4).
 *
 *   GG.sim.quadImages.lire(tampon) → P                      un paquet GGT1 entier en mémoire (ArrayBuffer ou Uint8Array)
 *   GG.sim.quadImages.lireBlob(blob) → Promise<P>           le même, laissé sur le téléphone : on n’en lit que des morceaux (grandes mosaïques)
 *        P.fiche                    la fiche du paquet : { images, mosaiques, … }
 *        P.corps(debut, octets)     Uint8Array sur le tampon, sans copie (paquet en mémoire seulement)
 *        P.morceau(debut, octets, type) → Blob
 *   GG.sim.quadImages.gere(THREE, renderer) → bool          ce téléphone sait-il vraiment lire ces textures ? Un essai réel, une fois par contexte
 *   GG.sim.quadImages.texture(THREE, renderer, P, nom, { repete, aniso, envoyer, couches, depuis }) → THREE.CompressedTexture ou CompressedArrayTexture
 *        couches : [numéros] ne prend que ces couches du tableau, dans cet ordre ; depuis : n saute les n plus grandes tailles
 *        userData.octets : son poids dans la carte graphique, réductions comprises
 *   GG.sim.quadImages.carreau(P, nom, i, j) → Promise<ImageBitmap|null>    un carreau d’une mosaïque ; null : pas de carreau ici (la réduction suivante suffit)
 *
 * POURQUOI. Une image ordinaire (WebP) se décompresse avant d’entrer dans la carte graphique : 1 024² y pèsent 5,6 Mo avec leurs réductions.
 * Le format ASTC, que tous les iPhone lisent depuis des années, y reste compressé : 0,6 Mo en blocs de 6 × 6 points, sans perte visible. À mémoire
 * égale, les matières et les véhicules sont donc deux fois plus fins, et rien n’est à décompresser au chargement. Un appareil qui ne lit pas l’ASTC
 * (certains ordinateurs) garde les images de base, en WebP : « gere » le dit.
 *
 * LE PAQUET GGT1. « GGT1 », longueur de la fiche (u32 petit-boutiste), la fiche (JSON en UTF-8), des zéros jusqu’au prochain multiple de 16, puis les
 * données ; chaque « debut » se compte depuis le début des données et tombe sur un multiple de 16.
 *   images    { nom : { bloc : 4 | 5 | 6 | 8, srgb : bool, l, h, couches : 0 (image simple) | n, niveaux : [[debut, octets], …] } }   de la plus fine à 1 × 1
 *   mosaiques { nom : { type : 'image/webp', pas (m par point), cote (points par carreau), nx, ny, x0, z0 (m), poids : [octets, …] } }
 *             carreaux rangés ligne par ligne depuis le coin nord-ouest, l’un derrière l’autre à partir de « debut », sans alignement ; 0 octet : absent
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var BLOCS = { 4: 'RGBA_ASTC_4x4_Format', 5: 'RGBA_ASTC_5x5_Format', 6: 'RGBA_ASTC_6x6_Format', 8: 'RGBA_ASTC_8x8_Format' };
  var verdicts = new WeakMap();                                            /* contexte → oui ou non : un essai par contexte graphique, et rien ne retient ceux qui sont fermés */

  function entete(o) {
    if (o.length < 8 || o[0] !== 71 || o[1] !== 71 || o[2] !== 84 || o[3] !== 49) throw new Error('paquet d’images illisible');
    return (o[4] | o[5] << 8 | o[6] << 16 | o[7] << 24) >>> 0;
  }
  function texte(o) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(o);
    var s = '', i; for (i = 0; i < o.length; i++) s += '%' + (o[i] < 16 ? '0' : '') + o[i].toString(16);
    return decodeURIComponent(s);
  }
  function ouvre(fiche, base) {                                            /* les débuts des carreaux, une fois pour toutes */
    Object.keys(fiche.mosaiques || {}).forEach(function (n) {
      var m = fiche.mosaiques[n], k = m.poids.length, d = new Float64Array(k + 1), i;
      if (k !== m.nx * m.ny) throw new Error('mosaïque incomplète');
      for (d[0] = m.debut, i = 0; i < k; i++) d[i + 1] = d[i] + m.poids[i];
      m.debuts = d;
    });
    return { fiche: fiche, base: base };
  }
  function lire(tampon) {
    var o = tampon instanceof Uint8Array ? tampon : new Uint8Array(tampon), n = entete(o);
    if (8 + n > o.length) throw new Error('paquet d’images coupé');
    var P = ouvre(JSON.parse(texte(o.subarray(8, 8 + n))), 8 + n + 15 & ~15);
    P.corps = function (debut, octets) {
      if (P.base + debut + octets > o.length) throw new Error('paquet d’images coupé');
      return o.subarray(P.base + debut, P.base + debut + octets);
    };
    P.morceau = function (debut, octets, type) { return new Blob([P.corps(debut, octets)], { type: type || '' }); };
    return P;
  }
  function octetsDe(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Response(blob).arrayBuffer();
  }
  function lireBlob(blob) {
    return octetsDe(blob.slice(0, 8)).then(function (t) {
      var n = entete(new Uint8Array(t));
      if (8 + n > blob.size) throw new Error('paquet d’images coupé');
      return octetsDe(blob.slice(8, 8 + n)).then(function (f) {
        var P = ouvre(JSON.parse(texte(new Uint8Array(f))), 8 + n + 15 & ~15);
        P.corps = function () { throw new Error('paquet laissé sur le téléphone : passer par morceau()'); };
        P.morceau = function (debut, octets, type) { return blob.slice(P.base + debut, P.base + debut + octets, type || ''); };
        return P;
      });
    });
  }

  function octetsAstc(l, h, bloc) { return Math.ceil(l / bloc) * Math.ceil(h / bloc) * 16; }
  function fabrique(THREE, f, donnees) {                                   /* donnees(niveau) → Uint8Array, toutes les couches à la suite */
    if (!BLOCS[f.bloc] || THREE[BLOCS[f.bloc]] === undefined) throw new Error('format d’image inconnu');
    var i, l = f.l, h = f.h, n = f.couches || 1, mm = [], total = 0, d, t;
    for (i = 0; i < f.niveaux.length; i++) {
      d = donnees(i);
      if (d.length !== octetsAstc(l, h, f.bloc) * n) throw new Error('image mal rangée');
      mm.push({ data: d, width: l, height: h }); total += d.length;
      l = Math.max(1, l >> 1); h = Math.max(1, h >> 1);
    }
    t = f.couches ? new THREE.CompressedArrayTexture(mm, f.l, f.h, f.couches, THREE[BLOCS[f.bloc]], THREE.UnsignedByteType)
      : new THREE.CompressedTexture(mm, f.l, f.h, THREE[BLOCS[f.bloc]], THREE.UnsignedByteType);
    t.colorSpace = f.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.minFilter = mm.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
    t.userData = { octets: total };
    return t;
  }
  function texture(THREE, renderer, P, nom, o) {
    var f = (P.fiche.images || {})[nom], t, c, n; o = o || {};
    if (!f) throw new Error('image absente : ' + nom);
    c = f.couches ? o.couches : null; n = Math.min(o.depuis || 0, f.niveaux.length - 1);
    if (c || n) {
      if (c && c.some(function (k) { return !(k >= 0 && k < f.couches); })) throw new Error('couche absente : ' + nom);
      f = { bloc: f.bloc, srgb: f.srgb, l: Math.max(1, f.l >> n), h: Math.max(1, f.h >> n), couches: c ? c.length : f.couches, toutes: f.couches, niveaux: f.niveaux.slice(n) };
    }
    t = fabrique(THREE, f, function (i) {
      var d = P.corps(f.niveaux[i][0], f.niveaux[i][1]), q, r, k; if (!c) return d;
      q = d.length / f.toutes; r = new Uint8Array(q * c.length);
      for (k = 0; k < c.length; k++) r.set(d.subarray(c[k] * q, (c[k] + 1) * q), k * q);
      return r;
    });
    t.wrapS = t.wrapT = o.repete === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    t.anisotropy = Math.min(o.aniso || 4, renderer.capabilities.getMaxAnisotropy());
    t.name = nom; t.needsUpdate = true;
    if (o.envoyer !== false) renderer.initTexture(t);
    return t;
  }

  /* ---------- l’essai réel ----------
   * Dire « je connais ce format » ne suffit pas : on peint douze points et on relit leur couleur. Deux images à trois couches, dans les deux formats du jeu (6 × 6 tel quel, 8 × 8 en sRVB) :
   * une couche unie qu’on ne doit pas voir, une autre unie, puis un vrai bloc, orangé à gauche et bleu à droite ; et de même dans leur réduction, à un autre uni près.
   * L’iPhone simulé d’Apple rend juste l’image pleine, et noires les réductions en sRVB : de près tout est beau, et à deux pas tout est noir. */
  function uni(r, v, b) {                                                  /* bloc ASTC d’une seule couleur, valable à toutes les tailles de bloc */
    return [0xFC, 0xFD, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, r, r, v, v, b, b, 255, 255];
  }
  /* (200, 60, 30) à gauche, (20, 140, 220) à droite : faits par outils/quad/images.py, sans écart */
  var VRAIS = { 6: [2, 1, 145, 41, 120, 24, 61, 184, 1, 0, 0, 0, 0, 63, 240, 3], 8: [6, 0, 145, 41, 120, 24, 61, 184, 1, 0, 0, 0, 255, 0, 255, 0] };
  /* l’image pleine : l’uni (51, 204, 102), puis les deux moitiés ; la réduction : l’uni (20, 140, 220), puis les deux moitiés ; et les mêmes, une fois la courbe sRVB défaite */
  var ATTENDUS = [51, 204, 102, 200, 60, 30, 20, 140, 220, 20, 140, 220, 200, 60, 30, 20, 140, 220, 8, 154, 34, 147, 11, 3, 2, 67, 182, 2, 67, 182, 147, 11, 3, 2, 67, 182];
  function essaie(THREE, renderer) {
    var gl = renderer.getContext(), avant = renderer.getRenderTarget(), images = [], cible = null, geo = null, mat = null, oui = false, lu = new Uint8Array(48), m, efface;
    if (!renderer.capabilities.isWebGL2 || !gl.getExtension('WEBGL_compressed_texture_astc')) return false;
    efface = renderer.autoClear;
    function image(bloc, srgb) {
      var t = fabrique(THREE, { bloc: bloc, srgb: srgb, l: 2 * bloc, h: 2 * bloc, couches: 3, niveaux: [0, 1] }, function (i) {
        var d = [], n = i ? 1 : 4, k; [uni(255, 0, 0), i ? uni(20, 140, 220) : uni(51, 204, 102), VRAIS[bloc]].forEach(function (b) { for (k = 0; k < n; k++) d = d.concat(b); }); return new Uint8Array(d);
      });
      images.push(t); t.minFilter = THREE.NearestMipmapNearestFilter; t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return { value: t };
    }
    try {
      cible = new THREE.WebGLRenderTarget(12, 1, { depthBuffer: false });
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { a: image(6, false), b: image(8, true) }, depthTest: false, depthWrite: false,
        vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position, 1.0); }',
        fragmentShader: 'precision highp float; precision highp sampler2DArray; uniform sampler2DArray a, b; out vec4 c;\n' +
          'void main() { float i = floor(mod(gl_FragCoord.x, 3.0)), n = floor(mod(gl_FragCoord.x, 6.0) / 3.0); vec3 p = vec3(i > 1.5 ? 0.875 : 0.125, 0.5, i < 0.5 ? 1.0 : 2.0); c = gl_FragCoord.x < 6.0 ? textureLod(a, p, n) : textureLod(b, p, n); }' });
      m = new THREE.Mesh(geo, mat); m.frustumCulled = false;
      renderer.autoClear = true; renderer.setRenderTarget(cible); renderer.render(m, new THREE.Camera());
      renderer.readRenderTargetPixels(cible, 0, 0, 12, 1, lu);
      oui = ATTENDUS.every(function (v, i) { return Math.abs(lu[4 * Math.floor(i / 3) + i % 3] - v) <= 4; });
    } catch (e) { oui = false; }
    renderer.autoClear = efface; renderer.setRenderTarget(avant);
    images.forEach(function (t) { t.dispose(); }); if (cible) cible.dispose(); if (geo) geo.dispose(); if (mat) mat.dispose();
    return oui;
  }
  function gere(THREE, renderer) {
    var gl = renderer.getContext();
    if (verdicts.has(gl)) return verdicts.get(gl);
    if (gl.isContextLost && gl.isContextLost()) return false;              /* on ne retient rien d’un contexte perdu */
    verdicts.set(gl, essaie(THREE, renderer));
    return verdicts.get(gl);
  }

  function carreau(P, nom, i, j) {
    var m = P.fiche.mosaiques[nom], k = j * m.nx + i;
    if (i < 0 || j < 0 || i >= m.nx || j >= m.ny || !m.poids[k]) return Promise.resolve(null);
    return createImageBitmap(P.morceau(m.debuts[k], m.poids[k], m.type), { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  }

  GG.sim.quadImages = { lire: lire, lireBlob: lireBlob, gere: gere, texture: texture, carreau: carreau, octetsAstc: octetsAstc };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.quadImages;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
