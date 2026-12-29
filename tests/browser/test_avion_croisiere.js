/*
 * La vue de croisière de « Ciel d’Azur » (docs/EUROPE.md, § 5.3 et 5.4), dans un vrai navigateur : le vrai monde et le vrai décor, sans la partie, au large de la Côte d’Azur.
 *   - la mer : de 3 000 à 10 000 m, aucun carreau de vagues ne se répète dans le reflet du soleil ; ni cercle ni changement dans les moutons là où une vague change d’échelle ;
 *   - le sol : la photo d’été blanchit les toits et le calcaire ; on les fonce de près, mais sans qu’un cercle suive l’avion ;
 *   - au ras des côtes, la mer ne dépend pas de ce que la carte graphique dessinait juste avant : redessinée, l’image est la même au point près ;
 *   - les nuages : vus de haut, il y en a jusqu’à l’horizon. La carte graphique place seule ceux du lointain : on lui redemande ce qu’elle a calculé (transform feedback), et chacun doit
 *     être celui que le décor bâtit de près dans la même cellule — même place, même taille — pour que l’un prenne la suite de l’autre sans que rien ne bouge ;
 *   - rien ne paraît ni ne disparaît d’un coup, un déplacement de l’origine ne se voit pas, aucune erreur dans la console, en « éco » comme en « normale ».
 *
 *   GG_URL=http://localhost:8642/index.html node tests/browser/test_avion_croisiere.js [mer] [cotes] [sol] [nuages]
 *
 * Il faut l’Europe entière (data/europe). GG_CAPTURES=dossier garde les images.
 */
const fs = require('fs'), path = require('path');
const URL = process.env.GG_URL || 'http://localhost:8642/index.html', CAPTURES = process.env.GG_CAPTURES || '', demande = process.argv.slice(2), veut = n => !demande.length || demande.includes(n);
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n + (e !== undefined ? ' (' + (typeof e === 'string' ? e : JSON.stringify(e)) + ')' : ''));
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + (typeof e === 'string' ? e : JSON.stringify(e)) : '')); }
}

