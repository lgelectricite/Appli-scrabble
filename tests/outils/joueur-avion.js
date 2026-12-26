/*
 * Ciel d’Azur : des joueurs d’essai, un débutant et un joueur moyen, téléphone en main. Le pilote d’essai (pilote-avion.js) sait tout et ne
 * tremble pas : il prouve qu’une mission se finit. Ceux-ci disent si quelqu’un la finit. Ils ne connaissent que ce que montre l’écran (le cadre
 * ou la flèche du but, sa distance, le bandeau de conseil, l’alarme, la consigne, la piste devant eux, les chiffres du bas), un peu en retard et
 * un peu faux ; leur main se trompe, tremble et dérive, et l’ordre passe par le vrai capteur (js/sim/inclinaison.js).
 *
 *   var J = require('./outils/joueur-avion.js');              (dans une page : window.JoueurAvion)
 *   var j = J.creer(P, monde, { inclinaison: GG.sim.inclinaison, profil: 'enfant'|'debutant'|'moyen'|'bon', graine }) ; k = j(dt) ; P.pas(dt, k)
 *
 * Le débutant vole vers le cadre et fait ce que dit le bandeau, rien d’autre : ni vitesse d’approche, ni rayon de virage, ni procédure. Quand il tourne
 * en rond autour d’un but depuis un tour et demi, il s’en éloigne un peu, comme tout le monde. Le joueur moyen a fini l’école : il règle sa vitesse,
 * entre dans les anneaux par l’axe, s’aligne de loin. Le bon fait la même chose, d’une main plus sûre, et ne perd pas de temps.
 *
 * Ce qu’ils ne savent pas faire : la voltige (9, 23), et ce que seule la radio demande (la sortie des mouettes, 29, l’essai des quatre moteurs, 30). Une mission
 * qu’ils ratent là ne prouve rien. Et personne n’a mesuré de vrais débutants : les mains sont celles de tests/outils/pilote-voiture.js (un peu plus lentes
 * chez le moyen et le bon), la tête qui lit lentement est une hypothèse. Ils servent à comparer deux versions d’une mission, pas à prédire un pourcentage.
 */
