/*
 * GGgames — Corniche : les voitures que l’on voit. Cahier : docs/JEU-VOITURE.md, § 4 (carrosseries, § 4.1 ; interface, § 4.3).
 *
 *   GG.sim.voitures.creer(id, { THREE, monde, renderer, lire(fichier, 'bin'|'image') → Promise, qualite, teinte, poste:bool, matieres (GG.sim.matieres, facultatif) }) → Promise<a>
 *     a.groupe                       à ajouter à la scène ; origine : milieu des essieux, au sol ; nez vers −z
 *     a.poste                        l’habitacle (objet de GG.sim.cockpit), ou null
 *     a.maj(v, dt, { nuit, pluie, tunnel, camera, route:{ hg, hd, dg, dd, ng, nd, nu }, croises:[{ x, y, z, force }] })      v : état de GG.sim.conduite ; à appeler une fois par image
 *                                    route : les bords à gauche et à droite de la VOITURE (hauteurs, distances, natures : 2 des maisons, 1 un mur ou une place, 0 la terre, −1 le vide), quel que soit le sens du tronçon ; nu : loin des routes, un sol sans marques
 *     a.poser(x, y, z, cap)          sans physique (garage, choix de la voiture) ; a.maj(null, dt, …) suffit ensuite
 *     a.teinte(n) ; a.teintes [{ nom }] ; a.vue('dedans'|'dehors') ; a.niveau(0|1|2|'auto') ; a.salir(0..1) ; a.detruire()
 *     a.collant(couches)             l’autocollant gagné (table DESSINS de js/games/voiture.js), peint sur les portières avant et, en petit, à l’arrière ; null : aucun
 *     a.feux({ phares:0|1|2, stop, recul, g, d, detresse })      sans appel : stop et recul se déduisent de v
 *     a.lumieres [{ x, y, z, dx, dy, dz, force, codes }]         les deux phares dans le monde, à donner tels quels à mx.phares(a.lumieres)
 *     ctx.carte (facultatif) { points:[x, z…], n, distance, sens, texte } : la route à suivre, sur l’écran central
 *     ctx.autos (facultatif) : les véhicules de la circulation ; ceux de derrière paraissent dans les glaces du poste
 *     a.oeil { x, y, z, fov, tangage } ; a.cameras { capot, poursuite, large }       repère de la voiture
 *     a.mesures() → { triangles, appels, octets }
 *   GG.sim.voitures.circulation({ THREE, monde, lire, qualite }) → Promise<c> ; c.maj(trafic, camera, dt, { nuit, pluie, lumieres:a.lumieres, retro:bool }) ; c.detruire()
 *     retro : vrai quand l’image vraie du rétroviseur va être faite, pour garder aussi ceux que l’on a dans le dos
 *     c.groupe à ajouter à la scène ; c.croises : les deux phares d’en face les plus proches, à donner à a.maj ; c.mesures() → { triangles, appels, autos, gens, nappe }
 *   GG.sim.voitures.retro({ renderer, scene, qualite, cacher:[objets dont la glace se passe], portee:260 }) → { texture, actif, rendre(camera, v[, a.groupe à cacher][, tout de suite]) → bool, detruire() }      256 × 96, une image sur trois,
 *     en « haute » seulement ; une glace retourne : lire la colonne 1 − u (déjà fait dans texture.repeat)
 *   GG.sim.voitures.ecrans(id) → { combine, central } : les écrans du tableau de bord, pour GG.sim.cockpit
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
      { nom: 'Prune', c: [0.060, 0.011, 0.034], n: [0.17, 0.045, 0.10], m: 0.70, s: [0.012, 0.013, 0.015] }
    ],
    bastidon: [
      { nom: 'Blanc', c: [0.76, 0.76, 0.74], n: [0.80, 0.80, 0.78], m: 0.0, s: [0.045, 0.16, 0.20] },
      { nom: 'Ocre', c: [0.58, 0.27, 0.065], n: [0.66, 0.36, 0.10], m: 0.0, s: [0.82, 0.76, 0.62] },
      { nom: 'Vert olive', c: [0.150, 0.170, 0.070], n: [0.21, 0.24, 0.11], m: 0.0, s: [0.82, 0.76, 0.62] }
    ]
  };

  /* œil du conducteur et caméras (repère de la voiture ; tangage en degrés, > 0 vers le haut) */
  var FICHES = {
    pitchoun: { cadrans: { vitesse: 180, tours: 7000, rapports: 5 }, oeil: { x: -0.345, y: 1.225, z: 0.10, fov: 62, tangage: -3.3 }, capot: { x: 0, y: 1.21, z: -1.02, fov: 64, tangage: -5 }, poursuite: { distance: 5.1, hauteur: 1.95, vise: 0.95, fov: 56 }, large: { distance: 8.2, hauteur: 3.1, vise: 0.8, fov: 50 } },
    farandole: { cadrans: { vitesse: 180, tours: 7000, rapports: 4 }, oeil: { x: -0.33, y: 1.06, z: 0.42, fov: 62, tangage: -7 }, efface: [[-0.42, 0.40, -0.18, 0.42, 0.82, 0.62], [-0.12, 1.11, -0.31, 0.12, 1.22, 0.10], [-0.42, 1.11, 0.12, 0.42, 1.30, 0.62]], capot: { x: 0, y: 1.04, z: -0.62, fov: 64, tangage: -5 }, poursuite: { distance: 5.2, hauteur: 1.75, vise: 0.80, fov: 56 }, large: { distance: 8.4, hauteur: 2.9, vise: 0.65, fov: 50 } },
    girelle: { cadrans: { vitesse: 320, tours: 9000, rapports: 6 }, oeil: { x: -0.37, y: 1.04, z: -0.02, fov: 62, tangage: -0.4 }, capot: { x: 0, y: 1.06, z: -1.05, fov: 66, tangage: -5 }, poursuite: { distance: 5.4, hauteur: 1.70, vise: 0.80, fov: 58 }, large: { distance: 8.8, hauteur: 2.9, vise: 0.6, fov: 50 } },
    nacre: { cadrans: { vitesse: 220, tours: 16000, rapports: 1 }, oeil: { x: -0.38, y: 1.20, z: 0.06, fov: 62, tangage: -3.6 }, capot: { x: 0, y: 1.19, z: -1.20, fov: 64, tangage: -5 }, poursuite: { distance: 5.7, hauteur: 1.95, vise: 0.95, fov: 56 }, large: { distance: 9.2, hauteur: 3.2, vise: 0.75, fov: 50 } },
    bastidon: { cadrans: { vitesse: 180, tours: 6000, rapports: 5 }, oeil: { x: -0.42, y: 1.47, z: -0.36, fov: 62, tangage: -5.4 }, capot: { x: 0, y: 1.37, z: -1.30, fov: 66, tangage: -8 }, poursuite: { distance: 6.3, hauteur: 2.45, vise: 1.15, fov: 56 }, large: { distance: 9.6, hauteur: 3.8, vise: 0.95, fov: 50 } }
  };

  /* l’autocollant : centre (z, y) et côté sur la portière avant ; centre (x, y) et côté à l’arrière. En mètres, repère de la voiture, à l’écart des poignées, des baguettes et des joints */
  var COLLANTS = {
    pitchoun: [-0.12, 0.62, 0.38, 0.40, 0.80, 0.14], farandole: [0.10, 0.56, 0.36, 0.20, 0.50, 0.13], girelle: [-0.30, 0.53, 0.34, 0.45, 0.50, 0.12],
    nacre: [-0.32, 0.60, 0.40, 0.48, 0.74, 0.14], bastidon: [-0.50, 0.86, 0.37, -0.36, 0.98, 0.17]
  };
  /* un autocollant : des couches « remplissage|tracé|trait|épaisseur » dans une boîte de 200 ; la première est la silhouette, qu’un bord crème déborde de dix, et porte au besoin l’angle du dessin (degrés) */
  function decalque(l, cote) {
    if (typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
    var t = document.createElement('canvas'), c = t.getContext && t.getContext('2d'), i, q = l[0].split('|'), p = new Path2D(q[1]); if (!c) return null;
    t.width = t.height = cote; c.scale(cote / 200, cote / 200); c.translate(100, 100); c.rotate((+q[4] || 0) * 0.0174533); c.translate(-100, -100); c.lineJoin = c.lineCap = 'round';
    c.fillStyle = c.strokeStyle = '#fff6e6'; c.lineWidth = 20; c.fill(p); c.stroke(p);
    for (i = 0; i < l.length; i++) { q = l[i].split('|'); p = new Path2D(q[1]); if (q[0]) { c.fillStyle = q[0]; c.fill(p); } if (q[2]) { c.strokeStyle = q[2]; c.lineWidth = +q[3]; c.stroke(p); } }
    return t;
  }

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
    'vec3 rRives( const in float s, const in float h, const in float cote, const in float flou, const in float bati, const in vec3 E ) {',
    '  float n = textureLod( mGrain, vec2( s * 0.0065 + cote * 0.37, 0.13 + cote * 0.21 ), flou * 5.0 ).a, m = textureLod( mGrain, vec2( s * 0.021 + cote * 0.11, 0.62 + h * 0.021 ), flou * 5.0 ).g;',
    '  vec3 vert = vec3( 0.045, 0.062, 0.026 ) * ( 0.55 + 0.9 * m ), pierre = vec3( 0.34, 0.29, 0.22 ) * ( 0.70 + 0.5 * m );',
    '  float bat = smoothstep( 0.50, 0.56, n + ( bati - 0.5 ) * 0.5 );',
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
    '  vec3 c = mix( dehors, rRives( s, hm, cote, flou, uProche.z, E ), mur * ( 1.0 - smoothstep( 60.0, 220.0, tm ) * 0.6 ) );',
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
    'uniform mat4 uPieces[ 12 ];', 'uniform vec4 uFlou;', 'uniform float uEchelle;', 'uniform float uDedans;', 'uniform vec3 uEfface[ 6 ];',
    'varying vec3 vRel;', 'varying vec3 vN;', 'varying vec3 vP;', 'varying vec3 vPc;', 'varying vec2 vUv;', 'varying float vAo;', 'flat varying int vMat;', 'flat varying int vPiece;',
    'vec3 octaedre( const in vec2 e ) { vec3 n = vec3( e, 1.0 - abs( e.x ) - abs( e.y ) ); if ( n.z < 0.0 ) n.xy = ( 1.0 - abs( n.yx ) ) * vec2( n.x >= 0.0 ? 1.0 : - 1.0, n.y >= 0.0 ? 1.0 : - 1.0 ); return normalize( n ); }',
    'void main() {',
    '  int mat = int( aInfo.x + 0.5 ), pi = int( aInfo.z + 0.5 ); vec3 n = octaedre( aNor / 4095.0 ); vec3 p = position * uEchelle;',
    '  mat4 M = uPieces[ pi ]; vP = p; p = ( M * vec4( p, 1.0 ) ).xyz; n = mat3( M ) * n; vPc = p;',
    '  vMat = mat; vPiece = pi; vAo = aInfo.y / 255.0; vUv = uv / 8191.0;',
    '  vec4 worldPosition = modelMatrix * vec4( p, 1.0 ); vec3 transformedNormal = normalMatrix * n; vN = mat3( modelMatrix ) * n;',
    /* à 15 km de l’origine, une position du monde sur 32 bits n’est juste qu’à 1 ou 2 mm près : la plaque et sa caisse se mangeaient. Tout se compte depuis l’œil */
    '  vec4 mv = modelViewMatrix * vec4( p, 1.0 ); vRel = mv.xyz * mat3( viewMatrix ); gl_Position = projectionMatrix * mv;',
    /* branches de jante : elles s’effacent quand la roue tourne trop vite pour qu’on les voie ; un disque flou prend le relais */
    '  if ( mat == 28 && uFlou[ pi - 1 ] > 0.97 ) gl_Position = vec4( 0.0, 0.0, - 2.0, 1.0 );',
    /* vu du poste : habitacle, vitres et glaces de rétroviseur de la carrosserie laissent la place à ceux du poste (deux glaces au même endroit se battraient) */
    '  if ( uDedans > 0.5 && ( mat == 11 || mat == 12 || mat == 20 || mat == 21 || mat == 24 || mat == 25 || mat >= 32 || pi == 9 ) ) gl_Position = vec4( 0.0, 0.0, - 2.0, 1.0 );',
    /* pièces de carrosserie doublées par l’habitacle (cadrans, colonne, petit rétroviseur) : fiche.efface = boîtes [bas, haut] où chromes et noirs se taisent */
    '  if ( uDedans > 0.5 && pi == 0 && ( mat == 2 || mat == 4 ) ) for ( int k = 0; k < 3; k ++ ) if ( all( greaterThan( p, uEfface[ k * 2 ] ) ) && all( lessThan( p, uEfface[ k * 2 + 1 ] ) ) ) gl_Position = vec4( 0.0, 0.0, - 2.0, 1.0 );',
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
    'uniform float uDedans;', 'uniform vec3 uCentre;', 'uniform vec4 uFlou;', 'uniform mat3 uInverse;', 'uniform mat3 uMonde3;', 'uniform vec4 uCentreRoue;', 'uniform vec3 uPneu;', 'uniform vec3 uEtrier;', 'uniform vec3 uSellerie;', 'uniform vec3 uPersonne[ 3 ];', 'uniform float uFeuEchelle;', 'uniform float uCouvre[ 8 ];',
    'varying vec3 vRel;', 'varying vec3 vN;', 'varying vec3 vP;', 'varying vec3 vPc;', 'varying vec2 vUv;', 'varying float vAo;', 'flat varying int vMat;', 'flat varying int vPiece;',
    '//GLSL//', REFLET,
    'vec3 lin( const in vec3 c ) { return c * ( c * ( c * 0.305306011 + 0.682171111 ) + 0.012522878 ); }',
    'float soleil() { vec3 pm = vRel + cameraPosition; return mOmbreRelief( pm + vec3( 0.0, 2.0, 0.0 ) ) * mOmbreNuages( pm ) * getShadowMask(); }'
  ].join('\n');

  var OPAQUE_F = [
    'uniform sampler2D uColleT;', 'uniform vec4 uColle;', 'uniform vec4 uColle2;',      // l’autocollant : portières (z, y, côté, présence), arrière (x, y, côté)
    'void main() {',
    '  vec3 V = normalize( vRel ), N = normalize( vN ), Px = dFdx( vP ), Py = dFdy( vP ); if ( ! gl_FrontFacing ) N = - N;',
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
    '      float pail = 0.0; if ( met > 0.0 && dist < 9.0 ) { vec3 g = floor( vP * 900.0 ); pail = ( vHasard( g ) - 0.5 ) * met * ( 1.0 - smoothstep( 1.5, 6.0, dist ) ); }',
    '      metal = met * 0.55; f0 = mix( vec3( 0.04 ), alb, metal ); rug = 0.42 - 0.10 * met; alb *= 1.0 + pail * 0.22; f0 *= 1.0 + pail * 1.3; vernis = 1.0;',
    /* l’autocollant fait corps avec la laque : joints, poussière, pluie, ombres et reflets passent dessus. Il se lit dans le bon sens des deux côtés */
    '      if ( uColle.w > 0.0 && vPiece == 0 ) {',
    '        vec3 Nc = uInverse * N; float cote = vP.x > 0.0 ? 1.0 : - 1.0; bool fl = Nc.x * cote > 0.5; vec4 K = fl ? uColle : uColle2; vec3 ax = fl ? vec3( 0.0, 0.0, - cote ) : vec3( 1.0, 0.0, 0.0 );',
    '        vec2 q = vec2( dot( vP, ax ) + ( fl ? cote * K.x : - K.x ), K.y - vP.y ) / K.z + 0.5;',
    '        if ( max( abs( q.x - 0.5 ), abs( q.y - 0.5 ) ) < 0.5 && ( fl || Nc.z > 0.4 ) ) { vec4 k = textureGrad( uColleT, q, vec2( dot( Px, ax ), - Px.y ) / K.z, vec2( dot( Py, ax ), - Py.y ) / K.z ); alb = mix( alb, lin( k.rgb / max( k.a, 0.004 ) ) * 0.82, k.a ); f0 = mix( f0, vec3( 0.04 ), k.a ); metal *= 1.0 - k.a; rug = mix( rug, 0.42, k.a ); vernis = 1.0 - 0.35 * k.a; }',
    '      }',
    '    } else if ( m == 2 ) { alb = vec3( 0.0085, 0.0090, 0.0105 ); rug = 0.45; vernis = 1.0; alb = mix( alb, vec3( 0.8 ), peau.b ); }',
    '    else if ( m == 19 ) { vec2 g = vP.xy * vec2( 58.0, 100.0 ); g.x += floor( g.y ) * 0.5; vec2 q = abs( fract( g ) - 0.5 ); float f = smoothstep( 0.30, 0.22, max( q.x * 1.15 + q.y * 0.6, q.y * 1.2 ) ); f = mix( f, 0.45, smoothstep( 2.5, 7.0, dist ) ); alb = vec3( 0.020 ) * ( 1.0 - 0.85 * f ); ao *= 1.0 - 0.6 * f; rug = 0.42; }',
    '    else if ( m == 10 ) { alb = vec3( 0.012 ); rug = 0.95; }',
    '    else { float g = texture2D( mGrain, vUv * 38.0 ).g; alb = vec3( 0.041, 0.0415, 0.043 ) * ( 0.82 + 0.36 * g ); rug = 0.62; N = normalize( N + ( g - 0.5 ) * 0.10 ); }',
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
    '    vec3 Vo = uInverse * V; vec2 dec = Vo.xy / max( abs( Vo.z ), 0.25 ) * 0.016 * uFeuEchelle * vec2( 1.0, 1.0 ); vec3 f = texture2D( uPeau, vUv + ( vUv.x + vUv.y > 0.001 ? dec : vec2( 0.0 ) ) ).rgb; if ( vUv.x + vUv.y < 0.001 ) f = vec3( 0.30, 0.34, 0.0 );',
    '    vec2 q = ( vP.xy + Vo.xy / max( abs( Vo.z ), 0.25 ) * 0.016 ) * 150.0; vec2 c = fract( q ) - 0.5; float opt = mix( 0.62 + 0.75 * smoothstep( 0.55, 0.05, length( c ) ), 1.0, smoothstep( 2.5, 7.0, dist ) );',
    '    float cl = vPc.x > 0.0 ? uFeux2.y : uFeux2.x; alb = mix( vec3( 0.30, 0.006, 0.005 ), vec3( 0.46, 0.018, 0.012 ), max( f.r, f.g * 0.6 ) ) * opt; alb = mix( alb, vec3( 0.50, 0.30, 0.24 ) * opt, f.b * 0.7 ); rug = 0.35; vernis = 1.0;',
    '    emis = vec3( 1.0, 0.018, 0.010 ) * opt * ( uFeux.x * ( f.r * 2.1 + 0.05 ) + uFeux.z * ( f.g * 3.8 + 0.40 ) ) + vec3( 1.0, 0.34, 0.02 ) * f.b * cl * 7.0 * opt + vec3( 1.0, 0.95, 0.9 ) * f.b * uFeux.w * 4.0 * opt; }',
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
    /* vu du poste, les sièges et le coffre arrêtent les phares de la voiture qui suit */
    '  for ( int i = 0; i < 2; i ++ ) if ( uCroise[ i ].w > 0.0 ) { vec3 q = uCroise[ i ].xyz - vRel; float l2 = dot( q, q ); q /= sqrt( l2 ); vec3 L = vec3( 1.0, 0.95, 0.86 ) * uCroise[ i ].w / ( 1.0 + l2 * 0.02 ); if ( uDedans > 0.5 && ( uInverse * q ).z > 0.0 ) L *= 0.08; E += 0.45 * L * max( dot( N, q ), 0.0 ); sp += L * vernis * ( 0.05 + pow( 1.0 - nv, 4.0 ) ) * vGGX( max( dot( N, normalize( q - V ) ), 0.0 ), 0.05 ) * 0.25; }',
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
    '  vec4 w = modelMatrix * vec4( q.x, 0.0, q.y, 1.0 ); w.y = y; vec3 r = w.xyz - cameraPosition; r.y += 0.012 + 0.0022 * length( r ); vRel = r; gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * r, 1.0 );',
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
    '  vec4 v = modelViewMatrix * vec4( aCentre.xyz, 1.0 ); v.xyz += normalize( - v.xyz ) * min( 0.10, d * 0.2 ); v.xy += position.xy * taille; gl_Position = g > 0.004 ? projectionMatrix * v : vec4( 0.0, 0.0, - 2.0, 1.0 );',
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

  /* l’image décodée ne sert plus dès qu’elle est sur la carte graphique : la garder ouverte doublerait son poids */
  function fermerApres(tex, image) { tex.onUpdate = function () { tex.onUpdate = null; if (image && image.close) image.close(); }; return tex; }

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
  /*
   * La glace du rétroviseur intérieur (meta.miroir du poste). Le reflet est calculé dans le repère de la voiture : par la lunette ou les vitres arrière, on voit
   * dehors (l’image vraie de retro() si a.miroir(texture) l’a donnée, sinon le couloir de vReflet) ; ailleurs, l’habitacle, ses appuie-tête en ombre chinoise.
   */
  /* même place à l’écran, un quart plus près de l’œil : le facteur s’applique à toute la position vue */
  var CACHE_V = 'void main() { vec4 mv = modelViewMatrix * vec4( position, 1.0 ); gl_Position = projectionMatrix * vec4( mv.xyz * 0.75, 1.0 ); }';
  var GLACE_V = 'attribute vec3 aGn; attribute vec4 aFlanc; varying vec3 vPl; varying vec3 vRel; varying vec3 vGn; varying vec4 vFl; void main() { vPl = position; vGn = aGn; vFl = aFlanc; vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vRel = mv.xyz * mat3( viewMatrix ); gl_Position = projectionMatrix * mv; }';
  var GLACE_F = [
    'varying vec3 vGn; varying vec4 vFl; uniform vec3 uTeinte; uniform vec4 uLun; uniform vec4 uLun2; uniform vec4 uCot; uniform vec4 uCot2; uniform vec4 uTetes[ 4 ]; uniform vec4 uTetes2[ 4 ]; uniform vec3 uPlace; uniform sampler2D uRetro; uniform vec3 uRetroOk; uniform mat3 uMonde3; uniform vec3 uCentre; uniform float uCab; uniform vec2 uCourbe; uniform vec4 uRives[ 12 ]; uniform float uHausse; varying vec3 vPl; varying vec3 vRel;',
    'float carre( const in vec2 p, const in vec2 d, const in float r ) { vec2 q = abs( p ) - d + r; return length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - r; }',
    /*
     * La route derrière, sans la redessiner : chaussée et ses lignes, ce qui la borde, terre, mer et ciel ; sous terre, voûte et lampes. vReflet sert aux laques, où tout est flou et assombri ;
     * une glace, elle, est nette et claire. Rw : direction dans le monde (ciel) ; y : sa pente dans le repère de la voiture (une route en côte reste sous l’horizon).
     * La route tourne : à b mètres derrière, son axe s’est écarté à droite de uCourbe.x * b + uCourbe.y * b². Le long du rayon, l’écart à cet axe vaut u + w t − k t² : d’où les bords rencontrés. tm : le premier.
     * S’il est bas, le regard passe par-dessus ; en virage, il retrouve plus loin la route : il en croise encore le même bord (tb), puis celui d’en face (tl). ts : là où il touche le sol.
     * uRives : ce qui borde la route à gauche et à droite, tous les six mètres derrière : hauteurs, puis natures (−1 le vide, 0 la terre, 1 un mur ou une place, 2 des maisons).
     * En virage la glace montre ce que l’on vient de longer, pas ce qu’il y a ici. uCot2.y : loin des routes (un quai, un parc de stationnement), un sol nu.
     */
    'vec4 rives( const in float b ) { float x = clamp( b / 6.0, 0.0, 10.99 ); int i = int( x ); return mix( uRives[ i ], uRives[ i + 1 ], x - float( i ) ); }',
    'vec3 terre( const in vec4 g, const in float a ) { return mix( vec3( 0.070, 0.088, 0.040 ) * ( 0.25 + 1.4 * g.r ), vec3( 0.32, 0.28, 0.21 ) * ( 0.35 + 1.1 * g.g ), smoothstep( 0.58, 0.46, a ) ); }',      // roche claire et touffes sombres
    'vec3 derriere( const in vec3 P, const in vec3 Rw, const in float y ) {',
    '  float ouvert = 1.0 - vSousTerreT.w; vec3 lampe = vSousTerreT.rgb * vSousTerreT.w * ( 0.12 + 0.45 * vSousTerre.w ) * RECIPROCAL_PI;',
    '  vec3 Eh = ( uCielE + uLumCoul * max( uLumDir.y, 0.05 ) * 0.75 ) * RECIPROCAL_PI * ouvert + lampe, Ev = ( mix( uSolE, uCielE, 0.55 ) + uLumCoul * 0.28 ) * RECIPROCAL_PI * ouvert + lampe;',
    '  float ra = dot( Rw.xz, uAxe.zw ), pa = dot( P.xz, uAxe.zw ), k = uCourbe.y * ra * ra, w = dot( Rw.xz, uAxe.xy ) + ra * ( uCourbe.x - 2.0 * uCourbe.y * pa ), u = dot( P.xz, uAxe.xy ) + pa * ( uCourbe.x - uCourbe.y * pa );',
    '  float md = uMurs.w - u, mg = uMurs.z + u, dd = w * w - 4.0 * k * md, dg = w * w + 4.0 * k * mg, td = dd < 0.0 ? 1e4 : 2.0 * md / max( w + sqrt( dd ), 0.02 ), tg = dg < 0.0 ? 1e4 : 2.0 * mg / max( sqrt( dg ) - w, 0.02 );',
    '  bool droite = td < tg; float tm = min( td, tg ), kr = droite ? k : - k, tb = kr > 1e-6 ? ( abs( w ) + sqrt( max( droite ? dd : dg, 0.0 ) ) ) / ( 2.0 * kr ) : 1e4, tl = kr > 1e-6 ? max( td, tg ) : 1e4;',
    '  float ts = P.y / max( - y, 0.0008 ), q = u + ( w - k * ts ) * ts, sg = uProche.x + pa + ra * ts, wq = max( fwidth( q ), 0.002 ), ws = max( fwidth( sg ), 0.01 );',
    '  vec3 ciel = mCielDe( normalize( vec3( Rw.x, max( Rw.y, 0.004 ), Rw.z ) ) ), c = ciel;',
    /* côté vide, sous l’horizon : la mer ou les versants, plus sombres et plus bleus que l’horizon qui les éclaire, et que la brume éclaircit au loin ; plus bas que la route, jamais plus clairs qu’un sol à la même distance, même à contre-jour */
    '  if ( Rw.y < 0.0 ) { c = mix( ciel, ciel * vec3( 0.30, 0.42, 0.50 ), mTraverse( Rw * min( max( cameraPosition.y, 4.0 ) / max( - Rw.y, 0.0003 ), 3e4 ), cameraPosition.y ) ); if ( y < 0.0 ) c = min( c, mix( ciel, vec3( 0.10, 0.13, 0.15 ) * Eh, exp( - ts * 0.0016 ) ) ); }',
    /* le sol : la chaussée d’un bord à l’autre ; au-delà la terre, ou le revêtement des villes ; jamais de ciel sous l’horizon */
    '  if ( y < 0.0 ) {',
    '    float axe = ( uMurs.w - uMurs.z ) * 0.5, tr = clamp( ( 1.5 - abs( fract( sg / 13.0 ) - 0.5 ) * 13.0 ) / ws + 0.5, 0.0, 1.0 ), fs = clamp( log2( ws * 12.0 ), 0.0, 8.0 ), hors = clamp( max( - uMurs.z - q, q - uMurs.w ) / wq + 0.5, 0.0, 1.0 );',
    '    float blanc = clamp( ( 0.07 - abs( q - axe ) ) / wq + 0.5, 0.0, 1.0 ) * min( 1.0, 0.14 / wq ) * mix( tr, 0.23, smoothstep( 1.5, 5.0, ws ) ) * ( 1.0 - uCot2.y ); vec4 g = textureLod( mGrain, vec2( q, sg ) * 0.045, fs ), nr = rives( - pa - ra * ts ); float nat = q > 0.0 ? nr.w : nr.z;',
    '    vec3 sol = vec3( 0.150, 0.146, 0.138 ) * ( 0.80 + 0.45 * g.a ) * ( 1.0 - 0.35 * uProche.w ); sol = mix( sol, vec3( 0.55 ), blanc * 0.8 );',
    '    sol = mix( sol, nat > 0.5 ? vec3( 0.25, 0.24, 0.22 ) * ( 0.80 + 0.45 * g.a ) : terre( g, textureLod( mGrain, vec2( sg, q ) * 0.011, fs * 0.5 ).a ), hors ) * Eh;',
    '    sol = mix( sol, ciel * 0.45, uProche.w * 0.45 * smoothstep( 0.30, 0.0, - y ) * ouvert );',
    '    c = mix( c, mix( ciel, sol, max( exp( - ts * 0.0016 ), vSousTerreT.w ) ), smoothstep( 0.0, 0.004, - y ) * ( 1.0 - hors * clamp( - nat, 0.0, 1.0 ) * smoothstep( 0.0, - 0.01, Rw.y ) ) );',
    '  }',
    /* les bords, du plus lointain au plus proche : un talus, au soleil ou à l’ombre selon le côté où il regarde ; un mur ; des maisons et leurs fenêtres. La distance les fond */
    '  vec3 T = vec3( tl, tb, tm ), S = uProche.x + pa + ra * T, F = clamp( log2( fwidth( S ) * 14.0 ), 0.0, 7.0 );',
    '  for ( int i = 0; i < 3; i ++ ) {',
    '    float t = T[ i ], s = S[ i ], x = pa + ra * t, hm = P.y + y * t, cote = ( i == 0 ) == droite ? 0.0 : 1.0; if ( t > 900.0 || y < 0.0 && t > ts ) continue;',
    '    vec4 nr = rives( - x ), g = textureLod( mGrain, vec2( s, hm * 1.3 ) * 0.041 + cote * 0.37, F[ i ] ); float H = mix( nr.x, nr.y, cote ), nat = mix( nr.z, nr.w, cote ), n = textureLod( mGrain, vec2( s * 0.0065 + cote * 0.37, 0.13 + cote * 0.21 ), min( t / 40.0, 4.0 ) ).a;',
    '    float ha = mix( nat > 0.5 ? H : H * ( 0.55 + 0.9 * n ) + ( g.r - 0.4 ) * min( H * 0.25, 0.7 ), 9.0, vSousTerreT.w ); vec2 nt = ( uAxe.xy + ( uCourbe.x - 2.0 * uCourbe.y * x ) * uAxe.zw ) * ( 1.0 - 2.0 * cote );',
    '    vec3 jour = ( mix( uSolE, uCielE, 0.55 ) + uLumCoul * 0.65 * max( dot( normalize( vec3( nt.x, nat > 0.5 ? 0.0 : 0.8, nt.y ) ), uLumDir ), 0.0 ) ) * RECIPROCAL_PI * ouvert + lampe, v = nat > 1.5 ? rRives( s, hm, cote, clamp( t / 160.0, 0.0, 1.0 ), 2.0, jour ) * mix( vec3( 1.30, 1.05, 0.85 ), vec3( 1.25, 1.30, 1.35 ), step( 0.5, fract( floor( s / 14.0 ) * 0.618 + cote * 0.3 ) ) )',
    '      : ( nat > 0.5 ? vec3( 0.29, 0.28, 0.26 ) * ( 0.65 + 0.6 * g.g ) * ( 0.75 + 0.25 * smoothstep( 0.01, 0.03, abs( fract( s / 5.0 ) - 0.5 ) ) ) : terre( g, textureLod( mGrain, vec2( s * 0.011 + cote * 0.53, hm * 0.02 ), F[ i ] * 0.5 ).a ) ) * jour;',
    '    v = mix( v, vec3( 0.34, 0.33, 0.31 ) * lampe * ( 0.80 + 0.25 * smoothstep( 0.10, 0.16, abs( fract( s / 6.0 ) - 0.5 ) ) ), vSousTerreT.w );',
    '    c = mix( c, mix( ciel, v, max( exp( - t * 0.0016 ), 0.4 ) ), smoothstep( 0.02 + t * 0.004, - 0.02 - t * 0.004, hm - ha ) * ( i < 2 ? smoothstep( 320.0, 160.0, t ) : 1.0 ) );',
    '  }',
    '  if ( vSousTerreT.w > 0.0 && y > 0.01 ) { float tv = ( 5.2 - P.y ) / y, qv = u + ( w - k * tv ) * tv, sv = uProche.x + pa + ra * tv; if ( tv < tm ) c = mix( c, vec3( 0.20 ) * lampe + vSousTerreT.rgb * smoothstep( 0.75, 0.45, abs( fract( sv / 9.0 ) - 0.5 ) * 9.0 ) * smoothstep( 0.42, 0.24, abs( abs( qv ) - 1.9 ) ) * 3.0 * smoothstep( 110.0, 30.0, tv ), vSousTerreT.w ); }',
    '  return c;',
    '}',
    'float net( const in float d, const in float w ) { return clamp( 0.5 - d / w, 0.0, 1.0 ); }',
    /*
     * Ceux qui suivent, du plus loin au plus près, posés sur cette route. Quatre nombres quatre fois : place (repère de la voiture) et part visible ; cap (cosinus, sinus), demi-largeur, demi-longueur ;
     * teinte, phares ; ceinture, toit, recul du pare-brise, stop. À la taille d’une glace, trois plans font une voiture : la face, la cabine en retrait, le flanc. px : l’angle d’un pixel.
     */
    'uniform vec4 uSuit[ 20 ]; uniform int uSuitN;',
    'vec3 suiveurs( in vec3 c, const in vec3 O, const in vec3 D, const in vec3 ciel, const in float px ) {',
    '  float ouvert = 1.0 - vSousTerreT.w, noir = max( uNuit, vSousTerreT.w ); vec3 L = uLumDir * uMonde3, S = uLumCoul * ouvert * 0.8, lampe = vSousTerreT.rgb * vSousTerreT.w * ( 0.12 + 0.45 * vSousTerre.w ), E0 = mix( uSolE, uCielE, 0.55 ) * ouvert + lampe, verre = ciel * 0.20 * ouvert + E0 * 0.004;',
    '  for ( int i = 0; i < 5; i ++ ) {',
    '    if ( i >= uSuitN ) break; vec4 A = uSuit[ i * 4 ], B = uSuit[ i * 4 + 1 ], T = uSuit[ i * 4 + 2 ], G = uSuit[ i * 4 + 3 ];',
    '    vec3 o = O - A.xyz, d = D; o.xz = vec2( B.x * o.x + B.y * o.z, B.x * o.z - B.y * o.x ); d.xz = vec2( B.x * d.x + B.y * d.z, B.x * d.z - B.y * d.x );',
    '    float av = d.z > 0.0 ? 1.0 : - 1.0, co = d.x > 0.0 ? 1.0 : - 1.0, dz = av * max( abs( d.z ), 0.001 ), dx = co * max( abs( d.x ), 0.001 ), l = B.z, H = G.x, haut = G.y, tole = G.z > 0.7 ? 0.74 : 0.93;',      // av > 0 : on voit l’avant
    /* pare-brise, lunette et vitres de côté penchent au-dessus de la ceinture : les trois plans se rejoignent aux montants */
    '    float pp = min( 0.9, G.z * 1.6 ), pl = G.z > 0.7 ? 0.5 : 0.04, rp = max( G.z - 0.10, 0.02 ), pente = av > 0.0 ? pp : pl, za = - B.w - av * o.z + ( av > 0.0 ? rp : 0.10 ), dev = l * ( 1.0 - tole ) / ( haut - H );',
    '    float t0 = o.y / max( - d.y, 0.0005 ), t1 = ( - av * B.w - o.z ) / dz, t2 = za / abs( dz ), t3 = ( - co * l - o.x ) / dx, bas = step( d.y, 0.0 ) * A.w, k; vec3 m;',
    '    if ( o.y + d.y * t2 > H ) t2 = ( za + pente * ( o.y - H ) ) / max( abs( dz ) - pente * d.y, 0.001 ); if ( o.y + d.y * t3 > H ) t3 = ( l + co * o.x - dev * ( o.y - H ) ) / min( dev * d.y - abs( dx ), - 0.0005 );',
    /* au sol : l’ombre, et la nuit la nappe de ses phares */
    '    vec2 g = o.xz + d.xz * t0; c *= 1.0 - bas * 0.65 * smoothstep( 0.30, - 0.35, carre( g, vec2( l, B.w ), 0.4 ) ); float u = - B.w - g.y; c += vec3( 1.0, 0.94, 0.82 ) * bas * T.w * noir * 0.05 * smoothstep( 0.0, 3.0, u ) * exp( - max( u, 0.0 ) * 0.10 ) * smoothstep( 1.2 + 0.16 * u, 0.2, abs( g.x ) );',
    /* le flanc : caisse, roues, vitres */
    '    vec2 f = vec2( o.z + d.z * t3, o.y + d.y * t3 ); float w = px * t3, wz = w / max( abs( d.x ), 0.02 ), mo = f.y - H; k = net( abs( f.x ) - B.w, wz ); m = T.rgb * ( E0 + S * max( - co * dot( B.xy, L.xz ), 0.0 ) );',
    '    m = mix( m, m * 0.35, smoothstep( 0.42, 0.28, f.y ) ); float vi = net( - B.w + rp + 0.16 + mo * pp - f.x, wz ) * net( f.x - B.w + 0.26 + mo * pl, wz ); m = mix( m, verre * PI, net( 0.04 - mo, w ) * net( f.y - haut + 0.13, w ) * vi );',
    '    k *= net( 0.24 - f.y, w ) * mix( net( f.y - haut, w ) * net( - B.w + rp + mo * pp - f.x, wz ) * net( f.x - B.w + 0.10 + mo * pl, wz ), 1.0, net( mo, w ) ); float ro = net( min( length( f - vec2( 0.63 * B.w, 0.31 ) ), length( f + vec2( 0.63 * B.w, - 0.31 ) ) ) - 0.31, w ); m = mix( m, E0 * 0.02, ro ); k = max( k, ro );',
    '    c = mix( c, mix( ciel, m * RECIPROCAL_PI, exp( - max( t3, 0.0 ) * 0.0016 ) ), k * step( 0.0, t3 ) * A.w );',
    /* la cabine et, dessous, le capot */
    '    vec2 q = o.xy + d.xy * t2; w = px * t2; q.x /= mix( 0.97, tole, clamp( ( q.y - H ) / ( haut - H ), 0.0, 1.0 ) ); k = net( carre( vec2( q.x, q.y - 0.5 * haut ), vec2( l, 0.5 * haut ), 0.20 ), w ) * step( 0.34, q.y ) * step( 0.0, t2 );',
    '    m = T.rgb * ( q.y < H ? uCielE * ouvert + S * max( L.y, 0.0 ) + lampe : E0 + S * max( av * dot( vec2( B.y, - B.x ), L.xz ), 0.0 ) ); m = mix( m, verre * PI, net( carre( vec2( q.x, q.y - 0.5 * ( H + haut ) + 0.03 ), vec2( l - 0.10, 0.5 * ( haut - H ) - 0.06 ), 0.10 ), w ) );',
    '    c = mix( c, mix( ciel, m * RECIPROCAL_PI, exp( - max( t2, 0.0 ) * 0.0016 ) ), k * A.w );',
    /* la face : bouclier, calandre ou coffre, plaque, optiques, bas des pneus */
    '    q = o.xy + d.xy * t1; w = px * t1; float x = abs( q.x ), hf = G.z > 0.2 ? H * 0.90 : H + 0.05; k = net( carre( vec2( x, q.y - 0.5 * hf - 0.11 ), vec2( l, 0.5 * hf - 0.11 ), 0.16 ), w ); m = T.rgb * ( E0 + S * max( av * dot( vec2( B.y, - B.x ), L.xz ), 0.0 ) );',
    '    m = mix( m, E0 * 0.03, av > 0.0 ? max( net( carre( vec2( x, q.y - 0.44 * H ), vec2( l * 0.62, 0.10 ), 0.05 ), w ), 0.8 * net( q.y - 0.29, w ) ) : 0.8 * net( q.y - 0.34, w ) ); m = mix( m, E0 * 0.62, net( carre( vec2( x, q.y - ( av > 0.0 ? 0.40 : 0.62 ) * H ), vec2( 0.26, 0.055 ), 0.01 ), w ) );',
    '    vec2 op = av > 0.0 ? vec2( l - 0.25, 0.71 * H ) : vec2( l - 0.17, 0.84 * H ); vec3 feu = av > 0.0 ? vec3( 1.0, 0.95, 0.85 ) * T.w * ( 1.6 + 2.0 * noir ) : vec3( 1.0, 0.02, 0.01 ) * ( min( T.w, 1.0 ) * 0.7 + G.w * 2.4 );',
    '    m = mix( m, ( av > 0.0 ? E0 * 0.42 : E0 * vec3( 0.40, 0.012, 0.01 ) ) + feu * PI, net( carre( vec2( x, q.y ) - op, av > 0.0 ? vec2( 0.15, 0.065 ) : vec2( 0.12, 0.09 ), 0.05 ), w ) );',
    '    float pn = net( carre( vec2( x - l + 0.14, q.y - 0.16 ), vec2( 0.10, 0.17 ), 0.03 ), w ); m = mix( m, E0 * 0.015, pn * ( 1.0 - k ) ); k = max( k, pn ); c = mix( c, mix( ciel, m * RECIPROCAL_PI, exp( - max( t1, 0.0 ) * 0.0016 ) ), k * step( 0.0, t1 ) * A.w );',
    /* l’éclat des feux, et son reflet étiré sur la chaussée mouillée : les mêmes forces que dans la circulation */
    '    float fo = av > 0.0 ? ( 0.10 + 0.95 * pow( abs( d.z ), 7.0 ) ) * T.w * ( 0.12 + 0.32 * noir ) : abs( d.z ) * ( G.w * 0.46 + 0.12 * noir ); vec3 ton = av > 0.0 ? vec3( 1.0, 0.94, 0.82 ) : vec3( 1.0, 0.03, 0.02 );',
    '    if ( fo > 0.0 ) for ( int j = 0; j < 2; j ++ ) { vec3 b = vec3( j == 0 ? op.x : - op.x, op.y, - av * ( B.w + 0.05 ) ) - o; float t = dot( b, d ), tm = ( av > 0.0 ? 0.18 + 0.24 * noir * T.w : 0.20 + 0.10 * noir ) + t * 0.0035, r = length( b - d * t ) / tm; vec2 e = vec2( b.x - d.x * t, b.y - 2.0 * op.y - d.y * t ) / vec2( tm * 0.8, 1.1 );',
    '      if ( t > 0.5 ) c += ton * fo * A.w * ( pow( max( 1.0 - r, 0.0 ), 3.0 ) * 0.42 + 0.60 * exp( - r * r * 42.0 ) + uProche.w * 0.22 * exp( - dot( e, e ) * 3.0 ) ); }',
    '  }',
    '  return c;',
    '}',
    'void main() {',
    '  vec3 V = normalize( vRel ), n = normalize( uMonde3 * normalize( vGn ) ), Rw = reflect( V, n ), R = Rw * uMonde3; float px = 0.7 * length( fwidth( R ) );',                    // R : dans la voiture
    '  float t = ( uLun2.x - vPl.z ) / max( R.z, 0.01 ); vec2 q = vPl.xy + R.xy * t; float dehors = 1.0 - smoothstep( -0.006, 0.006, carre( q - uLun.xy, uLun.zw, uLun2.y ) );',
    '  float cx = R.x > 0.0 ? 1.0 : - 1.0, tc = ( cx * uCot.x - vPl.x ) / ( abs( R.x ) > 0.001 ? R.x : 0.001 ); vec2 c = vPl.yz + R.yz * tc; if ( tc > 0.0 && tc < t ) dehors = uCot.x > 0.0 ? 1.0 - smoothstep( -0.006, 0.006, carre( c - uCot.yz, vec2( uCot.w, uCot2.x ), 0.05 ) ) : 0.0;',
    '  dehors = max( dehors, uLun2.z * smoothstep( uLun2.w - 0.01, uLun2.w + 0.01, vPl.y + R.y * min( t, max( tc, 0.0 ) ) ) );',
    '  float ouvert = 1.0 - vSousTerreT.w; vec3 dans = ( ( uCielE * 0.045 + uLumCoul * 0.006 ) * ouvert + vSousTerreT.rgb * vSousTerreT.w * 0.006 ) * ( 0.55 + 0.9 * smoothstep( -0.25, 0.35, R.y ) ) + uCab * vec3( 0.05, 0.035, 0.02 );',
    '  for ( int i = 0; i < 4; i ++ ) { vec4 T = uTetes[ i ]; float s = ( T.z - vPl.z ) / max( R.z, 0.01 ); vec2 h = vPl.xy + R.xy * s - T.xy; float o = smoothstep( 0.004, -0.004, carre( h, uTetes2[ i ].xy, uTetes2[ i ].z ) ) * step( 0.001, T.w ); dehors *= 1.0 - o; dans = mix( dans, dans * T.w, o ); }',
    '  float flanc = 0.0;',                                             // rétroviseurs de porte (vFl.w = 1) : dehors partout, sauf le flanc de la voiture au bord
    '  if ( vFl.w > 0.5 ) {',
    '    dehors = 1.0; float tf = ( vFl.x - vPl.x ) / ( abs( R.x ) > 0.0005 ? R.x : 0.0005 ); vec2 h = vPl.zy + R.zy * tf; flanc = ( tf > 0.0 ? 1.0 : 0.0 ) * step( R.x * vFl.x, 0.0 ) * smoothstep( vFl.z, vFl.z - 0.25, h.x ) * smoothstep( vFl.y + 0.33, vFl.y + 0.27, h.y );',
    '    vec3 E = ( ( mix( uSolE, uCielE, 0.55 ) + uLumCoul * 0.10 ) * ouvert + vSousTerreT.rgb * vSousTerreT.w * 0.35 ) * RECIPROCAL_PI; dans = mix( uTeinte * E * 0.85 + mCielDe( vec3( - Rw.x, abs( Rw.y ) + 0.15, Rw.z ) ) * 0.10 * ouvert, vec3( 0.012 ) * E + mCielDe( vec3( - Rw.x, abs( Rw.y ) + 0.25, Rw.z ) ) * 0.07 * ouvert, smoothstep( vFl.y - 0.01, vFl.y + 0.01, h.y ) );',
    '    dehors = 1.0 - flanc;',
    '  }',
    '  vec3 col = dans;',
    '  float hausse = vFl.w > 0.5 ? 0.0 : uHausse;\n  if ( dehors > 0.0 ) { vec3 e = uRetroOk.x > 0.5 ? texture2D( uRetro, vec2( 0.5 - 0.5 * R.x / max( R.z, 0.01 ) / uRetroOk.y, 0.5 + 0.5 * ( R.y + hausse ) / max( R.z, 0.01 ) / uRetroOk.z ) ).rgb : suiveurs( derriere( vRel - uCentre, normalize( Rw + uMonde3[ 1 ] * hausse ), R.y + hausse ), ( vRel - uCentre ) * uMonde3, vec3( R.x, R.y + hausse, R.z ), mCielDe( normalize( vec3( Rw.x, 0.02, Rw.z ) ) ), max( px, 0.0002 ) ); col = mix( dans, e * vec3( 0.80, 0.84, 0.83 ), dehors ); }',
    '  gl_FragColor = vec4( col * 0.88 + uCielE * 0.0015 * ouvert, 1.0 );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'
  ].join('\n');
  /*
   * Essuie-glaces, gauche puis droit : axe de rotation (la normale du verre balayé, ajustée pour que la raclette suive le galbe à quelques millimètres) et angle de repos (degrés) :
   * au repos, le balai se couche au ras de la baie, plus bas que dans le modèle. Il monte en tournant dans le sens négatif.
   */
  var BALAIS = {
    pitchoun: [[-0.083, 0.832, -0.548, 15], [0.076, 0.745, -0.662, 8]], farandole: [[-0.131, 0.462, -0.877, 5], [0.132, 0.428, -0.894, 8]], girelle: [[-0.089, 0.858, -0.506, 12], [0.060, 0.776, -0.628, 9]],
    nacre: [[-0.083, 0.883, -0.462, 14], [0.064, 0.796, -0.602, 8]], bastidon: [[-0.090, 0.728, -0.680, 11], [0.038, 0.648, -0.761, 8]]
  };
  /* grille du levier : place de chaque rapport (gauche → droite, arrière → avant) ; marche arrière en bas à droite */
  var GRILLE = { '-1': [1, 0], 0: [0.5, 0.5], 1: [0, 1], 2: [0, 0], 3: [0.5, 1], 4: [0.5, 0], 5: [1, 1], 6: [1, 0] };
  /*
   * Les écrans du tableau de bord, dessinés au jeu (même forme que ceux des avions). X.v : état de la voiture (§ 5.2) ; X.bord : ce que passe a.maj (feux, carte…).
   * ctx.carte (facultatif) = { points:[x, z, x, z…], n (nombre de points), distance (m), sens −1|0|1, texte, limite (km/h), metres (hauteur de l’écran, 420) } : la route à suivre, vers l’avant.
   * Les clés sont des nombres : rien ne s’alloue tant que l’affichage ne change pas.
   */
  var POLICE = '-apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif';
  function kmh(X) { var v = X.v; return v ? Math.round(Math.abs(v.vitesse || 0) * 3.6) : 0; }
  function rapportTxt(X, elec) { var r = X.v ? X.v.rapport | 0 : 0; return r < 0 ? 'R' : r === 0 ? 'N' : elec ? 'D' : '' + r; }
  function mot(c, t, x, y, h, coul, al, gras) { c.font = (gras || 500) + ' ' + h + 'px ' + POLICE; c.textAlign = al || 'left'; c.textBaseline = 'middle'; c.fillStyle = coul; c.fillText(t, x, y); }
  /* un nom de rue trop long s’arrête avant la distance */
  function tenir(c, t, place, h, gras) { c.font = gras + ' ' + h + 'px ' + POLICE; if (c.measureText(t).width <= place) return t; var n = t.length; while (n > 1 && c.measureText(t.slice(0, n).trim() + '…').width > place) n--; return t.slice(0, n).trim() + '…'; }
  function pave(c, x, y, l, h, r, coul) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + l, y, x + l, y + h, r); c.arcTo(x + l, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + l, y, r); c.closePath(); if (coul) { c.fillStyle = coul; c.fill(); } }
  function heureTxt(X) { var h = X.heure === undefined ? 10 : X.heure, m = Math.floor(h * 60 + 0.001) % 1440, q = m % 60; return Math.floor(m / 60) + ':' + (q < 10 ? '0' : '') + q; }
  function cleBord(X) { var v = X.v, b = X.bord || VIDE; return kmh(X) + 1000 * ((v ? v.rapport | 0 : 0) + 1) + 10000 * Math.round(X.essence * 40) + 500000 * (b.phares | 0) + 2000000 * (X.heure ? Math.floor(X.heure * 60) % 1440 : 0) + (b.gAllume ? 0.25 : 0) + (b.dAllume ? 0.5 : 0); }
  function fleche(c, x, y, s, t, coul) { c.fillStyle = coul; c.beginPath(); c.moveTo(x + s * t, y); c.lineTo(x, y - t * 0.8); c.lineTo(x, y - t * 0.34); c.lineTo(x - s * t * 0.9, y - t * 0.34); c.lineTo(x - s * t * 0.9, y + t * 0.34); c.lineTo(x, y + t * 0.34); c.lineTo(x, y + t * 0.8); c.closePath(); c.fill(); }
  function clignos(c, X, x0, x1, y, t) { var b = X.bord || VIDE; fleche(c, x0, y, -1, t, b.gAllume ? '#35d56a' : 'rgba(255,255,255,0.07)'); fleche(c, x1, y, 1, t, b.dAllume ? '#35d56a' : 'rgba(255,255,255,0.07)'); }
  function jauge(c, x, y, l, h, v, coul, fond) { pave(c, x, y, l, h, h / 2, fond); if (v > 0.02) pave(c, x, y, Math.max(h, l * v), h, h / 2, coul); }
  function phareTxt(c, X, x, y, coul) { var p = (X.bord || VIDE).phares | 0; if (!p) return; c.strokeStyle = p > 1 ? '#4a9dff' : coul; c.lineWidth = 3; c.beginPath(); c.arc(x, y, 9, -1.5708, 1.5708, true); c.closePath(); c.stroke(); for (var i = -1; i < 2; i++) { c.beginPath(); c.moveTo(x + 6, y + i * 7); c.lineTo(x + 19, y + i * 7 + (p > 1 ? 0 : 4)); c.stroke(); } }

  /* carte : nez vers le haut, route à suivre en couleur ; sans carte fournie, l’heure et le nom de la voiture */
  function sombre(X) { return (X.bord || VIDE).nuit > 0.4 ? 1 : 0; }
  function carte(l, h, J) {
    var S = J, N = J.nuit ? { nom: J.nom, pied: J.pied, fond: '#0c1116', bord: J.nuit, route: J.route, moi: '#eaf2f8', bandeau: '#18222b', encre: '#e6ebef', doux: '#83909b' } : J;      /* J.nuit : couleur du liseré de la route, écran assombri à la tombée du jour */
    return {
      l: l, h: h, fond: function (c, X) { S = sombre(X) ? N : J; c.fillStyle = S.fond; c.fillRect(0, 0, l, h); },
      cle: function (X) { var v = X.v, k = (X.bord || VIDE).carte; return (X.heure ? Math.floor(X.heure * 60) : 0) + sombre(X) * 0.5 + (k && v ? Math.round(v.x / 3) * 7919 + Math.round(v.z / 3) * 104729 + Math.round(v.cap / 3) * 0.004 + (k.distance ? Math.round(k.distance / 20) * 1e8 : 0) : 0); },
      dessin: function (c, X) {
        var v = X.v, k = (X.bord || VIDE).carte, i, x, y, e = h / (k && k.metres || 420), bx = l * 0.5, by = h * 0.72;
        if (k && k.points && v) {
          var a = -v.cap * 0.0174533, ca = Math.cos(a) * e, sa = Math.sin(a) * e; c.save(); c.beginPath(); c.rect(0, 0, l, h); c.clip(); c.lineJoin = c.lineCap = 'round';
          for (var p = 0; p < 2; p++) { c.beginPath(); for (i = 0; i < k.n; i++) { x = k.points[i * 2] - v.x; y = k.points[i * 2 + 1] - v.z; c.lineTo(bx + x * ca - y * sa, by + x * sa + y * ca); } c.lineWidth = (p ? 11 : 19) * h / 288; c.strokeStyle = p ? S.route : S.bord; c.stroke(); }
          c.translate(bx, by); c.fillStyle = S.moi; c.strokeStyle = '#ffffff'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, -15); c.lineTo(11, 12); c.lineTo(0, 6); c.lineTo(-11, 12); c.closePath(); c.fill(); c.stroke(); c.restore();
          if (k.texte) { c.fillStyle = S.bandeau; c.fillRect(0, 0, l, h * 0.25); if (k.sens) fleche(c, 36, h * 0.125, k.sens, 17, S.route); x = k.sens ? 66 : 18; y = l - 16; if (k.distance) { i = k.distance > 950 ? (k.distance / 1000).toFixed(1).replace('.', ',') + '\u00a0km' : Math.round(k.distance / 10) * 10 + '\u00a0m'; mot(c, i, y, h * 0.13, h * 0.118, S.encre, 'right', 600); y -= c.measureText(i).width + h * 0.06; } mot(c, tenir(c, k.texte, y - x, h * 0.118, 600), x, h * 0.13, h * 0.118, S.encre, 'left', 600); }
        } else { mot(c, heureTxt(X), l / 2, h * 0.43, h * 0.30, S.titre || S.encre, 'center', 300); mot(c, S.nom, l / 2, h * 0.68, h * 0.075, S.doux, 'center', 500); }
        c.fillStyle = S.bandeau; c.fillRect(0, h * 0.89, l, h * 0.11); mot(c, heureTxt(X), 16, h * 0.948, h * 0.078, S.encre, 'left', 600); mot(c, S.pied, l - 16, h * 0.948, h * 0.070, S.doux, 'right', 500);
      }
    };
  }
  var ECRANS = {
    pitchoun: function () {
      return {
        combine: { l: 320, h: 200, fond: function (c) { c.fillStyle = '#0b0e12'; c.fillRect(0, 0, 320, 200); }, cle: cleBord, dessin: function (c, X) {
          mot(c, '' + kmh(X), 176, 84, 96, '#f6f3ea', 'right', 300); mot(c, 'km/h', 186, 112, 20, '#9aa4ad', 'left', 500); pave(c, 246, 52, 50, 62, 10, '#1d242c'); mot(c, rapportTxt(X), 271, 85, 42, '#ffc42e', 'center', 600);
          clignos(c, X, 34, 286, 24, 13); phareTxt(c, X, 150, 24, '#35d56a'); mot(c, heureTxt(X), 22, 172, 22, '#c9cfd4', 'left', 500); jauge(c, 178, 167, 118, 10, X.essence, X.essence < 0.12 ? '#ff8a1e' : '#f6f3ea', '#252d35'); } },
        central: carte(480, 288, { nom: 'Pitchoun', pied: 'Radio Mimosa', fond: '#e9ece6', bord: '#c98a00', route: '#ffb81c', moi: '#1b6fd0', bandeau: '#22323e', encre: '#f7f8f6', doux: '#aeb9c2', nuit: '#6d4c06' })
      };
    },
    /* une ancienne n’a pas d’écran : seulement les rouleaux du compteur kilométrique */
    farandole: function () { return { combine: { l: 160, h: 40, fond: function (c) { c.fillStyle = '#060606'; c.fillRect(0, 0, 160, 40); }, cle: function (X) { return X.v ? Math.floor((X.v.distance || 0) / 100) : 0; }, dessin: function (c, X) {
      var n = 482615 + (X.v ? Math.floor((X.v.distance || 0) / 100) : 0), i, g; for (i = 5; i >= 0; i--) { g = c.createLinearGradient(0, 2, 0, 38); g.addColorStop(0, i === 5 ? '#5e574c' : '#0a0a0a'); g.addColorStop(0.5, i === 5 ? '#efe6d2' : '#262523'); g.addColorStop(1, i === 5 ? '#5e574c' : '#0a0a0a'); c.fillStyle = g; c.fillRect(3 + i * 26, 2, 24, 36); mot(c, '' + n % 10, 15 + i * 26, 21, 27, i === 5 ? '#8c1712' : '#efe6d2', 'center', 600); n = Math.floor(n / 10); } } } }; },
    girelle: function () {
      function ang(r) { return 2.45 + 4.55 * borne(r / 9000, 0, 1); }
      return {
        combine: { l: 360, h: 360, fond: function (c) {
          var g = c.createRadialGradient(180, 180, 40, 180, 180, 180), i, a; g.addColorStop(0, '#15181d'); g.addColorStop(1, '#040506'); c.fillStyle = g; c.fillRect(0, 0, 360, 360); c.lineCap = 'butt';
          c.lineWidth = 12; c.strokeStyle = '#c3201c'; c.beginPath(); c.arc(180, 180, 160, ang(7600), ang(9000)); c.stroke();
          for (i = 0; i <= 45; i++) { a = ang(i * 200); var gr = i % 5 === 0; c.lineWidth = gr ? 4 : 1.6; c.strokeStyle = i >= 38 ? '#ff5a4a' : '#e9edf0'; c.beginPath(); c.moveTo(180 + Math.cos(a) * 167, 180 + Math.sin(a) * 167); c.lineTo(180 + Math.cos(a) * (gr ? 145 : 155), 180 + Math.sin(a) * (gr ? 145 : 155)); c.stroke(); if (gr) mot(c, '' + i / 5, 180 + Math.cos(a) * 124, 180 + Math.sin(a) * 124, 27, i >= 38 ? '#ff5a4a' : '#e9edf0', 'center', 600); }
        }, cle: function (X) { return cleBord(X) + 0.0001 * Math.round((X.v ? X.v.regime : 0) / 30) + (X.v && X.v.regime > 7300 ? 0.1 : 0); }, dessin: function (c, X) {
          var r = X.v ? X.v.regime || 0 : 0, a = ang(r); mot(c, rapportTxt(X), 180, 172, 92, r > 7300 ? '#ff5a4a' : '#ffffff', 'center', 700); mot(c, '' + kmh(X), 180, 262, 44, '#ffffff', 'center', 500); mot(c, 'km/h', 180, 294, 16, '#98a2ab', 'center', 500); clignos(c, X, 128, 232, 326, 11); phareTxt(c, X, 174, 326, '#35d56a');
          c.lineCap = 'round'; c.strokeStyle = '#ff4a2e'; c.lineWidth = 6; c.beginPath(); c.moveTo(180 + Math.cos(a) * 74, 180 + Math.sin(a) * 74); c.lineTo(180 + Math.cos(a) * 160, 180 + Math.sin(a) * 160); c.stroke(); } },
        central: carte(400, 240, { nom: 'Girelle', pied: 'Écoute moteur', fond: '#0d1014', bord: '#5a1c10', route: '#ff5a32', moi: '#f2f4f6', bandeau: 'rgba(26,30,36,0.94)', encre: '#f2f4f6', doux: '#98a2ab' })
      };
    },
    nacre: function () {
      return {
        combine: { l: 720, h: 240, fond: function (c) { var g = c.createLinearGradient(0, 0, 0, 240); g.addColorStop(0, '#0c1216'); g.addColorStop(1, '#141c21'); c.fillStyle = g; c.fillRect(0, 0, 720, 240); }, cle: function (X) { return cleBord(X) + 0.001 * Math.round(puissance(X) * 60); }, dessin: function (c, X) {
          var p = puissance(X); mot(c, '' + kmh(X), 360, 98, 118, '#f3f6f7', 'center', 300); mot(c, 'km/h', 360, 170, 20, '#8fa0a8', 'center', 500);
          c.lineCap = 'round'; c.lineWidth = 12; c.strokeStyle = '#26323a'; c.beginPath(); c.arc(130, 122, 78, 2.35, 7.07); c.stroke(); c.strokeStyle = p < 0 ? '#3fd48a' : '#8fd3ff'; c.beginPath(); if (p < 0) c.arc(130, 122, 78, 3.25 + p * 0.9, 3.25); else c.arc(130, 122, 78, 3.25, 3.25 + p * 3.82); c.stroke(); mot(c, p < -0.02 ? 'RECHARGE' : 'PUISSANCE', 130, 122, 15, '#8fa0a8', 'center', 600);
          mot(c, Math.round(X.essence * 100) + '\u00a0%', 590, 92, 44, '#f3f6f7', 'center', 400); jauge(c, 520, 126, 140, 14, X.essence, X.essence < 0.12 ? '#ff8a1e' : '#3fd48a', '#26323a'); mot(c, Math.round(X.essence * 380) + '\u00a0km', 590, 164, 20, '#8fa0a8', 'center', 500);
          mot(c, rapportTxt(X, true), 360, 208, 30, '#8fd3ff', 'center', 700); mot(c, heureTxt(X), 690, 26, 22, '#c9d3d8', 'right', 500); clignos(c, X, 232, 488, 34, 14); phareTxt(c, X, 536, 34, '#35d56a'); } },
        central: carte(640, 400, { nom: 'Nacre', pied: 'Cabine\u00a0: 21\u00a0°C', fond: '#dfe6e6', bord: '#ffffff', route: '#2f7fd6', moi: '#e4483a', bandeau: 'rgba(250,252,252,0.94)', encre: '#1c2a30', doux: '#637680', nuit: '#173a5c' })
      };
    },
    bastidon: function () {
      return {
        combine: { l: 240, h: 120, fond: function (c) { c.fillStyle = '#1d0f04'; c.fillRect(0, 0, 240, 120); }, cle: cleBord, dessin: function (c, X) { var o = '#ff9b32'; mot(c, '' + kmh(X), 132, 52, 62, o, 'right', 500); mot(c, 'km/h', 140, 70, 16, o, 'left', 500); mot(c, rapportTxt(X), 212, 52, 40, o, 'center', 700); mot(c, heureTxt(X), 14, 102, 18, o, 'left', 500); jauge(c, 130, 97, 94, 9, X.essence, o, '#45250c'); clignos(c, X, 26, 216, 14, 9); } },
        central: carte(400, 240, { nom: 'Bastidon', pied: 'Tournée du jour', fond: '#e7e3d8', bord: '#ffffff', route: '#2d8a6a', moi: '#d2452f', bandeau: 'rgba(38,46,44,0.92)', encre: '#f4f1e8', titre: '#2b3431', doux: '#8f958c', nuit: '#14503c' })
      };
    }
  };
  /* électrique : −1 (récupération) à 1 (pleine puissance) */
  function puissance(X) { var v = X.v; return v ? borne((v.gaz || 0) - (v.vitesse > 2 && !(v.gaz > 0.02) ? 0.35 + 0.65 * borne((v.freins || 0) * 2, 0, 1) : 0), -1, 1) : 0; }
  function ecrans(id) { return ECRANS[id] ? ECRANS[id]() : {}; }

  function monter(id, fiche, o, THREE, paquet, image, cockpit) {
    var monde = o.monde, G3 = deplier(paquet), meta = paquet.meta, jetables = [], mort = false, i, V4 = THREE.Vector4, V3 = THREE.Vector3;
    var tex = new THREE.Texture(image); tex.flipY = false; tex.premultiplyAlpha = false; tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = o.qualite === 'haute' ? 8 : o.qualite === 'eco' ? 2 : 4; tex.needsUpdate = true; fermerApres(tex, image);
    var aPos = new THREE.BufferAttribute(G3.pos, 4), aNor = new THREE.BufferAttribute(G3.nor, 2), aUv = new THREE.BufferAttribute(G3.uv, 2), aInfo = new THREE.BufferAttribute(G3.info, 4), index = new THREE.BufferAttribute(G3.idx, 1);
    function geo() { var g = new THREE.BufferGeometry(); g.setAttribute('position', aPos); g.setAttribute('aNor', aNor); g.setAttribute('uv', aUv); g.setAttribute('aInfo', aInfo); g.setIndex(index); g.boundingSphere = new THREE.Sphere(new V3(0, 0.7, 0), 3.2); jetables.push(g); return g; }
    var gOpaque = geo(), gVitres = geo();
    var pieces = []; for (i = 0; i < 12; i++) pieces.push(new THREE.Matrix4());
    var cr = meta.roues, personne = meta.personne || [[0.42, 0.24, 0.16], [0.075, 0.13, 0.24], [0.035, 0.020, 0.012]];
    var U = uniformesMonde(monde, o.matieres, THREE), lum = THREE.UniformsUtils.clone(THREE.UniformsLib.lights), k;
    var boites = []; for (i = 0; i < 6; i++) boites.push(new V3(9, 9, 9)); (FICHES[id].efface || []).forEach(function (b, n) { boites[n * 2].set(b[0], b[1], b[2]); boites[n * 2 + 1].set(b[3], b[4], b[5]); });
    var P = {
      uPieces: { value: pieces }, uFlou: { value: new V4(0, 0, 0, 0) }, uEchelle: { value: meta.echelle }, uDedans: { value: 0 }, uEfface: { value: boites }, uPeau: { value: tex }, uTeinte: { value: new V3() }, uNacre: { value: new V3() }, uTon2: { value: new V3() },
      uPeinture: { value: new V4(0, 0.4, 0.12, 1) }, uFeux: { value: new V4(0, 0, 0, 0) }, uFeux2: { value: new V4(0, 0, 0, 1) }, uCentre: { value: new V3() }, uInverse: { value: new THREE.Matrix3() }, uMonde3: { value: new THREE.Matrix3() },
      uMurs: { value: new V4(3.2, 3.2, 8.5, 8.5) }, uAxe: { value: new V4(1, 0, 0, -1) }, uProche: { value: new V4(0, 0, 0.5, 0) }, uCroise: { value: [new V4(0, 0, 0, 0), new V4(0, 0, 0, 0)] },
      uCentreRoue: { value: new V4(cr[0][1], cr[0][2], cr[1][1], cr[1][2]) }, uPneu: { value: new V3(meta.jante, meta.pneu, (cr[0][0] + cr[1][0]) / 2) }, uEtrier: { value: new V3().fromArray(meta.etrier || [0.32, 0.02, 0.012]) }, uSellerie: { value: new V3().fromArray(meta.sellerie || [0.10, 0.045, 0.022]) },
      uPersonne: { value: [new V3().fromArray(personne[0]), new V3().fromArray(personne[1]), new V3().fromArray(personne[2])] }, uFeuEchelle: { value: meta.feuEchelle || 0.25 }, uCouvre: { value: meta.couvre || [1, 0.8, 0.5, 0.42, 0.38, 0.36, 0.4, 1] },
      uColleT: { value: null }, uColle: { value: new V4(0, 0, 1, 0) }, uColle2: { value: new V4(0, 0, 1, 0) }
    };
    for (k in U) P[k] = U[k]; for (k in lum) P[k] = lum[k];
    var g = monde.glsl, MONDE = [g.uniformes, g.ombreUniformes, g.brume, g.ombre].join('\n');
    var tete = TETE_F.replace('//MONDE//', '').replace('//GLSL//', MONDE);
    function mat(frag, plus) { var m = new THREE.ShaderMaterial({ uniforms: P, vertexShader: SOMMETS, fragmentShader: tete + '\n' + frag, lights: true }); for (var c in plus) m[c] = plus[c]; jetables.push(m); return m; }
    var mOpaque = mat(OPAQUE_F, {}), mVitres = mat(VITRES_F, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    var mOmbre = new THREE.ShaderMaterial({ uniforms: { uPieces: P.uPieces, uFlou: { value: new V4(0, 0, 0, 0) }, uEchelle: P.uEchelle, uDedans: { value: 0 }, uEfface: P.uEfface }, defines: { OMBRE_PORTEE: 1 }, vertexShader: SOMMETS, fragmentShader: '#include <common>\n#include <packing>\nvoid main() { gl_FragColor = packDepthToRGBA( gl_FragCoord.z ); }' }); jetables.push(mOmbre);
    var opaque = new THREE.Mesh(gOpaque, mOpaque), vitres = new THREE.Mesh(gVitres, mVitres), groupe = new THREE.Group();
    /* la carte d’ombres du socle est réglée pour un avion : 1,2 m de marge, qui décollerait l’ombre d’une voiture de ses roues */
    var so = monde.lumiereSoleil; if (so && so.shadow) so.shadow.bias = Math.max(so.shadow.bias, -0.00008);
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
    var voulu = null, feux = { stop: 0, recul: 0, g: 0, d: 0, phares: 0 }, temps = 0, clign = 0, essuie = 0, essuiePhase = 0, chemin = 0, bati = 0.5, pose = null, dedans = false, sale = 0.10, qTmp = new THREE.Quaternion(), vTmp = new V3(), eul = new THREE.Euler(), roulis = [0, 0, 0, 0], AXE_Y = new V3(0, 1, 0);
    var volantP = meta.volant ? { c: new V3().fromArray(meta.volant[0]), a: new V3().fromArray(meta.volant[1]) } : null, ess = [null, null]; if (meta.essuies) for (i = 0; i < 2; i++) { var e0 = meta.essuies[i === 0 ? 'essuieG' : 'essuieD']; if (e0) ess[i] = { c: new V3().fromArray(e0[0]), a: new V3().fromArray(BALAIS[id] ? BALAIS[id][i] : e0[1]).normalize(), r: (BALAIS[id] ? BALAIS[id][i][3] : 0) * 0.0174533 }; }
    var lumieres = [{ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, force: 0, codes: true }, { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, force: 0, codes: true }], phares = []; for (i = 0; i < F.length; i++) if (F[i][0] === 0) phares.push(F[i]); phares.sort(function (a, b) { return a[1] - b[1]; });

    /* tourne une pièce autour d’un axe passant par un point */
    function autour(m, c, axe, ang) { m.makeRotationAxis(axe, ang); vTmp.copy(c).applyMatrix4(m); m.setPosition(c.x - vTmp.x, c.y - vTmp.y, c.z - vTmp.z); }
    function roue(n, x, y, z, dy, braq, rot) {                            /* n : 0 à 3 ; la pièce « moyeu » suit sans tourner */
      var m = pieces[1 + n], h = pieces[5 + n]; eul.set(-rot, -braq, 0, 'YXZ'); m.makeRotationFromEuler(eul); vTmp.set(x, y, z).applyMatrix4(m); m.setPosition(x - vTmp.x, y - vTmp.y + dy, z - vTmp.z);
      eul.set(0, -braq, 0, 'YXZ'); h.makeRotationFromEuler(eul); vTmp.set(x, y, z).applyMatrix4(h); h.setPosition(x - vTmp.x, y - vTmp.y + dy, z - vTmp.z);
    }

    var a = { id: id, groupe: groupe, poste: cockpit, oeil: fiche.oeil, cameras: { capot: fiche.capot, poursuite: fiche.poursuite, large: fiche.large }, lumieres: lumieres, teintes: TEINTES[id], meta: meta };
    a.teinte = function (n) { var t = TEINTES[id][((n | 0) % TEINTES[id].length + TEINTES[id].length) % TEINTES[id].length]; P.uTeinte.value.fromArray(t.c); P.uNacre.value.fromArray(t.n); P.uTon2.value.fromArray(t.s); P.uPeinture.value.x = t.m; if (t.siege) P.uSellerie.value.fromArray(t.siege); a.teinteActuelle = n; };
    var colle = null, LA = COLLANTS[id], FIN = o.qualite === 'eco' ? 256 : 512;
    a.collant = function (l) {
      if (mort) return; if (colle) colle.dispose(); colle = null; var t = l && l.length ? decalque(l, FIN) : null;
      if (t) { colle = new THREE.CanvasTexture(t); colle.flipY = false; colle.premultiplyAlpha = true; colle.colorSpace = THREE.NoColorSpace; colle.anisotropy = tex.anisotropy * 2; fermerApres(colle, { close: function () { t.width = t.height = 0; } }); }      /* prémultipliée, comme la toile : rien ne se perd au bord */
      P.uColleT.value = colle; P.uColle.value.set(LA[0], LA[1], LA[2], colle ? 1 : 0); P.uColle2.value.set(LA[3], LA[4], LA[5], 0);
    };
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
      for (n = 0; n < 2; n++) if (ess[n]) autour(pieces[10 + n], ess[n].c, ess[n].a, ess[n].r - essuie * (ess[n].r + (meta.balayage || 1.27)));
      groupe.updateMatrixWorld(true);
      var e = groupe.matrixWorld.elements, cam = ctx.camera, c4 = cam ? cam.matrixWorld.elements : null, cx = c4 ? c4[12] : 0, cy = c4 ? c4[13] : 0, cz = c4 ? c4[14] : 0;
      P.uCentre.value.set(e[12] - cx, e[13] - cy, e[14] - cz); P.uMonde3.value.setFromMatrix4(groupe.matrixWorld); P.uInverse.value.copy(P.uMonde3.value).transpose();
      var l = Math.sqrt(e[0] * e[0] + e[2] * e[2]) || 1, rx = e[0] / l, rz = e[2] / l; chemin = (chemin + vit * dt) % 40000; P.uAxe.value.set(rx, rz, rz, -rx);
      var r = ctx.route, k2 = Math.min(1, dt * 3), M4 = P.uMurs.value; M4.x = vers(M4.x, r && r.hg !== undefined ? borne(r.hg, 0.3, 40) : 3.2, k2); M4.y = vers(M4.y, r && r.hd !== undefined ? borne(r.hd, 0.3, 40) : 3.2, k2); M4.z = vers(M4.z, r && r.dg ? borne(r.dg, 2, 60) : 8.5, k2); M4.w = vers(M4.w, r && r.dd ? borne(r.dd, 2, 60) : 8.5, k2);
      bati = vers(bati, ctx.bati === undefined ? 0.5 : +ctx.bati, k2); natG = r && r.ng || 0; natD = r && r.nd || 0;
      P.uProche.value.set(chemin, vit, bati, pluie); n = (M4.w - M4.z) * 0.5; trace(e, vit * dt, n); if (glace && dedans) { courber(e, n); glace.material.uniforms.uCot2.value.y = vers(glace.material.uniforms.uCot2.value.y, r && r.nu ? 1 : 0, k2); } if (glace) suivre(e, dedans && glace.material.uniforms.uRetroOk.value.x < 0.5 && ctx.autos || RIEN, n, nuit); if (!o.matieres) { U.vSousTerreT.value.w = borne(+ctx.tunnel || 0, 0, 1); }
      var cro = ctx.croises; for (n = 0; n < 2; n++) if (cro && cro[n] && cro[n].force > 0) P.uCroise.value[n].set(cro[n].x - cx, cro[n].y - cy, cro[n].z - cz, cro[n].force); else P.uCroise.value[n].w = 0;
      for (n = 0; n < 2; n++) if (phares[n]) { var L1 = lumieres[n], q = phares[n]; vTmp.set(q[1], q[2], q[3]).applyMatrix4(groupe.matrixWorld); L1.x = vTmp.x; L1.y = vTmp.y; L1.z = vTmp.z; vTmp.set(0, ph > 1 ? -0.012 : -0.020, -1).transformDirection(groupe.matrixWorld); L1.dx = vTmp.x; L1.dy = vTmp.y; L1.dz = vTmp.z; L1.force = borne(feux.phares, 0, 1) * (ph > 1 ? 14 : 19) * Math.max(0.15, nuit, U.vSousTerreT.value.w); /* de jour, sous la pluie, un phare ne se lit presque pas sur les murs */ L1.codes = ph < 2; }
      if (nivVoulu === 'auto') { var dx = e[12] - cx, dy = e[13] - cy, dz = e[14] - cz, d2 = c4 ? dx * dx + dy * dy + dz * dz : 0; niveau(d2 < 900 ? 0 : d2 < 8100 ? 1 : 2); }
      if (cockpit && dedans && cockpit.maj && ctx.poste !== false) majPoste(v, dt, ctx);
    };
    /*
     * Ceux qui suivent, pour les glaces. Notre trace (tous les quatre mètres : place, cap, axe de la route, distance faite, hauteur et nature des rives) dit par où la route passait : chacun s’y range par la distance faite
     * depuis et par son écart à l’axe, puis se pose sur la route que peint derriere(), courbée comme elle, de près sous l’angle exact où il est. Celui d’un autre étage de la corniche n’y paraît pas, ni celui d’une chaussée voisine ;
     * celui qui est encore dans l’épingle que nous venons de passer, hors de la route peinte, s’efface, et revient en se rangeant derrière nous.
     */
    var NT = 32, NS = 5, trX = new Float64Array(NT), trY = new Float64Array(NT), trZ = new Float64Array(NT), trC = new Float64Array(NT), trA = new Float64Array(NT), trD = new Float64Array(NT), trG = new Float64Array(NT), trH = new Float64Array(NT), trK = new Float64Array(NT), trL = new Float64Array(NT), TR = [trX, trY, trZ, trC, trA, trD, trG, trH, trK, trL], natG = 0, natD = 0, rives = [], nTr = 0, fait = 0, vuA = 0, capIci = 0, rang = [];
    for (i = 0; i < NS; i++) rang.push({ V: null, x: 0.5, z: 0.5, c: 0.5, note: 0.5 }); for (i = 0; i < 12; i++) rives.push(new V4());
    function trace(e, pas, axe) {
      var i, dx = e[12] - trX[0], dz = e[14] - trZ[0], d = Math.sqrt(dx * dx + dz * dz); if (pas < -0.004 || d > 20 || d >= 4 && -dx * e[8] - dz * e[10] < 0.7 * d || e[10] * Math.cos(trC[0]) < e[8] * Math.sin(trC[0])) nTr = 0;      /* marche arrière, remis en route ailleurs ou retourné : la trace ne vaut plus */
      fait = nTr ? trD[0] + d : 0; if (nTr && d < 4) return;      /* lue sur les places, jamais sur la durée de l’image : une image lente ne rapproche personne */
      for (i = 0; i < TR.length; i++) TR[i].copyWithin(1, 0); trX[0] = e[12]; trY[0] = e[13]; trZ[0] = e[14]; trC[0] = nTr ? Math.atan2(dx, -dz) : Math.atan2(-e[8], e[10]); trA[0] = axe; trD[0] = fait; trG[0] = P.uMurs.value.x; trH[0] = P.uMurs.value.y; trK[0] = natG; trL[0] = natD; if (nTr < NT) nTr++;
    }
    /*
     * La route derrière, vue d’ici : la peinte passe sous le même angle que la vraie en deux points de la trace, le plus loin avant vingt mètres (ou avant qu’elle ne se soit retournée : une épingle)
     * et celui du milieu. Lissé sur un mètre et demi de route : le point le plus loin change tous les quatre.
     */
    function angle(e, i, axe) {
      var c = trC[i - 1] - trC[i], dx, dz; c = trC[i] + Math.atan2(Math.sin(c), Math.cos(c)) / 2; dx = trX[i] - e[12] + trA[i] * Math.cos(c); dz = trZ[i] - e[14] + trA[i] * Math.sin(c);      /* entre les deux cordes qui s’y joignent */
      return (dx * e[0] + dz * e[2] - axe) / Math.max(dz * e[0] - dx * e[2], 1);
    }
    function courber(e, axe) {
      var k = nTr < 2 || fait < vuA ? 1 : (fait - vuA) / 1.5, i = 0, m = 0, plie = false, p = 0, q = 0, d = 0, g = P.uMurs.value.x, h = P.uMurs.value.y, ng = natG, nd = natD; vuA = fait; capIci = Math.atan2(-e[8], e[10]);
      for (; i < rives.length; i++) {
        for (; m < nTr && fait - trD[m] < i * 6; m++) { d = fait - trD[m]; g = trG[m]; h = trH[m]; ng = trK[m]; nd = trL[m]; }
        if (m < nTr) { q = (i * 6 - d) / Math.max(fait - trD[m] - d, 0.01); rives[i].set(vers(g, trG[m], q), vers(h, trH[m], q), vers(ng, trK[m], q), vers(nd, trL[m], q)); } else rives[i].set(g, h, ng, nd);
      }
      i = m = q = 0;
      while (m + 1 < nTr && fait - trD[m + 1] <= 20) { if (Math.cos(trC[m + 1] - capIci) < 0.35) { plie = true; break; } m++; }
      if (plie && !m) return; d = fait - trD[m];
      if (m && (plie || d > 10)) {
        while (i + 1 < m && fait - trD[i + 1] < d * 0.6) i++;
        q = angle(e, m, axe); if (i) { p = angle(e, i, axe); q = (q - p) / (trD[i] - trD[m]); p -= q * (fait - trD[i]); } else q /= d;
      }
      courbe.set(vers(courbe.x, borne(p, -0.4, 0.4), k), vers(courbe.y, borne(q, -0.1, 0.1), k));
    }
    function depasse(x) { return Math.max(-P.uMurs.value.z - x, x - P.uMurs.value.w); }      /* de combien ce point est hors de la route peinte */
    function suivre(e, l, axe, nuit) {
      var U5 = glace.material.uniforms, S5 = U5.uSuit.value, n = 0, i, j, k, m, b, q, V, o, sc, cc, dx, dz, x, z, note, ph, vu;
      for (i = 0; i < l.length; i++) {
        V = l[i]; if (!V.actif || V.fondu === 0 || !GABARITS[V.genre]) continue;
        for (b = 0, m = 2e4, k = 0; k < nTr; k++) { dx = V.x - trX[k]; dz = V.z - trZ[k]; q = dx * dx + dz * dz; if (q < m) { m = q; b = k; } }
        if (m >= 2e4 || Math.abs(V.y - trY[b]) > 3 + 0.12 * Math.sqrt(m)) continue;
        /* sur la corde qui arrive au point le plus proche, ou sur celle qui en part : rien ne saute quand on passe d’un point au suivant */
        sc = Math.sin(trC[b]); cc = Math.cos(trC[b]); dx = V.x - trX[b]; dz = V.z - trZ[b]; z = dz * cc - dx * sc; k = z < 0 ? b - 1 : b + 1; j = b; if (z < 0 && b) { j = k; sc = Math.sin(trC[j]); cc = Math.cos(trC[j]); z = dz * cc - dx * sc; }
        x = dx * cc + dz * sc + axe - trA[b]; if (k >= 0 && k < nTr) x -= (trA[k] - trA[b]) * borne(Math.abs(z / (trD[k] - trD[b])), 0, 1); z += fait - trD[b]; if (z < -2 || z > 120 || Math.abs(x) > 14 || depasse(x) > 1.2) continue;
        q = V.cap * 0.0174533 - trC[j]; note = z + (V.vide ? 45 : 0) + (Math.cos(q) < 0 ? 20 : 0); if (n === NS && note >= rang[NS - 1].note) continue;      /* d’abord ceux qui roulent derrière nous, puis ceux qu’on a croisés, enfin les garés */
        j = n < NS ? n++ : NS - 1; o = rang[j]; for (; j > 0 && rang[j - 1].note > note; j--) rang[j] = rang[j - 1]; rang[j] = o; o.V = V; o.x = x; o.z = z; o.c = q; o.note = note;
      }
      for (i = 1; i < n; i++) { o = rang[i]; for (j = i; j > 0 && rang[j - 1].z < o.z; j--) rang[j] = rang[j - 1]; rang[j] = o; }      /* le plus loin d’abord : les plus proches le couvrent */
      for (i = 0; i < n; i++) {
        o = rang[i]; V = o.V; z = Math.max(o.z, 0); k = lisse(50, 30, z); vu = lisse(1.2, 0.3, depasse(o.x)); dx = V.x - e[12]; dz = V.z - e[14]; x = dx * e[0] + dz * e[2]; m = dz * e[0] - dx * e[2]; if (m > 1) x *= z / m;      /* x : l’écart qui le montre sous son vrai angle */
        o.x += (courbe.x + courbe.y * z) * z; note = Math.abs(x - o.x); o.x += k * (x - o.x); o.c -= Math.atan(courbe.x + 2 * courbe.y * z); q = V.cap * 0.0174533 - capIci - o.c; o.c += k * Math.atan2(Math.sin(q), Math.cos(q)); b = GABARITS[V.genre]; q = teinteAuto(V); ph = V.vide ? 0 : V.appel ? 2 : (V.phares === undefined ? V.codes : V.phares) || (nuit > 0.35 ? 1 : 0);
        S5[i * 4].set(o.x, 0, o.z, vu * (V.fondu === undefined ? 1 : V.fondu) * lisse(120, 95, o.z) * lisse(4 + 0.06 * z, 1.5 + 0.03 * z, note)); S5[i * 4 + 1].set(Math.cos(o.c), Math.sin(o.c), b[0], b[1]); S5[i * 4 + 2].set(q[0], q[1], q[2], +ph); S5[i * 4 + 3].set(b[2], b[3], b[4], V.stop ? 1 : 0);
      }
      U5.uSuitN.value = n;
    }
    /* hauteur du sol sous chaque roue : le point le plus bas du pneu */
    function appuis(v) { var y0 = 0, n, w; for (n = 0; n < 4; n++) { w = v.roues[n]; y0 = w.y - cr[n >> 1][1]; if (n === 0) UT.uAppuis.value.x = y0; else if (n === 1) UT.uAppuis.value.y = y0; else if (n === 2) UT.uAppuis.value.z = y0; else UT.uAppuis.value.w = y0; } UT.uForce.value = v.enLair > 0.05 ? 0.5 : 1; }
    /* glace du rétroviseur : un petit maillage de plus, dans le poste */
    var glace = null, courbe = new THREE.Vector2(); if (cockpit && cockpit.meta && cockpit.meta.miroir) {
      var MI = cockpit.meta.miroir, gG = new THREE.BufferGeometry(), gp = [], gn = [], gf = [], gi = [], mm = MI.m, na = 24; jetables.push(gG);
      for (i = 0; i < na; i++) { var an = (i + 0.5) / na * 6.283185, ux = Math.cos(an), uy = Math.sin(an), dx0 = MI.l / 2 - MI.r, dy0 = MI.h / 2 - MI.r, qx = (ux > 0 ? dx0 : -dx0) + ux * MI.r, qy = (uy > 0 ? dy0 : -dy0) + uy * MI.r; gp.push(mm[0] * qx + mm[1] * qy + mm[3], mm[4] * qx + mm[5] * qy + mm[7], mm[8] * qx + mm[9] * qy + mm[11]); gn.push(mm[2], mm[6], mm[10]); gf.push(0, 0, 0, 0); if (i > 1) gi.push(0, i - 1, i); }
      (MI.portes || []).forEach(function (g) { var d = gp.length / 3, j, q, cote = g.c[0] < 0 ? -1 : 1, fl = Math.abs(g.flanc[0]); if (Math.abs(g.c[0]) > fl) for (j = 0; j < g.p.length; j++) fl = Math.min(fl, cote * (g.c[0] + g.p[j][0]) - 0.01); /* le flanc passe toujours entre la glace et l’habitacle */ for (j = 0; j < g.p.length; j++) { q = g.p[j]; gp.push(g.c[0] + q[0], g.c[1] + q[1], g.c[2] + q[2]); gn.push(g.n[0] + q[0] / g.r, g.n[1] + q[1] / g.r, g.n[2]); gf.push(cote * fl, g.flanc[1], g.flanc[2], 1); if (j > 1) gi.push(d, d + j - 1, d + j); } });
      gG.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); gG.setAttribute('aGn', new THREE.Float32BufferAttribute(gn, 3)); gG.setAttribute('aFlanc', new THREE.Float32BufferAttribute(gf, 4)); gG.setIndex(gi); var LU = MI.lunette || [0, 0.02, 0.5, 0.14, 1.45, 0.05], CO = MI.cotes || [0, 0, 0, 0, 0], TE = MI.tetes || [], t4 = [], t5 = []; for (i = 0; i < 4; i++) { var te = TE[i] || [0, 0, 1, 0, 0, 0, 0]; t4.push(new V4(te[0], te[1], te[2], te[6])); t5.push(new V4(te[3], te[4], te[5], 0)); }
      /* la glace du milieu se règle pour l’œil du conducteur : l’horizon au tiers du haut ; dessous, la route, et celui qui suit du toit aux phares. pente(h) : celle du reflet vu à la hauteur h de la glace */
      var OE = cockpit.oeil || VIDE, pente = function (h) { var x = mm[1] * h + mm[3] - (OE.x || 0), y = mm[5] * h + mm[7] - (OE.y || 0), z = mm[9] * h + mm[11] - (OE.z || 0), k = 2 * (x * mm[2] + y * mm[6] + z * mm[10]); return (y - k * mm[6]) / (z - k * mm[10]); }, haut = pente(MI.h / 2);
      var uG = { uCourbe: { value: courbe }, uRives: { value: rives }, uHausse: { value: 0.3 * (haut - pente(-MI.h / 2)) - haut }, uLun: { value: new V4(LU[0], LU[1], LU[2], LU[3]) }, uLun2: { value: new V4(LU[4], LU[5], MI.ouvert ? 1 : 0, MI.ouvert || 0) }, uCot: { value: new V4(CO[0], CO[1], CO[2], CO[3]) }, uCot2: { value: new V4(CO[4], 0, 0, 0) }, uTetes: { value: t4 }, uTetes2: { value: t5 }, uRetro: { value: null }, uRetroOk: { value: new V3(0, 0.47, 0.1763) }, uCab: { value: 0 }, uSuit: { value: [] }, uSuitN: { value: 0 } }; for (i = 0; i < NS * 4; i++) uG.uSuit.value.push(new V4()); for (k in P) uG[k] = P[k];
      var mG = new THREE.ShaderMaterial({ uniforms: uG, vertexShader: GLACE_V, fragmentShader: '#include <common>\n' + COMMUN_U + '\n' + MONDE + '\n' + REFLET + '\n' + GLACE_F }); jetables.push(mG); glace = new THREE.Mesh(gG, mG); glace.name = id + '.glace'; glace.frustumCulled = false; glace.renderOrder = 1; cockpit.groupe.add(glace);
      /*
       * le haut du rétroviseur traverse le pare-brise de quelques centimètres : la pluie du verre se dessinait par-dessus la glace. Un cache qui n’écrit que la profondeur, au contour de la coque
       * et ramené vers l’œil, passe juste avant le vitrage : les gouttes restent derrière. Aucun effet sur l’image par temps sec
       */
      var gK = new THREE.BufferGeometry(), kp = [], ki = [], bk = 0.006, mK = new THREE.ShaderMaterial({ vertexShader: CACHE_V, fragmentShader: 'void main() { gl_FragColor = vec4( 0.0 ); }', transparent: true, colorWrite: false, depthWrite: true });
      for (i = 0; i < na; i++) { an = (i + 0.5) / na * 6.283185; ux = Math.cos(an); uy = Math.sin(an); qx = (ux > 0 ? dx0 : -dx0) + ux * (MI.r + bk); qy = (uy > 0 ? dy0 : -dy0) + uy * (MI.r + bk); kp.push(mm[0] * qx + mm[1] * qy + mm[3], mm[4] * qx + mm[5] * qy + mm[7], mm[8] * qx + mm[9] * qy + mm[11]); if (i > 1) ki.push(0, i - 1, i); }
      gK.setAttribute('position', new THREE.Float32BufferAttribute(kp, 3)); gK.setIndex(ki); jetables.push(gK, mK); var cache = new THREE.Mesh(gK, mK); cache.name = id + '.cache'; cache.frustumCulled = false; cache.renderOrder = 2.5; cockpit.groupe.add(cache);
    }
    /* image vraie (qualité haute) : a.miroir(r.texture), r = GG.sim.voitures.retro(…) ; a.miroir(null) : reflet calculé */
    a.miroir = function (t) { if (!glace) return false; glace.material.uniforms.uRetro.value = t || null; glace.material.uniforms.uRetroOk.value.x = t ? 1 : 0; return true; };
    /* l’habitacle suit la voiture : pièces mobiles (clés du § 4.2) et écrans */
    var bord = { g: 0, d: 0, gAllume: false, dAllume: false, phares: 0, nuit: 0, pluie: 0, carte: null }, lampe = { plafond: 0, dehors: 1 }, chaud = 0.15, rapAvant = null, palG = 0, palD = 0, CAD = fiche.cadrans;
    function majPoste(v, dt, ctx) {
      var c = cockpit, f = voulu || VIDE; bord.g = f.detresse || f.g ? 1 : 0; bord.d = f.detresse || f.d ? 1 : 0; bord.gAllume = feux.g > 0.5; bord.dAllume = feux.d > 0.5; bord.phares = +f.phares || 0; bord.nuit = P.uFeux2.value.z; bord.pluie = +ctx.pluie || 0; bord.carte = ctx.carte || null;
      if (v) {
        if (rapAvant !== null && v.rapport !== rapAvant) { if (v.rapport > rapAvant) palD = 0.16; else palG = 0.16; } rapAvant = v.rapport; palG = Math.max(0, palG - dt); palD = Math.max(0, palD - dt); chaud = vers(chaud, v.moteur === false ? 0.1 : 0.52, dt * 0.02);
        c.regler('volant', 0.5 + borne(v.volant / 900, -0.5, 0.5)); c.regler('compteur', borne(Math.abs(v.vitesse) * 3.6 / CAD.vitesse, 0, 1)); c.regler('compte-tours', borne((v.regime || 0) / CAD.tours, 0, 1)); c.regler('carburant', borne(v.carburant === undefined ? 1 : v.carburant, 0, 1)); c.regler('temperature', chaud); c.regler('huile', v.moteur === false ? 0 : borne(0.32 + 0.34 * (v.regime || 0) / CAD.tours, 0, 1));
        var gr = GRILLE[v.rapport] || GRILLE[0]; c.regler('levier', borne((v.rapport + 1) / (CAD.rapports + 1), 0, 1)); c.regler('levier.x', gr[0]); c.regler('levier.y', gr[1]); c.regler('frein-main', borne(v.freinMain || 0, 0, 1)); c.regler('pedale.gaz', borne(v.gaz || 0, 0, 1)); c.regler('pedale.frein', borne(v.freins || 0, 0, 1)); c.regler('pedale.embrayage', 1 - borne(v.embraye === undefined ? 1 : v.embraye, 0, 1)); c.regler('palette.g', palG > 0 ? 1 : 0); c.regler('palette.d', palD > 0 ? 1 : 0);
      }
      c.regler('clignotant.g', bord.gAllume ? 1 : 0); c.regler('clignotant.d', bord.dAllume ? 1 : 0); c.regler('commodo.g', f.detresse ? 0.5 : 0.5 + 0.5 * (bord.g - bord.d)); c.regler('phares', bord.phares / 2); c.regler('essuie-glace', bord.pluie > 0.05 ? (bord.pluie > 0.6 ? 1 : 0.5) : 0);
      /* sous terre, chaque lampe qui passe éclaire l’habitacle */
      var S4 = U.vSousTerre.value, q = U.vSousTerreT.value.w * S4.w; lampe.plafond = q > 0.01 ? borne(q * (0.18 + 1.1 / (1 + (S4.x * S4.x + S4.y * S4.y + S4.z * S4.z) * 0.05)), 0, 1) : 0; q = 1 - 0.86 * U.vSousTerreT.value.w; lampe.dehors = q; if (c.lumieres) c.lumieres(lampe);
      c.maj(v || VIDE, null, dt, bord);
    }
    a.mesures = function () { var p = G3.plages[Math.max(niv, 0)]; return { triangles: (p.opaque[1] + p.vitres[1]) / 3, ombre: G3.plages[nivOmbre].opaque[1] / 3, appels: 4, sommets: G3.sommets, octets: G3.pos.byteLength + G3.nor.byteLength + G3.uv.byteLength + G3.info.byteLength + G3.idx.byteLength + Math.round((image.width || 1024) * (image.height || 1024) * 4 * 1.333) + (colle ? Math.round(FIN * FIN * 5.33) : 0) }; };
    a.detruire = function () { if (mort) return; mort = true; if (groupe.parent) groupe.parent.remove(groupe); jetables.forEach(function (x) { x.dispose(); }); tex.dispose(); if (colle) colle.dispose(); if (image.close) image.close(); if (cockpit && cockpit.detruire) cockpit.detruire(); };
    niveau(0); a.teinte(o.teinte || 0); a.salir(sale); a.vue('dehors'); if (cockpit && cockpit.groupe) { if (cockpit.oeil) cockpit.groupe.position.set(fiche.oeil.x - cockpit.oeil.x, fiche.oeil.y - cockpit.oeil.y, fiche.oeil.z - cockpit.oeil.z); groupe.add(cockpit.groupe); }
    return a;
  }
  var VIDE = {}, RIEN = [];
  /* ce qu’une glace retient des formes de circulation.bin : demi-largeur, demi-longueur, ceinture, toit, recul du pare-brise (m) */
  var GABARITS = { petite: [0.81, 1.80, 0.95, 1.48, 0.85], compacte: [0.88, 2.05, 0.97, 1.46, 1.05], break: [0.90, 2.25, 0.98, 1.48, 1.10], camionnette: [0.975, 2.45, 1.20, 2.20, 0.55], vieille: [0.775, 1.95, 0.86, 1.38, 1.15], bus: [1.25, 5.25, 1.30, 3.05, 0.05] };

  /* ================================================================== la circulation : six formes, des vélos, des gens ; neuf appels de dessin au plus */
  var TEINTES_AUTO = [[0.74, 0.74, 0.72], [0.70, 0.70, 0.69], [0.42, 0.43, 0.44], [0.30, 0.31, 0.33], [0.12, 0.125, 0.135], [0.045, 0.047, 0.052], [0.020, 0.021, 0.024], [0.62, 0.62, 0.60], [0.020, 0.055, 0.17], [0.030, 0.10, 0.26], [0.30, 0.016, 0.014], [0.42, 0.020, 0.012],
    [0.035, 0.10, 0.075], [0.24, 0.21, 0.165], [0.46, 0.40, 0.29], [0.16, 0.055, 0.025], [0.74, 0.73, 0.70], [0.055, 0.060, 0.068], [0.17, 0.30, 0.36], [0.60, 0.22, 0.035], [0.22, 0.225, 0.235], [0.055, 0.17, 0.22], [0.62, 0.47, 0.07], [0.09, 0.035, 0.06]];
  var TEINTES_VIEILLE = [[0.55, 0.47, 0.32], [0.16, 0.26, 0.29], [0.38, 0.055, 0.035], [0.60, 0.58, 0.50], [0.10, 0.17, 0.10], [0.42, 0.22, 0.05]], TEINTES_FOURGON = [[0.74, 0.74, 0.72], [0.70, 0.70, 0.69], [0.74, 0.73, 0.70], [0.30, 0.31, 0.33], [0.62, 0.62, 0.60], [0.035, 0.10, 0.20]], TEINTES_BUS = [[0.62, 0.64, 0.64], [0.10, 0.30, 0.36]];
  var HAUTS = [[0.62, 0.61, 0.57], [0.045, 0.065, 0.13], [0.30, 0.045, 0.040], [0.13, 0.21, 0.31], [0.62, 0.40, 0.035], [0.035, 0.036, 0.040], [0.22, 0.30, 0.22], [0.030, 0.23, 0.24]], BASSES = [[0.050, 0.075, 0.135], [0.30, 0.25, 0.17], [0.045, 0.045, 0.050], [0.115, 0.125, 0.145]];
  var PEAUX = [[0.50, 0.30, 0.21], [0.43, 0.245, 0.16], [0.30, 0.155, 0.090], [0.115, 0.056, 0.034]], CHEVEUX = [[0.022, 0.014, 0.009], [0.085, 0.043, 0.020], [0.010, 0.009, 0.009], [0.215, 0.120, 0.045], [0.27, 0.262, 0.255]];
  var POSES = { marche: 0, arret: 1, telephone: 2, parle: 3, salue: 4, recule: 5, accoude: 6, assis: 7, velo: 8 };

  /* une voiture par exemplaire : place et cap ; assiette, roue, braquage ; teinte, fondu ; feux ; habitacle ; roues ; projecteur (x, y), branches de jante, rayon du projecteur */
  var AUTO_V = [
    '#include <common>', '#include <shadowmap_pars_vertex>',
    'attribute vec2 aNor;', 'attribute vec4 aInfo;', 'attribute vec4 iA;', 'attribute vec4 iB;', 'attribute vec4 iC;', 'attribute vec4 iD;', 'attribute vec4 iE;', 'attribute vec4 iF;', 'attribute vec4 iG;',
    'uniform float uEchelle;',
    'varying vec3 vRel;', 'varying vec3 vN;', 'varying vec3 vP;', 'varying vec3 vO;', 'varying vec2 vUv;', 'varying float vAo;', 'flat varying int vMat;', 'flat varying vec4 vTeinte;', 'flat varying vec4 vEtat;', 'flat varying vec4 vHab;', 'flat varying vec4 vPh;', 'flat varying vec4 vRo;',
    'vec3 octaedre( const in vec2 e ) { vec3 n = vec3( e, 1.0 - abs( e.x ) - abs( e.y ) ); if ( n.z < 0.0 ) n.xy = ( 1.0 - abs( n.yx ) ) * vec2( n.x >= 0.0 ? 1.0 : - 1.0, n.y >= 0.0 ? 1.0 : - 1.0 ); return normalize( n ); }',
    'mat2 rot( const in float a ) { float c = cos( a ), s = sin( a ); return mat2( c, s, - s, c ); }',
    'void main() {',
    '  int pi = int( aInfo.z + 0.5 ); vec3 n = octaedre( aNor / 4095.0 ), p = position * uEchelle; vMat = int( aInfo.x + 0.5 ); vAo = aInfo.y / 255.0; vUv = uv / 8191.0; vP = p;',
    '  if ( pi > 0 && pi < 5 ) { float zc = pi <= 2 ? iF.y : iF.z, xc = iF.w * ( p.x > 0.0 ? 1.0 : - 1.0 ); p -= vec3( xc, iF.x, zc ); mat2 r = rot( - iB.z ); p.yz = r * p.yz; n.yz = r * n.yz; if ( pi <= 2 ) { mat2 b = rot( iB.w ); p.xz = b * p.xz; n.xz = b * n.xz; } p += vec3( xc, iF.x, zc ); }',
    '  else if ( pi == 5 ) { p -= vec3( 0.0, 0.27, 0.08 ); mat2 r = rot( iB.w ); p.yz = r * p.yz; n.yz = r * n.yz; p += vec3( 0.0, 0.27, 0.08 ); }',
    '  mat2 ro = rot( - iB.y ), ta = rot( iB.x ), ca = rot( iA.w ); vec3 yv = vec3( 0.0, 1.0, 0.0 );',
    '  p.xy = ro * p.xy; n.xy = ro * n.xy; p.yz = ta * p.yz; n.yz = ta * n.yz; p.xz = ca * p.xz; n.xz = ca * n.xz;',
    '  vec3 c = cameraPosition; c.xz = transpose( ca ) * ( c.xz - iA.xz ); c.y -= iA.y; vO = c; vPh = iG; vRo = iF;',
    '  vec4 worldPosition = vec4( p + iA.xyz, 1.0 ); vec3 transformedNormal = ( viewMatrix * vec4( n, 0.0 ) ).xyz; vN = n; vRel = p + ( iA.xyz - cameraPosition ); vTeinte = iC; vEtat = iD; vHab = iE;',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 );',
    '  #include <shadowmap_vertex>',
    '}'
  ].join('\n');

  var PROCHE_F = [
    '#include <common>', '#include <packing>', '#include <lights_pars_begin>', '#include <shadowmap_pars_fragment>', '#include <shadowmask_pars_fragment>', '//GLSL//',
    'uniform vec3 uLumDir;', 'uniform vec3 uLumCoul;', 'uniform vec3 uCielE;', 'uniform vec3 uSolE;', 'uniform float uNuit;', 'uniform vec4 vSousTerre;', 'uniform vec4 vSousTerreT;', 'uniform vec4 uPhare;', 'uniform vec4 uPhareD;', 'uniform float uMouille;', 'varying vec3 vRel;',
    'float vGGX( const in float nh, const in float a ) { float a2 = a * a, d = nh * nh * ( a2 - 1.0 ) + 1.0; return a2 / ( PI * d * d ); }',
    'float soleil() { vec3 pm = vRel + cameraPosition; return mOmbreRelief( pm + vec3( 0.0, 2.0, 0.0 ) ) * mOmbreNuages( pm ) * getShadowMask(); }',
    /* les phares du joueur, en une seule source */
    'vec3 pharesJoueur( const in vec3 N, out vec3 L ) { L = uPhare.xyz - vRel; float d2 = dot( L, L ); L /= sqrt( d2 ); if ( uPhare.w <= 0.0 ) return vec3( 0.0 ); vec3 a = uPhareD.xyz; float c = dot( - L, a ); return vec3( 1.0, 0.95, 0.86 ) * uPhare.w * smoothstep( 0.82, 0.985, c ) * max( dot( N, L ), 0.0 ) * 42.0 / ( 12.0 + d2 ); }',
    /* ce que reflète une carrosserie qui passe : ciel, horizon bâti ou boisé, chaussée */
    'vec3 refletSimple( const in vec3 R, const in vec3 pm, const in vec3 E ) { float h = 0.10 + 0.22 * textureLod( mGrain, ( pm.xz + R.xz * 9.0 ) * 0.021, 2.0 ).a; vec3 c = mCielDe( normalize( vec3( R.x, max( R.y, 0.02 ), R.z ) ) ); c = mix( c, mix( vec3( 0.05, 0.062, 0.03 ), vec3( 0.26, 0.225, 0.17 ), textureLod( mGrain, ( pm.xz + R.xz * 14.0 ) * 0.013, 3.0 ).g ) * E, smoothstep( h + 0.06, h - 0.06, R.y ) ); return mix( c, vec3( 0.10, 0.095, 0.09 ) * E, smoothstep( 0.02, - 0.12, R.y ) ) * ( 1.0 - vSousTerreT.w ) + vSousTerreT.rgb * vSousTerreT.w * ( 0.02 + 0.10 * smoothstep( 0.4, 0.9, R.y ) ); }',
    'void entrefer( const in float f ) { if ( f < 0.99 && fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) >= f ) discard; }'
  ].join('\n');

  var AUTO_F = [
    'uniform sampler2D uPeau;', 'varying vec3 vN;', 'varying vec3 vP;', 'varying vec3 vO;', 'varying vec2 vUv;', 'varying float vAo;', 'flat varying int vMat;', 'flat varying vec4 vTeinte;', 'flat varying vec4 vEtat;', 'flat varying vec4 vHab;', 'flat varying vec4 vPh;', 'flat varying vec4 vRo;',
    'void main() {',
    '  entrefer( vTeinte.w ); vec3 V = normalize( vRel ), N = normalize( vN ); if ( ! gl_FrontFacing ) N = - N; float dist = length( vRel ), ao = vAo, rug = 0.5, vernis = 0.0; int m = vMat; vec3 alb = vec3( 0.03 ), emis = vec3( 0.0 ), f0 = vec3( 0.04 ), pm = vRel + cameraPosition; float metal = 0.0, transp = 0.0;',
    '  vec3 peau = texture2D( uPeau, vUv ).rgb; bool flanc = vUv.x + vUv.y > 0.001 && m < 40; float jo = flanc && m != 18 && m != 14 ? peau.g : 0.0; if ( flanc && m != 18 && m != 14 ) ao = min( ao + 0.12, peau.r );',
    '  float sale = smoothstep( 0.95, 0.15, vP.y ) * ( 0.25 + 0.35 * vEtat.w );',
    '  if ( m == 33 && flanc && peau.b > 0.5 ) m = 2;',
    '  if ( m <= 1 ) { alb = vTeinte.rgb; vernis = 1.0; rug = 0.40; float me = vEtat.w > 0.35 ? 0.35 : 0.0; f0 = mix( f0, alb, me ); alb *= 1.0 - 0.3 * me; metal = me; }',
    '  else if ( m == 2 ) { alb = vec3( 0.010 ); vernis = 1.0; }',
    '  else if ( m == 3 ) { alb = vec3( 0.030 ); rug = 0.65; }',
    '  else if ( m == 4 || m == 24 ) { alb = vec3( 0.0 ); f0 = vec3( 0.7 ); metal = 1.0; rug = 0.06; }',
    '  else if ( m == 5 ) { vec2 q = vec2( vP.z - ( abs( vP.z - vRo.y ) < abs( vP.z - vRo.z ) ? vRo.y : vRo.z ), vP.y - vRo.x ) / vRo.x; float r = length( q ), net = smoothstep( 45.0, 18.0, dist ), a = atan( q.y, q.x ), n = vPh.z, trou = n > 0.5 ? smoothstep( 0.10, 0.45, cos( a * n + 2.2 * r ) + 0.35 * r ) * smoothstep( 0.20, 0.26, r ) * smoothstep( 0.60, 0.55, r ) : 0.75 * ( smoothstep( 0.40, 0.43, r ) * smoothstep( 0.50, 0.47, r ) ); trou = mix( n > 0.5 ? 0.42 : 0.12, trou, net ) + 0.7 * smoothstep( 0.60, 0.63, r ); alb = vec3( 0.12 ); f0 = vec3( 0.48 ); metal = 1.0; rug = 0.32; f0 *= 1.0 - 0.95 * min( trou, 1.0 ); alb *= 1.0 - 0.9 * min( trou, 1.0 ); ao *= 0.9; }',
    '  else if ( m == 7 ) { alb = vec3( 0.021 ); rug = 0.85; sale *= 0.8; }',
    '  else if ( m == 10 ) { alb = vec3( 0.010 ); rug = 0.95; sale = 0.0; }',
    '  else if ( m == 19 ) { float g = step( 0.45, fract( vP.y * 38.0 ) ); alb = vec3( 0.022 ) * ( dist < 25.0 ? 0.4 + g : 0.9 ); rug = 0.45; }',
    /* optique : coquille sombre, projecteur, trait de jour ; le clignotant occupe l’angle */
    '  else if ( m == 13 ) { vec2 q = vec2( abs( vP.x ) - vPh.x, vP.y - vPh.y ); float R = vPh.w, r = length( q ), cer = smoothstep( R, R * 0.92, r ), len = smoothstep( R * 0.66, R * 0.58, r ), g = vP.x > 0.0 ? step( 1.5, vEtat.y ) : mod( vEtat.y, 2.0 ), jour = smoothstep( 0.012, 0.006, abs( q.y + R * 1.15 ) ); alb = mix( vec3( 0.045 ), vec3( 0.10, 0.11, 0.12 ), len ); f0 = mix( vec3( 0.06 ), vec3( 0.75 ), cer * ( 1.0 - len ) ); metal = 1.0; rug = 0.12; vernis = 1.0;',
    '    emis = vec3( 1.0, 0.95, 0.85 ) * ( vEtat.z * ( 0.10 + 1.2 * cer + 9.0 * len * pow( max( dot( N, - V ), 0.0 ), 2.0 ) ) + jour * ( 0.35 + 0.8 * vEtat.z ) * step( 0.30, vEtat.w ) ); emis = mix( emis, vec3( 1.0, 0.20, 0.004 ) * 1.15, g * ( 1.0 - 0.9 * cer ) ); }',
    '  else if ( m == 17 ) { alb = vec3( 0.32, 0.010, 0.008 ); rug = 0.25; vernis = 1.0; float h = fract( vP.y * 46.0 ); emis = vec3( 1.0, 0.018, 0.010 ) * ( vEtat.z * 1.1 + vEtat.x * 4.6 ) * ( 0.7 + 0.3 * h ); float g = vP.x > 0.0 ? step( 1.5, vEtat.y ) : mod( vEtat.y, 2.0 ); emis = mix( emis, vec3( 1.0, 0.20, 0.004 ) * 1.15, g * 0.85 ); }',
    '  else if ( m == 18 ) { alb = peau * peau * 0.85; rug = 0.5; emis = vP.z > 0.0 ? alb * vEtat.z * 0.25 : vec3( 0.0 ); }',
    '  else if ( m == 14 ) { alb = vec3( 0.01 ); emis = peau * peau * 2.4; vernis = 0.6; }',
    /* vitrage : on devine l’habitacle — la vitre d’en face, un conducteur, des appuie-tête — par le calcul, sans géométrie */
    '  else if ( m == 33 ) { alb = vec3( 0.004 ); vernis = 1.0; vec3 d = normalize( vP - vO ); float t = 20.0; if ( abs( d.x ) > 0.01 ) t = min( t, ( ( d.x > 0.0 ? vHab.z : - vHab.z ) - vP.x ) / d.x ); vec3 q = vP + d * max( t, 0.0 ); float clair = smoothstep( vHab.x + 0.02, vHab.x + 0.10, q.y ) * smoothstep( vHab.y, vHab.y - 0.10, q.y );',
    '    if ( abs( d.z ) > abs( d.x ) * 1.2 ) { float tz = 2.6 / abs( d.z ); vec3 z = vP + d * tz; clair = smoothstep( vHab.x + 0.05, vHab.x + 0.14, z.y ) * smoothstep( vHab.y, vHab.y - 0.12, z.y ) * step( abs( z.x ), vHab.z * 0.86 ); }',
    '    vec3 te = vec3( - vHab.z * 0.50, vHab.x + 0.27, vHab.w ); vec3 oc = vP - te; float b = dot( oc, d ), r1 = length( oc - d * b ); vec3 co = te - vec3( 0.0, 0.36, - 0.02 ); vec3 o2 = ( vP - co ) * vec3( 0.55, 1.0, 1.0 ); vec3 d2 = normalize( d * vec3( 0.55, 1.0, 1.0 ) ); float r2 = length( o2 - d2 * dot( o2, d2 ) );',
    '    float gens = max( smoothstep( 0.125, 0.110, r1 ), smoothstep( 0.225, 0.205, r2 ) ); vec3 ap = vec3( vHab.z * 0.50, vHab.x + 0.18, vHab.w + 0.14 ); vec3 o3 = ( vP - ap ) * vec3( 1.0, 1.0, 2.2 ), d3 = normalize( d * vec3( 1.0, 1.0, 2.2 ) ); gens = max( gens, smoothstep( 0.125, 0.110, length( o3 - d3 * dot( o3, d3 ) ) ) );',
    '    vec3 E0 = ( mix( uSolE, uCielE, 0.5 ) + uLumCoul * 0.15 * max( uLumDir.y, 0.0 ) ) * RECIPROCAL_PI; vec3 dehors = refletSimple( V, pm, E0 ); emis = mix( dehors * 0.42 * clair, E0 * vec3( 0.035, 0.030, 0.028 ), gens ) * ( 1.0 - 0.5 * uNuit );',
    '    if ( d.y < - 0.04 ) { vec3 as = vP + d * ( ( vHab.x - 0.12 - vP.y ) / d.y ); float rang = max( smoothstep( 0.31, 0.24, abs( as.z - vHab.w - 0.06 ) ), smoothstep( 0.31, 0.24, abs( as.z - vHab.w - 0.96 ) ) ) * smoothstep( 0.05, 0.10, abs( as.x ) ) * smoothstep( vHab.z * 0.95, vHab.z * 0.84, abs( as.x ) ); emis = max( emis, E0 * mix( vec3( 0.030, 0.029, 0.028 ), vec3( 0.105, 0.098, 0.090 ), rang ) * smoothstep( - 0.04, - 0.25, d.y ) * ( 1.0 - gens ) * ( 1.0 - 0.8 * uNuit ) ); }',
    '    emis += vec3( 0.9, 0.75, 0.5 ) * step( 2.0, vHab.z * 2.0 ) * step( 2.2, vHab.y ) * uNuit * 0.05; }',
    '  if ( m <= 3 || m == 19 ) { alb = mix( alb, vec3( 0.26, 0.22, 0.165 ), sale * 0.55 ); vernis *= 1.0 - 0.6 * sale; }',
    '  float nette = 1.0 - 0.92 * jo; float ouvert = 1.0 - vSousTerreT.w, so = dot( N, uLumDir ) > - 0.05 ? soleil() * ouvert : 0.0, nl = max( dot( N, uLumDir ), 0.0 ), nv = max( dot( N, - V ), 0.03 ); vec3 S = uLumCoul * so, amb = mix( uSolE * 0.85, uCielE, 0.5 + 0.5 * N.y ) * ouvert; ao *= mix( 0.45, 1.0, smoothstep( - 0.1, 0.9, vP.y + max( N.y, 0.0 ) ) );',
    '  vec3 q = vSousTerre.xyz - vRel; float l2 = dot( q, q ); vec3 lampe = vSousTerreT.rgb * vSousTerreT.w * ( vSousTerre.w * max( dot( N, q ) / sqrt( l2 ), 0.0 ) * 14.0 / ( 6.0 + l2 ) + 0.10 ), Lp, ph = pharesJoueur( N, Lp );',
    '  vec3 E = S * nl * 1.12 + ( amb + lampe ) * ao + ph, H = normalize( uLumDir - V ), sp = vec3( 0.0 ); float nh = max( dot( N, H ), 0.0 ), vh = pow( 1.0 - max( dot( - V, H ), 0.0 ), 5.0 ), a = max( rug * rug, 0.03 );',
    '  if ( nl > 0.0 ) sp += S * nl * vGGX( nh, a ) * 0.25 / ( ( nl * 0.8 + 0.2 ) * ( nv * 0.8 + 0.2 ) ) * ( f0 + ( 1.0 - f0 ) * vh );',
    '  if ( vernis > 0.0 || metal > 0.0 ) { vec3 R = reflect( V, N ), env = refletSimple( R, pm, ( mix( uSolE, uCielE, 0.55 ) + uLumCoul * max( so, 0.25 * ouvert ) * 0.45 * max( uLumDir.y, 0.05 ) ) * RECIPROCAL_PI ); float fv = m == 33 ? 0.10 + 0.90 * pow( 1.0 - nv, 5.0 ) : 0.04 + 0.96 * pow( 1.0 - nv, 5.0 ); if ( metal > 0.0 ) sp += mix( env, amb * RECIPROCAL_PI, rug ) * f0 * ao * nette; vec3 cv = env * fv * clamp( ao * 1.2, 0.0, 1.0 ) * nette; if ( nl > 0.0 ) cv += S * nl * ( min( vGGX( nh, 0.03 ), 260.0 ) + 0.1 * vGGX( nh, 0.14 ) ) * 0.25 / max( nl * nv, 0.12 ) * ( 0.04 + 0.96 * vh ) * nette; sp = mix( sp, sp * ( 1.0 - fv ) + cv, vernis ); if ( m == 33 ) emis *= 1.0 - fv; }',
    '  if ( m == 17 || m == 18 || m == 29 ) emis += ( m == 18 ? vec3( 0.7 ) : vec3( 0.9, 0.05, 0.03 ) ) * uPhare.w * smoothstep( 0.9, 0.995, dot( V, uPhareD.xyz ) ) * 3.0 / ( 4.0 + dist * 0.4 );',        // catadioptres
    '  vec3 col = alb * nette * E * RECIPROCAL_PI + sp + emis * mix( 1.0, 0.38, uNuit );',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), 1.0 );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'
  ].join('\n');

  /*
   * Une personne : le même maillage debout, plié ici. iB : phase du pas, allure (m/s), pose, taille ; iC : haut, fondu ; iD : bas, longueur du bas ; iE : peau, chevelure, casque, carrure ; iG : teinte des cheveux.
   * Pièce 0 : tronc et tête, 1 : jambe, 2 : bras. Aucune pose ne montre une chute ni un choc : il n’en existe pas.
   */
  var GENS_V = [
    '#include <common>', '#include <shadowmap_pars_vertex>',
    'attribute vec2 aNor;', 'attribute vec4 aInfo;', 'attribute vec4 iA;', 'attribute vec4 iB;', 'attribute vec4 iC;', 'attribute vec4 iD;', 'attribute vec4 iE;', 'attribute vec4 iF;', 'uniform float uEchelle;', 'uniform float uTemps;',
    'varying vec3 vRel;', 'varying vec3 vN;', 'varying vec3 vP;', 'varying float vAo;', 'flat varying int vMat;', 'flat varying vec4 vHaut;', 'flat varying vec4 vBas;', 'flat varying vec4 vTon;', 'flat varying vec4 vCh;',
    'vec3 octaedre( const in vec2 e ) { vec3 n = vec3( e, 1.0 - abs( e.x ) - abs( e.y ) ); if ( n.z < 0.0 ) n.xy = ( 1.0 - abs( n.yx ) ) * vec2( n.x >= 0.0 ? 1.0 : - 1.0, n.y >= 0.0 ? 1.0 : - 1.0 ); return normalize( n ); }',
    'void tourne( inout vec3 p, inout vec3 n, const in vec2 c, const in float a ) { float k = cos( a ), s = sin( a ); vec2 q = p.yz - c; p.yz = c + vec2( k * q.x - s * q.y, s * q.x + k * q.y ); n.yz = vec2( k * n.y - s * n.z, s * n.y + k * n.z ); }',
    'void ecarte( inout vec3 p, inout vec3 n, const in vec2 c, const in float a ) { float k = cos( a ), s = sin( a ); vec2 q = p.xy - c; p.xy = c + vec2( k * q.x - s * q.y, s * q.x + k * q.y ); n.xy = vec2( k * n.x - s * n.y, s * n.x + k * n.y ); }',
    'void main() {',
    '  int os = int( aInfo.z + 0.5 ), pose = int( iB.z + 0.5 ); vec3 n = octaedre( aNor / 4095.0 ), p = position * uEchelle; vMat = int( aInfo.x + 0.5 ); vAo = aInfo.y / 255.0; vP = p; vHaut = iC; vBas = iD; vTon = iE; vCh = iF;',
    '  float lon = step( 1.5, mod( iF.w, 4.0 ) ), jup = step( 3.5, iF.w ); if ( ( os == 3 && lon < 0.5 ) || ( os == 4 && jup < 0.5 ) ) { gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); vRel = vN = vec3( 0.0, 1.0, 0.0 ); return; }',
    '  float chev = step( 1.55, p.y ) * smoothstep( - 0.062, - 0.030, p.z - 1.1 * ( 1.69 - p.y ) ); if ( os == 0 && p.y > 1.5 ) p += n * ( iE.z > 1.5 ? 0.024 * smoothstep( 1.655, 1.675, p.y ) : iE.y > 0.5 ? chev * 0.010 : 0.0 );',
    '  float cote = p.x > 0.0 ? 1.0 : - 1.0, ph = iB.x + ( cote > 0.0 ? 0.0 : PI ), al = clamp( iB.y / 1.4, 0.0, 1.5 ), gr = iE.w * 40.0, t = uTemps + gr, dy = 0.0, dz = 0.0;',
    '  float ha = 0.0, ge = 0.0, ep = 0.05 * sin( t * 0.7 + cote ), co = 0.18, tr = 0.0, te = 0.05 * sin( t * 0.31 ), ec = 0.04;',
    '  if ( pose == 0 || pose == 5 ) { ha = 0.46 * al * sin( ph ); ge = al * ( 0.12 + 0.95 * pow( max( cos( ph ), 0.0 ), 1.5 ) ); ep = - 0.42 * al * sin( ph ); co = 0.22 + 0.30 * al * max( - sin( ph ), 0.0 ); tr = 0.05 * al; dy = - 0.045 * al * ( 0.5 - 0.5 * cos( 2.0 * iB.x ) ); if ( pose == 5 ) { tr = - 0.08; ep = 0.35; co = 0.9; } }',
    '  else if ( pose == 1 ) { ha = cote * 0.05; }',
    '  else if ( pose == 2 ) { if ( cote > 0.0 ) { ep = 0.75; co = 2.35; ec = 0.25; } te = 0.10; ha = cote * 0.06; }',
    '  else if ( pose == 3 ) { ep = 0.35 + 0.30 * sin( t * 1.7 + cote * 1.3 ); co = 1.0 + 0.5 * sin( t * 2.3 + cote * 2.0 ); ec = 0.12; te = 0.08 * sin( t * 1.1 ); }',
    '  else if ( pose == 4 ) { if ( cote > 0.0 ) { ep = 2.65; co = 0.45 + 0.35 * sin( t * 6.5 ); ec = 0.30; } }',
    '  else if ( pose == 6 ) { tr = 0.42; ep = 0.95; co = 0.95; ha = - 0.10 + cote * 0.10; dz = 0.0; te = - 0.25; }',
    '  else if ( pose == 7 ) { ha = 1.50; ge = 1.45; ep = 0.55; co = 0.85; tr = - 0.05; dy = - 0.44; }',
    '  if ( pose == 8 ) {',                                             // à vélo : le pied suit la pédale, le genou se déduit
    '    tr = 0.74; te = - 0.52; ec = - 0.03; dy = 0.075; float f = iB.x + ( cote > 0.0 ? 0.0 : PI ); vec2 h = vec2( 0.90 + dy, 0.20 ), pe = vec2( 0.27 - 0.17 * cos( f ) + 0.10, 0.08 - 0.17 * sin( f ) ), d = pe - h; float D = min( length( d ), 0.84 ), A = 0.42, B = 0.43;',
    '    float g = acos( clamp( ( A * A + B * B - D * D ) / ( 2.0 * A * B ), - 1.0, 1.0 ) ), u = acos( clamp( ( A * A + D * D - B * B ) / ( 2.0 * A * D ), - 1.0, 1.0 ) ); ge = PI - g; ha = atan( - d.y, - d.x ) + u; dz = 0.20;',
    '    vec2 mg = vec2( 0.955 - dy, - 0.455 - dz ) - vec2( 0.93, 0.0 ); float kt = cos( tr ), st = sin( tr ); mg = vec2( kt * mg.x - st * mg.y, st * mg.x + kt * mg.y ) + vec2( 0.93, 0.0 ) - vec2( 1.39, 0.01 ); D = min( length( mg ), 0.55 ); float Ab = 0.27, Bb = 0.29; g = acos( clamp( ( Ab * Ab + Bb * Bb - D * D ) / ( 2.0 * Ab * Bb ), - 1.0, 1.0 ) ); u = acos( clamp( ( Ab * Ab + D * D - Bb * Bb ) / ( 2.0 * Ab * D ), - 1.0, 1.0 ) ); co = PI - g; ep = atan( - mg.y, - mg.x ) - u;',
    '  }',
    '  if ( os == 1 ) { float kg = smoothstep( 0.56, 0.44, p.y ), kh = smoothstep( 0.99, 0.84, p.y ); if ( p.y < 0.13 ) { float kp = smoothstep( 0.13, 0.06, p.y ); tourne( p, n, vec2( 0.09, 0.0 ), ( pose == 8 ? 0.0 : ( ha - ge ) * 0.6 ) * kp ); } tourne( p, n, vec2( 0.50, 0.0 ), - ge * kg ); tourne( p, n, vec2( 0.91, 0.0 ), ha * kh ); }',
    '  else if ( os == 2 ) { float kc = smoothstep( 1.18, 1.06, p.y ), ks = smoothstep( 1.47, 1.33, p.y ); tourne( p, n, vec2( 1.12, 0.02 ), co * kc ); ecarte( p, n, vec2( 0.19 * cote, 1.39 ), ec * cote * ks ); tourne( p, n, vec2( 1.39, 0.01 ), ep * ks ); }',
    '  if ( os == 0 || os == 3 ) tourne( p, n, vec2( 1.50, 0.0 ), - te * smoothstep( os == 3 ? 1.36 : 1.47, 1.56, p.y ) );',
    '  if ( os == 4 ) { float b = smoothstep( 0.98, 0.57, p.y ), pas = al * ( pose == 0 ? 1.0 : 0.0 ); p.z *= 1.0 + 0.55 * b * pas * abs( sin( iB.x ) ); p.z += 0.03 * b * pas * sin( iB.x * 2.0 ); p.x *= 1.0 - 0.10 * b * pas * abs( sin( iB.x ) ); }',
    '  if ( os != 1 && os != 4 ) tourne( p, n, vec2( 0.93, 0.0 ), - tr * ( os >= 2 ? 1.0 : smoothstep( 0.90, 1.10, p.y ) ) );',
    '  p.x *= 0.92 + 0.18 * iE.w; p.y += dy; p.z += dz; p *= iB.w / 1.72; float k = cos( iA.w ), s = sin( iA.w ); mat2 ca = mat2( k, s, - s, k ); p.xz = ca * p.xz; n.xz = ca * n.xz;',
    '  vec4 worldPosition = vec4( p + iA.xyz, 1.0 ); vec3 transformedNormal = ( viewMatrix * vec4( n, 0.0 ) ).xyz; vN = n; vRel = p + ( iA.xyz - cameraPosition ); gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 );',
    '  #include <shadowmap_vertex>',
    '}'
  ].join('\n');

  var GENS_F = [
    'varying vec3 vN;', 'varying vec3 vP;', 'varying float vAo;', 'flat varying int vMat;', 'flat varying vec4 vHaut;', 'flat varying vec4 vBas;', 'flat varying vec4 vTon;', 'flat varying vec4 vCh;', 'uniform vec3 uPeaux[ 4 ];',
    'void main() {',
    '  entrefer( vHaut.w ); vec3 V = normalize( vRel ), N = normalize( vN ); int m = vMat; float dist = length( vRel ); vec3 peau = uPeaux[ int( vTon.x + 0.5 ) ], alb = peau; float gr = texture2D( mGrain, vP.xy * 7.0 ).g;',
    '  float court = mod( vCh.w, 2.0 ), jupe = step( 3.5, vCh.w ); bool poil = false;',
    '  if ( m == 21 ) { alb = vHaut.rgb * ( 0.85 + 0.3 * gr ); if ( vTon.y > 1.5 && vTon.y < 2.5 ) alb = mix( alb, vec3( 0.55 ), step( 0.55, fract( vP.y * 17.0 ) ) * step( abs( vP.x ), 0.18 ) * 0.8 ); if ( abs( vP.x ) > 0.17 && vP.y < 1.20 * court ) alb = peau; }',
    '  else if ( m == 22 ) { bool ju = vP.y > 0.55 && jupe > 0.5; alb = vBas.rgb * ( 0.85 + 0.3 * gr ); if ( ju && vTon.w > 0.5 ) alb = vHaut.rgb * ( 0.85 + 0.3 * gr ); if ( ! ju && vP.y < vBas.w ) alb = peau; if ( vP.y < 0.115 ) alb = vec3( 0.5 ) * ( 0.8 + 0.4 * gr ); }',
    '  else if ( m == 12 ) alb = vTon.x < 1.5 ? vec3( 0.42, 0.41, 0.39 ) : vec3( 0.035, 0.030, 0.028 );',
    '  else if ( m == 25 ) { alb = vCh.rgb; poil = true; }',
    /* le visage, peint : raie des cheveux, yeux, sourcils, bouche ; jamais plus qu’on n’en voit à cinq mètres */
    '  else if ( m == 20 && vP.y > 1.5 ) { float x = abs( vP.x ), bord = vP.z - 1.1 * ( 1.678 - vP.y ) + 0.010 * ( gr - 0.5 ), tif = step( 1.552 + 0.02 * gr, vP.y ) * smoothstep( - 0.050, - 0.044, bord ); if ( vTon.y < 0.5 && vTon.w < 0.30 ) tif *= step( vP.y, 1.672 + 0.02 * gr ) * step( - 0.005, vP.z ); if ( x > 0.079 && vP.y < 1.655 && vP.y > 1.59 && vP.z < 0.04 ) tif = 0.0;',
    '    float net = smoothstep( 16.0, 5.0, dist ); if ( vP.z < - 0.03 ) { float y = vP.y - 1.632; float oe = smoothstep( 0.0070, 0.0040, length( vec2( ( x - 0.031 ) * 0.60, y ) ) ), so = smoothstep( 0.0042, 0.0022, abs( y - 0.021 + 0.10 * abs( x - 0.030 ) ) ) * smoothstep( 0.048, 0.042, x ) * smoothstep( 0.012, 0.019, x ), bo = smoothstep( 0.0050, 0.0026, abs( vP.y - 1.566 ) ) * smoothstep( 0.024, 0.016, x ); if ( vTon.w > 0.62 ) { oe = max( smoothstep( 0.0165, 0.0140, length( vec2( ( x - 0.031 ) * 0.66, y ) ) ), smoothstep( 0.0035, 0.0018, abs( y - 0.006 ) ) ); so = 0.0; } alb = mix( alb, vec3( 0.020, 0.014, 0.011 ), max( oe * ( vTon.w > 0.62 ? 1.0 : 0.85 * net ), so * 0.55 * net ) ); alb = mix( alb, peau * vec3( 0.78, 0.44, 0.42 ), bo * 0.75 * net ); alb *= 1.0 - 0.18 * smoothstep( 0.030, 0.0, abs( y - 0.006 ) ) * smoothstep( 0.012, 0.030, x ) * smoothstep( 0.055, 0.040, x ); }',
    '    if ( vTon.z > 1.5 ) { if ( vP.y > 1.664 + 0.10 * max( vP.z, 0.0 ) ) { alb = vHaut.rgb * 1.1 + 0.04; tif = 0.0; if ( fract( ( vP.x + 0.012 ) * 27.0 ) < 0.32 && vP.y > 1.69 ) alb = vec3( 0.02 ); } } else if ( vTon.z > 0.5 && vP.y > 1.672 ) { alb = vP.y < 1.688 ? vec3( 0.06, 0.05, 0.05 ) : vec3( 0.50, 0.44, 0.32 ); tif = 0.0; } if ( tif > 0.5 ) { alb = vCh.rgb; poil = true; } }',
    '  if ( poil ) alb *= 0.65 + 0.8 * texture2D( mGrain, vec2( atan( vP.x, vP.z ) * 3.0, vP.y * 1.2 ) ).g;',
    '  float ouvert = 1.0 - vSousTerreT.w, so = soleil() * ouvert, nl = dot( N, uLumDir ), nv = max( dot( N, - V ), 0.03 ); float dif = m == 20 && ! poil ? max( ( nl + 0.25 ) / 1.25, 0.0 ) : max( nl, 0.0 ); vec3 amb = mix( uSolE * 0.9, uCielE, 0.5 + 0.5 * N.y ) * ouvert; vec3 q = vSousTerre.xyz - vRel; float l2 = dot( q, q ); vec3 Lp, ph = pharesJoueur( N, Lp );',
    '  vec3 E = uLumCoul * so * dif * 1.08 + ( amb + vSousTerreT.rgb * vSousTerreT.w * ( vSousTerre.w * max( dot( N, q ) / sqrt( l2 ), 0.0 ) * 14.0 / ( 6.0 + l2 ) + 0.10 ) ) * vAo + ph;',
    '  vec3 col = alb * E * RECIPROCAL_PI * mix( 1.0, 0.72, uMouille * step( 21.0, float( m ) ) ) + ( amb * vAo + uLumCoul * so * max( nl, 0.0 ) ) * RECIPROCAL_PI * ( 0.02 + 0.10 * pow( 1.0 - nv, 4.0 ) );',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), 1.0 );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'
  ].join('\n');

  /* une seule nappe pour les ombres de contact et l’éclat des feux : l’une assombrit, l’autre ajoute */
  var NAPPE_V = [
    '#include <common>', 'attribute vec4 iA;', 'attribute vec4 iB;', 'attribute vec4 iC;', 'varying vec2 vQ;', 'varying vec4 vC;', 'varying vec4 vD;', 'varying vec3 vRel;',
    'void main() {',
    '  vC = iC; vD = iB; vec3 r = iA.xyz - cameraPosition; float d = length( r );',
    '  if ( iC.w < 0.5 ) { vec2 q = position.xy * ( iB.xy + 0.45 ); vQ = q; float k = cos( iA.w ), s = sin( iA.w ); vRel = r + vec3( k * q.x - s * q.y, - q.y * iB.z + q.x * iB.w + 0.02 + 0.0025 * d, s * q.x + k * q.y ); gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 ); }',
    '  else { vec4 v = vec4( mat3( viewMatrix ) * r, 1.0 ); float t = iB.x + d * iB.y; v.xyz += normalize( - v.xyz ) * min( 0.25, d * 0.2 ); v.xy += position.xy * t; vQ = position.xy; vRel = r; gl_Position = projectionMatrix * v; }',
    '}'
  ].join('\n');
  var NAPPE_F = [
    '#include <common>', '//GLSL//', 'varying vec2 vQ;', 'varying vec4 vC;', 'varying vec4 vD;', 'varying vec3 vRel;',
    'void main() {',
    '  if ( vC.w < 0.5 ) { vec2 q = abs( vQ ) - vD.xy + 0.30; float d = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - 0.30; float a = vC.x * smoothstep( 0.40, - 0.45, d ) * mTraverse( vRel, cameraPosition.y ).g; gl_FragColor = vec4( 0.0, 0.0, 0.0, a ); return; }',
    '  float r = length( vQ ); if ( r > 1.0 ) discard; vec3 c = vC.rgb * ( pow( 1.0 - r, 3.0 ) * 0.42 + 0.60 * exp( - r * r * 42.0 ) ) * mTraverse( vRel, cameraPosition.y );',
    '  gl_FragColor = vec4( c, 1.0 );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '  gl_FragColor.a = 0.0;', '}'
  ].join('\n');

  function teinteAuto(V) { var T = V.genre === 'vieille' ? TEINTES_VIEILLE : V.genre === 'camionnette' ? TEINTES_FOURGON : V.genre === 'bus' ? TEINTES_BUS : TEINTES_AUTO; return T[(V.teinte | 0) % T.length]; }

  function circulation(o) {
    var lire = o.lire || lireDefaut; return Promise.all([lire('circulation.bin', 'bin'), lire('circulation-peau.webp', 'image')]).then(function (r) { return monterCirculation(o, o.THREE || root.THREE, GG.sim.outils.lirePaquet(r[0]), r[1]); });
  }
  function monterCirculation(o, THREE, paquet, image) {
    var meta = paquet.meta, monde = o.monde, nv = meta.sommets, i, j, k, jetables = [], groupe = new THREE.Group(), V4 = THREE.Vector4, V3 = THREE.Vector3, NA = 24, NG = 30, NN = 24 * 5 + 30, mort = false;
    var tex = new THREE.Texture(image); tex.flipY = false; tex.premultiplyAlpha = false; tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = o.qualite === 'haute' ? 4 : 2; tex.needsUpdate = true; fermerApres(tex, image);
    var U = uniformesMonde(monde, o.matieres, THREE), P = { uPeau: { value: tex }, uEchelle: { value: meta.echelle }, uPhare: { value: new V4(0, 0, 0, 0) }, uPhareD: { value: new V4(0, 0, -1, 0) }, uMouille: { value: 0 }, uPeaux: { value: PEAUX.map(function (c) { return new V3(c[0], c[1], c[2]); }) } }, lum = THREE.UniformsUtils.clone(THREE.UniformsLib.lights);
    for (k in U) P[k] = U[k]; for (k in lum) P[k] = lum[k];
    var gl = monde.glsl, MONDE = [gl.uniformes, gl.ombreUniformes, gl.brume, gl.ombre].join('\n'), tete = PROCHE_F.replace('//GLSL//', MONDE) + '\n';
    var mAuto = new THREE.ShaderMaterial({ uniforms: P, vertexShader: AUTO_V, fragmentShader: tete + AUTO_F, lights: true }), mGens = new THREE.ShaderMaterial({ uniforms: P, vertexShader: GENS_V, fragmentShader: tete + GENS_F, lights: true }); jetables.push(mAuto, mGens);
    var mNappe = new THREE.ShaderMaterial({ uniforms: P, vertexShader: NAPPE_V, fragmentShader: NAPPE_F.replace('//GLSL//', MONDE), transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }); jetables.push(mNappe);
    /* une géométrie par forme ; ses exemplaires tiennent dans six attributs de quatre nombres */
    function serie(f, max, champs) {
      var g = new THREE.InstancedBufferGeometry(), n = f.nv, pos = new Int16Array(n * 4), nor = new Int16Array(n * 2), uv = new Uint16Array(n * 2), info = new Uint8Array(n * 4), a, b, s = { f: f, n: 0, t: [], attr: [], g: g };
      for (a = 0; a < n; a++) { b = f.v0 + a; pos[a * 4] = paquet.pos[b]; pos[a * 4 + 1] = paquet.pos[nv + b]; pos[a * 4 + 2] = paquet.pos[2 * nv + b]; nor[a * 2] = paquet.nor[b]; nor[a * 2 + 1] = paquet.nor[nv + b]; uv[a * 2] = paquet.uv[b]; uv[a * 2 + 1] = paquet.uv[nv + b]; info[a * 4] = paquet.mat[b]; info[a * 4 + 1] = paquet.ao[b]; info[a * 4 + 2] = paquet.pie[b]; }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 4)); g.setAttribute('aNor', new THREE.BufferAttribute(nor, 2)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(paquet.idx.subarray(f.i0, f.i0 + f.ni)), 1));
      attributs(g, s, max, champs); return s;
    }
    function attributs(g, s, max, champs) { for (var a = 0; a < champs.length; a++) { var t = new Float32Array(max * 4), q = new THREE.InstancedBufferAttribute(t, 4); q.setUsage(THREE.DynamicDrawUsage); g.setAttribute(champs[a], q); s.t.push(t); s.attr.push(q); } g.instanceCount = 0; jetables.push(g); }
    function maille(s, m, nom) { var q = new THREE.Mesh(s.g, m); q.frustumCulled = false; q.receiveShadow = true; q.visible = false; q.name = 'circulation.' + nom; groupe.add(q); s.maille = q; return s; }
    var S = {}, F = {}, SIX = ['iA', 'iB', 'iC', 'iD', 'iE', 'iF'], SEPT = SIX.concat('iG'), RAYONS = { petite: 5, compacte: 7, break: 5, camionnette: 0, vieille: 0, bus: 0 }, PROJ = { petite: 0.046, compacte: 0.042, break: 0.044, camionnette: 0.062, vieille: 0.080, bus: 0.075 }, formes = []; for (i = 0; i < meta.formes.length; i++) { var f0 = meta.formes[i]; F[f0.nom] = f0; if (f0.nom === 'personne') S.personne = maille(serie(f0, NG, SIX), mGens, 'gens'); else { S[f0.nom] = maille(serie(f0, f0.nom === 'velo' ? 6 : NA, SEPT), mAuto, f0.nom); } formes.push(S[f0.nom]); }
    var gN = new THREE.InstancedBufferGeometry(), N = { t: [], attr: [], g: gN, n: 0 }; gN.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); gN.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]); attributs(gN, N, NN, ['iA', 'iB', 'iC']); maille(N, mNappe, 'nappe'); N.maille.renderOrder = 3; formes.push(N);

    var cone = new THREE.Frustum(), mat4 = new THREE.Matrix4(), sph = new THREE.Sphere(), triangles = 0, temps = 0, croises = [{ x: 0, y: 0, z: 0, force: 0 }, { x: 0, y: 0, z: 0, force: 0 }], cd0 = 0, cd1 = 0, cx = 0, cy = 0, cz = 0, LIM = o.qualite === 'eco' ? 12000 : 19600, PORTEE = o.qualite === 'eco' ? 260 : 420, aise = 1, auPoste = false, dos = false, dosN = 0, dosR = 120, ax = 0, az = 0;              /* auPoste : l’œil est dans la voiture du joueur, aucune autre ne peut l’englober ; dos : une glace filme derrière, et garde ceux qui y sont à moins de dosR */
    function vu(x, y, z, r) { sph.center.set(x, y, z); sph.radius = r; return cone.intersectsSphere(sph); }
    /* au-delà du budget de triangles, tout le monde se voit d’un peu moins loin ; on s’efface en fondu au bord de la portée */
    function voile(d2, portee) { var d = Math.sqrt(d2) / portee; return d < 0.86 ? 1 : borne((1 - d) / 0.14, 0, 1); }
    function met(s, a, x, y, z, w) { var t = s.t[a], q = s.n * 4; t[q] = x; t[q + 1] = y; t[q + 2] = z; t[q + 3] = w; }
    function halo(x, y, z, taille, r, g, b) { if (N.n >= NN) return; met(N, 0, x, y, z, 0); met(N, 1, taille, 0.0035, 0, 0); met(N, 2, r, g, b, 1); N.n++; }
    function ombre(x, y, z, cap, l, L, ta, ro, force) { if (N.n >= NN) return; met(N, 0, x, y, z, cap); met(N, 1, l, L, ta, ro); met(N, 2, force, 0, 0, 0); N.n++; }
    function auto(V, nuit) {
      var s = S[V.genre] || S.compacte, f = s.f, dx = V.x - cx, dz = V.z - cz, d2 = dx * dx + dz * dz, fon = (V.fondu === undefined ? 1 : V.fondu) * voile(d2, PORTEE * aise); if (fon <= 0.01) return;
      var cap = V.cap * 0.0174533, sc = Math.sin(cap), cc = Math.cos(cap), ph = V.phares === undefined ? (V.codes ? 1 : 0) : V.phares, ta = (V.tangage || 0) * 0.0174533, ro = (V.roulis || 0) * 0.0174533;
      if (V.appel) ph = 2; if (!ph && nuit > 0.35 && !V.vide) ph = 1;
      /* la caméra entre dans cette voiture (vue de derrière, voiture qui suit) : elle s’efface */
      if (d2 < 81 && !auPoste) { var bx = Math.abs(dx * cc + dz * sc) - f.large / 2, bz = Math.abs(dx * sc - dz * cc) - f.long / 2, bh = cy - V.y - f.haut; fon *= borne(Math.max(bx * 1.6, bz * 0.7, bh * 0.9) - 0.15, 0, 1); if (fon <= 0.01) return; }
      var fx = sc, fz = -cc, av = dx * fx + dz * fz, d = Math.sqrt(d2) || 1;                    /* avant de la voiture ; av < 0 : elle vient vers nous */
      if (ph && av < 0 && !V.velo) { var fo = (0.4 + 0.6 * (ph - 1)) * nuit; if (fo > 0 && (cd0 === 0 || d < cd0)) { copie(croises[1], croises[0]); cd1 = cd0; cd0 = d; croises[0].x = V.x + fx * f.long / 2; croises[0].y = V.y + 0.7; croises[0].z = V.z + fz * f.long / 2; croises[0].force = fo * 3; } else if (fo > 0 && (cd1 === 0 || d < cd1)) { cd1 = d; croises[1].x = V.x + fx * f.long / 2; croises[1].y = V.y + 0.7; croises[1].z = V.z + fz * f.long / 2; croises[1].force = fo * 3; } }
      if (s.n >= NA) return;
      if (!vu(V.x, V.y + 1, V.z, f.long ? f.long * 0.62 : 1.5)) { if (!dos || dx * ax + dz * az < 0 || d > dosR) return; dosN++; fon *= borne((dosR - d) / 12, 0, 1); }
      else if (triangles + f.ni / 3 > LIM) return; else triangles += f.ni / 3;
      var bat = temps % 0.74 < 0.4, g = (V.g || V.warnings) && bat ? 1 : 0, dr = (V.d || V.warnings) && bat ? 1 : 0, c = teinteAuto(V);
      met(s, 0, V.x, V.y, V.z, cap); met(s, 1, ta, ro, (V.roue || 0) % 6.283185, (V.braquage || 0) * 0.0174533); met(s, 2, c[0], c[1], c[2], fon); met(s, 3, V.stop ? 1 : 0, g + 2 * dr, ph * (0.35 + 0.35 * nuit), ((V.id | 0) * 0.37) % 1); met(s, 4, f.ceinture, f.toit, f.vitre, V.vide ? 99 : f.conduc); met(s, 5, f.rayon, f.zAv, f.zAr, f.voie / 2); met(s, 6, f.phare[0], f.phare[1], RAYONS[f.nom], PROJ[f.nom]); s.n++;
      ombre(V.x, V.y, V.z, cap, f.large / 2 - 0.05, f.long / 2 - 0.10, Math.tan(ta), Math.tan(-ro), 0.80 * fon);
      if (d > 5) {
        var face = -av / d, x, y, z, e, lx, k2; for (k2 = -1; k2 < 2; k2 += 2) {
          if (face > 0.02 && ph) { lx = f.phare[0] * k2; z = f.phare[2] - 0.05; y = V.y + f.phare[1] - ta * 0 + Math.tan(ta) * -z; x = V.x + cc * lx - sc * z; e = V.z + sc * lx + cc * z; var i1 = (0.10 + 0.95 * Math.pow(face, 7)) * ph * (0.12 + 0.32 * nuit) * fon; halo(x, y, e, 0.18 + 0.24 * nuit * ph, i1, i1 * 0.94, i1 * 0.82); }
          else if (face < -0.02 && (V.stop || ph)) { lx = f.feu[0] * k2; z = f.feu[2] + 0.05; y = V.y + f.feu[1] + Math.tan(ta) * -z; x = V.x + cc * lx - sc * z; e = V.z + sc * lx + cc * z; var i2 = -face * ((V.stop ? 0.46 : 0) + 0.12 * nuit) * fon; halo(x, y, e, 0.20 + 0.10 * nuit, i2, i2 * 0.03, i2 * 0.02); }
        }
      }
    }
    function copie(a, b) { a.x = b.x; a.y = b.y; a.z = b.z; a.force = b.force; }
    function habille(s, x, y, z, cap, phase, allure, pose, taille, h, fondu, casque) {
      var haut = HAUTS[(h * 5) % 8], bas = BASSES[(h >> 2) % 4], pe = (h * 7 >> 2) % 7, ch = CHEVEUX[(h * 5 + 3) % 5], court = (h * 11) % 5, longs = (h * 13 + (h >> 3)) % 9 < 4 ? 1 : 0, jupe = longs && !casque && pose !== 7 && h % 5 < 3 ? 1 : 0, manches = (h * 3) % 4 === 0 ? 0 : 1; pe = pe < 3 ? 0 : pe < 5 ? 1 : pe === 5 ? 2 : 3; if (pe > 1) ch = CHEVEUX[2];
      met(s, 0, x, y, z, cap); met(s, 1, phase, allure, pose, taille); met(s, 2, haut[0], haut[1], haut[2], fondu); met(s, 3, bas[0], bas[1], bas[2], jupe ? 0.99 : court < 2 ? 0.52 : court === 2 ? 0.30 : 0.0); met(s, 4, pe, longs ? 1 : h % 4, casque ? 2 : !longs && h % 6 === 1 ? 1 : 0, ((h * 13) % 32) / 32); met(s, 5, ch[0], ch[1], ch[2], manches + 2 * longs + 4 * jupe); s.n++;
    }
    var c = { groupe: groupe, croises: croises, formes: F };
    c.maj = function (tr, camera, dt, ctx) {
      if (mort) return; ctx = ctx || VIDE; auPoste = !!ctx.poste; dos = !!ctx.retro; dosN = 0; var n, v, a, s, nuit = ctx.nuit === undefined ? U.uNuit.value : +ctx.nuit, e = camera.matrixWorld.elements; temps += dt || 0; cx = e[12]; cy = e[13]; cz = e[14]; ax = e[8]; az = e[10]; cd0 = cd1 = 0; croises[0].force = croises[1].force = 0;
      mat4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); cone.setFromProjectionMatrix(mat4); triangles = 0; for (n = 0; n < formes.length; n++) formes[n].n = 0;
      P.uMouille.value = +ctx.pluie || 0; var L = ctx.lumieres; if (L && L[0] && L[0].force > 0) { var w = L[1] || L[0]; P.uPhare.value.set((L[0].x + w.x) / 2 - cx, (L[0].y + w.y) / 2 - cy, (L[0].z + w.z) / 2 - cz, L[0].force / 14 * (L[0].codes ? 0.45 : 1)); P.uPhareD.value.set(L[0].dx, L[0].dy, L[0].dz, 0); } else P.uPhare.value.w = 0;
      if (tr) {
        a = tr.autos; for (n = 0; n < a.length; n++) if (a[n].actif) auto(a[n], nuit);
        a = tr.cyclistes; s = S.velo; if (a) for (n = 0; n < a.length; n++) {
          v = a[n]; if (!v.actif) continue; var dx = v.x - cx, dz = v.z - cz, d2 = dx * dx + dz * dz; var f1 = (v.fondu === undefined ? 1 : v.fondu) * voile(d2, 250 * aise); if (f1 <= 0.01 || s.n >= 6 || S.personne.n >= NG || !vu(v.x, v.y + 0.9, v.z, 1.3) || triangles + (s.f.ni + S.personne.f.ni) / 3 > LIM) continue;
          var cap = v.cap * 0.0174533, ta = (v.tangage || 0) * 0.0174533, ro = (v.roulis || 0) * 0.0174533, k1 = TEINTES_AUTO[((v.teinte | 0) * 5 + 8) % 24]; if (!v._ph) v._ph = 0; v._ph = (v._ph + (v.cadence || 0) * 6.283185 * (dt || 0)) % 6.283185;
          met(s, 0, v.x, v.y, v.z, cap); met(s, 1, ta, ro, (v.roue || 0) % 6.283185, v._ph); met(s, 2, k1[0], k1[1], k1[2], f1); met(s, 3, 0, 0, nuit, 0.2); met(s, 4, 0, 0, 0, 0); met(s, 5, 0.335, -0.5, 0.5, 0); met(s, 6, 0, 0, 0, 0.01); s.n++;
          habille(S.personne, v.x, v.y, v.z, cap, v._ph, 0, 8, 1.72, (v.teinte * 3 + v.id) & 63, f1, true); triangles += (s.f.ni + S.personne.f.ni) / 3; ombre(v.x, v.y, v.z, cap, 0.22, 0.75, Math.tan(ta), Math.tan(-ro), 0.5 * f1);
          if (nuit > 0.2) { var de = -Math.sin(cap) * dx + Math.cos(cap) * dz; if (de < 0) halo(v.x - Math.sin(cap) * 0.45, v.y + 0.85, v.z + Math.cos(cap) * 0.45, 0.12, 0.35 * nuit, 0.012, 0.008); }
        }
        a = tr.pietons; s = S.personne; if (a) for (n = 0; n < a.length; n++) {
          v = a[n]; if (!v.actif) continue; var px = v.x - cx, pz = v.z - cz, p2 = px * px + pz * pz; var f2 = (v.fondu === undefined ? 1 : v.fondu) * voile(p2, 150 * aise); if (f2 <= 0.01 || s.n >= NG || !vu(v.x, v.y + 0.9, v.z, 1.2) || triangles + s.f.ni / 3 > LIM) continue;
          var t1 = v.taille || 1.7, po = POSES[v.pose]; if (po === undefined) po = v.allure > 0.1 ? 0 : 1; if (po === 0 && v.allure < 0.08) po = 1; habille(s, v.x, v.y, v.z, v.cap * 0.0174533, ((v.pas || 0) * 4.2 / (t1 * 0.95)) % 6.283185, v.allure || 0, po, t1, v.habits & 63, f2, false); triangles += s.f.ni / 3; ombre(v.x, v.y, v.z, v.cap * 0.0174533, 0.20, 0.20, 0, 0, 0.55 * f2);
        }
      }
      aise = borne(aise * (triangles > LIM * 0.94 ? 0.985 : triangles < LIM * 0.82 ? 1.004 : 1), 0.18, 1); dosR = borne(dosR * (dosN > 6 ? 0.96 : dosN < 6 ? 1.02 : 1), 15, 120);      /* derrière, six suffisent : les plus proches */
      for (n = 0; n < formes.length; n++) { s = formes[n]; s.maille.visible = s.n > 0; s.g.instanceCount = s.n; if (s.n) for (i = 0; i < s.attr.length; i++) { v = s.attr[i]; if (v._updateRange) v._updateRange.count = s.n * 4; v.needsUpdate = true; } }
    };
    c.mesures = function () { var a = 0, n; for (n = 0; n < formes.length; n++) if (formes[n].n) a++; return { triangles: Math.round(triangles + N.n * 2), appels: a, autos: formes.reduce(function (s, q) { return s + (q.f && q.f.long ? q.n : 0); }, 0), gens: S.personne.n, nappe: N.n }; };
    c.detruire = function () { if (mort) return; mort = true; if (groupe.parent) groupe.parent.remove(groupe); jetables.forEach(function (x) { x.dispose(); }); tex.dispose(); if (image.close) image.close(); };
    return c;
  }

  /* ================================================================== le rétroviseur : la route derrière, en petit */
  function retro(o) {
    var THREE = o.THREE || root.THREE, L = 256, H = 96, haute = o.qualite === 'haute', cible = new THREE.WebGLRenderTarget(L, H, { type: haute ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: haute, generateMipmaps: false }), cam = new THREE.PerspectiveCamera(20, L / H, 0.6, o.portee || 260)       /* au-delà, le relief trié pour la caméra du joueur manque : on ne verrait que des maisons en l’air */, n = 0, v3 = new THREE.Vector3(), q = new THREE.Quaternion(), demi = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), mort = false, r = { texture: cible.texture, camera: cam, actif: haute };
    var loin = o.cacher || [], vus = [];                                /* ce dont une glace se passe : la scène y repasse entière, c’est ce qui coûte */
    r.texture.wrapS = THREE.RepeatWrapping; r.texture.repeat.x = -1; r.texture.offset.x = 1;      /* une glace retourne l’image : dans un nuanceur à soi, lire la colonne 1 − u */
    /* cache : ce qui ne doit pas s’y voir (la voiture du joueur) ; force : sans attendre son tour */
    r.rendre = function (camera, v, cache, force) {
      if (mort || !haute || !v) return false; n = (n + 1) % 3; if (n !== 0 && !force) return false;
      q.set(v.q.x, v.q.y, v.q.z, v.q.w); v3.set(0, (o.hauteur || 1.15), 0.9).applyQuaternion(q); cam.position.set(v.x + v3.x, v.y + v3.y, v.z + v3.z); cam.quaternion.copy(q).multiply(demi); cam.updateMatrixWorld(true);
      var R = o.renderer, avant = R.getRenderTarget(), auto = R.shadowMap.autoUpdate, tm = R.toneMapping, etait = cache ? cache.visible : false; if (cache) cache.visible = false; for (var i = 0; i < loin.length; i++) { vus[i] = loin[i].visible; loin[i].visible = false; } R.shadowMap.autoUpdate = false; R.toneMapping = THREE.NoToneMapping;
      R.setRenderTarget(cible); R.clear(); R.render(o.scene, cam); R.setRenderTarget(avant); R.toneMapping = tm; R.shadowMap.autoUpdate = auto; if (cache) cache.visible = etait; for (i = 0; i < loin.length; i++) loin[i].visible = vus[i]; return true;
    };
    r.detruire = function () { if (mort) return; mort = true; cible.dispose(); };
    return r;
  }

  GG.sim.voitures = { BALAIS: BALAIS, creer: creer, circulation: circulation, retro: retro, ecrans: ecrans, TEINTES: TEINTES, FICHES: FICHES, _: { COLLANTS: COLLANTS, GABARITS: GABARITS, borne: borne, lisse: lisse, vers: vers, deplier: deplier, tenir: tenir, lireDefaut: lireDefaut, enImage: enImage } };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.voitures;
})(typeof self !== 'undefined' ? self : globalThis);
