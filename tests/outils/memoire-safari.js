/*
 * Ce que Safari réserverait à chaque image, calculé d’après son code source (ANGLE sur Metal), dans n’importe quel navigateur.
 *
 * Deux pièges que Chrome ne montre pas, et qui ont fait tomber la page des iPhones en version 66 (1 357 Mo réservés à chaque image) :
 *   1. un nuanceur qui a une valeur « flat » : Safari réécrit les indices de chaque dessin, et réserve à chaque fois la place du dessin PLUS tout
 *      ce qui le précède dans son tampon d’indices. Ruineux quand on dessine des centaines de morceaux d’une grande réserve (WEBGL_multi_draw).
 *      Un tampon écrit par la puce n’est jamais repris pour le dessin suivant : chacun en prend un neuf, de la plus grande taille demandée jusque-là ;
 *   2. un tampon retouché (bufferSubData) alors que la puce s’en sert encore : Safari met de côté une copie du tampon entier, à chaque écriture.
 *
 * À poser avant la page (addInitScript). Ensuite, dans la page : window.__safari.lis() → { images, reecrit, copies, enVol } en Mo, au pire d’une image.
 * L’option WEBGL_provoking_vertex, qui évite le premier piège, est cachée exprès : un moteur qui ne la connaît pas doit tenir aussi.
 */
module.exports = function () {
  const P = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype; if (!P || window.__safari) return;
  const Mo = 1048576, OCTETS = { 5121: 1, 5123: 2, 5125: 4 }, INDICES = 0x8893, SOMMETS = 0x8892;
  let img = { r: 0, c: 0 }, serie = 1, fini = 0, file = [], bloc = 65535, prog = null, vao = null, elNul = null, toile = null, E;
  const plats = new WeakMap(), sources = new WeakMap(), ele = new WeakMap(), infos = new WeakMap(), sert = new WeakMap(), lie = {};
  const vide = () => { E = { images: 0, dessins: 0, reecrit: 0, copies: 0, enVol: 0 }; }; vide();
  const avant = (nom, f) => { const g = P[nom]; if (g) P[nom] = function () { toile = this; f(arguments); return g.apply(this, arguments); }; };
  const tampon = c => c === INDICES ? (vao ? ele.get(vao) : elNul) : lie[c];
  const flat = s => /(^|[^\w])flat\s/m.test(s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''));
  avant('shaderSource', a => sources.set(a[0], flat(String(a[1]))));
  avant('attachShader', a => { if (sources.get(a[1])) plats.set(a[0], true); });
  avant('useProgram', a => { prog = a[0]; });
  avant('bindVertexArray', a => { vao = a[0]; });
  avant('bindBuffer', a => { if (a[0] !== INDICES) lie[a[0]] = a[1]; else if (vao) ele.set(vao, a[1]); else elNul = a[1]; });
  avant('bufferData', a => { const b = tampon(a[0]); if (b) infos.set(b, { t: typeof a[1] === 'number' ? a[1] : a[1] ? a[1].byteLength : 0, s: 0 }); });
  avant('bufferSubData', a => { const b = tampon(a[0]), q = b && infos.get(b); if (q && q.s > fini) { img.c += q.t; q.s = serie; } });
  avant('vertexAttribPointer', () => { const k = vao || P; if (!sert.has(k)) sert.set(k, new Set()); if (lie[SOMMETS]) sert.get(k).add(lie[SOMMETS]); });
  avant('finish', () => { fini = serie++; file = [0]; });
  const employe = () => { E.dessins++; const l = [...(sert.get(vao || P) || [])]; l.push(tampon(INDICES)); l.forEach(b => { const q = b && infos.get(b); if (q) q.s = serie; }); };
  const reserve = o => { if (!prog || !plats.get(prog)) return; bloc = Math.max(bloc, Math.ceil(o / 4) * 4); img.r += bloc; };
  avant('drawElements', a => { employe(); if (a[0]) reserve(a[1] * OCTETS[a[2]] + a[3]); });
  avant('drawElementsInstanced', a => { employe(); if (a[0]) reserve(a[1] * OCTETS[a[2]] + a[3]); });
  avant('drawArrays', a => { employe(); if (a[0]) reserve(a[2] * 4); });
  avant('drawArraysInstanced', a => { employe(); if (a[0]) reserve(a[2] * 4); });
  /* une partie qui se ferme rend sa toile (loseContext) : on lâche tout ce qui venait d’elle. Un seul programme gardé ici retiendrait la toile, et par elle la partie
     entière, une cinquantaine de Mo : selon que le menu dessinait ou non une vignette juste après, « la mémoire ne monte pas » mesurait l’outil, pas le jeu */
  const oublie = () => { prog = vao = elNul = toile = null; for (const k in lie) delete lie[k]; sert.delete(P); };
  const ge = P.getExtension;
  P.getExtension = function (n) {
    if (n === 'WEBGL_provoking_vertex') return null;
    const x = ge.apply(this, arguments);
    if (n === 'WEBGL_lose_context' && x && !x.vu) { x.vu = true; const f = x.loseContext, moi = this; x.loseContext = function () { if (toile === moi) oublie(); return f.apply(this, arguments); }; }
    if (n === 'WEBGL_multi_draw' && x && !x.vu) { x.vu = true; const f = x.multiDrawElementsWEBGL; x.multiDrawElementsWEBGL = function (mode, nb, i0, type, dec, j0, n2) { employe(); for (let i = 0; i < n2; i++) reserve(nb[i0 + i] * OCTETS[type] + dec[j0 + i]); return f.apply(this, arguments); }; }
    return x;
  };
  /* une image se compte quand elle a dessiné ; la puce la finit deux images plus tard */
  const clore = () => {
    if (E.dessins) { E.images++; E.reecrit = Math.max(E.reecrit, img.r / Mo); E.copies = Math.max(E.copies, img.c / Mo); file.push(img.r + img.c); E.enVol = Math.max(E.enVol, file.reduce((s, x) => s + x, 0) / Mo); if (file.length > 2) file.shift(); fini = Math.max(fini, serie - 2); serie++; }
    E.dessins = 0; img = { r: 0, c: 0 };
  };
  const raf = window.requestAnimationFrame; let arme = false;
  window.requestAnimationFrame = function (f) { if (!arme) { arme = true; raf.call(window, () => { arme = false; clore(); }); } return raf.call(window, f); };
  const arrondi = x => Math.round(x * 10) / 10;
  window.__safari = { clore, vider: vide, lis: () => ({ images: E.images, reecrit: arrondi(E.reecrit), copies: arrondi(E.copies), enVol: arrondi(E.enVol) }) };
};
