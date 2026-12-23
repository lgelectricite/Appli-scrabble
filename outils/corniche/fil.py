"""Corniche : du fil de troncons BD TOPO a la chaussee lisse (axe recale, largeurs, profil en long, devers, bords).
Un fil est echantillonne tous les metres ; toutes les colonnes ont la meme longueur."""
import math
import numpy as np
from scipy.ndimage import median_filter, minimum_filter1d, maximum_filter1d
from scipy.spatial import cKDTree
from scipy.optimize import least_squares
from scipy.sparse import lil_matrix
import shapely
from shapely import STRtree
import mesure
from mesure import gauss, normales, abscisses, reguliers

TUNNEL, PONT, VILLE, LUMIERE, INTERDIT, PIETON, BUS, STATION = 1, 2, 4, 8, 16, 32, 64, 128
RMIN = 7.3


def med(v, k):
    k = min(k | 1, (len(v) - 1) | 1)
    return median_filter(v, k, mode='nearest') if k > 2 else v


def trous(v):
    """remplit les NaN par interpolation"""
    v = np.array(v, float)
    m = np.isnan(v)
    if m.all():
        return np.zeros_like(v)
    if m.any():
        i = np.arange(len(v))
        v[m] = np.interp(i[m], i[~m], v[~m])
    return v


def courbure(p, ferme=False):
    """courbure signee en 1/m (> 0 : tourne a droite, z vers le sud), par trois points"""
    q = np.concatenate([p[-3:-1], p, p[1:3]]) if ferme else p
    d = np.diff(q, axis=0)
    l = np.hypot(d[:, 0], d[:, 1]) + 1e-9
    c = d[:-1] + d[1:]
    k = 2 * (d[:-1, 0] * d[1:, 1] - d[:-1, 1] * d[1:, 0]) / (l[:-1] * l[1:] * (np.hypot(c[:, 0], c[:, 1]) + 1e-9))
    if ferme:
        return k[1:-1]
    return np.concatenate([k[:1], k, k[-1:]]) if len(k) else np.zeros(len(p))


def regulariser(Q):
    """memes bouts, pas constant"""
    s = abscisses(Q)
    u = np.linspace(0, s[-1], len(Q))
    return np.stack([np.interp(u, s, Q[:, 0]), np.interp(u, s, Q[:, 1])], 1)


def ecart_bord(P, N, T, A, ferme):
    """distance laterale (positive a droite) de l'axe P a la ligne A, mesuree dans le travers de P"""
    n = len(P)
    out = np.full(n, np.nan)
    prix = np.full(n, 1e9)
    i = np.arange(n)
    for k in range(-26, 26):
        j, j2 = i + k, i + k + 1
        if ferme:
            j, j2 = j % (n - 1), j2 % (n - 1)
            ok = np.ones(n, bool)
        else:
            ok = (j >= 0) & (j2 < n)
            j, j2 = np.clip(j, 0, n - 1), np.clip(j2, 0, n - 1)
        a, b = A[j] - P, A[j2] - P
        ua, ub = (a * T).sum(1), (b * T).sum(1)
        ok &= (ua <= 0) & (ub > 0)
        f = np.clip(-ua / np.maximum(1e-9, ub - ua), 0, 1)
        d = (a * N).sum(1) * (1 - f) + (b * N).sum(1) * f
        c = np.abs(d) + abs(k) * .05
        m = ok & (c < prix)
        out[m], prix[m] = d[m], c[m]
    return trous(out) if not np.isnan(out).all() else ((A - P) * N).sum(1)