/* ---- dans la page ---- */
function outils() {
  const T = window.CROISIERE = {}, RAD = Math.PI / 180; let r, cam, scene, m, donnees, base, L, H;
  T.ouvre = async (l, h) => {
    L = l; H = h; document.body.innerHTML = ''; const c = document.createElement('canvas'); document.body.appendChild(c); T.pertes = 0; c.addEventListener('webglcontextlost', () => { T.pertes++; });
    donnees = await GG.sim.charge.jeu('avion', {}); base = await GG.sim.europe.charge.base();
    r = new THREE.WebGLRenderer({ canvas: c, antialias: false, preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(l, h, false); cam = new THREE.PerspectiveCamera(56, l / h, 1, 330000);
  };
  /* les nuanceurs d’une autre version de l’appli (js/sim/monde.js et js/sim/europe-sol.js, leur texte) : pour comparer sur la même machine */
  T.version = textes => { textes.forEach(t => (0, eval)(t)); };
  T.taille = (l, h) => { L = l; H = h; r.setSize(l, h, false); cam.aspect = l / h; cam.updateProjectionMatrix(); };
  /* au large de la Côte d’Azur, ou là où l’on demande (longitude et latitude) ; seule : le monde des voitures et du quad, sans l’Europe autour */
  T.monde = async (qualite, decor, meteo, lieu, seule) => {
    if (m) m.detruire(); scene = new THREE.Scene(); const p = GG.sim.europe.versMonde.apply(null, lieu || [8.1, 42.95]), o = seule ? { x: 0, z: 0 } : { x: Math.round(p.x / 4096) * 4096, z: Math.round(p.z / 4096) * 4096 };
    m = await GG.sim.monde.creer(Object.assign({ donnees, renderer: r, scene, qualite, depart: { x: p.x - o.x, y: 3000, z: p.z - o.z }, heure: 14, sansDecor: !decor }, seule ? {} : { europe: { base, origine: o } }));
    m.meteo(Object.assign({ nuages: 0, base: 2000, visibilite: 45000, pluie: 0, houle: .2, vent: { de: 230, force: 4, rafales: 1 } }, meteo)); T.ici = [p.x - o.x, p.z - o.z];
  };
  /* la caméra à y mètres au-dessus de la mer, puis n images de vie, peintes dans un coin : elles coûtent dix fois moins */
  T.place = async (y, cap, tangage, dx) => {
    cam.position.set(T.ici[0] + (dx || 0), y, T.ici[1]); cam.near = m.precision(y, false).proche; cam.far = m.precision(1000, false).loin; cam.updateProjectionMatrix(); cam.quaternion.setFromEuler(new THREE.Euler(tangage * RAD, -cap * RAD, 0, 'YXZ')); cam.updateMatrixWorld();
  };
  T.pret = s => Promise.race([m.preparer(cam.position.x, cam.position.y, cam.position.z, cam), new Promise(ok => setTimeout(ok, 1000 * (s || 15)))]);
  T.vit = async (n, dt) => { for (let i = 0; i < n; i++) { m.maj(dt === undefined ? .05 : dt, cam, cam.position); r.setViewport(0, 0, 32, 16); r.render(scene, cam); if (i % 8 === 7) await new Promise(ok => setTimeout(ok, 0)); } };
  /* la carte graphique répond-elle encore ? Une couleur unie, relue : rien à dire, ou ce qui ne va pas. Sur une machine débordée, elle peut lâcher la page en route ; Safari la lui rend parfois aussitôt,
     mais vide : le sol de l’Europe, posé à la main sur la puce, n’y est plus. Le jeu repart alors de zéro (js/sim/ecran.js) ; ici, on le dit */
  T.sante = () => { const gl = r.getContext(), un = new Uint8Array(4), e = gl.getError(); if (gl.isContextLost()) return 'perdue'; if (T.pertes) return 'revenue vide (lâchée ' + T.pertes + ' fois)'; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.colorMask(true, true, true, true); gl.disable(gl.SCISSOR_TEST); gl.clearColor(.2, .4, .6, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.readPixels(L >> 1, H >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, un); r.resetState(); return [51, 102, 153].every((v, i) => Math.abs(un[i] - v) < 3) ? '' : 'sourde (' + un.join('.') + ', erreur ' + e + ')'; };
  /* quand une mesure échoue, ce que la carte graphique refuse : les programmes qui n’ont pas pris, et l’appel qui laisse une erreur (tous, un par un, le temps d’une image) */
  T.fautes = () => {
    const gl = r.getContext(), l = r.info.programs.filter(p => !gl.getProgramParameter(p.program, gl.LINK_STATUS)).map(p => p.name + ' : ' + (gl.getProgramInfoLog(p.program) || 'sans un mot').slice(0, 300)), o = { programmes: r.info.programs.length, rates: l, appels: [], total: 0 }, mis = [];
    for (let i = 0; i < 20 && gl.getError(); i++) o.avant = (o.avant || 0) + 1;
    for (const n in gl) { const f = gl[n]; if (typeof f !== 'function' || n === 'getError') continue; mis.push(n); gl[n] = function () { const q = f.apply(gl, arguments), e = gl.getError(); if (e) { o.total++; const p = gl.getParameter.call(gl, gl.CURRENT_PROGRAM), c = r.info.programs.find(x => x.program === p); if (o.appels.length < 8) o.appels.push(n + '(' + [].slice.call(arguments).map(x => typeof x === 'number' || typeof x === 'boolean' ? x : x === null ? 'null' : Object.prototype.toString.call(x).slice(8, -1)).join(', ') + ') : ' + e + ', ' + (c ? c.name + ' ' + (c.cacheKey || '').length : '?')); } return q; }; }
    try { r.setViewport(0, 0, L, H); r.render(scene, cam); } finally { mis.forEach(n => delete gl[n]); } r.resetState(); return o;
  };
  T.peint = () => { r.setViewport(0, 0, L, H); r.render(scene, cam); const gl = r.getContext(), px = new Uint8Array(L * H * 4); gl.readPixels(0, 0, L, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
  /* par une toile « de lecture » : la seule qui se relise partout, Mac virtuels de GitHub compris */
  T.png = genre => { const px = T.peint(), c = document.createElement('canvas'); c.width = L; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }), d = x.createImageData(L, H); for (let y = 0; y < H; y++) d.data.set(px.subarray((H - 1 - y) * L * 4, (H - y) * L * 4), y * L * 4); for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255; x.putImageData(d, 0, 0); return c.toDataURL(genre || 'image/png', .9).split(',')[1]; };
  /* ce que coûte une image entière, en ms : n images, chacune attendue jusqu’au bout ; sans : ceux du lointain cachés */
  T.duree = (n, sans) => { const me = scene.getObjectByName('nuages au loin'), vu = me && me.visible, gl = r.getContext(), un = new Uint8Array(4), image = () => { r.setViewport(0, 0, L, H); r.render(scene, cam); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, un); }; if (sans && me) me.visible = false; image(); const t = performance.now(); for (let i = 0; i < n; i++) image(); const d = (performance.now() - t) / n; if (me) me.visible = vu; return +d.toFixed(1); };

  /* ------------------------------ la mer */
  /* Le reflet du soleil remis à plat : N × N points de la mer tous les « pas » mètres, autour de son milieu (ou d’un autre point), sans le halo du soleil (moyenne sur 900 m), et tous les
     contrastes ramenés à un */
  const N = 256;
  T.plat = (pas, centre) => {
    const px = T.peint(), so = m.uniformes.uSoleil.value, h = cam.position.y, hz = Math.hypot(so.x, so.z), dh = h * hz / so.y, cx = centre ? centre[0] : cam.position.x + so.x / hz * dh, cz = centre ? centre[1] : cam.position.z + so.z / hz * dh, lum = new Float32Array(N * N), V = new THREE.Vector3(); let dehors = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      V.set(cx + (i - N / 2) * pas, 0, cz + (j - N / 2) * pas).project(cam); const x = (V.x * .5 + .5) * L - .5, y = (V.y * .5 + .5) * H - .5, a = Math.floor(x), b = Math.floor(y), f = x - a, g = y - b;
      if (a < 0 || b < 0 || a > L - 2 || b > H - 2 || V.z > 1) { dehors++; continue; }
      const q = (u, v) => { const o = (v * L + u) * 4; return px[o] * .3 + px[o + 1] * .59 + px[o + 2] * .11; }; lum[j * N + i] = (q(a, b) * (1 - f) + q(a + 1, b) * f) * (1 - g) + (q(a, b + 1) * (1 - f) + q(a + 1, b + 1) * f) * g;
    }
    const R = Math.round(900 / pas), flou = s => {
      const passe = (s, k, l) => { const t = new Float32Array(N * N); for (let b = 0; b < N; b++) { let v = 0, n = 0; for (let c = 0; c < Math.min(N, R); c++) { v += s[b * l + c * k]; n++; } for (let a = 0; a < N; a++) { if (a + R < N) { v += s[b * l + (a + R) * k]; n++; } if (a - R - 1 >= 0) { v -= s[b * l + (a - R - 1) * k]; n--; } t[b * l + a * k] = v / n; } } return t; };
      return passe(passe(s, 1, N), N, 1);
    }, mo = flou(lum), d = lum.map((v, k) => v - mo[k]), v2 = flou(d.map(v => v * v)); let contraste = 0;
    for (let k = 0; k < N * N; k++) { const e = Math.sqrt(Math.max(0, v2[k])); contraste += e / (N * N); d[k] /= e + .5; }
    return { d, dehors, contraste, centre: [cx, cz] };
  };
  /* ce que l’image A ressemble à l’image B décalée de (x, z) mètres : 1, la même */
  const pareil = (A, B, pas, x, z) => {
    const fx = x / pas, fz = z / pas, a = Math.floor(fx), b = Math.floor(fz), u = fx - a, v = fz - b; let s = 0, p = 0, q = 0;
    for (let j = Math.max(0, -b); j < Math.min(N, N - b - 1); j += 2) for (let i = Math.max(0, -a); i < Math.min(N, N - a - 1); i++) { const o = (j + b) * N + i + a, e = (B[o] * (1 - u) + B[o + 1] * u) * (1 - v) + (B[o + N] * (1 - u) + B[o + N + 1] * u) * v, c = A[j * N + i]; s += c * e; p += c * c; q += e * e; }
    return s / Math.sqrt(p * q + 1e-9);
  };
  /* Pour chaque carreau de vagues, ce que l’image ressemble à elle-même décalée juste d’un carreau, MOINS ce qu’elle ressemble à elle-même décalée d’autant dans les directions voisines :
     zéro quand rien ne se répète */
  T.motif = pas => {
    const { d, dehors, contraste } = T.plat(pas), ve = m.uniformes.uVent.value, exces = (cote, c1, s1) => {
      let s = 0, n = 0; [[1, 0], [0, 1], [1, 1], [1, -1], [2, 0], [0, 2]].forEach(k => {
        const x = k[0] * cote, z = k[1] * cote, wx = c1 * x + s1 * z, wz = -s1 * x + c1 * z, X = ve[0] * wx + ve[1] * wz, Z = ve[2] * wx + ve[3] * wz; if (Math.max(Math.abs(X), Math.abs(Z)) > N * pas * .45) return;
        let a = 0; const autour = [-14, -10, 10, 14]; autour.forEach(t => { const c = Math.cos(t * RAD), q = Math.sin(t * RAD); a += pareil(d, d, pas, X * c - Z * q, X * q + Z * c) / autour.length; }); s += pareil(d, d, pas, X, Z) - a; n++; });
      return n ? +(s / n).toFixed(3) : null;
    };
    return { c127: exces(127, .978, .208), e641: exces(641, .995, -.105), c223: exces(223, .788, .616), c397: exces(397, .857, -.515), e2903: exces(2903, .788, .616), contraste: +contraste.toFixed(1), dehors };
  };
  /* l’avion avance de quatre mètres par image, comme en croisière : l’écart moyen d’une image à la suivante, en niveaux. Une vague qui prendrait la phase d’une autre filerait sous l’avion */
  T.defile = async (y, tangage, n) => {
    let avant = null, s = 0; await T.place(y, 205, tangage); await T.pret(); await T.vit(4, .2);
    for (let k = 0; k <= n; k++) { await T.place(y, 205, tangage, 4 * k); await T.vit(1, 1 / 60); const px = T.peint(), q = new Float32Array(L * H); for (let i = 0; i < L * H; i++) { q[i] = px[4 * i] * .3 + px[4 * i + 1] * .59 + px[4 * i + 2] * .11; if (avant) s += Math.abs(q[i] - avant[i]); } avant = q; }
    return +(s / n / L / H).toFixed(2);
  };
  /* la caméra avance de dx mètres : les vagues restent-elles sur la mer (1), ou suivent-elles la caméra ? */
  T.ancre = (pas, dx) => {
    const a = T.plat(pas), x = cam.position.x; cam.position.x += dx; cam.updateMatrixWorld(); m.maj(0, cam, cam.position); const b = T.plat(pas, a.centre), r = { surPlace: +pareil(a.d, b.d, pas, 0, 0).toFixed(3), suit: +pareil(a.d, b.d, pas, dx, 0).toFixed(3) };
    cam.position.x = x; cam.updateMatrixWorld(); m.maj(0, cam, cam.position); return r;
  };
  /* La même image, redessinée n fois, chaque fois après une autre (la caméra tournée d’un quart, d’un demi-tour…) : combien de points changent, et à quelle distance ils sont. Un point dont la couleur
     dépend de ce que la carte graphique dessinait juste avant clignote. Un seul niveau sur 255 ne se voit pas : un arrondi, on ne le compte pas */
  T.constante = n => {
    const q = cam.quaternion.clone(), Y = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), a = new Uint32Array(T.peint().buffer), o = { points: 0, pire: 0, pres: 1e9, loin: 0, teinte: 0 };
    for (let k = 0; k < n; k++) {
      for (let i = 0; i <= k % 3; i++) { cam.rotateOnWorldAxis(Y, Math.PI / 2); cam.updateMatrixWorld(); r.render(scene, cam); } cam.quaternion.copy(q); cam.updateMatrixWorld();
      const b = new Uint32Array(T.peint().buffer); let c = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) {
        let e = 0; for (let s = 0; s < 24; s += 8) e = Math.max(e, Math.abs((a[i] >> s & 255) - (b[i] >> s & 255))); o.teinte = Math.max(o.teinte, e); if (e < 2) continue;
        c++; V.set((i % L + .5) / L * 2 - 1, (Math.floor(i / L) + .5) / H * 2 - 1, .5).unproject(cam).sub(cam.position).normalize(); const d = V.y < 0 ? -cam.position.y / V.y : 1e9; o.pres = Math.min(o.pres, d); o.loin = Math.max(o.loin, d);
      }
      o.points += c; o.pire = Math.max(o.pire, c);
    }
    o.pres = Math.round(o.pres); o.loin = Math.round(o.loin); return o;
  };
  /* Les moutons, de part et d’autre de D mètres : la même image avec et sans eux. ton : ce qu’ils ajoutent de clarté ; grain : l’écart entre deux points voisins, qui tombe si les moutons se font plus
     rares d’un coup. n places, pour ne pas dépendre d’un paquet de vagues */
  T.moutons = async (D, l, y, tangage, n) => {
    const V = new THREE.Vector3(), s = [[0, 0, 0], [0, 0, 0]], u = m.uniformes.uMer.value, w = u.w;
    for (let k = 0; k < n; k++) {
      await T.place(y, 60, tangage, 2311 * k); await T.vit(1, 41); u.w = w; const a = T.peint(); u.w = 0; const z = T.peint(); u.w = w;
      for (let j = 0; j < H; j++) for (let i = 0; i < L - 2; i++) {
        V.set((i + .5) / L * 2 - 1, (j + .5) / H * 2 - 1, .5).unproject(cam).sub(cam.position).normalize(); if (V.y > -.03) continue; const d = -cam.position.y / V.y; if (Math.abs(d - D) > l) continue;
        const o = (j * L + i) * 4, e = a[o + 1] - z[o + 1], q = s[d < D ? 0 : 1]; q[0]++; q[1] += e; q[2] += Math.abs(a[o + 9] - z[o + 9] - e);
      }
    }
    return { points: [s[0][0], s[1][0]], ton: +(s[1][1] / s[1][0] / (s[0][1] / s[0][0])).toFixed(3), grain: +(s[1][2] / s[1][0] / (s[0][2] / s[0][0])).toFixed(3), force: +w.toFixed(4) };
  };
  /* un cercle se verrait-il à D mètres de la caméra, en plein reflet du soleil ? Dans chaque colonne de l’image, les deux points voisins de part et d’autre, ceux d’avant et ceux d’après (à 4 % près).
     Sur n images, chacune ailleurs et à un autre moment : l’écart des deux points comparé à ceux d’à côté (1 : le même), la marche, le même avec son signe (0 : le même ton des deux côtés), et le
     grain, l’écart d’avant comparé à celui d’après (1 : la même mer) */
  T.cercle = async (D, n) => {
    const V = new THREE.Vector3(), ou = [], s = [0, 0, 0], m = [0, 0, 0], y0 = .37 * D; await T.place(y0, 205, -22);
    for (let x = 0; x < L; x++) {
      const l = [[], [], []]; let a = 0; for (let y = 0; y < H; y++) {
        V.set((x + .5) / L * 2 - 1, (y + .5) / H * 2 - 1, .5).unproject(cam).sub(cam.position).normalize(); const e = V.y < -.02 ? -y0 / V.y : 1e9;
        if (a > .96 * D && e < 1.04 * D) l[(a - D) * (e - D) <= 0 ? 0 : a < D ? 1 : 2].push(y * L + x); a = e;
      }
      if (l.every(q => q.length)) ou.push(l);
    }
    for (let k = 0; k < n; k++) {
      await T.place(y0, 205, -22, 1733 * k); await T.vit(1, 37); const px = T.peint(), q = o => px[4 * o] * .3 + px[4 * o + 1] * .59 + px[4 * o + 2] * .11;
      ou.forEach(c => c.forEach((l, i) => l.forEach(o => { const d = q(o) - q(o - L); s[i] += Math.abs(d) / l.length; m[i] += d / l.length; })));
    }
    const cote = (s[1] + s[2]) / 2; return { points: ou.length * n, rapport: +(s[0] / cote).toFixed(3), marche: +((m[0] - (m[1] + m[2]) / 2) / cote).toFixed(3), grain: +(s[1] / s[2]).toFixed(3) };
  };
  /* et sur la terre ? L’avion monte de cent cinquante mètres : le cercle de D mètres passe sur d’autres maisons. Carreau par carreau (60 m au sol), ce que l’image y a gagné de clarté : ceux que le cercle a
     franchis comparés à leurs voisins, en part de leur clarté (0 : le même sol). Carreaux clairs seulement : la photo d’été blanchit les toits, le calcaire et les pistes */
  T.cercleSol = async (D, y, cap, tangage) => {
    const V = new THREE.Vector3(), vues = []; for (const h of [y, y + 150]) {
      await T.place(h, cap, tangage); await T.pret(); await T.vit(2, .2); const px = T.peint(), l = {}; vues.push(l);
      for (let j = 0; j < H; j++) for (let i = 0; i < L; i++) {
        V.set((i + .5) / L * 2 - 1, (j + .5) / H * 2 - 1, .5).unproject(cam).sub(cam.position).normalize(); const d = (10 - h) / V.y; if (V.y > -.1 || Math.abs(d - D) > 500) continue;
        const c = Math.floor((cam.position.x + V.x * d) / 60) + ' ' + Math.floor((cam.position.z + V.z * d) / 60), q = l[c] = l[c] || [0, 0, 0], o = (j * L + i) * 4; q[0]++; q[1] += px[o] * .3 + px[o + 1] * .59 + px[o + 2] * .11; q[2] += d;
      }
    }
    const s = [[0, 0], [0, 0]]; Object.keys(vues[0]).forEach(c => {
      const a = vues[0][c], b = vues[1][c]; if (!b || a[0] < 25 || b[0] < 25 || a[1] / a[0] < 100) return; const da = a[2] / a[0] - D, db = b[2] / b[0] - D, k = da < -30 && db > 30 ? 0 : da * db > 0 && Math.min(Math.abs(da), Math.abs(db)) > 30 ? 1 : -1;
      if (k >= 0) { s[k][0]++; s[k][1] += b[1] / b[0] / (a[1] / a[0]) - 1; }
    });
    return { franchis: s[0][0], voisins: s[1][0], saut: +(s[0][1] / s[0][0] - s[1][1] / s[1][0]).toFixed(4) };
  };

  /* ------------------------------ les nuages */
  /* ce que la carte graphique a calculé pour chaque panneau du lointain. Le programme du moteur est refait avec ses propres textes et ses propres réglages, et l’on écoute ses sorties */
  let P = null;
  const ecoute = (me, change) => {
    const deja = r.getContext().getError(); if (deja) throw new Error('WebGL ' + deja + ', dès avant l’écoute');
    const gl = r.getContext(), vieux = r.properties.get(me.material).currentProgram.program, sorties = ['vP', 'vM', 'vB'], l = me.geometry.attributes.iL.array, n = l.length / 4;
    if (!P || P.de !== vieux) {
      const p = gl.createProgram(); gl.getAttachedShaders(vieux).forEach(s => { const o = gl.createShader(gl.getShaderParameter(s, gl.SHADER_TYPE)); gl.shaderSource(o, gl.getShaderSource(s)); gl.compileShader(o); gl.attachShader(p, o); });
      gl.transformFeedbackVaryings(p, sorties, gl.INTERLEAVED_ATTRIBS); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); P = { de: vieux, p };
    }
    const poses = { [gl.FLOAT]: 'uniform1f', [gl.FLOAT_VEC2]: 'uniform2fv', [gl.FLOAT_VEC3]: 'uniform3fv', [gl.FLOAT_VEC4]: 'uniform4fv', [gl.INT]: 'uniform1i', [gl.BOOL]: 'uniform1i', [gl.INT_VEC2]: 'uniform2iv' }, mats = { [gl.FLOAT_MAT2]: 'uniformMatrix2fv', [gl.FLOAT_MAT3]: 'uniformMatrix3fv', [gl.FLOAT_MAT4]: 'uniformMatrix4fv' };
    gl.useProgram(P.p); let unite = 0;
    for (let i = 0; i < gl.getProgramParameter(vieux, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(vieux, i);
      for (let k = 0; k < u.size; k++) {
        const nom = u.size > 1 ? u.name.replace(/\[0\]$/, '[' + k + ']') : u.name, a = gl.getUniformLocation(P.p, nom); if (!a) continue; const v = change && change[nom] || gl.getUniform(vieux, gl.getUniformLocation(vieux, nom));
        if (poses[u.type]) gl[poses[u.type]](a, v); else if (mats[u.type]) gl[mats[u.type]](a, false, v);
        else { gl.uniform1i(a, unite); if (nom === 'mGrain') { gl.activeTexture(gl.TEXTURE0 + unite); gl.bindTexture(gl.TEXTURE_2D, r.properties.get(m.uniformes.mGrain.value).__webglTexture); } unite++; }
      }
    }
    const va = gl.createVertexArray(), entree = gl.createBuffer(), sortie = gl.createBuffer(), tf = gl.createTransformFeedback(), iL = gl.getAttribLocation(P.p, 'iL'), po = gl.getAttribLocation(P.p, 'position'), pas = 11;
    gl.bindVertexArray(va); gl.bindBuffer(gl.ARRAY_BUFFER, entree); gl.bufferData(gl.ARRAY_BUFFER, l, gl.STATIC_DRAW); gl.enableVertexAttribArray(iL); gl.vertexAttribPointer(iL, 4, gl.BYTE, false, 0, 0); if (po >= 0) gl.vertexAttrib3f(po, 0, 0, 0);      // le milieu de chaque panneau
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, tf); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, sortie); gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, n * pas * 4, gl.STREAM_READ); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, sortie);
    gl.enable(gl.RASTERIZER_DISCARD); gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS, 0, n); gl.endTransformFeedback(); gl.disable(gl.RASTERIZER_DISCARD);
    const s = new Float32Array(n * pas); gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, s); const faute = gl.getError();
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null); gl.bindVertexArray(null); gl.deleteVertexArray(va); gl.deleteBuffer(entree); gl.deleteBuffer(sortie); gl.deleteTransformFeedback(tf); r.resetState();
    if (faute) throw new Error('WebGL ' + faute);
    /* les panneaux qui se voient : la cellule, le panneau (0 : le corps du nuage), sa place, la taille, la part d’opacité, la distance */
    const c = me.material.uniforms.uCase.value, o = [], E = m.uniformes.mCourbe.value;
    for (let i = 0; i < n; i++) { const q = i * pas; if (s[q + 4] < .004) continue; const x = s[q], z = s[q + 2], D = Math.hypot(x - cam.position.x, z - cam.position.z), cb = Math.max(D - E.x, 0); o.push({ cle: (c[0] + l[4 * i]) + '/' + (c[1] + l[4 * i + 1]) + '/' + l[4 * i + 2], k: l[4 * i + 2], x, z, y: s[q + 8] + cb * cb * E.y, o: s[q + 4], R: s[q + 7], H: s[q + 9], D }); }
    return o;
  }, objet = nom => scene.getObjectByName(nom);
  const dedans = (x, y, z, b) => { const V = new THREE.Vector3(x, y, z).project(cam); return V.z < 1 && Math.abs(V.x) < b && Math.abs(V.y) < b; };
  /* les nuages bâtis de près, tels qu’ils sont dessinés : leur milieu se déduit de n’importe laquelle de leurs bouffées */
  const pres = () => { const g = objet('nuages').geometry, C = g.attributes.iC.array, D = g.attributes.iR.array, N = g.attributes.iN.array, l = new Map(); for (let i = 0; i < g.instanceCount * 4; i += 4) { const x = C[i] - D[i] * N[i], z = C[i + 2] - D[i + 2] * N[i], cle = Math.round(N[i] * 50) + '/' + Math.round(N[i + 2] * 50); if (!l.has(cle)) l.set(cle, { x, z, y: N[i + 1], R: N[i], H: N[i + 2], D: Math.hypot(x - cam.position.x, z - cam.position.z) }); } return Array.from(l.values()); };
  /* le lointain commence là où ceux de près s’effacent ; on le fait commencer plus tôt (parts : de la portée), là où ils sont encore entiers, et l’on compare ceux des deux familles */
  T.pareils = parts => {
    const me = objet('nuages au loin'), v = me.material.uniforms.uVue.value, o = { portee: Math.round(v.z), pres: 0, loin: 0, seuls: 0, orphelins: 0, ecart: 0, taille: 0 };
    parts.forEach(part => { const porte = part * v.z, tous = ecoute(me, { uVue: [v.x, v.y, porte, 1] }).filter(q => q.k === 0 && q.D < porte && q.o > .02), ici = pres().filter(q => q.D > .88 * porte && q.D < .99 * porte); o.pres += ici.length;
    ici.forEach(q => { let b = null, d = 1e9; tous.forEach(p => { const e = Math.hypot(p.x - q.x, p.z - q.z); if (e < d) { d = e; b = p; } }); if (d > 400) { o.seuls++; return; } o.ecart = Math.max(o.ecart, d, Math.abs(b.y - q.y)); o.taille = Math.max(o.taille, Math.abs(b.R / q.R - 1), Math.abs(b.H / q.H - 1)); });
    tous.forEach(p => { if (p.D < .89 * porte || p.D > .98 * porte || !dedans(p.x, p.y, p.z, .9)) return; o.loin++; if (!ici.some(q => Math.hypot(p.x - q.x, p.z - q.z) < 400)) o.orphelins++; }); });
    o.ecart = +o.ecart.toFixed(2); o.taille = +o.taille.toFixed(4); return o;
  };
  /* Ce qui précède écoute les sommets, et ne dit pas si la carte graphique peint ensuite le panneau : elle peut l’écarter, parce qu’il montre son dos par exemple. Chaque nuage du lointain peint
     seul, sur fond noir, change-t-il l’image à son milieu ? On s’en tient au corps des plus gros, assez loin les uns des autres pour ne pas se confondre */
  T.peintsAuLoin = () => {
    const me = objet('nuages au loin'), tous = ecoute(me).filter(q => q.k === 0 && q.o > .6 && dedans(q.x, q.y + .24 * q.H, q.z, .97)), V = new THREE.Vector3(), o = { nuages: 0, peints: 0 };
    const voir = q => { while (q) { q.visible = true; q = q.parent; } }, tout = []; scene.traverse(q => { tout.push([q, q.visible]); q.visible = false; }); voir(me);
    const fond = scene.background; scene.background = null; r.setClearColor(0, 1); const px = T.peint(); tout.forEach(([q, v]) => { q.visible = v; }); scene.background = fond;
    tous.forEach(q => { V.set(q.x, q.y + .24 * q.H, q.z); const e = V.distanceTo(cam.position); V.project(cam); const t = q.R / e / Math.tan(cam.fov * RAD / 2) * H / 2; if (t < 4) return; const i = Math.floor((V.x * .5 + .5) * L), j = Math.floor((V.y * .5 + .5) * H);
      let v = 0; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const k = ((j + b) * L + i + a) * 4; v = Math.max(v, px[k] + px[k + 1] + px[k + 2]); } o.nuages++; if (v > 30) o.peints++; });
    return o;
  };
  T.etat = () => { const me = objet('nuages au loin'); return me ? { vu: me.visible, panneaux: me.geometry.instanceCount, rang: me.renderOrder } : null; };
  T.jusquou = () => { const l = ecoute(objet('nuages au loin')).filter(q => q.k === 0 && dedans(q.x, q.y, q.z, 1)), o = { tous: l.length, anneaux: [40, 50, 60, 70, 80, 90, 100].map(b => l.filter(q => q.D < b * 1000 && q.D > (b - 10) * 1000).length), max: 0 }; l.forEach(q => { o.max = Math.max(o.max, q.D); }); o.max = Math.round(o.max / 1000); return o; };
  /* Dès que l’avion tourne, les nuages bâtis de près s’arrêtent un ou deux kilomètres plus tôt : bien au-delà, rien ne doit changer. Combien changent quand cette limite recule de d mètres ? */
  T.recule = d => {
    const me = objet('nuages au loin'), v = me.material.uniforms.uVue.value, l = c => new Map(ecoute(me, c).filter(q => q.D > v.z + 3000).map(q => [q.cle, q.o])), a = l(), b = l({ uVue: [v.x, v.y, v.z - d, v.w] }), o = { panneaux: a.size, changent: 0 };
    a.forEach((p, cle) => { if (Math.abs(p - (b.get(cle) || 0)) > .3) o.changent++; }); b.forEach((p, cle) => { if (!a.has(cle) && p > .3) o.changent++; }); return o;
  };
  /* ceux du lointain ont-ils la clarté de ceux de près ? On les fait commencer plus tôt, là où les autres sont encore entiers, et l’on compare ce que chacun ajoute à l’image aux mêmes endroits */
  T.teinte = () => {
    const pres = objet('nuages'), loin = objet('nuages au loin'), u = loin.material.uniforms.uVue.value, z = u.z, w = u.w, base = loin.material.uniforms.uBase.value.x, V = new THREE.Vector3(), lum = (p, l) => { pres.visible = p; loin.visible = l; const px = T.peint(), q = new Float32Array(L * H); for (let i = 0; i < L * H; i++) q[i] = px[4 * i] * .3 + px[4 * i + 1] * .59 + px[4 * i + 2] * .11; return q; };
    const rien = lum(false, false), P = lum(true, false); u.z = .7 * z; u.w = 1; const F = lum(false, true); u.z = z; u.w = w; pres.visible = loin.visible = true; let n = 0, a = 0, b = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < L; x++) {
      const i = y * L + x; if (Math.abs(P[i] - rien[i]) < 6 || Math.abs(F[i] - rien[i]) < 6) continue; V.set((x + .5) / L * 2 - 1, (y + .5) / H * 2 - 1, .5).unproject(cam).sub(cam.position).normalize(); if (V.y > -.01) continue;
      const D = (cam.position.y - base) / -V.y * Math.hypot(V.x, V.z); if (D < .72 * z || D > .85 * z) continue; n++; a += P[i]; b += F[i];
    }
    return { points: n, pres: +(a / n).toFixed(1), loin: +(b / n).toFixed(1), rapport: +(b / a).toFixed(3) };
  };
  T.garde = () => { T.avant = new Map(ecoute(objet('nuages au loin')).map(q => [q.cle, q])); const O = m.origine; T.avant.forEach(q => { q.x += O.x; q.z += O.z; }); return T.avant.size; };
  /* depuis la dernière fois : le plus grand saut d’opacité d’un panneau, et le plus grand déplacement au-dessus du sol */
  T.depuis = () => { const l = new Map(ecoute(objet('nuages au loin')).map(q => [q.cle, q])), O = m.origine, o = { saut: 0, bouge: 0, communs: 0 }; l.forEach((q, cle) => { const p = T.avant.get(cle); o.saut = Math.max(o.saut, Math.abs(q.o - (p ? p.o : 0))); if (p) { o.communs++; o.bouge = Math.max(o.bouge, Math.hypot(q.x + O.x - p.x, q.z + O.z - p.z)); } }); T.avant.forEach((p, cle) => { if (!l.has(cle)) o.saut = Math.max(o.saut, p.o); }); o.saut = +o.saut.toFixed(3); o.bouge = +o.bouge.toFixed(2); return o; };
  T.regle = heure => { m.heure(heure); };
  T.glisse = (dx, dz) => { m.deplacer(dx, dz); T.ici[0] -= dx; T.ici[1] -= dz; };
  /* la part de l’image que les nuages du lointain changent, par bande : au-dessus de l’horizon, juste dessous, puis là où sont ceux de près */
  T.change = () => {
    const me = objet('nuages au loin'), a = T.peint(); me.visible = false; const b = T.peint(); me.visible = true; const V = new THREE.Vector3(), n = [0, 0, 0], s = [0, 0, 0], u = me.material.uniforms, bas = -Math.atan2(cam.position.y - u.uBase.value.x, .75 * u.uVue.value.z) / RAD;
    for (let y = 0; y < H; y++) for (let x = 0; x < L; x++) { V.set((x + .5) / L * 2 - 1, (y + .5) / H * 2 - 1, .5).unproject(cam).sub(cam.position).normalize(); const t = Math.asin(V.y) / RAD, i = t > -1.5 ? 0 : t > bas ? 1 : 2, o = (y * L + x) * 4; n[i]++; if (Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2]) > 12) s[i]++; }
    return s.map((v, i) => +(100 * v / Math.max(1, n[i])).toFixed(1));
  };
}
/* des côtes vues de haut, et l’herbe d’un aérodrome à hauteur de voiture : nom, longitude et latitude, hauteur, cap, tangage, et sans l’Europe autour (le monde des voitures et du quad) */
const COTES = [['des Alpes à l’Italie, à 9 000 m', [7.4, 43.45], 9000, 60, -14], ['les îles d’Hyères, à 3 000 m', [6.6, 43.15], 3000, 265, -9], ['la Côte d’Azur des voitures et du quad, à 1 500 m', [7.15, 43.6], 1500, 235, -7, true],
  ['la plage de Nice, à 40 m', [7.262, 43.6915], 40, 330, -10, true], ['Porquerolles, à 60 m', [6.2, 43.006], 60, 180, -10], ['l’aéroport de Nice, au ras de l’herbe', [7.2105, 43.6605], 6, 45, -14, true]];
