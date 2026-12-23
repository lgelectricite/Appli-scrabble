"""Corniche, D4 : ce qui borde la route. b/c_r.bin : batiments, arbres, objets.
   python3 -I outils/corniche/habillage.py <travail>
Lit reseau.bin (D2), s/c_r.bin (D3), la BD TOPO, la photo et le lidar. Tout est reel sauf le mobilier, pose selon des regles."""
import collections, json, math, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import shapely
from shapely import STRtree
from scipy import ndimage
from scipy.spatial import cKDTree
from commun import DST, H, L, SEC, TUI, X0, Z0, lire_json, lire_paquet, monde, paquet, sources
from planches import Reseau
from sol import etalonner, tuiles_presentes, surfaces_topo, mer8, en_mer

T0 = time.time()
# types d'objets (ot), dans l'ordre du cahier §2.6
LAMPE, PANNEAU, FEU, BANC, POUBELLE, ABRIBUS, BORNE, PLOT, BARRIERE, PORTAIL, HORODATEUR, BOITE, TABLE, JARDINIERE, FONTAINE, ARMOIRE, VOITURE, SCOOTER, ILOT, BOUEE, CHAISE, BITTE = range(22)
# variantes des panneaux (op)
P_30, P_50, P_70, P_GAUCHE, P_DROITE, P_LACETS, P_STOP, P_CEDEZ, P_VILLAGE, P_SORTIE, P_GIRATOIRE, P_DESCENTE, P_INTERDIT, P_VUE, P_TUNNEL, P_CHEVRON = range(16)
PARASOL, ALEP, CYPRES, PALMIER, OLIVIER, PLATANE, LAURIER, BOUGAIN, AGAVE, AGRUME, BUISSON = range(11)
# hasard repetable : la meme donnee donne toujours le meme decor
hasard = lambda *a: (math.sin(sum(v * k for v, k in zip(a, (12.9898, 78.233, 37.719, 4.581)))) * 43758.5453) % 1


def dire(*a):
    print('%6.0f s ' % (time.time() - T0), *a, flush=True)


def rvb565(c):
    r, g, b = (int(min(255, max(0, round(v * 255)))) for v in c)
    return (r >> 3) << 11 | (g >> 2) << 5 | b >> 3


class Terrain:
    """relief fin livre (s/c_r.bin)"""

    def __init__(self):
        self.t = {}
        for n in os.listdir(os.path.join(DST, 's')):
            q = lire_paquet(os.path.join(DST, 's', n))
            h = q['h'].reshape(-1, 257, 257)
            for k, c in enumerate(q['meta']['tuiles']):
                self.t[tuple(int(v) for v in c.split('_'))] = h[k].astype('f4') * .05 - 20

    def en(self, x, z):
        i, j = int((x - X0) // TUI), int((z - Z0) // TUI)
        h = self.t.get((i, j))
        if h is None:
            return float('nan')
        u, v = (x - X0 - i * TUI) / 2, (z - Z0 - j * TUI) / 2
        a, b = min(255, int(u)), min(255, int(v))
        u, v = u - a, v - b
        return float((h[b, a] * (1 - u) + h[b, a + 1] * u) * (1 - v) + (h[b + 1, a] * (1 - u) + h[b + 1, a + 1] * u) * v)


# ------------------------------------------------------------------ la route
class Route:
    def __init__(self):
        N = self.N = Reseau()
        self.arbre = cKDTree(N.p)
        self.t = np.stack([N.n[:, 1], -N.n[:, 0]], 1)
        self.dr = N.R['dr'].astype(int)
        nb = np.diff(N.deb)
        self.tr = np.repeat(np.arange(N.nt), nb)
        self.cl = N.R['cl'][self.tr].astype(int)
        q, g = [], []
        for t in range(N.nt):
            i = np.arange(N.deb[t], N.deb[t + 1])
            A, B = N.p[i] - N.n[i] * N.lg[i, None], N.p[i] + N.n[i] * N.ld[i, None]
            q.append(np.stack([A[:-1], A[1:], B[1:], B[:-1], A[:-1]], 1))
            g.append(i[:-1])
        self.quads = shapely.buffer(shapely.polygons(np.concatenate(q)), 0)
        self.qi = np.concatenate(g)
        l = [shapely.Polygon(S[a][:, :2]) for S, b, T in N.mail.values() for a in T]
        self.tri = np.array(l, object)
        self.ouverts = np.concatenate([self.quads[(self.dr[self.qi] & 1) == 0], self.tri])      # a l'air libre
        self.arb = STRtree(self.ouverts)
        # couloir : du mur gauche au mur droit (0,3 m de plus), ou 0,7 m au-dela du bitume s'il n'y a pas de mur : aucune maison n'y entre.
        # un coin qui depasserait d'un doigt du mur de la rue arreterait net une voiture qui le frotte
        a = {}
        for c in 'gd':
            a[c] = N.R['l' + c] * .05 + np.where(N.R['b' + c].astype(int) > 2, np.maximum(N.R['a' + c] * .05 + .3, .7), .7)
        g, d = a['g'], a['d']
        i = self.qi[(self.dr[self.qi] & 1) == 0]
        m = lambda v: np.maximum(v[i], v[i + 1])[:, None]                                                  # le plus large des deux bouts
        A, B = N.p[i] - N.n[i] * m(g), N.p[i] + N.n[i] * m(d)
        C, D = N.p[i + 1] - N.n[i + 1] * m(g), N.p[i + 1] + N.n[i + 1] * m(d)
        self.couloir = shapely.buffer(shapely.polygons(np.stack([A, C, D, B, A], 1)), 0)
        self.carb = STRtree(self.couloir)

    def pres(self, p, k=6, r=60):
        return self.arbre.query(p, k=k, distance_upper_bound=r)

    def ecart(self, x, z):
        """distance au bord du bitume le plus proche (negatif : dessus), point de route, cote"""
        d, i = self.pres((x, z), 8, 40)
        b = (1e9, -1, 0)
        for a, k in zip(d, i):
            if not np.isfinite(a) or self.dr[k] & 1:
                continue
            w = (np.array((x, z)) - self.N.p[k])
            e = float(w @ self.N.n[k])
            u = abs(float(w @ self.t[k]))
            m = math.hypot(max(0, abs(e) - (self.N.ld[k] if e > 0 else self.N.lg[k])), max(0, u - 1.2))
            if m == 0:
                m = abs(e) - (self.N.ld[k] if e > 0 else self.N.lg[k])
            if m < b[0]:
                b = (m, int(k), 1 if e > 0 else -1)
        return b


# ------------------------------------------------------------------ batiments
FACADES = [(.93, .78, .55), (.90, .66, .45), (.95, .85, .68), (.88, .60, .50), (.96, .90, .78), (.86, .72, .58), (.93, .72, .60), (.97, .94, .88), (.84, .56, .40), (.92, .83, .62)]
MODERNES = [(.93, .92, .89), (.88, .87, .84), (.96, .95, .92), (.82, .80, .76), (.90, .86, .78)]


def horaire(p):
    """contour dans le sens horaire vu du ciel (aire signee positive en x, z), sans point final double"""
    p = np.asarray(p, float)
    if np.allclose(p[0], p[-1]):
        p = p[:-1]
    a = .5 * float(np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1]))
    return p if a > 0 else p[::-1]


