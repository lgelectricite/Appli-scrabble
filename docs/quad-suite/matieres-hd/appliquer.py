#!/usr/bin/env python3
"""Branchement des matières en haute finesse : applique les retouches aux fichiers du moment (décor, images, plantes et rochers, ponts), SANS toucher au dépôt.

    python3 appliquer.py [dépôt] [dossier de sortie] [sans-route]      écrit quad-decor.js, quad-images.js, quad-nature.js, quad-ponts.js et branchement.diff dans le dossier de sortie

sans-route : sans les fissures et l’usure du goudron, dessinées à l’échelle de la route (elles ne touchent, elles aussi, que la haute finesse).

Chaque retouche remplace un texte exact, présent une seule fois : si le fichier a changé à cet endroit, l’outil s’arrête et dit où.
"""
import difflib, os, sys

DEPOT = sys.argv[1] if len(sys.argv) > 1 else '/home/user/appli-scrabble'
SORTIE = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.abspath(__file__))

IMAGES = [
    # l’en-tête
    ("""GG.sim.quadImages.texture(THREE, renderer, P, nom, { repete, aniso, envoyer }) → THREE.CompressedTexture ou CompressedArrayTexture
 *        userData.octets : son poids dans la carte graphique, réductions comprises
""", """GG.sim.quadImages.texture(THREE, renderer, P, nom, { repete, aniso, envoyer, couches, depuis }) → THREE.CompressedTexture ou CompressedArrayTexture
 *        couches : [numéros] ne prend que ces couches du tableau, dans cet ordre ; depuis : n saute les n plus grandes tailles
 *        userData.octets : son poids dans la carte graphique, réductions comprises
"""),
    ("""    var f = (P.fiche.images || {})[nom], t; o = o || {};
    if (!f) throw new Error('image absente : ' + nom);
    t = fabrique(THREE, f, function (i) { return P.corps(f.niveaux[i][0], f.niveaux[i][1]); });
""", """    var f = (P.fiche.images || {})[nom], t, c, n; o = o || {};
    if (!f) throw new Error('image absente : ' + nom);
    c = f.couches ? o.couches : null; n = Math.min(o.depuis || 0, f.niveaux.length - 1);
    if (c || n) {
      if (c && c.some(function (k) { return !(k >= 0 && k < f.couches); })) throw new Error('couche absente : ' + nom);
      f = { bloc: f.bloc, srgb: f.srgb, l: Math.max(1, f.l >> n), h: Math.max(1, f.h >> n), couches: c ? c.length : f.couches, toutes: f.couches, niveaux: f.niveaux.slice(n) };
    }
    t = fabrique(THREE, f, function (i) {
      var d = P.corps(f.niveaux[i][0], f.niveaux[i][1]), q, r, k; if (!c) return d;
      q = d.length / f.toutes; r = new Uint8Array(q * c.length);
      for (k = 0; k < c.length; k++) r.set(d.subarray(c[k] * q, (c[k] + 1) * q), k * q);
      return r;
    });
"""),
]