def monter(E, N, f, racine):
    """assemble un fil : points bruts tous les metres, troncon d'origine, noeuds"""
    pts, ke, noeuds = [], [], []
    for k, s in f['k']:
        q = E[k]['pts'][::s]
        noeuds.append((len(pts), racine(E[k]['na' if s > 0 else 'nz'])))
        pts += list(q)
        ke += [k] * len(q)
    k, s = f['k'][-1]
    noeuds.append((len(pts) - 1, racine(E[k]['nz' if s > 0 else 'na'])))
    if f['ferme'] and math.dist(pts[0][:2], pts[-1][:2]) > .01:
        pts.append(pts[0])
        ke.append(ke[0])
        noeuds[-1] = (len(pts) - 1, noeuds[0][1])
    xz = np.array([p[:2] for p in pts], float)
    y = np.array([np.nan if p[2] is None else p[2] for p in pts], float)
    f['sans_y'] = bool(np.isnan(y).all())
    y = trous(y)
    s = abscisses(xz)
    n = max(3, int(round(s[-1])))
    t = np.linspace(0, s[-1], n + 1)
    g = np.concatenate([[True], np.diff(s) > 1e-6])
    P = np.stack([np.interp(t, s[g], xz[g, 0]), np.interp(t, s[g], xz[g, 1])], 1)
    yt = np.interp(t, s[g], y[g])
    # troncon d'origine de chaque point : celui qui couvre le milieu
    lim = np.array([s[i] for i, _ in noeuds])
    rang = np.clip(np.searchsorted(lim, t, side='right') - 1, 0, len(f['k']) - 1)
    f.update(P0=P, yt=yt, rang=rang, noeuds=[(int(round(s[i] / s[-1] * n)), r) for i, r in noeuds], n=n + 1)
    f['ke'] = np.array([k for k, _ in f['k']])[rang]
    f['se'] = np.array([v for _, v in f['k']])[rang]
    return f


def par_point(f, E, cle, defaut=None, typ=float):
    v = {k: (cle(E[k]) if cle(E[k]) is not None else defaut) for k in set(f['ke'])}
    return np.array([v[k] for k in f['ke']], typ)


def voisinages(F, E, G, suivant):
    """pour chaque fil : cotes ou debouche une rue, et place laissee par les chaussees paralleles"""
    tout = np.concatenate([f['P0'] for f in F])
    dirs = np.concatenate([normales(f['P0'], f['ferme'])[1] for f in F])
    ys = np.concatenate([f['yt'] for f in F])
    qui = np.concatenate([np.full(f['n'], i) for i, f in enumerate(F)])
    ou = np.concatenate([np.arange(f['n']) for f in F])
    arbre = cKDTree(tout)
    for i, f in enumerate(F):
        n, t = normales(f['P0'], f['ferme'])
        g, d = np.full(f['n'], 30.), np.full(f['n'], 30.)
        for a, l in enumerate(arbre.query_ball_point(f['P0'], 16)):
            l = np.array(l)
            m = ((qui[l] != i) | (np.abs(ou[l] - a) > 80)) & (np.abs(ys[l] - f['yt'][a]) < 2.5) & (np.abs(dirs[l] @ t[a]) > .9)
            l = l[m]
            if not len(l):
                continue
            v = tout[l] - f['P0'][a]
            u, w = v @ t[a], v @ n[a]
            w = w[np.abs(u) < 2]
            if (w < -.8).any():
                g[a] = -w[w < -.8].max()
            if (w > .8).any():
                d[a] = w[w > .8].min()
        f['vg'], f['vd'] = g, d
        lg, ld = np.zeros(f['n'], bool), np.zeros(f['n'], bool)
        for idx, nd in f['noeuds']:
            for k, b in G[nd]:
                if k in f['dedans']:
                    continue
                q = E[k]['pts'] if b == 0 else E[k]['pts'][::-1]
                l = 0
                for j in range(1, len(q)):
                    l += math.dist(q[j - 1][:2], q[j][:2])
                    if l > 10:
                        break
                v = np.array(q[j][:2]) - np.array(q[0][:2])
                v /= max(1e-6, np.hypot(*v))
                sinus = float(v @ n[idx])
                e = int(min(40, ((E[k]['p']['largeur_de_chaussee'] or 5) / 2 + 6) / max(.25, abs(sinus))))
                cos = float(v @ t[idx])
                a, z = (idx - 8, idx + e) if cos > .5 else (idx - e, idx + 8) if cos < -.5 else (idx - e, idx + e)
                (ld if sinus > 0 else lg)[max(0, a):max(0, z)] = True
        f['latg'], f['latd'] = lg, ld