def batiments(travail, R, src, S):
    mnt, mns, photo = src
    l = lire_json(os.path.join(travail, 'corniche', 'topo', 'batiment.json'))
    G, P = [], []
    for f in l:
        g = f['geometry']
        if not g:
            continue
        for q in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]):
            o = shapely.Polygon([monde(a)[:2] for a in q[0]])
            if not o.is_valid:
                o = o.buffer(0)
            if o.geom_type != 'Polygon' or o.area < 7:
                continue
            G.append(o)
            P.append(f['properties'])
    G = np.array(G, object)
    cen = shapely.get_coordinates(shapely.centroid(G))
    d, k = R.arbre.query(cen, distance_upper_bound=175)
    ray = np.sqrt(shapely.area(G)) / 2
    garde = np.isfinite(d) & (d < 60 + ray)
    # au-dela de 60 m : seulement si on le voit d'un des points de route alentour
    arb = STRtree(G)
    loin = np.where(np.isfinite(d) & ~garde & (d < 150 + ray))[0]
    pts, qui = [], []
    for i in loin:
        for j in R.arbre.query_ball_point(cen[i], 150)[::9][:8]:
            if R.dr[j] & 1 or R.cl[j] == 2:
                continue
            pts.append((R.N.p[j], cen[i]))
            qui.append(i)
    if pts:
        seg = shapely.linestrings(np.array(pts))
        a, b = arb.query(seg, predicate='intersects')
        qui = np.array(qui)
        autre = b != qui[a]
        n = np.bincount(a[autre], minlength=len(seg))
        vu = np.unique(qui[n <= 1])
        garde[vu] = True
    # les batiments hauts se voient de plus loin
    haut = np.array([(p.get('hauteur') or 0) for p in P])
    garde |= np.isfinite(d) & (d < 160) & (haut > 24)
    ids = np.where(garde)[0]
    dire(len(G), 'batiments,', len(ids), 'retenus')
    dens = cKDTree(cen)
    out = []
    # passages sous immeuble : l'immeuble pose plus bas que la voute y est coupe en deux, ce qui touche le sol de part et d'autre,
    # et ce qui enjambe la rue, dont le pied est a 4,9 m au-dessus d'elle
    tun = np.where(R.dr[R.qi] & 1)[0]
    pq, py = R.quads[tun], R.N.y[R.qi[tun]]
    parb = STRtree(pq)
    polys = lambda g, m: [q for q in getattr(g, 'geoms', [g]) if q.geom_type == 'Polygon' and q.area > m]

    def morceaux(o):
        # une maison ne mord pas sur la route : on retire ce qui depasse
        c = R.arb.query(o, predicate='intersects')
        if len(c):
            q = polys(o.difference(shapely.union_all(R.ouverts[c]).buffer(.7)), 9)      # 70 cm : le contour est ensuite simplifie a 35 cm pres
            if not q:
                return []
            o = max(q, key=lambda g: g.area)
        c = R.carb.query(o, predicate='intersects')
        if len(c):
            q = polys(o.difference(shapely.union_all(R.couloir[c])), 9)
            if not q:
                return []
            o = max(q, key=lambda g: g.area)
        c = parb.query(o, predicate='intersects')
        if len(c):
            c = c[py[c] + 7.5 > np.nanmin([S.en(*q) for q in o.exterior.coords])]      # les vrais tunnels passent bien plus bas que les caves
        if not len(c):
            return [(o, None)]
        u = shapely.union_all(pq[c]).buffer(.5)
        return [(g, None) for g in polys(o.difference(u), 9)] + [(g, float(py[c].max()) + 4.9) for g in polys(o.intersection(u), 5)]
    lot = [(i, o, pl) for i in ids for o, pl in morceaux(G[i])]
    dire(sum(pl is not None for _, _, pl in lot), 'morceaux au-dessus d’une rue')
    for i, o, plancher in lot:
        p = P[i]
        x, z = cen[i]
        if o.is_empty or o.area < (5 if plancher else 7):
            continue
        o = o.simplify(.35)
        if o.geom_type != 'Polygon' or len(o.exterior.coords) < 4:
            continue
        c = horaire(o.exterior.coords)
        if len(c) > 60:
            c = horaire(o.simplify(1.2).exterior.coords)
        if len(c) > 120 or len(c) < 3:
            continue
        # pied et hauteur
        sol = np.array([S.en(*q) for q in c])
        if np.isnan(sol).any():
            continue
        pied = float(sol.min()) - .3
        b = o.bounds
        nx, nz = max(3, min(24, int((b[2] - b[0]) / 1))), max(3, min(24, int((b[3] - b[1]) / 1)))
        gx, gz = np.meshgrid(np.linspace(b[0], b[2], nx), np.linspace(b[1], b[3], nz))
        dedans = shapely.contains_xy(o.buffer(-.8) if o.area > 25 else o, gx, gz)
        toit = mns.en(gx, gz)
        v = toit[dedans]
        v = v[~np.isnan(v)]
        htopo = p.get('hauteur') or 0
        if len(v) > 3:
            goutt, faite, moy = np.percentile(v, 22), np.percentile(v, 92), np.median(v)
        else:
            goutt = faite = moy = float(np.median(sol)) + (htopo or 3.5)
        nu = mnt.en(gx, gz)[dedans]                      # le terrain dessous : sur une pente, les coins ne disent pas tout
        nu = nu[~np.isnan(nu)]
        sm = float(np.median(nu)) if len(nu) > 3 else float(np.median(sol))
        if moy - sm < 1.8:                              # le lidar ne voit rien : demoli, enterre ou plus recent que lui ; la BD TOPO est la plus fraiche
            if htopo < 3:
                continue
            goutt = faite = moy = sm + min(htopo, 45)
        # pente du toit
        t2 = np.where(dedans, toit, np.nan)
        sx, sz = (b[2] - b[0]) / max(1, nx - 1), (b[3] - b[1]) / max(1, nz - 1)
        gz_, gx_ = np.gradient(t2, sz, sx)
        g = np.hypot(gx_, gz_)
        g = g[~np.isnan(g)]
        inc = (g[(g > .16) & (g < .9)].size / g.size) if g.size > 5 else 0
        aire = o.area
        # couleur du toit
        q = photo.en(gx[dedans], gz[dedans]) if dedans.any() else np.array([[190, 170, 150]])
        ct = etalonner(np.median(q, 0)[None, None])[0, 0]
        rouge = float(ct[0] - ct[2])
        tt = 0
        if inc > .5 and aire < 1400 or (inc > .33 and rouge > .16 and aire < 900):
            w = np.arctan2(gz_, gx_)[(np.hypot(gx_, gz_) > .16) & ~np.isnan(gx_)]
            sect = np.bincount(((w + math.pi) / (math.pi / 2) + .5).astype(int) % 4, minlength=4) if len(w) else np.zeros(4)
            sect = np.sort(sect)[::-1]
            tt = 1 if sect.sum() and sect[:2].sum() > .74 * sect.sum() else 2
        hh = float(goutt if tt else moy) - pied
        if plancher is not None:                        # l'etage qui enjambe la rue
            hh -= plancher - pied
            pied, tt = plancher, 0
            if hh < 2:
                continue
        hh = max(2.4, hh)
        nat, us = p['nature'], p['usage_1']
        vois = len(dens.query_ball_point((x, z), 40))
        if nat in ('Eglise', 'Chapelle') or us == 'Religieux':
            st = 5
        elif nat in ('Fort, blockhaus, casemate', 'Château', 'Tour, donjon'):
            st = 6
        elif us == 'Annexe' or aire < 28 or (hh < 3.4 and aire < 60):
            st = 4
        elif us in ('Commercial et services', 'Industriel') or nat == 'Industriel, agricole ou commercial':
            st = 3
        elif hh > 9.5 and (tt or rouge > .14) and hh < 26 and vois > 9:
            st = 1
        elif hh > 11 or (not tt and aire > 420):
            st = 2
        elif vois > 26 and hh > 6:
            st = 1
        else:
            st = 0
        h1, h2, h3 = hasard(x, z), hasard(z, x, 1), hasard(x, z, 2)
        pal = MODERNES if st in (2, 6) and h2 > .2 else FACADES
        cf = np.array(pal[int(h1 * len(pal)) % len(pal)]) * (.94 + .1 * h3)
        if st == 6:
            cf = np.array((.72, .66, .56))
        # rez-de-chaussee : ce que la rue permet
        e, ip, _ = R.ecart(x, z)
        r = 1e9
        pr = shapely.Point(*R.N.p[ip]) if ip >= 0 else None
        fac = o.distance(pr) - max(R.N.lg[ip], R.N.ld[ip]) if pr is not None else 99
        rz = 4
        ville = ip >= 0 and R.dr[ip] & 4
        if fac < 8 and ville and st in (1, 2, 3) and (us == 'Commercial et services' or h2 < (.55 if vois > 18 else .2)):
            rz |= 1 | (16 if h3 > .35 else 0)
        if st in (0, 2) and h3 > .45:
            rz |= 2
        if st in (0, 1) and h1 > .5:
            rz |= 8
        if plancher is not None:
            rz = 0
        out.append({'c': c, 'pied': pied, 'h': hh, 'ct': rvb565(ct), 'cf': rvb565(cf), 'st': st, 'tt': tt, 'rz': rz, 'gr': int(h2 * 255), 'x': x, 'z': z, 'o': o})
    dire(len(out), 'batiments ecrits', dict(collections.Counter(b['st'] for b in out)), 'toits', dict(collections.Counter(b['tt'] for b in out)))
    return out, G


