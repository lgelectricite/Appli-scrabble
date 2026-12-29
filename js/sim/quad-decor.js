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
 *   D.habiller(mat, options)    brume, ombres du relief, des nuages et des arbres, ciel assombri sous le couvert, phares ; mêmes options que monde.habiller, et dehors : vrai s’il s’en pose au-delà du carré
 *   D.maj(dt, camera, sujet)    une fois par image, après la physique et S.fenetre.suivre(…), avant le rendu ; appelle monde.maj ;
 *                               sujet {x, y, z, cap (degrés)}, facultatif : sinon la caméra
 *   D.roue(i, etat, vehicule), D.effet(nom, x, y, z, force, dx, dy, dz)      confiés à quad-effets.js
 *   D.phares(x, y, z, dx, dy, dz, force)      deux phares vus comme un seul ; force 0 : éteints, 14 : pleins phares. En plein jour, leur lumière se perd d’elle-même dans celle du soleil
 *   D.preparer(x, z, camera) → Promise        tout est net autour de ce point : fenêtre fine, lumière, eau, nature (n.preparer, si D.nature est posé), nuanceurs compilés et une première image de
 *                               quatre points derrière le rideau. À appeler quand tout ce qui se verra est dans la scène (véhicules, pilote), avant un fondu d’ouverture et après toute reprise plus
 *                               loin ; camera, facultative : celle de la partie, déjà en place. Un objet encore caché qui servira bientôt : userData.bientot = true, il sera compilé aussi
 *   D.ombresFixes()                           refait les ombres proches (un arbre abattu, un obstacle posé)      D.ponts   les ponts de quad-ponts.js, sur les cartes qui en ont
 *   D.alleger(n)                              le téléphone peine : 1, un sol à mailles plus larges et des matières moins loin ; 2, davantage ; 0, comme avant. Sans à-coup
 *   D.stats() → {appels, triangles, caches, carreaux, megaoctets, postes:{nom: Mo}, ms}      D.detruire()
 *   D.horizon.actif = false                   montre aussi ce que l’horizon cache (pour les essais)
 *   D.gabarit(demiLargeur, demiLongueur, garde)   taille du véhicule, pour l’ombre douce sous sa caisse (Sanglier par défaut)
 *   D.matieres = {uniformes, glsl, couche(n)}    les matières du sol, pour les roches (voir QUAD_MATIERE plus bas)
 *
 *   Objets posés dans la scène :
 *     mesh.userData.fixe = true et castShadow = false   projette dans la carte d’ombres proche, refaite tous les neuf mètres, par morceaux (arbres, roches, murs)
 *     castShadow = true                                 projette à chaque image dans l’ombre fine du monde commun, à douze mètres du véhicule au plus (ce qui bouge)
 *     un groupe nommé « machine <id> » (quad-modeles.js)   posé dans la scène même : au-delà de ces douze mètres, et partout en économie, son ombre se calcule ; cinq au plus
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
 *   7. Une piste se lit sur son tracé, pas dans une grille : ses segments sont rangés dans une table que le nuanceur du sol interroge. Bords nets à toute distance, goudron taché et ligné,
 *      teinte propre tirée de la photo le long de l’axe. Le reste du pays, lui, est sombre : c’est ce qui fait briller les pistes.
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
    'quad-eco': { maille: 4.5, photo: 1024, chroma: 512, matiere: 256, semis: 256, vignettes: 9000, ombre: 0, demi: 0, detail: 110, aniso: 2, eco: true },
    'quad-normale': { maille: 4.8, photo: 2048, chroma: 1024, matiere: 384, semis: 384, vignettes: 10500, ombre: 1024, demi: 30, detail: 260, aniso: 4 },
    'quad-haute': { maille: 6.5, photo: 2048, chroma: 1024, matiere: 384, semis: 512, vignettes: 14000, ombre: 1280, demi: 38, detail: 340, aniso: 8, recul: 0.46, cible: 228000, escorte: 0.03 }
  };
  /* les mêmes noms dans les tables du monde et du décor communs : loin du carré, on n’a besoin que d’un horizon */
  var MONDES = {
    'quad-eco': { portee: 1400, hd: 0, pres: 1, dhd: 0, dpres: 5000, aniso: 2, ombre: 0, grain: 256, env: 64, loin: 1024, mo: 74, bloc: 74 },
    'quad-normale': { portee: 1700, hd: 0, pres: 2, dhd: 0, dpres: 6000, aniso: 4, ombre: 768, grain: 512, env: 128, loin: 768, mo: 78, bloc: 78 },
    'quad-haute': { portee: 3000, hd: 0, pres: 2, dhd: 0, dpres: 9000, aniso: 8, ombre: 768, grain: 512, env: 192, loin: 1024, mo: 120, bloc: 120 }
  };
  var DECORS = {
    'quad-eco': { bati: 200, batiMax: 1300, arbres: 900, densite: 9, atlas: 96, nuage: 128, nuages: 26, bouffees: 8, bateaux: 0, autos: 0, lampes: 0.4, pluie: 1100, ombres: 0, ombresRes: 0 },
    'quad-normale': { bati: 270, batiMax: 1800, arbres: 1300, densite: 12, atlas: 128, nuage: 160, nuages: 36, bouffees: 10, bateaux: 0, autos: 0, lampes: 0.6, pluie: 2400, ombres: 0, ombresRes: 0 },
    'quad-haute': { bati: 420, batiMax: 2600, arbres: 1300, densite: 12, atlas: 128, nuage: 160, nuages: 48, bouffees: 12, bateaux: 0, autos: 0, lampes: 0.8, pluie: 3200, ombres: 0, ombresRes: 0 }
  };
  function niveau(q) { q = 'quad-' + String(q || 'normale').replace(/^quad-/, ''); return NIVEAUX[q] ? q : 'quad-normale'; }
  function inscrire(table, niveaux) { var k; if (table) for (k in niveaux) if (!table[k]) table[k] = niveaux[k]; }

  var BAS = 30;                                                /* le relief commun descend de 30 m sous le carré */
  var OURLET = 512;                                            /* m : le terrain fin continue d’autant au-delà du carré, plié sur le bord (voir creerOurlet) */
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
    /* on fond les deux lumières, non les deux hauteurs d’ombre : un arbre s’allumait d’un coup au milieu du passage */
    '  vec2 a = b.ab * 64.0 - 8.0; float c = t.a * 31.875;',
    '  j.x *= mix( smoothstep( a.x - 1.2, a.x + 1.6, y ), smoothstep( a.y - 1.2, a.y + 1.6, y ), qPres( p.xz ) );',
    '  j.y = t.b * mix( 1.0, 0.42 + 0.58 * clamp( y / max( c, 0.1 ), 0.0, 1.0 ), smoothstep( 1.5, 5.0, c ) );',
    '  return j;',
    '}'
  ].join('\n');
  /*
   * Au-delà du carré, le terrain continue sur OURLET mètres, plié sur le bord (voir creerOurlet). uOurlet : un nœud tous les 32 m, le premier à −OURLET du coin : b, a, pente du relief commun le long de x et de z.
   * g : un point du dehors ; qReflet( g ) : celui du carré qui lui fait face, dont il prend la photo, les bois et les matières ; qTerre( g ) : la hauteur du sol que l’on voit, dedans comme dehors.
   */
  var G_PLI = [
    'uniform highp sampler2D uOurlet;',
    'float qDehors( const in vec2 g ) { vec2 d = max( - g, g - uCarre.z ); return max( d.x, d.y ); }',      // mètres au-delà du bord
    'vec2 qReflet( const in vec2 g ) { return uCarre.z - abs( uCarre.z - abs( g ) ); }',
    /* qLit : part du lit d’une rivière au reflet du dernier point lu, puis celle d’une route perdue (0..1) ; ils sont rangés avec a, plus deux, plus quatre (voir lits et adoucir). qCache( y ) : au-dessus d’un demi, on ne montre pas ce reflet ; y : de combien il est plus haut que nature */
    'vec2 qLit;',
    'float qCache( const in float y ) { return max( qLit.y, min( qLit.x, smoothstep( 4.0, 7.0, y ) ) ); }',
    'vec4 qCoinO( const in ivec2 n, out vec2 l ) { vec4 t = texelFetch( uOurlet, n, 0 ); l = step( vec2( 1.5, 3.5 ), t.yy ); t.y -= 2.0 * ( l.x + l.y ); return t; }',
    'vec4 qOurlet( const in vec2 g ) {',
    '  vec2 w = ( g + ' + OURLET.toFixed(1) + ' ) / 32.0, b = min( floor( w ), ( uCarre.z + ' + (2 * OURLET).toFixed(1) + ' ) / 32.0 - 1.0 ), f = w - b, l, m, p, q; ivec2 n = ivec2( b );',
    '  vec4 o = mix( mix( qCoinO( n, l ), qCoinO( n + ivec2( 1, 0 ), m ), f.x ), mix( qCoinO( n + ivec2( 0, 1 ), p ), qCoinO( n + 1, q ), f.x ), f.y );',
    '  qLit = mix( mix( l, m, f.x ), mix( p, q, f.x ), f.y ); return o;',
    '}'
  ].join('\n'), G_OURLET = [G_PLI,
    'float qRelief( const in vec2 g ) {',
    '  vec2 b = floor( g ), f = g - b; ivec2 n = ivec2( b );',
    '  float h = qNoeud( n );',
    '  if ( f.x + f.y == 0.0 ) return h;',
    '  return mix( mix( h, qNoeud( n + ivec2( 1, 0 ) ), f.x ), mix( qNoeud( n + ivec2( 0, 1 ) ), qNoeud( n + 1 ), f.x ), f.y );',
    '}',
    'float qTerre( const in vec2 g ) { if ( qDehors( g ) <= 0.0 ) return qRelief( g ); vec4 o = qOurlet( g ); return o.x + o.y * qRelief( qReflet( g ) ); }',
    /*
     * part du soleil que le relief laisse au point p du dehors (x et z depuis le coin, y vrai) ; r : celle de son reflet. Au bord même c’est la seconde, donc celle du dedans : aucune ligne ne s’y voit, à aucune heure. Trente
     * mètres plus loin, l’ombre se cherche d’ici, vers le soleil, en huit pas de quatre à cinq cents mètres ; au bout, les grandes ombres du monde commun restent seules. uVers : la direction du soleil à plat, et sa pente
     */
    'uniform vec3 uVers;',
    'float qVersant( const in vec3 p, const in float r ) {',
    '  float de = qDehors( p.xz ), h = max( p.y, qTerre( p.xz ) ), s = 4.0, o = 1.0;',
    '  for ( int i = 0; i < 8; i ++ ) { vec2 g = p.xz + uVers.xz * s; if ( qDehors( g ) > ' + (OURLET - 1).toFixed(1) + ' ) break; o = min( o, ( h + uVers.y * s - qTerre( g ) ) / ( 0.2 + 0.006 * s ) ); s *= 2.0; }',
    '  return mix( mix( r, smoothstep( - 1.0, 1.0, o ), smoothstep( 0.0, 30.0, de ) ), 1.0, smoothstep( ' + (OURLET * 0.75).toFixed(1) + ', ' + OURLET.toFixed(1) + ', de ) );',
    '}'
  ].join('\n');
  /* le même jour, au-delà du carré aussi : l’ombre des bois est celle du reflet ; celle des versants, non : elle se cherche d’ici (qVersant) */
  var G_BORD = G_JOUR.replace('vec2 qJour(', G_OURLET + '\n' + [
    'vec2 qJourDehors( const in vec3 p, in vec2 j ) {',
    '  if ( qDehors( p.xz ) >= ' + OURLET.toFixed(1) + ' ) return j;',
    '  vec2 g = qReflet( p.xz ); vec4 b = textureLod( uBal, g * uRelU.w + uBalD.xy, 0.0 ), t = textureLod( uTeinte, g * uRelU.w, 0.0 );',
    '  float y = p.y - qTerre( p.xz ), c = t.a * 31.875, a = b.a * 64.0 - 8.0, r = b.b * 64.0 - 8.0; if ( r > 0.0 ) a = min( a, 0.6 * c );',
    '  j.x *= mix( smoothstep( a - 1.2, a + 1.6, y ), 1.0, qPres( p.xz ) ) * qVersant( p, smoothstep( r - 1.2, r + 1.6, y ) );',
    '  j.y = t.b * mix( 1.0, 0.42 + 0.58 * clamp( y / max( c, 0.1 ), 0.0, 1.0 ), smoothstep( 1.5, 5.0, c ) );',
    '  return j;',
    '}'
  ].join('\n') + '\nvec2 qJour(').replace('p.z > uCarre.z ) return j;', 'p.z > uCarre.z ) return qJourDehors( p, j );');
  /* ombres comparées par la carte graphique elle-même : un point de lecture en vaut quatre */
  var G_OMBRES_U = [
    '#ifdef Q_FIXE',
    'uniform highp sampler2DShadow uFixe;',
    'uniform vec4 uFixeP;',                                    // 1 / côté, écart de profondeur
    '#endif',
    '#ifdef Q_FINE',
    'uniform highp sampler2DShadow uFine;',
    'uniform vec4 uFineP;',
    'uniform vec4 uFineR;',                                    // ce que les machines y couvrent : coin bas, coin haut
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
   * uReglage.w = 1 / lumière d’un sol dégagé en plein soleil à cette heure ; uReglage.z : combien il comprime, 0,25 par beau temps, 0,33 sous un soleil bas ou sur un sol trempé (sans quoi il serait noir).
   * Au loin on retrouve la lumière du monde commun.
   */
  var G_OEIL = [
    'float qOeil( const in vec3 e, const in float l ) {',
    '  return mix( pow( clamp( dot( e, vec3( 0.2126, 0.7152, 0.0722 ) ) * uReglage.w, 0.025, 1.0 ), - uReglage.z ), 1.0, smoothstep( 250.0, 900.0, l ) );',
    '}',
    /*
     * le ciel du monde commun est réglé pour être vu d’avion : cinq fois plus de bleu que de rouge. Ici, celui d’un vrai ciel clair (deux fois), et ce que les pentes au soleil renvoient ; à toute distance, le relief du
     * lointain compris (quad-ciel.js, SOL_F) : quand il redevenait celui du monde commun à neuf cents mètres, le pied des montagnes à l’ombre virait au bleu marine le soir
     */
    'vec3 qCiel( const in vec3 e ) {',
    '  return mix( vec3( dot( e, vec3( 0.2126, 0.7152, 0.0722 ) ) ), e, 0.40 ) * vec3( 1.26, 1.20, 1.14 );',
    '}'
  ].join('\n');
  /*
   * La courbe de couleur. Celle du monde commun (ACES) est faite pour un paysage vu d’avion en plein jour : elle divise les tons sombres par trois à six, et un talus à l’ombre devient noir.
   * La même ici, ombres relevées comme sur la photo d’un téléphone : deux fois plus de lumière dans le noir, rien de changé au-dessus d’un quart (1,1 et non plus 1,6 : regard() ouvre davantage au soleil, et l’ombre doit rester une ombre). three.js laisse une place libre pour cela
   * (« Custom »), dont personne d’autre dans l’appli ne se sert : les autres jeux gardent leur courbe, et la place est rendue en partant.
   */
  var TON_LIBRE = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  var TON = 'vec3 CustomToneMapping( vec3 color ) { return ACESFilmicToneMapping( color * ( 1.0 + 1.1 * exp( - 16.0 * toneMappingExposure / 0.6 * dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ) ) ); }';
  /* deux phares, côte à côte, vus comme un seul pinceau large et bas */
  var G_PHARES_U = 'uniform vec4 uPhares;\nuniform vec3 uPharesD;';       // position dans le monde, force ; direction
  var G_PHARES = [
    'float qPhares( const in vec3 q, const in float l ) {',                 // q : du phare au point, l : sa longueur
    '  vec3 d = q / l; float av = dot( d, uPharesD );',
    '  if ( av < 0.2 ) return 0.0;',
    '  vec3 c = normalize( vec3( - uPharesD.z, 0.0, uPharesD.x ) ), h = cross( c, uPharesD );',
    '  float x = dot( d, c ) / av, y = dot( d, h ) / av;',
    '  float large = exp( - x * x * 2.6 ) * ( 1.0 - 0.94 * smoothstep( 0.012, 0.075, y - 0.03 * smoothstep( 0.0, 0.5, x ) ) ) * ( 0.10 + 0.90 * exp( - y * y * 16.0 ) ), fort = exp( - x * x * 22.0 - ( y + 0.03 ) * ( y + 0.03 ) * 90.0 );',
    '  return uPhares.w * ( large * 0.55 + fort * 1.6 ) / ( 1.60 + l * l * 0.0085 );',
    '}'
  ].join('\n');

  /*
   * Le sol au-delà du carré ; m : le reflet du point g ; e : l’échelle de la maille ; de : la distance au bord ; eau : la hauteur de l’eau au-dessus de m, −1 à sec. vOu : cette distance (0 dedans) ; ce dont la lumière cuite
   * dans la photo de m se corrige pour la pente d’ici ; la lumière d’ici, sans elle ; jusqu’où se fier à la photo. vAu, au-dessus d’un demi : le lit d’une rivière grimperait ; la photo, les bois et les matières viennent
   * alors de m + qAutre( g ), un décalage par secteur (voir lits ; secteur dit de même, pour les plantes).
   */
  var G_AUTRE = 'uniform vec2 uAutre[ 16 ];\nvec2 qAutre( const in vec2 g ) { vec2 c = floor( g / 32.0 ) * 32.0 + 16.0 - 0.5 * uCarre.z; bool v = abs( c.x ) > abs( c.y ); return uAutre[ ( v ? c.x < 0.0 ? 0 : 4 : c.y < 0.0 ? 8 : 12 ) + int( clamp( ( v ? c.y : c.x ) * 4.0 / ( uCarre.z + ' + (2 * OURLET).toFixed(1) + ' ) + 2.0, 0.0, 3.0 ) ) ]; }';
  var G_SOL_DEHORS = [
    'uniform vec3 uLumDir; uniform float uModele; varying vec4 vOu; varying float vAu; float qPart;', G_AUTRE,
    'vec2 penteA( const in vec2 m, const in float e ) { return vec2( qRelief( m + vec2( e, 0.0 ) ) - qRelief( m - vec2( e, 0.0 ) ), qRelief( m + vec2( 0.0, e ) ) - qRelief( m - vec2( 0.0, e ) ) ) / ( 2.0 * e ); }',
    /* en grand, la pente du relief commun ; en petit, celle du reflet, retournée sur l’axe plié */
    'vec3 penteDehors( const in vec2 g, const in vec2 m, const in float e, const in float de, const in float eau ) {',
    '  vec4 o = qOurlet( g ); qPart = o.y; vAu = qCache( o.x + ( o.y - 1.0 ) * qRelief( m ) - max( eau - 4.0, 0.0 ) ); vec2 r = penteA( m, e );',
    '  vec2 p = o.zw + o.y * ( 1.0 - 2.0 * step( 0.01, abs( g - m ) ) ) * ( r - qOurlet( m ).zw ); vec3 n = vec3( - p.x, 1.0, - p.y ); if ( vAu > 0.5 ) r = penteA( m + qAutre( g ), e );',
    '  float plat = max( uLumDir.y, 0.0 ), a = mix( plat, max( dot( normalize( vec3( - r.x, 1.0, - r.y ) ), uLumDir ), 0.0 ), uModele ), b = mix( plat, max( dot( normalize( n ), uLumDir ), 0.0 ), uModele );',
    '  vOu = vec4( de, ( b + 0.05 ) / ( a + 0.05 ), b, smoothstep( 0.05, 0.25, a ) ); return 2.0 * e * n;',
    '}',
    /* l’ombre des bois du reflet vaut ici aussi ; celle de son versant, au bord seulement (qVersant) */
    'void jourDehors( const in vec3 q, const in float de ) {',
    '  float s = vBal.r, v = qVersant( q, s ), c = mix( 1.0, 0.5, smoothstep( 1.5, 5.0, vTe.a * 31.875 ) ); vOu.w *= s; vOu.z *= c * v; vOu.y *= v / max( s, 0.25 ); if ( de > 0.0 ) vBal.xy = v * vec2( 1.0, mix( c, vBal.g / max( s, 0.05 ), s ) );',
    '}'
  ].join('\n');
  /* ce que les rives et leurs arbres cachent du ciel, vu du point q de l’eau, dans la direction du regard : un sinus ; uLoin : les montagnes, au-delà, dans huit directions (est, sud, ouest, nord ; puis entre elles) */
  var G_RIVE_DEHORS = [
    '#ifdef Q_EAU', 'uniform vec4 uLoin[ 2 ];',
    'float riveDehors( const in vec3 q ) {',
    '  vec2 r = normalize( q.xz - uOeil.xz + 1e-4 ), g; float h = 0.04, s = 7.0, y;',
    '  for ( int i = 0; i < 7; i ++ ) {',
    '    g = q.xz + r * s; if ( qDehors( g ) > ' + (OURLET - 1).toFixed(1) + ' ) break;',
    '    y = qTerre( g ) + 25.0 * textureLod( uTeinte, qReflet( g ) * uRelU.w, 1.0 ).a - q.y; h = max( h, y / sqrt( y * y + s * s ) ); s *= 1.9;',
    '  }',
    '  vec4 a = max( vec4( r, - r ), 0.0 ), b = max( vec4( r.x + r.y, r.y - r.x, - r.x - r.y, r.x - r.y ) * 0.70711, 0.0 ); a *= a; a *= a; a *= a; b *= b; b *= b; b *= b;',
    '  return max( h, ( dot( a, uLoin[ 0 ] ) + dot( b, uLoin[ 1 ] ) ) / ( dot( a, vec4( 1.0 ) ) + dot( b, vec4( 1.0 ) ) ) );',
    '}',
    '#endif'
  ].join('\n');
  /*
   * L’eau au-delà du bord n’est pas une surface à part, mais une couleur du sol : celle que quad-effets.js donne au bord même à la rivière et au lac, sans quoi une ligne les couperait. y : la clarté de la photo ; d : la profondeur ;
   * lum : le soleil ; jo : ce que le relief et les bois en laissent passer ; l : la distance ; g : l’endroit ; h : jusqu’où les rives et leurs arbres montent dans le ciel, en face (un sinus, relevé aux sommets : riveDehors) ; de : la distance au bord ;
   * s : la pente des rides (ridesDehors, lues dans le bruit du sol, poussées par le vent comme celles du dedans) ; fu : la surface d’eau que couvre un point de l’image (e : son côté) : plus il en couvre, plus elles se fondent dans le flou du reflet.
   */
  var G_EAU_DEHORS = [
    '#ifdef Q_EAU', 'uniform mat2 uVent;',
    'vec2 ridesDehors( const in vec2 g, const in float e ) {',
    '  vec2 w = uVent * g, a = vec2( e, 0.0 ), s = textureGrad( uBruit, ( w - vec2( uTemps * 0.43, 0.0 ) ) * vec2( 0.095, 0.05 ), 0.095 * a, 0.095 * a.yx ).rg + textureGrad( uBruit, ( w.yx - vec2( 0.0, uTemps * 0.36 ) ) * vec2( 0.13, 0.24 ) + 0.37, 0.24 * a, 0.24 * a.yx ).gr - 1.0;',
    '  return ( s * vec2( 0.066, 0.050 ) ) * uVent;',
    '}',
    'vec3 eauDehors( const in float y, const in float d, const in vec3 V, const in vec3 lum, const in float jo, const in float l, const in vec2 g, const in float h, const in float de, const in vec2 s, const in float fu ) {',
    /* loin du bord la maille est large, et la profondeur, lue à ses sommets, trop faible près des rives : la photo, sombre où l’eau est profonde, la corrige */
    '  float lac = smoothstep( 1.0, 2.2, d ); lac = mix( lac, max( lac, 1.0 - smoothstep( 0.46, 0.60, y ) ), smoothstep( 0.0, 30.0, de ) );',
    '  vec3 N = normalize( vec3( - lac * s.x, 1.0, - lac * s.y ) ); float cv = max( - dot( N, V ), 0.012 ), F = lac * ( 0.02 + 0.98 * pow( 1.0 - cv, 3.7 ) / 1.83 ), va = 0.012 * ( 1.0 - 0.5 / ( 1.0 + fu ) ), flou = 0.032 + 1.2 * sqrt( va );',
    '  float br = 0.5 + 0.24 * sin( 0.153 * g.x + 0.071 * g.y + 2.1 * sin( 0.043 * g.y - 0.031 * g.x ) ) + 0.20 * sin( 0.113 * g.y - 0.187 * g.x + 1.3 * sin( 0.057 * g.x ) );',
    '  vec3 pa = qRvb( y, vec2( clamp( 0.29 * y - 0.225, - 0.11, 0.02 ), 0.068 - 0.071 * y ) + 0.50196 ); pa *= mix( vec3( 1.0 ), vec3( 0.62, 0.585, 0.52 ), smoothstep( 0.55, 1.45, pa.r + pa.g + pa.b ) );',
    '  vec3 E = lum * ( jo * max( uLumDir.y, 0.0 ) ) + qCiel( uCielE ) * ( 1.0 - 0.45 * min( h * 1.3, 1.0 ) ), R = reflect( V, N ), H = normalize( uLumDir - V ); R = normalize( vec3( R.x, abs( R.y ) + 0.05 * ( 1.0 - cv ), R.z ) ); H.y = max( H.y, 0.05 );',
    '  E *= mix( pow( clamp( qClarte( E ) * uReglage.w, 0.025, 1.0 ), - 0.33 ), 1.0, smoothstep( 250.0, 900.0, l ) );',
    '  vec2 dl = H.xz / H.y + lac * s; float eclat = min( ( 0.02 + 0.98 * pow( 1.0 - max( dot( H, uLumDir ), 0.0 ), 5.0 ) ) * exp( - dot( dl, dl ) / va ) / ( 12.566 * va * H.y * H.y * H.y * H.y * ( max( - V.y, 0.012 ) + 0.04 ) ), 60.0 );',
    '  float face = clamp( 0.5 - 0.5 * dot( V.xz, uLumDir.xz ) / max( length( V.xz ) * length( uLumDir.xz ), 1e-3 ), 0.0, 1.0 );',
    '  vec3 bois = vec3( 0.0159, 0.0229, 0.0095 ) * ( lum * ( 0.08 + 0.52 * face ) + uCielE * 0.55 ), rive = mix( vec3( 0.118, 0.110, 0.091 ) * ( lum * ( 0.16 + 0.50 * face ) + uCielE * 0.7 ), bois, smoothstep( 0.07, 0.60, R.y / h ) );',
    '  return qCourbe( pa ) * E * ( RECIPROCAL_PI * ( 0.80 + 0.36 * br ) * ( 1.0 - F ) ) + mix( rive, mCielDe( R ), smoothstep( h - flou, h + flou, R.y ) ) * F + lum * ( jo * eclat * lac );',
    '}',
    '#endif'
  ].join('\n');

  /* ---- sommets du sol ---- */
  function solV(g, f) { return [
    'uniform highp sampler2D uFenH;', 'uniform sampler2D uBruit;', 'uniform sampler2D uSolT;', 'uniform sampler2D uPays;',
    'uniform vec4 uFenR;',                                     // centre depuis le coin, rayons entre lesquels la fenêtre fine s’efface
    'uniform vec3 uSujet;',                                    // véhicule : x et z depuis le coin, y vrai
    '#ifdef Q_EAU', 'uniform highp isampler2D uEauN;', '#endif',      // la rivière, un point tous les quatre mètres (pas de 5 cm ; −32768 à sec)
    'uniform vec4 uCouv;',                                     // bois en relief : début et fin de la montée (m), part de leur hauteur
    'uniform mat4 uFixeM;', 'uniform mat4 uFineM;',            // de « point moins caméra » aux cartes d’ombres
    'attribute vec3 aCase;',                                   // coin et maille, en pas de 12,5 cm
    'varying vec3 vRel;', 'varying vec2 vP;', 'varying vec3 vN;', 'varying vec3 vT;', 'varying vec3 vC;', 'varying vec3 vJ;', 'varying vec3 vFixe;', 'varying vec3 vFine;', 'varying vec4 vTe;', 'varying vec4 vSo;', 'varying vec3 vBal;',
    '#ifdef Q_PAROI', 'varying float vMur;', '#endif',
    '#include <common>',
    g.uniformes, g.brume, g.ombreUniformes, g.ombre, G_JOUR_U, G_BORD, '#define relief qRelief',
    /* hauteur de l’eau au-dessus du point (m), −1 à sec : moyenne des nœuds mouillés, comme S.eau */
    '#ifdef Q_EAU',
    'float eauSur( const in vec3 q ) {',
    '  vec2 g = q.xz * 0.25, b = floor( g ), f = g - b; ivec2 n = ivec2( b );',
    '  vec4 e = vec4( texelFetch( uEauN, n, 0 ).r, texelFetch( uEauN, n + ivec2( 1, 0 ), 0 ).r, texelFetch( uEauN, n + ivec2( 0, 1 ), 0 ).r, texelFetch( uEauN, n + 1, 0 ).r );',
    '  vec4 w = vec4( ( 1.0 - f.x ) * ( 1.0 - f.y ), f.x * ( 1.0 - f.y ), ( 1.0 - f.x ) * f.y, f.x * f.y ) * step( vec4( - 32000.0 ), e ); float s = dot( w, vec4( 1.0 ) );',
    '  return s > 1e-4 ? dot( w, e ) / s * 0.05 - q.y : - 1.0;',
    '}',
    '#endif',
    f ? f.sommet : '',
    'float dansFenetre( const in vec2 g ) { return 1.0 - smoothstep( uFenR.z, uFenR.w, distance( g, uFenR.xy ) ); }',
    G_SOL_DEHORS, G_RIVE_DEHORS,
    'float hauteur( const in ivec2 p, const in int s ) {',
    '  vec2 g = vec2( p ) * 0.125;',
    '  if ( qDehors( g ) > 0.0 ) return qTerre( g );',
    '  float h;',
    '  if ( s >= 8 ) h = qNoeud( p >> 3 );',
    '  else {',
    '    float k = dansFenetre( g );',
    '    h = k < 1.0 ? relief( g ) : 0.0;',
    '    if ( k > 0.0 ) h = mix( h, texelFetch( uFenH, p & 511, 0 ).r, k );',
    '  }',
    '  return h;',
    '}',
    'void main() {',
    '  int s = int( aCase.z + 0.5 );',
    '  ivec2 p = ivec2( floor( aCase.xy + 0.5 ) ) + ivec2( position.xy + 0.5 ) * s;',
    '  float h = hauteur( p, s ), d = 0.0;',
    '  for ( int n = 0; n < ' + (NIVEAU_MAX + 1) + '; n ++ ) {',
    '    vec3 w = vec3( float( p.x ) * 0.125, h, float( p.y ) * 0.125 );',
    '    d = distance( w, uOeil );',
    '    float k = clamp( ( min( d, distance( w, uSujet ) ) / ( uCarre.w * float( s ) ) - 0.70 ) / 0.27, 0.0, 1.0 );',
    '    if ( s >= ' + (1 << NIVEAU_MAX) + ' ) break;',
    '    ivec2 o = ( p / s ) & 1;',
    '    if ( k < 1.0 ) {',
    /* au pas de 50 cm, les sommets pairs glissent aussi : le pas suivant ne lit plus la fenêtre fine, mais le relief ; sans cela, un petit mur se dresserait sur la limite */
    '      if ( k > 0.0 && ( s == 4 || o.x + o.y > 0 ) ) h = mix( h, 0.5 * ( hauteur( p - o * s, s * 2 ) + hauteur( p + o * s, s * 2 ) ), k );',
    '      break;',
    '    }',
    '    p -= o * s; s *= 2; h = hauteur( p, s );',
    '  }',
    '  vec3 q = vec3( float( p.x ) * 0.125, h, float( p.y ) * 0.125 );',
    /* pente du relief, à l’échelle de la maille */
    '  float e = max( 1.0, float( s ) * 0.125 );',
    '  float de = qDehors( q.xz ), eau = - 1.0; vec2 m = qReflet( q.xz ); vOu = vec4( 0.0 ); vAu = 0.0;',      // m : le point du carré dont celui-ci prend la photo, les bois et les matières (lui-même, dedans) ; un sommet du bord même sert aux deux côtés
    '  if ( de >= 0.0 ) {',
    '#ifdef Q_EAU',
    '    eau = eauSur( vec3( m.x, relief( m ), m.y ) );',
    '#endif',
    /* le fond monte au niveau de l’eau, dont il prend la couleur (eauDehors) */
    '    vN = penteDehors( q.xz, m, e, de, eau ); if ( vAu > 0.5 ) eau = - 1.0;',
    '#ifdef Q_EAU',
    '    if ( eau > 0.0 ) { h = q.y + qPart * eau; vAu = - riveDehors( vec3( q.x, h, q.z ) ); if ( de > 0.0 ) q.y = h; }',
    '#endif',
    '  }',
    '  if ( de <= 0.0 ) vN = vec3( qTerre( q.xz - vec2( e, 0.0 ) ) - qTerre( q.xz + vec2( e, 0.0 ) ), 2.0 * e, qTerre( q.xz - vec2( 0.0, e ) ) - qTerre( q.xz + vec2( 0.0, e ) ) );',
    /* de quel côté regarde une paroi, à sept mètres près : la falaise s’y pose d’un seul tenant, au lieu de changer de côté à chaque facette */
    '#ifdef Q_PAROI',
    '  vMur = 0.0; if ( d < 900.0 && dot( vN.xz, vN.xz ) > 0.4 * vN.y * vN.y ) { vec2 g = abs( vec2( relief( m - vec2( 7.0, 0.0 ) ) - relief( m + vec2( 7.0, 0.0 ) ), relief( m - vec2( 0.0, 7.0 ) ) - relief( m + vec2( 0.0, 7.0 ) ) ) ); vMur = ( g.x - g.y ) / ( g.x + g.y + 0.01 ); }',
    '#endif',
    '  vP = m; if ( vAu > 0.5 ) m += qAutre( q.xz );',
    /* au loin, les bois ont leur épaisseur */
    '  if ( d > uCouv.x && q.y > 0.0 ) q.y += textureLod( uTeinte, m * uRelU.w, clamp( log2( d / ( uCarre.w * 18.0 ) ), 0.0, 4.0 ) ).a * 31.875 * uCouv.z * smoothstep( uCouv.x, uCouv.y, d ) * ( 1.0 - smoothstep( ' + (OURLET * 0.75).toFixed(1) + ', ' + OURLET.toFixed(1) + ', de ) );',
    '  vRel = q - uOeil;',
    '  vec3 monde = vec3( q.x + uCarre.x, q.y + 2.0, q.z + uCarre.y );',
    '  vT = mTraverse( vRel, uOeil.y ); vC = mCielDe( normalize( vRel ) ) * ( 1.0 - vT );',
    '  vJ = vec3( mOmbreNuages( monde ) * mOmbreRelief( monde ), s <= 8 ? dansFenetre( q.xz ) : 0.0, textureLod( uBruit, m * 0.0037, 0.0 ).a );',
    /* ce dont le grain, 2,5 à 5 m, est plus gros que la maille : lu ici une fois, plutôt qu’à chaque point de l’écran */
    '  vec2 uv = m * uRelU.w; vTe = textureLod( uTeinte, uv, 0.0 ); vSo = textureLod( uSolT, uv, 0.0 ); vBal = vec3( textureLod( uBal, uv, 0.0 ).rg, - 1.0 );',
    '  if ( de >= 0.0 ) { jourDehors( q, de ); vBal.z = eau; }',
    /* au bout de l’ourlet, vTe ne porte plus la teinte de la photo, qui se lit là au point près, mais la couleur du pays d’après (teindre) */
    '  if ( de > ' + (OURLET * 0.65).toFixed(1) + ' ) vTe = textureLod( uPays, ( q.xz + ' + (OURLET + 16).toFixed(1) + ' ) / ( uCarre.z + ' + (2 * OURLET + 32).toFixed(1) + ' ), 0.0 );',
    '#ifdef Q_EAU',
    '  if ( d < 125.0 && de < 0.0 ) vBal.z = eauSur( q );',
    '#endif',
    '#ifdef Q_PHOTO',
    /* la raideur se lit à un mètre près, même où la maille est large : à cent mètres, un rocher reste une paroi */
    '  vec2 r0 = vN.xz / vN.y, r1 = vec2( 0.0 ); if ( e > 1.0 && d < 600.0 ) r1 = 0.5 * vec2( relief( m - vec2( 1.0, 0.0 ) ) - relief( m + vec2( 1.0, 0.0 ) ), relief( m - vec2( 0.0, 1.0 ) ) - relief( m + vec2( 0.0, 1.0 ) ) );',
    '  vPh = qPhoto( m, d, 1.0 - smoothstep( 0.45, 0.75, inversesqrt( 1.0 + max( dot( r0, r0 ), dot( r1, r1 ) ) ) ) );',
    '#endif',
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
  /* qDev : ce dont le dessin glisse, en mètres par mètre de relief, vers celui qui regarde ; nul par défaut (parois, roches, ponts) */
  /* Q_FINES : les matières de la haute finesse (matieres-hd.bin, § 3.4). uMatA : couleur (la carte graphique la rend en linéaire), hauteur ; uMatB : normale x, normale y, rugosité, creux ; uMatG[c].w : creux moyen */
  var G_MATIERE = [
    '#ifdef Q_FINES', '#define Q_HAUT a', '#else', '#define Q_HAUT g', '#endif',
    'vec2 qDev = vec2( 0.0 );',
    'void qMatiere( const in int n, const in vec2 u, const in vec2 dx, const in vec2 dy, const in float r, const in float loin, out QMatiere m ) {',
    '  vec4 P = uMatP[ n ]; vec2 g1 = dx * P.x, g2 = dy * P.x, v = u * P.x; float c = float( n );',
    /* un peu plus net que le filtre ne le ferait, jusqu’à onze mètres : mesuré, 0,7 rend le détail d’une image parfaite, et ne scintille pas plus qu’elle */
    '#ifdef Q_FINES',
    '  { float f = mix( 0.7, 1.0, clamp( loin, 0.0, 1.0 ) ); g1 *= f; g2 *= f; }',
    '#endif',
    /* des plaques décalées au hasard, cousues par la hauteur : le carreau de deux mètres ne se répète jamais à l’œil */
    '  float l = r * 9.0, i = floor( l ), k = l - i;',
    '  vec2 oa = fract( sin( vec2( 12.9, 78.2 ) * ( i + 1.0 ) ) * 43.7 ), ob = fract( sin( vec2( 12.9, 78.2 ) * ( i + 2.0 ) ) * 43.7 );',
    /* cailloux et lames ont une épaisseur : le regard descend dans leur relief en six pas, et s’arrête entre les deux derniers. Rien au milieu de la couture de deux plaques, ni sur un flanc raide, où le dessin se peignerait */
    '#if defined( Q_FINES ) && ! defined( Q_ECO )',
    '  float raide = 0.0; vec2 flanc = vec2( 0.0 ), f1 = g1 * 4.3, f2 = g2 * 4.3;',
    '#endif',
    '#ifndef Q_ECO',
    '  if ( P.y > 0.03 && uMatR[ n ].w > 0.5 && dot( qDev, qDev ) > 1e-4 ) {',
    '    float y = 1.0, f = - 0.3, g; vec2 w = qDev * ( P.x * min( P.y, 0.085 ) * min( 1.0, abs( k - 0.81 ) * 6.0 ) ), o = v + ( k > 0.81 ? ob : oa );',
    '    for ( int j = 0; j < 6; j ++ ) {',
    '      y -= 0.16667; g = textureGrad( uMatA, vec3( o + w * ( y - 0.5 ), c ), g1, g2 ).Q_HAUT - y;',
    '#ifdef Q_FINES',
    /* raide : de combien le relief monte quand le regard descend d’autant ; 1 à plat (et au sommet d’une pierre, touché dès le premier pas), 6 contre un mur. Une lecture de plus pose l’image juste sur la pierre : sans elle, son contour se découpe en marches */
    '      if ( g > 0.0 ) { raide = j == 0 ? 1.0 : ( g - f ) * 6.0; y += 0.16667 * g / ( g - f + 1e-4 ); y += clamp( ( textureGrad( uMatA, vec3( o + w * ( y - 0.5 ), c ), g1, g2 ).Q_HAUT - y ) / max( raide, 1.0 ), - 0.08, 0.08 ); break; } f = g;',
    '#else',
    '      if ( g > 0.0 ) { y += 0.16667 * g / ( g - f + 1e-4 ); break; } f = g;',
    '#endif',
    '    }',
    /* le flanc d’un bloc, vu de face : la photographie, prise d’en haut, n’en montre qu’une ligne, qui s’y étirerait en stries. Le dessin y glisse donc trois fois moins, un peu flou et pâli, et le grain fin s’y déroule dans la hauteur */
    '#ifdef Q_FINES',
    '    raide = smoothstep( 1.5, 4.0, raide ); g1 = mix( g1, vec2( 0.016 * P.x, 0.0 ), raide ); g2 = mix( g2, vec2( 0.0, 0.016 * P.x ), raide ); flanc = vec2( 0.83, 0.56 ) * ( ( y - 0.5 ) * raide * min( P.y, 0.085 ) * P.x ); w *= 1.0 - 0.65 * raide;',
    '#endif',
    '    v += w * ( y - 0.5 );',
    '  }',
    '#endif',
    '#ifndef Q_ECO',
    /* avant 0,72 et après 0,90, le calcul ci-dessous rend 0 ou 1 quelles que soient les hauteurs : une seule plaque se lit */
    '  if ( k > 0.90 ) { oa = ob; k = 0.0; }',
    '#endif',
    '  vec4 A = textureGrad( uMatA, vec3( v + oa, c ), g1, g2 );',
    '#ifndef Q_ECO',
    '  if ( k > 0.72 ) {',
    '    vec4 B = textureGrad( uMatA, vec3( v + ob, c ), g1, g2 );',
    '    k = smoothstep( 0.62, 1.0, k ); k = smoothstep( 0.36, 0.64, k + ( B.Q_HAUT - A.Q_HAUT ) * 0.55 * ( 1.0 - abs( 2.0 * k - 1.0 ) ) );',
    '    A = mix( A, B, k );',
    '  } else',
    '#endif',
    '    k = 0.0;',
    '  vec4 T = textureGrad( uMatB, vec3( v + ( k > 0.5 ? ob : oa ), c ), g1, g2 );',
    '#ifdef Q_FINES',
    '#ifndef Q_ECO',
    '  if ( k > 0.03 && k < 0.97 ) T = mix( T, textureGrad( uMatB, vec3( v + ( k > 0.5 ? oa : ob ), c ), g1, g2 ), min( k, 1.0 - k ) );',
    '#endif',
    '  vec2 q = ( T.rg * 2.0 - 1.0 ) * P.z; m.c = A.rgb / uMatG[ n ].rgb;',
    '#else',
    '  vec2 q = ( A.ba * 2.0 - 1.0 ) * P.z;',
    '#endif',
    '  m.s = vec2( - q.x, q.y ) / sqrt( max( 0.08, 1.0 - dot( q, q ) ) );',
    /* le même dessin, cinq fois plus grand et tourné : ce qu’il reste à voir à trente mètres ; de 1 à 2, le petit s’efface. Au ras du sol (−1 à 0), le même, quatre fois plus fin */
    '#ifndef Q_ECO',
    '  if ( loin < 0.0 ) {',
    '#ifdef Q_FINES',
    '    vec4 G = textureGrad( uMatB, vec3( ( v + flanc ) * 4.3 + 0.61, c ), f1, f2 );',
    '    q = ( G.rg * 2.0 - 1.0 ) * P.z; m.s -= vec2( - q.x, q.y ) * ( mix( 0.45, 0.80, raide ) * loin ); m.c = mix( m.c, vec3( 1.0 ), 0.3 * raide ) * ( 1.0 - ( G.a - uMatG[ n ].w ) * mix( 0.9, 1.5, raide ) * loin );',
    '#else',
    '    vec4 G = textureGrad( uMatA, vec3( v * 4.3 + 0.61, c ), g1 * 4.3, g2 * 4.3 );',
    '    q = ( G.ba * 2.0 - 1.0 ) * P.z; m.s -= vec2( - q.x, q.y ) * ( 0.45 * loin ); A.r -= ( G.r - uMatG[ n ].w ) * 0.55 * loin;',
    '#endif',
    '  } else if ( loin > 0.0 ) {',
    /* la pierre, elle, ne s’agrandit pas : cailloux et fissures cinq fois trop grands font une peau de crocodile */
    '    bool pierre = uMatR[ n ].w > 0.5; float petit = 1.0 - ( pierre ? 0.35 : 0.65 ) * clamp( loin - 1.0, 0.0, 1.0 ); m.s *= petit;',
    '#ifdef Q_FINES',
    '    m.c = mix( vec3( 1.0 ), m.c, petit );',
    '#else',
    '    A.r = mix( uMatG[ n ].w, A.r, petit );',
    '#endif',
    '    if ( ! pierre ) {',
    '    const mat2 R = mat2( 0.788, 0.616, -0.616, 0.788 ); const float e = 0.187;',
    '    vec4 G = textureGrad( uMatA, vec3( R * v * e + 0.37, c ), R * g1 * e, R * g2 * e );',
    '#ifdef Q_FINES',
    '    q = ( textureGrad( uMatB, vec3( R * v * e + 0.37, c ), R * g1 * e, R * g2 * e ).rg * 2.0 - 1.0 ) * P.z; m.c *= mix( 1.0, qClarte( G.rgb ) / qClarte( uMatG[ n ].rgb ), 0.70 * min( loin, 1.0 ) );',
    '#else',
    '    q = ( G.ba * 2.0 - 1.0 ) * P.z; A.r += ( G.r - uMatG[ n ].w ) * 0.70 * min( loin, 1.0 );',
    '#endif',
    '    m.s += ( vec2( - q.x, q.y ) * R ) * ( 0.55 * min( loin, 1.0 ) ); A.Q_HAUT = mix( A.Q_HAUT, G.Q_HAUT, 0.45 * min( loin, 1.0 ) );',
    '    }',
    '  }',
    '#endif',
    '#ifndef Q_FINES',
    '  m.c = qRvb( A.r, T.rg ) / uMatG[ n ].rgb;',
    '#endif',
    '  m.h = A.Q_HAUT; m.r = T.b; m.a = T.a;',
    '}'
  ].join('\n');

  /* ---- les pistes : une ligne brisée, lue en chaque point ---- */
  /*
   * uPisG : tous les quatre mètres, le numéro (plus un) du tronçon de piste le plus proche, puis celui d’une autre piste s’il y en a une à portée ; 0 : rien à moins de deux mètres du bord.
   * uPis  : un tronçon par point. r, v : x et z du départ (19 bits, demi-centimètres depuis le coin du carré), vecteur jusqu’à l’arrivée (10 bits), puis « a un précédent », « a un suivant », et
   *         l’importance (0 sentier, 1 chemin de terre, 2 empierré, 3 goudron) ; b, a : demi-largeurs (9 bits, deux centimètres), teinte (3 × 8 bits, racine carrée), couche de matière, abscisse (18 bits, quatre centimètres)
   *         La seconde moitié de la table, même place : l’humeur de la piste aux deux bouts du même tronçon (« humeur », dans travauxPistes).
   * QPiste : d écart au bord (m, négatif sur la piste), e écart à l’axe (signé), s abscisse, l demi-largeur, n travers, t teinte, c couche, i importance, a écart au bord de l’autre piste
   *          k le numéro du tronçon, u où l’on en est sur lui (0..1)
   */
  var G_PISTES = [
    'uniform highp usampler2D uPis;', 'uniform highp usampler2D uPisG;',
    'struct QPiste { float d; float e; float s; float l; vec2 n; vec3 t; int c; int i; float a; int k; float u; };',
    'void qTroncon( const in int k0, const in vec2 p, inout QPiste P ) {',
    '  int k = k0, sens = 0; uvec4 K; vec2 u, r; float t, l;',
    '  for ( int i = 0; i < 4; i ++ ) {',
    '    K = texelFetch( uPis, ivec2( k & 511, k >> 9 ), 0 );',
    '    u = ( vec2( float( ( K.x >> 19 ) & 1023u ), float( ( K.y >> 19 ) & 1023u ) ) - 512.0 ) * 0.005; r = p - vec2( float( K.x & 524287u ), float( K.y & 524287u ) ) * 0.005;',
    '    l = dot( u, u ); t = dot( r, u ) / l;',
    '    if ( t < 0.0 && sens <= 0 && ( K.x & 536870912u ) != 0u ) { sens = - 1; k --; }',
    '    else if ( t > 1.0 && sens >= 0 && ( K.x & 1073741824u ) != 0u ) { sens = 1; k ++; }',
    '    else break;',
    '  }',
    '  l = sqrt( l ); t = clamp( t, 0.0, 1.0 ); r -= u * t; float d = length( r );',
    '  P.e = u.x * r.y < u.y * r.x ? - d : d; P.n = d > 0.02 ? r / d : vec2( - u.y, u.x ) / l;',
    '  P.l = mix( float( K.z & 511u ), float( ( K.z >> 9 ) & 511u ), t ) * 0.02; P.d = d - P.l; P.s = float( ( ( K.z >> 18 ) << 4 ) | ( K.w >> 28 ) ) * 0.04 + t * l;',
    '  P.t = vec3( float( K.w & 255u ), float( ( K.w >> 8 ) & 255u ), float( ( K.w >> 16 ) & 255u ) ) / 255.0; P.t *= P.t; P.c = int( ( K.w >> 24 ) & 15u ); P.i = int( ( K.y >> 29 ) & 3u ); P.k = k; P.u = t;',
    '}',
    'vec4 qQuatre( const in uint a, const in uint b, const in float u ) { const uvec4 d = uvec4( 0u, 4u, 8u, 12u ); return mix( vec4( ( uvec4( a ) >> d ) & 15u ), vec4( ( uvec4( b ) >> d ) & 15u ), u ) * 0.0666667; }',
    'float qBande( const in float x ) { return 1.0 - smoothstep( 0.45, 1.35, abs( x ) ); }',
    'void qPiste( const in vec2 p, out QPiste A ) {',
    '  A.d = A.e = A.a = 99.0; A.s = 0.0; A.l = 1.0; A.n = vec2( 1.0, 0.0 ); A.t = vec3( 0.0 ); A.c = A.i = - 1; A.k = 0; A.u = 0.0;',
    '  uvec2 g = texelFetch( uPisG, clamp( ivec2( p * 0.25 ), ivec2( 0 ), textureSize( uPisG, 0 ) - 1 ), 0 ).rg;',
    '  if ( g.r == 0u ) return;',
    '  qTroncon( int( g.r ) - 1, p, A );',
    /* à un croisement, la plus importante passe ; à égalité, celle dont on est le plus près du milieu */
    '  if ( g.g != 0u ) {',
    '    QPiste B = A; qTroncon( int( g.g ) - 1, p, B );',
    '    if ( A.d < 0.0 && B.d < 0.0 ? B.i > A.i || ( B.i == A.i && B.d < A.d ) : B.d < A.d ) { B.a = A.d; A = B; } else A.a = B.d;',
    '  }',
    '}'
  ].join('\n');

  /* ---- les mares de boue ---- */
  /*
   * uMare  : centre depuis le coin du carré, cosinus et sinus du cap ; uMareD : pas (m), cases en travers et en long, première rangée dans uPis ; uMareE : où passe l’axe de la piste, abscisse de la mare sur elle, demi-longueur, portée au carré
   * QMare  : k la mare (−1 : aucune), d écart au bord de la boue (m, négatif dedans), n vers où il croît, e hauteur d’eau (m), f sa pente, c creux du relevé
   */
  var G_MARES = [
    '#ifdef Q_MARES',
    'uniform vec4 uMare[ Q_MARES ]; uniform vec4 uMareD[ Q_MARES ]; uniform vec4 uMareE[ Q_MARES ];',
    'struct QMare { int k; float d; vec2 n; float e; vec2 f; float c; };',
    'vec4 qCases( const in uint a ) { return vec4( ( uvec4( a ) >> uvec4( 0u, 8u, 16u, 24u ) ) & 255u ); }',
    'void qMare( const in vec2 p, out QMare M ) {',
    '  M.k = - 1; M.d = 99.0; M.n = M.f = vec2( 0.0 ); M.e = - 1.0; M.c = 0.5;',
    '  for ( int k = 0; k < Q_MARES; k ++ ) {',
    '    vec2 o = p - uMare[ k ].xy, c = uMare[ k ].zw; if ( dot( o, o ) > uMareE[ k ].w ) continue;',
    '    vec4 D = uMareD[ k ]; vec2 g = vec2( dot( o, c ), dot( o, vec2( - c.y, c.x ) ) ) / D.x + 0.5 * D.yz, b = clamp( g, vec2( 0.0 ), D.yz - 0.001 ), i = floor( b ), f = b - i; g -= b; float l = length( g ) * D.x;',
    '    int n = int( i.y * D.y + i.x + 0.5 ); uvec4 T = texelFetch( uPis, ivec2( n & 511, int( D.w ) + ( n >> 9 ) ), 0 ); vec4 a = qCases( T.x ) * 0.0156863 - 2.0, w = vec4( ( 1.0 - f.x ) * ( 1.0 - f.y ), f.x * ( 1.0 - f.y ), ( 1.0 - f.x ) * f.y, f.x * f.y );',
    '    float d = dot( a, w ) + l; if ( d > M.d ) continue; M.k = k; M.d = d; vec2 h = vec2( mix( a.y - a.x, a.w - a.z, f.y ), mix( a.z - a.x, a.w - a.y, f.x ) ) / D.x + g * 1e3; h /= max( length( h ), 1e-3 ); M.n = vec2( h.x * c.x - h.y * c.y, h.x * c.y + h.y * c.x );',
    '    a = qCases( T.y ) * 0.000941176 - 0.12; M.e = dot( a, w ) - l; h = vec2( mix( a.y - a.x, a.w - a.z, f.y ), mix( a.z - a.x, a.w - a.y, f.x ) ) / D.x; M.f = vec2( h.x * c.x - h.y * c.y, h.x * c.y + h.y * c.x ); M.c = dot( qCases( T.z ), w ) * 0.00392157;',
    '  }',
    '}',
    /* ce que les roues ont emporté : deux bandes de boue collée, où l’on devine les crampons, qui s’usent en s’éloignant ; x : écart à l’axe, s : abscisse, l : mètres après le bord ; k : le bruit fin */
    'float qSortie( const in float x, const in float s, const in float l, const in vec4 br, const in vec4 k, const in float flou ) {',
    '  float o = 0.0; for ( int i = 0; i < 2; i ++ ) {',
    '    float z = i == 0 ? 1.0 : - 1.0, y = x - z * ( 0.07 + 0.34 * ( br.w - 0.5 ) ), v = abs( abs( y ) - 0.52 ); if ( v > 0.30 ) continue;',
    '    float c = abs( fract( s * 6.3 + z * abs( abs( y ) - 0.52 ) * 3.2 + 0.5 * k.x ) - 0.5 ), m = mix( smoothstep( 0.10, 0.30, c + 0.30 * ( k.z - 0.5 ) ), 0.65, flou ), f = ( i == 0 ? 1.05 : 0.70 ) - l * ( i == 0 ? 0.080 : 0.115 );',
    '    o = max( o, ( 1.0 - smoothstep( 0.09, 0.16, v + ( k.z - 0.5 ) * 0.12 ) ) * mix( 1.0, m, smoothstep( 0.5, 3.0, l ) ) * smoothstep( - 0.05, 0.30, f + 0.9 * ( br.x - 0.5 ) + 0.5 * ( k.y - 0.5 ) ) );',
    '  }',
    '  return o;',
    '}',
    '#endif'
  ].join('\n');

  /* ---- couleur du sol ---- */
  function solF(g, f) { return [
    '#include <common>',
    g.uniformes, g.brume,
    'uniform vec4 uCarre;', 'uniform vec4 uRelU;', 'uniform vec4 uBalD;', 'uniform vec4 uFixeR;', 'uniform vec4 uCouv;', 'uniform vec3 uOeil;',
    'uniform highp sampler2D uTeinte;', 'uniform highp sampler2D uPhoto;', 'uniform sampler2D uBruit;', 'uniform mediump sampler2DArray uSemis;',
    'uniform highp usampler2D uNat;', 'uniform highp sampler2D uFenN;', 'uniform highp sampler2D uFenL;',
    'uniform vec3 uLumDir;', 'uniform vec3 uLumCoul;', 'uniform vec3 uCielE;', 'uniform vec3 uSolE;', 'uniform float uPluie;', 'uniform float uTemps;', 'uniform float uModele;',
    'uniform vec4 uReglage;',                                  // distance des matières, humidité du jour, compression de l’œil, 1 / lumière du plein jour (voir qOeil)
    /* la machine du joueur, puis les cinq autres les plus proches (on roule à six au plus) : centre depuis le coin ; 0 rien, 1 une vraie ombre, puis jusqu’à 2 la part de l’ombre calculée ; cosinus et sinus du cap, demi-largeur, demi-longueur */
    'uniform vec4 uCorps[ 6 ];', 'uniform vec4 uCorpsD[ 6 ];', 'uniform vec4 uCorpsP[ 6 ];',
    'varying vec3 vRel;', 'varying vec2 vP;', 'varying vec3 vN;', 'varying vec3 vT;', 'varying vec3 vC;', 'varying vec3 vJ;', 'varying vec3 vFixe;', 'varying vec3 vFine;', 'varying vec4 vTe;', 'varying vec4 vSo;', 'varying vec3 vBal;',
    '#ifdef Q_PAROI', 'varying float vMur;', '#endif',
    'varying vec4 vOu; varying float vAu;', G_AUTRE,
    G_OMBRES_U, G_PHARES_U, G_MATIERE_U, G_COULEUR, G_OMBRES, G_PHARES, G_OEIL, G_MATIERE, G_PISTES, G_MARES, f ? f.sol : '',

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
    '  float z = 0.0; if ( n.x != a && n.x != b ) z = s.x; if ( n.y != a && n.y != b ) z = max( z, s.y ); if ( n.z != a && n.z != b ) z = max( z, s.z ); if ( n.w != a && n.w != b ) z = max( z, s.w );',
    '  t = ( q - z ) / ( m + q - 2.0 * z + 1e-5 );',      // la troisième se retranche : quand elle prend la place de la seconde, leur part vaut zéro
    '}',
    /* la grille au mètre range quatre nœuds par point, un carré de deux sur deux : les quatre coins d’une case se lisent en une, deux ou quatre fois */
    '#ifdef Q_FIN',
    'uint qCoins( const in ivec2 i ) {',
    '  ivec2 A = i >> 1, o = i & 1; uint k = texelFetch( uNat, A, 0 ).r; if ( o.x + o.y == 0 ) return k;',
    '  if ( o.y == 0 ) return ( ( k >> 4 ) & 0x0F0Fu ) | ( ( texelFetch( uNat, A + ivec2( 1, 0 ), 0 ).r & 0x0F0Fu ) << 4 );',
    '  if ( o.x == 0 ) return ( k >> 8 ) | ( ( texelFetch( uNat, A + ivec2( 0, 1 ), 0 ).r & 0xFFu ) << 8 );',
    '  return ( k >> 12 ) | ( ( texelFetch( uNat, A + ivec2( 1, 0 ), 0 ).r >> 4 ) & 0xF0u ) | ( ( texelFetch( uNat, A + ivec2( 0, 1 ), 0 ).r << 4 ) & 0xF00u ) | ( ( texelFetch( uNat, A + 1, 0 ).r & 15u ) << 12 );',
    '}',
    '#endif',
    /* quatre cases de la fenêtre fine, deux matières chacune : la somme par matière, puis les deux qui comptent ; k : les paires, s : la part de la seconde, w : le poids des cases */
    'void quatre( const in ivec4 k, const in vec4 s, const in vec4 w, out int a, out int b, out float t ) {',
    '  ivec4 A = k & 15, B = k >> 4; vec4 v = w * s, u = w - v; a = A.x; b = B.x; t = v.x + v.y + v.z + v.w;',
    '  if ( any( notEqual( k, k.xxxx ) ) ) {',
    '    float m = dot( u, vec4( equal( A, ivec4( a ) ) ) ) + dot( v, vec4( equal( B, ivec4( a ) ) ) ), q = 0.0, z = 0.0; b = a;',
    '    for ( int i = 1; i < 8; i ++ ) {',
    '      int n = i < 4 ? A[ i ] : B[ i - 4 ]; if ( n == a || n == b ) continue; float r = dot( u, vec4( equal( A, ivec4( n ) ) ) ) + dot( v, vec4( equal( B, ivec4( n ) ) ) );',
    '      if ( r > m ) { z = q; q = m; b = a; m = r; a = n; } else if ( r > q ) { z = q; q = r; b = n; } else if ( r > z ) z = r;',
    '    }',
    '    t = ( q - z ) / ( m + q - 2.0 * z + 1e-5 );',
    '  } else if ( t > 0.5 ) { a = B.x; b = A.x; t = 1.0 - t; }',
    '  if ( a == b ) t = 0.0;',
    '}',

    /* le semis : cimes (couche 0) ou pierres et touffes (couche 1), par plaques décalées au hasard */
    'vec4 qSemis( const in float c, const in float e, const in vec2 p, const in vec2 dx, const in vec2 dy, const in float r ) {',
    '  float l = r * 9.0, i = floor( l ), k = l - i; vec2 q = p * e;',
    '  vec4 A = textureGrad( uSemis, vec3( q + fract( sin( vec2( 12.9, 78.2 ) * ( i + 1.0 ) ) * 43.7 ), c ), dx * e, dy * e );',
    '  if ( k > 0.72 ) { vec4 B = textureGrad( uSemis, vec3( q + fract( sin( vec2( 12.9, 78.2 ) * ( i + 2.0 ) ) * 43.7 ), c ), dx * e, dy * e ); A = mix( A, B, smoothstep( 0.4, 0.6, ( k - 0.72 ) * 3.571 + ( B.b - A.b ) * 0.6 * ( 1.0 - k ) * 3.571 ) ); }',
    '  return A;',
    '}',

    '#ifndef Q_ECO',
    'uniform highp isampler2D uRel; uniform vec4 uLigne[ 32 ]; uniform float uVoile;',      // la ligne de crête, 128 directions ; part du ciel que les nuages couvrent
    /* entre ses quatre nœuds : au plus proche, un talus se reflétait dans les flaques par carrés d’un mètre */
    'float qNd( const in ivec2 n ) { return float( texelFetch( uRel, clamp( n, ivec2( 0 ), ivec2( int( uRelU.z ) ) ), 0 ).r ); }',
    'float qSolM( const in vec2 g ) { vec2 c = floor( g ), f = g - c; ivec2 n = ivec2( c ); return mix( mix( qNd( n ), qNd( n + ivec2( 1, 0 ) ), f.x ), mix( qNd( n + ivec2( 0, 1 ) ), qNd( n + ivec2( 1, 1 ) ), f.x ), f.y ) * uRelU.x + uRelU.y; }',
    /* au-dessus de la crête, le ciel et ses nuages ; au-dessous, la pente d’en face ; et ce qui se dresse à moins de cinquante mètres, talus et bois */
    'vec3 qMiroir( const in vec3 R, const in vec3 p, const in float lisse, const in bool net ) {',
    '  float a = ( atan( R.x, - R.z ) * 0.15915494 + 1.0 ) * 128.0, f = fract( a ), e = R.y / max( 0.001, length( R.xz ) ), s = 3.0; int i = int( a ) & 127, j = ( i + 1 ) & 127;',
    '  float t = mix( uLigne[ i >> 2 ][ i & 3 ], uLigne[ j >> 2 ][ j & 3 ], f ) + 0.012, c = smoothstep( t - 0.015 - lisse, t + 0.045 + lisse, e );',
    '  if ( net ) for ( int k = 0; k < 4; k ++ ) { vec2 g = p.xz + R.xz * s; float h = textureLod( uTeinte, g * uRelU.w, 1.0 ).a * 27.0; c = min( c, 1.0 - smoothstep( - 0.5, 0.5 + 0.25 * h, qSolM( g ) + h - p.y - R.y * s ) ); s *= 2.6; }',
    '  vec3 n = normalize( vec3( - R.x, 0.9, - R.z ) ), k = vec3( 0.060, 0.064, 0.040 ) * ( uLumCoul * max( 0.0, dot( n, uLumDir ) ) * 0.7 + mix( uSolE, uCielE, 0.75 ) ) * RECIPROCAL_PI;',
    '  return mix( k * qOeil( k * 14.0, 60.0 ), mix( mCielDe( R ), uLumCoul * 0.10 + uCielE * 0.16, uVoile ), c );',
    '}',
    /* les gouttes : un rond qui s’ouvre dans chaque case, à son heure (le même dessin que sur la rivière) */
    'vec2 qRonds( const in vec2 p, const in float t ) {',
    '  vec2 c = floor( p ), f = p - c - 0.5; c = mod( c, 97.0 ); vec3 h = fract( sin( vec3( dot( c, vec2( 127.1, 311.7 ) ), dot( c, vec2( 269.5, 183.3 ) ), dot( c, vec2( 419.2, 371.9 ) ) ) ) * 437.5453 );',
    '  float a = fract( t * ( 0.9 + 0.5 * h.z ) + h.x ); f += ( h.yz - 0.5 ) * 0.4; float l = length( f ) + 1e-4, x = ( l - a * 0.42 ) * 24.0;',
    '  return f / l * sin( x * 2.2 ) * exp( - x * x * 0.5 ) * ( 1.0 - a ) * ( 1.0 - a ) * ( 1.0 - smoothstep( 0.36, 0.48, l ) );',
    '}',
    '#endif',

    /* la matière à plat (0), contre une paroi qui regarde l’est ou l’ouest (1), le nord ou le sud (2) ; et ce que ses pentes font à la normale */
    'void qPose( const in int m, const in vec2 p, const in float y, const in vec2 dx, const in vec2 dy, const in vec2 dh, out vec2 u, out vec2 ux, out vec2 uy ) {',
    '  if ( m == 0 ) { u = p; ux = dx; uy = dy; } else if ( m == 1 ) { u = vec2( p.y, - y ); ux = vec2( dx.y, - dh.x ); uy = vec2( dy.y, - dh.y ); } else { u = vec2( p.x, - y ); ux = vec2( dx.x, - dh.x ); uy = vec2( dy.x, - dh.y ); }',
    '}',
    'vec3 qPente( const in int m, const in vec2 s, const in float y ) { return m == 0 ? vec3( - s.x * y, 0.0, - s.y * y ) : m == 1 ? vec3( 0.0, s.y, - s.x ) : vec3( - s.x, s.y, 0.0 ); }',
    /* d’un écart au centre de la machine à son propre repère : à droite, puis en arrière */
    /*
     * Les machines. Sous chacune, le ciel manque. Et là où la carte d’ombres ne la couvre pas (partout, en économie ; loin du joueur, ailleurs), sa silhouette se calcule. Chaque morceau est une forme
     * debout, au contour arrondi : on cherche, entre son pied et son haut, la hauteur qui cache le mieux le soleil. Le soir, l’ombre s’étire donc sans se défaire.
     * a : le point du sol, dans le repère de la machine ; b : le chemin du soleil par mètre de haut ; t : demi-largeur et demi-longueur.
     */
    'vec2 qRepere( const in vec2 d, const in vec4 D ) { return vec2( d.x * D.x + d.y * D.y, d.y * D.x - d.x * D.y ); }',
    'vec2 qDebout( const in vec2 a, const in vec2 b, const in vec2 c, const in float pied, const in float haut ) {',
    '  vec2 u = a / c, v = b / c; return u + v * clamp( - dot( u, v ) / max( dot( v, v ), 0.01 ), pied, haut );',
    '}',
    'float qPlein( vec2 w ) { w *= w; return 1.0 - smoothstep( 0.62, 1.25, dot( w, w ) ); }',
    'float qSilhouette( const in vec2 a, const in vec2 b, const in vec2 t ) {',
    '  float bb = max( dot( b, b ), 0.01 ), y = clamp( - dot( a, b ) / bb, 0.0, 1.76 ), om; vec2 w = a + b * y, r = vec2( 0.15, 0.30 ), v = b / r;',
    '  if ( dot( w, w ) > t.y * t.y * 1.6 ) return 0.0;',
    /* plus d’un mètre quarante de large : c’est un buggy, plus haut sur roues, avec son toit et ses arceaux */
    '  float large = step( 0.72, t.x ), ro = 0.31 + 0.07 * large;',
    /* la caisse, large aux ailes et serrée à la selle ; le châssis ; le guidon et les bras */
    '  w = qDebout( a, b, t, 0.46, 0.80 + 0.18 * large ); w.x /= mix( 0.52, 0.96, smoothstep( 0.20, 0.50, abs( w.y ) ) );',
    '  om = max( qPlein( w ), max( qPlein( qDebout( a, b, vec2( 0.24, 0.72 ), 0.28, 0.52 ) ), qPlein( qDebout( a + vec2( 0.0, 0.30 ), b, vec2( 0.42, 0.17 ), 0.86, 1.02 ) ) ) );',
    /* les quatre roues : des disques debout */
    '  for ( int k = 0; k < 4; k ++ ) {',
    '    vec2 q = a - vec2( k < 2 ? - 0.86 : 0.86, ( k & 1 ) == 0 ? - 0.64 : 0.64 ) * t; y = clamp( - dot( q / r, v ) / max( dot( v, v ), 0.01 ), 0.02, ro * 1.87 );',
    '    om = max( om, qPlein( ( q + b * y ) / vec2( 0.15, sqrt( max( ro * ro - ( y - ro ) * ( y - ro ), 0.006 ) ) ) ) );',
    '  }',
    /* le pilote, d’un seul tenant du siège au casque : penché vers l’avant, large aux épaules, serré au cou */
    '  w = a - vec2( 0.0, 0.12 ); y = clamp( - dot( w, b ) / bb, 0.62, 1.55 );',
    '  w = ( a + b * y - vec2( 0.0, 0.40 - 0.25 * y ) ) / ( mix( 0.27, 0.10, smoothstep( 1.24, 1.38, y ) ) + 0.055 * smoothstep( 1.36, 1.48, y ) );',
    '  om = max( om, 1.0 - smoothstep( 0.66, 1.30, dot( w, w ) ) );',
    '  return large > 0.5 ? max( om, qPlein( qDebout( a - vec2( 0.0, 0.25 ), b, vec2( 0.60, 0.74 ), 0.90, 1.76 ) ) ) : om;',
    '}',
    /* A : l’assiette de la machine (voir assiette) ; sous chaque pneu, une ombre courte et sombre, qui s’efface dès que la roue se lève ; clair : ce qui reste du soleil */
    'void qMachine( const in vec4 C, const in vec4 D, const in vec4 A, const in vec2 p, const in float y, const in vec3 L, inout float ouvert, inout float clair ) {',
    '  vec2 d = p - C.xz; float dd = dot( d, d ), hc = C.y - y; if ( C.w < 0.5 || dd > 81.0 ) return; float hw = max( 0.0, hc + dot( A.xy, d ) );',
    '  d = qRepere( d, D );',
    '  if ( dd < 9.0 ) { vec2 l = abs( d ) - D.zw * 0.72; ouvert *= 1.0 - 0.72 * ( 1.0 - smoothstep( -0.30, 0.62, length( max( l, 0.0 ) ) + min( max( l.x, l.y ), 0.0 ) ) ) / ( 1.0 + 1.6 * hc * max( hc, 0.0 ) ); float e = length( max( abs( abs( d ) - mix( vec2( 0.79, 0.64 ), vec2( 0.83, 0.74 ), step( 0.72, D.z ) ) * D.zw ) - vec2( 0.09, 0.10 ), 0.0 ) ); ouvert *= 1.0 - 0.85 * A.z * exp( - e * 4.0 ) / ( 1.0 + 30.0 * hw * hw ); }',
    '  if ( C.w > 1.0 && clair > 0.0 ) { vec2 b = qRepere( L.xz, D ) / max( L.y, 0.20 ); clair *= 1.0 - ( C.w - 1.0 ) * qSilhouette( d + b * max( hc, -0.8 ), b, D.zw ); }',
    '}',
    G_EAU_DEHORS,
    '#ifdef Q_PAROI', '#define Q_LOIN 0.80', '#else', '#define Q_LOIN 0.38', '#endif',
    'void main() {',
    '  float dist = length( vRel ); vec3 V = vRel / dist, L = uLumDir, Ng = normalize( vN );',
    /* les dérivées se prennent ici, hors de toute branche : dans une branche, elles sont indéfinies */
    '  vec2 p = vP, uv = p * uRelU.w, dx = dFdx( p ), dy = dFdy( p ), gx = dx * uRelU.w, gy = dy * uRelU.w, dh = vec2( dFdx( vRel.y ), dFdy( vRel.y ) ); vec3 fa = cross( dFdx( vRel ), dFdy( vRel ) );',
    /* au-delà du bord, p est le point reflété ; pv, la vraie place ; pli : −1 sur l’axe où le dessin est retourné */
    '  vec2 pv = vRel.xz + uOeil.xz, pli = 1.0 - 2.0 * step( 0.05, abs( p - pv ) );',
    /*
     * l’autre reflet (voir lits) : au lieu de suivre les facettes de la maille, sa limite ondule comme une rive, de trois mètres au plus (on, en mètres ; ga : ce que vAu change par mètre). fu, la surface de sol que couvre un
     * point de l’image : les ondes trop fines pour lui s’éteignent, sinon elles sèmeraient au loin des points blancs et noirs
     */
    '  float ax = dFdx( vAu ), ay = dFdy( vAu );',
    '  if ( vAu > 0.1 ) {',
    '    float ga = length( vec2( ax * dy.y - ay * dx.y, ay * dx.x - ax * dy.x ) ) / max( abs( dx.x * dy.y - dx.y * dy.x ), 1e-6 ), fu = max( dot( dx, dx ), dot( dy, dy ) ); vec2 w = pv + 1.6 * vec2( sin( pv.y * 0.31 ), sin( pv.x * 0.27 + 1.0 ) );',
    '    float on = 3.2 * ( 1.0 - smoothstep( 2.0, 9.0, fu ) ) * sin( w.x * 0.47 + 0.9 ) * sin( w.y * 0.43 ) + 1.2 * ( 1.0 - smoothstep( 0.4, 1.6, fu ) ) * sin( w.x * 1.13 + 0.7 * w.y ) * sin( w.y * 1.21 - 0.6 * w.x );',
    '    on += 0.4 * ( 1.0 - smoothstep( 0.04, 0.16, fu ) ) * sin( pv.x * 3.9 + 1.7 * pv.y ) * sin( pv.y * 4.1 - pv.x ); if ( vAu + on * min( ga, 0.2 ) > 0.5 ) { p += qAutre( pv ); uv = p * uRelU.w; }',
    '  }',
    /* sur une paroi, la photo, prise d’en haut, ne donne que des coulures : la matière y reste jusque plus loin */
    '#ifdef Q_PHOTO',
    '  float raide = vPhP, pres = 1.0 - smoothstep( uReglage.x * 0.4, uReglage.x, dist * ( 1.0 - Q_LOIN * raide ) ), kL = smoothstep( 44.0, 64.0, dist );',
    '#else',
    '  float pres = 1.0 - smoothstep( uReglage.x * 0.4, uReglage.x, dist ), kL = smoothstep( 44.0, 64.0, dist );',
    '#endif',
    '  vec4 te = vTe, br = vec4( 0.5 );',
    '#ifdef Q_PHOTO',
    '  if ( dist > 90.0 ) te = textureGrad( uTeinte, uv, gx, gy );',                  /* jusque-là, les couleurs viennent de la photo fine : la teinte de base, lue aux sommets, suffit */
    '#else',
    '  if ( dist > 56.0 ) te = textureGrad( uTeinte, uv, gx, gy );',
    '#endif',
    '  if ( pres > 0.0 ) br = textureGrad( uBruit, p * ' + (1 / PAS_BRUIT).toFixed(6) + ', dx * ' + (1 / PAS_BRUIT).toFixed(6) + ', dy * ' + (1 / PAS_BRUIT).toFixed(6) + ' );',
    /*
     * La haute finesse (quad-photo.js). La photo à 20, 40 puis 80 cm porte le vrai détail ; « reste » : ce qu’elle laisse à la photo de base, et au semis de pierres et de touffes qui en tient lieu. De près, ses points se
     * lisent un peu de guingois : ses taches prennent des contours de cailloux. Hors de la fenêtre fine, le relief à 50 cm donne sa pente (rf.xy) et ses creux (rf.z) ; une dalle claire dépasse de la terre sombre : la
     * clarté, lue une seconde fois vers le soleil, fait une petite pente. ecart : plus clair (au-dessus de 0) ou plus sombre que la moyenne du lieu.
     */
    '  float reste = 1.0, net = 0.0, ecart = 0.0; vec3 fine = vec3( 0.0 ), rf = vec3( 0.0 );',
    '#ifdef Q_PHOTO',
    '  { vec2 q = p + ( br.xy - 0.5 ) * ( 0.34 * ( 1.0 - smoothstep( 30.0, 90.0, dist ) ) ); fine = qPhotoFine( q, dx, dy, reste ); net = 1.0 - reste;',
    '    if ( vJ.y < 0.99 ) {',
    '      if ( vPh.w > 0.004 ) rf = qReliefFin( p, dx, dy ) * vPh.w;',
    '      if ( net > 0.0 && dist < 60.0 ) rf.xy -= normalize( L.xz + 1e-4 ) * ( qPhotoPente( q, L.xz, dx, dy ) * ( 1.0 - smoothstep( 40.0, 60.0, dist ) ) );',
    '      rf *= 1.0 - vJ.y; rf.xy *= Ng.y * pli;',                                       /* un écart de pente penche une paroi bien moins que du plat */
    '    } }',
    '#endif',
    /* à mi-distance, la photo est trop floue et les matières trop fines : pierres, touffes et cimes, semées entre les deux */
    '  vec4 s = vec4( 0.5 ); vec2 c = vec2( 0.0 ); float ks = 0.0; bool haut = false;',
    '  if ( dist > 16.0 && dist < 1500.0 ) {',
    '    float ha = te.a * 31.875, kb = smoothstep( 1.0, 3.0, ha ) * smoothstep( uCouv.x, uCouv.y, dist ); haut = kb > 0.35;',
    '    ks = smoothstep( 16.0, 60.0, dist ) * ( 1.0 - smoothstep( 800.0, 1500.0, dist ) ) * ( haut ? 1.0 : 1.0 - 0.25 * net );',
    '    s = qSemis( haut ? 0.0 : 1.0, haut && ha < 4.0 ? ' + (1.9 / PAS_SEMIS).toFixed(6) + ' : ' + (1 / PAS_SEMIS).toFixed(6) + ', p, dx, dy, vJ.z ); c = s.xy * 2.0 - 1.0;',
    '  }',
    /* un léger tremblé ôte à la photo agrandie ses losanges ; plus loin, elle se lit de guingois sur les pierres et les touffes : ses taches prennent leurs contours */
    '  vec2 ph = vec2( 0.0 ); if ( reste > 0.004 || kL > 0.0 || vOu.x > 0.0 ) ph = textureGrad( uPhoto, uv + ( ( br.xy - 0.5 ) * ( pres * 1.6 ) + c * ( 3.2 * ks * kL ) ) * uRelU.w, gx, gy ).rg;',
    '  c *= pli;',
    '  vec3 base = qRvb( ph.r, te.rg ) * reste, al = qCourbe( fine + base ), N = normalize( Ng + vec3( rf.x, 0.0, rf.y ) );',
    '#ifdef Q_PHOTO',
    /* au loin, les taches trop vives se calment, et plus encore au ras du sol, où ce qui pousse les cache */
    '  base = qCourbe( base + vPhM ); {',
    '    float u = qClarte( al ), v = qClarte( base ), e = ( u - v ) / ( u + v + 0.01 ), f = e * mix( 0.65, 1.0, smoothstep( 0.01, 0.07, - dot( V, Ng ) ) ) / ( 1.0 + 1.2 * abs( e ) );',
    '    ecart = net * e; al *= mix( 1.0, ( 1.0 + f ) * ( 1.0 - e ) / ( ( 1.0 - f ) * ( 1.0 + e ) ), net );',
    '  }',
    '#else',
    '  base = al;',
    '#endif',
    '  float ouvert = te.b, bois = smoothstep( 1.5, 5.0, te.a * 31.875 ), rug = 0.94, mouille = 0.0, flaque = 0.0, sousEau = smoothstep( 0.0, 0.025, vBal.z ), micro = 1.0, creux = 1.0, grains = 0.8, cime = 1.0, pr = 0.0;',
    '  ouvert *= clamp( 1.0 + 1.3 * rf.z, 0.45, 1.12 );',

    /* la boue d’une mare : même contour de près et de loin, dentelé par le bruit ; vase : on est dedans ; hb, cb : le grain de sa matière ; cr : creusée (+) ou soulevée (−) par les roues ; nfl : la pente fine, avant le grain ; sali : ce qu’elles ont emporté dehors ; film : ce qui luit ; rive : le fil de l’eau, vu de près */
    '  float film = 0.0, bourbe = 0.0, eclat = 1.0, rive = 0.0; bool vase = false;',
    '#ifdef Q_MARES',
    '  QMare M; qMare( p, M ); vec4 bf = vec4( 0.5 ); if ( M.k >= 0 && dist < 70.0 ) bf = textureGrad( uBruit, p * 0.21 + 0.37, dx * 0.21, dy * 0.21 );',
    '  float db = M.d + ( br.z - 0.5 ) * 0.52 + ( bf.x - 0.5 ) * 0.30 + ( bf.z - 0.5 ) * 0.12, hb = 0.5, cr = 0.0, nfl = 1.0, sali = 0.0, tra = 0.0; vec3 cb = vec3( 1.0 ); vase = M.k >= 0 && db < 0.0;',
    '#endif',
    '  if ( pres > 0.0 ) {',
    /* ---- quelle matière : la fenêtre fine tout près, la carte (au mètre, ou à deux mètres) ailleurs, le passage déchiqueté par un bruit ---- */
    '    int a, b, mur = 0; float t = 0.0, large = 0.22; vec2 fl = vec2( 1.0, 0.5 ), eau = vec2( 0.0 ); QPiste P; qPiste( p, P );',
    '    vec4 fil = vec4( 0.5 ); float ba = 0.0, dos = 0.0, gros = 0.0, vert = 0.0, bx = 0.16, mord = 0.0, mare = 0.0, nue = 0.0, poli = 0.0, kt = 0.0, ea = 1.0, eb = 1.0, de = P.d - 0.16; vec2 pt = vec2( 0.0 ); int plante = Q_HERBE;',
    '#ifdef Q_MARES',
    '    if ( M.k >= 0 && ! vase ) {',
    '      vec4 E = uMareE[ M.k ]; float x = P.e - E.x, l = max( M.d, 0.0 );',
    '      if ( P.d < 1.5 && abs( P.s - E.y ) < 20.0 ) { sali = qSortie( x, P.s, l, br, bf, smoothstep( 0.03, 0.10, length( dx ) + length( dy ) ) ) * pres; tra = ( 1.0 - smoothstep( 0.80, 1.35, abs( x ) + 0.8 * ( br.y - 0.5 ) ) ) * smoothstep( 0.0, 0.40, 1.15 - 0.090 * l + 0.9 * ( br.x - 0.5 ) + 0.35 * ( bf.x - 0.5 ) ) * pres; x = 1.0 - smoothstep( 9.0, 13.5, l ); sali *= x; tra *= x; }',      /* tout a séché avant la portée de la mare : au-delà, qMare n’en dit plus rien, et le bord se verrait */
    '    }',
    '    if ( vase ) { ecart = 0.0; P.d = 99.0; P.c = - 1; }',
    '#endif',
    '    if ( P.d < 0.9 && P.c != Q_GOUDRON && dist < 95.0 ) {',
    '      vec2 lo = vec2( P.n.y, - P.n.x ), dn = vec2( dot( P.n, dx ), dot( P.n, dy ) ), e1 = vec2( 0.012, 0.105 ); fil = textureGrad( uBruit, vec2( P.s, P.e ) * e1, vec2( dot( lo, dx ), dn.x ) * e1, vec2( dot( lo, dy ), dn.y ) * e1 );',
    '      vec4 h0 = vec4( 0.5 ), h1 = vec4( 0.4, 0.5, 0.3, 0.3 ), h2 = vec4( 0.0, 0.0, 0.5, 0.3 ); vec3 h3 = vec3( 0.5 ); kt = 1.0 - smoothstep( 65.0, 95.0, dist );',
    '#ifndef Q_ECO',
    '      uvec4 K = texelFetch( uPis, ivec2( P.k & 511, ( P.k >> 9 ) + Q_HUMEUR ), 0 );',
    '      h0 = qQuatre( K.x, K.z, P.u ); h1 = qQuatre( K.x >> 16, K.z >> 16, P.u ); h2 = qQuatre( K.y, K.w, P.u ); h3 = mix( vec3( ( K.y >> 16 ) & 63u, ( K.y >> 22 ) & 63u, K.y >> 28 ), vec3( ( K.w >> 16 ) & 63u, ( K.w >> 22 ) & 63u, K.w >> 28 ), P.u ) * vec3( 0.015873, 0.015873, 0.066667 );',
    '#endif',
    '      float cote = P.e < 0.0 ? - 1.0 : 1.0, flou = smoothstep( 0.35, 1.10, abs( dn.x ) + abs( dn.y ) ), ec = P.e - 0.34 * ( h0.z - 0.5 ) * ( P.l < 1.6 ? P.l - 0.6 : 1.0 ) + ( br.z - 0.5 ) * 0.08, ae = abs( ec ), vi = h1.y * 2.0 - 1.0, la = P.i == 0 ? 0.95 * P.l : P.i == 1 ? 0.34 : 0.30, x1 = P.i == 0 ? ae / la : ( ae - 0.76 ) / la, x2 = 9.0, w2 = 0.0, fz = ( fil.z - 0.5 ) * 0.7 + ( br.y - 0.5 ) * 0.5;',
    '      if ( P.i == 1 ) { x2 = ( abs( ec + ( vi < 0.0 ? - 0.38 : 0.38 ) ) - 0.76 ) * 3.33; w2 = 0.6 * smoothstep( 0.22, 0.60, abs( vi ) ); }',
    '      else if ( P.i == 2 ) { x2 = ( abs( P.e - ( h3.x - 0.5 ) * 2.0 * ( P.l - 1.1 ) ) - 0.74 ) * 3.57; w2 = clamp( ( P.l - 2.1 ) * 1.25, 0.0, 0.8 ); }',
    /* les bords : ceux de la physique (17 m), mordus de trente à cinquante centimètres sur trois à dix mètres, puis émiettés ; amont : le talus est de ce côté */
    '      float amont = ( h2.z - 0.5 ) * cote; bx = 0.16 + 0.34 * ( ( P.e < 0.0 ? h0.x : h0.y ) - 0.5 ); mord = clamp( min( 0.5, 0.42 * P.l ) * ( 0.7 + 0.6 * h0.w ) * 1.7 * ( fil.x - 0.5 ) + 0.60 * ( br.x - 0.5 ), - 0.6, 0.35 );',
    '      de = min( mix( de, P.d - bx - mord, kt ), P.a - 0.16 ) + 1.2 * ( 1.0 - smoothstep( 0.15, 0.50, P.l ) ); float dans = 1.0 - smoothstep( - 0.40, 0.05, de ), bou = P.i == 0 ? 0.0 : 1.0 - smoothstep( 0.05, 0.40, abs( de + 0.12 ) );',
    '      ba = mix( max( max( qBande( x1 + fz ), w2 * qBande( x2 + fz ) ), clamp( P.l - 1.6, 0.0, 0.7 ) * smoothstep( 0.52, 0.78, fil.z ) * ( 1.0 - smoothstep( 12.0, 35.0, dist ) ) ), 0.3, flou ) * dans * smoothstep( 0.0, 0.6, P.a - P.d ); dos = P.i == 0 ? 0.0 : ( 1.0 - flou ) * ( 1.0 - smoothstep( 0.20, 0.50, ae ) );',
    '      float xr = ( P.e - ( h3.y * 2.0 - 1.0 ) * 0.70 * P.l + ( br.y - 0.5 ) * 0.15 ) * 4.2, ri = h2.x * ( 1.0 - smoothstep( 0.35, 1.2, abs( xr ) ) ) * dans;',
    /* gros : ce que les roues ont chassé, au milieu, sur les épaules, dans le bourrelet surtout en aval et au-dehors des virages ; vert : l’herbe du milieu et des bords, ou la terre descendue du talus */
    '      gros = max( ( 1.0 - ba ) * max( dans * smoothstep( 0.10, 0.70, 0.5 * fil.w + 0.5 * br.y + 0.6 * ( h3.z - 0.5 ) ) * 0.85, bou * smoothstep( 0.20, 0.70, br.y + 0.7 * h3.z - 0.35 - 0.9 * amont - 0.35 * cote * vi ) ), ri );',
    '      vert = max( dos * ( 1.0 - ri ) * smoothstep( - 0.12, 0.20, h1.x - 0.6 * br.x - 0.4 * fil.y ), smoothstep( - 0.60, 0.10, de ) * smoothstep( 0.35, 0.75, 0.6 * br.x + 0.4 * fil.z + 0.6 * abs( amont ) ) );',
    '      if ( P.c != Q_TERRE && de > - 1.0 && amont + 0.3 * ( br.w - 0.5 ) > 0.10 ) plante = Q_TERRE;',
    '      mare = ba * smoothstep( 0.50, 0.78, 0.30 * fil.y + 0.40 * br.x + 0.45 * h2.w ) * ( 1.0 - smoothstep( 0.03, 0.10, abs( dot( Ng.xz, lo ) ) ) ) * smoothstep( 0.30, 0.56, uReglage.y ); nue = 0.25 * h2.y * dans; poli = ba * ( 0.75 + 0.5 * smoothstep( 0.15, 0.6, abs( vi ) ) );',
    '#ifndef Q_ECO',
    /* au-delà de la fenêtre fine, le relief de la piste ne se voit plus dans le maillage : la pente de ses creux et de son bourrelet, à leur vraie profondeur, reste dans la lumière */
    '      float pe = abs( x1 ) < 1.0 ? ( ec < 0.0 ? - 0.68 : 0.68 ) * ( ec < 0.0 ? h1.z : h1.w ) * x1 * ( 1.0 - x1 * x1 ) / la : 0.0; if ( abs( xr ) < 1.0 ) pe += h2.x * 1.34 * xr * ( 1.0 - xr * xr );',
    '      float xb = ( P.d - bx + 0.04 ) * 2.38; pt = P.n * ( cote * pe - ( P.i > 0 && abs( xb ) < 1.0 ? 0.47 * xb * ( 1.0 - xb * xb ) : 0.0 ) ) * ( ( 1.0 - vJ.y ) * ( 1.0 - flou ) * kt );',
    '#endif',
    '    }',
    '    if ( vJ.y > 0.0 ) {',
    '      vec2 w = ( p * 8.0 + 0.5 ) / 512.0; vec4 fn = textureLod( uFenN, w, 0.0 );',
    '      vec2 n = ( fn.xy * 255.0 - 128.0 ) / 127.0;',
    '      N = normalize( mix( N, vec3( n.x, sqrt( max( 0.02, 1.0 - dot( n, n ) ) ), n.y ), vJ.y ) ); eau = fn.zw * vJ.y;',
    '    }',
    '    bool fin = vJ.y > br.z * 0.90 + 0.05;',
    '    if ( vJ.y > 0.0 ) {',
    /* les cases font douze centimètres : lues un peu de guingois, elles ont des contours de gravillons */
    '      vec2 g = p * 8.0 + ( br.xy - 0.5 ) * 0.9; vec4 lu = textureLod( uFenL, ( g + 0.5 ) / 512.0, 0.0 ), pv = texelFetch( uFenL, ivec2( floor( g + 0.5 ) ) & 511, 0 ); fl = mix( fl, lu.rg, vJ.y );',
    /* neuf fois sur dix, les quatre cases ont la même paire, et la lecture filtrée suffit ; sinon, on les lit une à une */
    '      if ( fin && abs( lu.b - pv.b ) < 0.0004 ) { int k = int( pv.b * 255.0 + 0.5 ); a = k & 15; b = k >> 4; t = lu.a; if ( t > 0.5 ) { k = a; a = b; b = k; t = 1.0 - t; } if ( a == b ) t = 0.0; }',
    '      else if ( fin ) {',
    '        vec2 i = floor( g ), f = g - i; ivec2 q = ivec2( i ) & 511, r = ( q + 1 ) & 511; vec4 A = texelFetch( uFenL, q, 0 ), B = texelFetch( uFenL, ivec2( r.x, q.y ), 0 ), C = texelFetch( uFenL, ivec2( q.x, r.y ), 0 ), D = texelFetch( uFenL, r, 0 );',
    '        quatre( ivec4( vec4( A.b, B.b, C.b, D.b ) * 255.0 + 0.5 ), vec4( A.a, B.a, C.a, D.a ), vec4( ( 1.0 - f.x ) * ( 1.0 - f.y ), f.x * ( 1.0 - f.y ), ( 1.0 - f.x ) * f.y, f.x * f.y ), a, b, t );',
    '      }',
    '    }',
    '    if ( ! fin ) {',
    /* la grille est au mètre, ou à deux sans relief à 50 cm : gauchie d’autant, elle ne montre ni marches ni losanges, et ses contours prennent le grain de ceux de la fenêtre fine */
    '      large = 0.50; vec2 ga = ( br.xy - 0.5 ) * 0.86 + ( br.wz - 0.5 ) * vec2( 0.46, -0.40 );',
    '#ifdef Q_FIN',
    '      vec2 q = clamp( p + ga, vec2( 0.0 ), uCarre.zz ), i = floor( q ), f = q - i; deux( qCoins( ivec2( i ) ), f * f * ( 3.0 - 2.0 * f ), a, b, t );',
    '#else',
    '      vec2 q = clamp( p * 0.5 + ga, vec2( 0.0 ), uCarre.zz * 0.5 ), i = floor( q ), f = q - i; deux( texelFetch( uNat, ivec2( i ), 0 ).r, f * f * ( 3.0 - 2.0 * f ), a, b, t );',
    '#endif',
    '    }',
    /* le bord de la piste se lit sur son tracé, le même de près et de loin : dans la fenêtre fine, le tracé ne déplace que des sols meubles, la roche et les pierres restent où la physique les a mises ; ce que la piste ne couvre plus se lit un demi-mètre au-dehors */
    '    if ( P.d < 0.9 && P.c != Q_GOUDRON ) {',
    '      float ff = abs( dot( P.n, dx ) ) + abs( dot( P.n, dy ) ), h = smoothstep( - 0.30 - ff, 0.30 + ff, de - ( br.z - 0.5 ) * 0.40 - ( br.y - 0.5 ) * 0.30 ), fuit = smoothstep( 0.55, 0.90, P.d + 0.4 * br.y ); h = max( h, fuit ); vert *= 1.0 - fuit; bool mien = ! fin;',
    '      if ( fin && max( uMatR[ a ].y, uMatR[ b ].y * step( 0.02, t ) ) < 0.5 && ( P.d - bx > - 0.25 || a == P.c && h > 0.0 ) ) {',
    '        mien = true; if ( a == P.c && h > 0.0 ) { ivec2 q = ivec2( floor( ( p + P.n * max( 0.0, bx + 0.55 - P.d ) ) * 8.0 + ( br.xy - 0.5 ) * 0.9 + 0.5 ) ) & 511; vec4 v = texelFetch( uFenL, q, 0 ); int k = int( v.b * 255.0 + 0.5 ); a = k & 15; b = k >> 4; t = v.a; if ( t > 0.5 ) { a = b; b = k & 15; t = 1.0 - t; } if ( uMatR[ a ].y > 0.5 ) { a = P.c; mien = false; t = 0.0; } }',
    '        if ( a == b || uMatR[ b ].y > 0.5 ) { t = 0.0; b = a; }',
    '      }',
    '      if ( mien && h < 1.0 ) {',
    '        float s = ( a == P.c ? t : b == P.c ? 1.0 - t : 1.0 ) * h; int o = a == P.c ? b : a; if ( s < 0.5 ) { b = o; a = P.c; t = s; if ( ! fin && br.x > 1.0 - nue ) { b = a; a = Q_ROCHE; t = 0.5 - 0.5 * smoothstep( 0.0, 0.04, br.x - 1.0 + nue ); } } else { a = o; b = P.c; t = 1.0 - s; } large = 0.22;',
    '      }',
    '    }',
    '    if ( kt > 0.0 ) {',
    /* le fond des creux que donne la physique (ornières, nids-de-poule, rigoles) garde la poussière et les fines ; les pierres n’y tiennent pas */
    '      float fc = vJ.y * smoothstep( 0.12, 0.42, fl.y * 2.0 - 1.0 ) * ( 1.0 - smoothstep( - 0.3, 0.0, P.d ) ); poli = max( poli, 0.8 * fc ); gros *= 1.0 - fc;',
    '      if ( ( a == P.c || de > 0.0 && gros > vert && uMatR[ a ].y < 0.5 ) && t < 0.40 ) {',
    '#ifdef Q_ECO',
    '        gros = 0.0;',
    '#endif',
    '        float k = 0.5 * ( vert - gros ) * kt, w = smoothstep( - 0.20, 0.20, 0.75 * gros * ( 1.0 - smoothstep( 20.0, 55.0, dist ) ) - 0.12 - br.z ), te0 = max( t, 0.22 );',
    '        if ( k > 0.0 ) { if ( k > te0 ) { b = plante; t = k; large = 0.22; } }',
    '        else if ( w > 0.5 && a == P.c ) { ea = 1.8; if ( 1.0 - w > te0 ) { b = a; t = 1.0 - w; large = 0.22; } }',
    '        else if ( w > te0 ) { b = Q_DOS; eb = 1.8; t = min( w, 0.5 ); large = 0.22; }',
    '      }',
    '    }',
    /* le goudron a un bord : cassé, mordu par endroits, mais tranché, puis un demi-mètre d’accotement ; près des roues, la fenêtre fine dit s’il est bien là */
    '    float bord = P.d + ( br.z - 0.5 ) * 0.09 + ( br.y - 0.5 ) * 0.07 + 0.26 * smoothstep( 0.80, 0.98, br.x ) * smoothstep( 0.35, 0.75, br.z );',
    '    if ( P.c == Q_GOUDRON && bord < 0.95 && ( ! fin || a == Q_GOUDRON || b == Q_GOUDRON || a == Q_GRAVIER || b == Q_GRAVIER ) ) {',
    '      float ff = max( 0.045, 0.8 * ( abs( dot( P.n, dx ) ) + abs( dot( P.n, dy ) ) ) ), h = clamp( 0.5 + 0.5 * bord / ff, 0.0, 1.0 );',
    '      if ( h < 1.0 ) { if ( h < 0.5 ) { a = Q_GOUDRON; b = Q_GRAVIER; t = h; } else { a = Q_GRAVIER; b = Q_GOUDRON; t = 1.0 - h; } }',
    '      else if ( ! fin ) { h = smoothstep( 0.30, 0.85, bord + ( br.y - 0.5 ) * 0.30 ); if ( h < 0.5 ) { b = a; a = Q_GRAVIER; t = h; } else { b = Q_GRAVIER; t = 1.0 - h; } large = 0.22; }',
    '    }',
    '    a = min( a, Q_COUCHES - 1 ); b = min( b, Q_COUCHES - 1 );',
    '#ifdef Q_MARES',
    '    if ( vase ) { a = b = Q_BOUE; t = 0.0; }',
    '#endif',
    /* la roche qui affleure dans une piste : les graviers en couvrent les creux, la poussière le reste */
    '    if ( P.d < 0.0 && P.c != Q_GOUDRON && a != P.c && uMatR[ a ].y > 0.5 ) { if ( b != P.c ) { b = P.c; t = 0.0; } t = max( t, ( 0.41 + 0.24 * ( br.w - 0.5 ) ) * ( 1.0 - smoothstep( - 0.25, 0.0, P.d ) ) ); }',
    /* deux sols meubles se mêlent largement, sans dents ; contre la roche ou le bitume, le bord reste net */
    '    large *= 1.0 - max( uMatR[ a ].y, uMatR[ b ].y );',
    /* la photo fine place les matières, au point près : une tache claire dans l’herbe ou la terre est une pierre qui affleure ; une tache sombre sur la roche, un creux de terre et de brins */
    '#ifdef Q_PHOTO',
    /* d’en haut, un talus n’est qu’une ombre ou un éclat : de près, il garde sa matière. Le chemin de la photo est plus large que celui du jeu, ou passe à un mètre de lui : on ne montre pas les deux */
    '    ecart *= mix( smoothstep( 0.72, 0.92, Ng.y ), 1.0, smoothstep( 40.0, 90.0, dist ) );',
    '    if ( P.d < 3.4 ) ecart *= ecart > 0.0 ? 0.5 - 0.5 * smoothstep( - 0.6, 0.2, P.d ) + smoothstep( 1.4, 3.4, P.d ) : mix( 0.5, 1.0, smoothstep( - 0.6, 0.6, P.d ) );',
    '    float posee = 0.0; if ( dist < 90.0 && P.d > 0.15 && a != Q_GOUDRON && b != Q_GOUDRON ) {',
    '      float e = ecart * ( 1.0 - smoothstep( 50.0, 90.0, dist ) ) + ( br.z - 0.5 ) * 0.05, k = smoothstep( 0.065, 0.16, abs( e ) ) * 0.80; bool pa = uMatR[ a ].w > 0.5, pb = uMatR[ b ].w > 0.5;',
    /* un buisson, dans la photo, n’est qu’une tache sombre au bord lisse : sur des cailloux, l’herbe y avait l’air d’un tapis découpé. Son bord s’effrange donc par touffes, et les cailloux percent entre les brins */
    '      if ( pa && e < 0.0 ) { e = min( e + ( br.z - 0.5 ) * 0.20 + ( br.x - 0.5 ) * 0.08, 0.0 ); k = smoothstep( 0.045, 0.24, - e ) * 0.66; }',
    /* une tache sombre sur les galets ou le sable d’une grève les fonce, sans y creuser un trou de terre. En deçà d’un quart, la seconde matière ne se verrait pas ; au-delà de 0,7, elle couvre tout, et elle seule se lit : on ne paie les deux que sur leur contour */
    '      if ( pa != e > 0.0 && k > 0.25 && a != Q_GALETS && a != Q_SABLE ) { if ( pb == pa && k > t ) { b = pa ? ( br.w > 0.5 ? Q_HERBE : Q_TERRE ) : Q_ROCHE; pb = ! pa; t = 0.0; } if ( pb != pa ) { posee = t = max( t, k ); large = pa ? 0.0 : - 0.10; if ( t > 0.7 ) { a = b; t = 0.0; } } }',
    '    }',
    '#endif',
    /* rien de meuble ne tient à soixante degrés : dessous, c’est la roche qui se voit */
    '    float ro = 1.0 - smoothstep( 0.50, 0.68, Ng.y + ( br.x - 0.5 ) * 0.20 + ( br.z - 0.5 ) * 0.08 );',
    '    if ( ro > 0.02 && P.d > 0.2 && a != Q_GOUDRON && uMatR[ a ].y < 0.5 ) { if ( ro > 0.5 ) { b = a; a = Q_ROCHE; t = 1.0 - ro; } else if ( t < ro ) { b = Q_ROCHE; t = ro; } }',
    /* ---- sol ou paroi : la matière se pose à plat, ou contre le mur ---- */
    /* au sommet et au pied d’un talus, les facettes de la maille sont plus raides que la pente lue au point : posée à plat, la matière s’y étirerait en stries. C’est la plus raide des deux qui choisit la pose */
    '    vec2 u, ux, uy; fa *= sign( fa.y ) / max( length( fa ), 1e-12 );',
    '    float nf = N.y, pl = min( nf, fa.y ) + ( br.z - 0.5 ) * 0.16 - 0.72, co = abs( N.x + fa.x ) - abs( N.z + fa.z ) + ( br.y - 0.5 ) * 0.12, kb = 0.0; int autre = 0;',
    '    mur = pl > 0.0 ? 0 : co > 0.0 ? 1 : 2; qPose( mur, p, vRel.y + uOeil.y, dx, dy, dh, u, ux, uy );',
    /* aux environs du seuil, on lit aussi l’autre pose : le dessin passe de l’une à l’autre au lieu de casser net */
    '#ifndef Q_ECO',
    '    if ( dist < 24.0 ) { kb = 0.5 - abs( pl ) * 4.2; if ( pl > 0.0 ) autre = co > 0.0 ? 1 : 2; else if ( 0.5 - abs( co ) * 6.0 > kb ) { kb = 0.5 - abs( co ) * 6.0; autre = 3 - mur; } }',
    '#endif',
    '    float loin = smoothstep( 11.0, 30.0, dist ) + smoothstep( 30.0, 130.0, dist ) - ( 1.0 - smoothstep( 1.4, 4.5, dist ) ), ep = 0.12 + 0.30 * smoothstep( 15.0, 60.0, dist ) + large;',
    /* de près, une bande tassée n’a pas de grain ; et sur la piste, au grain si fin, les plaques de matière se touchent sans fondu : une à trois lectures de moins */
    '    if ( loin < 0.0 && poli * kt > 0.35 + 0.30 * br.z ) loin = 0.0;',
    '    if ( dist < 22.0 && P.d < 0.0 && kt > 0.0 && a == P.c ) br.w = mix( ( floor( br.w * 9.0 + 0.7 * ( br.z - 0.5 ) ) + 0.3 ) / 9.0, br.w, smoothstep( 10.0, 22.0, dist ) );',
    '#ifndef Q_ECO',
    /* le regard ne descend dans les cailloux que s’il plonge assez : au ras du sol, six pas étireraient la pierre comme du marbre fondu */
    /* haute finesse : le chemin se mesure le long du sol, pas à l’horizontale ; sans quoi, face à une pente, il est moitié trop long. Et vu de biais, un peu plus court : ses blocs s’étirent moins */
    '    if ( mur == 0 && dist < 11.0 ) { float ra = - dot( vRel, Ng ) / dist;',
    '#ifdef Q_FINES',
    '      qDev = - ( vRel.xz / dist + Ng.xz * ra ) * min( 1.0, max( ra, 0.34 ) / 0.45 )',
    '#else',
    '      qDev = - vRel.xz / dist',
    '#endif',
    '        * ( ( 1.0 - smoothstep( 7.0, 11.0, dist ) ) * smoothstep( 0.02, 0.14, pl ) * smoothstep( 0.16, 0.42, ra ) / max( ra, 0.34 ) ); }',
    '#endif',
    '    if ( ea > 1.0 ) { a = Q_DOS; u *= ea; ux *= ea; uy *= ea; qDev = vec2( 0.0 ); }',        /* les pierres d’une piste : celles du pierrier ou de la grève, presque deux fois plus petites, à la teinte de la piste, et par nappes : une matière à lire, pas deux */
    '    QMatiere m; qMatiere( a, u, ux, uy, br.w, loin, m ); vec3 pn = qPente( mur, m.s, N.y );',
    '    if ( ea > 1.0 ) { a = P.c; u /= ea; ux /= ea; uy /= ea; }',
    '    if ( kb > 0.02 ) {',
    '      vec2 dev = qDev; qDev = vec2( 0.0 );',
    '      vec2 v, vx, vy; qPose( autre, p, vRel.y + uOeil.y, dx, dy, dh, v, vx, vy ); QMatiere m2; qMatiere( a, v, vx, vy, br.w, max( loin, 0.0 ), m2 ); qDev = dev;',
    '      float k = smoothstep( - 0.28, 0.28, kb - 0.5 + ( m2.h - m.h ) * 0.6 * min( 1.0, 4.0 * kb ) );',
    '      pn = mix( pn, qPente( autre, m2.s, N.y ), k ); m.c = mix( m.c, m2.c, k ); m.r = mix( m.r, m2.r, k ); m.a = mix( m.a, m2.a, k ); m.h = mix( m.h, m2.h, k );',
    '    }',
    '    vec4 moy = uMatM[ a ]; float bu = uMatP[ a ].w, foi = uMatR[ a ].x, kv = 1.0 - smoothstep( 0.2, 0.9, P.d ), kg = a == Q_GOUDRON ? 1.0 : 0.0, gg = a == Q_GALETS ? 1.0 : 0.0, mi = uMatR[ a ].w;',
    '    ro = a == Q_ROCHE ? 1.0 : 0.0;',
    '    if ( a == P.c ) { moy.rgb = mix( moy.rgb, P.t, kv ); foi *= 1.0 - kv; } else if ( P.c != Q_GOUDRON ) moy.rgb = mix( moy.rgb, P.t, 0.42 * kv * uMatR[ a ].y );',
    '    if ( eb > 1.0 ) { u *= eb; ux *= eb; uy *= eb; qDev = vec2( 0.0 ); }',
    '#ifdef Q_ECO',
    '    if ( t > 0.20 ) {',
    '#else',
    '    if ( t > 0.12 + 0.08 * step( dist, 14.0 ) ) {',                          /* tout près, les bords sont nets : une matière à moins d’un cinquième ne s’y voit pas */
    '#endif',
    '      qDev *= smoothstep( 0.2, 0.45, t );',                                  /* une matière à peine présente ne se creuse pas : six à douze lectures de moins */
    '      QMatiere m2; qMatiere( b, u, ux, uy, br.w, loin, m2 ); float ka = a == P.c ? 0.0 : 0.60 * kv * uMatR[ a ].y, kc = b == P.c ? 0.0 : 0.60 * kv * uMatR[ b ].y;',
    '      m.a = mix( m.a, 1.0, ka ); m.c = mix( m.c, vec3( 1.0 ), 0.5 * ka ); m2.a = mix( m2.a, 1.0, kc ); m2.c = mix( m2.c, vec3( 1.0 ), 0.5 * kc );',
    /* l’herbe et la litière s’éclaircissent en approchant de la roche, brin à brin : pas de tache découpée */
    '      float mo = min( mi, uMatR[ b ].w ), eq = ep + 0.20 * ( 1.0 - mo ), k = smoothstep( - eq, eq, 2.0 * t - 1.0 + ( m2.h - m.h ) * 1.1 * smoothstep( 0.10, 0.36, t ) ), dur = abs( uMatR[ a ].y - uMatR[ b ].y );',
    '      float kd = mix( k, smoothstep( 0.05, 0.95, t ), 0.55 * ( 1.0 - dur ) ), fb = uMatR[ b ].x; vec4 mb = uMatM[ b ]; if ( b == P.c ) { mb.rgb = mix( mb.rgb, P.t, kv ); fb *= 1.0 - kv; } else if ( P.c != Q_GOUDRON ) mb.rgb = mix( mb.rgb, P.t, 0.42 * kv * uMatR[ b ].y );',
    '      moy = mix( moy, mb, kd ); bu = mix( bu, uMatP[ b ].w, k ); foi = mix( foi, fb, kd ); kg = mix( kg, b == Q_GOUDRON ? 1.0 : 0.0, k ); gg = mix( gg, b == Q_GALETS ? 1.0 : 0.0, k ); ro = mix( ro, b == Q_ROCHE ? 1.0 : 0.0, k );',
    '      m.c = mix( m.c, m2.c, k ); pn = mix( pn, qPente( mur, m2.s, N.y ), k ); m.r = mix( m.r, m2.r, k ); m.a = mix( m.a, m2.a, k ) * ( 1.0 - ( 1.6 - 1.4 * kv ) * ( 0.35 + 0.65 * mo ) * dur * k * ( 1.0 - k ) ); m.h = mix( m.h, m2.h, k ); mi = mix( mi, uMatR[ b ].w, k );',
    '    }',
    /*
     * ---- une paroi de roche ---- : de vraies falaises, photographiées sur sept à huit mètres de large, y mettent leurs bancs, leurs cassures et leurs coulures ; le carreau de deux mètres n’y garde que son grain.
     * Au-delà de quarante mètres, les mêmes, trois fois plus grandes : la maille y est trop large pour montrer les bancs. La photo aérienne, qui n’a vu la paroi que par la tranche, n’y dit presque plus rien.
     */
    '    pr = ro * ( 1.0 - smoothstep( 0.48, 0.76, Ng.y + ( br.x - 0.5 ) * 0.16 ) ) * ( 1.0 - smoothstep( 0.80, 0.96, fa.y ) );',        /* la pente lissée, pas celle des facettes : le bord ne se découpe pas en dents de scie */
    '#ifdef Q_PAROI',
    '    if ( pr > 0.02 ) {',
    '      float cl = abs( fa.x ) - abs( fa.z ), cm = 4.0 * vMur + 14.0 * sign( cl ) * max( 0.0, abs( cl ) - 0.6 ) + ( br.y - 0.5 ) * 0.3; vec2 v, vx, vy; int cote = cm > 0.0 ? 1 : 2; qPose( cote, p, vRel.y + uOeil.y, dx, dy, dh, v, vx, vy );',
    '      qDev = vec2( 0.0 ); QMatiere mp; qMatiere( Q_PAROI, v, vx, vy, textureLod( uBruit, v * 0.0037, 0.0 ).a, 0.0, mp ); vec3 pp = qPente( cote, mp.s, N.y );',
    '#ifndef Q_ECO',
    /* là où elle change de côté, les deux dessins s’emboîtent bloc par bloc */
    '      float kc = 0.5 - abs( cm ) * 0.6;',
    '      if ( kc > 0.02 && dist < 90.0 ) {',
    '        vec2 w, wx, wy; qPose( 3 - cote, p, vRel.y + uOeil.y, dx, dy, dh, w, wx, wy ); QMatiere mq; qMatiere( Q_PAROI, w, wx, wy, textureLod( uBruit, w * 0.0037, 0.0 ).a, 0.0, mq );',
    '        float k = smoothstep( - 0.10, 0.10, kc - 0.5 + ( mq.h - mp.h ) * min( 1.0, 4.0 * kc ) ); pp = mix( pp, qPente( 3 - cote, mq.s, N.y ), k ); mp.c = mix( mp.c, mq.c, k ); mp.r = mix( mp.r, mq.r, k ); mp.a = mix( mp.a, mq.a, k );',
    '      }',
    '      float g = smoothstep( 30.0, 120.0, dist );',
    '      if ( g > 0.0 ) { QMatiere mg; qMatiere( Q_PAROI, v * 0.31 + 3.7, vx * 0.31, vy * 0.31, textureLod( uBruit, v * 0.0012, 0.0 ).a, 0.0, mg ); mp.c *= mix( vec3( 1.0 ), mg.c, 0.8 * g ); mp.a *= mix( 1.0, mg.a, 0.8 * g ); pp += qPente( cote, mg.s, N.y ) * g; }',
    '#endif',
    '      pr = smoothstep( 0.0, 1.0, pr + ( mp.h - 0.5 ) * 1.6 * pr * ( 1.0 - pr ) );',                                              /* il suit les blocs */
    '      m.c = mix( vec3( 1.0 ), m.c, 1.0 - 0.55 * pr ) * mix( vec3( 1.0 ), mp.c, pr ); m.a = mix( 1.0, m.a, 1.0 - 0.5 * pr ) * mix( 1.0, mp.a, pr ); m.r = mix( m.r, mp.r, 0.5 * pr ); moy.rgb = mix( moy.rgb, uMatM[ Q_PAROI ].rgb, pr );',
    '      pn = pn * ( 1.0 - 0.5 * pr ) + pp * pr; cime *= mix( 1.0, clamp( 1.0 + dot( pp, L ) / max( dot( Ng, L ), 0.30 ), 0.12, 2.2 ), pr );',
    '    }',
    '#else',
    '    moy.rgb = mix( moy.rgb, Q_TEINTEP, pr );',
    '#endif',
    /* un talus de pierres meubles vu de loin : la même matière, six fois plus grande, y met des blocs et des cassures ; sans elle, il ne reste que la photo prise d’en haut, une toile brossée */
    '#ifndef Q_ECO',
    '    float rv = mi * ( 1.0 - ro ) * ( 1.0 - kv ) * ( 1.0 - smoothstep( 0.88, 0.96, Ng.y ) ) * mix( 0.45, 1.0, smoothstep( 10.0, 40.0, dist ) );',
    '    if ( rv > 0.02 ) { qDev = vec2( 0.0 ); QMatiere mg; qMatiere( a, u * 0.16 + 3.7, ux * 0.16, uy * 0.16, br.w, 0.0, mg ); m.c *= mix( vec3( 1.0 ), mg.c, rv ); m.a *= mix( 1.0, mg.a, rv ); pn += qPente( mur, mg.s, N.y ) * ( 1.3 * rv ); }',
    '#endif',
    /* ---- la teinte : la photo, ou ce qu’elle montre des clairières voisines quand un arbre la cache ---- */
    '    float kp = smoothstep( 12.0, 120.0, dist ) * ( 1.0 - 0.85 * pr ); vec3 tein = base; foi *= 1.0 - 0.7 * pr;',
    '    vec4 so = vSo; so.a *= 1.0 - smoothstep( uCouv.x * 0.5, uCouv.x, dist );',
    '#ifdef Q_PHOTO',
    '    so.a *= 1.0 - vPh.x;',                                                    /* la photo à 20 cm, elle, montre le sol nu */
    '#endif',
    '    if ( so.a > 0.0 ) tein = mix( base, qCourbe( qRvb( so.r, so.gb ) ), so.a );',
    /*
     * De près, la photo fine donne ses écarts au ton du lieu, creusés (de petits écarts doublent, les grands non) et découpés par le relief de la matière ; ses couleurs, plus grossières que sa clarté, n’y viennent que peu à
     * peu, et pas du tout dans ses ombres : le gris n’y est qu’une ombre d’arbre, et faisait des traînées mauves dans la litière. Là où elle a déjà changé la matière (pierre dans l’herbe), le ton de celle-ci suffit.
     */
    '#ifdef Q_PHOTO',
    '    vec3 grain = vec3( 1.0 ); {',
    '      float w = 1.0 - smoothstep( 0.05, 0.15, min( length( dx ), length( dy ) ) ), e = ecart + ( ( m.h - 0.5 ) * 0.10 + ( br.z - 0.5 ) * 0.05 ) * w * net; e = mix( e / ( 1.0 + 1.2 * abs( e ) ), e * 2.0 / ( 1.0 + 5.0 * abs( e ) ), w ) * ( 1.0 - 0.7 * posee );',
    '      grain = vec3( ( 1.0 + e ) / ( 1.0 - e ) ); grain *= mix( vec3( 1.0 ), al * qClarte( base ) / max( base * qClarte( al ), vec3( 1e-3 ) ), net * mix( 0.30 * smoothstep( 0.04, 0.14, qClarte( base ) ), 1.0, smoothstep( 20.0, 110.0, dist ) ) );',
    '      m.c = mix( m.c, vec3( 1.0 ), 0.3 * net * smoothstep( 25.0, 90.0, dist ) );',
    '    }',
    '#endif',
    /* du vert sur des cailloux : c’est une cime qui déborde, pas le chemin */
    '    float ve = smoothstep( 0.02, 0.16, ( 2.0 * tein.g - tein.r - tein.b ) / ( tein.r + tein.g + tein.b + 1e-4 ) ); foi *= 1.0 - 0.75 * uMatR[ a ].w * ve;',
    '    float lm = qClarte( moy.rgb ), lt = qClarte( tein ) + 1e-4;',
    /* la photo garde l’ombre des arbres : elle assombrit la roche d’un tiers au plus, l’herbe d’un cinquième */
    '    tein *= mix( clamp( lt, lm * mix( 0.80, 0.64, mi ), lm * 1.25 ) / lt, 1.0, kp );',
    '    tein = mix( moy.rgb, tein, mix( foi, 1.0, kp ) * ( 1.0 - 0.55 * so.a ) * ( 1.0 - 0.9 * kv * ve ) ) * ( 0.90 + 0.20 * br.x );',
    '#ifdef Q_PHOTO',
    '    tein *= grain;',
    '#endif',
    /* l’ombre de la photo est bleue : éclaircie, elle ferait des nappes mauves sur la pierre au soleil. Un sol plus bleu que sa matière, de près, n’en garde que la clarté */
    '    tein = mix( tein, moy.rgb * ( qClarte( tein ) / lm ), ( 1.0 - kp ) * smoothstep( 1.0, 1.3, tein.b * moy.r / max( tein.r * moy.b, 1e-4 ) ) );',
    '    if ( P.c == Q_GOUDRON ) tein *= 1.0 - 0.24 * ( 1.0 - kg ) * kv;',
    '    else if ( kt > 0.0 ) {',
    '      poli *= kt; gros *= kt; float sec = 1.0 - smoothstep( 0.25, 0.70, uReglage.y ); tein = mix( tein, P.t, 0.40 * sec * kt * ( 1.0 - smoothstep( - 0.1, 0.7, de + 0.5 * ( br.y - 0.5 ) ) ) );',        /* la poussière des bandes se pose aussi sur l’accotement */
    '      tein *= mix( 1.0, ( 0.90 + 0.20 * mix( br.y, fil.z, ba ) ) * ( 0.91 + 0.18 * fil.y ) * ( 0.91 + poli * ( 0.37 * sec - 0.07 ) - 0.07 * dos - 0.10 * gros * smoothstep( 20.0, 55.0, dist ) ), kv * kt ); pn = pn * ( 1.0 + 0.25 * gros - 0.60 * min( poli, 1.0 ) ) - vec3( pt.x, 0.0, pt.y );',
    '      m.c = max( vec3( 0.0 ), 1.0 + ( m.c - 1.0 ) * ( 1.0 + 0.25 * gros - 0.65 * min( poli, 1.0 ) ) ); m.a = mix( m.a, 1.0, 0.6 * min( poli, 1.0 ) ); m.r -= 0.35 * min( poli, 1.0 ) * ( 1.0 - sec );',
    '    }',
    /* le goudron : bandes de roulement polies, reprises de bitume, ligne axiale usée */
    '    if ( kg > 0.0 && P.c == Q_GOUDRON ) {',
    '      float ae = abs( P.e ), e0 = P.l > 2.05 ? abs( ae - P.l * 0.5 ) : ae, fe = abs( dot( P.n, dx ) ) + abs( dot( P.n, dy ) ), fs = abs( P.n.y * dx.x - P.n.x * dx.y ) + abs( P.n.y * dy.x - P.n.x * dy.y ), c7 = floor( P.s / 7.0 );',
    '      float ba = exp( - 8.0 * ( e0 - 0.76 ) * ( e0 - 0.76 ) ) * kg; tein *= 1.04 - 0.13 * ba; m.r -= 0.10 * ba; pn *= ( 1.0 - 0.4 * ba ) * ( 1.0 - 0.6 * kg * smoothstep( 5.0, 18.0, dist ) ); m.c = mix( m.c, 1.0 + ( m.c - 1.0 ) * 0.5, kg ); m.a = mix( m.a, 1.0, 0.78 * kg );',
    '      vec4 ha = fract( sin( vec4( 12.99, 78.23, 37.72, 93.98 ) * ( c7 + 3.0 ) ) * 437.585 );',
    '      if ( ha.x < 0.34 ) {',
    '        vec2 r = abs( vec2( P.s - ( c7 + 0.3 + 0.4 * ha.y ) * 7.0, P.e - ( ha.z - 0.5 ) * 2.0 * ( P.l - 0.6 ) ) ) - vec2( 0.5 + 1.1 * ha.w, 0.42 + 0.6 * ha.y ) + ( br.zx - 0.5 ) * 0.07;',
    '        float q = max( r.x, r.y ), fq = max( fe, fs ); tein *= 1.0 - kg * ( 0.17 * ( 1.0 - smoothstep( - 0.02 - fq, 0.02 + fq, q ) ) + 0.22 * ( 1.0 - smoothstep( 0.02, 0.035 + 1.5 * fq, abs( q ) ) ) / ( 1.0 + 20.0 * fq ) );',
    '      }',
    /* haute finesse : une longue fissure par tronçon de dix-sept mètres, une autre en travers tous les cinq à dix, ouvertes ou bouchées d’un cordon de bitume ; de longues traînées d’usure ; le bord qui s’égrène */
    '#ifdef Q_FINES',
    '      if ( dist < 70.0 ) {',
    '        float i1 = floor( P.s / 17.0 ), i2 = floor( P.s / 5.3 ), x1 = P.s / 17.0 - i1, net = 1.0 - smoothstep( 35.0, 70.0, dist );',
    '        vec4 h1 = fract( sin( vec4( 78.23, 37.72, 93.98, 12.99 ) * ( i1 + 5.0 ) ) * 437.585 ), h2 = fract( sin( vec4( 37.72, 93.98, 12.99, 78.23 ) * ( i2 + 11.0 ) ) * 437.585 );',
    '        vec2 z1 = textureLod( uBruit, vec2( P.s * 0.09, i1 * 0.37 ), 0.0 ).xz - 0.5, z2 = textureLod( uBruit, vec2( P.e * 0.13, i2 * 0.41 ), 0.0 ).xz - 0.5; float us = textureLod( uBruit, vec2( P.s * 0.007, P.e * 0.055 ), 0.0 ).x - 0.5;',
    '        vec2 dl = vec2( abs( P.e - ( h1.x - 0.5 ) * 1.3 * P.l - 0.45 * z1.x - 0.04 * z1.y ), abs( P.s - ( i2 + 0.2 + 0.6 * h2.x ) * 5.3 - 0.6 * z2.x - 0.05 * z2.y ) ), fd = max( vec2( fe, fs ), 0.004 );',
    '        vec2 la = mix( vec2( 0.004, 0.003 ) + 0.005 * abs( vec2( z1.y, z2.y ) ), vec2( 0.030 ), step( 0.6, vec2( h1.w, h2.w ) ) );',
    '        vec2 li = clamp( ( la - dl ) / fd + 0.5, 0.0, 1.0 ) * min( vec2( 1.0 ), 2.0 * la / fd ) * vec2( step( h1.y, 0.78 ) * smoothstep( 0.02, 0.07, x1 - 0.3 * h1.z ) * smoothstep( 0.02, 0.07, 0.98 - 0.20 * h1.y - x1 ), step( h2.y, 0.70 ) * ( h2.z < 0.35 ? 1.0 : smoothstep( - 0.25, 0.05, ( h2.z < 0.68 ? P.e : - P.e ) + z2.x ) ) );',
    '        li *= kg * net; float cor = max( li.x * step( 0.6, h1.w ), li.y * step( 0.6, h2.w ) ), fi = max( li.x * step( h1.w, 0.5999 ), li.y * step( h2.w, 0.5999 ) ), bo = kg * smoothstep( - 0.55, 0.0, P.d + 0.5 * ( br.y - 0.5 ) );',
    '        tein *= ( 1.0 + 0.42 * us * kg * net ) * ( 1.0 + 0.16 * bo ) * ( 1.0 - 0.60 * fi ) * ( 1.0 - 0.40 * cor );',
    '        m.c = mix( 1.0 + ( m.c - 1.0 ) * ( 1.0 + 0.8 * bo + 0.5 * us * kg ), vec3( 1.0 ), 0.85 * cor ); pn *= ( 1.0 + 0.8 * bo ) * ( 1.0 - 0.8 * cor ); m.r = mix( m.r, 0.62, 0.8 * cor );',
    '      }',
    '#endif',
    '      if ( P.l > 2.45 && P.a > 0.8 ) {',
    '        fe = max( fe, 0.012 ); fs = max( fs, 0.03 ); float z = mod( P.s, 13.0 ), li = clamp( ( P.e + 0.06 ) / fe + 0.5, 0.0, 1.0 ) - clamp( ( P.e - 0.06 ) / fe + 0.5, 0.0, 1.0 );',
    '        li *= smoothstep( - fs, fs, z ) * ( 1.0 - smoothstep( 3.0 - fs, 3.0 + fs, z ) ) * ( 0.45 + 0.50 * smoothstep( 0.20, 0.60, m.h + br.y - 0.45 ) ); tein = mix( tein, vec3( 0.50, 0.50, 0.475 ) / max( m.c, 0.3 ), li * kg ); m.r -= 0.12 * li * kg;',
    '      }',
    '    }',
    /* un galet plus gros que ceux de la photo : le relief en fait un dôme ; c’est une pierre, d’un seul ton, et non une nappe de petits cailloux plissée sur ses flancs. Les petits lui font un bord net */
    '#if Q_GALETS < 16',
    '    gg *= smoothstep( - 0.07, 0.07, 0.62 - 2.0 * fl.y + ( 0.5 - m.h ) * 0.36 ) * ( 1.0 - kv );',
    '    if ( gg > 0.01 ) {',
    '      vec3 tp = vec3( mix( 0.62, 1.20, smoothstep( 0.25, 0.75, br.y ) ) * ( 0.92 + 0.16 * br.z ) ); float ap = 1.0 - 1.4 * gg * ( 1.0 - gg );',
    '#ifdef Q_ECO',
    '      pn *= 1.0 - 0.9 * gg; m.a = mix( m.a, 1.0, gg ) * ap;',
    '#else',
    '      qDev = vec2( 0.0 );',
    '      QMatiere mp; qMatiere( Q_ROCHE, u, ux, uy, br.w, loin, mp ); tp *= 1.0 + ( mp.c - 1.0 ) * 0.55;',
    '      pn = mix( pn, qPente( mur, mp.s, N.y ) * 0.55, gg ); m.a = mix( m.a, 0.5 + 0.5 * mp.a, gg ) * ap;',
    '#endif',
    '      m.c = mix( m.c, tp, gg ); m.r = mix( m.r, 0.70, gg );',
    '    }',
    '#endif',
    '#ifdef Q_MARES',
    '    hb = mix( 0.5, m.h, pres ); cb = mix( vec3( 1.0 ), m.c, pres ); cr = ( fl.y - M.c ) * vJ.y; nfl = mix( 1.0, nf, vJ.y ); if ( vase ) pn *= 1.3;',
    '#endif',
    '    al = mix( al, tein * m.c, pres );',
    /* sous le maquis et les bois, le sol est à l’ombre de tout ce qui y pousse : plus sombre, sous un ciel étroit. Rien sur une piste ni sur ses bords ; au loin, la photo le montre déjà */
    '    float cvt = smoothstep( 0.35, 1.3, te.a * 31.875 ) * smoothstep( 0.15, 1.4, P.d + ( br.x - 0.5 ) * 1.1 ) * mix( 0.62, 1.0, smoothstep( 14.0, 45.0, dist ) ) * ( 0.70 + 0.60 * br.w ) * pres * ( 1.0 - 0.7 * kp );',
    '    cvt = min( cvt, 1.0 ) * ( 1.0 - 0.55 * bois ); al *= mix( vec3( 1.0 ), vec3( 0.56, 0.58, 0.51 ), cvt ); ouvert *= 1.0 - 0.25 * cvt;',
    '    pn.xz *= pli; N = normalize( N + pn * pres );',
    '    rug = mix( rug, m.r, pres ); creux = mix( 1.0, 1.0 - mix( 0.42, 0.70, mi ) * ( 1.0 - m.a ), pres );',
    /* ---- sol gorgé d’eau : il fonce, il brille à peine ; l’eau libre ne tient que dans les creux (ornières, cuvettes), d’autant plus haut que le sol est trempé, et s’arrête avant leurs flancs (nf : la pente fine, avant le grain) : coupée net par les facettes, elle avait des bords de papier découpé dans une ornière fraîche ---- */
    '    float cv = ( fl.y - 0.5 ) * 2.0 * smoothstep( 0.45, 0.80, Ng.y ) + 0.62 * mare, tr = max( eau.x, uReglage.y );',
    '    mouille = clamp( tr * ( 1.0 + ( 0.5 - m.h ) * 0.35 + cv * 0.55 ), 0.0, 1.0 );',
    '    mouille = min( 1.0, mouille + 0.35 * tr * min( poli, 1.0 ) );',        /* tassées, les bandes d’une piste ne boivent plus : un film d’eau y reste */
    '    if ( mur == 0 ) flaque = ( 1.0 - smoothstep( - 0.06, 0.01, vBal.z ) ) * smoothstep( 0.24, 0.36, cv + ( 0.5 - m.h ) * 0.30 + ( tr - 0.56 ) * 0.50 ) * smoothstep( 0.36, 0.56, tr ) * smoothstep( 0.895, 0.955, nf + ( 0.5 - m.h ) * 0.07 ) * mix( smoothstep( 0.955, 0.985, Ng.y ), smoothstep( 0.990, 0.998, Ng.y ), smoothstep( 0.0, 0.4, P.d ) ) * max( smoothstep( 0.62, 0.75, eau.x ), smoothstep( 0.15, 0.35, uReglage.y ) );',
    '    al *= 1.0 - 0.40 * mouille * bu;',
    '    al = mix( al, mix( al * vec3( 0.60, 0.58, 0.54 ), mix( moy.rgb, vec3( 0.215, 0.180, 0.130 ), 0.55 ) * ( 0.62 + 0.10 * br.x ), max( kv * ( 1.0 - smoothstep( 0.86, 0.98, eau.x ) ), 1.0 - uMatR[ a ].w ) ), 0.88 * flaque );',
    '    ouvert *= ( 1.0 - 0.70 * eau.y ) * mix( clamp( 1.0 - cv * 0.62, 0.42, 1.10 ), 1.0, 0.85 * flaque ); micro = fl.x; grains = mix( 0.8, moy.w, pres ) * ( 1.0 - pr );',
    '  }',
    /* là où les matières s’arrêtent, une paroi garde la couleur de sa roche : la photo, prise d’en haut, n’en montre que le pied et le sommet */
    '  { float mr = ( 1.0 - smoothstep( 0.50, 0.72, Ng.y ) ) * ( 1.0 - pres ) * ( 1.0 - 0.6 * bois ); if ( mr > 0.01 ) al = mix( al, Q_TEINTEP * mix( 0.70, 1.25, s.b ), 0.85 * mr ); }',
    /* au bout de l’ourlet, la couleur du pays d’après : une clairière ou un lit de galets reflétés ne s’arrêtent plus net devant un versant boisé */
    '  if ( vOu.x > ' + (OURLET * 0.7).toFixed(1) + ' ) al = mix( al, vTe.rgb * vTe.rgb, vTe.a * smoothstep( ' + (OURLET * 0.7).toFixed(1) + ', ' + (OURLET - 10).toFixed(1) + ', vOu.x ) );',
    /*
     * ---- la mare de boue ---- : ni photo, ni poussière, ni semis de cailloux n’y tiennent. Au-dehors, la frange boit l’eau, fonce et brunit ; les éclaboussures, serrées tout contre la mare (sur une terre déjà sombre, la vase avait l’air d’une dalle posée là), s’espacent ; puis vient ce que les roues ont emporté, qui sèche en s’éloignant.
     * Dedans, la vase sombre et ses mottes, un film d’eau qui accroche la lumière, et l’eau brune dans les creux : ceux du relevé, et ceux que les roues ouvrent. Au-delà de la fenêtre fine, le relevé donne aussi les pentes.
     */
    '#ifdef Q_MARES',
    '  if ( M.k >= 0 ) {',
    '    if ( ! vase ) {',
    /* des paquets contre le bord, des gouttes plus loin (bg, le même bruit en quatre fois plus serré), et les cailloux en ressortent (hb) : larges, d’un seul ton et le bord net, ces taches avaient l’air peintes au pochoir */
    '      float fr = 1.0 - smoothstep( 0.0, 1.5 + 1.2 * ( br.w - 0.5 ), db + 0.4 * ( bf.y - 0.5 ) ), se = smoothstep( 0.3, 5.0, M.d ), l = max( M.d, 0.0 );',
    '      vec4 bg = l < 6.0 && pres > 0.0 ? textureGrad( uBruit, p * 0.79 + 0.13, dx * 0.79, dy * 0.79 ) : vec4( 0.5 );',
    '      float ec = smoothstep( 0.0, 0.22, bf.z * 0.55 + bf.x * 0.20 + br.z * 0.18 + 0.24 * ( bg.z - 0.5 ) - 0.30 * ( hb - 0.5 ) - 0.60 + 0.34 * fr * fr - 0.10 * l );',
    '      ec = max( ec, 0.9 * smoothstep( 0.0, 0.10, 0.80 * bg.x + 0.22 * bf.x - 0.20 * ( hb - 0.5 ) - 0.80 - 0.045 * l ) ) * pres; sali = max( sali, ec ); ec = max( fr, max( sali, tra ) );',
    '      al *= mix( vec3( 1.0 ), vec3( 0.42, 0.36, 0.29 ), max( sqrt( fr ), 0.72 * tra ) ); al = mix( al, Q_VASE * mix( 1.0, 1.4, se ) * ( 0.7 + 0.6 * hb ) * ( 0.78 + 0.44 * bg.z ), sali * ( 1.0 - 0.30 * se ) ); se = max( fr, sali * ( 1.0 - se ) );',
    /* le soleil ne s’y mire presque pas : à contre-jour, la bande damée qui sort de la mare devenait une planche claire, au bord droit */
    '      mouille = max( mouille, 0.9 * se * ( 1.0 - 0.6 * smoothstep( 4.0, 20.0, dist ) ) ); rug = mix( rug, 0.5, se ); film = 0.5 * se; grains *= 1.0 - ec; eclat = 1.0 - ec * ( 0.96 - 0.22 * smoothstep( 0.55, 0.90, hb ) );',
    '    } else {',
    /* e : hauteur d’eau ; se : au-dessus d’elle, la boue s’égoutte, pâlit et tient en mottes ; en dessous, elle est lisse ; pa : un flanc raide, creusé par une roue */
    '      float bo = 1.0 - smoothstep( 0.02, 0.30, - db ), e = M.e + 0.17 * cr + ( 0.5 - hb ) * 0.045 + ( bf.z - 0.5 ) * 0.022 + 0.02 * uPluie, pa = 1.0 - smoothstep( 0.58, 0.90, nfl ), ea = smoothstep( - 0.002, 0.003, e ) * smoothstep( 0.0, 0.10, - db ) * ( 1.0 - pa ), se = smoothstep( 0.010, 0.085, - e ) * ( 1.0 - 0.7 * uPluie ) * ( 1.0 - 0.6 * bo );',
    '      N = normalize( mix( Ng, N, 0.55 + 0.45 * se ) + vec3( M.f.x, 0.0, M.f.y ) * ( 1.0 - 0.4 * vJ.y ) + vec3( M.n.x, 0.0, M.n.y ) * ( 0.25 * bo ) );',
    /* au fil de l’eau, la boue gorgée est lisse et l’eau n’est qu’un film : l’éclat passe de l’une à l’autre sans marche, là où la flaque avait un bord de papier découpé. De loin, non : c’est ce contraste qui montre la mare */
    '      float ri = ( 1.0 - ea ) * ( 1.0 - pa ) * smoothstep( - 0.035, - 0.002, e ) * smoothstep( 0.0, 0.10, - db ); rive = ( ri + ea * ( 1.0 - smoothstep( 0.0, 0.016, e ) ) ) * ( 1.0 - smoothstep( 7.0, 16.0, dist ) );',
    '      N = normalize( mix( N, vec3( ( bf.x - 0.5 ) * 0.10, 1.0, ( bf.y - 0.5 ) * 0.10 ), max( 0.9 * ea, 0.65 * ri ) ) );',
    '      al = Q_VASE * mix( vec3( 1.0 ), cb, 0.55 ) * ( 0.70 + 0.60 * hb ) * ( 0.82 + 0.36 * br.y ) * ( 1.0 + 0.42 * se ) * clamp( 1.0 - 1.1 * cr, 0.55, 1.35 ) * mix( vec3( 1.0 ), vec3( 0.74, 0.69, 0.64 ), max( pa, smoothstep( 0.05, 0.35, cr ) ) );',
    '      al = mix( al, mix( al, Q_BOURBE * ( 0.86 + 0.28 * br.y ) * ( 1.0 - 2.5 * clamp( e, 0.0, 0.08 ) ), smoothstep( 0.0, 0.016, e ) ), ea ); al *= 1.0 - 0.22 * ri;',
    '      mouille = 1.0; rug = mix( mix( 0.15, 0.55, se ), 0.08, ri ); film = ( 1.0 - 0.55 * se ) * ( 1.0 - ea ) * mix( 1.0, - 0.6, smoothstep( 4.0, 26.0, dist ) ); flaque = ( 1.0 - smoothstep( - 0.06, 0.01, vBal.z ) ) * ea; bourbe = flaque; eclat = mix( 0.06 + 0.80 * smoothstep( 0.56, 0.88, hb + 0.25 * ( bf.z - 0.5 ) ), 1.0, ea ); grains = 0.0; creux = mix( creux, 1.0, ea );',
    /* le flanc d’une ornière ne voit que l’autre flanc : ni ciel ni soleil n’y luisent (film négatif : terne) */
    '      film = mix( film, - 1.2, pa ); eclat *= 1.0 - pa; ouvert *= 1.0 - 0.60 * pa;',
    '    }',
    '  }',
    '#endif',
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
    /* entre la carte d’ombres proche et l’endroit où les bois ne sont plus qu’un relief, on voit le pied des arbres : l’ombre du sol, non le soleil des cimes */
    '  float pieds = 1.0 - smoothstep( uCouv.x * 0.70, uCouv.x, dist );',
    '  cime *= max( 0.10, 1.0 + dot( rf.xy, L.xz ) / max( dm, 0.20 ) );',
    '  float cuit = ph.g * ph.g; if ( vOu.x > 0.0 ) cuit = mix( vOu.z, cuit * vOu.y, vOu.w );',
    '  if ( kL > 0.0 ) { direct = kL * cuit * cime * mix( 1.0, ( vBal.g + 0.02 ) / ( vBal.r + 0.02 ), bois * pieds ); soleil = direct; }',
    '  if ( proche > 0.0 ) {',
    '    vec2 dc = abs( pv - uFixeR.xy );',
    '    float kq = uFixeR.w * uBalD.z * ( 1.0 - smoothstep( 0.78, 0.96, max( dc.x, dc.y ) / uFixeR.z ) );',
    '    float s = mix( vBal.g, vBal.r, kq ) * micro;',
    '#ifdef Q_FIXE',
    '    if ( kq > 0.0 && s > 0.0 ) s *= mix( 1.0, qCarte( uFixe, vFixe, uFixeP.xy, dist < 9.0 || dm < 0.5 && dist < 40.0 ), kq );',
    '#endif',
    '#ifdef Q_FINE',
    /* hors du rectangle où se projettent les machines, rien à lire */
    '    if ( s > 0.0 && all( greaterThan( vFine.xy, uFineR.xy ) ) && all( lessThan( vFine.xy, uFineR.zw ) ) ) s *= qCarte( uFine, vFine, uFineP.xy, dist < 9.0 );',
    '#endif',
    '    float nl = mix( plat, max( dm, 0.0 ), mix( 1.0, uModele, 0.6 ) ) + ( dot( N, L ) - dm ) * 0.9;',
    '    soleil += proche * s; direct += proche * s * max( nl, 0.0 );',
    '  }',
    '  ouvert *= mix( 1.0, 0.60, bois * max( proche, pieds ) );',
    /* ---- sous les machines ---- */
    '  if ( dist < 150.0 ) {',
    '    float clair = direct > 0.0 ? 1.0 : 0.0; for ( int k = 0; k < 6; k ++ ) qMachine( uCorps[ k ], uCorpsD[ k ], uCorpsP[ k ], pv, vRel.y + uOeil.y, L, ouvert, clair );',
    '    if ( direct > 0.0 ) { direct *= clair; soleil *= clair; }',
    '  }',

    /* le monde commun, vu de loin, adoucit la lumière du ciel (quad-ciel.js) : le bout de l’ourlet aussi, à toute distance, d’où ce détour de « dist » ; d’en haut, le soir, son contour se dessinait */
    '  float vrai = dist; dist = max( dist, 900.0 * smoothstep( ' + (OURLET * 0.5).toFixed(1) + ', ' + OURLET.toFixed(1) + ', vOu.x ) );',
    '  al *= mix( 1.0, 0.70, uPluie * ( 1.0 - pres ) );',
    /* si profonde que soit une ornière de vase, et même sous la machine, ses flancs se renvoient un peu de jour : après dix passages, ils étaient d’un noir d’encre */
    '  vec3 lum = uLumCoul * vJ.x, E = lum * ( direct * 1.12 ) + qCiel( mix( uSolE, uCielE, 0.5 + 0.5 * N.y ) ) * mix( vec3( 1.0 ), vec3( 1.10, 1.04, 0.76 ), bois * max( proche, pieds ) ) * max( ouvert * creux, vase ? 0.25 : 0.0 );',
    '  E *= qOeil( E, dist );',
    '  dist = vrai;',
    '  vec3 q = vRel + uOeil - uPhares.xyz; float lq = length( q );',
    '  if ( uPhares.w > 0.0 && lq < 160.0 ) E += vec3( 1.0, 0.95, 0.86 ) * ( qPhares( q, lq ) * max( 0.10 * max( Ng.y, 0.0 ), dot( N, - q / lq ) * 0.8 + 0.2 * Ng.y ) );',
    /* les phares des autres machines (uCorps 1 à 5) : une nappe sur le sol, devant elles, la nuit seulement ; les plantes n’en reçoivent rien */
    '  if ( uPhares.w > 0.0 ) for ( int k = 1; k < 6; k ++ ) { vec4 C = uCorps[ k ]; vec2 d = pv - C.xz; if ( C.w < 0.5 || dot( d, d ) > 400.0 ) continue; vec2 l = qRepere( d, uCorpsD[ k ] ); float f = - l.y, la = l.x / ( 0.7 + 0.30 * max( f, 0.0 ) ), hy = vRel.y + uOeil.y - C.y; E += vec3( 1.0, 0.95, 0.86 ) * ( 0.10 * uPhares.w * smoothstep( 1.0, 3.5, f ) * ( 1.0 - smoothstep( 8.0, 17.0, f ) ) * exp( - 1.6 * la * la - 0.25 * hy * hy ) * max( Ng.y, 0.0 ) ); }',
    '  vec3 col = al * E * RECIPROCAL_PI;',
    /* ---- ce qui brille ---- */
    '  if ( ( mouille > 0.36 || flaque > 0.01 ) && sousEau < 0.99 && dist < 120.0 ) {',
    '    float br2 = smoothstep( 0.35, 0.95, mouille ) * ( 1.0 - 0.58 * rug ) * ( 1.0 - sousEau ), r2 = mix( 0.46 - 0.18 * film, 0.028, flaque );',
    '    vec2 on = ( br.xy - 0.5 ) * 0.03 * uPluie + ( textureGrad( uBruit, p * 1.7, dx * 1.7, dy * 1.7 ).xy - 0.5 ) * 0.06;',
    '#ifndef Q_ECO',
    '    if ( uPluie > 0.02 && flaque > 0.05 && dist < 26.0 ) on += ( qRonds( p * 3.4, uTemps ) + qRonds( p.yx * 4.7 + 7.3, uTemps * 1.13 ) + qRonds( ( p + p.yx * vec2( 1.0, - 1.0 ) ) * 4.1, uTemps * 0.91 + 0.4 ) ) * ( 0.30 * sqrt( uPluie ) * ( 1.0 - smoothstep( 10.0, 26.0, dist ) ) );',
    '#endif',
    '    vec3 Nb = normalize( mix( mix( Ng, N, 0.6 ), vec3( on.x, 1.0, on.y ), flaque ) ), H = normalize( L - V );',
    '    float nh = max( dot( Nb, H ), 0.0 ), a2 = r2 * r2 * r2 * r2, dd = nh * nh * ( a2 - 1.0 ) + 1.0, fr = 0.02 + mix( 0.42 + 0.28 * film, 0.98, flaque ) * pow( 1.0 - max( dot( Nb, - V ), 0.0 ), 5.0 - 1.4 * bourbe );',
    '    float bri = max( br2, flaque ), br3 = min( max( 0.0, fr * bri * mix( 0.55 + 0.45 * film, 1.0, flaque ) - 0.006 ), 1.0 - 0.38 * bourbe ) * ( 1.0 - 0.5 * rive * bourbe ); vec3 R = reflect( V, Nb ); R.y = abs( R.y );',
    /* au ras du sol, une mare ne montrerait que les arbres d’en face ; ridée par le vent ou la pluie, elle renvoie le ciel d’au-dessus d’eux : c’est à cet éclat qu’on la reconnaît de loin. Et l’on s’y épargne les vingt lectures qui cherchent ce qui se dresse tout près */
    '    float ras = R.y; if ( vase ) R.y = max( R.y, 0.34 );',
    '    col += lum * ( soleil * bri * min( a2 / ( 12.566 * dd * dd + mix( 1e-6, 1e-7, flaque ) ), max( 1.8 - 8.0 * flaque, mix( 0.6, 12.0, smoothstep( 0.90, 1.0, flaque ) ) ) ) * max( dot( Nb, L ), 0.0 ) * ( 0.02 + 0.98 * pow( 1.0 - max( dot( H, - V ), 0.0 ), 5.0 ) ) * 4.0 * eclat );',
    '#ifdef Q_ECO',
    '    vec3 re = mCielDe( normalize( R ) ) * ( vase ? 1.0 - 0.5 * uPluie : 1.0 );',      // un ciel de pluie, lu tel quel, y poserait une nappe blanche
    '#else',
    '    vec3 re = br3 > 0.0 ? qMiroir( normalize( R ), vRel + uOeil, vase ? 0.25 : 0.25 * ( 1.0 - flaque ), flaque > 0.05 && ! vase ) : vec3( 0.0 );',
    '#endif',
    /* mais de près, sous un ciel gris, ce serait une feuille de papier : le vent y passe par plaques, et plus le regard la rase, plus elle prend le sombre de ce qui l’entoure. Cela s’efface entre six et quatorze mètres */
    '#ifdef Q_MARES',
    '    if ( vase ) re *= mix( 1.0, mix( 0.80, 1.12, smoothstep( 0.25, 0.75, 0.6 * br.x + 0.4 * bf.x ) ) * ( 1.0 - ( 0.45 + 0.20 * uPluie ) * ( 1.0 - smoothstep( 6.0, 14.0, dist ) ) * ( 1.0 - smoothstep( 0.05, 0.45, ras + 0.24 * ( br.x - 0.5 ) ) ) ), bourbe );',
    '#endif',
    /* la vase et sa frange luisent, mais restent brunes : leur reflet ne dépasse pas quelques fois leur propre clarté. Au couchant, sol à l’ombre et ciel encore clair, la mare devenait une dalle grise ; en économie, qui ne reflète que le ciel, la frange l’entourait d’un liseré violet */
    '    float br4 = vase ? ( 1.0 - bourbe ) * ( 1.0 - 0.7 * rive ) : clamp( 8.0 * film, 0.0, 1.0 ); if ( br4 > 0.0 ) re = mix( re, min( re, mix( vec3( dot( col, vec3( 0.333 ) ) ), col, 0.45 ) * 4.5 ), br4 );',
    /* à l’ombre d’un arbre ou d’une machine, c’est l’arbre ou la machine que la boue reflète, pas le ciel ; et ce qu’elle reflète prend un ton de terre, moins dans l’eau que sur les mottes : au ras du sol, elle virait au bleu */
    '    col = mix( col, re * mix( 1.0, ouvert, 0.6 ) * mix( vec3( 1.0 ), mix( vec3( 0.86, 0.68, 0.50 ), vec3( 1.04, 0.95, 0.82 ), bourbe ) * ( 0.30 + 0.70 * min( soleil, 1.0 ) ), clamp( film + bourbe, 0.0, 1.0 ) ), br3 );',
    '  }',
    '#ifdef Q_EAU',
    '  if ( vOu.x > 0.0 ) {',
    '    float ea = max( smoothstep( 0.0, 0.10, vBal.z ), smoothstep( 0.05, 0.085, 0.50196 - te.r ) * smoothstep( 0.005, 0.02, te.g - 0.50196 ) );',      // mouillé, ou bleu-vert sur la photo
    '    if ( ea > 0.0 ) {',
    /* près de nous, l’ombre des vrais arbres, comme sur l’eau du dedans ; et la première maille monte du fond à la surface : les rides se lisent là où le regard traverse celle-ci */
    '      vec2 dw = abs( pv - uFixeR.xy ), gw = pv; float kw = uFixeR.w * uBalD.z * ( 1.0 - smoothstep( 0.78, 0.96, max( dw.x, dw.y ) / uFixeR.z ) ), jo = mix( vBal.g, vBal.r, kw ), pm = length( fa.xz ) / max( abs( fa.y ), 1e-9 ), co = min( length( dx ), length( dy ) ) / max( - V.y, 0.02 );',
    '#ifdef Q_FIXE',
    '      if ( kw > 0.0 && jo > 0.0 ) jo *= mix( 1.0, qCarte( uFixe, vFixe, uFixeP.xy, false ), kw );',
    '#endif',
    '      if ( pm > 0.05 ) gw += V.xz * ( max( vBal.z - pm * vOu.x, 0.0 ) / min( V.y, - 0.02 ) );',
    '      col = mix( col, eauDehors( ph.r, max( vBal.z, 0.0 ), V, lum, jo, dist, pv, max( - vAu, 0.04 ), vOu.x, ridesDehors( gw, co ), co * co ), ea );',
    '    }',
    '  }',
    '#endif',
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
    'void main() { float y = cl( vec2( 0.0 ) ), v = ( cl( vec2( 1.2, 0.0 ) ) + cl( vec2( -1.2, 0.0 ) ) + cl( vec2( 0.0, 1.2 ) ) + cl( vec2( 0.0, -1.2 ) ) ) * 0.25; y += clamp( ( y - v ) * 0.9, -0.12, 0.12 ); gl_FragColor = vec4( clamp( y + 0.07 * ( 1.0 - smoothstep( 0.10, 0.30, y ) ), 0.0, 1.0 ), 0.0, 0.0, 1.0 ); }';
  var G_RELIEF_P = [
    'uniform highp isampler2D uRel; uniform vec4 uRelU; uniform vec2 uTaille; uniform float uCote;',
    'float noeud( const in ivec2 n ) { return float( texelFetch( uRel, clamp( n, ivec2( 0 ), ivec2( int( uRelU.z ) ) ), 0 ).r ) * uRelU.x + uRelU.y; }'
  ].join('\n');
  /* teinte de la photo, ouverture du ciel (huit azimuts, jusqu’à cent dix mètres), hauteur des bois : les couronnes claires de la photo dépassent, les trouées creusent */
  var TEINTE_F = [
    G_YCC, G_RELIEF_P, 'uniform sampler2D uImg; uniform highp sampler2D uArb;',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / uTaille, p = uv * uCote; vec3 c = qYcc( texture2D( uImg, uv ).rgb );',
    /* les prés de la photo tirent sur le bleu : on leur rend le vert de l’herbe (ni l’eau, ni l’ombre) */
    '  float v = c.z - 0.50196;',
    '  c.y = mix( c.y, max( c.y, 0.50196 + 0.6 * v ), smoothstep( 0.020, 0.048, v ) * smoothstep( -0.080, -0.045, c.y - 0.50196 ) );',
    /* l’ombre portée, sur la photo, tire sur le violet : on y met l’olive des feuillages */
    '  { float s = 1.0 - smoothstep( 0.16, 0.34, c.x ); c.y = mix( c.y, max( c.y, 0.516 ), s ); c.z = mix( c.z, max( c.z, 0.512 ), s ); }',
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
    G_RELIEF_P, 'uniform highp sampler2D uTeinte; uniform highp sampler2D uBal; uniform vec3 uLumDir; uniform float uModeleQ;',
    'float bois( const in vec2 p ) { return textureLod( uTeinte, p / uCote, 0.0 ).a * 31.875; }',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / uTaille, p = uv * uCote, b = floor( p ), f = p - b; ivec2 n = ivec2( b );',
    '  float h0 = noeud( n ), h1 = noeud( n + ivec2( 1, 0 ) ), h2 = noeud( n + ivec2( 0, 1 ) ), h3 = noeud( n + 1 );',
    '  vec2 g = vec2( mix( h1 - h0, h3 - h2, f.y ), mix( h2 - h0, h3 - h1, f.x ) );',
    '  g += vec2( bois( p + vec2( 2.5, 0.0 ) ) - bois( p - vec2( 2.5, 0.0 ) ), bois( p + vec2( 0.0, 2.5 ) ) - bois( p - vec2( 0.0, 2.5 ) ) ) * 0.17;',
    '  vec3 N = normalize( vec3( - g.x, 1.0, - g.y ) );',
    '  float c = bois( p ), k = uModeleQ;',
    '  vec4 s = textureLod( uBal, uv, 0.0 ); float a = s.a * 64.0 - 8.0;',
    '  float v = mix( s.g, smoothstep( a - 1.2, a + 1.6, c * 0.95 ), smoothstep( 1.0, 3.5, c ) );',
    '  gl_FragColor = vec4( 0.0, sqrt( clamp( v * mix( max( uLumDir.y, 0.0 ), max( dot( N, uLumDir ), 0.0 ), k ), 0.0, 1.0 ) ), 0.0, 1.0 );',
    '}'
  ].join('\n');
  /*
   * Lumière fine de la fenêtre : part du soleil (on remonte son rayon sur trois mètres et demi : talus, bosses, ornières), relief en creux ou en bosse
   * (0,5 : plat), les deux matières du lieu (quatre bits chacune, la plus petite d’abord) et la part de la seconde. Deux matières meubles se mêlent sur un
   * demi-mètre ; dès que l’une est dure (roche, bitume), le bord reste net. Le sol lit les quatre cases voisines et refait la somme par matière : rien ne saute d’une case
   * à l’autre, même là où trois matières se touchent.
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
    '  int c1 = c0; float g = 0.0, z = 0.0; bool d0 = ( dures >> c0 & 1 ) > 0;',
    '  for ( int i = 0; i < 16; i ++ ) if ( i != c0 ) { float r = d0 || ( dures >> i & 1 ) > 0 ? net[ i ] / net[ c0 ] : flou[ i ] / flou[ c0 ]; if ( r > g ) { z = g; g = r; c1 = i; } else if ( r > z ) z = r; }',
    '  float part = 0.5; if ( c1 != c0 ) { z = min( z, 0.98 ); part = ( g - z ) / ( 1.0 + g - 2.0 * z ); if ( c1 < c0 ) part = 1.0 - part; }',
    '  gl_FragColor = vec4( 1.0 - clamp( o, 0.0, 1.0 ), cr, float( min( c0, c1 ) | ( max( c0, c1 ) << 4 ) ) / 255.0, part );',
    '}'
  ].join('\n');
  /* une couche de matière : carreau de couleur (512²) et quatre carreaux gris rangés deux par deux dans une image de 1 024² (normale x, normale y ; hauteur, rugosité) */
  var MAT_F = [
    G_YCC, 'uniform sampler2D uCoul; uniform sampler2D uGris; uniform float uPasM; uniform bool uSeconde;',      // uPasM : points d’origine pour un point d’arrivée (1 à 4)
    'float gris( const in ivec2 p, const in ivec2 q ) { return texelFetch( uGris, ( p & 511 ) + q, 0 ).r; }',
    'void main() {',
    /* moyenne exacte des points d’origine que couvre celui-ci, chacun pour la part qu’il en occupe */
    '  vec2 a = ( gl_FragCoord.xy - 0.5 ) * uPasM, b = a + uPasM; ivec2 p = ivec2( floor( a + 0.001 ) ); vec3 c = vec3( 0.0 ); vec4 g = vec4( 0.0 ); float n = 0.0;',
    '  for ( int j = 0; j < 5; j ++ ) for ( int i = 0; i < 5; i ++ ) {',
    '    ivec2 q = p + ivec2( i, j ); vec2 w = clamp( min( vec2( q + 1 ), b ) - max( vec2( q ), a ), 0.0, 1.0 ); float k = w.x * w.y; if ( k < 0.001 ) continue;',
    '    n += k; c += k * texelFetch( uCoul, q & 511, 0 ).rgb;',
    '    g += k * vec4( gris( q, ivec2( 0 ) ), gris( q, ivec2( 512, 0 ) ), gris( q, ivec2( 0, 512 ) ), uSeconde ? gris( q, ivec2( 512 ) ) : 0.0 );',
    '  }',
    '  c = qYcc( c / n ); g /= n;',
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
  /*
   * Cette carte graphique sait-elle comparer deux profondeurs, comme le demandent les cartes d’ombres ? Celles des iPhone, oui, depuis le 6s ; pas la puce A8 (iPad mini 4, iPad Air 2), que
   * l’iPhone simulé d’Apple imite : Safari y répond « à l’ombre » partout, et la machine roulait dans une nuit de soixante mètres. Un quart puis trois quarts, comparés à un demi : 1, puis 0.
   */
  function compare(THREE, renderer) {
    var av = renderer.getRenderTarget(), z = renderer.state.buffers.depth, lu = new Uint8Array(8), p, a, b, g, m, q, oui = false;
    try {
      p = new THREE.DepthTexture(4, 4, THREE.UnsignedShortType); p.compareFunction = THREE.LessEqualCompare; p.minFilter = p.magFilter = THREE.LinearFilter;
      a = new THREE.WebGLRenderTarget(4, 4, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthTexture: p, depthBuffer: true, stencilBuffer: false });
      renderer.setRenderTarget(a); z.setClear(0.5); renderer.clear(); z.setClear(1); b = new THREE.WebGLRenderTarget(2, 1, { depthBuffer: false });
      g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: p } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: 'in vec3 position; void main() { gl_Position = vec4( position, 1.0 ); }',
        fragmentShader: 'precision highp float; uniform highp sampler2DShadow t; out vec4 c; void main() { c = vec4( texture( t, vec3( 0.5, 0.5, gl_FragCoord.x < 1.0 ? 0.25 : 0.75 ) ) ); }' });
      q = new THREE.Mesh(g, m); q.frustumCulled = false; renderer.setRenderTarget(b); renderer.render(q, new THREE.Camera()); renderer.readRenderTargetPixels(b, 0, 0, 2, 1, lu); oui = lu[0] > 250 && lu[4] < 5;
    } catch (e) { oui = false; }
    z.setClear(1); renderer.setRenderTarget(av); [a, b, g, m].forEach(function (x) { if (x) x.dispose(); }); return oui;
  }
  function fermer(i) { if (i && i.close) { try { i.close(); } catch (e) { /* image partagée */ } } }
  /* rendre la main sans attendre : un message à soi-même (setTimeout imposerait 4 ms, 30 en économie d’énergie) */
  function ceder(f) {
    if (typeof setImmediate === 'function') { setImmediate(f); return; }
    if (typeof MessageChannel === 'function') { var c = new MessageChannel(); c.port1.onmessage = function () { c.port1.close(); f(); }; c.port2.postMessage(0); return; }
    setTimeout(f, 0);
  }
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
        if (t < liste.length) ceder(suite); else ok();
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
      var a = sens > 0 ? n - 1 - q : q, b, o, p = enX ? n : 1, h, hb, g, k, f, k1, v, d, w, s, s1, s2, t, k0 = Math.floor(pr), fr = pr - k0;
      for (b = 0, o = enX ? a : a * n; b < n; b++, o += p) {
        k = b + k0; f = fr; k1 = k + 1; if (k < 0) k = 0; else if (k >= n) k = n - 1; if (k1 < 0) k1 = 0; else if (k1 >= n) k1 = n - 1;
        h = H[o]; hb = h + C[o] * 0.106 / unite;
        v = T1[k] + (T1[k1] - T1[k]) * f - chute; d = D1[k] + (D1[k1] - D1[k]) * f + long; w = d * tan2; if (w < 0.5 * chute) w = 0.5 * chute;
        s1 = etat((v - h) / w); t = (v - h) * unite; g = (o << 2); z[g + 2] = t <= 0 ? 0 : t > 55 ? 251 : (t + 8) * 3.984;
        if (v > h) { U1[b] = v; E1[b] = d; } else { U1[b] = h; E1[b] = 0; }
        v = T2[k] + (T2[k1] - T2[k]) * f - chute; d = D2[k] + (D2[k1] - D2[k]) * f + long; w = d * tan2; if (w < 0.5 * chute) w = 0.5 * chute;
        s2 = etat((v - h) / w); s = C[o]; s = s < 12 ? 1 : s > 36 ? 0.25 : 1.375 - s * 0.03125; if (s < s2) s2 = s; t = (v - h) * unite;      // sous un couvert, même à midi, il ne passe qu’un quart du soleil
        z[g + 3] = t <= 0 ? 0 : t > 55 ? 251 : (t + 8) * 3.984;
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
    /* la ligne de crête vue d’ici : la pente la plus haute de chaque direction, quatre par quatre dans 32 vecteurs */
    me.crete = function (V) { for (var w = 0; w < A; w++) V[w >> 2].setComponent(w & 3, Math.max(-0.2, P[w * NR + NR - 1])); };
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

  /*
   * La couleur moyenne des sols de chaque pays (r, v, b linéaires), relevée sur la photo aérienne, hors des pistes et des arbres, puis éclaircie de ce que les buissons y cachent. Une
   * matière qui n’y est pas garde la moyenne de la table des matières ; « partout » vaut pour les trois.
   */
  var TEINTES = {
    partout: { 8: [0.150, 0.120, 0.088] },
    barnabe: { 0: [0.255, 0.243, 0.196], 2: [0.200, 0.190, 0.145], 6: [0.200, 0.170, 0.122], 7: [0.122, 0.116, 0.062], 13: [0.170, 0.122, 0.082] },
    esterel: { 1: [0.200, 0.148, 0.108], 2: [0.180, 0.142, 0.104], 6: [0.172, 0.138, 0.098], 7: [0.122, 0.112, 0.062] },
    esteron: { 0: [0.262, 0.254, 0.212], 2: [0.230, 0.220, 0.184], 6: [0.186, 0.170, 0.136], 7: [0.118, 0.114, 0.064] }
  };

  /* la boue d’une mare, trempée, puis l’eau brune qui y dort : brune sur le calcaire, rouge dans l’Estérel, gris-brun au bord du lac ; deux à quatre fois plus sombres que la piste */
  var BOUES = {
    partout: [[0.075, 0.048, 0.028], [0.150, 0.104, 0.064]],
    barnabe: [[0.068, 0.047, 0.029], [0.140, 0.100, 0.064]],
    esterel: [[0.078, 0.042, 0.027], [0.130, 0.076, 0.049]],
    esteron: [[0.073, 0.058, 0.040], [0.140, 0.116, 0.084]]
  };

  function creer(o) {
    var THREE = o.THREE || root.THREE, renderer = o.renderer, scene = o.scene, S = o.sol, paquets = o.paquets, nomQ = niveau(o.qualite), Q = NIVEAUX[nomQ], sim = GG.sim;
    var progres = o.progres || function () {}, gl = renderer.getContext(), X0 = S.x0, Z0 = S.z0, COTE = S.cote, F = S.fenetre;
    var mort = false, jetables = [], postes = {}, carte = null, m = null, W = null, E = null, D = { nature: null, monde: null, fenetre: null, matieres: null };
    var V2 = THREE.Vector2, V3 = THREE.Vector3, V4 = THREE.Vector4, M4 = THREE.Matrix4;
    function garder(x) { jetables.push(x); return x; }
    function poste(nom, octets) { postes[nom] = octets / 1048576; }
    /* three.js compte ensemble les images lues par les deux étages et avertit au-delà de seize, à tort (seize par étage, trente-deux en tout) : quatre cents phrases par seconde, fabriquées pour rien */
    var dire = root.console && root.console.warn, taire = function (a) { if (typeof a !== 'string' || a.indexOf('texture units while') < 0) dire.apply(root.console, arguments); }; if (dire) root.console.warn = taire;
    inscrire(sim.monde.qualites, MONDES); inscrire(sim.decor && sim.decor.QUALITES, DECORS);
    var MQ0 = MONDES[nomQ], MQ = sim.monde.qualites[nomQ] = copie(MQ0);                   // la table que lira le monde commun est à cette partie : la borne y change la portée
    if (Q.ombre && !compare(THREE, renderer)) { Q = copie(Q); Q.ombre = Q.demi = MQ.ombre = 0; }      // les ombres de l’économie : au loin comme de près, calculées

    /* ---------------------------------------------------------------- uniformes partagés par le sol et par tout ce que l’on habille */
    function six() { var l = [], i; for (i = 0; i < 6; i++) l.push(new V4()); return l; }
    var U = {
      uCarre: { value: new V4(X0, Z0, COTE, Q.maille) }, uRelU: { value: new V4(1, 0, 1, 1 / COTE) }, uOeil: { value: new V3() }, uSujet: { value: new V3() },
      uRel: { value: null }, uBal: { value: null }, uTeinte: { value: null }, uPhoto: { value: null }, uSolT: { value: null }, uBruit: { value: null }, uSemis: { value: null }, uNat: { value: null }, uPis: { value: null }, uPisG: { value: null },
      uOurlet: { value: null }, uPays: { value: null }, uAutre: { value: [] }, uLoin: { value: [new V4(), new V4()] }, uVers: { value: new V3(0, 1, 1) }, uBalD: { value: new V4() }, uFixeR: { value: new V4(0, 0, 1, 0) }, uCouv: { value: new V4(230, 330, 1, 0) },
      uFenH: { value: null }, uFenN: { value: null }, uFenT: { value: null }, uFenL: { value: null }, uFenR: { value: new V4(0, 0, 0, 0.001) },
      uFixe: { value: null }, uFixeP: { value: new V4(1, 0, 0, 0) }, uFixeM: { value: new M4() }, uFine: { value: null }, uFineP: { value: new V4(1, 0, 0, 0) }, uFineR: { value: new V4(2, 2, -1, -1) }, uFineM: { value: new M4() },
      uReglage: { value: new V4(Q.detail, 0, 0.3, 0) }, uCorps: { value: six() }, uCorpsD: { value: six() }, uCorpsP: { value: six() },
      uLigne: { value: [] }, uVoile: { value: 0 }, uPhares: { value: new V4() }, uPharesD: { value: new V3(0, 0, -1) }, uModeleQ: { value: 1 },
      uMatA: { value: null }, uMatB: { value: null }, uMatP: { value: [] }, uMatM: { value: [] }, uMatG: { value: [] }, uMatR: { value: [] }, uMare: { value: [] }, uMareD: { value: [] }, uMareE: { value: [] }
    };
    (function () { for (var i = 0; i < 32; i++) U.uLigne.value.push(new V4()); for (i = 0; i < 16; i++) U.uAutre.value.push(new V2()); (S.bourbiers || []).slice(0, 4).forEach(function () { U.uMare.value.push(new V4()); U.uMareD.value.push(new V4()); U.uMareE.value.push(new V4()); }); })();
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
      /* avec le relief à 50 cm, le sol passe par chaque mesure (quad-sol.js, poidsVifs) : aux nœuds au mètre, la prévision et son écart, sans rien lisser. L’image du lointain et le sol des roues sont le même */
      var E = rel.fin || null, part = E ? E.unite / unite : 0;
      var l = [{ n: NR, f: function (j) {
        var a = Math.max(0, j - 1), b = Math.min(NR - 1, j + 1), i, sa, sj, sb, o = j * NR;
        if (E) { for (i = 0, a = 2 * j * E.n; i < NR; i++, a += 2) lisses[o + i] = Math.round(rel.h[o + i] + part * E.e[a]); return; }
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
    var coucheDe = new Int32Array(32), coucheF = new Int32Array(32), listeC = [], NC = 0, coucheP = -1, teinteP = [0.24, 0.20, 0.16];
    function choisirCouches() {
      var vu = [], i, k, N = carte.nature, t = sim.quadSol.N || {}, PR = {}, dispo = {}, L = carte.P ? carte.P.liste : [];
      for (i = 0; i < N.length; i++) vu[N[i]] = 1; if ((N = carte.natureFine)) for (i = 0; i < N.length; i++) vu[N[i]] = 1;
      /* ce que le détail fin ajoute de lui-même : roche nue, pierres, terre et herbe des fissures */
      [carte.roche || 0, t.pierrier, t.terre, t.herbe, t.gravier].forEach(function (n) { if (n !== undefined) vu[n] = 1; });
      (S.objets || []).forEach(function (b) { if (b.nature >= 0) vu[b.nature] = 1; }); L.forEach(function (p) { vu[p.nature] = 1; });
      PROCHES.forEach(function (p) { PR[p[0]] = p; });
      table.forEach(function (e) { (e.natures || []).forEach(function (n) { dispo[n] = e; }); });
      for (i = 0; i < 32; i++) if (vu[i] && dispo[i] && listeC.length < 16) { k = listeC.indexOf(dispo[i]); if (k < 0) { k = listeC.length; listeC.push(dispo[i]); } coucheDe[i] = k; } else coucheDe[i] = -1;
      if (!listeC.length) { listeC.push(table[0]); }
      for (i = 0; i < 32; i++) if (coucheDe[i] < 0) { k = 0; (PR[i] || []).some(function (n) { if (coucheDe[n] >= 0) { k = coucheDe[n]; return true; } return false; }); coucheDe[i] = k; }
      /* la paroi de ce pays (« paroi » dans matieres.json) : une couche de plus, qu’aucune nature n’appelle ; le nuanceur la pose sur la roche raide */
      table.some(function (e) { if ((e.paroi || []).indexOf(carte.roche || 0) < 0) return false; coucheP = listeC.length; teinteP = e.moyenne; listeC.push(e); return true; });
      NC = listeC.length; for (i = 0; i < 32; i++) coucheF[i] = coucheDe[i] | (dure(listeC[coucheDe[i]]) ? 16 : 0);
    }
    function travauxNatures() {
      /*
       * Quatre natures par point de texture, à quatre bits. Carte au mètre (relief à 50 cm, § 3.4) : un carré de deux nœuds sur deux. Carte à deux mètres : les quatre coins de la case.
       * Même taille, même mémoire ; quad-nature.js lit les deux de la même façon : la moitié de point où l’on tombe désigne le nœud.
       */
      var n = Math.round(COTE / 2) + 1, fine = carte.natureFine || null, g = fine ? 2 : 1, m = fine ? g * n - 1 : n, d = new Uint16Array(n * n), N;
      return [{ n: 1, f: function () { N = sansPistes(fine || carte.natureSol || carte.nature, m, fine ? 1 : 2); } }, { n: n, f: function (j) {
        var b = g * j < m - 1 ? m : 0, i, k = j * n, q = g * j * m, a;
        for (i = 0; i < n; i++, k++, q += g) { a = g * i < m - 1 ? 1 : 0; d[k] = coucheDe[N[q] & 31] | coucheDe[N[q + a] & 31] << 4 | coucheDe[N[q + b] & 31] << 8 | coucheDe[N[q + a + b] & 31] << 12; }
      } }, { n: 1, f: function () { var t = texture(d, n, n, THREE.RedIntegerFormat, THREE.UnsignedShortType, 'R16UI'); t.unpackAlignment = 2; U.uNat.value = envoyer(t); poste(fine ? 'natures au mètre' : 'natures à 2 m', n * n * 2); d = N = null; } }];
    }

    /*
     * La grille sans aucune piste : elles ont leur tracé. Un nœud de terre, d’empierré ou de goudron à moins d’un mètre et demi du bord d’une piste de cette nature prend celle d’un voisin
     * qui n’en est pas. L’herbe lointaine de quad-nature.js lit la même grille, mais son propre masque écarte déjà les pistes.
     */
    function sansPistes(src, n, pas) {
      var P = carte.P, N = src, L, k, q, i, j, r, t, l, dx, dz, ux, uz, liste, neuf, tour, m, v;
      if (!P || !P.x.length) return N;
      N = new Uint8Array(src); L = []; liste = [];
      for (k = 0; k < P.x.length - 1; k++) {
        if (P.q[k] !== P.q[k + 1]) continue;
        v = P.liste[P.q[k]].nature; r = Math.max(P.w[k], P.w[k + 1]) + 1.5; ux = P.x[k + 1] - P.x[k]; uz = P.z[k + 1] - P.z[k]; l = ux * ux + uz * uz + 1e-9;
        for (j = Math.max(0, Math.ceil((Math.min(P.z[k], P.z[k + 1]) - r) / pas)); j <= Math.min(n - 1, Math.floor((Math.max(P.z[k], P.z[k + 1]) + r) / pas)); j++)
          for (i = Math.max(0, Math.ceil((Math.min(P.x[k], P.x[k + 1]) - r) / pas)); i <= Math.min(n - 1, Math.floor((Math.max(P.x[k], P.x[k + 1]) + r) / pas)); i++) {
            q = j * n + i; if (N[q] !== v) continue;
            dx = pas * i - P.x[k]; dz = pas * j - P.z[k]; t = borne((dx * ux + dz * uz) / l, 0, 1); dx -= t * ux; dz -= t * uz;
            if (dx * dx + dz * dz < r * r) { N[q] = 255; liste.push(q); }
          }
      }
      for (tour = 0; tour < 12 && liste.length; tour++) {
        neuf = []; L.length = 0;
        for (m = 0; m < liste.length; m++) {
          q = liste[m]; i = q % n; v = i > 0 && N[q - 1] !== 255 ? N[q - 1] : q >= n && N[q - n] !== 255 ? N[q - n] : i < n - 1 && N[q + 1] !== 255 ? N[q + 1] : q < n * (n - 1) && N[q + n] !== 255 ? N[q + n] : 255;
          if (v === 255) neuf.push(q); else L.push(q, v);
        }
        for (m = 0; m < L.length; m += 2) N[L[m]] = L[m + 1];
        liste = neuf;
      }
      for (m = 0; m < liste.length; m++) N[liste[m]] = src[liste[m]];
      return N;
    }
    /*
     * Les pistes pour la carte graphique (voir G_PISTES) : un tronçon par point du tracé, deux là où la courbe s’écarte de sa corde de plus de trois centimètres ; et, tous les quatre mètres,
     * les deux plus proches. La teinte attend la photo (teinterPistes).
     */
    var pisT = null, pisN = 0, pisK = null, pisH = 0;
    function travauxPistes() {
      var P = carte.P, nb = P ? P.x.length : 0, g = Math.round(COTE / 4), G = new Uint16Array(g * g * 2), D1 = new Float32Array(g * g).fill(1e9), D2 = new Float32Array(g * g).fill(1e9), T = [], A, k;
      /* x, z du départ, x, z de l’arrivée, demi-largeurs, abscisse, piste, point d’origine, liaisons */
      function poser(x0, z0, x1, z1, w0, w1, s, q, k, lie) { T.push(x0, z0, x1, z1, w0, w1, s, q, k, lie); }
      function large(k) {                                      // un bout libre s’amincit et disparaît là où la fenêtre fine l’efface
        var l = P.liste[P.q[k]], s = P.s[k], t = l.longueur - s, b = 1;
        if (l.bout0 > 0 && s < l.bout0) b = lisse(0, l.bout0, s); if (l.bout1 > 0 && t < l.bout1) b *= lisse(0, l.bout1, t);
        return P.w[k] * lisse(0.30, 0.72, b);
      }
      function cellules(n, tour) {
        var o = n * 10, x0 = T[o], z0 = T[o + 1], ux = T[o + 2] - x0, uz = T[o + 3] - z0, w0 = T[o + 4], dw = T[o + 5] - w0, r = Math.max(w0, w0 + dw) + 5, l = ux * ux + uz * uz + 1e-9, i, j, dx, dz, t, c, d, p;
        for (j = Math.max(0, Math.floor((Math.min(z0, z0 + uz) - r) / 4)); j <= Math.min(g - 1, Math.floor((Math.max(z0, z0 + uz) + r) / 4)); j++)
          for (i = Math.max(0, Math.floor((Math.min(x0, x0 + ux) - r) / 4)); i <= Math.min(g - 1, Math.floor((Math.max(x0, x0 + ux) + r) / 4)); i++) {
            dx = i * 4 + 2 - x0; dz = j * 4 + 2 - z0; t = borne((dx * ux + dz * uz) / l, 0, 1); dx -= t * ux; dz -= t * uz; d = Math.sqrt(dx * dx + dz * dz) - w0 - dw * t; if (d > 5) continue;
            c = j * g + i;
            if (!tour) { if (d < D1[c]) { D1[c] = d; G[c * 2] = n + 1; } }
            else if (G[c * 2]) { p = (G[c * 2] - 1) * 10; if ((T[p + 7] !== T[o + 7] || Math.abs(T[p + 6] - T[o + 6]) > 14 + 2 * w0) && d < D2[c]) { D2[c] = d; G[c * 2 + 1] = n + 1; } }
          }
      }
      /*
       * L’humeur de la piste (les canaux de quad-sol.js), aux deux bouts de chaque tronçon, dans la seconde moitié de la table : le dessin tombe ainsi là où les roues trouvent vraiment les creux. Deux mots par bout,
       * quatre bits par valeur : bords gauche et droit, sinuosité, état, herbe au milieu, virage, ornières gauche et droite ; puis rigole, roche à nu, dévers, eau et, sur six bits, la seconde voie et la place de la rigole ; enfin sa rudesse : son état, sa pente, et un tirage par piste.
       */
      function humeur(q, s, x, z, ux, uz, A, i) {
        var l = P.liste[q], K = P.canaux, b = Math.floor(2 * s), c = (P.c0[q] + b) * 22, u = 2 * s - b, H = [], k, nG = carte.nG, ng = carte.G.length / (nG * nG), a, d, p, v, w = l.largeur / 2, L = [], mou, vase, r, e = [];
        function al(k) { var v = Math.sin((q + 1) * k + nG) * 43758.5453; return v - Math.floor(v); }
        function mot(v, d) { return Math.round(borne(v, 0, 1) * 15) << d; }
        for (k = 0; k < 22; k++) H[k] = (K[c + k] * (1 - u) + K[c + 22 + k] * u) / 255;
        a = borne(x / 8, 0, nG - 1.001); b = borne(z / 8, 0, nG - 1.001); p = Math.floor(a); v = Math.floor(b); a -= p; b -= v; c = (v * nG + p) * ng;
        for (k = 5; k < 8; k++) L[k] = (carte.G[c + k] * (1 - a) + carte.G[c + ng + k] * a) * (1 - b) + (carte.G[c + nG * ng + k] * (1 - a) + carte.G[c + nG * ng + ng + k] * a) * b;
        p = Math.abs(L[5] * ux + L[6] * uz); mou = lisse(0.50, 0.80, H[15]); vase = lisse(0.12, 0.80, H[16]);
        for (k = 0; k < 2; k++) {
          if (l.importance === 0) e[k] = 0.02 + 0.08 * H[2]; else if (l.importance === 2) e[k] = 0.012 + 0.050 * H[2];
          else { r = 0.15 + 0.85 * lisse(0.33, 0.47, H[18 + k]); r += (1 - r) * Math.max(mou, vase); e[k] = Math.min(0.17, (0.032 + 0.112 * H[2]) * (0.5 + H[5 + k]) * r + 0.04 * mou); e[k] += (0.15 - e[k]) * vase; }
        }
        d = l.importance === 2 ? 0.9 * lisse(0.35, 0.85, 0.55 * H[7] + 0.55 * al(78.233) - 0.12 * (w - 1.3)) : lisse(0.42, 0.92, H[7]);
        r = L[7] > 0.10 ? 0.035 - 0.10 * (1 - lisse(0.10, 0.55, L[7])) - 0.10 * H[11] - (l.importance === 2 ? 0.25 * lisse(1.9, 2.6, w) : 0) + (carte.roche === 1 ? 0.05 : 0) : -1;
        A[i] = (mot(H[0], 0) | mot(H[1], 4) | mot(H[3], 8) | mot(H[2], 12) | mot(d, 16) | mot(H[20], 20) | mot(e[0] / 0.17, 24) | mot(e[1] / 0.17, 28)) >>> 0;
        A[i + 1] = (mot(lisse(0.045, 0.17, p) * lisse(0.36, 0.72, H[8]), 0) | mot(0.8 * lisse(-0.08, 0.035, r), 4) | mot(0.5 + (L[6] * ux - L[5] * uz), 8) | mot(H[21] * (0.45 + 0.75 * H[2]) + 0.4 * lisse(0.5, 0.85, H[15]), 12) | Math.round(H[14] * 63) << 16 | Math.round(H[9] * 63) << 22 | mot(0.10 + 0.55 * al(37.719) + 0.30 * H[2] + 1.5 * Math.max(0, p - 0.05), 28)) >>> 0;
      }
      function humeurs(n) {      // l’arrivée d’un tronçon est le départ du suivant : calculée une fois, sans marche entre les deux
        var o = n * 10, i = 2048 * pisH + n * 4, u = T[o + 2] - T[o], v = T[o + 3] - T[o + 1], l = Math.sqrt(u * u + v * v) + 1e-9;
        humeur(T[o + 7], T[o + 6], T[o], T[o + 1], u / l, v / l, A, i); if (n && T[o + 9] & 1) { A[i - 2] = A[i]; A[i - 1] = A[i + 1]; }
        if (!(T[o + 9] & 2)) humeur(T[o + 7], T[o + 6] + l, T[o + 2], T[o + 3], u / l, v / l, A, i + 2);
      }
      return [{ n: 1, f: function () {
        var H = P && P.t, x, z, l, a, b, u, v, lie, m;
        for (k = 0; k < nb - 1 && T.length < 650000; k++) {
          if (P.q[k] !== P.q[k + 1]) continue;
          u = P.x[k + 1] - P.x[k]; v = P.z[k + 1] - P.z[k]; l = Math.sqrt(u * u + v * v); if (l < 0.02 || l > 5) continue;
          lie = (k > 0 && P.q[k - 1] === P.q[k] ? 1 : 0) | (k < nb - 2 && P.q[k + 2] === P.q[k] ? 2 : 0); a = H ? (H[4 * k] - H[4 * k + 2]) * l / 8 : 0; b = H ? (H[4 * k + 1] - H[4 * k + 3]) * l / 8 : 0;
          if (a * a + b * b > 0.0009 || l > 2.5) {
            x = P.x[k] + u / 2 + a; z = P.z[k] + v / 2 + b; m = (large(k) + large(k + 1)) / 2;
            poser(P.x[k], P.z[k], x, z, large(k), m, P.s[k], P.q[k], k, lie & 1 | 2); poser(x, z, P.x[k + 1], P.z[k + 1], m, large(k + 1), (P.s[k] + P.s[k + 1]) / 2, P.q[k], k, 1 | lie & 2);
          } else poser(P.x[k], P.z[k], P.x[k + 1], P.z[k + 1], large(k), large(k + 1), P.s[k], P.q[k], k, lie);
        }
        pisN = T.length / 10;
      } }, { n: 40, f: function (i) { for (var n = Math.floor(i * pisN / 40), f = Math.floor((i + 1) * pisN / 40); n < f; n++) cellules(n, 0); } },
      { n: 40, f: function (i) { for (var n = Math.floor(i * pisN / 40), f = Math.floor((i + 1) * pisN / 40); n < f; n++) cellules(n, 1); } },
      { n: 1, f: function () {
        var h = Math.max(1, Math.ceil(pisN / 512)), n, o, i, x0, z0, s, l, t;
        pisH = h; A = pisT = new Uint32Array(2048 * (2 * h + 4 * MARES.length)); pisK = new Uint16Array(pisN);
        for (n = 0; n < pisN; n++) {
          o = n * 10; i = n * 4; l = P.liste[T[o + 7]]; x0 = Math.round(T[o] * 200); z0 = Math.round(T[o + 1] * 200); s = Math.round(T[o + 6] * 25); pisK[n] = T[o + 8];
          A[i] = (x0 | borne(Math.round(T[o + 2] * 200) - x0 + 512, 0, 1023) << 19 | (T[o + 9] & 1) << 29 | (T[o + 9] >> 1) << 30) >>> 0; A[i + 1] = (z0 | borne(Math.round(T[o + 3] * 200) - z0 + 512, 0, 1023) << 19 | l.importance << 29) >>> 0;
          A[i + 2] = (borne(Math.round(T[o + 4] * 50), 0, 511) | borne(Math.round(T[o + 5] * 50), 0, 511) << 9 | (s >> 4) << 18) >>> 0; A[i + 3] = ((s & 15) << 28 | coucheDe[l.nature & 31] << 24) >>> 0;
        }
        t = texture(G, g, g, THREE.RGIntegerFormat, THREE.UnsignedShortType, 'RG16UI'); t.unpackAlignment = 4; U.uPisG.value = envoyer(t); poste('pistes', g * g * 4 + A.length * 4); G = D1 = D2 = null;
      } },
      { n: 40, f: function (i) { for (var n = Math.floor(i * pisN / 40), f = Math.floor((i + 1) * pisN / 40); n < f; n++) humeurs(n); if (i === 39) T = null; } }];
    }
    /*
     * Les mares de boue de la partie (S.bourbiers). La fenêtre fine ne va qu’à dix-sept mètres de la machine : au-delà, rien ne disait qu’il y avait là une mare. Chacune est donc relevée une fois, au chargement, là où la
     * physique l’a creusée, et rangée au bout de la table des pistes : pas une image de plus à lire. Une case par point ; r : écart au bord de la boue, v : hauteur d’eau, b : creux ; dans chacun, ses quatre coins, huit
     * bits chacun : une seule lecture, et le nuanceur les mêle (qMare).
     * La physique en fait une cuvette presque plate, où l’eau se perdait en miettes : le relevé la range dans les deux ornières de ceux qui sont passés avant nous et dans quelques creux, sur un gros tiers de la mare, et
     * étire la boue en langues dans l’axe des roues, à l’entrée et à la sortie. Ce n’est que de l’image : les roues, elles, lisent toujours la physique.
     */
    var MARES = (S.bourbiers || []).slice(0, 4).map(function (t) {
      var c = (t.cap || 0) * Math.PI / 180, r = (t.r || 2) + 1.1, l = Math.max(t.L || 0, 2 * (t.r || 2)) / 2 + 1.3, p = Math.max(0.12, Math.sqrt(4 * r * l / 1900)), a, b;
      while ((a = Math.ceil(2 * r / p)) * (b = Math.ceil(2 * l / p)) > 2048) p *= 1.01;
      return { x: t.x, z: t.z, c: Math.cos(c), s: Math.sin(c), L: l - 1.3, pas: p, a: a, b: b, u: a * p / 2, v: b * p / 2 };
    });
    function travauxMares() {
      var l = [];
      function hasard(i, j) { var s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); }
      function vague(x, z) { var i = Math.floor(x), j = Math.floor(z), u = lisse(0, 1, x - i), v = lisse(0, 1, z - j); return (hasard(i, j) * (1 - u) + hasard(i + 1, j) * u) * (1 - v) + (hasard(i, j + 1) * (1 - u) + hasard(i + 1, j + 1) * u) * v; }
      MARES.forEach(function (M, q) {
        var a = M.a + 1, b = M.b + 1, H = new Float32Array(a * b), N = new Uint8Array(a * b), AX = new Float32Array(b), o = { h: 0, t: 0, m: 0, tasse: 0, objet: -1 };
        function en(H, i, j) { i = borne(i, 0, a - 1.001); j = borne(j, 0, b - 1.001); var m = Math.floor(i), n = Math.floor(j), k = n * a + m; i -= m; j -= n; return (H[k] * (1 - i) + H[k + 1] * i) * (1 - j) + (H[k + a] * (1 - i) + H[k + a + 1] * i) * j; }
        l.push({ n: b, f: function (j) {
          var i, k = j * a, u, v = j * M.pas - M.v, x = M.x - v * M.s, z = M.z + v * M.c, g = S.pistePres(x, z, 6, {}); if (g) AX[j] = (g.x - M.x) * M.c + (g.z - M.z) * M.s;      // où passe l’axe de la piste dans cette rangée
          for (i = 0; i < a; i++, k++) { u = i * M.pas - M.u; S.sonde(x + u * M.c, z + u * M.s, o); H[k] = o.h - S.base(x + u * M.c, z + u * M.s); N[k] = o.t === 9 ? 1 : 0; }
        } }, { n: 1, f: function () {
          var B = [], D = new Float32Array(a * b), C = new Float32Array(a * b), E = new Float32Array(a * b), Y = [], i, j, k, m, d, e, w, h, n, g, r, x, z, or, A = pisT, R = [D, E, C];
          for (j = 0, k = 0; j < b; j++) for (i = 0; i < a; i++, k++) { if (i && N[k] !== N[k - 1]) B.push(i - 0.5, j); if (j && N[k] !== N[k - a]) B.push(i, j - 0.5); }
          for (j = 0, k = 0; j < b; j++) for (i = 0; i < a; i++, k++) {
            for (m = 0, d = 1e9; m < B.length; m += 2) { e = (i - B[m]) * (i - B[m]) + (j - B[m + 1]) * (j - B[m + 1]); if (e < d) d = e; }
            D[k] = (N[k] ? -1 : 1) * Math.min(2, Math.sqrt(d) * M.pas); x = M.x + (i * M.pas - M.u) * M.c - (j * M.pas - M.v) * M.s; z = M.z + (i * M.pas - M.u) * M.s + (j * M.pas - M.v) * M.c;
            for (m = 0, d = e = 0; m < 8; m++) { w = m * 0.7854; g = Math.cos(w) / M.pas; r = Math.sin(w) / M.pas; d += en(H, i + g * 0.30, j + r * 0.30); e += en(H, i + g * 0.81, j + r * 0.81); }
            C[k] = borne(0.5 + (d / 8 - H[k]) * 3 + (e / 8 - H[k]) * 1.6, 0, 1);
            w = Math.abs(Math.abs(i * M.pas - M.u - AX[j] + 0.22 * (vague(z * 0.8, x * 0.8) - 0.5)) - 0.52); or = 1 - lisse(0.08, 0.34, w);
            D[k] += 1.05 * (vague(x * 0.5 + 7, z * 0.5) - 0.45) + 0.60 * (vague(x * 1.3 + 7, z * 1.3) - 0.5) - 0.85 * or * lisse(1.5, 0, Math.abs(D[k])) * (0.4 + 1.2 * vague(x * 0.5, z * 0.5 + 3));
            E[k] = 0.25 * H[k] + 0.05 * d + 0.04375 * e - 0.050 * or - 0.060 * (vague(x * 1.1, z * 1.1) - 0.5) + 0.10 * lisse(-0.45, -0.05, D[k]); if (D[k] < -0.2) Y.push(E[k]);
          }
          Y.sort(function (a, b) { return a - b; }); h = Y.length ? Y[Math.floor(Y.length * 0.38)] : -9; z = 2048 * (2 * pisH + 4 * q);
          for (k = 0; k < a * b; k++) { D[k] = Math.round(borne(D[k] + 2, 0, 4) * 63.75); C[k] = Math.round(C[k] * 255); E[k] = Math.round(borne(0.5 + (h - E[k]) / 0.24, 0, 1) * 255); }
          for (j = 0; j < M.b; j++) for (i = 0; i < M.a; i++) for (n = 0; n < 3; n++) { k = j * a + i; g = R[n]; A[z + (j * M.a + i) * 4 + n] = (g[k] | g[k + 1] << 8 | g[k + a] << 16 | g[k + a + 1] << 24) >>> 0; }
          g = S.pistePres(M.x, M.z, 8, {}) || { s: 0, ecart: 0 }; U.uMare.value[q].set(M.x - X0, M.z - Z0, M.c, M.s); U.uMareD.value[q].set(M.pas, M.a, M.b, 2 * pisH + 4 * q); U.uMareE.value[q].set(g.ecart, g.s, M.L, (M.v + 14) * (M.v + 14)); H = N = null;
        } });
      });
      return l;
    }
    /*
     * La couleur de chaque piste, lue sur la photo au plus près de l’axe, et lissée sur une vingtaine de mètres : ce qui est sombre (l’ombre d’un pin) ou sous un arbre ne compte presque pas.
     * Faute de mieux, la teinte de sa matière dans ce pays. D’un tronçon à l’autre, la teinte glisse : la moindre marche se verrait comme un trait en travers de la piste.
     */
    function teinterPistes(img) {
      var P = carte.P, nb = P ? P.x.length : 0, C = new Float32Array(nb * 4), L = img.width, H = 256, c = document.createElement('canvas'), g, b, k, d, e = L / COTE, x, y, q, m, na = Math.round(COTE / 4) + 1, v = [0, 0, 0], M = U.uMatM.value, r, i, j, w, lm, h, t = [0, 0, 0], A = pisT, z;
      function lin(v) { v /= 255; return v * (v * (v * 0.305306011 + 0.682171111) + 0.012522878); }
      if (nb) {
        c.width = L; c.height = H; g = c.getContext('2d', { willReadFrequently: true });
        for (b = 0; b * H < img.height; b++) {
          g.clearRect(0, 0, L, H); g.drawImage(img, 0, -b * H); d = null;
          for (k = 0; k < nb; k++) {
            y = Math.floor(P.z[k] * e); if (y < b * H || y >= (b + 1) * H) continue;
            if (!d) d = g.getImageData(0, 0, L, H).data;
            x = borne(Math.floor(P.x[k] * e), 0, L - 1); q = ((y - b * H) * L + x) * 4; v[0] = lin(d[q]); v[1] = lin(d[q + 1]); v[2] = lin(d[q + 2]); courber(v);
            w = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; w = lisse(0.05, 0.16, w) * (1 - 0.95 * lisse(8, 22, carte.arbres[Math.round(P.z[k] / 4) * na + Math.round(P.x[k] / 4)])) * (1 - 0.97 * lisse(0.015, 0.10, (2 * v[1] - v[0] - v[2]) / (v[0] + v[1] + v[2] + 1e-4))) + 1e-4;
            C[k * 4] = v[0] * w; C[k * 4 + 1] = v[1] * w; C[k * 4 + 2] = v[2] * w; C[k * 4 + 3] = w;
          }
        }
        c.width = 1;
      }
      /* la photo, surexposée sur les pistes, dit ce qui change de l’une à l’autre, pas leur couleur : une matière qui a la sienne dans ce pays (moyennes, § 3.2) la garde en moyenne */
      var moyP = {}, np, mt, fo, TT = new Float32Array(pisN * 3), U3;
      for (k = 0; k < nb; k++) { np = moyP[P.liste[P.q[k]].nature] = moyP[P.liste[P.q[k]].nature] || [0, 0, 0, 1e-6]; for (h = 0; h < 4; h++) np[h] += C[k * 4 + h]; }
      for (z = 0; z < pisN; z++) {
        k = pisK[z]; i = z * 4; q = P.q[k]; m = M[(A[i + 3] >>> 24) & 15]; r = [0, 0, 0, 0];
        for (j = Math.max(0, k - 9); j <= Math.min(nb - 1, k + 10); j++) if (P.q[j] === q) { w = 1 - Math.abs(j - k - 0.5) / 10.5; for (h = 0; h < 4; h++) r[h] += C[j * 4 + h] * w; }
        w = lisse(0.25, 1.8, r[3]) * (P.liste[q].nature === 10 ? 0.6 : 0.9); lm = 0.2126 * m.x + 0.7152 * m.y + 0.0722 * m.z; x = (0.2126 * r[0] + 0.7152 * r[1] + 0.0722 * r[2]) / r[3]; y = borne(x, lm * 0.62, lm * 1.45) / x;
        if (P.liste[q].nature === 10) { x = borne(x * 0.72, lm * 0.62, lm * 0.95) / lm; r = [m.x * x, m.y * x, m.z * x, 1]; y = 1; }        // le goudron reste gris : la photo n’en règle que la clarté
        mt = (listeC[(A[i + 3] >>> 24) & 15] || {}).moyennes; mt = mt && mt[S.id];
        if (mt && r[3] > 1e-3) { np = moyP[P.liste[q].nature]; for (h = 0; h < 3; h++) r[h] = 0.80 * mt[h] * borne(r[h] / r[3] * np[3] / np[h], 0.62, 1.45); r[3] = 1; y = 1; }        // 0,80 : un gravier sec, poussière comprise ; à 0,35, la route blanchissait au soleil et tout le reste avait l’air brun
        fo = mt ? [0.80 * mt[0], 0.80 * mt[1], 0.80 * mt[2]] : [m.x, m.y, m.z]; for (h = 0; h < 3; h++) TT[z * 3 + h] = fo[h] + (r[h] / r[3] * y - fo[h]) * w;
      }
      for (j = 0; j < 2; j++) for (U3 = new Float32Array(TT), z = 0; z < pisN; z++) {
        q = P.q[pisK[z]]; t[0] = t[1] = t[2] = w = 0;
        for (k = Math.max(0, z - 4); k <= Math.min(pisN - 1, z + 4); k++) if (P.q[pisK[k]] === q) { w++; for (h = 0; h < 3; h++) t[h] += U3[k * 3 + h]; }
        for (h = 0; h < 3; h++) TT[z * 3 + h] = t[h] / w;
      }
      for (z = 0; z < pisN; z++) for (h = 0; h < 3; h++) A[z * 4 + 3] = (A[z * 4 + 3] | Math.round(Math.sqrt(borne(TT[z * 3 + h], 0, 1)) * 255) << 8 * h) >>> 0;
      t = texture(A, 512, A.length / 2048, THREE.RGBAIntegerFormat, THREE.UnsignedIntType, 'RGBA32UI'); t.unpackAlignment = 4; U.uPis.value = envoyer(t); pisT = pisK = null;
    }
    /* la même courbe que qCourbe (G_COULEUR), sur trois nombres */
    function courber(p) {
      var so = p[0] + p[1] + p[2] + 1e-4, v = 0.9 * lisse(0, 0.12, (2 * p[1] - p[0] - p[2]) / so) * (1 - 0.75 * lisse(0.33, 0.75, so)), r = p[0] * (1 + 0.10 * v), g = p[1] * (1 + 0.08 * v), b = p[2] * (1 - 0.34 * v), y;
      r /= 1 + 1.15 * r; g /= 1 + 1.15 * g; b /= 1 + 1.15 * b; y = 0.30 * r + 0.59 * g + 0.11 * b;
      p[0] = Math.max(0, y + (r - y) * 1.16) * 1.10; p[1] = Math.max(0, y + (g - y) * 1.16) * 1.10; p[2] = Math.max(0, y + (b - y) * 1.16) * 1.10;
    }

    /* ================================================================ matières : deux tableaux, assemblés couche par couche */
    var table = null, matA, matB, fines = null;                /* fines : la fiche « hd » du paquet, si les matières de la haute finesse servent */
    function mipsTableau(rt) {
      renderer.state.activeTexture(gl.TEXTURE0);
      renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(rt.texture).__webglTexture); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); renderer.state.unbindTexture();
    }
    /* roche, maçonnerie, bitume, bois : leur bord est net */
    function natureDe(e) { return (e.natures && e.natures.length ? e.natures : e.paroi || [])[0]; }
    function dure(e) { var n = natureDe(e); return e.dure === undefined ? n === 0 || n === 1 || (n >= 10 && n <= 12) : !!e.dure; }
    function minerale(e) { var n = natureDe(e); return n <= 5 || n === 10 || n === 11; }
    function tableau(l) {
      var t = garder(new THREE.WebGLArrayRenderTarget(l, l, NC, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false, depthBuffer: false, stencilBuffer: false }));
      var x = t.texture; x.minFilter = THREE.LinearMipmapLinearFilter; x.magFilter = THREE.LinearFilter; x.wrapS = x.wrapT = THREE.RepeatWrapping; x.generateMipmaps = false; x.anisotropy = Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy());
      return t;
    }
    function teinteDe(n) { var T = TEINTES[S.id]; return (T && T[n]) || TEINTES.partout[n] || null; }
    /*
     * L’image des reliefs fait soixante mégaoctets une fois dépliée : elle s’ouvre seule, les couleurs refermées, et en économe (les téléphones les plus courts) par bandes de deux rangées, l’une refermée avant que la suivante ne s’ouvre.
     */
    function ouvrirRelief(y) {
      var nom = 'matieres/relief.webp', h = 1040;
      function entiere() { return paquets.image(nom).then(function (i) { return { i: i, y: 0, h: 1e9 }; }); }
      if (!Q.eco || !paquets.blob || typeof createImageBitmap !== 'function') return entiere();
      y = Math.floor(y / h) * h;
      return paquets.blob(nom).then(function (b) { return createImageBitmap(b, 0, y, 4160, h, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }).then(function (i) { return { i: i, y: y, h: h }; }, entiere);
    }
    /* une couche de plus dans les tables du nuanceur : e, sa ligne de matieres.json ; h, ce qui la mesure (la même, ou sa fiche fine) ; g, le diviseur : couleur moyenne et clarté (ou creux) moyenne de la texture ; cl, la couleur du sol */
    function decrire(e, h, g, cl) {
      var n = natureDe(e), ru = h.rugosite === undefined ? 0.9 : h.rugosite;
      U.uMatP.value.push(new V4(1 / (h.taille || 2), h.relief || 0.02, (h.normale || 1) * (n === 10 ? 0.36 : 1), 0.25 + 0.75 * lisse(0.56, 0.72, ru)));
      U.uMatM.value.push(new V4(cl[0], cl[1], cl[2], e.semis === undefined ? SEMIS[n] || 0 : e.semis));
      U.uMatR.value.push(new V4(e.photo === undefined ? PHOTO[n] || 0.6 : e.photo, dure(e) ? 1 : 0, ru, minerale(e) ? 1 : 0));
      U.uMatG.value.push(new V4(Math.max(g[0], 0.004), Math.max(g[1], 0.004), Math.max(g[2], 0.004), g[3]));
    }
    function couleurDe(e) { var n = (e.natures || [])[0]; return (n === undefined ? null : teinteDe(n)) || (e.moyennes && e.moyennes[S.id]) || e.moyenne || null; }
    /* la haute finesse (§ 3.4) : deux tableaux déjà compressés et déjà réduits, dont on ne prend que les couches de ce terrain. Rend vrai si elle sert ; sinon, la base, exactement comme avant */
    function matieresFines() {
      var I = sim.quadImages, f = 'matieres/matieres-hd.bin';
      if (!I || !paquets.a || !paquets.a(f) || !I.gere(THREE, renderer)) return Promise.resolve(false);
      return paquets.tampon(f).then(function (t) {
        verifie();
        var P = I.lire(t), hd = P.fiche.hd, o = { depuis: Q.eco ? 1 : 0, aniso: Q.aniso, couches: listeC.map(function (e) { return hd[e.id] ? P.fiche.matieres.indexOf(e.id) : -1; }) };
        matA = garder(I.texture(THREE, renderer, P, 'couleur', o)); matB = garder(I.texture(THREE, renderer, P, 'relief', o));
        [matA, matB].forEach(function (x) { x.mipmaps.forEach(function (n) { n.data = null; }); });      /* tout est dans la carte graphique */
        listeC.forEach(function (e) { var h = hd[e.id]; decrire(e, h, h.moyenne.concat(h.creux), couleurDe(e) || h.moyenne); });
        U.uMatA.value = matA; U.uMatB.value = matB; fines = hd; poste('matières fines (' + NC + ')', matA.userData.octets + matB.userData.octets);
        return true;
      }).catch(function (e) {
        if (mort) throw e;
        [U.uMatP, U.uMatM, U.uMatG, U.uMatR].forEach(function (u) { u.value.length = 0; }); [matA, matB].forEach(function (x) { if (x) x.dispose(); }); matA = matB = fines = null;      /* la base repart de rien */
        if (root.console) root.console.warn('quad-decor : matières fines indisponibles', e); return false;
      });
    }
    /* les couleurs d’abord, leur image refermée, puis les reliefs : chacune n’écrit que ses canaux des deux tableaux, et les deux planches (seize et soixante mégaoctets) ne sont jamais dépliées ensemble */
    function assemblerMatieres(couleurs) {
      var c1 = document.createElement('canvas'), c2 = document.createElement('canvas'), g1, g2, t1, t2, ma, k, la = Q.matiere, i, lin;
      c1.width = c1.height = 512; c2.width = c2.height = 1024; g1 = c1.getContext('2d', { willReadFrequently: true }); g2 = c2.getContext('2d');
      function tx(c) { var t = new THREE.CanvasTexture(c); t.flipY = false; t.premultiplyAlpha = false; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; return t; }
      t1 = tx(c1); t2 = tx(c2); lin = function (v) { return v * (v * (v * 0.305306011 + 0.682171111) + 0.012522878); };
      matA = tableau(la); matB = tableau(la / 2);
      ma = matP(MAT_F, { uCoul: { value: t1 }, uGris: { value: t2 }, uPasM: { value: 1 }, uSeconde: { value: false } });
      k = 0;
      function bande() {
        if (k >= NC) return null; verifie();
        return ouvrirRelief(listeC[k].donnees[0][1]).then(function (R) {
          var n = 1, q; while (k + n < NC && (q = listeC[k + n].donnees[0][1]) >= R.y && q + 512 <= R.y + R.h) n++;
          return Promise.resolve().then(function () { verifie(); return derouler([{ n: n, f: function () { couche(R.i, R.y); } }]); }).then(function () { fermer(R.i); }, function (x) { fermer(R.i); throw x; });
        }).then(bande);
      }
      function peindre(k, a, b) {
        ma.uniforms.uPasM.value = 512 / la; ma.uniforms.uSeconde.value = false; passe(ma, matA, k, a);
        ma.uniforms.uPasM.value = 1024 / la; ma.uniforms.uSeconde.value = true; passe(ma, matB, k, b);
      }
      function couche(reliefs, y0) {
        for (var e = listeC[k], q = 0; q < 4; q++) g2.drawImage(reliefs, e.donnees[q][0], e.donnees[q][1] - y0, 512, 512, (q & 1) * 512, (q >> 1) * 512, 512, 512);
        t2.needsUpdate = true; peindre(k, [false, true, true, true], [false, false, true, true]); k++;
      }
      function teinter(k) {
        var e = listeC[k], d, r = 0, v = 0, b = 0, n = 0, g;
        g1.drawImage(couleurs, e.couleur[0], e.couleur[1], 512, 512, 0, 0, 512, 512);
        t1.needsUpdate = true; peindre(k, [true, false, false, false], [true, true, false, false]);
        /* la moyenne, telle que les plus petits niveaux de la texture la donneront */
        d = g1.getImageData(0, 0, 512, 512).data;
        for (i = 0; i < d.length; i += 20) { r += d[i]; v += d[i + 1]; b += d[i + 2]; n++; }
        r /= n * 255; v /= n * 255; b /= n * 255; g = [lin(r), lin(v), lin(b), r * 0.25 + v * 0.5 + b * 0.25];
        decrire(e, e, g, couleurDe(e) || g);
      }
      return derouler([{ n: NC, f: teinter }]).then(function () { fermer(couleurs); return bande(); }).then(function () {
        mipsTableau(matA); mipsTableau(matB); t1.dispose(); t2.dispose(); ma.dispose(); c1.width = c2.width = 1;
        U.uMatA.value = matA.texture; U.uMatB.value = matB.texture; poste('matières (' + NC + ')', NC * la * la * 4 * 1.3333 * 1.25);
      });
    }

    /*
     * La photo à 20 cm et le relief à 50 cm (quad-photo.js), si leur paquet est là. Ils se branchent à la création du terrain, jamais en pleine sortie : il faudrait recompiler le nuanceur du sol et refaire la photo de base,
     * et l’image s’arrêterait une demi-seconde. Un paquet qui arrive en route sert donc au départ suivant, comme les matières fines.
     */
    var photo = null, detail = Q.detail, vitX = 0, vitZ = 0, avX = 0, avZ = 0;
    function photoFine() {
      var I = sim.quadImages, f = 'cartes/' + S.id + '-photo-hd.bin'; if (!I || !sim.quadPhoto || !paquets.a || !paquets.blob || !paquets.a(f)) return null;
      return paquets.blob(f).then(I.lireBlob).then(function (P) {
        verifie(); photo = sim.quadPhoto.creer({ THREE: THREE, renderer: renderer, paquet: P, x0: X0, z0: Z0, qualite: nomQ, relief: carte.relief.fin ? carte.relief : null }); if (!photo) return;
        U.uReglage.value.x = detail = Math.min(Q.detail, 150);        // au-delà, la photo fine se passe des matières : huit lectures de moins par point
        var k, s = photo.stats(); for (k in photo.uniformes) U[k] = photo.uniformes[k]; poste('photo à 20, 40 et 80 cm', s.photo); if (s.relief) poste('relief à 50 cm', s.relief);
      }).catch(function (e) { if (parti()) throw e; if (root.console) root.console.warn('quad-decor : photo fine indisponible', e); });
    }
    /* la photo suit le véhicule, un peu en avance : sa vitesse se déduit de ses pas */
    function suivrePhoto(dt, ms) {
      var u = (sj.x - avX) / Math.max(dt, 1e-3), v = (sj.z - avZ) / Math.max(dt, 1e-3), k = Math.min(1, dt * 6); avX = sj.x; avZ = sj.z;
      if (dt <= 0 || u * u + v * v > 8100) vitX = vitZ = 0; else { vitX += (u - vitX) * k; vitZ += (v - vitZ) * k; } photo.maj(sj.x, sj.z, vitX, vitZ, ms, dt);
    }

    /* ================================================================ la photo : clarté, teinte, ouverture du ciel, bois ; sol sous les arbres */
    var rtPhoto, rtTeinte, matJour;
    function preparerPhoto(img) {
      var t = new THREE.Texture(img), a, ma, l = photo ? Q.photo * 0.75 : Q.photo, c = Q.chroma, na = Math.round(COTE / 4) + 1;
      t.flipY = false; t.premultiplyAlpha = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
      a = new THREE.DataTexture(carte.arbres, na, na, THREE.RedFormat, THREE.UnsignedByteType); a.minFilter = a.magFilter = THREE.LinearFilter; a.unpackAlignment = 1; a.needsUpdate = true;
      rtPhoto = cible2(l, l, THREE.RGFormat, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }); rtPhoto.texture.anisotropy = Math.min(Q.aniso * 2, renderer.capabilities.getMaxAnisotropy());
      rtTeinte = cible2(c, c, THREE.RGBAFormat, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }); rtTeinte.texture.anisotropy = Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy());
      ma = matP(CLARTE_F, { uImg: { value: t }, uTaille: { value: new V2(l, l) } }); passe(ma, rtPhoto); ma.dispose();
      ma = matP(TEINTE_F, { uImg: { value: t }, uArb: { value: a }, uTaille: { value: new V2(c, c) }, uCote: { value: COTE }, uRel: U.uRel, uRelU: U.uRelU }); passe(ma, rtTeinte); ma.dispose();
      if (sim.quadMaisons && sim.quadMaisons.pied && (carte.lesMurs || []).length) { ma = sim.quadMaisons.pied(THREE, COTE, X0, Z0, carte.lesMurs, S.base); passe(ma, rtTeinte, 0, [false, false, true, false], ma.userData.maille); ma.userData.maille.dispose(); ma.dispose(); }      // le ciel que les murs cachent au sol
      t.dispose(); a.dispose(); U.uPhoto.value = rtPhoto.texture; U.uTeinte.value = rtTeinte.texture;
      poste('photo : clarté et soleil', l * l * 2 * 1.3333); poste('photo : teinte, ciel, bois', c * c * 4 * 1.3333);
      solSousLesBois(img); teinterPistes(img); fermer(img);
    }
    /* la teinte des clairières, étendue sous les arbres et sous l’eau : moyennes de plus en plus larges, puis retour vers le fin */
    function solSousLesBois(img) {
      var n = Q.eco ? 256 : 512, c = document.createElement('canvas'), g, d, P = [], i, j, k, l, A = carte.arbres, EAU = carte.eau, na = Math.round(COTE / 4) + 1, s, h, p, q, w, z, x, y, r = new Uint8Array(n * n * 4);
      c.width = c.height = n; g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, n, n); d = g.getImageData(0, 0, n, n).data; c.width = 1;
      s = new Float32Array(n * n * 4);
      /* les cimes débordent de leur case, et la photo n’est pas prise tout à fait d’aplomb : le masque gagne une maille */
      A = new Uint8Array(na * na); for (j = 0; j < na; j++) for (i = 0; i < na; i++) { w = 0; for (y = Math.max(0, j - 1); y <= Math.min(na - 1, j + 1); y++) for (x = Math.max(0, i - 1); x <= Math.min(na - 1, i + 1); x++) { z = carte.arbres[y * na + x]; if (x !== i && y !== j) z *= 0.6; if (z > w) w = z; } A[j * na + i] = w; }
      /* l’ombre portée d’un bois ou d’un rocher, sur la photo, n’est pas la couleur du sol : ce qui est bien plus sombre que la moyenne à quarante mètres à la ronde ne compte pas non plus */
      var nm = n >> 3, mo = new Float32Array(nm * nm * 2), om = new Float32Array(n * n), po = new Float32Array(n * n), a, b, u, v;
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
        k = j * n + i; p = Math.min(na - 1, Math.round((j + 0.5) * COTE / n / 4)) * na + Math.min(na - 1, Math.round((i + 0.5) * COTE / n / 4));
        w = 1 - lisse(6, 14, A[p]); if (EAU && EAU[p] > -32768) w = 0; po[k] = w; q = ((j >> 3) * nm + (i >> 3)) * 2; k *= 4;
        mo[q] += (d[k] * 0.25 + d[k + 1] * 0.5 + d[k + 2] * 0.25) * (w + 0.02); mo[q + 1] += w + 0.02;
      }
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
        k = j * n + i; x = borne((i + 0.5) / 8 - 0.5, 0, nm - 1.001); y = borne((j + 0.5) / 8 - 0.5, 0, nm - 1.001); a = Math.floor(x); b = Math.floor(y); u = x - a; v = y - b; q = (b * nm + a) * 2;
        z = (mo[q] * (1 - u) + mo[q + 2] * u) * (1 - v) + (mo[q + nm * 2] * (1 - u) + mo[q + nm * 2 + 2] * u) * v; z /= (mo[q + 1] * (1 - u) + mo[q + 3] * u) * (1 - v) + (mo[q + nm * 2 + 1] * (1 - u) + mo[q + nm * 2 + 3] * u) * v;
        w = po[k]; p = k; k *= 4; om[p] = 1 - lisse(0.60, 0.86, (d[k] * 0.25 + d[k + 1] * 0.5 + d[k + 2] * 0.25) / Math.max(z, 1)); w *= 1 - 0.97 * om[p];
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
        p = Math.min(na - 1, Math.round((j + 0.5) * COTE / n / 4)) * na + Math.min(na - 1, Math.round((i - j * n + 0.5) * COTE / n / 4)); r[k + 3] = 255 * Math.max(lisse(6, 14, A[p]), om[i], EAU && EAU[p] > -32768 ? 1 : 0);
      }
      s = texture(r, n, n, THREE.RGBAFormat, THREE.UnsignedByteType, null, true); s.minFilter = THREE.LinearMipmapLinearFilter; s.generateMipmaps = true;
      U.uSolT.value = envoyer(s); poste('sol sous les bois', n * n * 4 * 1.3333);
    }

    /* ================================================================ le soleil : balayage des ombres, puis éclairement du lointain */
    var bal, texBal, vise = new V3(9, 9, 9), fait = new V3(9, 9, 9), bande = -1, jourSale = false;
    function creerSoleil() {
      var Q3 = sim.quadMaisons; bal = Balayage(NB, COTE / NB, hautB, unite, Q3 && Q3.inscrire ? Q3.inscrire(boisB, NB, COTE, X0, Z0, carte.lesMurs || [], S.base, 0.106) : boisB);      // les maisons portent ombre au loin, comme les bois
      texBal = texture(bal.sortie, NB, NB, THREE.RGBAFormat, THREE.UnsignedByteType, null, true); renderer.initTexture(texBal); U.uBal.value = texBal; poste('ombres du relief et des bois', NB * NB * 4);
      matJour = garder(matP(JOUR_F, { uRel: U.uRel, uRelU: U.uRelU, uTaille: { value: new V2(rtPhoto.width, rtPhoto.width) }, uCote: { value: COTE }, uTeinte: U.uTeinte, uBal: U.uBal, uLumDir: { value: fait }, uModele: m.uniformes.uModele, uModeleQ: U.uModeleQ }));
    }
    function envoyerBande(y, h) {
      renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(texBal).__webglTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, NB, h, gl.RGBA, gl.UNSIGNED_BYTE, bal.sortie, y * NB * 4); renderer.state.unbindTexture();
    }
    function finSoleil() {
      fait.copy(vise); U.uBalD.value.x = 0; U.uBalD.value.y = 0;
      var h = Math.sqrt(fait.x * fait.x + fait.z * fait.z) || 1e-6; U.uVers.value.set(fait.x / h, Math.max(fait.y, 0.01) / h, fait.z / h);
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
      var p = new Float32Array((N + 1) * (N + 1) * 3), ix = new Uint16Array(N * N * 6), i, j, k = 0, a, b, def = { Q_COUCHES: NC, Q_GOUDRON: coucheDe[10], Q_GRAVIER: coucheDe[3], Q_HERBE: coucheDe[7], Q_TERRE: coucheDe[6], Q_SABLE: coucheDe[5], Q_GALETS: listeC[coucheDe[4]].id === 'galets' ? coucheDe[4] : 99, Q_ROCHE: coucheDe[carte.roche || 0], Q_HUMEUR: pisH };
      if (coucheP >= 0) def.Q_PAROI = coucheP; def.Q_TEINTEP = 'vec3( ' + teinteP.map(function (v) { return v.toFixed(3); }).join(', ') + ' )';
      if (Q.eco) def.Q_ECO = 1; if (fines) def.Q_FINES = 1; if (photo) def.Q_PHOTO = 1; if (carte.natureFine) def.Q_FIN = 1;
      for (j = 0; j <= N; j++) for (i = 0; i <= N; i++) { p[k++] = i; p[k++] = j; p[k++] = 0; }
      for (j = 0, k = 0; j < N; j++) for (i = 0; i < N; i++) { a = j * (N + 1) + i; b = a + N + 1; ix[k++] = a; ix[k++] = b; ix[k++] = b + 1; ix[k++] = a; ix[k++] = b + 1; ix[k++] = a + 1; }
      geoS = garder(new THREE.InstancedBufferGeometry()); geoS.setAttribute('position', new THREE.BufferAttribute(p, 3)); geoS.setIndex(new THREE.BufferAttribute(ix, 1));
      vieux = new Float32Array(MAXC * 3); casesA = new THREE.InstancedBufferAttribute(new Float32Array(MAXC * 3), 3); casesA.setUsage(THREE.DynamicDrawUsage); geoS.setAttribute('aCase', casesA); geoS.instanceCount = 0;
      def.Q_DOS = coucheDe[listeC[coucheDe[4]].id === 'galets' ? 4 : 2];      // les pierres du dos et des bords des pistes : les galets de la grève, ou le pierrier
      if (Q.ombre) def.Q_FIXE = 1; if (U.uFine.value) def.Q_FINE = 1;
      if (MARES.length) { b = BOUES[S.id] || BOUES.partout; def.Q_MARES = MARES.length; def.Q_BOUE = coucheDe[9]; def.Q_VASE = 'vec3( ' + b[0].join(', ') + ' )'; def.Q_BOURBE = 'vec3( ' + b[1].join(', ') + ' )'; }
      a = 0; if (carte.eau) for (i = 0; i < carte.eau.length && !a; i++) if (carte.eau[i] > -32768) a = Math.round(Math.sqrt(carte.eau.length));
      if (a) { def.Q_EAU = 1; U.uEauN = { value: envoyer(texture(carte.eau, a, a, THREE.RedIntegerFormat, THREE.ShortType, 'R16I')) }; poste('niveau de la rivière', a * a * 2); }
      var u = uniformesDe(U_CIEL.concat(U_OMBRE, U_JOUR, ['uOurlet', 'uPays', 'uVers', 'uAutre', 'uFenH', 'uFenN', 'uFenL', 'uFenR', 'uSujet', 'uCouv', 'uFine', 'uFineP', 'uFineR', 'uFineM', 'uPhoto', 'uSolT', 'uBruit', 'uSemis', 'uNat', 'uPis', 'uPisG', 'uMatA', 'uMatB', 'uMatP', 'uMatM', 'uMatG', 'uMatR',
        'uReglage', 'uCorps', 'uCorpsD', 'uCorpsP', 'uLigne', 'uVoile', 'uLumDir', 'uLumCoul', 'uCielE', 'uSolE', 'uPluie', 'uTemps', 'uModele'], a ? ['uEauN', 'uLoin', 'uVent'] : [], MARES.length ? ['uMare', 'uMareD', 'uMareE'] : [], photo ? Object.keys(photo.uniformes) : []));
      u.uModele = U.uModeleQ;
      a = photo && photo.glsl; b = solF(m.glsl, a);
      /* seize lecteurs d’images au plus sur un iPhone : le bruit se lit alors dans la troisième couche du semis */
      if (a) b = b.replace(/\btexture(Grad|Lod|)\(\s*uBruit\s*,/g, 'qB$1(').replace('uniform mediump sampler2DArray uSemis;', '$& vec4 qB( const in vec2 u ) { return texture( uSemis, vec3( u, 2.0 ) ); } vec4 qBGrad( const in vec2 u, const in vec2 x, const in vec2 y ) { return textureGrad( uSemis, vec3( u, 2.0 ), x, y ); } vec4 qBLod( const in vec2 u, const in float l ) { return textureLod( uSemis, vec3( u, 2.0 ), l ); }');
      matS = garder(new THREE.ShaderMaterial({ uniforms: u, defines: def, vertexShader: solV(m.glsl, a), fragmentShader: b }));
      maille = new THREE.Mesh(geoS, matS); maille.frustumCulled = false; maille.matrixAutoUpdate = false; maille.renderOrder = 5; maille.name = 'sol'; scene.add(maille);
      racines = bornesN[NIVEAU_MAX].l + 2 * bordR; ordreR = new Int32Array(racines * racines); for (i = 0; i < ordreR.length; i++) ordreR[i] = i;      // avec celles de l’ourlet
    }
    /* ================================================================ l’ourlet : le pays continue au-delà du carré */
    /*
     * Au-delà du carré, nous n’avons que le relief commun, un nœud tous les 32 m, et une photo d’avion : la forêt s’arrêtait net sur une ligne droite, devant une colline nue. Le terrain fin continue donc sur OURLET mètres, plié sur
     * le bord : chaque point du dehors prend la photo, les bois, les matières, les pistes et les plantes du point du carré qui lui fait face. Les grandes formes restent les vraies ; seul le détail est reflété :
     *     hauteur( g ) = commun( g ) + a · ( relief( m ) − commun( m ) )          m : le reflet de g ; a : 1 au bord, 0 au bout, et 0 au niveau de la mer
     * Au bord, c’est le relief laser même ; au bout, le relief commun même : ni marche ni couture. Mêmes carreaux, même maille, même matière et même appel de dessin que le sol fin. Dessous, le relief commun descend de BAS mètres,
     * dans sa texture seulement : physique et grandes ombres gardent le vrai. Près de la mer il affleure au contraire le plan d’eau : c’est lui qui la dessine.
     */
    var NO = COTE / 32 + 2 * OURLET / 32 + 1, bordR = OURLET / (2 << NIVEAU_MAX), oC = null, oA = null, oB = null, oL = null, oP = null, cadres = [], cadreB = 0, cadreH = 0, hCommun = null;
    function creerOurlet() {
      var R = o.donnees.relief, Z = o.donnees.monde.zone, l = R.meta.l, h = R.meta.h, un = R.meta.unite, p = R.meta.pas, x0 = Math.round((X0 - Z.x0) / p), z0 = Math.round((Z0 - Z.z0) / p), n = NO, b = OURLET / 32, k = COTE / 32;
      var T = new Float32Array(n * n * 4), t = m.uniformes.uHaut.value, v = t.image.data, c = new Float32Array(v), w = t.image.width, zr = donM.monde.zone, u = Math.round((X0 - zr.x0) / p) - b, s = Math.round((Z0 - zr.z0) / p) - b, dh = THREE.DataUtils, i, j, q, d, a, e, f, y, mer;
      function brut(i, j) { return R.y[borne(z0 + j, 0, h - 1) * l + borne(x0 + i, 0, l - 1)] * un; }
      function demi(y) { return dh.fromHalfFloat(dh.toHalfFloat(y)); }                 // tel que la carte graphique le garde : au bout, l’ourlet et le relief commun doivent lire le même nombre
      function pli(i) { return i < 0 ? -i : i > k ? 2 * k - i : i; }
      function auBout(i, j) { return i === 0 || j === 0 || i === n - 1 || j === n - 1; }
      oC = new Float32Array(n * n); oA = new Float32Array(n * n); oB = new Float32Array(n * n); oL = lits(); oP = new Uint8Array(n * n);
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
        y = brut(i - b, j - b);
        if (y < 1.5 && !auBout(i, j) && m.distRivage(X0 + 32 * (i - b), Z0 + 32 * (j - b)) < -1) { y = v[(s + j) * w + u + i]; if (y >= 0) y = -40; }      // le relief commun vaut zéro en mer : le fond se lit dans sa texture
        oC[j * n + i] = auBout(i, j) ? demi(y) : y;
      }
      adoucir();
      function haut(i, j) { return i < 0 || j < 0 || i >= n || j >= n ? brut(i - b, j - b) : oC[j * n + i]; }
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
        q = j * n + i; e = i - b; f = j - b; d = 32 * Math.max(-e, e - k, -f, f - k); a = 1; y = 0;
        if (d > 0) { a = (1 - lisse(0, OURLET, d)) * (1 + (lisse(0, 12, oC[q]) - 1) * lisse(0, 60, d)); y = oC[q] - a * oC[(pli(f) + b) * n + pli(e) + b]; }
        oA[q] = a; T[q * 4 + 1] = a + (oP[q] ? 4 : 2 * oL[q]); oB[q] = T[q * 4] = y; T[q * 4 + 2] = (haut(i + 1, j) - haut(i - 1, j)) / 64; T[q * 4 + 3] = (haut(i, j + 1) - haut(i, j - 1)) / 64;
      }
      U.uOurlet.value = envoyer(texture(T, n, n, THREE.RGBAFormat, THREE.FloatType)); poste('ourlet', n * n * 16);
      /* le relief commun, dessous */
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
        y = oC[j * n + i]; mer = false;
        if (!auBout(i, j)) { for (f = -1; f < 2; f++) for (e = -1; e < 2; e++) if (oC[(j + f) * n + i + e] < 0) mer = true; y = demi(mer ? -0.05 : y - BAS); }
        c[(s + j) * w + u + i] = y;
      }
      t.image.data = c; t.needsUpdate = true; renderer.initTexture(t); t.image.data = v;
      /* ce que les carreaux de 32 à 512 m ont de plus bas et de plus haut */
      for (q = 4; q <= NIVEAU_MAX; q++) {
        p = cadres[q] = { l: (n - 1) >> (q - 4), b: b >> (q - 4), mi: null, ma: null }; p.mi = new Float32Array(p.l * p.l).fill(1e9); p.ma = new Float32Array(p.l * p.l).fill(-1e9); h = cadres[q - 1];
        if (!h) { for (j = 0; j < p.l; j++) for (i = 0; i < p.l; i++) { e = i - p.b; f = j - p.b; if (e >= 0 && f >= 0 && e < k && f < k) continue; encadrer(4, e, f); p.mi[j * p.l + i] = cadreB; p.ma[j * p.l + i] = cadreH; } }
        else for (j = 0; j < h.l; j++) for (i = 0; i < h.l; i++) { a = j * h.l + i; d = (j >> 1) * p.l + (i >> 1); if (h.mi[a] < p.mi[d]) p.mi[d] = h.mi[a]; if (h.ma[a] > p.ma[d]) p.ma[d] = h.ma[a]; }
      }
      choisirAutre();
      effacerLac(); chercherBouches();
    }
    /*
     * Une bouche : un endroit où une eau sort du carré, un tous les 64 m au plus. L’eau du dehors (eauDehors) reflète les rives de l’ourlet ; ce que les montagnes cachent du ciel plus loin, elle le tient de uLoin, relevé dans
     * huit directions depuis la bouche la plus proche de nous, quand elle change.
     */
    var bouches = [], bouche = -1;
    function chercherBouches() {
      var c, k, n, x, z, y; bouches.length = 0; bouche = -1;
      for (c = 0; c < 4; c++) for (k = 2, n = -99; k < COTE; k += 4) { x = X0 + (c === 0 ? 1 : c === 1 ? COTE - 1 : k); z = Z0 + (c === 2 ? 1 : c === 3 ? COTE - 1 : k); y = S.eau(x, z); if (y > -900 && k - n >= 64) { bouches.push(x, z, y); n = k; } }
    }
    function lointain(x, z) {
      var k, q = -1, d, e = 1e12, s, r, h;
      for (k = 0; k < bouches.length; k += 3) { d = (x - bouches[k]) * (x - bouches[k]) + (z - bouches[k + 1]) * (z - bouches[k + 1]); if (d < e) { e = d; q = k; } }
      if (q === bouche) return;
      for (bouche = q, k = 0; k < 8; k++) {
        for (s = 0, r = 420; r < 1600; r *= 1.9) { h = m.hauteur(bouches[q] + Math.cos(k * Math.PI / 4) * r, bouches[q + 1] + Math.sin(k * Math.PI / 4) * r) + 6 - bouches[q + 2]; s = Math.max(s, h / Math.sqrt(h * h + r * r)); }
        U.uLoin.value[k & 1].setComponent(k >> 1, s);
      }
    }
    /*
     * Une route ne grimpe pas tout droit. Reflétée, celle qui quitte le carré au pied d’un versant y montait à quarante ou cinquante pour cent : un toboggan. Jusqu’à PERDUE mètres du bord au moins, le pays se plie donc autour
     * d’elle, comme une toile tendue : elle ne monte plus que de dix pour cent, un chemin de terre de quinze. Plus loin, dès qu’il faudrait trancher de plus de quatre mètres, on la laisse, et le bois la prend, comme le lit
     * d’une rivière (voir lits) ; de même tout morceau de route que l’ourlet montrerait à plus d’un mètre sur quatre.
     */
    var PERDUE = 90;
    function auLarge(i, j) { var b = OURLET / 32, k = b + COTE / 32; return i > 0 && j > 0 && i < NO - 1 && j < NO - 1 && (i < b || j < b || i > k || j > k); }
    /* fait(P, piste) pour chaque route d’au moins 3,5 m que l’ourlet reflète : un point tous les quatre mètres (x, z, distance au bord, hauteur), depuis le bout le plus proche du bord */
    function parRoute(fait) {
      S.pistes.forEach(function (p) {
        var A = [], L = [], i, c, d, e, l, r = 0, x, z; if (p.largeur < 3.5) return;
        for (i = 0; i < p.pts.length - 2; i += 2) { d = p.pts[i + 2] - p.pts[i]; e = p.pts[i + 3] - p.pts[i + 1]; l = Math.sqrt(d * d + e * e); for (; r < l; r += 4) A.push(p.pts[i] - X0 + d * r / l, p.pts[i + 1] - Z0 + e * r / l); r -= l; }
        for (c = 0; c < 9; c++) for (i = 0; c !== 4 && i <= A.length; i += 2) {
          x = c % 3 ? c % 3 > 1 ? 2 * COTE - A[i] : A[i] : -A[i]; z = c > 2 ? c > 5 ? 2 * COTE - A[i + 1] : A[i + 1] : -A[i + 1]; d = Math.max(-x, x - COTE, -z, z - COTE);
          if (i < A.length && d < OURLET - 12) { L.push([x, z, d, entreNoeuds(oC, x, z) + (1 - lisse(0, OURLET, d)) * (S.base(X0 + A[i], Z0 + A[i + 1]) - entreNoeuds(oC, A[i], A[i + 1]))]); continue; }
          if (L.length > 6) { if (L[0][2] > L[L.length - 1][2]) L.reverse(); fait(L, p); } L = [];
        }
      });
    }
    function adoucir() {
      var n = NO, c = new Float32Array(n * n), D = new Float32Array(n * n), W = new Float32Array(n * n), F = new Uint8Array(n * n), w = [0, 0, 0, 0], T = [], i, j, k, q, x, z, a, e, s;
      for (j = 1; j < n - 1; j++) for (i = 1; i < n - 1; i++) F[j * n + i] = auLarge(i, j) ? 1 : 2;
      function v(p, q) { return c[F[p] > 1 ? q : p]; }         // le bord du carré ne retient pas la toile : relief d’ici et relief du reflet s’y compensent
      parRoute(function (L, p) {                               // celles qui sortent : de combien les trancher
        var y = L[0][3], pas = p.nature === 10 ? 0.24 : 0.48, i, e, h = 1e9; if (L[0][2] > 13) return;
        for (i = 0; i < L.length && i < h + 6; i++) { y = Math.min(L[i][3], y + pas); e = y - L[i][3]; if (h > 1e8 && e < -4 && L[i][2] > PERDUE) h = i; T.push(L[i][0], L[i][1], e * (1 - lisse(300, 480, L[i][2]))); }
      });
      for (s = 0; T.length && s < 120; s++) {                              // la toile : chaque nœud prend la moyenne de ses voisins, un peu moins ; puis les routes la tirent, chacune selon son poids en ce nœud
        for (j = 1; j < n - 1; j++) for (i = 1; i < n - 1; i++) { q = j * n + i; if (F[q] === 1) c[q] = 0.244 * (v(q - 1, q) + v(q + 1, q) + v(q - n, q) + v(q + n, q)); }
        D.fill(0); W.fill(0);
        for (k = 0; k < T.length; k += 3) {
          x = (T[k] + OURLET) / 32; z = (T[k + 1] + OURLET) / 32; i = Math.floor(x); j = Math.floor(z); x -= i; z -= j; q = j * n + i; w[0] = (1 - x) * (1 - z); w[1] = x * (1 - z); w[2] = (1 - x) * z; w[3] = x * z; e = T[k + 2];
          for (a = 0; a < 4; a++) e -= c[q + (a & 1) + (a >> 1) * n] * w[a];
          for (a = 0; a < 4; a++) { D[q + (a & 1) + (a >> 1) * n] += w[a] * e; W[q + (a & 1) + (a >> 1) * n] += w[a]; }
        }
        for (j = 1; j < n - 1; j++) for (i = 1; i < n - 1; i++) { q = j * n + i; if (W[q] > 0.3 && F[q] === 1) c[q] += 1.5 * D[q] / W[q]; }
      }
      for (q = 0; q < n * n; q++) oC[q] += c[q];
      D.fill(1e9); W.fill(1e9);                                // le pays une fois plié, ce qui reste trop raide est perdu, avec ce qui suit pour une route qui sort ; à chaque nœud, la plus proche décide : perdue (D) ou montrée (W)
      parRoute(function (L) {
        var N = L.length, H = new Uint8Array(N), sort = L[0][2] < 13, r = -99, i, a, e, u, v, A;
        for (i = 3; i < N && r < N; i++) { a = Math.min(i + 3, N - 1); e = (L[a][3] - L[i - 3][3]) / (4 * (a - i + 3)); if (L[i][2] > 45 && (e > 0.25 || e < (sort ? -0.35 : -0.25))) H.fill(1, i - r < 20 ? r : i - 3, r = sort ? N : i + 4); }
        for (i = 0; i < N; i++) for (A = H[i] ? D : W, a = 0; a < 4; a++) {
          u = Math.floor((L[i][0] + OURLET) / 32) + (a & 1); v = Math.floor((L[i][1] + OURLET) / 32) + (a >> 1); e = L[i][0] + OURLET - 32 * u; r = L[i][1] + OURLET - 32 * v; e = e * e + r * r; if (e < A[v * n + u]) A[v * n + u] = e;
        }
      });
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) if (D[j * n + i] < W[j * n + i] && auLarge(i, j)) oP[j * n + i] = 1;
      combler(W);
    }
    /* entre deux bois ainsi posés, une bande de moins de cent trente mètres ferait, de loin, un carré clair aux bords droits sur la crête : le bois la prend aussi, sauf près d’une route que l’on montre, et près du bord */
    function combler(W) {
      var n = NO, b = OURLET / 32 - 3, P = new Uint8Array(oP), i, j, k, q, d, l;
      for (k = 0; k < 2; k++) for (j = 1; j < n - 1; j++) for (d = -1, i = 1; i < n - 1; i++) {
        q = k ? i * n + j : j * n + i; if (!P[q]) continue; if (d > 0 && i - d > 1 && i - d < 6) for (l = d + 1; l < i; l++) { q = k ? l * n + j : j * n + l; if (W[q] > 1e8 && (l <= b || j <= b || l >= n - 1 - b || j >= n - 1 - b)) oP[q] = 1; } d = i;
      }
    }
    /*
     * Une rivière ne grimpe pas. Où le reflet de son lit, eau et galets, monterait sur un versant, l’ourlet montre un autre coin du pays, boisé, pris quelques carreaux de 32 m plus loin : un décalage par secteur (quatre de
     * 896 m sur chaque côté), celui qui trouve le plus d’arbres, le moins de routes et de roche nue. Le relief, lui, ne change pas. lits : 1 aux nœuds de l’ourlet dont le reflet est à moins de vingt mètres d’un lit.
     */
    function lits() {
      var k = COTE / 32, E = carte.eau, C = carte.nature, w = COTE / 4 + 1, l = COTE / 2 + 1, L = new Uint8Array((k + 1) * (k + 1)), r = new Uint8Array(NO * NO), b = OURLET / 32, i, j, u, v, n;
      function pli(i) { return i < 0 ? -i : i > k ? 2 * k - i : i; }
      for (n = 0; E && n < E.length && E[n] === -32768; n++);
      if (E && n < E.length) for (j = 0; j <= k; j++) for (i = 0; i <= k; i++) {
        n = 0; for (v = Math.max(0, j * 8 - 5); v <= Math.min(w - 1, j * 8 + 5); v += 2) for (u = Math.max(0, i * 8 - 5); u <= Math.min(w - 1, i * 8 + 5); u += 2) if (E[v * w + u] > -32768 || (C[v * 2 * l + u * 2] & 15) === 4) n++;
        if (n > 2) L[j * (k + 1) + i] = 1;
      }
      for (j = 0; j < NO; j++) for (i = 0; i < NO; i++) if (i < b || j < b || i > b + k || j > b + k) r[j * NO + i] = L[pli(j - b) * (k + 1) + pli(i - b)];
      return r;
    }
    function grimpe(gx, gz) {                                  // comme qCache
      var x = X0 + reflet(gx), z = Z0 + reflet(gz), r; if (entreNoeuds(oP, gx, gz) > 0.5) return true; if (entreNoeuds(oL, gx, gz) < 0.5) return false;
      r = S.base(x, z); return entreNoeuds(oB, gx, gz) + (entreNoeuds(oA, gx, gz) - 1) * r - Math.max(S.eau(x, z) - r, 4) > 1.5;
    }
    var detours = new Array(16);                                  // par secteur, de combien de carreaux vers l’est et vers le sud ; absent : rien à y cacher
    function secteur(gx, gz) {                                 // comme qAutre, dans les nuanceurs
      var a = Math.floor(gx / 32) * 32 + 16 - COTE / 2, b = Math.floor(gz / 32) * 32 + 16 - COTE / 2, v = Math.abs(a) > Math.abs(b);
      return (v ? a < 0 ? 0 : 4 : b < 0 ? 8 : 12) + borne(Math.floor((v ? b : a) * 4 / (COTE + 2 * OURLET)) + 2, 0, 3);
    }
    function autreDe(ci, cj) { return detours[secteur(ci * 32, cj * 32)]; }
    function choisirAutre() {
      var k = COTE / 32, w = COTE / 4 + 1, l = COTE / 2 + 1, P = new Float32Array(k * k), vus = [], i, j, d, e, u, v, n, s, V, m, a, b, c, f;
      for (j = 0; j < k; j++) for (i = 0; i < k; i++) { s = 0; for (v = 1; v < 8; v += 2) for (u = 1; u < 8; u += 2) { n = carte.nature[(j * 8 + v) * 2 * l + (i * 8 + u) * 2] & 15; s += Math.min(9, carte.arbres[(j * 8 + v) * w + i * 8 + u] / 8) - (n === 0 || n === 3 || n === 4 || n === 10 ? 12 : 0); } P[j * k + i] = s; }
      S.pistes.forEach(function (p) { for (var i = 0, a = -1, b; i < p.pts.length; i += 2) { b = borne(Math.floor((p.pts[i + 1] - Z0) / 32), 0, k - 1) * k + borne(Math.floor((p.pts[i] - X0) / 32), 0, k - 1); if (b !== a) P[a = b] -= 250; } });
      for (s = 0; s < 16; s++) vus.push([]);
      for (j = 0; j < NO - 1; j++) for (i = 0; i < NO - 1; i++) { u = i * 32 + 16 - OURLET; v = j * 32 + 16 - OURLET; if (u > 0 && v > 0 && u < COTE && v < COTE) continue; for (n = 0; n < 9; n++) if (grimpe(u + 15.5 * (n % 3 - 1), v + 15.5 * ((n / 3 | 0) - 1))) { vus[secteur(u, v)].push((reflet(v) >> 5) * k + (reflet(u) >> 5)); break; } }
      for (s = 0; s < 16; s++) {
        V = vus[s]; a = c = k; b = f = 0; m = -1e9; if (!V.length) continue;
        for (n = 0; n < V.length; n++) { i = V[n] % k; j = (V[n] - i) / k; a = Math.min(a, i); b = Math.max(b, i); c = Math.min(c, j); f = Math.max(f, j); }
        for (e = -c; e < k - f; e++) for (d = -a; d < k - b; d++) { for (n = v = 0, u = e * k + d; n < V.length; n++) v += P[V[n] + u]; if (v > m) { m = v; detours[s] = [d, e]; } }
        U.uAutre.value[s].set(detours[s][0] * 32, detours[s][1] * 32);
      }
      boiser(k);
    }
    /* le décor commun sème ses arbres d’après la carte des bois : là où l’ourlet montre l’autre coin du pays, elle prend le plus boisé des deux */
    function boiser(k) {
      var Z = o.donnees.monde.zone, M = boises && boises.meta, v, i, j, a, n, d, q, p; if (!M || M.pas !== 32) return; v = boises.v;
      for (j = 0; j < NO - 1; j++) for (i = 0; i < NO - 1; i++) {
        a = i - OURLET / 32; n = j - OURLET / 32; if (a >= 0 && n >= 0 && a < k && n < k || !(d = autreDe(a, n)) || !grimpe(a * 32 + 16, n * 32 + 16)) continue;
        q = boisDe((reflet(a * 32 + 16) >> 5) + d[0], (reflet(n * 32 + 16) >> 5) + d[1], 8); p = (Math.round((Z0 - Z.z0) / 32) + n) * M.l + Math.round((X0 - Z.x0) / 32) + a; if ((q & 63) > (v[p] & 63)) v[p] = q;
      }
    }
    /* Un lac de la carte commune sous l’ourlet : c’est lui qui le montre. L’eau du carré n’a plus à prendre, en approchant du bord, la couleur de l’autre (quad-effets.js, vLac). La mer reste. */
    function effacerLac() {
      var K = donM.rivage, M = K.meta, p = M.pas, Z = donM.monde.zone, a = Math.floor((X0 - OURLET - Z.x0) / p), b = Math.floor((Z0 - OURLET - Z.z0) / p), n = Math.ceil((COTE + 2 * OURLET) / p), c = new Uint8Array(n * n), i, j, y, vu = false;
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) { y = K.d[(b + j) * M.l + a + i]; if (y < M.zero + 12 && hCommun(Z.x0 + (a + i + 0.5) * p, Z.z0 + (b + j + 0.5) * p) > 3) { y = 255; vu = true; } c[j * n + i] = y; }
      if (vu) renderer.copyTextureToTexture(new THREE.Vector2(a, b), new THREE.DataTexture(c, n, n, THREE.RedFormat, THREE.UnsignedByteType), m.uniformes.uRivage.value);
    }
    /* un des trois tableaux ci-dessus au point (x, z), compté depuis le coin du carré */
    function entreNoeuds(T, x, z) {
      var a, b, q; x = (x + OURLET) / 32; z = (z + OURLET) / 32; a = Math.min(NO - 2, Math.floor(x)); b = Math.min(NO - 2, Math.floor(z)); q = b * NO + a; x -= a; z -= b;
      return (T[q] * (1 - x) + T[q + 1] * x) * (1 - z) + (T[q + NO] * (1 - x) + T[q + NO + 1] * x) * z;
    }
    function reflet(g) { return COTE - Math.abs(COTE - Math.abs(g)); }
    /* le sol tel qu’on le voit, partout : laser dans le carré, ourlet autour, relief commun au-delà */
    function terreA(x, z) {
      var gx = x - X0, gz = z - Z0, d = Math.max(-gx, gx - COTE, -gz, gz - COTE);
      return d <= 0 ? S.base(x, z) : d >= OURLET ? hCommun(x, z) : entreNoeuds(oB, gx, gz) + entreNoeuds(oA, gx, gz) * S.base(X0 + reflet(gx), Z0 + reflet(gz));
    }
    /* ce qu’un carreau de l’ourlet, d’au plus 32 m, a de plus bas (cadreB) et de plus haut (cadreH) ; puis tous, par la table */
    function encadrer(n, i, j) {
      var t = 2 << n, L = COTE / t, I = i < 0 ? -1 - i : i < L ? i : 2 * L - 1 - i, J = j < 0 ? -1 - j : j < L ? j : 2 * L - 1 - j, B = bornesN[n > 0 ? n : 1], q = n > 0 ? J * B.l + I : (J >> 1) * B.l + (I >> 1);
      var k, u, v, y, a, c0 = 1e9, c1 = -1e9, d0 = 1e9, d1 = -1e9, a0 = 1, a1 = 0;
      for (k = 0; k < 4; k++) {
        u = (k & 1) * t; v = (k >> 1) * t; y = entreNoeuds(oC, i * t + u, j * t + v); if (y < c0) c0 = y; if (y > c1) c1 = y;
        y = entreNoeuds(oC, I * t + u, J * t + v); if (y < d0) d0 = y; if (y > d1) d1 = y; a = entreNoeuds(oA, i * t + u, j * t + v); if (a < a0) a0 = a; if (a > a1) a1 = a;
      }
      d1 = B.mi[q] * unite + zero - d1; d0 = B.ma[q] * unite + zero - d0; cadreB = c0 + Math.min(a0 * d1, a1 * d1) - 1.7; cadreH = c1 + Math.max(a0 * d0, a1 * d0) + 1.7;
    }
    function cadrer(n, i, j) { var P = cadres[n], q; if (!P) { encadrer(n, i, j); return; } q = (j + P.b) * P.l + i + P.b; cadreB = P.mi[q]; cadreH = P.ma[q]; }

    /* un carreau de niveau n couvre 2 · 2ⁿ mètres ; il se partage quand la caméra ou le véhicule en est assez près */
    function carreau(n, i, j) {
      var B = bornesN[n > 0 ? n : 1], q = n > 0 ? j * B.l + i : (j >> 1) * B.l + (i >> 1), t = 2 * (1 << n), x0 = i * t, z0 = j * t, x1 = x0 + t, z1 = z0 + t, mi, ma, d, e, r, k, p, y;
      if (x0 < 0 || z0 < 0 || x0 >= COTE || z0 >= COTE) { cadrer(n, i, j); mi = cadreB; ma = cadreH; if (ma < 0) return; }      // tout entier sous la mer : le monde commun la dessine
      else { mi = B.mi[q] * unite + zero - 1.2; ma = B.ma[q] * unite + zero + 1.2; }
      d = x0 > ax ? x0 - ax : ax > x1 ? ax - x1 : 0; e = z0 > az ? z0 - az : az > z1 ? az - z1 : 0; r = d * d + e * e;
      y = r > couvD ? ma + 40 : ma;                            // les bois en relief dépassent
      for (k = 0; k < 16; k += 4) if (plans[k] * (plans[k] > 0 ? x1 : x0) + plans[k + 1] * (plans[k + 1] > 0 ? y : mi) + plans[k + 2] * (plans[k + 2] > 0 ? z1 : z0) + plans[k + 3] < 0) return;
      if (n > 0) {
        p = finesse * (1 << (n - 1)); p *= p; e = mi > ay ? mi - ay : ay > ma ? ay - ma : 0; r += e * e;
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
    var couvD = 0, finesse = Q.maille, visee = 1, allege = 1;
    function distR(r) { var t = 2 << NIVEAU_MAX, dx = (r % racines - bordR + 0.5) * t - ax, dz = (Math.floor(r / racines) - bordR + 0.5) * t - az; return dx * dx + dz * dz; }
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
      for (i = 0; i < ordreR.length; i++) carreau(NIVEAU_MAX, ordreR[i] % racines - bordR, Math.floor(ordreR[i] / racines) - bordR);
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
        } else { sue[s] = -1; for (j = -1; j < 2; j++) for (i = -1; i < 2; i++) aFaire[((b + j) & 7) << 3 | ((a + i) & 7)] = 1; }      // neuf : ses voisins aussi, les lisières débordent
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
      /*
       * Le plus proche bloc qui manque borne le rayon où la fenêtre fait foi. Un bloc que les roues retouchent ne manque pas : la carte graphique en montre encore l’état d’il y a une image ou deux. Il a compté un temps
       * comme manquant ; dans la boue, où l’on creuse sans cesse, tout le sol fin s’en allait et revenait quatre fois par seconde sous la machine, sur un vrai iPhone (son horloge, à la milliseconde, coupe les envois trop tôt).
       */
      dm = 25;
      for (j = 0; j < 8; j++) for (i = 0; i < 8; i++) {
        a = i0 + i; b = j0 + j; s = (b & 7) << 3 | (a & 7);
        if (F.tient(a, b) && sue[s] === F.qui[s]) continue;
        dx = a * 8 - bx; dx = dx > 0 ? dx : dx < -8 ? -8 - dx : 0; dz = b * 8 - bz; dz = dz > 0 ? dz : dz < -8 ? -8 - dz : 0; d = Math.sqrt(dx * dx + dz * dz) - 0.3;
        if (d < dm) dm = d;
      }
      /* la caméra et le véhicule ne sont pas forcément au centre : le bord de la fenêtre compte aussi */
      d = Math.min(bx - F.i0 * 0.125, F.i0 * 0.125 + 63.8 - bx, bz - F.j0 * 0.125, F.j0 * 0.125 + 63.8 - bz); if (d < dm) dm = d;
      if (dm < 0.01) dm = 0.01;
      return dm;
    }

    /* ================================================================ ombres proches : ce qui ne bouge pas, dans une carte refaite tous les quelques mètres */
    /*
     * La refaire coûte de vingt à cent trente mille triangles (le maquis de l’Estérel), trop pour une image : elle se refait par morceaux, quelques images durant, dans une seconde carte, qui prend la place de la première une fois finie.
     * Ce qui est d’un seul tenant (murs, obstacles) part avec le premier morceau ; les suites d’exemplaires (InstancedBufferGeometry : plantes et roches) se coupent où l’on veut. Un morceau tient dans ce que l’image laisse du budget :
     * on ne connaît alors que l’image d’avant, et BUDGET garde de quoi voir le champ s’ouvrir d’un coup sans passer trois cent mille. Cinq images au pire : deux à quatre mètres à pleine vitesse.
     * D’un coup la première fois, et quand on a sauté ailleurs ou à une autre heure (sous le rideau).
     * La carte se centre devant la machine, de ce que celle-ci parcourt en quatre dixièmes de seconde (quatre mètres au plus), et se refait dès que la machine en a passé le milieu de cinq mètres. La fenêtre où elle fait foi suit la
     * machine pas à pas (voir suivre) : une carte prend la place de l’autre sans que rien ne change à l’image. Quand la fenêtre sautait avec la carte, un bosquet entier s’allumait tous les neuf mètres.
     */
    var vides = 0, relance = 0, lampe, rtFixe, rtSuivante, mFixe = new M4(), lFixe = new V3(), lCours = new V3(), fixeSale = true, fx = 1e9, fz = 1e9, fy = 0, dr = new V3(), ha = new V3(), ce = new V3(), trans = new M4(), fixes = [], coupes = [], nFixes = 0;
    var sceneO = new THREE.Scene(), suites = [], nSuites = 0, rangS = 0, debutS = 0, enCours = false, BUDGET = 274000, OMBRE_MACHINE = 26000;
    /* autre : une carte de même taille, dont on reprend la couleur ; elle ne sert à personne, une seule suffit */
    function carteOmbre(l, format, type, autre) {
      var p = new THREE.DepthTexture(l, l, type); p.compareFunction = THREE.LessEqualCompare; p.minFilter = p.magFilter = THREE.LinearFilter;
      var rt = new THREE.WebGLRenderTarget(l, l, { format: format, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthTexture: p, depthBuffer: true, stencilBuffer: false });
      if (autre) { rt.texture = autre.texture; renderer.info.memory.textures--; }
      renderer.setRenderTarget(rt); renderer.setClearColor(0xffffff, 1); renderer.clear(); renderer.setRenderTarget(null);
      return rt;
    }
    function creerOmbres() {
      var so = m.lumiereSoleil, t = so.shadow.mapSize.x, cc = new THREE.Color(), al = renderer.getClearAlpha(); renderer.getClearColor(cc);
      if (so.castShadow) {                                     // la carte du monde commun, avec une profondeur que la carte graphique sait comparer
        if (so.shadow.map) so.shadow.map.dispose();
        /* seize bits, sur deux cents mètres au lieu de trois mille : les iPhone d’avant l’A17 ne savent pas adoucir une profondeur plus fine, l’ombre y avançait par marches de deux centimètres. La couleur ne sert à personne */
        so.shadow.map = carteOmbre(t, THREE.RedFormat, THREE.UnsignedShortType); so.shadow.map.texture.name = 'soleil.shadowMap'; poste('ombre des machines', t * t * 3);
        U.uFine.value = so.shadow.map.depthTexture; U.uFineP.value.set(1 / t, 0.012 / 200, 0, 0);
      }
      if (Q.ombre) {
        lampe = new THREE.DirectionalLight(0xffffff, 1); lampe.castShadow = true; lampe.shadow.mapSize.set(Q.ombre, Q.ombre);
        var c = lampe.shadow.camera; c.left = c.bottom = -Q.demi; c.right = c.top = Q.demi; c.near = 1; c.far = 200; c.updateProjectionMatrix();
        rtFixe = garder(carteOmbre(Q.ombre, THREE.RedFormat, THREE.UnsignedShortType)); rtSuivante = lampe.shadow.map = garder(carteOmbre(Q.ombre, THREE.RedFormat, THREE.UnsignedShortType, rtFixe));
        matOmbres = garder(matP('void main() { gl_FragColor = vec4( 0.0 ); }', {})); rtOmbres = cible2(1, 1, THREE.RGBAFormat);
        U.uFixe.value = rtFixe.depthTexture; U.uFixeP.value.set(1 / Q.ombre, 0.03 / 199, 0.12 / 199, 0); poste('ombres proches', Q.ombre * Q.ombre * 5);
      }
      renderer.setClearColor(cc, al);
    }
    function trier(ob) {
      if (!ob.isMesh && !ob.isPoints && !ob.isLine) return;
      if (ob.userData.fixe) { if (ob.geometry.isInstancedBufferGeometry) couper(ob); else { fixes[nFixes++] = ob; ob.castShadow = true; } } else if (ob.castShadow) { coupes.push(ob); ob.castShadow = false; }
    }
    /* une suite d’exemplaires, telle que la nature vient de la ranger : la même maille et la même matière, avec sa propre liste, où l’on recopie le morceau à dessiner */
    function couper(ob) {
      var d = ob.userData.morceau, s = ob.geometry, g, k, a, b, l;
      if (!(ob.layers.mask & 1) || !s.instanceCount) return; for (a = ob; a; a = a.parent) if (!a.visible) return;
      if (!d) {
        g = garder(new THREE.InstancedBufferGeometry()); l = [];
        for (k in s.attributes) {
          a = b = s.attributes[k];
          if (a.isInstancedBufferAttribute) { b = new THREE.InstancedBufferAttribute(new a.array.constructor(a.array.length), a.itemSize, a.normalized, a.meshPerAttribute); b.setUsage(THREE.DynamicDrawUsage); l.push([a, b, { start: 0, count: 0 }]); }
          g.setAttribute(k, b);
        }
        if (s.index) g.setIndex(s.index);
        d = ob.userData.morceau = new THREE.Mesh(g, ob.material); d.customDepthMaterial = ob.customDepthMaterial; d.castShadow = true; d.frustumCulled = d.matrixAutoUpdate = d.matrixWorldAutoUpdate = false; d.name = ob.name;
        d.userData.listes = l; sceneO.add(d);
      }
      d.matrixWorld.copy(ob.matrixWorld); d.visible = false; d.userData.n = s.instanceCount; d.userData.tri = (s.index || s.attributes.position).count / 3; suites[nSuites++] = d;
      ob.onAfterShadow();                                                                             // la nature n’allume ses suites que pour cette passe : les rendre éteintes, comme le ferait le moteur
    }
    var cfx = 0, cfz = 0, pfx = 0, pfz = 0, tf = 0;          // milieu de la carte montrée ; où était la machine, et quand, à la dernière carte commencée
    function ombresProches(camera, tout) {
      if (!Q.ombre) return;
      var k, r = U.uFixeR.value, saut = !r.w || Math.abs(bx - cfx) > 24 || Math.abs(bz - cfz) > 24 || (tout && Math.abs(fait.x - lFixe.x) + Math.abs(fait.y - lFixe.y) + Math.abs(fait.z - lFixe.z) > 0.03);
      if (enCours && saut && Math.abs(bx - fx) + Math.abs(bz - fz) > 1) enCours = false;               // on a sauté pendant qu’elle se refaisait
      if (vides && !enCours && ++relance > 20) fixeSale = true;                                        // la nature n’avait pas fini de planter : on recommence dans vingt images
      if (!enCours && (fixeSale || (bx - fx) * (bx - fx) + (bz - fz) * (bz - fz) > 25)) commencer(saut);
      if (!enCours) { suivre(r); return; }
      /* déjà dépensé dans cette image : la carte propre de la machine, 21 000 en poursuite, 38 000 en vue du pilote ; il reste l’ombre de la machine au sol, 4 200 */
      k = renderer.info.autoReset ? OMBRE_MACHINE : borne(renderer.info.render.triangles + 4200, OMBRE_MACHINE, 60000);
      do morceau(camera, saut ? 1e9 : borne(BUDGET - k - picT, 6500, 30000)); while (saut && enCours);
      if (!enCours) { k = rtFixe; rtFixe = rtSuivante; rtSuivante = lampe.shadow.map = k; U.uFixe.value = rtFixe.depthTexture; mFixe.copy(lampe.shadow.matrix); lFixe.copy(lCours); cfx = fx; cfz = fz; }
      suivre(r);
    }
    /* la fenêtre où la carte fait foi : sur la machine, et jamais hors de la carte ; k, son demi-côté, plus petit quand le soleil est bas */
    function suivre(r) {
      var k = Math.min(Q.demi * (0.55 + lFixe.y * 0.6), (0.93 * Q.demi - 6.5) / 0.87), d = 0.93 * Q.demi - 0.87 * k;
      r.set(cfx + borne(bx - cfx, -d, d), cfz + borne(bz - cfz, -d, d), k, 1);
    }
    function commencer(saut) {
      var L = fait, k, a, b, px;
      fixeSale = false; fx = bx; fz = bz; fy = by; lCours.copy(L);
      a = bx - pfx; b = bz - pfz; k = Math.sqrt(a * a + b * b); px = temps - tf; pfx = bx; pfz = bz; tf = temps;
      if (!saut && k > 0.5 && k < 24 && px > 0) { k = Math.min(4, 0.4 * k / px) / k; fx += a * k; fz += b * k; }
      vides = D.nature && D.nature.ombres ? D.nature.ombres(fx + X0, fz + Z0, Q.demi) | 0 : 0; relance = 0; for (k = 0; k < suites.length; k++) suites[k].visible = false;
      ce.set(fx + X0, fy, fz + Z0); ha.set(0, 1, 0); dr.crossVectors(ha, L).normalize(); ha.crossVectors(L, dr); px = 2 * Q.demi / Q.ombre;
      a = ce.dot(dr); b = ce.dot(ha); ce.addScaledVector(dr, Math.round(a / px) * px - a).addScaledVector(ha, Math.round(b / px) * px - b);
      lampe.target.position.copy(ce); lampe.position.copy(ce).addScaledVector(L, 100); lampe.target.updateMatrixWorld(); lampe.updateMatrixWorld();
      /* ce qui vient d’être posé n’a pas encore de matrice : le moteur ne les calcule qu’au rendu */
      scene.updateMatrixWorld(); nFixes = nSuites = rangS = debutS = 0; coupes.length = 0; scene.traverse(trier);
      enCours = true; premier = true;
    }
    var premier = false;
    /* libre : les triangles que ce morceau peut dépenser. Les listes sont courtes (vingt-quatre kilo-octets au plus) : elles partent entières, dans leurs propres tampons */
    function morceau(camera, libre) {
      var k, i, n, d, q, a, b;
      for (k = 0; k < nSuites; k++) suites[k].visible = false;
      while (rangS < nSuites && libre > 0) {
        d = suites[rangS]; q = d.userData; n = Math.min(q.n - debutS, Math.max(1, Math.floor(libre / q.tri)));
        for (k = 0; k < q.listes.length; k++) {
          a = q.listes[k][0]; b = q.listes[k][1]; i = n * a.itemSize; q.listes[k][2].count = i; if (!b.updateRanges.length) b.updateRanges.push(q.listes[k][2]); b.needsUpdate = true;
          while (i--) b.array[i] = a.array[debutS * a.itemSize + i];
        }
        d.geometry.instanceCount = n; d.visible = true; libre -= n * q.tri; debutS += n; if (debutS < q.n) break; rangS++; debutS = 0;
      }
      var au = renderer.shadowMap.autoUpdate, en = renderer.shadowMap.enabled; renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
      /* le moteur ne sait compiler un nuanceur d’ombre neuf (un feuillage, par exemple) que pendant un rendu : on s’abrite dans un dessin d’un seul point */
      cameraO = camera; matOmbres.colorWrite = false; toileOmbres = true; passe(matOmbres, rtOmbres); toileOmbres = false;
      renderer.shadowMap.autoUpdate = au; renderer.shadowMap.enabled = en;
      if (premier) { for (k = 0; k < nFixes; k++) fixes[k].castShadow = false; for (k = 0; k < coupes.length; k++) coupes[k].castShadow = true; coupes.length = 0; }
      premier = false; enCours = rangS < nSuites;
    }
    /* ce qui bouge et projette une ombre (véhicules, pilotes), recensé toutes les deux secondes ; à chaque image, le rectangle que cela couvre dans la carte d’ombres fine */
    var mobiles = [], recense = 0, boule = new THREE.Sphere();
    function recenser(ob) { if (ob.geometry && !ob.userData.fixe && (ob.castShadow || ob.boundingSphere && !ob.isInstancedMesh)) mobiles.push(ob); }      // une machine peut allumer son ombre plus tard
    function cadrerOmbres(so, dt) {
      var k, i, o, r = U.uFineR.value, c = so.shadow.camera, l = 1 / (c.right - c.left), h, e;
      recense -= dt; if (recense <= 0) { recense = 2; mobiles.length = 0; scene.traverse(recenser); }
      r.set(2, 2, -1, -1);
      for (k = 0; k < mobiles.length; k++) {
        o = mobiles[k]; for (i = o.castShadow ? o : null; i && i.visible; i = i.parent) if (i === scene) break; if (i !== scene) continue;
        if (o.isInstancedMesh || o.isSkinnedMesh) { r.set(0, 0, 1, 1); return; }                      // leur boule ne dit pas où ils sont : toute la carte
        if (!o.boundingSphere && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        o.updateWorldMatrix(true, false);                                                            // la place de cette image, non de la précédente : à cent à l’heure, un mètre
        boule.copy(o.boundingSphere || o.geometry.boundingSphere).applyMatrix4(o.matrixWorld); e = so.shadow.matrix.elements; h = boule.radius * l * 1.04 + 0.004; i = boule.center;
        o = e[0] * i.x + e[4] * i.y + e[8] * i.z + e[12]; i = e[1] * i.x + e[5] * i.y + e[9] * i.z + e[13];
        if (o - h < r.x) r.x = o - h; if (o + h > r.z) r.z = o + h; if (i - h < r.y) r.y = i - h; if (i + h > r.w) r.w = i + h;
      }
    }
    /*
     * Les autres machines (quad-modeles.js nomme les siennes « machine … »), recensées toutes les deux secondes ; un fantôme, qui ne reçoit aucune ombre, n’en a pas non plus. Les cinq plus proches de
     * la caméra ont la leur : le ciel qui manque sous la caisse et leur silhouette calculée, qui prend le relais au bord de la carte d’ombres du joueur (douze mètres), avant que celle-ci ne s’efface.
     * Sans cela, au loin, elles flottent. Quand la caméra s’éloigne du joueur, le monde commun élargit sa carte : un point y mesure 13 à 18 cm, l’ombre n’est plus qu’une tache, et tout se calcule.
     */
    function fine() { return U.uFine.value && m.lumiereSoleil.shadow.camera.right < 24 ? m.lumiereSoleil.shadow.matrix.elements : null; }
    var engins = [], mesures = new Float32Array(32), pris = new Uint8Array(16), recenseE = 0;
    function recenserEngins() {
      var l = scene.children, T = (sim.quadPhysique && sim.quadPhysique.VEHICULES) || {}, k, i, g, v; engins.length = 0;
      for (k = 0; k < l.length && engins.length < 16; k++) {
        g = l[k]; if (!g.name || g.name.indexOf('machine ') !== 0) continue;
        for (i = 0; i < g.children.length && !g.children[i].receiveShadow; i++) { /* on cherche une peau qui reçoive l’ombre */ }
        if (i === g.children.length) continue;
        v = (T[g.name.slice(8)] || {}).gabarit; mesures[engins.length * 2] = v ? v.L / 2 : 0.6; mesures[engins.length * 2 + 1] = v ? v.l / 2 : 1.05; engins.push(g);
      }
    }
    /* l’assiette de la machine n : ce dont s’élève, par mètre vers l’est et vers le sud, le plan où posent ses quatre roues ; puis 1 sur ses roues, 0 couchée ou sur le toit */
    function assiette(n, q) {
      var y = q ? 1 - 2 * (q.x * q.x + q.z * q.z) : 1, k = 1 / Math.max(y, 0.3);
      if (q) U.uCorpsP.value[n].set(2 * (q.w * q.z - q.x * q.y) * k, -2 * (q.y * q.z + q.w * q.x) * k, lisse(0.35, 0.75, y), 0); else U.uCorpsP.value[n].set(0, 0, 1, 0);
    }
    function autres(dt) {
      var C = U.uCorps.value, T = U.uCorpsD.value, n, k, j, g, q, d, pres, fx, fz, e = fine(), w;
      recenseE -= dt; if (recenseE <= 0) { recenseE = 2; recenserEngins(); }
      for (k = 0; k < engins.length; k++) { g = engins[k]; pris[k] = g.parent !== scene || !g.visible || !g.children.length || !g.children[0].visible || Math.abs(g.position.x - sj.x) + Math.abs(g.position.z - sj.z) < 0.8 ? 1 : 0; }
      for (n = 1; n < 6; n++) {
        pres = 19600; j = -1;
        for (k = 0; k < engins.length; k++) if (!pris[k]) { g = engins[k].position; fx = g.x - X0 - ax; fz = g.z - Z0 - az; d = fx * fx + fz * fz; if (d < pres) { pres = d; j = k; } }
        if (j < 0) { C[n].w = 0; continue; }
        pris[j] = 1; g = engins[j].position; q = engins[j].quaternion; fx = -2 * (q.x * q.z + q.w * q.y); fz = 2 * (q.x * q.x + q.y * q.y) - 1; d = Math.sqrt(fx * fx + fz * fz) || 1; w = 2;
        if (e) w = 1 + lisse(0.35, 0.42, Math.max(Math.abs(e[0] * g.x + e[4] * g.y + e[8] * g.z + e[12] - 0.5), Math.abs(e[1] * g.x + e[5] * g.y + e[9] * g.z + e[13] - 0.5)));
        /* une machine trop loin pour projeter son ombre dans la carte (voir quad-modeles) garde celle que le sol calcule : aucun instant sans l’une ou l’autre */
        assiette(n, q); q = engins[j].userData; q.calcul = engins[j].children[0].castShadow ? Math.max(0, (q.calcul || 0) - 4 * dt) : 1; w = Math.max(w, 1 + q.calcul);
        C[n].set(g.x - X0, g.y, g.z - Z0, w); T[n].set(-fz / d, fx / d, mesures[j * 2], mesures[j * 2 + 1]);
      }
    }
    var uneLampe = [], cameraO = null, matOmbres, rtOmbres, toileOmbres = false;
    /* le moteur efface la carte avant chaque passe : il ne le faut que pour la première */
    function dessinerOmbres() {
      if (!toileOmbres) return;
      var e = renderer.clear; if (premier) renderer.shadowMap.render(uneLampe, scene, cameraO);
      renderer.clear = rien; try { renderer.shadowMap.needsUpdate = true; renderer.shadowMap.render(uneLampe, sceneO, cameraO); } finally { renderer.clear = e; }
    }

    /* ================================================================ habiller : la même lumière et le même air pour tout ce qui est posé là */
    D.habiller = function (mat, opt) {
      if (!mat || (mat.userData && mat.userData.habille)) return mat;
      opt = opt || {};
      var P = THREE.Material.prototype, avant = mat.onBeforeCompile, cleAvant = mat.customProgramCacheKey, propre = avant && avant !== P.onBeforeCompile, additif = opt.additif || mat.blending === THREE.AdditiveBlending;
      var eclaire = !opt.sansOmbre && !!(mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial || mat.isMeshToonMaterial), G = m.glsl, fixe = eclaire && !!Q.ombre;
      var cle = 'quad|' + (opt.colle || 0) + '|' + (opt.dehors ? 'd' : '') + (opt.sommet ? 1 : 0) + (additif ? 1 : 0) + (eclaire ? 1 : 0) + (fixe ? 1 : 0) + '|';
      mat.onBeforeCompile = function (sh, r) {
        if (propre) avant.call(mat, sh, r);
        U_CIEL.concat(U_OMBRE, U_JOUR, 'uOurlet', 'uVers').forEach(function (n) { sh.uniforms[n] = U[n] || m.uniformes[n]; });
        var df = fixe ? '#define Q_FIXE\n' : '', v = df + 'varying vec3 vBrumeRel;\n', f = v, c = '\n  vBrumeRel = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n', fs, fin;
        if (opt.sommet || eclaire) v += G.uniformes + '\n' + G.brume + '\n';
        if (opt.sommet) { v += 'varying vec3 vBrumeT;\nvarying vec3 vBrumeC;\n'; f += 'varying vec3 vBrumeT;\nvarying vec3 vBrumeC;\n'; c += '  vBrumeT = mTraverse( vBrumeRel, uOeil.y ); vBrumeC = mCielDe( normalize( vBrumeRel ) ) * ( 1.0 - vBrumeT );\n'; }
        else f += G.uniformes + '\n' + G.brume + '\n';
        if (eclaire) {
          v += 'varying vec3 vJour;\nvarying vec3 vFixe;\nuniform mat4 uFixeM;\n' + G.ombreUniformes + '\n' + G.ombre + '\n' + G_JOUR_U + '\n' + (opt.dehors ? G_BORD : G_JOUR) + '\n';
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
          fs = fs.replace('#include <lights_fragment_maps>', '#if defined( RE_IndirectDiffuse )\n  irradiance = qCiel( irradiance ) * vJour.y;\n#endif\n' + THREE.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', '') + '\n#if defined( RE_IndirectSpecular )\n  radiance *= vJour.y;\n#endif\n');
          /* dans la nappe des phares, un brin ou une feuille vus par la tranche laissent passer la lumière : sans cette part, une touffe sur deux y restait noire */
          fs = fs.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  { vec3 le = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * PI / max( vec3( 0.004 ), diffuseColor.rgb ); float lo = qOeil( le, length( vBrumeRel ) ); reflectedLight.directDiffuse *= lo; reflectedLight.indirectDiffuse *= lo; }\n  if ( uPhares.w > 0.0 ) { vec3 pq = vBrumeRel + uOeil - uPhares.xyz; float pl = length( pq ); if ( pl < 160.0 ) reflectedLight.directDiffuse += vec3( 1.0, 0.95, 0.86 ) * qPhares( pq, pl ) * ' + (/^nature-(herbe|plantes|portraits)/.test(mat.name) ? '( 0.35 + 0.65 * max( dot( normal, ( viewMatrix * vec4( - pq / pl, 0.0 ) ).xyz ), 0.0 ) )' : 'max( dot( normal, ( viewMatrix * vec4( - pq / pl, 0.0 ) ).xyz ), 0.0 )') + ' * RECIPROCAL_PI * diffuseColor.rgb; }');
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
    /*
     * Le monde commun fait cinquante-sept kilomètres sur quarante et un ; d’un terrain, on n’en voit que les abords. Mesuré de cent points de chacun : hors de six tuiles de huit kilomètres, à plus de treize kilomètres d’ici le plus
     * souvent, il ne tient pas trois centièmes de ce qui dépasse du carré, et le relief lointain (400 m) y suffit. Pentes, hauteurs, rivage et vignettes pèsent alors vingt-six mégaoctets de moins sur la carte graphique. Le décor commun, lui,
     * garde ses tables entières. [première colonne, première rangée, colonnes, rangées] ; un terrain absent d’ici garde tout.
     */
    var ALENTOURS = { barnabe: [0, 0, 3, 2], esterel: [0, 3, 3, 2], esteron: [2, 0, 3, 2] }, abords = null;      // abords : le relief rogné, tel quel, pour l’horizon
    function rogner(r) {
      var a = ALENTOURS[S.id], M = r.monde, Z = M.zone, T = M.tuile, W, H, x, z, B = r.batiments, R = r.routes, m, q, i, j, k, n, c;
      if (!a || a[0] + a[2] > M.colonnes || a[1] + a[3] > M.rangees) return r;
      W = a[2] * T; H = a[3] * T; x = a[0] * T; z = a[1] * T;
      function coupe(p, champ, bord) {
        var m = copie(p.meta), l = m.l, e = m.pas, i = x / e, j = z / e, d = p[champ], v, q = copie(p); m.l = W / e + bord; m.h = H / e + bord; v = new d.constructor(m.l * m.h);
        for (k = 0; k < m.h; k++) v.set(d.subarray((j + k) * l + i, (j + k) * l + i + m.l), k * m.l);
        q.meta = m; q[champ] = v; return q;
      }
      abords = coupe(o.donnees.relief, 'y', 1); r.relief = coupe(r.relief, 'y', 1); r.vegetation = coupe(r.vegetation, 'v', 0); r.rivage = coupe(r.rivage, 'd', 0);
      M.zone = { x0: Z.x0 + x, z0: Z.z0 + z, l: W, h: H }; M.colonnes = a[2]; M.rangees = a[3]; M.tuiles = [];
      for (j = 0; j < a[3]; j++) for (i = 0; i < a[2]; i++) if (o.donnees.monde.tuiles.indexOf((a[0] + i) + '_' + (a[1] + j)) >= 0) M.tuiles.push(i + '_' + j);
      /* routes et bâtiments n’y servent qu’à la densité bâtie : les premières se décalent, des seconds on garde les carrés d’ici */
      if (R && (x || z)) { q = r.routes = copie(R); q.x = new Int32Array(R.x); q.z = new Int32Array(R.z); for (i = 0; i < q.x.length; i++) { q.x[i] -= x; q.z[i] -= z; } }
      if (B && B.nb && B.meta.carre) {
        m = copie(B.meta); m.nx = W / m.carre; m.nz = H / m.carre; q = r.batiments = { meta: m, nb: new B.nb.constructor(m.nx * m.nz) }; k = [];
        for (i = 0, n = 0; i < B.nb.length; n += B.nb[i++]) { j = (i / B.meta.nx | 0) - z / m.carre; c = i % B.meta.nx - x / m.carre; if (c >= 0 && j >= 0 && c < m.nx && j < m.nz) { q.nb[j * m.nx + c] = B.nb[i]; k.push(n, n + B.nb[i]); } }
        ['x', 'z', 'L', 'l', 'h'].forEach(function (f) { var i, s = 0, v; for (i = 0; i < k.length; i += 2) s += k[i + 1] - k[i]; v = q[f] = new B[f].constructor(s); for (i = 0, s = 0; i < k.length; i += 2) { v.set(B[f].subarray(k[i], k[i + 1]), s); s += k[i + 1] - k[i]; } });
      }
      return r;
    }
    /*
     * Au bout de l’ourlet, sa couleur rejoint celle du pays d’après : la photo du monde commun, une case tous les 32 m, telle que son nuanceur la montre à cette distance (monde.js, graine ; quad-ciel.js, SOL_F). Chaque tuile qui
     * arrive y laisse ses quelques points ; jusque-là l’ourlet garde sa couleur (alpha nul). x, z : le coin de la tuile.
     */
    function teindre(d, x, z, img) {
      var M = d.monde, V = d.vegetation, T = M.tuile / (1 - 2 * M.margeTuile), l = T / 16, n = 2 * NO, a = (x - M.margeTuile * T - X0 + OURLET + 16) / 16, b = (z - M.margeTuile * T - Z0 + OURLET + 16) / 16, c, q, p, t, s, i, j, k, u, v, w, g, e;
      if (a >= n || b >= n || a + l <= 0 || b + l <= 0) return;
      c = document.createElement('canvas'); c.width = c.height = n; q = c.getContext('2d', { willReadFrequently: true }); q.imageSmoothingQuality = 'high'; q.drawImage(img, a, b, l, l); p = q.getImageData(0, 0, n, n).data; c.width = c.height = 1;
      if (!U.uPays.value) { U.uPays.value = texture(new Uint8Array(NO * NO * 4), NO, NO, THREE.RGBAFormat, THREE.UnsignedByteType, null, true); poste('pays', NO * NO * 4); }
      t = U.uPays.value.image.data; function lin(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
      for (j = 0; j < NO; j++) for (i = 0; i < NO; i++) {
        s = [0, 0, 0]; e = 0; for (k = 0; k < 4; k++) { u = ((2 * j + (k >> 1)) * n + 2 * i + (k & 1)) * 4; if (p[u + 3] < 255) continue; e++; for (w = 0; w < 3; w++) s[w] += lin(p[u + w]); }
        if (!e) continue;
        for (w = 0; w < 3; w++) s[w] /= e; e = s[0] + s[1] + s[2] + 1e-4;
        u = borne(Math.floor((X0 - OURLET + i * 32 - 8 - M.zone.x0) / V.meta.pas), 0, V.meta.l - 1); v = V.v[borne(Math.floor((Z0 - OURLET + j * 32 - 8 - M.zone.z0) / V.meta.pas), 0, V.meta.h - 1) * V.meta.l + u];
        g = borne(Math.max(0.9 * lisse(0, 0.12, (2 * s[1] - s[0] - s[2]) / e), (v & 63) / 63 * [1, 1, 0.75, 0.6][v >> 6]) * (1 - 0.75 * lisse(0.33, 0.75, e)), 0, 1); u = lisse(0.55, 1.45, e);      // g : la part de vert ; u : les sols blanchis par la photo d’été
        for (w = 0; w < 3; w++) { s[w] *= (1 + u * [-0.38, -0.415, -0.48][w]) * (1 + g * [0.12, 0.08, -0.33][w]); s[w] /= 1 + 1.15 * s[w]; }
        e = 0.30 * s[0] + 0.59 * s[1] + 0.11 * s[2]; k = (j * NO + i) * 4; for (w = 0; w < 3; w++) t[k + w] = Math.round(255 * Math.sqrt(borne(1.10 * (e + 1.16 * (s[w] - e)), 0, 1))); t[k + 3] = 255;
      }
      U.uPays.value.needsUpdate = true;
    }
    function donneesMonde(d) {
      var r = copie(d), Z = d.monde.zone, R = d.relief, V = d.vegetation, K = d.rivage, i, j, k, l, h, y, v, a, b, x, vues = {};
      r.monde = copie(d.monde); r.monde.aero = {};             // les pistes d’aéroport sont à des lieues : leurs photos pèseraient 21 Mo l’une
      r.pays = { x0: X0 - 5000, z0: Z0 - 5000, x1: X0 + COTE + 5000, z1: Z0 + COTE + 5000 };        // le monde commun garde alors ses hauteurs en demi-réels (4,4 Mo de moins ; 1 m près au-dessus de mille mètres, à plus d’un kilomètre d’ici). Élargi : les tuiles de cinq à dix kilomètres restent nettes
      /* relief : on creuse sous le carré, bord exclu */
      l = R.meta.l; y = new Int16Array(R.y); a = Math.round((X0 - Z.x0) / R.meta.pas); b = Math.round((Z0 - Z.z0) / R.meta.pas); k = Math.round(COTE / R.meta.pas); v = Math.round(BAS / R.meta.unite);
      for (j = 1; j < k; j++) for (i = 1; i < k; i++) y[(b + j) * l + a + i] -= v;
      r.relief = { meta: R.meta, y: y, jetable: true };        // le monde commun rend ce tableau une fois monté
      l = V.meta.l; v = new Uint8Array(V.v); a = Math.round((X0 - Z.x0) / V.meta.pas); b = Math.round((Z0 - Z.z0) / V.meta.pas); k = Math.round(COTE / V.meta.pas);
      for (j = 0; j < k; j++) for (i = 0; i < k; i++) v[(b + j) * l + a + i] = boisDe(i, j, V.meta.pas / 4);
      /* dans l’ourlet, les mêmes bois, reflétés ; sur son dernier quart, ceux du pays reviennent case par case */
      h = OURLET / V.meta.pas;
      for (j = -h; j < k + h; j++) for (i = -h; i < k + h; i++) {
        x = Math.max(-1 - i, i - k, -1 - j, j - k); if (x < 0 || b + j < 0 || a + i < 0 || b + j >= V.meta.h || a + i >= l || ((i * 7 + j * 13) & 7) < 8 * (x / h * 4 - 3)) continue;
        v[(b + j) * l + a + i] = v[(b + (j < 0 ? -1 - j : j < k ? j : 2 * k - 1 - j)) * l + a + (i < 0 ? -1 - i : i < k ? i : 2 * k - 1 - i)];
      }
      r.vegetation = { meta: V.meta, v: v };
      /* rivage deux fois moins fin : 7 Mo de moins sur la carte graphique ; la mer se voit de loin, jamais de près */
      function moitie(K) {
        l = K.meta.l >> 1; h = K.meta.h >> 1; v = new Uint8Array(l * h); y = K.d; x = K.meta.l;
        for (j = 0; j < h; j++) for (i = 0, k = j * 2 * x; i < l; i++, k += 2) v[j * l + i] = (y[k] + y[k + 1] + y[k + x] + y[k + x + 1] + 2) >> 2;
        K = { meta: copie(K.meta), d: v }; K.meta.l = l; K.meta.h = h; K.meta.pas *= 2; return K;
      }
      /* ni mer ni lac de la carte commune à moins de cinq kilomètres du carré */
      function eauLoin() {
        var M = K.meta, i, j, x = (X0 - Z.x0 - 5000) / M.pas, z = (Z0 - Z.z0 - 5000) / M.pas, n = (COTE + 10000) / M.pas;
        for (j = Math.max(0, Math.floor(z)); j < Math.min(M.h, z + n); j++) for (i = Math.max(0, Math.floor(x)); i < Math.min(M.l, x + n); i++) if (K.d[j * M.l + i] < M.zero) return false;
        return true;
      }
      if (K.meta.pas < 32) K = d.rivage = moitie(K);            // elle remplace l’entier, qui ne sert plus à personne ici : 9 Mo de mémoire vive en moins, et les départs suivants la trouvent faite
      r.rivage = eauLoin() ? moitie(K) : K;                     // de l’arrière-pays, la côte est à plus de cinq kilomètres : la moitié encore suffit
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
        var t = /^sol\/(\d+)_(\d+)\.webp$/.exec(chemin), M = d.monde, N = r.monde.zone, dx, dz;
        if (t) { t[1] = +t[1] + (N.x0 - Z.x0) / M.tuile; t[2] = +t[2] + (N.z0 - Z.z0) / M.tuile; chemin = 'sol/' + t[1] + '_' + t[2] + '.webp'; }
        return d.image(chemin).then(function (img) {
          if (!t || vues[chemin]) return img;
          vues[chemin] = 1; teindre(d, Z.x0 + t[1] * M.tuile, Z.z0 + t[2] * M.tuile, img); dx = Z.x0 + (t[1] + 0.5) * M.tuile - X0 - COTE / 2; dz = Z.z0 + (t[2] + 0.5) * M.tuile - Z0 - COTE / 2;
          return Math.sqrt(dx * dx + dz * dz) > Q.vignettes ? reduire(img, 256) : img;
        });
      };
      boises = r.vegetation; return rogner(r);
    }
    /*
     * Dans l’ourlet, les bâtiments du pays tombent n’importe où. On ôte ceux qui barrent une piste reflétée, ceux que porterait une eau reflétée, et, juste après l’ourlet, ceux que l’on verrait au bout d’une route. Rend leurs rangs.
     */
    function genants(B, M, Z) {
      var L = [], R = [], r = {}, c, k = 0, n, x, z, i, j, a, w, h, ca, sa, u, v, d, t, e;
      function dehors(x, z) { return Math.max(-x, x - COTE, -z, z - COTE); }
      parRoute(function (P) { var a = P[P.length - 1], b = P[P.length - 5], l = Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])); if (P[0][2] < 13 && a[2] > OURLET * 0.7) for (var s = 0; s < 240; s += 6) R.push(a[0] + (a[0] - b[0]) * s / l, a[1] + (a[1] - b[1]) * s / l); });
      for (c = 0; c < B.nb.length; c++) for (n = k + B.nb[c]; k < n; k++) {
        x = Z.x0 + (c % M.nx) * M.carre + B.x[k] / 8 - X0; z = Z.z0 + Math.floor(c / M.nx) * M.carre + B.z[k] / 8 - Z0; d = dehors(x, z); if (d <= 0 || d > OURLET + 160) continue;
        a = B.a[k] * Math.PI / 256; ca = Math.cos(a); sa = Math.sin(a); w = B.L[k] / 2; h = B.l[k] / 2; t = e = 0;
        for (i = 0; i < R.length && t < 3; i += 2) { u = R[i] - x; v = R[i + 1] - z; if (Math.abs(u * ca - v * sa) < w + 2 && Math.abs(u * sa + v * ca) < h + 2) t = 3; }
        for (i = -1; i < 1.1; i += 0.5) for (j = -1; j < 1.1; j += 0.5) {
          u = x + i * w * ca + j * h * sa; v = z - i * w * sa + j * h * ca; d = dehors(u, v); if (d <= 0 || d > OURLET) continue; u = X0 + reflet(u); v = Z0 + reflet(v);
          d = S.pistePres(u, v, 8, r); if (d && Math.abs(d.ecart) < d.largeur / 2) t++; d = S.eau(u, v); if (d > -900 && d > S.base(u, v) + 0.05) e++;
        }
        if (t > 2 || e > 2) L.push(k);
      }
      return L;
    }
    /*
     * Les bâtiments. La carte en connaît que le décor commun ignore (cabanons, serres, ailes de maisons), et ce sont des murs pour la physique : on les lui donne, rangés du plus gros au plus petit parmi les
     * siens, et on lui retire ceux que d’autres remplacent (meta.caches), et ceux qui gênent dans l’ourlet (genants). Sans cela, on se cognerait à des murs invisibles. Un appel de dessin de plus : aucun.
     */
    function batimentsDe(d) {
      var B = d.batiments, M = B && B.meta, Z = d.monde.zone, murs = carte.lesMurs || [], nm = (carte.meta || {}).nMaisons || 0, T = carte.toits, ca = (carte.meta || {}).caches || [], neufs = {}, ote = {}, R, champs = ['x', 'z', 'L', 'l', 'h', 'a', 'c', 'u'], n, m, c, i, k, o, q, w, x, z, a, b;
      function volume(k) { return B.L[k] * B.l[k] * B.h[k]; }
      if (!M || !B.nb || !M.carre) return B; ca = ca.concat(genants(B, M, Z)); if (murs.length <= nm && !ca.length) return B;
      for (i = 0; i < ca.length; i++) ote[ca[i]] = 1;
      for (i = nm, m = 0; i < murs.length; i++) {
        w = murs[i]; x = w.x - Z.x0; z = w.z - Z.z0; a = Math.floor(x / M.carre); b = Math.floor(z / M.carre); if (a < 0 || b < 0 || a >= M.nx || b >= M.nz) continue;
        c = b * M.nx + a; k = T && T[i - nm] !== undefined ? T[i - nm] : 0x9CF3;
        q = { x: Math.floor((x - a * M.carre) * 8), z: Math.floor((z - b * M.carre) * 8), L: borne(Math.round(w.L), 2, 255), l: borne(Math.round(w.l), 2, 255), h: borne(Math.round((w.y1 - w.y0) * 2), 4, 255), a: Math.round((90 - w.cap) * 256 / 180) & 255, c: k, u: 0 };
        q.u = q.L * q.l > 140 && q.h < 14 ? 1 : 0; q.v = q.L * q.l * q.h; (neufs[c] = neufs[c] || []).push(q); m++;
      }
      R = { meta: copie(M), nb: new B.nb.constructor(B.nb) }; n = B.x.length + m; champs.forEach(function (f) { R[f] = new B[f].constructor(n); });
      for (c = 0, k = 0, o = 0; c < B.nb.length; c++) {
        q = neufs[c] || []; q.sort(function (a, b) { return b.v - a.v; }); i = 0; a = o;
        if (!q.length && !ca.length) { champs.forEach(function (f) { R[f].set(B[f].subarray(k, k + B.nb[c]), o); }); k += B.nb[c]; o += B.nb[c]; continue; }
        for (w = k + B.nb[c]; k < w; k++) {
          while (i < q.length && q[i].v >= volume(k)) { for (b = 0; b < 8; b++) R[champs[b]][o] = q[i][champs[b]]; i++; o++; }
          if (ote[k]) continue;
          for (b = 0; b < 8; b++) R[champs[b]][o] = B[champs[b]][k]; o++;
        }
        for (; i < q.length; i++, o++) for (b = 0; b < 8; b++) R[champs[b]][o] = q[i][champs[b]];
        R.nb[c] = o - a;
      }
      R.meta.n = o; if (o < n) champs.forEach(function (f) { R[f] = R[f].slice(0, o); });
      return R;
    }
    /* pour le décor : la zone entière, les photos d’origine (il y lit la nuance de ses arbres), et les bois de la carte */
    var boises = null, lesBatis = null;
    function donneesDecor() { var d = o.donnees, r = copie(d); r.monde = copie(d.monde); r.monde.aero = {}; r.vegetation = boises; r.batiments = lesBatis = batimentsDe(d); return r; }
    /* le monde vu par le décor : au pied d’un arbre à trois cents mètres, le relief laser suffit (vingt fois plus vite lu que le sol détaillé) */
    function mondeDecor() { var r = Object.create(m); r.hauteur = terreA; return r; }
    /*
     * Les arbres lointains du décor commun (une image de deux triangles chacun), plantés d’après boisDe : dans le carré, le nuanceur leur donne la hauteur lue sur la carte
     * des bois, efface ceux qui tombent dans une trouée, et ne les montre qu’au-delà de « couvert », là où la nature ne pose plus de modèles (dès soixante mètres si elle n’est pas là). Le sol, dessous, ne monte
     * plus qu’à mi-hauteur : les cimes dépassent. Leur matière se retouche ici, avant sa première compilation ; decor.js reste intact.
     */
    var gDecor = null, plantes = false, montee = 1, plantDe = new V4(60, 100, 0, 0);
    function planter() {
      var i, c, mat, avant, cle; if (plantes) return;
      if (!gDecor) { gDecor = scene.getObjectByName('decor'); if (!gDecor) return; }
      if (!cielPropre) { etalerPluie(); adoucirNuages(); }
      for (i = 0, c = gDecor.children; i < c.length && !mat; i++) if (c[i].name === 'arbres') mat = c[i].material;
      if (!mat) return;
      plantes = true; avant = mat.onBeforeCompile; cle = mat.customProgramCacheKey;
      mat.onBeforeCompile = function (s, q) {
        avant.call(mat, s, q);
        var v = s.vertexShader, a = 'float d = distance(c, b), lim =', k = 'k = g * (1. - smoothstep(.78, 1., d / lim))';
        if (v.indexOf(a) < 0 || v.indexOf(k) < 0) { montee = 1; if (root.console) root.console.warn('quad-decor : arbres lointains, repère absent'); return; }
        s.uniforms.uCarre = U.uCarre; s.uniforms.uOurlet = U.uOurlet; s.uniforms.uAutre = U.uAutre; s.uniforms.qaCouv = { value: plantDe }; s.uniforms.qaBois = U.uTeinte;
        s.vertexShader = v.replace('#include <common>', ['#include <common>', v.indexOf('uniform vec4 uCarre;') < 0 ? 'uniform vec4 uCarre;' : '', v.indexOf(G_PLI) < 0 ? G_PLI : '', G_AUTRE, 'uniform vec4 qaCouv; uniform highp sampler2D qaBois;'].join('\n'))
          /* dans l’ourlet, l’arbre prend la hauteur du bois que le sol montre là, celui du reflet ou l’autre (vAu, retrouvé d’après le pied) ; sur le dernier quart, où le pays reprend les siens, aucun sur une piste ni dans l’eau */
          .replace(a, ['vec2 qp = b.xz + modelMatrix[3].xz - uCarre.xy, qm = qReflet(qp); float qe = qDehors(qp), qt; bool qd = qe < ' + (OURLET * 0.75).toFixed(1) + ' + ' + (OURLET * 0.25).toFixed(1) + ' * fract(ha * 3.71);',
            '  if (qe > 0. && qe < ' + OURLET.toFixed(1) + ') { vec4 qo = qOurlet(qp); if (qCache((qo.x - (1. - qo.y) * (b.y + .19)) / max(qo.y, .001)) > .5) qm += qAutre(qp); }',
            '  if (qe < ' + OURLET.toFixed(1) + ') { qt = textureLod(qaBois, qm / uCarre.z, 0.).a * 31.875; T = qd ? qt * (.92 + .30 * ha) : T * step(.5, qt); }',
            '  ' + a].join('\n'))
          .replace(k, k + ' * (qd ? clamp((d - mix(qaCouv.x, qaCouv.y, fract(ha * 7.13))) / 12., 0., 1.) * step(4.2, T) : 1.)')
          .replace('sp = floor(iB.w / 16.)', 'sp = iB.w > 111.5 || iB.w < 16. && fract(iA.x * .0731 + iA.y * .0377) < .8 ? 1. : floor(iB.w / 16.)');      // en altitude, il plante des sapins : ici, ce sont des pins ; et de ses pins parasols, faits pour être vus d’avion, un sur cinq suffit
      };
      mat.customProgramCacheKey = function () { return cle.call(mat) + '|quad'; };
      mat.needsUpdate = true; montee = 0.6;
    }
    /*
     * De ces arbres, le nuanceur efface plus des trois quarts, une fois leurs sommets payés : trop loin pour leur taille, trop près, tombés dans une trouée. Ici, chaque carré de 512 m met en tête ceux qu’on peut
     * voir d’où l’on est, à vingt-quatre mètres près, et ne dessine qu’eux ; il recommence quand on a bougé de la moitié, un carré par image. L’image est la même au point près, pour quatre fois moins de sommets : de quoi
     * semer deux fois plus dru et jusqu’à 1 300 m, où les versants prennent leurs houppes (quad-ciel.js).
     */
    var MARGE = 24;
    /* part de la portée où chaque arbre d’un carré s’efface, de 0 (jamais vu) à 255 : les calculs du nuanceur, arrondis vers le haut */
    function portees(q, f) {
      var g = q.geometry, a = g.attributes.iA.array, e = q.matrix.elements, A = carte.arbres, w = COTE / 4 + 1, s = COTE / Q.chroma, k, x, z, d, h, t, T, n;
      function bois(x, z) {                                    // un point de la carte des bois mêle les nœuds voisins, et la photo le grandit de 28 % au plus (TEINTE_F)
        var v = 0, i, j, i1 = Math.min(w - 1, Math.ceil((x + s) / 4)), j1 = Math.min(w - 1, Math.ceil((z + s) / 4));
        for (j = Math.max(0, Math.floor((z - s) / 4)); j <= j1; j++) for (i = Math.max(0, Math.floor((x - s) / 4)); i <= i1; i++) v = Math.max(v, A[j * w + i]);
        return v * 0.16;
      }
      f.n = g.instanceCount;
      for (k = 0; k < f.n; k++) {
        x = a[k * 4] / 64 + e[12] - X0; z = a[k * 4 + 1] / 64 + e[14] - Z0; d = Math.max(-x, x - COTE, -z, z - COTE); T = a[k * 4 + 3] / 256;
        h = a[k * 4] * 0.0137 + a[k * 4 + 1] * 0.0071; h -= Math.floor(h); if (h < 0.001) h = 1;
        if (d < OURLET) {
          t = bois(reflet(x), reflet(z)); n = d > 0 && autreDe(Math.floor(x / 32), Math.floor(z / 32)); if (n) t = Math.max(t, bois(reflet(x) + n[0] * 32, reflet(z) + n[1] * 32));
          T = Math.max(d > OURLET * 0.75 && t >= 0.5 ? T : 0, t * (0.92 + 0.30 * h) < 4.2 ? 0 : t * (0.92 + 0.30 * h));
        }
        f.p[k] = T > 0 ? Math.ceil(255 * (0.60 + 0.40 * h) * (0.45 + 0.55 * lisse(2, 9, T))) : 0;
      }
    }
    function ranger(q, f, R, C) {
      var g = q.geometry, A = g.attributes.iA, B = g.attributes.iB, a = A.array, b = B.array, p = f.p, e = q.matrix.elements, x0 = e[12] - X0, z0 = e[14] - Z0, i = 0, j = f.n, k, l, n, x, y, z, d, r, t;
      while (i < j) {
        k = i * 4; x = a[k] / 64 + x0; z = a[k + 1] / 64 + z0; y = a[k + 2] / 8 - ay; d = (x - ax) * (x - ax) + (z - az) * (z - az) + y * y; r = R * p[i] / 255 + MARGE;
        if (p[i] && d < r * r && (d > C * C || Math.max(-x, x - COTE, -z, z - COTE) > OURLET * 0.75)) { i++; continue; }
        l = --j * 4; for (n = 0; n < 4; n++) { t = a[k + n]; a[k + n] = a[l + n]; a[l + n] = t; t = b[k + n]; b[k + n] = b[l + n]; b[l + n] = t; } t = p[i]; p[i] = p[j]; p[j] = t;
      }
      g.instanceCount = i; if (i) { m.decor.atelier.envoi(A, i * 4); m.decor.atelier.envoi(B, i * 4); } f.v = A.version; f.x = ax; f.y = ay; f.z = az; f.r = R; f.c = C;
    }
    function elaguer() {
      var i, c, q, f, s, pire = null, ps = MARGE / 2, R = m.decor && m.decor.atelier && m.decor.atelier.arbres, C = Math.max(0, (D.nature ? U.uCouv.value.x : 60) - MARGE); if (!plantes || !R || !R.uArb) return;
      R = R.uArb.value = DQ.arbres * (1 - 0.4 * gene);         // quand l’image coûte trop (borner), ils reculent les premiers : une forêt lourde cache le lointain, une crête nue le montre et ne coûte rien
      for (i = 0, c = gDecor.children; i < c.length; i++) {
        q = c[i]; if (q.name !== 'arbres' || !q.visible) continue;
        f = q.userData.rang || (q.userData.rang = { p: new Uint8Array(q.geometry.attributes.iA.count), v: -1, n: 0, x: 0, y: 0, z: 0, r: 0, c: 0 });
        s = Math.abs(ax - f.x) + Math.abs(ay - f.y) + Math.abs(az - f.z) + Math.abs(R - f.r) + Math.max(0, f.c - C); if (f.v !== q.geometry.attributes.iA.version) { portees(q, f); s = 1e9; }
        if (s > MARGE) ranger(q, f, R, C); else if (s > ps) { ps = s; pire = q; }
        if (!q.geometry.instanceCount) q.visible = false;
      }
      if (pire) ranger(pire, pire.userData.rang, R, C);
    }
    /*
     * Les maisons, de près. Le décor commun les dessine pour être vues d’avion : des boîtes peintes. À vingt mètres d’un guidon il leur manque ce que l’œil cherche : le grain et les coulures du crépi, un soubassement sali, des fenêtres
     * en retrait sous l’ombre de leur linteau, avec cadre, montant, traverses et appui de pierre, les lames des volets, une porte par façade, des tuiles canal. Tout se peint dans le nuanceur, en mètres, filtré comme le reste, et s’éteint
     * quand un point de l’image couvre plus de vingt centimètres. Comme pour les arbres : la matière du décor commun se retouche ici, avant sa première compilation ; decor.js reste intact, quad-ciel.js garde ses propres phrases.
     */
    var MAISONS = [
      'vec3 murs(vec2 p, vec2 f) {', 'vec4 qW;\nvec3 murs(vec2 p, vec2 f) {\n  qW = vec4(0.);',
      'float cy = creneau(y - yb, hl, fy);', 'float cy = creneau(y - yb, hl, fy); qW = vec4(wl * bx, hl * he, (fract(x) - .5) * bx, (fract(y) - yb) * he);',
      'fen *= (1. - aveugle) * (1. - dansToit); vol *= (1. - aveugle) * (1. - dansToit);', ['fen *= (1. - aveugle) * (1. - dansToit); vol *= (1. - aveugle) * (1. - dansToit);',
        '  float qG = max(f.x, f.y), qP = st < 1.6 ? 1. - smoothstep(.07, .22, min(f.x, f.y)) : 0.;',
        '  if (qP > 0.) {',
        '    float sb = .45 + .35 * fract(gr * 4.9), gn = dBruit(p * 11. + gr) * .6 + dBruit(p * 27.) * .4;',
        '    c *= mix(1., .90 + .20 * gn, qP * (1. - smoothstep(.02, .10, qG))); c *= mix(1., .85 + .30 * dBruit(p * vec2(1.7, .45) + gr * 1.3), qP * .8);',
        '    c = mix(c, c * vec3(.72, .70, .66), qP * (1. - bande(p.y, sb, 99., f.y))); c *= mix(1., .72 + .28 * smoothstep(-.2, .9, p.y + .5 * (gn - .5)), qP);',
        '    if (st < .5 && lon > 5. && fract(gr * 1.37) < .75 && p.y < he && abs(cel.x - floor(fract(gr * 2.93) * nb)) < .1) {',
        '      float dx = (fract(x) - .5) * bx, pl = bande(dx, -.48, .48, f.x) * bande(p.y, -9., 2.12, f.y), ca = bande(dx, -.62, .62, f.x) * bande(p.y, -9., 2.28, f.y) - pl; fen = vol = 0.; qW = vec4(0.);',
        '      vec3 bo = mix(vC2 * .6, vec3(.17, .095, .05), step(.45, fract(gr * 6.1))) * (.75 + .5 * dBruit(vec2(dx * 30., p.y * 1.5))) * (1. - .45 * creneau(dx / .16, .10, f.x / .16)) * (.45 + .55 * smoothstep(0., .22, 2.12 - p.y));',
        '      c = mix(mix(c, vec3(.50, .47, .40) * (.85 + .3 * gn), ca * .8), bo, pl);',
        '    }',
        '    if (qW.x > 0.) {',
        '      float ax = abs(qW.z), dm = qW.x * .5, om = .38 + .62 * smoothstep(.02, .22, qW.y - qW.w), ap = (1. - aveugle) * (1. - dansToit) * (1. - rdc * step(.5, st)) * bande(ax, -1., dm + .09, f.x) * qP;',
        '      c = mix(c, vec3(.52, .49, .43), ap * bande(qW.w, -.075, 0., f.y) * .85); c *= 1. - ap * (.42 * bande(qW.w, -.17, -.075, f.y) + .16 * smoothstep(-.95, -.1, qW.w) * step(qW.w, 0.) * dBruit(vec2(qW.z * 9., gr)));',
        '      float ta = 1. - .5 * (1. - smoothstep(.02, .13, dm - ax)), me = fen * qP * (1. - smoothstep(.06, .14, qG)) * clamp(max(1. - bande(ax, -1., dm - .055, f.x) * bande(qW.w, .055, qW.y - .055, f.y), max(bande(qW.z, -.035, .035, f.x), creneau(qW.w * 3. / qW.y + .035, .07, f.y * 3. / qW.y))), 0., 1.);',
        '      float vh = qW.w / qW.y, ri = step(.42, fract(h1 * 7.3)) * bande(ax, dm * (.50 + .12 * sin(p.y * 2.1 + h2 * 9.)), 9., f.x) * (.80 + .20 * creneau(ax / .085, .5, f.x / .085));',
        '      vec3 vr = mix(vec3(.022, .026, .023), vec3(.150, .172, .190), smoothstep(.30, 1.15, vh + .5 * (dBruit(p * vec2(1.6, 1.1) + gr) - .5))); vr = mix(vr, vec3(.235, .225, .205), .62 * ri);',
        '      verre = mix(verre, vr, qP) * mix(1., om * ta, qP); fen -= me; c = mix(c, vec3(.46, .43, .37) * om * ta, me / max(1. - fen, .001));',
        '    }',
        '  }'].join('\n'),
      '\n  bVerre = fen;', '\n  if (qP > 0. && qW.x > 0.) { float u = mod(abs(qW.z), qW.x * .5), cd = bande(u, .06, qW.x * .5 - .06, f.x) * bande(qW.w, .09, qW.y - .09, f.y); c *= 1. - clamp(vol, 0., 1.) * qP * (.10 + .42 * creneau(qW.w / .085, .42, f.y / .085) * cd); }\n  bVerre = fen * (1. - .84 * qP);',
      'float rang = creneau(p.y / .42, .5, f.y / .42), col = creneau(p.x / .30, .5, f.x / .30);', ['float rang = creneau(p.y / .42, .5, f.y / .42), col = creneau(p.x / .30, .5, f.x / .30);',
        '    float qT = 1. - smoothstep(.035, .12, fm); if (qT > 0.) { float k = fract(p.x / .21), n = floor(p.x / .21), r = fract(p.y / .36 + .5 * dH(vec2(n, gr))); c *= mix(1., (.50 + .66 * 4. * k * (1. - k)) * (.78 + .30 * smoothstep(0., .16, r)) * (.84 + .32 * dH(vec2(n, floor(p.y / .36)) + gr)), qT); }'].join('\n')
    ];
    function maisons() {
      var i, c = gDecor ? gDecor.children : jetables;
      for (i = 0; i < c.length; i++) if (c[i].name === 'bati' && c[i].material) { if (!c[i].material.userData.quadMaison) batir(c[i].material); if (D.maisons) D.maisons.cacher(c[i]); }
    }
    /* une ville entre d’un coup dans le champ : le décor commun mettrait une seconde à trier ses maisons, avec cent mille triangles de trop en attendant. On raccourcit sa portée dans l’image même : elle paraît telle qu’elle restera */
    function villes(camera) {
      var b = m.decor && m.decor.atelier && m.decor.atelier.bati, k; if (!b || !b.uK || !DQ) return;
      for (k = 0; k < 3 && b.total > DQ.batiMax * 1.15 && b.uK.value > DQ.bati * 0.36; k++) { b.uK.value = Math.max(DQ.bati * 0.35, b.uK.value * Math.sqrt(DQ.batiMax / b.total)); b.maj(0, camera, false); }
    }
    function batir(a) {
      var avant = a.onBeforeCompile, cle = a.customProgramCacheKey; a.userData.quadMaison = true;
      a.onBeforeCompile = function (s, r) {
        avant.call(a, s, r); var f = s.fragmentShader, k;
        for (k = 0; k < MAISONS.length; k += 2) { if (f.split(MAISONS[k]).length !== 2) { if (root.console) root.console.warn('quad-decor : maisons, repère absent', MAISONS[k].slice(0, 50)); return; } f = f.split(MAISONS[k]).join(MAISONS[k + 1]); }
        s.fragmentShader = f;
      };
      a.customProgramCacheKey = function () { return cle.call(a) + '|porche'; }; a.needsUpdate = true;
    }
    /*
     * Le relief commun, au loin. Sa maille la plus large (256 m) allait jusqu’au bout du pays : du bord de l’Estérel, plus de cent carreaux de 512 triangles dessinaient des collines à vingt kilomètres. Elle glisse ici sur une
     * maille double entre quatorze et dix-neuf kilomètres (FONTE), comme les autres glissent entre elles, et au-delà une tuile se dessine d’un seul carreau (trierCarreaux). La bande qui coud le relief lointain au bord du pays
     * en suivait les 32 m partout : elle prend le pas de la maille qu’elle touche. Tout se fait sur les objets de cette scène, avant leur première image ; monde.js reste intact. Une phrase manque : on n’y touche pas.
     */
    var FONTE = 19000, uFonte = { value: FONTE }, fondue = false;
    function fondre() {
      var g = scene.getObjectByName('monde'), Z = donM.monde.zone, vus = [], P = null, rang = {}, V, i, k, c, a, v, I, n, x, z;
      var MAILLE = ['uniform vec4 uGrille;', 'uniform vec4 uGrille;\nuniform float qFonte;', 'for ( int n = 0; n < 3; n ++ )', 'for ( int n = 0; n < 4; n ++ )', 'if ( s >= 8 ) break;', 'if ( s >= 16 ) break;', '/ ( uGrille.w * float( s ) )', '/ ( s == 8 ? qFonte : uGrille.w * float( s ) )'];
      if (!g) return;
      /* monde.js écrit en dur la taille de sa carte des pentes : elle vaut maintenant celle de la zone rognée */
      if (abords) for (i = 0; i < g.children.length; i++) { a = g.children[i].material; if (a && a.fragmentShader) { a.fragmentShader = a.fragmentShader.split('vec2( 1793.0, 1281.0 )').join('vec2( ' + abords.meta.l + '.0, ' + abords.meta.h + '.0 )'); a.needsUpdate = true; } }
      for (i = 0; i < g.children.length; i++) {
        c = g.children[i]; a = c.material; if (!c.geometry || !c.geometry.attributes.aCase || vus.indexOf(a) >= 0) continue;
        for (k = 0, v = a.vertexShader; k < MAILLE.length && v; k += 2) v = v.split(MAILLE[k]).length === 2 ? v.replace(MAILLE[k], MAILLE[k + 1]) : '';
        if (!v) { if (root.console) root.console.warn('quad-decor : relief commun, repère absent'); return; }
        a.uniforms.qFonte = uFonte; vus.push(a); a.userData.quad = v;
      }
      for (i = 0; i < vus.length; i++) { vus[i].vertexShader = vus[i].userData.quad; delete vus[i].userData.quad; vus[i].needsUpdate = true; }
      fondue = vus.length > 0;
      /* la bande : chaque sommet du bord rejoint le plus proche de ceux que la maille voisine garde ; deux fois le même, le triangle disparaît */
      function cote(k) { x = P[k * 3]; z = P[k * 3 + 2]; return z === Z.z0 ? 0 : z === Z.z0 + Z.h ? 1 : x === Z.x0 ? 2 : x === Z.x0 + Z.l ? 3 : -1; }
      function rejoindre(k) {
        var s = cote(k), t, d, p = 32, q, y; if (s < 0) return k;
        d = Math.sqrt(Math.pow(Math.max(X0 - x, x - X0 - COTE, 0), 2) + Math.pow(Math.max(Z0 - z, z - Z0 - COTE, 0), 2)); while (p < 256 && d > MQ0.portee * p / 32) p *= 2;
        t = s < 2 ? x - Z.x0 : z - Z.z0; q = rang[s + '|' + Math.round(t / p) * p]; if (!q || q.length !== 2) return k;
        y = rang[s + '|' + t]; return !y || y.length !== 2 ? k : q[P[k * 3 + 1] === P[y[0] * 3 + 1] ? 0 : 1];      // le haut avec le haut, le pied du mur avec le pied
      }
      for (i = 0; i < g.children.length; i++) {
        c = g.children[i]; if (c.renderOrder !== 60 || !c.geometry || !c.geometry.index) continue;
        if (!P) {
          P = c.geometry.attributes.position.array; V = new Int32Array(P.length / 3);
          for (k = 0; k < V.length; k++) { v = cote(k); if (v < 0) continue; a = v + '|' + (v < 2 ? x - Z.x0 : z - Z.z0); (rang[a] = rang[a] || []).push(k); }
          for (a in rang) rang[a].sort(function (a, b) { return P[b * 3 + 1] - P[a * 3 + 1]; });
          for (k = 0; k < V.length; k++) V[k] = rejoindre(k);
        }
        I = c.geometry.index.array; a = [];
        for (n = 0; n < I.length; n += 3) { x = V[I[n]]; z = V[I[n + 1]]; v = V[I[n + 2]]; if (x !== z && z !== v && v !== x) a.push(x, z, v); }
        if (a.length < I.length) c.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(a), 1));
      }
    }
    /* ce que l’horizon cache : tuiles du relief commun, relief lointain, maisons et arbres du décor. Le monde commun les remontre à chaque image ; on les éteint juste après lui */
    var horizon = null, gKm = null, gNu = null, masques = [], vuDe = new V3(1e9, 0, 0), nCaches = 0, nCarreaux = 0;
    function creerHorizon() {
      var d = o.donnees, M = donM.monde, Z = M.zone, R = abords || d.relief, L = d.loin, Y = R.y, l = R.meta.l, h = R.meta.h, p = R.meta.pas, u = R.meta.unite, ax = X0 - Z.x0, az = Z0 - Z.z0;
      var YL = L.y, ll = L.meta.l, pl = L.meta.pas, ul = L.meta.unite, lx = X0 - M.loin.x0, lz = Z0 - M.loin.z0, H = hautB, nb = NB, e = NB / COTE, un = unite, ze = zero, g = scene.getObjectByName('monde'), k = 0, n, gL, i, c, q, a, b, x, z;
      function haut(x, z) {
        var i, j, k;
        if (x >= 0 && z >= 0 && x < COTE && z < COTE) return H[Math.floor(z * e) * nb + Math.floor(x * e)] * un + ze;
        if (x > -OURLET && z > -OURLET && x < COTE + OURLET && z < COTE + OURLET) { i = reflet(x); j = reflet(z); return entreNoeuds(oB, x, z) + entreNoeuds(oA, x, z) * (H[Math.min(nb - 1, Math.floor(j * e)) * nb + Math.min(nb - 1, Math.floor(i * e))] * un + ze) - 3; }
        i = Math.floor((x + ax) / p); j = Math.floor((z + az) / p);
        if (i >= 0 && j >= 0 && i < l - 1 && j < h - 1) { k = j * l + i; return Math.min(Y[k], Y[k + 1], Y[k + l], Y[k + l + 1]) * u; }
        i = Math.floor((x + lx) / pl); j = Math.floor((z + lz) / pl); if (i < 0 || j < 0 || i >= ll - 1 || j >= ll - 1) return 0;
        k = j * ll + i; return Math.min(YL[k], YL[k + 1], YL[k + ll], YL[k + ll + 1]) * ul;
      }
      /* gKm porte ses maisons et ses arbres (35 m) ; gNu, le sol nu, cache mieux les carreaux du relief */
      gKm = sommets(Y, l, h, p, u, -ax, -az, 1024, 35); gNu = { x0: gKm.x0, z0: gKm.z0, pas: gKm.pas, l: gKm.l, h: gKm.h, haut: gKm.haut.map(function (y) { return y - 31; }) }; gL = sommets(YL, ll, ll, pl, ul, -lx, -lz, 8000, 30); horizon = D.horizon = Horizon(haut, [gKm, gNu, gL]);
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
     * une tuile encore visible se trie carreau par carreau (512 m et plus) : s’en vont ceux que l’horizon cache, et ceux du dedans, toujours sous le sol fin (ceux qui
     * touchent le bout de l’ourlet restent, ils ferment la jointure et portent la mer). Le monde commun récrit sa liste à chaque image et ne l’envoie que si elle change : on fait de même avec la nôtre
     */
    function trierCarreaux(q) {
      var g = q.m.geometry, A = q.cases, T = A.array, D = q.avant, n = 0, change = false, i, a, b, c, x, z, t;
      if (A.version !== q.version) q.brut = g.instanceCount;
      /* une tuile tout entière au-delà de FONTE : ses carreaux ont tous glissé sur la maille de 512 m, un seul la dessine, sommet pour sommet */
      x = Math.max(q.x0 - ax, ax - q.x1, 0); z = Math.max(q.z0 - az, az - q.z1, 0);
      if (fondue && q.brut > 1 && x * x + z * z > uFonte.value * uFonte.value) {
        a = Math.round((q.x0 + q.cx) / q.pas); b = Math.round((q.z0 + q.cz) / q.pas); if (q.n !== 1 || D[0] !== a || D[1] !== b || D[2] !== 16) A.needsUpdate = true;
        T[0] = D[0] = a; T[1] = D[1] = b; T[2] = D[2] = 16; nCarreaux += q.brut - 1; q.n = g.instanceCount = 1; q.version = A.version; return;
      }
      for (i = 0; i < q.brut; i++) {
        a = T[i * 3]; b = T[i * 3 + 1]; c = T[i * 3 + 2]; x = a * q.pas - q.cx; z = b * q.pas - q.cz; t = c * q.cote;
        if ((horizon.actif && x > -OURLET && z > -OURLET && x + t < COTE + OURLET && z + t < COTE + OURLET) || horizon.cache(gNu, x, z, x + t, z + t)) continue;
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
      if (tout || e > 0.001) horizon.crete(U.uLigne.value);
      nCaches = nCarreaux = 0;
      for (i = 0; i < masques.length; i++) { q = masques[i]; if (!q.m.visible) continue; if (horizon.cache(q.g, q.x0, q.z0, q.x1, q.z1)) { q.m.visible = false; nCaches++; } else if (q.cases) trierCarreaux(q); }
      if (gDecor) for (i = 0, c = gDecor.children; i < c.length; i++) {
        q = c[i]; if (!q.visible || (q.name !== 'bati' && q.name !== 'arbres')) continue;
        e = q.matrix.elements; w = q.geometry.boundingSphere.center.x * 2;
        if (horizon.cache(gKm, e[12] - X0, e[14] - Z0, e[12] - X0 + w, e[14] - Z0 + w)) { q.visible = false; nCaches++; }
      }
    }
    /* le terrain fin prend la place du relief commun à l’intérieur du carré, et l’ourlet autour */
    function brancher() {
      var nc = m.normale, so = m.sol, ve = m.vent, nn = { x: 0, y: 1, z: 0 }; hCommun = m.hauteur; creerOurlet();
      function dans(x, z) { return x > X0 && z > Z0 && x < X0 + COTE && z < Z0 + COTE; }
      m.hauteur = function (x, z) { return dans(x, z) ? S.hauteur(x, z) : terreA(x, z); };
      m.normale = function (x, z, s) { return dans(x, z) ? S.normale(x, z, 1, s || { x: 0, y: 1, z: 0 }) : nc(x, z, s); };
      m.sol = function (x, z, s) { s = so(x, z, s); if (dans(x, z)) { s.y = S.hauteur(x, z); S.normale(x, z, 1, nn); s.nx = nn.x; s.ny = nn.y; s.nz = nn.z; } else s.y = terreA(x, z); return s; };
      m.vent = function (x, y, z, t, s) { return ve(x, dans(x, z) ? y - BAS : y, z, t, s); };
      m.habiller = D.habiller;
      m.quad = { uniformes: U, vase: BOUES[S.id] || BOUES.partout, couvert: U.uCouv.value, matieres: D.matieres, ourlet: OURLET, bas: BAS, autre: autreDe, grimpe: grimpe, glsl: { jourUniformes: G_JOUR_U, jour: G_JOUR, bord: G_BORD, ombresUniformes: G_OMBRES_U, ombres: G_OMBRES, pharesUniformes: G_PHARES_U, phares: G_PHARES, matiereUniformes: G_MATIERE_U, couleur: G_COULEUR, matiere: G_MATIERE } };
    }

    /*
     * Le ciel vu du sol. Moins de cumulus qu’en avion par beau temps : leur seuil monte un peu, ici et sur leurs ombres. La nuit, la table du ciel et de la brume est assombrie et presque
     * grise ; le monde la récrit en entier à chaque nouveau calcul, on la retouche une fois après lui.
     */
    var vueLut = -1, demiF = THREE.DataUtils, cielPropre = !!(sim.quadCiel && sim.quadCiel.creer) && (!paquets || !paquets.a || paquets.a('ciel/nuages.webp')), ciel = null;           // quad-ciel.js et ses images présents : il refait ciel, nuages et pluie, on ne retouche rien
    function reglerCiel() {
      var mc = m.meteo; if (cielPropre) return;
      m.meteo = function (p) { var r = mc(p), u = m.uniformes.mNuagesB; if (!p) return r; u.value.x += 0.062 * (1 - lisse(0.45, 0.66, r.nuages)); if (m.decor && m.decor.meteo) m.decor.meteo(r); return r; };
    }
    function retoucherCiel() {
      var t = m.uniformes.mCielLut.value, d = t.image && t.image.data, n = m.uniformes.uNuit.value, i, k, r, v, b, g; if (cielPropre || t.version === vueLut) return;
      vueLut = t.version; if (n < 0.02 || !d) return;
      k = 1 - 0.62 * n;
      for (i = 0; i < d.length; i += 4) { r = demiF.fromHalfFloat(d[i]); v = demiF.fromHalfFloat(d[i + 1]); b = demiF.fromHalfFloat(d[i + 2]); g = 0.30 * r + 0.59 * v + 0.11 * b; d[i] = demiF.toHalfFloat((r + (g - r) * 0.5 * n) * k); d[i + 1] = demiF.toHalfFloat((v + (g - v) * 0.5 * n) * k); d[i + 2] = demiF.toHalfFloat((b + (g - b) * 0.5 * n) * k); }
    }
    /*
     * Vus du sol, les cumulus du décor commun, faits pour être frôlés en avion, sont des choux-fleurs : on les tasse, on leur donne une base plate, des bords fondus et un modelé plus doux. La matière se
     * retouche avant sa première compilation ; si une phrase manque, on n’y touche pas.
     */
    function retoucher(nom, vs, fs) {
      var p = gDecor && gDecor.getObjectByName(nom), a = p && p.material, v = a && a.vertexShader, f = a && a.fragmentShader, k; if (!v || !f || p.userData.quad) return;
      p.userData.quad = true;
      for (k = 0; k < vs.length; k += 2) if (v.indexOf(vs[k]) < 0) { if (root.console) root.console.warn('quad-decor : ' + nom + ', repère absent', vs[k]); return; } else v = v.replace(vs[k], vs[k + 1]);
      for (k = 0; k < fs.length; k += 2) if (f.indexOf(fs[k]) < 0) { if (root.console) root.console.warn('quad-decor : ' + nom + ', repère absent', fs[k]); return; } else f = f.replace(fs[k], fs[k + 1]);
      a.vertexShader = v; a.fragmentShader = f; a.needsUpdate = true;
    }
    function adoucirNuages() {
      retoucher('nuages', ['panneau(iC.xyz, iC.w,', 'panneau(vec3(iC.x, iN.y + (iC.y - iN.y) * .66, iC.z), iC.w,'], [
        'al = a.a * vM.y * smoothstep(-.10, .10, h + .05 * (a.b - a.r));', 'al = a.a * a.a * (1.5 - .5 * a.a) * vM.y * smoothstep(-.015, .05, h + .025 * (a.b - a.r));',
        'vec3 l0 = a.rgb / a.a, l1 = b.rgb / a.a;', 'float jo = smoothstep(.06, .34, dSolDir.y) * (1. - dNuit); vec3 l0 = mix(vec3(.42), a.rgb / a.a, .88 - .36 * jo), l1 = mix(vec3(.42), b.rgb / a.a, .88 - .36 * jo);',
        'om = .13 + .87 * exp(-max(t, 0.) * 1.35)', 'om = mix(.13, .34, jo) + mix(.87, .66, jo) * exp(-max(t, 0.) * mix(1.35, 1.10, jo))',
        'c *= mix(vec3(1.), vec3(.80, .83, .88)', 'c *= (1. - .70 * dNuit) * mix(vec3(1.), vec3(.80, .83, .88)']);        // le soir et la nuit, le modelé d’origine ; la nuit, à peine plus clairs que le ciel
    }
    /* la pluie commune tombe dans un cube de treize mètres : on en fait trois, emboîtés, de 13, 26 et 52 m, aux traits plus fins et plus pâles. Même appel de dessin ; decor.js reste intact */
    function etalerPluie() {
      retoucher('pluie', ['vec3 q = (fract(iG.xyz + uDep) - .5) * 13.0;', 'float ec = fract(iG.w * 7.31); ec = ec < .34 ? 1. : ec < .67 ? 2. : 4.; vec3 q = (fract(iG.xyz + uDep / ec) - .5) * 13.0 * ec;',
        'smoothstep(6.5, 3.6, D)', '(1. - smoothstep(3.6 * ec, 6.5 * ec, D))', 'max(.006, .75 * D / dPx)', 'max(.0035, .62 * D / dPx)'], ['vK.z * .42', 'vK.z * .56']);
    }

    /*
     * La borne. Le budget du cahier (§ 6.1) se tient tout seul, sans réglage par endroit : après chaque image on compte ses triangles, et quand le compte passe CIBLE une gêne monte de 0 à 1 en quelques secondes. Le sol fin, puis le
     * relief commun, perdent alors des mailles, et les maisons lointaines leurs dernières, par petits pas que leurs glissements effacent ; si cela ne suffit pas, la nature s’allège à son tour (nature.alleger). La vue se dégage, tout revient, plus lentement.
     * CIBLE vaut pour l’image seule : les ombres en ajoutent jusqu’à cinquante mille, et le tout tient en trois cent mille. Chaque autre machine proche (trois au plus) a droit aux siens, un vingtième, moins en haute. Q.recul : ce que le sol et le relief commun peuvent rendre.
     */
    var CIBLE = 240000, gene = 0, vusT = 0, imageT = 0, picT = 0, debutT = 0, chaud = 0, dit = 0, calme = 0, presse = 0, avantR = null, apres = null, monOeil = null;
    /* la partie peut laisser le compteur du moteur courir d’un rendu à l’autre (info.autoReset) : on part de ce qu’il disait avant cette image-ci */
    function noter(r, sc, c, l) { if (avantR) avantR.call(scene, r, sc, c, l); debutT = r.info.autoReset ? 0 : r.info.render.triangles; }
    function compter(r, sc, c) { if (apres) apres.call(scene, r, sc, c); if (c === monOeil && r.getRenderTarget() === null) vusT = r.info.render.triangles - debutT; }
    function borner(dt, camera, tout) {
      var k, x, n = 0; if (Q.eco) return;
      if (!monOeil) { apres = scene.onAfterRender; scene.onAfterRender = compter; avantR = scene.onBeforeRender; scene.onBeforeRender = noter; } monOeil = camera; if (tout) presse = 2;
      for (k = 1; k < 6; k++) if (U.uCorps.value[k].w > 0) n++;
      /* après un saut (presse), elle doit être juste en trois ou quatre images, sous le rideau, sans toucher à la nature, qui s’y règle toute seule ; en roulant, en une ou deux secondes */
      if (vusT) { imageT = vusT; picT = Math.max(vusT, picT - 2500); presse = Math.max(0, presse - dt); } x = vusT / ((Q.cible || CIBLE) * (1 + (Q.escorte || 0.05) * Math.min(n, 3))); vusT = 0;
      if (x > 1) gene = Math.min(presse > 0 ? 0.84 : 1, gene + (presse > 0 ? borne((x - 1) * 3, 0.01, 0.4) : Math.min(dt, 0.1) * borne((x - 1) * 10, 0.05, 0.8)));
      else if (x > 0 && x < (presse > 0 ? 0.97 : 0.92)) gene = Math.max(0, gene - (presse > 0 ? borne((0.985 - x) * 2, 0.01, 0.3) : Math.min(dt, 0.1) * borne((0.92 - x) * 1.2, 0.01, 0.12)));
      /* la nature a trois crans, et passe en dernier : on monte tout de suite, on ne redescend qu’après huit secondes au large, sauf sous le rideau. Un cran vaut un quart de gêne : quand elle le reprend, le sol le rend aussitôt */
      k = Math.max(chaud, gene > 0.97 ? 2 : gene > 0.85 ? 1 : 0); calme = k < dit && gene < (dit > 1 ? 0.7 : 0.45) ? calme + dt : 0;
      if (k > dit || calme > (presse > 0 ? 0.3 : 8)) { if (k > dit) dit = k; else { dit--; gene = Math.min(0.75, gene + 0.25); } calme = 0; if (D.nature && D.nature.alleger) D.nature.alleger(dit); }
      MQ.portee = MQ0.portee * (1 - (Q.recul || 0.25) * gene); m.uniformes.uGrille.value.w = MQ.portee; if (DQ) { DQ.batiMax = MAISONS0 * (1 - 0.5 * gene); DQ.bati = PORTEE0 * (1 - 0.25 * gene); }
    }
    var DQ = sim.decor && sim.decor.QUALITES && sim.decor.QUALITES[nomQ], MAISONS0 = DQ ? DQ.batiMax : 0, PORTEE0 = DQ ? DQ.bati : 0;      // le décor commun relit ces deux nombres à chaque image ; ils sont à nous (DECORS), rendus à la fin

    /* ================================================================ à chaque image */
    var temps = 0, neuf = true, sj = { x: 0, y: 0, z: 0 }, msMaj = 0, msMonde = 0, ph = { f: 0 }, humide = 0, gabL = 0.6, gabl = 1.05;
    function lireCamera(camera) { var e; camera.updateMatrixWorld(); e = camera.matrixWorld.elements; ax = e[12] - X0; ay = e[13]; az = e[14] - Z0; U.uOeil.value.set(ax, ay, az); trans.makeTranslation(e[12], e[13], e[14]); }
    /*
     * L’œil, comme un téléphone, s’ouvre quand tout ce qui l’entoure est à l’ombre. On regarde la part du soleil et le couvert en quatre points, du véhicule à trente mètres
     * devant ; expo : ce que le monde commun a choisi, qui se ferme aussi (un peu trop, si près du sol) face au soleil.
     */
    var LOIN = [0, 6, 14, 30], ouverture = 1, forceP = 0, sombre = 1;
    /* la voûte : le ciel tire vers son zénith un quart de lumière en moins quand l’œil s’ouvre au soleil ; l’horizon et la brume restent d’accord. Le dôme est celui du monde commun, ou celui de quad-ciel.js : la même phrase les finit tous deux */
    var uVoute = { value: 1 }, domes = 0;
    function voute() {
      scene.traverse(function (x) {
        var a = x.material, t = '  gl_FragColor = vec4( col, 1.0 );', v = '  vec3 col = mCielDe( d );', f; if (!a || !a.isShaderMaterial || a.uniforms.uVoute) return; f = a.fragmentShader;
        if (f.indexOf('vec3 d = normalize( vDir )') < 0 || f.split(t).length !== 2 || f.split('uniform vec3 uSoleil;').length !== 2) return;
        a.fragmentShader = f.replace(t, '  col *= mix( 1.0, uVoute, smoothstep( 0.0, 0.32, d.y ) );\n' + t).replace('uniform vec3 uSoleil;', 'uniform vec3 uSoleil; uniform float uVoute;'); a.uniforms.uVoute = uVoute; a.needsUpdate = true; domes++;
      });
    }
    function regard(dt, camera, expo, tout) {
      var e = camera.matrixWorld.elements, x = -e[8], z = -e[10], h = Math.sqrt(x * x + z * z) || 1, k, i, j, s = 0, c = 0, u = m.uniformes, a = u.uLumCoul.value, b = u.uCielE.value, S0, C0;
      for (k = 0; k < 4; k++) {
        i = borne(Math.floor((bx + x / h * LOIN[k]) / COTE * NB), 0, NB - 1); j = borne(Math.floor((bz + z / h * LOIN[k]) / COTE * NB), 0, NB - 1);
        s += bal.sortie[(j * NB + i) * 4 + 1] / 1020; c += boisB[j * NB + i] > 28 ? 0.13 : 0.25;
      }
      S0 = (0.2126 * a.x + 0.7152 * a.y + 0.0722 * a.z) * Math.max(u.uLumDir.value.y, 0); C0 = 0.2126 * b.x + 0.7152 * b.y + 0.0722 * b.z;
      sombre = 0.015 + 0.985 * Math.max(u.uNuit.value, 1 - lisse(0.10, 0.75, S0 + C0)); U.uPhares.value.w = forceP * sombre;
      U.uReglage.value.w = 1 / ((0.2126 * a.x + 0.7152 * a.y + 0.0722 * a.z) * Math.max(u.uLumDir.value.y, 0.22) * 1.12 + C0 * 1.22 + 1e-4);
      k = Math.pow((S0 + C0 + 1e-3) / (S0 * s + C0 * c + 1e-3), 0.26); ouverture += (borne(k, 1, 1.8) - ouverture) * Math.min(1, tout ? 1 : dt * 0.9);
      /* à l’aube et au crépuscule, le monde commun plafonne son exposition : on ouvre encore un peu, sans éclaircir la nuit */
      k = borne(Math.sqrt(1.1 / ((S0 + C0) * m.exposition + 1e-3)), 1, 1 + 0.5 * lisse(0.03, 0.11, C0));
      /* ciel couvert, en plein jour : l’œil s’ouvre d’une demi-valeur ; sans cela, la pluie de quinze heures a l’air d’un soir */
      k *= 1 + 0.45 * (1 - lisse(0.15, 0.45, S0 / (S0 + C0 + 1e-3))) * lisse(0.25, 0.45, C0);
      /*
       * Plein soleil : un sol clair est, en vrai, plus lumineux que le bleu du ciel. Ici le ciel l’emportait du double, et le plateau de midi avait l’air brun. L’œil s’ouvre donc d’un tiers, moins quand le soleil est haut (les galets
       * brûleraient), et la voûte retient ce qu’elle y gagnerait (uVoute, § voute). La nuit, il rend aux ombres ce que la courbe de couleur, moins relevée qu’avant, leur prend.
       */
      s = lisse(0.30, 0.60, S0 / (S0 + C0 + 1e-3)) * (1 - u.uNuit.value); k *= (1 + 0.33 * s * (1 - lisse(0.55, 0.85, u.uLumDir.value.y))) * (1 + 0.20 * u.uNuit.value);
      uVoute.value = 1 - 0.24 * s;
      return expo * ouverture * k * Math.pow(borne(m.exposition / expo, 1, 1.7), 0.7);
    }
    function avancer(dt, camera, sujet, tout) {
      var t0 = maintenant(), so, r, k, c;
      dt = borne(dt || 0, 0, 0.25); temps += dt;
      lireCamera(camera);
      if (sujet) { sj.x = sujet.x; sj.y = sujet.y; sj.z = sujet.z; } else { sj.x = ax + X0; sj.z = az + Z0; sj.y = Math.min(ay, S.dedans(sj.x, sj.z, -40) ? S.hauteur(sj.x, sj.z) + 1 : ay); }
      bx = sj.x - X0; by = sj.y; bz = sj.z - Z0; U.uSujet.value.set(bx, by, bz); if (photo) suivrePhoto(dt, 1);
      r = blocs(2, tout); rayonF = tout || r < rayonF ? r : Math.min(r, rayonF + dt * 24); U.uFenR.value.set(bx, bz, rayonF * 0.70, rayonF);
      if (allege !== visee) { allege = tout ? visee : Math.max(visee, allege - dt * 0.12); U.uReglage.value.x = detail * allege * allege; }
      borner(dt, camera, tout); finesse = U.uCarre.value.w = Q.maille * allege * (photo ? 0.86 : 1) * (1 - (Q.recul || 0.25) * gene);      // la photo fine porte ses propres pentes : un quart de mailles en moins
      m.gabarit(9); so = maintenant(); m.maj(dt, camera, sj); villes(camera); if (ciel) ciel.maj(dt, camera, sujet || sj); else retoucherCiel(); planter(); maisons(); if (D.maisons) D.maisons.maj(camera, sj.x, by, sj.z, tout); masquer(tout); lointain(ax + X0, az + Z0); U.uCouv.value.z = montee; plantDe.x = D.nature ? U.uCouv.value.x : 60; plantDe.y = D.nature ? U.uCouv.value.y : 100; msMonde += (maintenant() - so - msMonde) * 0.05;
      renderer.toneMappingExposure = regard(dt, camera, renderer.toneMappingExposure, tout);
      majSoleil(1.2, tout); ombresProches(camera, tout);
      /* cartes d’ombres vues de la caméra */
      if (Q.ombre) U.uFixeM.value.copy(mFixe).multiply(trans);
      so = m.lumiereSoleil;
      if (U.uFine.value) { c = so.shadow.camera; if (c.far !== 360) { c.near = 160; c.far = 360; c.updateProjectionMatrix(); so.shadow.bias = -0.006; } so.updateMatrixWorld(); so.target.updateMatrixWorld(); so.shadow.updateMatrices(so); U.uFineM.value.copy(so.shadow.matrix).multiply(trans); cadrerOmbres(so, tout ? 9 : dt); }
      /* humidité du jour : celle de la mission, et la pluie qui tombe */
      k = Math.max(S.humidite || 0, m.uniformes.uPluie.value * 0.9); humide += (k - humide) * (tout ? 1 : Math.min(1, dt * 0.05)); U.uVoile.value = 0.75 * lisse(0.12, 0.85, m.meteoActuelle.nuages); U.uReglage.value.y = humide;
      U.uReglage.value.z = 0.25 + 0.08 * Math.max(lisse(0.25, 0.45, humide), lisse(0.42, 0.18, m.uniformes.uLumDir.value.y));
      U.uBalD.value.z = D.nature ? 1 : 0;
      if (sujet && sujet.cap !== undefined) { c = sujet.cap * Math.PI / 180; U.uCorps.value[0].set(bx, by, bz, fine() ? 1 : 2); U.uCorpsD.value[0].set(Math.cos(c), Math.sin(c), gabL, gabl); assiette(0, sujet.q); } else U.uCorps.value[0].w = 0;
      autres(tout ? 9 : dt);
      choisir(camera);
      elaguer();
      if (E && E.maj) E.maj(dt, camera, sujet || sj);
      msMaj += (maintenant() - t0 - msMaj) * 0.05;
    }
    /* après une création ou une reprise, la première image met tout en place d’un coup : heure, sol mouillé, œil fait à l’ombre */
    D.maj = function (dt, camera, sujet) { if (mort) return; images++; avancer(dt, camera, sujet, neuf); neuf = false; };
    D.roue = function (i, etat, vehicule) { if (E && E.roue) E.roue(i, etat, vehicule); };
    D.effet = function (nom, x, y, z, force, dx, dy, dz) { if (E && E.effet) E.effet(nom, x, y, z, force, dx, dy, dz); };
    /* la force demandée est celle de la nuit ; le jour la noie (voir regard) : on peut rouler feux allumés */
    D.phares = function (x, y, z, dx, dy, dz, force) { forceP = force || 0; U.uPhares.value.set(x - X0, y, z - Z0, forceP * sombre); if (force) U.uPharesD.value.set(dx, dy, dz).normalize(); };
    D.gabarit = function (l, L, garde) { gabL = l || 0.6; gabl = L || 1.05; };
    D.ombresFixes = function () { fixeSale = true; };
    /* le téléphone peine (surLent de l’écran commun) : un sol à mailles plus larges, des matières moins loin, en deux ou trois secondes et sans à-coup. n : 0, rien ; 1, un cinquième des triangles en moins ; 2, un tiers */
    D.alleger = function (n) { visee = n > 1 ? 0.62 : n > 0 ? 0.80 : 1; if (visee > allege) allege = visee + 1e-6; chaud = n > 1 ? 2 : n > 0 ? 1 : 0; if (dit > chaud && D.nature && D.nature.alleger) D.nature.alleger(dit); };        // la partie vient de régler la nature : si la borne l’avait déjà mise plus bas, elle y reste
    /* les arbres lointains : le décor commun relit ses photos, puis les plante tous d’un coup ; sans cela, ils pousseraient pendant les premières secondes de conduite */
    function bois(x, y, z) {
      var d = m.decor, c;
      if (!d || !d.maj || !d.attendre) return null;
      c = new THREE.PerspectiveCamera(60, 2, 0.1, 1000); c.position.set(x, y, z); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
      d.maj(0.016, c, null);
      return d.attendre().then(function () { if (mort) return; d.maj(0.016, c, null); planter(); maisons(); });
    }
    /*
     * Les nuanceurs, compilés avant que l’on voie quoi que ce soit : sans cela, la première image les compile tous et s’arrête plusieurs secondes. On ne prend que ce qui se dessine, et ce qui ne tardera
     * pas (userData.bientot : poussière, eau, traces). Le moteur les lance ensemble et ne bloque pas ; on attend six secondes au plus, puis une image de quatre points, derrière le rideau, fait ce que lui
     * seul sait faire : les nuanceurs d’ombre et l’envoi des textures et des modèles.
     */
    var camera0 = null, sj0 = { x: 0, y: 0, z: 0 };
    function compiler(x, z, camera, seule) {
      var vus = {}, liste = [], c = camera, tri = { traverse: function (f) { liste.forEach(f); }, traverseVisible: rien }, attente;
      function voir(ob) {
        var a = ob.material, k; if (!ob.visible && !ob.userData.bientot) return;
        if (a && ob.geometry) {
          k = (Array.isArray(a) ? a.map(function (b) { return b.uuid; }).join() : a.uuid) + (ob.isInstancedMesh ? 'i' : '') + (ob.isSkinnedMesh ? 's' : '') + (ob.receiveShadow ? 'o' : '') + (ob.geometry.attributes.color ? 'c' : '') + (ob.geometry.morphAttributes.position ? 'm' : '');
          if (!vus[k]) { vus[k] = 1; liste.push(ob); }
        }
        for (k = 0; k < ob.children.length; k++) voir(ob.children[k]);
      }
      if (!c) { c = camera0 = camera0 || new THREE.PerspectiveCamera(75, 2, 0.2, 60000); c.position.set(x - 4, by + 2.4, z); c.lookAt(x + 6, by + 0.6, z); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert(); }
      sj0.x = x; sj0.y = by; sj0.z = z; if (D.nature && D.nature.maj) D.nature.maj(0.016, c, sj0);
      avancer(0.016, c, sj0, true); voir(scene);
      attente = lies(renderer.compile(tri, c, scene));
      return Promise.race([attente, new Promise(function (ok) { setTimeout(ok, 6000); })]).then(function () { if (seule()) coulisse(c); relever(); }, function () { /* la première image les compilera */ });
    }
    /* compileAsync de three.js regarde ses programmes toutes les dix millisecondes, et lève une erreur si l’on quitte avant qu’ils soient prêts. Ici, on cesse de regarder */
    function lies(mats) {
      return new Promise(function (ok) {
        (function voir() {
          var reste = 0; if (!mort) mats.forEach(function (a) { var p = renderer.properties.get(a).currentProgram; if (p && !p.isReady()) reste++; });
          if (reste) setTimeout(voir, 20); else ok();
        })();
      });
    }
    /*
     * Au premier dessin d’un programme, le moteur contrôle sa liaison et relève ses variables : des dizaines de questions auxquelles la carte graphique répond sur-le-champ, en arrêtant tout. Pour ce qui
     * est encore caché (les traces de roues, certaines ombres), ce serait un à-coup dans les premiers mètres ; on le fait ici.
     */
    function relever() { var l = renderer.info.programs || [], i; if (!mort) for (i = 0; i < l.length; i++) if (l[i].getUniforms) { l[i].getUniforms(); l[i].getAttributes(); } }
    /* une image entière, mais réduite à quatre points dans un coin de l’écran */
    function coulisse(c) {
      var v = renderer.getViewport(new V4()), s = renderer.getScissor(new V4()), t = renderer.getScissorTest();
      try { renderer.setViewport(0, 0, 2, 2); renderer.setScissor(0, 0, 2, 2); renderer.setScissorTest(true); renderer.render(scene, c); }
      finally { renderer.setViewport(v); renderer.setScissor(s); renderer.setScissorTest(t); }
    }
    /* tout net autour d’un point : fenêtre fine, lumière, ombres, photos et arbres du lointain, eau ; plus rien ne vole */
    var images = 0, preparations = 0;
    D.preparer = function (x, z, camera) {
      var c = camera || null, ici = ++preparations, avant = images;
      /* un autre saut a pris la suite : ce point-ci n’intéresse plus personne */
      function passee() { return parti() || ici !== preparations; }
      /* la partie dessine pendant ce temps (elle garde sa boucle sous le fondu, ou n’a pas attendu) : ses images font l’affaire, et la nôtre, de quatre points, serait un éclair noir */
      function seule() { return !passee() && images === avant; }
      if (E && E.vider) E.vider();
      return new Promise(function (ok) {
        /* la nature aussi, si la partie nous l’a confiée : ses carreaux suivent le véhicule pas à pas, un saut les laisserait nus */
        function eau() { Promise.race([Promise.all([E && E.prete, ciel && ciel.prete, photo && photo.pret(x, z), bois(x, by + 2, z), D.nature && D.nature.preparer ? D.nature.preparer(x, z) : null]), new Promise(function (r) { setTimeout(r, 12000); })]).then(fin, fin); }
        function fin() { if (passee()) { ok(); return; } try { compiler(x, z, c, seule).then(function () { if (!passee()) neuf = fixeSale = true; ok(); }, function () { ok(); }); } catch (e) { if (root.console) root.console.warn('quad-decor : compilation', e); ok(); } }
        (function suite() {
          if (passee()) { ok(); return; }
          F.suivre(x, z, 14); if (F.reste) { ceder(suite); return; }
          bx = x - X0; bz = z - Z0; by = S.hauteur(x, z); rayonF = blocs(1e9, true); fixeSale = true; neuf = true; recense = 0;
          m.preparer(x, by + 2, z, c).then(eau, eau);
        })();
      });
    };
    D.stats = function () {
      var k, t = 0, r = renderer.info.render, q, M = {}; for (k in postes) t += postes[k];
      /* tout ce que cette scène garde sur la carte graphique, machines exceptées : c’est à celui qui les crée d’ajouter leurs « octets ». Le monde commun compte aussi le décor commun et les effets, qui le lui disent */
      M.decor = t; M.monde = m ? m.stats().megaoctets : 0; q = D.nature && D.nature.stats ? D.nature.stats() : null; M.nature = q ? q.mo || 0 : 0; q = ciel ? ciel.stats() : null; M.ciel = q ? q.megaoctets || 0 : 0;
      for (k in M) M[k] = Math.round(M[k] * 10) / 10; M.total = Math.round((M.decor + M.monde + M.nature + M.ciel) * 10) / 10;
      return { memoire: M, gene: Math.round(gene * 100) / 100, imageSeule: imageT, appels: r.calls, triangles: r.triangles, caches: nCaches, carreauxCaches: nCarreaux, carreaux: nC, trianglesSol: nC * N * N * 2, megaoctets: Math.round(t * 10) / 10, postes: copie(postes), monde: m ? m.stats().megaoctets : 0, ms: Math.round(msMaj * 100) / 100, msMonde: Math.round(msMonde * 100) / 100, rayon: Math.round(rayonF * 10) / 10, calculs: bal ? bal.reste() + (bande < 0 ? 0 : 8 - bande) : 0, effets: E && E.stats ? E.stats() : null, ciel: ciel ? ciel.stats() : null, photo: photo ? photo.stats() : null };
    };
    D.uniformes = U;
    function tons(oui) {
      var C = THREE.ShaderChunk, k = 'tonemapping_pars_fragment'; if (!C || !C[k]) return;
      C[k] = oui ? C[k].replace(TON_LIBRE, TON) : C[k].replace(TON, TON_LIBRE); if (oui && C[k].indexOf(TON) >= 0) renderer.toneMapping = THREE.CustomToneMapping;
    }
    D.detruire = function () {
      if (mort) return; mort = true; if (DQ) { DQ.batiMax = MAISONS0; DQ.bati = PORTEE0; } if (monOeil && scene.onAfterRender === compter) scene.onAfterRender = apres; if (monOeil && scene.onBeforeRender === noter) scene.onBeforeRender = avantR; monOeil = null; if (dire && root.console.warn === taire) root.console.warn = dire; if (ciel) try { ciel.detruire(); } catch (e) { /* rien */ } tons(false);
      if (E && E.detruire) try { E.detruire(); } catch (e) { /* rien */ }
      if (D.ponts && D.ponts.detruire) try { D.ponts.detruire(); } catch (e) { /* rien */ }
      if (D.maisons) try { D.maisons.detruire(); } catch (e) { /* rien */ }
      if (maille) scene.remove(maille); if (photo) photo.detruire(); photo = null;
      if (m) try { m.detruire(); } catch (e) { /* rien */ }
      if (W) W.detruire();
      jetables.forEach(function (x) { if (x.depthTexture) x.depthTexture.dispose(); x.dispose(); }); jetables.length = 0; fixes.length = suites.length = nSuites = 0;
      carte = hautB = boisB = bal = horizon = D.horizon = gKm = gNu = gDecor = lesBatis = D.maisons = null; masques.length = engins.length = 0; D.nature = null;
    };

    /* ================================================================ fabrication, dans l’ordre */
    var donM = null;
    /* o.vivant (facultatif) : faux dès que le joueur a touché « Annuler » ; la fabrication s’arrête à l’étape suivante */
    function parti() { return mort || !!(o.vivant && !o.vivant()); }
    function verifie() { if (parti()) { var x = new Error('terrain fermé'); x.code = 'annule'; throw x; } }
    progres(0, 'Le terrain prend forme…');
    return Promise.resolve().then(function () {
      var c = o.carte || S.carte, id;
      if (c) return c;
      id = S.id; return Promise.all([paquets.tampon('cartes/' + id + '-relief.bin'), paquets.tampon('cartes/' + id + '-sol.bin'), paquets.tampon('cartes/' + id + '-fin.bin').catch(rien)]).then(function (t) { return sim.quadSol.decoder({ id: id, relief: t[0], sol: t[1], fin: t[2] }, { surPart: function (p) { progres(0.12 * p, 'Le terrain prend forme…'); } }); });
    }).then(function (c) {
      verifie(); carte = c;
      return derouler(travauxRelief(), function (p) { progres(0.12 + 0.06 * p, 'Le terrain prend forme…'); });
    }).then(function () { verifie(); return paquets.json('matieres/matieres.json'); }).then(function (t) {
      table = Array.isArray(t) ? t : t.matieres; choisirCouches();
      return derouler(travauxNatures().concat(travauxPistes(), travauxMares()));
    }).then(photoFine).then(matieresFines).then(function (oui) { if (!oui && coucheP >= 0) { listeC.pop(); NC--; coucheP = -1; } return oui ? null : paquets.image('matieres/couleur.webp'); }).then(function (i) {
      function rendre() { fermer(i); }
      return Promise.resolve().then(function () { verifie(); progres(0.2, 'La roche, la terre et la boue…'); return i ? assemblerMatieres(i) : null; }).then(rendre, function (x) { rendre(); throw x; });
    }).then(function () { return paquets.image('cartes/' + S.id + '-photo.webp'); }).then(function (img) {
      function leBruit() { var n = 256, t = texture(bruit(n), n, n, THREE.RGBAFormat, THREE.UnsignedByteType, null, true); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; U.uBruit.value = envoyer(t); poste('bruit', n * n * 5.34); }
      function leSemis() {
        var n = photo ? 256 : Q.semis, nc = photo ? 3 : 2, d = semis(n), t; if (photo) { t = new Uint8Array(n * n * 12); t.set(d); t.set(bruit(n), n * n * 8); d = t; }      /* sous la photo fine, le semis ne sert plus qu’aux cimes ; il héberge le bruit */
        t = garder(new THREE.DataArrayTexture(d, n, n, nc)); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
        t.generateMipmaps = true; t.unpackAlignment = 1; t.anisotropy = Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; renderer.initTexture(t); t.image = { data: null, width: n, height: n, depth: nc }; U.uSemis.value = t; poste('cimes, pierres et touffes', n * n * 4 * nc * 1.3333);
      }
      return Promise.resolve().then(function () { verifie(); progres(0.26, 'La photo aérienne…'); return derouler([{ n: 1, f: function () { preparerPhoto(img); } }, { n: 1, f: leBruit }, { n: 1, f: leSemis }]); }).then(null, function (x) { fermer(img); throw x; });
    }).then(function () {
      verifie();
      D.matieres = { uniformes: { uMatA: U.uMatA, uMatB: U.uMatB, uMatP: U.uMatP, uMatM: U.uMatM, uMatG: U.uMatG, uMatR: U.uMatR, uBruit: U.uBruit }, couches: NC, fines: !!fines, couche: function (n) { return coucheDe[n & 31]; }, glsl: '#define Q_COUCHES ' + NC + '\n' + (Q.eco ? '#define Q_ECO\n' : '') + (fines ? '#define Q_FINES\n' : '') + G_MATIERE_U + '\n' + G_COULEUR + '\n' + G_MATIERE };
      donM = donneesMonde(o.donnees);
      return sim.monde.creer({ donnees: donM, renderer: renderer, scene: scene, heure: o.heure, qualite: nomQ, sansDecor: true, depart: { x: (o.depart || {}).x || X0 + COTE / 2, z: (o.depart || {}).z || Z0 + COTE / 2, y: 0 }, progres: function (p, t) { verifie(); progres(0.3 + 0.45 * p, t); } });
    }).then(function (monde) {
      if (parti()) { monde.detruire(); verifie(); }
      m = D.monde = monde; tons(true); brancher(); fondre(); reglerCiel(); m.meteo(o.meteo || {});
      if (nomQ === 'quad-eco') scene.traverse(function (g) { if (g.name === 'monde') g.traverse(function (x) { var a = x.material; if (a && a.isShaderMaterial && a.defines && a.uniforms.uLoinN && !a.defines.ECO) { a.defines.ECO = 1; a.needsUpdate = true; } }); });
      if (!sim.decor || !sim.decor.creer || o.sansDecor) return null;
      return sim.decor.creer({ monde: mondeDecor(), donnees: donneesDecor(), renderer: renderer, scene: scene, qualite: nomQ, sans: 'aeroports,ombres,circulation,bateaux' + (cielPropre ? ',nuages,pluie' : ''), progres: function (p) { progres(0.76 + 0.08 * p, 'Les villages et les forêts…'); } }).then(function (d) {
        m.decor = d; if (d.heure) d.heure(m.heureActuelle); if (d.meteo) d.meteo(m.meteoActuelle);
      }, function (e) { if (root.console) root.console.warn('quad-decor : décor commun indisponible', e); });
    }).then(function () {
      verifie(); progres(0.86, 'La lumière du jour…'); uneLampe.length = 0;
      if (cielPropre) try { ciel = D.ciel = sim.quadCiel.creer({ THREE: THREE, renderer: renderer, scene: scene, monde: m, sol: S, paquets: paquets, qualite: nomQ }); } catch (e) { if (root.console) root.console.warn('quad-decor : ciel indisponible', e); }
      voute(); creerSoleil(); creerHorizon(); creerFenetre(); creerOmbres(); if (lampe) uneLampe.push(lampe);
      majSoleil(0, true); creerSol();
      if (!sim.quadEffets || !sim.quadEffets.creer) return null;
      return Promise.resolve(sim.quadEffets.creer({ THREE: THREE, renderer: renderer, scene: scene, monde: m, sol: S, habiller: D.habiller, fenetre: W, qualite: nomQ })).then(function (e) { E = D.effets = e; scene.traverse(function (x) { if (/^(eau|poussière|traces)/.test(x.name)) x.userData.bientot = true; }); }, function (e) { if (root.console) root.console.warn('quad-decor : effets indisponibles', e); });
    }).then(function () {                                                                        // les ponts de la rivière, sur les cartes qui en ont
      var P = sim.quadPonts; if (mort || !P || !P.creer || !((carte.meta || {}).ponts || []).length) return null;
      return Promise.resolve(P.creer({ THREE: THREE, renderer: renderer, scene: scene, monde: m, sol: S, carte: carte, habiller: D.habiller, qualite: nomQ })).then(function (p) { D.ponts = p; if (mort && p && p.detruire) p.detruire(); }, function (e) { if (root.console) root.console.warn('quad-decor : ponts indisponibles', e); });
    }).then(function () {                                                                        // les maisons du bord des pistes, en volume (quad-maisons.js)
      var P = sim.quadMaisons; if (mort || !P || !P.creer || !(carte.lesMurs || []).length) return null; progres(0.9, 'Les maisons…');
      return P.creer({ THREE: THREE, renderer: renderer, scene: scene, monde: m, sol: S, carte: carte, habiller: D.habiller, qualite: nomQ, paquets: paquets, demi: Q.demi, aniso: Q.aniso, toits: lesBatis ? P.toitsDe(lesBatis, o.donnees.monde.zone) : null }).then(function (p) { if (mort) { p.detruire(); return; } D.maisons = p; poste('maisons', p.stats().octets + (p.stats().textures || 0)); maisons(); }, function (e) { if (root.console && !mort) root.console.warn('quad-decor : maisons indisponibles', e); });
    }).then(function () { verifie(); progres(0.92, 'Le sol sous les roues…'); return D.preparer((o.depart || {}).x || X0 + COTE / 2, (o.depart || {}).z || Z0 + COTE / 2); }).then(function () { progres(1, 'Prêt'); return D; })['catch'](function (e) { D.detruire(); throw e; });
  }

  GG.sim.quadDecor = { creer: creer, NIVEAUX: NIVEAUX, MONDES: MONDES, DECORS: DECORS, Horizon: Horizon, sommets: sommets, compare: compare };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.quadDecor;
})(typeof self !== 'undefined' ? self : globalThis);
