#!/usr/bin/env python3
"""Crampons : les roches, data/quad/nature/roches.bin et roches.webp (docs/JEU-QUAD.md, § 6.4).

    ATELIER=/chemin/de/travail python3 outils/quad/roches.py <étape>…      étapes, dans l’ordre : telecharger, sculpter, tailler, assembler, cuire, convertir, livrer, controle, rendus (ou « tout »)

Entrées : modèles de roches photographiées CC0 (Poly Haven), gardés dans ATELIER/matieres/src/modeles ; pour les roches sculptées, le relief de photographies CC0 (Poly Haven).
Sorties : roches.bin (paquet GGP1 : trois niveaux de détail par roche, et l’empreinte de hauteurs sur laquelle roule la physique) et roches.webp (planche grise de
2 048², quatre quarts : normale x, normale y, creux, hauteur).

Idées directrices
- Une roche de terrain est à demi enterrée. On coupe chaque bloc là où il est presque le plus large, on ferme le dessous à plat : aucun jour sous la pierre, et
  presque aucun triangle dépensé là où personne ne regarde.
- Personne n’a photographié pour nous une rhyolite fendue ni un lapiaz. Ces roches-là sont sculptées ici : des blocs fendus selon trois familles de plans, ou des lames
  debout que la pluie a cannelées ; le grain de leurs faces est le relief mesuré sur de vraies pierres.
- La silhouette d’abord : on réduit par fusion d’arêtes (erreur quadratique), puis on recale les sommets restants pour que le petit maillage passe au plus près de la
  vraie surface. Les niveaux 2 et 3 sont tirés du premier sans toucher à ses coordonnées d’image : une seule carte de normales sert aux trois.
- Tout le reste du relief est dans la carte de normales, cuite depuis le modèle photographié. Les normales des sommets sont celles qui laissent le moins de travail
  à la carte ; les mêmes, prolongées aux niveaux 2 et 3, évitent tout saut de lumière d’un niveau à l’autre.
- L’empreinte est ajustée au maillage livré, pas au modèle : la roue touche ce que l’on voit.

Repères : le calcul se fait en repère de Blender (z en haut) ; les fichiers sont dans celui du jeu (x à droite, y en haut, z vers l’arrière).
"""
import glob, heapq, json, os, struct, sys, time, zlib
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from matieres import BASE, DEPOT, aplatir, couche, dire, eteindre, fichiers, flou, lire, lisse, livrees, octet, poser, webp      # noqa: E402

MODELES, TRAVAIL, PLANCHES = os.path.join(BASE, 'src', 'modeles'), os.path.join(BASE, 'travail', 'roches'), os.path.join(BASE, 'planches')
SORTIE = os.path.join(DEPOT, 'data', 'quad', 'nature')
COTE, N = 1024, 32                          # côté d’un quart de planche ; empreinte N × N
CALCAIRE, RHYOLITE, GALETS = 0, 1, 4

# id, modèle de Poly Haven (rien : la roche est sculptée au chapitre 3), objet dans le modèle, plus grande largeur (m), étirement (x, y, z), lissage (0 : tel quel),
# part de la planche, triangles des trois niveaux
ROCHES = [
    ('lames-a', None, None, 0, 0, 0, 1.45, (1150, 360, 100)),
    ('lames-b', None, None, 0, 0, 0, 1.35, (1000, 320, 90)),
    ('lame', None, None, 0, 0, 0, 1., (760, 240, 70)),
    ('cassee', None, None, 0, 0, 0, 1.05, (800, 240, 70)),
    ('arrondie', 'moon_rock_02', 'moon_rock_02_LOD0', 1.4, (1, 1, .9), 0, .8, (680, 220, 70)),
    ('usee', 'rock_moss_set_02', 'rock_moss_set_02_rock13', 2.0, (1, 1, 1), 0, .95, (760, 230, 70)),
    ('dalle', 'rock_moss_set_02', 'rock_moss_set_02_rock10', 2.2, (1, 1, .62), 0, .85, (640, 200, 60)),
    ('marche', None, None, 0, 0, 0, 1.2, (820, 250, 70)),
    ('pilier', None, None, 0, 0, 0, 1.1, (740, 230, 70)),
    ('plaque', None, None, 0, 0, 0, 1., (680, 210, 60)),
    ('coin', None, None, 0, 0, 0, .9, (560, 180, 60)),
    ('chaos', None, None, 0, 0, 0, 1.25, (1000, 300, 80)),
    ('bloc', 'namaqualand_boulder_03', 'boulder_03_LOD0', 2.6, (1, 1, 1), 0, 1.05, (900, 260, 70)),
    ('galet-rond', 'namaqualand_boulders_01', 'namaqualand_rocks_01_a', .5, (1, 1, 1), 60, .5, (420, 150, 50)),
    ('galet-plat', 'namaqualand_stones_01', 'namaqualand_stones_01_d', .5, (1, 1, .8), 60, .5, (420, 150, 50)),
    ('galet-long', 'rock_moss_set_01', 'rock_moss_set_01_rock03', .6, (1, .8, .8), 60, .5, (420, 150, 50)),
]
# Les fiches livrées, dans l’ordre : (roche, nature). Le terrain tire une case au hasard, puis avance jusqu’à la première roche du pays : la part d’une fiche est l’écart qui la
# sépare de la précédente de même nature. Une roche peut donc servir deux fois, au même prix : le calcaire aussi casse en blocs. Les cases 2, 3 et 4 (arrondie, usée, dalle) sont
# nommées par les missions : elles ne bougent pas.
C, R, G = CALCAIRE, RHYOLITE, GALETS
FICHES = [('lames-a', C), ('marche', R), ('arrondie', C), ('usee', C), ('dalle', C), ('pilier', R), ('galet-rond', G), ('lames-b', C), ('plaque', R), ('cassee', C),
          ('bloc', R), ('coin', C), ('galet-plat', G), ('chaos', R), ('lame', C), ('coin', R), ('plaque', C), ('cassee', R), ('chaos', C), ('galet-long', G)]


# ======================================================================================================================= 1. téléchargement, lecture
def telecharger():
    for m in sorted({r[1] for r in ROCHES if r[1]}):
        d = os.path.join(MODELES, m)
        if glob.glob(d + '/*.gltf'):
            continue
        j = json.loads(lire('https://api.polyhaven.com/files/' + m))['gltf']['2k']['gltf']
        for nom, u in [(os.path.basename(j['url']), j['url'])] + [(k, v['url']) for k, v in j['include'].items()]:
            if '..' in nom or nom.startswith('/') or not u.startswith('https://dl.polyhaven.org/'):
                raise RuntimeError('fichier inattendu : ' + nom)
            poser(os.path.join(d, nom), lire(u))
        dire(m)
    for m in sorted({x[0] for x in RELIEFS.values()}):
        dire(m, len(fichiers(m)), 'cartes')


def silence(f, *a, **k):
    """Blender parle trop : on garde sa sortie pour soi"""
    sys.stdout.flush()
    garde, nul = os.dup(1), os.open(os.devnull, os.O_WRONLY)
    os.dup2(nul, 1)
    try:
        return f(*a, **k)
    finally:
        os.dup2(garde, 1)
        os.close(garde)
        os.close(nul)


def souder(v, t, uv=None):
    """un seul sommet par point de l’espace ; les coordonnées d’image restent aux coins des triangles"""
    k = np.round((v - v.min(0)) / (np.ptp(v, 0).max() * 1e-6)).astype(np.int64)
    _, i, j = np.unique(k, axis=0, return_index=True, return_inverse=True)
    t = j.reshape(-1)[t]
    ok = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])
    return v[i], t[ok], uv[ok] if uv is not None else None


def brut(modele, objet):
    """le modèle photographié : sommets soudés (m), triangles, coordonnées d’image par coin (v vers le haut)"""
    f = os.path.join(TRAVAIL, 'brut', objet + '.npz')
    if not os.path.exists(f):
        import bpy
        bpy.ops.wm.read_factory_settings(use_empty=True)
        silence(bpy.ops.import_scene.gltf, filepath=glob.glob(os.path.join(MODELES, modele, '*.gltf'))[0])
        o = bpy.context.scene.objects[objet]
        m = o.data
        m.calc_loop_triangles()
        v, t, l, u = np.empty(len(m.vertices) * 3), np.empty(len(m.loop_triangles) * 3, int), np.empty(len(m.loop_triangles) * 3, int), np.empty(len(m.loops) * 2)
        m.vertices.foreach_get('co', v)
        m.loop_triangles.foreach_get('vertices', t)
        m.loop_triangles.foreach_get('loops', l)
        m.uv_layers[0].data.foreach_get('uv', u)
        M = np.array(o.matrix_world)
        v, t, u = souder(v.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3], t.reshape(-1, 3), u.reshape(-1, 2)[l].reshape(-1, 3, 2))
        os.makedirs(os.path.dirname(f), exist_ok=True)
        np.savez_compressed(f, v=v.astype(np.float32), t=t.astype(np.int32), uv=u.astype(np.float32))
    d = np.load(f)
    return d['v'].astype(float), d['t'].astype(int), d['uv'].astype(float)


# ======================================================================================================================= 2. outils de maillage
def normees(a): return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-20)
def faces(v, t): return np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])                 # normale × double aire


def normales(v, t):
    n, f = np.zeros_like(v), faces(v, t)
    for k in range(3):
        np.add.at(n, t[:, k], f)
    return normees(n)


def laplacien(v, t):
    from scipy.sparse import coo_matrix, diags
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    a = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (len(v), len(v))).tocsr()
    a = ((a + a.T) > 0).astype(float)
    return diags(np.asarray(a.sum(1)).ravel()) - a, a


def polir(v, t, force):
    """une pierre roulée par la rivière : lissage implicite, qui ôte arêtes et creux et garde le galbe"""
    from scipy.sparse import eye
    from scipy.sparse.linalg import splu
    L, a = laplacien(v, t)
    d = np.asarray(a.sum(1)).ravel()
    from scipy.sparse import diags
    s = splu((eye(len(v)) + force * len(v) / 4000 * diags(1 / d) @ L).tocsc())
    for _ in range(3):
        v = s.solve(v)
    return v


def controle_ferme(t):
    """vrai si chaque arête a exactement deux faces, de sens contraires"""
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    k = e[:, 0] * (t.max() + 1) + e[:, 1]
    r = e[:, 1] * (t.max() + 1) + e[:, 0]
    return len(np.unique(k)) == len(k) and np.array_equal(np.sort(k), np.sort(r))


def couper(v, t, z):
    """garde ce qui dépasse le plan de hauteur z et ferme le dessous"""
    import bmesh, bpy
    me = bpy.data.meshes.new('c')
    me.from_pydata(v.tolist(), [], t.tolist())
    b = bmesh.new()
    b.from_mesh(me)
    bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], dist=1e-7, plane_co=(0, 0, z), plane_no=(0, 0, 1), clear_inner=True)
    bord = [e for e in b.edges if e.is_boundary]
    bmesh.ops.holes_fill(b, edges=bord, sides=0)
    bmesh.ops.triangulate(b, faces=[f for f in b.faces if len(f.verts) > 3])
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    # une seule pièce : la plus grosse
    b.verts.ensure_lookup_table()
    vus, groupes = set(), []
    for s in b.verts:
        if s in vus:
            continue
        pile, g = [s], []
        vus.add(s)
        while pile:
            x = pile.pop()
            g.append(x)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y not in vus:
                    vus.add(y)
                    pile.append(y)
        groupes.append(g)
    groupes.sort(key=len)
    for g in groupes[:-1]:
        bmesh.ops.delete(b, geom=g, context='VERTS')
    b.verts.index_update()
    v2, t2 = np.array([x.co[:] for x in b.verts]), np.array([[x.index for x in f.verts] for f in b.faces])
    b.free()
    bpy.data.meshes.remove(me)
    return v2, t2


def reduire_vite(v, t, n):
    """première réduction, par Blender : de cent mille à quelques milliers de triangles"""
    import bpy
    if len(t) <= n:
        return v, t
    me = bpy.data.meshes.new('d')
    me.from_pydata(v.tolist(), [], t.tolist())
    o = bpy.data.objects.new('d', me)
    bpy.context.scene.collection.objects.link(o)
    m = o.modifiers.new('d', 'DECIMATE')
    m.ratio, m.use_collapse_triangulate = n / len(t), True
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    r = e.to_mesh()
    r.calc_loop_triangles()
    v2, t2 = np.empty(len(r.vertices) * 3), np.empty(len(r.loop_triangles) * 3, int)
    r.vertices.foreach_get('co', v2)
    r.loop_triangles.foreach_get('vertices', t2)
    e.to_mesh_clear()
    bpy.data.objects.remove(o)
    v2, t2, _ = souder(v2.reshape(-1, 3), t2.reshape(-1, 3))
    return v2, t2