def separer(F):
    """deux chaussees paralleles ne se recouvrent pas : la place entre les deux axes est partagee"""
    for tour in range(3):
        tout = np.concatenate([f['P'] for f in F])
        dirs = np.concatenate([f['T'] for f in F])
        nor = np.concatenate([f['N'] for f in F])
        dem = np.concatenate([np.stack([f['lg'], f['ld']], 1) for f in F])
        ys = np.concatenate([f['yt'] for f in F])
        qui = np.concatenate([np.full(f['n'], i) for i, f in enumerate(F)])
        ou = np.concatenate([np.arange(f['n']) for f in F])
        rang = np.concatenate([np.full(f['n'], f['rg']) for f in F])
        bout = np.concatenate([np.full(f['n'], bool(f['amorce'])) for f in F])
        paires = cKDTree(tout).query_pairs(15, output_type='ndarray')
        a, b = paires[:, 0], paires[:, 1]
        ok = ((qui[a] != qui[b]) | (np.abs(ou[a] - ou[b]) > 60)) & (np.abs(ys[a] - ys[b]) < 2.5) & (np.abs((dirs[a] * dirs[b]).sum(1)) > .92)
        a, b = a[ok], b[ok]
        ok = np.abs(((tout[b] - tout[a]) * dirs[a]).sum(1)) < 1.2
        a, b = np.concatenate([a[ok], b[ok]]), np.concatenate([b[ok], a[ok]])
        w = ((tout[b] - tout[a]) * nor[a]).sum(1)      # l'autre axe, vu de a : positif a droite
        v = ((tout[a] - tout[b]) * nor[b]).sum(1)
        ca, cb = (w > 0).astype(int), (v > 0).astype(int)
        place = np.abs(w) - .3
        somme = dem[a, ca] + dem[b, cb]
        trop = (somme > place) & (np.abs(w) > 2.4)
        cible = np.maximum(1.5, dem[a, ca] * place / somme)
        # la grande route garde sa largeur : c'est la petite qui se serre, et une amorce ne lui prend rien du tout
        cible = np.where(rang[a] < rang[b], np.maximum(cible, place - 1.5), np.where(rang[a] > rang[b], np.maximum(1.5, place - dem[b, cb]), cible))
        trop &= ~(bout[b] & ~bout[a])
        new = dem.copy()
        np.minimum.at(new, (a[trop], ca[trop]), cible[trop])
        o = 0
        for f in F:
            q = new[o:o + f['n']]
            for c, k in (('lg', 0), ('ld', 1)):
                if (q[:, k] < f[c] - .01).any():
                    r = minimum_filter1d(q[:, k], 7)
                    f[c] = np.minimum(f[c], np.maximum(1.5, gauss(r, 3)))
            o += f['n']


