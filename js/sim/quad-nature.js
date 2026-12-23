/*
 * GGgames — Crampons (quads et buggys) : arbres, buissons, herbe, roches et obstacles, posés sur le terrain laser.
 * Cahier : docs/JEU-QUAD.md, § 6.4. Fabriqué avec quad-decor.js (monde.quad : relief, photo, lumière) et quad-fenetre.js (sol fin).
 *
 *   GG.sim.quadNature.creer({THREE, renderer, scene, monde, sol, paquets, habiller, qualite, fenetre:W, x, z, progres}) → Promise<n>
 *        x, z : d’où l’on part (facultatif) : les carreaux les plus proches sont prêts avant que la promesse ne soit tenue
 *   n.maj(dt, camera, sujet)       à chaque image, avant D.maj ; sujet {x, y, z} : le véhicule
 *   n.pousser(x, z, r, force)      une roue passe : l’herbe et les buissons s’y couchent (force 0..1)
 *   n.ombres(x, z, demi)           appelé par le décor avant qu’il ne refasse la carte d’ombres proche : qui projette, et à quel niveau
 *   n.stats() → {appels, triangles, plantes, imposteurs, roches, herbe, ombres, attente, echelle, ms, mo…}      n.detruire()
 *   GG.sim.quadNature.NIVEAUX      portées et budgets par qualité
 *
 * Idées directrices :
 *   — UN APPEL POUR TOUT UN PEUPLE. Les 28 plantes, à trois niveaux chacune, tiennent dans une texture. Un dessin est une suite de paquets de 96 (ou 24) triangles ;
 *     chaque paquet dit quelle plante, quel morceau de quelle maille : le nuanceur de sommets va lire le reste. Deux appels suffisent, du plus proche au plus lointain ;
 *   — la liste des paquets se refait à chaque image (ce que voit la caméra, au niveau que demande la distance) : rien ne saute, car deux niveaux voisins se partagent
 *     les points de l’écran par tramage sur une bande de 14 % de la distance, et le nuanceur retrouve seul la part de chacun ;
 *   — AU LOIN, deux triangles par arbre : huit portraits de chaque plante, pris au chargement par la carte graphique (couleur ; normale, ciel vu, transparence),
 *     éclairés par le même nuanceur que les feuilles. Au-delà de la portée, le décor prend le relais (monde.quad.couvert) ;
 *   — les plantes et les roches viennent du sol (S.plantesDe, S.rochesDe) par carreaux de 32 m, un peu à chaque image. Au loin, seulement les arbres (S.troncs), dix fois plus vite lus ;
 *     le cap et la teinte d’un arbre se tirent de sa place : les mêmes de près et de loin ;
 *   — L’HERBE ne coûte rien au processeur : chaque touffe est un point d’une grille fixe du monde, que la carte graphique plante elle-même (hauteur, nature et tassement lus dans la fenêtre
 *     fine, teinte dans la photo). Une petite carte, faite ici, interdit la piste et l’eau ;
 *   — un gouverneur tient le budget de triangles : trop d’arbres, et les distances des niveaux raccourcissent doucement ;
 *   — les ombres sont d’autres mailles, réservées à la carte d’ombres proche, à un niveau plus grossier : on ne les voit jamais ;
 *   — rien n’est créé en roulant ; detruire() rend tout.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  /* ================================================================== 1. réglages */
  /*
   * arbres, buissons, herbes : portée (m) des trois familles de plantes ; roches : la leur ; ech : multiplie les distances où l’on change de niveau ;
   * budget : triangles de toute la nature, ombres non comprises ; pages : de 32 plantes ; tuile : hauteur du portrait d’un arbre ; gazon : portée de l’herbe semée par la carte graphique, pres : son premier cercle
   */
  var NIVEAUX = {
    eco: { arbres: 340, buissons: 75, herbes: 24, roches: 85, ech: 0.70, budget: 42000, pages: 1280, tuile: 92, atlas: [1024, 1024], gazon: 22, pres: 7, fin: false },
    normale: { arbres: 540, buissons: 130, herbes: 32, roches: 125, ech: 0.90, budget: 90000, pages: 2304, tuile: 128, atlas: [2048, 1024], gazon: 32, pres: 10, fin: true },
    haute: { arbres: 700, buissons: 170, herbes: 40, roches: 150, ech: 1.05, budget: 95000, pages: 3328, tuile: 128, atlas: [2048, 1024], gazon: 40, pres: 12, fin: true }
  };
  var CARREAU = 32, GRILLE = 64;                               /* m ; carreaux gardés en tore : 64 × 64 */
  var PETIT = 24, GROS = 96;                                   /* triangles par paquet */
  var PAGE = 32;                                               /* plantes par page de la texture */
  var BANDE = 0.14;                                            /* part de la distance où deux niveaux se partagent l’écran */
  var ETENDUE = 5;                                             /* les mailles sont rangées à la hauteur 1, dans une boîte de ±2,5 */
  /* fins des niveaux proche, moyen et lointain, × √hauteur : arbres, buissons, herbes */
  var SEUILS = [[5.4, 13, 21], [8.2, 18, 26], [8.5, 21, 60]];
  /* roches : fins des niveaux, × leur plus grand côté ; en deçà de six points d’écran, elles se fondent dans le sol */
  var SEUILS_R = [5.5, 17, 95];
  /* touffes d’herbe selon la nature du sol : part du terrain couverte (jamais la roche, la dalle, le goudron ni le bois) ; et taille */
  var GAZON = [0, 0, 0.12, 0.10, 0.08, 0.12, 0.48, 0.92, 0.34, 0.12, 0, 0, 0, 0.10], TAILLE_G = [1, 1, 0.8, 0.7, 0.8, 0.8, 0.90, 1.0, 0.85, 0.8, 1, 1, 1, 0.6];
  var RAD = Math.PI / 180;

  /* ================================================================== 2. nuanceurs */
  /* ---- lire une maille, et une plante ---- */
  /*
   * nIx : numéros de sommets, trois par triangle, par paquets entiers de 24 triangles. nSo : un sommet par point (position et normale, image, vie), voir « ranger ».
   * nPl : deux points par plante : x, y, z (depuis le coin du carré), hauteur ; largeur × cosinus et sinus du cap, teinte sur 24 bits, variante + 64 × famille.
   */
  var G_LIRE = [
    'uniform highp usampler2D nIx;', 'uniform highp usampler2D nSo;', 'uniform highp sampler2D nPl;',
    'struct NSommet { vec3 p; vec3 n; vec2 uv; vec2 vie; };',
    'struct NPlante { vec3 o; float h; vec2 w; vec3 teinte; int va; int genre; };',
    'vec3 nOcta( const in vec2 o ) { vec3 n = vec3( o, 1.0 - abs( o.x ) - abs( o.y ) ); if ( n.z < 0.0 ) n.xy = ( 1.0 - abs( n.yx ) ) * vec2( n.x < 0.0 ? - 1.0 : 1.0, n.y < 0.0 ? - 1.0 : 1.0 ); return normalize( n ); }',
    'NSommet nLire( const in int t ) {',
    '  NSommet s; int i = int( texelFetch( nIx, ivec2( t & 1023, t >> 10 ), 0 ).r );',
    '  uvec4 v = texelFetch( nSo, ivec2( i & 511, i >> 9 ), 0 );',
    '  s.p = vec3( v.x & 65535u, v.x >> 16, v.y & 65535u ) * ' + (ETENDUE / 65535).toExponential(8) + ' - ' + (ETENDUE / 2).toFixed(1) + ';',
    '  s.n = nOcta( ( vec2( ( v.y >> 16 ) & 255u, v.y >> 24 ) - 128.0 ) / 127.0 );',
    '  s.uv = vec2( v.z & 65535u, v.z >> 16 ) / 65535.0; s.vie = vec2( v.w & 255u, ( v.w >> 8 ) & 255u ) / 255.0;',
    '  return s;',
    '}',
    'NPlante nPlante( const in int id ) {',
    '  NPlante q; int k = id * 2; ivec2 u = ivec2( k & 1023, k >> 10 ); vec4 a = texelFetch( nPl, u, 0 ), b = texelFetch( nPl, u + ivec2( 1, 0 ), 0 );',
    '  uint c = uint( b.z + 0.5 ); int d = int( b.w + 0.5 );',
    '  q.o = a.xyz; q.h = a.w; q.w = b.xy; q.teinte = vec3( c & 255u, ( c >> 8 ) & 255u, c >> 16 ) / 127.5; q.va = d & 63; q.genre = d >> 6;',
    '  return q;',
    '}',
    'vec3 nTourner( const in vec3 p, const in vec2 w ) { return vec3( p.x * w.x - p.z * w.y, p.y, p.x * w.y + p.z * w.x ); }'
  ].join('\n');
  /* ---- partage de l’écran entre deux niveaux : on garde les points dont le bruit tombe entre x et y ---- */
  var G_FONDU_V = [
    'uniform vec4 nSeuil[ 3 ];',                               // par famille : fins du proche, du moyen, du lointain (× √hauteur), portée (m)
    'vec2 nPart( const in float d, const in vec4 D, const in int niv ) {',
    '  vec4 f = clamp( ( D - d ) / ( D * ' + BANDE.toFixed(2) + ' ), 0.0, 1.0 );',
    '  return niv == 0 ? vec2( 0.0, f.x ) : niv == 1 ? vec2( f.x, f.y ) : niv == 2 ? vec2( f.y, f.z ) : vec2( f.z, f.w );',
    '}'
  ].join('\n');
  var G_FONDU_F = [
    'uniform float nInstant;',                                 // 0 ou 0,5, une image sur deux : le grain s’échange avec son voisin, l’œil n’y voit qu’un fondu
    'float nBruit() { return fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) + nInstant ); }',
    'bool nDehors( const in vec2 f ) { float b = nBruit(); return b < f.x || b >= f.y; }'
  ].join('\n');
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
  /* ---- où les roues viennent de passer (un tore de 32 m, au pas de 12,5 cm, autour du véhicule) ---- */
  var G_TRACE = [
    'uniform sampler2D nTrace;', 'uniform vec4 nTraceU;',      // véhicule depuis le coin (x, z), rayon où elle vaut quelque chose, 1 si elle sert
    'float nCouche( const in vec2 g ) { return nTraceU.w * textureLod( nTrace, g * 0.03125, 0.0 ).r * ( 1.0 - smoothstep( nTraceU.z - 2.0, nTraceU.z, max( abs( g.x - nTraceU.x ), abs( g.y - nTraceU.y ) ) ) ); }'
  ].join('\n');
  /* ---- le dessus du sol tel que le décor le montre : fenêtre fine, puis relief laser ---- */
  var G_SOL = [
    'uniform highp sampler2D uFenH;', 'uniform vec4 uFenR;',
    'float nDans( const in vec2 g ) { return 1.0 - smoothstep( uFenR.z, uFenR.w, distance( g, uFenR.xy ) ); }',
    'float nFin( const in ivec2 p ) { return texelFetch( uFenH, p & 511, 0 ).r; }',
    /* rend la hauteur, et la pente dans d */
    'float nSol( const in vec2 g, out vec2 d ) {',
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
   * alb : couleur ; tr : ce qu’une feuille laisse passer (0 : bois) ; creux : ciel vu ; g0 : face du rameau ; s : (1, 0) tout près ; (0,3, 0,8) quand les plaques sont grandes.
   * Vu du côté de l’ombre, un rameau ne renvoie pas le soleil : il le laisse passer, plus jaune.
   */
  var G_FEUILLE = [
    'void nFeuille( const in vec3 L, const in vec3 soleil, const in vec3 V, const in vec3 N, const in vec3 g0, const in vec3 alb, const in float tr, const in float creux, const in vec2 s, inout vec3 direct, inout vec3 ciel ) {',
    '  float fe = smoothstep( 0.05, 0.11, tr ), av = mix( 1.0, smoothstep( - 0.28, 0.28, dot( g0, L ) * dot( g0, V ) ), fe );',
    '  direct *= mix( 0.45, 1.0, smoothstep( 0.05, 0.55, creux ) ) * mix( 0.50, 1.0, av );',
    '  vec3 H = normalize( L + V ); float br = pow( max( dot( N, H ), 0.0 ), 18.0 ) * av * creux * fe;',
    '  direct += soleil * ( pow( alb, vec3( 0.80 ) ) * vec3( 1.00, 1.05, 0.60 ) * ( tr * creux * ( ( 1.0 - av ) * 0.25 + 0.035 ) ) + vec3( 0.012 * br ) );',
    '  direct *= mix( 1.0, min( 1.0, s.x + s.y * max( 0.0, dot( N, L ) ) ), fe );',
    '  ciel *= mix( 0.25, 1.0, creux );',
    '}'
  ].join('\n');

  /* ---- plantes : de vraies mailles ---- */
  var PLANTE_V = ['attribute uvec2 aBloc;', 'varying vec4 vA;', 'varying vec3 vTe;', 'varying vec2 vF;', 'varying float vNiv;', G_LIRE, G_FONDU_V, G_VENT, G_TRACE].join('\n');
  var PLANTE_VM = [                                            // à la place de <beginnormal_vertex>
    'int nNiv = int( aBloc.x >> 24 ); NSommet nS = nLire( int( aBloc.y ) * ' + PETIT * 3 + ' + int( position.x + 0.5 ) ); NPlante nQ = nPlante( int( aBloc.x & 16777215u ) );',
    'vec3 nO = nQ.o - uOeil; float nD = length( nO + vec3( 0.0, nQ.h * 0.5, 0.0 ) );',
    '{ vec4 D = nSeuil[ nQ.genre ]; D.xyz *= sqrt( nQ.h ); D.z = min( D.z, D.w ); vF = nPart( nD, D, nNiv ); }',
    'vec3 nL = nTourner( vec3( nS.p.x, nS.p.y * nQ.h, nS.p.z ), nQ.w );',
    'if ( nQ.genre > 0 && nD < 15.0 ) { float c = nCouche( nQ.o.xz + nL.xz ); c = max( c, 0.8 * nCouche( nQ.o.xz ) ); nL.y *= 1.0 - 0.72 * c; nL.xz *= 1.0 + 0.30 * c; }',
    'if ( nNiv < 2 ) nL += nSouffle( nL, nQ.h, nS.vie.x, nQ.o.xz );',
    'vec3 objectNormal = nTourner( nS.n, normalize( nQ.w ) );',
    'vA = vec4( nS.uv, nS.vie ); vTe = nQ.teinte; vNiv = float( nNiv );'
  ].join('\n');
  var POSER_V = 'vec4 mvPosition = vec4( mat3( viewMatrix ) * transformed, 1.0 );\ngl_Position = projectionMatrix * mvPosition;\nif ( vF.x >= vF.y ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );';
  var MONDE_V = 'vec4 worldPosition = vec4( transformed + cameraPosition, 1.0 );';
  /* niveaux moyen et lointain : l’ombre des autres, pas la sienne ; de grandes plaques s’ombreraient l’une l’autre en polygones noirs, et l’ombre propre est déjà dans « vie » */
  var PLANTE_VF = '#include <fog_vertex>\n#ifdef Q_FIXE\n  if ( nNiv > 0 ) vFixe.z -= length( nQ.w ) * ( nQ.genre == 0 ? 0.7 : 1.2 ) / 199.0 * min( 1.0, 3.0 * nS.vie.x );\n#endif';

  var PLANTE_F = ['uniform sampler2D nImg;', 'uniform sampler2D nRel;', 'varying vec4 vA;', 'varying vec3 vTe;', 'varying vec2 vF;', 'varying float vNiv;', 'float nAlpha; vec3 nG0; vec4 nR;', G_FONDU_F, G_FEUILLE].join('\n');
  var PLANTE_FC = [                                            // à la place de <map_fragment>
    'vec2 nDx = dFdx( vA.xy ), nDy = dFdy( vA.xy ); nG0 = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );',
    'vec4 nPx = texture2D( nImg, vA.xy, - 0.6 ); nR = texture2D( nRel, vA.xy );',
    'float nA0 = ( nPx.a - 0.25 ) / 0.75, nNet = 1.0 / max( fwidth( nA0 ), 0.0001 );',
    'if ( nDehors( vF ) ) discard;',
    'vec2 nE = max( abs( nDx ), abs( nDy ) ) * vec2( 1024.0, 2048.0 ); float nLod = max( 0.0, log2( max( nE.x, nE.y ) ) );',
    /* un rameau vu par la tranche s’efface : une feuille de carton ne se montre jamais de profil */
    'if ( nR.b > 0.08 ) nA0 *= smoothstep( 0.16, 0.46, abs( dot( nG0, normalize( vViewPosition ) ) ) );',
    'nAlpha = clamp( ( nA0 - 0.5 ) * mix( max( nNet, 1.0 ), min( nNet, 2.2 ), clamp( nLod - 0.3, 0.0, 1.0 ) ) + 0.5, 0.0, 1.0 );',
    '#ifdef N_LISSE', 'if ( nAlpha < 0.12 ) discard;', '#else', 'if ( nAlpha < 0.5 ) discard; nAlpha = 1.0;', '#endif',
    'diffuseColor.rgb = nPx.rgb * mix( vec3( 1.0 ), vTe, smoothstep( 0.05, 0.11, nR.b ) );'
  ].join('\n');
  var PLANTE_FN = [                                            // à la place de <normal_fragment_begin>
    'vec3 normal = normalize( vNormal );',
    '#ifndef N_ECO',
    'if ( vNiv < 1.5 ) {',
    '  vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition ); float dt = sign( nDx.x * nDy.y - nDx.y * nDy.x );',
    '  vec3 T = normalize( q0 * nDy.y - q1 * nDx.y + 1e-6 ) * dt, B = normalize( q1 * nDx.x - q0 * nDy.x + 1e-6 ) * dt; vec2 r = ( nR.rg * 2.0 - 1.0 ) * 0.8;',
    '  normal = normalize( normal + T * r.x - B * r.y );',
    '}',
    '#endif',
    'vec3 nonPerturbedNormal = normal;'
  ].join('\n');
  function eclairer(tr, creux, s, g0) { return '#if NUM_DIR_LIGHTS > 0\nnFeuille( directLight.direction, directLight.color, geometryViewDir, normal, ' + g0 + ', diffuseColor.rgb, ' + tr + ', ' + creux + ', ' + s + ', reflectedLight.directDiffuse, irradiance );\n#endif\n#include <lights_fragment_end>'; }
  var SORTIE_F = 'gl_FragColor = vec4( outgoingLight, nAlpha );';

  /* ---- portraits : au loin, deux triangles par plante ---- */
  /*
   * nCase : trois vecteurs par variante : coin des directions 0 à 3 et 4 à 7 dans l’image ; largeur, hauteur d’un portrait, demi-largeur (× largeur de la plante), bas ; haut.
   * On montre le portrait pris du côté d’où l’on regarde ; entre deux, chaque point de l’écran tire au sort l’un ou l’autre.
   */
  var PORTRAIT_V = ['attribute uint aPlante;', 'uniform vec4 nCase[ 84 ];', 'varying vec4 vUv;', 'varying vec2 vTu;', 'varying vec4 vCa;', 'varying vec4 vAx;', 'varying vec4 vTm;', 'varying vec2 vF;', G_LIRE.replace(/uniform highp usampler2D n(Ix|So);/g, '').replace(/NSommet nLire[\s\S]*?\n}\n/, ''), G_FONDU_V, G_VENT].join('\n');
  var PORTRAIT_VM = [
    'NPlante nQ = nPlante( int( aPlante ) ); vec3 nO = nQ.o - uOeil; float nD = length( nO + vec3( 0.0, nQ.h * 0.5, 0.0 ) );',
    '{ vec4 D = nSeuil[ nQ.genre ]; D.xyz *= sqrt( nQ.h ); D.z = min( D.z, D.w ); vF = nPart( nD, D, 3 ); }',
    'int nI = int( position.x + 0.5 ); vec2 nC = vec2( nI == 1 || nI == 2 || nI == 4 ? 1.0 : - 1.0, nI == 2 || nI == 4 || nI == 5 ? 1.0 : 0.0 );',
    'vec4 a = nCase[ nQ.va * 3 ], b = nCase[ nQ.va * 3 + 1 ], c = nCase[ nQ.va * 3 + 2 ]; float nW = length( nQ.w ); vec2 cs = nQ.w / nW;',
    'vec2 v = - nO.xz / max( length( nO.xz ), 0.001 );',                                       // de la plante vers l’œil
    'vec2 l = vec2( v.x * cs.x + v.y * cs.y, v.y * cs.x - v.x * cs.y );',                      // le même, dans le repère de la plante
    'float k = atan( l.x, l.y ) * 1.2732395 + 8.0, k0 = floor( k ), fr = smoothstep( 0.22, 0.78, k - k0 ); int i0 = int( k0 ) & 7, i1 = ( i0 + 1 ) & 7;',
    'vec2 t = vec2( nC.x * 0.5 + 0.5, nC.y );',
    'vec2 o0 = i0 < 4 ? a.xy : a.zw, o1 = i1 < 4 ? a.xy : a.zw; o0.x += float( i0 & 3 ) * b.x; o1.x += float( i1 & 3 ) * b.x;',
    'vUv = vec4( t * b.xy, fr, nD ); vCa = vec4( o0, o1 ); vTu = b.xy;',
    /* axe « droite » de chaque portrait, dans le monde ; l’axe « vers l’œil » s’en déduit */
    'float a0 = k0 * 0.7853982, a1 = a0 + 0.7853982; vec2 r0 = vec2( cos( a0 ), - sin( a0 ) ), r1 = vec2( cos( a1 ), - sin( a1 ) );',
    'vAx = vec4( r0.x * cs.x - r0.y * cs.y, r0.x * cs.y + r0.y * cs.x, r1.x * cs.x - r1.y * cs.y, r1.x * cs.y + r1.y * cs.x );',
    'vTm = vec4( nQ.teinte, c.y );',
    'vec3 nL = vec3( v.y, 0.0, - v.x ) * ( nC.x * b.z * nW ); nL.y = mix( b.w, c.x, nC.y ) * nQ.h;',
    '{ float g = nRafale( nQ.o.xz ); nL.xz += nVent.xy * ( nC.y * nQ.h * 0.03 * ( nForce.x * 0.4 + nForce.y ) * g ); }',
    'vec3 objectNormal = vec3( v.x, 0.0, v.y );'
  ].join('\n');
  var PORTRAIT_F = ['uniform sampler2D nPortC;', 'uniform sampler2D nPortN;', 'varying vec4 vUv;', 'varying vec2 vTu;', 'varying vec4 vCa;', 'varying vec4 vAx;', 'varying vec4 vTm;', 'varying vec2 vF;', 'float nAlpha; vec4 nR; vec2 nAxe;', G_FONDU_F, G_FEUILLE,
    'vec3 nOcta( const in vec2 o ) { vec3 n = vec3( o, 1.0 - abs( o.x ) - abs( o.y ) ); if ( n.z < 0.0 ) n.xy = ( 1.0 - abs( n.yx ) ) * vec2( n.x < 0.0 ? - 1.0 : 1.0, n.y < 0.0 ? - 1.0 : 1.0 ); return normalize( n ); }'].join('\n');
  var PORTRAIT_FC = [
    'vec2 nDx = dFdx( vUv.xy ), nDy = dFdy( vUv.xy );',
    'if ( nDehors( vF ) ) discard;',
    'bool nSec = fract( nBruit() * 7.31 + 0.37 ) < vUv.z; nAxe = nSec ? vAx.zw : vAx.xy;',
    /* on ne déborde jamais sur le portrait voisin, même dans les réductions */
    'vec2 nT = vec2( textureSize( nPortC, 0 ) ), nE = max( abs( nDx ), abs( nDy ) ) * nT; float nLod = max( 0.0, log2( max( nE.x, nE.y ) ) );',
    'vec2 nHa = 0.5 * exp2( min( nLod, 4.0 ) ) / nT, nUv = ( nSec ? vCa.zw : vCa.xy ) + clamp( vUv.xy, nHa, max( nHa, vTu - nHa ) );',
    'vec4 nPx = textureGrad( nPortC, nUv, nDx, nDy ); nR = textureGrad( nPortN, nUv, nDx, nDy );',
    'nAlpha = clamp( ( nPx.a - 0.5 ) * mix( 1.9, 1.15, clamp( nLod - 0.4, 0.0, 1.0 ) ) + mix( 0.5, 0.60, clamp( nLod, 0.0, 2.0 ) * 0.5 ), 0.0, 1.0 );',
    '#ifdef N_LISSE', 'if ( nAlpha < 0.10 ) discard;', '#else', 'if ( nAlpha < 0.42 ) discard; nAlpha = 1.0;', '#endif',
    'diffuseColor.rgb = nPx.rgb * nPx.rgb * mix( vec3( 1.0 ), vTm.rgb, smoothstep( 0.05, 0.11, nR.a ) );'
  ].join('\n');
  var PORTRAIT_FN = [
    'vec3 nLo = nOcta( nR.rg * 2.0 - 1.0 ); vec3 normal = normalize( mat3( viewMatrix ) * vec3( nAxe.x * nLo.x - nAxe.y * nLo.z, nLo.y, nAxe.y * nLo.x + nAxe.x * nLo.z ) );',
    'vec3 nonPerturbedNormal = normal;'
  ].join('\n');

  /* ---- faire les portraits : la vraie plante, vue de côté, quatre directions à la fois ---- */
  var POSE_V = ['attribute uvec2 aBloc;', 'uniform vec4 nPose;', 'uniform vec4 nPose2;', 'varying vec4 vA;', 'varying vec3 vN;', G_LIRE.replace(/uniform highp sampler2D nPl;/, '').replace(/NPlante nPlante[\s\S]*?\n}\n/, ''),
    'void main() {',
    '  NSommet s = nLire( int( aBloc.y ) * ' + PETIT * 3 + ' + int( position.x + 0.5 ) ); int j = int( aBloc.x ); float a = ( nPose.w + float( j ) ) * 0.7853982; vec2 r = vec2( cos( a ), - sin( a ) );',
    '  vec3 q = vec3( s.p.x * r.x + s.p.z * r.y, s.p.y, s.p.z * r.x - s.p.x * r.y );',         // droite, haut, vers l’œil
    '  vA = vec4( s.uv, s.vie ); vN = vec3( s.n.x * r.x + s.n.z * r.y, s.n.y, s.n.z * r.x - s.n.x * r.y );',
    /* nPose : demi-largeur, bas, haut, première direction ; nPose2 : largeur et hauteur d’un portrait dans la bande, en parts de sa taille */
    '  gl_Position = vec4( ( float( j ) + 0.5 + 0.5 * q.x / nPose.x ) * nPose2.x * 2.0 - 1.0, ( q.y - nPose.y ) / ( nPose.z - nPose.y ) * nPose2.y * 2.0 - 1.0, - q.z / 3.0, 1.0 );',
    '}'].join('\n');
  var POSE_F = ['uniform sampler2D nImg;', 'uniform sampler2D nRel;', 'uniform float nQuoi;', 'varying vec4 vA;', 'varying vec3 vN;',
    'void main() {',
    '  vec4 p = texture2D( nImg, vA.xy, - 0.4 ), r = texture2D( nRel, vA.xy ); if ( p.a < 0.625 ) discard;',
    '  if ( nQuoi < 0.5 ) { gl_FragColor = vec4( sqrt( p.rgb ), 1.0 ); return; }',
    '  vec3 n = normalize( vN ); vec2 o = n.xy / ( abs( n.x ) + abs( n.y ) + abs( n.z ) ); if ( n.z < 0.0 ) o = ( 1.0 - abs( o.yx ) ) * vec2( o.x < 0.0 ? - 1.0 : 1.0, o.y < 0.0 ? - 1.0 : 1.0 );',
    '  gl_FragColor = vec4( o * 0.5 + 0.5, vA.w, r.b );',
    '}'].join('\n');
  /* la bande est quatre fois trop fine : ses propres réductions en font la moyenne ; là où il n’y a rien, la couleur des feuilles voisines */
  var TIRAGE_F = ['uniform highp sampler2D nBande;', 'uniform vec4 nOu;',
    'void main() {',
    '  ivec2 p = ivec2( gl_FragCoord.xy - nOu.xy ); int l = int( nOu.z + 0.5 ); vec4 c = texelFetch( nBande, p, l ), t = c;',
    '  if ( nOu.w > 0.5 ) { gl_FragColor = c; return; }',
    '  vec2 uv = ( vec2( p ) + 0.5 ) * exp2( float( l ) ) / vec2( textureSize( nBande, 0 ) );',
    '  for ( int k = 1; k < 8; k ++ ) { if ( t.a > 0.06 ) break; t = textureLod( nBande, uv, float( l + k ) ); }',
    '  gl_FragColor = vec4( t.rgb / max( t.a, 0.004 ), c.a );',
    '}'].join('\n');

  /* ---- ombres : la même maille, vue par le soleil ---- */
  var OMBRE_V = ['attribute uvec2 aBloc;', 'uniform vec4 uCarre;', 'varying vec4 vA;', G_LIRE,
    'void main() {',
    '  NSommet s = nLire( int( aBloc.y ) * ' + PETIT * 3 + ' + int( position.x + 0.5 ) ); NPlante q = nPlante( int( aBloc.x & 16777215u ) );',
    '  vA = vec4( s.uv, s.vie ); vec3 p = q.o + nTourner( vec3( s.p.x, s.p.y * q.h, s.p.z ), q.w );',
    '  gl_Position = projectionMatrix * ( viewMatrix * vec4( p.x + uCarre.x, p.y, p.z + uCarre.y, 1.0 ) );',
    '}'].join('\n');
  var OMBRE_F = 'uniform sampler2D nImg;\nvarying vec4 vA;\nvoid main() { if ( texture2D( nImg, vA.xy ).a < 0.60 ) discard; gl_FragColor = vec4( 1.0 ); }';

  /* ---- l’herbe : des touffes que la carte graphique plante elle-même ---- */
  /*
   * Une grille du monde au pas de 25 cm : chaque case a sa touffe, toujours la même. Tout près (N_PRES), toutes les cases, deux plans croisés ; plus loin, une case sur quatre,
   * un plan tourné vers l’œil : ces touffes-là existent aussi tout près, au même endroit. Une touffe qui n’a pas lieu d’être (roche, piste, eau) se réduit à rien.
   */
  var HERBE_V = ['attribute uvec2 aBloc;', 'uniform highp usampler2D uNat;', 'uniform highp sampler2D uFenT;', 'uniform sampler2D uBruit;', 'uniform sampler2D nMasque;',
    'uniform vec4 nGazon;',                                    // premier cercle (m), portée (m), humidité, verdeur de la saison
    'uniform vec2 nPousse[ 14 ];', 'uniform vec4 nEspece[ 16 ];',    // par nature : part, taille ; par espèce : largeur, hauteur (m), souplesse, part de sa propre couleur, puis cette couleur
    'varying vec4 vUv;', 'varying vec3 vTe;', G_TEINTE_U, 'GCOULEUR', G_SOL, G_VENT, G_TRACE, G_TEINTE,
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
    /* la nature du sol, et s’il est tassé */
    'int na; float tas = 0.0, dans = nDans( nP );',
    'if ( dans > 0.5 ) { vec2 q = texelFetch( uFenT, ivec2( floor( nP * 8.0 + 0.5 ) ) & 511, 0 ).rg; na = int( q.r * 255.0 + 0.5 ); tas = q.g; }',
    'else { vec2 w = nP * uRelU.w * vec2( textureSize( uNat, 0 ) ); uint k = texelFetch( uNat, ivec2( w ), 0 ).r; ivec2 f = ivec2( step( 0.5, fract( w ) ) ); na = int( ( k >> uint( 4 * ( f.x + 2 * f.y ) ) ) & 15u ); }',
    'na = min( na, 13 ); vec2 ma = textureLod( nMasque, nP * 0.0078125, 0.0 ).rg;',
    /* de larges plaques, des îlots de quelques mètres : drue dedans, presque rien entre deux ; nPousse.x est la part du terrain couverte */
    'vec4 br = textureLod( uBruit, nP * 0.0131 + 0.3, 0.0 ), bf = textureLod( uBruit, nP * 0.0417 + 0.61, 0.0 ), bp = textureLod( uBruit, nP * 0.143, 0.0 );',
    'float nCv = nPousse[ na ].x, nSe = mix( 0.86, 0.10, nCv ), nPa = ( 0.03 + 0.92 * smoothstep( nSe - 0.05, nSe + 0.09, br.x * 0.30 + bf.y * 0.38 + bp.x * 0.32 ) ) * step( 0.001, nCv );',
    'if ( ma.r < 0.5 ) nPa = ma.g < 0.5 && dans > 0.5 && na == 7 ? 0.55 : 0.0;',              // sur la piste, seulement la bande du milieu, là où le sol lui-même la dit en herbe
    /* les voisines se ressemblent : l’espèce vient surtout de l’îlot */
    'float nVert = clamp( nGazon.w + ( br.z + bf.x - 1.0 ) * 1.1 + ( nGazon.z - 0.3 ) * 0.4 + ( na == 7 ? 0.30 : 0.0 ), 0.0, 1.0 ), e0 = r5, e1 = step( bp.y * 0.6 + r.w * 0.4, 0.5 );',
    'int nEs = e0 < nVert * 0.55 ? int( e1 ) : e0 < nVert * 0.80 + 0.03 ? 6 : e0 > 0.95 ? 7 : e0 > 0.95 - 0.55 * smoothstep( 0.55, 0.85, bf.w ) ? 4 + int( e1 ) : 2 + int( e1 );',
    'if ( ma.r < 0.5 ) nEs = r.w < 0.5 ? 1 : 2;',
    'vec4 nEp = nEspece[ nEs * 2 ], nCo = nEspece[ nEs * 2 + 1 ];',
    'if ( r.z * 0.97 + 0.01 > nPa || nTa < 0.06 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }',
    /* sa taille : ce que dit le fondu, et la pente la réduit aussi ; toute la touffe rapetisse, elle ne s’écrase pas */
    'vec2 nPe; float nY = nSol( nP, nPe ), nRa = length( nPe ), nPres = nTa * ( 1.0 - smoothstep( 0.55, 1.15, nRa * ( 0.7 + 0.6 * r.x ) ) ); if ( nPres < 0.06 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; } nPe *= min( 1.0, 0.6 / max( nRa, 0.01 ) );',
    'float co = max( min( 1.0, tas * 1.3 ), nCouche( nP ) ), nTm = ( 0.50 + 0.45 * r5 + 0.55 * bp.z ) * nPousse[ na ].y * nPres * ( ma.r < 0.5 ? 0.55 : 1.0 ), nH = nEp.y * nTm, nW = nEp.x * ( 0.45 + 0.55 * nTm ) * ( 0.80 + 0.45 * r.z ) / sqrt( 1.0 + nRa * nRa );',
    '#ifdef N_PRES',
    '  int nQ = nK < 6 ? 0 : 1; nK -= 6 * nQ; float an = r.w * 3.1416 + float( nQ ) * 1.45;',
    '#else',
    '  vec2 vo = nP - uOeil.xz; float an = atan( vo.x, - vo.y ) + ( r.w - 0.5 ) * 1.3; nW *= 1.55; nH *= 1.06;',
    '#endif',
    'vec2 nC = vec2( nK == 1 || nK == 2 || nK == 4 ? 0.5 : - 0.5, nK == 2 || nK == 4 || nK == 5 ? 1.0 : 0.0 ), ax = vec2( cos( an ), sin( an ) );',
    'vec3 transformed = vec3( nP.x + ax.x * nC.x * nW, nY - 0.012, nP.y + ax.y * nC.x * nW ); transformed.y += dot( nPe, transformed.xz - nP );',
    /* penchée au hasard, poussée par les rafales, couchée sous les roues */
    'float ra = nRafale( nP ); vec2 li = ( r.xy - 0.5 ) * 0.7 + nVent.xy * ( nEp.z * ( nForce.x * ( 0.5 + ra ) + nForce.y * ra ) * ( 1.0 + 0.35 * sin( nVent.w * 8.148506 + dot( nP, vec2( 5.1, 3.7 ) ) ) ) * 1.6 );',
    /* vue d’en haut, elle se penche à l’opposé de l’œil : on n’en voit jamais la tranche */
    '{ vec2 ve = nP - uOeil.xz, no = vec2( - ax.y, ax.x ); li += no * ( dot( no, ve ) / max( nD, 0.01 ) * 1.15 * clamp( ( uOeil.y - nY ) / max( nD, 0.5 ), 0.0, 1.0 ) ); }',
    'li += ( r.zw - 0.5 ) * 2.6 * co; float nM = nH * ( 1.0 - 0.80 * co ), nLi = min( length( li ), 1.6 ); transformed.y += nC.y * nM / sqrt( 1.0 + nLi * nLi * 0.6 ); transformed.xz += li * ( nC.y * nH * 0.62 );',
    'transformed -= uOeil;',
    'vec3 objectNormal = normalize( vec3( - nPe.x * 0.4, 1.0, - nPe.y * 0.4 ) + vec3( - ax.y, 0.0, ax.x ) * ( ( r.y - 0.5 ) * 0.5 ) );',
    'vUv = vec4( ( float( nEs & 3 ) + 0.5 + nC.x * 0.985 ) * 0.25, ( float( nEs >> 2 ) + ( 1.0 - nC.y ) * 0.985 + 0.0075 ) * 0.5, nC.y, 1.0 - 0.6 * co );',
    '{ vec3 so = nTeinteSol( nP ); vTe = mix( so * 1.45, nCo.rgb, nEp.w ) * ( 0.78 + 0.44 * r.x ); }'
  ].join('\n');
  var HERBE_F = ['uniform sampler2D nTouffes;', 'varying vec4 vUv;', 'varying vec3 vTe;', 'float nAlpha;', G_FEUILLE].join('\n');
  var HERBE_FC = [
    'vec4 nPx = texture2D( nTouffes, vUv.xy, - 0.5 ); float nA0 = ( nPx.a - 0.25 ) / 0.75, nNet = 1.0 / max( fwidth( nA0 ), 0.0001 );',
    'nAlpha = clamp( ( nA0 - 0.5 ) * clamp( nNet, 1.0, 2.6 ) + 0.5, 0.0, 1.0 );',
    '#ifdef N_LISSE', 'if ( nAlpha < 0.10 ) discard;', '#else', 'if ( nAlpha < 0.5 ) discard; nAlpha = 1.0;', '#endif',
    'diffuseColor.rgb = nPx.rgb * nPx.rgb * 2.3 * vTe;'
  ].join('\n');

  /* ---- les roches ---- */
  /*
   * nPl, pour une roche : x, y, z, forme + 16 × hasard ; cap, puis l’échelle de chaque axe (la maille est rangée à la taille 1). nRocF[forme] : couche de la matière, part de son dessin, clarté, finesse du dessin (multiplie les mètres).
   */
  var ROCHE_V = ['attribute uvec2 aBloc;', 'uniform vec4 nSeuilR;', 'uniform vec4 nRocF[ 12 ];', 'varying vec3 vP;', 'varying vec3 vNl;', 'varying vec4 vUv;', 'varying vec4 vSo;', 'varying vec4 vI;', 'varying vec2 vF;', G_TEINTE_U, 'GCOULEUR',
    G_LIRE.replace(/NPlante nPlante[\s\S]*?\n}\n/, ''), G_FONDU_V.replace(/uniform vec4 nSeuil\[ 3 \];/, ''), G_SOL, G_TEINTE].join('\n');
  var ROCHE_VM = [
    'int nNiv = int( aBloc.x >> 24 ), nId = int( aBloc.x & 16777215u ) * 2; ivec2 nU = ivec2( nId & 1023, nId >> 10 ); vec4 a = texelFetch( nPl, nU, 0 ), b = texelFetch( nPl, nU + ivec2( 1, 0 ), 0 );',
    'NSommet nS = nLire( int( aBloc.y ) * ' + PETIT * 3 + ' + int( position.x + 0.5 ) ); vec3 nO = a.xyz - uOeil; int nPq = int( a.w + 0.5 ), nFo = nPq & 15; float nHa = float( nPq >> 4 ) / 255.0;',
    'float nTa = max( b.y, max( b.z, b.w ) ), nD = length( nO ); { vec4 D = nSeuilR; D.xyz *= nTa; D.z = min( D.z, nSeuilR.w ); D.w = 1e9; vF = nPart( nD, D, nNiv ); }',
    'vP = nS.p * b.yzw; vNl = nS.n / b.yzw; vec2 cs = vec2( cos( b.x ), sin( b.x ) ); vec3 nL = nTourner( vP, cs ); vec3 objectNormal = nTourner( normalize( vNl ), cs );',
    'vec2 nG = a.xz + nL.xz, nPe; float nHs = nSol( nG, nPe ); vI = vec4( cs, float( nFo ), nHa ); vUv = vec4( nS.uv, a.y + nL.y - nHs, nTa ); vSo = vec4( nTeinteSol( nG ), nD );'
  ].join('\n');
  var ROCHE_F = ['uniform sampler2D nRoches;', 'uniform sampler2D uBruit;', 'uniform vec4 nRocF[ 12 ];', 'uniform vec4 nMouille;', 'varying vec3 vP;', 'varying vec3 vNl;', 'varying vec4 vUv;', 'varying vec4 vSo;', 'varying vec4 vI;', 'varying vec2 vF;',
    'float nCreux; float nEau;', G_FONDU_F, 'GMATIERE',
    'vec3 nPencher( const in vec3 n, const in int plan, const in vec2 s ) { return plan == 1 ? n + vec3( 0.0, s.y, - s.x ) : plan == 2 ? n + vec3( - s.x, s.y, 0.0 ) : vec3( n.x - s.x * n.y, n.y, n.z - s.y * n.y ); }'
  ].join('\n');
  var ROCHE_FC = [
    'vec3 q0 = dFdx( vP ), q1 = dFdy( vP ); vec2 s0 = dFdx( vUv.xy ), s1 = dFdy( vUv.xy ); if ( nDehors( vF ) ) discard;',
    'int nFo = int( vI.z + 0.5 ); vec4 nRf = nRocF[ nFo ], nAt = texture2D( nRoches, vUv.xy ); float dist = vSo.w;',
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
    'vec4 br = texture2D( uBruit, vP.xz * 0.11 + vI.w * 3.0 + vP.y * 0.07 );',
    'vec3 moy = uMatM[ ch ].rgb; float lm = qClarte( moy ), ls = qClarte( vSo.rgb ) + 1e-4;',
    /* une roche a la couleur du pays où elle affleure : la matière, un peu de la photo ; et chacune la sienne */
    'vec3 alb = mix( moy, vSo.rgb * clamp( ls, lm * 0.7, lm * 1.35 ) / ls, 0.35 ) * nRf.z; alb *= 0.84 + 0.32 * fract( vI.w * 7.13 ); alb = mix( alb, alb * vec3( 1.10, 1.0, 0.86 ), fract( vI.w * 3.7 ) * 0.6 );',
    'alb *= mix( vec3( 1.0 ), m.c, nRf.y );',
    /* dessus patiné de lichens, plus sombres ; coulures et creux gardent la terre */
    'float li = smoothstep( 0.52, 0.72, br.x + 0.18 * nl.y ) * smoothstep( - 0.2, 0.5, nl.y ) * ( nFo < 9 ? 1.0 : 0.25 ); alb *= mix( 1.0, 0.72, li * 0.7 ); alb = mix( alb, vec3( qClarte( alb ) ) * vec3( 1.02, 1.0, 0.90 ), li * 0.45 );',
    'nCreux = ( 0.35 + 0.65 * nAt.b ) * ( 0.45 + 0.55 * m.a );',
    /* le pied : la terre monte dans les creux, la pierre s’y enfonce sans trait */
    'float te = 1.0 - smoothstep( 0.01, 0.05 + 0.10 * vUv.w * 0.5 + 0.10 * br.y, vUv.z + ( m.h - 0.5 ) * 0.05 + ( nAt.a - 0.5 ) * 0.06 ); te = max( te, 0.55 * smoothstep( 0.80, 0.97, nl.y ) * smoothstep( 0.55, 0.75, br.z ) * ( 1.0 - nAt.a ) );',
    'alb = mix( alb, vSo.rgb * ( 0.80 + 0.35 * m.h ), te * 0.9 ); np = normalize( mix( np, vec3( 0.0, 1.0, 0.0 ), te * 0.6 ) );',
    'nCreux *= mix( 0.50, 1.0, smoothstep( - 0.02, 0.10 + 0.16 * vUv.w, vUv.z ) );',
    'nEau = clamp( nMouille.x * ( 0.7 + 0.6 * m.h ), 0.0, 1.0 ); alb *= 1.0 - 0.42 * nEau;',
    'diffuseColor.rgb = max( alb, vec3( 0.004 ) ); vec3 nMo = vec3( np.x * vI.x - np.z * vI.y, np.y, np.x * vI.y + np.z * vI.x );'
  ].join('\n');
  var ROCHE_FN = 'vec3 normal = normalize( mat3( viewMatrix ) * nMo ); vec3 nonPerturbedNormal = normal;';
  /* le soleil rasant s’accroche au grain ; mouillée, la pierre brille */
  var ROCHE_FL = ['#if NUM_DIR_LIGHTS > 0', '  reflectedLight.directDiffuse *= mix( 0.55, 1.0, smoothstep( 0.25, 0.75, nCreux ) );',
    '  { vec3 H = normalize( directLight.direction + geometryViewDir ); float nh = max( dot( normal, H ), 0.0 ), e = mix( 10.0, 90.0, nEau ); reflectedLight.directDiffuse += directLight.color * ( pow( nh, e ) * mix( 0.010, 0.16, nEau ) * max( dot( normal, directLight.direction ), 0.0 ) * nCreux ); }',
    '#endif', '  irradiance *= nCreux;', '#include <lights_fragment_end>'].join('\n');
  var OMBRE_R = ['attribute uvec2 aBloc;', 'uniform vec4 uCarre;', G_LIRE.replace(/NPlante nPlante[\s\S]*?\n}\n/, ''),
    'void main() {',
    '  int k = int( aBloc.x & 16777215u ) * 2; ivec2 u = ivec2( k & 1023, k >> 10 ); vec4 a = texelFetch( nPl, u, 0 ), b = texelFetch( nPl, u + ivec2( 1, 0 ), 0 ); NSommet s = nLire( int( aBloc.y ) * ' + PETIT * 3 + ' + int( position.x + 0.5 ) );',
    '  vec3 p = a.xyz + nTourner( s.p * b.yzw, vec2( cos( b.x ), sin( b.x ) ) ); gl_Position = projectionMatrix * ( viewMatrix * vec4( p.x + uCarre.x, p.y, p.z + uCarre.y, 1.0 ) );',
    '}'].join('\n');

  /* ---- les obstacles des missions : de vrais volumes, taillés ici, dans la pierre et le bois du sol ---- */
  /*
   * aMat : place dans la matière (m ; le long du fil d’abord, pour le bois), couche, hasard ; couche −1 : écorce (les tours, puis la longueur), −2 : bois dont le décor n’a pas la photo, dessiné ici.
   * aInfo : clarté, ciel vu, bout de bois (distance au cœur), et ce que la face regarde vers le haut.
   */
  var OBJET_V = ['attribute vec4 aMat;', 'attribute vec4 aInfo;', 'varying vec4 vMat;', 'varying vec4 vSo;', 'varying vec4 vInfo;', G_TEINTE_U, 'GCOULEUR', G_SOL, G_TEINTE].join('\n');
  var OBJET_VM = [
    'vec3 objectNormal = normal; vec3 nW = position - uOeil; vec2 nPe; vMat = aMat; vInfo = aInfo;',
    'vSo = vec4( nTeinteSol( position.xz ), position.y - nSol( position.xz, nPe ) );'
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
    '}',
    'alb *= vInfo.x; float te = 1.0 - smoothstep( 0.0, 0.05 + 0.05 * m.h + 0.16 * br.x, vSo.w ); alb = mix( alb, vSo.rgb * 0.9, te * 0.75 ); nCreux = vInfo.y * ( 0.45 + 0.55 * m.a ) * mix( 0.45, 1.0, smoothstep( - 0.02, 0.22, vSo.w ) );',
    'nEau = nMouille.x; alb *= 1.0 - 0.42 * nEau; diffuseColor.rgb = max( alb, vec3( 0.004 ) );'
  ].join('\n');
  var OBJET_FN = [
    'vec3 normal = normalize( vNormal ); { float dt = sign( s0.x * s1.y - s0.y * s1.x ); vec3 T = normalize( q0 * s1.y - q1 * s0.y + 1e-7 ) * dt, B = normalize( q1 * s0.x - q0 * s1.x + 1e-7 ) * dt; normal = normalize( normal - T * m.s.x - B * m.s.y ); }',
    'vec3 nonPerturbedNormal = normal;'].join('\n');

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
  /*
   * Des mailles aux textures. liste : [{niveaux: [trois mailles]}]. Rend so (sommets, 4 × u32), ix (numéros de sommets, par paquets entiers de 24 triangles, complétés par
   * des triangles sans surface), table[(maille × 3 + niveau) × 3] = premier paquet, nombre de gros (4 petits d’affilée), nombre de petits.
   */
  function ranger(liste) {
    var table = new Int32Array(liste.length * 9), q, k, i, M, n, nv = 0, t = 0, v = 0, so, ix, c;
    for (q = 0; q < liste.length; q++) for (k = 0; k < 3; k++) { M = liste[q].niveaux[k]; nv += M.n; t += Math.ceil(M.ix.length / (PETIT * 3)) * PETIT * 3; }
    so = new Uint32Array(512 * Math.ceil(nv / 512) * 4); ix = new Uint32Array(1024 * Math.ceil(t / 1024)); t = 0;
    function court(x) { return Math.round(borne((x + ETENDUE / 2) / ETENDUE, 0, 1) * 65535); }
    for (q = 0; q < liste.length; q++) for (k = 0; k < 3; k++) {
      M = liste[q].niveaux[k];
      for (i = 0; i < M.n; i++) {
        c = (v + i) * 4; so[c] = (court(M.pos[i * 3]) | court(M.pos[i * 3 + 1]) << 16) >>> 0; so[c + 1] = (court(M.pos[i * 3 + 2]) | M.nor[i * 2] << 16 | M.nor[i * 2 + 1] << 24) >>> 0;
        so[c + 2] = (M.uv[i * 2] | M.uv[i * 2 + 1] << 16) >>> 0; so[c + 3] = M.vie[i * 2] | M.vie[i * 2 + 1] << 8;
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
   * Un niveau plus léger, tiré du plus fin : n rameaux pris de loin en loin parmi les siens, agrandis pour couvrir autant, et le bois du niveau grossier. Les feuilles y gardent presque leur vraie
   * taille ; les plaques toutes faites du paquet, vues à vingt mètres, montrent des feuilles larges comme la main.
   */
  function tailler(fin, gros, but, plein) {
    var F = fin.L.filter(function (m) { return !m.ecorce && m.s.length <= 5; }), B = gros.L.filter(function (m) { return m.ecorce; }), nb = 0, n, k, q, pris = [], M, v = 0, t = 0, A = fin.M, G0 = gros.M, s;
    B.forEach(function (m) { nb += m.ix.length / 3; }); n = Math.min(F.length, (Math.ceil((but + nb) / PETIT) * PETIT - nb) >> 1);
    for (k = 0, q = 0; k < F.length; k++) { if (Math.floor((k + 1) * n / F.length) > q) { q++; pris.push(F[k]); } }
    n = pris.length; s = plein * Math.sqrt(F.length / n); q = n * 4; B.forEach(function (m) { q += m.s.length; });
    M = { n: q, pos: new Float32Array(q * 3), nor: new Uint8Array(q * 2), uv: new Uint16Array(q * 2), vie: new Uint8Array(q * 2), ix: new Uint16Array((n * 2 + nb) * 3) };
    function copier(S, i) { var c; for (c = 0; c < 3; c++) M.pos[v * 3 + c] = S.pos[i * 3 + c]; for (c = 0; c < 2; c++) { M.nor[v * 2 + c] = S.nor[i * 2 + c]; M.uv[v * 2 + c] = S.uv[i * 2 + c]; M.vie[v * 2 + c] = S.vie[i * 2 + c]; } return v++; }
    B.forEach(function (m) { var d = v, ou = {}; m.s.forEach(function (i, j) { ou[i] = d + j; copier(G0, i); }); m.ix.forEach(function (i) { M.ix[t++] = ou[i]; }); });
    pris.forEach(function (m) {
      var c = [], i, j, a, p = [0, 0, 0], l, d = 0, u, w = v, E = {}, compte = {};
      if (m.s.length === 5) {                                  // un rameau bombé : quatre triangles autour d’un sommet, dont on ne garde que le tour
        m.ix.forEach(function (x) { compte[x] = (compte[x] || 0) + 1; }); for (i = 0; i < 5; i++) if (compte[m.s[i]] === 4) a = m.s[i];
        for (i = 0; i < m.ix.length; i += 3) { j = m.ix[i] === a ? 0 : m.ix[i + 1] === a ? 1 : 2; E[m.ix[i + (j + 1) % 3]] = m.ix[i + (j + 2) % 3]; }
        for (i = 0, j = +Object.keys(E)[0]; i < 4 && j === j; i++) { c.push(j); j = +E[j]; }
      }
      if (c.length !== 4) c = m.s.slice(0, 4);
      for (i = 0; i < 4; i++) for (j = 0; j < 3; j++) p[j] += A.pos[c[i] * 3 + j] / 4;
      for (i = 0; i < 4; i++) { for (j = 0, l = 0; j < 3; j++) { u = A.pos[c[i] * 3 + j] - p[j]; l += u * u; } d = Math.max(d, Math.sqrt(l)); }
      /* on l’agrandit vers l’intérieur : le bord de l’arbre ne bouge pas */
      l = Math.sqrt(p[0] * p[0] + p[2] * p[2]) || 1; p[0] += p[0] / l * d * 0.45; p[2] += p[2] / l * d * 0.45;
      for (i = 0; i < 4; i++) { copier(A, c[i]); for (j = 0; j < 3; j++) M.pos[(w + i) * 3 + j] = p[j] + (A.pos[c[i] * 3 + j] - p[j]) * s; }
      if (m.s.length === 5) { M.ix[t++] = w; M.ix[t++] = w + 1; M.ix[t++] = w + 2; M.ix[t++] = w; M.ix[t++] = w + 2; M.ix[t++] = w + 3; }
      else for (i = 0; i < 6; i++) M.ix[t++] = w + c.indexOf(m.ix[i]);
    });
    return M;
  }

  /*
   * Les réductions d’une image de feuillage : la couleur ne se mêle pas au vide, et chaque carreau garde à chaque taille la même part de feuilles (sans cela, un rameau dense devient
   * une plaque, un rameau fin s’efface). d : RGBA, alpha = plancher + (1 − plancher) × opacité ; carreaux : [[x, y, l, h]…]. Rend {etape() → vrai tant qu’il en reste, niveaux} : une réduction par appel.
   */
  function reduire(d, w, h, carreaux, plancher) {
    var S0 = 255 * plancher, S1 = 255 - S0, L = [{ data: d, width: w, height: h }], src = new Float32Array(w * h), ref, W0 = w, i, T = 1024, histo = new Float64Array(T + 1);
    for (i = 0; i < w * h; i++) src[i] = Math.max(0, d[i * 4 + 3] - S0) / S1;
    ref = carreaux.map(function (r) { var x, y, q = 0; for (y = r[1]; y < r[1] + r[3]; y++) for (x = r[0]; x < r[0] + r[2]; x++) if (src[y * w + x] > 0.5) q++; return q / (r[2] * r[3]); });
    function etape() {
      var w2 = Math.max(1, w >> 1), h2 = Math.max(1, h >> 1), D = new Uint8Array(w2 * h2 * 4), a2 = new Float32Array(w2 * h2), g2, X = w > 1 ? 1 : 0, Y = h > 1 ? w : 0, fx = w > 1 ? 2 : 1, fy = h > 1 ? 2 : 1, x, y, p, q, a, b, c, e, s, k, ech = w2 / W0, j;
      for (y = 0; y < h2; y++) for (x = 0, q = y * w2, p = y * fy * w; x < w2; x++, q++, p += fx) {
        a = src[p]; b = src[p + X]; c = src[p + Y]; e = src[p + X + Y]; a2[q] = (a + b + c + e) / 4; a += 0.08; b += 0.08; c += 0.08; e += 0.08; s = 1 / (a + b + c + e);
        for (k = 0; k < 3; k++) D[q * 4 + k] = (d[p * 4 + k] * a + d[(p + X) * 4 + k] * b + d[(p + Y) * 4 + k] * c + d[(p + X + Y) * 4 + k] * e) * s + 0.5;
      }
      g2 = new Float32Array(w2 * h2).fill(1);
      if (ech > 1 / 64) for (j = 0; j < carreaux.length; j++) if (ref[j] <= 0.99) {
        var r = carreaux[j], x0 = Math.floor(r[0] * ech), y0 = Math.floor(r[1] * ech), x1 = Math.ceil((r[0] + r[2]) * ech), y1 = Math.ceil((r[1] + r[3]) * ech), lo = 0.5, hi = 4, g = 1, it, n = 0, m, v;
        /* la répartition des opacités du carreau suffit pour chercher le gain */
        histo.fill(0); for (y = y0; y < y1; y++) for (x = x0; x < x1; x++) { histo[(a2[y * w2 + x] * T + 0.5) | 0]++; n++; }
        for (it = 0; it < 10; it++) { g = (lo + hi) / 2; m = 0; for (k = 1; k <= T; k++) if (histo[k]) { v = (k / T * g - 0.5) * 2.2 + 0.5; m += histo[k] * (v < 0 ? 0 : v > 1 ? 1 : v); } if (m / n > ref[j]) hi = g; else lo = g; }
        for (y = y0; y < y1; y++) for (x = x0; x < x1; x++) g2[y * w2 + x] = g;
      }
      for (q = 0; q < w2 * h2; q++) { v = a2[q] * g2[q]; D[q * 4 + 3] = S0 + S1 * (v > 1 ? 1 : v) + 0.5; }
      L.push({ data: D, width: w2, height: h2 }); src = a2; d = D; w = w2; h = h2;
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
    var U = MQ.uniformes, X0 = S.x0, Z0 = S.z0, COTE = S.cote, NC = Math.round(COTE / CARREAU), mort = false, jetables = [], mo = 0;
    var att = gl.getContextAttributes ? gl.getContextAttributes() : null, LISSE = !!(att && att.antialias);
    var V2 = THREE.Vector2, V4 = THREE.Vector4;
    function garder(x) { jetables.push(x); return x; }
    function verifie() { if (mort) throw new Error('quad-nature : arrêtée pendant sa préparation'); }

    /* ---------------------------------------------------------------- textures */
    function texture(d, l, h, format, type, interne, octets) {
      var t = garder(new THREE.DataTexture(d, l, h, format, type)); if (interne) t.internalFormat = interne;
      t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = false; t.unpackAlignment = 1; t.needsUpdate = true; mo += l * h * octets / 1048576;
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
      nVent: { value: new V4(0, -1, 0, 0) }, nForce: { value: new V2(0.1, 0) }, nSeuil: { value: [new V4(), new V4(), new V4()] }, nSeuilR: { value: new V4() },
      nTrace: { value: null }, nTraceU: { value: new V4(0, 0, 15, 0) }, nMasque: { value: null }, nPl: { value: null }, nMouille: { value: new V4() }, nInstant: { value: 0 },
      nGazon: { value: new V4(Q.pres, Q.gazon, 0.3, 0.45) }, nPousse: { value: GAZON.map(function (g, i) { return new V2(g, TAILLE_G[i]); }) }, nEspece: { value: [] }, nTouffes: { value: null }
    };
    var uP = { nIx: { value: null }, nSo: { value: null }, nImg: { value: null }, nRel: { value: null }, nEcorce: { value: new V4() } }, uR = { nIx: { value: null }, nSo: { value: null }, nRoches: { value: null }, nRocF: { value: [] } }, uI = { nPortC: { value: null }, nPortN: { value: null }, nCase: { value: [] } };
    function joindre() { var r = {}, i, k; for (i = 0; i < arguments.length; i++) for (k in arguments[i]) r[k] = arguments[i][k]; return r; }
    function communs(noms) { var r = {}; noms.forEach(function (n) { r[n] = U[n]; }); return r; }

    /* ---------------------------------------------------------------- matières : Lambert, plus nos morceaux, plus la lumière du décor */
    var G = MQ.glsl, D_COUL = G.couleur, D_MAT = (MQ.matieres && MQ.matieres.glsl) || '';
    function matiere(nom, x) {
      var m = garder(new THREE.MeshLambertMaterial({ color: 0xffffff, side: x.recto ? THREE.FrontSide : THREE.DoubleSide })), def = {}, k;
      m.name = 'nature-' + nom; if (LISSE && x.feuille) { m.alphaToCoverage = true; def.N_LISSE = 1; } if (ECO) def.N_ECO = 1; for (k in x.def) def[k] = x.def[k]; m.defines = def;
      m.onBeforeCompile = function (s) {
        for (var k in x.u) s.uniforms[k] = x.u[k];
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + x.v.replace('GCOULEUR', D_COUL)).replace('#include <beginnormal_vertex>', x.vm)
          .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = mat3( viewMatrix ) * objectNormal;').replace('#include <begin_vertex>', x.pos).replace('#include <project_vertex>', POSER_V.replace(/if \( vF[^\n]*$/, x.fondu ? '$&' : ''))
          .replace('#include <worldpos_vertex>', MONDE_V).replace('#include <fog_vertex>', x.vf || '#include <fog_vertex>');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + x.f.replace('GMATIERE', D_MAT)).replace('#include <map_fragment>', x.fc).replace('#include <normal_fragment_begin>', x.fn)
          .replace('#include <lights_fragment_end>', x.fl).replace('#include <opaque_fragment>', x.sortie || '#include <opaque_fragment>');
      };
      m.customProgramCacheKey = function () { return 'quad-nature|' + nom + '|' + (MQ.matieres ? MQ.matieres.couches : 0) + '|' + JSON.stringify(def); };
      return habiller(m, { sommet: true });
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
      groupe.add(m);
      return { mesh: m, geo: g, attr: a, T: T, cap: cap, n: 0, tri: num.count / 3, r: { start: 0, count: 0 }, taille: taille };
    }
    function eteindre() { this.layers.mask = 0; }
    /* n’envoie que ce qui sert */
    function publier(s) {
      s.geo.instanceCount = s.n; s.mesh.visible = s.n > 0; if (!s.n) return;
      s.r.start = 0; s.r.count = s.n * s.taille; if (!s.attr.updateRanges.length) s.attr.updateRanges.push(s.r); s.attr.needsUpdate = true;
    }

    var groupe = new THREE.Group(); groupe.name = 'nature'; groupe.matrixAutoUpdate = false;

    /* ================================================================ les plantes, telles qu’elles sont gardées */
    /* P : ce que lit la carte graphique (8 nombres par plante ou par roche) ; cle, gen, vari : ce que relit le tri */
    var NP = Q.pages, P = new Float32Array(NP * PAGE * 8), cle = new Float32Array(NP * PAGE), gen = new Uint8Array(NP * PAGE), vari = new Uint8Array(NP * PAGE), libres = new Int16Array(NP), nLibres = 0, tPl;
    var NG = GRILLE * GRILLE, PC = 14;                         // au plus 14 pages par carreau
    var qui = new Int32Array(NG).fill(-1), etat = new Uint8Array(NG), cA = new Int16Array(NG), cB = new Int16Array(NG), cP = new Int16Array(NG * PC), cN = new Uint8Array(NG), cY = new Float32Array(NG), cR = new Float32Array(NG), cMa = new Float32Array(NG), cMb = new Float32Array(NG), cH = new Float32Array(NG), cSol = new Float32Array(NG), cC = new Float32Array(NG);
    var rqui = new Int32Array(256).fill(-1), rN = new Int16Array(256), rP = new Int16Array(256 * 8), rNp = new Uint8Array(256), rY = new Float32Array(256), rR = new Float32Array(256), rM = new Float32Array(256);
    var table, tableR, varis = [], parE = [], rocs = [], parN = [], perdues = 0;
    for (nLibres = 0; nLibres < NP; nLibres++) libres[nLibres] = NP - 1 - nLibres;
    function prendre() { if (nLibres > 0) return libres[--nLibres]; perdues++; return -1; }
    function rendre(p) { libres[nLibres++] = p; }
    function envoyerPage(p) {
      renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(tPl).__webglTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, (p & 15) * 64, p >> 4, 64, 1, gl.RGBA, gl.FLOAT, P, p * PAGE * 8); renderer.state.unbindTexture();
    }

    /* la variante la plus proche par la taille ; à tailles voisines, le hasard choisit */
    function choisir(e, h, x, z) {
      var L = parE[e], m = 1e9, r = L[0], k, d;
      for (k = 0; k < L.length; k++) { d = Math.abs(Math.log(h / varis[L[k]].h)) + 0.55 * hasard(x, z, 5 + k); if (d < m) { m = d; r = L[k]; } }
      return r;
    }
    function teinter(t, a, b) {
      var l = 0.84 + 0.30 * a, c = (b - 0.5) * 0.17;
      return (borne(Math.round(t[0] * l * (1 + c) * 127.5), 0, 255)) + 256 * borne(Math.round(t[1] * l * 127.5), 0, 255) + 65536 * borne(Math.round(t[2] * l * (1 - 1.4 * c) * 127.5), 0, 255);
    }
    /* e : essence ; x, z depuis le coin ; r : houppier voulu, 0 s’il n’est pas connu */
    function ecrire(id, e, x, y, z, h, r, cap, a) {
      var v = choisir(e, h, x, z), V = varis[v], l = r > 0 ? borne(r / (V.r * h / V.h), 0.8, 1.2) * h : h, i = id * 8, g = e <= 7 ? 0 : e === 12 ? 2 : 1;
      P[i] = x; P[i + 1] = y; P[i + 2] = z; P[i + 3] = h; P[i + 4] = l * Math.cos(cap); P[i + 5] = l * Math.sin(cap); P[i + 6] = teinter(V.teinte, a, hasard(x, z, 3)); P[i + 7] = v + 64 * g;
      cle[id] = Math.sqrt(h); gen[id] = g; vari[id] = v;
      return V.rayon * l;
    }

    /* ---------------------------------------------------------------- un carreau de 32 m entre en scène, ou en sort */
    var liste = [], VIDE = [], rang = 0, feuille = -1, bas = 0, haut = 0, ray = 0;
    /* une place de plus dans le carreau s ; −1 s’il n’y en a plus */
    function place(s) { if (rang % PAGE === 0) { if (cN[s] >= PC || (feuille = prendre()) < 0) return -1; cP[s * PC + cN[s]++] = feuille; } return feuille * PAGE + (rang++) % PAGE; }
    function borner(y, h, r) { if (y < bas) bas = y; if (y + h > haut) haut = y + h; if (r > ray) ray = r; }
    function oublier(s) { var k; for (k = 0; k < cN[s]; k++) rendre(cP[s * PC + k]); cN[s] = 0; cA[s] = cB[s] = 0; qui[s] = -1; etat[s] = 0; }
    /* ne garde que les arbres */
    function alleger(s) { var k = Math.ceil(cA[s] / PAGE), i; for (i = k; i < cN[s]; i++) rendre(cP[s * PC + i]); cN[s] = k; cB[s] = 0; etat[s] = 1; }
    /* rien ne sort du cœur d’un gros bloc */
    function dansRoche(L, x, z) { var k, r, d, t; for (k = 0; k < L.length; k++) { r = L[k]; t = 0.38 * Math.min(r.a, r.c); if (t < 0.3) continue; d = x - r.x; if (d > t || d < -t) continue; d = d * d + (z - r.z) * (z - r.z); if (d < t * t) return true; } return false; }
    function remplir(ci, cj, s, besoin) {
      var L, i, k, id, x, z, h, e, x0 = ci * CARREAU, z0 = cj * CARREAU, ma = 0, mb = 0, y, r, passe, m, R0, sol = 1e9, cime = 0, y0 = 1e9, y1 = -1e9;
      if (qui[s] >= 0) oublier(s);
      qui[s] = cj * 128 + ci; etat[s] = besoin; cA[s] = cB[s] = 0; rang = 0; bas = 1e9; haut = -1e9; ray = 0;
      if (besoin === 1) {
        m = S.troncs(x0 + 16 + X0, z0 + 16 + Z0, 22.7, liste);
        for (i = 0; i < m; i++) {
          L = liste[i]; x = L.x - X0; z = L.z - Z0; e = L.essence; if (x < x0 || z < z0 || x >= x0 + CARREAU || z >= z0 + CARREAU || e < 1 || e > 7 || !parE[e]) continue;
          h = L.h; y = S.base(L.x, L.z) - 0.05; id = place(s); if (id < 0) break;
          r = ecrire(id, e, x, y, z, h, 0, 6.2832 * hasard(x, z, 1), hasard(x, z, 2)); borner(y, h, r); if (cle[id] > ma) ma = cle[id]; cA[s]++; cime += y + 0.6 * h; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      } else {
        L = S.plantesDe(ci, cj); R0 = S.rochesDe(ci, cj) || VIDE;
        for (passe = 0; L && passe < 2; passe++) {             // les arbres d’abord, dans leurs propres pages
          if (passe) rang = 0;
          for (i = 0; i < L.n; i++) {
            e = L.essence[i]; if (e < 1 || e > 13 || !parE[e] || (e <= 7) !== (passe === 0)) continue;
            x = L.x[i] - X0; z = L.z[i] - Z0; h = L.h[i]; y = L.y[i]; if (R0.length && dansRoche(R0, L.x[i], L.z[i])) continue; id = place(s); if (id < 0) break;
            r = ecrire(id, e, x, y, z, h, L.r[i], passe ? L.cap[i] * RAD : 6.2832 * hasard(x, z, 1), passe ? L.teinte[i] : hasard(x, z, 2)); borner(y, h, r);
            if (passe) { cB[s]++; if (cle[id] > mb) mb = cle[id]; } else { cA[s]++; if (cle[id] > ma) ma = cle[id]; cime += y + 0.6 * h; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          }
        }
      }
      for (k = 0; k < 9; k++) { r = S.base(x0 + X0 + 0.5 + 15.5 * (k % 3), z0 + Z0 + 0.5 + 15.5 * ((k / 3) | 0)); if (r < sol) sol = r; }
      if (haut < bas) bas = haut = sol;
      cH[s] = haut; cSol[s] = sol - 0.5; cC[s] = cA[s] ? cime / cA[s] - 0.35 * (y1 - y0) : -1e9;
      cY[s] = (bas + haut) / 2; cR[s] = Math.sqrt(512 + (haut - bas) * (haut - bas) / 4) + ray; cMa[s] = ma; cMb[s] = mb;
      for (k = 0; k < cN[s]; k++) envoyerPage(cP[s * PC + k]);
    }
    /* une roche prend la forme que le sol lui a donnée, ou la plus ressemblante de son pays */
    function ecrireRoche(id, r) {
      var f = r.forme, q, x = r.x - X0, z = r.z - Z0, i = id * 8, h = hasard(x, z, 4), a = r.a, b = r.b, c = r.c, m;
      if (!(f >= 0 && f < rocs.length)) { m = parN[r.nature] || parN[S.carte && S.carte.roche] || parN[0]; f = m[Math.floor(h * 0.999 * m.length)]; }
      q = rocs[f]; P[i] = x; P[i + 1] = r.y; P[i + 2] = z; P[i + 3] = f + 16 * Math.floor(hasard(x, z, 6) * 255.9);
      P[i + 4] = r.cap * RAD; P[i + 5] = a / q.a * q.ref; P[i + 6] = b / q.b * q.ref; P[i + 7] = c / q.c * q.ref; vari[id] = f; gen[id] = 9; m = Math.max(P[i + 5], P[i + 6], P[i + 7]); cle[id] = m;
      return m;
    }
    function oublierR(s) { var k; for (k = 0; k < rNp[s]; k++) rendre(rP[s * 8 + k]); rNp[s] = 0; rN[s] = 0; rqui[s] = -1; }
    function remplirR(ci, cj, s) {
      var L = S.rochesDe(ci, cj) || VIDE, i, k, page = -1, n = 0, m = 0, t; bas = 1e9; haut = -1e9;
      if (rqui[s] >= 0) oublierR(s); rqui[s] = cj * 128 + ci;
      for (i = 0; i < L.length; i++) {
        if (L[i].genre !== 'forme' && L[i].genre !== 'dome') continue;
        if (n % PAGE === 0) { if (rNp[s] >= 8 || (page = prendre()) < 0) break; rP[s * 8 + rNp[s]++] = page; }
        t = ecrireRoche(page * PAGE + n % PAGE, L[i]); n++; if (t > m) m = t; if (L[i].y < bas) bas = L[i].y; if (L[i].y > haut) haut = L[i].y;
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
      for (s = 0; s < NG; s++) if (qui[s] >= 0) { a = (qui[s] & 127) - ci; b = (qui[s] >> 7) - cj; d = Math.sqrt(a * a + b * b) * CARREAU; if (d > RA + 40) oublier(s); else if (etat[s] === 2 && d > RB + 40) alleger(s); }
      for (s = 0; s < 256; s++) if (rqui[s] >= 0) { a = (rqui[s] & 127) - ci; b = (rqui[s] >> 7) - cj; if (Math.sqrt(a * a + b * b) * CARREAU > RR + 40) oublierR(s); }
    }
    function charger(fin, jusque) {
      var k, ci, cj, s, b, n = 0;
      while (curseur < nOff && offD[curseur] <= jusque) {
        k = curseur; ci = cc + offI[k]; cj = cd + offJ[k];
        if (ci >= 0 && cj >= 0 && ci < NC && cj < NC) {
          b = offD[k] <= RB ? 2 : 1; s = (cj & 63) << 6 | (ci & 63);
          if (qui[s] !== cj * 128 + ci || etat[s] < b) {
            if (n && maintenant() >= fin) return n;
            if (b === 2 && S.preparer && !S.preparer(ci, cj, Math.max(0.1, fin - maintenant()))) return n + 1;
            remplir(ci, cj, s, b); n++;
          }
          s = (cj & 15) << 4 | (ci & 15);
          if (offD[k] <= RR && rqui[s] !== cj * 128 + ci) { if (n && maintenant() >= fin) return n; remplirR(ci, cj, s); n++; }
        }
        curseur++;
      }
      return n;
    }

    /* ================================================================ les portraits, faits une fois par la carte graphique */
    var rtPC = null, rtPN = null;
    /* place chaque variante (deux rangées de quatre directions) dans l’image, à la plus grande taille qui tienne */
    function placer() {
      var L = [], v, V, e = Q.tuile, essai, l, h, x, y, haut, k, A = Q.atlas, ok;
      for (v = 0; v < varis.length; v++) if (varis[v].essence !== 12) L.push(varis[v]);
      for (essai = 0; essai < 60; essai++) {
        L.forEach(function (q) { q.ph = Math.max(16, 2 * Math.round((q.essence <= 7 ? e : q.essence === 13 ? e * 0.7 : e * 0.56) / 2)); q.pl = 2 * Math.ceil(q.ph * (2 * q.rayon) / (q.top - q.bas) / 2 + 1); });
        L.sort(function (a, b) { return b.ph - a.ph || b.pl - a.pl; });
        x = y = haut = 0; ok = true;
        for (v = 0; v < L.length && ok; v++) { V = L[v]; l = V.pl * 4; h = V.ph; for (k = 0; k < 2; k++) { if (x + l > A[0]) { x = 0; y += haut; haut = 0; } if (y + h > A[1]) { ok = false; break; } V['x' + k] = x; V['y' + k] = y; x += l; if (h > haut) haut = h; } }
        if (ok) return L; e *= 0.965;
      }
      return [];
    }
    function portraits() {
      var L = placer(), A = Q.atlas, lm = 0, hm = 0, sc = new THREE.Scene(), cam = new THREE.Camera(), bande, plein, mPose, mTirage, dir, gP, gT, pose, tir, i = 0, suiteT = Promise.resolve();
      for (i = 0; i < 84; i++) uI.nCase.value.push(new V4());
      L.forEach(function (V) {
        var c = uI.nCase.value, v = V.rang * 3; lm = Math.max(lm, V.pl); hm = Math.max(hm, V.ph);
        c[v].set(V.x0 / A[0], V.y0 / A[1], V.x1 / A[0], V.y1 / A[1]); c[v + 1].set(V.pl / A[0], V.ph / A[1], V.rayon, V.bas); c[v + 2].set(V.top, V.essence === 13 ? 0 : 1, 0, 0);
      });
      function cible(l, h, plus) { var p = { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false, stencilBuffer: false }, k; for (k in plus) p[k] = plus[k]; return new THREE.WebGLRenderTarget(l, h, p); }
      bande = cible(lm * 16, hm * 4, { depthBuffer: true, generateMipmaps: true }); rtPC = garder(cible(A[0], A[1])); rtPN = garder(cible(A[0] / 2, A[1] / 2));
      mo += A[0] * A[1] * 4 * 1.3333 * 1.25 / 1048576;
      /* tous les morceaux de la plante la plus lourde, dans quatre directions */
      gP = new THREE.InstancedBufferGeometry(); gP.setAttribute('position', numP); dir = new THREE.InstancedBufferAttribute(new Uint32Array(4 * 140 * 2), 2); gP.setAttribute('aBloc', dir);
      mPose = new THREE.ShaderMaterial({ uniforms: joindre(uP, { nPose: { value: new V4() }, nPose2: { value: new V4() }, nQuoi: { value: 0 } }), vertexShader: POSE_V, fragmentShader: POSE_F, side: THREE.DoubleSide });
      gT = new THREE.BufferGeometry(); gT.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      mTirage = new THREE.ShaderMaterial({ uniforms: { nBande: { value: bande.texture }, nOu: { value: new V4() } }, vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: TIRAGE_F, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
      pose = new THREE.Mesh(gP, mPose); tir = new THREE.Mesh(gT, mTirage); pose.frustumCulled = tir.frustumCulled = false; sc.add(pose); sc.add(tir); plein = new THREE.Color();
      function un(V, k, quoi) {
        var n = 0, t = V.rang * 9, q, j, nb = table[t + 1] * 4 + table[t + 2], rt = renderer.getRenderTarget(), ac = renderer.autoClear, al = renderer.getClearAlpha(), but = quoi ? rtPN : rtPC, e = quoi ? 2 : 1;
        for (j = 0; j < 4; j++) for (q = 0; q < nb; q++) { dir.array[n * 2] = j; dir.array[n * 2 + 1] = table[t] + q; n++; }
        dir.needsUpdate = true; gP.instanceCount = n; renderer.getClearColor(plein); renderer.autoClear = false;
        mPose.uniforms.nPose.value.set(V.rayon, V.bas, V.top, k * 4); mPose.uniforms.nPose2.value.set(V.pl * 4 / bande.width, V.ph * 4 / bande.height, 0, 0); mPose.uniforms.nQuoi.value = quoi;
        pose.visible = true; tir.visible = false; renderer.setRenderTarget(bande); if (quoi) renderer.setClearColor(0x808099, 0.4); else renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false); renderer.render(sc, cam);
        pose.visible = false; tir.visible = true; mTirage.uniforms.nOu.value.set(V['x' + k] / e, V['y' + k] / e, quoi ? 3 : 2, quoi);
        but.viewport.set(V['x' + k] / e, V['y' + k] / e, V.pl * 4 / e, V.ph / e); but.scissor.copy(but.viewport); but.scissorTest = true; renderer.setRenderTarget(but); renderer.render(sc, cam);
        renderer.setRenderTarget(rt); renderer.setClearColor(plein, al); renderer.autoClear = ac;
      }
      L.forEach(function (V, q) {
        suiteT = suiteT.then(function () { verifie(); un(V, 0, 0); un(V, 1, 0); un(V, 0, 1); un(V, 1, 1); progres(0.45 + 0.25 * q / L.length, 'Les arbres, vus de loin…'); return souffler(); });
      });
      function finir() { bande.dispose(); mPose.dispose(); mTirage.dispose(); gT.dispose(); gP.dispose(); }
      return suiteT.then(function () {
        [rtPC, rtPN].forEach(function (rt) {
          rt.scissorTest = false; rt.viewport.set(0, 0, rt.width, rt.height); rt.scissor.set(0, 0, rt.width, rt.height);
          renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(rt.texture).__webglTexture); gl.generateMipmap(gl.TEXTURE_2D); renderer.state.unbindTexture();
        });
        uI.nPortC.value = rtPC.texture; uI.nPortN.value = rtPN.texture; finir();
      }, function (e) { finir(); throw e; });
    }

    /* ================================================================ les touffes d’herbe : huit dessins, brin par brin */
    /* par espèce : largeur, hauteur (m), souplesse, part de sa propre couleur (le reste vient de la photo), couleur */
    var ESPECES = [
      [0.36, 0.15, 0.45, 0.45, 0.070, 0.112, 0.030], [0.38, 0.12, 0.40, 0.40, 0.086, 0.122, 0.036], [0.40, 0.21, 0.60, 0.50, 0.235, 0.185, 0.092], [0.40, 0.26, 0.65, 0.50, 0.205, 0.172, 0.084],
      [0.38, 0.44, 0.90, 0.55, 0.250, 0.200, 0.108], [0.36, 0.52, 0.95, 0.55, 0.225, 0.186, 0.098], [0.24, 0.095, 0.20, 0.50, 0.074, 0.112, 0.034], [0.32, 0.34, 0.75, 0.60, 0.170, 0.142, 0.080]
    ];
    function touffes() {
      var c = document.createElement('canvas'), T = ECO ? 128 : 256, g, a = GG.sim.outils.hasard(4271), i, k, n, d, t, x, py, L = T * 4, H = T * 2, tr, C = [], P0 = [];
      c.width = L; c.height = H; g = c.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, L, H);
      function gris(t, r, b) { return 'rgb(' + Math.round(borne(t * r, 0, 255)) + ',' + Math.round(borne(t, 0, 255)) + ',' + Math.round(borne(t * b, 0, 255)) + ')'; }
      /* un brin : un ruban qui s’affine et retombe, sombre au pied, clair au bout ; une moitié plus claire que l’autre, comme une feuille pliée */
      function brin(ox, oy, haut, penche, tombe, large, ton, epi, forme) {
        var N = 10, p = [], j, s, px, py, lx, ly, q, cote, w, r = 0.97 + 0.08 * a(), b = 0.80 + 0.14 * a(), de;
        for (j = 0; j <= N; j++) { s = j / N; px = penche * s * haut + tombe * s * s * s * haut; py = haut * s * (1 - 0.30 * Math.abs(tombe) * s * s); p.push([ox + px, oy - py]); }
        for (cote = 0; cote < 2; cote++) {
          g.beginPath();
          for (j = 0; j <= N; j++) {
            q = p[Math.min(N, j + 1)]; w = p[Math.max(0, j - 1)]; lx = -(q[1] - w[1]); ly = q[0] - w[0]; s = Math.sqrt(lx * lx + ly * ly) || 1;
            s = large * (cote ? 0.5 : -0.5) * (forme ? Math.sin(Math.PI * Math.pow(j / N, 0.75) * 0.97 + 0.06) : Math.pow(1 - Math.pow(j / N, 1.7), 0.8)) / s; if (j) g.lineTo(p[j][0] + lx * s, p[j][1] + ly * s); else g.moveTo(p[j][0] + lx * s, p[j][1] + ly * s);
          }
          for (j = N; j >= 0; j--) g.lineTo(p[j][0], p[j][1]);
          de = g.createLinearGradient(0, oy, 0, oy - haut); de.addColorStop(0, gris(ton * 0.62 * (cote ? 1.16 : 1), r, b)); de.addColorStop(0.45, gris(ton * 0.88 * (cote ? 1.16 : 1), r, b)); de.addColorStop(1, gris(ton * (cote ? 1.16 : 1), r * 1.02, b * 0.94));
          g.closePath(); g.fillStyle = de; g.fill();
        }
        if (epi) for (j = 0; j < 15; j++) { s = 0.70 + 0.30 * j / 15; q = p[Math.min(N, Math.floor(s * N))]; w = p[Math.min(N, Math.floor(s * N) + 1)]; k = s * N - Math.floor(s * N); px = q[0] + (w[0] - q[0]) * k; py = q[1] + (w[1] - q[1]) * k; g.fillStyle = gris(ton * (0.86 + 0.34 * a()), r * 1.03, b * 0.92); g.beginPath(); g.ellipse(px + (j % 3 - 1) * T * 0.006, py, T * 0.0055, T * 0.015, (j % 3 - 1) * 0.55, 0, 6.2832); g.fill(); }
      }
      for (t = 0; t < 8; t++) {
        var ox = (t & 3) * T, oy = (t >> 2) * T + T - 1; g.save(); g.beginPath(); g.rect(ox + 1, oy - T + 2, T - 2, T - 2); g.clip();
        n = [84, 78, 72, 66, 50, 44, 110, 26][t]; P0.length = 0;
        /* les pieds forment un rond vu d’un peu haut : ceux du fond d’abord, plus haut sur l’image et plus sombres ; sans cela, la touffe est un peigne */
        for (i = 0; i < n; i++) { x = Math.sqrt(a()) * (a() < 0.75 ? 0.72 : 1); d = 6.2832 * a(); P0.push([x * Math.cos(d), x * Math.sin(d)]); }
        P0.sort(function (p, q) { return q[1] - p[1]; });
        for (i = 0; i < n; i++) {
          x = P0[i][0]; k = ox + T * (0.5 + 0.30 * x); py = oy - T * 0.055 * (1 + P0[i][1]); d = x * 0.85 + (a() - 0.5) * 0.65; tr = 84 + 92 * (i / n) + 56 * a();
          if (t < 2) brin(k, py, T * (0.30 + 0.60 * a()), d * 0.50, (a() - 0.5) * 0.9 + d * 0.35, T * (0.014 + 0.012 * a()), tr);
          else if (t < 4) brin(k, py, T * (0.32 + 0.60 * a()), d * 0.58, (a() - 0.5) * 1.2 + d * 0.30, T * (0.008 + 0.007 * a()), tr);
          else if (t < 6) { if (a() < 0.64) brin(k, py, T * (0.18 + 0.34 * a()), d * 0.8, (a() - 0.5) * 1.0 + d * 0.3, T * (0.009 + 0.006 * a()), tr); else brin(k, py, T * (0.54 + 0.38 * a()), d * 0.30, (a() - 0.5) * 0.5 + d * 0.2, T * 0.0065, tr, a() < 0.8); }
          else if (t === 6) { x = ox + T * (0.08 + 0.84 * a()); brin(x, oy - T * 0.05 * a(), T * (0.18 + 0.60 * a() * (1 - 1.7 * Math.pow((x - ox) / T - 0.5, 2))), (a() - 0.5) * 1.1, (a() - 0.5) * 1.1, T * (0.010 + 0.008 * a()), tr); }      // une plaque d’herbe rase
          else if (a() < 0.45) brin(k, py, T * (0.16 + 0.30 * a()), d * 0.8, (a() - 0.5) * 1.0, T * 0.009, tr * 0.8); else brin(k, py, T * (0.50 + 0.42 * a()), d * 0.35, (a() - 0.5) * 0.4, T * 0.0075, tr, a() < 0.5);
          /* au pied, des brins courts et de la paille sombre */
          if (t !== 6 && i > n * 0.35 && a() < 0.8) brin(k + T * 0.05 * (a() - 0.5), py, T * (0.05 + 0.13 * a()), (a() - 0.5) * 2.2, (a() - 0.5) * 1.5, T * (0.008 + 0.006 * a()), 60 + 50 * a());
        }
        g.restore();
      }
      d = new Uint8Array(g.getImageData(0, 0, L, H).data.buffer); c.width = c.height = 1;
      /* là où il n’y a rien, le ton moyen ; l’opacité commence au quart, comme celle des plantes */
      for (i = 0; i < L * H; i++) { k = d[i * 4 + 3]; if (k < 8) { d[i * 4] = d[i * 4 + 1] = 118; d[i * 4 + 2] = 100; } d[i * 4 + 3] = 64 + 191 * k / 255; }
      for (t = 0; t < 8; t++) C.push([(t & 3) * T, (t >> 2) * T, T, T]);
      t = reduire(d, L, H, C, 0.25); while (t.etape()) { /* jusqu’au dernier point */ }
      d = lineaire(texture(t.niveaux[0].data, L, H, THREE.RGBAFormat, THREE.UnsignedByteType, null, 5.333), true); d.mipmaps = t.niveaux; d.wrapS = d.wrapT = THREE.ClampToEdgeWrapping; u.nTouffes.value = envoyer(d);
      ESPECES.forEach(function (e) { u.nEspece.value.push(new V4(e[0], e[1], e[2], e[3]), new V4(e[4], e[5], e[6], 0)); });
    }

    /* ================================================================ à chaque image : qui se voit, et à quel niveau */
    var ex = 0, ey = 0, ez = 0, fr = new Float64Array(12), sG, sP, sI, rG, rPe, oG, oP, oRG, oRP, hP, hL, echelle = 1, triangles = 0, nVues = 0, nPort = 0, nRoches = 0, BAS2 = (1 - BANDE) * (1 - BANDE), sT = new Float64Array(9), sR = new Float64Array(3);
    /* les quatre faces du champ passent par l’œil : quatre normales suffisent, tournées vers l’intérieur */
    function lireCamera(camera) {
      var e, p, k, x, y, z, l, i; camera.updateMatrixWorld(); e = camera.matrixWorld.elements; p = camera.projectionMatrix.elements; ex = e[12] - X0; ey = e[13]; ez = e[14] - Z0;
      for (k = 0; k < 4; k++) {
        x = k === 0 ? p[0] : k === 1 ? -p[0] : 0; y = k === 2 ? p[5] : k === 3 ? -p[5] : 0; z = k === 0 ? p[8] - 1 : k === 1 ? -1 - p[8] : k === 2 ? p[9] - 1 : -1 - p[9];
        l = 1 / Math.sqrt(x * x + y * y + z * z); x *= l; y *= l; z *= l; i = k * 3;
        fr[i] = e[0] * x + e[4] * y + e[8] * z; fr[i + 1] = e[1] * x + e[5] * y + e[9] * z; fr[i + 2] = e[2] * x + e[6] * y + e[10] * z;
      }
    }
    function hors(x, y, z, r) { return x * fr[0] + y * fr[1] + z * fr[2] < -r || x * fr[3] + y * fr[4] + z * fr[5] < -r || x * fr[6] + y * fr[7] + z * fr[8] < -r || x * fr[9] + y * fr[10] + z * fr[11] < -r; }
    /* les morceaux d’une maille, à la suite */
    function morceaux(t, c, id, niv, G1, P1) {
      var f = t[c], n = t[c + 1], k, a = (id | niv << 24) >>> 0, T, i;
      if (n) { T = G1.T; i = G1.n; if (i + n > G1.cap) return; for (k = 0; k < n; k++, i++, f += 4) { T[i * 2] = a; T[i * 2 + 1] = f; } G1.n = i; }
      n = t[c + 2]; if (n) { T = P1.T; i = P1.n; if (i + n > P1.cap) return; for (k = 0; k < n; k++, i++, f++) { T[i * 2] = a; T[i * 2 + 1] = f; } P1.n = i; }
    }
    function plante(id) {
      var i = id * 8, h = P[i + 3], x = P[i] - ex, y = P[i + 1] + h * 0.5 - ey, z = P[i + 2] - ez, d = x * x + y * y + z * z, g = gen[id], c = cle[id], a, k, v;
      if (d > 900 && hors(x, y, z, h * 0.75) || d <= 900 && d > h * h && hors(x, y, z, h * 0.95)) return;
      c *= c; k = g * 3; v = vari[id] * 9; nVues++;
      a = sT[k] * c; if (d < a) morceaux(table, v, id, 0, sG, sP);
      if (d >= a * BAS2) {
        a = sT[k + 1] * c; if (d < a) morceaux(table, v + 3, id, 1, sG, sP);
        if (d >= a * BAS2) {
          a = sT[k + 2] * c; if (g === 2 && a > uFinH) a = uFinH; if (d < a) morceaux(table, v + 6, id, 2, sG, sP);
          if (g < 2 && d >= a * BAS2 && sI.n < sI.cap) sI.T[sI.n++] = id;
        }
      }
    }
    /*
     * L’horizon, refait à chaque image du plus proche au plus lointain : par secteur d’azimut, la pente déjà bouchée par le terrain (hS), et par trois épaisseurs de forêt (h3 : la troisième
     * plus haute cime). Un carreau dont le plus grand arbre reste dessous ne se verrait pas : ni liste, ni points à calculer. Rend vrai s’il est caché ; sinon il bouche à son tour.
     */
    var HZ = 256, hS = new Float32Array(HZ), h1 = new Float32Array(HZ), h2 = new Float32Array(HZ), h3 = new Float32Array(HZ), nCaches = 0;
    function cache(s, dx, dz) {
      var d = Math.sqrt(dx * dx + dz * dz), c, w, a, b, i, k, e, t;
      if (d < 26) return false;
      c = (Math.atan2(dx, dz) / 6.2831853 + 1) * HZ;
      if (d > 48) {
        w = Math.asin(23 / d) / 6.2831853 * HZ; a = Math.floor(c - w); b = Math.floor(c + w); t = cH[s] - ey; e = t > 0 ? t / (d - 23) : t / (d + 23);
        for (i = a; i <= b; i++) { k = i & HZ - 1; if (e > hS[k] && e > h3[k]) break; }
        if (i > b) { nCaches++; return true; }
      }
      w = Math.asin(15 / d) / 6.2831853 * HZ; a = Math.ceil(c - w); b = Math.floor(c + w) - 1;
      t = cSol[s] - ey; e = t > 0 ? t / (d + 23) : t / (d - 23);
      for (i = a; i <= b; i++) { k = i & HZ - 1; if (e > hS[k]) hS[k] = e; }
      if (cA[s] >= 14) {
        t = cC[s] - ey; e = t > 0 ? t / (d + 16) : t / (d - 16);
        for (i = a; i <= b; i++) { k = i & HZ - 1; if (e > h1[k]) { h3[k] = h2[k]; h2[k] = h1[k]; h1[k] = e; } else if (e > h2[k]) { h3[k] = h2[k]; h2[k] = e; } else if (e > h3[k]) h3[k] = e; }
      }
      return false;
    }
    var uFinH = 0;
    function lister() {
      var k, q, s, ci, cj, dx, dy, dz, r, d, nA, nB, n, j, p, id, f = Q.ech * echelle, D = u.nSeuil.value, t = 0, a;
      for (k = 0; k < 3; k++) { D[k].set(SEUILS[k][0] * f, SEUILS[k][1] * f, SEUILS[k][2] * f, k === 0 ? Q.arbres : k === 1 ? Q.buissons : Q.herbes); for (j = 0; j < 3; j++) { a = SEUILS[k][j] * f; sT[k * 3 + j] = a * a; } }
      uFinH = Q.herbes * Q.herbes; sG.n = sP.n = sI.n = 0; nVues = nPort = nCaches = 0; hS.fill(-1e9); h1.fill(-1e9); h2.fill(-1e9); h3.fill(-1e9);
      for (k = 0; k < nOff; k++) {
        ci = cc + offI[k]; cj = cd + offJ[k]; if (ci < 0 || cj < 0 || ci >= NC || cj >= NC) continue;
        s = (cj & 63) << 6 | (ci & 63); if (qui[s] !== cj * 128 + ci) continue;
        dx = ci * CARREAU + 16 - ex; dz = cj * CARREAU + 16 - ez; dy = cY[s] - ey; r = cR[s]; d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d > r && hors(dx, dy, dz, r) || cache(s, dx, dz)) continue;
        nA = cA[s]; nB = cB[s]; if (nA + nB === 0) continue;
        if (nA && d - r < Q.arbres) {
          p = s * PC;
          if (d - r > SEUILS[0][2] * f * cMa[s]) {                // tout le carreau en portraits
            for (j = 0; j < nA && sI.n < sI.cap; j += PAGE, p++) { id = cP[p] * PAGE; n = Math.min(PAGE, nA - j); for (q = 0; q < n && sI.n < sI.cap; q++) sI.T[sI.n++] = id + q; }
          } else for (j = 0; j < nA; j += PAGE, p++) { id = cP[p] * PAGE; n = Math.min(PAGE, nA - j); for (q = 0; q < n; q++) plante(id + q); }
        }
        if (nB && d - r < Q.buissons) {
          p = s * PC + Math.ceil(nA / PAGE);
          if (d - r > SEUILS[1][2] * f * cMb[s]) {
            for (j = 0; j < nB; j += PAGE, p++) { id = cP[p] * PAGE; n = Math.min(PAGE, nB - j); for (q = 0; q < n; q++) if (gen[id + q] === 1 && sI.n < sI.cap) sI.T[sI.n++] = id + q; }
          } else for (j = 0; j < nB; j += PAGE, p++) { id = cP[p] * PAGE; n = Math.min(PAGE, nB - j); for (q = 0; q < n; q++) plante(id + q); }
        }
      }
      nPort = sI.n; publier(sG); publier(sP); publier(sI);
      t = sG.n * GROS + sP.n * PETIT + sI.n * 2;
      return t;
    }
    function roche(id) {
      var i = id * 8, m = cle[id], x = P[i] - ex, y = P[i + 1] - ey, z = P[i + 2] - ez, d = x * x + y * y + z * z, c = m * m, a, v = vari[id] * 9;
      if (hors(x, y, z, m)) return; a = sR[2] * c; if (d > a || d > Q.roches * Q.roches) return; nRoches++;
      a = sR[0] * c; if (d < a) morceaux(tableR, v, id, 0, rG, rPe);
      if (d >= a * BAS2) { a = sR[1] * c; if (d < a) morceaux(tableR, v + 3, id, 1, rG, rPe); if (d >= a * BAS2) morceaux(tableR, v + 6, id, 2, rG, rPe); }
    }
    function listerRoches() {
      var k, s, ci, cj, dx, dy, dz, r, d, n, j, q, id, f = Q.ech * echelle;
      u.nSeuilR.value.set(SEUILS_R[0] * f, SEUILS_R[1] * f, SEUILS_R[2] * f, Q.roches); for (j = 0; j < 3; j++) sR[j] = SEUILS_R[j] * SEUILS_R[j] * f * f;
      rG.n = rPe.n = 0; nRoches = 0;
      for (j = 0; j < nObj; j++) roche(objPage * PAGE + j);
      for (k = 0; k < nOff && offD[k] <= RR; k++) {
        ci = cc + offI[k]; cj = cd + offJ[k]; if (ci < 0 || cj < 0 || ci >= NC || cj >= NC) continue;
        s = (cj & 15) << 4 | (ci & 15); if (rqui[s] !== cj * 128 + ci || !rN[s]) continue;
        dx = ci * CARREAU + 16 - ex; dz = cj * CARREAU + 16 - ez; dy = rY[s] - ey; r = rR[s]; d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d - r > Q.roches || d - r > SEUILS_R[2] * f * rM[s] || d > r && hors(dx, dy, dz, r)) continue;
        for (j = 0; j < rN[s]; j += PAGE) { id = rP[s * 8 + (j / PAGE | 0)] * PAGE; n = Math.min(PAGE, rN[s] - j); for (q = 0; q < n; q++) roche(id + q); }
      }
      publier(rG); publier(rPe);
      return rG.n * GROS + rPe.n * PETIT;
    }

    /* ================================================================ les ombres : ceux dont la silhouette, vue du soleil, tombe dans la carte */
    var nOmbres = 0;
    function ombres(x, z, demi) {
      var L = monde.uniformes.uLumDir.value, k, s, ci, cj, j, n, q, id, gx = x - X0, gz = z - Z0, by = S.base(x, z), rx, rz, l, ux, uy, uz, c0, c1, p, i, h, dx, dy, dz, a, b, d, m, r, long, g, c;
      if (mort || !oG) return; oG.n = oP.n = oRG.n = oRP.n = 0; nOmbres = 0;
      l = Math.sqrt(L.x * L.x + L.z * L.z) || 1; rx = -L.z / l; rz = L.x / l; ux = -L.x * L.y / l; uy = l; uz = -L.z * L.y / l;      // droite et haut de la lampe
      long = Math.min(90, 14 * l / Math.max(0.08, L.y)); ci = Math.floor(gx / CARREAU); cj = Math.floor(gz / CARREAU);
      for (k = 0; k < nOff && offD[k] <= demi * 1.42 + long + 23; k++) {
        c0 = ci + offI[k]; c1 = cj + offJ[k]; if (c0 < 0 || c1 < 0 || c0 >= NC || c1 >= NC) continue;
        s = (c1 & 63) << 6 | (c0 & 63);
        dx = c0 * CARREAU + 16 - gx; dz = c1 * CARREAU + 16 - gz; if (Math.abs(dx * rx + dz * rz) > demi + 27) continue;
        if (qui[s] === c1 * 128 + c0) for (j = 0, m = cA[s] + cB[s], p = 0; j < m; p++) {
          id = cP[s * PC + p] * PAGE; n = Math.min(PAGE, (j < cA[s] ? cA[s] : m) - j); j += n;
          for (q = 0; q < n; q++) {
            i = (id + q) * 8; h = P[i + 3]; r = h * 0.55; dx = P[i] - gx; dy = P[i + 1] - by; dz = P[i + 2] - gz; a = dx * rx + dz * rz; if (a > demi + r || a < -demi - r) continue;
            b = dx * ux + dy * uy + dz * uz; if (b > demi + r || b + h * uy < -demi - r) continue;
            d = dx * dx + dz * dz; g = gen[id + q]; if (g === 2 && d > 144) continue; c = cle[id + q]; nOmbres++;
            morceaux(table, vari[id + q] * 9 + (d < (g ? 36 : 150) * Q.ech && !ECO ? 3 : 6), id + q, 0, oG, oP);
          }
        }
        s = (c1 & 15) << 4 | (c0 & 15);
        if (rqui[s] === c1 * 128 + c0) for (j = 0; j < rN[s]; j++) {
          i = rP[s * 8 + (j / PAGE | 0)] * PAGE + j % PAGE; m = cle[i]; if (m < 0.35) continue; id = i; i *= 8; dx = P[i] - gx; dy = P[i + 1] - by; dz = P[i + 2] - gz; a = dx * rx + dz * rz; b = dx * ux + dy * uy + dz * uz;
          if (Math.abs(a) > demi + m || Math.abs(b) > demi + m) continue; d = dx * dx + dz * dz; morceaux(tableR, vari[id] * 9 + (d < 150 * m ? 3 : 6), id, 0, oRG, oRP); nOmbres++;
        }
      }
      for (j = 0; j < nObj; j++) morceaux(tableR, vari[objPage * PAGE + j] * 9 + 3, objPage * PAGE + j, 0, oRG, oRP);
      allumer(oG); allumer(oP); allumer(oRG); allumer(oRP); tousObjets();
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
        if (q.genre === 'forme' || q.genre === 'dome' ? u1 * u1 / (h * h) + v1 * v1 / (l * l) < 0.85 : u1 < h + 0.15 && v1 < l + 0.15) return true;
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
      var ci = Math.floor(ex / 4), cj = Math.floor(ez / 4), k, a, b, s, x, y, z, d, n = 0;
      hP.n = hL.n = 0; u.nGazon.value.x = Q.pres; u.nGazon.value.y = Q.gazon;
      for (k = 0; k < nGz; k++) {
        a = ci + gzI[k]; b = cj + gzJ[k]; if (a < 0 || b < 0 || a >= COTE / 4 || b >= COTE / 4) continue;
        s = (b & 31) << 5 | (a & 31); if (mqQui[s] !== b * 1024 + a) { if (n && maintenant() > fin) continue; interdire(a, b, s); n++; }
        x = a * 4 + 2 - ex; z = b * 4 + 2 - ez; y = gzY[s] + 0.2 - ey; d = Math.sqrt(x * x + z * z); if (d > 4 && hors(x, y, z, 3.6)) continue;
        if (d - 2.9 < Q.pres && hP.n < hP.cap) { hP.T[hP.n * 2] = a; hP.T[hP.n * 2 + 1] = b; hP.n++; }
        if (d + 2.9 > Q.pres * 0.78 && hL.n < hL.cap) { hL.T[hL.n * 2] = a; hL.T[hL.n * 2 + 1] = b; hL.n++; }
      }
      publier(hP); publier(hL);
      return hP.n * 1024 + hL.n * 128;
    }

    /* ================================================================ la trace des roues : un tore de 32 m autour du véhicule */
    var tr8 = new Uint8Array(256 * 256), trI = 1e9, trJ = 1e9, trSale = new Uint8Array(256), trListe = new Uint8Array(256), nSales = 0, tTr;
    function salir(i, j) { var s = ((j & 255) >> 4) << 4 | (i & 255) >> 4; if (!trSale[s]) { trSale[s] = 1; trListe[nSales++] = s; } }
    /* le véhicule avance : ce qui entre dans le carré n’a encore vu passer personne */
    function deplacerTrace(x, z) {
      var i = Math.floor(x / 2) * 16 - 128, j = Math.floor(z / 2) * 16 - 128, a, b, k, n;
      if (i === trI && j === trJ) return;
      if (Math.abs(i - trI) >= 256 || Math.abs(j - trJ) >= 256) { tr8.fill(0); for (k = 0; k < 256; k++) if (!trSale[k]) { trSale[k] = 1; trListe[nSales++] = k; } }
      else {
        for (n = i > trI ? trI + 256 : i, k = i > trI ? i + 256 : trI; n < k; n += 16) for (b = 0; b < 256; b++) { a = (b << 8) | (n & 255); tr8.fill(0, a, a + 16); if (!(b & 15)) salir(n, b); }
        for (n = j > trJ ? trJ + 256 : j, k = j > trJ ? j + 256 : trJ; n < k; n += 16) { a = (n & 255) << 8; tr8.fill(0, a, a + 4096); for (b = 0; b < 256; b += 16) salir(b, n); }
      }
      trI = i; trJ = j;
    }
    function pousser(x, z, r, force) {
      var gx = (x - X0) * 8, gz = (z - Z0) * 8, R = Math.max(1, r * 8), i, j, i0, i1, j0, j1, d, k, v; if (mort || !(force > 0) || !(gx - gx === 0) || !(gz - gz === 0)) return;
      i0 = Math.ceil(gx - R - 1); i1 = Math.floor(gx + R + 1); j0 = Math.ceil(gz - R - 1); j1 = Math.floor(gz + R + 1);
      if (i0 < trI || j0 < trJ || i1 >= trI + 256 || j1 >= trJ + 256 || i1 - i0 > 64) return;
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        d = Math.sqrt((i - gx) * (i - gx) + (j - gz) * (j - gz)); if (d > R + 1) continue;
        v = 255 * Math.min(1, force) * (d < R ? 1 : R + 1 - d); k = (j & 255) << 8 | (i & 255); if (tr8[k] < v) { tr8[k] = v; salir(i, j); }
      }
    }
    function envoyerTrace() {
      var k, s, n = Math.min(nSales, 24), x, y; if (!nSales) return;
      renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(tTr).__webglTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 256);
      for (k = 0; k < n; k++) { s = trListe[--nSales]; trSale[s] = 0; x = (s & 15) * 16; y = (s >> 4) * 16; gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, 16, 16, gl.RED, gl.UNSIGNED_BYTE, tr8); }
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); renderer.state.unbindTexture();
    }

    /* ================================================================ les obstacles des missions */
    /*
     * Tous dans une seule maille, refaite quand la liste change (à la mise en place d’une mission, jamais en roulant) ; chacun garde sa plage de triangles, et l’on ne dessine que ceux
     * que l’on voit. Les « formes » sont de vraies roches : elles suivent le chemin des roches.
     */
    var nObj = 0, objPage = -1, signature = -1, gO = null, meO = null, plagesO = [], ixO = null, ixTout = null, nIxO = 0, pleins = false;
    function bati() { return { p: [], n: [], m: [], i: [], x: [], nv: 0 }; }
    function sommet(b, o, x, y, z, nx, ny, nz, u1, v1, clair, ciel, bout) {
      var c = o.cos, s = o.sin; b.p.push(o.gx + x * c - z * s, o.y + y, o.gz + x * s + z * c); b.n.push(nx * c - nz * s, ny, nx * s + nz * c); b.m.push(u1, v1, o.couche, o.alea); b.i.push(clair, ciel, bout || 0, ny); return b.nv++;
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
    function signer() { var L = S.objets || VIDE, i, h = L.length * 7919, q; for (i = 0; i < L.length; i++) { q = L[i]; h = (h * 31 + (q.id | 0) * 17 + ((q.x * 16) | 0) * 3 + ((q.z * 16) | 0) * 5 + ((q.cap || 0) * 8 | 0)) | 0; } return h; }
    /* la couche de cette matière dans les tableaux du décor ; −2 si c’est du bois et qu’il n’en a pas gardé */
    function coucheObjet(n) { var c = MQ.matieres ? MQ.matieres.couche(n) : 0, r = MQ.matieres ? MQ.matieres.uniformes.uMatR.value[c] : null; return n === 12 && !(r && r.y > 0.5 && r.w < 0.5) ? -2 : c; }
    function refaireObjets() {
      var L = S.objets || VIDE, i, q, o, b = bati(), d, deb, g;
      if (objPage < 0) { objPage = prendre(); if (objPage < 0) return; }
      nObj = 0; plagesO.length = 0; mqQui.fill(-1);            // l’herbe leur laisse la place
      for (i = 0; i < L.length; i++) {
        q = L[i]; if (q.genre === 'forme') { if (nObj < PAGE) ecrireRoche(objPage * PAGE + nObj++, q); continue; }
        o = { gx: q.x - X0, gz: q.z - Z0, y: q.y, cos: Math.cos((q.cap || 0) * RAD), sin: Math.sin((q.cap || 0) * RAD), a: q.a, b: q.b, c: q.c, nature: q.nature, couche: coucheObjet(q.nature === undefined ? 11 : q.nature), alea: hasard(q.x - X0, q.z - Z0, 11) };
        deb = b.x.length;
        if (q.genre === 'rondin') rondin(b, o); else if (q.genre === 'dome') dome(b, o); else if (q.genre === 'rampe') rampe(b, o);
        else if (o.nature === 12) boite(b, o, 0, q.b / 2, 0, q.a / 2, q.b / 2, q.c / 2, 0.015, 0, q.a > q.c ? 0 : 2, 0.9); else boite(b, o, 0, (q.b - 0.35) / 2, 0, q.a / 2, (q.b + 0.35) / 2, q.c / 2, 0.06, 0.9, -1, 1);      // la pierre descend sous le sol
        plagesO.push({ x: o.gx, y: q.y + (q.b || 0.5) * 0.5, z: o.gz, r: Math.sqrt(q.a * q.a + (q.c || 0) * (q.c || 0) + q.b * q.b) * 0.6 + 0.3, d: deb, n: b.x.length - deb, vu: false });
      }
      if (nObj) envoyerPage(objPage);
      if (meO) { groupe.remove(meO); meO.geometry.dispose(); meO = null; }
      if (!b.nv) return;
      g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(b.n), 3));
      g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(b.m), 4)); g.setAttribute('aInfo', new THREE.BufferAttribute(new Float32Array(b.i), 4));
      ixTout = b.nv > 65535 ? new Uint32Array(b.x) : new Uint16Array(b.x); d = new THREE.BufferAttribute(ixTout.slice(0), 1); d.setUsage(THREE.DynamicDrawUsage); g.setIndex(d); ixO = d; nIxO = b.x.length; g.setDrawRange(0, nIxO);
      meO = new THREE.Mesh(g, mats.objets); meO.name = 'nature-obstacles'; meO.frustumCulled = false; meO.renderOrder = 1; meO.position.set(X0, 0, Z0); meO.updateMatrixWorld(); meO.userData.fixe = true; meO.castShadow = false; meO.receiveShadow = false;
      groupe.add(meO);
    }
    /* dans la carte d’ombres, tous les obstacles comptent, même ceux que l’œil ne voit pas : leur ombre peut entrer dans l’image */
    function tousObjets() { if (!meO || nIxO === ixTout.length) return; ixO.array.set(ixTout); ixO.needsUpdate = true; nIxO = ixTout.length; meO.geometry.setDrawRange(0, nIxO); meO.visible = true; pleins = true; }
    function listerObjets() {
      var h = signer(), k, q, x, y, z, d, change = false, n = 0;
      if (h !== signature) { signature = h; refaireObjets(); change = true; }
      if (!meO) return 0;
      if (pleins) { pleins = false; change = true; }
      for (k = 0; k < plagesO.length; k++) { q = plagesO[k]; x = q.x - ex; y = q.y - ey; z = q.z - ez; d = x * x + y * y + z * z; h = d < 90000 && (d < 1600 || !hors(x, y, z, q.r)); if (h !== q.vu) { q.vu = h; change = true; } }
      if (change) {
        for (k = 0; k < plagesO.length; k++) { q = plagesO[k]; if (!q.vu) continue; ixO.array.set(ixTout.subarray(q.d, q.d + q.n), n); n += q.n; }
        nIxO = n; ixO.needsUpdate = true; meO.geometry.setDrawRange(0, n); meO.visible = n > 0;
      }
      return nIxO / 3;
    }

    /* ================================================================ à chaque image, dans l’ordre */
    var MS = 1.2, temps = 0, chemin = 0, msMaj = 0, presse = false, xA = 1e9, zA = 1e9, tPla = 0, tRoc = 0, tHer = 0, tObj = 0, mats = {}, noire = new THREE.PerspectiveCamera(60, 2, 0.1, 1000), couvX = MQ.couvert.x, couvY = MQ.couvert.y;
    function vent(dt) {
      var v = monde.meteoActuelle && monde.meteoActuelle.vent, f = v ? v.force : 3, r = Math.max(v && v.rafales || 0, 0.35 * f), a = (v ? v.de : 230) * RAD;
      temps = (temps + dt) % 64; chemin = (chemin + dt * (2 + 1.2 * f)) % 1024;
      u.nVent.value.set(-Math.sin(a), Math.cos(a), chemin, temps); u.nForce.value.set(Math.min(1.2, f / 16), Math.min(1, r / 16));
    }
    function compter(fin) { tPla = lister(); tRoc = listerRoches(); tHer = listerHerbe(fin); tObj = listerObjets(); triangles = tPla + tRoc + tHer + tObj; return triangles; }
    function maj(dt, camera, sujet) {
      var t0, sx, sz, k, saut;
      if (mort || !camera || (gl.isContextLost && gl.isContextLost())) return;
      t0 = maintenant(); dt = borne(dt || 0, 0, 0.25); lireCamera(camera);
      /* la caméra a sauté (départ, retour au drapeau) : tout ce qui est proche, tout de suite ; le lointain se remplit ensuite, plus vite que d’habitude */
      saut = Math.abs(ex - xA) + Math.abs(ez - zA) > 60; xA = ex; zA = ez; if (saut) presse = true;
      recentrer(Math.floor(ex / CARREAU), Math.floor(ez / CARREAU));
      if (saut) charger(1e18, 72);
      charger(t0 + (presse ? 8 : MS), RA); if (curseur >= nOff) presse = false;
      sx = (sujet ? sujet.x : ex + X0) - X0; sz = (sujet ? sujet.z : ez + Z0) - Z0;
      deplacerTrace(sx, sz); envoyerTrace(); u.nTraceU.value.set(sx, sz, 14, 1);
      vent(dt); if (!ECO) u.nInstant.value = 0.5 - u.nInstant.value; u.nMouille.value.x = u.nGazon.value.z = U.uReglage.value.y;
      compter(saut ? 1e18 : t0 + MS + 0.8);
      /* le budget : trop de triangles, et les niveaux se rapprochent ; sinon ils reprennent doucement leur place */
      if (saut) { echelle = 1; compter(1e18); for (k = 0; k < 12 && triangles > Q.budget; k++) { echelle = Math.max(0.3, echelle * borne(Math.sqrt(Q.budget / triangles), 0.72, 0.97)); compter(1e18); } }
      else if (triangles > Q.budget) echelle = Math.max(0.3, echelle * borne(Math.sqrt(Q.budget / triangles), 0.9, 0.995)); else if (triangles < Q.budget * 0.94) echelle = Math.min(1, echelle * 1.004);
      msMaj += (maintenant() - t0 - msMaj) * 0.05;
    }
    /* tout prêt autour d’un point, sans à-coup d’écran : à appeler derrière l’image de chargement */
    function preparer(x, z) {
      return tranches(function () { recentrer(Math.floor((x - X0) / CARREAU), Math.floor((z - Z0) / CARREAU)); xA = x - X0; zA = z - Z0; charger(maintenant() + 6, RA); return curseur < nOff; });
    }
    function stats() {
      var a = 0, k; for (k = 0; k < groupe.children.length; k++) if (groupe.children[k].visible && groupe.children[k].layers.mask) a++;
      return { appels: a, triangles: Math.round(triangles), detail: { plantes: tPla, roches: tRoc, herbe: tHer, obstacles: Math.round(tObj) }, plantes: nVues, imposteurs: nPort, caches: nCaches, roches: nRoches, herbe: hP ? hP.n + hL.n : 0, ombres: nOmbres, attente: nOff - curseur, pagesLibres: nLibres, perdues: perdues, echelle: Math.round(echelle * 100) / 100, ms: Math.round(msMaj * 100) / 100, mo: Math.round(mo * 10) / 10 };
    }
    function detruire() {
      if (mort) return; mort = true; scene.remove(groupe); if (meO) { meO.geometry.dispose(); meO = null; }
      jetables.forEach(function (x) { x.dispose(); }); jetables.length = 0; MQ.couvert.x = couvX; MQ.couvert.y = couvY; P = mq = tr8 = null; plagesO.length = 0; ixTout = ixO = null; liste.length = 0;
    }

    /* ================================================================ préparation, dans l’ordre ; chaque étape laisse respirer l’écran */
    function souffler() { return new Promise(function (ok) { setTimeout(ok, 0); }); }
    function tranches(f) {
      return new Promise(function (ok, non) { (function un() { var fin = maintenant() + 12, r; try { verifie(); do r = f(); while (r && maintenant() < fin); } catch (e) { non(e); return; } if (r) setTimeout(un, 0); else ok(); })(); });
    }
    function fermer(img) { if (img && img.close) img.close(); }
    /* les mailles des plantes : une échelle par variante, et la silhouette de chacune pour cadrer ses portraits */
    function lirePlantes(tampon) {
      var p = GG.sim.outils.lirePaquet(tampon), C = p.meta.carreaux, T = p.meta.taille, r = C.e_pin || C.e_chene; uP.nEcorce.value.set((r[0] + 3) / T[0], (r[1] + 3) / T[1], (r[2] - 6) / T[0], (r[3] - 6) / T[1]);
      p.meta.plantes.forEach(function (E) {
        parE[E.essence] = [];
        E.variantes.forEach(function (V) {
          var q = { rang: varis.length, essence: E.essence, nom: V.nom, h: V.h, r: V.r, teinte: V.teinte, boite: V.boite, ref: V.h }, N, i, k, x, z, a, m = 0, y0 = 1e9, y1 = -1e9, L;
          N = q.niveaux = V.niveaux.map(function (n) { return lireNiveau(p, q, n); });
          for (i = 0; i < N[0].n; i++) { x = N[0].pos[i * 3]; z = N[0].pos[i * 3 + 2]; a = N[0].pos[i * 3 + 1]; if (a < y0) y0 = a; if (a > y1) y1 = a; for (k = 0; k < 4; k++) { a = Math.abs(x * Math.cos(k * Math.PI / 4) - z * Math.sin(k * Math.PI / 4)); if (a > m) m = a; } }
          q.rayon = m * 1.01; q.bas = y0; q.top = y1 * 1.005;
          /* là où les niveaux grossiers ont changé d’image pour de grandes plaques, on en refait à partir des vrais rameaux */
          L = N.map(function (M) { return { M: M, L: morceler(M, C, T) }; }); k = feuillage(L[0].L); i = feuillage(L[1].L);
          if (k && i && k !== i) { a = E.essence <= 7; N[1] = tailler(L[0], L[a ? 1 : 0], a ? 440 : 230, 0.94); N[2] = tailler(L[0], L[a ? 2 : 1], a ? 184 : 88, 0.88); }
          parE[E.essence].push(q.rang); varis.push(q);
        });
      });
      r = ranger(varis); table = r.table; poserMaille(uP, r); varis.forEach(function (q) { q.niveaux = null; }); return p.meta;
    }
    /* le carreau de l’image dont vient l’essentiel du feuillage */
    function feuillage(L) { var c = {}, k, m = ''; L.forEach(function (q) { if (!q.ecorce) c[q.nom] = (c[q.nom] || 0) + 1; }); for (k in c) if (!m || c[k] > c[m]) m = k; return m; }
    function poserMaille(cible, r) {
      cible.nIx.value = envoyer(texture(r.ix, 1024, r.ix.length / 1024, THREE.RedIntegerFormat, THREE.UnsignedIntType, 'R32UI', 4));
      cible.nSo.value = envoyer(texture(r.so, 512, r.so.length / 2048, THREE.RGBAIntegerFormat, THREE.UnsignedIntType, 'RGBA32UI', 16));
    }
    function lireRoches(tampon) {
      var p = GG.sim.outils.lirePaquet(tampon), r;
      p.meta.roches.forEach(function (V, k) {
        var ref = Math.max(V.a, V.b, V.c), n = V.nature, q = { a: V.a, b: V.b, c: V.c, ref: ref, boite: V.boite, nature: n }; q.niveaux = V.niveaux.map(function (N) { return lireNiveau(p, q, N); }); rocs.push(q); (parN[n] = parN[n] || []).push(k);
        uR.nRocF.value.push(new V4(MQ.matieres ? MQ.matieres.couche(V.matiere === undefined ? n : V.matiere) : 0, V.dessin === undefined ? 1 : V.dessin, n === 4 ? 1.08 : 1, n === 4 ? 1.7 : 1));
      });
      while (uR.nRocF.value.length < 12) uR.nRocF.value.push(new V4(0, 1, 1, 1));
      r = ranger(rocs); tableR = r.table; poserMaille(uR, r); rocs.forEach(function (q) { q.niveaux = null; });
    }
    function image(chemin, f) { return paquets.image(chemin).then(function (img) { try { verifie(); return f(img); } finally { fermer(img); } }); }
    /* un tableau de paramètres de texture, lisse et réduite, faite de quatre quarts gris */
    function relief(img) { var q = quarts(img), t = lineaire(texture(q.d, q.l, q.h, THREE.RGBAFormat, THREE.UnsignedByteType, null, 5.333), true); t.generateMipmaps = true; t.anisotropy = ECO ? 1 : 2; return envoyer(t); }

    function fabriquer() {
      var com = joindre(u, communs(['uPhoto', 'uSolT', 'uFenH', 'uFenR', 'uFenT', 'uNat', 'uBruit'])), M = MQ.matieres ? MQ.matieres.uniformes : {}, uc = { uCarre: U.uCarre }, cH = nGz + 8;
      var FN0 = 'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;';
      mats.plantes = matiere('plantes', { feuille: true, fondu: true, u: joindre(com, uP), v: PLANTE_V, vm: PLANTE_VM, pos: 'vec3 transformed = nO + nL;', vf: PLANTE_VF, f: PLANTE_F, fc: PLANTE_FC, fn: PLANTE_FN, fl: eclairer('nR.b', 'vA.w', '( vNiv < 0.5 ? vec2( 1.0, 0.0 ) : vec2( 0.3, 0.8 ) )', 'nG0'), sortie: SORTIE_F });
      mats.portraits = matiere('portraits', { feuille: true, fondu: true, u: joindre(com, uI), v: PORTRAIT_V, vm: PORTRAIT_VM, pos: 'vec3 transformed = nO + nL;', f: PORTRAIT_F, fc: PORTRAIT_FC, fn: PORTRAIT_FN, fl: eclairer('nR.a', 'nR.b', 'vec2( 0.3, 0.8 )', 'normal'), sortie: SORTIE_F });
      mats.pres = matiere('herbe-pres', { feuille: true, def: { N_PRES: 1 }, u: com, v: HERBE_V, vm: HERBE_VM, pos: '', f: HERBE_F, fc: HERBE_FC, fn: FN0, fl: eclairer('0.30 * vUv.z', '( vUv.w * mix( 0.50, 1.0, vUv.z ) )', 'vec2( 1.0, 0.0 )', 'geometryViewDir'), sortie: SORTIE_F });
      mats.loin = matiere('herbe-loin', { feuille: true, u: com, v: HERBE_V, vm: HERBE_VM, pos: '', f: HERBE_F, fc: HERBE_FC, fn: FN0, fl: eclairer('0.30 * vUv.z', '( vUv.w * mix( 0.50, 1.0, vUv.z ) )', 'vec2( 1.0, 0.0 )', 'geometryViewDir'), sortie: SORTIE_F });
      mats.roches = matiere('roches', { recto: true, fondu: true, u: joindre(com, uR, M), v: ROCHE_V, vm: ROCHE_VM, pos: 'vec3 transformed = nO + nL;', f: ROCHE_F, fc: ROCHE_FC, fn: ROCHE_FN, fl: ROCHE_FL });
      mats.objets = matiere('obstacles', { recto: true, u: joindre(com, uP, M), v: OBJET_V, vm: OBJET_VM, pos: 'vec3 transformed = nW;', f: OBJET_F, fc: OBJET_FC, fn: OBJET_FN, fl: ROCHE_FL });
      /* du plus proche au plus lointain, l’opaque d’abord : ce qui est caché ne se calcule pas */
      rG = suite('roches', numG, 900, mats.roches, 2, 2); rPe = suite('roches-bouts', numP, 5000, mats.roches, 2, 2);
      sG = suite('plantes', numG, 1500, mats.plantes, 4, 2); sP = suite('plantes-bouts', numP, 6000, mats.plantes, 4, 2);
      hP = suite('herbe-pres', numeros(256 * 12), cH, mats.pres, 6, 2); hL = suite('herbe-loin', numeros(64 * 6), cH, mats.loin, 7, 2);
      sI = suite('portraits', num6, 9000, mats.portraits, 8, 1);
      if (MQ.uniformes.uFixeP && MQ.uniformes.uFixe && MQ.uniformes.uFixe.value) {      // le décor a une carte d’ombres proche
        var m1 = ombreuse(OMBRE_V, OMBRE_F, joindre(uP, { nPl: u.nPl }, uc)), m2 = ombreuse(OMBRE_R, 'void main() { gl_FragColor = vec4( 1.0 ); }', joindre(uR, { nPl: u.nPl }, uc));
        oG = suite('ombre-plantes', numG, 900, m1, 0, 2, true); oP = suite('ombre-bouts', numP, 3000, m1, 0, 2, true); oRG = suite('ombre-roches', numG, 400, m2, 0, 2, true); oRP = suite('ombre-roches-bouts', numP, 1200, m2, 0, 2, true);
      }
    }

    progres(0, 'La garrigue se prépare…');
    return Promise.all([paquets.tampon('nature/plantes.bin'), paquets.tampon('nature/roches.bin')]).then(function (t) {
      verifie(); var meta = lirePlantes(t[0]); progres(0.12, 'La garrigue se prépare…');
      return souffler().then(function () { verifie(); lireRoches(t[1]); return souffler(); }).then(function () {
        return image('nature/plantes.webp', function (img) { var q = pixels(img, 0, 0, img.width, img.height); return reduire(q, img.width, img.height, Object.keys(meta.carreaux).map(function (k) { return meta.carreaux[k]; }), meta.plancher); });
      });
    }).then(function (r) {
      progres(0.2, 'La garrigue se prépare…');
      return tranches(r.etape).then(function () {
        var b = r.niveaux[0], x = texture(b.data, b.width, b.height, THREE.RGBAFormat, THREE.UnsignedByteType, null, 5.333); x.colorSpace = THREE.SRGBColorSpace; lineaire(x, true); x.anisotropy = ECO ? 1 : 4; x.mipmaps = r.niveaux; uP.nImg.value = envoyer(x); return souffler();
      });
    }).then(function () { return image('nature/plantes-relief.webp', function (img) { uP.nRel.value = relief(img); });
    }).then(souffler).then(function () { return image('nature/roches.webp', function (img) { uR.nRoches.value = relief(img); });
    }).then(souffler).then(function () {
      var x; verifie(); tPl = texture(P, 1024, NP >> 4, THREE.RGBAFormat, THREE.FloatType, 'RGBA32F', 16); renderer.initTexture(tPl); tPl.image = { data: null, width: 1024, height: NP >> 4 }; u.nPl.value = tPl;
      x = lineaire(texture(mq, 256, 256, THREE.RGFormat, THREE.UnsignedByteType, null, 2)); x.wrapS = x.wrapT = THREE.RepeatWrapping; u.nMasque.value = tMq = envoyer(x); mq = null;
      x = lineaire(texture(tr8, 256, 256, THREE.RedFormat, THREE.UnsignedByteType, null, 1)); x.wrapS = x.wrapT = THREE.RepeatWrapping; u.nTrace.value = tTr = envoyer(x);
      progres(0.35, 'L’herbe pousse…'); touffes(); return souffler();
    }).then(function () { verifie(); return portraits(); }).then(function () {
      var f = S.fenetre, x = o.x, z = o.z; verifie(); fabriquer(); MQ.couvert.x = Q.arbres * 0.80; MQ.couvert.y = Q.arbres * 0.96; progres(0.72, 'La forêt prend place…');
      if (x === undefined) { x = X0 + (f.i0 + f.n / 2) * f.pas; z = Z0 + (f.j0 + f.n / 2) * f.pas; }
      return preparer(x, z);
    }).then(function () {
      verifie(); scene.add(groupe); progres(0.95, 'La forêt prend place…');
      /* les nuanceurs se compilent ici, pas au premier virage */
      if (!renderer.compileAsync) return null;
      groupe.children.forEach(function (m) { m.visible = true; }); return renderer.compileAsync(groupe, noire, scene).then(function () {}, function () {});
    }).then(function () {
      verifie(); progres(1, ''); return { maj: maj, pousser: pousser, ombres: ombres, preparer: preparer, stats: stats, detruire: detruire, groupe: groupe };
    }).catch(function (e) { detruire(); throw e; });
  }

  var api = { creer: creer, formes: formes, NIVEAUX: NIVEAUX };
  GG.sim.quadNature = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
