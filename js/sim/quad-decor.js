/*
 * GGgames — Crampons : le terrain tel qu’on le voit, du crampon à l’horizon (docs/JEU-QUAD.md, § 6.2 et 6.3).
 *
 *   GG.sim.quadDecor.creer({ THREE, renderer, scene, donnees, paquets, sol, carte, qualite, heure, meteo, depart, progres }) → Promise<D>
 *       donnees : GG.sim.charge.jeu('quad') ; paquets : GG.sim.quadCharge.jeu({carte}) ; sol : S de quad-sol.js, tiré de « carte » (facultative : relue sinon)
 *       depart {x, z} ; qualite 'eco' | 'normale' | 'haute' ; progres(part 0..1, texte)
 *   D.monde                     le monde commun, tel que rendu par monde.js ; D.monde.hauteur suit ici le terrain fin
 *   D.fenetre                   la fenêtre fine sur la carte graphique (js/sim/quad-fenetre.js), à passer à quad-nature.js
 *   D.nature                    à remplir par la partie une fois quad-nature.js créé : D.nature = n (n.ombres(x, z, r) est appelé, s’il existe, avant de refaire
 *                               les ombres proches : la nature y range ses modèles sur r mètres autour, même hors du champ)
 *   D.habiller(mat, options)    brume, ombres du relief, des nuages et des arbres, ciel assombri sous le couvert, phares ; mêmes options que monde.habiller
 *   D.maj(dt, camera, sujet)    une fois par image, après la physique et S.fenetre.suivre(…), avant le rendu ; appelle monde.maj ;
 *                               sujet {x, y, z, cap (degrés)}, facultatif : sinon la caméra
 *   D.roue(i, etat, vehicule), D.effet(nom, x, y, z, force, dx, dy, dz)      confiés à quad-effets.js
 *   D.phares(x, y, z, dx, dy, dz, force)      deux phares vus comme un seul ; force 0 : éteints, 14 : pleins phares
 *   D.preparer(x, z) → Promise                tout est net autour de ce point, eau comprise (avant un fondu d’ouverture, après une reprise plus loin)
 *   D.ombresFixes()                           refait les ombres proches (un arbre abattu, un obstacle posé)
 *   D.stats() → {appels, triangles, caches, carreaux, megaoctets, postes:{nom: Mo}, ms}      D.detruire()
 *   D.horizon.actif = false                   montre aussi ce que l’horizon cache (pour les essais)
 *   D.gabarit(demiLargeur, demiLongueur, garde)   taille du véhicule, pour l’ombre douce sous sa caisse (Sanglier par défaut)
 *   D.matieres = {uniformes, glsl, couche(n)}    les matières du sol, pour les roches (voir QUAD_MATIERE plus bas)
 *
 *   Objets posés dans la scène :
 *     mesh.userData.fixe = true et castShadow = false   projette dans la carte d’ombres proche, refaite tous les neuf mètres (arbres, roches, murs)
 *     castShadow = true                                 projette à chaque image dans l’ombre fine du monde commun, 24 m autour du véhicule (ce qui bouge)
 *
 * IDÉES DIRECTRICES
 *   1. Un seul maillage. Des carreaux de 16 × 16 mailles, tous le même modèle répété, choisis par un arbre de carrés : 12,5 cm près des roues, 32 m au bord. Un sommet
 *      n’avance qu’avec la grille du monde, et glisse vers la grille suivante avant qu’elle ne le remplace : ni trou, ni saut, ni nage.
 *   2. Les hauteurs viennent de deux textures, et de rien d’autre : la fenêtre fine de la physique (une roue ne flotte jamais), puis le relief laser au mètre.
 *   3. La lumière est faite d’avance quand elle le peut : l’ombre des montagnes et des bois par un balayage dans le sens du soleil (une passe, au processeur), l’éclairement
 *      du lointain dans la photo elle-même (une texture, deux canaux : clarté, soleil). Au loin, un point coûte trois lectures.
 *   4. La couleur moyenne vient toujours de la photo aérienne ; la matière n’apporte que ses écarts à sa propre moyenne. Rien ne change donc de teinte
 *      quand on approche. Sous les arbres et sur l’eau, la photo ne montre pas le sol : on y met la teinte des clairières voisines.
 *   5. Deux matières se mêlent par la hauteur : les pierres de l’une percent la terre de l’autre.
 *   6. Ce que l’horizon cache ne se dessine pas : tuiles, maisons et forêts derrière une crête s’éteignent, une vallée ne paie pas le pays entier.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  /* ================================================================== 1. niveaux de qualité */
  /*
   * maille : rayon (m) où règne la maille de 12,5 cm ; chaque niveau suivant va deux fois plus loin
   * photo, chroma, matiere, semis : côtés des textures ; vignettes : distance (m) d’où une tuile de photo du monde commun se réduit à 256 points (32 m l’un : deux pixels)
   * ombre : côté de la carte d’ombres proche ; demi : ce qu’elle couvre autour du véhicule (m)
   * detail : distance (m) où les matières s’effacent derrière la photo ; aniso : filtrage des matières
   */
  var NIVEAUX = {
    'quad-eco': { maille: 5, photo: 1024, chroma: 512, matiere: 256, semis: 256, vignettes: 9000, ombre: 0, demi: 0, detail: 110, aniso: 2, eco: true },
    'quad-normale': { maille: 6, photo: 2048, chroma: 1024, matiere: 512, semis: 384, vignettes: 10500, ombre: 1024, demi: 30, detail: 260, aniso: 4 },
    'quad-haute': { maille: 8.5, photo: 2048, chroma: 1024, matiere: 512, semis: 512, vignettes: 14000, ombre: 2048, demi: 44, detail: 340, aniso: 8 }
  };
  /* les mêmes noms dans les tables du monde et du décor communs : loin du carré, on n’a besoin que d’un horizon */
  var MONDES = {
    'quad-eco': { portee: 1400, hd: 0, pres: 1, dhd: 0, dpres: 5000, aniso: 2, ombre: 0, grain: 256, env: 64, loin: 1024, mo: 74 },
    'quad-normale': { portee: 1700, hd: 0, pres: 2, dhd: 0, dpres: 6000, aniso: 4, ombre: 768, grain: 512, env: 128, loin: 768, mo: 78 },
    'quad-haute': { portee: 3000, hd: 0, pres: 4, dhd: 0, dpres: 9000, aniso: 8, ombre: 1024, grain: 512, env: 192, loin: 1536, mo: 120 }
  };
  var DECORS = {
    'quad-eco': { bati: 200, batiMax: 1800, arbres: 560, densite: 6, atlas: 96, nuage: 128, nuages: 26, bouffees: 8, bateaux: 0, autos: 0, lampes: 0.4, pluie: 500, ombres: 0, ombresRes: 0 },
    'quad-normale': { bati: 270, batiMax: 2600, arbres: 900, densite: 9, atlas: 128, nuage: 160, nuages: 36, bouffees: 10, bateaux: 0, autos: 0, lampes: 0.6, pluie: 900, ombres: 0, ombresRes: 0 },
    'quad-haute': { bati: 420, batiMax: 5200, arbres: 1300, densite: 12, atlas: 192, nuage: 192, nuages: 48, bouffees: 12, bateaux: 0, autos: 0, lampes: 0.8, pluie: 1300, ombres: 0, ombresRes: 0 }
  };
  function niveau(q) { q = 'quad-' + String(q || 'normale').replace(/^quad-/, ''); return NIVEAUX[q] ? q : 'quad-normale'; }
  function inscrire(table, niveaux) { var k; if (table) for (k in niveaux) if (!table[k]) table[k] = niveaux[k]; }

  var BAS = 30;                                                /* le relief commun descend de 30 m sous le carré */
  var RACCORD = 40;                                            /* m : sur le bord, le terrain fin rejoint le relief commun (hors de la limite roulable) */
  var N = 16, NIVEAU_MAX = 8;                                  /* carreaux de 16 mailles, de 12,5 cm (0) à 32 m (8) */
  var PAS_SEMIS = 48;                                          /* m couverts par la texture des cimes, et par celle des pierres et des touffes */
  var PAS_BRUIT = 24;                                          /* m couverts par la texture de bruit */
  var SOLEIL = 0.0047;                                         /* demi-largeur du soleil, en radians : la pénombre s’élargit d’autant par mètre */

  /* ================================================================== 2. nuanceurs */
  /*
   * Le jour en un point du monde, le même pour le sol, les roches, les arbres et les machines.
   *   uBal    : balayage du soleil, un point tous les 2,5 m : r, v = part du soleil au sol, relief seul puis relief et bois ;
   *             b, a = hauteur de l’ombre au-dessus du sol, mêmes cas : valeur × 64 − 8 (m)
   *   uTeinte : r, v = chrominance de la photo ; b = ouverture du ciel ; a = hauteur des bois (0,125 m par pas)
   * Les positions se comptent depuis le coin du carré : à 28 km de l’origine du monde, un nombre à virgule de la carte graphique ne vaut que 2 mm près.
   */
  var G_JOUR_U = [
    'uniform highp sampler2D uBal;',
    'uniform highp sampler2D uTeinte;',
    'uniform highp isampler2D uRel;',
    'uniform vec4 uRelU;',                                     // unité, zéro, dernier nœud, 1 / côté du carré
    'uniform vec4 uCarre;',                                    // x0, z0, côté, rayon du premier niveau
    'uniform vec3 uOeil;',                                     // caméra : x et z depuis le coin, y vrai
    'uniform vec4 uBalD;',                                     // décalage de lecture vers le soleil (part du carré) ; 1 si les arbres sont des modèles
    'uniform vec4 uFixeR;'                                     // carte d’ombres proche : centre depuis le coin, demi-côté, 1 si elle existe
  ].join('\n');
  var G_JOUR = [
    'float qNoeud( const in ivec2 n ) { return float( texelFetch( uRel, clamp( n, ivec2( 0 ), ivec2( int( uRelU.z ) ) ), 0 ).r ) * uRelU.x + uRelU.y; }',
    /* part des vrais modèles : 1 là où la carte d’ombres proche fait foi */
    'float qPres( const in vec2 g ) { vec2 d = abs( g - uFixeR.xy ); return uFixeR.w * uBalD.z * ( 1.0 - smoothstep( 0.78, 0.96, max( d.x, d.y ) / uFixeR.z ) ); }',
    /* rend la part du soleil et l’ouverture du ciel au point p (x et z depuis le coin, y vrai) */
    'vec2 qJour( const in vec3 p ) {',
    '  vec3 q = vec3( p.x + uCarre.x, p.y, p.z + uCarre.y );',
    '  vec2 j = vec2( mOmbreNuages( q ) * mOmbreRelief( q + vec3( 0.0, 2.0, 0.0 ) ), 1.0 );',
    '  if ( p.x < 0.0 || p.z < 0.0 || p.x > uCarre.z || p.z > uCarre.z ) return j;',
    '  float y = p.y - qNoeud( ivec2( p.xz + 0.5 ) );',
    '  vec4 b = textureLod( uBal, p.xz * uRelU.w + uBalD.xy, 0.0 ), t = textureLod( uTeinte, p.xz * uRelU.w, 0.0 );',
    '  float a = mix( b.a, b.b, qPres( p.xz ) ) * 64.0 - 8.0, c = t.a * 31.875;',
    '  j.x *= smoothstep( a - 1.2, a + 1.6, y );',
    '  j.y = t.b * mix( 1.0, 0.42 + 0.58 * clamp( y / max( c, 0.1 ), 0.0, 1.0 ), smoothstep( 1.5, 5.0, c ) );',
    '  return j;',
    '}'
  ].join('\n');
  /* ombres comparées par la carte graphique elle-même : un point de lecture en vaut quatre */
  var G_OMBRES_U = [
    '#ifdef Q_FIXE',
    'uniform highp sampler2DShadow uFixe;',
    'uniform vec4 uFixeP;',                                    // 1 / côté, écart de profondeur
    '#endif',
    '#ifdef Q_FINE',
    'uniform highp sampler2DShadow uFine;',
    'uniform vec4 uFineP;',
    '#endif'
  ].join('\n');
  var G_OMBRES = [
    'float qCarte( const in highp sampler2DShadow t, const in vec3 o, const in vec2 e, const in bool pres ) {',
    '  vec2 d = abs( o.xy - 0.5 ); float m = max( d.x, d.y );',
    '  if ( m > 0.497 || o.z >= 1.0 ) return 1.0;',
    '  float z = o.z - e.y, s;',
    '  if ( pres ) s = 0.25 * ( texture( t, vec3( o.xy + vec2( -0.42, -0.95 ) * e.x, z ) ) + texture( t, vec3( o.xy + vec2( 0.95, -0.42 ) * e.x, z ) )',
    '    + texture( t, vec3( o.xy + vec2( 0.42, 0.95 ) * e.x, z ) ) + texture( t, vec3( o.xy + vec2( -0.95, 0.42 ) * e.x, z ) ) );',
    '  else s = texture( t, vec3( o.xy, z ) );',
    '  return mix( s, 1.0, smoothstep( 0.44, 0.497, m ) );',
    '}'
  ].join('\n');
  /*
   * Un téléphone, comme l’œil, comprime la lumière et non la matière : l’ombre s’éclaircit, la pierre y garde tout son dessin. e : lumière reçue, l : distance.
   * uReglage.w = 1 / lumière d’un sol dégagé en plein soleil à cette heure. Au loin on retrouve la lumière du monde commun.
   */
  var G_OEIL = [
    'float qOeil( const in vec3 e, const in float l ) {',
    '  return mix( pow( clamp( dot( e, vec3( 0.2126, 0.7152, 0.0722 ) ) * uReglage.w, 0.025, 1.0 ), - 0.33 ), 1.0, smoothstep( 250.0, 900.0, l ) );',
    '}',
    /* le ciel du monde commun est réglé pour être vu d’avion : cinq fois plus de bleu que de rouge. Près du sol, celui d’un vrai ciel clair (deux fois), et ce que les pentes au soleil renvoient */
    'vec3 qCiel( const in vec3 e, const in float l ) {',
    '  return mix( mix( vec3( dot( e, vec3( 0.2126, 0.7152, 0.0722 ) ) ), e, 0.5 ) * vec3( 1.26, 1.20, 1.14 ), e, smoothstep( 250.0, 900.0, l ) );',
    '}'
  ].join('\n');
  /* deux phares, côte à côte, vus comme un seul pinceau large et bas */
  var G_PHARES_U = 'uniform vec4 uPhares;\nuniform vec3 uPharesD;';       // position dans le monde, force ; direction
  var G_PHARES = [
    'float qPhares( const in vec3 q, const in float l ) {',                 // q : du phare au point, l : sa longueur
    '  vec3 d = q / l; float av = dot( d, uPharesD );',
    '  if ( av < 0.2 ) return 0.0;',
    '  vec3 c = normalize( vec3( - uPharesD.z, 0.0, uPharesD.x ) ), h = cross( c, uPharesD );',
    '  float x = dot( d, c ) / av, y = dot( d, h ) / av;',
    '  float large = exp( - x * x * 2.6 ) * ( 1.0 - smoothstep( 0.02, 0.20, y ) ) * ( 0.10 + 0.90 * exp( - y * y * 16.0 ) ), fort = exp( - x * x * 22.0 - ( y + 0.03 ) * ( y + 0.03 ) * 90.0 );',
    '  return uPhares.w * ( large * 0.55 + fort * 1.6 ) / ( 0.35 + l * l * 0.012 );',
    '}'
  ].join('\n');

  /* ---- sommets du sol ---- */
  function solV(g) { return [
    'uniform vec4 uGrille;',                                   // relief commun : nx − 1, nz − 1, pas, portée
    'uniform highp sampler2D uHaut;',
    'uniform highp sampler2D uFenH;', 'uniform sampler2D uBruit;', 'uniform sampler2D uSolT;',
    'uniform vec4 uFenR;',                                     // centre depuis le coin, rayons entre lesquels la fenêtre fine s’efface
    'uniform vec3 uSujet;',                                    // véhicule : x et z depuis le coin, y vrai
    'uniform vec4 uCouv;',                                     // bois en relief : début et fin de la montée (m), part de leur hauteur
    'uniform mat4 uFixeM;', 'uniform mat4 uFineM;',            // de « point moins caméra » aux cartes d’ombres
    'attribute vec3 aCase;',                                   // coin et maille, en pas de 12,5 cm
    'varying vec3 vRel;', 'varying vec2 vP;', 'varying vec3 vN;', 'varying vec3 vT;', 'varying vec3 vC;', 'varying vec3 vJ;', 'varying vec3 vFixe;', 'varying vec3 vFine;', 'varying vec4 vTe;', 'varying vec4 vSo;', 'varying vec2 vBal;',
    '#include <common>',
    g.uniformes, g.brume, g.ombreUniformes, g.ombre, G_JOUR_U, G_JOUR,
    'float relief( const in vec2 g ) {',
    '  vec2 b = floor( g ), f = g - b; ivec2 n = ivec2( b );',
    '  float h = qNoeud( n );',
    '  if ( f.x + f.y == 0.0 ) return h;',
    '  return mix( mix( h, qNoeud( n + ivec2( 1, 0 ) ), f.x ), mix( qNoeud( n + ivec2( 0, 1 ) ), qNoeud( n + 1 ), f.x ), f.y );',
    '}',
    'float dansFenetre( const in vec2 g ) { return 1.0 - smoothstep( uFenR.z, uFenR.w, distance( g, uFenR.xy ) ); }',
    /* le relief commun, tel que ses propres triangles le montrent ici */
    'float commun( const in vec2 g ) {',
    '  vec2 w = ( g + uCarre.xy - mZone.xy ) / uGrille.z, b = floor( w ), f = w - b; ivec2 n = ivec2( b ), m = ivec2( uGrille.xy );',
    '  float h0 = texelFetch( uHaut, min( n, m ), 0 ).r, h2 = texelFetch( uHaut, min( n + 1, m ), 0 ).r, h;',
    '  if ( f.y >= f.x ) { h = texelFetch( uHaut, min( n + ivec2( 0, 1 ), m ), 0 ).r; return h0 + ( h - h0 ) * f.y + ( h2 - h ) * f.x; }',
    '  h = texelFetch( uHaut, min( n + ivec2( 1, 0 ), m ), 0 ).r; return h0 + ( h - h0 ) * f.x + ( h2 - h ) * f.y;',
    '}',
    'float hauteur( const in ivec2 p, const in int s ) {',
    '  vec2 g = vec2( p ) * 0.125;',
    '  float h;',
    '  if ( s >= 8 ) h = qNoeud( p >> 3 );',
    '  else {',
    '    float k = dansFenetre( g );',
    '    h = k < 1.0 ? relief( g ) : 0.0;',
    '    if ( k > 0.0 ) h = mix( h, texelFetch( uFenH, p & 511, 0 ).r, k );',
    '  }',
    '  vec2 e = min( g, uCarre.zz - g ); float bord = min( e.x, e.y );',
    '  if ( bord < ' + RACCORD.toFixed(1) + ' ) {',
    /* au bord même, on ne lit que des nœuds qui n’ont pas été abaissés ; l’écart s’efface en quarante mètres */
    '    vec2 a = clamp( g, vec2( 0.0 ), uCarre.zz ), c = min( a, uCarre.zz - a );',
    '    a = c.x < c.y ? vec2( a.x < uCarre.z * 0.5 ? 0.0 : uCarre.z, a.y ) : vec2( a.x, a.y < uCarre.z * 0.5 ? 0.0 : uCarre.z );',
    '    h += ( commun( a ) - relief( a ) ) * ( 1.0 - smoothstep( 0.0, ' + RACCORD.toFixed(1) + ', bord ) );',
    '  }',
    '  return h;',
    '}',
    'void main() {',
    '  int s = int( aCase.z + 0.5 );',
    '  ivec2 p = ivec2( aCase.xy + 0.5 ) + ivec2( position.xy + 0.5 ) * s;',
    '  float h = hauteur( p, s ), d = 0.0;',
    '  for ( int n = 0; n < ' + (NIVEAU_MAX + 1) + '; n ++ ) {',
    '    vec3 w = vec3( float( p.x ) * 0.125, h, float( p.y ) * 0.125 );',
    '    d = distance( w, uOeil );',
    '    float k = clamp( ( min( d, distance( w, uSujet ) ) / ( uCarre.w * float( s ) ) - 0.70 ) / 0.27, 0.0, 1.0 );',
    '    if ( s >= ' + (1 << NIVEAU_MAX) + ' ) break;',
    '    ivec2 o = ( p / s ) & 1;',
    '    if ( k < 1.0 ) {',
    '      if ( k > 0.0 && o.x + o.y > 0 ) h = mix( h, 0.5 * ( hauteur( p - o * s, s ) + hauteur( p + o * s, s ) ), k );',
    '      break;',
    '    }',
    '    p -= o * s; s *= 2; h = hauteur( p, s );',
    '  }',
    '  vec3 q = vec3( float( p.x ) * 0.125, h, float( p.y ) * 0.125 );',
    /* pente du relief, à l’échelle de la maille */
    '  float e = max( 1.0, float( s ) * 0.125 );',
    '  vN = vec3( relief( q.xz - vec2( e, 0.0 ) ) - relief( q.xz + vec2( e, 0.0 ) ), 2.0 * e, relief( q.xz - vec2( 0.0, e ) ) - relief( q.xz + vec2( 0.0, e ) ) );',
    /* au loin, les bois ont leur épaisseur */
    '  if ( d > uCouv.x ) q.y += textureLod( uTeinte, q.xz * uRelU.w, clamp( log2( d / ( uCarre.w * 18.0 ) ), 0.0, 4.0 ) ).a * 31.875 * uCouv.z * smoothstep( uCouv.x, uCouv.y, d );',
    '  vRel = q - uOeil; vP = q.xz;',
    '  vec3 monde = vec3( q.x + uCarre.x, q.y + 2.0, q.z + uCarre.y );',
    '  vT = mTraverse( vRel, uOeil.y ); vC = mCielDe( normalize( vRel ) ) * ( 1.0 - vT );',
    '  vJ = vec3( mOmbreNuages( monde ) * mOmbreRelief( monde ), s <= 8 ? dansFenetre( q.xz ) : 0.0, textureLod( uBruit, q.xz * 0.0037, 0.0 ).a );',
    /* ce dont le grain, 2,5 à 5 m, est plus gros que la maille : lu ici une fois, plutôt qu’à chaque point de l’écran */
    '  vec2 uv = q.xz * uRelU.w; vTe = textureLod( uTeinte, uv, 0.0 ); vSo = textureLod( uSolT, uv, 0.0 ); vBal = textureLod( uBal, uv, 0.0 ).rg;',
    '  vFixe = vec3( 0.0 ); vFine = vec3( 0.0 );',
    '#ifdef Q_FIXE',
    '  vFixe = ( uFixeM * vec4( vRel, 1.0 ) ).xyz;',
    '#endif',
    '#ifdef Q_FINE',
    '  vFine = ( uFineM * vec4( vRel, 1.0 ) ).xyz;',
    '#endif',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 );',
    '}'
  ].join('\n'); }

  /* ---- les matières : deux tableaux de textures, une couche par nature présente sur la carte ---- */
  /*
   * QUAD_MATIERE. uMatA : clarté, hauteur, normale x, normale y ; uMatB : chrominance (2), rugosité, creux.
   *   uMatP[c] = 1 / taille du carreau (m), relief (m), étendue des normales, part que l’eau fonce ; uMatM[c] : couleur moyenne, part du semis de pierres et de touffes ;
   *   uMatG[c] : couleur et clarté moyennes de la texture elle-même ; uMatR[c] : confiance en la photo pour la teinte, 1 si la matière est dure, rugosité moyenne, 1 si elle est minérale. c = couche ; D.matieres.couche(n) la donne pour la nature n.
   *   qMatiere(c, u, dx, dy, r, loin, m) : u en mètres dans le plan où la matière est posée (y vers le bas de l’image), dx, dy ses dérivées à l’écran, r un bruit lent (0..1)
   *   qui choisit le décalage ; loin : −1 au ras de la matière (grain plus fin), 0 à quatre mètres, 1 à trente (le même dessin en grand), 2 à cent trente. Rend m.c (couleur relative à la moyenne), m.h (hauteur 0..1),
   *   m.s (pente le long de u.x et de u.y), m.r (rugosité), m.a (creux : 1 à l’air libre)
   */
  var G_MATIERE_U = [
    'uniform mediump sampler2DArray uMatA;', 'uniform mediump sampler2DArray uMatB;',
    'uniform vec4 uMatP[ Q_COUCHES ];', 'uniform vec4 uMatM[ Q_COUCHES ];', 'uniform vec4 uMatG[ Q_COUCHES ];', 'uniform vec4 uMatR[ Q_COUCHES ];',
    'struct QMatiere { vec3 c; float h; vec2 s; float r; float a; };'
  ].join('\n');
  var G_COULEUR = [
    'vec3 qLin( const in vec3 c ) { return c * ( c * ( c * 0.305306011 + 0.682171111 ) + 0.012522878 ); }',
    'vec3 qRvb( const in float y, const in vec2 c ) { vec2 k = c - 0.50196; float t = y - k.y; return qLin( max( vec3( t + k.x, y + k.y, t - k.x ), vec3( 0.0 ) ) ); }',
    'float qClarte( const in vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }',
    /* la photo, ramenée à un vrai pouvoir réfléchissant : même courbe, mêmes verts que monde.js, pour que rien ne change au bord du carré */
    'vec3 qCourbe( const in vec3 p ) {',
    '  float so = p.r + p.g + p.b + 1e-4, veg = 0.9 * smoothstep( 0.0, 0.12, ( 2.0 * p.g - p.r - p.b ) / so ) * ( 1.0 - 0.75 * smoothstep( 0.33, 0.75, so ) );',
    '  vec3 a = p * mix( vec3( 1.0 ), vec3( 1.10, 1.08, 0.66 ), veg ); a = a / ( 1.0 + 1.15 * a );',
    '  return max( vec3( 0.0 ), mix( vec3( dot( a, vec3( 0.30, 0.59, 0.11 ) ) ), a, 1.16 ) ) * 1.10;',
    '}'
  ].join('\n');
  var G_MATIERE = [
    'void qMatiere( const in int n, const in vec2 u, const in vec2 dx, const in vec2 dy, const in float r, const in float loin, out QMatiere m ) {',
    '  vec4 P = uMatP[ n ]; vec2 g1 = dx * P.x, g2 = dy * P.x, v = u * P.x; float c = float( n );',
    /* des plaques décalées au hasard, cousues par la hauteur : le carreau de deux mètres ne se répète jamais à l’œil */
    '  float l = r * 9.0, i = floor( l ), k = l - i;',
    '  vec2 oa = fract( sin( vec2( 12.9, 78.2 ) * ( i + 1.0 ) ) * 43.7 ), ob = fract( sin( vec2( 12.9, 78.2 ) * ( i + 2.0 ) ) * 43.7 );',
    '  vec4 A = textureGrad( uMatA, vec3( v + oa, c ), g1, g2 );',
    '#ifndef Q_ECO',
    '  if ( k > 0.62 ) {',
    '    vec4 B = textureGrad( uMatA, vec3( v + ob, c ), g1, g2 );',
    '    k = smoothstep( 0.62, 1.0, k ); k = smoothstep( 0.36, 0.64, k + ( B.g - A.g ) * 0.55 * ( 1.0 - abs( 2.0 * k - 1.0 ) ) );',
    '    A = mix( A, B, k );',
    '  } else',
    '#endif',
    '    k = 0.0;',
    '  vec4 T = textureGrad( uMatB, vec3( v + ( k > 0.5 ? ob : oa ), c ), g1, g2 );',
    '  vec2 q = ( A.ba * 2.0 - 1.0 ) * P.z; m.s = vec2( - q.x, q.y ) / sqrt( max( 0.08, 1.0 - dot( q, q ) ) );',
    /* le même dessin, cinq fois plus grand et tourné : ce qu’il reste à voir à trente mètres ; de 1 à 2, le petit s’efface. Au ras du sol (−1 à 0), le même, quatre fois plus fin */
    '#ifndef Q_ECO',
    '  if ( loin < 0.0 ) {',
    '    vec4 G = textureGrad( uMatA, vec3( v * 4.3 + 0.61, c ), g1 * 4.3, g2 * 4.3 );',
    '    q = ( G.ba * 2.0 - 1.0 ) * P.z; m.s -= vec2( - q.x, q.y ) * ( 0.45 * loin ); A.r -= ( G.r - uMatG[ n ].w ) * 0.55 * loin;',
    '  } else if ( loin > 0.0 ) {',
    '    float petit = 1.0 - 0.65 * clamp( loin - 1.0, 0.0, 1.0 ); A.r = mix( uMatG[ n ].w, A.r, petit ); m.s *= petit;',
    '    const mat2 R = mat2( 0.788, 0.616, -0.616, 0.788 ); const float e = 0.187;',
    '    vec4 G = textureGrad( uMatA, vec3( R * v * e + 0.37, c ), R * g1 * e, R * g2 * e );',
    '    q = ( G.ba * 2.0 - 1.0 ) * P.z; m.s += ( vec2( - q.x, q.y ) * R ) * ( 0.55 * min( loin, 1.0 ) );',
    '    A.r += ( G.r - uMatG[ n ].w ) * 0.70 * min( loin, 1.0 ); A.g = mix( A.g, G.g, 0.45 * min( loin, 1.0 ) );',
    '  }',
    '#endif',
    '  m.c = qRvb( A.r, T.rg ) / uMatG[ n ].rgb; m.h = A.g; m.r = T.b; m.a = T.a;',
    '}'
  ].join('\n');

  /* ---- couleur du sol ---- */
  function solF(g) { return [
    '#include <common>',
    g.uniformes, g.brume,
    'uniform vec4 uCarre;', 'uniform vec4 uRelU;', 'uniform vec4 uBalD;', 'uniform vec4 uFixeR;', 'uniform vec4 uCouv;', 'uniform vec3 uOeil;',
    'uniform highp sampler2D uTeinte;', 'uniform highp sampler2D uPhoto;', 'uniform sampler2D uBruit;', 'uniform mediump sampler2DArray uSemis;',
    'uniform highp usampler2D uNat;', 'uniform highp sampler2D uFenN;', 'uniform highp sampler2D uFenL;',
    'uniform vec3 uLumDir;', 'uniform vec3 uLumCoul;', 'uniform vec3 uCielE;', 'uniform vec3 uSolE;', 'uniform float uPluie;', 'uniform float uTemps;', 'uniform float uModele;',
    'uniform vec4 uReglage;',                                  // distance des matières, humidité du jour, part du modelé fin, 1 / lumière du plein jour (voir qOeil)
    'uniform vec4 uCorps;', 'uniform vec4 uCorpsD;',           // véhicule : centre depuis le coin, 1 s’il existe ; cosinus et sinus du cap, demi-largeur, demi-longueur
    'varying vec3 vRel;', 'varying vec2 vP;', 'varying vec3 vN;', 'varying vec3 vT;', 'varying vec3 vC;', 'varying vec3 vJ;', 'varying vec3 vFixe;', 'varying vec3 vFine;', 'varying vec4 vTe;', 'varying vec4 vSo;', 'varying vec2 vBal;',
    G_OMBRES_U, G_PHARES_U, G_MATIERE_U, G_COULEUR, G_OMBRES, G_PHARES, G_OEIL, G_MATIERE,

    /* des quatre points voisins (quatre bits chacun) aux deux matières qui comptent ; t : part de la seconde, 0..0,5 */
    'void deux( const in uint k, const in vec2 f, out int a, out int b, out float t ) {',
    '  ivec4 n = ivec4( k & 15u, ( k >> 4 ) & 15u, ( k >> 8 ) & 15u, k >> 12 );',
    '  a = n.x; b = n.x; t = 0.0;',
    '  if ( n.y == a && n.z == a && n.w == a ) return;',
    '  vec4 w = vec4( ( 1.0 - f.x ) * ( 1.0 - f.y ), f.x * ( 1.0 - f.y ), ( 1.0 - f.x ) * f.y, f.x * f.y );',
    '  vec4 s = vec4( dot( w, vec4( equal( n, n.xxxx ) ) ), dot( w, vec4( equal( n, n.yyyy ) ) ), dot( w, vec4( equal( n, n.zzzz ) ) ), dot( w, vec4( equal( n, n.wwww ) ) ) );',
    '  float m = s.x, q = 0.0;',
    '  if ( s.y > m ) { m = s.y; a = n.y; } if ( s.z > m ) { m = s.z; a = n.z; } if ( s.w > m ) { m = s.w; a = n.w; }',
    '  if ( n.x != a ) { q = s.x; b = n.x; } if ( n.y != a && s.y > q ) { q = s.y; b = n.y; } if ( n.z != a && s.z > q ) { q = s.z; b = n.z; } if ( n.w != a && s.w > q ) { q = s.w; b = n.w; }',
    '  t = q / ( m + q );',
    '}',

    /* le semis : cimes (couche 0) ou pierres et touffes (couche 1), par plaques décalées au hasard */
    'vec4 qSemis( const in float c, const in float e, const in vec2 p, const in vec2 dx, const in vec2 dy, const in float r ) {',
    '  float l = r * 9.0, i = floor( l ), k = l - i; vec2 q = p * e;',
    '  vec4 A = textureGrad( uSemis, vec3( q + fract( sin( vec2( 12.9, 78.2 ) * ( i + 1.0 ) ) * 43.7 ), c ), dx * e, dy * e );',
    '  if ( k > 0.72 ) { vec4 B = textureGrad( uSemis, vec3( q + fract( sin( vec2( 12.9, 78.2 ) * ( i + 2.0 ) ) * 43.7 ), c ), dx * e, dy * e ); A = mix( A, B, smoothstep( 0.4, 0.6, ( k - 0.72 ) * 3.571 + ( B.b - A.b ) * 0.6 * ( 1.0 - k ) * 3.571 ) ); }',
    '  return A;',
    '}',

    'void main() {',
    '  float dist = length( vRel ); vec3 V = vRel / dist, L = uLumDir, Ng = normalize( vN );',
    /* les dérivées se prennent ici, hors de toute branche : dans une branche, elles sont indéfinies */
    '  vec2 p = vP, uv = p * uRelU.w, dx = dFdx( p ), dy = dFdy( p ), gx = dx * uRelU.w, gy = dy * uRelU.w, dh = vec2( dFdx( vRel.y ), dFdy( vRel.y ) );',
    '  float pres = 1.0 - smoothstep( uReglage.x * 0.4, uReglage.x, dist ), kL = smoothstep( 44.0, 64.0, dist );',
    '  vec4 te = vTe, br = vec4( 0.5 );',
    '  if ( dist > 56.0 ) te = textureGrad( uTeinte, uv, gx, gy );',
    '  if ( pres > 0.0 ) br = textureGrad( uBruit, p * ' + (1 / PAS_BRUIT).toFixed(6) + ', dx * ' + (1 / PAS_BRUIT).toFixed(6) + ', dy * ' + (1 / PAS_BRUIT).toFixed(6) + ' );',
    /* à mi-distance, la photo est trop floue et les matières trop fines : pierres, touffes et cimes, semées entre les deux */
    '  vec4 s = vec4( 0.5 ); vec2 c = vec2( 0.0 ); float ks = 0.0; bool haut = false;',
    '  if ( dist > 16.0 && dist < 1500.0 ) {',
    '    float ha = te.a * 31.875, kb = smoothstep( 1.0, 3.0, ha ) * smoothstep( uCouv.x, uCouv.y, dist ); haut = kb > 0.35;',
    '    ks = smoothstep( 16.0, 60.0, dist ) * ( 1.0 - smoothstep( 800.0, 1500.0, dist ) );',
    '    s = qSemis( haut ? 0.0 : 1.0, haut && ha < 4.0 ? ' + (1.9 / PAS_SEMIS).toFixed(6) + ' : ' + (1 / PAS_SEMIS).toFixed(6) + ', p, dx, dy, vJ.z ); c = s.xy * 2.0 - 1.0;',
    '  }',
    /* un léger tremblé ôte à la photo agrandie ses losanges ; plus loin, elle se lit de guingois sur les pierres et les touffes : ses taches prennent leurs contours */
    '  vec2 ph = textureGrad( uPhoto, uv + ( ( br.xy - 0.5 ) * ( pres * 1.6 ) + c * ( 3.2 * ks * kL ) ) * uRelU.w, gx, gy ).rg;',
    '  vec3 al = qCourbe( qRvb( ph.r, te.rg ) ), N = Ng;',
    '  float ouvert = te.b, bois = smoothstep( 1.5, 5.0, te.a * 31.875 ), rug = 0.94, mouille = 0.0, flaque = 0.0, micro = 1.0, creux = 1.0, grains = 0.8, cime = 1.0;',

    '  if ( pres > 0.0 ) {',
    /* ---- quelle matière : la fenêtre fine tout près, la carte à 2 m ailleurs, le passage déchiqueté par un bruit ---- */
    '    int a, b, mur = 0; float t = 0.0, large = 0.22; vec2 fl = vec2( 1.0, 0.5 ), eau = vec2( 0.0 );',
    '    if ( vJ.y > 0.0 ) {',
    '      vec2 w = ( p * 8.0 + 0.5 ) / 512.0; vec4 fn = textureLod( uFenN, w, 0.0 ), lu = textureLod( uFenL, w, 0.0 ); fl = mix( fl, lu.rg, vJ.y ); t = lu.a;',
    '      vec2 n = ( fn.xy * 255.0 - 128.0 ) / 127.0;',
    '      N = normalize( mix( Ng, vec3( n.x, sqrt( max( 0.02, 1.0 - dot( n, n ) ) ), n.y ), vJ.y ) ); eau = fn.zw * vJ.y;',
    '    }',
    '    if ( vJ.y > br.z * 0.90 + 0.05 ) {',
    '      vec4 pv = texelFetch( uFenL, ivec2( floor( p * 8.0 + 0.5 ) ) & 511, 0 ); int k = int( pv.b * 255.0 + 0.5 ); a = k & 15; b = k >> 4;',
    /* là où trois matières se touchent, « tout gravier » s’écrit 0 d’un côté et 1 de l’autre : la part filtrée ne s’éloigne jamais de celle du point voisin */
    '      t = clamp( t, pv.a - 0.18, pv.a + 0.18 );',
    '      if ( t > 0.5 ) { k = a; a = b; b = k; t = 1.0 - t; }',
    '      if ( a == b ) t = 0.0;',
    '    } else {',
    '      large = 0.55; vec2 q = clamp( p * 0.5 + ( br.xy - 0.5 ) * 0.42 + ( br.zx - 0.5 ) * vec2( 0.20, -0.18 ), vec2( 0.0 ), uCarre.zz * 0.5 ), i = floor( q ), f = q - i;',
    '      deux( texelFetch( uNat, ivec2( i ), 0 ).r, f * f * ( 3.0 - 2.0 * f ), a, b, t );',
    '    }',
    '    a = min( a, Q_COUCHES - 1 ); b = min( b, Q_COUCHES - 1 );',
    /* deux sols meubles se mêlent largement, sans dents ; contre la roche ou le bitume, le bord reste net */
    '    large *= 1.0 - max( uMatR[ a ].y, uMatR[ b ].y );',
    /* ---- sol ou paroi : la matière se pose à plat, ou contre le mur ---- */
    '    vec2 u = p, ux = dx, uy = dy;',
    '    if ( N.y + ( br.z - 0.5 ) * 0.20 < 0.66 ) {',
    '      float y = vRel.y + uOeil.y;',
    '      if ( abs( N.x ) > abs( N.z ) ) { u = vec2( p.y, - y ); ux = vec2( dx.y, - dh.x ); uy = vec2( dy.y, - dh.y ); mur = 1; }',
    '      else { u = vec2( p.x, - y ); ux = vec2( dx.x, - dh.x ); uy = vec2( dy.x, - dh.y ); mur = 2; }',
    '    }',
    '    float loin = smoothstep( 11.0, 30.0, dist ) + smoothstep( 30.0, 130.0, dist ) - ( 1.0 - smoothstep( 1.4, 4.5, dist ) ), ep = 0.12 + 0.30 * smoothstep( 15.0, 60.0, dist ) + large;',
    '    QMatiere m; qMatiere( a, u, ux, uy, br.w, loin, m );',
    '    vec4 moy = uMatM[ a ]; float bu = uMatP[ a ].w, foi = uMatR[ a ].x;',
    '#ifdef Q_ECO',
    '    if ( t > 0.20 ) {',
    '#else',
    '    if ( t > 0.06 ) {',
    '#endif',
    '      QMatiere m2; qMatiere( b, u, ux, uy, br.w, loin, m2 );',
    '      float k = smoothstep( - ep, ep, 2.0 * t - 1.0 + ( m2.h - m.h ) * 1.1 * smoothstep( 0.10, 0.36, t ) ), dur = abs( uMatR[ a ].y - uMatR[ b ].y );',
    '      float kd = mix( k, smoothstep( 0.05, 0.95, t ), 0.55 ); moy = mix( moy, uMatM[ b ], kd ); bu = mix( bu, uMatP[ b ].w, k ); foi = mix( foi, uMatR[ b ].x, kd );',
    '      m.c = mix( m.c, m2.c, k ); m.s = mix( m.s, m2.s, k ); m.r = mix( m.r, m2.r, k ); m.a = mix( m.a, m2.a, k ) * ( 1.0 - 1.6 * dur * k * ( 1.0 - k ) ); m.h = mix( m.h, m2.h, k );',
    '    }',
    /* ---- la teinte : la photo, ou ce qu’elle montre des clairières voisines quand un arbre la cache ---- */
    '    float kp = smoothstep( 12.0, 120.0, dist ); vec3 tein = al;',
    '    vec4 so = vSo; so.a *= 1.0 - smoothstep( uCouv.x * 0.5, uCouv.x, dist );',
    '    if ( so.a > 0.0 ) tein = mix( al, qCourbe( qRvb( so.r, so.gb ) ), so.a );',
    /* du vert sur des cailloux : c’est une cime qui déborde, pas le chemin */
    '    foi *= 1.0 - 0.75 * uMatR[ a ].w * smoothstep( 0.02, 0.16, ( 2.0 * tein.g - tein.r - tein.b ) / ( tein.r + tein.g + tein.b + 1e-4 ) );',
    '    float lm = qClarte( moy.rgb ), lt = qClarte( tein ) + 1e-4;',
    '    tein *= mix( clamp( lt, lm * 0.45, lm * 1.80 ) / lt, 1.0, kp );',
    '    tein = mix( moy.rgb, tein, mix( foi, 1.0, kp ) * ( 1.0 - 0.55 * so.a ) ) * ( 0.90 + 0.20 * br.x );',
    '    al = mix( al, tein * m.c, pres );',
    '    vec2 pe = m.s * pres;',
    '    if ( mur == 0 ) N = normalize( vec3( N.x - pe.x * N.y, N.y, N.z - pe.y * N.y ) );',
    '    else if ( mur == 1 ) N = normalize( N + vec3( 0.0, pe.y, - pe.x ) );',
    '    else N = normalize( N + vec3( - pe.x, pe.y, 0.0 ) );',
    '    rug = mix( rug, m.r, pres ); creux = mix( 1.0, 0.30 + 0.70 * m.a, pres );',
    /* ---- sol gorgé d’eau : il fonce, il brille à peine ; l’eau libre ne tient que dans les creux (ornières, cuvettes), d’autant plus haut que le sol est trempé ---- */
    '    float cv = ( fl.y - 0.5 ) * 2.0, tr = max( eau.x, uReglage.y );',
    '    mouille = clamp( tr * ( 1.0 + ( 0.5 - m.h ) * 0.35 + cv * 0.30 ), 0.0, 1.0 );',
    '    if ( mur == 0 ) flaque = smoothstep( 0.24, 0.36, cv + ( 0.5 - m.h ) * 0.30 + ( tr - 0.80 ) * 0.7 ) * smoothstep( 0.45, 0.70, tr ) * smoothstep( 0.90, 0.985, Ng.y );',
    '    al *= 1.0 - 0.50 * mouille * bu;',
    '    al = mix( al, al * vec3( 0.50, 0.47, 0.42 ), flaque );',
    '    ouvert *= ( 1.0 - 0.70 * eau.y ) * clamp( 1.0 - cv * 0.75, 0.35, 1.10 ); micro = fl.x; grains = mix( 0.8, moy.w, pres );',
    '  }',
    /* ---- le semis de mi-distance : modelé et ton ---- */
    '  if ( ks > 0.0 ) {',
    '    if ( haut ) {',
    '      N = normalize( N + vec3( c.x, 0.0, c.y ) * ks ); cime = mix( 1.0, clamp( 1.0 + dot( c, L.xz ) * 1.5, 0.12, 2.0 ), ks ); ouvert *= mix( 1.0, mix( 0.55, 1.30, s.b ), ks );',
    '      al *= mix( vec3( 1.0 ), mix( vec3( 0.90, 0.97, 0.83 ), vec3( 1.38, 1.30, 1.20 ), s.a ) * mix( 0.66, 1.22, s.b ), ks );',
    '    } else {',
    '      ks *= grains * ( 1.0 - 0.8 * bois ); N = normalize( N + vec3( c.x, 0.0, c.y ) * ( 0.8 * ks ) ); cime = 1.0 + dot( c, L.xz ) * ks;',
    '      al *= mix( vec3( 1.0 ), s.a > 0.5 ? vec3( 1.0 + ( s.a - 0.5 ) * 1.3 ) : mix( vec3( 0.52, 0.56, 0.44 ), vec3( 1.0 ), s.a * 2.0 ), ks );',
    '    }',
    '  }',

    /* ---- le soleil ---- */
    '  float dm = dot( Ng, L ), plat = max( L.y, 0.0 ), direct = 0.0, soleil = 0.0, proche = 1.0 - kL;',
    '  if ( kL > 0.0 ) { direct = kL * ph.g * ph.g * cime; soleil = direct; }',
    '  if ( proche > 0.0 ) {',
    '    vec2 dc = abs( p - uFixeR.xy );',
    '    float kq = uFixeR.w * uBalD.z * ( 1.0 - smoothstep( 0.78, 0.96, max( dc.x, dc.y ) / uFixeR.z ) );',
    '    float s = mix( vBal.g, vBal.r, kq ) * micro;',
    '#ifdef Q_FIXE',
    '    if ( kq > 0.0 && s > 0.0 ) s *= mix( 1.0, qCarte( uFixe, vFixe, uFixeP.xy, dist < 16.0 ), kq );',
    '#endif',
    '#ifdef Q_FINE',
    '    if ( s > 0.0 ) s *= qCarte( uFine, vFine, uFineP.xy, dist < 9.0 );',
    '#endif',
    '    float nl = mix( plat, max( dm, 0.0 ), mix( 1.0, uModele, 0.6 ) ) + ( dot( N, L ) - dm ) * uReglage.z;',
    '    soleil += proche * s; direct += proche * s * max( nl, 0.0 );',
    '    ouvert *= mix( 1.0, 0.55, bois * proche );',
    '  }',
    /* ---- sous la machine ---- */
    '  if ( uCorps.w > 0.0 ) {',
    '    vec2 d = p - uCorps.xz;',
    '    if ( dot( d, d ) < 25.0 ) {',
    '      vec2 l = abs( vec2( d.x * uCorpsD.x + d.y * uCorpsD.y, d.y * uCorpsD.x - d.x * uCorpsD.y ) ) - uCorpsD.zw * 0.72;',
    '      float e = length( max( l, 0.0 ) ) + min( max( l.x, l.y ), 0.0 ), hc = max( uCorps.y - vRel.y - uOeil.y, 0.0 );',
    '      ouvert *= 1.0 - 0.72 * ( 1.0 - smoothstep( -0.30, 0.62, e ) ) / ( 1.0 + hc * hc * 1.6 );',
    '#ifndef Q_FINE',
    '      vec2 o = d + L.xz * ( max( hc, 0.55 ) / max( L.y, 0.20 ) ); l = abs( vec2( o.x * uCorpsD.x + o.y * uCorpsD.y, o.y * uCorpsD.x - o.x * uCorpsD.y ) ) - uCorpsD.zw * 0.86;',
    '      e = length( max( l, 0.0 ) ) + min( max( l.x, l.y ), 0.0 ); direct *= smoothstep( -0.05, 0.14, e );',
    '#endif',
    '    }',
    '  }',

    '  al *= mix( 1.0, 0.70, uPluie * ( 1.0 - pres ) );',
    '  vec3 lum = uLumCoul * vJ.x, E = lum * ( direct * 1.12 ) + qCiel( mix( uSolE, uCielE, 0.5 + 0.5 * N.y ), dist ) * ( ouvert * creux );',
    '  E *= qOeil( E, dist );',
    '  vec3 q = vRel + uOeil - uPhares.xyz; float lq = length( q );',
    '  if ( uPhares.w > 0.0 && lq < 160.0 ) E += vec3( 1.0, 0.95, 0.86 ) * ( qPhares( q, lq ) * max( 0.0, dot( N, - q / lq ) * 0.8 + 0.2 * Ng.y ) );',
    '  vec3 col = al * E * RECIPROCAL_PI;',
    /* ---- ce qui brille ---- */
    '  if ( mouille + flaque > 0.05 && dist < 120.0 ) {',
    '    float br2 = smoothstep( 0.35, 0.95, mouille ) * ( 1.0 - 0.72 * rug ), r2 = mix( 0.46, 0.05, flaque );',
    '    vec3 Nb = normalize( mix( mix( Ng, N, 0.6 ), vec3( ( br.x - 0.5 ) * 0.03 * uPluie, 1.0, ( br.y - 0.5 ) * 0.03 * uPluie ), flaque ) ), H = normalize( L - V );',
    '    float nh = max( dot( Nb, H ), 0.0 ), a2 = r2 * r2 * r2 * r2, dd = nh * nh * ( a2 - 1.0 ) + 1.0, fr = 0.02 + mix( 0.30, 0.98, flaque ) * pow( 1.0 - max( dot( Nb, - V ), 0.0 ), 5.0 );',
    '    float bri = max( br2, flaque ); vec3 R = reflect( V, Nb ); R.y = abs( R.y );',
    '    col += lum * ( soleil * bri * min( a2 / ( 12.566 * dd * dd + 1e-6 ), 12.0 ) * max( dot( Nb, L ), 0.0 ) * ( 0.02 + 0.98 * pow( 1.0 - max( dot( H, - V ), 0.0 ), 5.0 ) ) * 4.0 );',
    '    col = mix( col, mCielDe( normalize( R ) ) * mix( 1.0, ouvert, 0.8 ), fr * bri * mix( 0.55, 1.0, flaque ) );',
    '  }',
    '  gl_FragColor = vec4( col * vT + vC, 1.0 );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n'); }

  /* ---- préparations faites par la carte graphique, une fois ou de temps en temps ---- */
  var PLEIN_V = 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
  var G_YCC = 'vec3 qYcc( const in vec3 c ) { return vec3( dot( c, vec3( 0.25, 0.5, 0.25 ) ), ( c.r - c.b ) * 0.5 + 0.50196, ( 2.0 * c.g - c.r - c.b ) * 0.25 + 0.50196 ); }\n';
  /* clarté de la photo (canal rouge), un peu ravivée : à 1,25 m par point, les pierres et les buissons y sont noyés */
  var CLARTE_F = G_YCC + 'uniform sampler2D uImg; uniform vec2 uTaille; float cl( const in vec2 d ) { return qYcc( texture2D( uImg, ( gl_FragCoord.xy + d ) / uTaille ).rgb ).x; }\n' +
    'void main() { float y = cl( vec2( 0.0 ) ), v = ( cl( vec2( 1.2, 0.0 ) ) + cl( vec2( -1.2, 0.0 ) ) + cl( vec2( 0.0, 1.2 ) ) + cl( vec2( 0.0, -1.2 ) ) ) * 0.25; gl_FragColor = vec4( clamp( y + clamp( ( y - v ) * 0.9, -0.12, 0.12 ), 0.0, 1.0 ), 0.0, 0.0, 1.0 ); }';
  var G_RELIEF_P = [
    'uniform highp isampler2D uRel; uniform vec4 uRelU; uniform vec2 uTaille; uniform float uCote;',
    'float noeud( const in ivec2 n ) { return float( texelFetch( uRel, clamp( n, ivec2( 0 ), ivec2( int( uRelU.z ) ) ), 0 ).r ) * uRelU.x + uRelU.y; }'
  ].join('\n');
  /* teinte de la photo, ouverture du ciel (huit azimuts, jusqu’à cent dix mètres), hauteur des bois : les couronnes claires de la photo dépassent, les trouées creusent */
  var TEINTE_F = [
    G_YCC, G_RELIEF_P, 'uniform sampler2D uImg; uniform highp sampler2D uArb;',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / uTaille, p = uv * uCote; vec3 c = qYcc( texture2D( uImg, uv ).rgb );',
    /* les prés de la photo tirent sur le bleu : on leur rend le vert de l’herbe (ni l’eau, ni l’ombre, ni le bord du carré) */
    '  vec2 q = min( p, uCote - p ); float v = c.z - 0.50196;',
    '  c.y = mix( c.y, max( c.y, 0.50196 + 0.6 * v ), smoothstep( 0.020, 0.048, v ) * smoothstep( -0.080, -0.045, c.y - 0.50196 ) * smoothstep( 20.0, 160.0, min( q.x, q.y ) ) );',
    '  float h = noeud( ivec2( p + 0.5 ) ), o = 0.0;',
    '  for ( int k = 0; k < 8; k ++ ) {',
    '    float a = float( k ) * 0.7854 + 0.35, r = 2.6, m = 0.0; vec2 d = vec2( cos( a ), sin( a ) );',
    '    for ( int i = 0; i < 5; i ++ ) { m = max( m, ( noeud( ivec2( p + d * r + 0.5 ) ) - h ) / r ); r *= 2.55; }',
    '    o += 1.0 / ( 1.0 + m * m );',
    '  }',
    '  float ar = texture2D( uArb, ( p * 0.25 + 0.5 ) / 641.0 ).r, l = 0.0;',
    '  for ( int k = 0; k < 8; k ++ ) { float a = float( k ) * 0.7854; l += qYcc( texture2D( uImg, uv + vec2( cos( a ), sin( a ) ) * ( 7.0 / uCote ) ).rgb ).x; }',
    '  ar *= clamp( 0.95 + ( c.x - l * 0.125 ) * 3.2, 0.62, 1.28 );',
    '  gl_FragColor = vec4( c.yz, o * 0.125, min( ar, 1.0 ) );',
    '}'
  ].join('\n');
  /* éclairement du lointain, écrit dans le canal vert de la photo : pente du relief laser et des bois, ombre portée */
  var JOUR_F = [
    G_RELIEF_P, 'uniform highp sampler2D uTeinte; uniform highp sampler2D uBal; uniform vec3 uLumDir; uniform float uModele; uniform float uModeleQ;',
    'float bois( const in vec2 p ) { return textureLod( uTeinte, p / uCote, 0.0 ).a * 31.875; }',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / uTaille, p = uv * uCote, b = floor( p ), f = p - b; ivec2 n = ivec2( b );',
    '  float h0 = noeud( n ), h1 = noeud( n + ivec2( 1, 0 ) ), h2 = noeud( n + ivec2( 0, 1 ) ), h3 = noeud( n + 1 );',
    '  vec2 g = vec2( mix( h1 - h0, h3 - h2, f.y ), mix( h2 - h0, h3 - h1, f.x ) );',
    '  g += vec2( bois( p + vec2( 2.5, 0.0 ) ) - bois( p - vec2( 2.5, 0.0 ) ), bois( p + vec2( 0.0, 2.5 ) ) - bois( p - vec2( 0.0, 2.5 ) ) ) * 0.17;',
    '  vec3 N = normalize( vec3( - g.x, 1.0, - g.y ) ); vec2 e = min( p, uCote - p );',
    '  float c = bois( p ), k = mix( uModele, uModeleQ, smoothstep( 20.0, 160.0, min( e.x, e.y ) ) );',
    '  vec4 s = textureLod( uBal, uv, 0.0 ); float a = s.a * 64.0 - 8.0;',
    '  float v = mix( s.g, smoothstep( a - 1.2, a + 1.6, c * 0.95 ), smoothstep( 1.0, 3.5, c ) );',
    '  gl_FragColor = vec4( 0.0, sqrt( clamp( v * mix( max( uLumDir.y, 0.0 ), max( dot( N, uLumDir ), 0.0 ), k ), 0.0, 1.0 ) ), 0.0, 1.0 );',
    '}'
  ].join('\n');
  /*
   * Lumière fine de la fenêtre : part du soleil (on remonte son rayon sur trois mètres et demi : talus, bosses, ornières), relief en creux ou en bosse
   * (0,5 : plat), les deux matières du lieu (quatre bits chacune, la plus petite d’abord) et la part de la seconde. Deux matières meubles se mêlent sur un
   * demi-mètre ; dès que l’une est dure (roche, bitume), le bord reste net. Rangées par ordre, elles sont les mêmes des deux côtés d’une frontière : la part peut
   * alors se lire filtrée.
   */
  var FIN_V = [
    'attribute vec2 aBloc;',
    'void main() { gl_Position = vec4( ( aBloc + position.xy ) / ' + (512 / 64).toFixed(1) + ' * 2.0 - 1.0, 0.0, 1.0 ); }'
  ].join('\n');
  var FIN_F = [
    'uniform highp sampler2D uFenH; uniform highp sampler2D uFenT; uniform ivec2 uCoin; uniform vec3 uLumDir; uniform int uCouche[ 32 ];',
    'float lire( const in ivec2 p ) { return texelFetch( uFenH, p & 511, 0 ).r; }',
    'float entre( const in vec2 g ) { vec2 b = floor( g ), f = g - b; ivec2 n = ivec2( b ); return mix( mix( lire( n ), lire( n + ivec2( 1, 0 ) ), f.x ), mix( lire( n + ivec2( 0, 1 ) ), lire( n + 1 ), f.x ), f.y ); }',
    'int couche( const in ivec2 p ) { return uCouche[ int( texelFetch( uFenT, p & 511, 0 ).r * 255.0 + 0.5 ) & 31 ]; }',      // + 16 : matière dure
    'void main() {',
    '  ivec2 t = ivec2( gl_FragCoord.xy ), p = uCoin + ( ( t - uCoin ) & 511 ), q; float h = lire( t ), a = 0.0, b = 0.0, n = 0.0, m = 0.0;',
    '  for ( int k = 0; k < 8; k ++ ) {',
    '    float w = float( k ) * 0.7854; vec2 d = vec2( cos( w ), sin( w ) );',
    '    q = p + ivec2( floor( d * 2.4 + 0.5 ) ) - uCoin; if ( q.x >= 0 && q.y >= 0 && q.x < 512 && q.y < 512 ) { a += lire( q + uCoin ); n += 1.0; }',
    '    q = p + ivec2( floor( d * 6.5 + 0.5 ) ) - uCoin; if ( q.x >= 0 && q.y >= 0 && q.x < 512 && q.y < 512 ) { b += lire( q + uCoin ); m += 1.0; }',
    '  }',
    '  float cr = clamp( 0.5 + ( a / max( n, 1.0 ) - h ) * 3.0 + ( b / max( m, 1.0 ) - h ) * 1.6, 0.0, 1.0 );',
    '  float hz = max( length( uLumDir.xz ), 0.02 ), tg = uLumDir.y / hz, s = 0.13, o = 0.0; vec2 dir = uLumDir.xz / hz, gp = vec2( p );',
    '  for ( int i = 0; i < 11; i ++ ) {',
    '    vec2 r = gp + dir * ( s * 8.0 ), l = r - vec2( uCoin ); if ( l.x < 0.0 || l.y < 0.0 || l.x > 510.0 || l.y > 510.0 ) break;',
    '    o = max( o, ( entre( r ) - h - s * tg - 0.008 ) / ( 0.018 + 0.030 * s ) ); s *= 1.38;',
    '  }',
    '  float net[ 16 ], flou[ 16 ]; int c0 = couche( t ), c, dures = 0; for ( int i = 0; i < 16; i ++ ) { net[ i ] = 0.0; flou[ i ] = 0.0; }',
    '  dures |= ( c0 >> 4 ) << ( c0 & 15 ); c0 &= 15; net[ c0 ] = 2.0; flou[ c0 ] = 2.0; float ra = 1.0, po = 1.0;',
    '  for ( int k = 0; k < 40; k ++ ) {',
    '    float w = float( k ) * 0.7854 + float( k >> 3 ) * 0.39; q = p + ivec2( floor( vec2( cos( w ), sin( w ) ) * ra + 0.5 ) ) - uCoin;',
    '    if ( q.x >= 0 && q.y >= 0 && q.x < 512 && q.y < 512 ) { c = couche( q + uCoin ); dures |= ( c >> 4 ) << ( c & 15 ); c &= 15; flou[ c ] += po; if ( k < 8 ) net[ c ] += 0.5; }',
    '    if ( ( k & 7 ) == 7 ) { ra += 1.1; po *= 0.72; if ( k == 31 ) po = 0.0001; }',
    '  }',
    '  int c1 = c0; float g = 0.0; for ( int i = 0; i < 16; i ++ ) if ( i != c0 && flou[ i ] > g ) { g = flou[ i ]; c1 = i; }',
    '  float part = 0.5; if ( c1 != c0 ) { part = ( dures >> c0 & 1 ) + ( dures >> c1 & 1 ) > 0 ? net[ c1 ] / ( net[ c0 ] + net[ c1 ] ) : g / ( flou[ c0 ] + g ); if ( c1 < c0 ) part = 1.0 - part; }',
    '  gl_FragColor = vec4( 1.0 - clamp( o, 0.0, 1.0 ), cr, float( min( c0, c1 ) | ( max( c0, c1 ) << 4 ) ) / 255.0, part );',
    '}'
  ].join('\n');
  /* une couche de matière : carreau de couleur (512²) et quatre carreaux gris rangés deux par deux dans une image de 1 024² (normale x, normale y ; hauteur, rugosité) */
  var MAT_F = [
    G_YCC, 'uniform sampler2D uCoul; uniform sampler2D uGris; uniform int uPasM; uniform bool uSeconde;',
    'float gris( const in ivec2 p, const in ivec2 q ) { return texelFetch( uGris, ( p & 511 ) + q, 0 ).r; }',
    'void main() {',
    '  ivec2 p = ivec2( gl_FragCoord.xy ) * uPasM; vec3 c = vec3( 0.0 ); vec4 g = vec4( 0.0 );',
    '  for ( int j = 0; j < uPasM; j ++ ) for ( int i = 0; i < uPasM; i ++ ) {',
    '    ivec2 q = p + ivec2( i, j ); c += texelFetch( uCoul, q & 511, 0 ).rgb;',
    '    g += vec4( gris( q, ivec2( 0 ) ), gris( q, ivec2( 512, 0 ) ), gris( q, ivec2( 0, 512 ) ), uSeconde ? gris( q, ivec2( 512 ) ) : 0.0 );',
    '  }',
    '  float n = float( uPasM * uPasM ); c = qYcc( c / n ); g /= n;',
    '  if ( ! uSeconde ) { gl_FragColor = vec4( c.x, g.z, g.x, g.y ); return; }',
    /* le creux : plus bas que ses voisins, à deux distances */
    '  float m = 0.0, l = 0.0;',
    '  for ( int k = 0; k < 8; k ++ ) { float a = float( k ) * 0.7854; vec2 d = vec2( cos( a ), sin( a ) ); m += gris( p + ivec2( d * 9.0 ), ivec2( 0, 512 ) ); l += gris( p + ivec2( d * 26.0 ), ivec2( 0, 512 ) ); }',
    '  gl_FragColor = vec4( c.y, c.z, g.w, clamp( 1.0 - max( m * 0.125 - g.z, 0.0 ) * 2.2 - max( l * 0.125 - g.z, 0.0 ) * 1.3, 0.25, 1.0 ) );',
    '}'
  ].join('\n');

  /* ================================================================== 3. outils */
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function maintenant() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }
  function copie(o) { var r = {}, k; for (k in o) r[k] = o[k]; return r; }
  function fermer(i) { if (i && i.close) { try { i.close(); } catch (e) { /* image partagée */ } } }
  /* travaux {n, f(i)} faits l’un après l’autre, en rendant la main toutes les dix millisecondes */
  function derouler(liste, part) {
    return new Promise(function (ok, non) {
      var t = 0, i = 0, total = 0, fait = 0, k;
      for (k = 0; k < liste.length; k++) total += liste[k].n;
      (function suite() {
        var d = maintenant();
        try {
          while (t < liste.length) {
            if (i >= liste[t].n) { t++; i = 0; continue; }
            liste[t].f(i++); fait++;
            if (maintenant() - d > 10) break;
          }
          if (part) part(fait / Math.max(1, total));
        } catch (e) { non(e); return; }
        if (t < liste.length) setTimeout(suite, 0); else ok();
      })();
    });
  }

  /*
   * Bruit qui se raccorde, 256² × 4 : rouge et vert, déformations d’un à trois mètres ; bleu, grain fin ; alpha, lente dérive (trois à huit mètres).
   * Bruit de valeurs, plusieurs octaves, étalé pour couvrir 0..1 à peu près également.
   */
  function bruit(n) {
    var d = new Uint8Array(n * n * 4), OCT = [[8, 16, 32], [8, 16, 32], [24, 64, 128], [3, 6, 12]], e = 7;
    function al() { e = (e * 16807) % 2147483647; return e / 2147483647; }
    for (var c = 0; c < 4; c++) {
      var s = new Float32Array(n * n), po = 1, k, i, j;
      for (k = 0; k < 3; k++, po *= 0.55) {
        var m = OCT[c][k], t = new Float32Array(m * m); for (i = 0; i < m * m; i++) t[i] = al();
        for (j = 0; j < n; j++) {
          var y = j / n * m, y0 = Math.floor(y), v = y - y0, y1 = (y0 + 1) % m; v = v * v * (3 - 2 * v);
          for (i = 0; i < n; i++) {
            var x = i / n * m, x0 = Math.floor(x), u = x - x0, x1 = (x0 + 1) % m; u = u * u * (3 - 2 * u);
            s[j * n + i] += po * ((t[y0 * m + x0] * (1 - u) + t[y0 * m + x1] * u) * (1 - v) + (t[y1 * m + x0] * (1 - u) + t[y1 * m + x1] * u) * v);
          }
        }
      }
      /* égalisation : chaque valeur devient son rang */
      var H = new Uint32Array(1025), mi = 1e9, ma = -1e9; for (i = 0; i < n * n; i++) { if (s[i] < mi) mi = s[i]; if (s[i] > ma) ma = s[i]; }
      for (i = 0; i < n * n; i++) H[Math.floor((s[i] - mi) / (ma - mi) * 1023.99) + 1]++;
      for (i = 1; i < 1025; i++) H[i] += H[i - 1];
      for (i = 0; i < n * n; i++) d[i * 4 + c] = H[Math.floor((s[i] - mi) / (ma - mi) * 1023.99)] / (n * n) * 255;
    }
    return d;
  }

  /*
   * Ce que l’on distingue entre soixante et mille mètres, quand la photo est trop floue et la matière trop fine. Deux couches de n² points, 48 m de côté, qui se raccordent :
   *   0 : cimes d’arbres (normale x et z, hauteur, teinte de l’arbre) ; 1 : pierres et touffes (normale x et z, hauteur, ton : 0,5 neutre, clair vers 1, sombre vers 0)
   */
  function semis(n) {
    var d = new Uint8Array(n * n * 8), P = PAS_SEMIS, pas = P / n, h = new Float32Array(n * n), a = new Float32Array(n * n), e = 11, c, i, j, k, q, x, y, r, u, v, w, g, ta, i0, i1, j0, j1, H, dx, dy;
    function al() { e = (e * 16807) % 2147483647; return e / 2147483647; }
    function bruitDe(m) {                                      // bruit de valeurs qui se raccorde, m mailles par côté
      var t = new Float32Array(m * m), s = new Float32Array(n * n), i, j, x, y, x0, y0, x1, y1, u, v; for (i = 0; i < m * m; i++) t[i] = al();
      for (j = 0; j < n; j++) { y = j / n * m; y0 = Math.floor(y); v = y - y0; y1 = (y0 + 1) % m; v = v * v * (3 - 2 * v); for (i = 0; i < n; i++) { x = i / n * m; x0 = Math.floor(x); u = x - x0; x1 = (x0 + 1) % m; u = u * u * (3 - 2 * u); s[j * n + i] = (t[y0 * m + x0] * (1 - u) + t[y0 * m + x1] * u) * (1 - v) + (t[y1 * m + x0] * (1 - u) + t[y1 * m + x1] * u) * v; } }
      return s;
    }
    var n1 = bruitDe(32), n2 = bruitDe(33), n3 = bruitDe(72), n4 = bruitDe(144), n5 = bruitDe(20);
    /* un dôme de rayon r (m) posé en (x, y) : le plus haut l’emporte */
    function dome(x, y, r, H, ton, plat, trouble) {
      i0 = Math.floor((x - r * 1.3) / pas); i1 = Math.ceil((x + r * 1.3) / pas); j0 = Math.floor((y - r * 1.3) / pas); j1 = Math.ceil((y + r * 1.3) / pas);
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        k = ((j % n + n) % n) * n + (i % n + n) % n; dx = i * pas - x + (n1[k] - 0.5) * trouble; dy = j * pas - y + (n2[k] - 0.5) * trouble; w = (dx * dx + dy * dy) / (r * r); if (w >= 1) continue;
        v = H * Math.pow(1 - w, plat); if (v > h[k]) { h[k] = v; a[k] = ton; }
      }
    }
    /* une pierre : un polygone à six pans, le dessus plat, les bords abattus */
    function pierre(x, y, r, H, ton) {
      var A = [], q, a0 = al() * 6.28, s, bord; for (q = 0; q < 6; q++) { s = a0 + (q + 0.7 * al()) * 1.047; A.push(Math.cos(s), Math.sin(s), r * (0.62 + 0.38 * al())); }
      i0 = Math.floor((x - r) / pas); i1 = Math.ceil((x + r) / pas); j0 = Math.floor((y - r) / pas); j1 = Math.ceil((y + r) / pas);
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        dx = i * pas - x; dy = j * pas - y; bord = 1e9; for (q = 0; q < 18; q += 3) { s = A[q + 2] - dx * A[q] - dy * A[q + 1]; if (s < bord) bord = s; } if (bord <= 0) continue;
        k = ((j % n + n) % n) * n + (i % n + n) % n; v = H * Math.min(1, 0.35 + bord / (0.4 * r)); if (v > h[k]) { h[k] = v; a[k] = ton + 0.10 * (n4[k] - 0.5); }
      }
    }
    function ranger(c, haut, raide) {
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
        k = j * n + i; dx = (h[j * n + (i + 1) % n] - h[j * n + (i + n - 1) % n]) * haut / (2 * pas) * raide; dy = (h[((j + 1) % n) * n + i] - h[((j + n - 1) % n) * n + i]) * haut / (2 * pas) * raide; w = 1 / Math.sqrt(1 + dx * dx + dy * dy); q = (c * n * n + k) * 4;
        d[q] = 127.5 - 127.5 * dx * w; d[q + 1] = 127.5 - 127.5 * dy * w; d[q + 2] = borne(h[k], 0, 1) * 255; d[q + 3] = borne(a[k], 0, 1) * 255;
      }
    }
    a.fill(0.4); g = 9; ta = P / g;
    for (c = 0; c < g * g; c++) dome((c % g + 0.15 + 0.7 * al()) * ta, (Math.floor(c / g) + 0.15 + 0.7 * al()) * ta, 2.0 + 1.9 * al(), 0.60 + 0.34 * al(), al(), 0.75, 2.2);
    for (c = 0; c < 70; c++) dome(al() * P, al() * P, 1.1 + 0.9 * al(), 0.42 + 0.30 * al(), al(), 0.75, 1.4);
    for (k = 0; k < n * n; k++) h[k] = h[k] * (0.78 + 0.30 * n3[k]) + 0.10 * (n4[k] - 0.5) * (h[k] > 0.05 ? 1 : 0.2);
    ranger(0, 3.4, 0.55);
    h.fill(0); a.fill(0.5);
    for (k = 0; k < n * n; k++) { w = lisse(0.50, 0.72, n3[k] * 0.55 + n5[k] * 0.45); h[k] = 0.30 * w * (0.5 + 0.8 * n4[k]); a[k] = 0.5 - 0.42 * w * (0.6 + 0.6 * n4[k]); }
    for (c = 0; c < 2600; c++) { x = al() * P; y = al() * P; r = 0.09 + 0.46 * Math.pow(al(), 3.4); if (al() < 1.5 * n5[Math.floor(y / pas) * n + Math.floor(x / pas)] - 0.35) pierre(x, y, r, 0.25 + 0.75 * Math.min(1, r / 0.45), 0.60 + 0.38 * al()); }
    ranger(1, 0.45, 0.8);
    return d;
  }

  /*
   * Ombres portées du relief et des bois, par balayage dans le sens du soleil : l’ombre d’un point se déduit de celle de son voisin côté soleil, abaissée de la pente du
   * rayon. Deux fois : sans les bois, avec les bois. n² points au pas « pas » ; une rangée par appel ; rend le nombre de rangées restantes.
   */
  function Balayage(n, pas, H, unite, C) {
    var A = [0, 1, 2, 3, 4, 5, 6, 7].map(function () { return new Float32Array(n + 1); });
    var T1 = A[0], D1 = A[1], T2 = A[2], D2 = A[3], U1 = A[4], E1 = A[5], U2 = A[6], E2 = A[7];
    var enX, sens, pr, chute, long, tan2, q = n, z = new Uint8Array(n * n * 4), me = { sortie: z };
    me.commencer = function (L) {
      var hz = Math.sqrt(L.x * L.x + L.z * L.z) || 1e-6, dx = L.x / hz, dz = L.z / hz, tg = Math.max(L.y, 0.01) / hz;
      enX = Math.abs(dx) >= Math.abs(dz); pr = enX ? dz / Math.abs(dx) : dx / Math.abs(dz); long = pas * Math.sqrt(1 + pr * pr);
      chute = long * tg / unite; tan2 = (1 + tg * tg) * SOLEIL / unite; sens = (enX ? dx : dz) > 0 ? 1 : -1; q = 0;
      T1.fill(-1e9); T2.fill(-1e9); D1.fill(0); D2.fill(0);
    };
    function etat(o) { return o <= -1 ? 1 : o >= 1 ? 0 : 0.5 - 0.5 * o * (1.5 - 0.5 * o * o); }
    me.ligne = function () {
      if (q >= n) return 0;
      var a = sens > 0 ? n - 1 - q : q, b, o, p = enX ? n : 1, h, hb, g, k, f, k1, v, d, w, s1, s2, t, k0 = Math.floor(pr), fr = pr - k0;
      for (b = 0, o = enX ? a : a * n; b < n; b++, o += p) {
        k = b + k0; f = fr; k1 = k + 1; if (k < 0) k = 0; else if (k >= n) k = n - 1; if (k1 < 0) k1 = 0; else if (k1 >= n) k1 = n - 1;
        h = H[o]; hb = h + C[o] * 0.106 / unite;
        v = T1[k] + (T1[k1] - T1[k]) * f - chute; d = D1[k] + (D1[k1] - D1[k]) * f + long; w = d * tan2; if (w < 0.5 * chute) w = 0.5 * chute;
        s1 = etat((v - h) / w); t = (v - h) * unite; g = (o << 2); z[g + 2] = t <= 0 ? 0 : t > 55 ? 251 : (t + 8) * 3.984;
        if (v > h) { U1[b] = v; E1[b] = d; } else { U1[b] = h; E1[b] = 0; }
        v = T2[k] + (T2[k1] - T2[k]) * f - chute; d = D2[k] + (D2[k1] - D2[k]) * f + long; w = d * tan2; if (w < 0.5 * chute) w = 0.5 * chute;
        s2 = etat((v - h) / w); t = (v - h) * unite; z[g + 3] = t <= 0 ? 0 : t > 55 ? 251 : (t + 8) * 3.984;
        if (v > hb) { U2[b] = v; E2[b] = d; } else { U2[b] = hb; E2[b] = 0; }
        z[g] = s1 * 255; z[g + 1] = s1 * (0.08 + 0.92 * s2) * 255;
      }
      t = T1; T1 = U1; U1 = t; t = D1; D1 = E1; E1 = t; t = T2; T2 = U2; U2 = t; t = D2; D2 = E2; E2 = t;
      return n - (++q);
    };
    me.reste = function () { return n - q; };
    return me;
  }

  /*
   * L’horizon. Au ras du sol, une crête cache l’essentiel du monde commun : tuiles du relief, villages, forêts. Dans 128 directions, on tient la pente la plus haute que l’on
   * rencontre en s’éloignant ; un carré du pays dont le sommet reste dessous, dans toutes les directions qu’il occupe, ne se voit pas, ni rien de ce qu’il porte.
   * Toujours du côté de la prudence : l’œil compte huit mètres trop haut, les crêtes un mètre et un millième de leur distance trop bas, la plus basse de cinq directions
   * voisines l’emporte ; rien ne cache à moins de cent vingt mètres, et tout est revu tous les trois mètres parcourus : une bosse franchie n’ouvre jamais le paysage en retard (éprouvé
   * sur sept mille positions des trois cartes) ; deux tours d’accord pour masquer, un seul pour montrer.
   *   haut(x, z) → altitude de ce qui cache ; grilles [{x0, z0, pas, l, h, haut}] : sommets des carrés du pays (tout est compté depuis le coin du carré de jeu)
   *   maj(x, y, z, parts) fait un « parts »-ième de tour (1 : tout) ; cache(grille, x0, z0, x1, z1) → vrai si rien ne se voit de ce rectangle ; actif = false : tout montrer
   */
  function Horizon(haut, grilles) {
    var A = 128, NR = 116, R0 = 120, LQ = Math.log(1.06), TR = A / (2 * Math.PI), P = new Float32Array(A * NR).fill(-9), ray = new Float32Array(NR), sn = new Float32Array(A), cs = new Float32Array(A);
    var kR = 0, kG = 0, kB = 0, total = 0, i, me = { actif: true };
    for (i = 0; i < NR; i++) ray[i] = R0 * Math.exp(LQ * i);
    for (i = 0; i < A; i++) { sn[i] = Math.sin(i / TR); cs[i] = -Math.cos(i / TR); }
    for (i = 0; i < grilles.length; i++) { grilles[i].cache = new Uint8Array(grilles[i].l * grilles[i].h); total += grilles[i].cache.length; }
    function rayon(k, x, y, z) {
      var q = k * NR, t = -9, n, d, v, s = sn[k], c = cs[k];
      for (n = 0; n < NR; n++) { P[q + n] = t; d = ray[n]; v = (haut(x + s * d, z + c * d) - 1 - d * 0.001 - y - 8) / d; if (v > t) t = v; }
    }
    function vu(G, b, x, y, z) {
      var dx = G.x0 + (b % G.l + 0.5) * G.pas - x, dz = G.z0 + (Math.floor(b / G.l) + 0.5) * G.pas - z, d = Math.sqrt(dx * dx + dz * dz), e = G.pas * 0.7072, dm = d - e, v = G.haut[b] - y, n, a, f, j, k;
      if (dm < R0) return true;
      v /= v > 0 ? dm : d + e; n = Math.min(NR - 1, Math.floor(Math.log(dm / R0) / LQ)); a = Math.atan2(dx, -dz) * TR + A;
      if (v > P[Math.round(a) % A * NR + n]) return true;      // au milieu : le cas le plus fréquent
      f = Math.asin(Math.min(1, e / d)) * TR;
      for (j = Math.floor(a - f), f = Math.ceil(a + f); j <= f; j++) {
        k = (j % A + A) % A;
        if (v > P[k * NR + n] || v > P[(k + 1) % A * NR + n] || v > P[(k + A - 1) % A * NR + n] || v > P[(k + 2) % A * NR + n] || v > P[(k + A - 2) % A * NR + n]) return true;
      }
      return false;
    }
    me.maj = function (x, y, z, parts) {
      var n = Math.ceil(A / parts), b = Math.ceil(total / parts), G;
      while (n-- > 0) { rayon(kR, x, y, z); kR = (kR + 1) % A; }
      while (b-- > 0) {
        G = grilles[kG]; G.cache[kB] = vu(G, kB, x, y, z) ? 0 : parts < 2 || G.cache[kB] ? 2 : 1;
        if (++kB >= G.cache.length) { kB = 0; kG = (kG + 1) % grilles.length; }
      }
    };
    me.cache = function (G, x0, z0, x1, z1) {
      var i0 = Math.floor((x0 - G.x0) / G.pas + 0.001), i1 = Math.ceil((x1 - G.x0) / G.pas - 0.001), j0 = Math.floor((z0 - G.z0) / G.pas + 0.001), j1 = Math.ceil((z1 - G.z0) / G.pas - 0.001), i, j;
      if (!me.actif || i0 < 0 || j0 < 0 || i1 > G.l || j1 > G.h) return false;
      for (j = j0; j < j1; j++) for (i = i0; i < i1; i++) if (G.cache[j * G.l + i] < 2) return false;
      return true;
    };
    return me;
  }
  /* sommets, en carrés de « pas » mètres, d’un relief de l × h points espacés de p mètres dont le premier est en (x0, z0) ; marge : ce que le sol porte */
  function sommets(Y, l, h, p, unite, x0, z0, pas, marge) {
    var gl = Math.round((l - 1) * p / pas), gh = Math.round((h - 1) * p / pas), H = new Float32Array(gl * gh), i, j, a, b, a1, b1, m;
    if (gl * pas < (l - 1) * p - 1) gl = Math.ceil((l - 1) * p / pas); if (gh * pas < (h - 1) * p - 1) gh = Math.ceil((h - 1) * p / pas); if (H.length !== gl * gh) H = new Float32Array(gl * gh);
    for (j = 0; j < gh; j++) for (i = 0; i < gl; i++) {
      m = 0; b1 = Math.min(h - 1, Math.ceil((j + 1) * pas / p)); a1 = Math.min(l - 1, Math.ceil((i + 1) * pas / p));
      for (b = Math.floor(j * pas / p); b <= b1; b++) for (a = Math.floor(i * pas / p); a <= a1; a++) if (Y[b * l + a] > m) m = Y[b * l + a];
      H[j * gl + i] = m * unite + marge;
    }
    return { x0: x0, z0: z0, pas: pas, l: gl, h: gh, haut: H };
  }

  /* ================================================================== 4. création */
  var PROCHES = [[0, 1, 11, 2], [1, 0, 11, 2], [2, 3, 0, 1], [3, 2, 6, 5], [4, 3, 2, 5], [5, 3, 6, 4], [6, 13, 9, 3], [7, 6, 8, 3], [8, 6, 7, 13], [9, 6, 13, 3], [10, 3, 11, 6], [11, 0, 1, 2], [12, 8, 6, 11], [13, 6, 9, 7]];      /* à défaut d’une nature, la plus ressemblante */

  /* pierres et touffes que l’on devine à mi-distance, par nature de sol (docs/JEU-QUAD.md, § 3.1) ; un champ « semis » dans la table des matières l’emporte */
  var PHOTO = [0.7, 0.68, 0.7, 0.6, 0.7, 0.7, 0.66, 0.7, 0.5, 0.35, 0.25, 0.4, 0.15, 0.55];      /* part de la photo dans la teinte, tout près : elle ne sait rien d’une planche ni d’un bourbier */
  var SEMIS = [0.85, 0.6, 0.6, 0.2, 0.4, 0.12, 0.35, 0.75, 0.3, 0.05, 0, 0, 0, 0.3];

  function creer(o) {
    var THREE = o.THREE || root.THREE, renderer = o.renderer, scene = o.scene, S = o.sol, paquets = o.paquets, nomQ = niveau(o.qualite), Q = NIVEAUX[nomQ], sim = GG.sim;
    var progres = o.progres || function () {}, gl = renderer.getContext(), X0 = S.x0, Z0 = S.z0, COTE = S.cote, F = S.fenetre;
    var mort = false, jetables = [], postes = {}, carte = null, m = null, W = null, E = null, D = { nature: null, monde: null, fenetre: null, matieres: null };
    var V2 = THREE.Vector2, V3 = THREE.Vector3, V4 = THREE.Vector4, M4 = THREE.Matrix4;
    function garder(x) { jetables.push(x); return x; }
    function poste(nom, octets) { postes[nom] = octets / 1048576; }
    inscrire(sim.monde.qualites, MONDES); inscrire(sim.decor && sim.decor.QUALITES, DECORS);

    /* ---------------------------------------------------------------- uniformes partagés par le sol et par tout ce que l’on habille */
    var U = {
      uCarre: { value: new V4(X0, Z0, COTE, Q.maille) }, uRelU: { value: new V4(1, 0, 1, 1 / COTE) }, uOeil: { value: new V3() }, uSujet: { value: new V3() },
      uRel: { value: null }, uBal: { value: null }, uTeinte: { value: null }, uPhoto: { value: null }, uSolT: { value: null }, uBruit: { value: null }, uSemis: { value: null }, uNat: { value: null },
      uBalD: { value: new V4() }, uFixeR: { value: new V4(0, 0, 1, 0) }, uCouv: { value: new V4(230, 330, 1, 0) },
      uFenH: { value: null }, uFenN: { value: null }, uFenT: { value: null }, uFenL: { value: null }, uFenR: { value: new V4(0, 0, 0, 0.001) },
      uFixe: { value: null }, uFixeP: { value: new V4(1, 0, 0, 0) }, uFixeM: { value: new M4() }, uFine: { value: null }, uFineP: { value: new V4(1, 0, 0, 0) }, uFineM: { value: new M4() },
      uReglage: { value: new V4(Q.detail, 0, 0.9, 0) }, uCorps: { value: new V4() }, uCorpsD: { value: new V4(1, 0, 0.6, 1.05) },
      uPhares: { value: new V4() }, uPharesD: { value: new V3(0, 0, -1) }, uModeleQ: { value: 1 },
      uMatA: { value: null }, uMatB: { value: null }, uMatP: { value: [] }, uMatM: { value: [] }, uMatG: { value: [] }, uMatR: { value: [] }
    };
    function uniformesDe(noms) { var u = {}; noms.forEach(function (n) { u[n] = U[n] || m.uniformes[n]; }); return u; }
    var U_CIEL = ['mCielLut', 'mAzSoleil', 'mBrumeR', 'mBrumeA'], U_OMBRE = ['mOmbreTex', 'mZone', 'mNuages', 'mNuagesB', 'mGrain'];
    var U_JOUR = ['uReglage', 'uBal', 'uTeinte', 'uRel', 'uRelU', 'uCarre', 'uOeil', 'uBalD', 'uFixeR', 'uFixe', 'uFixeP', 'uFixeM', 'uPhares', 'uPharesD'];

    /* ---------------------------------------------------------------- passes plein cadre */
    var geoP = garder(new THREE.BufferGeometry()), scP = new THREE.Scene(), camP = new THREE.Camera(), toileP;
    geoP.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    toileP = new THREE.Mesh(geoP); toileP.frustumCulled = false; toileP.onBeforeRender = dessinerOmbres; scP.add(toileP); scP.matrixWorldAutoUpdate = false; camP.matrixWorldAutoUpdate = false;
    function matP(fs, u, vs) { return new THREE.ShaderMaterial({ uniforms: u, vertexShader: vs || PLEIN_V, fragmentShader: fs, depthTest: false, depthWrite: false, blending: THREE.NoBlending }); }
    /* canaux : n’écrire que certains canaux de la cible (le moteur ne sait que tout ou rien : on parle directement à la carte graphique, le temps du dessin) */
    function passe(mat, cible, couche, canaux, geo) {
      var rt = renderer.getRenderTarget(), ac = renderer.autoClear;
      toileP.material = mat; toileP.geometry = geo || geoP; renderer.autoClear = false;
      if (canaux) { toileP.onBeforeRender = function () { gl.colorMask(canaux[0], canaux[1], canaux[2], canaux[3]); }; toileP.onAfterRender = function () { gl.colorMask(true, true, true, true); }; }
      renderer.setRenderTarget(cible, couche || 0); renderer.render(scP, camP); renderer.setRenderTarget(rt);
      if (canaux) { toileP.onBeforeRender = dessinerOmbres; toileP.onAfterRender = rien; }
      renderer.autoClear = ac;
    }
    function rien() {}
    function cible2(l, h, format, plus) {
      var p = { format: format, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false, stencilBuffer: false }, k;
      for (k in plus) p[k] = plus[k];
      return garder(new THREE.WebGLRenderTarget(l, h, p));
    }
    function texture(d, l, h, format, type, interne, lineaire) {
      var t = garder(new THREE.DataTexture(d, l, h, format, type)); if (interne) t.internalFormat = interne;
      t.minFilter = t.magFilter = lineaire ? THREE.LinearFilter : THREE.NearestFilter; t.generateMipmaps = false; t.unpackAlignment = 1; t.needsUpdate = true;
      return t;
    }
    /* envoie tout de suite, puis oublie la copie du processeur */
    function envoyer(t) { renderer.initTexture(t); t.image = { data: null, width: t.image.width, height: t.image.height }; return t; }

    /* ================================================================ le relief : nœuds au mètre, lissés comme S.base ; boîtes des carreaux */
    var rel, unite, zero, NR, lisses, bornesN = [], hautB, boisB, NB = Q.eco ? 512 : 1024;
    function travauxRelief() {
      var tmp;
      rel = carte.relief; unite = rel.unite; zero = rel.zero; NR = rel.n; lisses = new Int16Array(NR * NR); tmp = new Float32Array(NR * 3);
      U.uRelU.value.set(unite, zero, NR - 1, 1 / COTE);
      function rangee(q, ou) {                                 // [1 16 1] / 18 le long de la rangée
        var h = rel.h, k = q * NR, i, s = ou * NR;
        tmp[s] = h[k]; tmp[s + NR - 1] = h[k + NR - 1];
        for (i = 1; i < NR - 1; i++) tmp[s + i] = (h[k + i - 1] + 16 * h[k + i] + h[k + i + 1]) / 18;
      }
      var l = [{ n: NR, f: function (j) {
        var a = Math.max(0, j - 1), b = Math.min(NR - 1, j + 1), i, sa, sj, sb, o = j * NR;
        if (j === 0) { rangee(0, 0); rangee(1, 1); } else if (j < NR - 1) rangee(b, b % 3);
        sa = (a % 3) * NR; sj = (j % 3) * NR; sb = (b % 3) * NR;
        if (a === j || b === j) for (i = 0; i < NR; i++) lisses[o + i] = Math.round(tmp[sj + i]);
        else for (i = 0; i < NR; i++) lisses[o + i] = Math.round((tmp[sa + i] + 16 * tmp[sj + i] + tmp[sb + i]) / 18);
      } }];
      /* hauteurs extrêmes, par blocs de 4 m, puis deux fois plus grands à chaque niveau */
      var n = (NR - 1) / 4, k; bornesN.push(null);
      for (k = 1; k <= NIVEAU_MAX; k++, n = Math.ceil(n / 2)) bornesN.push({ l: n, mi: new Int16Array(n * n).fill(32767), ma: new Int16Array(n * n).fill(-32768) });
      l.push({ n: bornesN[1].l, f: function (j) {
        var B = bornesN[1], i, x, y, o, v, mi, ma;
        for (i = 0; i < B.l; i++) {
          mi = 32767; ma = -32768;
          for (y = 0; y < 5; y++) for (x = 0, o = (j * 4 + y) * NR + i * 4; x < 5; x++, o++) { v = lisses[o]; if (v < mi) mi = v; if (v > ma) ma = v; }
          B.mi[j * B.l + i] = mi; B.ma[j * B.l + i] = ma;
        }
      } }, { n: NIVEAU_MAX - 1, f: function (q) {
        var P = bornesN[q + 1], B = bornesN[q + 2], i, j, a, b;
        for (j = 0; j < P.l; j++) for (i = 0; i < P.l; i++) { a = j * P.l + i; b = (j >> 1) * B.l + (i >> 1); if (P.mi[a] < B.mi[b]) B.mi[b] = P.mi[a]; if (P.ma[a] > B.ma[b]) B.ma[b] = P.ma[a]; }
      } });
      /* le même relief et les bois au pas du balayage du soleil */
      hautB = new Int16Array(NB * NB); boisB = new Uint8Array(NB * NB);
      l.push({ n: NB, f: function (j) {
        var p = COTE / NB, y = (j + 0.5) * p, y0 = Math.floor(y), v = y - y0, i, x, x0, u, o, A = carte.arbres, NA = Math.round(COTE / 4) + 1, w = y / 4, w0 = Math.floor(w), wv = w - w0, z, z0, zu;
        for (i = 0; i < NB; i++) {
          x = (i + 0.5) * p; x0 = Math.floor(x); u = x - x0; o = y0 * NR + x0;
          hautB[j * NB + i] = (lisses[o] * (1 - u) + lisses[o + 1] * u) * (1 - v) + (lisses[o + NR] * (1 - u) + lisses[o + NR + 1] * u) * v;
          z = x / 4; z0 = Math.floor(z); zu = z - z0; o = w0 * NA + z0;
          boisB[j * NB + i] = (A[o] * (1 - zu) + A[o + 1] * zu) * (1 - wv) + (A[o + NA] * (1 - zu) + A[o + NA + 1] * zu) * wv;
        }
      } }, { n: 1, f: function () {
        var t = texture(lisses, NR, NR, THREE.RedIntegerFormat, THREE.ShortType, 'R16I'); t.unpackAlignment = 2;
        U.uRel.value = envoyer(t); poste('relief au mètre', NR * NR * 2); lisses = null;
      } });
      return l;
    }

    /* ================================================================ natures → couches de matières */
    var coucheDe = new Int32Array(32), coucheF = new Int32Array(32), listeC = [], NC = 0;
    function choisirCouches() {
      var vu = [], i, k, N = carte.nature, t = sim.quadSol.N || {}, PR = {}, dispo = {};
      for (i = 0; i < N.length; i++) vu[N[i]] = 1;
      /* ce que le détail fin ajoute de lui-même : roche nue, pierres, terre et herbe des fissures */
      [carte.roche || 0, t.pierrier, t.terre, t.herbe, t.gravier].forEach(function (n) { if (n !== undefined) vu[n] = 1; });
      (S.objets || []).forEach(function (b) { if (b.nature >= 0) vu[b.nature] = 1; });
      PROCHES.forEach(function (p) { PR[p[0]] = p; });
      table.forEach(function (e) { (e.natures || []).forEach(function (n) { dispo[n] = e; }); });
      for (i = 0; i < 32; i++) if (vu[i] && dispo[i] && listeC.length < 16) { k = listeC.indexOf(dispo[i]); if (k < 0) { k = listeC.length; listeC.push(dispo[i]); } coucheDe[i] = k; } else coucheDe[i] = -1;
      if (!listeC.length) { listeC.push(table[0]); }
      for (i = 0; i < 32; i++) if (coucheDe[i] < 0) { k = 0; (PR[i] || []).some(function (n) { if (coucheDe[n] >= 0) { k = coucheDe[n]; return true; } return false; }); coucheDe[i] = k; }
      NC = listeC.length; for (i = 0; i < 32; i++) coucheF[i] = coucheDe[i] | (dure(listeC[coucheDe[i]]) ? 16 : 0);
    }
    function travauxNatures() {
      var n = Math.round(COTE / 2) + 1, d = new Uint16Array(n * n);
      return [{ n: n, f: function (j) {
        var N = carte.nature, b = j < n - 1 ? n : 0, i, k = j * n, a;
        for (i = 0; i < n; i++, k++) { a = i < n - 1 ? 1 : 0; d[k] = coucheDe[N[k] & 31] | coucheDe[N[k + a] & 31] << 4 | coucheDe[N[k + b] & 31] << 8 | coucheDe[N[k + a + b] & 31] << 12; }
      } }, { n: 1, f: function () { var t = texture(d, n, n, THREE.RedIntegerFormat, THREE.UnsignedShortType, 'R16UI'); t.unpackAlignment = 2; U.uNat.value = envoyer(t); poste('natures à 2 m', n * n * 2); d = null; } }];
    }

    /* ================================================================ matières : deux tableaux, assemblés couche par couche */
    var table = null, matA, matB;
    function mipsTableau(rt) {
      renderer.state.activeTexture(gl.TEXTURE0);
      renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(rt.texture).__webglTexture); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); renderer.state.unbindTexture();
    }
    /* roche, maçonnerie, bitume, bois : leur bord est net */
    function dure(e) { var n = (e.natures || [])[0]; return e.dure === undefined ? n === 0 || n === 1 || (n >= 10 && n <= 12) : !!e.dure; }
    function minerale(e) { var n = (e.natures || [])[0]; return n <= 5 || n === 10 || n === 11; }
    function tableau(l) {
      var t = garder(new THREE.WebGLArrayRenderTarget(l, l, NC, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false, depthBuffer: false, stencilBuffer: false }));
      var x = t.texture; x.minFilter = THREE.LinearMipmapLinearFilter; x.magFilter = THREE.LinearFilter; x.wrapS = x.wrapT = THREE.RepeatWrapping; x.generateMipmaps = false; x.anisotropy = Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy());
      return t;
    }
    function assemblerMatieres(couleurs, reliefs) {
      var c1 = document.createElement('canvas'), c2 = document.createElement('canvas'), g1, g2, t1, t2, ma, k, la = Q.matiere, i, lin;
      c1.width = c1.height = 512; c2.width = c2.height = 1024; g1 = c1.getContext('2d', { willReadFrequently: true }); g2 = c2.getContext('2d');
      function tx(c) { var t = new THREE.CanvasTexture(c); t.flipY = false; t.premultiplyAlpha = false; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; return t; }
      t1 = tx(c1); t2 = tx(c2); lin = function (v) { return v * (v * (v * 0.305306011 + 0.682171111) + 0.012522878); };
      matA = tableau(la); matB = tableau(la / 2);
      ma = matP(MAT_F, { uCoul: { value: t1 }, uGris: { value: t2 }, uPasM: { value: 1 }, uSeconde: { value: false } });
      k = 0;
      return derouler([{ n: NC, f: function () {
        var e = listeC[k], d, r = 0, v = 0, b = 0, n = 0, q, y, cl;
        g1.drawImage(couleurs, e.couleur[0], e.couleur[1], 512, 512, 0, 0, 512, 512);
        for (q = 0; q < 4; q++) g2.drawImage(reliefs, e.donnees[q][0], e.donnees[q][1], 512, 512, (q & 1) * 512, (q >> 1) * 512, 512, 512);
        t1.needsUpdate = t2.needsUpdate = true;
        ma.uniforms.uPasM.value = 512 / la; ma.uniforms.uSeconde.value = false; passe(ma, matA, k);
        ma.uniforms.uPasM.value = 1024 / la; ma.uniforms.uSeconde.value = true; passe(ma, matB, k);
        /* la moyenne, telle que les plus petits niveaux de la texture la donneront */
        d = g1.getImageData(0, 0, 512, 512).data;
        for (i = 0; i < d.length; i += 20) { r += d[i]; v += d[i + 1]; b += d[i + 2]; n++; }
        r /= n * 255; v /= n * 255; b /= n * 255; y = r * 0.25 + v * 0.5 + b * 0.25; cl = e.moyenne || [lin(r), lin(v), lin(b)];
        U.uMatP.value.push(new V4(1 / (e.taille || 2), e.relief || 0.02, e.normale || 1, 0.25 + 0.75 * lisse(0.56, 0.72, e.rugosite === undefined ? 0.9 : e.rugosite)));
        U.uMatM.value.push(new V4(cl[0], cl[1], cl[2], e.semis === undefined ? SEMIS[(e.natures || [])[0]] || 0 : e.semis));
        U.uMatR.value.push(new V4(e.photo === undefined ? PHOTO[(e.natures || [])[0]] || 0.6 : e.photo, dure(e) ? 1 : 0, e.rugosite === undefined ? 0.9 : e.rugosite, minerale(e) ? 1 : 0));
        U.uMatG.value.push(new V4(Math.max(lin(r), 0.004), Math.max(lin(v), 0.004), Math.max(lin(b), 0.004), y));
        k++;
      } }]).then(function () {
        mipsTableau(matA); mipsTableau(matB); t1.dispose(); t2.dispose(); ma.dispose(); c1.width = c2.width = 1;
        U.uMatA.value = matA.texture; U.uMatB.value = matB.texture; poste('matières (' + NC + ')', NC * la * la * 4 * 1.3333 * 1.25);
      });
    }

    /* ================================================================ la photo : clarté, teinte, ouverture du ciel, bois ; sol sous les arbres */
    var rtPhoto, rtTeinte, matJour;
    function preparerPhoto(img) {
      var t = new THREE.Texture(img), a, ma, l = Q.photo, c = Q.chroma, na = Math.round(COTE / 4) + 1;
      t.flipY = false; t.premultiplyAlpha = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
      a = new THREE.DataTexture(carte.arbres, na, na, THREE.RedFormat, THREE.UnsignedByteType); a.minFilter = a.magFilter = THREE.LinearFilter; a.unpackAlignment = 1; a.needsUpdate = true;
      rtPhoto = cible2(l, l, THREE.RGFormat, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }); rtPhoto.texture.anisotropy = Math.min(Q.aniso * 2, renderer.capabilities.getMaxAnisotropy());
      rtTeinte = cible2(c, c, THREE.RGBAFormat, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }); rtTeinte.texture.anisotropy = Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy());
      ma = matP(CLARTE_F, { uImg: { value: t }, uTaille: { value: new V2(l, l) } }); passe(ma, rtPhoto); ma.dispose();
      ma = matP(TEINTE_F, { uImg: { value: t }, uArb: { value: a }, uTaille: { value: new V2(c, c) }, uCote: { value: COTE }, uRel: U.uRel, uRelU: U.uRelU }); passe(ma, rtTeinte); ma.dispose();
      t.dispose(); a.dispose(); U.uPhoto.value = rtPhoto.texture; U.uTeinte.value = rtTeinte.texture;
      poste('photo : clarté et soleil', l * l * 2 * 1.3333); poste('photo : teinte, ciel, bois', c * c * 4 * 1.3333);
      solSousLesBois(img); fermer(img);
    }
    /* la teinte des clairières, étendue sous les arbres et sous l’eau : moyennes de plus en plus larges, puis retour vers le fin */
    function solSousLesBois(img) {
      var n = Q.eco ? 256 : 512, c = document.createElement('canvas'), g, d, P = [], i, j, k, l, A = carte.arbres, EAU = carte.eau, na = Math.round(COTE / 4) + 1, s, h, p, q, w, z, x, y, r = new Uint8Array(n * n * 4);
      c.width = c.height = n; g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, n, n); d = g.getImageData(0, 0, n, n).data; c.width = 1;
      s = new Float32Array(n * n * 4);
      /* les cimes débordent de leur case, et la photo n’est pas prise tout à fait d’aplomb : le masque gagne une maille */
      A = new Uint8Array(na * na); for (j = 0; j < na; j++) for (i = 0; i < na; i++) { w = 0; for (y = Math.max(0, j - 1); y <= Math.min(na - 1, j + 1); y++) for (x = Math.max(0, i - 1); x <= Math.min(na - 1, i + 1); x++) { z = carte.arbres[y * na + x]; if (x !== i && y !== j) z *= 0.6; if (z > w) w = z; } A[j * na + i] = w; }
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
        k = (j * n + i) * 4; p = Math.min(na - 1, Math.round((j + 0.5) * COTE / n / 4)) * na + Math.min(na - 1, Math.round((i + 0.5) * COTE / n / 4));
        w = 1 - lisse(6, 14, A[p]); if (EAU && EAU[p] > -32768) w = 0;
        s[k] = d[k] * w; s[k + 1] = d[k + 1] * w; s[k + 2] = d[k + 2] * w; s[k + 3] = w;
      }
      P.push(s);
      for (l = n; l > 1; l >>= 1) {                            // on réduit : chaque point porte sa couleur et son poids
        p = P[P.length - 1]; h = l >> 1; q = new Float32Array(h * h * 4);
        for (j = 0; j < h; j++) for (i = 0; i < h; i++) for (z = 0; z < 4; z++) { k = (j * 2 * l + i * 2) * 4 + z; q[(j * h + i) * 4 + z] = (p[k] + p[k + 4] + p[k + l * 4] + p[k + l * 4 + 4]) * 0.25; }
        P.push(q);
      }
      for (l = P.length - 2, h = 1; l >= 0; l--, h <<= 1) {    // on remonte : ce qui manque vient du niveau plus large
        p = P[l + 1]; q = P[l]; w = h * 2;
        for (j = 0; j < w; j++) for (i = 0; i < w; i++) {
          x = Math.max(0, i - 0.5) / 2; y = Math.max(0, j - 0.5) / 2; var x0 = Math.min(h - 1, x | 0), y0 = Math.min(h - 1, y | 0), x1 = Math.min(h - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0, m1 = 1 - Math.min(1, q[(j * w + i) * 4 + 3]);
          k = (j * w + i) * 4; if (m1 <= 0) continue;
          for (z = 0; z < 4; z++) q[k + z] += m1 * ((p[(y0 * h + x0) * 4 + z] * (1 - fx) + p[(y0 * h + x1) * 4 + z] * fx) * (1 - fy) + (p[(y1 * h + x0) * 4 + z] * (1 - fx) + p[(y1 * h + x1) * 4 + z] * fx) * fy);
        }
      }
      s = P[0];
      for (i = 0; i < n * n; i++) {
        k = i * 4; w = Math.max(s[k + 3], 1e-4); x = s[k] / w; y = s[k + 1] / w; z = s[k + 2] / w; j = Math.floor(i / n);
        r[k] = x * 0.25 + y * 0.5 + z * 0.25; h = (x - z) * 0.5; l = (2 * y - x - z) * 0.25; h += (Math.max(h, 0.6 * l) - h) * lisse(5, 12, l) * lisse(-20, -11, h); r[k + 1] = h + 128; r[k + 2] = l + 128;
        p = Math.min(na - 1, Math.round((j + 0.5) * COTE / n / 4)) * na + Math.min(na - 1, Math.round((i - j * n + 0.5) * COTE / n / 4)); r[k + 3] = 255 * Math.max(lisse(6, 14, A[p]), EAU && EAU[p] > -32768 ? 1 : 0);
      }
      s = texture(r, n, n, THREE.RGBAFormat, THREE.UnsignedByteType, null, true); s.minFilter = THREE.LinearMipmapLinearFilter; s.generateMipmaps = true;
      U.uSolT.value = envoyer(s); poste('sol sous les bois', n * n * 4 * 1.3333);
    }

    /* ================================================================ le soleil : balayage des ombres, puis éclairement du lointain */
    var bal, texBal, vise = new V3(9, 9, 9), fait = new V3(9, 9, 9), bande = -1, jourSale = false;
    function creerSoleil() {
      bal = Balayage(NB, COTE / NB, hautB, unite, boisB);
      texBal = texture(bal.sortie, NB, NB, THREE.RGBAFormat, THREE.UnsignedByteType, null, true); renderer.initTexture(texBal); U.uBal.value = texBal; poste('ombres du relief et des bois', NB * NB * 4);
      matJour = garder(matP(JOUR_F, { uRel: U.uRel, uRelU: U.uRelU, uTaille: { value: new V2(Q.photo, Q.photo) }, uCote: { value: COTE }, uTeinte: U.uTeinte, uBal: U.uBal, uLumDir: { value: fait }, uModele: m.uniformes.uModele, uModeleQ: U.uModeleQ }));
    }
    function envoyerBande(y, h) {
      renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(texBal).__webglTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, NB, h, gl.RGBA, gl.UNSIGNED_BYTE, bal.sortie, y * NB * 4); renderer.state.unbindTexture();
    }
    function finSoleil() {
      fait.copy(vise); U.uBalD.value.x = 0; U.uBalD.value.y = 0;
      U.uModeleQ.value = 0.4 + 0.6 * m.uniformes.uModele.value;
      passe(matJour, rtPhoto, 0, [false, true, false, false]);
      lumSale(); fixeSale = true;
    }
    /* tout = true : d’un coup (création, reprise) ; sinon une tranche de « ms » millisecondes */
    function majSoleil(ms, tout) {
      var L = m.uniformes.uLumDir.value, t;
      if (bande < 0 && !bal.reste()) {
        if (Math.abs(L.x - vise.x) + Math.abs(L.y - vise.y) + Math.abs(L.z - vise.z) < 0.006) return;
        vise.copy(L); bal.commencer(vise);
      }
      if (tout) { while (bal.reste()) bal.ligne(); envoyerBande(0, NB); bande = -1; finSoleil(); return; }
      if (bal.reste()) { t = maintenant(); while (bal.reste() && maintenant() - t < ms) bal.ligne(); if (!bal.reste()) bande = 0; return; }
      envoyerBande(bande * NB / 8, NB / 8); if (++bande === 8) { bande = -1; finSoleil(); }
    }

    /* ================================================================ le maillage : un arbre de carrés, un seul appel de dessin */
    var maille, geoS, matS, casesA, nC = 0, vieux, avantC = -1, MAXC = 1000, plans = new Float32Array(16), mvp = new M4(), ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0, racines, ordreR;
    function creerSol() {
      var p = new Float32Array((N + 1) * (N + 1) * 3), ix = new Uint16Array(N * N * 6), i, j, k = 0, a, b, def = { Q_COUCHES: NC };
      if (Q.eco) def.Q_ECO = 1;
      for (j = 0; j <= N; j++) for (i = 0; i <= N; i++) { p[k++] = i; p[k++] = j; p[k++] = 0; }
      for (j = 0, k = 0; j < N; j++) for (i = 0; i < N; i++) { a = j * (N + 1) + i; b = a + N + 1; ix[k++] = a; ix[k++] = b; ix[k++] = b + 1; ix[k++] = a; ix[k++] = b + 1; ix[k++] = a + 1; }
      geoS = garder(new THREE.InstancedBufferGeometry()); geoS.setAttribute('position', new THREE.BufferAttribute(p, 3)); geoS.setIndex(new THREE.BufferAttribute(ix, 1));
      vieux = new Float32Array(MAXC * 3); casesA = new THREE.InstancedBufferAttribute(new Float32Array(MAXC * 3), 3); casesA.setUsage(THREE.DynamicDrawUsage); geoS.setAttribute('aCase', casesA); geoS.instanceCount = 0;
      if (Q.ombre) def.Q_FIXE = 1; if (U.uFine.value) def.Q_FINE = 1;
      var u = uniformesDe(U_CIEL.concat(U_OMBRE, U_JOUR, ['uGrille', 'uHaut', 'uFenH', 'uFenN', 'uFenL', 'uFenR', 'uSujet', 'uCouv', 'uFine', 'uFineP', 'uFineM', 'uPhoto', 'uSolT', 'uBruit', 'uSemis', 'uNat', 'uMatA', 'uMatB', 'uMatP', 'uMatM', 'uMatG', 'uMatR',
        'uReglage', 'uCorps', 'uCorpsD', 'uLumDir', 'uLumCoul', 'uCielE', 'uSolE', 'uPluie', 'uTemps', 'uModele']));
      u.uModele = U.uModeleQ;
      matS = garder(new THREE.ShaderMaterial({ uniforms: u, defines: def, vertexShader: solV(m.glsl), fragmentShader: solF(m.glsl) }));
      maille = new THREE.Mesh(geoS, matS); maille.frustumCulled = false; maille.matrixAutoUpdate = false; maille.renderOrder = 5; maille.name = 'sol'; scene.add(maille);
      racines = bornesN[NIVEAU_MAX].l; ordreR = new Int32Array(racines * racines); for (i = 0; i < ordreR.length; i++) ordreR[i] = i;
    }
    /* un carreau de niveau n couvre 2 · 2ⁿ mètres ; il se partage quand la caméra ou le véhicule en est assez près */
    function carreau(n, i, j) {
      var B = bornesN[n > 0 ? n : 1], q = n > 0 ? j * B.l + i : (j >> 1) * B.l + (i >> 1), t = 2 * (1 << n), x0 = i * t, z0 = j * t, x1 = x0 + t, z1 = z0 + t, mi = B.mi[q] * unite + zero - 1.2, ma = B.ma[q] * unite + zero + 1.2, d, e, r, k, p, y;
      if (x0 < RACCORD || z0 < RACCORD || x1 > COTE - RACCORD || z1 > COTE - RACCORD) { mi -= 12; ma += 12; }
      d = x0 > ax ? x0 - ax : ax > x1 ? ax - x1 : 0; e = z0 > az ? z0 - az : az > z1 ? az - z1 : 0; r = d * d + e * e;
      y = r > couvD ? ma + 40 : ma;                            // les bois en relief dépassent
      for (k = 0; k < 16; k += 4) if (plans[k] * (plans[k] > 0 ? x1 : x0) + plans[k + 1] * (plans[k + 1] > 0 ? y : mi) + plans[k + 2] * (plans[k + 2] > 0 ? z1 : z0) + plans[k + 3] < 0) return;
      if (n > 0) {
        p = Q.maille * (1 << (n - 1)); p *= p; e = mi > ay ? mi - ay : ay > ma ? ay - ma : 0; r += e * e;
        if (r >= p) {
          d = x0 > bx ? x0 - bx : bx > x1 ? bx - x1 : 0; e = z0 > bz ? z0 - bz : bz > z1 ? bz - z1 : 0; y = mi > by ? mi - by : by > ma ? by - ma : 0; r = d * d + e * e + y * y;
        }
        if (r < p) {                                           // le plus proche d’abord : ce qu’il cache ne sera pas colorié
          i *= 2; j *= 2; n--; d = ax > x0 + t / 2 ? 1 : 0; e = az > z0 + t / 2 ? 1 : 0;
          carreau(n, i + d, j + e); carreau(n, i + 1 - d, j + e); carreau(n, i + d, j + 1 - e); carreau(n, i + 1 - d, j + 1 - e);
          return;
        }
      }
      if (nC >= MAXC) return;
      q = nC * 3; k = 1 << n; nC++;
      casesA.array[q] = i * N * k; casesA.array[q + 1] = j * N * k; casesA.array[q + 2] = k;
    }
    var couvD = 0;
    function distR(r) { var t = COTE / racines, dx = (r % racines + 0.5) * t - ax, dz = (Math.floor(r / racines) + 0.5) * t - az; return dx * dx + dz * dz; }
    function choisir(camera) {
      var e, k, i, s, c, v, a = casesA.array;
      mvp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); e = mvp.elements;
      for (k = 0; k < 4; k++) {                                // gauche, droite, bas, haut, ramenés au coin du carré
        i = k >> 1; s = k & 1 ? -1 : 1;
        for (c = 0; c < 4; c++) plans[k * 4 + c] = e[c * 4 + 3] + s * e[c * 4 + i];
        plans[k * 4 + 3] += plans[k * 4] * X0 + plans[k * 4 + 2] * Z0;
      }
      couvD = U.uCouv.value.x * U.uCouv.value.x; nC = 0;
      for (i = 1; i < ordreR.length; i++) { v = ordreR[i]; s = distR(v); for (k = i - 1; k >= 0 && distR(ordreR[k]) > s; k--) ordreR[k + 1] = ordreR[k]; ordreR[k + 1] = v; }
      for (i = 0; i < ordreR.length; i++) carreau(NIVEAU_MAX, ordreR[i] % racines, Math.floor(ordreR[i] / racines));
      c = nC !== avantC;
      for (k = 0; k < nC * 3 && !c; k++) if (a[k] !== vieux[k]) c = true;
      if (c) { vieux.set(a); avantC = nC; casesA.needsUpdate = true; geoS.instanceCount = nC; }
    }

    /* ================================================================ la fenêtre fine : ce qui est arrivé, sa lumière, et jusqu’où s’y fier */
    var NBL = 64, tour = 0, avantS = new Int32Array(NBL), aFaire = new Uint8Array(NBL), sue = new Int32Array(NBL).fill(-1), rtFin, matFin, geoFin, blocA, coin = null, rayonF = 0;
    function creerFenetre() {
      W = D.fenetre = sim.quadFenetre.creer({ THREE: THREE, renderer: renderer, sol: S });
      ['uFenH', 'uFenN', 'uFenT'].forEach(function (n) { U[n] = W.uniformes[n]; });
      rtFin = cible2(512, 512, THREE.RGBAFormat, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); U.uFenL.value = rtFin.texture;
      renderer.setRenderTarget(rtFin); renderer.clear(); renderer.setRenderTarget(null);
      coin = new V2(); geoFin = garder(new THREE.InstancedBufferGeometry());
      geoFin.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
      blocA = new THREE.InstancedBufferAttribute(new Float32Array(NBL * 2), 2); blocA.setUsage(THREE.DynamicDrawUsage); geoFin.setAttribute('aBloc', blocA); geoFin.instanceCount = 0;
      matFin = garder(matP(FIN_F, { uFenH: U.uFenH, uFenT: U.uFenT, uCoin: { value: coin }, uLumDir: m.uniformes.uLumDir, uCouche: { value: coucheF } }, FIN_V));
      poste('fenêtre fine', 512 * 512 * 9); poste('fenêtre : lumière et matières', 512 * 512 * 4);
    }
    function lumSale() { aFaire.fill(1); }
    function blocs(ms, tous) {
      var n = F.nSales, k, s, a, b, i, j, L = m.uniformes.uLumDir.value, sx, sz, i0 = F.i0 >> 6, j0 = F.j0 >> 6, d, dm, q, dx, dz;
      for (k = 0; k < n; k++) avantS[k] = F.sales[k];
      W.maj(ms);
      sx = L.x > 0.05 ? -1 : L.x < -0.05 ? 1 : 0; sz = L.z > 0.05 ? -1 : L.z < -0.05 ? 1 : 0;      // vers où tombent les ombres
      for (k = 0; k < n; k++) {
        s = avantS[k]; if (F.sale[s]) continue;
        a = s & 7; b = s >> 3;
        if (sue[s] === F.qui[s]) {                             // creusé par une roue : lui, et ceux où tombe son ombre, quand leur tour viendra
          if (!aFaire[s]) aFaire[s] = 2;
          d = b << 3 | ((a + sx) & 7); if (!aFaire[d]) aFaire[d] = 2; d = ((b + sz) & 7) << 3 | a; if (!aFaire[d]) aFaire[d] = 2;
        } else for (j = -1; j < 2; j++) for (i = -1; i < 2; i++) aFaire[((b + j) & 7) << 3 | ((a + i) & 7)] = 1;      // neuf : ses voisins aussi, les lisières débordent
      }
      /* lumière des blocs neufs : dix par image ; de ceux que les roues creusent : trois, toutes les quatre images */
      tour = (tour + 1) & 63;
      for (k = 0, q = 0, dx = 0; k < NBL && q < (tous ? NBL : 10); k++) {
        s = (k + tour * 7) & 63; if (!aFaire[s]) continue;
        if (aFaire[s] === 2 && !tous) { if ((tour & 3) || dx > 2) continue; dx++; }
        a = i0 + ((s - i0) & 7); b = j0 + (((s >> 3) - j0) & 7);
        if (!F.tient(a, b) || F.sale[s]) continue;
        aFaire[s] = 0; sue[s] = F.qui[s]; blocA.array[q * 2] = s & 7; blocA.array[q * 2 + 1] = s >> 3; q++;
      }
      if (q) { coin.set(F.i0, F.j0); blocA.needsUpdate = true; geoFin.instanceCount = q; passe(matFin, rtFin, 0, null, geoFin); }
      /* le plus proche bloc qui manque borne le rayon où la fenêtre fait foi */
      dm = 25;
      for (j = 0; j < 8; j++) for (i = 0; i < 8; i++) {
        a = i0 + i; b = j0 + j; s = (b & 7) << 3 | (a & 7);
        if (F.tient(a, b) && !F.sale[s] && sue[s] === F.qui[s]) continue;
        dx = a * 8 - bx; dx = dx > 0 ? dx : dx < -8 ? -8 - dx : 0; dz = b * 8 - bz; dz = dz > 0 ? dz : dz < -8 ? -8 - dz : 0; d = Math.sqrt(dx * dx + dz * dz) - 0.3;
        if (d < dm) dm = d;
      }
      /* la caméra et le véhicule ne sont pas forcément au centre : le bord de la fenêtre compte aussi */
      d = Math.min(bx - F.i0 * 0.125, F.i0 * 0.125 + 63.8 - bx, bz - F.j0 * 0.125, F.j0 * 0.125 + 63.8 - bz); if (d < dm) dm = d;
      if (dm < 0.01) dm = 0.01;
      return dm;
    }

    /* ================================================================ ombres proches : ce qui ne bouge pas, dans une carte refaite tous les quelques mètres */
    var lampe, rtFixe, fixeSale = true, fx = 1e9, fz = 1e9, fy = 0, dr = new V3(), ha = new V3(), ce = new V3(), trans = new M4(), fixes = [], coupes = [], nFixes = 0;
    function carteOmbre(l, format, type) {
      var p = new THREE.DepthTexture(l, l, type); p.compareFunction = THREE.LessEqualCompare; p.minFilter = p.magFilter = THREE.LinearFilter;
      var rt = new THREE.WebGLRenderTarget(l, l, { format: format, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthTexture: p, depthBuffer: true, stencilBuffer: false });
      renderer.setRenderTarget(rt); renderer.setClearColor(0xffffff, 1); renderer.clear(); renderer.setRenderTarget(null);
      return rt;
    }
    function creerOmbres() {
      var so = m.lumiereSoleil, t = so.shadow.mapSize.x, cc = new THREE.Color(), al = renderer.getClearAlpha(); renderer.getClearColor(cc);
      if (so.castShadow) {                                     // la carte du monde commun, avec une profondeur que la carte graphique sait comparer
        if (so.shadow.map) so.shadow.map.dispose();
        so.shadow.map = carteOmbre(t, THREE.RGBAFormat, THREE.UnsignedIntType); so.shadow.map.texture.name = 'soleil.shadowMap';
        U.uFine.value = so.shadow.map.depthTexture; U.uFineP.value.set(1 / t, 0.012 / 2999, 0, 0);
      }
      if (Q.ombre) {
        lampe = new THREE.DirectionalLight(0xffffff, 1); lampe.castShadow = true; lampe.shadow.mapSize.set(Q.ombre, Q.ombre);
        var c = lampe.shadow.camera; c.left = c.bottom = -Q.demi; c.right = c.top = Q.demi; c.near = 1; c.far = 200; c.updateProjectionMatrix();
        rtFixe = lampe.shadow.map = garder(carteOmbre(Q.ombre, THREE.RedFormat, THREE.UnsignedShortType));
        matOmbres = garder(matP('void main() { gl_FragColor = vec4( 0.0 ); }', {})); rtOmbres = cible2(1, 1, THREE.RGBAFormat);
        U.uFixe.value = rtFixe.depthTexture; U.uFixeP.value.set(1 / Q.ombre, 0.03 / 199, 0.12 / 199, 0); poste('ombres proches', Q.ombre * Q.ombre * 3);
      }
      renderer.setClearColor(cc, al);
    }
    function trier(ob) {
      if (!ob.isMesh && !ob.isPoints && !ob.isLine) return;
      if (ob.userData.fixe) { fixes[nFixes++] = ob; ob.castShadow = true; } else if (ob.castShadow) { coupes.push(ob); ob.castShadow = false; }
    }
    function ombresProches(camera) {
      if (!Q.ombre) return;
      var L = fait, k, a, b, px, r = U.uFixeR.value;
      if (!fixeSale && Math.abs(bx - fx) < 9 && Math.abs(bz - fz) < 9) return;
      fixeSale = false; fx = bx; fz = bz; fy = by;
      if (D.nature && D.nature.ombres) D.nature.ombres(bx + X0, bz + Z0, Q.demi);
      ce.set(fx + X0, fy, fz + Z0); ha.set(0, 1, 0); dr.crossVectors(ha, L).normalize(); ha.crossVectors(L, dr); px = 2 * Q.demi / Q.ombre;
      a = ce.dot(dr); b = ce.dot(ha); ce.addScaledVector(dr, Math.round(a / px) * px - a).addScaledVector(ha, Math.round(b / px) * px - b);
      lampe.target.position.copy(ce); lampe.position.copy(ce).addScaledVector(L, 100); lampe.target.updateMatrixWorld(); lampe.updateMatrixWorld();
      /* ce qui vient d’être posé n’a pas encore de matrice : le moteur ne les calcule qu’au rendu */
      scene.updateMatrixWorld(); nFixes = 0; coupes.length = 0; scene.traverse(trier);
      var au = renderer.shadowMap.autoUpdate, en = renderer.shadowMap.enabled; renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
      /* le moteur ne sait compiler un nuanceur d’ombre neuf (un feuillage, par exemple) que pendant un rendu : on s’abrite dans un dessin d’un seul point */
      cameraO = camera; matOmbres.colorWrite = false; toileOmbres = true; passe(matOmbres, rtOmbres); toileOmbres = false;
      renderer.shadowMap.autoUpdate = au; renderer.shadowMap.enabled = en;
      for (k = 0; k < nFixes; k++) fixes[k].castShadow = false; for (k = 0; k < coupes.length; k++) coupes[k].castShadow = true;
      coupes.length = 0; r.set(fx, fz, Q.demi * Math.min(1, 0.55 + L.y * 0.6), 1);
    }
    var uneLampe = [], cameraO = null, matOmbres, rtOmbres, toileOmbres = false;
    function dessinerOmbres() { if (toileOmbres) renderer.shadowMap.render(uneLampe, scene, cameraO); }

    /* ================================================================ habiller : la même lumière et le même air pour tout ce qui est posé là */
    D.habiller = function (mat, opt) {
      if (!mat || (mat.userData && mat.userData.habille)) return mat;
      opt = opt || {};
      var P = THREE.Material.prototype, avant = mat.onBeforeCompile, cleAvant = mat.customProgramCacheKey, propre = avant && avant !== P.onBeforeCompile, additif = opt.additif || mat.blending === THREE.AdditiveBlending;
      var eclaire = !opt.sansOmbre && !!(mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial || mat.isMeshToonMaterial), G = m.glsl, fixe = eclaire && !!Q.ombre;
      var cle = 'quad|' + (opt.colle || 0) + '|' + (opt.sommet ? 1 : 0) + (additif ? 1 : 0) + (eclaire ? 1 : 0) + (fixe ? 1 : 0) + '|';
      mat.onBeforeCompile = function (sh, r) {
        if (propre) avant.call(mat, sh, r);
        U_CIEL.concat(U_OMBRE, U_JOUR).forEach(function (n) { sh.uniforms[n] = U[n] || m.uniformes[n]; });
        var df = fixe ? '#define Q_FIXE\n' : '', v = df + 'varying vec3 vBrumeRel;\n', f = v, c = '\n  vBrumeRel = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n', fs, fin;
        if (opt.sommet || eclaire) v += G.uniformes + '\n' + G.brume + '\n';
        if (opt.sommet) { v += 'varying vec3 vBrumeT;\nvarying vec3 vBrumeC;\n'; f += 'varying vec3 vBrumeT;\nvarying vec3 vBrumeC;\n'; c += '  vBrumeT = mTraverse( vBrumeRel, uOeil.y ); vBrumeC = mCielDe( normalize( vBrumeRel ) ) * ( 1.0 - vBrumeT );\n'; }
        else f += G.uniformes + '\n' + G.brume + '\n';
        if (eclaire) {
          v += 'varying vec3 vJour;\nvarying vec3 vFixe;\nuniform mat4 uFixeM;\n' + G.ombreUniformes + '\n' + G.ombre + '\n' + G_JOUR_U + '\n' + G_JOUR + '\n';
          f += 'varying vec3 vJour;\nvarying vec3 vFixe;\nuniform vec3 uOeil;\nuniform vec4 uReglage;\n' + G_OMBRES_U + '\n' + G_OMBRES + '\n' + G_PHARES_U + '\n' + G_PHARES + '\n' + G_OEIL + '\n';
          c += '  { vec3 pq = vBrumeRel + uOeil; vJour = vec3( qJour( pq ), qPres( pq.xz ) ); vFixe = ( uFixeM * vec4( vBrumeRel, 1.0 ) ).xyz; }\n';
        } else { v += 'uniform vec3 uOeil;\n'; f += 'uniform vec3 uOeil;\n'; }
        if (opt.colle) c += '  { vec4 pc = projectionMatrix * vec4( mvPosition.xyz * ' + (1 - opt.colle).toFixed(5) + ', 1.0 ); gl_Position.z = pc.z / pc.w * gl_Position.w; }\n';
        sh.vertexShader = v + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>' + c);
        fin = opt.sommet ? (additif ? 'gl_FragColor.rgb *= vBrumeT;' : 'gl_FragColor.rgb = gl_FragColor.rgb * vBrumeT + vBrumeC;') : (additif ? 'gl_FragColor.rgb *= mTraverse( vBrumeRel, uOeil.y );' : 'gl_FragColor.rgb = mBrume( gl_FragColor.rgb, vBrumeRel, uOeil.y );');
        fs = sh.fragmentShader.replace('#include <tonemapping_fragment>', fin + '\n#include <tonemapping_fragment>');
        if (eclaire) {
          fs = fs.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );',
            'getDirectionalLightInfo( directionalLight, directLight );\n    directLight.color *= vJour.x;\n#ifdef Q_FIXE\n    if ( vJour.z > 0.0 ) directLight.color *= mix( 1.0, qCarte( uFixe, vFixe, uFixeP.xz, true ), vJour.z );\n#endif'));
          /* le ciel diffus vient de la lumière hémisphérique ; l’environnement ne sert qu’aux reflets (sinon il compterait deux fois) */
          fs = fs.replace('#include <lights_fragment_maps>', '#if defined( RE_IndirectDiffuse )\n  irradiance = qCiel( irradiance, length( vBrumeRel ) ) * vJour.y;\n#endif\n' + THREE.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', '') + '\n#if defined( RE_IndirectSpecular )\n  radiance *= vJour.y;\n#endif\n');
          fs = fs.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  { vec3 le = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * PI / max( vec3( 0.004 ), diffuseColor.rgb ); float lo = qOeil( le, length( vBrumeRel ) ); reflectedLight.directDiffuse *= lo; reflectedLight.indirectDiffuse *= lo; }\n  if ( uPhares.w > 0.0 ) { vec3 pq = vBrumeRel + uOeil - uPhares.xyz; float pl = length( pq ); if ( pl < 160.0 ) reflectedLight.directDiffuse += vec3( 1.0, 0.95, 0.86 ) * qPhares( pq, pl ) * max( dot( normal, ( viewMatrix * vec4( - pq / pl, 0.0 ) ).xyz ), 0.0 ) * RECIPROCAL_PI * diffuseColor.rgb; }');
        }
        sh.fragmentShader = f + fs;
      };
      mat.customProgramCacheKey = function () { return cle + (cleAvant && cleAvant !== P.customProgramCacheKey ? cleAvant.call(mat) : propre ? avant.toString() : ''); };
      mat.fog = false; mat.userData.habille = true; mat.needsUpdate = true;
      return mat;
    };

    /* ================================================================ le monde commun autour : copie superficielle des données, fichiers communs intacts */
    function reduire(img, l) {
      if (img.width <= l || typeof createImageBitmap !== 'function') return Promise.resolve(img);
      return createImageBitmap(img, { resizeWidth: l, resizeHeight: Math.round(img.height * l / img.width), resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then(function (b) { fermer(img); return b; }, function () { return img; });
    }
    /* une case de la carte commune (32 m), d’après les bois du carré (4 m) : couvert 0..63, type (0 feuillus, 1 pins, 2 oliviers, 3 chênes verts et maquis) */
    function boisDe(i, j, c) {
      var n = Math.round(COTE / 4) + 1, A = carte.arbres, E = carte.famille, g = [0, 0, 0, 0], t = 0, u, w, q, e;
      for (w = 0; w < c; w++) for (u = 0; u < c; u++) { q = (j * c + w) * n + i * c + u; if (A[q] < 16) continue; t++; e = E ? E[q] : 1; g[e === 1 || e === 2 ? 1 : e === 5 ? 2 : e === 0 || e === 4 || e === 7 ? 0 : 3]++; }
      for (e = 0, q = 1; q < 4; q++) if (g[q] > g[e]) e = q;
      return t ? Math.max(1, Math.round(63 * t / (c * c))) | e << 6 : 0;
    }
    function donneesMonde(d) {
      var r = copie(d), Z = d.monde.zone, R = d.relief, V = d.vegetation, K = d.rivage, i, j, k, l, h, y, v, a, b, x, vues = {};
      r.monde = copie(d.monde); r.monde.aero = {};             // les pistes d’aéroport sont à des lieues : leurs photos pèseraient 21 Mo l’une
      /* relief : on creuse sous le carré, bord exclu */
      l = R.meta.l; y = new Int16Array(R.y); a = Math.round((X0 - Z.x0) / R.meta.pas); b = Math.round((Z0 - Z.z0) / R.meta.pas); k = Math.round(COTE / R.meta.pas); v = Math.round(BAS / R.meta.unite);
      for (j = 1; j < k; j++) for (i = 1; i < k; i++) y[(b + j) * l + a + i] -= v;
      r.relief = { meta: R.meta, y: y };
      l = V.meta.l; v = new Uint8Array(V.v); a = Math.round((X0 - Z.x0) / V.meta.pas); b = Math.round((Z0 - Z.z0) / V.meta.pas); k = Math.round(COTE / V.meta.pas);
      for (j = 0; j < k; j++) for (i = 0; i < k; i++) v[(b + j) * l + a + i] = boisDe(i, j, V.meta.pas / 4);
      r.vegetation = { meta: V.meta, v: v };
      /* rivage deux fois moins fin : 7 Mo de moins sur la carte graphique ; la mer se voit de loin, jamais de près */
      l = K.meta.l >> 1; h = K.meta.h >> 1; v = new Uint8Array(l * h); y = K.d; x = K.meta.l;
      for (j = 0; j < h; j++) for (i = 0, k = j * 2 * x; i < l; i++, k += 2) v[j * l + i] = (y[k] + y[k + 1] + y[k + x] + y[k + x + 1] + 2) >> 2;
      r.rivage = { meta: copie(K.meta), d: v }; r.rivage.meta.l = l; r.rivage.meta.h = h; r.rivage.meta.pas = K.meta.pas * 2;
      /* horizon : au-delà de neuf kilomètres, le relief perd ses rugosités de 400 m (un pixel et demi) ; son maillage, qui se resserre sur elles, s’allège d’un tiers */
      K = d.loin; l = K.meta.l; h = K.meta.pas; y = K.y; v = new Int16Array(y); a = d.monde.loin.x0 - X0 - COTE / 2; b = d.monde.loin.z0 - Z0 - COTE / 2;
      for (j = 1; j < l - 1; j++) for (i = 1; i < l - 1; i++) {
        k = j * l + i; if (y[k] <= 0) continue;
        x = lisse(9000, 30000, Math.sqrt((a + i * h) * (a + i * h) + (b + j * h) * (b + j * h)));
        if (x > 0) v[k] = Math.max(1, Math.round(y[k] + x * ((y[k - l - 1] + y[k - l + 1] + y[k + l - 1] + y[k + l + 1] + 2 * (y[k - l] + y[k + l] + y[k - 1] + y[k + 1]) + 4 * y[k]) / 16 - y[k])));
      }
      r.loin = copie(K); r.loin.y = v;
      /* photos : les tuiles lointaines en vignettes, au premier appel ; entières si le monde les redemande de plus près */
      r.image = function (chemin) {
        var t = /^sol\/(\d+)_(\d+)\.webp$/.exec(chemin), M = d.monde, dx, dz;
        return d.image(chemin).then(function (img) {
          if (!t || vues[chemin]) return img;
          vues[chemin] = 1; dx = Z.x0 + (+t[1] + 0.5) * M.tuile - X0 - COTE / 2; dz = Z.z0 + (+t[2] + 0.5) * M.tuile - Z0 - COTE / 2;
          return Math.sqrt(dx * dx + dz * dz) > Q.vignettes ? reduire(img, 256) : img;
        });
      };
      return r;
    }
    /* pour le décor : les photos d’origine, il y lit la nuance de ses arbres */
    function donneesDecor(d) { var r = copie(d); r.image = o.donnees.image; return r; }
    /* le monde vu par le décor : au pied d’un arbre à trois cents mètres, le relief laser suffit (vingt fois plus vite lu que le sol détaillé) */
    function mondeDecor() { var r = Object.create(m), h = m.hauteur; r.hauteur = function (x, z) { var gx = x - X0, gz = z - Z0; return gx > RACCORD && gz > RACCORD && gx < COTE - RACCORD && gz < COTE - RACCORD ? S.base(x, z) : h(x, z); }; return r; }
    /*
     * Les arbres lointains du décor commun (une image de deux triangles chacun), plantés d’après boisDe : dans le carré, le nuanceur leur donne la hauteur lue sur la carte
     * des bois, efface ceux qui tombent dans une trouée, et ne les montre qu’au-delà de « couvert », là où la nature ne pose plus de modèles (dès soixante mètres si elle n’est pas là). Le sol, dessous, ne monte
     * plus qu’à mi-hauteur : les cimes dépassent. Leur matière se retouche ici, avant sa première compilation ; decor.js reste intact.
     */
    var gDecor = null, plantes = false, montee = 1, plantDe = new V4(60, 100, 0, 0);
    function planter() {
      var i, c, mat, avant, cle; if (plantes) return;
      if (!gDecor) { gDecor = scene.getObjectByName('decor'); if (!gDecor) return; }
      for (i = 0, c = gDecor.children; i < c.length && !mat; i++) if (c[i].name === 'arbres') mat = c[i].material;
      if (!mat) return;
      plantes = true; avant = mat.onBeforeCompile; cle = mat.customProgramCacheKey;
      mat.onBeforeCompile = function (s, q) {
        avant.call(mat, s, q);
        var v = s.vertexShader, a = 'float d = distance(c, b), lim =', k = 'k = g * (1. - smoothstep(.78, 1., d / lim))';
        if (v.indexOf(a) < 0 || v.indexOf(k) < 0) { montee = 1; if (root.console) root.console.warn('quad-decor : arbres lointains, repère absent'); return; }
        s.uniforms.qaCarre = U.uCarre; s.uniforms.qaCouv = { value: plantDe }; s.uniforms.qaBois = U.uTeinte;
        s.vertexShader = v.replace('#include <common>', '#include <common>\nuniform vec4 qaCarre; uniform vec4 qaCouv; uniform highp sampler2D qaBois;')
          .replace(a, 'vec2 qp = b.xz + modelMatrix[3].xz - qaCarre.xy; bool qd = min(qp.x, qp.y) > 0. && max(qp.x, qp.y) < qaCarre.z; if (qd) T = textureLod(qaBois, qp / qaCarre.z, 0.).a * 31.875 * (.92 + .30 * ha);\n  ' + a)
          .replace(k, k + ' * (qd ? clamp((d - mix(qaCouv.x, qaCouv.y, fract(ha * 7.13))) / 12., 0., 1.) * step(4.2, T) : 1.)');
      };
      mat.customProgramCacheKey = function () { return cle.call(mat) + '|quad'; };
      mat.needsUpdate = true; montee = 0.6;
    }
    /* ce que l’horizon cache : tuiles du relief commun, relief lointain, maisons et arbres du décor. Le monde commun les remontre à chaque image ; on les éteint juste après lui */
    var horizon = null, gKm = null, masques = [], vuDe = new V3(1e9, 0, 0), nCaches = 0, nCarreaux = 0;
    function creerHorizon() {
      var d = o.donnees, M = d.monde, Z = M.zone, R = d.relief, L = d.loin, Y = R.y, l = R.meta.l, h = R.meta.h, p = R.meta.pas, u = R.meta.unite, ax = X0 - Z.x0, az = Z0 - Z.z0;
      var YL = L.y, ll = L.meta.l, pl = L.meta.pas, ul = L.meta.unite, lx = X0 - M.loin.x0, lz = Z0 - M.loin.z0, H = hautB, nb = NB, e = NB / COTE, un = unite, ze = zero, g = scene.getObjectByName('monde'), k = 0, n, gL, i, c, q, a, b, x, z;
      function haut(x, z) {
        var i, j, k;
        if (x >= 0 && z >= 0 && x < COTE && z < COTE) return H[Math.floor(z * e) * nb + Math.floor(x * e)] * un + ze;
        i = Math.floor((x + ax) / p); j = Math.floor((z + az) / p);
        if (i >= 0 && j >= 0 && i < l - 1 && j < h - 1) { k = j * l + i; return Math.min(Y[k], Y[k + 1], Y[k + l], Y[k + l + 1]) * u; }
        i = Math.floor((x + lx) / pl); j = Math.floor((z + lz) / pl); if (i < 0 || j < 0 || i >= ll - 1 || j >= ll - 1) return 0;
        k = j * ll + i; return Math.min(YL[k], YL[k + 1], YL[k + ll], YL[k + ll + 1]) * ul;
      }
      gKm = sommets(Y, l, h, p, u, -ax, -az, 1024, 35); gL = sommets(YL, ll, ll, pl, ul, -lx, -lz, 8000, 30); horizon = D.horizon = Horizon(haut, [gKm, gL]);
      for (i = 0; g && i < g.children.length; i++) {
        c = g.children[i]; q = c.isMesh && c.geometry.attributes; if (!q) continue;
        if (q.aCase) { x = k % M.colonnes * M.tuile - ax; z = Math.floor(k / M.colonnes) * M.tuile - az; masques.push({ m: c, g: gKm, x0: x, z0: z, x1: x + M.tuile, z1: z + M.tuile, cases: q.aCase, pas: p, cx: ax, cz: az, cote: p * Math.round(Math.sqrt(c.geometry.index.count / 6)), brut: 0, version: -1, n: -1, avant: new Float32Array(q.aCase.array.length) }); k++; }
        else if (c.renderOrder === 60 && c.geometry.index) {   // relief lointain : le vrai cadre de ses triangles
          q = { m: c, g: gL, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 }; a = c.geometry.index.array; b = c.geometry.attributes.position.array;
          for (n = 0; n < a.length; n++) { x = b[a[n] * 3] - X0; z = b[a[n] * 3 + 2] - Z0; if (x < q.x0) q.x0 = x; if (x > q.x1) q.x1 = x; if (z < q.z0) q.z0 = z; if (z > q.z1) q.z1 = z; }
          masques.push(q);
        }
      }
      if (k !== M.colonnes * M.rangees) masques = masques.filter(function (q) { return q.g === gL; });      // l’ordre des tuiles aurait changé : on n’y touche plus
    }
    /*
     * une tuile encore visible se trie carreau par carreau (512 m et plus) : s’en vont ceux que l’horizon cache, et ceux du dedans du carré, toujours sous le sol fin (ceux qui
     * touchent son bord restent, ils ferment la jointure). Le monde commun récrit sa liste à chaque image et ne l’envoie que si elle change : on fait de même avec la nôtre
     */
    function trierCarreaux(q) {
      var g = q.m.geometry, A = q.cases, T = A.array, D = q.avant, n = 0, change = false, i, a, b, c, x, z, t;
      if (A.version !== q.version) q.brut = g.instanceCount;
      for (i = 0; i < q.brut; i++) {
        a = T[i * 3]; b = T[i * 3 + 1]; c = T[i * 3 + 2]; x = a * q.pas - q.cx; z = b * q.pas - q.cz; t = c * q.cote;
        if ((horizon.actif && x > 0 && z > 0 && x + t < COTE && z + t < COTE) || horizon.cache(gKm, x, z, x + t, z + t)) continue;
        if (D[n * 3] !== a || D[n * 3 + 1] !== b || D[n * 3 + 2] !== c) change = true;
        T[n * 3] = D[n * 3] = a; T[n * 3 + 1] = D[n * 3 + 1] = b; T[n * 3 + 2] = D[n * 3 + 2] = c; n++;
      }
      if (change || n !== q.n) { q.n = n; A.needsUpdate = true; }
      nCarreaux += q.brut - n; g.instanceCount = n; q.version = A.version; if (!n) q.m.visible = false;
    }
    function masquer(tout) {
      var i, q, c, e, w; if (!horizon) return;
      /* un tour tous les trois mètres parcourus : rien à faire à l’arrêt ; un saut de la caméra : tout, d’un coup */
      e = Math.abs(ax - vuDe.x) + 2 * Math.abs(ay - vuDe.y) + Math.abs(az - vuDe.z); vuDe.set(ax, ay, az);
      if (tout || e > 25) horizon.maj(ax, ay, az, 1); else if (e > 0.001) horizon.maj(ax, ay, az, borne(3 / e, 6, 128));
      nCaches = nCarreaux = 0;
      for (i = 0; i < masques.length; i++) { q = masques[i]; if (!q.m.visible) continue; if (horizon.cache(q.g, q.x0, q.z0, q.x1, q.z1)) { q.m.visible = false; nCaches++; } else if (q.cases) trierCarreaux(q); }
      if (gDecor) for (i = 0, c = gDecor.children; i < c.length; i++) {
        q = c[i]; if (!q.visible || (q.name !== 'bati' && q.name !== 'arbres')) continue;
        e = q.matrix.elements; w = q.geometry.boundingSphere.center.x * 2;
        if (horizon.cache(gKm, e[12] - X0, e[14] - Z0, e[12] - X0 + w, e[14] - Z0 + w)) { q.visible = false; nCaches++; }
      }
    }
    /* le terrain fin prend la place du relief commun à l’intérieur du carré, et le rejoint sur les quarante derniers mètres */
    function brancher() {
      var hc = m.hauteur, nc = m.normale, so = m.sol, ve = m.vent, nn = { x: 0, y: 1, z: 0 };
      function dans(x, z) { return x > X0 && z > Z0 && x < X0 + COTE && z < Z0 + COTE; }
      function fin(x, z) {
        var gx = x - X0, gz = z - Z0, cx = Math.min(gx, COTE - gx), cz = Math.min(gz, COTE - gz), e = Math.min(cx, cz), h = S.hauteur(x, z), a = x, b = z;
        if (e < RACCORD) { if (cx < cz) a = gx < COTE / 2 ? X0 : X0 + COTE; else b = gz < COTE / 2 ? Z0 : Z0 + COTE; h += (hc(a, b) - S.base(a, b)) * (1 - lisse(0, RACCORD, e)); }
        return h;
      }
      m.hauteur = function (x, z) { return dans(x, z) ? fin(x, z) : hc(x, z); };
      m.normale = function (x, z, s) { return dans(x, z) ? S.normale(x, z, 1, s || { x: 0, y: 1, z: 0 }) : nc(x, z, s); };
      m.sol = function (x, z, s) { s = so(x, z, s); if (dans(x, z)) { s.y = fin(x, z); S.normale(x, z, 1, nn); s.nx = nn.x; s.ny = nn.y; s.nz = nn.z; } return s; };
      m.vent = function (x, y, z, t, s) { return ve(x, dans(x, z) ? y - BAS : y, z, t, s); };
      m.habiller = D.habiller;
      m.quad = { uniformes: U, couvert: U.uCouv.value, matieres: D.matieres, glsl: { jourUniformes: G_JOUR_U, jour: G_JOUR, ombresUniformes: G_OMBRES_U, ombres: G_OMBRES, pharesUniformes: G_PHARES_U, phares: G_PHARES, matiereUniformes: G_MATIERE_U, couleur: G_COULEUR, matiere: G_MATIERE } };
    }

    /* ================================================================ à chaque image */
    var temps = 0, neuf = true, sj = { x: 0, y: 0, z: 0 }, msMaj = 0, msMonde = 0, ph = { f: 0 }, humide = 0, gabL = 0.6, gabl = 1.05;
    function lireCamera(camera) { var e; camera.updateMatrixWorld(); e = camera.matrixWorld.elements; ax = e[12] - X0; ay = e[13]; az = e[14] - Z0; U.uOeil.value.set(ax, ay, az); trans.makeTranslation(e[12], e[13], e[14]); }
    /*
     * L’œil, comme un téléphone, s’ouvre quand tout ce qui l’entoure est à l’ombre. On regarde la part du soleil et le couvert en quatre points, du véhicule à trente mètres
     * devant ; expo : ce que le monde commun a choisi, qui se ferme aussi (un peu trop, si près du sol) face au soleil.
     */
    var LOIN = [0, 6, 14, 30], ouverture = 1;
    function regard(dt, camera, expo, tout) {
      var e = camera.matrixWorld.elements, x = -e[8], z = -e[10], h = Math.sqrt(x * x + z * z) || 1, k, i, j, s = 0, c = 0, u = m.uniformes, a = u.uLumCoul.value, b = u.uCielE.value, S0, C0;
      for (k = 0; k < 4; k++) {
        i = borne(Math.floor((bx + x / h * LOIN[k]) / COTE * NB), 0, NB - 1); j = borne(Math.floor((bz + z / h * LOIN[k]) / COTE * NB), 0, NB - 1);
        s += bal.sortie[(j * NB + i) * 4 + 1] / 1020; c += boisB[j * NB + i] > 28 ? 0.13 : 0.25;
      }
      S0 = (0.2126 * a.x + 0.7152 * a.y + 0.0722 * a.z) * Math.max(u.uLumDir.value.y, 0); C0 = 0.2126 * b.x + 0.7152 * b.y + 0.0722 * b.z;
      U.uReglage.value.w = 1 / ((0.2126 * a.x + 0.7152 * a.y + 0.0722 * a.z) * Math.max(u.uLumDir.value.y, 0.22) * 1.12 + C0 * 1.22 + 1e-4);
      k = Math.pow((S0 + C0 + 1e-3) / (S0 * s + C0 * c + 1e-3), 0.26); ouverture += (borne(k, 1, 1.8) - ouverture) * Math.min(1, tout ? 1 : dt * 0.9);
      /* à l’aube et au crépuscule, le monde commun plafonne son exposition : on ouvre encore un peu, sans éclaircir la nuit */
      k = borne(Math.sqrt(1.1 / ((S0 + C0) * m.exposition + 1e-3)), 1, 1 + 0.5 * lisse(0.03, 0.11, C0));
      return expo * ouverture * k * Math.pow(borne(m.exposition / expo, 1, 1.7), 0.7);
    }
    function avancer(dt, camera, sujet, tout) {
      var t0 = maintenant(), so, r, k, c;
      dt = borne(dt || 0, 0, 0.25); temps += dt;
      lireCamera(camera);
      if (sujet) { sj.x = sujet.x; sj.y = sujet.y; sj.z = sujet.z; } else { sj.x = ax + X0; sj.z = az + Z0; sj.y = Math.min(ay, S.dedans(sj.x, sj.z, -40) ? S.hauteur(sj.x, sj.z) + 1 : ay); }
      bx = sj.x - X0; by = sj.y; bz = sj.z - Z0; U.uSujet.value.set(bx, by, bz);
      r = blocs(2, tout); rayonF = tout || r < rayonF ? r : Math.min(r, rayonF + dt * 24); U.uFenR.value.set(bx, bz, rayonF * 0.70, rayonF);
      m.gabarit(9); so = maintenant(); m.maj(dt, camera, sj); planter(); masquer(tout); U.uCouv.value.z = montee; plantDe.x = D.nature ? U.uCouv.value.x : 60; plantDe.y = D.nature ? U.uCouv.value.y : 100; msMonde += (maintenant() - so - msMonde) * 0.05;
      renderer.toneMappingExposure = regard(dt, camera, renderer.toneMappingExposure, tout);
      majSoleil(1.2, tout); ombresProches(camera);
      /* cartes d’ombres vues de la caméra */
      if (Q.ombre) U.uFixeM.value.copy(lampe.shadow.matrix).multiply(trans);
      so = m.lumiereSoleil;
      if (U.uFine.value) { so.updateMatrixWorld(); so.target.updateMatrixWorld(); so.shadow.updateMatrices(so); U.uFineM.value.copy(so.shadow.matrix).multiply(trans); }
      /* humidité du jour : celle de la mission, et la pluie qui tombe */
      k = Math.max(S.humidite || 0, m.uniformes.uPluie.value * 0.9); humide += (k - humide) * (tout ? 1 : Math.min(1, dt * 0.05)); U.uReglage.value.y = humide;
      U.uBalD.value.z = D.nature ? 1 : 0;
      if (sujet && sujet.cap !== undefined) { c = sujet.cap * Math.PI / 180; U.uCorps.value.set(bx, by, bz, 1); U.uCorpsD.value.set(Math.cos(c), Math.sin(c), gabL, gabl); } else U.uCorps.value.w = 0;
      choisir(camera);
      if (E && E.maj) E.maj(dt, camera, sujet || sj);
      msMaj += (maintenant() - t0 - msMaj) * 0.05;
    }
    /* après une création ou une reprise, la première image met tout en place d’un coup : heure, sol mouillé, œil fait à l’ombre */
    D.maj = function (dt, camera, sujet) { if (mort) return; avancer(dt, camera, sujet, neuf); neuf = false; };
    D.roue = function (i, etat, vehicule) { if (E && E.roue) E.roue(i, etat, vehicule); };
    D.effet = function (nom, x, y, z, force, dx, dy, dz) { if (E && E.effet) E.effet(nom, x, y, z, force, dx, dy, dz); };
    D.phares = function (x, y, z, dx, dy, dz, force) { U.uPhares.value.set(x - X0, y, z - Z0, force || 0); if (force) U.uPharesD.value.set(dx, dy, dz).normalize(); };
    D.gabarit = function (l, L, garde) { gabL = l || 0.6; gabl = L || 1.05; };
    D.ombresFixes = function () { fixeSale = true; };
    /* les arbres lointains : le décor commun relit ses photos, puis les plante tous d’un coup ; sans cela, ils pousseraient pendant les premières secondes de conduite */
    function bois(x, y, z) {
      var d = m.decor, c;
      if (!d || !d.maj || !d.attendre) return null;
      c = new THREE.PerspectiveCamera(60, 2, 0.1, 1000); c.position.set(x, y, z); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
      d.maj(0.016, c, null);
      return d.attendre().then(function () { if (mort) return; d.maj(0.016, c, null); planter(); });
    }
    /* tout net autour d’un point : fenêtre fine, lumière, ombres, photos et arbres du lointain, eau ; plus rien ne vole */
    D.preparer = function (x, z, camera) {
      var c = camera || null;
      if (E && E.vider) E.vider();
      return new Promise(function (ok) {
        function eau() { Promise.all([E && E.prete, bois(x, by + 2, z)]).then(function () { ok(); }, function () { ok(); }); }
        (function suite() {
          if (mort) { ok(); return; }
          F.suivre(x, z, 14); if (F.reste) { setTimeout(suite, 0); return; }
          bx = x - X0; bz = z - Z0; by = S.hauteur(x, z); rayonF = blocs(1e9, true); fixeSale = true; neuf = true;
          m.preparer(x, by + 2, z, c).then(eau, eau);
        })();
      });
    };
    D.stats = function () {
      var k, t = 0, r = renderer.info.render; for (k in postes) t += postes[k];
      return { appels: r.calls, triangles: r.triangles, caches: nCaches, carreauxCaches: nCarreaux, carreaux: nC, trianglesSol: nC * N * N * 2, megaoctets: Math.round(t * 10) / 10, postes: copie(postes), monde: m ? m.stats().megaoctets : 0, ms: Math.round(msMaj * 100) / 100, msMonde: Math.round(msMonde * 100) / 100, rayon: Math.round(rayonF * 10) / 10, calculs: bal ? bal.reste() + (bande < 0 ? 0 : 8 - bande) : 0, effets: E && E.stats ? E.stats() : null };
    };
    D.uniformes = U;
    D.detruire = function () {
      if (mort) return; mort = true;
      if (E && E.detruire) try { E.detruire(); } catch (e) { /* rien */ }
      if (maille) scene.remove(maille);
      if (m) try { m.detruire(); } catch (e) { /* rien */ }
      if (W) W.detruire();
      jetables.forEach(function (x) { if (x.depthTexture) x.depthTexture.dispose(); x.dispose(); }); jetables.length = 0; fixes.length = 0;
      carte = hautB = boisB = bal = horizon = D.horizon = gKm = gDecor = null; masques.length = 0; D.nature = null;
    };

    /* ================================================================ fabrication, dans l’ordre */
    var donM = null;
    function verifie() { if (mort) throw new Error('terrain fermé'); }
    progres(0, 'Le terrain prend forme…');
    return Promise.resolve().then(function () {
      var c = o.carte || S.carte, id;
      if (c) return c;
      id = S.id; return Promise.all([paquets.tampon('cartes/' + id + '-relief.bin'), paquets.tampon('cartes/' + id + '-sol.bin')]).then(function (t) { return sim.quadSol.decoder({ id: id, relief: t[0], sol: t[1] }, { surPart: function (p) { progres(0.12 * p, 'Le terrain prend forme…'); } }); });
    }).then(function (c) {
      verifie(); carte = c;
      return derouler(travauxRelief(), function (p) { progres(0.12 + 0.06 * p, 'Le terrain prend forme…'); });
    }).then(function () { verifie(); return paquets.json('matieres/matieres.json'); }).then(function (t) {
      table = Array.isArray(t) ? t : t.matieres; choisirCouches();
      return derouler(travauxNatures());
    }).then(function () { return Promise.all([paquets.image('matieres/couleur.webp'), paquets.image('matieres/relief.webp')]); }).then(function (i) {
      verifie(); progres(0.2, 'La roche, la terre et la boue…');
      return assemblerMatieres(i[0], i[1]).then(function () { fermer(i[0]); fermer(i[1]); });
    }).then(function () { return paquets.image('cartes/' + S.id + '-photo.webp'); }).then(function (img) {
      verifie(); progres(0.26, 'La photo aérienne…'); preparerPhoto(img);
      var n = 256, t = texture(bruit(n), n, n, THREE.RGBAFormat, THREE.UnsignedByteType, null, true); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; U.uBruit.value = envoyer(t); poste('bruit', n * n * 5.34);
      n = Q.semis; t = garder(new THREE.DataArrayTexture(semis(n), n, n, 2)); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.unpackAlignment = 1; t.anisotropy = Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; renderer.initTexture(t); t.image = { data: null, width: n, height: n, depth: 2 }; U.uSemis.value = t; poste('cimes, pierres et touffes', n * n * 8 * 1.3333);
      D.matieres = { uniformes: { uMatA: U.uMatA, uMatB: U.uMatB, uMatP: U.uMatP, uMatM: U.uMatM, uMatG: U.uMatG, uMatR: U.uMatR, uBruit: U.uBruit }, couches: NC, couche: function (n) { return coucheDe[n & 31]; }, glsl: '#define Q_COUCHES ' + NC + '\n' + (Q.eco ? '#define Q_ECO\n' : '') + G_MATIERE_U + '\n' + G_COULEUR + '\n' + G_MATIERE };
      donM = donneesMonde(o.donnees);
      return sim.monde.creer({ donnees: donM, renderer: renderer, scene: scene, heure: o.heure, qualite: nomQ, sansDecor: true, depart: { x: (o.depart || {}).x || X0 + COTE / 2, z: (o.depart || {}).z || Z0 + COTE / 2, y: 0 }, progres: function (p, t) { progres(0.3 + 0.45 * p, t); } });
    }).then(function (monde) {
      if (mort) { monde.detruire(); throw new Error('terrain fermé'); }
      m = D.monde = monde; brancher(); if (o.meteo) m.meteo(o.meteo);
      if (nomQ === 'quad-eco') scene.traverse(function (g) { if (g.name === 'monde') g.traverse(function (x) { var a = x.material; if (a && a.isShaderMaterial && a.defines && a.uniforms.uLoinN && !a.defines.ECO) { a.defines.ECO = 1; a.needsUpdate = true; } }); });
      if (!sim.decor || !sim.decor.creer || o.sansDecor) return null;
      return sim.decor.creer({ monde: mondeDecor(), donnees: donneesDecor(donM), renderer: renderer, scene: scene, qualite: nomQ, sans: 'aeroports,ombres,circulation,bateaux', progres: function (p) { progres(0.76 + 0.08 * p, 'Les villages et les forêts…'); } }).then(function (d) {
        m.decor = d; if (d.heure) d.heure(m.heureActuelle); if (d.meteo) d.meteo(m.meteoActuelle);
      }, function (e) { if (root.console) root.console.warn('quad-decor : décor commun indisponible', e); });
    }).then(function () {
      verifie(); progres(0.86, 'La lumière du jour…'); uneLampe.length = 0;
      creerSoleil(); creerHorizon(); creerFenetre(); creerOmbres(); if (lampe) uneLampe.push(lampe);
      majSoleil(0, true); creerSol();
      if (!sim.quadEffets || !sim.quadEffets.creer) return null;
      return Promise.resolve(sim.quadEffets.creer({ THREE: THREE, renderer: renderer, scene: scene, monde: m, sol: S, habiller: D.habiller, fenetre: W, qualite: nomQ })).then(function (e) { E = D.effets = e; }, function (e) { if (root.console) root.console.warn('quad-decor : effets indisponibles', e); });
    }).then(function () { verifie(); progres(0.92, 'Le sol sous les roues…'); return D.preparer((o.depart || {}).x || X0 + COTE / 2, (o.depart || {}).z || Z0 + COTE / 2); }).then(function () { progres(1, 'Prêt'); return D; })['catch'](function (e) { D.detruire(); throw e; });
  }

  GG.sim.quadDecor = { creer: creer, NIVEAUX: NIVEAUX, MONDES: MONDES, DECORS: DECORS, Horizon: Horizon, sommets: sommets };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.quadDecor;
})(typeof self !== 'undefined' ? self : globalThis);