def lisser_axe(P, ferme):
    """sigma 6 m, 3 m quand le rayon passe sous 15 m, retrait compense, rayon mini garanti"""
    def S(p, s):
        if ferme:
            return np.concatenate([(q := gauss(p[:-1], s, True)), q[:1]])
        return gauss(p, s)
    if ferme:
        Q = S(P, 2.5)
        Q = Q + .8 * S(P - Q, 2.5)
        m = Q[:-1].mean(0)
        r = np.hypot(*(Q - m).T)
        if r.max() < 14:                               # petit giratoire : un vrai cercle, 6,2 m de rayon au moins
            a = np.unwrap(np.arctan2(Q[:, 1] - m[1], Q[:, 0] - m[0]))
            a = np.linspace(a[0], a[0] + math.copysign(2 * math.pi, a[-1] - a[0]), len(Q))
            R = max(6.2, float(r.mean()))
            Q = m + R * np.stack([np.cos(a), np.sin(a)], 1)
            Q[-1] = Q[0]
        return Q
    k = np.abs(courbure(S(P, 4.0), ferme))
    w = np.clip((k - 1 / 32) / (1 / 15 - 1 / 32), 0, 1)
    w = gauss(maximum_filter1d(w, 13, mode='wrap' if ferme else 'nearest'), 5)[:, None]

    def L(p):
        return S(p, 6.0) * (1 - w) + S(p, 3.0) * w
    Q = L(P)
    Q = Q + .75 * L(P - Q)
    if len(Q) < 12:
        return Q
    # epingles trop serrees : tete en poire, au plus pres du trace mesure
    for tour in range(4):
        e = np.abs(courbure(Q)) > 1 / RMIN
        if not e.any():
            break
        m = maximum_filter1d(e, 61 + 30 * tour)
        c = np.where(np.diff(np.concatenate([[0], m.astype(int), [0]])) != 0)[0].reshape(-1, 2)
        for i, j in c:
            Q[i:j] = arrondir(regulariser(Q[i:j]), P[i:j])
        Q = regulariser(Q) if len(Q) < 150 else Q
    return Q


