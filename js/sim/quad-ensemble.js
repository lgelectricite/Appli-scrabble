/*
 * GGgames — Crampons (quads et buggys) : rouler ensemble, chacun sur son téléphone. Calcul et réseau seulement : ni écran, ni THREE. Cahier : docs/JEU-QUAD.md, § 8.3.
 * Se charge seul, avec js/online.js : le salon s’en sert avant que la 3D soit là. En 3D, il lit GG.sim.quadPhysique (les cotes des machines).
 *
 *   E = GG.sim.quadEnsemble.creer({role: 'h' | 'g', code, nom, vehicule, couleur, souvenir, de, jeton, reseau})   ouvre le salon (h), ou le rejoint (g, code)
 *       de : le prénom de l’hôte, s’il est connu   jeton : 8 à 64 lettres propres à ce téléphone (souvenir().jeton) : une page neuve y retrouve sa place
 *
 *   Lire   E.role  E.code  E.moi (identifiant : 'h' pour l’hôte, 'j1', 'j2'… ; le même après une coupure)  E.etat 'ouvre' | 'salon' | 'sortie' (ma 3D est posée) | 'fini'
 *             E.mot (la dernière phrase de 'etat' ou de 'fin')  E.panne() → '' | 'moi' | 'hote' | 'veille' | 'doute' : laquelle des connexions cloche ; quadEnsemble.mots(E.panne(), nom de l’hôte) → [en trois mots, en une phrase]
 *             E.sortie (numéro de la sortie)  E.depart (ms, heure commune) | null  E.tour {id, rang, sur, puis} | null (rang : le passage, sur : les joueurs, puis : à qui ensuite, '' si personne)
 *             E.joueurs [{id, nom, vehicule, couleur, casque 0..5, hote, moi, pret, charge 0..1, la, ou 'salon' | 'sortie', attendu, nouvelles 0..1, retard (ms), distance (m)}]
 *             E.reglages {carte, heure, meteo, jeu, parcours, depart}   E.classement [{id, nom, temps, penalites, portes, etat}]
 *   Salon   E.regler(r) (hôte)  E.presenter({nom, vehicule, couleur})  E.pret(oui, charge)  E.partir() (hôte)
 *   3D   E.terrain(S | null) : notre sol, où posent les roues des autres   E.heure()  E.revenir()   E.regarder(id | null) : celui que suit notre caméra ; il se pose sur notre sol, si loin que soit notre machine
 *             E.suivant(plusTard) : mon tour est fini ; l’hôte peut aussi passer celui d’un autre. plusTard : il n’a pas commencé, il repassera en dernier, une fois, s’il reste quelqu’un pour rouler avant lui (sinon il abandonne)
 *             E.place(portes, sortie) → vrai : ma machine est posée ; le parcours compte tant de portes ; sortie : le E.sortie du lancement (faux : l’hôte en a ouvert une autre depuis)
 *             à chaque image, dans cet ordre : w = E.lire(id, w) pour chacun des autres · E.toucher(v, mur : retenue, elle ne se laisse pas pousser) · quadPhysique.pas(v, …) · E.envoyer(v)   en pause, ou sous un fondu, sans pas(), et E.envoyer(v, true) : ma machine s’arrête chez les autres (E.lire seul : au bout de deux secondes)
 *             E.pause() : ma page se cache ; ma machine s’arrête chez les autres, tout de suite
 *             E.toucher remplace quadPhysique.toucher entre ma machine et celles des autres téléphones : jamais les deux
 *             E.dire('geste' | 'klaxon', donnees)  E.dire('porte', {portes, temps})  E.dire('arrivee', {temps, penalites})   temps en secondes ; à l’arrivée, pénalités comprises
 *             E.accrocher(v, id) → vrai : mon treuil tient la machine de id   E.decrocher(v) : celui qui tire peut lâcher, celui que l’on tire aussi
 *             w : comme v (cahier, § 5), avec present 0..1 (sous 0,5, il n’est plus solide), feux, klaxon, plante, et treuil.a : à qui tient le sien ('' : à un arbre)   à remplir dans v : feux, klaxon, plante (il ne s’en sort pas seul)
 *   Toujours  E.sur(f) → retirer   f(genre, id, donnees) : 'pret' (code) 'entre' 'sort' (nom) 'joueurs' 'reglages' 'partez' (numéro) 'feu' (heure) 'tour' ({id, rang, sur} | null) 'classement'
 *             'porte' ({portes, temps}, des autres) 'arrivee' ({temps, penalites}, la mienne aussi) 'cable' ({a: id | '' | null : lâché}) 'lache' (id s’est défait de mon câble) 'geste' 'klaxon' 'etat' (phrase) 'fin' (phrase)
 *             E.souvenir()   E.quitter()
 *
 * Idées directrices
 * L’hôte est l’arbitre, seul à tenir le registre. Il ne dit pas ce qui change : il montre l’état entier du salon, numéroté (« cliché ») ; chaque téléphone en déduit ce qui est arrivé.
 * Un message perdu, doublé ou en retard ne fait donc pas de mal : le suivant remet tout d’aplomb. De même, un invité tient sa fiche (prêt, dehors, portes, temps), numérotée elle aussi, et la
 * redonne tant que l’hôte n’a pas dit l’avoir lue. Seuls les gestes et le klaxon sont de vrais messages : perdus, tant pis.
 *
 * Chacun prolonge le mouvement des autres avec la même formule (prolonge) ; celui qui roule fait le même calcul que ceux qui le regardent, et n’écrit que quand ils se tromperaient de plus de 8 cm
 * ou 3°. L’affichage est un peu en retard sur l’heure commune, pour connaître presque toujours l’état d’après : la courbe passe par les deux, en position comme en vitesse. Si une nouvelle change
 * ce que l’on croyait, l’écart s’efface en douceur (trop loin devant, on l’attend) ; trop grand, derrière un fondu.
 *
 * On se touche et l’on se tire à l’heure commune, contre la machine de l’autre prolongée jusqu’à maintenant (present, toucher). Et pour que l’on se touche là
 * où l’on se voit, une machine qui s’approche à moins de 14 m rattrape peu à peu son retard d’affichage : à portée de choc, elle est montrée là où elle est maintenant.
 *
 * Un message va d’un invité à l’hôte, puis à l’autre : entre deux invités, une nouvelle a deux fois l’âge qu’elle a avec l’hôte (0,3 à 0,5 s en 4G). Tout est réglé pour ce cas-là.
 *
 * Rien de ce qui arrive n’est cru : chaque nombre est vérifié et borné, chaque mot aussi, à l’entrée. L’identité vient du relais, jamais du message.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var RAD = Math.PI / 180, DEG = 180 / Math.PI;
  var sin = Math.sin, cos = Math.cos, tan = Math.tan, atan = Math.atan, asin = Math.asin, atan2 = Math.atan2, sqrt = Math.sqrt, abs = Math.abs, max = Math.max, min = Math.min, floor = Math.floor, ceil = Math.ceil, round = Math.round, exp = Math.exp;

  /* ==== 1. réglages */
  var VERSION = 2;  /* 2 : machines, mares et troncs du 27 décembre. À augmenter dès que deux versions de l’appli ne se comprendraient plus, ou ne rouleraient plus sur le même terrain */
  var MAX = 6;  /* joueurs, hôte compris */
  var ECART = 0.08, DEMI = cos(1.5 * RAD);  /* on envoie quand les autres se tromperaient de 8 cm ou de 3° (cosinus du demi-angle) */
  var TENDU = 0.015;  /* … ou de 1,5 cm au bout d’un câble : il est raide, et l’erreur de l’un secoue l’autre */
  var VITE = 100, LENT = 500, BAT = 1000, SEUL = 5000; /* ms entre deux états : au plus tôt ; loin de tous ; au plus tard ; seul dehors */
  var PORTEE = 300, PRES = 14;  /* m : au-delà de l’un, « loin », deux états par seconde suffisent ; en deçà de l’autre, on se montre peu à peu là où l’on est maintenant */
  var TRANCHE = 10000, PLAFOND = 200;  /* jamais plus de tant de messages par tranche de dix secondes et par téléphone */
  var REGROUPE = 66;  /* ms : l’hôte rassemble les états, et diffuse au plus quinze fois par seconde */
  var DMIN = 100, DMAX = 1400, MARGE = 80;  /* ms : retard de l’affichage : 180 à 250 avec l’hôte, 280 à 450 entre deux invités ; la marge vaut presque un envoi : on relie deux états sûrs, on ne devine plus */
  var PROLONGE = 1.3, ARRET = 0.6, OUBLI = 8;  /* s sans nouvelle : on prolonge (la suivante était attendue au bout d’une seconde), on s’arrête, on s’efface */
  var PALE = 0.35;  /* … et entre les deux, on n’est plus que l’ombre de soi-même : moins de la moitié, donc plus solide */
  var AMORTI = 0.15;  /* s : au sol, un roulis ou un tangage ne dure pas ; mesuré sur dix parcours, c’est ce qui demande le moins de messages */
  var COMPTE = 4000, PATIENCE = 40000;  /* ms : du départ fixé au feu ; ce que le premier en place attend les autres, au plus */
  var ABSENT = { salon: 45000, sortie: 240000 }, CEDE = 20000;  /* ms : une place gardée à qui n’a plus de réseau ; à céder plus tôt si le salon est plein */
  var SILENCE = 7000, VEILLE = 12000, RAPPEL = 180000;  /* ms : sans rien entendre, on vérifie la connexion ; un invité relié mais muet dort. Un hôte muet, on l’appelle toutes les trois secondes, trois minutes durant : il envoie le code par messagerie */

  var MACHINES = { sanglier: 1, grillon: 1, sauterelle: 1, tarasque: 1 };  /* la 3D ne sait pas dessiner autre chose. Une de plus ? Ici aussi, et VERSION avec (tests/test_quad_ensemble.js le réclame) */
  var JEUX = { balade: 1, course: 1, zone: 1 }, GESTES = { geste: 1, klaxon: 1, lache: 1 }, ETATS = ['roule', 'arrive', 'abandon'];
  var RAPPORTS = ['P', 'R', 'N', 'L', 'H', 1, 2, 3, 4, 5], MODES = ['2rm', '4rm', 'bloque'];

  /* ==== 2. ce qui vient d’ailleurs, remis d’aplomb */

  function f64(n) { return new Float64Array(n); }
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nombre(x, a, b, d) { return typeof x === 'number' && x - x === 0 ? borne(x, a, b) : d; }
  function entier(x, a, b, d) { return typeof x === 'number' && x - x === 0 ? borne(floor(x), a, b) : d; }
  function objet(o) { return o && typeof o === 'object' ? o : {}; }
  /* un texte court, sans rien d’invisible ni de quoi ouvrir une balise ; l’écran passe tout de même par GG.esc */
  function texte(t, n) {
    t = typeof t === 'string' ? t.slice(0, 4 * n + 60) : '';
    t = t.replace(/[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff0-\uffff]/g, '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029<>]/g, ' ').replace(/ {2,}/g, ' ').replace(/^ +/, '').slice(0, n);
    return t.replace(/[\ud800-\udbff](?![\udc00-\udfff])/g, '').replace(/(^|[^\ud800-\udbff])[\udc00-\udfff]/g, '$1').replace(/ +$/, '');
  }
  function possede(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }
  function machine(t, d) { return possede(MACHINES, t) ? t : d; }
  function mot(t, d) { return typeof t === 'string' && /^([a-z][a-z0-9-]{0,23})?$/.test(t) ? t : d; }  /* un identifiant à nous, ou rien */
  function teinte(c, d) { return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : d; }
  function secret(t) { return typeof t === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(t) ? t : ''; }
  function numero(t) { return typeof t === 'string' && /^(h|j[1-9][0-9]{0,3})$/.test(t); }
  /* ce que l’on joint à un geste : un mot, un nombre, ou quelques-uns, à plat */
  function donneesSures(d) {
    var o = {}, k, n = 0;
    if (typeof d === 'string') return texte(d, 40);
    if (typeof d === 'boolean') return d;
    if (typeof d === 'number') return nombre(d, -1e7, 1e7, null);
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    for (k in d) {
      if (n > 7 || !possede(d, k) || !/^[a-z][a-zA-Z0-9]{0,11}$/.test(k)) continue;
      if (typeof d[k] === 'string') o[k] = texte(d[k], 40); else if (typeof d[k] === 'boolean') o[k] = d[k]; else if (typeof d[k] === 'number' && d[k] - d[k] === 0) o[k] = borne(d[k], -1e7, 1e7); else continue;
      n++;
    }
    return o;
  }

  /* ==== 3. rotations */

  /* caisse → monde, par lignes (comme quad-physique.js) */
  function matrice(x, y, z, w, r) {
    r[0] = 1 - 2 * (y * y + z * z); r[1] = 2 * (x * y - z * w); r[2] = 2 * (x * z + y * w); r[3] = 2 * (x * y + z * w); r[4] = 1 - 2 * (x * x + z * z); r[5] = 2 * (y * z - x * w);
    r[6] = 2 * (x * z - y * w); r[7] = 2 * (y * z + x * w); r[8] = 1 - 2 * (x * x + y * y);
  }
  /* o = (ax, ay, az, aw) ⊗ (bx, by, bz, bw) */
  function fois(ax, ay, az, aw, bx, by, bz, bw, o, k) {
    o[k] = aw * bx + ax * bw + ay * bz - az * by; o[k + 1] = aw * by - ax * bz + ay * bw + az * bx; o[k + 2] = aw * bz + ax * by - ay * bx + az * bw; o[k + 3] = aw * bw - ax * bx - ay * by - az * bz;
  }
  /* la rotation d’un vecteur (sens et longueur : axe et angle), et retour */
  function versQuat(x, y, z, o) { var t = sqrt(x * x + y * y + z * z), s = t > 1e-9 ? sin(t / 2) / t : 0.5; o[0] = x * s; o[1] = y * s; o[2] = z * s; o[3] = cos(t / 2); }
  function versVecteur(q, o) { var s = q[3] < 0 ? -1 : 1, n = sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]), k = s * (n > 1e-9 ? 2 * atan2(n, s * q[3]) / n : 2); o[0] = q[0] * k; o[1] = q[1] * k; o[2] = q[2] * k; }
  var QA = f64(4), QB = f64(4), RA = f64(9), RB = f64(9), RW = f64(9);

  /* ==== 4. l’état d’un véhicule : 53 octets, 63 avec le câble du treuil, en base 64 */

  /* à plat dans un tableau : instant (ms, heure commune), origine, attitude, vitesse de l’origine, rotation (caisse), puis ce qui se fond d’un état à l’autre, puis ce qui bascule */
  var T = 0, X = 1, Y = 2, Z = 3, QX = 4, QY = 5, QZ = 6, QW = 7, VX = 8, VY = 9, VZ = 10, WX = 11, WY = 12, WZ = 13, BRA = 14, COU = 15, GLI = 19, TOU = 23, GAZ = 24, AVA = 25, COT = 26, DEB = 27, APP = 28, FRE = 29, RAC = 30, ENF = 31,
    F1 = 35, F2 = 36, RAP = 37, PIED = 38, TRS = 39, TRT = 40, TRQ = 41, TRL = 42, TRF = 43, TRX = 44, TRY = 45, TRZ = 46, AX = 47, AZ = 48, CTC = 49, PLA = 50, MUR = 51, NB = 52;
  var FEUX = 1, KLAXON = 2, COUCHE = 4, MARCHE = 8, POSE = 16, TREUIL = 32, SAUT = 192;  /* F1 ; POSE : immobile ; SAUT : change quand le véhicule est reposé ailleurs */
  var EJECTE = 64, VOL = 128;  /* F2, après un bit par roue qui touche et deux pour la transmission */
  var BLOQUEE = -99;  /* glissement d’une roue qui ne tourne pas du tout */
  var COURT = 53, LONG = 63;

  /* la vitesse du moyeu de la roue i, dans le sens où elle regarde ; u : vitesse de l’origine, w : rotation, dans la caisse ; s : sa course, b : son braquage */
  function allure(K, i, s, b, ux, uz, wx, wy, wz) {
    var x = K.px[i] + K.xc, y = K.py[i] + K.yc + K.uy[i] * s, z = K.pz[i] + K.zc + K.uz[i] * s;
    return (ux + wy * z - wz * y) * sin(b) - (uz + wx * y - wy * x) * cos(b);
  }

  /*
   * Ce qui pousse la machine en dehors de tout contact : moteur, freins, pente, sol (m/s², à plat, dans le monde). La physique tient déjà ces deux comptes sur sept centièmes de
   * seconde : la vitesse prise (dvx, dvz), et la part qui vient d’un autre véhicule (dax, daz ; donner() y inscrit la nôtre).
   * À l’arrêt et sans gaz, seule la pente pousse : le reste, ce sont mes pneus qui tiennent bon contre l’autre. Le lui renvoyer, ce serait le pousser. Au pas, de même, sauf s’il me pousse au moteur (g : ses gaz). → EL
   */
  var EL = f64(2), DR;
  function elan(v, g) {
    var S = v._s, x = S ? (S.dvx - S.dax) / 0.07 : 0, z = S ? (S.dvz - S.daz) / 0.07 : 0, q = v.q, k, n;
    if (!(x - x + z - z === 0)) x = z = 0; x = borne(x, -12, 12); z = borne(z, -12, 12);
    if (S && S.o && !(S.o.gaz > 0.05) && v.v.x * v.v.x + v.v.z * v.v.z < (g > 0.05 ? 0.0025 : 0.25) && (n = x * x + z * z) > 0) {
      k = 9.81 * (1 - 2 * (q.x * q.x + q.z * q.z)); k = borne(2 * k * (x * (q.x * q.y - q.z * q.w) + z * (q.y * q.z + q.x * q.w)) / n, 0, 1); x *= k; z *= k;
    }
    EL[0] = x; EL[1] = z;
  }

  /* ce que la physique publie (v), à l’instant t */
  function verite(v, t, K, A) {
    var q = v.q, r = RA, l = 1 / sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w), a = v.w.x, b = v.w.y, c = v.w.z, i, w, u, x, y, z, ox, oy, oz, m;
    A[T] = t; A[X] = v.x; A[Y] = v.y; A[Z] = v.z; A[QX] = q.x * l; A[QY] = q.y * l; A[QZ] = q.z * l; A[QW] = q.w * l; A[WX] = a; A[WY] = b; A[WZ] = c;
    matrice(A[QX], A[QY], A[QZ], A[QW], r);
    /* la physique donne la vitesse du centre de gravité ; nous envoyons celle de l’origine : pas besoin de savoir ce que l’autre transporte */
    ox = r[0] * K.xc + r[1] * K.yc + r[2] * K.zc; oy = r[3] * K.xc + r[4] * K.yc + r[5] * K.zc; oz = r[6] * K.xc + r[7] * K.yc + r[8] * K.zc;
    x = r[0] * a + r[1] * b + r[2] * c; y = r[3] * a + r[4] * b + r[5] * c; z = r[6] * a + r[7] * b + r[8] * c;
    A[VX] = v.v.x - y * oz + z * oy; A[VY] = v.v.y - z * ox + x * oz; A[VZ] = v.v.z - x * oy + y * ox;
    ox = r[0] * A[VX] + r[3] * A[VY] + r[6] * A[VZ]; oz = r[2] * A[VX] + r[5] * A[VY] + r[8] * A[VZ];
    x = tan(v.roues[0].braquage); y = tan(v.roues[1].braquage); A[BRA] = abs(x + y) > 1e-6 ? atan(2 * x * y / (x + y)) : 0;  /* les deux roues avant ne braquent pas pareil : voici le guidon */
    m = 0;
    for (i = 0; i < 4; i++) {
      w = v.roues[i]; A[COU + i] = w.course; A[ENF + i] = w.enfonce || 0; if (w.contact) m |= 1 << i;
      u = allure(K, i, w.course, w.braquage, ox, oz, a, b, c); x = w.omega * K.R[i]; A[GLI + i] = abs(x) < 0.03 && abs(u) > 0.4 ? BLOQUEE : x - u;
    }
    w = v.moteur; A[TOU] = w.tours || 0; A[GAZ] = w.charge || 0; w = v.pilote; A[AVA] = w.avant || 0; A[COT] = w.cote || 0; A[DEB] = +w.debout || 0; A[APP] = w.appui || 0; A[PIED] = w.apied > 0.5 ? 1 : 0; A[FRE] = v._s && v._s.parc ? 1 : v.freins || 0; A[RAC] = v.racle || 0;
    A[F1] = (v.feux ? FEUX : 0) | (v.klaxon ? KLAXON : 0) | (v.retourne > 0 ? COUCHE : 0) | (v.moteur.marche ? MARCHE : 0) | (v.treuil ? TREUIL : 0);
    A[F2] = m | max(0, MODES.indexOf(v.transmission.mode)) << 4 | (w.ejecte ? EJECTE : 0) | (v.air > 0.05 ? VOL : 0); A[RAP] = max(0, RAPPORTS.indexOf(v.boite.rapport)); A[PLA] = v.plante ? 1 : 0;
    w = v.treuil; if (w) { A[TRS] = w.sens > 0 ? 1 : w.sens < 0 ? -1 : 0; A[TRT] = w.tendu ? 1 : 0; A[TRL] = w.cable || 0; A[TRF] = w.force || 0; A[TRX] = w.x - v.x; A[TRY] = w.y - v.y; A[TRZ] = w.z - v.z; }
    return A;
  }

  function mettre16(B, k, x) { x = borne(round(x), -32767, 32767) & 65535; B[k] = x & 255; B[k + 1] = x >> 8; }
  function mettre24(B, k, x) { x = borne(round(x) + 8388608, 0, 16777215); B[k] = x & 255; B[k + 1] = x >> 8 & 255; B[k + 2] = x >> 16; }
  function mettre8(B, k, x) { B[k] = borne(round(x), -127, 127) & 255; }
  function prendre16(B, k) { return (B[k] | B[k + 1] << 8) << 16 >> 16; }
  function prendre24(B, k) { return (B[k] | B[k + 1] << 8 | B[k + 2] << 16) - 8388608; }
  function prendre8(B, k) { return B[k] << 24 >> 24; }

  /* → octets ; rend leur nombre */
  function ecrire(A, B) {
    var i, j, k, m = 0, s, t = round(A[T] * 4) % 16777216;
    B[0] = A[F1]; B[1] = A[F2]; B[2] = t & 255; B[3] = t >> 8 & 255; B[4] = t >> 16;
    mettre24(B, 5, A[X] * 256); mettre24(B, 8, A[Y] * 256); mettre24(B, 11, A[Z] * 256);
    /* l’attitude : les trois plus petites composantes, sur quinze bits ; la quatrième s’en déduit */
    for (i = 1; i < 4; i++) if (abs(A[QX + i]) > abs(A[QX + m])) m = i;
    s = A[QX + m] < 0 ? -1 : 1;
    for (i = j = 0; i < 4; i++) if (i !== m) { k = borne(round(A[QX + i] * s * 23169.77), -16383, 16383) + 16384 | (j < 2 ? (m >> j & 1) << 15 : 0); B[14 + 2 * j] = k & 255; B[15 + 2 * j] = k >> 8; j++; }
    for (i = 0; i < 3; i++) { mettre16(B, 20 + 2 * i, A[VX + i] * 512); mettre16(B, 26 + 2 * i, A[WX + i] * 1024); }
    mettre8(B, 32, A[BRA] * 180);
    for (i = 0; i < 4; i++) {
      mettre8(B, 33 + i, A[COU + i] * 400);
      s = A[GLI + i]; B[37 + i] = s === BLOQUEE ? 129 : borne(round((s < 0 ? -1 : 1) * sqrt(abs(s) < 0.05 ? 0 : min(1, abs(s) / 30)) * 126), -126, 126) & 255;  /* fin près de zéro, large au-delà */
    }
    B[41] = borne(round(A[TOU] / 40), 0, 255); B[42] = A[RAP] | borne(round(A[GAZ] * 15), 0, 15) << 4;
    mettre8(B, 43, A[AVA] * 100); mettre8(B, 44, A[COT] * 100); B[45] = borne(round(A[DEB] * 255), 0, 255); mettre8(B, 46, A[APP] * 400);
    B[47] = borne(round(A[FRE] * 15), 0, 15) | borne(round(A[RAC] * 7), 0, 7) << 4 | (A[PIED] ? 128 : 0);
    for (i = 0; i < 2; i++) B[48 + i] = borne(round(A[ENF + 2 * i] * 50), 0, 15) | borne(round(A[ENF + 2 * i + 1] * 50), 0, 15) << 4;
    mettre8(B, 50, A[AX] * 10); mettre8(B, 51, A[AZ] * 10); B[52] = A[CTC] | A[PLA] << 5 | (A[MUR] ? 128 : 0);
    if (!(A[F1] & TREUIL)) return COURT;
    B[53] = A[TRS] + 1 | A[TRT] << 2 | A[TRQ] << 3; i = borne(round(A[TRL] * 1024), 0, 65535); B[54] = i & 255; B[55] = i >> 8; B[56] = borne(round(A[TRF] / 100), 0, 255);
    for (i = 0; i < 3; i++) mettre16(B, 57 + 2 * i, A[TRX + i] * 512);
    return LONG;
  }
  /* ← octets ; h : l’heure commune, à quelques minutes près. Faux : ce n’est pas un état */
  function lireOctets(B, n, h, A) {
    var i, j, k, m, s = 0, t;
    if (n !== COURT && n !== LONG || (n === LONG) !== !!(B[0] & TREUIL)) return false;
    k = floor(h * 4); t = (B[2] | B[3] << 8 | B[4] << 16) - k % 16777216; if (t > 8388608) t -= 16777216; else if (t < -8388608) t += 16777216;
    A[T] = (k + t) / 4; A[F1] = B[0]; A[F2] = B[1];
    A[X] = prendre24(B, 5) / 256; A[Y] = prendre24(B, 8) / 256; A[Z] = prendre24(B, 11) / 256;
    m = B[15] >> 7 | B[17] >> 7 << 1;
    for (i = j = 0; i < 4; i++) if (i !== m) { k = ((B[14 + 2 * j] | (B[15 + 2 * j] & 127) << 8) - 16384) / 23169.77; A[QX + i] = k; s += k * k; j++; }
    if (s > 1.01) return false;
    A[QX + m] = sqrt(max(0, 1 - s)); if (s > 1) for (i = 0; i < 4; i++) A[QX + i] /= sqrt(s);
    for (i = 0; i < 3; i++) { A[VX + i] = prendre16(B, 20 + 2 * i) / 512; A[WX + i] = prendre16(B, 26 + 2 * i) / 1024; }
    A[BRA] = prendre8(B, 32) / 180;
    for (i = 0; i < 4; i++) { A[COU + i] = prendre8(B, 33 + i) / 400; k = prendre8(B, 37 + i); A[GLI + i] = k === -127 ? BLOQUEE : (k < 0 ? -1 : 1) * k * k / 529.2; A[ENF + i] = (B[48 + (i >> 1)] >> 4 * (i & 1) & 15) / 50; }
    A[TOU] = B[41] * 40; A[RAP] = min(9, B[42] & 15); A[GAZ] = (B[42] >> 4) / 15; A[AVA] = prendre8(B, 43) / 100; A[COT] = prendre8(B, 44) / 100; A[DEB] = B[45] / 255; A[APP] = prendre8(B, 46) / 400;
    A[FRE] = (B[47] & 15) / 15; A[RAC] = (B[47] >> 4 & 7) / 7; A[PIED] = B[47] >> 7;
    A[AX] = prendre8(B, 50) / 10; A[AZ] = prendre8(B, 51) / 10; A[CTC] = B[52] & 31; A[PLA] = B[52] >> 5 & 3; A[MUR] = B[52] >> 7;
    if (n === LONG) { A[TRS] = borne((B[53] & 3) - 1, -1, 1); A[TRT] = B[53] >> 2 & 1; A[TRQ] = B[53] >> 3 & 7; A[TRL] = (B[54] | B[55] << 8) / 1024; A[TRF] = B[56] * 100; for (i = 0; i < 3; i++) A[TRX + i] = prendre16(B, 57 + 2 * i) / 512; }
    else for (i = TRS; i <= TRZ; i++) A[i] = 0;
    return true;
  }

  var ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', CODES = new Uint8Array(64), VALEURS = new Uint8Array(128), LETTRES = {};
  (function () { var i; for (i = 0; i < 128; i++) VALEURS[i] = 255; for (i = 0; i < 64; i++) { CODES[i] = ALPHABET.charCodeAt(i); VALEURS[CODES[i]] = i; } LETTRES[COURT] = new Uint8Array(71); LETTRES[LONG] = new Uint8Array(84); })();
  function versTexte(B, n) {
    var L = LETTRES[n], i = 0, k = 0;
    for (; i + 2 < n; i += 3) { L[k++] = CODES[B[i] >> 2]; L[k++] = CODES[(B[i] & 3) << 4 | B[i + 1] >> 4]; L[k++] = CODES[(B[i + 1] & 15) << 2 | B[i + 2] >> 6]; L[k++] = CODES[B[i + 2] & 63]; }
    if (n - i === 2) { L[k++] = CODES[B[i] >> 2]; L[k++] = CODES[(B[i] & 3) << 4 | B[i + 1] >> 4]; L[k++] = CODES[(B[i + 1] & 15) << 2]; }
    return String.fromCharCode.apply(null, L);
  }
  function versOctets(t, B) {
    var l = typeof t === 'string' ? t.length : 0, n = l === 71 ? COURT : l === 84 ? LONG : 0, i, k = 0, a, c;
    for (i = 0, a = 0; i < l && n; i++) { c = t.charCodeAt(i); c = c < 128 ? VALEURS[c] : 255; if (c > 63) return 0; a = (a << 6 | c) & 0xffffff; if (i & 3 && k < n) B[k++] = a >> 6 - 2 * (i & 3) & 255; }
    return n;
  }

  /* ==== 5. prolonger : la même formule chez celui qui roule et chez ceux qui le regardent */

  /*
   * L’état A, s secondes plus tard (s < 0 : plus tôt, sans rien deviner de son roulis ni de son tangage). O : origine (0..2), sa vitesse (3..5), attitude (6..9), rotation dans le monde (10..12).
   * La caisse vire au même lacet et sa vitesse tourne avec elle (en toupie, à plus de 3 rad/s et de 5 m/s, elle glisse tout droit : DR) ; roulis et tangage s’amortissent ; en l’air, elle tombe en gardant sa rotation.
   */
  function prolonge(A, s, O) {
    var r = RB, vol = A[F2] & VOL, vx = A[VX], vy = A[VY], vz = A[VZ], l, a, S, C, k, d, x, y, z;
    matrice(A[QX], A[QY], A[QZ], A[QW], r);
    l = r[3] * A[WX] + r[4] * A[WY] + r[5] * A[WZ]; x = A[WX] - r[3] * l; y = A[WY] - r[4] * l; z = A[WZ] - r[5] * l;  /* le lacet, autour de la verticale ; le reste, dans la caisse */
    a = l * s; S = sin(a); C = cos(a);
    if (DR = vol || abs(a) < 1e-4 || abs(l) > 3 && vx * vx + vz * vz > 25) { O[0] = A[X] + vx * s; O[2] = A[Z] + vz * s; O[3] = vx; O[5] = vz; }
    else { O[0] = A[X] + (vx * S + vz * (1 - C)) / l; O[2] = A[Z] + (vz * S - vx * (1 - C)) / l; O[3] = vx * C + vz * S; O[5] = vz * C - vx * S; }
    if (vol) { O[1] = A[Y] + (vy - 4.905 * s) * s; O[4] = vy - 9.81 * s; k = s; d = 1; } else { O[1] = A[Y] + vy * s; O[4] = vy; d = s > 0 ? exp(-s / AMORTI) : 1; k = AMORTI * (1 - d); }
    versQuat(x * k, y * k, z * k, QA); fois(A[QX], A[QY], A[QZ], A[QW], QA[0], QA[1], QA[2], QA[3], QB, 0); fois(0, sin(a / 2), 0, cos(a / 2), QB[0], QB[1], QB[2], QB[3], O, 6);
    k = (r[0] * x + r[1] * y + r[2] * z) * d; d *= r[6] * x + r[7] * y + r[8] * z; O[10] = k * C + d * S; O[11] = l; O[12] = d * C - k * S;
  }

  /* à quelle vitesse le câble du treuil s’allonge (m/s), d’un état au suivant */
  function pente(A, B) { var d = (B[T] - A[T]) / 1000; return d > 0.05 && d < 1.5 ? borne((B[TRL] - A[TRL]) / d, -0.15, 0.25) : 0; }

  /* ==== 6. un autre joueur : ce que l’on sait de lui, et ce que l’on en montre */

  var PLACES = 16;
  function Flux() {
    var i;
    this.l = []; for (i = 0; i < PLACES; i++) this.l.push(f64(NB));  /* ses derniers états, du plus ancien au plus récent */
    this.n = this.recu = 0; this.neuf = false;  /* combien il y en a ; combien sont arrivés en tout */
    this.r = f64(32); this.nr = this.lents = 0; this.but = 160; this.D = 160; this.tard = 0;  /* délais d’arrivée (ms) ; retard voulu, retard du moment ; ce que met presque toujours une nouvelle (s) */
    this.sa = this.sb = null; this.ta = this.tb = 0; this.d = this.tp = this.tr = 0; this.dp = f64(3); this.dv = f64(3); this.dr = f64(3); this.dw = f64(3);  /* le raccord entre deux états */
    this.t = this.h = 0; this.vu = false; this.part = false; this.fond = 0; this.ch = 0;  /* instant montré ; déjà vu ; il s’efface pour reparaître ailleurs ; présence 0..1 ; où l’on en est de ses sauts */
    this.P = f64(13); this.C = f64(13); this.G = f64(NB); this.A = null;  /* ce qui est montré ; ce que dit la courbe ; le reste de l’état ; l’état d’avant */
    this.e = f64(6); this.f = f64(6); this.Te = 0;  /* ce qui reste à rattraper : écart (place, puis attitude) et sa vitesse ; en combien de temps l’image change d’allure (s), 0 : rien */
    this.gel = this.calme = 0; this.net = false;  /* l’heure de sa première nouvelle après un gel (gele) ; arrêté net, une ombre (lire) */
    this.V = this.P; this.W = f64(13); this.o = f64(10); this.pr = 0; this.at = f64(3); this.av = f64(3);  /* ce qui se dessine : P, ou, tout près de nous, P avancé jusqu’à maintenant (W) ; de combien, et à quelle vitesse ; tout près : 0..1 */
    this.c = f64(7); this.k = f64(4); this.a = f64(4); this.m = f64(4); this.air = this.couche = 0; this.chute = 0; this.cable = -1;  /* la caisse recalée sur notre sol ; roues : appui, angle, chemin depuis le dernier coup de pelle */
  }
  function oublier(F) { F.n = F.nr = F.lents = 0; F.vu = F.part = F.neuf = F.net = false; F.fond = 0; F.D = F.but = 160; F.cable = -1; eloigner(F); }
  function eloigner(F) { for (var i = 0; i < 10; i++) F.o[i] = 0; for (i = 0; i < 3; i++) F.at[i] = F.av[i] = 0; F.pr = 0; F.V = F.P; }

  var TRI = f64(32);
  /* un état arrive, à l’heure h. Faux : déjà connu, ou trop vieux pour servir */
  function ranger(F, A, h) {
    var l = F.l, t = A[T], i = F.n, j, s, d;
    if (i && t - l[i - 1][T] > 1000 * OUBLI) { i = F.n = 0; F.sa = null; F.part = F.fond > 0; if (!F.part) F.vu = false; }  /* il revient de loin : rien ne relie ce qu’il était à ce qu’il est */
    while (i > 0 && l[i - 1][T] > t) i--;
    if (i > 0 && t - l[i - 1][T] < 0.2 || i < F.n && l[i][T] - t < 0.2) return false;
    if (F.n < PLACES) { s = l[F.n]; for (j = F.n; j > i; j--) l[j] = l[j - 1]; F.n++; } else { if (!i) return false; s = l[0]; i--; for (j = 0; j < i; j++) l[j] = l[j + 1]; }
    l[i] = s; s.set(A); F.neuf = true; F.recu++;
    for (j = max(i, 1); j < F.n && j < i + 2; j++) if (gele(l[j - 1], l[j])) F.gel = l[j][T]; else if (F.gel === l[j][T]) F.gel = 0;
    /* le retard suit la régularité du réseau : neuf arrivées sur dix, et une petite marge. Un paquet de vieilles nouvelles, après une coupure, ne compte pas ; douze de suite, si : c’est le réseau */
    d = h - t; F.lents = d < 1200 ? 0 : F.lents + 1;
    if (d < 1200 || F.lents > 12) {
      F.r[F.nr++ % 32] = d; j = min(F.nr, 32);
      for (i = 0; i < j; i++) { d = F.r[i]; for (s = i; s > 0 && TRI[s - 1] > d; s--) TRI[s] = TRI[s - 1]; TRI[s] = d; }
      F.tard = max(0, TRI[min(j - 1, floor(0.9 * j))]) / 1000; F.but = borne(1000 * F.tard + MARGE, DMIN, DMAX);
    }
    return true;
  }

  /*
   * D’un état connu au suivant : la prolongation du premier, plus un raccord qui amène l’écart, en position et en vitesse, juste sur le second. Il commence le plus tard possible :
   * un véhicule qui bute contre un tronc roule jusqu’au tronc, puis s’arrête ; il ne ralentit pas d’avance, et ne dépasse pas pour revenir.
   */
  var SP = f64(13);
  function duree(p, v, d) {
    var q = p[0] * v[0] + p[1] * v[1] + p[2] * v[2], m = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
    return min(d, m > 1e-6 ? borne(q > 0 ? 2 * q / m : 3 * sqrt((p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) / m), 0.08, q > 0 ? 0.5 : 0.4) : 0.4);
  }
  function segment(F, A, B) {
    var i, r = RB;
    if (F.sa === A && F.sb === B && F.ta === A[T] && F.tb === B[T]) return;
    F.sa = A; F.sb = B; F.ta = A[T]; F.tb = B[T]; F.d = (B[T] - A[T]) / 1000;
    prolonge(A, F.d, SP);
    for (i = 0; i < 3; i++) { F.dp[i] = B[X + i] - SP[i]; F.dv[i] = B[VX + i] - SP[3 + i]; }
    fois(B[QX], B[QY], B[QZ], B[QW], -SP[6], -SP[7], -SP[8], SP[9], QA, 0); versVecteur(QA, F.dr);
    matrice(B[QX], B[QY], B[QZ], B[QW], r); for (i = 0; i < 3; i++) F.dw[i] = r[3 * i] * B[WX] + r[3 * i + 1] * B[WY] + r[3 * i + 2] * B[WZ] - SP[10 + i];
    F.tp = duree(F.dp, F.dv, F.d); F.tr = duree(F.dr, F.dw, F.d);
  }
  /*
   * PLA : 1, planté ; 2, arrêtée net, en roulant (page cachée, fondu du jeu) ; 3, « je sors d’un gel » : son téléphone s’est figé, sa machine n’a pas avancé. 2 et 3 : cette nouvelle (B) la place des mètres
   * derrière l’endroit où la précédente (A) la menait ; les relier la ferait reculer. On ne croit donc plus que B, remontée jusqu’à l’instant montré (courbe) ; et l’image attend la machine (rattraper).
   */
  function gele(A, B) { return B[PLA] === 2 || B[PLA] === 3 && !(A[F1] & POSE); }
  /* ce que l’on sait de l’instant t : O, comme prolonge ; G, facultatif : le reste de l’état. Rend l’état d’avant */
  function courbe(F, t, O, G) {
    var l = F.l, i = F.n - 1, A, B, s, u, k = 1, j, d;
    while (i > 0 && l[i][T] > t) i--;
    A = l[i]; B = i + 1 < F.n && !((A[F1] ^ l[i + 1][F1]) & SAUT) ? l[i + 1] : null; s = max(0, (t - A[T]) / 1000);
    if (F.gel > t) { for (j = i + 1; j < F.n && l[j][T] !== F.gel; ) j++; if (j < F.n && !((A[F1] ^ l[j][F1]) & SAUT)) { A = l[j]; B = null; s = (t - F.gel) / 1000; } }
    if (!B && s > PROLONGE) { u = min(1, (s - PROLONGE) / ARRET); s = PROLONGE + ARRET * (u - u * u / 2); k = 1 - u; }
    prolonge(A, s, O);
    if (k < 1) for (j = 3; j < 6; j++) { O[j] *= k; O[j + 7] *= k; }
    d = 0;
    if (B) {
      segment(F, A, B); d = F.d - s;
      u = 1 - d / F.tp; if (u > 0) for (j = 0; j < 3; j++) { O[j] += (F.dp[j] * (3 - 2 * u) + F.dv[j] * F.tp * (u - 1)) * u * u; O[3 + j] += F.dp[j] * 6 * u * (1 - u) / F.tp + F.dv[j] * u * (3 * u - 2); }
      u = 1 - d / F.tr;
      if (u > 0) {
        for (j = 0; j < 3; j++) { SP[j] = (F.dr[j] * (3 - 2 * u) + F.dw[j] * F.tr * (u - 1)) * u * u; O[10 + j] += F.dr[j] * 6 * u * (1 - u) / F.tr + F.dw[j] * u * (3 * u - 2); }
        versQuat(SP[0], SP[1], SP[2], QA); fois(QA[0], QA[1], QA[2], QA[3], O[6], O[7], O[8], O[9], O, 6);
      }
    }
    if (G) {
      G.set(A);
      if (B) {
        u = borne(1 - d / min(F.d, 0.4), 0, 1);
        for (j = BRA; j < F1; j++) G[j] = j >= GLI && j < TOU && (A[j] === BLOQUEE || B[j] === BLOQUEE) ? (u < 0.5 ? A[j] : B[j]) : A[j] + (B[j] - A[j]) * u;
        if (A[F1] & B[F1] & TREUIL) for (j = TRL; j <= TRZ; j++) G[j] = A[j] + (B[j] - A[j]) * u;
      }
    }
    return A;
  }

  /*
   * F.P = F.C, plus l’écart qui reste (F.e). L’image le comble comme le ferait une machine, avec son propre élan (F.f, DV) : trop loin devant, elle l’attend, à un dixième de son allure, et repart
   * assez tôt pour ne pas le dépasser ; s’il est arrêté, elle revient au pas ; derrière, elle presse un peu. Le cap, de même : elle ne tourne pas à l’envers. DU : vers où il va, à l’allure V (v : le pas) ;
   * en virage, elle l’attend sur son arc : c’est la corde. k : l’élan du retour (1/s) ; m : de combien elle presse, ou se range de côté.
   */
  var DU = f64(3), DV = f64(3);
  function ramener(F, i, V, v, k, m, dt) {
    var e = F.e, f = F.f, U = DU, j, a = 0, b = 0, c, n, g = 0;
    for (j = 0; j < 3; j++) { a += e[i + j] * U[j]; b += e[i + j] * e[i + j]; g += f[i + j] * U[j]; }
    n = min(1, b); k = F.Te < 0.05 ? 8 : min(k, 0.35 / F.Te); b = sqrt(max(0, b - a * a)); c = b > 0 ? min(k, m / b) : 0; V = borne(-k * a / max(1, k * sqrt(abs(a) / (30 + 90 * F.pr))), -0.9 * max(V, v), m); b = 1 - exp(-dt / (F.Te !== 0.1 ? F.Te : i ? 0.25 - 0.15 * F.pr : max(0.1, abs(V - g) / (20 + 60 * F.pr))));
    for (j = 0; j < 3; j++) { f[i + j] -= n * DV[j]; g = (V * U[j] - c * (e[i + j] - a * U[j]) - f[i + j]) * b; f[i + j] += g; e[i + j] += (f[i + j] - g / 2) * dt; }
  }
  function rattraper(F, dt) {
    var P = F.P, C = F.C, e = F.e, f = F.f, U = DU, j, a, V;
    for (j = 0; j < 3; j++) DV[j] = C[3 + j] - P[3 + j] + f[j];
    P.set(C); if (!F.Te) return;
    V = sqrt(C[3] * C[3] + C[4] * C[4] + C[5] * C[5]); a = sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]) || 1;
    if (V > 0.05) { a = sin(e[4] / 2) / V; j = cos(e[4] / 2) / V; U[0] = C[3] * j + C[5] * a; U[1] = C[4] / V; U[2] = C[5] * j - C[3] * a; } else for (j = 0; j < 3; j++) U[j] = e[j] / a;
    ramener(F, 0, V, 1, 3, 0.6 + 0.35 * V, dt);
    U[0] = U[2] = DV[0] = DV[1] = DV[2] = 0; U[1] = C[11] < 0 ? -1 : 1; ramener(F, 3, abs(C[11]), 0.6, 4, 1.6, dt);
    for (a = j = 0; j < 6; j++) a += abs(e[j]) + 0.1 * abs(f[j]); if (a < 0.003) { F.Te = 0; return; }
    for (j = 0; j < 3; j++) { P[j] += e[j]; P[3 + j] += f[j]; P[10 + j] += f[3 + j]; }
    versQuat(e[3], e[4], e[5], QA); fois(QA[0], QA[1], QA[2], QA[3], C[6], C[7], C[8], C[9], P, 6);
    if (V < 1 && e[0] * e[0] + e[2] * e[2] > 7) F.part = true;  /* le voilà arrêté, trop loin derrière elle */
  }
  /* une nouvelle change ce que l’on croyait de l’instant déjà montré : l’écart s’efface en douceur. Faux : il est trop grand, il faut se cacher */
  var NC = f64(13);
  function absorber(F) {
    var A = F.l[F.n - 1], P = F.P, C = F.C, N = NC, e = F.e, f = F.f, j, a = 0, h = 0, l = 0, m = 0, q = 0, V, w, x, z;
    courbe(F, F.t, N, null);
    for (j = 0; j < 13; j++) a = max(a, abs(N[j] - C[j])); if (a < 1e-6) return true;  /* rien n’a changé ici */
    a = 0;
    for (j = 0; j < 3; j++) { e[j] = P[j] - N[j]; f[j] = P[3 + j] - N[3 + j]; a += e[j] * N[3 + j]; q -= e[j] * f[j]; l += f[j] * f[j]; f[3 + j] = P[10 + j] - N[10 + j]; }
    fois(P[6], P[7], P[8], P[9], -N[6], -N[7], -N[8], N[9], QA, 0); versVecteur(QA, QB); for (j = 0; j < 3; j++) { e[3 + j] = QB[j]; m += QB[j] * QB[j]; h += e[j] * e[j]; }
    V = sqrt(N[3] * N[3] + N[4] * N[4] + N[5] * N[5]); w = max(2.5, 0.35 * V); a = V > 1 ? a / V : 0;
    F.Te = h + m < 0.1 ? 0.04 : q > 0 && l > 1 && !(a > 0.3) ? borne(q / l, 0.04, 0.3) : V < 1 ? 0.06 : A[AX] * N[3] + A[AZ] * N[5] < -2.5 * V ? 0.08 : 0.1;  /* peu de chose : vite ; elle allait vers sa place : elle s’y pose ; sinon, elle freine ; lui aussi ? plus sec */
    x = e[0] + (V > 1 ? 0 : f[0] * F.Te); z = e[2] + (V > 1 ? 0 : f[2] * F.Te); h = x * x + z * z;
    return m - e[4] * e[4] * (e[4] * N[11] > 0 ? 0.7 : 0) < 1.44 && (h < w * w || a > 0 && a < PROLONGE * V && h - a * a < w * w);  /* s’il roule, on l’attend d’aussi loin qu’on l’a prolongé */
  }
  /* il sort d’un gel, et son image, de loin, l’attend encore. Sans gel, elle n’a que son retard : il reste solide */
  function ecartee(F, w) { var x = F.V[0] - w.x, z = F.V[2] - w.z; return x * x + z * z; }
  function attendu(F, w) { return F.Te > 0 && F.h < F.gel + 3000 && F.e[0] * F.e[0] + F.e[2] * F.e[2] > 2 && ecartee(F, w) > 2; }
  function poser(F, t) { eloigner(F); F.pr = -1; F.A = courbe(F, t, F.C, F.G); F.P.set(F.C); F.Te = 0; F.t = t; return 0; }

  /* l’heure commune h : fait avancer l’instant montré, et ce que l’on y montre. Rend les secondes passées pour lui (0 : il vient d’être posé là) ; −1 : rien à montrer */
  function avancer(F, h) {
    var dt = h - F.h, t, l = F.l, i, m;
    F.h = h;
    if (!F.n) return -1;
    if (!F.vu || !(dt >= 0 && dt < 400)) {  /* premier regard, ou retour de pause : rien n’était sous nos yeux */
      F.D = F.but; t = h - F.D; if (t < l[0][T]) return -1;
      for (i = F.n - 1; i > 0 && l[i][T] > t; ) i--;
      F.ch = l[i][F1] & SAUT; F.vu = true; F.part = F.neuf = false; return poser(F, t);
    }
    m = dt * (F.but > F.D ? 0.08 : 0.04); F.D += borne(F.but - F.D, -m, m); t = max(F.t, h - F.D); dt = (t - F.t) / 1000;
    for (i = F.n - 1; i > 0 && l[i][T] > t; ) i--;
    if (!F.part && ((l[i][F1] & SAUT) !== F.ch || F.neuf && !absorber(F))) F.part = true;
    F.neuf = false;
    if (F.part) {  /* il s’efface sur sa lancée ; invisible, il change de place */
      if (F.fond > 0) { m = exp(-dt / 0.12); for (i = 0; i < 3; i++) { F.P[i] += F.P[3 + i] * dt; F.P[3 + i] *= m; F.P[10 + i] *= m; } F.t = t; return dt; }
      F.part = false; F.ch = l[i][F1] & SAUT; return poser(F, t);
    }
    F.A = courbe(F, t, F.C, F.G); rattraper(F, dt); F.t = t;
    return dt;
  }

  /*
   * Tout près de nous, montrer l’autre un peu en retard ne va plus : à 30 km/h, nous serions dans sa machine un bon mètre avant de la toucher. On garde son mouvement, lisse et juste, et on l’avance
   * tout entier jusqu’à maintenant : là où les contacts le placent (C, son double), à la hauteur que dit la pente, le nez tourné d’autant, avec le roulis et le tangage de maintenant. k : 0, loin ; 1, à portée de choc.
   */
  var VA = f64(4), NV = { x: 0, y: 1, z: 0 }, VB = f64(3);
  function rapprocher(F, C, k, sol, dt) {
    var P = F.P, W = F.W, o = F.o, s = (F.h - F.t) / 1000, i, e, v, m, x, z, pose = F.pr < 0;  /* posé à l’instant, encore invisible : d’emblée à sa place, sans la rejoindre peu à peu */
    F.pr = pose ? k : F.pr + (k - F.pr) * min(1, dt / 0.15);
    if (!k && F.pr < 0.01 && abs(o[0]) + abs(o[1]) + abs(o[2]) + abs(o[8]) + abs(o[9]) < 0.002) { if (F.pr) eloigner(F); return; }
    k = C ? F.pr : 0; dt = min(dt, 0.05);
    e = F.e; v = F.Te ? e[0] * e[0] + e[2] * e[2] : 0; v /= 8 + v; VA[0] = C ? k * (C.x + C.ox + v * e[0] - P[0]) : 0; VA[2] = C ? k * (C.z + C.oz + v * e[2] - P[2]) : 0; VA[3] = k * P[11] * s;
    if (F.G[F2] & VOL) VA[1] = k * (P[4] - 4.905 * s) * s;
    else if (sol && sol.normale) { sol.normale(P[0] + o[0] / 2, P[2] + o[2] / 2, 1, NV, P[1]); VA[1] = NV.y > 0.3 ? -(NV.x * o[0] + NV.z * o[2]) / NV.y : 0; }
    else VA[1] = k * P[4] * s;
    if (C) { o[0] += k * C.sx + C.vide * o[8]; o[2] += k * C.sz + C.vide * o[9]; o[4] += k * C.su; o[6] += k * C.sv; C.vide = C.sx = C.sz = C.su = C.sv = 0; }  /* le recul que l’on devinait (o[8], o[9]) est maintenant dans sa nouvelle, ou oublié (ecarter) : il change de compte, l’image ne bouge pas */
    for (i = 0; i < 4; i++) if (pose) { o[i] = VA[i]; o[4 + i] = 0; } else o[4 + i] += (225 * (VA[i] - o[i]) - 30 * o[4 + i]) * dt / (1 + 30 * dt + 225 * dt * dt);
    /* rendu à son retard, il ralentit ; il ne recule pas, si ce n’est tout contre nous, et doucement */
    i = F.C; v = sqrt(i[3] * i[3] + i[5] * i[5]); x = P[3] + o[4]; z = P[5] + o[6];
    if (v > 0.2) { m = (x * i[3] + z * i[5]) / v; if (m < 0.2 * v - 0.6 * k) { e = (0.2 * v - 0.6 * k - m) / v; o[4] += e * i[3]; o[6] += e * i[5]; } }
    else if ((m = sqrt(x * x + z * z)) > 1.2) { o[4] = 1.2 * x / m - P[3]; o[6] = 1.2 * z / m - P[5]; }
    for (i = 0; i < 4; i++) o[i] += o[4 + i] * dt;
    e = exp(-dt / 0.3); o[8] = C ? k * C.rx : o[8] * e; o[9] = C ? k * C.rz : o[9] * e;  /* son recul, tel que nous le devinons (reculer) */
    e = o[3]; v = sin(e); m = cos(e);
    W[0] = P[0] + o[0] + o[8]; W[1] = P[1] + o[1]; W[2] = P[2] + o[2] + o[9]; W[3] = P[3] * m + P[5] * v; W[4] = P[4]; W[5] = P[5] * m - P[3] * v;
    fois(0, sin(e / 2), 0, cos(e / 2), P[6], P[7], P[8], P[9], W, 6);
    VB[0] = VB[1] = VB[2] = 0; if (C) { e = C.F.P; fois(e[6], e[7], e[8], e[9], -W[6], -W[7], -W[8], W[9], QA, 0); versVecteur(QA, VB); e = F.Te ? F.e[4] : 0; VB[1] += e * e * e / (0.02 + e * e); }
    for (i = 0; i < 3; i++) if (pose) F.at[i] = k * VB[i]; else { F.av[i] += (225 * (k * VB[i] - F.at[i]) - 30 * F.av[i]) * dt / (1 + 30 * dt + 225 * dt * dt); F.at[i] += F.av[i] * dt; }
    versQuat(F.at[0], F.at[1], F.at[2], QA); fois(QA[0], QA[1], QA[2], QA[3], W[6], W[7], W[8], W[9], W, 6);
    W[10] = P[10] * m + P[12] * v; W[11] = P[11]; W[12] = P[12] * m - P[10] * v;
    F.V = W;
  }

  /* ==== 7. … rendu comme un véhicule d’ici */

  /* sans la physique (le salon seul), des cotes moyennes : rien n’est dessiné, mais rien ne casse */
  var MOYEN = { xc: 0, yc: 0.5, zc: 0, L: 1.3, px: [-0.47, 0.47, -0.47, 0.47], py: [-0.18, -0.18, -0.18, -0.18], pz: [-0.65, -0.65, 0.65, 0.65], uy: [1, 1, 1, 1], uz: [0, 0, 0, 0], R: [0.33, 0.33, 0.33, 0.33], W: [0.2, 0.2, 0.25, 0.25], bas: [-0.1, -0.1, -0.1, -0.1],
    haut: [0.14, 0.14, 0.15, 0.15], N0: [1000, 1000, 1000, 1000], F: { moteur: { maxi: 7000 }, pontAr: 'rigide' } };
  function cotes(id) { var P = GG.sim.quadPhysique; return P && P.VEHICULES && possede(P.VEHICULES, id) ? P.preparer(id, {}) : MOYEN; }

  /* un objet vide devient un véhicule entier, avec tout ce que lisent les modèles, les effets, les sons et les contacts */
  function forme(w) {
    var i;
    w.x = w.y = w.z = w.cap = w.tangage = w.roulis = w.vitesse = w.auSol = w.air = w.retourne = w.allure = w.freins = w.effort = w.racle = w.present = 0;
    w.q = w.q || {}; w.q.x = w.q.y = w.q.z = 0; w.q.w = 1; w.v = w.v || {}; w.v.x = w.v.y = w.v.z = 0; w.w = w.w || {}; w.w.x = w.w.y = w.w.z = 0;
    w.roues = []; for (i = 0; i < 4; i++) w.roues.push({ x: 0, y: 0, z: 0, course: 0, braquage: 0, angle: 0, omega: 0, charge: 0, glisse: 0, derive: 0, enfonce: 0, contact: false, nature: 0, moteur: 0, patine: 0, nx: 0, ny: 1, nz: 0, px: 0, py: 0, pz: 0, eau: 0 });
    w.moteur = { tours: 0, regime: 0, charge: 0, marche: true, noye: 0 }; w.boite = { rapport: 'P', gamme: 'H', ratio: 0 }; w.transmission = { mode: '2rm', avant: false, arriere: true, engage: 0 };
    w.pilote = { avant: 0, cote: 0, debout: 0, appui: 0, ejecte: false, apied: 0 }; w.eau = { profondeur: 0, flotte: 0 }; w.treuil = null; w.conseil = null; w.bute = ''; w.evenements = []; w.feux = w.klaxon = w.plante = false;
    w._treuil = { x: 0, y: 0, z: 0, longueur: 0, force: 0, sens: 0, tendu: false, cable: 0, a: '' }; w._pose = { t: 'reception', force: 0, x: 0, y: 0, z: 0, roue: -1, duree: 0 };
    return w;
  }

  var SO = { h: 0, t: 0, m: 0, tasse: 0, objet: 0 }, NO = { x: 0, y: 1, z: 0 };
  var SB = f64(4), SA = f64(4), SH = f64(4), SD = f64(4);  /* par roue : la hauteur du moyeu quand elle pose sur notre sol ; où elle le touche, en avant de son moyeu ; à quelle hauteur ; ce qui lui manque */
  /*
   * Elle a roulé sur le même terrain que nous : une roue qui porte doit donc toucher notre sol, avec la course qu’elle annonce. Ce qui manque ou dépasse aux quatre roues dit de combien la caisse est
   * trop haute ou trop basse, trop cabrée ou trop penchée : on la recale, en douceur. C : hauteur, tangage, roulis, puis leurs vitesses. m : les roues qui portent ; d : ce qui leur manque.
   */
  function recaler(C, K, m, d, dt, p) {
    var i, n = 0, a = 0, h = 0, t = 0, l = 0, z = K.pz[2] - K.pz[0], x = K.px[1] - K.px[0], k, e;
    for (i = 0; i < 4; i++) if (m >> i & 1) { a += d[i]; n++; }
    if (n > 1) {
      a /= n; for (i = 0; i < 4; i++) { e = borne((m >> i & 1 || d[i] > a ? d[i] : a), -0.2, 0.2); h += e / 4; t += i < 2 ? e : -e; l += i & 1 ? e : -e; }
      h = borne(h, -0.15, 0.15); k = 0.05 + 0.2 * p; t = borne(t / ((4 - 2 * p) * z), -k, k); l = borne(l / ((4 - 2 * p) * x), -k, k);  /* l’attitude reçue est déjà bonne : la moitié suffit ; mais tout près (p), elle est devinée, et c’est notre sol qui sait */
    }
    for (i = 0; i < 3; i++) { k = min(dt, 0.05); e = i ? i > 1 ? l : t : h; C[3 + i] += (225 * (e - C[i]) - 30 * C[3 + i]) * k / (1 + 30 * k + 225 * k * k); C[i] += C[3 + i] * k; }
  }
  /*
   * F.V et F.G → w. sol : notre terrain ; pres : à moins de cent mètres, ses quatre roues suivent notre sol caillou par caillou ; creuse : à moins de trente, elles y laissent leurs ornières.
   * Tout près, sa caisse est d’abord recalée sur notre sol ; la course des roues prend le reste, quelques millimètres.
   */
  function remplir(F, K, w, dt, sol, pres, creuse) {
    var P = F.V, G = F.G, r = RW, m1 = G[F1], m2 = G[F2], xc = K.xc, yc = K.yc, zc = K.zc, i, j, n, c, s, b, x, y, z, l, d, e, a, g, R, wx, wy, wz, ux, uy, uz, hx, hy, hz, fx, fz, ay, best, ok, hk, tk, W, sb, cb, vu = 0, eau, prof = 0, C = F.c;
    matrice(P[6], P[7], P[8], P[9], r);
    w.x = P[0]; w.y = P[1]; w.z = P[2]; w.q.x = P[6]; w.q.y = P[7]; w.q.z = P[8]; w.q.w = P[9];
    wx = r[0] * P[10] + r[3] * P[11] + r[6] * P[12]; wy = r[1] * P[10] + r[4] * P[11] + r[7] * P[12]; wz = r[2] * P[10] + r[5] * P[11] + r[8] * P[12]; w.w.x = wx; w.w.y = wy; w.w.z = wz;
    ux = r[0] * P[3] + r[3] * P[4] + r[6] * P[5]; uy = r[1] * P[3] + r[4] * P[4] + r[7] * P[5]; uz = r[2] * P[3] + r[5] * P[4] + r[8] * P[5];
    x = r[0] * xc + r[1] * yc + r[2] * zc; y = r[3] * xc + r[4] * yc + r[5] * zc; z = r[6] * xc + r[7] * yc + r[8] * zc;
    w.v.x = P[3] + P[11] * z - P[12] * y; w.v.y = P[4] + P[12] * x - P[10] * z; w.v.z = P[5] + P[10] * y - P[11] * x;  /* celle du centre de gravité, comme la physique */
    w.vitesse = -(w.v.x * r[2] + w.v.y * r[5] + w.v.z * r[8]);
    F.air = m2 & VOL ? F.air + dt : 0; F.couche = m1 & COUCHE ? F.couche + dt : 0;
    e = tan(G[BRA]); d = 0.7 * abs(K.px[1] + xc) / K.L; n = sol && pres && r[4] > 0.4 ? 2 : 0;
    if (sol) {
      for (i = 0, best = 9; i < 4; i++) {
        W = w.roues[i]; R = K.R[i]; s = G[COU + i]; b = i > 1 ? 0 : atan(e / (i ? 1 - e * d : 1 + e * d)); sb = sin(b); cb = cos(b);
        x = K.px[i] + xc; y = K.py[i] + yc + K.uy[i] * s; z = K.pz[i] + zc + K.uz[i] * s;
        hx = P[0] + r[0] * x + r[1] * y + r[2] * z; hy = P[1] + r[3] * x + r[4] * y + r[5] * z; hz = P[2] + r[6] * x + r[7] * y + r[8] * z;
        fx = r[0] * sb - r[2] * cb; fz = r[6] * sb - r[8] * cb; l = sqrt(fx * fx + fz * fz) || 1; fx /= l; fz /= l; SB[i] = -1e9;
        for (j = -n; j <= n; j++) {  /* le disque de la roue, posé sur le sol : ce qui le porte n’est pas toujours sous son moyeu */
          a = j * 0.36 * R; sol.sonde(hx + fx * a, hz + fz * a, SO, hy); g = SO.h + sqrt(R * R - a * a);
          if (g > SB[i]) { SB[i] = g; SA[i] = a; SH[i] = SO.h; W.nature = SO.t; }
        }
        SD[i] = SB[i] - 0.012 - hy; best = min(best, SD[i] - G[ENF + i]);
      }
      w.y += max(0, best - 0.12);  /* figé en plein saut, il retomberait sous terre */
      if (F.c[6] !== (n ? 1 : 0)) { for (i = 0; i < 6; i++) C[i] = 0; C[6] = n ? 1 : 0; }
      if (n) {
        recaler(C, K, m2 & VOL ? 0 : m2, SD, dt, F.pr);
        versQuat(C[1], 0, C[2], QA); fois(P[6], P[7], P[8], P[9], QA[0], QA[1], QA[2], QA[3], QB, 0); matrice(QB[0], QB[1], QB[2], QB[3], r);
        w.y += C[0]; w.q.x = QB[0]; w.q.y = QB[1]; w.q.z = QB[2]; w.q.w = QB[3]; w.v.y += C[3];
      }
    }
    l = atan2(-r[2], r[8]) * DEG; w.cap = l < 0 ? l + 360 : l; w.tangage = -asin(borne(r[5], -1, 1)) * DEG; w.roulis = atan2(-r[3], r[4]) * DEG;
    for (i = 0; i < 4; i++) {
      W = w.roues[i]; R = K.R[i]; c = m2 >> i & 1; s = G[COU + i]; b = i > 1 ? 0 : atan(e / (i ? 1 - e * d : 1 + e * d)); sb = sin(b); cb = cos(b);
      x = K.px[i] + xc; y = K.py[i] + yc + K.uy[i] * s; z = K.pz[i] + zc + K.uz[i] * s;
      hx = w.x + r[0] * x + r[1] * y + r[2] * z; hy = w.y + r[3] * x + r[4] * y + r[5] * z; hz = w.z + r[6] * x + r[7] * y + r[8] * z;
      fx = r[0] * sb - r[2] * cb; fz = r[6] * sb - r[8] * cb; l = sqrt(fx * fx + fz * fz) || 1; fx /= l; fz /= l; ay = r[4] * K.uy[i] + r[5] * K.uz[i];
      ok = 0; hk = hy - R; tk = W.nature;
      if (sol) {
        best = SB[i]; ok = SA[i]; hk = SH[i];
        F.k[i] += ((c ? 1 : 0) - F.k[i]) * min(1, dt / 0.06);
        if (n) {
          a = (best - 0.012 - hy) / ay; if (a < 0) a *= F.k[i]; a = borne(s + a, K.bas[i], K.haut[i]) - s;  /* elle ne traverse pas le sol ; en appui, elle y descend */
          s += a; hx += (r[1] * K.uy[i] + r[2] * K.uz[i]) * a; hy += ay * a; hz += (r[7] * K.uy[i] + r[8] * K.uz[i]) * a;
          c = F.k[i] > 0.5 && hy - best < 0.06 ? 1 : 0;
        }
      }
      W.course = s; W.braquage = b; W.x = hx; W.y = hy; W.z = hz; W.contact = c === 1; W.enfonce = G[ENF + i]; W.nature = tk;
      l = allure(K, i, s, b, ux, uz, wx, wy, wz); g = G[GLI + i];
      W.omega = g === BLOQUEE ? 0 : (l + g) / R; a = F.a[i] + W.omega * dt; F.a[i] = a > 1e5 ? a - 1e5 : a < -1e5 ? a + 1e5 : a; W.angle = F.a[i];
      if (g === BLOQUEE) g = -l;
      W.glisse = borne(g / max(1, abs(l)), -1, 2); W.patine = c ? borne((abs(g) - 0.25) / (0.8 + 0.5 * abs(l)), 0, 1) : 0; W.charge = c ? K.N0[i] : 0;
      W.derive = c ? atan2((ux + wy * (K.pz[i] + zc)) * cb + (uz - wy * (K.px[i] + xc)) * sb, max(0.8, abs(l))) : 0;
      W.eau = 0;
      if (c) {
        W.px = hx + fx * ok; W.py = hk; W.pz = hz + fz * ok; vu++; W.nx = W.nz = 0; W.ny = 1;
        if (n && sol.normale) { sol.normale(W.px, W.pz, 0.25, NO, hy); if (NO.y > 0.1) { W.nx = NO.x; W.ny = NO.y; W.nz = NO.z; } }
      }
      if (sol && sol.eau) { eau = sol.eau(hx, hz) - hy + R; if (eau > 0 && eau < 4) { a = borne(eau / (2 * R), 0, 1); W.eau = a * a * (3 - 2 * a); if (eau > prof) prof = eau; } }
      /* il passe tout près, dans la terre molle : elle garde chez nous la trace qu’elle garde chez lui */
      if (creuse && c && sol && W.enfonce > 0.015 && sol.creuser) {
        F.m[i] += (abs(l) + 0.3 * abs(g)) * dt;
        if (F.m[i] > 0.09) { F.m[i] = 0; a = W.enfonce - (sol.profondeur ? sol.profondeur(W.px, W.pz) : 0); if (a > 0.008) sol.creuser(W.px, W.pz, 0.75 * K.W[i], min(a, 0.03)); }
      }
    }
    w.auSol = vu; w.air = F.air; w.retourne = F.couche; w.eau.profondeur = prof;
    w.evenements.length = 0;
    if (m2 & VOL) F.chute = max(F.chute, -P[4]);
    else if (F.chute) {  /* il retombe : la poussière et le bruit de sa réception */
      if (F.chute > 0.8 && vu) { d = w._pose; for (i = 0; i < 4 && !w.roues[i].contact; ) i++; W = w.roues[i]; d.force = F.chute; d.x = W.px; d.y = W.py; d.z = W.pz; d.roue = i; d.duree = 0; w.evenements.push(d); }
      F.chute = 0;
    }
    w.moteur.tours = G[TOU]; w.moteur.regime = borne(G[TOU] / K.F.moteur.maxi, 0, 1.05); w.moteur.charge = G[GAZ]; w.moteur.marche = !!(m1 & MARCHE);
    w.boite.rapport = RAPPORTS[G[RAP]]; w.boite.gamme = w.boite.rapport === 'L' ? 'L' : 'H';
    j = m2 >> 4 & 3; w.transmission.mode = MODES[j] || '2rm'; w.transmission.avant = j === 2; w.transmission.arriere = j === 2 || K.F.pontAr === 'rigide'; w.transmission.engage = j ? 1 : 0;
    w.pilote.avant = G[AVA]; w.pilote.cote = G[COT]; w.pilote.debout = G[DEB]; w.pilote.appui = G[APP]; w.pilote.ejecte = !!(m2 & EJECTE); w.pilote.apied += (G[PIED] - w.pilote.apied) * min(1, dt / 0.25);
    w.freins = m1 & FEUX ? G[FRE] : 0; w.racle = G[RAC]; w.feux = !!(m1 & FEUX); w.klaxon = !!(m1 & KLAXON); w.plante = G[PLA] === 1;
  }

  /*
   * Deux machines vues du ciel, deux rectangles aux coins arrondis. AP : l’écart entre elles (négatif : elles se touchent), la direction de w à v, et le point où elles se touchent. Le plus court va
   * toujours d’un coin de l’une à un bord de l’autre ; quand plusieurs coins se valent (nez contre nez), on en prend la moyenne : rien ne saute d’un coin à l’autre. AP[5] : de combien elles
   * sont l’une dans l’autre, moins quarante centimètres d’arrondis.
   */
  var AP = f64(6), COINS = f64(40), ROND = 0.2;
  function coins(a, K, b, L, sens, k) {
    var q = a.q, ux = 2 * (q.x * q.z + q.y * q.w), uz = 1 - 2 * (q.x * q.x + q.y * q.y), l = sqrt(ux * ux + uz * uz) || 1, la = K.F.gabarit.L / 2 - ROND, lo = K.F.gabarit.l / 2 - ROND, tx, tz, i, x, z, X, Z, c, d, nx, nz, La = L.F.gabarit.L / 2 - ROND, Lo = L.F.gabarit.l / 2 - ROND, e = -9, f = -9, g = -9, h = -9;
    ux /= l; uz /= l; q = b.q; tx = 2 * (q.x * q.z + q.y * q.w); tz = 1 - 2 * (q.x * q.x + q.y * q.y); l = sqrt(tx * tx + tz * tz) || 1; tx /= l; tz /= l;
    for (i = 0; i < 4; i++, k += 5) {
      c = i & 1 ? la : -la; d = i & 2 ? lo : -lo; x = a.x + uz * c + ux * d; z = a.z - ux * c + uz * d; X = x - b.x; Z = z - b.z; c = X * tz - Z * tx; d = X * tx + Z * tz;  /* le coin, vu de l’autre : c en travers, d en long */
      e = max(e, c); f = max(f, -c); g = max(g, d); h = max(h, -d); X = abs(c) - La; Z = abs(d) - Lo;
      if (X > 0 || Z > 0) { nx = max(0, X); nz = max(0, Z); l = sqrt(nx * nx + nz * nz); nx /= l; nz /= l; } else if (X > Z) { l = X; nx = 1; nz = 0; } else { l = Z; nx = 0; nz = 1; }
      if (c < 0) nx = -nx; if (d < 0) nz = -nz; c = (nx * tz + nz * tx) * sens; d = (nz * tz - nx * tx) * sens;
      COINS[k] = l - 2 * ROND; COINS[k + 1] = c; COINS[k + 2] = d; COINS[k + 3] = x - sens * c * ROND; COINS[k + 4] = z - sens * d * ROND;
    }
    AP[5] = min(AP[5], La + min(e, f), Lo + min(g, h));
  }
  function approche(v, K, w, L) {
    var i, m = 1e9, p, s = 0; AP[5] = 9; coins(v, K, w, L, 1, 0); coins(w, L, v, K, -1, 20);
    for (i = 0; i < 40; i += 5) m = min(m, COINS[i]);
    AP[0] = m; AP[1] = AP[2] = AP[3] = AP[4] = 0;
    for (i = 0; i < 40; i += 5) { p = 1 - (COINS[i] - m) / 0.05; if (p <= 0) continue; p *= p; s += p; AP[1] += p * COINS[i + 1]; AP[2] += p * COINS[i + 2]; AP[3] += p * COINS[i + 3]; AP[4] += p * COINS[i + 4]; }
    AP[3] /= s; AP[4] /= s; s = sqrt(AP[1] * AP[1] + AP[2] * AP[2]); if (s > 0.01) { AP[1] /= s; AP[2] /= s; } else { AP[1] = 1; AP[2] = 0; }
  }

  /* ==== 8. le salon */

  var PHRASES = {
    /* lue par une appli d’avant Crampons ; js/app.js y cherche ce mot */
    ailleurs: 'Crampons est un nouveau jeu\u00a0: fermez votre appli, rouvrez-la et laissez-lui une minute pour le recevoir. Puis touchez de nouveau le lien, ou retapez le code.',
    autre: 'Ce code est celui d’un autre jeu\u00a0: tapez-le depuis l’accueil, «\u00a0Rejoindre avec un code\u00a0».',
    plein: 'Cette sortie est complète\u00a0: six machines au plus.',
    version: 'Les deux téléphones n’ont pas la même version de l’appli\u00a0: fermez-la, puis rouvrez-la, d’un côté comme de l’autre.',
    muet: 'Votre guide n’a pas rouvert Crampons. Demandez-lui d’y revenir, puis retapez le code.',
    ecran: 'Cette sortie continue sur un autre écran.'
  };

  /* ce qui cloche (E.panne), dit à la famille : en trois mots, puis en une phrase. nom : le prénom de l’hôte */
  function mots(cause, nom) {
    return cause === 'hote' ? ['On attend ' + nom, nom + ' n’a plus de réseau\u00a0: on l’attend'] : cause === 'veille' ? [nom + ' est en veille…', nom + ' a mis son téléphone en veille\u00a0: on l’attend'] :
      cause === 'moi' ? ['Réseau coupé…', 'Votre réseau s’est coupé\u00a0: on se reconnecte…'] : cause === 'doute' ? ['On vérifie le réseau…', 'Plus de nouvelles des autres\u00a0: on vérifie le réseau…'] : ['', ''];
  }

  function creer(o) {
    o = objet(o);
    var R = o.reseau || GG.Online, hote = o.role === 'h', sv = lisSouvenir(o.souvenir, hote ? 'h' : 'g');
    var ecoutes = [], lien = null, pairHote = null, admis = false, fini = false, sol = null, monV = null, vue = null, cause = '';
    var J = [], jetons = Object.create(null), cle = sv.cle || R.tirerCle(), jeton = sv.jeton || secret(o.jeton) || R.tirerCle(), page = R.tirerCle(), suivantJ = sv.suivantJ || 1;  /* J : les joueurs, dans l’ordre d’arrivée ; J[i].p est ce que voit le reste de l’appli */
    var version = sv.version || 0, sale = false, vieux = false, dernierDit = 0, tPublie = -1e9, premier = 0, ordre = [], portesSur = sv.sur || 0, attendus = false, tTour = 0, roule = null;  /* le cliché ; la grille ; la zone */
    var fiche = { m: sv.m || 0, n: '', v: 'sanglier', c: '#d8662c', p: 0, k: 0, d: 0, o: sv.o || 0, g: 0, t: 0, s: 0, a: null, f: 0 }, lue = 0, tFiche = 0, ficheNeuve = false;  /* ma fiche, telle que l’hôte la lira */
    var env = { A: f64(NB), D: f64(NB), O: f64(13), B: new Uint8Array(64), n: 0, h: 0, x: 0, y: 0, z: 0, q: f64(4), saut: floor(Math.random() * 4) << 6, tCalme: 0, loin: false, a: '', par: '', pend: 0, dl: 0, K: null, id: '', images: 0, images0: -1, vides: 0, pause: false, fige: 0, gel: false, jx: 0, jz: 0, iy: 0, dx: 0, dz: 0, sx: 0, colle: -1e9, ctc: 7, gaz: 0, mur: false }, REC = f64(NB), OCT = new Uint8Array(64);
    var enAttente = [], tDiffuse = 0, fenetre = f64(256), nFen = 0, ditN = 1, tDits = f64(8), nDits = 0, compteur = { messages: 0, octets: 0, etats: 0 };
    var minuteurs = { bat: 0, cliche: 0, etats: 0, feu: 0, ping: 0, fiche: 0 }, tHello = 0, nHello = 0, tAppels = 0, tQuoi = 0, entendu = 0, tReveil = -1e9, tait = '', dort = false, tBat = 0, tCoupe = -1e9;

    var E = {
      role: hote ? 'h' : 'g', code: sv.code || (hote ? '' : String(o.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)), moi: hote ? 'h' : sv.moi || '', etat: 'ouvre', mot: '', sortie: sv.sortie || 0, joueurs: [],
      reglages: sv.reglages || { carte: 'barnabe', heure: 8.5, meteo: 'beau', jeu: 'balade', parcours: '', depart: '' }, depart: sv.depart === undefined ? null : sv.depart, tour: null, classement: []
    };

    function dit(genre, id, d) {
      for (var l = ecoutes.slice(), i = 0; i < l.length; i++) if (ecoutes.indexOf(l[i]) !== -1) try { l[i](genre, id, d); } catch (e) { if (root.console) root.console.error(e); }
    }
    function arme(nom, f, ms) { clearTimeout(minuteurs[nom]); minuteurs[nom] = fini ? 0 : setTimeout(function () { minuteurs[nom] = 0; if (!fini) f(); }, max(0, ms)); }

    /* ---- l’heure commune : celle de l’hôte */
    var perf = root.performance && root.performance.now ? root.performance : null, H = { ecart: 0, veille: 0, but: 0, ec: 0, l: 0, n: 0, i: 0, R: f64(24), D: f64(24), L: f64(24), p: 0, tp: f64(32), rafale: 0, saute: 0, aller: 0 };
    /* un chronomètre qui ne recule jamais ; s’il s’est arrêté pendant que le téléphone dormait, la date le dit */
    function local() {
      var d = Date.now(), p = perf ? perf.now() : d, s = d - p - H.ecart;
      if (perf) { if (s > 500) { H.veille += s; H.ecart += s; H.rafale = max(H.rafale, 5); } else if (s < -500) H.ecart += s; else H.ecart += s * 0.001; }
      return p + H.veille;
    }
    H.ecart = Date.now() - (perf ? perf.now() : Date.now()); H.l = local(); H.ec = H.but = Date.now() - H.l;
    if (hote && sv.heure) H.ec = sv.heure + max(0, Date.now() - sv.date) - H.l;
    function heure() {
      var l = local(), d = l - H.l, m; H.l = l;
      if (!hote && d > 0 && H.n) { m = d * (abs(H.but - H.ec) > 40 ? 0.1 : 0.03); H.ec += borne(H.but - H.ec, -m, m); }  /* jamais de saut : l’heure va un peu plus vite, ou un peu moins */
      return l + H.ec;
    }
    /* une question partie à l0 revient, avec l’heure b de l’hôte. Les plus rapides disent le mieux : la médiane de la moitié la plus courte */
    function echantillon(l0, b) {
      var l = local(), a = l - l0, e = b - l0 - a / 2, i, j, k, n = 0, x, neuf = !H.n;
      if (!(a >= 0 && a < 4000)) return;
      if (!neuf && abs(e - H.but) > 800 + a / 2) {  /* l’hôte n’est plus du tout à la même heure ? Dit trois fois de suite, on le croit, et l’on repart à neuf */
        H.rafale = max(H.rafale, 4); if (++H.saute < 3) return;
        neuf = true; H.i = 0; for (i = 0; i < J.length; i++) oublier(J[i].F);
      }
      H.saute = 0; i = H.i++ % 24; H.R[i] = a; H.D[i] = e; H.L[i] = l;
      for (i = 0; i < min(H.i, 24); i++) if (l - H.L[i] < 150000 || H.i < 6) { x = H.R[i]; for (j = n++; j > 0 && H.R[TRI[j - 1]] > x; j--) TRI[j] = TRI[j - 1]; TRI[j] = i; }
      n = max(1, ceil(n / 2)); H.aller = H.R[TRI[0]];
      for (i = 0; i < n; i++) TRI[i] = H.D[TRI[i]];
      for (i = 1; i < n; i++) { x = TRI[i]; for (k = i; k > 0 && TRI[k - 1] > x; k--) TRI[k] = TRI[k - 1]; TRI[k] = x; }
      x = (TRI[n - 1 >> 1] + TRI[n >> 1]) / 2;
      H.but = x; if (neuf) { H.ec = x; H.l = l; }
      if (!H.n++) feu();
    }
    function sonner() {  /* (invité) demander l’heure : souvent au début, puis de loin en loin */
      var k = ++H.p, i = k % 32;
      if (admis && pairHote && lien && lien.estOuvert()) { H.tp[i] = local(); parler({ t: 'h', a: k }, PLAFOND - 2); if (H.rafale > 0) H.rafale--; }
      arme('ping', sonner, H.rafale > 0 ? lien && lien.estOuvert() ? 130 : 1000 : H.n < 25 ? 3000 : 5000);
    }

    /* ---- ce qui part */
    function compte() { fenetre[nFen++ & 255] = local(); compteur.messages++; }
    function dansTranche() { for (var l = local() - TRANCHE, i = 1, n = min(nFen, 256); i <= n && fenetre[(nFen - i) & 255] > l; ) i++; return i - 1; }
    /* l : au-delà de tant de messages dans la tranche, celui-ci attendra, ou tant pis : il faut de la place pour plus important que lui */
    function parler(m, l) { if (!pairHote || dansTranche() >= (l || PLAFOND) || !pairHote.send(m)) return false; compte(); return true; }  /* (invité) à l’hôte */
    function diffuser(m, l) { if (!lien || dansTranche() >= (l || PLAFOND) || !lien.diffuser(m)) return false; compte(); return true; }  /* (hôte) à tous */
    function glisser(pair, m, l) { if (!pair || dansTranche() >= (l || PLAFOND - 4) || !pair.send(m)) return false; compte(); return true; }  /* (hôte) à un seul */
    /* chaque invité a droit à quatorze réponses d’affilée, puis à trois par seconde : un téléphone qui s’emballe ne fait pas taire l’hôte */
    function puise(j) { var l = local(); j.seau = min(14, j.seau + (l - j.tSeau) * 0.003); j.tSeau = l; if (j.seau < 1) return false; j.seau--; return true; }

    /* ---- les joueurs */
    function joueur(id) { for (var i = 0; i < J.length; i++) if (J[i].id === id) return J[i]; return null; }
    function moi() { return joueur(E.moi); }
    function nouveau(id) {
      return { id: id, F: new Flux(), K: null, kid: '', jeton: '', pair: null, m: 0, dit: 0, tDit: f64(8), nDit: 0, seau: 14, tSeau: 0, absent: 0, vu: 0, confirme: false, page: '', avant: '', refus: 0, voulu: '', C: null, lache: 0, essai: 0, bs: 0, venu: 0, bouge: 0, bx: 0, bz: 0, h: 0, tTour: 0,
        p: { id: id, nom: '', vehicule: 'sanglier', couleur: '#d8662c', casque: 0, hote: id === 'h', moi: id === E.moi, pret: false, charge: 0, la: true, ou: 'salon', attendu: false, nouvelles: 1, retard: 0, distance: 0 } };
    }
    function liste() { E.joueurs.length = 0; for (var i = 0; i < J.length; i++) E.joueurs.push(J[i].p); }
    function dehors(sauf) { for (var i = 0; i < J.length; i++) if (J[i] !== sauf && J[i].p.la && J[i].p.ou === 'sortie') return true; return false; }  /* y a-t-il quelqu’un pour me voir ? */
    function ligne(id) { for (var i = 0; i < E.classement.length; i++) if (E.classement[i].id === id) return E.classement[i]; return null; }
    function chronometre() { return jeuDuJour() !== 'balade'; }
    function jeuDuJour() { return roule ? roule : E.reglages.jeu; }  /* le genre de la sortie ouverte : l’hôte peut déjà régler la suivante */

    /* ==== côté hôte : le registre */

    function unique(nom, j) {
      var i, n = 1, base = nom, k;
      do { k = false; for (i = 0; i < J.length; i++) if (J[i] !== j && J[i].p.nom.toLowerCase() === nom.toLowerCase()) k = true; if (k) nom = texte(base.slice(0, 12), 12) + ' ' + ++n; } while (k && n < 9);
      return nom;
    }
    function casqueLibre() { for (var i, k = 0; k < MAX; k++) { for (i = 0; i < J.length && J[i].p.casque !== k; ) i++; if (i === J.length) return k; } return 0; }
    /* quelque chose a changé : le cliché part au plus vite, mais une seule fois pour tout ce qui change ensemble */
    function change(douce) { if (!hote) return; sale = true; if (!minuteurs.cliche || vieux && !douce) { vieux = !!douce; arme('cliche', publier, douce ? 700 : 40); } }
    function cliche() {
      var i, p, l = [], c = [], x;
      for (i = 0; i < J.length; i++) { p = J[i].p; l.push([p.id, p.nom, p.vehicule, p.couleur, p.casque, (p.pret ? 1 : 0) | (p.la ? 2 : 0) | (p.ou === 'sortie' ? 4 : 0) | (p.attendu ? 8 : 0), round(p.charge * 100), J[i].m]); }
      for (i = 0; i < E.classement.length; i++) { x = E.classement[i]; c.push([x.id, x.nom, x.temps, x.penalites, x.portes, ETATS.indexOf(x.etat)]); }
      if (E.tour) E.tour.puis = leTour(E.tour.rang).puis;
      return { t: 'salon', n: version, j: l, r: E.reglages, o: E.sortie, g: roule || '', d: E.depart, u: E.tour ? [E.tour.id, E.tour.rang, E.tour.sur, E.tour.puis] : null, c: c, k: dernierDit };
    }
    function publier() {
      if (!sale) return;
      var l = local(), n = dansTranche();
      if (lien && (l - tPublie < 100 || n > PLAFOND - 20 && l - tPublie < 1000 || n >= PLAFOND - 2)) { arme('cliche', publier, max(100, tPublie + 100 - l)); return; }  /* si tout change sans arrêt, dix clichés par seconde suffisent */
      sale = false; version++; clearTimeout(minuteurs.cliche); minuteurs.cliche = 0; tPublie = l; diffuser(cliche());
    }

    function bonjour(pair, m) {  /* un téléphone se présente, ou redit bonjour après une coupure */
      var j = pair.joueur, i, k = secret(m.jeton), v, x;
      if (m.jeu !== 'quad' || !k) { if (!j) refuser(pair, PHRASES.ailleurs); return; }
      if (m.v !== VERSION) { if (!j) refuser(pair, PHRASES.version); return; }
      if (!j) {
        for (i = 0; i < J.length; i++) if (J[i].jeton === k) j = J[i];
        if (j && j.page && m.page === j.avant && m.page !== j.page && local() - j.vu < 10000) { refuser(pair, PHRASES.ecran); return; }  /* deux pages ouvertes sur la même place : la dernière venue la garde */
        for (i = 1, v = texte(objet(m.f).n, 14).toLowerCase(); !j && v && i < J.length; i++) if (!J[i].pair && J[i].voulu.toLowerCase() === v && !((x = ligne(J[i].id)) && x.etat === 'roule' && E.depart !== null)) { j = J[i]; delete jetons[j.jeton]; j.jeton = k; jetons[k] = j.id; }  /* le même prénom, et sa place est vide : c’est lui, sur une page neuve. Pas un « Papi 2 » à côté d’un Papi fantôme */
        if (!j) {
          if (J.length >= MAX) { for (i = 1, v = null; i < J.length; i++) if (!J[i].pair && local() - J[i].absent > CEDE && (!v || J[i].absent < v.absent)) v = J[i]; if (!v) { refuser(pair, PHRASES.plein); return; } retirer(v); }
          if (jetons[k] && joueur(jetons[k])) jetons[k] = '';
          if (!jetons[k]) { if (suivantJ > 9999) suivantJ = 1; jetons[k] = 'j' + suivantJ++; }
          j = nouveau(jetons[k]); j.jeton = k; j.p.casque = casqueLibre(); j.neuf = true; J.push(j); liste();
        }
      }
      if (j.pair && j.pair !== pair) { j.pair.joueur = null; if (secret(m.page) && j.page && m.page !== j.page) refuser(j.pair, PHRASES.ecran); }
      if (secret(m.page) && m.page !== j.page) { j.avant = j.page; j.page = m.page; }
      j.pair = pair; pair.joueur = j; j.p.la = true; j.absent = 0; j.vu = local(); j.m = -1; j.dit = 0;
      appliquer(j, objet(m.f), true);
      glisser(pair, { t: 'bienvenue', v: VERSION, i: j.id, s: cliche() });
      if (j.neuf) { j.neuf = false; dit('entre', j.id, j.p.nom); }
      change(); dit('joueurs', j.id); grille(); auSuivant(j, objet(m.f));  /* il l’a peut-être fini pendant que l’un de nous n’avait plus de réseau */
    }
    function refuser(pair, phrase) { if ((pair.refus = (pair.refus || 0) + 1) < 4) glisser(pair, { t: 'adieu', msg: phrase, refus: true }, PLAFOND - 30); }  /* il raccroche de lui-même ; sinon, on ne l’écoute plus */

    /* la fiche x d’un joueur (la mienne aussi) entre dans le registre ; tout y est vérifié */
    function appliquer(j, x, muet) {
      var p = j.p, m = entier(x.m, 0, 1e9, -1), nom, c = false, d = false, neuf = false, ou, y;
      if (m < 0 || m <= j.m) return;
      j.m = m; nom = texte(x.n, 14) || 'Pilote';
      if (nom !== j.voulu) { j.voulu = nom; nom = unique(nom, j); if (p.nom !== nom) { p.nom = nom; c = true; y = ligne(j.id); if (y) y.nom = nom; } }
      y = machine(x.v, p.vehicule); if (y !== p.vehicule) { p.vehicule = y; c = true; }
      y = teinte(x.c, p.couleur); if (y !== p.couleur) { p.couleur = y; c = true; }
      y = x.p === 1; if (y !== p.pret) { p.pret = neuf = y; c = true; }
      y = entier(x.k, 0, 100, 0) / 100; if (y !== p.charge) { if ((y === 0 || y === 1) !== (p.charge === 0 || p.charge === 1)) c = true; else d = true; p.charge = y; }
      ou = E.sortie > 0 && x.o === E.sortie && x.d === 1 ? 'sortie' : 'salon';
      if (E.sortie > 0 && x.o === E.sortie && chronometre()) valider(j, x);
      if (ou === 'sortie') j.venu = E.sortie;
      else if (neuf && roule && chronometre() && E.depart === null && j.venu !== E.sortie && J.some(function (k) { return k.p.attendu || k.p.ou === 'sortie'; })) p.attendu = true;  /* la grille se remplit, et il arrive : on l’attend, lui aussi */
      if (p.attendu && (ou === 'sortie' || !p.pret)) { p.attendu = false; c = true; }  /* le voilà ; ou bien il y renonce, et l’on ne l’attend plus */
      if (ou !== p.ou) { p.ou = ou; c = true; if (ou === 'salon') abandonner(j); else if (E.depart !== null) inscrire(j); }
      if (c) change(); else if (d) change(true); else sale = sale || !muet;  /* il attend que sa fiche soit dite lue : le prochain cliché le dira */
      if (!muet && (c || d)) { dit('joueurs', j.id); grille(); }
      if (sale && !minuteurs.cliche) change(true);
    }

    /* ---- portes, temps, classement */
    function inscrire(j) {
      var x = ligne(j.id);
      if (!x) { x = { id: j.id, nom: j.p.nom, temps: 0, penalites: 0, portes: 0, etat: 'roule' }; E.classement.push(x); if (jeuDuJour() === 'zone' && E.tour && ordre.indexOf(j.id) === -1) { ordre.push(j.id); E.tour = leTour(E.tour.rang); } }
      else if (x.etat === 'abandon' && jeuDuJour() === 'course') x.etat = 'roule';  /* page rechargée en pleine course : il repart, son temps court toujours */
      else return;
      classer();
    }
    function abandonner(j) { var x = ligne(j.id); if (x && x.etat === 'roule') { x.etat = 'abandon'; classer(); } if (E.tour && E.tour.id === j.id) passer(); }
    function ordonner(a, b) {
      var i = a.etat === 'arrive' ? 0 : a.etat === 'roule' ? 1 : 2, k = b.etat === 'arrive' ? 0 : b.etat === 'roule' ? 1 : 2;
      return i - k || (i ? b.portes - a.portes || (a.portes ? a.temps - b.temps : 0) : (jeuDuJour() === 'zone' ? a.penalites - b.penalites : 0) || a.temps - b.temps) || J.indexOf(joueur(a.id)) - J.indexOf(joueur(b.id));  /* au trial, le plus propre gagne ; le temps ne départage que les égaux */
    }
    function classer() { E.classement.sort(ordonner); change(); dit('classement', ''); }
    /*
     * Ce qu’un joueur dit de sa course n’est pris que si l’hôte aurait pu le mesurer lui-même. Les portes montent sans redescendre, une toutes les six secondes au mieux ; un compte absurde est ignoré. Une
     * arrivée a passé toutes les portes ; son temps colle au chronomètre commun, à deux secondes près, et ne précède pas la dernière fois où on l’a vu rouler. Sinon l’hôte garde le joueur, et son propre chronomètre.
     * Dans la zone, hors de son tour, rien ne compte ; sauf l’arrivée de qui a perdu le réseau en route : on l’a cru parti, il a fini tout seul. S’il devait repasser en dernier, il ne repasse plus.
     */
    function valider(j, x) {
      var l = ligne(j.id), h = heure(), debut = E.depart, g, t, p, a = x.a, q;
      if (!l || l.etat === 'arrive' || debut === null || h < debut) return;
      if (jeuDuJour() === 'zone') { if (E.tour && E.tour.id === j.id) debut = tTour; else if (j.tTour && Array.isArray(a)) debut = j.tTour; else return; }
      q = (h - debut) / 1000;
      g = x.g; if (typeof g !== 'number' || g !== floor(g) || !(g > 0 && g <= (portesSur || 500) && g <= q / 2 + 1)) g = 0;
      t = nombre(x.t, 0, 36000, 0);
      if (g > l.portes) { l.portes = g; l.temps = round(100 * (t > 0 && t <= q + 2 ? t : q)) / 100; if (l.etat === 'abandon') l.etat = 'roule'; classer(); if (j.id !== E.moi) dit('porte', j.id, { portes: g, temps: l.temps }); }
      if (!Array.isArray(a)) return;
      if (portesSur && l.portes < portesSur) { if (j.refus !== E.sortie) { j.refus = E.sortie; if (root.console) root.console.warn('quad-ensemble : arrivée de ' + j.id + ' refusée, ' + l.portes + ' portes sur ' + portesSur); } return; }
      t = nombre(a[0], 0, 36000, -1); p = nombre(a[1], 0, 36000, -1); a = nombre(a[2], 0, 1e15, 0);
      if (t < 0 || p < 0 || p > t || q < 1) return;
      if (!(a > debut && a <= h + 500 && a >= j.h - 1500)) a = h;  /* j.h : l’heure de son dernier état */
      q = (a - debut) / 1000;  /* au plus : tout ce qui s’est passé depuis le départ. Au moins : depuis qu’on l’a vu bouger */
      if (t - p > q + 2 || j.id !== E.moi && t - p < q - 2 - max(0, (j.bouge > debut ? j.bouge - debut : 0) / 1000)) { p = min(p, 3600); t = q + p; }
      l.temps = round(100 * t) / 100; l.penalites = round(100 * p) / 100; l.etat = 'arrive';
      classer(); dit('arrivee', j.id, { temps: l.temps, penalites: l.penalites }); if (E.tour && E.tour.id === j.id) attendus = local();
    }

    /* ---- la grille, puis la zone à tour de rôle */
    /* (hôte) sans réseau, je n’entends plus personne : ils ne sont pas partis. Alors, et quatre secondes après, je ne juge ni départ, ni tour passé, ni place rendue */
    function sourd() { return hote && (!!lien && !lien.estOuvert() || local() - tCoupe < 4000); }
    function grille() {  /* course et zone : tous en place, ou quarante secondes après le premier, l’heure du départ est fixée */
      var i, n = 0, k = 0, l;
      if (!hote || fini || !E.sortie || !roule || !chronometre() || E.depart !== null || sourd()) return;
      for (i = 0; i < J.length; i++) if (J[i].p.la || J[i].pair) { if (J[i].p.ou !== 'sortie') { if (J[i].p.attendu) k++; } else if (J[i].p.la) n++; }  /* un téléphone endormi garde sa place, mais ne donne pas le départ */
      if (!n) { premier = 0; return; }
      if (!premier) premier = local();
      if (k && local() - premier < PATIENCE) return;
      E.depart = round(heure()) + COMPTE;
      for (i = 0; i < J.length; i++) J[i].p.attendu = false;
      if (roule === 'zone') {  /* à chaque sortie, un autre ouvre la zone */
        for (i = 0, l = []; i < J.length; i++) if (J[i].p.la && J[i].p.ou === 'sortie') l.push(J[i].id);
        for (i = 0, ordre = []; i < l.length; i++) ordre.push(l[(i + E.sortie - 1) % l.length]);
        for (i = 0; i < J.length; i++) J[i].tTour = 0; E.tour = leTour(1); tTour = E.depart; joueur(E.tour.id).tTour = tTour; attendus = 0;
      }
      for (i = 0; i < J.length; i++) if (J[i].p.ou === 'sortie') inscrire(J[i]);
      sale = true; publier(); feu(); if (E.tour) dit('tour', E.tour.id, E.tour); dit('joueurs', '');
    }
    function fait(id) { var x = ligne(id); return !!x && x.etat === 'arrive'; }
    /* le passage de ce rang (dès 1) : à qui, sur combien de joueurs, et qui vient ensuite */
    function leTour(rang) {
      var i, j, n = 0, puis = '';
      for (i = 0; i < ordre.length; i++) { if (ordre.indexOf(ordre[i]) === i) n++; j = i < rang || puis ? null : joueur(ordre[i]); if (j && j.p.la && j.p.ou === 'sortie' && !fait(j.id)) puis = j.id; }
      return { id: ordre[rang - 1], rang: rang, sur: n, puis: puis };
    }
    /* au suivant : le premier, dans l’ordre, qui est encore là. Qui le passe sans avoir commencé (plusTard), ou n’est pas là, le retrouve en dernier, une fois, s’il reste quelqu’un avant lui */
    function passer(plusTard) {
      var i, j, x, id;
      if (!E.tour) return;
      for (i = E.tour.rang - 1; i < ordre.length; i++) {
        id = ordre[i]; j = joueur(id); x = ligne(id); if (i >= E.tour.rang && j && j.p.la && j.p.ou === 'sortie' && !fait(id)) break;
        if (!x || x.etat !== 'roule' || ordre.lastIndexOf(id) !== i) continue;
        if ((plusTard || i >= E.tour.rang) && j && !x.portes && ordre.indexOf(id) === i && ordre.length < 99 && leTour(i + 1).puis) ordre.push(id); else x.etat = 'abandon';
      }
      E.classement.sort(ordonner); E.tour = i < ordre.length ? leTour(i + 1) : null; tTour = heure(); attendus = 0; if (E.tour) { j = joueur(E.tour.id); j.bouge = j.bx = j.bz = 0; j.tTour = tTour; }
      change(); dit('tour', E.tour ? E.tour.id : '', E.tour); dit('classement', '');
    }
    function auSuivant(j, f) { if (E.tour && E.tour.id === j.id && f.o === E.sortie && entier(f.f, 0, 199, 0) % 100 === E.tour.rang) passer(f.f > 100); }  /* sa fiche dit que ce tour-là est fini */
    function retirer(j) {  /* il s’en va pour de bon */
      var i = J.indexOf(j), x = ligne(j.id);
      if (i < 1) return;
      J.splice(i, 1); liste(); if (j.pair) j.pair.joueur = null; detacher(j);
      if (x && x.etat === 'roule') { x.etat = 'abandon'; E.classement.sort(ordonner); }
      if (E.tour && E.tour.id === j.id) passer();
      change(); dit('sort', j.id, j.p.nom); dit('joueurs', j.id); grille();
    }

    /*
     * Un téléphone qui passe du wifi à la 4G garde sans le savoir une connexion morte, trente secondes durant ; un autre, dans une poche, dort, et le relais le croit là. Tout ce qui arrive marque
     * donc l’heure. Sept secondes sans rien : on le dit, et l’on fait vérifier la connexion (Lien.reveil la remplace si le relais ne répond pas). S’il répond, c’est l’autre qui dort : on l’attend.
     */
    function etat(txt) { E.mot = txt; dit('etat', E.moi, txt); }
    function oreille() { entendu = local(); dort = false; if (tait) { if (E.mot === tait) etat(''); tait = ''; } }
    function veiller(l) {
      var i, qui = false, m;
      if (hote) { for (i = 1; i < J.length; i++) if (J[i].pair && J[i].p.la) qui = true; } else qui = admis && lien && !lien.hoteAbsent;
      if (!lien || !lien.estOuvert() || !qui) { oreille(); return; }
      if (l - entendu < SILENCE) return;
      dort = !hote && l - entendu > SILENCE + 5000 && Date.now() - lien.dernierSigne < 9000;
      m = hote ? 'Plus rien n’arrive… on vérifie la connexion.' : dort ? 'Le téléphone ' + (/^[aeiouyhâàéèêëîïôöùûü]/i.test(J[0] && J[0].p.nom) ? 'd’' : 'de ') + (J[0] && J[0].p.nom || 'votre guide') + ' est en veille\u00a0: on l’attend…' : tait || 'Plus de nouvelles des autres… on vérifie la connexion.';
      if (m !== tait) { tait = m; etat(m); }
      if (l - tReveil > 8000) { tReveil = l; lien.reveil(); }
    }
    function recuHote(pair, m) {  /* un message d’un invité : son auteur est celui que dit le relais, quoi qu’il raconte */
      var j = pair.joueur, l;
      if (fini || !m || typeof m !== 'object') return;
      oreille(); if (m.t === 'hello') { if (!j || puise(j)) bonjour(pair, m); return; }
      if (!j) return;
      j.vu = local(); j.confirme = true; if (!j.p.la) { j.p.la = true; j.absent = 0; change(); dit('joueurs', j.id); }  /* il s’était endormi */
      if (m.t === 'h') { if (nombre(m.a, 0, 1e9, -1) >= 0 && puise(j)) glisser(pair, { t: 'h', a: m.a, b: round(heure() * 10) / 10, n: version }, PLAFOND - 8); }
      else if (m.t === 'e') recuEtat(j, m.e, true);
      else if (m.t === 'moi') { l = j.m; appliquer(j, objet(m.f), false); auSuivant(j, objet(m.f)); if (j.m === l) change(true); }
      else if (m.t === 'dit') { l = entier(m.n, 1, 1e9, 0); if (l > j.dit && cadence(j)) { j.dit = l; geste(j.id, m.g, m.d); } }
      else if (m.t === 'quoi') { if (puise(j)) glisser(pair, cliche()); }
      else if (m.t === 'quitte') { delete jetons[j.jeton]; retirer(j); }
    }
    function cadence(j) { var l = local(), i = j.nDit % 8; if (l - j.tDit[i] < 1600 && j.nDit > 7) return false; j.tDit[i] = l; j.nDit++; return true; }  /* huit gestes en 1,6 s au plus */
    function geste(id, g, d) {  /* (hôte) un geste, un coup de klaxon : à tous, et ici */
      if (!possede(GESTES, g)) return;
      d = donneesSures(d); if (diffuser({ t: 'dit', i: id, n: dernierDit + 1, g: g, d: d }, PLAFOND - 40)) dernierDit++; if (id !== E.moi) entendre(id, g, d);
    }

    /* ==== les états des véhicules */

    function recuEtat(j, s, relais) {
      var n = versOctets(s, OCT), h, d, i;
      if (!n || !H.n && !hote) return;
      h = heure(); if (!lireOctets(OCT, n, h, REC) || REC[T] > h + 400 || REC[T] < h - 10000) return;
      if (REC[VX] * REC[VX] + REC[VZ] * REC[VZ] > 2025 || REC[WX] * REC[WX] + REC[WY] * REC[WY] + REC[WZ] * REC[WZ] > 1600) return;      /* 162 km/h, 40 rad/s : aucune machine n’y va, même dans une falaise (140 et 24 au pire) */
      if (relais) {
        if (j.p.ou !== 'sortie') return;
        d = j.h && REC[T] > j.h; if (!d && j.h) { if (REC[T] < j.h - 2000) return; } else j.h = REC[T];
        if (!j.bouge) { if (E.depart !== null && REC[T] > max(E.depart, jeuDuJour() === 'zone' ? tTour : 0)) { i = REC[F1] & SAUT; if (!j.bx && !j.bz || i !== j.bs) { j.bx = REC[X]; j.bz = REC[Z]; j.bs = i; } else if (abs(REC[X] - j.bx) + abs(REC[Z] - j.bz) > 1) j.bouge = REC[T]; } }  /* posé ailleurs, ce n’est pas partir */
      }
      if (!ranger(j.F, REC, h)) return;
      if (relais) for (i = 1; i < J.length; i++) if (J[i] !== j && J[i].p.la && J[i].p.ou === 'sortie') { enAttente.push(j.id, s); if (enAttente.length > 48) enAttente.splice(0, 2); presser(); return; }
    }
    function presser() {  /* (hôte) les états en attente partent ensemble, au plus quinze fois par seconde */
      var d = REGROUPE - (local() - tDiffuse);
      if (minuteurs.etats) return;
      if (dansTranche() > 150) d = max(d, 100);
      if (d < 4) lacher(); else arme('etats', lacher, d);
    }
    function lacher() {
      if (!enAttente.length) return;
      if (dansTranche() >= PLAFOND - 12) { arme('etats', lacher, 120); return; }
      tDiffuse = local(); diffuser({ t: 'e', n: version, e: enAttente }); enAttente.length = 0;
    }

    function envoyer(v, arret) { if (E.etat !== 'sortie' || !v || !v.q || !v.roues) return; monV = v; env.images++; emettre(v, !!arret); }
    /* ma page se cache : le téléphone va peut-être s’endormir avant la prochaine minuterie. On le dit donc sur-le-champ */
    function pauser() { if (E.etat === 'sortie' && env.n && monV) { emettre(monV, 2); lacher(); } }
    function emettre(v, pause) {
      var h, l, dt, d, e, A = env.A, D = env.D, O = env.O, q = env.q, K, B, n, x, y, z, calme, autre, seul, i, s;
      if (!H.n && !hote) return;  /* pas encore l’heure de l’hôte : quelques dixièmes de seconde */
      h = heure(); if (pause === 2) h = max(h, D[T] + 1); dt = (h - env.h) / 1000;  /* deux états du même instant : le second serait pris pour le premier (ranger) */
      /* reposé ailleurs, ou remis sur ses roues : les autres verront un fondu */
      if (env.h) {
        x = v.x - env.x; y = v.y - env.y; z = v.z - env.z; env.fige = x || y || z ? 0 : env.fige + dt; d = min(1, abs(v.q.x * q[0] + v.q.y * q[1] + v.q.z * q[2] + v.q.w * q[3]));
        if (sqrt(x * x + y * y + z * z) > 0.5 + 1.6 * dt * (1 + abs(v.v.x) + abs(v.v.y) + abs(v.v.z)) || d < cos(min(1.5, 0.25 + dt * (2 + abs(v.w.x) + abs(v.w.y) + abs(v.w.z))))) { env.saut = env.saut + 64 & SAUT; env.tCalme = 0; }
      }
      env.gel = env.h > 0 && (env.gel || !pause && dt > 0.15); env.h = h; env.x = v.x; env.y = v.y; env.z = v.z; q[0] = v.q.x; q[1] = v.q.y; q[2] = v.q.z; q[3] = v.q.w;
      if (abs(v.v.x) + abs(v.v.y) + abs(v.v.z) + 0.6 * (abs(v.w.x) + abs(v.w.y) + abs(v.w.z)) > 0.07) env.tCalme = 0; else env.tCalme += dt;
      if (!pause && env.fige > 0.12 && !env.tCalme) pause = true;  /* rien ne bouge depuis un dixième de seconde, quoi que dise sa vitesse : la partie est en pause, sans l’avoir dit */
      d = h - D[T]; seul = !dehors(moi()) || !hote && !!J[0] && !J[0].p.la;
      if (pause !== 2 && (env.n && d < (seul ? SEUL : env.loin ? LENT : VITE) || pause && env.pause && d < BAT)) return;
      env.pause = !!pause;
      if (env.id !== v.id) { env.id = v.id; env.K = null; }
      K = v._s && v._s.K || env.K || (env.K = cotes(v.id));
      verite(v, h, K, A); elan(v, env.gaz); A[AX] = EL[0]; A[AZ] = EL[1]; A[CTC] = h - env.colle < 300 ? env.ctc : 7; A[MUR] = env.mur ? 1 : 0; A[F1] |= env.saut; if (pause && abs(A[VX]) + abs(A[VZ]) > 1) A[PLA] = 2; else if (env.gel && !A[PLA]) A[PLA] = 3;  /* arrêtée net, en roulant : personne ne doit s’y écraser (present) ; ou je sors d’un gel */
      A[TRQ] = v.treuil ? (n = env.a ? joueur(env.a) : null) ? n.p.casque : 7 : 0;
      calme = pause || env.tCalme > 0.25;
      if (env.n && d < BAT && !seul) {
        autre = A[CTC] !== 7 && !calme || A[CTC] !== D[CTC] || A[CTC] !== 7 && abs(A[AX] - D[AX]) + abs(A[AZ] - D[AZ]) > 0.8 || (A[F1] ^ D[F1]) & ~POSE || (A[F2] ^ D[F2]) & ~(15 | VOL) || A[TRQ] !== D[TRQ] || A[PLA] !== D[PLA] || A[MUR] !== D[MUR];
        if (!autre && d >= 250) autre = abs(A[BRA] - D[BRA]) > 0.1 || abs(A[TOU] - D[TOU]) > 900 || abs(A[COT] - D[COT]) + abs(A[AVA] - D[AVA]) > 0.4 || abs(A[DEB] - D[DEB]) > 0.5 || (A[FRE] > 0.05) !== (D[FRE] > 0.05) || v.treuil && (A[TRS] !== D[TRS] || abs(A[TRL] - D[TRL] - env.dl * d / 1000) > 0.03);
        if (!autre) {
          if (D[F1] & POSE) for (i = 0; i < 3; i++) O[i] = D[X + i], O[6 + i] = D[QX + i], O[9] = D[QW]; else prolonge(D, d / 1000, O);
          x = O[0] - A[X]; y = O[1] - A[Y]; z = O[2] - A[Z]; e = env.a || env.par ? TENDU : ECART * (0.4 + 0.6 * min(1, abs(A[VX]) + abs(A[VZ])));  /* au pas, trois centimètres : cela ne coûte rien, et l’on se touche plus juste */
          if (x * x + y * y + z * z < e * e && abs(O[6] * A[QX] + O[7] * A[QY] + O[8] * A[QZ] + O[9] * A[QW]) > DEMI && !(calme && !(D[F1] & POSE))) return;
        }
      }
      l = dansTranche(); if (l >= (hote ? PLAFOND - 12 : PLAFOND - 16)) return;  /* il reste toujours de la place pour l’heure et la fiche */
      /* à l’arrêt, tant qu’il n’a pas bougé d’un centimètre, la même place : rien ne tremble chez les autres */
      if (calme) {
        x = A[X] - D[X]; y = A[Y] - D[Y]; z = A[Z] - D[Z];
        if (env.n && D[F1] & POSE && !((A[F1] ^ D[F1]) & SAUT) && x * x + y * y + z * z < 1.5e-4 && abs(D[QX] * A[QX] + D[QY] * A[QY] + D[QZ] * A[QZ] + D[QW] * A[QW]) > 0.999994) for (i = X; i <= QW; i++) A[i] = D[i];
        for (i = VX; i <= WZ; i++) A[i] = 0; if (pause) for (i = GLI; i <= GAZ; i++) A[i] = 0; A[F1] |= POSE; A[F2] &= ~VOL;
      }
      n = ecrire(A, env.B); lireOctets(env.B, n, h, A); env.dl = env.n && A[F1] & D[F1] & TREUIL && A[TRS] === D[TRS] ? pente(D, A) : 0; D.set(A); env.gel = false; env.n++; s = versTexte(env.B, n);
      compteur.etats++; compteur.octets += s.length;
      if (hote) { enAttente.push('h', s); presser(); } else parler({ t: 'e', e: s });
      /* loin de tous ? */
      z = 1e9; for (i = 0; i < J.length; i++) if (J[i].id !== E.moi && J[i].p.la && J[i].p.ou === 'sortie') { if (!J[i].F.n) { z = 0; break; } B = J[i].F.l[J[i].F.n - 1]; x = B[X] - v.x; y = B[Z] - v.z; z = min(z, x * x + y * y); }
      x = PORTEE + (env.loin ? 0 : 30); env.loin = z > x * x && !(E.tour && E.tour.id === E.moi) && !suivi();
    }
    /* un autre, arrivé, est resté en piste : si loin que soit sa machine, sa caméra me suit */
    function suivi() { for (var i = 0, x; i < J.length; i++) if (J[i].id !== E.moi && J[i].p.la && J[i].p.ou === 'sortie' && (x = ligne(J[i].id)) && x.etat === 'arrive') return true; return false; }

    function lire(id, w) {
      var j = joueur(id), i, p, F, A, h, dt, dr, age, but, la, x, y, z, k, u;
      w = w || {};
      if (!w._treuil) forme(w);
      if (!j || id === E.moi) { w.present = 0; w.treuil = null; w.evenements.length = 0; return w; }
      p = j.p; F = j.F; h = heure(); dr = borne((h - F.h) / 1000, 0, 0.1); dt = avancer(F, h); w.id = p.vehicule;
      if (dt < 0) { F.fond = 0; w.present = 0; w.treuil = null; w.evenements.length = 0; detacher(j); return w; }
      if (j.kid !== p.vehicule || j.K === MOYEN) { j.kid = p.vehicule; j.K = cotes(j.kid); }
      age = (F.t - F.l[F.n - 1][T]) / 1000; p.nouvelles = borne(1 - (age - PROLONGE) / 0.8, 0, 1);
      la = p.ou === 'sortie' && age < OUBLI && !F.part && !(fini && age > PROLONGE + ARRET); i = env.a === id || env.par === id;
      A = F.l[F.n - 1]; if (A[PLA] === 2) F.net = true; else if (p.distance > 8) F.net = false;
      but = !la ? 0 : F.net && p.distance < 12 ? PALE : (h - A[T]) / 1000 <= PROLONGE + F.tard + 0.3 ? 1 : !i && p.distance < (F.fond < 0.1 ? 12 : 10) ? 0 : PALE;
      /* sans nouvelles, on ne bute plus contre lui (present) : il pâlit (trois dixièmes plus tard : un hoquet ne se voit pas) ; tout près, il s’efface. Arrêté net : une ombre, que l’on traverse ; à son retour, une machine, une fois sortis l’un de l’autre, ou à l’arrêt l’un contre l’autre (une demi-seconde : poussé dehors, il hésite) ; sans mes freins, on s’écarte doucement (dans) */
      F.fond = F.fond < but ? min(but, F.fond + 6 * dr) : max(but, F.fond - (F.part ? 6 : 1.7) * dr); w.present = F.fond;
      if (!la && !F.fond && !F.part) F.vu = false;  /* parti : à son retour, on le reposera */
      k = 0; u = null;  /* tout près, ou au bout du même câble : c’est maintenant qu’il faut le voir */
      if (monV && monV._s && monV._s.K && (i || p.distance < PRES + 4 || !dt)) { u = present(j, h, 0, true); if (u) { u.x += x = j.C.ox + j.C.rx; u.z += z = j.C.oz + j.C.rz; if (attendu(F, u) && (F.V[0] - monV.x) * (u.x - monV.x) + (F.V[2] - monV.z) * (u.z - monV.z) < 0) F.part = true;  /* il nous passerait au travers */ u.x -= x; u.z -= z;
        approche(monV, monV._s.K, u, j.K); x = monV.x - u.x; z = monV.z - u.z; if (F.net && A[PLA] !== 2 && ecartee(F, u) < 0.5 && (AP[0] > 0.1 || AP[5] < 0.1 && x * x + z * z > 0.81 && (F.calme = abs(A[VX]) + abs(A[VZ]) + abs(monV.v.x) + abs(monV.v.z) < 0.3 ? F.calme + dr : 0) > 0.5)) { F.net = false; j.C.dans = !(monV.freins > 0.4 || monV._s.parc); } k = i ? 1 : borne((PRES - AP[0]) / (PRES - 1), 0, 1); u = j.C; } }
      rapprocher(F, u, k, sol, dr);
      p.retard = round((h - F.t) * (1 - F.pr)); k = borne(p.retard, 0, 1000) / 1000;  /* la distance, elle, est celle de maintenant : l’image a du retard, et à 50 km/h il vaut six mètres */
      if (monV) { x = F.V[0] + F.P[3] * k - monV.x; y = F.V[1] + F.P[4] * k - monV.y; z = F.V[2] + F.P[5] * k - monV.z; p.distance = sqrt(x * x + y * y + z * z); } else p.distance = 0;
      i = id === vue; remplir(F, j.K, w, dt, sol, i || p.distance < 100, (i || p.distance < 30) && F.fond > 0.5);  /* celui que notre caméra suit, si loin que soit notre machine, roule lui aussi sur nos cailloux */
      /* son treuil : à qui il tient est dit par l’état, jamais par un message que l’on pourrait perdre */
      u = w.treuil = F.fond > 0 ? duTreuil(F.G, w) : null; k = u ? F.G[TRQ] : -1;
      if (k !== F.cable) { F.cable = k; dit('cable', id, { a: u ? u.a : null }); }
      return w;
    }

    function detacher(j) { if (j.F.cable >= 0) { j.F.cable = -1; dit('cable', j.id, { a: null }); } }  /* il disparaît : son câble avec lui */
    function duTreuil(G, w) {
      var u = w._treuil, x = G[TRX], y = G[TRY] - 0.5, z = G[TRZ], i;
      if (!(G[F1] & TREUIL)) return null;
      u.x = w.x + x; u.y = w.y + G[TRY]; u.z = w.z + z; u.sens = G[TRS]; u.tendu = G[TRT] === 1; u.cable = G[TRL]; u.force = G[TRF]; u.longueur = sqrt(x * x + y * y + z * z);
      u.a = ''; if (G[TRQ] < MAX) for (i = 0; i < J.length; i++) if (J[i].p.casque === G[TRQ]) u.a = J[i].id;
      return u;
    }

    /* ==== se toucher, se tirer */

    /*
     * La machine de l’autre là où elle est maintenant (son dernier état, prolongé), et non là où on la montre de loin, un peu en arrière : c’est contre elle que l’on bute, et c’est elle que tient le
     * câble. d : de combien de secondes remonter ; la mienne en est restée à l’image d’avant, à une fraction de pas près (age) : à 8 km/h, cinq millisecondes d’erreur tendent le câble de 300 N de
     * trop. Rend son double, ou null : trop vieille nouvelle, ou à demi présent (vu, mais pas solide).
     */
    function age(v, h) { return env.h ? borne((h - env.h) / 1000 - max(0, nombre(v._s.K.h - v._s.reste, 0, 0.02, 0)), 0, 0.1) : 0; }
    function present(j, h, d, vu) {
      var F = j.F, C = j.C, A = F.n ? F.l[F.n - 1] : null, B, x, z, s = A ? max(0, (h - A[T]) / 1000) : 9, P, w, dt, a, u, k;
      if (j.id === E.moi || !F.vu || F.part || (F.fond < 0.5 || F.net || A[PLA] === 2) && !vu || s > PROLONGE + F.tard || !j.K || !j.K.F.gabarit) { if (C) C.la = false; return null; }
      if (!C) C = j.C = { F: new Flux(), w: forme({}), la: false, recu: 0, h: 0, he: 0, ht: 0, x: 0, z: 0, ox: 0, oz: 0, rx: 0, rz: 0, vx: 0, vz: 0, sx: 0, sz: 0, su: 0, sv: 0, tend: 0, vide: 0, ici: false, touche: false, nx: 0, nz: 0, choc: 0, lie: 0, qui: 0, roc: false, dans: false, q: f64(512), nq: 0, px: 0, pz: 0, ux: 0, uz: 0 };
      P = C.F.P; w = C.w;
      s -= d; prolonge(A, s, P); C.F.G.set(A);
      if ((env.a === j.id || env.par === j.id) && F.n > 1) {  /* au bout d’un câble, une machine enlisée se balance dans son trou : c’est sa vitesse moyenne qui compte, pas celle de l’instant */
        for (k = F.n - 2; k > 0 && A[T] - F.l[k][T] < 700; ) k--;
        B = F.l[k]; a = (A[T] - B[T]) / 1000; u = exp(-s / 0.1); k = (abs(A[X] - B[X]) + abs(A[Z] - B[Z])) / a; k = a < 3 ? borne(2 - 3 * k, 0, 1) : 0;  /* … tant qu’elle n’avance qu’au pas du treuil */
        if (k > 0) { dt = k * (A[VX] - (A[X] - B[X]) / a); P[0] -= dt * (s - 0.1 * (1 - u)); P[3] -= dt * (1 - u); dt = k * (A[VZ] - (A[Z] - B[Z]) / a); P[2] -= dt * (s - 0.1 * (1 - u)); P[5] -= dt * (1 - u); }
      }
      if (env.a !== j.id && env.par !== j.id && !(A[F2] & VOL) && !(A[F1] & POSE) && P[3] * P[3] + P[5] * P[5] > 0.01) { u = min(s, 0.5); k = DR ? 0 : P[11]; a = (A[AX] - k * A[VZ]) * u; x = P[3]; if (x * (x + a) < 0) a = -x; P[0] += a * (s - u / 2); P[3] += a; a = (A[AZ] + k * A[VX]) * u; x = P[5]; if (x * (x + a) < 0) a = -x; P[2] += a * (s - u / 2); P[5] += a; }  /* il freine, il accélère : il continue, sans repartir en arrière. Au bout d’un câble, non : c’est lui qui le tient, et un ressort ne se devine pas */
      dt = (h - C.h) / 1000; C.h = h;
      if (!C.la || !(dt >= 0 && dt < 0.2)) { C.la = true; C.ht = C.tend = C.ox = C.oz = dt = 0; ecarter(C); }
      a = (h - C.he) / 1000 - d; x = C.x + C.rx + (w.v.x + C.vx) * a; z = C.z + C.rz + (w.v.z + C.vz) * a; B = C.rx + C.vx * a; k = C.rz + C.vz * a; a = C.vx; u = C.vz; reculer(C, A, h - 1000 * d, A[FRE] > 0.4);
      if (dt && C.recu !== F.recu) { C.sx += B - C.rx; C.sz += k - C.rz; C.su += a - C.vx; C.sv += u - C.vz; C.ox += x - P[0] - C.rx; C.oz += z - P[2] - C.rz; if (C.ox * C.ox + C.oz * C.oz > 1) C.ox = C.oz = 0; }  /* une nouvelle le déplace un peu : pas de secousse */
      C.recu = F.recu; C.he = h - 1000 * d; C.x = P[0]; C.z = P[2]; C.px = P[3]; C.pz = P[5]; a = exp(-dt / (env.a === j.id || env.par === j.id ? 0.25 : 0.12)); C.ox *= a; C.oz *= a;
      w.id = j.kid; w.present = 1; remplir(C.F, j.K, w, dt, null, false, false);
      u = w.treuil = duTreuil(C.F.G, w);
      if (u && F.n > 1) { B = F.l[F.n - 2]; if (B[F1] & TREUIL && B[TRS] === A[TRS]) u.cable = max(0.3, A[TRL] + pente(B, A) * s); }  /* il s’enroule toujours : sa longueur de maintenant */
      return w;
    }
    function ecarter(C) { C.ici = C.touche = false; C.rx = C.rz = C.vx = C.vz = C.sx = C.sz = C.su = C.sv = C.lie = C.nq = C.choc = 0; C.vide = 1; C.roc = C.dans = false; }  /* hors de portée de choc */
    /*
     * Ce que je lui fais. Nos coups le poussent aussi, mais chez lui : ses nouvelles ne le diront que dans un à cinq dixièmes de seconde. D’ici là, son double les reçoit ici : ceux-là seuls qui sont partis
     * après sa dernière nouvelle (A) ; s’il freine, ses roues en mangent une part. a : ce que j’ai pris, moi (m/s²), le long de la normale. e : pour un choc, à deux dixièmes de seconde près : il ne l’a pas
     * senti au même instant. C’est donc sa vitesse qui le dit (ux, uz : celle d’avant le choc) : ce qu’elle a déjà pris n’est plus à prendre, sinon il reculerait deux fois.
     */
    function rendre(C, a, t, e) { var k = 4 * (C.nq++ & 127); if (C.nq === 1) { C.ux = C.px; C.uz = C.pz; } C.q[k] = t + e; C.q[k + 1] = -a * C.nx; C.q[k + 2] = -a * C.nz; C.q[k + 3] = e; }
    function reculer(C, A, h, frein) {
      var i = C.nq - 1, n = max(0, C.nq - 128), k, q = C.q, s, u = false, o = 0, t = A[T], x = 0, z = 0; C.rx = C.rz = C.vx = C.vz = 0;
      for (; i >= n; i--) if (q[k = 4 * (i & 127)] > t && q[k + 3]) { x += q[k + 1]; z += q[k + 2]; }
      s = x * x + z * z; x = s > 0 ? borne(1 - ((A[VX] - C.ux) * x + (A[VZ] - C.uz) * z) / s, 0, 1) : 1;  /* la part du choc que sa vitesse ne montre pas encore */
      for (i = C.nq - 1; i >= n; i--) if (q[k = 4 * (i & 127)] > t) { u = true; s = max(0, h - max(t, q[k] - q[k + 3])) / 1000; o = max(o, s); z = q[k + 3] ? x : 1; C.vx += z * q[k + 1]; C.vz += z * q[k + 2]; C.rx += z * q[k + 1] * s; C.rz += z * q[k + 2] * s; }
      if (!u) C.nq = 0;
      if (frein && u && (k = sqrt(C.vx * C.vx + C.vz * C.vz)) > 0) { s = 6 * o; n = s < k ? 1 - s / k : 0; C.vx *= n; C.vz *= n; n = s < k ? 1 - s / k / 2 : k / s / 2; C.rx *= n; C.rz *= n; }
    }
    /* un contact raide, sans rebond, plus raide si le coup est fort, plus vite défait si l’on est entré profond : ce qui sépare deux machines qui se chevauchent de e, et se rapprochent à s ; k : leur e à l’image d’après */
    function raide(e, s, k, dt) { var c = s > 0 ? 40 + 2.5 * s : 40 - 100 * borne(e - 0.05, 0, 0.15), a = max(0, (min(400 * k, 12 + 40 * max(0, k - 0.1)) + c * s) / (1 + c * dt)); return e < 0 ? a * k / (s * dt) : a; }
    /*
     * Avant pas(), une fois par image. Chaque téléphone ne pousse, ou ne tire, que sa machine ; l’autre fait sa moitié. Trois façons de se toucher, car une nouvelle a deux à quatre dixièmes de seconde,
     * et deux ressorts raides qui se répondent avec un tel retard se renvoient la balle de plus en plus fort :
     * - le choc : plus court que le retard, personne n’en saura rien avant qu’il soit fini. Chaque téléphone le calcule donc en entier, pour les deux, et trouve la même chose ;
     * - le rocher : l’autre est arrêté, et ses nouvelles le disent depuis que l’on se touche. On bute contre lui, il ne bouge pas ;
     * - l’attelage : on se pousse. Chacun annonce ce qui le pousse, lui, sans compter l’autre (elan) : les deux téléphones en tirent la même accélération de l’ensemble, et la force qu’il faut à chacun
     *   pour la suivre. Ce qui reste d’erreur est rattrapé, en douceur, par un seul : celui qui est poussé suit celui qui mène. Rien ne peut donc osciller.
     * Une machine freinée à l’arrêt, ou au frein de parc, ne sent qu’un vrai choc, ou une poussée capable de la faire glisser ; elle le dit (CTC), et l’autre bute contre elle comme contre un rocher.
     * mur : en pause, ou retenue, une fois arrêtée, rien ne la pousse ni ne la bouscule ; elle l’annonce d’avance (MUR). On ne l’emmène pas à l’eau pendant que son joueur a le dos tourné.
     */
    function toucher(v, mur) {
      var QP = GG.sim.quadPhysique, S = v && v._s, h, K = S && S.K, n = 0, i, k, j, C, w, s, x, z, dt, a, d, m = moi(), lui, tiens = false, A, e, f, tel, mene, pres = 0.3, pas1, fx = 0, fz = 0, my = 0, M, t, p, u;
      if (!QP || !K || !m) return 0;
      if (env.sx && S.jx === env.sx) { S.jx -= env.jx; S.jz -= env.jz; S.iy -= env.iy; S.dax -= env.dx; S.daz -= env.dz; } env.sx = 0;  /* pas() n’a pas suivi mon dernier appel (partie en pause) : ces poussées remplacent les autres, sans s’y ajouter */
      h = heure(); d = age(v, h); elan(v, env.gaz); env.mur = !!mur && v.v.x * v.v.x + v.v.z * v.v.z < 0.09; pas1 = env.h ? borne((h - env.h) / 1000, 0.004, 0.05) : 0.016; env.gaz = 0;
      if (env.a && !env.pend && !v.treuil) env.a = '';  /* lâché par la partie, ou cassé */
      for (i = 0; i < J.length; i++) {
        j = J[i]; if (j === m) continue;
        A = j.F.n ? j.F.l[j.F.n - 1] : null; lui = !!A && (A[F1] & TREUIL) > 0 && A[TRQ] === m.p.casque;
        if (j.lache) { if (A && !lui && A[T] > j.lache) j.lache = 0; else if (lui && h - j.lache > 1000) { j.lache = h; gesticuler('lache', j.id); } }  /* ma demande s’est perdue, avec le réseau : je la répète chaque seconde, jusqu’à ce qu’une nouvelle de lui montre son câble rentré */
        if (j.p.distance > 9 && !lui && env.a !== j.id) { if (j.C && j.C.ici) ecarter(j.C); continue; }
        w = present(j, h, d); C = j.C;
        if (env.a === j.id) {  /* je le tire. Sans nouvelles de lui, le câble pend ; il se retend à son retour */
          if (!w) { if (!env.pend) { env.pend = h; QP.decrocher(v); } else if (h - env.pend > 1000 * OUBLI) lacherCable(); }
          else if (env.pend) { env.pend = 0; if (!QP.accrocher(v, { vehicule: w })) lacherCable(); }
        } else if (lui && w && !j.lache && !v.treuil && (!env.par || env.par === j.id)) {  /* il me tire : le même câble, ici, et sa moitié de l’effort */
          if (env.par && v._s.tr) tiens = true; else if (!(h - j.essai < 250)) { j.essai = h; if (QP.accrocher(v, { vehicule: w, parLui: true })) { env.par = j.id; tiens = true; } }
        }
        if (!w) continue;
        dt = C.ht ? borne((h - C.ht) / 1000, 0, 0.2) : 0; C.ht = h; w.x += C.ox + C.rx; w.z += C.oz + C.rz;
        if (tiens && env.par === j.id) {  /* ce qui me tire, c’est ce que sent celui qui me tire : un centimètre d’écart entre nos calculs, et l’un y mettrait 300 N de plus */
          a = w.x - v.x; k = w.z - v.z; s = sqrt(a * a + k * k) || 1; C.tend = borne(C.tend + (w.treuil.force - v._s.tr.F) / 30000 * dt, -0.08, 0.08); w.x += C.tend * a / s; w.z += C.tend * k / s;
        } else C.tend = 0;
        if (j.p.distance > 9 || attendu(j.F, w)) { if (C.ici) ecarter(C); continue; }
        C.ici = true;
        approche(v, K, w, j.K); x = C.nx = AP[1]; z = C.nz = AP[2]; e = -AP[0]; s = (w.v.x + C.vx - v.v.x) * x + (w.v.z + C.vz - v.v.z) * z;  /* de combien on se chevauche ; à quelle vitesse il vient sur moi */
        C.touche = e > -0.08; if (C.touche) { n++; env.gaz = max(env.gaz, A[GAZ]); }
        if (e < -0.3 - max(0, s) * pas1 || abs(v.y - w.y) > 0.9) { C.lie = 0; continue; }
        a = v.x - w.x; k = v.z - w.z; C.dans = s < (C.dans ? 4 : 1) && (e > (C.dans ? 0.2 : C.lie ? 0.6 : 0.5) || a * a + k * k < 0.81 || C.roc && AP[5] > 0.1);  /* dans le même axe, les coins ne disent jamais plus de quarante centimètres */
        if (C.dans) {  /* l’un dans l’autre (posé là, ou une nouvelle bien tardive) : chacun s’écarte, sans hâte, à l’opposé de l’autre (arrêtées : un demi-mètre par seconde). Deux roues lèvent : on attend, elle se coucherait */
          C.lie = 0; C.roc = false; x = v.x - w.x; z = v.z - w.z; k = sqrt(x * x + z * z); if (k < 0.05) { x = m.p.casque < j.p.casque ? 1 : -1; z = 0; k = 1; }
          C.nx = x /= k; C.nz = z /= k; a = S.auSol < 3 ? 0 : borne(30 * (0.5 - ((v.v.x - w.v.x - C.vx) * x + (v.v.z - w.v.z - C.vz) * z) / 2), 0, 14); fx += a * x; fz += a * z; continue;
        }
        M = K.M + j.K.M; t = h - 1000 * d + 500 * pas1; if (s > 1.6 && e > -0.3) C.choc = h + 100;
        tel = (A[CTC] & 7) === m.p.casque ? A[CTC] >> 3 : 0; a = EL[0] * x + EL[1] * z; p = A[AX] * x + A[AZ] * z;  /* de quoi j’accélère sans lui ; ce qui le pousse, lui, vers moi */
        u = w.v.x + C.vx; k = w.v.z + C.vz; f = A[MUR] > 0 || A[T] > C.choc && ((A[F1] & POSE) > 0 || tel === 3) || A[FRE] > 0.4 && s < 1.6 && u * u + k * k < 0.09 && -K.M * a < 5 * j.K.M;  /* f : un rocher ; ou il freine, et je ne pèse pas assez pour le faire glisser */
        C.roc = env.mur || s < (C.roc ? 3 : 1.6) && (v.freins > 0.4 || S.parc) && v.v.x * v.v.x + v.v.z * v.v.z < 0.09 && j.K.M * p < 5 * K.M; if (C.roc) C.lie = C.qui = 0;
        if (-e < pres) { pres = -e; env.colle = h; env.ctc = j.p.casque | (C.roc ? 3 : C.lie ? 1 + C.qui : 0) << 3; }
        if (!C.roc && !f && e < (C.lie ? 0.8 : 0.2) && s < (C.lie ? 2.5 : 0.3) && !(A[F2] & VOL)) {  /* attelés */
          f = max(0, (K.M * a + j.K.M * p) / M - a);  /* ce qu’il m’en faut de plus, ou de moins, pour aller avec lui */
          k = ((v.v.x + w.v.x) * x + (v.v.z + w.v.z) * z) / 2; mene = tel - 1;  /* qui mène ? Celui qui avance vers l’autre ; et l’on s’y tient */
          if (!C.lie) C.qui = k < -0.2 ? 1 : k > 0.2 ? 0 : mene >= 0 ? 1 - mene : m.p.casque < j.p.casque ? 1 : 0;
          else if (k * (C.qui ? 1 : -1) > 0.5) C.qui = 1 - C.qui; else if (mene === C.qui && m.p.casque > j.p.casque) C.qui = 1 - mene;
          C.lie = 1; k = C.qui && mene === 0 ? 0 : borne((-e - 0.02) / 0.1, 0, 1); k = 1 - k * k * (3 - 2 * k); f *= k; rendre(C, f * K.M / j.K.M * pas1, t, 0);
          a = borne(f + (C.qui ? borne(15 * (e - 0.2), 0, 8) : k * borne(25 * e + 10 * s, -6, 6)), 0, 12);
        } else {
          C.lie = 0; e += borne(0.012 * (s - 2), 0, 0.15); k = e + max(0, s) * pas1; a = k > 0 ? raide(e, s, k, pas1) + (f ? max(0, -a) * borne(30 * e, 0, 1) : 0) : 0;  /* un rocher rend toute ma poussée */
          if (!f) { rendre(C, a * (C.roc ? 1 : K.M / M) * pas1, t, 200); a *= j.K.M / M; }
          if (C.roc) a = 0;
        }
        if (!(a > 0)) continue;
        e = v.v.x - w.v.x - C.vx; k = v.v.z - w.v.z - C.vz; s = e * x + k * z; e -= s * x; k -= s * z; s = sqrt(e * e + k * k); s = s > 0.001 ? min(0.25 * a, 4 * s) / s : 0;  /* on frotte un peu en glissant l’un le long de l’autre */
        x = a * x - s * e; z = a * z - s * k; fx += x; fz += z; my += 0.5 * ((AP[4] - S.gz) * x - (AP[3] - S.gx) * z);
        if (a > 1) { S.racX = AP[3]; S.racY = S.gy; S.racZ = AP[4]; }
      }
      if (env.a && !joueur(env.a)) { QP.decrocher(v); lacherCable(); }  /* il est parti pour de bon : le câble tombe */
      if (env.par && !tiens) { env.par = ''; if (!v.treuil) QP.decrocher(v); }
      if (fx || fz) donner(S, K, fx, fz, my, pas1);
      return n;
    }
    /* la poussée du moment, par la porte qu’a la physique pour ce qu’un autre tire au bout de son câble (jx, jz, iy : impulsions) ; inscrite parmi les chocs reçus, pour que son pilote n’en tombe pas */
    function donner(S, K, fx, fz, my, dt) {
      var e = exp(-dt / 0.07), k = sqrt(fx * fx + fz * fz) / 9.81;
      env.jx = K.M * fx * dt; env.jz = K.M * fz * dt; env.iy = K.M * my * dt; k > 0.8 && (S.bous = max(S.bous || 0, min(1, k - 0.8)));
      env.dx = fx * 0.07 * (1 - e) / e; env.dz = fz * 0.07 * (1 - e) / e; S.jx += env.jx; S.jz += env.jz; S.iy += env.iy; S.dax += env.dx; S.daz += env.dz; env.sx = S.jx;
    }
    function lacherCable() { env.a = ''; env.pend = 0; dit('cable', E.moi, { a: null }); }
    function accrocher(v, id) {  /* mon treuil va chercher la machine de id */
      var QP = GG.sim.quadPhysique, j = joueur(id), h = heure(), w = j && QP && v && v._s ? present(j, h, age(v, h)) : null;
      if (!w || !QP.accrocher(v, { vehicule: w })) return false;
      env.a = v.treuil ? j.id : ''; env.pend = 0; env.par = ''; return !!env.a;
    }
    function decrocher(v) {  /* l’un comme l’autre peut lâcher */
      var QP = GG.sim.quadPhysique, j = env.par ? joueur(env.par) : null;
      if (j) { j.lache = heure(); gesticuler('lache', j.id); }
      env.a = env.par = ''; env.pend = 0; if (QP && v && v._s) QP.decrocher(v);
    }

    /* ==== côté invité */

    function saluer() {  /* à chaque connexion, et tant que l’hôte se fait attendre */
      tHello = local(); if (!nHello++) tAppels = tHello;
      parler({ t: 'hello', jeu: 'quad', v: VERSION, name: fiche.n, jeton: jeton, page: page, f: fiche }); tFiche = tHello;
    }
    function donnerFiche() { if (admis) { tFiche = local(); ficheNeuve = false; parler({ t: 'moi', f: fiche }, PLAFOND - 4); } }
    function maFiche(douce) {  /* ma fiche a changé : à l’hôte de la lire */
      var j = moi(); fiche.m++;
      if (hote) { if (j) { appliquer(j, fiche, false); auSuivant(j, fiche); } return; }
      if (j) { j.p.pret = fiche.p === 1; j.p.charge = fiche.k / 100; j.p.vehicule = fiche.v; j.p.couleur = fiche.c; j.p.ou = fiche.d ? 'sortie' : 'salon'; }
      if (!minuteurs.fiche || ficheNeuve && !douce) { ficheNeuve = !!douce; arme('fiche', donnerFiche, douce ? 700 : max(30, tFiche + 100 - local())); }
    }

    function recuInvite(m) {
      var j, i, l;
      if (fini || !m || typeof m !== 'object') return;
      oreille(); if (m.t === 'adieu') { finir(texte(m.msg, 200) || 'La sortie est terminée.'); return; }
      if (m.t === 'bienvenue') {
        if (m.v !== VERSION) { finir(PHRASES.version); return; }
        if (!numero(m.i) || m.i === 'h') return;
        i = admis; admis = true; if (nHello > 1 && E.mot) etat(''); nHello = 0; E.moi = m.i; H.rafale = max(H.rafale, i ? 6 : 16);
        lisCliche(objet(m.s), true); if (!i) { if (E.etat === 'ouvre') E.etat = 'salon'; dit('pret', E.moi, E.code); }
        sonner(); return;
      }
      if (!admis) { if (m.t === 'siege' || m.t === 'lobby' || m.t === 'init' || m.t === 'err') finir(PHRASES.autre); return; }
      if (m.t === 'h') { i = entier(m.a, 1, 1e9, 0); if (i && i > H.p - 32 && i <= H.p && H.tp[i % 32]) { l = H.tp[i % 32]; H.tp[i % 32] = 0; if (nombre(m.b, 0, 1e15, 0)) echantillon(l, m.b); } enRetard(m.n); }
      else if (m.t === 'e') {
        enRetard(m.n); if (!Array.isArray(m.e)) return;
        for (i = 0; i + 1 < m.e.length && i < 48; i += 2) if (m.e[i] !== E.moi) { j = joueur(m.e[i]); if (j) recuEtat(j, m.e[i + 1], false); }
      }
      else if (m.t === 'salon') lisCliche(m, false);
      else if (m.t === 'dit') { i = entier(m.n, 1, 1e9, 0); if (i > dernierDit && possede(GESTES, m.g) && m.i !== E.moi && joueur(m.i)) { dernierDit = i; entendre(m.i, m.g, donneesSures(m.d)); } }
    }
    function enRetard(n) { if (entier(n, 0, 1e9, 0) > version && local() - tQuoi > 700) { tQuoi = local(); parler({ t: 'quoi' }, PLAFOND - 2); } }  /* un cliché nous a échappé : on le redemande */

    /* le cliché de l’hôte. On n’en prend que ce qui tient debout, et l’on en déduit ce qui est arrivé */
    function lisCliche(m, entree) {
      var n = entier(m.n, 0, 1e9, -1), avant = J, l = [], dits = [], i, k, x, j, p, y, tour0 = E.tour ? E.tour.id + E.tour.rang : '', vu, s, c = [], change = false, partez = false, ancien = {};
      if (n < 0 || !Array.isArray(m.j) || !entree && n <= version) return;
      version = n;
      for (i = 0; i < m.j.length && l.length < MAX; i++) {
        x = m.j[i]; if (!Array.isArray(x) || !numero(x[0])) continue;
        for (k = 0, vu = false; k < l.length; k++) if (l[k].id === x[0]) vu = true; if (vu) continue;
        for (k = 0, j = null; k < avant.length; k++) if (avant[k].id === x[0]) j = avant[k];
        if (!j) { j = nouveau(x[0]); if (!entree) dits.push('entre', j.id, 0); }
        p = j.p; k = entier(x[5], 0, 255, 0); p.moi = j.id === E.moi;
        y = texte(x[1], 14) || 'Pilote'; if (y !== p.nom) { p.nom = y; change = true; }
        p.casque = entier(x[4], 0, MAX - 1, 0);
        y = (k & 2) > 0; if (y !== p.la) { p.la = y; change = true; }
        y = (k & 8) > 0; if (y !== p.attendu) { p.attendu = y; change = true; }
        if (p.moi) { lue = entier(x[7], -1, 1e9, 0); p.pret = fiche.p === 1; p.charge = fiche.k / 100; p.vehicule = fiche.v; p.couleur = fiche.c; }
        else {
          y = machine(x[2], p.vehicule); if (y !== p.vehicule) { p.vehicule = y; change = true; } y = teinte(x[3], p.couleur); if (y !== p.couleur) { p.couleur = y; change = true; }
          y = (k & 1) > 0; if (y !== p.pret) { p.pret = y; change = true; } y = entier(x[6], 0, 100, 0) / 100; if (y !== p.charge) { p.charge = y; change = true; }
          y = k & 4 ? 'sortie' : 'salon'; if (y !== p.ou) { p.ou = y; change = true; }
        }
        l.push(j);
      }
      if (!l.length || l[0].id !== 'h') return;
      for (i = 0; i < avant.length; i++) if (l.indexOf(avant[i]) === -1) { detacher(avant[i]); dits.push('sort', avant[i].id, avant[i].p.nom); }
      if (l.length !== avant.length || dits.length) change = true; J = l; liste();
      if (!moi()) { if (local() - tHello > 2500) saluer(); }  /* il nous avait rayés : on se représente */
      if (reglagesLus(m.r)) dits.push('reglages', '', 0);
      s = entier(m.o, 0, 1e6, E.sortie); roule = possede(JEUX, m.g) ? m.g : null;
      if (s !== E.sortie) {
        partez = s > E.sortie && !(entree && !E.sortie && !fiche.o); E.sortie = s;  /* arrivé après coup, on n’a pas à partir : le salon montre qu’une sortie est ouverte */
        if (fiche.o !== s) { fiche.o = s; fiche.d = fiche.g = fiche.t = fiche.f = 0; fiche.a = null; if (E.etat === 'sortie') E.etat = 'salon'; if (moi()) moi().p.ou = 'salon'; maFiche(); }
        E.tour = null; E.depart = null;
      }
      y = m.d === null ? null : nombre(m.d, 0, 1e15, null); if (y !== null && H.n && y > heure() + 60000) y = null;
      if (y !== E.depart) { E.depart = y; change = true; feu(); }
      x = Array.isArray(m.u) && numero(m.u[0]) ? m.u : null; E.tour = x ? { id: x[0], rang: entier(x[1], 1, 99, 1), sur: entier(x[2], 1, 99, 1), puis: numero(x[3]) ? x[3] : '' } : null;
      if ((E.tour ? E.tour.id + E.tour.rang : '') !== tour0) dits.push('tour', E.tour ? E.tour.id : '', 0);
      for (i = 0; i < E.classement.length; i++) ancien[E.classement[i].id] = E.classement[i];
      for (i = 0; Array.isArray(m.c) && i < m.c.length && c.length < 2 * MAX; i++) {
        x = m.c[i]; if (!Array.isArray(x) || !numero(x[0])) continue;
        y = ancien[x[0]] || { id: x[0], nom: '', temps: 0, penalites: 0, portes: 0, etat: 'roule' }; k = ancien[x[0]] ? y.etat + y.portes + '/' + y.temps : ''; ancien[x[0]] = null; if (c.indexOf(y) !== -1) continue;
        n = y.portes; vu = y.etat; y.nom = texte(x[1], 14) || 'Pilote'; y.temps = nombre(x[2], 0, 36000, 0); y.penalites = nombre(x[3], 0, 36000, 0); y.portes = entier(x[4], 0, 500, 0); y.etat = ETATS[entier(x[5], 0, 2, 0)]; c.push(y);
        if (y.portes > n && y.etat === 'roule' && k && x[0] !== E.moi) dits.push('porte', x[0], { portes: y.portes, temps: y.temps });
        if (y.etat === 'arrive' && vu !== 'arrive' && !entree) dits.push('arrivee', x[0], { temps: y.temps, penalites: y.penalites });
        if (k !== y.etat + y.portes + '/' + y.temps || E.classement[c.length - 1] !== y) vu = 'neuf';
        if (vu === 'neuf') s = -1;
      }
      if (c.length !== E.classement.length) s = -1; E.classement.length = 0; for (i = 0; i < c.length; i++) E.classement.push(c[i]);
      if (entree) dernierDit = entier(m.k, 0, 1e9, 0);
      if (!entree && lue < fiche.m && local() - tFiche > 1000) donnerFiche();
      for (i = 0; i < dits.length; i += 3) dit(dits[i], dits[i + 1], dits[i] === 'entre' ? (joueur(dits[i + 1]) || { p: {} }).p.nom : dits[i] === 'reglages' ? E.reglages : dits[i] === 'tour' ? E.tour : dits[i + 2]);
      if (change) dit('joueurs', ''); if (s === -1) dit('classement', ''); if (partez) dit('partez', E.moi, E.sortie);
    }
    /* des réglages reçus, ou demandés par l’hôte ; vrai s’ils changent quelque chose */
    function reglagesLus(r) {
      var g = E.reglages, a = g.carte + g.heure + g.meteo + g.jeu + g.parcours + g.depart;
      r = objet(r); g.carte = mot(r.carte, '') || g.carte; g.heure = nombre(r.heure, 0, 24, g.heure); g.meteo = mot(r.meteo, '') || g.meteo; g.parcours = mot(r.parcours, g.parcours); g.depart = mot(r.depart, g.depart);
      if (possede(JEUX, r.jeu)) g.jeu = r.jeu;
      return a !== g.carte + g.heure + g.meteo + g.jeu + g.parcours + g.depart;
    }

    /* ==== la vie du salon */

    function feu() {  /* le feu, à l’heure commune : chacun le sien, au même instant */
      clearTimeout(minuteurs.feu); minuteurs.feu = 0; if (E.depart === null || !hote && !H.n) return;
      if (heure() - E.depart > 1500 && E.etat !== 'sortie') return;
      (function attend() { var d = E.depart - heure(); if (d > 3) arme('feu', attend, d > 60 ? min(d - 30, 1000) : d); else arme('feu', function () { if (E.depart !== null) dit('feu', '', E.depart); }, 0); })();
    }
    function battre() {  /* quatre fois par seconde : ce qui traîne */
      var i, j, l = local();
      if (l - tBat > 2000) { entendu = l; for (i = 1; i < J.length; i++) J[i].vu = l; }  /* c’est moi qui dormais : personne ne s’est tu */
      tBat = l; veiller(l);
      if (hote && lien && !lien.estOuvert()) tCoupe = l;
      if (sourd()) { for (i = 1; i < J.length; i++) { J[i].vu = l; if (!J[i].p.la) J[i].absent = l; } if (attendus) attendus = l; }  /* les délais des autres ne courent pas pendant que je suis coupé */
      else if (hote) {
        for (i = J.length - 1; i > 0; i--) {
          j = J[i]; if (!j.pair && l - j.absent > ABSENT[j.p.ou]) retirer(j);
          else if (j.pair && j.p.la && l - j.vu > VEILLE) { j.p.la = false; j.absent = l; change(); dit('joueurs', j.id); }  /* relié, mais muet : son téléphone dort. Sa place l’attend, la zone et la grille ne l’attendent pas sans fin */
        }
        grille();
        if (E.depart !== null && J[0].p.ou === 'salon' && l - J[0].absent > CEDE) abandonner(J[0]);  /* l’hôte a rechargé sa page et n’est pas revenu en piste : on ne l’attend pas sans fin ; en course, il repart quand il veut */
        if (E.tour && E.depart !== null) { j = joueur(E.tour.id); if (!j || !j.p.la && l - j.absent > CEDE || attendus && l - attendus > 12000) passer(true); }
      } else if (admis) {
        i = !(lien && lien.hoteAbsent || dort); if (i && lue < fiche.m && l - tFiche > 1500 && !minuteurs.fiche) donnerFiche();  /* pas encore lue ? On la redonne */
        if (J[0] && J[0].p.la !== i) { J[0].p.la = i; dit('joueurs', 'h'); }  /* le relais nous dit s’il a perdu l’hôte ; le silence, s’il dort */
      }
      else if (pairHote && lien && lien.estOuvert() && !lien.hoteAbsent && nHello && l - tHello > 3000) { if (l - tAppels > RAPPEL) { finir(PHRASES.muet); return; } if (nHello === 2) etat((texte(o.de, 14) || 'Votre guide') + ' n’a pas Crampons sous les yeux\u00a0: on l’attend…'); saluer(); }
      /* plus une image : en retard, sans doute. Au bout de deux secondes, on en est sûr : ma machine s’arrête chez les autres */
      if (E.etat === 'sortie' && env.n && monV) { env.vides = env.images === env.images0 ? env.vides + 1 : 0; if (env.vides > (env.pause ? 0 : 7)) emettre(monV, true); env.images0 = env.images; }
    }

    function finir(txt) {
      if (fini) return;
      cause = E.panne(); if (!hote && !admis) parler({ t: 'quitte' }, PLAFOND + 20);  /* l’hôte dormait : à son réveil, il lira mes bonjours, et tout de suite après, que je suis parti */
      E.etat = 'fini'; E.mot = txt; arreter(); dit('fin', E.moi, txt);
    }
    function arreter() {
      var k, l = lien;
      fini = true; clearInterval(minuteurs.bat); for (k in minuteurs) { if (k !== 'bat') clearTimeout(minuteurs[k]); minuteurs[k] = 0; }
      if (pairHote) { pairHote.onMessage = pairHote.onOpen = pairHote.onClose = null; pairHote = null; }
      for (k = 0; k < J.length; k++) if (J[k].pair) { J[k].pair.onMessage = J[k].pair.onClose = null; J[k].pair.joueur = null; J[k].pair = null; }
      lien = null; if (l) l.close();
    }

    /* ==== ce que l’on demande à E */

    E.heure = heure; E.envoyer = envoyer; E.pause = pauser; E.lire = lire; E.toucher = toucher; E.accrocher = accrocher; E.decrocher = decrocher;
    E.regarder = function (id) { vue = id || null; };
    E.terrain = function (S) { sol = S && S.sonde ? S : null; if (!sol) monV = null; if (!sol) vue = null; };  /* rendu : le salon ne retient ni le sol ni la machine de la sortie passée */
    /* la phrase du moment, en un mot : '' (tout va bien) | 'moi' (ma connexion) | 'hote' (la sienne) | 'veille' (son téléphone dort) | 'doute' (on vérifie). Une fois la sortie finie : ce qui l’a finie */
    E.panne = function () { var m = E.mot; return fini ? cause : !m ? '' : /^L’hôte a perdu/.test(m) ? 'hote' : m === tait ? (dort ? 'veille' : 'doute') : /^(Reconnexion|Connexion)/.test(m) ? 'moi' : ''; };
    E.sur = function (f) { ecoutes.push(f); return function () { var i = ecoutes.indexOf(f); if (i !== -1) ecoutes.splice(i, 1); }; };
    E.regler = function (r) { if (!hote || fini) return false; if (reglagesLus(r)) { change(); dit('reglages', 'h', E.reglages); } return true; };
    E.presenter = function (m) {
      m = objet(m); var n = texte(m.nom, 14) || fiche.n, v = machine(m.vehicule, fiche.v), c = teinte(m.couleur, fiche.c);
      if (n !== fiche.n || v !== fiche.v || c !== fiche.c) { fiche.n = n; fiche.v = v; fiche.c = c; maFiche(); }
    };
    E.pret = function (oui, charge) {
      var p = oui ? 1 : 0, k = floor(100 * nombre(charge, 0, 1, fiche.k / 100)), d = p === fiche.p && (k > 0 && k < 100) === (fiche.k > 0 && fiche.k < 100);
      if (p !== fiche.p || k !== fiche.k) { fiche.p = p; fiche.k = k; maFiche(d); }
    };
    E.partir = function () {
      var i, p;
      if (!hote || fini || E.etat === 'ouvre') return false;
      E.sortie++; roule = E.reglages.jeu; E.depart = null; E.tour = null; E.classement.length = 0; premier = 0; portesSur = 0; ordre = []; attendus = 0; clearTimeout(minuteurs.feu); minuteurs.feu = 0; E.etat = 'salon'; env.n = 0;
      fiche.o = E.sortie; fiche.d = fiche.g = fiche.t = fiche.f = 0; fiche.a = null;
      for (i = 0; i < J.length; i++) { p = J[i].p; p.ou = 'salon'; p.attendu = roule !== 'balade' && p.la && (p.pret || p.hote); J[i].bouge = J[i].bx = J[i].bz = J[i].h = 0; oublier(J[i].F); }
      sale = true; publier(); dit('joueurs', ''); dit('partez', E.moi, E.sortie);
      return true;
    };
    E.place = function (portes, laquelle) {
      if (fini || !E.sortie || E.etat === 'ouvre' || laquelle !== undefined && laquelle !== E.sortie) return false;  /* ma 3D chargeait encore quand l’hôte a ouvert une autre sortie */
      if (E.etat === 'sortie' && fiche.d) return true;
      E.etat = 'sortie'; env.n = 0; env.h = 0; env.loin = false; env.saut = env.saut + 64 & SAUT; env.a = env.par = ''; env.pend = 0; fiche.o = E.sortie; fiche.d = 1;
      if (hote) portesSur = entier(portes, 0, 500, 0);  /* combien de portes compte le parcours : nul n’arrivera sans les avoir passées */
      maFiche(); if (!hote) { clearTimeout(minuteurs.fiche); minuteurs.fiche = 0; donnerFiche(); }  /* avant mon premier état : l’hôte n’écoute que ceux qui sont dehors */
      if (E.depart !== null) feu();
      return true;
    };
    E.revenir = function () { monV = sol = vue = null; if (fini || E.etat === 'ouvre') return; E.etat = 'salon'; env.n = 0; env.a = env.par = ''; if (fiche.d || fiche.p) { fiche.d = fiche.p = 0; maFiche(); } };
    E.suivant = function (plusTard) {
      if (fini || !E.tour) return false;
      if (E.tour.id === E.moi) { fiche.f = E.tour.rang + (plusTard ? 100 : 0); maFiche(); return true; }
      if (hote) { passer(plusTard); return true; }  /* l’arbitre peut faire avancer la zone */
      return false;
    };
    E.dire = function (genre, d) {
      var l, i, x = objet(d);
      if (fini) return false;
      if (genre === 'cable') { i = d && typeof d === 'object' ? d.a : d; env.a = i && joueur(String(i)) ? String(i) : ''; env.pend = 0; return true; }  /* accroché sans E.accrocher : au moins, on le dit */
      if (genre === 'porte') { l = typeof d === 'number' ? d : nombre(x.portes, 0, 500, nombre(x.n, 0, 500, fiche.g + 1)); l = entier(l, 0, 500, 0); if (E.etat !== 'sortie' || l <= fiche.g) return false; fiche.g = l; fiche.t = nombre(x.temps, 0, 36000, E.depart === null ? 0 : max(0, (heure() - E.depart) / 1000)); maFiche(); return true; }
      if (genre === 'arrivee') {
        l = nombre(x.temps, 0, 36000, -1); i = nombre(x.penalites, 0, 36000, 0); if (E.etat !== 'sortie' || fiche.a || E.depart === null) return false;
        if (l < 0) l = (heure() - E.depart) / 1000 + i;
        fiche.a = [round(l * 100) / 100, round(i * 100) / 100, round(heure())]; maFiche(); return true;
      }
      return (genre === 'geste' || genre === 'klaxon') && gesticuler(genre, d);
    };
    function gesticuler(genre, d) {  /* huit en moins de deux secondes, pas davantage */
      var l = local(), i = nDits % 8;
      if (nDits > 7 && l - tDits[i] < 1700) return false; tDits[i] = l; nDits++;
      if (hote) { geste('h', genre, d); return true; }
      return admis && parler({ t: 'dit', n: ditN++, g: genre, d: donneesSures(d) }, PLAFOND - 40);
    }
    /* un geste reçu ; « lache » : celui que je tire veut que je le lâche ; c’est fait, et on le dit */
    function entendre(id, g, d) { if (g !== 'lache') dit(g, id, d); else if (d === E.moi && env.a === id) { if (monV && monV.treuil && GG.sim.quadPhysique) GG.sim.quadPhysique.decrocher(monV); lacherCable(); dit('lache', id, null); } }
    E.souvenir = function () {
      var s = { v: VERSION, role: E.role, code: E.code, cle: cle, jeton: jeton, moi: E.moi, sortie: E.sortie, m: fiche.m, o: fiche.o, f: { g: fiche.g, t: fiche.t, a: fiche.a, f: fiche.f } }, i, j;
      if (hote) {
        s.version = version; s.suivantJ = suivantJ; s.reglages = E.reglages; s.heure = heure(); s.date = Date.now(); s.depart = E.depart; s.roule = roule; s.ordre = ordre; s.tour = E.tour; s.tTour = tTour; s.dits = dernierDit; s.sur = portesSur; s.classement = E.classement; s.j = [];
        for (i = 1; i < J.length; i++) { j = J[i]; s.j.push([j.id, j.jeton, j.p.nom, j.p.vehicule, j.p.couleur, j.p.casque, j.p.ou, j.m]); }
      }
      return JSON.parse(JSON.stringify(s));
    };
    E.quitter = function () {
      if (E.etat === 'fini' && fini && !lien) { ecoutes = []; return; }
      if (hote) diffuser({ t: 'adieu', msg: (fiche.n || 'L’hôte') + ' a fermé la sortie.' }, PLAFOND + 20); else parler({ t: 'quitte' }, PLAFOND + 20);
      E.etat = 'fini'; ecoutes = []; arreter();
    };
    E._mesures = function () { return { messages: compteur.messages, etats: compteur.etats, octets: compteur.octets, tranche: dansTranche(), ecart: H.ec, but: H.but, aller: H.aller, n: H.n, minuteurs: minuteurs, joueurs: J }; };

    /* ---- on ouvre */
    fiche.n = texte(o.nom, 14) || 'Pilote'; fiche.v = machine(o.vehicule, fiche.v); fiche.c = teinte(o.couleur, fiche.c);
    if (sv.f && fiche.o === E.sortie) { fiche.g = sv.f.g; fiche.t = sv.f.t; fiche.a = sv.f.a; fiche.f = sv.f.f; }
    if (hote) {
      J.push(nouveau('h')); J[0].jeton = jeton; J[0].absent = local(); roule = sv.roule || null; ordre = sv.ordre || []; E.tour = sv.tour || null; tTour = sv.tTour || 0; dernierDit = sv.dits || 0; if (sv.classement) E.classement = sv.classement;
      if (sv.j) sv.j.forEach(function (x) { var j = nouveau(x.id); j.jeton = x.jeton; j.voulu = j.p.nom = x.nom; j.p.vehicule = x.vehicule; j.p.couleur = x.couleur; j.p.casque = x.casque; j.p.ou = x.ou; j.m = x.m; j.p.la = false; j.absent = local(); j.confirme = true; jetons[x.jeton] = x.id; J.push(j); });
      liste(); fiche.m++; appliquer(J[0], fiche, true); clearTimeout(minuteurs.cliche); minuteurs.cliche = 0;
    }
    var opts = {
      cle: cle,
      onPret: function (code) { if (fini) return; E.code = code; if (!hote) return; E.etat = E.etat === 'ouvre' ? 'salon' : E.etat; sale = true; publier(); dit('pret', 'h', code); feu(); },
      onRetour: function () { if (fini) return; if (hote) { sale = true; publier(); } else H.rafale = max(H.rafale, 4); },
      onPair: function (pair) {
        if (fini) return;
        if (!hote) { pairHote = pair; pair.onOpen = saluer; pair.onMessage = recuInvite; return; }
        pair.onMessage = function (m) { recuHote(pair, m); };
        pair.onClose = function () { var j = pair.joueur; pair.joueur = null; if (fini || !j || j.pair !== pair) return; j.pair = null; if (j.p.la) j.absent = local(); j.p.la = false; if (!j.confirme && j.p.ou === 'salon') { retirer(j); return; } change(); dit('joueurs', j.id); grille(); };
      },
      onErreur: function (txt, definitif) { if (definitif) finir(texte(txt, 200)); else { E.mot = texte(txt, 200); dit('etat', E.moi, E.mot); } },
      onEtat: function (txt) { txt = texte(txt, 200); if (fini || txt === E.mot) return; E.mot = txt; dit('etat', E.moi, txt); }
    };
    if (sv.code) opts.code = sv.code; if (!hote) { opts.code = E.code; opts.reprise = !!sv.code; }
    lien = hote ? R.heberger(opts) : R.rejoindre(opts);
    if (fini) { if (lien) lien.close(); lien = null; } else minuteurs.bat = setInterval(battre, 250);
    return E;
  }

  /* une place gardée dans le téléphone : elle peut dater d’une autre version, ou être abîmée */
  function lisSouvenir(s, role) {
    var r = {}, c = typeof (s = objet(s)).code === 'string' && /^[A-Z0-9]{4,8}$/.test(s.code) ? s.code : '', f, i, x;
    if (!c || s.v !== VERSION || s.role !== role || !secret(s.cle) || !secret(s.jeton)) return r;
    r.code = c; r.cle = s.cle; r.jeton = s.jeton; r.moi = numero(s.moi) ? s.moi : ''; r.sortie = entier(s.sortie, 0, 1e6, 0); r.m = entier(s.m, 0, 1e9, 0); r.o = entier(s.o, 0, 1e6, 0);
    f = objet(s.f); r.f = { g: entier(f.g, 0, 500, 0), t: nombre(f.t, 0, 36000, 0), f: entier(f.f, 0, 199, 0), a: Array.isArray(f.a) ? [nombre(f.a[0], 0, 36000, 0), nombre(f.a[1], 0, 36000, 0), nombre(f.a[2], 0, 1e15, 0)] : null };
    if (role !== 'h') return r;
    r.version = entier(s.version, 0, 1e9, 0) + 1; r.suivantJ = entier(s.suivantJ, 1, 9999, 1); r.heure = nombre(s.heure, 0, 1e15, 0); r.date = nombre(s.date, 0, 1e15, 0); r.depart = nombre(s.depart, 0, 1e15, null); r.tTour = nombre(s.tTour, 0, 1e15, 0); r.dits = entier(s.dits, 0, 1e9, 0); r.sur = entier(s.sur, 0, 500, 0);
    r.roule = possede(JEUX, s.roule) ? s.roule : null; r.ordre = Array.isArray(s.ordre) ? s.ordre.filter(numero).slice(0, 99) : [];
    x = objet(s.tour); r.tour = numero(x.id) ? { id: x.id, rang: entier(x.rang, 1, 99, 1), sur: entier(x.sur, 1, 99, 1), puis: '' } : null;
    x = objet(s.reglages); r.reglages = { carte: mot(x.carte, '') || 'barnabe', heure: nombre(x.heure, 0, 24, 8.5), meteo: mot(x.meteo, '') || 'beau', jeu: x.jeu === 'course' || x.jeu === 'zone' ? x.jeu : 'balade', parcours: mot(x.parcours, ''), depart: mot(x.depart, '') };
    r.classement = []; r.j = [];
    for (i = 0; Array.isArray(s.classement) && i < min(12, s.classement.length); i++) { x = objet(s.classement[i]); if (numero(x.id)) r.classement.push({ id: x.id, nom: texte(x.nom, 14), temps: nombre(x.temps, 0, 36000, 0), penalites: nombre(x.penalites, 0, 36000, 0), portes: entier(x.portes, 0, 500, 0), etat: ETATS.indexOf(x.etat) === -1 ? 'roule' : x.etat }); }
    for (i = 0; Array.isArray(s.j) && i < s.j.length && r.j.length < MAX - 1; i++) { x = s.j[i]; if (Array.isArray(x) && numero(x[0]) && x[0] !== 'h' && secret(x[1])) r.j.push({ id: x[0], jeton: x[1], nom: texte(x[2], 14) || 'Pilote', vehicule: machine(x[3], 'sanglier'), couleur: teinte(x[4], '#d8662c'), casque: entier(x[5], 0, MAX - 1, 0), ou: x[6] === 'sortie' ? 'sortie' : 'salon', m: entier(x[7], 0, 1e9, 0) }); }
    return r;
  }

  GG.sim.quadEnsemble = { creer: creer, mots: mots, MAX: MAX, VERSION: VERSION, _etat: { N: NB, verite: verite, ecrire: ecrire, lireOctets: lireOctets, versTexte: versTexte, versOctets: versOctets, prolonge: prolonge, Flux: Flux, ranger: ranger, avancer: avancer, cotes: cotes, forme: forme } };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.quadEnsemble;
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : globalThis);
