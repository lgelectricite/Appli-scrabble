/*
 * Crampons : le conducteur simulé. Il joue les missions de bout en bout avec la vraie physique et le vrai sol, par les commandes d’un joueur et rien d’autre : guidon,
 * gaz, freins, boutons. Son temps fixe l’étoile de temps, et, quand il s’applique (« vif »), le temps d’or ; là où il ne passe pas, on n’envoie personne. Cahier : docs/JEU-QUAD.md, § 8.
 *
 *   node tests/outils/pilote-quad.js verifier [ids…]      sans rouler : lignes, départs, portes, reprises, vase, obstacles posés, accord avec le menu
 *   node tests/outils/pilote-quad.js jouer [ids…] [-b] [-t0.5] [-n0.4] [-e0.3] [-d600] [-v grillon] [-anormal] [-p2]
 *                                                         il roule et raconte ; -b : ce qui arrive en route ; -t : un relevé toutes les 0,5 s ; -n : son niveau, de 0 à 1 ;
 *                                                         -e : à 0,3 m à droite de la ligne (une mission qui n’y survit pas est trop étroite : essayer aussi -e-0.3) ;
 *                                                         -d : durée au plus ; -v : une autre machine ; -a : l’aide (assiste, normal, realiste) ; -p : en tant de processus ;
 *                                                         --vif : le bon joueur qui s’applique, celui des temps d’or
 *   node tests/outils/pilote-quad.js recaler [ids…] [-p2]   vérifie, roule, puis écrit les temps dans js/sim/quad-missions.js et ce qui en découle dans js/games/quad.js
 *                                                         (phrases des objectifs, minutes, départs). À lancer dès que le sol, la conduite ou une mission a changé.
 *   node tests/outils/pilote-quad.js menu [ids…]          sans rouler : remet le menu d’accord avec les temps déjà écrits (phrases des objectifs, minutes, départs)
 *   node tests/outils/pilote-quad.js voie id | carte machine "x,z x,z …" [marge] [m=24 d=22 n=34]      la voie la plus sage, en points à recopier dans la ligne d’une
 *                                                         mission qui ne passe plus ; m, d, n : montée, dévers et descente permis (degrés)
 *
 *   var O = require('./outils/pilote-quad.js') ;  O.jouer(id, options) → Promise<bilan> ;  O.verifier(id) → Promise<{fautes, …}> ;  O.monde(carte, options) → Promise<S>
 *   Dans un navigateur, une fois js/sim chargé : var p = new PiloteQuad(M, S, v) ;  joueur = p.agir(dt)      à la place des commandes
 *
 * Il suit la ligne de la mission et tient l’allure qu’elle permet. Coincé, il recule, se décale, change de mode, reprend de l’élan ; au bout de six essais il demande une
 * reprise, comme un joueur. Les gestes que la mission enseigne (engager les quatre roues, accrocher le treuil…) sont écrits un par un dans GESTES.
 */
