/*
 * Corniche : le conducteur automatique des missions. Il joue une mission entière, sur les vraies routes, avec la vraie conduite
 * et les vraies règles (js/sim/voiture-missions.js), sans image. Sur la route, c’est tests/outils/pilote-voiture.js qui tient le téléphone ;
 * ici, on ajoute ce qu’un joueur fait en plus : lire la consigne, s’arrêter au bon endroit, se garer, reculer, photographier, passer en codes…
 *
 *   var CM = require('./outils/conducteur-missions.js');
 *   var b = CM.joue({ route: r, mission: M, profil: 'moyen'|'bon'|'debutant'|'enfant', niveau: 'normal'|'assiste'|'realiste', style: 'normal'|'or',
 *                     inclinaison, graine, autoGaz, duree (s, plafond), respect (bool : jamais plus que la limite), journal (fonction) })
 *   b = { bilan, g, v, temps, replaces, chocs, images, evenements }
 *
 *   var f = CM.conduis({ partie: P, mission: M, profil, style, inclinaison, graine })     le même, au volant d’une partie du jeu (GG.sim.voitureJeu.partie) :
 *   f(dt) → les commandes de cette image { direction, gaz, freins, freinMain, monter, descendre, arriere }   (tests/test_voiture_jeu.js, tests/browser/test_voiture.js)
 *
 * style 'or' : il vise la troisième étoile (le temps, la douceur ou la précision, selon la mission).
 * Dans une partie du jeu, il s’arrête aux feux rouges de son parcours, et à l’orange s’il en a la place.
 * L’enfant n’a pas de plan : le pouce à fond, sans regarder les panneaux ni les feux, sans préparer ses virages ; il ne lève que pour s’arrêter, pour des rochers ou pour rester derrière quelqu’un.
 * Avec « Je ne fais que tourner », il ne touche à aucune pédale tant que le jeu les tient.
 */
'use strict';
var path = require('path'), S = path.join(__dirname, '..', '..', 'js', 'sim');
var C = require(path.join(S, 'voiture-conduite.js')), MV = require(path.join(S, 'voiture-missions.js')), PV = require('./pilote-voiture.js');
var RAD = Math.PI / 180, DEG = 180 / Math.PI;
function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
function angle(a) { return (a % 360 + 540) % 360 - 180; }

/* dans une épingle, on ne va jamais bien vite : il faut le temps de tourner le volant */
function epingle(c) { return 1.2 / Math.sqrt(c) * (1 + 6 * Math.max(0, 0.13 - c)); }
/* la vitesse que l’on se donne, mètre par mètre : appui en virage, freinage et accélération choisis, limites si on les respecte */
function allure(P, r, o) {
  var pas = 2, n = Math.floor(P.long / pas) + 1, V = new Float32Array(n), s = r.nouveau(), i, c, w;
  for (i = 0; i < n; i++) {
    P.lire(i * pas, s); w = P.voie(i * pas, 0).d; c = Math.abs(s.courbure / Math.max(0.35, 1 - s.courbure * w));
    V[i] = Math.min(o.vmax, Math.sqrt(9.81 * o.lat / Math.max(1e-4, c)));
    if (c > 0.06) V[i] = Math.min(V[i], epingle(c));
    if (c > 0.05 && s.lg + s.ld < 4) V[i] = Math.min(V[i], 2.9);                 // un tournant serré entre deux murs, large comme une voiture et demie : au pas
    if (o.respect) V[i] = Math.min(V[i], P.limite(i * pas) - 0.3);
  }
  for (i = n - 2; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[i + 1] * V[i + 1] + 2 * o.frein * pas));
  for (i = 1; i < n; i++) V[i] = Math.min(V[i], Math.sqrt(V[i - 1] * V[i - 1] + 2 * o.elan * pas + 1.5));
  return function (q) { return V[borne(Math.round(q / pas), 0, n - 1)]; };
}

/* un chemin par des points {x, z}, lissé, pour les terrains sans route */
function sentier(pts, o) {
  var X = [], Z = [], L = [0], i, k, t, a, b, c, d, n;
  function cr(p0, p1, p2, p3, u) { return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u); }
  for (i = 0; i + 1 < pts.length; i++) {
    a = pts[Math.max(0, i - 1)]; b = pts[i]; c = pts[i + 1]; d = pts[Math.min(pts.length - 1, i + 2)];
    for (k = 0; k < 16; k++) { t = k / 16; X.push(cr(a.x, b.x, c.x, d.x, t)); Z.push(cr(a.z, b.z, c.z, d.z, t)); }
  }
  X.push(pts[pts.length - 1].x); Z.push(pts[pts.length - 1].z); n = X.length;
  for (i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]));
  function axe(q, s) { var g = 0, h = n - 1, m, f; while (h - g > 1) { m = (g + h) >> 1; if (L[m] <= q) g = m; else h = m; } f = (q - L[g]) / Math.max(1e-6, L[h] - L[g]); s.x = X[g] + (X[h] - X[g]) * f; s.z = Z[g] + (Z[h] - Z[g]) * f; s.y = 0; return s; }
  return PV.parcours(axe, L[n - 1], o || { demi: 1.5 });
}