def fusionner(v, t, but, poids, uv=None):
    """
    Réduit à « but » triangles par fusion d’arêtes, la moins coûteuse d’abord (erreur quadratique). Le maillage reste fermé ; aucune face ne se retourne.
    Sans uv : le point de fusion est le meilleur possible. Avec uv (indices de coordonnées d’image par coin, et leur table) : un sommet rejoint son voisin, qui ne bouge
    pas et garde ses coordonnées ; sur une couture, on ne glisse que le long de la couture ; là où trois îles se touchent, rien ne bouge.
    « poids » : importance de chaque sommet (le dessous enterré compte peu).
    """
    V = [tuple(p) for p in v.tolist()]
    T = [list(f) for f in t.tolist()]
    W = [list(f) for f in uv[0].tolist()] if uv is not None else None
    U = uv[1].tolist() if uv is not None else None
    F = [set() for _ in V]
    for k, f in enumerate(T):
        for i in f:
            F[i].add(k)
    n = faces(v, t)
    a = np.linalg.norm(n, axis=1)
    m = n / np.maximum(a, 1e-20)[:, None]
    p = np.column_stack([m, -(m * v[t[:, 0]]).sum(1)])
    q = np.einsum('fi,fj->fij', p, p) * (a * poids[t].mean(1))[:, None, None]
    Q = np.zeros((len(v), 4, 4))
    for k in range(3):
        np.add.at(Q, t[:, k], q)
    ij = [(0, 0), (0, 1), (0, 2), (0, 3), (1, 1), (1, 2), (1, 3), (2, 2), (2, 3), (3, 3)]
    Q = [tuple(r) for r in np.stack([Q[:, i, j] for i, j in ij], 1).tolist()]
    echelle = float(np.ptp(v, 0).max())
    densite = None
    if uv is not None:                                                         # mètres par unité d’image, pour compter en mètres ce que perd une couture
        x = uv[1][uv[0]]
        densite = float(np.sqrt(a.sum() / 2 / np.abs(aire_uv(x)).sum()))

    def erreur(q, x, y, z):
        return (q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9])

    def voisins(i):
        s = set()
        for k in F[i]:
            s.update(T[k])
        s.discard(i)
        return s

    def coins(i):
        return {W[k][T[k].index(i)] for k in F[i]}

    def retourne(i, j, x, sauf):
        """une face de i, sauf celles de l’arête, se retourne-t-elle quand i vient en x ?"""
        for k in F[i]:
            if k in sauf:
                continue
            f = T[k]
            c = f.index(i)
            b, d = V[f[(c + 1) % 3]], V[f[(c + 2) % 3]]
            o = V[i]
            ax, ay, az, bx, by, bz = b[0] - o[0], b[1] - o[1], b[2] - o[2], d[0] - o[0], d[1] - o[1], d[2] - o[2]
            n0 = (ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)
            ax, ay, az, bx, by, bz = b[0] - x[0], b[1] - x[1], b[2] - x[2], d[0] - x[0], d[1] - x[1], d[2] - x[2]
            n1 = (ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)
            l0, l1 = sum(e * e for e in n0) ** .5, sum(e * e for e in n1) ** .5
            if n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < .25 * l0 * l1 or l1 < 1e-9 * echelle * echelle:
                return True
            # pas d’aiguille
            g = max((b[0] - d[0]) ** 2 + (b[1] - d[1]) ** 2 + (b[2] - d[2]) ** 2, ax * ax + ay * ay + az * az, bx * bx + by * by + bz * bz)
            if l1 < .07 * g and l1 / g < .5 * l0 / max(1e-20, max((b[0] - d[0]) ** 2 + (b[1] - d[1]) ** 2 + (b[2] - d[2]) ** 2, (b[0] - o[0]) ** 2 + (b[1] - o[1]) ** 2 + (b[2] - o[2]) ** 2)):
                return True
        return False

    def passage(i, j):
        """nouveaux coins de l’image quand i rejoint j : {ancien: nouveau}, et le prix de la couture ; ou None si c’est interdit"""
        k = [k for k in F[i] if j in T[k]]
        if len(k) != 2:
            return None
        a = [W[x][T[x].index(i)] for x in k]
        b = [W[x][T[x].index(j)] for x in k]
        c = coins(i)
        if len(c) == 1:
            return ({a[0]: b[0]}, 0.) if b[0] == b[1] else None
        if len(c) != 2 or a[0] == a[1] or b[0] == b[1]:
            return None
        # l’autre bout de la couture : i doit être presque sur la droite qui le joint à j
        prix = 0.
        for s in voisins(i):
            if s == j:
                continue
            h = [x for x in F[i] if s in T[x]]
            if len(h) == 2 and W[h[0]][T[h[0]].index(i)] != W[h[1]][T[h[1]].index(i)]:
                for x in h:
                    w = W[x][T[x].index(i)]
                    y = dict(zip(a, b)).get(w)
                    if y is None:
                        return None
                    p0, p1, p2 = U[W[x][T[x].index(s)]], U[y], U[w]
                    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
                    l = (dx * dx + dy * dy) ** .5
                    e = abs((p2[0] - p0[0]) * dy - (p2[1] - p0[1]) * dx) / l if l > 1e-9 else 1.
                    prix += (e * densite) ** 2 * (l * densite) ** 2 * .5
        return dict(zip(a, b)), prix

    def image_retournee(i, table, sauf):
        for k in F[i]:
            if k in sauf:
                continue
            w = W[k]
            c = T[k].index(i)
            p, q, o, r = U[w[(c + 1) % 3]], U[w[(c + 2) % 3]], U[w[c]], U[table[w[c]]]
            s0 = (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
            s1 = (p[0] - r[0]) * (q[1] - r[1]) - (p[1] - r[1]) * (q[0] - r[0])
            if s0 * s1 <= 0 or abs(s1) < .02 * abs(s0):
                return True
        return False

    def prix(i, j):
        """→ (coût, i, j, point, table) : i disparaît, j reste au point donné"""
        q = tuple(x + y for x, y in zip(Q[i], Q[j]))
        if W is None:
            a, b, c, d, e, f, g, h, k = q[0], q[1], q[2], q[4], q[5], q[7], q[3], q[6], q[8]
            det = a * (d * f - e * e) - b * (b * f - e * c) + c * (b * e - d * c)
            A, B = V[i], V[j]
            M = tuple((x + y) / 2 for x, y in zip(A, B))
            choix = [A, B, M]
            if abs(det) > 1e-9 * (abs(a) + abs(d) + abs(f)) ** 3:
                x = -(g * (d * f - e * e) - b * (h * f - e * k) + c * (h * e - d * k)) / det
                y = -(a * (h * f - e * k) - g * (b * f - e * c) + c * (b * k - h * c)) / det
                z = -(a * (d * k - h * e) - b * (b * k - h * c) + g * (b * e - d * c)) / det
                l = sum((s - r) ** 2 for s, r in zip(A, B))
                if (x - M[0]) ** 2 + (y - M[1]) ** 2 + (z - M[2]) ** 2 < 2.25 * l:
                    choix = [(x, y, z)]
            r = min((erreur(q, *p), p) for p in choix)
            l = sum((s - u) ** 2 for s, u in zip(A, B))
            return max(r[0], 0) + 1e-7 * l * l, i, j, r[1], None
        meilleur = None
        for x, y in ((i, j), (j, i)):
            g = passage(x, y)
            if g is None:
                continue
            e = max(erreur(q, *V[y]), 0) + g[1] + 1e-7 * sum((s - u) ** 2 for s, u in zip(V[x], V[y])) ** 2
            if meilleur is None or e < meilleur[0]:
                meilleur = (e, x, y, V[y], g[0])
        return meilleur

    age = [0] * len(V)
    tas = []

    def proposer(i, j):
        r = prix(i, j)
        if r:
            heapq.heappush(tas, (r[0], r[1], r[2], age[r[1]], age[r[2]], r[3]))

    for i in range(len(V)):
        for j in voisins(i):
            if i < j:
                proposer(i, j)
    reste = len(T)
    vivant = [True] * len(V)
    while reste > but and tas:
        c, i, j, ai, aj, p = heapq.heappop(tas)
        if not (vivant[i] and vivant[j]) or age[i] != ai or age[j] != aj:
            continue
        sauf = [k for k in F[i] if j in T[k]]
        if len(sauf) != 2 or len(voisins(i) & voisins(j)) != 2 or len(voisins(i)) + len(voisins(j)) < 8:
            continue
        table = None
        if W is not None:
            g = passage(i, j)
            if g is None or image_retournee(i, g[0], sauf):
                continue
            table = g[0]
        if retourne(i, j, p, sauf) or (W is None and retourne(j, i, p, sauf)):
            continue
        for k in sauf:
            for x in T[k]:
                F[x].discard(k)
            T[k] = None
        reste -= 2
        for k in F[i]:
            c = T[k].index(i)
            T[k][c] = j
            if W is not None:
                W[k][c] = table[W[k][c]]
            F[j].add(k)
        F[i] = set()
        vivant[i] = False
        V[j] = p
        Q[j] = tuple(x + y for x, y in zip(Q[i], Q[j]))
        autour = voisins(j)
        age[j] += 1
        for x in autour:
            age[x] += 1
        vu = set()
        for x in autour | {j}:
            for y in voisins(x):
                e = (min(x, y), max(x, y))
                if e not in vu:
                    vu.add(e)
                    proposer(*e)
    garde = [k for k in range(len(T)) if T[k] is not None]
    t2 = np.array([T[k] for k in garde])
    u, r = np.unique(t2, return_inverse=True)
    v2, t2 = np.array([V[i] for i in u]), r.reshape(-1, 3)
    return v2, t2, u, (np.array([W[k] for k in garde]) if W is not None else None)


def semer(v, t, n, graine=1):
    """n points au hasard sur la surface, à densité égale → points, normales des faces"""
    h, f = np.random.default_rng(graine), faces(v, t)
    a = np.linalg.norm(f, axis=1)
    k = h.choice(len(t), n, p=a / a.sum())
    r, s = np.sqrt(h.random(n)), h.random(n)
    return v[t[k, 0]] * (1 - r)[:, None] + v[t[k, 1]] * (r * (1 - s))[:, None] + v[t[k, 2]] * (r * s)[:, None], normees(f[k])


def plus_pres(v, t, p):
    """pour chaque point p : le point le plus proche de la surface (v, t), son triangle, sa distance"""
    import bpy                                                                 # noqa: F401  (mathutils n’existe qu’avec lui)
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    b = BVHTree.FromPolygons(v.tolist(), t.tolist())
    r = [b.find_nearest(Vector(x)) for x in p.tolist()]
    return np.array([x[0][:] for x in r]), np.array([x[2] for x in r]), np.array([x[3] for x in r])


def bary(v, t, k, p):
    a, b, c = (v[t[k, i]] for i in range(3))
    e, f, g = b - a, c - a, p - a
    d00, d01, d11, d20, d21 = (e * e).sum(1), (e * f).sum(1), (f * f).sum(1), (g * e).sum(1), (g * f).sum(1)
    d = np.maximum(d00 * d11 - d01 * d01, 1e-20)
    x, y = (d11 * d20 - d01 * d21) / d, (d00 * d21 - d01 * d20) / d
    return np.stack([1 - x - y, x, y], 1)


def recaler(v, t, V, T, bas, tours=5, n=9000, raideur=.02):
    """déplace les sommets du petit maillage (v, t) pour que ses faces passent au plus près de la surface fine (V, T) : moindres carrés, à la normale près"""
    from scipy.sparse import coo_matrix, eye, vstack
    from scipy.sparse.linalg import spsolve
    P, _ = semer(V, T, n)
    P = P[P[:, 2] > bas + 1e-4 * np.ptp(V[:, 2])]
    v = v.copy()
    fixe = v[:, 2] <= bas + 1e-6
    for k in range(tours):
        q, f, d = plus_pres(v, t, P)
        w = bary(v, t, f, q)
        m = d < 4 * np.median(d) + 1e-9
        i = np.repeat(np.arange(m.sum()), 3)
        A = coo_matrix((w[m].ravel(), (i, t[f[m]].ravel())), (m.sum(), len(v))).tocsr()
        L, a = laplacien(v, t)
        r = raideur * len(P) / len(v)
        M = (A.T @ A + r * eye(len(v)) + .3 * r * L.T @ L).tocsc()
        x = spsolve(M, A.T @ (P[m] - A @ v) )
        x[fixe, 2] = 0
        u = v + x
        u[:, 2] = np.maximum(u[:, 2], bas)
        for _ in range(4):                                                     # une face qui se retourne : ses sommets avancent moins
            f0, f1 = faces(v, t), faces(u, t)
            pb = (f0 * f1).sum(1) < .3 * np.linalg.norm(f0, axis=1) * np.linalg.norm(f1, axis=1)
            if not pb.any():
                break
            s = np.unique(t[pb])
            u[s] = v[s] + (u[s] - v[s]) * .3
        else:
            s = np.unique(t[pb])
            u[s] = v[s]
        v = u
    return v


# ======================================================================================================================= 3. la sculpture : les roches que personne n’a photographiées
# le grain des faces : (photographie de Poly Haven, largeur du carreau en m) ; seul leur relief sert
RELIEFS = {'fendue': ('rock_boulder_cracked', 1.5), 'grenue': ('rock_pitted_mossy', 1.6), 'lisse': ('rock_08', 1.6), 'rongee': ('coral_mud_01', 1.8), 'mur': ('rock_2', 1.6)}
_relief = {}


def relief(nom):
    """hauteurs photographiées (m), raccordables, sans leurs grandes bosses → (tableau, largeur du carreau)"""
    if nom not in _relief:
        m = aplatir(eteindre(couche(*RELIEFS[nom])), (1, 1, 1, .8, .4, .1, 0))
        _relief[nom] = ((m.h - m.h.mean()).astype(np.float32), RELIEFS[nom][1])
    return _relief[nom]


def lue(p, u, v):
    """la hauteur au point (u, v) en mètres"""
    h, t = p
    n = h.shape[0]
    x, y = (np.asarray(u, np.float32) / t * n) % n, (np.asarray(v, np.float32) / t * n) % n
    i, j = x.astype(np.int32), y.astype(np.int32)
    a, b = x - i, y - j
    i, j = i % n, j % n
    k, l = (i + 1) % n, (j + 1) % n
    return (h[j, i] * (1 - a) + h[j, k] * a) * (1 - b) + (h[l, i] * (1 - a) + h[l, k] * a) * b


def bruit3(P, echelle, graine, octaves=1):
    """bruit doux dans l’espace, à peu près entre −1 et 1"""
    s = 0.
    for o in range(octaves):
        L = np.random.default_rng(graine + 97 * o).uniform(-1, 1, (16, 16, 16)).astype(np.float32)
        q = P / (echelle / 2 ** o) + np.float32(3.7 * o)
        i = np.floor(q).astype(np.int32)
        f = (q - i).astype(np.float32)
        f = f * f * (3 - 2 * f)
        i &= 15
        j = (i + 1) & 15
        X, Y, Z, x, y, z = i[..., 0], i[..., 1], i[..., 2], j[..., 0], j[..., 1], j[..., 2]
        a, b, c = f[..., 0], f[..., 1], f[..., 2]
        g = lambda k, l: L[X, k, l] * (1 - a) + L[x, k, l] * a
        s = s + ((g(Y, Z) * (1 - b) + g(y, Z) * b) * (1 - c) + (g(Y, z) * (1 - b) + g(y, z) * b) * c) * .55 ** o
    return s * 1.5


def smax(a, b, k): return np.maximum(a, b) + np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k)
def smin(a, b, k): return np.minimum(a, b) - np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k)


