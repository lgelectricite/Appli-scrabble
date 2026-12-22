"""Corniche : carrefours. Une route passe ; les autres s'arretent au bord de la chaussee ; entre les deux, une embouchure a coins ronds."""
import math
import numpy as np
import shapely
from shapely import Polygon, LineString, Point, STRtree
from shapely.ops import unary_union


def ruban(L, R, ferme=False):
    """polygone d'une bande donnee par ses deux bords"""
    q = shapely.polygons(np.stack([L[:-1], L[1:], R[1:], R[:-1], L[:-1]], 1))
    q = shapely.buffer(q, 0)
    return unary_union(list(q)).buffer(.004).buffer(-.004)


def bande(f, a, b):
    """bande d'un fil entre deux points (indices au metre) ; un anneau est rendu entier"""
    if f['ferme']:
        i = np.arange(f['n'])
    else:
        i = np.arange(max(0, int(a)), min(f['n'] - 1, int(b)) + 1)
    if len(i) < 2:
        i = np.array([max(0, i[0] - 1), i[0]]) if i[0] else np.array([0, 1])
    return ruban(f['P'][i] - f['N'][i] * f['lg'][i, None], f['P'][i] + f['N'][i] * f['ld'][i, None])


def coupes(F, passe, lateraux):
    """a quelle distance de son bout chaque rue s'arrete-t-elle ? rend cut[(fil, bout)] en metres"""
    cut, larges = {}, {}
    for nd, (fp, ip) in passe.items():
        l = lateraux.get(nd, [])
        if not l:
            continue
        g = F[fp]
        princ = bande(g, ip - 70, ip + 70)
        obst = shapely.Polygon()
        for fi, b in sorted(l, key=lambda q: (F[q[0]]['rg'], q[0])):
            f = F[fi]
            n = f['n']
            i = np.arange(0, min(n - 1, 64)) if b == 0 else n - 1 - np.arange(0, min(n - 1, 64))
            A, B = f['P'][i] - f['N'][i] * f['lg'][i, None], f['P'][i] + f['N'][i] * f['ld'][i, None]
            q = shapely.linestrings(np.stack([A, B], 1))
            d = shapely.distance(q, princ)
            d2 = shapely.distance(q, obst) if not obst.is_empty else np.full(len(q), 9.)
            vers = np.gradient(f['P'], axis=0)[i]
            j = np.argmin(np.hypot(*(g['P'] - f['P'][i[min(8, len(i) - 1)]]).T))
            s = np.abs((f['T'][i] * g['N'][j]).sum(1))
            besoin = .3 + (2.1 if f['amorce'] or g['ferme'] else 2.7) * s ** 2
            ok = np.where((d >= besoin) & (d2 > .2))[0]
            if not len(ok) or ok[0] > 26:
                ok = np.where(d >= np.minimum(besoin, 1.2))[0]
            k = int(ok[0]) if len(ok) else int(np.argmax(d)) if d.max() > .1 else min(len(i) - 1, 6)
            cut[fi, b] = float(k)
            obst = obst.union(ruban(A[k:], B[k:])) if len(A) - k > 1 else obst
    for fi, f in enumerate(F):
        L = f['n'] - 1
        a, b = cut.get((fi, 0), 0), cut.get((fi, -1), 0)
        reste = 3.6 if (a and b) else 5
        if a + b > L - reste:
            q = max(0, L - reste) / (a + b)
            if a:
                cut[fi, 0] = a * q
            if b:
                cut[fi, -1] = b * q
    return cut


def oreilles(p):
    """triangule un contour simple (sens direct dans le plan x, z) ; supporte les pointes tres fines"""
    n, idx, tri = len(p), list(range(len(p))), []

    def aire(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    garde = 0
    while len(idx) > 3 and garde < 4000:
        garde += 1
        m, best = None, -1e9
        for q in range(len(idx)):
            i, j, k = idx[q - 1], idx[q], idx[(q + 1) % len(idx)]
            s = aire(p[i], p[j], p[k])
            if s <= 1e-7:
                if abs(s) <= 1e-7 and best < -1e8:
                    m, best = q, -1e8 + 1           # pointe plate : on l'enleve si rien de mieux
                continue
            bon = True
            for o in idx:
                if o in (i, j, k):
                    continue
                if aire(p[i], p[j], p[o]) > -1e-9 and aire(p[j], p[k], p[o]) > -1e-9 and aire(p[k], p[i], p[o]) > -1e-9:
                    bon = False
                    break
            if bon:
                a = min(_angle(p[i], p[j], p[k]), _angle(p[j], p[k], p[i]), _angle(p[k], p[i], p[j]))
                if a > best:
                    m, best = q, a
        if m is None:
            m = max(range(len(idx)), key=lambda q: aire(p[idx[q - 1]], p[idx[q]], p[idx[(q + 1) % len(idx)]]))
            if aire(p[idx[m - 1]], p[idx[m]], p[idx[(m + 1) % len(idx)]]) <= 0:
                idx.pop(m)
                continue
        t = (idx[m - 1], idx[m], idx[(m + 1) % len(idx)])
        if aire(*(p[a] for a in t)) > 1e-6:
            tri.append(t)
        idx.pop(m)
    if len(idx) == 3 and aire(*(p[a] for a in idx)) > 1e-6:
        tri.append(tuple(idx))
    return tri


def _angle(a, b, c):
    u, v = (a[0] - b[0], a[1] - b[1]), (c[0] - b[0], c[1] - b[1])
    return abs(math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]))