(function (root) {
  'use strict';
  var RAD = Math.PI / 180, DEG = 180 / Math.PI;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function ecart(d) { return ((d % 360) + 540) % 360 - 180; }
  function capVers(dx, dz) { return Math.atan2(dx, -dz) * DEG; }
  function hyp(x, z) { return Math.sqrt(x * x + z * z); }
  function hasard(graine) {
    var a = graine >>> 0, f;
    f = function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    f.g = function () { var s = 0, i; for (i = 0; i < 6; i++) s += f(); return (s - 3) * Math.SQRT2; };          /* à peu près gaussien, variance 1 */
    return f;
  }

  /*
   * La main (mêmes grandeurs que tests/outils/pilote-voiture.js) :
   * retard   s entre ce qui se passe et ce qu’il en comprend       decide   s entre deux décisions
   * erreur   il connaît la course du téléphone à tant près         main     Hz, vivacité du geste
   * tremble  degrés, à 9 Hz ; hesite : degrés, errance lente ; fatigue : degrés, dérive du neutre en un quart de minute
   * limite   part de la course qu’il ose
   * La tête :
   * lit      s, le temps de lire un conseil et de trouver la commande (tiré une fois par joueur ; un conseil déjà vu se lit en deux tiers du temps)
   * voit     degrés, erreur sur l’endroit où il va                 vire     s, en combien de temps il veut ramener le cadre devant lui
   * devant   s, jusqu’où il regarde ce qui monte devant lui : la colline (de jour comme de nuit) et, si le monde a un décor (monde.obstacle), l’immeuble ou le bateau
   * savoir   0 : le cadre et le bandeau ; 1 : la vitesse, l’axe, l’entrée des virages
   */
  var PROFILS = {
    enfant: { retard: 0.32, decide: 0.25, erreur: 0.28, main: 1.1, tremble: 0.25, hesite: 1.6, fatigue: 2.0, limite: 0.85, lit: [1.8, 3.6], voit: 2.2, vire: 5.5, devant: 5, savoir: 0 },
    debutant: { retard: 0.27, decide: 0.20, erreur: 0.20, main: 1.4, tremble: 0.12, hesite: 0.9, fatigue: 1.2, limite: 0.80, lit: [1.2, 2.8], voit: 1.5, vire: 5, devant: 6.5, savoir: 0 },
    moyen: { retard: 0.24, decide: 0.12, erreur: 0.14, main: 1.7, tremble: 0.10, hesite: 0.6, fatigue: 0.9, limite: 0.90, lit: [0.8, 1.6], voit: 0.8, vire: 4.5, devant: 9, savoir: 0.6 },
    bon: { retard: 0.18, decide: 0.08, erreur: 0.07, main: 2.2, tremble: 0.07, hesite: 0.3, fatigue: 0.5, limite: 1, lit: [0.5, 0.9], voit: 0.4, vire: 4, devant: 12, savoir: 1 }
  };

  /* ================================================================== la main, le téléphone, le capteur */

  function croix(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function tourne(v, k, a) {
    var c = Math.cos(a), s = Math.sin(a), x = croix(k, v), d = (k[0] * v[0] + k[1] * v[1] + k[2] * v[2]) * (1 - c);
    return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
  }
  /* une tenue (A : 0 dressé, 90 à plat ; travers ; axe du volant), puis (roulis, cabré) → haut du monde vu du téléphone, comme dans tests/test_inclinaison.js */
  function tenue(A, travers, axe) {
    var n = [0, Math.cos(A * RAD), Math.sin(A * RAD)], h, l, r, o, a, k;
    n = tourne(n, croix([1, 0, 0], n), travers * RAD);
    h = [1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]; l = Math.sqrt(h[0] * h[0] + h[1] * h[1] + h[2] * h[2]); r = [h[0] / l, h[1] / l, h[2] / l];
    o = croix(r, n); a = axe * A * RAD; k = [0, 1, 2].map(function (i) { return o[i] * Math.cos(a) + n[i] * Math.sin(a); });
    return function (roulis, cabre) { return tourne(tourne(n, r, -cabre * RAD), k, roulis * RAD); };
  }
  function capteur(h, image, s) {
    var c = Math.cos(image * RAD), q = Math.sin(image * RAD), x = h[0] * c + h[1] * q, y = borne(-h[0] * q + h[1] * c, -1, 1), z = h[2], b = Math.asin(y), g;
    if (z > 0) g = Math.atan2(-x, z); else { b = -b; b += b >= 0 ? -Math.PI : Math.PI; g = Math.atan2(x, -z); }
    s.beta = b * DEG; s.gamma = g * DEG;
    return s;
  }
  function mains(I, avion, assistance, H, F) {
    var n = I.creer({ reglages: { avion: avion, assistance: assistance } }), image = H() < 0.5 ? 90 : 270, T = tenue(20 + 50 * H(), (H() - 0.5) * 20, 0.2 + 0.6 * H());
    var gr = 1 + F.erreur * borne(H.g(), -1.6, 1.6), gt = 1 + F.erreur * borne(H.g(), -1.6, 1.6), wn = 2 * Math.PI * F.main, lr = n.degres(1, 'roulis') * F.limite, lt = n.degres(1, 'tangage') * F.limite, p0 = H() * 6, p1 = H() * 6;
    var m = { t: 0, tm: 0, r: 0, vr: 0, c: 0, vc: 0, hr: 0, hc: 0, fr: 0, fc: 0 }, file = [], E = { beta: 0, gamma: 0 }, S = { roulis: 0, tangage: 0, brut: { roulis: 0, assiette: 0, tenue: 0 } };
    return function (dt, roulis, tangage, insiste, encore) {
      var i, h = dt / 4, b = Math.sqrt(2 * h), l = lr * (1 + (1 / F.limite - 1) * (insiste || 0)), m2 = lt * (1 + (1 / F.limite - 1) * (encore || 0)),
        kr = gr + (Math.max(1, gr) - gr) * (insiste || 0), kt = gt + (Math.max(1, gt) - gt) * (encore || 0), ir = borne(n.degres(roulis, 'roulis') * kr, -l, l), ic = borne(n.degres(tangage, 'tangage') * kt, -m2, m2), d, r, c;          /* il se trompe de course, mais tant que l’avion n’obéit pas il en remet */
      for (i = 0; i < 4; i++) {
        m.t += h;
        if (m.t < 0.4) ir = ic = 0;                                   /* personne ne réagit plus vite à une image qui apparaît */
        m.vr += (wn * wn * (ir - m.r) - 1.6 * wn * m.vr) * h; m.r += m.vr * h;
        m.vc += (wn * wn * (ic - m.c) - 1.6 * wn * m.vc) * h; m.c += m.vc * h;
        m.hr += -m.hr * h / 0.8 + F.hesite * 0.7 * b / 0.894 * H.g(); m.hc += -m.hc * h / 0.8 + F.hesite * 0.7 * b / 0.894 * H.g();
        m.fr += -m.fr * h / 15 + F.fatigue * 0.7 * b / 3.87 * H.g(); m.fc += -m.fc * h / 15 + F.fatigue * 0.9 * b / 3.87 * H.g();
        if (m.t < m.tm) continue;
        d = lisse(0.4, 1.2, m.t); m.tm = m.t + (0.9 + 0.2 * H()) / 60;
        r = m.r + (m.hr + m.fr) * d + F.tremble * Math.sin(56 * m.t + p0); c = m.c + (m.hc + m.fc) * d + F.tremble * Math.sin(53 * m.t + p1);
        capteur(T(r + 0.03 * H.g(), c + 0.03 * H.g()), image, E); file.push(m.t + 0.015, E.beta, E.gamma);
      }
      while (file.length && file[0] <= m.t) { n.mesure(file[1], file[2], image, file[0]); file.splice(0, 3); }
      return n.lire(m.t, S);
    };
  }

  /* ================================================================== la tête */

  function creer(P, M, o) {
    o = o || {};
    var F = PROFILS[o.profil] || PROFILS.debutant, H = hasard((o.graine || 1) * 7919 + 13), fiche = P.fiche, A = fiche.assiste, VT = fiche.vitesses, id = P.a.id;
    var main = mains(o.inclinaison, id, P.assiste ? 'assiste' : 'realiste', H, F), lit = F.lit[0] + (F.lit[1] - F.lit[0]) * H(), dyn = 0.8 + 0.4 * H(), savoir = F.savoir, ligne = !!P.F.crans;
    var k = { tangage: 0, roulis: 0, lacet: 0, gaz: P.a.gaz, freins: 0, actions: [], maintenus: {} };
    var vues = [], vu = null, t = 0, tD = 0, tVu = 0, clic = 0, gazV = P.a.gaz, gazAvant = -1, frein = false, r = 0, q = 0, iq = 0, saut = P.saut, etape = -1;
    var bandeau = '', tB = 0, deja = {}, lu = { id: '', txt: '' }, tGeste = 0, tour = 0, routeT = null, large = 0, clef = '', bruitR = 0, bruitT = 0, force = 0, tenu = 0, encore = 0, tTxt = 0, remet = savoir > 0 || H() < 0.5, vCroise = P.a.auSol ? VT.croisiere * 0.78 : P.a.vi;
    j.humeur = { lit: lit, dyn: dyn };
    /* « Le copilote remet des gaz » : à l’écran, la manette bouge toute seule. Le pouce la retrouve là où elle est */
    var levier = null, E = P.evenements, pousse = E && E.push;
    if (E) E.push = function (q) { if (q && q.t === 'manette') levier = q.gaz; return pousse.apply(E, arguments); };

    /* la colline devant : de combien de degrés faudrait-il monter pour passer 25 m au-dessus ? */
    function colline() {
      var a = P.a, t, d, h, p = -90;
      for (t = 2; t <= F.devant; t += 1.5) { d = Math.max(30, a.vsol * t); h = M.hauteur(a.x + a.v.x * t, a.z + a.v.z * t); if (h > a.y - a.hauteur + 15) p = Math.max(p, Math.atan2(h + 25 - a.y, d) * DEG); }
      return p;
    }
    /* un immeuble, un paquebot, un arbre sur sa route : même question, quinze mètres au-dessus. Sans décor (monde.obstacle), il n’y en a pas */
    function bute() {
      var a = P.a, t, x, z, b, p = -90;
      for (t = 1.5; t <= F.devant; t += 1) { x = a.x + a.v.x * t; z = a.z + a.v.z * t; b = M.obstacle(x, Math.max(0, M.hauteur(x, z)) + 9, z, 14); if (b) p = Math.max(p, Math.atan2(b.haut + 15 - a.y, Math.max(30, a.vsol * t)) * DEG); }
      return p;
    }
    /* ce que montre l’écran à cet instant */
    function photo() {
      var a = P.a, g = P.cible, s = P.piste, v = P.visee, e = P.etape;
      return { t: t, x: a.x, y: a.y, z: a.z, route: a.route, roulis: a.roulis, pente: a.pente, h: a.hauteur, vi: a.vi, vz: a.vz, vsol: a.vsol, sol: a.auSol, flotte: a.flotte, eau: a.eau, rouge: a.vi < a.vs * 1.18, vs: a.vs,
        g: g.on || g.capSeul ? { on: g.on, capSeul: g.capSeul, cap: g.cap, type: g.type, x: g.x, y: g.y, z: g.z, r: g.rayon, dist: g.dist, txt: g.txt } : null,
        p: s ? { d: s.d, cote: s.cote, haut: s.haut, cap: s.s.cap, vise: s.s.vise, plan: s.plan, aligne: s.aligne, longueur: s.s.longueur } : null, v: v.on ? { x: v.x, z: v.z, bon: v.bon } : null, ils: P.ils.actif ? P.ils.pente : null,
        type: e ? e.type : '', i: P.i, n: e ? e.i : 0, alarme: P.alarme, train: P.c.train, cran: P.cran, panne: a.panne, aero: a.aerofreins > 0.3, colline: a.auSol || a.flotte || a.hauteur > 600 ? -90 : colline(), bute: M.obstacle && !a.auSol && !a.flotte && a.hauteur < 160 ? bute() : -90 };
    }
    function dit(re) { return re.test(lu.id); }

    /* ---------- pencher et lever le nez : on amène le petit rond du vecteur vitesse sur le cadre ---------- */
    /* il a vite compris qu’un gros avion tourne moins : il penche d’autant plus que ça ne vient pas, et finit par pencher à fond */
    function pencher(e, max) {
      var o = Math.abs(e) < (savoir ? 1.2 : 2) ? 0 : Math.atan(Math.max(20, vu.vsol) * e * RAD / (F.vire * 9.81)) * DEG / A.inclinaison * dyn;
      force = Math.abs(o) > max ? Math.min(1, force + F.decide / 8) : Math.max(0, force - F.decide / 2);
      max += (1 - max) * force; r = borne(o, -max, max);
    }
    function monter(g, dt, vif) {
      var e = g - vu.pente;
      if (Math.abs(g) < 0.8 && Math.abs(vu.pente) < 0.8) { q = 0; iq *= 0.8; return; }                  /* à plat : le neutre tient l’altitude */
      iq = borne(iq + e * 0.05 * dt, -0.35, 0.35);
      q = borne((g * 0.6 + e * 0.6) / A.monte * (vif || 1) * dyn + iq, -0.85, 0.8);
    }
    /* cap et site d’un point, vus d’ici, avec l’erreur de l’œil */
    function vers(x, z) { return ecart(capVers(x - vu.x, z - vu.z) - vu.route) + bruitR; }
    function site(y, d) { return Math.atan2(y - vu.y, Math.max(60, d)) * DEG + bruitT * 0.5; }

    function decider(dt) {
      var g = vu.g, p = vu.p, e, d, x, z, s, max = F.limite, l, but, ty = vu.type;
      /* l’œil se trompe un peu, et pas toujours du même côté */
      bruitR += -bruitR * dt / 2 + F.voit * Math.sqrt(2 * dt / 2) * H.g() * 0.7; bruitT += -bruitT * dt / 2 + F.voit * Math.sqrt(2 * dt / 2) * H.g() * 0.7;
      r = 0; if (large > 0) large -= dt;
      if (vu.sol) { q = dit(/^tire$/) ? 0.5 : 0; iq = 0; tour = 0; return; }
      if (vu.flotte) { q = dit(/^plein$/) ? 0.55 : 0; iq = 0; tour = 0; return; }
      if (!g) {
        /* pas de but à l’écran : à plat, et ce que dit le bandeau */
        q = 0; tour = 0; if (!dit(/^ecope0$/)) iq = 0;
        if (ty === 'altitude' || ty === 'decoller') q = dit(/^(monte|tire)$/) && !/Très bien/.test(lu.txt) ? 0.45 : 0.3;
        if (ty === 'ecoper' || ty === 'feux') q = -0.18;
      } else if (g.capSeul) { pencher(ecart(g.cap - vu.route) + bruitR, 0.7); q = 0; }
      else {
        x = g.x; z = g.z; d = hyp(x - vu.x, z - vu.z);
        if (g.type === 'anneau' && savoir) {
          /* l’anneau d’après se voit aussi, plus pâle : celui-ci gagné, il se penche déjà vers le suivant */
          s = P.etape && P.etape.d.liste && P.etape.d.liste[vu.n + 1]; l = g.cap;
          if (s && d < vu.vsol * (1 + 2 * savoir) && Math.abs(Math.sin(vers(x, z) * RAD)) * d < g.r * 0.4) { x = s.x; z = s.z; l = s.cap; d = hyp(x - vu.x, z - vu.z); }
          /* et il entre par l’axe : il vise un point en avant de l’anneau, d’autant plus loin qu’il en est loin */
          s = Math.min(d * 0.42, ligne ? 1500 : 450) * savoir; x -= Math.sin(l * RAD) * s; z += Math.cos(l * RAD) * s; d = hyp(g.x - vu.x, g.z - vu.z);
        }
        if (g.type === 'entree' && savoir) { l = Math.min(d * 0.45, ligne ? 2200 : 700) * savoir; x -= Math.sin(g.cap * RAD) * l; z += Math.cos(g.cap * RAD) * l; }
        e = vers(x, z);
        /* il tourne en rond ? un tour et demi, et il prend du large */
        if (routeT !== null) tour += ecart(vu.route - routeT); routeT = vu.route;
        if (Math.abs(tour) > 540) { tour = 0; large = 14; }
        if (large > 0) { r = 0; q = 0; }
        else if (g.type === 'piste' && p) {
          /* la piste en perspective : elle penche tant que l’on n’est pas dans l’axe */
          l = Math.max(20, Math.min(45, Math.atan2(Math.abs(p.cote), Math.max(200, p.d * 0.5)) * DEG));          /* loin sur le côté, il va chercher les portes de lumière à mi-chemin */
          e = borne(-p.cote * (1 + 0.1 * bruitR) * (ligne ? 0.055 : 0.10), -l, l) - ecart(vu.route - p.cap) + bruitR * 0.5;
          r = Math.abs(e) < 1.2 ? 0 : borne(e / 20 * dyn, -0.65, 0.65); if (vu.h < 40) r = borne(r, -0.25, 0.25);
          d = Math.max(60, p.d + p.vise);
          but = -Math.atan2(p.haut, d) * DEG;                         /* le petit rond sur les gros traits blancs */
          if (savoir && p.d > 700) but = borne(but + borne((d * Math.tan(p.plan * RAD) - p.haut) * (ligne ? 0.012 : 0.03), -2.5, 2.5) * savoir, -7, 1.5);      /* et l’avion dans les portes */
          monter(borne(but + bruitT * 0.4, -9, 4), dt);
        } else {
          pencher(e, max);
          if (g.type === 'anneau') { if (d < Math.max(220, vu.vsol * 2)) r = borne(r, -0.2, 0.2); monter(site(g.y, d), dt); }
          else if (g.type === 'entree') monter(borne(site(g.y, d), -7, 8), dt);
          else if (g.type === 'pylone') monter(borne((20 - vu.h) * 0.4, -6, 6), dt);
          else if (ty === 'amerrir' || ty === 'ecoper' || ty === 'feux' && g.type === 'ecope') {
            /* un point de la mer : il descend vers lui, sans plonger, et se redresse au ras de l’eau */
            if (vu.h > 25) monter(borne(site(0, d), -6, 2), dt); else monter(vu.h > 12 ? -1.8 : -1, dt);
            if (vu.h < 40) r = borne(r, -0.3, 0.3);
          } else {
            /* un feu, une cible, un radeau : le cadre est au sol, il garde sa hauteur et ne descend que si on le lui dit ou si le but passe sous le nez ;
               le cadre à l’horizon ou au-dessus (un feu sur sa colline), il lève le nez */
            l = site(g.y, d); q = 0;
            if (vu.h < 55) monter(4, dt); else if (d > 350 && l > -2.5) monter(borne(l + 4, 1.5, 9), dt); else if (vu.h > 170 && l < -9) monter(-5, dt); else if (Math.abs(vu.pente) > 1.5) monter(0, dt);
          }
        }
      }
      /* le bandeau passe avant l’œil */
      if (dit(/^(haut|descends|ras|plane)$/) && !/gaz/.test(lu.txt)) q = Math.min(q, -0.32);
      if (dit(/^ecope0$/)) { r = borne(r, -0.2, 0.2); monter(savoir === 1 ? (vu.h > 30 ? -4.5 : vu.h > 12 ? -2.5 : -1.2) : vu.h > 40 ? -2.5 : vu.h > 12 ? -1.8 : -1, dt); }          /* « très doucement » : il pousse un peu plus tant que ça ne descend pas ; le bon descend franchement, puis arrondit */
      if (dit(/^bas$/) && !/gaz/.test(lu.txt) || dit(/^(remonte|plein|remise|cisaille)$/)) q = Math.max(q, 0.42);
      if (dit(/^monte$/) && !/Très bien/.test(lu.txt)) q = Math.max(q, 0.42);
      if (dit(/^relief$/)) { if (/gauche/.test(lu.txt)) r = -0.8; else if (/droite/.test(lu.txt)) r = 0.8; else q = 0.6; }
      if (dit(/^(arrondi|ecope)$/)) { q = 0; r = 0; }
      if (dit(/^axe$/)) r = borne(r + (/gauche/.test(lu.txt) ? -0.15 : 0.15), -0.65, 0.65);
      if (dit(/^cap$/)) r = /droite/.test(lu.txt) ? 0.35 : /gauche/.test(lu.txt) ? -0.35 : 0;
      encore = 0;
      if (dit(/^u-/)) { scenario(dt); if (tenu < -0.75) encore = 1; } else tenu = 0;
      /* une colline devant : il lève le nez, ou cesse au moins de descendre vers la crête, sauf devant la piste */
      if (vu.colline > vu.pente - 0.5 && !(p && p.aligne && p.d < 3000 && ty === 'atterrir')) q = Math.max(q, borne(0.25 + (vu.colline + 1) / A.monte * 0.7, 0, 0.9));
      /* un immeuble ou un bateau : il cesse de descendre et passe au-dessus */
      if (vu.bute > vu.pente - 0.3 && !(p && p.aligne && p.d < 3000 && ty === 'atterrir')) q = Math.max(q, borne(0.12 + (vu.bute + 0.5 - vu.pente) / A.monte * 0.7, 0, 0.9));
      if (vu.alarme === 'terrain') q = 0.8;
      if (vu.alarme === 'decrochage') q = Math.min(q, -0.35);
      if (vu.alarme === 'survitesse') q = Math.max(q, 0.25);
    }
    /* les conseils des missions 16 à 33. « Baissez encore le nez » : il incline un peu plus tant que la phrase reste */
    function scenario(dt) {
      var x = lu.txt, bas = /nez vers le bas|franchement le nez|[Pp]oussez(?! les gaz)/.test(x) ? -0.6 : /Baissez|Redescendez|Cessez de monter|^Descendez(?! moins)/.test(x) ? -0.32 : 0;
      if (/Remettez les ailes à plat|[Aa]iles à plat/.test(x) && vu.h < 60) r = 0;
      if (/^Virez un peu à droite/.test(x)) r = 0.3; else if (/^Virez un peu à gauche/.test(x)) r = -0.3;
      if (/pour monter/.test(x)) { q = Math.max(q, 0.42); tenu = 0; return; }
      if (/Relevez|Remontez|relevez le nez|Reprenez de la hauteur|Descendez moins vite/.test(x)) { tenu = Math.min(0.35, Math.max(tenu, vu.type === 'descendre' ? -1 : 0.35) + 0.2 * dt); q = vu.type === 'descendre' ? tenu : 0.35; return; }
      if (bas) { tenu = Math.max(-1, Math.min(tenu, bas) - 0.10 * dt); q = Math.min(q, tenu); return; }
      if (/laissez descendre/.test(x)) { if (tenu > -0.3) tenu = -0.5; tenu += (-0.4 - tenu) * dt / ((o.relache || 8 + 16 * savoir) * dyn); q = tenu; return; }          /* on lui dit que c’est bon : il relâche peu à peu, un téléphone penché vers l’avant fatigue */
      if (vu.type === 'descendre') { q = tenu; return; }                    /* « Gaz au ralenti » : le pouce s’en charge, la main garde ce qu’elle tient */
      tenu = 0;
      if (/[Ll]aissez-la se poser/.test(x)) { r = 0; q = -0.06; }
    }

    /* ---------- les pouces : la manette et les boutons, au rythme du bandeau ---------- */
    function pouces(dt) {
      var a = P.a, x = lu.txt, i = lu.id, e = P.etape, ty = vu.type, lent = false, B, s, v;
      if (/^(gaz|redecolle|remise|cisaille)$/.test(i) || i === 'plein' || i === 'relief' && /gaz/.test(x)) { gazV = 1; gazAvant = -1; }
      if (/^(reduis|ralentis|vire)$/.test(i) || i === 'ecope0' && /gaz/.test(x)) { if (/^(reduis|ralentis)$/.test(i)) gazAvant = -1; else if (gazAvant < 0 && remet) gazAvant = gazV; gazV = Math.max(0.12, gazV - 0.35 * dt); lent = true; }
      if (i === 'arrondi' && /gaz/i.test(x)) gazV = Math.max(0, gazV - 1.5 * dt);
      if (i === 'bas' && /gaz/.test(x)) gazV = Math.min(0.85, gazV + 0.25 * dt);
      if (i === 'gaz-eau' || i === 'ecope' && /gaz/.test(x)) gazV = Math.min(1, gazV + 0.5 * dt);
      if (i === 'freine') { gazV = 0; frein = true; } if (!vu.sol) frein = false;
      if (/^u-/.test(i)) {
        if (/[Gg]az au ralenti|[Rr]éduisez les gaz|moins de gaz/.test(x)) { gazV = Math.max(/ralenti/.test(x) ? 0 : 0.1, gazV - 0.5 * dt); lent = true; gazAvant = -1; }
        if (/[Rr]emettez des gaz|[Pp]lus de gaz|[Pp]leins gaz/.test(x)) { gazV = Math.min(1, gazV + 0.35 * dt); gazAvant = -1; }
        if (/[Gg]az à moitié/.test(x) && !(savoir === 1 && ty === 'feux')) { gazV += borne(0.5 - gazV, -0.35 * dt, 0.35 * dt); lent = true; gazAvant = -1; }
      }
      if (vu.alarme === 'decrochage') gazV = 1; if (vu.alarme === 'survitesse') { gazV = Math.max(0.15, gazV - 0.5 * dt); lent = true; }
      if (!vu.sol && !vu.flotte && !vu.panne) {
        if (vu.rouge && vu.h > 20) gazV = Math.min(1, gazV + 0.5 * dt);          /* la vitesse passe en rouge */
        /* il avait réduit pour un virage : le conseil parti, il remet les gaz comme avant */
        else if (!lent && gazAvant >= 0 && !/^(atterrir|arreter|amerrir)$/.test(ty)) { gazV = Math.min(gazAvant, gazV + 0.15 * dt); if (gazV >= gazAvant) gazAvant = -1; }
        if (savoir) {
          /* il sait la vitesse qu’il faut : celle du départ, à peu près, puis de plus en plus lentement vers la piste ou vers l’eau */
          v = 0; s = vu.p;
          if (i === 'ralentis') vCroise = Math.min(vCroise, VT.vfe * 0.97);
          if (s && s.d > 0 && ty === 'atterrir') v = s.d < (ligne ? 4500 : 1500) ? VT.vref * 1.12 : s.d < (ligne ? 9000 : 3000) ? VT.vref * 1.3 : s.d < (ligne ? 15000 : 5000) ? VT.vfe * 0.97 : 0;
          else if (ty === 'amerrir' && vu.g && vu.g.dist < 3500) { v = VT.vref * 1.12; if (vu.h < 12) { gazV = Math.max(0, gazV - 0.6 * dt); v = 0; } }
          else if (ty === 'ecoper' || ty === 'feux' && vu.eau < 1500) v = vu.h < 150 && M.distRivage(vu.x, vu.z) < 0 ? VT.ecope[1] * 1.05 : 0;          /* au-dessus de la mer seulement */
          else if (ty === 'feux' && savoir === 1 && vu.g && vu.h > 60) v = VT.vfe * (vu.g.dist > 2600 ? 1.3 : 1.05);          /* le bon ne traîne pas en route, et ralentit devant le feu */
          else if (/^(anneaux|cap)$/.test(ty) && !lent && gazAvant < 0) v = borne(vu.vi, 0.90 * vCroise, 1.10 * vCroise);
          if (v && !vu.panne && vu.h > (ligne ? 14 : 6)) { v = Math.max(v, 1.25 * vu.vs); gazV = borne(gazV + borne((v - vu.vi) * 0.02, -0.25, 0.2) * dt - borne((vu.vi - j.vAvant) / Math.max(dt, 1e-3), -3, 3) * (v === vu.vi ? 0 : 0.06) * dt, 0.05, 0.95); }
        }
      }
      j.vAvant = vu.vi;
      k.gaz += borne(gazV - k.gaz, -1.6 * dt, 1.6 * dt); k.freins = frein ? 1 : 0;
      if (clic > 0) return;
      B = { 'rentre-train': 'train', 'sors-train': 'train', 'rentre-volets': 'volets-', 'sors-volets': 'volets+', largue: 'action' }[i];
      if (/^u-/.test(i)) { if (/Sortez les volets/.test(x)) B = 'volets+'; else if (/Rentrez le train/.test(x)) B = 'train'; else if (/Aérofreins sortis|Sortez les aérofreins/.test(x) && !vu.aero) B = 'aerofreins'; else if (/Rentrez les aérofreins/.test(x) && vu.aero) B = 'aerofreins'; }
      /* le voyant du train lui dit ce qu’il a déjà fait : il n’appuie pas une deuxième fois, ce qui le rentrerait */
      if (B === 'train' && P.c.train === (i === 'sors-train')) B = null;
      if (B) { k.actions.push(B); clic = 1.2 + 0.5 * lit; return; }
      /* une procédure : il lit, ouvre le tableau, appuie */
      if (e && e.type === 'procedure' && P.U && /^À faire/.test(x) && (tGeste += dt) > lit + 0.8) {
        s = P.U.suivant(); tGeste = 0;
        if (s && (!P.systemes || P.systemes.commande(s.cle, s.valeur))) P.U.geste(s.cle, s.valeur);
      }
      void a;
    }

    /* le bandeau : il faut le voir, le lire, puis trouver la commande */
    function lire(dt) {
      var c = P.conseil, x = c ? c.txt : '', f;
      if (x !== bandeau) { bandeau = x; tB = 0; }
      tB += dt;
      if (!c) { if (tB > 0.3) { lu.id = lu.txt = ''; } return; }
      f = c.id === 'largue' ? 0.35 + 0.12 * lit : 0.25 + lit * (deja[c.id] ? 0.65 : 1);
      if (tB < f || lu.txt === x) return;
      lu.id = c.id; lu.txt = x; deja[c.id] = 1;
    }

    function j(dt) {
      var s, c;
      t += dt; clic -= dt; k.actions.length = 0;
      if (levier !== null) { gazV = k.gaz = levier; gazAvant = -1; levier = null; }
      if (P.saut !== saut) { saut = P.saut; vues.length = 0; tVu = 0; vu = null; gazV = k.gaz = P.a.gaz; gazAvant = -1; r = q = iq = 0; tour = 0; routeT = null; large = 0; lu.id = lu.txt = bandeau = ''; frein = false; j.vAvant = P.a.vi; }
      if ((tVu -= dt) <= 0) { tVu = 0.05; vues.push(photo()); }
      while (vues.length > 1 && vues[1].t <= t - F.retard) vues.shift();
      vu = vues[0]; if (j.vAvant === undefined) j.vAvant = vu.vi;
      c = vu.i + '/' + vu.n + '/' + (vu.g ? vu.g.type + Math.round(vu.g.x) : ''); if (c !== clef) { clef = c; tour = 0; routeT = vu.route; }
      if (vu.i !== etape) { etape = vu.i; tTxt = 0; if (/^(atterrir|amerrir)$/.test(vu.type)) gazAvant = -1; }
      /* la consigne de l’étape, il la lit une fois, et fait tout de suite ce qu’elle dit des gaz */
      if (tTxt >= 0 && (tTxt += dt) > lit + 1.5) { tTxt = -1; s = P.etape && P.etape.d.txt || ''; if (/[Gg]az au ralenti/.test(s)) gazV = 0; else if (/[Gg]az à moitié/.test(s)) gazV = 0.5; else if (/[Rr]éduisez les gaz|[Gg]az réduits/.test(s)) gazV = Math.min(gazV, 0.3); }
      lire(dt); pouces(dt);
      if ((tD -= dt) <= 0) { tD = F.decide; decider(F.decide); }
      s = main(dt, borne(r, -1, 1), borne(q, -1, 1), force, encore);
      k.roulis = s.roulis; k.tangage = s.tangage;
      j.ordres = { r: r, q: q, lu: lu, large: large > 0 };
      return k;
    }
    return j;
  }

  /* où en est la partie : tant que cette phrase change, il avance. Une approche peut durer six minutes : passer l’entrée, refaire un tour, c’est encore avancer. */
  function avance(P) {
    var e = P.etape, s = P.i + '/' + (e ? e.i + '/' + e.n : '');
    if (e && e.type === 'descendre') s += '/' + Math.floor(P.a.y / 400);
    if (e && e.type === 'atterrir') s += '/' + P.cible.type;
    if (P.feux.length) s += (P.a.eau > 1500 ? '/plein' : '') + '/' + P.feux.map(function (f) { return f.intensite.toFixed(2); }).join();
    return s;
  }

  var X = { creer: creer, avance: avance, PROFILS: PROFILS, hasard: hasard };
  root.JoueurAvion = X;
  if (typeof module !== 'undefined' && module.exports) module.exports = X;
})(typeof self !== 'undefined' ? self : globalThis);