def arrondir(Q, C):
    """moindres carres : reste pres de C, lisse, pas regulier, rayon >= RMIN ; les trois premiers et derniers points ne bougent pas"""
    n, lim = len(Q), 1 / (RMIN + .15)
    fixe = min(3, max(1, n // 6))
    lib = np.arange(fixe, n - fixe)
    o0 = C.mean(0)                                     # coordonnees locales : la tolerance de l'optimiseur est relative
    Q, C = Q - o0, C - o0
    if len(lib) < 3:
        return Q + o0

    def res(v):
        q = Q.copy()
        q[lib] = v.reshape(-1, 2)
        d = np.diff(q, axis=0)
        l = np.hypot(d[:, 0], d[:, 1]) + 1e-9
        c = d[:-1] + d[1:]
        k = 2 * (d[:-1, 0] * d[1:, 1] - d[:-1, 1] * d[1:, 0]) / (l[:-1] * l[1:] * (np.hypot(c[:, 0], c[:, 1]) + 1e-9))
        ang = np.einsum('ij,ij->i', d[:-1], d[1:]) / (l[:-1] * l[1:])
        x = np.maximum(0, np.abs(k) - lim) + np.where(ang < .3, .3 - ang, 0)
        dk = np.diff(k)
        ecart = q - C
        r = [ecart[:, 0] * .12, ecart[:, 1] * .12, x * 220, dk * 14, np.diff(l) * 1.5]
        return np.concatenate(r)
    m = len(res(Q[lib].ravel()))
    S = lil_matrix((m, 2 * len(lib)), dtype=int)
    g = {int(p): a for a, p in enumerate(lib)}
    o = 0
    for bloc, larg, nb in ((0, 1, n), (1, 1, n), (2, 3, n - 2), (3, 4, n - 3), (4, 3, n - 2)):
        for i in range(nb):
            for p in range(i, min(n, i + larg)):
                if p in g:
                    if bloc != 1:
                        S[o + i, 2 * g[p]] = 1
                    if bloc != 0:
                        S[o + i, 2 * g[p] + 1] = 1
        o += nb
    r = least_squares(res, Q[lib].ravel(), jac_sparsity=S, method='trf', max_nfev=80, xtol=1e-6, ftol=1e-6)
    q = Q.copy()
    q[lib] = r.x.reshape(-1, 2)
    return q + o0


def recaler(f, E, src, retouche):
    """axe et bords mesures sur la photo et le lidar"""
    P0, ferme, n = f['P0'], f['ferme'], f['n']
    larg = par_point(f, E, lambda e: e['p']['largeur_de_chaussee'], 5.0)
    niv = par_point(f, E, lambda e: e['niv'], 0, int)
    f['niv'] = niv
    f['inconnu'] = par_point(f, E, lambda e: all(p[2] is None for p in e['pts']), False, bool)
    f['anneau'] = par_point(f, E, lambda e: e['p']['nature'] == 'Rond-point', False, bool)
    aveugle = niv < 0
    larg = np.where(f['anneau'], np.maximum(larg, 5.5), larg)
    info = {'larg': gauss(larg, 4), 'aveugle': aveugle, 'latg': f['latg'], 'latd': f['latd'],
            'gmax': np.maximum(1.4, f['vg'] / 2), 'dmax': np.maximum(1.4, f['vd'] / 2)}
    if ferme:                                          # un anneau : trois tours, on garde celui du milieu
        q = np.concatenate([P0[:-1]] * 3)
        info = {k: np.concatenate([v[:-1]] * 3) for k, v in info.items()}
    else:
        q = P0
    p = q[::2]
    if len(p) < 4:
        ra, rb, vu, nn = [-info['larg'][::2] / 2 - .4, info['larg'][::2] / 2 + .4, np.zeros(len(p)), normales(p)[0]]
    else:
        ra, rb, vu, nn = mesure.mesurer(p, {k: v[::2] for k, v in info.items()}, src)
    ra = np.where(info['aveugle'][::2], -info['larg'][::2] / 2 - .3, ra)
    rb = np.where(info['aveugle'][::2], info['larg'][::2] / 2 + .3, rb)
    c = gauss(med((ra + rb) / 2, 17), 5)
    ab, bb = gauss(med(ra, 9), 2.5), gauss(med(rb, 9), 2.5)
    i2 = np.arange(len(p)) * 2.0
    i1 = np.arange(len(q))
    base = np.stack([gauss(q[:, 0], 5), gauss(q[:, 1], 5)], 1)
    nn, _ = normales(base)
    c, ab, bb, vu = (np.interp(i1, i2, v) for v in (c, ab, bb, vu))
    for r in retouche:                                 # corrections a la main : {x, z, rayon, decal}
        d = np.hypot(q[:, 0] - r['x'], q[:, 1] - r['z'])
        w = np.clip(1.5 - d / r['rayon'], 0, 1)
        w = w * w * (3 - 2 * w)
        if 'decal' in r and (r.get('fil') is None or r['fil'] in f['noms']):
            c = c * (1 - w) + r['decal'] * w
        if 'larg' in r and (r.get('fil') is None or r['fil'] in f['noms']):
            ab, bb = ab * (1 - w) + (c - r['larg'] / 2) * w, bb * (1 - w) + (c + r['larg'] / 2) * w
    A, B, C = q + nn * ab[:, None], q + nn * bb[:, None], q + nn * c[:, None]
    if ferme:
        m = n - 1
        cut = slice(m, 2 * m)
        A, B, C, vu = (np.concatenate([v[cut], v[m:m + 1]]) for v in (A, B, C, vu))
    f['mes'] = (A, B, C)
    f['vu'] = vu
    P = lisser_axe(C, ferme)
    nP, tP = normales(P, False) if not ferme else (np.concatenate([(x := normales(P[:-1], True))[0], x[0][:1]]), np.concatenate([x[1], x[1][:1]]))
    lg, ld = -ecart_bord(P, nP, tP, A, ferme), ecart_bord(P, nP, tP, B, ferme)
    k = courbure(P, ferme)
    lis = (lambda v, s: np.concatenate([(w := gauss(v[:-1], s, True)), w[:1]])) if ferme else gauss
    lg, ld = lis(lg, 4), lis(ld, 4)
    mini = np.where(f['anneau'], 2.4, 1.55)
    lg, ld = np.maximum(lg, mini), np.maximum(ld, mini)
    # place des chaussees paralleles
    lg, ld = np.minimum(lg, np.maximum(1.5, f['vg'] - 1.6)), np.minimum(ld, np.maximum(1.5, f['vd'] - 1.6))
    r = 1 / np.maximum(np.abs(k), 1e-6) - 1.8
    ld, lg = np.where(k > 0, np.minimum(ld, r), ld), np.where(k < 0, np.minimum(lg, r), lg)
    f.update(P=P, N=nP, T=tP, cb=lis(k, 2), lg=lis(lg, 3), ld=lis(ld, 3), larg=larg)


def profil(f, src):
    """altitude de l'axe"""
    mnt, mns, _ = src
    P, n, ferme = f['P'], f['N'], f['ferme']
    d = np.array([-1.4, -.7, 0, .7, 1.4])
    X, Z = P[:, 0:1] + n[:, 0:1] * d, P[:, 1:2] + n[:, 1:2] * d
    zm = np.nanmedian(np.where(np.isnan(a := mnt.en(X, Z)), np.nan, a), 1) if len(P) else 0
    zs = np.nanpercentile(mns.en(X, Z), 30, axis=1)
    if f['sans_y']:
        f['yt'] = med(trous(zm), 9)
    yt = f['yt']
    e1, e2 = np.abs(zm - yt), np.abs(zs - yt)
    # pont : le terrain passe nettement dessous, et la surface est bien a la hauteur de la route
    pont = (f['niv'] >= 1) & (zs - zm > .8) | ((zs - zm > 1.6) & (e1 > 1.6) & (e2 < .9))
    pont &= f['niv'] >= 0
    pont = maximum_filter1d(minimum_filter1d(pont.astype(np.uint8), 5), 7) > 0
    f['pont'] = pont
    z = np.where(pont, np.where(e2 < 1.5, zs, np.nan), zm)
    z = np.where(f['niv'] < 0, np.nan, z)
    z = np.where(np.abs(z - yt) > 6, np.nan, z)
    ecart = z - yt
    # valeurs aberrantes (voiture, bord de falaise) : ecart brusque a la mediane sur 25 m
    m = med(trous(ecart), 25)
    ecart = np.where(np.abs(ecart - m) > .45, np.nan, ecart)
    # pres d'une bouche de tunnel, le terrain est celui du rocher : on ne le croit plus a moins de 10 m
    tun = f['niv'] < 0
    if tun.any() and not ferme:
        ecart = np.where(maximum_filter1d(tun.astype(np.uint8), 21) > 0, np.nan, ecart)
        if np.isnan(ecart).all():
            ecart = np.zeros_like(yt)
    y = yt + trous(ecart)
    if tun.any() and not ferme:
        y = percer(y, tun)
    f['cache'] = f['inconnu'] & tun
    y = enfouir(y, zm, f['cache'], ferme)
    lis = (lambda v, s: np.concatenate([(w := gauss(v[:-1], s, True)), w[:1]])) if ferme else gauss
    y = med(y, 7) if not ferme else y
    a = lis(y, 10 if not ferme else 5)
    a = a + .6 * lis(y - a, 10)
    for _ in range(60):                                # rayon vertical : 130 m au moins ; pente : 19 % au plus
        k = np.abs(np.gradient(np.gradient(a)))
        p = np.abs(np.gradient(a))
        b = (k > 1 / 135) | (p > .19)
        if not b.any():
            break
        w = gauss(maximum_filter1d(b.astype(float), 21), 6)
        a = a * (1 - w) + lis(a, 9) * w
    f['y'], f['zm'], f['zs'] = a, zm, zs


def enfouir(y, zm, inc, ferme, surs=()):
    """souterrain dont la BD TOPO ignore l'altitude (Monaco) : une rampe reguliere entre deux points connus ;
    d'un seul, 6 m sous le terrain (donc sous les rues du dessus) sans depasser 10 %.
    surs : points dont l'altitude est imposee (route rejointe)"""
    if not inc.any():
        return y
    h = trous(zm) - 6
    if inc.all() and not len(surs):
        return np.full(len(y), float(np.percentile(h, 30))) if ferme else gauss(h, 12)
    h = gauss(minimum_filter1d(h, 25), 18)
    su = np.where(~inc)[0]
    if len(surs):
        su = np.unique(np.concatenate([su, np.array(surs, int)]))
    r = y.copy()
    for a, b in zip([-1] + list(su), list(su) + [len(y)]):
        if b - a < 2:
            continue
        i = np.arange(a + 1, b)
        if a < 0 or b >= len(y):                       # un seul bout connu
            e, d = (b, b - i) if a < 0 else (a, i - a)
            r[i] = np.clip(h[i], y[e] - .10 * d, y[e] + .10 * d)
            continue
        r[i] = y[a] + (y[b] - y[a]) * (i - a) / (b - a)
    return r


def percer(y, tun):
    """dans un tunnel, les altitudes de la BD TOPO sont souvent fausses : si elles donnent plus de 7 % ou une bosse, une rampe reguliere"""
    y = y.copy()
    n = len(y)
    c = np.where(np.diff(np.concatenate([[0], tun.astype(int), [0]])) != 0)[0].reshape(-1, 2)
    for u, v in c:
        a, b = max(0, u - 11), min(n - 1, v + 10)
        if b - a < 4:
            continue
        droite = (y[b] - y[a]) / (b - a)
        g = np.gradient(gauss(y[a:b + 1], 6))
        if np.abs(g).max() < max(.07, abs(droite) * 1.35) and np.abs(g - droite).max() < .06:
            continue
        lim = lambda s: min(.09, max(-.09, s))
        s0 = lim((y[a] - y[max(0, a - 12)]) / max(1, a - max(0, a - 12))) if a > 3 else droite
        s1 = lim((y[min(n - 1, b + 12)] - y[b]) / max(1, min(n - 1, b + 12) - b)) if b < n - 4 else droite
        l = b - a
        t = np.arange(l + 1) / l
        y[a:b + 1] = (1 + 2 * t) * (1 - t) ** 2 * y[a] + t * (1 - t) ** 2 * l * s0 + t * t * (3 - 2 * t) * y[b] + t * t * (t - 1) * l * s1
    return y


def devers(f, vitesse, ville):
    v2 = (np.asarray(vitesse) / 3.6) ** 2
    maxi = np.where(ville | (f['larg'] < 4.5), .03, .06)
    d = -np.sign(f['cb']) * np.minimum(maxi, v2 * np.abs(gauss(f['cb'], 6)) / 9.81)
    d = np.where(f['anneau'], np.clip(-np.sign(f['cb']) * -.015, -.02, .02), d)      # un anneau penche vers l'exterieur
    d = np.where(f['pont'], np.clip(d, -.03, .03), d)
    if f['ferme']:
        w = gauss(d[:-1], 6, True)
        f['dv'] = np.concatenate([w, w[:1]])
    else:
        f['dv'] = gauss(d, 9)


def cotes(f, src, bati, murs, ports, imp):
    """bords : nature, accotement, hauteur du terrain derriere"""
    mnt, mns, _ = src
    P, N = f['P'], f['N']
    n = f['n']
    ex = np.arange(0, 12.01, .5)
    tunnel = f['niv'] < 0
    ville = f['ville']
    for nom, cote, demi in (('g', -1, f['lg']), ('d', 1, f['ld'])):
        bord = P + N * (cote * demi)[:, None]
        z0 = f['y'] + cote * demi * f['dv']
        X = bord[:, 0:1] + N[:, 0:1] * cote * ex
        Z = bord[:, 1:2] + N[:, 1:2] * cote * ex
        h = mnt.en(X, Z)
        H = np.nan_to_num(mns.en(X, Z) - h, nan=0)
        mer = np.isnan(h)
        h = np.where(mer, 0, h)
        eau = h < .35
        h = h - z0[:, None]
        pts = shapely.points(bord)
        db = np.full(n, 99.)
        i, d = bati[0].query_nearest(pts, max_distance=14, return_distance=True)
        db[i[0]] = d
        dm = np.full(n, 99.)
        i, d = murs.query_nearest(pts, max_distance=5, return_distance=True)
        dm[i[0]] = d
        # replat au bord de la chaussee : trottoir ou accotement
        plat = (np.abs(h) < .32 + .07 * ex) & ~((H > .5) & (H < 2.3))
        plat[:, 0] = True
        long = np.where(plat.all(1), ex[-1], ex[np.argmin(plat, 1)] - .5)
        ag = np.clip(np.minimum(long, db - .15), .25, np.where(ville, 2.2, 1.6))
        ag = np.minimum(ag, np.maximum(.2, (f['v' + nom] - demi - 1.8) / 2))
        ag = gauss(minimum_filter1d(med(ag, 9), 5), 2.5)
        ag = np.where(tunnel, .6, np.clip(ag, .2, 2.5))
        ia = np.clip((ag / .5).round().astype(int), 0, 5)
        lig = np.arange(n)
        def a(e):
            return h[lig, np.clip(ia + int(e / .5), 0, len(ex) - 1)]
        h6 = np.median(np.stack([a(5), a(5.5), a(6), a(6.5), a(7)]), 0)
        creux = np.minimum.reduce([a(x) + .02 * x for x in (.5, 1, 2, 3, 4, 5, 6, 8)])
        proche = np.minimum.reduce([a(x) for x in (.5, 1, 1.5, 2, 2.5, 3)])
        vide = (proche < -.9) | (creux < -1.8) | f['pont']
        monte = np.maximum.reduce([a(x) for x in (0, .5, 1, 1.5, 2)])
        raide = monte > 1.3
        petit = np.where((H > .3) & (H < 1.5), H, 0)
        haie = np.where((H > .9) & (H < 3), 1, 0)
        masq = ex[None, :] <= (ag + 1.0)[:, None]
        hm = (petit * masq).max(1)                    # petit mur vu par le lidar au ras de la route
        hm = med(np.where(hm > 0, hm, 0), 15)
        cl = med(((haie * masq).max(1) > 0).astype(float), 15) > 0
        t = np.where(ville, 2, 1)
        t = np.where(ville & cl, 9, t)
        t = np.where(raide, np.where((dm < 3) | ville, 7, 8), t)
        t = np.where((db < ag + 1.1) & (db < 4), 9, t)
        garde = np.where(hm > .72, 4, np.where(hm > .3, 3, np.where(ville, 6, np.where(imp <= 3, 5, 3))))
        garde = np.where(f['pont'], np.where(ville | (hm <= .3), 6, 4), garde)
        t = np.where(vide & ~raide & (t != 9), garde, t)
        bordeau = eau[lig, np.clip(ia + 3, 0, len(ex) - 1)] | eau[lig, np.clip(ia + 6, 0, len(ex) - 1)]
        t = np.where(bordeau & ports & (z0 < 4.5), 10, t)
        separe = f['v' + nom] < 11
        t = np.where(separe & (t < 3), 5, t)
        besoin = (vide | (monte > .9) | (creux < -1.4)) & ~tunnel
        t = nettoyer(t, 9)
        faible = besoin & (t < 3)
        t = np.where(faible, np.where(monte > .9, np.where(ville, 7, 8), garde), t)
        t = np.where(tunnel, 11, t)
        f['b' + nom], f['a' + nom], f['h' + nom] = t.astype(int), ag, gauss(med(np.clip(h6, -31, 31), 7), 2)


def nettoyer(t, mini):
    """supprime les bouts de bord trop courts, en les donnant au voisin le plus solide"""
    t = t.copy()
    for _ in range(3):
        c = np.concatenate([[0], np.where(np.diff(t) != 0)[0] + 1, [len(t)]])
        for a, b in zip(c[:-1], c[1:]):
            if b - a < mini and len(c) > 2:
                g = t[a - 1] if a else t[b] if b < len(t) else t[a]
                d = t[b] if b < len(t) else g
                t[a:b] = max(g, d) if t[a] >= 3 else g
    return t
