#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : ce que montre la carte (villes, sommets, mers, pays, frontieres) et le plus haut relief par case, etape 4.

  python3 carte.py <travail>

Lit <travail>/brut (villes.pkl et sommets.pkl : Overture, donc OpenStreetMap, ODbL ; ne/ : Natural Earth, domaine public) et les tuiles deja
faites (<travail>/tuiles). Ecrit <travail>/carte.pkl. A relancer quand toutes les tuiles sont la : le plus haut relief vient d'elles.
"""
import glob, math, os, pickle, re, sys, unicodedata
import numpy as np
import shapefile
from concurrent.futures import ThreadPoolExecutor
from scipy.spatial import cKDTree
from shapely.geometry import shape, LineString
import sources as S
import tuile as T
from latin import latin

LON, LAT = (-32.0, 46.0), (27.0, 72.0)
SOMMETS = dict(cote=8192, pas=25)
dedans = lambda lo, la: LON[0] <= lo <= LON[1] and LAT[0] <= la <= LAT[1]
propre = lambda n: re.sub(r'\s+', ' ', re.sub(r"\s*[\(\[].*?[\)\]]", '', (n or '').split(' / ')[0].split(' - ')[0].split(';')[0])).strip().replace("'", '’')


def lit(W, n):
    f = glob.glob('%s/brut/ne/%s/*.shp' % (W, n))[0]
    for s in shapefile.Reader(f, encoding='utf-8', encodingErrors='replace').iterShapeRecords():
        yield s.shape.__geo_interface__, {k.lower(): v for k, v in s.record.as_dict().items()}


def grand(n):
    return n[:1].upper() + n[1:]


def sans_accent(n):
    return re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in unicodedata.normalize('NFD', n.lower()) if not unicodedata.combining(c))).strip()


BEAUX = {'Lac Constance': 'Lac de Constance', 'Lac Côme': 'Lac de Côme', 'Lac Garde': 'Lac de Garde', 'Lac Neagh': 'Lough Neagh', 'Lac Lake Srednye Kuyto': 'Lac Kouïto', 'Lac Dąbie Lake': 'Lac Dąbie', 'Lac Ozero Kolozero': 'Lac Kolozero',
         'Lac Tibériade': 'Lac de Tibériade', 'Lac Bracciano': 'Lac de Bracciano', 'Lac Schwerin': 'Lac de Schwerin', 'Lac IJsselmeer': 'IJsselmeer', 'Leòdhas agus na Hearadh': 'Île de Lewis', 'Leòdhas': 'Île de Lewis', 'Frisian': 'Îles de la Frise',
         'Insula Sfântu Gheorghe': 'Saint-Georges', 'Libyan Plateau': 'Plateau libyen', 'Azov height': 'Hauteurs d’Azov', 'Prydniprovs’ka Vysochyna': 'Hauteurs du Dniepr', 'Punta Penia': 'Marmolada', 'Böhmerwald': 'Forêt de Bohême', 'Alföld': 'Grande plaine hongroise'}


def villes(W):
    V = [v for v in pickle.load(open(W + '/brut/villes.pkl', 'rb')) if v[4] and v[0] and v[5] >= 4000 and dedans(v[6], v[7])]
    V.sort(key=lambda v: -v[5])
    x, z = S.vers_monde([v[6] for v in V], [v[7] for v in V])
    cap = [p for g, p in lit(W, 'ne_10m_populated_places') if p['adm0cap'] == 1 and dedans(p['longitude'], p['latitude'])]
    capitales, ajout = set(), []
    for p in cap:
        a, b = (float(q[0]) for q in S.vers_monde([p['longitude']], [p['latitude']]))
        n = {sans_accent(q) for q in (p['name'], p.get('name_fr'), p.get('name_en'), p['nameascii']) if q}
        q = [int(k) for k in np.where(np.hypot(x - a, z - b) < 20000)[0] if {sans_accent(w) for w in V[k][:3] if w} & n]
        if q:
            capitales.add(q[0])
        else:                                        # Monaco, La Valette, Saint-Marin : pas une « ville » dans la base
            ajout.append((propre(p.get('name_fr') or p['name']), a, b, p['pop_max']))
    # deux fois la meme ville (la commune et l'agglomeration) : la plus peuplee
    out, arbre = [], cKDTree(np.stack([x, z], 1))
    noms = [propre(latin(v[0], v[3]) if latin(v[0], v[3]) == v[0] or not v[2] else latin(v[2], v[3])) for v in V]
    sorti = set()
    for i, v in enumerate(V):
        if i in sorti or not noms[i]:
            continue
        for j in arbre.query_ball_point((x[i], z[i]), 9000):
            if j > i and noms[j] == noms[i]:
                sorti.add(j)
        p = v[5]
        out.append((noms[i][:32], float(x[i]), float(z[i]), 0 if p >= 1e6 else 1 if p >= 3e5 else 2 if p >= 1e5 else 3 if p >= 3e4 else 4 if p >= 1e4 else 5, int(i in capitales)))
    for nom, a, b, p in ajout:
        out.append((nom, a, b, 2 if p >= 1e5 else 3, 1))
    out.sort(key=lambda v: v[3])                     # tri stable : du plus grand au plus petit
    print(len(out), 'villes', len(capitales), 'capitales, plus', [q[0] for q in ajout], [sum(v[3] == r for v in out) for r in range(6)])
    return out


def reperes(W):
    """[(nom, x, z, genre, altitude ou 0, rang)] ; genre 0 sommet, 1 ile, 2 lac, 3 mer, 4 massif ou region, 5 cap"""
    R = []
    P = [v for v in pickle.load(open(W + '/brut/sommets.pkl', 'rb')) if v[3] in ('peak', 'volcano') and v[4] and 150 < v[4] < 5700]
    P.sort(key=lambda v: -v[4])
    x, z = S.vers_monde([v[6] for v in P], [v[7] for v in P])
    # isolement : distance au plus proche sommet plus haut
    iso = np.full(len(P), 1e7)
    for k in range(1, len(P)):
        iso[k] = np.hypot(x[:k] - x[k], z[:k] - z[k]).min()
    n = 0
    for k, v in enumerate(P):
        if iso[k] < 5000 or v[4] < 300 and iso[k] < 30000:
            continue
        nom = propre(v[0] or (v[1] if latin(v[1]) == v[1] or not v[2] else v[2]))
        nom = grand(latin(nom))
        if nom:
            R.append((BEAUX.get(nom, nom)[:32], float(x[k]), float(z[k]), 0, int(round(v[4])), 0 if iso[k] > 120000 else 1 if iso[k] > 45000 else 2 if iso[k] > 18000 else 3 if iso[k] > 9000 else 4))
            n += 1
    print(n, 'sommets', [sum(r[5] == q for r in R) for q in range(5)])
    vus = set()

    def pose(g, p, genre, rang):
        nom = p.get('name_fr') or p.get('name')
        if not nom:
            return
        q = shape(g)
        c = q if q.geom_type == 'Point' else q.representative_point()
        if not dedans(c.x, c.y) or (grand(propre(nom)), genre) in vus:
            return
        vus.add((grand(propre(nom)), genre))
        a, b = S.vers_monde([c.x], [c.y])
        n = grand(propre(nom))
        R.append((BEAUX.get(n, n)[:32], float(a[0]), float(b[0]), genre, 0, rang))
    for g, p in lit(W, 'ne_10m_geography_marine_polys'):
        pose(g, p, 3, min(4, int(p['scalerank']) // 2))
    for g, p in lit(W, 'ne_10m_geography_regions_polys'):
        f = p['featurecla']
        if f not in ('Continent', 'Coast', 'Geoarea', 'Desert'):
            pose(g, p, 1 if f.startswith('Island') else 4, min(4, max(0, int(p['scalerank']) - 1)))
    for g, p in lit(W, 'ne_10m_geography_regions_points'):
        pose(g, p, 1 if p['featurecla'] == 'island' else 5, 3)
    for g, p in lit(W, 'ne_10m_lakes'):
        if p.get('name_fr') or p.get('name'):
            pose(g, dict(p, name_fr=('' if re.match(r'(lac|lagune|mer|loch|lough)\b', (p.get('name_fr') or p['name']).lower()) else 'Lac ') + (p.get('name_fr') or p['name'])), 2, min(4, max(1, int(p['scalerank']) - 2)))
    iles = [v for v in pickle.load(open(W + '/brut/sommets.pkl', 'rb')) if v[3] == 'island' and max(v[8] * math.cos(math.radians(v[7])), v[9]) * 111 > 4]
    iles.sort(key=lambda v: -(v[8] * v[9]))
    ix, iz = S.vers_monde([v[6] for v in iles], [v[7] for v in iles])
    deja = np.array([(r[1], r[2]) for r in R if r[3] == 1])
    n = 0
    for k, v in enumerate(iles):
        nom = grand(propre(latin(v[0] or (v[1] if latin(v[1]) == v[1] or not v[2] else v[2]))))
        km = max(v[8] * math.cos(math.radians(v[7])), v[9]) * 111
        if not nom or any(math.hypot(a - ix[k], b - iz[k]) < km * 600 for a, b in deja) or (nom, 1) in vus:
            continue
        vus.add((nom, 1))
        R.append((BEAUX.get(nom, nom)[:32], float(ix[k]), float(iz[k]), 1, 0, 2 if km > 40 else 3 if km > 15 else 4))
        n += 1
    print(n, 'iles en plus ;', {g: sum(r[3] == g for r in R) for g in range(6)})
    return R


def pays(W):
    """[(nom, code, x, z, rang)], frontieres : [tableau Nx2]"""
    L = []
    import aeroports as AE
    noms = AE.lire_pays(W + '/brut/ne')
    for g, p in lit(W, 'ne_10m_admin_0_countries'):
        c = p['iso_a2_eh']
        if c in ('-99', None) or not dedans(p['label_x'], p['label_y']):
            continue
        x, z = S.vers_monde([p['label_x']], [p['label_y']])
        L.append((grand(noms.get(c, p['name_fr']).replace("'", '’')), c, float(x[0]), float(z[0]), min(5, int(p['labelrank']) - 1)))
    F = []
    for g, p in lit(W, 'ne_10m_admin_0_boundary_lines_land'):
        f = p['fclass_fr'] or p['featurecla']
        if f.startswith(('Unrecognized', 'Claim', 'Overlay')):
            continue
        for l in ([g['coordinates']] if g['type'] == 'LineString' else g['coordinates']):
            a = np.array(l)
            k = (a[:, 0] > LON[0]) & (a[:, 0] < LON[1] + 2) & (a[:, 1] > LAT[0] - 1) & (a[:, 1] < LAT[1] + 1)
            for m in np.split(np.arange(len(a)), np.where(np.diff(k.astype('i4')) != 0)[0] + 1):
                if len(m) < 2 or not k[m[0]]:
                    continue
                x, z = S.vers_monde(a[m, 0], a[m, 1])
                q = np.array(LineString(np.stack([x, z], 1)).simplify(200).coords)
                F.append(q)
    print(len(L), 'pays', len(F), 'lignes de frontiere', sum(len(f) for f in F), 'points')
    return L, F, noms


def sommets(W):
    """le plus haut relief de chaque case de 8 192 m, lu dans les tuiles les plus fines deja faites"""
    c = SOMMETS['cote']
    x0, z0, x1, z1 = -3727360, -3719168, 3719168, 2916352
    x0, z0 = x0 // 131072 * 131072, z0 // 131072 * 131072
    l, h = -(-(x1 - x0) // 131072) * 16, -(-(z1 - z0) // 131072) * 16
    g, fin = np.zeros((h, l), 'f4'), np.full((h, l), 9, 'u1')

    def une(q):
        n, i, j = q
        try:
            r = pickle.load(open('%s/tuiles/%d/%d_%d.pkl' % (W, n, i, j), 'rb'))
        except Exception:
            return None
        return (q, T.altitudes_de(r)) if isinstance(r, dict) and T.altitudes_de(r) is not None else None
    L = []
    for n in (5, 4, 3):
        d = '%s/tuiles/%d' % (W, n)
        L += [(n, *(int(v) for v in f[:-4].split('_'))) for f in (os.listdir(d) if os.path.isdir(d) else ()) if f.endswith('.pkl')]
    with ThreadPoolExecutor(4) as ex:
        for r in ex.map(une, L):
            if r is None:
                continue
            (n, i, j), a = r
            m = 2 ** n // 2                          # cases de 8 192 m par cote
            k = (a.shape[0] - 1) // m
            if k < 1:
                continue
            for y in range(m):
                for x in range(m):
                    Y, X = (j * 4096 * 2 ** n - z0) // c + y, (i * 4096 * 2 ** n - x0) // c + x
                    if 0 <= Y < h and 0 <= X < l and n <= fin[Y, X]:
                        g[Y, X] = a[y * k:y * k + k + 1, x * k:x * k + k + 1].max()
                        fin[Y, X] = n
    v = np.minimum(np.ceil(np.maximum(g, 0) / SOMMETS['pas']), 255).astype('u1')
    print('sommets par case', v.shape, 'plus haut', g.max(), 'finesse', {n: int((fin == n).sum()) for n in (3, 4, 5, 9)})
    return dict(x0=int(x0), z0=int(z0), l=int(l), h=int(h), v=v)


if __name__ == '__main__':
    W = sys.argv[1]
    P, F, noms = pays(W)
    pickle.dump(dict(villes=villes(W), reperes=reperes(W), pays=P, frontieres=F, noms=noms, sommets=sommets(W)), open(W + '/carte.pkl', 'wb'))
