/*
 * GGgames — Corniche : les voitures que l’on voit. Cahier : docs/JEU-VOITURE.md, § 4 (carrosseries, § 4.1 ; interface, § 4.3).
 *
 *   GG.sim.voitures.creer(id, { THREE, monde, renderer, lire(fichier, 'bin'|'image') → Promise, qualite, teinte, poste:bool, matieres (GG.sim.matieres, facultatif) }) → Promise<a>
 *     a.groupe                       à ajouter à la scène ; origine : milieu des essieux, au sol ; nez vers −z
 *     a.poste                        l’habitacle (objet de GG.sim.cockpit), ou null
 *     a.maj(v, dt, { nuit, pluie, tunnel, camera, route:{ hg, hd, dg, dd }, croises:[{ x, y, z, force }] })      v : état de GG.sim.conduite ; à appeler une fois par image
 *     a.poser(x, y, z, cap)          sans physique (garage, choix de la voiture) ; a.maj(null, dt, …) suffit ensuite
 *     a.teinte(n) ; a.teintes [{ nom }] ; a.vue('dedans'|'dehors') ; a.niveau(0|1|2|'auto') ; a.salir(0..1) ; a.detruire()
 *     a.feux({ phares:0|1|2, stop, recul, g, d, detresse })      sans appel : stop et recul se déduisent de v
 *     a.lumieres [{ x, y, z, dx, dy, dz, force, codes }]         les deux phares dans le monde, pour mx.phares(a.lumieres)
 *     a.oeil { x, y, z, fov, tangage } ; a.cameras { capot, poursuite, large }       repère de la voiture
 *     a.mesures() → { triangles, appels, octets }
 *   GG.sim.voitures.circulation({ THREE, monde, lire, qualite }) → Promise<c> ; c.maj(trafic, camera, dt) ; c.detruire()
 *   GG.sim.voitures.retro({ renderer, scene, qualite }) → { texture, rendre(camera, v), detruire() }
 *   GG.sim.voitures.TEINTES[id], FICHES[id]
 *
 * Une voiture = deux appels de dessin (l’opaque, les vitres), son ombre de contact et l’éclat de ses feux. Chaque sommet porte sa matière et la pièce mobile à
 * laquelle il appartient (roues, volant, essuie-glaces) : tout se décide dans un seul nuanceur, sans changer de matériau.
 * Le vernis reflète le ciel du monde, et le proche tel qu’il défile : murs et verdure de chaque côté, chaussée, lampes de tunnel, phares d’en face.
 * Modèles : outils/voitures/exterieur.py et circulation.py → data/corniche/voitures/.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function vers(v, but, k) { return v + (but - v) * borne(k, 0, 1); }

  /* ================================================================== teintes : couleur du fond (linéaire), nacre (couleur rasante), paillettes, second ton */
  var TEINTES = {
    pitchoun: [
      { nom: 'Jaune mimosa', c: [0.86, 0.46, 0.022], n: [0.95, 0.62, 0.06], m: 0.10, s: [0.80, 0.78, 0.72] },
      { nom: 'Menthe', c: [0.27, 0.56, 0.42], n: [0.40, 0.66, 0.54], m: 0.18, s: [0.80, 0.78, 0.72] },
      { nom: 'Corail', c: [0.80, 0.135, 0.075], n: [0.92, 0.26, 0.14], m: 0.15, s: [0.80, 0.78, 0.72] }
    ],
    farandole: [
      { nom: 'Rouge cerise', c: [0.42, 0.010, 0.012], n: [0.55, 0.03, 0.03], m: 0.0, s: [0.05, 0.035, 0.028] },
      { nom: 'Crème', c: [0.76, 0.66, 0.46], n: [0.80, 0.72, 0.54], m: 0.0, s: [0.10, 0.035, 0.025] },
      { nom: 'Bleu Riviera', c: [0.055, 0.27, 0.46], n: [0.12, 0.40, 0.60], m: 0.0, s: [0.05, 0.035, 0.028] }
    ],
    girelle: [
      { nom: 'Bleu nuit', c: [0.010, 0.030, 0.105], n: [0.06, 0.16, 0.42], m: 0.75, s: [0.012, 0.013, 0.015] },
      { nom: 'Orange', c: [0.78, 0.16, 0.012], n: [0.95, 0.36, 0.05], m: 0.55, s: [0.012, 0.013, 0.015] },
      { nom: 'Vert', c: [0.075, 0.24, 0.045], n: [0.30, 0.50, 0.08], m: 0.60, s: [0.012, 0.013, 0.015] }
    ],
    nacre: [
      { nom: 'Nacré', c: [0.72, 0.71, 0.68], n: [0.80, 0.70, 0.74], m: 0.45, s: [0.012, 0.013, 0.015] },
      { nom: 'Gris perle', c: [0.22, 0.235, 0.25], n: [0.36, 0.39, 0.42], m: 0.75, s: [0.012, 0.013, 0.015] },
      { nom: 'Prune', c: [0.085, 0.018, 0.055], n: [0.30, 0.08, 0.20], m: 0.70, s: [0.012, 0.013, 0.015] }
    ],
    bastidon: [
      { nom: 'Blanc', c: [0.76, 0.76, 0.74], n: [0.80, 0.80, 0.78], m: 0.0, s: [0.045, 0.16, 0.20] },
      { nom: 'Ocre', c: [0.58, 0.27, 0.065], n: [0.66, 0.36, 0.10], m: 0.0, s: [0.82, 0.76, 0.62] },
      { nom: 'Vert olive', c: [0.150, 0.170, 0.070], n: [0.21, 0.24, 0.11], m: 0.0, s: [0.82, 0.76, 0.62] }
    ]
  };

  /* œil du conducteur et caméras (repère de la voiture ; tangage en degrés, > 0 vers le haut) */
  var FICHES = {
    pitchoun: { oeil: { x: -0.345, y: 1.205, z: 0.10, fov: 62, tangage: -5 }, capot: { x: 0, y: 1.16, z: -0.62, fov: 64, tangage: -5 }, poursuite: { distance: 5.1, hauteur: 1.95, vise: 0.95, fov: 56 }, large: { distance: 8.2, hauteur: 3.1, vise: 0.8, fov: 50 } },
    farandole: { oeil: { x: -0.33, y: 1.06, z: 0.42, fov: 62, tangage: -5 }, capot: { x: 0, y: 1.08, z: -0.30, fov: 64, tangage: -5 }, poursuite: { distance: 5.2, hauteur: 1.75, vise: 0.80, fov: 56 }, large: { distance: 8.4, hauteur: 2.9, vise: 0.65, fov: 50 } },
    girelle: { oeil: { x: -0.37, y: 1.02, z: -0.02, fov: 62, tangage: -4 }, capot: { x: 0, y: 0.98, z: -0.72, fov: 66, tangage: -4 }, poursuite: { distance: 5.4, hauteur: 1.70, vise: 0.80, fov: 58 }, large: { distance: 8.8, hauteur: 2.9, vise: 0.6, fov: 50 } },
    nacre: { oeil: { x: -0.38, y: 1.17, z: 0.06, fov: 62, tangage: -5 }, capot: { x: 0, y: 1.12, z: -0.74, fov: 64, tangage: -5 }, poursuite: { distance: 5.7, hauteur: 1.95, vise: 0.95, fov: 56 }, large: { distance: 9.2, hauteur: 3.2, vise: 0.75, fov: 50 } },
    bastidon: { oeil: { x: -0.42, y: 1.45, z: -0.36, fov: 62, tangage: -7 }, capot: { x: 0, y: 1.36, z: -1.05, fov: 64, tangage: -6 }, poursuite: { distance: 6.3, hauteur: 2.45, vise: 1.15, fov: 56 }, large: { distance: 9.6, hauteur: 3.8, vise: 0.95, fov: 50 } }
  };

  /* ================================================================== morceaux de nuanceur */
  var COMMUN_U = [
    'uniform vec3 uLumDir;', 'uniform vec3 uLumCoul;', 'uniform vec3 uCielE;', 'uniform vec3 uSolE;', 'uniform float uNuit;', 'uniform float uTemps;',
    'uniform vec4 vSousTerre;', 'uniform vec4 vSousTerreT;',        // lampe de tunnel la plus proche (caméra), éclat ; teinte, part sous terre
    'uniform vec4 uMurs;',                                          // hauteur des murs à gauche, à droite ; leur distance
    'uniform vec4 uAxe;',                                           // axe de la route : droite (x, z), avant (x, z)
    'uniform vec4 uProche;',                                        // distance parcourue, vitesse, densité bâtie, pluie
    'uniform vec4 uCroise[ 2 ];'                                    // phares d’en face : position (caméra), force
  ].join('\n');

  /*
   * Ce que voit un reflet. P : point, par rapport au centre de la voiture (m) ; R : direction ; rug : flou 0..1.
   * Le ciel vient du monde ; le reste est un couloir : chaussée, deux rives découpées qui défilent, voûte et lampes sous terre.
   */
  var REFLET = [
    'float rBruit( const in vec2 p ) { return textureLod( mGrain, p, 0.0 ).a; }',
    'vec3 rRives( const in float s, const in float h, const in float cote, const in float flou, const in vec3 E ) {',
    '  float n = textureLod( mGrain, vec2( s * 0.0065 + cote * 0.37, 0.13 + cote * 0.21 ), flou * 5.0 ).a, m = textureLod( mGrain, vec2( s * 0.021 + cote * 0.11, 0.62 + h * 0.021 ), flou * 5.0 ).g;',
    '  vec3 vert = vec3( 0.045, 0.062, 0.026 ) * ( 0.55 + 0.9 * m ), pierre = vec3( 0.34, 0.29, 0.22 ) * ( 0.70 + 0.5 * m );',
    '  float bat = smoothstep( 0.50, 0.56, n + ( uProche.z - 0.5 ) * 0.5 );',
    '  vec3 c = mix( vert, pierre, bat );',
    '  if ( bat > 0.01 && flou < 0.5 ) { vec2 f = vec2( fract( s / 3.1 ), fract( h / 2.9 ) ); float fe = step( 0.32, f.x ) * step( f.x, 0.62 ) * step( 0.30, f.y ) * step( f.y, 0.78 ) * step( 1.2, h ) * bat; c = mix( c, vec3( 0.05, 0.06, 0.07 ), fe * ( 1.0 - 2.0 * flou ) ); c += vec3( 1.0, 0.62, 0.26 ) * fe * uNuit * step( 0.62, m + 0.1 ) * 0.5; }',
    '  return c * E;',
    '}',
    'vec3 vReflet( const in vec3 P, const in vec3 R, const in float rug, const in float so ) {',
    '  vec3 dehors = mCielDe( R );',
    '  vec3 E = ( mix( uSolE, uCielE, 0.55 ) + uLumCoul * so * 0.45 * max( uLumDir.y, 0.05 ) ) * RECIPROCAL_PI;',
    '  float rd = dot( R.xz, uAxe.xy ), ra = dot( R.xz, uAxe.zw ), pd = dot( P.xz, uAxe.xy ), pa = dot( P.xz, uAxe.zw );',
    '  float d = rd > 0.0 ? uMurs.w - pd : uMurs.z + pd, tm = d / max( abs( rd ), 0.02 ), hm = P.y + R.y * tm, s = uProche.x + pa + ra * tm, cote = rd > 0.0 ? 1.0 : 0.0;',
    '  float flou = clamp( tm / 160.0 + rug * 0.8, 0.0, 1.0 ), H = ( rd > 0.0 ? uMurs.y : uMurs.x );',
    '  float n = textureLod( mGrain, vec2( s * 0.0065 + cote * 0.37, 0.13 + cote * 0.21 ), flou * 5.0 ).a, n2 = textureLod( mGrain, vec2( s * 0.016 + cote * 0.53, 0.41 ), 1.0 + flou * 6.0 ).a;',
    '  float ha = H * ( 0.45 + 1.1 * n ) + ( n2 - 0.5 ) * min( 1.3, H * 0.35 ), bord = 0.10 + tm * ( 0.022 + rug * 0.55 );',
    '  float mur = smoothstep( bord, - bord, hm - ha ) * smoothstep( 0.0, 0.10, abs( rd ) );',
    '  vec3 c = mix( dehors, rRives( s, hm, cote, flou, E ), mur * ( 1.0 - smoothstep( 60.0, 220.0, tm ) * 0.6 ) );',
    '  if ( R.y < 0.03 ) {',                                            // chaussée : sombre sous la voiture, bande claire au bord
    '    float ts = P.y / max( - R.y, 0.0005 ), q = pd + rd * ts; vec2 g = abs( vec2( q, pa + ra * ts ) );',
    '    float hors = smoothstep( 0.0, 0.9, length( max( g - vec2( 0.62, 1.6 ), 0.0 ) ) );',
    '    vec3 sol = vec3( 0.115, 0.108, 0.10 ) * E * mix( 0.12, 1.0, hors );',
    '    sol = mix( sol, vec3( 0.30, 0.27, 0.22 ) * E, smoothstep( 0.15, 0.0, abs( abs( q ) - 4.6 ) - 0.9 ) * ( 1.0 - rug ) * 0.6 );',
    '    sol = mix( sol, dehors * 0.55, uProche.w * 0.5 * smoothstep( 0.35, 0.0, - R.y ) );',
    '    float so2 = smoothstep( 0.02 + rug * 0.3, - 0.02 - rug * 0.3, R.y ) * step( ts, tm + 200.0 * rug );',
    '    c = mix( c, sol, clamp( so2, 0.0, 1.0 ) * smoothstep( tm * 1.05, tm * 0.95, ts ) );',
    '  }',
    '  if ( vSousTerreT.w > 0.0 ) {',                                   // sous terre : voûte et rampe de lampes
    '    vec3 v = vec3( 0.022, 0.020, 0.018 ) * vSousTerreT.rgb * ( 0.35 + vSousTerre.w ); float tv = ( 5.2 - P.y ) / max( R.y, 0.02 ), qv = pd + rd * tv, sv = uProche.x + pa + ra * tv;',
    '    float l = smoothstep( 0.55, 0.35, abs( fract( sv / 9.0 ) - 0.5 ) * 9.0 ) * smoothstep( 0.30 + rug, 0.12, abs( abs( qv ) - 1.9 ) ) * step( 0.02, R.y ) / ( 1.0 + rug * 14.0 );',
    '    c = mix( c, v + vSousTerreT.rgb * l * 9.0 * ( 0.4 + vSousTerre.w ), vSousTerreT.w );',
    '  }',
    '  return c;',
    '}',
    'float vGGX( const in float nh, const in float a ) { float a2 = a * a, d = nh * nh * ( a2 - 1.0 ) + 1.0; return a2 / ( PI * d * d ); }',
    'float vHasard( const in vec3 p ) { vec3 q = fract( p * 0.1031 ); q += dot( q, q.zyx + 31.32 ); return fract( ( q.x + q.y ) * q.z ); }'
  ].join('\n');

  var SOMMETS = [
    '#include <common>',
    '#include <shadowmap_pars_vertex>',
    'attribute vec2 aNor;', 'attribute vec4 aInfo;',                       // matière, creux, pièce, côté
    'uniform mat4 uPieces[ 12 ];', 'uniform vec4 uFlou;', 'uniform float uEchelle;', 'uniform float uDedans;',
    'varying vec3 vRel;', 'varying vec3 vN;', 'varying vec3 vP;', 'varying vec3 vPc;', 'varying vec2 vUv;', 'varying float vAo;', 'flat varying int vMat;', 'flat varying int vPiece;',
    'vec3 octaedre( const in vec2 e ) { vec3 n = vec3( e, 1.0 - abs( e.x ) - abs( e.y ) ); if ( n.z < 0.0 ) n.xy = ( 1.0 - abs( n.yx ) ) * vec2( n.x >= 0.0 ? 1.0 : - 1.0, n.y >= 0.0 ? 1.0 : - 1.0 ); return normalize( n ); }',
    'void main() {',
    '  int mat = int( aInfo.x + 0.5 ), pi = int( aInfo.z + 0.5 ); vec3 n = octaedre( aNor / 4095.0 ); vec3 p = position * uEchelle;',
    '  mat4 M = uPieces[ pi ]; vP = p; p = ( M * vec4( p, 1.0 ) ).xyz; n = mat3( M ) * n; vPc = p;',
    '  vMat = mat; vPiece = pi; vAo = aInfo.y / 255.0; vUv = uv / 8191.0;',
    '  vec4 worldPosition = modelMatrix * vec4( p, 1.0 ); vec3 transformedNormal = normalMatrix * n; vN = mat3( modelMatrix ) * n; vRel = worldPosition.xyz - cameraPosition;',
    '  gl_Position = projectionMatrix * viewMatrix * worldPosition;',
    /* branches de jante : elles s’effacent quand la roue tourne trop vite pour qu’on les voie ; un disque flou prend le relais */
    '  if ( mat == 28 && uFlou[ pi - 1 ] > 0.97 ) gl_Position = vec4( 0.0, 0.0, - 2.0, 1.0 );',
    '  if ( uDedans > 0.5 && ( mat == 11 || mat == 12 || mat == 20 || mat == 21 || mat == 25 || mat >= 32 || pi == 9 ) ) gl_Position = vec4( 0.0, 0.0, - 2.0, 1.0 );',
    '#ifdef OMBRE_PORTEE',
    '  if ( mat >= 32 ) gl_Position = vec4( 0.0, 0.0, - 2.0, 1.0 );',
    '#else',
    '  #include <shadowmap_vertex>',
    '#endif',
    '}'
  ].join('\n');

  var TETE_F = [
    '#include <common>', '#include <packing>', '#include <lights_pars_begin>', '#include <shadowmap_pars_fragment>', '#include <shadowmask_pars_fragment>',
    '//MONDE//', COMMUN_U,
    'uniform sampler2D uPeau;', 'uniform vec3 uTeinte;', 'uniform vec3 uNacre;', 'uniform vec3 uTon2;', 'uniform vec4 uPeinture;',       // paillettes, rugosité du fond, saleté, présence de soleil
    'uniform vec4 uFeux;', 'uniform vec4 uFeux2;',                         // veilleuses, projecteurs, stop, recul ; clignotant g, d, tableau, éclat général
    'uniform vec3 uCentre;', 'uniform vec4 uFlou;', 'uniform mat3 uInverse;', 'uniform mat3 uMonde3;', 'uniform vec4 uCentreRoue;', 'uniform vec3 uPneu;', 'uniform vec3 uEtrier;', 'uniform vec3 uSellerie;', 'uniform vec3 uPersonne[ 3 ];', 'uniform float uFeuEchelle;', 'uniform float uCouvre[ 8 ];',
    'varying vec3 vRel;', 'varying vec3 vN;', 'varying vec3 vP;', 'varying vec3 vPc;', 'varying vec2 vUv;', 'varying float vAo;', 'flat varying int vMat;', 'flat varying int vPiece;',
    '//GLSL//', REFLET,
    'vec3 lin( const in vec3 c ) { return c * ( c * ( c * 0.305306011 + 0.682171111 ) + 0.012522878 ); }',
    'float soleil() { vec3 pm = vRel + cameraPosition; return mOmbreRelief( pm + vec3( 0.0, 2.0, 0.0 ) ) * mOmbreNuages( pm ) * getShadowMask(); }'
  ].join('\n');

  var OPAQUE_F = [
    'void main() {',
    '  vec3 V = normalize( vRel ), N = normalize( vN ); if ( ! gl_FrontFacing ) N = - N;',
    '  vec4 peau = texture2D( uPeau, vUv );',
    '  float dist = length( vRel ), ao = vAo, metal = 0.0, rug = 0.6, vernis = 0.0, sale = 0.0, nette = 1.0; vec3 alb = vec3( 0.05 ), emis = vec3( 0.0 ), f0 = vec3( 0.04 ); int m = vMat;',
    '  vec3 Pc = vRel - uCentre;',
    '  bool tole = m <= 3 || m == 10 || m == 19;',
    '  if ( tole ) {',
    '    float jo = clamp( ( 1.0 - peau.a ) * 2.0, 0.0, 1.0 ); ao = min( ao + 0.10, peau.r );',
    '    sale = peau.g + ( texture2D( mGrain, vPc.zy * 0.23 + vPc.x * 0.13 ).a - 0.5 ) * 0.25 + ( texture2D( mGrain, vPc.zy * 1.9 + vPc.x ).g - 0.5 ) * 0.10; sale = smoothstep( 1.05 - 1.1 * uPeinture.z, 1.75 - 0.9 * uPeinture.z, sale + 0.25 * uPeinture.z );',
    '    if ( m == 0 || m == 1 ) {',
    '      vec3 c = m == 0 ? uTeinte : uTon2, nac = m == 0 ? uNacre : uTon2; float met = m == 0 ? uPeinture.x : 0.0;',
    '      c = mix( c, m == 0 ? uTon2 : uTeinte, peau.b );',
    '      float nv0 = max( dot( N, - V ), 0.0 ); alb = mix( nac, c, smoothstep( 0.05, 0.75, nv0 ) );',
    '      float pail = 0.0; if ( met > 0.0 && dist < 9.0 ) { vec3 g = floor( vP * 900.0 ); pail = ( vHasard( g ) - 0.5 ) * met * ( 1.0 - smoothstep( 2.0, 9.0, dist ) ); }',
    '      metal = met * 0.55; f0 = mix( vec3( 0.04 ), alb, metal ); rug = 0.42 - 0.10 * met; alb *= 1.0 + pail * 0.5; f0 *= 1.0 + pail * 1.6; vernis = 1.0;',
    '    } else if ( m == 2 ) { alb = vec3( 0.0085, 0.0090, 0.0105 ); rug = 0.45; vernis = 1.0; alb = mix( alb, vec3( 0.8 ), peau.b ); }',
    '    else if ( m == 19 ) { vec2 g = vP.xy * vec2( 58.0, 100.0 ); g.x += floor( g.y ) * 0.5; vec2 q = abs( fract( g ) - 0.5 ); float f = smoothstep( 0.30, 0.22, max( q.x * 1.15 + q.y * 0.6, q.y * 1.2 ) ); f = mix( f, 0.45, smoothstep( 2.5, 7.0, dist ) ); alb = vec3( 0.020 ) * ( 1.0 - 0.85 * f ); ao *= 1.0 - 0.6 * f; rug = 0.42; }',
    '    else if ( m == 10 ) { alb = vec3( 0.012 ); rug = 0.95; }',
    '    else { float g = texture2D( mGrain, vUv * 38.0 ).g; alb = vec3( 0.026, 0.0265, 0.028 ) * ( 0.82 + 0.36 * g ); rug = 0.62; N = normalize( N + ( g - 0.5 ) * 0.10 ); }',
    /* joint de tôle : un creux sombre, une arête qui accroche la lumière */
    '    if ( jo > 0.02 && m < 3 ) { vec2 dj = vec2( dFdx( jo ), dFdy( jo ) ); vec3 px = dFdx( vRel ), py = dFdy( vRel ); vec3 t = px * dj.x / max( dot( px, px ), 1e-9 ) + py * dj.y / max( dot( py, py ), 1e-9 ); float lt = length( t ); if ( lt > 1e-4 ) N = normalize( N + t / lt * min( lt * 0.0028, 0.55 ) * ( 1.0 - jo ) ); nette = 1.0 - 0.97 * smoothstep( 0.30, 0.80, jo ); }',
    '    sale *= m == 10 ? 0.5 : 1.0; vec3 pous = vec3( 0.29, 0.245, 0.185 ) * ( 1.0 - 0.55 * uProche.w ); alb = mix( alb, pous, sale * 0.80 ); vernis *= 1.0 - 0.92 * sale; rug = mix( rug, 0.95, sale ); f0 = mix( f0, vec3( 0.03 ), sale );',
    '  }',
    '  else if ( m == 4 ) { alb = vec3( 0.0 ); f0 = vec3( 0.72, 0.73, 0.74 ); metal = 1.0; rug = 0.05; }',
    '  else if ( m == 5 || m == 28 ) { alb = vec3( 0.02 ); f0 = vec3( 0.55, 0.56, 0.58 ); metal = 1.0; rug = 0.26; vernis = 0.6; sale = uPeinture.z * 0.35; f0 = mix( f0, vec3( 0.10, 0.085, 0.07 ), sale ); }',
    '  else if ( m == 6 ) { alb = vec3( 0.022, 0.023, 0.025 ); f0 = vec3( 0.09 ); rug = 0.34; vernis = 0.5; }',
    '  else if ( m == 7 ) { vec2 q = vP.yz - ( vPiece <= 2 ? uCentreRoue.xy : uCentreRoue.zw ); float r = length( q ), a = atan( q.y, q.x ), bande = smoothstep( uPneu.y - 0.010, uPneu.y, r );',
    '    float pr = 1.0 - smoothstep( 1.5, 5.0, dist ); alb = vec3( 0.0200, 0.0200, 0.0208 ); rug = 0.80; f0 = vec3( 0.034 );',
    '    float rain = smoothstep( 0.35, 0.0, abs( abs( vP.x ) - uPneu.z ) / 0.004 - 0.6 ) + smoothstep( 0.35, 0.0, abs( abs( abs( vP.x ) - uPneu.z ) - 0.036 ) / 0.004 - 0.6 ); float sc = smoothstep( 0.08, 0.0, abs( fract( a * 11.0 + abs( vP.x ) * 14.0 ) - 0.5 ) - 0.02 ) * step( 0.028, abs( abs( vP.x ) - uPneu.z ) );',
    '    alb *= 1.0 - bande * clamp( rain + sc * 0.6, 0.0, 1.0 ) * 0.7 * pr; float fl = step( uPneu.x + 0.010, r ) * ( 1.0 - bande ); alb *= 1.0 + fl * pr * ( 0.35 * step( 0.5, fract( r * 160.0 ) ) - 0.15 );',
    '    alb = mix( alb, vec3( 0.17, 0.145, 0.11 ), clamp( uPeinture.z * 0.55 * ( 0.35 + bande ), 0.0, 1.0 ) ); }',
    '  else if ( m == 8 ) { vec2 q = vP.yz - ( vPiece <= 2 ? uCentreRoue.xy : uCentreRoue.zw ); alb = vec3( 0.04 ); f0 = vec3( 0.42, 0.40, 0.38 ) * ( 0.85 + 0.15 * sin( length( q ) * 1800.0 ) * ( 1.0 - smoothstep( 1.0, 3.0, dist ) ) ); metal = 1.0; rug = 0.32; }',
    '  else if ( m == 9 ) { alb = uEtrier; rug = 0.4; vernis = 0.7; }',
    '  else if ( m == 11 ) { alb = vec3( 0.020, 0.0205, 0.022 ); rug = 0.75; ao *= 0.8; emis = vec3( 0.10, 0.12, 0.15 ) * uFeux2.z * 0.0; }',
    '  else if ( m == 12 ) { alb = uSellerie; rug = 0.62; ao *= 0.9; }',
    '  else if ( m == 13 ) { alb = vec3( 0.0 ); f0 = vec3( 0.80 ); metal = 1.0; rug = 0.10; emis = vec3( 1.0, 0.95, 0.86 ) * uFeux.y * 2.0; }',
    '  else if ( m == 14 ) { alb = vec3( 0.45 ); rug = 0.3; vernis = 0.4; float g = vPc.x > 0.0 ? uFeux2.y : uFeux2.x; emis = mix( vec3( 0.86, 0.94, 1.0 ) * uFeux.x * 5.0, vec3( 1.0, 0.36, 0.02 ) * 6.0, g ); }',
    '  else if ( m == 15 ) { alb = vec3( 0.02, 0.022, 0.026 ); f0 = vec3( 0.06 ); rug = 0.2; vernis = 1.0; float c = max( dot( N, - V ), 0.0 ); emis = vec3( 1.0, 0.96, 0.88 ) * uFeux.y * ( 3.0 + 26.0 * pow( c, 6.0 ) ) + vec3( 0.03, 0.05, 0.10 ) * pow( 1.0 - c, 2.0 ); }',
    '  else if ( m == 16 ) { float g = vPc.x > 0.0 ? uFeux2.y : uFeux2.x; alb = vec3( 0.55, 0.20, 0.02 ); rug = 0.35; vernis = 0.8; emis = vec3( 1.0, 0.36, 0.02 ) * g * 7.0; }',
    '  else if ( m == 29 ) { vec2 q = fract( vP.xy * 210.0 ) - 0.5; alb = vec3( 0.42, 0.014, 0.010 ) * ( 0.7 + 0.8 * smoothstep( 0.6, 0.1, abs( q.x ) + abs( q.y ) ) ); rug = 0.3; vernis = 1.0; }',
    '  else if ( m == 26 ) { alb = vec3( 0.5 ); rug = 0.3; vernis = 0.8; emis = vec3( 1.0, 0.97, 0.92 ) * uFeux.w * 6.0; }',
    /* feu arrière : glace rouge sur un fond de réflecteurs à 14 mm, dessin lu dans la peau avec la parallaxe */
    '  else if ( m == 17 ) {',
    '    vec3 Vo = uInverse * V; vec2 dec = Vo.xy / max( abs( Vo.z ), 0.25 ) * 0.016 * uFeuEchelle * vec2( 1.0, 1.0 ); vec3 f = texture2D( uPeau, vUv + ( vUv.x + vUv.y > 0.001 ? dec : vec2( 0.0 ) ) ).rgb; if ( vUv.x + vUv.y < 0.001 ) f = vec3( 0.35, 1.0, 0.0 );',
    '    vec2 q = ( vP.xy + Vo.xy / max( abs( Vo.z ), 0.25 ) * 0.016 ) * 150.0; vec2 c = fract( q ) - 0.5; float opt = mix( 0.62 + 0.75 * smoothstep( 0.55, 0.05, length( c ) ), 1.0, smoothstep( 2.5, 7.0, dist ) );',
    '    float cl = vPc.x > 0.0 ? uFeux2.y : uFeux2.x; alb = mix( vec3( 0.30, 0.006, 0.005 ), vec3( 0.46, 0.018, 0.012 ), max( f.r, f.g * 0.6 ) ) * opt; alb = mix( alb, vec3( 0.50, 0.30, 0.24 ) * opt, f.b * 0.7 ); rug = 0.35; vernis = 1.0;',
    '    emis = vec3( 1.0, 0.018, 0.010 ) * opt * ( uFeux.x * ( f.r * 2.1 + 0.05 ) + uFeux.z * ( f.g * 5.0 + 0.45 ) ) + vec3( 1.0, 0.34, 0.02 ) * f.b * cl * 7.0 * opt + vec3( 1.0, 0.95, 0.9 ) * f.b * uFeux.w * 4.0 * opt; }',
    '  else if ( m == 18 || m == 27 ) { alb = lin( peau.rgb ) * ( m == 18 ? 0.86 : 1.0 ); rug = 0.45; vernis = m == 27 ? 1.0 : 0.35; emis = m == 18 && vPc.z > 0.0 ? alb * vec3( 1.0, 0.93, 0.82 ) * uFeux.x * 0.35 : vec3( 0.0 ); if ( m == 27 ) { metal = step( 0.5, peau.r ); f0 = mix( f0, vec3( 0.65 ), metal ); } }',
    '  else if ( m == 20 ) { alb = uPersonne[ 0 ]; rug = 0.55; f0 = vec3( 0.028 ); }',
    '  else if ( m == 21 ) { alb = uPersonne[ 1 ] * ( 0.85 + 0.3 * texture2D( mGrain, vP.xy * 9.0 ).g ); rug = 0.9; f0 = vec3( 0.02 ); }',
    '  else if ( m == 25 ) { alb = uPersonne[ 2 ]; rug = 0.5; }',
    '  else if ( m == 22 ) { float g = texture2D( mGrain, vP.xz * vec2( 11.0, 17.0 ) ).g; alb = vec3( 0.030, 0.029, 0.030 ) * ( 0.7 + 0.6 * g ); rug = 0.92; f0 = vec3( 0.02 ); }',
    '  else if ( m == 23 ) { float g = texture2D( mGrain, vP.xy * vec2( 2.0, 24.0 ) ).g; alb = mix( vec3( 0.16, 0.062, 0.022 ), vec3( 0.30, 0.13, 0.05 ), g ); rug = 0.4; vernis = 0.9; }',
    '  else if ( m == 24 ) { alb = vec3( 0.0 ); f0 = vec3( 0.86, 0.88, 0.90 ); metal = 1.0; rug = 0.0; }',

    /* ---- lumière ---- */
    '  float ouvert = 1.0 - vSousTerreT.w, so = dot( N, uLumDir ) > - 0.05 ? soleil() * ouvert : 0.0;',
    '  vec3 Nv = N;',
    '  if ( uProche.w > 0.0 && ( vernis > 0.3 || m == 3 ) && dist < 11.0 ) {',        // gouttes sur la tôle
    '    vec2 q = abs( N.y ) > 0.6 ? vPc.xz * 95.0 : vec2( vPc.z + vPc.x, vPc.y + ( vHasard( vec3( floor( ( vPc.z + vPc.x ) * 95.0 ), 3.0, 7.0 ) ) ) * 0.2 + uTemps * 0.04 * step( 0.72, vHasard( vec3( floor( ( vPc.z + vPc.x ) * 95.0 ), 1.0, 2.0 ) ) ) ) * vec2( 95.0, 60.0 );',
    '    vec2 i = floor( q ), f = fract( q ) - 0.5; float h = vHasard( vec3( i, 5.0 ) ); f -= ( vec2( h, fract( h * 17.0 ) ) - 0.5 ) * 0.4; float r = length( f ) / ( 0.14 + 0.24 * fract( h * 7.0 ) ), g = step( 1.0 - 0.75 * uProche.w, fract( h * 31.0 ) ) * smoothstep( 1.0, 0.75, r ) * ( 1.0 - smoothstep( 4.0, 11.0, dist ) );',
    '    vec3 t = abs( N.y ) > 0.6 ? vec3( f.x, 0.0, f.y ) : vec3( f.x * 0.7, f.y, f.x * 0.7 ); Nv = normalize( N + uMonde3 * t * g * 1.1 ); vernis = max( vernis, g * 0.9 ); }',
    '  float nl = max( dot( N, uLumDir ), 0.0 ), nv = max( dot( N, - V ), 0.02 ); vec3 S = uLumCoul * so, amb = mix( uSolE * 0.85, uCielE, 0.5 + 0.5 * N.y ) * ouvert, lampe = vec3( 0.0 );',
    '  float fer = m == 11 || m == 12 || m == 20 || m == 21 || m == 25 ? 0.62 : 1.0; amb *= fer;',
    '  if ( vSousTerreT.w > 0.0 ) { vec3 q = vSousTerre.xyz - vRel; float l = length( q ); lampe = vSousTerreT.rgb * ( vSousTerre.w * ( max( dot( N, q / l ), 0.0 ) * 14.0 / ( 6.0 + l * l ) ) + 0.10 ) * vSousTerreT.w * fer; }',
    '  vec3 E = S * nl * 1.12 + amb * ao + lampe * ao, sp = vec3( 0.0 ), R = reflect( V, N );',
    '  vec3 H = normalize( uLumDir - V ); float nh = max( dot( N, H ), 0.0 ), vh = pow( 1.0 - max( dot( - V, H ), 0.0 ), 5.0 );',
    '  float a = max( rug * rug, 0.02 );',
    '  if ( nl > 0.0 ) { float k = a * 0.5; sp += S * nl * vGGX( nh, a ) * 0.25 / ( ( nl * ( 1.0 - k ) + k ) * ( nv * ( 1.0 - k ) + k ) ) * ( f0 + ( 1.0 - f0 ) * vh ); }',
    '  float occ = clamp( ao * 1.25 - 0.10, 0.0, 1.0 ) * nette;',
    '  if ( metal > 0.02 || rug < 0.5 || vernis > 0.0 ) {',
    '    vec3 Rn = normalize( mix( R, N, rug * rug * 0.6 ) ), env = vReflet( Pc, Rn, metal > 0.02 && vernis < 1.0 ? rug : 0.0, max( so, 0.25 * ouvert ) );',
    '    if ( metal > 0.02 ) { vec3 fl = mix( env, amb * RECIPROCAL_PI, smoothstep( 0.15, 0.75, vernis < 1.0 ? rug : 0.55 ) ); sp += fl * f0 * occ; }',
    '    float nv2 = max( dot( Nv, - V ), 0.05 ), fv = 0.04 + 0.96 * pow( 1.0 - nv2, 5.0 ), nl2 = max( dot( Nv, uLumDir ), 0.0 ); if ( Nv != N ) { env = vReflet( Pc, reflect( V, Nv ), 0.0, max( so, 0.25 * ouvert ) ); nh = max( dot( Nv, H ), 0.0 ); }',
    '    if ( vernis > 0.0 ) { vec3 cv = env * fv * occ; if ( nl2 > 0.0 ) cv += S * nl2 * ( min( vGGX( nh, 0.022 ), 420.0 ) + 0.10 * vGGX( nh, 0.13 ) ) * 0.25 / max( nl2 * nv2, 0.12 ) * ( 0.04 + 0.96 * vh ) * nette; alb *= 1.0 - fv * vernis; sp = sp * ( 1.0 - fv * vernis ) + cv * vernis; }',
    '    else if ( metal < 0.02 ) sp += env * fv * occ * ( 1.0 - rug );',
    '  }',
    '  for ( int i = 0; i < 2; i ++ ) if ( uCroise[ i ].w > 0.0 ) { vec3 q = uCroise[ i ].xyz - vRel; float l2 = dot( q, q ); q /= sqrt( l2 ); vec3 L = vec3( 1.0, 0.95, 0.86 ) * uCroise[ i ].w / ( 1.0 + l2 * 0.02 ); E += L * max( dot( N, q ), 0.0 ); sp += L * vernis * ( 0.05 + pow( 1.0 - nv, 4.0 ) ) * vGGX( max( dot( N, normalize( q - V ) ), 0.0 ), 0.05 ) * 0.25; }',
    '  vec3 col = alb * ( 1.0 - metal * step( metal, 0.9 ) * 0.4 ) * nette * E * RECIPROCAL_PI + sp + emis * mix( 1.0, 0.34, uFeux2.z );',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), 1.0 );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n');

  /* vitres, glaces de phare, disque flou des roues ; couleur prémultipliée */
  var VITRES_F = [
    'void main() {',
    '  vec3 V = normalize( vRel ), N = normalize( vN ), Pc = vRel - uCentre; float dist = length( vRel ); int m = vMat; float ouvert = 1.0 - vSousTerreT.w;',
    '  float so = soleil() * ouvert, nl = max( dot( N, uLumDir ), 0.0 ), nv = max( dot( N, - V ), 0.02 ); vec3 S = uLumCoul * so, amb = mix( uSolE, uCielE, 0.5 + 0.5 * N.y ) * ouvert;',
    '  vec3 col = vec3( 0.0 ); float opa = 0.0;',
    '  if ( m == 35 ) {',                                               // roue qui tourne vite : la moyenne de ses branches
    '    vec2 q = vP.yz - ( vPiece <= 2 ? uCentreRoue.xy : uCentreRoue.zw ); float r = length( q ) / uPneu.x, k = r * 7.999; int i = int( k ); float c = mix( uCouvre[ i ], uCouvre[ min( i + 1, 7 ) ], fract( k ) );',
    '    opa = c * uFlou[ vPiece - 1 ]; vec3 R = normalize( mix( reflect( V, N ), N, 0.3 ) ); vec3 E = S * nl + amb; col = ( vReflet( Pc, R, 0.45, max( so, 0.25 ) ) * 0.55 + E * RECIPROCAL_PI * 0.10 + S * vGGX( max( dot( N, normalize( uLumDir - V ) ), 0.0 ), 0.30 ) * nl * 0.10 ) * opa * mix( 0.45, 1.0, r );',
    '  } else {',
    '    vec4 peau = texture2D( uPeau, vUv ); vec3 R = reflect( V, N ); float fv = 0.04 + 0.96 * pow( 1.0 - nv, 5.0 ), gout = 0.0;',
    '    if ( uProche.w > 0.0 && dist < 12.0 ) { vec2 q = vec2( vPc.x * 1.3 + vPc.z, vPc.y ) * 105.0, i = floor( q ), f = fract( q ) - 0.5; float h = vHasard( vec3( i, 9.0 ) ); f -= ( vec2( h, fract( h * 13.0 ) ) - 0.5 ) * 0.45; float r = length( f ) / ( 0.12 + 0.24 * fract( h * 7.0 ) ); gout = step( 1.0 - 0.7 * uProche.w, fract( h * 29.0 ) ) * smoothstep( 1.0, 0.7, r ) * ( 1.0 - smoothstep( 5.0, 12.0, dist ) ); R = normalize( mix( R, normalize( R + vec3( f.x, - f.y, f.x ) * 3.0 ), gout ) ); }',
    '    float fil = m == 33 ? peau.b : 0.0, sale = m == 34 ? 0.0 : clamp( peau.g * 0.9 + 0.1, 0.0, 1.0 ) * uPeinture.z * 0.5;',
    '    opa = m == 32 ? 0.30 : m == 33 ? 0.72 : 0.05; opa = mix( opa, 1.0, fil * 0.7 );',
    '    vec3 E = S * nl + amb; col = vReflet( Pc, R, 0.0, max( so, 0.25 * ouvert ) ) * ( fv + gout * 0.10 ) * mix( 1.0, clamp( peau.r * 1.2, 0.0, 1.0 ), m == 34 ? 0.0 : 1.0 );',
    '    if ( nl > 0.0 ) { vec3 H = normalize( uLumDir - V ); float vh = pow( 1.0 - max( dot( - V, H ), 0.0 ), 5.0 ); col += S * nl * ( min( vGGX( max( dot( N, H ), 0.0 ), 0.018 ), 420.0 ) + 0.03 * vGGX( max( dot( N, H ), 0.0 ), 0.16 ) ) * 0.25 / max( nl * nv, 0.12 ) * ( 0.04 + 0.96 * vh ); }',
    '    col += vec3( 0.30, 0.25, 0.18 ) * E * RECIPROCAL_PI * sale + vec3( 0.35, 0.16, 0.08 ) * fil * E * 0.06; opa = 1.0 - ( 1.0 - opa ) * ( 1.0 - fv ) * ( 1.0 - sale );',
    '    if ( m == 34 ) col += vec3( 1.0, 0.95, 0.86 ) * uFeux.y * 0.10 * nv;',
    '  }',
    '  vec3 t = mTraverse( vRel, cameraPosition.y ); col = col * t + mCielDe( V ) * ( 1.0 - t ) * opa;',
    '  gl_FragColor = vec4( col, 1.0 );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '  gl_FragColor.a = opa;',
    '}'
  ].join('\n');

  /* ombre de contact : tache douce sous la caisse, plus noire sous chaque roue ; le plan suit les quatre appuis */
  var TACHE_V = [
    '#include <common>', 'uniform vec4 uAppuis;', 'uniform vec4 uTache;', 'varying vec2 vQ;', 'varying vec3 vRel;',
    'void main() {',
    '  vec2 q = position.xz; vQ = q; float kx = clamp( q.x / uTache.x * 0.5 + 0.5, - 0.3, 1.3 ), kz = clamp( ( q.y - uTache.y ) / ( uTache.z - uTache.y ), - 0.5, 1.5 );',
    '  float y = mix( mix( uAppuis.x, uAppuis.y, kx ), mix( uAppuis.z, uAppuis.w, kx ), kz );',
    '  vec4 w = modelMatrix * vec4( q.x, 0.0, q.y, 1.0 ); w.y = y; vec3 r = w.xyz - cameraPosition; w.y += 0.012 + 0.0022 * length( r ); vRel = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w;',
    '}'
  ].join('\n');
  var TACHE_F = [
    '#include <common>', 'uniform vec4 uTache;', 'uniform vec4 uCaisse;', 'uniform float uForce;', 'varying vec2 vQ;', 'varying vec3 vRel;',
    'float boite( const in vec2 p, const in vec2 d, const in float r ) { vec2 q = abs( p ) - d + r; return length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - r; }',
    'void main() {',
    '  float d = boite( vQ - vec2( 0.0, uCaisse.z ), uCaisse.xy, 0.35 ), a = 0.86 * smoothstep( 0.42, - 0.55, d ) * smoothstep( 0.50, - 0.20, d );',
    '  vec2 r = vec2( abs( vQ.x ) - uTache.x, min( abs( vQ.y - uTache.y ), abs( vQ.y - uTache.z ) ) ); float b = boite( r, vec2( 0.08, 0.10 ), 0.04 );',
    '  a = max( a, 0.93 * smoothstep( 0.16, - 0.02, b ) ); a *= uForce * exp( - length( vRel ) * 0.0006 );',
    '  gl_FragColor = vec4( 0.0, 0.0, 0.0, a );',
    '}'
  ].join('\n');

  /* éclat des feux : un petit halo tourné vers l’œil, seulement si le feu regarde de notre côté */
  var ECLAT_V = [
    '#include <common>', 'attribute vec4 aCentre;', 'attribute vec4 aGenre;', 'uniform vec4 uFeux;', 'uniform vec4 uFeux2;', 'uniform float uNuit;', 'varying vec2 vQ;', 'varying vec3 vC;',
    'void main() {',
    '  vec4 w = modelMatrix * vec4( aCentre.xyz, 1.0 ); vec3 n = normalize( mat3( modelMatrix ) * vec3( aGenre.y * 0.35, 0.0, aGenre.z ) ), r = w.xyz - cameraPosition; float d = length( r ), f = max( dot( n, - r / d ), 0.0 ), g = 0.0; int t = int( aGenre.x + 0.5 ); vec3 c = vec3( 1.0, 0.03, 0.015 );',
    '  if ( t == 0 ) { g = uFeux.y * ( 0.16 + 1.1 * pow( f, 6.0 ) ); c = vec3( 1.0, 0.94, 0.83 ); }',
    '  else if ( t == 1 ) { g = uFeux.x * 0.16 * f; c = vec3( 0.82, 0.92, 1.0 ); }',
    '  else if ( t == 2 ) g = uFeux.x * 0.20 * f + uFeux.z * 0.85 * f;',
    '  else if ( t == 3 ) g = uFeux.z * 0.7 * f;',
    '  else if ( t == 4 ) { g = ( aCentre.x > 0.0 ? uFeux2.y : uFeux2.x ) * 0.6 * f; c = vec3( 1.0, 0.36, 0.03 ); }',
    '  else { g = uFeux.w * 0.5 * f; c = vec3( 1.0, 0.95, 0.88 ); }',
    '  g *= uFeux2.w; float taille = aCentre.w * ( 1.0 + 0.9 * uNuit ) * ( 0.7 + 0.5 * min( g, 2.0 ) ) + d * 0.0035 * min( g, 1.5 ); vQ = position.xy; vC = c * g * ( 0.35 + 0.30 * uNuit );',
    '  vec4 v = viewMatrix * w; v.xyz += normalize( - v.xyz ) * min( 0.10, d * 0.2 ); v.xy += position.xy * taille; gl_Position = g > 0.004 ? projectionMatrix * v : vec4( 0.0, 0.0, - 2.0, 1.0 );',
    '}'
  ].join('\n');
  var ECLAT_F = [
    '#include <common>', 'varying vec2 vQ;', 'varying vec3 vC;',
    'void main() { float r = length( vQ ); if ( r > 1.0 ) discard; float k = pow( 1.0 - r, 3.0 ) * 0.42 + 0.60 * exp( - r * r * 42.0 ); gl_FragColor = vec4( vC * k, 1.0 );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'
  ].join('\n');

  /* ================================================================== géométrie */
  /* le paquet ne contient que la moitié droite des pièces symétriques : l’autre moitié se recopie ici */
  var MIROIR_PIECE = [0, 2, 1, 4, 3, 6, 5, 8, 7, 9, 10, 11];
  function deplier(p) {
    var m = p.meta, nv = m.sommets, nt = 0, ni = 0, i, j, k, N = m.niveaux;
    for (i = 0; i < N.length; i++) { nt += N[i].vm * 2 + N[i].vs; ni += N[i].im * 2 + N[i].is; }
    var pos = new Int16Array(nt * 4), nor = new Int16Array(nt * 2), uv = new Uint16Array(nt * 2), info = new Uint8Array(nt * 4), idx = new (nt > 65535 ? Uint32Array : Uint16Array)(ni), plages = [], o = 0, q = 0;
    function sommet(s, mir) {
      pos[o * 4] = mir ? -p.pos[s] : p.pos[s]; pos[o * 4 + 1] = p.pos[nv + s]; pos[o * 4 + 2] = p.pos[2 * nv + s];
      nor[o * 2] = mir ? -p.nor[s] : p.nor[s]; nor[o * 2 + 1] = p.nor[nv + s]; uv[o * 2] = p.uv[s]; uv[o * 2 + 1] = p.uv[nv + s];
      info[o * 4] = p.mat[s]; info[o * 4 + 1] = p.ao[s]; info[o * 4 + 2] = mir ? MIROIR_PIECE[p.pie[s]] : p.pie[s]; info[o * 4 + 3] = mir ? 1 : 0; o++;
    }
    for (i = 0; i < N.length; i++) {
      var n = N[i], b = o, t = [[], []], mt;
      for (j = 0; j < n.vm; j++) sommet(n.v0 + j, 0);
      for (j = 0; j < n.vm; j++) sommet(n.v0 + j, 1);
      for (j = 0; j < n.vs; j++) sommet(n.v0 + n.vm + j, 0);
      /* l’opaque d’abord, puis les vitres (matières 32 et plus) */
      for (var passe = 0; passe < 2; passe++) {
        var d = q;
        for (k = 0; k < n.im; k += 3) { mt = p.mat[n.v0 + p.idx[n.i0 + k]] >= 32 ? 1 : 0; if (mt !== passe) continue; idx[q++] = b + p.idx[n.i0 + k]; idx[q++] = b + p.idx[n.i0 + k + 1]; idx[q++] = b + p.idx[n.i0 + k + 2]; }
        for (k = 0; k < n.im; k += 3) { mt = p.mat[n.v0 + p.idx[n.i0 + k]] >= 32 ? 1 : 0; if (mt !== passe) continue; idx[q++] = b + n.vm + p.idx[n.i0 + k]; idx[q++] = b + n.vm + p.idx[n.i0 + k + 2]; idx[q++] = b + n.vm + p.idx[n.i0 + k + 1]; }
        for (k = 0; k < n.is; k += 3) { var a = p.idx[n.i0 + n.im + k]; mt = p.mat[n.v0 + a] >= 32 ? 1 : 0; if (mt !== passe) continue; idx[q++] = b + n.vm + a; idx[q++] = b + n.vm + p.idx[n.i0 + n.im + k + 1]; idx[q++] = b + n.vm + p.idx[n.i0 + n.im + k + 2]; }
        t[passe] = [d, q - d];
      }
      plages.push({ opaque: t[0], vitres: t[1] });
    }
    return { pos: pos, nor: nor, uv: uv, info: info, idx: idx, plages: plages, sommets: nt };
  }

  var NOMS_MONDE = ['mCielLut', 'mAzSoleil', 'mBrumeR', 'mBrumeA', 'mOmbreTex', 'mZone', 'mNuages', 'mNuagesB', 'mGrain', 'uLumDir', 'uLumCoul', 'uCielE', 'uSolE', 'uNuit', 'uTemps'];
  function uniformesMonde(monde, matieres, THREE) {
    var u = {}, i; for (i = 0; i < NOMS_MONDE.length; i++) u[NOMS_MONDE[i]] = monde.uniformes[NOMS_MONDE[i]];
    if (matieres && matieres.uniformes && matieres.uniformes.vSousTerre) { u.vSousTerre = matieres.uniformes.vSousTerre; u.vSousTerreT = matieres.uniformes.vSousTerreT; }
    else { u.vSousTerre = { value: new THREE.Vector4(0, 4, 0, 1) }; u.vSousTerreT = { value: new THREE.Vector4(1, 0.72, 0.4, 0) }; }
    return u;
  }

  function lireDefaut(f, type) {
    var r = (GG.sim.voitures.racine || 'data/corniche/voitures/') + f;
    return fetch(r).then(function (x) { if (!x.ok) throw new Error('fichier absent : ' + f); return type === 'bin' ? x.arrayBuffer() : x.blob(); }).then(function (b) { return type === 'bin' ? b : enImage(b); });
  }
  function enImage(b) {
    if (typeof createImageBitmap === 'function') return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(function () { return parBalise(b); });
    return parBalise(b);
  }
  function parBalise(b) { return new Promise(function (ok, non) { var u = URL.createObjectURL(b), i = new Image(); i.onload = function () { URL.revokeObjectURL(u); ok(i); }; i.onerror = function () { URL.revokeObjectURL(u); non(new Error('image illisible')); }; i.src = u; }); }

  /* ================================================================== une voiture */
  function creer(id, o) {
    var THREE = o.THREE || root.THREE, fiche = FICHES[id]; if (!fiche) return Promise.reject(new Error('voiture inconnue : ' + id));
    var lire = o.lire || lireDefaut;
    return Promise.all([lire(id + '.bin', 'bin'), lire(id + '-peau.webp', 'image'), o.poste && GG.sim.cockpit ? poste(id, o, lire) : null]).then(function (r) { return monter(id, fiche, o, THREE, GG.sim.outils.lirePaquet(r[0]), r[1], r[2]); });
  }

  function poste(id, o, lire) {
    return GG.sim.cockpit.creer(id + '-poste', { THREE: o.THREE, monde: o.monde, renderer: o.renderer, lire: lire, qualite: o.qualite, vehicule: 'voiture', vif: ['volant', 'pedale.gaz', 'pedale.frein', 'pedale.embrayage'], ecrans: ecrans(id) })
      .catch(function (e) { if (root.console) root.console.warn('corniche : poste absent', id, e && e.message); return null; });
  }
  function ecrans() { return {}; }

  function monter(id, fiche, o, THREE, paquet, image, cockpit) {
    var monde = o.monde, G3 = deplier(paquet), meta = paquet.meta, jetables = [], mort = false, i, V4 = THREE.Vector4, V3 = THREE.Vector3;
    var tex = new THREE.Texture(image); tex.flipY = false; tex.premultiplyAlpha = false; tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = o.qualite === 'haute' ? 8 : o.qualite === 'eco' ? 2 : 4; tex.needsUpdate = true;
    var aPos = new THREE.BufferAttribute(G3.pos, 4), aNor = new THREE.BufferAttribute(G3.nor, 2), aUv = new THREE.BufferAttribute(G3.uv, 2), aInfo = new THREE.BufferAttribute(G3.info, 4), index = new THREE.BufferAttribute(G3.idx, 1);
    function geo() { var g = new THREE.BufferGeometry(); g.setAttribute('position', aPos); g.setAttribute('aNor', aNor); g.setAttribute('uv', aUv); g.setAttribute('aInfo', aInfo); g.setIndex(index); g.boundingSphere = new THREE.Sphere(new V3(0, 0.7, 0), 3.2); jetables.push(g); return g; }
    var gOpaque = geo(), gVitres = geo();
    var pieces = []; for (i = 0; i < 12; i++) pieces.push(new THREE.Matrix4());
    var cr = meta.roues, personne = meta.personne || [[0.42, 0.24, 0.16], [0.075, 0.13, 0.24], [0.035, 0.020, 0.012]];
    var U = uniformesMonde(monde, o.matieres, THREE), lum = THREE.UniformsUtils.clone(THREE.UniformsLib.lights), k;
    var P = {
      uPieces: { value: pieces }, uFlou: { value: new V4(0, 0, 0, 0) }, uEchelle: { value: meta.echelle }, uDedans: { value: 0 }, uPeau: { value: tex }, uTeinte: { value: new V3() }, uNacre: { value: new V3() }, uTon2: { value: new V3() },
      uPeinture: { value: new V4(0, 0.4, 0.12, 1) }, uFeux: { value: new V4(0, 0, 0, 0) }, uFeux2: { value: new V4(0, 0, 0, 1) }, uCentre: { value: new V3() }, uInverse: { value: new THREE.Matrix3() }, uMonde3: { value: new THREE.Matrix3() },
      uMurs: { value: new V4(3.2, 3.2, 8.5, 8.5) }, uAxe: { value: new V4(1, 0, 0, -1) }, uProche: { value: new V4(0, 0, 0.5, 0) }, uCroise: { value: [new V4(0, 0, 0, 0), new V4(0, 0, 0, 0)] },
      uCentreRoue: { value: new V4(cr[0][1], cr[0][2], cr[1][1], cr[1][2]) }, uPneu: { value: new V3(meta.jante, meta.pneu, (cr[0][0] + cr[1][0]) / 2) }, uEtrier: { value: new V3().fromArray(meta.etrier || [0.32, 0.02, 0.012]) }, uSellerie: { value: new V3().fromArray(meta.sellerie || [0.10, 0.045, 0.022]) },
      uPersonne: { value: [new V3().fromArray(personne[0]), new V3().fromArray(personne[1]), new V3().fromArray(personne[2])] }, uFeuEchelle: { value: meta.feuEchelle || 0.25 }, uCouvre: { value: meta.couvre || [1, 0.8, 0.5, 0.42, 0.38, 0.36, 0.4, 1] }
    };
    for (k in U) P[k] = U[k]; for (k in lum) P[k] = lum[k];
    var g = monde.glsl, MONDE = [g.uniformes, g.ombreUniformes, g.brume, g.ombre].join('\n');
    var tete = TETE_F.replace('//MONDE//', '').replace('//GLSL//', MONDE);
    function mat(frag, plus) { var m = new THREE.ShaderMaterial({ uniforms: P, vertexShader: SOMMETS, fragmentShader: tete + '\n' + frag, lights: true }); for (var c in plus) m[c] = plus[c]; jetables.push(m); return m; }
    var mOpaque = mat(OPAQUE_F, {}), mVitres = mat(VITRES_F, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    var mOmbre = new THREE.ShaderMaterial({ uniforms: { uPieces: P.uPieces, uFlou: { value: new V4(0, 0, 0, 0) }, uEchelle: P.uEchelle, uDedans: { value: 0 } }, defines: { OMBRE_PORTEE: 1 }, vertexShader: SOMMETS, fragmentShader: '#include <common>\n#include <packing>\nvoid main() { gl_FragColor = packDepthToRGBA( gl_FragCoord.z ); }' }); jetables.push(mOmbre);
    var opaque = new THREE.Mesh(gOpaque, mOpaque), vitres = new THREE.Mesh(gVitres, mVitres), groupe = new THREE.Group();
    opaque.castShadow = true; opaque.receiveShadow = true; vitres.receiveShadow = true; opaque.customDepthMaterial = mOmbre; vitres.renderOrder = 20; opaque.name = id; vitres.name = id + '.vitres';
    groupe.add(opaque); groupe.add(vitres);
    var niv = -1, nivVoulu = 'auto', nivOmbre = Math.min(1, G3.plages.length - 1);
    function plage(geom, p) { geom.setDrawRange(p[0], p[1]); }
    function niveau(n) { n = Math.min(n, G3.plages.length - 1); if (n === niv) return; niv = n; plage(gOpaque, G3.plages[n].opaque); plage(gVitres, G3.plages[n].vitres); }
    /* l’ombre portée se dessine avec un niveau plus simple */
    opaque.onBeforeShadow = function () { plage(gOpaque, G3.plages[Math.max(nivOmbre, niv)].opaque); };
    opaque.onAfterShadow = function () { plage(gOpaque, G3.plages[niv].opaque); };

    /* tache de contact */
    var L = meta.boite, demi = L[0] / 2, z0 = L[2], z1 = L[3], gT = new THREE.BufferGeometry(), px = demi + 0.55;
    gT.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-px, 0, z0 - 0.55, px, 0, z0 - 0.55, px, 0, z1 + 0.55, -px, 0, z1 + 0.55]), 3)); gT.setIndex([0, 3, 1, 1, 3, 2]); gT.boundingSphere = new THREE.Sphere(new V3(0, 0, 0), 3.4); jetables.push(gT);
    var UT = { uAppuis: { value: new V4() }, uTache: { value: new V4((cr[0][0] + cr[1][0]) / 2, cr[0][2], cr[1][2], 0) }, uCaisse: { value: new V4(demi - 0.03, (z1 - z0) / 2 - 0.05, (z0 + z1) / 2, 0) }, uForce: { value: 1 } };
    var mT = new THREE.ShaderMaterial({ uniforms: UT, vertexShader: TACHE_V, fragmentShader: TACHE_F, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }); jetables.push(mT);
    var tache = new THREE.Mesh(gT, mT); tache.renderOrder = 2; tache.name = id + '.contact'; groupe.add(tache);

    /* éclats */
    var F = meta.feux || [], gE = new THREE.BufferGeometry(), ePos = new Float32Array(F.length * 12), eC = new Float32Array(F.length * 16), eG = new Float32Array(F.length * 16), eI = [], coins = [-1, -1, 1, -1, 1, 1, -1, 1], j;
    for (i = 0; i < F.length; i++) for (j = 0; j < 4; j++) { var a4 = i * 4 + j; ePos[a4 * 3] = coins[j * 2]; ePos[a4 * 3 + 1] = coins[j * 2 + 1]; eC[a4 * 4] = F[i][1]; eC[a4 * 4 + 1] = F[i][2]; eC[a4 * 4 + 2] = F[i][3]; eC[a4 * 4 + 3] = F[i][4]; eG[a4 * 4] = F[i][0]; eG[a4 * 4 + 1] = F[i][1] > 0.05 ? 1 : F[i][1] < -0.05 ? -1 : 0; eG[a4 * 4 + 2] = F[i][3] < 0 ? -1 : 1; }
    for (i = 0; i < F.length; i++) eI.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    gE.setAttribute('position', new THREE.BufferAttribute(ePos, 3)); gE.setAttribute('aCentre', new THREE.BufferAttribute(eC, 4)); gE.setAttribute('aGenre', new THREE.BufferAttribute(eG, 4)); gE.setIndex(eI); gE.boundingSphere = new THREE.Sphere(new V3(0, 0.7, 0), 4); jetables.push(gE);
    var mE = new THREE.ShaderMaterial({ uniforms: { uFeux: P.uFeux, uFeux2: P.uFeux2, uNuit: U.uNuit }, vertexShader: ECLAT_V, fragmentShader: ECLAT_F, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }); jetables.push(mE);
    var eclats = new THREE.Mesh(gE, mE); eclats.renderOrder = 30; eclats.name = id + '.eclats'; groupe.add(eclats);

    /* ---------- état */
    var voulu = null, feux = { stop: 0, recul: 0, g: 0, d: 0, phares: 0 }, temps = 0, clign = 0, essuie = 0, essuiePhase = 0, chemin = 0, pose = null, dedans = false, sale = 0.10, mTmp = new THREE.Matrix4(), mRot = new THREE.Matrix4(), qTmp = new THREE.Quaternion(), vTmp = new V3(), eul = new THREE.Euler(), roulis = [0, 0, 0, 0], AXE_Y = new V3(0, 1, 0);
    var volantP = meta.volant ? { c: new V3().fromArray(meta.volant[0]), a: new V3().fromArray(meta.volant[1]) } : null, ess = [null, null]; if (meta.essuies) for (i = 0; i < 2; i++) { var e0 = meta.essuies[i === 0 ? 'essuieG' : 'essuieD']; if (e0) ess[i] = { c: new V3().fromArray(e0[0]), a: new V3().fromArray(e0[1]).normalize() }; }
    var lumieres = [{ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, force: 0, codes: true }, { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, force: 0, codes: true }], phares = []; for (i = 0; i < F.length; i++) if (F[i][0] === 0) phares.push(F[i]); phares.sort(function (a, b) { return a[1] - b[1]; });

    /* tourne une pièce autour d’un axe passant par un point */
    function autour(m, c, axe, ang) { m.makeRotationAxis(axe, ang); vTmp.copy(c).applyMatrix4(m); m.setPosition(c.x - vTmp.x, c.y - vTmp.y, c.z - vTmp.z); }
    function roue(n, x, y, z, dy, braq, rot) {                            /* n : 0 à 3 ; la pièce « moyeu » suit sans tourner */
      var m = pieces[1 + n], h = pieces[5 + n]; eul.set(-rot, -braq, 0, 'YXZ'); m.makeRotationFromEuler(eul); vTmp.set(x, y, z).applyMatrix4(m); m.setPosition(x - vTmp.x, y - vTmp.y + dy, z - vTmp.z);
      eul.set(0, -braq, 0, 'YXZ'); h.makeRotationFromEuler(eul); vTmp.set(x, y, z).applyMatrix4(h); h.setPosition(x - vTmp.x, y - vTmp.y + dy, z - vTmp.z);
    }

    var a = { id: id, groupe: groupe, poste: cockpit, oeil: fiche.oeil, cameras: { capot: fiche.capot, poursuite: fiche.poursuite, large: fiche.large }, lumieres: lumieres, teintes: TEINTES[id], meta: meta };
    a.teinte = function (n) { var t = TEINTES[id][((n | 0) % TEINTES[id].length + TEINTES[id].length) % TEINTES[id].length]; P.uTeinte.value.fromArray(t.c); P.uNacre.value.fromArray(t.n); P.uTon2.value.fromArray(t.s); P.uPeinture.value.x = t.m; if (t.siege) P.uSellerie.value.fromArray(t.siege); a.teinteActuelle = n; };
    a.vue = function (v) { dedans = v === 'dedans'; P.uDedans.value = dedans ? 1 : 0; if (cockpit && cockpit.groupe) cockpit.groupe.visible = dedans; vitres.visible = !dedans; };
    a.niveau = function (n) { nivVoulu = n; if (n !== 'auto') niveau(n | 0); };
    a.salir = function (s) { sale = borne(+s || 0, 0, 1); P.uPeinture.value.z = sale; };
    a.feux = function (f) { voulu = f || null; };
    a.poser = function (x, y, z, cap) { if (!pose) pose = { x: 0, y: 0, z: 0, cap: 0 }; pose.x = x; pose.y = y; pose.z = z; pose.cap = cap; };
    a.pieces = pieces;
    a.maj = function (v, dt, ctx) {
      if (mort) return; ctx = ctx || VIDE; dt = borne(dt || 0, 0, 0.1); temps += dt; var n, w, vit = 0, pluie = +ctx.pluie || 0, nuit = ctx.nuit === undefined ? U.uNuit.value : +ctx.nuit;
      if (v) {
        groupe.position.set(v.x, v.y, v.z); groupe.quaternion.set(v.q.x, v.q.y, v.q.z, v.q.w); vit = v.vitesse;
        for (n = 0; n < 4; n++) { w = v.roues[n]; roue(n, (n % 2 ? 1 : -1) * cr[n >> 1][0], cr[n >> 1][1], cr[n >> 1][2], borne(w.tasse, -0.10, 0.10), w.braquage, w.rot % 6.283185); roulis[n] = lisse(24, 58, Math.abs(w.vrot)); }
        UT.uAppuis.value.set(v.roues[0].y - (v.roues[0].contact ? 0 : 0), v.roues[1].y, v.roues[2].y, v.roues[3].y); appuis(v);
        if (volantP) autour(pieces[9], volantP.c, volantP.a, -v.volant * 0.0174533);
      } else {
        if (pose) { groupe.position.set(pose.x, pose.y, pose.z); qTmp.setFromAxisAngle(AXE_Y, -pose.cap * 0.0174533); groupe.quaternion.copy(qTmp); }
        UT.uAppuis.value.set(groupe.position.y, groupe.position.y, groupe.position.y, groupe.position.y); for (n = 0; n < 4; n++) roue(n, (n % 2 ? 1 : -1) * cr[n >> 1][0], cr[n >> 1][1], cr[n >> 1][2], 0, a.braquage || 0, a.rotation || 0);
        for (n = 0; n < 4; n++) roulis[n] = a.flou || 0;
      }
      P.uFlou.value.set(roulis[0], roulis[1], roulis[2], roulis[3]);
      /* feux : le clignotement est commun ; une ampoule met un instant à s’allumer */
      var f = voulu || VIDE, stop = f.stop === undefined ? (v && v.freins > 0.02 ? 1 : 0) : +f.stop, recul = f.recul === undefined ? (v && v.rapport < 0 ? 1 : 0) : +f.recul, ph = f.phares === undefined ? 0 : +f.phares, det = f.detresse, bat;
      if (det || f.g || f.d) clign += dt; else clign = 0;
      bat = clign % 0.72 < 0.38 ? 1 : 0; feux.stop = vers(feux.stop, stop, dt * 22); feux.recul = vers(feux.recul, recul, dt * 14); feux.phares = vers(feux.phares, ph, dt * 12); feux.g = vers(feux.g, (det || f.g) ? bat : 0, dt * 24); feux.d = vers(feux.d, (det || f.d) ? bat : 0, dt * 24);
      P.uFeux.value.set(borne(feux.phares, 0, 1) * (0.45 + 0.55 * nuit) + (f.jour === false || !v ? 0 : 0.35 * (1 - nuit)), borne(feux.phares, 0, 2) * (ph > 1 ? 0.62 : 1), feux.stop, feux.recul); P.uFeux2.value.set(feux.g, feux.d, nuit, 1);
      /* essuie-glaces : cadence selon la pluie ; ils finissent leur course */
      if (pluie > 0.05 || essuiePhase > 0) { essuiePhase += dt * (pluie > 0.6 ? 1.05 : 0.72); if (essuiePhase >= 1) essuiePhase = pluie > 0.05 ? (pluie < 0.3 ? -1.6 : 0) : 0; }
      essuie = essuiePhase > 0 ? 0.5 - 0.5 * Math.cos(essuiePhase * 6.283185) : 0; a.essuie = essuie;
      for (n = 0; n < 2; n++) if (ess[n]) autour(pieces[10 + n], ess[n].c, ess[n].a, essuie * (meta.balayage || 1.45));
      groupe.updateMatrixWorld(true);
      var e = groupe.matrixWorld.elements, cam = ctx.camera, c4 = cam ? cam.matrixWorld.elements : null, cx = c4 ? c4[12] : 0, cy = c4 ? c4[13] : 0, cz = c4 ? c4[14] : 0;
      P.uCentre.value.set(e[12] - cx, e[13] - cy, e[14] - cz); P.uMonde3.value.setFromMatrix4(groupe.matrixWorld); P.uInverse.value.copy(P.uMonde3.value).transpose();
      var l = Math.sqrt(e[0] * e[0] + e[2] * e[2]) || 1, rx = e[0] / l, rz = e[2] / l; chemin = (chemin + vit * dt) % 40000; P.uAxe.value.set(rx, rz, rz, -rx);
      var r = ctx.route, k2 = Math.min(1, dt * 3), M4 = P.uMurs.value; M4.x = vers(M4.x, r && r.hg !== undefined ? borne(r.hg, 0.3, 40) : 3.2, k2); M4.y = vers(M4.y, r && r.hd !== undefined ? borne(r.hd, 0.3, 40) : 3.2, k2); M4.z = vers(M4.z, r && r.dg ? borne(r.dg, 2, 60) : 8.5, k2); M4.w = vers(M4.w, r && r.dd ? borne(r.dd, 2, 60) : 8.5, k2);
      P.uProche.value.set(chemin, vit, ctx.bati === undefined ? 0.5 : +ctx.bati, pluie); if (!o.matieres) { U.vSousTerreT.value.w = borne(+ctx.tunnel || 0, 0, 1); }
      var cro = ctx.croises; for (n = 0; n < 2; n++) if (cro && cro[n] && cro[n].force > 0) P.uCroise.value[n].set(cro[n].x - cx, cro[n].y - cy, cro[n].z - cz, cro[n].force); else P.uCroise.value[n].w = 0;
      for (n = 0; n < 2; n++) if (phares[n]) { var L1 = lumieres[n], q = phares[n]; vTmp.set(q[1], q[2], q[3]).applyMatrix4(groupe.matrixWorld); L1.x = vTmp.x; L1.y = vTmp.y; L1.z = vTmp.z; vTmp.set(0, ph > 1 ? -0.012 : -0.045, -1).transformDirection(groupe.matrixWorld); L1.dx = vTmp.x; L1.dy = vTmp.y; L1.dz = vTmp.z; L1.force = borne(feux.phares, 0, 1); L1.codes = ph < 2; }
      if (nivVoulu === 'auto') { var dx = e[12] - cx, dy = e[13] - cy, dz = e[14] - cz, d2 = c4 ? dx * dx + dy * dy + dz * dz : 0; niveau(d2 < 900 ? 0 : d2 < 8100 ? 1 : 2); }
      if (cockpit && dedans && cockpit.maj && ctx.poste !== false) majPoste(v, dt, ctx);
    };
    /* hauteur du sol sous chaque roue : le point le plus bas du pneu */
    function appuis(v) { var y0 = 0, n, w; for (n = 0; n < 4; n++) { w = v.roues[n]; y0 = w.y - cr[n >> 1][1]; if (n === 0) UT.uAppuis.value.x = y0; else if (n === 1) UT.uAppuis.value.y = y0; else if (n === 2) UT.uAppuis.value.z = y0; else UT.uAppuis.value.w = y0; } UT.uForce.value = v.enLair > 0.05 ? 0.5 : 1; }
    function majPoste() {}
    a.mesures = function () { var p = G3.plages[Math.max(niv, 0)]; return { triangles: (p.opaque[1] + p.vitres[1]) / 3, ombre: G3.plages[nivOmbre].opaque[1] / 3, appels: 4, sommets: G3.sommets, octets: G3.pos.byteLength + G3.nor.byteLength + G3.uv.byteLength + G3.info.byteLength + G3.idx.byteLength + Math.round((image.width || 1024) * (image.height || 1024) * 4 * 1.333) }; };
    a.detruire = function () { if (mort) return; mort = true; if (groupe.parent) groupe.parent.remove(groupe); jetables.forEach(function (x) { x.dispose(); }); tex.dispose(); if (image.close) image.close(); if (cockpit && cockpit.detruire) cockpit.detruire(); };
    niveau(0); a.teinte(o.teinte || 0); a.salir(sale); a.vue('dehors'); if (cockpit && cockpit.groupe) groupe.add(cockpit.groupe);
    return a;
  }
  var VIDE = {};

  GG.sim.voitures = { creer: creer, TEINTES: TEINTES, FICHES: FICHES, _: { borne: borne, lisse: lisse, vers: vers, deplier: deplier, lireDefaut: lireDefaut, enImage: enImage } };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.voitures;
})(typeof self !== 'undefined' ? self : globalThis);