def embouchure(G, ip, cote, C, sec, yC, lat, obst, mur, rayon):
    """G : sommets du fil qui passe (dict p, n, lg, ld, y, dv) ; ip : sommet du noeud ; cote : +1 a droite.
    C : les deux coins du bout de la rue (dans le sens horaire de l'embouchure), sec : direction qui s'eloigne du carrefour ; lat : bande de la rue
    avant sa coupe ; obst : deja construit. Rend (contour [(x, z, y, bord)], i0, i1) ou None."""
    N = len(G['p'])
    if G['ferme']:
        o = [(ip + k) % (N - 1) for k in range(-min(24, (N - 2) // 2), min(24, (N - 2) // 2) + 1)]
    else:
        o = list(range(max(0, ip - 30), min(N - 1, ip + 30) + 1))
    o = np.array(o)
    demi = G['ld'] if cote > 0 else G['lg']
    E = G['p'][o] + G['n'][o] * (cote * demi[o])[:, None]
    yE = G['y'][o] + cote * demi[o] * G['dv'][o]
    main = ruban(G['p'][o] - G['n'][o] * G['lg'][o, None], G['p'][o] + G['n'][o] * G['ld'][o, None])
    C = np.asarray(C, float)
    U = unary_union([main, lat.buffer(.02)] + ([obst] if obst is not None else []))
    M = U.buffer(rayon, quad_segs=5).buffer(-rayon, quad_segs=5).difference(main)
    u = (C[1] - C[0]) / max(1e-6, np.hypot(*(C[1] - C[0])))
    loin = Polygon([C[0] - u * 30, C[1] + u * 30, C[1] + u * 30 + sec * 60, C[0] - u * 30 + sec * 60])
    M = M.difference(loin)
    if obst is not None:
        M = M.difference(obst)
    M = M.buffer(-.03).buffer(.03, join_style='mitre')
    q = Point(*(C.mean(0) - sec * .12))
    l = [g for g in getattr(M, 'geoms', [M]) if g.geom_type == 'Polygon' and g.area > .05 and g.distance(q) < .1]
    if not l:
        return None
    m = Polygon(max(l, key=lambda g: g.area).exterior).simplify(.03)
    ex = np.array(m.exterior.coords)[:-1]
    if shapely.Polygon(ex).exterior.is_ccw is False:
        ex = ex[::-1]
    for c in C:                                        # les deux coins exacts
        d = np.hypot(*(ex - c).T)
        if d.min() < .12:
            ex[np.argmin(d)] = c
        else:
            k = min(range(len(ex)), key=lambda k: LineString([ex[k], ex[(k + 1) % len(ex)]]).distance(Point(*c)))
            ex = np.insert(ex, k + 1, c, 0)
    ligne = LineString(E)
    cum = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(E, axis=0).T))])
    dist = np.array([ligne.distance(Point(*p)) for p in ex])
    sect = LineString(C)
    colle = (dist < .05) & (np.array([sect.distance(Point(*p)) for p in ex]) > .05)
    if colle.sum() < 1:
        return None
    # plus longue suite de sommets non colles, en tournant
    n, best = len(ex), (0, 0)
    for a in range(n):
        if colle[a - 1] and not colle[a]:
            k = 0
            while not colle[(a + k) % n] and k < n:
                k += 1
            best = max(best, (k, a))
    k, a = best
    if not k:
        return None
    ch = [ex[(a - 1 + j) % n] for j in range(k + 2)]
    ua, ub = ligne.project(Point(*ch[0])), ligne.project(Point(*ch[-1]))
    lo, hi = min(ua, ub), max(ua, ub)
    i0 = max(0, int(np.searchsorted(cum, lo + .02, side='right')) - 1)
    i1 = min(len(E) - 1, int(np.searchsorted(cum, hi - .02, side='left')))
    if i1 <= i0:
        i1 = min(len(E) - 1, i0 + 1)
        i0 = i1 - 1
    bord = list(range(i0, i1 + 1)) if cote > 0 else list(range(i1, i0 - 1, -1))
    dedans = -G['n'][o] * cote * .05
    S = [(E[j][0] + dedans[j][0], E[j][1] + dedans[j][1], yE[j], 0) for j in bord]
    fin = []
    for j, p in enumerate(ch):
        pt = Point(*p)
        da, db = ligne.distance(pt), sect.distance(pt)
        ya = float(np.interp(ligne.project(pt), cum, yE))
        yb = yC[0] + (yC[1] - yC[0]) * float(np.clip(((np.asarray(p) - C[0]) @ (C[1] - C[0])) / max(1e-6, ((C[1] - C[0]) ** 2).sum()), 0, 1))
        y = ya if da < .02 else yb if db < .02 else (ya * db + yb * da) / (da + db)
        fin.append([p[0], p[1], y, db < .03])
    # evite les doublons avec les sommets du bord
    r = [f for j, f in enumerate(fin) if j == 0 or math.hypot(f[0] - fin[j - 1][0], f[1] - fin[j - 1][1]) > .03]
    if math.hypot(r[0][0] - E[bord[-1]][0], r[0][1] - E[bord[-1]][1]) < .06:
        r = r[1:]
    if r and math.hypot(r[-1][0] - E[bord[0]][0], r[-1][1] - E[bord[0]][1]) < .06:
        r = r[:-1]
    out = []
    for j, f in enumerate(r):
        nxt = r[j + 1] if j + 1 < len(r) else S[0]
        colles = f[3] and j + 1 < len(r) and r[j + 1][3]
        mil = Point((f[0] + nxt[0]) / 2, (f[1] + nxt[1]) / 2)
        b = 0 if colles or (obst is not None and obst.distance(mil) < .06) else -1
        x, z = f[0], f[1]
        if f[3]:
            x, z = x + sec[0] * .05, z + sec[1] * .05
        out.append((x, z, f[2], b))
    S[-1] = S[-1][:3] + (-1 if out else 0,)
    cont = S + out
    return cont, int(o[i0]), int(o[i1]), m