function joue(o) {
  var r = o.route, M = o.mission, niveau = M.niveauMin && (o.niveau || 'normal') === 'assiste' ? M.niveauMin : o.niveau || 'normal', profil = o.profil || 'moyen', or = o.style === 'or', dt = o.dt || 1 / 60;
  var jeu = o.partie, g = jeu ? jeu.g : MV.creer({ mission: M, route: r, graine: o.graine || 1, realiste: niveau === 'realiste' });
  var D = g.depart, v = jeu ? jeu.v : C.creer(M.voiture, { x: D.x, y: D.y, z: D.z, cap: D.cap, q: D.q, vitesse: D.vitesse, charge: M.charge, graine: o.graine || 1 }); if (!jeu) g.preparer(v);
  var m = { sol: g.sol, contacts: g.contacts, mobiles: g.mobiles, mouille: M.mouille || 0, t: 0 };
  var reg = jeu ? jeu.regl : { niveau: niveau, autoGaz: !!o.autoGaz, boite: 'auto', parcours: g.parcours }, rep = { replaces: 0, chocs: 0, images: 0, evenements: {}, temps: 0, coince: [] };
  var MT = {}, k; M.etapes.forEach(function (e) { MT[e.type] = 1; });
  var tests = {}; M.objectifs.forEach(function (x) { (x.test.liste || [x.test]).forEach(function (t) { tests[t.type] = t.valeur || 1; }); });
  /* un style par mission : pressé si l’on chronomètre route fermée, doux si l’on transporte, sage sinon */
  var doux = M.fragile || tests.confort, ST;
  if (o.allure) ST = o.allure;
  else if (M.id === 'glaces') ST = { lat: or ? 0.20 : 0.19, frein: 1.7, elan: 1.4, vmax: 25, respect: true };
  else if (doux) ST = { lat: or ? 0.11 : 0.18, frein: or ? 1.0 : 1.5, elan: or ? 0.9 : 1.3, vmax: M.id === 'noces' ? 13 : 20, respect: !M.ferme };
  else if (tests.energie) ST = { lat: or ? 0.26 : 0.34, frein: or ? 0.8 : 2.2, elan: 1.2, vmax: or ? 13.5 : 25, respect: true };
  else if (tests.conso) ST = { lat: 0.34, frein: or ? 0.7 : 1.4, elan: 0.5, vmax: or ? 14 : 19, respect: true };
  else if (M.ferme && tests.chrono) ST = null;
  else ST = { lat: M.mouille ? 0.2 : 0.36, frein: 2.2, elan: 2, vmax: 25, respect: !M.ferme };
  var naif = profil === 'enfant'; if (naif && !o.allure) ST = null;
  if (o.respect === false && ST) ST.respect = false;
  var P = null, plan = null, op = null, pil = null, etape = -1, W = null, j = null, commandes = { direction: 0, gaz: 0, freins: 0, freinMain: 0, arriere: false, monter: false, descendre: false };
  var loin = 0, colle = 0, S1 = r.nouveau(), K1 = {}, dernier = { q: -1, n: 0 }, t, e, fini = false, GB = C.VOITURES[M.voiture].gabarit, AV = GB.porteAv + C.VOITURES[M.voiture].empattement / 2, attente = 0, pose = { x: 0, z: 0, t: 0 }, avance = { q: -99, t: 0 };

  function neufPilote() {
    P = g.parcours; reg.parcours = P; plan = ST && P ? allure(P, r, ST) : null;
    op = { conduite: C, parcours: P, profil: profil, graine: (o.graine || 1) + 17, reglages: reg, inclinaison: o.inclinaison, decale: 0, arret: undefined, vitesse: undefined };
    if (ST) op.allure = Math.max(0.25, ST.lat * 1.6);
    if (M.mouille && !ST && !naif) op.allure = 0.5;
    if (o.part) op.allure = o.part;
    pil = PV.creer(op);
  }
  function pilote(PP, vit, lat) { op = { conduite: C, parcours: PP, profil: profil, graine: (o.graine || 1) + 5, reglages: { niveau: niveau }, inclinaison: o.inclinaison, vitesse: vit, allure: lat }; pil = PV.creer(op); }

  /* le prochain feu rouge de son parcours : où arrêter la voiture ? Un feu à quelques mètres du précédent n’est pas un endroit où attendre */
  var feux = null, feuxDe = null, tenu = -1;
  function auFeu() {
    var i, q, d, k, V = Math.max(0, v.vitesse);
    if (feuxDe !== P) for (feuxDe = P, feux = [], i = 0; i + 1 < P.codes.length; i++) {
      if (r.noeud(r.fin(P.codes[i])).genre !== 3) continue;
      for (q = P.bornes[i + 1]; q > P.bornes[i] && P.lire(q, S1).t !== P.codes[i] >> 1; q -= 0.5);
      if (!feux.length || q - feux[feux.length - 1].q > 16) feux.push({ code: P.codes[i], q: q });
    }
    for (i = 0; i < feux.length; i++) {
      d = feux[i].q - g.q - AV - 2.6; if (d < 0) continue; if (d > 80) break; k = jeu.c.feu(r.fin(feux[i].code), feux[i].code);
      if (k === 'rouge' || k === 'orange' && (tenu === i || V * V < 5 * d)) { tenu = i; return g.q + Math.max(0, d - 2); }
    }
    tenu = -1; return undefined;
  }
  /* ---- les étapes sur la route */
  function surRoute(dt2) {
    var c = g.cible, lim = 1e3, dev = jeu ? reg.devant : g.devant(v, 90), a, k2, d, base;
    if (P !== g.parcours) neufPilote();
    op.arret = undefined; op.decale = 0;
    /* il voit la voie se resserrer ou se décaler devant lui ; il ne rase ni la corde d’une épingle à droite, ni un mur trop proche */
    k2 = Math.max(0, v.vitesse) * 0.7 + 2; a = P.voie(g.q, 0).d;
    if (M.ferme && !g.acteurs.length) { P.lire(Math.min(P.long, g.q + k2), S1); base = (S1.ld - S1.lg) / 2 - a; } else {                      // route fermée : toute la chaussée est à lui
      d = Math.min(P.voie(Math.min(P.long, g.q + k2), 0).d, P.voie(Math.min(P.long, g.q + k2 * 1.8), 0).d); base = d - a;
      P.lire(Math.min(P.long, g.q + 4 + k2 * 0.4), S1); if (S1.courbure < -0.05) { base = P.voie(Math.min(P.long, g.q + k2 * 0.5), 0).d - a; if (S1.ld - a - GB.L / 2 > 0.5) base += 0.3; } if (S1.courbure > 0.012) base -= 0.45 * Math.min(1, (S1.courbure - 0.012) / 0.05); if (S1.ld < 2) base -= (2 - S1.ld) * 0.5; if (S1.lg < 2) base = Math.max(base, d - a - (S1.courbure > 0.04 ? 0.2 : 0));
    }
    if (!M.ferme && P.voie(g.q, 0).biais !== undefined) base = 0;                 // la voie sait déjà contourner les rétrécissements et ouvrir ses virages : on la suit
    op.decale = base;
    if (plan) lim = plan(Math.min(P.long, g.q + Math.max(0, v.vitesse) * 0.35));
    if (e.type === 'attendre' || e.type === 'reculer') lim = 0;
    if (c && c.q >= 0) {
      if (c.genre === 'arret') op.arret = e.ligne ? c.q - AV + (or ? -1.05 : -0.5) : c.q - 5;
      else if (c.genre === 'client') op.arret = c.q - 4;
      else if (c.genre === 'vue' && e.type === 'photo') op.arret = c.q;
      else if (c.genre === 'porte') op.arret = c.q + (or ? 0.25 : 0.3);
      else if (c.genre === 'vue' && Math.abs(c.q - g.q) < 60) lim = Math.min(lim, c.q - g.q > 38 ? Math.sqrt(36 + 2 * 1.2 * (c.q - g.q - 38)) : (e.vmax - 1.5) / 3.6);
    }
    if (jeu && jeu.c && !naif && !M.ferme) { d = auFeu(); if (d !== undefined && !(op.arret < d)) op.arret = d; }
    if (e.type === 'suivre') { a = acteur(e.role); if (a) { lim = Math.max(a.v < 0.5 && g.ecart > 9 ? 2.5 : 0, a.v + 0.22 * (g.ecart - 36)); dev = g.ecart < 14 ? dev : null; } }
    if (e.type === 'tenir') { a = acteur('camera'); if (a) lim = Math.max(0, a.v - borne(g.ecart * 0.55, -7, 5)); dev = null; }
    if (e.type === 'convoi') lim = Math.min(lim, g.ecart > 60 ? 7 : 12.5);
    if (e.type === 'chrono' && e.moyenne) { k2 = e.moyenne / 3.6; lim = Math.min(lim, Math.max(3, k2 * 1.0 - g.ecart * 0.35 + (g.ecart < 0 ? 1 : 0))); if (g.ecart > 6) lim = Math.max(4, lim * 0.8); }
    if (e.type === 'plots') { a = g.cible; lim = 1.6; op.decale = 1.9 - (GB.L / 2 - 0.15) - P.voie(g.q, 0).d; if (a && a.q > g.q + 12) lim = 4; }
    /* un cycliste : on le double large, ou on attend derrière */
    for (k2 = 0; k2 < g.acteurs.length; k2++) {
      a = g.acteurs[k2]; if (a.role !== 'cycliste' || !a.actif) continue; d = a.q - g.q;
      if (d < 30 && d > -7) { op.decale = Math.min(base, a.dv - 0.275 - GB.L / 2 - 1.35 - P.voie(g.q, 0).d); if (Math.abs(g.d - a.dv) > 1.9) dev = null; lim = Math.min(lim, a.v + 3.2); }
    }
    /* les rochers se contournent : on se met au milieu de ce qui reste */
    for (k2 = 0; k2 < g.objets.length; k2++) {
      a = g.objets[k2]; if (a.genre !== 'rocher') continue; d = a.q - g.q; if (d > 0 && d < 90) lim = Math.min(lim, Math.sqrt((M.id === 'orage' ? 30 : 7) + 2 * 1.6 * Math.max(0, d - 14)));
      if (d < (M.id === 'orage' ? 45 : 16) && d > -5) { P.lire(a.q, S1); var da = -(a.x - S1.x) * S1.tz + (a.z - S1.z) * S1.tx, demi = Math.max(a.long, a.large) / 2 + 0.15, but = da > 0 ? (da - demi - S1.lg) / 2 : (da + demi + S1.ld) / 2; if (M.id === 'orage') but = Math.min(P.voie(g.q, 0).d, da - demi - GB.L / 2 - 0.7); op.decale = but - P.voie(g.q, 0).d; lim = Math.min(lim, M.id === 'orage' ? (d < 26 ? 5.5 : 7.5) : 2.6); if (M.id !== 'orage' && d > 9) lim = 3.2; }
    }
    if (jeu && jeu.ecarte) op.decale = reg.decale;                                // la vraie circulation : on serre à droite pour croiser
    op.vitesse = ST ? Math.max(lim, lim > 0.3 ? 2.3 : 0) : lim;
    reg.devant = dev; reg.parcours = g.guide ? P : null;
    var jj = pil.maj(v, dt2, dev);
    jj.freinMain = 0; jj.descendre = false;
    if (M.id === 'freins') sansFreins(jj); else if (ST && !jj.arriere) pied(jj, lim, dev, dt2);
    if (jj.arriere && v.vitesse < -2) jj.gaz = 0;
    if (naif && reg.autoGaz) jj.gaz = jj.freins = 0;
    if (jeu && dev && dev.genre === 'auto' && dev.distance < 8) { jj.arriere = false; if (dev.distance < 3) { jj.gaz = 0; jj.freins = Math.max(jj.freins, 0.4); } }       // face à quelqu’un, on attend
    /* les gestes en plus du volant */
    if (g.viseur) { attente += dt2; if (attente > 1.2) { attente = -3; k2 = or ? 2 : profil === 'moyen' ? 4 : 7; g.agir('photo', { cap: g.viseur.cap + (vise.n++ % 2 ? k2 : -k2) * 0.8, tangage: g.viseur.tangage + k2 * 0.6, fov: g.viseur.fov }); } } else attente = 0;
    /* il pose le plot au plus près du repère ; la voiture qui tient ses pédales, elle, s’arrête à sa hauteur et attend qu’il le pose, même s’il est passé un peu loin */
    if (e.type === 'plots') { if (vise.av !== undefined && (g.ecart > vise.av && vise.av < 0.8 || g.ecart < 2 && Math.abs(v.vitesse) < 0.05)) { g.agir('plot'); vise.av = undefined; } else vise.av = g.ecart; }
    if (M.nuit) { d = 1e9; for (k2 = 0; k2 < g.acteurs.length; k2++) { a = g.acteurs[k2]; if (a.actif && a.role === 'croise' && a.q > g.q) d = Math.min(d, a.q - g.q); } g.agir('phares', d < 200 ? 1 : 2); }
    return jj;
  }
  var vise = { n: 0 };
  /* un pied qui dose : il cherche une accélération, pas une vitesse, et ne bouge la pédale que progressivement */
  var PI2 = { u: 0, af: 0 };
  function pied(jj, lim, dev, dt2) {
    var V = Math.max(0, v.vitesse), vt = lim, a, reste = op.arret === undefined ? 1e9 : op.arret - g.q, k2 = M.voiture === 'nacre' || M.voiture === 'girelle' ? 0.28 : 0.55, vif = profil === 'bon' ? 1.6 : 1.1;
    if (reste < 1e8) vt = Math.min(vt, Math.sqrt(2 * ST.frein * 0.8 * Math.max(0, reste)));
    if (dev && dev.distance < 60) vt = Math.min(vt, dev.vitesse + Math.max(-dev.vitesse, (dev.distance - 5 - 0.9 * V) * 0.4));
    a = borne((vt - V) / 0.7, -ST.frein * (vt < V - 2.5 ? 2.2 : 1.15), ST.elan);
    PI2.af += (v.along * 9.81 - PI2.af) * Math.min(1, dt2 / 0.12);
    PI2.u = borne(PI2.u + borne((a - PI2.af) * k2, -vif * 1.6, vif) * dt2, -0.9, 0.95);
    if (V < 0.7 && vt > 1 && PI2.u < 0.12) PI2.u = 0.12;
    if (vt < 0.4 && V < 1) PI2.u = Math.min(PI2.u, -0.35);
    if (reste < 0.25 && V < 1.2) PI2.u = -0.4;
    if (reste < 3 && reste > 0.25 && V < 0.5 && lim > 0.3) PI2.u = Math.max(PI2.u, 0.1);
    jj.gaz = PI2.u > 0 ? PI2.u : 0; jj.freins = PI2.u < 0 ? -PI2.u : 0;
  }
  function acteur(role) { for (var i = 0; i < g.acteurs.length; i++) if (g.acteurs[i].role === role) return g.acteurs[i]; return null; }

  /* plus de pédale : la deuxième, le frein moteur, le frein à main par touches */
  function sansFreins(jj) {
    var k2 = g.jauges.freins, vb = Math.min(12.5, P.conseil(Math.min(P.long, g.q + 14), 0.75, 0.3));
    if (g.q > g.cible.q - g.cible.long / 2) { jj.freins = 0; jj.gaz = g.q < g.cible.q - (or ? 7 : 9) && v.vitesse < 7 ? 0.7 : 0; jj.freinMain = g.q > g.cible.q - 4 ? 1 : 0; return; }
    if (g.q > g.cible.q - g.cible.long / 2 - 70) vb = Math.min(vb, 10);
    if (k2 < 0.9) { reg.boite = 'manuelle'; if (v.rapport > (vb < 7 && v.vitesse < 8.5 ? 1 : 2) && t - (vise.r || -9) > 0.7) { jj.descendre = true; vise.r = t; } }
    if (v.vitesse > vb) { jj.gaz = 0; jj.freins = Math.min(1, jj.freins + 0.4); if (v.vitesse > vb + 0.6 && Math.abs(v.derive) < 5) jj.freinMain = borne((v.vitesse - vb - 0.4) * 0.16, 0, 0.42) * (Math.floor(t * 2.2) % 2 ? 1 : 0.5); } else if (v.vitesse > vb - 1) jj.gaz = 0; else { jj.gaz = Math.min(jj.gaz, 0.4); }
  }

  /* ---- manœuvres : un tracé que suit le milieu de l’essieu arrière, en avant ou en arrière */
  function suis(tr, vit) {
    var K = C.preparer(M.voiture), L = K.L, c = v.cap * RAD, fx = Math.sin(c), fz = -Math.cos(c), x = v.x - fx * L / 2, z = v.z - fz * L / 2, i, d, mm = 1e9, p, reste, y, ld = tr.vise || 1.4, s = tr.sens;
    if (tr.i === undefined) tr.i = 0;
    for (i = tr.i; i < Math.min(tr.pts.length, tr.i + 40); i++) { d = Math.hypot(tr.pts[i].x - x, tr.pts[i].z - z); if (d < mm) { mm = d; tr.i = i; } else if (d > mm + 1) break; }
    reste = (tr.pts.length - 1 - tr.i) * tr.pas;
    p = tr.pts[Math.min(tr.pts.length - 1, tr.i + Math.round(ld / tr.pas))];
    y = -(p.x - x) * fz + (p.z - z) * fx; d = Math.hypot(p.x - x, p.z - z);
    if (tr.i + ld / tr.pas > tr.pts.length - 1) { var der = tr.pts[tr.pts.length - 1], a2 = der.cap * RAD, ex = ld - reste; y = -(der.x + s * Math.sin(a2) * ex - x) * fz + (der.z - s * Math.cos(a2) * ex - z) * fx; d = ld; }
    var kc = 2 * y / Math.max(0.6, d * d), cible = s * Math.min(tr.lent ? 0.75 : vit, Math.sqrt(Math.max(0, 2 * 0.5 * (reste - 0.05)))), er;
    commandes.direction = borne(Math.atan(L * kc) / C.braquageMax(v, niveau), -1, 1);
    commandes.arriere = s < 0; er = (cible - v.vitesse) * s;
    if (tr.t0 === undefined || Math.abs(v.vitesse) > 0.1) tr.t0 = t;
    if (reste < 0.12 || mm > 3 || t - tr.t0 > 2.5) { commandes.gaz = 0; commandes.freins = 0.6; return Math.abs(v.vitesse) < 0.05; }
    commandes.gaz = borne(0.10 + er * 0.35, 0, 0.6); commandes.freins = er < -0.15 ? borne(-er * 0.35, 0, 0.6) : 0; if (commandes.freins) commandes.gaz = 0;
    if (tr.t === undefined) tr.t = t;
    if (t - tr.t < (tr.lent ? 1.3 : 0.5)) { commandes.gaz = 0; commandes.freins = 0.4; }                                  // le temps de passer la vitesse
    return false;
  }
  /* tracé fait d’arcs et de droites, à partir d’une pose de l’essieu arrière : [{l, r}] r > 0 à droite ; sens −1 en marche arrière */
  function trace(x, z, cap, morceaux, sens) {
    var pts = [], pas = 0.1;
    pts.push({ x: x, z: z, cap: cap });
    morceaux.forEach(function (q) { var n = Math.max(1, Math.round(q.l / pas)), i; for (i = 0; i < n; i++) { var dc = q.r ? sens * pas / q.r * DEG : 0; cap += dc / 2; x += sens * Math.sin(cap * RAD) * pas; z -= sens * Math.cos(cap * RAD) * pas; cap += dc / 2; pts.push({ x: x, z: z, cap: cap }); } });
    return { pts: pts, pas: pas, sens: sens };
  }
  function essieu(p, cap) { var L = C.preparer(M.voiture).L; return { x: p.x - Math.sin(cap * RAD) * L / 2, z: p.z + Math.cos(cap * RAD) * L / 2 }; }
  function renverse(tr) { return { pts: tr.pts.slice().reverse(), pas: tr.pas, sens: -tr.sens }; }
  /* rejoindre une pose depuis là où l’on est, par une courbe douce */
  function rejoins(but, capBut, sens) {
    var c = v.cap, a = essieu(v, c), L = Math.hypot(but.x - a.x, but.z - a.z), n = Math.max(4, Math.round(L / 0.1)), pts = [], i, u, h = L * 0.45 * sens, x1 = a.x + Math.sin(c * RAD) * h, z1 = a.z - Math.cos(c * RAD) * h, x2 = but.x - Math.sin(capBut * RAD) * h, z2 = but.z + Math.cos(capBut * RAD) * h;
    for (i = 0; i <= n; i++) { u = i / n; var w = 1 - u; pts.push({ x: w * w * w * a.x + 3 * w * w * u * x1 + 3 * w * u * u * x2 + u * u * u * but.x, z: w * w * w * a.z + 3 * w * w * u * z1 + 3 * w * u * u * z2 + u * u * u * but.z, cap: capBut }); }
    return { pts: pts, pas: L / n, sens: sens };
  }
  function planGarer() {
    var p = null, i, R, L = C.preparer(M.voiture).L, cp, but, file = [], recul;
    for (i = 0; i < g.objets.length; i++) if (g.objets[i].genre === 'place' && !g.objets[i].etat) p = g.objets[i];
    cp = p.cap; var fx = Math.sin(cp * RAD), fz = -Math.cos(cp * RAD);
    if (p.forme === 'bataille') {
      /* de face : un quart de tour dans la place */
      but = essieu({ x: p.x + fx * 0.05, z: p.z + fz * 0.05 }, cp); R = 6.2;
      var tr = trace(but.x, but.z, cp, [{ l: 1.6, r: 0 }, { l: Math.PI / 2 * R, r: R }, { l: 2, r: 0 }], -1);         // en remontant le temps
      /* trace() recule depuis la place ; on veut l’aller : on le renverse */
      tr = renverse(tr); tr.sens = 1; tr.pts.forEach(function (q) { q.cap = q.cap; });
      file.push({ rejoint: tr.pts[0], sens: 1 }, tr); file.degage = { x: tr.pts[0].x, z: tr.pts[0].z };
      return file;
    }
    /* en créneau, place à droite : on dépasse, on recule en S */
    R = L / Math.tan(C.VOITURES[M.voiture].braquage * RAD * 0.86); var marge = (p.long - GB.l) / 2 - 0.16, De = 2.55, dr = L > 2.5 ? 0.7 : 0, th = 0.3; while (2 * R * (1 - Math.cos(th)) + dr * Math.sin(th) < De) th += 0.005;          // dr : le temps de passer d’une butée à l’autre
    but = essieu({ x: p.x - fx * marge, z: p.z - fz * marge }, cp);
    var sortie = trace(but.x, but.z, cp, [{ l: 0.05, r: 0 }, { l: R * th, r: -R }, { l: dr, r: 0 }, { l: R * th, r: R }, { l: 0.6, r: 0 }], 1);       // la sortie, en avant et à gauche
    recul = renverse(sortie); recul.vise = 0.9; recul.lent = L > 2.5;
    file.push({ rejoint: sortie.pts[sortie.pts.length - 1], cap: cp, sens: 1 }, recul, { rejoint: essieu(p, cp), cap: cp, sens: 1, droit: true });
    return file;
  }
  function manoeuvre() {
    if (!W) { W = planGarer(); W.n = 0; if (g.etape > 0 && v._sortie) { /* d’abord sortir : de la bataille en marche arrière, du créneau en reculant un peu puis en avant */
      var c = v.cap, a = essieu(v, c), tr, w0 = v._sortie, R, th, m1;
      if (w0.forme === 'creneau') {
        m1 = Math.max(0.1, (w0.long - GB.l) / 2 - 0.2 + ((v.x - g.cible0.x) * Math.sin(c * RAD) - (v.z - g.cible0.z) * Math.cos(c * RAD))); R = C.preparer(M.voiture).L / Math.tan(C.VOITURES[M.voiture].braquage * RAD * 0.92); th = Math.acos(1 - 2.6 / (2 * R));
        tr = trace(a.x, a.z, c, [{ l: m1, r: 0 }], -1); a = tr.pts[tr.pts.length - 1];
        W.unshift(tr, trace(a.x, a.z, c, [{ l: R * th, r: -R }, { l: R * th, r: R }, { l: 1, r: 0 }], 1));
      } else {
      tr = trace(a.x, a.z, c, [{ l: 2.6, r: 0 }, { l: Math.PI / 2 * 5.8, r: -5.8 }, { l: 1, r: 0 }], -1); W.unshift(tr); } } }
    var w = W[W.n]; v._sortie = false;
    if (!w) { commandes.gaz = 0; commandes.freins = 0.6; commandes.direction = 0; W.fin = (W.fin || 0) + dt; if (W.fin > 4) W = null; return commandes; }
    if (w.rejoint) { W[W.n] = w = rejoins(w.rejoint, w.cap === undefined ? w.rejoint.cap : w.cap, w.sens); }
    if (suis(w, 1.1)) W.n++;
    return commandes;
  }
  function recule() {
    if (!W && v.vitesse > 0.4) return surRoute(dt);                                                        // d’abord s’arrêter
    if (!W) { var pts = [], q, s = r.nouveau(); for (q = g.q - C.preparer(M.voiture).L / 2; q > Math.max(1, g.cible.q - 6); q -= 0.25) { P.lire(q, s); var w = P.voie(q, 0).d, ec = (g.q - q) / 12; w = ec < 1 ? g.d + (w - g.d) * ec * ec * (3 - 2 * ec) : w; pts.push({ x: s.x - s.tz * w, z: s.z + s.tx * w, cap: s.cap }); } W = { pts: pts, pas: 0.25, sens: -1, vise: 3 }; }
    suis(W, 2); return commandes;
  }
  /* slalom : un chemin par le milieu des portes qui restent, à partir de celle que l’écran montre (après un plongeon, on ne refait pas les premières).
     L’enfant, lui, vise la porte montrée sans penser à la suivante, et ne lève jamais le pouce */
  function slalom(dt2) {
    var z = g.zone, l = e.liste, n = 0, m = 1e9, k2, d, L, w, c;
    function monde(u, w2) { return { x: z.x + z.sx * u - z.sz * w2, z: z.z + z.sz * u + z.sx * w2 }; }
    for (k2 = 0; k2 < l.length && g.cible; k2++) { L = monde(l[k2].u, l[k2].w); d = Math.hypot(L.x - g.cible.x, L.z - g.cible.z) + Math.abs(angle(z.cap + l[k2].cap - g.cible.cap)); if (d < m) { m = d; n = k2; } }
    if (!W || naif && W.n !== n) {
      L = [{ x: v.x, z: v.z }];
      if (g.etape > 1 && !n && !naif) L.push(monde(-54.5, -5.2));
      for (k2 = n; k2 < (naif ? n + 1 : l.length); k2++) { w = l[k2].cap === 0 ? -4.5 : l[k2].cap === 180 ? 14.5 : l[k2].w; L.push(monde(l[k2].u, naif ? l[k2].w : w + (l[k2].w - w) * 1.35)); }
      c = (z.cap + l[k2 - 1].cap) * RAD; d = L[L.length - 1]; L.push({ x: d.x + Math.sin(c) * 9, z: d.z - Math.cos(c) * 9 });
      W = sentier(L, { demi: 1.5 }); W.n = n; if (naif && pil && pil.slalom) pil.suivre(W); else pilote(W, naif ? undefined : or ? 7 : 8, 0.5); pil.slalom = true;
    }
    return pil.maj(v, dt2, null);
  }
  /* glisse : un coup de frein à main, puis un cercle entretenu au gaz et au contre-braquage ; un tour, et on repart dans l’autre sens.
     Il voit la voiture avec retard, et sa main tremble : les coefficients viennent d’une recherche au hasard, sur la vraie conduite */
  function glisse() {
    var z = g.zone, V = Math.hypot(v.v.x, v.v.z), D2, b, d, q, R = { moyen: 0.16, bon: 0.10, debutant: 0.26, enfant: 0.32 }[profil] || 0.16;
    if (!vise.G) vise.G = { s: 1, ph: 0, tour: 0, cap: v.cap, bf: 0, db: 0, f: [], n: 0 };
    D2 = vise.G; D2.f.push(v.derive); b = D2.f.length > Math.round(R / dt) ? D2.f.shift() : D2.f[0]; b = -b * D2.s;
    var c3 = 1 - Math.pow(0.7, dt * 60);                                                            // mêmes filtres à 30 et à 60 images par seconde
    D2.db += ((b - D2.bf) / dt * c3 - D2.db) * (1 - Math.pow(0.8, dt * 60)); D2.bf += (b - D2.bf) * c3;
    D2.tour += angle(v.cap - D2.cap); D2.cap = v.cap; D2.n += (Math.sin(t * 7.3) * 0.5 - D2.n) * (1 - Math.pow(0.9, dt * 60));
    commandes.freinMain = 0; commandes.arriere = false; commandes.freins = 0;
    if (D2.ph === 0) {                                                                             // de l’élan, vers le milieu du quai
      var ex = v.x - z.x, ez = v.z - z.z, u = ex * z.sx + ez * z.sz, w = -ex * z.sz + ez * z.sx, sensU = D2.su || (u < 0 ? 1 : -1), capU, but;
      if (sensU * u > z.long / 2 - 26) sensU = -sensU; D2.su = sensU;
      capU = z.cap + (sensU > 0 ? 0 : 180); but = -D2.s * sensU * 7;                                 // on s’élance du bord d’où le cercle aura toute la place
      q = angle(capU + sensU * borne((but - w) * 5, -50, 50) - v.cap);
      commandes.direction = borne(q / 28, -1, 1); commandes.gaz = Math.abs(q) > 60 ? 0.45 : v.vitesse > 7.5 ? 0.2 : 0.95;
      if (Math.abs(v.derive) > 8) { commandes.direction = borne(v.derive / 24, -1, 1); commandes.gaz = 0.15; }                 // on se redresse d’abord, en contre-braquant
      else if (v.vitesse > 5.2 && Math.abs(q) < 25 && sensU * u < z.long / 2 - 20) { D2.ph = 1; D2.tour = 0; D2.t = t; D2.su = 0; }
    } else if (D2.ph === 1) {                                                                       // un tiers de seconde de frein à main, puis les gaz
      q = t - D2.t; commandes.direction = D2.s; commandes.freinMain = q < 0.31 ? 1 : 0; commandes.gaz = q < 0.31 ? 0.45 : 0.66;
      if (b > 25 && q > 0.1) { D2.ph = 2; D2.t = t; } else if (q > 3) D2.ph = 0;
    } else {
      d = b - 36.9; commandes.direction = borne(D2.s * (-0.266 - 0.0266 * d - 0.0034 * D2.db) + D2.n * 0.1, -1, 1); commandes.gaz = borne(0.597 - 0.011 * d - 0.15 * (V - 9.63), 0, 1);
      if (b > 4 && b < 100 && V > 1) D2.t = t; else if (t - D2.t > 0.5) D2.ph = 0;
      if (Math.abs(D2.tour) > 372) { D2.ph = 0; D2.s = -D2.s; D2.f.length = 0; }
    }
    /* le nez dans les pneus : on recule trois mètres, roues tournées, et on repart */
    if (D2.dos > 0) { D2.dos -= dt; commandes.arriere = true; commandes.direction = 0.6; commandes.gaz = 0.6; commandes.freins = commandes.freinMain = 0; D2.colle = 0; D2.ph = 0; }
    else { D2.colle = V < 0.6 && commandes.gaz > 0.1 ? (D2.colle || 0) + dt : 0; if (D2.colle > 1.2) D2.dos = 1.8; }
    return commandes;
  }

  /* ce que font les mains et les pieds à cet instant */
  function decide() {
    e = M.etapes[Math.min(g.etape, M.etapes.length - 1)];
    if (g.etape !== etape) { if (etape >= 0 && M.etapes[etape].type === 'garer') { v._sortie = M.etapes[etape].place; g.objets.forEach(function (x) { if (x.genre === 'place' && x.etat) g.cible0 = x; }); } etape = g.etape; W = null; vise.av = undefined; commandes.freinMain = 0; reg.devant = null; if (e.type !== 'garer' && e.type !== 'derapage' && !(e.type === 'portes' && !g.parcours)) neufPilote(); }
    if (g.question) { if (!vise.q) vise.q = t; if (t - vise.q > 2) { g.agir('reponse', profil === 'debutant' ? 0 : naif ? ((o.graine || 1) + g.compteurs.reponses) % 3 : g.question.bonne); vise.q = 0; } }
    if (e.type === 'garer') j = manoeuvre(); else if (e.type === 'reculer') j = recule(); else if (e.type === 'derapage') j = glisse(); else if (e.type === 'portes' && !g.parcours) j = slalom(dt); else if (e.type === 'questions') { j = commandes; j.gaz = 0; j.freins = reg.autoGaz ? 0 : 0.5; j.direction = 0; } else if (g.parcours) j = surRoute(dt); else { j = commandes; j.gaz = 0; j.freins = 0.4; j.direction = 0; }
    return j;
  }
  if (jeu) {
    t = 0; var remises = jeu.remises;
    return function (dt2) {
      dt = dt2; t += dt;
      if (g.fini) { commandes.gaz = 0; commandes.freins = 0.6; commandes.direction = 0; return commandes; }
      if (jeu.remises !== remises) { remises = jeu.remises; W = null; PI2.u = 0; if (pil && pil.oublier) pil.oublier(jeu.q); }
      return decide();
    };
  }

  for (t = 0; t < (o.duree || M.duree * 60 * 3 + 120); t += dt) {
    m.t = t; decide();
    if (!g.guide) reg.parcours = null;
    var ordres = C.aider(v, j, m, reg);
    C.pas(v, ordres, m, dt);
    g.maj(v, null, dt); rep.images++;
    for (k = 0; k < v.evenements.length; k++) { var x = v.evenements[k]; if (x.t === 'choc' && x.force >= 1) { rep.chocs++; if (o.journal) o.journal('choc', t, x, g, v); } rep.evenements[x.t] = (rep.evenements[x.t] || 0) + 1; }
    v.evenements.length = 0;
    for (k = 0; k < g.evenements.length; k++) { x = g.evenements[k]; rep.evenements['g:' + x.t] = (rep.evenements['g:' + x.t] || 0) + 1; if (o.journal) o.journal(x.t, t, x, g, v); }
    g.evenements.length = 0;
    if (g.fini) { fini = true; break; }
    /* replacement, comme le jeu (§ 5.6) : loin de la route 2 s, coincé 4 s ; au même endroit deux fois, on repart après l’obstacle */
    if (g.parcours && (e.type !== 'reculer')) {
      P.proche(v.x, v.z, v.y, S1, K1);
      loin = S1.d > S1.ld + S1.ad + 12 || S1.d < -S1.lg - S1.ag - 12 || Math.abs(v.roulis) > 60 ? loin + dt : 0;
      if (Math.hypot(v.x - pose.x, v.z - pose.z) > 1.5 || (op && op.vitesse < 0.5) || (j.gaz < 0.1 && !j.arriere)) { pose.x = v.x; pose.z = v.z; pose.t = t; } colle = t - pose.t;
      /* il cogne, recule, recommence au même endroit : au bout de 25 s sans avancer, un joueur appuie sur « Me replacer » */
      if (Math.abs(S1.q - avance.q) > 6 || (op && op.vitesse < 0.5) || e.type === 'garer') { avance.q = S1.q; avance.t = t; }
      if (loin > 2 || colle > 5 || t - avance.t > 25) {
        if (t - avance.t > 25) { dernier.n = Math.max(1, dernier.n); dernier.q = S1.q; } avance.t = t;
        loin = colle = 0; pose.t = t; rep.replaces++; rep.coince.push(Math.round(S1.q)); dernier.n = Math.abs(S1.q - dernier.q) < 30 ? dernier.n + 1 : 0; dernier.q = S1.q;
        var qr = borne(S1.q + (dernier.n ? 8 * dernier.n : -15), 3, P.long - 3); P.lire(qr, S1); var wr = P.voie(qr, 0).d;
        C.replacer(v, { x: S1.x - S1.tz * wr, y: S1.y, z: S1.z + S1.tx * wr, cap: S1.cap, q: qr, cause: 'pilote' }); K1 = { vers: qr }; pil.oublier(qr);
        PI2.u = 0;
        if (o.journal) o.journal('REPLACE', t, { q: qr }, g, v);
      }
    }
    if (o.chaque && o.chaque(v, t, j, g) === false) break;
  }
  rep.temps = t; rep.bilan = g.bilan(); rep.g = g; rep.v = v; rep.fini = fini;
  return rep;
}

module.exports = { joue: joue, conduis: joue, allure: allure, sentier: sentier };