def euler(S):
    """nombre d’Euler d’un solide de petits cubes : 1 pour une pièce pleine, un de moins par anse"""
    S = np.pad(S, 1)
    d = lambda A, k: np.take(A, range(1, A.shape[k]), k) | np.take(A, range(A.shape[k] - 1), k)
    f = [d(S, k) for k in range(3)]
    e = [d(f[0], 1), d(f[1], 2), d(f[2], 0)]
    return int(d(e[0], 2).sum()) - sum(int(x.sum()) for x in e) + sum(int(x.sum()) for x in f) - int(S.sum())


def remplir(D, F, pas, flou_):
    """met les points F dedans, à leur vraie profondeur, et adoucit la reprise"""
    from scipy import ndimage
    if F.any():
        D[F] = -pas * (ndimage.distance_transform_edt((D < 0) | F)[F] - .5)
        m = ndimage.binary_dilation(F, iterations=2)
        D[m] = ndimage.gaussian_filter(D, flou_)[m]
        D[F] = np.minimum(D[F], -.15 * pas)                                    # sans rien rouvrir


def boucher(D, pas):
    """les fenêtres percées au travers d’une lame coûtent trop de triangles : on essaie des bouchons, du plus plat au plus petit, et l’on pose ceux, et ceux-là seulement, qui ôtent une anse"""
    from scipy import ndimage
    S = D < 0
    pose = np.zeros(S.shape, bool)
    for k in (20, 13, 9, 6.5, 4.5, 3, 2):
        if euler(S) >= 1:
            break
        P = np.pad(S, 22)                                                      # fermeture par une boule de rayon k : une boule large n’entre guère dans une fenêtre, elle la bouche à plat
        F = (ndimage.distance_transform_edt(ndimage.distance_transform_edt(~P) <= k) > k)[22:-22, 22:-22, 22:-22] & ~S
        F[:2], F[-2:], F[:, :2], F[:, -2:], F[:, :, :2], F[:, :, -2:] = (False,) * 6
        q, n = ndimage.label(F)
        for i, b in enumerate(ndimage.find_objects(q)):
            b = tuple(slice(max(x.start - 2, 0), x.stop + 2) for x in b)
            m = q[b] == i + 1
            if m.sum() < 5000 and euler(S[b] | m) > euler(S[b]):
                S[b] |= m
                pose[b] |= m
    remplir(D, pose, pas, 1.)


def epurer(D, pas):
    """avant de tirer la surface : ni jour plus fin que le filet, ni miette, ni bulle, ni contact par une seule arête ou un seul coin. Le maillage sera fermé, chaque arête à deux faces"""
    from scipy import ndimage
    S = D < 0
    F = ndimage.binary_closing(S, ndimage.generate_binary_structure(3, 1), iterations=2) & ~S
    F[:2], F[-2:], F[:, :2], F[:, -2:], F[:, :, :2], F[:, :, -2:] = (False,) * 6
    remplir(D, F, pas, .8)
    for tour in range(4):
        if tour == 1:
            boucher(D, pas)
        q, n = ndimage.label(D < 0)
        if n > 1:
            D[(q > 0) & (q != 1 + np.argmax(np.bincount(q.ravel())[1:]))] = .5 * pas
        q, n = ndimage.label(D >= 0)
        if n > 1:
            D[(q > 0) & (q != q[0, 0, 0])] = -.5 * pas
        neuf = 0
        for _ in range(80):
            S, plus = D < 0, np.zeros(D.shape, bool)
            for a, b in ((0, 1), (0, 2), (1, 2)):                              # quatre points en carré, deux dedans en diagonale : on bouche celui qui est le plus près de l’être
                k = [[tuple(slice(i, D.shape[c] - 1 + i) if c == a else slice(j, D.shape[c] - 1 + j) if c == b else slice(None) for c in range(3)) for j in (0, 1)] for i in (0, 1)]
                for (i, j), (u, v) in ((((0, 0), (1, 1)), ((0, 1), (1, 0))), (((0, 1), (1, 0)), ((0, 0), (1, 1)))):
                    i, j, u, v = (k[x[0]][x[1]] for x in (i, j, u, v))
                    x = S[i] & S[j] & ~S[u] & ~S[v]
                    if x.any():
                        plus[u] |= x & (D[u] <= D[v])
                        plus[v] |= x & (D[u] > D[v])
            C = lambda i, j, k: tuple(slice(x, D.shape[c] - 1 + x) for c, x in enumerate((i, j, k)))
            for i, j, k in ((0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1)):      # huit points en cube, deux coins opposés seuls dedans, ou seuls dehors
                n = sum(S[C(x, y, z)].astype(np.int8) for x in (0, 1) for y in (0, 1) for z in (0, 1))
                o, p = C(i, j, k), C(1 - i, 1 - j, 1 - k)
                x = (n == 2) & S[o] & S[p]
                if x.any():
                    plus[C(1 - i, j, k)] |= x
                    plus[C(1 - i, 1 - j, k)] |= x
                plus[o] |= (n == 6) & ~S[o] & ~S[p]
            if not plus.any():
                break
            D[plus] = -.25 * pas
            neuf += int(plus.sum())
        if tour and not neuf:
            break


