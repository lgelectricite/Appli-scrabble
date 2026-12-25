/*
 * GG.sim.cockpit — postes de pilotage fabriqués par outils/cockpits (géométrie, matières et lumière cuites).
 *
 *   GG.sim.cockpit.creer(id, {THREE, monde, renderer, donnees|lire|racine, qualite, ecrans, moteurs, unites}) → Promise<c>
 *     id : nom d’un poste ('ligne', 'leger', …) ou d’un avion ('comete', 'zenith', …) ; moteurs : 2 ou 4 (déduit de l’avion)
 *     lire(fichier, 'bin'|'image') → Promise (facultatif ; sinon fetch de racine + fichier, racine = 'data/cockpits/')
 *     ecrans : {nom: {l, h, fond(c, X), cle(X), dessin(c, X)}} remplace un écran (même forme que dans avion-modeles.js)
 *     vif : [clés] ces commandes suivent sans amorti (un volant, des pédales) ; vehicule : 'voiture' → aucun calcul d’avion :
 *       c.maj(v, null, dt, bord), chaque pièce suit c.regler(sa clé ou son nom, 0..1), les écrans lisent X.v (état de la voiture) et X.bord
 *   c.groupe               à poser dans le repère de l’avion : position = œil de l’avion − c.oeil
 *   c.oeil                 {x, y, z, fov (vertical, degrés), tangage (degrés)} dans le repère du poste
 *   c.maj(etat, systemes, dt, pilote, guide)   à chaque image (etat §4.7, systemes §11.1 ; facultatifs : GG.sim.pilote et son guide())
 *     etat.nord : degrés ajoutés à tout cap affiché (absent : 0). etat.ils : { actif, loc, pente, distance } et, une fois c.naviguer appelé,
 *     { nom: '08L', freq: '109,35', dme: mètres, glisse ou planRecu: faux tant que la pente n’est pas reçue }, lus même si actif est faux
 *   c.lumieres({plafond, tableau, ecrans})   rhéostats 0..1 ; dehors (1) : part du jour qui entre, pour une voiture sous un tunnel
 *   c.toucher(rayon)       {origin, direction} dans le monde → clé de la commande touchée, ou null
 *   c.appuyer(cle)         le bouton s’enfonce un instant ; c.regler(cle, v) / c.valeur(cle) : commandes propres au poste (pare-soleil, essuie-glaces…)
 *   c.unites('metrique'|'aviation'), c.stats(), c.detruire()
 *   c.naviguer(n)          l’Europe : route, aéroports voisins et ILS choisi, sur l’écran de navigation, la tablette et le plan de vol. n est relu à
 *     chaque dessin (on peut le modifier en place), null l’éteint, et tout y est facultatif : { origine, points: [{nom, x, z, alt}], k (rang du
 *     prochain), suivant: {nom, dist (m), ete (s)}, base, terrains, pistes, ils: 'id/nom', depart et destination: {id, nom, piste, sens}, heure
 *     (décimale), cote: [[x, z, …]] }. origine : celle du monde, l’objet vivant ; points, terrains et cote sont alors absolus. pistes : les copies
 *     locales du monde. Sans origine, tout est local : rappeler naviguer après un glissement
 *   c.portee(i)            échelle de cet écran : 0 à 4 (20 à 320 km, ou 10 à 160 NM), null : automatique. Un doigt sur l’écran en change aussi
 *   c.deplacer(dx, dz)     l’origine du monde a glissé : l’avion et les lignes données par c.carte reculent d’autant
 *   GG.sim.cockpit.habitacle(c, camera)   le même poste, prêt à remplacer creerHabitacle d’avion-modeles.js
 *
 * Lumière. Trois cartes suffisent à toutes les heures : la carte de jour garde, en rouge, vert et bleu, la part venue des vitres de gauche,
 * de face et de droite ; chacune est multipliée par la clarté réellement vue de ce côté (ciel, sol, couchant), donc elle tourne avec l’avion.
 * La carte de nuit garde de même les écrans, l’éclairage du tableau et le plafonnier. Le soleil direct est calculé : chaque point suit son
 * rayon jusqu’aux vitres (bords flous selon la distance), puis une carte d’ombre du poste ajoute montants, volants et sièges.
 * Tout le calcul se fait dans le repère du poste ; rien n’est alloué d’une image à l’autre.
 */