# ------------------------------------------------------------------ arbres
def arbres(travail, R, src, S, bat, tous):
    mnt, mns, photo = src
    veg = surfaces_topo(travail)[0]
    vp = [shapely.Polygon(a).buffer(0) for a, v, lo, hi in veg if len(a) > 3]
    vt = STRtree(vp)
    noms = {}
    gb = np.array([b['o'] for b in bat], object)
    tb = STRtree(gb)
    tg = STRtree(tous)                                 # y compris les maisons qu'on ne voit pas de la route
    M = mer8(travail)
    out = []
    pr = R.N.p[(R.dr & 1) == 0]
    ar = cKDTree(pr)
    for i, j in tuiles_presentes(travail):
        x0, z0 = X0 + i * TUI, Z0 + j * TUI
        if ar.query((x0 + 256, z0 + 256))[0] > 460:
            continue
        h = mns.fenetre(x0, z0, x0 + TUI, z0 + TUI) - mnt.fenetre(x0, z0, x0 + TUI, z0 + TUI)
        h = np.nan_to_num(h, nan=0)
        h[h > 32] = 0
        lis = ndimage.gaussian_filter(h, 1.4)
        c = []
        for taille, lo, hi in ((5, 1.0, 3.2), (9, 3.2, 7), (15, 7, 32)):
            m = (ndimage.maximum_filter(lis, taille) == lis) & (lis >= lo) & (lis < hi)
            v, u = np.where(m)
            c.append(np.stack([x0 + (u + .5) / 2, z0 + (v + .5) / 2, h[v, u], lis[v, u], np.full(len(u), taille)], 1))
        c = np.concatenate(c)
        d, k = ar.query(c[:, :2], distance_upper_bound=95)
        ok = np.isfinite(d) & ((d < 30) | (c[:, 2] > 3) & (d < 55) | (c[:, 2] > 5.5))
        c, d = c[ok], d[ok]
        if not len(c):
            continue
        pt = shapely.points(c[:, :2])
        a, _ = tb.query(pt, predicate='dwithin', distance=.6)
        hors = np.ones(len(c), bool)
        hors[a] = False
        hors[tg.query(pt, predicate='within')[0]] = False
        p = photo.en(c[:, 0], c[:, 1])
        vert = p[:, 1] - (p[:, 0] + p[:, 2]) / 2
        lum = p.mean(1)
        dansveg = np.zeros(len(c), bool)
        dansveg[np.unique(vt.query(pt, predicate='within')[0])] = True
        hors &= dansveg | (vert > 5) | (lum < 75) & (vert > 1)
        c, d, p, vert, lum, dansveg = (v[hors] for v in (c, d, p, vert, lum, dansveg))
        # espacement : les grands d'abord
        o = np.argsort(-c[:, 2])
        c, d, p, vert, lum, dansveg = (v[o] for v in (c, d, p, vert, lum, dansveg))
        t = cKDTree(c[:, :2])
        mort = np.zeros(len(c), bool)
        for q in range(len(c)):
            if mort[q]:
                continue
            r = min(7.5, 1.3 + .42 * c[q, 2]) * (1 if d[q] < 35 else 1.5)
            for w in t.query_ball_point(c[q, :2], r):
                if w > q:
                    mort[w] = True
        for q in np.where(~mort)[0]:
            x, z, ha = c[q, 0], c[q, 1], float(c[q, 2])
            e, ip, cote = R.ecart(x, z)
            if e < .9:                                  # le tronc ne pousse pas sur le bitume
                if e < -2.6 or ip < 0:
                    continue
                m = 1.1 - e
                x, z = x + R.N.n[ip][0] * cote * m, z + R.N.n[ip][1] * cote * m
                if R.ecart(x, z)[0] < .7 or len(tb.query(shapely.Point(x, z), predicate='dwithin', distance=.4)):
                    continue
            if en_mer(M, np.array([x]), np.array([z]))[0] > .6:
                continue
            # la forme de la couronne dit l'essence
            iu, iv = int((c[q, 0] - x0) * 2), int((c[q, 1] - z0) * 2)
            f = lis[max(0, iv - 12):iv + 13, max(0, iu - 12):iu + 13]
            aire = float((f > ha * .6).sum()) / 4
            ray = math.sqrt(aire / math.pi)
            y = S.en(x, z)
            if math.isnan(y):
                continue
            mb = len(tb.query(shapely.Point(x, z), predicate='dwithin', distance=22))
            h1, h2 = hasard(x, z, 3), hasard(z, x, 4)
            ville = ip >= 0 and R.dr[ip] & 4
            cap = 9300 < x < 11600 and z > -5400
            if ha < 1.6:
                es = AGAVE if h1 < .12 and not dansveg[q] else BUISSON if h1 < .75 or not mb else LAURIER
            elif ha < 3.2:
                es = (BOUGAIN if h1 < .3 else LAURIER if h1 < .62 else AGRUME) if mb else (BUISSON if h1 < .7 else OLIVIER)
            elif ha > 6 and ray < ha * .17:
                es = CYPRES
            elif ville and 4 < ha < 15 and (ray < 2.9 and y < 60 and h1 < .62 or ray < 4 and y < 45 and h1 < .30):
                es = PALMIER
            elif ville and ha > 7 and e < 4.5 and ray > 2.4 and h1 < .75:
                es = PLATANE
            elif ha < 6 and lum[q] > 78 and h1 < .65:
                es = OLIVIER
            elif ha > 7 and (cap and h1 < .7 or ray > ha * .42 and h1 < .55):
                es = PARASOL
            else:
                es = ALEP if ha > 4 else OLIVIER
            out.append((x, z, es, min(25.5, ha), int(h2 * 255)))
    dire(len(out), 'arbres', dict(collections.Counter(a[2] for a in out)))
    return out


