/*
 * GGgames — Crampons (quads et buggys) : l’eau, et tout ce qui vole. Cahier : docs/JEU-QUAD.md, § 6.3.
 *
 *   var E = GG.sim.quadEffets.creer({THREE, renderer, scene, monde, sol, habiller, fenetre:W, qualite});
 *   E.prete                              Promise : l’eau est entièrement préparée (tranches courtes) et tous les nuanceurs sont compilés. À attendre derrière le rideau,
 *                                        puis à faire suivre de trois images : ensuite, ni le premier gué ni le premier nuage de poussière ne figent plus rien
 *   E.maj(dt, camera, sujet)             une fois par image, après la physique ; sujet : le véhicule du joueur (ou un simple {x, y, z})
 *   E.roue(i, etat, vehicule)            pour chaque roue, à chaque image : v.roues[i] et v ; poussière, boue, eau, cailloux, feuilles, traces, sillage.
 *                                        Lit aussi v.moteur (échappement, vapeur), v.racle (le ventre qui frotte) et v.evenements (chocs, réceptions)
 *   E.effet(nom, x, y, z, force, dx, dy, dz)   'poussiere' | 'boue' | 'eau' | 'cailloux' | 'fumee' | 'vapeur' | 'feuilles' | 'etincelles'
 *                                        force 0..3 (1 : un coup franc) ; (dx, dy, dz) : vers où cela part, en m/s (facultatif)
 *   E.surfaceEau(x, z)                   altitude de l’eau dessinée (m), −1e9 à sec : pour la caméra, qui doit rester 35 cm au-dessus (15 cm si son plan proche est à 25 cm)
 *   E.vider()                            après un replacement ou un changement de lieu : plus rien ne vole, les traces ne se raccordent pas
 *   scene.userData.quad                  {monde, renderer, reseau, temps} : ce que js/sim/quad-ponts.js, créé après, vient y prendre
 *   E.stats() → {particules, reserve, triangles, appels, octets, eau:{…}, ms}      E.detruire()
 *
 * Unités : mètres, secondes ; x vers l’est, z vers le sud, y vers le haut. Lumière linéaire, comme js/sim/monde.js.
 *
 * L’EAU, EN DEUX APPELS SUR UN SEUL MAILLAGE
 *   1. Ce que l’eau retient : un produit, canal par canal, d’après le chemin de la lumière jusqu’au fond et retour. Le rouge s’éteint le premier : sur un
 *      lit de galets clairs, un mètre d’eau devient vert, deux mètres turquoise. Les caustiques y dansent.
 *   2. Ce que l’eau renvoie : ciel, rives et arbres (un horizon relevé tout autour de chaque sommet, aux couleurs de la vraie rive), éclats du soleil (Cox et
 *      Munk), lueur de l’eau profonde, écume. L’image est déjà codée pour l’écran quand on la mélange : on calcule donc la couleur juste, et on n’envoie que la différence.
 *   La profondeur se lit au point près : dans la fenêtre fine (12,5 cm) autour du véhicule, dans des tuiles d’un mètre ailleurs. C’est elle qui dessine
 *   la rive, jamais le maillage : le contour est net et se fond dans la berge.
 *   Les rides descendent le courant par deux phases qui se relaient, en deux trains tournés l’un par rapport à l’autre ; près des radiers elles se dressent en
 *   travers ; dans les trous l’eau est lisse. Toute pente trop fine pour l’écran devient rugosité : au loin l’eau satine au lieu de briller comme un métal.
 *   L’écume est une dentelle de bulles que le courant emporte. Autour du véhicule, une petite grille de vagues (celle des sillages, des gouttes et des pierres)
 *   dérive avec le courant ; ses ondes les plus courtes s’éteignent d’abord.
 *   À l’approche du bord de la carte, l’eau prend la couleur de la photo, ou celle du lac que le monde commun continue : pas de coupure.
 *   Elle reflète le ciel, les rives, le véhicule du joueur et le pont le plus proche (js/sim/quad-ponts.js, s’il est chargé avant).
 *
 * CE QUI VOLE, EN DEUX APPELS
 *   Une réserve, une planche d’images calculées au chargement (volume, relief, épaisseur, détourage), triée du fond vers l’avant. Rien ne naît au hasard :
 *   chaque grain a pour cause une roue qui glisse, qui tasse ou qui traverse l’eau, un choc, un moteur. La poussière est un voile qui s’additionne, pas des boules ;
 *   elle prend la couleur du sol d’où elle part ; à contre-jour elle renvoie la lumière vers l’avant. L’air que la machine entraîne la porte un moment derrière elle, puis la
 *   lâche : au freinage, le nuage rattrape le véhicule. Rien n’est dessiné plus fin qu’un pixel : cela pâlit au lieu de clignoter. Une goutte vue de près est de verre.
 *   La poussière se fond contre le vrai sol, lu dans la fenêtre fine ; elle s’éteint dès que la roue avant touche la vase ou l’eau.
 *   Second appel, les lames (§ 6 bis) : l’eau ou la vase qu’une roue ouvre en deux est une nappe d’un seul tenant, que la carte graphique fait voler et se défaire ; les grains n’en font que les gouttes.
 *
 * AVEC LE TERRAIN DE CRAMPONS (monde.quad, posé par js/sim/quad-decor.js), l’eau et les grains prennent son jour, ses ombres proches, ses teintes, ses phares et son œil
 * (l’ombre éclaircie près du sol). Sans lui, ou s’il change de forme, ils se contentent du monde commun (js/sim/monde.js).
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var floor = Math.floor, abs = Math.abs, sqrt = Math.sqrt, min = Math.min, max = Math.max, sin = Math.sin, cos = Math.cos, exp = Math.exp, PI = Math.PI;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { v = (v - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); }
  function maintenant() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  /* rendre la main sans attendre : un message à soi-même (setTimeout imposerait 4 ms, 30 en économie d’énergie) */
  function ceder(f) {
    if (typeof setImmediate === 'function') { setImmediate(f); return; }
    if (typeof MessageChannel === 'function') { var c = new MessageChannel(); c.port1.onmessage = function () { c.port1.close(); f(); }; c.port2.postMessage(0); return; }
    setTimeout(f, 0);
  }
  /* un hasard à soi : toujours la même suite, aucun objet créé */
  var graine = 20077;
  function al() { graine = (graine * 16807) % 2147483647; return graine / 2147483647; }
  function al2() { return al() + al() - 1; }                                 /* −1..1, plus souvent près de zéro */

  /* ================================================================== 1. réglages */
  /*
   * reserve : grains au plus ; planche : côté d’une case de la planche d’images ; triangles : pour l’eau ; pas1..3 : portée (m) des mailles de 4, 8 et 16 m
   * ondes : côté de la grille de vagues ; traces : segments du ruban ; fin : rides orientées par le courant, caustiques
   * lames : nappes d’eau et de vase tenues à la fois ; rangs : points de leur hauteur ; bandes : tranches dessinées au plus ; lame : côté de leur image
   */
  var QUALITES = {
    eco:     { reserve: 420, lames: 10, rangs: 6, bandes: 170, lame: 256, planche: 128, triangles: 3000, pas1: 45, pas2: 130, pas3: 380, ondes: 64, traces: 240, fin: 0, debit: 0.55 },
    normale: { reserve: 760, lames: 15, rangs: 9, bandes: 260, lame: 512, planche: 192, triangles: 4600, pas1: 64, pas2: 190, pas3: 560, ondes: 128, traces: 420, fin: 1, debit: 0.85 },
    haute:   { reserve: 900, lames: 18, rangs: 11, bandes: 400, lame: 512, planche: 224, triangles: 5400, pas1: 80, pas2: 240, pas3: 700, ondes: 128, traces: 520, fin: 1, debit: 1 }
  };

  /* ce que le crampon arrache, d’après la nature du sol ; une nature inconnue prend la valeur de secours */
  var PIERRES = { calcaire: 0.12, rhyolite: 0.16, pierrier: 1, gravier: 0.85, galets: 0.55, sable: 0.10, terre: 0.30, herbe: 0.08, litiere: 0.05, boue: 0, goudron: 0.02, pierre: 0.03, bois: 0, labour: 0.20 };
  var MOTTES = { terre: 0.45, herbe: 0.75, litiere: 0.35, labour: 1, sable: 0.55, boue: 0.4 };
  var FEUILLES = { litiere: 1, herbe: 0.18 };
  var SABOT = { calcaire: 1, rhyolite: 1, pierrier: 0.7, pierre: 1, galets: 0.8, goudron: 0.6, gravier: 0.25 };

  function lin(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }

  /* ================================================================== 2. nuanceurs de l’eau */
  /* les phares du véhicule : même faisceau large et bas que sur le terrain ; uPhare : position par rapport à l’œil, force */
  var PHARES = [
    'uniform vec4 uPhare; uniform vec3 uPhareDir;',
    'float phares( const in vec3 q, const in float l ) {',
    '  vec3 d = q / max( l, 0.01 ); float av = dot( d, uPhareDir ); if ( av < 0.2 ) return 0.0;',
    '  vec3 c = normalize( vec3( - uPhareDir.z, 1e-5, uPhareDir.x ) ), h = cross( c, uPhareDir ); float x = dot( d, c ) / av, y = dot( d, h ) / av;',
    '  return uPhare.w * ( exp( - x * x * 2.6 ) * ( 1.0 - smoothstep( 0.02, 0.20, y ) ) * exp( - y * y * 5.0 ) * 0.55 + exp( - x * x * 22.0 - ( y + 0.03 ) * ( y + 0.03 ) * 90.0 ) * 1.6 ) / ( 0.80 + l * l * 0.012 );',
    '}'
  ].join('\n');

  var EAU_U = [
    'uniform highp sampler2D uFenH; uniform vec4 uFenO; uniform vec4 uFenC;',  /* fenêtre fine : hauteur du sol, coin et pas, rectangle tenu par la carte graphique */
    'uniform sampler2D uTuiles; uniform vec2 uTuilesT;',                       /* tuiles d’un mètre : profondeur, agitation */
    'uniform float uPixel; uniform highp float uEauT;',
    'uniform highp sampler2D uOndes; uniform vec4 uOndesO; uniform vec4 uOndesC;', /* vagues du véhicule : décalage, 1/côté, force ; centre, rayon */
    'uniform sampler2D uVagues;',
    'uniform vec4 uPortee;',                                                   /* transparence : début et fin (m) ; côté de la carte, largeur du fondu à son bord */
    'varying vec3 vR;', 'varying vec4 vL;', 'varying vec4 vT;', 'varying vec4 vC;'
  ].join('\n');
  var EAU_V = [
    'attribute vec4 aT;', 'attribute vec4 aC;', 'attribute vec4 aS0;', 'attribute vec4 aS1;', 'attribute vec4 aA0;', 'attribute vec4 aA1;',
    'uniform vec4 uFenO; uniform vec4 uTire; uniform vec3 uLumDir; uniform vec4 uPortee;',
    'varying vec3 vR;', 'varying vec4 vL;', 'varying vec4 vT;', 'varying vec4 vC;',
    '#ifdef SURFACE',
    'uniform vec3 uLumCoul; uniform vec3 uCielE; uniform vec3 uRive; uniform vec3 uFeuille; uniform vec4 uMer; uniform mat2 uVent; uniform highp float uEauT;',
    'varying vec4 vS0; varying vec4 vS1; varying vec4 vA0; varying vec4 vA1; varying float vJour; varying vec3 vRive; varying vec3 vBois; varying vec4 vBt; varying vec4 vBc;',
    '#ifdef LAC',
    'uniform highp sampler2D uRivage; varying float vLac;',
    '#endif',
    '#endif',
    'void main() {',
    '  vec4 p = modelMatrix * vec4( position, 1.0 );',
    '  vR = p.xyz - cameraPosition;',
    '  vL.xy = p.xz - uFenO.xy; vL.zw = vL.xy - aT.xy * 32.0;',
    '  vT = vec4( aT.zw * 34.0, aC.z * 6.4 - 3.2, aC.w );',
    /* vC.w : ce qui reste de l’eau près du bord de la carte, où la photo prend le relais */
    '  vec2 au = min( vL.xy, uPortee.z - vL.xy ); vC = vec4( ( aC.xy * 255.0 - 128.0 ) * 0.02, p.y, ( min( au.x, au.y ) - 3.0 ) / uPortee.w );',
    '#ifdef SURFACE',
    '  vS0 = aS0; vS1 = aS1; vA0 = aA0; vA1 = aA1;',
    '  vJour = mOmbreRelief( p.xyz ) * mOmbreNuages( p.xyz );',
    '#ifdef LAC',
    /* un lac que le monde commun continue de l’autre côté du bord (uRivage : distance signée au rivage, négative dans l’eau) */
    '  vLac = vC.w < 2.6 ? 1.0 - smoothstep( - 8.0, 4.0, ( textureLod( uRivage, ( p.xz - mZone.xy ) / mZone.zw, 0.0 ).r * 255.0 - 128.0 ) * 2.0 ) : 0.0;',
    '#endif',
    /* ce qui varie lentement se calcule ici : la brume, les risées du vent, et le décalage qui empêche les rides de battre toutes ensemble */
    '  vBt.rgb = mTraverse( vR, cameraPosition.y ); vBc.rgb = mCielDe( normalize( vR ) ) * ( 1.0 - vBt.rgb );',
    '  vBt.a = uMer.x * 0.42 * ( 1.0 - 0.75 * clamp( dot( aA0 + aA1, vec4( 0.25 ) ), 0.0, 1.0 ) ) * ( 0.45 + 1.1 * textureLod( mGrain, uVent * vL.xy / vec2( 210.0, 90.0 ) - uEauT * 0.004, 1.0 ).a );',
    '  vBc.a = 0.5 + 0.24 * sin( 0.153 * vL.x + 0.071 * vL.y + 2.1 * sin( 0.043 * vL.y - 0.031 * vL.x ) ) + 0.20 * sin( 0.113 * vL.y - 0.187 * vL.x + 1.3 * sin( 0.057 * vL.x ) );',
    /* ce que le miroir montre des rives : on marche dans la direction du regard ; chaque pas compte pour l’angle de terre ou de bois qu’il découvre.
       vRive : la berge proche ; vBois : les bois et les pentes derrière. Avec le terrain de Crampons, leurs vraies couleurs et leur vrai soleil */
    '  vec2 rd = normalize( vR.xz + 1e-4 ); float face = clamp( 0.5 - 0.5 * dot( rd, uLumDir.xz ) / max( length( uLumDir.xz ), 1e-3 ), 0.0, 1.0 ) * smoothstep( - 0.02, 0.10, uLumDir.y );',
    '  vRive = uRive * ( uLumCoul * vJour * ( 0.16 + 0.50 * face ) + uCielE * 0.7 ) * RECIPROCAL_PI; vBois = uFeuille * ( uLumCoul * vJour * ( 0.08 + 0.52 * face ) + uCielE * 0.55 ) * RECIPROCAL_PI;',
    '#ifdef TERRAIN',
    '  float s = 3.5, plus = 0.0, na = 0.012, nb = 0.012; vRive *= na; vBois *= nb;',
    '  for ( int i = 0; i < 9; i ++ ) {',
    '    vec2 g = vL.xy + rd * s; if ( min( g.x, g.y ) < 2.0 || max( g.x, g.y ) > uCarre.z - 2.0 ) break;',
    '    vec2 uv = g * uRelU.w; vec4 te = textureLod( uTeinte, uv, 1.0 ); float ca = te.a * 31.875, an = ( qNoeud( ivec2( g + 0.5 ) ) + 0.8 * ca - p.y ) / s, w = max( an - plus, 0.0 ); plus = max( plus, an );',
    '    if ( w > 0.0 ) {',
    '      vec2 om = textureLod( uBal, uv + uBalD.xy, 0.0 ).ba; float a = om.y * 64.0 - 8.0, so = smoothstep( a - 1.2, a + 1.6, 0.8 * ca + 0.4 );',
    '      vec3 c = uLumCoul * ( so * ( 0.16 + 0.50 * face ) ) + eCiel( uCielE, s ) * 0.55; c *= qCourbe( qRvb( textureLod( uPhoto, uv, 2.5 ).r, te.rg ) ) * ( eOeil( c, s ) * RECIPROCAL_PI ); float pr = exp( - s / 28.0 );',
    '      vRive += c * ( w * pr ); na += w * pr; vBois += c * ( w * ( 1.0 - pr ) ); nb += w * ( 1.0 - pr );',
    '    }',
    '    s *= 1.75;',
    '  }',
    '  vRive /= na; vBois /= nb;',
    '#endif',
    '#endif',
    '  gl_Position = projectionMatrix * viewMatrix * p;',
    /* au loin, le terrain est dessiné à grands traits : l’eau avance un peu vers l’œil pour ne pas s’y perdre */
    '  float tire = uTire.x * smoothstep( uTire.y, uTire.z, length( vR ) );',
    '  vec4 q = projectionMatrix * vec4( ( viewMatrix * p ).xyz * ( 1.0 - tire ), 1.0 );',
    '  gl_Position.z = q.z / q.w * gl_Position.w;',
    '}'
  ].join('\n');

  /*
   * L’œil du terrain (quad-decor.js, qOeil et qCiel) : près du sol, il éclaircit l’ombre et y assagit le bleu du ciel. Ce qui vole et ce que l’eau renvoie doivent en faire
   * autant, sinon la poussière paraît noire dans une vallée à l’ombre. Copie à nous, sous d’autres noms ; elle ne demande au terrain que uReglage.w. Sans lui : rien.
   */
  var OEIL = [
    'float eOeil( const in vec3 e, const in float l ) { return uReglage.w > 0.0 ? mix( pow( clamp( dot( e, vec3( 0.2126, 0.7152, 0.0722 ) ) * uReglage.w, 0.025, 1.0 ), - 0.33 ), 1.0, smoothstep( 250.0, 900.0, l ) ) : 1.0; }',
    'vec3 eCiel( const in vec3 e, const in float l ) { return mix( mix( vec3( dot( e, vec3( 0.2126, 0.7152, 0.0722 ) ) ), e, 0.5 ) * vec3( 1.26, 1.20, 1.14 ), e, smoothstep( 250.0, 900.0, l ) ); }'
  ].join('\n');
  var OEIL_NEUTRE = 'float eOeil( const in vec3 e, const in float l ) { return 1.0; }\nvec3 eCiel( const in vec3 e, const in float l ) { return e; }';
  /* le soleil au ras de l’eau, tel que le terrain le voit : ombre des montagnes et des bois, puis ombres proches des vrais arbres (monde.quad, quad-decor.js) */
  var SOLEIL_G = [
    'uniform highp sampler2D uBal; uniform vec4 uRelU; uniform vec4 uBalD; uniform vec4 uFixeR;',
    '#ifdef Q_FIXE',
    'uniform highp sampler2DShadow uFixe; uniform vec4 uFixeP; uniform mat4 uFixeM;',
    '#endif',
    'float soleilLa( const in vec2 g, const in vec3 rel ) {',
    '  vec2 b = textureLod( uBal, g * uRelU.w, 0.0 ).rg, d = abs( g - uFixeR.xy ); float k = uFixeR.w * uBalD.z * ( 1.0 - smoothstep( 0.78, 0.96, max( d.x, d.y ) / uFixeR.z ) ), s = mix( b.g, b.r, k );',
    '#ifdef Q_FIXE',
    '  if ( k > 0.0 && s > 0.0 ) { vec3 o = ( uFixeM * vec4( rel, 1.0 ) ).xyz; vec2 e = abs( o.xy - 0.5 ); if ( max( e.x, e.y ) < 0.497 && o.z < 1.0 ) s *= mix( 1.0, texture( uFixe, vec3( o.xy, o.z - uFixeP.y ) ), k ); }',
    '#endif',
    '  return s;',
    '}'
  ].join('\n');

  /* profondeur de l’eau (m) et agitation, au point visé */
  var EAU_FOND = [
    'vec2 tuile( const in vec2 q ) { return texture2D( uTuiles, ( vT.xy + clamp( q, 0.0, 32.0 ) + 0.5 ) / uTuilesT ).rg; }',
    'float solFin( const in vec2 g ) {',
    '  vec2 b = floor( g ), f = g - b; ivec2 i = ivec2( b );',
    '  float a = texelFetch( uFenH, i & 511, 0 ).r, c = texelFetch( uFenH, ( i + ivec2( 1, 0 ) ) & 511, 0 ).r, d = texelFetch( uFenH, ( i + ivec2( 0, 1 ) ) & 511, 0 ).r, e = texelFetch( uFenH, ( i + ivec2( 1, 1 ) ) & 511, 0 ).r;',
    '  return mix( mix( a, c, f.x ), mix( d, e, f.x ), f.y );',
    '}',
    /* rend profondeur, agitation 0..1, longueur du point visé sur l’eau (m) */
    'vec3 fond( const in vec3 V, const in float dist ) {',
    '  float pas = dist * uPixel / max( - V.y, 0.03 ); vec2 r;',
    '  if ( pas > 1.2 ) { vec2 u = normalize( V.xz + 1e-5 ) * min( pas, 14.0 ) * 0.25; r = 0.5 * ( tuile( vL.zw - u ) + tuile( vL.zw + u ) ); }',
    '  else r = tuile( vL.zw );',
    '  float d = ( r.x * 255.0 - 128.0 ) * 0.025, ml = smoothstep( 5.0, 16.0, pas ); d = mix( d, vT.z, ml ); r.y = mix( r.y, vT.w, ml );',
    '  if ( dist < 48.0 ) {',
    '    vec2 g = vL.xy / uFenO.z, w = min( g - uFenC.xy, uFenC.zw - g ); float b = min( w.x, w.y );',
    '    if ( b > 2.0 ) { float df = vC.z - solFin( g ); d = mix( d, df, smoothstep( 2.0, 26.0, b ) * ( 1.0 - smoothstep( 0.9, 1.5, abs( df - d ) ) ) ); }',
    '  }',
    '  return vec3( d, r.y, pas );',
    '}',
    /* vagues du véhicule : pentes, écume, courbure ; s’effacent au bord de leur grille */
    'vec4 ondes() {',
    '  vec2 c = vL.xy - uOndesC.xy; float k = uOndesO.w * ( 1.0 - smoothstep( 0.80, 1.0, max( abs( c.x ), abs( c.y ) ) * uOndesC.z ) );',
    '  return k > 0.0 ? texture2D( uOndes, ( vL.xy * 8.0 - uOndesO.xy + 0.5 ) * uOndesO.z ) * k : vec4( 0.0 );',
    '}'
  ].join('\n');

  /* premier passage : l’absorption, et les caustiques. Le mélange fait 2 × image × nuanceur : on peut donc aussi éclaircir */
  var ABSORBE_F = [
    'uniform vec3 uAbsorbe; uniform vec3 uCaustique; uniform sampler2D uReseau;',
    EAU_U, EAU_FOND, '//SOLEIL',
    'void main() {',
    '  float dist = length( vR ); vec3 V = vR / dist, k = vec3( 1.0 );',
    '  float loin = ( 1.0 - smoothstep( uPortee.x, uPortee.y, dist ) ) * smoothstep( 0.0, 1.0, vC.w );',
    '  if ( loin > 0.0 ) {',
    '    vec3 f = fond( V, dist ); float d = max( f.x, 0.0 ), cr = sqrt( 1.0 - ( 1.0 - V.y * V.y ) / 1.777 );',
    /* l’image est déjà codée pour l’écran : une transmission T y vaut à peu près T puissance 0,45 */
    '    k = exp( - 0.45 * uAbsorbe * d * ( 1.0 / cr + 1.15 ) );',
    '    k *= mix( 1.0, 0.93, smoothstep( 0.0, 0.035, d ) );',                     /* galets mouillés : le terrain fonce déjà les sols gorgés d’eau, on n’y ajoute presque rien */
    '#ifdef FIN',
    '    float ca = uCaustique.x * ( 1.0 - smoothstep( 7.0, 26.0, dist ) ) * smoothstep( 0.03, 0.22, d ) * exp( - 0.55 * d );',
    '#ifdef TERRAIN',
    '    if ( ca > 0.0 ) ca *= soleilLa( vL.xy, vR );',
    '#endif',
    '    if ( ca > 0.0 ) {',
    /* le réseau de lumière sur le lit, vu à travers la surface : deux cartes qui glissent l’une sur l’autre, emmenées par le courant ; il s’adoucit avec le fond */
    '      vec2 q = vL.xy + V.xz / max( - V.y, 0.2 ) * d * 0.55; float t = uEauT, fl = d * 1.4;',
    '      float a = texture2D( uReseau, q / 2.6 + t * vec2( 0.041, 0.016 ), fl ).r, b = texture2D( uReseau, vec2( - q.y, q.x ) / 1.9 - t * vec2( 0.047, - 0.031 ), fl ).r;',
    '      k *= 1.0 + ca * ( min( 2.6, 4.6 * min( a, b ) + 0.9 * a * b * 4.0 ) - 1.02 ) * 0.42;',
    '    }',
    /* une vague est une lentille : la lumière se serre sous sa crête et déserte son creux ; sous le ciel seul, à peine */
    '    float foc = uOndesO.w > 0.0 && dist < 26.0 ? ondes().w : 0.0; if ( foc != 0.0 ) k *= 1.0 + max( min( ca, 0.8 ), 0.60 * ( 1.0 - smoothstep( 7.0, 26.0, dist ) ) ) * ( pow( 1.0 / max( 0.26, 1.0 + 0.27 * min( d, 0.6 ) * foc ), 0.45 ) - 1.0 );',
    '#endif',
    '    k = mix( vec3( 1.0 ), k, loin * smoothstep( 0.0, 0.03 + 0.03 * f.z, f.x ) );',
    '  }',
    '  gl_FragColor = vec4( k * 0.5, 1.0 );',
    '}'
  ].join('\n');

  /* second passage : tout ce que l’eau renvoie */
  var SURFACE_F = [
    'uniform vec3 uLumDir; uniform vec3 uLumCoul; uniform vec3 uCielE; uniform mat2 uVent; uniform float uPluie; uniform float uNuit; uniform sampler2D uReseau; uniform vec4 uDerive;', PHARES,
    'uniform vec3 uAbsorbe; uniform vec3 uLueur; uniform vec3 uProfond; uniform vec3 uLit;',
    'uniform vec4 uCorps; uniform vec4 uCorpsR;',                              /* le véhicule, pour son reflet : centre et cap ; demi-axes et présence */
    'uniform vec4 uRoueP[ 5 ]; uniform vec4 uRoueD[ 5 ]; uniform vec4 uRoueV;', /* ce que l’eau tranche de lui, ses quatre pneus et son ventre : centre, demi-corde, demi-largeur ; direction, ce qui dépasse de l’eau ; l’eau qui vient dessus : sens, force, et le moteur qui tremble */
    EAU_U,
    'varying vec4 vS0; varying vec4 vS1; varying vec4 vA0; varying vec4 vA1; varying float vJour; varying vec3 vRive; varying vec3 vBois; varying vec4 vBt; varying vec4 vBc;',
    '#ifdef LAC',
    'varying float vLac;',
    '#endif',
    '//BRUME', EAU_FOND, '//SOLEIL',
    'vec3 ecran( const in vec3 c ) {',
    '#ifdef TONE_MAPPING',
    '  return linearToOutputTexel( vec4( toneMapping( c ), 1.0 ) ).rgb;',
    '#else',
    '  return linearToOutputTexel( vec4( c, 1.0 ) ).rgb;',
    '#endif',
    '}',
    /* hauteur (sinus) de la rive et des arbres dans la direction d : huit azimuts, fondus */
    'vec2 horizon( const in vec2 d ) {',
    '  vec4 a = max( vec4( - d.y, d.x, d.y, - d.x ), 0.0 ), b = max( vec4( d.x - d.y, d.x + d.y, d.y - d.x, - d.x - d.y ) * 0.70710678, 0.0 );',
    '  a *= a; a *= a; a *= a; b *= b; b *= b; b *= b;',
    '  return vec2( dot( a, vS0 ) + dot( b, vS1 ), dot( a, vA0 ) + dot( b, vA1 ) ) / ( a.x + a.y + a.z + a.w + b.x + b.y + b.z + b.w );',
    '}',
    /* le véhicule vu dans l’eau, ou devant le soleil : deux ellipsoïdes, caisse et pilote */
    'float corps( const in vec3 p, const in vec3 d ) {',
    '  vec3 o = p - uCorps.xyz; float s = sin( uCorps.w ), c = cos( uCorps.w );',
    '  vec3 q = vec3( o.x * c + o.z * s, o.y, - o.x * s + o.z * c ), e = vec3( d.x * c + d.z * s, d.y, - d.x * s + d.z * c );',
    '  vec3 a = q / uCorpsR.xyz, b = e / uCorpsR.xyz; float t = - dot( a, b ), n = dot( b, b ), k = t > 0.0 ? sqrt( max( dot( a, a ) - t * t / n, 0.0 ) ) : 9.0;',
    '  vec3 a2 = ( q - vec3( 0.0, 0.72, 0.10 ) ) / vec3( 0.27, 0.46, 0.27 ), b2 = e / vec3( 0.27, 0.46, 0.27 ); float t2 = - dot( a2, b2 ), n2 = dot( b2, b2 ), k2 = t2 > 0.0 ? sqrt( max( dot( a2, a2 ) - t2 * t2 / n2, 0.0 ) ) : 9.0;',
    '  return uCorpsR.w * max( 1.0 - smoothstep( 0.82, 1.18, k ), 1.0 - smoothstep( 0.75, 1.25, k2 ) );',
    '}',
    /* le pneu (ou le ventre) le plus proche, tranché au ras de l’eau : le sens qui s’en éloigne, la distance (m), et ce qui dépasse */
    'vec4 roue( const in vec2 p ) {',
    '  vec4 r = vec4( 0.0, 1.0, 9.0, 0.0 );',
    '  for ( int i = 0; i < 5; i ++ ) {',
    '    vec2 u = uRoueD[ i ].xy, w = vec2( - u.y, u.x ), q = p - uRoueP[ i ].xy, a = vec2( dot( q, u ), dot( q, w ) ), e = abs( a ) - uRoueP[ i ].zw + 0.03, m = max( e, 0.0 ); float n = length( m ), l = n + min( max( e.x, e.y ), 0.0 ) - 0.03;',
    '    if ( l < r.z ) { m *= sign( a ) / max( n, 1e-3 ); r = vec4( u * m.x + w * m.y, l, uRoueD[ i ].z ); }',
    '  }',
    '  return r;',
    '}',
    /* une carte de rides à l’échelle t (m) : pente, carré de la pente, hauteur. La finesse se choisit à la main : on peut donc lire, ou s’en passer, selon la distance */
    'float fin0; vec4 vague( const in vec2 q, const in float t ) { return textureLod( uVagues, q / t, fin0 - log2( t ) ); }',
    'float perdu( const in vec4 v ) { return max( v.z - dot( v.xy, v.xy ), 0.0 ); }',                                       /* la pente qui échappe au pixel : elle devient rugosité */
    'const mat2 M1 = mat2( 0.788, 0.616, - 0.616, 0.788 ); const mat2 M2 = mat2( 0.883, - 0.469, 0.469, 0.883 ); const mat2 M3 = mat2( 0.921, - 0.390, 0.390, 0.921 );',
    /* rides dressées par le courant : leurs crêtes lui font face et descendent à peine ; les deux directions voisines parmi seize */
    'vec4 dirige( const in vec2 p, const in vec2 c ) {',
    '  float an = atan( c.y, c.x ) * 2.5464791, k = floor( an ), f = an - k, n = 0.0; vec4 r = vec4( 0.0 );',
    '  for ( int i = 0; i < 2; i ++ ) {',
    '    float j = mod( k + float( i ) + 16.0, 16.0 ), a = j * 0.39269908, w = i == 0 ? 1.0 - f : f; vec2 u = vec2( cos( a ), sin( a ) ), v = vec2( - u.y, u.x );',
    '    vec4 A = vague( vec2( dot( p, u ) - uEauT * 0.26, dot( p, v ) + uEauT * ( i == 0 ? 0.07 : - 0.09 ) ) + j * vec2( 2.3, 3.9 ), 6.3 );',
    '    r += vec4( ( u * A.x + v * A.y ) * w, w * w * perdu( A ), w * A.w ); n += w * w;',
    '  }',
    '  n = inversesqrt( n ); return vec4( r.xy * n, r.z * n * n, r.w * n );',
    '}',
    /* deux nappes de rides emportées par le courant, à 66 degrés l’une de l’autre, qui se relaient : l’eau clapote, elle n’est pas peignée */
    'vec4 nappes( const in vec2 a, const in vec2 b, const in float t, const in vec2 w ) {',
    '  vec4 x = vague( a, t ), y = vague( b + 0.37, t ); return vec4( w.x * ( x.xy * M1 ) + w.y * ( y.xy * M2 ), w.x * w.x * perdu( x ) + w.y * w.y * perdu( y ), w.x * x.w + w.y * y.w );',
    '}',
    /* les frissons, eux, suivent l’eau d’un bloc (uDerive : le chemin fait par le courant devant l’œil, au tour de 16 m) : une lecture suffit. Tournés de 53 et −37 degrés : 3-4-5,
       et un carreau qui divise 3,2 m, pour que le tour ne se voie pas */
    'vec4 frisson( const in vec2 q, const in float t, const in vec2 a ) { vec4 x = vague( vec2( a.x * q.x + a.y * q.y, a.x * q.y - a.y * q.x ), t ); return vec4( a.x * x.x - a.y * x.y, a.y * x.x + a.x * x.y, perdu( x ), x.w ); }',
    /* gouttes de pluie : un rond qui s’ouvre dans chaque case, à son heure */
    'vec2 pluie( const in vec2 p, const in float t ) {',
    '  vec2 c = floor( p ), f = p - c - 0.5; vec3 h = fract( sin( vec3( dot( c, vec2( 127.1, 311.7 ) ), dot( c, vec2( 269.5, 183.3 ) ), dot( c, vec2( 419.2, 371.9 ) ) ) ) * 43758.5453 );',
    '  float a = fract( t * ( 0.9 + 0.5 * h.z ) + h.x ); f += ( h.yz - 0.5 ) * 0.4; float l = length( f ) + 1e-4, x = ( l - a * 0.42 ) * 26.0;',
    '  return f / l * sin( x * 2.2 ) * exp( - x * x * 0.5 ) * ( 1.0 - a ) * ( 1.0 - a ) * ( 1.0 - smoothstep( 0.36, 0.48, l ) );',
    '}',
    /* le pont le plus proche, vu dans l’eau : sa face, puis son dessous. Une bande droite percée de baies (js/sim/quad-ponts.js) ; rgb et part de l’image cachée */
    '#ifdef PONT',
    'uniform vec4 uPontO; uniform vec4 uPontU; uniform vec4 uPontH; uniform vec4 uBaieC; uniform vec4 uBaieL; uniform vec4 uBaieF; uniform vec3 uPontT;',
    'float dessous( const in float t ) { vec4 x = ( vec4( t ) - uBaieC ) / uBaieL; x *= x; vec4 b = mix( vec4( 60.0 ), uPontH.y + uBaieF * x, vec4( lessThan( x, vec4( 1.0 ) ) ) ); return min( min( b.x, b.y ), min( b.z, b.w ) ); }',
    'vec4 pont( const in vec3 p, const in vec3 R, const in float flou, const in float jour ) {',
    '  vec3 q = p - uPontO.xyz; vec2 u = uPontU.xy, o = vec2( dot( q.xz, u ), dot( q.xz, vec2( - u.y, u.x ) ) ), k = vec2( dot( R.xz, u ), dot( R.xz, vec2( - u.y, u.x ) ) ); float w = uPontU.w, kd = abs( k.y ) < 1e-3 ? 1e-3 : k.y;',
    '  float a = ( - w - o.y ) / kd, b = ( w - o.y ) / kd, s0 = min( a, b ), s1 = max( a, b ); if ( s1 < 0.0 ) return vec4( 0.0 ); s0 = max( s0, 0.0 );',
    '  vec2 t = o.x + k.x * vec2( s0, s1 ), y = q.y + R.y * vec2( s0, s1 ) - uPontH.x * t; float e0 = 0.12 + 1.4 * flou * s0, e1 = 0.12 + 1.4 * flou * min( s1, 40.0 );',
    '  float haut = 1.0 - smoothstep( uPontH.z - e0, uPontH.z + e0, y.x ), dans = smoothstep( - e0, e0, min( t.x, uPontU.z - t.x ) ), f = s0 > 0.0 ? haut * dans * smoothstep( - e0, e0, y.x + dessous( t.x ) ) : 0.0;',
    '  float v = haut * dans * smoothstep( - e1, e1, y.y + dessous( clamp( t.y, 0.0, uPontU.z ) ) );',
    '  vec3 n = vec3( - u.y, 0.0, u.x ) * ( o.y > 0.0 ? 1.0 : - 1.0 ), so = uLumCoul * jour; float lu = max( dot( n, uLumDir ), 0.0 ), sol = 0.36 * max( uLumDir.y, 0.0 );',
    '  vec3 face = so * ( lu + 0.5 * sol ) + uCielE * 0.55, sous = so * sol * 0.42 + uCielE * 0.14;',
    '  return vec4( uPontT * RECIPROCAL_PI * mix( sous, face, f / max( max( f, v ), 1e-3 ) ), max( f, v ) );',
    '}',
    '#endif',
    'void main() {',
    '  float dist = length( vR ); vec3 V = vR / dist, P = vR + cameraPosition; vec2 p = vL.xy, c = vC.xy; float vit = length( c );',
    '  vec3 f = fond( V, dist ); vec4 o = ondes();',
    '  float d = f.x, bord = smoothstep( 0.0, 0.03 + 0.03 * min( f.z, 6.0 ), d );',
    '  d = max( d, 0.0 );',
    '  float agit = max( f.y, min( 0.50, 0.80 * o.z ) ), remous = smoothstep( 0.04, 0.62, agit ), blanc = smoothstep( 0.56, 1.0, agit );',
    /* ---- les rides */
    '  vec2 dx = dFdx( p ), dy = dFdy( p ); fin0 = log2( max( length( dx ), length( dy ) ) * 256.0 + 1e-6 );',
    '  float br = vBc.a, t = uEauT / 2.3 + br * 1.7; vec3 ph = vec3( fract( t ), fract( t + 0.5 ), 0.0 ); ph.z = 1.0 - abs( 2.0 * ph.x - 1.0 ); vec2 w = vec2( ph.z, 1.0 - ph.z ); w *= inversesqrt( dot( w, w ) );',
    '  vec2 r1 = M1 * ( p - c * 2.1 * ( ph.x - 0.5 ) ), r2 = M2 * ( p - c * 2.1 * ( ph.y - 0.5 ) );',
    '  float peu = smoothstep( 0.0, 0.22, d );',                                    /* une lame d’eau de quelques centimètres ne fait que frissonner */
    '  float m1 = mix( 0.00035 + 0.0010 * vit, 0.030, remous * remous ) * peu, m2 = mix( 0.00018 + 0.0009 * vit, 0.021, remous ) * ( 0.35 + 0.65 * peu ), m3 = vBt.a * ( 1.0 - remous ) * smoothstep( 0.1, 1.2, d );',
    '  const vec4 PLAT = vec4( 0.0, 0.0, 1.0, 0.0 );',                              /* plus rien à voir à cette distance : toute la pente est rugosité */
    '  vec4 A = fin0 < 9.6 ? dirige( p, c + vec2( 1e-4, 0.0 ) ) : PLAT, B = fin0 < 7.6 ? nappes( r1, r2, 2.17, w ) : PLAT, C = PLAT;',
    /* le vent ne ride que l’eau dormante et dégagée */
    '  if ( m3 > 0.0001 && fin0 < 8.8 ) { vec2 g = uVent * p; vec4 x = vague( g - vec2( uEauT * 0.43, uEauT * 0.066 ), 5.1 ), y = vague( M3 * g - vec2( uEauT * 0.36, 0.0 ), 1.7 ); C = vec4( ( x.xy * 0.78 + ( y.xy * M3 ) * 0.62 ) * uVent, 0.61 * perdu( x ) + 0.39 * perdu( y ), 0.0 ); }',
    /* les frissons (de 2 à 30 cm), puis les rides d’un centimètre : dessinés de près, comptés en rugosité dès qu’on ne peut plus les voir. C’est ce qui donne à l’eau lointaine
       son éclat satiné ; sans ce compte, elle brillerait comme un métal brossé */
    '  float mf = ( 0.0012 + 0.0026 * vit + 0.013 * remous ) * ( 0.4 + 0.6 * peu ) + 0.12 * m3, mg = 0.0008 + 0.0026 * vit + 0.010 * remous + 0.12 * min( dot( o.xy, o.xy ), 0.04 );',
    '  vec2 s = A.xy * sqrt( m1 ) + B.xy * sqrt( m2 ) + C.xy * sqrt( m3 ); float reste = 0.00002 + m1 * A.z + m2 * B.z + m3 * C.z;',
    '#ifdef FIN',
    '  float kf = ( 1.0 - smoothstep( 5.0, 16.0, dist ) ); if ( kf > 0.0 ) { vec4 e = frisson( p - uDerive.xy, 0.53333333, vec2( 0.6, 0.8 ) ); s += e.xy * sqrt( mf * kf ); reste += mf * kf * e.z; } reste += mf * ( 1.0 - kf );',
    '#else',
    '  reste += mf;',
    '#endif',
    '  s += o.xy;',
    /* autour du pneu, l’eau monte un peu et se ride en rond ; contre lui, un liseré sombre (il la prive de ciel) ; de l’écume seulement si l’eau arrive vite. Jamais plus fin qu’un point de l’écran */
    '  vec4 ro = vec4( 0.0, 1.0, 9.0, 0.0 ); float lisere = 0.0, ourle = 0.0;',
    '  if ( uCorpsR.w > 0.0 && dist < 30.0 ) { vec2 g = P.xz - uCorps.xz; if ( dot( g, g ) < 6.5 ) {',
    '    ro = roue( p ); float r = max( ro.z, 0.0 ), face = dot( ro.xy, uRoueV.xy );',
    '    float vif = smoothstep( 0.50, 1.0, uRoueV.z ), ri = r * 76.0 - uEauT * 27.0 + 1.3 * sin( ro.x * 3.0 + ro.y * 2.0 );',
    '    s += ro.xy * ( ( 0.060 * uRoueV.w + 0.17 * uRoueV.z ) * exp( - r * 3.6 ) * smoothstep( 0.0, 0.03, r ) * ( sin( ri ) + 0.35 * sin( ri * 0.47 + 1.0 ) ) * ( 1.0 - smoothstep( 0.018, 0.045, f.z ) ) - 0.9 * exp( - r / max( 0.012, 0.6 * f.z ) ) );',
    '    ourle = exp( - r / max( 0.022, 0.9 * f.z ) );',
    '    lisere = vif * ( 0.42 + 0.50 * face ) * exp( - abs( ro.z ) / ( max( 0.012, 0.7 * f.z ) + 0.06 * uRoueV.z * ( 0.6 + 0.6 * face ) ) );',
    '  } }',
    '  float ronds = 0.0; if ( uPluie > 0.02 ) { float kp = uPluie * ( 1.0 - smoothstep( 12.0, 42.0, dist ) ); if ( kp > 0.0 ) { vec2 sp = ( pluie( p * 2.6, uEauT ) + pluie( p.yx * 3.7 + 7.3, uEauT * 1.13 ) + pluie( ( p + p.yx * vec2( 1.0, - 1.0 ) ) * 3.1, uEauT * 0.93 ) ) * 0.60 * kp; s += sp; ronds = max( 0.0, dot( sp, V.xz ) ); } reste += 0.004 * uPluie; }',
    /* une facette qui tourne le dos est cachée par la ride de devant : on la redresse en douceur */
    '  float vh = max( length( V.xz ), 1e-3 ), t0 = - V.y / vh, q0 = dot( s, V.xz ) / vh + t0, kq = 0.25 * t0 + 0.012, xq = q0 - 0.55 * t0, q1 = 0.55 * t0 + 0.5 * ( xq + sqrt( xq * xq + kq * kq ) );',
    '  if ( t0 < 1.6 ) s += V.xz / vh * ( q1 - q0 ) * ( 1.0 - smoothstep( 0.7, 1.6, t0 ) );',
    /* dans le sillage, les rides sont plus fines que les points de l’écran : ce qui change d’un point à son voisin devient rugosité, sans quoi chaque facette saute du blanc au noir d’une image à l’autre */
    '  vec2 ex = dFdx( s ), ey = dFdy( s ); reste += min( 0.5 * ( dot( ex, ex ) + dot( ey, ey ) ), 0.030 );',
    '  vec3 N = normalize( vec3( - s.x, 1.0, - s.y ) );',
    '  float cv = max( dot( N, - V ), 0.012 ), sg = sqrt( reste + mg ), F = 0.02 + 0.98 * pow( 1.0 - cv, 5.0 * exp( - 2.69 * sg ) ) / ( 1.0 + 22.7 * pow( sg, 1.5 ) );',
    '  F *= mix( 0.45, 1.0, smoothstep( 0.01, 0.13, d ) );',                         /* au bord, les galets percent la lame d’eau : le miroir y est en morceaux */
    '  vec3 R = reflect( V, N ); R.y = abs( R.y ) + 0.45 * sg * ( 1.0 - cv ); R = normalize( R );',
    /* ---- la lumière : relief et nuages au sommet, rives et arbres ici */
    '  float sl = max( length( uLumDir.xz ), 1e-3 ); vec2 az = uLumDir.xz / sl;',
    '#ifdef TERRAIN',
    '  float jour = vJour * soleilLa( vL.xy, vR );',
    '#else',
    '  vec2 hs = horizon( az ); float jour = vJour * smoothstep( - 0.05, 0.05, uLumDir.y - hs.x ) * mix( 0.12, 1.0, smoothstep( - 0.10, 0.10, uLumDir.y - hs.y * ( 0.90 + 0.35 * ( br - 0.5 ) ) ) );',
    '#endif',
    '  float pres = uCorpsR.w > 0.0 && dist < 60.0 && distance( P.xz, uCorps.xz ) < 9.0 ? 1.0 : 0.0; if ( pres > 0.0 ) jour *= 1.0 - 0.93 * corps( P, uLumDir );',
    '  vec3 Es = uLumCoul * jour, E = Es * max( uLumDir.y, 0.0 ) + eCiel( uCielE, dist ) * ( 1.0 - 0.45 * clamp( dot( vA0 + vA1, vec4( 0.125 ) ) * 1.3, 0.0, 1.0 ) ); E *= eOeil( E, dist );',
    '  if ( uPhare.w > 0.0 ) { vec3 g = vR - uPhare.xyz; float l = length( g ); if ( l < 160.0 ) E += vec3( 1.0, 0.95, 0.86 ) * phares( g, l ) * ( 0.2 + 0.8 * max( - g.y / l, 0.0 ) ); }',
    /* ---- ce que l’on voit dans le miroir : ciel, puis arbres, puis berge ; la cime des arbres y est dentelée */
    '  float rl = max( length( R.xz ), 1e-3 ), flou = 0.030 + 1.2 * sg, cim = 0.5; vec2 rd = R.xz / rl, h = horizon( rd );',
    '  float face = clamp( 0.5 - 0.5 * dot( rd, az ), 0.0, 1.0 ) * vJour * smoothstep( - 0.02, 0.10, uLumDir.y );',
    '  if ( R.y < h.y * 1.3 + flou ) { float q = atan( rd.y, rd.x ), k = 1.0 - smoothstep( 0.0, 0.22, sg ); cim += k * ( 0.17 * sin( q * 23.0 + 1.3 ) + 0.14 * sin( q * 57.0 + 4.1 * sin( q * 7.0 ) ) + 0.10 * k * sin( q * 131.0 ) ); }',
    '  h.x *= 0.90 + 0.24 * cim; h.y = max( h.y * ( 0.84 + 0.42 * cim ), h.x );',
    '  vec3 ciel = mCielDe( R ), rive = mix( vRive, vBois, smoothstep( 0.10, 0.85, R.y / max( h.x, 0.03 ) ) ), feuil = vBois * ( 0.60 + 0.85 * cim );',
    '  vec3 refl = mix( rive, mix( feuil, ciel, smoothstep( h.y - flou, h.y + flou, R.y ) ), smoothstep( h.x - flou * 0.7, h.x + flou * 0.7, R.y ) );',
    '#ifdef PONT',
    '  if ( uPontO.w > 0.0 ) { vec4 po = pont( P, R, flou, vJour ); refl = mix( refl, po.rgb, po.a * uPontO.w ); }',
    '#endif',
    '  if ( pres > 0.0 ) refl = mix( refl, vec3( 0.055, 0.050, 0.046 ) * ( uLumCoul * ( 0.15 + 0.6 * face ) + uCielE ) * RECIPROCAL_PI, 0.94 * corps( P, R ) );',
    '  if ( ro.w > 0.0 ) { float k = - dot( rd, ro.xy ); refl = mix( refl, vec3( 0.036, 0.034, 0.032 ) * ( uLumCoul * ( 0.15 + 0.6 * face ) + uCielE ) * RECIPROCAL_PI, 0.92 * smoothstep( 0.05, 0.40, k ) * ( 1.0 - smoothstep( 0.72, 1.10, max( ro.z, 0.0 ) * R.y / ( rl * max( k, 0.2 ) * ro.w ) ) ) ); }',
    /* ---- éclats du soleil : de tout près, des rides d’un centimètre les brisent en paillettes ; sans elles, une vague entière s’allume d’un bloc */
    '  vec3 H = normalize( uLumDir - V ); vec2 dl = - H.xz / H.y - s; float va = reste + 0.00003, kg = ( 1.0 - smoothstep( 4.0, 14.0, dist ) );',
    '  if ( kg > 0.0 && dot( dl, dl ) < 0.10 + 9.0 * ( va + mg ) ) { vec4 e = frisson( p - uDerive.zw, 0.22857143, vec2( 0.8, - 0.6 ) ); dl -= e.xy * sqrt( mg * kg ); va += mg * ( kg * e.z + 0.05 ); ex = e.xy * sqrt( mg * kg ); } else ex = vec2( 0.0 ); va += mg * ( 1.0 - kg );',
    '  { vec2 e1 = dFdx( ex ), e2 = dFdy( ex ); va += min( 0.5 * ( dot( e1, e1 ) + dot( e2, e2 ) ), 0.030 ); }',
    '  float pr = exp( - dot( dl, dl ) / va ) / ( PI * va ), FH = 0.02 + 0.98 * pow( 1.0 - max( dot( H, uLumDir ), 0.0 ), 5.0 );',
    '  vec3 eclat = Es * ( 1.0 - 0.6 * uNuit ) * min( FH * pr / ( 4.0 * H.y * H.y * H.y * H.y * max( - V.y + 0.35 * sg, 0.05 ) ), 60.0 );',
    /* ---- ce qui remonte de l’eau elle-même, et le fond tel qu’il doit déjà être à l’écran */
    '  float cr = sqrt( 1.0 - ( 1.0 - V.y * V.y ) / 1.777 ), lg = d * ( 1.0 / cr + 1.15 ), clair = 1.0 - smoothstep( uPortee.x, uPortee.y, dist );',
    '  vec3 T = exp( - uAbsorbe * lg ), lueur = mix( uLueur, uProfond, smoothstep( 1.2, 2.6, d ) ) * ( 1.0 - exp( - ( uAbsorbe + 0.10 ) * lg * 1.25 ) ) * E * RECIPROCAL_PI;',
    '  vec3 lit = mix( uLit * vec3( 0.55, 0.75, 0.66 ), uLit * 0.66 * T, clair ) * E * RECIPROCAL_PI;',
    '  vec3 voulu = ( lit + lueur ) * ( 1.0 - F ) + refl * F + eclat + uCielE * ( 0.16 * ronds );',
    /* ---- l’écume : un filet de bulles que le courant emporte et déchire ; pleine là où l’eau se brise, en dentelle dès qu’elle se défait */
    '  float mousse = 0.0, sou = min( o.z + lisere, 1.1 ), bru = 0.5, bul = 0.5;',
    '  if ( blanc + sou > 0.01 ) {',
    '    vec2 e1 = p - c * 1.9 * ( ph.x - 0.5 ), e2 = p - c * 1.9 * ( ph.y - 0.5 );',
    '    bru = clamp( 0.5 + ( w.x * ( textureLod( uReseau, e1 / 1.9, fin0 - 0.93 ).g - 0.5 ) + w.y * ( textureLod( uReseau, e2 / 1.9 + 0.31, fin0 - 0.93 ).g - 0.5 ) ), 0.0, 1.0 );',
    '    float qu = clamp( blanc * 0.70 + sou * 0.80 * ( 0.55 + 0.85 * br ) + 0.06 * A.w + 0.05 * B.w, 0.0, 0.96 ), fl = 0.17 + 0.26 * smoothstep( 0.03, 0.5, f.z );',
    '#ifdef FIN',
    '    float kb = 1.0 - smoothstep( 0.010, 0.05, f.z ); if ( kb > 0.0 ) { bul = 0.5 + ( textureLod( uReseau, ( p - uDerive.xy ) / 0.47058824, fin0 + 1.09 ).g - 0.5 ) * kb; }',   /* de tout près : des bulles, pas un aplat */
    '#endif',
    '    mousse = smoothstep( 1.0 - qu - fl, 1.0 - qu + fl, bru + 0.34 * ( bul - 0.5 ) ) * min( 0.94, qu * 1.9 );',
    '  }',
    /* l’eau brassée, laiteuse de bulles, par bouffées */
    '  float lait = 0.62 * smoothstep( 0.02, 0.22, sou ) * smoothstep( 0.35, 1.0, sou * 0.55 + bru * 0.85 - 0.05 ) + 0.34 * smoothstep( 0.25, 1.0, blanc ); voulu = mix( voulu, vec3( 0.42, 0.52, 0.48 ) * E * RECIPROCAL_PI, lait * ( 1.0 - F ) );',
    '  voulu = mix( voulu, vec3( 0.80, 0.84, 0.84 ) * ( ( E + 0.25 * Es ) * RECIPROCAL_PI * ( 0.26 + 0.22 * mousse + 0.34 * bru + 0.44 * bul ) ), mousse );',
    /* près du bord de la carte, l’eau prend la couleur qu’elle a sur la photo : la rivière continue sans couture dans le paysage lointain, qui n’est qu’une photo */
    '#ifdef LAC',
    '  float la = vLac, mien = smoothstep( 0.0, 1.0, vC.w * ( 1.0 - 0.4 * la ) );',
    '#else',
    '  const float la = 0.0; float mien = smoothstep( 0.0, 1.0, vC.w );',
    '#endif',
    '  if ( mien < 1.0 ) {',
    '#ifdef TERRAIN',
    '    float yp = textureGrad( uPhoto, p * uRelU.w, dx * uRelU.w, dy * uRelU.w ).r;',
    '    vec3 pa = qRvb( yp, vec2( clamp( 0.29 * yp - 0.225, - 0.11, 0.02 ), 0.068 - 0.071 * yp ) + 0.50196 ), me = pa / ( 1.0 + 2.6 * pa ) * E * ( RECIPROCAL_PI * 0.92 * ( 1.0 - F ) ) + mix( ciel, refl, mien ) * F + eclat; pa *= mix( vec3( 1.0 ), vec3( 0.62, 0.585, 0.52 ), smoothstep( 0.55, 1.45, pa.r + pa.g + pa.b ) );',   /* comme monde.js : les blancs d’été y sont calmés */
    '    float lac = smoothstep( 1.0, 2.2, d ); voulu = mix( qCourbe( pa ) * E * ( RECIPROCAL_PI * ( 0.80 + 0.36 * br ) * ( 1.0 - F * lac ) ) + ( refl * F + eclat ) * lac, voulu, mien ); voulu = mix( voulu, me, la * ( 1.0 - mien ) );',
    '#else',
    '    voulu = mix( vec3( 0.17, 0.21, 0.20 ) * E * RECIPROCAL_PI, voulu, mien );',
    '#endif',
    '  }',
    '  voulu = voulu * vBt.rgb + vBc.rgb; lit = lit * vBt.rgb + vBc.rgb;',
    /* ---- l’écart à ajouter à l’image ; reste : part de l’image d’avant que l’on garde */
    '  float le = dot( voulu, vec3( 0.2126, 0.7152, 0.0722 ) ) + 0.003, ll = dot( lit, vec3( 0.2126, 0.7152, 0.0722 ) ) + 0.003;',
    '  float garde = ( 1.0 - F ) * ( 1.0 - mousse ) * ( 1.0 - lait * ( 1.0 - F ) ) * clamp( pow( ll / le, 0.52 ), 0.0, 1.0 );',
    '  garde *= mien * ( 1.0 - 0.75 * smoothstep( uPortee.y, uPortee.y * 3.0, dist ) ); ourle *= 0.62 * ( 1.0 - mousse ); garde *= 1.0 - ourle; voulu *= 1.0 - ourle;',
    '  gl_FragColor = vec4( max( ecran( voulu ) - garde * ecran( lit ), 0.0 ), 1.0 - garde ) * bord;',
    '}'
  ].join('\n');

  /* ================================================================== 3. l’eau : tuiles d’un mètre, maillage, choix des mailles */
  /*
   * Tout part de S.eau (pas de 4 m) et de S.base (le lit, au mètre). L’altitude est à peine lissée (jamais plus de 2,5 cm d’écart avec celle de la
   * conduite) et prolongée sous les berges : c’est la profondeur qui dessine la rive. Carreaux de 32 m, ceux de quad-sol.js.
   */
  var SEC = -1e8, TU = 34;
  var AZ = [[0, -1], [1, 0], [0, 1], [-1, 0], [0.7071, -0.7071], [0.7071, 0.7071], [-0.7071, 0.7071], [-0.7071, -0.7071]];   /* N E S O, NE SE SO NO */
  var PORTEES = [5, 9, 15, 24, 38, 60, 95, 150, 240, 420, 800, 1500];

  /*
   * Les caustiques, cuites une fois : une grille de rayons qui traversent la surface ridée du monde (uVagues) et tombent sur le lit. Là où ils se serrent,
   * la lumière s’ajoute ; un pixel reçoit autant de lumière qu’il voit de surface d’eau (le déterminant de la carte des rayons). La carte se répète sans couture.
   */
  /* dans le second canal, l’écume : un filet de bulles à trois échelles, qui se répète sans couture. Sa valeur est étalée de 0 à 1 : le seuil qu’on y pose est la part couverte */
  var DENTELLE = [
    'varying highp vec2 vO;',
    'vec2 h2( vec2 p, float n ) { p = mod( p, n ); vec3 q = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) + n * 0.137 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.xx + q.yz ) * q.zy ); }',
    'float mur( vec2 u, float n ) { vec2 p = u * n, c = floor( p ), f = fract( p ); float a = 9.0, b = 9.0; for ( int j = -1; j <= 1; j ++ ) for ( int i = -1; i <= 1; i ++ ) { vec2 g = vec2( float( i ), float( j ) ); float d = length( g + h2( c + g, n ) - f ); if ( d < a ) { b = a; a = d; } else if ( d < b ) b = d; } return 1.0 - smoothstep( 0.0, 0.62, b - a ); }',
    'float nue( vec2 u, float n ) { vec2 p = u * n, c = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h2( c, n ).x, h2( c + vec2( 1.0, 0.0 ), n ).x, f.x ), mix( h2( c + vec2( 0.0, 1.0 ), n ).x, h2( c + 1.0, n ).x, f.x ), f.y ); }',
    'void main() {',
    '  vec2 u = vO + ( vec2( nue( vO, 5.0 ), nue( vO + 0.37, 5.0 ) ) - 0.5 ) * 0.10 + ( vec2( nue( vO, 13.0 ), nue( vO + 0.61, 13.0 ) ) - 0.5 ) * 0.035;',
    '  float x = 0.46 * nue( u, 4.0 ) + 0.24 * nue( u + 0.2, 9.0 ) + 0.52 * mur( u, 7.0 ) + 0.40 * mur( u + 0.13, 17.0 ) + 0.26 * mur( u + 0.71, 41.0 );',
    '  gl_FragColor = vec4( 0.0, clamp( ( x - 0.56 ) * 1.02, 0.0, 1.0 ), 0.0, 1.0 );',
    '}'
  ].join('\n');
  function cuireCaustiques(A) {
    var THREE = A.THREE, N = 256, M = 150, r = A.renderer, c = new THREE.WebGLRenderTarget(N, N, { format: THREE.RGFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, depthBuffer: false, stencilBuffer: false });
    var p = new Float32Array((M + 1) * (M + 1) * 3), x = new Uint16Array(M * M * 6), i, j, k = 0, g = new THREE.BufferGeometry(), sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    for (j = 0; j <= M; j++) for (i = 0; i <= M; i++) { p[k++] = i / M; p[k++] = j / M; p[k++] = 0; }
    for (j = 0, k = 0; j < M; j++) for (i = 0; i < M; i++) { var a = j * (M + 1) + i; x[k++] = a; x[k++] = a + 1; x[k++] = a + M + 1; x[k++] = a + 1; x[k++] = a + M + 2; x[k++] = a + M + 1; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(new THREE.BufferAttribute(x, 1));
    var m = new THREE.ShaderMaterial({ uniforms: { uVagues: A.U_eau.uVagues }, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'uniform sampler2D uVagues; varying highp vec2 vO; void main() { vec2 u = position.xy * 1.36 - 0.18; vO = u; vec2 s = textureLod( uVagues, u, 2.6 ).xy + 0.35 * textureLod( uVagues, u, 1.4 ).xy; gl_Position = vec4( ( u + s * 0.020 ) * 2.0 - 1.0, 0.0, 1.0 ); }',
      fragmentShader: 'varying highp vec2 vO; void main() { vec2 a = dFdx( vO ) * 256.0, b = dFdy( vO ) * 256.0; gl_FragColor = vec4( min( abs( a.x * b.y - a.y * b.x ), 6.0 ) * 0.25, 0.0, 0.0, 1.0 ); }' });
    var m2 = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, vertexShader: 'varying highp vec2 vO; void main() { vO = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: DENTELLE }), g2 = new THREE.BufferGeometry(), q2;
    g2.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    var q = new THREE.Mesh(g, m), rt = r.getRenderTarget(), ac = r.autoClear, so = r.shadowMap.autoUpdate, cc = new THREE.Color(), al = r.getClearAlpha(); q.frustumCulled = false; sc.add(q); q2 = new THREE.Mesh(g2, m2); q2.frustumCulled = false; q2.renderOrder = 1; sc.add(q2); r.getClearColor(cc);
    r.shadowMap.autoUpdate = false; r.autoClear = false; r.setRenderTarget(c); r.setClearColor(0, 1); r.clear(true, false, false); r.render(sc, cam); r.setRenderTarget(rt); r.setClearColor(cc, al); r.autoClear = ac; r.shadowMap.autoUpdate = so;
    g.dispose(); m.dispose(); g2.dispose(); m2.dispose(); return c;
  }

  function Eau(A) {
    var THREE = A.THREE, S = A.S, Q = A.Q, monde = A.monde, X0 = S.x0, Z0 = S.z0, n4 = Math.round((S.cote || 2560) / 4) + 1, nCar = (n4 - 1) >> 3;
    var E = { vide: true, pret: false, triangles: 0, carreaux: 0, octets: 0, proches: 0, fx: 0, fz: 0 };
    var Y = new Float32Array(n4 * n4).fill(-1e9), mou = new Uint8Array(n4 * n4), car = [], ou = new Int32Array(nCar * nCar).fill(-1), v = { x: 0, z: 0 };
    var tuiles = null, reseau = null, larg = 0, haut = 0, colonnes = 0, taches = [], sommets = 0, canopee = null;
    E.Y = Y; E.n4 = n4;

    /* altitude de l’eau (prolongée), ou −1e9 très loin de toute eau */
    E.altitude = function (x, z) {
      var gx = (x - X0) / 4, gz = (z - Z0) / 4, i = floor(gx), j = floor(gz), k;
      if (i < 0 || j < 0 || i > n4 - 2 || j > n4 - 2) return -1e9;
      gx -= i; gz -= j; k = j * n4 + i;
      if (Y[k] < SEC || Y[k + 1] < SEC || Y[k + n4] < SEC || Y[k + n4 + 1] < SEC) return -1e9;
      return (Y[k] * (1 - gx) + Y[k + 1] * gx) * (1 - gz) + (Y[k + n4] * (1 - gx) + Y[k + n4 + 1] * gx) * gz;
    };

    /* ---------------------------------------------------------------- préparation, par tranches */
    function lireRang(j) { for (var i = 0, k = j * n4; i < n4; i++, k++) { var e = S.eau(X0 + i * 4, Z0 + j * 4); if (e > SEC) { Y[k] = e; mou[k] = 1; } } }
    function lisser() {
      var it, i, j, k, s, n, brut = Y.slice(), T;
      for (it = 0; it < 4; it++) {
        T = Y.slice();
        for (j = 1; j < n4 - 1; j++) for (i = 1; i < n4 - 1; i++) {
          k = j * n4 + i; if (!mou[k]) continue;
          s = T[k] * 2; n = 2;
          if (mou[k - 1]) { s += T[k - 1]; n++; } if (mou[k + 1]) { s += T[k + 1]; n++; } if (mou[k - n4]) { s += T[k - n4]; n++; } if (mou[k + n4]) { s += T[k + n4]; n++; }
          Y[k] = borne(s / n, brut[k] - 0.025, brut[k] + 0.025);
        }
      }
      /* prolongement sous les berges, sur neuf rangs */
      var front = [], neuf, a, b, q, r;
      for (k = 0; k < Y.length; k++) if (mou[k]) front.push(k);
      if (!front.length) { taches.length = 0; return; }
      E.vide = false;
      for (r = 0; r < 9; r++) {
        neuf = [];
        for (q = 0; q < front.length; q++) { k = front[q]; i = k % n4; j = (k - i) / n4; for (b = -1; b <= 1; b++) for (a = -1; a <= 1; a++) { s = k + b * n4 + a; if (i + a < 0 || i + a >= n4 || j + b < 0 || j + b >= n4 || Y[s] > SEC || mou[s] === 2) continue; mou[s] = 2; neuf.push(s); } }
        for (q = 0; q < neuf.length; q++) {
          k = neuf[q]; i = k % n4; j = (k - i) / n4; s = 0; n = 0;
          for (b = -1; b <= 1; b++) for (a = -1; a <= 1; a++) if (i + a >= 0 && i + a < n4 && j + b >= 0 && j + b < n4 && mou[k + b * n4 + a] !== 2 && Y[k + b * n4 + a] > SEC) { s += Y[k + b * n4 + a]; n++; }
          brut[k] = s / n;
        }
        for (q = 0; q < neuf.length; q++) { Y[neuf[q]] = brut[neuf[q]]; mou[neuf[q]] = 0; }
        front = neuf;
      }
      /* les carreaux qui portent de l’eau */
      for (j = 0; j < nCar; j++) for (i = 0; i < nCar; i++) {
        for (b = 0, n = 0; b <= 8 && !n; b++) for (a = 0; a <= 8; a++) if (mou[(j * 8 + b) * n4 + i * 8 + a]) { n = 1; break; }
        if (n) { ou[j * nCar + i] = car.length; car.push({ i: i, j: j, n: car.length, pres: false, x: X0 + i * 32 + 16, z: Z0 + j * 32 + 16, y: 0, dy: 0, fx: 0, fz: 0, garde: new Uint8Array(64), plat: true, listes: [null, null, null, null], nu: [0, 0, 0, 0], vu: 0, pas: -1 }); }
      }
      colonnes = Math.ceil(sqrt(car.length)); larg = colonnes * TU; haut = Math.ceil(car.length / colonnes) * TU; tuiles = new Uint8Array(larg * haut * 2);
      canopee = new Float32Array(n4 * n4).fill(-1); E.carreaux = car.length;
      taches[taches.length - 3].n = taches[taches.length - 2].n = car.length;                                /* les tranches suivantes savent maintenant combien elles sont */
    }
    /* une tuile : 33 × 33 points d’un mètre ; profondeur signée et agitation */
    var pD = new Float32Array(35 * 35), pV = new Float32Array(35 * 35);
    function tuiler(n) {
      var c = car[n], x0 = X0 + c.i * 32, z0 = Z0 + c.j * 32, i, j, k, q, d, w, f, ox = (n % colonnes) * TU, oz = floor(n / colonnes) * TU, y, mi = 1e9, ma = -1e9;
      for (j = 0; j < 33; j++) for (i = 0; i < 33; i++) {
        k = j * 35 + i; y = E.altitude(min(x0 + i, X0 + 4 * n4 - 4.01), min(z0 + j, Z0 + 4 * n4 - 4.01)); if (y < SEC) y = c.y || 0;
        if (y < mi) mi = y; if (y > ma) ma = y;
        d = y - S.base(x0 + i, z0 + j); S.courant(x0 + i, z0 + j, v); w = sqrt(v.x * v.x + v.z * v.z) * lisse(-0.02, 0.17, d); pD[k] = d;
        /* agitation : le nombre de Froude, calmé dans les trous ; au-delà de 0,55, l’écume */
        f = w / sqrt(9.81 * max(d, 0.07)); pV[k] = lisse(0.02, 0.25, w) * (0.62 * lisse(0.10, 0.85, f) + 0.50 * lisse(0.80, 1.35, f));
      }
      c.y = (mi + ma) / 2; c.dy = (ma - mi) / 2; c.plat = ma - mi < 0.06;
      for (j = 0; j < 33; j++) for (i = 0; i < 33; i++) {
        k = j * 35 + i; q = ((oz + j) * larg + ox + i) * 2; w = pV[k];
        /* une marche du lit, à l’aval d’un seuil : le courant y tombe et bouillonne */
        if (i && j && i < 32 && j < 32 && w > 0.1) { d = pD[k]; f = max(abs(pD[k + 1] - pD[k - 1]), abs(pD[k + 35] - pD[k - 35])); w += 0.22 * lisse(0.10, 0.45, f) * lisse(0.7, 0.15, d); }
        tuiles[q] = borne(128.5 + pD[k] * 40, 0, 255); tuiles[q + 1] = borne(w, 0, 1) * 255;
      }
      for (j = 0; j < 33; j++) { q = ((oz + j) * larg + ox + 32) * 2; tuiles[q + 2] = tuiles[q]; tuiles[q + 3] = tuiles[q + 1]; }
      for (i = 0; i < 34; i++) { q = ((oz + 32) * larg + ox + i) * 2; tuiles[q + larg * 2] = tuiles[q]; tuiles[q + larg * 2 + 1] = tuiles[q + 1]; }
      /* mailles utiles : celles où l’eau affleure quelque part */
      for (j = 0; j < 8; j++) for (i = 0; i < 8; i++) { d = -9; for (q = j * 4; q <= j * 4 + 4; q++) for (k = i * 4; k <= i * 4 + 4; k++) if (pD[q * 35 + k] > d) d = pD[q * 35 + k]; c.garde[j * 8 + i] = d > -0.06 && !lointaine(c.i * 8 + i, c.j * 8 + j) ? 1 : 0; }
    }
    /* l’eau prolongée ne doit pas réapparaître dans un creux voisin : seules comptent les mailles qui touchent un point mouillé */
    function lointaine(i, j) { var k = j * n4 + i; return !(mou[k] === 1 || mou[k + 1] === 1 || mou[k + n4] === 1 || mou[k + n4 + 1] === 1); }

    /* hauteur des arbres, maille de 4 m, lue une fois */
    var liste = [];
    function couvert(x, z) {
      var i = floor((x - X0) / 4), j = floor((z - Z0) / 4), k = j * n4 + i, h = 0, n, q;
      if (i < 0 || j < 0 || i >= n4 || j >= n4) return 0;
      if (canopee[k] < 0) { n = S.troncs(X0 + i * 4 + 2, Z0 + j * 4 + 2, 2.4, liste); for (q = 0; q < n; q++) if (liste[q].h > h) h = liste[q].h; canopee[k] = h * 0.96; }
      return canopee[k];
    }
    /* horizon d’un point de l’eau : la berge et les arbres, dans huit directions */
    var hz = new Float32Array(16);
    function relever(x, z, y) {
      var a, d, r, px, pz, h, e, s, t, dedans;
      for (a = 0; a < 8; a++) {
        s = t = 0;
        for (d = 0; d < PORTEES.length; d++) {
          r = PORTEES[d]; px = x + AZ[a][0] * r; pz = z + AZ[a][1] * r; dedans = px > X0 && pz > Z0 && px < X0 + 4 * n4 - 4 && pz < Z0 + 4 * n4 - 4;
          h = (dedans ? S.base(px, pz) : monde.hauteur(px, pz)) - y; e = h / sqrt(h * h + r * r); if (e > s) s = e;
          h += dedans && r < 160 ? couvert(px, pz) : r >= 160 ? 6 : 0; e = h / sqrt(h * h + r * r); if (e > t) t = e;
        }
        hz[a] = s; hz[a + 8] = t;
      }
    }
    /* sommets et triangles d’un carreau */
    var B = null;
    function mailler(n) {
      var c = car[n], i, j, k, q, a, b, p, l, id = new Int32Array(81).fill(-1), m = [], ox = n % colonnes, oz = floor(n / colonnes), H = new Float32Array(81 * 16), x, y, z, o, s0, d, w;
      function noeud(a, b) { k = b * 9 + a; if (id[k] === -1) { id[k] = -2; m.push(k); } }
      for (p = 1; p <= 8; p *= 2) for (j = 0; j < 8; j += p) for (i = 0; i < 8; i += p) { q = 0; for (b = 0; b < p; b++) for (a = 0; a < p; a++) q |= c.garde[(j + b) * 8 + i + a]; if (q) { noeud(i, j); noeud(i + p, j); noeud(i, j + p); noeud(i + p, j + p); } }
      if (!m.length || sommets + m.length > B.max) return;
      for (j = 0; j < 9; j += 2) for (i = 0; i < 9; i += 2) { k = j * 9 + i; x = X0 + c.i * 32 + i * 4; z = Z0 + c.j * 32 + j * 4; y = Y[(c.j * 8 + j) * n4 + c.i * 8 + i]; relever(x, z, y); for (q = 0; q < 16; q++) H[k * 16 + q] = hz[q]; }
      for (j = 0; j < 9; j++) for (i = 0; i < 9; i++) if ((i | j) & 1) for (k = j * 9 + i, q = 0; q < 16; q++) H[k * 16 + q] = (H[((j & ~1) * 9 + (i & ~1)) * 16 + q] + H[(((j + 1) & ~1) * 9 + (i & ~1)) * 16 + q] + H[((j & ~1) * 9 + ((i + 1) & ~1)) * 16 + q] + H[(((j + 1) & ~1) * 9 + ((i + 1) & ~1)) * 16 + q]) / 4;
      for (q = 0; q < m.length; q++) {
        k = m[q]; i = k % 9; j = (k - i) / 9; id[k] = sommets; o = (c.j * 8 + j) * n4 + c.i * 8 + i; y = Y[o]; if (y < SEC) y = c.y;
        x = X0 + c.i * 32 + i * 4; z = Z0 + c.j * 32 + j * 4; S.courant(x, z, v);
        B.pos[sommets * 3] = x; B.pos[sommets * 3 + 1] = y; B.pos[sommets * 3 + 2] = z;
        s0 = sommets * 4; B.t[s0] = c.i; B.t[s0 + 1] = c.j; B.t[s0 + 2] = ox; B.t[s0 + 3] = oz;
        c.fx += v.x / m.length; c.fz += v.z / m.length;                                                  /* le courant moyen du carreau : il emporte les frissons */
        B.c[s0] = borne(128.5 + v.x * 50, 0, 255); B.c[s0 + 1] = borne(128.5 + v.z * 50, 0, 255);
        for (b = -3, d = w = l = 0; b <= 3; b += 2) for (a = -3; a <= 3; a += 2) { p = ((oz * TU + borne(j * 4 + b, 0, 32)) * larg + ox * TU + borne(i * 4 + a, 0, 32)) * 2; d += (tuiles[p] - 128) / 40; w += tuiles[p + 1]; l++; }
        B.c[s0 + 2] = borne((d / l + 3.2) / 6.4 * 255, 0, 255); B.c[s0 + 3] = w / l;
        for (a = 0; a < 4; a++) { B.s0[s0 + a] = H[k * 16 + a] * 255; B.s1[s0 + a] = H[k * 16 + 4 + a] * 255; B.a0[s0 + a] = H[k * 16 + 8 + a] * 255; B.a1[s0 + a] = H[k * 16 + 12 + a] * 255; }
        sommets++;
      }
      for (l = 0, p = 1; l < 4; l++, p *= 2) {
        var t = []; for (j = 0; j < 8; j += p) for (i = 0; i < 8; i += p) { q = 0; for (b = 0; b < p; b++) for (a = 0; a < p; a++) q |= c.garde[(j + b) * 8 + i + a]; if (q) { a = id[j * 9 + i]; b = id[(j + p) * 9 + i]; k = id[j * 9 + i + p]; o = id[(j + p) * 9 + i + p]; if ((i / p + j / p) & 1) t.push(a, b, k, k, b, o); else t.push(a, b, o, a, o, k); } }
        c.listes[l] = new Uint16Array(t); c.nu[l] = t.length;
      }
    }
    function reserver() {
      var m = min(65535, car.length * 81);
      B = { max: m, pos: new Float32Array(m * 3), t: new Uint8Array(m * 4), c: new Uint8Array(m * 4), s0: new Uint8Array(m * 4), s1: new Uint8Array(m * 4), a0: new Uint8Array(m * 4), a1: new Uint8Array(m * 4) };
    }

    /* ---------------------------------------------------------------- objets de la scène */
    var geo = null, geoA = null, idx = null, texT = null, matA = null, matS = null, mesA = null, mesS = null, capacite = Q.triangles * 3, U = E.U = A.U_eau;
    function monter() {
      geo = new THREE.BufferGeometry();
      function at(nom, d, t, norme) { var a = new THREE.BufferAttribute(d.slice(0, sommets * t), t, norme); geo.setAttribute(nom, a); E.octets += a.array.byteLength; }
      at('position', B.pos, 3); at('aT', B.t, 4, false); at('aC', B.c, 4, true); at('aS0', B.s0, 4, true); at('aS1', B.s1, 4, true); at('aA0', B.a0, 4, true); at('aA1', B.a1, 4, true);
      idx = new THREE.BufferAttribute(new Uint16Array(capacite), 1); idx.setUsage(THREE.DynamicDrawUsage); geo.setIndex(idx); geo.setDrawRange(0, 0); B = null;
      geoA = new THREE.BufferGeometry(); for (var nom in geo.attributes) geoA.setAttribute(nom, geo.attributes[nom]); geoA.setIndex(idx); geoA.setDrawRange(0, 0);       /* mêmes tampons : seule change la part dessinée */ canopee = null;
      texT = new THREE.DataTexture(tuiles, larg, haut, THREE.RGFormat, THREE.UnsignedByteType); texT.minFilter = texT.magFilter = THREE.LinearFilter; texT.unpackAlignment = 1; texT.needsUpdate = true; E.octetsTex = larg * haut * 2;
      U.uTuiles.value = texT; U.uTuilesT.value.set(larg, haut);
      reseau = cuireCaustiques(A); U.uReseau.value = reseau.texture; E.octetsTex += 174763;
      var G = monde.glsl, def = Q.fin ? { FIN: 1 } : {}, k, te = A.terrain ? A.terrain.glsl.jourUniformes + '\n' + A.terrain.glsl.jour + '\n' + A.terrain.glsl.couleur + '\nuniform highp sampler2D uPhoto;\n' : '', so = A.terrain ? SOLEIL_G : ''; so += '\n' + A.oeil(so); if (A.terrain) { def.TERRAIN = 1; if (A.terrain.fixe) def.Q_FIXE = 1; }
      matA = new THREE.ShaderMaterial({ uniforms: U, defines: def, vertexShader: EAU_V, fragmentShader: ABSORBE_F.replace('//SOLEIL', so), transparent: true, depthWrite: false, toneMapped: false,
        blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
      var de = { SURFACE: 1 }; for (k in def) de[k] = def[k]; if (A.ponts.length) de.PONT = 1; if (A.terrain && monde.uniformes.uRivage && monde.uniformes.uRivage.value) { U.uRivage = monde.uniformes.uRivage; de.LAC = 1; }
      matS = new THREE.ShaderMaterial({ uniforms: U, defines: de, vertexShader: '#include <common>\n' + G.uniformes + '\n' + G.brume + '\n' + G.ombreUniformes + '\n' + G.ombre + '\n' + te + A.oeil(te) + '\n' + EAU_V, fragmentShader: '#include <common>\n' + SURFACE_F.replace('//BRUME', G.uniformes + '\n' + G.brume).replace('//SOLEIL', so + (A.terrain ? '\n' + A.terrain.glsl.couleur + '\nuniform highp sampler2D uPhoto;' : '')), transparent: true, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
      mesA = new THREE.Mesh(geoA, matA); mesS = new THREE.Mesh(geo, matS); mesA.renderOrder = 200; mesS.renderOrder = 201; mesA.name = 'eau (absorption)'; mesS.name = 'eau (surface)';
      [mesA, mesS].forEach(function (m) { m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; A.scene.add(m); });
      E.objets = [mesA, mesS]; if (A.renderer.initTexture) A.renderer.initTexture(texT);
      E.pret = true;
    }
    taches.push({ n: n4, f: lireRang }, { n: 1, f: lisser }, { n: 1, f: tuiler }, { n: 1, f: mailler }, { n: 1, f: monter });
    /* tuiler et mailler ne connaissent leur nombre qu’après « lisser » ; la réserve de sommets se compte entre les deux */
    var tour = 0;
    E.avancer = function (ms) {
      var t = maintenant(), w;
      while (taches.length) {
        w = taches[0];
        if (w.f === mailler && !B) reserver();
        w.f(tour++); if (tour >= w.n || !taches.length) { tour = 0; taches.shift(); if (E.vide && w.f === lisser) taches.length = 0; }
        if (maintenant() - t >= ms) break;
      }
      return !taches.length;
    };

    /* ---------------------------------------------------------------- à chaque image : quels carreaux, à quelle maille */
    var signature = -1, echelle = 1;                           /* la liste part entière (32 Ko au plus) : un morceau obligerait un iPhone à attendre sa carte graphique */
    E.choisir = function (cam, plans) {
      if (!E.pret) return;
      var k, c, d, l, n = 0, dx, dy, dz, s = 7, q, tot, r, essai, dm = 1e9;
      for (essai = 0, echelle = 1; essai < 5; essai++) {
        tot = 0; s = 7;
        for (k = 0; k < car.length; k++) {
          c = car[k]; c.pas = -1; if (!c.nu[0]) continue;
          for (q = 0, r = 22.8 + c.dy; q < 5; q++) if (plans[q * 4] * c.x + plans[q * 4 + 1] * c.y + plans[q * 4 + 2] * c.z + plans[q * 4 + 3] < -r) break;
          if (q < 5) continue;
          dx = c.x - cam.x; dy = c.y - cam.y; dz = c.z - cam.z; d = (sqrt(dx * dx + dy * dy + dz * dz) - 20) * echelle;
          if (d < dm) { dm = d; E.fx = c.fx; E.fz = c.fz; }
          l = d < Q.pas1 ? 0 : d < Q.pas2 ? 1 : d < Q.pas3 ? 2 : 3; if (c.plat && l < 3 && d > 24) l++;
          c.pas = l; c.pres = d < U.uPortee.value.y * echelle; tot += c.nu[l]; s = (s * 31 + k * 8 + l * 2 + (c.pres ? 1 : 0)) | 0;
        }
        if (tot <= capacite) break;
        echelle *= 1.4;
      }
      if (s === signature) return;
      signature = s; r = idx.array;
      /* d’abord les carreaux proches, les seuls où l’on voit à travers l’eau : le premier passage s’arrête après eux */
      for (q = 0, tot = 0; q < 2; q++) { for (k = 0; k < car.length; k++) { c = car[k]; if (c.pas < 0 || c.pres !== !q || n + c.nu[c.pas] > capacite) continue; r.set(c.listes[c.pas], n); n += c.nu[c.pas]; } if (!q) tot = n; }
      idx.needsUpdate = true; geo.setDrawRange(0, n); geoA.setDrawRange(0, tot); E.triangles = n / 3; E.proches = tot / 3;
      mesS.visible = n > 0; mesA.visible = tot > 0;
    };
    /* image d’amorce : s’il n’y a pas d’eau en vue, un triangle réduit à un point, pour que la carte graphique ait tout préparé avant le premier gué */
    E.amorcer = function () { if (!E.pret || E.triangles) return; var r = idx.array; r[0] = r[1] = r[2] = 0; idx.needsUpdate = true; geo.setDrawRange(0, 3); geoA.setDrawRange(0, 3); mesA.visible = mesS.visible = true; signature = -1; };
    E._car = function (x, z) { var k = ou[floor((z - Z0) / 32) * nCar + floor((x - X0) / 32)]; return k < 0 ? null : car[k]; };
    E.detruire = function () { taches.length = 0; if (!geo) return; A.scene.remove(mesA, mesS); geo.dispose(); geoA.dispose(); matA.dispose(); matS.dispose(); texT.dispose(); if (reseau) reseau.dispose(); geo = null; E.pret = false; car = []; };
    return E;
  }

  /* ================================================================== 4. les vagues autour du véhicule */
  /*
   * Une surface de l’eau au pas de 12,5 cm, en tore, qui suit le véhicule. Elle dérive avec le courant : une pierre fixe y trace donc d’elle-même son V.
   * La célérité baisse avec la profondeur (√(g·h), au plus 1,5 m/s) et s’annule au sec : les vagues contournent les pierres et meurent sur les plages.
   * Trente pas par seconde, et rien du tout quand l’eau autour est calme.
   */
  function Ondes(A, eau) {
    var THREE = A.THREE, N = A.Q.ondes, M = N - 1, DX = 0.125, S = A.S, F = S.fenetre, X0 = S.x0, Z0 = S.z0, PAS = 1 / 30;
    var h = new Float32Array(N * N), p = new Float32Array(N * N), c2 = new Float32Array(N * N), ec = new Float32Array(N * N), out = new Float32Array(N * N * 4);
    var demis = new Uint16Array(N * N * 4), brut = new Uint32Array(out.buffer), tex = new THREE.DataTexture(demis, N, N, THREE.RGBAFormat, THREE.HalfFloatType); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
    /* les rides partent déjà en nombres courts : converties par la carte graphique d’un iPhone, elles l’arrêtaient trente fois par seconde */
    function envoyer() {
      for (var i = 0, n = demis.length, v, e; i < n; i++) { v = brut[i]; e = (v >>> 23 & 255) - 112; demis[i] = e <= 0 ? 0 : (v >>> 16 & 32768) | (e > 30 ? 31743 : e << 10 | v >>> 13 & 1023); }
      tex.needsUpdate = true; if (A.renderer.initTexture) A.renderer.initTexture(tex);
    }
    var O = { octets: N * N * 8, actif: false, pas: 0 }, U = A.U_eau, reste = 0, calme = 99, rang = 0, i0 = 0, j0 = 0, ox = 0, oz = 0, cx = 0, cz = 0, place = false, cv = { x: 0, z: 0 }, cour = { x: 0, z: 0 };
    var pierres = [], nP = 0, tP = 0, dedansEau = false, haute = new Float32Array(N);
    U.uOndes.value = tex; U.uOndesO.value.z = 1 / N; U.uOndesC.value.z = 1 / (N * DX * 0.5);

    /* une rangée de fond : profondeur → célérité */
    function sonder(j) {
      var w = (j + oz) * DX, gz = w / 4, b = floor(gz), Y = eau.Y, n4 = eau.n4, k, i, x, gx, a, y, d, q = (j & M) * N, fj, fi, H = F.H, ok = b >= 0 && b < n4 - 1, r, dx, dz, haut;
      gz -= b; fj = Math.round(j + oz);
      for (i = i0; i < i0 + N; i++) {
        k = q + (i & M); x = (i + ox) * DX; gx = x / 4; a = floor(gx);
        if (!ok || a < 0 || a > n4 - 2) { c2[k] = 0; continue; }
        gx -= a; a += b * n4; y = (Y[a] * (1 - gx) + Y[a + 1] * gx) * (1 - gz) + (Y[a + n4] * (1 - gx) + Y[a + n4 + 1] * gx) * gz;
        fi = Math.round(i + ox); d = y > SEC ? y - H[((fj & 511) << 9) | (fi & 511)] : -1;
        for (r = 0; r < nP && d > 0; r++) { dx = x + X0 - pierres[r * 4]; dz = w + Z0 - pierres[r * 4 + 1]; if (dx * dx + dz * dz < pierres[r * 4 + 2] && pierres[r * 4 + 3] > y - 0.03) d = -1; }
        if (d < 0.015) { c2[k] = 0; h[k] = p[k] = 0; } else { haut = 9.81 * d; if (haut > 2.2) haut = 2.2; c2[k] = haut * PAS * PAS / (DX * DX); }
      }
    }
    /* les roches posées dans l’eau, relues deux fois par seconde */
    function relirePierres(x, z) {
      var ci, cj, l, k, o, R = N * DX * 0.5 + 1, a = floor((x - R - X0) / 32), b = floor((x + R - X0) / 32), c = floor((z - R - Z0) / 32), d = floor((z + R - Z0) / 32);
      nP = 0;
      for (cj = c; cj <= d; cj++) for (ci = a; ci <= b; ci++) {
        l = S.rochesDe ? S.rochesDe(ci, cj) : null; if (!l) continue;
        for (k = 0; k < l.length && nP < 48; k++) { o = l[k]; if (abs(o.x - x) > R || abs(o.z - z) > R || o._r < 0.10) continue; pierres[nP * 4] = o.x; pierres[nP * 4 + 1] = o.z; pierres[nP * 4 + 2] = o._r * o._r * 0.42; pierres[nP * 4 + 3] = o._haut; nP++; }
      }
    }
    /* pousser l’eau : une bosse devant, un creux derrière ; ecume : ce que cela blanchit ; lim : la hauteur (m) que cette vitesse ne peut dépasser */
    O.pousser = function (x, z, dx, dz, force, rayon, ecume, lim) {
      if (!place) return;
      var gx = (x - X0) / DX - ox, gz = (z - Z0) / DX - oz, r = rayon / DX, i, j, k, a, b, d, w, R2 = 1 / (r * r), e = Math.ceil(r * 1.9);
      if (gx < i0 + e || gz < j0 + e || gx > i0 + N - 1 - e || gz > j0 + N - 1 - e) return;
      if (lim) { k = (Math.round(gz + dz * r * 0.6) & M) * N + (Math.round(gx + dx * r * 0.6) & M); force *= max(0, 1 - abs(h[k]) / lim); }                /* on retient toute la poussée, bosse et creux : rien ne se perd, rien ne se gagne */
      for (j = Math.ceil(gz - e); j <= gz + e; j++) for (i = Math.ceil(gx - e); i <= gx + e; i++) {
        a = i - gx; b = j - gz; d = (a * a + b * b) * R2; if (d > 3.4) continue; k = (j & M) * N + (i & M); if (!c2[k]) continue;
        w = exp(-1.4 * d); if (h[k] < 0.20 && h[k] > -0.20) h[k] += force * w * (a * dx + b * dz) / r; if (h[k] > 0.20) h[k] = 0.20; else if (h[k] < -0.20) h[k] = -0.20; ec[k] = min(1.1, ec[k] + ecume * w * (0.25 + 1.5 * al()));
      }
      calme = 0;
    };
    /* une goutte, une motte : un rond */
    O.goutte = function (x, z, a) {
      if (!place) return;
      var i = Math.round((x - X0) / DX - ox), j = Math.round((z - Z0) / DX - oz), k; if (i <= i0 + 1 || j <= j0 + 1 || i >= i0 + N - 2 || j >= j0 + N - 2) return;
      k = (j & M) * N + (i & M); if (!c2[k]) return; h[k] -= a; h[(j & M) * N + ((i + 1) & M)] -= a * 0.5; h[((j + 1) & M) * N + (i & M)] -= a * 0.5; ec[k] = min(1, ec[k] + a * 5); calme = min(calme, 2);
    };
    function vider(i, j, colonne) { var k, q; for (q = 0; q < N; q++) { k = colonne ? q * N + (i & M) : (j & M) * N + q; h[k] = p[k] = ec[k] = c2[k] = 0; } }
    function pas() {
      var i, j, q, u, d, l, r, k, a, b, v, e, o, kx = 0.5 / DX, kl = 0.25 / (DX * DX), l2, r2, u2, d2, i1 = i0 + N, j1 = j0 + N, amorti = 0.988, seuil = 0, w, g, f, vieux;
      haute.fill(0);
      for (j = j0; j < j1; j++) {
        q = (j & M) * N; u = ((j - 1) & M) * N; d = ((j + 1) & M) * N;
        if (j === j0 || j === j1 - 1) { for (i = 0; i < N; i++) p[q + i] = h[q + i] = 0; continue; }
        for (i = i0 + 1, g = 0; i < i1 - 1; i++) {
          a = i & M; k = q + a; b = c2[k]; vieux = p[k]; if (b === 0) { haute[a] = g = vieux; continue; }
          l = q + ((i - 1) & M); r = q + ((i + 1) & M); v = h[k];
          /* au bord du sec, la vague se réfléchit : le voisin à sec vaut le point lui-même */
          e = (c2[l] ? h[l] : v) + (c2[r] ? h[r] : v) + (c2[u + a] ? h[u + a] : v) + (c2[d + a] ? h[d + a] : v) - 4 * v;
          /* l’eau use les rides courtes bien plus vite que les longues : à 50 cm de crête à crête, une demi-seconde ; à deux mètres, sept. Il faut l’image d’avant, dont la rangée
             du dessus et le voisin de gauche viennent d’être récrits : « haute » et « g » les ont gardés */
          f = (c2[l] ? g : vieux) + (c2[r] ? p[r] : vieux) + (c2[u + a] ? haute[a] : vieux) + (c2[d + a] ? p[d + a] : vieux) - 4 * vieux;
          p[k] = v + (v - vieux) * amorti + b * e + 0.06 * (e - f); haute[a] = g = vieux;
        }
      }
      o = h; h = p; p = o;
      for (j = j0 + 1; j < j1 - 1; j++) {
        q = (j & M) * N; u = ((j - 1) & M) * N; d = ((j + 1) & M) * N; u2 = ((j - 2) & M) * N; d2 = ((j + 2) & M) * N;
        for (i = i0 + 1; i < i1 - 1; i++) {
          a = i & M; k = q + a; o = k << 2; b = c2[k];
          if (b === 0) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; ec[k] = 0; continue; }
          l = q + ((i - 1) & M); r = q + ((i + 1) & M); v = h[k];
          out[o] = ((c2[r] ? h[r] : v) - (c2[l] ? h[l] : v)) * kx; out[o + 1] = ((c2[d + a] ? h[d + a] : v) - (c2[u + a] ? h[u + a] : v)) * kx;
          /* la courbure, prise de deux en deux (le damier du calcul n’y paraît pas) : elle serre ou écarte la lumière sur le lit */
          l2 = q + ((i - 2) & M); r2 = q + ((i + 2) & M); out[o + 3] = ((c2[l2] ? h[l2] : v) + (c2[r2] ? h[r2] : v) + (c2[u2 + a] ? h[u2 + a] : v) + (c2[d2 + a] ? h[d2 + a] : v) - 4 * v) * kl;
          w = abs(v); if (w > seuil) seuil = w;
          e = ec[k]; if (e > 0.002) { e *= 0.976; e += ((ec[l] + ec[r] + ec[u + a] + ec[d + a]) * 0.25 - e) * 0.05; } else e = 0; ec[k] = e; out[o + 2] = e;
        }
      }
      return seuil;
    }
    O.maj = function (dt, x, z, mouille) {
      if (!eau.pret) return;
      var gx, gz, a, b, k, y = eau.altitude(x, z), n, s;
      calme += dt; dedansEau = y > SEC;
      if (!dedansEau || !F.pret(x, z)) { U.uOndesO.value.w = 0; place = false; O.actif = false; return; }
      if (!place || abs(x - cx) + abs(z - cz) > 12) {                         /* on arrive au bord de l’eau, ou d’un autre endroit */
        ox = oz = 0; i0 = Math.round((x - X0) / DX) - (N >> 1); j0 = Math.round((z - Z0) / DX) - (N >> 1); h.fill(0); p.fill(0); ec.fill(0); out.fill(0); place = true; tP = 0; relirePierres(x, z); for (k = 0; k < N; k++) sonder(j0 + k); envoyer(); calme = 99;
      }
      cx = x; cz = z; S.courant(x, z, cour); cv.x += (cour.x - cv.x) * min(1, dt * 2); cv.z += (cour.z - cv.z) * min(1, dt * 2);
      tP += dt; if (tP > 0.5) { tP = 0; relirePierres(x, z); }
      reste += min(dt, 0.1); n = 0;
      while (reste >= PAS && n < 2) {
        reste -= PAS; n++;
        ox += cv.x * PAS / DX; oz += cv.z * PAS / DX;
        gx = (x - X0) / DX - ox; gz = (z - Z0) / DX - oz; a = Math.round(gx) - (N >> 1); b = Math.round(gz) - (N >> 1);
        while (i0 < a) { vider(i0, 0, true); i0++; } while (i0 > a) { i0--; vider(i0, 0, true); }
        while (j0 < b) { vider(0, j0, false); j0++; } while (j0 > b) { j0--; vider(0, j0, false); }
        for (k = 0; k < 12; k++) { rang = (rang + 1) % N; sonder(j0 + rang); }
        /* le courant contre les pierres */
        s = sqrt(cv.x * cv.x + cv.z * cv.z);
        if (s > 0.25) for (k = 0; k < nP; k++) if (pierres[k * 4 + 3] > y - 0.10 && pierres[k * 4 + 3] < y + 3) { a = sqrt(pierres[k * 4 + 2]); O.pousser(pierres[k * 4] - cv.x / s * a, pierres[k * 4 + 1] - cv.z / s * a, -cv.x / s, -cv.z / s, 0.010 * s * s, max(0.16, a * 0.7), 0.05 * s); }
        if (calme < 7) { O.pas++; pas(); }
      }
      if (reste > PAS) reste = 0;
      O.actif = calme < 7;
      if (n && O.actif) envoyer();
      a = floor(ox / N) * N; b = floor(oz / N) * N; U.uOndesO.value.x = ox - a; U.uOndesO.value.y = oz - b; U.uOndesO.value.w = O.actif ? 1 : 0; U.uOndesC.value.x = x - X0; U.uOndesC.value.y = z - Z0;
    };
    O.detruire = function () { tex.dispose(); };
    O._h = function () { return h; };
    return O;
  }

  /* ================================================================== 5. la planche d’images de ce qui vole, calculée au chargement */
  /*
   * 4 × 2 cases. Rouge et vert : relief apparent (normale), bleu : épaisseur traversée, alpha : détourage ; pour les gouttes et les éclats, alpha est une hauteur que l’âge ronge.
   *   0 1  volutes de poussière      2  gerbe de gouttes      3  fumée, vapeur, bruine      4 5  éclats de vase      6  caillou, motte / feuille, aiguilles      7  goutte, paquet de boue / gouttes, étincelle
   */
  var PLANCHE_F = [
    'uniform vec2 uCases; varying vec2 vUv;',
    'float h1( vec3 p ) { p = fract( p * vec3( 0.1031, 0.11369, 0.13787 ) ); p += dot( p, p.yzx + 19.19 ); return fract( ( p.x + p.y ) * p.z ); }',
    'float bruit( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );',
    '  return mix( mix( mix( h1( i ), h1( i + vec3( 1, 0, 0 ) ), f.x ), mix( h1( i + vec3( 0, 1, 0 ) ), h1( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( h1( i + vec3( 0, 0, 1 ) ), h1( i + vec3( 1, 0, 1 ) ), f.x ), mix( h1( i + vec3( 0, 1, 1 ) ), h1( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }',
    'float fb( vec3 p, int n ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 5; i ++ ) { if ( i >= n ) break; s += a * bruit( p ); p = p * 2.03 + vec3( 17.1, 9.2, 3.7 ); a *= 0.5; } return s; }',
    'vec3 vor( vec2 p ) { vec2 n = floor( p ), f = fract( p ); float a = 9.0, b = 9.0, id = 0.0; for ( int j = -1; j <= 1; j ++ ) for ( int i = -1; i <= 1; i ++ ) { vec2 g = vec2( float( i ), float( j ) ); vec3 q = vec3( n + g, 3.1 ); vec2 o = vec2( h1( q ), h1( q + 7.7 ) ); float d = length( g + o - f ); if ( d < a ) { b = a; a = d; id = h1( q + 3.3 ); } else if ( d < b ) b = d; } return vec3( a, b, id ); }',
    /* densité d’une volute : une boule rongée par un bruit replié sur lui-même */
    'float dens( vec3 p, float g, float mou ) { vec3 q = p * mix( vec3( 1.25, 2.05, 1.75 ), vec3( 1.75 ), mou ) + g * 11.3; q += 0.55 * ( vec3( bruit( q * 1.3 + 4.1 ), bruit( q * 1.3 + 9.7 ), bruit( q * 1.3 + 1.9 ) ) - 0.5 );',
    '  float n = fb( q * 1.45, 5 ) - 0.48, r = length( p * vec3( 1.0, 1.12, 1.15 ) ); return clamp( ( 0.60 - r ) * mix( 1.75, 1.25, mou ) + n * mix( 3.0, 1.9, mou ), 0.0, 1.0 ) * ( 1.0 - smoothstep( 0.70, 0.98, r ) ); }',
    'vec4 volute( vec2 u, float g, float mou ) {',
    '  float tau = 0.0, w; vec3 nn = vec3( 0.0 ); const float D = 0.075;',
    '  for ( int i = 0; i < 26; i ++ ) { vec3 p = vec3( u, 0.95 - float( i ) * D ); float d = dens( p, g, mou ); if ( d <= 0.002 ) continue; w = exp( - tau * 2.4 ) * d;',
    '    vec3 e = vec3( 0.11, 0.0, 0.0 ); nn += w * ( vec3( dens( p - e.xyy, g, mou ) - dens( p + e.xyy, g, mou ), dens( p - e.yxy, g, mou ) - dens( p + e.yxy, g, mou ), dens( p - e.yyx, g, mou ) - dens( p + e.yyx, g, mou ) ) + p * 0.35 ); tau += d * D * mix( 4.2, 2.6, mou ); }',
    '  nn = normalize( nn + vec3( 0.0, 0.0, 1e-3 ) ); return vec4( nn.xy * 0.5 + 0.5, 1.0 - exp( - tau * 0.55 ), 1.0 - exp( - tau * 1.15 ) );',
    '}',
    /* gouttes rondes, une par case au plus ; seuil : la part des cases qui restent vides */
    'float perles( vec2 p, float seuil ) { vec3 v = vor( p ); float r = 0.11 + 0.23 * fract( v.z * 7.31 ); return step( seuil, v.z ) * ( 1.0 - smoothstep( r * 0.45, r, v.x ) ) * ( 0.60 + 0.40 * fract( v.z * 13.7 ) ); }',
    /* gerbe : rien que des gouttes rondes, serrées au milieu. Un bruit en serre et en éclaircit la foule ; il ne tord pas les gouttes, qui feraient des griffures */
    'float ger( vec2 u ) { float r = length( u * vec2( 1.0, 0.92 ) ), b = 0.34 * ( bruit( vec3( u * 3.1, 1.0 ) ) - 0.5 ) + mix( 0.12, 0.98, smoothstep( 0.10, 1.0, r ) );',
    '  return max( max( perles( u * 6.5, b + 0.26 ), perles( u * 11.0 + 3.0, b + 0.06 ) * 0.93 ), perles( u * 18.0 + 9.0, b - 0.06 ) * 0.86 ) * ( 1.0 - smoothstep( 0.92, 1.0, r ) ); }',
    /* éclats de vase : une gerbe qui s’ouvre dans le sens où elle vole (v), faite de paquets bosselés de toutes tailles, dont certains tiennent encore par un fil */
    'float ecl( vec2 u, float g ) {',
    '  float y = u.y * 0.5 + 0.5, q = abs( u.x - 0.66 * y * ( bruit( vec3( u.y * 1.5, g, 9.1 ) ) - 0.5 ) ) / ( mix( 0.20, 0.74, y ) * ( 0.65 + 0.70 * bruit( vec3( u.y * 2.3, g, 1.7 ) ) ) );',
    '  float r = max( abs( u.x ), abs( u.y ) ), v = mix( 0.24, 1.04, smoothstep( 0.0, 1.2, q ) ) + 0.24 * smoothstep( 0.55, 1.0, abs( u.y ) ) + 0.66 * ( bruit( vec3( u * vec2( 3.1, 2.2 ), g ) ) - 0.5 ), a = 0.0, n = 3.4; vec2 w = u + 0.10 * ( vec2( bruit( vec3( u * 4.0, g + 2.0 ) ), bruit( vec3( u * 4.0, g + 6.0 ) ) ) - 0.5 );',
    '  for ( int i = 0; i < 4; i ++ ) { float k = float( i ); vec2 p = w * n + g * 3.1 + k * 5.7; vec3 c = vor( p ); float ra = 0.17 + 0.30 * fract( c.z * 7.31 ), d = ( c.x + 0.34 * ra * ( bruit( vec3( p * 3.1, g + k ) ) - 0.5 ) * 2.0 ) / ra;',
    '    a = max( a, step( v + 0.20 - 0.13 * k, c.z ) * ( 1.0 - d * d ) ); if ( i == 1 ) a = max( a, 0.42 * step( v + 0.05, fract( c.z * 3.7 ) ) * ( 1.0 - smoothstep( 0.02, 0.10, c.y - c.x ) ) ); n *= 1.75; }',
    '  return a * ( 1.0 - smoothstep( 0.90, 1.0, r ) ); }',
    /* solide : un relief de boule cabossée */
    'vec4 solide( vec2 u, float g, float bosse, vec2 al ) { u /= al; float an = atan( u.y, u.x ), r = length( u ) / ( 0.80 + bosse * ( bruit( vec3( cos( an ) * 1.6, sin( an ) * 1.6, g ) ) - 0.5 ) ); float z = sqrt( max( 0.0, 1.0 - r * r ) );',
    '  vec3 n = vec3( u, z ) + bosse * 1.3 * ( vec3( bruit( vec3( u * 3.2, g ) ), bruit( vec3( u * 3.2, g + 4.0 ) ), 0.5 ) - 0.5 ); n = normalize( n ); return vec4( n.xy * 0.5 + 0.5, 0.45 + 0.55 * z * ( 0.6 + 0.8 * fb( vec3( u * 5.0, g ), 3 ) ), 1.0 - smoothstep( 0.90, 1.0, r ) ); }',
    'void main() {',
    '  vec2 c = vUv * uCases; vec2 k = floor( c ), u = fract( c ) * 2.0 - 1.0; float n = k.x + k.y * uCases.x; vec4 r;',
    '  u *= 1.03;',
    '  if ( n < 1.5 ) r = volute( u, n + 1.0, 0.0 );',
    '  else if ( n < 2.5 ) { float f = ger( u ), e = 0.018; r = vec4( clamp( vec2( ger( u - vec2( e, 0.0 ) ) - ger( u + vec2( e, 0.0 ) ), ger( u - vec2( 0.0, e ) ) - ger( u + vec2( 0.0, e ) ) ) * 1.1, -0.9, 0.9 ) * 0.5 + 0.5, f, f ); }',
    '  else if ( n < 3.5 ) r = volute( u, 7.0, 1.0 );',
    '  else if ( n < 5.5 ) { float g = n * 2.3, f = ecl( u, g ), e = 0.012; r = vec4( clamp( vec2( ecl( u - vec2( e, 0.0 ), g ) - ecl( u + vec2( e, 0.0 ), g ), ecl( u - vec2( 0.0, e ), g ) - ecl( u + vec2( 0.0, e ), g ) ) * 1.3, -0.9, 0.9 ) * 0.5 + 0.5, f, f ); }',
    '  else { vec2 d = floor( ( u * 0.5 + 0.5 ) * 2.0 ), w = ( fract( clamp( u * 0.5 + 0.5, 0.0, 0.9999 ) * 2.0 ) * 2.0 - 1.0 ) * 1.06; float q = d.x + 2.0 * d.y;',
    '    if ( n < 6.5 ) {',
    '      if ( q < 0.5 ) r = solide( w, 3.0, 0.42, vec2( 0.98, 0.80 ) );',
    '      else if ( q < 1.5 ) r = solide( w, 9.0, 0.85, vec2( 0.96, 0.90 ) );',
    '      else if ( q < 2.5 ) { float y = w.y, l = 0.52 * sqrt( max( 0.0, 1.0 - y * y ) ) * ( 1.0 - 0.25 * y ) + 0.05 * sin( y * 30.0 ) * step( abs( y ), 0.9 ), x = w.x - 0.10 * y * y; r = vec4( 0.5 + 0.35 * sign( x ) * min( 1.0, abs( x ) * 4.0 ), 0.5, 0.35 + 0.3 * ( 1.0 - smoothstep( 0.0, 0.05, abs( x ) ) ), ( 1.0 - smoothstep( l - 0.05, l, abs( x ) ) ) * step( abs( y ), 0.97 ) ); }',
    '      else { float y = w.y * 0.5 + 0.5, a = 0.0; for ( int i = 0; i < 6; i ++ ) { float k = float( i ), e = ( k - 2.5 ) * 0.30 + 0.12 * sin( k * 5.1 ), c = 0.10 * sin( k * 2.7 + 1.0 ); a = max( a, ( 1.0 - smoothstep( 0.040, 0.085, abs( w.x - e * y - c * y * y ) ) ) * ( 1.0 - smoothstep( 0.86 - 0.22 * fract( k * 0.37 ), 1.02 - 0.22 * fract( k * 0.37 ), y ) ) ); } r = vec4( 0.5 + 0.2 * w.x, 0.5, 0.6, a * smoothstep( 0.0, 0.03, y ) ); }',
    '    } else {',
    '      if ( q < 0.5 ) { float l = length( w ), z = sqrt( max( 0.0, 1.0 - l * l ) ); r = vec4( w * min( 1.0, 0.98 / max( l, 0.98 ) ) * 0.5 + 0.5, z, 1.0 - smoothstep( 0.80, 0.98, l ) ); }',
    '      else if ( q < 1.5 ) r = solide( w, 21.0, 1.25, vec2( 0.80, 0.98 ) );',
    '      else if ( q < 2.5 ) { vec3 v = vor( w * 2.7 + 4.0 ); float a = 1.0 - smoothstep( 0.14, 0.30, v.x / ( 0.35 + v.z ) ); r = vec4( 0.5, 0.5, a, a * ( 1.0 - smoothstep( 0.72, 1.0, length( w ) ) ) ); }',
    '      else { float l = length( w ); r = vec4( 0.5, 0.5, 1.0, exp( - l * l * 7.0 ) * ( 1.0 - smoothstep( 0.8, 1.0, l ) ) ); }',
    '    } }',
    '  gl_FragColor = r;',
    '}'
  ].join('\n');
  function cuirePlanche(A) {
    var THREE = A.THREE, T = A.Q.planche, r = A.renderer, c = new THREE.WebGLRenderTarget(T * 4, T * 2, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, stencilBuffer: false });
    var m = new THREE.ShaderMaterial({ uniforms: { uCases: { value: new THREE.Vector2(4, 2) } }, vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: PLANCHE_F, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    var g = new THREE.BufferGeometry(), q, sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), rt = r.getRenderTarget(), ac = r.autoClear, so = r.shadowMap.autoUpdate, xr = r.xr && r.xr.enabled;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); q = new THREE.Mesh(g, m); q.frustumCulled = false; sc.add(q);
    r.shadowMap.autoUpdate = false; if (r.xr) r.xr.enabled = false; r.setRenderTarget(c); r.render(sc, cam); r.setRenderTarget(rt); r.autoClear = ac; r.shadowMap.autoUpdate = so; if (r.xr) r.xr.enabled = xr;
    g.dispose(); m.dispose(); c.texture.anisotropy = 1; return c;
  }

  /* ================================================================== 6. la réserve de grains */
  var DV = 8;                                                                 /* véhicules suivis à la fois */
  var GRAIN_V = [
    'attribute vec4 iP; attribute vec4 iV; attribute vec4 iC; attribute vec4 iE; attribute vec4 iS;',
    'uniform vec3 uLumDir; uniform vec3 uLumCoul; uniform vec3 uCielE; uniform vec3 uSolE; uniform float uPixel; uniform float uNuit;', PHARES,
    'varying vec4 vUvD; varying vec4 vCol; varying vec4 vG; varying vec3 vSun; varying vec3 vAmb; varying vec3 vLs; varying vec2 vPh; varying vec3 vBt; varying vec3 vBc; varying vec2 vY; varying vec4 vM;', 'uniform vec4 uFenO; uniform vec4 uFenC;',
    'float hg( float c, float g ) { return ( 1.0 - g * g ) / pow( 1.0 + g * g - 2.0 * g * c, 1.5 ) * 0.0795775; }',
    'void main() {',
    '  vec3 rel = iP.xyz - cameraPosition; float dist = max( length( rel ), 0.01 ); vec3 vue = rel / dist;',
    '  vec3 dr = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] ), ha = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );',
    /* étiré selon sa vitesse (gouttes, nappes, étincelles) ou tourné sur lui-même */
    '  vec2 e = vec2( dot( iV.xyz, dr ), dot( iV.xyz, ha ) ); float l = length( e ), etire = step( 0.5, iS.w ); vec2 ax = l > 1e-4 ? e / l : vec2( 0.0, 1.0 ); float an = iV.w; vec2 ay = mix( vec2( - sin( an ), cos( an ) ), ax, etire ); ax = vec2( ay.y, - ay.x );',
    /* jamais plus fin qu’un pixel : ce qui serait trop petit pâlit au lieu de clignoter */
    '  float feu = step( 2.5, iE.z ) * step( iE.z, 3.5 ), ry = max( iP.w, dist * uPixel * ( 0.75 + 0.85 * feu ) ), fin = iP.w / ry;',
    '  float lo = ry + 0.5 * l * etire; vec2 co = position.xy; co.x *= iS.y;',
    '  vec3 X = dr * ax.x + ha * ax.y, Y = dr * ay.x + ha * ay.y; vec3 p = rel + X * co.x * ry + Y * co.y * lo;',
    '  gl_Position = projectionMatrix * viewMatrix * vec4( p + cameraPosition, 1.0 );',
    /* case de la planche (iE.x), quart de case (iE.y) */
    '  vec2 c = vec2( mod( iE.x, 4.0 ), floor( iE.x / 4.0 ) ), u = position.xy * 0.5 + 0.5; u.x = mix( u.x, 1.0 - u.x, step( 0.5, iS.z ) );',
    '  float t = 1.0; if ( iE.y > -0.5 ) { u = ( u * 0.94 + 0.03 + vec2( mod( iE.y, 2.0 ), floor( iE.y / 2.0 ) ) ) * 0.5; } else u = u * 0.97 + 0.015;',
    '  float ro = iS.z * 17.0; vUvD = vec4( ( c + u ) / vec2( 4.0, 2.0 ), ( vec2( 1.0 - mod( iE.x, 2.0 ), 0.0 ) + mat2( cos( ro ), sin( ro ), - sin( ro ), cos( ro ) ) * position.xy * 0.31 + 0.5 ) / vec2( 4.0, 2.0 ) );',
    '  vCol = iC; vCol.a *= iE.z < 0.5 ? smoothstep( 0.35, 2.0, dist - iP.w * 0.3 ) : smoothstep( 0.35, 1.3, dist ) * mix( fin * mix( fin, 1.0, etire ), 1.0, feu );',
    /* une goutte étirée par le temps de pose s’efface d’autant ; une motte de boue s’y brouille aussi : nette, elle ferait un bâtonnet */
    '  float file = etire * ( 1.0 - ry / lo ); if ( iE.x > 6.5 && iE.z > 0.5 && iE.z < 2.5 ) vCol.a *= sqrt( 1.0 - file );',
    /* boue : la vase d’une mare, qui garde sa couleur (iC.r positif) ; GRAIN_F la reconnaît à ses deux dixièmes de plus */
    '  float boue = iC.r > 0.0 && iE.w > 0.0 && iE.z > 1.5 ? 1.0 : 0.0; vG = vec4( iE.z + 0.2 * boue, iE.w, iS.x, iE.z < 0.5 ? 0.6 + 7.0 * iE.w : 2.2 * file * step( 1.5, iE.z ) * step( iE.z, 2.5 ) );',
    '  vY = vec2( iP.y + ( X.y * co.x * ry + Y.y * co.y * lo ) - iS.x, max( 0.05, min( 0.20, iP.w * 0.30 ) ) );',
    /* la poussière touche le vrai sol : vM, où lire sa hauteur dans la fenêtre fine (en points de 12,5 cm), le sol sous le grain, et si la fenêtre y est */
    '  vM = vec4( 0.0 ); if ( iE.z < 0.5 ) { vec2 g = ( p.xz + ( cameraPosition.xz - uFenO.xy ) ) / uFenO.z, w = min( g - uFenC.xy, uFenC.zw - g ); vM = vec4( g, iS.x, smoothstep( 2.0, 26.0, min( w.x, w.y ) ) ); }',
    '  vCol.rgb = abs( iC.rgb );',
    '#ifdef TERRAIN',
    /* même jour et même terre que le terrain : soleil entre les arbres, ouverture du ciel, teinte du sol d’où le grain est parti (relue dans la photo) */
    '  vec3 pc = vec3( iP.x - uCarre.x, iP.y, iP.z - uCarre.y ); vec2 jo = qJour( pc ), uv = pc.xz * uRelU.w; float om = jo.x, ouvert = mix( 1.0, jo.y, 0.8 );',
    '#ifdef Q_FIXE',
    '  float pr = qPres( pc.xz ); if ( pr > 0.0 && om > 0.0 ) { vec3 o = ( uFixeM * vec4( p, 1.0 ) ).xyz; vec2 e2 = abs( o.xy - 0.5 ); if ( max( e2.x, e2.y ) < 0.497 && o.z < 1.0 ) om *= mix( 1.0, textureLod( uFixe, vec3( o.xy, o.z - uFixeP.y ), 0.0 ), pr ); }',
    '#endif',
    '  float ocre = 0.0; vec3 tt = vec3( 1.09, 1.0, 0.84 ); if ( iC.r < 0.0 ) {',
    '    vec4 so = textureLod( uSolT, uv, 0.0 ); vec3 te = mix( qCourbe( qRvb( textureLod( uPhoto, uv, 1.0 ).r, textureLod( uTeinte, uv, 0.0 ).rg ) ), qCourbe( qRvb( so.r, so.gb ) ), 0.5 );',
    /* l’herbe de la photo ne vole pas : on n’en garde que la clarté et la terre qui est dessous */
    '    const vec3 W = vec3( 0.2126, 0.7152, 0.0722 ); float lt = dot( te, W ) + 1e-4, lc = dot( vCol.rgb, W ), vert = smoothstep( 0.0, 0.10, ( 2.0 * te.g - te.r - te.b ) / ( 3.0 * lt ) ); te.g = min( te.g, dot( te.rb, vec2( 0.62, 0.41 ) ) );',
    /* un sol pâle donne une poussière presque blanche ; un sol d’ocre garde sa chaleur jusque dans le nuage : ses poudres les plus fines sont les plus rouges */
    '    tt = mix( tt, te / dot( te, W ), 0.75 ); ocre = smoothstep( 0.27, 0.42, 1.0 - te.b / max( te.r, 1e-3 ) ); vec3 c2 = iE.z < 0.5 ? mix( te * 0.70 + tt * 0.245, te * ( 0.35 + 0.65 * te / lt ), ocre ) : te;',
    '    c2 *= ( iE.z < 0.5 ? mix( mix( lc, lt * 0.70 + 0.25, 0.5 * ( 1.0 - vert ) ), lt * 0.80 + 0.10, 0.8 * ocre ) : mix( lc, lt * 0.8, 0.15 * ( 1.0 - vert ) ) ) / dot( c2, W ); vCol.rgb = mix( vCol.rgb, c2, iE.z < 0.5 ? 0.8 - 0.2 * vert + 0.16 * ocre : 0.55 );',
    '  }',
    /* la terre en suspension est plus pâle et moins colorée que la terre au sol */
    '  if ( iC.r < 0.0 && iE.z < 0.5 ) vCol.rgb = mix( dot( vCol.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) * tt, vCol.rgb, 0.62 + 0.36 * ocre );',
    '#else',
    '  float om = mOmbreRelief( iP.xyz ) * mOmbreNuages( iP.xyz ), ouvert = 1.0;',
    '#endif',
    '  vSun = uLumCoul * om; vLs = vec3( dot( uLumDir, X ), dot( uLumDir, Y ), - dot( uLumDir, vue ) ); if ( iS.z > 0.5 ) vLs.x = - vLs.x;',
    /* la poussière renvoie surtout vers l’avant (contre-jour), mais un nuage épais renvoie aussi vers le soleil : dans le dos, il est plus clair que le sol */
    '  float cs = dot( vue, uLumDir ); vPh = vec2( 0.55 * hg( cs, 0.70 ) + 0.45 * hg( cs, 0.15 ) + 0.30 * hg( cs, - 0.40 ), hg( cs, 0.82 ) );',
    /* au couchant et sous la pluie, le sol ne renvoie presque rien : les gouttes de vase y viraient au noir, comme de la suie. Elles reçoivent au moins autant de jour que la mare d’où elles sortent */
    '  vAmb = eCiel( mix( uCielE * 0.62 + uSolE * 0.38, uCielE * 0.36 + uSolE * 0.84, step( 1.5, iE.z ) * ( 1.0 - feu ) ) + boue * max( 0.0, dot( uCielE * 0.70 - uSolE * 0.84, vec3( 0.2126, 0.7152, 0.0722 ) ) ), dist ) * ouvert; { float oe = eOeil( vSun * max( uLumDir.y, 0.22 ) + vAmb, dist ); vSun *= oe; vAmb *= oe * RECIPROCAL_PI; } if ( iE.z > 0.5 && iE.z < 1.5 ) { float nu = 1.0 - 0.62 * uNuit; vSun *= nu; vAmb *= nu; }',
    /* la nuit, la poussière que les phares n’éclairent pas est un voile noir : derrière la machine, elle cacherait la piste éclairée ; on la laisse deviner */
    '  float noir = 0.70 * uNuit; if ( uPhare.w > 0.0 ) { vec3 q = rel - uPhare.xyz; float d = length( q ), ph = phares( q, d ); vAmb += vec3( 1.0, 0.95, 0.86 ) * ph * ( 0.05 + hg( - dot( q / max( d, 0.01 ), vue ), 0.35 ) ); noir *= 1.0 - smoothstep( 0.0, 0.8, ph ); } if ( iE.z < 0.5 ) vCol.a *= 1.0 - noir;',
    '  vBt = mTraverse( rel, cameraPosition.y ); vBc = mCielDe( vue ) * ( 1.0 - vBt );',
    /* le voile bas : la poussière où baigne l’œil lui-même, collée au bas de l’image ; iP.w : sa hauteur (part de la demi-image) */
    '  if ( iE.z > 4.5 ) { gl_Position = vec4( position.x, position.y * 0.5 * iP.w - 1.0 + 0.5 * iP.w, - 0.98, 1.0 ); vCol.a = iC.a; vY = vec2( position.y * 0.5 + 0.5, 1.0 ); vCol.a *= 1.0 - 0.70 * uNuit; vBt = vec3( 1.0 ); vBc = vec3( 0.0 ); }',
    '}'
  ].join('\n');
  var GRAIN_F = [
    'uniform sampler2D uPlanche; uniform float uCote; uniform highp sampler2D uFenH; varying highp vec4 vM;',
    'varying vec4 vUvD; varying vec4 vCol; varying vec4 vG; varying vec3 vSun; varying vec3 vAmb; varying vec3 vLs; varying vec2 vPh; varying vec3 vBt; varying vec3 vBc; varying vec2 vY;',
    'void main() {',
    '  vec4 t = texture2D( uPlanche, vUvD.xy, vG.w ); vec3 n; n.xy = t.xy * 2.0 - 1.0; n.z = sqrt( max( 0.0, 1.0 - dot( n.xy, n.xy ) ) );',
    '  float a, df = dot( n, vLs ); vec3 c;',
    '  if ( vG.x < 0.5 || vG.x > 4.5 ) {',
    /* volume : un voile. vG.y : ce que l’âge a déjà rongé ; au contraire d’une boule, il n’a pas de bord */
    '    float dt = texture2D( uPlanche, vUvD.zw ).r, y = vY.x; if ( vM.w > 0.0 && y < 1.2 ) y = mix( y, y + vM.z - texelFetch( uFenH, ivec2( floor( vM.xy + 0.5 ) ) & 511, 0 ).r, vM.w );',
    '    a = vG.x > 4.5 ? vCol.a * ( 1.0 - vY.x ) * ( 1.0 - vY.x * vY.x ) * ( 0.45 + 1.10 * dt ) : smoothstep( vG.y, vG.y + 0.80, t.a * ( 0.50 + 1.00 * dt ) ) * 1.12 * vCol.a * smoothstep( 0.0, vY.y, y ) * ( 0.90 + 0.45 * exp( - 2.2 * max( y, 0.0 ) ) );',
    '    float w = 0.5 + 0.5 * df; c = vCol.rgb * ( vSun * ( RECIPROCAL_PI * mix( 0.50, 0.86, w ) * 0.80 + vPh.x * mix( 0.42, 1.0, exp( - 1.6 * t.z ) ) ) + vAmb * ( 0.92 + 0.22 * n.y ) );',
    '  } else if ( vG.x < 1.5 ) {',
    /* eau en l’air : blanche parce qu’elle est faite de mille gouttes ; très brillante face au soleil. Une goutte assez grosse à l’écran (net) est de verre : creuse au milieu, le ciel en bas */
    '    float px = max( length( dFdx( vUvD.xy ) ), length( dFdy( vUvD.xy ) ) ) * uCote, gros = smoothstep( 0.8, 3.0, px );',
    '    float net = mix( 1.0 - gros, 1.0 - smoothstep( 7.0, 20.0, px ), step( 0.75, vUvD.x ) * step( 0.5, vUvD.y ) ) * smoothstep( 0.30, 0.75, t.a );',
    '    a = mix( smoothstep( vG.y, vG.y + 0.16, t.a ) * ( 0.22 + 0.78 * smoothstep( 0.25, 0.75, t.a ) ), min( 1.0, t.a * 1.5 ) * ( 1.0 - vG.y ), gros ) * vCol.a * smoothstep( - 0.03, 0.05, vY.x ) * ( 1.0 - 0.55 * net * n.z * n.z );',
    '    float br = pow( max( dot( n, normalize( vLs + vec3( 0.0, 0.0, 1.0 ) ) ), 0.0 ), 24.0 ); c = vCol.rgb * ( vSun * ( RECIPROCAL_PI * ( 0.34 + mix( 0.34, - 0.26, net ) * df ) * ( 0.55 + 0.75 * t.a ) + vPh.y * ( 0.35 + 0.9 * t.a ) + br * mix( 0.55, 1.4, net ) ) + vAmb * ( 0.50 + mix( 0.34, - 0.40, net ) * n.y + 0.36 * t.a ) );',
    '  } else if ( vG.x < 2.5 ) {',
    /* vG.y négatif : une feuille, que le soleil traverse */
    '    float fe = step( vG.y, - 0.5 ); a = t.a * vCol.a; c = vCol.rgb * ( vG.y > 0.0 ? 0.60 + 0.45 * t.z : mix( t.z, 1.0, 0.5 * fe ) ) * ( vSun * mix( vG.y > 0.0 ? 0.15 + 0.65 * max( df + 0.25, 0.0 ) : max( df * 0.94 + 0.06, 0.0 ), 0.50 + 0.35 * abs( df ), fe ) + ( vAmb * PI ) * ( 0.80 + 0.35 * n.y ) ) * RECIPROCAL_PI;',
    '    if ( vG.y > 0.0 ) c += vG.y * ( 1.0 - 0.4 * vG.w ) * ( vSun * mix( 0.6, 0.10, smoothstep( 1.0, 6.0, max( length( dFdx( vUvD.xy ) ), length( dFdy( vUvD.xy ) ) ) * uCote ) ) * pow( max( dot( n, normalize( vLs + vec3( 0.0, 0.0, 1.0 ) ) ), 0.0 ), 40.0 ) + vAmb * ( 0.05 + 0.55 * pow( 1.0 - n.z, 3.0 ) ) );',
    '  } else if ( vG.x < 3.5 ) { a = min( 1.0, t.a * 1.3 ) * vCol.a; c = mix( vec3( 1.0, 0.36, 0.07 ), vec3( 1.0, 0.80, 0.46 ), t.a * vCol.a ); }',
    '  else {',                                                                 /* éclats : boue, gravier fin ; opaques, éclairés comme le sol */
    '    a = smoothstep( vG.y, vG.y + 0.14, t.a ) * vCol.a * smoothstep( - 0.03, 0.05, vY.x );',
    /* si menus que leur relief se perd : même face au soleil, chacun garde un côté clair ; sans cela, une volée d’éclats à contre-jour ressemble à un essaim de mouches. Ni bord sombre tout autour : une goutte de boue n’a pas de contour. La vase ne luit que d’un point : le matin, soleil dans le dos, la goutte entière tournait à la crème */
    '    bool va = vG.x > 4.1; c = vCol.rgb * ( 0.99 + 0.18 * t.a ) * ( vSun * ( 0.21 + 0.50 * max( df + 0.30, 0.0 ) ) + ( vAmb * PI ) * ( 0.64 + 0.14 * t.a + 0.42 * n.y ) ) * RECIPROCAL_PI + vAmb * ( 0.015 + 0.16 * pow( 1.0 - n.z, 3.0 ) ) + vSun * ( ( va ? 0.007 : 0.018 ) * pow( max( dot( n, normalize( vLs + vec3( 0.0, 0.0, 1.0 ) ) ), 0.0 ), va ? 110.0 : 26.0 ) );',
    '  }',
    '  bool feu = vG.x > 2.5 && vG.x < 3.5; gl_FragColor = vec4( c * vBt + vBc, clamp( a, 0.0, 1.0 ) );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '  if ( feu ) gl_FragColor.rgb = c;',
    '  gl_FragColor.rgb *= gl_FragColor.a; if ( feu ) gl_FragColor.a = 0.0;',                    /* l’étincelle s’ajoute, le reste recouvre */
    '}'
  ].join('\n');

  /* genres : poids (part de g), frein de l’air (1/s), prise au vent, matière (0 voile, 1 eau, 2 solide, 3 feu, 4 éclats : une gerbe opaque), rebond (−1 : meurt en touchant ; 0 : se pose) */
  var G = { POUSSIERE: 0, FUMEE: 1, BRUINE: 2, GERBE: 3, GOUTTE: 4, CAILLOU: 5, MOTTE: 6, BOUE: 7, FEUILLE: 8, ETINCELLE: 9, ECLATS: 10 };
  var LOIS = [
    /* poids, frein, vent, matière, rebond, étirement (s) */
    [0.004, 2.6, 1.0, 0, -2, 0],
    [-0.035, 2.2, 1.0, 0, -2, 0],
    [0.05, 2.4, 0.9, 0, -2, 0],
    [1.0, 0.80, 0.15, 1, -1, 0.012],
    [1.0, 0.28, 0.1, 1, -1, 0.011],
    [1.0, 0.05, 0.0, 2, 0.34, 0],
    [1.0, 0.10, 0.0, 2, 0.12, 0],
    [1.0, 0.16, 0.0, 2, -1, 0.012],
    [0.32, 2.8, 0.8, 2, 0, 0],
    [0.7, 0.9, 0.1, 3, 0.45, 0.034],
    [1.0, 0.30, 0.0, 4, -1, 0.022]
  ];

  /* ce que lisent tous les nuanceurs de ce qui vole : le jour du monde, celui du terrain de Crampons s’il est là, les phares */
  function commun(A) {
    var U = {}, mu = A.monde.uniformes, M = A.monde.glsl, R = A.terrain, tete = '', def = {}, k;
    ['mCielLut', 'mAzSoleil', 'mBrumeR', 'mBrumeA', 'mOmbreTex', 'mZone', 'mNuages', 'mNuagesB', 'mGrain', 'uLumDir', 'uLumCoul', 'uCielE', 'uSolE', 'uPixel', 'uNuit'].forEach(function (n) { U[n] = mu[n]; }); U.uPhare = A.U_eau.uPhare; U.uPhareDir = A.U_eau.uPhareDir;
    if (R) { def.TERRAIN = 1; if (R.fixe) def.Q_FIXE = 1; for (k in R.u) U[k] = R.u[k]; tete = R.glsl.jourUniformes + '\n' + R.glsl.jour + '\n' + R.glsl.couleur + '\nuniform sampler2D uSolT; uniform highp sampler2D uPhoto;\n#ifdef Q_FIXE\nuniform highp sampler2DShadow uFixe; uniform vec4 uFixeP; uniform mat4 uFixeM;\n#endif\n'; }
    return { U: U, def: def, tete: '#include <common>\n' + M.uniformes + '\n' + M.brume + '\n' + M.ombreUniformes + '\n' + M.ombre + '\n' + tete + A.oeil(tete) + '\n' };
  }

  function Grains(A) {
    var THREE = A.THREE, N = A.Q.reserve, S = A.S, F = S.fenetre, monde = A.monde, X0 = S.x0, Z0 = S.z0, P = { n: 0, naissances: 0, refus: 0 };
    var x = new Float64Array(N), y = new Float32Array(N), z = new Float64Array(N), vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N), age = new Float32Array(N), vie = new Float32Array(N), r0 = new Float32Array(N), r1 = new Float32Array(N), an = new Float32Array(N), da = new Float32Array(N),
      cr = new Float32Array(N), cg = new Float32Array(N), cb = new Float32Array(N), op = new Float32Array(N), sol = new Float32Array(N), ap = new Float32Array(N), g = new Uint8Array(N), caz = new Uint8Array(N), qrt = new Int8Array(N), mir = new Float32Array(N), prof = new Float32Array(N), tr = new Float32Array(N), ax = new Float32Array(N), az = new Float32Array(N);
    var libres = new Int16Array(N), nL = N, ordre = new Int16Array(N), d = new Float32Array(N * 20), ibuf = new THREE.InstancedInterleavedBuffer(d, 20), portee = { start: 0, count: 0 }, k;
    for (k = 0; k < N; k++) libres[k] = N - 1 - k;
    ibuf.setUsage(THREE.DynamicDrawUsage);
    var geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    ['iP', 'iV', 'iC', 'iE', 'iS'].forEach(function (nom, i) { geo.setAttribute(nom, new THREE.InterleavedBufferAttribute(ibuf, 4, i * 4)); }); geo.instanceCount = 0;
    var cible = cuirePlanche(A), C = commun(A); C.U.uPlanche = { value: cible.texture }; C.U.uCote = { value: A.Q.planche * 3 }; C.U.uFenH = A.U_eau.uFenH; C.U.uFenO = A.U_eau.uFenO; C.U.uFenC = A.U_eau.uFenC;
    var mat = new THREE.ShaderMaterial({ uniforms: C.U, defines: C.def, vertexShader: C.tete + GRAIN_V, fragmentShader: '#include <common>\n' + GRAIN_F, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    var mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 300; mesh.visible = false; mesh.name = 'poussière, boue et gouttes'; A.scene.add(mesh);
    P.octets = Math.round(A.Q.planche * A.Q.planche * 8 * 4 * 4 / 3);

    /* hauteur du sol, vite : la fenêtre fine si elle est là. Près d’un pont, ce qui vole au-dessus du relief peut retomber sur la chaussée : S.hauteur la connaît, si on lui dit d’où l’on regarde */
    function solEn(px, pz, py) {
      var h = F.pret(px, pz) ? F.H[((Math.round((pz - Z0) * 8) & 511) << 9) | (Math.round((px - X0) * 8) & 511)] : S.base(px, pz);
      return A.pontPres && py > h + 0.5 ? max(h, S.hauteur(px, pz, py)) : h;
    }
    P.sol = solEn;

    /*
     * naître : genre, position, vitesse, durée (s), rayon au départ et à la fin (m), couleur (albédo linéaire), opacité. Rend le numéro, ou −1.
     * Réserve pleine : un voile déjà bien passé laisse sa place ; sinon on s’abstient.
     */
    P.naitre = function (ge, px, py, pz, ux, uy, uz, duree, ra, rb, r, v, b, o) {
      var k, q, m = 0, j;
      if (!nL) { for (q = 0, j = -1; q < P.n; q += 3) { k = ordre[q]; if (g[k] > 2) continue; if (age[k] / vie[k] > m) { m = age[k] / vie[k]; j = k; } } if (m > 0.55) { age[j] = vie[j]; } P.refus++; return -1; }
      k = libres[--nL]; ordre[P.n++] = k; P.naissances++;
      g[k] = ge; x[k] = px; y[k] = py; z[k] = pz; vx[k] = ux; vy[k] = uy; vz[k] = uz; age[k] = 0; vie[k] = duree; r0[k] = ra; r1[k] = rb; cr[k] = r; cg[k] = v; cb[k] = b; op[k] = o; sol[k] = solEn(px, pz, py);
      an[k] = ge < 3 ? al2() * 0.55 + (al() < 0.5 ? PI : 0) : al() * 6.283; da[k] = al2() * (ge < 3 ? 0.16 : ge > 4 && ge < 8 ? 14 : ge > 9 ? 0.6 : 5); mir[k] = al() < 0.5 ? 0 : 1; ap[k] = 1; tr[k] = al(); ax[k] = az[k] = 0;
      caz[k] = ge === G.POUSSIERE ? floor(al() * 1.999) : ge === G.GERBE ? 2 : ge === G.FUMEE || ge === G.BRUINE ? 3 : ge === G.ECLATS ? (al() < 0.5 ? 4 : 5) : ge === G.CAILLOU || ge === G.MOTTE || ge === G.FEUILLE ? 6 : 7;
      qrt[k] = ge === G.CAILLOU ? 0 : ge === G.MOTTE ? 1 : ge === G.FEUILLE ? (al() < 0.4 ? 2 : 3) : ge === G.GOUTTE ? 0 : ge === G.BOUE ? 1 : ge === G.ETINCELLE ? 3 : -1;
      return k;
    };
    /* la bouffée d’air où naît ce grain, traînée par la machine (m/s) : elle s’essouffle en une seconde environ, et rattrape la machine qui freine */
    P.porter = function (k, ux, uz) { if (k >= 0) { ax[k] = ux; az[k] = uz; } };
    var air = { x: 0, y: 0, z: 0 }, passe = 0, voile = 0, vr = 0.5, vg = 0.45, vb = 0.4;
    P.maj = function (dt, cam, avant, plans, temps, sujet) {
      var q, k, n = 0, L, f, h, ge, e, i, j, v, o, a, fx = avant.x, fy = avant.y, fz = avant.z, surf = 0, sx = sujet.x - cam.x, sy = (sujet.y || 0) + 0.7 - cam.y, sz = sujet.z - cam.z, sl = sqrt(sx * sx + sy * sy + sz * sz), abord = sl < 1.6, wx = 0, wy = 0, wz = 0; if (abord && sujet.v) { wx = sujet.v.x; wy = sujet.v.y; wz = sujet.v.z; } if (sl > 1 && sl < 16) { sx /= sl; sy /= sl; sz /= sl; } else sl = 0;
      passe = (passe + 1) & 7; var essouffle = exp(-dt / 1.15), pres = 0, pr = 0, pg = 0, pb = 0;
      monde.vent(cam.x, cam.y + 1, cam.z, temps, air);
      for (q = 0; q < P.n; q++) {
        k = ordre[q]; age[k] += dt;
        if (age[k] >= vie[k]) { libres[nL++] = k; continue; }
        ge = g[k]; L = LOIS[ge]; f = exp(-L[1] * dt); h = 1 - f;
        /* l’air entraîne ce qui est léger ; au ras du sol, il est presque immobile */
        e = L[2]; if (e > 0) { a = e * min(1, 0.25 + 0.5 * max(0, y[k] - sol[k])); vx[k] = vx[k] * f + (ax[k] + air.x * a) * h; vz[k] = vz[k] * f + (az[k] + air.z * a) * h; vy[k] = vy[k] * f + air.y * a * h * 0.5; ax[k] *= essouffle; az[k] *= essouffle; } else { vx[k] *= f; vy[k] *= f; vz[k] *= f; }
        vy[k] -= 9.81 * L[0] * dt;
        if (ge < 3) { v = (tr[k] - 0.5) * 6.283 + temps * (0.6 + tr[k]); a = (0.42 + 0.45 * (abs(ax[k]) + abs(az[k]))) * dt * (1 - age[k] / vie[k]); vx[k] += sin(v + x[k] * 0.9) * a; vz[k] += cos(v * 1.3 + z[k] * 0.9) * a; vy[k] += sin(v * 0.7 + 1) * a * 0.6; }   /* remous */
        x[k] += vx[k] * dt; y[k] += vy[k] * dt; z[k] += vz[k] * dt; an[k] += da[k] * dt;
        if (ge < 3) { if (((k + passe) & 7) === 0) sol[k] = solEn(x[k], z[k], y[k]); if (y[k] < sol[k] + r0[k] * 0.3) { y[k] = sol[k] + r0[k] * 0.3; if (vy[k] < 0) vy[k] = 0; } }
        else if (vy[k] < 0 || (k + passe) % 4 === 0) {
          if (y[k] - sol[k] < 0.5 - vy[k] * dt * 4 || ((k + passe) & 3) === 0) sol[k] = solEn(x[k], z[k], y[k]);
          h = A.surfaceEau(x[k], z[k]);
          if (h > sol[k] + 0.01 && y[k] < h) { if (vy[k] < 0) { if (al() < 0.6) A.goutte(x[k], z[k], ge === G.GOUTTE ? 0.004 : ge === G.GERBE || ge > 9 ? 0.006 : 0.018); libres[nL++] = k; continue; } }
          else if (y[k] < sol[k] + r0[k] * 0.4 && vy[k] < 0) {
            if (L[4] === -1) { libres[nL++] = k; continue; }
            if (L[4] === 0 || vy[k] > -0.7) { vx[k] = vy[k] = vz[k] = 0; da[k] = 0; y[k] = sol[k] + r0[k] * 0.35; if (vie[k] - age[k] > 1.6) vie[k] = age[k] + 1.6; }
            else { y[k] = sol[k] + r0[k] * 0.4; vy[k] = -vy[k] * L[4] * (0.6 + 0.8 * al()); e = 0.35 + 0.35 * al(); vx[k] = vx[k] * e + al2() * 0.5; vz[k] = vz[k] * e + al2() * 0.5; da[k] *= 0.6; }
          }
        }
        prof[k] = (x[k] - cam.x) * fx + (y[k] - cam.y) * fy + (z[k] - cam.z) * fz;
        ordre[n++] = k;
      }
      P.n = n;
      /* du fond vers l’avant : l’ordre change peu d’une image à l’autre, une insertion suffit */
      for (i = 1; i < n; i++) { k = ordre[i]; v = prof[k]; j = i - 1; while (j >= 0 && prof[ordre[j]] < v) { ordre[j + 1] = ordre[j]; j--; } ordre[j + 1] = k; }
      for (q = 0, o = 0; q < n; q++) {
        k = ordre[q]; if (prof[k] < 0.15) break;                             /* derrière l’œil : tous les suivants aussi */
        for (i = 0, v = r1[k] + 0.3; i < 4; i++) if (plans[i * 4] * x[k] + plans[i * 4 + 1] * y[k] + plans[i * 4 + 2] * z[k] + plans[i * 4 + 3] < -v) break;
        if (i < 4) continue;
        ge = g[k]; L = LOIS[ge]; a = age[k] / vie[k]; v = ge < 4 || ge > 9 ? r0[k] + (r1[k] - r0[k]) * (1 - (1 - a) * (1 - a)) : r0[k];
        d[o] = x[k]; d[o + 1] = y[k]; d[o + 2] = z[k]; d[o + 3] = v;
        e = L[5]; if (e) { f = ge === G.BOUE || ge > 9 ? 1 : 0; d[o + 4] = (vx[k] - f * wx) * e; d[o + 5] = (vy[k] - f * wy) * e; d[o + 6] = (vz[k] - f * wz) * e; } else d[o + 4] = d[o + 5] = d[o + 6] = 0; d[o + 7] = an[k];
        /* montée rapide, longue fin */
        e = ge < 3 ? min(1, age[k] / 0.10) * (1 - a) * (1 - a * 0.4) * (ge === G.FUMEE ? 1 : sqrt(r0[k] / v)) : ge === G.GERBE || ge > 9 ? min(1, age[k] / 0.05) * min(1, (1 - a) * 2.2) : ge === G.ETINCELLE ? min(1, (1 - a) * 1.6) : min(1, (vie[k] - age[k]) * 2.5);
        if (ge < 3) {
          h = prof[k] - v * 0.3;
          /* tout contre l’œil, un voile ne se dessine plus : il compte dans le voile bas de l’objectif */
          if (h < 2.0 && ge === G.POUSSIERE) { f = op[k] * e * (1 - lisse(0.35, 2.0, h)); pres += f; pr += f * cr[k]; pg += f * cg[k]; pb += f * cb[k]; }
          if (h < 0.35 || op[k] * e * lisse(0.35, 2.0, h) < 0.012) continue;
          /* le voile s’éclaircit sur la ligne qui va de l’œil à la machine : on la devine toujours */
          if (sl && ge !== G.FUMEE) { i = x[k] - cam.x; j = y[k] - cam.y; f = z[k] - cam.z; h = i * sx + j * sy + f * sz; if (h < sl) e *= 0.60 + 0.40 * lisse(0.25, 1.0, sqrt(max(0, i * i + j * j + f * f - h * h))); }
        }
        d[o + 8] = ge === G.POUSSIERE || ge > 4 && ge < 8 || ge === G.ECLATS ? -cr[k] : cr[k]; d[o + 9] = cg[k]; d[o + 10] = cb[k]; d[o + 11] = op[k] * e;
        d[o + 12] = caz[k]; d[o + 13] = qrt[k]; d[o + 14] = L[3]; d[o + 15] = ge < 3 ? 0.02 + 0.30 * a : ge === G.GERBE || ge > 9 ? 0.10 + 0.62 * a * a : ge === G.GOUTTE ? 0.10 : ge === G.BOUE ? (cr[k] < 0 ? 0.18 : 0.35) : ge === G.MOTTE && cr[k] < 0 ? 0.16 : ge === G.FEUILLE ? -1 : 0;
        d[o + 16] = sol[k]; d[o + 17] = ge < 3 ? 1 + (0.22 + 0.60 * tr[k]) * min(1, a * 3) : ge === G.GERBE || ge > 9 ? 0.80 + 0.4 * tr[k] : ge === G.FEUILLE ? abs(cos(an[k] * 1.7)) * 0.8 + 0.2 : ge > 4 ? 0.62 + 0.38 * tr[k] : 1; d[o + 18] = ge < 5 || ge > 9 ? mir[k] * 0.6 + tr[k] * 0.4 : 0; d[o + 19] = L[5] ? 1 : 0;
        surf += min(0.7, v * v / max(0.5, prof[k] * prof[k])); o += 20;
      }
      /* le voile bas : monte vite, retombe un peu moins vite ; à bord, rien : collé à l’objectif, il grisait les mains */
      a = abord ? 0 : min(1, pres * 0.22); e = 1 - exp(-dt / (a > voile ? 0.12 : 0.35)); voile += (a - voile) * e; if (pres > 0.02) { e *= 0.5; vr += (pr / pres - vr) * e; vg += (pg / pres - vg) * e; vb += (pb / pres - vb) * e; }
      if (voile > 0.03 && o < (N - 1) * 20) {
        d[o] = cam.x + fx * 1.6; d[o + 1] = cam.y - 0.8; d[o + 2] = cam.z + fz * 1.6; d[o + 3] = 0.86; d[o + 4] = d[o + 5] = d[o + 6] = d[o + 7] = 0; d[o + 8] = -vr; d[o + 9] = vg; d[o + 10] = vb; d[o + 11] = 0.20 * voile;
        d[o + 12] = 0; d[o + 13] = -1; d[o + 14] = 5; d[o + 15] = 0; d[o + 16] = cam.y - 9; d[o + 17] = 1; d[o + 18] = temps * 0.02 % 1; d[o + 19] = 0; o += 20;
      }
      P.voile = voile;
      o /= 20; P.vus = o; P.surface = surf; portee.count = o * 20; geo.instanceCount = o; mesh.visible = o > 0;
      if (o) { ibuf.updateRanges[0] = portee; ibuf.needsUpdate = true; }
    };
    P.objet = mesh;
    P.amorcer = function () { if (geo.instanceCount) return; for (var k = 0; k < 20; k++) d[k] = 0; portee.count = 20; ibuf.updateRanges[0] = portee; ibuf.needsUpdate = true; geo.instanceCount = 1; mesh.visible = true; };   /* un grain sans taille ni couleur */
    P.vider = function () { P.n = 0; nL = N; voile = 0; for (var k = 0; k < N; k++) libres[k] = N - 1 - k; geo.instanceCount = 0; mesh.visible = false; };
    P.detruire = function () { A.scene.remove(mesh); geo.dispose(); mat.dispose(); cible.dispose(); };
    P.cible = cible;
    return P;
  }

  /* ================================================================== 6 bis. les lames : l’eau et la vase que chaque roue ouvre en deux */
  /*
   * Une roue qui fend l’eau ou la vase en jette de chaque côté une lame d’un seul tenant, qui s’ouvre, se plisse, se troue, puis finit en filets et en gouttes. Des images posées
   * côte à côte n’en faisaient pas une : elles se lisaient comme une écriture. Ici, chaque flanc de chaque roue sème une colonne tous les quinze centimètres de chemin ; deux
   * colonnes voisines bordent une bande, et la carte graphique fait voler chaque point de la bande comme une goutte lancée de là : la crête part la première, plus vite et plus
   * à plat ; le pied la suit et retombe d’abord. Un seul appel pour toutes les lames.
   */
  /* leur matière, cuite une fois : en travers le chemin de la roue (elle se répète), en hauteur du pied à la crête. Rouge et vert : relief ; bleu : bulles ; alpha : l’ordre dans lequel
     la lame se défait, du film au milieu (il se troue le premier) aux filets, à l’ourlet des doigts et aux gouttes */
  var LAME_CUITE = [
    'varying vec2 vUv;',
    'float h1( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }',
    'float br( vec2 u, vec2 n, float g ) { vec2 p = u * n, c = floor( p ), f = p - c; f = f * f * ( 3.0 - 2.0 * f ); vec2 a = mod( c, n ) + g, b = mod( c + 1.0, n ) + g; return mix( mix( h1( a ), h1( vec2( b.x, a.y ) ), f.x ), mix( h1( vec2( a.x, b.y ) ), h1( b ), f.x ), f.y ); }',
    'float doigt( float x ) { return 0.40 + 0.27 * br( vec2( x, 0.0 ), vec2( 6.0, 1.0 ), 3.0 ) + 0.19 * br( vec2( x, 0.0 ), vec2( 17.0, 1.0 ), 57.0 ) + 0.08 * br( vec2( x, 0.0 ), vec2( 43.0, 1.0 ), 71.0 ); }',
    /* des gouttes rondes, serrées au bout des doigts, rares ailleurs */
    'float perles( vec2 u, vec2 n, float part, float g ) {',
    '  vec2 p = u * n, c = floor( p ), f = p - c; float r = 0.0;',
    '  for ( int j = -1; j <= 1; j ++ ) for ( int i = -1; i <= 1; i ++ ) {',
    '    vec2 k = vec2( float( i ), float( j ) ), m = mod( c + k, n ) + g, o = vec2( h1( m + 3.7 ), h1( m + 9.1 ) ), l = ( c + k + o ) / n; float t = h1( m );',
    '    if ( l.y < 0.05 || l.y > 0.97 || t > part * ( 0.10 + 0.90 * ( 1.0 - smoothstep( 0.0, 0.32, abs( l.y - doigt( l.x ) - 0.06 ) ) ) ) ) continue;',
    '    vec2 d = ( k + o - f ) * vec2( 1.0, 0.74 ); float ra = 0.15 + 0.27 * fract( t * 91.7 ); r = max( r, 1.0 - dot( d, d ) / ( ra * ra ) );',
    '  }',
    '  return r;',
    '}',
    /* un film se perce d’un trou par maille ; entre les trous restent des fils, plus gros aux nœuds. Rend la distance au fil, le sort de la maille, celui du fil */
    'vec3 maille( vec2 u, vec2 n, float g ) {',
    '  vec2 p = u * n, c = floor( p ), f = p - c, b = vec2( 0.0 ), r0 = b; float m = 9.0, id = 0.0, e = 9.0, fi = 0.0;',
    '  for ( int j = -1; j <= 1; j ++ ) for ( int i = -1; i <= 1; i ++ ) { vec2 k = vec2( float( i ), float( j ) ), q = mod( c + k, n ) + g, r = k + vec2( h1( q + 3.7 ), h1( q + 9.1 ) ) - f; float d = dot( r, r ); if ( d < m ) { m = d; r0 = r; b = k; id = h1( q ); } }',
    '  for ( int j = -1; j <= 1; j ++ ) for ( int i = -1; i <= 1; i ++ ) { vec2 k = b + vec2( float( i ), float( j ) ), q = mod( c + k, n ) + g, r = k + vec2( h1( q + 3.7 ), h1( q + 9.1 ) ) - f, w = r - r0; float l = dot( w, w ); if ( l > 1e-5 ) { float d = 0.5 * dot( r0 + r, w ) / sqrt( l ); if ( d < e ) { e = d; fi = fract( id + h1( q ) ); } } }',
    '  return vec3( e, id, fi );',
    '}',
    'float champ( vec2 u ) {',
    '  float y = u.y; vec2 q = vec2( u.x + y * ( 0.060 * ( br( u, vec2( 5.0, 3.0 ), 11.0 ) - 0.5 ) + 0.024 * ( br( u, vec2( 13.0, 5.0 ), 17.0 ) - 0.5 ) ), y );',
    '  vec2 w = q + vec2( 0.020 * ( br( q, vec2( 23.0, 14.0 ), 5.0 ) - 0.5 ), 0.030 * ( br( q, vec2( 19.0, 17.0 ), 7.0 ) - 0.5 ) ); float D = doigt( q.x ), pe = br( q, vec2( 60.0, 38.0 ), 53.0 ), strie = br( q, vec2( 83.0, 5.0 ), 31.0 );',
    '  vec3 A = maille( w, vec2( 13.0, 6.0 ), 61.0 ), B = maille( w, vec2( 34.0, 15.0 ), 67.0 ); float pied = 1.0 - smoothstep( 0.0, 0.42, y );',
    '  float film = 0.07 + 0.12 * strie + 0.20 * pied + 0.05 * pe + mix( 0.30, 0.30 * A.y + 0.12 * B.y, smoothstep( 0.0, 0.26, A.x ) );',
    '  float fil = max( ( 0.50 + 0.30 * A.z ) * ( 1.0 - smoothstep( 0.02, 0.085, A.x ) ), ( 0.34 + 0.32 * B.z ) * ( 1.0 - smoothstep( 0.04, 0.15, B.x ) ) ) * ( 0.62 + 0.58 * pe );',
    '  float ou = ( y - D + 0.012 ) / 0.013, ourlet = 0.74 * exp( - ou * ou ) * ( 0.45 + 0.65 * pe );',
    '  film = max( film * ( 1.0 - smoothstep( D - 0.03, D, y ) ), max( fil * ( 1.0 - smoothstep( D, D + 0.07 * A.z, y ) ), ourlet ) );',
    '  float go = max( 0.97 * perles( q, vec2( 44.0, 31.0 ), 0.44, 61.0 ), max( 0.86 * perles( q, vec2( 78.0, 55.0 ), 0.70, 67.0 ), 0.76 * perles( q, vec2( 128.0, 90.0 ), 0.85, 71.0 ) ) );',
    '  return clamp( max( film, go ), 0.0, 1.0 );',
    '}',
    'void main() {',
    '  float a = champ( vUv ); gl_FragColor = vec4( clamp( - vec2( dFdx( a ), dFdy( a ) ) * 4.5, - 0.95, 0.95 ) * 0.5 + 0.5, 0.55 * br( vUv, vec2( 97.0, 71.0 ), 83.0 ) + 0.45 * br( vUv, vec2( 41.0, 23.0 ), 89.0 ), a );',
    '}'
  ].join('\n');
  function cuireLame(A) {
    var THREE = A.THREE, T = A.Q.lame, r = A.renderer, c = new THREE.WebGLRenderTarget(T, T, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping, generateMipmaps: true, depthBuffer: false, stencilBuffer: false });
    var m = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: LAME_CUITE, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    var g = new THREE.BufferGeometry(), q, sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), rt = r.getRenderTarget(), ac = r.autoClear, so = r.shadowMap.autoUpdate, xr = r.xr && r.xr.enabled;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); q = new THREE.Mesh(g, m); q.frustumCulled = false; sc.add(q);
    r.shadowMap.autoUpdate = false; if (r.xr) r.xr.enabled = false; r.setRenderTarget(c); r.render(sc, cam); r.setRenderTarget(rt); r.autoClear = ac; r.shadowMap.autoUpdate = so; if (r.xr) r.xr.enabled = xr;
    g.dispose(); m.dispose(); c.texture.anisotropy = 2; return c;
  }

  /* une bande entre deux colonnes, a et b. P : le pied (m), l’âge (s) ; V : vitesse de la crête (m/s), force 0..1 ; M : chemin (m), durée (s), hasard, libre ; C : où va la bande à mi-hauteur, vase */
  var LAME_V = [
    'attribute vec4 aP; attribute vec4 aV; attribute vec4 aM; attribute vec4 aC; attribute vec4 bP; attribute vec4 bV; attribute vec4 bM; attribute vec4 bC;',
    'uniform vec3 uLumDir; uniform vec3 uLumCoul; uniform vec3 uCielE; uniform vec3 uSolE; uniform float uNuit; uniform vec4 uVase;', PHARES,
    'varying vec3 vRel; varying vec2 vUvL; varying vec4 vCol; varying vec4 vE; varying vec3 vNor; varying vec3 vSun; varying vec3 vAmb; varying vec2 vPh; varying vec3 vBt; varying vec3 vBc;',
    'float hg( float c, float g ) { return ( 1.0 - g * g ) / pow( 1.0 + g * g - 2.0 * g * c, 1.5 ) * 0.0795775; }',
    'void main() {',
    '  float c = position.x, q = position.y; vec4 P = mix( aP, bP, c ), V = mix( aV, bV, c ), M = mix( aM, bM, c ), C = mix( aC, bC, c );',
    /* chaque point vole comme une goutte : lancé, freiné par l’air, repris par son poids ; le pied part un peu après la crête. MI, plus bas, fait le même calcul à mi-hauteur */
    '  float t = max( P.w - 0.06 * ( 1.0 - q ), 0.0 ), k = mix( 1.25, 0.55, C.w ), e = exp( - k * t ), f = ( 1.0 - e ) / k, l = q * ( 0.40 + 0.60 * q ), h = q * ( 1.80 - 0.80 * q );',
    '  vec3 d = vec3( V.x * l * f, ( V.y * h + 9.81 / k ) * f - 9.81 / k * t, V.z * l * f );',
    '  vec2 dq = vec2( ( 0.40 + 1.20 * q ) * f + l * e * 0.06, ( 1.80 - 1.60 * q ) * f + h * e * 0.06 ) + 1e-4; vNor = cross( C.xyz, vec3( V.x * dq.x, V.y * dq.y + 9.81 / k * ( e - 1.0 ) * 0.06, V.z * dq.x ) );',
    /* elle flotte : ce n’est pas une planche */
    '  float on = 0.65 * sin( M.x * 6.0 + q * 4.0 + M.z * 6.283 ) + 0.35 * sin( M.x * 13.0 - q * 9.0 + M.z * 17.0 ); d.xz += normalize( V.xz + vec2( 1e-4, 0.0 ) ) * ( on * 0.10 * q * min( 1.0, t * 3.5 ) );',
    '  vec3 p = P.xyz + d, rel = p - cameraPosition; float dist = max( length( rel ), 0.01 ); vec3 vue = rel / dist; vRel = rel;',
    '  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );',
    '  vUvL = vec2( M.x / 1.4 + M.z * 7.3, q ); vE = vec4( P.w / M.y, V.w, d.y, smoothstep( 0.35, 1.2, dist ) ); vCol = vec4( mix( vec3( 0.93, 0.965, 0.975 ), uVase.rgb, C.w ), C.w );',
    '#ifdef TERRAIN',
    '  vec3 pc = vec3( P.x - uCarre.x, P.y, P.z - uCarre.y ); vec2 jo = qJour( pc ), uv = pc.xz * uRelU.w; float om = jo.x, ouvert = mix( 1.0, jo.y, 0.8 );',
    '#ifdef Q_FIXE',
    '  float pr = qPres( pc.xz ); if ( pr > 0.0 && om > 0.0 ) { vec3 o = ( uFixeM * vec4( rel, 1.0 ) ).xyz; vec2 e2 = abs( o.xy - 0.5 ); if ( max( e2.x, e2.y ) < 0.497 && o.z < 1.0 ) om *= mix( 1.0, textureLod( uFixe, vec3( o.xy, o.z - uFixeP.y ), 0.0 ), pr ); }',
    '#endif',
    /* une flaque de piste gicle à la couleur de la terre d’où elle sort, en plus sombre ; la vase d’une mare garde la sienne (uVase.w : 0) */
    '  if ( C.w > 0.5 && uVase.w > 0.0 ) { vec4 so = textureLod( uSolT, uv, 0.0 ); vec3 te = mix( qCourbe( qRvb( textureLod( uPhoto, uv, 1.0 ).r, textureLod( uTeinte, uv, 0.0 ).rg ) ), qCourbe( qRvb( so.r, so.gb ) ), so.a ); te.g = min( te.g, dot( te.rb, vec2( 0.62, 0.41 ) ) ); vCol.rgb = mix( uVase.rgb, te * ( dot( uVase.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) / max( dot( te, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.02 ) ), uVase.w ); }',
    '#else',
    '  float om = mOmbreRelief( P.xyz ) * mOmbreNuages( P.xyz ), ouvert = 1.0;',
    '#endif',
    '  vSun = uLumCoul * om; float cs = dot( vue, uLumDir ); vPh = vec2( 0.6 * hg( cs, 0.55 ) + 0.4 * hg( cs, - 0.2 ), hg( cs, 0.80 ) );',
    '  vAmb = eCiel( mix( uCielE * 0.62 + uSolE * 0.38, uCielE * 0.36 + uSolE * 0.84, C.w ), dist ) * ouvert; { float oe = eOeil( vSun * max( uLumDir.y, 0.22 ) + vAmb, dist ); vSun *= oe; vAmb *= oe * RECIPROCAL_PI; } { float nu = 1.0 - 0.62 * uNuit; vSun *= nu; vAmb *= nu; }',
    '  if ( uPhare.w > 0.0 ) { vec3 g = rel - uPhare.xyz; float l = length( g ); vAmb += vec3( 1.0, 0.95, 0.86 ) * phares( g, l ) * ( 0.05 + hg( - dot( g / max( l, 0.01 ), vue ), 0.35 ) ); }',
    '  vBt = mTraverse( rel, cameraPosition.y ); vBc = mCielDe( vue ) * ( 1.0 - vBt );',
    '}'
  ].join('\n');
  var LAME_F = [
    'uniform sampler2D uLame; uniform vec3 uLumDir;',
    'varying vec3 vRel; varying vec2 vUvL; varying vec4 vCol; varying vec4 vE; varying vec3 vNor; varying vec3 vSun; varying vec3 vAmb; varying vec2 vPh; varying vec3 vBt; varying vec3 vBc;',
    'void main() {',
    /* s : ce qui a déjà cédé. À peine jaillie, la crête n’est que fils et gouttes : sans cela, le bord qui naît contre la roue serait un arc lisse, découpé aux ciseaux */
    '  vec4 t = texture2D( uLame, vUvL ); float q = vUvL.y, s = 0.05 + 0.08 * q + vE.x * ( 0.62 + 0.22 * q ) + 0.44 * q * ( 1.0 - smoothstep( 0.02, 0.20, vE.x ) ) + 0.98 * ( 1.0 - smoothstep( 0.0, 0.6, vE.y ) ) + 0.46 * vCol.w * ( 1.0 - smoothstep( 0.0, 0.16, vE.z ) );',
    /* co : ce qui reste ; ep : son épaisseur */
    '  float co = smoothstep( s, s + mix( 0.12, 0.07, vCol.w ), t.a ) * smoothstep( - 0.02, 0.03, vE.z ) * ( 1.0 - smoothstep( 0.80, 1.0, vE.x ) ) * vE.w, ep = smoothstep( s, s + 0.45, t.a );',
    /* le relief : celui de la lame, celui des fils et des gouttes, et de menues bosses (la clarté des bulles, prise pour une hauteur) */
    '  vec3 dx = dFdx( vRel ), dy = dFdy( vRel ), v = normalize( vRel ), g = normalize( vNor + vec3( 0.0, 1e-7, 0.0 ) ); if ( dot( g, v ) > 0.0 ) g = - g;',
    '  vec2 ux = dFdx( vUvL ), uy = dFdy( vUvL ), nt = t.xy * 2.0 - 1.0; float si = ux.x * uy.y < ux.y * uy.x ? - 1.0 : 1.0; vec3 T = ( dx * uy.y - dy * ux.y ) * si, B = ( dy * ux.x - dx * uy.x ) * si;',
    '  vec3 r1 = cross( dy, g ), r2 = cross( g, dx ); float de = dot( dx, r1 ); vec3 bo = ( r1 * dFdx( t.b ) + r2 * dFdy( t.b ) ) * sign( de ) / max( abs( de ), 1e-9 );',
    '  vec3 n = normalize( g + T * ( nt.x / max( length( T ), 1e-9 ) ) + B * ( nt.y / max( length( B ), 1e-9 ) ) - bo * ( mix( 0.010, 0.006, vCol.w ) / max( 1.0, 0.012 * length( bo ) ) ) );',
    '  float df = dot( n, uLumDir ), br = max( dot( n, normalize( uLumDir - v ) ), 0.0 ), fr = 1.0 - max( dot( n, - v ), 0.0 ), a; vec3 c; fr *= fr * fr;',
    '  if ( vCol.w < 0.5 ) {',
    /* l’eau : un film presque clair, blanc là où il est plissé, brassé de bulles ou réduit en gouttes ; il s’allume à contre-jour */
    '    float bl = clamp( 0.10 + 0.42 * vE.y + 0.40 * ep + 0.45 * ( t.b - 0.5 ) + 0.25 * vE.x, 0.0, 1.0 ); a = co * mix( 0.22, 0.94, bl );',
    '    c = vCol.rgb * ( vSun * ( RECIPROCAL_PI * ( 0.26 + 0.44 * abs( df ) ) * ( 0.70 + 0.45 * t.b ) + vPh.y * ( 0.45 + 0.85 * ep ) ) + vAmb * ( 0.66 + 0.30 * n.y + 0.22 * ( t.b - 0.5 ) ) ) + vSun * ( 1.3 * pow( br, 60.0 ) ) + vAmb * ( 0.5 * fr );',
    '  } else {',
    /* la vase : opaque, brune ; un peu de jour passe au travers de son film. Elle ne luit que par fils : en plein soleil, une langue entière tournait au café au lait */
    '    a = co * 0.985; c = vCol.rgb * ( vSun * ( RECIPROCAL_PI * ( 0.10 + 0.90 * max( df, 0.0 ) ) + 0.40 * vPh.x * ( 1.0 - ep ) ) + vAmb * ( 0.80 + 0.36 * n.y ) ) * ( 0.58 + 0.36 * t.b + 0.22 * ep ) + vSun * ( 0.045 * pow( br, 90.0 ) * smoothstep( 0.55, 0.85, t.b ) ) + vAmb * ( 0.02 + 0.08 * fr );',
    '  }',
    '  gl_FragColor = vec4( c * vBt + vBc, clamp( a, 0.0, 1.0 ) );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '  gl_FragColor.rgb *= gl_FragColor.a;',
    '}'
  ].join('\n');

  function Lames(A) {
    var THREE = A.THREE, NR = A.Q.lames, NC = 48, RG = A.Q.rangs, E = 16, MX = A.Q.bandes, L = { n: 0, triangles: 0, octets: 0 };
    var D = new Float32Array(NR * NC * E), ne = new Float32Array(NR * NC), lie = new Uint8Array(NR * NC), cle = new Int32Array(NR), de = new Int8Array(DV * 8), tete = new Int16Array(NR), nb = new Int16Array(NR), sm = new Float32Array(NR), s0 = new Float32Array(NR), ha = new Float32Array(NR), clos = new Uint8Array(NR), loin = new Float32Array(NR), rang = new Int8Array(NR), vive = new Uint8Array(NR);
    var d = new Float32Array(MX * E * 2), ibuf = new THREE.InstancedInterleavedBuffer(d, E * 2), portee = { start: 0, count: 0 }, geo = new THREE.InstancedBufferGeometry(), i, j, p = [], ix = [];
    for (i = 0; i < NR; i++) { cle[i] = -1; rang[i] = i; } de.fill(-1);
    for (j = 0; j < RG; j++) p.push(0, j / (RG - 1), 0, 1, j / (RG - 1), 0);
    for (j = 0; j < RG - 1; j++) ix.push(j * 2, j * 2 + 1, j * 2 + 3, j * 2, j * 2 + 3, j * 2 + 2);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); geo.setIndex(ix); ibuf.setUsage(THREE.DynamicDrawUsage);
    ['aP', 'aV', 'aM', 'aC', 'bP', 'bV', 'bM', 'bC'].forEach(function (n, k) { geo.setAttribute(n, new THREE.InterleavedBufferAttribute(ibuf, 4, k * 4)); }); geo.instanceCount = 0;
    var cible = cuireLame(A), C = commun(A), mat, mesh, mx = new Float32Array(NC), my = new Float32Array(NC), mz = new Float32Array(NC); C.U.uLame = { value: cible.texture }; C.U.uVase = L.vase = { value: new THREE.Vector4(0.14, 0.085, 0.05, 0.55) };
    mat = new THREE.ShaderMaterial({ uniforms: C.U, defines: C.def, vertexShader: C.tete + LAME_V, fragmentShader: '#include <common>\n' + LAME_F, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); mat.forceSinglePass = true;
    mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 299; mesh.visible = false; mesh.name = 'eau et vase (lames)'; A.scene.add(mesh);
    L.octets = Math.round(A.Q.lame * A.Q.lame * 4 * 4 / 3); L.objet = mesh;

    /* un bruit doux le long du chemin : la crête n’est jamais une ligne */
    function va(n) { n = Math.imul(n | 0, 0x2c1b3c6d); n ^= n >>> 15; n = Math.imul(n, 0x297a2d39); n ^= n >>> 15; return (n >>> 0) / 4294967296; }
    function onde(x) { var a = floor(x), f = x - a; f = f * f * (3 - 2 * f); return va(a) * (1 - f) + va(a + 1) * f; }
    function libre(c) {
      for (var j = 0; j < NR; j++) if (cle[j] < 0) { cle[j] = c; if (c < DV * 8) de[c] = j; nb[j] = 0; sm[j] = 0; ha[j] = al(); clos[j] = 1; return j; }
      return -1;
    }
    function ecrire(k, i, x, y, z, ux, uy, uz, e, vie, boue, t) {
      var o = (k * NC + i) * E, s = sm[k], a = (0.62 + 0.52 * onde(s * 2.3 + ha[k] * 97) + 0.24 * onde(s * 7.1 + ha[k] * 41)) * (0.94 + 0.12 * va(i * 7 + k)), l = 0.80 + 0.40 * onde(s * 1.7 + ha[k] * 63), n = lisse(-0.05, 0.40, s - s0[k]);
      if (boue && a > 1) { e *= 1 - 1.3 * (a - 1); a = 1 + 0.45 * (a - 1); }                       /* une pointe de vase trop étirée ferait un tronc d’arbre : elle monte moins, et part en lambeaux */
      e *= n; a *= 0.35 + 0.65 * n; l *= 0.6 + 0.4 * n; if (!(e > 0)) { a *= 0.5; l *= 0.7; }
      D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 4] = ux * l; D[o + 5] = uy * a; D[o + 6] = uz * l; D[o + 7] = e; D[o + 8] = s; D[o + 9] = vie; D[o + 10] = ha[k]; D[o + 15] = boue; ne[k * NC + i] = t;
    }
    /*
     * Le bord vif de la lame « c » (véhicule, roue, flanc) est ici, maintenant : (x, y, z) la ligne d’eau contre le pneu, (ux, uy, uz) la vitesse de la crête, e sa force, vie en secondes. À appeler à
     * chaque image tant que la roue fend ; dès que l’on n’appelle plus, le bord se ferme.
     */
    L.pousser = function (c, x, y, z, ux, uy, uz, e, vie, boue) {
      var t = A.temps.value + A.dt, k = de[c], o, dx, dz, s, h, v;                 /* l’heure de l’image qui vient : le bord naît quand on le voit */
      if (k < 0 || cle[k] !== c) { k = libre(c); if (k < 0) return; }
      h = tete[k];
      if (nb[k] && !clos[k]) { o = (k * NC + h) * E; dx = x - D[o]; dz = z - D[o + 2]; s = sqrt(dx * dx + dz * dz); if (s > 1.4 || D[o + 15] !== boue) clos[k] = 1; }
      if (clos[k]) {                                                          /* une nouvelle lame : un bord sans force, puis le bord vif */
        s0[k] = sm[k]; h = nb[k] ? (h + 1) % NC : 0; ecrire(k, h, x, y, z, ux, uy, uz, 0, vie, boue, t); lie[k * NC + h] = 0; h = (h + 1) % NC; lie[k * NC + h] = 1; nb[k] = min(NC, nb[k] + 2); clos[k] = 0; s = 0;
      }
      sm[k] += s; ecrire(k, h, x, y, z, ux, uy, uz, e, vie, boue, t);
      v = (k * NC + (h + NC - 1) % NC) * E; dx = x - D[v]; dz = z - D[v + 2];
      if (dx * dx + dz * dz > 0.0225) { h = (h + 1) % NC; ecrire(k, h, x, y, z, ux, uy, uz, e, vie, boue, t); lie[k * NC + h] = 1; nb[k] = min(NC, nb[k] + 1); }
      tete[k] = h; vive[k] = 1;
    };
    /* un choc sur l’eau (une roue qui retombe, une pierre) : la même lame, d’un coup et en rond. ray : son rayon au départ ; (dx, dz) : ce qui l’emporte ; dehors, haut : vitesses de la crête (m/s) */
    L.couronne = function (x, y, z, ray, dx, dz, dehors, haut, e, vie, boue) {
      var k = libre(DV * 8), i, a, c, s, f = 1, r = ray, a0 = boue ? Math.atan2(-dz, -dx) : 0, t = A.temps.value + A.dt; if (k < 0) return;
      s0[k] = -9; clos[k] = 1; nb[k] = 23; tete[k] = 22;
      for (i = 0; i < 23; i++) {
        a = a0 + i / 22 * 2 * PI; c = cos(a); s = sin(a); sm[k] = i * (0.286 * ray + 0.02);
        if (boue) { f = sqrt(sin(i / 22 * PI)); r = ray * (0.70 + 0.60 * onde(i * 0.55 + ha[k] * 71)); }                    /* la vase ne s’ouvre pas en rond : un fer à cheval bosselé, fermé devant la roue, ouvert derrière */
        ecrire(k, i, x + c * r, y, z + s * r, c * dehors + dx, haut * (0.35 + 0.65 * f), s * dehors + dz, e * f, vie, boue, t); lie[k * NC + i] = i ? 1 : 0;
      }
    };
    /*
     * Ce qu’une roue qui patine arrache à la vase : une langue large comme le pneu, lancée derrière lui, qui s’ouvre et se déchire en volant. (ax, az) : l’essieu ; l : demi-largeur au départ (m) ; (ux, uy, uz) :
     * vitesse de la crête ; ouvre : ce qui écarte ses bords (m/s). Six lames restent toujours aux roues qui fendent.
     */
    L.jaillir = function (x, y, z, ax, az, l, ux, uy, uz, ouvre, e, vie) {
      var k, i, f, g, n = 0, t = A.temps.value + A.dt; for (k = 0; k < NR; k++) if (cle[k] >= DV * 8) n++;
      if (n >= NR - 6) return; k = libre(DV * 8); if (k < 0) return;
      s0[k] = -9; clos[k] = 1; nb[k] = 9; tete[k] = 8;
      for (i = 0; i < 9; i++) { f = i / 4 - 1; g = sqrt(1 - f * f * 0.90); sm[k] = i * 0.085; ecrire(k, i, x + ax * l * f, y, z + az * l * f, ux + ax * ouvre * f, uy * (0.55 + 0.45 * g), uz + az * ouvre * f, e * g, vie, 1, t); lie[k * NC + i] = i ? 1 : 0; }
    };
    L.maj = function (cam) {
      var t = A.temps.value, k, i, j, q, q0, o = 0, n, a, a0, u, v, h, l, x, y, z, vif, tx = 0, ty = 0, tz = 1;
      for (k = 0; k < NR; k++) { if (cle[k] < 0) { loin[k] = -1; continue; } u = (k * NC + tete[k]) * E; a = D[u] - cam.x; q = D[u + 2] - cam.z; loin[k] = a * a + q * q; }
      /* du fond vers l’avant ; l’ordre change peu */
      for (i = 1; i < NR; i++) { k = rang[i]; a = loin[k]; j = i - 1; while (j >= 0 && loin[rang[j]] < a) { rang[j + 1] = rang[j]; j--; } rang[j + 1] = k; }
      for (q = 0; q < NR; q++) {
        k = rang[q]; if (cle[k] < 0) continue;
        if (!vive[k] && !clos[k]) {                                          /* la roue ne fend plus rien : le bord s’amincit sur trois colonnes */
          clos[k] = 1; for (i = 0; i < 3 && i < nb[k]; i++) { u = (k * NC + (tete[k] - i + NC) % NC) * E; a = i * 0.36; D[u + 7] *= a; D[u + 5] *= 0.4 + 0.6 * a; }
        }
        vive[k] = 0;
        /* MI : où est chaque colonne à mi-hauteur (q = 0,62), comme le fait le nuanceur ; la bande va de la colonne d’avant à celle d’après */
        n = nb[k]; vif = false; j = -1; a0 = 9; v = D[(k * NC + tete[k]) * E + 15] > 0.5 ? 0.55 : 1.25;
        for (i = 0; i < n; i++) {
          u = k * NC + (tete[k] - n + 1 + i + NC * 2) % NC; a = t - ne[u]; if (a < 0) a = a < -9 ? a + 7200 : 0; a = max(0, a - 0.023); q0 = (1 - exp(-v * a)) / v; u *= E;
          mx[i] = D[u] + D[u + 4] * 0.4786 * q0; my[i] = D[u + 1] + (D[u + 5] * 0.8085 + 9.81 / v) * q0 - 9.81 / v * a; mz[i] = D[u + 2] + D[u + 6] * 0.4786 * q0;
        }
        for (i = 0; i < n; i++) {
          u = k * NC + (tete[k] - n + 1 + i + NC * 2) % NC; a = t - ne[u]; if (a < 0) a = a < -9 ? a + 7200 : 0;
          h = i && lie[u] ? i - 1 : i; l = i < n - 1 && lie[k * NC + (u % NC + 1) % NC] ? i + 1 : i; x = mx[l] - mx[h]; y = my[l] - my[h]; z = mz[l] - mz[h]; q0 = x * x + y * y + z * z;
          if (q0 > 1e-6) { q0 = 1 / sqrt(q0); tx = x * q0; ty = y * q0; tz = z * q0; }
          D[u * E + 12] = tx; D[u * E + 13] = ty; D[u * E + 14] = tz;
          if (a < D[u * E + 9]) {
            vif = true;
            if (i && lie[u] && o < MX) { v = o * E * 2; d.set(vue(j), v); d[v + 3] = a0; d.set(vue(u), v + E); d[v + E + 3] = a; o++; }
          }
          j = u; a0 = a;
        }
        if (!vif) { if (cle[k] < DV * 8) de[cle[k]] = -1; cle[k] = -1; nb[k] = 0; }
      }
      L.n = o; L.triangles = o * (RG - 1) * 2; geo.instanceCount = o; mesh.visible = o > 0;
      if (o) { portee.count = o * E * 2; ibuf.updateRanges[0] = portee; ibuf.needsUpdate = true; }
    };
    /* une fenêtre sur chaque colonne, taillée une fois : rien à créer en roulant */
    var vues = []; for (i = 0; i < NR * NC; i++) vues.push(D.subarray(i * E, i * E + E));
    function vue(i) { return vues[i]; }
    L.amorcer = function () { if (geo.instanceCount) return; for (var k = 0; k < E * 2; k++) d[k] = 0; d[9] = d[E + 9] = 1; portee.count = E * 2; ibuf.updateRanges[0] = portee; ibuf.needsUpdate = true; geo.instanceCount = 1; mesh.visible = true; };      /* une bande sans largeur */
    L.vider = function () { for (var k = 0; k < NR; k++) { cle[k] = -1; nb[k] = 0; } de.fill(-1); L.n = L.triangles = 0; geo.instanceCount = 0; mesh.visible = false; };
    L.detruire = function () { A.scene.remove(mesh); geo.dispose(); mat.dispose(); cible.dispose(); };
    L.cible = cible;
    return L;
  }

  /* ================================================================== 7. les traces sur le sol dur : un ruban, un appel */
  /*
   * Chaque roue garde sur elle un peu de l’eau et de la terre qu’elle vient de traverser ; le sol dur les reçoit, de moins en moins. Sur un sol meuble et sec, l’eau seule
   * marque, derrière les roues arrière ; l’ornière, elle, vient du sol. Un segment tous les 18 cm environ, posé sur le relief ; l’âge s’efface dans le nuanceur, sans rien renvoyer.
   */
  function Traces(A) {
    var THREE = A.THREE, N = A.Q.traces, X0 = A.S.x0, Z0 = A.S.z0, pos = new Float32Array(N * 12), par = new Float32Array(N * 16), uv = new Float32Array(N * 8), cou = new Uint8Array(N * 16), nor = new Float32Array(N * 12), ix = new Uint16Array(N * 6), k, T = { pose: 0, octets: 0, triangles: 0 }, suivant = 0, bas = 1e9, hautM = -1, nb = 1e9, nh = -1, plein = false;
    for (k = 0; k < N; k++) { ix[k * 6] = k * 4; ix[k * 6 + 1] = k * 4 + 1; ix[k * 6 + 2] = k * 4 + 2; ix[k * 6 + 3] = k * 4 + 2; ix[k * 6 + 4] = k * 4 + 1; ix[k * 6 + 5] = k * 4 + 3; }
    for (k = 0; k < N * 4; k++) nor[k * 3 + 1] = 1;
    var geo = new THREE.BufferGeometry(), at = [];
    function attr(nom, d, t, norme) { var a = new THREE.BufferAttribute(d, t, norme); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(nom, a); at.push({ a: a, t: t * 4, p: { start: 0, count: 0 } }); }
    attr('position', pos, 3); attr('normal', nor, 3); attr('uv', uv, 2); attr('aTr', par, 4); attr('aCo', cou, 4, true); geo.setIndex(new THREE.BufferAttribute(ix, 1)); geo.setDrawRange(0, 0);
    var u = A.temps, mat = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, premultipliedAlpha: true });
    mat.onBeforeCompile = function (sh) {
      sh.uniforms.uTr = u;
      sh.vertexShader = 'attribute vec4 aTr; attribute vec4 aCo; varying vec4 vTr; varying vec4 vCo; varying vec2 vTu;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTr = aTr; vCo = aCo; vTu = uv;');
      sh.fragmentShader = 'uniform highp float uTr; varying vec4 vTr; varying vec4 vCo; varying vec2 vTu;\n' + sh.fragmentShader
        /* sculpture du pneu : des pavés en chevron ; vTr : naissance, terre, eau, largeur */
        .replace('#include <map_fragment>', [
          ' float ag = uTr - vTr.x; if ( ag < -1.0 ) ag += 7200.0; float fy = fract( vTu.y * 5.6 + 0.9 * abs( vTu.x - 0.5 ) ), px = fwidth( vTu.y ) * 5.6;',
          ' float pav = mix( smoothstep( 0.10, 0.24, fy ) * ( 1.0 - smoothstep( 0.66, 0.80, fy ) ), 0.6, smoothstep( 0.25, 0.9, px ) ) * smoothstep( 0.0, 0.10, vTu.x ) * ( 1.0 - smoothstep( 0.90, 1.0, vTu.x ) );',
          ' float gr = fract( sin( dot( floor( vTu * vec2( 9.0, 42.0 ) ), vec2( 12.99, 78.23 ) ) ) * 43758.5 ); gr = mix( gr, 0.5, smoothstep( 0.02, 0.06, px * 0.2 ) );',
          ' float te = vTr.y * mix( 0.35, 1.0, pav ) * ( 0.62 + 0.76 * gr ) * ( 1.0 - smoothstep( 24.0, 60.0, ag ) );',
          ' float bo = smoothstep( 0.0, 0.16, vTu.x ) * ( 1.0 - smoothstep( 0.84, 1.0, vTu.x ) ), ea = vTr.z * bo * ( 0.70 + 0.30 * pav ) * exp( - ag * 0.028 ) * ( 1.0 - smoothstep( 60.0, 95.0, ag ) );',
          ' te = clamp( te, 0.0, 0.85 ); ea = clamp( ea * 0.56, 0.0, 0.60 );',
          ' diffuseColor = vec4( vCo.rgb * vCo.rgb, te + ea - te * ea );', ' float partT = te / max( diffuseColor.a, 1e-3 );'].join('\n'))
        /* l’eau assombrit (noir), la terre recouvre */
        .replace('#include <premultiplied_alpha_fragment>', ' gl_FragColor.rgb *= gl_FragColor.a * partT;');
    };
    A.habiller(mat, { colle: 0.0035 });
    var mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.receiveShadow = true; mesh.renderOrder = 150; mesh.visible = false; mesh.name = 'traces de pneus'; A.scene.add(mesh);
    T.octets = N * (12 * 4 * 2 + 32 + 64 + 16);
    /* au ras du sol ; un peu plus haut là où le pneu touche une bosse que le bord du ruban ignore */
    function haut(x, z, y) { var h = A.S.hauteur(x, z, y); return h + 0.008 + min(0.035, max(0, y - 0.06 - h)); }
    /* un segment de (ax, az) à (bx, bz) ; terre, eau : 0..1 au départ et à l’arrivée ; s : abscisse le long de la trace */
    T.poser = function (ax, ay, az, bx, by, bz, larg, s0, s1, t0, t1, e0, e1, r, g, b, lx, lz, dernier) {
      var dx = bx - ax, dz = bz - az, l = sqrt(dx * dx + dz * dz); if (l < 1e-3) return -1;
      var nx = -dz / l * larg * 0.5, nz = dx / l * larg * 0.5, k = suivant, p = k * 12, q = k * 16, o = k * 8, i, h = haut;
      suivant = (suivant + 1) % N; if (!suivant) plein = true;
      /* le bord de départ reprend celui du segment d’avant : le ruban ne se coupe pas dans les virages */
      if (dernier >= 0) for (i = 0; i < 6; i++) pos[p + i] = pos[dernier * 12 + 6 + i];
      else { pos[p] = ax - nx; pos[p + 2] = az - nz; pos[p + 1] = h(ax - nx, az - nz, ay); pos[p + 3] = ax + nx; pos[p + 5] = az + nz; pos[p + 4] = h(ax + nx, az + nz, ay); }
      pos[p + 6] = bx - nx; pos[p + 8] = bz - nz; pos[p + 7] = h(bx - nx, bz - nz, by); pos[p + 9] = bx + nx; pos[p + 11] = bz + nz; pos[p + 10] = h(bx + nx, bz + nz, by);
      for (i = 0; i < 4; i++) { par[q + i * 4] = u.value; par[q + i * 4 + 1] = i < 2 ? t0 : t1; par[q + i * 4 + 2] = i < 2 ? e0 : e1; par[q + i * 4 + 3] = larg; uv[o + i * 2] = i & 1; uv[o + i * 2 + 1] = i < 2 ? s0 : s1; cou[q + i * 4] = sqrt(r) * 255; cou[q + i * 4 + 1] = sqrt(g) * 255; cou[q + i * 4 + 2] = sqrt(b) * 255; cou[q + i * 4 + 3] = 255; }
      if (k < nb) nb = k; if (k > nh) nh = k; T.pose++;
      return k;
    };
    T.maj = function () {
      if (nh < 0) { if (!T.triangles) mesh.visible = false; return; }
      /* ce qui n’a pas encore été envoyé (une image sautée) reste à envoyer */
      if (at[0].a.updateRanges.length) { bas = min(bas, nb); hautM = max(hautM, nh); } else { bas = nb; hautM = nh; }
      for (var i = 0; i < at.length; i++) { if (i === 1) continue; var q = at[i]; q.p.start = bas * q.t; q.p.count = (hautM - bas + 1) * q.t; q.a.updateRanges[0] = q.p; q.a.needsUpdate = true; }
      nb = 1e9; nh = -1; T.triangles = (plein ? N : suivant) * 2; geo.setDrawRange(0, T.triangles * 3); mesh.visible = true;
    };
    T.objet = mesh; T.amorcer = function () { if (T.triangles) return; geo.setDrawRange(0, 3); mesh.visible = true; };          /* trois sommets confondus : rien ne se voit */
    T.detruire = function () { A.scene.remove(mesh); geo.dispose(); mat.dispose(); };
    return T;
  }

  /* ================================================================== 8. ce que fait chaque roue */
  /* les cotes de la machine, d’après sa fiche (quad-physique.js) ; sans fiche, celles d’un quad utilitaire */
  var FICHE = { rayon: [0.33, 0.33], largeur: [0.205, 0.255], gabarit: { l: 2.12, L: 1.20 }, garde: 0.29 };
  function fiche(v) { var F = GG.sim.quadPhysique && GG.sim.quadPhysique.VEHICULES; return F && F[v.id] || FICHE; }
  function Roues(A) {
    var S = A.S, NAT = GG.sim.quadSol.NATURES, nN = NAT.length, Q = A.Q, P = A.grains, T = A.traces, O = A.ondes, B = A.lames, R = {}, k, i;
    /* la table du sol, relue ici une fois : couleurs linéaires et débits */
    var coul = new Float32Array(nN * 3), semelle = new Float32Array(nN * 3), pous = new Float32Array(nN), ecl = new Float32Array(nN), pier = new Float32Array(nN), mot = new Float32Array(nN), feu = new Float32Array(nN), sab = new Float32Array(nN), dur = new Uint8Array(nN);
    /* la table a la terre brune. Les marnes de l’Estéron sont grises, et tout ce qui en vole ; la vase de l’Estérel est rouge, comme ses rochers (la saleté fait de même, quad-modeles.js) */
    var gris = S.id === 'esteron', limon = gris ? [1.06, 1.0, 0.90] : S.id === 'esterel' ? [1.62, 0.87, 0.72] : null, e, voie = {}, mq = A.monde.quad && A.monde.quad.vase, kb = 0;
    for (k = 0; k < nN; k++) {
      var n = NAT[k], c = n.couleur || [150, 130, 100]; for (i = 0; i < 3; i++) coul[k * 3 + i] = lin(c[i]);
      i = 0.2126 * coul[k * 3] + 0.7152 * coul[k * 3 + 1] + 0.0722 * coul[k * 3 + 2]; if (limon && (gris || n.id === 'boue')) for (e = 0; e < 3; e++) coul[k * 3 + e] += (i * limon[e] - coul[k * 3 + e]) * (gris ? 0.6 : 1);
      if (n.id === 'boue') kb = k; if (mq && n.id === 'boue') for (e = 0; e < 3; e++) coul[k * 3 + e] = 0.80 * mq[0][e] + 0.20 * mq[1][e];                                       /* celle que peint quad-decor.js (BOUES) : quatre parts de vase, une d’eau brune */
      semelle[k * 3] = 0.5 * (coul[k * 3] + i * 1.10); semelle[k * 3 + 1] = 0.5 * (coul[k * 3 + 1] + i); semelle[k * 3 + 2] = 0.5 * (coul[k * 3 + 2] + i * 0.80);   /* ce que le pneu en garde : plus terne */
      pous[k] = n.poussiere || 0; ecl[k] = n.eclat || 0; dur[k] = n.dur ? 1 : 0; pier[k] = PIERRES[n.id] === undefined ? (n.dur ? 0.2 : 0.1) : PIERRES[n.id]; mot[k] = MOTTES[n.id] === undefined ? (n.dur ? 0 : 0.3) : MOTTES[n.id]; feu[k] = FEUILLES[n.id] || 0; sab[k] = SABOT[n.id] === undefined ? (n.dur ? 0.4 : 0) : SABOT[n.id];
    }
    var croute = mq ? [mq[0][0] * 1.25, mq[0][1] * 1.25, mq[0][2] * 1.25] : [0.095, 0.062, 0.038];                                       /* ce que le pneu en repose plus loin, à demi sec */
    /* mémoire par véhicule et par roue : débits en attente, eau et terre collées, dernière trace */
    var qui = new Array(DV), vu = new Float64Array(DV), W = [], evs = [];
    for (k = 0; k < DV; k++) { qui[k] = null; evs.push(new Float64Array(12)); for (i = 0; i < 4; i++) W.push({ pj: 0, pw: 0, ps: 0, pv: 0, pd: 0, pc: 0, pb: 0, pg: 0, pf: 0, pm: 0, pr: 0, eau: 0, terre: 0, tr: 0.4, tg: 0.3, tb: 0.2, tx: 0, ty: 0, tz: 0, ts: 0, pose: false, dernier: -1, te: 0, tt: 0, le: 0, lt: 0, hum: 0.2, th: 0, vase: 0, hy: 0, chute: 0, vol: 0, mare: 0, ray: 0.32, so: {} }); }
    var ech = new Float32Array(DV), frot = new Float32Array(DV), seche = new Float32Array(DV), moite = new Float32Array(DV), bord = new Float32Array(DV), nEv = new Uint8Array(DV);

    function place(v) {
      var k, j = 0, t = A.temps.value, w;
      for (k = 0; k < DV; k++) if (qui[k] === v) { vu[k] = t; return k; }
      for (k = 1; k < DV; k++) if (qui[j] && (!qui[k] || vu[k] < vu[j])) j = k;                          /* une place libre, sinon la plus ancienne */
      qui[j] = v; vu[j] = t; ech[j] = frot[j] = seche[j] = moite[j] = bord[j] = 0; for (k = 0; k < 12; k++) evs[j][k] = 0;
      for (k = 0; k < 4; k++) { w = W[j * 4 + k]; w.pj = w.pw = w.ps = w.pv = w.pd = w.pc = w.pb = w.pg = w.pf = w.pm = w.pr = w.eau = w.terre = w.th = w.le = w.lt = w.vase = w.hy = w.chute = w.vol = w.mare = 0; w.pose = false; w.dernier = -1; w.ray = fiche(v).rayon[k >> 1] - 0.012; }
      return j;
    }
    /* repère du véhicule, tiré de son quaternion : avant (−z), droite (+x), haut */
    var av = { x: 0, y: 0, z: -1 }, dr = { x: 1, y: 0, z: 0 }, hv = { x: 0, y: 1, z: 0 };
    function repere(v) {
      var q = v.q; if (!q) { var c = (v.cap || 0) * PI / 180; av.x = sin(c); av.y = 0; av.z = -cos(c); dr.x = cos(c); dr.y = 0; dr.z = sin(c); return; }
      var x = q.x, y = q.y, z = q.z, w = q.w;
      dr.x = 1 - 2 * (y * y + z * z); dr.y = 2 * (x * y + w * z); dr.z = 2 * (x * z - w * y); hv.x = 2 * (x * y - w * z); hv.y = 1 - 2 * (x * x + z * z); hv.z = 2 * (y * z + w * x); av.x = -2 * (x * z + w * y); av.y = -2 * (y * z - w * x); av.z = -(1 - 2 * (x * x + y * y));
    }

    R.roue = function (i, r, v) {
      var dt = A.dt; if (!(dt > 0) || !r) return;
      var s = place(v), w = W[s * 4 + i], cam = A.cam, dx = r.x - cam.x, dz = r.z - cam.z, d2 = dx * dx + dz * dz, loin = d2 > 160 * 160;
      if (i === 0) { repere(v); if (!loin) { moteur(s, v, dt); racler(s, v, dt); } evenements(s, v); }
      if (loin) { w.pose = false; w.dernier = -1; return; }
      var c = cos(r.braquage || 0), b = sin(r.braquage || 0), fx = av.x * c + dr.x * b, fy = av.y * c + dr.y * b, fz = av.z * c + dr.z * b;      /* direction de la roue */
      var nx = r.nx || 0, ny = r.ny === undefined ? 1 : r.ny, nz = r.nz || 0, px = r.px, py = r.py, pz = r.pz, t = r.nature | 0, vv = v.v || av, V = sqrt(vv.x * vv.x + vv.z * vv.z), n, a, e, k;
      if (px === undefined || !r.contact) { px = r.x; py = r.y - w.ray; pz = r.z; }                    /* en l’air, le point publié est l’ancien */
      if (t < 0 || t >= nN) t = 0;
      var ray = sqrt((r.x - px) * (r.x - px) + (r.y - py) * (r.y - py) + (r.z - pz) * (r.z - pz)); if (!(ray > 0.18 && ray < 0.55)) ray = w.ray;
      var touche = r.contact, enf = r.enfonce || 0; if (touche) w.ray = ray;
      var ban = (r.omega || 0) * ray;                                         /* vitesse de la bande de roulement */
      /* glissement du crampon sur le sol : vitesse de la roue moins celle de la bande */
      var gx = vv.x - ban * fx, gy = vv.y - ban * fy, gz = vv.z - ban * fz, gn = gx * nx + gy * ny + gz * nz; gx -= gn * nx; gy -= gn * ny; gz -= gn * nz;
      var gl = sqrt(gx * gx + gy * gy + gz * gz), ch = borne((r.charge || 0) / 1000, 0, 2.2), larg = fiche(v).largeur[i >> 1], q = Q.debit, sx = dr.x, sz = dr.z, cote = (i & 1) ? 1 : -1;
      var yE = A.surfaceEau(px, pz), prof = yE > -1e8 ? yE - py : -1, u, h, bx; if (prof <= 0 && r.eau > 0) prof = r.eau * 2 * ray;
      w.th -= dt; if (w.th <= 0 && touche) { w.th = 0.12 + 0.05 * al(); S.sonde(px, pz, w.so, py); w.hum = humide(w.so);
        /* la flaque que dessine le sol (quad-decor.js, flaque) : même creux, sur deux cercles à 30 et à 81 cm, et même humidité ; hors des pistes, il lui faut un sol plus plat */
        w.mare = 0; h = S.humidite || 0; u = max(w.hum, h);
        if (V > 2 && u > 0.36 && ny > 0.955) {
          for (a = 0, n = 0; n < 8; n++) { e = n < 4 ? 0.30 : 0.81; bx = n * 1.5708 + (n < 4 ? 0 : 0.7854); S.sonde(px + cos(bx) * e, pz + sin(bx) * e, A.so, py); a += (A.so.h - w.so.h) * (n < 4 ? 1.5 : 0.8); }
          a = lisse(0.24, 0.36, a + (u - 0.56) * 0.5) * lisse(0.36, 0.56, u) * max(lisse(0.62, 0.75, w.so.m), lisse(0.15, 0.35, h));
          if (a > 0) w.mare = a * (S.pistePres(px, pz, 4, voie) && abs(voie.ecart) < voie.largeur * 0.5 + 0.2 ? lisse(0.955, 0.985, ny) : lisse(0.990, 0.998, ny));
        }
        /* au bord d’une mare ou d’un gué, la piste a bu : elle ne poudroie plus trois mètres avant, et guère mieux six mètres après. Celle d’une mare est couverte d’éclaboussures : la terre qu’on y arrache est brune (bord) */
        if (i < 2 && V > 1) { a = px + vv.x / V * 3.4; e = pz + vv.z / V * 3.4; n = A.so; S.sonde(a, e, n, py); if (NAT[n.t | 0] && NAT[n.t | 0].id === 'boue') bord[s] = moite[s] = 1; else if (A.surfaceEau(a, e) > n.h + 0.02) moite[s] = 1; }
      }
      if (i === 0) { a = exp(-V * dt / 6); moite[s] *= a; bord[s] *= a; a = lisse(0.15, 0.55, S.humidite || 0); if (moite[s] < a) moite[s] = a; }      /* après la pluie, plus rien ne poudroie, pas même une piste empierrée, si vite égouttée */
      var hum = w.hum, sec = 1 - lisse(0.22, 0.62, hum); if (prof > 0) sec = 0;

      /* ---- dans l’eau */
      if (prof > 0.012) {
        var pk = min(1, prof / (1.3 * ray)), Vw, ux, uz, cz = A.cour; S.courant(px, pz, cz); ux = vv.x - cz.x; uz = vv.z - cz.z; Vw = sqrt(ux * ux + uz * uz);
        if (O) { if (Vw > 0.15) O.pousser(px + ux / Vw * ray * 0.55, pz + uz / Vw * ray * 0.55, ux / Vw, uz / Vw, min(0.17, 0.034 * Vw) * (0.35 + 0.65 * pk) * (dt * 30), 0.21, min(0.50, 0.034 * max(0, Vw - 1.2) * max(0, Vw - 1.2)) * (0.35 + 0.65 * pk) * (dt * 30), min(0.15, 0.030 * Vw * Vw)); if (gl > 0.8) O.pousser(px - fx * 0.2, pz - fz * 0.2, -fx * (ban > 0 ? 1 : -1), -fz * (ban > 0 ? 1 : -1), min(0.05, gl * 0.008) * (dt * 30), 0.26, min(0.4, gl * 0.07) * (dt * 30)); }
        /* le pneu fend l’eau et la jette de côté, en avant et vers le haut : des nappes nées à la ligne d’eau, puis des gerbes, puis des gouttes */
        if (Vw > 1.2) {
          /* au-delà de 5 m/s, tout grandit d’un coup ; et rien ne naît dans le plan de la roue : l’eau s’ouvre à côté du pneu */
          var fort = lisse(3.8, 7.0, Vw), bo = larg * 0.5 + 0.07;
          e = pk * lisse(1.2, 6.5, Vw); u = (0.60 + 0.40 * pk) * (1.0 + 0.40 * Vw) * (1 + 0.36 * fort);
          h = sqrt(max(0.004, prof * (2 * ray - prof))) * 0.6 / Vw;                  /* l’eau s’ouvre là où l’avant du pneu la touche */
          fendre(s, i, cote, px + ux * h, yE, pz + uz * h, sx, sz, larg * 0.5 + 0.02, vv, 0.30, 0.25 + 0.52 * Vw, (0.62 + 0.38 * pk) * (0.30 + 0.80 * Vw), (0.45 + 0.55 * pk) * lisse(1.0, 4.5, Vw) * (i < 2 ? 1 : 0.75), 0.42 + 0.115 * Vw, 0);
          w.pv += dt * q * (i < 2 ? 1 : 0.7) * 40 * sqrt(e) * lisse(1.2, 3, Vw) * (1 + 0.25 * fort);
          while (w.pv >= 1) {
            w.pv--; k = al() < 0.62 ? cote : -cote; n = Vw * (0.16 + 0.48 * al()) * (1 + 0.22 * fort); h = al() * dt; bx = bo + 0.14 * al();
            P.naitre(G.GERBE, px + sx * k * bx + fx * ray * 0.2 - vv.x * h, yE + 0.06, pz + sz * k * bx + fz * ray * 0.2 - vv.z * h, vv.x * (0.22 + 0.35 * al()) + sx * k * n, u * (0.55 + 0.85 * al()), vv.z * (0.22 + 0.35 * al()) + sz * k * n, 0.50 + 0.45 * al(), 0.07 + 0.04 * al(), (0.22 + 0.042 * Vw) * (0.7 + 0.7 * al()) * (1 + 0.45 * fort), 0.93, 0.965, 0.975, 0.70 + 0.30 * e);
          }
          w.pg += dt * q * 70 * e * (i < 2 ? 1 : 0.7);
          while (w.pg >= 1) {
            w.pg--; k = al() < 0.6 ? cote : -cote; n = Vw * (0.18 + 0.62 * al());
            P.naitre(G.GOUTTE, px + sx * k * bo + fx * ray * (al() - 0.2), yE + 0.03, pz + sz * k * bo + fz * ray * (al() - 0.2), vv.x * (0.2 + 0.5 * al()) + sx * k * n, u * (0.5 + 1.0 * al()), vv.z * (0.2 + 0.5 * al()) + sz * k * n, 1.3, 0.0032 + 0.0075 * al() * al(), 0, 0.95, 0.975, 0.985, 0.80);
          }
          /* un voile de bruine reste derrière, quand on entre vite */
          w.ps += dt * q * 9 * e * lisse(3.5, 9, Vw);
          while (w.ps >= 1) { w.ps--; P.naitre(G.BRUINE, px + al2() * 0.3, yE + 0.25 + 0.3 * al(), pz + al2() * 0.3, vv.x * 0.45 + al2() * 0.8, 1.1 + al(), vv.z * 0.45 + al2() * 0.8, 0.8 + 0.7 * al(), 0.20, 0.70 + 0.35 * al(), 0.90, 0.94, 0.96, 0.26 * e); }
        }
        w.eau = 1; w.terre *= exp(-dt * 3); w.pose = false; w.dernier = -1;
        if (gl > 1.2) eclabousse(w, px, max(py + 0.05, yE), pz, fx, fz, sx, sz, ban, gl, dt * q * 40 * min(1, gl / 6) * pk);
      }
      if (!touche) { w.vol += dt; w.chute = w.hy ? borne((w.hy - r.y) / dt, 0, 5) : 0; w.hy = r.y; w.pose = false; w.dernier = -1; if (w.eau > 0.3 && prof < 0) egoutte(w, r, ray, larg, vv, fx, fy, fz, ban, dt); return; }

      /* ---- la poussière : ce que la roue tasse en roulant, et bien plus ce qu’elle gratte en glissant. Deux temps : un jet serré au ras de la roue,
         puis le nuage qui s’ouvre, traîne et part au vent. Quand il emplit déjà l’image, on en fait moins */
      /* un pneu qui sort de la vase en garde sur lui une vingtaine de mètres, et de l’eau une dizaine : il colle, il ne poudroie pas */
      var vase = NAT[t].id === 'boue'; if (vase) w.vase = 1; else w.vase *= exp(-V * dt / 11); var colle = 1 - lisse(0.20, 0.55, w.vase); sec *= colle * (1 - 0.88 * lisse(0.05, 0.6, w.eau)) * (1 - lisse(0.12, 0.50, moite[s]));
      var pp = (pous[t] + (dur[t] ? 0.22 * w.terre : 0)) * sec;
      /* le remous des deux trains balaie toute la largeur de la piste : derrière, la plus poussiéreuse des natures traversées compte pour 70 % */
      if (i === 0) seche[s] *= exp(-dt / 0.3); if (pp > seche[s]) seche[s] = pp; if (i > 1 && prof < 0.01) pp = max(pp, 0.7 * seche[s] * colle);
      if (pp > 0.012 && prof < 0.01) {
        e = 1.25 * pp * (0.95 * lisse(1.6, 12, V) * (0.55 + 0.45 * min(1.4, V / 11)) + 0.95 * min(1, gl / 4.5)) * (0.45 + 0.55 * min(1.3, ch)) * (i < 2 ? 0.40 : 1);
        a = min(1, e * 1.25); n = min(5.5, gl * 0.36); k = 1 / (1 + 0.30 * max(0, P.surface - 3.0));
        bx = ban >= 0 ? -fx : fx;
        var gu = gl > 0.4 ? 1 / gl : 0, bz = ban >= 0 ? -fz : fz, cr = coul[t * 3] * 0.70 + 0.27, cv = coul[t * 3 + 1] * 0.70 + 0.245, cb = coul[t * 3 + 2] * 0.70 + 0.205, jx = gx * gu * n * 0.8 + bx * 0.7, jz = gz * gu * n * 0.8 + bz * 0.7, ra;
        k *= lisse(0.015, 0.14, e); w.pd += dt * q * (d2 > 60 * 60 ? 0.45 : 1) * 42 * sqrt(e) * k; w.pj += dt * q * (d2 > 45 * 45 ? 0 : 1) * 38 * sqrt(e) * k;
        while (w.pj >= 1) {
          w.pj--; u = al() * dt; ra = 0.12 + 0.08 * al(); h = 0.52 + 0.26 * al();
          P.porter(P.naitre(G.POUSSIERE, px + bx * 0.16 + sx * al2() * larg * 0.6 - vv.x * u, py + 0.06 + 0.10 * al(), pz + bz * 0.16 + sz * al2() * larg * 0.6 - vv.z * u, jx * (0.5 + al()) + vv.x * h + al2() * 0.6, 0.35 + 1.1 * al() * (0.4 + a) + 0.12 * n, jz * (0.5 + al()) + vv.z * h + al2() * 0.6,
            (0.60 + 0.60 * al()) * (0.8 + 0.4 * a), ra, 0.42 + 0.38 * al() + 0.05 * n, cr, cv, cb, min(0.85, (0.24 + 0.46 * a) * (0.6 + 0.7 * al()))), vv.x * h, vv.z * h);
        }
        while (w.pd >= 1) {
          w.pd--; u = al() * dt; ra = 0.34 + 0.24 * al(); h = 0.38 + 0.40 * al();
          P.porter(P.naitre(G.POUSSIERE, px + bx * 0.30 + al2() * 0.24 - vv.x * u, py + 0.14 + 0.18 * al(), pz + bz * 0.30 + al2() * 0.24 - vv.z * u, jx * (0.3 + 0.7 * al()) + vv.x * h + al2() * 1.1, 0.40 + 2.2 * al() * al() * (0.5 + a) + 0.10 * n, jz * (0.3 + 0.7 * al()) + vv.z * h + al2() * 1.1,
            (1.8 + 2.4 * al()) * (0.65 + 0.70 * a), ra, (0.95 + 1.05 * al()) * (0.72 + 0.62 * a) + 0.022 * V, cr, cv, cb, min(0.85, (0.20 + 0.46 * a) * (0.6 + 0.7 * al()))), vv.x * h, vv.z * h);
        }
        /* le voile : ce qui reste en l’air bien après le passage, et que le vent emmène */
        w.pw += dt * q * (d2 > 80 * 80 ? 0 : 1) * 7 * e * k;
        while (w.pw >= 1) {
          w.pw--; u = al() * dt; h = 0.28 + 0.22 * al();
          P.porter(P.naitre(G.POUSSIERE, px + bx * 0.6 + al2() * 0.3 - vv.x * u, py + 0.45 + 0.35 * al(), pz + bz * 0.6 + al2() * 0.3 - vv.z * u, jx * 0.4 + vv.x * h + al2(), 0.55 + 0.7 * al(), jz * 0.4 + vv.z * h + al2(), 5.0 + 4.5 * al(), 0.55, (2.0 + 1.6 * al()) * (0.7 + 0.5 * a), cr, cv, cb, 0.16 + 0.26 * a), vv.x * h, vv.z * h);
        }
      }
      /* Au bord d’une mare, la physique dit encore « terre » sous une roue déjà dans la vase, et un pneu qui en sort en est plein sur une dizaine de mètres : ce qu’ils jettent a la couleur de la vase, pas celle du
         calcaire d’à côté. Sinon des miettes crème jaillissaient au beau milieu de la boue */
      var sale = vase || w.so.t === kb ? 1 : lisse(0.15, 0.70, max(bord[s], max(max(W[s * 4].vase, W[s * 4 + 1].vase), max(W[s * 4 + 2].vase, W[s * 4 + 3].vase)))), net = 1 - sale, tb = sale > 0.5 ? kb : t;
      var cr1 = sale > 0.5 ? -coul[tb * 3] : coul[tb * 3];                     /* rouge négatif : la vase garde sa couleur, sans la teinte que la photo donne aux autres terres */
      /* ---- cailloux et mottes : seulement si le crampon arrache */
      if (gl > 1.1 && prof < 0.05) {
        e = lisse(1.1, 7, gl) * (0.4 + 0.6 * min(1.4, ch));
        w.pc += dt * q * 70 * e * pier[t]; w.pb += dt * q * 40 * e * mot[t];
        while (w.pc >= 1) { w.pc--; a = al(); a = a < 0.6 ? 0.0025 + 0.0045 * al() : 0.006 + 0.014 * al() * al() + 0.004 * pier[t]; k = 0.75 + 0.4 * al(); jet(G.CAILLOU, px, py, pz, gx, gy, gz, gl, sx, sz, a, coul[t * 3] * k, coul[t * 3 + 1] * k, coul[t * 3 + 2] * k, larg, vv); }
        while (w.pb >= 1) { w.pb--; a = 0.45 + 0.35 * al(); jet(G.MOTTE, px, py, pz, gx, gy, gz, gl, sx, sz, 0.008 + 0.026 * al() * al(), cr1 * a, coul[tb * 3 + 1] * a, coul[tb * 3 + 2] * a, larg, vv); }
      }
      /* lancé, le pneu fait sauter les graviers même sans patiner : quelques-uns, bas, qui retombent derrière lui */
      else if (V > 5 && prof < 0 && pier[t] > 0.2 && d2 < 40 * 40) {
        k = lisse(5, 15, V); w.pc += dt * q * 36 * pier[t] * k * (i < 2 ? 0.5 : 1) * (1 - 0.6 * hum);
        while (w.pc >= 1) { w.pc--; a = al(); u = 0.75 + 0.4 * al(); n = 0.03 + 0.24 * al(); P.naitre(G.CAILLOU, px + sx * al2() * larg * 0.5, py + 0.02, pz + sz * al2() * larg * 0.5, vv.x * n + al2() * 1.1, 0.7 + 4.0 * a * a * k, vv.z * n + al2() * 1.1, 1.2 + 0.5 * al(), 0.0035 + 0.0110 * al() * al(), 0, coul[t * 3] * u, coul[t * 3 + 1] * u, coul[t * 3 + 2] * u, 1); }
      }
      /* ---- la boue : des paquets lourds et des gouttes, jetés par la bande de roulement ; un peu même sans patiner */
      e = ecl[t] * lisse(0.30, 0.85, hum); if (vase) e = max(e, 0.75);
      if (e > 0.02 && prof < 0.10) {
        a = e * (0.9 * lisse(0.8, 6, gl) + 0.30 * lisse(3, 12, abs(ban))) * (0.4 + 0.6 * min(1.4, ch)); w.pm += dt * q * (i < 2 ? 100 : 145) * (vase && gl > 0.8 ? 1.35 : 1) * a;
        while (w.pm >= 1) {
          w.pm--; n = al() * al(); a = vase ? 0.52 + 0.50 * al() : 0.60 + 0.35 * al(); k = al();
          if (gl > 0.8) {
            if (k < 0.45) gerbe(px, py, pz, gx, gy, gz, gl, sx, sz, cr1 * a, coul[tb * 3 + 1] * a, coul[tb * 3 + 2] * a, larg, vv, vase ? 1.25 : 1);
            else if (k < (vase ? 0.76 : 0.86)) jet(G.BOUE, px, py, pz, gx, gy, gz, gl, sx, sz, 0.004 + (vase ? 0.024 : 0.018) * n * n, cr1 * a, coul[tb * 3 + 1] * a, coul[tb * 3 + 2] * a, larg, vv);
            else jet(G.MOTTE, px, py, pz, gx, gy, gz, gl, sx, sz, vase ? 0.010 + 0.036 * n : 0.008 + 0.018 * n, cr1 * a, coul[tb * 3 + 1] * a, coul[tb * 3 + 2] * a, larg, vv);
          }
          else couronne(G.BOUE, r, ray, larg, vv, fx, fy, fz, ban, 0.005 + 0.013 * n, cr1 * a, coul[tb * 3 + 1] * a, coul[tb * 3 + 2] * a);
        }
      }
      if (vase && prof < 0.10 && gl > 1.4 && abs(ban) > 1.2) rideau(w, i, px, py + 0.55 * enf + 0.05, pz, fx, fz, sx, sz, cote, ban, vv, larg, lisse(1.4, 5.5, gl) * (0.5 + 0.5 * min(1.2, ch)), t, dt);
      /* ---- la vase franchie vite s’ouvre en deux, même sans patiner : une nappe brune de chaque côté de la roue, des paquets par-dessus, des gouttes plus loin. L’enfoncement et la vitesse la nourrissent */
      if (vase && prof < 0.10 && w.vol > 0.05) tomber(px, py + 0.7 * enf, pz, lisse(0.3, 2.4, w.chute), vv, V, coul[t * 3] * 1.2, coul[t * 3 + 1] * 1.2, coul[t * 3 + 2] * 1.2);
      w.vol = 0; w.hy = r.y;
      e = prof < 0.10 ? max(vase ? lisse(0.03, 0.14, enf) : 0, touche ? 0.5 * w.mare : 0) * lisse(1.8, 7.0, V) * (i < 2 ? 1 : 0.6) : 0;
      if (e > 0.02) {
        /* une flaque ordinaire gicle de la couleur que lui donne quad-decor.js, pas de celle de la vase ; sauf au bord d’une mare (« sale », plus haut) : une langue crème y jaillissait (toutes les lames partagent
           leur couleur, uVase) */
        var vh = 0.8 + 0.36 * V, br = sale * 1.2 * coul[kb * 3] + net * (0.45 * coul[t * 3] + 0.118), bv = sale * 1.2 * coul[kb * 3 + 1] + net * (0.45 * coul[t * 3 + 1] + 0.099), bb = sale * 1.2 * coul[kb * 3 + 2] + net * (0.45 * coul[t * 3 + 2] + 0.0715);
        fendre(s, i, cote, px + vv.x / V * ray * 0.5, py + 0.7 * enf, pz + vv.z / V * ray * 0.5, sx, sz, larg * 0.5 + 0.03, vv, 0.26, 0.30 + 0.40 * V, 0.50 + 0.50 * V, e, 0.50 + 0.085 * V, 1); B.vase.value.set(br, bv, bb, 0.55 * net); if (sale > 0.5) br = -br;
        w.pv += dt * q * 34 * e; w.pg += dt * q * 80 * e;
        while (w.pv >= 1) {
          w.pv--; a = 0.75 + 0.4 * al(); k = al() < 0.62 ? cote : -cote; n = V * (0.14 + 0.40 * al()); h = al() * dt; bx = larg * 0.5 + 0.05 + 0.12 * al();
          P.naitre(G.ECLATS, px + sx * k * bx + fx * ray * 0.2 - vv.x * h, py + 0.08, pz + sz * k * bx + fz * ray * 0.2 - vv.z * h, vv.x * (0.25 + 0.30 * al()) + sx * k * n, vh * (0.40 + 0.62 * al()), vv.z * (0.25 + 0.30 * al()) + sz * k * n, 0.50 + 0.40 * al(), 0.06 + 0.04 * al(), (0.10 + 0.015 * V) * (0.6 + 0.8 * al()), br * a, bv * a, bb * a, 1);
        }
        while (w.pg >= 1) {
          w.pg--; a = 0.75 + 0.4 * al(); k = al() < 0.6 ? cote : -cote; n = V * (0.16 + 0.60 * al()); u = al();
          P.naitre(G.BOUE, px + sx * k * larg * 0.6, py + 0.05, pz + sz * k * larg * 0.6, vv.x * (0.2 + 0.4 * al()) + sx * k * n, vh * (0.5 + 0.95 * al()), vv.z * (0.2 + 0.4 * al()) + sz * k * n, 1.4, 0.0035 + 0.013 * u * u * u, 0, br * a, bv * a, bb * a, 1);
        }
      }
      /* ---- feuilles et aiguilles, soulevées par le passage */
      if (feu[t] > 0 && prof < 0) {
        w.pf += dt * q * 26 * feu[t] * max(lisse(3, 11, V) * 0.55, lisse(0.8, 5, gl)) * (1 - 0.7 * hum);
        while (w.pf >= 1) { w.pf--; a = 0.6 + 0.8 * al(); P.naitre(G.FEUILLE, px + al2() * 0.25, py + 0.05, pz + al2() * 0.25, vv.x * 0.35 + al2() * 1.6 - (gl > 1 ? gx * 0.25 : 0), 1.0 + 2.2 * al(), vv.z * 0.35 + al2() * 1.6 - (gl > 1 ? gz * 0.25 : 0), 1.6 + 1.6 * al(), 0.024 + 0.026 * al(), 0, 0.27 * a, 0.165 * a, 0.070 * a, 1); }
      }
      if (w.eau > 0.3 && prof < 0) egoutte(w, r, ray, larg, vv, fx, fy, fz, ban, dt);

      /* ---- ce que la roue garde sur elle, et ce qu’elle laisse sur le sol dur */
      a = V * dt; if (prof < 0) w.eau *= exp(-a / (dur[t] ? 16 : 9)); 
      if (!dur[t]) { e = min(1, 0.16 * pp + 1.1 * ecl[t] * lisse(0.25, 0.75, hum) + (NAT[t].id === 'boue' ? 0.9 : 0)); w.terre += (e - w.terre) * min(1, a / 1.2); w.tr = semelle[t * 3] * (1 - 0.45 * hum); w.tg = semelle[t * 3 + 1] * (1 - 0.45 * hum); w.tb = semelle[t * 3 + 2] * (1 - 0.45 * hum); }
      else w.terre *= exp(-a / 11);
      /* au sortir de la vase, sur n’importe quel sol, c’est elle que le pneu repose : ses pavés bruns, de plus en plus maigres, sur une vingtaine de mètres */
      e = vase ? 0 : lisse(0.03, 0.45, w.vase); if (e > 0) { w.tr += (croute[0] - w.tr) * e; w.tg += (croute[1] - w.tg) * e; w.tb += (croute[2] - w.tb) * e; } var colle2 = dur[t] || i > 1 ? 0.95 * e : 0;
      if (T && prof < 0.01 && d2 < 90 * 90) {
        /* ce que le sol reçoit et montre : l’eau ne se voit pas sur un sol déjà mouillé, la terre seulement sur le dur ; sur le meuble, les roues arrière suffisent */
        h = dur[t] || i > 1 ? min(1, w.eau * 1.3) * (1 - lisse(0.38, 0.85, hum)) : 0; u = max(dur[t] ? w.terre : 0, colle2); e = min(1, a / 0.45); w.le += (h - w.le) * e; w.lt += (u - w.lt) * e;
        if (w.le > 0.045 || w.lt > 0.05) {
          if (!w.pose) { w.pose = true; w.dernier = -1; w.tx = px; w.ty = py; w.tz = pz; w.tt = w.te = 0; }
          else {
            dx = px - w.tx; dz = pz - w.tz; e = sqrt(dx * dx + dz * dz);
            if (e > 1.6) { w.tx = px; w.ty = py; w.tz = pz; w.dernier = -1; }
            else if (e > 0.17) { w.dernier = T.poser(w.tx, w.ty, w.tz, px, py, pz, larg * 0.94, w.ts, w.ts + e, w.tt, w.lt, w.te, w.le, w.tr, w.tg, w.tb, sx, sz, w.dernier); w.ts = (w.ts + e) % 1000; w.tx = px; w.ty = py; w.tz = pz; w.tt = w.lt; w.te = w.le; }
          }
        } else { w.pose = false; w.dernier = -1; }
      } else { w.pose = false; w.dernier = -1; w.le = w.lt = 0; }
    };

    /* les deux flancs d’une roue qui fend l’eau ou la vase : dehors en plein ; dedans, pour les roues avant seulement, un peu moins (le ventre arrête le reste) */
    function fendre(s, i, cote, x, y, z, sx, sz, l, vv, porte, dehors, haut, e, vie, boue) {
      for (var k = 0, q = cote, f = 1; k < (i < 2 ? 2 : 1); k++, q = -cote, f = 0.72) B.pousser(s * 8 + i * 2 + k, x + sx * q * l, y, z + sz * q * l, vv.x * porte + sx * q * dehors * f, haut * f, vv.z * porte + sz * q * dehors * f, e * f, vie, boue);
    }
    /*
     * La roue qui patine dans la vase en arrache langue après langue : chacune part du crampon, à l’arrière du pneu, monte à trente-cinq ou soixante degrés, s’ouvre et se déchire en paquets. Les roues avant en
     * jettent moitié moins, et plus en dehors. Même gaz au fond, elles ne passent pas le mètre : la machine et la route restent en vue.
     */
    function rideau(w, i, px, y, pz, fx, fz, sx, sz, cote, ban, vv, larg, e, t, dt) {
      var s = ban >= 0 ? -1 : 1, v, a, n, l; if (!(e > 0.03)) return;
      w.pr += dt * Q.debit * (i < 2 ? 3.2 : 6.5) * (0.45 + 0.55 * e);
      while (w.pr >= 1) {
        w.pr--; v = min(7.5, 1.4 + 0.66 * abs(ban)) * (0.78 + 0.40 * al()); a = 0.62 + 0.43 * al(); n = v * cos(a); l = cote * (i < 2 ? 0.5 + 0.8 * al() : 0.1 + 0.5 * al());
        B.vase.value.set(coul[t * 3], coul[t * 3 + 1], coul[t * 3 + 2], 0);
        B.jaillir(px + fx * s * 0.20, y, pz + fz * s * 0.20, sx, sz, larg * 0.5 + 0.03, vv.x * 0.5 + fx * s * n + sx * l, min(4.4, v * sin(a)), vv.z * 0.5 + fz * s * n + sz * l, 0.30 + 0.10 * v, 0.55 + 0.45 * e, 0.52 + 0.05 * v);
      }
    }
    /* une roue qui retombe dans la vase l’écrase d’un coup : une couronne brune qui part avec elle, des paquets en tous sens. f : 0 (elle se pose) à 1 (elle claque) */
    function tomber(x, y, z, f, vv, V, r, g, b) {
      var n, k, a, c, d, u, h, e = f * lisse(1.0, 5.0, V + 3 * f), j = vv.x * 0.34, l = vv.z * 0.34; if (!(e > 0.06)) return;
      B.vase.value.set(r, g, b, 0); r = -r; B.couronne(x, y, z, 0.20 + 0.06 * f, j, l, 1.0 + 1.1 * f + 0.09 * V, 1.0 + 1.4 * f + 0.10 * V, 0.35 + 0.60 * e, 0.42 + 0.22 * f, 1);
      for (n = Math.ceil(12 * e * Q.debit), k = 0; k < n; k++) { a = al() * 6.283; c = cos(a); d = sin(a); u = (0.7 + 2.6 * al()) * (0.6 + 0.6 * f); h = 0.75 + 0.4 * al(); P.naitre(G.ECLATS, x + c * 0.2, y + 0.05, z + d * 0.2, c * u + j, (1.0 + 2.2 * al()) * (0.6 + 0.6 * f), d * u + l, 0.50 + 0.40 * al(), 0.06 + 0.04 * al(), 0.12 + 0.16 * al(), r * h, g * h, b * h, 1); }
      for (n = Math.ceil(30 * e * Q.debit), k = 0; k < n; k++) { a = al() * 6.283; c = cos(a); d = sin(a); u = (0.6 + 3.4 * al()) * (0.6 + 0.6 * f); h = 0.75 + 0.4 * al(); P.naitre(G.BOUE, x + c * 0.18, y + 0.04, z + d * 0.18, c * u + j, (1.0 + 3.4 * al()) * (0.6 + 0.6 * f), d * u + l, 1.4, 0.0035 + 0.014 * al() * al() * al(), 0, r * h, g * h, b * h, 1); }
    }
    /* un grain arraché au contact : la bande de roulement l’emporte dans le sens où elle racle le sol (derrière une roue qui patine, devant une roue bloquée) */
    function jet(ge, px, py, pz, gx, gy, gz, gl, sx, sz, ra, r, g, b, larg, vv) {
      var a = al(), n = gl * (0.34 + 0.62 * a), mo = 0.16 + 0.62 * al() * al(), l = al2(), h = n * mo + 0.6 + 0.8 * al();
      P.naitre(ge, px + sx * l * larg * 0.5, py + 0.03, pz + sz * l * larg * 0.5, gx / gl * n * (1 - 0.3 * mo) + sx * l * 1.1 + vv.x * 0.25, h, gz / gl * n * (1 - 0.3 * mo) + sz * l * 1.1 + vv.z * 0.25, 1.4 + 0.9 * al(), ra, 0, r, g, b, 1);
    }
    /* une poignée de menus éclats, dans la même direction, qui s’ouvre en volant */
    function gerbe(px, py, pz, gx, gy, gz, gl, sx, sz, r, g, b, larg, vv, f) {
      var a = al(), n = gl * (0.30 + 0.50 * a), mo = 0.20 + 0.55 * al(), l = al2();
      P.naitre(G.ECLATS, px + sx * l * larg * 0.4 + gx / gl * 0.1, py + 0.07, pz + sz * l * larg * 0.4 + gz / gl * 0.1, gx / gl * n * (1 - 0.3 * mo) + sx * l * 0.9 + vv.x * 0.25, n * mo + 0.6 + 0.7 * al(), gz / gl * n * (1 - 0.3 * mo) + sz * l * 0.9 + vv.z * 0.25, 0.45 + 0.45 * al(), 0.07 + 0.04 * al(), (0.20 + 0.26 * al()) * f, r, g, b, 1);
    }
    /* un grain lâché par la bande de roulement, plus haut sur la roue : il suit la tangente */
    function couronne(ge, r, ray, larg, vv, fx, fy, fz, ban, ra, cr, cg, cb) {
      var a = 0.25 + 1.5 * al(), s = ban >= 0 ? 1 : -1, l = al2(), c = cos(a), n = sin(a), v = abs(ban) * (0.75 + 0.2 * al());                      /* a : 0 au contact, vers l’arrière et le haut */
      P.naitre(ge, r.x - fx * s * n * ray + dr.x * l * larg * 0.5, r.y - c * ray, r.z - fz * s * n * ray + dr.z * l * larg * 0.5, vv.x - fx * s * c * v + al2() * 0.4, n * v * 0.92 + al2() * 0.3, vv.z - fz * s * c * v + al2() * 0.4, 1.3, ra, 0, cr, cg, cb, 1);
    }
    /* sortie d’eau : le pneu s’égoutte en tournant ; de petites gouttes, bien plus nombreuses que grosses */
    function egoutte(w, r, ray, larg, vv, fx, fy, fz, ban, dt) {
      w.pg += dt * Q.debit * 64 * lisse(0.3, 0.9, w.eau) * lisse(0.8, 6, abs(ban)); w.eau -= dt * 0.12 * min(4, abs(ban)) * 0.3;
      while (w.pg >= 1) { w.pg--; couronne(G.GOUTTE, r, ray, larg, vv, fx, fy, fz, ban, 0.0028 + 0.0050 * al() * al(), 0.90, 0.95, 0.97); }
    }
    /* la roue qui patine sous l’eau : une queue de coq blanche derrière elle */
    function eclabousse(w, px, y, pz, fx, fz, sx, sz, ban, gl, n) {
      var s = ban >= 0 ? -1 : 1, l, u, a, x, z;
      w.pc += n;
      while (w.pc >= 1) {
        w.pc--; l = al2(); u = min(9, gl) * (0.25 + 0.5 * al()); a = al(); x = px + fx * s * 0.2; z = pz + fz * s * 0.2;
        if (a < 0.55) P.naitre(G.GERBE, x, y, z, fx * s * u + sx * l * 1.6, 1.0 + 0.7 * u * (0.5 + 0.6 * al()), fz * s * u + sz * l * 1.6, 0.55 + 0.4 * al(), 0.07, 0.24 + 0.22 * al(), 0.93, 0.96, 0.97, 0.85);
        else P.naitre(G.GOUTTE, x, y, z, fx * s * u + sx * l * 2, 1.0 + 0.8 * u * al() + 0.6, fz * s * u + sz * l * 2, 1.3, 0.0032 + 0.0085 * al() * al(), 0, 0.95, 0.975, 0.985, 0.80);
      }
    }
    /* échappement : un filet pâle à la reprise ; vapeur blanche quand l’eau a gagné le moteur */
    function moteur(s, v, dt) {
      var m = v.moteur, r2 = v.roues && v.roues[2], r3 = v.roues && v.roues[3]; if (!m || !r2 || !r3) return;
      var x = (r2.x + r3.x) / 2 - av.x * 0.34 + dr.x * 0.16, y = (r2.y + r3.y) / 2 + 0.26, z = (r2.z + r3.z) / 2 - av.z * 0.34 + dr.z * 0.16, vv = v.v || av, ny = borne(m.noye || 0, 0, 1), c = m.charge || 0, mar = m.marche !== false && m.marche !== 0, e = mar ? 2.5 + 14 * lisse(0.25, 1, c) * (0.35 + 0.65 * (m.regime || 0)) : 0;
      ech[s] += dt * Q.debit * (e + 32 * ny);
      while (ech[s] >= 1) {
        ech[s]--;
        if (al() * (e + 32 * ny) < 32 * ny) P.naitre(G.FUMEE, x + av.x * 0.85 + al2() * 0.24, y + 0.18, z + av.z * 0.85 + al2() * 0.24, vv.x * 0.5 + al2() * 0.4, 0.6 + 0.7 * al(), vv.z * 0.5 + al2() * 0.4, 1.2 + 1.5 * al(), 0.14, 0.50 + 0.45 * al(), 0.86, 0.88, 0.90, 0.55 + 0.45 * ny);
        else P.naitre(G.FUMEE, x, y, z, vv.x * 0.75 - av.x * 1.6, 0.25 + 0.2 * al(), vv.z * 0.75 - av.z * 1.6, 0.45 + 0.6 * al(), 0.05, 0.22 + 0.20 * al(), 0.55, 0.56, 0.58, (0.14 + 0.36 * c) / (1 + 0.45 * sqrt(vv.x * vv.x + vv.z * vv.z)));
      }
    }
    /* chocs, frottements du sabot, réceptions. La physique vide sa liste à chaque pas et réemploie ses objets : on reconnaît un évènement à ses valeurs, pour
       qu’une image répétée (pause, écran plus rapide que la partie) ne le rejoue pas. force : la vitesse perdue dans le contact, en m/s */
    function evenements(s, v) {
      var l = v.evenements, k, j, e, m = evs[s], f, t, h, o = A.so, vx, vz, colle = 0; if (!l || !l.length) return;
      for (k = 0; k < 4; k++) { j = W[s * 4 + k]; colle = max(colle, lisse(0.20, 0.55, j.vase), 0.88 * lisse(0.05, 0.6, j.eau)); } colle = 1 - colle;      /* des pneus enduits de vase, ou qui ruissellent, ne lèvent pas de poussière en retombant */
      for (k = 0; k < l.length; k++) {
        e = l[k]; if (!e || !(e.x === e.x) || e.x === undefined) continue;
        h = e.x * 7.13 + e.z * 3.71 + (e.y || 0) * 1.37 + (e.force || 0) * 11.9 + (e.t ? e.t.length : 0) * 0.77;
        for (j = 0; j < 12; j++) if (m[j] === h) break;
        if (j < 12) continue;
        m[nEv[s]] = h; nEv[s] = (nEv[s] + 1) % 12;
        f = borne((e.force || 0) / 2.2, 0, 2.2); vx = v.v ? v.v.x : 0; vz = v.v ? v.v.z : 0;
        S.sonde(e.x, e.z, o, e.y); t = o.t | 0; if (t < 0 || t >= nN) t = 0; h = A.surfaceEau(e.x, e.z);
        if (e.t === 'reception' || e.t === 'retourne') {
          if (h > o.h + 0.05) R.effet('eau', e.x, h, e.z, 0.5 + f, vx * 0.4, 0, vz * 0.4);
          else { j = pous[t] * colle * (1 - lisse(0.22, 0.62, humide(o))) * (1 - 0.95 * moite[s]); if (j > 0.04) R.effet('poussiere', e.x, o.h, e.z, min(2, 0.35 + f) * j * 1.5, vx * 0.35, 0, vz * 0.35, t); if (pier[t] > 0.2 && f > 0.4) R.effet('cailloux', e.x, o.h, e.z, f * pier[t] * 0.7, vx * 0.3, 0, vz * 0.3, t); }
        } else if (e.t === 'choc' || e.t === 'touche') {
          if (h > o.h + 0.05) continue;
          if (e.roue >= 0) { if (pier[t] > 0.15 && f > 0.3) R.effet('cailloux', e.x, o.h, e.z, 0.4 * f * pier[t], vx * 0.3, 0, vz * 0.3, t); }                    /* une jante qui talonne : pas d’étincelle */
          else if (sab[t] > 0.2 && f > 0.12 && sqrt(vx * vx + vz * vz) + f * 2 > 1.5) R.effet('etincelles', e.x, e.y, e.z, min(1.6, f + 0.2) * sab[t], vx * 0.6, 0.7, vz * 0.6, t);
          j = pous[t] * colle * (1 - 0.95 * moite[s]); if (j > 0.04 && humide(o) < 0.4) R.effet('poussiere', e.x, o.h, e.z, 0.5 * min(1.2, f + 0.2) * j * 2, vx * 0.3, 0, vz * 0.3, t);
        }
      }
    }
    /* le ventre qui frotte (v.racle, 0 à 1) : étincelles sur la roche dure, poussière sur la terre sèche ; il touche quelque part entre les essieux */
    function racler(s, v, dt) {
      var f = v.racle || 0, vv = v.v || av, V = sqrt(vv.x * vv.x + vv.z * vv.z), o = A.so, l, k, x, z, t, h; if (!(f > 0.06) || V < 0.8) return;
      frot[s] += dt * Q.debit * 60 * min(1, f * 1.6) * lisse(0.8, 5, V);
      while (frot[s] >= 1) {
        frot[s]--; l = al2() * 0.45; k = al2() * 0.14; x = v.x + av.x * l + dr.x * k; z = v.z + av.z * l + dr.z * k; S.sonde(x, z, o, v.y); t = o.t | 0; if (t < 0 || t >= nN || A.surfaceEau(x, z) > o.h) continue; h = al();
        if (h < sab[t] * 0.75) { k = al2() * 1.3; P.naitre(G.ETINCELLE, x, o.h + 0.03, z, vv.x * (0.35 + 0.5 * al()) + dr.x * k, 0.3 + 1.7 * al() * al(), vv.z * (0.35 + 0.5 * al()) + dr.z * k, 0.14 + 0.34 * al() * al(), 0.008 + 0.006 * al(), 0, 1, 1, 1, 1); }
        else if (al() < pous[t] * (1 - lisse(0.22, 0.62, humide(o))) * (1 - 0.95 * moite[s])) P.naitre(G.POUSSIERE, x, o.h + 0.06, z, vv.x * 0.35 + al2() * 0.6, 0.3 + 0.7 * al(), vv.z * 0.35 + al2() * 0.6, 1.0 + 1.4 * al(), 0.14, 0.5 + 0.5 * al(), coul[t * 3] * 0.70 + 0.27, coul[t * 3 + 1] * 0.70 + 0.245, coul[t * 3 + 2] * 0.70 + 0.205, 0.45);
      }
    }
    function humide(o) { var m = o.m === undefined ? 0.2 : o.m > 1.001 ? o.m / 255 : o.m; return max(m, A.monde.uniformes.uPluie.value * 0.8); }

    /* un effet demandé à la main (chute de pierre, treuil, passage d’un autre) */
    R.effet = function (nom, x, y, z, force, dx, dy, dz, nature) {
      var f = borne(force === undefined ? 1 : +force, 0, 3), n, k, a, u, h, t = nature, q = Q.debit, w = A.so, r, v, b; dx = +dx || 0; dy = +dy || 0; dz = +dz || 0; if (!(f > 0)) return;
      if (t === undefined) { S.sonde(x, z, w, y); t = w.t | 0; if (t < 0 || t >= nN) t = 0; }
      r = coul[t * 3]; v = coul[t * 3 + 1]; b = coul[t * 3 + 2];
      if (nom === 'poussiere') {
        r = r * 0.70 + 0.27; v = v * 0.70 + 0.245; b = b * 0.70 + 0.205;
        for (n = Math.ceil((5 + 13 * f) * q), k = 0; k < n; k++) { a = al() * 6.283; u = (0.8 + 2.4 * al()) * sqrt(f); P.naitre(G.POUSSIERE, x + cos(a) * 0.15, y + 0.06, z + sin(a) * 0.15, cos(a) * u + dx, 0.4 + 1.2 * al() * sqrt(f) + dy, sin(a) * u + dz, 0.7 + 0.6 * al(), 0.12, (0.35 + 0.35 * al()) * (0.6 + 0.4 * f), r, v, b, min(0.85, 0.4 + 0.3 * f)); }
        for (n = Math.ceil((3 + 8 * f) * q), k = 0; k < n; k++) { a = al() * 6.283; u = (0.5 + 1.5 * al()) * sqrt(f); P.naitre(G.POUSSIERE, x + cos(a) * 0.2, y + 0.14, z + sin(a) * 0.2, cos(a) * u + dx, 0.4 + 1.0 * al() * sqrt(f) + dy, sin(a) * u + dz, 1.8 + 2.4 * al(), 0.24, (0.7 + 0.8 * al()) * (0.6 + 0.4 * f), r, v, b, min(0.75, 0.3 + 0.25 * f)); }
      }
      else if (nom === 'boue') for (n = Math.ceil(24 * f * q), k = 0; k < n; k++) { a = al() * 6.283; u = (0.6 + 2.6 * al()) * sqrt(f); if (k & 1) P.naitre(G.ECLATS, x, y + 0.06, z, cos(a) * u + dx, 1 + 2.4 * al() * sqrt(f) + dy, sin(a) * u + dz, 0.6 + 0.4 * al(), 0.07, 0.20 + 0.22 * al(), 0.125, 0.084, 0.052, 1); else P.naitre(G.BOUE, x, y + 0.04, z, cos(a) * u + dx, 1 + 2.8 * al() * sqrt(f) + dy, sin(a) * u + dz, 1.5, 0.008 + 0.03 * al() * al(), 0, 0.115, 0.076, 0.046, 1); }
      else if (nom === 'eau') {
        u = sqrt(f);
        B.couronne(x, y, z, 0.20 + 0.10 * f, dx, dz, 1.0 + 1.1 * u, (1.6 + 1.5 * u) + dy, min(1, 0.5 + 0.4 * f), 0.50 + 0.22 * u, 0);
        for (n = Math.ceil(14 * f * q), k = 0; k < n; k++) { a = al() * 6.283; w = (0.4 + 2.2 * al()) * u; h = 0.26 * al() * u; P.naitre(G.GERBE, x + cos(a) * h, y + 0.05, z + sin(a) * h, cos(a) * w + dx, (1.2 + 2.6 * al()) * u + dy, sin(a) * w + dz, 0.6 + 0.4 * al(), 0.10, (0.26 + 0.28 * al()) * sqrt(f + 0.3), 0.93, 0.965, 0.975, 0.9); }
        for (n = Math.ceil(26 * f * q), k = 0; k < n; k++) { a = al() * 6.283; w = (0.5 + 2.8 * al()) * u; h = 0.22 * al() * u; P.naitre(G.GOUTTE, x + cos(a) * h, y, z + sin(a) * h, cos(a) * w + dx, (1.0 + 3.6 * al()) * u + dy, sin(a) * w + dz, 1.5, 0.0035 + 0.009 * al() * al(), 0, 0.95, 0.975, 0.985, 0.80); }
        if (O) for (k = 0; k < 6; k++) O.pousser(x, z, cos(k * 1.047), sin(k * 1.047), 0.03 * f, 0.3, 0.25);
      } else if (nom === 'cailloux') for (n = Math.ceil(16 * f * q), k = 0; k < n; k++) { a = al() * 6.283; u = (0.5 + 2.4 * al()) * sqrt(f); w = 0.75 + 0.4 * al(); P.naitre(G.CAILLOU, x, y + 0.03, z, cos(a) * u + dx, 0.8 + 2.4 * al() * sqrt(f) + dy, sin(a) * u + dz, 1.8, 0.007 + 0.02 * al() * al(), 0, r * w, v * w, b * w, 1); }
      else if (nom === 'feuilles') for (n = Math.ceil(14 * f * q), k = 0; k < n; k++) { a = 0.6 + 0.8 * al(); P.naitre(G.FEUILLE, x + al2() * 0.4, y + 0.1 + 0.3 * al(), z + al2() * 0.4, dx + al2() * 1.8, dy + 0.8 + 2 * al(), dz + al2() * 1.8, 1.8 + 1.8 * al(), 0.024 + 0.026 * al(), 0, 0.27 * a, 0.165 * a, 0.070 * a, 1); }
      else if (nom === 'fumee' || nom === 'vapeur') { w = nom === 'vapeur' ? 0.88 : 0.30; for (n = Math.ceil(7 * f * q), k = 0; k < n; k++) P.naitre(G.FUMEE, x + al2() * 0.1, y, z + al2() * 0.1, dx + al2() * 0.5, dy + 0.6 + 0.7 * al(), dz + al2() * 0.5, 1.4 + 1.6 * al(), 0.16, 0.5 + 0.6 * al(), w, w * 1.01, w * 1.03, 0.9); }
      else if (nom === 'etincelles') for (n = Math.ceil(16 * f * q), k = 0; k < n; k++) { a = al() * 6.283; u = 1 + 3.4 * al(); P.naitre(G.ETINCELLE, x, y, z, dx + cos(a) * u, dy + 0.3 + 2.6 * al(), dz + sin(a) * u, 0.16 + 0.42 * al() * al(), 0.009 + 0.008 * al(), 0, 1, 1, 1, 1); }
    };
    R._salir = function (v, terre, eau) { var j = place(v), k; for (k = 0; k < 4; k++) { W[j * 4 + k].terre = terre; W[j * 4 + k].eau = eau; } };    /* essais */
    R.oublier = function () { for (var k = 0; k < DV; k++) qui[k] = null; };
    /* véhicules partis depuis longtemps : la place se libère */
    R.menage = function (t) { for (var k = 0; k < DV; k++) if (qui[k] && t - vu[k] > 5) qui[k] = null; };
    return R;
  }

  /* ================================================================== 9. créer */
  function creer(o) {
    var THREE = o.THREE || root.THREE, nom = String(o.qualite || 'normale').replace('quad-', ''), Q = QUALITES[nom] || QUALITES.normale, monde = o.monde, mu = monde.uniformes, W = o.fenetre || null, S = o.sol;
    var A = { THREE: THREE, renderer: o.renderer, scene: o.scene, monde: monde, S: S, W: W, Q: Q, habiller: o.habiller || function (m, p) { return monde.habiller(m, p); }, temps: { value: 0 }, dt: 0, cam: { x: 0, y: 0, z: 0 }, cour: { x: 0, z: 0 }, so: {} };
    var V2 = THREE.Vector2, V3 = THREE.Vector3, V4 = THREE.Vector4, E = { qualite: nom }, mort = false, k;

    /* les uniformes de l’eau : ceux du monde (partagés), ceux de la fenêtre fine, les nôtres */
    var U = A.U_eau = {
      uTuiles: { value: null }, uTuilesT: { value: new V2(1, 1) }, uEauT: { value: 0 }, uOndes: { value: null }, uOndesO: { value: new V4(0, 0, 1, 0) }, uOndesC: { value: new V4(0, 0, 1, 0) }, uPortee: { value: new V4(90, 260, S.cote || 2560, 45) }, uTire: { value: new V4(0.006, 90, 700, 0) }, uPhare: { value: new V4(0, 0, 0, 0) }, uPhareDir: { value: new V3(0, 0, -1) },
      /* eau claire des gorges calcaires : par mètre de chemin, le rouge s’éteint six fois plus vite que le vert */
      uAbsorbe: { value: new V3(0.400, 0.070, 0.132) }, uLueur: { value: new V3(0.010, 0.050, 0.041) }, uProfond: { value: new V3(0.013, 0.044, 0.048) }, uCaustique: { value: new V3(0, 0, 0) }, uReseau: { value: null },
      uLit: { value: new V3(0.34, 0.325, 0.275) }, uRive: { value: new V3(0.37, 0.345, 0.285) }, uFeuille: { value: new V3(0.050, 0.072, 0.030) },
      uDerive: { value: new V4(0, 0, 0, 0) }, uCorps: { value: new V4(0, 0, 0, 0) }, uCorpsR: { value: new V4(0.62, 0.42, 1.0, 0) },
      uRoueP: { value: [new V4(-9, -9, 0, 0), new V4(-9, -9, 0, 0), new V4(-9, -9, 0, 0), new V4(-9, -9, 0, 0), new V4(-9, -9, 0, 0)] }, uRoueD: { value: [new V4(0, 1, 0, 0), new V4(0, 1, 0, 0), new V4(0, 1, 0, 0), new V4(0, 1, 0, 0), new V4(0, 1, 0, 0)] }, uRoueV: { value: new V4(0, 0, 0, 0) }
    };
    ['mCielLut', 'mAzSoleil', 'mBrumeR', 'mBrumeA', 'mOmbreTex', 'mZone', 'mNuages', 'mNuagesB', 'mGrain', 'uPixel', 'uVagues', 'uLumDir', 'uLumCoul', 'uCielE', 'uSolE', 'uVent', 'uMer', 'uPluie', 'uNuit'].forEach(function (n) { U[n] = mu[n]; });
    if (W && W.uniformes) ['uFenH', 'uFenO', 'uFenC'].forEach(function (n) { U[n] = W.uniformes[n]; });
    else { U.uFenH = { value: null }; U.uFenO = { value: new V4(S.x0, S.z0, 0.125, 512) }; U.uFenC = { value: new V4(0, 0, -1, -1) }; }
    if (S.id === 'barnabe' || S.id === 'esterel') { U.uAbsorbe.value.set(0.95, 0.52, 0.80); U.uLueur.value.set(0.060, 0.058, 0.030); U.uProfond.value.copy(U.uLueur.value); U.uLit.value.set(0.20, 0.15, 0.10); U.uRive.value.set(0.22, 0.18, 0.12); }   /* mares : une eau brune, troublée */

    /* quand le terrain de Crampons est là (quad-decor.js), l’eau et la poussière prennent son jour, ses ombres et ses teintes */
    A.terrain = null;
    (function () {
      var q = monde.quad, u = q && q.uniformes, g = q && q.glsl, t = {}, n = ['uBal', 'uTeinte', 'uRel', 'uRelU', 'uCarre', 'uOeil', 'uBalD', 'uFixeR', 'uPhoto', 'uSolT'], i;
      if (!u || !g || !g.jour || !g.jourUniformes || !g.couleur) return;
      for (i = 0; i < n.length; i++) { if (!u[n[i]] || !u[n[i]].value) return; t[n[i]] = u[n[i]]; }
      i = !!(u.uFixe && u.uFixe.value && u.uFixeP && u.uFixeM); if (i) { t.uFixe = u.uFixe; t.uFixeP = u.uFixeP; t.uFixeM = u.uFixeM; }
      if (u.uReglage && u.uReglage.value) t.uReglage = u.uReglage;
      A.terrain = { u: t, glsl: g, fixe: i }; for (i in t) U[i] = t[i];
    })();
    /* avant : le texte qui précède dans le nuanceur, où uReglage est peut-être déjà déclaré */
    A.oeil = function (avant) { return A.terrain && A.terrain.u.uReglage ? (avant.indexOf(' uReglage;') < 0 ? 'uniform vec4 uReglage;\n' : '') + OEIL : OEIL_NEUTRE; };

    /* les ponts de la carte (js/sim/quad-ponts.js) : l’eau en reflète un, le plus proche. Ce module vient après nous : on lui laisse de quoi trouver le monde, le réseau de lumière et l’heure de l’eau */
    A.ponts = [];
    (function () {
      var P = GG.sim.quadPonts, l = (S.carte && S.carte.meta && S.carte.meta.ponts) || S.ponts || [], i; if (!P || !P.plan) return;
      for (i = 0; i < l.length; i++) { k = P.plan(l[i]); if (k && k.baies && k.baies.length <= 4) A.ponts.push(k); }
      if (A.ponts.length) { U.uPontO = { value: new V4() }; U.uPontU = { value: new V4() }; U.uPontH = { value: new V4() }; U.uBaieC = { value: new V4() }; U.uBaieL = { value: new V4() }; U.uBaieF = { value: new V4() }; U.uPontT = { value: new V3() }; }
    })();
    var pontVu = null; A.pontPres = false;                                     /* la caméra est près d’un pont : la chaussée compte alors comme un sol */
    function choisirPont() {
      var i, b = null, m = 1e9, d, p; for (i = 0; i < A.ponts.length; i++) { p = A.ponts[i]; d = A.cam.x - p.x1 - p.ux * p.L / 2; k = A.cam.z - p.z1 - p.uz * p.L / 2; d = sqrt(d * d + k * k); if (d < m) { m = d; b = p; } }
      U.uPontO.value.w = 1 - lisse(260, 340, m); A.pontPres = m < b.L / 2 + 45; if (b === pontVu) return; pontVu = b;
      U.uPontO.value.x = b.x1; U.uPontO.value.y = b.y1; U.uPontO.value.z = b.z1; U.uPontU.value.set(b.ux, b.uz, b.L, b.w); U.uPontH.value.set((b.y2 - b.y1) / b.L, b.cle, b.haut2, 0); if (b.genre === 'arcs') U.uPontT.value.set(0.35, 0.32, 0.265); else U.uPontT.value.set(0.36, 0.345, 0.31);
      for (i = 0; i < 4; i++) { p = b.baies[i]; U.uBaieC.value.setComponent(i, p ? p.c : -1e5); U.uBaieL.value.setComponent(i, p ? p.l : 1); U.uBaieF.value.setComponent(i, p ? p.f : 0); }
    }

    var eau = Eau(A);
    if (o.scene.userData) o.scene.userData.quad = { monde: monde, renderer: o.renderer, reseau: U.uReseau, temps: U.uEauT };
    A.surfaceEau = function (x, z) { return eau.vide ? -1e9 : eau.altitude(x, z); };
    A.grains = Grains(A);
    A.ondes = Ondes(A, eau);
    A.goutte = function (x, z, a) { A.ondes.goutte(x, z, a); };
    A.lames = Lames(A);
    A.traces = Traces(A);
    var roues = Roues(A), temps = 0, plans = new Float32Array(20), mvp = new THREE.Matrix4(), avant = { x: 0, y: 0, z: -1 }, ms = 0, sujetV = null, geste = null, fini = false, amorce = 3;

    /* préparation au calme : par tranches de quelques millisecondes, sans figer l’écran de chargement */
    E.prete = new Promise(function (oui) {
      (function suite() {
        if (mort) { oui(false); return; }
        if (eau.avancer(9)) { fini = true; compiler(oui); } else ceder(suite);
      })();
    });
    /* tous les nuanceurs se préparent ici, contre la vraie scène (ses lumières comptent) : le premier gué et le premier nuage de poussière ne figent plus l’image */
    function compiler(oui) {
      var r = o.renderer, g = new THREE.Group(), t0 = maintenant(), l;
      g.children = (eau.objets || []).concat(A.grains.objet, A.lames.objet, A.traces.objet);                                /* sans changer leur vrai parent */
      try { l = r.compile(g, new THREE.PerspectiveCamera(), o.scene); } catch (e) { l = null; }
      amorce = 3;
      (function attendre() {
        var reste = 0; if (mort) { oui(false); return; }
        if (l && l.forEach && r.properties) l.forEach(function (m) { var p = r.properties.get(m).currentProgram; if (p && p.isReady && !p.isReady()) reste++; });
        if (reste && maintenant() - t0 < 6000) setTimeout(attendre, 12); else oui(true);
      })();
    }

    /* les six plans du champ de vision, à partir de la caméra : a·x + b·y + c·z + d ≥ 0 dedans (les quatre côtés, puis le fond) */
    function lirePlans(camera) {
      mvp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); var e = mvp.elements, i, j, s, l, q;
      for (i = 0; i < 5; i++) {
        j = i < 4 ? i >> 1 : 2; s = i & 1 ? 1 : -1; if (i === 4) s = 1; q = i * 4;
        plans[q] = e[3] + s * e[j]; plans[q + 1] = e[7] + s * e[4 + j]; plans[q + 2] = e[11] + s * e[8 + j]; plans[q + 3] = e[15] + s * e[12 + j];
        l = 1 / sqrt(plans[q] * plans[q] + plans[q + 1] * plans[q + 1] + plans[q + 2] * plans[q + 2]); plans[q] *= l; plans[q + 1] *= l; plans[q + 2] *= l; plans[q + 3] *= l;
      }
    }

    /* les phares : ceux du terrain de Crampons (monde.quad), en coordonnées du carré ; à défaut celui du monde commun, déjà vu de l’œil */
    function lirePhares() {
      var q = monde.quad && monde.quad.uniformes, p = U.uPhare.value, a;
      if (q && q.uPhares) { a = q.uPhares.value; p.set(a.x + S.x0 - A.cam.x, a.y - A.cam.y, a.z + S.z0 - A.cam.z, a.w); if (a.w > 0) U.uPhareDir.value.copy(q.uPharesD.value); }
      else { p.copy(mu.uPhare.value); if (p.w > 0) U.uPhareDir.value.copy(mu.uPhareDir.value); }
    }

    function tour16(v) { return v - 16 * floor(v / 16); }
    /* les quatre pneus du joueur tranchés au ras de l’eau, et son ventre s’il y trempe ; ce qui est au sec, ou noyé jusqu’en haut, est envoyé au loin */
    function mouiller(s) {
      var i, w, y, r, a, x, z, n, v = U.uRoueV.value, c = A.cour, d = s.v, F = fiche(s);
      for (i = 0; i < 4; i++) {
        w = s.roues[i]; r = 0; if (w.contact && w.px !== undefined) { x = w.x - w.px; y = w.y - w.py; z = w.z - w.pz; r = sqrt(x * x + y * y + z * z); } if (!(r > 0.18 && r < 0.55)) r = F.rayon[i >> 1] - 0.012;
        y = A.surfaceEau(w.x, w.z) - w.y; if (!(y > 0.012 - r && y < r - 0.012)) { U.uRoueP.value[i].set(-9, -9, 0, 0); U.uRoueD.value[i].z = 0; continue; }
        a = (s.cap || 0) * PI / 180 + (w.braquage || 0); U.uRoueP.value[i].set(w.x - S.x0, w.z - S.z0, sqrt(r * r - y * y), F.largeur[i >> 1] * 0.49); U.uRoueD.value[i].set(sin(a), -cos(a), r - y, 0);
      }
      /* le ventre, à sa garde au sol, entre les roues ; il finit à quarante centimètres au-dessus */
      w = s.roues; y = s.y + F.garde; r = A.surfaceEau(s.x, s.z) - y; U.uRoueP.value[4].set(-9, -9, 0, 0); U.uRoueD.value[4].z = 0;
      if (r > 0.01 && r < 0.40) { x = w[0].x - w[1].x; z = w[0].z - w[1].z; n = sqrt(x * x + z * z); a = (s.cap || 0) * PI / 180; U.uRoueP.value[4].set(s.x - S.x0, s.z - S.z0, F.gabarit.l * (0.27 + 0.245 * min(1, r * 5)), max(0.16, n * 0.5 - 0.20)); U.uRoueD.value[4].set(sin(a), -cos(a), 0.40 - r, 0); }
      S.courant(s.x, s.z, c); x = (d ? d.x : 0) - c.x; z = (d ? d.z : 0) - c.z; n = sqrt(x * x + z * z); v.set(n > 0.01 ? x / n : 0, n > 0.01 ? z / n : 0, lisse(0.2, 2.6, n), s.moteur && s.moteur.marche ? 1 : 0);
    }
    E.roue = function (i, etat, vehicule) { if (!mort && etat && vehicule) roues.roue(i, etat, vehicule); };
    E.effet = function (n, x, y, z, force, dx, dy, dz) { if (!mort) roues.effet(n, x, y, z, force, dx, dy, dz); };

    E.maj = function (dt, camera, sujet) {
      if (mort) return;
      var t0 = maintenant(), e, s = sujet || camera.position, L;
      dt = dt > 0 ? min(dt, 0.1) : 0; temps += dt; if (temps > 7200) temps -= 7200; A.temps.value = temps; U.uEauT.value = temps; A.dt = dt || A.dt;
      camera.updateMatrixWorld(); e = camera.matrixWorld.elements; A.cam.x = e[12]; A.cam.y = e[13]; A.cam.z = e[14]; avant.x = -e[8]; avant.y = -e[9]; avant.z = -e[10];
      lirePlans(camera); lirePhares();
      if (!fini) eau.avancer(2);
      if (!eau.vide) {
        eau.choisir(A.cam, plans); if (A.ponts.length) choisirPont();
        e = U.uDerive.value; e.x = tour16(e.x + (eau.fx + 0.02) * dt); e.y = tour16(e.y + (eau.fz - 0.03) * dt); e.z = tour16(e.z + (eau.fx * 0.94 - 0.05) * dt); e.w = tour16(e.w + (eau.fz * 0.94 + 0.04) * dt);
        A.ondes.maj(dt, s.x, s.z);
        L = mu.uLumDir.value.y; U.uCaustique.value.x = 0.85 * lisse(0.12, 0.6, L) * lisse(0.4, 2.2, mu.uLumCoul.value.y);
        /* le véhicule du joueur se reflète dans l’eau et y porte son ombre */
        e = U.uCorps.value; if (s.roues && s.y !== undefined) { var h = A.surfaceEau(s.x, s.z), r = s.roues, g = fiche(s).gabarit; e.set(s.x, (r[0].y + r[1].y + r[2].y + r[3].y) / 4 + 0.22, s.z, (s.cap || 0) * PI / 180); U.uCorpsR.value.set(g.L * 0.5, 0.44, g.l * 0.49, h > -1e8 && e.y - h < 4 ? 1 : 0); if (U.uCorpsR.value.w) mouiller(s); } else U.uCorpsR.value.w = 0;
      }
      A.grains.maj(dt, A.cam, avant, plans, temps, s);
      A.lames.maj(A.cam);
      A.traces.maj();
      if (amorce && fini) { amorce--; eau.amorcer(); A.grains.amorcer(); A.lames.amorcer(); A.traces.amorcer(); }                     /* les premières images dessinent tout une fois, pour rien */
      if (((temps * 2) | 0) !== geste) { geste = (temps * 2) | 0; roues.menage(temps); }
      ms += (maintenant() - t0 - ms) * 0.05;
    };

    var bilan = { eau: {} };
    E.stats = function () {
      bilan.particules = A.grains.n; bilan.vues = A.grains.vus || 0; bilan.reserve = Q.reserve; bilan.surface = A.grains.surface || 0; bilan.refus = A.grains.refus; bilan.naissances = A.grains.naissances; bilan.triangles = eau.triangles + eau.proches + (A.grains.vus || 0) * 2 + A.lames.triangles + A.traces.triangles; bilan.appels = (eau.triangles ? 1 : 0) + (eau.proches ? 1 : 0) + (A.grains.vus ? 1 : 0) + (A.lames.n ? 1 : 0) + (A.traces.pose ? 1 : 0); bilan.lames = A.lames.n;
      bilan.octets = (eau.octetsTex || 0) + A.grains.octets + A.lames.octets + A.ondes.octets; bilan.ms = ms; bilan.traces = A.traces.pose; bilan.eau.triangles = eau.triangles; bilan.eau.carreaux = eau.carreaux; bilan.eau.prete = fini; bilan.eau.vagues = A.ondes.actif; bilan.eau.sommets = eau.octets;
      return bilan;
    };
    if (monde.charge) monde.charge('effets', A.grains.octets + A.lames.octets + A.ondes.octets + 1100000);
    E.surfaceEau = A.surfaceEau;                                               /* altitude dessinée (m), ou −1e9 : pour la caméra, qui ne passe pas dessous */
    E.vider = function () { A.grains.vider(); A.lames.vider(); roues.oublier(); amorce = 3; };              /* après un replacement ou un changement de lieu */
    E.detruire = function () {
      if (mort) return; mort = true;
      eau.detruire(); A.ondes.detruire(); A.grains.detruire(); A.lames.detruire(); A.traces.detruire(); roues.oublier(); if (monde.charge) monde.charge('effets', 0); if (o.scene.userData && o.scene.userData.quad && o.scene.userData.quad.monde === monde) delete o.scene.userData.quad;
    };
    E._A = A; E._eau = eau; E._roues = roues;
    return E;
  }

  var MOD = GG.sim.quadEffets = GG.sim.quadEffets || {};
  MOD.creer = creer; MOD.QUALITES = QUALITES;
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof window !== 'undefined' ? window : globalThis);
