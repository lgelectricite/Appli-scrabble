/*
 * GGgames — Crampons (quads et buggys) : l’affichage articulé des véhicules et du pilote. Cahier : docs/JEU-QUAD.md, § 6.5.
 *
 *   GG.sim.quadModeles.creer(id, {THREE, renderer, paquets, habiller, qualite, sol, carte, couleur, tenue, tenuePassager, pilote, passager, loin, fantome, serrer}) → Promise<m>
 *        qualite 'eco' | 'normale' | 'haute' ; couleur '#rrggbb' : la carrosserie ; tenue, tenuePassager : leurs combinaisons (d’office, la couleur de la machine)
 *        pilote : bool ; passager : bool, buggy seulement ; loin : bool, un adversaire : le modèle allégé. Les deux plus grands
 *        à l’écran retrouvent leurs vraies roues dès cent trente pixels de haut (et le premier, en qualité haute, tout son modèle)
 *        serrer (facultatif) : false : jamais d’images serrées au chargement ; true : toujours. D’office : oui, sauf rendu sans carte graphique ou carte trop lente. Sans objet avec les -hd.bin
 *        sol (facultatif) : S du § 4. Avec lui les pneus épousent la roche, le pilote tombé se pose pour de bon, et ce qui est loin suit le relief que le décor y montre ; sans lui, le plan d’appui publié par la physique
 *        carte (facultatif) : les uniformes du décor (D.monde.quad.uniformes) ; avec eux l’écran central du buggy montre la vraie carte du lieu et son rétroviseur le pays derrière lui ; sinon, une image peinte et un miroir nu
 *        fantome : true | '#rrggbb' : translucide, d’une seule teinte, sans ombre
 *   m.groupe                       à mettre dans la scène ; placé par m.maj (qui ne touche pas à groupe.visible)
 *   m.maj(v, dt, camera)           une fois par image, après pas() et avant le rendu ; v : l’état publié par la physique (§ 5), ou E.lire(…) (§ 8.3) : v.present 0..1 le fond.
 *                                  camera (facultatif) : choisit tout de suite entre modèle proche et modèle de loin, sinon à l’image suivante
 *   m.phares(k)                    0..1 (feux arrière compris)      m.freins(k)   0..1 : force les feux de freinage, null : ils suivent la physique (d’office)
 *   m.salir(boue, poussiere, terre)  pose l’état : 0..1, 0..1, couleur du sol [r, v, b] 0..255 ; il évolue ensuite de lui-même (roues, gués, pluie, séchage)
 *   m.mouiller(k)                  0..1 : la pluie du moment, qui lave et fait briller
 *   m.vue('pilote' | 'dehors')     dans l’œil du pilote (m.reperes.oeil) : ni casque ni sac, il se lève moins, et rien de lui n’est tranché, quel que soit le plan proche
 *   m.pousser(k)                   1 : le pilote descend et pousse la machine ; 0 : il remonte. Sans appel, il suit v.pilote.apied
 *   m.reperes {oeil, casque, treuil, phareG, phareD, feuG, feuD, …}  Vector3 dans le repère du véhicule ; oeil et casque suivent le pilote (oeilP, casqueP : le passager)
 *   m.monde(nom, sortie) → sortie  le même repère, dans le monde     m.regard : quaternion de la tête, dans le repère du véhicule
 *   m.compiler(camera, scene) → Promise   tous ses nuanceurs, y compris ceux qui ne servent qu’aux fondus : derrière le rideau
 *   m.octets, m.triangles, m.stats()      mémoire de la carte graphique (ressources partagées et carte d’ombre comprises), triangles du véhicule et de ses occupants au plus fin, dernier modèle dessiné
 *   m.detruire()                   rend tout ; une ressource partagée part avec son dernier véhicule
 *
 * Idées directrices
 *   — UN VÉHICULE EST UN SEUL MAILLAGE : chaque sommet suit une pièce, chaque pièce est une matrice 3 × 4 calculée ici et lue par le nuanceur. Modèle proche, modèle de loin,
 *     vitrages : la même géométrie, d’autres plages d’indices. L’ombre se dessine avec le modèle de loin, vingt mille triangles de moins par image.
 *   — LA MÉCANIQUE VIENT DE meta : aucune cote ici. Chaque pièce est portée (parent), tournée (axe) ou tendue de son pivot vers son bout ; l’ordre de calcul se déduit des liens.
 *   — LE PNEU ÉPOUSE LE SOL. La physique publie un moyeu ; la gomme écrasée, elle, se calcule dans le nuanceur : le sol est relevé sous chaque roue (vingt-sept points) et le caoutchouc,
 *     de la jante aux crampons, se tasse jusqu’à lui et gonfle sur les flancs. Une roue ne s’enfonce donc jamais dans la roche, elle s’y moule.
 *   — LE PILOTE se pose par cinématique inverse, la même que outils/quad/pilote.py : mains et pieds d’abord, le corps suit. Tout se calcule dans le repère du véhicule, à deux pas de
 *     l’origine : le monde est à vingt kilomètres, les nombres courts de la carte graphique y perdraient deux millimètres.
 *   — LA SALETÉ est une affaire de nuanceur : bruit pris dans un petit cube de 32 points de côté, dans le repère de la pièce au repos ; elle colle donc aux roues qui tournent.
 *   — L’OMBRE PROPRE. La carte d’ombre du monde est faite pour des collines : la machine et son pilote ont la leur, ajustée à eux seuls, sans quoi rien ne touche rien. Eux seuls la lisent ; le sol
 *     garde celle du monde. Il y faut le moteur de rendu ; ni en qualité eco, ni pour un adversaire.
 *   — LES IMAGES SONT SERRÉES PAR LA CARTE GRAPHIQUE ELLE-MÊME, au chargement (ETC2 et EAC, que lisent toutes les puces d’iPhone), puis relues et comparées : la moitié de la mémoire, rien de plus à charger.
 *   — LE GRAIN DE PRÈS (vehicules/grain.webp, commun à toutes les machines) n’est lu que si le paquet porte mat, et jamais pour un adversaire ni en qualité eco ; sans lui, un bruit le remplace.
 *   — rien n’est créé en roulant : ni vecteur, ni tableau, ni fermeture.
 *
 * Repère : x à droite, y en haut, nez vers −z ; origine au sol à mi-empattement (véhicule), à l’assise (pilote). Quaternions [x, y, z, w]. Roues : 0 avG, 1 avD, 2 arG, 3 arD.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180;
  var sin = Math.sin, cos = Math.cos, acos = Math.acos, atan2 = Math.atan2, sqrt = Math.sqrt, abs = Math.abs, max = Math.max, min = Math.min, exp = Math.exp, floor = Math.floor;
  var ROUES = ['avG', 'avD', 'arG', 'arD'];
  var NOS = 64;                                                /* pièces d’une machine, au plus : longueur du tableau lu par le nuanceur */
  var NLONG = 9;                                               /* points du sol relevés le long de chaque roue, sur trois files */

  /* ================================================================== 1. calcul, sans rien créer */

  function f64(n) { return new Float64Array(n); }
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = (v - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function melange(a, b, t) { return a + (b - a) * t; }
  function part(dt, tau) { return 1 - exp(-dt / tau); }        /* part du chemin parcourue en dt vers un but, à la constante de temps tau */
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }

  /* les fonctions qui suivent écrivent dans o, qui peut être l’une de leurs entrées, et rendent o */
  function vcop(o, a) { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; return o; }
  function vmoins(o, a, b) { o[0] = a[0] - b[0]; o[1] = a[1] - b[1]; o[2] = a[2] - b[2]; return o; }
  function vplus(o, a, b, k) { o[0] = a[0] + b[0] * k; o[1] = a[1] + b[1] * k; o[2] = a[2] + b[2] * k; return o; }
  function scal(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vect(o, a, b) { var x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0]; o[0] = x; o[1] = y; o[2] = z; return o; }
  function norme(a) { return sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
  function unit(o, a) { var n = norme(a); if (n > 1e-12) { o[0] = a[0] / n; o[1] = a[1] / n; o[2] = a[2] / n; } else { o[0] = 0; o[1] = 1; o[2] = 0; } return o; }
  function perp(o, a, u) { return vplus(o, a, u, -scal(a, u)); }                                     /* ce qui, dans a, est d’équerre avec u */

  function qcop(o, a) { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; o[3] = a[3]; return o; }
  function qmul(o, a, b) {
    var x = a[0], y = a[1], z = a[2], w = a[3], p = b[0], q = b[1], r = b[2], s = b[3];
    o[0] = w * p + x * s + y * r - z * q; o[1] = w * q - x * r + y * s + z * p; o[2] = w * r + x * q - y * p + z * s; o[3] = w * s - x * p - y * q - z * r; return o;
  }
  function qinv(o, a) { o[0] = -a[0]; o[1] = -a[1]; o[2] = -a[2]; o[3] = a[3]; return o; }
  function qrot(o, q, v) {
    var x = v[0], y = v[1], z = v[2], a = q[0], b = q[1], c = q[2], w = q[3], tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
    o[0] = x + w * tx + b * tz - c * ty; o[1] = y + w * ty + c * tx - a * tz; o[2] = z + w * tz + a * ty - b * tx; return o;
  }
  function qaxe(o, x, y, z, angle) { var s = sin(angle / 2); o[0] = x * s; o[1] = y * s; o[2] = z * s; o[3] = cos(angle / 2); return o; }      /* axe déjà unitaire */
  function qnorme(o, q) { var n = (q[3] < 0 ? -1 : 1) / sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]); o[0] = q[0] * n; o[1] = q[1] * n; o[2] = q[2] * n; o[3] = q[3] * n; return o; }
  function qmel(o, a, b, t) {
    var s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -t : t, u = 1 - t;
    o[0] = a[0] * u + b[0] * s; o[1] = a[1] * u + b[1] * s; o[2] = a[2] * u + b[2] * s; o[3] = a[3] * u + b[3] * s; return qnorme(o, o);
  }
  function qrepere(o, x, y, z) {                               /* la rotation dont les colonnes sont x, y et z */
    var t = x[0] + y[1] + z[2], s;
    if (t > 0) { s = sqrt(t + 1) * 2; o[0] = (y[2] - z[1]) / s; o[1] = (z[0] - x[2]) / s; o[2] = (x[1] - y[0]) / s; o[3] = s / 4; }
    else if (x[0] > y[1] && x[0] > z[2]) { s = sqrt(1 + x[0] - y[1] - z[2]) * 2; o[0] = s / 4; o[1] = (x[1] + y[0]) / s; o[2] = (z[0] + x[2]) / s; o[3] = (y[2] - z[1]) / s; }
    else if (y[1] > z[2]) { s = sqrt(1 + y[1] - x[0] - z[2]) * 2; o[0] = (x[1] + y[0]) / s; o[1] = s / 4; o[2] = (y[2] + z[1]) / s; o[3] = (z[0] - x[2]) / s; }
    else { s = sqrt(1 + z[2] - x[0] - y[1]) * 2; o[0] = (z[0] + x[2]) / s; o[1] = (y[2] + z[1]) / s; o[2] = s / 4; o[3] = (x[1] - y[0]) / s; }
    return qnorme(o, o);
  }
  var E1 = f64(3), E2 = f64(3), E3 = f64(3), E4 = f64(4), E5 = f64(4);
  function qentre(o, a, b) {                                   /* plus petite rotation qui amène a sur b */
    var d; unit(E1, a); unit(E2, b); d = scal(E1, E2);
    if (d < -0.999999) { if (abs(E1[0]) < 0.9) { E3[0] = 1; E3[1] = 0; } else { E3[0] = 0; E3[1] = 1; } E3[2] = 0; vect(E3, E1, E3); unit(E3, E3); return qaxe(o, E3[0], E3[1], E3[2], PI); }
    vect(E3, E1, E2); o[0] = E3[0]; o[1] = E3[1]; o[2] = E3[2]; o[3] = 1 + d; return qnorme(o, o);
  }
  function qtorsion(q, axe) { var a = 2 * atan2(q[0] * axe[0] + q[1] * axe[1] + q[2] * axe[2], q[3]); return a > PI ? a - 2 * PI : a < -PI ? a + 2 * PI : a; }

  /* ================================================================== 2. mécanique : chaque pièce à sa place */
  /*
   * Une pièce est une matrice 3 × 4 « du repos à la pose », dans le repère du véhicule ; douze nombres à la suite dans X (r00 r01 r02 tx, r10…). La règle est celle de poser(),
   * dans outils/quad/atelier.py. G garde la rotation seule : une pièce étirée n’étire pas celles qu’elle porte.
   */
  var SUIT = 0, MOYEU = 1, ROUE = 2, TOURNE = 3, TENDUE = 4, BRAS = 5, DOIGT = 6;

  /*
   * Ce que les doigts poussent. Les générateurs livrent le guidon d’un seul tenant, mais les deux leviers de frein et la palette des gaz y sont des morceaux à part : on les reconnaît au chargement, à leur place devant la prise ou dessous,
   * et chacun devient une pièce, qui pivote à son bout de dedans. Un levier se tient ouvert, et revient vers la poignée quand on freine, jusqu’à frôler les autres doigts ; la palette part avec le pouce. Le modèle de loin n’en sait rien.
   */
  var LEVIER = { sanglier: 0.056, grillon: 0.0535, sauterelle: 0.063 };                      /* devant la prise du modèle : là où la pulpe de l’index touche le levier de frein */
  var PALETTE = { sanglier: [-0.0678, -0.0244, 0.0303], grillon: [-0.0747, -0.0217, 0.0219], sauterelle: [-0.0702, -0.0191, 0.0285] };                      /* depuis la prise droite : là où celle du pouce pousse les gaz */
  function detacher(p) {
    var M = p.meta, D = LEVIER[M.id], g = M.pieces.map(function (q) { return q.nom; }).indexOf('guidon'), n = p.liv.length, a = M.boite[0], b = M.boite[1], u = f64(3), w = f64(3), axe = f64(3), cle = f64(n), I = [], T = [], i; if (!D || g < 0) return;
    function place(i) { return [0, 1, 2].map(function (k) { return a[k] + (b[k] - a[k]) * p.pos[i + k * n] / 65535; }); }
    for (i = 0; i < n; i++) if (p.os[i] === g) { I.push(i); cle[i] = (p.pos[i] * 65536 + p.pos[i + n]) * 65536 + p.pos[i + 2 * n]; }                      /* le guidon : ses sommets, et la place de chacun */
    for (i = 0; i < p.ix.length; i += 3) if (p.os[p.ix[i]] === g) T.push(cle[p.ix[i]], cle[p.ix[i + 1]], cle[p.ix[i + 2]]);
    [['levierG', M.reperes.mainG, 0.0036, -0.0138, -D], ['levierD', M.reperes.mainD, -0.0114, -0.0138, -D], ['palette', M.reperes.mainD, -0.067, -0.023, 0.023]].forEach(function (c, j) {
      var S = new Set(), L, m = 9, k, q, x;
      function bout(f) { var o = f64(3), n = 0, t = 9; L.forEach(function (q) { t = min(t, f(q)); }); L.forEach(function (q) { if (f(q) < t + 0.007) { vplus(o, o, q, 1); n++; } }); return vplus(o, [0, 0, 0], o, 1 / n); }
      I.forEach(function (i) { q = place(i); x = pow2(q[0] - c[1][0] - c[2]) + pow2(q[1] - c[1][1] - c[3]) + pow2(q[2] - c[1][2] - c[4]); if (x < m) { m = x; k = i; } }); if (m > 4e-4) return;
      S.add(cle[k]); do { k = S.size; for (i = 0; i < T.length; i += 3) if (S.has(T[i]) || S.has(T[i + 1]) || S.has(T[i + 2])) S.add(T[i]).add(T[i + 1]).add(T[i + 2]); } while (S.size > k);
      k = I.filter(function (i) { return S.has(cle[i]); }); L = k.map(place); if (k.length > 90) return;                                                              /* pas un morceau à part */
      q = bout(j < 2 ? function (q) { return abs(q[0]); } : function (q) { return q[2]; }); if (j < 2) {
        x = bout(function (q) { return -abs(q[0]); }); I.forEach(function (i) { if (!S.has(cle[i]) && norme(vmoins(w, place(i), x)) < 0.011) k.push(i); });                      /* la boule de son bout, un morceau de plus */
        vmoins(u, x, q); vmoins(w, c[1], q); unit(axe, vect(axe, u, w));
      } else { if (!axe[1]) return; vplus(axe, [0, 0, 0], axe, -1); }
      M.pieces.push({ nom: c[0], parent: 'guidon', pivot: Array.from(q), axe: Array.from(axe), doigt: j < 2 ? [-0.10, 0.10] : [0, 0.35] }); k.forEach(function (i) { p.os[i] = M.pieces.length - 1; });
    });
  }

  function preparerPieces(meta) {
    var P = meta.pieces, n = P.length, M, i, k, r = {}, vu = [], q, c, l;
    if (n > NOS) throw new Error('quad-modeles : trop de pièces');
    M = { n: n, noms: [], rang: r, genre: new Uint8Array(n), par: new Int8Array(n), sur: new Int8Array(n), roue: new Int8Array(n), cote: new Int8Array(n), etire: new Uint8Array(n), tourne: new Int8Array(n), arbre: new Uint8Array(n), ordre: [],
      piv: f64(3 * n), axe: f64(3 * n), bout: f64(3 * n), cine: [null, null], roues: new Int8Array(4), moyeux: new Int8Array(4), direction: -1, treuil: -1, bras: f64(3), volant: false };
    for (i = 0; i < n; i++) { r[P[i].nom] = i; M.noms.push(P[i].nom); }
    ['av', 'ar'].forEach(function (e, j) { var t = (meta.cinematique || {})[e]; if (t) M.cine[j] = { n: t.length, c: Float64Array.from(t, function (x) { return x[0]; }), x: Float64Array.from(t, function (x) { return x[1]; }), a: Float64Array.from(t, function (x) { return x[2]; }) }; });
    for (k = 0; k < 4; k++) { M.roues[k] = r['roue_' + ROUES[k]] === undefined ? -1 : r['roue_' + ROUES[k]]; M.moyeux[k] = r['moyeu_' + ROUES[k]] === undefined ? -1 : r['moyeu_' + ROUES[k]]; }
    for (i = 0; i < n; i++) {
      q = P[i]; c = /_(av|ar)([GD])$/.exec(q.nom); l = sqrt(q.axe ? q.axe[0] * q.axe[0] + q.axe[1] * q.axe[1] + q.axe[2] * q.axe[2] : 0) || 1;
      for (k = 0; k < 3; k++) { M.piv[3 * i + k] = q.pivot[k]; M.axe[3 * i + k] = q.axe ? q.axe[k] / l : 0; M.bout[3 * i + k] = q.bout ? q.bout[k] : 0; }
      M.par[i] = r[q.parent] === undefined || r[q.parent] === i ? -1 : r[q.parent]; M.sur[i] = q.sur && r[q.sur] !== undefined ? r[q.sur] : -1;
      M.roue[i] = c ? ROUES.indexOf(c[1] + c[2]) : -1; M.cote[i] = c && c[2] === 'G' ? -1 : 1; M.etire[i] = q.etire ? 1 : 0;
      M.genre[i] = SUIT;
      if (/^moyeu_/.test(q.nom)) M.genre[i] = M.par[i] >= 0 && /^bras/.test(P[M.par[i]].nom) ? SUIT : MOYEU;
      else if (/^roue_/.test(q.nom)) M.genre[i] = ROUE;
      else if (q.nom === 'guidon' || q.nom === 'volant') { M.genre[i] = TOURNE; M.tourne[i] = 0; M.direction = i; M.volant = q.nom === 'volant'; }
      else if (q.nom === 'treuil') { M.genre[i] = TOURNE; M.tourne[i] = 1; M.treuil = i; }
      else if (q.bout) { M.genre[i] = TENDUE; M.arbre[i] = c && /^cardan_/.test(q.nom) ? 1 : 0; }
      else if (q.doigt) { M.genre[i] = DOIGT; M.tourne[i] = q.nom === 'palette' ? 1 : 0; M.bout[3 * i] = q.doigt[0]; M.bout[3 * i + 1] = q.doigt[1]; }      /* son angle au repos, et ce que le doigt y ajoute */
      else if (/^bras/.test(q.nom)) M.genre[i] = BRAS;                                        /* bras oscillant d’un pont rigide : il porte les deux roues */
    }
    function passer(i) { if (i < 0 || vu[i]) return; vu[i] = 1; passer(M.par[i]); if (M.genre[i] === TENDUE) passer(M.sur[i]); M.ordre.push(i); }
    for (i = 0; i < n; i++) passer(i);
    return M;
  }

  function etatPieces() { return { course: f64(4), braquage: f64(4), angle: f64(4), direction: 0, treuil: 0, frein: 0, gaz: 0, caisse: null }; }

  function table(t, c, col) {                                  /* lecture dans meta.cinematique */
    var j = 0, a = t.c, f; while (j < t.n - 2 && c > a[j + 1]) j++;
    f = (c - a[j]) / (a[j + 1] - a[j]); f = f < 0 ? 0 : f > 1 ? 1 : f; return col[j] + (col[j + 1] - col[j]) * f;
  }
  var R9 = f64(9), S9 = f64(9), T9 = f64(9);
  function rotAxe(o, x, y, z, a) {
    var c = cos(a), s = sin(a), t = 1 - c;
    o[0] = c + x * x * t; o[1] = x * y * t - z * s; o[2] = x * z * t + y * s; o[3] = x * y * t + z * s; o[4] = c + y * y * t; o[5] = y * z * t - x * s; o[6] = x * z * t - y * s; o[7] = y * z * t + x * s; o[8] = c + z * z * t;
  }
  /* X[i] = [rotation g·r autour de o] posée en (px, py, pz) : g rotation du porteur (9 nombres dès k, ou −1 : aucune), r rotation propre */
  function ecrire(X, G, i, k, r, ox, oy, oz, px, py, pz) {
    var x = 12 * i, g = 9 * i, a, b, c, j;
    for (j = 0; j < 3; j++) {
      if (k < 0) { a = r[3 * j]; b = r[3 * j + 1]; c = r[3 * j + 2]; }
      else { a = G[k + 3 * j] * r[0] + G[k + 3 * j + 1] * r[3] + G[k + 3 * j + 2] * r[6]; b = G[k + 3 * j] * r[1] + G[k + 3 * j + 1] * r[4] + G[k + 3 * j + 2] * r[7]; c = G[k + 3 * j] * r[2] + G[k + 3 * j + 1] * r[5] + G[k + 3 * j + 2] * r[8]; }
      G[g + 3 * j] = X[x + 4 * j] = a; G[g + 3 * j + 1] = X[x + 4 * j + 1] = b; G[g + 3 * j + 2] = X[x + 4 * j + 2] = c;
      X[x + 4 * j + 3] = (j === 0 ? px : j === 1 ? py : pz) - (a * ox + b * oy + c * oz);
    }
  }
  function point(o, X, i, x, y, z) {                           /* où est passé le point (x, y, z) de la pièce i ; i < 0 : du véhicule */
    if (i < 0) { o[0] = x; o[1] = y; o[2] = z; return o; }
    i *= 12; o[0] = X[i] * x + X[i + 1] * y + X[i + 2] * z + X[i + 3]; o[1] = X[i + 4] * x + X[i + 5] * y + X[i + 6] * z + X[i + 7]; o[2] = X[i + 8] * x + X[i + 9] * y + X[i + 10] * z + X[i + 11]; return o;
  }
  function tourner(o, G, i, v) {                               /* une direction portée par la pièce i */
    var x = v[0], y = v[1], z = v[2]; if (i < 0) return vcop(o, v);
    i *= 9; o[0] = G[i] * x + G[i + 1] * y + G[i + 2] * z; o[1] = G[i + 3] * x + G[i + 4] * y + G[i + 5] * z; o[2] = G[i + 6] * x + G[i + 7] * y + G[i + 8] * z; return o;
  }

  var PA = f64(3), PB = f64(3), PC = f64(3), PD = f64(3);
  function poserPieces(M, X, G, e) {
    var o, i, j, k, p, s, t, a, b, c, d, l, x, y, z, g;
    for (o = 0; o < M.n; o++) {
      i = M.ordre[o]; k = M.roue[i]; p = M.par[i]; s = 3 * i; x = M.piv[s]; y = M.piv[s + 1]; z = M.piv[s + 2]; a = M.axe[s]; b = M.axe[s + 1]; c = M.axe[s + 2];
      switch (M.genre[i]) {
        case SUIT:
          if (p < 0) { for (j = 0; j < 12; j++) X[12 * i + j] = e.caisse && i === 0 ? e.caisse[j] : j % 5 === 0 ? 1 : 0; for (j = 0; j < 9; j++) G[9 * i + j] = X[12 * i + (j / 3 | 0) * 4 + j % 3]; }
          else { for (j = 0; j < 12; j++) X[12 * i + j] = X[12 * p + j]; for (j = 0; j < 9; j++) G[9 * i + j] = G[9 * p + j]; }
          break;
        case MOYEU:                                            /* monte de la course, rentre et se couche comme le veulent ses bras, puis braque autour de son pivot */
          t = M.cine[k >> 1]; d = e.course[k]; l = M.cote[i];
          rotAxe(R9, 0, 0, 1, t ? table(t, d, t.a) * l : 0); rotAxe(S9, a, b, c, -e.braquage[k]);
          for (j = 0; j < 9; j++) G[9 * i + j] = R9[j];
          ecrire(X, G, i, 9 * i, S9, x, y, z, x + (t ? table(t, d, t.x) * l : 0), y + d, z);
          break;
        case ROUE:
          rotAxe(R9, a, b, c, -e.angle[k]); point(PA, X, p, x, y, z); ecrire(X, G, i, p < 0 ? -1 : 9 * p, R9, x, y, z, PA[0], PA[1], PA[2]);
          break;
        case TOURNE:
          rotAxe(R9, a, b, c, M.tourne[i] ? e.treuil : -e.direction); point(PA, X, p, x, y, z); ecrire(X, G, i, p < 0 ? -1 : 9 * p, R9, x, y, z, PA[0], PA[1], PA[2]);
          break;
        case DOIGT:
          rotAxe(R9, a, b, c, M.bout[s] + M.bout[s + 1] * (M.tourne[i] ? e.gaz : e.frein)); point(PA, X, p, x, y, z); ecrire(X, G, i, 9 * p, R9, x, y, z, PA[0], PA[1], PA[2]);
          break;
        case BRAS:                                             /* pont rigide : le bras tourne jusqu’à ce que l’essieu soit monté de la course */
          t = M.roues[3] >= 0 ? 3 * M.roues[3] : 0; j = M.piv[t + 1] - y; l = M.piv[t + 2] - z; d = sqrt(j * j + l * l) || 1;
          g = Math.asin(borne((j + (e.course[2] + e.course[3]) / 2) / d, -0.95, 0.95)) - Math.asin(borne(j / d, -0.95, 0.95));
          rotAxe(R9, 1, 0, 0, l > 0 ? -g : g); point(PA, X, p, x, y, z); ecrire(X, G, i, p < 0 ? -1 : 9 * p, R9, x, y, z, PA[0], PA[1], PA[2]);
          break;
        default:                                               /* tendue de son pivot vers son bout */
          point(PA, X, p, x, y, z); point(PB, X, M.sur[i], M.bout[s], M.bout[s + 1], M.bout[s + 2]);
          PC[0] = M.bout[s] - x; PC[1] = M.bout[s + 1] - y; PC[2] = M.bout[s + 2] - z; l = norme(PC); PC[0] /= l; PC[1] /= l; PC[2] /= l;
          vmoins(PB, PB, PA); d = norme(PB) || 1; PB[0] /= d; PB[1] /= d; PB[2] /= d; tourner(PD, G, p, PC);
          /* rotation la plus courte de la direction portée (PD) vers la vraie (PB) */
          a = PD[1] * PB[2] - PD[2] * PB[1]; b = PD[2] * PB[0] - PD[0] * PB[2]; c = PD[0] * PB[1] - PD[1] * PB[0]; t = 1 / max(1e-6, 1 + scal(PD, PB));
          S9[0] = 1 - t * (b * b + c * c); S9[1] = t * a * b - c; S9[2] = t * a * c + b; S9[3] = t * a * b + c; S9[4] = 1 - t * (a * a + c * c); S9[5] = t * b * c - a; S9[6] = t * a * c - b; S9[7] = t * b * c + a; S9[8] = 1 - t * (a * a + b * b);
          for (j = 0; j < 9; j++) { G[9 * i + j] = S9[j]; R9[j] = p < 0 ? +(j % 4 === 0) : G[9 * p + j]; }
          if (M.arbre[i]) { rotAxe(T9, PC[0], PC[1], PC[2], PC[0] > 0 ? -e.angle[k] : e.angle[k]); for (j = 0; j < 9; j += 3) { a = R9[j]; b = R9[j + 1]; c = R9[j + 2]; for (g = 0; g < 3; g++) R9[j + g] = a * T9[g] + b * T9[3 + g] + c * T9[6 + g]; } }         /* un cardan tourne avec sa roue */
          ecrire(X, G, i, 9 * i, R9, x, y, z, PA[0], PA[1], PA[2]);
          if (M.etire[i]) for (j = 0, l = d / l - 1; j < 3; j++) { t = 12 * i + 4 * j; X[t] += l * PB[j] * PC[0]; X[t + 1] += l * PB[j] * PC[1]; X[t + 2] += l * PB[j] * PC[2]; X[t + 3] = PA[j] - (X[t] * x + X[t + 1] * y + X[t + 2] * z); }
      }
    }
  }

  /* ================================================================== 3. pilote : cinématique inverse */
  /* Portage de poser() et posture() de outils/quad/pilote.py (mêmes étapes, mêmes nombres), sans rien créer. Une pose : un quaternion et une position par os. */
  var ALLONGE = 0.985, COU = 65 * RAD, TRONC = [0.42, 0.72, 1], COTES = ['G', 'D'], REPOS = f64(4); REPOS[3] = 1;

  function vues(t, k) { var i, o = []; for (i = 0; i < t.length; i += k) o.push(t.subarray(i, i + k)); return o; }

  function preparerOs(meta) {
    var O = meta.os, n = O.length, r = {}, i, k, p, S = { n: n, rang: r, par: new Int8Array(n), lon: f64(n), T0: vues(f64(3 * n), 3), D: vues(f64(3 * n), 3), inv: vues(f64(4 * n), 4), axe: vues(f64(3 * n), 3), coude: vues(f64(3 * n), 3),
      epaule: new Int8Array(2), jambe: new Int8Array(2), main: [f64(3), f64(3)], axeMain: [f64(3), f64(3)], pied: [f64(3), f64(3)], oeil: f64(3), casque: f64(3), sac: -1 }, u = f64(3);
    for (i = 0; i < n; i++) {
      r[O[i].nom] = i; p = typeof O[i].parent === 'number' ? (O[i].parent >= 0 && O[i].parent !== i ? O[i].parent : undefined) : r[O[i].parent]; S.par[i] = p === undefined ? -1 : p; vcop(S.T0[i], O[i].tete); vmoins(u, O[i].bout, O[i].tete); S.lon[i] = norme(u);
      vcop(S.D[i], O[i].tete); if (p !== undefined) vmoins(S.D[i], S.D[i], S.T0[p]); qinv(S.inv[i], O[i].repos);
    }
    for (k = 0; k < 2; k++) {
      S.epaule[k] = r['epaule' + COTES[k]]; S.jambe[k] = r['cuisse' + COTES[k]]; p = meta.prises['main' + COTES[k]]; vcop(S.main[k], p.p); vcop(S.axeMain[k], p.axe); vcop(S.pied[k], meta.prises['pied' + COTES[k]].p);
      [S.epaule[k] + 1, S.jambe[k]].forEach(function (a) { vmoins(S.axe[a + 1], S.T0[a + 2], S.T0[a + 1]); unit(S.axe[a + 1], S.axe[a + 1]); vmoins(u, S.T0[a + 2], S.T0[a]); unit(u, u); vmoins(S.coude[a], S.T0[a + 1], S.T0[a]); perp(S.coude[a], S.coude[a], u); });
    }
    vcop(S.oeil, meta.prises.oeil.p || meta.prises.oeil); vcop(S.casque, meta.prises.casque.p || meta.prises.casque); if (r.sac !== undefined) S.sac = r.sac;
    return S;
  }
  function creerPose(n) { var z = { q: f64(4 * n), t: f64(3 * n), de: f64(3), tours: 0 }, i; z.Q = vues(z.q, 4); z.T = vues(z.t, 3); for (i = 0; i < n; i++) z.Q[i][3] = 1; return z; }
  /* e : ce que l’on veut. mains[k] : la poignée (p, axe ; tour : angle imposé autour d’elle, NaN : celui du bras), ou libre (poignet, dir dans l’avant-bras) ; part < 1 : en route de l’un vers l’autre. poles : côté des coudes et des genoux, si actif */
  function creerVoeu() {
    function main() { return { libre: false, p: f64(3), axe: f64(3), poignet: f64(3), dir: Float64Array.from(REPOS), tour: NaN, part: 1 }; }
    function pole() { return { actif: false, v: f64(3) }; }
    return { assise: f64(3), decale: f64(3), tangage: 0, roulis: 0, lacet: 0, coudes: 0, souple: false, mains: [main(), main()], pieds: [{ p: f64(3), q: Float64Array.from(REPOS) }, { p: f64(3), q: Float64Array.from(REPOS) }], regard: Float64Array.from(REPOS), bras: [pole(), pole()], cuisse: [pole(), pole()], suite: 1, cote: [f64(3), f64(3), f64(3), f64(3)] };
  }

  var V1 = f64(3), V2 = f64(3), V3 = f64(3), V4 = f64(3), VU = f64(3), VN = f64(3), VA = f64(3), VC = f64(3), VJ = f64(3), VF = f64(3), VP = f64(3), MANQUE = f64(3), Q1 = f64(4), Q2 = f64(4), Q3 = f64(4), QI = f64(4), CHEVILLE = [f64(3), f64(3)], POIGNET = [f64(3), f64(3)], QMAIN = [f64(4), f64(4)];

  function suit(S, z, i, q) { var p = S.par[i]; qrot(V4, z.Q[p], S.D[i]); vplus(z.T[i], z.T[p], V4, 1); qcop(z.Q[i], q || z.Q[p]); }

  function membre(S, z, i, w, pole, qref, cote, suite) {       /* deux os de T[i] vers w, l’articulation du côté de pole (ou, dans qref, de son côté au repos). cote : où elle pointait à l’image d’avant ; suite : part du chemin faite vers la nouvelle direction */
    var l1 = S.lon[i], l2 = S.lon[i + 1], a = z.T[i], m, x, h;
    vmoins(VU, w, a); m = borne(norme(VU), abs(l1 - l2) * 1.02 + 1e-4, (l1 + l2) * ALLONGE); unit(VU, VU); x = (l1 * l1 - l2 * l2 + m * m) / (2 * m); h = sqrt(max(0, l1 * l1 - x * x));
    if (pole) vcop(VN, pole); else qrot(VN, qref, S.coude[i]);
    perp(VN, VN, VU); unit(VN, VN); if (cote) { if (suite < 1) { vplus(cote, cote, vmoins(V1, VN, cote), suite); perp(VN, cote, VU); unit(VN, VN); } vcop(cote, VN); }
    vplus(VJ, a, VU, x); vplus(VJ, VJ, VN, h); vplus(VF, a, VU, m); vect(VC, VN, VU);
    vmoins(V1, VJ, a); unit(V1, V1); vect(V2, VC, V1); qmul(z.Q[i], qrepere(Q1, VC, V1, V2), S.inv[i]);
    vmoins(V1, VF, VJ); unit(V1, V1); vect(V2, VC, V1); qmul(z.Q[i + 1], qrepere(Q1, VC, V1, V2), S.inv[i + 1]);
    vcop(z.T[i + 1], VJ); vcop(z.T[i + 2], VF);
  }
  function tordre(S, z, i, qb) {                               /* la main (le pied) prend qb ; l’avant-bras (le tibia) partage la torsion */
    var y = S.axe[i + 1], a; qcop(z.Q[i + 2], qb); qinv(Q1, z.Q[i + 1]); qmul(Q1, Q1, qb); a = qtorsion(Q1, y); qaxe(Q1, y[0], y[1], y[2], 0.5 * a); qmul(z.Q[i + 1], z.Q[i + 1], Q1);
  }

  /* ce qui manque à un membre de longueur l pour atteindre d. Souple : il s’arrondit avant le bout de l’allonge, sinon le coude ou le genou claque en s’ouvrant ; à deux millimètres près, l’os s’en charge */
  function manque_(d, l, tour, souple) {
    var m = 0.975 * l, s = 0.90 * l; if (!souple) return d - m; if (tour) return d - m - 0.002;
    return d > s ? d - s - (m - s) * (1 - exp((s - d) / (m - s))) : 0;
  }
  var SORTI = [1 / sqrt(1.185), -0.25 / sqrt(1.185), 0.35 / sqrt(1.185)];                                                    /* où pointe un coude sorti, à l’attaque (à droite) */

  function poserPilote(S, e, z) {
    var Q = z.Q, T = z.T, de = z.de, tg = e.tangage, bas, tour, i, k, f, m, nm, fini, ie, ic, x, a, x2;
    vcop(de, e.decale); bas = min(0, de[1]);
    for (k = 0; k < 2; k++) { vmoins(V1, S.T0[S.jambe[k] + 2], S.pied[k]); qrot(V1, e.pieds[k].q, V1); vplus(CHEVILLE[k], e.pieds[k].p, V1, 1); }
    for (tour = 0; tour < 10; tour++) {                        /* le bassin se rapproche tant que les mains ou les pieds n’atteignent pas leur appui */
      for (i = 0; i < 3; i++) {
        f = TRONC[i]; qaxe(Q1, 0, 0, -1, e.roulis * f); qaxe(Q2, -1, 0, 0, tg * f); qmul(Q1, Q1, Q2); qaxe(QI, 0, 1, 0, e.lacet * f); qmul(QI, QI, Q1);
        if (i) suit(S, z, i, QI); else { qcop(Q[0], QI); qrot(V1, QI, S.T0[0]); vplus(T[0], e.assise, de, 1); vplus(T[0], T[0], V1, 1); }
      }
      MANQUE[0] = MANQUE[1] = MANQUE[2] = 0; nm = x2 = 0; fini = true;
      for (k = 0; k < 2; k++) {
        m = e.mains[k]; ie = S.epaule[k]; suit(S, z, ie); suit(S, z, ie + 1);
        if (m.libre) vcop(POIGNET[k], m.poignet);
        else {                                                 /* la main tourne autour de la poignée pour suivre l’épaule */
          qentre(Q1, S.axeMain[k], m.axe); unit(VA, m.axe); vmoins(V1, S.T0[ie + 1], S.main[k]); perp(V1, qrot(V1, Q1, V1), VA); vmoins(V2, T[ie + 1], m.p); perp(V2, V2, VA); vect(V3, V1, V2); a = atan2(scal(V3, VA), scal(V1, V2));
          qaxe(Q2, VA[0], VA[1], VA[2], m.tour === m.tour ? m.tour : borne(a * 0.85, -1.1, 1.1)); qmul(QMAIN[k], Q2, Q1); vmoins(V1, S.T0[ie + 3], S.main[k]); vplus(POIGNET[k], m.p, qrot(V1, QMAIN[k], V1), 1);
          if (m.part < 1) for (i = 0; i < 3; i++) POIGNET[k][i] = melange(m.poignet[i], POIGNET[k][i], m.part);
        }
        vmoins(V1, S.T0[ie + 3], S.T0[ie + 1]); qrot(V1, Q[2], V1); vmoins(V2, POIGNET[k], T[ie + 1]); qentre(Q3, V1, V2); a = 2 * acos(borne(Q3[3], -1, 1));                    /* l’épaule accompagne : un quart de l’angle, 25° au plus */
        qmel(Q3, REPOS, Q3, a > 1e-6 ? min(0.25, 0.44 / a) : 0); qmul(Q3, Q3, Q[2]); suit(S, z, ie, Q3); suit(S, z, ie + 1);
        vmoins(V1, POIGNET[k], T[ie + 1]); x = manque_(norme(V1), S.lon[ie + 1] + S.lon[ie + 2], tour, e.souple); if (x > 0) { vplus(MANQUE, MANQUE, unit(V1, V1), x); nm += e.souple ? x : 1; x2 += x * x; }
      }
      if (nm) { a = e.souple ? x2 / (nm * nm) : 1 / nm; vplus(de, de, MANQUE, 0.8 * a); tg += 0.5 * a * norme(MANQUE); fini = false; }                        /* la moyenne des deux mains ; souple : pesée par ce qui leur manque, pour qu’une main qui commence à tirer ne fasse pas sauter le buste */
      for (k = 0; k < 2; k++) { ic = S.jambe[k]; suit(S, z, ic); vmoins(V1, CHEVILLE[k], T[ic]); x = manque_(norme(V1), S.lon[ic] + S.lon[ic + 1], tour, e.souple); if (x > 0) { vplus(de, de, unit(V1, V1), x * 0.7); fini = false; } }
      de[1] = max(de[1], bas); if (fini) break;
    }
    z.tours = tour;
    for (k = 0; k < 2; k++) {
      ie = S.epaule[k] + 1; ic = S.jambe[k]; m = e.mains[k];
      if (!e.bras[k].actif && e.coudes > 0) { x = k ? 1 : -1; unit(VP, S.coude[ie]); VP[0] += (x * SORTI[0] - VP[0]) * e.coudes; VP[1] += (SORTI[1] - VP[1]) * e.coudes; VP[2] += (SORTI[2] - VP[2]) * e.coudes; qrot(VP, Q[2], VP); }
      membre(S, z, ie, POIGNET[k], e.bras[k].actif ? e.bras[k].v : e.coudes > 0 ? VP : null, Q[2], e.souple ? e.cote[k] : null, e.suite); if (m.libre || m.part < 1) qmul(Q3, Q[ie + 1], m.dir); tordre(S, z, ie, m.libre ? Q3 : m.part < 1 ? qmel(Q3, Q3, QMAIN[k], m.part) : QMAIN[k]);
      suit(S, z, ic); qmel(Q3, Q[0], e.pieds[k].q, 0.5); membre(S, z, ic, CHEVILLE[k], e.cuisse[k].actif ? e.cuisse[k].v : null, Q3, e.souple ? e.cote[2 + k] : null, e.suite); tordre(S, z, ic, e.pieds[k].q);
    }
    qcop(QI, e.regard); qinv(Q1, Q[2]); qmul(Q1, Q1, QI); if (Q1[3] < 0) { Q1[0] = -Q1[0]; Q1[1] = -Q1[1]; Q1[2] = -Q1[2]; Q1[3] = -Q1[3]; }
    if (2 * acos(borne(Q1[3], -1, 1)) > COU) { unit(V1, Q1); qaxe(Q2, V1[0], V1[1], V1[2], COU); qmul(QI, Q[2], Q2); }                                                    /* la tête garde le regard, à 65° du buste au plus ; le cou fait la moitié du chemin */
    suit(S, z, 3, qmel(Q3, Q[2], QI, 0.5)); suit(S, z, 4, QI); if (S.sac >= 0) suit(S, z, S.sac);
    return z;
  }

  /* du siège au bassin : v.pilote → e.decale, e.tangage, e.roulis, e.lacet, e.coudes. Debout, c’est la position d’attaque : bassin en arrière, buste plongé, coudes sortis, genoux pliés (plus couché que la règle d’outils/quad/pilote.py, où il se tenait au garde-à-vous) */
  function posture(e, avant, cote, debout, appui) {
    var a = borne(avant, -1, 1), c = borne(cote, -1, 1), d = borne(debout, 0, 1), f = max(a, 0), r = max(-a, 0), m = abs(c);
    e.decale[0] = 0.15 * c * (1 - 0.2 * f); e.decale[1] = max(-0.03, 0.17 * d + (0.10 * f + 0.03 * m) * (1 - 0.6 * d) + appui); e.decale[2] = -0.15 * f * (1 - 0.3 * d) + 0.20 * r * (1 - 0.5 * d) + 0.13 * d;
    e.tangage = RAD * (35 * d + 18 * f * (1 - 0.6 * d) + 2 * r + 2 * m * (1 - 0.5 * f)); e.roulis = RAD * 15 * c * (1 - 0.3 * f); e.lacet = RAD * -10 * c; e.coudes = max(d, 0.5 * f);
    return e;
  }

  /* les os d’une pose, pour le nuanceur : sommet = Σ poids · (R · x + d), douze nombres par os */
  function ecrireOs(S, z, F) {
    var i, j, q, x, y, w, k, t, o;
    for (i = 0, j = 0; i < S.n; i++, j += 12) {
      o = 4 * i; q = z.q; x = q[o]; y = q[o + 1]; k = q[o + 2]; w = q[o + 3]; t = S.T0[i]; o = 3 * i;
      F[j] = 1 - 2 * (y * y + k * k); F[j + 1] = 2 * (x * y - k * w); F[j + 2] = 2 * (x * k + y * w); F[j + 4] = 2 * (x * y + k * w); F[j + 5] = 1 - 2 * (x * x + k * k); F[j + 6] = 2 * (y * k - x * w);
      F[j + 8] = 2 * (x * k - y * w); F[j + 9] = 2 * (y * k + x * w); F[j + 10] = 1 - 2 * (x * x + y * y);
      F[j + 3] = z.t[o] - (F[j] * t[0] + F[j + 1] * t[1] + F[j + 2] * t[2]); F[j + 7] = z.t[o + 1] - (F[j + 4] * t[0] + F[j + 5] * t[1] + F[j + 6] * t[2]); F[j + 11] = z.t[o + 2] - (F[j + 8] * t[0] + F[j + 9] * t[1] + F[j + 10] * t[2]);
    }
  }

  /* ================================================================== 4. géométrie : un paquet, une seule maille */
  /*
   * Modèle proche et modèle de loin dans les mêmes tableaux, l’un derrière l’autre : la plage d’indices choisit. Vingt octets par sommet pour une machine, vingt-quatre pour un pilote.
   *   aqP  u16 ×4   place dans la boîte ; w : machine, part de gomme (0 au talon du pneu, 1 au sommet des crampons), ou 1 : la chaîne ; pilote, exposition à la boue
   *   aqA  u8 ×4    normale (octaèdre), puis machine : pièce, lampe + 4 × matière ; pilote : matière (0 dur ou gant, 2 tissu, 3 sangle ; 255 − matière sur la livrée), métal
   *   aqB  u8 ×4    machine : livrée, métal, exposition à la boue, roue (0 aucune, 1 à 4)          aqO, aqW  u8 ×4   pilote : os et poids
   */
  function exposer(meta, mec, pos, nor, piece, W) {            /* où les roues envoient-elles leur boue ? 0..1, au repos */
    var k, w = 1, dx, dy, dz, r, e, l, f, a, c;
    for (k = 0; k < 4; k++) {
      if (mec.roues[k] < 0) continue; c = 3 * mec.roues[k]; dx = pos[0] - mec.piv[c]; dy = pos[1] - mec.piv[c + 1]; dz = pos[2] - mec.piv[c + 2];
      if (piece === mec.roues[k]) { r = sqrt(dy * dy + dz * dz); return melange(0.45, 1, lisse(W.talon, W.rayon * 0.8, r)); }
      r = sqrt(dy * dy + dz * dz) || 1; e = max(0, r - W.rayon); l = max(0, abs(dx) - W.large);
      f = -(nor[1] * dy + nor[2] * dz) / r; f = 0.18 + 0.82 * borne(f * 1.4 + 0.25, 0, 1);                                    /* tourné vers la roue */
      a = exp(-e / 0.22) * exp(-l / 0.16) * f;                                                                             /* autour du pneu : garde-boue, triangles, moyeu */
      if (dz > 0) a = max(a, 0.75 * exp(-l / 0.2) * exp(-pow2((dz - 0.45) / 0.5)) * exp(-pow2((dy - 0.12) / 0.42)) * (0.35 + 0.65 * borne(-nor[2] * 1.3 + 0.3, 0, 1)));  /* ce qu’elle jette derrière elle */
      w *= 1 - borne(a, 0, 1);
    }
    a = lisse(0.85, 0.25, pos[1]) * (0.45 + 0.35 * borne(0.4 - nor[1], 0, 1)); return 1 - w * (1 - a);
  }
  function pow2(x) { return x * x; }
  function exposerPilote(pos, nor) {                           /* bottes et tibias d’abord, puis le dos, que les roues arrière arrosent */
    var a = lisse(0.05, -0.45, pos[1]), d = borne(nor[2], 0, 1) * lisse(0.75, 0.1, pos[1]); return borne(0.10 + 0.75 * a + 0.42 * d, 0, 1);
  }

  /* les lampes, d’après la maille : une par côté et par pièce ; un feu rouge d’un seul tenant, au milieu, n’en fait qu’une (trois halos superposés rosissaient la croupe en plein jour). Milieu, direction, demi-taille */
  function lampe(L, genre, piece, po, no) {
    var b = genre === 2 ? 0.10 : 0.05, k = genre + (po[0] < -b ? 'G' : po[0] > b ? 'D' : 'C') + piece + (po[2] < 0 ? 'v' : 'r'), q = L[k] = L[k] || { genre: genre, piece: piece, n: 0, c: f64(3), d: f64(3), bas: [9, 9, 9], haut: [-9, -9, -9] }, i;
    q.n++; for (i = 0; i < 3; i++) { q.c[i] += po[i]; q.d[i] += no[i]; q.bas[i] = min(q.bas[i], po[i]); q.haut[i] = max(q.haut[i], po[i]); }
  }

  /*
   * Ce que le pilote porte en plus de son modèle, dans la même maille. Ses gants : le paquet n’a que le droit, dans deux finesses ; le gauche est son reflet. Sur un quad, le pouce droit est derrière la palette des gaz et l’index se pose sur le levier de frein : ses trois phalanges suivent trois os de plus, et ce pouce-là en a un, à sa jointure.
   * Et le harnais du buggy : des rubans tendus sur le blouson assis, ramenés à la pose du modèle. Par point, x, y, z (mm) et sa place le long du tronc (0 bassin, 100 lombes, 200 thorax), dont il suit les deux os voisins ;
   * un point par bord, dix pas de bretelle, sept de ventrale, puis quatre coins de boucle. La bretelle monte du dossier, coiffe l’épaule et suit le blouson sans le quitter. C’est la moitié droite : la gauche est son reflet.
   */
  var INDEX = 20, POUCE = 26;                                  /* leurs os : 20 à 22 à gauche, 23 à 25 à droite ; le pouce aux gaz */
  var HARNAIS = [
    51, 605, 89, 200, 100, 605, 89, 200, 60, 644, 8, 200, 108, 641, 8, 200, 74, 697, -101, 200, 119, 682, -101, 200, 72, 669, -141, 200,
    108, 668, -139, 200, 56, 616, -195, 200, 111, 602, -173, 200, 59, 469, -194, 197, 108, 465, -205, 197, 56, 407, -206, 187, 102, 412, -210, 187,
    42, 338, -218, 170, 92, 349, -195, 170, 26, 241, -190, 111, 72, 244, -173, 111, 14, 213, -130, 76, 63, 216, -131, 76,
    36, 180, -102, 59, 40, 215, -147, 59, 94, 177, -102, 80, 110, 213, -142, 80, 152, 177, -86, 97, 185, 213, -118, 97, 196, 171, -70, 102,
    212, 215, -77, 102, 220, 171, -29, 104, 214, 219, -17, 104, 215, 157, 80, 98, 215, 202, 93, 98, 211, 108, 178, 77, 200, 146, 199, 77,
    31, 189, -94, 60, 31, 230, -136, 60, 26, 199, -116, 60, 26, 231, -149, 60];
  var DUR = 0, TISSU = 2, SANGLE = 3;                          /* la matière d’un sommet du pilote ; DUR : casque, bottes, boucles, gants */
  function accessoires(p, mec) {                               /* → V : sommets [place, normale, premier os, part du second, u, v, matière, métal, second os] ; triangles des gants (de près, puis en plus simple ; les mêmes, le pouce droit aux gaz), du harnais */
    var V = [], D = [[], [], [], []], H = [], T = H, G = p.meta.gants, N = p.osG.length, M = G.pouce, A = p.meta.boite, k, i, j, a, b, c, l, q, o = 0, n = f64(3), t = f64(3), w = f64(3), NUL = f64(3), DP = unit(f64(3), vmoins(f64(3), G.gaz.bout, G.gaz.tete));
    function mettre(p, os, part, u, v, mat, met, second) { V.push([p[0], p[1], p[2], n[0], n[1], n[2], os, part, u, v, mat, met, second || os + 1]); return V.length - 1; }
    function tri(a, b, c) { var A = V[a], B = V[b], C = V[c]; vmoins(t, B, A); vmoins(w, C, A); vect(t, t, w); if (t[0] * (A[3] + B[3] + C[3]) + t[1] * (A[4] + B[4] + C[4]) + t[2] * (A[5] + B[5] + C[5]) < 0) T.push(a, c, b); else T.push(a, b, c); }
    function carre(a, b, c, d) { tri(a, b, c); tri(a, c, d); }
    /* un sommet de gant : sa place sur la chaîne avant-bras, main, trois phalanges, en soixante-troisièmes. Les M derniers sont ceux du pouce : k vaut 0 pour la main gauche, 1 pour la droite, 2 pour le pouce droit aux gaz. Livrée 1 : l’ourlet de la manche, taillé à part pour chaque bras */
    for (k = 0; k < 3; k++) for (i = k > 1 ? N - M : 0; i < N; i++) {
      q = k > 1 ? 'P' : 'G'; l = k > 1 ? M : N; j = i - (k > 1 ? N - M : 0); if (!k && p.livG[i] === 1) { q = 'O'; l = p.posO.length / 3; j = o++; } for (a = 0; a < 3; a++) w[a] = A[0][a] + (A[1][a] - A[0][a]) * p['pos' + q][j + a * l] / 65535;
      a = (p['nor' + q][j] - 128) / 127; b = (p['nor' + q][j + l] - 128) / 127; n[2] = 1 - abs(a) - abs(b); c = max(-n[2], 0); n[0] = a + (a >= 0 ? -c : c); n[1] = b + (b >= 0 ? -c : c); if (!k) { w[0] = -w[0]; n[0] = -n[0]; }
      c = p.osG[i] / 63; b = min(floor(c), 3); q = INDEX + (k ? 1 : -2); l = k ? mec.rang.mainD : mec.rang.mainG; a = k > 1 && c === 1 ? lisse(-0.010, 0.014, scal(vmoins(t, w, G.gaz.tete), DP)) : 0;
      mettre(w, b > 1 ? q + b : l + b - 1, a || c - b, p.uvG[i] / 65535, p.uvG[i + N] / 65535, p.livG[i] > 1 ? 255 - DUR : p.livG[i] ? TISSU : DUR, 0, a ? POUCE : b === 1 ? q + 2 : 0);
    }
    for (i = 0; i < p.ixG.length; i += 3) {
      q = i < 3 * G.triangles[0] ? 0 : 1; a = p.ixG[i]; b = p.ixG[i + 1]; c = p.ixG[i + 2]; for (k = q; k < 4; k += 2) { l = k > 1 ? M : 0; D[k].push(a, c, b, N + a + (a < N - M ? 0 : l), N + b + (b < N - M ? 0 : l), N + c + (c < N - M ? 0 : l)); }
    }
    function bord(i, s) { return [s * HARNAIS[4 * i] / 1000, HARNAIS[4 * i + 1] / 1000, HARNAIS[4 * i + 2] / 1000]; }
    function milieu(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; }
    function ruban(c, d, s, y, z) {                            /* d pas à partir du point c ; (y, z) : le milieu du corps, que son envers regarde. u : sa longueur en doubles mètres ; v : d’un bord à l’autre */
      var A = [], B = [], M = [], i, k, l = 0, f, a; for (i = 0; i < d; i++) { A.push(bord(c + 2 * i, s)); B.push(bord(c + 2 * i + 1, s)); M.push(milieu(A[i], B[i])); }
      for (i = 0; i < d; i++) {
        if (i) { vmoins(t, M[i], M[i - 1]); l += norme(t); } vmoins(t, M[min(i + 1, d - 1)], M[max(i - 1, 0)]); vmoins(w, B[i], A[i]); vect(n, t, w); unit(n, n); if (n[0] * M[i][0] + n[1] * (M[i][1] - y) + n[2] * (M[i][2] - z) < 0) vmoins(n, NUL, n);
        f = HARNAIS[4 * (c + 2 * i) + 3] / 100; k = min(floor(f), 1); mettre(A[i], k, f - k, l / 2, 0, SANGLE, 0); a = mettre(B[i], k, f - k, l / 2, 1, SANGLE, 0); if (i) carre(a - 3, a - 2, a, a - 1);
      }
    }
    for (i = -1; i < 2; i += 2) { ruban(0, 10, i, 0.45, -0.06); ruban(20, 7, i, 0.20, 0); }
    [[4, 5, 7, 6], [1, 5, 7, 3], [0, 4, 6, 2], [2, 3, 7, 6], [0, 1, 5, 4]].forEach(function (f, i) {                          /* la boucle : sa face, où est le bouton, et quatre tranches */
      var c = f.map(function (j) { return bord(34 + (j >> 1), j & 1 ? 1 : -1); }), k = HARNAIS[4 * 34 + 3] / 100, a; vmoins(t, c[1], c[0]); vmoins(w, c[3], c[0]); vect(n, t, w); unit(n, n);
      a = milieu(milieu(c[0], c[2]), milieu(c[1], c[3])); vmoins(t, a, milieu(milieu(bord(34, 1), bord(37, 1)), milieu(bord(34, -1), bord(37, -1)))); if (scal(t, n) < 0) vmoins(n, NUL, n);
      a = c.map(function (p, j) { return mettre(p, 0, k, i ? 0 : j === 1 || j === 2 ? 1 : 0, i ? 0 : j > 1 ? 1 : 0, SANGLE, 200); }); carre(a[0], a[1], a[2], a[3]);
    });
    return { V: V, gants: D, harnais: H };
  }

  function mailler(THREE, p, pilote, mec) {
    var M = p.meta, a = M.boite[0], b = M.boite[1], n0 = p.liv.length, n1 = p.livL.length, plus = pilote ? accessoires(p, mec) : null, n = n0 + n1 + (plus ? plus.V.length : 0), P = new Uint16Array(4 * n), A = new Uint8Array(4 * n), B = pilote ? null : new Uint8Array(4 * n), U = new Uint16Array(2 * n), O = pilote ? new Uint8Array(4 * n) : null, W = pilote ? new Uint8Array(4 * n) : null;
    var s, S, i, j, k, m, x, y, z, q, po = f64(3), no = f64(3), G = { rayon: 0.33, talon: 0.16, large: 0.14, rayons: f64(4), larges: f64(4), barre: f64(3) }, os, c, r, lots, I, E = M.ecran, ec, h, o = 0, feux = {}, vide = null;
    function lire(S, i, m) {
      for (k = 0; k < 3; k++) po[k] = a[k] + (b[k] - a[k]) * p['pos' + S][i + k * m] / 65535;
      x = (p['nor' + S][i] - 128) / 127; y = (p['nor' + S][i + m] - 128) / 127; z = 1 - abs(x) - abs(y); q = max(-z, 0); no[0] = x + (x >= 0 ? -q : q); no[1] = y + (y >= 0 ? -q : q); no[2] = z; unit(no, no);
    }
    function ranger(j) { for (k = 0; k < 3; k++) P[4 * j + k] = Math.round(65535 * borne((po[k] - a[k]) / (b[k] - a[k]), 0, 1)); }
    if (!pilote) {                                             /* les pneus se mesurent sur la maille : rayon aux crampons, demi-largeur ; le talon, sur la jante de la fiche */
      for (i = 0; i < n0; i++) { k = mec.roues.indexOf(p.os[i]); if (k < 0) continue; j = k; lire('', i, n0); k = j; c = 3 * mec.roues[k]; r = sqrt(pow2(po[1] - mec.piv[c + 1]) + pow2(po[2] - mec.piv[c + 2])); if (r > G.rayons[k]) G.rayons[k] = r; if (abs(po[0] - mec.piv[c]) > G.larges[k]) G.larges[k] = abs(po[0] - mec.piv[c]); }
      G.rayon = G.rayons[2] || G.rayon; G.large = G.larges[2] || G.large; c = GG.sim.quadPhysique && GG.sim.quadPhysique.VEHICULES && GG.sim.quadPhysique.VEHICULES[M.id]; G.talon = c && c.jante ? c.jante / 2 + 0.004 : G.rayon * 0.5; G.quatre = !c || c.motrices !== '2';
    }
    if (!pilote && mec.rang.chaine !== undefined) for (G.chaine = [1, 0], i = 0; i < n0; i++) if (p.os[i] === mec.rang.chaine) { G.chaine[0] = min(G.chaine[0], p.uv[i] / 65535); G.chaine[1] = max(G.chaine[1], p.uv[i] / 65535); }      /* sa bande, d’un bout à l’autre de la planche */
    if (!pilote) for (r = b[2] - 0.17, G.barre[1] = -9, i = 0; i < n0; i++) { if (p.os[i] !== 0) continue; lire('', i, n0); if (po[2] > r && po[1] > G.barre[1]) { G.barre[1] = po[1]; G.barre[2] = po[2]; } G.barre[0] = max(G.barre[0], po[2] > r && po[1] > G.barre[1] - 0.03 ? abs(po[0]) : 0); }      /* le bord arrière du porte-bagages : là qu’on pousse */
    for (s = 0; s < 2; s++) {
      S = s ? 'L' : ''; m = s ? n1 : n0; h = E && !pilote ? M.pieces.map(function (t) { return t.nom; }).indexOf(E.piece) : -1;
      for (i = 0; i < m; i++) {
        j = s * n0 + i; lire(S, i, m); for (k = 0; k < 3; k++) P[4 * j + k] = p['pos' + S][i + k * m];
        A[4 * j] = p['nor' + S][i]; A[4 * j + 1] = p['nor' + S][i + m]; U[2 * j] = p['uv' + S][i]; U[2 * j + 1] = p['uv' + S][i + m];
        if (pilote) {
          for (q = 0, k = 0; k < 4; k++) { O[4 * j + k] = p['os' + S][i + k * m]; W[4 * j + k] = p['poids' + S][i + k * m]; if (W[4 * j + k] > W[4 * j + q]) q = k; } os = O[4 * j + q]; c = os === mec.rang.mainG || os === mec.rang.mainD;
          q = os === mec.rang.tete || p['met' + S][i] || po[1] < -0.1 || c ? DUR : TISSU; A[4 * j + 2] = p['liv' + S][i] > 127 ? 255 - q : q; A[4 * j + 3] = p['met' + S][i] || (os === mec.rang.sac ? 40 : 0); P[4 * j + 3] = Math.round(65535 * exposerPilote(po, no)); continue;      /* le sac se dit de la même toile noire que ses sangles */
        }
        os = p['os' + S][i]; A[4 * j + 2] = os; A[4 * j + 3] = p['lum' + S][i] + 4 * (p['mat' + S] ? min(63, p['mat' + S][i]) : 0); B[4 * j] = p['liv' + S][i] > 200 ? 255 : p['liv' + S][i]; B[4 * j + 1] = p['met' + S][i]; k = mec.roues.indexOf(os); q = k;      /* peint aux six septièmes, le Grillon gardait du gris de sa planche */
        if (k >= 0) { c = 3 * mec.roues[k]; r = sqrt(pow2(po[1] - mec.piv[c + 1]) + pow2(po[2] - mec.piv[c + 2])); P[4 * j + 3] = Math.round(65535 * borne((r - G.talon) / (G.rayons[k] - G.talon), 0, 1)); B[4 * j + 3] = k + 1; } else if (os === mec.rang.chaine) P[4 * j + 3] = 65535; else if (os === mec.rang.secours && !s && p.mat[i] === 32) P[4 * j + 3] = 20000;      /* la roue de secours : de la gomme aussi */
        B[4 * j + 2] = Math.round(255 * exposer(M, mec, po, no, os, G)); if (!s && (p.lum[i] === 1 || p.lum[i] === 2)) lampe(feux, p.lum[i], os, po, no);
        if (p['lum' + S][i] === 3 && h >= 0) {                 /* l’écran a sa propre image, vivante : ses coordonnées remplacent celles de la planche */
          ec = E.droite; x = ((po[0] - E.centre[0]) * ec[0] + (po[1] - E.centre[1]) * ec[1] + (po[2] - E.centre[2]) * ec[2]) / scal(ec, ec); ec = E.haut; y = ((po[0] - E.centre[0]) * ec[0] + (po[1] - E.centre[1]) * ec[1] + (po[2] - E.centre[2]) * ec[2]) / scal(ec, ec);
          U[2 * j] = Math.round(65535 * borne(0.5 + 0.5 * x, 0, 1)); U[2 * j + 1] = Math.round(65535 * borne(0.5 - 0.5 * y, 0, 1));
        }
      }
    }
    if (plus) plus.V.forEach(function (q, i) {
      var j = n0 + n1 + i, d = abs(q[3]) + abs(q[4]) + abs(q[5]), x = q[3] / d, y = q[4] / d; vcop(po, q); ranger(j); if (q[5] < 0) { d = (1 - abs(y)) * (x < 0 ? -1 : 1); y = (1 - abs(x)) * (y < 0 ? -1 : 1); x = d; } A[4 * j] = Math.round(128 + 127 * x); A[4 * j + 1] = Math.round(128 + 127 * y); A[4 * j + 2] = q[10]; A[4 * j + 3] = q[11];
      P[4 * j + 3] = q[10] === SANGLE ? 13000 : 0; O[4 * j] = q[6]; O[4 * j + 1] = q[12]; W[4 * j + 1] = Math.round(255 * q[7]); W[4 * j] = 255 - W[4 * j + 1]; U[2 * j] = Math.round(65535 * borne(q[8], 0, 1)); U[2 * j + 1] = Math.round(65535 * q[9]);
    });
    /* le harnais de chaque siège, celui d’une machine vide : ses sangles de devant et sa boucle. Rangé au bord du lot, 1 le conducteur au début, 2 le passager à la fin : quand quelqu’un le porte, la plage dessinée ne le prend plus */
    if (!pilote && mec.volant && p.mat) for (vide = new Uint8Array(n0), s = 0; s < 2; s++) {
      c = M.reperes && M.reperes[s ? 'assiseP' : 'assise']; if (!c) continue; h = new Uint8Array(n0);
      for (i = 0; i < n0; i++) { if (p.os[i] || p.mat[i]) continue; lire('', i, n0); if (abs(po[0] - c[0]) < 0.26 && po[1] > c[1] - 0.07 && po[1] < c[1] + 0.54 && po[2] > c[2] - 0.07 && po[2] < c[2] + 0.20) h[i] = 1; }
      for (q = 1; q;) for (q = 0, i = 0; i < p.ix.length; i += 3) { x = p.ix[i]; y = p.ix[i + 1]; z = p.ix[i + 2]; if (h[x] + h[y] + h[z] > 0 && h[x] + h[y] + h[z] < 3) h[x] = h[y] = h[z] = 0, q = 1; }                          /* par morceaux entiers */
      for (i = 0; i < n0; i++) if (h[i]) vide[i] = s + 1;
    }
    /* indices : proche puis loin, chaque lot d’un seul tenant. Pilote, de près, sur un quad : gants simples, sac, casque, corps, gants fins ; dans un buggy (B) : le harnais, et pas de sac. En poursuite, dans ses yeux ou à deux pas de lui, c’est toujours une seule plage */
    /* entre les deux, pour un adversaire tout proche : la caisse de loin sur les vraies roues ; les vrais feux aussi si elle n’en a pas, sinon les siens : son bloc rouge cacherait les autres */
    var siens = !pilote && Array.prototype.indexOf.call(p.lumL, 2) >= 0; function fin(S, i) { var j = p['ix' + S][i]; return mec.roues.indexOf(p['os' + S][j]) >= 0 || !siens && p['lum' + S][j] === 2; }
    k = 0; if (!pilote) { for (i = 0; i < p.ix.length; i += 3) if (fin('', i)) k += 3; for (i = 0; i < p.ixL.length; i += 3) if (!fin('L', i)) k += 3; }
    I = pilote ? [] : new (n > 65535 ? Uint32Array : Uint16Array)(p.ix.length + p.ixL.length + k); lots = {};
    for (s = pilote ? -1 : 0; s < 2; s++) (pilote ? s < 0 ? ['gants', 'casque', 'corps', 'harnais', 'mains'] : s ? ['sac', 'corps', 'casque', 'harnais'] : ['gants', 'sac', 'casque', 'corps', 'mains'] : ['plein', 'verre']).forEach(function (nom) {
      var S = s > 0 ? 'L' : '', t = p['ix' + S], d = o, i; function suite(l) { for (i = 0; i < l.length; i++) I[o++] = n0 + n1 + l[i]; }
      (M['lots' + S] || []).forEach(function (l) { if ((l.materiau || l.nom) !== nom) return; for (i = l.debut; i < l.debut + l.n; i++) I[o++] = t[i] + (s > 0 ? n0 : 0); });
      if (nom === 'plein' && !s && vide) { c = [[], [], []]; for (i = d; i < o; i += 3) c[[1, 0, 2][vide[I[i]]]].push(I[i], I[i + 1], I[i + 2]); I.set(c[0].concat(c[1], c[2]), d); lots.sieges = [c[0].length, c[2].length]; }
      if (nom === 'gants') suite(plus.gants[s ? 1 : 3]); if (nom === 'mains') suite(plus.gants[s ? 0 : 2]); if (nom === 'harnais') suite(plus.harnais); lots[nom + (s < 0 ? 'B' : S)] = [d, o - d];
    });
    if (!pilote) { k = o; for (s = 0; s < 2; s++) { S = s ? 'L' : ''; c = p['ix' + S]; for (i = 0; i < c.length; i += 3) if (fin(S, i) !== !!s) for (j = 0; j < 3; j++) I[o++] = c[i + j] + s * n0; } lots.mi = [k, o - k]; }
    if (pilote) I = new Uint16Array(I);
    var g = new THREE.BufferGeometry(), t = new THREE.BufferAttribute(P, 4, true); g.setAttribute('position', t); g.setAttribute('aqP', t); g.setAttribute('aqA', new THREE.BufferAttribute(A, 4)); g.setAttribute('aqUv', new THREE.BufferAttribute(U, 2, true));
    if (pilote) { g.setAttribute('aqO', new THREE.BufferAttribute(O, 4)); g.setAttribute('aqW', new THREE.BufferAttribute(W, 4, true)); } else g.setAttribute('aqB', new THREE.BufferAttribute(B, 4));
    g.setIndex(new THREE.BufferAttribute(I, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.7, 0), 2.2); g.boundingBox = new THREE.Box3(new THREE.Vector3(a[0], a[1], a[2]), new THREE.Vector3(b[0], b[1], b[2]));
    return { geo: g, lots: lots, plus: plus ? [(plus.gants[0].length + plus.harnais.length) / 3, plus.harnais.length / 3] : [0, 0], pneus: G, feux: feux, octets: P.byteLength + A.byteLength + U.byteLength + I.byteLength + (B ? B.byteLength : O.byteLength + W.byteLength) };
  }

  /*
   * Ce que dessine l’ombre propre : la tôle, ses sommets réunis par grappes de g mètres au sein d’une même pièce (d, n : la plage d’indices), et les roues du modèle de loin, dont les crampons ne portent pas d’ombre qu’on lise.
   * Moins de la moitié des triangles, la même ombre : sur les trois modèles, un centième de la caisse éclairée s’y trompe d’un point ou deux. Les sommets restent ceux du modèle : seule la liste d’indices est à elle.
   */
  function ombrable(THREE, R, pilote, d, n, g) {
    var G = R.maille, a = G.geo.attributes, P = a.position.array, A = a.aqA.array, O = pilote ? a.aqO.array : null, W = pilote ? a.aqW.array : a.aqB.array, I = G.geo.index.array, b = R.meta.boite, V = new Int32Array(P.length / 4).fill(-1), T = new Map(), vus = new Set(), S = [], i, x, y, z, t, k, q;
    if (G.ombres && G.ombres[d]) return G.ombres[d];
    function grappe(i) {
      var j = 4 * i, o = 0, k; if (V[i] >= 0) return V[i];
      if (pilote) { for (k = 1; k < 4; k++) if (W[j + k] > W[j + o]) o = k; o = O[j + o]; } else o = A[j + 2];
      for (k = 0; k < 3; k++) o = o * 512 + floor((b[1][k] - b[0][k]) * P[j + k] / 65535 / g);
      k = T.get(o); if (k === undefined) T.set(o, k = i); return V[i] = k;
    }
    for (i = d; i < d + n; i += 3) {
      if (!pilote && W[4 * I[i] + 3]) continue;
      x = grappe(I[i]); y = grappe(I[i + 1]); z = grappe(I[i + 2]); if (x === y || y === z || x === z) continue;
      t = min(x, y, z); k = max(x, y, z); t = (t * 65536 + (x + y + z - t - k)) * 65536 + k; if (vus.has(t)) continue; vus.add(t); S.push(x, y, z);
    }
    if (!pilote) for (t = G.lots.pleinL, i = t[0]; i < t[0] + t[1]; i += 3) if (W[4 * I[i] + 3]) S.push(I[i], I[i + 1], I[i + 2]);
    q = new THREE.BufferGeometry(); for (k in a) q.setAttribute(k, a[k]); q.setIndex(new THREE.BufferAttribute(new I.constructor(S), 1));
    q.userData.rendre = function () { var k; for (k in q.attributes) q.deleteAttribute(k); q.dispose(); };      /* ses sommets sont ceux du modèle : les rendre avec elle les lui ôterait */
    G.ombres = G.ombres || {}; G.ombres[d] = q; return q;
  }

  /* ================================================================== 5. images */
  function toile(THREE, geo, mat) { var m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; return m; }
  /* la planche grise des quatre quarts → une image RVBA (normale x, normale y, occlusion, rugosité) avec ses réductions ; la planche est rendue aussitôt */
  function assembler(THREE, renderer, image, reduit) {
    var cote = image.width / 2 / reduit, t = new THREE.Texture(image), cible, geo, mat, avant = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), niv = renderer.getActiveMipmapLevel(), efface = renderer.autoClear;
    t.format = THREE.RedFormat; t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.NoColorSpace; t.unpackAlignment = 1; t.needsUpdate = true;
    cible = new THREE.WebGLRenderTarget(cote, cote, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, stencilBuffer: false, anisotropy: min(4, renderer.capabilities.getMaxAnisotropy()) });
    geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: t }, k: { value: reduit } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      vertexShader: 'in vec3 position; void main() { gl_Position = vec4( position, 1.0 ); }',
      fragmentShader: 'precision highp float; precision highp int; uniform sampler2D t; uniform int k; out vec4 c;\nvoid main() { ivec2 n = textureSize( t, 0 ) / 2, q = ivec2( gl_FragCoord.xy ) * k; vec4 s = vec4( 0.0 );\n  for ( int j = 0; j < k; j ++ ) for ( int i = 0; i < k; i ++ ) { ivec2 p = q + ivec2( i, j ); s += vec4( texelFetch( t, p, 0 ).r, texelFetch( t, p + ivec2( n.x, 0 ), 0 ).r, texelFetch( t, p + ivec2( 0, n.y ), 0 ).r, texelFetch( t, p + n, 0 ).r ); }\n  c = s / float( k * k ); }' });
    renderer.autoClear = false; renderer.setRenderTarget(cible); renderer.render(toile(THREE, geo, mat), new THREE.Camera()); renderer.setRenderTarget(avant, face, niv); renderer.autoClear = efface;
    t.dispose(); geo.dispose(); mat.dispose(); if (image.close) image.close();
    return cible;
  }
  function reductions(l, h, parPoint) { var n = 0; while (l > 1 || h > 1) { n += l * h; l = max(1, l >> 1); h = max(1, h >> 1); } return (n + 1) * parPoint; }

  /*
   * ---- images serrées par la carte graphique elle-même, au chargement : la couleur en ETC2, le relief en deux couches d’EAC à deux canaux (normale | creux, rugosité). Toutes les puces d’iPhone les
   * lisent. Un modèle tient alors en trois mégaoctets et demi au lieu de onze, sans rien télécharger de plus et sans que le fil principal y passe du temps. On relit ensuite l’image serrée à côté de
   * l’originale : au moindre écart, ou si la machine ne les connaît pas, on garde les octets ordinaires. Écriture : norme OpenGL ES 3.0, annexe C.
   */
  var SERRE_TETE = 'precision highp float; precision highp int; precision highp sampler2D;\nuniform sampler2D t; uniform ivec4 z; out uvec4 o;\n' +
    'uint be( uint x ) { return x >> 24 | ( x >> 8 & 0xff00u ) | ( x << 8 & 0xff0000u ) | x << 24; }\n';
  /* deux moitiés, chacune une couleur et huit pas de clarté ; ou un plan, pour les dégradés */
  var SERRE_COULEUR = SERRE_TETE + [
    'const ivec2 PAS[ 8 ] = ivec2[ 8 ]( ivec2( 2, 8 ), ivec2( 5, 17 ), ivec2( 9, 29 ), ivec2( 13, 42 ), ivec2( 18, 60 ), ivec2( 24, 80 ), ivec2( 33, 106 ), ivec2( 47, 183 ) );', 'vec3 P[ 16 ];',
    'vec3 pas( vec3 c, vec3 p, vec2 a ) { float d = dot( p - c, vec3( 1.0 / 3.0 ) ), k = abs( d ) < 0.5 * ( a.x + a.y ) ? a.x : a.y; return clamp( c + ( d < 0.0 ? - k : k ), 0.0, 255.0 ); }',
    'int moitie( int f, int i ) { return f == 0 ? i >> 3 : ( i & 3 ) >> 1; }',
    'uvec2 bloc( ivec2 b ) {', '  ivec2 n = textureSize( t, z.x ) - 1; vec3 m = vec3( 0.0 ), gx = m, gy = m;',
    '  for ( int i = 0; i < 16; i ++ ) { vec3 c = texelFetch( t, min( b * 4 + ivec2( i >> 2, i & 3 ), n ), z.x ).rgb; c = mix( 1.055 * pow( max( c, 1e-5 ), vec3( 1.0 / 2.4 ) ) - 0.055, c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) ); P[ i ] = c * 255.0; m += c * 15.9375; gx += c * 12.75 * ( float( i >> 2 ) - 1.5 ); gy += c * 12.75 * ( float( i & 3 ) - 1.5 ); }',
    '  float pire = 1e18; uvec2 r = uvec2( 0u ); ivec3 q0, q1; vec3 c0, c1; int f0 = 0, t0 = 0, t1 = 0; bool diff = true;',
    '  for ( int f = 0; f < 2; f ++ ) {', '    vec3 a0 = vec3( 0.0 ), a1 = a0, d0, d1; for ( int i = 0; i < 16; i ++ ) if ( moitie( f, i ) == 0 ) a0 += P[ i ] / 8.0; else a1 += P[ i ] / 8.0;',
    '    ivec3 u = ivec3( a0 * 31.0 / 255.0 + 0.5 ), v = ivec3( a1 * 31.0 / 255.0 + 0.5 ), e = v - u; bool d = all( greaterThanEqual( e, ivec3( - 4 ) ) ) && all( lessThanEqual( e, ivec3( 3 ) ) );',
    '    if ( d ) { d0 = vec3( u << 3 | u >> 2 ); d1 = vec3( v << 3 | v >> 2 ); } else { u = ivec3( a0 / 17.0 + 0.5 ); v = ivec3( a1 / 17.0 + 0.5 ); d0 = vec3( u * 17 ); d1 = vec3( v * 17 ); }',
    '    vec2 mieux = vec2( 1e18 ); ivec2 k = ivec2( 0 ); for ( int j = 0; j < 8; j ++ ) { vec2 s = vec2( 0.0 ); for ( int i = 0; i < 16; i ++ ) { int h = moitie( f, i ); vec3 x = pas( h == 0 ? d0 : d1, P[ i ], vec2( PAS[ j ] ) ) - P[ i ]; if ( h == 0 ) s.x += dot( x, x ); else s.y += dot( x, x ); } if ( s.x < mieux.x ) { mieux.x = s.x; k.x = j; } if ( s.y < mieux.y ) { mieux.y = s.y; k.y = j; } }',
    '    if ( mieux.x + mieux.y < pire ) { pire = mieux.x + mieux.y; f0 = f; t0 = k.x; t1 = k.y; diff = d; q0 = u; q1 = v; c0 = d0; c1 = d1; }', '  }',
    '  uvec3 a = uvec3( q0 ), b1 = uvec3( q1 ); if ( diff ) { b1 = uvec3( ( q1 - q0 ) & 7 ); r.x = a.r << 27 | b1.r << 24 | a.g << 19 | b1.g << 16 | a.b << 11 | b1.b << 8 | 2u; } else r.x = a.r << 28 | b1.r << 24 | a.g << 20 | b1.g << 16 | a.b << 12 | b1.b << 8;',
    '  r.x |= uint( t0 ) << 5 | uint( t1 ) << 2 | uint( f0 );',
    '  for ( int i = 0; i < 16; i ++ ) { bool h = moitie( f0, i ) == 0; ivec2 p = PAS[ h ? t0 : t1 ]; float d = dot( P[ i ] - ( h ? c0 : c1 ), vec3( 1.0 / 3.0 ) ); if ( d < 0.0 ) r.y |= 1u << ( 16 + i ); if ( abs( d ) >= 0.5 * float( p.x + p.y ) ) r.y |= 1u << i; }',
    /* le plan : une couleur au coin, une à droite, une en bas (6, 7 et 6 bits) */
    '  vec3 N = vec3( 63.0, 127.0, 63.0 ) / 255.0, L = N * 255.0; ivec3 O = ivec3( clamp( ( m - 1.5 * ( gx + gy ) ) * N + 0.5, vec3( 0.0 ), L ) ), H = ivec3( clamp( ( m + 2.5 * gx - 1.5 * gy ) * N + 0.5, vec3( 0.0 ), L ) ), V = ivec3( clamp( ( m - 1.5 * gx + 2.5 * gy ) * N + 0.5, vec3( 0.0 ), L ) ), g = ivec3( 2, 1, 2 ), h = ivec3( 4, 6, 4 );',
    '  vec3 o8 = vec3( O << g | O >> h ), h8 = vec3( H << g | H >> h ), v8 = vec3( V << g | V >> h ); float e = 0.0; for ( int i = 0; i < 16; i ++ ) { vec3 x = clamp( floor( ( float( i >> 2 ) * ( h8 - o8 ) + float( i & 3 ) * ( v8 - o8 ) + 4.0 * o8 + 2.0 ) * 0.25 ), 0.0, 255.0 ) - P[ i ]; e += dot( x, x ); }',
    '  if ( e < pire ) { uvec3 A = uvec3( O ), B = uvec3( H ), C = uvec3( V ); uint b2 = A.b >> 3 & 3u, b3 = A.b & 7u, x = b3 >> 1;',
    '    r.x = ( A.r >> 1 & 1u ) << 31 | A.r << 25 | ( A.g >> 6 ) << 24 | ( A.g >> 1 & 1u ) << 23 | ( A.g & 63u ) << 17 | ( A.b >> 5 ) << 16 | ( b2 + x >= 4u ? 7u << 13 : 1u << 10 ) | b2 << 11 | b3 << 7 | ( B.r >> 1 ) << 2 | 2u | ( B.r & 1u );',
    '    r.y = B.g << 25 | B.b << 19 | C.r << 13 | C.g << 6 | C.b; }', '  return uvec2( be( r.x ), be( r.y ) );', '}',
    'void main() { ivec2 b = ivec2( gl_FragCoord.xy ) - ivec2( 0, z.y ); o = uvec4( bloc( ivec2( b.x * 2, b.y ) ), bloc( ivec2( b.x * 2 + 1, b.y ) ) ); }'].join('\n');
  /* un canal : une base, un pas, une table de huit écarts */
  var SERRE_RELIEF = SERRE_TETE + [
    'const ivec4 A[ 16 ] = ivec4[ 16 ]( ivec4( 3, 6, 9, 15 ), ivec4( 3, 7, 10, 13 ), ivec4( 2, 5, 8, 13 ), ivec4( 2, 4, 6, 13 ), ivec4( 3, 6, 8, 12 ), ivec4( 3, 7, 9, 11 ), ivec4( 4, 7, 8, 11 ), ivec4( 3, 5, 8, 11 ), ivec4( 2, 6, 8, 10 ), ivec4( 2, 5, 8, 10 ), ivec4( 2, 4, 8, 10 ), ivec4( 2, 5, 7, 10 ), ivec4( 3, 4, 7, 10 ), ivec4( 1, 2, 3, 10 ), ivec4( 4, 6, 8, 9 ), ivec4( 3, 5, 7, 9 ) );', 'vec2 P[ 16 ];',
    /* les écarts positifs d’une table sont ses négatifs, moins un */
    'int rang( float d, vec4 a ) { bool s = d < - 0.5; a = s ? a : a - 1.0; d = abs( d ); int k = d < 0.5 * ( a.x + a.y ) ? 0 : d < 0.5 * ( a.y + a.z ) ? 1 : d < 0.5 * ( a.z + a.w ) ? 2 : 3; return s ? k : k + 4; }',
    'float ecart( int k, vec4 a ) { return k < 4 ? - a[ k ] : a[ k - 4 ] - 1.0; }',
    'uvec2 canal( int c ) {', '  float a = 1e9, b = - 1e9, pire = 1e18; for ( int i = 0; i < 16; i ++ ) { a = min( a, P[ i ][ c ] ); b = max( b, P[ i ][ c ] ); }', '  float base = clamp( floor( 0.5 * ( a + b ) + 0.5 ), 0.0, 255.0 ), pas = 1.0; int table = 13;',
    '  if ( b - a > 0.6 ) for ( int k = 0; k < 16; k ++ ) { vec4 q = vec4( A[ k ] ); float p = clamp( floor( ( b - a ) / ( 2.0 * q.w - 1.0 ) + 0.5 ), 1.0, 15.0 ), s = clamp( floor( 0.5 * ( a + b + p ) + 0.5 ), 0.0, 255.0 ), e = 0.0; for ( int i = 0; i < 16 && e < pire; i ++ ) { float d = P[ i ][ c ] - s, x = ecart( rang( d / p, q ), q ) * p - d; e += x * x; } if ( e < pire ) { pire = e; base = s; pas = p; table = k; } }',
    '  uvec2 r = uvec2( uint( base ) << 24 | uint( pas ) << 20 | uint( table ) << 16, 0u ); vec4 q = vec4( A[ table ] );',
    '  for ( int i = 0; i < 16; i ++ ) { uint k = uint( rang( ( P[ i ][ c ] - base ) / pas, q ) ); int s = 45 - 3 * i; if ( s >= 32 ) r.x |= k << ( s - 32 ); else { r.y |= k << s; if ( s > 29 ) r.x |= k >> ( 32 - s ); } }', '  return uvec2( be( r.x ), be( r.y ) );', '}',
    'void main() { ivec2 b = ivec2( gl_FragCoord.xy ) - ivec2( 0, z.y ), n = textureSize( t, z.x ) - 1; for ( int i = 0; i < 16; i ++ ) { vec4 v = texelFetch( t, min( b * 4 + ivec2( i >> 2, i & 3 ), n ), z.x ); P[ i ] = ( z.z == 0 ? v.xy : v.zw ) * 255.875 - 0.5; } o = uvec4( canal( 0 ), canal( 1 ) ); }'].join('\n');
  /* les deux nuanceurs du serrage, compilés une fois pour toutes les machines ; ils partent avec la dernière */
  function encre(THREE, V, genre) {
    var i = genre ? 1 : 0; if (!V.encres) V.encres = [null, null];
    return V.encres[i] || (V.encres[i] = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: null }, z: { value: new THREE.Vector4() } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: 'in vec3 position; void main() { gl_Position = vec4( position, 1.0 ); }', fragmentShader: genre ? SERRE_RELIEF : SERRE_COULEUR }));
  }
  /* un rendu sans carte graphique (navigateur d’essai) : il n’y a rien à y gagner, et douze secondes à y perdre */
  function logicielle(gl) { var x = gl.getExtension('WEBGL_debug_renderer_info'); return !!x && /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL))); }
  /* une image déjà sur la carte (l, h : sa taille) → ses niveaux, blocs prêts à lui être rendus. genre : 0 couleur, 1 et 2 les deux couches du relief */
  function blocs(THREE, renderer, V, texture, l, h, genre, force) {
    var gl = renderer.getContext(), N = [], W, H = 0, k = 0, w = l, x = h, bl, bh, cible, geo, mat = encre(THREE, V, genre), lu, octets, S = [], pasB = genre ? 16 : 8, u = mat.uniforms, cam = new THREE.Camera(), q, j, n; u.t.value = texture;
    for (;;) { bl = Math.ceil(w / 4); bh = Math.ceil(x / 4); N.push({ width: w, height: x, bl: bl, bh: bh, y: H, tl: genre ? bl : Math.ceil(bl / 2) }); H += bh; if (w <= 1 && x <= 1) break; w = max(1, w >> 1); x = max(1, x >> 1); } W = N[0].tl;
    cible = new THREE.WebGLRenderTarget(W, H, { format: THREE.RGBAIntegerFormat, type: THREE.UnsignedIntType, internalFormat: 'RGBA32UI', minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: false, stencilBuffer: false });
    geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    q = toile(THREE, geo, mat);
    function niveau(k) { cible.viewport.set(0, N[k].y, N[k].tl, N[k].bh); renderer.setRenderTarget(cible); u.z.value.set(k, N[k].y, genre - 1, 0); renderer.render(q, cam); }
    try {
      lu = new Uint32Array(4); niveau(N.length - 1); gl.readPixels(0, 0, 1, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, lu); x = montre(); k = min(2, N.length - 1); niveau(k); gl.readPixels(0, N[k].y, 1, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, lu);
      if (!force && montre() - x > LENT_) return null;                                                                      /* le seizième du travail prend déjà trop de temps : cette carte n’est pas faite pour cela */
      for (k = 0; k < N.length; k++) niveau(k);
      lu = new Uint32Array(4 * W * H); gl.readPixels(0, 0, W, H, gl.RGBA_INTEGER, gl.UNSIGNED_INT, lu); octets = new Uint8Array(lu.buffer);
      for (k = 0; k < N.length; k++) { n = N[k]; x = new Uint8Array(n.bl * n.bh * pasB); for (j = 0; j < n.bh; j++) x.set(octets.subarray(16 * W * (n.y + j), 16 * W * (n.y + j) + n.bl * pasB), j * n.bl * pasB); S.push({ data: x, width: n.width, height: n.height }); }
    } finally { cible.dispose(); geo.dispose(); u.t.value = null; }
    return S;
  }
  /* → {coul, relief, octets, rendre()}, ou null si la carte ne sait pas, ou si ce qu’elle relit n’est pas ce qu’on lui a donné. coul et relief : les images ordinaires, réductions comprises */
  var LENT_ = 35; function montre() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }
  function serrer(THREE, renderer, V, coul, cl, ch, relief, cr, force) {
    var gl = renderer.getContext(), x = renderer.capabilities.isWebGL2 ? gl.getExtension('WEBGL_compressed_texture_etc') : null, avant = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), niv = renderer.getActiveMipmapLevel(), efface = renderer.autoClear, A = gl.TEXTURE_2D_ARRAY, a, c = null, g = null, r = null, N, k, j, n = 0, S = { coul: null, relief: null, octets: 0, rendre: function () { if (c) c.dispose(); if (g) gl.deleteTexture(g); c = g = null; } };
    if (!x || THREE.RGB_ETC2_Format === undefined || (!force && logicielle(gl))) return null;
    try {
      renderer.autoClear = false; N = blocs(THREE, renderer, V, coul, cl, ch, 0, force); if (!N) { renderer.setRenderTarget(avant, face, niv); renderer.autoClear = efface; return null; } N.forEach(function (q) { n += q.data.length; });
      c = new THREE.CompressedTexture(N, cl, ch, THREE.RGB_ETC2_Format, THREE.UnsignedByteType); c.colorSpace = THREE.SRGBColorSpace; c.minFilter = THREE.LinearMipmapLinearFilter; c.magFilter = THREE.LinearFilter; c.anisotropy = coul.anisotropy; c.needsUpdate = true; renderer.initTexture(c); c.mipmaps = [];
      g = gl.createTexture(); renderer.state.activeTexture(gl.TEXTURE0); N = [blocs(THREE, renderer, V, relief, cr, cr, 1, true), blocs(THREE, renderer, V, relief, cr, cr, 2, true)]; renderer.state.bindTexture(A, g); gl.texStorage3D(A, N[0].length, x.COMPRESSED_RG11_EAC, cr, cr, 2);
      for (j = 0; j < 2; j++) for (k = 0; k < N[j].length; k++) { n += N[j][k].data.length; gl.compressedTexSubImage3D(A, k, 0, 0, j, N[j][k].width, N[j][k].height, 1, x.COMPRESSED_RG11_EAC, N[j][k].data); }
      gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(A, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(A, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(A, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); a = gl.getExtension('EXT_texture_filter_anisotropic'); if (a) gl.texParameterf(A, a.TEXTURE_MAX_ANISOTROPY_EXT, min(4, renderer.capabilities.getMaxAnisotropy())); renderer.state.unbindTexture();
      r = new THREE.DataArrayTexture(null, cr, cr, 2); renderer.properties.get(r).__webglTexture = g; r.name = 'machines : relief serré';                     /* sa version reste à 0 : le moteur la prend telle qu’elle est */
      S.coul = c; S.relief = r; S.octets = n; if (!fidele(THREE, renderer, coul, c, relief, r)) { S.rendre(); S = null; }
    } catch (e) { S.rendre(); S = null; if (root.console) root.console.warn('quad-modeles : images serrées refusées (' + (e && e.message) + ')'); }
    renderer.setRenderTarget(avant, face, niv); renderer.autoClear = efface; return S;
  }
  /* mille vingt-quatre places prises au hasard des deux images : l’écart moyen et le pire doivent rester ceux d’un bon serrage */
  function fidele(THREE, renderer, c0, c1, r0, r1) {
    var cible = new THREE.WebGLRenderTarget(32, 32, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: false }), geo = new THREE.BufferGeometry(), lu = new Uint8Array(4096), i, a = 0, b = 0, mat;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { a: { value: c0 }, b: { value: c1 }, c: { value: r0 }, d: { value: r1 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: 'in vec3 position; void main() { gl_Position = vec4( position, 1.0 ); }',
      fragmentShader: 'precision highp float; precision highp sampler2DArray; uniform sampler2D a, b, c; uniform sampler2DArray d; out vec4 o;\nvoid main() { vec2 p = fract( gl_FragCoord.xy * vec2( 0.7548777, 0.5698403 ) + gl_FragCoord.yx * vec2( 0.03117, 0.03771 ) ); vec4 x = abs( textureLod( c, p, 1.0 ) - vec4( textureLod( d, vec3( p, 0.0 ), 1.0 ).rg, textureLod( d, vec3( p, 1.0 ), 1.0 ).rg ) ); vec3 y = abs( sqrt( textureLod( a, p, 1.0 ).rgb ) - sqrt( textureLod( b, p, 1.0 ).rgb ) ); o = vec4( max( y.r, max( y.g, y.b ) ), max( max( x.x, x.y ), max( x.z, x.w ) ), 0.0, 1.0 ); }' });
    renderer.setRenderTarget(cible); renderer.render(toile(THREE, geo, mat), new THREE.Camera()); renderer.readRenderTargetPixels(cible, 0, 0, 32, 32, lu); cible.dispose(); geo.dispose(); mat.dispose();
    for (i = 0; i < 4096; i += 4) { a += lu[i] / 1024; b += lu[i + 1] / 1024; } serrer.ecarts = [a, b]; return a < 7 && b < 7;
  }

  /* bruit commun : un cube de 32 points qui se répète. r : large (4 vagues), v : moyen (8), b : fin (16), a : large, d’un autre tirage. Cent trente et un kilo-octets, une fois pour toutes les machines */
  function cubeBruit(THREE) {
    var N = 32, d = new Uint8Array(N * N * N * 4), T = [], s = 17, i, c, x, y, z, f, v, lo, hi, V = new Float32Array(N * N * N), t;
    function al() { s = (s * 16807) % 2147483647; return s / 2147483647; }
    for (i = 0; i < 4096 * 2; i++) T.push(al());
    function noeud(x, y, z, f, g) { return T[((x % f) + (y % f) * f + (z % f) * f * f + g) & 8191]; }
    function bruit(x, y, z, f, g) {
      var i = floor(x), j = floor(y), k = floor(z), a = x - i, b = y - j, c = z - k; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c);
      return melange(melange(melange(noeud(i, j, k, f, g), noeud(i + 1, j, k, f, g), a), melange(noeud(i, j + 1, k, f, g), noeud(i + 1, j + 1, k, f, g), a), b), melange(melange(noeud(i, j, k + 1, f, g), noeud(i + 1, j, k + 1, f, g), a), melange(noeud(i, j + 1, k + 1, f, g), noeud(i + 1, j + 1, k + 1, f, g), a), b), c);
    }
    for (c = 0; c < 4; c++) {
      f = [4, 8, 16, 4][c]; lo = 9; hi = -9;
      for (i = 0, z = 0; z < N; z++) for (y = 0; y < N; y++) for (x = 0; x < N; x++, i++) { v = bruit(x * f / N, y * f / N, z * f / N, f, c * 977) + (f < 16 ? 0.45 * bruit(x * f * 2 / N, y * f * 2 / N, z * f * 2 / N, f * 2, c * 977 + 311) : 0); V[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
      for (i = 0; i < V.length; i++) d[4 * i + c] = Math.round(255 * (V[i] - lo) / (hi - lo));
    }
    t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 4; t.needsUpdate = true; t.name = 'machines : bruit';
    return t;
  }

  /* le grain des matières vues de près (plastique, cuir, fonte, gomme) : quatre colonnes de trois carreaux gris → quatre couches RVB (normale x, normale y, rugosité) qui se répètent, avec leurs réductions */
  function couches(THREE, image) {
    var n = Math.round(image.height / 3), q = Math.round(image.width / n), c = root.document.createElement('canvas'), g, d, D = new Uint8Array(4 * n * n * q), i, j, k, x, y, t; c.width = image.width; c.height = image.height; g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0); d = g.getImageData(0, 0, c.width, c.height).data;
    for (k = 0, i = 0; k < q; k++) for (y = 0; y < n; y++) for (x = 0; x < n; x++, i += 4) { for (j = 0; j < 3; j++) D[i + j] = d[4 * ((j * n + y) * q * n + k * n + x)]; D[i + 3] = 255; }
    c.width = c.height = 1; if (image.close) image.close();
    t = new THREE.DataArrayTexture(D, n, n, q); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; t.name = 'machines : grain';
    t.onUpdate = function () { t.onUpdate = null; t.image.data = null; }; t.userData.octets = q * reductions(n, n, 4); return t;
  }

  /* ================================================================== 6. ressources partagées : un modèle n’est en mémoire qu’une fois, quel que soit le nombre de véhicules */
  var RESERVES = [];                                           /* [{paquets, renderer, table: {cle: ressource}, bruit, grain}] */
  function reserve(o) {
    var i, r; for (i = 0; i < RESERVES.length; i++) if (RESERVES[i].paquets === o.paquets && RESERVES[i].renderer === (o.renderer || null)) return RESERVES[i];
    r = { paquets: o.paquets, renderer: o.renderer || null, table: {}, bruit: null, grain: { value: null }, grains: null, usages: 0 }; RESERVES.push(r); return r;
  }
  function grainDe(V, o) {                                     /* → Promise : le grain est là, ou il n’y en aura pas (le modèle reste juste sans lui) */
    if (!V.grains) V.grains = o.paquets.image(VEHICULES_ + 'grain.webp').then(function (i) { if (RESERVES.indexOf(V) < 0) { if (i.close) i.close(); return; } V.grain.value = couches(o.THREE, i); if (o.renderer) o.renderer.initTexture(V.grain.value); }).catch(function () { V.grain.value = null; });
    return V.grains;
  }
  function ressource(o, nom, pilote) {                         /* → Promise<R> ; à rendre par lacher(R) */
    var V = reserve(o), sobre = !!o.loin || o.qualite === 'eco', cle = sobre && !V.table[nom] ? nom + ' de loin' : nom, R = V.table[cle], THREE = o.THREE, B = VEHICULES_ + nom;                    /* un adversaire se contente d’images réduites, mais prend les fines si elles sont déjà là */
    if (R) { R.usages++; return R.pret; }
    R = V.table[cle] = { nom: nom, cle: cle, reserve: V, usages: 1, pilote: pilote, u: { coul: { value: null }, relief: { value: null } }, octets: 0, mort: false, attente: null, cibles: [] };
    if (!V.bruit) { V.bruit = { value: cubeBruit(THREE) }; }
    V.usages++;
    var Q = GG.sim.quadImages, hd = B + '-hd.bin', fin = !!(o.renderer && Q && !sobre && o.paquets.a(hd) && Q.gere(THREE, o.renderer));
    function images() {
      if (fin) return o.paquets.tampon(hd).then(function (t) {
        var P = Q.lire(t), c = Q.texture(THREE, o.renderer, P, 'couleur', { repete: false, aniso: 4 }), r = Q.texture(THREE, o.renderer, P, 'relief', { repete: false, aniso: 4 });
        R.u.coul.value = c; R.u.relief.value = r; R.cibles.push(c, r); R.octets += c.userData.octets + r.userData.octets; R.fin = true;
      }).catch(function (e) { fin = false; if (root.console) root.console.warn('quad-modeles : ' + hd + ' illisible, images de base (' + (e && e.message) + ')'); return images(); });
      return Promise.all([o.paquets.image(B + '-couleur.webp'), o.paquets.image(B + '-relief.webp')]).then(function (I) {
        var l, t = new THREE.Texture(I[0]), d = sobre ? 2 : 1, a = I[0].width, b = I[0].height, c = I[1].width / 2 / d; t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true; t.name = nom + ' : couleur';
        t.onUpdate = function () { t.onUpdate = null; if (I[0].close) I[0].close(); };
        R.u.coul.value = t; R.cibles.push(t); R.octets += reductions(a, b, 4) + reductions(c, c, 4);
        /* sans moteur de rendu donné à creer, l’assemblage attend la première image */
        R.attente = function (renderer) { var rt; R.attente = null; if (R.mort) { if (I[1].close) I[1].close(); return; } rt = assembler(THREE, renderer, I[1], d); rt.texture.name = nom + ' : relief'; R.u.relief.value = rt.texture; R.cibles.push(rt); };
        if (o.renderer) try {
          R.attente(o.renderer); o.renderer.initTexture(t);
          l = o.serrer === false ? null : serrer(THREE, o.renderer, V, t, a, b, R.u.relief.value, c, o.serrer);
          if (l) { R.cibles.forEach(function (x) { x.dispose(); }); R.cibles.length = 0; R.cibles.push({ dispose: l.rendre }); R.u.coul.value = l.coul; R.u.relief.value = l.relief; R.couches = true; R.octets += l.octets - reductions(a, b, 4) - reductions(c, c, 4); }
        } catch (x) { I.forEach(function (i) { if (i.close) i.close(); }); throw x; }
      });
    }
    R.pret = Promise.all([o.paquets.tampon(B + '.bin'), images()]).then(function (r) {
      var p = GG.sim.outils.lirePaquet(r[0]); R.meta = p.meta; if (!pilote) detacher(p); R.mec = pilote ? preparerOs(p.meta) : preparerPieces(p.meta); R.maille = mailler(THREE, p, pilote, R.mec); R.octets += R.maille.octets;
      R.triangles = [p.ix.length / 3 + R.maille.plus[0], p.ixL.length / 3 + R.maille.plus[1]]; if (p.mat && !sobre) return grainDe(V, o).then(function () { R.grain = !!V.grain.value; });
    }).then(function () {
      if (R.mort) { R.usages = 1; lacher(R); throw new Error('quad-modeles : détruit avant d’être prêt'); }
      return R;
    });
    R.pret.catch(function () { if (V.table[cle] === R) { delete V.table[cle]; V.usages--; R.cibles.forEach(function (t) { t.dispose(); }); R.cibles.length = 0; rendreReserve(V); } });
    return R.pret;
  }
  function rendreReserve(V) { var i; if (V.usages > 0) return; if (V.bruit) { V.bruit.value.dispose(); V.bruit = null; } if (V.grain.value) { V.grain.value.dispose(); V.grain.value = null; } if (V.encres) { V.encres.forEach(function (m) { if (m) m.dispose(); }); V.encres = null; } i = RESERVES.indexOf(V); if (i >= 0) RESERVES.splice(i, 1); }
  function lacher(R) {
    var V = R.reserve, k; if (R.usages <= 0 || --R.usages > 0) return;
    if (!R.maille) { R.mort = true; return; }
    R.cibles.forEach(function (t) { t.dispose(); }); R.cibles.length = 0; for (k in R.maille.ombres || {}) R.maille.ombres[k].userData.rendre(); R.maille.geo.dispose(); R.u.coul.value = R.u.relief.value = null; R.mort = true;
    if (V.table[R.cle] === R) { delete V.table[R.cle]; V.usages--; rendreReserve(V); }
  }
  var VEHICULES_ = 'vehicules/', OCTETS_BRUIT = 149796;

  /* ================================================================== 7. nuanceurs */
  var G_SOMMET = [
    'attribute vec4 aqP;', 'attribute vec4 aqA;', 'attribute vec2 aqUv;', 'uniform vec3 uqBoite[ 2 ];', 'uniform vec3 uqHaut;',
    '#ifdef Q_PILOTE', '  attribute vec4 aqO;', '  attribute vec4 aqW;', '  uniform vec4 uqOs[ 81 ];', '  #ifdef Q_OEIL', '  uniform vec4 uqOeil;', '  #endif',
    '#else', '  attribute vec4 aqB;', '  uniform vec4 uqOs[ 192 ];', '  uniform vec4 uqRoue[ 4 ];', '  uniform vec4 uqAxe[ 4 ];', '  uniform vec4 uqBas[ 4 ];', '  uniform vec3 uqSol[ 36 ];', '  uniform float uqChaine;', '#endif',
    '#ifndef Q_OMBRE', '  uniform float uqTolere;', '  varying vec2 vqUv;', '  varying vec4 vqM;', '  varying vec4 vqR;', '  varying vec4 vqN;', '#endif',
    '#ifdef Q_PROPRE', '  uniform mat4 uqVersO;', '  varying vec3 vqO;', '  varying vec3 vqOn;', '#endif',
    'vec3 qPos;', 'vec3 qNor;',
    '#ifndef Q_PILOTE',
    /* le sol sous le moyeu, mesuré vers le bas dans le plan de la roue ; s : place en long, a : en travers, −1..1 */
    'float qSol( int k, float s, float a ) { float u = clamp( s / uqRoue[ k ].w * 3.8 + 4.0, 0.0, 7.999 ); int i = int( u ); vec3 h = mix( uqSol[ k * 9 + i ], uqSol[ k * 9 + i + 1 ], u - float( i ) ); return a < 0.0 ? mix( h.y, h.x, - a ) : mix( h.y, h.z, a ); }',
    /* la gomme se tasse jusqu’au sol et gonfle sur les flancs, de neuf centimètres au plus : contre un bloc, le crampon entre dans la roche, qui le cache, au lieu de s’étirer. t : 0 au talon, 1 aux crampons */
    'vec3 qPneu( vec3 p, int k, float t ) {',
    '  vec3 A = uqAxe[ k ].xyz, D = uqBas[ k ].xyz, F = cross( A, D ), v = p - uqRoue[ k ].xyz; float R = uqRoue[ k ].w, r0 = uqAxe[ k ].w, l = uqBas[ k ].w;',
    '  float a = dot( v, A ), s = dot( v, F ), d = dot( v, D ), r = max( sqrt( s * s + d * d ), 1e-4 ); vec2 u = vec2( s, d ) / r; float b = clamp( a / l, - 1.0, 1.0 ), f1 = u.y * R - qSol( k, u.x * R, b );',
    '  if ( f1 <= 0.0 ) return p;',
    '  float b0 = r0 + 0.015, b1 = R, f0 = u.y * b0 - qSol( k, u.x * b0, b );',
    '  if ( f0 >= 0.0 ) b1 = b0; else { for ( int i = 0; i < 4; i ++ ) { float m = 0.5 * ( b0 + b1 ), f = u.y * m - qSol( k, u.x * m, b ); if ( f > 0.0 ) { b1 = m; f1 = f; } else { b0 = m; f0 = f; } } b1 = mix( b0, b1, clamp( - f0 / max( f1 - f0, 1e-5 ), 0.0, 1.0 ) ); }',
    '  float e = min( R - b1, 0.09 ); r -= t * e; a += ( a < 0.0 ? - 1.0 : 1.0 ) * e * 1.7 * t * ( 1.0 - t ) * smoothstep( 0.35, 0.8, abs( b ) );',
    '  return uqRoue[ k ].xyz + A * a + F * ( u.x * r ) + D * ( u.y * r );',
    '}', '#endif',
    'void qPoser() {',
    '  vec2 e = ( aqA.xy - 128.0 ) / 127.0; vec3 n = vec3( e, 1.0 - abs( e.x ) - abs( e.y ) ); float k = max( - n.z, 0.0 ); n.xy += vec2( n.x >= 0.0 ? - k : k, n.y >= 0.0 ? - k : k ); n = normalize( n );',
    '  vec4 p = vec4( uqBoite[ 0 ] + aqP.xyz * uqBoite[ 1 ], 1.0 );',
    '#ifdef Q_PILOTE',
    '  ivec4 o = ivec4( aqO + 0.5 ) * 3; vec4 a = uqOs[ o.x ] * aqW.x + uqOs[ o.y ] * aqW.y + uqOs[ o.z ] * aqW.z + uqOs[ o.w ] * aqW.w, b = uqOs[ o.x + 1 ] * aqW.x + uqOs[ o.y + 1 ] * aqW.y + uqOs[ o.z + 1 ] * aqW.z + uqOs[ o.w + 1 ] * aqW.w, c = uqOs[ o.x + 2 ] * aqW.x + uqOs[ o.y + 2 ] * aqW.y + uqOs[ o.z + 2 ] * aqW.z + uqOs[ o.w + 2 ] * aqW.w;',
    '#else',
    '  int i = int( aqA.z + 0.5 ) * 3; vec4 a = uqOs[ i ], b = uqOs[ i + 1 ], c = uqOs[ i + 2 ];',
    '#endif',
    '  qPos = vec3( dot( a, p ), dot( b, p ), dot( c, p ) ); qNor = normalize( vec3( dot( a.xyz, n ), dot( b.xyz, n ), dot( c.xyz, n ) ) );',
    '#ifndef Q_PILOTE',
    '  int q = int( aqB.w + 0.5 ); if ( q > 0 && aqP.w > 0.0 ) qPos = qPneu( qPos, q - 1, aqP.w );',
    '#endif',
    '#ifndef Q_OMBRE',
    '  vqUv = aqUv;',
    '  #ifdef Q_PILOTE',
    '  float l = step( 127.5, aqA.z ); vqM = vec4( l, aqA.w / 255.0, 0.0, 0.0 ); vqR = vec4( p.xyz, aqP.w ); vqN = vec4( qNor.y, 0.0, mix( aqA.z, 255.0 - aqA.z, l ), dot( qPos, uqHaut ) );',
    '  #else',
    '  bool ch = q == 0 && aqP.w > 0.5; if ( ch ) vqUv.x += uqChaine; float m = floor( aqA.w / 4.0 + 0.01 ); vqM = vec4( aqB.x / 255.0, aqB.y / 255.0, aqA.w - 4.0 * m, q > 0 || ch ? uqBiais : 0.0 ); vqR = vec4( p.xyz, aqB.z / 255.0 ); vqN = vec4( q > 0 ? ( aqP.w > 0.0 ? 0.35 : 1.9 ) : qNor.y, ch ? 0.0 : aqP.w, m, dot( qPos, uqHaut ) );',                 /* x : ce qui regarde en haut ; la gomme et la jante tournent, elles s’en font une moyenne. Au-delà de 1,5, c’est une jante */
    '  #endif', '#endif',
    '#ifdef Q_PROPRE', '  vqO = ( uqVersO * vec4( qPos, 1.0 ) ).xyz * 0.5 + 0.5; vqOn = mat3( uqVersO ) * qNor * 0.5;', '#endif',
    '}'
  ].join('\n').replace('uniform vec3 uqBoite[ 2 ];', 'uniform vec3 uqBoite[ 2 ];\nuniform float uqBiais;');

  var G_FOND = [
    'uniform sampler2D uqCoul;', '#ifdef Q_COUCHES', '  uniform mediump sampler2DArray uqRelief;', '#else', '  uniform sampler2D uqRelief;', '#endif', 'uniform mediump sampler3D uqBruit;', 'uniform vec3 uqTeinte;', 'uniform vec4 uqLampes;', 'uniform vec4 uqSale;', 'uniform vec4 uqEau;', 'uniform vec3 uqTerre;', 'uniform vec3 uqPoudre;',
    '#ifndef Q_PILOTE', '  uniform sampler2D uqEcran;', '  uniform vec4 uqJets;', '#endif', '#ifdef Q_GRAIN', '  uniform mediump sampler2DArray uqGrain;', '#endif', '#ifdef Q_FONDU', '  uniform vec3 uqFondu;', '#endif', '#ifdef Q_FANTOME', '  uniform vec4 uqFant;', '#endif',
    'varying vec2 vqUv;', 'varying vec4 vqM;', 'varying vec4 vqR;', 'varying vec4 vqN;',
    /* l’écran central du buggy : la vraie carte du lieu, l’avant en haut, un millimètre de verre pour un mètre de terrain. Relief, courbes tous les 5 et 25 mètres, bois, pistes : le sol et son ombre lisent déjà ces images, pas une de plus. uqCaisse : la machine dans le carré, sa place comptée depuis le coin ; [ 0 ].w : la poussière qu’elle lève, 0..1 */
    '#ifdef Q_CARTE',
    'uniform mat4 uqCaisse;', 'uniform highp isampler2D uRel;', 'uniform vec4 uRelU;', 'uniform highp sampler2D uTeinte;', 'uniform highp usampler2D uPis;', 'uniform highp usampler2D uPisG;', 'float qTache;',
    'float qHaut( const in vec2 g ) { vec2 b = floor( g ), f = g - b; ivec2 n = ivec2( b ), z = ivec2( 0 ), m = ivec2( int( uRelU.z ) ); vec4 h = vec4( texelFetch( uRel, clamp( n, z, m ), 0 ).r, texelFetch( uRel, clamp( n + ivec2( 1, 0 ), z, m ), 0 ).r, texelFetch( uRel, clamp( n + ivec2( 0, 1 ), z, m ), 0 ).r, texelFetch( uRel, clamp( n + 1, z, m ), 0 ).r ); return mix( mix( h.x, h.y, f.x ), mix( h.z, h.w, f.x ), f.y ) * uRelU.x + uRelU.y; }',
    /* écart au milieu du tronçon de piste n − 1, qui n’a que deux mètres et demi : on le prend pour droit (voir uPis, quad-decor.js) */
    'float qVoie( const in uint n, const in vec2 g ) { if ( n == 0u ) return 99.0; int k = int( n ) - 1; uvec4 K = texelFetch( uPis, ivec2( k & 511, k >> 9 ), 0 ); vec2 u = vec2( float( ( K.x >> 19 ) & 1023u ), float( ( K.y >> 19 ) & 1023u ) ) - 512.0, r = g - vec2( float( K.x & 524287u ), float( K.y & 524287u ) ) * 0.005; return abs( u.x * r.y - u.y * r.x ) / max( length( u ), 1.0 ); }',
    /* w : mètres autour de la machine, à droite et devant ; px : ce qu’en couvre un point de l’écran */
    'vec3 qPlan( const in vec2 w, const in float px ) {',
    '  vec2 r = normalize( uqCaisse[ 0 ].xz ), g = uqCaisse[ 3 ].xz + r * w.x + vec2( r.y, - r.x ) * w.y; float h = qHaut( g ); vec2 q = 0.25 * ( vec2( qHaut( g + vec2( 4.0, 0.0 ) ), qHaut( g + vec2( 0.0, 4.0 ) ) ) - h );',
    '  float pe = max( length( q ), 0.03 ), a = abs( fract( h * 0.2 + 0.5 ) - 0.5 ) * 5.0 / pe, b = abs( fract( h * 0.04 + 0.5 ) - 0.5 ) * 25.0 / pe, l = length( w ), k = max( abs( w.x ) - 0.42 * ( 9.0 - w.y ), - 2.8 - 0.6 * abs( w.x ) - w.y );',
    '  vec3 c = mix( vec3( 0.27, 0.235, 0.15 ), vec3( 0.056, 0.092, 0.050 ), smoothstep( 1.0, 4.0, textureLod( uTeinte, g * uRelU.w, 0.0 ).a * 31.875 ) ) * ( 0.42 + 0.9 * clamp( 0.707 * ( q.x + q.y ) + 0.28, 0.0, 0.85 ) );',
    '  c *= ( 1.0 - 0.40 * ( 1.0 - smoothstep( 0.35 * px, 1.1 * px, a ) ) ) * ( 1.0 - 0.70 * ( 1.0 - smoothstep( 0.7 * px, 1.7 * px, b ) ) );',
    '  uvec2 v = texelFetch( uPisG, clamp( ivec2( g * 0.25 ), ivec2( 0 ), textureSize( uPisG, 0 ) - 1 ), 0 ).rg; float d = min( qVoie( v.r, g ), qVoie( v.g, g ) ); c *= 0.35 + 0.65 * clamp( ( d - 2.4 ) / 1.0, 0.0, 1.0 ); c = mix( c, vec3( 0.86, 0.66, 0.34 ), 1.0 - smoothstep( 1.0, 1.0 + px, d ) );',
    /* l’anneau de la boussole, le nord dessus, et la flèche de la machine */
    '  c = mix( c, vec3( 0.75 ), 0.45 * ( 1.0 - smoothstep( 0.4 * px, 1.2 * px, abs( l - 30.0 ) ) ) ); c = mix( c, vec3( 0.90, 0.10, 0.03 ), 1.0 - smoothstep( 3.3 - px, 3.3 + px, length( w - vec2( - r.y, r.x ) * 30.0 ) ) );',
    '  c *= 0.3 + 0.7 * smoothstep( 0.8, 0.8 + 2.0 * px, k ); return mix( c, vec3( 0.95, 0.97, 0.97 ), 1.0 - smoothstep( - px, 0.0, k ) );',
    '}',
    /* son rétroviseur : de p, le rayon r passe par quarante-quatre tranches de plus en plus lointaines, toujours les mêmes, jusqu’au relief ou à la cime des bois (ceux de près ne comptent pas : on roule dedans). Rend la part du pays (0 : le ciel ; une crête frôlée fond son bord), sa distance, la pente du sol et sa teinte, piste comprise */
    'float qDessus( const in vec3 p, const in float t ) { return p.y - qHaut( p.xz ) - smoothstep( 4.0, 14.0, t ) * max( 0.0, textureLod( uTeinte, p.xz * uRelU.w, log2( 1.0 + 0.004 * t ) ).a * 31.875 - 1.0 ); }',
    'float qRetro( const in vec3 p, const in vec3 r, out float t, out vec3 N, out vec3 al ) {',
    '  float u = 2.5, e = 1.0, k = 1.0; t = u; for ( int i = 0; i < 44; i ++ ) { e = qDessus( p + r * u, u ); if ( e < k * u ) { k = e / u; t = u; } if ( e < 0.0 || e > 250.0 ) break; u *= 1.15; }',
    '  if ( k < 0.0 ) { u = t / 1.15; for ( int i = 0; i < 5; i ++ ) { e = 0.5 * ( u + t ); if ( qDessus( p + r * e, e ) < 0.0 ) t = e; else u = e; } }',
    '  vec2 g = p.xz + r.xz * t; vec4 T = textureLod( uTeinte, g * uRelU.w, log2( 1.0 + 0.004 * t ) ); float h = qHaut( g ), q = 2.0 + 0.01 * t, bo = smoothstep( 1.0, 4.0, T.a * 31.875 ); N = normalize( vec3( h - qHaut( g + vec2( q, 0.0 ) ), q, h - qHaut( g + vec2( 0.0, q ) ) ) );',
    '  T.rg -= 0.50196; h = mix( 0.74 * sqrt( dot( uqPoudre, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.25, bo ); al = max( vec3( h - T.g + T.r, h + T.g, h - T.g - T.r ), vec3( 0.0 ) ); al *= al;',
    '  uvec2 v = texelFetch( uPisG, clamp( ivec2( g * 0.25 ), ivec2( 0 ), textureSize( uPisG, 0 ) - 1 ), 0 ).rg; al = mix( al, 0.85 * uqPoudre, ( 1.0 - bo ) * ( 1.0 - smoothstep( 1.2, 2.2, min( qVoie( v.r, g ), qVoie( v.g, g ) ) ) ) ); return 1.0 - smoothstep( 0.0, 0.009, k );',
    '}', '#endif',
    /* l’ombre que la machine et son pilote se portent, lue dans leur carte à eux ; un point de lecture en vaut quatre. cote : 1 pour l’endroit d’une tôle, −1 pour son envers */
    '#ifdef Q_PROPRE', 'uniform highp sampler2DShadow uqOmbre;', 'uniform vec4 uqOmbreP;', 'varying vec3 vqO;', 'varying vec3 vqOn;',
    'float qPropre( float cote ) {', '  vec3 o = vqO + vqOn * ( cote * uqOmbreP.z ); vec2 d = abs( o.xy - 0.5 ), e = uqOmbreP.xy; if ( uqOmbreP.w <= 0.0 || max( d.x, d.y ) > 0.495 || abs( o.z - 0.5 ) > 0.499 ) return 1.0;',
    '  vec2 t = o.xy / e + 0.5, b = floor( t ); t -= b; b = ( b - 0.5 ) * e; vec2 p = 3.0 - 2.0 * t, q = 1.0 + 2.0 * t, u = ( ( 2.0 - t ) / p - 1.0 ) * e, v = ( t / q + 1.0 ) * e;',
    '  return mix( 1.0, 0.0625 * ( p.x * p.y * texture( uqOmbre, vec3( b + u, o.z ) ) + q.x * p.y * texture( uqOmbre, vec3( b + vec2( v.x, u.y ), o.z ) ) + p.x * q.y * texture( uqOmbre, vec3( b + vec2( u.x, v.y ), o.z ) ) + q.x * q.y * texture( uqOmbre, vec3( b + v, o.z ) ) ), uqOmbreP.w );',
    '}', '#endif',
    'float qAO; float qRug; float qMet; vec2 qNt; float qBosse; float qLum; float qRel;', 'float qNoir( vec3 c ) { return ( 1.0 - smoothstep( 0.03, 0.16, dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ) ) * ( 1.0 - qMet ); }',
    'vec3 qBosseler( vec3 n, vec3 x, vec3 y, float h ) { vec3 a = cross( y, n ), b = cross( n, x ); float d = dot( x, a ), hx = dFdx( h ), hy = dFdy( h ), k = max( abs( hx ) / length( x ), abs( hy ) / length( y ) ); k = 0.45 / max( k, 0.45 ); return normalize( abs( d ) * n - sign( d ) * k * ( hx * a + hy * b ) ); }',
    /* couleur, rugosité, métal, creux, saleté : tout ce qui se décide avant la lumière */
    'vec3 qMatiere() {',
    '#ifdef Q_FANTOME', '  qNt = vec2( 0.0 ); qAO = 1.0; qRug = 1.0; qMet = 0.0; qBosse = 0.0; qLum = 0.0; qRel = 1.0; return vec3( 0.0 );', '#else',
    '#ifdef Q_COUCHES', '  vec4 r = vec4( texture( uqRelief, vec3( vqUv, 0.0 ), vqM.w ).rg, texture( uqRelief, vec3( vqUv, 1.0 ), vqM.w ).rg );', '#else', '  vec4 r = texture2D( uqRelief, vqUv, vqM.w );', '#endif', '  vec3 bl = texture2D( uqCoul, vqUv, vqM.w ).rgb, c = bl * mix( vec3( 1.0 ), uqTeinte, vqM.x );',
    '  qNt = ( r.xy * 255.0 - 128.0 ) / 127.0; qAO = r.z; qRug = r.w; qMet = vqM.y * smoothstep( 0.05, 0.18, dot( bl, vec3( 0.2126, 0.7152, 0.0722 ) ) ); qBosse = 0.0; qLum = floor( vqM.z + 0.5 );',      /* une peinture noire sur du métal n’en est plus : prise pour un miroir noir, elle trouait les tubes */
    '#ifdef Q_PILOTE', '  if ( vqM.y > 0.1 && vqM.y < 0.2 ) { qMet = 0.0; c *= 0.30; } if ( vqR.y < 0.72 ) qAO = max( qAO, 0.36 );',      /* les sangles et le sac : une toile noire. Le creux cuit vaut pour la pose du modèle, pas pour les autres : au fond des plis, il faisait des taches d’encre */
    '#else', '  if ( qLum > 2.5 ) { qNt = vec2( 0.0 ); qAO = 1.0; } qRug *= 1.0 - 0.5 * vqM.x;', '#endif',      /* l’écran a ses coordonnées à lui : ici, il lirait le relief d’une autre pièce. La peinture est vernie */
    '  c = mix( c, c * 1.22 + 0.002, qNoir( c ) ); qRel = 1.0;', '#ifndef Q_PILOTE', '  if ( vqN.y > 0.0 ) { c = mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, 0.4 ) * 0.62; qAO = max( qAO, 0.4 ); }', '#endif',                 /* un plastique noir renvoie quatre centièmes de la lumière ; une gomme un peu moins, et grise : le brun de sa planche est de la terre, qui vient en roulant */
    '#ifndef Q_VERRE',
    '  float loin = length( vViewPosition ), pres = 1.0 - smoothstep( 3.0, 7.0, loin );',
    /* une roue (ro) : le cube de bruit se répète le long de ses axes, et la boue faisait sur le flanc un semis régulier. Pris de travers, et plus large, il n’y revient jamais au même */
    '  bool ro = vqN.y > 0.0 || vqN.x > 1.5; vec3 q = ro ? mat3( 0.80, 0.36, 0.48, - 0.60, 0.48, 0.64, 0.0, - 0.80, 0.60 ) * vqR.xyz : vqR.xyz; float ex = vqR.w, creux = 1.0 - qAO;',
    '  vec4 b1 = texture( uqBruit, q * ( ro ? 1.5 : 2.3 ) ), b2 = texture( uqBruit, q * 9.7 + 0.13 * b1.xyz );',
    /* grain de la matière : rien que de près. Avec un numéro de matière par sommet, la carte commune ; sinon un grain de bruit */
    '#ifdef Q_GRAIN',
    '  vec2 g1 = dFdx( vqUv ), g2 = dFdy( vqUv ); if ( pres > 0.0 && vqN.z > 0.5 ) { float m = floor( vqN.z + 0.5 ) - 1.0, k = floor( m * 0.25 + 0.01 ), f = 8.0 * exp2( k / 3.0 ), d = f * exp2( vqM.w ); vec3 g = ( textureGrad( uqGrain, vec3( vqUv * f, m - 4.0 * k ), g1 * d, g2 * d ).xyz * 255.0 - 128.0 ) * pres; qNt += g.xy / 127.0; qRug = clamp( qRug + g.z / 254.0, 0.03, 1.0 ); }',
    '#else',
    '  vec3 g1 = dFdx( q ) * 33.0, g2 = dFdy( q ) * 33.0; if ( pres > 0.0 && qLum < 0.5 ) { vec4 b3 = textureGrad( uqBruit, q * 33.0, g1, g2 ); float g = ( b3.z + 0.5 * b3.y - 0.75 ) * pres; qRug = clamp( qRug + 0.10 * g, 0.03, 1.0 ); c *= 1.0 + 0.07 * g; }',
    '#endif',
    /* le pilote. vqN.z : sa matière. Un tissu technique : ses plis sont déjà dans la planche, une couleur à peine passée ; des bottes grises ; une trame à carreaux de six millimètres et ses fils, qui s’effacent avant de scintiller. Le harnais : une sangle à chevrons, deux coutures, et sa boucle */
    '#ifdef Q_PILOTE', '  { const vec3 LU = vec3( 0.2126, 0.7152, 0.0722 ); vec2 fu = fwidth( vqUv ); float ff = max( fu.x, fu.y );',
    '  if ( vqN.z > 2.5 ) { float v = abs( 2.0 * vqUv.y - 1.0 ), fin = 1.0 - smoothstep( 0.2, 0.6, fu.x * 440.0 ); qNt = vec2( 0.0 ); qMet = 0.0;',
    '    if ( vqM.y < 0.1 ) { float t = abs( fract( vqUv.x * 440.0 + 2.0 * abs( fract( v * 2.0 ) - 0.5 ) ) - 0.5 ), k = ( 1.0 - smoothstep( 0.0, 0.05, abs( v - 0.72 ) - fu.y ) ) * mix( 0.6, step( 0.35, fract( vqUv.x * 500.0 ) ), fin );',
    '      c = mix( vec3( 0.258, 0.140, 0.033 ) * ( 1.0 + fin * ( 0.5 * t - 0.12 ) ), vec3( 0.42, 0.30, 0.13 ), 0.5 * k ) * ( 0.86 + 0.28 * b1.x ); qRug = 0.88; qAO = 1.0 - 0.45 * smoothstep( 0.80, 1.0, v ); }',
    '    else { float d = length( ( vqUv - 0.5 ) * vec2( 0.052, 0.040 ) ), a = 0.0006 + 0.05 * ff; c = mix( vec3( 0.030 ), vec3( 0.42, 0.014, 0.010 ), 1.0 - smoothstep( 0.0098 - a, 0.0098 + a, d ) ); qMet = 0.9 - 0.9 * smoothstep( 0.0, 0.0009 + a, abs( d - 0.0112 ) ); c = mix( c, vec3( 0.56 ), qMet ); qRug = 0.42; qAO = 1.0; }',
    '  } else {',
    '    float li = vqM.x * min( vqN.z, 1.0 ), ts = clamp( vqN.z - 1.0, 0.0, 1.0 ); c *= mix( 1.0, clamp( 1.0 + 0.3 * ( dot( bl, LU ) / 0.70 - 1.0 ), 0.25, 1.2 ), li ); c = mix( c, vec3( dot( c, LU ) ), 0.10 * li ) * ( 1.0 - 0.08 * li ); qNt *= 1.0 - 0.25 * ts; c *= mix( vec3( 1.0 ), vec3( 0.36, 0.38, 0.42 ), ( 1.0 - smoothstep( 0.2, 0.5, vqN.z ) ) * ( 1.0 - smoothstep( - 0.14, - 0.10, vqR.y ) ) );',
    '    c *= 1.0 + ts * ( 0.16 * ( b1.x + b1.y - 1.0 ) + 0.06 * ( b2.x - 0.5 ) ); qRug = mix( qRug, 0.90, 0.5 * ts );',
    '    vec2 w = vqUv * 384.0; float f1 = ts * ( 1.0 - smoothstep( 0.20, 0.55, ff * 384.0 ) ), f2 = ts * ( 1.0 - smoothstep( 0.25, 0.60, ff * 2688.0 ) );',
    '    if ( f1 > 0.0 ) { vec2 x = fract( w ) - 0.5, d = ( 0.5 - abs( x ) ) * sign( - x ), k = exp( - d * d / 0.006 ); c *= 1.0 - f1 * 0.13 * max( k.x, k.y ); qNt += f1 * 3.0 * d * k; if ( f2 > 0.0 ) { x = sin( w * 21.99 ); c *= 1.0 + 0.10 * f2 * x.x * x.y; } }',
    '  } }', '#endif',
    '#if defined( Q_PILOTE ) && ! defined( Q_OEIL )', '  if ( ! gl_FrontFacing && loin < 0.8 ) { c *= 0.7; qNt = vec2( 0.0 ); qAO = 0.6; qRug = 0.95; qMet = 0.0; return c; }', '#endif',       /* tranché par le plan proche d’une caméra qui le frôle : une coupe pleine, pas un trou */
    /* eau : ce qui trempe ou sèche ; ligne d’eau en hauteur dans le véhicule, bord irrégulier */
    '  float mo = clamp( max( uqSale.z, ( 1.0 - smoothstep( uqEau.x - 0.03, uqEau.x + 0.05, vqN.w + 0.06 * ( b1.x - 0.5 ) ) ) * uqEau.y ), 0.0, 1.0 );',
    /* poussière : un voile se pose d’abord au bas de caisse et dans les creux, où il reste après un lavage ; le dessus blanchit ensuite. Le sommet des crampons se nettoie en roulant ; la cuvette d’un phare est close, une peinture vernie en retient moitié moins */
    '  float pb = 0.15 + 0.9 * b1.w + 0.5 * b2.y, bk = clamp( 0.80 * ex + 1.2 * smoothstep( 0.10, 0.75, creux ), 0.0, 1.0 ); if ( vqN.y > 0.0 ) bk = mix( 0.40, 0.06, smoothstep( 0.90, 1.0, vqN.y ) ) + 0.35 * creux; bk *= 1.0 - 0.85 * qMet;',
    '  float po = max( uqSale.y * max( ( 0.20 + 0.90 * smoothstep( - 0.10, 0.80, vqN.x ) ) * ( 0.62 + 0.75 * creux ) * ( 0.55 + 0.9 * b1.w ) * ( 0.8 + 0.4 * b2.y ), qMet * ( 0.34 + 0.30 * b1.y ) ), 0.85 * uqSale.y * ( 2.0 - uqSale.y ) * bk * pb ); po = clamp( po * ( 1.0 - 0.85 * mo ), 0.0, 0.92 ) * ( 1.0 - 0.55 * vqM.x * ( 1.0 - smoothstep( 0.25, 0.75, creux ) ) );',
    '  c = mix( c, uqPoudre * ( 0.95 + 0.25 * b2.x ), po ); qRug = mix( qRug, 0.95, po ); qMet *= 1.0 - po;',
    /* boue : voile, éclaboussures, paquets. Une machine qui n’en a pas n’en paie pas le calcul ; uqEau.z et w : ce qu’un gué en a lavé, et jusqu’à quelle hauteur ; une roue, qui tourne, y passe tout entière. La roue est dans la boue bien avant la caisse : elle s’en couvre aux premiers tours, et la perd en roulant quand elle sèche. Ce qui a giclé retombe : le dessus des ailes, les genoux et les épaules en reçoivent les gouttes */
    '  float bo = ( ro ? mix( 1.0 - exp( - 20.0 * uqSale.x ), uqSale.x, smoothstep( 0.3, 0.8, uqSale.w ) ) : uqSale.x ) * ( 1.0 - uqEau.z * ( ro ? 0.94 * ( 2.0 - uqEau.z ) : 1.0 - smoothstep( uqEau.w - 0.05, uqEau.w + 0.09, vqN.w + 0.10 * ( b1.y - 0.5 ) ) ) ), cb = 0.0; if ( bo > 0.004 ) {',
    '#ifndef Q_PILOTE', '  if ( qLum > 2.5 ) bo *= 0.3;', '#endif',      /* l’écran du guidon : le pilote l’essuie du gant, c’est là qu’il lit sa vitesse */
    '  float cv = 1.0 - exp( - bo * ( 0.26 + 3.0 * ( ro ? max( ex, 0.55 ) : ex ) + 0.60 * smoothstep( 0.30, 0.90, vqN.x ) ) * ( 1.0 + 0.6 * creux ) ), flou = 0.045, bas = 0.23, haut = 0.80;',
    '#ifdef Q_PILOTE',                                                                                                       /* sur le tissu, des gouttes et des traînées qui s’imbibent ; sur la machine, des paquets */
    '  float n1 = 0.24 * b1.x + 0.18 * b1.y + 0.28 * b2.x + 0.30 * b2.y; flou = 0.10;',
    '#else', '  float n1 = 0.40 * b1.x + 0.24 * b1.y + 0.20 * b2.x + 0.16 * b2.y;',
    '  if ( ro ) { bas = vqN.y > 0.0 ? mix( 0.42, 0.30, smoothstep( 0.80, 0.93, vqN.y ) ) : 0.32; cv *= mix( 1.0, 0.60, smoothstep( 0.90, 1.0, vqN.y + 0.09 * ( b1.x - 0.5 ) ) ); }',                 /* la gomme : le flanc se couvre aux deux tiers, comme la jante, le fond des sculptures se charge, le sommet des crampons se nettoie en roulant */
    /* la caisse : la roue voisine y jette la boue en éventail. Un bruit étiré le long du rayon qui part de son essieu, un peu vrillé ; plus on s’éloigne, plus c’est rare */
    '  else { float ct = q.z - 0.5 * ( uqJets.x + uqJets.y ), rr, th; vec2 dv = vec2( q.z - ( ct < 0.0 ? uqJets.x : uqJets.y ), q.y - uqJets.z ); rr = length( dv ) / uqJets.w; th = atan( dv.x, dv.y ) + 0.35 * log( max( rr, 0.2 ) );',
    '    vec4 j1 = texture( uqBruit, vec3( q.x * 3.0, th * 2.6, rr * 0.40 ) ), j2 = texture( uqBruit, vec3( q.x * 9.0, th * 8.0, rr * 1.0 + 0.3 ) ); n1 = mix( n1, 0.18 * b1.x + 0.40 * j1.x + 0.28 * j2.x + 0.14 * b2.y, smoothstep( 0.0, 0.14, abs( ct ) ) * smoothstep( 0.7, 1.0, rr ) ); haut = 0.70; bas = mix( 0.36, 0.45, smoothstep( 1.1, 2.0, rr ) ); }',
    '#endif',
    '  float sm = clamp( uqSale.w * 1.5 - 0.5, 0.0, 1.0 ) * ( 1.0 - mo ), m = n1 - mix( haut, bas, cv ), gr = clamp( m * 4.0, 0.0, 1.0 );',
    /* des gouttes de trois à dix millimètres ; sèche, la pâte se fendille, et des plaques se décollent en laissant leur voile */
    '#ifdef Q_PILOTE', '  float ng = 0.62 * b2.z + 0.38 * b2.y - ( 0.90 - 0.36 * cv );', '#else',
    '  vec4 b3 = texture( uqBruit, ( ro ? q : mat3( 0.80, 0.36, 0.48, - 0.60, 0.48, 0.64, 0.0, - 0.80, 0.60 ) * q ) * 17.0 + 0.55 * b2.xyz + 1.1 * b1.xyz ); float ng = b3.x - mix( 0.86, 0.63, cv ) + 0.19 * smoothstep( 0.30, 0.90, vqN.x ) * min( 1.0, bo * 3.0 ), fente = 0.0, fin = 1.0 - smoothstep( 0.0008, 0.0024, length( fwidth( q ) ) );',
    '  if ( sm > 0.0 ) { m -= sm * 0.30 * smoothstep( 0.60, 0.63, 0.50 * b1.w + 0.38 * b2.w + 0.12 * b3.y ); if ( fin > 0.0 ) { vec4 b4 = texture( uqBruit, q * 10.0 + 0.35 * b1.xyz ); fente = ( 1.0 - smoothstep( 0.02, 0.08, abs( b4.y - 0.5 ) ) ) * sm * fin * smoothstep( 0.03, 0.10, m ); } }', '#endif',
    '  float fm = fwidth( m ), fg = fwidth( ng ), ep = smoothstep( - 0.3 * flou - fm, flou + fm, m );',                      /* un bord n’est jamais plus fin qu’un point de l’écran : sinon la boue scintille en roulant */
    '  float gt = smoothstep( - fg, 0.05 + fg, ng ), vo = clamp( cv * ( 0.16 + 0.56 * b1.y ) * ( 1.0 + 0.7 * sm ) + 0.45 * smoothstep( - 0.11, 0.0, m ) * b2.x, 0.0, 0.85 ); cb = max( ep, gt );',
    '  float sec = clamp( uqSale.w * 1.5 - 0.5 * gr, 0.0, 1.0 ) * ( 1.0 - mo );',                                             /* les bords sèchent d’abord, les paquets ensuite */
    '  vec3 tb = mix( uqTerre * 0.95, mix( uqTerre, vec3( 1.10, 1.0, 0.80 ) * dot( uqTerre, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.55 ) * 2.2, sec ) * ( 0.76 + 0.48 * b2.x ); float rb = mix( 0.28 + 0.26 * b2.y, 0.95, sec );',            /* en séchant, la terre s’éclaircit et grisonne */
    '#ifndef Q_PILOTE', '  tb *= 1.0 - 0.45 * fente;', '#endif',
    '  c = mix( c, tb, vo ); qRug = mix( qRug, mix( 0.5, 0.92, sec ), vo ); qMet *= 1.0 - vo;',
    '  c = mix( c, tb, cb ); qRug = mix( qRug, rb, cb ); qMet *= 1.0 - cb; qNt *= 1.0 - 0.85 * ep; qAO = mix( qAO, min( 1.0, qAO + 0.12 ), ep );',
    '  qBosse = ( ep * ( 0.35 + 0.65 * gr ) * ( 0.65 + 0.7 * b2.x ) * ( ro ? 1.0 - 0.7 * smoothstep( 0.002, 0.007, length( fwidth( q ) ) ) : 1.0 - 0.9 * smoothstep( 0.0010, 0.0030, length( fwidth( q ) ) ) ) + 0.35 * gt * ( 1.0 - ep ) * ( 1.0 - smoothstep( 0.015, 0.06, fg ) ) ) * 0.0045;',
    '#ifndef Q_PILOTE', '  qBosse -= 0.0012 * fente * ep;', '#endif', '  }',
    /* mouillé : les matières poreuses foncent, tout brille */
    '  float px = clamp( max( max( cb, po ), qRug * qRug ), 0.0, 1.0 ) * ( 1.0 - qMet ); c *= 1.0 - 0.42 * mo * px; qRug = mix( qRug, 0.10 + 0.22 * px + 0.10 * b2.w, 0.82 * mo );',
    '  if ( qLum > 0.5 ) { qLum *= step( 0.5, 1.0 - cb ); }',
    '#ifdef Q_CARTE', '  qTache = cb;', '#endif',
    '  qRel = 1.0 + 0.58 * qNoir( c );',                                                                       /* à l’ombre, un œil s’habitue et lit encore le noir ; l’image, non : la lumière du ciel y compte davantage, celle du soleil reste juste */
    '#endif',
    '  return c;', '#endif', '}'
  ].join('\n');

  var G_CADRE = '{ vec3 p0 = dFdx( - vViewPosition ), p1 = dFdy( - vViewPosition ); vec2 d0 = dFdx( vqUv ), d1 = dFdy( vqUv ); vec3 a1 = cross( p1, normal ), a0 = cross( normal, p0 ), qT = a1 * d0.x + a0 * d1.x, qB = a1 * d0.y + a0 * d1.y; float qe = max( dot( qT, qT ), dot( qB, qB ) ); qe = qe == 0.0 ? 0.0 : inversesqrt( qe );\n' +
    '  normal = normalize( qT * ( qNt.x * qe ) + qB * ( qNt.y * qe ) + normal * sqrt( max( 0.02, 1.0 - dot( qNt, qNt ) ) ) );\n#if defined( Q_PILOTE ) && ! defined( Q_OEIL )\n  if ( ! gl_FrontFacing && length( vViewPosition ) < 0.8 ) normal = vec3( 0.0, 0.5, 0.866 );\n#endif\n#ifndef Q_VERRE\n  if ( qBosse > 0.0 || uqSale.x > 0.004 ) normal = qBosseler( normal, p0, p1, qBosse );\n#endif\n}';
  var G_LUEUR = [
    '#ifdef Q_FANTOME', '  { float f = 1.0 - abs( dot( normalize( vViewPosition ), normal ) ); f *= f; totalEmissiveRadiance = uqFant.rgb * ( 0.16 + 0.95 * f ); diffuseColor.a = ( 0.20 + 0.62 * f ) * uqFant.a; }', '#endif',
    '#ifndef Q_PILOTE',
    '  if ( qLum > 2.5 ) { vec3 e = texture2D( uqEcran, vqUv ).rgb; diffuseColor.rgb = vec3( 0.012 ); totalEmissiveRadiance += e * uqLampes.w; roughnessFactor = 0.16; metalnessFactor = 0.0; }',
    '  else if ( qLum > 0.5 ) { float e = 0.70 + 0.45 * smoothstep( 0.0, 0.30, max( diffuseColor.r, diffuseColor.g ) ); if ( qLum < 1.5 ) { float f = 1.0 - clamp( uqLampes.x, 0.0, 1.0 ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86 ), f ); metalnessFactor = mix( metalnessFactor, 0.92, f ); roughnessFactor = mix( roughnessFactor, 0.16, f ); } totalEmissiveRadiance += ( qLum > 1.5 ? vec3( 1.0, 0.012, 0.006 ) * uqLampes.y : vec3( 1.0, 0.94, 0.84 ) * uqLampes.x ) * e; }',
    '#ifdef Q_CARTE',
    '  { vec3 c = vqR.xyz - vec3( 0.0, 1.0338, - 0.4329 ); vec2 e = 1000.0 * vec2( c.x, dot( c, vec3( 0.0, 0.93257, - 0.36099 ) ) ), x = dFdx( e ), y = dFdy( e ); float px = sqrt( max( dot( x, x ), dot( y, y ) ) );',
    '    if ( max( abs( e.x ) - 95.0, abs( e.y ) - 59.4 ) < 0.0 && abs( dot( c, vec3( 0.0, 0.36099, 0.93257 ) ) ) < 0.004 && qTache < 0.5 ) { vec3 l = max( e.x - 70.5, e.y - 45.9 ) < 0.0 ? qPlan( e + vec2( 12.3, 25.0 ), px ) : 0.8 * diffuseColor.rgb; qLum = 3.0; diffuseColor.rgb = vec3( 0.012 ); totalEmissiveRadiance += l * uqLampes.w; roughnessFactor = 0.16; metalnessFactor = 0.0; } }',
    '#if NUM_DIR_LIGHTS > 0 && NUM_HEMI_LIGHTS > 0',
    /* le miroir (sa place et sa face : RETRO, dans outils/quad/tarasque.py), bombé comme un vrai : le pays derrière la machine, entre les deux montants de l’arceau et sous le toit, et le panache de poussière qu’elle lève. Taché de boue, il ne montre que la boue */
    '  { vec3 c = vqR.xyz - vec3( 0.0, 1.7050, - 0.2060 ); const vec3 n0 = vec3( - 0.33519, - 0.30488, 0.89146 ); if ( qMet > 0.4 && dot( c, c ) < 0.018 && abs( dot( c, n0 ) ) < 0.002 ) {',
    '    vec3 r = reflect( normalize( vBrumeRel ), normalize( mat3( uqCaisse ) * normalize( n0 + 2.0 * c ) ) ), l = r * mat3( uqCaisse ), N, m, a; float t, b = qRetro( vBrumeRel + uOeil, r, t, N, a ), k = smoothstep( 0.4, 0.8, qMet );',
    '#ifdef ENVMAP_TYPE_CUBE_UV', '    m = textureCubeUV( envMap, r, 0.0 ).rgb * envMapIntensity;', '#else', '    m = mCielDe( r );', '#endif',
    '    vec3 S = directionalLights[ 0 ].color, E = S * max( 0.0, dot( N, ( vec4( directionalLights[ 0 ].direction, 0.0 ) * viewMatrix ).xyz ) ) + mix( hemisphereLights[ 0 ].groundColor, hemisphereLights[ 0 ].skyColor, 0.5 + 0.5 * N.y ); m = mix( m, mBrume( a * E * ( qOeil( E, t ) * RECIPROCAL_PI ), r * t, uOeil.y ), b );',
    '    l.xy /= max( l.z, 0.05 ); b = textureLod( uqBruit, vec3( 0.9 * l.xy, 0.0 ) + 0.06 * uqCaisse[ 3 ].xyz, 1.0 ).x - 0.5; E = 0.45 * S + hemisphereLights[ 0 ].skyColor; m = mix( m, uqPoudre * E * ( ( 0.9 + 0.5 * b ) * qOeil( E, 8.0 ) * RECIPROCAL_PI ), 0.92 * uqCaisse[ 0 ].w * ( 1.0 - smoothstep( 0.02, 0.28, l.y + 0.5 * b ) ) * ( 1.0 - smoothstep( 0.30, 0.90, abs( l.x ) + 0.6 * b ) ) );',
    '    l.xy = c.xy + 0.82 * l.xy; diffuseColor.rgb *= 1.0 - k; totalEmissiveRadiance += k * ( 0.86 * m * step( 0.0, l.z ) * smoothstep( 0.0, 0.02, min( 0.66 - abs( l.x ), 0.085 - l.y ) ) + 0.006 ); } }',
    '#endif', '#endif',
    '#endif'
  ].join('\n');
  var G_TRAME = '#ifdef Q_FONDU\n  { float qt = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ); if ( ( qt - uqFondu.x ) * uqFondu.y > 0.0 ) discard;\n    if ( uqFondu.z > 0.0 ) { float qd = ( vViewPosition.z - uqFondu.z ) / ( 0.08 + 0.25 * uqFondu.z ); if ( qt > smoothstep( 0.0, 1.0, qd ) || ( ! gl_FrontFacing && qd < 1.6 ) ) discard; } }\n#endif\n';

  /* le soleil n’entre ni dans une couture ni au fond d’un pli, que la carte d’ombre ne voit pas : un creux ne reçoit que ce qui vient de face. Et une tôle qui tourne le dos au soleil ne s’allume pas parce que
     la carte de relief y penche ses normales. Une vitre, elle, laisse passer le soleil : sans cela l’ombre à gros grains de la carte du monde s’y dessinait en plaques grises.
     Sans ombre propre (de loin, en économie), le creux cuit en tient lieu : le dessous d’une machine n’est pas au soleil.
     Un écran fait face aux yeux : pour s’y mirer, il faut que le soleil soit juste derrière la tête, et en vrai le casque le cache. Son éclat reste donc sous celui des chiffres.
     Et la peinture sous les yeux du pilote, à moins d’un mètre cinquante : le soleil y faisait un aplat blanc à bord net, un autocollant. Il s’y étale sur le plastique (rugosité 0,42 au moins, pour lui seul) et garde la couleur.
     Mouillée, elle luit comme avant ; de plus loin et de dehors aussi. qVu : combien c’est le cas */
  var G_CREUX = '#if NUM_DIR_LIGHTS > 0 && ! defined( Q_VERRE )\n  { vec3 ql = directionalLights[ 0 ].direction; float qo = min( 1.0, 1.5 * clamp( abs( dot( normal, ql ) ) + 2.6 * qAO * qAO - 0.62, 0.0, 1.0 ) ) * smoothstep( - 0.05, 0.14, dot( nonPerturbedNormal, ql ) );\n#ifdef Q_PROPRE\n  if ( qo > 0.0 ) qo *= qPropre( faceDirection );\n#else\n  if ( vqN.y <= 0.0 ) qo *= smoothstep( 0.2, 1.0, qAO );\n#endif\n  reflectedLight.directDiffuse *= qo; reflectedLight.directSpecular *= qo;\n  qo = ( qLum > 2.5 ? 0.25 : 1.1 / max( qVu, 0.001 ) ) * uqLampes.w; ql = reflectedLight.directSpecular; reflectedLight.directSpecular *= qo / ( qo + max( ql.r, ql.b ) ); }\n#elif defined( Q_VERRE )\n  reflectedLight.directDiffuse *= 0.06;\n#endif\n';
  var G_VU = '#ifdef Q_PILOTE\n  float qRu = material.roughness, qVu = 0.0;\n#else\n  float qRu = material.roughness, qVu = vqM.x * ( 1.0 - smoothstep( 1.0, 1.5, length( vViewPosition ) ) ) * smoothstep( 0.16, 0.26, qRu ); material.roughness = max( qRu, 0.42 * qVu );\n#endif\n';
  /* un métal ne montre que ce qu’il reflète : au fond d’un fût de jante, c’est du caoutchouc et de la terre, pas le bleu du ciel que la carte de reflets y met.
     Un noir satiné non plus : à l’ombre, tubes, élargisseurs et porte-bagages viraient au bleu marine */
  var G_METAL = '  { vec3 qr = reflectedLight.indirectSpecular; reflectedLight.indirectSpecular = mix( qr, vec3( dot( qr, vec3( 0.2126, 0.7152, 0.0722 ) ) ), mix( 0.6, 0.85, metalnessFactor ) ) * mix( 1.0, 0.25 + 0.75 * qAO * qAO, metalnessFactor ); vec3 qd = reflectedLight.indirectDiffuse; reflectedLight.indirectDiffuse = mix( qd, vec3( dot( qd, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.6 * qNoir( diffuseColor.rgb ) ); }\n';
  /*
   * Dans l’œil du pilote. uqOeil : plan proche de la caméra (0 : on le voit du dehors), profondeur de son coude gauche, du droit, hauteur de la base du cou au repos.
   * Ce qui est plus près que ses coudes plonge et quitte l’image par le bas, le col d’abord : il voit ses mains, ses avant-bras, ses cuisses, son blouson s’il baisse les yeux, jamais l’intérieur de son col.
   * Et ce qui est plus près que le plan proche se range, dans l’ordre, juste derrière lui : aucune manche n’est tranchée
   */
  var G_SANGLE = '#ifdef Q_PILOTE\n  if ( vqN.z > 2.5 ) { vec4 qz = projectionMatrix * vec4( mvPosition.xy, mvPosition.z + 0.006, 1.0 ); gl_Position.z = qz.z / qz.w * gl_Position.w; }\n#endif\n';          /* le harnais passe devant le blouson qu’il serre : un pli de six millimètres ne le perce pas */
  var G_OEIL = '#ifdef Q_OEIL\n  if ( uqOeil.x > 0.0 ) {\n    float qd = - mvPosition.z, qe = max( 0.0, mix( max( uqOeil.y, uqOeil.z ), qPos.x < 0.0 ? uqOeil.y : uqOeil.z, smoothstep( 0.10, 0.24, abs( qPos.x ) ) ) - qd ), qb = 1.3 * uqOeil.x; mvPosition.y -= 5.0 * qe * qe + 0.28 * smoothstep( uqOeil.w - 0.17, uqOeil.w, vqR.y ) * ( 1.0 - smoothstep( 0.10, 0.24, abs( vqR.x ) ) ); gl_Position = projectionMatrix * mvPosition;\n    if ( uqOeil.x > 0.06 && qd < qb ) { vec4 qz = projectionMatrix * vec4( 0.0, 0.0, - qb, 1.0 ); gl_Position.z = mix( - 0.999, qz.z / qz.w, clamp( ( qd - 0.05 ) / ( qb - 0.05 ), 0.0, 1.0 ) ) * gl_Position.w; }\n  }\n#endif\n';
  /* une tôle lisse vue par la tranche : le triangle du pli tourne déjà le dos, sa normale lissée pas encore. Retournée comme celle d’un vrai dos, elle ne prenait que le ciel : un filet clair, en pointillé, le long des arêtes.
     Et le vrai dos d’une tôle, à l’abri dessous, ne reçoit qu’un peu plus de la moitié du jour : le creux cuit est celui de l’endroit, en plein ciel */
  var G_TRANCHE = '#include <normal_fragment_begin>\n  if ( ! gl_FrontFacing && dot( normal, vViewPosition ) < 0.0 ) { normal = - normal; nonPerturbedNormal = normal; faceDirection = 1.0; }\n#ifndef Q_PILOTE\n  if ( faceDirection < 0.0 ) qAO = 0.30 + 0.35 * qAO;\n#endif';
  /* genre : 'plein' | 'verre' | 'pilote' ; variante : fondu */
  function matiere(THREE, u, genre, fondu, habiller, grain, propre, couches) {
    var verre = genre === 'verre', fant = genre.indexOf('fantome') > 0, m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, side: verre ? THREE.FrontSide : THREE.DoubleSide, transparent: verre || fant, opacity: verre ? 0.22 : 1, depthWrite: !verre && !fant });
    m.defines.Q_GENRE = 1; if (genre.indexOf('pilote') === 0) m.defines.Q_PILOTE = 1; if (verre) m.defines.Q_VERRE = 1; if (fondu) m.defines.Q_FONDU = 1; if (fant) m.defines.Q_FANTOME = 1; if (grain) m.defines.Q_GRAIN = 1; if (propre) m.defines.Q_PROPRE = 1; if (couches) m.defines.Q_COUCHES = 1; if (fondu && genre === 'pilote') m.defines.Q_OEIL = 1; if (u.uqCaisse && habiller && genre === 'plein') m.defines.Q_CARTE = 1;
    m.name = 'machine ' + genre + (fondu ? ' fondu' : ''); if (fant) m.forceSinglePass = true;                                      /* sinon three dessine le dos, puis la face */
    m.onBeforeCompile = function (s) {
      var n, f; for (n in u) s.uniforms[n] = u[n]; if (fondu) s.uniforms.uqFondu = { value: fondu };
      s.vertexShader = G_SOMMET + '\n' + s.vertexShader.replace('#include <beginnormal_vertex>', 'qPoser();\n  vec3 objectNormal = qNor;').replace('#include <begin_vertex>', 'vec3 transformed = qPos;').replace('#include <project_vertex>', '#include <project_vertex>\n' + G_OEIL + G_SANGLE)
        .replace('#include <shadowmap_vertex>', '#include <shadowmap_vertex>\n#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\n  vDirectionalShadowCoord[ 0 ].z += uqTolere;\n#endif');          /* la tolérance de la carte du monde (1,20 m) ramenée à la nôtre */
      f = s.fragmentShader.replace('#include <map_fragment>', G_TRAME + '  diffuseColor.rgb = qMatiere();')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = ' + (verre ? '0.05' : 'qRug') + ';').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = qMet;')
        .replace('#include <normal_fragment_begin>', G_TRANCHE).replace('#include <normal_fragment_maps>', G_CADRE).replace('#include <emissivemap_fragment>', G_LUEUR)
        .replace('#include <lights_fragment_begin>', G_VU + '#include <lights_fragment_begin>\n  material.roughness = qRu;\n' + G_CREUX)            /* avant que le décor n’ajoute ses phares */
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= qAO * qRel; reflectedLight.indirectSpecular *= computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), qAO, material.roughness );\n' + G_METAL + (fant ? ' reflectedLight.directDiffuse = reflectedLight.indirectDiffuse = reflectedLight.directSpecular = reflectedLight.indirectSpecular = vec3( 0.0 );' : ''));
      if (verre) f = f.replace('#include <opaque_fragment>', '{ float qa = diffuseColor.a; diffuseColor.a = clamp( mix( qa, 0.85, pow( 1.0 - saturate( dot( nonPerturbedNormal, geometryViewDir ) ), 5.0 ) ) + 0.6 * dot( totalSpecular + totalEmissiveRadiance, vec3( 0.33 ) ), 0.0, 1.0 ); outgoingLight -= totalDiffuse * ( 1.0 - qa / diffuseColor.a ); }\n  #include <opaque_fragment>');      /* de biais, une vitre montre le ciel plus que ce qu’elle couvre ; selon sa forme, pas selon la planche de relief, qui barrait les feux d’un trait noir */
      s.fragmentShader = f.replace('#include <common>', '#include <common>\nprecision mediump sampler3D;').replace('#include <packing>', '#include <packing>\n' + G_FOND);
    };
    m.customProgramCacheKey = function () { return 'machine-' + genre + (fondu ? '-f' : '') + (grain ? '-g' : '') + (propre ? '-o' : '') + (couches ? '-c' : '') + (u.uqCaisse && habiller && genre === 'plein' ? '-t' : ''); };
    return habiller ? habiller(m) : m;
  }
  /*
   * Le halo des lampes : ce qu’un œil et un objectif ajoutent autour d’une lumière vive. Un petit carré par lampe, tourné vers la caméra, tous dans un seul appel ; plus fort quand on est dans l’axe, éteint de dos.
   * De loin il garde quelques points de large : la nuit, un feu se voit d’un kilomètre. uqHalo : mètres par point à un mètre, part de nuit
   * Il se forme dans l’œil, pas sur la machine : la nuit, le carré vient à notre rencontre, plus petit d’autant, et ni l’aile ni le pare-buffle ne le découpent ; il s’éteint avant que le nez ne cache la lampe (75 degrés)
   */
  function haloDe(THREE, feux, u, habiller) {
    var L = Object.keys(feux).map(function (k) { return feux[k]; }).filter(function (q) { return q.n > 3; }), n = L.length, C = new Float32Array(16 * n), N = new Float32Array(12 * n), K = new Float32Array(16 * n), I = new Uint16Array(6 * n), g, m, q; if (!n) return null;
    L.forEach(function (q, i) {
      var j, d, t = 0.25 * (q.haut[0] - q.bas[0] + q.haut[1] - q.bas[1]), e = borne((q.haut[0] - q.bas[0] + 0.12) / (q.haut[1] - q.bas[1] + 0.12), 1, 1.5); unit(q.d, q.d);
      for (j = 0; j < 4; j++) { for (d = 0; d < 3; d++) { C[16 * i + 4 * j + d] = q.c[d] / q.n; N[12 * i + 3 * j + d] = q.d[d]; } C[16 * i + 4 * j + 3] = q.piece; K[16 * i + 4 * j] = j & 1 ? e : -e; K[16 * i + 4 * j + 1] = j & 2 ? 1 : -1; K[16 * i + 4 * j + 2] = q.genre; K[16 * i + 4 * j + 3] = (q.genre === 2 ? 0.13 : 0.24) + t; }
      I.set([4 * i, 4 * i + 1, 4 * i + 2, 4 * i + 2, 4 * i + 1, 4 * i + 3], 6 * i);
    });
    g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * n), 3)); g.setAttribute('aqC', new THREE.BufferAttribute(C, 4)); g.setAttribute('aqN', new THREE.BufferAttribute(N, 3)); g.setAttribute('aqK', new THREE.BufferAttribute(K, 4)); g.setIndex(new THREE.BufferAttribute(I, 1));
    m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uqOs: u.uqOs, uqLampes: u.uqLampes, uqHalo: u.uqHalo },
      vertexShader: ['attribute vec4 aqC;', 'attribute vec3 aqN;', 'attribute vec4 aqK;', 'uniform vec4 uqOs[ 192 ];', 'uniform vec4 uqLampes;', 'uniform vec4 uqHalo;', 'varying vec2 vC;', 'varying vec3 vT;', 'void main() {',
        '  int i = int( aqC.w + 0.5 ) * 3; vec4 p = vec4( aqC.xyz, 1.0 ), a = uqOs[ i ], b = uqOs[ i + 1 ], c = uqOs[ i + 2 ]; vec3 n = vec3( dot( a.xyz, aqN ), dot( b.xyz, aqN ), dot( c.xyz, aqN ) );',
        '  vec4 mvPosition = modelViewMatrix * vec4( dot( a, p ), dot( b, p ), dot( c, p ), 1.0 ); float d = length( mvPosition.xyz ); vec3 o = - mvPosition.xyz / d; float f = dot( normalize( normalMatrix * n ), o ), w = aqK.w * ( aqK.z > 1.5 ? mix( 0.62, 1.0, uqHalo.y ) : 1.0 ), r = max( min( w, 0.13 * d ), 3.0 * uqHalo.x * d );',          /* en plein jour, le halo rouge ne déborde pas de son feu : il rosissait la croupe */
        '  bool rouge = aqK.z > 1.5; float e = ( rouge ? uqLampes.y * mix( 0.030, 0.49, uqHalo.y ) : uqLampes.x * mix( 0.022, mix( 0.10, 0.50, smoothstep( 0.80, 0.98, f ) ), uqHalo.y ) ) * smoothstep( mix( 0.0, 0.25, uqHalo.y ), mix( 0.75, 0.55, uqHalo.y ), f ) * mix( 0.45, 1.0, pow( max( f, 0.0 ), 6.0 ) ) * min( 1.0, w * w / ( r * r ) ) * min( 8.0, 1.0 + 0.035 * d );',
        '  vC = sign( aqK.xy ); vT = ( rouge ? vec3( 1.0, 0.045, 0.02 ) : vec3( 1.0, 0.90, 0.74 ) ) * e; float t = min( mix( 0.12, 0.45, uqHalo.y ), 0.4 * d ); mvPosition.xyz += o * t; mvPosition.xy += aqK.xy * ( e > 0.0 ? r * ( 1.0 - t / d ) : 0.0 ); gl_Position = projectionMatrix * mvPosition;', '  #include <fog_vertex>', '}'].join('\n'),
      fragmentShader: 'varying vec2 vC;\nvarying vec3 vT;\nvoid main() {\n  float r = dot( vC, vC ); if ( r > 1.0 ) discard; float b = 1.0 - r; b *= b; gl_FragColor = vec4( vT * ( 0.8 * exp( - 13.0 * r ) + 0.45 * b * b * exp( - 4.5 * r ) ), 1.0 );\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}' });
    m.name = 'machine halo'; m.customProgramCacheKey = function () { return 'machine-halo'; }; q = new THREE.Mesh(g, habiller ? habiller(m, { additif: true }) : m); q.name = m.name; q.matrixAutoUpdate = false; q.renderOrder = 4; q.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.75, 0), 2.6); q.visible = false; q.userData.octets = C.byteLength + N.byteLength + K.byteLength + I.byteLength + 48 * n;
    return q;
  }
  /* la même maille, vue du soleil : sa profondeur seule, dans la carte d’ombre propre. uqRentre : ce dont on rentre les roues de loin (m), plus grossières que celles qu’elles ombrent */
  function matiereProfil(THREE, u, pilote) {
    var m = new THREE.ShaderMaterial({ uniforms: u, side: THREE.DoubleSide, vertexShader: G_SOMMET.replace('void qPoser()', 'uniform mat4 uqVersO;\nuniform float uqRentre;\nvoid qPoser()') + '\nvoid main() {\n  qPoser();\n#ifndef Q_PILOTE\n  if ( aqB.w > 0.5 ) qPos -= uqRentre * qNor;\n#endif\n  gl_Position = uqVersO * vec4( qPos, 1.0 );\n}', fragmentShader: 'void main() { gl_FragColor = vec4( 1.0 ); }' });
    m.defines = { Q_OMBRE: 1 }; if (pilote) m.defines.Q_PILOTE = 1; m.colorWrite = false; m.toneMapped = false; m.name = 'machine profil'; return m;
  }
  function matiereOmbre(THREE, u, pilote) {
    var m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); m.defines = { Q_OMBRE: 1 }; if (pilote) m.defines.Q_PILOTE = 1; m.name = 'machine ombre';
    m.onBeforeCompile = function (s) { var n; for (n in u) s.uniforms[n] = u[n]; s.vertexShader = G_SOMMET + '\n' + s.vertexShader.replace('#include <begin_vertex>', 'qPoser();\n  vec3 transformed = qPos;'); };
    m.customProgramCacheKey = function () { return 'machine-ombre' + (pilote ? '-p' : ''); };
    return m;
  }

  /* ================================================================== 8. un véhicule */
  var LOIN_ = 60, PRES_ = 70, FONDU_ = 0.35;                   /* hauteur à l’écran, en points réels, sous laquelle le modèle de loin suffit, au-dessus de laquelle le proche revient ; durée du passage (s) */
  var RV = f64(9), P1 = f64(3), P2 = f64(3), P3 = f64(3), P4 = f64(3), QV = f64(4);

  function rotation(o, x, y, z, w) {
    o[0] = 1 - 2 * (y * y + z * z); o[1] = 2 * (x * y - z * w); o[2] = 2 * (x * z + y * w); o[3] = 2 * (x * y + z * w); o[4] = 1 - 2 * (x * x + z * z); o[5] = 2 * (y * z - x * w); o[6] = 2 * (x * z - y * w); o[7] = 2 * (y * z + x * w); o[8] = 1 - 2 * (x * x + y * y);
  }
  function versMonde(o, r, v) { var x = v[0], y = v[1], z = v[2]; o[0] = r[0] * x + r[1] * y + r[2] * z; o[1] = r[3] * x + r[4] * y + r[5] * z; o[2] = r[6] * x + r[7] * y + r[8] * z; return o; }
  function versCaisse(o, r, v) { var x = v[0], y = v[1], z = v[2]; o[0] = r[0] * x + r[3] * y + r[6] * z; o[1] = r[1] * x + r[4] * y + r[7] * z; o[2] = r[2] * x + r[5] * y + r[8] * z; return o; }
  function pow22(x) { return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }
  /* la couleur choisie au menu, telle qu’on doit la voir en plein soleil : divisée par le gris moyen des panneaux de la planche (celui de deux machines est à part), et tenue sous un, sans quoi l’image la blanchit */
  var GRIS = { grillon: 0.39, sauterelle: 0.33 };
  function teinte(THREE, c, gris) { var k = new THREE.Color(c), l = 0.2126 * k.r + 0.7152 * k.g + 0.0722 * k.b, g = 0.56 / gris; function t(x) { return g * max(0, l + 1.04 * (x - l)); } return new THREE.Vector3(t(k.r), t(k.g), t(k.b)); }

  /* ---- l’écran du guidon : une petite toile, repeinte huit fois par seconde au plus sous les yeux du pilote, cinq pour qui la voit de près, et seulement si ce qu’elle montre a changé */
  var CHIFFRES = []; (function () { for (var i = 0; i < 200; i++) CHIFFRES.push(String(i)); })();
  var ROUES_X = [184, 226, 184, 226], ROUES_Y = [100, 100, 138, 138];
  function creerEcran(THREE, quatre) {
    var L = 256, H = 160, doc = root.document, c, g, t, vu = new Float64Array(8), T = 9; if (!doc || !doc.createElement) return null;
    c = doc.createElement('canvas'); c.width = L; c.height = H; g = c.getContext('2d', { alpha: false, willReadFrequently: true }) || c.getContext('2d'); if (!g) return null;
    var POLICE = ' "Helvetica Neue", Arial, sans-serif', GROS = taille('88', 160), CENT = taille('188', 164), HAUT = '700 68px' + POLICE, MOYEN = '700 56px' + POLICE, PETIT = '600 20px' + POLICE;
    /* dans l’œil du pilote, la vitesse n’est écrite que là : aussi haute que l’écran le permet, dans une police aux chiffres étroits. Deux roues motrices : pas de schéma des quatre, mais le rapport plus grand, en haut et en bleu (blanc et sur la même ligne, 26 puis 2 se lirait 262) */
    function taille(mot, place) { g.font = '700 100px' + POLICE; var l = g.measureText ? g.measureText(mot).width : 0; return '700 ' + (l > 0 ? min(140, floor(100 * place / l)) : 100) + 'px' + POLICE; }
    t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.name = 'machines : écran'; vu.fill(-9);
    function peindre(vit, rap, gamme, mode, reg, patine) {
      var i, x, on; g.fillStyle = '#05080a'; g.fillRect(0, 0, L, H);
      for (i = 0; i < 24; i++) { on = i < reg; g.fillStyle = on ? (i > 20 ? '#ff4a33' : i > 17 ? '#ffb13b' : '#dfeaee') : '#17222a'; g.fillRect(12 + i * 9.75, 8, 6.6, 12); }
      g.textBaseline = 'alphabetic'; g.textAlign = 'right'; g.fillStyle = '#f3f8fa'; g.font = vit > 99 ? CENT : GROS; g.fillText(CHIFFRES[vit], 170, vit > 99 ? 114 : 128); g.fillStyle = '#8ea2ac'; g.font = PETIT; g.fillText('km/h', 168, 150);
      g.fillStyle = gamme === 'L' || rap === 'R' ? '#ffb13b' : quatre ? '#dfeaee' : '#7cc4f2'; g.textAlign = 'center'; g.font = quatre ? MOYEN : HAUT; g.fillText(typeof rap === 'number' ? CHIFFRES[rap] : rap, quatre ? 205 : 214, quatre ? 82 : 88);
      g.textAlign = 'left'; g.font = PETIT; g.fillStyle = mode === 2 ? '#ffb13b' : mode ? '#dfeaee' : '#8ea2ac'; g.fillText(mode === 2 ? 'BLOC' : mode ? '4RM' : '2RM', 14, 150); t.needsUpdate = true; if (!quatre) return;
      g.fillStyle = mode ? '#dfeaee' : '#33444e'; g.fillRect(184, 98, 42, 3); g.fillRect(203.5, 100, 3, 38); g.fillStyle = '#dfeaee'; g.fillRect(184, 136, 42, 3);
      for (i = 0; i < 4; i++) { x = ROUES_X[i]; g.fillStyle = patine & 1 << i ? '#ff7a2e' : i > 1 || mode ? '#dfeaee' : '#33444e'; g.fillRect(x - 5, ROUES_Y[i] - 10, 10, 20); }
      if (mode === 2) { g.fillStyle = '#ffb13b'; g.fillRect(199, 93, 12, 12); g.fillRect(199, 131, 12, 12); }
    }
    return { texture: t, octets: reductions(L, H, 4), maj: function (v, dt, pas) {                                /* pas : secondes entre deux envois ; de loin, personne ne le lit */
      var B = v.boite || vu, X = v.transmission || vu, r = B.rapport, vit = min(199, Math.round(abs(nb(v.vitesse, 0)) * 3.6)), mode = X.mode === '4rm' ? 1 : X.mode === '2rm' ? 0 : 2, reg = Math.round(24 * borne(nb(v.moteur && v.moteur.regime, 0), 0, 1)), code, p = 0, i;
      T += dt; if (T < pas && vu[0] >= 0) return; if (quatre) for (i = 0; i < 4; i++) if (nb(v.roues[i].patine, 0) > 0.35) p |= 1 << i;
      code = typeof r === 'number' ? r : r === 'H' ? 20 : r === 'L' ? 21 : r === 'R' ? 22 : r === 'N' ? 23 : 24;
      if (vu[0] === vit && vu[1] === code && vu[2] === mode && vu[3] === reg && vu[4] === p && vu[5] === (B.gamme === 'L' ? 1 : 0)) return;
      T = 0; vu[0] = vit; vu[1] = code; vu[2] = mode; vu[3] = reg; vu[4] = p; vu[5] = B.gamme === 'L' ? 1 : 0; peindre(vit, r === undefined ? 'N' : r, B.gamme, mode, reg, p);
    } };
  }

  /*
   * Le sol qu’on voit n’est pas partout celui de la physique. Le décor ne dessine le détail fin qu’autour de la machine suivie et l’efface de 17,5 à 25 m d’elle (quad-decor.js, dansFenetre) ;
   * plus loin il montre le relief de base, quatre à cinq centimètres à côté d’ordinaire, trente au pire. Machines lointaines et pilotes à terre se posent donc sur ce qu’on voit.
   * Les rochers et les ponts, dessinés partout à leur vraie place, n’y changent rien. La machine suivie : la plus proche de la caméra parmi celles qui ne sont ni de loin ni fantômes.
   */
  /* le soleil de la scène : la lampe directionnelle qui porte ombre */
  function soleilDe(ob) { var s = null; while (ob.parent) ob = ob.parent; ob.traverse(function (x) { if (!s && x.isDirectionalLight && x.castShadow) s = x; }); return s; }
  var NEZ = f64(3), CIEL = f64(3); NEZ[2] = 1; CIEL[1] = 1;                                                       /* points de côté de la carte d’ombre propre */

  var NET = 17.5, FLOU = 25, SUIVIE = { qui: null, x: 0, z: 0, d: 0 }, SONDE = { h: 0, t: 0, m: 0, tasse: 0, objet: -1 };

  /* les adversaires tout proches : deux au plus à la fois ont de vraies roues ; le premier, en qualité haute, a tout du modèle proche. Par machine : hauteur à l’écran, et si
     on la voit ; sinon elle ne garde sa place que tant que personne de visible n’en veut : sur une grille, ceux qui sont sous la caméra ou derrière elle prenaient les roues de celui d’à côté */
  var PROCHES = [null, null], HAUTS = f64(2), VRAI = 130, FAUX = 110;
  function guichet(m, h, vu) {                                 /* → la place de m, ou −1 */
    var i; for (i = 0; i < 2; i++) if (PROCHES[i] === m) { HAUTS[i] = vu ? h : 0; if (h >= FAUX) return i; PROCHES[i] = null; return -1; }
    if (h < VRAI) return -1; i = !PROCHES[0] ? 0 : !PROCHES[1] ? 1 : HAUTS[0] < HAUTS[1] ? 0 : 1; if (PROCHES[i] && (!vu || h < 1.4 * HAUTS[i])) return -1;
    PROCHES[i] = m; HAUTS[i] = vu ? h : 0; return i;
  }

  function monter(id, o, R, RP) {
    var THREE = o.THREE, M = R.meta, mec = R.mec, COTE_ = o.qualite === 'haute' ? 1536 : 1024, fantome = o.fantome ? new THREE.Color(o.fantome === true ? '#9fdcff' : o.fantome) : null, loinSeul = !!o.loin || !!fantome, sol = o.sol || null, mort = false, m = { id: id }, groupe = new THREE.Group(), k, i;
    var OS = new Float32Array(12 * NOS), X = f64(12 * NOS), G = f64(9 * NOS), e = etatPieces(), roue = new Float32Array(16), axe = new Float32Array(16), bas = new Float32Array(16), profil = new Float32Array(108), W = R.maille.pneus;
    var boite = new Float32Array([M.boite[0][0], M.boite[0][1], M.boite[0][2], M.boite[1][0] - M.boite[0][0], M.boite[1][1] - M.boite[0][1], M.boite[1][2] - M.boite[0][2]]);
    var lampes = new THREE.Vector4(0, 0, 0, 0.6), sale = new THREE.Vector4(0, 0, 0, 1), eau = new THREE.Vector4(-9, 0, 0, 0), haut = new THREE.Vector3(0, 1, 0), terre = new THREE.Vector3(0.10, 0.062, 0.036), poudre = new THREE.Vector3(0.36, 0.28, 0.20), biais = { value: 0 }, chaine = { value: 0 }, bruit = R.reserve.bruit, ecran = !loinSeul && M.ecran ? creerEcran(THREE, W.quatre) : null;
    var essieux = new THREE.Vector4(0, 0, 0, 0); for (k = 0; k < 4; k++) if (mec.roues[k] >= 0) { i = 3 * mec.roues[k]; if (k < 2) essieux.x += mec.piv[i + 2] / 2; else essieux.y += mec.piv[i + 2] / 2; essieux.z += mec.piv[i + 1] / 4; essieux.w += W.rayons[k] / 4; }                      /* au repos : avant, arrière, hauteur, rayon */
    var uM = { uqOs: { value: OS }, uqBoite: { value: boite }, uqRoue: { value: roue }, uqAxe: { value: axe }, uqBas: { value: bas }, uqSol: { value: profil }, uqBiais: biais, uqChaine: chaine, uqCoul: R.u.coul, uqRelief: R.u.relief, uqBruit: bruit, uqGrain: R.reserve.grain, uqTeinte: { value: teinte(THREE, o.couleur || '#d8662c', M.gris || GRIS[M.id] || 0.61) },
      uqVersO: { value: new THREE.Matrix4() }, uqOmbre: { value: null }, uqOmbreP: { value: new THREE.Vector4(1 / COTE_, 1 / COTE_, 0.005, 0) }, uqTolere: { value: 0 }, uqRentre: { value: 0.04 }, uqHalo: { value: new THREE.Vector4(0.003, 0.5, 0, 0) },
      uqLampes: { value: lampes }, uqSale: { value: sale }, uqJets: { value: essieux }, uqEau: { value: eau }, uqHaut: { value: haut }, uqTerre: { value: terre }, uqPoudre: { value: poudre }, uqEcran: { value: ecran ? ecran.texture : null }, uqFant: { value: new THREE.Vector4(0, 0, 0, 1) } }; if (id === 'tarasque' && sol && o.carte && !loinSeul) { uM.uqCaisse = { value: new THREE.Matrix4() }; uM.uPis = o.carte.uPis; uM.uPisG = o.carte.uPisG; }
    var jeter = [], mailles = [], P = null, P2_ = null, auLoin = loinSeul, saute = true, taille = new THREE.Vector2(), dessine = 0, vueDe = null, dansOeil = false;
    /* ce qui vit d’une image à l’autre : des nombres rangés dans un tableau, pour que rien ne se crée en roulant */
    var A = f64(32), AX = 0, AY = 1, AZ = 2, VX = 3, VY = 4, VZ = 5, PHA = 6, PHB = 7, CABLE = 8, PHARE = 9, FORCE = 10, FREIN = 11, PIX = 12, FOND = 13, HVUE = 14, BOUE = 15, POUDRE = 16, SEC = 17, LIGNE = 18, TREMPE = 19, PLUIE = 20, EXPO = 21, BRA = 22, PIXV = 26, DECAL = 27, LAVE = 28, LAVY = 29, NUEE = 30, LUEUR = 31;
    A[FOND] = 1; A[CABLE] = -1; A[FORCE] = -1; A[SEC] = 1; A[LIGNE] = -9; A[EXPO] = A[LUEUR] = 1;
    groupe.name = 'machine ' + id; groupe.rotation.order = 'YXZ';

    /*
     * ---- l’ombre propre. La carte du monde couvre vingt-quatre mètres et pardonne 1,20 m : elle ne sait rien d’un guidon, d’un bras ou d’un pare-buffle. La machine et son pilote ont donc la leur, ajustée
     * à eux seuls : deux à trois millimètres par point, dans leur propre repère. Eux seuls la lisent, le sol garde celle du monde. Dessinée par m.maj, avant l’image : jamais de changement de cible au milieu d’un rendu.
     * En « haute », 1 536 points de côté (7 Mo) : à 2 048, douze, et six machines à l’Estérel passeraient les 160 Mo.
     */
    var propre = null, soleil_ = null, cherche = 0, LS = f64(3), U1 = f64(3), U2 = f64(3), BAS_ = f64(3), HAUT_ = f64(3);
    if (o.renderer && !loinSeul && o.qualite !== 'eco') propre = (function () {
      var r = o.renderer, p = new THREE.DepthTexture(COTE_, COTE_, THREE.UnsignedShortType), c, s = new THREE.Scene(), cc = new THREE.Color(), al = r.getClearAlpha(), av = r.getRenderTarget(); p.compareFunction = THREE.LessEqualCompare; p.minFilter = p.magFilter = THREE.LinearFilter;
      c = new THREE.WebGLRenderTarget(COTE_, COTE_, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthTexture: p, depthBuffer: true, stencilBuffer: false });
      r.getClearColor(cc); r.setRenderTarget(c); r.setClearColor(0xffffff, 1); r.clear(); r.setRenderTarget(av); r.setClearColor(cc, al); uM.uqOmbre.value = p; s.matrixWorldAutoUpdate = false;
      return { cible: c, scene: s, oeil: new THREE.Camera(), octets: COTE_ * COTE_ * 3, mettre: function (res, u, pilote, p) {
        var mat = matiereProfil(THREE, u, pilote), g = res.maille.geo, q = new THREE.Mesh(ombrable(THREE, res, pilote, p[0], p[1], pilote ? 0.02 : 0.015), mat), f = new THREE.Mesh(g, mat);
        q.frustumCulled = f.frustumCulled = q.matrixAutoUpdate = f.matrixAutoUpdate = f.visible = false; f.onBeforeRender = function () { g.setDrawRange(p[0], p[1]); }; jeter.push(mat); s.add(q, f);
      }, entiere: function (k) { var i; for (i = 0; i < s.children.length; i++) s.children[i].visible = !(i & 1) !== k; uM.uqRentre.value = k ? 0 : 0.04; } };          /* dans les yeux du pilote, à soixante centimètres du guidon, la maille entière */
    })();
    function ombrer(dt) {
      var u = uM.uqOmbreP.value, r = o.renderer, l, i, k, a, b, c, t, h1, h2, h3, av, ef, w = 0, T;
      cherche -= dt; if (!soleil_ || !soleil_.parent) { soleil_ = null; if (cherche <= 0 && groupe.parent) { soleil_ = soleilDe(groupe); cherche = 2; } }
      l = soleil_; k = l ? 1 - lisse(0.55, 1.1, l.intensity * (l.color.r + l.color.g + l.color.b) / 3 * A[EXPO]) : 0.5;                         /* la pleine lune donne 0,53 à l’image, la pluie de l’après-midi 1,1, le soleil 4 */
      uM.uqHalo.value.y = k; if (!l || !(l.intensity * (l.color.r + l.color.g + l.color.b) > 0.01)) { u.w = 0; uM.uqTolere.value = 0; return; }
      if (propre) w = auLoin ? 1 - A[FOND] : A[FOND];
      a = l.shadow.camera; uM.uqTolere.value = -l.shadow.bias - melange(0.07, 1.2, w) / (a.far - a.near); u.w = w; if (!(w > 0)) return;             /* de loin, la carte du monde suffit, à sept centimètres près ; de près, elle ne garde que les ombres des autres */
      LS[0] = l.position.x - l.target.position.x; LS[1] = l.position.y - l.target.position.y; LS[2] = l.position.z - l.target.position.z; versCaisse(LS, RV, LS); unit(LS, LS);
      vect(U1, NEZ, LS); if (norme(U1) < 0.25) vect(U1, CIEL, LS); unit(U1, U1); vect(U2, LS, U1);
      for (i = 0; i < 3; i++) { BAS_[i] = M.boite[0][i] - 0.06; HAUT_[i] = M.boite[1][i] + 0.06; } BAS_[1] -= 0.16;                                /* roues pendantes comprises */
      if (P) P.cadre(BAS_, HAUT_); if (P2_) P2_.cadre(BAS_, HAUT_);
      a = (BAS_[0] + HAUT_[0]) / 2; b = (BAS_[1] + HAUT_[1]) / 2; c = (BAS_[2] + HAUT_[2]) / 2; h1 = h2 = h3 = 0.01; for (i = 0; i < 3; i++) { t = (HAUT_[i] - BAS_[i]) / 2; h1 += abs(U1[i]) * t; h2 += abs(U2[i]) * t; h3 += abs(LS[i]) * t; }
      uM.uqVersO.value.set(U1[0] / h1, U1[1] / h1, U1[2] / h1, -(U1[0] * a + U1[1] * b + U1[2] * c) / h1, U2[0] / h2, U2[1] / h2, U2[2] / h2, -(U2[0] * a + U2[1] * b + U2[2] * c) / h2, -LS[0] / h3, -LS[1] / h3, -LS[2] / h3, (LS[0] * a + LS[1] * b + LS[2] * c) / h3, 0, 0, 0, 1);
      u.z = 0.003 + 6 * max(h1, h2) / COTE_;                                                                                    /* on lit trois points au-dessus de la tôle : juste ce qu’il faut pour qu’elle ne s’ombre pas elle-même ; à moins, des dents de scie couraient sur les ailes */
      av = r.getRenderTarget(); ef = r.autoClear; r.autoClear = true; r.setRenderTarget(propre.cible); r.render(propre.scene, propre.oeil); r.setRenderTarget(av); r.autoClear = ef;
    }

    /* ---- mailles : le même tableau de sommets, d’autres plages d’indices. Un ensemble : la maille ordinaire, et ses doubles tramés (0 ordinaire, 1 proche ou partielle, 2 de loin) */
    function plage(L, a, b, fin) { var d = L[a + fin], f = b ? L[b + fin] : d; return [d[0], f[0] + f[1] - d[0]]; }
    function ensemble() { return { liste: [null, null, null], proche: new THREE.Vector3(1, 1, 0), loin: new THREE.Vector3(0, -1, 0), viser: null, entier: true, partiel: false, fant: null }; }
    function maille(E, role, res, genre, u, pres, loin, ombre) {
      var mat = matiere(THREE, u, genre, role === 1 ? E.proche : role === 2 ? E.loin : null, o.habiller, res.grain && genre === 'plein' && role < 2, !!propre && genre !== 'verre', !!res.couches), q = new THREE.Mesh(res.maille.geo, mat), g = res.maille.geo, d;
      q.name = mat.name; q.matrixAutoUpdate = false; q.receiveShadow = genre !== 'verre' && !fantome; q.castShadow = !!ombre; q.renderOrder = genre === 'verre' ? 1 : fantome ? 3 : 0; q.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.75, 0), 1.9);
      if (ombre) { d = matiereOmbre(THREE, u, genre.slice(0, 6) === 'pilote'); q.customDepthMaterial = d; jeter.push(d); q.onBeforeShadow = function () { var p = loin(); g.setDrawRange(p[0], p[1]); }; }
      q.onBeforeRender = function (renderer, scene, camera) {
        var p; if (role === 0 && genre !== 'verre') { mesurer(renderer, camera); if (E.viser) E.viser(camera); } p = (role === 2 ? true : role === 1 && !E.partiel ? false : auLoin) ? loin() : pres(); if (res.attente) res.attente(renderer);
        g.setDrawRange(p[0], role === 0 && !E.entier ? 0 : p[1]); if (role === 0 && genre === 'plein') dessine = p[1] / 3;
        if (fantome && role === 0) { d = 1 / A[EXPO]; uM.uqFant.value.set(fantome.r * d, fantome.g * d, fantome.b * d, A[LUEUR]); }
      };
      jeter.push(mat); mailles.push(q); groupe.add(q); if (genre !== 'verre') E.liste[role] = q; return q;
    }
    /* le fantôme se dessine en deux temps : sa profondeur seule, puis sa lueur ; on n’en voit que la peau */
    function fond(E, res, u, pilote, loin) {
      var mat = matiereOmbre(THREE, u, pilote), q = new THREE.Mesh(res.maille.geo, mat); mat.colorWrite = false; mat.transparent = mat.forceSinglePass = true; mat.side = THREE.DoubleSide; mat.polygonOffset = true; mat.polygonOffsetFactor = 1; mat.polygonOffsetUnits = 2; q.renderOrder = 2; q.matrixAutoUpdate = false; q.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.75, 0), 1.9); q.name = 'machine fond';
      q.onBeforeRender = function () { var p = loin(); res.maille.geo.setDrawRange(p[0], p[1]); }; jeter.push(mat); mailles.push(q); groupe.add(q); E.fant = q; return q;
    }
    function mesurer(renderer, camera) {                       /* points réels par mètre, à la distance de la machine */
      var rt = renderer.getRenderTarget(), c = camera.matrixWorld.elements, x = c[12] - A[AX], y = c[13] - A[AY], z = c[14] - A[AZ]; if (!camera.isPerspectiveCamera || (vueDe ? camera !== vueDe : camera.fov === 90 && camera.aspect === 1)) return;                   /* pas les faces d’un cube de reflets */
      A[HVUE] = rt ? rt.height : renderer.getDrawingBufferSize(taille).y; uM.uqHalo.value.x = 2 / (camera.projectionMatrix.elements[5] * A[HVUE]); A[PIX] = camera.projectionMatrix.elements[5] * A[HVUE] / 2 / max(0.3, sqrt(x * x + y * y + z * z)); A[EXPO] = max(0.05, nb(renderer.toneMappingExposure, 1)); lampes.w = 0.62 / A[EXPO];
      x = A[PIX] * (P ? 1.75 : 1.2); if (!loinSeul && A[FOND] >= 1 && (auLoin ? x > 1.5 * PRES_ : x < LOIN_ / 1.5)) auLoin = !auLoin;                               /* la vue vient de changer d’un coup : tout de suite le bon modèle */
    }
    /* montrer un ensemble : entier, en passage d’un modèle à l’autre, ou en train de paraître (présence 0..1) */
    function montrer(E, la) {
      var l = E.liste, f = A[FOND], fondu = f < 1 && !!l[2]; E.partiel = la < 0.999; E.entier = !E.partiel && !fondu; E.proche.x = E.partiel ? la : E.entier ? 1 : auLoin ? 1 - f : f; E.loin.x = E.proche.x;
      l[0].visible = la > 0.02; l[0].castShadow = !fantome && la > 0.5 && (!loinSeul || !A[HVUE] || A[PIX] > 40); if (l[1]) l[1].visible = la > 0.02 && !E.entier; if (l[2]) l[2].visible = !E.partiel && fondu; if (E.fant) E.fant.visible = la > 0.02;
    }
    var L = R.maille.lots, vPlein = plage(L, 'plein', null, ''), vVerre = plage(L, 'verre', null, ''), vLoin = plage(L, 'plein', 'verre', 'L'), vLoinP = plage(L, 'plein', null, 'L'), rival = loinSeul && !fantome && o.qualite !== 'eco', vPres = rival ? L.mi.slice() : vPlein, vSiege = L.sieges, EM = ensemble(), verre = null;
    function f(p) { return function () { return p; }; }
    if (fantome) fond(EM, R, uM, false, f(vLoin));
    maille(EM, 0, R, fantome ? 'plein fantome' : 'plein', uM, f(vPres), f(loinSeul ? vLoin : vLoinP), !fantome);
    if (!fantome) maille(EM, 1, R, 'plein', uM, f(vPres), f(loinSeul ? vLoin : vLoinP), false);
    if (rival) maille(EM, 2, R, 'plein', uM, f(vPres), f(vLoin), false);
    if (propre) propre.mettre(R, uM, false, L.plein);
    if (!loinSeul) { maille(EM, 2, R, 'plein', uM, f(vPlein), f(vLoinP), false); if (vVerre[1]) verre = maille(EM, 0, R, 'verre', uM, f(vVerre), f([vLoinP[0], 0]), false); }
    var halo = fantome ? null : haloDe(THREE, R.maille.feux, uM, o.habiller); if (halo) { jeter.push(halo.geometry, halo.material); groupe.add(halo); }

    /* ---- repères */
    m.reperes = {}; Object.keys(M.reperes || {}).forEach(function (n) { var p = M.reperes[n]; m.reperes[n] = new THREE.Vector3(p[0], p[1], p[2]); });
    ['oeil', 'casque'].forEach(function (n) { if (!m.reperes[n]) m.reperes[n] = new THREE.Vector3(0, 1.6, 0.1); });
    m.monde = function (nom, s) { return s.copy(m.reperes[nom]).applyQuaternion(groupe.quaternion).add(groupe.position); };

    var outils = { RV: RV, etat: e, uniformes: uM, maille: maille, fond: fond, ensemble: ensemble, montrer: montrer, loin: loinSeul, fantome: !!fantome, rival: rival, barre: W.barre, passager: false, solVu: solVu, propre: propre, finesse: function () { return A[PIX]; } };
    if (RP && o.pilote !== false) { P = creerPilote(THREE, o, RP, R, outils); m.regard = P.regard; }
    if (RP && o.passager && mec.volant) { if (!m.reperes.oeilP) { m.reperes.oeilP = m.reperes.oeil.clone(); m.reperes.casqueP = m.reperes.casque.clone(); } P2_ = creerPilote(THREE, o, RP, R, Object.assign({}, outils, { passager: true })); if (!P) m.regard = P2_.regard; }
    if (!m.regard) m.regard = new THREE.Quaternion();

    /* ---- le sol sous les roues : vingt-sept points par roue, en mètres sous le moyeu */
    function profiler(v) {
      var k, i, j, a, s, w, R_, l, t, h, cx, cy, cz, libre, n, g, q, base, enf, Dy;
      for (k = 0; k < 4; k++) {
        base = 27 * k; if (mec.roues[k] < 0) { roue[4 * k + 3] = 1; for (i = 0; i < 27; i++) profil[base + i] = 9; continue; }
        i = mec.roues[k]; w = v.roues && v.roues[k]; R_ = W.rayons[k]; l = W.larges[k]; point(P1, X, i, mec.piv[3 * i], mec.piv[3 * i + 1], mec.piv[3 * i + 2]);
        P2[0] = mec.axe[3 * i]; P2[1] = mec.axe[3 * i + 1]; P2[2] = mec.axe[3 * i + 2]; tourner(P2, G, mec.par[i], P2); unit(P2, P2);
        P3[0] = -RV[3]; P3[1] = -RV[4]; P3[2] = -RV[5]; a = scal(P2, P3); vplus(P3, P3, P2, -a); Dy = norme(P3);          /* le bas du monde, vu de la caisse, ramené dans le plan de la roue */
        roue[4 * k] = P1[0]; roue[4 * k + 1] = P1[1]; roue[4 * k + 2] = P1[2]; roue[4 * k + 3] = R_; axe[4 * k] = P2[0]; axe[4 * k + 1] = P2[1]; axe[4 * k + 2] = P2[2]; axe[4 * k + 3] = W.talon; bas[4 * k + 3] = l;
        if (Dy < 0.4 || !w || fantome) { bas[4 * k] = 0; bas[4 * k + 1] = -1; bas[4 * k + 2] = 0; for (i = 0; i < 27; i++) profil[base + i] = 9; continue; }           /* sur le flanc : le pneu garde sa forme */
        P3[0] /= Dy; P3[1] /= Dy; P3[2] /= Dy; bas[4 * k] = P3[0]; bas[4 * k + 1] = P3[1]; bas[4 * k + 2] = P3[2]; vect(P4, P2, P3);
        versMonde(P1, RV, P1); versMonde(P2, RV, P2); versMonde(P3, RV, P3); versMonde(P4, RV, P4); cx = v.x + P1[0]; cy = v.y + P1[1]; cz = v.z + P1[2];
        if (sol && !auLoin) {
          enf = max(0, nb(w.enfonce, 0) - (sol.profondeur ? nb(sol.profondeur(cx, cz), 0) : 0)); libre = true;
          for (i = 0; i < NLONG; i++) {
            s = (i - 4) * R_ / 3.8; h = sol.hauteur(cx + P4[0] * s + P3[0] * R_, cz + P4[2] * s + P3[2] * R_, cy); t = (cy + P4[1] * s - h) / -P3[1] + enf; profil[base + 3 * i + 1] = t; if (t < R_ * 1.03) libre = false;
          }
          for (i = 0; i < NLONG; i++) for (j = 0; j < 3; j += 2) {
            q = base + 3 * i + j; if (libre) { profil[q] = profil[base + 3 * i + 1]; continue; }
            s = (i - 4) * R_ / 3.8; g = (j - 1) * l * 0.92; t = profil[base + 3 * i + 1]; t = min(t, R_); h = sol.hauteur(cx + P4[0] * s + P2[0] * g + P3[0] * t, cz + P4[2] * s + P2[2] * g + P3[2] * t, cy); profil[q] = (cy + P4[1] * s + P2[1] * g - h) / -P3[1] + enf;
          }
        } else {                                               /* sans le sol, ou de loin : le plan d’appui publié par la physique, sans jamais écraser plus de neuf centimètres */
          n = w.contact && w.ny > 0.2;
          for (i = 0; i < NLONG; i++) for (j = 0; j < 3; j++) {
            if (!n) { profil[base + 3 * i + j] = 9; continue; }
            s = (i - 4) * R_ / 3.8; g = (j - 1) * l * 0.92; h = P3[0] * w.nx + P3[1] * w.ny + P3[2] * w.nz; t = ((w.px - cx - P4[0] * s - P2[0] * g) * w.nx + (w.py - cy - P4[1] * s - P2[1] * g) * w.ny + (w.pz - cz - P4[2] * s - P2[2] * g) * w.nz) / (h < -0.2 ? h : -0.2); profil[base + 3 * i + j] = max(t, R_ - 0.09);
          }
        }
      }
    }

    /* ---- le sol qu’on voit : part du détail effacé en (x, z), hauteur pour le pilote (la machine étant déjà décalée), décalage de la machine */
    var fond_ = sol && sol.base && sol.sonde ? sol : null;
    function efface(x, z) { var a = x - SUIVIE.x, b = z - SUIVIE.z; a = a * a + b * b; return !fond_ || !SUIVIE.qui || a < NET * NET ? 0 : lisse(NET, FLOU, sqrt(a)); }
    function solVu(x, z, y) {
      var k = efface(x, z), h, b; if (!(k > 0)) return sol.hauteur(x, z, y) - A[DECAL];
      h = sol.sonde(x, z, SONDE, y).h; b = SONDE.objet < 0 ? sol.base(x, z) - h : 0; return h + (abs(b) < 0.45 ? b * k : 0) - A[DECAL];
    }
    function decaler(v, dt, camera) {
      var k, w, b, s = 0, n = 0, c, x, y, z;
      if (!loinSeul) { if (camera) { c = camera.matrixWorld.elements; x = c[12] - v.x; y = c[13] - v.y; z = c[14] - v.z; s = x * x + y * y + z * z; } if (!SUIVIE.qui || SUIVIE.qui === m || s < SUIVIE.d) { SUIVIE.qui = m; SUIVIE.d = s; SUIVIE.x = v.x; SUIVIE.z = v.z; } s = 0; }
      c = SUIVIE.qui === m ? 0 : efface(v.x, v.z); if (c > 0) for (k = 0; k < 4; k++) { w = v.roues[k]; if (!w.contact || !(abs(w.py) < 1e5)) continue; n++; b = sol.sonde(w.px, w.pz, SONDE, w.py + 0.3).objet < 0 ? sol.base(w.px, w.pz) - w.py : 0; if (abs(b) < 0.45) s += b; }
      A[DECAL] += ((n ? c * s / n : 0) - A[DECAL]) * (saute ? 1 : part(dt, 0.12)); groupe.position.y = v.y + A[DECAL];
    }

    /* ---- petites choses qui vivent : moteur, treuil, feux */
    var tremble = f64(12); tremble[0] = tremble[5] = tremble[10] = 1; e.caisse = tremble;
    function vibrer(v, dt) {
      var q = v.moteur, a = 0, s, c, r; if (q && q.marche !== false && !loinSeul) a = 0.0021 * (1 - 0.72 * lisse(1200, 4500, nb(q.tours, 1500))) * (1 + 0.6 * nb(q.charge, 0));
      A[PHA] = (A[PHA] + dt * 2 * PI * 12.7) % (2 * PI); A[PHB] = (A[PHB] + dt * 2 * PI * 19.3) % (2 * PI);
      r = a * (0.7 * sin(A[PHA]) + 0.5 * sin(A[PHB])); s = sin(r); c = cos(r); tremble[0] = c; tremble[1] = -s; tremble[3] = 0.42 * s; tremble[4] = s; tremble[5] = c; tremble[7] = 0.42 * (1 - c) + 0.28 * a * sin(A[PHA] + A[PHB]);
    }
    function freiner(v, dt) {
      var f = A[FORCE], a, s = v._s; if (f < 0) {
        f = typeof v.freins === 'number' ? v.freins : s && s.o && typeof s.o.freins === 'number' ? (s.o.parking ? 0 : s.o.freins) : -1;
        if (f < 0) { a = dt > 0 ? (sqrt(A[VX] * A[VX] + A[VZ] * A[VZ]) - sqrt(v.v.x * v.v.x + v.v.z * v.v.z)) / dt : 0; f = a > 2.2 && v.auSol ? 1 : 0; }
      }
      a = saute ? 1 : part(dt, 0.05); e.frein += (1 - pow2(1 - borne(f, 0, 1)) - e.frein) * a; e.gaz += (borne(nb(v.moteur && v.moteur.charge, 0), 0, 1) - e.gaz) * a;      /* ce que montrent les doigts ; un levier fait l’essentiel de sa course avant de serrer fort */
      A[FREIN] += ((f > 0.04 ? 1 : 0) - A[FREIN]) * part(dt, 0.045); f = 1 / A[EXPO]; lampes.x = 3.2 * A[PHARE] * f; lampes.y = (0.30 * min(1, A[PHARE]) + 0.78 * A[FREIN]) * f; lampes.z = A[FREIN];                          /* une ampoule met quelques centièmes à s’allumer ; à l’image, toutes les heures lui donnent le même éclat : plus fort, un rouge vire au rose puis au blanc */
      if (halo) halo.visible = lampes.x + lampes.y > 0.02 * f && (v.present === undefined || v.present === null || v.present === true || v.present > 0.5);
    }

    /* ---- saleté : la boue vient des roues qui tournent dans la terre mouillée, la poussière des pistes sèches ; l’eau lave jusqu’où elle monte, le soleil sèche */
    var CT = f64(3), CP = f64(3), SALIE = 0.35 /* le voile de poussière ne monte pas plus haut, et met plus de deux minutes de piste sèche à y venir : au-delà, une machine perdait sa couleur */, LIMON = { esteron: [1.06, 1.0, 0.90], esterel: [1.62, 0.87, 0.72] };                  /* la table du sol a la terre brune ; les marnes de l’Estéron sont grises, leur boue et leur poussière aussi ; la boue de l’Estérel est rouge */
    function grisonner(C, t) { var l = 0.2126 * C[0] + 0.7152 * C[1] + 0.0722 * C[2], j; for (j = 0; j < 3; j++) C[j] += (l * t[j] - C[j]) * 0.6; }
    function salete(v, dt) {
      var N = GG.sim.quadSol && GG.sim.quadSol.NATURES, hum = max(A[PLUIE], sol ? borne(nb(sol.humidite, 0), 0, 1) : 0), b = 0, p = 0, k, w, n, a, g, j, prof, y, enf, pris = 0, vit = abs(nb(v.vitesse, 0));
      if (dt > 0 && !fantome) {
        CT[0] = CT[1] = CT[2] = CP[0] = CP[1] = CP[2] = 0;
        if (N) for (k = 0; k < 4; k++) {
          w = v.roues[k]; n = w.contact ? N[w.nature] : null; enf = nb(w.enfonce, 0);
          if (!n) continue; a = min(abs(nb(w.omega, 0)) * W.rayons[k], 16);
          g = (n.id === 'boue' ? 1 : n.eclat * hum) * lisse(0.2, 1.4, a) * (0.010 + 0.024 * min(a, 8) / 8 + 0.045 * borne(nb(w.patine, 0), 0, 1)) * (0.5 + 6 * min(enf, 0.3)) / 4;
          g += (n.id === 'boue' ? 0.28 * lisse(1.5, 7.5, vit) : 0.20 * n.eclat * hum * lisse(2.0, 8.0, min(a, vit))) * lisse(0.03, 0.18, enf);      /* lancé dans la vase, même sans patiner, tout gicle d’un coup : une mare franchie à 28 km/h crépit la machine */
          if (n.id === 'boue') { y = lisse(0.04, 0.14, enf); pris = max(pris, y); g += 2 * max(0, 0.06 * y - A[BOUE]); }           /* prise dans la vase, même à l’arrêt, elle a déjà les roues chargées, et rien n’y sèche */
          b += g; for (j = 0; j < 3; j++) CT[j] += g * pow22(n.couleur[j] / 255) * (n.id === 'boue' ? 1 : 0.42);             /* la table donne la boue mouillée, et les autres terres sèches */
          g = n.poussiere * (1 - lisse(0.15, 0.55, hum)) * min(a / 11, 1) * 0.005 / 4; p += g; for (j = 0; j < 3; j++) CP[j] += g * pow22(n.couleur[j] / 255);
        }
        A[NUEE] += (min(1, p * 260) - A[NUEE]) * part(dt, 1);                               /* le panache qu’elle lève derrière elle, pour son rétroviseur */
        n = sol && LIMON[sol.id]; if (n) { grisonner(CT, n); if (sol.id === 'esteron') grisonner(CP, n); }
        if (b > 0) { a = min(1, 3 * b * dt / (A[BOUE] + 0.02)); terre.x += (CT[0] / b - terre.x) * a; terre.y += (CT[1] / b - terre.y) * a; terre.z += (CT[2] / b - terre.z) * a; A[SEC] -= A[SEC] * min(1, 5 * b * dt / (A[BOUE] + 0.05)); A[BOUE] = min(1, A[BOUE] + b * dt * (1 - 0.6 * A[BOUE])); A[LAVE] *= exp(-6 * b * dt); }
        if (p > 0) { a = min(1, 3 * p * dt / (A[POUDRE] + 0.02)); poudre.x += (CP[0] / p - poudre.x) * a; poudre.y += (CP[1] / p - poudre.y) * a; poudre.z += (CP[2] / p - poudre.z) * a; if (A[POUDRE] < SALIE) A[POUDRE] += p * dt * (1 - A[POUDRE] / SALIE); }
        prof = v.eau ? nb(v.eau.profondeur, 0) : 0; for (k = 0; k < 4; k++) prof = max(prof, 0.1 * nb(v.roues[k].eau, 0));
        if (prof > 0.03) {
          y = sol && sol.eau ? sol.eau(v.x, v.z) - v.y : NaN; if (!(y > -1.2 && y < 2.5)) { y = 1e9; for (k = 0; k < 4; k++) y = min(y, v.roues[k].y - W.rayons[k] - v.y); y += prof; } y += 0.14 * lisse(0.6, 5, vit);
          if (A[TREMPE] < 0.04) A[LIGNE] = y; else if (y > A[LIGNE]) A[LIGNE] += (y - A[LIGNE]) * part(dt, 0.15); A[TREMPE] += (1 - A[TREMPE]) * part(dt, 0.12); haut.set(RV[3], RV[4], RV[5]);
          /* l’eau lave ce qu’elle touche, plus vite quand elle court ; plus haut, elle ne fait que mouiller, et les gerbes en rincent un peu */
          if (A[LAVE] < 0.05 || y > A[LAVY]) A[LAVY] = y; a = 0.25 + 0.75 * min(vit / 3, 1); A[LAVE] += (1 - A[LAVE]) * part(dt, 3 / a); g = max(lisse(0.05, 0.8, y), 0.16) * a; A[BOUE] *= exp(-dt * g / 6); A[POUDRE] *= exp(-dt * g / 2.5);
        } else A[TREMPE] = max(0, A[TREMPE] - dt / 50);
        A[SEC] = min(1, A[SEC] + dt / 90 * (1 - hum) * (1 - A[TREMPE]) * (1 - pris)); if (A[PLUIE] > 0) { A[POUDRE] *= exp(-dt * A[PLUIE] / 30); A[BOUE] *= exp(-dt * A[PLUIE] / 240); }
      }
      sale.set(A[BOUE], A[POUDRE], A[PLUIE], A[SEC]); eau.x = A[LIGNE]; eau.y = A[TREMPE]; eau.z = A[LAVE]; eau.w = A[LAVY];
    }

    /* ---- modèle proche ou modèle de loin ; passage tramé de l’un à l’autre */
    function choisir(dt, v, camera) {
      var h, k, q, but = auLoin, pr = v.present === undefined || v.present === null ? 1 : v.present === true ? 1 : borne(+v.present, 0, 1), c, x, y, z, vu = true;
      /* le fantôme part de ma place : dans mon œil, son dos serait sur le guidon. Invisible quand on est dedans, il paraît en s’éloignant, entier à trois mètres : les vues de dehors, elles, le voient toujours */
      if (fantome && camera) { c = camera.matrixWorld.elements; x = c[12] - A[AX]; y = c[13] - A[AY] - 0.8; z = c[14] - A[AZ]; A[LUEUR] = lisse(1.3, 3.2, sqrt(x * x + y * y + z * z)); pr = A[LUEUR] > 0.02 ? 1 : 0; }
      if (camera && camera.isPerspectiveCamera && A[HVUE]) { c = camera.matrixWorld.elements; x = c[12] - A[AX]; y = c[13] - A[AY]; z = c[14] - A[AZ]; A[PIX] = camera.projectionMatrix.elements[5] * A[HVUE] / 2 / max(0.3, sqrt(x * x + y * y + z * z));
        if (rival) { y -= 0.7; q = x * c[8] + y * c[9] + z * c[10]; k = camera.projectionMatrix.elements[0]; vu = q > 1 && abs(x * c[0] + y * c[1] + z * c[2]) * k < q + k; k = camera.projectionMatrix.elements[5]; vu = vu && abs(x * c[4] + y * c[5] + z * c[6]) * k < q + k; } }      /* q : son milieu, à combien devant l’objectif ; dans l’image, à un mètre près */
      if (!loinSeul && A[PIX] > 0) { h = A[PIX] * (P ? 1.75 : 1.2); but = auLoin ? h < PRES_ : h < LOIN_; }
      else if (rival && A[PIX] > 0) {
        k = guichet(m, pr > 0.02 ? A[PIX] * (P ? 1.75 : 1.2) : 0, vu); but = k < 0; if (!but && auLoin && A[FOND] >= 1) { k = k === 0 && o.qualite === 'haute'; q = k ? vPlein : L.mi; vPres[0] = q[0]; vPres[1] = q[1]; if (P) P.entier(k); }
        if (but !== auLoin && A[FOND] < 1) but = auLoin;                                                                   /* on finit un passage avant d’en commencer un autre */
      }
      if (but !== auLoin) { auLoin = but; A[FOND] = saute || A[PIX] > 1.5 * A[PIXV] || A[PIXV] > 1.5 * A[PIX] ? 1 : 1 - A[FOND]; }      /* changer de vue ou de place n’est pas s’approcher : là, pas de fondu */
      A[PIXV] = A[PIX];
      if (A[FOND] < 1) A[FOND] = min(1, A[FOND] + dt / FONDU_);
      montrer(EM, pr); if (verre) verre.visible = !auLoin && A[FOND] >= 1 && pr > 0.5; if (P) P.montrer(pr); if (P2_) P2_.montrer(pr);
    }

    m.groupe = groupe;
    m.maj = function (v, dt, camera) {
      var i, k, w, q, l; if (mort) return; dt = borne(nb(dt, 0), 0, 0.1); vueDe = camera || null;
      l = abs(v.x - A[AX]) + abs(v.y - A[AY]) + abs(v.z - A[AZ]); if (l > 3 + 6 * dt * (abs(v.v.x) + abs(v.v.y) + abs(v.v.z))) saute = true;                 /* reposé ailleurs : rien ne doit y traîner de l’ancienne place */
      A[AX] = v.x; A[AY] = v.y; A[AZ] = v.z; q = v.q; groupe.position.set(v.x, v.y, v.z); groupe.quaternion.set(q.x, q.y, q.z, q.w); rotation(RV, q.x, q.y, q.z, q.w); decaler(v, dt, camera); if (uM.uqCaisse) uM.uqCaisse.value.set(RV[0], RV[1], RV[2], v.x - sol.x0, RV[3], RV[4], RV[5], v.y, RV[6], RV[7], RV[8], v.z - sol.z0, A[NUEE], 0, 0, 1);
      i = saute ? 1 : part(dt, 0.018);                     /* le guidon et ses roues, deux fois adoucis (36 ms) : l’aide à la conduite braque par à-coups que des bras ne suivraient pas */
      for (k = 0; k < 4; k++) { w = v.roues[k]; e.course[k] = w.course; e.angle[k] = w.angle % (2 * PI); if (k < 2) { A[BRA + 2 * k] += (w.braquage - A[BRA + 2 * k]) * i; A[BRA + 2 * k + 1] += (A[BRA + 2 * k] - A[BRA + 2 * k + 1]) * i; e.braquage[k] = A[BRA + 2 * k + 1]; } else e.braquage[k] = w.braquage; }
      l = (e.braquage[0] + e.braquage[1]) / 2; if (mec.volant) { l *= VOLANT_; if (!saute) l = e.direction + borne(l - e.direction, -11 * dt, 11 * dt); } e.direction = l;              /* deux mains ne tournent pas un volant plus vite que cent tours à la minute */
      l = v.treuil ? nb(v.treuil.longueur, 0) : -1; if (l >= 0 && A[CABLE] >= 0) e.treuil = (e.treuil + borne(l - A[CABLE], -0.2, 0.2) / 0.032) % (2 * PI); A[CABLE] = l;
      vibrer(v, dt); poserPieces(mec, X, G, e); for (i = 0, k = 12 * mec.n; i < k; i++) OS[i] = X[i];
      if (vSiege) { k = P && P.mode() === BORD ? vSiege[0] : 0; vPlein[0] = L.plein[0] + k; vPlein[1] = L.plein[1] - k - (P2_ && P2_.mode() === BORD ? vSiege[1] : 0); }
      profiler(v); biais.value = 2.2 * lisse(14, 60, abs(nb(v.roues[2].omega, 0))); if (W.chaine) { l = CHAINE_[1] * e.angle[2] / (2 * PI); chaine.value = (floor(l) + 1 - l) * (W.chaine[1] - W.chaine[0]) / CHAINE_[0]; } freiner(v, dt); salete(v, dt); if (ecran) ecran.maj(v, dt, dansOeil ? 0.12 : A[PIX] > 250 ? 0.2 : 2);
      if (P) P.maj(v, dt, X, G, saute, m.reperes); if (P2_) P2_.maj(v, dt, X, G, saute, m.reperes);
      choisir(dt, v, camera); if (!fantome) ombrer(dt); A[VX] = v.v.x; A[VY] = v.v.y; A[VZ] = v.v.z; saute = false;
    };

    m.salir = function (b, p, t) {                             /* pose l’état du moment ; en roulant, il évolue de lui-même à partir de là. t : couleur de la terre [r, v, b] 0..255 ; claire, elle est sèche, et sa boue plus sombre, comme dans la table du sol */
      A[BOUE] = borne(+b || 0, 0, 1); A[POUDRE] = borne(+p || 0, 0, 1); A[LAVE] = 0; if (!A[BOUE] && !A[POUDRE]) A[TREMPE] = 0; if (t) { terre.set(pow22(t[0] / 255), pow22(t[1] / 255), pow22(t[2] / 255)); terre.multiplyScalar(1 - 0.58 * lisse(0.08, 0.20, 0.2126 * terre.x + 0.7152 * terre.y + 0.0722 * terre.z)); poudre.copy(terre).multiplyScalar(1 / 0.42); } sale.set(A[BOUE], A[POUDRE], A[PLUIE], A[SEC]);
    };
    m.mouiller = function (k) { A[PLUIE] = borne(+k || 0, 0, 1); };
    m.phares = function (k) { A[PHARE] = borne(+k || 0, 0, 2); };
    m.freins = function (k) { A[FORCE] = k === null || k === undefined ? -1 : borne(+k, 0, 1); };
    m.vue = function (q) { dansOeil = q === 'pilote'; if (P) P.vue(q === 'pilote'); if (propre) propre.entiere(q === 'pilote'); };
    m.pousser = function (k) { if (P) P.pousser(k === true ? 1 : +k || 0); };
    m.compiler = function (camera, scene) { var r = o.renderer; return r && r.compileAsync ? r.compileAsync(groupe, camera, scene || null).then(function () { return m; }) : Promise.resolve(m); };
    m.octets = R.octets + (RP ? RP.octets : 0) + OCTETS_BRUIT + (R.grain ? R.reserve.grain.value.userData.octets : 0) + (ecran ? ecran.octets : 0) + (propre ? propre.octets : 0) + (halo ? halo.userData.octets : 0); m.triangles = (rival ? L.mi[1] / 3 : R.triangles[loinSeul ? 1 : 0]) + (P ? RP.triangles[loinSeul ? 1 : 0] : 0) + (P2_ ? RP.triangles[loinSeul ? 1 : 0] : 0);
    m.stats = function () { return { triangles: dessine, loin: auLoin, pixels: A[PIX], fondu: A[FOND], tours: P ? P.tours() : 0, pilote: P ? P.mode() : -1, finesse: !!R.fin, boue: A[BOUE], poussiere: A[POUDRE], sec: A[SEC], trempe: A[TREMPE], lavee: A[LAVE], frein: A[FREIN] }; };
    m.interne = { X: X, G: G, mec: mec, etat: e, nombres: A, profil: profil, roue: roue, axe: axe, bas: bas, sale: sale, eau: eau, lampes: lampes, pilote: P, passager: P2_, uniformes: uM, mailles: mailles, ecran: ecran };
    m.detruire = function () {
      if (mort) return; mort = true; if (SUIVIE.qui === m) SUIVIE.qui = null; for (k = 0; k < 2; k++) if (PROCHES[k] === m) PROCHES[k] = null; if (groupe.parent) groupe.parent.remove(groupe); jeter.forEach(function (x) { x.dispose(); }); jeter.length = 0; if (ecran) ecran.texture.dispose(); if (propre) { propre.cible.dispose(); propre.cible.depthTexture.dispose(); propre.scene.clear(); uM.uqOmbre.value = null; } groupe.clear(); lacher(R); if (RP) lacher(RP);
    };
    return m;
  }
  var CHAINE_ = [42, 17];                                      /* paires de maillons sur la bande de la planche ; paires que la couronne entraîne en un tour de roue */
  var VOLANT_ = 4.1;                                           /* tours de volant pour un tour de roue */

  /* ================================================================== 9. le pilote : à bord, à terre, à pied */
  /*
   * Une pose vit dans le repère du véhicule ; celles du sol (chute, marche) se calculent dans celui du monde et s’y ramènent. À chaque changement d’état on garde la pose du moment, et
   * la nouvelle en part : jamais de saut. Trois sources : posture et cinématique inverse à bord ; un corps mou de quinze points pour la chute ; un marcheur qui plante ses pieds.
   */
  var BORD = 0, CHUTE = 1, RELEVE = 2, PIED = 3, MONTE = 4;
  /* monter en selle, en cinq temps (part du mouvement) : le pied qui enjambe l’arrière de la selle, et l’assise. Entre deux, une courbe sans arrêt */
  var T_JAMBE = [0.22, 0.46, 0.62, 0.78, 0.95], T_ASSISE = [0, 0.26, 0.50, 0.72, 1];
  function courbe(o, T, P, u) {                                /* passe par les P aux instants T, arrêt aux deux bouts */
    var n = T.length, i = 0, j, h, t, a, b, t2, t3; if (u <= T[0]) return vcop(o, P[0]); if (u >= T[n - 1]) return vcop(o, P[n - 1]); while (u > T[i + 1]) i++;
    h = T[i + 1] - T[i]; t = (u - T[i]) / h; t2 = t * t; t3 = t2 * t;
    for (j = 0; j < 3; j++) { a = i ? (P[i + 1][j] - P[i - 1][j]) / (T[i + 1] - T[i - 1]) : 0; b = i < n - 2 ? (P[i + 2][j] - P[i][j]) / (T[i + 2] - T[i]) : 0; V1[j] = P[i][j] * (2 * t3 - 3 * t2 + 1) + a * h * (t3 - 2 * t2 + t) + P[i + 1][j] * (3 * t2 - 2 * t3) + b * h * (t3 - t2); }
    return vcop(o, V1);
  }
  var ART = [0, 3, 4, 6, 10, 7, 11, 8, 12, 13, 16, 14, 17, 15, 18];                                                           /* l’os dont la tête est ce point du corps mou : bassin, cou, tête, épaules, coudes, poignets, hanches, genoux, chevilles */
  var GROS = [0.13, 0.10, 0.155, 0.09, 0.09, 0.055, 0.055, 0.05, 0.05, 0.11, 0.11, 0.07, 0.07, 0.085, 0.085];               /* leur épaisseur (m) */
  var LIENS = [0, 1, 1, 0, 3, 1, 0, 4, 1, 1, 3, 1, 1, 4, 1, 3, 4, 1, 9, 10, 1, 0, 9, 1, 0, 10, 1, 1, 9, 0.6, 1, 10, 0.6, 3, 9, 0.5, 4, 10, 0.5, 3, 10, 0.5, 4, 9, 0.5, 1, 2, 1, 2, 3, 0.25, 2, 4, 0.25,
    3, 5, 1, 5, 7, 1, 4, 6, 1, 6, 8, 1, 9, 11, 1, 11, 13, 1, 10, 12, 1, 12, 14, 1];                                          /* deux points, raideur */
  var ECARTS = [3, 7, 0.23, 4, 8, 0.23, 9, 13, 0.36, 10, 14, 0.36, 11, 12, 0.17, 13, 14, 0.15, 7, 0, 0.24, 8, 0, 0.24, 7, 2, 0.22, 8, 2, 0.22, 7, 8, 0.10];                          /* deux points, distance qu’ils gardent au moins */

  var DEUX_PAS = 600;                                          /* points réels par mètre au-delà desquels les gants fins se voient : à deux mètres environ sur un téléphone */
  function creerPilote(THREE, o, R, RM, outils) {
    var S = R.mec, M = R.meta, mec = RM.mec, mv = RM.meta.reperes, baquet = mec.volant, passager = !!outils.passager, F_ = passager ? 'P' : '', loinSeul = outils.loin, sol = o.sol || null, k, i;
    var zB = creerPose(S.n), zP = creerPose(S.n), zD = creerPose(S.n), zW = creerPose(S.n), z = creerPose(S.n), e = creerVoeu(), eP = creerVoeu(), OS = new Float32Array(12 * 27);
    var neuf = true, st = f64(80), eM = creerVoeu(), pJ = vues(f64(15), 3), pA = vues(f64(15), 3), corps = null, enVue = false, C = f64(45), CV = f64(45), CA = f64(45), CD = f64(45), SOL = f64(60), LIBRE = new Uint8Array(15), n0 = LIENS.length / 3, L0 = f64(n0), pas_ = { plante: [f64(3), f64(3)], dest: [f64(3), f64(3)], de: [f64(3), f64(3)], u: f64(2), cap: f64(2) }, tete = f64(4), hasard = passager ? 7919 : 104729;
    var pris = null, W1 = f64(3), W2 = f64(3), W3 = f64(3), W4 = f64(3), W5 = f64(3), QA = f64(4), QB = f64(4), QC = f64(4), QVi = f64(4), F0b = f64(4), F0t = f64(4), H1 = f64(3), H2 = f64(3), H3 = f64(3), POLE = f64(3);
    /* places dans st */
    var MODE = 0, TEMPS = 1, FONDU = 2, DUREE = 3, SP = 4, SPV = 5, SR = 6, SRV = 7, SX = 8, SXV = 9, REG = 10, TAN = 11, ROU = 12, CAP = 13, COUP = 14, TCOUP = 15, SOUFFLE = 16, AX = 17, AY = 18, AZ = 19, MX = 20, MY = 21, MZ = 22, MCAP = 23, CALME = 24, FORCE = 25, ACC = 26, PENTE = 27, VX = 28, VY = 29, VZ = 30, MV = 31, RACINE = 32, VAL = 33, PORTE = 34, GAZ = 35, BASM = 36, OUI = 37, PMOI = 38, PRES = 42, EFF = 43, FL = 48, MWX = 56, MWZ = 57, VEUT = 64, COTE = 65, U_ = 66, SENS = 67, PREC = 68, DOS = 69, ENER = 70, REPOS_ = 72, DOIGT = 73, RECUL = 74, TORSE = 75; st[PRES] = 1;

    /* ---- où l’on se tient */
    function rep(n, d) { var p = mv[n + F_] || mv[n]; return Float64Array.from(p || d); }
    e.assise.set(rep('assise', [0, 0.85, 0.2])); var pied0 = [rep('piedG', [-0.36, 0.4, 0]), rep('piedD', [0.36, 0.4, 0])], prise = [rep('mainG', [-0.36, 1.1, -0.2]), rep('mainD', [0.36, 1.1, -0.2])], axes = [f64(3), f64(3)], levier = [f64(3), f64(3)], gachette = f64(3), qPied = f64(4); qPied[3] = 1; if (PALETTE[RM.meta.id]) vplus(gachette, prise[1], PALETTE[RM.meta.id], 1);
    for (k = 0; k < 2; k++) {
      vcop(axes[k], S.axeMain[k]); if (mv['axe' + (k ? 'D' : 'G') + F_]) unit(axes[k], mv['axe' + (k ? 'D' : 'G') + F_]);
      /* sur un quad, on se tient sur l’avant du pied : le repère du modèle est sous la voûte. Et le poing, plus long vers le pouce, ne paraît au milieu de la poignée que décalé vers son bout ; à droite, le pouce ne quitte pas la gâchette */
      vcop(levier[k], prise[k]); levier[k][0] += k ? -0.0114 : 0.0036; levier[k][1] -= 0.0138; levier[k][2] -= LEVIER[RM.meta.id] || 0.056;
      if (!baquet) { pied0[k][1] -= RM.maille.pneus.chaine ? 0.013 : 0.007; pied0[k][2] += 0.075; vplus(prise[k], prise[k], axes[k], k ? 0.012 : 0.020); }
      e.pieds[k].p.set(pied0[k]);
    }
    /* volant : le cercle que tiennent les mains */
    var vol = null; if (baquet && !passager && mec.direction >= 0) vol = creerVolant(); if (vol) { e.cuisse[0].actif = true; e.cuisse[0].v.set([-0.5, 0.87, 0]); }      /* le genou gauche s’ouvre : la jante lui entrait dans la cuisse */
    qaxe(qPied, 1, 0, 0, (baquet ? 32 : RM.maille.pneus.chaine ? 1 : 9.5) * RAD);
    for (i = 0; i < n0; i++) L0[i] = distance0(LIENS[3 * i], LIENS[3 * i + 1]);
    function point0(o_, p) { vcop(o_, p === 2 ? S.casque : S.T0[ART[p]]); return o_; }
    function distance0(a, b) { vmoins(W1, point0(W1, a), point0(W2, b)); return norme(W1); }
    repereDe(F0b, point0(H1, 9), point0(H2, 10), point0(H3, 0), point0(W1, 1)); repereDe(F0t, point0(H1, 3), point0(H2, 4), point0(H3, 0), point0(W1, 1));
    function repereDe(q, g, d, b, h) { vmoins(W3, d, g); unit(W3, W3); vmoins(W4, h, b); perp(W4, W4, W3); unit(W4, W4); vect(W5, W3, W4); return qrepere(q, W3, W4, W5); }

    /* ---- changer de repère : véhicule ↔ monde */
    function versMondeP(o_, a, v) { var i; for (i = 0; i < S.n; i++) { qmul(o_.Q[i], QB, a.Q[i]); versMonde(o_.T[i], outils.RV, a.T[i]); o_.T[i][0] += v.x; o_.T[i][1] += v.y; o_.T[i][2] += v.z; } }
    function versCaisseP(o_, a, v) { var i; for (i = 0; i < S.n; i++) { qmul(o_.Q[i], QVi, a.Q[i]); W1[0] = a.T[i][0] - v.x; W1[1] = a.T[i][1] - v.y; W1[2] = a.T[i][2] - v.z; versCaisse(o_.T[i], outils.RV, W1); } }
    function copier(o_, a) { o_.q.set(a.q); o_.t.set(a.t); }
    /* o_ = de a vers b, part t : les rotations se mêlent, le bassin glisse, et tout le reste suit la chaîne ; rien ne se détache. Le chemin choisi au départ (le plus court) se garde jusqu’au bout, même si le but bouge : sinon un bras à demi-tour de sa pose changerait de côté en route */
    /* l’index de chaque main : trois phalanges sur trois charnières parallèles. En conduisant un quad, sa pulpe se pose sur le levier de frein, et le suit ; ailleurs, il se ferme avec les autres doigts. Le pouce droit tourne à sa jointure, et garde la sienne sur la palette des gaz */
    var LEV = [mec.rang.levierG, mec.rang.levierD], PAL = mec.rang.palette, DG = M.gants.index, DP = M.gants.gaz, DS = { n: 7, T0: [] }, DZ = creerPose(7), DO = OS.subarray(12 * INDEX), DA = [], DU = [], DV = [], DF = f64(3), DQ = f64(4), DL, DM, DB, DC;      /* DU, DV : le plan du doigt, depuis sa première jointure ; DL, DM : jusqu’à la deuxième, puis d’elle à la pulpe ; DB, DC : leurs angles dans le modèle */
    (function () {
      var c, i, a, u, v, p = f64(4); for (c = -1; c < 2; c += 2) { for (i = 0; i < 3; i++) DS.T0.push(Float64Array.of(c * DG.tetes[i][0], DG.tetes[i][1], DG.tetes[i][2])); a = Float64Array.of(DG.axe[0], c * DG.axe[1], c * DG.axe[2]); vmoins(W1, [c * DG.bout[0], DG.bout[1], DG.bout[2]], DS.T0[DS.T0.length - 3]); u = unit(f64(3), perp(W1, W1, a)); v = vect(f64(3), a, u); DA.push(a); DU.push(u); DV.push(v); } DS.T0.push(Float64Array.from(DP.tete));
      vmoins(W1, DS.T0[4], DS.T0[3]); vmoins(W2, DS.T0[5], DS.T0[3]); vmoins(W3, DG.bout, DS.T0[5]); qrot(W3, qaxe(p, a[0], a[1], a[2], DG.dernier), W3); vplus(W2, W2, W3, 1); vmoins(W2, W2, W1);
      DL = sqrt(pow2(scal(W1, u)) + pow2(scal(W1, v))); DM = sqrt(pow2(scal(W2, u)) + pow2(scal(W2, v))); DB = atan2(scal(W1, v), scal(W1, u)); DC = atan2(scal(W2, v), scal(W2, u));
    })();
    function plierDoigts(X, dt) {
      var k, i, j, m, x, y, r, t; st[DOIGT] += ((st[MODE] === BORD && !baquet && mec.direction >= 0 ? 1 : 0) - st[DOIGT]) * (neuf ? 1 : part(dt, 0.07)); t = st[DOIGT];
      for (k = 0; k < 2; k++) {
        m = S.epaule[k] + 3; for (i = 0; i < 3; i++) DF[i] = DG.poing[i];
        if (t > 0.002) {                                       /* le but, ramené dans le modèle, puis dans le plan du doigt */
          point(H1, X, LEV[k] === undefined ? mec.direction : LEV[k], levier[k][0], levier[k][1], levier[k][2]); vmoins(H1, H1, z.T[m]); qrot(H1, qinv(DQ, z.Q[m]), H1); vplus(H1, H1, S.T0[m], 1); vmoins(H1, H1, DS.T0[3 * k]); x = scal(H1, DU[k]); y = scal(H1, DV[k]);
          r = acos(borne((x * x + y * y - DL * DL - DM * DM) / (2 * DL * DM), -0.6, 0.999)); x = atan2(y, x) - DB - atan2(DM * sin(r), DL + DM * cos(r)); x = borne(atan2(sin(x), cos(x)), -0.9, 0.6);      /* tendu ou plié, jamais plus qu’un doigt */
          DF[0] = melange(DF[0], x, t); DF[1] = melange(DF[1], r - DC + DB, t); DF[2] = melange(DF[2], DG.dernier, t);
        }
        for (vcop(H2, DS.T0[3 * k]), r = 0, i = 0; i < 3; i++) {
          j = 3 * k + i; if (i) { vmoins(H3, DS.T0[j], DS.T0[j - 1]); vplus(H2, H2, qrot(H3, DQ, H3), 1); } r += DF[i]; qaxe(DQ, DA[k][0], DA[k][1], DA[k][2], r);
          vmoins(H3, H2, S.T0[m]); vplus(DZ.T[j], z.T[m], qrot(H3, z.Q[m], H3), 1); qmul(DZ.Q[j], z.Q[m], DQ);
        }
      }
      if (t > 0.002 && PAL !== undefined) {                    /* m : la main droite */
        point(H1, X, PAL, gachette[0], gachette[1], gachette[2]); vmoins(H1, H1, z.T[m]); qrot(H1, qinv(DQ, z.Q[m]), H1); vplus(H1, H1, S.T0[m], 1); vmoins(H1, H1, DP.tete); vmoins(H2, DP.bout, DP.tete); qentre(DQ, H2, H1); qmel(DQ, REPOS, DQ, t * min(1, 0.22 / max(acos(borne(DQ[3], -1, 1)), 1e-6)));
      } else qcop(DQ, REPOS);
      vmoins(H3, DP.tete, S.T0[m]); vplus(DZ.T[6], z.T[m], qrot(H3, z.Q[m], H3), 1); qmul(DZ.Q[6], z.Q[m], DQ);
      ecrireOs(DS, DZ, DO);
    }
    var CHEMIN = [creerPose(S.n), creerPose(S.n)];
    function memeCote(c, q, debut, ref) { var r = debut ? ref : c, s = r[0] * q[0] + r[1] * q[1] + r[2] * q[2] + r[3] * q[3] < 0 ? -1 : 1; c[0] = s * q[0]; c[1] = s * q[1]; c[2] = s * q[2]; c[3] = s * q[3]; return c; }
    function meler(o_, a, b, t, racine, saut, debut, cote) { var i, p, q, d, x, y; for (i = 0; i < S.n; i++) { p = memeCote(CHEMIN[0].Q[i], a.Q[i], debut, a.Q[i]); q = memeCote(CHEMIN[1].Q[i], b.Q[i], debut, p); d = acos(borne(p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3], -1, 1)); if (d < 0.02 || d > 3.1) { x = 1 - t; y = t; } else { x = sin((1 - t) * d); y = sin(t * d); } o_.Q[i][0] = p[0] * x + q[0] * y; o_.Q[i][1] = p[1] * x + q[1] * y; o_.Q[i][2] = p[2] * x + q[2] * y; o_.Q[i][3] = p[3] * x + q[3] * y; qnorme(o_.Q[i], o_.Q[i]); } for (i = 0; i < 3; i++) o_.T[0][i] = melange(a.T[0][i], b.T[0][i], racine); o_.T[0][1] += saut; o_.T[0][0] += cote; for (i = 1; i < S.n; i++) { qrot(V4, o_.Q[S.par[i]], S.D[i]); vplus(o_.T[i], o_.T[S.par[i]], V4, 1); } }
    function hauteur(x, zz, y) { return sol ? outils.solVu(x, zz, y + 0.6) : st[BASM]; }
    function changer(mode, duree) { copier(zD, zW); st[MODE] = mode; st[TEMPS] = 0; st[DUREE] = duree; st[FONDU] = duree > 0 ? 0 : 1; st[RACINE] = 1; }
    function alea() { hasard = (hasard * 16807) % 2147483647; return hasard / 2147483647; }

    /* ================================ à bord */
    function ressort(i, but, w, amorti, dt) { var n = dt > 0.017 ? 2 : 1, h = dt / n, j; for (j = 0; j < n; j++) { st[i + 1] += (w * w * (but - st[i]) - 2 * amorti * w * st[i + 1]) * h; st[i] += st[i + 1] * h; } }
    function lisser(i, x, dt) { var k = neuf ? 1 : part(dt, 0.032); st[FL + i] += (x - st[FL + i]) * k; st[FL + i + 1] += (st[FL + i] - st[FL + i + 1]) * k; }
    function aBord(v, dt, X, G) {
      var p = v.pilote || {}, RV = outils.RV, a, b, c, d, x, y, r, s, k, m, g, vit = abs(nb(v.vitesse, 0)), dir = outils.etat.direction / (baquet ? VOLANT_ : 1);
      if (baquet) { e.decale[0] = 0.03 * nb(p.cote, 0); e.decale[1] = 0; e.decale[2] = 0; e.tangage = -24 * RAD; e.roulis = 0.05 * nb(p.cote, 0); e.lacet = 0; }
      else {                                                   /* ce que publie la physique, deux fois adouci : un corps n’a pas d’à-coups */
        x = enVue ? 0.45 : 1; lisser(0, nb(p.avant, 0) * (enVue ? 0.6 : 1), dt); lisser(2, nb(p.cote, 0) * (enVue ? 0.7 : 1), dt); lisser(4, nb(p.debout, 0) * x, dt); lisser(6, nb(p.appui, 0), dt);         /* dans l’œil du pilote, il se lève moins : le guidon reste en vue */
        posture(e, st[FL + 1], st[FL + 3], st[FL + 5], st[FL + 7]);
      }
      if (dt > 0) {
        /* ce que le buste ressent : freiner l’incline, le dévers et les chocs le bousculent, et il revient avec un temps de retard */
        W1[0] = st[AX]; W1[1] = st[AY]; W1[2] = st[AZ]; versCaisse(W2, RV, W1); a = baquet ? 0.55 : 1;
        ressort(SP, a * (borne(0.016 * W2[2], -0.17, 0.24) + borne(0.006 * W2[1], -0.05, 0.12)), 10.5, 0.48, dt); ressort(SR, a * (borne(-0.014 * W2[0], -0.16, 0.16) + borne(0.075 * v.w.z, -0.14, 0.14)), 9.5, 0.46, dt); ressort(SX, a * (borne(-0.0035 * W2[0], -0.03, 0.03) + borne(0.014 * v.w.z, -0.03, 0.03)), 11, 0.5, dt);
        st[SOUFFLE] = (st[SOUFFLE] + dt * (0.27 + 0.02 * min(vit, 10))) % 1; st[GAZ] += (nb(v.moteur && v.moteur.charge, 0) - st[GAZ]) * part(dt, 0.08);
      }
      e.tangage += st[SP] + 0.010 * sin(2 * PI * st[SOUFFLE]) - (enVue && !baquet ? 20 * RAD : 0); e.roulis += st[SR]; e.decale[0] += st[SX]; e.lacet += (baquet ? 0.15 : 0.42) * st[TORSE];
      /* la tête : à l’horizon, dans le virage, et sur les roues quand il franchit au pas */
      a = -RV[2]; b = -RV[8]; if (a * a + b * b > 0.03) st[CAP] = atan2(-a, -b); x = borne(-RV[5], -1, 1); y = Math.asin(x); r = atan2(-RV[3], RV[4]);                                                  /* cap, assiette, roulis du véhicule */
      if (dt > 0) {
        c = lisse(2.6, 0.7, vit) * (sol ? 1 : 0.4); st[TCOUP] -= dt; if (st[TCOUP] <= 0) { st[TCOUP] = 0.9 + 2.2 * alea(); g = alea(); st[COUP] = g < 0.34 ? -0.45 : g < 0.68 ? 0.45 : 0; }
        g = nb(v.vitesse, 0); if (g < -0.6 && !enVue) st[RECUL] = st[RECUL] || (dir > (baquet ? -0.15 : 0) ? -1 : 1); else if (g > -0.15 || enVue) st[RECUL] = 0; st[TORSE] += (st[RECUL] - st[TORSE]) * part(dt, 0.25);
        s = st[RECUL] ? 1.25 * st[RECUL] : borne(-1.05 * dir + 0.22 * v.w.y + c * (st[COUP] - 0.25 * dir), -0.75, 0.75); st[REG] += (s - st[REG]) * part(dt, 0.19); st[TAN] += (0.45 * y - (0.10 + 0.24 * c) - st[TAN]) * part(dt, 0.16); st[ROU] += (0.22 * r - st[ROU]) * part(dt, 0.12);
      }
      qaxe(QA, 0, 1, 0, st[CAP] + st[REG]); qaxe(QC, 1, 0, 0, st[TAN]); qmul(QA, QA, QC); qaxe(QC, 0, 0, 1, -st[ROU]); qmul(QA, QA, QC); qmul(e.regard, QVi, QA);
      /* l’assise et les pieds suivent la caisse ; les mains, le guidon */
      point(W1, X, 0, e.assise0[0], e.assise0[1], e.assise0[2]); vcop(e.assise, W1);
      for (k = 0; k < 2; k++) {
        m = e.pieds[k]; point(m.p, X, 0, pied0[k][0], pied0[k][1], pied0[k][2]); qcop(m.q, qPied);
        if (baquet && !passager && k === 1) { qaxe(QC, 1, 0, 0, (24 - 14 * st[GAZ]) * RAD); qcop(m.q, QC); }                                            /* le pied droit dose */
        m = e.mains[k]; if (vol) vol.main(k, m, X, G, dt); else if (passager) tenir(k, m, X); else { i = mec.direction; point(m.p, X, i, prise[k][0], prise[k][1], prise[k][2]); tourner(m.axe, G, i, axes[k]); }
      }
      e.suite = neuf ? 1 : part(dt, 0.055); poserPilote(S, e, zB); st[ACC] = zB.tours;
    }
    e.assise0 = Float64Array.from(e.assise);
    e.souple = eP.souple = true;
    /* passager : une main sur la poignée de maintien, l’autre sur la cuisse */
    function tenir(k, m, X) {
      if (k === 1) { point(m.p, X, 0, prise[1][0], prise[1][1], prise[1][2]); vcop(m.axe, axes[1]); return; }
      m.libre = true; point(m.poignet, X, 0, e.assise0[0] - 0.155, e.assise0[1] + 0.280, e.assise0[2] - 0.315); qaxe(m.dir, 1, 0, 0, -8 * RAD);
    }
    if (passager) { axes[1][0] = 0.10; axes[1][1] = -1; axes[1][2] = 0.25; unit(axes[1], axes[1]); [[-0.55, -0.6, 0.55], [0.65, -0.65, 0.35]].forEach(function (p, k) { e.bras[k].actif = true; e.bras[k].v.set(p); }); }

    /*
     * Le volant : chaque main tient la jante et tourne avec elle ; au bout de sa course, elle lâche, passe un peu au-dessus et reprend plus loin, pendant que l’autre tient. b : l’angle d’horloge de la main vu du siège,
     * compté vers son côté ; 0 à midi. Sa course : d’une heure et demie, où elle cacherait le compteur, à quatre heures, où elle entrerait dans la cuisse. Elle reprend au milieu, ou plus loin si le volant tourne vite :
     * de petites corrections, même en plein virage, ne la font pas lâcher.
     * Le poignet : l’avant-bras vient toujours d’en bas. Si la main suivait l’épaule, comme sur un guidon, il casserait vers la paume ; elle roule donc autour de la jante de ce qu’il faut, à chaque place, pour rester pliée de vingt degrés vers le dos.
     */
    function creerVolant() {
      var i = mec.direction, O = f64(3), A = f64(3), U = f64(3), W = f64(3), r, tient = f64(2), va = f64(2), de = f64(2), t = f64(2), D = f64(3), T = f64(3), P = f64(3), c, N = f64(3), avant = 0, vit = 0, droit = 0, REP = 1.62;
      O.set([mec.piv[3 * i], mec.piv[3 * i + 1], mec.piv[3 * i + 2]]); A.set([mec.axe[3 * i], mec.axe[3 * i + 1], mec.axe[3 * i + 2]]);
      vmoins(D, prise[1], O); vplus(O, O, A, scal(D, A)); perp(D, D, A); r = norme(D); if (r < 0.08) r = 0.17;                /* le plan de la jante, d’après les prises */
      W[1] = 1; perp(W, W, A); unit(W, W); vect(U, W, A); if (U[0] < 0) { U[0] = -U[0]; U[1] = -U[1]; U[2] = -U[2]; }        /* W : midi ; U : trois heures */
      vcop(N, A); if (N[2] < 0) { N[0] = -N[0]; N[1] = -N[1]; N[2] = -N[2]; }                                                /* vers le conducteur */
      tient[0] = -REP; tient[1] = REP; t[0] = t[1] = 1;
      return { main: function (k, m, X, G, dt) {
        var a = outils.etat.direction, s = k ? 1 : -1, b = s * (tient[k] + a), v = abs(vit), l = 0, q, h, calme;
        if (!k && dt > 0) { vit += ((a - avant) / dt - vit) * part(dt, 0.05); avant = a; droit = abs(a) < 0.25 && v < 1 ? droit + dt : 0; }
        calme = droit > 0.8 && abs(tient[k] - s * REP) > 0.35;                                                               /* droit depuis un moment : elles reviennent à leur place */
        if (t[k] >= 1 && t[1 - k] >= 1 && (calme || b < 0.85 || b > 2.08)) { de[k] = b; va[k] = calme ? REP + s * a : 1.3 + (b < REP ? 1 : -1) * min(0.075 * v, 0.3); t[k] = 0; }
        if (t[k] < 1) { t[k] = min(1, t[k] + dt * (1 + 0.12 * v) / 0.24); q = lisse(0, 1, t[k]); b = melange(de[k], va[k], q); l = 0.055 * sin(PI * q); tient[k] = s * b - a; }
        h = s * b; c = cos(h); q = sin(h); for (h = 0; h < 3; h++) { D[h] = W[h] * c + U[h] * q; T[h] = U[h] * c - W[h] * q; P[h] = O[h] + D[h] * r + N[h] * l; }
        point(m.p, X, 0, P[0], P[1], P[2]); for (h = 0; h < 3; h++) m.axe[h] = T[h] * s;                                      /* la paume enveloppe la jante, le pouce vers midi */
        q = max(0, 2.45 - b); m.tour = -s * max(-0.8, 0.85 - 0.30 * q * q);
      } };
    }

    /* ================================ chute : quinze points, leurs liens, le sol et la machine */
    function lireCorps(o_, p, v) { var i, j; for (i = 0; i < 15; i++) { j = ART[i]; if (i === 2) { vmoins(W1, S.casque, S.T0[4]); qrot(W1, p.Q[4], W1); vplus(W1, W1, p.T[4], 1); } else vcop(W1, p.T[j]); versMonde(W1, outils.RV, W1); o_[3 * i] = W1[0] + v.x; o_[3 * i + 1] = W1[1] + v.y; o_[3 * i + 2] = W1[2] + v.z; } }
    function lancer(v, dt) {
      var i, a, b, c, n, cote = outils.RV[3] > 0.04 ? -1 : outils.RV[3] < -0.04 ? 1 : alea() < 0.5 ? -1 : 1; lireCorps(C, z, v); n = st[PMOI] > 0 && dt > 0 ? 1 / dt : 0; cote *= 1.3 * lisse(0.5, 0.95, outils.RV[4]);
      a = st[VX]; b = st[VY]; c = st[VZ];                                                                                      /* l’élan d’avant le choc, plus un peu de ce que la machine lui donne en se dérobant : il part du côté de la selle, et de celui où elle penche */
      for (i = 0; i < 15; i++) { LIBRE[i] = 0; CV[3 * i] = borne(n * (C[3 * i] - CA[3 * i]), -25, 25) * 0.4 + a * 0.6 + 1.5 * outils.RV[1] + cote * outils.RV[0]; CV[3 * i + 1] = borne(n * (C[3 * i + 1] - CA[3 * i + 1]), -9, 9) * 0.4 + b * 0.6 + 1.8 * max(0.2, outils.RV[4]); CV[3 * i + 2] = borne(n * (C[3 * i + 2] - CA[3 * i + 2]), -25, 25) * 0.4 + c * 0.6 + 1.5 * outils.RV[7] + cote * outils.RV[6]; }
      if (n > 0) for (i = 0; i < 45; i++) C[i] = CA[i];                                                                        /* on repart de l’image d’avant : la chute avance d’elle-même jusqu’à celle-ci */
      /* il passe par-dessus le guidon : une bascule vers l’avant, deux tiers de tour par seconde à trente-six à l’heure */
      b = sqrt(a * a + c * c); if (b > 1) { n = 2 * PI * min(0.066 * b, 0.95) / b; for (i = 0; i < 15; i++) { CV[3 * i] += a * n * (C[3 * i + 1] - C[1]); CV[3 * i + 1] -= n * (a * (C[3 * i] - C[0]) + c * (C[3 * i + 2] - C[2])); CV[3 * i + 2] += c * n * (C[3 * i + 1] - C[1]); } }
      st[ENER] = 1e9; st[CALME] = 0; st[REPOS_] = 0.25 + 0.45 * alea();
    }
    /* un homme garde du ressort dans les jambes : elles se rallongent d’elles-mêmes, hanches et genoux à peine pliés. a et b s’éloignent ou se rapprochent, sans rien donner au reste du corps */
    function tendre(a, b, l, h) {
      var x = C[b] - C[a], y = C[b + 1] - C[a + 1], zz = C[b + 2] - C[a + 2], d = sqrt(x * x + y * y + zz * zz) || 1e-6, f; x /= d; y /= d; zz /= d;
      f = 0.5 * h * borne(70 * (l - d) - 7 * ((CV[b] - CV[a]) * x + (CV[b + 1] - CV[a + 1]) * y + (CV[b + 2] - CV[a + 2]) * zz), -30, 30); x *= f; y *= f; zz *= f; CV[b] += x; CV[b + 1] += y; CV[b + 2] += zz; CV[a] -= x; CV[a + 1] -= y; CV[a + 2] -= zz;
    }
    /* il se protège : les mains cherchent le sol, devant lui, dès qu’il a quitté la machine */
    function parer(h) {
      if (st[TEMPS] > 0.12) { tendre(27, 39, 0.86 * LJ, h); tendre(30, 42, 0.80 * LJ, h); tendre(9, 33, TRONC_, h); tendre(12, 36, 0.94 * TRONC_, h); }
      var x = CV[0], z_ = CV[2], d = sqrt(x * x + z_ * z_), g = lisse(0.04, 0.14, st[TEMPS]) * (1 - lisse(0.9, 1.3, st[TEMPS])), k, j, a, b, c; if (!(g > 0)) return; x = d > 0.3 ? x / d : 0; z_ = d > 0.3 ? z_ / d : 0;
      for (k = 0; k < 2; k++) { j = 21 + 3 * k; a = C[3] + 0.36 * x + (k ? -z_ : z_) * 0.17 - C[j]; b = C[4] - 0.40 - C[j + 1]; c = C[5] + 0.36 * z_ + (k ? x : -x) * 0.17 - C[j + 2]; CV[j] += (70 * a - 9 * (CV[j] - CV[3])) * h * g; CV[j + 1] += (70 * b - 9 * (CV[j + 1] - CV[4])) * h * g; CV[j + 2] += (70 * c - 9 * (CV[j + 2] - CV[5])) * h * g; }
    }
    /* un corps n’est pas un ressort : ce qui le déforme s’amortit, pas ce qui le porte ni ce qui le fait tourner */
    function amollir(h) {
      var i, j, x = 0, y = 0, z_ = 0, vx = 0, vy = 0, vz = 0, a, b, c, p, q, r_, l1 = 0, l2 = 0, l3 = 0, xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0, D, w1, w2, w3, k = 1 - exp(-3 * h), f = 1 - 0.35 * h;
      for (i = 0; i < 45; i += 3) { x += C[i] / 15; y += C[i + 1] / 15; z_ += C[i + 2] / 15; vx += CV[i] / 15; vy += CV[i + 1] / 15; vz += CV[i + 2] / 15; }
      for (i = 0; i < 45; i += 3) { a = C[i] - x; b = C[i + 1] - y; c = C[i + 2] - z_; p = CV[i] - vx; q = CV[i + 1] - vy; r_ = CV[i + 2] - vz; l1 += b * r_ - c * q; l2 += c * p - a * r_; l3 += a * q - b * p; xx += b * b + c * c; yy += a * a + c * c; zz += a * a + b * b; xy -= a * b; xz -= a * c; yz -= b * c; }
      xx += 1e-3; yy += 1e-3; zz += 1e-3; a = yy * zz - yz * yz; b = xz * yz - xy * zz; c = xy * yz - xz * yy; D = xx * a + xy * b + xz * c;
      w1 = f * (a * l1 + b * l2 + c * l3) / D; w2 = f * (b * l1 + (xx * zz - xz * xz) * l2 + (xy * xz - xx * yz) * l3) / D; w3 = f * (c * l1 + (xy * xz - xx * yz) * l2 + (xx * yy - xy * xy) * l3) / D;
      for (i = 0; i < 45; i += 3) { a = C[i] - x; b = C[i + 1] - y; c = C[i + 2] - z_; CV[i] += (vx + w2 * c - w3 * b - CV[i]) * k; CV[i + 1] += (vy + w3 * a - w1 * c - CV[i + 1]) * k; CV[i + 2] += (vz + w1 * b - w2 * a - CV[i + 2]) * k; }
    }
    function tomber(v, dt) {
      var n = max(1, Math.ceil(dt * 110)), h = dt / n, s, i, j, a, b, d, x, y, zz, l, k, w, g, nx, ny, nz, RV = outils.RV, B = RM.meta.boite, bx = B[1][0] - 0.16, bz = B[1][2] - 0.08, by0 = 0.34, by1 = 0.98, vmoy = 0, q, pousse, w0; for (i = 0; i < 45; i++) CD[i] = C[i];
      for (s = 0; s < n; s++) {
        parer(h); pousse = false; a = 1 - 0.25 * h; for (i = 0; i < 45; i++) CA[i] = C[i]; for (i = 0; i < 15; i++) { CV[3 * i + 1] -= 9.81 * h; for (j = 0; j < 3; j++) { CV[3 * i + j] *= a; C[3 * i + j] += CV[3 * i + j] * h; } }
        for (i = 0; i < 15; i++) {                             /* le sol sous chaque point : un petit plan, relevé une fois par sous-pas */
          j = 3 * i; y = hauteur(C[j], C[j + 2], C[j + 1]); nx = 0; nz = 0; if (sol && C[j + 1] - y < GROS[i] + 0.12) { nx = (y - hauteur(C[j] + 0.08, C[j + 2], C[j + 1])) / 0.08; nz = (y - hauteur(C[j], C[j + 2] + 0.08, C[j + 1])) / 0.08; }
          ny = 1 / sqrt(1 + nx * nx + nz * nz); SOL[4 * i] = nx * ny; SOL[4 * i + 1] = ny; SOL[4 * i + 2] = nz * ny; SOL[4 * i + 3] = (C[j] * nx + y + C[j + 2] * nz) * ny;
        }
        for (k = 0; k < 7; k++) {
          for (i = 0; i < n0; i++) { a = 3 * LIENS[3 * i]; b = 3 * LIENS[3 * i + 1]; x = C[b] - C[a]; y = C[b + 1] - C[a + 1]; zz = C[b + 2] - C[a + 2]; d = sqrt(x * x + y * y + zz * zz) || 1e-6; l = 0.5 * LIENS[3 * i + 2] * (d - L0[i]) / d; x *= l; y *= l; zz *= l; C[a] += x; C[a + 1] += y; C[a + 2] += zz; C[b] -= x; C[b + 1] -= y; C[b + 2] -= zz; }
          for (i = 0; i < ECARTS.length; i += 3) { a = 3 * ECARTS[i]; b = 3 * ECARTS[i + 1]; x = C[b] - C[a]; y = C[b + 1] - C[a + 1]; zz = C[b + 2] - C[a + 2]; d = sqrt(x * x + y * y + zz * zz) || 1e-6; if (d >= ECARTS[i + 2]) continue; l = max(0.4 * (d - ECARTS[i + 2]), -0.35 * h) / d; ecarter(a, b, x * l, y * l, zz * l); }
          hanche(27, 33); hanche(30, 36); plier(9, 11, 13, 1, 0, h); plier(10, 12, 14, 1, 0, h); plier(3, 5, 7, -0.7, -0.45, h); plier(4, 6, 8, -0.7, 0.45, h);
          for (i = 0; i < 15; i++) {
            j = 3 * i; g = GROS[i];
            /* la machine, comme une grosse boîte : on en ressort par le côté le plus proche, sans élan */
            W1[0] = C[j] - v.x; W1[1] = C[j + 1] - v.y; W1[2] = C[j + 2] - v.z; versCaisse(W2, RV, W1); x = bx + g - abs(W2[0]); zz = bz + g - abs(W2[2]); y = by1 + g - W2[1]; w = W2[1] - by0 + g;
            if (!(x > 0 && zz > 0 && y > 0 && w > 0)) LIBRE[i] = 1; else if (LIBRE[i]) {                                       /* à califourchon au départ : la machine ne le repousse qu’une fois quittée */
              if (y < 0.24 && RV[4] > 0.3) q = 1; else q = x < zz ? 0 : 2; W3[0] = W3[1] = W3[2] = 0; W3[q] = q === 1 ? 1 : W2[q] < 0 ? -1 : 1; versMonde(W3, RV, W3);
              pousse = true; l = min(q === 1 ? y : q ? zz : x, 0.75 * h);                                                                     /* cinq mètres par seconde au plus */ for (q = 0; q < 3; q++) C[j + q] += W3[q] * l; d = (C[j] - CA[j]) * W3[0] + (C[j + 1] - CA[j + 1]) * W3[1] + (C[j + 2] - CA[j + 2]) * W3[2] - (v.v.x * W3[0] + v.v.y * W3[1] + v.v.z * W3[2]) * h; for (q = 0; q < 3; q++) CA[j + q] += W3[q] * d;
            }
            nx = SOL[4 * i]; ny = SOL[4 * i + 1]; nz = SOL[4 * i + 2]; y = SOL[4 * i + 3] + g - (C[j] * nx + C[j + 1] * ny + C[j + 2] * nz);
            if (y > 0) {
              y = min(y, 0.2); C[j] += nx * y; C[j + 1] += ny * y; C[j + 2] += nz * y; x = C[j] - CA[j]; w = C[j + 1] - CA[j + 1]; zz = C[j + 2] - CA[j + 2]; d = x * nx + w * ny + zz * nz; x -= d * nx; w -= d * ny; zz -= d * nz;
              if (d > 0.004) { d -= 0.004; CA[j] += nx * d; CA[j + 1] += ny * d; CA[j + 2] += nz * d; }                       /* le sol arrête, il ne relance pas */
              d = sqrt(x * x + w * w + zz * zz); w0 = 1 - lisse(0.4, 2.2, d / h); l = d > 1e-7 ? min(1, (melange(0.34, 0.70, w0) * y + 0.0004 * w0) / d) : 0; C[j] -= x * l; C[j + 1] -= w * l; C[j + 2] -= zz * l;      /* frottement */
            }
          }
        }
        for (i = 0; i < 45; i++) CV[i] = (C[i] - CA[i]) / h; amollir(h); apaiser(pousse);
      }
      for (i = 0; i < 45; i++) vmoy += abs(C[i] - CD[i]);                                                                      /* le chemin fait depuis l’image d’avant : un point coincé contre la machine peut trembler sans que le corps bouge */
      st[CALME] = vmoy / (15 * dt) < 0.45 ? st[CALME] + dt : 0; for (i = 0; i < 45; i++) if (C[i] - C[i] !== 0) { lireCorps(C, zB, v); CV.fill(0); st[CALME] = 9; break; }
    }
    /* un genou ne plie que vers l’avant, un coude vers l’arrière et le dehors */
    function plier(a, b, c, av, dr, h) {
      var f1, f2, f3, r1, r2, r3, u1, u2, u3, d, x; r1 = C[30] - C[27]; r2 = C[31] - C[28]; r3 = C[32] - C[29]; u1 = C[3] - C[0]; u2 = C[4] - C[1]; u3 = C[5] - C[2]; f1 = u2 * r3 - u3 * r2; f2 = u3 * r1 - u1 * r3; f3 = u1 * r2 - u2 * r1;
      d = sqrt(f1 * f1 + f2 * f2 + f3 * f3) || 1; x = sqrt(r1 * r1 + r2 * r2 + r3 * r3) || 1; f1 = av * f1 / d + dr * r1 / x; f2 = av * f2 / d + dr * r2 / x; f3 = av * f3 / d + dr * r3 / x; a *= 3; b *= 3; c *= 3;
      d = (C[b] - (C[a] + C[c]) / 2) * f1 + (C[b + 1] - (C[a + 1] + C[c + 1]) / 2) * f2 + (C[b + 2] - (C[a + 2] + C[c + 2]) / 2) * f3 - 0.03; if (d >= 0) return; d = min(-0.2 * d, 0.2 * h); ecarter(b, a, f1 * d, f2 * d, f3 * d); ecarter(b, c, f1 * d, f2 * d, f3 * d);
    }
    /* une cuisse va de vingt-cinq degrés en arrière du tronc à cent vingt en avant ; au-delà elle l’entraîne : le corps roule d’un bloc au lieu de se replier sur lui-même */
    function hanche(a, b) {
      var r1 = C[30] - C[27], r2 = C[31] - C[28], r3 = C[32] - C[29], u1 = C[3] - C[0], u2 = C[4] - C[1], u3 = C[5] - C[2], f1 = u2 * r3 - u3 * r2, f2 = u3 * r1 - u1 * r3, f3 = u1 * r2 - u2 * r1, x = C[b] - C[a], y = C[b + 1] - C[a + 1], zz = C[b + 2] - C[a + 2], t = sqrt(u1 * u1 + u2 * u2 + u3 * u3) || 1, d = sqrt(f1 * f1 + f2 * f2 + f3 * f3) || 1, p, q, l, g;
      u1 /= t; u2 /= t; u3 /= t; f1 /= d; f2 /= d; f3 /= d; p = x * f1 + y * f2 + zz * f3; q = x * u1 + y * u2 + zz * u3; l = sqrt(p * p + q * q); if (l < 0.08) return; g = atan2(p, -q); if (g >= -0.45 && g <= 2.1) return;
      d = 0.3 * borne(g < -0.45 && g > -2.31 ? -0.45 - g : (g > 0 ? 2.1 : 2.1 - 2 * PI) - g, -0.6, 0.6); x = f1 * -q / l + u1 * p / l; y = f2 * -q / l + u2 * p / l; zz = f3 * -q / l + u3 * p / l; g = d * l * l / t; d *= l;
      C[b] += x * d; C[b + 1] += y * d; C[b + 2] += zz * d; C[a] -= x * d + f1 * g; C[a + 1] -= y * d + f2 * g; C[a + 2] -= zz * d + f3 * g; C[3] += f1 * g; C[4] += f2 * g; C[5] += f3 * g;
    }
    /* deux points s’écartent, de (x, y, z) chacun : leur place change, pas leur élan. Sans quoi un corps replié se détendrait comme un ressort */
    function ecarter(a, b, x, y, zz) { C[a] += x; C[a + 1] += y; C[a + 2] += zz; CA[a] += x; CA[a + 1] += y; CA[a + 2] += zz; C[b] -= x; C[b + 1] -= y; C[b + 2] -= zz; CA[b] -= x; CA[b + 1] -= y; CA[b + 2] -= zz; }
    /* et rien ne lui rend l’énergie perdue, sinon la machine qui le pousse */
    function apaiser(pousse) {
      var i, c = 0, p = 0, k; for (i = 0; i < 45; i += 3) { c += CV[i] * CV[i] + CV[i + 1] * CV[i + 1] + CV[i + 2] * CV[i + 2]; p += C[i + 1]; } c /= 30; p *= 9.81 / 15;
      if (!pousse && c + p > st[ENER] && c > 1e-6) { k = max(0, st[ENER] - p) / c; k = sqrt(k); for (i = 0; i < 45; i++) CV[i] *= k; c *= k * k; } st[ENER] = c + p;
    }
    var TRONC_ = 0.95 * distance0(3, 11);                       /* de l’épaule au genou, presque droit */
    function pt(o_, i) { o_[0] = C[3 * i]; o_[1] = C[3 * i + 1]; o_[2] = C[3 * i + 2]; return o_; }
    /* des quinze points aux vingt os, dans le repère du monde (à l’origine près : on retranche la place du bassin pour garder la finesse) */
    function poserMou(p) {
      var k, a, b; repereDe(p.Q[0], pt(H1, 9), pt(H2, 10), pt(H3, 0), pt(W1, 1)); qmul(p.Q[0], p.Q[0], qinv(QC, F0b)); repereDe(p.Q[2], pt(H1, 3), pt(H2, 4), pt(H3, 0), pt(W1, 1)); qmul(p.Q[2], p.Q[2], qinv(QC, F0t)); pt(p.T[0], 0);
      qmel(QC, p.Q[0], p.Q[2], 0.5); qcop(QA, p.Q[2]); suit(S, p, 1, QC); suit(S, p, 2, QA);
      for (k = 0; k < 2; k++) {
        a = S.epaule[k]; suit(S, p, a); suit(S, p, a + 1); pt(H1, 7 + k); pt(H2, 5 + k); POLE[0] = H2[0] - 0.5 * (p.T[a + 1][0] + H1[0]); POLE[1] = H2[1] - 0.5 * (p.T[a + 1][1] + H1[1]); POLE[2] = H2[2] - 0.5 * (p.T[a + 1][2] + H1[2]); membre(S, p, a + 1, H1, POLE, null); qcop(p.Q[a + 3], p.Q[a + 2]);
        b = S.jambe[k]; suit(S, p, b); pt(H1, 13 + k); pt(H2, 11 + k); POLE[0] = H2[0] - 0.5 * (p.T[b][0] + H1[0]); POLE[1] = H2[1] - 0.5 * (p.T[b][1] + H1[1]); POLE[2] = H2[2] - 0.5 * (p.T[b][2] + H1[2]); membre(S, p, b, H1, POLE, null); qcop(p.Q[b + 2], p.Q[b + 1]);
      }
      vmoins(H1, S.casque, S.T0[3]); qrot(H1, p.Q[2], H1); suit(S, p, 3); pt(H2, 2); vmoins(H2, H2, p.T[3]); qentre(QA, H1, H2); qmul(QA, QA, p.Q[2]); qmel(QC, p.Q[2], QA, 0.5); qcop(p.Q[3], QC); suit(S, p, 4, QA); if (S.sac >= 0) suit(S, p, S.sac);
    }

    /* ================================ à pied : un marcheur dont les pieds, une fois posés, ne bougent plus */
    var LJ = S.lon[S.jambe[0]] + S.lon[S.jambe[0] + 1], CHEV = S.T0[S.jambe[0] + 2][1] - S.pied[0][1], HANCHE = S.T0[S.jambe[0]][1], STAT = LJ * 0.975 + CHEV - HANCHE;                     /* hauteur de l’assise fictive quand il est debout */
    eP.cuisse[0].actif = eP.cuisse[1].actif = eP.bras[0].actif = eP.bras[1].actif = true;
    function poserMarcheur(x, zz, cap, y) { var k; st[MX] = x; st[MZ] = zz; st[MCAP] = cap; st[MY] = hauteur(x, zz, y); for (k = 0; k < 2; k++) { neutre(W1, k, 0, 0); vcop(pas_.plante[k], W1); vcop(pas_.dest[k], W1); vcop(pas_.de[k], W1); pas_.u[k] = 1; pas_.cap[k] = cap; } st[MV] = st[MWX] = st[MWZ] = 0; }
    function neutre(o_, k, av, ecart) { var s = k ? 1 : -1, c = cos(st[MCAP]), n = sin(st[MCAP]), a = s * (0.105 + ecart); o_[0] = st[MX] + a * c - av * n; o_[2] = st[MZ] - a * n - av * c; o_[1] = hauteur(o_[0], o_[2], st[MY]); return o_; }
    /* avancer jusqu’à (x, z, cap) ; prise : 0 bras ballants, 1 mains sur la barre ; bas : 0 debout, 1 un genou à terre ; quatre : à quatre pattes ; assis : par terre, appuyé sur les mains */
    function marcher(v, dt, x, zz, cap, vmax, prise_, bas, quatre, assis) {
      var dx = x - st[MX], dz = zz - st[MZ], d = sqrt(dx * dx + dz * dz), vit, k, a, b, b2, c, s, t, h, autre, loinP, u, pl, w, da, ax_ = 0, az_ = 0;
      if (dt > 0) { a = d > 1e-5 ? min(vmax, 5 * d) / d : 0; b = part(dt, 0.10); st[MWX] += (dx * a - st[MWX]) * b; st[MWZ] += (dz * a - st[MWZ]) * b; st[MX] += st[MWX] * dt; st[MZ] += st[MWZ] * dt; st[MV] = sqrt(st[MWX] * st[MWX] + st[MWZ] * st[MWZ]); da = ((cap - st[MCAP]) % (2 * PI) + 3 * PI) % (2 * PI) - PI; st[MCAP] += da * part(dt, 0.14); }
      h = hauteur(st[MX], st[MZ], st[MY]); st[MY] += (h - st[MY]) * part(dt, 0.10); vit = st[MV]; if (vit > 1e-4) { ax_ = st[MWX] / vit; az_ = st[MWZ] / vit; } t = lisse(0.25, 0.85, prise_);
      for (k = 0; k < 2; k++) {                                /* le pied le plus en retard se lève quand l’autre porte */
        autre = 1 - k; b = melange(bas * (k ? 0.24 : -0.22), k ? 0.02 : -0.26, t); b2 = melange(bas * (k ? -0.22 : 0.24), k ? -0.26 : 0.02, t); c = 0.42 - 0.05 * min(vit, 2.4); a = 0.5 * (0.30 + 0.20 * min(vit, 2.4));      /* durée d’un pas levé, demi-longueur du pas */
        if (pas_.u[k] >= 1 && dt > 0 && !(assis > 0 || quatre > 0.8)) {
          neutre(W1, k, b, 0); vmoins(W2, W1, pas_.plante[k]); W2[1] = 0; loinP = W2[0] * ax_ + W2[2] * az_; s = norme(W2);
          vmoins(W3, neutre(W3, autre, b2, 0), pas_.plante[autre]); W3[1] = 0;
          if (pas_.u[autre] > 0.86 && (vit > 0.15 ? loinP > a * 0.8 || s > 0.5 : s > 0.07) && s >= norme(W3) - 0.03) { pas_.u[k] = 0; vcop(pas_.de[k], pas_.plante[k]); vcop(pas_.dest[k], pas_.plante[k]); }
        }
        if (pas_.u[k] >= 1) pas_.plante[k][1] = hauteur(pas_.plante[k][0], pas_.plante[k][2], st[MY]); else {
          pas_.u[k] = min(1, pas_.u[k] + dt / c); neutre(W1, k, b, 0); s = a * lisse(0.05, 0.4, vit) + vit * c * (1 - pas_.u[k]); b2 = part(dt, 0.035);          /* où il se posera : le point neutre à venir, un demi-pas devant */
          pas_.dest[k][0] += (W1[0] + ax_ * s - pas_.dest[k][0]) * b2; pas_.dest[k][2] += (W1[2] + az_ * s - pas_.dest[k][2]) * b2; pas_.dest[k][1] = hauteur(pas_.dest[k][0], pas_.dest[k][2], st[MY]);
          u = lisse(0, 1, pas_.u[k]); for (h = 0; h < 3; h++) pas_.plante[k][h] = melange(pas_.de[k][h], pas_.dest[k][h], u); pas_.plante[k][1] += (0.05 + 0.03 * min(vit, 2)) * sin(PI * pas_.u[k]); da = ((st[MCAP] - pas_.cap[k]) % (2 * PI) + 3 * PI) % (2 * PI) - PI; pas_.cap[k] += da * part(dt, 0.07);
        }
      }
      /* le corps, dans le repère du marcheur : origine au sol sous lui, nez vers −z */
      c = cos(st[MCAP]); s = sin(st[MCAP]); a = 0; for (k = 0; k < 2; k++) a += 0.5 * (min(pas_.plante[k][1], st[MY] + 0.35) - st[MY]);
      eP.assise[0] = 0; eP.assise[1] = melange(melange(STAT - 0.045 - 0.42 * bas - 0.15 * prise_ + 0.6 * a - 0.03 * min(1, vit), S.lon[S.jambe[0]] + 0.05 - HANCHE, quatre), 0.03, assis); eP.assise[2] = 0.05 * prise_ - 0.10 * quatre; eP.decale[0] = eP.decale[1] = eP.decale[2] = 0; eP.tangage = melange(melange(-7 + 34 * prise_ + 40 * bas + 3 * vit, 76, quatre), -20, assis) * RAD; eP.roulis = 0; eP.lacet = 0;
      loinP = (pas_.plante[1][0] - pas_.plante[0][0]) * s + (pas_.plante[1][2] - pas_.plante[0][2]) * c;                      /* de combien le pied droit est derrière le gauche : le bras balance à l’opposé */
      for (k = 0; k < 2; k++) {
        pl = pas_.plante[k]; w = eP.pieds[k]; dx = pl[0] - st[MX]; dz = pl[2] - st[MZ]; w.p[0] = dx * c - dz * s; w.p[1] = pl[1] - st[MY]; w.p[2] = dx * s + dz * c; u = pas_.u[k]; da = pas_.cap[k] - st[MCAP]; qaxe(QA, 0, 1, 0, da);
        t = u < 1 ? -34 * sin(PI * min(1, u * 1.7)) * (1 - u) + 14 * sin(PI * max(0, u * 2 - 1)) : 0; t = t * min(1, 0.4 + vit) - (k === 0 ? 38 * lisse(0.2, 0.8, bas) * (1 - quatre) * (1 - assis) : 0) - prise_ * (k === 0 ? 16 : 0) * (u >= 1 ? 1 : 0) - 64 * quatre * (u >= 1 ? 1 : 1 - lisse(0, 0.6, u)); qaxe(QC, 1, 0, 0, t * RAD); qmul(w.q, QA, QC); w.p[1] += abs(sin(t * RAD)) * 0.10;
        eP.cuisse[k].v[0] = k ? 0.22 : -0.22; eP.cuisse[k].v[1] = assis - 0.8 * quatre; eP.cuisse[k].v[2] = -1;
        w = eP.mains[k]; w.libre = true; w.part = 1; a = borne((k ? -loinP : loinP) * 0.42, -0.22, 0.22); w.poignet[0] = (k ? 1 : -1) * (0.27 - 0.05 * bas); w.poignet[1] = eP.assise[1] + 0.05 + 0.6 * abs(a) - 0.12 * bas; w.poignet[2] = -0.08 + a - 0.30 * bas; qaxe(w.dir, 1, 0, 0, 0.12);
        eP.bras[k].v[0] = (k ? 1 : -1) * 0.45; eP.bras[k].v[1] = -0.25 * prise_; eP.bras[k].v[2] = 1 - 0.55 * prise_;
        if (quatre > 0 || assis > 0) {                         /* les mains au sol : devant lui à quatre pattes, derrière lui assis */
          t = max(quatre, assis); a = quatre >= assis ? -0.60 : 0.26; b = k ? 0.21 : -0.21; if (assis > quatre) b *= 1.5; dx = st[MX] + b * c + a * s; dz = st[MZ] - b * s + a * c; b2 = hauteur(dx, dz, st[MY]) - st[MY] + 0.075;
          w.poignet[0] = melange(w.poignet[0], b, t); w.poignet[1] = melange(w.poignet[1], b2, t); w.poignet[2] = melange(w.poignet[2], a, t); qaxe(QC, 1, 0, 0, (quatre >= assis ? 1.15 : 1.05) * t); qcop(w.dir, QC); eP.bras[k].v[1] = melange(eP.bras[k].v[1], 0.3, t);
        }
        if (prise_ > 0) {                                      /* les mains se ferment sur la barre du porte-bagages, comme sur le guidon */
          b = (k ? 1 : -1) * min(0.30, outils.barre[0] * 0.8); W1[0] = b; W1[1] = outils.barre[1] - 0.012; W1[2] = outils.barre[2]; versMonde(W1, outils.RV, W1); dx = W1[0] + v.x - st[MX]; dz = W1[2] + v.z - st[MZ];
          w.p[0] = dx * c - dz * s; w.p[1] = W1[1] + v.y - st[MY]; w.p[2] = dx * s + dz * c; W1[0] = k ? 1 : -1; W1[1] = W1[2] = 0; versMonde(W1, outils.RV, W1); w.axe[0] = W1[0] * c - W1[2] * s; w.axe[1] = W1[1]; w.axe[2] = W1[0] * s + W1[2] * c; w.libre = false; w.part = lisse(0, 1, prise_);
        }
      }
      /* il regarde la machine, ou droit devant */
      qaxe(eP.regard, 1, 0, 0, (-14 + 6 * prise_ - 10 * bas - 14 * quatre + 12 * assis) * RAD); eP.suite = part(dt, 0.05); poserPilote(S, eP, zP); qaxe(QA, 0, 1, 0, st[MCAP]);
      for (k = 0; k < S.n; k++) { qmul(zP.Q[k], QA, zP.Q[k]); W1[0] = zP.T[k][0]; W1[1] = zP.T[k][1]; W1[2] = zP.T[k][2]; zP.T[k][0] = st[MX] + W1[0] * c + W1[2] * s; zP.T[k][1] = st[MY] + W1[1]; zP.T[k][2] = st[MZ] - W1[0] * s + W1[2] * c; }
    }
    /* un point du véhicule, au sol : (x, z) dans son repère à plat → W5 */
    function autour(v, x, zz) { var c = cos(st[CAP]), s = sin(st[CAP]); W5[0] = v.x + x * c + zz * s; W5[2] = v.z - x * s + zz * c; return W5; }

    /*
     * ================================ monter et descendre : trois appuis, jamais de vol plané
     * u : 0, debout à côté, 1, en selle. La main de ce côté prend sa poignée, le pied se pose sur le marchepied et porte tout ; le bassin s’élève au-dessus de lui ; l’autre jambe
     * enjambe l’arrière de la selle ; il s’assied, puis le second pied et la seconde main trouvent leur place. L’arrivée est la pose en selle elle-même : rien à raccorder.
     */
    var ECART_ = 0.66, RECUL_ = 0.12;
    function autourDe(v) { return autour(v, (st[COTE] || -1) * ECART_, RECUL_); }
    function posee(w) { w[1] = hauteur(w[0], w[2], st[MY]); return w; }
    function auSol(o_, v, x, zz) { autour(v, x, zz); W1[0] = W5[0] - v.x; W1[1] = hauteur(W5[0], W5[2], v.y + 0.3) - v.y; W1[2] = W5[2] - v.z; return versCaisse(o_, outils.RV, W1); }
    function bouge(q, o_, a, b, c) { q[0] = o_[0] + a; q[1] = o_[1] + b; q[2] = o_[2] + c; }
    function monte(v, dt, X, G, u) {
      var s = st[COTE], k = s > 0 ? 1 : 0, j = 1 - k, haut, i, m, t, a, w, ic, H = max(e.assise0[1], outils.barre[1]) + 0.17;
      aBord(v, dt, X, G); auSol(W2, v, s * ECART_, RECUL_); haut = STAT - 0.045;
      /* l’assise : debout au sol, debout sur le marchepied, au-dessus de la selle, en selle */
      vcop(pA[0], W2); pA[0][1] += haut; bouge(pA[1], W2, -s * 0.10, haut + 0.02, 0); bouge(pA[2], e.pieds[k].p, -s * 0.05, min(haut - 0.04, e.assise[1] + 0.27 - e.pieds[k].p[1]), 0.10); bouge(pA[3], e.assise, s * 0.10, 0.17, 0.02); vcop(pA[4], e.assise); courbe(eM.assise, T_ASSISE, pA, u);
      t = lisse(0.55, 0.97, u); for (i = 0; i < 3; i++) eM.decale[i] = e.decale[i] * t; a = sin(PI * borne((u - 0.15) / 0.75, 0, 1)); eM.tangage = melange(6 * RAD, e.tangage, lisse(0.6, 1, u)) + 27 * RAD * a * (1 - 0.35 * t); eM.roulis = e.roulis * t + s * 11 * RAD * sin(PI * borne((u - 0.25) / 0.6, 0, 1)); eM.lacet = e.lacet * t + s * 17 * RAD * (1 - lisse(0.45, 0.85, u)); eM.coudes = 0;
      /* le pied d’appui */
      auSol(W2, v, s * (ECART_ - 0.09), RECUL_ - 0.10); t = lisse(0.01, 0.25, u); m = eM.pieds[k]; for (i = 0; i < 3; i++) m.p[i] = melange(W2[i], e.pieds[k].p[i], t); m.p[1] += 0.13 * sin(PI * t); qaxe(QA, 1, 0, 0, 16 * RAD * sin(PI * t)); qmul(m.q, e.pieds[k].q, QA);
      /* la jambe qui enjambe */
      auSol(pJ[0], v, s * (ECART_ + 0.12), RECUL_ + 0.10); pJ[1][0] = s * 0.46; pJ[1][1] = H - 0.10; pJ[1][2] = e.assise0[2] + 0.62; pJ[2][0] = -s * 0.04; pJ[2][1] = H + 0.05; pJ[2][2] = e.assise0[2] + 0.50; pJ[3][0] = -s * 0.50; pJ[3][1] = e.assise0[1] - 0.12; pJ[3][2] = e.assise0[2] + 0.22; vcop(pJ[4], e.pieds[j].p); courbe(eM.pieds[j].p, T_JAMBE, pJ, u);
      qaxe(QA, 1, 0, 0, -48 * RAD * sin(PI * borne((u - 0.14) / 0.78, 0, 1))); qmul(eM.pieds[j].q, e.pieds[j].q, QA);
      /* les mains : l’une ne lâche plus sa poignée, l’autre balance puis la rejoint */
      for (i = 0; i < 2; i++) { m = eM.mains[i]; w = e.mains[i]; vcop(m.p, w.p); vcop(m.axe, w.axe); m.libre = false; m.part = i === k ? lisse(0, 0.20, u) : lisse(0.60, 0.92, u); a = i ? 1 : -1; m.poignet[0] = eM.assise[0] + a * 0.29; m.poignet[1] = eM.assise[1] + 0.16 + 0.22 * lisse(0.1, 0.5, u); m.poignet[2] = eM.assise[2] - 0.10 - 0.24 * lisse(0.1, 0.5, u); qaxe(m.dir, 1, 0, 0, 0.12); }
      /* coudes et genoux : de la pose debout à celle du siège, sans changer de côté */
      for (i = 0; i < 2; i++) {
        a = i ? 1 : -1; w = eM.bras[i]; w.actif = true; ic = S.epaule[i] + 1; coudeDe(W3, ic); t = lisse(0.35, 0.95, u); w.v[0] = melange(a * 0.5, W3[0], t); w.v[1] = melange(-0.2, W3[1], t); w.v[2] = melange(0.8, W3[2], t);
        w = eM.cuisse[i]; w.actif = true; coudeDe(W3, S.jambe[i]); t = i === k ? lisse(0.2, 0.9, u) : lisse(0.70, 0.95, u); a = i === k ? 0 : lisse(0.20, 0.42, u); w.v[0] = melange(melange(i ? 0.22 : -0.22, -s * 0.75, a), W3[0], t); w.v[1] = melange(-0.55 * a, W3[1], t); w.v[2] = melange(melange(-1, -0.45, a), W3[2], t);
      }
      qaxe(QA, 1, 0, 0, -0.42); qaxe(QC, 0, 1, 0, s * 0.45); qmul(QA, QC, QA); qmel(eM.regard, QA, e.regard, lisse(0.45, 0.85, u)); eM.souple = true; eM.suite = part(dt, 0.045); poserPilote(S, eM, zB);
    }
    /* de quel côté pointe un coude ou un genou de la pose en selle */
    function coudeDe(o_, i) { var a = zB.T[i], b = zB.T[i + 1], c = zB.T[i + 2], j; for (j = 0; j < 3; j++) o_[j] = b[j] - 0.5 * (a[j] + c[j]); return unit(o_, o_); }

    /* ================================ d’un état à l’autre */
    function maj(v, dt, X, G, saute, reperes) {
      var p = v.pilote || {}, RV = outils.RV, mode, k, a, b, c, d, x, y, apied, ejecte; dt = dt > 0 ? dt : 0;
      QB[0] = v.q.x; QB[1] = v.q.y; QB[2] = v.q.z; QB[3] = v.q.w; qinv(QVi, QB); ejecte = !!p.ejecte && !baquet;
      if (saute) { a = st[FORCE]; neuf = true; st.fill(0); st[FORCE] = a; st[FONDU] = st[PRES] = 1; st[CAP] = atan2(RV[2], RV[8]); st[MODE] = ejecte ? PIED : BORD; }
      st[BASM] = 1e9; for (k = 0; k < 4; k++) st[BASM] = min(st[BASM], v.roues[k].y - 0.3);
      if (saute && ejecte) { autour(v, -1.15, 0.2); poserMarcheur(W5[0], W5[2], st[CAP], v.y); }
      if (dt > 0) {
        a = part(dt, 0.045); if (!saute) { st[AX] += ((v.v.x - st[39]) / dt - st[AX]) * a; st[AY] += ((v.v.y - st[40]) / dt - st[AY]) * a; st[AZ] += ((v.v.z - st[41]) / dt - st[AZ]) * a; } else { st[VX] = v.v.x; st[VY] = v.v.y; st[VZ] = v.v.z; }
        st[39] = v.v.x; st[40] = v.v.y; st[41] = v.v.z; a = part(dt, 0.11); if (st[MODE] === BORD) { st[VX] += (v.v.x - st[VX]) * a; st[VY] += (v.v.y - st[VY]) * a; st[VZ] += (v.v.z - st[VZ]) * a; }
      }
      a = -RV[2]; b = -RV[8]; if (a * a + b * b > 0.03) st[CAP] = atan2(-a, -b);
      apied = st[FORCE] > 0 ? 1 : p.apied > 0.02 && !(p.apied < st[PREC] - 1e-5) ? 1 : 0; st[PREC] = nb(p.apied, 0); if (passager || baquet) apied = 0;                      /* dès que la physique le rappelle, il lâche la barre */
      /* ---- ce qui change d’état */
      mode = st[MODE]; x = sqrt(v.v.x * v.v.x + v.v.z * v.v.z);
      if (ejecte && (mode === BORD || mode === MONTE)) { lancer(v, dt); changer(CHUTE, 0.16); st[RACINE] = 0; }
      else if (apied && mode === BORD && !ejecte) { st[COTE] = -1; st[U_] = 1; st[SENS] = -1; changer(MONTE, 0.12); }
      else if (!ejecte && !apied && mode === MONTE && st[SENS] < 0) st[SENS] = 1;
      else if (!ejecte && (mode === CHUTE || mode === RELEVE || mode === PIED) && !apied) {                                         /* on le rappelle en selle */
        if (st[VEUT] <= 0) { W1[0] = st[MX] - v.x; W1[2] = st[MZ] - v.z; st[COTE] = W1[0] * cos(st[CAP]) - W1[2] * sin(st[CAP]) > 0.05 ? 1 : -1; } autourDe(v); d = sqrt(pow2(st[MX] - W5[0]) + pow2(st[MZ] - W5[2]));
        if (mode !== PIED || d > 4.5 || x > 1.6 || st[OUI] <= 0 && st[VEUT] <= 0 && d > 1.1) {                          /* à terre, trop loin, ou la machine s’en va : il s’efface là-bas et reparaît, un pied sur le marchepied */
          if (mode !== PIED) { W1[0] = zW.T[0][0] - v.x; W1[1] = 0; W1[2] = zW.T[0][2] - v.z; versCaisse(W2, RV, W1); st[COTE] = W2[0] < 0 ? -1 : 1; } st[U_] = x > 1.6 ? 1 : 0.12; st[SENS] = 1; changer(x > 1.6 ? BORD : MONTE, 0); st[EFF] = 1; st[VEUT] = st[OUI] = 0;
        } else if (st[VEUT] <= 0) { st[VEUT] = 1; st[OUI] = 0; st[TEMPS] = 0; }
        else if (d < 0.10 || d < 0.35 && st[TEMPS] > 1.3) { st[U_] = 0; st[SENS] = 1; st[VEUT] = 0; changer(MONTE, 0.20); }
      } else if (ejecte && mode === PIED) st[OUI] = st[VEUT] = 0;
      else if (apied && mode === PIED && !ejecte && st[OUI] <= 0) { st[OUI] = 1; st[VEUT] = st[PORTE] = st[VAL] = 0; }
      mode = st[MODE]; st[TEMPS] += dt;
      /* ---- la pose visée */
      if (mode === MONTE) {
        st[U_] += dt * (st[SENS] > 0 ? (1 + 0.8 * min(x, 3)) / 1.15 : -1 / 0.95); if (st[U_] >= 1) { st[U_] = 1; changer(BORD, 0.12); mode = BORD; }
        else if (st[U_] <= 0) { autour(v, st[COTE] * ECART_, RECUL_); poserMarcheur(W5[0], W5[2], st[CAP], v.y); autour(v, st[COTE] * (ECART_ + 0.12), RECUL_ + 0.10); vcop(pas_.plante[st[COTE] > 0 ? 0 : 1], posee(W5)); autour(v, st[COTE] * (ECART_ - 0.09), RECUL_ - 0.10); vcop(pas_.plante[st[COTE] > 0 ? 1 : 0], posee(W5)); changer(PIED, 0.20); st[OUI] = apied; st[VEUT] = 1 - apied; st[PORTE] = st[VAL] = 0; mode = PIED; }
        else monte(v, dt, X, G, st[U_]);
      }
      if (mode === BORD) aBord(v, dt, X, G);
      else if (mode !== MONTE) {
        if (mode === CHUTE) {
          if (dt > 0) tomber(v, dt); poserMou(zP);
          if (st[CALME] > st[REPOS_] && st[TEMPS] > 0.9 || st[TEMPS] > 5) {                                                /* il se relève : à quatre pattes s’il est sur le ventre, assis d’abord s’il est sur le dos */
            W1[0] = W1[1] = 0; W1[2] = -1; qrot(W1, zP.Q[0], W1); st[DOS] = W1[1] > 0.12 ? 1 : 0; a = C[3] - C[0]; b = C[5] - C[2]; if (a * a + b * b < 0.02) { a = -sin(st[CAP]); b = -cos(st[CAP]); } if (st[DOS]) { a = -a; b = -b; }
            /* tout contre la machine, il s’en écarte en se ramassant */
            W1[0] = C[0] - v.x; W1[1] = 0; W1[2] = C[2] - v.z; c = cos(st[CAP]); d = sin(st[CAP]); x = W1[0] * c - W1[2] * d; y = W1[0] * d + W1[2] * c; k = RM.meta.boite[1]; W2[0] = k[0] + 0.40 - abs(x); W2[2] = k[2] + 0.45 - abs(y); W2[1] = 0;
            if (W2[0] > 0 && W2[2] > 0) { if (W2[0] < W2[2]) x += (x < 0 ? -1 : 1) * min(0.5, W2[0]); else y += (y < 0 ? -1 : 1) * min(0.5, W2[2]); } W3[0] = v.x + x * c + y * d; W3[2] = v.z - x * d + y * c;
            poserMarcheur(W3[0], W3[2], atan2(-a, -b), C[1]); for (k = 0; k < 2; k++) { neutre(W1, k, st[DOS] ? 0.46 : -0.40, 0.02); vcop(pas_.plante[k], W1); vcop(pas_.dest[k], W1); vcop(pas_.de[k], W1); } changer(RELEVE, 0.70); mode = RELEVE;
          }
        }
        if (mode === RELEVE) {
          a = st[TEMPS]; b = 1 - lisse(0.80, 1.35, a); c = 1 - lisse(1.40, 2.25, a); if (st[DOS] && a > 0.85 && a < 1.5 && dt > 0) { d = 0.62 * dt * sin(PI * (a - 0.85) / 0.65); st[MX] -= sin(st[MCAP]) * d; st[MZ] -= cos(st[MCAP]) * d; }              /* assis, il bascule par-dessus ses pieds */
          marcher(v, dt, st[MX], st[MZ], st[MCAP], 0, 0, c, st[DOS] ? 0 : b, st[DOS] ? b : 0); if (a > 2.3) { st[MODE] = PIED; st[TEMPS] = 0; st[OUI] = 0; }
        }
        if (mode === PIED) {
          if (st[OUI] > 0) {                                   /* faire le tour par la gauche, puis pousser */
            c = outils.barre[2]; if (st[PORTE] < 1) { autour(v, -0.80, c + 0.25); a = W5[0] - st[MX]; b = W5[2] - st[MZ]; if (a * a + b * b < 0.06) st[PORTE] = 1; }
            if (st[PORTE] >= 1) { autour(v, 0, c + 0.60); a = W5[0] - st[MX]; b = W5[2] - st[MZ]; if (a * a + b * b < 0.05) st[VAL] = min(1, st[VAL] + dt / 0.38); }
            marcher(v, dt, W5[0], W5[2], st[CAP] - 0.85 * (1 - st[VAL]), 2.8 * lisse(0.02, 0.35, st[TEMPS]), st[VAL], 0, 0, 0);              /* tourné vers la machine, puis face à elle */
          } else if (st[VEUT] > 0) {                           /* il revient se mettre en selle : le tour par son côté le plus proche, puis tout contre elle */
            st[VAL] = max(0, st[VAL] - dt / 0.2); W1[0] = st[MX] - v.x; W1[2] = st[MZ] - v.z; c = cos(st[CAP]); d = sin(st[CAP]); x = W1[0] * c - W1[2] * d; y = W1[0] * d + W1[2] * c; a = st[COTE];
            if (y > 0.95 && a * x < 0.70) autour(v, a * 0.98, max(1.35, y - 0.25)); else autourDe(v); a = W5[0] - st[MX]; b = W5[2] - st[MZ]; d = sqrt(a * a + b * b);
            marcher(v, dt, W5[0], W5[2], d > 0.45 ? atan2(-a, -b) : st[CAP], 2.8 * lisse(0, 0.25, st[TEMPS]), st[VAL], 0, 0, 0);
          } else {                                             /* éjecté : il revient à côté de la machine, sans la traverser, et l’attend */
            W1[0] = st[MX] - v.x; W1[1] = 0; W1[2] = st[MZ] - v.z; c = cos(st[CAP]); d = sin(st[CAP]); x = W1[0] * c - W1[2] * d; y = W1[0] * d + W1[2] * c; a = x < 0 ? -1.12 : 1.12;
            if (abs(y) > 1.35 && abs(x) < 0.95) autour(v, a, y * 0.98); else autour(v, a, 0.25); a = W5[0] - st[MX]; b = W5[2] - st[MZ]; d = sqrt(a * a + b * b); c = d > 0.35 ? atan2(-a, -b) : atan2(st[MX] - v.x, st[MZ] - v.z);
            marcher(v, dt, d < 14 ? W5[0] : st[MX], d < 14 ? W5[2] : st[MZ], c, 1.45 * lisse(0, 0.5, st[TEMPS]), 0, 0, 0, 0);
          }
        }
        versCaisseP(zB, zP, v);
      }
      /* ---- fondu depuis la pose gardée */
      if (st[FONDU] < 1) {
        k = st[FONDU] <= 0; st[FONDU] = st[DUREE] > 0 ? min(1, st[FONDU] + dt / st[DUREE]) : 1; a = lisse(0, 1, st[FONDU]); versCaisseP(zP, zD, v);
        meler(z, zP, zB, a, st[RACINE] > 0 ? a : 1, 0, k, 0);
      } else copier(z, zB);
      if (st[EFF] > 0) { versCaisseP(z, zD, v); st[PRES] = max(0, st[PRES] - dt / 0.16); if (st[PRES] <= 0) st[EFF] = 0; } else if (st[PRES] < 1) st[PRES] = min(1, st[PRES] + dt / 0.22);
      versMondeP(zW, z, v); if (dt > 0 && st[MODE] !== CHUTE) { lireCorps(CA, z, v); st[PMOI] = 1; }
      ecrireOs(S, z, OS); plierDoigts(X, dt); neuf = false;
      vmoins(W1, S.oeil, S.T0[4]); qrot(W1, z.Q[4], W1); vplus(W1, W1, z.T[4], 1); reperes['oeil' + F_] && reperes['oeil' + F_].set(W1[0], W1[1], W1[2]);
      vmoins(W1, S.casque, S.T0[4]); qrot(W1, z.Q[4], W1); vplus(W1, W1, z.T[4], 1); reperes['casque' + F_] && reperes['casque' + F_].set(W1[0], W1[1], W1[2]);
      corps.boundingSphere.center.set(z.T[0][0], z.T[0][1], z.T[0][2]); moi.regard.set(z.Q[4][0], z.Q[4][1], z.Q[4][2], z.Q[4][3]);
    }

    /* ================================ dessin */
    var B = M.boite, L = R.maille.lots, uM = outils.uniformes, E = outils.ensemble(), tout, yeux, fin, loin, g = 'pilote' + (outils.fantome ? ' fantome' : '');
    var u = { uqBiais: uM.uqBiais, uqOeil: { value: new THREE.Vector4(0, 0, 0, S.T0[3][1]) }, uqBoite: { value: new Float32Array([B[0][0], B[0][1], B[0][2], B[1][0] - B[0][0], B[1][1] - B[0][1], B[1][2] - B[0][2]]) }, uqOs: { value: OS }, uqCoul: R.u.coul, uqRelief: R.u.relief, uqBruit: uM.uqBruit, uqFant: uM.uqFant,
      uqTeinte: { value: teinte(THREE, (passager ? o.tenuePassager : o.tenue) || o.couleur || '#d8662c', M.gris || 0.567) }, uqLampes: uM.uqLampes, uqSale: uM.uqSale, uqEau: uM.uqEau, uqHaut: uM.uqHaut, uqTerre: uM.uqTerre, uqPoudre: uM.uqPoudre, uqVersO: uM.uqVersO, uqRentre: uM.uqRentre, uqOmbre: uM.uqOmbre, uqOmbreP: uM.uqOmbreP, uqTolere: uM.uqTolere };
    function plage(a, b, s) { return [L[a + s][0], L[b + s][0] + L[b + s][1] - L[a + s][0]]; }
    tout = baquet ? plage('gants', 'harnais', 'B') : plage('gants', 'corps', ''); yeux = plage('corps', 'mains', baquet ? 'B' : ''); fin = baquet ? plage('casque', 'mains', 'B') : plage('sac', 'mains', ''); loin = baquet ? plage('corps', 'harnais', 'L') : plage('sac', 'casque', 'L');
    var complet = !loinSeul; function pres() { return enVue ? yeux : !complet ? loin : outils.finesse() > DEUX_PAS ? fin : tout; } function auLoin() { return loin; }
    if (outils.fantome) outils.fond(E, R, u, true, auLoin);
    corps = outils.maille(E, 0, R, g, u, pres, auLoin, !outils.fantome); corps.name = passager ? 'passager' : 'pilote'; corps.boundingSphere.radius = 1.6; var matiere_ = corps.material;
    if (!outils.fantome) outils.maille(E, 1, R, g, u, pres, auLoin, false); if (!loinSeul || outils.rival) outils.maille(E, 2, R, g, u, pres, auLoin, false);
    if (outils.propre) outils.propre.mettre(R, u, true, baquet ? plage('gants', 'corps', 'B') : tout);                       /* le harnais, collé au blouson, n’y ferait que des taches */
    /* ce que l’ombre propre doit embrasser : lui aussi, tant qu’il est à moins de trois mètres et demi */
    function cadre(bas, haut) { var i, j, t = z.T[0], g; if (t[0] * t[0] + t[2] * t[2] > 12.2) return; for (i = 0; i < S.n; i++) for (j = 0, t = z.T[i], g = i === 4 ? 0.34 : 0.19; j < 3; j++) { if (t[j] - g < bas[j]) bas[j] = t[j] - g; if (t[j] + g > haut[j]) haut[j] = t[j] + g; } }
    /* avant chaque rendu, dans son œil : le plan proche de la caméra, et à quelle profondeur sont ses coudes */
    if (!passager && E.liste[1]) E.viser = function (camera) {
      var o = u.uqOeil.value, c = camera.matrixWorld.elements, w = corps.matrixWorld.elements, k, t; o.x = enVue && !(camera.fov === 90 && camera.aspect === 1) ? camera.near : 0; E.proche.z = o.x > 0 ? 0.05 : 0; if (!o.x) return;
      for (k = 0; k < 2; k++) { t = z.T[k ? 11 : 7]; t = c[8] * (c[12] - w[12] - w[0] * t[0] - w[4] * t[1] - w[8] * t[2]) + c[9] * (c[13] - w[13] - w[1] * t[0] - w[5] * t[1] - w[9] * t[2]) + c[10] * (c[14] - w[14] - w[2] * t[0] - w[6] * t[1] - w[10] * t[2]); if (k) o.z = t; else o.y = t; }
    };
    E.liste.concat([E.fant]).forEach(function (q) { if (q) q.boundingSphere = corps.boundingSphere; });
    var moi = { pose: z, voeu: e, voeuP: eP, pas: pas_, etat: st, corps: corps, points: C, cadre: cadre, entier: function (k) { complet = k; }, regard: new THREE.Quaternion(), maj: maj, tours: function () { return st[ACC]; }, vue: function (q) { enVue = !!q && !passager; if (E.liste[1]) corps.material = enVue ? E.liste[1].material : matiere_; },     /* dans son œil, une matière que le plan proche ne tranche pas */ pousser: function (q) { st[FORCE] = q > 0 ? 1 : 0; }, mode: function () { return st[MODE]; }, montrer: function (la) { outils.montrer(E, la * st[PRES]); } };
    return moi;
  }

  /* ================================================================== 10. porte d’entrée */
  function creer(id, o) {
    var a, b, avec; if (!o || !o.THREE || !o.paquets) return Promise.reject(new Error('quad-modeles : THREE et paquets sont nécessaires'));
    avec = !!(o.pilote || o.passager); a = ressource(o, o.paquets.a && !o.paquets.a(VEHICULES_ + id + '.bin') ? 'sanglier' : id, false);      /* pas encore modélisée : elle emprunte la carrosserie du Sanglier */
    b = avec ? a.then(function () { return ressource(o, 'pilote', true); }) : Promise.resolve(null);                                       /* l’un après l’autre : leurs images ouvertes ensemble, c’était le plus haut de tout le chargement */
    return Promise.all([a, b]).then(function (r) { return monter(id, o, r[0], r[1]); }, function (e) { a.then(lacher, rien); b.then(function (r) { if (r) lacher(r); }, rien); throw e; });
  }
  function rien() { /* déjà signalé */ }

  GG.sim.quadModeles = { creer: creer, interne: { detacher: detacher, preparerPieces: preparerPieces, etatPieces: etatPieces, poserPieces: poserPieces, preparerOs: preparerOs, creerPose: creerPose, creerVoeu: creerVoeu, poserPilote: poserPilote, posture: posture, ecrireOs: ecrireOs, reserves: RESERVES, guichet: guichet } };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.quadModeles;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