# ------------------------------------------------------------------ objets
def objets(R, S, photo, bat):
    N, R0 = R.N, R.N.R
    dr, bg, bd = R.dr, R0['bg'].astype(int), R0['bd'].astype(int)
    out, pris = [], collections.defaultdict(list)
    gb = np.array([b['o'] for b in bat], object)
    tb = STRtree(gb)
    noms = {}

    def libre(x, z, r):
        a, b = int(x // 8), int(z // 8)
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for q in pris[a + i, b + j]:
                    if math.hypot(q[0] - x, q[1] - z) < r + q[2]:
                        return False
        return True

    def poser(x, z, y, cap, typ, op=0, r=.4, marge=.5, force=False):
        """jamais sur le bitume, jamais dans un mur, jamais l'un sur l'autre"""
        if not force:
            if marge is not None and (R.ecart(x, z)[0] < marge or len(R.arb.query(shapely.Point(x, z), predicate='dwithin', distance=marge))):      # la chaussee, et le bitume des carrefours
                return False
            if not libre(x, z, r) or len(tb.query(shapely.Point(x, z), predicate='dwithin', distance=min(.3, r))):
                return False
        pris[int(x // 8), int(z // 8)].append((x, z, r))
        out.append((x, z, y, cap % 360, typ, op))
        return True

    def bord(i, cote, e):
        """point au bord : e metres au-dela du bitume, altitude du trottoir comprise"""
        demi, acc, b = (N.ld[i], N.ad[i], bd[i]) if cote > 0 else (N.lg[i], N.ag[i], bg[i])
        p = N.p[i] + N.n[i] * cote * (demi + e)
        trot = b in (2, 11) or (b in (3, 4, 6, 7, 8, 9, 10) and dr[i] & 4)
        y = N.y[i] + cote * min(demi + e, demi + acc) * N.dv[i]
        if e <= acc + .05:
            y += .12 if trot and e > .1 else 0
        else:
            y = max(y - .4, S.en(*p)) if not math.isnan(S.en(*p)) else y
        return p, y, acc, b

    def cap(i, sens=1):
        """cap de la route, 0 = nord, 90 = est"""
        t = R.t[i] * sens
        return math.degrees(math.atan2(t[0], -t[1]))
    deg = collections.Counter()
    for t in range(N.nt):
        deg[int(R0['na'][t])] += 1
        deg[int(R0['nz'][t])] += 1
    ng = R0['ng']
    vm, cl = R0['vm'].astype(int), R0['cl'].astype(int)
    compte = lambda q: sum(1 for o in out if o[4] == q)
    for t in range(N.nt):
        a, z = N.deb[t], N.deb[t + 1]
        n, lo = z - a, N.lo[t]
        pas = lo / max(1, n - 1)
        vd, vi = int(R0['vd'][t]), int(R0['vi'][t])
        # ---- rue fermee : un vrai obstacle au bout de l'amorce
        for b, nd in ((0, int(R0['na'][t])), (1, int(R0['nz'][t]))):
            if deg[nd] != 1 or ng[nd] != 5:
                continue
            i = a + 1 if b == 0 else z - 2
            i = min(max(i, a), z - 1)
            larg = N.lg[i] + N.ld[i]
            g = hasard(*N.p[i])
            c = cap(i, -1 if b == 0 else 1)
            ville = dr[i] & 4
            typ = (BARRIERE if larg < 7.5 else PLOT) if g < .3 and ville else PORTAIL if g < .62 and larg < 7 else BORNE if g < .85 else PLOT
            if typ in (PORTAIL, BARRIERE):
                m = (N.ld[i] - N.lg[i]) / 2
                p = N.p[i] + N.n[i] * m
                poser(p[0], p[1], N.y[i] + m * N.dv[i], c, typ, int(min(255, round(larg * 10))), .5, None, True)      # op = largeur a fermer, en dm
            else:
                q = max(3, int(larg / 1.35))
                for k in range(q):
                    d = -N.lg[i] + larg * (k + .5) / q
                    p = N.p[i] + N.n[i] * d
                    poser(p[0], p[1], N.y[i] + d * N.dv[i], c, typ, int(g * 3), .1, None, True)
        if cl[t] == 2:                                  # dans une amorce en ville, quelques voitures le long du bord droit, avant la fermeture
            if dr[(a + z) // 2] & 4 and lo > 17 and not (dr[a:z] & 3).any():
                c = 1 if hasard(t, 4) > .5 else -1
                s = 7.5 + 3 * hasard(t, 5)
                while s < lo - 6.5:
                    i = a + int(round(s / pas))
                    if N.lg[i] + N.ld[i] > 5.1 and (bd if c > 0 else bg)[i] and hasard(t, s, 2) < .6:
                        m = c * ((N.ld[i] if c > 0 else N.lg[i]) - 1.0)
                        p = N.p[i] + N.n[i] * m
                        poser(p[0], p[1], N.y[i] + m * N.dv[i], cap(i) + (0 if c > 0 else 180), VOITURE, int(hasard(t, s, 5) * 24), 1.8, None)
                    s += 5.6 + 1.5 * hasard(t, s, 6)
            continue
        # ---- eclairage : un cote, tous les 28 m, sur le trottoir
        cote = 1 if hasard(t, 7) > .5 else -1
        s = 9 + 10 * hasard(t, 3)
        while s < lo - 5:
            i = a + int(round(s / pas))
            s += 28 if vm[t] <= 50 else 34
            if not dr[i] & 8 or dr[i] & 1:
                continue
            for c in (cote, -cote):
                p, y, acc, b = bord(i, c, .5)
                if b == 0 or acc < .55:
                    p, y, acc, b = bord(i, c, max(.35, acc + .3))
                    if b in (0, 5, 6, 7, 8, 9, 3, 4, 10):
                        continue
                if poser(p[0], p[1], y, cap(i) + (270 if c > 0 else 90), LAMPE, 0 if vm[t] > 30 else 1, .3):
                    break
        # ---- mobilier de trottoir
        s = 6 + 9 * hasard(t, 5)
        while s < lo - 4:
            i = a + int(round(s / pas))
            g, g2 = hasard(t, s), hasard(s, t, 1)
            s += 11 + 16 * g
            if not dr[i] & 4 or dr[i] & 3:
                continue
            c = 1 if g2 > .5 else -1
            p, y, acc, b = bord(i, c, 0)
            if b == 0 or acc < 1.0:
                continue
            quai = b == 10
            p, y, acc, b = bord(i, c, min(acc - .3, 1.7) if acc > 1.4 else acc - .35)
            if acc > 1.6 and vm[t] >= 50 and g > .93 and not any(math.hypot(p[0] - q[0], p[1] - q[1]) < 380 for q in out if q[4] == ABRIBUS):
                poser(p[0], p[1], y, cap(i) + (270 if c > 0 else 90), ABRIBUS, int(g2 * 3), 1.6)
                continue
            f = cap(i) + (270 if c > 0 else 90)
            if quai:
                typ = BITTE if g < .5 else BANC
            elif acc > 1.75:
                typ = (TABLE if g < .24 else JARDINIERE if g < .42 else BANC if g < .62 else SCOOTER if g < .76 else POUBELLE if g < .88 else HORODATEUR)
            else:
                typ = POUBELLE if g < .3 else BORNE if g < .5 else ARMOIRE if g < .62 else BOITE if g < .74 else SCOOTER if g < .84 else JARDINIERE
            poser(p[0], p[1], y, f, typ, int(g2 * 8), .7 if typ in (TABLE, BANC, SCOOTER) else .35)
        # ---- voitures garees, la ou la chaussee a une bande de stationnement (elles sont sur le bitume, hors des voies)
        s = 4 + 5 * hasard(t, 9)
        while s < lo - 6:
            i = a + int(round(s / pas))
            if dr[i] & 128 and dr[min(z - 1, i + 2)] & 128 and dr[max(a, i - 2)] & 128:
                if hasard(t, s, 2) < .72:
                    d = N.ld[i] - 1.02
                    p = N.p[i] + N.n[i] * d
                    poser(p[0], p[1], N.y[i] + d * N.dv[i], cap(i) + (0 if hasard(s, t) < .9 else 180), VOITURE, int(hasard(t, s, 5) * 24), 1.6, None)
                s += 5.4 + 1.2 * hasard(t, s, 6)
            else:
                s += 3
    # ---- feux : a droite de chaque arrivee d'un carrefour a feux
    for t in range(N.nt):
        a, z = N.deb[t], N.deb[t + 1]
        for fin, voies, sens in ((int(R0['nz'][t]), int(R0['vd'][t]), 1), (int(R0['na'][t]), int(R0['vi'][t]), -1)):
            if ng[fin] != 3 or not voies:
                continue
            for rec, e in ((r_, e_) for r_ in (2.5, 4.5, 7, 10) for e_ in (.9, .6, .45, 1.4)):       # au plus pres de la ligne, mais jamais sur le bitume ; un peu en retrait : c'est un coin de rue, on y coupe
                k = max(1, int(round(rec / (N.lo[t] / max(1, z - a - 1)))))
                i = min(max(z - 1 - k if sens > 0 else a + k, a), z - 1)
                p, y, acc, b = bord(i, sens, e)
                if b > 2 and .45 < e > acc - .1:            # derriere un mur
                    continue
                if poser(p[0], p[1], y, cap(i, sens) + 180, FEU, min(255, int(voies)), .2, .25):
                    break
    dire('mobilier', len(out))
    panneaux(R, S, bord, cap, poser, deg, noms)
    # ---- ilots des giratoires : le cercle interieur de chaque anneau
    vus = set()
    ann = [t for t in range(N.nt) if ng[int(R0['na'][t])] == 2 and ng[int(R0['nz'][t])] == 2 and vd_seul(R0, t)]
    G = collections.defaultdict(list)
    for t in ann:
        G[int(R0['na'][t])].append(t)
    ni = 0
    for t in ann:
        if t in vus:
            continue
        ch, q = [t], t
        while True:
            suiv = [w for w in G[int(R0['nz'][q])] if w not in ch or w == t]
            if not suiv or len(ch) > 30:
                ch = None
                break
            q = suiv[0] if t not in suiv else t
            if q == t:
                break
            ch.append(q)
        if not ch:
            continue
        i = np.concatenate([np.arange(N.deb[w], N.deb[w + 1]) for w in ch])
        P = N.p[i]
        m = P.mean(0)
        r = np.hypot(*(P - m).T)
        if r.max() > 40 or r.std() > .3 * r.mean():
            continue
        ga = np.sign(np.median(((m - P) * N.n[i]).sum(1)))
        ri = float(np.percentile(r - np.where(ga > 0, N.ld[i], N.lg[i]), 10))
        vus.update(ch)
        if ri < .5 or (dr[i] & 1).any():
            continue
        out.append((m[0], m[1], float(np.median(N.y[i])) + .02, 0, ILOT, int(min(255, round(ri * 10)))))
        pris[int(m[0] // 8), int(m[1] // 8)].append((m[0], m[1], ri))
        ni += 1
    dire('ilots', ni)
    plage(R, S, photo, out)
    dire(len(out), 'objets', {k: v for k, v in sorted(collections.Counter(o[4] for o in out).items())})
    return out, noms


def vd_seul(R0, t):
    return int(R0['vi'][t]) == 0 or int(R0['vd'][t]) == 0


def panneaux(R, S, bord, cap, poser, deg, noms):
    """limites, virages, tunnels, stops et cedez, villages : la ou le code de la route les veut"""
    N, R0, dr = R.N, R.N.R, R.dr
    vm, cl, im = R0['vm'].astype(int), R0['cl'].astype(int), R0['im'].astype(int)
    lim = {30: P_30, 50: P_50, 70: P_70}
    par = collections.defaultdict(list)
    for t in range(N.nt):
        par[int(R0['na'][t])].append((t, 1))
        par[int(R0['nz'][t])].append((t, -1))
    k = np.concatenate([courbes(N, t) for t in range(N.nt)])
    ng = R0['ng']

    def pan(i, sens, op, e=.45):
        """au bord droit de qui roule dans ce sens, face a lui"""
        for q in (e, e + .6, e + 1.2):
            p, y, acc, b = bord(i, sens, q)
            if b == 0:
                return False
            if q > acc + .2 and b in (3, 4, 5, 6, 7, 8, 9, 10):
                q = max(.2, acc - .15)
                p, y, acc, b = bord(i, sens, q)
            if poser(p[0], p[1], y, cap(i, sens) + 180, PANNEAU, op, .2, .1):
                return True
        return False
    nv = collections.Counter()
    for t in range(N.nt):
        a, z = N.deb[t], N.deb[t + 1]
        lo = N.lo[t]
        pas = lo / max(1, z - a - 1)
        for sens, voies, nd in ((1, int(R0['vd'][t]), int(R0['na'][t])), (-1, int(R0['vi'][t]), int(R0['nz'][t]))):
            if not voies:
                continue
            au = lambda s: int(min(z - 1, max(a, a + round(s / pas) if sens > 0 else z - 1 - round(s / pas))))
            # fin d'une rue laterale : stop ou cedez
            fin = int(R0['nz'][t] if sens > 0 else R0['na'][t])
            if ng[fin] in (1, 2, 4) and lo > 14 and deg[fin] >= 3:
                autres = [w for w, _ in par[fin] if w != t]
                laterale = min(im[w] for w in autres) < im[t] or cl[t] == 2
                if laterale:
                    op = P_CEDEZ if ng[fin] == 2 or hasard(t, sens) < .5 else P_STOP
                    if pan(au(lo - 3.5), sens, op):
                        nv[op] += 1
            if cl[t] == 2:
                continue
            # changement de limite, entree de village
            avant = [w for w, _ in par[nd] if w != t and cl[w] < 2]
            if avant and lo > 40:
                va = max(vm[w] for w in avant)
                if va != vm[t] and vm[t] in lim and pan(au(9), sens, lim[vm[t]]):
                    nv['lim'] += 1
            # virages : rayon < 45 m apres 60 m plus roulants
            s = 0
            der = -999
            idx = np.arange(a, z) if sens > 0 else np.arange(z - 1, a - 1, -1)
            kk = np.abs(k[idx])
            for q in range(len(idx)):
                if kk[q] > 1 / 42 and q * pas - der > 130 and vm[t] >= 50:
                    der = q * pas
                    sg = k[idx[q]] * sens
                    suite = (kk[q:q + int(180 / pas)] > 1 / 42)
                    n = int((np.diff(np.concatenate([[0], suite.astype(int)])) == 1).sum())
                    op = P_LACETS if n >= 3 else P_DROITE if sg > 0 else P_GAUCHE
                    if q * pas > 45 and pan(int(idx[q - int(45 / pas)]), sens, op):
                        nv[op] += 1
                    # chevrons dans l'epingle, cote exterieur
                    if kk[q:q + 14].max() > 1 / 22 and sens > 0:
                        for w in range(2, 14, 4):
                            if q + w < len(idx):
                                j = int(idx[q + w])
                                c = -1 if k[j] > 0 else 1
                                p, y, acc, b = bord(j, c, .3)
                                if b < 3 or acc > .5:       # en retrait du bitume s'il y a la place
                                    p, y, acc, b = bord(j, c, .7 if b < 3 else min(.7, acc - .15))
                                if b and poser(p[0], p[1], y, cap(j) + (90 if c < 0 else 270) + 180, PANNEAU, P_CHEVRON, .2, .1):
                                    nv[P_CHEVRON] += 1
                if q and dr[idx[q]] & 1 and not dr[idx[q - 1]] & 1 and q * pas > 30 and (dr[idx[q:q + int(45 / pas)]] & 1).all():
                    if pan(int(idx[q - int(28 / pas)]), sens, P_TUNNEL):
                        nv[P_TUNNEL] += 1
    # entrees de village
    for nom, x, z, r in VILLAGES:
        d = np.hypot(N.p[:, 0] - x, N.p[:, 1] - z)
        cote = d < r
        for t in range(N.nt):
            if cl[t] == 2:
                continue
            a, b = N.deb[t], N.deb[t + 1]
            c = np.where(np.diff(cote[a:b].astype(int)) != 0)[0]
            for q in c:
                entre = not cote[a + q]
                sens = 1 if entre else -1
                if not int(R0['vd' if sens > 0 else 'vi'][t]):
                    continue
                if pan(a + q, sens, P_VILLAGE, .7):
                    p = bord(a + q, sens, .7)[0]
                    noms[round(p[0]), round(p[1])] = nom
                    nv[P_VILLAGE] += 1
    dire('panneaux', dict(nv))


# centres de lieux-dits et rayon ou commence l'agglomeration (m)
VILLAGES = [('Villefranche-sur-Mer', 8680, -5420, 900), ('Beaulieu-sur-Mer', 10350, -5950, 900), ('Saint-Jean-Cap-Ferrat', 10640, -3950, 700), ('Èze', 12650, -8480, 380),
            ('Èze-bord-de-mer', 12250, -7690, 620), ('Cap-d’Ail', 15800, -7950, 1050), ('La Turbie', 15650, -10420, 620), ('Beausoleil', 17250, -10050, 620)]


def courbes(N, t):
    i = np.arange(N.deb[t], N.deb[t + 1])
    q = N.p[i]
    if len(q) < 3:
        return np.zeros(len(q))
    d = np.diff(q, axis=0)
    l = np.hypot(*d.T) + 1e-9
    c = d[:-1] + d[1:]
    k = 2 * (d[:-1, 0] * d[1:, 1] - d[:-1, 1] * d[1:, 0]) / (l[:-1] * l[1:] * (np.hypot(*c.T) + 1e-9))
    return ndimage.uniform_filter1d(np.concatenate([k[:1], k, k[-1:]]), 3)


def plage(R, S, photo, out):
    """bouees au large des plages, chaises longues sur le sable"""
    for nom, x, z, n in (('Marinières', 9215, -5747, 16), ('Paloma', 11347, -3592, 8), ('Passable', 9938, -4379, 8), ('Mala', 14954, -7899, 8), ('Fossettes', 11112, -3614, 6), ('Fourmis', 10350, -5420, 8), ('Larvotto', 18250, -10600, 10)):
        q = []
        for k in range(900):
            a, r = hasard(k, x) * 2 * math.pi, 220 * math.sqrt(hasard(k, z, 1))
            u, v = x + r * math.cos(a), z + r * math.sin(a)
            y = S.en(u, v)
            if not math.isnan(y):
                q.append((u, v, y))
        c = photo.en(np.array([[p[0] for p in q]]), np.array([[p[1] for p in q]]))[0] if q else []
        libre = lambda p: R.arbre.query(p[:2])[0] > 9
        sable = [p for p, v in zip(q, c) if .5 < p[2] < 3 and v.mean() > 140 and 9 < v[0] - v[2] < 60 and libre(p)]          # clair et chaud : ni bitume, ni bateau, ni quai
        large = [p for p in q if p[2] < -3]
        for p in sable[:n]:
            out.append((p[0], p[1], p[2], hasard(p[0], p[1]) * 360, CHAISE, int(hasard(p[1], p[0]) * 4)))
        for p in large[:5]:
            out.append((p[0], p[1], 0, 0, BOUEE, int(hasard(p[1], p[0]) * 3)))


# ------------------------------------------------------------------ ecriture
def ecrire(bat, arb, obj, noms):
    sec = collections.defaultdict(lambda: ([], [], []))
    cle = lambda x, z: (int((x - X0) // SEC), int((z - Z0) // SEC))
    for b in bat:
        sec[cle(*b['c'][0])][0].append(b)
    for a in arb:
        sec[cle(a[0], a[1])][1].append(a)
    for o in obj:
        sec[cle(o[0], o[1])][2].append(o)
    os.makedirs(os.path.join(DST, 'b'), exist_ok=True)
    total = 0
    pres = {tuple(int(v) for v in n[:-4].split('_')) for n in os.listdir(os.path.join(DST, 's'))}
    u8, u16, i16 = np.uint8, np.uint16, np.int16
    for (c, r) in sorted(pres):
        B, A, O = sec.get((c, r), ([], [], []))
        ox, oz = X0 + c * SEC, Z0 + r * SEC
        q32 = lambda v, o: np.clip(np.round((np.asarray(v, float) - o) * 32), 0, 65535).astype(int)
        B = sorted(B, key=lambda b: (int((b['c'][0][1] - oz) // 128), b['c'][0][0]))      # voisins ensemble : mieux comprime
        A = sorted(A, key=lambda a: (int((a[1] - oz) // 48), a[0]))
        O = sorted(O, key=lambda o: (o[4], int((o[1] - oz) // 128), o[0]))
        ns, bx, bz, dx, dz = [], [], [], [], []
        for b in B:
            x, z = np.round((b['c'][:, 0] - ox) * 32).astype(int), np.round((b['c'][:, 1] - oz) * 32).astype(int)
            x0, z0 = min(65535, max(0, x[0])), min(65535, max(0, z[0]))
            x[0], z[0] = x0, z0
            ns.append(len(x))
            bx.append(x0)
            bz.append(z0)
            dx += list(np.diff(x))
            dz += list(np.diff(z))
        meta = {'batiments': len(B), 'arbres': len(A), 'objets': len(O)}
        v = {str(k): noms[round(o[0]), round(o[1])] for k, o in enumerate(O) if o[4] == PANNEAU and o[5] == P_VILLAGE and (round(o[0]), round(o[1])) in noms}
        if v:
            meta['villages'] = v                        # rang de l'objet -> nom a peindre
        alt = lambda l: np.clip(np.round((np.asarray(l, float) + 20) / .05), 0, 65535).astype(u16)
        col = lambda k, t: np.array([b[k] for b in B], t)
        s = [('ns', np.array(ns, u8), 0), ('bx', np.array(bx, u16), 0), ('bz', np.array(bz, u16), 0), ('dx', np.array(dx, i16), 0), ('dz', np.array(dz, i16), 0),
             ('bp', alt([b['pied'] for b in B]), 0), ('bh', np.array([min(65535, round(b['h'] * 10)) for b in B], u16), 0), ('ct', col('ct', u16), 0), ('cf', col('cf', u16), 0),
             ('st', col('st', u8), 0), ('tt', col('tt', u8), 0), ('rz', col('rz', u8), 0), ('gr', col('gr', u8), 0),
             ('ax', q32([a[0] for a in A], ox).astype(u16), 0), ('az', q32([a[1] for a in A], oz).astype(u16), 0), ('ae', np.array([a[2] for a in A], u8), 0),
             ('ah', np.array([round(a[3] * 10) for a in A], u8), 0), ('ar', np.array([a[4] for a in A], u8), 0),
             ('ox', q32([o[0] for o in O], ox).astype(u16), 0), ('oz', q32([o[1] for o in O], oz).astype(u16), 0), ('oy', alt([o[2] for o in O]), 0),
             ('oc', (np.round(np.array([o[3] for o in O], float) * 256 / 360).astype(int) & 255).astype(u8), 0), ('ot', np.array([o[4] for o in O], u8), 0), ('op', np.array([o[5] for o in O], u8), 0)]
        total += paquet(os.path.join(DST, 'b', '%d_%d.bin' % (c, r)), meta, s)
    dire('b/ :', len(pres), 'secteurs', total // 1024, 'Ko')


if __name__ == '__main__':
    travail = sys.argv[1]
    R, S, src = Route(), Terrain(), sources(travail)
    dire('route et relief lus')
    bat, tous = batiments(travail, R, src, S)
    arb = arbres(travail, R, src, S, bat, tous)
    obj, noms = objets(R, S, src[2], bat)
    ecrire(bat, arb, obj, noms)