(function (root) {
  'use strict';
  var RAD = Math.PI / 180, abs = Math.abs, sin = Math.sin, cos = Math.cos, min = Math.min, max = Math.max, sqrt = Math.sqrt, atan2 = Math.atan2, floor = Math.floor;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function cap180(a) { return ((a % 360) + 540) % 360 - 180; }
  function sim() { return root.GG.sim; }

  /* ================================================================== le conducteur */

  /*
   * o : {niveau 0..1, plafond (m/s), ecart : mètres à droite de la ligne, vif, dit(texte)}
   * vif : le bon joueur qui s’applique. Il connaît le tracé, et va plus vite que la fiche là où elle ménage la machine : 1,4 fois son allure, un peu moins dans les passages où elle
   * donne une consigne, et il conduit au niveau 0,7 au moins ; ou ce qu’en dit la fiche (vif : {allure : fois, niveau, allant}). Chargé, il n’est pas plus brusque pour autant.
   * C’est lui qui fixe le temps d’or.
   */
  function PiloteQuad(M, S, v, o) {
    var P = this, QM = sim().quadMissions, L = M.def.ligne ? QM.ligne(S, M.def.ligne) : null, D = M.def, q = o && o.vif ? D.vif || {} : null, vif = q ? q.allure || 1.4 : 1;      /* L, sa ligne à lui : s’il cherchait où il en est sur celle de la mission, il lui cacherait ses fautes */
    if (L) L.haut = M.ligne.haut;
    P.M = M; P.S = S; P.v = v; P.L = L; P.o = o || {}; P.quatre = sim().quadPhysique.VEHICULES[v.id].motrices === '4';
    P.j = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: M.depart.mode, blocageAr: false, gamme: M.depart.gamme, treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, monter: false, descendre: false, pousser: false };
    P.niveau = P.o.niveau !== undefined ? P.o.niveau : q ? q.niveau || max(0.7, D.niveau || 0) : D.niveau || 0.55; P.geste = GESTES[M.id] || null;
    if (L) P.C = QM.conducteur(S, L, v.id, { s: L.proche(v.x, v.z, 0, 0, 1e9), ecart: P.o.ecart, V: QM.allures(S, L, v.id, P.niveau, P.o.plafond || D.allure && D.allure * vif, q ? q.allant || D.allant && max(D.allant, min(1, D.allant * vif)) : D.allant), doux: D.doux && (D.charge ? D.doux : D.doux * vif) });
    /* les consignes de la fiche : à partir d’ici, telle allure, tel mode, telle gamme */
    P.consignes = []; M.passages.forEach(function (p, i) { var d = p.def; if (d.chicane) { if (d.chicane === 1) P.consignes.push({ s: p.s - 25, v: d.v }); if (!(M.passages[i + 1] || p).def.chicane || M.passages[i + 1].def.chicane === 1) P.consignes.push({ s: p.s + 2, v: 99 }); } else if (d.v || d.m || d.t) P.consignes.push({ s: p.s + (d.apres || 0), v: d.v, m: d.m, t: d.t }); });
    (D.conduite || []).forEach(function (c) { P.consignes.push({ s: c.s, v: c.v && c.v < 90 ? c.v * (1 + 0.6 * (vif - 1)) : c.v, m: c.m, t: c.t, e: c.e }); }); P.consignes.sort(function (a, b) { return a.s - b.s; });
    P.decale = P.consignes.some(function (c) { return c.e; }) || M.passages.some(function (p) { return p.def.e; });
    /* la vase : tout bloqué, lancé, des gaz constants d’un bord à l’autre */
    P.vases = !L || GESTES[M.id] ? [] : ((QM.sol(M.id) || {}).bourbiers || []).map(function (t) { var s = L.proche(t.x, t.z, 0, 0, 1e9); return [s - t.L / 2, s + t.L / 2]; });
    P.phase = 'rouler'; P.sp = P.sMax = P.C ? P.C.s : 0; P.t = P.tp = P.essais = P.reprises = P.pente = P.tPente = P.fait = P.duree = P.assez = 0; P.vmax = 0; P.gene = 99; P.force = P.forceG = null; P.patient = false; P.journal = []; P.a = {}; P.b = {};
  }
  PiloteQuad.prototype.dire = function (t) { t = this.t.toFixed(1) + ' s  ' + t; this.journal.push(t); if (this.o.dit) this.o.dit(t); };
  PiloteQuad.prototype.ici = function () { return '(' + (this.v.x - this.S.x0).toFixed(1) + ' ; ' + (this.v.z - this.S.z0).toFixed(1) + ')'; };
  PiloteQuad.prototype.consigne = function (s) {
    var r = this.b, i, c; r.v = 99; r.e = 0; r.m = r.t = null;
    for (i = 0; i < this.consignes.length; i++) { c = this.consignes[i]; if (c.s > s) break; if (c.v) r.v = c.v; if (c.m) r.m = c.m; if (c.t) r.t = c.t; if (c.e !== undefined) r.e = c.e; }
    return r;
  };
  PiloteQuad.prototype.attendre = function () { this.j.gaz = 0; this.j.freins = 1; return this.j; };
  PiloteQuad.prototype.reculer = function (d) { this.phase = 'reculer'; this.assez = d; this.fait = this.duree = 0; };
  PiloteQuad.prototype.reprendre = function (pourquoi) {
    this.reprises++; this.dire('REPRISE, ' + pourquoi + ', à ' + this.ici()); this.M.reprendre(this.v); this.essais = this.tp = 0; this.phase = 'rouler';
    if (this.C) { this.C.s = this.sp = this.sMax = this.L.proche(this.v.x, this.v.z, this.M.avance, 8, 8); this.C.ecart = this.o.ecart || 0; }
  };
  /* ce qu’il fait de ses mains pendant dt secondes : rend l’objet « joueur », toujours le même */
  PiloteQuad.prototype.agir = function (dt) { var j = this.decider(dt); if (this.o.aide === 'realiste' && !this.o.lourd) this.doser(dt); return sim().quadMissions.tenir(this.v, j); };
  /*
   * Sans antipatinage, on dose. Il lui faut deux dixièmes de seconde pour sentir que ça patine : il rend alors un cinquième des gaz (la moitié si l’arrière part de côté),
   * attend de voir, puis remet peu à peu. C’est ce que l’on demande à qui choisit « réaliste » : le même, le pouce collé en haut (« lourd »), part en tête-à-queue. Au pas, en
   * courte, il garde de quoi monter : une roue qui gratte sur la pierre n’est pas un tête-à-queue, et qui rend tout s’arrête au pied de chaque marche. Dans un gué, il tient les gaz,
   * comme on le lui a dit : l’eau freine, et qui les rend s’y arrête.
   */
  PiloteQuad.prototype.doser = function (dt) {
    var v = this.v, w = v.roues, r = this.retards = this.retards || [], p = 0, i, c = v.cap * RAD, d = this.dose || 0.45, q = this.phase === 'rouler' ? min(d, this.j.gaz) : d;
    for (i = 0; i < 4; i++) if (w[i].contact && w[i].patine > p) p = w[i].patine;
    r.push(abs(v.v.x * cos(c) + v.v.z * sin(c)) > 0.16 * abs(v.vitesse) + 0.5 ? 0.5 : p > 0.3 ? 0.8 : 1); i = r.length > 12 ? r.shift() : 1; this.repos = (this.repos || 0) - dt;
    if (i < 1) { if (this.repos <= 0) { d = max(this.phase !== 'rouler' ? 0.2 : v.eau.profondeur > 0.12 ? 0.5 : v.boite.gamme === 'L' && abs(v.vitesse) < 1.2 ? 0.4 : 0.2, i * q); this.repos = 0.4; } } else if (this.repos <= 0) d = min(1, d + (0.08 + 0.1 * abs(v.vitesse)) * dt);
    this.dose = d; if (this.phase === 'rouler') this.j.gaz = min(this.j.gaz, d);
  };
  PiloteQuad.prototype.decider = function (dt) {
    var P = this, M = P.M, v = P.v, j = P.j, C = P.C, L = P.L, vit = v.vitesse, p = M.passages[M.passage], q = M.passages[M.passage - 1], G = P.geste, o = P.a, c, d, e, i, but;
    P.t += dt; j.treuil = 0; j.arriere = false; j.pousser = false; j.debout = 0; j.penche.avant = j.penche.cote = 0;
    if (M.compte > 0) return P.attendre();
    if (G && G(P, dt)) return j;
    if (!C) return P.attendre();
    if (v.retourne > 2 || v.pilote.ejecte && abs(vit) < 0.3) { P.reprendre('renversé'); return j; }
    /* une porte décalée, un rocher sur la piste : il se déporte à temps ; dans une chicane, il use toute la longueur d’une porte à l’autre, sans coup de guidon, et en sort de même ; un rival devant : il choisit son côté, et sa patience */
    c = P.consigne(C.s + 1); d = (P.o.ecart || 0) + (p && p.def.e && p.s - C.s < 15 ? p.def.e : c.e);
    if (M.adversaires.length) P.gene = C.doubler(v, M.adversaires, d, dt); else if (!P.essais && P.decale) { e = p && p.def.chicane && p.s - C.s < 15 ? borne(abs(d - C.ecart) * max(2, vit) / max(1.5, p.s - C.s - 3), 0.5, 2.4) : q && q.def.chicane && !(p && p.def.chicane) ? 0.8 : 2.4; C.ecart += borne(d - C.ecart, -e * dt, e * dt); }

    /* ce qu’il s’autorise, en plus de ce que permet la ligne : l’allure, le mode, la gamme */
    but = min(c.v, P.vmax || 99, P.gene);
    if (P.quatre) {
      j.mode = P.force || c.m || (P.essais > 1 ? 'bloque' : '4rm');
      if (P.forceG || c.t) j.gamme = P.forceG || c.t; else if (P.essais > 0) j.gamme = P.essais & 1 ? 'H' : 'L'; else if (P.pente < -0.24) j.gamme = 'L'; else if (P.pente > -0.12) j.gamme = 'H';
      if ((j.gamme === 'L') !== (v.boite.gamme === 'L') && abs(vit) > 1.2) but = min(but, 0.9);                      /* la gamme ne passe que presque à l’arrêt */
    }
    /* la pente des douze mètres qui viennent : la courte se prend avant la descente, pas dedans */
    if ((P.tPente -= dt) <= 0) { P.tPente = 0.25; e = 0; L.en(C.s, o); d = P.S.base(o.x, o.z); for (i = 3; i <= 12; i += 3) { L.en(C.s + i, o); e = min(e, (P.S.base(o.x, o.z) - d) / i); } P.pente = e; }
    /* un arrêt demandé : on freine à temps, et l’on attend */
    if (p && p.etape === M.etape && p.genre === 'arret') { d = max(0, sqrt((p.x - v.x) * (p.x - v.x) + (p.z - v.z) * (p.z - v.z)) - max(0.4, p.rayon - 2)); but = d < 0.3 ? 0 : min(but, sqrt((C.doux ? 0.9 : 2.2) * d) + 0.4); }
    /* la vase : tout bloqué, en longue (la courte n’a pas l’allure), lancé, les gaz tenus d’un bord à l’autre */
    e = false; for (i = 0; i < P.vases.length; i++) if (C.s > P.vases[i][0] - 12 && C.s < P.vases[i][1] + 2) { j.mode = 'bloque'; j.gamme = 'H'; but = 5; e = C.s > P.vases[i][0] - 2.5; }

    C.agir(v, j, dt, but); but = C.but; if (e) { j.gaz = 0.7; j.freins = 0; }
    if (L.d > 5) C.s = L.proche(v.x, v.z, C.s, 40, 40);
    if (p && p.etape === M.etape && p.genre === 'porte' && C.s > p.s + 7 && !M.def.manque && !M.def.saute) { P.reprendre('porte manquée'); return j; }

    if (P.phase === 'reculer') {
      L.en(C.s, o); e = cap180(o.cap - v.cap) + borne(((o.x - v.x) * cos(o.cap * RAD) + (o.z - v.z) * sin(o.cap * RAD)) * -10, -20, 20);
      j.arriere = true; j.direction = -borne(e / 24, -1, 1); j.freins = vit < -1.8 ? 0.4 : vit > 0.4 ? 0.5 : 0; j.gaz = vit > 0.4 || vit < -1.2 ? 0 : borne(0.42 - 0.8 * sin(v.tangage * RAD), 0, 1);
      P.fait -= vit * dt; P.duree += dt; if (P.fait > P.assez && abs(cap180(o.cap - v.cap)) < 60 || P.fait > max(9, P.assez + 1) || P.duree > max(6, P.assez)) { P.phase = 'caler'; P.duree = 0; }
      return j;
    }
    if (P.phase === 'caler') {
      P.duree += dt; if (abs(vit) < 0.15 && P.duree > 0.25 || P.duree > 3) { P.phase = 'rouler'; P.tp = 0; P.sp = C.s; C.cumul = 0.35; C.ecart = (P.o.ecart || 0) + (P.essais & 1 ? 1 : -1) * 0.3 * (P.essais - 1); }
      return P.attendre();
    }
    if (vit < -0.35 && but > 0) return P.attendre();                         /* elle repart en arrière : on la tient avant de remettre les gaz */
    if (but === 0 && abs(vit) < 0.6) P.attendre();
    if (P.essais > 0 && !P.quatre && abs(vit) < 0.5) j.gaz = max(j.gaz, 0.6); if (P.pousse && vit < 0.6) j.gaz = max(j.gaz, P.pousse);
    if (abs(C.err) > 105 && abs(vit) < 1.5) { if (++P.essais > 4) P.reprendre('à l’envers'); else P.reculer(3); return j; }

    /* rien n’avance : reculer, se décaler, reprendre de l’élan */
    if (abs(C.s - P.sp) > 0.6) { P.sp = C.s; P.tp = 0; if (C.s > P.sMax + 4) { P.sMax = C.s; if (P.essais) { P.essais = 0; C.ecart = P.o.ecart || 0; } } }
    else if (but > 0 && !P.patient && (P.tp += dt) > (C.doux ? 7 : 3)) {
      P.essais++; P.tp = 0; P.dire('coincé à ' + C.s.toFixed(1) + ' m, ' + P.ici() + ', tangage ' + v.tangage.toFixed(0) + '°, roulis ' + v.roulis.toFixed(0) + '°, ' + v.auSol + ' roues au sol, ' + j.mode + ' ' + v.boite.rapport + ', essai ' + P.essais);
      if (P.essais > 5) P.reprendre('coincé'); else P.reculer(1.5 + P.essais);
    }
    return j;
  };

  /* où accrocher le câble : le même choix que la partie (quad-jeu.js, « chercher ») : un tronc ou un gros rocher, devant, à portée, de préférence à neuf mètres et dans l’axe */
  function ancre(P) {
    var v = P.v, S = P.S, U = sim().quadPhysique.VEHICULES[v.id].treuil, s = sin(v.cap * RAD), c = cos(v.cap * RAD), X = v.x - s * U.z, Y = v.y + U.y, Z = v.z + c * U.z, l = [], n, i, j, q, t, d, b = null, best = 1e9, vus = {};
    function note(x, y, z, bonus) {
      var dx = x - X, dz = z - Z, d = sqrt(dx * dx + (y - Y) * (y - Y) + dz * dz), al = abs(atan2(dx * c + dz * s, dx * s - dz * c)), n = bonus + al * 1.1 + abs(d - 9) / 9;
      if (d >= 1.4 && d <= U.cable - 0.4 && al <= 1.05 && n < best) { best = n; b = { x: x, y: y, z: z }; }
    }
    n = S.troncs(X + s * 7, Z - c * 7, 9, l);
    for (i = 0; i < n; i++) { t = l[i]; if (t.r < 0.055) continue; d = sqrt((t.x - X) * (t.x - X) + (t.z - Z) * (t.z - Z)) || 1; note(t.x + (X - t.x) / d * (t.r + 0.02), S.base(t.x, t.z) + 0.48, t.z + (Z - t.z) / d * (t.r + 0.02), 6 * max(0, 0.13 - t.r)); }
    for (q = -1; q <= 1; q++) for (j = -1; j <= 1; j++) {
      i = floor((X + q * 13 - S.x0) / 32) + ',' + floor((Z + j * 13 - S.z0) / 32); if (vus[i]) continue; vus[i] = 1; i = i.split(',');
      (S.rochesDe(+i[0], +i[1]) || []).forEach(function (t) { if (t.a > 0.95 && t.b > 0.45 && abs(t.x - X) < 15 && abs(t.z - Z) < 15) note(t.x, t.y + t.b * 0.6, t.z, 0.7); });
    }
    return b;
  }

  /* ------------------------------------------------------------------ les gestes que l’on apprend : vrai quand tout est décidé pour cette image */
  var GESTES = {
    'premiers-tours': function (P) {                                         /* devant la ferme : la marche arrière */
      if (P.M.etape !== 6) return false;
      P.C.agir(P.v, P.j, 1 / 60); P.j.direction = 0; P.j.freins = 0; P.j.gaz = P.v.vitesse > -1 ? 0.3 : 0; P.j.arriere = true; return true;
    },
    'quatre-roues': function (P, dt) {                                       /* en deux roues d’abord, jusqu’à ce que ça patine ; puis les quatre, sans reculer */
      var e = P.M.etape, lit = e === 2 && (P.tm = (P.tm || 0) + dt) < 2.6; P.force = e < 2 || lit ? '2rm' : '4rm'; P.forceG = 'H'; P.patient = e === 1 || e === 2; if (!lit) return false;
      P.C.agir(P.v, P.j, dt); P.attendre(); P.j.mode = '2rm'; P.j.gamme = 'H'; return true;      /* le temps de lire, au frein */
    },
    'gamme-courte': function (P) {                                           /* en courte, dans la pente : ni gaz, ni frein, c’est le moteur qui retient ; en bas, on s’arrête, et l’on remonte d’un filet de gaz */
      var e = P.M.etape; P.forceG = e < 1 ? 'H' : 'L'; P.vmax = e === 4 ? 2.2 : 0; if (e === 1) { P.attendre(); P.j.gamme = 'L'; return true; }
      if (e !== 2 && e !== 3) return false;
      P.C.agir(P.v, P.j, 1 / 60); P.j.mode = '4rm'; P.j.gamme = 'L'; P.j.arriere = false; P.j.gaz = P.v.vitesse < 1.2 ? 0.28 : 0; P.j.freins = 0; return true;
    },
    'ponts-croises': function (P, dt) {                                      /* au pas, ouvert : on s’arrête dans les bosses, et l’on essaie de repartir ; une roue tourne dans le vide ; le temps de lire ; puis bloqué, un filet de gaz */
      var e = P.M.etape, v = P.v, j = P.j; P.force = e < 3 || e === 3 && (P.tm = (P.tm || 0) + dt) < 2.6 || e > 4 ? '4rm' : 'bloque'; P.forceG = 'L'; P.patient = e < 4; P.vmax = e < 1 ? 2 : e < 5 ? 1.3 : 4;
      if (e !== 4 || v.retourne > 0 || P.phase !== 'rouler' || (P.tn = (P.tn || 0) + dt) > 12) return false;
      P.C.agir(v, j, dt, 1.3); j.mode = 'bloque'; j.gamme = 'L'; j.freins = 0; j.gaz = v.vitesse < 1.5 ? 0.45 : 0; return true;
    },
    'treuil': function (P, dt) {
      var e = P.M.etape, j = P.j, v = P.v, a; P.patient = e < 4; P.force = 'bloque'; P.forceG = e < 4 ? 'L' : null; if (e > 3) P.force = '4rm';
      if (e < 1 || e > 3) return false;
      j.mode = 'bloque'; j.gamme = 'L';
      if (e === 1) {
        j.gaz = 0; P.tm = (P.tm || 0) + dt; if (P.tm < 1.5 || abs(v.vitesse) > 0.4) return true;
        P.tm = 0; a = ancre(P); if (a) sim().quadPhysique.accrocher(v, a); P.dire(a ? 'câble tendu vers (' + (a.x - P.S.x0).toFixed(1) + ' ; ' + (a.z - P.S.z0).toFixed(1) + ')' : 'rien à portée'); return true;
      }
      if (e === 3) { sim().quadPhysique.decrocher(v); j.gaz = 0.2; return true; }
      P.C.agir(v, j, dt); j.gaz = 0.22; j.freins = 0; j.treuil = 1; return true;
    },
    'depannage': function (P) { var e = P.M.etape; P.C.doux = e >= 1 ? P.M.def.doux : 0; P.vmax = e >= 1 ? 3 : 0; P.patient = e === 1; if (e !== 1 || P.M.n.crochet > 0) return false; P.C.agir(P.v, P.j, 1 / 60); P.attendre(); return true; }
  };

  PiloteQuad.GESTES = GESTES;
  root.PiloteQuad = PiloteQuad;
  if (typeof module === 'undefined' || !module.exports || typeof require === 'undefined') return;

  /* ================================================================== dans Node : le monde, une mission de bout en bout */

  var fs = require('fs'), path = require('path'), RACINE = process.env.DEPOT || path.join(__dirname, '..', '..'), CARTES = path.join(RACINE, 'data', 'quad', 'cartes'), SRC = process.env.QUAD_MISSIONS || path.join(RACINE, 'js', 'sim', 'quad-missions.js'), MENU = path.join(RACINE, 'js', 'games', 'quad.js');
  ['outils', 'quad-relief', 'quad-sol', 'quad-physique'].forEach(function (f) { require(path.join(RACINE, 'js', 'sim', f + '.js')); }); require(SRC);
  var QS = sim().quadSol, QP = sim().quadPhysique, QM = sim().quadMissions, HUMIDE = { beau: 0.05, voile: 0.15, humide: 0.6, pluie: 0.85, brume: 0.3 }, FORMES = null, LUES = {};      /* HUMIDE : CIELS de js/games/quad.js */
  function tampon(f) { var b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
  function formes() {
    if (FORMES) return FORMES;
    var r = sim().outils.lirePaquet(tampon(path.join(RACINE, 'data', 'quad', 'nature', 'roches.bin'))), n = r.meta.n || 32;
    return FORMES = r.meta.roches.map(function (q, k) { return { nature: q.nature, a: q.a, b: q.b, c: q.c, n: n, h: r.empreintes.subarray(k * n * n, (k + 1) * n * n) }; });
  }
  /* la carte est décodée une fois ; un sol neuf par partie, comme dans le jeu */
  function carte(id) { var f = path.join(CARTES, id + '-fin.bin'); return LUES[id] || (LUES[id] = QS.decoder({ relief: tampon(path.join(CARTES, id + '-relief.bin')), sol: tampon(path.join(CARTES, id + '-sol.bin')), fin: fs.existsSync(f) ? tampon(f) : undefined, id: id }, {})); }
  function monde(id, options) { return carte(id).then(function (c) { var o = { formes: formes() }, k; for (k in options || {}) o[k] = options[k]; return QS.creer(c, o); }); }
  function fiche(id) { return typeof id === 'string' ? QM.DEFS[id] : QM.DEFS[(id.libre || id).parcours]; }
  function mondeDe(id, ciel) { var D = fiche(id), q = QM.sol(id) || {}; return monde(D.carte, { humidite: q.humidite || HUMIDE[ciel || D.ciel || 'beau'], gras: q.gras, degage: q.degage, bourbiers: q.bourbiers }); }

  /* comme dans le jeu : avant pas(), chacun est repoussé par ceux qui le touchent */
  function contacts(v, autres) {
    for (var i = -1, k, a, b; i < autres.length; i++) for (a = i < 0 ? v : autres[i].v, k = i + 1; k < autres.length; k++) { b = autres[k].v; if (a && b && QP.toucher) { QP.toucher(a, b, 0); QP.toucher(b, a, 0); } }
  }
  /*
   * o : {vehicule, niveau, ecart, duree, aide:'assiste'|…, lourd (en réaliste : le pouce ne dose rien), ciel, pilote(P) (pour changer sa façon de faire), chaque(M, v, P, S, t), dit(texte), releve (s)}
   * bilan : {id, etat, duree (s, du premier instant au dernier), temps, penalites, distance, etoiles, objectifs, n, reprises, journal, messages, pire (m/s), vmax, ouVmax, penche (degrés), ouPenche, calcul (s),
   *          sauts [[où (m), longueur (m), roulis à l’arrivée]]}
   */
  function jouer(id, o) {
    o = o || {};
    return mondeDe(id, o.ciel).then(function (S) {
      var M = QM.creer(id, S, { vehicule: o.vehicule, ms: 1e9, aide: o.aide }), dt = 1 / 60, ordres = {}, reg = { niveau: o.aide || 'assiste', boite: 'auto', seul: !!M.def.seul }, t = 0, tr = 0, v, P, m, r, i, e, B = { id: id, etat: '', pire: 0, vmax: 0, ouVmax: '', penche: 0, ouPenche: '', messages: [], sauts: [], fin: null }, vol = null, cpu = process.cpuUsage();
      S.fenetre.suivre(M.depart.x, M.depart.z, 1e9, 0, 0);
      v = QP.creer(M.vehicule, S, { x: M.depart.x, z: M.depart.z, cap: M.depart.cap, charge: M.charge ? M.charge.kg : 0 }); M.placer();
      P = new PiloteQuad(M, S, v, o); if (o.pilote) o.pilote(P);
      while (t < (o.duree || 900) && M.etat === 'encours') {
        P.agir(dt); QP.aider(v, P.j, reg, dt, ordres); contacts(v, M.autres); QP.pas(v, ordres, dt); S.fenetre.suivre(v.x, v.z, 1e9, v.v.x, v.v.z);
        M.conduire(dt, v); M.maj(v, P.j, dt); t += dt;
        for (i = 0; i < v.evenements.length; i++) {
          e = v.evenements[i]; if (e.t !== 'choc' && e.t !== 'retourne' && e.t !== 'ejecte' || e.t === 'choc' && e.roue >= 0) continue;
          B.pire = max(B.pire, e.force); if (e.force > 0.8 || e.t !== 'choc') P.dire(e.t + ' ' + e.force.toFixed(1) + ' m/s à ' + P.ici() + ', à ' + v.vitesse.toFixed(1) + ' m/s');
        }
        for (i = 0; i < 4 && !v.roues[i].contact; i++) { }      /* les quatre roues en l’air : un saut, mesuré du dernier appui au premier */
        if (i === 4) { if (!vol) vol = { s: M.avance, x: v.x, z: v.z }; } else if (vol) { r = sqrt((v.x - vol.x) * (v.x - vol.x) + (v.z - vol.z) * (v.z - vol.z)); if (r > 2) B.sauts.push([+vol.s.toFixed(0), +r.toFixed(1), +v.roulis.toFixed(0)]); vol = null; }
        if ((m = M.message())) { B.messages.push([+t.toFixed(1), m.texte, m.ton]); P.dire('« ' + m.texte + ' » [' + m.ton + ']'); }
        if (abs(v.roulis) > abs(B.penche)) { B.penche = v.roulis; B.ouPenche = 'à ' + M.avance.toFixed(0) + ' m, ' + P.ici(); }
        if (abs(v.vitesse) * 3.6 > B.vmax) { B.vmax = abs(v.vitesse) * 3.6; B.ouVmax = 'à ' + M.avance.toFixed(0) + ' m, ' + P.ici(); }
        if (o.releve && (tr += dt) >= o.releve) {
          tr = 0; P.dire(['   ' + M.avance.toFixed(1) + ' m', P.ici(), v.vitesse.toFixed(1) + '/' + (P.C ? P.C.but.toFixed(1) : '-') + ' m/s', 'cap ' + v.cap.toFixed(0), 'tangage ' + v.tangage.toFixed(0), 'roulis ' + v.roulis.toFixed(0), 'gaz ' + P.j.gaz.toFixed(2) + '→' + ordres.gaz.toFixed(2),
            'frein ' + ordres.freins.toFixed(2), P.j.mode + ' ' + v.boite.rapport + (P.phase === 'rouler' ? '' : ' ' + P.phase), v.auSol + ' roues', 'eau ' + v.eau.profondeur.toFixed(2), M.ligne ? 'écart ' + M.ligne.d.toFixed(1) : '', 'passage ' + M.passage + '/' + M.passages.length, v.conseil || ''].join('  '));
        }
        if (o.chaque) o.chaque(M, v, P, S, t);
      }
      cpu = process.cpuUsage(cpu); r = M.resultat();
      B.etat = M.etat; B.duree = t; B.temps = r.temps; B.penalites = r.penalites; B.distance = r.distance; B.etoiles = r.etoiles; B.or = r.moniteur; B.stats = r.stats; B.objectifs = M.objectifs.map(function (o) { return { texte: o.texte, tenu: o.tenu }; });
      B.n = M.n; B.reprises = P.reprises; B.journal = P.journal; B.calcul = (cpu.user + cpu.system) / 1e6; B.fin = [v.x - S.x0, v.z - S.z0]; B.passages = M.passages.length; B.ligne = M.ligne ? M.ligne.long : 0;
      if (M.charge) B.charge = { n: Math.round(M.charge.n * 10) / 10, plein: M.charge.plein, sante: Math.round(M.charge.sante * 100) / 100 };
      if (M.adversaires.length) B.rivaux = M.adversaires.map(function (a) { return { nom: a.nom, arrive: Math.round(a.arrive * 10) / 10, avance: Math.round(a.C.s) }; });
      M.detruire(); if (o.garde) { B.M = M; B.S = S; B.v = v; }
      return B;
    });
  }
  function nom(id) { return typeof id === 'string' ? id : id.libre.parcours + ' (' + id.libre.vehicule + ')'; }
  function resume(B) {
    var n = B.n, l = [nom(B.id).padEnd(18) + (B.etat === 'gagne' ? 'réussie' : 'MANQUÉE'), B.temps.toFixed(1).padStart(6) + ' s', B.distance + ' m', 'étoiles ' + B.etoiles.join('') + (B.or ? ', or' : '')];
    if (B.penalites) l.push('pénalités ' + B.penalites); if (B.reprises) l.push('reprises ' + B.reprises);
    [['chocs', n.chocs], ['ventre', n.ventre], ['reculs', n.reculs], ['arrêts', n.arrets], ['portes touchées', n.portes], ['manquées', n.manquees], ['sorties de piste', n.hors], ['cales', n.cales], ['tonneaux', n.tonneaux], ['à-coups', n.accoups]].forEach(function (t) { if (t[1]) l.push(t[0] + ' ' + t[1]); });
    if (B.charge) l.push('il reste ' + B.charge.n + ' sur ' + B.charge.plein + ', en état ' + B.charge.sante); if (B.rivaux) l.push('place ' + n.place + ' (' + B.rivaux.map(function (r) { return r.nom + (r.arrive ? ' ' + r.arrive + ' s' : ' à ' + r.avance + ' m'); }).join(', ') + ')');
    if (B.sauts && B.sauts.length) l.push((B.sauts.length > 1 ? 'sauts ' : 'saut ') + B.sauts.map(function (s) { return s[1].toFixed(1) + ' m à ' + s[0] + ' m'; }).join(', '));
    l.push(B.vmax.toFixed(0) + ' km/h au plus ' + B.ouVmax, 'penche de ' + abs(B.penche).toFixed(0) + '° au plus ' + B.ouPenche, 'patine ' + n.patine.toFixed(1) + ' s', 'calcul ' + B.calcul.toFixed(1) + ' s');
    return l.join(', ');
  }

  /* ================================================================== vérifier sans rouler */

  /* la place d’une machine : ni tronc, ni mur, ni eau, ni pente folle ; rend ce qui gêne, ou rien */
  function place(S, F, x, z, cap, pente) {
    var s = sin(cap * RAD), c = cos(cap * RAD), E = F.essieux[1], V = F.voies[0], l = [], a, b, k;
    if (!S.dedans(x, z, 8)) return 'hors de la carte';
    for (k = -1; k <= 1; k++) if (S.troncs(x + s * E * k, z - c * E * k, F.gabarit.L / 2 + 0.12, l)) return 'un arbre dans la machine';
    for (k = -1; k <= 1; k++) if (QM.versMur(S, x + s * E * k, z - c * E * k, F.gabarit.L / 2 + 0.2) < 2) return 'un mur dans la machine';
    if (S.eau(x, z) - S.hauteur(x, z) > 0.4) return 'dans l’eau';
    a = Math.atan((S.base(x + s * E, z - c * E) - S.base(x - s * E, z + c * E)) / (2 * E)) / RAD; b = Math.atan((S.base(x + c * V, z + s * V) - S.base(x - c * V, z - s * V)) / (2 * V)) / RAD;
    if (abs(a) > pente || abs(b) > pente * 0.72) return 'pente de ' + a.toFixed(0) + '°, dévers de ' + b.toFixed(0) + '°';
    return '';
  }
  /* ce qui dépasse du terrain là où passe une roue, à e mètres à droite de la ligne */
  function pierre(S, o, e) { var c = cos(o.cap * RAD), s = sin(o.cap * RAD), k, r = 0, x, z; for (k = -0.12; k < 0.2; k += 0.12) { x = o.x + c * (e + k); z = o.z + s * (e + k); r = max(r, S.hauteur(x, z) - S.base(x, z)); } return r; }
  /* une porte de chicane : de combien le sol monte ou descend, de la ligne au piquet du dehors, trois mètres avant et trois mètres après */
  function talus(S, L, p) {
    var o = {}, r = 0, e = p.def.e, k, u, c, s, h;
    for (k = -3; k <= 3; k++) { L.en(p.s + k, o); S.fenetre.suivre(o.x, o.z, 1e9, 0, 0); c = cos(o.cap * RAD) * (e < 0 ? -1 : 1); s = sin(o.cap * RAD) * (e < 0 ? -1 : 1); h = S.hauteur(o.x, o.z); for (u = 0; u < abs(e) + p.largeur / 2 + 0.2; u += 0.25) r = max(r, abs(S.hauteur(o.x + c * u, o.z + s * u) - h)); }
    return r;
  }
  /* au sortir d’une chicane, la machine revient en travers sur la ligne : le pire ressaut d’une roue à l’autre (1,2 m), sur douze mètres, à deux mètres de part et d’autre */
  function ressaut(S, L, p) {
    var o = {}, r = 0, k, u, c, s;
    for (k = 0; k <= 12; k += 0.5) { L.en(p.s + k, o); S.fenetre.suivre(o.x, o.z, 1e9, 0, 0); c = cos(o.cap * RAD); s = sin(o.cap * RAD); for (u = -2.2; u < 1.1; u += 0.4) r = max(r, abs(S.base(o.x + c * (u + 1.2), o.z + s * (u + 1.2)) - S.base(o.x + c * u, o.z + s * u))); }
    return r;
  }
  /* le menu, lu à part : son registre remplacerait notre GG */
  function menu() {
    var vm = require('vm'), rien = function () { return null; }, bac = vm.createContext({ console: console, module: { exports: {} }, localStorage: { getItem: rien, setItem: rien, removeItem: rien } });
    [path.join(RACINE, 'js', 'games', 'registry.js'), MENU].forEach(function (f) { vm.runInContext(fs.readFileSync(f, 'utf8'), bac, { filename: f }); });
    return bac.module.exports;
  }
  /* les minutes annoncées par le menu : un joueur met à peu près deux fois le temps du conducteur, écrans compris */
  function minutes(t) { return borne(Math.round(t * 1.7 / 60 + 1), 2, 12); }
  function verifier(id, ailleurs) {
    var D = QM.DEFS[id], f = [], m = (ailleurs || menu()).MISSIONS.filter(function (x) { return x.id === id; })[0];
    function faute(t) { f.push(t); }
    if (!m) return Promise.resolve({ id: id, fautes: ['absente du menu'] });
    return mondeDe(id).then(function (S) {
      var F = QP.VEHICULES[D.vehicule], M = QM.creer(id, S, { ms: 1e9 }), L = M.ligne, i, p, q, l = [], o = {}, avant = -9, t, sol = QM.sol(id) || {};
      if (m.carte !== D.carte || m.vehicule !== D.vehicule || m.ciel !== (D.ciel || 'beau')) faute('carte, machine ou ciel : le menu dit ' + [m.carte, m.vehicule, m.ciel].join(', '));
      if (abs(m.ici[0] - M.depart.x + S.x0) + abs(m.ici[1] - M.depart.z + S.z0) > 6) faute('le menu la place en ' + m.ici.join(' ; ') + ', elle part de ' + (M.depart.x - S.x0).toFixed(0) + ' ; ' + (M.depart.z - S.z0).toFixed(0));
      M.objectifs.forEach(function (b, k) { if (m.objectifs[k] !== b.texte) faute('objectif ' + (k + 1) + ' : « ' + m.objectifs[k] + ' » au menu, « ' + b.texte + ' » ici'); });
      if (D.autre && (m.avec || []).indexOf(D.autre.id) < 0) faute('le menu ne charge pas ' + D.autre.id);
      if (!QM.TEMPS[id]) faute('pas de temps : recaler'); else if (abs(m.minutes - minutes(QM.TEMPS[id])) > 1) faute('le menu annonce ' + m.minutes + ' min pour ' + QM.TEMPS[id] + ' s de conduite');
      if ((t = place(S, F, M.depart.x, M.depart.z, M.depart.cap, 20))) faute('départ : ' + t);
      M.autres.forEach(function (a) { if ((t = place(S, QP.VEHICULES[a.id], a.x, a.z, a.cap, 20))) faute(a.nom + ' : ' + t); if (sqrt((a.x - M.depart.x) * (a.x - M.depart.x) + (a.z - M.depart.z) * (a.z - M.depart.z)) < 2.4) faute(a.nom + ' touche le départ'); });
      for (i = 0; L && i < L.n; i += 2) if (!S.dedans(L.x[i], L.z[i], 6)) { faute('la ligne sort de la carte à ' + i + ' m'); break; }
      for (i = 0, t = ''; L && i < L.n; i++) {                                 /* la ligne elle-même : de quoi passer, avec un peu de marge */
        q = QM.versMur(S, L.x[i], L.z[i], F.gabarit.L / 2 + 0.35) < 2 ? 'un mur' : S.troncs(L.x[i], L.z[i], F.gabarit.L / 2 + 0.2, l) ? 'un arbre' : '';
        if (q && q !== t) faute(q + ' frôle la ligne à ' + i + ' m, (' + (L.x[i] - S.x0).toFixed(1) + ' ; ' + (L.z[i] - S.z0).toFixed(1) + ')'); t = q;
      }
      if (L && S.ponts && S.ponts.length && !D.pont) for (i = 1; i < L.n; i++) {      /* de la route au tablier, à moins d’un mètre et demi près : elle passe dessus */
        q = S.hauteur(L.x[i], L.z[i], 1e9); if (q - S.hauteur(L.x[i], L.z[i]) > 0.3 && q - S.hauteur(L.x[i - 1], L.z[i - 1]) < 1.5) { faute('la ligne monte sur un pont à ' + i + ' m : il faut « pont: true », sinon ses portes sont dans la rivière'); break; }
      }
      if (L && D.genre === 'ecole' && !D.objets && L.long < 300) for (i = 1, t = -9; i < L.n; i++) {      /* à l’école, pas de grosse pierre sous une roue : la leçon est ailleurs */
        L.en(i, o); S.fenetre.suivre(o.x, o.z, 1e9, 0, 0); q = max(pierre(S, o, F.voies[0]), pierre(S, o, -F.voies[0]));
        if (q > F.garde * 1.1 && i > t + 2) { t = i; faute('une pierre de ' + (q * 100).toFixed(0) + ' cm sous une roue à ' + i + ' m, (' + (o.x - S.x0).toFixed(1) + ' ; ' + (o.z - S.z0).toFixed(1) + ')'); }
      }
      for (i = 0; L && i + 8 < L.n; i++) if (abs(cap180(L.cap[i + 8] - L.cap[i])) > 150) { faute('la ligne fait demi-tour à ' + i + ' m, (' + (L.x[i] - S.x0).toFixed(0) + ' ; ' + (L.z[i] - S.z0).toFixed(0) + ') : un point accroché à la mauvaise piste ?'); i += 12; }
      for (i = 0; i < M.passages.length; i++) {
        p = M.passages[i]; q = 'passage ' + (i + 1) + ' (' + (p.x - S.x0).toFixed(0) + ' ; ' + (p.z - S.z0).toFixed(0) + ') : ';
        if (L) { L.proche(p.x, p.z, p.s, 3, 3); if (L.d > 1.5 + abs(p.def.e || 0)) faute(q + 'à ' + L.d.toFixed(1) + ' m de la ligne'); if (p.s < avant + 3) faute(q + 'trop près du précédent'); avant = p.s; }
        if (p.def.p && !p.def.la && abs(p.def.p[0] + S.x0 - p.x) + abs(p.def.p[1] + S.z0 - p.z) > 6) faute(q + 'demandé en ' + p.def.p.join(' ; ') + ', loin de la ligne');
        if (S.eau(p.x, p.z) - S.hauteur(p.x, p.z) > 0.75) faute(q + 'dans l’eau profonde');
        if (S.troncs(p.x, p.z, 0.75, l)) faute(q + 'un arbre au milieu'); if (QM.versMur(S, p.x, p.z, 0.8) < 2) faute(q + 'un mur au milieu');
        if (p.genre === 'porte') {
          if (p.largeur < F.gabarit.L + 0.9) faute(q + 'large de ' + p.largeur.toFixed(1) + ' m pour une machine de ' + F.gabarit.L);
          if (p.def.chicane && (t = talus(S, L, p)) > 0.105 * (abs(p.def.e) + p.largeur / 2)) faute(q + 'cette chicane envoie dans le talus : ' + (100 * t).toFixed(0) + ' cm d’écart de la ligne au piquet du dehors');      /* dix pour cent : trente centimètres sur trois mètres */
          if (p.def.chicane && abs(p.def.e) < p.largeur / 2 + 0.18) faute(q + 'cette chicane se prend tout droit, sans tourner le guidon');
          if (p.def.chicane && !((M.passages[i + 1] || { def: 0 }).def.chicane > p.def.chicane) && (t = ressaut(S, L, p)) > 0.3) faute(q + 'cette chicane finit devant un ressaut de ' + (100 * t).toFixed(0) + ' cm');
          [p.a, p.b].forEach(function (a, k) { t = S.troncs(a.x, a.z, 0.12, l) ? 'dans un arbre' : QM.versMur(S, a.x, a.z, 0.1) < 2 ? 'dans un mur' : S.eau(a.x, a.z) - a.y > 0.8 ? 'dans l’eau profonde' : abs(a.y - p.y) > 0.62 * p.largeur ? 'à ' + (a.y - p.y).toFixed(1) + ' m de hauteur' : ''; if (t) faute(q + 'piquet ' + (k ? 'droit' : 'gauche') + ' ' + t); });
        }
        if ((t = place(S, F, p.reprise.x, p.reprise.z, p.reprise.cap, D.genre === 'franchir' || D.genre === 'trial' ? 38 : 30))) faute(q + 'reprise, ' + t);
      }
      (sol.bourbiers || []).forEach(function (b, k) { var s = L.proche(b.x, b.z, 0, 0, 1e9); L.en(s, o); if (L.d > 0.8 || min(abs(cap180(o.cap - b.cap)), 180 - abs(cap180(o.cap - b.cap))) > 14) faute('bourbier ' + (k + 1) + ' : à ' + L.d.toFixed(1) + ' m de la ligne, tourné de ' + cap180(o.cap - b.cap).toFixed(0) + '°, qui passe en ' + (o.x - S.x0).toFixed(1) + ' ; ' + (o.z - S.z0).toFixed(1) + ', cap ' + o.cap.toFixed(0)); });
      M.etapes.forEach(function (e) { if (e.texte.length > 58) faute('étape trop longue pour la fiche (' + e.texte.length + ' signes) : ' + e.texte); });
      M.detruire(); if (S.objets.filter(function (o) { return o; }).length) faute('elle laisse des objets derrière elle');
      return { id: id, fautes: f, passages: M.passages.length, ligne: L ? L.long : 0, menu: m };
    });
  }

  /* ================================================================== recaler : les temps, et ce qui en découle au menu */

  function table(nom, T) {
    var l = [], li = '';
    Object.keys(QM.DEFS).forEach(function (id) { if (!T[id]) return; var t = (/-/.test(id) ? '\'' + id + '\'' : id) + ': ' + T[id]; if (li.length + t.length > 150) { l.push(li + ','); li = ''; } li += (li ? ', ' : '') + t; }); if (li) l.push(li);
    return '  ' + nom + ' = {' + (l.length ? '\n    ' + l.join('\n    ') + '\n  ' : '') + '};\n';
  }
  function ecrireTemps(T, O) {
    var s = fs.readFileSync(SRC, 'utf8'), a = s.indexOf('  TEMPS = {'), b = s.indexOf('/* FIN DES TEMPS */');
    if (a < 0 || b < a) throw new Error('la table des temps est introuvable');
    fs.writeFileSync(SRC, s.slice(0, a) + table('TEMPS', T) + table('ORS', O) + '  ' + s.slice(b));
  }
  /* change des arguments de mission(…) dans js/games/quad.js, sans toucher au reste : {rang: texte JavaScript} */
  function ecrireMenu(source, id, neufs) {
    var k = source.search(new RegExp('mission\\(\'[a-z]+\', \'' + id + '\',')), i = k + 8, d = i, rang = 0, p = 0, args = [], c;
    if (k < 0) throw new Error(id + ' : introuvable au menu');
    for (;; i++) {
      c = source[i];
      if (c === '\'') { for (i++; source[i] !== '\''; i++) if (source[i] === '\\') i++; }
      else if (c === '{' || c === '[' || c === '(') p++; else if (p && (c === '}' || c === ']' || c === ')')) p--;
      else if (!p && (c === ',' || c === ')')) { args[rang++] = [d, i]; d = i + 1; if (c === ')') break; }
    }
    Object.keys(neufs).map(Number).sort(function (a, b) { return b - a; }).forEach(function (r) { var a = args[r], t = source.slice(a[0], a[1]), g = /^\s*/.exec(t)[0]; source = source.slice(0, a[0]) + g + neufs[r] + source.slice(a[1]); });
    return source;
  }
  function litteral(t) { return t === 'Aucune faute' ? 'ZERO' : t === 'Cinq fautes au plus' ? 'CINQ' : '\'' + t.replace(/\u00a0/g, '\\u00a0') + '\''; }
  function recalerMenu(ids) {
    var l = [], f = Promise.resolve();
    ids.forEach(function (id) {
      f = f.then(function () { return mondeDe(id); }).then(function (S) {
        var M = QM.creer(id, S, { ms: 1e9 }), D = QM.DEFS[id], n = { 8: String(Math.round(M.depart.x - S.x0)), 9: String(Math.round(M.depart.z - S.z0)), 12: litteral(QM.texteBut(id, D.buts[0])), 13: litteral(QM.texteBut(id, D.buts[1])) };
        if (QM.TEMPS[id]) n[10] = String(minutes(QM.TEMPS[id])); l.push([id, n]); M.detruire();
      });
    });
    /* lu et écrit d’un seul geste : pendant que l’on roulait, quelqu’un d’autre a pu y toucher */
    return f.then(function () { var avant = fs.readFileSync(MENU, 'utf8'), s = l.reduce(function (s, q) { return ecrireMenu(s, q[0], q[1]); }, avant); if (s !== avant) fs.writeFileSync(MENU, s); return s !== avant; });
  }

  /* ================================================================== la voie la plus sage */

  /*
   * Pose la machine à blanc tous les demi-mètres, dans seize directions (quatre roues, ventre, dévers, troncs, murs, eau), et cherche le chemin qui coûte le moins
   * d’un point au suivant. o : {m: montée, d: dévers, n: descente permis (°), marge (m) autour des points, pas (m)}. Rend {l: [[x, z]…], cout, pire}.
   */
  function voie(S, F, points, o) {
    var G = 0.5, q = 0.25, X0 = 1e9, Z0 = 1e9, X1 = -1e9, Z1 = -1e9, DIR = [[0, -2], [1, -2], [2, -2], [2, -1], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [-1, 2], [-2, 2], [-2, 1], [-2, 0], [-2, -1], [-2, -2], [-1, -2]], E = F.essieux[1], V = F.voies[0], TR = [], MU = [], so = {}, i, j, ti, tj, T = 40;
    var mo = nb(o.m, 24), de = nb(o.d, 22), des = nb(o.n, 34), marge = nb(o.marge, 12), R = [], total = 0, depart = -1;
    points.forEach(function (p) { X0 = min(X0, p[0]); Z0 = min(Z0, p[1]); X1 = max(X1, p[0]); Z1 = max(Z1, p[1]); }); X0 -= marge; Z0 -= marge; X1 += marge; Z1 += marge;
    var nx = Math.ceil((X1 - X0) / G) + 1, nz = Math.ceil((Z1 - Z0) / G) + 1, hx = Math.ceil((X1 - X0 + 6) / q), hz = Math.ceil((Z1 - Z0 + 6) / q), H = new Float32Array(hx * hz), N = new Uint8Array(hx * hz), n = nx * nz * 16, CO = new Float32Array(n).fill(-1);
    for (tj = 0; tj * T < hz * q; tj++) for (ti = 0; ti * T < hx * q; ti++) {
      S.fenetre.suivre(X0 - 3 + (ti + 0.5) * T, Z0 - 3 + (tj + 0.5) * T, 1e9, 0, 0);
      for (j = Math.floor(tj * T / q); j < min(hz, (tj + 1) * T / q); j++) for (i = Math.floor(ti * T / q); i < min(hx, (ti + 1) * T / q); i++) { S.sonde(X0 - 3 + i * q, Z0 - 3 + j * q, so); H[j * hx + i] = so.h; N[j * hx + i] = so.t; }
    }
    function nb(v, d) { return typeof v === 'number' && v === v ? v : d; }
    function h(x, z) { x = borne((x - X0 + 3) / q, 0, hx - 1.01); z = borne((z - Z0 + 3) / q, 0, hz - 1.01); var i = Math.floor(x), j = Math.floor(z), k = j * hx + i; x -= i; z -= j; return (H[k] * (1 - x) + H[k + 1] * x) * (1 - z) + (H[k + hx] * (1 - x) + H[k + hx + 1] * x) * z; }
    function pneu(x, z) { var a = h(x, z), b = h(x + 0.14, z), c = h(x - 0.14, z), d = h(x, z + 0.14), e = h(x, z - 0.14); return 0.5 * max(a, b, c, d, e) + 0.1 * (a + b + c + d + e); }
    function pose(x, z, u, w) {                                              /* ce que coûte la machine posée là, tournée ainsi ; 1e9 : interdit */
      var r = 1, a0, a1, a2, a3, p, v, y, t, e, b, m, g;
      if (!S.dedans(x, z, 8) || S.troncs(x, z, F.gabarit.L / 2 + 0.35, TR) || S.troncs(x + u * E, z + w * E, F.gabarit.L / 2 + 0.3, TR) || QM.versMur(S, x, z, 1.1) < 2) return 1e9;
      a0 = pneu(x + u * E + w * V, z + w * E - u * V); a1 = pneu(x + u * E - w * V, z + w * E + u * V); a2 = pneu(x - u * E + w * V, z - w * E - u * V); a3 = pneu(x - u * E - w * V, z - w * E + u * V);
      p = Math.atan((a0 + a1 - a2 - a3) / 4 / E) / RAD; v = Math.atan((a0 + a2 - a1 - a3) / 4 / V) / RAD; y = (a0 + a1 + a2 + a3) / 4; t = abs(a0 + a3 - a1 - a2) / 2;      /* tangage, dévers, croisement */
      g = N[borne(Math.round((z - Z0 + 3) / q), 0, hz - 1) * hx + borne(Math.round((x - X0 + 3) / q), 0, hx - 1)]; m = mo * (g === 5 || g === 7 || g === 8 || g === 9 ? 0.8 : g < 2 || g === 11 ? 1.15 : 1);
      if (p > m || -p > des || abs(v) > de || S.eau(x, z) - y > 0.45) return 1e9;
      r += 3 * Math.pow(max(0, p - 4) / m, 2) + 1.5 * Math.pow(max(0, -p - 6) / des, 2) + 6 * Math.pow(max(0, abs(v) - 3) / de, 2) + 3 * Math.pow(t / 0.35, 2) + (g === 13 ? 4 : 0) + 2 * max(0, S.eau(x, z) - y - 0.05);
      for (b = -1; b <= 1; b += 2) for (e = -1; e <= 1; e += 2) {            /* la marche que chaque roue trouve devant elle : un rayon au plus */
        a0 = x + u * E * e + w * V * b; a1 = z + w * E * e - u * V * b; a2 = h(a0 + u * 0.35, a1 + w * 0.35) - h(a0 - u * 0.05, a1 - w * 0.05); a2 = max(a2, -0.6 * a2);
        if (a2 > F.rayon[0] * 1.5) return 1e9; r += 8 * Math.pow(max(0, a2 - 0.12) / F.rayon[0], 2);
      }
      for (e = -3; e <= 3; e++) for (b = -1; b <= 1; b++) { a0 = e / 3 * (E - 0.1); a1 = b * V * 0.62; a2 = h(x + u * a0 - w * a1, z + w * a0 + u * a1) - (y + Math.tan(p * RAD) * a0 - Math.tan(v * RAD) * a1 + F.garde - 0.06); if (a2 > 0) r += 4 + 60 * a2; }      /* le ventre */
      return r;
    }
    function noeud(c) {                                                      /* la pose d'un point de la grille, et celle d'un demi-pas plus tôt */
      if (CO[c] >= 0) return CO[c];
      var D = DIR[c & 15], l = sqrt(D[0] * D[0] + D[1] * D[1]), x = X0 + ((c >> 4) % nx) * G, z = Z0 + ((c >> 4) / nx | 0) * G, a = pose(x, z, D[0] / l, D[1] / l), b = a > 1e8 ? a : pose(x - D[0] * G / 2, z - D[1] * G / 2, D[0] / l, D[1] / l);
      return CO[c] = b > 1e8 ? 1e9 : (a + b) / 2;
    }
    points.slice(1).forEach(function (but, seg) {
      var C = new Float64Array(n).fill(1e18), A = new Int32Array(n).fill(-1), tas = [], c, d, i, j, k, r, e, t, x, fin = -1, bi = (but[0] - X0) / G, bj = (but[1] - Z0) / G, pres = seg === points.length - 2 ? 2 : 16, l = [];
      function pousse(cout, c) { var i = tas.length, p; tas.push([cout, c]); while (i > 0 && tas[p = (i - 1) >> 1][0] > tas[i][0]) { t = tas[p]; tas[p] = tas[i]; tas[i] = t; i = p; } }
      function tire() { var r = tas[0], x = tas.pop(), i = 0, l; if (tas.length) { tas[0] = x; for (;;) { l = 2 * i + 1; if (l >= tas.length) break; if (l + 1 < tas.length && tas[l + 1][0] < tas[l][0]) l++; if (tas[l][0] >= tas[i][0]) break; t = tas[l]; tas[l] = tas[i]; tas[i] = t; i = l; } } return r; }
      if (depart >= 0) { C[depart] = 0; pousse(0, depart); } else for (d = 0; d < 16; d++) { c = (Math.round((points[seg][1] - Z0) / G) * nx + Math.round((points[seg][0] - X0) / G)) * 16 + d; C[c] = 0; pousse(0, c); }
      while (tas.length) {
        e = tire(); c = e[1]; if (e[0] > C[c] + 1e-9) continue; i = (c >> 4) % nx; j = (c >> 4) / nx | 0; if ((i - bi) * (i - bi) + (j - bj) * (j - bj) <= pres) { fin = c; break; }
        for (k = -1; k <= 1; k++) { d = (c & 15) + k & 15; x = i + DIR[d][0]; t = j + DIR[d][1]; if (x < 0 || t < 0 || x >= nx || t >= nz) continue; t = (t * nx + x) * 16 + d; r = noeud(t); if (r > 1e8) continue; r = C[c] + (r + (k ? 0.45 : 0)) * G * sqrt(DIR[d][0] * DIR[d][0] + DIR[d][1] * DIR[d][1]); if (r < C[t]) { C[t] = r; A[t] = c; x = t; pousse(r, x); } }
      }
      if (fin < 0) { console.log('   pas de voie vers ' + (but[0] - S.x0) + ' ; ' + (but[1] - S.z0)); return; }
      total += C[fin]; for (c = fin; c >= 0; c = A[c]) l.unshift([X0 + ((c >> 4) % nx) * G, Z0 + ((c >> 4) / nx | 0) * G, noeud(c)]); if (R.length) l.shift(); R = R.concat(l); depart = fin;
    });
    return { l: R, cout: total };
  }
  function dessinerVoie(S, r, pas) {
    var s = 0, avant = -99, l = r.l, i, t = [], pire = 0;
    for (i = 0; i < l.length; i++) { if (i) s += sqrt((l[i][0] - l[i - 1][0]) * (l[i][0] - l[i - 1][0]) + (l[i][1] - l[i - 1][1]) * (l[i][1] - l[i - 1][1])); if (l[i][2] < 1e8) pire = max(pire, l[i][2]); if (s - avant >= pas || i === l.length - 1) { t.push(+(l[i][0] - S.x0).toFixed(1) + ',' + +(l[i][1] - S.z0).toFixed(1)); avant = s; } }
    return { texte: '\'' + t.join(' ') + '\'', long: s, pire: pire };
  }

  /* ================================================================== en ligne de commande */

  /* joue ces missions dans plusieurs processus à la fois ; chacun rend ses bilans en JSON */
  function repartir(ids, n, options, recu) {
    var cp = require('child_process'), lots = [], i, D, tri = ids.slice().sort(function (a, b) { return (QM.TEMPS[b] || 100) - (QM.TEMPS[a] || 100); }), file = tri, faits = [];
    if (n < 2) return ids.reduce(function (p, id) { return p.then(function () { return jouer(id, options); }).then(function (B) { faits.push(B); if (recu) recu(B); }); }, Promise.resolve()).then(function () { return faits; });
    /* les lots : une carte à la fois autant que possible (la décoder coûte une seconde), et des durées égales */
    for (i = 0; i < n; i++) lots.push({ ids: [], t: 0 });
    file.sort(function (a, b) { a = QM.DEFS[a].carte; b = QM.DEFS[b].carte; return a < b ? -1 : a > b ? 1 : 0; }).forEach(function (id) { D = lots.reduce(function (m, l) { return l.t < m.t ? l : m; }); D.ids.push(id); D.t += QM.TEMPS[id] || 100; });
    return Promise.all(lots.filter(function (l) { return l.ids.length; }).map(function (l) {
      return new Promise(function (oui, non) {
        var q = cp.spawn(process.execPath, [__filename, 'jouer', '--json'].concat(l.ids, options.duree ? ['-d' + options.duree] : [], options.niveau ? ['-n' + options.niveau] : [], options.ecart ? ['-e' + options.ecart] : [], options.vehicule ? ['-v', options.vehicule] : [], options.aide ? ['-a' + options.aide] : [], options.vif ? ['--vif'] : []), { env: process.env, stdio: ['ignore', 'pipe', 'inherit'] }), reste = '';
        q.stdout.on('data', function (d) { reste += d; var t = reste.split('\n'); reste = t.pop(); t.forEach(function (x) { if (x[0] === '{') { x = JSON.parse(x); faits.push(x); if (recu) recu(x); } }); });
        q.on('close', function (c) { if (c) non(new Error('un processus s’est arrêté : ' + l.ids.join(', '))); else oui(); });
      });
    })).then(function () { return faits; });
  }
  function raconte(B, complet) {
    console.log(resume(B)); B.objectifs.forEach(function (o, i) { if (i) console.log('      ' + (o.tenu ? '+ ' : '- ') + o.texte); }); if (complet || B.etat !== 'gagne') B.journal.slice(complet ? 0 : -6).forEach(function (t) { console.log('      ' + t); });
  }

  /* le temps d’or : celui du conducteur vif, et de quoi rater un virage. Mais une demi-seconde de moins, toujours, que lui-même quand il ménage la machine : au treuil, où c’est surtout le câble qui prend son temps, qui se promenait l’aurait eu */
  var MARGE = 1.08;
  /* il est arrivé, mais est-ce bien raisonnable ? VERSE : l’angle où chaque machine se couche, sur un plan (tests/test_quad_physique.js) */
  var VERSE = { grillon: 32, sanglier: 35, sauterelle: 37, tarasque: 46 };
  function aRegarder(B) {
    var l = [], q = VERSE[QM.DEFS[B.id] ? QM.DEFS[B.id].vehicule : ''] || 35;
    if (B.etat !== 'gagne') l.push('n’arrive pas au bout'); if (B.reprises) l.push(B.reprises + (B.reprises > 1 ? ' reprises' : ' reprise')); if (B.etoiles.join('') !== '111') l.push('étoiles ' + B.etoiles.join(''));
    if (abs(B.penche) > 0.9 * q) l.push('penche de ' + abs(B.penche).toFixed(0) + '° ' + B.ouPenche + ' (elle verse à ' + q + '°)');
    return l;
  }

  module.exports = { PiloteQuad: PiloteQuad, GESTES: GESTES, QM: QM, QP: QP, QS: QS, HUMIDE: HUMIDE, carte: carte, monde: monde, mondeDe: mondeDe, formes: formes, jouer: jouer, resume: resume, aRegarder: aRegarder, verifier: verifier, place: place, menu: menu, minutes: minutes, voie: voie, repartir: repartir };
  if (require.main !== module) return;

  var A = process.argv.slice(2), quoi = A.shift() || 'verifier', opt = {}, ids = [], json = false, proc = 1, attend = '';
  A.forEach(function (x) {
    if (attend) { opt[attend] = attend === 'vehicule' ? x : +x; attend = ''; }
    else if (x === '--json') json = true; else if (x === '--vif') opt.vif = true; else if (x === '-b') opt.dit = function (t) { console.log('      ' + t); };
    else if (/^-t/.test(x)) { opt.releve = +x.slice(2) || 1; opt.dit = opt.dit || function (t) { console.log('      ' + t); }; }
    else if (/^-n[\d.]/.test(x)) opt.niveau = +x.slice(2); else if (/^-e-?[\d.]/.test(x)) opt.ecart = +x.slice(2); else if (/^-d\d/.test(x)) opt.duree = +x.slice(2); else if (/^-p\d/.test(x)) proc = +x.slice(2); else if (/^-a\w/.test(x)) opt.aide = x.slice(2);
    else if (x === '-v') attend = 'vehicule'; else if (/^-v/.test(x)) opt.vehicule = x.slice(2); else ids.push(x);
  });
  function toutes() { var l = ids.length ? ids : Object.keys(QM.DEFS); l.forEach(function (id) { if (!QM.DEFS[id]) { console.error('mission inconnue : ' + id); process.exit(1); } }); return l; }
  function controle(l) {
    var ailleurs = menu(), n = 0;
    return l.reduce(function (p, id) { return p.then(function () { return verifier(id, ailleurs); }).then(function (r) { n += r.fautes.length; console.log((r.fautes.length ? 'À VOIR  ' : 'bon     ') + id.padEnd(18) + (r.ligne ? r.ligne.toFixed(0).padStart(5) + ' m, ' + r.passages + ' passages' : '')); r.fautes.forEach(function (t) { console.log('          ' + t); }); }); }, Promise.resolve()).then(function () { return n; });
  }
  var suite;
  if (quoi === 'verifier') suite = controle(toutes()).then(function (n) { console.log(n ? n + ' point(s) à voir' : 'tout est en place'); process.exitCode = n ? 1 : 0; });
  else if (quoi === 'jouer') suite = repartir(toutes(), proc, opt, function (B) { if (json) { delete B.M; console.log(JSON.stringify(B)); } else raconte(B, false); }).then(function (l) { process.exitCode = l.every(function (B) { return B.etat === 'gagne'; }) || json ? 0 : 1; });
  else if (quoi === 'menu') suite = recalerMenu(toutes()).then(function (m) { console.log(m ? 'menu mis à jour' : 'menu inchangé'); });
  else if (quoi === 'recaler') suite = repartir(toutes(), proc, opt, function (B) { raconte(B, false); }).then(function (l) {
    /* puis le même, vif : là où le temps compte, c’est lui qui fixe l’or. Il y laisse la deuxième étoile, ou une porte ? Alors son temps ne vaut rien : c’est « vif » qu’il faut baisser */
    var c = toutes().filter(function (id) { return QM.chronometre(QM.DEFS[id]); }); if (c.length) console.log('et le bon joueur, pour l’or :');
    return (c.length ? repartir(c, proc, { vif: true, duree: opt.duree }, function (B) { raconte(B, false); }) : Promise.resolve([])).then(function (v) { return [l, v]; });
  }).then(function (l) {
    var T = {}, O = {}, k, rates = [], change = [], vus = []; for (k in QM.TEMPS) T[k] = QM.TEMPS[k]; for (k in QM.ORS) O[k] = QM.ORS[k];
    l[0].forEach(function (B) { var t = Math.round(B.temps * 10) / 10, q = aRegarder(B); if (q.length) vus.push(B.id + ' : ' + q.join(', ')); if (B.etat !== 'gagne') { rates.push(B.id); return; } if (!T[B.id] || abs(T[B.id] - t) > 0.05) change.push(B.id + ' ' + (T[B.id] || '–') + ' → ' + t); T[B.id] = t; });
    l[1].forEach(function (B) { var t = Math.round(min(B.temps * MARGE, QM.DEFS[B.id].genre === 'chrono' ? 1e9 : (T[B.id] || 1e9) - 0.5) * 10) / 10; if (B.etat !== 'gagne' || !B.etoiles[1] || B.n.manquees) { rates.push(B.id); vus.push(B.id + ', vif : ' + (aRegarder(B).join(', ') || 'une porte manquée')); return; } if (!O[B.id] || abs(O[B.id] - t) > 0.05) change.push('or de ' + B.id + ' ' + (O[B.id] || '–') + ' → ' + t); O[B.id] = t; });
    ecrireTemps(T, O); for (k in T) QM.TEMPS[k] = T[k]; for (k in O) QM.ORS[k] = O[k];
    return recalerMenu(toutes()).then(function (m) { console.log(change.length ? 'temps changés : ' + change.join(' ; ') : 'temps inchangés'); console.log(m ? 'menu mis à jour' : 'menu inchangé'); vus.forEach(function (t) { console.log('À REGARDER  ' + t); }); return controle(toutes()); }).then(function (n) { process.exitCode = n || rates.length ? 1 : 0; });
  });
  else if (quoi === 'voie') {
    var o = {}, D = QM.DEFS[ids[0]]; ids = ids.filter(function (x) { var t = /^([mdn]|marge|pas)=(-?[\d.]+)$/.exec(x); if (t) o[t[1]] = +t[2]; return !t; });
    suite = (D ? mondeDe(D.id) : monde(ids[0])).then(function (S) {
      var M = D ? QM.creer(D.id, S, { ms: 1e9 }) : null, F = QP.VEHICULES[D ? D.vehicule : ids[1]], l = D ? D.ligne.filter(function (q) { return typeof q === 'string'; }) : [ids[2]];
      if (!l.length) console.log('cette mission ne quitte pas les pistes');
      l.forEach(function (t) { var p = t.trim().split(/\s+/).map(function (t) { t = t.split(','); return [S.x0 + +t[0], S.z0 + +t[1]]; }), r, d; if (D) p = p.filter(function (q, i) { return !i || i === p.length - 1 || i % 4 === 0; }); if (o.marge === undefined) o.marge = D ? 5 : 12; r = voie(S, F, p, o); if (!r.l.length) return; d = dessinerVoie(S, r, o.pas || 4); console.log(d.long.toFixed(0) + ' m, coût moyen ' + (r.cout / d.long).toFixed(1) + ', au pire ' + d.pire.toFixed(1) + '\n' + d.texte); });
      if (M) M.detruire();
    });
  } else { console.error('verifier, jouer, recaler ou voie ?'); process.exit(1); }
  suite.catch(function (e) { console.error(e); process.exit(1); });
})(typeof self !== 'undefined' ? self : globalThis);
