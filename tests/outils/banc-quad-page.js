/* « J » : ce que banc-quad.js met dans la page de Crampons pour jouer, photographier et mesurer. Voir là-bas. */
window.J = (function () {
  'use strict';
  const J = {}, dors = ms => new Promise(ok => setTimeout(ok, ms));
  J.temps = 0;
  J.lancer = async function (o) {
    const Q = GG.byId.quad; o = Object.assign({ carte: 'barnabe', machine: 'sanglier', heure: 14, ciel: 'beau', qualite: 'haute', aide: 'assiste', hd: true, vue: 'poursuite', passager: false, echelle: 1, boite: 'auto' }, o);
    if (GG.sim.test && GG.sim.test.jeu && GG.sim.test.jeu()) { GG.sim.test.finir(null); await dors(300); }
    window.PEINDRE = true;
    await GG.sim.charge.scripts(['inclinaison', 'ecran', 'commandes']); GG.sim.reglages = {}; GG.sim.ecran.preparer({ titre: 'x', sousTitre: '', astuces: ['x'], surAnnuler: () => { } });
    const donnees = await GG.sim.charge.jeu('quad', {}), paquets = await GG.sim.quadCharge.jeu({ carte: o.carte, vehicules: [o.machine], suite: false, hd: !!o.hd });
    const reglages = { commande: 'doigt', inclinaison: false, sensibilite: 1, aide: o.aide, boite: o.boite, posture: 'auto', qualite: o.qualite, vue: 'auto', gaucher: false, son: 0, musique: 0, vibre: false, vus: { pedales: 1, reculer: 1, 'prise-en-main': 1, roues: 1 } };
    await GG.sim.quadJeu.lancer({ mission: null, fiche: null, libre: { carte: o.carte, vehicule: o.machine, depart: Q.CARTES && Q.CARTES[o.carte] && Q.CARTES[o.carte].depart, heure: +o.heure, ciel: o.ciel, meteo: (function () { const c = Q.CIELS[o.ciel]; if (!c) throw new Error('ciel inconnu ' + o.ciel); return Object.assign({ nom: c.nom }, c.m); })(), couleur: Q.MACHINES[o.machine].couleur, passager: o.passager }, tour: null, ensemble: null, reglages, donnees, paquets, accord: null, fantome: '', franchis: '000000000', connue: true, qualite: o.qualite, echelleFixe: o.echelle,
      noter: () => ({ etoiles: [], gagnees: 0, record: false, suivante: null }), regler: () => { }, surFin: () => { } });
    const T = GG.sim.test; for (let i = 0; i < 1800 && !(T.jeu() && T.etat().phase === 'route'); i++) await dors(100);
    J.o = o; J.P = T.jeu(); T.geler(true); J.vue = o.vue; T.camera(o.vue);
    T.commander(function () { return J.joueur; }); J.neuf(o); window.DEPART = performance.now() / 1000; J.temps = 0; J.trace = [];
    return T.etat();
  };
  J.neuf = function (o) { const F = J.P.F, q = F.motrices === '4'; J.joueur = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: (o && o.mode) || (q ? '4rm' : '2rm'), blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: false }; J.voie = null; J.vise = null; J.plan = null; };
  /* la machine ailleurs, x et z depuis le coin nord-ouest */
  J.poser = async function (x, z, cap, o) {
    const P = J.P, T = GG.sim.test; J.neuf(o); if (o.vue) J.vue = o.vue; T.camera(J.vue); window.PEINDRE = o.peindre !== false;
    await T.aller(P.S.x0 + x, P.S.z0 + z, cap); T.camera(J.vue); for (let i = 0; i < 60; i++) P.S.fenetre.suivre(P.moi.v.x, P.moi.v.z, 60, 0, 0); J.trace = [];
    return J.dit();
  };
  J.dit = function () { const P = J.P, v = P.moi.v, c = P.K.cam, S = P.S; return { t: +J.temps.toFixed(2), x: +(v.x - S.x0).toFixed(1), z: +(v.z - S.z0).toFixed(1), y: +v.y.toFixed(1), cap: +v.cap.toFixed(0), v: +(v.vitesse * 3.6).toFixed(1), tang: +v.tangage.toFixed(1), roul: +v.roulis.toFixed(1), auSol: v.auSol, ret: +(v.retourne || 0).toFixed(1), vue: P.K.vue, dit: P.H.dit(), conseil: v.conseil, cam: +(c.position.y - S.hauteur(c.position.x, c.position.z)).toFixed(2), dist: +Math.hypot(c.position.x - v.x, c.position.y - v.y, c.position.z - v.z).toFixed(2) }; };
  /* o.gaz, o.dir, o.freins : nombre, ou [[t, valeur], …] depuis le début de l'appel ; o.conduite : 'piste' ou 'piste-inverse' ; o.lim : allure à tenir (km/h) ; o.ms : budget du sol fin */
  function val(p, t, d) { if (p === undefined) return d; if (typeof p === 'number') return p; let r = d; for (const [a, b] of p) if (t >= a - 1e-9) r = b; return r; }
  J.rouler = async function (s, o) {
    const P = J.P, v = P.moi.v, S = P.S, f = o.f || 60, n = Math.round(s * f), j = J.joueur, U = P.D.uniformes, c = P.K.cam, tout = !!o.tout, t0 = o.t0 !== undefined ? o.t0 : J.temps;
    if (o.vue && o.vue !== J.vue) { J.vue = o.vue; P.K.choisir(o.vue); }
    window.PEINDRE = tout;
    for (let i = 0; i < n; i++) {
      if (P.fige) { J.fondus = (J.fondus || 0) + 1; await P.fige; }
      const t = J.temps - t0; let g = val(o.gaz, t, j.gaz * (j.arriere ? -1 : 1)); j.arriere = g < 0; j.gaz = Math.abs(g); j.freins = val(o.freins, t, 0); j.direction = val(o.dir, t, o.conduite ? 0 : j.direction);
      if (o.mode) j.mode = o.mode; if (o.gamme) j.gamme = o.gamme; if (o.debout !== undefined) j.debout = o.debout;
      if (o.lim && v.vitesse * 3.6 > o.lim) { j.gaz = 0; if (v.vitesse * 3.6 > o.lim * 1.15) j.freins = Math.max(j.freins, 0.35); }
      if (o.conduite) { const q = J.voie = S.pistePres(v.x, v.z, 60, J.voie || {}), sens = o.conduite === 'piste-inverse' ? -1 : 1; if (q && q.piste !== undefined) { const u = S.surPiste(q.piste, q.s + sens * (3 + Math.max(0, v.vitesse) * 0.5), J.vise = J.vise || {}), e = ((Math.atan2(u.x - v.x, v.z - u.z) * 180 / Math.PI - v.cap + 540) % 360) - 180; j.direction = Math.max(-1, Math.min(1, e / 26 + val(o.dir, t, 0))); } }
      if (o.route && J.C) { const q = J.C.agir(v, j, 1 / f, o.lim ? o.lim / 3.6 : 99); GG.sim.quadMissions.tenir(v, j); if (o.dir !== undefined) j.direction = Math.max(-1, Math.min(1, j.direction + val(o.dir, t, 0))); if (o.gaz !== undefined) j.gaz = Math.max(0, val(o.gaz, t, j.gaz)); }
      if (o.bois) { if (!(J.tb > 0)) { J.tb = 0.15; J.capB = J.bois(v, o.bois); } J.tb -= 1 / f; const e = ((J.capB - v.cap + 540) % 360) - 180; j.direction = Math.max(-1, Math.min(1, e / 22)); }
      if (o.vers) { const e = ((Math.atan2(S.x0 + o.vers[0] - v.x, v.z - S.z0 - o.vers[1]) * 180 / Math.PI - v.cap + 540) % 360) - 180; j.direction = Math.max(-1, Math.min(1, e / 26)); }
      P.avance(1 / f, o.ms || 40); P.dessiner(1 / f); J.temps += 1 / f; HEURE(DEPART + J.temps); if (i % 6 === 5) P.H.image(6 / f);
      if (o.trace) { const w = v.roues; J.trace.push([J.temps, c.position.x - S.x0, c.position.y, c.position.z - S.z0, c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w, c.fov, v.x - S.x0, v.y, v.z - S.z0, v.cap, v.tangage, v.roulis, v.vitesse, S.hauteur(c.position.x, c.position.z, c.position.y), U.uFenR.value.w, ['poursuite', 'franchir', 'pilote', 'couche', 'film'].indexOf(P.K.vue), v.auSol, c.near, v.retourne || 0].concat(J.projete())); }
      if (i % 30 === 29) await dors(0);
    }
    window.PEINDRE = true;
    return J.dit();
  };
  /* peindre l'image d'à présent, sans faire avancer le monde */
  J.peindre = async function (o) { const P = J.P; window.PEINDRE = true; P.e.renderer.info.reset(); P.e.renderer.render(P.e.scene || window.SCENE, P.K.cam); if (o && o.attends) await dors(o.attends); await new Promise(requestAnimationFrame); return 1; };
  J.photo = async function (o) { const P = J.P, r = P.e.renderer; window.PEINDRE = true; let cam = P.K.cam; if (o.cam) { cam = J.libre(o.cam); for (let i = 0; i < (o.n || 6); i++) { P.n.maj(0.05, cam, P.moi.v); P.D.maj(0.05, cam, P.moi.v); await dors(40); } } r.info.reset(); r.render(window.SCENE, cam); const u = r.domElement.toDataURL('image/jpeg', o.q || 0.9); if (o.cam) { for (let i = 0; i < 3; i++) { P.n.maj(0.05, P.K.cam, P.moi.v); P.D.maj(0.05, P.K.cam, P.moi.v); await dors(20); } } return u; };
  /* une caméra à soi : { x, y (au-dessus du sol), z, vx, vz, vh, fov } depuis le coin nord-ouest ; ou { d, h, c } derrière la machine */
  J.libre = function (l) {
    const P = J.P, S = P.S, v = P.moi.v, K = J.cl = J.cl || P.K.cam.clone(), a = v.cap * Math.PI / 180; K.copy(P.K.cam); K.clearViewOffset(); K.fov = l.fov || 50; K.near = 0.1;
    let x, z, tx = v.x, tz = v.z, ty; if (l.x !== undefined) { x = S.x0 + l.x; z = S.z0 + l.z; } else { x = v.x - Math.sin(a) * l.d + Math.cos(a) * (l.c || 0); z = v.z + Math.cos(a) * l.d + Math.sin(a) * (l.c || 0); }
    if (l.vx !== undefined) { tx = S.x0 + l.vx; tz = S.z0 + l.vz; } ty = l.vx !== undefined ? S.hauteur(tx, tz) + (l.vh || 0.6) : v.y + (l.vh || 0.5);
    K.position.set(x, l.abs !== undefined ? l.abs : S.hauteur(x, z) + (l.y || l.h || 1.6), z); K.up.set(0, 1, 0); K.lookAt(tx, ty, tz); K.updateProjectionMatrix(); K.updateMatrixWorld(true); return K;
  };
  /* où la machine est dans l'image (points d'écran), et le plus près que l'objectif passe d'un tronc ; l'enfoncement de chaque roue */
  J.projete = function () { const P = J.P, v = P.moi.v, c = P.K.cam, V = J.V = J.V || new window.THREE.Vector3(), r = [], S = P.S; V.set(v.x, v.y + 0.5, v.z).project(c); r.push((V.x * 0.5 + 0.5) * 956, (0.5 - V.y * 0.5) * 440, V.z);
    const tr = J.tr = J.tr || [], n = S.troncs(c.position.x, c.position.z, 2, tr); let m = 9; for (let i = 0; i < n; i++) m = Math.min(m, Math.hypot(tr[i].x - c.position.x, tr[i].z - c.position.z) - tr[i].r); r.push(m); return r; };
  /* une route : des points [x, z] reliés par les pistes, ou 'x,z x,z' : tout droit ; conduite par le conducteur du jeu (celui des rivaux) */
  J.route = async function (points, o) { o = o || {}; const P = J.P, S = P.S, Q = GG.sim.quadMissions, L = J.L = Q.ligne(S, points), id = J.o.machine, s = o.s || 0, u = L.en(s, {}); J.C = Q.conducteur(S, L, id, { niveau: o.niveau === undefined ? 0.7 : o.niveau, plafond: o.plafond, allant: o.allant, s: s });
    if (!o.reste) await J.poser(u.x - S.x0, u.z - S.z0, u.cap, o); return { long: L.long, x: u.x - S.x0, z: u.z - S.z0, cap: u.cap }; };
  J.ou = function () { return J.C ? { s: +J.C.s.toFixed(1), long: J.L.long, d: +J.L.d.toFixed(2) } : null; };
  /* se faufiler entre les arbres comme un joueur : parmi quinze directions autour du cap voulu, la plus libre ; ni tronc, ni mur, ni forte pente */
  J.bois = function (v, cap) { const S = J.P.S, tr = [], mu = []; let best = -1e9, b = v.cap; const n = S.troncs(v.x, v.z, 14, tr), nm = S.murs(v.x, v.z, 14, mu);
    for (let k = -7; k <= 7; k++) { const c = v.cap + k * 9, r = c * Math.PI / 180, ux = Math.sin(r), uz = -Math.cos(r); let d = 13;
      for (let i = 0; i < n; i++) { const a = tr[i].x - v.x, e = tr[i].z - v.z, t = a * ux + e * uz, l = Math.abs(a * uz - e * ux); if (t > 0.3 && l < tr[i].r + 0.75) d = Math.min(d, t); }
      for (let i = 0; i < nm; i++) for (let t = 1; t < 13; t += 0.7) { const m = mu[i], a = v.x + ux * t - m.x, e = v.z + uz * t - m.z, cc = Math.cos(m.cap * Math.PI / 180), s = Math.sin(m.cap * Math.PI / 180); if (Math.abs(a * cc + e * s) < m.l / 2 + 0.8 && Math.abs(a * s - e * cc) < m.L / 2 + 0.8) { d = Math.min(d, t); break; } }
      const h0 = S.base(v.x, v.z); for (let t = 1.5; t < d; t += 1.5) { const h = S.base(v.x + ux * t, v.z + uz * t), g = S.base(v.x + ux * (t - 1.5), v.z + uz * (t - 1.5)); if (Math.abs(h - g) > 0.75) { d = t; break; } if (S.eau(v.x + ux * t, v.z + uz * t) - h > 0.5) { d = t; break; } }
      const e = Math.abs(((c - cap + 540) % 360) - 180), q = Math.min(d, 9) * 1.0 - e / 25 - Math.abs(k) * 0.12; if (q > best) { best = q; b = c; } } return (b + 360) % 360; };
/* l'échange de la carte d'ombres proche, vu par le joueur : même caméra, même instant, peint avec l'ancienne carte puis avec la nouvelle. Rien d'autre ne change entre les deux. */
J.ombres = async function (n, o) {
  const P = J.P, U = P.D.uniformes, c = P.K.cam, L = [], T3 = window.THREE, av = { t: null, m: new T3.Matrix4(), r: new T3.Vector4(), p: new T3.Vector3() }, r = P.e.renderer; let k = 0;
  av.t = U.uFixe.value; av.m.copy(U.uFixeM.value); av.r.copy(U.uFixeR.value); av.p.copy(c.position);
  while (L.length < n && k++ < (o.max || 900)) {
    await J.rouler(1 / 60, o);
    if (U.uFixe.value !== av.t) {
      const t = U.uFixe.value, m = U.uFixeM.value.clone(), q = U.uFixeR.value.clone(), d = new T3.Matrix4().makeTranslation(c.position.x - av.p.x, c.position.y - av.p.y, c.position.z - av.p.z);
      window.PEINDRE = true; U.uFixe.value = av.t; U.uFixeM.value.copy(av.m).multiply(d); U.uFixeR.value.copy(av.r); r.info.reset(); r.render(window.SCENE, c); const A = r.domElement.toDataURL('image/jpeg', 0.93);
      U.uFixe.value = t; U.uFixeM.value.copy(m); U.uFixeR.value.copy(q); r.info.reset(); r.render(window.SCENE, c); const B = r.domElement.toDataURL('image/jpeg', 0.93); L.push([A, B, Object.assign(J.dit(), { k })]);
    }
    av.t = U.uFixe.value; av.m.copy(U.uFixeM.value); av.r.copy(U.uFixeR.value); av.p.copy(c.position);
  }
  window.PEINDRE = true; return L;
};
/* ce qui apparaît d'un coup : à chaque pas (k images de 1/60 s), la même caméra peinte juste avant puis juste après la mise à jour du sol fin, de la nature et du décor.
   Ce qui diffère entre les deux n'est pas dû au mouvement : c'est ce qui change d'un coup sous les yeux du joueur. */
J.pop = async function (n, k, o) {
  const P = J.P, S = P.S, r = P.e.renderer, L = []; let A = null, arg = null, fait = false; const f0 = S.fenetre.suivre, m0 = P.n.maj, d0 = P.D.maj;
  S.fenetre.suivre = function (x, z, ms, vx, vz) { arg = [x, z, ms, vx, vz]; return 0; };
  P.n.maj = function (dt, cam, c) { if (!fait) { fait = true; r.info.reset(); window.PEINDRE = true;
    const U = P.D.uniformes, e = U.uOeil.value; cam.updateMatrixWorld(); const w = cam.matrixWorld.elements, dx = w[12] - S.x0 - e.x, dy = w[13] - e.y, dz = w[14] - S.z0 - e.z, t = new window.THREE.Matrix4().makeTranslation(dx, dy, dz); e.set(w[12] - S.x0, w[13], w[14] - S.z0); if (U.uFixeM) U.uFixeM.value.multiply(t); if (U.uFineM) U.uFineM.value.multiply(t);
    r.render(window.SCENE, cam); A = r.domElement.toDataURL('image/jpeg', 0.92); window.PEINDRE = false; if (arg) f0.apply(S.fenetre, arg); } return m0.call(P.n, dt, cam, c); };
  try {
    for (let i = 0; i < n; i++) {
      const s = P.dessiner; let q = 0;
      /* k−1 images calculées sans la mise à jour du décor, puis une image entière */
      const maj = P.n.maj, dm = P.D.maj; P.n.maj = function () { }; P.D.maj = function () { };
      if (k > 1) await J.rouler((k - 1) / 60, o); P.n.maj = maj; P.D.maj = dm; fait = false; A = null;
      await J.rouler(1 / 60, o); window.PEINDRE = true; r.info.reset(); r.render(window.SCENE, P.K.cam); const B = r.domElement.toDataURL('image/jpeg', 0.92); L.push([A, B, J.dit()]);
      if (o.garde && L.length >= o.garde) break;
    }
  } finally { S.fenetre.suivre = f0; P.n.maj = m0; P.D.maj = d0; }
  return L;
};
/* ce qui clignote : la caméra ne bouge plus, le monde continue ; n images de suite, toutes peintes */
J.fixe = async function (n, o) {
  const P = J.P, K = P.K, m = K.maj, L = []; K.maj = function () { if (o && o.glisse) { K.cam.translateZ(-o.glisse); K.cam.updateMatrixWorld(); } };
  try { for (let i = 0; i < n; i++) { await J.rouler(1 / 60, o || {}); window.PEINDRE = true; P.e.renderer.info.reset(); P.e.renderer.render(window.SCENE, K.cam); L.push(P.e.renderer.domElement.toDataURL('image/jpeg', 0.93)); } } finally { K.maj = m; }
  return L;
};
/* ce qui cache la machine : cinq points (milieu, tête du pilote, avant, arrière, haut) reliés à l'objectif ; combien sont derrière la terre, combien derrière un mur ; et l'objectif est-il dans une maison ? */
J.cache = function () {
  const P = J.P, S = P.S, v = P.moi.v, c = P.K.cam.position, a = v.cap * Math.PI / 180, sx = Math.sin(a), sz = -Math.cos(a), pts = [[0, 0.5, 0], [0, 1.4, 0], [0.8, 0.4, 0], [-0.8, 0.4, 0], [0, 0.9, 0]], mu = []; let sol = 0, mur = 0, dedans = 0;
  if (P.K.vue === 'pilote') return { sol: 0, mur: 0, dedans: 0 };
  const n = S.murs(c.x, c.z, 12, mu), boite = (m, x, z, g) => { const cc = Math.cos(m.cap * Math.PI / 180), s = Math.sin(m.cap * Math.PI / 180), u = (x - m.x) * cc + (z - m.z) * s, w = (x - m.x) * s - (z - m.z) * cc; return Math.abs(u) < m.l / 2 - g && Math.abs(w) < m.L / 2 - g; };
  for (let i = 0; i < n; i++) if (boite(mu[i], c.x, c.z, 0) && c.y < (mu[i].y1 || 1e9)) dedans = 1;
  for (const p of pts) { const x = v.x + sx * p[0], z = v.z + sz * p[0], y = v.y + p[1], L = Math.hypot(x - c.x, y - c.y, z - c.z), k = Math.max(4, Math.ceil(L / 0.12)); let h = 0, w = 0;
    for (let i = 1; i < k - 2; i++) { const t = i / k, X = c.x + (x - c.x) * t, Y = c.y + (y - c.y) * t, Z = c.z + (z - c.z) * t; if (S.hauteur(X, Z, Y + 0.5) > Y + 0.03) h = 1; if (!w) for (let q = 0; q < n; q++) if (boite(mu[q], X, Z, 0.05) && Y < (mu[q].y1 || 1e9)) w = 1; }
    sol += h; mur += w; }
  return { sol, mur, dedans };
};
/* un joueur maladroit : gaz à fond, coups de guidon, marche arrière quand il est coincé ; couché ou planté, il touche « Relever » une seconde après que le bouton s'offre ; graine : toujours la même suite */
J.fou = async function (s, o) {
  const P = J.P, v = P.moi.v, A = [], F = J.F = J.F || {}; if (o.neuf) { F.t = 0; F.dir = 0; F.arr = 0; F.bloc = 0; F.r = o.graine || 1; F.sec = 0; F.vu = 0; } const al = () => (F.r = (F.r * 16807) % 2147483647) / 2147483647;
  for (let t = 0; t < s - 1e-6; t += 0.1) {
    F.t -= 0.1; if (F.t <= 0) { F.t = 0.4 + 1.6 * al(); F.dir = al() < 0.3 ? 0 : (al() * 2 - 1) * (al() < 0.4 ? 1 : 0.5); F.gaz = al() < 0.75 ? 1 : 0.4; F.fr = al() < 0.08 ? 1 : 0; }
    F.bloc = Math.abs(v.vitesse) < 0.5 ? F.bloc + 0.1 : 0; if (F.bloc > 2 && !(F.arr > 0)) { F.arr = 1.6; F.bloc = 0; } F.arr = Math.max(0, F.arr - 0.1);
    F.sec = P.secours ? F.sec + 0.1 : 0; if (F.sec > (o.releve || 1)) { F.sec = 0; window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' })); await dors(20); }
    await J.rouler(0.1, { gaz: F.arr > 0 ? -0.7 : F.gaz * (o.gaz || 1), dir: F.arr > 0 ? -F.dir : F.dir, freins: F.fr, trace: 1, vue: o.vue, lim: o.lim });
    const c = J.cache(), cam = P.K.cam, h = cam.position.y - P.S.hauteur(cam.position.x, cam.position.z); F.vu -= 0.1; let vis = -1; if (o.voit && (F.vu <= 0 || v.retourne > 0 && F.vu <= o.voit * 0.5)) { F.vu = o.voit; vis = J.visible(); }
    A.push([+J.temps.toFixed(2), c.sol, c.mur, c.dedans, +h.toFixed(2), vis, +(v.retourne || 0).toFixed(1), +(v.x - P.S.x0).toFixed(1), +(v.z - P.S.z0).toFixed(1), P.K.vue, +(v.vitesse * 3.6).toFixed(0)]);
    if (o.arret && vis >= 0 && vis < o.arret) return { alerte: vis, d: J.dit(), h, A };
  }
  return { d: J.dit(), A };
};
/* quelle part de la machine se voit vraiment : sa silhouette seule, puis l'image avec et sans elle ; de 0 (cachée) à 1 */
J.visible = function () {
  const P = J.P, r = P.e.renderer, gl = r.getContext(), sc = window.SCENE, g = P.moi.m.groupe, cam = P.K.cam, p0 = window.PEINDRE; if (P.K.vue === 'pilote') return 1; window.PEINDRE = true;
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, lire = () => { const b = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; }, rend = () => { r.info.reset(); r.render(sc, cam); return lire(); };
  const B = rend(); g.visible = false; const A = rend(); g.visible = true;
  let racine = g; while (racine.parent && racine.parent !== sc) racine = racine.parent; const vis = sc.children.map(x => x.visible), fond = sc.background, cl = r.getClearColor(new window.THREE.Color()), al = r.getClearAlpha(); sc.children.forEach(x => { if (x !== racine) x.visible = false; }); sc.background = null; r.setClearColor(0xff00ff, 1);
  const M = rend(); sc.children.forEach((x, i) => { x.visible = vis[i]; }); sc.background = fond; r.setClearColor(cl, al);
  let n = 0, k = 0; for (let i = 0; i < M.length; i += 4) { if (M[i] > 250 && M[i + 1] < 5 && M[i + 2] > 250) continue; n++; if (Math.abs(A[i] - B[i]) > 9 || Math.abs(A[i + 1] - B[i + 1]) > 9 || Math.abs(A[i + 2] - B[i + 2]) > 9) k++; }
  window.PEINDRE = p0; J.sil = n; return n ? +(k / n).toFixed(3) : -2;
};
/* un tonneau franc : la machine roule, puis bascule ; on suit la caméra jusqu'à 3,5 s après ; part visible à 1,2 s, 2,2 s et 3,4 s */
J.tonneau = async function (o) {
  const P = J.P, v = P.moi.v, S = v._s, R = []; await J.rouler(1.2, { gaz: 0.7, lim: 20, bois: o.cap, trace: 1 }); S.vy += 2.4; let t = 0;
  for (; t < 1.4 && Math.abs(v.roulis) < 95; t += 1 / 60) { S.wz = (o.sens || 1) * 6; await J.rouler(1 / 60, { gaz: 0, trace: 1 }); }
  const pas = [1.2, 1.0, 1.2]; for (let k = 0; k < 3; k++) { await J.rouler(pas[k], { gaz: 0, trace: 1 }); const c = P.K.cam.position, h = c.y - P.S.hauteur(c.x, c.z); R.push([J.visible(), +h.toFixed(2), J.cache().sol, P.K.vue, +v.roulis.toFixed(0), +(v.retourne || 0).toFixed(1), +Math.hypot(c.x - v.x, c.y - v.y, c.z - v.z).toFixed(2)]); }
  return { R, d: J.dit(), bascule: +t.toFixed(2) };
};
/* contre un arbre : la machine posée à 5 m d'un tronc, droit dessus, gaz ouverts ; puis on garde les gaz 7 s */
J.arbre = async function (o) {
  const P = J.P, S = P.S, tr = [], x = S.x0 + o.x, z = S.z0 + o.z, n = S.troncs(x, z, 14, tr); let q = null; for (let i = 0; i < n; i++) { const d = Math.hypot(tr[i].x - x, tr[i].z - z); if (tr[i].r > 0.11 && d > 3.5 && (!q || d < q.d)) q = { d, x: tr[i].x, z: tr[i].z, r: tr[i].r }; }
  if (!q) return { rien: 1 }; const ux = (q.x - x) / q.d, uz = (q.z - z) / q.d, cap = (Math.atan2(ux, -uz) * 180 / Math.PI + 360) % 360, X = q.x - ux * 5, Z = q.z - uz * 5;
  await J.poser(X - S.x0, Z - S.z0, cap, { vue: 'poursuite' }); await J.rouler(2.2, { gaz: 0.8, trace: 1, vers: [q.x - S.x0, q.z - S.z0] }); const m = J.trace.length; await J.rouler(7, { gaz: 0.6, trace: 1, dir: 0 });
  return { arbre: [+(q.x - S.x0).toFixed(1), +(q.z - S.z0).toFixed(1), +q.r.toFixed(2)], pose: [+(X - S.x0).toFixed(1), +(Z - S.z0).toFixed(1), +cap.toFixed(0)], m, d: J.dit() };
};
  J.prendTrace = function () { const t = J.trace; J.trace = []; return t; };
  return J;
})();
