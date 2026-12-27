/*
 * GGgames — Corniche : le jeu au volant (cahier : docs/JEU-VOITURE.md, § 3.4, 5.1, 5.6, 7.4 et 8.1, pièce J8).
 *
 *   GG.sim.voitureJeu.lancer({ mission, voiture, garage:{teinte, collant, dessin}, reglages, donnees, corniche, accord, reprise, gardee, tour, carnet, noter, garder, regler, surFin }) → Promise
 *       l’assemblage : l’écran, le monde, la route, la voiture, les commandes, les sons, l’affichage, la pause et le bilan. Contrat : § 8.1 du cahier.
 *   GG.sim.voitureJeu.partie({ route, mission, voiture, reglages, graine, reprise, trafic, carnet }) → P
 *       une partie sans image ni son (essayée dans Node, tests/test_voiture_jeu.js) : P.pas(dt, commandes), P.evenements, P.replacer(cause, plusLoin), P.resultat()
 *   GG.sim.test { etat(), avancer(s, muet), commander(fn), camera(nom), jeu() }        les bancs d’essai ; posé à chaque lancement (l’avion pose le sien)
 *
 * L’ordre d’une image : commandes → aides → physique → règles de la mission → circulation → événements → caméra → monde, route, rue, voitures → dessin → affichage → sons.
 * Le téléphone est lu une seule fois, au début : la roue, le volant de l’habitacle et l’horizon bougent dans la même image.
 * Rien n’est alloué dans la boucle, sauf un petit objet par événement.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  var MOD = {}, THREE = null, jeu = null, refusDit = false;
  var ESP = '\u00a0', RAD = Math.PI / 180, DEG = 180 / Math.PI;
  var min = Math.min, max = Math.max, abs = Math.abs, sqrt = Math.sqrt, sin = Math.sin, cos = Math.cos, exp = Math.exp, atan2 = Math.atan2;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function angle(a) { return (a % 360 + 540) % 360 - 180; }
  function esc(t) { return GG.esc ? GG.esc(String(t)) : String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function virgule(v, n) { return v.toFixed(n).replace('.', ','); }
  /* « 0,6 s de retard » : un moins ne dit à personne s’il va plus vite */
  function retard(x, juste) { return abs(x) < 0.05 ? juste : virgule(abs(x), 1) + ESP + 's ' + (x < 0 ? 'de retard' : 'd’avance'); }
  function capitale(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function signe(v, n) { var k = Math.pow(10, n), r = Math.round(v * k) / k; return (r > 0 ? '+' : r < 0 ? '−' : '') + virgule(abs(r), n); }
  function milliers(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u202f'); }
  function montre(s) { s = max(0, s); var m = Math.floor(s / 60), r = Math.floor(s % 60); return m + ':' + (r < 10 ? '0' : '') + r; }
  function rues(n, mot) { return n + ESP + (n > 1 ? 'rues' : 'rue') + (mot ? ' ' + mot + (n > 1 ? 's' : '') : ''); }
  /* un nom de rue trop long pour le bandeau s’abrège comme sur les plaques */
  var ABREGE = [['Avenue', 'Av.'], ['Boulevard', 'Bd'], ['Promenade', 'Prom.'], ['Route', 'Rte'], ['Chemin', 'Ch.'], ['Maréchal', 'Mal'], ['Général', 'Gal'], ['Président', 'Pdt'], ['Commandant', 'Cdt'], ['Capitaine', 'Cne'], ['Docteur', 'Dr'], ['Professeur', 'Pr'], ['Saint-', 'St-'], ['Sainte-', 'Ste-']];
  function court(n, m) { for (var i = 0; i < ABREGE.length && n.length > (m || 21); i++) n = n.replace(ABREGE[i][0], ABREGE[i][1]); return n; }
  /* une distance se lit partout au même arrondi : sur la carte, sur l’écran de bord ; 0 : on y est */
  function arrondi(d) { return d >= 975 ? Math.round(d / 100) * 100 : d >= 95 ? max(100, Math.round(d / 50) * 50) : d < 8 ? 0 : Math.round(d / 10) * 10; }
  function metres(d) { d = arrondi(d); return d >= 1000 ? virgule(d / 1000, 1) + ESP + 'km' : d ? d + ESP + 'm' : 'Ici'; }
  function rien() { /* rien */ }

  /*
   * Les manœuvres d’un parcours, comme les vit celui qui conduit : [{ q, fin (la flèche reste jusque-là), cote -1|0|1, coin (on change de rue), genre, sortie, rue }]. La route note à part chaque courbe et
   * chaque carrefour ; lui ne tourne qu’une fois. L’anneau d’un giratoire n’est pas une épingle, et l’épingle au milieu de laquelle on change de rue reste une seule
   * manœuvre, au nom de la rue où elle mène.
   */
  function manoeuvres(Q, r) {
    var E = Q.evenements, S = r.nouveau(), l = [], i, k, e, m, p;
    function anneau(c) { var t = r.troncon(c >> 1); return t.long < 120 && r.noeud(t.na).genre === 2 && r.noeud(t.nz).genre === 2 && !r.permis(c ^ 1); }
    function bout(q, sens) { do { q += 2; Q.lire(q, S); } while (q < Q.long && S.courbure * sens > 0.012); return q; }
    function cap(c) { var t = r.troncon(c >> 1), u = min(10, t.long / 2); r.lire(c >> 1, c & 1 ? t.long - u : u, S); return S.cap + (c & 1 ? 180 : 0); }
    function ecart(a, b) { return ((a - b) % 360 + 540) % 360 - 180; }
    /* combien de sorties jusqu’à celle que l’on prend : à un même endroit de l’anneau, la plus à droite vient d’abord */
    function sorties(c, prise, der) {
      var t = r.troncon(c >> 1), n = 0, a = cap(c), b = der ? ecart(cap(prise), a) : 0;
      r.noeud(c & 1 ? t.na : t.nz).codes.forEach(function (x) { if (x >> 1 !== c >> 1 && r.permis(x) && !anneau(x) && (!der || x === prise || ecart(cap(x), a) > b)) n++; });
      return n;
    }
    /* la route traverse le carrefour en zigzag et repart comme elle est venue : on va tout droit, sauf si un vrai virage de l’autre côté est annoncé tout près */
    function file(e, k) {
      var g = e.genre === 'gauche' ? -1 : 1, n = E[k + 1], o = E[k - 1], u, a, b = 0, m = 0;
      if (n && /gauche|droite/.test(n.genre) && n.genre !== e.genre && n.q - e.q < 30 || o && /gauche|droite/.test(o.genre) && o.genre !== e.genre && e.q - o.q < 30) return false;
      Q.lire(max(0, e.q - 30), S); a = S.cap;
      for (u = -25; u <= 20; u += 5) { Q.lire(borne(e.q + u, 0, Q.long), S); b += ecart(S.cap, a) * g; a = S.cap; if (u === -20) m = b; }
      return min(b, b - m) < 20;
    }
    for (i = 0; i < E.length; i++) {
      e = E[i]; if (e.q < 8 && e.genre !== 'arrivee') continue;                                      /* sous les roues au départ */
      if ((e.genre === 'gauche' || e.genre === 'droite') && file(e, i)) e = { q: e.q, genre: 'tout-droit', rue: e.rue };
      p = l[l.length - 1]; m = { q: e.q, fin: e.q, bout: e.q, cote: /gauche|-g$/.test(e.genre) ? -1 : /droite|-d$/.test(e.genre) ? 1 : 0, coin: e.genre === 'gauche' || e.genre === 'droite', genre: e.genre, sortie: 0, rue: e.rue };
      if (e.genre === 'giratoire') {
        for (k = 0; k < Q.codes.length - 1 && (Q.bornes[k + 1] < e.q || !anneau(Q.codes[k])); k++);
        for (; k < Q.codes.length - 1 && anneau(Q.codes[k]); k++) m.sortie += sorties(Q.codes[k], Q.codes[k + 1], !anneau(Q.codes[k + 1]));
        m.fin = m.bout = max(e.q, Q.bornes[k]);
        if (p && /^epingle/.test(p.genre) && p.bout > e.q) l.pop();
      } else if (m.cote && /^epingle/.test(e.genre)) {
        if (p && p.genre === 'giratoire' && e.q < p.fin) continue;
        m.bout = bout(e.q, m.cote); m.fin = e.q + 0.6 * (m.bout - e.q);                            /* tant que l’on tourne encore, la suivante attend */
        if (p && p.cote === m.cote && e.q - p.q < 12) { m.q = p.q; m.rue = p.rue; m.coin = p.coin; l.pop(); }
      } else if (m.cote && p && p.cote === m.cote && (e.q < p.bout + 3 || e.q - p.q < 8)) { p.rue = e.rue || p.rue; p.coin = true; p.fin = max(p.fin, e.q); continue; }
      l.push(m);
    }
    return l;
  }

  /* ================================================================
   * 1. La partie : physique, aides, règles, circulation, retour sur la route. Pur calcul.
   * ================================================================ */
  var KM_TOTAL = 95, MANOEUVRES = { garer: 1, reculer: 1, derapage: 1 };

  /* En balade, personne ne trace la route : on suit celle où l’on est, tout droit aux carrefours, sur quelques kilomètres. Elle sert au guide de voie, au
     compteur (limite de vitesse), à la petite carte. debut : un code, ou les codes déjà annoncés, que l’on prolonge. Une rue sans issue n’est jamais proposée
     tant qu’une autre continue ; une rue déjà prise tente moins, pour ne pas tourner en rond. mur : la rue est fermée au bout, et l’on ne peut que faire demi-tour. */
  function filDepuis(r, debut, u, voulu, deja) {
    var codes = debut.length ? debut.slice() : [debut], vus = {}, code = codes[0], long = (code & 1) ? u : r.troncon(code >> 1).long - u, n, l, i, s, m, note, rue, vif, mur = false, t, Q;
    for (i = 0; i < codes.length; i++) { vus[codes[i] >> 1] = 1; if (i) long += r.troncon(codes[i] >> 1).long; }
    for (code = codes[codes.length - 1]; long < voulu; codes.push(code), long += r.troncon(code >> 1).long) {
      n = r.fin(code); l = r.sorties(n, code); s = null; m = 1e9; rue = r.troncon(code >> 1).rue; vif = r.vivant(code);
      for (i = 0; i < l.length; i++) {
        t = l[i].code >> 1; if (vif && !r.vivant(l[i].code)) continue;
        note = abs(l[i].angle) + (l[i].rue === rue && rue ? -40 : 0) + (l[i].classe === 'A' ? 0 : l[i].classe === 'B' ? 12 : 45);
        if (abs(l[i].angle) > 140) note += 90; else if (abs(l[i].angle) > 100) note += 40;
        if (!r.vivant(l[i].code)) note += 500;
        note += 200 * nb(vus[t], 0) + 30 * min(5, nb(deja && deja[t], 0));
        if (note < m) { m = note; s = l[i].code; }
      }
      if (s === null) { mur = true; break; }
      code = s; vus[code >> 1] = nb(vus[code >> 1], 0) + 1;
    }
    Q = r.parcours(codes, u); if (Q) { Q.mur = mur; Q.depuis = 0; }
    return Q;
  }

  /* En ville, deux douzaines de voitures dans quatre cents mètres font un bouchon : amusant une minute. Une course contre la montre en croise moins */
  function plafond(M) { var m = 18; if (M.fragile) m = 13; M.objectifs && M.objectifs.forEach(function (o) { var t = o.test && o.test.type; if (t === 'temps' || t === 'avance') m = 13; else if (t === 'regularite') m = 9; }); return m; }
  MOD.plafond = plafond;
  function creerPartie(o) {
    var r = o.route, M = o.mission, R = o.reglages || {}, libre = !!M.libre, C = GG.sim.conduite, id = o.voiture || M.voiture;
    var niveau = R.niveau === 'realiste' ? 'realiste' : R.niveau === 'normal' ? 'normal' : 'assiste';
    if (M.niveauMin && niveau === 'assiste') niveau = M.niveauMin;
    var FI = C.VOITURES[id], GB = FI.gabarit, AVANT = GB.porteAv + FI.empattement / 2;
    var P = {
      mission: M, libre: libre, voiture: id, route: r, fiche: FI, niveau: niveau, realiste: niveau === 'realiste', g: null, c: null, v: null, fil: null, evenements: [], t: 0, temps: 0, q: 0, d: 0,
      voile: 0, remise: null, propose: false, remises: 0, bon: null, arretPieton: 0, cartes: [], vus: null, km: 0, chocs: 0, fini: null, tFini: 0, pret: false, mouille: nb(M.mouille, 0), pluie: 0, nuit: 0, phares: 0, limite: 0, conduit: false, klaxon: 0
    };
    var S1 = r.nouveau(), K1 = {}, S2 = r.nouveau(), i;
    var milieu = { sol: r.sol, contacts: r.contacts, mobiles: mobiles, mouille: P.mouille, vent: null, t: 0 }, L1 = [], L2 = [];
    /* les vitesses au conducteur : ni en « Assisté », ni quand il ne fait que tourner */
    function boiteDe() { return R.boite === 'manuelle' && niveau !== 'assiste' && !R.autoGaz ? 'manuelle' : 'auto'; }
    var regl = { niveau: niveau, autoGaz: !!R.autoGaz, boite: boiteDe(), parcours: null, devant: null, vitesse: 0, limite: false };
    var J = { direction: 0, gaz: 0, freins: 0, freinMain: 0, monter: false, descendre: false, arriere: false };
    var CT = { nuit: 0, pluie: 0, camera: null, phares: 0, autres: [], parcours: null, repos: 0 };
    P.regl = regl; P.milieu = milieu; P.ct = CT;

    function dit(t, x) { x = x || {}; x.t = t; P.evenements.push(x); }

    /* deux listes à part : chacun garde les siennes, la physique lit les deux bout à bout */
    function mobiles(x, z, y, rayon, liste) {
      var n = 0, a, k;
      if (P.c) { a = P.c.mobiles(x, z, y, rayon, L1); for (k = 0; k < a; k++) liste[n++] = L1[k]; }
      if (P.g && P.g.mobiles) { a = P.g.mobiles(x, z, y, rayon, L2); for (k = 0; k < a; k++) liste[n++] = L2[k]; }
      return n;
    }

    /* ---------- le départ */
    function departLibre() {
      var L = M.depart && M.depart.t >= 0 ? M.depart : r.lieu(M.depart && M.depart.lieu || 'eze-village') || r.lieu('eze-village'), a, b, s, w;
      var c0 = L.t * 2, c1 = c0 + 1, ok = function (c) { return r.permis(c) && (r.vivant(c) || !r.vivant(c ^ 1)); };
      a = ok(c0) ? filDepuis(r, c0, L.u, 3000) : null; b = ok(c1) ? filDepuis(r, c1, L.u, 3000) : null;
      P.fil = !b || a && a.long >= min(b.long, 2600) ? a : b; if (!P.fil) P.fil = a || b;
      s = P.fil.lire(min(12, P.fil.long / 3), S1); w = P.fil.voie(min(12, P.fil.long / 3), 0).d;
      return { x: s.x - s.tz * w, y: s.y, z: s.z + s.tx * w, cap: s.cap, q: min(12, P.fil.long / 3), vitesse: 0 };
    }
    var D;
    if (libre) { milieu.sol = r.sol; D = departLibre(); } else {
      P.g = GG.sim.missionsVoiture.creer({ mission: M, route: r, parcours: o.parcours || undefined, graine: o.graine || 1, reprise: o.reprise || undefined, realiste: P.realiste });
      D = P.g.depart; milieu.sol = P.g.sol; milieu.contacts = P.g.contacts;
      if (o.reprise) D = P.g.reprendre(null) || D;
    }
    P.v = C.creer(id, { x: D.x, y: D.y, z: D.z, cap: D.cap, q: D.q, vitesse: D.vitesse || 0, charge: M.charge, graine: o.graine || 1, moteur: true });
    if (P.g && P.g.preparer) P.g.preparer(P.v); if (M.reservoir !== undefined && R.autoGaz && niveau === 'assiste' && !P.g.passage()) P.v.carburant *= 1.12;      /* pédales automatiques : un fond de bidon en plus au départ, le dosage n’est pas dans ses mains */
    P.depart = { x: D.x, y: D.y, z: D.z, cap: D.cap, q: nb(D.q, 0) };
    P.bon = { x: D.x, y: D.y, z: D.z, cap: D.cap, q: nb(D.q, 0) };
    var bonneSuite = { x: D.x, y: D.y, z: D.z, cap: D.cap, q: nb(D.q, 0) };

    if (o.trafic !== false && GG.sim.trafic) {
      P.c = GG.sim.trafic.creer({ route: r, graine: (o.graine || 1) * 7 + 3, densite: nb(o.densite, nb(M.trafic, 0)), plafond: plafond(M), pietons: nb(o.pietons, M.ferme ? 0 : 0.7), cyclistes: nb(o.cyclistes, M.ferme || !M.trafic ? 0 : plafond(M) < 10 ? 0.25 : 0.6), heure: nb(M.heure, 15), conduite: C });
      if (M.ferme && P.c.fermer) P.c.fermer(true);
    }

    /* ---------- balade : les rues parcourues, les belvédères */
    var carnet = o.carnet || {}, vuL = {}, deja = {}, tAvant = -1, belles = [], versionR = (r.index && r.index.version) || nb(o.version, 0);
    P.vus = { v: versionR, l: [], km: 0 };
    if (carnet.vus && carnet.vus.v === versionR && carnet.vus.l) { P.vus.l = carnet.vus.l.slice(); P.vus.km = nb(carnet.vus.km, 0); }
    P.vus.l.forEach(function (t) { vuL[t] = 1; });
    (o.lieux || []).forEach(function (l) { if (l.genre === 'belvedere') belles.push(l); });
    var dejaCarte = {}; (carnet.cartes || []).forEach(function (c) { dejaCarte[c] = 1; });
    /* le belvédère devant lequel on est, s’il manque encore au carnet : le voilà trouvé */
    function trouve() { var v = P.v, k, b, d; for (k = 0; k < belles.length; k++) { b = belles[k]; d = (b.x - v.x) * (b.x - v.x) + (b.z - v.z) * (b.z - v.z); if (d < 1600 && !dejaCarte[b.id]) { dejaCarte[b.id] = 1; P.cartes.push(b.id); return b; } } return null; }
    function carnetMaj(dt) {
      var v = P.v, s = v.route, t = s ? s.t : -1, e = P.g && M.etapes[P.g.etape], b;
      if (t >= 0 && t !== tAvant && v.surRoute) {
        if (tAvant >= 0 && !vuL[tAvant]) { vuL[tAvant] = 1; P.vus.l.push(tAvant); P.vus.km += r.troncon(tAvant).long / 1000; }
        tAvant = t; deja[t] = nb(deja[t], 0) + 1;
      }
      /* arrêté devant une vue : une carte postale. Si la mission demande justement de la photographier, c’est la photo du joueur qui la donne */
      P.arretBeau = abs(v.vitesse) < 0.6 && !(e && e.type === 'photo') ? nb(P.arretBeau, 0) + dt : 0;
      if (P.arretBeau > 0.8 && (b = trouve())) dit('carte', { id: b.id, nom: b.nom, x: b.x, y: b.y, z: b.z, cap: nb(b.vue, b.cap) });      /* cap : le sens de la route ; vue : ce qu’il y a à regarder */
    }
    /* le belvédère le plus proche encore caché : on dit seulement qu’il y en a un par ici */
    P.belvedere = function (portee) { var v = P.v, k, b, d, m = portee * portee, s = null; for (k = 0; k < belles.length; k++) { b = belles[k]; if (dejaCarte[b.id]) continue; d = (b.x - v.x) * (b.x - v.x) + (b.z - v.z) * (b.z - v.z); if (d < m) { m = d; s = b; } } P.belvD = sqrt(m); return s; };

    /* ---------- où en est-on sur la route ? */
    var horsFil = 0, dernierFil = 0;
    function situe(dt) {
      var v = P.v, g = P.g, Q = g ? g.parcours : P.fil, s;
      if (g) { P.q = nb(g.q, 0); P.d = nb(g.d, 0); P.limite = nb(g.jauges.limite, 0); return; }
      if (!Q) return;
      s = Q.proche(v.x, v.z, v.y, S1, K1);
      if (s && abs(s.d) < 16) { P.q = s.q; P.d = s.d; P.limite = Q.limite(s.q); if (v.vitesse > 2 && cos((v.cap - s.cap) * RAD) < -0.2) horsFil += dt; else horsFil = 0; } else horsFil += dt;
      dernierFil += dt;
      if (P.remise || dernierFil <= 2) return;
      var code, i, neuf = null;
      if (horsFil > 0.8) {                                                           /* il a pris une autre rue : on repart de celle où il est, dans le sens où il va */
        dernierFil = 0; s = r.proche(v.x, v.z, v.y, S2, {}); if (!s) return;
        code = s.t * 2 + (cos((v.cap - s.cap) * RAD) >= 0 ? 0 : 1); i = r.troncon(s.t);
        if (!r.permis(code) && r.permis(code ^ 1) && (v.vitesse < 1 || r.noeud(i.na).genre === 2 && r.noeud(i.nz).genre === 2)) code ^= 1;      /* sur un anneau, on ne tourne que d’un côté */
        neuf = filDepuis(r, code, s.u, 3000, deja);
      } else if (s && s.t >= 0 && !Q.mur && Q.long - P.q < 700) {                    /* il la suit : la même, prolongée */
        dernierFil = 0; for (i = 0; i + 1 < Q.codes.length && Q.bornes[i + 1] <= P.q; i++);
        if (Q.codes[i] >> 1 === s.t) neuf = filDepuis(r, Q.codes.slice(i), s.u, 3000, deja);
      }
      if (neuf) { P.fil = neuf; K1 = { vers: 0 }; horsFil = 0; P.q = 0; }
    }

    var ECO = (M.montre || []).indexOf('carburant') >= 0 || (M.montre || []).indexOf('energie') >= 0;      /* le gaz automatique ne doit pas faire perdre une mission de sobriété */
    /* « Je ne fais que tourner » : la voiture se présente d’elle-même au bon endroit, à la bonne allure. À l’arrêt pour attendre, répondre ou cadrer, garder le frein n’est pas demander la marche arrière */
    function allureAuto() {
      var g = P.g, c = g && g.cible, e = g && M.etapes[min(g.etape, M.etapes.length - 1)], reste, n;
      regl.vitesse = 0; regl.eco = ECO; regl.arriereAuto = !(e && e.type === 'attendre' || g && (g.question || g.viseur)); regl.autoGaz = !!R.autoGaz && (!g || g.guide !== false && !(e && MANOEUVRES[e.type]));
      regl.limite = regl.autoGaz && !M.ferme;      /* c’est elle qui tient les gaz : elle respecte les panneaux */
      if (!regl.autoGaz || !g) return;
      if (g.allure > 0) { regl.vitesse = g.allure; return; }      /* l’étape dit elle-même à quelle allure la tenir */
      if (e && (e.type === 'attendre' || e.type === 'questions')) { regl.vitesse = 0.01; return; }
      if (e && e.type === 'portes') regl.vitesse = 11.5;
      if (e && e.type === 'suivre') { for (n = 0; n < g.acteurs.length && g.acteurs[n].role !== (e.role || 'ami'); n++); regl.vitesse = max(3, (n < g.acteurs.length ? g.acteurs[n].v : 14) + 0.25 * (nb(g.ecart, 30) - 34)); return; }      /* il garde ses trente mètres */
      if (e && e.type === 'chrono' && e.moyenne) { regl.vitesse = 0.8 + borne(e.moyenne / 3.6 * (1 - 0.09 * nb(g.ecart, 0)), 3, e.moyenne / 3.6 * 1.9); return; }      /* en retard, il allonge un peu */
      if (e && e.type === 'voir') { reste = c && c.q >= 0 ? c.q - P.q : 1e9; if (reste < 90 && reste > -40) regl.vitesse = sqrt((e.vmax / 3.6 - 1) * (e.vmax / 3.6 - 1) + 2 * 1.2 * max(0, reste - 40)); return; }      /* il ralentit pour la vue, pas pour toute la route */
      if (!c || !(c.q >= 0)) return;
      if (c.genre === 'arret') reste = c.q - P.q - (e && e.ligne ? AVANT + 0.75 : 4);
      else if (c.genre === 'client') reste = c.q - P.q - 3.5;
      else if (c.genre === 'vue' && e && e.type === 'photo') reste = c.q - P.q;
      else if (c.genre === 'porte') reste = c.q - P.q;
      else return;
      reste = max(0, reste); reste = reste < 0.15 ? 0.01 : max(0.35, sqrt(2 * 1.5 * reste) * (reste < 6 ? 0.8 : 1));
      regl.vitesse = regl.vitesse ? min(regl.vitesse, reste) : reste;
    }

    /* les feux du parcours. La ligne est au bout de la rue, pas au milieu du carrefour. Un feu à quelques mètres du précédent n’est pas un endroit où s’arrêter : on ne saurait où ranger la
       voiture, et deux feux qui alternent la tiendraient là pour toujours */
    var feux = [], feuxDe = null, SF = {}, KF = {}, tenu = -1;
    function recense(Q) {
      var i, q, t, av = -99; feuxDe = Q; feux.length = 0; if (!Q) return;
      for (i = 0; i + 1 < Q.codes.length; i++) {
        t = Q.codes[i] >> 1; if (r.noeud(r.fin(Q.codes[i])).genre !== 3 || r.troncon(t).long < AVANT + 3) continue;
        for (q = Q.bornes[i + 1]; q > Q.bornes[i] && Q.lire(q, SF).t !== t; q -= 0.5);
        if (q > Q.bornes[i] && q - av > 16) { feux.push({ code: Q.codes[i], q: q }); av = q; }
      }
    }
    /* quand c’est elle qui tient les pédales : du nez de la voiture au bout de la rue où attendre, 1e9 s’il n’y a pas lieu. À l’orange, on s’arrête si l’on en a la place ; on n’en repart pas */
    function auFeu() {
      var i, d, k, f;
      if (P.c && !M.ferme) for (i = 0; i < feux.length; i++) {
        f = feux[i]; d = f.q - P.q - AVANT; if (d < -3) continue; if (d > 60) break; k = P.c.feu(r.fin(f.code), f.code);
        if (d < 2.6) { if (!f.passe || P.v.vitesse < 1) f.passe = k; continue; } f.passe = '';      // arrêté sur la ligne, c’est la couleur au moment de repartir qui compte
        if (k === 'rouge' || k === 'orange' && (tenu === i || P.v.vitesse * P.v.vitesse < 5.2 * (d - 3.2))) { tenu = i; return d; }
      }
      tenu = -1; return 1e9;
    }
    /* Le reproche vaut pour le feu de sa rue, rouge au moment de passer la ligne. Là où deux rues se rejoignent, on longe la fin de l’autre et son feu à elle ; au coin d’une rue courte, on
       passe à l’orange et le rouge vient pendant que l’on tourne : rien à redire */
    function pasEnFaute() {
      var Q = regl.parcours, v = P.v, s, i, code; if (!Q || abs(P.d) > 6) return false;
      s = r.proche(v.x, v.z, v.y, SF, KF); if (!s) return false;
      code = s.t * 2 + (cos((v.cap - s.cap) * RAD) < 0 ? 1 : 0);
      for (i = 0; i < feux.length; i++) if (feux[i].code === code && abs(feux[i].q - P.q) < 40 && feux[i].passe && feux[i].passe !== 'rouge') return true;
      for (i = 0; i < Q.codes.length; i++) if (Q.codes[i] === code && Q.bornes[i] < P.q + 40 && (i + 1 >= Q.codes.length || Q.bornes[i + 1] > P.q - 40)) return false;
      return true;
    }
    /* ---------- s’écarter : on serre à droite pour croiser dans une rue juste, on contourne ce qui est posé sur la chaussée. C’est le guide de voie qui le fait :
       sans lui, l’aide ramènerait la voiture au milieu, sur le rocher ou contre celle d’en face */
    var S3 = r.nouveau(), bouche = 0, lambin = 0, repos = 0, fige = 0, FIDELES = { convoi: 1, ami: 1, ouvreur: 1, camera: 1, gene: 1 }; P.degages = 0;
    /* Un cycliste : on ne le suit pas pendant deux kilomètres. Voie d’en face libre, route visible : le guide s’écarte d’un bon mètre, passe, et se rabat.
       Ceux de la circulation comme celui de la mission : sinon, il ramènerait la voiture contre lui, et l’étoile du dépassement serait perdue d’avance */
    var velo = null, VELO = { id: 0, but: 0, pres: false, cede: false }, bord = 9, SUIT = { m: 0, d: 0, distance: 0, vitesse: 0, genre: 'cycliste' }, sien = null, tVelo = 0;
    /* Le temps qu’il faudra pour passer et se rabattre, 0 s’il ne faut pas y aller : une voiture devant lui qui ne nous laisse pas la place de rentrer, ou la chaussée trop étroite là où
       l’on sera côte à côte (un rétrécissement, le nez d’un terre-plein). Lui garde sa distance au bord droit. On prend de la marge pour s’engager : une fois parti, on n’hésite pas */
    function passage(b, m, serre, tx, tz) {
      var v = P.v, Q = regl.parcours, w = min(P.limite, v.vitesse + 3) - b.v, k, l, i, a, x, z, n, T, fin;
      if (w < (velo ? 0.6 : 1.5)) return 0; T = (m + 5.5) / w;
      for (k = 0; k < 2; k++) for (l = k ? (P.g ? P.g.acteurs : VIDE) : (P.c ? P.c.autos : VIDE), i = 0; i < l.length; i++) {
        a = l[i]; if (!a.actif || a.role === 'cycliste' || cos((a.cap - v.cap) * RAD) < 0.5) continue;
        x = a.x - v.x; z = a.z - v.z; n = x * tx + z * tz; if (n < 2 || n > 30 + 2.5 * v.vitesse || abs(-x * tz + z * tx) > 4) continue;
        x = 13 - (n - m); z = a.v - b.v; if (x > z * T) { if (z < 0.7) return 0; T = x / z; }
      }
      w = (m + 5.5) / T; k = 1 + b.v / w; i = ((m - 4) * k - 5) * (velo ? 1 : 0.7); fin = (m + 4) * k * (velo ? 1 : 1.25) + 4; if (fin > 130) return 0;
      for (bord = 9, n = 0; n <= fin; n += 6) {
        Q.lire(min(Q.long, P.q + n), S3); if (n < 8 + 1.2 * v.vitesse) bord = min(bord, S3.lg);
        if (n >= i && S3.lg + S3.ld < serre + GB.L + (sien ? 1.65 : 1.4) || !velo && n < 66 && abs(S3.courbure) > 0.03) return 0;
      }
      return T;
    }
    /* sur une large chaussée, on passe à un bon mètre de lui sans quitter notre moitié : ceux d’en face n’y sont pour rien, il suffit que personne ne soit à notre gauche */
    function chezNous(d, m, tx, tz) {
      var l = P.c ? P.c.autos : VIDE, i, a, x, z, av, L = GB.L / 2; if (d - L < 0.1) return false;
      for (i = 0; i < l.length; i++) {
        a = l[i]; if (!a.actif) continue; x = a.x - P.v.x; z = a.z - P.v.z; av = x * tx + z * tz; if (av < -7 || av > m + 8) continue;
        x = P.d - x * tz + z * tx; if (x > -1.5 && x < d + L && x + a.large / 2 > d - L - 0.3) return false;
      }
      bord = -0.05; return true;
    }
    function doubler(tx, tz) {
      var v = P.v, Q = regl.parcours, l, i, k, n, a, x, z, av, dc, w, b = null, m = 60, L = GB.L / 2, dcB = 0, serre = 0, id2; sien = null;
      if (P.regl.niveau === 'realiste' && !regl.autoGaz) { velo = null; return; }
      for (n = 0; n < 2; n++) for (l = n ? (P.g ? P.g.acteurs : VIDE) : (P.c ? P.c.cyclistes : VIDE), i = 0; i < l.length; i++) {
        a = l[i]; if (!a.actif || n && a.role !== 'cycliste' || cos((a.cap - v.cap) * RAD) < 0.6 || abs(a.y - v.y) > 3) continue; x = a.x - v.x; z = a.z - v.z; av = x * tx + z * tz;
        if (av < -5.5 || av > m) continue; Q.lire(borne(P.q + av, 0, Q.long), S3); dc = (a.x - S3.x) * -S3.tz + (a.z - S3.z) * S3.tx; if (abs(dc) > 5) continue; m = av; b = a; dcB = dc; serre = S3.ld - dc; sien = n ? b : null;
      }
      SUIT.m = m; SUIT.d = dcB; SUIT.v = b ? b.v : 0;
      if (!b || b.v > P.limite - 2.2) { velo = null; return; }
      w = Q.voie(P.q, 0).d; id2 = b.id === undefined ? b : b.id;
      if (!velo || velo.id !== id2) {                                                /* peut-on y aller ? */
        if (m > 16 + v.vitesse * 1.6 || m < 1 || P.t - tVelo < 0.5) { velo = null; return; } tVelo = P.t;
        velo = null; w = chezNous(dcB - 1.5 - L, m, tx, tz); n = w ? 1 : passage(b, m, serre, tx, tz); if (!n) return;
        x = Q.annonce(P.q); if (x && x.distance < 55 && x.genre !== 'tout-droit') { velo = null; return; }
        for (k = 0; k < 2; k++) for (l = !P.c || w ? VIDE : k ? P.c.cyclistes : P.c.autos, i = 0; i < l.length; i++) { a = l[i]; if (!a.actif || cos((a.cap - v.cap) * RAD) > -0.2) continue; x = a.x - v.x; z = a.z - v.z; av = x * tx + z * tz; if (av > -6 && av < 60 + max(5, n) * (v.vitesse + a.v) && abs(-x * tz + z * tx) < 26) { velo = null; return; } }
        velo = VELO; velo.id = id2; velo.cede = false;
      } else if (P.t - tVelo > 0.25) {                                               /* on y est : la place est-elle toujours là ? Sinon, on se laisse redescendre derrière lui avant de se rabattre */
        tVelo = P.t; velo.cede = !chezNous(dcB - 1.5 - L, m, tx, tz) && !passage(b, m, serre, tx, tz); n = max(0, v.vitesse - b.v); if (velo.cede && m > AVANT + 2 + 0.4 * n * n) { velo = null; tVelo += 1; return; }
      }
      if (velo.cede && m > 0.5) regl.vitesse = min(regl.vitesse || 99, max(1.5, b.v - 2.5));
      Q.lire(P.q, S3); w = Q.voie(P.q, 0).d; velo.but = min(0, max(0.05 + L - min(bord, S3.lg), dcB - 0.35 - 1.4 - L, min(dcB - 0.35 - 1.15 - L, 0.2 + L - S3.lg)) - w); velo.pres = m < 15;      /* un mètre quarante si la route le permet, un bon mètre sinon */
      if (regl.devant && regl.devant.genre === 'cycliste' && P.d < dcB - 0.35 - 0.75 - L) regl.devant = null;
    }
    /* celui de la mission ne se frôle pas : on ne peut pas s’écarter d’un mètre, on reste derrière, à son allure. Et quand c’est elle qui tient les pédales, elle n’en frôle aucun */
    function patiente() {
      var m = SUIT.m - AVANT - 0.9; if (!sien && !regl.autoGaz || m < 0 || m > 30 || SUIT.d - 0.35 - GB.L / 2 - P.d > (sien ? 1 : 0.8) || regl.devant && regl.devant.distance < m) return;
      SUIT.distance = m; SUIT.vitesse = SUIT.v; regl.devant = SUIT;
    }
    function ecarte(dt) {
      var v = P.v, g = P.g, Q = regl.parcours, l, i, n, a, x, z, av, d, but = 0, w, place, ec, tx, tz, D2 = 0, obst = false, serre = false, vif = 0, L = GB.L / 2;
      P.ecarte = false; P.obstacle = 1e9; if (!Q) { regl.decale = 0; return; }
      Q.lire(P.q, S3); w = Q.voie(P.q, 0).d; tx = S3.tx; tz = S3.tz; d = P.d - w;                         /* d : l’écart à sa voie */
      place = max(0, S3.ld - L - 0.22 - w);                                          /* ce qu’il reste à droite de la voie avant le bord */
      if (P.c && !M.ferme) for (n = 0; n < 2; n++) for (l = n ? P.c.cyclistes : P.c.autos, i = 0; i < l.length; i++) {
        a = l[i]; if (!a.actif) continue; x = a.x - v.x; z = a.z - v.z; av = x * tx + z * tz; if (av < -5 || av > 14 + v.vitesse * 2.6 || abs(a.y - v.y) > 3) continue;
        if (cos((a.cap - v.cap) * RAD) > -0.5) continue;                             /* seulement ceux d’en face */
        Q.lire(min(Q.long, P.q + max(0, av)), S3); ec = (a.x - S3.x) * -S3.tz + (a.z - S3.z) * S3.tx;
        if (abs(ec) > 7) continue; w = Q.voie(min(Q.long, P.q + max(0, av)), 0).d; place = min(place, max(0, S3.ld - L - 0.2 - w));
        ec = w - L - (ec + a.large / 2); x = n ? 1 : 0.75; if (ec < x) but = max(but, min(place, x - ec));                  /* un mètre pour un cycliste */
        if (ec + d < x && av < 6 + 3 * (v.vitesse + a.v)) serre = true;                     /* on va se croiser de près : le guide tient toute la courbe, la voiture ne s’écarte plus vers l’autre */
      }
      doubler(tx, tz); if (velo) { but = velo.but; obst = false; } else patiente();
      if (g) for (l = g.objets, i = 0; i < l.length; i++) {
        a = l[i]; if (a.genre !== 'rocher' || !(a.q >= 0)) continue; av = a.q - P.q; if (av < -5 || av > 46) continue;
        Q.lire(a.q, S3); w = Q.voie(a.q, 0).d; ec = (a.x - S3.x) * -S3.tz + (a.z - S3.z) * S3.tx; D2 = max(a.long, a.large) / 2 + 0.1;
        if (abs(ec - w) > D2 + L + 0.55) continue;
        if (av > 0) P.obstacle = min(P.obstacle, av);
        if (av < 6 + v.vitesse * 2.4 && !obst) { obst = true; but = ec > w - 0.4 && ec > -0.6 ? ec - D2 - L - 0.75 - w : ec + D2 + L + 0.75 - w; but = borne(but, -S3.lg + L + 0.2 - w, S3.ld - L - 0.2 - w); }
      }
      vif = obst ? 1.9 : velo || serre ? 1.5 : 1.1; regl.decale = nb(regl.decale, 0) + borne(but - nb(regl.decale, 0), -vif * dt, vif * dt); P.ecarte = abs(but) > 0.02; regl.croise = serre; regl.guideFort = (obst || serre || !!velo && velo.pres) && regl.niveau === 'assiste';      /* une main qui tremble ne doit pas rabattre la voiture sur le cycliste */
      desserre(dt);
    }
    /* Une file qui n’avance pas n’amuse personne. On remonte jusqu’à celui qui bouche : un feu rouge, on attend ; mais quarante secondes sans bouger, c’est un vert entier de passé, et le
       feu n’explique plus rien. Un nez à nez ou un arrêt sans raison, il s’efface au bout de sept secondes ; un cycliste que toute une file suit au pas dans la montée tourne ailleurs, une
       fois caché par la première voiture. Qui s’est garé pour regarder passer n’attend personne ; mais au bout de cent secondes derrière la même voiture, le pied sur le frein, c’est elle que l’on attend */
    function desserre(dt) {
      var a = regl.devant, l = P.c ? P.c.autos : VIDE, i, n = null, k = 0, v = P.v;
      repos = abs(v.vitesse) > 0.8 || J.gaz > 0.15 || regl.autoGaz && J.freins < 0.15 ? 0 : repos + dt;
      if (a && a.genre === 'cycliste') l = P.c ? P.c.cyclistes : VIDE;
      if (a && (a.genre === 'auto' || a.genre === 'cycliste') && P.pret && !P.fini) for (i = 0; i < l.length; i++) if (l[i].actif && l[i].id === a.id) { n = l[i]; break; }
      fige = n && a.distance < 14 && abs(v.vitesse) < 0.8 ? fige + dt : 0;
      if (!n || a.distance > 14 || (n.feu || n.velo) && fige < 40) { bouche = max(0, bouche - dt * (n && n.feu ? 0 : 0.6)); lambin = max(0, lambin - dt); return; }
      while (n.lead && !n.lead.joueur && n.lead.actif && k++ < 24) n = n.lead;
      if (n.feu && fige < 40 || n.role && FIDELES[n.role]) return;
      if (n.velo && fige < 40) { if (k && v.vitesse < 0.6 * P.limite) lambin += dt; if (lambin > 6 && k) { lambin = 0; n.efface = true; P.degages++; } return; }
      bouche = (repos < 20 || fige > 100) && abs(v.vitesse) < 0.8 && a.vitesse < 0.6 && n.v < 1 ? bouche + dt : max(0, bouche - dt * 0.6);
      if (bouche > 7) { bouche = 3; n.efface = true; P.degages++; }
    }

    /* ---------- le retour sur la route (§ 5.6) : on regarde, on propose, on remet. Jamais un reproche. */
    /* D’une rue fermée, on repart dans l’autre sens ; si c’est interdit, de la rue ouverte la plus proche */
    function issue() {
      var v = P.v, s = r.proche(v.x, v.z, v.y, S2, {}), k, t, u, d, m = 1e18, b = null, n = r.stats().troncons;
      if (s) for (k = 0; k < 2; k++) if (r.vivant(s.t * 2 + k)) return { code: s.t * 2 + k, u: s.u };
      for (t = 0; t < n; t++) for (k = 0; k < 2; k++) {
        if (!r.vivant(t * 2 + k) || r.troncon(t).long < 30) continue;
        u = r.troncon(t).long / 2; r.lire(t, u, S2); d = (S2.x - v.x) * (S2.x - v.x) + (S2.z - v.z) * (S2.z - v.z) + 25 * (S2.y - v.y) * (S2.y - v.y);
        if (d < m) { m = d; b = { code: t * 2 + k, u: u }; }
      }
      return b;
    }
    function impasse(dt) {
      var v = P.v, Q = P.fil, reste = Q && Q.mur ? Q.long - P.q : 1e9;
      if (reste > 130) { P.impasse = false; W.mur = 0; return; }
      if (!P.impasse) { P.impasse = true; dit('impasse'); }
      W.mur = reste < 16 && abs(v.vitesse) < 1.2 ? W.mur + dt : 0;
      if (W.mur > 0.9) P.replacer('impasse');
    }
    P.impasse = false;
    var W = { mur: 0, bon: 0, loin: 0, flanc: 0, eau: 0, coince: 0, x: D.x, z: D.z, ix: D.x, iz: D.z, insiste: 0, qr: -99, serie: 0, qb: -99, pietine: 0, heurts: 0 };
    function oublie() { W.mur = W.loin = W.flanc = W.eau = W.coince = W.insiste = 0; W.x = W.ix = P.v.x; W.z = W.iz = P.v.z; W.qb = -99; W.pietine = 0; W.heurts = P.chocs; P.propose = false; }
    function veille(dt, k) {
      var v = P.v, g = P.g, s, n, e, eau = 0, gens = regl.devant && regl.devant.distance < 9, veut = (regl.autoGaz ? P.ordres && (P.ordres.gaz > 0.1 || gens && !v.surRoute) && !(regl.vitesse > 0 && regl.vitesse < 1) && J.freins < 0.15 : J.gaz > 0.15) || J.freins > 0.15 && v.rapport < 0 || J.arriere, d2;
      e = g && M.etapes[min(g.etape, M.etapes.length - 1)];
      if (P.fini) return;
      s = r.proche(v.x, v.z, v.y, S2, W.k || (W.k = {}));
      n = !s || s.d > s.ld + s.ad + 12 || s.d < -s.lg - s.ag - 12;
      if (g && !g.parcours) n = false;                                               /* sur le quai, tout l’espace est à lui */
      if (g && g.zone && !g.parcours) n = abs(v.x - g.zone.x) > 140 || abs(v.z - g.zone.z) > 140;
      W.loin = n ? W.loin + dt : 0;
      W.flanc = abs(v.roulis) > 60 || abs(v.tangage) > 70 ? W.flanc + dt : 0;
      for (n = 0; n < 4; n++) if (v.roues[n].type === 'eau') eau++;
      W.eau = eau > 1 ? W.eau + dt : 0;
      W.bon += dt;
      if (W.bon > 0.5 && !W.loin && !W.flanc && !eau && v.surRoute && abs(v.derive) < 25 && abs(v.roulis) < 25) {
        W.bon = 0; P.bon.x = bonneSuite.x; P.bon.y = bonneSuite.y; P.bon.z = bonneSuite.z; P.bon.cap = bonneSuite.cap; P.bon.q = bonneSuite.q;
        bonneSuite.x = v.x; bonneSuite.y = v.y; bonneSuite.z = v.z; bonneSuite.cap = v.cap; bonneSuite.q = P.q;
      }
      /* coincé : cinq secondes sur les gaz sans faire un mètre et demi. Quelqu’un devant, sur la chaussée : on l’attend ; monté sur un trottoir, c’est à nous d’en partir */
      d2 = (v.x - W.x) * (v.x - W.x) + (v.z - W.z) * (v.z - W.z);
      if (d2 > 2.25 || !veut && !regl.autoGaz || e && MANOEUVRES[e.type] || gens && v.surRoute) { W.x = v.x; W.z = v.z; W.coince = 0; } else if (veut) W.coince += dt;
      /* il insiste : il avance, recule, tape encore. On propose ; vingt-cinq secondes de plus, c’est qu’il ne sait pas lire, ou ne sait plus que faire : on le remet */
      d2 = (v.x - W.ix) * (v.x - W.ix) + (v.z - W.iz) * (v.z - W.iz);
      if (d2 > 36 || e && MANOEUVRES[e.type] || gens && v.surRoute || !v.frotte && !W.insiste && !(v.evenements.length)) { W.ix = v.x; W.iz = v.z; W.insiste = 0; if (d2 > 36) P.propose = false; } else if (veut) W.insiste += dt;
      if (W.insiste > 40) P.replacer('coince', true); else if (W.insiste > 15 && !P.propose) { P.propose = true; dit('propose'); }
      /* il bute toujours au même endroit, avec de l’élan : deux heurts, on propose ; quatre, on le pose de l’autre côté */
      if (!g || !g.parcours || g.guide === false || e && MANOEUVRES[e.type] || P.q > W.qb + 3) { W.qb = P.q; W.pietine = 0; W.heurts = P.chocs; } else if (veut) W.pietine += dt;
      if (W.pietine > 8 && P.chocs - W.heurts > 1 && !P.propose) { P.propose = true; dit('propose'); }
      if (W.pietine > 15 && P.chocs - W.heurts > 3) P.replacer('coince', true);
      if (!g) impasse(dt);
      if (W.eau > 0.5) P.replacer('eau'); else if (W.flanc > 1.5) P.replacer('flanc'); else if (W.loin > 2) P.replacer('loin'); else if (W.coince > 5) P.replacer('coince');
    }
    P.replacer = function (cause, plusLoin) { if (P.remise || P.fini) return; P.remise = { t: 0, cause: cause || 'joueur', plus: !!plusLoin || P.propose, fait: false }; };
    function remet() {
      var g = P.g, Q = g ? g.parcours : P.fil, q, w, s, n, u, b = P.bon, cause = P.remise.cause, manoeuvre = g && (g.guide === false || !Q);
      if (!g && (cause === 'impasse' || Q && Q.mur) && (n = issue())) {
        P.fil = Q = filDepuis(r, n.code, n.u, 3000, deja); q = min(6, Q.long / 3); s = Q.lire(q, S1); w = Q.voie(q, 0).d; horsFil = dernierFil = 0; P.q = q; P.d = w; W.qr = -99; W.serie = 0;
        if (cause !== 'eau') cause = 'impasse';
        C.replacer(P.v, { x: s.x - s.tz * w, y: s.y, z: s.z + s.tx * w, cap: s.cap, q: q, vitesse: 0, cause: cause }); K1 = { vers: q };
      } else if (Q && !manoeuvre) {
        q = P.q; if (!P.remise.plus && b.q > 0 && b.q <= q) q = b.q;
        W.serie = abs(q - W.qr) < 30 ? W.serie + 1 : 0; W.qr = q;
        q = borne(P.remise.plus || W.serie ? q + 12 * max(1, W.serie) : q - 15, 3, Q.long - 3);
        s = Q.lire(q, S1); w = Q.voie(q, 0).d;
        C.replacer(P.v, { x: s.x - s.tz * w, y: s.y, z: s.z + s.tx * w, cap: s.cap, q: q, vitesse: 0, cause: cause }); K1 = { vers: q };
      } else if (g && g.zone && g.cible && g.cible.genre === 'portes') {              /* au slalom : quelques mètres avant la porte à passer, face à elle, et jamais au bord du quai */
        s = g.zone; w = g.cible.cap * RAD; q = g.cible.x - sin(w) * 6 - s.x; n = g.cible.z + cos(w) * 6 - s.z;
        u = borne(q * s.sx + n * s.sz, -s.long / 2 + 4, s.long / 2 - 4); w = borne(-q * s.sz + n * s.sx, -s.large / 2 + 4, s.large / 2 - 4);
        q = s.x + s.sx * u - s.sz * w; n = s.z + s.sz * u + s.sx * w;
        C.replacer(P.v, { x: q, y: s.y, z: n, cap: atan2(g.cible.x - q, n - g.cible.z) / RAD, q: b.q, vitesse: 0, cause: cause });
      } else C.replacer(P.v, { x: b.x, y: b.y, z: b.z, cap: b.cap, q: b.q, vitesse: 0, cause: cause });
      if (P.c && P.c.vider) P.c.vider();
      if (r.relever) r.relever();
      P.remises++; W.k = {}; oublie(); dit('remis', { cause: cause });
    }

    /* ---------- une image */
    /* Quelqu’un attend au rendez-vous, sur le trottoir, la main levée : la personne monte, ou nous regarde charger et repartir.
       Les étapes « embarquer » et « livrer » en ont toujours une, « arreter » si la mission le dit (attend). */
    var gens = [], ici = { cle: '', p: null, essai: 0, s: r.nouveau() };
    function accueille(dt) {
      var g = P.g, c = P.c, e = g && M.etapes[g.etape], cible = g && g.cible, i, p, s = ici.s, d, cle, dx, dz;
      if (!c || !c.personne) return;
      for (i = gens.length - 1; i >= 0; i--) { p = gens[i]; dx = p.x - P.v.x; dz = p.z - P.v.z; if (!p.fixe || !p.actif) gens.splice(i, 1); else if (dx * dx + dz * dz > (p === ici.p ? 90000 : 8100)) { if (p === ici.p) ici.p = null; p.retirer(); gens.splice(i, 1); } }
      if (!e || g.fini || !cible || !(cible.q >= 0) || !(e.type === 'embarquer' || e.type === 'livrer' || e.attend)) return;
      cle = g.etape + '|' + Math.round(cible.q); if (cle !== ici.cle) { if (ici.p) ici.p.pose = ici.p.pose0 = 'arret'; ici.cle = cle; ici.p = null; ici.essai = 0; }
      if (ici.p && ici.p.actif) { if (e.type === 'embarquer' && !e.colis && g.monte) { ici.p.efface = true; ici.p = null; ici.cle = cle; ici.essai = 1e9; } return; }
      if ((ici.essai -= dt) > 0 || abs(cible.q - P.q) > 170) return;
      ici.essai = 0.4; g.parcours.lire(cible.q + 2.2, s);
      for (d = nb(s.ld, 3) + 0.5, i = 0; i < 9 && !ici.p; i++, d += 0.4) ici.p = c.personne({ x: s.x - s.tz * d, y: s.y, z: s.z + s.tx * d, cap: s.cap - 90, pose: 'salue' });
      if (ici.p) gens.push(ici.p);
    }
    P.congedier = function () { gens.forEach(function (p) { if (p.fixe && p.actif) p.retirer(); }); gens.length = 0; ici.p = null; ici.cle = ''; };
    P.pas = function (dt, k) {
      var v = P.v, g = P.g, c = P.c, a, b, or, n;
      if (!(dt > 0)) return P;
      P.t += dt; if (!P.fini && P.pret) P.temps += dt;
      if (P.remise) {                                                                /* fondu au noir, on repose, fondu inverse */
        P.remise.t += dt; P.voile = P.remise.t < 0.35 ? P.remise.t / 0.35 : P.remise.t < 0.55 ? 1 : 1 - (P.remise.t - 0.55) / 0.35;
        if (P.remise.t >= 0.35 && !P.remise.fait) { P.remise.fait = true; remet(); }
        if (P.remise.t >= 0.9) { P.remise = null; P.voile = 0; }
      }
      J.direction = nb(k.direction, 0); J.gaz = nb(k.gaz, 0); J.freins = nb(k.freins, 0); J.freinMain = nb(k.freinMain, 0); J.monter = !!k.monter; J.descendre = !!k.descendre; J.arriere = !!k.arriere;
      if (!P.pret || P.remise && P.remise.t < 0.6) { J.gaz = 0; J.freins = 1; J.arriere = false; }
      if (P.fini) { J.gaz = 0; J.freins = max(J.freins, P.v.vitesse > 0.5 ? 0.45 : 0.4); J.direction *= 0.5; }
      milieu.t = P.t; milieu.mouille = P.mouille;
      regl.parcours = g ? (g.guide === false ? null : g.parcours) : P.fil;
      a = c ? c.devant(v, 90) : null; b = g && g.devant ? g.devant(v, 90) : null;
      regl.devant = a && b ? (a.distance <= b.distance ? a : b) : a || b;
      allureAuto(); ecarte(dt); if (P.obstacle < 60 && regl.autoGaz) regl.vitesse = min(regl.vitesse || 99, sqrt(25 + 3 * max(0, P.obstacle - 10)));
      if (feuxDe !== regl.parcours) recense(regl.parcours);
      n = auFeu() - 3.2; if (n < 9 && abs(v.vitesse) < 1 && !(g && MANOEUVRES[(M.etapes[g.etape] || MANOEUVRES).type])) regl.arriereAuto = false;      /* au rouge, on lâche et on reprend le frein sans y penser : ce n’est pas la marche arrière */
      if (regl.autoGaz && P.pret && !P.fini && n < 60) regl.vitesse = min(regl.vitesse || 99, n < 0.3 ? 0.01 : sqrt(4.4 * n));
      if (!P.pret || P.fini) regl.vitesse = 0.01;
      or = C.aider(v, J, milieu, regl);
      C.pas(v, or, milieu, dt); P.ordres = or;
      if (g && P.pret) g.maj(v, c, dt);
      if (c) { CT.nuit = P.nuit; CT.pluie = P.pluie; CT.phares = P.phares; CT.autres = g ? g.acteurs : VIDE; CT.parcours = g ? g.parcours : P.fil; CT.repos = repos; c.maj(dt, v, CT); }
      situe(dt); accueille(dt);
      for (n = 0; n < v.evenements.length; n++) { a = v.evenements[n]; if (a.t === 'choc' && a.force >= 1) P.chocs++; if (a.t === 'renverse' && r.renverser) r.renverser(a.objet); a.de = 'voiture'; P.evenements.push(a); }
      if (P.pret && !P.remise) veille(dt, k);
      v.evenements.length = 0;
      if (g) { for (n = 0; n < g.evenements.length; n++) { a = g.evenements[n]; a.de = 'mission'; if (a.t === 'photo') trouve(); P.evenements.push(a); } g.evenements.length = 0; }
      if (c) { for (n = 0; n < c.evenements.length; n++) { a = c.evenements[n]; a.de = 'trafic'; if (a.t === 'rouge') { if (pasEnFaute()) continue; if (g) g.grille(); } P.evenements.push(a); } c.evenements.length = 0; }
      carnetMaj(dt);
      P.km = nb(P.kmAvant, 0) + nb(v.distance, 0) / 1000;
      /* la chaussée se mouille en quarante secondes, sèche en quatre minutes ; une mission mouillée d’avance le reste */
      a = max(nb(M.mouille, 0) * (P.pluie > 0.02 ? 1 : 0.85), min(1, P.pluie * 1.4)); P.mouille = a > P.mouille ? min(a, P.mouille + dt / 40) : max(a, P.mouille - dt / 240);
      if (g && g.fini && !P.fini) { P.fini = g.fini; dit('fin', { issue: g.fini, raison: g.raison }); }
      if (P.fini) P.tFini += dt;
      return P;
    };
    /* le prochain virage, la prochaine rue ; reste : ce qu’il y a encore à tourner */
    var AN = { distance: 0, reste: 0, genre: '', cote: 0, coin: false, sortie: 0, rue: '' }, virages = VIDE, viragesDe = null;
    P.annonce = function () {
      var Q = P.g ? P.g.parcours : P.fil, i = 0, m; if (!Q || P.g && P.g.guide === false) return null;
      if (viragesDe !== Q) { viragesDe = Q; virages = manoeuvres(Q, r); }
      while (i < virages.length - 1 && virages[i].fin < P.q - 2) i++;
      m = virages[i]; AN.distance = max(0, m.q - P.q); AN.reste = max(0, m.fin - P.q); AN.genre = m.genre; AN.cote = m.cote; AN.coin = m.coin; AN.sortie = m.sortie; AN.rue = m.rue; return AN;
    };
    /* ce que la carte montre, et l’écran de bord avec elle : le prochain virage, ou la cible si elle vient d’abord ; sans les flèches, la cible seule.
       distance : déjà arrondie, -1 s’il n’y en a pas ; mot : ce que la carte dit avec son dessin, l’écran de bord en toutes lettres ;
       gros, dit : les deux lignes de la carte, quand l’étape a les siennes */
    var IN = { genre: '', cible: false, distance: -1, cote: 0, rue: '', mot: '', gros: '', dit: '' };
    /* suivre quelqu’un, rouler à côté, poser un plot sur son repère, reculer de tant : ce n’est pas un point où aller ; la carte donne l’écart, assez fin pour s’en servir, et dit s’il est bon */
    var TENUES = { suivre: 1, tenir: 1, plots: 1, reculer: 1 };
    function tenue(e, c) {
      var m = nb(P.g.ecart, 0), n = max(1, Math.round(abs(m))) + ESP + 'm', bon = abs(m) <= c.long / 2;
      IN.distance = -1;
      if (e.type === 'reculer') { IN.gros = P.g.detail; IN.dit = IN.mot; return; }
      if (e.type === 'plots') { IN.gros = virgule(m, 1) + ESP + 'm'; IN.dit = c.derriere ? IN.mot : P.g.detail.split(' · ')[0]; IN.mot = 'Repère' + ESP + ': ' + IN.gros; return; }
      IN.genre = 'suivre';
      if (e.type === 'suivre') { IN.gros = n; IN.dit = P.g.detail; IN.mot = 'Devant' + ESP + ': ' + n; }
      else { IN.gros = bon ? 'Parfait' : n; IN.dit = bon ? 'Gardez votre place' : m < 0 ? 'Avancez' : 'Ralentissez'; IN.mot = bon ? 'Parfait' : IN.dit + ESP + ': ' + n; }
    }
    P.indique = function (fleches) {
      var g = P.g, c = g && g.cible, e = g && P.mission.etapes[g.etape], a = fleches === false ? null : P.annonce(), d = c && c.distance >= 0 ? c.distance : 1e9;
      IN.cible = !!c && (!a || a.genre === 'arrivee' || d < a.distance + 25); IN.gros = IN.dit = '';
      if (P.fini || !IN.cible && !a) { IN.cible = false; IN.genre = IN.rue = IN.mot = ''; IN.distance = -1; IN.cote = 0; }
      else if (IN.cible) { IN.genre = c.derriere ? 'recul' : GENRE_CIBLE[c.genre] || 'arret'; IN.distance = d > 1e8 || c.genre === 'zone' ? -1 : d < 9 ? 0 : arrondi(d); IN.cote = 0; IN.rue = ''; IN.mot = c.derriere ? 'Derrière vous' : MOT_CIBLE[IN.genre]; if (c.genre === 'zone' && g.reste >= 0) IN.gros = montre(g.reste); if (e && TENUES[e.type]) tenue(e, c); }
      else { IN.genre = a.genre; IN.distance = arrondi(a.distance); IN.cote = a.cote; IN.rue = a.genre === 'giratoire' ? '' : a.rue; IN.mot = a.sortie ? a.sortie + (a.sortie > 1 ? 'e' : 're') + ' sortie' : DIRE[a.genre] || ''; }
      return IN;
    };
    P.resultat = function () {
      var b = P.g ? P.g.bilan() : { issue: 'gagne', etoiles: [], score: 0, temps: P.temps, realiste: P.realiste, details: [] }, res = {}, k;
      for (k in b) res[k] = b[k];
      if (tAvant >= 0 && !vuL[tAvant] && P.v.distance > 200) { vuL[tAvant] = 1; P.vus.l.push(tAvant); P.vus.km += r.troncon(tAvant).long / 1000; }
      res.km = Math.round(max(0, P.km - nb(P.kmNotes, 0)) * 100) / 100; res.cartes = P.cartes.slice(); res.vus = { v: P.vus.v, l: P.vus.l.slice(), km: min(KM_TOTAL, Math.round(P.vus.km * 100) / 100) };
      if (P.g && P.g.raison && P.g.fini === 'perdu') res.cause = P.g.raison;
      if (P.libre) res.temps = P.temps;
      return res;
    };
    /* le lieu connu le plus proche, sur la même corniche ; rien plutôt qu’un nom faux */
    var LIEU = { t: -9, nom: '' };
    P.autour = function () {
      var v = P.v, l = o.lieux || VIDE, i, d, m = 1; if (P.t - LIEU.t < 1 && P.t >= LIEU.t) return LIEU.nom;
      LIEU.t = P.t; LIEU.nom = '';
      for (i = 0; i < l.length; i++) { if (!l[i].nom || abs(l[i].y - v.y) > 60) continue; d = sqrt((l[i].x - v.x) * (l[i].x - v.x) + (l[i].z - v.z) * (l[i].z - v.z)) / (l[i].genre === 'belvedere' ? 350 : 700); if (d < m) { m = d; LIEU.nom = l[i].nom; } }
      return LIEU.nom;
    };
    P.partir = function () { P.pret = true; oublie(); };
    P.reglage = function (cle, val) {
      if (cle === 'autoGaz') { R.autoGaz = !!val; } else if (cle === 'boite') { R.boite = val === 'manuelle' ? 'manuelle' : 'auto'; } else if (cle === 'niveau') {
        niveau = val === 'realiste' ? 'realiste' : val === 'normal' ? 'normal' : M.niveauMin || 'assiste'; P.niveau = regl.niveau = niveau; P.realiste = niveau === 'realiste';
      }
      regl.boite = boiteDe();
    };
    P.reposer = function (ou) { C.replacer(P.v, { x: ou.x, y: ou.y, z: ou.z, cap: ou.cap, q: ou.q, vitesse: 0 }); P.v.evenements.length = 0; K1 = { vers: nb(ou.q, 0) }; W.k = {}; P.bon.x = bonneSuite.x = ou.x; P.bon.y = bonneSuite.y = ou.y; P.bon.z = bonneSuite.z = ou.z; P.bon.cap = bonneSuite.cap = ou.cap; P.bon.q = bonneSuite.q = nb(ou.q, 0); oublie(); };
    for (i = 0; i < 30; i++) C.pas(P.v, { direction: 0, gaz: 0, freins: 1, freinMain: 1 }, milieu, 1 / 60);        /* elle s’assoit sur ses ressorts avant qu’on la voie */
    P.v.evenements.length = 0;
    return P;
  }
  var VIDE = [];
  MOD.partie = creerPartie;

  /* ================================================================
   * 1 bis. Le fantôme : votre meilleur passage roule devant ou derrière vous, transparent, sans jamais toucher personne.
   *   Seulement là où le chronomètre compte, c’est-à-dire sur route fermée. Quatre fois par seconde : place, cap, abscisse, en écarts, deux lettres chacun.
   *   Dix minutes de route tiennent en vingt-quatre mille signes. MOD.fantome.{ vaut(M), traceur(), lecteur(f), garde(id, f), lit(id) }
   * ================================================================ */
  var PASF = 0.25, SIGNES = '', BASEF, CLEF = 'gg-voiture-fantomes';
  (function () { for (var c = 35; c < 127; c++) if (c !== 92) SIGNES += String.fromCharCode(c); BASEF = SIGNES.length; })();
  function ecrit2(n) { var m = Math.floor(BASEF * BASEF / 2); n = borne(Math.round(n), -m, m) + m; return SIGNES.charAt(Math.floor(n / BASEF)) + SIGNES.charAt(n % BASEF); }
  function lit2(s, i) { return SIGNES.indexOf(s.charAt(i)) * BASEF + SIGNES.indexOf(s.charAt(i + 1)) - Math.floor(BASEF * BASEF / 2); }
  function traceur() {
    var F = { n: 0 }, s = [], X = 0, Y = 0, Z = 0, C = 0, Q = 0, x0 = 0, y0 = 0, z0 = 0, c0 = 0, q0 = 0;
    /* t : secondes depuis le départ du chronomètre ; on garde ce qui a vraiment été écrit, pour que les arrondis ne s’ajoutent pas */
    F.note = function (t, v, q) {
      if (t < F.n * PASF || F.n > 4800) return; var d;
      if (!F.n) { X = x0 = Math.round(v.x * 50); Y = y0 = Math.round(v.y * 50); Z = z0 = Math.round(v.z * 50); C = c0 = Math.round(v.cap * 10); Q = q0 = Math.round(q * 20); F.n = 1; return; }
      while (F.n * PASF <= t) {
        d = Math.round(v.x * 50) - X; X += d; s.push(ecrit2(d)); d = Math.round(v.y * 50) - Y; Y += d; s.push(ecrit2(d)); d = Math.round(v.z * 50) - Z; Z += d; s.push(ecrit2(d));
        d = Math.round(angle(v.cap - C / 10) * 10); C += d; s.push(ecrit2(d)); d = Math.round(q * 20) - Q; Q += d; s.push(ecrit2(d)); F.n++;
      }
    };
    F.fin = function (temps, voiture) { return { t: temps, v: voiture, d: [x0, y0, z0, c0, q0], s: s.join('') }; };
    return F;
  }
  function lecteur(f) {
    var n = Math.floor(f.s.length / 10) + 1, A = new Float32Array(n * 5), i, k, L = { n: n, temps: f.t, voiture: f.v, actif: false, auto: { actif: false, id: -7, genre: f.v === 'bastidon' ? 'camionnette' : f.v === 'pitchoun' ? 'petite' : 'compacte', teinte: 0, role: 'fantome', x: 0, y: 0, z: 0, cap: 0, tangage: 0, roulis: 0, v: 0, vx: 0, vz: 0, stop: false, g: false, d: false, warnings: false, phares: 0, codes: 0, appel: false, klaxon: 0, braquage: 0, roue: 0, fondu: 0 } }, ech = [50, 50, 50, 10, 20], cum = f.d.slice(), a = L.auto;
    for (k = 0; k < 5; k++) A[k] = cum[k] / ech[k];
    for (i = 1; i < n; i++) for (k = 0; k < 5; k++) { cum[k] += lit2(f.s, ((i - 1) * 5 + k) * 2); A[i * 5 + k] = cum[k] / ech[k]; }
    var vuQ = 0;
    /* la voiture transparente à la seconde t ; elle s’efface quand elle roule dans la vôtre, et une fois arrivée */
    L.maj = function (t, v, dt) {
      var u = max(0, t) / PASF, j = min(n - 2, Math.floor(u)), w, b, dx, dz, m;
      if (n < 3 || u > n + 3) { a.actif = false; return; }
      w = borne(u - j, 0, 1); b = j * 5; a.actif = true;
      dx = A[b + 5] - A[b]; dz = A[b + 7] - A[b + 2]; a.x = A[b] + dx * w; a.y = A[b + 1] + (A[b + 6] - A[b + 1]) * w; a.z = A[b + 2] + dz * w; a.cap = A[b + 3] + (A[b + 8] - A[b + 3]) * w;
      a.v = sqrt(dx * dx + dz * dz) / PASF; a.vx = dx / PASF; a.vz = dz / PASF; a.roue += a.v * dt / 0.3; a.tangage = -atan2(A[b + 6] - A[b + 1], max(0.4, a.v * PASF)) * DEG * -1;
      m = sqrt((a.x - v.x) * (a.x - v.x) + (a.z - v.z) * (a.z - v.z)); a.fondu = 0.5 * lisse(3.5, 8, m) * (1 - lisse(n, n + 3, u)); if (a.fondu < 0.02) a.actif = false;
    };
    /* secondes d’avance sur lui (> 0 : vous êtes devant), au même endroit de la route */
    L.ecart = function (t, q) { while (vuQ < n - 1 && A[(vuQ + 1) * 5 + 4] <= q) vuQ++; while (vuQ > 0 && A[vuQ * 5 + 4] > q) vuQ--; if (vuQ >= n - 1) return f.t - t; var b = vuQ * 5 + 4, d = A[b + 5] - A[b]; return (vuQ + (d > 0.01 ? borne((q - A[b]) / d, 0, 1) : 0)) * PASF - t; };
    /* sur un terrain sans route, q compte les portes passées : la seconde où il a franchi la q-ième */
    L.quand = function (q) { var i = 0; while (i < n - 1 && A[i * 5 + 4] < q - 0.01) i++; return max(0, i - 0.5) * PASF; };
    return L;
  }
  function vautFantome(M) { return !!M.ferme && !M.quotidien && !M.libre && (M.objectifs || []).some(function (o) { return o.test.type === 'chrono'; }); }
  function tousFantomes() { try { return JSON.parse(localStorage.getItem(CLEF)) || {}; } catch (x) { return {}; } }
  MOD.fantome = {
    vaut: vautFantome, traceur: traceur, lecteur: lecteur,
    lit: function (id) { var f = tousFantomes()[id]; return f && f.t > 0 && f.d && f.d.length === 5 && typeof f.s === 'string' && f.s.length % 10 === 0 ? f : null; },
    garde: function (id, f) { var l = tousFantomes(); if (l[id] && l[id].t <= f.t) return false; l[id] = f; try { localStorage.setItem(CLEF, JSON.stringify(l)); return true; } catch (x) { return false; } }
  };

  /* ================================================================
   * 2. Le terrain : le socle retaillé, la route, le paysage, la rue. Au départ, ce qui est autour ; le reste arrive en roulant, un morceau par image.
   * ================================================================ */
  var LIMITES = { eco: { hd: 0, pres: 2, mo: 48 }, normale: { hd: 0, pres: 3, mo: 70 }, haute: { hd: 0, pres: 4, mo: 96 } };     /* photos lointaines : au ras du sol, on n’en voit que le bord */
  var AUTOUR = 1500, OUBLI = 3000;

  function attendre(p, ms) { return Promise.race([p, new Promise(function (ok) { setTimeout(ok, ms); })]); }

  function creerTerrain(o) {
    var d = o.corniche, r = o.route, e = o.ecran, scene = o.scene, q = e.qualite, ren = e.renderer;
    var T = { m: null, p: null, b: null, mx: null, poses: {}, attente: {}, file: [], secteurs: 0, rates: {}, apres: {} }, B0 = {}, S0 = {}, liste = [], horloge = 0, temps = 0, tour = 0, loin = {}, mort = false, PAQ = {};
    T.route = r;
    /* la place d’une mission : autour d’elle, les murs comptent même loin des rues ; et si l’on y a coulé une dalle, rien n’y est bâti (un parking garde les façades qui le bordent) */
    r.place = o.place; var dalle = o.place && o.place.type === 'beton' ? o.place : null;

    /* les secteurs qu’il faut avoir avant de lever le rideau : au départ et le long des premiers kilomètres */
    function utiles() {
      var vus = {}, l = [], Q = o.parcours, s = r.nouveau(), i;
      function autour(x, z, ray) { var n = r.secteurs(x, z, ray, liste), k; for (k = 0; k < n; k++) if (!vus[liste[k]]) { vus[liste[k]] = 1; l.push(liste[k]); } }
      autour(o.depart.x, o.depart.z, 900);
      if (Q) for (i = o.depart.q || 0; i < min(Q.long, (o.depart.q || 0) + 2500); i += 150) { Q.lire(i, s); autour(s.x, s.z, 260); }
      return l;
    }
    function prends(cle) { return d.secteur(cle).then(function (x) { PAQ[cle] = x; return x; }, function (x) { T.rates[cle] = (T.rates[cle] || 0) + 1; T.apres[cle] = temps + (T.rates[cle] > 4 ? 25 : 0); T.attente[cle] = 0; return null; }); }
    /* le réseau est revenu : les morceaux manqués se redemandent tout de suite */
    T.reseau = function () { T.rates = {}; T.apres = {}; horloge = 0; };
    /* cinq petits pas : le relevé remis d’aplomb, la route (chocs, relief), la chaussée, les maisons, les passants assis */
    function pose(cle, pas) {
      var x = PAQ[cle], B = x && x.b;
      if (!x) return true;
      if (pas === 0) { if (B && GG.sim.rue.completer) GG.sim.rue.completer(cle, B, r, dalle); return false; }
      if (pas === 1) { r.poser(cle, x.s, B); return false; }
      if (pas === 2) { T.p.poser(cle, x.s, B); return false; }
      if (pas === 3) { if (B) T.b.poser(cle, B); return false; }
      if (B && o.trafic()) o.trafic().poser(cle, B);
      T.poses[cle] = 1; T.secteurs++; delete PAQ[cle]; return true;
    }

    T.ouvrir = function (progres) {
      var l = utiles();
      return Promise.all(l.map(function (c) { return prends(c); })).then(function () {
        l = l.filter(function (c) { return PAQ[c]; });
        l.forEach(function (c) { if (PAQ[c].b) { if (GG.sim.rue.completer) GG.sim.rue.completer(c, PAQ[c].b, r, dalle); B0[c] = PAQ[c].b; } });
        l.forEach(function (c) { r.poser(c, PAQ[c].s, PAQ[c].b); });
        T.donnees = GG.sim.paysage.retailler(o.donnees, { relief32: d.relief32, index: d.index, route: r, secteurs: B0 });
        progres(0.12, 'On déroule la route…');
        T.k = GG.sim.paysage.qualitesSocle(q);
        return GG.sim.monde.creer({ donnees: T.donnees, renderer: ren, scene: scene, qualite: T.k.monde, depart: { x: o.depart.x, y: (o.depart.y || 0) + 40, z: o.depart.z }, heure: o.heure, sansDecor: true, limites: LIMITES[q] || LIMITES.normale,
          progres: function (p, t) { progres(0.12 + 0.28 * p, t); } });
      }).then(function (m) {
        T.m = m; if (mort || !e.ouvert()) return null;
        progres(0.42, 'On pose l’enrobé…');
        return GG.sim.matieres.creer({ THREE: THREE, renderer: ren, monde: m, image: d.image, mat: d.mat, images: d.matieres, qualite: q });
      }).then(function (mx) {
        if (!mx) return null; T.mx = mx; if (mort || !e.ouvert()) return null;
        return GG.sim.paysage.creer({ THREE: THREE, renderer: ren, scene: scene, monde: T.m, route: r, matieres: mx, image: d.image, qualite: q });
      }).then(function (p) {
        if (!p) return null; T.p = p; if (mort || !e.ouvert()) return null;
        T.m.hauteur = p.hauteur; progres(0.58, 'On taille les pins…');
        return Promise.all([GG.sim.decor ? GG.sim.decor.creer({ monde: T.m, donnees: T.donnees, renderer: ren, scene: scene, qualite: T.k.decor, sans: 'aeroports,circulation' }) : null,
          GG.sim.rue.creer({ THREE: THREE, renderer: ren, scene: scene, monde: T.m, route: r, matieres: T.mx, image: d.image, mat: d.mat, qualite: q })]);
      }).then(function (a) {
        if (!a) return null;
        if (a[0]) T.m.decor = a[0];
        T.b = a[1]; if (mort || !e.ouvert()) return null;
        progres(0.72, 'On ouvre les volets…');
        l.forEach(function (c) { T.p.poser(c, PAQ[c].s, PAQ[c].b); if (PAQ[c].b) T.b.poser(c, PAQ[c].b); T.poses[c] = 1; T.secteurs++; S0[c] = 1; delete PAQ[c]; });
        T.premiers = B0;
        return T;
      });
    };
    /* ce qui a été posé avant que la circulation existe */
    T.trafic = function (c) { var k; for (k in B0) c.poser(k, B0[k]); B0 = {}; T.premiers = null; };
    T.preparer = function (x, y, z, cam, suj) {
      T.m.maj(0.05, cam, suj);
      return Promise.all([attendre(T.m.preparer(x, y, z, cam), 9000)]).then(function () { return attendre(T.p.preparer(x, z, y), 9000); }).then(function () { return attendre(T.b.preparer(x, z), 9000); }).then(function () { if (!mort && T.p.voir) for (var i = 0; i < 40; i++) T.p.voir(cam, suj); });
    };
    /* une fois par seconde : que faut-il autour, et trois cents mètres devant ? */
    T.maj = function (dt, x, z, dx, dz) {
      var n, i, c, f = T.file[0];
      if (mort) return; temps += dt;
      if (f && PAQ[f.cle]) { if (pose(f.cle, f.pas++)) T.file.shift(); }
      horloge -= dt; if (horloge > 0) return;
      horloge = 1;
      n = r.secteurs(x + dx * 500, z + dz * 500, AUTOUR, liste);
      for (i = 0; i < n; i++) {
        c = liste[i];
        if (T.poses[c] || T.attente[c] || T.apres[c] > temps) continue;
        T.attente[c] = 1; T.file.push({ cle: c, pas: 0 }); prends(c).then((function (cle) { return function (y) { if (!y) T.file = T.file.filter(function (g) { return g.cle !== cle; }); }; })(c));
        break;                                                                      /* un à la fois : le téléphone respire */
      }
      tour++; n = r.secteurs(x, z, OUBLI, liste); for (i = 0; i < n; i++) loin[liste[i]] = tour;
      for (c in T.poses) if (T.poses[c] && loin[c] !== tour) { T.b.retirer(c); T.p.retirer(c); r.retirer(c); if (o.trafic() && o.trafic().retirer) o.trafic().retirer(c); delete T.poses[c]; T.attente[c] = 0; T.secteurs--; break; }
    };
    /* la voiture vient d’être reposée loin de là : ce qu’il y a autour d’elle passe devant tout le reste */
    T.presser = function (x, z) {
      var n = r.secteurs(x, z, 260, liste), l = liste.slice(0, n), i;
      for (i = 0; i < n; i++) if (!T.poses[l[i]] && !T.attente[l[i]]) { T.attente[l[i]] = 1; T.file.unshift({ cle: l[i], pas: 0 }); prends(l[i]).then((function (cle) { return function (y) { if (!y) T.file = T.file.filter(function (g) { return g.cle !== cle; }); }; })(l[i])); }
    };
    T.pret = function (x, z) { var n = r.secteurs(x, z, 260, liste), i; for (i = 0; i < n; i++) if (!T.poses[liste[i]] && !(T.rates[liste[i]] > 4)) return false; return true; };
    T.detruire = function () { mort = true; [T.b, T.p, T.mx].forEach(function (x) { if (x && x.detruire) { try { x.detruire(); } catch (y) { console.error(y); } } }); if (T.m) { if (T.m.decor && T.m.decor.detruire) { try { T.m.decor.detruire(); } catch (z2) { console.error(z2); } T.m.decor = null; } T.m.detruire(); } };
    return T;
  }

  /* ================================================================
   * 3. Les caméras : conducteur, capot, proche, large ; photo, recul, regard autour, regard derrière
   *    L’horizon est tenu : une part de l’inclinaison du téléphone est rendue en sens contraire, avec la lecture de cette même image.
   * ================================================================ */
  var VUES = ['conducteur', 'capot', 'proche', 'large'], NOMS_VUES = { conducteur: 'Au volant', capot: 'Sur le capot', proche: 'Derrière', large: 'De loin' };
  var PART = 0.55, PART_MAX = 24;                      /* de l’inclinaison du téléphone, ce que l’image rend ; et au plus, en degrés */

  function creerCamera(P, a, T, e, R) {
    var cam = new THREE.PerspectiveCamera(62, e.l / e.h || 1.8, 0.3, 330000), v = P.v, r = P.route;
    cam.rotation.order = 'YXZ';
    var K = { cam: cam, nom: 'conducteur', dedans: false, regard: { x: 0, y: 0 }, tient: false, pose: 0, arriere: false, recul: false, intro: 0, tIntro: 0, photo: null, fin: 0, neuf: true, horizon: 0, calme: !!R.calme };
    var V1 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), E1 = new THREE.Euler(0, 0, 0, 'YXZ');
    var cap = v.cap, y = v.y, prochain = 0, tang = 0, roul = 0, lace = 0, tx = 0, tz = 0, ty = 0, alat = 0, along = 0, fov = 62, tRegard = 0, S = {}, L = [], secousse = 0, serre = 1, abri = 0, vieux = 0, cote = 0, filme = false;
    function k(dt, tau) { return 1 - exp(-dt / tau); }
    K.cadre = function () { cam.aspect = e.l / e.h || 1.8; cam.updateProjectionMatrix(); };
    /* « Au volant » sans habitacle (son fichier n’est jamais arrivé) montrerait une caisse vide : on passe sur le capot */
    K.choisir = function (nom) { if (VUES.indexOf(nom) < 0) nom = 'conducteur'; if (nom === 'conducteur' && !a.poste) nom = 'capot'; K.nom = nom; K.neuf = true; K.regard.x = K.regard.y = 0; K.arriere = false; if (K.rend) K.rend(); };
    K.suivante = function () { K.choisir(VUES[(VUES.indexOf(K.nom) + 1) % VUES.length]); return K.nom; };
    K.tourner = function (dx, dy) {
      if (K.photo) { K.photo.cap = (K.photo.cap + dx * DEG * 0.5 + 360) % 360; K.photo.tangage = borne(K.photo.tangage + dy * DEG * 0.5, -40, 40); return; }
      K.regard.x = borne(K.regard.x + dx, -2.6, 2.6); K.regard.y = borne(K.regard.y + dy, -0.5, 0.6); tRegard = 1.6;
    };
    K.choc = function (f) { if (!K.calme) secousse = min(1, secousse + f); };

    /* entre la voiture et la caméra, un mur ? On s’en rapproche, sans jamais passer de l’autre côté */
    function libre(x0, y0, z0, x1, y1, z1) {
      var dx = x1 - x0, dz = z1 - z0, l = sqrt(dx * dx + dz * dz), n, i, s, den, t, w, best = 1;
      if (l < 0.5) return 1;
      n = P.milieu.contacts((x0 + x1) / 2, (z0 + z1) / 2, y0, l / 2 + 1.5, L);
      for (i = 0; i < n; i++) {
        s = L[i]; if (s.leger || s.type === 'eau') continue;
        var ex = s.bx - s.ax, ez = s.bz - s.az; den = dx * ez - dz * ex; if (abs(den) < 1e-6) continue;
        t = ((s.ax - x0) * ez - (s.az - z0) * ex) / den; w = ((s.ax - x0) * dz - (s.az - z0) * dx) / den;
        if (t < 0.04 || t > best || w < -0.02 || w > 1.02) continue;
        if (y0 + (y1 - y0) * t < s.haut + 0.25) best = t;
      }
      return best < 1 ? max(0.22, best - 0.45 / l) : 1;
    }
    function sol(x, z, yy) { var s = r.sol(x, z, yy, S), h = T.p.hauteur(x, z), g = s && s.y > -900 && s.y < yy + 3 ? s.y : -999; return max(g, h < yy + 6 || g < -900 ? h : g); }

    function interieur(dt, C, dedans) {
      var i, dir = v.volant / 400, vit = v.vitesse;
      /* la tête : elle amortit le tangage et le roulis, se penche un peu contre l’élan, regarde dans le virage */
      i = K.neuf ? 1 : k(dt, K.calme ? 0.6 : 0.16);
      tang += (v.tangage * (K.calme ? 0.8 : 0.9) - tang) * i; roul += (v.roulis * (dedans ? 0.45 : 0.6) * (K.calme ? 0.5 : 1) - roul) * i;
      i = K.neuf ? 1 : k(dt, 0.28); lace += (borne(dir, -1, 1) * borne(vit / 6, 0.25, 1) * (dedans ? 11 : 5) - lace) * i;
      i = K.neuf ? 1 : k(dt, 0.13); alat += (borne(v.alat, -9, 9) - alat) * i; along += (borne(v.along, -9, 9) - along) * i;
      a.groupe.updateMatrixWorld(true);
      V1.set(C.x + (dedans && !K.calme ? -alat * 0.0045 : 0), C.y + (dedans ? sin(P.t * 21) * secousse * 0.02 : 0), C.z + (dedans && !K.calme ? along * 0.006 : 0)).applyMatrix4(a.groupe.matrixWorld);
      cam.position.copy(V1);
      E1.set((tang + C.tangage) * RAD + K.regard.y, -(v.cap + lace) * RAD + K.regard.x * -1, -roul * RAD); cam.quaternion.setFromEuler(E1);
      cam.near = dedans ? 0.06 : 0.12; fov = C.fov + (dedans ? 4 : 7) * lisse(8, 36, vit);
    }
    function dehors(dt, C) {
      var vit = v.vitesse, i, x, yy, z, d, h, az, c, g, t, but;
      but = v.cap; if (abs(vit) > 5) but = v.cap + borne(angle(atan2(v.v.x, -v.v.z) * DEG - v.cap), -25, 25) * 0.4;
      i = K.neuf ? 1 : k(dt, 0.24 + 0.2 * borne(1 - vit / 12, 0, 1)); cap += angle(but - cap) * i; cap = (cap + 360) % 360;
      i = K.neuf ? 1 : k(dt, 0.1); y = abs(v.y - y) > 4 ? v.y : y + (v.y - y) * i;
      d = C.distance + (K.calme ? 0 : 0.7 * lisse(8, 34, vit) + borne(v.along, -6, 6) * 0.04); h = C.hauteur; az = cap * RAD + (K.arriere ? Math.PI : 0) + K.regard.x;
      x = v.x - sin(az) * d * cos(K.regard.y); z = v.z + cos(az) * d * cos(K.regard.y); yy = y + h - sin(K.regard.y) * d - sin(v.tangage * RAD * 0.75) * d * cos(angle(az * DEG - v.cap) * RAD);
      /* sous une voûte, elle reste sous la voûte : la voiture dedans, ou elle-même encore dedans ; et seize mètres de plus, le temps d’être sûr que ce n’est pas un simple jour entre deux tunnels */
      c = max(T.p.tunnel(v.x, v.y + 1.2, v.z), T.p.tunnel(x, y + 1.2, z)); abri = c > 0.2 ? 1 : K.neuf ? 0 : max(0, abri - abs(vit) * dt / 16);
      if (abri > 0) yy = min(yy, y + 2.35 + 2.5 * (1 - abri));
      t = libre(v.x, y + 1.25, v.z, x, yy, z);
      serre = t < serre || K.neuf ? t : serre + (t - serre) * k(dt, 0.6);
      x = v.x + (x - v.x) * serre; z = v.z + (z - v.z) * serre; yy = y + 1.25 + (yy - y - 1.25) * (serre > 0.6 ? 1 : 0.7 + 0.3 * serre / 0.6) ;
      g = sol(x, z, yy + 1); if (g > -900 && (abri <= 0 || g + 0.55 < y + 2.35)) yy = max(yy, g + 0.55);      /* le terrain qui passe par-dessus un tunnel n’est pas un sol */
      i = K.neuf ? 1 : k(dt, 0.09); ty += (yy - ty) * i; if (abs(yy - ty) > 3) ty = yy;
      cam.position.set(x, ty + sin(P.t * 19) * secousse * 0.05, z); cam.up.set(0, 1, 0); cam.lookAt(v.x + sin(az) * 2.2 * (vit > 1 ? 1 : 0.6), y + C.vise, v.z - cos(az) * 2.2);
      cam.near = 0.25; fov = C.fov + 7 * lisse(8, 34, vit);
    }
    /* quelqu’un se tient-il là où la caméra du bilan va passer, ou entre elle et la voiture ? De ce côté-ci : c, 1 à gauche, -1 à droite */
    function gene(c) {
      var l = P.c ? P.c.pietons : VIDE, s = sin(v.cap * RAD), o = cos(v.cap * RAD), i, x, z, a;
      for (i = 0; i < l.length; i++) {
        if (!l[i].actif) continue; x = l[i].x - v.x; z = l[i].z - v.z; if (x * x + z * z > 64) continue;
        a = -c * atan2(x * o + z * s, x * s - z * o) * DEG; if (a > -6 && a < 44) return true;
      }
      return false;
    }
    /* la présentation du départ, le bilan : la voiture se laisse regarder, du côté du soleil ; au bilan, de l’autre côté si quelqu’un attend de celui-là */
    function tour(dt, t, depart) {
      var az, d, h, x, z, g, n = depart ? t : 2.5 * sin(t * 0.16) * sin(t * 0.16);
      if (depart ? n === 0 || cote === 0 : !filme) { g = T.m.soleil; cote = (g.x * cos(v.cap * RAD) + g.z * sin(v.cap * RAD)) >= 0 ? 1 : -1; if (!depart && gene(cote) && !gene(-cote)) cote = -cote; }
      filme = !depart;
      az = (v.cap + cote * (depart ? 205 - n * 62 : 150 + n * 9)) * RAD; d = depart ? 7.6 - 2.4 * n : 6.2; h = depart ? 1.0 + 0.9 * n : 1.35 + 0.25 * sin(t * 0.15);
      x = v.x - sin(az) * d; z = v.z + cos(az) * d;
      n = libre(v.x, v.y + 1.2, v.z, x, v.y + h, z); x = v.x + (x - v.x) * n; z = v.z + (z - v.z) * n;
      g = sol(x, z, v.y + h + 1); h = max(v.y + h, g > -900 ? g + 0.45 : -999); if (T.p.tunnel(v.x, v.y + 1.2, v.z) > 0.2) h = min(h, v.y + 2.3);
      cam.position.set(x, h, z); cam.up.set(0, 1, 0); cam.lookAt(v.x, v.y + 0.72, v.z); cam.near = 0.2; fov = 40;
    }

    /* roulis : inclinaison du téléphone, en degrés (positif : bord droit vers le bas) */
    K.maj = function (dt, roulis) {
      var C, but, i;
      secousse *= exp(-dt * 5);
      if (K.tient && !K.photo && (K.pose += dt) > 3 && abs(K.regard.x) < 0.2 && abs(K.regard.y) < 0.2) { tRegard = 0; K.tient = false; if (K.rend) K.rend(); }      /* un doigt immobile, à moins de 11° : il tient le téléphone, il ne regarde pas */
      if (!K.tient && !K.photo) { tRegard -= dt; if (tRegard < 0 && (K.nom === 'conducteur' || K.nom === 'capot' || abs(v.vitesse) > 2)) { i = k(dt, 0.25); K.regard.x -= K.regard.x * i; K.regard.y -= K.regard.y * i; } }
      var nom = K.nom, dansAuto = nom === 'conducteur' && !K.arriere && !K.recul;
      if (!(K.fin > 0)) filme = false;
      if (K.fin > 0) { K.fin += dt; dansAuto = false; tour(dt, K.fin, false); } else if (K.intro > 0) { dansAuto = false; tour(dt, 1 - K.intro, true); } else if (K.photo) {
        dansAuto = false; C = K.photo; cam.position.set(C.x, C.y, C.z); E1.set(C.tangage * RAD, -C.cap * RAD, 0); cam.quaternion.setFromEuler(E1); cam.near = 0.2; fov = C.fov;
      } else if (K.recul && (nom === 'conducteur' || nom === 'capot')) {
        dansAuto = false; C = P.fiche.gabarit; a.groupe.updateMatrixWorld(true); V1.set(0, 0.92, P.fiche.empattement / 2 + C.porteAr + 0.06).applyMatrix4(a.groupe.matrixWorld); cam.position.copy(V1);
        E1.set((-v.tangage - 21) * RAD, -(v.cap + 180) * RAD, 0); cam.quaternion.setFromEuler(E1); cam.near = 0.05; fov = 74;
      } else if (nom === 'conducteur' && !K.arriere) interieur(dt, a.oeil, true); else if (nom === 'capot' && !K.arriere) interieur(dt, a.cameras.capot, false); else dehors(dt, nom === 'large' ? a.cameras.large : a.cameras.poursuite);
      if (dansAuto !== K.dedans) { K.dedans = dansAuto; a.vue(dansAuto ? 'dedans' : 'dehors'); }
      /* l’horizon tenu, hors photo et caméra de recul */
      but = K.recul || K.photo || !R.inclinaison ? 0 : borne(nb(roulis, 0) * PART, -PART_MAX, PART_MAX) * (K.intro > 0 || K.fin > 0 ? 0 : 1);
      K.horizon += (but - K.horizon) * (K.neuf ? 1 : k(dt, 0.022));
      if (abs(K.horizon) > 0.02) cam.rotateZ(-K.horizon * RAD);
      vieux = K.neuf ? fov : vieux + (fov - vieux) * k(dt, 0.25); K.neuf = false;
      if (abs(cam.fov - vieux) > 0.01 || cam.near !== prochain) { cam.fov = vieux; prochain = cam.near; cam.updateProjectionMatrix(); }
      cam.updateMatrixWorld(true);
    };
    /* l’œil du photographe : au bord de la route, du côté de la vue, à bout de bras au-dessus du parapet et des haies */
    K.auBord = function (l, cap) { var c = cap * RAD, x = l.x + sin(c) * 2.4, z = l.z - cos(c) * 2.4, s = r.sol(x, z, l.y + 1, S); return { x: x, y: (s && s.y > l.y - 2 ? s.y : l.y) + 3.4, z: z }; };
    /* le viseur, au belvédère l, où que la voiture se soit arrêtée */
    K.photographier = function (g, l) {
      if (!g) { if (K.photo) { K.photo = null; K.neuf = true; } return; }
      if (K.photo) return;
      K.photo = K.auBord(l, g.cap); K.photo.cap = (g.cap + (g.ecart === undefined ? 24 : g.ecart) + 360) % 360; K.photo.tangage = borne(g.tangage + 5, -30, 30); K.photo.fov = borne(nb(g.fov, 40) * 1.25, 24, 66); K.neuf = true;
    };
    K.changer = function (n) { P = n; v = n.v; K.neuf = true; K.fin = 0; };
    return K;
  }

  /* ================================================================
   * 4. L’affichage : en haut à gauche, la prochaine manœuvre et la consigne ; en bas, la vitesse près de la pédale ; au centre, rien
   * ================================================================ */
  function svg(d) { return '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'; }
  var ICONES = {
    'tout-droit': svg('M24 42V8M13 18 24 7l11 11'), gauche: svg('M33 42V26a7 7 0 0 0-7-7H9M19 8 8 19l11 11'), droite: svg('M15 42V26a7 7 0 0 1 7-7h17M29 8l11 11-11 11'),
    'epingle-g': svg('M35 42V18a10 10 0 0 0-20 0v16M6 25l9 10 9-10'), 'epingle-d': svg('M13 42V18a10 10 0 0 1 20 0v16M24 25l9 10 9-10'), giratoire: svg('M24 43V34M24 34a10 10 0 1 1 9-6M39 21l-5 8-8-5'),
    tunnel: svg('M7 41V25a17 17 0 0 1 34 0v16M24 41v-4M24 29v-3'), arrivee: svg('M14 43V7h20l-5 8 5 8H14'), arret: svg('M9 9h30v30H9zM19 32V16h7a5 5 0 0 1 0 10h-7'), porte: svg('M9 40 15 14l6 26M27 40l6-26 6 26'), maison: svg('M7 24 24 9l17 15M12 21v19h24V21M20 40V29h8v11'),
    client: svg('M24 21a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 42c0-9 6-14 14-14s14 5 14 14'), vue: svg('M7 15h8l4-6h10l4 6h8v24H7zM24 33a7 7 0 1 0 0-14 7 7 0 0 0 0 14z'), suivre: svg('M8 34v-9l5-10h22l5 10v9zM14 34v5M34 34v5M9 25h30'), montre: svg('M24 43a16 16 0 1 0 0-32 16 16 0 0 0 0 32zM24 18v9l6 5M19 5h10'), balade: svg('M24 43S9 29 9 19a15 15 0 0 1 30 0c0 10-15 24-15 24zM24 24a5 5 0 1 0 0-10 5 5 0 0 0 0 10z'), recul: svg('M24 6v32M12 28l12 12 12-12')
  };
  var GENRE_CIBLE = { passage: 'tout-droit', arret: 'arret', client: 'client', porte: 'maison', portes: 'porte', place: 'arret', vue: 'vue', suivre: 'suivre', controle: 'montre', zone: 'montre', plot: 'porte', recul: 'recul' };
  var MOT_CIBLE = { 'tout-droit': 'Tout droit', arret: 'Arrêt', client: 'Arrêt', porte: 'Porte', maison: 'Porte', vue: 'Point de vue', suivre: 'Devant', montre: 'Contrôle' };
  var DIRE = { gauche: 'À gauche', droite: 'À droite', 'epingle-g': 'Épingle à gauche', 'epingle-d': 'Épingle à droite', giratoire: 'Au giratoire', tunnel: 'Tunnel', 'tout-droit': 'Tout droit', arrivee: 'Arrivée' };

  /* la petite carte : les rues par carrés de six cents mètres, préparés au premier passage ; nez vers le haut */
  var CARRE = 600;
  function creerPlan(r) {
    var B = r.brut, R = r.reseau, cases = null, fil = null, filDe = null;
    function range() {
      var t, i, k, dernier; cases = {};
      for (t = 0; t < B.debut.length - 1; t++) for (i = B.debut[t], dernier = ''; i < B.debut[t + 1]; i += 3) {
        k = Math.floor(B.x[i] / CARRE) + '_' + Math.floor(B.z[i] / CARRE);
        if (k !== dernier) { (cases[k] || (cases[k] = { l: [], g: null, p: null })).l.push(t); dernier = k; }
      }
    }
    function trace(k) {
      var c = cases[k], i, j, t, p, vus = {}; if (!c || c.g) return c;
      c.g = new Path2D(); c.p = new Path2D();
      for (i = 0; i < c.l.length; i++) { t = c.l[i]; if (vus[t]) continue; vus[t] = 1; p = R.cl[t] < 2 ? c.g : c.p; for (j = B.debut[t]; j < B.debut[t + 1]; j += 3) { if (j === B.debut[t]) p.moveTo(B.x[j], B.z[j]); else p.lineTo(B.x[j], B.z[j]); } p.lineTo(B.x[B.debut[t + 1] - 1], B.z[B.debut[t + 1] - 1]); }
      return c;
    }
    function route(P) { var s = r.nouveau(), q; fil = new Path2D(); filDe = P; for (q = 0; q < P.long; q += 6) { P.lire(q, s); if (q) fil.lineTo(s.x, s.z); else fil.moveTo(s.x, s.z); } }
    /* c : contexte 2D ; cote en pixels ; portee : mètres du centre au bord */
    return function (c, cote, x, z, cap, portee, Q, cible, lieux, vus) {
      var k = cote / 2 / portee, a, b, u, w, m = cote / 2, d;
      if (!cases) range();
      if (Q && Q !== filDe) route(Q);
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cote, cote); c.save();
      c.beginPath(); c.arc(m, m, m - 1, 0, 7); c.clip(); c.fillStyle = 'rgba(22,24,34,.62)'; c.fillRect(0, 0, cote, cote);
      c.translate(m, m * 1.28); c.rotate(-cap * RAD); c.scale(k, k); c.translate(-x, -z); c.lineJoin = c.lineCap = 'round';
      a = Math.floor((x - portee * 1.4) / CARRE); b = Math.floor((x + portee * 1.4) / CARRE);
      for (d = 0; d < 3; d++) for (u = a; u <= b; u++) for (w = Math.floor((z - portee * 1.4) / CARRE); w <= Math.floor((z + portee * 1.4) / CARRE); w++) {
        var q = trace(u + '_' + w); if (!q) continue;
        if (d === 0) { c.strokeStyle = 'rgba(214,206,196,.30)'; c.lineWidth = 2.6 / k; c.stroke(q.p); } else if (d === 1) { c.strokeStyle = 'rgba(20,18,26,.55)'; c.lineWidth = 7.4 / k; c.stroke(q.g); } else { c.strokeStyle = 'rgba(240,232,220,.72)'; c.lineWidth = 4.2 / k; c.stroke(q.g); }
      }
      if (Q && fil) { c.strokeStyle = 'rgba(40,16,4,.6)'; c.lineWidth = 10 / k; c.stroke(fil); c.strokeStyle = '#ff9a4d'; c.lineWidth = 6.4 / k; c.stroke(fil); }
      if (cible && cible.x !== undefined) { c.fillStyle = '#fff'; c.beginPath(); c.arc(cible.x, cible.z, 9 / k, 0, 7); c.fill(); c.fillStyle = '#e2451f'; c.beginPath(); c.arc(cible.x, cible.z, 5.6 / k, 0, 7); c.fill(); }
      if (lieux) for (u = 0; u < lieux.length; u++) { q = lieux[u]; if (abs(q.x - x) > portee * 1.6 || abs(q.z - z) > portee * 1.6 || !vus[q.id]) continue; c.fillStyle = '#ffd27a'; c.beginPath(); c.arc(q.x, q.z, 5 / k, 0, 7); c.fill(); }
      c.setTransform(1, 0, 0, 1, m, m * 1.28); c.scale(cote / 116, cote / 116); c.beginPath(); c.moveTo(0, -10); c.lineTo(7.4, 8); c.lineTo(0, 4); c.lineTo(-7.4, 8); c.closePath(); c.fillStyle = '#fff'; c.strokeStyle = 'rgba(20,16,26,.9)'; c.lineWidth = 2.6; c.stroke(); c.fill();
      c.restore();
    };
  }

  /* le bouton des phares : la nuit, et dans les missions qui en jouent */
  function feuxVus(P) { return !!(P.mission.nuit || P.g && P.g.montre.indexOf('phares') >= 0); }
  function creerHud(e, P, K, R, cmd) {
    var h = document.createElement('div'), g = P.g, M = P.mission;
    h.className = 'vj-hud';
    h.innerHTML = '<div class="vj-gauche"><div class="vj-carte" aria-live="off"><div class="vj-fleche"></div><div class="vj-ou"><b></b><span></span></div><p class="vj-consigne"></p></div><div class="vj-jauges"></div></div>' +
      '<div class="vj-vite"><b>0</b><small>km/h</small><i class="vj-rapport"></i><i class="vj-limite"></i></div><canvas class="vj-plan" width="232" height="232"></canvas><div class="vj-toasts" role="status"><p class="vj-toast"></p></div>' +
      '<div class="vj-voix"><small></small><p></p></div><div class="vj-titre"><small></small><b></b><span></span></div><div class="vj-geste"><span></span></div>' +
      '<div class="vj-viseur"><i></i><i></i><i></i><i></i><b></b></div><div class="vj-recul"><i></i><i></i><i></i><small>Marche arrière</small></div><div class="vj-compte"></div><div class="vj-actes"></div><div class="vj-question"></div><div class="vj-carte-postale"></div>';
    e.el.appendChild(h);                                                               /* au-dessus des commandes : ses boutons doivent passer devant la zone du volant au doigt */
    function q(s) { return h.querySelector(s); }
    var EL = { carte: q('.vj-carte'), fl: q('.vj-fleche'), dist: q('.vj-ou b'), rue: q('.vj-ou span'), cons: q('.vj-consigne'), jau: q('.vj-jauges'), vite: q('.vj-vite b'), boiteV: q('.vj-vite'), rap: q('.vj-rapport'), lim: q('.vj-limite'), plan: q('.vj-plan'), toasts: q('.vj-toasts'), toast: q('.vj-toast'), voix: q('.vj-voix'), titre: q('.vj-titre'), geste: q('.vj-geste'), viseur: q('.vj-viseur'), recul: q('.vj-recul'), compte: q('.vj-compte'), actes: q('.vj-actes'), quest: q('.vj-question'), cp: q('.vj-carte-postale') };
    var H = { el: h }, vu = {}, tVoix = 0, tTitre = 0, tLent = 0, tPlan = 0, ctx = EL.plan.getContext('2d'), dessine = creerPlan(P.route), file = [], tCarte = 0, tRep = 0, jaugesVues = '', suite = [];
    function texte(cle, el, t) { if (vu[cle] !== t) { vu[cle] = t; el.textContent = t; } }
    function classe(cle, el, c, on) { on = !!on; if (vu[cle] !== on) { vu[cle] = on; el.classList.toggle(c, on); } }
    H.classe = function (c, on) { classe('.' + c, h, c, on); };
    H.place = function () { var c = cmd(); if (c) h.style.setProperty('--vu', c.el.style.getPropertyValue('--u') || '1'); h.classList.toggle('penche', !!R.inclinaison); h.classList.toggle('gaucher', !!R.gaucher); h.classList.toggle('sansgaz', !!P.regl.autoGaz); h.classList.toggle('quatre', !!R.inclinaison && feuxVus(P)); };
    H.visible = function (oui) { h.classList.toggle('cache', !oui); };
    /*
     * LES MESSAGES COURTS (js/sim/messages.js) : une ligne, une seule, en haut, jamais empilée ni répétée. H.toast(texte, genre [, silence]) : '' | 'long' | 'or' | 'mal'
     * pour ce qui arrive, 'geste' | 'etat' pour la réponse à un bouton ; silence : secondes avant de redonner le même conseil. Sous la voix tant qu’elle parle,
     * sous la leçon tant qu’elle dure ; sur un écran étroit (.etroit), la voix s’efface le temps du message, puis finit sa phrase.
     */
    function poseMot() {
      var l = h.classList.contains('muette') ? e.el.querySelector('.vj-essai-haut') : EL.voix.classList.contains('on') && !vu.etroit ? EL.voix : null, y = l ? l.offsetTop + l.offsetHeight + 6 : 0;
      if (vu.yMot !== y) { vu.yMot = y; EL.toasts.style.top = y ? y + 'px' : ''; }
    }
    var mot = GG.sim.messages.creer({
      montre: function (t, g) { EL.toast.textContent = t; EL.toast.className = 'vj-toast ' + g; void EL.toast.offsetWidth; EL.toast.classList.add('neuf'); h.classList.add('message'); poseMot(); },
      cache: function () { h.classList.remove('message'); }
    });
    H.toast = mot.dit;
    function parle(oui) { EL.voix.classList.toggle('on', oui); h.classList.toggle('parle', oui); }      /* .parle : sur un écran étroit, la carte se réduit pour lui laisser la place */
    function dit(t) { EL.voix.lastChild.textContent = t; tVoix = 2.4 + t.length * 0.052; }
    /* un long texte, sur un écran étroit : phrase après phrase, pour qu’il reste de la route à voir */
    function phrases(t) {
      var n = vu.mince || vu.etroit && h.classList.contains('quatre') ? 66 : 110, L = [], m = vu.etroit && t.length > n ? t.match(/[^.!?…]+[.!?…]*\s*/g) || [t] : [t];
      m.forEach(function (x) { var d = L.length - 1; if (d >= 0 && (L[d] + x.trim()).length <= n) L[d] += x; else L.push(x); });
      return L.map(function (x) { return x.trim(); });
    }
    H.voix = function (qui, t) { if (!t) return; file.push([qui || '', t]); if (file.length > 2) file.shift(); };
    H.titre = function (a, b, c, s) { EL.titre.children[0].textContent = a || ''; EL.titre.children[1].textContent = b || ''; EL.titre.children[2].textContent = c || ''; EL.titre.classList.toggle('on', !!b); tTitre = b ? s || 3 : 0; };
    H.compte = function (t) { EL.compte.textContent = t; EL.compte.classList.remove('on'); void EL.compte.offsetWidth; if (t !== '') EL.compte.classList.add('on'); };
    /* un petit mot près de la bonne pédale, le temps du premier départ */
    H.geste = function (ou, t) { var c = ou ? 'vj-geste on ' + ou : 'vj-geste'; if (vu.geste !== c + t) { vu.geste = c + t; EL.geste.className = c; EL.geste.firstChild.textContent = t || ''; h.classList.toggle('vise-gaz', ou === 'gaz'); h.classList.toggle('vise-frein', ou === 'frein'); if (cmd()) { cmd().el.classList.toggle('vise-gaz', ou === 'gaz'); cmd().el.classList.toggle('vise-frein', ou === 'frein'); } } };
    H.actes = function (l) { /* [[id, texte, genre]] : grands boutons, en bas au milieu */
      var c = l.map(function (x) { return x.join(); }).join('|'); if (vu.actes === c) return; vu.actes = c;
      EL.actes.innerHTML = l.map(function (x) { return '<button type="button" data-a="' + x[0] + '" class="' + (x[2] || '') + '">' + esc(x[1]) + '</button>'; }).join('');
    };
    EL.actes.addEventListener('click', function (ev) { var b = ev.target.closest && ev.target.closest('[data-a]'); if (b && H.surActe) H.surActe(b.getAttribute('data-a')); });
    EL.quest.addEventListener('click', function (ev) { var b = ev.target.closest && ev.target.closest('[data-n]'); if (b && !b.disabled && H.surReponse) H.surReponse(+b.getAttribute('data-n')); });
    H.question = function (x) {
      if (vu.quest === x || tRep > 0) return; vu.quest = x; H.classe('demande', x); EL.quest.classList.toggle('on', !!x);
      var c = cmd(); if (c) { c.montrer('klaxon', !x); c.montrer('freinmain', !x); }      /* le panneau prend leur place */
      if (x) EL.quest.innerHTML = '<p>' + esc(x.txt) + '</p>' + x.choix.map(function (t, i) { return '<button type="button" data-n="' + i + '">' + esc(t) + '</button>'; }).join('');
    };
    /* la bonne réponse reste affichée un instant, même si la question suivante est déjà là */
    H.repondu = function (n, bonne) { var b = EL.quest.querySelectorAll('button'), i; tRep = 1.8; for (i = 0; i < b.length; i++) { b[i].disabled = true; if (b[i].textContent === bonne) b[i].className = 'ok'; else if (i === n) b[i].className = 'non'; } };
    H.viseur = function (v, ec) { classe('vis', EL.viseur, 'on', !!v); classe('vish', h, 'cadre', !!v); if (v) { texte('visn', EL.viseur.lastChild, capitale(v.nom || 'la vue')); classe('visok', EL.viseur, 'ok', ec); } };
    H.recul = function (on) { classe('recul', EL.recul, 'on', on); };
    /*
     * La carte postale ne couvre aucun bouton, ni le milieu de la route tant qu’elle tient à côté : au plus près de sa place, en haut à droite, un peu plus petite
     * s’il le faut. Elle glisse ailleurs si l’affichage change sous elle (le viseur se ferme, quelqu’un parle).
     */
    function loge(neuve) {
      var s = EL.cp.style, G = h.clientWidth, F = h.clientHeight, L = [], M = null, c = vu.cp, ferme = !h.classList.contains('cadre'), dur, B, n, w, x, y, l, t, d;
      function range(choix) { var N = e.el.querySelectorAll(choix), i, b, u; for (i = 0; i < N.length; i++) { b = N[i].getBoundingClientRect(); u = N[i].className === 'sim-manche-point' ? b.width / 50 : 0; if (b.width) L.push({ left: b.left - 37 * u, right: b.right + 37 * u, top: b.top - 10 * u, bottom: b.bottom + 10 * u }); } }      /* la course du volant au doigt déborde de son bouton */
      function touche(b, i) { return (n < 2 || i < dur) && x < b.right + 4 && x + l > b.left - 4 && y < b.bottom + 4 && y + t > b.top - 4; }
      vu.loge = h.className;
      if (neuve) { s.cssText = ''; c = vu.cp = { w: 186, x: EL.cp.offsetLeft, y: EL.cp.offsetTop }; c.bord = G - c.x - 212; c.haut = c.y - 78; }
      range('.sim-manche-point, .sim-rond, .sim-pedale, .vj-actes button, ' + (ferme ? '.vj-carte, .vj-vite' : '.vj-viseur b')); dur = L.length;
      range('.vj-voix.on, .vj-geste.on span' + (ferme ? ', .vj-plan.on, .vj-jauges > div' : '')); B = EL.toasts.getBoundingClientRect(); x = (B.left + B.right) / 2; L.push({ left: x - 105, right: x + 105, top: 0, bottom: c.haut + 46 });      /* et la ligne des messages */
      /* à côté du milieu ; sinon n’importe où ; sinon par-dessus ce qui n’est ni commande, ni carte, ni compteur */
      for (n = 0; n < 3 && !M; n++) for (w = c.w; w > 100; w -= 8) {
        s.width = w + 'px'; if (EL.cp.scrollWidth > w) break;      /* le nom doit tenir */
        B = EL.cp.offsetHeight; l = w + B * 0.052; t = B + w * 0.052;      /* penchée de trois degrés */
        for (y = c.haut + 6; y < F - t - 6; y += 6) for (x = c.bord + 8; x < G - c.bord - l - 8; x += 6) {
          d = abs(x - c.x) + abs(y - c.y) + 4 * (c.w - w); if (M && d >= M.d || !n && x < G / 2 + 4 && x + l > G / 2 - 4 || L.some(touche)) continue;
          M = { d: d, w: w, x: x, y: y, g: x + (l - w) / 2, h: y + (t - B) / 2 };
        }
      }
      if (!M) { s.cssText = ''; return; }
      if (!neuve) s.transition = 'opacity .3s, transform .5s, left .35s, top .35s';
      s.right = 'auto'; s.left = M.g + 'px'; s.top = M.h + 'px'; s.width = M.w + 'px'; c.w = M.w; c.x = M.x; c.y = M.y;
    }
    H.postale = function (image, nom) {
      EL.cp.innerHTML = ''; var c = document.createElement('canvas'), x; c.width = 300; c.height = 170;
      try { x = c.getContext('2d'); var l = image.width, t = image.height, k = max(300 / l, 170 / t); x.drawImage(image, (300 - l * k) / 2, (170 - t * k) / 2, l * k, t * k); } catch (y) { /* sans image */ }
      EL.cp.appendChild(c); var p = document.createElement('p'); p.textContent = capitale(nom); EL.cp.appendChild(p); EL.cp.classList.remove('on'); loge(true); void EL.cp.offsetWidth; EL.cp.classList.add('on'); tCarte = 4.2;
    };

    /* garder sa place auprès de quelqu’un : l’écart est sur la carte ; la jauge dit la part du temps où il est bon, celle que l’étoile regarde */
    function vise(type) { return (M.objectifs || []).filter(function (o) { return o.test && o.test.type === type; })[0]; }
    var PLACE = vise('ecart'), CUMUL = vise('regularite');
    function jauge(n) {
      var J = g.jauges, r = g.reste;
      switch (n) {
        case 'temps': return r !== null && r !== undefined && r < 1e5 ? ['Reste', montre(r), r < 20 ? 'mal' : ''] : ['Temps', montre(J.temps), ''];
        case 'confort': return ['Confort', Math.round(J.confort) + ESP + '%', J.confort < 60 ? 'mal' : '', J.confort / 100];
        case 'fragile': return [M.fragile && M.fragile.objet === 'glaces' ? 'Glaces' : M.fragile && M.fragile.objet === 'oeufs' ? 'Œufs' : 'Colis', M.fragile && M.fragile.nombre ? String(Math.round(M.fragile.nombre * J.fragile / 100)) : Math.round(J.fragile) + ESP + '%', J.fragile < 60 ? 'mal' : '', J.fragile / 100];
        case 'respect': return ['Limites', Math.round(J.respect) + ESP + '%', J.respect < 85 ? 'mal' : '', J.respect / 100];
        case 'energie': return ['Énergie', signe(J.energie, 2) + ESP + 'kWh', ''];
        case 'carburant': return ['Essence', virgule(max(0, J.carburant * (M.litres || 35)), 2) + ESP + 'L', J.carburant < 0.004 ? 'mal' : ''];
        case 'freins': return ['Freins', Math.round(J.freins * 100) + ESP + '%', J.freins < 0.35 ? 'mal' : '', J.freins];
        case 'ecart': if (CUMUL) { r = g.compteurs.reguler; return ['Écart cumulé', Math.ceil(r - 1e-6) + ESP + 's', r > CUMUL.test.valeur ? 'mal' : '']; }
          if (!PLACE) return null; r = g.compteurs.bon / g.compteurs.bonTot; return g.compteurs.bonTot > 1 ? ['Bien placé', Math.floor(100 * r) + ESP + '%', 100 * r < PLACE.test.valeur ? 'mal' : '', r] : null;
        case 'phares': return ['Feux', P.phares === 2 ? 'Phares' : 'Codes', ''];
      }
      return null;
    }
    /* dix fois par seconde : tout ce qui se lit */
    function lent() {
      var bord = e.marges, large = e.l - bord.g - bord.d;      /* la place entre les encoches. etroit, mince : les textes se partagent la largeur ; bas : « À main », au-dessus du frein, monterait jusqu’aux jauges */
      classe('etroit', h, 'etroit', large < 840); classe('mince', h, 'mince', large < 620); classe('bas', h, 'bas', e.h - bord.h - bord.b - 233 * borne(e.h / 400, 0.88, 1.25) < 160);
      var v = P.v, n, ic = '', d = '', t = '', w, cons = g ? g.consigne : '', L = '', i, x;
      if (g) {
        n = P.indique(R.fleches); ic = n.genre; d = n.gros || (n.distance < 0 ? '' : metres(n.distance)); t = n.dit || (g.detail && !(ic === 'giratoire' && n.distance < 200) ? g.detail : n.cible ? ic === 'recul' ? n.mot : '' : n.rue ? court(n.rue) : n.mot);
      } else {
        w = P.belvedere(700); x = v.route && v.route.t >= 0 ? P.route.troncon(v.route.t) : null; cons = x && x.rue || P.autour();
        if (w && P.belvD < 700) { ic = 'vue'; d = P.belvD < 40 ? 'Ici' : metres(P.belvD); t = P.belvD < 40 ? 'Arrêtez-vous un instant' : 'Un belvédère par ici'; } else { ic = 'balade'; d = rues(P.vus.l.length); t = virgule(P.vus.km, 1) + ESP + 'km sur ' + KM_TOTAL; }
      }
      if (vu.ic !== ic) { vu.ic = ic; EL.fl.innerHTML = ICONES[ic] || ''; }
      texte('dist', EL.dist, d); texte('rue', EL.rue, t); texte('cons', EL.cons, cons); classe('vide', EL.carte, 'vide', !ic && !cons); classe('seule', EL.carte, 'seule', !ic && !d && !t);
      if (g) {
        for (i = 0; i < g.montre.length; i++) { x = jauge(g.montre[i]); if (x) L += '<div class="' + x[2] + '"><span>' + x[0] + '</span><b>' + x[1] + '</b>' + (x[3] === undefined ? '' : '<i><u style="width:' + Math.round(borne(x[3], 0, 1) * 100) + '%"></u></i>') + '</div>'; }
        if (H.fantome !== null && H.fantome !== undefined) { x = abs(H.fantome) < 0.05 ? 'Fantôme' : H.fantome < 0 ? 'Retard' : 'Avance'; L += '<div class="' + (x === 'Retard' ? 'mal' : 'or') + '"><span>' + x + '</span><b>' + virgule(abs(H.fantome), 1) + ESP + 's</b></div>'; }
        if (g.points) L += '<div><span>Points</span><b>' + milliers(g.points) + '</b></div>';
        if (L !== jaugesVues) { jaugesVues = L; EL.jau.innerHTML = L; }
      }
      w = Math.round(P.limite * 3.6 / 10) * 10; texte('lim', EL.lim, w >= 20 && w <= 130 ? String(w) : ''); classe('limc', EL.lim, 'cache', !(w >= 20 && w <= 130) || M.ferme); classe('trop', EL.boiteV, 'trop', !M.ferme && w >= 20 && v.vitesse * 3.6 > w + 6);
      texte('rap', EL.rap, v.rapport < 0 ? 'R' : abs(v.vitesse) < 0.3 && !v.gaz ? 'P' : P.fiche.moteurType === 'electrique' || P.voiture === 'nacre' ? 'D' : v.rapport ? String(v.rapport) : 'N');
    }
    H.maj = function (dt) {
      var v = P.v;
      if (mot.texte) { mot.maj(); if (mot.texte) poseMot(); }
      texte('v', EL.vite, String(Math.round(abs(v.vitesse) * 3.6)));
      tLent -= dt; if (tLent <= 0) { tLent = 0.1; lent(); }
      if (tTitre > 0) { tTitre -= dt; if (tTitre <= 0) EL.titre.classList.remove('on'); }
      if (tRep > 0) tRep -= dt;
      if (tCarte > 0) { tCarte -= dt; if (tCarte <= 0) EL.cp.classList.remove('on'); else if (vu.loge !== h.className) loge(false); }
      if (tVoix > 0) { if (!(vu.etroit && mot.texte)) tVoix -= dt; if (tVoix <= 0 && !suite.length) parle(false); }
      else if (suite.length) dit(suite.shift());
      else if (file.length && !H.silence) { var x = file.shift(); EL.voix.firstChild.textContent = x[0]; suite = phrases(x[1]); dit(suite.shift()); parle(true); if (H.surVoix) H.surVoix(x[1]); }
      if (vu.poste !== K.dedans) { vu.poste = K.dedans; h.classList.toggle('poste', K.dedans); x = cmd(); if (x) x.el.classList.toggle('poste', K.dedans); }
      var plan = R.carte !== false && !K.dedans && !K.recul && !K.photo && K.intro <= 0;
      classe('plan', EL.plan, 'on', plan);
      if (plan) { tPlan -= dt; if (tPlan <= 0) { tPlan = 0.1; dessine(ctx, 232, v.x, v.z, v.cap, 130 + 150 * lisse(4, 22, v.vitesse), g ? (g.guide === false ? null : g.parcours) : null, g && g.cible, null, null); } } else tPlan = 0;
    };
    H.vider = function () { mot.neuf(); file.length = suite.length = 0; tRep = 0; tVoix = 0; parle(false); EL.titre.classList.remove('on'); tTitre = 0; H.geste('', ''); H.question(null); H.actes([]); H.viseur(null); H.compte(''); };
    H.changer = function (n) { P = n; g = n.g; jaugesVues = ''; EL.jau.innerHTML = ''; H.place(); };
    H.detruire = function () { if (h.parentNode) h.parentNode.removeChild(h); };
    H.place();
    return H;
  }

  /* ================================================================
   * 5. Les panneaux : pause, bilan, essai manqué
   * ================================================================ */
  function panneau(ecran, classe, html, actions) {
    var d = document.createElement('div'), arme = false;
    d.className = 'sim-panneau ' + classe; d.setAttribute('role', 'dialog'); d.innerHTML = html;
    /* le doigt qui vient d’appuyer sur « Pause » se relève sur le panneau tout juste ouvert : on n’écoute que les appuis commencés ici (ou au clavier) */
    d.addEventListener('pointerdown', function () { arme = true; });
    d.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-a]') : null;
      if (!b || b.disabled || (!arme && ev.detail !== 0)) return;
      try { GG.sfx.play('tap'); GG.haptic('light'); } catch (x) { /* sans son */ }
      actions(b.getAttribute('data-a'), b);
    });
    ecran.el.appendChild(d);
    return { el: d, fermer: function () { if (d.parentNode) d.parentNode.removeChild(d); } };
  }
  function bouton(a, texte, genre) { return '<button type="button" class="sim-btn ' + (genre || '') + '" data-a="' + a + '">' + texte + '</button>'; }
  function segments(nom, titre, choix, actuel) {
    return '<div class="av-regle"><span>' + titre + '</span><div class="av-seg" role="group" aria-label="' + titre + '">' + choix.map(function (c) { return '<button type="button" data-a="' + nom + ':' + c[0] + '" aria-pressed="' + (c[0] === actuel) + '" class="' + (c[0] === actuel ? 'on' : '') + '">' + c[1] + '</button>'; }).join('') + '</div></div>';
  }
  function boutonsPause(P, tour) {
    return bouton('reprendre', 'Reprendre', 'jeu') + bouton('remettre', 'Remettre sur la route', 'large') + (tour ? '' : bouton('recommencer', P.libre ? 'Au départ' : 'Recommencer')) + bouton('quitter', 'Quitter', tour ? 'large' : '');
  }
  /* des kilomètres derrière soi : on ne les efface pas d’un seul toucher */
  function boutonsDebut() { return '<p class="vj-sur">Repartir du tout début\u00a0?</p>' + bouton('passage', 'Dernier passage', 'jeu') + bouton('debut', 'Du tout début') + bouton('non', 'Annuler'); }
  function htmlPause(P, K, R, tour) {
    var son = true, M = P.mission; try { son = GG.reglages.get('son') !== false; } catch (x) { /* réglage absent */ }
    var obj = (M.objectifs || []).map(function (q) { return '<li><i>★</i><span>' + esc(q.txt) + '</span></li>'; }).join('');
    var libre = P.libre ? '<p class="vj-libre">' + esc(rues(P.vus.l.length, 'parcourue') + ', ' + virgule(P.vus.km, 1) + ESP + 'km sur ' + KM_TOTAL + '.') + '<br>' + esc((P.cartes.length ? P.cartes.length + (P.cartes.length > 1 ? ' cartes postales trouvées' : ' carte postale trouvée') + ' cette fois-ci.' : 'Les belvédères cachent des cartes postales\u00a0: arrêtez-vous devant la vue.')) + '</p>' : '';
    return '<div class="av-pause vj-pause sim-defile" style="grid-template-columns:minmax(0,1fr) minmax(0,1.6fr)"><div class="av-pause-g"><small>' + esc(P.libre ? 'Balade' : tour ? 'Au tour de ' + tour.nom : M.quotidien ? 'Défi du jour' : 'Mission ' + M.n) + '</small><h2>' + esc(P.libre ? M.lieu : M.nom) + '</h2>' + (obj ? '<ul class="av-obj">' + obj + '</ul>' : libre) +
      '</div><div class="av-pause-b" style="grid-auto-columns:auto">' + boutonsPause(P, tour) + '</div><div class="av-pause-d">' +
      segments('niveau', 'Conduite', [['assiste', 'Assistée'], ['normal', 'Normale'], ['realiste', 'Réaliste']].slice(M.niveauMin ? 1 : 0), P.niveau) +
      segments('vue', 'Vue', [['conducteur', 'Volant'], ['capot', 'Capot'], ['proche', 'Derrière'], ['large', 'De loin']], K.nom) +
      segments('main', 'Volant', [['incline', 'En inclinant'], ['doigt', 'Au doigt']], R.inclinaison ? 'incline' : 'doigt') +
      (M.niveauMin ? '' : segments('auto', 'Pédales', [['non', 'Gaz et frein'], ['oui', 'Je ne fais que tourner']], R.autoGaz ? 'oui' : 'non')) +
      segments('sens', 'Sensibilité du volant', [['0.7', 'Douce'], ['1', 'Normale'], ['1.35', 'Vive']], String(R.sensibilite === 0.7 || R.sensibilite === 1.35 ? R.sensibilite : 1)) +
      segments('qualite', 'Qualité de l’image', [['auto', 'Auto'], ['eco', 'Économe'], ['normale', 'Normale'], ['haute', 'Haute']], R.qualite || 'auto') +
      segments('son', 'Sons', [['oui', 'Oui'], ['non', 'Non']], son ? 'oui' : 'non') + '<p class="av-note"></p></div></div>';
  }
  /* sur un très petit écran, le mot de fin peut passer sous les boutons du bilan : une pointe, à côté d’eux, dit qu’il reste à lire plus bas */
  function encore(el) {
    var f = el.querySelector('.av-fin'), l = f.querySelector('.av-fin-b'), mot = f.querySelector('.vj-mot'), p = document.createElement('i');
    function voit() { p.style.opacity = mot && mot.getBoundingClientRect().bottom - l.firstChild.getBoundingClientRect().top > 3 ? 1 : 0; }
    p.setAttribute('aria-hidden', 'true'); p.style.cssText = 'position:absolute;right:26px;top:50%;width:12px;height:12px;margin-top:-11px;border:solid #ffcf7a;border-width:0 3px 3px 0;transform:rotate(45deg);pointer-events:none;transition:opacity .2s';
    l.appendChild(p); f.addEventListener('scroll', voit); if (window.ResizeObserver) new ResizeObserver(voit).observe(f); voit();
  }
  /*
   * Le mot de fin raconte une mission réussie de bout en bout. Quand l’étoile dont il parle manque, on dit ce qui s’est vraiment passé : [rang de cette étoile, le mot].
   * RECIT : ces mots-là parlent de la personne, ils ne sont pas d’elle ; pas de nom devant.
   */
  var SINON = {
    cles: [1, 'Elle est rentrée avec une histoire à raconter. Une tôle, ça se redresse. Gardez les clés.'],
    creneau: [2, 'La terrasse a applaudi, le pare-chocs un peu moins. Quelqu’un a offert une orangeade.'],
    oeufs: [1, 'Le chef a compté deux fois, puis il a sorti la poêle. Ce sera omelette pour tout le monde.'],
    taxi: [1, 'Il est arrivé un peu froissé, le smoking aussi. Le pourboire tient dans une main.'],
    glaces: [1, 'Trente mètres de queue, et de quoi servir les plus rapides. Les autres ont eu une paille.'],
    cap: [1, 'Le cap est bouclé. L’aiguille, elle, n’en a fait qu’à sa tête. On la dresse au prochain tour\u00a0?'],
    goutte: [1, 'Vous voilà en bas, et la batterie n’a pas gagné grand-chose. Levez le pied plus tôt\u00a0: la pente fera le reste.'],
    guide: [2, 'Elle a tout raconté, et vous regardiez la mer. On vous comprend. Même heure la semaine prochaine\u00a0?'],
    cones: [2, 'Deux manches, et de quoi vous taquiner un moment. On vous garde une place dimanche prochain.'],
    orage: [1, 'Trempé, un peu cabossé, à l’heure de la soupe. Le ciel, lui, se demande encore ce qui s’est passé.'],
    lune: [1, 'Question phares, des auditeurs ont appelé. Rien de grave\u00a0: on vous remet la même lune demain soir.']
  }, RECIT = { taxi: 1, guide: 1, cousin: 1, freins: 1, reserve: 1, bateau: 1 };
  function motDeFin(M, res) {
    var s = SINON[M.id]; if (res.issue !== 'gagne') return esc(res.cause || 'On recommence quand vous voulez.');
    return M.fin ? (RECIT[M.id] ? '' : '<b>' + esc(M.qui || 'Marcel') + '</b> ') + esc(s && !res.etoiles[s[0]] ? s[1] : M.fin) : '';
  }
  MOD.motDeFin = motDeFin;
  function htmlFin(P, res, bilan, tour) {
    var gagne = res.issue === 'gagne', M = P.mission, h = '', k, l, autres, mot = motDeFin(M, res), prix = bilan && bilan.prix;
    function valeur(d) { return '<b>' + esc(d.valeur).replace(/^-/, '−') + '</b>'; }
    for (k = 0; k < 3; k++) h += '<i class="' + (res.etoiles[k] ? 'ok' : bilan && bilan.etoiles && bilan.etoiles[k] ? 'deja' : '') + '" style="--i:' + k + '">★</i>';
    /* les étoiles d’abord ; le reste tient sur une ligne ; le temps est déjà avec les points */
    autres = (bilan && bilan.record && gagne ? '<span class="av-record" style="margin:0">Votre meilleur score</span>' : '') + res.details.filter(function (d) { return (d.ok === null || d.ok === undefined) && d.txt !== 'Temps'; }).map(function (d) { return '<span>' + esc(d.txt) + ' ' + valeur(d) + '</span>'; }).join('');
    l = res.details.filter(function (d) { return d.ok !== null && d.ok !== undefined; }).map(function (d, n) { return '<li class="' + (d.ok ? 'ok' : '') + '" style="--i:' + n + '"><i>★</i><span>' + esc(d.txt) + '</span>' + valeur(d) + '</li>'; }).join('');
    return '<div class="av-fin vj-fin sim-defile ' + (gagne ? 'gagne' : '') + '" style="grid-template-columns:minmax(0,.76fr) minmax(0,1.24fr);row-gap:6px"><div class="av-fin-g"><small>' + esc(tour ? 'Au tour de ' + tour.nom : (M.quotidien ? 'Défi du jour' : 'Mission ' + M.n) + ' · ' + M.nom) + (res.realiste ? ' · Réaliste' : '') + '</small><h2>' + (gagne ? 'Mission accomplie' : 'Ce n’est que partie remise') + '</h2><div class="av-etoiles">' + h + '</div>' +
      '<div class="av-points"><b data-v="' + res.score + '">0</b> points · ' + montre(res.temps) + '</div></div>' +
      '<div class="av-fin-d"><ul class="av-obj">' + l + '</ul>' + (autres ? '<div class="vj-autres" style="align-items:center">' + autres + '</div>' : '') + '</div>' + (prix ? '<div class="vj-prix"><svg viewBox="0 0 200 200" aria-hidden="true">' + prix.dessin + '</svg><span>Toutes les étoiles du chapitre\u00a0! L’autocollant «\u00a0' + esc(prix.nom) + '\u00a0»' + (prix.teinte ? ' et une teinte de plus sont à vous.' : ' est à vous.') + '</span>' + bouton('garage', 'Voir au garage') + '</div>' : '') +
      (mot ? '<p class="vj-mot" style="grid-column:1/3;margin:0">' + mot + '</p>' : '') + '<div class="av-fin-b">' +
      (tour ? bouton('quitter', 'Au suivant', 'jeu') : (gagne && bilan && bilan.suivante ? bouton('suivante', 'Mission suivante', 'jeu') : '') + (!gagne && P.g.passage() ? bouton('passage', 'Dernier passage', 'jeu') : '') + bouton('recommencer', gagne ? 'Rejouer' : 'Recommencer', gagne && bilan && bilan.suivante || !gagne && P.g.passage() ? '' : 'jeu') + bouton('quitter', 'Carte')) + '</div></div>';
  }

  /* ================================================================
   * 6. « Prenez le volant » : la première fois, voiture à l’arrêt, trois cônes à toucher sur l’arc de direction
   *    Les vraies roues et le vrai volant tournent : on apprend le geste sur la vraie voiture. Rend 'incliner', 'doigt' ou 'ferme'.
   * ================================================================ */
  var CONES = [0.4, -0.4, 0.68];                                   /* touchés à 20°, 20° et 29° de volant : un enfant y arrive du premier coup, sans se tordre les poignets */
  function creerEssai(e, cmd, R, o) {
    var d = document.createElement('div'), rend, mode = R.inclinaison ? 'incliner' : 'doigt', etape = 0, pris = 0, t = 0, muet = 0, fini = false, x = 0, I = GG.sim.inclinaison, n = cmd.inclinaison, X = { actif: true };
    d.className = 'vj-essai'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Prenez le volant');
    d.innerHTML = '<div class="vj-essai-haut"><h2>Prenez le volant</h2><p aria-live="polite"></p><div class="vj-arc"><svg viewBox="0 0 340 74" aria-hidden="true"><path d="M20 58Q170 -14 320 58" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="7" stroke-linecap="round"/><path class="mi" d="M170 14v16" stroke="#fff" stroke-width="3" stroke-linecap="round"/><g class="cone"><path d="M-11 14 0-15 11 14z" fill="#ff7a2e"/><path d="M-7.200 4h14.400M-3.700-5h7.400" stroke="#fff" stroke-width="4"/><path d="M-15 15h30" stroke="#ff7a2e" stroke-width="5" stroke-linecap="round"/></g><g class="main"><circle r="15" fill="none" stroke="#fff" stroke-width="5"/><path d="M-14 0h28M0 0v14" stroke="#fff" stroke-width="4"/></g></svg></div></div>' +
      '<div class="vj-essai-bas"><small>On joue à l’arrêt, à la maison ou côté passager. Jamais en conduisant.</small><div class="vj-essai-pas"><i></i><i></i><i></i></div><div class="av-seg"><button type="button" data-m="incliner">En inclinant</button><button type="button" data-m="doigt">Au doigt</button></div><button type="button" class="sim-btn" data-m="go">Passer</button></div>';
    e.el.appendChild(d);
    var tx = d.querySelector('p'), cone = d.querySelector('.cone'), main = d.querySelector('.main'), pas = d.querySelectorAll('.vj-essai-pas i'), segs = d.querySelectorAll('.av-seg button'), go = d.querySelector('.sim-btn');
    function dit(s) { if (tx.textContent !== s) tx.textContent = s; }
    function lieu(v) { var u = (v + 1) / 2, a = 1 - u; return [20 * a * a + 340 * a * u + 320 * u * u, 58 * a * a - 28 * a * u + 58 * u * u]; }
    function pose(el, v, extra) { var p = lieu(borne(v, -1, 1)); el.setAttribute('transform', 'translate(' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ')' + (extra || '')); }
    function choisit(m) {
      mode = m; muet = 0; R.inclinaison = m === 'incliner'; cmd.regler({ inclinaison: R.inclinaison }); o.surMode();
      segs[0].classList.toggle('on', m === 'incliner'); segs[1].classList.toggle('on', m === 'doigt'); segs[0].setAttribute('aria-pressed', String(m === 'incliner')); segs[1].setAttribute('aria-pressed', String(m === 'doigt'));
      vise(etape);
    }
    function vise(i) {
      etape = i; pris = 0; var k; for (k = 0; k < 3; k++) pas[k].className = k < i ? 'ok' : k === i ? 'ici' : '';
      cone.style.display = i < 3 ? '' : 'none';
      if (i < 3) { pose(cone, CONES[i]); dit(mode === 'incliner' ? (CONES[i] > 0 ? 'Penchez le téléphone à droite, comme un volant, jusqu’au cône.' : 'À gauche, maintenant.') : (CONES[i] > 0 ? 'Posez le pouce gauche sur l’image et glissez à droite, jusqu’au cône.' : 'À gauche, maintenant.')); if (i === 2) dit('Encore à droite, plus loin.'); } else {
        dit(mode === 'incliner' ? 'C’est ça. Tenez le téléphone comme il vous plaît\u00a0: cette position sera le tout droit.' : 'C’est ça. Relâchez, elle se remet droite.'); go.textContent = 'C’est parti'; go.classList.add('jeu');
      }
    }
    function termine(r) { if (fini) return; fini = true; X.actif = false; d.classList.add('parti'); setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 320); rend(r); }
    d.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-m]'), m = b && b.getAttribute('data-m'); if (!m) return;
      try { GG.sfx.play('tap'); } catch (z) { /* rien */ }
      if (m === 'go') { if (mode === 'incliner') cmd.calibrer(); termine(mode); return; }
      if (m === mode) return;
      if (m === 'incliner') { if (!n) { dit('Cet appareil n’a pas de capteur d’inclinaison.'); return; } I.demander().then(function (r) { if (fini) return; if (r === 'ok') choisit('incliner'); else dit(o.pourquoi()); }); } else choisit('doigt');
    });
    /* à chaque image, avec la direction de cette image */
    X.maj = function (dt, direction) {
      t += dt; x = direction; pose(main, x, ' rotate(' + (x * 95).toFixed(1) + ')');
      if (etape < 3 && !pris && t > 0.5 && (CONES[etape] > 0 ? x > CONES[etape] - 0.07 : x < CONES[etape] + 0.07)) { pris = t; pas[etape].className = 'ok'; cone.classList.add('pris'); o.touche(etape); }
      if (pris && t - pris > 0.4) { cone.classList.remove('pris'); vise(etape + 1); }
      if (mode === 'incliner' && n) { muet = n.muet() ? muet + dt : 0; if (muet > 1.6) { muet = -1e9; choisit('doigt'); dit(o.pourquoi() + ' En attendant, glissez le pouce gauche.'); } }
    };
    X.fermer = function () { termine('ferme'); };
    X.direction = function () { return etape < 3 ? CONES[etape] : 0; };
    if (o.message) { choisit('doigt'); dit(o.message); } else choisit(mode);
    X.fini = new Promise(function (f) { rend = f; });
    return X;
  }

  /* ================================================================
   * 7. L’assemblage
   * ================================================================ */
  function rgb(hex) { var c = new THREE.Color(hex); return [c.r, c.g, c.b]; }
  /* la teinte du garage, parmi celles de la peinture : la plus proche si elle n’y est pas */
  function teindre(a, id, hex) {
    var l = GG.sim.voitures.TEINTES && GG.sim.voitures.TEINTES[id], i, m = 1e9, k = 0, c, q, d;
    if (!hex || !l) return a.teinte(0);
    c = rgb(hex);
    for (i = 0; i < l.length; i++) { q = l[i].c; d = Math.pow(sqrt(q[0]) - sqrt(c[0]), 2) + Math.pow(sqrt(q[1]) - sqrt(c[1]), 2) + Math.pow(sqrt(q[2]) - sqrt(c[2]), 2); if (d < m) { m = d; k = i; } }
    if (m > 0.004) { l.push({ nom: 'garage', c: c, n: l[k].n, m: l[k].m, s: l[k].s }); k = l.length - 1; a.teinte(k); l.pop(); return k; }
    return a.teinte(k);
  }
  var SOL4 = [0, 0, 0, 0], MOTEUR = { pitchoun: 'auto4', farandole: 'auto4', girelle: 'auto6', nacre: 'electrique', bastidon: 'auto4' };

  /* le levier des clignotants et son relais. On pousse le levier, et le voyant s’allume avec le premier « tic » un rien après ; « tac » quand il
     s’éteint ; à la fin le levier revient, et le relais se tait. Même horloge que le voyant (voiture-modeles.js) : ils ne se décalent jamais.
     L’image arrive toujours un peu après l’instant juste, tantôt plus, tantôt moins : le clic attend le reste de RETARD (s), et bat régulier à toute cadence */
  var LEVIER = 0.09, CYCLE = 0.72, ALLUME = 0.38, RETARD = 0.034;
  MOD.clignotant = function (bruit) {
    var X = { g: false, d: false, allume: false }, cote = '', attente = 0, t = 0;
    X.maj = function (dt, voulu) {
      var la;
      if (voulu !== cote) {
        if (cote && !voulu) bruit('comodo-fin', 0);
        if (X.allume) { X.allume = false; bruit('clignotant-fin', 0.03); }
        if (voulu) { bruit('comodo', 0); attente = LEVIER; }
        cote = voulu; t = 0; X.g = X.d = false;
      }
      if (!cote) return;
      if (attente > 0) { attente -= dt; if (attente > 0) return; }
      X.g = cote === 'g'; X.d = cote === 'd';
      t += dt; la = t % CYCLE < ALLUME;
      if (la !== X.allume) { X.allume = la; bruit(la ? 'clignotant' : 'clignotant-fin', max(0, RETARD - t % CYCLE + (la ? 0 : ALLUME))); }
    };
    return X;
  };
  /* de combien le moteur d’une autre voiture sonne plus aigu (elle vient), ou plus grave (elle s’éloigne). b : l’autre ; vx, vz : ma vitesse ; dx, dz : d’ici à elle, à d mètres.
     Une voiture de mission ne dit pas sa vitesse par axe, seulement son cap et son allure */
  MOD.doppler = function (b, vx, vz, dx, dz, d) {
    var x = b.vx === undefined ? sin(nb(b.cap, 0) * RAD) * nb(b.v, 0) : nb(b.vx, 0), z = b.vz === undefined ? -cos(nb(b.cap, 0) * RAD) * nb(b.v, 0) : nb(b.vz, 0);
    return 1 / (1 + ((x - vx) * dx + (z - vz) * dz) / (d + 1) / 340);
  };
  /* la voiture d’à côté que l’on entend : la plus proche. Quand ce n’est plus la même, l’une s’efface et l’autre vient, en moins d’une demi-seconde ; part : 0 à 1 */
  MOD.voisine = function () {
    var X = { b: null, part: 0 };
    X.maj = function (b, dt) {
      if (X.b && X.b !== b && X.b.actif && X.part > 0) X.part = max(0, X.part - dt / 0.2);
      else { if (X.b !== b) { X.b = b; X.part = 0; } X.part = min(1, X.part + dt / 0.25); }
      return X.b;
    };
    return X;
  };
  /* les vrais bruits de la voiture et de la circulation : lus et dépliés par l’ouvrier pendant que le paysage se prépare. Jamais une erreur : sans eux, les sons calculés */
  MOD.vraisSons = function (d, id, encore) {
    var S = GG.sim.sons, I = d.index && d.index.fichiers || {};
    return Promise.all([id, 'circulation'].map(function (k) {
      var f = 'voitures/' + k + '-sons.bin';
      if (!S || !S.vrais || S.vrais(k) || !I[f]) return null;
      return Promise.resolve().then(function () { return d.lire(f, 'paquet'); }).then(function (p) { if (!encore || encore()) S.vrais(k, p); }).then(null, rien);
    }));
  };

  MOD.lancer = function (o) {
    THREE = root.THREE;
    var M = o.mission, R = o.reglages || {}, d = o.corniche, r = d.route, id = o.voiture || M.voiture, vivant = true, e, scene, P = null, T = null, K = null, H = null, a = null, c2 = null, retro = null, cmd = null, son = null, retire = [];
    var etat = { voile: 0, tFin: 0, bilan: null, note: false, panneau: null, pause: null, forcer: null, essai: null, muet: 0, perdu: false, noir: null, klaxon: 0, clign: '', tClign: 0, tActe: 0, choix: -1, feux: 0, veut: -1, tour: o.tour || null, eclair: 0, tEclair: 9, tonnerre: 0, balai: 0, roulis: 0, parti: false, depart: 0, geste: '', tMuet: 0, degrade: 0, heure: nb(M.heure, 15), tHeure: 0, bip: 0, recul: 0, crisse: 0, tApprend: 0, lent: 0 };
    var place = o.reprise ? 1 : o.gardee ? 2 : 0;      /* la place gardée sur le téléphone : aucune (0), celle de ce départ (1), celle d’un départ d’avant (2) */
    var DIRE_C = { camera: null, nuit: 0, pluie: 0, heure: 15, tunnel: 0, route: { hg: 0, hd: 0, dg: 4, dd: 4, ng: 0, nd: 0, nu: 0 }, bati: 0, croises: [], lumieres: [], carte: { points: new Float32Array(160), n: 0, distance: 0, sens: 0, texte: '', limite: 0, metres: 420 } };
    var MURS = [], MAISONS = [{ d: 0, h: 0 }, { d: 0, h: 0 }], horsRoute = 9;      // ce qui borde la route : bords()
    var gar = { x: 1e9, z: 0, no: 0, l: [], n: 0, brut: [], a: [], vue: { autos: [], cyclistes: [], pietons: null } }, FORMES = { citadine: 'petite', cabriolet: 'vieille', berline: 'break', coupe: 'compacte', camera: 'break', fourgon: 'camionnette', agents: 'camionnette', velo: 'velo' }, GENRES = ['compacte', 'petite', 'compacte', 'petite', 'vieille', 'compacte', 'petite'], SG = {};
    var barres = { t: 0, l: [], cle: '' };
    var fant = { t: 0, trace: null, lu: null, meilleur: null }, suj = { x: 0, y: 0, z: 0 }, FEUX = { phares: 0, stop: undefined, recul: undefined, g: false, d: false, detresse: false }, CAM = { x: 0, y: 0, z: 0, dx: 0, dz: -1 }, S = r.nouveau(), pluieV = 0;
    var AUTO = { route: 1, paves: 0, gravier: 0, bosse: 0, eau: 0, toit: 0, tunnel: 0, autre: null }, AUTRE = { tours: 1500, charge: 0.4, distance: 99, pan: 0, vitesse: 0, doppler: 1, part: 1 }, voisin = MOD.voisine();
    var ES = { tours: 0, charge: 0, vitesse: 0, vitesseSol: 0, interieur: 0, distance: 0, doppler: 1, surface: 'piste', sol: 1, glisse: 0, freins: 0, pluie: 0, rapport: 0, marche: 1, auto: AUTO };
    var cligne = MOD.clignotant(function (n, delai) { if (K.dedans || K.nom === 'capot') joue(n, { volume: 0.42, delai: delai }); }), coupe = false;          /* on les entend de sa place, pas du dehors. coupe : le contact l’est */
    if (jeu) jeu.finir(null);

    function ferme() { if (etat.panneau) { etat.panneau.fermer(); etat.panneau = null; } if (etat.pause) { etat.pause.fermer(); etat.pause = null; } }
    function finir(res) {
      if (!vivant) return;
      vivant = false; jeu = null; if (GG.sim.test === MOD.test && etat.testAvant) GG.sim.test = etat.testAvant; ferme(); if (etat.essai) etat.essai.fermer();
      retire.forEach(function (f) { f(); }); retire = [];
      try { GG.sim.sons.taire(); } catch (x) { /* rien à taire */ }
      try { GG.sim.chargeVoiture.auCalme(-1); } catch (y) { /* déjà arrêté */ }
      if (etat.noir && etat.noir.parentNode) etat.noir.parentNode.removeChild(etat.noir);
      if (e && e.canvas) e.canvas.style.transform = '';
      [H, cmd, son, retro, c2, a, T].forEach(function (q) { if (q && q.detruire) { try { q.detruire(); } catch (z) { console.error(z); } } });
      if (r) { var k; for (k in (T && T.poses) || {}) { try { r.retirer(k); } catch (w) { /* déjà ôté */ } } if (r.relever) r.relever(); }
      if (e && e.ouvert()) e.fermer();
      if (res && o.surFin) o.surFin(res);
    }
    /* le téléphone a repris l’image : la même mission repart de l’endroit même quand c’est possible, du dernier passage, ou du début ; en balade, de la rue où l’on était */
    function gardeIci() {
      if (son) son.pause(true);          /* la partie s’arrête là : rien ne ronronne sous le panneau */
      etat.garde = o.reprise || null; if (!P || !jeu) return etat.garde ? 'vol' : 'debut'; if (etat.bilan) return ''; etat.garde = null;
      if (P.g) etat.garde = P.g.emporter(P.v); else if (P.v.route && P.v.route.t >= 0) etat.garde = { t: P.v.route.t, u: P.v.route.u };
      return etat.garde ? 'vol' : 'debut';
    }
    function relancer() {
      var x = {}, k, vide = { issue: 'quitte', etoiles: [], score: 0, temps: 0, details: [] }, M2;
      for (k in o) x[k] = o[k];
      x.allegee = true; x.reprise = M.libre ? null : etat.garde;
      if (P) x.suite = { km: P.km - nb(P.kmNotes, 0), cartes: P.cartes.slice(), vus: P.vus, veut: etat.veut };
      if (P && P.libre && etat.garde) { M2 = {}; for (k in M) M2[k] = M[k]; M2.depart = { lieu: M.depart && M.depart.lieu, t: etat.garde.t, u: etat.garde.u }; x.mission = M2; }
      finir(null);
      GG.sim.ecran.preparer({ titre: M.nom, sousTitre: M.lieu, surAnnuler: function () { if (o.surFin) o.surFin(vide); } });
      return MOD.lancer(x).then(null, function (z) { console.error(z); if (o.surFin) o.surFin(vide); });
    }
    /* la suite d’une partie : ce qui a été vu, trouvé et parcouru avant */
    function poursuis(n) { if (o.suite) { n.kmAvant = nb(o.suite.km, 0); n.cartes = o.suite.cartes.slice(); } return n; }
    /* à chaque passage, à la pause et en quittant. Reparti du tout début, on ne perd l’ancienne place qu’au premier passage */
    function gardePlace(x) { if (x && o.garder && !etat.tour && (place < 2 || P.g.passage())) { o.garder(x); place = 1; } }
    /* d’ici même, pas du dernier passage */
    function gardeLa() { if (P && P.g) gardePlace(P.g.emporter(P.v, true)); }
    function quitter() {
      gardeLa();
      var res = P ? P.resultat() : { issue: 'quitte', etoiles: [], score: 0, temps: 0, details: [] };
      if (etat.note) res.note = true;
      if (etat.bilan) res.affiche = true; else if (!P || P.fini !== 'gagne') res.issue = 'quitte';      // gagnée, et quittée avant le bilan : gagnée quand même, le menu montrera le bilan
      finir(res);
    }
    function ecoute(q, t, f, opt) { q.addEventListener(t, f, opt); retire.push(function () { q.removeEventListener(t, f, opt); }); }
    function garder(cle, val) { R[cle] = val; if (o.regler) o.regler(cle, val); }

    try { e = GG.sim.ecran.ouvrir({ titre: M.nom, reglages: R, qualite: o.qualite, echelleFixe: o.echelleFixe, surQuitter: function () { quitter(); }, surPause: surPause, surLent: function () { degrade(); },
      surPanne: function () { if (son) son.pause(true); try { GG.sim.sons.taire(); } catch (x) { /* rien */ } },
      allegee: o.allegee, motReprise: 'Reprendre la route', motGarde: 'Votre route est gardée', surReprendre: relancer, peutReprendre: gardeIci }); } catch (x) { return Promise.reject(x); }
    e._annuleJeu = true; var partie0 = null;
    if (GG.sim.test !== MOD.test) { etat.testAvant = GG.sim.test; GG.sim.test = MOD.test; }      /* l’avion a la sienne, du même nom : on la lui rend en partant */
    scene = new THREE.Scene();
    /* les vrais sons se lisent pendant que le reste se calcule ; s’ils tardent plus de quatre secondes, on part avec les sons calculés, et ils prendront leur place en arrivant */
    var sec = !(M.orage || M.meteo && (M.meteo.pluie > 0 || M.meteo.type === 'orage') || M.mouille), VRAIS = { vrais: id }, prepSon = GG.sim.sons ? preparerSons() : Promise.resolve();
    function preparerSons() {
      var lus = MOD.vraisSons(d, id, function () { return vivant; }), S1 = GG.sim.sons;
      S1.preparer(MOTEUR[id], sec, { vrais: id, attendu: true });
      return attendre(lus, 4000).then(function (l) { if (!l) lus.then(function () { if (vivant && son && S1.vrais(id)) son.moteur(MOTEUR[id], VRAIS); }); return S1.preparer(MOTEUR[id], sec, VRAIS); }).then(null, rien);
    }
    function part(p, t) { if (e.ouvert()) e.chargement(0.6 + 0.4 * p, t); }
    function vit() { return vivant && e.ouvert(); }
    /* d.lire pour le modèle : nom court → voitures/… */
    function lire(f, genre) { return d.lire(f, genre); }
    part(0.02, 'On étudie le trajet…');

    return new Promise(function (ok) { setTimeout(ok, 30); }).then(function () {
      var lieux = [], k; for (k in d.index.lieux || {}) { var L = r.lieu(k); if (L) lieux.push(L); }
      if (Array.isArray(d.index.lieux)) d.index.lieux.forEach(function (q) { var L2 = r.lieu(q.id); if (L2 && lieux.indexOf(L2) < 0) lieux.push(L2); });
      etat.lieux = lieux;
      if (M.meteo) pluieV = nb(M.meteo.pluie, 0);
      /* la partie d’abord : elle sait d’où l’on part */
      partie0 = { route: r, mission: M, voiture: id, reglages: R, graine: o.graine || (M.quotidien ? 7 : 1 + Math.floor(Math.random() * 9973)), reprise: o.reprise || null, trafic: false, lieux: lieux, carnet: o.suite ? { cartes: (o.carnet && o.carnet.cartes || []).concat(o.suite.cartes), vus: o.suite.vus } : o.carnet, parcours: !M.libre && d.parcours || undefined, version: d.index.version };
      P = poursuis(creerPartie(partie0));
      P.pluie = pluieV;
      T = creerTerrain({ corniche: d, donnees: o.donnees, route: r, ecran: e, scene: scene, depart: P.depart, parcours: P.g ? P.g.parcours : P.fil, heure: etat.heure, trafic: function () { return P && P.c; }, place: P.g && P.g.zone });
      return T.ouvrir(function (p, t) { part(0.04 + 0.6 * p, t); });
    }).then(function (x) {
      if (!x || !vit()) return null;
      part(0.66, 'On sort la voiture du garage…');
      return Promise.all([GG.sim.voitures.creer(id, { THREE: THREE, monde: T.m, renderer: e.renderer, lire: lire, qualite: e.qualite, poste: true, matieres: T.mx }), GG.sim.voitures.circulation({ THREE: THREE, monde: T.m, lire: lire, qualite: e.qualite, matieres: T.mx })]);
    }).then(function (x) {
      if (!x) return null;
      a = x[0]; c2 = x[1]; if (!vit()) return null;
      scene.add(a.groupe); scene.add(c2.groupe); teindre(a, id, o.garage && o.garage.teinte); a.collant(o.garage && o.garage.dessin); a.salir(0.10); DIRE_C.croises = c2.croises; DIRE_C.lumieres = a.lumieres; DIRE_C.autos = gar.vue.autos;
      part(0.78, 'Les voisins sortent aussi…');
      return new Promise(function (ok) { setTimeout(ok, 20); });
    }).then(function () {
      if (!P || !T || !a || !vit()) { finir(null); return null; }
      if (M.zone) { P = poursuis(creerPartie(partie0)); P.pluie = pluieV; }                   /* sur une place, les hauteurs viennent du relief : il est là, maintenant */
      if (GG.sim.trafic) {
        P.c = GG.sim.trafic.creer({ route: r, graine: 11 + Math.floor(Math.random() * 9973), densite: nb(M.trafic, 0), plafond: MOD.plafond(M), pietons: M.ferme ? 0 : 0.7, cyclistes: M.ferme || !M.trafic ? 0 : MOD.plafond(M) < 10 ? 0.25 : 0.6, heure: etat.heure, conduite: GG.sim.conduite });
        if (M.ferme && P.c.fermer) P.c.fermer(true);
        T.trafic(P.c); T.b.feuEn = P.c.feuEn; T.b.feuDe = P.c.feu;
      }
      GG.sim.sons && GG.sim.sons.taire && GG.sim.sons.taire();
      K = creerCamera(P, a, T, e, R);
      cmd = GG.sim.commandes.creer({ ecran: e, type: 'voiture', reglages: R, boutons: boutonsDe() });
      cmd.regler({ inclinaison: !!R.inclinaison && !!cmd.inclinaison, realiste: P.realiste, assistance: P.realiste ? 'realiste' : 'assiste', sensibilite: nb(R.sensibilite, 1), gaucher: !!R.gaucher });
      H = creerHud(e, P, K, R, function () { return cmd; }); H.surActe = acte; H.surReponse = function (n) { etat.choix = n; if (P.g) P.g.agir('reponse', n); }; H.surVoix = function (t) { if (son && !son.dire(t)) joue('radio', { volume: 0.35 }); };
      pedales();
      if (GG.sim.sons) { son = GG.sim.sons.creer(); if (e.enPause) son.pause(true); }      /* l’image s’est perdue pendant le chargement : la carte est là, le moteur se tait */
      if (e.qualite === 'haute' && GG.sim.voitures.retro) retro = GG.sim.voitures.retro({ THREE: THREE, renderer: e.renderer, scene: scene, qualite: e.qualite, cacher: [], portee: 260 });
      ambiance(true); regards(); if (o.suite) etat.veut = nb(o.suite.veut, -1);
      ecoute(root, 'online', function () { if (T) T.reseau(); }); ecoute(root, 'deviceorientation', capteurRevenu);
      e.surTaille(function () { if (vivant) { K.cadre(); H.place(); } });
      K.choisir(R.vue || 'conducteur');
      etat.noir = document.createElement('div'); etat.noir.className = 'vj-noir'; e.el.appendChild(etat.noir);
      DIRE_C.camera = K.cam; a.maj(P.v, 0.016, DIRE_C); K.maj(0.016, 0); suivre();
      T.b.autosAilleurs = true;
      if (P.g && P.g.zone && T.p.aire) { T.b.libre = aireDe(P.g.zone, M); T.p.aire(T.b.libre); }
      part(0.84, 'On vérifie les freins…');
      return Promise.all([T.preparer(suj.x, suj.y, suj.z, K.cam, suj), attendre(prepSon, 9000)]);
    }).then(function () {
      if (!P || !vit()) { finir(null); return null; }
      if (son) son.moteur(MOTEUR[id], VRAIS);          /* maintenant seulement : on sait si ses vrais bruits sont là */
      part(0.95, 'Le moteur tourne'); barrer();
      dessiner(0.03);
      return e.renderer.compileAsync ? attendre(e.renderer.compileAsync(scene, K.cam).then(null, rien), 6000) : null;
    }).then(function () {
      if (!P || !vit()) { finir(null); return; }
      dessiner(0.03);
      jeu = { P: P, T: T, K: K, H: H, a: a, c2: c2, e: e, cmd: cmd, son: son, etat: etat, R: R, scene: scene, pas: pas, image: image, dessiner: dessiner, finir: finir, ambiance: ambiance, evenement: evenement, degrade: degrade, dire: DIRE_C };
      part(1, 'En route'); cmd.visible(false); H.visible(false);
      e.boucle(function (dt, t) { try { image(dt, t); } catch (x) { if (son) son.pause(true); throw x; } }); presente();
      try { GG.sim.chargeVoiture.auCalme(6000); } catch (x) { /* pas de suite à charger */ }
    }).then(null, function (x) { finir(null); throw x; });

    /* ---------- les commandes */
    function boutonsDe() {
      var l = [{ id: 'freinmain', icone: 'freins', texte: 'À main', maintien: true }, { id: 'klaxon', icone: 'klaxon', texte: '' }, { id: 'camera', icone: 'camera', texte: 'Vue' }, { id: 'pause', icone: 'pause', texte: '' }];
      if (feuxVus(P)) l.push({ id: 'phares', icone: 'phares', texte: 'Phares', place: 'haut' });
      if (R.boite === 'manuelle') l.push({ id: 'monter', icone: '+', texte: '' }, { id: 'descendre', icone: '−', texte: '' });
      return l;
    }
    /* « Je ne fais que tourner » rend les pédales le temps d’une manœuvre ; les palettes viennent avec la boîte manuelle, que « Assisté » met de côté */
    function pedales() {
      var auto = !!P.regl.autoGaz, palettes = P.regl.boite === 'manuelle';
      if (etat.auto === true && !auto && R.autoGaz) H.toast('Manœuvre\u00a0: les pédales sont à vous', 'long');
      etat.auto = auto; etat.palettes = palettes; cmd.pedale('gaz', !auto); cmd.montrer('monter', palettes); cmd.montrer('descendre', palettes); H.classe('palettes', palettes); H.place();
    }

    /* ---------- le ciel */
    /* la place ou le quai où l’on manœuvre : son sol, et toutes les places de la mission peintes d’avance */
    function aireDe(Z, M2) {
      var l = [], vus = {}, d = 0;
      function peins(q, long, large) {
        var c = q.u + '|' + q.w; if (vus[c] || l.length > 7) return; vus[c] = 1;
        l.push({ x: Z.x + Z.sx * q.u - Z.sz * q.w, z: Z.z + Z.sz * q.u + Z.sx * q.w, cap: Z.cap + nb(q.cap, 0), long: long, large: large });
      }
      M2.etapes.forEach(function (t) { if (t.type === 'garer' && t.place && t.place.u !== undefined) peins(t.place, t.place.long, t.place.large); });
      M2.etapes.forEach(function (t) { if (t.type === 'garer' && t.place) (t.voisines || []).forEach(function (q) { if (q.u !== undefined) peins(q, t.place.forme === 'bataille' ? t.place.long : 4.1, t.place.large); }); });
      return { x: Z.x, y: Z.y, z: Z.z, cap: Z.cap, long: Z.long + d, large: Z.large + d, sol: Z.type === 'beton' ? 'beton' : 'enrobe', places: l, hauteur: function (x, z) { var s = P.g.sol(x, z, Z.y + 1.5, SG); return s ? s.y : Z.y; } };
    }
    function ambiance(debut) {
      var W = M.meteo || {}, k = {}, q; for (q in W) k[q] = W[q];
      k.pluie = pluieV; T.m.meteo(k); T.m.heure(etat.heure); P.nuit = T.m.nuit; P.pluie = pluieV; if (debut && pluieV > 0.1) P.mouille = max(P.mouille, 0.85);
      T.p.meteo({ pluie: pluieV, mouille: P.mouille, flaques: borne(P.mouille * 1.2 - 0.35, 0, 1) }); DIRE_C.heure = etat.heure; DIRE_C.pluie = pluieV;
      if (W.nappe) T.p.brouillard(W.nappe);
    }
    /* l’orage : un éclair de quatre-vingts millisecondes, le tonnerre selon la distance */
    function orage(dt) {
      if (!(M.orage || M.meteo && M.meteo.type === 'orage')) return 1;
      etat.tEclair -= dt; if (etat.tEclair <= 0) { etat.tEclair = 7 + 13 * Math.random(); etat.eclair = 0.24; q = Math.random(); joue('tonnerre', { delai: 0.5 + 3.4 * q, volume: 0.95 - 0.5 * q }); }
      var q; if (etat.eclair > 0) { etat.eclair -= dt; return etat.eclair > 0.16 || etat.eclair < 0.08 && etat.eclair > 0 ? (R.calme ? 1.5 : 3.2) : 1; } return 1;
    }

    /* ---------- le départ : présentation, prise en main, puis à vous */
    function presente() {
      K.intro = 1; etat.depart = 1;
      H.visible(true); H.classe('sobre', true);
      H.titre(P.libre ? 'Balade' : etat.tour ? 'Au tour de ' + etat.tour.nom : M.quotidien ? 'Défi du jour' : 'Mission ' + M.n, P.libre ? M.lieu : M.nom, GG.sim.conduite.VOITURES[id].nom ? 'En ' + GG.sim.conduite.VOITURES[id].nom : '', 3.4);
      demarreur({ volume: 0.7, delai: 0.25, interieur: 0 });          /* la caméra tourne autour : on l’entend de dehors */
      if (!P.libre && M.brief) H.voix(M.qui || 'Marcel', M.brief);
    }
    function apres() {
      K.intro = 0; K.neuf = true; etat.depart = 0; H.titre('', '');
      Promise.resolve(R.inclinaison ? o.accord || 'ok' : 'doigt').then(function (rep) {
        var non = R.inclinaison && (rep !== 'ok' || !cmd.inclinaison), msg = '';
        if (!vit()) return null;
        if (R.essaiFait && !non) return R.inclinaison ? 'incliner' : 'doigt';
        if (non && refusDit) { auDoigt(''); H.toast('Inclinaison refusée\u00a0: vous conduisez au doigt', 'long'); return 'doigt'; }
        if (non) { refusDit = true; msg = rep === 'refus' || rep === 'refuse' ? 'Inclinaison refusée. Pas grave\u00a0: glissez le pouce gauche sur l’image.' : 'Pas de capteur d’inclinaison ici\u00a0: glissez le pouce gauche sur l’image.'; }
        if (P.g && P.g.guide === false) K.choisir('conducteur');
        cmd.visible(true); H.classe('sobre', true);
        etat.essai = creerEssai(e, cmd, R, { message: msg, pourquoi: pourquoiDoigt, surMode: function () { H.place(); }, touche: function (i) { joue('anneau', { hauteur: 1 + 0.12 * i }); vibre('medium'); } });
        cmd.el.classList.add('essai'); H.silence = true; H.classe('muette', true);      /* le mot du personnage attend la fin de la leçon */
        return etat.essai.fini.then(function (m) {
          etat.essai = null; H.silence = false; H.classe('muette', false); if (cmd) cmd.el.classList.remove('essai');
          if (m === 'ferme' || !vit()) return null;
          garder('essaiFait', true); if (!non) garder('inclinaison', m === 'incliner');
          return m;
        });
      }).then(function (m) { if (m && vit()) demarre(); });
    }
    function demarre() {
      cmd.visible(true); neutre(0); H.visible(true); H.classe('sobre', false); H.place(); P.partir(); etat.parti = true;
      if (P.libre) H.toast('La route est à vous', 'long');
    }
    /* le « tout droit » : 0, repris dès que la main est calme (le doigt vient de toucher un bouton) ; 35, celui d’avant, sauf si le téléphone n’est plus tenu pareil */
    function neutre(ecart) { var n = cmd && cmd.inclinaison; if (!n) return; if (ecart) n.garder(ecart); else n.reprendre(); }
    function relance(pose) { /* recommencer, ou repartir du dernier passage */
      fantome('rien'); ferme(); etat.tFin = 0; etat.tLimite = undefined; etat.bilan = null; etat.note = false; etat.reprend = 0; K.fin = 0; K.photo = null; K.neuf = true; P.fini = null; P.tFini = 0; P.remise = null; P.voile = 0; P.propose = false; etat.geste = ''; etat.recul = 0;
      if (P.c) P.c.vider(); r.relever(); if (T.b.relever) T.b.relever();
      H.vider(); H.visible(true); H.classe('sobre', false); cmd.visible(true); neutre(0); P.evenements.length = 0; if (pose) P.reposer(pose);
      if (T.pret(P.v.x, P.v.z)) etat.voile = 0; else { etat.voile = 4; T.presser(P.v.x, P.v.z); }
      if (e.enPause) { e.pause(false); etat.reprend = 0; neutre(0); }
    }
    function recommencer() {
      var c = P.c, n; place = place && P.fini !== 'gagne' ? 2 : 0;
      P.congedier();
      n = creerPartie({ route: r, mission: M, voiture: id, reglages: R, graine: 1 + Math.floor(Math.random() * 9973), trafic: false, lieux: etat.lieux, carnet: { cartes: (o.carnet && o.carnet.cartes || []).concat(P.cartes), vus: P.vus }, parcours: P.g && (P.g.origine || P.g.parcours) || undefined, version: d.index.version });
      n.c = c; n.pluie = pluieV; n.mouille = P.mouille; n.nuit = P.nuit; n.cartes = P.cartes; n.kmAvant = P.km; n.kmNotes = P.kmNotes;
      copie(n); relance(null); P.partir();
      if (M.brief && !P.libre) H.voix(M.qui || 'Marcel', M.brief);
    }
    /* la nouvelle partie prend la place de l’ancienne partout où l’on s’en sert */
    function copie(n) { P = n; if (jeu) jeu.P = n; K.changer(n); H.changer(n); }

    /* le fantôme : on note ce passage, on rejoue le meilleur. Le compte part au signal ; repartir d’un point de passage ne fait pas un record */
    function fantome(quoi) {
      var f;
      if (!MOD.fantome.vaut(M) || etat.tour) return;
      if (quoi === 'partez') {
        fant.trace = traceur(); fant.t = fant.portes = 0; fant.va = false; f = fant.meilleur || (fant.meilleur = MOD.fantome.lit(M.id)); fant.lu = f ? lecteur(f) : null; H.fantome = fant.lu ? 0 : null;
      } else if (quoi === 'fin') {
        if (fant.trace && P.fini === 'gagne' && fant.t > 5) { f = fant.trace.fin(P.g.bilan().chrono, id); if (!fant.meilleur || f.t < fant.meilleur.t) { MOD.fantome.garde(M.id, f); fant.meilleur = f; } }
        fant.trace = null;
      } else { fant.trace = fant.lu = null; H.fantome = null; }
      gar.x = 1e9;
    }
    /* ---------- ce que la circulation dessine : d’abord les véhicules de la mission, que rien ne doit faire disparaître ; puis ceux qui roulent, le fantôme, les voitures garées. */
    function circulent(v, dt) {
      var i, o, n = 0, m = 0, A = gar.vue.autos, B = gar.vue.cyclistes, c = P.c;
      acteurs(dt); for (i = 0; i < gar.a.length; i++) { o = gar.a[i]; if (o.fondu > 0) { if (o.genre === 'velo') B[m++] = o; else A[n++] = o; } }
      if (c) { for (i = 0; i < c.autos.length; i++) A[n++] = c.autos[i]; for (i = 0; i < c.cyclistes.length; i++) B[m++] = c.cyclistes[i]; }
      if (fant.lu) A[n++] = fant.lu.auto;
      garees(v); for (i = 0; i < gar.n; i++) A[n++] = gar.l[i];
      A.length = n; B.length = m; gar.vue.pietons = c && c.pietons; return gar.vue;
    }
    /* La voiture à suivre, le convoi, la voiture-caméra, le cycliste, ceux que l’on croise la nuit : la mission les fait rouler le long de la route. Ici, ils se posent sur la vraie
       chaussée, dévers compris, leurs roues tournent, et ils paraissent comme ils s’en vont, en fondu. */
    function acteurs(dt) {
      var l = P.g ? P.g.acteurs : VIDE, i, a, o, s1, y0, y1, t, u, w;
      for (i = 0; i < l.length; i++) {
        a = l[i]; o = gar.a[i];
        if (!o || o.de !== a) o = gar.a[i] = { de: a, actif: true, id: 950 + i, genre: FORMES[a.genre] || 'compacte', teinte: a.teinte, role: a.role, warnings: a.role === 'convoi', cap: a.cap, roulis: 0, roue: 0, braquage: 0, cadence: 0, fondu: a.actif ? 1 : 0 };
        o.fondu = borne(o.fondu + (a.actif ? 2 : -2) * dt, 0, 1); if (!a.actif) continue;
        t = a.cap * RAD; u = cos(t) * 0.7; w = sin(t) * 0.7; s1 = P.milieu.sol(a.x - u, a.z - w, a.y + 0.8, SG); y0 = s1 ? s1.y : a.y; s1 = P.milieu.sol(a.x + u, a.z + w, a.y + 0.8, SG); y1 = s1 ? s1.y : a.y;
        if (abs(y0 - y1) > 0.4 || abs(y0 + y1 - 2 * a.y) > 1.2) y0 = y1 = a.y;
        if (dt > 0) o.braquage += (borne(angle(a.cap - o.cap) / max(0.05, a.v * dt) * 2.6, -34, 34) - o.braquage) * min(1, 6 * dt);
        o.x = a.x; o.y = (y0 + y1) / 2; o.z = a.z; o.cap = a.cap; o.tangage = a.tangage; o.roulis = o.genre === 'velo' ? 0 : Math.atan((y0 - y1) / 1.4) / RAD;
        o.v = a.v; o.stop = a.stop; o.roue = (o.roue + a.v * dt / 0.31) % 6.2832; o.cadence = a.v > 0.5 ? borne(a.v / 5.2, 0.5, 1.5) : 0; o.phares = T.m.nuit > 0.35 || pluieV > 0.4 || DIRE_C.tunnel > 0.35 ? max(1, a.phares) : 0;
      }
      gar.a.length = l.length;
    }
    /* les voitures garées des rues et de la mission : la liste ne se refait que si l’on a bougé de huit mètres */
    function garees(v) {
      var i, j, q, o, l = P.g ? P.g.objets : VIDE;
      if (gar.no === l.length && (v.x - gar.x) * (v.x - gar.x) + (v.z - gar.z) * (v.z - gar.z) < 64) { for (i = 0; i < gar.n; i++) { o = gar.l[i]; if (!o.mission) o.fondu = borne((94 - sqrt((o.x - v.x) * (o.x - v.x) + (o.z - v.z) * (o.z - v.z))) / 18, 0, 1); } return; }
      gar.x = v.x; gar.z = v.z; gar.no = l.length; gar.n = 0;
      for (i = 0; i < l.length; i++) if (l[i].genre === 'garee') gare(l[i], 'petite', nb(l[i].teinte, 0) * 3 + 1, true);
      q = T.b.garees ? T.b.garees(v.x, v.z, 96, gar.brut) : VIDE; q.sort(parD2);
      for (i = 0, j = min(q.length, e.qualite === 'eco' ? 7 : 11); i < j; i++) { o = abs(Math.round(q[i].x * 7.3 + q[i].z * 3.1)); gare(q[i], GENRES[o % 7], o % 24, false); }
    }
    function parD2(a, b) { return a.d2 - b.d2; }
    function gare(q, genre, teinte, mission) {
      var o = gar.l[gar.n] || (gar.l[gar.n] = { actif: true, vide: true, phares: 0, id: 900 + gar.n, roulis: 0, tangage: 0 }), c = q.cap * RAD, s1, y0, y1; gar.n++;
      o.x = q.x; o.y = q.y; o.z = q.z; o.cap = q.cap; o.genre = genre; o.teinte = teinte; o.mission = mission; o.fondu = mission ? 1 : borne((94 - sqrt(q.d2)) / 18, 0, 1);
      s1 = P.milieu.sol(q.x + sin(c) * 1.2, q.z - cos(c) * 1.2, q.y + 0.8, SG); y0 = s1 ? s1.y : q.y; s1 = P.milieu.sol(q.x - sin(c) * 1.2, q.z + cos(c) * 1.2, q.y + 0.8, SG); y1 = s1 ? s1.y : q.y;
      if (abs(y0 - y1) < 0.9 && abs((y0 + y1) / 2 - q.y) < 0.6) { o.y = (y0 + y1) / 2; o.tangage = Math.atan((y0 - y1) / 2.4) / RAD; } else o.tangage = 0;
    }
    /* sur la route, l’écart se lit au même endroit ; sur un terrain, P.q ne bouge pas : il se prend à chaque porte */
    function fantomePas(dt) {
      var c = P.g.parcours ? null : P.g.compteurs, q = c ? c.portes + c.ratees : P.q;
      if (P.fini) return;
      if (!fant.va) { if (abs(P.v.vitesse) <= 0.4) return; fant.va = true; }
      fant.t += dt; fant.trace.note(fant.t, P.v, q);
      if (!fant.lu) return;
      if (!c) H.fantome = fant.lu.ecart(fant.t, q); else if (q !== fant.portes) { fant.portes = q; H.fantome = fant.lu.quand(q) - fant.t; }
    }

    /* ---------- regarder autour ; deux touches : derrière.
       Un pouce posé là pour tenir le téléphone bouge toujours un peu : ses douze premiers points ne tournent pas la vue, et revenu à sa place il l’a remise droit devant. Posé un peu plus loin et
       immobile, il ne regarde pas non plus (K.maj). Il n’empêche pas l’autre doigt de regarder. Le viseur de l’appareil photo, lui, suit tout. Comme dans l’avion (regardLibre) */
    function regards() {
      var D = {}, vise = null, tap = 0;      /* les doigts posés sur l’image ; celui qui tourne la vue */
      function franc(d) { return K.photo ? d : d > 12 ? d - 12 : d < -12 ? d + 12 : 0; }
      function ancre(d) { d.x = d.mx = d.X; d.y = d.my = d.Y; d.gx = d.gy = 0; }
      function lache(ev) { var d = D[ev.pointerId]; delete D[ev.pointerId]; if (d && d === vise) { vise = null; K.tient = false; } }
      K.rend = function () { if (vise) ancre(vise); vise = null; K.tient = false; };
      ecoute(e.canvas, 'pointerdown', function (ev) { if (K.intro > 0 && etat.depart) { K.intro = min(K.intro, 0.02); return; } if (e.enPause) return; if (ev.isPrimary) { D = {}; K.rend(); } var q = e.point(ev), d = D[ev.pointerId] = { X: q.x, Y: q.y, t: ev.timeStamp, loin: false }; ancre(d); try { e.canvas.setPointerCapture(ev.pointerId); } catch (z) { /* souris simulée */ } });
      ecoute(e.canvas, 'pointermove', function (ev) {
        var d = D[ev.pointerId], q, x, y; if (!d) return;
        q = e.point(ev); d.X = q.x; d.Y = q.y;
        if (vise && vise !== d) { if (abs(d.X - d.x) > 12 || abs(d.Y - d.y) > 12) { d.loin = true; ancre(d); } return; }
        if (abs(d.X - d.mx) > 6 || abs(d.Y - d.my) > 6) { d.mx = d.X; d.my = d.Y; K.pose = 0; }
        x = franc(d.X - d.x); y = franc(d.Y - d.y); if (x === d.gx && y === d.gy) return;
        d.loin = d.loin || abs(d.X - d.x) > 9 || abs(d.Y - d.y) > 9; K.tourner(-(x - d.gx) * 0.0062, (y - d.gy) * 0.0045); d.gx = x; d.gy = y; K.tient = !!(x || y); vise = K.tient ? d : null;
      });
      ecoute(e.canvas, 'pointerup', function (ev) {
        var d = D[ev.pointerId];
        if (d && !d.loin && ev.timeStamp - d.t < 350) { if (ev.timeStamp - tap < 380) { K.arriere = !K.arriere; K.neuf = true; tap = 0; } else { tap = ev.timeStamp; if (K.arriere) { K.arriere = false; K.neuf = true; tap = 0; } } }
        lache(ev);
      });
      ecoute(e.canvas, 'pointercancel', lache);
    }

    /* ---------- ce qui arrive */
    function joue(n, x) { if (son) son.jouer(n, x); }
    function demarreur(x) { if (son) son.demarrer(x); }          /* le moteur prend quand le démarreur le dit ; une électrique : un contacteur, et c’est tout */
    function patine(w) { return w.contact && abs(w.vrot) > 1.5; }
    function vibre(t) { try { GG.haptic(t); } catch (x) { /* pas de vibreur */ } }
    function evenement(q) {
      var v = P.v, l;
      switch (q.t) {
        case 'choc': if (q.force < 0.6) break; joue('choc', { volume: borne(0.18 + q.force * 0.13, 0.2, 1), hauteur: 1.15 - 0.05 * min(5, q.force) }); vibre(q.force > 3 ? 'heavy' : 'medium'); K.choc(borne(q.force * 0.16, 0.1, 1)); a.salir(min(0.6, 0.12 + 0.05 * P.chocs)); break;
        case 'bordure': joue('bordure', { volume: borne(0.36 + abs(v.vitesse) * 0.045, 0.36, 1.1) }); vibre('medium'); K.choc(0.25); break;
        case 'rapport': if (id !== 'nacre') joue('rapport', { volume: K.dedans ? 0.5 : 0.2 }); break;
        case 'cale': H.toast('Calé. Elle redémarre toute seule.', 'long'); break;          /* sons() l’entend s’arrêter, puis repartir */
        case 'saut': if (q.h > 0.12 || q.duree > 0.25) { joue('bordure', { volume: 0.7 }); K.choc(0.4); } break;
        case 'surchauffe': if (H.toast('Les freins chauffent\u00a0: rétrogradez, ou relâchez un peu', 'mal', 25)) joue('bip', { volume: 0.5 }); break;
        case 'panne-seche': H.toast('Panne sèche', 'mal'); break;
        case 'secours': break;
        case 'renverse': if (T.b.renverser) T.b.renverser(q.objet, q.vx, q.vz); joue('plastique', { volume: 0.8 }); vibre('medium'); break;
        case 'propose': H.toast('Coincé\u00a0? Touchez «\u00a0Remettre sur la route\u00a0»', 'long'); break;
        case 'remis': K.neuf = true; if (T.b.relever) T.b.relever(); H.toast(q.cause === 'eau' ? 'On la sort de l’eau, et on repart' : q.cause === 'impasse' ? 'Demi-tour\u00a0: la route repart par là' : 'Vous voilà sur la route', q.cause === 'impasse' ? 'long' : ''); neutre(35); break;
        case 'impasse': H.toast('Rue fermée au bout', 'long'); break;
        case 'carte': etat.photoLibre = q; break;
        /* la circulation */
        case 'depasse': if (q.propre) { H.toast('Dépassement propre', 'or'); vibre('light'); } break;
        case 'gene': break;
        case 'frole': H.toast('C’était juste', '', 8); vibre('light'); break;
        case 'accrochage': H.toast('Un constat à l’amiable, et on repart', 'long', 10); break;
        case 'merci': H.toast('On vous remercie d’un signe', 'or'); break;
        case 'rouge': if (H.toast('Le feu était rouge', 'mal', 10)) joue('bip', { hauteur: 0.7, volume: 0.6 }); break;
        case 'trottoir': H.toast('Laissez le trottoir aux piétons', 'long', 30); break;
        case 'ebloui': H.toast('Passez en codes quand on vous croise', 'mal', 25); break;
        /* la mission */
        case 'etape': joue('etape', { volume: 0.6 }); vibre('success'); break;
        case 'passage': gardePlace(P.g.passage()); break;
        case 'radio': H.voix(q.qui, q.txt); break;
        case 'compte': H.compte(String(q.n)); joue('bip', { volume: 0.8 }); break;
        case 'partez': fantome('partez'); H.compte('Partez\u00a0!'); joue('bip', { volume: 1, hauteur: 1.6 }); vibre('success'); setTimeout(function () { if (vivant) H.compte(''); }, 900); break;
        case 'porte': if (q.ok) { joue('anneau', { hauteur: 1 + 0.05 * min(9, q.i || 0) }); vibre('light'); } else { joue('declic'); H.toast('Porte manquée'); } break;
        case 'cone': joue('plastique', { volume: 0.8 }); vibre('medium'); H.toast('Un cône de moins'); break;
        case 'livre': joue('portiere', { volume: 0.7 }); joue('etape', { volume: 0.7, delai: 0.3 }); H.toast(q.reste > 0 ? 'Livré\u00a0: encore ' + q.reste : 'Livré', 'or'); vibre('success'); break;
        case 'embarque': joue('portiere', { volume: 0.8 }); H.toast(q.colis ? 'C’est chargé' : 'Installé, ceinture bouclée', 'or'); break;
        case 'photo': l = q.note; declenche(q.nom || 'La vue'); H.toast(virgule(l, 1) + ' sur 5' + (l >= 4.5 ? '\u00a0: magnifique' : l >= 3.5 ? '\u00a0: belle photo' : ''), l >= 3.5 ? 'or' : 'long'); break;
        case 'viseur': break;
        case 'propre': H.toast('Propre', 'or'); break;
        case 'serre': H.toast('Un mètre pour les cyclistes', 'mal', 10); break;
        case 'plot': joue('declic'); vibre('light'); H.toast('Plot posé à ' + virgule(q.ecart, 1) + ESP + 'm', 'or'); break;
        case 'reponse': H.repondu(etat.choix, q.bonne); if (q.ok) { joue('anneau'); vibre('success'); H.toast('Exact', 'or'); } else { joue('declic'); H.toast('Pas tout à fait', 'long'); } break;
        case 'points': if (q.n) H.toast('+' + milliers(q.n), 'or'); break;
        case 'enchaine': H.toast('Enchaîné ×' + virgule(q.x || 1.5, 1), 'or'); joue('anneau', { hauteur: 1.2 }); break;
        case 'huit': H.toast('Un huit complet', 'or'); joue('reussite', { volume: 0.5 }); break;
        case 'casse': H.toast(q.n > 1 ? milliers(q.n) + ' points perdus' : 'Série perdue', 'mal'); joue('declic'); break;
        case 'bravo': H.toast('Bravo', 'or'); break;
        case 'gare': H.toast(q.n > 1 ? 'Garé en ' + q.n + ' manœuvres' : 'Garé d’un seul geste', 'or'); joue('etape', { volume: 0.7 }); vibre('success'); break;
        case 'vu': H.toast('Vous l’avez vu', 'or'); break;
        case 'controle': H.toast(q.ecart === undefined ? 'Passage\u00a0: ' + montre(q.temps) + (H.fantome === null || H.fantome === undefined ? '' : ', ' + retard(H.fantome, 'à égalité')) : 'Contrôle\u00a0: ' + retard(q.ecart, 'à l’heure'), abs(q.ecart) < 1 || q.ecart === undefined && H.fantome >= 0 ? 'or' : ''); joue('bip'); break;
        case 'limite': if (P.t - (etat.tLimite || -99) > 9 && v.vitesse > P.limite + 1.4) { etat.tLimite = P.t; H.toast('Un peu moins vite', 'mal', 25); } break;
        case 'penalite': H.toast('+' + Math.round(q.s) + ESP + 's', 'mal'); break;
        case 'replanifie': H.toast('Nouvel itinéraire'); break;
        case 'fin': fantome('fin'); fin(q); break;
      }
    }
    function fin(q) {
      etat.tFin = 0.001; H.vider(); joue(q.issue === 'gagne' ? 'reussite' : 'echec', { volume: 0.75 }); vibre('success');
      if (q.issue === 'gagne' && o.garder && !P.libre) o.garder(null);
    }
    function declenche(nom) { joue('declencheur'); vibre('medium'); etat.eclair2 = 1; etat.photoPrise = nom; }
    /* la mer, le relief, les arbres et les maisons se rangent pour l’œil qui regarde : à refaire si la caméra saute en cours d’image */
    function vuPar(C) { var ren = e.renderer, x = ren.toneMappingExposure; T.m.maj(0, C, suj); T.p.maj(0, C, suj, 0); T.b.maj(0, C, suj); ren.toneMappingExposure = x; }
    /* la carte postale : au bord du belvédère, face à la vue, où que la voiture se soit rangée. Une image de plus, sous l’éclair du déclencheur, puis la caméra revient où elle était */
    function carteVue(ren) {
      var C = K.cam, b = etat.photoLibre, c = b.cap * RAD, l = K.auBord(b, b.cap), fov = C.fov;
      if (!etat.vueP) { etat.vueP = new THREE.Vector3(); etat.vueQ = new THREE.Quaternion(); } etat.vueP.copy(C.position); etat.vueQ.copy(C.quaternion); C.position.set(l.x, l.y, l.z); C.up.set(0, 1, 0);
      C.lookAt(C.position.x + sin(c) * 10, C.position.y - 0.7, C.position.z - cos(c) * 10); C.fov = 46; C.updateProjectionMatrix(); C.updateMatrixWorld(true);
      vuPar(C); ren.render(scene, C); H.postale(e.canvas, b.nom);
      C.position.copy(etat.vueP); C.quaternion.copy(etat.vueQ); C.fov = fov; C.updateProjectionMatrix(); C.updateMatrixWorld(true); vuPar(C);
    }

    /* ---------- les gestes : la première fois, un mot près de la bonne pédale */
    function gestes(dt) {
      var g = '', t = '', v = P.v, c = P.g && P.g.cible, doux = (M.n && M.n <= 4 || P.libre) && etat.tApprend < 60;
      etat.tApprend += dt;
      if (P.fini || !P.pret || P.remise) { H.geste('', ''); return; }
      if (doux && !P.regl.autoGaz && P.temps > 1.2 && v.distance < 6 && abs(v.vitesse) < 1.2) { g = 'gaz'; t = 'Appuyez pour avancer'; } else if (M.n && M.n <= 4 && c && (c.genre === 'arret' || c.genre === 'client') && c.distance < 12 + v.vitesse * v.vitesse / 5 && v.vitesse > 2.5) { g = 'frein'; t = 'Freinez'; }
      /* reculer se fait en deux temps : la bulle dit le geste d’après (l’étape « garer » le demande dès que la place est passée) */
      if (c && c.derriere && P.g.guide === false && c.distance < (c.genre === 'place' ? 11 : 6) && v.rapport >= 0 && P.regl.boite !== 'manuelle') {
        g = 'frein'; t = v.vitesse > 1.2 ? 'Arrêtez-vous' : etat.frein > 0.1 ? 'Lâchez le frein…' : 'Appuyez de nouveau\u00a0: elle recule';
      }
      H.geste(g, t);
    }
    function actes() {
      var g = P.g, l = [], e2 = g && M.etapes[min(g.etape, M.etapes.length - 1)];
      if (P.fini || !P.pret) { H.actes(l); H.viseur(null); return; }
      if (g) {
        if (g.viseur && abs(P.v.vitesse) < 0.5) { l.push(['photo', 'Prendre la photo', 'grand']); } else if (e2 && e2.type === 'plots' && abs(P.v.vitesse) < 0.8 && g.cible && g.cible.distance < 9) l.push(['plot', 'Poser le plot', 'grand']);
        if (e2 && e2.type === 'attendre' && !e2.compte && g.reste === null) l.push(['partir', 'Partir', '']);
        K.photographier(g.viseur && abs(P.v.vitesse) < 0.5 ? g.viseur : null, typeof e2.a === 'string' && r.lieu(e2.a) || g.cible);
        if (K.photo) { var x = angle(K.photo.cap - g.viseur.cap), y = K.photo.tangage - g.viseur.tangage; H.viseur(g.viseur, sqrt(x * x + y * y) < g.viseur.tol * 0.8); } else H.viseur(null);
        H.question(g.question);
      }
      if (P.propose && !P.remise) l.push(['remettre', 'Remettre sur la route', '']);
      H.actes(l);
    }
    /* route fermée : une barrière derrière le départ, une autre au-delà de l’arrivée. On n’entre pas sur une route où l’on fait la course */
    function barrer() {
      var Q = P.g && P.g.parcours, l = [], s; if (!M.ferme || !Q || !T.p.fermeture || M.zone) return;
      if (P.depart.q > 9) { s = Q.lire(P.depart.q - 9, r.nouveau()); l.push({ t: s.t, u: s.u }); }
      s = Q.lire(Q.long - 1.5, r.nouveau()); l.push({ t: s.t, u: s.u }); T.p.fermeture(l);
    }
    /* route ouverte : une barrière au bout des rues fermées des environs, pour ne jamais buter sur rien */
    function barrieres(dt) {
      var l, i, d, v = P.v, c = '';
      if (M.ferme || !T.p.fermeture || (barres.t -= dt) > 0) return;
      barres.t = 1.3; barres.l.length = 0;
      for (l = r.fermees(), i = 0; i < l.length; i++) { d = (l[i].x - v.x) * (l[i].x - v.x) + (l[i].z - v.z) * (l[i].z - v.z); if (d < 250000) { l[i].d2 = d; barres.l.push(l[i]); } }
      barres.l.sort(parD2); if (barres.l.length > 24) barres.l.length = 24;
      for (i = 0; i < barres.l.length; i++) barres.l[i].d2 = barres.l[i].t * 2 + (barres.l[i].u > 2 ? 1 : 0);
      barres.l.sort(parD2); for (i = 0; i < barres.l.length; i++) c += barres.l[i].d2 + ' ';
      if (c !== barres.cle) { barres.cle = c; T.p.fermeture(barres.l); }
    }
    function acte(n) {
      try { GG.sfx.play('tap'); } catch (x) { /* rien */ }
      if (n === 'remettre') P.replacer('joueur', true); else if (P.g && n === 'photo' && K.photo) P.g.agir('photo', { cap: K.photo.cap, tangage: K.photo.tangage, fov: K.photo.fov / 1.25 }); else if (P.g) P.g.agir(n);
    }

    /* ---------- une image */
    function suivre() { suj.x = P.v.x; suj.y = P.v.y; suj.z = P.v.z; var m = K.cam.matrixWorld.elements; CAM.x = K.cam.position.x; CAM.y = K.cam.position.y; CAM.z = K.cam.position.z; CAM.dx = -m[8]; CAM.dz = -m[10]; }
    function pas(dt, k) {
      var i, l = P.evenements;
      P.ct.camera = CAM; P.phares = etat.feux; P.nuit = T.m.nuit;
      P.pas(dt, k); if (fant.trace) fantomePas(dt); barrieres(dt);
      if (etat.auto !== !!P.regl.autoGaz || etat.palettes !== (P.regl.boite === 'manuelle')) pedales();
      for (i = 0; i < l.length; i++) evenement(l[i]);
      l.length = 0;
    }
    /* clignotants et phares : la voiture s’en charge, comme un bon conducteur */
    function feux(dt) {
      var v = P.v, an = P.annonce(), g = '', auto;
      if (an && an.distance < 16 + v.vitesse * 3.2 && P.pret && !P.fini) { if (an.coin) g = an.cote < 0 ? 'g' : 'd'; else if (an.genre === 'giratoire' && (an.sortie === 1 || an.reste < 26)) g = 'd'; }      /* dans l’anneau, seulement pour en sortir */
      if (g) { etat.clign = g; etat.tClign = 1.1; } else if (etat.tClign > 0) { etat.tClign -= dt; if (etat.tClign <= 0) etat.clign = ''; }
      cligne.maj(dt, etat.clign); FEUX.g = cligne.g; FEUX.d = cligne.d;
      auto = T.m.nuit > 0.03 || T.m.soleil.y < 0.15 || DIRE_C.tunnel > 0.35 || pluieV > 0.2 || M.meteo && M.meteo.visibilite < 1500 ? 1 : 0;
      if (P.g && nb(P.g.phares, 0) && etat.veut < 0) auto = P.g.phares;
      etat.feux = etat.veut >= 0 ? etat.veut : auto; FEUX.phares = etat.feux; a.feux(FEUX); cmd.etat('phares', etat.feux === 2 ? 'Phares' : 'Codes'); cmd.etat('phares', etat.feux === 2);
    }
    /* la route devant, pour l’écran de l’habitacle : quarante points tous les treize mètres ; loin des routes, les portes à passer, ou tout droit vers la place */
    function point(s) { var C = DIRE_C.carte; C.points[C.n * 2] = s.x; C.points[C.n * 2 + 1] = s.z; C.n++; }
    function plan() {
      var Q = P.g ? P.g.guide === false ? null : P.g.parcours : P.fil, i, q, C = DIRE_C.carte, n = P.indique(R.fleches);
      C.n = 0; C.distance = max(0, n.distance); C.sens = n.cote; C.metres = Q ? 420 : 130;
      if (!Q) {
        C.texte = !P.g ? '' : P.g.portes ? 'Slalom' : 'Manœuvre'; if (!P.g || !P.g.portes && !P.g.cible) return;
        point(P.v); if (!P.g.portes) point(P.g.cible); else for (i = 0; i < P.g.portes.length && i < 79; i++) point(P.g.portes[i]);
        return;
      }
      for (i = 0; i < 40; i++) { q = P.q - 60 + i * 13; if (q >= 0 && q <= Q.long) { Q.lire(q, S); point(S); } }
      C.texte = n.rue ? court(n.rue, 14) : P.libre && n.genre === 'arrivee' ? P.fil.mur ? 'Rue fermée' : 'Tout droit' : n.mot;
      C.limite = Math.round(P.limite * 3.6 / 10) * 10;
    }
    /*
     * Ce qui borde la route de chaque côté, pour les glaces et la laque : distance, hauteur, et nature (2 des maisons, 1 un mur ou une place de ville, 0 la terre, −1 le vide).
     * Une maison en retrait, ramenée au bord de la route, rapetisse d’autant : son toit reste sous le même angle. Loin de toute route (un quai, un parc de stationnement), un sol nu et large.
     */
    function longe(v, y) {
      var a = v.cap * RAD, x = cos(a), z = sin(a), n = r.contacts(v.x, v.z, y + 2.2, 20, MURS), i, o, m, dx, dz, k, t, f;
      for (i = 0; i < n; i++) {
        o = MURS[i]; if (o.type !== 'batiment') continue; dx = o.bx - o.ax; dz = o.bz - o.az; k = x * dz - z * dx; if (abs(k) < 1e-6) continue;
        t = ((o.ax - v.x) * dz - (o.az - v.z) * dx) / k; f = ((o.ax - v.x) * z - (o.az - v.z) * x) / k; m = MAISONS[t > 0 ? 1 : 0]; if (f >= 0 && f <= 1 && abs(t) < m.d) { m.d = abs(t); m.h = o.haut - y; }
      }
    }
    function bords() {
      var v = P.v, q = v.route, W = DIRE_C.route, c, e, g, b, h, l, n, m;
      horsRoute = q.t < 0 && q.noeud < 0 ? horsRoute + 1 : 0; W.nu = horsRoute > 4 ? 1 : 0; if (W.nu) { W.hg = W.hd = 0; W.dg = W.dd = 60; W.ng = W.nd = 1; } if (q.t < 0) return;
      r.lire(q.t, q.u, S); e = cos((v.cap - S.cap) * RAD) < 0; MAISONS[0].d = MAISONS[1].d = 20; if (!(S.dr & 1) && (S.dr & 4 || S.bg === 9 || S.bd === 9)) longe(v, S.y);
      for (c = 0; c < 2; c++) {
        g = (c === 1) === e; m = MAISONS[c]; b = g ? S.bg : S.bd; h = nb(g ? S.hg : S.hd, 0); l = g ? nb(S.lg, 3) + nb(q.d, 0) : nb(S.ld, 3) - nb(q.d, 0);      // parcouru à l’envers, la gauche du tronçon est notre droite
        n = m.d < 20 ? 2 : b === 7 || b === 11 ? 1 : h < -1 ? -1 : S.dr & 4 ? 1 : 0; if (n > 0) l += nb(g ? S.ag : S.ad, 0);      // au-delà du trottoir
        if (n === 2) h = 1.2 + (m.h - 1.2) * min(1, l / m.d); else if (b === 7 || b === 11) h = borne(h, 3, 12); else if (n < 0) h = b === 3 || b === 4 ? 0.7 : 0.3;
        if (c) { W.hd = h; W.dd = l; W.nd = n; } else { W.hg = h; W.dg = l; W.ng = n; }
      }
      DIRE_C.bati = (W.ng > 1 ? 0.5 : 0) + (W.nd > 1 ? 0.5 : 0);
    }
    function dessiner(dt) {
      var v = P.v, ren = e.renderer, m = T.m, f, i, w, vus;
      if (K.intro > 0) K.intro = max(0.001, K.intro);
      DIRE_C.poste = K.dedans || K.nom === 'capot' && !K.arriere && !K.recul; DIRE_C.nuit = m.nuit; DIRE_C.tunnel = T.p.tunnel(v.x, v.y + 1, v.z);
      if (fant.lu && dt > 0) fant.lu.maj(fant.t, v, dt);
      vus = circulent(v, dt); a.maj(v, dt, DIRE_C);      /* ceux qui roulent d’abord : les glaces les montrent où ils sont dans cette image-ci */
      K.maj(dt, etat.roulis); suivre();
      m.maj(dt, K.cam, suj); T.p.maj(dt, K.cam, suj, abs(v.vitesse)); T.b.maj(dt, K.cam, suj); if (P.g) T.b.mission(P.g.objets);
      DIRE_C.retro = !!retro && K.dedans; c2.maj(vus, K.cam, dt, DIRE_C); T.p.phares(etat.feux ? a.lumieres : VIDE);
      if (dt > 0) for (i = 0; i < 4; i++) { w = v.roues[i]; if (w.contact && w.glisse > 0.25 && v.vitesse > 3) T.p.trace(w.x, w.y, w.z, v.v.x * dt, v.v.z * dt, 0.18, min(1, w.glisse)); }
      if (e.canvas._miroir !== (K.recul && (K.nom === 'conducteur' || K.nom === 'capot') && !K.photo && !K.fin)) { e.canvas._miroir = !e.canvas._miroir; e.canvas.style.transform = e.canvas._miroir ? 'scaleX(-1)' : ''; H.recul(e.canvas._miroir); }
      f = T.p.exposition(dt) * orage(dt) * (1 + 0.5 * m.nuit * pluieV); ren.toneMappingExposure *= f;      /* nuit d’averse : jamais trop sombre (§ 3.4) */
      if (retro && K.dedans) { retro.rendre(K.cam, v, a.groupe); if (etat.miroir !== retro.texture) { etat.miroir = retro.texture; a.miroir(retro.texture); } }
      ren.render(scene, K.cam);
      f = P.voile > 0 ? P.voile : 0; if (etat.voileVu !== f) { etat.voileVu = f; etat.noir.style.opacity = f.toFixed(2); }
      if (etat.photoPrise) { H.postale(e.canvas, etat.photoPrise); etat.photoPrise = null; }
      if (etat.photoLibre) { carteVue(ren); ren.render(scene, K.cam); joue('declencheur'); vibre('success'); H.toast('Carte postale trouvée', 'or'); etat.photoLibre = null; }
    }
    function image(dt) {
      if (!vivant) return;
      var k, i, n, dir;
      if (dt > 0) {
        k = cmd.lire(dt); etat.roulis = R.inclinaison && cmd.capteur && cmd.capteur.brut ? nb(cmd.capteur.brut.roulis, 0) : 0;
        if (etat.depart) { K.intro -= dt / 3.6; if (K.intro <= 0.01) apres(); }
        if (etat.perdu && abs(k.direction) > 0.08) etat.doigt = true;
        for (i = 0; i < k.actions.length; i++) action(k.actions[i], k);
        k.monter = etat.monter; k.descendre = etat.descendre; etat.monter = etat.descendre = false;
        if (etat.essai) etat.essai.maj(dt, k.direction);
        if (etat.forcer) k = etat.forcer(dt, P, k) || k;
        etat.frein = nb(k.freins, 0);
        if (etat.voile > 0) devoile(dt); else if (etat.reprend > 0) decompte(dt); else if (P.pret || etat.essai) pas(dt, k); else { dir = k.direction; k.direction = 0; pas(dt, k); k.direction = dir; }
        /* marche arrière : la caméra de recul s’allume */
        n = P.v.rapport < 0 && P.pret && !P.fini; etat.recul = n ? etat.recul + dt : 0; if (K.recul !== (etat.recul > 0.25)) { K.recul = etat.recul > 0.25; K.neuf = true; }
        if (etat.recul > 0) { etat.bip -= dt; if (etat.bip <= 0) { etat.bip = 0.8; if (id === 'nacre' || id === 'bastidon') joue('bip', { volume: 0.22, hauteur: 0.8 }); } }
        feux(dt); gestes(dt); etat.tActe -= dt; if (etat.tActe <= 0) { etat.tActe = 0.1; actes(); }
        etat.lent -= dt; if (etat.lent < 0) { etat.lent = 0.12; plan(); bords(); veilleCapteur(0.12); ciel(0.12); }
        if (!etat.essai && !etat.depart) T.maj(dt, P.v.x, P.v.z, sin(P.v.cap * RAD), -cos(P.v.cap * RAD));
        H.maj(dt);
        if (etat.tFin) { etat.tFin += dt; if (etat.tFin > 1.1 && !K.fin && !etat.bilan) { K.fin = 0.01; K.photo = null; } if (etat.tFin > 1.9 && !etat.bilan) finMission(); }
      }
      dessiner(dt);
      if (dt > 0) { sons(dt); peine(dt); }
    }
    /* reparti de loin : on attend sous le voile que les maisons du départ soient là, quatre secondes au plus */
    function devoile(dt) {
      if (etat.voile > 0.35 && T.pret(P.v.x, P.v.z)) etat.voile = 0.35;
      etat.voile = max(0, etat.voile - dt); P.voile = min(1, etat.voile / 0.35);
    }
    /* après une pause en roulant : trois battements, le petit volant à l’écran, le temps de se replacer */
    function decompte(dt) {
      var n;
      etat.reprend -= dt; n = etat.reprend > 0 ? Math.ceil(etat.reprend * 2) : 0;
      if (n !== etat.nReprend) { etat.nReprend = n; H.compte(n ? String(n) : ''); if (n) joue('bip', { volume: 0.4 }); }
    }
    function action(n) {
      if (n === 'centrer') { H.toast('Tout droit repris ici', 'geste'); joue('declic', { volume: 0.5 }); } else if (n === 'camera' && !K.fin && !K.photo) { n = K.suivante(); H.toast(NOMS_VUES[n], 'etat'); joue('declic', { volume: 0.5 }); garder('vue', n); } else if (n === 'klaxon') { joue('klaxon', { volume: 0.7, hauteur: { pitchoun: 1.12, farandole: 1, girelle: 1.06, nacre: 0.94, bastidon: 0.86 }[id] || 1 }); if (P.c && P.c.klaxon) P.c.klaxon(P.v.x, P.v.z); if (P.g) P.g.agir('klaxon'); } else if (n === 'phares') { etat.veut = etat.feux === 2 ? 1 : 2; joue('declic'); if (P.g) P.g.agir('phares', etat.veut); } else if (n === 'monter') etat.monter = true; else if (n === 'descendre') etat.descendre = true;
    }
    /* la chaussée sèche ou se mouille, le soleil se lève pour la dernière mission */
    function ciel(dt) {
      etat.tHeure -= dt; if (etat.tHeure > 0) return; etat.tHeure = 2;
      if (abs(nb(etat.mouilleVu, -1) - P.mouille) > 0.02) { etat.mouilleVu = P.mouille; T.p.meteo({ mouille: P.mouille, flaques: borne(P.mouille * 1.2 - 0.35, 0, 1) }); }
      if (M.soleil && P.g && P.g.parcours) { var h = M.heure + 1.3 * borne(P.q / P.g.parcours.long, 0, 1); if (abs(h - etat.heure) > 0.03) { etat.heure = h; T.m.heure(h); DIRE_C.heure = h; } }
    }

    /* ---------- les sons */
    function sons(dt) {
      var v = P.v, i, w, n = SOL4, gl = 0, l, m = 1e9, b = null, dx, dz, D = K.cam.position, t;
      if (!son) return;
      n[0] = n[1] = n[2] = n[3] = 0;
      for (i = 0; i < 4; i++) { w = v.roues[i]; if (!w.contact) continue; t = w.type; n[t === 'paves' ? 1 : t === 'gravier' || t === 'sable' ? 2 : t === 'trottoir' || t === 'terre' || t === 'herbe' || t === 'roche' ? 3 : 0] += 0.25; gl = max(gl, t === 'chaussee' || t === 'marquage' || t === 'beton' || t === 'paves' ? w.glisse : 0); }
      AUTO.route = n[0]; AUTO.paves = n[1]; AUTO.gravier = n[2]; AUTO.bosse = n[3]; AUTO.eau = P.mouille * (n[0] + n[1]); AUTO.toit = pluieV * (1 - DIRE_C.tunnel); AUTO.tunnel = DIRE_C.tunnel;
      etat.crisse += (borne((gl - 0.55) * 1.6, 0, 1) * (1 - 0.7 * P.mouille) - etat.crisse) * (1 - exp(-dt / 0.07));
      for (l = gar.vue.autos, i = 0; i < l.length; i++) if (l[i].actif && !l[i].vide && l[i].role !== 'fantome') { dx = l[i].x - D.x; dz = l[i].z - D.z; t = dx * dx + dz * dz; if (t < m) { m = t; b = l[i]; } }
      b = voisin.maj(m < 4900 ? b : null, dt);
      if (b) { dx = b.x - D.x; dz = b.z - D.z; AUTRE.part = voisin.part; AUTRE.distance = sqrt(dx * dx + dz * dz); AUTRE.vitesse = abs(b.v); AUTRE.tours = 850 + 95 * AUTRE.vitesse; AUTRE.charge = AUTRE.vitesse > 1 ? 0.55 : 0.2; AUTRE.pan = borne((dx * -CAM.dz + dz * CAM.dx) / (AUTRE.distance + 3), -0.9, 0.9); AUTO.autre = AUTRE; } else AUTO.autre = null;
      ES.tours = v.regime; ES.charge = borne(nb(v.gaz, 0), 0, 1); ES.vitesse = abs(v.vitesse); ES.vitesseSol = abs(v.vitesse); ES.interieur = K.dedans ? 1 : 0; ES.distance = K.dedans || K.nom === 'capot' ? 0 : 2; ES.sol = v.enLair ? 0 : 1; ES.glisse = etat.crisse; ES.freins = v.freins; ES.pluie = pluieV; ES.rapport = v.rapport; ES.surface = 'piste';
      if (AUTO.autre) AUTRE.doppler = MOD.doppler(b, v.v.x, v.v.z, dx, dz, AUTRE.distance);
      /* le contact : coupé quand elle cale, en panne sèche, ou garée devant le bilan ; elle repart d’un court coup de démarreur */
      t = v.moteur === false || etat.bilan && etat.tFin > 2.3 && ES.vitesse < 0.3; ES.marche = t ? 0 : 1;
      if (coupe && !t) demarreur({ volume: 0.6, court: 0.45, interieur: ES.interieur }); coupe = t;
      if (v.v.x * v.v.x + v.v.z * v.v.z < 0.16 && !v.roues.some(patine)) ES.glisse = etat.crisse = 0;          /* arrêtée au frein à main, une roue se dit encore en glissade : sans mouvement, rien ne crisse */
      son.maj(ES);
      if (pluieV > 0.05 && K.dedans && DIRE_C.tunnel < 0.5) { etat.balai -= dt; if (etat.balai <= 0) { etat.balai = pluieV > 0.6 ? 0.78 : 1.5; joue('balai', { volume: 0.2, hauteur: pluieV > 0.6 ? 1.2 : 1 }); } }
    }

    /* ---------- l’image ralentit : on allège, jamais la physique ni les commandes */
    function degrade() {
      if (!T || !T.p || etat.degrade > 3) return; etat.degrade++; etat.tPeine = etat.nPeine = 0;
      if (retro) { a.miroir(null); etat.miroir = null; retro.detruire(); retro = null; }
      if (etat.degrade & 1) { if (T.p.alleger) T.p.alleger(); } else if (T.b.alleger) T.b.alleger();
    }
    /* l’écran ne prévient qu’une fois : ensuite on compte soi-même, par tranches de dix-huit secondes. On ne remonte jamais pendant la partie */
    function peine(dt) {
      if (!etat.degrade || etat.degrade > 3) return;
      etat.tPeine += dt; etat.nPeine++;
      if (etat.tPeine > 18) { if (etat.tPeine / etat.nPeine > 0.036) degrade(); etat.tPeine = etat.nPeine = 0; }
    }

    /* ---------- le doigt, l’inclinaison, le capteur perdu */
    function auDoigt(t) { R.inclinaison = false; cmd.regler({ inclinaison: false }); H.place(); if (t) H.toast(t, 'long'); }
    function veilleCapteur(dt) { if (etat.essai || !R.inclinaison || !cmd.inclinaison || !P.pret) { etat.muet = 0; return; } etat.muet = cmd.inclinaison.muet() ? etat.muet + dt : 0; if (etat.muet > 1.4) { etat.muet = 0; etat.perdu = true; etat.doigt = false; etat.capDe = etat.capVu = -9; vibre('medium'); auDoigt('Capteur muet\u00a0: vous conduisez au doigt'); }
      /* téléphone debout, ou joueur couché sur le côté : pas de « tout droit » à prendre, pencher ne fait rien. On dit pourquoi, et on le redit de loin en loin */
      var sans = R.inclinaison && !P.fini && cmd.inclinaison.attend() > 2;
      if (sans && !(etat.tDroit > 0)) { etat.tDroit = 9; H.toast('Redressez l’image pour conduire', 'long'); }
      etat.tDroit = sans ? etat.tDroit - dt : 0;
    }
    /* il reparle depuis une seconde : on y revient, tout droit repris au calme. Si le joueur a pris le volant au doigt, on ne le lui retire pas des mains */
    function capteurRevenu(ev) {
      var t = performance.now() / 1000;
      if (!etat.perdu || !vivant || e.enPause || !P || P.fini || typeof ev.beta !== 'number') return;
      if (t - etat.capVu > 1.2) etat.capDe = t; etat.capVu = t;
      if (t - etat.capDe < 1) return;
      etat.perdu = false;
      if (etat.doigt) { H.toast('L’inclinaison est revenue\u00a0: pause, puis «\u00a0En inclinant\u00a0»', 'long'); return; }
      R.inclinaison = true; cmd.regler({ inclinaison: true }); neutre(0); H.place(); vibre('light'); H.toast('L’inclinaison est revenue', 'long');
    }
    function pourquoiDoigt() {
      var x = GG.sim.inclinaison ? GG.sim.inclinaison.raison : 'absent';
      if (x === 'absent') return 'Cet appareil n’a pas de capteur d’inclinaison.';
      if (x === 'refus') return 'Inclinaison refusée. Fermez complètement GGgames, rouvrez-le, touchez «\u00a0Démarrer\u00a0» puis «\u00a0Autoriser\u00a0».';
      return 'Le capteur ne répond pas. Touchez «\u00a0En inclinant\u00a0» pour réessayer.';
    }

    /* ---------- fins et pause */
    function finMission() {
      var res = P.resultat(), i, n = 0;
      H.visible(false); cmd.visible(false);
      if (P.libre) { quitter(); return; }
      etat.bilan = o.noter && o.noter(res) || {}; etat.note = !!o.noter; if (etat.note) P.kmNotes = P.km; if (etat.tour) etat.bilan = {};
      etat.panneau = panneau(e, 'av-large vj-large', htmlFin(P, res, etat.bilan, etat.tour), agir); if (e.repos) e.repos(); encore(etat.panneau.el); compte(etat.panneau.el);
      for (i = 0; i < 3; i++) if (res.etoiles[i]) joue('bip', { delai: 0.55 + 0.35 * n, hauteur: 1 + 0.16 * n++, volume: 0.7 });
    }
    function compte(el) {
      var b = el.querySelector('[data-v]'), n = b ? +b.getAttribute('data-v') : 0, t0 = 0;
      if (!b) return; b.textContent = milliers(n);
      function un(t) { if (!t0) t0 = t; var q = min(1, (t - t0) / 1100); b.textContent = milliers(n * (1 - Math.pow(1 - q, 3))); if (q < 1 && b.isConnected) requestAnimationFrame(un); }
      if (n) requestAnimationFrame(un);
    }
    function surPause(oui, cause) {
      if (!vivant || !P || !cmd || !jeu) return;
      if (son) son.pause(oui);
      if (!oui) { neutre(35); etat.reprend = P.pret && !P.fini && !etat.essai && abs(P.v.vitesse) > 3 ? 1.5 : 0; etat.nReprend = 0; }
      if (oui) {
        try { GG.sim.sons.taire(); } catch (x) { /* rien */ }
        if (etat.panneau) { if (etat.bilan && cause === 'retour') setTimeout(quitter, 0); return; }
        gardeLa();
        etat.pause = panneau(e, 'av-large vj-large', htmlPause(P, K, R, etat.tour), agir);
        if (!R.inclinaison && (etat.perdu || refusDit)) note(pourquoiDoigt(), 'main');
      } else if (etat.pause) { etat.pause.fermer(); etat.pause = null; }
    }
    function choisi(b, val) { var l = b.parentNode.children, i, on; for (i = 0; i < l.length; i++) { on = l[i].getAttribute('data-a').split(':')[1] === val; l[i].classList.toggle('on', on); l[i].setAttribute('aria-pressed', String(on)); } }
    /* ce qu’un réglage change s’écrit sous sa ligne, là où l’on vient de toucher */
    function note(t, q) {
      var n = etat.pause && etat.pause.el.querySelector('.av-note'), l = n && etat.pause.el.querySelector('[data-a^="' + q + ':"]').closest('.av-regle'); if (!l) return;
      l.parentNode.insertBefore(n, l.nextSibling); n.textContent = t; if (t) n.scrollIntoView({ block: 'nearest' });
    }
    function agir(q, b) {
      var i = q.indexOf(':'), val = i > 0 ? q.slice(i + 1) : ''; if (i > 0) q = q.slice(0, i);
      switch (q) {
        case 'reprendre': e.pause(false); break;
        case 'remettre': if (P.pret && !P.fini) P.replacer('joueur', false); e.pause(false); break;
        case 'recommencer': if (etat.depart || etat.essai) { e.pause(false); break; } if (etat.pause && P.g && P.g.compteurs.temps > 60 && P.g.passage()) { etat.pause.el.querySelector('.av-pause-b').innerHTML = boutonsDebut(); break; } recommencer(); break;
        case 'debut': recommencer(); break;
        case 'non': etat.pause.el.querySelector('.av-pause-b').innerHTML = boutonsPause(P, etat.tour); break;
        case 'passage': var s = P.g.reprendre(P.v); if (s) relance(s); else recommencer(); break;
        case 'quitter': quitter(); break;
        case 'suivante': case 'garage': var x = P.resultat(); x.note = etat.note; x.affiche = true; x.suite = q; finir(x); break;
        case 'niveau': garder('niveau', val); P.reglage('niveau', val); cmd.regler({ realiste: P.realiste, assistance: P.realiste ? 'realiste' : 'assiste' }); choisi(b, val); note(val === 'assiste' ? 'La voiture vous garde sur votre voie et ralentit avant les virages.' : val === 'normal' ? 'Le guide se fait discret\u00a0: à vous de freiner avant les virages.' : 'Plus d’aides\u00a0: la gomme, la route et vous.', q); break;
        case 'vue': K.choisir(val); garder('vue', val); choisi(b, val); dessiner(0); break;
        case 'auto': garder('autoGaz', val === 'oui'); P.reglage('autoGaz', val === 'oui'); P.regl.autoGaz = val === 'oui'; pedales(); choisi(b, val); note(val === 'oui' ? 'Elle avance et ralentit toute seule. Le frein reste à vous.' : '', q); break;
        case 'sens': garder('sensibilite', +val); cmd.regler({ sensibilite: +val }); choisi(b, val); break;
        case 'qualite': GG.sim.ecran.oublie(); garder('qualite', val); choisi(b, val); note('La qualité d’image change au prochain départ.', q); break;
        case 'son': try { GG.reglages.set('son', val === 'oui'); } catch (y) { /* rien */ } choisi(b, val); break;
        case 'main':
          if (val === 'doigt') { garder('inclinaison', false); auDoigt(''); choisi(b, val); note('Posez le pouce gauche n’importe où sur l’image, et glissez.', q); break; }
          (cmd.inclinaison ? GG.sim.inclinaison.demander() : Promise.resolve('absent')).then(function (x2) {
            if (!vivant) return; if (x2 !== 'ok') { note(pourquoiDoigt(), q); return; }
            etat.perdu = refusDit = false; garder('inclinaison', true); cmd.regler({ inclinaison: true }); cmd.calibrer(); H.place(); choisi(b, val); note('Tenez le téléphone comme il vous plaît\u00a0: la position de reprise devient le tout droit.', q);
          });
          break;
      }
    }
  };

  /* ================================================================
   * 8. Accroches des bancs d’essai : sans effet sur le jeu tant qu’on ne les appelle pas
   * ================================================================ */
  GG.sim.test = MOD.test = {
    /* un résumé de la partie (nouvel objet, copiable en JSON), ou null */
    etat: function () {
      if (!jeu) return null;
      var P = jeu.P, v = P.v, g = P.g, i = jeu.e.renderer.info.render, E = jeu.etat;
      return { mission: P.mission.id, voiture: P.voiture, libre: P.libre, phase: E.depart ? 'presentation' : E.essai ? 'essai' : P.fini ? 'fin' : P.pret ? 'route' : 'attente', issue: P.fini, raison: g ? g.raison : '', etape: g ? g.etape : 0, etapes: g ? P.mission.etapes.length : 0, consigne: g ? g.consigne : '', temps: P.temps, q: P.q, d: P.d, long: g && g.parcours ? g.parcours.long : 0,
        x: v.x, y: v.y, z: v.z, cap: v.cap, vitesse: v.vitesse, rapport: v.rapport, regime: v.regime, roulis: v.roulis, tangage: v.tangage, surRoute: v.surRoute, km: P.km, chocs: P.chocs, remises: P.remises, niveau: P.niveau, inclinaison: !!jeu.R.inclinaison, horizon: jeu.K.horizon,
        camera: jeu.K.nom, dedans: jeu.K.dedans, recul: jeu.K.recul, pause: jeu.e.enPause, panneau: !!(E.panneau || E.pause), bilan: !!E.bilan, appels: i.calls, triangles: i.triangles, geometries: jeu.e.renderer.info.memory.geometries, textures: jeu.e.renderer.info.memory.textures, qualite: jeu.e.qualite, secteurs: jeu.T.secteurs, cartes: P.cartes.length, rues: P.vus.l.length };
    },
    /* fait passer le temps d’un coup, sans dessiner (sauf la dernière image) */
    avancer: function (secondes, muet) {
      if (!jeu) return null;
      var n = max(1, Math.round(secondes * 30)), i, k, j = jeu;
      for (i = 0; i < n && j === jeu; i++) { k = j.cmd.lire(1 / 30); if (j.etat.forcer) k = j.etat.forcer(1 / 30, j.P, k) || k; j.pas(1 / 30, k); }
      if (jeu && !muet) jeu.dessiner(1 / 30);
      return GG.sim.test.etat();
    },
    /* après un grand saut dans le temps : attendre que tout ce qui se voit d’ici soit bâti */
    preparer: function () { return jeu ? jeu.T.preparer(jeu.P.v.x, jeu.P.v.y, jeu.P.v.z, jeu.K.cam, jeu.P.v) : Promise.resolve(null); },
    /* fn(dt, partie, commandesDuJoueur) → commandes ; null rend la main au joueur */
    commander: function (fn) { if (jeu) jeu.etat.forcer = fn || null; },
    camera: function (nom) { if (!jeu) return null; if (nom) jeu.K.choisir(nom); return jeu.K.nom; },
    jeu: function () { return jeu; }
  };

  GG.sim.voitureJeu = MOD;
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