/* tests/safari/avion_croisiere.js fait les mêmes mesures dans le vrai Safari */
if (require.main !== module) { module.exports = { outils, COTES }; return; }

(async () => {
  const { chromium } = require('playwright'), browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 956, height: 440 }, serviceWorkers: 'block' })).newPage(), fautes = []; page.setDefaultTimeout(120000);
  page.on('pageerror', e => fautes.push('page : ' + e.message)); page.on('console', x => { if ((x.type() === 'error' || x.type() === 'warning') && !/GPU stall|performance warning|Automatic fallback|GroupMarkerNotSet|Service Worker|build\/three|Failed to load resource/.test(x.text())) fautes.push(x.text().slice(0, 400)); });
  await page.route(/open-meteo\.com/, q => q.abort());
  const C = (nom, ...a) => page.evaluate(([n, a]) => CROISIERE[n](...a), [nom, a]), garde = async nom => { if (CAPTURES) { fs.mkdirSync(CAPTURES, { recursive: true }); fs.writeFileSync(path.join(CAPTURES, nom + '.png'), Buffer.from(await C('png'), 'base64')); } };
  try {
    await page.goto(URL, { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => !!(window.GG && GG.sim && GG.sim.charge)); await page.evaluate('(' + outils + ')()'); await C('ouvre', 956, 440);

    if (veut('mer')) {
      console.log('— La mer, vue de haut'); await C('monde', 'normale', false, {});
      for (const [y, pas] of [[3000, 12], [6000, 20], [10000, 30]]) {
        await C('place', y, 205, -34); if (y === 3000) await C('pret'); await C('vit', 4, .2); const q = await C('motif', pas); await garde('mer-' + y);
        check('à ' + y + ' m, aucun carreau de vagues ne se répète', q.dehors < 3000 && (y === 3000 ? q.c127 < .035 : q.e641 < .15) && q.c223 < .06 && q.c397 < .15 && (y < 10000 || q.e2903 < .2), q); check('… et la mer y a encore du grain', q.contraste > 4, q.contraste);
        const a = await C('ancre', pas, y / 10); check('… qui reste à sa place quand l’avion avance', a.surPlace > .5 && a.surPlace > a.suit + .3, a);
      }
      for (const y of [6000, 10000]) { const e = await C('defile', y, -34, 4); check('à ' + y + ' m, la mer passe sans se brouiller d’une image à la suivante', e > .05 && e < 1, e); }
      for (const D of [700, 1900, 4000]) { const q = await C('cercle', D, 12); check('aucun cercle à ' + D + ' m, où une vague change d’échelle', q.points > 9000 && q.rapport < 1.15 && Math.abs(q.marche) < .13 && Math.abs(q.grain - 1) < .1, q); }
      /* à la taille du téléphone : plus petit, l’écran efface une partie des moutons */
      await C('monde', 'normale', false, { vent: { de: 230, force: 16, rafales: 1 }, houle: .4 }); await C('taille', 1912, 880); await C('place', 1100, 60, -24); await C('pret'); await C('vit', 3, .2); const w = await C('moutons', 1900, 200, 1100, -24, 2);
      await garde('moutons'); await C('taille', 956, 440); check('par vent fort, autant de moutons de part et d’autre de 1 900 m, où le second train de vagues s’efface', w.points.every(n => n > 200000) && w.grain > .6 && w.grain < 1 && w.ton > .95, w);
    }

    if (veut('cotes')) {
      console.log('— La mer au ras des côtes : la même image, redessinée, est la même');
      for (const [nom, lieu, y, cap, tangage, seule] of COTES) {
        await C('monde', 'normale', false, {}, lieu, seule); await C('place', y, cap, tangage); await C('pret'); await C('vit', 4, .2); const q = await C('constante', 9); await garde('cotes-' + y); check(nom + ', aucun point ne clignote', q.points === 0, q);
      }
    }

    if (veut('sol')) {
      console.log('— Le sol, vu de haut'); await C('monde', 'normale', false, {}, [7.205, 43.665], true); const q = await C('cercleSol', 2600, 2000, 20, -52); await garde('sol-2000');
      check('à 2 000 m au-dessus de Nice, aucun cercle ne suit l’avion à 2 600 m', q.franchis > 40 && q.voisins > 100 && Math.abs(q.saut) < .015, q);
    }

    if (veut('nuages')) for (const qualite of ['normale', 'eco']) {
      console.log('— Les nuages jusqu’à l’horizon (' + qualite + ')'); const loin = qualite === 'eco' ? 60 : 100; await C('monde', qualite, true, { nuages: .5, visibilite: 60000 });
      await C('place', 700, 205, 2); await C('pret'); await C('vit', 6); let e = await C('etat'); check('à 700 m, on ne dessine que ceux d’alentour', !!e && !e.vu, e);
      await C('place', 10500, 205, -9); await C('pret'); await C('vit', 50, .1); e = await C('etat'); check('à 10 500 m, ceux du lointain sont là, dessinés avant ceux de près', !!e && e.vu && e.panneaux < 40000 && e.rang === 39.5, e); if (!e) continue;
      const q = await C('pareils', [.6, .72, .84]); check('chacun est celui que l’on bâtit de près dans la même cellule : même place, même taille', q.pres > (qualite === 'eco' ? 14 : 30) && q.loin > (qualite === 'eco' ? 3 : 15) && !q.seuls && !q.orphelins && q.ecart < 2 && q.taille < .002, q);
      const j = await C('jusquou'); check('il y en a à toutes les distances, jusqu’à ' + loin + ' km', j.max > loin - 6 && j.max <= loin + 1 && j.anneaux.slice(1, loin / 10 - 3).every(n => n > 6) && j.tous < 1950, j);
      const pe = await C('peintsAuLoin'); check('… et chacun est peint pour de bon', pe.nuages > 40 && pe.peints > .97 * pe.nuages, pe);
      const t = await C('teinte'); check('… de la même clarté que ceux de près', t.points > 1500 && t.rapport > .75 && t.rapport < .97, t);
      const v = await C('recule', 1800); check('l’avion tourne, ceux de près s’arrêtent plus tôt : au loin, aucun ne s’allume ni ne s’éteint', v.panneaux > 1000 && !v.changent, v);
      const c = await C('change'); await garde('nuages-' + qualite); check('ils emplissent l’image sous l’horizon, sans toucher au ciel ni aux nuages proches', c[1] > 5 && c[0] < .5 && c[2] < 2, c);
      let d = null; for (let k = 1; k <= 40; k++) { await C('garde'); await C('place', 10500, 205, -9, 12 * k); await C('vit', 1, 1 / 60); const f = await C('depuis'); if (!d || f.saut > d.saut) d = f; }
      check('d’une image à l’autre, quarante fois de suite, aucun ne paraît ni ne disparaît d’un coup', d.communs > 300 && d.saut < .08 && d.bouge < 3, d);
      await C('garde'); await C('glisse', 16384, -8192); await C('place', 10500, 205, -9, 480); await C('vit', 1, 0); d = await C('depuis'); check('l’origine du monde se déplace : tous restent où ils sont', d.communs > 300 && d.saut < .02 && d.bouge < 1, d);
      await C('regle', 18); await C('place', 10500, 270, -9); await C('pret'); await C('vit', 30, .1); const s = await C('teinte'); await garde('soir-' + qualite); check('le soir, face au soleil, encore de la clarté de ceux de près', s.points > 1000 && s.rapport > .75 && s.rapport < .97, s);
    }
  } catch (e) { failures++; console.log('  FAIL arrêt : ' + (e.stack || e.message).slice(0, 1500)); }
  check('aucune erreur dans la console', !fautes.length, fautes.slice(0, 4));
  await browser.close(); console.log(failures ? failures + ' échec(s)' : 'Vue de croisière : tout est bon.'); process.exit(failures ? 1 : 0);
})();
