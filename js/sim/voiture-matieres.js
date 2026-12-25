/*
 * Corniche — matières et lumière de près, partagées par le paysage, la rue et les voitures.
 *
 *   GG.sim.matieres.creer({ THREE, renderer, monde, image(chemin) → Promise, mat (mat.json, facultatif), images ({nom: image}, facultatif), qualite }) → Promise<mx>
 *
 *   mx.couches.<nom>            rang de la matière dans les deux tableaux de textures (enrobe, enrobe-use, gravier, pierre, …)
 *   mx.cotes[rang], mx.teintes[rang]   mètres couverts par l’image ; couleur moyenne linéaire
 *   mx.uniformes                uniformes communs : à fusionner PAR RÉFÉRENCE dans tout nuanceur qui emploie mx.glsl
 *   mx.glsl.declarations, .outils, .matieres, .lumiere, .fin      morceaux de nuanceur (dans cet ordre)
 *       fonctions : vMatiere, vMatiere1 (coordonnées de l’objet, en mètres), vMatiereP, vFin, vTriple (coordonnées du monde : poser d’abord
 *       mxDx = dFdx( vRel ), mxDy = dFdy( vRel ) dans main), vGrain, vNormale, vCreneau, vBande, vH, vBruit ; lumière : vEclaire, vLampes, vSoleil
 *   mx.nuanceur({ sommets, fragments, uniformes, defines, … }) → ShaderMaterial complet (ombre portée, brume, phares, lampes de tunnel)
 *   mx.habiller(materiau, options)     matériau Three standard : ce que fait m.habiller du monde, PLUS les phares et les lampes de tunnel.
 *                               options : celles de m.habiller, et sansPhares, tunnel:false (l’objet n’est jamais sous terre)
 *   mx.phares([{x, y, z, dx, dy, dz, force, codes}])      deux au plus ; force 0 ou liste vide : éteints
 *   mx.meteo({ pluie, mouille, flaques })                  0..1 ; seules les valeurs données changent
 *   mx.tunnel({ part, x, y, z, eclat, r, v, b })                 l’objet suivi est sous terre : jour coupé, lampe la plus proche (posé par le paysage)
 *   mx.maj(dt, camera) ; mx.octets() ; mx.detruire()
 *
 * Unités de lumière : celles du monde (soleil ≈ 4, couleurs linéaires). Les phares et les lampes suivent la même échelle, ajustée pour l’œil de nuit.
 * Toutes les matières tiennent dans DEUX textures (tableaux de couches) : un nuanceur peut les mêler toutes sans épuiser les seize entrées d’un iPhone.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  /* ordre des couches : fixe, les nuanceurs s’en servent en dur */
  var NOMS = ['enrobe', 'enrobe-use', 'gravier', 'pierre', 'moellon', 'roche', 'crepi', 'terre', 'garrigue', 'beton', 'tuile', 'pave'];
  var COTE = [4, 3, 2, 2, 2.5, 4, 2.5, 2.5, 2.5, 3, 2, 1.5];
  var TEINTE = [[0.2361, 0.2211, 0.2093], [0.0966, 0.0955, 0.0848], [0.3048, 0.2752, 0.2278], [0.3324, 0.2794, 0.2003], [0.3707, 0.3239, 0.2495], [0.3513, 0.3146, 0.2542],
    [0.4003, 0.3585, 0.3436], [0.2866, 0.2128, 0.1362], [0.1865, 0.1688, 0.0845], [0.2638, 0.2336, 0.1591], [0.4309, 0.2026, 0.1189], [0.2533, 0.2316, 0.1963]];

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ================================================================== morceaux de nuanceur */

  var DECLARATIONS = [
    'uniform highp sampler2DArray mxCouleur;',
    'uniform highp sampler2DArray mxRelief;',
    'uniform vec4 mxTeinte[ 12 ];',                     // couleur moyenne, 1 / côté
    'uniform vec4 vPharePos[ 2 ];',                     // position par rapport à la caméra, force
    'uniform vec4 vPhareDir[ 2 ];',                     // direction, 1 = codes
    'uniform vec4 vEau;',                               // pluie, sol mouillé, flaques, temps
    'uniform vec4 vSousTerre;',                         // objet suivi : lampe la plus proche (par rapport à la caméra), éclat
    'uniform vec4 vSousTerreT;'                         // teinte de cette lampe ; part de jour coupée
  ].join('\n');

  var OUTILS = [
    /* anticrénelage exact : part d’un pixel de largeur f qui tombe dans des créneaux ou dans une bande */
    'float vCreneau( const in float x, const in float w, in float f ) {',
    '  f = max( f, 1e-4 ); vec2 p = vec2( x - 0.5 * f, x + 0.5 * f );',
    '  vec2 i = floor( p ) * w + min( fract( p ), vec2( w ) ); return clamp( ( i.y - i.x ) / f, 0.0, 1.0 );',
    '}',
    'float vBande( const in float x, const in float a, const in float b, in float f ) {',
    '  f = max( f, 1e-4 ); return clamp( ( min( x + 0.5 * f, b ) - max( x - 0.5 * f, a ) ) / f, 0.0, 1.0 );',
    '}',
    'float vH( const in vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }',
    'vec2 vH2( const in vec2 p ) { vec3 q = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.xx + q.yz ) * q.zy ); }',
    'float vBruit( const in vec2 p ) {',
    '  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );',
    '  return mix( mix( vH( i ), vH( i + vec2( 1.0, 0.0 ) ), f.x ), mix( vH( i + vec2( 0.0, 1.0 ) ), vH( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );',
    '}'
  ].join('\n');

  var MATIERES = [
    /* une matière, sans répétition visible : deux tirages du motif, mêlés le long des formes. uv en mètres ; plat = 1 : décalage libre, 0 : horizontal (assises d’un mur) */
    'void vMatiere( const in int c, const in vec2 m, const in vec2 plat, out vec3 coul, out vec3 rel ) {',
    '  vec2 uv = m * mxTeinte[ c ].w, dx = dFdx( uv ), dy = dFdy( uv );',
    '  float k = textureLod( mGrain, uv * 0.039 + float( c ) * 0.173, 0.0 ).a * 9.0, i = floor( k ), f = fract( k );',
    '  vec2 a = fract( sin( vec2( 3.1, 7.7 ) * i ) * 43.7 ) * plat, b = fract( sin( vec2( 3.1, 7.7 ) * ( i + 1.0 ) ) * 43.7 ) * plat;',
    '  vec3 ca = textureGrad( mxCouleur, vec3( uv + a, float( c ) ), dx, dy ).rgb, cb = textureGrad( mxCouleur, vec3( uv + b, float( c ) ), dx, dy ).rgb;',
    '  f = smoothstep( 0.30, 0.70, f - 0.35 * dot( ca - cb, vec3( 1.0 ) ) );',
    '  coul = mix( ca, cb, f );',
    '  rel = textureGrad( mxRelief, vec3( uv + ( f < 0.5 ? a : b ), float( c ) ), dx, dy ).rgb; rel.xy = rel.xy * 2.0 - 1.0;',
    '}',
    /*
     * la même, sur des coordonnées du monde p (xz, à douze kilomètres de l’origine : un millimètre près) agrandies k fois. Les gradients viennent de la position
     * par rapport à la caméra, sans quoi l’arrondi en donne de nuls et la matière scintille : poser mxDx = dFdx( vRel ), mxDy = dFdy( vRel ) au début de main().
     */
    'vec3 mxDx, mxDy;',
    'void vMatiereP( const in int c, const in vec2 p, const in float k0, out vec3 coul, out vec3 rel ) {',
    '  float e = mxTeinte[ c ].w * k0; vec2 uv = p * e, dx = mxDx.xz * e, dy = mxDy.xz * e;',
    '  float k = textureLod( mGrain, uv * 0.039 + float( c ) * 0.173, 0.0 ).a * 9.0, i = floor( k ), f = fract( k );',
    '  vec2 a = fract( sin( vec2( 3.1, 7.7 ) * i ) * 43.7 ), b = fract( sin( vec2( 3.1, 7.7 ) * ( i + 1.0 ) ) * 43.7 );',
    '  vec3 ca = textureGrad( mxCouleur, vec3( uv + a, float( c ) ), dx, dy ).rgb, cb = textureGrad( mxCouleur, vec3( uv + b, float( c ) ), dx, dy ).rgb;',
    '  f = smoothstep( 0.30, 0.70, f - 0.35 * dot( ca - cb, vec3( 1.0 ) ) ); coul = mix( ca, cb, f );',
    '  rel = textureGrad( mxRelief, vec3( uv + ( f < 0.5 ? a : b ), float( c ) ), dx, dy ).rgb; rel.xy = rel.xy * 2.0 - 1.0;',
    '}',
    'vec4 vFin( const in vec2 p, const in float e ) { return textureGrad( mGrain, p / e, mxDx.xz / e, mxDy.xz / e ); }',
    /* la même, un seul tirage : moins chère, pour ce qui est loin ou petit */
    'void vMatiere1( const in int c, const in vec2 m, out vec3 coul, out vec3 rel ) {',
    '  vec3 uv = vec3( m * mxTeinte[ c ].w, float( c ) );',
    '  coul = texture( mxCouleur, uv ).rgb; rel = texture( mxRelief, uv ).rgb; rel.xy = rel.xy * 2.0 - 1.0;',
    '}',
    /* grain seul : couleur ÷ moyenne (≈ 1 en moyenne) */
    'vec3 vGrain( const in int c, const in vec3 coul ) { return coul / mxTeinte[ c ].rgb; }',
    /* normale détaillée : T vers +u, B vers +v (vers le bas de l’image) */
    'vec3 vNormale( const in vec3 N, const in vec3 T, const in vec3 B, const in vec2 r, const in float force ) {',
    '  return normalize( N * sqrt( max( 0.15, 1.0 - dot( r, r ) ) ) + ( T * r.x - B * r.y ) * force );',
    '}',
    /* trois axes, pour les falaises : p en mètres, agrandi k fois, N lissée */
    'void vTriple( const in int c, const in vec3 p, const in float k, const in vec3 N, out vec3 coul, out vec3 nor, out float rug ) {',
    '  vec3 w = pow( abs( N ), vec3( 6.0 ) ); w /= w.x + w.y + w.z; float e = mxTeinte[ c ].w * k, z = float( c ); vec3 q = p * e, a = mxDx * e, b = mxDy * e;',
    '  vec3 u1 = vec3( q.z, - q.y, z ), u2 = vec3( q.x, - q.y, z ), u3 = vec3( q.xz, z );',
    '  coul = textureGrad( mxCouleur, u1, vec2( a.z, - a.y ), vec2( b.z, - b.y ) ).rgb * w.x + textureGrad( mxCouleur, u2, vec2( a.x, - a.y ), vec2( b.x, - b.y ) ).rgb * w.z + textureGrad( mxCouleur, u3, a.xz, b.xz ).rgb * w.y;',
    '  vec3 r1 = textureGrad( mxRelief, u1, vec2( a.z, - a.y ), vec2( b.z, - b.y ) ).rgb, r2 = textureGrad( mxRelief, u2, vec2( a.x, - a.y ), vec2( b.x, - b.y ) ).rgb, r3 = textureGrad( mxRelief, u3, a.xz, b.xz ).rgb;',
    '  r1.xy = r1.xy * 2.0 - 1.0; r2.xy = r2.xy * 2.0 - 1.0; r3.xy = r3.xy * 2.0 - 1.0;',
    '  nor = normalize( N + vec3( 0.0, r1.y, r1.x ) * w.x + vec3( r2.x, r2.y, 0.0 ) * w.z + vec3( r3.x, 0.0, - r3.y ) * w.y );',
    '  rug = r1.z * w.x + r2.z * w.z + r3.z * w.y;',
    '}'
  ].join('\n');

  /* phares : éclairement reçu (et reflet), faisceaux de codes européens (coupure nette, remontée à droite) ou de route */
  var PHARES = [
    'float vFaisceau( const in vec3 L, const in vec3 f, const in float codes ) {',
    '  float a = dot( L, f ); if ( a <= 0.05 ) return 0.0;',
    '  vec3 r = normalize( vec3( - f.z, 0.0, f.x ) ), u = cross( r, f );',
    '  float h = dot( L, r ) / a, v = dot( L, u ) / a;',
    '  float large = exp( - h * h * 2.6 ) * exp( - max( - v - 0.02, 0.0 ) * 5.5 );',                                                // nappe proche, d’un trottoir à l’autre
    '  float coup = - 0.010 + 0.24 * clamp( h, 0.0, 0.16 );',
    '  float net = 1.0 - smoothstep( coup - 0.006, coup + 0.012, v );',
    '  float pc = exp( - pow( abs( h - 0.03 ) / 0.20, 2.0 ) - pow( abs( v + 0.022 ) / 0.050, 2.0 ) );',
    '  float cod = net * ( 0.34 * large + 1.05 * pc ) + 0.006 * exp( - h * h * 3.0 ) * exp( - v * v * 14.0 );',                        // un rien de lumière perdue au-dessus de la coupure
    '  float rou = 0.34 * large * ( 1.0 - smoothstep( 0.10, 0.32, v ) ) + 1.75 * exp( - pow( abs( h ) / 0.15, 2.0 ) - pow( abs( v ) / 0.085, 2.0 ) ) + 0.35 * exp( - h * h * 8.0 - v * v * 22.0 );',
    '  return mix( rou, cod, codes );',
    '}',
    /* E : éclairement diffus ; S : reflet vers l’œil ; retro : ce que renvoie droit vers la lampe une peinture à billes, un catadioptre */
    'void vPhares( const in vec3 rel, const in vec3 N, const in vec3 V, const in float rug, const in float retro, out vec3 E, out vec3 S ) {',
    '  E = vec3( 0.0 ); S = vec3( 0.0 );',
    '  for ( int i = 0; i < 2; i ++ ) {',
    '    float fo = vPharePos[ i ].w; if ( fo <= 0.0 ) continue;',
    '    vec3 q = rel - vPharePos[ i ].xyz; float l = length( q ); vec3 L = q / max( l, 0.01 );',
    '    float I = fo * ( 1.0 + 0.8 * vEau.y ) * vFaisceau( L, vPhareDir[ i ].xyz, vPhareDir[ i ].w ); if ( I < 1e-4 ) continue;',
    '    float nl = max( - dot( N, L ), 0.0 ), aff = 1.0 / ( 1.0 + l * l * 0.0020 );',
    /* un sol rasant ne reçoit presque rien, mais son grain, lui, fait face à la lampe : la réponse remonte en incidence rasante */
    '    float e = I * aff * ( nl * 0.40 + 0.85 * sqrt( nl ) * ( 1.0 - nl ) );',
    '    E += vec3( 1.0, 0.955, 0.87 ) * e * ( 1.0 + retro * 5.0 );',
    '    vec3 H = normalize( - L - V ); float nh = max( dot( N, H ), 0.0 ), a2 = rug * rug; a2 *= a2; float d = nh * nh * ( a2 - 1.0 ) + 1.0;',
    '    float F = 0.03 + 0.97 * pow( 1.0 - max( dot( - V, H ), 0.0 ), 5.0 );',
    '    S += vec3( 1.0, 0.955, 0.87 ) * I * aff * nl * min( a2 / ( PI * d * d ), 40.0 ) * F * 0.25;',
    '  }',
    '  E /= 1.0 + 0.085 * E.g;',                                                                  // l’œil se ferme un peu devant un mur tout proche
    '}'
  ].join('\n');

  /* Ombre portée : seize lectures pondérées (filtre en toit), au lieu des dix-sept lectures dures de three.js — même prix, plus de marches d’escalier ;
     elle s’efface au bord de la carte au lieu de s’arrêter net */
  var OMBRE_DOUCE = [
    'float getShadowMask() {',
    '#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0',
    '  if ( ! receiveShadow ) return 1.0;',
    '  vec3 c = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w; c.z += directionalLightShadows[ 0 ].shadowBias; vec2 b = abs( c.xy - 0.5 ); float bord = max( b.x, b.y );',
    '  if ( ! ( bord < 0.495 && c.z < 1.0 ) ) return 1.0;',                                       // écrit ainsi pour qu’une normale nulle rende « au soleil »
    '  vec2 t = directionalLightShadows[ 0 ].shadowMapSize, p = c.xy * t - 0.5, i = floor( p ), f = p - i; vec4 wx = vec4( 1.0 - f.x, 1.0, 1.0, f.x ), wy = vec4( 1.0 - f.y, 1.0, 1.0, f.y ); float s = 0.0;',
    '  for ( int y = 0; y < 4; y ++ ) for ( int x = 0; x < 4; x ++ ) s += wx[ x ] * wy[ y ] * step( c.z, unpackRGBAToDepth( texture2D( directionalShadowMap[ 0 ], ( i + vec2( float( x ), float( y ) ) - 0.5 ) / t ) ) );',
    '  return mix( s / 9.0, 1.0, smoothstep( 0.44, 0.495, bord ) );',
    '#else', '  return 1.0;', '#endif', '}'
  ].join('\n');

  var LUMIERE = [
    /*
     * vEclaire : tout ce qui éclaire un point de près.
     *   alb couleur (linéaire) ; N normale ; rug rugosité 0..1 ; f0 reflet de face ; ao creux 0..1 ; retro 0 (mat) à 1 (peinture à billes), 6 pour le film d’un panneau ;
     *   rel point − caméra ; so soleil reçu 0..1 (ombres comprises) ; jour part de ciel visible 0..1 (0 au fond d’un tunnel) ;
     *   lampe éclairement des lampes de tunnel ; horizon : sinus de hauteur sous lequel le reflet voit « pres » et non le ciel
     */
    'vec3 vEclaire( const in vec3 alb, const in vec3 N, const in float rug, const in float f0, const in float ao, const in float retro, const in vec3 rel,',
    '               const in float so, const in float jour, const in vec3 lampe, const in float horizon, const in vec3 pres ) {',
    '  vec3 V = normalize( rel );',
    '  float nl = max( dot( N, uLumDir ), 0.0 ), nv = max( dot( N, - V ), 0.03 );',
    '  vec3 S = uLumCoul * so, amb = mix( uSolE, uCielE, 0.5 + 0.5 * N.y ); amb = mix( amb, vec3( dot( amb, vec3( 0.25, 0.60, 0.15 ) ) ) * vec3( 1.02, 1.0, 0.96 ), 0.42 ); amb *= 1.0 + 0.45 * ( 1.0 - smoothstep( 200.0, 900.0, length( rel ) ) ); amb += vec3( 0.020, 0.025, 0.036 ) * uNuit;',   // l’œil s’accommode : une ombre n’est pas bleu vif
    '  vec3 E = S * nl * 1.12 + amb * ao * jour + lampe;',
    '  vec3 sp = vec3( 0.0 );',
    '  float a = max( rug * rug, 0.002 ), a2 = a * a;',
    '  if ( nl > 0.0 && so > 0.0 ) {',
    '    vec3 H = normalize( uLumDir - V ); float nh = max( dot( N, H ), 0.0 ), d = nh * nh * ( a2 - 1.0 ) + 1.0, F = f0 + ( 1.0 - f0 ) * pow( 1.0 - max( dot( - V, H ), 0.0 ), 5.0 );',
    '    float k = a * 0.5, vis = 0.25 / ( ( nl * ( 1.0 - k ) + k ) * ( nv * ( 1.0 - k ) + k ) );',
    '    sp += S * nl * min( a2 / ( PI * d * d ), 900.0 ) * vis * F;',
    '  }',
    '  vec3 R = reflect( V, N ); R.y = abs( R.y );',
    '  float F = f0 + ( max( 1.0 - rug, f0 ) - f0 ) * pow( 1.0 - nv, 5.0 );',
    '  vec3 ciel = mix( mCielDe( R ), amb * RECIPROCAL_PI, smoothstep( 0.22, 0.72, rug ) ) * jour;',
    '  float vu = smoothstep( horizon - 0.02 - 0.25 * rug, horizon + 0.03 + 0.25 * rug, R.y );',
    '  sp += mix( pres * ( amb * jour + 0.5 * S * uLumDir.y + lampe ) * RECIPROCAL_PI, ciel, vu ) * F * mix( 1.0, ao, 0.7 );',
    '  vec3 Ep, Sp; vPhares( rel, N, V, max( rug, 0.08 ), retro, Ep, Sp );',
    '  return alb * ( E + Ep ) * RECIPROCAL_PI + sp + Sp;',
    '}',
    /* soleil reçu : relief lointain, nuages, carte d’ombre */
    'float vSoleil( const in vec3 P ) { return mOmbreRelief( P + vec3( 0.0, 2.0, 0.0 ) ) * mOmbreNuages( P ); }',
    /* ondes des gouttes sur l’eau : pente du plan d’eau */
    'vec2 vGouttes( const in vec2 p, const in float t ) {',
    '  vec2 s = vec2( 0.0 );',
    '  for ( int k = 0; k < 2; k ++ ) {',
    '    vec2 q = p * ( 5.0 + 3.7 * float( k ) ) + float( k ) * 17.3, i = floor( q ), h = vH2( i ), c = fract( q ) - 0.25 - 0.5 * h;',
    '    float a = fract( t * 1.7 + h.x * 7.0 + h.y * 3.0 ), r = length( c );',
    '    s += c / max( r, 0.02 ) * sin( clamp( ( r - a * 0.5 ) * 40.0, -3.1416, 3.1416 ) ) * ( 1.0 - a ) * step( r, 0.5 );',
    '  }',
    '  return s;',
    '}'
  ].join('\n');

  var FIN = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';

  /* ajouté aux matériaux Three standard (voitures, façades, arbres) */
  var HAB_F = [
    '{',
    '  vec3 hN = inverseTransformDirection( normal, viewMatrix ), hV = normalize( vBrumeRel ), hE, hS;',
    '#ifdef HAB_PHARES',
    '  vPhares( vBrumeRel, hN, hV, max( HAB_RUG, 0.08 ), 0.0, hE, hS );',
    '  reflectedLight.directDiffuse += hE * RECIPROCAL_PI * diffuseColor.rgb; reflectedLight.directSpecular += hS;',
    '#endif',
    '#ifdef HAB_TUNNEL',
    '  if ( vSousTerreT.w > 0.0 ) {',
    '    vec3 hq = vSousTerre.xyz - vBrumeRel; float hl = length( hq );',
    '    reflectedLight.indirectDiffuse *= 1.0 - vSousTerreT.w; reflectedLight.directDiffuse *= 1.0 - vSousTerreT.w; reflectedLight.directSpecular *= 1.0 - vSousTerreT.w; reflectedLight.indirectSpecular *= 1.0 - 0.85 * vSousTerreT.w;',
    '    reflectedLight.directDiffuse += vSousTerreT.rgb * ( vSousTerre.w * max( dot( hN, hq / hl ), 0.0 ) * 14.0 / ( 6.0 + hl * hl ) + 0.10 ) * vSousTerreT.w * RECIPROCAL_PI * diffuseColor.rgb;',
    '#ifdef HAB_PHARES',
    '    reflectedLight.directDiffuse += hE * vSousTerreT.w * RECIPROCAL_PI * diffuseColor.rgb;',
    '#endif',
    '  }',
    '#endif',
    '}'
  ].join('\n');

  /* ================================================================== textures en tableau */
  /*
   * Un tableau de textures, rempli couche par couche sans jamais tout renvoyer : Three (r159) ne sait envoyer que le tout.
   * La texture est créée ici et confiée au moteur, qui se contente alors de la brancher.
   */
  function tableau(renderer, THREE, o) {
    var gl = renderer.getContext(), t = new THREE.DataArrayTexture(null, o.l, o.h, o.n), id = gl.createTexture(), T = gl.TEXTURE_2D_ARRAY, p = renderer.properties.get(t);
    var nv = o.niveaux || 1, vivant = true;
    function lier() { renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(T, id); }
    p.__webglTexture = id; p.__webglInit = true; p.__cacheKey = 'corniche';
    lier();
    gl.texStorage3D(T, nv, o.interne, o.l, o.h, o.n);
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, o.lisse ? (nv > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR) : gl.NEAREST);
    gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, o.lisse ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(T, gl.TEXTURE_WRAP_S, o.repete ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(T, gl.TEXTURE_WRAP_T, o.repete ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(T, gl.TEXTURE_MAX_LEVEL, nv - 1);
    var ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext && o.lisse && o.aniso > 1) gl.texParameterf(T, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(o.aniso, renderer.capabilities.getMaxAnisotropy()));
    renderer.state.unbindTexture();
    function regler() {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    }
    return {
      tex: t,
      /* une couche (ou un niveau de mipmap) : donnees = tableau typé, image ou toile */
      envoyer: function (couche, donnees, niveau, l, h) {
        if (!vivant) return;
        lier(); regler();
        niveau = niveau || 0; l = l || o.l; h = h || o.h;
        if (donnees.BYTES_PER_ELEMENT) gl.texSubImage3D(T, niveau, 0, 0, couche, l, h, 1, o.format, o.type, donnees);
        else gl.texSubImage3D(T, niveau, 0, 0, couche, l, h, 1, o.format, o.type, donnees);
        renderer.state.unbindTexture();
      },
      mipmaps: function () { if (!vivant) return; lier(); gl.generateMipmap(T); renderer.state.unbindTexture(); },
      octets: Math.round(o.l * o.h * o.n * o.octets * (nv > 1 ? 1.333 : 1)),
      detruire: function () { if (!vivant) return; vivant = false; gl.deleteTexture(id); renderer.properties.remove(t); }
    };
  }

  /* ================================================================== réserve de sommets */
  /*
   * Une grande réserve de sommets et d’indices qui ne vit que dans la mémoire graphique : gardée aussi en JavaScript, comme Three le fait, elle
   * pèserait deux fois (30 Mo pour le paysage et la rue). On écrit chaque morceau à sa place, une fois ; rien n’est relu.
   * p : { sommets, indices, attributs: { nom: 'f32' | 'i16' | 'i8' | 'u8' } }, quatre composantes chacun ; i8 et u8 sont ramenés à −1..1 et 0..1.
   * p.vive : une toute petite réserve, récrite à chaque image (le train). On n’y attend pas la puce : en garder une copie ne coûte rien.
   * Rend { attributs: { nom: attribut }, indices, ecrire(nom, sommet, tableau, n), indicer(place, tableau, n, base), octets }. Le « dispose » de la géométrie libère les tampons.
   */
  var TAMPON = null;
  /*
   * Avant de retoucher ces tampons, la puce doit avoir fini l’image qui s’en sert. Sinon Safari (Metal) recopie le tampon entier à chaque écriture :
   * jusqu’à 316 Mo recopiés pour une seule image, quand un quartier arrive. Une attente par image au plus, quatre à huit par seconde en roulant.
   */
  function reposer(renderer) {
    var n = renderer.info.render.frame;
    if (renderer._reposee === n) return;
    renderer._reposee = n; renderer.getContext().finish();
  }
  function reserve(renderer, THREE, p) {
    var gl = renderer.getContext(), T = { f32: [gl.FLOAT, 4, false], i16: [gl.SHORT, 2, false], i8: [gl.BYTE, 1, true], u8: [gl.UNSIGNED_BYTE, 1, true] }, R = { attributs: {}, indices: null, octets: 0 }, k;
    function attribut(nom) {
      var t = T[p.attributs[nom]], id = gl.createBuffer(), a = new THREE.GLBufferAttribute(id, t[0], 4, t[1], p.sommets), o = p.sommets * 4 * t[1];
      a.normalized = t[2]; gl.bindBuffer(gl.ARRAY_BUFFER, id); gl.bufferData(gl.ARRAY_BUFFER, o, gl.DYNAMIC_DRAW); R.octets += o;
      return a;
    }
    for (k in p.attributs) R.attributs[k] = attribut(k);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    /* un tampon d’indices se déclare tel à sa première attache : hors de tout tableau de sommets, pour ne rien déranger */
    var vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING), ib = gl.createBuffer();
    gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, p.indices * 4, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null); gl.bindVertexArray(vao);
    R.octets += p.indices * 4; R.indices = new THREE.GLBufferAttribute(ib, gl.UNSIGNED_INT, 1, 4, p.indices);
    if (!TAMPON) TAMPON = new Uint32Array(16384);
    R.ecrire = function (nom, sommet, tab, n) {
      if (!n) return;
      if (!p.vive) reposer(renderer);
      var a = R.attributs[nom]; gl.bindBuffer(gl.ARRAY_BUFFER, a.buffer); gl.bufferSubData(gl.ARRAY_BUFFER, sommet * 4 * a.elementSize, tab, 0, n * 4);
    };
    R.indicer = function (place, tab, n, base) {
      var i = 0, j, m;
      if (!n) return;
      if (!p.vive) reposer(renderer);
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, ib);
      while (i < n) { m = Math.min(16384, n - i); for (j = 0; j < m; j++) TAMPON[j] = tab[i + j] + base; gl.bufferSubData(gl.COPY_WRITE_BUFFER, (place + i) * 4, TAMPON, 0, m); i += m; }
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
    };
    return R;
  }

  /* ================================================================== création */
  /*
   * o.images (facultatif) : images déjà décodées, par nom, { 'enrobe': ImageBitmap… }. Elles deviennent les nôtres : chacune est envoyée puis fermée,
   * et retirée de la liste (décodées, les 27 du jeu pèsent 60 Mo). Ce qui ne nous sert pas reste dans mx.images, pour la rue.
   */
  function creer(o) {
    var THREE = o.THREE || root.THREE, renderer = o.renderer, monde = o.monde, gl = renderer.getContext(), jetables = [], mort = false, n = NOMS.length, cote = o.qualite === 'eco' ? 256 : 512, coteR = o.qualite === 'haute' ? 512 : 256;
    /* relief et rugosité : la moitié suffit hors « haute » (12 Mo de moins, la couleur garde tout son grain) ; en « eco », la couleur aussi (12 Mo de plus) */
    function niv(c) { return c === 512 ? 10 : 9; }
    var aniso = o.qualite === 'haute' ? 8 : o.qualite === 'eco' ? 2 : 4;
    function V4(a, b, c, d) { return new THREE.Vector4(a, b, c, d); }
    var coul = tableau(renderer, THREE, { l: cote, h: cote, n: n, niveaux: niv(cote), interne: gl.SRGB8_ALPHA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, octets: 4, lisse: true, repete: true, aniso: aniso });
    var reli = tableau(renderer, THREE, { l: coteR, h: coteR, n: n, niveaux: niv(coteR), interne: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, octets: 4, lisse: true, repete: true, aniso: aniso });
    var teintes = [], i;
    for (i = 0; i < n; i++) teintes.push(V4(TEINTE[i][0], TEINTE[i][1], TEINTE[i][2], 1 / COTE[i]));
    var U = {
      mxCouleur: { value: coul.tex }, mxRelief: { value: reli.tex }, mxTeinte: { value: teintes },
      vPharePos: { value: [V4(0, 0, 0, 0), V4(0, 0, 0, 0)] }, vPhareDir: { value: [V4(0, 0, -1, 1), V4(0, 0, -1, 1)] },
      vEau: { value: V4(0, 0, 0, 0) }, vSousTerre: { value: V4(0, 3, 0, 0) }, vSousTerreT: { value: V4(1, 0.72, 0.4, 0) }
    };
    var couches = {}; NOMS.forEach(function (k, j) { couches[k] = j; });
    var lampes = [{ x: 0, y: 0, z: 0, f: 0 }, { x: 0, y: 0, z: 0, f: 0 }], sous = { part: 0, x: 0, y: 0, z: 0, eclat: 0 };

    var mx = {
      noms: NOMS, couches: couches, cotes: COTE.slice(), teintes: TEINTE, uniformes: U, monde: monde,
      glsl: { declarations: DECLARATIONS, outils: OUTILS, matieres: MATIERES, lumiere: PHARES + '\n' + LUMIERE, fin: FIN },
      eau: { pluie: 0, mouille: 0, flaques: 0 },
      tableau: function (p) { return tableau(renderer, THREE, p); },
      reserve: function (p) { return reserve(renderer, THREE, p); },
      images: o.images || {}
    };
    /* une image déjà décodée : elle quitte la liste, à qui la prend de la fermer ; null si elle n’y est pas */
    mx.prendre = function (nom) { var img = mx.images[nom] || null; if (img) delete mx.images[nom]; return img; };

    /* nuanceur entier : on n’écrit que ses varyings, son main() et ses uniformes propres */
    var MU = monde.uniformes, COMMUNS = ['mCielLut', 'mAzSoleil', 'mBrumeR', 'mBrumeA', 'mOmbreTex', 'mZone', 'mNuages', 'mNuagesB', 'mGrain', 'uLumDir', 'uLumCoul', 'uCielE', 'uSolE', 'uNuit', 'uTemps', 'uPixel'];
    var DECL_MONDE = 'uniform vec3 uLumDir;\nuniform vec3 uLumCoul;\nuniform vec3 uCielE;\nuniform vec3 uSolE;\nuniform float uNuit;\nuniform float uTemps;\nuniform float uPixel;';
    mx.nuanceur = function (p) {
      var u = {}, k, lum = p.lumieres === false ? null : THREE.UniformsUtils.clone(THREE.UniformsLib.lights);
      COMMUNS.forEach(function (c) { u[c] = MU[c]; });
      for (k in U) u[k] = U[k];
      if (lum) for (k in lum) u[k] = lum[k];
      for (k in p.uniformes) u[k] = p.uniformes[k];
      var g = monde.glsl;
      var m = new THREE.ShaderMaterial({
        uniforms: u, defines: p.defines || {}, lights: !!lum, side: p.cote === undefined ? THREE.FrontSide : p.cote, transparent: !!p.transparent, depthWrite: p.profondeur !== false,
        vertexShader: 'precision highp sampler2DArray;\nprecision highp usampler2DArray;\nprecision highp usampler2D;\n#include <common>\n' + (lum ? '#include <shadowmap_pars_vertex>\n' : '') + OUTILS + '\nuniform vec4 vEau;\nuniform float uTemps;\nuniform float uNuit;\nuniform sampler2D mGrain;\n' + p.sommets,
        fragmentShader: ['precision highp sampler2DArray;', 'precision highp usampler2DArray;', 'precision highp usampler2D;', '#include <common>', '#include <packing>',
          lum ? '#include <lights_pars_begin>\n#include <shadowmap_pars_fragment>\n' + OMBRE_DOUCE : 'float getShadowMask() { return 1.0; }',
          g.uniformes, g.ombreUniformes, DECL_MONDE, DECLARATIONS, g.brume, g.ombre, OUTILS, MATIERES, PHARES, LUMIERE, p.fragments].join('\n')
      });
      if (p.melange) m.blending = p.melange;
      m.alphaToCoverage = !!p.couverture;
      jetables.push(m);
      return m;
    };

    var num = 0;
    mx.habiller = function (mat, opt) {
      if (!mat || (mat.userData && mat.userData.corniche)) return mat;
      opt = opt || {};
      monde.habiller(mat, opt);
      var avant = mat.onBeforeCompile, cleAvant = mat.customProgramCacheKey;
      var eclaire = mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial;
      if (!eclaire || (opt.sansPhares && opt.tunnel === false)) { mat.userData.corniche = true; return mat; }
      var cle = 'mx' + (opt.sansPhares ? 0 : 1) + (opt.tunnel === false ? 0 : 1), rang = num++;
      mat.onBeforeCompile = function (sh, r) {
        avant.call(mat, sh, r);
        ['vPharePos', 'vPhareDir', 'vEau', 'vSousTerre', 'vSousTerreT'].forEach(function (k) { sh.uniforms[k] = U[k]; });
        var d = (opt.sansPhares ? '' : '#define HAB_PHARES\n') + (opt.tunnel === false ? '' : '#define HAB_TUNNEL\n') + '#define HAB_RUG ' + (mat.isMeshStandardMaterial ? 'material.roughness' : '0.8') + '\n' +
          'uniform vec4 vPharePos[ 2 ];\nuniform vec4 vPhareDir[ 2 ];\nuniform vec4 vEau;\nuniform vec4 vSousTerre;\nuniform vec4 vSousTerreT;\n';
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + d + PHARES).replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + HAB_F);
      };
      mat.customProgramCacheKey = function () { return cle + '|' + (cleAvant ? cleAvant.call(mat) : rang); };
      mat.userData.corniche = true; mat.needsUpdate = true;
      return mat;
    };

    mx.phares = function (l) {
      for (var i = 0; i < 2; i++) {
        var a = lampes[i], s = l && l[i];
        a.f = s ? +s.force || 0 : 0;
        if (!a.f) continue;
        a.x = s.x; a.y = s.y; a.z = s.z;
        var n = Math.sqrt(s.dx * s.dx + s.dy * s.dy + s.dz * s.dz) || 1;
        U.vPhareDir.value[i].set(s.dx / n, s.dy / n, s.dz / n, s.codes === false ? 0 : 1);
      }
    };
    mx.meteo = function (e) {
      if (!e) return mx.eau;
      if (e.pluie !== undefined) mx.eau.pluie = borne(+e.pluie || 0, 0, 1);
      if (e.mouille !== undefined) mx.eau.mouille = borne(+e.mouille || 0, 0, 1);
      if (e.flaques !== undefined) mx.eau.flaques = borne(+e.flaques || 0, 0, 1);
      return mx.eau;
    };
    mx.tunnel = function (s) {
      if (!s) { sous.part = 0; return; }
      sous.part = s.part; sous.x = s.x; sous.y = s.y; sous.z = s.z; sous.eclat = s.eclat;
      if (s.r !== undefined) { U.vSousTerreT.value.x = s.r; U.vSousTerreT.value.y = s.v; U.vSousTerreT.value.z = s.b; }
    };
    var temps = 0;
    mx.maj = function (dt, camera) {
      var e = camera.matrixWorld.elements, i, a;
      temps = (temps + (dt || 0)) % 600;
      for (i = 0; i < 2; i++) { a = lampes[i]; U.vPharePos.value[i].set(a.x - e[12], a.y - e[13], a.z - e[14], a.f); }
      U.vEau.value.set(mx.eau.pluie, mx.eau.mouille, mx.eau.flaques, temps);
      U.vSousTerre.value.set(sous.x - e[12], sous.y - e[13], sous.z - e[14], sous.eclat); U.vSousTerreT.value.w = sous.part;
    };
    mx.octets = function () { return coul.octets + reli.octets; };
    mx.detruire = function () {
      if (mort) return;
      mort = true; coul.detruire(); reli.detruire(); fermerImages();
      jetables.forEach(function (x) { x.dispose(); }); jetables.length = 0;
    };

    /* images : une à la fois, puis les mipmaps ; une matière absente laisse un gris moyen */
    function fermerImages() { for (var k in mx.images) { if (mx.images[k] && mx.images[k].close) mx.images[k].close(); delete mx.images[k]; } }
    mx.fermerImages = fermerImages;
    function prendre(nom) {
      var img = mx.prendre(nom);
      if (img) return Promise.resolve(img);
      return Promise.resolve().then(function () { return o.image('mat/' + nom + '.webp'); });
    }
    function poser(T, rang, nom, defaut, cote) {
      return prendre(nom).then(function (img) {
        if (mort) { if (img.close) img.close(); return; }
        var src = img;
        if (img.width !== cote || img.height !== cote) { var c = document.createElement('canvas'); c.width = c.height = cote; c.getContext('2d').drawImage(img, 0, 0, cote, cote); src = c; }
        T.envoyer(rang, src);
        if (img.close) img.close();
        if (src !== img) src.width = src.height = 0;
      }, function (e) {
        var d = new Uint8Array(cote * cote * 4), k; for (k = 0; k < d.length; k += 4) { d[k] = defaut[0]; d[k + 1] = defaut[1]; d[k + 2] = defaut[2]; d[k + 3] = 255; }
        if (!mort) T.envoyer(rang, d);
        if (root.console) root.console.warn('corniche : matière absente', nom, e && e.message);
      });
    }
    function srvb(v) { return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); }
    var suite = [];
    NOMS.forEach(function (nom, r) { var t = TEINTE[r]; suite.push([coul, r, nom, [srvb(t[0]), srvb(t[1]), srvb(t[2])], cote], [reli, r, nom + '-r', [128, 128, 215], coteR]); });
    function ouvrier() { var s = suite.shift(); if (!s || mort) return Promise.resolve(); return poser(s[0], s[1], s[2], s[3], s[4]).then(ouvrier); }
    return Promise.all([ouvrier(), ouvrier(), ouvrier(), ouvrier()]).then(function () {
      if (mort) throw new Error('matières fermées');
      coul.mipmaps(); reli.mipmaps();
      return mx;
    });
  }

  GG.sim.matieres = { creer: creer, tableau: tableau, reserve: reserve, NOMS: NOMS, COTES: COTE, TEINTES: TEINTE };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.matieres;
})(typeof self !== 'undefined' ? self : globalThis);