DECOR = [
    # ---- le nuanceur : un seul texte, deux lectures
    ("""  var G_MATIERE = [
    'vec2 qDev = vec2( 0.0 );',
""", """  /* Q_FINES : les matières de la haute finesse (matieres-hd.bin, § 3.4). uMatA : couleur (la carte graphique la rend en linéaire), hauteur ; uMatB : normale x, normale y, rugosité, creux ; uMatG[c].w : creux moyen */
  var G_MATIERE = [
    '#ifdef Q_FINES', '#define Q_HAUT a', '#else', '#define Q_HAUT g', '#endif',
    'vec2 qDev = vec2( 0.0 );',
"""),
    ("""    '  vec4 P = uMatP[ n ]; vec2 g1 = dx * P.x, g2 = dy * P.x, v = u * P.x; float c = float( n );',
""", """    '  vec4 P = uMatP[ n ]; vec2 g1 = dx * P.x, g2 = dy * P.x, v = u * P.x; float c = float( n );',
    /* un peu plus net que le filtre ne le ferait, jusqu’à onze mètres : mesuré, 0,7 rend le détail d’une image parfaite, et ne scintille pas plus qu’elle */
    '#ifdef Q_FINES',
    '  { float f = mix( 0.7, 1.0, clamp( loin, 0.0, 1.0 ) ); g1 *= f; g2 *= f; }',
    '#endif',
"""),
    ("""    '#ifndef Q_ECO',
    '  if ( P.y > 0.03 && uMatR[ n ].w > 0.5 && dot( qDev, qDev ) > 1e-4 ) {',
""", """    '#if defined( Q_FINES ) && ! defined( Q_ECO )',
    '  float raide = 0.0; vec2 flanc = vec2( 0.0 ), f1 = g1 * 4.3, f2 = g2 * 4.3;',
    '#endif',
    '#ifndef Q_ECO',
    '  if ( P.y > 0.03 && uMatR[ n ].w > 0.5 && dot( qDev, qDev ) > 1e-4 ) {',
"""),
    ("""    '      y -= 0.16667; g = textureGrad( uMatA, vec3( o + w * ( y - 0.5 ), c ), g1, g2 ).g - y;',
    '      if ( g > 0.0 ) { y += 0.16667 * g / ( g - f + 1e-4 ); break; } f = g;',
    '    }',
    '    v += w * ( y - 0.5 );',
""", """    '      y -= 0.16667; g = textureGrad( uMatA, vec3( o + w * ( y - 0.5 ), c ), g1, g2 ).Q_HAUT - y;',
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
"""),
    ("""k = smoothstep( 0.36, 0.64, k + ( B.g - A.g ) * 0.55 * ( 1.0 - abs( 2.0 * k - 1.0 ) ) );',
    '    A = mix( A, B, k );',""", """k = smoothstep( 0.36, 0.64, k + ( B.Q_HAUT - A.Q_HAUT ) * 0.55 * ( 1.0 - abs( 2.0 * k - 1.0 ) ) );',
    '    A = mix( A, B, k );',"""),
    ("""    '  vec4 T = textureGrad( uMatB, vec3( v + ( k > 0.5 ? ob : oa ), c ), g1, g2 );',
    '  vec2 q = ( A.ba * 2.0 - 1.0 ) * P.z; m.s = vec2( - q.x, q.y ) / sqrt( max( 0.08, 1.0 - dot( q, q ) ) );',
""", """    '  vec4 T = textureGrad( uMatB, vec3( v + ( k > 0.5 ? ob : oa ), c ), g1, g2 );',
    '#ifdef Q_FINES',
    '#ifndef Q_ECO',
    '  if ( k > 0.03 && k < 0.97 ) T = mix( T, textureGrad( uMatB, vec3( v + ( k > 0.5 ? oa : ob ), c ), g1, g2 ), min( k, 1.0 - k ) );',
    '#endif',
    '  vec2 q = ( T.rg * 2.0 - 1.0 ) * P.z; m.c = A.rgb / uMatG[ n ].rgb;',
    '#else',
    '  vec2 q = ( A.ba * 2.0 - 1.0 ) * P.z;',
    '#endif',
    '  m.s = vec2( - q.x, q.y ) / sqrt( max( 0.08, 1.0 - dot( q, q ) ) );',
"""),
    ("""    '    vec4 G = textureGrad( uMatA, vec3( v * 4.3 + 0.61, c ), g1 * 4.3, g2 * 4.3 );',
    '    q = ( G.ba * 2.0 - 1.0 ) * P.z; m.s -= vec2( - q.x, q.y ) * ( 0.45 * loin ); A.r -= ( G.r - uMatG[ n ].w ) * 0.55 * loin;',
""", """    '#ifdef Q_FINES',
    '    vec4 G = textureGrad( uMatB, vec3( ( v + flanc ) * 4.3 + 0.61, c ), f1, f2 );',
    '    q = ( G.rg * 2.0 - 1.0 ) * P.z; m.s -= vec2( - q.x, q.y ) * ( mix( 0.45, 0.80, raide ) * loin ); m.c = mix( m.c, vec3( 1.0 ), 0.3 * raide ) * ( 1.0 - ( G.a - uMatG[ n ].w ) * mix( 0.9, 1.5, raide ) * loin );',
    '#else',
    '    vec4 G = textureGrad( uMatA, vec3( v * 4.3 + 0.61, c ), g1 * 4.3, g2 * 4.3 );',
    '    q = ( G.ba * 2.0 - 1.0 ) * P.z; m.s -= vec2( - q.x, q.y ) * ( 0.45 * loin ); A.r -= ( G.r - uMatG[ n ].w ) * 0.55 * loin;',
    '#endif',
"""),
    ("""clamp( loin - 1.0, 0.0, 1.0 ); A.r = mix( uMatG[ n ].w, A.r, petit ); m.s *= petit;',
""", """clamp( loin - 1.0, 0.0, 1.0 ); m.s *= petit;',
    '#ifdef Q_FINES',
    '    m.c = mix( vec3( 1.0 ), m.c, petit );',
    '#else',
    '    A.r = mix( uMatG[ n ].w, A.r, petit );',
    '#endif',
"""),
    ("""    '    vec4 G = textureGrad( uMatA, vec3( R * v * e + 0.37, c ), R * g1 * e, R * g2 * e );',
    '    q = ( G.ba * 2.0 - 1.0 ) * P.z; m.s += ( vec2( - q.x, q.y ) * R ) * ( 0.55 * min( loin, 1.0 ) );',
    '    A.r += ( G.r - uMatG[ n ].w ) * 0.70 * min( loin, 1.0 ); A.g = mix( A.g, G.g, 0.45 * min( loin, 1.0 ) );',
""", """    '    vec4 G = textureGrad( uMatA, vec3( R * v * e + 0.37, c ), R * g1 * e, R * g2 * e );',
    '#ifdef Q_FINES',
    '    q = ( textureGrad( uMatB, vec3( R * v * e + 0.37, c ), R * g1 * e, R * g2 * e ).rg * 2.0 - 1.0 ) * P.z; m.c *= mix( 1.0, qClarte( G.rgb ) / qClarte( uMatG[ n ].rgb ), 0.70 * min( loin, 1.0 ) );',
    '#else',
    '    q = ( G.ba * 2.0 - 1.0 ) * P.z; A.r += ( G.r - uMatG[ n ].w ) * 0.70 * min( loin, 1.0 );',
    '#endif',
    '    m.s += ( vec2( - q.x, q.y ) * R ) * ( 0.55 * min( loin, 1.0 ) ); A.Q_HAUT = mix( A.Q_HAUT, G.Q_HAUT, 0.45 * min( loin, 1.0 ) );',
"""),
    ("""    '  m.c = qRvb( A.r, T.rg ) / uMatG[ n ].rgb; m.h = A.g; m.r = T.b; m.a = T.a;',
""", """    '#ifndef Q_FINES',
    '  m.c = qRvb( A.r, T.rg ) / uMatG[ n ].rgb;',
    '#endif',
    '  m.h = A.Q_HAUT; m.r = T.b; m.a = T.a;',
"""),
    ("""    '    if ( mur == 0 && dist < 12.0 ) { float ra = - dot( vRel, Ng ) / dist; qDev = - vRel.xz / dist * (""",
     """    /* haute finesse : le chemin se mesure le long du sol, pas à l’horizontale ; sans quoi, face à une pente, il est moitié trop long. Et vu de biais, un peu plus court : ses blocs s’étirent moins */
    '    if ( mur == 0 && dist < 12.0 ) { float ra = - dot( vRel, Ng ) / dist;',
    '#ifdef Q_FINES',
    '      qDev = - ( vRel.xz / dist + Ng.xz * ra ) * min( 1.0, max( ra, 0.34 ) / 0.45 )',
    '#else',
    '      qDev = - vRel.xz / dist',
    '#endif',
    '        * ("""),
    # ---- le chargement
    ("""    var table = null, matA, matB;
""", """    var table = null, matA, matB, fines = null;                /* fines : la fiche « hd » du paquet, si les matières de la haute finesse servent */
"""),
    ("""    function assemblerMatieres(couleurs) {
""", """    /* une couche de plus dans les tables du nuanceur : e, sa ligne de matieres.json ; h, ce qui la mesure (la même, ou sa fiche fine) ; g, le diviseur : couleur moyenne et clarté (ou creux) moyenne de la texture ; cl, la couleur du sol */
    function decrire(e, h, g, cl) {
      var n = (e.natures || [])[0], ru = h.rugosite === undefined ? 0.9 : h.rugosite;
      U.uMatP.value.push(new V4(1 / (h.taille || 2), h.relief || 0.02, (h.normale || 1) * (n === 10 ? 0.36 : 1), 0.25 + 0.75 * lisse(0.56, 0.72, ru)));
      U.uMatM.value.push(new V4(cl[0], cl[1], cl[2], e.semis === undefined ? SEMIS[n] || 0 : e.semis));
      U.uMatR.value.push(new V4(e.photo === undefined ? PHOTO[n] || 0.6 : e.photo, dure(e) ? 1 : 0, ru, minerale(e) ? 1 : 0));
      U.uMatG.value.push(new V4(Math.max(g[0], 0.004), Math.max(g[1], 0.004), Math.max(g[2], 0.004), g[3]));
    }
    function couleurDe(e) { return ((e.natures || []).length ? teinteDe(e.natures[0]) : null) || (e.moyennes && e.moyennes[S.id]) || e.moyenne || null; }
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
    function assemblerMatieres(couleurs) {
"""),
    ("""        var e = listeC[k], d, r = 0, v = 0, b = 0, n = 0, q, y, cl;
""", """        var e = listeC[k], d, r = 0, v = 0, b = 0, n = 0, q, g;
"""),
    ("""        r /= n * 255; v /= n * 255; b /= n * 255; y = r * 0.25 + v * 0.5 + b * 0.25; cl = (e.natures || []).length ? teinteDe(e.natures[0]) : null; cl = cl || (e.moyennes && e.moyennes[S.id]) || e.moyenne || [lin(r), lin(v), lin(b)];
        U.uMatP.value.push(new V4(1 / (e.taille || 2), e.relief || 0.02, (e.normale || 1) * ((e.natures || [])[0] === 10 ? 0.36 : 1), 0.25 + 0.75 * lisse(0.56, 0.72, e.rugosite === undefined ? 0.9 : e.rugosite)));
        U.uMatM.value.push(new V4(cl[0], cl[1], cl[2], e.semis === undefined ? SEMIS[(e.natures || [])[0]] || 0 : e.semis));
        U.uMatR.value.push(new V4(e.photo === undefined ? PHOTO[(e.natures || [])[0]] || 0.6 : e.photo, dure(e) ? 1 : 0, e.rugosite === undefined ? 0.9 : e.rugosite, minerale(e) ? 1 : 0));
        U.uMatG.value.push(new V4(Math.max(lin(r), 0.004), Math.max(lin(v), 0.004), Math.max(lin(b), 0.004), y));
        k++;
""", """        r /= n * 255; v /= n * 255; b /= n * 255; g = [lin(r), lin(v), lin(b), r * 0.25 + v * 0.5 + b * 0.25];
        decrire(e, e, g, couleurDe(e) || g);
        k++;
"""),
    ("""    }).then(function () { return paquets.image('matieres/couleur.webp'); }).then(function (i) {
      function rendre() { fermer(i); }
      return Promise.resolve().then(function () { verifie(); progres(0.2, 'La roche, la terre et la boue…'); return assemblerMatieres(i); }).then(rendre, function (x) { rendre(); throw x; });
    })""", """    }).then(matieresFines).then(function (oui) { return oui ? null : paquets.image('matieres/couleur.webp'); }).then(function (i) {
      function rendre() { fermer(i); }
      return Promise.resolve().then(function () { verifie(); progres(0.2, 'La roche, la terre et la boue…'); return i ? assemblerMatieres(i) : null; }).then(rendre, function (x) { rendre(); throw x; });
    })"""),
    ("""couches: NC, couche: function (n) { return coucheDe[n & 31]; }, glsl: '#define Q_COUCHES ' + NC + '\\n' + (Q.eco ? '#define Q_ECO\\n' : '')""",
     """couches: NC, fines: !!fines, couche: function (n) { return coucheDe[n & 31]; }, glsl: '#define Q_COUCHES ' + NC + '\\n' + (Q.eco ? '#define Q_ECO\\n' : '') + (fines ? '#define Q_FINES\\n' : '')"""),
    ("""      if (Q.eco) def.Q_ECO = 1; if (carte.natureFine) def.Q_FIN = 1;
""", """      if (Q.eco) def.Q_ECO = 1; if (fines) def.Q_FINES = 1; if (carte.natureFine) def.Q_FIN = 1;
"""),
]