def filet(f, boite, pas):
    """la surface f = 0 (dedans : f < 0) dans une boîte (x0, y0, z0, x1, y1, z1) → sommets, triangles ; f est lue au large d’abord, puis de près là où passe la surface"""
    from scipy.ndimage import map_coordinates
    lo, hi = np.array(boite[:3], np.float32), np.array(boite[3:], np.float32)
    n, gros = np.ceil((hi - lo) / pas).astype(int) + 1, 4
    ax = [lo[k] + pas * np.arange(n[k], dtype=np.float32) for k in range(3)]
    large = f(np.stack(np.meshgrid(*[lo[k] + gros * pas * np.arange(n[k] // gros + 2, dtype=np.float32) for k in range(3)], indexing='ij'), -1))
    D = np.empty(n, np.float32)
    for i in range(0, n[0], 32):                                               # par tranches : la mémoire reste petite
        P = np.stack(np.meshgrid(ax[0][i:i + 32], ax[1], ax[2], indexing='ij'), -1)
        d = map_coordinates(large, [(P[..., k] - lo[k]) / (gros * pas) for k in range(3)], order=1)
        m = np.abs(d) < gros * pas * 1.2 + .05
        d[m] = f(P[m])
        D[i:i + 32] = d
    for k in range(3):                                                         # rien ne touche le bord : la surface est fermée
        s = [slice(None)] * 3
        for e in (slice(0, 2), slice(-2, None)):
            s[k] = e
            D[tuple(s)] = np.maximum(D[tuple(s)], .5 * pas)
    epurer(D, pas)
    S = D < 0
    # un sommet par case traversée, à la moyenne des points où ses arêtes percent la surface
    c = tuple(np.array(n) - 1)
    somme, compte = np.zeros(c + (3,), np.float32), np.zeros(c, np.float32)
    coupe = lambda A, d, x: A[tuple(slice(x[k], A.shape[k] - (d[k] - x[k])) for k in range(3))]
    for k in range(3):
        e = [0, 0, 0]
        e[k] = 1
        A, B = coupe(D, e, (0, 0, 0)), coupe(D, e, e)
        t = np.where((A < 0) != (B < 0), A / np.where(np.abs(A - B) < 1e-12, 1, A - B), -1)
        a, b = [x for x in range(3) if x != k]
        for da in (0, 1):
            for db in (0, 1):
                s = [slice(None)] * 3
                s[a], s[b] = slice(da, da + c[a]), slice(db, db + c[b])
                u = t[tuple(s)]
                m = u >= 0
                compte += m
                somme[..., k] += np.where(m, u, 0)
                somme[..., a] += np.where(m, da, 0)
                somme[..., b] += np.where(m, db, 0)
    plein = compte > 0
    num = np.full(c, -1, np.int64)
    num[plein] = np.arange(plein.sum())
    I = np.argwhere(plein).astype(np.float32)
    v = lo + pas * (I + somme[plein] / compte[plein][:, None])
    T = []
    for k in range(3):                                                         # une face par arête traversée
        a, b = [(1, 2), (2, 0), (0, 1)][k]
        s0, s1 = [slice(1, -1)] * 3, [slice(1, -1)] * 3
        s0[k], s1[k] = slice(0, -1), slice(1, None)
        x = S[tuple(s0)] != S[tuple(s1)]
        w = np.argwhere(x)
        dedans = S[tuple(s0)][x]
        w[:, [i for i in range(3) if i != k]] += 1
        g = []
        for da, db in ((0, 0), (1, 0), (1, 1), (0, 1)):
            z = w.copy()
            z[:, a] -= da
            z[:, b] -= db
            g.append(num[z[:, 0], z[:, 1], z[:, 2]])
        g = np.stack(g, 1)
        g[~dedans] = g[~dedans][:, ::-1]
        T += [g[:, [0, 1, 2]], g[:, [0, 2, 3]]]
    return v.astype(float), np.concatenate(T)


# ------------------------------------------------------------------------------------------------- les blocs fendus
class Bloc:
    """
    Un bloc de demi-côtés h, centré en c, tourné de rot (degrés), fendu selon trois familles de plans presque perpendiculaires ; aucune face n’est tout à fait d’équerre. « eclats » :
    nombre de coins et d’arêtes partis. reliefs : (photo, force, écailles en m) des trois familles ; arete : (mini, maxi) de l’arrondi ; coins : grands pans coupés (direction, distance au centre).
    """
    def __init__(o, c, h, rot, reliefs, graine=0, eclats=6, jeu=7, arete=(.002, .014), coins=(), ebreche=.018):
        o.c, o.R, o.arr, o.g, o.eb = np.array(c, np.float32), tourne(rot).astype(np.float32), arete, graine, ebreche
        r, h, F = np.random.default_rng(graine), np.array(h, float), []
        ajoute = lambda m, d, rel: F.append((np.array(m) / np.linalg.norm(m), d, rel, r.uniform(0, 5, 2), r.uniform(0, 6.28)))
        for k in range(3):
            for s in (-1, 1):
                m = r.normal(0, np.tan(np.radians(jeu)), 3)
                m[k] = s
                ajoute(m, h[k] * r.uniform(.93, 1.04), reliefs[k])
        for m, d in coins:
            ajoute(m, d, reliefs[int(r.integers(3))])
        for _ in range(eclats):                                                # un coin (trois faces) ou une arête (deux)
            m = r.choice((-1, 1), 3) * r.uniform(.35, 1, 3)
            m[2] = abs(m[2]) if r.random() < .75 else m[2]
            if r.random() < .5:
                m[r.integers(2)] *= .12
            m = m / h
            m /= np.linalg.norm(m)
            ajoute(m, float(np.abs(m) @ h) - r.uniform(.05, .26) * h.min(), reliefs[0])
        o.F = F

    def __call__(o, P):
        q = (P - o.c) @ o.R
        d, e = np.full(q.shape[:-1], -9., np.float32), np.full(q.shape[:-1], -9., np.float32)
        rho = o.arr[0] + (o.arr[1] - o.arr[0]) * np.clip(.4 + .8 * bruit3(P, .25, o.g + 5), 0, 1) ** 2
        for i, (m, off, (p, force, ecaille), dec, sens) in enumerate(o.F):
            u = np.cross(m, (.31, .52, .80))
            u /= np.linalg.norm(u)
            w = np.cross(m, u)
            x = q @ m.astype(np.float32) - np.float32(off)
            pres = np.abs(x) < .14
            Q = q[pres]
            a, b = Q @ u.astype(np.float32), Q @ w.astype(np.float32)
            z = force * lue(p, a + dec[0], b + dec[1]) + .010 * bruit3(Q, .34, o.g + 11 + i)
            if ecaille:                                                        # la cassure en échelons : de petites marches toutes tournées du même côté
                t = (a * np.cos(sens) + b * np.sin(sens)) / .19 + .75 * bruit3(Q, .42, o.g + 40 + i) + .16 * bruit3(Q, .07, o.g + 50 + i) + 40
                k = t - np.floor(t)
                z = z + ecaille * (k * (1 - lisse(.91, 1., k)) - .40) * np.clip(.60 + bruit3(Q, .45, o.g + 60 + i), 0, 1.3)
            x[pres] -= z
            e = np.maximum(e, np.minimum(d, x))
            d = smax(d, x, rho)
        if o.eb:                                                               # des ébréchures le long des arêtes
            m = (d - e < .05) & (np.abs(d) < .06)
            Q = P[m]
            d[m] += o.eb * (1 - (d[m] - e[m]) / .05) * np.clip(bruit3(Q, .09, o.g + 80) + .7 * bruit3(Q, .035, o.g + 81) - .15, 0, 1.2)
        return d


def massif(blocs, joints=(), rot=(0, 0, 0), graine=0):
    """des blocs du même massif ; joints : fentes ouvertes par endroits (famille de plans, position, largeur)"""
    R = tourne(rot).astype(np.float32)

    def f(P):
        d = blocs[0](P)
        for b in blocs[1:]:
            d = np.minimum(d, b(P))
        m = np.abs(d) < .13
        if joints and m.any():
            Q, x = P[m], d[m]
            q = Q @ R
            for k, o, l in joints:
                ouvert = np.clip(1.2 * bruit3(Q, .42, graine + 31 + k) + .45, 0, 1)
                g = np.abs(q[..., k] - o + .035 * bruit3(Q, .38, graine + k) + .008 * bruit3(Q, .08, graine + 9 + k)) / (1.6 * l)
                x = x + (.012 + 2.6 * l * ouvert) * np.clip(1 - g, 0, 1)        # une entaille en V : son bord reste vif, son fond se perd
            d[m] = x
        return d
    return f


# ------------------------------------------------------------------------------------------------- le lapiaz
class Lame:
    """
    Un feuillet de calcaire debout : long de 2 × l, haut de H, épais de e au pied ; cap : direction de la fente, penche : inclinaison (degrés). Sa crête est un tranchant irrégulier ; la
    pluie y creuse des cannelures au fond rond, aux arêtes vives, qui se perdent vers le bas ; un ou deux joints de strate le ceinturent.
    """
    def __init__(o, x, y, l, H, e, cap, penche, graine, creux=.022, large=.06):
        o.x, o.y, o.l, o.H, o.e, o.cap, o.pen, o.g, o.creux, o.large = x, y, l, H, e, np.radians(cap), np.tan(np.radians(penche)), graine, creux, large
        r = np.random.default_rng(graine)
        n = max(7, int(round(2.2 * l / .13)))
        o.cu = np.linspace(-1.1, 1.1, n)
        o.ch = 1 - np.abs(o.cu + r.uniform(-.25, .25)).clip(0, 1.2) ** 3 * r.uniform(.16, .36) + r.normal(0, .035, n) - .12 * (r.random(n) < .22)
        for _ in range(3):                                                     # une crête en dents, jamais une corne
            for a, b in ((0, 1), (1, 0)):
                o.ch[a:][:n - 1] = np.minimum(o.ch[a:][:n - 1], o.ch[b:][:n - 1] + .20 / H)
        o.f, o.p = np.cumsum(r.uniform(.45, 1.7, 90)) * large, r.uniform(.35, 1.25, 90)
        o.st = r.uniform(.2, .75, 2) * H

    def __call__(o, P):
        c, s = np.cos(o.cap), np.sin(o.cap)
        X, Y, Z = P[..., 0] - o.x, P[..., 1] - o.y, P[..., 2]
        u, t = X * c + Y * s, -X * s + Y * c - Z * o.pen
        t = t + .055 * bruit3(P, .75, o.g + 1) + .022 * bruit3(P, .28, o.g + 2)
        x = (u / o.l + 1.1) / 2.2 * (len(o.cu) - 1)
        i = np.clip(np.floor(x), 0, len(o.cu) - 2).astype(int)
        k = lisse(0, 1, x - i)
        H = (o.H * (o.ch[i] * (1 - k) + o.ch[i + 1] * k)).astype(np.float32)
        z = np.clip(Z / np.maximum(H, .05), -.5, 3)
        k = np.clip(1 - z, 0, 1.6)
        w = o.e / 2 * (.07 + .93 * np.minimum(1.30 * k ** .72, 1 + .22 * k)) * (1 - .5 * np.clip(np.abs(u) / o.l, 0, 1) ** 5)
        cote = np.where(t > 0, 1., -1.).astype(np.float32)
        a = u + (.055 * bruit3(P * np.float32([1, 1, .5]), .34, o.g + 7) + .018 * bruit3(P * np.float32([1, 1, .6]), .11, o.g + 8)) + cote * .37 + 2.1
        i = np.clip(np.searchsorted(o.f, a.ravel()).reshape(a.shape), 1, 89)
        x, pas = (a - o.f[i - 1]) / (o.f[i] - o.f[i - 1]), o.f[i] - o.f[i - 1]
        g = o.creux * o.p[i] * np.sqrt(np.clip(1 - (2 * x - 1) ** 2, 0, 1)) * np.minimum(pas / o.large, 1.4)
        g = g * np.clip(1.15 - 1.25 * k + .5 * bruit3(P, .4, o.g + 9), .12, 1) * np.clip(5 * k, .45, 1)
        for h in o.st:                                                         # joints de strate
            v = (Z - h - .10 * u + .02 * bruit3(P, .3, o.g + 12)) / .022
            g = g + .014 * np.exp(-v * v) * np.clip(.3 + bruit3(P, .5, o.g + 13), 0, 1)
        d = np.abs(t) - np.maximum(w - g, .003)
        d = np.maximum(d, np.abs(u) - o.l + .07 * bruit3(P, .28, o.g + 3))
        return np.maximum(d * .95, (Z - H + .8 * g) * .75)


def lapiaz(lames, socle, photo_, force=.6, graine=0, haut=.16):
    """des lames serrées qui sortent d’un même banc rongé ; socle : demi-axes de son ellipse"""
    def f(P):
        d = lames[0](P)
        for l in lames[1:]:
            d = smin(d, l(P), .035)
        r = np.sqrt((P[..., 0] / socle[0]) ** 2 + (P[..., 1] / socle[1]) ** 2)
        b = P[..., 2] - haut * (1 - r ** 3) - .06 * bruit3(P * np.float32([1, 1, .3]), .35, graine + 50, 2)
        b = np.maximum(b, (r - 1) * min(socle) + .08 * bruit3(P, .4, graine + 60, 2))
        d = smin(d, b, .06)
        near = np.abs(d) < .10
        Q = P[near]
        x = lue(photo_, Q[..., 0] + 7, Q[..., 1]) * .4 + lue(photo_, Q[..., 0] * .72 + Q[..., 1] * .69 + .06 * bruit3(Q, .5, graine + 70), Q[..., 2] + 5) * .75
        trou = np.clip(bruit3(Q, .11, graine + 80) - .55, 0, 1) * .075 + np.clip(bruit3(Q, .30, graine + 81) - .75, 0, 1) * .11      # cupules et poches de dissolution
        d[near] = d[near] - force * x + trou
        return d
    return f


def grains(a, b, c):
    """le grain des trois familles de faces d’un bloc : (relief, force, écailles en m). E, e : fendue, en écailles plus ou moins fortes ; g : grenue ; l : presque lisse"""
    T = {'e': ('fendue', .75, .030), 'E': ('fendue', .95, .045), 'g': ('grenue', .60, 0), 'l': ('lisse', .55, .006)}
    return [(relief(T[k][0]),) + T[k][1:] for k in (a, b, c)]


# Chaque forme rend sa fonction de distance, la boîte où la lire, et la finesse du filet (m). Tout est en mètres, le sol à z = 0.
def marche():
    r = (7, -8, 0)
    return massif([Bloc((-.30, .02, .32), (.62, .60, .52), r, grains('E', 'g', 'l'), 1, 8, coins=[((.9, -.6, .8), .66)]),
                   Bloc((.48, .08, .10), (.46, .54, .34), (9, -5, 6), grains('E', 'g', 'e'), 2, 7), Bloc((-.40, .60, .12), (.44, .22, .40), (2, -10, -7), grains('e', 'g', 'l'), 3, 5),
                   Bloc((.30, -.66, -.02), (.36, .23, .24), (-6, -16, 21), grains('g', 'E', 'l'), 4, 6), Bloc((1.02, -.12, -.05), (.19, .30, .20), (14, 8, -18), grains('e', 'l', 'g'), 5, 5)],
                  [(0, -.40, .010), (2, .30, .010)], r, 1), (-1.30, -1.10, -.16, 1.35, 1.02, 1.12), .0125


def pilier():
    r = (6, 10, 0)
    return massif([Bloc((0, 0, .30), (.37, .32, .80), r, grains('E', 'l', 'g'), 11, 8, coins=[((.8, .3, 1), .66)]), Bloc((-.40, .10, .08), (.24, .28, .46), (2, 14, 7), grains('e', 'g', 'E'), 12, 7),
                   Bloc((.10, -.42, .02), (.31, .17, .38), (13, 6, -8), grains('E', 'l', 'g'), 13, 6), Bloc((.44, .16, -.05), (.17, .24, .24), (-4, 27, 14), grains('e', 'g', 'l'), 14, 5)],
                  [(2, .26, .009)], r, 11), (-.95, -.85, -.14, .92, .68, 1.27), .0095


def plaque():
    r = (10, 16, 0)
    return massif([Bloc((.02, .05, .27), (.82, .52, .14), r, grains('E', 'E', 'l'), 21, 9, 5, coins=[((1, .8, 0), .82), ((-1, -.5, .1), .76)]),
                   Bloc((-.18, -.12, .05), (.68, .48, .16), (5, 11, 16), grains('E', 'e', 'g'), 22, 8, 6, coins=[((-1, 1, 0), .62)]), Bloc((.62, -.44, .02), (.28, .21, .14), (-6, -10, 34), grains('e', 'E', 'l'), 23, 6)],
                  [(1, -.10, .008)], r, 21), (-1.20, -.95, -.12, 1.20, .88, .85), .0105


def coin():
    r = (5, 9, 0)
    return massif([Bloc((0, 0, .20), (.62, .46, .54), r, grains('g', 'l', 'E'), 31, 6, coins=[((1, .25, 1.15), .40), ((-.5, 1, .55), .47), ((.2, -1, .8), .56)]),
                   Bloc((.52, -.32, -.02), (.25, .21, .18), (15, -8, 31), grains('e', 'l', 'e'), 33, 6)], [(1, .08, .009)], r, 31), (-.90, -.78, -.12, 1.0, .74, .90), .0088


def chaos():
    return massif([Bloc((-.42, .10, .22), (.43, .35, .31), (15, -12, 12), grains('E', 'l', 'g'), 41, 7, 9), Bloc((.33, .22, .16), (.37, .41, .27), (-13, 10, 38), grains('l', 'E', 'e'), 42, 7, 9),
                   Bloc((-.02, .06, .53), (.36, .26, .21), (20, 24, -16), grains('E', 'l', 'g'), 43, 7, 9), Bloc((.04, -.45, .08), (.31, .23, .21), (7, -18, 52), grains('g', 'e', 'l'), 44, 6, 9),
                   Bloc((.75, -.18, .02), (.23, .20, .17), (22, 9, 75), grains('e', 'l', 'g'), 45, 5, 9), Bloc((-.82, -.30, .00), (.21, .25, .16), (-9, 15, 20), grains('l', 'e', 'g'), 46, 5, 9),
                   Bloc((-.52, -.54, -.02), (.17, .13, .12), (9, 27, 64), grains('e', 'l', 'g'), 47, 4, 9)]), (-1.20, -.92, -.10, 1.15, .90, 1.0), .0108


def cassee():
    """un bloc de calcaire fendu lui aussi, mais émoussé, et rongé par le dessus"""
    A, ar, r = [(relief('rongee'), .9, .012), (relief('mur'), .8, .02), (relief('rongee'), .9, 0)], (.010, .060), (8, 10, 0)
    f = massif([Bloc((-.12, .02, .26), (.53, .47, .45), r, A, 51, 7, 9, ar), Bloc((.48, -.06, .06), (.30, .37, .29), (3, 17, 10), A, 52, 6, 9, ar), Bloc((-.10, -.52, .00), (.37, .18, .23), (13, 3, -12), A, 53, 5, 9, ar)],
               [(0, -.10, .022), (2, .28, .018)], r, 51)

    def g(P):
        d = f(P)
        q = np.abs(d) < .08
        Q = P[q]
        d[q] = d[q] + np.clip(bruit3(Q * np.float32([1, 1, .45]), .15, 57) - .45, 0, 1) * .085 + .014 * np.clip(bruit3(Q * np.float32([1, 1, .25]), .07, 58), 0, 1)
        return d
    return g, (-1.0, -.95, -.13, 1.0, .74, .98), .0095


def lames_a():
    L = [Lame(-.10, -.52, .66, .98, .36, 4, 6, 101, .028, .078), Lame(.20, -.16, 1.00, 1.52, .42, -3, 3, 102, .034, .090), Lame(-.28, .20, .90, 1.32, .38, 5, -4, 103, .030, .082),
         Lame(.40, .52, .62, .96, .34, -5, -9, 104, .026, .075), Lame(-.98, -.14, .32, .66, .28, 12, 6, 105, .020, .06)]
    return lapiaz(L, (1.26, .80), relief('rongee'), .55, 100, .16), (-1.50, -1.05, -.18, 1.50, 1.05, 1.80), .0145


def lames_b():
    L = [Lame(-.26, -.26, .72, 1.02, .42, -6, 7, 201, .030, .080), Lame(.26, .14, .70, 1.48, .46, 3, -3, 213, .034, .088), Lame(-.46, .38, .44, .80, .32, 8, -10, 203, .024, .070), Lame(.80, -.28, .32, .62, .30, -12, 10, 204, .020, .06)]
    return lapiaz(L, (1.06, .64), relief('rongee'), .55, 200, .15), (-1.28, -.86, -.17, 1.28, .86, 1.75), .0125


def lame():
    L = [Lame(-.02, -.06, .46, 1.30, .38, 4, 4, 321, .026, .070), Lame(.10, .24, .32, .80, .28, -8, -9, 322, .020, .06), Lame(-.34, -.22, .22, .50, .24, 14, 10, 323, .015, .05)]
    return lapiaz(L, (.56, .42), relief('rongee'), .5, 340, .11), (-.74, -.60, -.14, .74, .60, 1.45), .0085


def sculpter(nom):
    """→ sommets, triangles ; gardés dans TRAVAIL/brut"""
    f = os.path.join(TRAVAIL, 'brut', nom + '.npz')
    if not os.path.exists(f):
        t0 = time.time()
        v, t = filet(*globals()[nom.replace('-', '_')]())
        os.makedirs(os.path.dirname(f), exist_ok=True)
        np.savez_compressed(f, v=v.astype(np.float32), t=t.astype(np.int32))
        dire('%-11s sculptée : %d faces, %s m   %.0f s' % (nom, len(t), ' × '.join('%.2f' % x for x in np.ptp(v, 0)), time.time() - t0))
    d = np.load(f)
    return d['v'].astype(float), d['t'].astype(int)


# ======================================================================================================================= 4. la taille : de la roche fine au premier niveau
def tourne(a):
    x, y, z = np.radians(a)
    X = np.array([[1, 0, 0], [0, np.cos(x), -np.sin(x)], [0, np.sin(x), np.cos(x)]])
    Y = np.array([[np.cos(y), 0, np.sin(y)], [0, 1, 0], [-np.sin(y), 0, np.cos(y)]])
    Z = np.array([[np.cos(z), -np.sin(z), 0], [np.sin(z), np.cos(z), 0], [0, 0, 1]])
    return Z @ Y @ X


def dresser(r):
    """la roche fine, à sa taille, posée : le sol est à z = 0 → sommets, triangles, coordonnées d’image, hauteur du dessous (négative)"""
    nom, modele, objet, large, etire, poli, _, _ = r
    if not modele:                                                             # sculptée debout, à sa taille, son pied sous le sol
        v, t = sculpter(nom)
        v[:, :2] -= (v[:, :2].min(0) + v[:, :2].max(0)) / 2
        bas = max(-.10 * v[:, 2].max(), .8 * v[:, 2].min())
        dire('%-11s %6d faces, sculptée ; dessous à %.0f mm' % (nom, len(t), -1000 * bas))
        return v, t, np.zeros((len(t), 3, 2)), bas
    v, t, uv = brut(modele, objet)
    v = v * np.array(etire)
    if poli:
        v = polir(v, t, poli)
    e = np.ptp(v, 0)
    v = (v - (v.min(0) + v.max(0)) / 2) * large / max(e[0], e[1])
    v[:, 2] -= v[:, 2].min()
    H, f = v[:, 2].max(), faces(v, t)
    z = v[t].mean(1)[:, 2]
    niveaux = np.linspace(0, .5, 51) * H
    S = np.array([f[z > h, 2].sum() / 2 for h in niveaux])                     # aire de la coupe horizontale à chaque hauteur
    k = int(np.argmax(S >= .80 * S.max()))                                     # sans attendre le plus large : le terrain enfonce encore chaque roche d’un quart
    sol = min(max(niveaux[k], .05 * H), .20 * H)
    v[:, 2] -= sol
    bas = -min(sol - .012 * H, .14 * (H - sol))
    dire('%-11s %6d faces  sol à %2.0f %% de la hauteur (coupe %.0f %% de la plus large), dessous à %.0f mm' % (nom, len(t), 100 * sol / H, 100 * S[int(sol / H * 100)] / S.max(), -1000 * bas))
    return v, t, uv, bas


def iles(v, t, bas, cotes=5, miette=.045):
    """découpe la surface en îles presque planes : le dessus, des côtés, le dessous → numéro d’île par face"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    n, a = normees(faces(v, t)), np.linalg.norm(faces(v, t), axis=1)
    dessous = (v[t][:, :, 2] < bas + 1e-5).all(1)
    ar = {}
    for k, f in enumerate(t.tolist()):
        for i in range(3):
            ar.setdefault((min(f[i], f[(i + 1) % 3]), max(f[i], f[(i + 1) % 3])), []).append(k)
    E = np.array([x for x in ar.values()])
    l = np.array([np.linalg.norm(v[i] - v[j]) for i, j in ar])
    per = np.zeros(len(t))
    np.add.at(per, E[:, 0], l)
    np.add.at(per, E[:, 1], l)
    meilleur = None
    for depart in range(6):
        g = 2 * np.pi * (np.arange(cotes) + depart / 6) / cotes
        D = normees(np.concatenate([[[0, 0, 1]], np.stack([np.cos(g), np.sin(g), 0 * g + .15], 1)]))
        c = np.argmax(n @ D.T, 1)
        for tour in range(24):
            s = n @ D.T
            z = np.zeros_like(s)
            np.add.at(z, (E[:, 0], c[E[:, 1]]), l)
            np.add.at(z, (E[:, 1], c[E[:, 0]]), l)
            c = np.argmax(s + .9 * z / per[:, None], 1)
            if tour % 4 == 3 and tour < 16:
                for k in range(len(D)):
                    m = (c == k) & ~dessous
                    if m.any():
                        D[k] = normees((n[m] * a[m, None]).sum(0))
        c[dessous] = len(D)
        # chaque morceau séparé devient une île ; les miettes rejoignent leur voisine
        laisse = set()
        for _ in range(200):
            m = c[E[:, 0]] == c[E[:, 1]]
            _, q = connected_components(coo_matrix((np.ones(m.sum()), (E[m, 0], E[m, 1])), (len(t), len(t))), directed=False)
            A = np.bincount(q, a)
            A[np.unique(q[dessous])] = 1e9
            libre = np.array([i for i in range(len(A)) if A[i] < 1e8 and int(np.flatnonzero(q == i)[0]) not in laisse])
            k = int(libre[np.argmin(A[libre])]) if len(libre) else -1
            if k < 0 or A[k] > miette * a.sum():
                break
            x = (q[E[:, 0]] == k) != (q[E[:, 1]] == k)
            o = np.where(q[E[x, 0]] == k, q[E[x, 1]], q[E[x, 0]])
            ok = A[o] < 1e8
            c = q.copy()
            if ok.any():
                c[q == k] = int(np.argmax(np.bincount(o[ok], l[x][ok])))
            else:
                laisse.add(int(np.flatnonzero(q == k)[0]))
        c = np.unique(q, return_inverse=True)[1]
        s = 0.
        for k in range(c.max() + 1):
            m = c == k
            d = normees((n[m] * a[m, None]).sum(0))
            s += ((1 - n[m] @ d) ** 2 * a[m]).sum()
        s = s / a.sum() + .012 * l[c[E[:, 0]] != c[E[:, 1]]].sum() / np.sqrt(a.sum())
        if meilleur is None or s < meilleur[0]:
            meilleur = (s, c)
    return meilleur[1]


def objet(nom, v, t, uv=None, coutures=None):
    """un maillage de Blender, lissé ; uv par coin ; coutures : numéro d’île par face"""
    import bpy
    m = bpy.data.meshes.new(nom)
    m.from_pydata(v.tolist(), [], t.tolist())
    m.shade_smooth()
    if uv is not None:
        m.uv_layers.new(name='uv').data.foreach_set('uv', uv.reshape(-1).astype(np.float32))
    if coutures is not None:
        c = {}
        for k, f in enumerate(t.tolist()):
            for i in range(3):
                c.setdefault((min(f[i], f[(i + 1) % 3]), max(f[i], f[(i + 1) % 3])), []).append(k)
        for e in m.edges:
            i, j = e.vertices
            k = c[(min(i, j), max(i, j))]
            e.use_seam = bool(coutures[k[0]] != coutures[k[1]])
    o = bpy.data.objects.new(nom, m)
    bpy.context.scene.collection.objects.link(o)
    return o


def lire_uv(o):
    u = np.empty(len(o.data.loops) * 2, np.float32)
    o.data.uv_layers['uv'].data.foreach_get('uv', u)
    return u.reshape(-1, 3, 2).astype(float)


def edition(objets):
    import bpy
    bpy.ops.object.select_all(action='DESELECT')
    for o in objets:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objets[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')


def aire_uv(u): return ((u[:, 1, 0] - u[:, 0, 0]) * (u[:, 2, 1] - u[:, 0, 1]) - (u[:, 1, 1] - u[:, 0, 1]) * (u[:, 2, 0] - u[:, 0, 0])) / 2


def deplier(v, t, c):
    """met chaque île à plat, au moindre étirement, à la même échelle partout"""
    import bpy
    o = objet('u', v, t, np.zeros((len(t), 3, 2)), c)
    edition([o])
    silence(bpy.ops.uv.unwrap, method='ANGLE_BASED', fill_holes=True, margin=0)
    silence(bpy.ops.uv.minimize_stretch, fill_holes=True, blend=.35, iterations=60)
    bpy.ops.object.mode_set(mode='OBJECT')
    u = lire_uv(o)
    bpy.data.objects.remove(o)
    A = np.linalg.norm(faces(v, t), axis=1) / 2
    for k in range(c.max() + 1):
        m = c == k
        s = aire_uv(u[m])
        if s.sum() < 0:
            u[m, :, 0] *= -1
        u[m] *= np.sqrt(A[m].sum() / np.abs(s).sum())
    return u


def ranger(L):
    """toutes les îles de toutes les roches dans une seule planche ; L : [(v, t, uv, île, part de la planche, dessous)]"""
    import bpy
    O = []
    for k, (v, t, u, c, part, dessous) in enumerate(L):
        u = u * np.sqrt(part / (np.linalg.norm(faces(v, t), axis=1)[~dessous].sum() / 2))
        u[dessous] *= .22                                                      # le dessous enterré ne se voit pas
        O.append(objet('r%d' % k, v, t, u, c))
    edition(O)
    silence(bpy.ops.uv.pack_islands, rotate=True, rotate_method='ANY', scale=True, margin_method='FRACTION', margin=.0035, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    R = [lire_uv(o) for o in O]
    for o in O:
        bpy.data.objects.remove(o)
    return R


def recouvre(u, c, n=1024):
    """part de la surface dépliée qui se recouvre elle-même, île par île : là, deux morceaux de roche se disputeraient les mêmes pixels"""
    pris, double = 0, 0
    for k in range(c.max() + 1):
        q = u[c == k]
        q = (q - q.min((0, 1))) / np.ptp(q, (0, 1)).max()
        N_ = np.zeros((n // 4 + 2, n // 4 + 2), int)
        for p in q * (n // 4):
            x0, y0 = np.ceil(p.min(0)).astype(int)
            x1, y1 = np.floor(p.max(0)).astype(int)
            a = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[1, 1] - p[0, 1]) * (p[2, 0] - p[0, 0])
            if x1 < x0 or y1 < y0 or abs(a) < 1e-9:
                continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
            s = ((X - p[0, 0]) * (p[2, 1] - p[0, 1]) - (Y - p[0, 1]) * (p[2, 0] - p[0, 0])) / a
            t = ((p[1, 0] - p[0, 0]) * (Y - p[0, 1]) - (p[1, 1] - p[0, 1]) * (X - p[0, 0])) / a
            m = (s > 1e-3) & (t > 1e-3) & (s + t < .999)
            N_[Y[m], X[m]] += 1
        pris, double = pris + (N_ > 0).sum(), double + (N_ > 1).sum()
    return double / max(pris, 1)


def coins_uniques(t, u, n=None):
    """indices de coordonnées d’image par coin (et de normale, si on la donne), et leur table"""
    k = np.column_stack([t.reshape(-1), np.round(u.reshape(-1, 2) * 1e6).astype(np.int64)] + ([] if n is None else [np.round(n.reshape(-1, 3) * 1e4).astype(np.int64)]))
    x, i, j = np.unique(k, axis=0, return_index=True, return_inverse=True)
    return j.reshape(-1, 3), u.reshape(-1, 2)[i]


def tailler():
    """le premier niveau de chaque roche, découpé en îles et mis à plat ; gardé dans TRAVAIL/taille.npz"""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(TRAVAIL, exist_ok=True)
    S = {}
    for r in ROCHES:
        t0 = time.time()
        v, t, uv, bas = dresser(r)
        V, T = couper(v, t, bas)
        for k in (1, 1.12, 1.27, 1.45, 1.7, 2.1):                              # Blender pince parfois deux faces l’une contre l’autre : on lui en laisse alors un peu plus
            w, x = reduire_vite(V, T, int(k * max(7000, 9 * r[7][0])))
            if controle_ferme(x):
                break
        w[:, 2] = np.maximum(w[:, 2], bas)
        aplat = lambda p, k: np.column_stack([p[:, :2], np.where(p[:, 2] < bas + k * p[:, 2].max(), bas, p[:, 2])])       # le dessous : un seul plan
        # ce que la terre cache compte peu : le dessous, puis le quart enfoui
        poids = lambda p: np.where(p[:, 2] < .02 * p[:, 2].max(), .12, .5 + .5 * lisse(.05, .28, p[:, 2] / p[:, 2].max())) * np.where(p[:, 2] <= bas + 1e-6, .3, 1.)
        a, b, _, _ = fusionner(aplat(w, .02), x, r[7][0] + 80, poids(w))
        a = aplat(a, .02)
        a, b, _, _ = fusionner(a, b, r[7][0], poids(a))
        a = aplat(a, .005)
        a = recaler(a, b, V, T, bas)
        a[:, 2] = np.minimum(a[:, 2], V[:, 2].max())                           # les cimes d’un lapiaz sont fines : le recalage ne les lance pas plus haut que la vraie
        dessous, essais = (a[b][:, :, 2] < bas + 1e-5).all(1), []
        for miette in ((.045,) if r[1] else (.040, .024, .014, .008)):         # une roche découpée demande plus d’îles, sinon l’une d’elles se replie sur elle-même
            c = iles(a, b, bas, 5, miette)
            u = deplier(a, b, c)
            d = (np.abs(aire_uv(u)) / np.maximum(np.linalg.norm(faces(a, b), axis=1) / 2, 1e-12))[~dessous]
            q = recouvre(u, c)
            essais.append((q + .02 * max(0, np.log(np.percentile(d, 97) / np.percentile(d, 3)) - 1.2) + .0009 * c.max(), c, u, d, q))
            if q < .002 and np.percentile(d, 97) / np.percentile(d, 3) < 4:
                break
        _, c, u, d, q = min(essais, key=lambda e: e[0])
        dire('            %d → %d faces, fermé : %s, %d îles, étirement %.2f à %.2f, recouvert %.2f %%   %.0f s' % (
            len(T), len(b), controle_ferme(b), c.max() + 1, np.percentile(d, 3), np.percentile(d, 97), 100 * q, time.time() - t0))
        for k, x in (('v', a), ('t', b), ('u', u), ('c', c), ('bas', bas), ('dessous', dessous), ('fin-v', v), ('fin-t', t), ('fin-uv', uv), ('fin-V', V), ('fin-T', T)):
            S[r[0] + ' ' + k] = x
    np.savez_compressed(os.path.join(TRAVAIL, 'taille.npz'), **S)


def assembler():
    """range toutes les îles dans la planche, puis tire les niveaux 2 et 3 du premier ; gardé dans TRAVAIL/niveaux.npz"""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    d = np.load(os.path.join(TRAVAIL, 'taille.npz'))
    U = ranger([tuple(d['%s %s' % (r[0], k)] for k in 'vtuc') + (r[6], d[r[0] + ' dessous']) for r in ROCHES])
    S = {}
    for r, u in zip(ROCHES, U):
        g = lambda k: d['%s %s' % (r[0], k)]
        niveaux = [(g('v'), g('t'), u)]
        for but in r[7][1:]:
            v, t, u = niveaux[-1]
            wi, wt = coins_uniques(t, u)
            v2, t2, _, w2 = fusionner(v, t, but, np.where(v[:, 2] < .02 * v[:, 2].max(), .12, 1.), (wi, wt))
            niveaux.append((recaler(v2, t2, g('fin-V'), g('fin-T'), float(g('bas'))), t2, wt[w2]))
        dire('%-11s faces %s, fermés : %s' % (r[0], [len(x[1]) for x in niveaux], [controle_ferme(x[1]) for x in niveaux]))
        for k, x in enumerate(niveaux):
            for n, y in zip('vtu', x):
                S['%s %s%d' % (r[0], n, k)] = y
    np.savez_compressed(os.path.join(TRAVAIL, 'niveaux.npz'), **S)


# ======================================================================================================================= 5. la cuisson : ce que le petit maillage ne montre pas
def cuire():
    """cuit, depuis chaque roche fine, sur la planche commune : normale (repère de l’objet), position touchée, ciel masqué ; en 2 048², gardé dans TRAVAIL/cuit.npz"""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    S, n = bpy.context.scene, 2 * COTE
    S.render.engine = 'CYCLES'
    S.cycles.device, S.cycles.use_denoising = 'CPU', False
    S.render.threads_mode, S.render.threads = 'FIXED', 2
    S.world = bpy.data.worlds.new('w')
    d, e = np.load(os.path.join(TRAVAIL, 'taille.npz')), np.load(os.path.join(TRAVAIL, 'niveaux.npz'))
    I = {k: bpy.data.images.new(k, n, n, float_buffer=True, is_data=True) for k in ('normale', 'position', 'creux', 'grain')}
    for i in I.values():
        i.colorspace_settings.name = 'Non-Color'
    for r in ROCHES:
        t0, g = time.time(), lambda k: d['%s %s' % (r[0], k)]
        v, t, u = (e['%s %s0' % (r[0], k)] for k in 'vtu')
        haut, petit = objet('haut', g('fin-v'), g('fin-t'), g('fin-uv')), objet('petit', v, t, u)
        m = bpy.data.materials.new('haut')
        m.use_nodes = True
        N, L = m.node_tree.nodes, m.node_tree.links
        N.clear()
        sortie, somme, mat, lum = (N.new('ShaderNode' + x) for x in ('OutputMaterial', 'AddShader', 'BsdfDiffuse', 'Emission'))
        L.new(mat.outputs[0], somme.inputs[0]); L.new(lum.outputs[0], somme.inputs[1]); L.new(somme.outputs[0], sortie.inputs[0])
        lum.inputs[0].default_value = (1, 1, 1, 1)
        if r[1] and not r[5]:                                                  # la photo garde ses normales fines et ses creux ; un galet poli les a perdus
            f = {k: glob.glob(os.path.join(MODELES, r[1], 'textures', '*_%s_*' % k)) for k in ('nor_gl', 'arm')}
            a, c = N.new('ShaderNodeTexImage'), N.new('ShaderNodeNormalMap')
            a.image = bpy.data.images.load(f['nor_gl'][0])
            a.image.colorspace_settings.name = 'Non-Color'
            L.new(a.outputs[0], c.inputs['Color']); L.new(c.outputs[0], mat.inputs['Normal'])
            if f['arm']:                                                       # première voie : les creux
                b, x = N.new('ShaderNodeTexImage'), N.new('ShaderNodeSeparateColor')
                b.image = bpy.data.images.load(f['arm'][0])
                b.image.colorspace_settings.name = 'Non-Color'
                L.new(b.outputs[0], x.inputs[0]); L.new(x.outputs[0], lum.inputs[0])
        haut.data.materials.append(m)
        m = bpy.data.materials.new('petit')
        m.use_nodes = True
        toile = m.node_tree.nodes.new('ShaderNodeTexImage')
        m.node_tree.nodes.active = toile
        petit.data.materials.append(m)
        bpy.ops.object.select_all(action='DESELECT')
        haut.select_set(True)
        petit.select_set(True)
        bpy.context.view_layer.objects.active = petit
        P, _ = semer(g('fin-V'), g('fin-T'), 6000)
        ecart, taille = float(np.percentile(plus_pres(v, t, P)[2], 99.7)), float(np.ptp(v, 0).max())
        S.world.light_settings.distance = .16 * taille
        for nom, genre, rayons in (('normale', 'NORMAL', 4), ('position', 'POSITION', 1), ('grain', 'EMIT', 2), ('creux', 'AO', 16)):
            if nom == 'grain' and (r[5] or not r[1]):                          # pas de photo, pas de grain à relire
                continue
            toile.image, S.cycles.samples = I[nom], rayons
            k = dict(normal_space='OBJECT') if genre == 'NORMAL' else {}
            silence(bpy.ops.object.bake, type=genre, use_selected_to_active=True, cage_extrusion=min(1.6 * ecart, .035 * taille) + .003 * taille, max_ray_distance=min(6 * ecart, .10 * taille) + .02 * taille, margin=0, use_clear=False, **k)
        dire('%-11s cuite, écart %.1f %% de la taille   %.0f s' % (r[0], 100 * ecart / taille, time.time() - t0))
        for o in (haut, petit):
            bpy.data.objects.remove(o)
        for i in list(bpy.data.images):
            if i.name not in I:
                bpy.data.images.remove(i)
    S = {}
    for k, i in I.items():
        a = np.empty(n * n * 4, np.float32)
        i.pixels.foreach_get(a)
        a = a.reshape(n, n, 4)[::-1]
        S[k] = a[..., :3].astype(np.float32) if k in ('normale', 'position') else a[..., 0].astype(np.float32)
    np.savez(os.path.join(TRAVAIL, 'cuit.npz'), **S)


def trame(u, n):
    """quel triangle couvre le centre de chaque pixel d’une image n × n (première ligne en haut) → triangle ou −1, poids des trois coins"""
    f, w = np.full((n, n), -1, np.int32), np.zeros((n, n, 3), np.float32)
    for k, p in enumerate(u * np.array([n, -n]) + np.array([-.5, n - .5])):
        x0, y0 = np.maximum(np.ceil(p.min(0) - 1e-9), 0).astype(int)
        x1, y1 = np.minimum(np.floor(p.max(0) + 1e-9), n - 1).astype(int)
        a = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[1, 1] - p[0, 1]) * (p[2, 0] - p[0, 0])
        if x1 < x0 or y1 < y0 or abs(a) < 1e-12:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        b = ((X - p[0, 0]) * (p[2, 1] - p[0, 1]) - (Y - p[0, 1]) * (p[2, 0] - p[0, 0])) / a
        c = ((p[1, 0] - p[0, 0]) * (Y - p[0, 1]) - (p[1, 1] - p[0, 1]) * (X - p[0, 0])) / a
        m = (b >= -1e-6) & (c >= -1e-6) & (b + c <= 1 + 1e-6)
        f[Y[m], X[m]] = k
        w[Y[m], X[m]] = np.stack([1 - b[m] - c[m], b[m], c[m]], 1)
    return f, w


def reperes(v, t, u, N, f, w):
    """
    Repère de la carte de normales aux points (triangle f, poids w), exactement celui que l’image recalcule à la volée à partir des dérivées de l’écran
    (getTangentFrame de Three.js) : la normale lissée, et les directions où u et v croissent (v vers le haut de l’image) → matrices dont les colonnes sont T, B, N.
    N : normales par sommet, ou par coin de triangle.
    """
    p, x = v[t], u
    e1, e2, d1, d2 = p[:, 1] - p[:, 0], p[:, 2] - p[:, 0], x[:, 1] - x[:, 0], x[:, 2] - x[:, 0]
    n = np.cross(e1, e2)
    a = np.maximum((n * n).sum(1, keepdims=True), 1e-24)                      # un triangle aplati ne vaut rien, mais ne casse rien
    g1, g2 = np.cross(e2, n) / a, np.cross(n, e1) / a                          # gradients des coordonnées barycentriques 1 et 2 dans le plan du triangle
    n = n / np.sqrt(a)
    gu, gv = g1 * d1[:, :1] + g2 * d2[:, :1], g1 * d1[:, 1:] + g2 * d2[:, 1:]
    M = normees(((N[f] if N.ndim == 3 else N[t[f]]) * w[..., None]).sum(-2))
    c = (n[f] * M).sum(-1, keepdims=True)
    T, B = (c * g[f] - (g[f] * M).sum(-1, keepdims=True) * n[f] for g in (gu, gv))
    s = 1 / np.sqrt(np.maximum((T * T).sum(-1, keepdims=True), (B * B).sum(-1, keepdims=True)))
    return np.stack([T * s, B * s, M], -1)


def redresser(v, t, n, seuil=.1, vise=.3):
    """normales par coin de triangle : celle du sommet, sauf là où elle tournerait le dos à la face (un bec mince, une arête vive) ; ce coin reçoit alors la sienne"""
    f, c = normees(faces(v, t))[:, None], n[t]
    s = (c * f).sum(-1, keepdims=True)
    return np.where(s < seuil, vise * f + np.sqrt(1 - vise ** 2) * normees(c - s * f), c)


def reduire2(a, m):
    """moyenne par blocs de 2 × 2 des seuls pixels couverts"""
    n = a.shape[0] // 2
    f = lambda x: x.reshape((n, 2, n, 2) + x.shape[2:]).sum((1, 3))
    p = m.astype(np.float32)
    s = f(p)
    return (f(a * (p[..., None] if a.ndim == 3 else p)) / np.maximum(s, 1)[(...,) + (None,) * (a.ndim - 2)]).astype(np.float32), s


def etaler(a, m):
    """prolonge l’image hors des îles, de proche en proche : ni liseré au réduit, ni bord à coder"""
    a, m = a.astype(np.float32), m.astype(np.float32)
    if a.shape[0] == 1:
        return a
    b, s = reduire2(a, m > 0)
    b = etaler(b, s > 0)
    import cv2
    c = cv2.resize(b, (a.shape[1], a.shape[0]), interpolation=cv2.INTER_LINEAR)
    return np.where((m > 0)[(...,) + (None,) * (a.ndim - 2)], a, c.reshape(a.shape))


def ajuster(f, w, t, n, cible, repli, tenue=.02):
    """normales des sommets qui, interpolées sur les faces, approchent le mieux « cible » aux points (f, w)"""
    from scipy.sparse import coo_matrix, diags
    from scipy.sparse.linalg import spsolve
    A = coo_matrix((w.ravel(), (np.repeat(np.arange(len(f)), 3), t[f].ravel())), (len(f), n)).tocsr()
    d = np.asarray(A.multiply(A).sum(0)).ravel()
    r = tenue * d + 1e-3 * max(d.max(), 1e-9)
    return normees(spsolve((A.T @ A + diags(r)).tocsc(), A.T @ cible + r[:, None] * repli))


def convertir():
    """de la cuisson à la planche : normales dans le repère du petit maillage, normales des trois niveaux (par coin de triangle), creux, hauteur ; gardé dans TRAVAIL/planche.npz"""
    d, e, cuit = (np.load(os.path.join(TRAVAIL, k + '.npz')) for k in ('taille', 'niveaux', 'cuit'))
    S = {k: np.zeros((COTE, COTE) + ((3,) if k == 'normale' else ()), np.float32) for k in ('normale', 'creux', 'hauteur')}
    plein, objet_ = np.zeros((COTE, COTE), bool), np.zeros((COTE, COTE, 3), np.float32)
    for r in ROCHES:
        L = [tuple(e['%s %s%d' % (r[0], k, i)] for k in 'vtu') for i in range(3)]
        v, t, u = L[0]
        taille = np.ptp(v, 0)[:2].max()
        grand = trame(u, 2 * COTE)[0] >= 0
        touche = grand & (np.abs(cuit['normale']).sum(2) > .1)
        n, s = reduire2(cuit['normale'] * 2 - 1, touche)                       # Blender écrit une normale cuite comme une image : 0,5 + 0,5 n
        p, _ = reduire2(cuit['position'], touche)
        # les creux de la photo ne servent que pour ce qui est plus fin que le maillage : rapportés à leur voisinage (les grands sont déjà dans la cuisson, et le dessous des
        # modèles photographiés est souvent tout noir, faute d’avoir été vu)
        vu = touche & (cuit['grain'] > .08)
        z = np.clip(cuit['grain'], 0, 1) * vu
        z = np.where(vu, np.clip((z + .05) / (flou(z, 14) / np.maximum(flou(vu.astype(np.float32), 14), .05) + .05), .35, 1), 1)
        a, _ = reduire2(np.clip(cuit['creux'], 0, 1) * z ** .8, touche)
        f, w = trame(u, COTE)
        m = (f >= 0) & (s > 0)
        n, f, w = normees(n[m]), f[m], w[m]
        N = redresser(v, t, ajuster(f, w, t, len(v), n, normales(v, t)))
        M = reperes(v, t, u, N, f, w)
        x = normees(np.linalg.solve(M, n[..., None])[..., 0])
        bon = x[:, 2] > .08
        x[~bon] = normees(np.column_stack([x[~bon, :2], np.full((~bon).sum(), .08)]))
        S['normale'][m], S['creux'][m], plein[m], objet_[m] = x, a[m], True, n
        S['hauteur'][m] = ((p[m] - (v[t[f]] * w[..., None]).sum(1)) * normees((N[f] * w[..., None]).sum(1))).sum(1) / taille
        S[r[0] + ' n0'] = N
        champ = np.zeros((COTE, COTE, 3), np.float32)
        champ[m] = normees((N[f] * w[..., None]).sum(1))
        for i in (1, 2):                                                       # niveaux 2 et 3 : le même champ de normales que le premier, porté par moins de sommets
            v2, t2, u2 = L[i]
            f2, w2 = trame(u2, COTE)
            g = (f2 >= 0) & m
            S['%s n%d' % (r[0], i)] = redresser(v2, t2, ajuster(f2[g], w2[g], t2, len(v2), champ[g], normales(v2, t2), .05))
        dire('%-11s %6d pixels, %4.0f par mètre ; la carte redresse la normale de %4.1f° en moyenne, 98 %% sous %2.0f° ; %.2f %% rabattues' % (
            r[0], m.sum(), np.sqrt(m.sum() / (np.linalg.norm(faces(v, t), axis=1).sum() / 2)), np.degrees(np.arccos(x[:, 2])).mean(), np.degrees(np.arccos(np.percentile(x[:, 2], 2))), 100 * (~bon).mean()))
    S['plein'], S['objet'] = plein, objet_
    for k in ('normale', 'creux', 'hauteur'):
        S[k] = etaler(S[k], plein)
    np.savez(os.path.join(TRAVAIL, 'planche.npz'), **S)


# ======================================================================================================================= 6. la livraison
def octaedre(n):
    """normale (repère du jeu) → deux octets : (v − 128) / 127 sur l’octaèdre d’axe z"""
    n = n / np.abs(n).sum(1, keepdims=True)
    s = lambda x: np.where(x >= 0, 1., -1.)
    q = np.where(n[:, 2:] < 0, (1 - np.abs(n[:, 1::-1])) * s(n[:, :2]), n[:, :2])
    return (np.round(q * 127) + 128).astype(np.uint8)


def deoctaedre(b):
    q = (b.astype(float) - 128) / 127
    z = 1 - np.abs(q).sum(1)
    p = np.maximum(-z, 0)[:, None]
    return normees(np.column_stack([q - np.where(q >= 0, 1, -1) * p, z]))


def jeu(p): return np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)              # repère de Blender → repère du jeu
def blender(p): return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)          # et retour


def dessus(v, t, boite, n):
    """hauteur du dessus d’un maillage (repère du jeu) en n × n points régulièrement répartis dans la boîte (x0, z0, x1, z1), bords compris ; −1e9 hors de la roche"""
    H = np.full((n, n), -1e9)
    q = (v[:, [0, 2]] - np.array(boite[:2])) / (np.array(boite[2:]) - np.array(boite[:2])) * (n - 1)
    for f in t:
        p, y = q[f], v[f, 1]
        a = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[1, 1] - p[0, 1]) * (p[2, 0] - p[0, 0])
        x0, y0 = np.maximum(np.ceil(p.min(0) - 1e-9), 0).astype(int)
        x1, y1 = np.minimum(np.floor(p.max(0) + 1e-9), n - 1).astype(int)
        if abs(a) < 1e-12 or x1 < x0 or y1 < y0:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        b = ((X - p[0, 0]) * (p[2, 1] - p[0, 1]) - (Y - p[0, 1]) * (p[2, 0] - p[0, 0])) / a
        c = ((p[1, 0] - p[0, 0]) * (Y - p[0, 1]) - (p[1, 1] - p[0, 1]) * (X - p[0, 0])) / a
        m = (b >= -1e-6) & (c >= -1e-6) & (b + c <= 1 + 1e-6)
        h = y[0] + b * (y[1] - y[0]) + c * (y[2] - y[0])
        z = H[y0:y1 + 1, x0:x1 + 1]
        z[m] = np.maximum(z[m], h[m])
    return H


def bilineaire(e, m):
    """lit une empreinte N × N comme le fait la physique, en m × m points → valeurs 0..255"""
    g = np.linspace(0, N - 1, m)
    i = np.minimum(g.astype(int), N - 2)
    k = g - i
    A = np.zeros((m, N))
    A[np.arange(m), i], A[np.arange(m), i + 1] = 1 - k, k
    return A @ e @ A.T


def empreinte(v, t, a, b, c):
    """
    Les N × N hauteurs qui, lues entre les points comme le fait la physique, collent le mieux au dessus du maillage. Hors de la roche : zéro, donc une paroi devient une
    rampe d’une maille (un trente et unième de la roche). Dedans : moindres carrés, où une pente compte par sa distance à la surface, non par son écart vertical.
    """
    from scipy.sparse import csr_matrix, diags, eye, kron
    from scipy.sparse.linalg import spsolve
    m = 5 * (N - 1) + 1
    H = dessus(v, t, (-a / 2, -c / 2, a / 2, c / 2), m)
    h, dedans = np.clip(H, 0, b) / b, H > 0
    g = np.linspace(0, N - 1, m)
    i = np.minimum(g.astype(int), N - 2)
    k = g - i
    A = csr_matrix((np.concatenate([1 - k, k]), (np.tile(np.arange(m), 2), np.concatenate([i, i + 1]))), (m, N))
    A = kron(A, A).tocsr()
    gz, gx = np.gradient(h * b / max(a, c) * (N - 1), 1 / 5)
    p = (dedans / (1 + gx ** 2 + gz ** 2)).ravel()
    noeud, h0 = dedans[::5, ::5].ravel(), h[::5, ::5].ravel()                   # les points de l’empreinte sont un échantillon sur cinq
    p = np.where(A @ (~noeud).astype(float) > 1e-6, .03, 1.) * p               # maille à cheval sur le bord : elle suit, elle ne commande pas
    M, y = (A.T @ diags(p) @ A + .02 * eye(N * N)).tocsr(), A.T @ (p * h.ravel()) + .02 * h0
    x, libre = np.where(noeud, h0, 0.), noeud.copy()
    for _ in range(12):                                                        # un point qui sort de 0..1 s’arrête au bord, les autres se réajustent
        x[libre] = spsolve(M[libre][:, libre].tocsc(), y[libre] - M[libre][:, ~libre] @ x[~libre])
        dehors = libre & ((x < 0) | (x > 1))
        x = np.clip(x, 0, 1)
        if not dehors.any():
            break
        libre &= ~dehors
    return octet(255 * x.reshape(N, N)), H


def paquet(chemin, meta, sections):
    """GGP1, lu par GG.sim.outils.lirePaquet : en-tête JSON, puis sections en différences, octets bas puis hauts, zlib ; pas : longueur d’une ligne"""
    corps, tete = b'', []
    for nom, a, pas in sections:
        a = np.asarray(a).ravel()
        genre = {'uint8': 'u8', 'uint16': 'u16', 'int16': 'i16'}[a.dtype.name]
        d = a.astype(np.int64)
        d[1:] -= a[:-1].astype(np.int64)
        k = np.arange(pas, len(a), pas)
        d[k] = a[k].astype(np.int64) - a[k - pas].astype(np.int64)
        z = (d & 255).astype(np.uint8).tobytes()
        if genre != 'u8':
            z += ((d >> 8) & 255).astype(np.uint8).tobytes()
        z = zlib.compress(z, 9)
        tete.append({'nom': nom, 'type': genre, 'n': len(a), 'pas': pas, 'debut': len(corps), 'taille': len(z)})
        corps += z
    h = json.dumps({'meta': meta, 'sections': tete}, ensure_ascii=False, separators=(',', ':')).encode()
    poser(chemin, b'GGP1' + struct.pack('<I', len(h)) + h + corps)
    return {t['nom']: t['taille'] for t in tete}


def lire_paquet(chemin):
    o = open(chemin, 'rb').read()
    n = struct.unpack('<I', o[4:8])[0]
    h, base = json.loads(o[8:8 + n]), 8 + n
    S = {'meta': h['meta']}
    for t in h['sections']:
        z = np.frombuffer(zlib.decompress(o[base + t['debut']:base + t['debut'] + t['taille']]), np.uint8).astype(np.int64)
        d = z if t['type'] == 'u8' else z[:t['n']] + (z[t['n']:] << 8)
        a, pas = np.empty(t['n'], np.int64), t['pas']
        for i in range(0, t['n'], pas):
            a[i:i + pas] = np.cumsum(d[i:i + pas]) + (a[i - pas] if i else 0)
        S[t['nom']] = (a & (255 if t['type'] == 'u8' else 65535)).astype({'u8': np.uint8, 'u16': np.uint16, 'i16': np.int16}[t['type']])
    return S


def en_file(t, n):
    """ordre des triangles : chacun près du précédent (la carte graphique réutilise ses sommets, et le fichier se comprime mieux) → triangles, ordre des sommets"""
    F = [[] for _ in range(n)]
    for k, f in enumerate(t.tolist()):
        for i in f:
            F[i].append(k)
    T, fait, file, cache = t.tolist(), np.zeros(len(t), bool), [], []
    reste = np.array([len(f) for f in F])
    while len(file) < len(T):
        choix, note = -1, -1e9
        for c, i in enumerate(cache):
            for k in F[i]:
                if not fait[k]:
                    s = sum((2 - cache.index(j) / 16 if j in cache else 0) + 2 / reste[j] ** .5 for j in T[k])
                    if s > note:
                        choix, note = k, s
        if choix < 0:
            choix = int(np.argmin(fait))
        fait[choix] = True
        file.append(choix)
        for i in T[choix]:
            reste[i] -= 1
            if i in cache:
                cache.remove(i)
            cache.insert(0, i)
        cache = cache[:18]
    t = t[file]
    u, premier = np.unique(t.ravel(), return_index=True)
    ordre = u[np.argsort(premier)]
    r = np.empty(n, int)
    r[ordre] = np.arange(len(ordre))
    return r[t], ordre


DESSIN = {CALCAIRE: .70, RHYOLITE: .90, GALETS: .45}      # la part des écarts de couleur du carreau à garder : le dessin d’une dalle de deux mètres, entier, fait une lame tachetée et un galet moisi
PORTE = {GALETS: CALCAIRE}                    # le carreau qu’une roche porte, quand ce n’est pas celui de sa nature : un galet couvert de l’image d’autres galets serait absurde
GAIN, FIN, Q = 1., 16, 28                   # étendue des normales ; pas des positions (sur 65 535) ; qualité de la planche


def livrer():
    """écrit roches.bin et roches.webp"""
    d, e, g = (np.load(os.path.join(TRAVAIL, k + '.npz')) for k in ('taille', 'niveaux', 'planche'))
    R, S, E, nv, ni = {}, {k: [] for k in ('pos', 'nor', 'uv', 'ix')}, {}, 0, 0
    for r in sorted(ROCHES, key=lambda r: [x[0] for x in FICHES].index(r[0])):
        L = [tuple(e['%s %s%d' % (r[0], k, i)] for k in 'vtu') + (g['%s n%d' % (r[0], i)],) for i in range(3)]
        P = np.concatenate([jeu(x[0]) for x in L])
        lo, hi = P.min(0), P.max(0)
        dx, dz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2                       # centrée : l’empreinte et le maillage tournent autour du même point
        lo, hi = lo - [dx, 0, dz], hi - [dx, 0, dz]
        a, b, c = hi[0] - lo[0], hi[1], hi[2] - lo[2]
        q = 65535 // FIN * FIN
        boite = [round(float(x), 5) for x in lo] + [round(float(x), 5) for x in lo + (hi - lo) * 65535 / q]      # ce que valent 0 et 65 535
        lo, hi = np.array(boite[:3]), np.array(boite[3:])
        F = dict(a=round(float(a), 4), b=round(float(b), 4), c=round(float(c), 4), boite=boite, niveaux=[])
        for v, t, u, n in L:
            wi, wt = coins_uniques(t, u, n)
            de, no = np.empty(len(wt), int), np.empty((len(wt), 3))
            de[wi.ravel()], no[wi.ravel()] = t.ravel(), n.reshape(-1, 3)
            wi, ordre = en_file(wi, len(wt))
            p = np.round((jeu(v)[de[ordre]] - [dx, 0, dz] - lo) / (hi - lo) * 65535 / FIN) * FIN
            x = np.round(np.stack([wt[ordre, 0], 1 - wt[ordre, 1]], 1) * 65535 / 8) * 8
            S['pos'].append(np.clip(p, 0, 65535).astype(np.uint16))
            S['uv'].append(np.clip(x, 0, 65535).astype(np.uint16))
            S['nor'].append(octaedre(jeu(no[ordre])))
            S['ix'].append(wi.ravel().astype(np.uint16))
            F['niveaux'].append(dict(v=nv, nv=len(ordre), i=ni, ni=wi.size))
            nv, ni = nv + len(ordre), ni + wi.size
        l = F['niveaux'][0]
        p = lo + np.concatenate(S['pos'][-3:-2]) / 65535. * (hi - lo)
        E[r[0]], R[r[0]] = empreinte(p, S['ix'][-3].reshape(-1, 3).astype(int), a, b, c)[0], F
    # une fiche par case ; deux fiches de la même roche montrent les mêmes triangles, mais chacune a son empreinte, à son rang : c’est ainsi que le jeu la cherche
    vues, L = {}, []
    for k, (f, n) in enumerate(FICHES):
        vues[f] = vues.get(f, 0) + 1
        L.append(dict(id=f + ('' if vues[f] == 1 else '-%d' % vues[f]), forme=f, nature=n, matiere=PORTE.get(n, n), dessin=DESSIN.get(n, 1), **R[f], empreinte=k))
    h = g['hauteur']
    haut = round(float(np.percentile(np.abs(h), 99.8)) * 2, 4)
    P = np.zeros((2 * COTE, 2 * COTE), np.uint8)
    n = g['normale']
    P[:COTE, :COTE], P[:COTE, COTE:] = octet(127.5 + 127.5 * n[..., 0] / GAIN), octet(127.5 + 127.5 * n[..., 1] / GAIN)
    P[COTE:, :COTE], P[COTE:, COTE:] = octet(255 * g['creux']), octet(127.5 + 255 * h / haut)
    w = webp(P, Q)
    poser(os.path.join(SORTIE, 'roches.webp'), w)
    plan = lambda k: np.concatenate(S[k]).T.ravel()
    s = paquet(os.path.join(SORTIE, 'roches.bin'), dict(version=1, image=dict(cote=COTE, normale=GAIN, relief=haut), n=N, roches=L),
               [('pos', plan('pos'), nv), ('nor', plan('nor'), nv), ('uv', plan('uv'), nv), ('ix', np.concatenate(S['ix']), ni), ('empreintes', np.concatenate([E[f] for f, _ in FICHES]).astype(np.uint8), N)])
    t = os.path.getsize(os.path.join(SORTIE, 'roches.bin'))
    dire('roches.bin %.1f ko %s   %d fiches, %d roches, %d sommets, %d triangles' % (t / 1e3, {k: round(x / 1e3, 1) for k, x in s.items()}, len(L), len(R), nv, ni // 3))
    dire('roches.webp %.1f ko   total %.1f ko (380 permis)' % (len(w) / 1e3, (t + len(w)) / 1e3))


# ======================================================================================================================= 7. le contrôle, sur les fichiers livrés
def lues():
    """les roches telles que le jeu les lira : fiche, niveaux [(sommets m, normales, coordonnées d’image v vers le bas, triangles)], empreinte ; et la planche"""
    from PIL import Image
    S = lire_paquet(os.path.join(SORTIE, 'roches.bin'))
    P = np.asarray(Image.open(os.path.join(SORTIE, 'roches.webp')).convert('RGB'))[..., 1].astype(np.float32) / 255
    I, nv, L = S['meta']['image'], len(S['pos']) // 3, []
    for r in S['meta']['roches']:
        lo, hi, N_ = np.array(r['boite'][:3]), np.array(r['boite'][3:]), []
        for q in r['niveaux']:
            k = np.arange(q['v'], q['v'] + q['nv'])
            N_.append((lo + np.stack([S['pos'][k + j * nv] for j in range(3)], 1) / 65535. * (hi - lo), deoctaedre(np.stack([S['nor'][k], S['nor'][k + nv]], 1)),
                       np.stack([S['uv'][k], S['uv'][k + nv]], 1) / 65535., S['ix'][q['i']:q['i'] + q['ni']].reshape(-1, 3).astype(int)))
        L.append((r, N_, S['empreintes'][r['empreinte'] * N * N:][:N * N].reshape(N, N)))
    c = I['cote']
    return L, dict(x=(P[:c, :c] * 2 - 1) * I['normale'], y=(P[:c, c:] * 2 - 1) * I['normale'], creux=P[c:, :c], hauteur=(P[c:, c:] - .5) * I['relief']), S['meta']


def silhouette(v, t, az, el, n=420):
    """ombre portée du maillage (repère de Blender) sur un écran, vue de l’azimut az sous l’élévation el ; seulement ce qui dépasse du sol"""
    import cv2
    a, e = np.radians(az), np.radians(el)
    d, h = np.array([-np.sin(a), np.cos(a), 0]), np.array([-np.cos(a) * np.sin(e), -np.sin(a) * np.sin(e), np.cos(e)])
    return lambda s: _peindre(cv2, np.stack([v @ d, v @ h], 1) * s + n / 2, t, n)


def _peindre(cv2, p, t, n):
    m = np.zeros((n, n), np.uint8)
    for f in np.round(p * 16).astype(np.int32)[t]:
        cv2.fillConvexPoly(m, f, 1, lineType=cv2.LINE_8, shift=4)
    return m > 0


def controle():
    d, g = np.load(os.path.join(TRAVAIL, 'taille.npz')), np.load(os.path.join(TRAVAIL, 'planche.npz'))
    L, P, meta = lues()
    L = [x for x in L if x[0]['id'] == x[0]['forme']]                          # chaque roche une fois
    dire('roche         a × b × c (m)     triangles     fermés | écart au modèle, % de la taille (moyen / 99 %), par niveau | silhouette fausse, % | empreinte : hauteur 50/95 %, distance 95/99 % | normale lue contre cuite | contre l’origine lissée : sommets, carte')
    for r, niv, e in L:
        taille = max(r['a'], r['c'])
        V, T = d[r['id'] + ' fin-V'], d[r['id'] + ' fin-T']
        x = jeu(d['%s v' % r['id']])
        B = [blender(q[0]) for q in niv]
        # recentrage de la livraison : même décalage pour tous
        w = np.concatenate([jeu(np.load(os.path.join(TRAVAIL, 'niveaux.npz'))['%s v%d' % (r['id'], i)]) for i in range(3)])
        dec = blender(np.array([(w[:, 0].min() + w[:, 0].max()) / 2, 0, (w[:, 2].min() + w[:, 2].max()) / 2]))
        V = V - dec
        Q, _ = semer(V, T, 5000)
        Q = Q[Q[:, 2] > 0]
        ec, si, fe = [], [], []
        for v, q in zip(B, niv):
            k = np.round(v * 1e4).astype(int)
            _, j = np.unique(k, axis=0, return_inverse=True)
            t = j.reshape(-1)[q[3]]
            t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
            fe.append(controle_ferme(t))
            z = plus_pres(v, q[3], Q)[2] / taille * 100
            ec.append('%.2f/%.1f' % (z.mean(), np.percentile(z, 99)))
            f = [(silhouette(V, T, az, el)(380 / taille / 1.3), silhouette(v, q[3], az, el)(380 / taille / 1.3)) for az, el in ((0, 8), (50, 8), (100, 8), (150, 8), (25, 35), (115, 35))]
            si.append('%.1f' % (100 * np.mean([(a ^ b).sum() / a.sum() for a, b in f])))
        m = 187
        H = dessus(niv[0][0], niv[0][3], (-r['a'] / 2, -r['c'] / 2, r['a'] / 2, r['c'] / 2), m)
        h = bilineaire(e.astype(float), m)
        dedans, h = H > .02 * r['b'], np.where(h < 4, 0, h * r['b'] / 255)
        dh = np.abs(h - H)[dedans] / taille * 100
        X, Z = np.meshgrid(np.linspace(-r['a'] / 2, r['a'] / 2, m), np.linspace(-r['c'] / 2, r['c'] / 2, m))
        pts = np.stack([X, h, Z], -1)[h > .02 * r['b']]
        dd = plus_pres(niv[0][0], niv[0][3], pts[::7])[2] / taille * 100
        # normale décodée comme dans le jeu, comparée à la cuisson
        v, n, u, t = niv[0]
        uu = np.stack([u[t][..., 0], 1 - u[t][..., 1]], -1)
        f, w = trame(uu, COTE)
        k = (f >= 0) & g['plein']
        M = reperes(v, t, uu, n, f[k], w[k])
        x, y = P['x'][k], P['y'][k]
        o = blender(normees((M @ np.stack([x, y, np.sqrt(np.clip(1 - x * x - y * y, .0064, 1))], 1)[..., None])[..., 0]))
        an = np.degrees(np.arccos(np.clip((o * g['objet'][k]).sum(1), -1, 1)))
        # la même, et celle des sommets, comparées à la surface d’origine sans passer par la cuisson : une erreur de codage commune aux deux ne se verrait pas autrement
        z = np.random.default_rng(1).choice(k.sum(), 3000, replace=False)
        fz, wz = f[k][z], w[k][z][..., None]
        pf, kf, _ = plus_pres(V, T, blender((v[t[fz]] * wz).sum(1)))
        ref = normees((normales(V, T)[T[kf]] * bary(V, T, kf, pf)[..., None]).sum(1))
        vrai = [np.degrees(np.arccos(np.clip((q * ref).sum(1), -1, 1))).mean() for q in (blender(normees((n[t[fz]] * wz).sum(1))), o[z])]
        dire('%-11s %.2f × %.2f × %.2f  %-15s %s | %s | %s | %.1f/%.1f  %.1f/%.1f | %.1f° (95 %% : %.0f°) | %.0f° %.0f°' % (r['id'], r['a'], r['b'], r['c'], '/'.join(str(len(q[3])) for q in niv), 'oui' if all(fe) else fe,
             '  '.join(ec), ' '.join(si), np.median(dh), np.percentile(dh, 95), np.percentile(dd, 95), np.percentile(dd, 99), an.mean(), np.percentile(an, 95), *vrai))


# ======================================================================================================================= 8. les rendus de contrôle
SOLS = {CALCAIRE: 'herbe', RHYOLITE: 'terre', GALETS: 'sable'}                  # le sol posé sous chaque roche, pour juger de l’assise


def rendus(par=4, large=1280, rayons=24, seules=None):
    """par rangées : le modèle d’origine, puis les trois niveaux livrés ; matière du sol en projection sur les trois axes, normales et creux relus dans la planche"""
    import bpy
    L, P, meta = lues()
    L = [x for x in L if x[0]['id'] == x[0]['forme']]
    d, w = np.load(os.path.join(TRAVAIL, 'taille.npz')), np.load(os.path.join(TRAVAIL, 'niveaux.npz'))
    M_ = {t['id']: (t, c, h, r) for t, c, x, y, h, r in livrees()}
    natures = {t['natures'][0]: k for k, (t, c, h, r) in M_.items()}
    os.makedirs(os.path.join(TRAVAIL, 'rendus'), exist_ok=True)
    for groupe in range(0, len(L), par):
        if seules and groupe // par + 1 not in seules:
            continue
        G = L[groupe:groupe + par]
        bpy.ops.wm.read_factory_settings(use_empty=True)
        S = bpy.context.scene

        def image(nom, a, brut=True):
            z = np.ones(a.shape[:2] + (4,), np.float32)
            z[..., :3] = a if a.ndim == 3 else a[..., None]
            i = bpy.data.images.new(nom, a.shape[1], a.shape[0], float_buffer=True, is_data=brut)
            i.colorspace_settings.name = 'Non-Color' if brut else 'Linear Rec.709'
            i.pixels.foreach_set(z[::-1].ravel())
            i.update()
            return i

        def matiere(nom, ident, normale=None, creux=None, photo=None, dessin=1):
            t, c, h, r = M_[ident]
            c = np.array(t['moyenne'], np.float32) * (1 - dessin) + c * dessin
            m = bpy.data.materials.new(nom)
            m.use_nodes = True
            N_, K_ = m.node_tree.nodes, m.node_tree.links
            b = N_['Principled BSDF']
            b.inputs['Specular IOR Level'].default_value = .3
            o, e = N_.new('ShaderNodeTexCoord'), N_.new('ShaderNodeVectorMath')
            e.operation, e.inputs[1].default_value = 'SCALE', (1, 1, 1)
            e.inputs['Scale'].default_value = 1 / t['taille']
            K_.new(o.outputs['Object'], e.inputs[0])

            def tex(a, brut=True):
                x = N_.new('ShaderNodeTexImage')
                x.image, x.projection, x.projection_blend = image(ident, a, brut), 'BOX', .3
                K_.new(e.outputs[0], x.inputs[0])
                return x.outputs[0]
            couleur = tex(c, False)
            if creux is not None:
                x, y, z = N_.new('ShaderNodeTexImage'), N_.new('ShaderNodeMix'), N_.new('ShaderNodeMath')
                x.image = image('creux', creux)
                z.operation, z.inputs[1].default_value = 'POWER', .8
                K_.new(x.outputs[0], z.inputs[0])
                y.data_type, y.blend_type = 'RGBA', 'MULTIPLY'
                y.inputs['Factor'].default_value = 1
                K_.new(couleur, y.inputs['A']); K_.new(z.outputs[0], y.inputs['B'])
                couleur = y.outputs['Result']
            K_.new(couleur, b.inputs['Base Color']); K_.new(tex(r), b.inputs['Roughness'])
            g = N_.new('ShaderNodeBump')
            g.inputs['Distance'].default_value = 1
            K_.new(tex(h), g.inputs['Height'])
            if normale is not None or photo:
                x, y = N_.new('ShaderNodeTexImage'), N_.new('ShaderNodeNormalMap')
                if photo:
                    x.image = bpy.data.images.load(photo)
                    x.image.colorspace_settings.name = 'Non-Color'
                else:
                    x.image, y.space = image('normale', normale * .5 + .5), 'OBJECT'
                K_.new(x.outputs[0], y.inputs['Color']); K_.new(y.outputs[0], g.inputs['Normal'])
            K_.new(g.outputs[0], b.inputs['Normal'])
            return m
        pas, haut = 1.32, []
        y = 0.
        for q, (r, niv, _) in enumerate(G):
            R = next(x for x in ROCHES if x[0] == r['id'])
            taille = max(r['a'], r['c'])
            c = jeu(np.concatenate([w['%s v%d' % (r['id'], i)] for i in range(3)]))
            dec = blender(np.array([(c[:, 0].min() + c[:, 0].max()) / 2, 0, (c[:, 2].min() + c[:, 2].max()) / 2]))
            f = None if R[5] or not R[1] else glob.glob(os.path.join(MODELES, R[1], 'textures', '*_nor_gl_*'))[0]
            y = -q * pas * .92
            haut.append(y)
            for k in range(4):
                if k == 0:
                    v, t, u = d[r['id'] + ' fin-v'] - dec, d[r['id'] + ' fin-t'], d[r['id'] + ' fin-uv']
                    m = matiere('o', natures[r['matiere']], photo=f, dessin=r['dessin'])
                else:
                    v, n, u, t = niv[k - 1]
                    u = np.stack([u[t][..., 0], 1 - u[t][..., 1]], -1)
                    fa, wa = trame(u, COTE)
                    z = np.zeros((COTE, COTE, 3), np.float32)
                    g = fa >= 0
                    o_ = reperes(v, t, u, n, fa[g], wa[g])
                    a, b_ = P['x'][g], P['y'][g]
                    z[g] = blender(normees((o_ @ np.stack([a, b_, np.sqrt(np.clip(1 - a * a - b_ * b_, .0064, 1))], 1)[..., None])[..., 0]))
                    m = matiere('n%d' % k, natures[r['matiere']], etaler(z, g), P['creux'], dessin=r['dessin'])
                    v = blender(v)
                o = objet('%s%d' % (r['id'], k), v, t, u)
                o.data.materials.append(m)
                o.scale = (1 / taille,) * 3
                o.location = (k * pas, y, 0)
        for q, (r, _, _) in enumerate(G):                                      # le sol de chaque rangée, à la même échelle que la roche
            taille = max(r['a'], r['c'])
            x0, x1, y0, y1 = -pas, 4 * pas, haut[q] - pas * .46 - (3 if q == len(G) - 1 else 0), haut[q] + pas * .46 + (3 if q == 0 else 0)
            p = np.array([(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)]) * taille
            o = objet('sol%d' % q, p, np.array([[0, 1, 2], [0, 2, 3]]))
            o.scale = (1 / taille,) * 3
            o.data.materials.append(matiere('sol', SOLS[r['nature']]))
        so = bpy.data.lights.new('s', 'SUN')
        so.energy, so.angle, so.color = 4.6, .0095, (1, .93, .82)
        o = bpy.data.objects.new('s', so)
        o.rotation_euler = (np.radians(58), 0, np.radians(-48))
        S.collection.objects.link(o)
        S.world = bpy.data.worlds.new('w')
        S.world.use_nodes = True
        b = S.world.node_tree.nodes['Background'].inputs
        b[0].default_value, b[1].default_value = (.5, .62, .85, 1), .6
        ca = bpy.data.cameras.new('c')
        ca.type, ca.ortho_scale = 'ORTHO', 4 * pas
        o = bpy.data.objects.new('c', ca)
        el, ym = np.radians(24), haut[len(haut) - 1] / 2
        o.location, o.rotation_euler = (1.5 * pas, ym - 20 * np.cos(el), 20 * np.sin(el) + .16), (np.pi / 2 - el, 0, 0)
        S.collection.objects.link(o)
        S.camera = o
        S.render.engine = 'CYCLES'
        S.cycles.samples, S.cycles.use_denoising, S.cycles.max_bounces = rayons, True, 3
        S.render.threads_mode, S.render.threads = 'FIXED', 2
        S.render.resolution_x, S.render.resolution_y = large, int(large / (4 * pas) * (len(G) * pas * .92 * np.sin(el) + .62))
        S.view_settings.view_transform = 'AgX'
        S.render.image_settings.file_format = 'PNG'
        S.render.filepath = os.path.join(TRAVAIL, 'rendus', 'roches-%d.png' % (groupe // par + 1))
        t0 = time.time()
        silence(bpy.ops.render.render, write_still=True)
        dire(S.render.filepath, '%.0f s' % (time.time() - t0))


ETAPES = {'telecharger': telecharger, 'sculpter': lambda: [sculpter(r[0]) for r in ROCHES if not r[1]], 'tailler': tailler, 'assembler': assembler, 'cuire': cuire, 'convertir': convertir, 'livrer': livrer, 'controle': controle, 'rendus': rendus}

if __name__ == '__main__':
    e = sys.argv[1:] or ['?']
    for k in (list(ETAPES) if e == ['tout'] else e):
        if k not in ETAPES:
            sys.exit('étapes : ' + ', '.join(ETAPES) + ' (ou « tout »)')
        ETAPES[k]()