(function (racine) {
  'use strict';
  var GG = racine.GG = racine.GG || {}; GG.sim = GG.sim || {};
  var O = GG.sim.outils || (typeof require !== 'undefined' ? require('./outils.js') : null);
  var PI = Math.PI, RAD = PI / 180, min = Math.min, max = Math.max, abs = Math.abs, sin = Math.sin, cos = Math.cos, rond = Math.round;
  var borne = O.borne, mel = O.melange, lisse = O.lisse;
  function nb(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }

  /* avion → poste et nombre de moteurs */
  var AVIONS = { comete: ['ligne', 2], zenith: ['ligne', 4], cigale: ['leger', 1], mistral: ['voltige', 1], pelican: ['amphibie', 2] };
  var FICHIERS = ['.bin', '-couleur.webp', '-matiere.webp', '-jour.webp', '-nuit.webp', '-etiquettes.webp', '-reflets.webp', 'grain.webp'];

  /* ============================================================ paquet → tableaux pour la carte graphique */

  /* normale codée sur un octaèdre */
  function deocta(a, b, s, k) {
    var x = a / 32767, y = b / 32767, z = 1 - abs(x) - abs(y);
    if (z < 0) { var t = x; x = (1 - abs(y)) * (x >= 0 ? 1 : -1); y = (1 - abs(t)) * (y >= 0 ? 1 : -1); }
    var l = Math.sqrt(x * x + y * y + z * z) || 1; s[k] = x / l; s[k + 1] = y / l; s[k + 2] = z / l;
  }

  /*
   * deployer(paquet, moteurs) : pose chaque moule à ses places et fond le tout en un seul maillage.
   * Pièces de la variante absente (manettes 3 et 4 d’un biréacteur…) : sautées.
   */
  function deployer(p, moteurs) {
    var m = p.meta, Q = m.qpos, K = m.qmat, mo = m.moules, n = mo.length, dv = [0], dt = [0], i, j, k, a, b, v, w;
    for (i = 0; i < n; i++) { dv.push(dv[i] + mo[i][1]); dt.push(dt[i] + mo[i][2]); }
    var ni = m.instances, nv = 0, nt = 0;
    var avec = false; for (i = 0; i < ni; i++) if ((p.ii[i * 4 + 3] >> 1) === moteurs) avec = true;
    var varie = avec ? moteurs : 2;                                   // variante inconnue : deux moteurs
    function garde(g) { return !g || g === varie; }
    for (i = 0; i < ni; i++) if (garde(p.ii[i * 4 + 3] >> 1)) { nv += mo[p.ii[i * 4]][1]; nt += mo[p.ii[i * 4]][2]; }
    var r = {
      pos: new Float32Array(nv * 3), nor: new Int16Array(nv * 4), uv: new Uint16Array(nv * 4), jour: new Uint8Array(nv * 4), nuit: new Uint8Array(nv * 4), piece: new Uint16Array(nv * 2),
      index: nv < 65536 ? new Uint16Array(nt * 3) : new Uint32Array(nt * 3), sommets: nv, triangles: nt, variante: varie, boites: []
    };
    var nor = new Float32Array(3), cu = 0, cl = 0, sv = 0, si = 0;
    for (i = 0; i < ni; i++) {
      var g = p.ii[i * 4], pi = p.ii[i * 4 + 1], te = p.ii[i * 4 + 2], fl = p.ii[i * 4 + 3], carte = fl & 1, c = mo[g][1], o = i * 12, M = p.im, ok = garde(fl >> 1);
      if (ok) {
        var m0 = M[o] / K, m1 = M[o + 1] / K, m2 = M[o + 2] / K, m3 = M[o + 3] / K, m4 = M[o + 4] / K, m5 = M[o + 5] / K, m6 = M[o + 6] / K, m7 = M[o + 7] / K, m8 = M[o + 8] / K, tx = M[o + 9] / Q, ty = M[o + 10] / Q, tz = M[o + 11] / Q;
        /* cofacteurs : normales justes même sous une échelle inégale ou un miroir */
        var c0 = m4 * m8 - m5 * m7, c1 = m5 * m6 - m3 * m8, c2 = m3 * m7 - m4 * m6, c3 = m2 * m7 - m1 * m8, c4 = m0 * m8 - m2 * m6, c5 = m1 * m6 - m0 * m7, c6 = m1 * m5 - m2 * m4, c7 = m2 * m3 - m0 * m5, c8 = m0 * m4 - m1 * m3, det = m0 * c0 + m1 * c1 + m2 * c2, sg = det < 0 ? -1 : 1;
        var bx = null; if (pi >= 0) bx = r.boites[pi] = r.boites[pi] || [9, 9, 9, -9, -9, -9];
        for (j = 0; j < c; j++) {
          a = (dv[g] + j); v = sv + j; var x = p.mp[a * 3] / Q, y = p.mp[a * 3 + 1] / Q, z = p.mp[a * 3 + 2] / Q;
          var X = m0 * x + m1 * y + m2 * z + tx, Y = m3 * x + m4 * y + m5 * z + ty, Z = m6 * x + m7 * y + m8 * z + tz;
          r.pos[v * 3] = X; r.pos[v * 3 + 1] = Y; r.pos[v * 3 + 2] = Z;
          if (bx) { if (X < bx[0]) bx[0] = X; if (Y < bx[1]) bx[1] = Y; if (Z < bx[2]) bx[2] = Z; if (X > bx[3]) bx[3] = X; if (Y > bx[4]) bx[4] = Y; if (Z > bx[5]) bx[5] = Z; }
          deocta(p.mn[a * 2], p.mn[a * 2 + 1], nor, 0); x = nor[0]; y = nor[1]; z = nor[2];
          var nx = sg * (c0 * x + c1 * y + c2 * z), ny = sg * (c3 * x + c4 * y + c5 * z), nz = sg * (c6 * x + c7 * y + c8 * z), l = 32767 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          r.nor[v * 4] = nx * l; r.nor[v * 4 + 1] = ny * l; r.nor[v * 4 + 2] = nz * l; r.nor[v * 4 + 3] = 0;
          r.uv[v * 4] = p.ma[a * 2]; r.uv[v * 4 + 1] = p.ma[a * 2 + 1];
          if (carte) { r.uv[v * 4 + 2] = p.lu[(cu + j) * 2]; r.uv[v * 4 + 3] = p.lu[(cu + j) * 2 + 1]; r.jour[v * 4 + 3] = 255; }
          else for (k = 0; k < 3; k++) { r.jour[v * 4 + k] = p.lj[(cl + j) * 3 + k]; r.nuit[v * 4 + k] = p.ln[(cl + j) * 3 + k]; }
          r.nuit[v * 4 + 3] = min(255, te * 1.27); r.piece[v * 2] = pi + 1; r.piece[v * 2 + 1] = p.ml[a];
        }
        b = dt[g] * 3; w = mo[g][2] * 3;
        for (j = 0; j < w; j += 3) { r.index[si] = sv + p.mi[b + j]; r.index[si + 1] = sv + p.mi[b + j + (sg < 0 ? 2 : 1)]; r.index[si + 2] = sv + p.mi[b + j + (sg < 0 ? 1 : 2)]; si += 3; }
        sv += c;
      }
      if (carte) cu += c; else cl += c;
    }
    /* étiquettes : un quadrilatère chacune */
    var nq = p.tp.length / 2, q = 0, idx = [0, 1, 2, 0, 2, 3];
    for (i = 0; i < nq; i++) if (garde(p.tp[i * 2 + 1])) q++;
    var e = r.etiquettes = { pos: new Float32Array(q * 12), nor: new Int16Array(q * 16), uv: new Uint16Array(q * 8), coul: new Uint8Array(q * 16), jour: new Uint8Array(q * 16), nuit: new Uint8Array(q * 16), piece: new Uint16Array(q * 8), index: new Uint16Array(q * 6), nombre: q };
    for (i = 0, q = 0; i < nq; i++) {
      if (!garde(p.tp[i * 2 + 1])) continue;
      var T = p.tq, u = i * 12, ax = T[u + 3] - T[u], ay = T[u + 4] - T[u + 1], az = T[u + 5] - T[u + 2], dx = T[u + 9] - T[u], dy = T[u + 10] - T[u + 1], dz = T[u + 11] - T[u + 2], ex = ay * dz - az * dy, ey = az * dx - ax * dz, ez = ax * dy - ay * dx, el = 32767 / (Math.sqrt(ex * ex + ey * ey + ez * ez) || 1);
      for (j = 0; j < 4; j++) {
        v = q * 4 + j; for (k = 0; k < 3; k++) { e.pos[v * 3 + k] = T[u + j * 3 + k] / Q; e.jour[v * 4 + k] = p.tj[i * 3 + k]; e.nuit[v * 4 + k] = p.tn[i * 3 + k]; }
        e.nor[v * 4] = ex * el; e.nor[v * 4 + 1] = ey * el; e.nor[v * 4 + 2] = ez * el; e.uv[v * 2] = p.tu[i * 8 + j * 2]; e.uv[v * 2 + 1] = p.tu[i * 8 + j * 2 + 1];
        for (k = 0; k < 4; k++) e.coul[v * 4 + k] = p.tc[i * 4 + k];
        e.piece[v * 2] = p.tp[i * 2] + 1; e.piece[v * 2 + 1] = 0;
      }
      for (j = 0; j < 6; j++) e.index[q * 6 + j] = q * 4 + idx[j]; q++;
    }
    return r;
  }

  /* ============================================================ vitres et soleil (pur calcul) */

  /*
   * Une vitre traversée par le soleil : quatre plans qui contiennent un bord et la direction du soleil. La distance signée d’un point à ces
   * plans dit s’il est éclairé, et à combien du bord de la tache. Rend le nombre de vitres traversées ; remplit plans (16 nombres par vitre :
   * une colonne par bord → a, b, c, d rangés par composante, prêts pour mat4 * vec4) et faces (plan de la vitre, distance le long du rayon).
   */
  function preparerVitres(vitres) {
    return vitres.map(function (v) {
      var p = v.pts, n = [0, 0, 0], c = [0, 0, 0], i, j, N = p.length / 3;
      for (i = 0; i < N; i++) { j = (i + 1) % N; for (var k = 0; k < 3; k++) c[k] += p[i * 3 + k] / N; n[0] += (p[i * 3 + 1] - p[j * 3 + 1]) * (p[i * 3 + 2] + p[j * 3 + 2]); n[1] += (p[i * 3 + 2] - p[j * 3 + 2]) * (p[i * 3] + p[j * 3]); n[2] += (p[i * 3] - p[j * 3]) * (p[i * 3 + 1] + p[j * 3 + 1]); }
      var l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1, s = n[0] * c[0] + n[1] * c[1] + n[2] * c[2] < 0 ? -1 : 1;
      n = [n[0] / l * s, n[1] / l * s, n[2] / l * s];
      return { nom: v.nom, groupe: v.groupe, p: p, N: N, n: n, c: c, d: n[0] * c[0] + n[1] * c[1] + n[2] * c[2], aire: l / 2 };
    });
  }
  var POIDS_V = new Float32Array(16);      // poste de plus de six vitres : on garde les six qui laissent entrer le plus de soleil
  function eclairer(V, sx, sy, sz, plans, faces) {
    var nbv = 0, i, j, e, k, trop = V.length > 6;
    if (trop) for (i = 0; i < V.length; i++) { k = V[i].n[0] * sx + V[i].n[1] * sy + V[i].n[2] * sz; POIDS_V[i] = k < 0.03 ? 0 : k * V[i].aire + i * 1e-6; }
    for (i = 0; i < V.length && nbv < 6; i++) {
      var v = V[i], ns = v.n[0] * sx + v.n[1] * sy + v.n[2] * sz; if (ns < 0.03) continue;
      if (trop) { for (j = k = 0; j < V.length; j++) if (POIDS_V[j] > POIDS_V[i]) k++; if (k > 5) continue; }
      for (e = 0; e < 4; e++) {
        var a = min(e, v.N - 1) * 3, b = ((min(e, v.N - 1) + 1) % v.N) * 3, x = v.p[b] - v.p[a], y = v.p[b + 1] - v.p[a + 1], z = v.p[b + 2] - v.p[a + 2];
        var px = y * sz - z * sy, py = z * sx - x * sz, pz = x * sy - y * sx, l = Math.sqrt(px * px + py * py + pz * pz) || 1, d = -(px * v.p[a] + py * v.p[a + 1] + pz * v.p[a + 2]);
        if (px * v.c[0] + py * v.c[1] + pz * v.c[2] + d < 0) l = -l;                           // l’intérieur est du côté du centre
        k = nbv * 16 + e; plans[k] = px / l; plans[k + 4] = py / l; plans[k + 8] = pz / l; plans[k + 12] = d / l;
      }
      j = nbv * 4; faces[j] = -v.n[0] / ns; faces[j + 1] = -v.n[1] / ns; faces[j + 2] = -v.n[2] / ns; faces[j + 3] = v.d / ns; nbv++;
    }
    return nbv;
  }
  /* même test que le nuanceur, pour le calcul (essais, rebond) : 0 = à l’ombre, 1 = en plein soleil */
  function auSoleil(plans, faces, n, x, y, z) {
    var r = 0, i, e;
    for (i = 0; i < n; i++) {
      var t = faces[i * 4] * x + faces[i * 4 + 1] * y + faces[i * 4 + 2] * z + faces[i * 4 + 3]; if (t < 0) continue;
      var d = 9; for (e = 0; e < 4; e++) { var k = i * 16 + e; d = min(d, plans[k] * x + plans[k + 4] * y + plans[k + 8] * z + plans[k + 12]); }
      var w = 0.0015 + 0.0047 * t; r = max(r, lisse(-w, w, d));
    }
    return r;
  }

  /* ============================================================ nuanceurs */

  var G_PIECE = [
    'uniform highp sampler2D tPieces;',
    'in vec4 aNor; in uvec2 aPiece;',
    'void piece( inout vec3 p, inout vec3 n, out vec3 lueur ) {',
    '  int i = int( aPiece.x ); lueur = vec3( 0.0 );',
    '  if ( i > 0 ) {',
    '    vec4 a = texelFetch( tPieces, ivec2( 0, i - 1 ), 0 ), b = texelFetch( tPieces, ivec2( 1, i - 1 ), 0 ), c = texelFetch( tPieces, ivec2( 2, i - 1 ), 0 );',
    '    vec4 q = vec4( p, 1.0 ); p = vec3( dot( a, q ), dot( b, q ), dot( c, q ) ); n = vec3( dot( a.xyz, n ), dot( b.xyz, n ), dot( c.xyz, n ) );',
    '    lueur = texelFetch( tPieces, ivec2( 3, i - 1 ), 0 ).rgb;',
    '  }',
    '}'
  ].join('\n');

  var G_LUMIERE = [
    'uniform vec3 uOeil, uS, uSC, uRebond, uAlarme; uniform float uVif; uniform int uNb; uniform mat4 uV[6]; uniform vec4 uF[6];',
    'uniform mat3 uJour, uNuit; uniform sampler2D tReflets; uniform vec3 uSonde; uniform float uBrille, uFenetre;',
    /* adaptation de l’œil : la pénombre remonte plus que les surfaces claires */
    'vec3 adapte( const in vec3 s ) { return pow( max( s, vec3( 0.0 ) ), vec3( 1.62 ) ); }',
    '#ifdef OMBRE',
    'uniform highp sampler2DShadow tOmbre; uniform mat4 uOmbre; uniform float uPasO;',
    '#endif',
    /* part du soleil qui arrive en p : 0 à l’ombre d’un montant, 1 dans la tache */
    'float soleil( const in vec3 p, const in vec3 n ) {',
    '  float r = 0.0;',
    '  for ( int i = 0; i < 6; i ++ ) {',
    '    if ( i >= uNb ) break;',
    '    vec4 q = vec4( p, 1.0 ); float t = dot( uF[ i ], q ); if ( t < 0.0 ) continue;',
    '    vec4 d = uV[ i ] * q; float k = min( min( d.x, d.y ), min( d.z, d.w ) ), w = 0.0015 + 0.0047 * t;',
    '    r = max( r, smoothstep( - w, w, k ) );',
    '  }',
    '  #ifdef OMBRE',
    '  if ( r > 0.0 ) {',
    '    vec3 o = ( uOmbre * vec4( p + n * 0.0035, 1.0 ) ).xyz * 0.5 + 0.5; vec2 h = abs( o.xy - 0.5 );',
    '    if ( max( h.x, h.y ) < 0.495 ) {',
    '      float s = 0.0; o.z -= 0.0012;',
    '      s += texture( tOmbre, o + vec3( -0.45, -1.10, 0.0 ) * uPasO ); s += texture( tOmbre, o + vec3( 1.10, -0.45, 0.0 ) * uPasO );',
    '      s += texture( tOmbre, o + vec3( 0.45, 1.10, 0.0 ) * uPasO ); s += texture( tOmbre, o + vec3( -1.10, 0.45, 0.0 ) * uPasO );',
    '      r *= s * 0.25;',
    '    }',
    '  }',
    '  #endif',
    '  return r;',
    '}',
    /* reflets : panorama du poste, corrigé de la position (boîte), plus flou quand la matière est rugueuse */
    'float gPart = 1.0, gNoir = 1.0, gFen = 0.0;',
    'vec3 miroir( const in vec3 p, const in vec3 r, const in float rug ) {',
    '  vec3 a = ( vec3( 1.10, 0.62, 1.15 ) - p ) / r, b = ( vec3( -1.10, -1.15, -1.15 ) - p ) / r, c = max( a, b ); float t = min( min( c.x, c.y ), c.z );',
    '  vec3 d = normalize( p + r * max( t, 0.05 ) - uSonde );',
    '  float u = atan( d.x, - d.z ) * 0.15915494 + 0.5, v = acos( clamp( d.y, -1.0, 1.0 ) ) * 0.31830989, l = rug * 6.0;',
    '  float m = 0.5 * exp2( l ) / 256.0; v = clamp( v, m, 1.0 - m ); u = clamp( u, 0.5 * m, 1.0 - 0.5 * m );',
    '  vec3 j = textureLod( tReflets, vec2( u * 0.5, v * 0.5 ), l ).rgb, n = textureLod( tReflets, vec2( u * 0.5, 0.5 + v * 0.5 ), l ).rgb;',
    '  j *= j; gFen = max( j.x, max( j.y, j.z ) ); j = uFenetre < 1.0 ? min( j, vec3( uFenetre ) ) : j * mix( vec3( 1.0 ), vec3( uFenetre ), smoothstep( 0.30, 0.95, j ) ); /* plafonné : pas de liseré clair autour des vitres reflétées */ return uJour * j * gPart + uNuit * ( n * n ) * gNoir;',
    '}',
    'vec3 traces( const in vec2 p ) { vec2 k = vec2( 0.5, 1.0 ); return textureGrad( tReflets, vec2( 0.5, 0.0 ) + clamp( fract( p ), 0.004, 0.996 ) * k, dFdx( p ) * k, dFdy( p ) * k ).rgb; }',
    'vec3 fresnelLarge( const in vec3 f0, const in float rug, const in float nv ) {',
    '  vec4 r = rug * vec4( -1.0, -0.0275, -0.572, 0.022 ) + vec4( 1.0, 0.0425, 1.04, -0.04 );',
    '  float a = min( r.x * r.x, exp2( -9.28 * nv ) ) * r.x + r.y; vec2 q = vec2( -1.04, 1.04 ) * a + r.zw; return f0 * q.x + q.y;',
    '}',
    'vec3 eclat( const in vec3 f0, const in float rug, const in vec3 n, const in vec3 v, const in vec3 s ) {',
    '  float a = max( rug * rug, 0.02 ), a2 = a * a; vec3 h = normalize( v + s ); float nl = max( dot( n, s ), 0.0 ), nv = max( dot( n, v ), 0.03 ), nh = max( dot( n, h ), 0.0 ), vh = max( dot( v, h ), 0.0 );',
    '  float d = nh * nh * ( a2 - 1.0 ) + 1.0, k = a * 0.5; vec3 f = f0 + ( 1.0 - f0 ) * pow( 1.0 - vh, 5.0 );',
    '  return f * min( a2 / ( 3.14159 * d * d ), 60.0 ) * nl * 0.25 / ( ( nl * ( 1.0 - k ) + k ) * ( nv * ( 1.0 - k ) + k ) );',
    '}'
  ].join('\n');

  var FIN = ['  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'].join('\n');

  var POSTE_V = [
    G_PIECE, 'in vec4 aUv, aJour, aNuit; out vec3 vP, vN, vLueur, vQ; out vec4 vUv, vJour, vNuit; flat out int vLampe;',
    'void main() {', '  vec3 p = position, n = aNor.xyz; piece( p, n, vLueur );', '  vP = p; vN = n; vQ = position; vUv = aUv; vJour = aJour; vNuit = aNuit; vLampe = int( aPiece.y );',
    '  gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );', '}'
  ].join('\n');
  var POSTE_F = [
    'uniform sampler2D tCouleur, tMatiere, tJour, tNuit; uniform vec3 uLampes; uniform float uRelief;',
    'in vec3 vP, vN, vLueur, vQ; in vec4 vUv, vJour, vNuit; flat in int vLampe;', G_LUMIERE,
    /* voitures : là où le panorama montre une vitre, un chrome ou une laque renvoie le vrai ciel et le vrai sol, horizon compris */
    '#ifdef CIEL_VRAI',
    'uniform highp sampler2D mCielLut; uniform vec2 mAzSoleil; uniform mat3 uMonde; uniform vec3 uSolV; uniform float uDehors;',
    'vec3 dehorsVrai( const in vec3 r, const in float rug ) {',
    '  vec3 d = normalize( uMonde * r ); float h = max( d.y, 0.0 ), l = length( d.xz ), c = l > 1e-4 ? dot( d.xz, mAzSoleil ) / l : 1.0, u = sqrt( clamp( 0.5 - 0.5 * c, 0.0, 1.0 ) );',
    '  vec3 e = textureLod( mCielLut, vec2( ( u * 63.0 + 0.5 ) / 64.0, ( sqrt( h ) * 48.0 + 15.5 ) / 64.0 ), 0.0 ).rgb; float w = 0.02 + rug * 0.5;',
    '  return mix( uSolV * 0.30 + e * 0.05, e, smoothstep( - w, w, d.y - 0.03 ) );',
    '}',
    '#endif',
    '#ifdef RELIEF',
    /* grain au quart de millimètre, plaqué selon la face dominante : quatre tuiles (plastique, cuir, tissu, moquette) */
    'uniform sampler2D tGrain;',
    'vec3 grain( const in vec3 n, out float creux ) {',
    '  vec3 a = abs( n ); vec2 p, o = vLampe == 4 ? vec2( 0.5, 0.0 ) : vLampe == 5 ? vec2( 0.0, 0.5 ) : vLampe == 7 ? vec2( 0.5 ) : vec2( 0.0 ); bool x = a.x > a.y && a.x > a.z, y = ! x && a.y > a.z;',
    '  float ech = vLampe == 4 ? 15.0 : vLampe == 5 ? 13.0 : vLampe == 7 ? 6.0 : 14.0; p = ( x ? vQ.zy : y ? vQ.xz : vQ.xy ) * ech;',
    '  vec3 gx = dFdx( vQ ) * ech * 0.5, gy = dFdy( vQ ) * ech * 0.5;', /* pentes prises avant le choix du plan : pas de couture là où il change */
    '  vec3 s = textureGrad( tGrain, o + clamp( fract( p ), 0.004, 0.996 ) * 0.5, x ? gx.zy : y ? gx.xz : gx.xy, x ? gy.zy : y ? gy.xz : gy.xy ).rgb; creux = s.b * 2.0; s.xy = ( s.xy * 2.0 - 1.004 ) * ( vLampe == 0 ? 0.55 : vLampe == 4 ? 0.42 : 1.0 );',
    '  return x ? vec3( 0.0, s.y, s.x ) : y ? vec3( s.x, 0.0, s.y ) : vec3( s.x, s.y, 0.0 );',
    '}',
    '#endif',
    'void main() {',
    '  vec3 al = texture( tCouleur, vUv.xy ).rgb * ( vNuit.w * 2.0 ); vec4 ma = texture( tMatiere, vUv.xy );',
    '  vec3 j = mix( vJour.rgb, texture( tJour, vUv.zw ).rgb, vJour.w ), k = mix( vNuit.rgb, texture( tNuit, vUv.zw ).rgb, vJour.w ); j = adapte( j ); k = adapte( k );',
    '  vec3 v = normalize( uOeil - vP ), n = normalize( vN ), nr = n; float rug = ma.z, metal = ma.w;',
    '  #ifdef RELIEF',
    '  {', /* repère local de la texture, sans tangentes stockées */
    '    vec3 q0 = dFdx( vP ), q1 = dFdy( vP ); vec2 s0 = dFdx( vUv.xy ), s1 = dFdy( vUv.xy ); vec3 a = cross( q1, n ), b = cross( n, q0 ), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;',
    '    float g = max( dot( T, T ), dot( B, B ) ); if ( g > 0.0 ) { vec2 m = ( ma.xy * 2.0 - 1.0 ) * uRelief; float e = inversesqrt( g ); n = normalize( n + ( T * m.x + B * m.y ) * e ); }',
    '    if ( vLampe == 0 || vLampe == 4 || vLampe == 5 || vLampe == 7 ) { float cr; vec3 g3 = grain( vN, cr ); n = normalize( n + g3 ); al *= mix( 1.0, cr, vLampe == 0 || vLampe == 4 ? 0.35 : 0.8 ); rug = min( 1.0, rug * mix( 1.0, 2.0 - cr, 0.4 ) ); nr = normalize( mix( n, normalize( vN ), 0.65 ) ); } else nr = n;',
    '    rug = min( 1.0, rug + 0.55 * length( fwidth( n ) ) );',
    '  }',
    '  #endif',
    '  float nv = max( dot( n, v ), 0.0 ); vec3 f0 = mix( vec3( 0.04 ), al, metal ), diff = al * ( 1.0 - metal );',
    '  vec3 ciel = uJour * j, nuit = uNuit * k; float ouvert = clamp( ( j.x + j.y + j.z ) * 2.2, 0.0, 1.0 );',
    '  vec3 amb = ciel + nuit + uRebond * ( 0.25 + 0.75 * ouvert ) + uAlarme * k.y;',
    '  vec3 col = diff * amb;',
    '  vec3 F = fresnelLarge( f0, rug, nv ); float cache = clamp( ( j.x + j.y + j.z + k.x + k.y + k.z ) * 5.0, 0.0, 1.0 );',
    '  vec3 rf = reflect( - v, nr ), mi = miroir( vP, rf, rug ); float am = 0.6;',
    '  #ifdef CIEL_VRAI',
    '  if ( rug < 0.5 ) { float w = smoothstep( 0.45, 0.85, gFen ) * ( 1.0 - smoothstep( 0.30, 0.50, rug ) ); if ( w > 0.0 ) mi = mix( mi, dehorsVrai( rf, rug ) * uDehors, w ); am = mix( 0.12, 0.6, smoothstep( 0.2, 0.5, rug ) ); }',
    '  #endif',
    '  col += F * ( mi * cache + amb * metal * am ) * uBrille;',
    '  if ( uNb > 0 ) { float nl = dot( n, uS ); if ( nl > 0.0 && dot( normalize( vN ), uS ) > -0.05 ) { float s = soleil( vP, normalize( vN ) ); if ( s > 0.0 ) col += uSC * s * ( diff * nl * 0.31831 + eclat( f0, rug, n, v, uS ) ); } }',
    '  if ( vLampe == 3 ) col += vLueur * uVif * ( 0.55 + 0.45 * nv ); else if ( vLampe > 0 && vLampe < 3 ) col += ( vLampe == 1 ? uLampes.x : uLampes.y ) * vec3( 1.0, 0.86, 0.66 );',
    '  gl_FragColor = vec4( col, 1.0 );', FIN
  ].join('\n');

  /* étiquettes sérigraphiées, éclairées par derrière la nuit ; légendes de voyant : allumées par leur pièce */
  var TEXTE_V = [
    G_PIECE, 'in vec2 aUv; in vec4 aCoul, aJour, aNuit; out vec3 vP, vN, vLueur, vAmb, vCoul; out vec2 vU; out float vLum; flat out int vLie; uniform mat3 uJour, uNuit; uniform vec3 uRebond;',
    'void main() {', '  vec3 p = position, n = aNor.xyz; piece( p, n, vLueur ); vP = p; vN = n; vU = aUv; vCoul = aCoul.rgb * aCoul.rgb; vLum = aCoul.a; vLie = vLum < 0.003 ? 0 : texelFetch( tPieces, ivec2( 3, max( int( aPiece.x ) - 1, 0 ) ), 0 ).w > 0.5 && aPiece.x > 0u ? 1 : 0;',
    '  vec3 j = pow( aJour.rgb, vec3( 1.62 ) ); vAmb = uJour * j + uNuit * pow( aNuit.rgb, vec3( 1.62 ) ) + uRebond * ( 0.25 + 0.75 * clamp( ( j.x + j.y + j.z ) * 2.2, 0.0, 1.0 ) );', '  gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );', '}'
  ].join('\n');
  var TEXTE_F = [
    'uniform sampler2D tTexte; uniform vec3 uRetro; in vec3 vP, vN, vLueur, vAmb, vCoul; in vec2 vU; in float vLum; flat in int vLie;', G_LUMIERE,
    'void main() {',
    '  float a = smoothstep( 0.16, 0.80, texture( tTexte, vU, -0.6 ).r ); if ( a < 0.02 ) discard;',
    '  vec3 n = normalize( vN ), col = vCoul * 0.86 * vAmb; float nl = dot( n, uS ); if ( uNb > 0 && nl > 0.0 ) col += uSC * vCoul * soleil( vP, n ) * nl * 0.27;',
    '  if ( vLie == 1 ) { float e = max( vLueur.r, max( vLueur.g, vLueur.b ) ); col = mix( vec3( 0.30 ) * vAmb, vLueur * uVif * 1.3, min( e * 3.0, 1.0 ) ); a *= mix( 0.35, 1.0, min( e * 3.0, 1.0 ) ); }',
    '  else col += uRetro * vCoul * vLum;',
    '  gl_FragColor = vec4( col, a );', FIN
  ].join('\n');

  /* écrans vivants : dalle, verre, traces de doigts, reflets */
  var ECRAN_V = 'in vec3 aNor; in vec3 aUv; in vec4 aJour, aNuit; out vec3 vP, vN, vUv, vAmb; out vec4 vA; uniform mat3 uJour, uNuit; uniform vec3 uRebond; void main() { vP = position; vN = aNor; vUv = aUv; vA = aJour; vec3 j = pow( aJour.rgb, vec3( 1.62 ) ); vAmb = uJour * j + uNuit * pow( aNuit.rgb, vec3( 1.62 ) ) + uRebond * ( 0.25 + 0.75 * clamp( ( j.x + j.y + j.z ) * 2.2, 0.0, 1.0 ) ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }';
  var ECRAN_F = [
    'uniform sampler2D tVif, tLent; uniform float uDalle; uniform vec3 uRetro; in vec3 vP, vN, vUv, vAmb; in vec4 vA;', G_LUMIERE,
    'void main() {',
    '  vec3 v = normalize( uOeil - vP ), n = normalize( vN ); float nv = max( dot( n, v ), 0.0 );',
    '  vec3 e = vUv.z < 0.5 || vUv.z > 1.5 && vUv.z < 2.5 ? texture( tVif, vUv.xy, -0.4 ).rgb : texture( tLent, vUv.xy, -0.4 ).rgb;',
    '  vec3 tr = traces( vec2( vP.x * 3.1 + vP.z, vP.y * 3.1 + 0.37 ) );',
    '  vec3 col = ( e + vec3( 0.0022, 0.0028, 0.0036 ) ) * uDalle * mix( 0.62, 1.0, smoothstep( 0.05, 0.75, nv ) );',
    /* instrument à aiguilles : papier imprimé sous verre, éclairé par la cabine, le soleil et la rampe */
    '  if ( vUv.z > 1.5 ) { col = ( e * 0.92 + 0.004 ) * ( vAmb + uRetro * 0.55 ); float nl0 = dot( n, uS ); if ( uNb > 0 && nl0 > 0.0 ) col += uSC * e * soleil( vP, n ) * nl0 * 0.29; }',
    '  float rug = 0.16 + 0.35 * tr.r; vec3 F = fresnelLarge( vec3( 0.030, 0.026, 0.034 ), rug, nv );',
    '  col += miroir( vP, reflect( - v, n ), rug ) * F * uBrille;',
    '  float nl = dot( n, uS ); if ( uNb > 0 && nl > 0.0 ) { float s = soleil( vP, n ); col += uSC * s * nl * ( vec3( 0.0035 ) + vec3( 0.020 ) * tr.r + vec3( 0.05 ) * tr.g + eclat( vec3( 0.03 ), 0.22, n, v, uS ) ); }',
    '  gl_FragColor = vec4( col, 1.0 );', FIN
  ].join('\n');

  /* vitrages : reflet du poste, voile de poussière face au soleil, pluie */
  var VITRE_V = 'in vec3 aNor; in vec4 aUv; out vec3 vP, vN; out vec4 vUv; void main() { vP = position; vN = aNor; vUv = aUv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }';
  var VITRE_F = [
    'uniform highp sampler2D mCielLut; uniform vec2 mAzSoleil; uniform mat3 uMonde; uniform float uPluie, uTemps, uVent; uniform vec4 uBalai, uBalai2; uniform float uVoile, uBulle, uSel, uEmbrun; in vec3 vP, vN; in vec4 vUv; float gEau = 0.0;', G_LUMIERE,
    'vec3 cielDe( const in vec3 d ) { float hz = length( d.xz ), c = hz > 1e-4 ? dot( d.xz, mAzSoleil ) / hz : 1.0, u = sqrt( clamp( 0.5 - 0.5 * c, 0.0, 1.0 ) ), v = d.y >= 0.0 ? sqrt( d.y ) * 48.0 : - sqrt( - d.y ) * 15.0; return textureLod( mCielLut, vec2( ( u * 63.0 + 0.5 ) / 64.0, ( v + 15.5 ) / 64.0 ), 0.0 ).rgb; }',
    'vec3 h3( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) ); q += dot( q, q.yxz + 33.33 ); return fract( ( q.xxy + q.yzz ) * q.zyx ); }',
    /* gouttes : xy pente du bombé, z présence */
    'vec3 gouttes( vec2 p, float pas, float file, float graine ) {',
    '  p.y -= uTemps * file; vec2 c = floor( p / pas ), f = p / pas - c - 0.5; vec3 h = h3( c + graine ); float vie = fract( h.z + uTemps * ( 0.10 + 0.22 * h.x ) ); vec2 d = f - ( h.xy - 0.5 ) * 0.6; d.y *= file > 0.05 ? 0.55 : 1.0;',
    '  float r = ( 0.10 + 0.24 * h.z * h.z ) * smoothstep( 0.0, 0.12, vie ) * ( 1.0 - smoothstep( 0.65, 1.0, vie ) ), l = length( d ), m = step( h.x, gEau * 1.1 ) * ( 1.0 - smoothstep( r * 0.86, r, l ) ); return vec3( d / max( r, 0.02 ) * m, m );',
    '}',
    /* secteur essuyé par les balais du pare-brise : 1 dedans */
    'float secteur( vec2 p, float r1 ) { vec2 b = vUv.xy - p; float ag = atan( b.y, b.x ), r = length( b ); return smoothstep( 0.09, 0.11, r ) * ( 1.0 - smoothstep( r1 - 0.015, r1, r ) ) * smoothstep( -0.04, 0.02, ag ) * ( 1.0 - smoothstep( uBalai.z, uBalai.z + 0.06, ag ) ); }',
    /* uBalai2 : second balai d’un pare-brise de voiture (xy pivot, z portée ; 0 : absent) */
    'float essuye() { if ( vUv.z < 0.5 || uBalai.z <= 0.0 ) return 0.0; float e = secteur( uBalai.xy, uBalai2.z > 0.0 ? uBalai2.z : 0.60 ); return uBalai2.z > 0.0 ? max( e, secteur( uBalai2.xy, uBalai2.z ) ) : e; }',
    'void main() {', '  gEau = max( uPluie, uEmbrun );',
    '  vec3 v = normalize( vP - uOeil ), n = normalize( vN ); float nv = abs( dot( n, v ) ), a = 0.0; vec3 col = vec3( 0.0 );',
    '  gPart = 0.30; gNoir = vUv.z > 0.5 ? 0.10 : 0.35; vec2 q = vUv.xy + vUv.w * 1.37; vec3 tr = traces( q * 1.7 ); float sale = tr.g * 0.55 + tr.b * 0.30 + tr.r * 0.10;',
    '  float F = 0.045 + 0.955 * pow( 1.0 - nv, 5.0 ); col += miroir( vP, reflect( v, - n ), 0.42 ) * F * 0.45; a += F * 0.30;',
    '  float vs = max( dot( v, uS ), 0.0 ); if ( uSC.r > 0.01 ) col += uSC * sale * ( 0.0010 + 0.05 * pow( vs, 24.0 ) + 0.010 * pow( vs, 5.0 ) ) * step( 0.03, dot( n, uS ) );',
    /* bulle : le poste s’y mire nettement en lumière rasante, le soleil y pose un éclat et ses rayures une auréole */
    '  if ( uBulle > 0.5 ) { vec3 ni = dot( n, v ) > 0.0 ? - n : n, rf = reflect( v, ni ); float fb = 0.045 + 0.955 * pow( 1.0 - nv, 4.0 ); col += miroir( vP, rf, 0.16 ) * fb * 1.25 + cielDe( normalize( uMonde * rf ) ) * fb * 0.85 * smoothstep( -0.22, 0.10, rf.y ); if ( uSC.r > 0.01 ) { float e = max( dot( rf, uS ), 0.0 ); col += uSC * ( pow( e, 900.0 ) * 1.6 + pow( e, 60.0 ) * 0.010 + pow( vs, 220.0 ) * 0.020 + pow( vs, 9.0 ) * 0.0022 ) * ( 0.6 + 1.4 * tr.b ); } }',
    '  a += sale * 0.05 + 0.012; col += cielDe( normalize( uMonde * v ) ) * vec3( 0.55, 0.62, 0.60 ) * 0.012;',
    /* sel et eau séchée (avion de mer) : voile piqué, filets verticaux, plus épais au bas des vitres et hors du passage des balais ; s’embrase à contre-jour */
    '  if ( uSel > 0.0 ) {',
    '    vec3 t0 = traces( q * vec2( 4.3, 0.36 ) + 0.13 ), t1 = traces( q * 0.83 + 0.41 ), t2 = traces( q * 4.6 ); float bas = 1.0 - smoothstep( -0.40, 0.22, vUv.y ), e0 = essuye();',
    '    float fil = smoothstep( 0.16, 0.62, t0.g + 0.45 * t0.b ), pique = smoothstep( 0.22, 0.80, t2.g + 0.35 * t2.b ), nappe = smoothstep( 0.25, 0.90, t1.g + t1.b * 0.6 );',
    '    float d = uSel * ( 0.05 + 0.55 * fil * ( 0.25 + bas ) + 0.85 * pique * ( 0.20 + nappe ) + 0.22 * bas * bas ) * ( 1.0 - 0.85 * e0 );',
    '    d += uSel * 0.20 * e0 * smoothstep( 0.35, 0.9, traces( vec2( length( vUv.xy - uBalai.xy ) * 5.0, 0.37 ) ).g );',
    '    d *= 1.0 - 0.75 * smoothstep( 0.05, 0.4, gEau ); vec3 cs = cielDe( normalize( uMonde * v ) );',
    '    col += cs * d * 0.085; a += d * 0.075; if ( uSC.r > 0.01 ) col += uSC * d * ( 0.0014 + 0.009 * pow( vs, 6.0 ) + 0.034 * pow( vs, 40.0 ) ) * step( 0.03, dot( n, uS ) );',
    '  }',
    '  if ( gEau > 0.02 ) {',
    '    float sec = 1.0; if ( uBalai.w > 0.0 ) sec = 1.0 - 0.88 * uBalai.w * essuye();',
    '    vec3 g = gouttes( q, 0.016, 0.0, 1.0 ); vec3 g2 = gouttes( q + 0.37, 0.009, 0.0, 7.0 ), g3 = gouttes( q * vec2( 1.0, 0.45 ), 0.021, - uVent, 13.0 ); g = g.z > 0.0 ? g : g3.z > 0.0 ? g3 : g2; g *= sec;',
    '    if ( g.z > 0.01 ) { vec3 w = uMonde * normalize( v - ( normalize( cross( n, vec3( 0.0, 1.0, 0.0 ) ) ) * g.x + vec3( 0.0, 1.0, 0.0 ) * g.y ) * 0.75 ); vec3 cg = cielDe( normalize( w ) ) * ( 0.70 + 0.5 * smoothstep( 0.5, 1.0, length( g.xy ) ) * g.y ); float k = g.z * 0.72;',
    /* voiture (deux balais), ciel de nuit : la route est éclairée par les phares, une goutte la laisse passer ; seul son bord reste sombre */
    '      if ( uBalai2.z > 0.0 ) k *= mix( 0.22 + 0.34 * smoothstep( 0.55, 1.0, length( g.xy ) ), 1.0, smoothstep( 0.04, 0.22, dot( cg, vec3( 0.3333 ) ) ) );',
    '      col = mix( col, cg, k ); a = mix( a, 1.0, k ); }',
    '    float buee = gEau * 0.05 * sec; col += cielDe( normalize( uMonde * v ) ) * buee; a += buee;',
    '  }',
    '  col *= uVoile; gl_FragColor = vec4( col, 1.0 );', '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>',
    '  gl_FragColor.a = clamp( a, 0.0, 1.0 );', '}'
  ].join('\n');

  var OMBRE_V = [G_PIECE, 'void main() { vec3 p = position, n = aNor.xyz, l; piece( p, n, l ); gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 ); }'].join('\n');
  /* hauteur → pentes ; rugosité et métal gardés : une seule lecture dans le nuanceur, et des mipmaps justes */
  var RELIEF_F = 'uniform sampler2D t; in vec2 vU; void main() { ivec2 p = ivec2( gl_FragCoord.xy ), s = textureSize( t, 0 ) - 1; vec3 c = texelFetch( t, p, 0 ).rgb; float x = texelFetch( t, min( p + ivec2( 1, 0 ), s ), 0 ).g - texelFetch( t, max( p - ivec2( 1, 0 ), ivec2( 0 ) ), 0 ).g, y = texelFetch( t, min( p + ivec2( 0, 1 ), s ), 0 ).g - texelFetch( t, max( p - ivec2( 0, 1 ), ivec2( 0 ) ), 0 ).g; gl_FragColor = vec4( clamp( 0.5 - vec2( x, y ) * 0.80, 0.0, 1.0 ), c.r, c.b ); }';

  /* ============================================================ écrans dessinés */

  var P = { fond: '#04060a', blanc: '#eef2f4', gris: '#8794a3', trait: '#46525f', vert: '#35e07a', cyan: '#4fd6ff', ambre: '#ffae35', rouge: '#ff4436', rose: '#ff6cf0', jaune: '#ffd84a', ciel1: '#0d4fa8', ciel2: '#3a8fe0', sol1: '#8a5526', sol2: '#4a2c12' };
  function police(t, g) { return (g || 600) + ' ' + t + 'px "Helvetica Neue", Helvetica, Arial, sans-serif'; }
  function txt(c, s, x, y, t, k, al, g) { c.font = police(t, g); c.textAlign = al || 'center'; c.textBaseline = 'middle'; c.fillStyle = k || P.blanc; c.fillText(s, x, y); }
  function trait(c, a, b, x, y, l, k) { c.beginPath(); c.moveTo(a, b); c.lineTo(x, y); c.lineWidth = l; c.strokeStyle = k; c.stroke(); }
  function poly(c, p, k, l, b) { c.beginPath(); c.moveTo(p[0], p[1]); for (var i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); if (k) { c.fillStyle = k; c.fill(); } if (l) { c.lineWidth = l; c.strokeStyle = b; c.stroke(); } }
  function arc(c, x, y, r, a, b, l, k) { c.beginPath(); c.arc(x, y, r, a - PI / 2, b - PI / 2); c.lineWidth = l; c.strokeStyle = k; c.stroke(); }
  function cadre(c, x, y, l, h, r, k, e, b) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + l, y, x + l, y + h, r); c.arcTo(x + l, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + l, y, r); c.closePath(); if (k) { c.fillStyle = k; c.fill(); } if (e) { c.lineWidth = e; c.strokeStyle = b; c.stroke(); } }
  function trois(n) { n = rond(n) % 360; if (n < 0) n += 360; return n < 10 ? '00' + n : n < 100 ? '0' + n : '' + n; }
  function virgule(v, d) { return v.toFixed(d).replace('.', ','); }
  function fondNoir(l, h) { return function (c) { c.fillStyle = P.fond; c.fillRect(0, 0, l, h); }; }
  function rose(n) { return n % 90 ? '' + n / 10 : 'NESO'.charAt(n / 90); }

  /* ruban vertical (vitesse à gauche, altitude à droite) */
  function ruban(c, x, y0, l, h, v, pas, px, cote, sousZero) {
    var y = y0 + h / 2, i, i0 = Math.ceil((v - h / 2 / px) / pas) * pas; c.save(); c.beginPath(); c.rect(x, y0, l, h); c.clip(); c.fillStyle = 'rgba(38,48,62,.62)'; c.fillRect(x, y0, l, h);
    for (i = i0; i < v + h / 2 / px; i += pas) { if (i < 0 && !sousZero) continue; var q = y + (v - i) * px, g = rond(i / pas) % 2 === 0; if (cote > 0) trait(c, x + l - (g ? 13 : 8), q, x + l, q, 2.4, P.blanc); else trait(c, x, q, x + (g ? 13 : 8), q, 2.4, P.blanc); if (g) txt(c, '' + i, cote > 0 ? x + l - 18 : x + 18, q + 1, 21, P.blanc, cote > 0 ? 'right' : 'left', 500); }
    c.restore();
  }
  function lucarne(c, x, y, l, h, s, t, k, pointe) {
    var a = pointe > 0 ? [x, y - h / 2, x + l, y - h / 2, x + l, y - 8, x + l + 11, y, x + l, y + 8, x + l, y + h / 2, x, y + h / 2] : [x + l, y - h / 2, x, y - h / 2, x, y - 8, x - 11, y, x, y + 8, x, y + h / 2, x + l, y + h / 2];
    poly(c, a, '#000', 2.4, P.blanc); txt(c, s, x + l / 2, y + 1.5, t, k || P.blanc, 'center', 700);
  }
  function horizon(c, x, y, tang, roul, px, R, ech) {
    var i, p0 = rond(tang / 2.5) * 2.5, h = borne(tang, -90, 90) * px, g; c.save(); c.translate(x, y); c.rotate(-roul * RAD);
    g = c.createLinearGradient(0, h - R * 1.3, 0, h); g.addColorStop(0, P.ciel1); g.addColorStop(1, P.ciel2); c.fillStyle = g; c.fillRect(-R * 2, h - R * 4, R * 4, R * 4);
    g = c.createLinearGradient(0, h, 0, h + R * 1.3); g.addColorStop(0, P.sol1); g.addColorStop(1, P.sol2); c.fillStyle = g; c.fillRect(-R * 2, h, R * 4, R * 4); trait(c, -R * 2, h, R * 2, h, 2.6, '#fff');
    for (i = p0 - 20; i <= p0 + 20; i += 2.5) {
      if (!i || abs(i) > 90) continue; var q = h - i * px, e = i % 10 === 0 ? 46 : i % 5 === 0 ? 24 : 11; if (abs(q) > R * 0.72) continue; e *= ech; trait(c, -e, q, e, q, 2.2, '#fff');
      if (i % 10 === 0) { txt(c, '' + abs(i), -e - 16 * ech, q + 1, 17 * ech, '#fff', 'center', 500); txt(c, '' + abs(i), e + 16 * ech, q + 1, 17 * ech, '#fff', 'center', 500); }
    }
    c.restore();
  }
  function losange(c, x, y, r) { poly(c, [x, y - r, x + r * 0.8, y, x, y + r, x - r * 0.8, y], P.rose, 1.5, '#2a0024'); }

  /*
   * L’Europe : ce que montrent les écrans quand le jeu donne la route et les aéroports (c.naviguer). Sur un téléphone, une unité de dessin
   * fait un cinquième de pixel : on écrit gros, et peu. X.loupe grossit encore dans un poste vu de plus loin.
   */
  var ECHELLES = [20000, 40000, 80000, 160000, 320000];      // mètres ; en unités d’aviation, 10 à 160 milles
  /* un texte qui tient dans sa place : il rapetisse un peu, puis se coupe */
  function cale(c, s, x, y, t, k, al, g, large) {
    var l, q = t; s = '' + s; c.font = police(t, g); l = c.measureText(s).width;
    if (l > large) { q = max(t * 0.74, t * large / l); c.font = police(q, g); if (c.measureText(s).width > large + 1) { while (s.length > 2 && c.measureText(s + '…').width > large) s = s.slice(0, -1); s = s.replace(/[ ’-]+$/, '') + '…'; } }
    txt(c, s, x, y, q, k, al, g);
  }
  /* liseré noir : le texte se lit par-dessus une ligne */
  function lisere(c, s, x, y, t, k, al, g) { c.font = police(t, g); c.textAlign = al; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = t * 0.26; c.strokeStyle = P.fond; c.strokeText(s, x, y); c.fillStyle = k; c.fillText(s, x, y); }
  function capitales(s) { return ('' + (s || '')).toUpperCase(); }
  function horloge(h) { var m = rond(h * 60) % 1440; if (m < 0) m += 1440; return (m < 600 ? '0' : '') + Math.floor(m / 60) + ':' + (m % 60 < 10 ? '0' : '') + m % 60; }
  /* distance dans l’unité affichée : une décimale quand elle sert */
  function loin(v, d) { return v < d ? virgule(v, 1) : '' + rond(v); }
  function dme(X) { return loin(X.ilsDist, 99.95) + ' ' + X.ud; }

  /* guidage de l’approche sur l’écran de vol : nom et fréquence à gauche, distance à droite, aiguille du localiseur dessous */
  function bandeauIls(c, X) {
    var i, g = X.loupe, k = X.ils ? P.rose : P.blanc, cx = 306, cy = 246, y = 400, f = 'rgba(8,8,10,.88)';
    cadre(c, 132, 310, 134, 74, 9, f); cale(c, 'ILS ' + X.ilsNom, 140, 330, 36 * g, k, 'left', 700, 120); cale(c, X.ilsFreq, 140, 367, 36 * g, k, 'left', 700, 120);
    cadre(c, 350, 345, 134, 39, 9, f); cale(c, dme(X), 476, 366, 38 * g, P.blanc, 'right', 700, 120);
    for (i = -2; i <= 2; i++) if (i) { c.fillStyle = X.ils ? '#fff' : P.gris; c.beginPath(); c.arc(cx + i * 48, y, 5.5, 0, 7); c.fill(); c.fillStyle = X.ilsPlan ? '#fff' : P.gris; c.beginPath(); c.arc(498, cy + i * 38, 5.5, 0, 7); c.fill(); }
    if (X.ils) { trait(c, cx, y - 14, cx, y + 14, 4, P.jaune); losange(c, cx + X.ilsLoc * 96, y, 17); }
    if (X.ilsPlan) { trait(c, 488, cy, 508, cy, 4, P.jaune); losange(c, 498, cy - X.ilsPente * 76, 15); }
  }

  /* écran de navigation : la carte tourne d’après le quadrillage (X.cap − X.nord), la rose et les chiffres d’après le nord affiché */
  function carteNav(c, X) {
    var N = X.nav, g = X.loupe, cx = 320, cy = 418, R = 300, ech = R / X.portee, h = (X.cap - X.nord) * RAD, ch = cos(h), sh = sin(h), ox = N.ox, oz = N.oz, t = 27 * g, pris = [[cx - 32, cy - 36, 64, 72], [cx - 3, cy - R, 6, R], [0, 384, 150, 128], [458, 302, X.ilsNom ? 182 : 0, 210]], pt = N.points, I = N.axe(), vues = {}, i, n, q, a, s, k, l;
    function px(x, z) { return cx + ((x - X.x) * ch + (z - X.z) * sh) * ech; }
    function py(x, z) { return cy + ((z - X.z) * ch - (x - X.x) * sh) * ech; }
    function dedans(x, y, m) { x -= cx; y -= cy; return x * x + y * y < (R - m) * (R - m); }
    function libre(u, v, l, h) { for (var j = 0, r; j < pris.length; j++) { r = pris[j]; if (u < r[0] + r[2] && r[0] < u + l && v < r[1] + r[3] && r[1] < v + h) return false; } return true; }
    /* un nom autour de son signe, là où rien n’est déjà écrit : à droite, à gauche, dessus, dessous, puis en biais ; faux s’il n’y a pas la place */
    function nomme(s, x, y, t, k, d) {
      c.font = police(t, 700); var l = c.measureText(s).width + 8, O = [[d, -t / 2], [-d - l, -t / 2], [-l / 2, -d - t], [-l / 2, d], [-l * 0.85, d], [-l * 0.15, d], [-l * 0.85, -d - t], [-l * 0.15, -d - t]], i, u, v;
      for (i = 0; i < O.length; i++) {
        u = x + O[i][0]; v = y + O[i][1]; if (v + t > 506 || !dedans(u, v, 4) || !dedans(u + l, v, 4) || !dedans(u, v + t, 4) || !dedans(u + l, v + t, 4) || !libre(u, v, l, t)) continue;
        pris.push([u, v, l, t], [x - 9, y - 9, 18, 18]); lisere(c, s, u + 4, v + t / 2 + 1, t, k, 'left', 700); return true;
      }
      return false;
    }
    c.save(); c.beginPath(); c.arc(cx, cy, R, 0, 7); c.clip();
    /* rivages, demi-distance, droit devant */
    if (N.cote) N.cote.forEach(function (l) { c.beginPath(); for (i = 0; i + 1 < l.length; i += 2) { a = px(l[i] - ox, l[i + 1] - oz); s = py(l[i] - ox, l[i + 1] - oz); if (i) c.lineTo(a, s); else c.moveTo(a, s); } c.lineWidth = 2.5; c.strokeStyle = '#2f86a8'; c.stroke(); });
    c.setLineDash([6, 10]); arc(c, cx, cy, R / 2, -1.5, 1.5, 2, '#5b6977'); c.setLineDash([]); trait(c, cx, cy - 36, cx, cy - R, 2, 'rgba(53,224,122,.75)');
    /* axe de l’ILS choisi : dix milles dans le prolongement de la piste, évasé comme le faisceau */
    if (I) {
      s = -sin(I.cap * RAD); k = cos(I.cap * RAD); l = 18520; a = px(I.x, I.z); n = py(I.x, I.z);
      q = function (d, e) { return [px(I.x + s * l * d - k * l * e, I.z + k * l * d + s * l * e), py(I.x + s * l * d - k * l * e, I.z + k * l * d + s * l * e)]; };
      poly(c, [a, n].concat(q(1, 0.05), q(0.93, 0), q(1, -0.05)), X.ils ? 'rgba(255,108,240,.36)' : 'rgba(255,108,240,.20)', 1.8, P.rose); q = q(0.93, 0); c.setLineDash([12, 8]); trait(c, a, n, q[0], q[1], 3, P.rose); c.setLineDash([]);
    }
    /* pistes à l’échelle, quand elles y tiennent */
    if (N.pistes) N.pistes.forEach(function (p) { if (!p || !p.a || !p.b) return; a = px(p.a.x, p.a.z); s = py(p.a.x, p.a.z); q = px(p.b.x, p.b.z); k = py(p.b.x, p.b.z); if (abs(q - a) + abs(k - s) < 13 || !dedans(a, s, -60)) return; vues[p.terrain || p.aero] = 1; trait(c, a, s, q, k, I && p.id === I.id ? 11 : 9, P.fond); trait(c, a, s, q, k, I && p.id === I.id ? 7 : 5, P.blanc); });
    /* route : l’étape en cours, puis la suite, jusqu’au seuil */
    if (N.k < pt.length) {
      q = pt[N.k]; k = N.k ? pt[N.k - 1] : null; c.lineJoin = 'round'; c.beginPath(); for (i = N.k; i < pt.length && i < N.k + 60; i++) { a = px(pt[i].x - ox, pt[i].z - oz); s = py(pt[i].x - ox, pt[i].z - oz); if (i > N.k) c.lineTo(a, s); else c.moveTo(a, s); } if (N.but) c.lineTo(px(I.x, I.z), py(I.x, I.z)); c.lineWidth = 3.4; c.strokeStyle = '#d9c7e4'; c.stroke();
      a = px(q.x - ox, q.z - oz); s = py(q.x - ox, q.z - oz); if (k) trait(c, px(k.x - ox, k.z - oz), py(k.x - ox, k.z - oz), a, s, 5, P.rose); else { c.setLineDash([14, 9]); trait(c, cx, cy, a, s, 4, P.rose); c.setLineDash([]); }
    }
    /* signes et noms : d’abord ce qui compte, puis les aéroports, du plus grand au plus petit */
    for (i = N.k; i < pt.length && i < N.k + 12; i++) { q = pt[i]; a = px(q.x - ox, q.z - oz); s = py(q.x - ox, q.z - oz); if (!dedans(a, s, 8)) continue; k = i === N.k ? P.rose : P.blanc; poly(c, [a, s - 13, a + 4, s - 4, a + 13, s, a + 4, s + 4, a, s + 13, a - 4, s + 4, a - 13, s, a - 4, s - 4], i === N.k ? P.rose : P.fond, 2.6, k); if (q.nom && (i === N.k || q.nom !== pt[i - 1].nom)) nomme(i === N.k ? N.nom : N.abrege(q), a, s, i === N.k ? t * 1.1 : t, k, 16); }
    if (I) { a = px(I.x, I.z); s = py(I.x, I.z); if (dedans(a, s, 4)) nomme(I.nom, a, s, t * 1.1, P.rose, 15); }
    n = 0; N.voisins().forEach(function (A) {
      a = px(A.x - ox, A.z - oz); s = py(A.x - ox, A.z - oz); i = A.id === N.arrId; k = i ? P.vert : P.cyan; if (n > 9 || s > 494 || !dedans(a, s, 10) || !i && !libre(a - 9, s - 9, 18, 18)) return;
      if (nomme(A.nomCourt, a, s, i ? t * 1.1 : t, k, 14)) n++; else if (!i) return; if (!i && vues[A.id]) return; c.beginPath(); c.arc(a, s, 8, 0, 7); c.lineWidth = 7; c.strokeStyle = P.fond; c.stroke(); c.lineWidth = 3.4; c.strokeStyle = k; c.stroke();
    });
    c.restore();
    /* rose, cap choisi, avant de l’avion */
    arc(c, cx, cy, R, -1.45, 1.45, 3, P.blanc);
    for (i = Math.ceil((X.cap - 80) / 10) * 10; i <= X.cap + 80; i += 10) { a = (i - X.cap) * RAD; s = sin(a); k = -cos(a); n = ((i % 360) + 360) % 360; trait(c, cx + s * R, cy + k * R, cx + s * (R + (n % 30 ? 8 : 14)), cy + k * (R + (n % 30 ? 8 : 14)), 3, P.blanc); if (n % 30 === 0 && abs(i - X.cap) > 9 && abs(i - X.cap) < 64) { c.save(); c.translate(cx, cy); c.rotate(a); txt(c, rose(n), 0, -R - 32, 31, n % 90 ? P.blanc : P.jaune, 'center', 700); c.restore(); } }
    if (X.pa.cap !== null) { q = X.pa.cap - X.cap; if (q > 180) q -= 360; if (q < -180) q += 360; c.save(); c.translate(cx, cy); c.rotate(borne(q, -75, 75) * RAD); poly(c, [-16, -R - 16, -16, -R, -8, -R, 0, -R - 9, 8, -R, 16, -R, 16, -R - 16], P.rose); c.restore(); }
    poly(c, [cx, cy - R + 4, cx - 12, cy - R - 17, cx + 12, cy - R - 17], P.jaune);
    [['#000', 14], [P.jaune, 8]].forEach(function (k) { c.lineCap = 'round'; c.lineWidth = k[1]; c.strokeStyle = k[0]; c.beginPath(); c.moveTo(cx, cy - 28); c.lineTo(cx, cy + 25); c.moveTo(cx - 28, cy - 2); c.lineTo(cx + 28, cy - 2); c.moveTo(cx - 12, cy + 23); c.lineTo(cx + 12, cy + 23); c.stroke(); }); c.lineCap = 'butt';
    /* en haut : cap au milieu, vitesse et vent à gauche, prochain point à droite */
    cadre(c, cx - 47, 3, 94, 48, 4, '#000', 2.4, P.blanc); txt(c, trois(X.cap), cx, 29, 40, P.blanc, 'center', 700);
    txt(c, 'VS', 10, 28, 24, P.gris, 'left', 700); txt(c, '' + rond(X.vsol), 50, 27, 40 * g, P.vert, 'left', 700);
    c.save(); c.translate(27, 76); c.rotate((X.ventDe + 180 - X.cap) * RAD); trait(c, 0, 19, 0, -10, 4.5, P.vert); poly(c, [0, -22, -10, -6, 10, -6], P.vert); c.restore(); txt(c, trois(X.ventDe) + '/' + rond(X.ventF), 54, 76, 33 * g, P.vert, 'left', 700);
    if (N.nom) { cale(c, N.nom, 632, 27, 40 * g, P.rose, 'right', 700, 254); txt(c, N.tDist, 632, 69, 37 * g, P.blanc, 'right', 700); txt(c, N.tHeure, 632, 109, 37 * g, P.blanc, 'right', 700); }
    /* en bas : l’échelle à gauche, l’ILS à droite */
    cadre(c, 4, 388, 142, 46, 8, 'rgba(4,6,10,.84)', 2, P.trait); cale(c, N.tPortee, 75, 412, 36 * g, P.cyan, 'center', 700, 130);
    if (X.ilsNom) { k = X.ils ? P.rose : P.blanc; cadre(c, 462, 306, 174, 128, 9, 'rgba(4,6,10,.88)', 2.4, X.ils ? P.rose : P.trait); cale(c, 'ILS ' + X.ilsNom, 626, 329, 37 * g, k, 'right', 700, 156); cale(c, X.ilsFreq, 626, 369, 37 * g, k, 'right', 700, 156); cale(c, dme(X), 626, 410, 38 * g, P.blanc, 'right', 700, 156); }
  }

  /* carte du terrain sur la tablette : les pistes de l’arrivée, nord en haut, l’axe de l’ILS choisi */
  function carteTerrain(c, X) {
    var N = X.nav, T = N.terrain(), q = T.pistes, I = N.axe(), i, x0 = 1e12, x1 = -1e12, z0 = 1e12, z1 = -1e12, ech, X0 = 156, Y0 = 180, ca = cos(X.nord * RAD), sa = sin(X.nord * RAD), choisie = null, pris = [], haut = 150, u, v, s, k, e0, e1;
    c.fillStyle = '#10161c'; c.fillRect(0, 0, 440, 310); for (i = 1; i < 8; i++) { trait(c, i * 62 - 20, 52, i * 62 - 20, 310, 0.8, '#1d2830'); if (i < 5) trait(c, 0, 52 + i * 62, 440, 52 + i * 62, 0.8, '#1d2830'); }
    function tx(e) { return e.x * ca - e.z * sa; } function tz(e) { return e.x * sa + e.z * ca; }
    q.forEach(function (p) { [p.a, p.b].forEach(function (e) { u = tx(e); v = tz(e); x0 = min(x0, u); x1 = max(x1, u); z0 = min(z0, v); z1 = max(z1, v); }); if (I && p.id === I.id) choisie = p; });
    if (q.length) {
      ech = min(188 / max(500, x1 - x0), 176 / max(500, z1 - z0));
      var ex = function (e) { return X0 + (tx(e) - (x0 + x1) / 2) * ech; }, ey = function (e) { return Y0 + (tz(e) - (z0 + z1) / 2) * ech; };
      if (choisie) { e0 = choisie.noms[1] === I.nom ? choisie.b : choisie.a; e1 = e0 === choisie.a ? choisie.b : choisie.a; u = ex(e1) - ex(e0); v = ey(e1) - ey(e0); k = Math.sqrt(u * u + v * v) || 1; u /= k; v /= k; s = 460; c.save(); c.beginPath(); c.rect(0, 52, 440, 258); c.clip(); poly(c, [ex(e0), ey(e0), ex(e0) - u * s - v * 30, ey(e0) - v * s + u * 30, ex(e0) - u * s + v * 30, ey(e0) - v * s - u * 30], 'rgba(255,108,240,.22)'); c.setLineDash([10, 7]); trait(c, ex(e0), ey(e0), ex(e0) - u * s, ey(e0) - v * s, 3, P.rose); c.setLineDash([]); c.restore(); if (u < -0.3) haut = ey(e0) - v / u * (360 - ex(e0)) * -1 > 181 ? 58 : 178; }
      q.forEach(function (p) { trait(c, ex(p.a), ey(p.a), ex(p.b), ey(p.b), p === choisie ? 9 : 6, p === choisie ? '#ffffff' : p.surface === 'herbe' || p.surface === 'terre' ? '#7f9a72' : '#a9b4bc'); });
      /* numéros au bout des pistes, un peu de côté quand deux pistes se longent ; le bout choisi d’abord, et rien plutôt que deux textes l’un sur l’autre */
      s = []; q.forEach(function (p) { [0, 1].forEach(function (j) { s.push({ p: p, j: j, n: p === choisie ? p.noms[j] === I.nom ? 0 : 1 : 2 + 1 / (1 + p.longueur) }); }); });
      s.sort(function (a, b) { return a.n - b.n; }).slice(0, 10).forEach(function (o) {
        var a = o.j ? o.p.b : o.p.a, b = o.j ? o.p.a : o.p.b, t = o.n ? 20 : 27, l = t * 0.66 * ('' + o.p.noms[o.j]).length, m; u = ex(a) - ex(b); v = ey(a) - ey(b); k = Math.sqrt(u * u + v * v) || 1; u /= k; v /= k;
        for (m = 0; m < 6; m++) {
          var x = ex(a) + u * (t * 0.8 + l * 0.3 * abs(u)) + [0, 1, -1, 0, 1.6, -1.6][m] * -v * t * 0.9 + (m === 3 ? u * t : 0), y = ey(a) + v * t * 0.8 + [0, 1, -1, 0, 1.6, -1.6][m] * u * t * 0.9 + (m === 3 ? v * t : 0);
          if (x - l / 2 < 2 || x + l / 2 > 438 || y - t / 2 < 54 || y + t / 2 > 308 || pris.some(function (r) { return abs(r[0] - x) < (r[2] + l) / 2 && abs(r[1] - y) < (r[3] + t) / 2; })) continue;
          pris.push([x, y, l, t]); lisere(c, o.p.noms[o.j], x, y, t, o.n ? '#dfe7ea' : P.rose, 'center', 700); return;
        }
      });
    }
    c.fillStyle = '#0a0f14'; c.fillRect(0, 0, 440, 52); trait(c, 0, 52, 440, 52, 1.4, '#33424c'); cale(c, T.nom, 428, 28, 32, P.cyan, 'right', 700, 330);
    if (X.ilsNom) { cadre(c, 288, haut, 146, 126, 7, 'rgba(8,12,16,.92)', 1.6, '#4b5c68'); cale(c, 'ILS ' + X.ilsNom, 426, haut + 24, 31, P.rose, 'right', 700, 130); txt(c, X.ilsFreq, 426, haut + 62, 31, P.rose, 'right', 700); cale(c, dme(X), 426, haut + 102, 33, P.blanc, 'right', 700, 130); }
  }

  /* plan de vol du calculateur : départ, les deux prochains points, arrivée ; l : la ligne de la page */
  function pagePlan(c, X, l) {
    var N = X.nav, i, q, a = N.depart, b = N.arrivee; txt(c, 'PLAN DE VOL', 164, 16, 20, P.blanc, 'center', 700);
    function court(s) { return s || '— — —'; }
    l(0, 'DÉPART', court(N.ville(a)), 'PISTE', a && a.sens || '—');
    for (i = 0; i < 2; i++) { q = N.points[N.k + i]; l(1 + i, i ? 'ENSUITE' : 'PROCHAIN POINT', court(i ? q && N.abrege(q) : N.nom), i ? 'ALTITUDE' : 'DISTANCE', !i ? N.tDist || '—' : q && typeof q.alt === 'number' ? rond(q.alt * (X.metrique ? 1 : 3.28084) / 10) * 10 + ' ' + X.ua : '—'); }
    l(3, 'ARRIVÉE', court(N.ville(b)), X.ilsNom ? 'ILS ' + X.ilsNom : 'PISTE', X.ilsNom ? X.ilsFreq || '—' : b && b.sens || '—');
  }

  /*
   * Un écran : { l, h en unités de dessin, fond(c, X) peint une fois, cle(X) valeur arrondie qui décide du redessin, dessin(c, X) }.
   * X : valeurs du moment dans les unités affichées (voir relever). Même contrat que dans avion-modeles.js : les écrans s’échangent.
   */
  var ECRANS = {
    pfd: {
      l: 640, h: 512, fond: fondNoir(640, 512),
      cle: function (X) { return rond(X.tang * 6) + '/' + rond(X.roul * 4) + '/' + rond(X.vi * 1.5) + '/' + rond(X.alt * 0.5) + '/' + rond(X.cap * 3) + '/' + rond(X.vz * 5) + X.cleIls + X.clePa + (X.decro ? 'd' : ''); },
      dessin: function (c, X) {
        var V = X.vit, cx = 306, cy = 246, i, q, m = X.metrique;
        /* annonces des modes */
        [X.pa.manette, X.pa.lateral, X.pa.vertical, X.pa.engage ? 'PA 1' : ''].forEach(function (k, j) { var x = 84 + j * 157; if (j) trait(c, x - 78, 4, x - 78, 40, 1.6, P.trait); txt(c, k || '— —', x, 22, 21, k ? P.vert : P.gris, 'center', 600); });
        /* horizon dans un cadre arrondi */
        c.save(); cadre(c, 122, 74, 368, 344, 26); c.clip(); horizon(c, cx, cy, X.tang, X.roul, 7.4, 230, 1);
        c.translate(cx, cy); c.save(); c.rotate(-X.roul * RAD); [-45, -30, -20, -10, 10, 20, 30, 45].forEach(function (a) { var s = sin(a * RAD), k = -cos(a * RAD), e = a % 30 ? 10 : 17; trait(c, s * 150, k * 150, s * (150 + e), k * (150 + e), 2.6, '#fff'); }); poly(c, [0, -150, -9, -166, 9, -166], '#fff'); c.restore(); arc(c, 0, 0, 150, -PI / 4, PI / 4, 1.8, 'rgba(255,255,255,.75)');
        poly(c, [0, -148, -10, -131, 10, -131], P.jaune, 1.2, '#000'); c.fillStyle = P.jaune; c.fillRect(-12 + X.bille * 22, -128, 24, 6); c.restore();
        /* directeur de vol, puis maquette */
        if (X.pa.fdOn) { q = borne((X.tang - X.pa.fdT) * 7.4, -110, 110); trait(c, cx - 78, cy + q, cx + 78, cy + q, 4, P.rose); q = borne((X.pa.fdR - X.roul) * 3.2, -110, 110); trait(c, cx + q, cy - 78, cx + q, cy + 78, 4, P.rose); }
        [['#000', 11], [P.jaune, 6]].forEach(function (k) { c.lineWidth = k[1]; c.strokeStyle = k[0]; c.beginPath(); c.moveTo(cx - 128, cy); c.lineTo(cx - 62, cy); c.lineTo(cx - 62, cy + 15); c.moveTo(cx + 128, cy); c.lineTo(cx + 62, cy); c.lineTo(cx + 62, cy + 15); c.stroke(); c.fillStyle = k[0]; c.fillRect(cx - k[1] * 0.7, cy - k[1] * 0.7, k[1] * 1.4, k[1] * 1.4); });
        /* vitesse */
        ruban(c, 14, 70, 86, 352, X.vi, m ? 20 : 10, X.pxV, 1); var vy = function (v) { return cy + (X.vi - v) * X.pxV; };
        c.save(); c.beginPath(); c.rect(100, 70, 12, 352); c.clip(); c.fillStyle = P.rouge; for (q = vy(V.vmax) - 12; q > 60; q -= 13) c.fillRect(101, q, 9, 7); if (!X.sol) { for (q = vy(X.vdec); q < 430; q += 13) c.fillRect(101, q, 9, 7); c.fillStyle = P.ambre; c.fillRect(101, vy(X.vdec * 1.18), 3, max(0, vy(X.vdec) - vy(X.vdec * 1.18))); } c.restore();
        if (X.pa.vitesse !== null) { q = borne(vy(X.pa.vitesse), 72, 420); poly(c, [100, q, 114, q - 9, 114, q + 9], P.rose); txt(c, '' + rond(X.pa.vitesse), 57, 57, 21, P.rose); }
        if (X.train > 0.5) [['R', V.vr, P.cyan], ['F', V.vref, P.vert]].forEach(function (k) { q = vy(k[1]); if (q > 76 && q < 414) { trait(c, 92, q, 106, q, 4, k[2]); txt(c, k[0], 116, q + 1, 17, k[2], 'left'); } });
        lucarne(c, 14, cy, 70, 42, '' + rond(X.vi), 29, X.vi < X.vdec * 1.05 && !X.sol ? P.rouge : P.blanc, 1);
        /* altitude, vario */
        ruban(c, 506, 70, 86, 352, X.alt, m ? 50 : 100, m ? 0.62 : 0.31, -1, true); if (X.pa.altitude !== null) { q = borne(cy + (X.alt - X.pa.altitude) * (m ? 0.62 : 0.31), 72, 420); poly(c, [506, q, 492, q - 9, 492, q + 9], P.rose); txt(c, '' + rond(X.pa.altitude), 549, 57, 21, P.rose); }
        if (X.haut < (m ? 160 : 520)) { q = cy + X.haut * (m ? 0.62 : 0.31); c.save(); c.beginPath(); c.rect(506, 70, 86, 352); c.clip(); c.fillStyle = 'rgba(150,92,34,.75)'; c.fillRect(506, q, 86, 400); trait(c, 506, q, 592, q, 2.5, P.ambre); c.restore(); }
        lucarne(c, 520, cy, 78, 42, '' + rond(X.alt / (m ? 1 : 10)) * (m ? 1 : 10), 27, P.blanc, -1);
        poly(c, [604, 116, 620, 116, 634, 160, 634, 332, 620, 376, 604, 376], 'rgba(38,48,62,.62)'); [-1, -0.5, 0.5, 1].forEach(function (k) { var u = cy - (k < 0 ? -1 : 1) * Math.pow(abs(k), 0.65) * 116; trait(c, 604, u, 612, u, 2.2, P.blanc); }); q = borne(X.vz / X.vzMax, -1, 1); q = cy - (q < 0 ? -1 : 1) * Math.pow(abs(q), 0.65) * 116; trait(c, 638, cy + (q - cy) * 0.3, 606, q, 3.4, P.vert);
        if (abs(X.vz) > X.vzMax * 0.04) txt(c, (X.vz > 0 ? '+' : '−') + (m ? abs(X.vz).toFixed(0) : rond(abs(X.vz)) * 100), 634, X.vz > 0 ? 100 : 394, 19, P.vert, 'right');
        if (X.haut < (m ? 760 : 2500)) { if (X.ilsNom) cadre(c, cx - 37, 345, 78, 39, 9, 'rgba(8,8,10,.88)'); txt(c, '' + (X.haut < 100 ? rond(X.haut) : rond(X.haut / 10) * 10), cx + (X.ilsNom ? 2 : 0), X.ilsNom ? 366 : 392, X.ilsNom ? 36 : 31, X.haut < (m ? 60 : 200) ? P.ambre : P.vert, 'center', 700); }
        /* cap : arc de rose en bas */
        c.save(); c.beginPath(); c.rect(122, 432, 368, 80); c.clip(); c.translate(cx, 684); c.beginPath(); c.arc(0, 0, 236, 0, 7); c.fillStyle = 'rgba(38,48,62,.62)'; c.fill(); for (i = Math.ceil((X.cap - 50) / 5) * 5; i <= X.cap + 50; i += 5) { var a = (i - X.cap) * RAD, s = sin(a), k = -cos(a), n = ((i % 360) + 360) % 360; trait(c, s * 236, k * 236, s * (i % 10 ? 228 : 222), k * (i % 10 ? 228 : 222), 2.2, P.blanc); if (n % 10 === 0) { c.save(); c.rotate(a); txt(c, rose(n), 0, -206, n % 30 ? 16 : 21, n % 90 ? P.blanc : P.jaune); c.restore(); } }
        if (X.pa.cap !== null) { q = X.pa.cap - X.cap; if (q > 180) q -= 360; if (q < -180) q += 360; c.rotate(borne(q, -50, 50) * RAD); poly(c, [-11, -248, -11, -236, -5, -236, 0, -242, 5, -236, 11, -236, 11, -248], P.rose); } c.restore();
        poly(c, [cx, 448, cx - 9, 433, cx + 9, 433], '#fff'); cadre(c, cx - 32, 484, 64, 27, 3, '#000', 1.8, P.blanc); txt(c, trois(X.cap), cx, 499, 21, P.blanc, 'center', 700);
        txt(c, X.uv, 57, 442, 16, P.cyan); txt(c, X.ua, 549, 442, 16, P.cyan); txt(c, 'QNH 1013', 570, 472, 17, P.vert);
        txt(c, 'MACH', 57, 470, 13, P.gris); txt(c, virgule(X.mach, 2), 57, 490, 19, X.mach > 0.4 ? P.blanc : P.gris);
        /* guidage de l’approche */
        if (X.ilsNom) bandeauIls(c, X);
        else if (X.ils) { for (i = -2; i <= 2; i++) if (i) { c.fillStyle = '#fff'; c.beginPath(); c.arc(cx + i * 38, 425, 4, 0, 7); c.fill(); c.beginPath(); c.arc(498, cy + i * 38, 4, 0, 7); c.fill(); } trait(c, cx, 417, cx, 433, 2.6, P.jaune); trait(c, 490, cy, 506, cy, 2.6, P.jaune); losange(c, cx + X.ilsLoc * 76, 425, 10); losange(c, 498, cy - X.ilsPente * 76, 10); txt(c, 'ILS ' + virgule(X.ilsDist, 1) + ' ' + X.ud, 134, 400, 18, P.rose, 'left'); }
        if (X.decro) { cadre(c, cx - 104, 100, 208, 40, 4, P.rouge); txt(c, 'DÉCROCHAGE', cx, 121, 27, '#fff', 'center', 700); }
      }
    },
    nd: {
      l: 640, h: 512, fond: fondNoir(640, 512),
      cle: function (X) { var p = X.nav ? X.portee / 300 : 150; return rond(X.cap * 2) + '/' + rond(X.vsol) + X.cleIls + X.clePa + rond(X.x / p) + '/' + rond(X.z / p) + (X.nav ? X.nav.cle + rond(X.ventDe / 5) + '/' + rond(X.ventF) : ''); },
      dessin: function (c, X) {
        if (X.nav) { carteNav(c, X); return; }
        var cx = 320, cy = 430, R = 340, i, a, s, k, n, q, ech = R / X.portee;
        c.save(); c.beginPath(); c.rect(0, 58, 640, 454); c.clip(); c.save(); c.beginPath(); c.arc(cx, cy, R, 0, 7); c.clip();
        /* côte et pistes proches, si le jeu les donne : points déjà en mètres (x est, z sud) */
        c.translate(cx, cy); c.rotate((X.nord - X.cap) * RAD); if (X.carte) X.carte.forEach(function (l) { c.beginPath(); for (i = 0; i < l.p.length; i += 2) { a = (l.p[i] - X.x) * ech; s = (l.p[i + 1] - X.z) * ech; if (i) c.lineTo(a, s); else c.moveTo(a, s); } c.lineWidth = l.genre === 'piste' ? 6 : 2; c.strokeStyle = l.genre === 'piste' ? P.blanc : l.genre === 'route' ? P.rose : '#2f86a8'; c.stroke(); if (l.nom) { c.save(); c.translate((l.p[0] - X.x) * ech, (l.p[1] - X.z) * ech); c.rotate((X.cap - X.nord) * RAD); poly(c, [0, -9, 9, 0, 0, 9, -9, 0], null, 2, l.genre === 'route' ? P.rose : P.cyan); txt(c, l.nom, 14, -10, 17, l.genre === 'route' ? P.blanc : P.cyan, 'left', 500); c.restore(); } }); c.restore();
        /* arc de rose, cercles de distance */
        arc(c, cx, cy, R, -1.35, 1.35, 2.4, P.blanc); [0.25, 0.5, 0.75].forEach(function (f) { c.setLineDash([5, 9]); arc(c, cx, cy, R * f, -1.45, 1.45, 1.5, '#5b6977'); c.setLineDash([]); if (f !== 0.75) txt(c, virgule(X.portee * f / X.kd, X.portee * f / X.kd < 9.5 ? 1 : 0), cx + sin(-0.92) * R * f - 6, cy - cos(-0.92) * R * f, 15, P.cyan); });
        for (i = Math.ceil((X.cap - 75) / 5) * 5; i <= X.cap + 75; i += 5) { a = (i - X.cap) * RAD; s = sin(a); k = -cos(a); n = ((i % 360) + 360) % 360; trait(c, cx + s * R, cy + k * R, cx + s * (R + (i % 10 ? 7 : 13)), cy + k * (R + (i % 10 ? 7 : 13)), 2.2, P.blanc); if (n % 30 === 0) { c.save(); c.translate(cx, cy); c.rotate(a); txt(c, rose(n), 0, -R - 26, 23, n % 90 ? P.blanc : P.jaune); c.restore(); } }
        /* route : cap choisi et axe d’approche */
        if (X.pa.cap !== null) { q = X.pa.cap - X.cap; if (q > 180) q -= 360; if (q < -180) q += 360; c.save(); c.translate(cx, cy); c.rotate(borne(q, -75, 75) * RAD); c.setLineDash([10, 8]); trait(c, 0, -20, 0, -R, 2, P.rose); c.setLineDash([]); poly(c, [-13, -R - 12, -13, -R, -6, -R, 0, -R - 8, 6, -R, 13, -R, 13, -R - 12], P.rose); c.restore(); }
        else trait(c, cx, cy - 34, cx, cy - R, 2, P.vert);
        if (X.ils) { q = X.ilsLoc * 60; trait(c, cx + q, cy - 60, cx + q * 0.3, cy - R * 0.86, 3, P.rose); txt(c, 'ILS', 624, 456, 18, P.rose, 'right'); txt(c, virgule(X.ilsDist, 1) + ' ' + X.ud, 624, 480, 23, P.rose, 'right', 700); }
        c.restore();
        /* avion */
        c.lineCap = 'round'; c.lineWidth = 6; c.strokeStyle = P.jaune; c.beginPath(); c.moveTo(cx, cy - 26); c.lineTo(cx, cy + 26); c.moveTo(cx - 26, cy); c.lineTo(cx + 26, cy); c.moveTo(cx - 11, cy + 24); c.lineTo(cx + 11, cy + 24); c.stroke(); c.lineCap = 'butt'; poly(c, [cx, cy - R + 2, cx - 9, cy - R - 14, cx + 9, cy - R - 14], P.jaune);
        txt(c, 'VS', 16, 26, 17, P.gris, 'left'); txt(c, '' + rond(X.vsol), 44, 26, 24, P.vert, 'left', 700); txt(c, 'VENT', 16, 54, 14, P.gris, 'left'); txt(c, trois(X.ventDe) + '° / ' + rond(X.ventF), 62, 54, 18, P.vert, 'left'); c.save(); c.translate(34, 88); c.rotate((X.ventDe + 180 - X.cap) * RAD); trait(c, 0, 15, 0, -13, 2.4, P.vert); poly(c, [0, -19, -6, -8, 6, -8], P.vert); c.restore();
        cadre(c, cx - 36, 4, 72, 32, 3, '#000', 2, P.blanc); txt(c, trois(X.cap), cx, 21, 25, P.blanc, 'center', 700); txt(c, 'CAP', cx - 58, 21, 16, P.vert); txt(c, 'VRAI', cx + 60, 21, 16, P.vert);
        txt(c, X.but || 'NICE', 624, 26, 22, P.blanc, 'right', 700); txt(c, 'ARC · ' + rond(X.portee / X.kd) + ' ' + X.ud, 624, 52, 16, P.cyan, 'right');
      }
    },
    moteurs: {
      l: 536, h: 512, fond: fondNoir(536, 512),
      cle: function (X) { var s = rond(X.volets * 60) + '/' + rond(X.train * 20) + '/' + rond(X.carb / 20) + '/' + rond(X.aero * 10) + '/' + rond(X.inv * 5) + X.cleAl, i; for (i = 0; i < X.nm; i++) s += '/' + rond(X.m[i].n1 * 5) + ',' + rond(X.m[i].egt / 4) + (X.m[i].feu ? 'F' : ''); return s; },
      dessin: function (c, X) {
        var n = X.nm, w = n > 2 ? 99 : 142, x0 = n > 2 ? 62 : 104, r = n > 2 ? 43 : 60, i, a, y;
        function jauge(x, y, r, v, lim, s, k) { arc(c, x, y, r, -2.2, 1.15, 5, '#c9d2da'); arc(c, x, y, r, 1.15, 1.5, 7, P.rouge); a = mel(-2.2, 1.5, borne(v / lim, 0, 1.04)); c.beginPath(); c.moveTo(x, y); c.arc(x, y, r - 4, -2.2 - PI / 2, a - PI / 2); c.closePath(); c.fillStyle = 'rgba(90,110,130,.38)'; c.fill(); trait(c, x, y, x + sin(a) * (r + 5), y - cos(a) * (r + 5), n > 2 ? 4 : 5, k); cadre(c, x + r * 0.02, y - r * 0.62, r * 1.06, r * 0.5, 2, '#04060a', 1.8, '#c9d2da'); txt(c, s, x + r * 1.02, y - r * 0.355, r * 0.42, k, 'right', 700); }
        for (i = 0; i < n; i++) { var m = X.m[i], k = m.feu ? P.rouge : m.marche ? P.vert : P.ambre; jauge(x0 + i * w, 78, r, m.n1, 108, virgule(m.n1, 1), k); jauge(x0 + i * w, 78 + r * 2 + (n > 2 ? 44 : 14), r * 0.86, m.egt, 980, '' + rond(m.egt), m.egt > 880 ? P.rouge : m.egt > 820 ? P.ambre : P.vert); if (X.inv > 0.05) txt(c, 'INV', x0 + i * w, 78 + r * 0.55, 18, X.inv > 0.9 ? P.vert : P.ambre); if (m.feu) txt(c, 'FEU', x0 + i * w, 78 + r * 0.95, 20, P.rouge, 'center', 700); }
        var xl = n > 2 ? 484 : 376; txt(c, 'N1 %', xl, 60, 16, P.cyan); txt(c, 'EGT °C', xl, 78 + r * 2 + 6, 16, P.cyan);
        y = 300; trait(c, 12, y - 18, 524, y - 18, 1.5, P.trait);
        [['N2 %', function (m) { return virgule(m.n2, 1); }], ['DÉBIT kg/h', function (m) { return '' + rond(m.debit / 10) * 10; }], ['HUILE bar', function (m) { return virgule(m.huile, 1); }], ['VIBR.', function (m) { return virgule(m.vib, 1); }]].forEach(function (q, j) { txt(c, q[0], xl, y + j * 25, 15, P.cyan); for (i = 0; i < n; i++) txt(c, q[1](X.m[i]), x0 + i * w + 24, y + j * 25, n > 2 ? 17 : 19, P.vert, 'right'); });
        trait(c, 12, 392, 524, 392, 1.5, P.trait); trait(c, 312, 398, 312, 506, 1.5, P.trait);
        /* messages : alarmes rouges, alertes ambre ; sinon état ordinaire */
        var L = X.alertes, u = 412; if (L.length) for (i = 0; i < min(4, L.length); i++, u += 25) txt(c, L[i].texte, 14, u, 18, L[i].niveau === 'alarme' ? P.rouge : L[i].niveau === 'alerte' ? P.ambre : P.vert, 'left', 600);
        else { txt(c, X.sol ? 'PRÊT AU DÉPART' : 'SYSTÈMES NORMAUX', 14, u, 18, P.vert, 'left'); txt(c, 'CEINTURES', 14, u + 25, 18, P.vert, 'left'); if (X.aero > 0.03) txt(c, 'AÉROFREINS SORTIS', 14, u + 50, 18, P.ambre, 'left'); }
        /* volets, train, carburant */
        txt(c, 'VOLETS', 326, 411, 14, P.gris, 'left'); c.fillStyle = '#c9d2da'; poly(c, [326, 436, 362, 428, 398, 433, 398, 440, 330, 441], '#c9d2da'); c.save(); c.translate(402 + 8 * X.volets, 436); c.rotate(X.volets * 38 * RAD); poly(c, [0, -4, 34, 0, 0, 4], X.volets > 0.01 ? P.cyan : '#c9d2da'); c.restore(); txt(c, X.volets < 0.01 ? '0' : rond(X.volets * X.voletsMax) + '°', 470, 434, 22, X.volets < 0.01 ? P.blanc : P.cyan, 'center', 700);
        for (i = 0; i < 3; i++) { a = X.train > 0.98 ? P.vert : X.train < 0.02 ? P.trait : P.rouge; poly(c, [326 + i * 30, 456, 350 + i * 30, 456, 338 + i * 30, 474], X.train > 0.98 ? P.vert : null, 2, a); } txt(c, 'TRAIN', 430, 465, 14, P.gris, 'left');
        txt(c, 'CARBURANT', 326, 493, 14, P.gris, 'left'); txt(c, rond(X.carb / 20) * 20 + ' kg', 520, 493, 20, X.essence < 0.12 ? P.ambre : P.vert, 'right', 700);
      }
    },
    systemes: {
      l: 628, h: 512, fond: function (c) { fondNoir(628, 512)(c); txt(c, 'CARBURANT', 14, 20, 19, P.blanc, 'left', 700); trait(c, 14, 33, 128, 33, 2, P.blanc); txt(c, 'HYDRAULIQUE', 14, 300, 19, P.blanc, 'left', 700); trait(c, 14, 313, 150, 313, 2, P.blanc); txt(c, 'ÉLECTRICITÉ', 330, 300, 19, P.blanc, 'left', 700); trait(c, 330, 313, 458, 313, 2, P.blanc); trait(c, 310, 290, 310, 500, 1.5, P.trait); trait(c, 10, 282, 618, 282, 1.5, P.trait); },
      cle: function (X) { return rond(X.rg / 20) + '/' + rond(X.rc / 20) + '/' + rond(X.rd / 20) + '/' + X.cleSys; },
      dessin: function (c, X) {
        var i, n = X.nm, res = [[20, 170, X.rg, X.capG, 'GAUCHE'], [224, 180, X.rc, X.capC, 'CENTRE'], [438, 170, X.rd, X.capG, 'DROITE']];
        res.forEach(function (q, j) { cadre(c, q[0], 150, q[1], 84, 6, null, 2.4, '#c9d2da'); var f = borne(q[2] / max(1, q[3]), 0, 1); c.fillStyle = 'rgba(53,224,122,.20)'; c.fillRect(q[0] + 2, 150 + 82 * (1 - f), q[1] - 4, 82 * f); txt(c, rond(q[2] / 20) * 20 + '', q[0] + q[1] / 2, 188, 25, P.vert, 'center', 700); txt(c, q[4], q[0] + q[1] / 2, 216, 14, P.gris); var on = X.pompes[j]; [0, 1].forEach(function (k) { var x = q[0] + q[1] * (0.32 + 0.36 * k); cadre(c, x - 12, 126, 24, 24, 2, on ? 'rgba(53,224,122,.25)' : null, 2.2, on ? P.vert : P.ambre); if (on) trait(c, x, 146, x, 130, 2.4, P.vert); else trait(c, x - 8, 138, x + 8, 138, 2.4, P.ambre); trait(c, x, 126, x, 104, 2.2, on ? P.vert : P.trait); }); });
        trait(c, 74, 104, 554, 104, 2.4, P.vert); for (i = 0; i < n; i++) { var x = n > 2 ? 90 + i * 149 : 105 + i * 418, m = X.m[i]; trait(c, x, 104, x, 82, 2.4, m.robinet ? P.vert : P.ambre); c.beginPath(); c.arc(x, 72, 11, 0, 7); c.lineWidth = 2.4; c.strokeStyle = m.robinet ? P.vert : P.ambre; c.stroke(); if (m.robinet) trait(c, x, 82, x, 62, 2.4, P.vert); else trait(c, x - 10, 72, x + 10, 72, 2.4, P.ambre); txt(c, 'MOTEUR ' + (i + 1), x, 46, 15, m.marche ? P.blanc : P.ambre); }
        txt(c, 'TOTAL', 262, 262, 15, P.gris, 'right'); txt(c, rond(X.carb / 20) * 20 + ' kg', 274, 262, 22, P.vert, 'left', 700); txt(c, 'DÉBIT', 470, 262, 15, P.gris, 'right'); txt(c, rond(X.debit / 10) * 10 + ' kg/h', 482, 262, 19, P.vert, 'left');
        [['A', 0], ['B', 1], ['C', 2]].forEach(function (q) { var x = 60 + q[1] * 92, p = X.hyd[q[1]], k = p < 130 ? P.ambre : P.vert; cadre(c, x - 30, 330, 60, 30, 3, null, 2, k); txt(c, q[0], x, 346, 20, k, 'center', 700); trait(c, x, 360, x, 400, 3, k); poly(c, [x, 360, x - 7, 374, x + 7, 374], k); txt(c, '' + rond(p), x, 416, 22, k, 'center', 700); c.fillStyle = '#1b232d'; c.fillRect(x - 6, 436, 12, 50); c.fillStyle = k; c.fillRect(x - 6, 486 - 50 * X.hydQ[q[1]], 12, 50 * X.hydQ[q[1]]); }); txt(c, 'bar', 288, 416, 15, P.cyan);
        for (i = 0; i < n; i++) { var u = 372 + i * (n > 2 ? 62 : 90), g = X.gen[i]; cadre(c, u - 24, 332, 48, 38, 3, null, 2, g ? P.vert : P.ambre); txt(c, 'G' + (i + 1), u, 352, 18, g ? P.vert : P.ambre, 'center', 700); trait(c, u, 370, u, 396, 2.4, g ? P.vert : P.trait); } trait(c, 344, 396, 606, 396, 4, X.volts > 90 ? P.vert : P.ambre); txt(c, 'BARRE PRINCIPALE', 474, 412, 14, P.gris);
        txt(c, 'ALTERNATIF', 344, 444, 15, P.gris, 'left'); txt(c, rond(X.volts) + ' V', 606, 444, 20, X.volts > 90 ? P.vert : P.ambre, 'right', 700); txt(c, 'BATTERIE', 344, 470, 15, P.gris, 'left'); txt(c, virgule(X.bat, 1) + ' V', 606, 470, 20, P.vert, 'right', 700); txt(c, 'ALT. CABINE', 344, 496, 15, P.gris, 'left'); txt(c, rond(X.cab / 10) * 10 + ' ' + X.ua, 606, 496, 20, P.vert, 'right', 700);
      }
    },
    secours: {
      l: 256, h: 256, fond: fondNoir(256, 256), cle: function (X) { return rond(X.tang * 4) + '/' + rond(X.roul * 3) + '/' + rond(X.vi) + '/' + rond(X.alt / 2); },
      dessin: function (c, X) { c.save(); c.beginPath(); c.rect(0, 0, 256, 214); c.clip(); horizon(c, 128, 108, X.tang, X.roul, 4.6, 180, 0.75); c.restore(); ruban(c, 0, 0, 52, 214, X.vi, X.metrique ? 40 : 20, 1.2, 1); ruban(c, 202, 0, 54, 214, X.alt, X.metrique ? 100 : 200, X.metrique ? 0.5 : 0.25, -1, true); [['#000', 8], [P.jaune, 4]].forEach(function (k) { trait(c, 74, 108, 108, 108, k[1], k[0]); trait(c, 148, 108, 182, 108, k[1], k[0]); }); cadre(c, 0, 93, 56, 30, 2, '#000', 2, P.blanc); txt(c, '' + rond(X.vi), 50, 109, 22, P.blanc, 'right', 700); cadre(c, 194, 93, 62, 30, 2, '#000', 2, P.blanc); txt(c, '' + rond(X.alt / 5) * 5, 250, 109, 20, P.blanc, 'right', 700); c.fillStyle = '#04060a'; c.fillRect(0, 214, 256, 42); txt(c, trois(X.cap) + '°', 128, 236, 24, P.blanc, 'center', 700); txt(c, '1013 hPa', 250, 236, 15, P.cyan, 'right'); }
    },
    compas: { l: 216, h: 128, fond: function (c) { c.fillStyle = '#0a0b0c'; c.fillRect(0, 0, 216, 128); }, cle: function (X) { return '' + rond(X.cap * 1.5); }, dessin: function (c, X) { var i; for (i = Math.ceil((X.cap - 50) / 10) * 10; i <= X.cap + 50; i += 10) { var a = (i - X.cap) * 1.35 * RAD, x = 108 + sin(a) * 112, n = ((i % 360) + 360) % 360; trait(c, x, 82, x, n % 30 ? 104 : 116, n % 30 ? 3 : 5, '#d9d2bd'); if (n % 30 === 0) txt(c, rose(n), x, 48, 44 * (0.6 + 0.4 * cos(a)), '#d9d2bd', 'center', 700); } trait(c, 108, 0, 108, 128, 3, '#d8452c'); } },
    pa_vit: afficheur(176, 64, function (X) { return X.pa.vitesse === null ? '— — —' : '' + rond(X.pa.vitesse); }),
    pa_cap: afficheur(154, 64, function (X) { return X.pa.cap === null ? '— — —' : trois(X.pa.cap); }),
    pa_vz: afficheur(192, 64, function (X) { return X.pa.vz === null ? '— — —' : (X.pa.vz < 0 ? '−' : '+') + virgule(abs(X.pa.vz), 1); }),
    pa_alt: afficheur(208, 64, function (X) { return X.pa.altitude === null ? '— — — —' : '' + rond(X.pa.altitude); }),
    chrono: afficheur(208, 120, function (X) { var t = Math.floor(X.temps), m = Math.floor(t / 60), s = t % 60; return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }, 'VOL', '#dfe7ea'),
    cabine: afficheur(232, 104, function (X) { return '' + rond(X.cab / 10) * 10; }, 'ALT', '#58e08a'), elec: afficheur(280, 72, function (X) { return rond(X.volts) + ' V   ' + virgule(X.bat, 1) + ' V'; }, '', '#58e08a'),
    apu: afficheur(208, 76, function (X) { return rond(X.apuN) + ' %'; }, 'N', '#58e08a'), essence: afficheur(320, 88, function (X) { return rond(X.carb / 20) * 20 + ' kg'; }, 'TOTAL', '#58e08a'),
    transpondeur: afficheur(248, 80, function () { return '4 6 2 1'; }, '', '#ffb24d'),
    radioG: radio(0), radioD: radio(1), fmsG: page(0), fmsD: page(1),
    /* tablette : carte d’approche en couleurs de nuit, pour ne pas éblouir */
    tablette: {
      l: 440, h: 310, cle: function (X) { return (X.nav ? 'E' + X.nav.cleT : X.but || '') + X.cleIls; },
      fond: function (c, X) {
        if (X && X.nav) return; var i; c.fillStyle = '#10161c'; c.fillRect(0, 0, 440, 310); c.fillStyle = '#1b2a33'; poly(c, [0, 34, 440, 34, 440, 118, 372, 132, 300, 158, 250, 200, 176, 214, 112, 236, 60, 238, 0, 262], '#222a2c'); c.lineWidth = 1.6; c.strokeStyle = '#3f6f80'; c.beginPath(); [0, 262, 60, 238, 112, 236, 176, 214, 250, 200, 300, 158, 372, 132, 440, 118].forEach(function (v, k, t) { if (k % 2) c.lineTo(t[k - 1], v); }); c.stroke();
        for (i = 1; i < 6; i++) { trait(c, i * 74, 34, i * 74, 274, 0.6, '#26323a'); if (i < 4) trait(c, 0, 34 + i * 62, 440, 34 + i * 62, 0.6, '#26323a'); }
        c.strokeStyle = '#33403f'; c.lineWidth = 1; [[60, 92, 34], [128, 72, 22], [330, 78, 30], [212, 96, 18]].forEach(function (p) { c.beginPath(); c.arc(p[0], p[1], p[2], 0, 7); c.stroke(); c.beginPath(); c.arc(p[0] + 3, p[1] - 2, p[2] * 0.55, 0, 7); c.stroke(); });
        c.save(); c.translate(206, 196); c.rotate(-0.36); c.fillStyle = '#5a646c'; c.fillRect(-92, -3, 184, 3); [-80, -30, 26, 78].forEach(function (x) { c.fillRect(x, -12, 3, 26); }); c.fillStyle = '#e8edf0'; c.fillRect(-88, 9, 176, 6); c.fillRect(-92, -14, 170, 5); c.setLineDash([7, 5]); trait(c, 88, 12, 262, 12, 1.8, P.rose); c.setLineDash([]); poly(c, [96, 12, 200, 2, 200, 22], 'rgba(255,108,240,.16)'); c.restore();
        txt(c, '04 L', 104, 252, 11, '#cfd8dc', 'center', 600); txt(c, '22 R', 300, 142, 11, '#cfd8dc', 'center', 600); [['460', 60, 92], ['1 120', 128, 72], ['870', 330, 78]].forEach(function (p) { txt(c, p[0], p[1], p[2], 11, '#b9a56a', 'center', 500); });
        c.fillStyle = '#0a0f14'; c.fillRect(0, 0, 440, 34); c.fillRect(0, 274, 440, 36); trait(c, 0, 34, 440, 34, 1, '#33424c'); trait(c, 0, 274, 440, 274, 1, '#33424c'); txt(c, 'CARTE DU TERRAIN', 12, 18, 16, '#dfe7ea', 'left', 700);
        ['PLAN', 'CARTE', 'APPROCHE', 'NOTES'].forEach(function (t, k) { txt(c, t, 56 + k * 110, 293, 13, k === 1 ? P.cyan : '#8794a3', 'center', 600); }); trait(c, 138, 306, 194, 306, 2.5, P.cyan);
        cadre(c, 8, 44, 108, 58, 3, 'rgba(8,12,16,.82)', 1, '#33424c'); ['TOUR 118,705', 'SOL 121,705', 'APPR. 120,850'].forEach(function (t, k) { txt(c, t, 15, 57 + k * 16, 11.5, '#cfd8dc', 'left', 500); });
      },
      dessin: function (c, X) { if (X.nav) { carteTerrain(c, X); return; } c.fillStyle = '#0a0f14'; c.fillRect(220, 2, 218, 30); txt(c, X.but || 'NICE', 428, 18, 16, P.cyan, 'right', 700); cadre(c, 340, 216, 92, 48, 3, '#0a0f14', 1, '#33424c'); txt(c, X.ils ? virgule(X.ilsDist, 1) + ' ' + X.ud : '—', 386, 232, 16, P.rose, 'center', 700); txt(c, 'DU SEUIL', 386, 252, 11, '#8794a3', 'center', 500); }
    }
  };
  /* petit afficheur à segments : une valeur, un titre facultatif */
  function afficheur(l, h, f, titre, k) { return { l: l, h: h, fond: function (c) { c.fillStyle = '#060504'; c.fillRect(0, 0, l, h); if (titre) txt(c, titre, 8, h * 0.24, h * 0.24, P.gris, 'left', 500); }, cle: f, dessin: function (c, X) { var s = f(X), t = min(h * (titre ? 0.5 : 0.72), l * 1.75 / max(4, s.length)); txt(c, s, l - 10, titre ? h * 0.65 : h * 0.54, t, k || '#ffa53d', 'right', 700); } }; }
  function radio(i) { return { l: 408, h: 75, fond: function (c) { c.fillStyle = '#060504'; c.fillRect(0, 0, 408, 75); trait(c, 204, 8, 204, 67, 2, '#3a2c18'); }, cle: function (X) { return X.radio[i * 2] + X.radio[i * 2 + 1]; }, dessin: function (c, X) { txt(c, X.radio[i * 2], 192, 40, 46, '#ffa53d', 'right', 700); txt(c, X.radio[i * 2 + 1], 396, 40, 46, '#ffd9a0', 'right', 700); } }; }
  /* pages du calculateur de vol */
  function page(i) {
    return {
      l: 328, h: 280, fond: fondNoir(328, 280), cle: function (X) { return i ? rond(X.vsol / 5) + '/' + rond(X.carb / 50) + X.clePa : X.cleIls + rond(X.alt / 50) + (X.nav ? X.nav.cle + X.nav.cleT : X.but || ''); },
      dessin: function (c, X) {
        function l(k, a, b, d, e) { var y = 58 + k * 36; txt(c, a, 8, y - 14, 13, P.gris, 'left', 500); txt(c, b, 8, y + 4, 20, P.vert, 'left'); if (d) { txt(c, d, 320, y - 14, 13, P.gris, 'right', 500); txt(c, e, 320, y + 4, 20, P.cyan, 'right'); } }
        if (!i && X.nav) { pagePlan(c, X, l); txt(c, '‹ EFFACER', 8, 262, 16, P.ambre, 'left'); txt(c, 'INSÉRER ›', 320, 262, 16, P.ambre, 'right'); }
        else if (!i) { txt(c, 'PLAN DE VOL', 164, 16, 20, P.blanc, 'center', 700); l(0, 'DÉPART', X.depart || 'NICE', 'PISTE', '04 R'); l(1, 'POINT', 'CAP D’ANTIBES', X.uv + ' / ' + X.ua, rond(X.vit.vref * 1.5) + ' / ' + (X.metrique ? 1200 : 4000)); l(2, 'POINT', 'BAIE DES ANGES', X.uv + ' / ' + X.ua, rond(X.vit.vref * 1.25) + ' / ' + (X.metrique ? 600 : 2000)); l(3, 'ARRIVÉE', X.but || 'NICE', 'ILS', X.ils ? virgule(X.ilsDist, 1) + ' ' + X.ud : '109,95'); txt(c, '‹ EFFACER', 8, 262, 16, P.ambre, 'left'); txt(c, 'INSÉRER ›', 320, 262, 16, P.ambre, 'right'); }
        else { txt(c, 'PERFORMANCES', 164, 16, 20, P.blanc, 'center', 700); l(0, 'V1 / VR', rond(X.vit.vr * 0.97) + ' / ' + rond(X.vit.vr), 'VOLETS', '1'); l(1, 'VITESSE SOL', rond(X.vsol) + ' ' + X.uv, 'V. APPROCHE', '' + rond(X.vit.vref)); l(2, 'CARBURANT', rond(X.carb / 50) * 50 + ' kg', 'DÉBIT', rond(X.debit / 50) * 50 + ' kg/h'); l(3, 'POUSSÉE', 'DÉCOLLAGE', 'TEMP. EXT.', '+15 °C'); txt(c, '‹ PLAN', 8, 262, 16, P.ambre, 'left'); txt(c, 'APPROCHE ›', 320, 262, 16, P.ambre, 'right'); }
      }
    };
  }

  /* ============================================================ montage */

  /*
   * Côté des images selon la qualité, dans l’ordre de FICHIERS (couleur, matière, jour, nuit, étiquettes, reflets, grain ; 0 : pas chargée).
   * Au-delà, l’image à l’écran ne change plus : comparée point par point, de jour et de nuit, sur les quatre postes.
   */
  var COTES = { haute: [2048, 2048, 1024, 1024, 1024, 1024, 512], normale: [1536, 1024, 768, 768, 1024, 1024, 512], eco: [1024, 1024, 768, 768, 512, 1024, 0] };

  /* les fichiers, tels quels : 1,2 Mo compressés. Décodées toutes d’avance, les images pèseraient cinquante fois plus */
  function charger(o, base) {
    var don = o.donnees || {}, lire = o.lire || don.cockpit, dossier = o.racine || 'data/cockpits/', eco = o.qualite === 'eco';
    return Promise.all(FICHIERS.map(function (s, i) {
      var f = s.charAt(0) === 'g' ? s : base + s; if (i === 7 && eco) return null;
      if (lire) return lire(f, 'bin');
      return fetch(dossier + f).then(function (r) { if (!r.ok) throw new Error('cockpit : ' + f + ' (' + r.status + ')'); return r.arrayBuffer(); });
    }));
  }
  /* une image prête à envoyer, ramenée à l = cote points de large si elle est plus grande */
  function decoder(b, cote) {
    if (!(b instanceof ArrayBuffer)) return Promise.resolve(b);
    var l = tailleWebp(b), op = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }; b = new Blob([b], { type: 'image/webp' });
    if (l && cote && l[0] > cote) { op.resizeWidth = cote; op.resizeHeight = rond(l[1] * cote / l[0]); op.resizeQuality = 'high'; }
    return createImageBitmap(b, op).then(null, function () { return createImageBitmap(b); });
  }
  /* largeur et hauteur lues dans l’en-tête du fichier webp (formes simple, sans perte et étendue) */
  function tailleWebp(b) {
    var d = new DataView(b), k, g; if (b.byteLength < 30 || d.getUint32(0) !== 0x52494646) return null; g = d.getUint32(12);
    if (g === 0x56503820) return [d.getUint16(26, true) & 16383, d.getUint16(28, true) & 16383]; if (g === 0x5650384C) { k = d.getUint32(21, true); return [(k & 16383) + 1, (k >>> 14 & 16383) + 1]; }
    return g === 0x56503858 ? [(d.getUint32(24, true) & 0xffffff) + 1, (d.getUint32(26, true) >>> 8) + 1] : null;
  }

  /* une image après l’autre, un souffle entre deux : pas d’à-coup, et jamais plus d’une image décodée à la fois */
  function creer(id, o) {
    var a = AVIONS[id] || [id, o.moteurs || 2];
    return charger(o, a[0]).then(function (f) {
      var c = monter(f[0], id, o.moteurs || a[1], o); f[0] = null;
      return c.installer(f).then(function () { return c; }, function (x) { c.detruire(); throw x; });
    });
  }
  function souffle() { return new Promise(function (ok) { setTimeout(ok, 12); }); }

  /* demi-flottant → nombre (table du ciel) */
  function deDemi(h) { var e = (h >> 10) & 31, m = h & 1023; return (h & 32768 ? -1 : 1) * (e === 0 ? m * 5.960464477539063e-8 : e === 31 ? 0 : Math.pow(2, e - 25) * (1024 + m)); }

  function monter(bin, id, moteurs, o) {
    var THREE = o.THREE || racine.THREE, monde = o.monde || null, q = o.qualite || 'normale', eco = q === 'eco', haute = q === 'haute';
    var paq = bin instanceof ArrayBuffer ? O.lirePaquet(bin) : bin, meta = paq.meta, D = deployer(paq, moteurs), V = preparerVitres(meta.vitres), np = meta.pieces.length, jeter = [], i, j, k;
    var c = { meta: meta, id: id, poste: meta.nom, moteurs: moteurs, oeil: meta.oeil || { x: -0.53, y: 0, z: 0, fov: 47, tangage: -8.5 } };
    var fiche = GG.sim.vol && GG.sim.vol.AVIONS && GG.sim.vol.AVIONS[id] || { vitesses: {} };
    function jette(x) { jeter.push(x); return x; }
    var propre = GG.sim.postes && GG.sim.postes[meta.nom] || null;      // ce qu’un poste a de particulier (écrans, valeurs, pièces, voyants) : voir cockpit-amphibie.js
    /* sa couleur, la plus grande de ses images, se range comme les photos du sol quand le monde sait le faire (m.enDeux, monde.js) : 4,5 Mo au lieu de 12, et la même clarté en chaque point */
    var deux = monde && monde.enDeux || null, posteF = !deux ? POSTE_F : POSTE_F.replace('uniform sampler2D tCouleur,', deux.lire + '\nuniform sampler2D tTeinte, tCouleur,').replace('texture( tCouleur, vUv.xy ).rgb', 'photo( texture( tCouleur, vUv.xy ).r, texture( tTeinte, vUv.xy ).rg )');

    /* ---------- textures ---------- */
    var octets = 0, jete = false, cotes = COTES[q] || COTES.normale;
    function image(srgb, mip, aniso, rouge) {
      var t = jette(new THREE.Texture(null)); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; if (rouge) { t.format = THREE.RedFormat; t.unpackAlignment = 1; }
      t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso || 1; return t;
    }
    /* l’image arrive : envoyée à la carte graphique, sa version décodée ne sert plus */
    function remplir(t, im) {
      t.image = im; t.needsUpdate = true; octets += im.width * im.height * (t.format === THREE.RedFormat ? 1 : 4) * (t.generateMipmaps || t === tMat ? 1.333 : 1);
      t.onUpdate = function () { t.onUpdate = null; if (im.close) im.close(); };
    }
    var tCoul = image(true, true, eco ? 2 : 4), tMat = image(false, eco, 1), tJour = image(false, false), tNuit = image(false, false), tTexte = image(false, true, eco ? 2 : 8, true), tRefl = image(false, true, 1), tGrain = eco ? null : image(false, true, 4), images = [tCoul, tMat, tJour, tNuit, tTexte, tRefl, tGrain], coteMat = 0;
    /* pièces : quatre points de texture chacune (matrice 3 × 4, puis lueur) */
    var dp = new Float32Array(max(1, np) * 16), tPieces = jette(new THREE.DataTexture(dp, 4, max(1, np), THREE.RGBAFormat, THREE.FloatType)); tPieces.minFilter = tPieces.magFilter = THREE.NearestFilter; tPieces.generateMipmaps = false;

    /* ---------- lumière ---------- */
    var plans = new Float32Array(96), faces = new Float32Array(24), mV = [], vF = [], UM = monde && monde.uniformes || {};
    for (i = 0; i < 6; i++) { mV.push(new THREE.Matrix4()); vF.push(new THREE.Vector4()); }
    var lutSecours = null;
    if (!UM.mCielLut) { var ds = new Float32Array(64 * 64 * 4); for (i = 0; i < 64; i++) for (j = 0; j < 64; j++) { k = (i * 64 + j) * 4; var h0 = lisse(12, 40, i); ds[k] = mel(0.42, 0.16, h0); ds[k + 1] = mel(0.52, 0.30, h0); ds[k + 2] = mel(0.62, 0.62, h0); ds[k + 3] = 1; } lutSecours = jette(new THREE.DataTexture(ds, 64, 64, THREE.RGBAFormat, THREE.FloatType)); lutSecours.needsUpdate = true; }
    var U = {
      tPieces: { value: tPieces }, uOeil: { value: new THREE.Vector3() }, uS: { value: new THREE.Vector3(0, 1, 0) }, uSC: { value: new THREE.Vector3() }, uRebond: { value: new THREE.Vector3() }, uAlarme: { value: new THREE.Vector3() }, uNb: { value: 0 }, uV: { value: mV }, uF: { value: vF },
      uJour: { value: new THREE.Matrix3() }, uNuit: { value: new THREE.Matrix3() }, tReflets: { value: tRefl }, uSonde: { value: new THREE.Vector3(meta.sonde[0], meta.sonde[1], meta.sonde[2]) }, uBrille: { value: 1 }, uFenetre: { value: 0.25 },
      tOmbre: { value: null }, uOmbre: { value: new THREE.Matrix4() }, uPasO: { value: 1 / 1024 }, tCouleur: { value: tCoul }, tMatiere: { value: tMat }, tJour: { value: tJour }, tNuit: { value: tNuit }, uLampes: { value: new THREE.Vector3() }, uRelief: { value: 1.5 },
      tTexte: { value: tTexte }, tGrain: { value: tGrain }, uRetro: { value: new THREE.Vector3() }, tVif: { value: null }, tLent: { value: null }, uDalle: { value: 1 }, uMonde: { value: new THREE.Matrix3() }, uBalai: { value: new THREE.Vector4(0, 0, 0, 0) }, uBalai2: { value: new THREE.Vector4(0, 0, 0, 0) }, uSel: { value: nb(meta.sel, 0) }, uEmbrun: { value: 0 }, uVent: { value: 0 }, uVif: { value: 0.8 }, uVoile: { value: 1 }, uDehors: { value: 1 }, uBulle: { value: 0 },
      mCielLut: UM.mCielLut || { value: lutSecours }, mAzSoleil: UM.mAzSoleil || { value: new THREE.Vector2(0, 1) }, uPluie: UM.uPluie || { value: 0 }, uTemps: UM.uTemps || { value: 0 }
    };
    if (deux) U.tTeinte = { get value() { return U.tCouleur.value.teinte || null; } };
    var defs = {}; if (!eco) { defs.OMBRE = 1; defs.RELIEF = 1; }
    /* boîte des reflets : [demi-largeur, haut, bas, avant, arrière] du poste, celle du poste de ligne si rien n’est dit */
    function matiere(v, f, plus) { var bo = meta.boite, m; if (bo) f = f.replace('vec3( 1.10, 0.62, 1.15 )', 'vec3( ' + bo[0].toFixed(3) + ', ' + bo[1].toFixed(3) + ', ' + bo[4].toFixed(3) + ' )').replace('vec3( -1.10, -1.15, -1.15 )', 'vec3( ' + (-bo[0]).toFixed(3) + ', ' + bo[2].toFixed(3) + ', ' + (-bo[3]).toFixed(3) + ' )'); m = { uniforms: U, vertexShader: v, fragmentShader: f, defines: defs }; for (var n in plus) m[n] = plus[n]; m = jette(new THREE.ShaderMaterial(m)); return m; }
    function attribut(g, n, t, l, norme, entier) { var b = new THREE.BufferAttribute(t, l, !!norme); if (entier) b.gpuType = THREE.IntType; g.setAttribute(n, b); }
    function objet(g, m, ordre) { var x = new THREE.Mesh(g, m); x.frustumCulled = false; x.castShadow = x.receiveShadow = false; x.renderOrder = ordre || 0; x.matrixAutoUpdate = false; grp.add(x); return x; }
    var grp = c.groupe = new THREE.Group(); grp.name = 'cockpit';

    /* ---------- maillages ---------- */
    var g1 = jette(new THREE.BufferGeometry()); attribut(g1, 'position', D.pos, 3); attribut(g1, 'aNor', D.nor, 4, true); attribut(g1, 'aUv', D.uv, 4, true); attribut(g1, 'aJour', D.jour, 4, true); attribut(g1, 'aNuit', D.nuit, 4, true); attribut(g1, 'aPiece', D.piece, 2, false, true); g1.setIndex(new THREE.BufferAttribute(D.index, 1));
    var dp2 = {}; for (k in defs) dp2[k] = defs[k]; if (o.vehicule === 'voiture' && !eco && UM.mCielLut) { dp2.CIEL_VRAI = 1; U.uSolV = UM.uSolE || { value: new THREE.Vector3(0.2, 0.2, 0.2) }; }
    var poste = objet(g1, matiere(POSTE_V, posteF, { side: THREE.FrontSide, defines: dp2 }), 0);
    var E = D.etiquettes, g2 = jette(new THREE.BufferGeometry()); attribut(g2, 'position', E.pos, 3); attribut(g2, 'aNor', E.nor, 4, true); attribut(g2, 'aUv', E.uv, 2, true); attribut(g2, 'aCoul', E.coul, 4, true); attribut(g2, 'aJour', E.jour, 4, true); attribut(g2, 'aNuit', E.nuit, 4, true); attribut(g2, 'aPiece', E.piece, 2, false, true); g2.setIndex(new THREE.BufferAttribute(E.index, 1));
    objet(g2, matiere(TEXTE_V, TEXTE_F, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 2);
    [E, D].forEach(function (x) { x.pos = x.nor = x.uv = x.jour = x.nuit = x.index = null; });

    /* écrans : deux toiles, l’une vive (vol), l’autre lente (moteurs, systèmes, radios) */
    var VIVE = { pfd: [0, 0, 640, 512], nd: [640, 0, 640, 512], secours: [1280, 0, 256, 256], compas: [1280, 256, 216, 128], pa_vit: [1280, 384, 176, 64], pa_cap: [1280, 448, 154, 64] };
    var LENTE = { moteurs: [0, 0, 536, 512], systemes: [536, 0, 628, 512], fmsG: [0, 512, 328, 280], fmsD: [328, 512, 328, 280], tablette: [656, 512, 440, 310], radioG: [0, 792, 408, 75], radioD: [0, 867, 408, 75], pa_vz: [408, 822, 192, 64], pa_alt: [600, 822, 208, 64], chrono: [408, 886, 208, 120], cabine: [616, 886, 232, 104], elec: [848, 822, 280, 72], apu: [848, 894, 208, 76], essence: [0, 942, 320, 80], transpondeur: [1164, 0, 248, 80] };
    /* un poste peut décrire ses propres toiles (meta.toiles) ; ses cadrans ronds viennent alors de GG.sim.modeles.INSTRUMENTS ou de l’option ecrans */
    var DES = {}, ins = GG.sim.modeles && GG.sim.modeles.INSTRUMENTS; for (k in ECRANS) DES[k] = ECRANS[k];
    if (ins && ins.CADRANS) for (k in ins.CADRANS) DES['cadran_' + k] = { l: 256, h: 256, centre: true, fond: ins.CADRANS[k].fond, cle: ins.CADRANS[k].cle, dessin: ins.CADRANS[k].dessin };
    for (k in (GG.sim.cadrans || {})) if (meta.toiles) DES[k] = GG.sim.cadrans[k];      // cockpit-cadrans.js : instruments à aiguilles des avions légers
    if (propre) for (k in propre.ecrans) DES[k] = propre.ecrans[k];
    for (k in (o.ecrans || {})) DES[k] = o.ecrans[k];
    var TO = meta.toiles || { vive: { l: 1536, h: 512, zones: VIVE }, lente: { l: 1412, h: 1024, zones: LENTE } }, ech = eco ? 0.62 : 1, tuiles = [];
    function toile(l, h) { var t = document.createElement('canvas'); t.width = l; t.height = h; t.ctx = t.getContext('2d', { alpha: false }); return t; }
    /*
     * L’image vive est une toile entière, renvoyée d’un bloc : ses grands écrans bougent ensemble. Sur l’image lente, un seul petit écran change
     * à la fois : chacun a sa toile, et seule sa zone part vers la carte graphique (3 à 40 fois moins d’octets que l’image entière).
     */
    function plan(P0, vive) {
      var L = P0.l, H = P0.h, l = rond(L * ech), h = rond(H * ech), T = vive ? toile(l, h) : null, t = jette(vive ? new THREE.CanvasTexture(T) : new THREE.DataTexture(new Uint8Array(l * h * 4), l, h)), n, z, x0, y0;
      t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.generateMipmaps = !eco; t.magFilter = THREE.LinearFilter; t.minFilter = eco ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter; t.anisotropy = eco ? 1 : 4; t.needsUpdate = true;
      if (vive) { T.ctx.fillStyle = '#000'; T.ctx.fillRect(0, 0, l, h); jeter.push({ dispose: function () { T.width = T.height = 1; } }); } else t.onUpdate = function () { t.onUpdate = null; t.image.data = null; };
      for (n in P0.zones) if (DES[n]) { z = P0.zones[n]; x0 = rond(z[0] * ech); y0 = rond(z[1] * ech); tuiles.push({ nom: n, d: DES[n], z: z, T: T || petite(rond((z[0] + z[2]) * ech) - x0, rond((z[1] + z[3]) * ech) - y0), t: t, L: L, H: H, cle: null, vive: vive, ou: vive ? null : new THREE.Vector2(x0, y0), src: null, envoi: false }); }
      return t;
    }
    function petite(l, h) { var T = toile(l, h); jeter.push({ dispose: function () { T.width = T.height = 1; } }); return T; }
    U.tVif.value = plan(TO.vive, true); U.tLent.value = plan(TO.lente, false);
    tuiles.forEach(function (t) { if (!t.vive) t.src = new THREE.Texture(t.T); });      // jamais envoyée elle-même : elle tient la toile pour copyTextureToTexture
    var aEnvoyer = 0;
    function envoyer(r) {      // les petites toiles repeintes, juste avant l’image
      for (var i = 0, t; i < tuiles.length && aEnvoyer > 0; i++) { t = tuiles[i]; if (!t.envoi) continue; t.envoi = false; aEnvoyer--; t.t.generateMipmaps = !eco && !aEnvoyer; r.copyTextureToTexture(t.ou, t.src, t.t); }
      U.tLent.value.generateMipmaps = !eco;
    }
    var ge = jette(new THREE.BufferGeometry()), ep = [], en = [], eu = [], ei = [], ej = [], eN = [];
    meta.ecrans.forEach(function (e) {
      var t = null, m = e.m, b, b0 = ep.length / 3, N = e.rond ? 28 : 4, x, y; tuiles.forEach(function (x) { if (x.nom === e.nom) t = x; });
      for (b = 0; b < N; b++) {
        if (e.rond) { x = 0.5 * cos(b / N * 2 * PI); y = 0.5 * sin(b / N * 2 * PI); } else { x = b === 1 || b === 2 ? 0.5 : -0.5; y = b > 1 ? 0.5 : -0.5; }
        ep.push(m[0] * x * e.l + m[1] * y * e.h + m[3], m[4] * x * e.l + m[5] * y * e.h + m[7], m[8] * x * e.l + m[9] * y * e.h + m[11]); en.push(m[2], m[6], m[10]); for (k = 0; k < 3; k++) { ej.push(e.jour ? mel(e.jour[k + 3], e.jour[k], y + 0.5) : 0); eN.push(e.nuit ? mel(e.nuit[k + 3], e.nuit[k], y + 0.5) : 0); }
        if (t) eu.push((t.z[0] + 1 + (x + 0.5) * (t.z[2] - 2)) / t.L, (t.z[1] + 1 + (0.5 - y) * (t.z[3] - 2)) / t.H, (t.vive ? 0 : 1) + (e.passif ? 2 : 0)); else eu.push(0, 0, 0);
        if (b > 1) ei.push(b0, b0 + b - 1, b0 + b);
      }
    });
    ep = new Float32Array(ep); en = new Float32Array(en); eu = new Float32Array(eu); ei = new Uint16Array(ei);
    attribut(ge, 'position', ep, 3); attribut(ge, 'aNor', en, 3); attribut(ge, 'aUv', eu, 3); attribut(ge, 'aJour', new Float32Array(ej), 3); attribut(ge, 'aNuit', new Float32Array(eN), 3); ge.setIndex(new THREE.BufferAttribute(ei, 1)); objet(ge, matiere(ECRAN_V, ECRAN_F, {}), 1);

    /* vitres : un peu plus grandes que le jour des cadres, repère local en mètres pour la pluie et la poussière */
    var gv = jette(new THREE.BufferGeometry()), vp = [], vn = [], vu = [], vi = [];
    V.forEach(function (v, n) {
      if (meta.verre && meta.verre.pare && (v.groupe === 'F' || meta.verre.ouvert)) return;      // pare-brise courbe à part ; ouvert : capote baissée, rien d’autre à dessiner
      var x = [v.p[3] - v.p[0], v.p[4] - v.p[1], v.p[5] - v.p[2]], l, y, b = vp.length / 3; if (abs(x[1]) > abs(x[0]) + abs(x[2])) x = [v.p[6] - v.p[3], v.p[7] - v.p[4], v.p[8] - v.p[5]]; l = Math.sqrt(x[0] * x[0] + x[1] * x[1] + x[2] * x[2]); x = [x[0] / l, x[1] / l, x[2] / l];
      if (x[0] + (v.groupe === 'F' ? 0 : -x[2]) < 0) x = [-x[0], -x[1], -x[2]]; y = [v.n[1] * x[2] - v.n[2] * x[1], v.n[2] * x[0] - v.n[0] * x[2], v.n[0] * x[1] - v.n[1] * x[0]]; if (y[1] < 0) y = [-y[0], -y[1], -y[2]];
      if (v.groupe === 'F') {      /* pare-brise : x vers l’extérieur des deux côtés ; pivot et course de l’essuie-glace dans ce repère */
        if ((v.c[0] < 0) !== (x[0] < 0)) x = [-x[0], -x[1], -x[2]];
        meta.pieces.forEach(function (q) { if (q.nom === 'essuieG' && v.c[0] < 0) U.uBalai.value.set((q.pivot[0] - v.c[0]) * x[0] + (q.pivot[1] - v.c[1]) * x[1] + (q.pivot[2] - v.c[2]) * x[2], (q.pivot[0] - v.c[0]) * y[0] + (q.pivot[1] - v.c[1]) * y[1] + (q.pivot[2] - v.c[2]) * y[2], abs(q.a - q.de) * RAD, 0); });
      }
      for (var e = 0; e < v.N; e++) { var p = [0, 1, 2].map(function (z) { return v.c[z] + (v.p[e * 3 + z] - v.c[z]) * 1.03 + v.n[z] * 0.004; }); vp.push(p[0], p[1], p[2]); vn.push(v.n[0], v.n[1], v.n[2]); vu.push((p[0] - v.c[0]) * x[0] + (p[1] - v.c[1]) * x[1] + (p[2] - v.c[2]) * x[2], (p[0] - v.c[0]) * y[0] + (p[1] - v.c[1]) * y[1] + (p[2] - v.c[2]) * y[2], v.groupe === 'F' ? 1 : 0, n); if (e > 1) vi.push(b, b + e - 1, b + e); }
    });
    if (meta.verre && meta.verre.pare) {      /* pare-brise de voiture : une grille courbe à la place du quadrilatère ; mètres à plat (x à droite, y le long du verre) pour la pluie et les balais */
      var pv = meta.verre, pR = pv.rangs, pC = pv.cols, pp = pv.p, b0 = vp.length / 3, yy = [0], w0, w1, w2, w3, ax, ay, az, bx, by, bz, wx, wy, wz, wl;
      for (i = 1; i < pR; i++) { w0 = ((i - 1) * pC + (pC >> 1)) * 3; w1 = (i * pC + (pC >> 1)) * 3; yy.push(yy[i - 1] + Math.sqrt(Math.pow(pp[w1] - pp[w0], 2) + Math.pow(pp[w1 + 1] - pp[w0 + 1], 2) + Math.pow(pp[w1 + 2] - pp[w0 + 2], 2))); }
      for (i = 0; i < pR; i++) for (k = 0; k < pC; k++) {
        w0 = (i * pC + max(k - 1, 0)) * 3; w1 = (i * pC + min(k + 1, pC - 1)) * 3; w2 = (max(i - 1, 0) * pC + k) * 3; w3 = (min(i + 1, pR - 1) * pC + k) * 3; ax = pp[w1] - pp[w0]; ay = pp[w1 + 1] - pp[w0 + 1]; az = pp[w1 + 2] - pp[w0 + 2]; bx = pp[w3] - pp[w2]; by = pp[w3 + 1] - pp[w2 + 1]; bz = pp[w3 + 2] - pp[w2 + 2];
        wx = by * az - bz * ay; wy = bz * ax - bx * az; wz = bx * ay - by * ax; wl = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1; w0 = (i * pC + k) * 3; vp.push(pp[w0], pp[w0 + 1], pp[w0 + 2]); vn.push(wx / wl, wy / wl, wz / wl); vu.push(pp[w0], yy[i], 1, 0);
        if (i && k) { w0 = b0 + i * pC + k; vi.push(w0, w0 - 1, w0 - pC, w0 - 1, w0 - pC - 1, w0 - pC); }
      }
      if (pv.balais) { U.uBalai.value.set(pv.balais[0][0], pv.balais[0][1], pv.course || 1.45, 0); U.uBalai2.value.set(pv.balais[1][0], pv.balais[1][1], pv.portee || 0.56, 0); }
    } else if (meta.verre) {      /* verrière bulle : une grille courbe (rangs × cols) remplace les quadrilatères, qui ne servent plus qu’à la lumière */
      var B = meta.verre, R0 = B.rangs, C0 = B.cols, q0, q1, q2, q3, dx, dy, dz, ex, ey, ez, nx, ny, nz, nl; vp = B.p; vn = []; vu = []; vi = [];
      for (i = 0; i < R0; i++) for (k = 0; k < C0; k++) {
        q0 = (i * C0 + max(k - 1, 0)) * 3; q1 = (i * C0 + min(k + 1, C0 - 1)) * 3; q2 = (max(i - 1, 0) * C0 + k) * 3; q3 = (min(i + 1, R0 - 1) * C0 + k) * 3; dx = vp[q1] - vp[q0]; dy = vp[q1 + 1] - vp[q0 + 1]; dz = vp[q1 + 2] - vp[q0 + 2]; ex = vp[q3] - vp[q2]; ey = vp[q3 + 1] - vp[q2 + 1]; ez = vp[q3 + 2] - vp[q2 + 2];
        nx = ey * dz - ez * dy; ny = ez * dx - ex * dz; nz = ex * dy - ey * dx; nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; vn.push(nx / nl, ny / nl, nz / nl); vu.push((k / (C0 - 1) - 0.5) * 1.3, vp[(i * C0 + k) * 3 + 2], 0, 2);
        if (i && k) { q0 = i * C0 + k; vi.push(q0, q0 - 1, q0 - C0, q0 - 1, q0 - C0 - 1, q0 - C0); }
      }
      U.uBulle.value = 1;
    }
    attribut(gv, 'position', new Float32Array(vp), 3); attribut(gv, 'aNor', new Float32Array(vn), 3); attribut(gv, 'aUv', new Float32Array(vu), 4); gv.setIndex(vi);
    var vitre = objet(gv, matiere(VITRE_V, VITRE_F, { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }), 3);

    /* ---------- ombre du soleil dans le poste, relief : rendus à part, juste avant l’image ---------- */
    var so = null, co = null, cible = null, nO = haute && o.vehicule !== 'voiture' ? 1536 : 1024, ombreSale = true, reliefFait = eco, Rz = 1.32, CO = [0, -0.18, -0.30];
    if (!eco) {
      so = new THREE.Scene(); so.matrixWorldAutoUpdate = false; co = new THREE.OrthographicCamera(-Rz, Rz, Rz, -Rz, 0.1, 5); co.matrixAutoUpdate = false;
      cible = jette(new THREE.WebGLRenderTarget(nO, nO, { format: THREE.RedFormat, depthBuffer: true, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }));
      cible.depthTexture = new THREE.DepthTexture(nO, nO, THREE.UnsignedShortType); cible.depthTexture.compareFunction = THREE.LessEqualCompare; cible.depthTexture.minFilter = cible.depthTexture.magFilter = THREE.LinearFilter;
      U.tOmbre.value = cible.depthTexture; U.uPasO.value = 1 / nO;
      var mo = jette(new THREE.ShaderMaterial({ uniforms: { tPieces: U.tPieces }, vertexShader: OMBRE_V, fragmentShader: 'void main() { gl_FragColor = vec4( 1.0 ); }', side: THREE.DoubleSide, colorWrite: false, toneMapped: false })), xo = new THREE.Mesh(g1, mo); xo.frustumCulled = false; xo.matrixAutoUpdate = false; so.add(xo);
    }
    function relief(r) {      // hauteur de la matière → pentes, une fois pour toutes
      var l = coteMat, h = coteMat, s = new THREE.Scene(), g = new THREE.PlaneGeometry(2, 2), ca = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), rt = jette(new THREE.WebGLRenderTarget(l, h, { depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 2 }));
      var m = new THREE.ShaderMaterial({ uniforms: { t: { value: tMat } }, vertexShader: 'out vec2 vU; void main() { vU = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: RELIEF_F, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending }), x = new THREE.Mesh(g, m); x.frustumCulled = false; s.add(x);
      r.setRenderTarget(rt); r.render(s, ca); U.tMatiere.value = rt.texture; g.dispose(); m.dispose(); tMat.dispose(); reliefFait = true;
    }
    /* La carte d’ombre part vide, donc « tout au soleil » : sous un ciel sans soleil elle n’est jamais dessinée, et une carte absente éteindrait le tableau de bord. */
    function ombreVide(r) { r.setRenderTarget(cible); r.state.buffers.depth.setMask(true); r.clear(true, true, false); ombrePrete = true; }
    function ombre(r) {
      var S = U.uS.value; sOmbre.copy(S); ombreSale = false; v1.set(CO[0] + S.x * 2.5, CO[1] + S.y * 2.5, CO[2] + S.z * 2.5); co.position.copy(v1); co.up.set(abs(S.y) > 0.95 ? 1 : 0, abs(S.y) > 0.95 ? 0 : 1, 0); co.lookAt(CO[0], CO[1], CO[2]); co.updateMatrix(); co.matrixWorld.copy(co.matrix); co.matrixWorldInverse.copy(co.matrixWorld).invert();
      U.uOmbre.value.multiplyMatrices(co.projectionMatrix, co.matrixWorldInverse); r.setRenderTarget(cible); r.state.buffers.depth.setMask(true); r.render(so, co); ombrePrete = true;
    }
    /* un rendu à part, sans rien changer aux réglages du moteur de rendu */
    function aPart(r, f) {
      occupe = true; var rt = r.getRenderTarget(), auto = r.autoClear, omb = r.shadowMap.autoUpdate, xr = r.xr.enabled; r.xr.enabled = false; r.shadowMap.autoUpdate = false; r.autoClear = true;
      f(r); r.setRenderTarget(rt); r.autoClear = auto; r.shadowMap.autoUpdate = omb; r.xr.enabled = xr; occupe = false;
    }
    if (eco) { /* sans relief : la matière brute sert telle quelle, on remet ses canaux dans l’ordre attendu */ poste.material.fragmentShader = posteF.replace('vec4 ma = texture( tMatiere, vUv.xy );', 'vec4 mb = texture( tMatiere, vUv.xy ), ma = vec4( 0.5, 0.5, mb.r, mb.b );'); }
    var occupe = false, ombrePrete = eco, inverse = new THREE.Matrix4(), v1 = new THREE.Vector3(), sOmbre = new THREE.Vector3(9, 9, 9), mBiais = new THREE.Matrix4();
    function avant(r, scene, camera) {
      if (occupe) return;
      inverse.copy(grp.matrixWorld).invert(); U.uOeil.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
      if (aEnvoyer) envoyer(r);
      if (eco) return;
      var faire = U.uNb.value > 0 && (ombreSale || U.uS.value.distanceToSquared(sOmbre) > 1.2e-6); if (!faire && reliefFait && ombrePrete) return;
      if (!reliefFait && coteMat) aPart(r, relief);
      if (faire) aPart(r, ombre); else if (!ombrePrete) aPart(r, ombreVide);
      if (camera.viewport !== undefined) r.state.viewport(camera.viewport);
    }
    poste.onBeforeRender = avant;

    /* ---------- pièces mobiles ---------- */
    var pieces = meta.pieces, etatP = new Float32Array(np), but = new Float32Array(np), appui = new Float32Array(np), lum = new Float32Array(np), lumV = new Float32Array(np), M = new Float32Array(np * 12), parCle = {}, locales = {}, piecesSales = true, regle = [];
    for (i = 0; i < np; i++) { var pi = pieces[i]; etatP[i] = but[i] = nb(pi.pos, 0); lum[i] = 0; lumV[i] = -1; dp[i * 16 + 15] = pi.genre === 'voyant' ? 1 : 0; if (pi.cle) (parCle[pi.cle] = parCle[pi.cle] || []).push(i); }
    function matrice(i) {
      var p = pieces[i], k = i * 12, b = i * 16, a, x = p.axe, v = etatP[i], w = p.genre === 'voyant' ? 0 : mel(p.de, p.a, v), t; if (p.pousse === undefined) p.pousse = 0;
      if (p.genre === 'rot') {
        a = w * RAD; var s = sin(a), q = cos(a), u = 1 - q, X = x[0], Y = x[1], Z = x[2], e = p.pivot;
        M[k] = q + X * X * u; M[k + 1] = X * Y * u - Z * s; M[k + 2] = X * Z * u + Y * s; M[k + 4] = Y * X * u + Z * s; M[k + 5] = q + Y * Y * u; M[k + 6] = Y * Z * u - X * s; M[k + 8] = Z * X * u - Y * s; M[k + 9] = Z * Y * u + X * s; M[k + 10] = q + Z * Z * u;
        for (t = 0; t < 3; t++) M[k + t * 4 + 3] = e[t] - (M[k + t * 4] * e[0] + M[k + t * 4 + 1] * e[1] + M[k + t * 4 + 2] * e[2]);
      } else { for (t = 0; t < 12; t++) M[k + t] = t % 5 ? 0 : 1; if (p.genre === 'trans') { w += appui[i] * p.a; for (t = 0; t < 3; t++) M[k + t * 4 + 3] = x[t] * w; } }
      if (p.parent !== undefined && p.parent >= 0) { var P0 = p.parent * 12, r, m0 = M[k], n; for (n = 0; n < 4; n++) { var c0 = M[k + n], c1 = M[k + 4 + n], c2 = M[k + 8 + n]; for (r = 0; r < 3; r++) dp[b + r * 4 + n] = M[P0 + r * 4] * c0 + M[P0 + r * 4 + 1] * c1 + M[P0 + r * 4 + 2] * c2 + (n === 3 ? M[P0 + r * 4 + 3] : 0); } for (t = 0; t < 12; t++) M[k + t] = dp[b + t]; }
      else for (t = 0; t < 12; t++) dp[b + t] = M[k + t];
    }
    for (i = 0; i < np; i++) matrice(i); tPieces.needsUpdate = true;
    var enfants = []; for (i = 0; i < np; i++) { enfants.push([]); if (pieces[i].parent >= 0) enfants[pieces[i].parent].push(i); }

    /* ---------- valeurs du moment ---------- */
    var X = c.X = { vit: {}, m: [], nm: moteurs, alertes: [], pompes: [true, true, true], hyd: [207, 207, 207], hydQ: [0.9, 0.9, 0.9], gen: [], radio: ['118,70', '121,70', '120,85', '129,35'], pa: { engage: false, fdOn: false, fdT: 0, fdR: 0, vitesse: null, cap: null, vz: null, altitude: null, lateral: '', vertical: '', manette: '' }, portee: 18520, kd: 1852, temps: 0, bille: 0, taux: 0, capAvant: null, gMax: 1, gMin: 1, ventDe: 230, ventF: 10, carte: null, but: null, nord: 0, nav: null, ilsNom: '', ilsFreq: '', ilsPlan: false, sansIls: !meta.ecrans.some(function (e) { return e.nom === 'cadran_ils' || e.nom === 'nd'; }), loupe: meta.nom === 'amphibie' ? 1.1 : 1, cleAl: '', cleSys: '', cleIls: '', clePa: '' };
    for (i = 0; i < moteurs; i++) { X.m.push({ n1: 0, n2: 0, egt: 15, debit: 0, huile: 0, vib: 0, feu: false, marche: true, robinet: true }); X.gen.push(true); }
    var ve = fiche.vitesses || {}, cm = fiche.carburant && fiche.carburant.max || 15000, metrique = null, AUCUNE = [];
    function unites(met) {
      if (metrique === met) return; metrique = X.metrique = met; var kv = met ? 3.6 : 1.943844, v = X.vit; v.vs0 = nb(ve.vs0, 56) * kv; v.vs1 = nb(ve.vs1, 77) * kv; v.vr = nb(ve.vr, 71) * kv; v.vref = nb(ve.vref, 69) * kv; v.vmax = v.vne = nb(ve.vne, 180) * kv; v.vfe = nb(ve.vfe, 100) * kv; v.vno = v.vne * 0.8; v.pas = v.vne * 1.1 > 330 ? 100 : v.vne * 1.1 > 210 ? 50 : 20; v.max = Math.ceil(v.vne * 1.08 / v.pas) * v.pas;
      X.uv = met ? 'km/h' : 'kt'; X.ua = met ? 'm' : 'ft'; X.ud = met ? 'km' : 'NM'; X.kd = met ? 1000 : 1852; echelle(); X.pxV = met ? 1.7 : 2.6; X.vzMax = (id === 'mistral' ? 30 : id === 'cigale' ? 10 : 20) * (met ? 1 : 2); X.vzPas = met ? (X.vzMax > 25 ? 10 : X.vzMax > 15 ? 5 : 2) : (X.vzMax > 50 ? 20 : X.vzMax > 30 ? 10 : 5); X.uz = met ? 'm/s' : '× 100'; tuiles.forEach(function (t) { t.cle = null; });
    }
    /*
     * Vent affiché : ce que calcule une centrale, vitesse sur le sol moins vitesse dans l’air, lissé sur quelques secondes. Il comprend donc
     * tout ce qui pousse l’avion (vent du jour, orages, reliefs). À l’arrêt, on lit celui du décor.
     */
    var air = new THREE.Vector3(), vq = new THREE.Quaternion(), ventLu = { x: 0, y: 0, z: 0 }, ventX = 0, ventZ = 0, ventVu = false;
    function mesureVent(e, dt, kv) {
      var V0 = nb(e.vv, 0), a = nb(e.alpha, 0) * RAD, b = nb(e.beta, 0) * RAD, w = null, t = ventVu ? min(1, dt / 4) : 1;
      if (V0 > 15 && e.v && e.q && typeof e.v.x === 'number') { air.set(sin(b), -sin(a) * cos(b), -cos(a) * cos(b)).multiplyScalar(V0).applyQuaternion(vq.set(e.q.x, e.q.y, e.q.z, e.q.w)); ventLu.x = e.v.x - air.x; ventLu.z = e.v.z - air.z; w = ventLu; }
      else if (monde && monde.vent) w = monde.vent(nb(e.x, 0), nb(e.y, 0) + 10, nb(e.z, 0), nb(e.temps, 0), ventLu) || ventLu;
      if (!w || w.x - w.x !== 0 || w.z - w.z !== 0) return;
      ventX += (w.x - ventX) * t; ventZ += (w.z - ventZ) * t; ventVu = true; X.ventF = Math.sqrt(ventX * ventX + ventZ * ventZ) * kv;
      if (X.ventF > 0.5) { a = Math.atan2(-ventX, ventZ) / RAD + X.nord; X.ventDe = a < 0 ? a + 360 : a; }
    }

    /* ---------- l’Europe : ce que le jeu confie à c.naviguer, mis en forme pour les écrans ---------- */
    var don = null, choix = null, tour0 = 0, auto = 1, heure0 = null, proches = { r: 0, x: 0, z: 0, l: AUCUNE };
    var N = { ox: 0, oz: 0, points: AUCUNE, k: 0, but: false, pistes: null, cote: null, depart: null, arrivee: null, arrId: '', nom: '', tDist: '', tHeure: '', tPortee: '', cle: '', cleT: '', axe: axe, voisins: voisins, terrain: terrain, abrege: abrege, ville: ville };
    function echelle() { X.portee = ECHELLES[!don ? 0 : choix !== null ? choix : auto] * (metrique ? 1 : 0.926); }
    /* le nom d’un point pour un petit écran : quatorze lettres au plus, coupé entre deux mots */
    function abrege(q) {
      var s = capitales(q.nom), i, m = q.genre === 'axe' && /(\d\d?[LRC]?)$/.exec(s); if (m) return 'AXE ' + m[1]; if (q.genre === 'descente') return 'DESCENTE'; if (q.genre === 'base') return 'BASE';
      if (s.length > 14) { i = max(s.lastIndexOf(' ', 14), s.lastIndexOf('-', 14)); s = s.slice(0, i > 3 ? i : 13); while (/[ -](SUR|SOUS|DE|DU|DES|LE|LA|LES|EN|AU|AUX|ET|SAINT|DI|DEL|AM|AN|DER)$/.test(s)) s = s.replace(/[ -][A-Z]+$/, ''); }
      return s;
    }
    function loinDe(p, x, z) { x -= p.x; z -= p.z; return Math.sqrt(x * x + z * z); }
    function lieu(A) { return don.base && don.base.lieu ? don.base.lieu(A) : A.ville || A.nom; }
    /* l’aéroport d’un départ ou d’une arrivée {id ou piste, nom, sens} : son identifiant, puis son nom court */
    function aero(d) { var b = don.base, p = d && !d.id && d.piste && b && b.piste ? b.piste(d.piste) : null; return d && d.id || p && p.terrain || ''; }
    function ville(d) { var b = don.base, i = aero(d), A = i && b && b.aeroport ? b.aeroport(i) : null; return d ? abrege({ nom: A ? lieu(A) : d.nom || i }) : ''; }
    /* la piste réglée : [identifiant, bout où l’on se pose] */
    function reglee() { var s = don.ils, i = typeof s === 'string' ? s.lastIndexOf('/') : -1; return i > 0 ? [s.slice(0, i), s.slice(i + 1)] : null; }
    /* son seuil et son cap d’approche, en local */
    function axe() {
      var v = reglee(), l = don.pistes || AUCUNE, i, p = null, ox = 0, oz = 0, a, b; if (!v) return null;
      for (i = 0; i < l.length && !p; i++) if (l[i] && l[i].id === v[0]) p = l[i];
      if (!p && don.base && don.base.piste) { p = don.base.piste(v[0]); ox = N.ox; oz = N.oz; } if (!p || !p.a || !p.b || !p.noms) return null;
      i = p.noms[1] === v[1]; a = i ? p.b : p.a; b = i ? p.a : p.b; return { id: p.id, nom: v[1], x: a.x - ox, z: a.z - oz, cap: Math.atan2(b.x - a.x, a.z - b.z) / RAD };
    }
    /* aéroports à montrer : l’arrivée, puis les plus importants, puis les plus proches ; pas de petits terrains sur une carte à grande distance */
    function voisins() {
      var x = X.x + N.ox, z = X.z + N.oz, r = X.portee, t = don.terrains;
      if (!t && !(don.base && don.base.pres)) return AUCUNE;
      if (proches.t !== t || proches.r !== r || proches.a !== N.arrId || abs(x - proches.x) + abs(z - proches.z) > r * 0.06) {
        t = (t || don.base.pres(x, z, r * 1.1, 0)).map(function (q) { return q && q.a && q.a.id ? q.a : q; }).filter(function (A) { return A && A.id && (r < 60000 || A.genre || A.id === N.arrId) && (r < 200000 || A.genre > 1 || A.ligne || A.id === N.arrId); });
        t = t.map(function (A) { var u = A.x - x, v = A.z - z; return { A: A, n: (A.id === N.arrId ? 100 : 0) + nb(A.genre, 0) * 3 + (A.ligne ? 1 : 0) - Math.sqrt(u * u + v * v) / r * 2 }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 26);
        proches = { t: don.terrains, r: r, x: x, z: z, a: N.arrId, l: t.map(function (q) { var A = q.A; return { id: A.id, x: A.x, z: A.z, nomCourt: A.id === N.arrId || !/^[A-Z]{4}$/.test(A.id) ? abrege({ nom: lieu(A) }) : A.id }; }) };
      }
      return proches.l;
    }
    /* le terrain de la tablette : celui de l’ILS, sinon l’arrivée, sinon le départ, sinon le plus proche */
    function terrain() {
      var b = don.base, v = reglee(), p = v && b && b.piste ? b.piste(v[0]) : null, d = N.depart || {}, a = N.arrivee || {}, id = p ? p.terrain : N.arrId || aero(N.depart), A = id && b && b.aeroport ? b.aeroport(id) : null;
      if (!id && b && b.pres) { A = b.pres(X.x + N.ox, X.z + N.oz, 90000, 1)[0]; A = A ? A.a : null; }
      return { nom: A ? b.titre ? b.titre(A) : A.nom : (a.id ? a.nom : d.nom) || '', pistes: A && b.pistes ? b.pistes(A) : AUCUNE };
    }
    /* relu avant chaque dessin : position de la route, textes du prochain point, échelle automatique */
    function navigation() {
      var o = don.origine, s = don.suivant || null, u = metrique ? 1 : 0.926, q, d = -1, e = -1, h, I, p, n;
      N.ox = o ? nb(o.x, 0) : 0; N.oz = o ? nb(o.z, 0) : 0; N.points = don.points || AUCUNE; N.k = borne(Math.floor(nb(don.k, 0)), 0, N.points.length); N.pistes = don.pistes || null; N.cote = don.cote || null; N.depart = don.depart || null; N.arrivee = don.destination || null; N.arrId = aero(N.arrivee);
      /* le dernier point est l’entrée de l’axe : quand il est derrière, le prochain est la piste */
      I = axe(); n = N.points.length; p = N.points[n - 1]; N.but = !!(I && p && loinDe(I, p.x - N.ox, p.z - N.oz) < 60000);
      if (I && (!n || N.but && N.k >= n - 1 && loinDe(I, X.x, X.z) < loinDe(I, p.x - N.ox, p.z - N.oz) - 200)) { N.k = n; s = { nom: 'Piste ' + I.nom, dist: loinDe(I, X.x, X.z) }; }
      q = N.points[N.k]; N.nom = abrege({ nom: s && s.nom || q && q.nom, genre: q && q.genre }); if (s && nb(s.dist, -1) >= 0) d = s.dist; else if (q) d = loinDe(X, q.x - N.ox, q.z - N.oz);
      e = s && nb(s.ete, -1) >= 0 ? s.ete : d >= 0 && X.vsol > 30 ? d * 3.6 / (X.vsol * (metrique ? 1 : 1.852)) : -1;
      h = nb(don.heure, null); if (h === null && X.heure !== undefined) { if (heure0 === null) heure0 = X.heure - X.temps / 3600; h = heure0 + X.temps / 3600; }
      N.tDist = d >= 0 ? loin(d / X.kd, 9.95) + ' ' + X.ud : ''; N.tHeure = e < 0 || e > 86400 ? '' : h === null ? max(1, rond(e / 60)) + ' min' : horloge(h + e / 3600);
      if (X.ilsNom && (d < 0 || X.ilsDist * X.kd < 60000)) d = max(d, X.ilsDist * X.kd); if (d < 0) auto = 1; else { while (auto < 4 && d > ECHELLES[auto] * u * 0.95) auto++; while (auto > 0 && d < ECHELLES[auto - 1] * u * 0.8) auto--; }
      echelle(); N.tPortee = rond(X.portee / X.kd) + ' ' + X.ud; N.cle = '/' + [X.portee, N.k, N.points.length, N.pistes ? N.pistes.length : 0, N.cote ? N.cote.length : 0, don.ils, N.arrId, N.nom, N.tDist, N.tHeure].join('/'); N.cleT = [don.ils, N.arrId, aero(N.depart), rond(X.nord)].concat(don.ils || N.arrivee || N.depart ? [] : [rond((X.x + N.ox) / 4000), rond((X.z + N.oz) / 4000)]).join('/');
    }
    function choisi(v, k) { return typeof v === 'number' ? v * k : null; }
    /* cap du quadrillage → cap affiché ; sans écart, rien n’est touché */
    function affiche(v) { return X.nord ? ((v + X.nord) % 360 + 360) % 360 : v; }
    function mode(m, rien) { return m && m !== rien ? ('' + m).toUpperCase() : ''; }
    var voiture = o.vehicule === 'voiture', vifs = {}; (o.vif || []).forEach(function (n) { vifs[n] = 1; });
    function releverVoiture(v, dt, bord) { X.temps += dt; X.v = v; X.bord = bord || Z0; X.vi = abs(nb(v.vitesse, 0)) * (metrique ? 3.6 : 1.943844); X.tours = nb(v.regime, 0); X.essence = borne(nb(v.carburant, 1), 0, 1); X.cap = nb(v.cap, 0); X.sol = true; X.courant = 1; X.alertes = AUCUNE; if (monde && typeof monde.heureActuelle === 'number') X.heure = monde.heureActuelle; }
    function relever(e, s, dt, pil, gd) {
      if (voiture) { releverVoiture(e, dt, pil); return; }
      var kv = metrique ? 3.6 : 1.943844, ka = metrique ? 1 : 3.28084, il = e.ils, i, se = s && s.etat, m, r, t; if (typeof e.temps === 'number') X.temps = e.temps; else X.temps += dt;
      X.vi = nb(e.vi, 0) * kv; X.vsol = nb(e.vsol, nb(e.vv, nb(e.vi, 0))) * kv; X.alt = nb(e.altitude, nb(e.y, 0)) * ka; X.haut = max(0, nb(e.hauteur, 9999)) * ka; X.vz = nb(e.vz, 0) * (metrique ? 1 : 1.9685); X.nord = nb(e.nord, 0); var quad = nb(e.cap, 0); X.cap = affiche(quad); X.tang = nb(e.tangage, 0); X.roul = nb(e.roulis, 0); X.bille = nb(e.bille, borne(nb(e.beta, 0) / 9, -1, 1)); X.g = nb(e.g, 1); X.sol = !!e.auSol; X.mach = nb(e.mach, nb(e.vv, nb(e.vi, 0)) / 336); X.vit.vmax = nb(e.vmax, nb(ve.vne, 180)) * kv; X.x = nb(e.x, 0); X.z = nb(e.z, 0);
      X.volets = nb(e.volets, 0); X.voletsMax = nb(fiche.degresVolets, 40); X.train = nb(e.train, 1); X.gaz = borne(nb(e.gaz, nb(e.regime, 0)), 0, 1); X.aero = borne(nb(e.aerofreins, e.commandes ? nb(+e.commandes.aerofreins, 0) : 0), 0, 1); X.inv = borne(+(e.inverseurs !== undefined && typeof e.inverseurs !== 'object' ? e.inverseurs : e.commandes ? e.commandes.inverseurs : 0) || 0, 0, 1); X.n1 = nb(e.regime, 0); X.jet = X.nm > 1 && !(fiche.moteur && fiche.moteur.helice); X.tours = nb(e.tours, X.n1 * 2700); X.chaleur = X.tours > 200 ? 0.62 : 0.1; X.moteurOk = X.tours > 200 || X.jet; X.trainCmd = e.commandes ? e.commandes.train !== false : X.train > 0.5; X.eau = nb(e.eau, 0); X.eauMax = fiche.eauMax || 0;
      if (dt > 0) { if (X.capAvant === null) X.capAvant = quad; r = quad - X.capAvant; if (r > 180) r -= 360; if (r < -180) r += 360; X.taux += (borne(r / dt, -30, 30) - X.taux) * min(1, dt * 4); X.capAvant = quad; X.gMax = max(X.g, X.gMax); X.gMin = min(X.g, X.gMin); }
      X.carb = nb(e.carburant, cm * 0.5); X.essence = borne(X.carb / cm, 0, 1); X.decro = !!e.avertisseur || nb(e.decrochage, 0) > 0.3; X.vdec = e.vs ? nb(e.vs, 0) * kv : mel(X.vit.vs1, X.vit.vs0, X.volets); X.debit = 0; X.capC = cm * 0.34; X.capG = cm * 0.33;
      for (i = 0; i < moteurs; i++) { m = X.m[i]; t = se && se.moteurs && se.moteurs[i]; r = X.n1; if (t) { m.n1 = nb(t.n1, 0); m.n2 = nb(t.n2, 0); m.egt = nb(t.egt, 15); m.debit = nb(t.debit, 0) * (nb(t.debit, 0) < 5 ? 3600 : 1); m.huile = nb(t.huile, 0); if (!i) X.huileT = nb(t.huileTemp, 15); m.debitH = nb(t.debit, 0); m.vib = nb(t.vibration, 0); m.feu = !!t.feu; m.marche = t.marche !== false; m.robinet = t.robinet !== false; } else { m.n1 = 21 + r * 77; m.n2 = 58 + r * 40; m.egt = 380 + r * 420; m.debit = 380 + r * 2600; m.huile = 2.6 + r * 1.4; m.vib = 0.3 + r * 0.3; m.marche = true; m.robinet = true; m.feu = false; } X.debit += m.debit; X.gen[i] = se && se.elec && se.elec.generatrices ? !!se.elec.generatrices[i] && m.marche : true; }
      t = se && se.carburant; X.rg = t ? nb(t.gauche, 0) : X.carb * 0.42; X.rd = t ? nb(t.droite, 0) : X.carb * 0.42; X.rc = t ? nb(t.centre, 0) : X.carb * 0.16;
      t = se && se.hydro; if (t) { X.hyd[0] = t.A ? nb(t.A.pression, 0) : 0; X.hyd[1] = t.B ? nb(t.B.pression, 0) : 0; X.hyd[2] = t.C ? nb(t.C.pression, 0) : 0; if (X.hyd[0] <= 1.5 && X.hyd[1] <= 1.5 && X.hyd[2] <= 1.5) { X.hyd[0] *= 207; X.hyd[1] *= 207; X.hyd[2] *= 207; } X.hydQ[0] = t.A ? borne(nb(t.A.quantite, 1), 0, 1) : 0; X.hydQ[1] = t.B ? borne(nb(t.B.quantite, 1), 0, 1) : 0; X.hydQ[2] = t.C ? borne(nb(t.C.quantite, 1), 0, 1) : 0; }
      t = se && se.elec; X.volts = t ? (nb(t.alternatif, 1) <= 1.5 ? nb(t.alternatif, 1) * 115 : t.alternatif) : 115; X.bat = t ? (nb(t.batterie, 1) <= 1.5 ? 21 + 7 * nb(t.batterie, 1) : t.batterie) : 27.8; X.courant = t && t.ecrans !== undefined ? borne(nb(+t.ecrans, 1), 0, 1) : 1; X.cab = se && se.cabine ? nb(se.cabine.altitude, 0) * ka : min(X.alt, 2000 * ka) * 0.3; X.apuN = se && se.apu ? nb(se.apu.n, 0) * (nb(se.apu.n, 0) <= 1.5 ? 100 : 1) : 0;
      if (s && s.lire) { X.pompes[0] = s.lire('pompe.gauche') !== false; X.pompes[1] = s.lire('pompe.centre') !== false; X.pompes[2] = s.lire('pompe.droite') !== false; }
      X.alertes = s && s.alertes || AUCUNE;
      X.ils = !!(il && il.actif); if (X.ils) { X.ilsLoc = borne(nb(il.loc, 0), -1.1, 1.1); X.ilsPente = borne(nb(il.pente, 0), -1.1, 1.1); X.ilsDist = nb(il.distance, 0) / X.kd; }
      X.ilsPlan = X.ils && il.planRecu !== false && il.glisse !== false; X.ilsNom = don && il && il.nom ? '' + il.nom : ''; X.ilsFreq = X.ilsNom && il.freq ? '' + il.freq : ''; if (X.ilsNom) X.ilsDist = max(0, nb(il.dme, nb(il.distance, 0))) / X.kd; X.radio[2] = X.ilsFreq || '120,85';
      if (monde && typeof monde.heureActuelle === 'number') X.heure = monde.heureActuelle; X.capRes = cm * 0.5;
      if (e.vent) { t = nb(e.vent.de, null); if (t !== null) X.ventDe = affiche(t); X.ventF = nb(e.vent.force, 5) * kv; } else mesureVent(e, dt, kv);
      /* pilote automatique : valeurs choisies et modes */
      var pa = X.pa, pe = pil && pil.etat;
      if (pe) {
        pa.engage = !!pe.engage; pa.lateral = mode(pe.lateral, 'ARRÊT'); pa.vertical = mode(pe.vertical, 'ARRÊT'); pa.manette = mode(pe.manette, 'MANUEL');
        pa.vitesse = pa.manette ? choisi(pe.vitesse, kv) : null; pa.cap = pa.lateral ? choisi(pe.cap, 1) : null; if (pa.cap !== null) pa.cap = affiche(pa.cap); pa.altitude = pa.vertical ? choisi(pe.altitude, ka) : null; pa.vz = pa.vertical ? choisi(pe.vz, metrique ? 1 : 1.9685) : null;
      }
      if (propre && propre.relever) propre.relever(X, e, s, dt, fiche, locales);
      if (gd && gd.actif) { pa.fdOn = true; pa.fdT = nb(gd.tangageVise, X.tang); pa.fdR = nb(gd.roulisVise, 0); } else pa.fdOn = false;
    }
    /* ce qui a changé à l’écran, en quelques textes : refaits quand un écran va les lire, pas à chaque image */
    function cles() {
      var i, t = '', pa = X.pa; if (don) navigation(); for (i = 0; i < min(4, X.alertes.length); i++) t += X.alertes[i].id + X.alertes[i].niveau; X.cleAl = t;
      X.cleSys = rond(X.hyd[0] / 4) + ',' + rond(X.hyd[1] / 4) + ',' + rond(X.hyd[2] / 4) + ',' + rond(X.volts) + ',' + rond(X.bat * 2) + ',' + rond(X.cab / 20) + X.pompes + X.gen;
      X.cleIls = X.ils ? '/' + rond(X.ilsLoc * 30) + '/' + rond(X.ilsPente * 30) + '/' + rond(X.ilsDist * 10) : ''; if (X.ilsNom) X.cleIls += '/' + X.ilsNom + X.ilsFreq + rond(X.ilsDist * 10) + (X.ilsPlan ? 'p' : '');
      X.clePa = (pa.engage ? 'E' : '') + pa.lateral + pa.vertical + pa.manette + (pa.vitesse === null ? '' : rond(pa.vitesse)) + ',' + (pa.cap === null ? '' : rond(pa.cap)) + ',' + (pa.altitude === null ? '' : rond(pa.altitude)) + (pa.engage || pa.fdOn ? rond(pa.fdT * 6) + '.' + rond(pa.fdR * 4) : '');
    }

    /* ---------- où va chaque pièce : une fonction par pièce, choisie une fois ---------- */
    var com = { ail: 0, pro: 0, dir: 0, essuie: 0, clig: 0, alarme: false, alerte: false, sys: null, e: null };
    function lire(cle) { var s = com.sys, v; if (s && s.lire && s.connue && s.connue[cle] === 1) return s.lire(cle); if (s && s.lire) { v = connues[cle]; if (v === undefined) { v = connues[cle] = s.cles && s.cles().some(function (k) { return k.cle === cle; }) ? 1 : 0; } if (v) return s.lire(cle); } return locales[cle]; }
    var connues = {}, sysVu = null;
    function versNombre(v, p) { if (v === undefined || v === null) return null; if (v === true) return 1; if (v === false) return 0; if (v === 'auto') return 0; if (v === 'secours') return 1; return typeof v === 'number' ? v : null; }
    function sourceDe(p, i) {
      var n = p.nom, m = /^(gaz|inv|dem|robinet|feu)\d\.(\d)$/.exec(n), k = m ? +m[2] - 1 : 0, propre0 = propre && propre.source ? propre.source(p, X, lire) : null; if (propre0) return propre0;
      if (voiture) { m = p.cle || n; return n.indexOf('essuie') === 0 && p.a > 20 || n === 'essuieG' || n === 'essuieD' ? function () { return com.essuie; } : function () { return versNombre(locales[m]); }; }
      if (m && m[1] === 'gaz') return function () { var e = com.e; return e.manettes ? nb(e.manettes[k], X.gaz) : X.gaz; };
      if (m && m[1] === 'inv') return function () { return X.inv; };
      if (m && m[1] === 'dem') return function () { return lire('moteur' + (k + 1) + '.demarrage') ? 1 : 0.5; };
      if (m && m[1] === 'robinet') return function () { return lire('moteur' + (k + 1) + '.robinet') === false ? 0 : 1; };
      if (m && m[1] === 'feu') return function () { return lire('moteur' + (k + 1) + '.feu') ? 1 : 0; };
      if (p.etat === 'ailerons') return function () { return 0.5 + 0.5 * com.ail; }; if (p.etat === 'profondeur') return function () { return 0.5 + 0.5 * com.pro; }; if (p.etat === 'palonnier') return function () { return 0.5 - 0.5 * com.dir; };
      if (n === 'aerofreins') return function () { return X.aero > 0.02 ? 0.28 + 0.72 * X.aero : locales.aerofreins ? 0.2 : 0; }; if (n === 'volets') return function () { var e = com.e; return e.commandes && typeof e.commandes.volets === 'number' ? borne(e.commandes.volets, 0, 1) : X.volets; };
      if (n === 'train') return function () { var e = com.e; return e.commandes && e.commandes.train !== undefined ? (e.commandes.train ? 1 : 0) : X.train > 0.5 ? 1 : 0; };
      if (n === 'frein.parc') return function () { var e = com.e; return e.freinParc || locales['frein.parc'] ? 1 : 0; };
      if (n.indexOf('tiller') === 0) return function () { return X.sol ? 0.5 + 0.5 * com.dir : 0.5; };
      if (n.indexOf('essuie') === 0 && p.a > 20 || n === 'essuieG' || n === 'essuieD') return function () { return com.essuie; };
      if (p.garde) return function () { var q = parNom[p.garde]; return q !== undefined && (but[q] > 0.5) !== (nb(pieces[q].pos, 0) > 0.5) ? 1 : ouvert[p.garde] > 0 ? 1 : 0; };
      if (p.valeurs) return function () { var v = p.valeurs[lire(p.cle)]; return v === undefined ? null : v; };                 // sélecteur dont les positions portent un nom
      if (p.cle && p.tirette) return function () { return versNombre(lire(p.cle)); };
      if (p.cle && p.genre === 'rot') { var ne2 = p.etats ? p.etats.length : 0; return function () { var v = versNombre(lire(p.cle)); if (v === null) return null; if (p.cle === 'transfert') return (v + 1) / 2; if (p.cle === 'autofrein') return v / 3; if (ne2 > 2 && v > 1) return v / (ne2 - 1); return borne(v, 0, 1); }; }
      return null;
    }
    var parNom = {}, ouvert = {}; for (i = 0; i < np; i++) parNom[pieces[i].nom] = i;
    /* éclat d’un voyant : 0..1 */
    function feuDe(p) {
      var n = p.nom, m, k, cle = p.suit, propre0 = propre && propre.feu ? propre.feu(p, X, lire) : null; if (propre0) return propre0;
      if (voiture) { m = p.cle || cle || n; return function () { return nb(+locales[m], 0); }; }
      if (/^alarme[GD]\.feu$/.test(n)) return function () { return com.alarme ? com.clig : 0; }; if (/^alerte[GD]\.feu$/.test(n)) return function () { return com.alerte ? 1 : 0; };
      if (/^train\.feu/.test(n)) { k = +n.charAt(9); return function () { var j = com.sys && com.sys.etat && com.sys.etat.train && com.sys.etat.train.jambes; return X.train > 0.98 && (!j || nb(j[k], 1) > 0.95) ? 1 : 0; }; }
      if (n === 'train.mouvement') return function () { return X.train > 0.02 && X.train < 0.98 ? 1 : 0; };
      m = /^feu\d\.(\d)\.voyant$/.exec(n); if (m) { k = +m[1] - 1; return function () { return X.m[k] && X.m[k].feu ? com.clig : 0; }; }
      m = /^ext\d\.(\d)\.\d\.marche$/.exec(n); if (m) { k = +m[1] - 1; return function () { return X.m[k] && X.m[k].feu ? 1 : 0; }; }
      if (n === 'ext.apu.marche') return null;
      m = /^voy(\d)/.exec(n); if (m) { k = +m[1]; return function () { return k === 0 ? (X.train < 0.02 && X.haut < 300 && X.volets > 0.5 ? 1 : 0) : k === 1 ? (X.sol && X.gaz > 0.7 && X.volets < 0.05 && X.vi < 60 ? 1 : 0) : 0; }; }
      m = /^voyant\.(\w+)$/.exec(n); if (m) { k = m[1]; return function () { return (k === 'decrochage' ? X.decro : k === 'essence' ? X.essence < 0.12 : k === 'huile' ? X.tours < 300 || !X.m[0].marche || (com.sys && X.m[0].huile < 1) : k === 'batterie' ? X.gen[0] === false || lire('generatrice1') === false || X.tours < 300 : k === 'pompe' ? lire('pompe.secours') === true : false) ? 1 : 0; }; }
      if (p.quand === 'defaut') {
        if (/^generatrice/.test(cle)) { k = +cle.slice(11) - 1; return function () { return lire(cle) !== false && X.gen[k] === false ? 1 : 0; }; } if (/^pompe[ABC]$/.test(cle)) { k = 'ABC'.indexOf(cle.charAt(5)); return function () { return lire(cle) !== false && X.hyd[k] < 120 && com.sys ? 1 : 0; }; }
        if (cle === 'apu' && n.indexOf('dem') > 0) return function () { return X.apuN > 95 ? 1 : 0; }; m = /^moteur(\d)\.extincteur(\d)$/.exec(cle || ''); if (m) return function () { return lire(cle) ? 1 : 0; };
        if (/^pompe\./.test(cle)) return function () { return lire(cle) === false && X.m[0].marche ? 0 : 0; }; return null;
      }
      if (/^pa\./.test(n)) return function () { var pa = X.pa; return n.indexOf('man') > 0 ? (pa.manette ? 1 : 0) : n.indexOf('route') > 0 ? (pa.lateral ? 1 : 0) : n.indexOf('app') > 0 ? (X.ils ? 1 : 0) : pa.engage ? 1 : 0; };
      if (p.quand === 'non') return function () { return cle && lire(cle) === false ? 1 : 0; }; if (p.quand === 'oui') return function () { return cle && lire(cle) === true ? 1 : 0; }; return null;
    }
    var sources = [], feux = []; for (i = 0; i < np; i++) { sources.push(pieces[i].genre === 'voyant' ? null : sourceDe(pieces[i], i)); feux.push(pieces[i].genre === 'voyant' ? feuDe(pieces[i]) : null); }
    /* zones sensibles : boîte de repos de chaque pièce commandable */
    var zones = []; for (i = 0; i < np; i++) if (pieces[i].cle && D.boites[i]) { k = D.boites[i]; zones.push({ i: i, x: (k[0] + k[3]) / 2, y: (k[1] + k[4]) / 2, z: (k[2] + k[5]) / 2, r: 0.5 * Math.sqrt(Math.pow(k[3] - k[0], 2) + Math.pow(k[4] - k[1], 2) + Math.pow(k[5] - k[2], 2)) }); }
    D.boites = null;

    /* ---------- ciel vu de chaque côté ---------- */
    var DIRS = [[-0.97, 0.22, -0.10, 0.34, -0.80, 0.55, -0.20, 0.30, -0.80, 0.18, -0.56, 0.24, -0.95, -0.30, 0.0, 0.12], [0.20, 0.10, -0.97, 0.36, -0.45, 0.35, -0.82, 0.28, 0.0, 0.62, -0.78, 0.24, 0.0, -0.30, -0.95, 0.12], [0.97, 0.22, -0.10, 0.34, 0.80, 0.55, -0.20, 0.30, 0.80, 0.18, -0.56, 0.24, 0.95, -0.30, 0.0, 0.12]], cl = [0, 0, 0], clarte = new Float32Array(9), clarteVue = false, nuitL = 0, adapt = 1, moyenne = 0.42, rheo = { plafond: 0, tableau: 0.75, ecrans: 1, dehors: 1 }, rebond = [0, 0, 0];
    function radiance(x, y, z, s) {
      var im = U.mCielLut.value.image, d = im.data, hz = Math.sqrt(x * x + z * z), az = U.mAzSoleil.value, q = hz > 1e-4 ? (x * az.x + z * az.y) / hz : 1, u = Math.sqrt(borne(0.5 - 0.5 * q, 0, 1)) * 63, v = borne((y >= 0 ? Math.sqrt(y) * 48 : -Math.sqrt(-y) * 15) + 15, 0, 63), k = (rond(v) * 64 + rond(u)) * 4, f = d instanceof Uint16Array;
      for (var i = 0; i < 3; i++) s[i] = f ? deDemi(d[k + i]) : d[k + i];
      if (y < 0 && UM.uSolE) { var g = lisse(0, -0.25, y), e = UM.uSolE.value; s[0] = mel(s[0], e.x / PI, g); s[1] = mel(s[1], e.y / PI, g); s[2] = mel(s[2], e.z / PI, g); }
    }
    var QM = new THREE.Quaternion(), QI = new THREE.Quaternion(), PM = new THREE.Vector3(), EM = new THREE.Vector3(), soleilVu = new THREE.Vector3(), GAIN = nb(meta.gain, 12);
    function eclairage(dt) {
      grp.updateWorldMatrix(true, false); grp.matrixWorld.decompose(PM, QM, EM); QI.copy(QM).invert(); U.uMonde.value.setFromMatrix4(grp.matrixWorld);
      nuitL = monde ? nb(monde.nuit, 0) : 0; var S = U.uS.value, L = UM.uLumDir ? UM.uLumDir.value : null, C = UM.uLumCoul ? UM.uLumCoul.value : null, i, j, k, w, n = nuitL, g = mel(GAIN, 3.0, n), t = clarteVue ? min(1, dt * 5) : 1;
      if (L) S.copy(L); else if (o.soleil) S.set(o.soleil.x, o.soleil.y, o.soleil.z).normalize(); else S.set(-0.45, 0.62, -0.64); S.applyQuaternion(QI);
      if (C) U.uSC.value.set(C.x * 0.88, C.y * 0.90, C.z * 0.88).multiplyScalar(meta.soleil || 1); else U.uSC.value.set(3.0, 2.8, 2.5); if (rheo.dehors < 1) U.uSC.value.multiplyScalar(rheo.dehors * rheo.dehors);
      var fort = U.uSC.value.y > 0.012, nv = fort ? eclairer(V, S.x, S.y, S.z, plans, faces) : 0; U.uNb.value = nv; for (i = 0; i < nv; i++) { mV[i].fromArray(plans, i * 16); vF[i].fromArray(faces, i * 4); }
      /* rebond : lumière du soleil entrée par les vitres, rendue par les parois */
      w = 0; if (nv) for (i = 0; i < V.length; i++) { k = V[i].n[0] * S.x + V[i].n[1] * S.y + V[i].n[2] * S.z; if (k > 0.03) w += k * V[i].aire; } w *= 0.0052; k = U.uSC.value; rebond[0] = k.x * w; rebond[1] = k.y * w * 0.96; rebond[2] = k.z * w * 0.90; U.uRebond.value.set(rebond[0], rebond[1], rebond[2]);
      var somme = 0; adapt += (borne(Math.pow(0.42 / max(0.02, moyenne), 0.62), 0.7, 2.6) - adapt) * t; g *= mel(adapt, 1, n);
      for (i = 0; i < 3; i++) {
        var r0 = 0, r1 = 0, r2 = 0, T = DIRS[i]; for (j = 0; j < 16; j += 4) { PM.set(T[j], T[j + 1], T[j + 2]).normalize().applyQuaternion(QM); radiance(PM.x, PM.y, PM.z, cl); w = T[j + 3]; r0 += cl[0] * w; r1 += cl[1] * w; r2 += cl[2] * w; }
        w = meta.jour[i] * g * rheo.dehors; /* la balance des blancs de l’œil : on garde la moitié de la teinte du ciel */ k = (r0 + r1 + r2) / 3; r0 = mel(k, r0, 0.30) * 1.05; r1 = mel(k, r1, 0.30); r2 = mel(k, r2, 0.30) * 0.92; somme += k;
        clarte[i * 3] += (r0 * w - clarte[i * 3]) * t; clarte[i * 3 + 1] += (r1 * w - clarte[i * 3 + 1]) * t; clarte[i * 3 + 2] += (r2 * w - clarte[i * 3 + 2]) * t;
      }
      moyenne = somme / 3; clarteVue = true; U.uFenetre.value = 1.7 / g; U.uJour.value.fromArray(clarte);
      /* nuit : écrans, tableau, plafonnier */
      var e = U.uNuit.value.elements, N = meta.nuit, el = lisse(0.05, 0.8, n), cr = X.courant === undefined ? 1 : X.courant, f0 = rheo.ecrans * cr * mel(0.10, voiture ? 3.4 : 1.5, el) * N[0], f1 = rheo.tableau * cr * mel(0.05, voiture ? 13 : 5.5, el) * N[1], f2 = max(rheo.plafond, (voiture ? 0.85 : 0.10) * el) * mel(0.7, 2.6, el) * N[2];
      e[0] = 0.55 * f0; e[1] = 0.72 * f0; e[2] = 1.0 * f0; e[3] = 1.0 * f1; e[4] = 0.80 * f1; e[5] = 0.56 * f1; e[6] = 1.0 * f2; e[7] = 0.86 * f2; e[8] = 0.66 * f2;
      U.uLampes.value.set(rheo.tableau * cr * mel(0.25, 0.9, el), rheo.plafond * 2.2, 0); w = rheo.tableau * cr * mel(0.02, 1.35, el); U.uRetro.value.set(w, w * 0.80, w * 0.52); U.uDalle.value = rheo.ecrans * cr * mel(1.05, 0.52, el);
      U.uVif.value = mel(0.8, 0.20, el); w = com.alarme ? com.clig * mel(0.25, 1.6, el) : 0; U.uAlarme.value.set(w, w * 0.05, w * 0.03);
    }

    /* ---------- écrans : on ne redessine que ce qui a changé, un grand écran au plus par image ---------- */
    var cumulV = 1, cumulL = 1, premier = true, tour = 0;
    function peindre(t) {
      var c2 = t.T.ctx, z = t.z, d = t.d, kx = z[2] / (d.l || z[2]) * ech, ky = z[3] / (d.h || z[3]) * ech, ox = t.vive ? 0 : t.ou.x, oy = t.vive ? 0 : t.ou.y; c2.setTransform(1, 0, 0, 1, 0, 0); c2.save(); c2.beginPath(); c2.rect(rond(z[0] * ech) - ox, rond(z[1] * ech) - oy, rond(z[2] * ech), rond(z[3] * ech)); c2.clip(); c2.setTransform(kx, 0, 0, ky, z[0] * ech - ox, z[1] * ech - oy);
      if (d.centre) c2.translate((d.l || z[2]) / 2, (d.h || z[3]) / 2); if (d.fond) d.fond(c2, X); d.dessin(c2, X); c2.restore();
      if (t.vive) t.t.needsUpdate = true; else if (!t.envoi) { t.envoi = true; aEnvoyer++; }
    }
    function ecrans(dt) {
      var i, t, n; cumulV += dt; cumulL += dt;
      if (premier) { cles(); for (i = 0; i < tuiles.length; i++) { t = tuiles[i]; t.cle = t.d.cle(X); peindre(t); } premier = false; return; }
      if (cumulV > (eco ? 0.07 : 0.045) && cumulL < 0.5) {      /* sous vingt images par seconde, la toile lente garde quand même son tour */ cles(); for (i = 0; i < tuiles.length; i++) { t = tuiles[i]; if (!t.vive) continue; var a = t.d.cle(X); if (a !== t.cle) { t.cle = a; peindre(t); } } cumulV = 0; return; }
      if (cumulL > 0.22) { cles(); for (n = 0, i = 0; i < tuiles.length && !n; i++) { t = tuiles[(tour + i) % tuiles.length]; if (t.vive) continue; a = t.d.cle(X); if (a !== t.cle) { t.cle = a; peindre(t); n = 1; tour = (tour + i + 1) % tuiles.length; } } cumulL = n ? 0.12 : 0; }
    }

    /* ---------- vie du poste ---------- */
    var vu = 0, phase = 0, clig = 0, Z0 = { gouvernes: {} };
    c.maj = function (e, s, dt, pil, gd) {
      if (monde && monde.vuDuPoste) monde.vuDuPoste();
      e = e || Z0; dt = borne(nb(dt, 0), 0, 0.1); if (abs(U.uTemps.value - vu) > 1) premier = true; vu = U.uTemps.value;      /* de retour au poste : tout se remet à l’heure d’un coup */ var g = e.gouvernes || Z0.gouvernes, i, v, n = 0, t = premier ? 1 : min(1, dt * 14), bouge = false; if (s !== sysVu) { sysVu = s; connues = {}; } com.sys = s || null; com.e = e;
      com.ail = borne(nb(g.aileron, 0), -1, 1); com.pro = borne(nb(g.profondeur, 0), -1, 1); com.dir = borne(nb(g.direction, 0), -1, 1); clig += dt; com.clig = clig % 0.9 < 0.5 ? 1 : 0.04;
      relever(e, s, dt, pil, gd); var avant = com.alarme; com.alarme = com.alerte = false; for (i = 0; i < X.alertes.length; i++) { if (X.alertes[i].niveau === 'alarme' && !X.alertes[i].acquit) com.alarme = true; if (X.alertes[i].niveau === 'alerte') com.alerte = true; } if (e.alarme !== undefined) com.alarme = !!e.alarme; if (com.alarme && !avant) { clig = 0; com.clig = 1; }
      U.uEmbrun.value = nb(X.embrun, 0); var pl = max(U.uPluie.value, U.uEmbrun.value), mode = locales['essuie-glace']; if (mode === undefined) mode = pl > 0.12 ? (pl > 0.55 ? 1 : 0.5) : 0; if (parNom.essuieG === undefined && !U.uBalai2.value.z) mode = 0; if (mode > 0 || phase > 0) { phase += dt * (mode > 0.7 ? 1.9 : 1.15); if (phase >= 1) phase = mode > 0 ? phase - 1 : 0; } com.essuie = 0.5 - 0.5 * cos(phase * 2 * PI); U.uBalai.value.w += ((mode > 0 ? 1 : 0) - U.uBalai.value.w) * min(1, dt * (mode > 0 ? 2.5 : 0.25)); U.uVent.value = borne(X.vi / (metrique ? 3.6 : 1.94) * 0.012, 0, 1.4);
      for (i = 0; i < np; i++) {
        if (feux[i]) { v = feux[i]() * (X.courant > 0.2 ? 1 : 0); if (v !== lumV[i]) { lumV[i] = v; lum[i] = v; var co2 = pieces[i].coul || [1, 1, 1], f = v * 1.5; dp[i * 16 + 12] = co2[0] * f; dp[i * 16 + 13] = co2[1] * f; dp[i * 16 + 14] = co2[2] * f; n++; } continue; }
        if (sources[i]) { v = sources[i](); if (v !== null && v !== undefined) but[i] = v; }
        var a0 = appui[i]; if (a0 > 0) { appui[i] = max(0, a0 - dt * 5); n++; }
        v = etatP[i]; if (v !== but[i] || a0 > 0) { var rapide = pieces[i].etat || vifs[pieces[i].cle || pieces[i].nom] || i === parNom.essuieG || i === parNom.essuieD ? 1 : t; v = abs(but[i] - v) < 0.0008 ? but[i] : v + (but[i] - v) * rapide; if (v !== etatP[i] || a0 > 0) { etatP[i] = v; matrice(i); n++; bouge = true; for (var k = 0; k < enfants[i].length; k++) matrice(enfants[i][k]); } }
      }
      for (v in ouvert) if (ouvert[v] > 0) ouvert[v] -= dt;
      if (n) tPieces.needsUpdate = true; if (bouge) ombreSale = true;
      eclairage(dt); ecrans(dt);
    };
    c.lumieres = function (l) { l = l || {}; if (l.plafond !== undefined) rheo.plafond = borne(+l.plafond, 0, 1); if (l.tableau !== undefined) rheo.tableau = borne(+l.tableau, 0, 1); if (l.ecrans !== undefined) rheo.ecrans = borne(+l.ecrans, 0, 1); if (l.dehors !== undefined) { rheo.dehors = borne(+l.dehors, 0, 1); U.uDehors.value = rheo.dehors; } };
    var ro = new THREE.Vector3(), rd = new THREE.Vector3();
    c.toucher = function (rayon) {
      inverse.copy(grp.matrixWorld).invert(); ro.copy(rayon.origin).applyMatrix4(inverse); rd.copy(rayon.direction).transformDirection(inverse); var mieux = null, note = 1, i, z, b, x, y, w, t, d, k;
      for (i = 0; i < zones.length; i++) { z = zones[i]; b = z.i * 16; x = dp[b] * z.x + dp[b + 1] * z.y + dp[b + 2] * z.z + dp[b + 3] - ro.x; y = dp[b + 4] * z.x + dp[b + 5] * z.y + dp[b + 6] * z.z + dp[b + 7] - ro.y; w = dp[b + 8] * z.x + dp[b + 9] * z.y + dp[b + 10] * z.z + dp[b + 11] - ro.z; t = x * rd.x + y * rd.y + w * rd.z; if (t < 0.05) continue; d = Math.sqrt(max(0, x * x + y * y + w * w - t * t)); k = d / (z.r + 0.004 + 0.012 * t); if (k < note) { note = k; mieux = pieces[z.i].cle; } }
      if (!mieux && X.nav) for (i = 0; i < cartes.length; i++) {
        z = cartes[i].m; d = rd.x * z[2] + rd.y * z[6] + rd.z * z[10]; if (abs(d) < 1e-5) continue; t = ((z[3] - ro.x) * z[2] + (z[7] - ro.y) * z[6] + (z[11] - ro.z) * z[10]) / d; if (t < 0.05) continue; x = ro.x + rd.x * t - z[3]; y = ro.y + rd.y * t - z[7]; w = ro.z + rd.z * t - z[11];
        if (abs(x * z[0] + y * z[4] + w * z[8]) < cartes[i].l / 2 && abs(x * z[1] + y * z[5] + w * z[9]) < cartes[i].h / 2) return 'nd.portee';
      }
      return mieux;
    };
    /* un doigt sur l’écran de navigation : l’échelle suivante ; le tour fini, elle redevient automatique */
    var cartes = meta.ecrans.filter(function (e) { return e.nom === 'nd'; });
    c.appuyer = function (cle) {
      (parCle[cle] || []).forEach(function (i) { appui[i] = 1; ouvert[pieces[i].nom] = 1.5; }); if (cle !== 'nd.portee' || !don) return;
      if (choix === null) tour0 = auto; choix = ((choix === null ? auto : choix) + 1) % 5; if (choix === tour0) choix = null; echelle();
    };
    c.regler = function (cle, v) { locales[cle] = v; }; c.valeur = function (cle) { return lire(cle); };
    c.cles = function () { return Object.keys(parCle); };
    c.unites = function (n) { unites(n !== 'aviation'); };
    c.naviguer = function (n) { if (!n !== !don) tuiles.forEach(function (t) { t.cle = null; }); don = n || null; X.nav = don ? N : null; proches.r = 0; if (!don) { heure0 = null; echelle(); } };
    c.portee = function (i) { choix = typeof i === 'number' && ECHELLES[Math.floor(i)] ? Math.floor(i) : null; echelle(); };
    c.deplacer = function (dx, dz) { X.x -= dx; X.z -= dz; if (X.carte) X.carte = X.carte.map(function (l) { return { genre: l.genre, nom: l.nom, p: Array.prototype.map.call(l.p, function (v, i) { return v - (i % 2 ? dz : dx); }) }; }); };
    c.carte = function (l) { X.carte = l; }; c.plan = function (dep, arr) { X.depart = dep; X.but = arr; tuiles.forEach(function (t) { t.cle = null; }); };
    /*
     * Pose les images une à une. Avec un moteur de rendu (o.renderer), tout est déjà sur la carte graphique quand le joueur s’assied : relief et carte
     * d’ombre faits, écrans peints une première fois. Sinon, le premier rendu s’en charge.
     */
    c.installer = function (fic) {
      var r = o.renderer && o.renderer.initTexture ? o.renderer : null, i = 0;
      function suivante() {
        if (jete) return null; if (i >= images.length) return r ? finitions() : null;
        var n = i++, t = images[n]; if (!t || !fic[n + 1]) return suivante();
        return decoder(fic[n + 1], cotes[n]).then(function (im) {
          fic[n + 1] = null; if (jete) { if (im.close) im.close(); return null; }
          if (t === tCoul && deux) return deux.image(im, t.anisotropy).then(function (x) { if (jete) { x.dispose(); return null; } U.tCouleur.value = jette(x); octets += x.image.width * x.image.height * 2; return souffle(); });
          if (t === tMat) coteMat = im.width; remplir(t, im); if (r) r.initTexture(t); return souffle();
        }).then(suivante);
      }
      function finitions() {
        if (!eco) { aPart(r, relief); aPart(r, ombreVide); }
        return souffle().then(function () {
          if (jete) return null; c.maj(null, null, 0); premier = true; clarteVue = ventVu = false; X.capAvant = null; X.temps = X.taux = 0;
          r.initTexture(U.tVif.value); envoyer(r); return souffle();
        });
      }
      return Promise.resolve().then(suivante).then(function (x) { if (!jete && monde && monde.charge) monde.charge('poste', c.stats().texturesMo * 1048576); return x; });
    };
    c.stats = function () { var oct = octets; oct += (TO.vive.l * TO.vive.h + TO.lente.l * TO.lente.h) * 4 * ech * ech * (eco ? 1 : 1.333) + (cible ? nO * nO * 3 : 0); return { triangles: D.triangles, etiquettes: E.nombre * 2, sommets: D.sommets, appels: eco ? 4 : 5, pieces: np, texturesMo: Math.round(oct / 104857.6) / 10 }; };
    c.reglages = U; c.gain = function (g) { GAIN = g; };
    c.detruire = function () { if (!jete && monde && monde.charge) monde.charge('poste', 0); jete = true; if (grp.parent) grp.parent.remove(grp); images.forEach(function (t) { var im = t && t.image; if (im && im.close) im.close(); }); jeter.forEach(function (j) { if (j && j.dispose) j.dispose(); }); if (cible && cible.depthTexture) cible.depthTexture.dispose(); jeter.length = 0; };
    unites(o.unites !== 'aviation'); grp.updateMatrixWorld(true);
    return c;
  }

  /*
   * habitacle(c, camera) : le poste sous la forme qu’attend avion-modeles.js à la place de creerHabitacle.
   * camera = FICHES[id].camera (laissée intacte) ; rend {groupe, camera, triangles, maj(e, dt), unites, systemes, pilote, guide}.
   * Le jeu range dans systemes, pilote et guide ce que c.maj doit lire. fov + 8 : la caméra du jeu retire 8 degrés à celle du poste.
   */
  function habitacle(c, camera) {
    var o = c.oeil, p = o.place && abs(o.place.z - camera.pilote.z) < 0.6 ? o.place : camera.pilote, cam = {}, k,      /* place : l’œil du poste, à quelques centimètres de celui de la fiche */
      st = c.stats(), h; for (k in camera) cam[k] = camera[k];
    cam.pilote = { x: p.x, y: p.y, z: p.z, fov: o.fov + 8, tangage: o.tangage }; c.groupe.position.set(p.x - o.x, p.y - o.y, p.z - o.z);
    return h = { groupe: c.groupe, camera: cam, poste: c, triangles: st.triangles + st.etiquettes, unites: c.unites, systemes: null, pilote: null, guide: null, maj: function (e, dt) { c.maj(e, h.systemes, dt, h.pilote, h.guide); } };
  }

  GG.sim.cockpit = { creer: creer, habitacle: habitacle, AVIONS: AVIONS, FICHIERS: FICHIERS, COTES: COTES, ECRANS: ECRANS, deployer: deployer, preparerVitres: preparerVitres, eclairer: eclairer, auSoleil: auSoleil };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.cockpit;
})(typeof self !== 'undefined' ? self : globalThis);