# ---- le goudron à l’échelle de la route : le carreau, neutre, se répète tous les trois mètres et ne peut rien montrer de cette taille
ROUTE = [
    ("""    '      if ( P.l > 2.45 && P.a > 0.8 ) {',
""", """    /* haute finesse : une longue fissure par tronçon de dix-sept mètres, une autre en travers tous les cinq à dix, ouvertes ou bouchées d’un cordon de bitume ; de longues traînées d’usure ; le bord qui s’égrène */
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
"""),
]

# ---- la même clé pour deux programmes différents, si l’on passe d’un terrain de base à un terrain en haute finesse sans recharger la page
NATURE = [("""'quad-nature|' + nom + '|' + (MQ.matieres ? MQ.matieres.couches : 0) + '|'""", """'quad-nature|' + nom + '|' + (MQ.matieres ? MQ.matieres.couches + (MQ.matieres.fines ? 'f' : '') : 0) + '|'""")]
PONTS = [("""return 'pont|' + (D ? D.couches : 0);""", """return 'pont|' + (D ? D.couches + (D.fines ? 'f' : '') : 0);""")]


def retoucher(nom, retouches):
    a = open(os.path.join(DEPOT, 'js', 'sim', nom), encoding='utf8').read()
    b = a
    for i, (avant, apres) in enumerate(retouches):
        n = b.count(avant)
        if n != 1:
            sys.exit('%s, retouche %d : texte trouvé %d fois au lieu d’une\n%s' % (nom, i + 1, n, avant[:300]))
        b = b.replace(avant, apres)
    open(os.path.join(SORTIE, nom), 'w', encoding='utf8').write(b)
    return ''.join(difflib.unified_diff(a.splitlines(True), b.splitlines(True), 'a/js/sim/' + nom, 'b/js/sim/' + nom, n=1))


os.makedirs(SORTIE, exist_ok=True)
if 'sans-route' not in sys.argv[3:]:
    DECOR += ROUTE
d = retoucher('quad-images.js', IMAGES) + retoucher('quad-decor.js', DECOR) + retoucher('quad-nature.js', NATURE) + retoucher('quad-ponts.js', PONTS)
open(os.path.join(SORTIE, 'branchement.diff'), 'w', encoding='utf8').write(d)
print('%d + %d + %d + %d retouches ; %s' % (len(IMAGES), len(DECOR), len(NATURE), len(PONTS), os.path.join(SORTIE, 'branchement.diff')))
