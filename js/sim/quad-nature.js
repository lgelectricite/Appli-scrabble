/*
 * GGgames — Crampons (quads et buggys) : arbres, buissons, herbe, roches et obstacles, posés sur le terrain laser.
 * Cahier : docs/JEU-QUAD.md, § 6.4. Fabriqué avec quad-decor.js (monde.quad : relief, photo, lumière) et quad-fenetre.js (sol fin).
 *
 *   GG.sim.quadNature.creer({THREE, renderer, scene, monde, sol, paquets, habiller, qualite, fenetre:W, x, z, progres}) → Promise<n>
 *        à créer après quadDecor.creer, dont elle prend la lumière, les matières et la fenêtre fine (D.fenetre) ; puis D.nature = n
 *        x, z : d’où l’on part (facultatif) : les carreaux les plus proches sont prêts avant que la promesse ne soit tenue
 *   n.preparer(x, z) → Promise     tout ce qui est proche de ce point, d’un coup : derrière une image de chargement, avant une reprise plus loin
 *   n.maj(dt, camera, sujet)       à chaque image, avant D.maj ; sujet {x, y, z} : le véhicule
 *   n.pousser(x, z, r, force)      une roue passe : l’herbe s’y couche ; un buisson se couche tout entier, ou s’écarte (force 0..1)
 *   n.ombres(x, z, demi)           appelé par le décor avant qu’il ne refasse la carte d’ombres proche : qui projette, et à quel niveau
 *   n.stats() → {appels, triangles, serre, detail, plantes, imposteurs, hauts, omis, roches, herbe, ombres, attente, echelle, ms, mo, detailMo…}      n.detruire()
 *        omis : portraits lointains laissés de côté, faute de place dans la liste ; attente : carreaux du sol encore à lire ; mo : mémoire de la carte graphique, en Mo
 *   GG.sim.quadNature.NIVEAUX      portées et budgets par qualité
 *   GG.sim.quadNature.formes(tampon de nature/roches.bin)      les empreintes que quadSol.creer attend dans ses options
 *   Les obstacles (S.objets) sont relus dès que le tableau change ; posés avant quadDecor.creer, ils gardent la photo du bois ; après, leur bois est dessiné, sans photo.
 *
 * Idées directrices :
 *   — UN APPEL POUR TOUT UN PEUPLE. Les plantes du pays (29 à 39 variantes sur 48), à trois niveaux chacune, tiennent dans une texture. Un dessin est une suite de paquets de 96 (ou 24)
 *     triangles ; chaque paquet dit quelle plante, quel morceau de quelle maille : le nuanceur de sommets va lire le reste. Deux appels suffisent, du plus proche au plus lointain ;
 *   — la liste des paquets se refait à chaque image (ce que voit la caméra, au niveau que demande la distance). Chaque plante garde son niveau en mémoire : passé un seuil, le nouveau
 *     niveau monte en 0,15 s devant l’ancien encore entier, puis l’ancien s’efface en 0,15 s. Au repos, aucun fondu nulle part ;
 *   — rien ne se colle à l’objectif : à moins d’un mètre de l’œil, et entre l’œil et le véhicule, les feuillages s’ouvrent, rameau après rameau. Les troncs, qui arrêtent, restent ;
 *   — des images SERRÉES AU CHARGEMENT (ETC2 et EAC, que tout téléphone sait lire), ici même, à partir des WebP livrés : quatre fois moins de mémoire, rien de plus à télécharger. Là où le
 *     navigateur ne les prend pas, les mêmes images en clair. Leurs réductions sont affinées (voir « reduire ») : de loin, des aiguilles restent des aiguilles ;
 *   — PASSÉ DIX MÈTRES, un houppier est fait de GRAPPES : des bouts de branche entiers, photographiés à leur vraie taille (dix à cent pinceaux d’aiguilles, quinze rameaux de chêne), sur des
 *     plaques qui se tournent vers l’œil, et vers le soleil dans la carte d’ombres. Une feuille n’est donc jamais plus grande que nature, un pin de 14 m tient en 300 triangles, et l’image
 *     garde, jusque dans ses réductions, la part de ciel qui passe entre les aiguilles (voir « grouper », G_GRAPPE et « reduire ») ;
 *   — AU LOIN, deux triangles par arbre : quatre portraits de côté de chaque plante, qui en font huit en miroir, et un d’en haut pour les vues plongeantes, pris au chargement par la carte
 *     graphique sur le niveau à grappes (couleur ; normale, ciel vu, transparence), éclairés par le même nuanceur que les feuilles. Passé 60 % de la portée, un arbre sur deux se retire et l’autre s’élargit. Ensuite le décor prend
 *     le relais (monde.quad.couvert) ;
 *   — CHAQUE PAYS A SES PLANTES : le sol donne l’essence et la taille ; la variante se tire au sort selon le massif, l’altitude et la taille (voir PAYS) ;
 *   — les plantes et les roches viennent du sol (S.plantesDe, S.rochesDe) par carreaux de 32 m, un peu à chaque image. Au loin, seulement les arbres (S.troncs), dix fois plus vite lus ;
 *     le cap et la teinte d’un arbre se tirent de sa place : les mêmes de près et de loin ;
 *   — L’HERBE ne coûte rien au processeur : chaque touffe est un point d’une grille fixe du monde, que la carte graphique plante elle-même (hauteur, nature et tassement lus dans la fenêtre
 *     fine, teinte dans la photo) et habille des touffes de l’image des plantes. Une petite carte, faite ici, interdit la piste et l’eau ;
 *   — un gouverneur tient le budget de triangles : trop d’arbres, et les distances des niveaux raccourcissent doucement ;
 *   — les ombres sont d’autres mailles, réservées à la carte d’ombres proche, à un niveau plus grossier : on ne les voit jamais. Hors de cette carte, une ombre douce au pied
 *     des buissons ; les arbres lointains ont la leur dans la lumière du décor. Celle du véhicule (uFine) tombe aussi sur l’herbe, les roches et les planches ;
 *   — ce qui touche le sol en prend la couleur : terre au pied des roches et des obstacles, mousse au nord et au frais, et rien ne flotte dans une pente ;
 *   — AU-DELÀ DU CARRÉ, où le décor continue le terrain en miroir (voir creerOurlet, quad-decor.js), chaque carreau prend les plantes et les roches de celui qui lui fait face, posées sur le sol que l’on voit :
 *     la forêt ne s’arrête plus au bord de la carte ;
 *   — rien n’est créé en roulant ; detruire() rend tout.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  /* ================================================================== 1. réglages */
  /*
   * arbres, buissons, herbes : portée (m) des trois familles de plantes ; roches : la leur ; ech : multiplie les distances où l’on change de niveau ;
   * budget : triangles de toute la nature, ombres non comprises ; pages : de 32 plantes ; tuile : hauteur du portrait d’un arbre de 12,5 m, atlas : l’image qui les tient tous ; lointains : portraits dessinés au plus ; gazon : portée de l’herbe semée par la carte graphique, pres : son premier cercle
   */
  var NIVEAUX = {
    eco: { arbres: 340, buissons: 75, herbes: 24, roches: 85, ech: 0.70, budget: 38500, pages: 1280, tuile: 132, atlas: [1024, 1024], gazon: 22, pres: 7, lointains: 7000 },
    normale: { arbres: 540, buissons: 130, herbes: 32, roches: 125, ech: 0.90, budget: 72500, pages: 2304, tuile: 132, atlas: [1024, 1024], gazon: 32, pres: 10, lointains: 12000 },
    haute: { arbres: 700, buissons: 170, herbes: 40, roches: 150, ech: 1.05, budget: 77500, pages: 3328, tuile: 150, atlas: [1024, 1024], gazon: 40, pres: 12, lointains: 16000 }
  };
  var CARREAU = 32, GRILLE = 64;                               /* m ; carreaux gardés en tore : 64 × 64 */
  var PETIT = 24, GROS = 96;                                   /* triangles par paquet */
  var CRANS = 72, RECUL = 540;                                 /* une place se range sur 18 bits : 72 crans au mètre (14 mm), comptés depuis 540 m avant le coin du carré, jusqu’à 540 m après l’autre bord */
  var PAGE = 32;                                               /* plantes par page de la texture */
  var RENTRE = 0.14;                                           /* au bout de sa portée, sur cette part de la distance, une plante rentre sous terre */
  var FONDU = 0.30;                                            /* s : un changement de niveau */
  var CLAIRSEME = 0.60, MAJEURS = 0.55, ELARGI = 1.35;         /* passé cette part de la portée, il ne reste que cette part des arbres, élargis d’autant */
  var GRAIN_G = 0.02;                                          /* m : le pas des tailles de grappe (six bits) */
  var PARTS_G = [0.48, 0.36];                                  /* niveaux moyen et lointain : surface de grappes pour une surface de rameaux */
  var ETENDUE = 5;                                             /* les mailles sont rangées à la hauteur 1, dans une boîte de ±2,5 */
  /* fins des niveaux proche, moyen et lointain, × √hauteur : arbres, buissons, herbes */
  var SEUILS = [[2.7, 15, 27], [5.0, 17, 27], [8.5, 21, 60]];
  /* roches : fins des niveaux, × leur plus grand côté ; en deçà de six points d’écran, elles se fondent dans le sol */
  var SEUILS_R = [5.5, 17, 95];
  /* touffes d’herbe selon la nature du sol : part du terrain couverte (jamais la roche, la dalle, le goudron ni le bois) ; et taille */
  var GAZON = [0, 0, 0.12, 0.10, 0.08, 0.12, 0.48, 0.92, 0.34, 0.12, 0, 0, 0, 0.10], TAILLE_G = [1, 1, 0.8, 0.7, 0.8, 0.8, 0.90, 1.0, 0.85, 0.8, 1, 1, 1, 0.6];
  var RAD = Math.PI / 180;
  var PENTE = [2.2, 1.15, 1];                                  /* de loin, pente de l’opacité : larges feuilles ; herbes ; grappes et aiguilles (1 : leur vraie part de ciel). La même pour préparer les réductions et pour les lire */
  var PENTE_P = 1.2;                                           /* celle des portraits */
  var NET = [1.7, 0.6], NET_P = [0.6, 0.6], NET_A = [0.45, 0.8, 0.5];      /* relief rendu aux réductions, opacité et couleur : rameaux ; portraits ; grappes et aiguilles (et leur grain) */
  var MELANGE = '0.45';                                         /* part des feuilles d’un portrait tournées en tous sens */
  var BOIS_ARBUSTE = [0.46, 0.51, 0.55];                       /* sous son feuillage, le bois d’un arbuste est sombre et brun : sa part de l’écorce claire qu’il emprunte aux arbres ; ses tiges peintes aussi (brunir) */
  var ETAGES = 5;                                              /* de près, l’ombre du contact d’un buisson se dessine en autant de couches, l’une au-dessus de l’autre : sur les tiges, elle s’éteint en montant */
  /*
   * Clarté de chaque plante au loin : ce qu’il faut à son niveau moyen, à son niveau lointain, à son portrait de côté, à celui d’en haut, pour qu’elle reste aussi claire que de près, qu’elle ait
   * le soleil dans le dos, de côté ou de face. Mesuré plante par plante, sur fond uni, en lumière linéaire et en plein soleil : de proche à moyen sous la carte d’ombres proche, comme en jeu ; au-delà
   * sans elle (sans cela, un arbre qui change de finesse fonce ou pâlit d’un tiers en 0,3 s).
   */
  var CLARTES = {
    'pin sylvestre': [1.01, 0.93, 0.82, 0.86], 'jeune pin': [0.83, 0.84, 0.73, 0.71], 'pin d’Alep': [0.93, 0.90, 0.74, 0.78], 'semis de pin': [0.99, 1.03, 0.89, 0.89],
    'pin maritime': [1.01, 0.97, 0.81, 0.89], 'pin parasol': [0.98, 0.91, 0.72, 0.80], 'jeune pin maritime': [0.80, 0.82, 0.72, 0.67], 'chêne vert': [1.01, 1.07, 0.90, 0.89],
    'chêne vert en cépée': [1.02, 1.02, 0.96, 0.91], 'grand chêne vert': [1.09, 1.11, 0.95, 0.94], 'chêne-liège': [1.01, 1.02, 0.90, 0.88], 'chêne blanc': [1.08, 1.09, 0.95, 0.91],
    'grand chêne blanc': [1.21, 1.21, 1.01, 1.02], 'jeune chêne blanc': [1.02, 1.01, 0.92, 0.90], 'rejet de chêne blanc': [1.27, 1.24, 1.18, 1.18], 'olivier': [1.04, 1.03, 0.98, 0.91],
    'cyprès': [0.97, 0.97, 0.96, 1.08], 'peuplier': [1.11, 1.10, 0.89, 0.98], 'saule': [1.04, 1.04, 0.90, 0.92], 'jeune peuplier': [0.96, 0.92, 0.89, 0.86],
    'saule drapé': [1.14, 1.16, 1.25, 1.25], 'arbousier': [1.08, 1.13, 0.97, 0.97], 'bruyère arborescente': [1.00, 0.87, 0.99, 0.99], 'bruyère élancée': [0.94, 0.85, 0.97, 0.97],
    'bruyère basse': [1.00, 0.76, 0.94, 0.94], 'lentisque': [1.08, 1.16, 1.10, 1.10], 'ciste de Montpellier': [1.20, 1.26, 1.24, 1.24], 'romarin': [1.01, 1.00, 1.03, 1.03],
    'ciste cotonneux': [1.06, 1.09, 1.05, 1.05], 'lavande': [1.07, 0.96, 1.13, 1.13], 'thym': [1.13, 1.07, 1.15, 1.15], 'genêt d’Espagne': [0.86, 0.83, 1.02, 1.02],
    'jeune genêt': [0.99, 0.81, 1.03, 1.03], 'vieux genêt': [0.87, 0.71, 0.92, 0.92], 'genêt cendré': [0.90, 0.81, 1.06, 1.06], 'buis': [1.33, 1.39, 1.28, 1.28],
    'buis en coussin': [1.33, 1.38, 1.38, 1.38], 'buis en colonne': [1.16, 1.13, 1.09, 1.09], 'buis clair': [1.25, 1.27, 1.28, 1.28], 'genévrier': [1.03, 1.09, 1.01, 1.01],
    'roseau': [1.12, 1.06, 1.26, 1.26], 'petit pin sylvestre': [0.97, 0.93, 0.77, 0.81], 'pin maritime penché': [0.95, 0.92, 0.71, 0.75], 'pin maritime clair': [0.88, 0.84, 0.69, 0.76],
    'perche de pin maritime': [0.84, 0.80, 0.71, 0.70]
  };
  /*
   * Qui pousse où. Par massif et par essence : le poids de chaque variante (absente : 0 ; pas de table : toutes à égalité). Une même essence du sol peut ainsi prendre la plante d’à côté :
   * les rejets de chêne vert ont le port du lentisque, le maquis du mont Barnabé est de buis et de genévriers. haut : l’altitude au-dessus de laquelle seulement on la trouve.
   */
  var PAYS = {
    esterel: {
      1: { 'pin d’Alep': 0.80, 'semis de pin': 1 }, 2: { 'pin maritime': 0.60, 'pin maritime penché': 0.60, 'pin maritime clair': 0.70, 'perche de pin maritime': 0.45, 'jeune pin maritime': 0.45, 'pin parasol': 0.07, 'semis de pin': 0.6 },
      3: { 'chêne vert': 0.28, 'chêne vert en cépée': 0.30, 'grand chêne vert': 0.12, 'chêne-liège': 0.30, 'lentisque': 0.6 }, 7: { 'peuplier': 0.3, 'jeune peuplier': 0.3, 'saule': 0.5, 'saule drapé': 0.8 },
      8: { 'arbousier': 0.40, 'bruyère arborescente': 0.20, 'bruyère élancée': 0.17, 'bruyère basse': 0.15, 'lentisque': 0.12 }, 9: { 'ciste de Montpellier': 0.55, 'ciste cotonneux': 0.30, 'romarin': 0.12, 'lavande': 0.03 },
      10: { 'genêt d’Espagne': 0.3, 'jeune genêt': 0.4, 'vieux genêt': 0.4 }, 11: { 'genévrier': 1, 'bruyère basse': 0.3 }
    },
    esteron: {
      1: { 'pin d’Alep': 0.82, 'jeune pin': 0.22, 'pin sylvestre': 0.5, 'petit pin sylvestre': 0.5, 'semis de pin': 1 }, 2: { 'pin d’Alep': 0.8, 'pin parasol': 0.2 },
      3: { 'chêne vert': 0.42, 'chêne vert en cépée': 0.40, 'grand chêne vert': 0.18, 'lentisque': 0.6 }, 7: { 'peuplier': 0.45, 'jeune peuplier': 0.35, 'saule': 0.45, 'saule drapé': 1 },
      8: { 'lentisque': 1 }, 9: { 'ciste cotonneux': 0.28, 'ciste de Montpellier': 0.20, 'romarin': 0.22, 'thym': 0.24, 'lavande': 0.06 },
      10: { 'genêt d’Espagne': 0.4, 'jeune genêt': 0.35, 'vieux genêt': 0.35 }, 11: { 'buis': 0.28, 'buis en coussin': 0.24, 'buis en colonne': 0.14, 'buis clair': 0.18, 'genévrier': 0.16 }
    },
    barnabe: {
      1: { 'pin sylvestre': 0.70, 'petit pin sylvestre': 0.70, 'jeune pin': 0.35, 'semis de pin': 1 }, 2: { 'pin sylvestre': 0.70, 'petit pin sylvestre': 0.70, 'jeune pin': 0.35, 'semis de pin': 1 },
      3: { 'chêne vert en cépée': 0.7, 'chêne vert': 0.3, 'buis': 0.3 }, 7: { 'peuplier': 0.4, 'jeune peuplier': 0.3, 'saule': 0.4, 'saule drapé': 0.8 },
      8: { 'genévrier': 0.45, 'buis': 0.3, 'buis en colonne': 0.25 }, 9: { 'lavande': 0.42, 'thym': 0.48, 'ciste cotonneux': 0.10 }, 10: { 'genêt cendré': 1 },
      11: { 'genévrier': 0.32, 'buis': 0.22, 'buis en coussin': 0.28, 'buis clair': 0.18 }
    }
  };
  var ALTITUDE = { 'pin sylvestre': { esteron: 750 }, 'petit pin sylvestre': { esteron: 750 } };        /* m : pas en dessous */

  var LOG_H = Math.log(400), LOG_R = Math.log(2500);           /* étendue des hauteurs de plante (0,1 à 40 m) et des échelles de roche (0,02 à 50), rangées en logarithme sur dix bits */

  /* ================================================================== 2. nuanceurs */
  /* ---- lire une maille, et une plante ---- */
  /*
   * nSo : un sommet par point (position et normale, image, vie), voir « ranger » ; ses huit derniers bits disent, au niveau fin, où est le milieu de son rameau en hauteur (my, en part de la plante), aux autres
   * niveaux, le coin et la taille d’une grappe (g) : c’est à celui qui lit de savoir ; puis, à partir de la ligne nDeb, les numéros de sommets, quatre par point, trois par triangle, par paquets
   * entiers de 24 triangles. Une seule texture pour les deux : un téléphone n’en lit que seize à la fois.
   * nPl : un point par plante ou par roche, quatre mots de 32 bits (voir « serrerPlante » et « serrerRoche ») : la place à 14 mm (l’altitude à 2 cm, au-dessus de nBase), la hauteur à 0,6 %
   * près. assise : de combien (cm, 128 : rien) le relief au mètre, seul montré hors de la fenêtre fine, y passe au-dessus du vrai sol ; une plante au loin repose sur ce que l’on voit. rang
   * (0..255), tiré au sort : les plus petits restent au loin. Un mot de paquet : numéro de la plante, + 2^24 × niveau (0..2 ; pour un portrait, 1 : vu d’en haut), + 2^26 × part du fondu (0..63 ;
   * 63 : entière).
   */
  var G_LIRE = [
    'uniform highp usampler2D nSo;', 'uniform int nDeb;', 'uniform highp usampler2D nPl;', 'uniform highp float nBase;',
    'struct NSommet { vec3 p; vec3 n; vec2 uv; vec2 vie; bool bois; float sort; vec3 g; float my; };',
    'struct NPlante { vec3 o; float h; vec2 w; vec3 teinte; int va; int genre; float assise; float rang; };',
    'vec3 nOcta( const in vec2 o ) { vec3 n = vec3( o, 1.0 - abs( o.x ) - abs( o.y ) ); if ( n.z < 0.0 ) n.xy = ( 1.0 - abs( n.yx ) ) * vec2( n.x < 0.0 ? - 1.0 : 1.0, n.y < 0.0 ? - 1.0 : 1.0 ); return normalize( n ); }',
    'NSommet nLire( const in int t ) {',
    '  NSommet s; uvec4 v = texelFetch( nSo, ivec2( ( t >> 2 ) & 511, nDeb + ( t >> 11 ) ), 0 ); int i = int( v[ t & 3 ] );',
    '  v = texelFetch( nSo, ivec2( i & 511, i >> 9 ), 0 );',
    '  s.p = vec3( v.x & 65535u, v.x >> 16, v.y & 65535u ) * ' + (ETENDUE / 65535).toExponential(8) + ' - ' + (ETENDUE / 2).toFixed(1) + ';',
    '  s.n = nOcta( ( vec2( ( v.y >> 16 ) & 255u, v.y >> 24 ) - 128.0 ) / 127.0 );',
    '  s.uv = vec2( v.z & 65535u, v.z >> 16 ) / 65535.0; s.vie = vec2( v.w & 255u, ( v.w >> 8 ) & 255u ) / 255.0; s.bois = ( v.w & 65536u ) != 0u; s.sort = float( ( v.w >> 17 ) & 127u ) / 127.0;',
    '  s.g = vec3( float( ( v.w >> 24 ) & 1u ) * 2.0 - 1.0, float( ( v.w >> 25 ) & 1u ) * 2.0 - 1.0, float( v.w >> 26 ) ); s.my = ( float( v.w >> 24 ) - 128.0 ) / 512.0;',
    '  return s;',
    '}',
    'NPlante nPlante( const in int id ) {',
    '  NPlante q; uvec4 v = texelFetch( nPl, ivec2( id & 1023, id >> 10 ), 0 ); q.o = vec3( float( v.x & 262143u ) / ' + CRANS + '.0 - ' + RECUL + '.0, float( v.z & 65535u ) * 0.02 + nBase, float( v.y & 262143u ) / ' + CRANS + '.0 - ' + RECUL + '.0 );',
    '  q.h = 0.1 * exp( float( ( v.z >> 16 ) & 1023u ) * ' + (LOG_H / 1023).toExponential(7) + ' ); float a = float( ( v.y >> 18 ) & 255u ) * 0.02454369; q.w = q.h * ( 0.6 + float( v.w & 255u ) / 255.0 ) * vec2( cos( a ), sin( a ) );',
    '  q.teinte = vec3( v.y >> 26, v.z >> 26, ( v.w >> 18 ) & 63u ) / 31.5; q.va = int( ( v.x >> 18 ) & 63u ); q.genre = int( ( v.w >> 16 ) & 3u ); q.assise = float( ( v.w >> 8 ) & 255u ) * 0.01 - 1.28; q.rang = float( v.x >> 24 ) / 255.0;',
    '  return q;',
    '}',
    'vec3 nTourner( const in vec3 p, const in vec2 w ) { return vec3( p.x * w.x - p.z * w.y, p.y, p.x * w.y + p.z * w.x ); }'
  ].join('\n');
  /*
   * ---- grappes ----
   * Au-delà de quinze mètres, un houppier ne se lit plus rameau par rameau, mais bout de branche par bout de branche. Une grappe est cela : une dizaine de vrais rameaux photographiés ensemble, à
   * leur vraie taille, sur une plaque de deux triangles que le nuanceur tourne vers l’œil (vers la lampe, pour l’ombre). Ses quatre sommets sont au même point ; g dit le coin et la demi-taille
   * (0 : pas une grappe), n le dehors du houppier. Elle pousse vers le haut et vers dehors ; la normale s’arrondit d’un coin à l’autre : on n’y voit jamais une carte.
   */
  var G_GRAPPE = [
    'vec3 nGrappe( const in vec3 g, const in float so, const in vec2 t, const in vec3 n, const in vec3 e, out vec3 N ) {',
    '  float a = so * 6.2831853; vec3 d = vec3( n.x + 0.24 * cos( a ), 0.8 + max( n.y, 0.0 ), n.z + 0.24 * sin( a ) ), u = d - e * dot( d, e ); u /= max( length( u ), 0.001 );',
    '  vec3 r = cross( u, e ), q = r * g.x + u * g.y; N = normalize( n + 0.80 * q + 0.25 * e ); return ( r * g.x + u * ( g.y * t.y ) ) * ( t.x * g.z );',
    '}'
  ].join('\n');
  /* ---- portées, et comment une plante rentre sous terre au bout de la sienne : dix points de haut qui poussent en une seconde, l’œil ne les voit pas ---- */
  var G_PORTEE = [
    'uniform vec4 nPortee;',                                   // arbres, buissons, herbes, roches (m)
    'float nRentre( const in float d, const in float D ) { return smoothstep( 0.0, 1.0, clamp( ( D - d ) / ( D * ' + RENTRE.toFixed(2) + ' ), 0.0, 1.0 ) ); }'
  ].join('\n');
  /* ---- le grain des fondus, là où l’image n’a qu’un échantillon par point ; il ne sert que pendant un changement de niveau, et tout près de l’œil ---- */
  var G_BRUIT_F = [
    'uniform float nInstant;',                                 // 0 ou 0,5, une image sur deux : le grain s’échange avec son voisin
    'float nBruit() { return fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) + nInstant ); }'
  ].join('\n');
  /* un grain doux, de la taille d’une feuille */
  var G_GRAIN = ['float nHa( const in vec2 p ) { vec3 q = fract( p.xyx * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }',
    'float nGrain( const in vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( nHa( i ), nHa( i + vec2( 1.0, 0.0 ) ), f.x ), mix( nHa( i + vec2( 0.0, 1.0 ) ), nHa( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }'].join('\n');
  /* 0 dans la fenêtre fine, 1 au-delà */
  var G_ASSISE = 'uniform vec4 uFenR;\nfloat nLoin( const in vec2 g ) { return smoothstep( uFenR.z, uFenR.w, distance( g, uFenR.xy ) ); }';
  /* ---- le vent : des rafales qui avancent sur le terrain ; tout ce qui est voisin plie ensemble ---- */
  var G_VENT = [
    'uniform vec4 nVent;',                                     // direction (x, z), chemin des rafales (m, recommence à 1 024), temps (s, recommence à 64)
    'uniform vec2 nForce;',                                    // vent moyen, rafales ; 1 : très fort
    'float nRafale( const in vec2 p ) {',
    '  float a = dot( p, nVent.xy ) - nVent.z, b = dot( p, vec2( - nVent.y, nVent.x ) ), r = 0.5 + 0.5 * sin( a * 0.1104466 + 1.4 * sin( b * 0.0675 ) );',
    '  return r * r * ( 0.65 + 0.35 * sin( a * 0.3067962 + b * 0.19 ) );',
    '}',
    'vec3 nSouffle( const in vec3 l, const in float h, const in float s, const in vec2 p ) {',        // l : point de la plante depuis son pied (m) ; s : souplesse ; p : où elle est
    '  float g = nRafale( p ), f = nForce.x * ( 0.30 + 0.70 * g ) + nForce.y * g, y = clamp( l.y / h, 0.0, 1.2 ), t = nVent.w, k = dot( p, vec2( 1.7, 2.9 ) );',
    '  vec2 d = nVent.xy * ( f * y * y * h * 0.045 * ( 1.0 + 0.45 * sin( t * 2.1598449 + k ) ) );',
    '  float q = dot( l, vec3( 1.7, 2.3, 1.3 ) ) * 2.4 / ( 0.6 + 0.25 * h ) + k;',
    '  vec3 e = vec3( sin( t * 8.1485060 + q ), 0.7 * sin( t * 11.4864481 + q * 1.31 ), cos( t * 9.7193023 + q * 0.77 ) ) * ( s * ( 0.12 * nForce.x + f ) * 0.055 * sqrt( min( h, 6.0 ) ) );',
    '  return vec3( d.x, - dot( d, d ) / ( 1.5 * h ), d.y ) + e;',
    '}'
  ].join('\n');
  /* ---- où les roues viennent de passer (un tore de 32 m, au pas de 12,5 cm, autour du véhicule) : r, la bande elle-même, pour l’herbe ; g, la même étalée sur un mètre, pour les buissons ---- */
  var G_TRACE = [
    'uniform sampler2D nTrace;', 'uniform vec4 nTraceU;',      // véhicule depuis le coin (x, z), rayon où elle vaut quelque chose, 1 si elle sert
    'vec2 nFoule( const in vec2 g ) { return textureLod( nTrace, g * 0.03125, 0.0 ).rg * ( nTraceU.w * ( 1.0 - smoothstep( nTraceU.z - 2.0, nTraceU.z, max( abs( g.x - nTraceU.x ), abs( g.y - nTraceU.y ) ) ) ) ); }',
    'float nCouche( const in vec2 g ) { return nFoule( g ).r; }'
  ].join('\n');
  /* ---- le dessus du sol tel que le décor le montre : fenêtre fine, puis relief laser ---- */
  var G_SOL = [
    'uniform highp sampler2D uFenH;', 'uniform vec4 uFenR;',
    'float nDans( const in vec2 g ) { return 1.0 - smoothstep( uFenR.z, uFenR.w, distance( g, uFenR.xy ) ); }',
    'float nFin( const in ivec2 p ) { return texelFetch( uFenH, p & 511, 0 ).r; }',
    /* rend la hauteur, et la pente dans d */
    'float nSol( const in vec2 g, out vec2 d ) {',
    '#ifdef N_DEHORS',
    '  if ( qDehors( g ) > 0.0 ) { d = vec2( qTerre( g + vec2( 0.5, 0.0 ) ) - qTerre( g - vec2( 0.5, 0.0 ) ), qTerre( g + vec2( 0.0, 0.5 ) ) - qTerre( g - vec2( 0.0, 0.5 ) ) ); return qTerre( g ); }',
    '#endif',
    '  float k = nDans( g ), h = 0.0; d = vec2( 0.0 );',
    '  if ( k < 1.0 ) { vec2 b = floor( g ), f = g - b; ivec2 n = ivec2( b ); float a = qNoeud( n ), e = qNoeud( n + ivec2( 1, 0 ) ), c = qNoeud( n + ivec2( 0, 1 ) ), q = qNoeud( n + 1 ); h = mix( mix( a, e, f.x ), mix( c, q, f.x ), f.y ); d = vec2( e - a + q - c, c - a + q - e ) * 0.5; }',
    '  if ( k > 0.0 ) { vec2 w = g * 8.0, b = floor( w ), f = w - b; ivec2 n = ivec2( b ); float a = nFin( n ), e = nFin( n + ivec2( 1, 0 ) ), c = nFin( n + ivec2( 0, 1 ) ), q = nFin( n + 1 ); h = mix( h, mix( mix( a, e, f.x ), mix( c, q, f.x ), f.y ), k ); d = mix( d, vec2( e - a + q - c, c - a + q - e ) * 4.0, k ); }',
    '  return h;',
    '}'
  ].join('\n');
  /* ---- la teinte du sol à cet endroit, d’après la photo : la même que celle du décor ---- */
  var G_TEINTE_U = 'uniform highp sampler2D uPhoto;\nuniform sampler2D uSolT;';
  var G_TEINTE = [
    'vec3 nTeinteSol( const in vec2 g ) {',
    '  vec2 uv = g * uRelU.w; vec4 so = textureLod( uSolT, uv, 0.0 ); vec3 a = qCourbe( qRvb( textureLod( uPhoto, uv, 0.0 ).r, textureLod( uTeinte, uv, 0.0 ).rg ) );',
    '  return mix( a, qCourbe( qRvb( so.r, so.gb ) ), so.a );',
    '}'
  ].join('\n');
  /*
   * ---- le feuillage à la lumière, le même pour les vraies feuilles et pour les portraits ----
   * alb : couleur ; tr : ce qu’une feuille laisse passer (0 : bois) ; creux : ciel vu ; g0 : face du rameau ; s : (1, 0) tout près ; (0,3, 0,8) quand les plaques sont grandes ; (0,5, 0,3) pour un portrait.
   * Vu du côté de l’ombre, un rameau ne renvoie pas le soleil : il le laisse passer, plus jaune.
   */
  var G_FEUILLE = [
    'void nFeuille( const in vec3 L, const in vec3 soleil, const in vec3 V, const in vec3 N, const in vec3 g0, const in vec3 alb, const in float tr, const in float creux, const in vec2 s, inout vec3 direct, inout vec3 ciel ) {',
    '  float fe = smoothstep( 0.05, 0.11, tr ), av = smoothstep( - 0.28, 0.28, dot( g0, L ) * dot( g0, V ) );',
    /* un point de portrait, c’est cent feuilles, tournées en tous sens : pour une part, il répond au soleil comme elles, ni si clair de face, ni si noir à contre-jour qu’une surface */
    '#ifdef N_PORTRAIT', '  { float x = dot( L, V ); av = mix( av, 0.5 + 0.5 * x, N_PORTRAIT ); direct = mix( direct, soleil * alb * ( 0.0675 + x * ( 0.106 + 0.0385 * x ) ), N_PORTRAIT * fe ); }', '#endif',
    '  av = mix( 1.0, av, fe );',
    '  direct *= mix( 0.55, 1.0, smoothstep( 0.05, 0.55, creux ) ) * mix( 0.50, 1.0, av );',
    '  vec3 H = normalize( L + V ); float br = pow( max( dot( N, H ), 0.0 ), 18.0 );',
    '#ifdef N_PORTRAIT', '  br = mix( br, 0.055, N_PORTRAIT );', '#endif', '  br *= av * creux * fe;',
    '  direct += soleil * ( pow( alb, vec3( 0.80 ) ) * vec3( 0.95, 1.00, 0.68 ) * ( tr * creux * ( ( 1.0 - av ) * 0.25 + 0.035 ) ) + vec3( 0.012 * br ) );',
    '  direct *= mix( 1.0, min( 1.0, s.x + s.y * max( 0.0, dot( N, L ) ) ), fe );',
    /* une feuille luit : elle renvoie un peu du bleu du ciel, surtout dessus */
    '  direct += ciel * ( N_CIEL * creux * ( 0.45 + 0.55 * clamp( dot( N, viewMatrix[ 1 ].xyz ), 0.0, 1.0 ) ) * fe );',
    /* sous les arbres, le ciel n’arrive qu’à travers les feuilles et par le sol : moins bleu (le décor fait de même pour la terre). Mais de feuille en feuille il rebondit :
       un bois n’est jamais noir, même le soir */
    '  ciel *= mix( N_CREUX, 1.0, creux ) * mix( N_BOIS, N_LIBRE, smoothstep( 0.40, 0.85, vJour.y ) );',
    '}'
  ].join('\n');
  function feuille(sorte) {                                    // 0 : feuilles et bois ; 1 : herbe
    return G_FEUILLE.replace('N_CIEL', sorte ? '0.008' : '0.030').replace('N_CREUX', sorte ? '0.42' : '0.64').replace('N_BOIS', sorte ? 'vec3( 0.82, 0.72, 0.47 )' : 'vec3( 2.40, 2.25, 1.66 )')
      .replace('N_LIBRE', sorte ? 'vec3( 0.78, 0.72, 0.60 )' : 'vec3( 1.28, 1.24, 1.04 )');
  }

  /* ---- plantes : de vraies mailles ---- */
  /*
   * vNiv : façon d’éclairer (0 : de vraies feuilles, que la carte d’ombres proche ombrage ; plus : de grandes plaques, ou pas de carte ; l’herbe, toujours 0) ; part du fondu entre deux niveaux ; ce qu’en laissent voir l’œil tout proche et la place du véhicule (2 : ne s’efface jamais, un tronc) ; 1 pour du bois.
   * nSujet : de l’œil au véhicule (repère du monde), et le carré de cette distance ; 0 : rien à dégager.
   */
  /* chaque rameau a sa teinte, plus jaune ou plus grise ; au cœur du houppier, les feuilles sont vieilles et rousses */
  var N_TON = 'mix( vec3( 0.88, 0.91, 0.95 ), vec3( 1.13, 1.09, 0.98 ), nS.sort ) * mix( vec3( 1.15, 0.98, 0.84 ), vec3( 1.0 ), smoothstep( 0.10, 0.50, nS.vie.y ) )';
  var PLANTE_V = ['#ifdef N_ECO', '#define N_JOUR max( nNiv, 1 )', '#else', '#define N_JOUR nNiv', '#endif', 'attribute uvec2 aBloc;', 'uniform vec4 nSujet;', 'uniform vec4 nBois[ N_VARIANTES ];', 'uniform vec4 nClair[ N_VARIANTES ];', 'varying vec4 vA;', 'varying vec3 vTe;', 'varying vec4 vNiv;', G_LIRE, G_GRAPPE, G_PORTEE, G_ASSISE, G_VENT, G_TRACE].join('\n');
  var PLANTE_VM = [                                            // à la place de <beginnormal_vertex>
    'int nNiv = int( ( aBloc.x >> 24 ) & 3u ); NSommet nS = nLire( int( aBloc.y ) * ' + PETIT * 3 + ' + int( position.x + 0.5 ) ); NPlante nQ = nPlante( int( aBloc.x & 16777215u ) ); nQ.o.y += nQ.assise * nLoin( nQ.o.xz ); if ( nNiv == 0 ) nS.g.z = 0.0; else nS.my = 0.0;',
    'vec3 nO = nQ.o - uOeil; float nD = length( nO + vec3( 0.0, nQ.h * 0.5, 0.0 ) );',
    'vec3 nL = nTourner( vec3( nS.p.x, nS.p.y * nQ.h, nS.p.z ), nQ.w );',
    'bool nTronc = nQ.genre == 0 && nS.bois && nS.sort > 0.995; if ( nTronc && nS.p.y < 0.012 ) nL.y -= 0.35;',                                         // le pied s’enfonce : dans une pente, il finissait coupé net au-dessus du sol
    /*
     * Les roues passent. L’herbe se couche dans leur bande. Un buisson, lui, s’affaisse tout entier quand elles passent à son pied, et se penche de l’autre côté quand elles le frôlent. Chaque rameau y descend et s’y
     * écarte d’un bloc, selon la hauteur de son milieu (y) : couché point par point, il s’étirait d’un mètre au bord de la bande, et l’on ne voyait plus des feuilles, mais des coups de pinceau, plein l’écran.
     */
    'if ( nQ.genre == 2 && nD < 15.0 ) { float c = max( nCouche( nQ.o.xz + nL.xz ), 0.8 * nCouche( nQ.o.xz ) ); nL.y *= 1.0 - 0.72 * c; nL.xz *= 1.0 + 0.30 * c; }',
    'if ( nQ.genre == 1 && nD < 15.0 ) {',
    '  vec2 p = nQ.o.xz, b = vec2( 0.25, 0.0 ); float c = smoothstep( 0.45, 1.0, nFoule( p ).g ), y = nL.y + nS.my * nQ.h;',
    '  nL.xz = nL.xz * ( 1.0 + 0.30 * c ) + 0.7 * y * vec2( nFoule( p - b.xy ).g - nFoule( p + b.xy ).g, nFoule( p - b.yx ).g - nFoule( p + b.yx ).g );',
    '  nL.y += y * ( ( 1.0 - 0.62 * c ) * ( 1.0 - 0.40 * nFoule( p + nL.xz ).g ) - 1.0 );',
    '}',
    'if ( nQ.genre == 2 ) nL *= 1.0 - smoothstep( nPortee.z * ( 0.62 + 0.24 * nQ.rang ), nPortee.z * ( 0.76 + 0.24 * nQ.rang ), nD );',
    'if ( nNiv < 2 ) nL += nSouffle( nL, nQ.h, nS.vie.x, nQ.o.xz );',
    'vec3 objectNormal = nTourner( nS.n, normalize( nQ.w ) );',
    'vec3 nCe = nL; float nDe = 0.0;',                                                                                                             // le milieu d’une grappe, et sa demi-taille (m) : ses quatre coins s’effacent ensemble
    'if ( nS.g.z > 0.0 ) { vec3 N; vec2 t = nClair[ nQ.va ].zw * vec2( sqrt( nQ.h ), 1.0 ); nDe = t.x * nS.g.z; nL += nGrappe( nS.g, nS.sort, t, objectNormal, - normalize( nO + nL ), N ); objectNormal = N; }',
    'vA = vec4( nS.uv, nS.vie ); vTe = nS.bois ? nBois[ nQ.va ].rgb * ( 0.80 + 0.40 * nQ.rang ) : nQ.teinte * ( nNiv == 1 ? nClair[ nQ.va ].x : nNiv == 2 ? nClair[ nQ.va ].y : 1.0 ) * N_TON;',
    'if ( nS.g.z > 0.0 ) { vA.w *= 0.78 + 0.22 * nS.g.y; vTe *= 1.0 + 0.10 * nS.g.y; }',                                                          // le dessus d’une grappe voit le ciel, le dessous non
    'vNiv = vec4( nQ.genre == 2 ? 0 : N_JOUR, float( aBloc.x >> 26 ) / 63.0, 1.0, nS.bois ? 1.0 : nS.g.z > 0.0 ? 0.3 : 0.0 );',
    /*
     * Tout contre l’objectif, une feuille ferait un écran noir ; entre l’œil et le véhicule, un buisson le cacherait ; et l’on ne regarde jamais le monde du milieu des feuilles.
     * nPr dit ce qu’il faut laisser ; chaque rameau s’en va à son tour, tiré au sort, bouquet de feuilles après bouquet : à l’arrêt, il reste un feuillage plus clair, jamais un fantôme translucide.
     * Une branche suit ses feuilles. Un tronc entre l’œil et la machine pâlit tout entier (vNiv.z : 2 + ce qu’il en reste), sans disparaître : en reculant, on doit le voir ; tout contre l’objectif, il s’en va.
     * La caméra peut donc garder sa place dans les bois (permise, dans quad-jeu.js) : elle n’y rentre plus, ni ne tourne, pour un arbre.
     */
    'if ( nTronc ) {',
    '  vNiv.z = 3.0; if ( nSujet.w > 0.0 && dot( nO.xz, nO.xz ) < 90.0 ) { vec2 q = nO.xz + nL.xz, s = nSujet.xz * clamp( dot( q, nSujet.xz ) / max( dot( nSujet.xz, nSujet.xz ), 1.0 ), 0.0, 0.85 ); vNiv.z = 2.0 + smoothstep( 0.45, 1.15, length( q ) ) * mix( 0.30, 1.0, smoothstep( 0.40, 0.95, length( q - s ) ) ); }',
    '} else if ( nD < 16.0 ) {',
    '  vec3 q = nO + nCe; nDe *= 0.6; float nPr = smoothstep( 0.50, 1.45, length( q ) - nDe );',
    /* de l’objectif à la machine, l’ouverture s’évase comme le regard, un peu plus haute que large ; l’herbe garde un couloir étroit, sans quoi elle serait rasée autour des roues */
    '  if ( nSujet.w > 0.0 && nD < 12.0 ) { float nT = clamp( dot( q, nSujet.xyz ) / nSujet.w, 0.0, 0.85 ); vec3 nE = q - nSujet.xyz * nT; if ( nQ.genre == 2 ) nT = 0.0; else nE.y *= 0.8; nPr *= smoothstep( 0.45 + 0.55 * nT, 1.20 + 0.50 * nT, length( nE ) - nDe ); }',
    '  if ( nQ.genre == 1 && nD < 5.0 ) { float r = length( nQ.w ) * nBois[ nQ.va ].a; nPr *= smoothstep( 0.80, 1.45, length( ( nO + vec3( 0.0, nQ.h * 0.45, 0.0 ) ) / vec3( r, nQ.h * 0.60, r ) ) ); }',
    '  float so = 0.20 + 0.60 * nS.sort; vNiv.z = smoothstep( so - 0.08, so + 0.08, nPr );',
    '}'
  ].join('\n').replace(/N_TON/g, 'mix( vec3( 1.0 ), ' + N_TON + ', nQ.genre == 2 ? 0.0 : 1.0 )');
  var POSER_V = 'vec4 mvPosition = vec4( mat3( viewMatrix ) * transformed, 1.0 );\ngl_Position = projectionMatrix * mvPosition;';
  var MONDE_V = ['vec4 worldPosition = vec4( transformed + cameraPosition, 1.0 );', '#ifdef Q_FINE', '  vFine = ( uFineM * vec4( transformed, 1.0 ) ).xyz;', '#endif',
    /* là où la carte d’ombres ne couvre pas une machine (partout, en éco ; loin du joueur, ailleurs), on fait comme le décor pour le sol : sa silhouette se calcule, ici entre ce sommet et le soleil.
       Deux formes debout, la caisse, puis le pilote ou le toit du buggy ; ce qui est plus haut qu’elles reste au soleil. nCorps.w : 0 personne, 1 la carte d’ombres s’en charge (sauf dans l’herbe lointaine, qui ne la lit pas : N_DEJA y vaut 0), 2 toute l’ombre est à calculer */
    '#ifdef N_CORPS', '  vOmbre = 1.0; for ( int k = 0; k < N_CORPS; k ++ ) {',
    '    vec4 m = nCorps[ k ], t = nCorpsD[ k ]; vec2 d = transformed.xz + uOeil.xz - m.xz; float h = transformed.y + uOeil.y - m.y, f = min( m.w - N_DEJA, 1.0 ); if ( f <= 0.0 || h > 1.76 || dot( d, d ) > 64.0 ) continue;',
    '    float g = step( 0.72, t.z ), c = 0.80 + 0.18 * g, e = 1.50 + 0.26 * g; vec2 b = vec2( dot( nSoleil.xz, t.xy ), nSoleil.z * t.x - nSoleil.x * t.y ) / max( nSoleil.y, 0.20 ), a = vec2( dot( d, t.xy ), d.y * t.x - d.x * t.y ) - b * h;',
    '    vec2 q = a / t.zw, v = b / t.zw, r = mix( vec2( 0.30 ), vec2( 0.60, 0.74 ), g ), w = ( a - vec2( 0.0, 0.25 * g ) ) / r; q += v * clamp( - dot( q, v ) / max( dot( v, v ), 0.01 ), max( 0.05, h ), max( c, h ) ); q *= q;',
    '    v = b / r; w += v * clamp( - dot( w, v ) / max( dot( v, v ), 0.01 ), max( 0.62 + 0.28 * g, h ), max( e, h ) );',
    '    vOmbre = min( vOmbre, 1.0 - f * ( 1.0 - min( smoothstep( 0.60, 1.25, dot( q, q ) + 9.0 * step( c, h ) ), smoothstep( 0.60, 1.30, dot( w, w ) + 9.0 * step( e, h ) ) ) ) );', '  }', '#endif'].join('\n');
  /* l’ombre du véhicule (la petite carte fine du soleil) tombe aussi sur l’herbe, les roches et les planches : on l’ôte de la lampe avant qu’elle n’éclaire */
  var LAMPE_F = ['#if defined( Q_FINE ) || defined( N_CORPS )', '  float nOm = 1.0;', '#ifdef Q_FINE', '  if ( all( greaterThan( vFine.xy, uFineR.xy ) ) && all( lessThan( vFine.xy, uFineR.zw ) ) ) nOm = qCarte( uFine, vFine, uFineP.xy, N_DOUX );', '#endif', '#ifdef N_CORPS', '  nOm *= vOmbre;', '#endif',
    '  #undef RE_Direct', '  #define RE_Direct( a, b, c, d, e, f, g ) { a.color *= nOm; RE_Direct_Lambert( a, b, c, d, e, f, g ); }', '#endif', '#include <lights_fragment_begin>'].join('\n');
  /* niveaux moyen et lointain : l’ombre des autres, pas la sienne (elle est déjà dans « vie ») ; une grappe reçoit pourtant celle du houppier devant elle, qui en fait des masses claires et sombres, mais pas de sa voisine */
  var PLANTE_VF = '#include <fog_vertex>\n#ifdef Q_FIXE\n  if ( nNiv > 0 ) vFixe.z -= length( nQ.w ) * ( nS.g.z > 0.0 ? 0.42 : nQ.genre == 0 ? 0.7 : 1.2 ) / 199.0 * min( 1.0, 3.0 * nS.vie.x );\n#endif';

  var PLANTE_F = ['uniform sampler2D nImg;', 'uniform sampler2D nRel;', 'varying vec4 vA;', 'varying vec3 vTe;', 'varying vec4 vNiv;', 'float nAlpha; vec3 nG0; vec4 nR;', G_BRUIT_F, G_GRAIN, feuille(0)].join('\n');
  var PLANTE_FC = [                                            // à la place de <map_fragment>
    'vec2 nDx = dFdx( vA.xy ), nDy = dFdy( vA.xy ); nG0 = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );',
    'float nOp = vNiv.y, nPre = vNiv.z < 1.5 ? vNiv.z * smoothstep( 0.30, 0.52, length( vViewPosition ) ) : 1.0, nTr = vNiv.z < 1.5 ? 1.0 : vNiv.z - 2.0; if ( nOp < 0.02 || nPre < 0.02 || nTr < 0.02 ) discard;',
    'vec4 nPx = texture2D( nImg, vA.xy, - 0.6 ); nR = texture2D( nRel, vA.xy );',
    'float nA0 = ( nPx.a - 0.25 ) / 0.75, nNet = 1.0 / max( fwidth( nA0 ), 0.0001 );',
    'vec2 nTi = vec2( textureSize( nImg, 0 ) ), nE = max( abs( nDx ), abs( nDy ) ) * nTi; float nLod = max( 0.0, log2( max( nE.x, nE.y ) ) );',
    /* un rameau vu par la tranche se clairsème, feuille après feuille, jusqu’à rien : une plaque de carton ne se montre jamais de profil, et rien ne la coupe net au pli de deux triangles */
    'if ( vNiv.w > 0.5 ) nA0 = 1.0; else { float nBi = abs( dot( nG0, normalize( vViewPosition ) ) ); if ( nBi < 0.46 ) nA0 *= smoothstep( - 0.06, 0.06, nBi - 0.12 - 0.29 * nGrain( vA.xy * nTi * 0.09 ) ); }',
    /* tout près de l’œil, un rameau perd ses feuilles par bouquets : à demi transparent, il aurait l’air de verre */
    'if ( nPre < 0.98 ) nA0 *= smoothstep( - 0.05, 0.05, nPre - 0.05 - 0.90 * nGrain( vA.xy * nTi * 0.02 + 7.0 ) );',
    /* de loin, l’opacité retrouve une pente : raide pour de larges feuilles, douce pour des brins. Grappes et aiguilles (nDo) gardent la leur, donc leur vraie part de ciel : durcies, elles se souderaient en plaques lobées */
    'float nDo = vNiv.w > 0.1 && vNiv.w < 0.5 ? 1.0 : step( 0.5, nR.a ) * clamp( nLod, 0.0, 1.0 );',
    'nAlpha = clamp( ( nA0 - 0.5 ) * mix( mix( max( nNet, 1.0 ), min( nNet, mix( ' + PENTE[0].toFixed(2) + ', ' + PENTE[1].toFixed(2) + ', nR.a ) ), clamp( nLod - 0.3, 0.0, 1.0 ) ), ' + PENTE[2].toFixed(2) + ', nDo ) + 0.5, 0.0, 1.0 );',
    '#ifdef N_LISSE', 'nAlpha *= nOp * nTr; if ( nAlpha < 0.12 ) discard;', '#else',
    /* sans lissage d’écran (éco), une grappe se perce selon un grain attaché à ses rameaux, d’un point de l’image réduite : autant de ciel, et rien ne nage */
    'if ( nAlpha < mix( 0.5, 0.14 + 0.72 * nGrain( vA.xy * nTi * 0.9 * exp2( - floor( nLod ) ) ), nDo ) || nOp < 0.98 && nOp <= nBruit() || nTr < 0.98 && nTr <= fract( nBruit() - nInstant ) ) discard; nAlpha = 1.0;', '#endif',
    'diffuseColor.rgb = nPx.rgb * mix( vec3( 1.0 ), vTe, max( step( 0.5, vNiv.w ), smoothstep( 0.05, 0.11, nR.b ) ) );'
  ].join('\n');
  var PLANTE_FN = [                                            // à la place de <normal_fragment_begin>
    'vec3 normal = normalize( vNormal );',
    '#ifndef N_ECO',
    'if ( vNiv.x < 1.5 ) {',
    '  vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition ); float dt = sign( nDx.x * nDy.y - nDx.y * nDy.x );',
    '  vec3 T = normalize( q0 * nDy.y - q1 * nDx.y + 1e-6 ) * dt, B = normalize( q1 * nDx.x - q0 * nDy.x + 1e-6 ) * dt; vec2 r = ( nR.rg * 2.0 - 1.0 ) * 0.8;',
    '  normal = normalize( normal + T * r.x - B * r.y );',
    '}',
    '#endif',
    /* une grappe fait toujours face à l’œil : ce qui y est au soleil, c’est son relief qui le dit */
    'if ( vNiv.w > 0.1 && vNiv.w < 0.5 ) nG0 = normal;',
    'vec3 nonPerturbedNormal = normal;'
  ].join('\n');
  function eclairer(tr, creux, s, g0) { return '#if NUM_DIR_LIGHTS > 0\nnFeuille( directLight.direction, directLight.color, geometryViewDir, normal, ' + g0 + ', diffuseColor.rgb, ' + tr + ', ' + creux + ', ' + s + ', reflectedLight.directDiffuse, irradiance );\n#endif\n#include <lights_fragment_end>'; }
  var SORTIE_F = 'gl_FragColor = vec4( outgoingLight, nAlpha );';

  /* ---- portraits : au loin, deux triangles par plante ---- */
  /*
   * nCase : trois vecteurs par variante : coin des quatre portraits, et de celui d’en haut, dans l’image ; largeur, hauteur d’un portrait, demi-largeur (× largeur de la plante), bas ; haut, côté du
   * portrait d’en haut. Quatre directions en font huit : de derrière, la silhouette est la même, retournée. On montre le portrait pris du côté d’où l’on regarde ; entre deux, les deux voisins se fondent. Quand le regard plonge (25 à 45°), les portraits
   * de côté ne seraient plus que des tranches : celui d’en haut, couché à 62 % de la hauteur, prend leur place.
   */
  var PORTRAIT_V = ['attribute uint aPlante;', 'uniform vec4 nCase[ N_CASES ];', 'varying vec4 vUv;', 'varying vec4 vTu;', 'varying vec4 vCa;', 'varying vec4 vAx;', 'varying vec4 vTm;', G_LIRE.replace(/uniform highp usampler2D nSo;/, '').replace(/NSommet nLire[\s\S]*?\n}\n/, ''), G_PORTEE, G_ASSISE, G_VENT].join('\n');
  var PORTRAIT_VM = [
    'NPlante nQ = nPlante( int( aPlante & 16777215u ) ); nQ.o.y += nQ.assise * nLoin( nQ.o.xz ); vec3 nO = nQ.o - uOeil; float nD = length( nO + vec3( 0.0, nQ.h * 0.5, 0.0 ) ), nPo = nQ.genre == 0 ? nPortee.x : nPortee.y, nFi = nRentre( nD, nPo ), nOp = float( aPlante >> 26 ) / 63.0;',
    'bool nHaut = ( ( aPlante >> 24 ) & 1u ) == 1u;',
    /* au loin, un arbre sur deux se retire et les autres s’élargissent */
    'if ( nQ.genre == 0 ) { float k = smoothstep( ' + (CLAIRSEME - 0.12).toFixed(2) + ', ' + CLAIRSEME.toFixed(2) + ', nD / nPo ); if ( nQ.rang > ' + MAJEURS.toFixed(3) + ' ) nFi *= 1.0 - k; else nQ.w *= 1.0 + ' + (ELARGI - 1).toFixed(2) + ' * k; }',
    'int nI = int( position.x + 0.5 ); vec2 nC = vec2( nI == 1 || nI == 2 || nI == 4 ? 1.0 : - 1.0, nI == 2 || nI == 4 || nI == 5 ? 1.0 : 0.0 );',
    'vec4 a = nCase[ nQ.va * 3 ], b = nCase[ nQ.va * 3 + 1 ], c = nCase[ nQ.va * 3 + 2 ]; float nW = length( nQ.w ); vec2 cs = nQ.w / nW;',
    'float plo = - ( nO.y + nQ.h * 0.6 ) / max( nD, 0.001 );',
    'vec2 v = - nO.xz / max( length( nO.xz ), 0.001 );',                                       // de la plante vers l’œil
    'vec2 l = vec2( v.x * cs.x + v.y * cs.y, v.y * cs.x - v.x * cs.y );',                      // le même, dans le repère de la plante
    'float k = atan( l.x, l.y ) * 1.2732395 + 8.0, k0 = floor( k ), fr = smoothstep( 0.36, 0.64, k - k0 ); int i0 = int( k0 ) & 7, i1 = ( i0 + 1 ) & 7;',
    'vec2 t = vec2( nC.x * 0.5 + 0.5, nC.y );',
    'vUv = vec4( t * b.xy, fr, 0.0 ); vCa = a.xyxy; vCa.xz += vec2( i0 & 3, i1 & 3 ) * b.x; vTu = vec4( b.xy, i0 < 4 ? 1.0 : - 1.0, i1 < 4 ? 1.0 : - 1.0 );',
    /* axe « droite » de chaque portrait, dans le monde ; l’axe « vers l’œil » s’en déduit */
    'float a0 = k0 * 0.7853982, a1 = a0 + 0.7853982; vec2 r0 = vec2( cos( a0 ), - sin( a0 ) ), r1 = vec2( cos( a1 ), - sin( a1 ) );',
    'vAx = vec4( r0.x * cs.x - r0.y * cs.y, r0.x * cs.y + r0.y * cs.x, r1.x * cs.x - r1.y * cs.y, r1.x * cs.y + r1.y * cs.x );',
    'vec3 nL = vec3( v.y, 0.0, - v.x ) * ( nC.x * b.z * nW ); nL.y = mix( b.w, c.x, nC.y ) * nQ.h;',
    'vec3 objectNormal = vec3( v.x, 0.0, v.y );',
    'if ( nHaut ) {',
    '  vec2 az = vec2( c.y, c.y * N_FORME ); vUv = vec4( t * az, 0.0, 1.0 ); vCa = a.zwzw; vTu = vec4( az, 1.0, 1.0 ); vAx = vec4( cs, cs );',
    '  vec2 g = vec2( nC.x, 1.0 - 2.0 * nC.y ) * b.z * nW; nL = vec3( g.x * cs.x - g.y * cs.y, 0.62 * nQ.h, g.x * cs.y + g.y * cs.x ); objectNormal = vec3( 0.0, 1.0, 0.0 ); nOp *= smoothstep( 0.42, 0.57, plo );',
    '} else if ( nQ.genre == 0 ) nOp *= 1.0 - smoothstep( 0.57, 0.71, plo );',
    'nL *= nFi; if ( nFi < 0.02 ) nOp = 0.0; vTm = vec4( nQ.teinte * ( nHaut ? c.w : c.z ), nOp );',
    '{ float g = nRafale( nQ.o.xz ); nL.xz += nVent.xy * ( nC.y * nQ.h * 0.03 * ( nForce.x * 0.4 + nForce.y ) * g ); }'
  ].join('\n');
  var PORTRAIT_F = ['uniform sampler2D nPortC;', 'uniform sampler2D nPortN;', 'varying vec4 vUv;', 'varying vec4 vTu;', 'varying vec4 vCa;', 'varying vec4 vAx;', 'varying vec4 vTm;', 'float nAlpha; vec4 nR; vec3 nNo;', G_BRUIT_F, G_GRAIN, '#ifdef N_LISSE', '#define N_MOUCHES 0.55 * nGrain( p * 0.9 ) + 0.45 * nGrain( p * 2.3 )', '#else', '#define N_MOUCHES nGrain( p * 0.9 )', '#endif', feuille(0),
    'vec3 nOcta( const in vec2 o ) { vec3 n = vec3( o, 1.0 - abs( o.x ) - abs( o.y ) ); if ( n.z < 0.0 ) n.xy = ( 1.0 - abs( n.yx ) ) * vec2( n.x < 0.0 ? - 1.0 : 1.0, n.y < 0.0 ? - 1.0 : 1.0 ); return normalize( n ); }',
    /* du repère du portrait à celui du monde ; pris d’en haut, l’axe « vers l’œil » monte */
    'vec3 nTourne( in vec3 n, const in vec2 a ) { if ( vUv.w > 0.5 ) n = vec3( n.x, n.z, - n.y ); return vec3( a.x * n.x - a.y * n.z, n.y, a.y * n.x + a.x * n.z ); }'].join('\n');
  var PORTRAIT_FC = [
    'vec2 nDx = dFdx( vUv.xy ), nDy = dFdy( vUv.xy ); if ( vTm.a < 0.02 ) discard;',
    /* on ne déborde jamais sur le portrait voisin, même dans les réductions */
    'vec2 nT = vec2( textureSize( nPortC, 0 ) ), nE = max( abs( nDx ), abs( nDy ) ) * nT; float nLod = max( 0.0, log2( max( nE.x, nE.y ) ) );',
    'vec2 nHa = 0.5 * exp2( min( nLod, 4.0 ) ) / nT, nUv = clamp( vUv.xy, nHa, max( nHa, vTu.xy - nHa ) ); vec4 nPx = vec4( 0.0 ), nP2 = vec4( 0.0 ), nR2 = vec4( 0.0 ); nR = vec4( 0.0 );',
    'if ( vUv.z < 0.996 ) { vec2 u = vCa.xy + vec2( vTu.z > 0.0 ? nUv.x : vTu.x - nUv.x, nUv.y ); nPx = textureGrad( nPortC, u, nDx, nDy ); nR = textureGrad( nPortN, u, nDx, nDy ); }',
    'if ( vUv.z > 0.004 ) { vec2 u = vCa.zw + vec2( vTu.w > 0.0 ? nUv.x : vTu.x - nUv.x, nUv.y ); nP2 = textureGrad( nPortC, u, nDx, nDy ); nR2 = textureGrad( nPortN, u, nDx, nDy ); }',
    'float nQ2 = vUv.z * nP2.a, nQ1 = ( 1.0 - vUv.z ) * nPx.a, nF = nQ2 / max( nQ1 + nQ2, 0.001 ); nPx = vec4( mix( nPx.rgb, nP2.rgb, nF ), nQ1 + nQ2 );',
    'nNo = mix( nTourne( nOcta( nR.rg * 2.0 - 1.0 ) * vec3( vTu.z, 1.0, 1.0 ), vAx.xy ), nTourne( nOcta( nR2.rg * 2.0 - 1.0 ) * vec3( vTu.w, 1.0, 1.0 ), vAx.zw ), nF ); nR = mix( nR, nR2, nF );',
    /* de près, un point de portrait couvre trois points d’écran : un grain, attaché à la plante et de la taille des bouquets de feuilles, y remet les mouchetures et les trous qu’a la vraie */
    'float nGe = clamp( 1.8 - max( nE.x, nE.y ), 0.0, 1.0 ) * smoothstep( 0.03, 0.11, nR.a ), nGr = 0.0; if ( nGe > 0.0 ) { vec2 p = nUv * nT + vTm.rg * 97.0; nGr = ( N_MOUCHES - 0.5 ) * nGe; }',
    '#ifdef N_LISSE', 'nPx.a += nGr * 2.4 * nPx.a * ( 1.0 - nPx.a ); nPx.rgb *= 1.0 + 0.60 * nGr;', '#endif',
    'nAlpha = clamp( ( nPx.a - 0.5 ) * ' + PENTE_P.toFixed(2) + ' + 0.5, 0.0, 1.0 );',
    /* sans lissage d’écran (éco), la coupe suit un grain attaché à la plante, de la taille d’un bouquet de feuilles : un bord de feuillage, pas celui d’un chou-fleur */
    '#ifdef N_LISSE', 'nAlpha *= vTm.a; if ( nAlpha < 0.10 ) discard;', '#else',
    'if ( nPx.a < max( 0.26, 0.45 + 0.9 * nGr ) || vTm.a < 0.98 && vTm.a <= nBruit() ) discard; nAlpha = 1.0; nPx.rgb *= 1.0 + 0.45 * nGr;', '#endif',
    'diffuseColor.rgb = nPx.rgb * nPx.rgb * mix( vec3( 1.0 ), vTm.rgb, smoothstep( 0.05, 0.11, nR.a ) );'
  ].join('\n');
  var PORTRAIT_FN = [
    'vec3 normal = normalize( mat3( viewMatrix ) * nNo );',
    'vec3 nonPerturbedNormal = normal;'
  ].join('\n');

  /* ---- faire les portraits : la vraie plante, vue de côté, quatre directions à la fois ---- */
  var POSE_V = ['attribute uvec2 aBloc;', 'uniform vec4 nPose;', 'uniform vec4 nPose2;', 'uniform vec3 nTeinte;', 'varying vec4 vA;', 'varying vec3 vN;', 'varying vec3 vTe;', 'varying float vBo;', G_LIRE.replace(/uniform highp usampler2D nPl;\nuniform highp float nBase;/, '').replace(/NPlante nPlante[\s\S]*?\n}\n/, ''), G_GRAPPE,
    'void main() {',
    '  NSommet s = nLire( int( aBloc.y ) * ' + PETIT * 3 + ' + int( position.x + 0.5 ) ); int j = int( aBloc.x ); float a = ( nPose.w + float( j ) ) * 0.7853982; vec2 r = vec2( cos( a ), - sin( a ) );',
    '  if ( nPose2.z <= 0.0 ) s.g.z = 0.0; if ( s.g.z > 0.0 ) { vec3 N; s.p += nGrappe( s.g, s.sort, nPose2.zw, s.n, nPose.w < 0.0 ? vec3( 0.0, 1.0, 0.0 ) : vec3( - r.y, 0.0, r.x ), N ); s.n = N; }',
    '  vec3 q = vec3( s.p.x * r.x + s.p.z * r.y, s.p.y, s.p.z * r.x - s.p.x * r.y );',         // droite, haut, vers l’œil
    '  vA = vec4( s.uv, s.vie ); vN = vec3( s.n.x * r.x + s.n.z * r.y, s.n.y, s.n.z * r.x - s.n.x * r.y ); vTe = s.bois ? nTeinte : ' + N_TON.replace(/nS\./g, 's.') + '; vBo = s.bois ? 1.0 : s.g.z > 0.0 ? - 1.0 : 0.0;',
    '  if ( nPose.w < 0.0 ) { q = vec3( s.p.x, - s.p.z, s.p.y ); vN = vec3( s.n.x, - s.n.z, s.n.y ); }',
    /* nPose : demi-largeur, bas, haut, première direction ; nPose2 : largeur et hauteur d’un portrait dans la bande, en parts de sa taille ; demi-taille (0 : pas de grappes) et proportion des grappes */
    '  gl_Position = vec4( ( float( j ) + 0.5 + 0.5 * q.x / nPose.x ) * nPose2.x * 2.0 - 1.0, ( q.y - nPose.y ) / ( nPose.z - nPose.y ) * nPose2.y * 2.0 - 1.0, - q.z / 3.0, 1.0 );',
    '}'].join('\n');
  var POSE_F = ['uniform sampler2D nImg;', 'uniform sampler2D nRel;', 'uniform float nQuoi;', 'varying vec4 vA;', 'varying vec3 vN;', 'varying vec3 vTe;', 'varying float vBo;', G_GRAIN,
    'void main() {',
    /* des aiguilles ne couvrent qu’une part d’un point de la bande : on tire au sort, à cette chance, et la moyenne des seize points rend la vraie part de ciel, à travers tous les rameaux */
    '  vec4 p = texture2D( nImg, vA.xy, - 0.4 ), r = texture2D( nRel, vA.xy ); if ( vBo < 0.5 && ( p.a - 0.25 ) / 0.75 < 0.5 + ( nHa( gl_FragCoord.xy + floor( vA.xy * 4096.0 ) ) - 0.5 ) * ( vBo < - 0.5 ? 0.96 : 0.10 + 0.86 * r.a ) ) discard;',
    '  if ( nQuoi < 0.5 ) { gl_FragColor = vec4( sqrt( min( vec3( 1.0 ), p.rgb * vTe ) ), 1.0 ); return; }',
    '  vec3 n = normalize( vN ); vec2 o = n.xy / ( abs( n.x ) + abs( n.y ) + abs( n.z ) ); if ( n.z < 0.0 ) o = ( 1.0 - abs( o.yx ) ) * vec2( o.x < 0.0 ? - 1.0 : 1.0, o.y < 0.0 ? - 1.0 : 1.0 );',
    '  gl_FragColor = vec4( o * 0.5 + 0.5, vA.w, r.b );',
    '}'].join('\n');
  /*
   * La bande est quatre fois trop fine : ses propres réductions en font la moyenne ; là où il n’y a rien, la couleur des feuilles voisines. Le soleil ne creuse pas d’ombres dans un portrait : on y
   * peint donc, une fois pour toutes, celles que les touffes se font entre elles (ce qui est en retrait de ses voisines voit moins de ciel). Sans cela, un buisson lointain n’est qu’une boule lisse.
   * Peser ces ombres (nOu.w = 2) dit de combien elles assombrissent la plante : on le lui rend, pour qu’elle ne fonce pas en devenant portrait.
   */
  var TIRAGE_F = ['uniform highp sampler2D nBande;', 'uniform highp sampler2D nProf;', 'uniform highp sampler2D nCouv;', 'uniform vec4 nOu;', 'uniform vec4 nVers;', 'uniform vec2 nTuile;',
    'float nPart( const in ivec2 p ) { ivec2 q = ivec2( nOu.xy + 0.5 ) * 2 + p * 2; return 0.25 * ( texelFetch( nCouv, q, 0 ).a + texelFetch( nCouv, q + ivec2( 1, 0 ), 0 ).a + texelFetch( nCouv, q + ivec2( 0, 1 ), 0 ).a + texelFetch( nCouv, q + ivec2( 1, 1 ), 0 ).a ); }',
    'float nFond( const in ivec2 b, const in ivec4 bo ) { return texelFetch( nProf, clamp( b, bo.xy, bo.zw ), 0 ).r; }',
    'void main() {',
    '  ivec2 p = ivec2( ( gl_FragCoord.xy - nVers.xy ) * nVers.zw ); int l = int( nOu.z + 0.5 ); vec4 c = texelFetch( nBande, p, l ), t = c;',
    /* second passage, à demi-taille : normales, creux, transparence. La couleur, déjà tirée, dit quelle part de chaque point est couverte ; au-delà du bord,
       une normale tournée vers le dehors et le haut, comme celle des dernières feuilles : sans cela, chaque arbre se cerne d’un trait noir */
    '  if ( nOu.w > 0.5 ) {',
    '    float co = nPart( p ), tr = 0.44, st = 0.0, sc = 0.0;',
    '    vec2 e = fract( ( vec2( p ) + 0.5 ) / nTuile ) * 2.0 - 1.0; vec3 n = vec3( e.x, max( e.y, - 0.2 ) * 0.9 + 0.25, sqrt( max( 0.06, 1.0 - 0.7 * dot( e, e ) ) ) );',
    '    c /= max( co, 0.02 );',
    '    ivec2 g = ivec2( 8, 8 ), u = p * g, td = ivec2( nTuile + 0.5 ) * g; ivec4 bo = ivec4( ( p.x / int( nTuile.x + 0.5 ) ) * td.x, 0, 0, td.y - 1 ); bo.z = bo.x + td.x - 1; float R = float( td.y ), so = 0.0, po = 0.0;',
    '    for ( int k = 0; k < 4; k ++ ) { float d0 = nFond( u + ivec2( 2 + 4 * ( k & 1 ), 2 + 4 * ( k >> 1 ) ), bo ); if ( d0 > 0.999 ) continue;',
    '      for ( int j = 0; j < 24; j ++ ) { float a = float( j ) * 2.3999632 + float( k ) * 0.7, r = R * ( 0.02 + 0.10 * sqrt( ( float( j ) + 0.5 ) / 24.0 ) ), d1 = nFond( u + ivec2( 4 ) + ivec2( vec2( cos( a ), sin( a ) ) * r ), bo ); so += d1 > 0.999 ? 0.0 : clamp( ( d0 - d1 ) * 6.0 / 0.13, 0.0, 1.0 ); po += 1.0; } }',
    '    float oc = po > 0.0 ? 1.0 - 0.85 * smoothstep( 0.05, 0.75, so / po ) : 1.0; if ( nOu.w > 1.5 ) { gl_FragColor = vec4( c.b, c.b * oc, co, 1.0 ); return; } c.b *= oc;',
    /* au bord d’un tronc, le vide n’est pas une feuille : à contre-jour, il luirait */
    '    if ( co < 0.12 ) { ivec2 t0 = ivec2( bo.x / 8, 0 ), t1 = ivec2( bo.zw / 8 ); for ( int j = 0; j < 9; j ++ ) { ivec2 v = clamp( p + ivec2( j % 3 - 1, j / 3 - 1 ), t0, t1 ); sc += nPart( v ); st += texelFetch( nBande, v, l ).a; } if ( sc > 0.05 ) tr = min( st / sc, 1.0 ); }',
    '    gl_FragColor = mix( vec4( n.xy / ( abs( n.x ) + abs( n.y ) + n.z ) * 0.5 + 0.5, 0.90, tr ), c, smoothstep( 0.03, 0.12, co ) ); return;',
    '  }',
    '  vec2 uv = ( vec2( p ) + 0.5 ) * exp2( float( l ) ) / vec2( textureSize( nBande, 0 ) );',
    '  for ( int k = 1; k < 8; k ++ ) { if ( t.a > 0.06 ) break; t = textureLod( nBande, uv, float( l + k ) ); }',
    '  vec3 o = t.rgb / max( t.a, 0.004 ), hz = fract( vec3( gl_FragCoord.xyx ) * 0.1031 ); hz += dot( hz, hz.yzx + 33.33 ); vec4 f = textureLod( nBande, uv, float( l + 2 ) ); if ( f.a > 0.05 ) { const vec3 w = vec3( 0.30, 0.59, 0.11 ); o *= clamp( 1.0 + 1.6 * ( 1.0 - dot( f.rgb, w ) / ( f.a * max( dot( o, w ), 0.01 ) ) ), 0.45, 1.8 ); } o *= 0.90 + 0.20 * fract( ( hz.x + hz.y ) * hz.z );',     // les touffes se détachent les unes des autres, et chaque point a son grain
    '  gl_FragColor = vec4( o, c.a );',
    '}'].join('\n');

  /* ---- au pied de chaque buisson, de près comme de loin, l’ombre du contact : le ciel que ses feuilles cachent au sol. Au-delà de la carte d’ombres proche s’y ajoute une ombre douce, couchée du bon côté ; en éco, où il n’y a pas de carte, celle des arbres proches aussi, tronc compris ---- */
  var PIED_V = ['attribute uint aPlante;', 'uniform vec4 nCase[ N_CASES ];', 'uniform vec3 uLumDir;', 'uniform vec3 uLumCoul;', 'uniform vec3 uCielE;', 'uniform vec4 nPortee;', 'uniform highp sampler2D uPhoto;', 'varying vec4 vO;', 'varying vec4 vT;',
    G_LIRE.replace(/uniform highp usampler2D nSo;/, '').replace(/NSommet nLire[\s\S]*?\n}\n/, ''), G_SOL,
    'float soleilSur( const in vec2 g ) { return max( ( uLumDir.y - dot( g, uLumDir.xz ) ) / length( vec3( g, 1.0 ) ), 0.0 ); }',
    'void main() {',
    '  NPlante q = nPlante( int( aPlante & 16777215u ) ); int i = int( position.x + 0.5 ); vec2 c = vec2( i == 1 || i == 2 || i == 4 ? 1.0 : - 1.0, i == 2 || i == 4 || i == 5 ? 1.0 : - 1.0 ), pe; bool ar = q.genre == 0;',
    '  float d = length( q.o - uOeil ), r = length( q.w ) * nCase[ q.va * 3 + 1 ].z * ( ar ? 0.80 : 0.95 ), hz = length( uLumDir.xz ), lo, l0, l1;',
    /* co : ce que l’ombre d’un mètre de haut couvre de sol ; l0, l1 : où commence et finit celle du feuillage, depuis le pied */
    '  vec2 e = hz > 0.02 ? - uLumDir.xz / hz : vec2( 1.0, 0.0 ); float hp = nSol( q.o.xz, pe ), pr = 1.0 - qPres( q.o.xz ), ec = 0.0, bo = 0.08, et = float( aPlante >> 24 ) / ' + ETAGES + '.0; bool pl = ! ar && pr < 0.02;',
    /* sous la carte d’ombres proche, il ne reste que l’ombre du contact : un disque, posé sur le plan moyen du sol autour du pied (ec : ce que le sol s’en écarte ; bo : sa plus haute bosse, en mètres), et resserré au bord d’un talus, où il flotterait devant la pente. Tendu d’un coin à l’autre, il coupait les rameaux d’un trait sur un talus */
    '  if ( pl ) { vec2 a = vec2( 0.75 * r, 0.0 ), b; float x0 = nSol( q.o.xz - a, b ), x1 = nSol( q.o.xz + a, b ), z0 = nSol( q.o.xz - a.yx, b ), z1 = nSol( q.o.xz + a.yx, b ), mx = 0.5 * ( x0 + x1 ), mz = 0.5 * ( z0 + z1 ), y = max( hp, 0.5 * ( mx + mz ) ); pe = vec2( x1 - x0, z1 - z0 ) / ( 1.5 * r ); ec = max( y - hp, max( abs( mx - y ), abs( mz - y ) ) ) / r; x0 = 1.0 - 0.45 * smoothstep( 0.05, 0.20, ec ); r *= x0; bo += clamp( 1.5 * ( max( mx, mz ) - y ) * x0 * x0, 0.0, 0.12 ); hp = y; }',
    '  float co = 1.0 / max( uLumDir.y / max( hz, 0.02 ) + dot( pe, e ), ar ? 0.30 : 0.22 );',
    '  if ( ar ) { l0 = 0.42 * q.h * co - r; l1 = 0.86 * q.h * co + 0.55 * r; } else { lo = max( 0.0, q.h * 0.85 * co - 0.45 * r ); l0 = - r; l1 = pl ? r : r + lo; }',
    '  float a0 = ar ? min( l0, - 0.3 ) : l0, me = 0.5 * ( l0 + l1 ), de = 0.5 * ( l1 - l0 ), s = c.x < 0.0 ? ( ar ? a0 : me - de * 1.2 ) : me + de * 1.2, t = c.y * r * 1.2; vec2 p = q.o.xz + e * s + vec2( e.y, - e.x ) * t;',
    /*
     * Ce que l’ombre retire au sol, œil compris (voir qOeil) : ce que lui donne le soleil. Donc peu de chose sur une pente qui lui tourne le dos, et rien là où la photo, éclairement cuit (JOUR_F), est déjà à
     * l’ombre du relief ou des bois : deux ombres l’une sur l’autre faisaient un trou noir. Au-delà du carré, la photo et sa pente se lisent au reflet.
     */
    '  vec2 pm = pe, mi = q.o.xz + e * me;',
    '  if ( qDehors( mi ) > 0.0 ) { mi = qReflet( mi ); pm = 0.5 * vec2( qRelief( mi + vec2( 1.0, 0.0 ) ) - qRelief( mi - vec2( 1.0, 0.0 ) ), qRelief( mi + vec2( 0.0, 1.0 ) ) - qRelief( mi - vec2( 0.0, 1.0 ) ) ); }',
    '  float cu = textureLod( uPhoto, mi * uRelU.w, 1.0 ).g, au = min( cu * cu / max( mix( uLumDir.y, soleilSur( pm ), 0.7 ), 0.03 ), 1.0 );',
    '  vec3 lu = vec3( 0.2126, 0.7152, 0.0722 ); float ci = dot( uCielE, lu ), so = dot( uLumCoul, lu ) * soleilSur( pe ) * au, k = 0.95 * ( 1.0 - pow( ci / max( ci + so, 1e-4 ), 0.41 ) ), fin = ar ? 62.0 : nPortee.y * 0.86;',
    '  float kz = ( 1.0 - smoothstep( fin * 0.72, fin, d ) ) * ( 1.0 - smoothstep( 0.9, 1.7, length( pe ) ) ), ke = ar ? 0.0 : 0.40 * kz * ( 1.0 - smoothstep( 0.6, 1.0, length( pe ) ) ); k *= pr * kz;',
    '  if ( k > 0.02 ) k *= qJour( q.o + vec3( 0.0, ar ? 0.5 * q.h : 0.6, 0.0 ) ).x;',
    '  vO = vec4( 0.0 ); vT = vec4( 0.0 ); if ( max( k, ke ) < 0.02 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }',
    /* où le sol quitte la pente du pied, paroi ou talus, elle s’éteint : une plante au pied d’une falaise y dessinait une grotte */
    '  vec2 g = p - q.o.xz, pf; float h = pl ? hp + dot( pe, g ) : nSol( p, pf ); kz = 1.0 - ( pl ? smoothstep( 0.18, 0.40, ec ) : smoothstep( 0.4, 1.0, abs( h - q.o.y - dot( pe, g ) ) / max( length( g ), 0.6 ) ) );',
    '  vec3 v = vec3( p.x, h + ( pl ? 0.02 : 0.05 ) + 0.0025 * d, p.y ) - uOeil; kz *= dot( mTraverse( v, uOeil.y ), vec3( 0.3334 ) ); k *= kz; ke *= kz; if ( et > 0.0 ) { k = 1.0 - pow( 1.0 - k, 1.0 / ' + ETAGES + '.0 ); ke = 1.0 - pow( 1.0 - ke, 1.0 / ' + ETAGES + '.0 ); } vO = vec4( ( s - me ) / de, t / r, k * ( ar ? 0.72 : 1.0 ), ar ? 1.0 : - ke ); vT = vec4( s, t, ar ? max( 0.05, 0.016 * q.h ) : r, max( 0.0, l0 + r ) );',
    /* rapproché de l’œil comme s’il était plus haut de cette bosse, sans bouger à l’écran : elle ne le perce pas. En une seule couche, il barrait les tiges d’un trait ; d’étage en étage (et : lequel, de 0 à 1), il s’y fond */
    '  float H = - dot( v, normalize( vec3( - pe.x, 1.0, - pe.y ) ) ); if ( pl && H > 0.4 ) v *= 1.0 - bo * ( et > 0.0 ? et : 0.5 ) / H;',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * v, 1.0 );',
    '}'].join('\n');
  var PIED_F = ['varying vec4 vO;', 'varying vec4 vT;', 'uniform sampler2D uBruit;',
    'void main() {',
    '  float q = length( vO.xy ), a = 1.0 - smoothstep( vO.w > 0.5 ? 0.55 : 0.30, 1.10, vO.w > 0.5 ? q + 0.5 * ( texture2D( uBruit, vT.xy * 0.11 + vT.zz * 3.0 ).x - 0.5 ) : q );',
    '  if ( vO.w > 0.5 ) a = max( a, ( 1.0 - smoothstep( vT.z * 0.7, vT.z * 1.3 + 0.03, abs( vT.y ) ) ) * smoothstep( - 0.10, 0.05, vT.x ) * ( 1.0 - smoothstep( vT.w, vT.w + 0.4, vT.x ) ) );',
    '  gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 - ( 1.0 - vO.z * a ) * ( 1.0 - max( - vO.w, 0.0 ) * ( 1.0 - smoothstep( 0.35, 1.05, length( vT.xy ) / vT.z ) ) ) );',
    '}'].join('\n');

  /* ---- ombres : la même maille, vue par le soleil ---- */
  var OMBRE_V = ['attribute uvec2 aBloc;', 'uniform vec4 uCarre;', 'uniform vec4 nClair[ N_VARIANTES ];', 'varying vec3 vA;', G_LIRE, G_GRAPPE,
    'void main() {',
    '  NSommet s = nLire( int( aBloc.y ) * ' + PETIT * 3 + ' + int( position.x + 0.5 ) ); NPlante q = nPlante( int( aBloc.x & 16777215u ) );',
    '  vA = vec3( s.uv, s.bois ? 1.0 : 0.0 ); vec3 p = q.o + nTourner( vec3( s.p.x, s.p.y * q.h, s.p.z ), q.w );',
    '  if ( s.g.z > 0.0 ) { vec3 N; p += nGrappe( s.g, s.sort, nClair[ q.va ].zw * vec2( sqrt( q.h ), 1.0 ), nTourner( s.n, normalize( q.w ) ), vec3( viewMatrix[ 0 ].z, viewMatrix[ 1 ].z, viewMatrix[ 2 ].z ), N ); }',
    '  gl_Position = projectionMatrix * ( viewMatrix * vec4( p.x + uCarre.x, p.y, p.z + uCarre.y, 1.0 ) );',
    '}'].join('\n');
  var OMBRE_F = 'uniform sampler2D nImg;\nvarying vec3 vA;\nvoid main() { if ( vA.z < 0.5 && texture2D( nImg, vA.xy ).a < 0.60 ) discard; gl_FragColor = vec4( 1.0 ); }';

  /*
   * La carte d’ombres n’a qu’un point tous les six à dix centimètres : l’ombre d’un arbre ou d’un buisson y est celle de son portrait, découpé et dressé face au soleil ; et, quand le soleil est haut,
   * celle de son portrait vu d’en haut, couché dans le houppier. Deux triangles au lieu de cent quarante. De près comme de loin : quand un arbre passait d’un modèle à l’autre selon sa distance, son ombre
   * changeait de dessin sous les roues à chaque nouvelle carte, tous les huit mètres.
   */
  var OMBRE_P = ['attribute uint aPlante;', 'uniform vec4 uCarre;', 'uniform vec4 nCase[ N_CASES ];', 'varying vec2 vU;', G_LIRE.replace(/uniform highp usampler2D nSo;/, '').replace(/NSommet nLire[\s\S]*?\n}\n/, ''),
    'void main() {',
    '  NPlante q = nPlante( int( aPlante & 16777215u ) ); int i = int( position.x + 0.5 ); vec2 c = vec2( i == 1 || i == 2 || i == 4 ? 1.0 : 0.0, i == 2 || i == 4 || i == 5 ? 1.0 : 0.0 ), g; float W = length( q.w ); vec2 cs = q.w / W;',
    '  vec4 a = nCase[ q.va * 3 ], b = nCase[ q.va * 3 + 1 ], e = nCase[ q.va * 3 + 2 ]; vec2 v = vec2( viewMatrix[ 0 ].z, viewMatrix[ 2 ].z ); v /= max( length( v ), 0.001 ); vec3 p;',
    '  if ( ( ( aPlante >> 24 ) & 1u ) == 1u ) { g = vec2( c.x * 2.0 - 1.0, 1.0 - 2.0 * c.y ) * ( b.z * W ); p = vec3( g.x * cs.x - g.y * cs.y, 0.62 * q.h, g.x * cs.y + g.y * cs.x ); vU = a.zw + c * vec2( e.y, e.y * N_FORME ); }',
    '  else { int k = int( floor( atan( v.x * cs.x + v.y * cs.y, v.y * cs.x - v.x * cs.y ) * 1.2732395 + 8.5 ) ) & 7; p = vec3( v.y, 0.0, - v.x ) * ( ( c.x * 2.0 - 1.0 ) * b.z * W ); p.y = mix( b.w, e.x, c.y ) * q.h; vU = a.xy + vec2( ( float( k & 3 ) + ( k < 4 ? c.x : 1.0 - c.x ) ) * b.x, c.y * b.y ); }',
    '  p += q.o; gl_Position = projectionMatrix * ( viewMatrix * vec4( p.x + uCarre.x, p.y, p.z + uCarre.y, 1.0 ) );',
    '}'].join('\n');
  var OMBRE_PF = 'uniform sampler2D nPortC;\nvarying vec2 vU;\nvoid main() { if ( texture2D( nPortC, vU ).a < 0.46 ) discard; gl_FragColor = vec4( 1.0 ); }';

  /* ---- l’herbe : des touffes que la carte graphique plante elle-même ---- */
  /*
   * Une grille du monde au pas de 25 cm : chaque case a sa touffe, toujours la même. Tout près (N_PRES), toutes les cases, deux plans croisés ; plus loin, une case sur quatre,
   * un plan tourné vers l’œil : ces touffes-là existent aussi tout près, au même endroit. Une touffe qui n’a pas lieu d’être (roche, piste, eau) se réduit à rien.
   * Leur dessin est celui des herbes de l’image des plantes, photographiées brin par brin ; leur teinte vient pour moitié de la photo du sol.
   */
  var HERBE_V = ['attribute uvec2 aBloc;', '#ifndef N_PRES', 'uniform highp usampler2D uNat;', 'uniform int nNature[ 16 ];', '#endif', 'uniform highp sampler2D uFenT;', 'uniform sampler2D uBruit;', 'uniform sampler2D nMasque;',
    'uniform vec4 nGazon;',                                    // premier cercle (m), portée (m), humidité, verdeur de la saison
    'uniform vec2 nPousse[ 14 ];', 'uniform vec4 nEspece[ 24 ];',    // par nature : part, taille ; par espèce : largeur, hauteur (m), souplesse, part de sa propre couleur ; cette couleur ; son dessin dans l’image (coin du bas, taille)
    'varying vec4 vUv;', 'varying vec3 vTe;', 'flat varying vec3 vMo;', 'uniform vec3 nMoyenne[ 8 ];', G_TEINTE_U, 'GCOULEUR', G_SOL, G_VENT, G_TRACE, G_TEINTE,
    'uint nHasard( const in ivec2 p ) { uvec2 q = uvec2( p ) * uvec2( 1597334673u, 3812015801u ); uint h = ( q.x ^ q.y ) * 1597334677u; h ^= h >> 15; h *= 2246822519u; return h ^ ( h >> 13 ); }'
  ].join('\n');
  var HERBE_VM = [
    'int nI = int( position.x + 0.5 );',
    '#ifdef N_PRES',
    '  int nT = nI / 12, nK = nI - nT * 12; ivec2 g = ivec2( aBloc ) * 16 + ivec2( nT & 15, nT >> 4 ); uint hg = nHasard( ( g >> 1 ) + 7919 ), h = nHasard( g );',
    '  bool nVieux = int( hg & 3u ) == ( g.x & 1 ) + 2 * ( g.y & 1 );',
    '#else',
    '  int nT = nI / 6, nK = nI - nT * 6; ivec2 gg = ivec2( aBloc ) * 8 + ivec2( nT & 7, nT >> 3 ); uint hg = nHasard( gg + 7919 ); ivec2 g = gg * 2 + ivec2( hg & 1u, ( hg >> 1 ) & 1u ); uint h = nHasard( g );',
    '#endif',
    'vec4 r = vec4( h & 255u, ( h >> 8 ) & 255u, ( h >> 16 ) & 255u, h >> 24 ) / 255.0; float r5 = fract( r.x * 7.7 + r.w * 3.3 );',
    'vec2 nP = ( vec2( g ) + 0.1 + 0.8 * r.xy ) * 0.25; float nD = distance( nP, uOeil.xz ), nTa;',
    '#ifdef N_PRES',
    '  nTa = nVieux ? 1.0 - smoothstep( nGazon.x * 0.86, nGazon.x * 0.98, nD ) : 1.0 - smoothstep( nGazon.x * ( 0.40 + 0.45 * r.z ), nGazon.x * ( 0.52 + 0.45 * r.z ), nD );',
    '#else',
    '  nTa = smoothstep( nGazon.x * 0.78, nGazon.x * 0.90, nD ) * ( 1.0 - smoothstep( nGazon.y * ( 0.50 + 0.38 * r.z ), nGazon.y * ( 0.62 + 0.38 * r.z ), nD ) );',
    '#endif',
    /* sa portée s’arrête avant le bord du carré, où l’on ne va pas */
    'nTa *= step( 0.5, min( min( nP.x, nP.y ), uCarre.z - max( nP.x, nP.y ) ) );',
    /* la nature du sol, et s’il est tassé */
    'int na; float tas = 0.0, dans = nDans( nP );',
    '#ifndef N_PRES', 'if ( dans > 0.5 )', '#endif', '{ vec2 q = texelFetch( uFenT, ivec2( floor( nP * 8.0 + 0.5 ) ) & 511, 0 ).rg; na = int( q.r * 255.0 + 0.5 ); tas = q.g; }',
    /* hors de la fenêtre fine, la carte à 2 m du décor donne une couche de matière : nNature dit de quelle nature */
    '#ifndef N_PRES', 'else { vec2 w = nP * uRelU.w * vec2( textureSize( uNat, 0 ) ); uint k = texelFetch( uNat, ivec2( w ), 0 ).r; ivec2 f = ivec2( step( 0.5, fract( w ) ) ); na = nNature[ int( ( k >> uint( 4 * ( f.x + 2 * f.y ) ) ) & 15u ) ]; }', '#endif',
    'na = min( na, 13 ); vec2 ma = textureLod( nMasque, nP * 0.0078125, 0.0 ).rg;',
    /* de larges plaques, des îlots de quelques mètres : drue dedans, presque rien entre deux ; nPousse.x est la part du terrain couverte */
    'vec4 br = textureLod( uBruit, nP * 0.0131 + 0.3, 0.0 ), bf = textureLod( uBruit, nP * 0.0417 + 0.61, 0.0 ), bp = textureLod( uBruit, nP * 0.143, 0.0 );',
    'float nCv = nPousse[ na ].x, nSe = mix( 0.86, 0.10, nCv ), nPa = ( 0.03 + 0.92 * smoothstep( nSe - 0.05, nSe + 0.09, br.x * 0.30 + bf.y * 0.38 + bp.x * 0.32 ) ) * step( 0.001, nCv );',
    'if ( ma.r < 0.5 ) nPa = ma.g < 0.5 && dans > 0.5 && na == 7 ? 0.55 : 0.0;',              // sur la piste, seulement la bande du milieu, là où le sol lui-même la dit en herbe
    /* les voisines se ressemblent : l’espèce vient surtout de l’îlot */
    'float nVert = clamp( nGazon.w + ( br.z + bf.x - 1.0 ) * 1.1 + ( nGazon.z - 0.3 ) * 0.4 + ( na == 7 ? 0.30 : 0.0 ), 0.0, 1.0 ), e0 = r5, e1 = step( bp.y * 0.6 + r.w * 0.4, 0.5 );',
    'int nEs = e0 < nVert * 0.55 ? int( e1 ) : e0 < nVert * 0.80 + 0.03 ? 6 : e0 > 0.95 ? 7 : e0 > 0.95 - 0.55 * smoothstep( 0.55, 0.85, bf.w ) ? 4 + int( e1 ) : 2 + int( e1 );',
    'if ( ma.r < 0.5 ) nEs = r.w < 0.5 ? 1 : 2;',
    'vec4 nEp = nEspece[ nEs * 3 ], nCo = nEspece[ nEs * 3 + 1 ], nIm = nEspece[ nEs * 3 + 2 ];',
    'if ( r.z * 0.97 + 0.01 > nPa || nTa < 0.06 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }',
    /* sa taille : ce que dit le fondu, et la pente la réduit aussi ; toute la touffe rapetisse, elle ne s’écrase pas */
    'vec2 nPe; float nY = nSol( nP, nPe ), nRa = length( nPe ), nPres = nTa * ( 1.0 - smoothstep( 1.00, 1.70, nRa * ( 0.75 + 0.5 * r.x ) ) ); if ( nPres < 0.06 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; } nPe *= min( 1.0, 0.6 / max( nRa, 0.01 ) );',
    'float co = max( min( 1.0, tas * 1.3 ), nCouche( nP ) ), nTm = ( 0.46 + 0.86 * r5 * r5 + 0.34 * bp.z ) * nPousse[ na ].y * nPres * ( ma.r < 0.5 ? 0.55 : 1.0 ), nH = nEp.y * nTm, nW = nEp.x * ( 0.30 + 0.70 * nTm ) * ( 0.82 + 0.40 * r.z ) / sqrt( 1.0 + 0.5 * nRa * nRa ) * ( r.x < 0.5 ? - 1.0 : 1.0 );',
    '#ifdef N_PRES',
    '  int nQ = nK < 6 ? 0 : 1; nK -= 6 * nQ; float an = r.w * 3.1416 + float( nQ ) * 1.45;',
    '#else',
    '  vec2 vo = nP - uOeil.xz; float an = atan( vo.x, - vo.y ) + ( r.w - 0.5 ) * 1.3; nW *= 1.20; nH *= 1.16;',
    '#endif',
    'vec2 nC = vec2( nK == 1 || nK == 2 || nK == 4 ? 0.5 : - 0.5, nK == 2 || nK == 4 || nK == 5 ? 1.0 : 0.0 ), ax = vec2( cos( an ), sin( an ) ), nPg;',
    /* sous une roue, l’herbe est peignée : les deux plans s’alignent, l’un derrière l’autre, et se couchent du même côté que leurs voisins ; en travers, ils feraient des croix */
    '{ float ac = 6.2832 * bf.z + ( r.w - 0.5 ) * 1.2; vec2 q = vec2( cos( ac ), sin( ac ) ); nPg = vec2( - q.y, q.x ); ax = normalize( mix( ax, dot( ax, q ) < 0.0 ? - q : q, co ) ); }',
    'vec3 transformed = vec3( nP.x + ax.x * nC.x * nW, nY - 0.030 * ( 1.0 - co ) * min( 1.0, nTm ), nP.y + ax.y * nC.x * nW );',
    '#ifdef N_PRES', '  transformed.xz += nPg * ( co * max( nH, 0.20 * nTm ) * ( 0.10 - 0.55 * float( nQ ) ) );', '#endif',
    'transformed.y += dot( nPe, transformed.xz - nP );',
    /* penchée au hasard, poussée par les rafales, couchée sous les roues */
    'float ra = nRafale( nP ); vec2 li = ( r.xy - 0.5 ) * 0.42 + nVent.xy * ( nEp.z * ( nForce.x * ( 0.5 + ra ) + nForce.y * ra ) * ( 1.0 + 0.35 * sin( nVent.w * 8.148506 + dot( nP, vec2( 5.1, 3.7 ) ) ) ) * 1.6 );',
    /* vue d’en haut, elle se penche à l’opposé de l’œil : on n’en voit jamais la tranche */
    '{ vec2 ve = nP - uOeil.xz, no = vec2( - ax.y, ax.x ); li += no * ( dot( no, ve ) / max( nD, 0.01 ) * 1.15 * clamp( ( uOeil.y - nY ) / max( nD, 0.5 ), 0.0, 1.0 ) ); }',
    'li = mix( li, nPg * 1.5, co ); vec2 nDe = li * ( nC.y * mix( nH, max( nH, 0.20 * nTm ), co ) * 0.62 ); float nLi = min( length( li ), 1.6 );',
    'transformed.y += nC.y * nH * ( 1.0 - 0.93 * co ) / sqrt( 1.0 + nLi * nLi * 0.6 ) + co * ( dot( nPe, nDe ) + 0.022 + 0.012 * r.y ); transformed.xz += nDe;',
    'transformed -= uOeil;',
    'vec3 objectNormal = normalize( vec3( - nPe.x * 0.4, 1.0, - nPe.y * 0.4 ) + vec3( - ax.y, 0.0, ax.x ) * ( ( r.y - 0.5 ) * 0.5 ) );',
    'vUv = vec4( nIm.x + ( nC.x + 0.5 ) * nIm.z, nIm.y - nC.y * nIm.w, mix( nC.y, 0.75, co ), 1.0 - 0.34 * co ); vMo = nMoyenne[ nEs ];',
    /* sous les arbres, l’herbe morte se défait et brunit, comme la litière */
    '{ vec3 so = nTeinteSol( nP ); float bo = smoothstep( 1.5, 5.0, textureLod( uTeinte, nP * uRelU.w, 0.0 ).a * 31.875 ); vTe = mix( so * 1.45, nCo.rgb, nEp.w * ( 1.0 - 0.45 * co ) ) * ( 0.78 + 0.44 * r.x ) * mix( vec3( 1.0 ), vec3( 0.62, 0.62, 0.58 ), bo ); }'
  ].join('\n');
  var HERBE_F = ['uniform sampler2D nImg;', 'varying vec4 vUv;', 'varying vec3 vTe;', 'flat varying vec3 vMo;', 'float nAlpha;', feuille(1)].join('\n');
  var HERBE_FC = [
    'vec4 nPx = texture2D( nImg, vUv.xy, - 0.5 ); float nA0 = ( nPx.a - 0.25 ) / 0.75, nNet = 1.0 / max( fwidth( nA0 ), 0.0001 );',
    'nAlpha = clamp( ( nA0 - 0.5 ) * clamp( nNet, 1.0, 1.35 ) + 0.5, 0.0, 1.0 ) * smoothstep( 0.30, 0.90, length( vViewPosition ) );',
    '#ifdef N_LISSE', 'if ( nAlpha < 0.10 ) discard;', '#else', 'if ( min( 1.0, nA0 * 2.0 ) * smoothstep( 0.30, 0.90, length( vViewPosition ) ) < 0.5 ) discard; nAlpha = 1.0;', '#endif',
    'diffuseColor.rgb = min( nPx.rgb * vMo, vec3( 2.6 ) ) * vTe;',
    '#ifndef N_LISSE', 'diffuseColor.rgb *= mix( 0.25, 1.0, clamp( nA0, 0.0, 1.0 ) );', '#endif'
  ].join('\n');

  /* ---- les roches ---- */
  /*
   * nPl, pour une roche : la place, la forme (0..31), son hasard, la mousse (0..3), l’assise (voir les plantes), la couche du sol à son pied, le cap, et l’échelle de chaque axe (la maille
   * est rangée à la taille 1). nRocF[forme] : couche de la matière (et un quart : rhyolite), part de son dessin, clarté, finesse du dessin (multiplie les mètres : 1,7 pour un galet).
   */
  /* la couleur que le décor donne ici, de près, à la couche n : celle de la matière, un peu celle de la photo */
  var G_TERRE = [
    'vec3 nTerre( const in vec2 g, const in int n ) {',
    '  vec2 uv = g * uRelU.w; vec4 so = textureLod( uSolT, uv, 0.0 ); vec3 a = mix( qCourbe( qRvb( textureLod( uPhoto, uv, 0.0 ).r, textureLod( uTeinte, uv, 0.0 ).rg ) ), qCourbe( qRvb( so.r, so.gb ) ), so.a ), m = uMatM[ n ].rgb;',
    '  float lm = qClarte( m ), lt = qClarte( a ) + 1e-4; return mix( m, a * clamp( lt, lm * 0.45, lm * 1.80 ) / lt, uMatR[ n ].x * ( 1.0 - 0.55 * so.a ) );',
    '}'
  ].join('\n');
  var G_COUCHES = 'GCOUCHES\nuniform vec4 uMatM[ Q_COUCHES ];\nuniform vec4 uMatR[ Q_COUCHES ];';
  var G_ROCHE = [
    'struct NRoche { vec3 o; vec3 e; float cap; int forme; float ha; float mousse; float assise; int couche; };',
    'NRoche nRoche( const in int id ) {',
    '  NRoche q; uvec4 v = texelFetch( nPl, ivec2( id & 1023, id >> 10 ), 0 ); q.o = vec3( float( v.x & 262143u ) / ' + CRANS + '.0 - ' + RECUL + '.0, float( v.z & 65535u ) * 0.02 + nBase, float( v.y & 262143u ) / ' + CRANS + '.0 - ' + RECUL + '.0 );',
    '  q.e = 0.02 * exp( vec3( ( v.z >> 16 ) & 1023u, v.w & 1023u, ( v.w >> 10 ) & 1023u ) * ' + (LOG_R / 1023).toExponential(7) + ' ); q.cap = float( ( v.y >> 18 ) & 4095u ) * 1.5339808e-3;',
    '  q.forme = int( ( v.x >> 18 ) & 31u ); q.ha = float( ( v.x >> 23 ) & 31u ) / 31.0; q.couche = int( v.x >> 28 ); q.mousse = float( v.y >> 30 ); q.assise = float( ( v.w >> 20 ) & 255u ) * 0.01 - 1.28;',
    '  return q;',
    '}'
  ].join('\n');
  var ROCHE_V = ['attribute uvec2 aBloc;', 'uniform vec4 nSeuilR;', 'uniform vec4 nRocF[ N_ROCHES ];', 'varying vec3 vP;', 'varying vec3 vNl;', 'varying vec4 vUv;', 'varying vec4 vSo;', 'varying vec4 vI;', 'varying vec4 vTs;', G_COUCHES, G_TEINTE_U, 'GCOULEUR',
    G_LIRE.replace(/NPlante nPlante[\s\S]*?\n}\n/, ''), G_ROCHE, G_PORTEE, G_SOL, G_TEINTE, G_TERRE].join('\n');
  var ROCHE_VM = [
    'int nNiv = int( ( aBloc.x >> 24 ) & 3u ), nFo; NRoche q = nRoche( int( aBloc.x & 16777215u ) ); nFo = q.forme;',
    'NSommet nS = nLire( int( aBloc.y ) * ' + PETIT * 3 + ' + int( position.x + 0.5 ) ); q.o.y += q.assise * ( 1.0 - nDans( q.o.xz ) ); vec3 nO = q.o - uOeil;',
    'float nTa = max( q.e.x, max( q.e.y, q.e.z ) ), nD = length( nO ); float nFi = nNiv == 2 ? nRentre( nD, min( nSeuilR.z * nTa, nSeuilR.w ) ) : 1.0;',
    'vP = nS.p * q.e; vNl = nS.n / q.e; vec2 cs = vec2( cos( q.cap ), sin( q.cap ) ); vec3 nL = nTourner( vP, cs ) * nFi; vec3 objectNormal = nTourner( normalize( vNl ), cs );',
    /* le dessous est plat, le terrain ne l’est pas : du côté de la pente, le pied descend jusqu’au sol */
    'vec2 nG = q.o.xz + nL.xz, nPe; float nHs = nSol( nG, nPe ); if ( nS.p.y < - 0.004 ) { float bas = clamp( nHs - 0.07 - q.o.y - nL.y, - 1.5 * nTa, 0.0 ) * nFi; nL.y += bas; vP.y += bas; } vI = vec4( cs, float( nFo ) + 0.25 * q.mousse, q.ha ); vUv = vec4( nS.uv, q.o.y + nL.y - nHs, nTa ); nG = qReflet( nG ); vSo = vec4( nTeinteSol( nG ), nD ); vTs = vec4( nTerre( nG, min( q.couche, Q_COUCHES - 1 ) ), nFi < 0.02 ? 0.0 : float( aBloc.x >> 26 ) / 63.0 );'
  ].join('\n');
  var ROCHE_F = ['uniform mediump sampler2DArray nRoches;', 'uniform sampler2D mGrain;', 'uniform vec4 nRocF[ N_ROCHES ];', 'uniform vec4 nMouille;', 'varying vec3 vP;', 'varying vec3 vNl;', 'varying vec4 vUv;', 'varying vec4 vSo;', 'varying vec4 vI;', 'varying vec4 vTs;',
    'float nCreux; float nEau;', G_BRUIT_F, 'GMATIERE',
    'vec3 nPencher( const in vec3 n, const in int plan, const in vec2 s ) { return plan == 1 ? n + vec3( 0.0, s.y, - s.x ) : plan == 2 ? n + vec3( - s.x, s.y, 0.0 ) : vec3( n.x - s.x * n.y, n.y, n.z - s.y * n.y ); }'
  ].join('\n');
  var ROCHE_FC = [
    'vec3 q0 = dFdx( vP ), q1 = dFdy( vP ); vec2 s0 = dFdx( vUv.xy ), s1 = dFdy( vUv.xy ); if ( vTs.a < 0.98 && vTs.a <= nBruit() ) discard;',
    'int nFo = int( vI.z + 0.05 ); vec4 nRf = nRocF[ nFo ]; bool rouge = fract( nRf.x ) > 0.1, galet = nRf.w > 1.2; vec4 nAt = vec4( texture( nRoches, vec3( vUv.xy, 0.0 ) ).rg, texture( nRoches, vec3( vUv.xy, 1.0 ) ).rg ); float dist = vSo.w;',
    'vec3 nl = normalize( vNl ); { float dt = sign( s0.x * s1.y - s0.y * s1.x ); vec3 T = normalize( q0 * s1.y - q1 * s0.y + 1e-7 ) * dt, B = normalize( q1 * s0.x - q0 * s1.x + 1e-7 ) * dt; vec2 r = nAt.rg * 2.0 - 1.0; nl = normalize( nl * sqrt( max( 0.05, 1.0 - dot( r, r ) ) ) + T * r.x - B * r.y ); }',
    /* la matière du sol, contre la face la plus proche ; entre deux faces, les deux */
    'vec3 w = abs( nl ); w = w * w; w *= w; int p1 = w.y >= w.x && w.y >= w.z ? 0 : w.x >= w.z ? 1 : 2, p2 = p1 == 0 ? ( w.x >= w.z ? 1 : 2 ) : p1 == 1 ? ( w.y >= w.z ? 0 : 2 ) : ( w.y >= w.x ? 0 : 1 );',
    'float w1 = p1 == 0 ? w.y : p1 == 1 ? w.x : w.z, w2 = p2 == 0 ? w.y : p2 == 1 ? w.x : w.z, nk = w2 / ( w1 + w2 );',
    'vec3 pa = vP * nRf.w; int ch = min( int( nRf.x + 0.5 ), Q_COUCHES - 1 ); float loin = smoothstep( 9.0, 26.0, dist ) - ( 1.0 - smoothstep( 1.4, 4.5, dist ) ), rr = ( floor( vI.w * 8.9 ) + 0.3 ) / 9.0;',
    '#define N_PLAN( p, v ) ( p == 0 ? ( v ).xz : p == 1 ? vec2( ( v ).z, - ( v ).y ) : vec2( ( v ).x, - ( v ).y ) )',
    'vec3 d0 = q0 * nRf.w, d1 = q1 * nRf.w; QMatiere m; vec2 off = vec2( vI.w * 17.0, vI.w * 29.0 ); qMatiere( ch, N_PLAN( p1, pa ) + off, N_PLAN( p1, d0 ), N_PLAN( p1, d1 ), rr, loin, m );',
    'vec3 np = nPencher( nl, p1, m.s * nRf.y );',
    '#ifndef N_ECO',
    'if ( nk > 0.18 && dist < 40.0 ) { QMatiere m2; qMatiere( ch, N_PLAN( p2, pa ) + off.yx, N_PLAN( p2, d0 ), N_PLAN( p2, d1 ), rr, loin, m2 ); float k = smoothstep( 0.18, 0.5, nk ) * 0.5; k = smoothstep( 0.0, 1.0, clamp( k * 2.0 + ( m2.h - m.h ) * 0.5 * k * 2.0, 0.0, 1.0 ) ) * 0.5;',
    '  m.c = mix( m.c, m2.c, k ); m.h = mix( m.h, m2.h, k ); m.a = mix( m.a, m2.a, k ); m.r = mix( m.r, m2.r, k ); np = mix( np, nPencher( nl, p2, m2.s * nRf.y ), k ); }',
    '#endif',
    /* trois bruits lents, étalés comme celui du sol */
    'vec2 nq = vP.xz * 0.21 + vI.w * 3.0 + vP.y * vec2( 0.13, - 0.11 ); vec3 br = clamp( ( vec3( texture2D( mGrain, nq ).a, texture2D( mGrain, nq.yx * 1.31 + 0.37 ).a, texture2D( mGrain, nq * 0.83 + 0.71 ).a ) - 0.5 ) * 1.6 + 0.5, 0.0, 1.0 );',
    'vec3 moy = uMatM[ ch ].rgb; float lm = qClarte( moy ), ls = qClarte( vSo.rgb ) + 1e-4;',
    /* une roche a la couleur du pays où elle affleure : la matière, un peu de la photo (la rhyolite, sous les pins, y perdrait son rouge) ; et chacune la sienne */
    'vec3 alb = mix( moy, vSo.rgb * clamp( ls, lm * 0.7, lm * 1.35 ) / ls, rouge ? 0.12 : 0.35 ) * nRf.z; alb *= 0.84 + 0.32 * fract( vI.w * 7.13 ); alb = mix( alb, alb * vec3( 1.10, 1.0, 0.86 ), fract( vI.w * 3.7 ) * 0.6 );',
    'alb *= mix( vec3( 1.0 ), m.c, nRf.y );',
    /* dessus patiné de lichens, plus sombres ; coulures et creux gardent la terre */
    'float li = smoothstep( 0.52, 0.72, br.x + 0.18 * nl.y ) * smoothstep( - 0.2, 0.5, nl.y ) * ( galet ? 0.25 : rouge ? 1.0 : 0.6 ); alb *= mix( 1.0, 0.72, li * 0.7 ); alb = mix( alb, vec3( qClarte( alb ) ) * vec3( 1.02, 1.0, 0.90 ), li * 0.45 );',
    'nCreux = ( 0.35 + 0.65 * nAt.b ) * ( 0.45 + 0.55 * m.a );',
    /* la mousse : sur le dessus et du côté du nord, là où le sol est frais ; elle comble le grain et arrondit tout */
    'float mo = ( vI.z - float( nFo ) ) * 1.3333, nord = - ( nl.x * vI.y + nl.z * vI.x ); mo *= smoothstep( 0.50, 0.72, br.z * 0.55 + 0.30 * nl.y + 0.16 * nord + 0.14 * mo + ( 0.5 - m.h ) * 0.22 ) * smoothstep( - 0.35, 0.25, nl.y );',
    /* de près, ses coussins d’un à deux centimètres */
    'float cs = 0.45; vec3 nm = nl; if ( mo > 0.03 ) { vec2 qm = N_PLAN( p1, vP ) * 1.3; float fm = 1.0 - smoothstep( 5.0, 13.0, dist ); cs = mix( cs, texture2D( mGrain, qm ).r, fm ); if ( fm > 0.0 ) { vec2 dc = vec2( texture2D( mGrain, qm + vec2( 0.004, 0.0 ) ).r, texture2D( mGrain, qm + vec2( 0.0, 0.004 ) ).r ) - cs; nm = nPencher( nl, p1, dc * ( 2.2 * fm ) ); } }',
    'alb = mix( alb, vec3( 0.070, 0.080, 0.022 ) * ( 0.42 + 1.05 * cs ) * ( 0.72 + 0.56 * br.x ), mo * 0.90 ); np = normalize( mix( np, nm, mo * 0.75 ) ); nCreux *= mix( 1.0, 0.62 + 0.75 * cs, mo );',
    /* le pied : la terre monte dans les creux, en langues, à proportion de la pierre, qui garde son grain dessous */
    'float ep = min( 0.014 + 0.055 * vUv.w, 0.15 ), te = 1.0 - smoothstep( - 0.10, 1.0, ( vUv.z / ep + ( m.h - 0.5 ) * 0.9 + ( nAt.a - 0.5 ) * 0.7 ) / ( 0.25 + 1.5 * br.y ) ); te = max( te, 0.55 * smoothstep( 0.80, 0.97, nl.y ) * smoothstep( 0.62, 0.85, br.z ) * ( 1.0 - nAt.a ) );',
    'alb = mix( alb, vTs.rgb * mix( vec3( 1.0 ), m.c, 0.6 ) * ( 0.72 + 0.5 * m.h ), te * 0.85 ); np = normalize( mix( np, vec3( 0.0, 1.0, 0.0 ), te * 0.35 ) );',
    'nCreux *= mix( 0.50, 1.0, smoothstep( - 0.02, 0.06 + 0.16 * vUv.w, vUv.z ) );',
    'nEau = clamp( nMouille.x * ( 0.7 + 0.6 * m.h ), 0.0, 1.0 ); alb *= 1.0 - 0.42 * nEau;',
    'diffuseColor.rgb = max( alb, vec3( 0.004 ) ); vec3 nMo = vec3( np.x * vI.x - np.z * vI.y, np.y, np.x * vI.y + np.z * vI.x );'
  ].join('\n');
  var ROCHE_FN = 'vec3 normal = normalize( mat3( viewMatrix ) * nMo ); vec3 nonPerturbedNormal = normal;';
  /* le soleil rasant s’accroche au grain ; mouillée, la pierre brille */
  var ROCHE_FL = ['#if NUM_DIR_LIGHTS > 0', '  reflectedLight.directDiffuse *= mix( 0.55, 1.0, smoothstep( 0.25, 0.75, nCreux ) );',
    '  { vec3 H = normalize( directLight.direction + geometryViewDir ); float nh = max( dot( normal, H ), 0.0 ), e = mix( 10.0, 90.0, nEau ); reflectedLight.directDiffuse += directLight.color * ( pow( nh, e ) * mix( 0.010, 0.16, nEau ) * max( dot( normal, directLight.direction ), 0.0 ) * nCreux ); }',
    '#endif', 'N_REBOND', '  irradiance *= nCreux;', '#include <lights_fragment_end>'].join('\n');
  /* le sol au soleil éclaire les flancs à l’ombre. Le ciel commun le suppose sombre (albédo de 0,115 : la forêt, vue d’avion) ; ici, c’est la terre pâle que l’on voit, et ses teintes sont tirées
     d’une photo plus sombre que nature : d’où 1,7. Un cinquième en moins : la roche s’ombrage elle-même. Les obstacles, de bois pour la plupart, s’en passent */
  var REBOND = ['#if NUM_DIR_LIGHTS > 0 && NUM_HEMI_LIGHTS > 0',
    '  irradiance += max( min( vTs.rgb * 1.7, vec3( 0.45 ) ) - 0.115, vec3( 0.0 ) ) * ( ( 0.40 - 0.40 * nMo.y ) * vJour.y ) * ( directionalLights[ 0 ].color * ( vJour.x * max( 0.0, inverseTransformDirection( directionalLights[ 0 ].direction, viewMatrix ).y ) ) + hemisphereLights[ 0 ].skyColor );',
    '#endif'].join('\n');
  var OMBRE_R = ['attribute uvec2 aBloc;', 'uniform vec4 uCarre;', G_LIRE.replace(/NPlante nPlante[\s\S]*?\n}\n/, ''), G_ROCHE,
    'void main() {',
    '  NRoche q = nRoche( int( aBloc.x & 16777215u ) ); NSommet s = nLire( int( aBloc.y ) * ' + PETIT * 3 + ' + int( position.x + 0.5 ) );',
    '  vec3 p = q.o + nTourner( s.p * q.e, vec2( cos( q.cap ), sin( q.cap ) ) ); gl_Position = projectionMatrix * ( viewMatrix * vec4( p.x + uCarre.x, p.y, p.z + uCarre.y, 1.0 ) );',
    '}'].join('\n');

  /* ---- les obstacles des missions : de vrais volumes, taillés ici, dans la pierre et le bois du sol ---- */
  /*
   * aMat : place dans la matière (m ; le long du fil d’abord, pour le bois), couche, hasard ; couche −1 : écorce (les tours, puis la longueur), −2 : bois dont le décor n’a pas la photo, dessiné ici.
   * aInfo : clarté, ciel vu, bout de bois (distance au cœur ; < 0 : une butte de terre, dont les roues passent à −1 − z du milieu), et ce que la face regarde vers le haut. aSol : couche du sol à son pied.
   */
  var OBJET_V = ['attribute vec4 aMat;', 'attribute vec4 aInfo;', 'attribute float aSol;', 'varying vec4 vMat;', 'varying vec4 vSo;', 'varying vec4 vInfo;', G_COUCHES, G_TEINTE_U, 'GCOULEUR', G_SOL, G_TERRE].join('\n');
  var OBJET_VM = [
    'vec3 objectNormal = normal; vec3 nW = position - uOeil; vec2 nPe; vMat = aMat; vInfo = aInfo;',
    'vSo = vec4( nTerre( position.xz, min( int( aSol + 0.5 ), Q_COUCHES - 1 ) ), position.y - nSol( position.xz, nPe ) );'
  ].join('\n');
  var OBJET_F = ['uniform vec4 nMouille;', 'uniform sampler2D nImg;', 'uniform sampler2D nRel;', 'uniform sampler2D uBruit;', 'uniform vec4 nEcorce;', 'varying vec4 vMat;', 'varying vec4 vSo;', 'varying vec4 vInfo;', 'float nCreux; float nEau;', 'GMATIERE'].join('\n');
  var OBJET_FC = [
    'vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition ); vec2 s0 = dFdx( vMat.xy ), s1 = dFdy( vMat.xy ); float dist = length( vViewPosition );',
    'QMatiere m; vec3 alb; vec4 br = texture2D( uBruit, vMat.xy * 0.13 + vMat.w * 7.0 );',
    'if ( vInfo.z > 0.0 ) {',                                  // le bout scié : des cernes, des fentes
    '  float ce = vInfo.z * 260.0 + br.y * 5.0, an = atan( vMat.y, vMat.x ); m.h = 0.5 + 0.5 * sin( ce ); m.s = vec2( 0.0 ); m.a = 1.0 - 0.5 * smoothstep( 0.93, 1.0, sin( an * 5.0 + vMat.w * 40.0 ) ) * smoothstep( 0.02, 0.08, vInfo.z ); m.r = 0.9; m.c = vec3( 1.0 );',
    '  alb = vec3( 0.34, 0.245, 0.140 ) * ( 0.80 + 0.22 * m.h ) * ( 0.75 + 0.5 * br.x ) * m.a;',
    '} else if ( vMat.z < - 1.5 ) {',                          // des fibres
    '  vec4 b1 = texture2D( uBruit, vec2( vMat.x * 0.07, vMat.y * 1.7 ) + vMat.w * 5.0 ), b2 = texture2D( uBruit, vec2( vMat.x * 0.21, vMat.y * 5.3 ) + vMat.w * 11.0 ); float fe = smoothstep( 0.88, 0.97, b1.x );',
    '  m.h = 0.5 * b1.z + 0.5 * b2.z; m.s = vec2( 0.0, ( b1.z - 0.5 ) * 0.5 ); m.a = 1.0 - 0.65 * fe; m.r = 0.85; m.c = vec3( 1.0 ); alb = vec3( 0.214, 0.180, 0.138 ) * ( 0.55 + 0.90 * m.h ) * m.a;',
    '} else if ( vMat.z < - 0.5 ) {',                          // l’écorce des pins, celle des troncs debout
    '  float mi = fract( vMat.y * 0.5 ); vec2 k = nEcorce.zw, uv = nEcorce.xy + vec2( fract( vMat.x ), abs( 2.0 * mi - 1.0 ) ) * k; vec4 px = textureGrad( nImg, uv, s0 * k, s1 * k ), re = textureGrad( nRel, uv, s0 * k, s1 * k ) * 2.0 - 1.0;',
    '  m.s = vec2( - re.x, mi < 0.5 ? - re.y : re.y ) * 0.9; m.h = dot( px.rgb, vec3( 1.5 ) ); m.a = smoothstep( 0.0, 0.10, px.g ); m.r = 0.9; m.c = vec3( 1.0 ); alb = px.rgb * ( 0.75 + 0.5 * br.x );',
    '} else {',
    '  int ch = int( vMat.z + 0.5 ); qMatiere( ch, vMat.xy, s0, s1, ( floor( vMat.w * 8.9 ) + 0.3 ) / 9.0, smoothstep( 9.0, 26.0, dist ) - ( 1.0 - smoothstep( 1.4, 4.5, dist ) ), m ); alb = uMatM[ ch ].rgb * m.c;',
    '  if ( uMatR[ ch ].w > 0.5 ) {',                          // la pierre : de grandes taches, des fissures, des bosses, des lichens sur le dessus
    '    vec2 u = vMat.xy * 0.13 + vMat.w * 7.0; float bx = texture2D( uBruit, u + vec2( 0.012, 0.0 ) ).r - br.x, by = texture2D( uBruit, u + vec2( 0.0, 0.012 ) ).r - br.x; m.s += vec2( bx, by ) * 0.9;',
    '    float fi = smoothstep( 0.0, 0.030, abs( br.y - 0.5 ) ) * smoothstep( 0.0, 0.016, abs( br.w - 0.42 ) ); m.a *= mix( 0.45, 1.0, fi ); alb *= ( 0.74 + 0.52 * br.x ) * mix( 0.62, 1.0, fi );',
    '    float li = smoothstep( 0.56, 0.78, br.z * 0.45 + br.w * 0.55 ) * smoothstep( 0.3, 0.9, vInfo.w ); alb = mix( alb, vec3( qClarte( alb ) ) * vec3( 0.80, 0.80, 0.72 ), li * 0.7 );',
    '  }',
    '  if ( vInfo.z < 0.0 ) {',                                // une butte de terre : mêlée par plages au sol du lieu, tassée et pâle là où passent les roues
    '    float ro = ( 1.0 - smoothstep( 0.08, 0.34, abs( abs( vMat.x ) + 1.0 + vInfo.z ) ) ) * smoothstep( 0.6, 0.92, vInfo.w ); vec4 b2 = texture2D( uBruit, vMat.yx * 0.41 + vMat.w * 3.0 );',
    '    alb = mix( alb * ( 0.76 + 0.48 * b2.x ), vSo.rgb * mix( vec3( 1.0 ), m.c, 0.8 ), 0.26 * smoothstep( 0.42, 0.66, b2.z * 0.5 + br.w * 0.5 ) ) * ( 1.0 + 0.34 * ro ); m.s *= 1.0 - 0.6 * ro;',
    '  }',
    '}',
    'alb *= vInfo.x; float te = 1.0 - smoothstep( 0.0, 0.05 + 0.05 * m.h + 0.16 * br.x, vSo.w ); alb = mix( alb, vSo.rgb * mix( vec3( 1.0 ), m.c, 0.5 ) * ( 0.75 + 0.4 * m.h ), te * 0.75 ); nCreux = vInfo.y * ( 0.45 + 0.55 * m.a ) * mix( 0.45, 1.0, smoothstep( - 0.02, 0.22, vSo.w ) );',
    'nEau = nMouille.x; alb *= 1.0 - 0.42 * nEau; diffuseColor.rgb = max( alb, vec3( 0.004 ) );'
  ].join('\n');
  var OBJET_FN = [
    'vec3 normal = normalize( vNormal ); { float dt = sign( s0.x * s1.y - s0.y * s1.x ); vec3 T = normalize( q0 * s1.y - q1 * s0.y + 1e-7 ) * dt, B = normalize( q1 * s0.x - q0 * s1.x + 1e-7 ) * dt; normal = normalize( normal - T * m.s.x - B * m.s.y ); }',
    'vec3 nonPerturbedNormal = normal;'].join('\n');

  /* ================================================================== 3. des images serrées */
  /*
   * La carte graphique lit telles quelles des images rangées par blocs de 4 × 4 points : ETC2 (couleur) et EAC (un canal de plus, ou deux). Tous les iPhone les connaissent. Serrées ici, au
   * chargement, l’image des plantes tient en 2,7 Mo au lieu de 10,7, réductions comprises, et le relief des roches en moitié moins, sans rien télécharger de plus. Un ordinateur qui ne les
   * connaît pas garde ses octets. Écriture : norme OpenGL ES 3.0, annexe C.
   */
  var EAC = [[-3, -6, -9, -15, 2, 5, 8, 14], [-3, -7, -10, -13, 2, 6, 9, 12], [-2, -5, -8, -13, 1, 4, 7, 12], [-2, -4, -6, -13, 1, 3, 5, 12], [-3, -6, -8, -12, 2, 5, 7, 11], [-3, -7, -9, -11, 2, 6, 8, 10],
    [-4, -7, -8, -11, 3, 6, 7, 10], [-3, -5, -8, -11, 2, 4, 7, 10], [-2, -6, -8, -10, 1, 5, 7, 9], [-2, -5, -8, -10, 1, 4, 7, 9], [-2, -4, -8, -10, 1, 3, 7, 9], [-2, -5, -7, -10, 1, 4, 6, 9],
    [-3, -4, -7, -10, 2, 3, 6, 9], [-1, -2, -3, -10, 0, 1, 2, 9], [-4, -6, -8, -9, 3, 5, 7, 8], [-3, -5, -7, -9, 2, 4, 6, 8]];
  var ETC = [2, 8, 5, 17, 9, 29, 13, 42, 18, 60, 24, 80, 33, 106, 47, 183];
  /* pour chaque table, le rang du pas le plus proche d’un écart de −16 à 15 pas */
  var EAC_P = (function () { var t = new Uint8Array(512), k, d, i, m, e; for (k = 0; k < 16; k++) for (d = -16; d < 16; d++) for (m = 1e9, i = 0; i < 8; i++) { e = Math.abs(EAC[k][i] - d); if (e < m) { m = e; t[k * 32 + d + 16] = i; } } return t; })();
  var bV = new Float64Array(16), bI = new Uint8Array(16), bC = new Float64Array(48), bE = new Float64Array(8), bT = new Int32Array(8), bB = new Int32Array(24);

  /* un canal (bV, seize valeurs de 0 à 255 rangées par colonnes) → huit octets en o[p] ; vite : cinq tables sur seize, un demi-décibel de moins */
  function serrerCanal(o, p, vite) {
    var a = bV[0], b = a, i, k, t, m, base, e, v, d, q, best = 1e18, bm = 1, bt = 13, bb, r;
    for (i = 1; i < 16; i++) { v = bV[i]; if (v < a) a = v; if (v > b) b = v; }
    bb = Math.round(a);
    if (b - a > 0.75) for (k = vite ? 1 : 0; k < 16; k += vite ? 3 : 1) {
      t = EAC[k]; r = (b - a) / (t[7] - t[3]); m = borne(Math.round(r), 1, 15); base = borne(Math.round((a + b) / 2 - (t[7] + t[3]) / 2 * m), 0, 255); e = 0;
      for (i = 0; i < 16 && e < best; i++) { d = bV[i] - base; q = Math.round(d / m); q = EAC_P[k * 32 + (q < -16 ? 0 : q > 15 ? 31 : q + 16)]; v = base + t[q] * m; d = (v < 0 ? 0 : v > 255 ? 255 : v) - bV[i]; e += d * d; }
      if (e < best) { best = e; bm = m; bt = k; bb = base; if (e < 8) break; }
    }
    t = EAC[bt]; for (i = 0; i < 16; i++) { q = Math.round((bV[i] - bb) / bm); bI[i] = EAC_P[bt * 32 + (q < -16 ? 0 : q > 15 ? 31 : q + 16)]; }
    o[p] = bb; o[p + 1] = bm << 4 | bt;
    for (k = 0; k < 2; k++) { v = 0; for (i = 0; i < 8; i++) v = v << 3 | bI[k * 8 + i]; o[p + 2 + k * 3] = v >> 16; o[p + 3 + k * 3] = v >> 8 & 255; o[p + 4 + k * 3] = v & 255; }
  }
  /* une couleur (bC, seize fois trois valeurs, par colonnes) → huit octets : deux moitiés, chacune une couleur et huit pas de clarté */
  function serrerCouleur(o, p) {
    var f, s, i, c, k, n, x, y, r, g, b, d, e, m, best, bf = 0, hi, lo = 0, t, a, diff, j;
    /* les quatre moitiés : gauche, droite, haut, bas ; ce qu’une clarté par point ne rattrape pas, et de combien les clartés s’écartent */
    for (f = 0; f < 4; f++) {
      r = g = b = 0; for (i = 0; i < 16; i++) { x = i >> 2; y = i & 3; if ((f < 2 ? x >> 1 : y >> 1) !== (f & 1)) continue; r += bC[i * 3]; g += bC[i * 3 + 1]; b += bC[i * 3 + 2]; }
      bB[f * 3] = r / 8 + 0.5; bB[f * 3 + 1] = g / 8 + 0.5; bB[f * 3 + 2] = b / 8 + 0.5; bE[f] = 0;
    }
    e = [0, 0];
    for (f = 0; f < 2; f++) {
      /* cinq bits et un écart, ou deux fois quatre bits */
      diff = true; for (c = 0; c < 3; c++) { r = Math.round(bB[f * 6 + c] * 31 / 255); g = Math.round(bB[f * 6 + 3 + c] * 31 / 255); if (g - r < -4 || g - r > 3) diff = false; }
      for (s = 0; s < 2; s++) for (c = 0; c < 3; c++) { k = 12 + f * 6 + s * 3 + c; if (diff) { r = Math.round(bB[f * 6 + s * 3 + c] * 31 / 255); bB[k] = r << 3 | r >> 2; } else bB[k] = Math.round(bB[f * 6 + s * 3 + c] / 17) * 17; }
      bT[4 + f] = diff ? 1 : 0;
      for (s = 0; s < 2; s++) {
        k = 12 + f * 6 + s * 3; r = bB[k]; g = bB[k + 1]; b = bB[k + 2]; n = 0; a = 0;
        for (i = 0; i < 16; i++) { x = i >> 2; y = i & 3; if ((f ? y >> 1 : x >> 1) !== s) continue; x = bC[i * 3] - r; y = bC[i * 3 + 1] - g; d = bC[i * 3 + 2] - b; m = (x + y + d) / 3; bE[n++] = m < 0 ? -m : m; a += x * x + y * y + d * d - 3 * m * m; }
        best = 1e18; for (t = 0; t < 8; t++) { x = ETC[t * 2]; y = ETC[t * 2 + 1]; c = (x + y) / 2; m = 0; for (i = 0; i < 8; i++) { d = bE[i] < c ? bE[i] - x : bE[i] - y; m += d * d; } if (m < best) { best = m; bT[f * 2 + s] = t; } else if (t > 1 && m > best * 4) break; }
        e[f] += a + 3 * best;
      }
    }
    bf = e[1] < e[0] ? 1 : 0; j = 12 + bf * 6; hi = bT[bf * 2] << 5 | bT[bf * 2 + 1] << 2 | bT[4 + bf] << 1 | bf;
    for (c = 0; c < 3; c++) { r = bB[j + c]; g = bB[j + 3 + c]; k = 24 - c * 8; if (bT[4 + bf]) hi |= (r >> 3) << k + 3 | ((g >> 3) - (r >> 3) & 7) << k; else hi |= (r >> 4) << k + 4 | (g >> 4) << k; }
    for (i = 0; i < 16; i++) {
      s = bf ? (i & 3) >> 1 : i >> 3; k = j + s * 3; t = bT[bf * 2 + s]; d = (bC[i * 3] - bB[k] + bC[i * 3 + 1] - bB[k + 1] + bC[i * 3 + 2] - bB[k + 2]) / 3; c = (ETC[t * 2] + ETC[t * 2 + 1]) / 2;
      if (d < 0) { lo |= 1 << 16 + i; d = -d; } if (d >= c) lo |= 1 << i;
    }
    o[p] = hi >>> 24; o[p + 1] = hi >> 16 & 255; o[p + 2] = hi >> 8 & 255; o[p + 3] = hi & 255; o[p + 4] = lo >>> 24; o[p + 5] = lo >> 16 & 255; o[p + 6] = lo >> 8 & 255; o[p + 7] = lo & 255;
  }
  /* une image RGBA, deux fois plus petite : la moyenne */
  function moitie(L) {
    var w = L.width, h = L.height, d = L.data, W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), o = new Uint8Array(W * H * 4), X = w > 1 ? 4 : 0, Y = h > 1 ? w * 4 : 0, x, y, p, q = 0, c;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) { p = (y * (h > 1 ? 2 : 1) * w + x * (w > 1 ? 2 : 1)) * 4; for (c = 0; c < 4; c++) o[q++] = d[p + c] + d[p + X + c] + d[p + Y + c] + d[p + X + Y + c] + 2 >> 2; }
    return { data: o, width: W, height: H };
  }
  /*
   * Des images RGBA et leurs réductions ([{data, width, height}…]), rangée de blocs par rangée. deux : faux, une couleur et son opacité (ETC2 + EAC) ; vrai, quatre canaux sans rapport, deux
   * couches de deux canaux (EAC). Rend {etape() → vrai tant qu’il en reste, niveaux, octets}.
   */
  function serrer(L, deux) {
    var S = [], n = 0, j = 0, tot = 0;
    function etape() {
      var N = L[n], w = N.width, h = N.height, d = N.data, W = Math.ceil(w / 4), H = Math.ceil(h / 4), o, i, k, x, y, q, c;
      if (!j) { S.push({ data: new Uint8Array(W * H * 16 * (deux ? 2 : 1)), width: w, height: h }); tot += S[n].data.length; } o = S[n].data;
      for (i = 0; i < W; i++) {
        q = (j * W + i) * 16;
        if (deux) for (c = 0; c < 4; c++) { for (k = 0; k < 16; k++) { x = Math.min(w - 1, i * 4 + (k >> 2)); y = Math.min(h - 1, j * 4 + (k & 3)); bV[k] = d[(y * w + x) * 4 + c]; } serrerCanal(o, q + (c >> 1) * W * H * 16 + (c & 1) * 8, true); }
        else {
          for (k = 0; k < 16; k++) { x = Math.min(w - 1, i * 4 + (k >> 2)); y = Math.min(h - 1, j * 4 + (k & 3)); c = (y * w + x) * 4; bC[k * 3] = d[c]; bC[k * 3 + 1] = d[c + 1]; bC[k * 3 + 2] = d[c + 2]; bV[k] = d[c + 3]; }
          serrerCanal(o, q); serrerCouleur(o, q + 8);
        }
      }
      if (++j >= H) { j = 0; N.data = null; n++; }
      return n < L.length;
    }
    return { etape: etape, niveaux: S, octets: function () { return tot; } };
  }

  /*
   * Cette carte graphique lit-elle vraiment ces images, réductions comprises ? Quatre points peints, et relus : l’image et sa réduction, avec la courbe sRVB puis sans. L’iPhone simulé d’Apple perd
   * toutes les réductions : au loin, les arbres n’avaient plus de feuilles. Rend les noms de ces formats, ou null : les images restent alors ordinaires.
   */
  function essayerSerre(THREE, renderer) {
    var x = renderer.getContext().getExtension('WEBGL_compressed_texture_etc'), av = renderer.getRenderTarget(), T = [], r, g, m, q, i, lu = new Uint8Array(16), oui = false, JUSTE = [8, 154, 34, 153, 147, 11, 3, 90, 51, 204, 102, 153, 200, 60, 30, 90];
    if (!x || THREE.RGBA_ETC2_EAC_Format === undefined) return null;
    function uni(n, c) { var d = new Uint8Array(4 * n * n), i; for (i = 0; i < d.length; i++) d[i] = c[i & 3]; return { data: d, width: n, height: n }; }
    try {
      [THREE.SRGBColorSpace, THREE.NoColorSpace].forEach(function (c) {
        var s = serrer([uni(8, [51, 204, 102, 153]), uni(4, [200, 60, 30, 90])], false), t; while (s.etape()) { /* cinq blocs en tout */ }
        t = new THREE.CompressedTexture(s.niveaux, 8, 8, THREE.RGBA_ETC2_EAC_Format, THREE.UnsignedByteType); t.colorSpace = c; t.minFilter = THREE.NearestMipmapNearestFilter; t.magFilter = THREE.NearestFilter; t.needsUpdate = true; T.push(t);
      });
      r = new THREE.WebGLRenderTarget(4, 1, { depthBuffer: false }); g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      m = new THREE.ShaderMaterial({ uniforms: { a: { value: T[0] }, b: { value: T[1] } }, vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', depthTest: false, depthWrite: false, blending: THREE.NoBlending,
        fragmentShader: 'uniform sampler2D a, b; void main() { float k = floor( gl_FragCoord.x ), n = mod( k, 2.0 ); vec4 p = textureLod( a, vec2( 0.5 ), n ), q = textureLod( b, vec2( 0.5 ), n ); gl_FragColor = k < 2.0 ? p : q; }' });
      q = new THREE.Mesh(g, m); q.frustumCulled = false; renderer.setRenderTarget(r); renderer.render(q, new THREE.Camera()); renderer.readRenderTargetPixels(r, 0, 0, 4, 1, lu);
      for (oui = true, i = 0; i < 16; i += 4) if (!(Math.abs(lu[i] - JUSTE[i]) + Math.abs(lu[i + 1] - JUSTE[i + 1]) + Math.abs(lu[i + 2] - JUSTE[i + 2]) + Math.abs(lu[i + 3] - JUSTE[i + 3]) < 30)) oui = false;
    } catch (e) { oui = false; }
    renderer.setRenderTarget(av); T.concat([r, g, m]).forEach(function (o) { if (o) o.dispose(); }); return oui ? x : null;
  }

  /* ================================================================== 3. petits outils */
  function maintenant() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }
  function borne(x, a, b) { return x < a ? a : x > b ? b : x; }
  function hasard(x, z, k) { var h = Math.sin(Math.floor(x * 4) * 12.9898 + Math.floor(z * 4) * 78.233 + k * 37.719) * 43758.5453; return h - Math.floor(h); }

  /* un niveau d’une maille, sorti du paquet : positions à la taille 1, normales et vie sur deux octets, image sur deux mots, triangles */
  function lireNiveau(p, V, N) {
    var tot = p.pos.length / 3, b = V.boite, u = 1 / V.ref, n = N.nv, m = { n: n, pos: new Float32Array(n * 3), nor: new Uint8Array(n * 2), uv: new Uint16Array(n * 2), vie: new Uint8Array(n * 2), ix: p.ix.subarray(N.i, N.i + N.ni) }, i, k, c;
    for (i = 0; i < n; i++) {
      k = N.v + i; for (c = 0; c < 3; c++) m.pos[i * 3 + c] = (b[c] + p.pos[c * tot + k] / 65535 * (b[c + 3] - b[c])) * u;
      for (c = 0; c < 2; c++) { m.nor[i * 2 + c] = p.nor[c * tot + k]; m.uv[i * 2 + c] = p.uv[c * tot + k]; m.vie[i * 2 + c] = p.vie ? p.vie[c * tot + k] : c * 255; }
    }
    return m;
  }
  /* à chaque morceau d’un seul tenant d’une maille (un rameau, une branche), un sort de 0 à 127 : tout près de l’œil, un feuillage s’ouvre rameau après rameau.
     Dans un arbre, 127 n’appartient qu’à ce qui sort de terre, le tronc : lui ne s’ouvre jamais. milieu : de chaque sommet au milieu de son morceau, en hauteur, par cinq cent douzièmes de la plante (128 : il y est) */
  function tirer(M, arbre) {
    var par = new Uint16Array(M.n), s = new Uint8Array(M.n), pied = new Uint8Array(M.n), h = new Float32Array(M.n), nb = new Uint16Array(M.n), i, a;
    function chef(x) { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; }
    for (i = 0; i < M.n; i++) par[i] = i;
    for (i = 0; i < M.ix.length; i += 3) { a = chef(M.ix[i]); par[chef(M.ix[i + 1])] = a; par[chef(M.ix[i + 2])] = a; }
    if (arbre) for (i = 0; i < M.n; i++) if (M.pos[i * 3 + 1] < 0.03) pied[chef(i)] = 1;
    M.milieu = new Uint8Array(M.n); for (i = 0; i < M.n; i++) { a = chef(i); h[a] += M.pos[i * 3 + 1]; nb[a]++; } for (i = 0; i < M.n; i++) { a = chef(i); M.milieu[i] = Math.round(borne((h[a] / nb[a] - M.pos[i * 3 + 1]) * 512, -128, 127)) + 128; }
    for (i = 0; i < M.n; i++) { a = chef(i); s[i] = pied[a] ? 127 : Math.min(arbre ? 126 : 127, (Math.imul(a + 1, 2654435761) >>> 25) & 127); }
    return s;
  }
  /*
   * Des mailles aux textures. liste : [{niveaux: [trois mailles]}]. Rend so (sommets, 4 × u32), ix (numéros de sommets, par paquets entiers de 24 triangles, complétés par
   * des triangles sans surface), table[(maille × 3 + niveau) × 3] = premier paquet, nombre de gros (4 petits d’affilée), nombre de petits. bois(u, v) : ce point de l’image est-il de l’écorce ?
   */
  function ranger(liste, bois) {
    var table = new Int32Array(liste.length * 9), q, k, i, M, n, nv = 0, t = 0, v = 0, so, ix, c, sort, b;
    for (q = 0; q < liste.length; q++) for (k = 0; k < 3; k++) { M = liste[q].niveaux[k]; nv += M.n; t += Math.ceil(M.ix.length / (PETIT * 3)) * PETIT * 3; }
    so = new Uint32Array(512 * Math.ceil(nv / 512) * 4); ix = new Uint32Array(1024 * Math.ceil(t / 1024)); t = 0;
    function court(x) { return Math.round(borne((x + ETENDUE / 2) / ETENDUE, 0, 1) * 65535); }
    for (q = 0; q < liste.length; q++) for (k = 0; k < 3; k++) {
      M = liste[q].niveaux[k]; sort = tirer(M, liste[q].essence < 8);
      for (i = 0; i < M.n; i++) {
        c = (v + i) * 4; so[c] = (court(M.pos[i * 3]) | court(M.pos[i * 3 + 1]) << 16) >>> 0; so[c + 1] = (court(M.pos[i * 3 + 2]) | M.nor[i * 2] << 16 | M.nor[i * 2 + 1] << 24) >>> 0;
        b = bois && bois(M.uv[i * 2] / 65535, M.uv[i * 2 + 1] / 65535); so[c + 2] = (M.uv[i * 2] | M.uv[i * 2 + 1] << 16) >>> 0;
        so[c + 3] = M.vie[i * 2] | M.vie[i * 2 + 1] << 8 | (b ? 65536 : 0) | sort[i] << 17 | (k || !bois ? M.g ? M.g[i] << 24 : 0 : (b ? 128 : M.milieu[i]) << 24);
      }
      c = q * 9 + k * 3; n = Math.ceil(M.ix.length / (PETIT * 3)); table[c] = t / (PETIT * 3); table[c + 1] = n >> 2; table[c + 2] = n & 3;
      for (i = 0; i < n * PETIT * 3; i++) ix[t++] = M.ix[Math.min(i, M.ix.length - 1)] + v;
      v += M.n;
    }
    return { so: so, ix: ix, table: table, sommets: nv, points: t };
  }
  /*
   * Les morceaux d’un seul tenant d’une maille : [{ix, sommets, carreau}]. carreaux : {nom: [x, y, l, h]…}, taille : celle de l’image ; les écorces s’appellent « e_… ».
   */
  function morceler(M, carreaux, taille) {
    var par = new Uint16Array(M.n), i, a, b, c, L = [], de = {}, noms = Object.keys(carreaux);
    function chef(x) { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; }
    for (i = 0; i < M.n; i++) par[i] = i;
    for (i = 0; i < M.ix.length; i += 3) { a = chef(M.ix[i]); b = chef(M.ix[i + 1]); par[b] = a; c = chef(M.ix[i + 2]); par[c] = a; }
    for (i = 0; i < M.ix.length; i += 3) { a = chef(M.ix[i]); if (!de[a]) L.push(de[a] = { ix: [], s: [], u: 0, v: 0, ecorce: true, nom: '' }); de[a].ix.push(M.ix[i], M.ix[i + 1], M.ix[i + 2]); }
    for (i = 0; i < M.n; i++) { a = de[chef(i)]; if (a) { a.s.push(i); a.u += M.uv[i * 2]; a.v += M.uv[i * 2 + 1]; } }
    L.forEach(function (m) {
      var x = m.u / m.s.length / 65535 * taille[0], y = m.v / m.s.length / 65535 * taille[1], k, r;
      for (k = 0; k < noms.length; k++) { r = carreaux[noms[k]]; if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) { m.nom = noms[k]; m.ecorce = noms[k].indexOf('e_') === 0; break; } }
    });
    return L;
  }
  /*
   * Un niveau plus léger, tiré du plus fin : ses rameaux voisins sont rassemblés en bouquets, et chaque bouquet devient une grappe (voir G_GRAPPE), sur le bois du niveau grossier. Les feuilles y
   * gardent leur vraie taille : moins de rameaux, mais agrandis, donnaient aux pins des feuilles d’érable. G : les grappes de chaque carreau de rameau, [x, y, l, h (points), demi-taille (m)] ;
   * part : surface de grappes pour une surface de rameaux ; ref : la hauteur vraie de la plante ; T : la taille de l’image.
   */
  function grouper(fin, gros, G, part, ref, T) {
    var A = fin.M, F = fin.L.filter(function (m) { return !m.ecorce && G[m.nom]; }), B = gros.L.filter(function (m) { return m.ecorce; }), N = F.length, X = G[F[0].nom], P = new Float32Array(N * 8), D = new Float32Array(N).fill(1e9), Q = new Int16Array(N), S = 0, i, j, k, l, n, q, d, x, y, z, nb = 0, nv = 0, C, C2, M, v = 0, t = 0, moy = 0;
    /* chaque rameau : où il est (m), son dehors, sa vie ; et la surface de tous */
    F.forEach(function (m, r) {
      var c = m.s.length, a, b, e, ux, uy, uz, wx, wy, wz, o = r * 8; m.s.forEach(function (s) {
        for (k = 0; k < 3; k++) P[o + k] += A.pos[s * 3 + k] * ref / c;
        x = (A.nor[s * 2] - 128) / 127; y = (A.nor[s * 2 + 1] - 128) / 127; z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { l = (1 - Math.abs(y)) * (x < 0 ? -1 : 1); y = (1 - Math.abs(x)) * (y < 0 ? -1 : 1); x = l; } l = 1 / Math.sqrt(x * x + y * y + z * z);
        P[o + 3] += x * l / c; P[o + 4] += y * l / c; P[o + 5] += z * l / c; P[o + 6] += A.vie[s * 2] / c; P[o + 7] += A.vie[s * 2 + 1] / c;
      });
      for (i = 0; i < m.ix.length; i += 3) { a = m.ix[i] * 3; b = m.ix[i + 1] * 3; e = m.ix[i + 2] * 3; ux = A.pos[b] - A.pos[a]; uy = A.pos[b + 1] - A.pos[a + 1]; uz = A.pos[b + 2] - A.pos[a + 2]; wx = A.pos[e] - A.pos[a]; wy = A.pos[e + 1] - A.pos[a + 1]; wz = A.pos[e + 2] - A.pos[a + 2]; x = uy * wz - uz * wy; y = uz * wx - ux * wz; z = ux * wy - uy * wx; S += Math.sqrt(x * x + y * y + z * z) * 0.5 * ref * ref; }
    });
    n = Math.round(borne(part * S / (4 * X[0][4] * X[0][4] * X[0][3] / X[0][2]), 7, Math.min(120, N)));
    /* les centres : du plus haut rameau, de proche en proche, toujours le plus loin des précédents (les pointes du houppier d’abord) ; puis deux tours de moyennes */
    C = new Float32Array(n * 3); for (k = 1, q = 0; k < N; k++) if (P[k * 8 + 1] > P[q * 8 + 1]) q = k;
    for (k = 0; k < n; k++) { C.set(P.subarray(q * 8, q * 8 + 3), k * 3); for (i = 0, l = -1; i < N; i++) { x = P[i * 8] - C[k * 3]; y = P[i * 8 + 1] - C[k * 3 + 1]; z = P[i * 8 + 2] - C[k * 3 + 2]; d = x * x + y * y + z * z; if (d < D[i]) D[i] = d; if (D[i] > l) { l = D[i]; q = i; } } }
    for (j = 0; j < 3; j++) {
      C2 = new Float32Array(n * 10);
      for (i = 0; i < N; i++) {
        for (k = 0, l = 1e9; k < n; k++) { x = P[i * 8] - C[k * 3]; y = P[i * 8 + 1] - C[k * 3 + 1]; z = P[i * 8 + 2] - C[k * 3 + 2]; d = x * x + y * y + z * z; if (d < l) { l = d; Q[i] = k; } }
        q = Q[i] * 10; for (k = 0; k < 8; k++) C2[q + k] += P[i * 8 + k]; C2[q + 8]++; C2[q + 9] += l;
      }
      for (k = 0; k < n; k++) if (C2[k * 10 + 8]) for (i = 0; i < 3; i++) C[k * 3 + i] = C2[k * 10 + i] / C2[k * 10 + 8];
    }
    for (k = 0, q = 0; k < n; k++) if (C2[k * 10 + 8]) { q++; moy += Math.sqrt(C2[k * 10 + 9] / C2[k * 10 + 8]); } moy /= q;
    B.forEach(function (m) { nb += m.ix.length; nv += m.s.length; }); nv += q * 4;
    M = { n: nv, plat: X[0][3] / X[0][2], pos: new Float32Array(nv * 3), nor: new Uint8Array(nv * 2), uv: new Uint16Array(nv * 2), vie: new Uint8Array(nv * 2), g: new Uint8Array(nv), ix: new Uint16Array(nb + q * 6) };
    B.forEach(function (m) {
      var ou = {}, R = gros.M; m.s.forEach(function (i) { var c; ou[i] = v; for (c = 0; c < 3; c++) M.pos[v * 3 + c] = R.pos[i * 3 + c]; for (c = 0; c < 2; c++) { M.nor[v * 2 + c] = R.nor[i * 2 + c]; M.uv[v * 2 + c] = R.uv[i * 2 + c]; M.vie[v * 2 + c] = R.vie[i * 2 + c]; } v++; });
      m.ix.forEach(function (i) { M.ix[t++] = ou[i]; });
    });
    for (k = 0; k < n; k++) {
      q = k * 10; l = C2[q + 8]; if (!l) continue; var a = hasard(k, 3.7, 1), g = X[Math.floor(hasard(k, 9.1, 2) * X.length * 0.999)], miroir = hasard(k, 5.3, 4) < 0.5, o1, o2, s = borne((0.74 + 0.30 * Math.sqrt(C2[q + 9] / l) / moy) * (0.92 + 0.16 * a), 0.72, 1.12);
      x = C2[q + 3]; y = C2[q + 4]; z = C2[q + 5]; d = 1 / (Math.abs(x) + Math.abs(y) + Math.abs(z) + 1e-6); o1 = x * d; o2 = y * d; if (z < 0) { x = (1 - Math.abs(o2)) * (o1 < 0 ? -1 : 1); o2 = (1 - Math.abs(o1)) * (o2 < 0 ? -1 : 1); o1 = x; }
      for (j = 0; j < 4; j++) {
        x = j === 1 || j === 2 ? 1 : 0; y = j > 1 ? 1 : 0; for (i = 0; i < 3; i++) M.pos[v * 3 + i] = C[k * 3 + i] / ref; M.nor[v * 2] = Math.round(o1 * 127) + 128; M.nor[v * 2 + 1] = Math.round(o2 * 127) + 128;
        M.uv[v * 2] = Math.round((g[0] + 2 + ((x === 1) !== miroir ? g[2] - 4 : 0)) / T[0] * 65535); M.uv[v * 2 + 1] = Math.round((g[1] + 2 + (y ? 0 : g[3] - 4)) / T[1] * 65535); M.vie[v * 2] = C2[q + 6] / l + 0.5; M.vie[v * 2 + 1] = C2[q + 7] / l + 0.5;
        M.g[v++] = x | y << 1 | borne(Math.round(g[4] * s / GRAIN_G), 1, 63) << 2;
      }
      M.ix.set([v - 4, v - 3, v - 2, v - 4, v - 2, v - 1], t); t += 6;
    }
    return M;
  }

  /* les tiges peintes dans un rameau (ce qui y est plus rouge que vert) brunissent comme le bois : orange, celles des bruyères sautaient aux yeux sous les pins. d : RGBA ; r : le carreau */
  function brunir(d, w, r) {
    var F = BOIS_ARBUSTE.map(function (v) { return 1 - Math.pow(v, 1 / 2.2); }), x, y, p, b;
    for (y = r[1]; y < r[1] + r[3]; y++) for (x = 0, p = (y * w + r[0]) * 4; x < r[2]; x++, p += 4) {
      b = borne(4 * d[p] / (d[p + 1] + 1) - 4.2, 0, 1); if (b > 0) { d[p] *= 1 - b * F[0]; d[p + 1] *= 1 - b * F[1]; d[p + 2] *= 1 - b * F[2]; }
    }
  }

  /*
   * Les réductions d’une image de feuillage : la couleur ne se mêle pas au vide, et chaque carreau garde à chaque taille la même part de feuilles (sans cela, un rameau dense devient
   * une plaque, un rameau fin s’efface). d : RGBA, alpha = plancher + (1 − plancher) × opacité ; carreaux : [[x, y, l, h]…] ; pentes : celle de l’opacité dans chacun, comme dans le nuanceur.
   * Un carreau d’écorce, plein, sort transparent : le nuanceur sait que le bois est opaque, et son bord ne trace pas de trait sur les rameaux voisins.
   * Rend {etape() → vrai tant qu’il en reste, niveaux} : une réduction par appel.
   */
  function reduire(d, w, h, carreaux, plancher, pentes, net, vrai) {
    var S0 = 255 * plancher, S1 = 255 - S0, L = [{ data: d, width: w, height: h }], src = new Float32Array(w * h), ref, W0 = w, i, T = 1024, histo = new Float64Array(T + 1);
    for (i = 0; i < w * h; i++) src[i] = Math.max(0, d[i * 4 + 3] - S0) / S1;
    ref = carreaux.map(function (r, j) { var x, y, a, q = 0, juste = vrai || pentes[j] <= 1; for (y = r[1]; y < r[1] + r[3]; y++) for (x = r[0]; x < r[0] + r[2]; x++) { a = src[y * w + x]; q += juste ? a : a > 0.5 ? 1 : 0; } return q / (r[2] * r[3]); });
    function vider(D, w) { var j, r, x, y, e = w / W0; for (j = 0; j < carreaux.length; j++) if (ref[j] > 0.99) { r = carreaux[j]; for (y = Math.floor(r[1] * e); y < (r[1] + r[3]) * e; y++) for (x = Math.floor(r[0] * e); x < (r[0] + r[2]) * e; x++) D[(y * w + x) * 4 + 3] = S0; } }
    vider(d, w);
    /*
     * Rend à une réduction le relief que la moyenne lui a pris : opacité et couleur s’écartent de celles de leurs huit voisins (net : de combien de fois). Sans cela, un pinceau d’aiguilles se
     * soude dès la deuxième réduction en feuille ronde, les feuilles voisines en grandes feuilles d’érable, et les brindilles s’effacent sous des touffes qui flottent.
     */
    function affiner(D, S, w2, x0, y0, x1, y1, net) {
      var l = x1 - x0, m = y1 - y0, V = new Float32Array(l * m * 4), B = new Float32Array(l * m * 4), x, y, k, p, q, g, dr, v, b;
      for (y = 0; y < m; y++) for (x = 0, q = y * l * 4, p = (y0 + y) * w2 + x0; x < l; x++, q += 4, p++) { V[q] = D[p * 4]; V[q + 1] = D[p * 4 + 1]; V[q + 2] = D[p * 4 + 2]; V[q + 3] = S[p]; }
      for (y = 0; y < m; y++) for (x = 0, q = y * l * 4; x < l; x++, q += 4) { g = x > 0 ? q - 4 : q; dr = x < l - 1 ? q + 4 : q; for (k = 0; k < 4; k++) B[q + k] = V[g + k] + V[q + k] + V[dr + k]; }
      for (y = 0; y < m; y++) for (x = 0, q = y * l * 4, p = (y0 + y) * w2 + x0; x < l; x++, q += 4, p++) {
        g = y > 0 ? q - l * 4 : q; dr = y < m - 1 ? q + l * 4 : q; v = V[q + 3]; S[p] = borne(v + net[0] * (v - (B[g + 3] + B[q + 3] + B[dr + 3]) / 9) + (net[2] ? net[2] * (hasard(x0 + x, y0 + y, w2) - 0.5) * 4 * v * (1 - v) : 0), 0, 1);
        for (k = 0; k < 3; k++) { v = V[q + k]; b = (B[g + k] + B[q + k] + B[dr + k]) / 9; D[p * 4 + k] = borne(v + net[1] * (v - b), v * 0.62, Math.min(255, v * 1.45)) + 0.5; }
      }
    }
    /* le gain d’opacité qui rend à un carreau la part qu’il doit couvrir ; la répartition des opacités suffit pour le chercher */
    function gainDe(a3, w2, x0, y0, x1, y1, j) {
      var lo = 0.5, hi = 4, g = 1, it, n = 0, m, v, k, x, y; histo.fill(0);
      for (y = y0; y < y1; y++) for (x = x0; x < x1; x++) { histo[(a3[y * w2 + x] * T + 0.5) | 0]++; n++; }
      for (it = 0; it < 10; it++) { g = (lo + hi) / 2; m = 0; for (k = 1; k <= T; k++) if (histo[k]) { v = (k / T * g - 0.5) * pentes[j] + 0.5; m += histo[k] * (v < 0 ? 0 : v > 1 ? 1 : v); } if (m / n > ref[j]) hi = g; else lo = g; }
      return g;
    }
    /* un portrait couvre de ciel ce que couvre la vraie plante, trous compris : jamais un houppier plein là où l’on voyait le jour */
    if (vrai) carreaux.forEach(function (r, j) { var g = gainDe(src, w, r[0], r[1], r[0] + r[2], r[1] + r[3], j), x, y, q; for (y = r[1]; y < r[1] + r[3]; y++) for (x = r[0]; x < r[0] + r[2]; x++) { q = y * w + x; d[q * 4 + 3] = S0 + S1 * Math.min(1, src[q] * g) + 0.5; } });
    function etape() {
      var w2 = Math.max(1, w >> 1), h2 = Math.max(1, h >> 1), D = new Uint8Array(w2 * h2 * 4), a2 = new Float32Array(w2 * h2), a3, D0, g2, X = w > 1 ? 1 : 0, Y = h > 1 ? w : 0, fx = w > 1 ? 2 : 1, fy = h > 1 ? 2 : 1, x, y, p, q, a, b, c, e, s, k, ech = w2 / W0, j;
      for (y = 0; y < h2; y++) for (x = 0, q = y * w2, p = y * fy * w; x < w2; x++, q++, p += fx) {
        a = src[p]; b = src[p + X]; c = src[p + Y]; e = src[p + X + Y]; a2[q] = (a + b + c + e) / 4; a += 0.08; b += 0.08; c += 0.08; e += 0.08; s = 1 / (a + b + c + e);
        for (k = 0; k < 3; k++) D[q * 4 + k] = (d[p * 4 + k] * a + d[(p + X) * 4 + k] * b + d[(p + Y) * 4 + k] * c + d[(p + X + Y) * 4 + k] * e) * s + 0.5;
      }
      g2 = new Float32Array(w2 * h2).fill(1); a3 = a2.slice(); D0 = D.slice();                          // la réduction suivante part de la moyenne, jamais d’une image déjà affinée
      if (ech > 1 / 64) for (j = 0; j < carreaux.length; j++) if (ref[j] <= 0.99) {
        var r = carreaux[j], x0 = Math.floor(r[0] * ech), y0 = Math.floor(r[1] * ech), x1 = Math.ceil((r[0] + r[2]) * ech), y1 = Math.ceil((r[1] + r[3]) * ech), g, v;
        affiner(D, a3, w2, x0, y0, x1, y1, pentes[j] <= 1 ? NET_A : net);
        g = gainDe(a3, w2, x0, y0, x1, y1, j);
        for (y = y0; y < y1; y++) for (x = x0; x < x1; x++) g2[y * w2 + x] = g;
      }
      for (q = 0; q < w2 * h2; q++) { v = a3[q] * g2[q]; D0[q * 4 + 3] = D[q * 4 + 3] = S0 + S1 * (v > 1 ? 1 : v) + 0.5; }
      if (ech > 1 / 128) vider(D, w2);
      L.push({ data: D, width: w2, height: h2 }); src = a2; d = D0; w = w2; h = h2;
      return w > 1 || h > 1;
    }
    return { etape: etape, niveaux: L };
  }

  /* un paquet GGP1 suffit à dire au sol la forme de ses roches : quadSol.creer(carte, {formes: quadNature.formes(tampon)}) */
  function formes(tampon) {
    var r = GG.sim.outils.lirePaquet(tampon), n = r.meta.n || 32;
    return r.meta.roches.map(function (q, k) { return { nature: q.nature, a: q.a, b: q.b, c: q.c, n: n, h: r.empreintes.subarray(k * n * n, (k + 1) * n * n) }; });
  }

  /* ================================================================== 4. la nature d’une carte */
  function creer(o) {
    var THREE = o.THREE || root.THREE, renderer = o.renderer, scene = o.scene, monde = o.monde, S = o.sol, paquets = o.paquets, habiller = o.habiller, gl = renderer.getContext();
    var nomQ = String(o.qualite || 'normale').replace(/^quad-/, ''), Q = NIVEAUX[nomQ] || NIVEAUX.normale, ECO = Q === NIVEAUX.eco, MQ = monde && monde.quad, progres = o.progres || function () {};
    if (!MQ || !habiller) return Promise.reject(new Error('quad-nature : le décor du quad (quad-decor.js) vient d’abord'));
    var U = MQ.uniformes, X0 = S.x0, Z0 = S.z0, COTE = S.cote, NC = Math.round(COTE / CARREAU), mort = false, jetables = [], mo = 0, poids = {};
    var att = gl.getContextAttributes ? gl.getContextAttributes() : null, LISSE = !!(att && att.antialias);
    var V2 = THREE.Vector2, V4 = THREE.Vector4;
    function garder(x) { jetables.push(x); return x; }
    function verifie() { if (mort || o.vivant && !o.vivant()) { var x = new Error('quad-nature : arrêtée pendant sa préparation'); x.code = 'annule'; throw x; } }

    /* ---------------------------------------------------------------- textures */
    /* mémoire de la carte graphique, par poste (Mo) */
    function peserMo(poste, octets) { mo += octets / 1048576; poids[poste] = Math.round(((poids[poste] || 0) + octets / 1048576) * 100) / 100; }
    function texture(d, l, h, format, type, interne, octets, poste) {
      var t = garder(new THREE.DataTexture(d, l, h, format, type)); if (interne) t.internalFormat = interne;
      t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = false; t.unpackAlignment = 1; t.needsUpdate = true; peserMo(poste, l * h * octets);
      return t;
    }
    /* envoie tout de suite, puis oublie la copie du processeur */
    function envoyer(t) { renderer.initTexture(t); t.image = { data: null, width: t.image.width, height: t.image.height }; t.mipmaps.length = 0; return t; }
    function lineaire(t, reduit) { t.magFilter = THREE.LinearFilter; t.minFilter = reduit ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; return t; }
    function pixels(img, x, y, l, h) {
      var c = document.createElement('canvas'), g, d; c.width = l; c.height = h; g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, x, y, l, h, 0, 0, l, h); d = g.getImageData(0, 0, l, h).data; c.width = c.height = 1;
      return new Uint8Array(d.buffer);
    }
    /* quatre quarts gris → une image de quatre canaux */
    function quarts(img) {
      var w = img.width >> 1, h = img.height >> 1, d = new Uint8Array(w * h * 4), k, i, q;
      for (k = 0; k < 4; k++) { q = pixels(img, (k & 1) * w, (k >> 1) * h, w, h); for (i = 0; i < w * h; i++) d[i * 4 + k] = q[i * 4]; }
      return { d: d, l: w, h: h };
    }

    /* ---------------------------------------------------------------- uniformes communs */
    var u = {
      nVent: { value: new V4(0, -1, 0, 0) }, nForce: { value: new V2(0.1, 0) }, nPortee: { value: new V4(Q.arbres, Q.buissons, Q.herbes, Q.roches) }, nSeuilR: { value: new V4() }, nSujet: { value: new V4() },
      nTrace: { value: null }, nTraceU: { value: new V4(0, 0, 15, 0) }, nMasque: { value: null }, nPl: { value: null }, nBase: { value: 0 }, nMouille: { value: new V4() }, nInstant: { value: 0 },
      nGazon: { value: new V4(Q.pres, Q.gazon, 0.3, 0.45) }, nPousse: { value: GAZON.map(function (g, i) { return new V2(g, TAILLE_G[i]); }) }, nEspece: { value: [] }, nMoyenne: { value: [] }, nNature: { value: [] }
    };
    var uP = { nSo: { value: null }, nDeb: { value: 0 }, nImg: { value: null }, nRel: { value: null }, nEcorce: { value: new V4() }, nBois: { value: [] }, nClair: { value: [] } }, uR = { nSo: { value: null }, nDeb: { value: 0 }, nRoches: { value: null }, nRocF: { value: [] } }, uI = { nPortC: { value: null }, nPortN: { value: null }, nCase: { value: [] } };
    function joindre() { var r = {}, i, k; for (i = 0; i < arguments.length; i++) for (k in arguments[i]) r[k] = arguments[i][k]; return r; }
    function communs(noms) { var r = {}; noms.forEach(function (n) { r[n] = U[n]; }); return r; }

    /* ---------------------------------------------------------------- matières : Lambert, plus nos morceaux, plus la lumière du décor */
    var G = MQ.glsl, D_COUL = G.couleur, D_MAT = (MQ.matieres && MQ.matieres.glsl) || '', D_NC = MQ.matieres ? MQ.matieres.couches : 1, FINE = U.uFine && U.uFine.value;
    function coucheDe(n) { return MQ.matieres ? borne(MQ.matieres.couche(n), 0, 15) : 0; }
    (function () { var c, n; for (c = 0; c < 16; c++) { for (n = 0; n < 14 && coucheDe(n) !== c; n++) { /* la première nature de cette couche */ } u.nNature.value.push(n < 14 ? n : 0); } })();
    /* la taille des tableaux suit le nombre de plantes et de roches livrées ; N_FORME : largeur sur hauteur de l’image des portraits */
    function compter1(t) { return t.replace(/N_FORME/g, (Q.atlas[0] / Q.atlas[1]).toFixed(4)).replace(/N_CASES/g, String(Math.max(3, varis.length * 3))).replace(/N_VARIANTES/g, String(Math.max(1, varis.length))).replace(/N_ROCHES/g, String(Math.max(1, rocs.length))); }
    function matiere(nom, x) {
      var m = garder(new THREE.MeshLambertMaterial({ color: 0xffffff, side: x.recto ? THREE.FrontSide : THREE.DoubleSide })), def = {}, k;
      m.name = 'nature-' + nom; if (LISSE && x.feuille) { m.alphaToCoverage = true; def.N_LISSE = 1; } if (ECO) def.N_ECO = 1; if (x.fine && x.fine < 3 && FINE) { def.Q_FINE = 1; def.N_DOUX = x.fine > 1 ? 'true' : 'false'; } if (x.fine && U.uCorps && Array.isArray(U.uCorps.value)) { def.N_CORPS = U.uCorps.value.length; def.N_DEJA = x.fine < 3 ? '1.0' : '0.0'; } for (k in x.def) def[k] = x.def[k]; m.defines = def;
      m.onBeforeCompile = function (s) {
        for (var k in x.u) s.uniforms[k] = x.u[k];
        if (def.Q_FINE) { s.uniforms.uFine = U.uFine; s.uniforms.uFineP = U.uFineP; s.uniforms.uFineR = U.uFineR; s.uniforms.uFineM = U.uFineM; } if (def.N_CORPS) { s.uniforms.nCorps = U.uCorps; s.uniforms.nCorpsD = U.uCorpsD; s.uniforms.nSoleil = monde.uniformes.uLumDir; }
        /* la carte d’ombres du moteur ne sert pas ici (le décor a les siennes) : l’oublier rend un lecteur de texture, et il n’y en a que seize */
        s.vertexShader = '#undef USE_SHADOWMAP\n#ifdef Q_FINE\nvarying vec3 vFine;\nuniform mat4 uFineM;\n#endif\n#ifdef N_CORPS\nvarying float vOmbre;\nuniform vec4 nCorps[ N_CORPS ];\nuniform vec4 nCorpsD[ N_CORPS ];\nuniform vec3 nSoleil;\n#endif\n' + s.vertexShader.replace('#include <common>', '#include <common>\n' + compter1(x.v).replace('GCOUCHES', '#define Q_COUCHES ' + D_NC).replace('GCOULEUR', D_COUL)).replace('#include <beginnormal_vertex>', compter1(x.vm))
          .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = mat3( viewMatrix ) * objectNormal;').replace('#include <begin_vertex>', x.pos).replace('#include <project_vertex>', POSER_V)
          .replace('#include <worldpos_vertex>', MONDE_V).replace('#include <fog_vertex>', x.vf || '#include <fog_vertex>');
        s.fragmentShader = '#undef USE_SHADOWMAP\n#ifdef Q_FINE\nvarying vec3 vFine;\n#endif\n#ifdef N_CORPS\nvarying float vOmbre;\n#endif\n' + s.fragmentShader.replace('#include <common>', '#include <common>\n' + compter1(x.f).replace('GMATIERE', D_MAT)).replace('#include <map_fragment>', x.fc).replace('#include <normal_fragment_begin>', x.fn)
          .replace('#include <lights_fragment_end>', x.fl).replace('#include <opaque_fragment>', x.sortie || '#include <opaque_fragment>').replace('#include <lights_fragment_begin>', LAMPE_F);
      };
      m.customProgramCacheKey = function () { return 'quad-nature|' + nom + '|' + (MQ.matieres ? MQ.matieres.couches + (MQ.matieres.fines ? 'f' : '') : 0) + '|' + varis.length + '|' + rocs.length + '|' + JSON.stringify(def); };
      return habiller(m, { sommet: true, dehors: !!x.dehors });
    }
    function ombreuse(vs, fs, uu) { var m = garder(new THREE.ShaderMaterial({ uniforms: uu, vertexShader: vs, fragmentShader: fs, side: THREE.DoubleSide })); m.name = 'nature-ombre'; return m; }

    /* ---------------------------------------------------------------- suites de paquets */
    function numeros(n) { var a = new Float32Array(n * 3), i; for (i = 0; i < n; i++) a[i * 3] = i; return new THREE.BufferAttribute(a, 3); }
    var numG = numeros(GROS * 3), numP = numeros(PETIT * 3), num6 = numeros(6);
    function suite(nom, num, cap, mat, ordre, taille, ombre) {
      var g = garder(new THREE.InstancedBufferGeometry()), T = taille === 1 ? new Uint32Array(cap) : new Uint32Array(cap * 2), a = new THREE.InstancedBufferAttribute(T, taille), m;
      a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', num); g.setAttribute(taille === 1 ? 'aPlante' : 'aBloc', a); g.instanceCount = 0;
      m = new THREE.Mesh(g, mat); m.name = 'nature-' + nom; m.frustumCulled = false; m.renderOrder = ordre; m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = false;
      if (ombre) { m.userData.fixe = true; m.customDepthMaterial = mat; m.layers.mask = 0; m.onAfterShadow = eteindre; }
      if (mat.alphaToCoverage) { m.onBeforeRender = sansAlpha; m.onAfterRender = avecAlpha; }
      groupe.add(m);
      return { mesh: m, geo: g, attr: a, T: T, cap: cap, n: 0, tri: num.count / 3, r: { start: 0, count: 0 }, taille: taille };
    }
    function eteindre() { this.layers.mask = 0; }
    /* la transparence des feuillages ne sert qu’à choisir les échantillons ; écrite dans l’image, elle percerait la toile et borderait de noir les photos qu’on en tire */
    function sansAlpha() { gl.colorMask(true, true, true, false); }
    function avecAlpha() { gl.colorMask(true, true, true, true); }
    /* n’envoie que ce qui sert */
    function publier(s) {
      s.geo.instanceCount = s.n; s.mesh.visible = s.n > 0; if (!s.n) return;
      s.r.start = 0; s.r.count = s.n * s.taille; if (!s.attr.updateRanges.length) s.attr.updateRanges.push(s.r); s.attr.needsUpdate = true;
    }

    /* l’altitude la plus basse, à peu près, du carré et de l’ourlet : celles des plantes se comptent de là */
    var BASE = (function () { var i, j, m = 1e9; for (j = -8; j <= 48; j++) for (i = -8; i <= 48; i++) m = Math.min(m, monde.hauteur(X0 + i * COTE / 40, Z0 + j * COTE / 40)); return Math.floor(m) - 60; })();
    u.nBase.value = BASE;
    var groupe = new THREE.Group(); groupe.name = 'nature'; groupe.matrixAutoUpdate = false;

    /* ================================================================ les plantes, telles qu’elles sont gardées */
    /*
     * P : x, y, z depuis le coin, hauteur ; PU : ce que lit la carte graphique (quatre mots par plante ou par roche) ; cle, gen, vari : ce que relit le tri. nivA : le niveau montré ; nivB, nivT : celui qui le remplace, et où en est
     * le fondu (0 : au repos ; 1..127 : il monte ; 128..254 : l’ancien s’efface) ; vuI : la dernière image où on l’a vue. Hors du champ, une plante change de niveau sans fondu.
     */
    var NP = Q.pages, P = new Float32Array(NP * PAGE * 4), PU = new Uint32Array(NP * PAGE * 4), cle = new Float32Array(NP * PAGE), gen = new Uint8Array(NP * PAGE), vari = new Uint8Array(NP * PAGE), libres = new Int16Array(NP), nLibres = 0, tPl;
    var nivA = new Uint8Array(NP * PAGE), nivB = new Uint8Array(NP * PAGE), nivT = new Uint8Array(NP * PAGE), vuI = new Uint8Array(NP * PAGE);
    var NG = GRILLE * GRILLE, PC = 14, REJET = 2.2, RM = Math.floor(MAJEURS * 255);      // au plus 14 pages par carreau ; m : en dessous, un arbre n’est qu’un rejet, montré comme un buisson ; rang du dernier arbre gardé au loin
    var qui = new Int32Array(NG).fill(-1), etat = new Uint8Array(NG), cA = new Int16Array(NG), cM = new Int16Array(NG), cB = new Int16Array(NG), cP = new Int16Array(NG * PC), cN = new Uint8Array(NG), cY = new Float32Array(NG), cR = new Float32Array(NG), cMa = new Float32Array(NG), cMb = new Float32Array(NG), cH = new Float32Array(NG), cSol = new Float32Array(NG), cC = new Float32Array(NG);
    var rqui = new Int32Array(256).fill(-1), rN = new Int16Array(256), rP = new Int16Array(256 * 8), rNp = new Uint8Array(256), rY = new Float32Array(256), rR = new Float32Array(256), rM = new Float32Array(256);
    var table, tableR, varis = [], parE = [], rocs = [], parN = [], perdues = 0;
    for (nLibres = 0; nLibres < NP; nLibres++) libres[nLibres] = NP - 1 - nLibres;
    function prendre() { if (nLibres > 0) return libres[--nLibres]; perdues++; return -1; }
    function rendre(p) { libres[nLibres++] = p; }
    function envoyerPage(p) {
      renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(tPl).__webglTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, (p & 31) * 32, p >> 5, 32, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, PU, p * PAGE * 4); renderer.state.unbindTexture();
    }

    /*
     * La variante : tirée au sort selon les poids du pays (PAYS), mais d’autant moins souvent que sa taille est loin de celle demandée. choix[essence] = [[variante, −log du poids, altitude la
     * plus basse, buisson ?]…]
     */
    var choix = [];
    function peser() {
      var T = PAYS[S.carte && S.carte.id] || {}, nom = {}, e; varis.forEach(function (V) { nom[V.nom] = V.rang; });
      for (e = 1; e <= 13; e++) {
        choix[e] = Object.keys(T[e] || {}).filter(function (n) { return nom[n] !== undefined; }).map(function (n) { return [nom[n], -Math.log(T[e][n]), ALTITUDE[n] && ALTITUDE[n][S.carte.id] || -1e9, varis[nom[n]].essence > 7]; });
        if (!choix[e].length) choix[e] = (parE[e] || parE[3]).map(function (k) { return [k, 0, -1e9, varis[k].essence > 7]; });
      }
    }
    function choisir(e, h, x, z, y) {
      var L = choix[e], m = 1e9, r = L[0][0], k, d, q, grand = e <= 7 && h >= REJET;
      for (k = 0; k < L.length; k++) { q = L[k]; if (y < q[2] || grand && q[3]) continue; d = 4 * Math.abs(Math.log(h / varis[q[0]].h)) + q[1] + Math.log(-Math.log(0.998 * hasard(x, z, 5 + k) + 0.001)); if (d < m) { m = d; r = q[0]; } }
      return r;
    }
    function rangDe(x, z) { return Math.floor(255.99 * hasard(x, z, 13)); }
    function six(v) { return borne(Math.round(v * 31.5), 0, 63); }
    function dix(v, bas, etendue) { return borne(Math.round(Math.log(v / bas) / etendue * 1023), 0, 1023); }
    /* la place : 18 bits (voir CRANS), l’altitude sur 16 bits à 2 cm */
    function serrerPlace(j, x, y, z) { PU[j] = borne(Math.round((x + RECUL) * CRANS), 0, 262143); PU[j + 1] = borne(Math.round((z + RECUL) * CRANS), 0, 262143); PU[j + 2] = borne(Math.round((y - BASE) * 50), 0, 65535); }
    function serrerPlante(id, x, y, z, h, l, cap, t, a, b, v, g) {
      var j = id * 4, c = 0.84 + 0.30 * a, d = (b - 0.5) * 0.17; serrerPlace(j, x, y, z);
      PU[j] |= v << 18 | rangDe(x, z) << 24; PU[j + 1] |= (Math.round(cap * 40.743665) & 255) << 18 | six(t[0] * c * (1 + d)) << 26; PU[j + 2] |= dix(h, 0.1, LOG_H) << 16 | six(t[1] * c) << 26;
      PU[j + 3] = borne(Math.round((l / h - 0.6) * 255), 0, 255) | centimetres(assise) << 8 | g << 16 | six(t[2] * c * (1 - 1.4 * d)) << 18;
    }
    /* assise : relief au mètre moins vrai sol, à l’endroit de la plante qu’on écrit */
    var assise = 0;
    function centimetres(d) { return borne(Math.round(d * 100) + 128, 0, 255); }
    /*
     * Au-delà du carré, un carreau (ci, cj) prend les plantes et les roches de celui qui lui fait face (fI, fJ), en miroir : la place x devient pX · x + qX. Elles reposent sur le sol que l’on y voit, et ce que le hasard décide se
     * tire à la place d’ici : une autre variante, un autre cap. Rien ne pousse dans la mer, ni dans les murs des maisons du pays. Où le lit d’une rivière grimperait (quad-decor.js, lits), le carreau se sème en deux fois : ce qui
     * lui fait face là où on le voit, puis, ailleurs, ce que porte l’autre coin du pays, quelques carreaux plus loin (viser ; autre : de combien, vers l’est et vers le sud).
     */
    var AU = Math.floor((MQ.ourlet || 0) / CARREAU), pX = 1, pZ = 1, qX = 0, qZ = 0, fI = 0, fJ = 0, ailleurs = false, murs = new Float32Array(64 * 6), nMurs = 0, muX = 0, muZ = 0, semis = 1, vise = 0, autre = null;
    function numero(ci, cj) { return (cj + 16) * 128 + ci + 16; }
    function existe(ci, cj) { return ci >= -AU && cj >= -AU && ci < NC + AU && cj < NC + AU; }
    function enFace(c) { return c < 0 ? -1 - c : c < NC ? c : 2 * NC - 1 - c; }
    function mele(ci, cj) { for (var k = 0; k < 9; k++) if (MQ.grimpe(ci * CARREAU + 0.5 + 15.5 * (k % 3), cj * CARREAU + 0.5 + 15.5 * ((k / 3) | 0))) return true; return false; }
    function viser(t) { if (t === vise) return; var s = t ? 1 : -1; vise = t; fI += s * autre[0]; fJ += s * autre[1]; qX -= pX * s * autre[0] * CARREAU; qZ -= pZ * s * autre[1] * CARREAU; }
    function regarder(ci, cj) {
      var B = monde.decor && monde.decor.atelier && monde.decor.atelier.bati, x = X0 + ci * CARREAU, z = Z0 + cj * CARREAU; fI = enFace(ci); fJ = enFace(cj); ailleurs = fI !== ci || fJ !== cj; nMurs = 0;
      pX = fI === ci ? 1 : -1; qX = ci < NC ? 0 : 2 * COTE; pZ = fJ === cj ? 1 : -1; qZ = cj < NC ? 0 : 2 * COTE; muX = x + 16; muZ = z + 16;
      if (ailleurs && B && B.parcourir) B.parcourir(x, z, x + CARREAU, z + CARREAU, mur);
      vise = 0; autre = ailleurs && MQ.autre(ci, cj) || null; semis = autre && mele(ci, cj) ? 2 : 1;
    }
    function mur(x, z, a, b, cap) {
      var q = nMurs * 6; if (nMurs >= 64 || Math.abs(x - muX) > 19 + a + b || Math.abs(z - muZ) > 19 + a + b) return;
      murs[q] = x - X0; murs[q + 1] = z - Z0; murs[q + 2] = Math.cos(cap); murs[q + 3] = Math.sin(cap); murs[q + 4] = a + 2.5; murs[q + 5] = b + 2.5; nMurs++;
    }
    function libre(x, z, y) {
      var k, q, a, b; if (y < 1 || semis > 1 && MQ.grimpe(x, z) !== (vise === 1)) return false;
      for (k = 0; k < nMurs; k++) { q = k * 6; a = x - murs[q]; b = z - murs[q + 1]; if (Math.abs(a * murs[q + 2] - b * murs[q + 3]) < murs[q + 4] && Math.abs(a * murs[q + 3] + b * murs[q + 2]) < murs[q + 5]) return false; }
      return true;
    }
    /* de combien le sol montré en (x, z) passe celui de son reflet (a, b), pris dans le monde */
    function raccord(x, z, a, b) { return monde.hauteur(x + X0, z + Z0) - S.base(a, b); }
    /* un pin sur trente, un feuillu ou un buisson sur cinquante a soif, ou meurt : il brunit, plus ou moins */
    var roux = [1, 1, 1];
    function roussir(t, e, s) { if (s > (e < 3 ? 0.034 : 0.02)) return t; var k = 0.60 + s * 12, m = e < 3 ? 0.92 : 0.80; roux[0] = t[0] * (1 + k * 0.85) * m; roux[1] = t[1] * (1 - k * 0.18) * m; roux[2] = t[2] * (1 - k * 0.05) * m; return roux; }
    /* e : essence ; x, z depuis le coin ; r : houppier voulu, 0 s’il n’est pas connu */
    function ecrire(id, e, x, y, z, h, r, cap, a) {
      var v = choisir(e, h, x, z, y), V = varis[v], l = r > 0 ? borne(r / (V.r * h / V.h), 0.65, 1.5) * h : h, i = id * 4, g = e === 12 ? 2 : e <= 7 && h >= REJET ? 0 : 1;
      P[i] = x; P[i + 1] = y; P[i + 2] = z; P[i + 3] = h; serrerPlante(id, x, y, z, h, l, cap, g ? V.teinte : roussir(V.teinte, e, hasard(x, z, 21)), a, hasard(x, z, 3), v, g);
      cle[id] = Math.sqrt(h); gen[id] = g; vari[id] = v; vuI[id] = 0;
      return V.rayon * l;
    }

    /* ---------------------------------------------------------------- un carreau de 32 m entre en scène, ou en sort */
    var liste = [], VIDE = [], rang = 0, feuille = -1, bas = 0, haut = 0, ray = 0;
    /* une place de plus dans le carreau s ; −1 s’il n’y en a plus */
    function place(s) { if (rang % PAGE === 0) { if (cN[s] >= PC || (feuille = prendre()) < 0) return -1; cP[s * PC + cN[s]++] = feuille; } return feuille * PAGE + (rang++) % PAGE; }
    function borner(y, h, r) { if (y < bas) bas = y; if (y + h > haut) haut = y + h; if (r > ray) ray = r; }
    function oublier(s) { var k; for (k = 0; k < cN[s]; k++) rendre(cP[s * PC + k]); cN[s] = 0; cA[s] = cB[s] = cM[s] = 0; qui[s] = -1; etat[s] = 0; }
    /* ne garde que les arbres */
    function alleger(s) { var k = Math.ceil(cA[s] / PAGE), i; for (i = k; i < cN[s]; i++) rendre(cP[s * PC + i]); cN[s] = k; cB[s] = 0; etat[s] = 1; }
    /* rien ne sort du cœur d’un gros bloc */
    function dansRoche(L, x, z) { var k, r, d, t; for (k = 0; k < L.length; k++) { r = L[k]; t = 0.38 * Math.min(r.a, r.c); if (t < 0.3) continue; d = x - r.x; if (d > t || d < -t) continue; d = d * d + (z - r.z) * (z - r.z); if (d < t * t) return true; } return false; }
    /* les arbres qui resteront au loin d’abord, les autres ensuite, dans les mêmes pages ; puis les buissons, dans les leurs */
    function remplir(ci, cj, s, besoin) {
      var L, i, k, id, x, z, h, e, x0, z0, t, ma = 0, mb = 0, y, r, passe, m, R0, sol = 1e9, cime = 0, y0 = 1e9, y1 = -1e9;
      if (qui[s] >= 0) oublier(s);
      regarder(ci, cj);
      qui[s] = numero(ci, cj); etat[s] = besoin; cA[s] = cB[s] = cM[s] = 0; rang = 0; bas = 1e9; haut = -1e9; ray = 0;
      assise = -0.03; if (besoin === 1) {
        for (passe = 0; passe < 2; passe++) for (t = 0; t < semis; t++) { viser(t); x0 = fI * CARREAU; z0 = fJ * CARREAU; if (!passe || semis > 1) m = S.troncs(x0 + 16 + X0, z0 + 16 + Z0, 22.7, liste); for (i = 0; i < m; i++) {
          L = liste[i]; x = L.x - X0; z = L.z - Z0; e = L.essence; h = L.h; if (x < x0 || z < z0 || x >= x0 + CARREAU || z >= z0 + CARREAU || e < 1 || e > 7 || h < REJET) continue;
          x = pX * x + qX; z = pZ * z + qZ; if ((rangDe(x, z) > RM) !== (passe === 1)) continue;
          y = S.base(L.x, L.z) - 0.05; if (ailleurs) { y += raccord(x, z, L.x, L.z); if (!libre(x, z, y)) continue; } id = place(s); if (id < 0) break;
          r = ecrire(id, e, x, y, z, h, 0, 6.2832 * hasard(x, z, 1), hasard(x, z, 2)); borner(y, h, r); if (cle[id] > ma) ma = cle[id]; cA[s]++; if (!passe) cM[s]++; cime += y + 0.6 * h; if (y < y0) y0 = y; if (y > y1) y1 = y;
        } }
      } else {
        for (passe = 0; passe < 3; passe++) for (t = 0; t < semis; t++) {
          viser(t); L = S.plantesDe(fI, fJ); R0 = S.rochesDe(fI, fJ) || VIDE; if (passe === 2 && !t) rang = 0;
          for (i = 0; L && i < L.n; i++) {
            e = L.essence[i]; h = L.h[i]; if (e < 1 || e > 13 || (e <= 7 && h >= REJET) !== (passe < 2)) continue;
            x = pX * (L.x[i] - X0) + qX; z = pZ * (L.z[i] - Z0) + qZ; if (passe < 2 && (rangDe(x, z) > RM) !== (passe === 1)) continue;
            y = L.y[i]; if (R0.length && dansRoche(R0, L.x[i], L.z[i])) continue; assise = S.base(L.x[i], L.z[i]) - y - 0.11; if (ailleurs) { y += raccord(x, z, L.x[i], L.z[i]); if (!libre(x, z, y)) continue; } id = place(s); if (id < 0) break;
            r = ecrire(id, e, x, y, z, h, L.r[i], passe === 2 ? L.cap[i] * RAD : 6.2832 * hasard(x, z, 1), passe === 2 ? L.teinte[i] : hasard(x, z, 2)); borner(y, h, r);
            if (passe === 2) { cB[s]++; if (cle[id] > mb) mb = cle[id]; } else { cA[s]++; if (!passe) cM[s]++; if (cle[id] > ma) ma = cle[id]; cime += y + 0.6 * h; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          }
        }
      }
      for (k = 0; k < 9; k++) { x = X0 + ci * CARREAU + 0.5 + 15.5 * (k % 3); z = Z0 + cj * CARREAU + 0.5 + 15.5 * ((k / 3) | 0); r = ailleurs ? monde.hauteur(x, z) : S.base(x, z); if (r < sol) sol = r; }
      if (haut < bas) bas = haut = sol;
      cH[s] = haut; cSol[s] = sol - 0.5; cC[s] = cA[s] ? cime / cA[s] - 0.35 * (y1 - y0) : -1e9;
      cY[s] = (bas + haut) / 2; cR[s] = Math.sqrt(512 + (haut - bas) * (haut - bas) / 4) + ray; cMa[s] = ma; cMb[s] = mb;
      for (k = 0; k < cN[s]; k++) envoyerPage(cP[s * PC + k]);
    }
    /* la nature du sol à 2 m près, telle que la carte la donne : 4 bits de couche pour la couleur de la terre au pied, et la fraîcheur de l’endroit pour la mousse (0..3) */
    var NATS = S.carte && (S.carte.natureSol || S.carte.nature), NN = Math.round(COTE / 2) + 1, FRAIS = [0, 0, 0, 0, 1, 0, 1, 2, 3, 2, 0, 0, 0, 0], pMou = {};
    function natureA(x, z) { return NATS ? NATS[Math.round(borne(z / 2, 0, NN - 1)) * NN + Math.round(borne(x / 2, 0, NN - 1))] & 31 : 6; }
    /* une roche prend la forme que le sol lui a donnée, ou la plus ressemblante de son pays ; fixe : un obstacle de mission, à sa hauteur */
    function ecrireRoche(id, r, fixe) {
      var f = r.forme, q, x = r.x - X0, z = r.z - Z0, i = id * 4, n = natureA(x, z), h, a, b, c, m, w = FRAIS[n] || 0, y = r.y, cap = r.cap;
      if (ailleurs && !fixe) { x = pX * x + qX; z = pZ * z + qZ; y += raccord(x, z, r.x, r.z); if (!libre(x, z, y)) return -1; if (pX * pZ < 0) cap = 360 - cap; }
      if (w && S.pistePres(r.x, r.z, 4, pMou) && Math.abs(pMou.ecart) < pMou.largeur * 0.5 + 0.3) w = 0;                    /* sur une piste, on roule dessus : la pierre reste nue */
      h = hasard(x, z, 4);
      if (!(f >= 0 && f < rocs.length)) { m = parN[r.nature] || parN[S.carte && S.carte.roche] || parN[0]; f = m[Math.floor(h * 0.999 * m.length)]; }
      q = rocs[f]; if (w && w < 3 && hasard(x, z, 9) < 0.35) w++; P[i] = x; P[i + 1] = y; P[i + 2] = z;
      a = r.a / q.a * q.ref; b = r.b / q.b * q.ref; c = r.c / q.c * q.ref; m = Math.max(a, b, c); P[i + 3] = b; serrerPlace(i, x, P[i + 1], z);
      PU[i] |= f << 18 | Math.floor(hasard(x, z, 6) * 31.9) << 23 | coucheDe(n) << 28; PU[i + 1] |= (Math.round(cap * RAD * 651.8986) & 4095) << 18 | w << 30; PU[i + 2] |= dix(a, 0.02, LOG_R) << 16;
      PU[i + 3] = dix(b, 0.02, LOG_R) | dix(c, 0.02, LOG_R) << 10 | centimetres(fixe ? 0 : Math.min(0, S.base(r.x, r.z) - 0.25 * r.b - r.y)) << 20; vari[id] = f; gen[id] = 9; vuI[id] = 0; cle[id] = m;
      return m;
    }
    function oublierR(s) { var k; for (k = 0; k < rNp[s]; k++) rendre(rP[s * 8 + k]); rNp[s] = 0; rN[s] = 0; rqui[s] = -1; }
    function remplirR(ci, cj, s) {
      var L, i, k, page = -1, n = 0, m = 0, t; bas = 1e9; haut = -1e9;
      if (rqui[s] >= 0) oublierR(s); rqui[s] = numero(ci, cj); regarder(ci, cj); L = S.rochesDe(fI, fJ) || VIDE;
      for (i = 0; i < L.length; i++) {
        if (L[i].genre !== 'forme' && L[i].genre !== 'dome') continue;
        if (n === rNp[s] * PAGE) { if (rNp[s] >= 8 || (page = prendre()) < 0) break; rP[s * 8 + rNp[s]++] = page; }
        t = ecrireRoche(page * PAGE + n % PAGE, L[i]); if (t < 0) continue; if (t > m) m = t; t = P[(page * PAGE + n % PAGE) * 4 + 1]; if (t < bas) bas = t; if (t > haut) haut = t; n++;
      }
      if (haut < bas) bas = haut = 0; rN[s] = n; rY[s] = (bas + haut) / 2; rR[s] = Math.sqrt(512 + (haut - bas) * (haut - bas) / 4) + m; rM[s] = m;
      for (k = 0; k < rNp[s]; k++) envoyerPage(rP[s * 8 + k]);
    }

    /* ---------------------------------------------------------------- les carreaux autour de l’œil, du plus proche au plus lointain */
    var RA = Q.arbres + 24, RB = Q.buissons + 24, RR = Q.roches + 24, nOff = 0, offI, offJ, offD, cc = 1e9, cd = 1e9, curseur = 0;
    (function () {
      var n = Math.ceil(RA / CARREAU), L = [], i, j, d; for (j = -n; j <= n; j++) for (i = -n; i <= n; i++) { d = Math.sqrt(i * i + j * j) * CARREAU; if (d <= RA) L.push([d, i, j]); }
      L.sort(function (a, b) { return a[0] - b[0]; }); nOff = L.length; offI = new Int8Array(nOff); offJ = new Int8Array(nOff); offD = new Float32Array(nOff); L.forEach(function (q, k) { offD[k] = q[0]; offI[k] = q[1]; offJ[k] = q[2]; });
    })();
    /* l’œil a changé de carreau : les plus lointains partent, et l’on reprend la file au début */
    function recentrer(ci, cj) {
      var s, a, b, d; if (ci === cc && cj === cd) return; cc = ci; cd = cj; curseur = 0;
      for (s = 0; s < NG; s++) if (qui[s] >= 0) { a = (qui[s] & 127) - 16 - ci; b = (qui[s] >> 7) - 16 - cj; d = Math.sqrt(a * a + b * b) * CARREAU; if (d > RA + 40) oublier(s); else if (etat[s] === 2 && d > RB + 40) alleger(s); }
      for (s = 0; s < 256; s++) if (rqui[s] >= 0) { a = (rqui[s] & 127) - 16 - ci; b = (rqui[s] >> 7) - 16 - cj; if (Math.sqrt(a * a + b * b) * CARREAU > RR + 40) oublierR(s); }
    }
    function charger(fin, jusque) {
      var k, ci, cj, s, b, n = 0;
      while (curseur < nOff && offD[curseur] <= jusque) {
        k = curseur; ci = cc + offI[k]; cj = cd + offJ[k];
        if (existe(ci, cj)) {
          b = offD[k] <= RB ? 2 : 1; s = (cj & 63) << 6 | (ci & 63);
          if (qui[s] !== numero(ci, cj) || etat[s] < b) {
            if (n && maintenant() >= fin) return n;
            if (b === 2 && S.preparer) {
              if (!S.preparer(enFace(ci), enFace(cj), Math.max(0.1, fin - maintenant()))) return n + 1;
              regarder(ci, cj); if (semis > 1 && !S.preparer(fI + autre[0], fJ + autre[1], Math.max(0.1, fin - maintenant()))) return n + 1;
            }
            remplir(ci, cj, s, b); n++;
          }
          s = (cj & 15) << 4 | (ci & 15);
          if (offD[k] <= RR && rqui[s] !== numero(ci, cj)) { if (n && maintenant() >= fin) return n; remplirR(ci, cj, s); n++; }
        }
        curseur++;
      }
      return n;
    }

    /* ================================================================ les portraits, faits une fois par la carte graphique */
    /*
     * Place chaque variante (quatre directions et la vue d’en haut) dans l’image ; vue de derrière, une silhouette est la même, retournée : quatre en valent huit. La distance où commence un portrait croît comme √hauteur, sa taille à l’écran aussi :
     * e est celle d’un arbre de 12,5 m ; la plus grande qui tienne. Les buissons, plus souvent tout près de la piste, sont un peu plus finement peints.
     */
    function placer() {
      var L = [], v, V, e = Q.tuile, essai, l, h, x, y, haut, k, A = Q.atlas, ok;
      for (v = 0; v < varis.length; v++) if (varis[v].essence !== 12) L.push(varis[v]);
      for (essai = 0; essai < 60; essai++) {
        L.forEach(function (q) { q.ph = Math.max(20, 2 * Math.round(e * (q.essence <= 7 ? 0.283 : 0.36) * Math.sqrt(q.h) / 2)); q.pl = 2 * Math.ceil(q.ph * (2 * q.rayon) / (q.top - q.bas) / 2 + 1); q.pt = Math.min(q.ph, q.pl); });
        L.sort(function (a, b) { return b.ph - a.ph || b.pl - a.pl; });
        x = y = haut = 0; ok = true;
        for (v = 0; v < L.length && ok; v++) { V = L[v]; for (k = 0; k < 2; k++) { l = k ? V.pt : V.pl * 4; h = k ? V.pt : V.ph; if (x + l > A[0]) { x = 0; y += haut; haut = 0; } if (y + h > A[1]) { ok = false; break; } V['x' + k] = x; V['y' + k] = y; x += l; haut = Math.max(haut, h); } }
        if (ok) { placer.cote = e; return L; } e *= 0.965;
      }
      return [];
    }
    function portraits() {
      var L = placer(), A = Q.atlas, lm = 0, hm = 0, sc = new THREE.Scene(), cam = new THREE.Camera(), rtPC, rtPN, rtPO, PO = 16, bande, plein, mPose, mTirage, dir, gP, gT, pose, tir, i = 0, suiteT = Promise.resolve();
      for (i = 0; i < varis.length * 3; i++) uI.nCase.value.push(new V4());
      L.forEach(function (V) {
        var c = uI.nCase.value, v = V.rang * 3; lm = Math.max(lm, V.pl); hm = Math.max(hm, V.ph);
        c[v].set(V.x0 / A[0], V.y0 / A[1], V.x1 / A[0], V.y1 / A[1]); c[v + 1].set(V.pl / A[0], V.ph / A[1], V.rayon, V.bas); c[v + 2].set(V.top, V.pt / A[0], V.clarte[2], V.clarte[3]);
      });
      function cible(l, h, plus) { var p = { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false, stencilBuffer: false }, k; for (k in plus) p[k] = plus[k]; return new THREE.WebGLRenderTarget(l, h, p); }
      bande = cible(lm * 16, hm * 4, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthTexture: new THREE.DepthTexture(lm * 16, hm * 4, THREE.UnsignedIntType) }); rtPC = cible(A[0], A[1]); rtPN = cible(A[0] / 2, A[1] / 2); rtPO = cible(PO * 5, PO * Math.max(1, L.length));
      /* tous les morceaux de la plante la plus lourde, dans quatre directions */
      gP = new THREE.InstancedBufferGeometry(); gP.setAttribute('position', numP); dir = new THREE.InstancedBufferAttribute(new Uint32Array(4 * 140 * 2), 2); gP.setAttribute('aBloc', dir);
      mPose = new THREE.ShaderMaterial({ uniforms: joindre(uP, { nPose: { value: new V4() }, nPose2: { value: new V4() }, nTeinte: { value: new THREE.Vector3(1, 1, 1) }, nQuoi: { value: 0 } }), vertexShader: POSE_V, fragmentShader: POSE_F, side: THREE.DoubleSide });
      gT = new THREE.BufferGeometry(); gT.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      mTirage = new THREE.ShaderMaterial({ uniforms: { nBande: { value: bande.texture }, nProf: { value: bande.depthTexture }, nCouv: { value: null }, nOu: { value: new V4() }, nVers: { value: new V4() }, nTuile: { value: new V2() } }, vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: TIRAGE_F, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
      pose = new THREE.Mesh(gP, mPose); tir = new THREE.Mesh(gT, mTirage); pose.frustumCulled = tir.frustumCulled = false; sc.add(pose); sc.add(tir); plein = new THREE.Color();
      function tirer(but, x, y, l, h, lt, ht) { mTirage.uniforms.nVers.value.set(x, y, lt / l, ht / h); but.viewport.set(x, y, l, h); but.scissor.copy(but.viewport); but.scissorTest = true; renderer.setRenderTarget(but); renderer.render(sc, cam); }
      /* k : 0 : quatre directions ; 1 : d’en haut */
      function un(V, k, quoi) {
        var n = 0, t = V.rang * 9 + (V.grappes ? 3 : 0), q, j, nb = table[t + 1] * 4 + table[t + 2], rt = renderer.getRenderTarget(), ac = renderer.autoClear, al = renderer.getClearAlpha(), but = quoi ? rtPN : rtPC, e = quoi ? 2 : 1, vues = k ? 1 : 4, l = k ? V.pt : V.pl, h = k ? V.pt : V.ph;
        for (j = 0; j < vues; j++) for (q = 0; q < nb; q++) { dir.array[n * 2] = j; dir.array[n * 2 + 1] = table[t] + q; n++; }
        dir.needsUpdate = true; gP.instanceCount = n; renderer.getClearColor(plein); renderer.autoClear = false;
        if (!k) mPose.uniforms.nPose.value.set(V.rayon, V.bas, V.top, 0); else mPose.uniforms.nPose.value.set(V.rayon, -V.rayon, V.rayon, -1);
        mPose.uniforms.nPose2.value.set(l * 4 / bande.width, h * 4 / bande.height, V.grappes ? GRAIN_G / V.h : 0, V.grappes || 1); mPose.uniforms.nQuoi.value = quoi; mPose.uniforms.nTeinte.value.set(V.bois[0], V.bois[1], V.bois[2]);
        pose.visible = true; tir.visible = false; renderer.setRenderTarget(bande); renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false); renderer.render(sc, cam);
        pose.visible = false; tir.visible = true; mTirage.uniforms.nOu.value.set(V['x' + k] / e, V['y' + k] / e, quoi ? 3 : 2, quoi); mTirage.uniforms.nCouv.value = quoi ? rtPC.texture : null; mTirage.uniforms.nTuile.value.set(l / e, h / e);
        tirer(but, V['x' + k] / e, V['y' + k] / e, l * vues / e, h / e, l * vues / e, h / e);
        if (quoi) { mTirage.uniforms.nOu.value.w = 2; tirer(rtPO, k ? PO * 4 : 0, L.indexOf(V) * PO, PO * vues, PO, l * vues / e, h / e); }
        renderer.setRenderTarget(rt); renderer.setClearColor(plein, al); renderer.autoClear = ac;
      }
      L.forEach(function (V, q) {
        suiteT = suiteT.then(function () { verifie(); un(V, 0, 0); un(V, 1, 0); un(V, 0, 1); un(V, 1, 1); progres(0.45 + 0.25 * q / L.length, 'Les arbres, vus de loin…'); return souffler(); });
      });
      function finir() { bande.depthTexture.dispose(); bande.dispose(); rtPC.dispose(); rtPN.dispose(); rtPO.dispose(); mPose.dispose(); mTirage.dispose(); gT.dispose(); gP.dispose(); }
      function relire(rt) { var d = new Uint8Array(rt.width * rt.height * 4); renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, d); return d; }
      /* le creux moyen de la plante, avant et après les ombres peintes : leur rapport revient au portrait */
      function rendreClarte(n, o) {
        L.forEach(function (V, q) {
          var k, x, y, i, a, b, f, l, h, x0, y0;
          for (k = 0; k < 2; k++) {
            for (a = b = y = 0; y < PO; y++) for (x = k ? PO * 4 : 0; x < (k ? PO * 5 : PO * 4); x++) { i = ((q * PO + y) * PO * 5 + x) * 4; if (o[i + 2] > 30) { a += o[i] * o[i + 2]; b += o[i + 1] * o[i + 2]; } }
            f = b ? borne(a / b, 1, 1.8) : 1; V['creux' + k] = f; x0 = V['x' + k] / 2; y0 = V['y' + k] / 2; l = (k ? V.pt : V.pl * 4) / 2; h = (k ? V.pt : V.ph) / 2;
            for (y = y0; y < y0 + h; y++) for (x = x0; x < x0 + l; x++) { i = (y * A[0] / 2 + x) * 4 + 2; n[i] = Math.min(255, n[i] * f + 0.5); }
          }
        });
      }
      return suiteT.then(function () {
        /* relus, réduits sans que les houppiers s’éclaircissent au loin, puis serrés comme le reste */
        var c = relire(rtPC), n = relire(rtPN), T = [], r, t; rendreClarte(n, relire(rtPO)); finir(); L.forEach(function (V) { var k; for (k = 0; k < 4; k++) T.push([V.x0 + k * V.pl, V.y0, V.pl, V.ph]); T.push([V.x1, V.y1, V.pt, V.pt]); });
        t = lineaire(texture(n, A[0] / 2, A[1] / 2, THREE.RGBAFormat, THREE.UnsignedByteType, null, 5.333, 'portraits'), true); t.generateMipmaps = true; uI.nPortN.value = envoyer(t);
        r = reduire(c, A[0], A[1], T, 0, T.map(function () { return PENTE_P; }), NET_P, true); return tranches(r.etape).then(function () { return feuilles(r.niveaux, 'portraits', false, 1); }).then(function (t) { uI.nPortC.value = t; });
      }, function (e) { finir(); throw e; });
    }

    /* ================================================================ les touffes d’herbe : huit façons d’employer les trois herbes de l’image des plantes */
    /*
     * par espèce : largeur, hauteur (m), souplesse, part de sa propre couleur (le reste vient de la photo du sol), cette couleur ; puis son dessin : lequel, et la part de sa hauteur qu’on en prend.
     * Les brins de l’image ont deux à quatre millimètres : à ces tailles, ils gardent leur finesse vraie.
     */
    var ESPECES = [
      [0.30, 0.20, 0.50, 0.42, 0.096, 0.118, 0.046, 'herbe3', 1], [0.29, 0.27, 0.60, 0.40, 0.104, 0.122, 0.050, 'herbe1', 1], [0.38, 0.35, 0.70, 0.50, 0.225, 0.182, 0.098, 'herbe1', 1], [0.40, 0.28, 0.60, 0.50, 0.205, 0.172, 0.092, 'herbe3', 1],
      [0.42, 0.40, 0.80, 0.55, 0.235, 0.192, 0.108, 'herbe2', 0.52], [0.36, 0.62, 0.95, 0.55, 0.235, 0.192, 0.108, 'herbe2', 1], [0.32, 0.13, 0.30, 0.45, 0.092, 0.112, 0.046, 'herbe3', 0.80], [0.30, 0.48, 0.85, 0.60, 0.190, 0.156, 0.092, 'herbe2', 0.94]
    ];
    function especes(meta) {
      var T = meta.taille; u.nEspece.value.length = u.nMoyenne.value.length = 0;
      ESPECES.forEach(function (e) {
        var r = meta.carreaux[e[7]], m = meta.moyennes[e[7]]; u.nEspece.value.push(new V4(e[0], e[1], e[2], e[3]), new V4(e[4], e[5], e[6], 0), new V4((r[0] + 5) / T[0], (r[1] + r[3] - 7) / T[1], (r[2] - 10) / T[0], (r[3] - 14) * e[8] / T[1]));
        u.nMoyenne.value.push(new THREE.Vector3(1 / m[0], 1 / m[1], 1 / m[2]));
      });
    }

    /* ================================================================ à chaque image : qui se voit, et à quel niveau */
    /*
     * Les nombres qui changent à chaque image tiennent dans des tableaux : réécrits dans des variables, ou passés d’une fonction à l’autre, certains moteurs en feraient à chaque fois un objet neuf.
     * A : ce que « hors » et « changer » lisent : 0..3 une boule, vue de l’œil ; 4 un carré de distance ; 5..7 ceux où finissent les trois premiers niveaux.
     * F : 0..2 l’œil, depuis le coin du carré ; 3 échelle des niveaux ; 5, 6 fin des ombres au pied (m², m) ; 7..11 triangles : total, plantes, roches, herbe, obstacles ;
     * 12, 13 heure et chemin du vent ; 14 ms par image ; 15, 16 l’œil de l’image d’avant ; 17 regard : 1 s’il plonge assez pour les portraits d’en haut.
     */
    var F = new Float64Array(20), A = new Float64Array(8), fr = new Float64Array(12), sG, sP, sI, sS, rG, rPe, oG, oP, oI, oRG, oRP, hP, hL, nVues = 0, nPort = 0, nHauts = 0, nOmis = 0, nRoches = 0, sT = new Float64Array(9), sR = new Float64Array(3);
    var pasF = 0, fige = true, vueC = 1, vueA = 0;            // avance d’un fondu à cette image (255 : fini) ; pas de fondu du tout ; numéros de cette image et de la précédente
    F[3] = 1; F[15] = F[16] = 1e9;
    /* les quatre faces du champ passent par l’œil : quatre normales suffisent, tournées vers l’intérieur */
    function lireCamera(camera) {
      var e, p, k, x, y, z, l, i; camera.updateMatrixWorld(); e = camera.matrixWorld.elements; p = camera.projectionMatrix.elements; F[0] = e[12] - X0; F[1] = e[13]; F[2] = e[14] - Z0;
      for (k = 0; k < 4; k++) {
        x = k === 0 ? p[0] : k === 1 ? -p[0] : 0; y = k === 2 ? p[5] : k === 3 ? -p[5] : 0; z = k === 0 ? p[8] - 1 : k === 1 ? -1 - p[8] : k === 2 ? p[9] - 1 : -1 - p[9];
        l = 1 / Math.sqrt(x * x + y * y + z * z); x *= l; y *= l; z *= l; i = k * 3;
        fr[i] = e[0] * x + e[4] * y + e[8] * z; fr[i + 1] = e[1] * x + e[5] * y + e[9] * z; fr[i + 2] = e[2] * x + e[6] * y + e[10] * z;
      }
    }
    function hors() { var x = A[0], y = A[1], z = A[2], r = -A[3]; return x * fr[0] + y * fr[1] + z * fr[2] < r || x * fr[3] + y * fr[4] + z * fr[5] < r || x * fr[6] + y * fr[7] + z * fr[8] < r || x * fr[9] + y * fr[10] + z * fr[11] < r; }
    /* les morceaux d’une maille, à la suite ; part : 0..63, celle du fondu */
    function morceaux(t, c, id, niv, part, G1, P1) {
      var f = t[c], n = t[c + 1], k, a = (id | niv << 24 | part << 26) >>> 0, T, i;
      if (n) { T = G1.T; i = G1.n; if (i + n > G1.cap) { nOmis++; return; } for (k = 0; k < n; k++, i++, f += 4) { T[i * 2] = a; T[i * 2 + 1] = f; } G1.n = i; }
      n = t[c + 2]; if (n) { T = P1.T; i = P1.n; if (i + n > P1.cap) { nOmis++; return; } for (k = 0; k < n; k++, i++, f++) { T[i * 2] = a; T[i * 2 + 1] = f; } P1.n = i; }
    }
    /* un arbre au loin : son portrait de côté et, si l’on plonge dessus, celui d’en haut. Le nuanceur mêle les deux */
    function portrait(id, part, arbre) {
      var i = id * 4, x, y, z; if (sI.n + 2 > sI.cap) { nOmis++; return; }
      sI.T[sI.n++] = (id | part << 26) >>> 0; if (!arbre || !F[17]) return;
      y = F[1] - P[i + 1] - 0.6 * P[i + 3]; if (y <= 0) return; x = P[i] - F[0]; z = P[i + 2] - F[2]; if (y * y > 0.176 * (x * x + y * y + z * z)) { sI.T[sI.n++] = (id | 16777216 | part << 26) >>> 0; nHauts++; }
    }
    function montrer(id, v, niv, part, g) { if (niv < 3) morceaux(table, v + niv * 3, id, niv, part, sG, sP); else if (g < 2) portrait(id, part, g === 0); }
    /* le niveau d’une plante ou d’une roche. Elle garde le sien tant qu’elle n’a pas passé le seuil de 5 % ; puis le fondu commence. Rend où il en est */
    function changer(id) {
      var n, m, t = 0, d = A[4], a = A[5], b = A[6], c = A[7];
      if (fige || vuI[id] !== vueA) { nivA[id] = d < a ? 0 : d < b ? 1 : d < c ? 2 : 3; nivT[id] = 0; vuI[id] = vueC; return 0; }
      vuI[id] = vueC; n = nivA[id]; t = nivT[id];
      if (t) { t += pasF; if (t < 255) { nivT[id] = t; return t; } n = nivA[id] = nivB[id]; nivT[id] = 0; }
      m = n < 3 && d > (n === 0 ? a : n === 1 ? b : c) * 1.1025 || n > 0 && d < (n === 1 ? a : n === 2 ? b : c) * 0.9025 ? d < a ? 0 : d < b ? 1 : d < c ? 2 : 3 : n;
      if (m === n) return 0;
      nivB[id] = m; nivT[id] = t = Math.min(pasF, 254); return t;
    }
    function plante(id) {
      var i = id * 4, h = P[i + 3], x = P[i] - F[0], y = P[i + 1] + h * 0.5 - F[1], z = P[i + 2] - F[2], d = x * x + y * y + z * z, g = gen[id], c = cle[id], k, v, t;
      A[0] = x; A[1] = y; A[2] = z; A[3] = h * (d > 900 ? 0.75 : 0.95); if ((d > 900 || d > h * h) && hors()) return;
      if (g === 2 && d > Q.herbes * Q.herbes) return;
      c *= c; k = g * 3; v = vari[id] * 9; nVues++; A[4] = d; A[5] = sT[k] * c; A[6] = sT[k + 1] * c; A[7] = g === 2 ? 1e12 : sT[k + 2] * c; t = changer(id);
      /* le nouveau niveau monte devant l’ancien, encore entier ; puis l’ancien s’en va : jamais de ciel au travers */
      if (!t) montrer(id, v, nivA[id], 63, g); else { montrer(id, v, nivB[id], t < 128 ? t >> 1 : 63, g); montrer(id, v, nivA[id], t < 128 ? 63 : 255 - t >> 1, g); }
      if (h > 0.45 && sS.n < sS.cap - ETAGES && (g === 1 ? d < F[5] : ECO && g === 0 && d < 3844)) { if (oG && d < 300) for (k = 1; k <= ETAGES; k++) sS.T[sS.n++] = id + k * 16777216; else sS.T[sS.n++] = id; }
    }
    /*
     * L’horizon, refait à chaque image du plus proche au plus lointain : par secteur d’azimut, la pente déjà bouchée par le terrain (hS), et par trois épaisseurs de forêt (h3 : la troisième
     * plus haute cime). Un carreau dont le plus grand arbre reste dessous ne se verrait pas : ni liste, ni points à calculer. Rend vrai s’il est caché ; sinon il bouche à son tour.
     */
    var HZ = 256, hS = new Float32Array(HZ), h1 = new Float32Array(HZ), h2 = new Float32Array(HZ), h3 = new Float32Array(HZ), nCaches = 0;
    function cache(s) {
      var dx = A[0], dz = A[2], d = Math.sqrt(dx * dx + dz * dz), c, w, a, b, i, k, e, t;
      if (d < 26) return false;
      c = (Math.atan2(dx, dz) / 6.2831853 + 1) * HZ;
      if (d > 48) {
        w = Math.asin(23 / d) / 6.2831853 * HZ; a = Math.floor(c - w); b = Math.floor(c + w); t = cH[s] - F[1]; e = t > 0 ? t / (d - 23) : t / (d + 23);
        for (i = a; i <= b; i++) { k = i & HZ - 1; if (e > hS[k] && e > h3[k]) break; }
        if (i > b) { nCaches++; return true; }
      }
      w = Math.asin(15 / d) / 6.2831853 * HZ; a = Math.ceil(c - w); b = Math.floor(c + w) - 1;
      t = cSol[s] - F[1]; e = t > 0 ? t / (d + 23) : t / (d - 23);
      for (i = a; i <= b; i++) { k = i & HZ - 1; if (e > hS[k]) hS[k] = e; }
      if (cA[s] >= 14) {
        t = cC[s] - F[1]; e = t > 0 ? t / (d + 16) : t / (d - 16);
        for (i = a; i <= b; i++) { k = i & HZ - 1; if (e > h1[k]) { h3[k] = h2[k]; h2[k] = h1[k]; h1[k] = e; } else if (e > h2[k]) { h3[k] = h2[k]; h2[k] = e; } else if (e > h3[k]) h3[k] = e; }
      }
      return false;
    }
    function lister() {
      var k, q, s, ci, cj, dx, dy, dz, r, d, nA, nB, n, j, p, id, f = Q.ech * F[3], loin, a, ex = F[0], ey = F[1], ez = F[2];
      for (k = 0; k < 3; k++) for (j = 0; j < 3; j++) { a = SEUILS[k][j] * f; sT[k * 3 + j] = a * a; }
      F[6] = Q.buissons * 0.86; F[5] = F[6] * F[6]; sG.n = sP.n = sI.n = sS.n = 0; nVues = nPort = nCaches = nHauts = nOmis = 0; hS.fill(-1e9); h1.fill(-1e9); h2.fill(-1e9); h3.fill(-1e9);
      for (k = 0; k < nOff; k++) {
        ci = cc + offI[k]; cj = cd + offJ[k]; if (!existe(ci, cj)) continue;
        s = (cj & 63) << 6 | (ci & 63); if (qui[s] !== numero(ci, cj)) continue;
        dx = ci * CARREAU + 16 - ex; dz = cj * CARREAU + 16 - ez; dy = cY[s] - ey; r = cR[s]; d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        A[0] = dx; A[1] = dy; A[2] = dz; A[3] = r; if (d > r && hors() || cache(s)) continue;
        nA = cA[s]; nB = cB[s]; if (nA + nB === 0) continue; loin = d - r;
        if (nA && loin < Q.arbres) {
          p = s * PC;
          if (loin > SEUILS[0][2] * 1.10 * f * cMa[s]) {          // tout le carreau en portraits ; passé 60 % de la portée, les seuls arbres qui restent
            F[17] = ey - cSol[s] > 0.40 * loin ? 1 : 0; if (loin > CLAIRSEME * Q.arbres) nA = cM[s];
            for (j = 0; j < nA; j += PAGE, p++) { id = cP[p] * PAGE; n = Math.min(PAGE, nA - j); for (q = 0; q < n; q++) portrait(id + q, 63, true); }
          } else { F[17] = 1; for (j = 0; j < nA; j += PAGE, p++) { id = cP[p] * PAGE; n = Math.min(PAGE, nA - j); for (q = 0; q < n; q++) plante(id + q); } }
        }
        if (nB && loin < Q.buissons) {
          p = s * PC + Math.ceil(cA[s] / PAGE);
          if (loin > SEUILS[1][2] * 1.10 * f * cMb[s]) {
            for (j = 0; j < nB; j += PAGE, p++) { id = cP[p] * PAGE; n = Math.min(PAGE, nB - j); for (q = 0; q < n; q++) if (gen[id + q] === 1) { portrait(id + q, 63, false); if (sS.n < sS.cap && d < F[6] && P[(id + q) * 4 + 3] > 0.45) sS.T[sS.n++] = id + q; } }
          } else for (j = 0; j < nB; j += PAGE, p++) { id = cP[p] * PAGE; n = Math.min(PAGE, nB - j); for (q = 0; q < n; q++) plante(id + q); }
        }
      }
      nPort = sI.n; publier(sG); publier(sP); publier(sI); publier(sS);
      F[8] = sG.n * GROS + sP.n * PETIT + sI.n * 2 + sS.n * 2;
    }
    function roche(id) {
      var i = id * 4, m = cle[id], x = P[i] - F[0], y = P[i + 1] - F[1], z = P[i + 2] - F[2], d = x * x + y * y + z * z, c = m * m, v = vari[id] * 9, t;
      if (d > sR[2] * c || d > Q.roches * Q.roches) return; A[0] = x; A[1] = y; A[2] = z; A[3] = m; if (hors()) return; nRoches++;
      A[4] = d; A[5] = sR[0] * c; A[6] = sR[1] * c; A[7] = 1e12; t = changer(id);
      if (!t) morceaux(tableR, v + nivA[id] * 3, id, nivA[id], 63, rG, rPe); else { morceaux(tableR, v + nivB[id] * 3, id, nivB[id], t < 128 ? t >> 1 : 63, rG, rPe); morceaux(tableR, v + nivA[id] * 3, id, nivA[id], t < 128 ? 63 : 255 - t >> 1, rG, rPe); }
    }
    function listerRoches() {
      var k, s, ci, cj, dx, dy, dz, r, d, n, j, q, id, f = Q.ech * F[3];
      u.nSeuilR.value.set(SEUILS_R[0] * f, SEUILS_R[1] * f, SEUILS_R[2] * f, Q.roches); for (j = 0; j < 3; j++) sR[j] = SEUILS_R[j] * SEUILS_R[j] * f * f;
      rG.n = rPe.n = 0; nRoches = 0;
      for (j = 0; j < nObj; j++) roche(objPage * PAGE + j);
      for (k = 0; k < nOff && offD[k] <= RR; k++) {
        ci = cc + offI[k]; cj = cd + offJ[k]; if (!existe(ci, cj)) continue;
        s = (cj & 15) << 4 | (ci & 15); if (rqui[s] !== numero(ci, cj) || !rN[s]) continue;
        dx = ci * CARREAU + 16 - F[0]; dz = cj * CARREAU + 16 - F[2]; dy = rY[s] - F[1]; r = rR[s]; d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        A[0] = dx; A[1] = dy; A[2] = dz; A[3] = r; if (d - r > Q.roches || d - r > SEUILS_R[2] * f * rM[s] || d > r && hors()) continue;
        for (j = 0; j < rN[s]; j += PAGE) { id = rP[s * 8 + (j / PAGE | 0)] * PAGE; n = Math.min(PAGE, rN[s] - j); for (q = 0; q < n; q++) roche(id + q); }
      }
      publier(rG); publier(rPe);
      F[9] = rG.n * GROS + rPe.n * PETIT;
    }

    /* ================================================================ les ombres : ceux dont la silhouette, vue du soleil, tombe dans la carte */
    var nOmbres = 0, tOmbres = 0, OMBRES = 31000;            // triangles : au-delà, les pierres restent sans ombre
    function ombres(x, z, demi) {
      var L = monde.uniformes.uLumDir.value, k, s, ci, cj, j, n, q, id, gx = x - X0, gz = z - Z0, by = S.base(x, z), rx, rz, l, ux, uy, uz, c0, c1, p, i, h, dx, dy, dz, a, b, d, m, r, long, g, c, vides = 0;
      if (mort || !oG) return 0; oG.n = oP.n = oI.n = oRG.n = oRP.n = 0; nOmbres = 0; var debout = L.y < 0.82, couche = L.y > 0.50;
      l = Math.sqrt(L.x * L.x + L.z * L.z) || 1; rx = -L.z / l; rz = L.x / l; ux = -L.x * L.y / l; uy = l; uz = -L.z * L.y / l;      // droite et haut de la lampe
      long = Math.min(90, 14 * l / Math.max(0.08, L.y)); ci = Math.floor(gx / CARREAU); cj = Math.floor(gz / CARREAU);
      for (k = 0; k < nOff && offD[k] <= demi * 1.42 + long + 23; k++) {
        c0 = ci + offI[k]; c1 = cj + offJ[k]; if (!existe(c0, c1)) continue;
        s = (c1 & 63) << 6 | (c0 & 63);
        dx = c0 * CARREAU + 16 - gx; dz = c1 * CARREAU + 16 - gz; if (Math.abs(dx * rx + dz * rz) > demi + 27) continue;
        if (qui[s] !== numero(c0, c1)) vides++;
        if (qui[s] === numero(c0, c1)) for (j = 0, m = cA[s] + cB[s], p = 0; j < m; p++) {
          id = cP[s * PC + p] * PAGE; n = Math.min(PAGE, (j < cA[s] ? cA[s] : m) - j); j += n;
          for (q = 0; q < n; q++) {
            i = (id + q) * 4; h = P[i + 3]; r = h * 0.55; dx = P[i] - gx; dy = P[i + 1] - by; dz = P[i + 2] - gz; a = dx * rx + dz * rz; if (a > demi + r || a < -demi - r) continue;
            b = dx * ux + dy * uy + dz * uz; if (b > demi + r || b + h * uy < -demi - r) continue;
            d = dx * dx + dz * dz; g = gen[id + q]; if (g === 2 && d > 144) continue; c = cle[id + q]; nOmbres++;
            if (g === 2) morceaux(table, vari[id + q] * 9 + (d < 36 * Q.ech ? 3 : 6), id + q, 0, 0, oG, oP);
            else if (oI.n + 2 <= oI.cap) { if (debout) oI.T[oI.n++] = id + q; if (couche) oI.T[oI.n++] = id + q | 16777216; }
          }
        }
        s = (c1 & 15) << 4 | (c0 & 15);
        if (rqui[s] === numero(c0, c1)) for (j = 0; j < rN[s]; j++) {
          i = rP[s * 8 + (j / PAGE | 0)] * PAGE + j % PAGE; m = cle[i]; if (m < 0.18) continue; id = i; i *= 4; dx = P[i] - gx; dy = P[i + 1] - by; dz = P[i + 2] - gz; if (m < 0.35 && dx * dx + dz * dz > 324) continue; a = dx * rx + dz * rz; b = dx * ux + dy * uy + dz * uz;
          if (Math.abs(a) > demi + m || Math.abs(b) > demi + m || oG.n * GROS + oP.n * PETIT + oI.n * 2 + oRG.n * GROS + oRP.n * PETIT > OMBRES) continue; d = dx * dx + dz * dz; morceaux(tableR, vari[id] * 9 + (d < 150 * m ? 3 : 6), id, 0, 0, oRG, oRP); nOmbres++;
        }
      }
      for (j = 0; j < nObj; j++) morceaux(tableR, vari[objPage * PAGE + j] * 9 + 3, objPage * PAGE + j, 0, 0, oRG, oRP);
      allumer(oG); allumer(oP); allumer(oI); allumer(oRG); allumer(oRP); tousObjets(); tOmbres = oG.n * GROS + oP.n * PETIT + oI.n * 2 + oRG.n * GROS + oRP.n * PETIT + (ixTout ? ixTout.length / 3 : 0);
      return vides;
    }
    /* visibles pour la seule passe d’ombre : le moteur éteint chacune aussitôt après l’avoir dessinée */
    function allumer(s) { publier(s); s.mesh.layers.mask = s.n ? 1 : 0; }

    /* ================================================================ l’herbe : quels carreaux de 4 m, et où elle est interdite */
    var nGz = 0, gzI, gzJ, gzD, mq = new Uint8Array(256 * 256 * 2), mqQui = new Int32Array(1024).fill(-1), gzY = new Float32Array(1024), tMq, tmp = {}, bloc8 = new Uint8Array(8 * 8 * 2);
    (function () { var n = Math.ceil(Q.gazon / 4) + 1, L = [], i, j, d; for (j = -n; j <= n; j++) for (i = -n; i <= n; i++) { d = Math.sqrt(i * i + j * j) * 4; if (d < Q.gazon + 3) L.push([d, i, j]); } L.sort(function (a, b) { return a[0] - b[0]; }); nGz = L.length; gzI = new Int8Array(nGz); gzJ = new Int8Array(nGz); gzD = new Float32Array(nGz); L.forEach(function (q, k) { gzD[k] = q[0]; gzI[k] = q[1]; gzJ[k] = q[2]; }); })();
    /* les obstacles et les roches qui touchent ce carreau : rien ne pousse au travers d’une planche */
    var genants = new Array(64).fill(null), gCos = new Float64Array(64), gSin = new Float64Array(64), nGen = 0;
    function gener(L, x, z) { var k, q, t; for (k = 0; k < L.length && nGen < 64; k++) { q = L[k]; t = Math.max(q.a, q.genre === 'rondin' ? 0 : q.c) * 0.5; if (t < 0.28 || Math.abs(q.x - x) > t + 2.9 || Math.abs(q.z - z) > t + 2.9) continue; gCos[nGen] = Math.cos((q.cap || 0) * RAD); gSin[nGen] = Math.sin((q.cap || 0) * RAD); genants[nGen++] = q; } }
    function pris(x, z) {
      var k, q, dx, dz, u1, v1, h, l; for (k = 0; k < nGen; k++) {
        q = genants[k]; dx = x - q.x; dz = z - q.z; u1 = Math.abs(dx * gCos[k] + dz * gSin[k]); v1 = Math.abs(dz * gCos[k] - dx * gSin[k]); h = q.a * 0.5; l = q.genre === 'rondin' ? q.b : q.c * 0.5;
        if (q.genre === 'forme' || q.genre === 'dome' ? u1 * u1 / (h * h) + v1 * v1 / (l * l) < 0.85 : u1 < h + 0.34 && v1 < l + 0.34) return true;
      }
      return false;
    }
    function interdire(a, b, s) {
      var i, j, x, z, r, q, e, l, X, Y, eau; nGen = 0; x = X0 + a * 4 + 2; z = Z0 + b * 4 + 2; gener(S.objets || VIDE, x, z); gener(S.rochesDe(a >> 3, b >> 3) || VIDE, x, z);
      for (j = 0; j < 8; j++) for (i = 0; i < 8; i++) {
        x = X0 + (a * 8 + i + 0.5) * 0.5; z = Z0 + (b * 8 + j + 0.5) * 0.5; q = (j * 8 + i) * 2; l = 255; eau = S.eau(x, z);
        if (eau > -1e8 && eau > S.base(x, z) - 0.06 || nGen && pris(x, z)) { bloc8[q] = 0; bloc8[q + 1] = 255; continue; }
        r = S.pistePres(x, z, 6, tmp); if (r) { e = Math.abs(r.ecart) - r.largeur * 0.5; l = Math.round(borne((e + 0.05) / 0.7, 0, 1) * 255); }
        bloc8[q] = l; bloc8[q + 1] = 0;
      }
      X = (a & 31) * 8; Y = (b & 31) * 8; mqQui[s] = b * 1024 + a; gzY[s] = S.base(X0 + a * 4 + 2, Z0 + b * 4 + 2);
      renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(tMq).__webglTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, X, Y, 8, 8, gl.RG, gl.UNSIGNED_BYTE, bloc8); renderer.state.unbindTexture();
    }
    function listerHerbe(fin) {
      var ex = F[0], ey = F[1], ez = F[2], ci = Math.floor(ex / 4), cj = Math.floor(ez / 4), k, a, b, s, x, y, z, d, n = 0;
      hP.n = hL.n = 0; u.nGazon.value.x = Q.pres * HER; u.nGazon.value.y = Q.gazon * HER;
      for (k = 0; k < nGz; k++) {
        a = ci + gzI[k]; b = cj + gzJ[k]; if (a < 0 || b < 0 || a >= COTE / 4 || b >= COTE / 4) continue;
        s = (b & 31) << 5 | (a & 31); if (mqQui[s] !== b * 1024 + a) { if (n && maintenant() > fin) continue; interdire(a, b, s); n++; }
        x = a * 4 + 2 - ex; z = b * 4 + 2 - ez; y = gzY[s] + 0.2 - ey; d = Math.sqrt(x * x + z * z); A[0] = x; A[1] = y; A[2] = z; A[3] = 3.6; if (d > 4 && hors()) continue;
        if (d - 2.9 < Q.pres * HER && hP.n < hP.cap) { hP.T[hP.n * 2] = a; hP.T[hP.n * 2 + 1] = b; hP.n++; }
        if (d + 2.9 > Q.pres * HER * 0.78 && d - 2.9 < Q.gazon * HER && hL.n < hL.cap) { hL.T[hL.n * 2] = a; hL.T[hL.n * 2 + 1] = b; hL.n++; }
      }
      publier(hP); publier(hL);
      F[10] = hP.n * 1024 + hL.n * 128;
    }

    /* ================================================================ la trace des roues : un tore de 32 m autour du véhicule */
    var tr8 = new Uint8Array(256 * 256 * 2), trI = 1e9, trJ = 1e9, trSale = new Uint8Array(256), trListe = new Uint8Array(256), nSales = 0, tTr;
    function salir(i, j) { var s = ((j & 255) >> 4) << 4 | (i & 255) >> 4; if (!trSale[s]) { trSale[s] = 1; trListe[nSales++] = s; } }
    /* le véhicule avance : ce qui entre dans le carré n’a encore vu passer personne */
    function deplacerTrace(x, z) {
      var i = Math.floor(x / 2) * 16 - 128, j = Math.floor(z / 2) * 16 - 128, a, b, k, n;
      if (i === trI && j === trJ) return;
      if (Math.abs(i - trI) >= 256 || Math.abs(j - trJ) >= 256) { tr8.fill(0); for (k = 0; k < 256; k++) if (!trSale[k]) { trSale[k] = 1; trListe[nSales++] = k; } }
      else {
        for (n = i > trI ? trI + 256 : i, k = i > trI ? i + 256 : trI; n < k; n += 16) for (b = 0; b < 256; b++) { a = ((b << 8) | (n & 255)) * 2; tr8.fill(0, a, a + 32); if (!(b & 15)) salir(n, b); }
        for (n = j > trJ ? trJ + 256 : j, k = j > trJ ? j + 256 : trJ; n < k; n += 16) { a = (n & 255) << 9; tr8.fill(0, a, a + 8192); for (b = 0; b < 256; b += 16) salir(b, n); }
      }
      trI = i; trJ = j;
    }
    function pousser(x, z, r, force) {
      var gx = (x - X0) * 8, gz = (z - Z0) * 8, R = Math.max(1, r * 8), T = R + 8.5, i, j, i0, i1, j0, j1, d, k, v, w; if (mort || !(force > 0) || !(gx - gx === 0) || !(gz - gz === 0)) return;
      i0 = Math.ceil(gx - T); i1 = Math.floor(gx + T); j0 = Math.ceil(gz - T); j1 = Math.floor(gz + T); force = 255 * Math.min(1, force);
      if (i0 < trI || j0 < trJ || i1 >= trI + 256 || j1 >= trJ + 256 || i1 - i0 > 64) return;
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        d = Math.sqrt((i - gx) * (i - gx) + (j - gz) * (j - gz)); if (d >= T) continue;
        v = Math.round(force * borne(R + 1 - d, 0, 1)); w = Math.min(1, (T - d) / 8); w = Math.round(force * w * w * (3 - 2 * w));
        k = ((j & 255) << 8 | (i & 255)) * 2; if (tr8[k] < v || tr8[k + 1] < w) { tr8[k] = Math.max(tr8[k], v); tr8[k + 1] = Math.max(tr8[k + 1], w); salir(i, j); }
      }
    }
    function envoyerTrace() {
      var k, s, n = Math.min(nSales, 24), x, y; if (!nSales) return;
      renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(tTr).__webglTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 256);
      for (k = 0; k < n; k++) { s = trListe[k]; trSale[s] = 0; x = (s & 15) * 16; y = (s >> 4) * 16; gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, 16, 16, gl.RG, gl.UNSIGNED_BYTE, tr8, (y * 256 + x) * 2); }
      trListe.copyWithin(0, n, nSales); nSales -= n;                                                   // les plus anciens d’abord : à six dans un mouchoir, ce sont ceux de sous mes roues
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); renderer.state.unbindTexture();
    }

    /* ================================================================ les obstacles des missions */
    /*
     * Tous dans une seule maille, refaite quand la liste change (à la mise en place d’une mission, jamais en roulant) ; chacun garde sa plage de triangles, et l’on ne dessine que ceux
     * que l’on voit. Les « formes » sont de vraies roches : elles suivent le chemin des roches.
     */
    var nObj = 0, objPage = -1, signature = -1, gO = null, meO = null, plagesO = [], ixO = null, ixTout = null, nIxO = 0, pleins = false;
    function bati() { return { p: [], n: [], m: [], i: [], x: [], s: [], nv: 0 }; }
    function sommet(b, o, x, y, z, nx, ny, nz, u1, v1, clair, ciel, bout) {
      var c = o.cos, s = o.sin; b.p.push(o.gx + x * c - z * s, o.y + y, o.gz + x * s + z * c); b.n.push(nx * c - nz * s, ny, nx * s + nz * c); b.m.push(u1, v1, o.couche, o.alea); b.i.push(clair, ciel, bout || 0, ny); b.s.push(o.sol); return b.nv++;
    }
    /* les normales des sommets d0… d’après leurs triangles x0… : une pierre éclatée ne se devine pas */
    function normales(b, d0, x0) {
      var i, k, p = b.p, n = b.n, A, B, C, ax, ay, az, bx, by, bz, l; for (i = d0 * 3; i < n.length; i++) n[i] = 0;
      for (i = x0; i < b.x.length; i += 3) {
        A = b.x[i] * 3; B = b.x[i + 1] * 3; C = b.x[i + 2] * 3; ax = p[B] - p[A]; ay = p[B + 1] - p[A + 1]; az = p[B + 2] - p[A + 2]; bx = p[C] - p[A]; by = p[C + 1] - p[A + 1]; bz = p[C + 2] - p[A + 2];
        for (k = 0; k < 3; k++) { l = b.x[i + k] * 3; n[l] += ay * bz - az * by; n[l + 1] += az * bx - ax * bz; n[l + 2] += ax * by - ay * bx; }
      }
      for (i = d0; i < b.nv; i++) { k = i * 3; l = Math.sqrt(n[k] * n[k] + n[k + 1] * n[k + 1] + n[k + 2] * n[k + 2]) || 1; n[k] /= l; n[k + 1] /= l; n[k + 2] /= l; b.i[i * 4 + 3] = n[k + 1]; }
    }
    function grain(x, y, z) { var a = Math.sin(x * 7.1 + y * 3.3 + 1.7) * Math.sin(z * 6.3 - y * 5.1 + 0.4), c = Math.sin(x * 17.3 - z * 13.1) * Math.sin(y * 19.7 + x * 4.1); return 0.5 + 0.35 * a + 0.15 * c; }
    /* une boîte aux arêtes usées : pierre taillée (éclats) ou poutre (arêtes à peine rabattues). fil : axe du bois (0 : x, 2 : z) */
    function boite(b, o, cx, cy, cz, hx, hy, hz, usure, eclats, fil, clair) {
      var H = [hx, hy, hz], f, a, c, k, i, j, A, C, na, nc, d0 = b.nv, x0 = b.x.length, p = [0, 0, 0], q = [0, 0, 0], d = [0, 0, 0], l, u1, v1, r = Math.min(usure, hx * 0.8, hy * 0.8, hz * 0.8), id, g, w;
      function lignes(h) { var L = [-h, -h + r * 0.35, -h + r], n = Math.max(1, Math.round((2 * h - 2 * r) / (eclats ? 0.26 : 0.9))), k; for (k = 1; k < n; k++) L.push(-h + r + (2 * h - 2 * r) * k / n); L.push(h - r, h - r * 0.35, h); return L; }
      for (f = 0; f < 6; f++) {
        a = f >> 1; k = f & 1 ? 1 : -1; if (a === 1 && k < 0) continue;      // le dessous ne se voit pas
        c = (a + 1) % 3; g = (a + 2) % 3; A = lignes(H[c]); C = lignes(H[g]); na = A.length; nc = C.length; id = b.nv;
        for (j = 0; j < nc; j++) for (i = 0; i < na; i++) {
          p[a] = k * H[a]; p[c] = A[i]; p[g] = C[j];
          for (w = 0, l = 0; w < 3; w++) { q[w] = borne(p[w], -(H[w] - r), H[w] - r); d[w] = p[w] - q[w]; l += d[w] * d[w]; }
          l = Math.sqrt(l) || 1; w = r * (1 - (eclats ? eclats * Math.max(0, grain(p[0] + o.gx % 7, p[1], p[2] + o.gz % 5) - 0.35) : 0)); if (l < r * 1.0001) w = Math.min(w, r);
          p[0] = q[0] + d[0] / l * w; p[1] = q[1] + d[1] / l * w; p[2] = q[2] + d[2] / l * w;
          if (fil < 0) { u1 = a === 0 ? p[2] : p[0]; v1 = a === 1 ? p[2] : -p[1]; } else if (a === fil) { u1 = p[(fil + 1) % 3]; v1 = p[(fil + 2) % 3]; } else { u1 = p[fil] + cx + cz; v1 = a === (fil + 1) % 3 ? p[(fil + 2) % 3] : p[(fil + 1) % 3] + H[(fil + 1) % 3] + H[(fil + 2) % 3]; }
          sommet(b, o, cx + p[0], cy + p[1], cz + p[2], d[0] / l, d[1] / l, d[2] / l, u1, v1, clair, 0.70 + 0.30 * (p[1] + hy) / (2 * hy), a === fil ? Math.max(0.01, Math.sqrt(u1 * u1 + v1 * v1)) : 0);
        }
        for (j = 0; j < nc - 1; j++) for (i = 0; i < na - 1; i++) { w = id + j * na + i; if (k > 0) b.x.push(w, w + 1, w + na, w + 1, w + na + 1, w + na); else b.x.push(w, w + na, w + 1, w + 1, w + na, w + na + 1); }
      }
      if (eclats) normales(b, d0, x0);
    }
    /* un tronc couché, son écorce, ses deux bouts sciés */
    function rondin(b, o) {
      var L = o.a, R = o.b, n = 20, m = Math.max(2, Math.round(L / 0.45)), i, j, a, r, id = b.nv, x, w, e, tours = Math.max(1, Math.round(6.283185 * R / 0.55));
      o.couche = -1;
      for (j = 0; j <= m; j++) for (i = 0; i <= n; i++) {
        a = i / n * 6.283185; x = -L / 2 + L * j / m; r = R * (1 - 0.035 * (0.5 + 0.5 * Math.sin((i % n) / n * 18.849556 + x * 2.1 + o.alea * 9)) - 0.02 * Math.sin(x * 5 + (i % n) / n * 6.283185));
        sommet(b, o, x, R + Math.sin(a) * r, Math.cos(a) * r, 0, Math.sin(a), Math.cos(a), i / n * tours, x / 0.8, 1, 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(a)), 0);
      }
      for (j = 0; j < m; j++) for (i = 0; i < n; i++) { w = id + j * (n + 1) + i; b.x.push(w, w + n + 1, w + 1, w + 1, w + n + 1, w + n + 2); }
      for (e = -1; e < 2; e += 2) {
        id = sommet(b, o, e * L / 2, R, 0, e, 0, 0, 0, 0, 1, 0.9, 0.001);
        for (i = 0; i <= n; i++) { a = i / n * 6.283185; sommet(b, o, e * L / 2, R + Math.sin(a) * R * 0.965, Math.cos(a) * R * 0.965, e, 0, 0, Math.cos(a) * R, Math.sin(a) * R, 1, 0.9, R); }
        for (i = 1; i <= n; i++) if (e > 0) b.x.push(id, id + i + 1, id + i); else b.x.push(id, id + i, id + i + 1);
      }
    }
    function dome(b, o) {
      var n = 20, m = 8, i, j, a, t, id = b.nv, x, y, z, l, nx, ny, nz, w, e;
      for (j = 0; j <= m; j++) for (i = 0; i <= n; i++) {
        a = (i % n) / n * 6.283185; t = -0.35 + j / m * 1.920796; x = Math.cos(a) * Math.cos(t) * o.a / 2; z = Math.sin(a) * Math.cos(t) * o.c / 2; y = Math.sin(t) * o.b; nx = x / (o.a * o.a / 4); nz = z / (o.c * o.c / 4); ny = y / (o.b * o.b); l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        e = 1 - 0.05 * grain(x * 1.7, y * 1.7, z * 1.7) * Math.cos(t); sommet(b, o, x * e, y, z * e, nx / l, ny / l, nz / l, x, z + (1 - Math.abs(ny / l)) * y, 1, 0.7 + 0.3 * j / m, 0);
      }
      for (j = 0; j < m; j++) for (i = 0; i < n; i++) { w = id + j * (n + 1) + i; b.x.push(w, w + n + 1, w + 1, w + 1, w + n + 1, w + n + 2); }
    }
    /* un tremplin : en bois, des planches sur deux longerons ; sinon, une dalle inclinée */
    function rampe(b, o) {
      var A = o.a, H = o.b, C = o.c, p = Math.atan2(H, C), l = Math.sqrt(H * H + C * C), n, k, q, bois = o.nature === 12, id0 = b.nv, i, c = Math.cos(p), s = Math.sin(p), y, z, e;
      if (bois) {
        n = Math.max(2, Math.round(l / 0.19)); for (k = 0; k < n; k++) boite(b, o, (hasard(k, o.alea * 90, 8) - 0.5) * 0.03, -0.022 + (hasard(k, o.alea * 90, 9) - 0.5) * 0.004, l / 2 - (k + 0.5) * l / n, A / 2, 0.022, l / n / 2 - 0.004, 0.006, 0, 0, 0.82 + 0.36 * hasard(k, o.alea * 70, 7));
        for (q = -1; q < 2; q += 2) boite(b, o, q * (A / 2 - 0.10), -0.044 - 0.06, 0, 0.035, 0.06, l / 2 - 0.02, 0.008, 0, 2, 0.8);
      } else {
        i = b.x.length; boite(b, o, 0, 0, 0, A / 2, 0.5, C / 2, 0.06, 0.9, -1, 1); e = b.p;      // un coin plein, du sol jusqu’à la pente
        for (k = id0; k < b.nv; k++) { z = -(e[k * 3] - o.gx) * o.sin + (e[k * 3 + 2] - o.gz) * o.cos; e[k * 3 + 1] = o.y - 0.35 + (e[k * 3 + 1] - o.y + 0.5) * (H * (0.5 - z / C) + 0.35); }
        normales(b, id0, i); for (k = id0; k < b.nv; k++) if (b.i[k * 4 + 3] < 0.7) b.m[k * 4 + 1] = o.y - e[k * 3 + 1];
        return;
      }
      /* bascule autour de l’axe droite-gauche : l’avant (−z) monte */
      for (i = id0; i < b.nv; i++) {
        k = i * 3; e = b.p; y = e[k + 1] - o.y; z = -(e[k] - o.gx) * o.sin + (e[k + 2] - o.gz) * o.cos; q = (e[k] - o.gx) * o.cos + (e[k + 2] - o.gz) * o.sin;
        var y2 = y * c - z * s + H / 2, z2 = y * s + z * c; e[k] = o.gx + q * o.cos - z2 * o.sin; e[k + 1] = o.y + y2; e[k + 2] = o.gz + q * o.sin + z2 * o.cos;
        e = b.n; y = e[k + 1]; z = -e[k] * o.sin + e[k + 2] * o.cos; q = e[k] * o.cos + e[k + 2] * o.sin; y2 = y * c - z * s; z2 = y * s + z * c; e[k] = q * o.cos - z2 * o.sin; e[k + 1] = y2; e[k + 2] = q * o.sin + z2 * o.cos;
      }
      if (bois) for (k = -1; k < 2; k += 2) for (q = 0.12; q < 1; q += 0.40) { y = H * (1 - q) - 0.12; z = -C / 2 + C * q; if (y > 0.12) boite(b, o, k * (A / 2 - 0.10), y / 2 - 0.15, z, 0.045, y / 2 + 0.15, 0.045, 0.008, 0, 1, 0.75); }
    }
    /*
     * La terre rapportée (les bosses à sauter, les renvois d’eau) n’a ni arête ni paroi : les pièces qui se suivent, montée, dessus, descente, ne font qu’une butte, aux bords usés et aux flancs éboulés
     * jusqu’au sol. Les roues ne connaissent que le dessus : il reste où il est, à deux centimètres près, et la terre ne déborde qu’à côté. P : ses pièces ; la première donne le repère.
     */
    function molle(q) { return (q.genre === 'rampe' || q.genre === 'bloc') && !q.noye && (q.nature > 4 && q.nature < 10 || q.nature === 13); }
    function suit(p, q) {
      var c = Math.cos(p.cap * RAD), s = Math.sin(p.cap * RAD), dx = q.x - p.x, dz = q.z - p.z;
      return molle(q) && q.nature === p.nature && Math.abs(q.a - p.a) < 0.01 && Math.abs(Math.sin((q.cap - p.cap) * RAD)) < 0.01 && Math.abs(dx * c + dz * s) < 0.05 && Math.abs(dz * c - dx * s) < (p.c + q.c) / 2 + 0.1;
    }
    function butte(b, o, P) {
      var A = o.a / 2, F = [1, 0.75, 0.5, 0.25], V = [], U1 = [], T, v0 = 1e9, v1 = -1e9, i, j, k, n, m, id, d0 = b.nv, x0 = b.x.length, w, x, y, z, h, g, W, t, e, f, r, X, Y, Z, arc, bout;
      T = P.map(function (q) { var dx = q.x - P[0].x, dz = q.z - P[0].z, v = dz * o.cos - dx * o.sin; v0 = Math.min(v0, v - q.c / 2); v1 = Math.max(v1, v + q.c / 2); return { v: v, s: Math.cos((q.cap - P[0].cap) * RAD) < 0 ? -1 : 1, q: q }; });
      function haut(v) { var h = -1e9, k, t, q; for (k = 0; k < T.length; k++) { t = T[k]; q = t.s * (v - t.v) / t.q.c; if (Math.abs(q) < 0.501) h = Math.max(h, t.q.y + t.q.b * (t.q.genre === 'rampe' ? 0.5 - q : 1)); } return h; }
      function sol(x, z) { return S.base(X0 + o.gx + x * o.cos - z * o.sin, Z0 + o.gz + x * o.sin + z * o.cos); }
      /* les rangs, d’un bout à l’autre : à chaque cassure, et tous les vingt centimètres ; un bout qui ne finit pas au ras du sol s’éboule aussi */
      T.forEach(function (t) { V.push(t.v - t.q.c / 2, t.v + t.q.c / 2); }); V.sort(function (a, b) { return a - b; });
      for (i = 0, k = V.length; i < k - 1; i++) { n = Math.ceil((V[i + 1] - V[i]) / (v1 - v0 > 6 ? 0.36 : 0.21)); for (j = 1; j < n; j++) V.push(V[i] + (V[i + 1] - V[i]) * j / n); }
      V.sort(function (a, b) { return a - b; }); V = V.filter(function (v, i) { return !i || v - V[i - 1] > 0.03; }).map(function (v) { return [v, 0]; });
      if (haut(v0) - sol(0, v0) > 0.08) for (i = 3; i >= 0; i--) V.unshift([v0, -F[i]]); if (haut(v1) - sol(0, v1) > 0.08) for (i = 3; i >= 0; i--) V.push([v1, F[i]]);
      /* les files, d’un flanc à l’autre */
      for (i = 0; i < 4; i++) U1.push([-A, -F[i]]); U1.push([-A, 0]); n = Math.max(2, Math.round((2 * A - 0.26) / 0.3)); for (i = 0; i <= n; i++) U1.push([-A + 0.13 + (2 * A - 0.26) * i / n, 0]); U1.push([A, 0]); for (i = 3; i >= 0; i--) U1.push([A, F[i]]);
      m = U1.length; X = new Float64Array(m); Y = new Float64Array(m); Z = new Float64Array(m);
      for (j = 0; j < V.length; j++) {
        h = haut(V[j][0]); e = V[j][1];
        for (i = 0; i < m; i++) {
          x = U1[i][0]; f = U1[i][1]; r = hasard(o.gx + x + f, o.gz + V[j][0] + e, 5); g = grain(o.gx + x, 0, o.gz + V[j][0]); W = borne(0.06 + 0.62 * (h - sol(x, V[j][0])), 0.05, 0.6) * (0.80 + 0.4 * g); t = Math.min(1, Math.sqrt(e * e + f * f));
          x += f * W; z = V[j][0] + e * W; if (t > 0 && t < 1) { x += (r - 0.5) * 0.06; z += (hasard(o.gz + z, o.gx + x, 6) - 0.5) * 0.06; } w = t * t * (3 - 2 * t);
          X[i] = x; Z[i] = z; Y[i] = h - 0.018 * g - (Math.abs(x) > A - 0.02 ? 0.012 + 0.022 * r : 0) + (sol(x, z) - 0.10 - h) * w + (t > 0 && t < 1 ? (g - 0.5) * 0.05 : 0);
        }
        for (i = 0, k = 4, arc = 0; i < m; i++) {       // la matière suit la pente : rien ne s’étire sur les flancs
          if (i < 4) { for (arc = 0, n = i; n < 4; n++) arc += Math.sqrt((X[n + 1] - X[n]) * (X[n + 1] - X[n]) + (Y[n + 1] - Y[n]) * (Y[n + 1] - Y[n])); x = -A - arc; } else if (i > m - 5) { for (arc = 0, n = i; n > m - 5; n--) arc += Math.sqrt((X[n] - X[n - 1]) * (X[n] - X[n - 1]) + (Y[n] - Y[n - 1]) * (Y[n] - Y[n - 1])); x = A + arc; } else x = X[i];
          t = Math.min(1, Math.sqrt(e * e + U1[i][1] * U1[i][1])); sommet(b, o, X[i], Y[i] - o.y, Z[i], 0, 1, 0, x, Z[i] + e * 0.6 * Math.max(0, h - o.y), 0.84 + 0.30 * grain(o.gx * 0.6 + X[i] * 1.3, 0.7, o.gz * 0.6 + Z[i] * 1.3), 1 - 0.28 * t, A > 0.8 ? -1.47 : -1);
        }
      }
      for (j = 0; j < V.length - 1; j++) for (i = 0; i < m - 1; i++) { w = d0 + j * m + i; b.x.push(w, w + m, w + 1, w + 1, w + m, w + m + 1); }
      normales(b, d0, x0);
      bout = (v0 + v1) / 2; return { x: o.gx - bout * o.sin, z: o.gz + bout * o.cos, r: Math.sqrt(A * A + (v1 - v0) * (v1 - v0) / 4) + 1 };
    }
    function signer() { var L = S.objets || VIDE, i, h = L.length * 7919, q; for (i = 0; i < L.length; i++) { q = L[i]; h = (h * 31 + (q.id | 0) * 17 + ((q.x * 16) | 0) * 3 + ((q.z * 16) | 0) * 5 + ((q.cap || 0) * 8 | 0)) | 0; } return h; }
    /* la couche de cette matière dans les tableaux du décor ; −2 si c’est du bois et qu’il n’en a pas gardé */
    function coucheObjet(n) { var c = MQ.matieres ? MQ.matieres.couche(n) : 0, r = MQ.matieres ? MQ.matieres.uniformes.uMatR.value[c] : null; return n === 12 && !(r && r.y > 0.5 && r.w < 0.5) ? -2 : c; }
    function refaireObjets() {
      var L = S.objets || VIDE, i, q, o, b = bati(), d, deb, g, P;
      if (objPage < 0) { objPage = prendre(); if (objPage < 0) return; }
      nObj = 0; plagesO.length = 0; mqQui.fill(-1);            // l’herbe leur laisse la place
      for (i = 0; i < L.length; i++) {
        q = L[i]; if (q.noye) continue; if (q.genre === 'forme') { if (nObj < PAGE) ecrireRoche(objPage * PAGE + nObj++, q, true); continue; }
        o = { gx: q.x - X0, gz: q.z - Z0, y: q.y, cos: Math.cos((q.cap || 0) * RAD), sin: Math.sin((q.cap || 0) * RAD), a: q.a, b: q.b, c: q.c, nature: q.nature, couche: coucheObjet(q.nature === undefined ? 11 : q.nature), alea: hasard(q.x - X0, q.z - Z0, 11), sol: coucheDe(natureA(q.x - X0, q.z - Z0)) };
        deb = b.x.length;
        if (molle(q)) {
          for (P = [q]; i + 1 < L.length && suit(L[i], L[i + 1]);) P.push(L[++i]);
          d = butte(b, o, P); plagesO.push({ x: d.x, y: q.y + q.b * 0.5, z: d.z, r: d.r, d: deb, n: b.x.length - deb, vu: false }); continue;
        }
        if (q.genre === 'rondin') rondin(b, o); else if (q.genre === 'dome') dome(b, o); else if (q.genre === 'rampe') rampe(b, o);
        else if (o.nature === 12) boite(b, o, 0, q.b / 2, 0, q.a / 2, q.b / 2, q.c / 2, 0.015, 0, q.a > q.c ? 0 : 2, 0.9); else boite(b, o, 0, (q.b - 0.35) / 2, 0, q.a / 2, (q.b + 0.35) / 2, q.c / 2, 0.06, 0.9, -1, 1);      // la pierre descend sous le sol
        plagesO.push({ x: o.gx, y: q.y + (q.b || 0.5) * 0.5, z: o.gz, r: Math.sqrt(q.a * q.a + (q.c || 0) * (q.c || 0) + q.b * q.b) * 0.6 + 0.3, d: deb, n: b.x.length - deb, vu: false });
      }
      if (nObj) envoyerPage(objPage);
      if (meO) { groupe.remove(meO); meO.geometry.dispose(); meO = null; }
      if (!b.nv) return;
      g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(b.n), 3));
      g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(b.m), 4)); g.setAttribute('aInfo', new THREE.BufferAttribute(new Float32Array(b.i), 4)); g.setAttribute('aSol', new THREE.BufferAttribute(new Float32Array(b.s), 1));
      ixTout = b.nv > 65535 ? new Uint32Array(b.x) : new Uint16Array(b.x); d = new THREE.BufferAttribute(ixTout.slice(0), 1); d.setUsage(THREE.DynamicDrawUsage); g.setIndex(d); ixO = d; nIxO = b.x.length; g.setDrawRange(0, nIxO);
      meO = new THREE.Mesh(g, mats.objets); meO.name = 'nature-obstacles'; meO.frustumCulled = false; meO.renderOrder = 1; meO.position.set(X0, 0, Z0); meO.updateMatrixWorld(); meO.userData.fixe = true; meO.castShadow = false; meO.receiveShadow = false;
      groupe.add(meO);
    }
    /* dans la carte d’ombres, tous les obstacles comptent, même ceux que l’œil ne voit pas : leur ombre peut entrer dans l’image */
    function tousObjets() { if (!meO || nIxO === ixTout.length) return; ixO.array.set(ixTout); ixO.needsUpdate = true; nIxO = ixTout.length; meO.geometry.setDrawRange(0, nIxO); meO.visible = true; pleins = true; }
    function listerObjets() {
      var h = signer(), k, q, x, y, z, d, change = false, n = 0;
      if (h !== signature) { signature = h; refaireObjets(); change = true; }
      F[11] = 0; if (!meO) return;
      if (pleins) { pleins = false; change = true; }
      for (k = 0; k < plagesO.length; k++) { q = plagesO[k]; x = q.x - F[0]; y = q.y - F[1]; z = q.z - F[2]; d = x * x + y * y + z * z; A[0] = x; A[1] = y; A[2] = z; A[3] = q.r; h = d < 90000 && (d < 1600 || !hors()); if (h !== q.vu) { q.vu = h; change = true; } }
      if (change) {
        for (k = 0; k < plagesO.length; k++) { q = plagesO[k]; if (!q.vu) continue; ixO.array.set(ixTout.subarray(q.d, q.d + q.n), n); n += q.n; }
        nIxO = n; ixO.needsUpdate = true; meO.geometry.setDrawRange(0, n); meO.visible = n > 0;
      }
      F[11] = nIxO / 3;
    }

    /* ================================================================ à chaque image, dans l’ordre */
    var MS = 1.2, presse = false, mats = {}, noire = new THREE.PerspectiveCamera(60, 2, 0.1, 1000), couvX = MQ.couvert.x, couvY = MQ.couvert.y, ECHM = ECO ? 1 : 1.5, neuf = true, prep = null;
    /* le téléphone a chaud (« alleger ») : l’herbe se clairsème d’abord, en une seconde ou deux, et le budget de triangles baisse */
    var BUD = Q.budget, HER = 1, HERV = 1, AISE = BUD * 0.82;
    function vent(dt) {
      var v = monde.meteoActuelle && monde.meteoActuelle.vent, f = v ? v.force : 3, r = Math.max(v && v.rafales || 0, 0.35 * f), a = (v ? v.de : 230) * RAD;
      F[12] = (F[12] + dt) % 64; F[13] = (F[13] + dt * (2 + 1.2 * f)) % 1024;
      u.nVent.value.set(-Math.sin(a), Math.cos(a), F[13], F[12]); u.nForce.value.set(Math.min(1.2, f / 16), Math.min(1, r / 16));
    }
    function compter(fin) { lister(); listerRoches(); listerHerbe(fin); listerObjets(); F[7] = F[8] + F[9] + F[10] + F[11]; }
    function maj(dt, camera, sujet) {
      var t0, sx, sz, k, saut, x, y, z, d;
      if (mort || !camera || (gl.isContextLost && gl.isContextLost())) return;
      t0 = maintenant(); dt = borne(dt || 0, 0, 0.25); lireCamera(camera);
      /* la caméra a sauté (départ, retour au drapeau) : tout ce qui est proche, tout de suite ; le lointain se remplit ensuite, plus vite que d’habitude */
      if (prep) suivrePrep();
      saut = !prep && Math.abs(F[0] - F[15]) + Math.abs(F[2] - F[16]) > 60;
      if (!prep) {
        F[15] = F[0]; F[16] = F[2]; if (saut) presse = true;
        recentrer(Math.floor(F[0] / CARREAU), Math.floor(F[2] / CARREAU));
        if (saut) charger(1e18, 72);
        charger(t0 + (presse ? 8 : MS), RA); if (curseur >= nOff) presse = false;
      }
      sx = (sujet ? sujet.x : F[0] + X0) - X0; sz = (sujet ? sujet.z : F[2] + Z0) - Z0;
      deplacerTrace(sx, sz); envoyerTrace(); u.nTraceU.value.set(sx, sz, 14, 1);
      /* de l’œil au véhicule : ce qui pousse entre les deux s’efface. Dans l’habitacle ou très loin, rien à dégager */
      if (sujet) { x = sx - F[0]; y = sujet.y + 0.7 - F[1]; z = sz - F[2]; d = x * x + y * y + z * z; u.nSujet.value.set(x, y, z, d > 2.2 && d < 900 ? d : 0); } else u.nSujet.value.w = 0;
      vent(dt); if (!ECO) u.nInstant.value = 0.5 - u.nInstant.value; u.nMouille.value.x = u.nGazon.value.z = U.uReglage.value.y;
      vueA = vueC; vueC = vueC % 250 + 1; pasF = Math.max(1, Math.min(255, Math.round(255 * dt / FONDU))); fige = saut || neuf;
      HER += (HERV - HER) * Math.min(1, dt); compter(saut ? 1e18 : t0 + MS + 0.8);
      /* le budget : trop de triangles, et les niveaux se rapprochent ; en terrain découvert, les mailles fines vont jusqu’à moitié plus loin */
      if (saut || neuf) { neuf = false; F[3] = ECHM; compter(1e18); for (k = 0; k < 16 && F[7] > (F[3] > 1 ? AISE : BUD); k++) { F[3] = Math.max(0.3, F[3] * borne(Math.sqrt(BUD / F[7]), 0.72, 0.95)); compter(1e18); } }
      else if (F[7] > BUD) F[3] = Math.max(0.3, F[3] * borne(Math.sqrt(BUD / F[7]), 0.9, 0.995));
      else if (F[3] > 1 && F[7] > AISE) F[3] *= 0.996;
      else if (F[3] < 1 ? F[7] < BUD * 0.94 : F[7] < AISE * 0.92) F[3] = Math.min(ECHM, F[3] * 1.004);
      F[14] += (maintenant() - t0 - F[14]) * 0.05;
    }
    /* tout prêt autour d’un point, sans à-coup d’écran : à appeler derrière l’image de chargement. Une seule préparation à la fois, la dernière demandée : elle s’arrête si la partie demande un autre point,
     * si la caméra s’éloigne de celui-ci, et au bout de douze secondes ; maj() finit alors le lointain en roulant. Abandonnée, ou jeu quitté : la promesse se règle sans erreur */
    function preparer(x, z, duree) {
      var e = prep; x -= X0; z -= Z0; if (e && Math.abs(e.x - x) + Math.abs(e.z - z) < 1) return e.promesse;
      function fini() { if (prep !== e) return; prep = null; if (mort) return; presse = curseur < nOff; if (!e.ici) neuf = true; }
      e = prep = { x: x, z: z, fin: maintenant() + (duree || 12) * 1000, ici: false, vu: false, cx: 0, cz: 0, promesse: null }; neuf = true;
      e.promesse = tranches(function () {
        if (prep !== e) return false;
        recentrer(Math.floor(x / CARREAU), Math.floor(z / CARREAU)); F[15] = x; F[16] = z; charger(maintenant() + 6, RA); return curseur < nOff && maintenant() < e.fin;
      }).then(fini, function (y) { fini(); if (!(y && y.code === 'annule')) throw y; });
      return e.promesse;
    }
    /* pendant une préparation, elle seule choisit les carreaux : à deux, ils se les volaient sans fin. La caméra est arrivée puis repart, ou roule ailleurs : à maj() de reprendre la main */
    function suivrePrep() {
      var e = prep, a = F[0] - e.x, b = F[2] - e.z;
      if (a * a + b * b < 1600) { e.ici = true; return; }
      if (!e.vu) { e.vu = true; e.cx = F[0]; e.cz = F[2]; }
      a = F[0] - e.cx; b = F[2] - e.cz; if (!e.ici && a * a + b * b < 1600) return;
      if (e.ici) { F[15] = F[0]; F[16] = F[2]; } prep = null; presse = true;
    }
    function stats() {
      var a = 0, k; for (k = 0; k < groupe.children.length; k++) if (groupe.children[k].visible && groupe.children[k].layers.mask) a++;
      return { appels: a, triangles: Math.round(F[7]), serre: !!SERRE, detail: { plantes: F[8], roches: F[9], herbe: F[10], obstacles: Math.round(F[11]) }, plantes: nVues, imposteurs: nPort, hauts: nHauts, omis: nOmis, caches: nCaches, roches: nRoches, herbe: hP ? hP.n + hL.n : 0, ombres: nOmbres, trianglesOmbres: Math.round(tOmbres), attente: nOff - curseur, pagesLibres: nLibres, perdues: perdues, echelle: Math.round(F[3] * 100) / 100, ms: Math.round(F[14] * 100) / 100, mo: Math.round(mo * 10) / 10, detailMo: poids, portrait: Math.round(placer.cote || 0) };
    }
    /* pour les essais : f(x, y, z, hauteur) pour chaque plante semée, à l’altitude que lit la carte graphique */
    function semees(f) {
      var s, i, k, j; for (s = 0; s < NG; s++) for (i = 0; qui[s] >= 0 && i < cA[s] + cB[s]; i++) { k = i < cA[s] ? i : Math.ceil(cA[s] / PAGE) * PAGE + i - cA[s]; j = 4 * (cP[s * PC + Math.floor(k / PAGE)] * PAGE + k % PAGE); f(P[j] + X0, (PU[j + 2] & 65535) / 50 + BASE, P[j + 2] + Z0, P[j + 3]); }
    }
    function detruire() {
      if (mort) return; mort = true; prep = null; scene.remove(groupe); if (meO) { meO.geometry.dispose(); meO = null; }
      jetables.forEach(function (x) { x.dispose(); }); jetables.length = 0; MQ.couvert.x = couvX; MQ.couvert.y = couvY; P = PU = mq = tr8 = nivA = nivB = nivT = vuI = null; plagesO.length = 0; ixTout = ixO = null; liste.length = 0;
    }

    /* ================================================================ préparation, dans l’ordre ; chaque étape laisse respirer l’écran */
    /* rendre la main sans attendre : un message à soi-même (Safari arrondit setTimeout à 4 ms, et à 30 en économie d’énergie) */
    function ceder(f) {
      if (typeof setImmediate === 'function') { setImmediate(f); return; }
      if (typeof MessageChannel === 'function') { var c = new MessageChannel(); c.port1.onmessage = function () { c.port1.close(); f(); }; c.port2.postMessage(0); return; }
      setTimeout(f, 0);
    }
    function souffler() { return new Promise(ceder); }
    function tranches(f) {
      return new Promise(function (ok, non) { (function un() { var fin = maintenant() + 12, r; try { verifie(); do r = f(); while (r && maintenant() < fin); } catch (e) { non(e); return; } if (r) ceder(un); else ok(); })(); });
    }
    function fermer(img) { if (img && img.close) img.close(); }
    /* les mailles des plantes : une échelle par variante, et la silhouette de chacune pour cadrer ses portraits. On ne garde que celles qui poussent dans ce pays */
    function lirePlantes(tampon) {
      var p = GG.sim.outils.lirePaquet(tampon), C = p.meta.carreaux, T = p.meta.taille, r = C.e_pin, pays = PAYS[S.carte && S.carte.id], garde = {}, grappes = {}, e, n, ec = []; uP.nEcorce.value.set((r[0] + 5) / T[0], (r[1] + 5) / T[1], (r[2] - 10) / T[0], (r[3] - 10) / T[1]);
      for (n in C) if (n.indexOf('e_') === 0) ec.push([C[n][0] / T[0], C[n][1] / T[1], (C[n][0] + C[n][2]) / T[0], (C[n][1] + C[n][3]) / T[1]]);
      for (e in pays) for (n in pays[e]) garde[n] = true;
      for (n in p.meta.grappes) grappes[n] = p.meta.grappes[n].map(function (g) { return C[g[0]].concat(g[1]); });
      p.meta.plantes.forEach(function (E) {
        parE[E.essence] = [];
        E.variantes.forEach(function (V) {
          var q = { rang: varis.length, essence: E.essence, nom: V.nom, h: V.h, r: V.r, teinte: V.teinte, bois: (V.bois || [1, 1, 1]).map(function (c, j) { return E.essence > 7 ? c * BOIS_ARBUSTE[j] : c; }), boite: V.boite, ref: V.h, clarte: CLARTES[V.nom] || [1, 1, 1, 1] }, N, i, k, x, z, a, m = 0, y0 = 1e9, y1 = -1e9, L;
          if (pays && pays[E.essence] && !garde[V.nom]) return;
          N = q.niveaux = V.niveaux.map(function (n) { return lireNiveau(p, q, n); });
          for (i = 0; i < N[0].n; i++) { x = N[0].pos[i * 3]; z = N[0].pos[i * 3 + 2]; a = N[0].pos[i * 3 + 1]; if (a < y0) y0 = a; if (a > y1) y1 = a; for (k = 0; k < 4; k++) { a = Math.abs(x * Math.cos(k * Math.PI / 4) - z * Math.sin(k * Math.PI / 4)); if (a > m) m = a; } }
          q.rayon = m * 1.01; q.bas = y0; q.top = y1 * 1.005;
          /* le paquet ne donne des niveaux moyen et lointain que le bois : on y pose des grappes, là où sont les rameaux du plus fin */
          L = N.map(function (M) { return { M: M, L: morceler(M, C, T) }; });
          if (feuillage(L[0].L) && !feuillage(L[1].L)) { N[1] = grouper(L[0], L[1], grappes, PARTS_G[0], V.h, T); N[2] = grouper(L[0], L[2], grappes, PARTS_G[1], V.h, T); q.grappes = N[1].plat; }
          /* les grappes débordent un peu des rameaux : le cadre des portraits aussi */
          if (q.grappes) { for (i = 0, x = N[1]; i < x.n; i++) if (x.g[i]) { z = (x.g[i] >> 2) * GRAIN_G / V.h * 0.92; y1 = Math.max(y1, x.pos[i * 3 + 1] + z * x.plat); for (k = 0; k < 4; k++) m = Math.max(m, Math.abs(x.pos[i * 3] * Math.cos(k * Math.PI / 4) - x.pos[i * 3 + 2] * Math.sin(k * Math.PI / 4)) + z); } q.rayon = m; q.top = y1; }
          parE[E.essence].push(q.rang); varis.push(q); uP.nBois.value.push(new V4(q.bois[0], q.bois[1], q.bois[2], q.rayon * 0.92)); uP.nClair.value.push(new V4(q.clarte[0], q.clarte[1], GRAIN_G / Math.sqrt(V.h), N[1].plat || 1));
        });
      });
      r = ranger(varis, function (a, b) { for (var k = 0; k < ec.length; k++) if (a >= ec[k][0] && b >= ec[k][1] && a < ec[k][2] && b < ec[k][3]) return true; return false; });
      table = r.table; poserMaille(uP, r); varis.forEach(function (q) { q.niveaux = null; }); peser(); especes(p.meta); return p.meta;
    }
    /* y a-t-il des feuilles ? */
    function feuillage(L) { return L.some(function (q) { return !q.ecorce; }); }
    /* sommets, puis numéros, dans la même texture (voir G_LIRE) */
    function poserMaille(cible, r) {
      var d = new Uint32Array(r.so.length + Math.ceil(r.ix.length / 2048) * 2048); d.set(r.so); d.set(r.ix, r.so.length); cible.nDeb.value = r.so.length / 2048;
      cible.nSo.value = envoyer(texture(d, 512, d.length / 2048, THREE.RGBAIntegerFormat, THREE.UnsignedIntType, 'RGBA32UI', 16, 'mailles'));
    }
    function lireRoches(tampon) {
      var p = GG.sim.outils.lirePaquet(tampon), r;
      p.meta.roches.forEach(function (V, k) {
        var ref = Math.max(V.a, V.b, V.c), n = V.nature, q = { a: V.a, b: V.b, c: V.c, ref: ref, boite: V.boite, nature: n }; q.niveaux = V.niveaux.map(function (N) { return lireNiveau(p, q, N); }); rocs.push(q); (parN[n] = parN[n] || []).push(k);
        uR.nRocF.value.push(new V4((MQ.matieres ? MQ.matieres.couche(V.matiere === undefined ? n : V.matiere) : 0) + ((V.matiere === undefined ? n : V.matiere) === 1 ? 0.25 : 0), V.dessin === undefined ? 1 : V.dessin, n === 4 ? 1.08 : n === 0 ? 1.18 : 1, n === 4 ? 1.7 : 1));
      });
      r = ranger(rocs); tableR = r.table; poserMaille(uR, r); rocs.forEach(function (q) { q.niveaux = null; });
    }
    function image(chemin, f) { return paquets.image(chemin).then(function (img) { try { verifie(); return f(img); } finally { fermer(img); } }); }
    /* le relief des plantes : cinq bits par canal, un pour « brins fins », et un grain qui cache les marches */
    function reliefFin(img) {
      var q = quarts(img), n = q.l * q.h, d = new Uint16Array(n), g = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], i, k, t;
      function cinq(v) { return Math.min(31, Math.floor(v * 31 / 255 + (g[k] + 0.5) / 16)); }
      for (i = 0; i < n; i++) { k = (i % q.l & 3) + ((i / q.l | 0) & 3) * 4; d[i] = cinq(q.d[i * 4]) << 11 | cinq(q.d[i * 4 + 1]) << 6 | cinq(q.d[i * 4 + 2]) << 1 | (q.d[i * 4 + 3] > 127 ? 1 : 0); }
      t = lineaire(texture(d, q.l, q.h, THREE.RGBAFormat, THREE.UnsignedShort5551Type, null, 2.667, 'reliefs'), true); t.generateMipmaps = true; t.anisotropy = ECO ? 1 : 2; return envoyer(t);
    }
    /* le relief des roches : quatre canaux sans rapport, donc deux couches de deux, serrées si l’on peut */
    function reliefDouble(img) {
      var q = quarts(img), w = q.l, h = q.h, L = [{ data: q.d, width: w, height: h }], i, c, t, d, s;
      if (!SERRE) {
        d = new Uint8Array(w * h * 4); for (i = 0; i < w * h; i++) for (c = 0; c < 4; c++) d[(c >> 1) * w * h * 2 + i * 2 + (c & 1)] = q.d[i * 4 + c];
        t = garder(new THREE.DataArrayTexture(d, w, h, 2)); t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; lineaire(t, true); t.generateMipmaps = true; t.anisotropy = ECO ? 1 : 2; t.needsUpdate = true; peserMo('reliefs', w * h * 5.333); renderer.initTexture(t); t.image = { data: null, width: w, height: h, depth: 2 }; return Promise.resolve(t);
      }
      while (w > 1 || h > 1) { L.push(moitie(L[L.length - 1])); w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); }
      s = serrer(L, true); return tranches(s.etape).then(function () {
        var g = gl.createTexture(), k, A = gl.TEXTURE_2D_ARRAY, X = renderer.capabilities.getMaxAnisotropy(), a = gl.getExtension('EXT_texture_filter_anisotropic');
        garder({ dispose: function () { gl.deleteTexture(g); } }); renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(A, g); gl.texStorage3D(A, s.niveaux.length, SERRE.COMPRESSED_RG11_EAC, q.l, q.h, 2);
        for (k = 0; k < s.niveaux.length; k++) gl.compressedTexSubImage3D(A, k, 0, 0, 0, s.niveaux[k].width, s.niveaux[k].height, 2, SERRE.COMPRESSED_RG11_EAC, s.niveaux[k].data);
        gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(A, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(A, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(A, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (a && !ECO) gl.texParameterf(A, a.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(2, X)); renderer.state.unbindTexture();
        t = new THREE.DataArrayTexture(null, q.l, q.h, 2); renderer.properties.get(t).__webglTexture = g; peserMo('reliefs', s.octets()); return t;      // sa version reste à 0 : le moteur le prend tel qu’il est
      });
    }
    /* une image et ses réductions, serrée si l’on peut */
    function feuilles(L, poste, srgb, aniso) {
      function finir(t) { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; lineaire(t, true); t.generateMipmaps = false; t.anisotropy = aniso; return t; }
      var w = L[0].width, h = L[0].height, s, t;
      if (!SERRE) { t = finir(texture(L[0].data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType, null, 5.333, poste)); t.mipmaps = L; return Promise.resolve(envoyer(t)); }
      s = serrer(L, false); return tranches(s.etape).then(function () { t = finir(garder(new THREE.CompressedTexture(s.niveaux, w, h, THREE.RGBA_ETC2_EAC_Format, THREE.UnsignedByteType))); t.needsUpdate = true; peserMo(poste, s.octets()); return envoyer(t); });
    }
    var SERRE = essayerSerre(THREE, renderer);

    function fabriquer() {
      var com = joindre(u, communs(['uPhoto', 'uSolT', 'uFenH', 'uFenR', 'uFenT', 'uNat', 'uBruit'])), M = MQ.matieres ? MQ.matieres.uniformes : {}, uc = { uCarre: U.uCarre }, uh = joindre(com, { nImg: uP.nImg }), cH = nGz + 8;
      var FN0 = 'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;';
      mats.plantes = matiere('plantes', { feuille: true, dehors: true, fine: 1, u: joindre(com, uP), v: PLANTE_V, vm: PLANTE_VM, pos: 'vec3 transformed = nO + nL;', vf: PLANTE_VF, f: PLANTE_F, fc: PLANTE_FC, fn: PLANTE_FN, fl: eclairer('( nR.b * ( 1.0 - 0.55 * nR.a ) )', 'vA.w', '( vNiv.x < 0.5 ? vec2( 1.0, 0.0 ) : vNiv.w > 0.1 && vNiv.w < 0.5 ? mix( mix( vec2( 0.34, 0.46 ), vec2( 0.44, 0.32 ), nR.a ), mix( vec2( 0.50, 0.41 ), vec2( 0.56, 0.38 ), nR.a ), vJour.z ) : vec2( 0.3, 0.8 ) )', 'nG0'), sortie: SORTIE_F });
      mats.portraits = matiere('portraits', { feuille: true, dehors: true, def: { N_PORTRAIT: MELANGE }, u: joindre(com, uI), v: PORTRAIT_V, vm: PORTRAIT_VM, pos: 'vec3 transformed = nO + nL;', f: PORTRAIT_F, fc: PORTRAIT_FC, fn: PORTRAIT_FN, fl: eclairer('nR.a', 'nR.b', 'vec2( 0.5, 0.3 )', 'normal'), sortie: SORTIE_F });
      mats.pres = matiere('herbe-pres', { feuille: true, fine: 1, def: { N_PRES: 1 }, u: uh, v: HERBE_V, vm: HERBE_VM, pos: '', f: HERBE_F, fc: HERBE_FC, fn: FN0, fl: eclairer('0.30 * vUv.z', '( vUv.w * mix( 0.50, 1.0, vUv.z ) )', 'vec2( 1.0, 0.0 )', 'geometryViewDir'), sortie: SORTIE_F });
      mats.loin = matiere('herbe-loin', { feuille: true, fine: 3, u: uh, v: HERBE_V, vm: HERBE_VM, pos: '', f: HERBE_F, fc: HERBE_FC, fn: FN0, fl: eclairer('0.30 * vUv.z', '( vUv.w * mix( 0.50, 1.0, vUv.z ) )', 'vec2( 1.0, 0.0 )', 'geometryViewDir'), sortie: SORTIE_F });
      mats.roches = matiere('roches', { recto: true, dehors: true, def: { N_DEHORS: 1 }, fine: 2, u: joindre(com, uR, M), v: ROCHE_V, vm: ROCHE_VM, pos: 'vec3 transformed = nO + nL;', f: ROCHE_F, fc: ROCHE_FC, fn: ROCHE_FN, fl: ROCHE_FL.replace('N_REBOND', REBOND) });
      mats.objets = matiere('obstacles', { recto: true, fine: 2, u: joindre(com, uP, M), v: OBJET_V, vm: OBJET_VM, pos: 'vec3 transformed = nW;', f: OBJET_F, fc: OBJET_FC, fn: OBJET_FN, fl: ROCHE_FL.replace('N_REBOND', '') });
      /* du plus proche au plus lointain, l’opaque d’abord : ce qui est caché ne se calcule pas */
      rG = suite('roches', numG, 900, mats.roches, 2, 2); rPe = suite('roches-bouts', numP, 5000, mats.roches, 2, 2);
      sG = suite('plantes', numG, 1500, mats.plantes, 4, 2); sP = suite('plantes-bouts', numP, 6000, mats.plantes, 4, 2);
      hP = suite('herbe-pres', numeros(256 * 12), cH, mats.pres, 6, 2); hL = suite('herbe-loin', numeros(64 * 6), cH, mats.loin, 7, 2);
      sI = suite('portraits', num6, Q.lointains, mats.portraits, 8, 1);
      /* les ombres au pied des buissons : du noir, à peine, par-dessus le sol et l’herbe, mais avant les portraits : décollée du relief d’un quart de mètre à quatre-vingts mètres, une ombre passait devant le bas des buissons lointains, sur un talus, et les coupait d’un trait noir. D’où leur rang, et leur place parmi l’opaque (« transparent » les ferait passer après tout le monde) */
      (function () {
        var g = monde.glsl, uu = joindre(monde.uniformes, { nPl: u.nPl, nBase: u.nBase, nPortee: u.nPortee, nCase: uI.nCase }), k, m; for (k in U) uu[k] = U[k];
        m = garder(new THREE.ShaderMaterial({ uniforms: uu, defines: { N_DEHORS: 1 }, vertexShader: '#include <common>\n' + [g.uniformes, g.brume, g.ombreUniformes, g.ombre, G.jourUniformes, G.bord].join('\n') + '\n' + compter1(PIED_V), fragmentShader: PIED_F, blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, depthWrite: false })); m.name = 'nature-pieds';
        mats.pieds = m; sS = suite('pieds', num6, 2600, m, 7.5, 1);
      })();
      if (MQ.uniformes.uFixeP && MQ.uniformes.uFixe && MQ.uniformes.uFixe.value) {      // le décor a une carte d’ombres proche
        var m1 = ombreuse(compter1(OMBRE_V), OMBRE_F, joindre(uP, { nPl: u.nPl, nBase: u.nBase }, uc)), m2 = ombreuse(OMBRE_R, 'void main() { gl_FragColor = vec4( 1.0 ); }', joindre(uR, { nPl: u.nPl, nBase: u.nBase }, uc));
        oG = suite('ombre-plantes', numG, 420, m1, 0, 2, true); oP = suite('ombre-bouts', numP, 1500, m1, 0, 2, true); oI = suite('ombre-portraits', num6, 6000, ombreuse(compter1(OMBRE_P), OMBRE_PF, joindre(uI, { nPl: u.nPl, nBase: u.nBase }, uc)), 0, 1, true); oRG = suite('ombre-roches', numG, 400, m2, 0, 2, true); oRP = suite('ombre-roches-bouts', numP, 1200, m2, 0, 2, true);
      }
    }

    progres(0, 'La garrigue se prépare…');
    return Promise.all([paquets.tampon('nature/plantes.bin'), paquets.tampon('nature/roches.bin')]).then(function (t) {
      verifie(); var meta = lirePlantes(t[0]); progres(0.12, 'La garrigue se prépare…');
      return souffler().then(function () { verifie(); lireRoches(t[1]); return souffler(); }).then(function () {
        return image('nature/plantes.webp', function (img) { var q = pixels(img, 0, 0, img.width, img.height); ['bruyere', 'arbousier', 'g_arbousier'].forEach(function (k) { if (meta.carreaux[k]) brunir(q, img.width, meta.carreaux[k]); }); return reduire(q, img.width, img.height, Object.keys(meta.carreaux).map(function (k) { return meta.carreaux[k]; }), meta.plancher, Object.keys(meta.carreaux).map(function (k) { return PENTE[k.indexOf('g_') === 0 ? 2 : meta.doux.indexOf(k) < 0 ? 0 : /^(herbe|plumeau)/.test(k) ? 1 : 2]; }), NET); });
      });
    }).then(function (r) {
      progres(0.2, 'La garrigue se prépare…');
      return tranches(r.etape).then(function () { return feuilles(r.niveaux, 'image', true, ECO ? 1 : 4); }).then(function (t) { uP.nImg.value = t; return souffler(); });
    }).then(function () { return image('nature/plantes-relief.webp', function (img) { uP.nRel.value = reliefFin(img); });
    }).then(souffler).then(function () { return image('nature/roches.webp', function (img) { return reliefDouble(img).then(function (t) { uR.nRoches.value = t; }); });
    }).then(souffler).then(function () {
      var x; verifie(); tPl = texture(PU, 1024, NP >> 5, THREE.RGBAIntegerFormat, THREE.UnsignedIntType, 'RGBA32UI', 16, 'plantes'); renderer.initTexture(tPl); tPl.image = { data: null, width: 1024, height: NP >> 5 }; u.nPl.value = tPl;
      x = lineaire(texture(mq, 256, 256, THREE.RGFormat, THREE.UnsignedByteType, null, 2, 'masques')); x.wrapS = x.wrapT = THREE.RepeatWrapping; u.nMasque.value = tMq = envoyer(x); mq = null;
      x = lineaire(texture(tr8, 256, 256, THREE.RGFormat, THREE.UnsignedByteType, null, 2, 'masques')); x.wrapS = x.wrapT = THREE.RepeatWrapping; u.nTrace.value = tTr = envoyer(x);
      progres(0.35, 'L’herbe pousse…'); return souffler();
    }).then(function () { verifie(); return portraits(); }).then(function () {
      var f = S.fenetre, x = o.x, z = o.z; verifie(); fabriquer(); MQ.couvert.x = Q.arbres * 0.80; MQ.couvert.y = Q.arbres * 0.96; progres(0.72, 'La forêt prend place…');
      if (x === undefined) { x = X0 + (f.i0 + f.n / 2) * f.pas; z = Z0 + (f.j0 + f.n / 2) * f.pas; }
      return preparer(x, z, 30);
    }).then(function () {
      verifie(); scene.add(groupe); progres(0.95, 'La forêt prend place…');
      /* les nuanceurs se compilent ici, pas au premier virage */
      if (!renderer.compileAsync) return null;
      groupe.children.forEach(function (m) { m.visible = true; });
      /* jamais sans borne : « Annuler » à ce moment vide le registre des nuanceurs, et la promesse de three.js ne se réglerait plus */
      var tFin = maintenant() + 6000;
      return Promise.race([renderer.compileAsync(groupe, noire, scene), new Promise(function (ok) { (function voir() { if (gl.isContextLost() || maintenant() > tFin) ok(); else setTimeout(voir, 100); })(); })]).then(function () {}, function () {});
    }).then(function () {
      verifie(); progres(1, ''); return { maj: maj, pousser: pousser, ombres: ombres, preparer: preparer, stats: stats, detruire: detruire, groupe: groupe, semees: semees,
        /* 0 : comme au départ ; 1, 2 : le téléphone peine, l’herbe d’abord */
        alleger: function (n) { HERV = n > 1 ? 0.55 : n > 0 ? 0.75 : 1; BUD = Q.budget * (n > 1 ? 0.6 : n > 0 ? 0.8 : 1); AISE = BUD * 0.82; } };
    }).catch(function (e) { detruire(); throw e; });
  }

  var api = { creer: creer, formes: formes, NIVEAUX: NIVEAUX, essayerSerre: essayerSerre };
  GG.sim.quadNature = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
