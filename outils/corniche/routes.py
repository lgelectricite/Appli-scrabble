"""Corniche, D2 : reseau.bin, itineraires et lieux.
   python3 -I outils/corniche/routes.py <travail> choix      choisit les routes, ecrit la liste des tuiles a telecharger
   python3 -I outils/corniche/routes.py <travail>            tout
   python3 -I outils/corniche/routes.py <travail> itineraires   refait itineraires.json seul (puis index.py)
   python3 -I outils/corniche/routes.py <travail> planches [dossier]"""
import collections, heapq, json, math, os, pickle, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import splu
import shapely
from shapely import STRtree
from scipy.interpolate import CubicSpline
from scipy.spatial import cKDTree
import choix, fil, carrefours
from commun import DST, X0, Z0, L, H, TUI, NI, NJ, lire_json, monde, paquet, sources
from mesure import abscisses, gauss
from noms import joli
from planches import Reseau

ICI = os.path.dirname(os.path.abspath(__file__))
ROUTES70 = ('M6098', 'M6007', 'D6007', 'M2564', 'D2564')
PORTS = [(6700, -4500, 420), (8620, -4960, 260), (10700, -3830, 330), (17480, -9400, 420), (17150, -8500, 420), (6960, -4230, 300)]


def topo(travail, nom):
    p = os.path.join(travail, 'corniche', 'topo', nom + '.json')
    return lire_json(p) if os.path.exists(p) else lire_json(os.path.join(travail, 'topo', nom + '.json'))


def surfaces(l):
    r = []
    for g in l:
        g = g['geometry']
        if not g:
            continue
        for q in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]):
            r.append(shapely.Polygon([monde(a) for a in q[0]]))
    return r


def lignes(l):
    r = []
    for g in l:
        g = g['geometry']
        for q in (g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]):
            if len(q) > 1:
                r.append(shapely.LineString([monde(a) for a in q]))
    return r


def retouches():
    p = os.path.join(ICI, 'retouches.json')
    return lire_json(p) if os.path.exists(p) else {}


def dire(*a):
    print('%6.0f s ' % (time.time() - T0), *a, flush=True)


T0 = time.time()


def geometrie(travail, ret, contracter=(), exclus=()):
    E, N, P, classe, itin = choix.reseau(travail, ret)
    choix.amorces(E, N, classe, exclus)
    F, G, suivant, racine, vivants = choix.fils(E, N, classe, contracter=contracter)
    dire(len(F), 'fils')
    src = sources(travail)
    bati = surfaces(topo(travail, 'batiment'))
    lin = topo(travail, 'construction_lineaire')
    murs = STRtree(lignes([a for a in lin if a['properties']['nature'] in ('Mur de soutènement', 'Mur', 'Quai')]))
    bat = (STRtree(bati), bati)
    dire(len(bati), 'batiments')
    for i, f in enumerate(F):
        f['dedans'] = {k for k, _ in f['k']}
        fil.monter(E, N, f, racine)
        ks = [E[k] for k, _ in f['k']]
        f['noms'] = {e['p']['nom_collaboratif_gauche'] for e in ks} | {choix.num(e) for e in ks}
        f['amorce'] = all(e.get('amorce') for e in ks)            # un bout d'amorce au bout de la Grande Corniche n'en fait pas une impasse a 30
        f['rg'] = min('ABC'.index(classe[k]) * 10 + int(E[k]['p']['importance']) for k, _ in f['k'])
    fil.voisinages(F, E, G, suivant)
    dire('voisinages')
    for f in F:
        fil.recaler(f, E, src, ret.get('axes', []))
        fil.profil(f, src)
    fil.separer(F)
    dire('axes et profils')
    # fausse accroche : la surface de deux fils qui se touchent est raccordee plus bas
    imp = lambda e: int(e['p']['importance'])
    for f in F:
        d = np.full(f['n'], 99.)
        i, q = bat[0].query_nearest(shapely.points(f['P']), max_distance=20, return_distance=True)
        d[i[0]] = q
        pres = gauss((d < 12).astype(float), 45)
        v = pres > .5
        f['ville'] = regrouper(v, 160)
        f['imp'] = fil.par_point(f, E, imp, 5, int)
        nu = fil.par_point(f, E, choix.num, '', object)
        ouest = f['P'][:, 0] < 16700
        vm = np.where(np.isin(nu, ROUTES70), np.where(f['ville'], 50, 70), np.where(f['imp'] <= 4, 50, 30))
        vm = np.where(f['anneau'] | fil.par_point(f, E, lambda e: bool(e.get('amorce')), 5, bool), 30, np.where(ouest, vm, np.minimum(vm, 50)))
        etroit = f['larg'] < 4.2
        f['vm'] = np.where(etroit & f['ville'], 30, vm).astype(int)
        fil.devers(f, f['vm'], f['ville'])
    return dict(E=E, N=N, P=P, classe=classe, itin=itin, F=F, G=dict(G), rac=[racine(i) for i in range(len(N))], vivants=vivants, src=src, bat=bat, murs=murs)


def regrouper(v, mini):
    v = v.copy()
    for _ in range(3):
        c = np.concatenate([[0], np.where(np.diff(v.astype(int)) != 0)[0] + 1, [len(v)]])
        if len(c) < 3:
            return v
        l = np.diff(c)
        i = int(np.argmin(l))
        while l[i] < mini and len(c) > 2:
            v[c[i]:c[i + 1]] = ~v[c[i]]
            c = np.concatenate([[0], np.where(np.diff(v.astype(int)) != 0)[0] + 1, [len(v)]])
            l = np.diff(c)
            i = int(np.argmin(l))
    return v


def raccorder(D, cut, passe, lateraux):
    """altitude du bout des rues laterales : celle de la chaussee rejointe, pente comprise"""
    F = D['F']
    pire = 0
    for nd, l in lateraux.items():
        if nd not in passe:
            continue
        fp, ip = passe[nd]
        g = F[fp]
        for fi, b in l:
            f = F[fi]
            n, t = f['n'], cut.get((fi, b), 0)
            i = int(round(t)) if b == 0 else n - 1 - int(round(t))
            i = min(max(i, 0), n - 1)
            q = f['P'][i]
            j = np.arange(g['n']) if g['ferme'] else np.arange(max(0, ip - 90), min(g['n'], ip + 90))
            j = j[np.argmin(np.hypot(*(g['P'][j] - q).T))]
            e = float((q - g['P'][j]) @ g['N'][j])
            demi = g['ld'][j] if e > 0 else g['lg'][j]
            bord = g['y'][j] + math.copysign(demi, e) * g['dv'][j]
            dist = max(.1, abs(e) - demi)
            pas = 1 if b == 0 else -1
            m = min(max(i + 8 * pas, 0), n - 1)
            s = (f['y'][m] - f['y'][i]) / max(1, abs(m - i))
            s = min(.15, max(-.15, s))
            y = min(max(f['y'][i], bord + dist * (s - .05)), bord + dist * (s + .05))
            d = y - f['y'][i]
            pire = max(pire, abs(d))
            if abs(d) < .002:
                continue
            reste = abs((n - 1 if b == 0 else 0) - i)
            lo = min(max(4, reste * .8), 22 + 45 * abs(d))
            u = np.clip(np.abs(np.arange(n) - i) / lo, 0, 1)
            u[:i if b == 0 else 0] = 0
            if b != 0:
                u[i:] = 0
            w = 1 - u * u * u * (10 - 15 * u + 6 * u * u)
            f['y'] = f['y'] + d * w
    return pire


def adoucir(f, a, b, court):
    """profil le plus proche du releve qui tienne : pente et rayon vertical bornes (moindres carres sous contraintes, ADMM).
    a, b : metres rognes a chaque bout (None : bout libre) ; la, l'altitude est imposee par la route rejointe"""
    per, n = f['ferme'], f['n']
    i0, i1 = 0 if a is None else int(round(a)), n - 1 if b is None else n - 1 - int(round(b))
    if i1 - i0 < 6 or n < 8:                           # trop court pour se plier : une rampe droite depuis la route rejointe
        if (a is None) == (b is None) or per or i1 <= i0:
            return 0
        y = f['y'].copy()
        p = float(np.clip((y[i1] - y[i0]) / (i1 - i0), -.16, .16))
        u = np.clip(np.arange(n), i0, i1)
        f['y'] = y[i1] + p * (u - i1) if a is None else y[i0] + p * (u - i0)
        return float(np.abs(f['y'] - y).max())
    pm, km = .172 if court else .188, 1 / 138
    y0 = f['y'][i0:i1 + 1]
    if per:
        y0 = y0[np.arange(-60, n + 60) % (n - 1)]
    m = len(y0)
    K = np.full(m - 2, km)
    if court:                                          # une amorce peut se plier davantage a sa sortie, comme les vraies
        K[:9] = K[-9:] = 1 / 45
    if (np.abs(np.diff(y0)) <= pm + .002).all() and (np.abs(np.diff(y0, 2)) <= K * 1.03).all():
        return 0
    W = np.ones(m)
    if a is not None:
        W[0] = 1e5
    if b is not None:
        W[-1] = 1e5
    D1 = sparse.diags([-1., 1.], [0, 1], (m - 1, m), 'csc')
    D2 = sparse.diags([1., -2., 1.], [0, 1, 2], (m - 2, m), 'csc') * 12
    r = 8.
    A = splu(sparse.csc_matrix(sparse.diags(W) + r * (D1.T @ D1) + r * (D2.T @ D2)))
    y, u1, u2 = y0.copy(), np.zeros(m - 1), np.zeros(m - 2)
    for _ in range(4000):
        z1, z2 = np.clip(D1 @ y + u1, -pm, pm), np.clip(D2 @ y + u2, -12 * K, 12 * K)
        y = A.solve(W * y0 + r * (D1.T @ (z1 - u1)) + r * (D2.T @ (z2 - u2)))
        e1, e2 = D1 @ y - z1, D2 @ y - z2
        u1 += e1
        u2 += e2
        if max(np.abs(e1).max(), np.abs(e2).max()) < 4e-4:
            break
    d = float(np.abs(y - y0).max())
    if per:
        y = y[60:-60]
        y[-1] = y[0]
    f['y'] = f['y'].copy()
    f['y'][i0:i1 + 1] = y
    if not per:
        f['y'][:i0], f['y'][i1 + 1:] = y[0], y[-1]
    return d


def coucher(D, cut, passe, lateraux):
    """un passage court entre deux chaussees (ouverture d'un terre-plein) se couche dans leur pente : son devers est celui
    de la surface qu'il traverse, sinon ses bords font une marche"""
    F, bouts = D['F'], collections.defaultdict(list)
    for nd, l in lateraux.items():
        for fi, b in l:
            bouts[fi].append((b, nd))
    m = 0
    for fi, l in bouts.items():
        f = F[fi]
        reste = f['n'] - 1 - cut.get((fi, 0), 0) - cut.get((fi, -1), 0)
        if len(l) < 2 or reste > 14:
            continue
        v = {}
        for b, nd in l:
            g, ip = F[passe[nd][0]], passe[nd][1]
            i = int(round(cut.get((fi, b), 0)))
            i = min(max(i if b == 0 else f['n'] - 1 - i, 0), f['n'] - 1)
            j = np.arange(g['n']) if g['ferme'] else np.arange(max(0, ip - 90), min(g['n'], ip + 90))
            j = j[np.argmin(np.hypot(*(g['P'][j] - f['P'][i]).T))]
            pente = np.gradient(g['y'])[j] * g['T'][j] + g['dv'][j] * g['N'][j]
            v[b] = (i, float(np.clip(pente @ f['N'][i], -.12, .12)))
        (i0, d0), (i1, d1) = v[0], v[-1]
        u = np.clip((np.arange(f['n']) - i0) / max(1, i1 - i0), 0, 1)
        f['dv'] = d0 + (d1 - d0) * u
        m += 1
    dire('passages couches dans la pente :', m)


def couvrir(D):
    """routes couvertes que la BD TOPO dit a l'air libre (ponts du chemin de fer, dalles de Monaco) : le releve passe
    nettement au-dessus de l'axe. On les traite comme des tunnels, sinon la route serait une tranchee a ciel ouvert"""
    m = []
    for f in D['F']:
        sur = np.nan_to_num(f['zm'] - f['y'], nan=0)
        toit = np.nan_to_num(f['zs'] - f['y'], nan=0)
        libre = f['niv'] >= 0
        graine = (sur > 2.6) & libre
        if not graine.any():
            continue
        c = graine.copy()
        for _ in range(7):                             # le bord de la dalle : le terrain y est interpole, la surface non
            v = np.concatenate([[False], c, [False]])
            c |= (v[:-2] | v[2:]) & (toit > 3.2) & libre
        plein = c | ~libre
        b = np.where(np.diff(np.concatenate([[1], plein.astype(int), [1]])) != 0)[0].reshape(-1, 2)
        for u, w in b:                                 # moins de 9 m de jour entre deux parties couvertes : c'est la meme
            if w - u < 9 and u > 0 and w < len(c) and (sur[u:w] > -1).all():
                c[u:w] = True
        b = np.where(np.diff(np.concatenate([[0], c.astype(int), [0]])) != 0)[0].reshape(-1, 2)
        for u, w in b:
            touche = (u > 0 and not libre[u - 1]) or (w < len(c) and not libre[w])
            if w - u < 6 and not touche:
                c[u:w] = False
            else:
                m.append((w - u, f['noms'] if 'noms' in f else '', int(f['P'][(u + w) // 2][0]), int(f['P'][(u + w) // 2][1])))
        f['niv'] = np.where(c & libre, -1, f['niv'])
        f['pont'] = f['pont'] & ~c
    dire('passages couverts :', len(m), 'soit', sum(a[0] for a in m), 'm')
    for a in sorted(m, key=lambda a: -a[0])[:40]:
        dire('  ', a[0], 'm', a[2:], sorted(a[1])[:2] if a[1] else '')


def decouper(D):
    """noeuds, routes qui passent, troncons a pas regulier"""
    E, F, G, classe = D['E'], D['F'], D['G'], D['classe']
    passe, lateraux, seuls = {}, collections.defaultdict(list), {}
    for fi, f in enumerate(F):
        for a, (i, nd) in enumerate(f['noeuds']):
            if f['ferme'] or 0 < a < len(f['noeuds']) - 1:
                passe.setdefault(nd, (fi, i))
        if not f['ferme']:
            for b, (i, nd) in ((0, f['noeuds'][0]), (-1, f['noeuds'][-1])):
                lateraux[nd].append((fi, b))
    for nd, l in list(lateraux.items()):
        if nd not in passe:
            assert len(l) == 1, (nd, l)
            seuls[nd] = l[0]
            del lateraux[nd]
    cut = carrefours.coupes(F, passe, lateraux)
    for tour in range(8):
        p = raccorder(D, cut, passe, lateraux)
        for fi, f in enumerate(F):                     # souterrain d'altitude inconnue jusqu'a son bout : la route rejointe la donne
            if tour in (3, 5) and f['cache'].any() and not f['ferme']:
                bouts = [i for i, c in ((0, cut.get((fi, 0))), (f['n'] - 1, cut.get((fi, -1)))) if c is not None]
                bouts = [min(max(int(round(cut[fi, 0])) if i == 0 else i - int(round(cut[fi, -1])), 0), f['n'] - 1) for i in bouts]
                if any(f['cache'][i] for i in bouts):
                    f['y'] = gauss(fil.enfouir(f['y'], f['zm'], f['cache'], False, bouts), 4)
    dire(len(passe), 'noeuds de passage', len(cut), 'rues laterales, reste', round(p, 4), 'm')
    for _ in range(4):                                 # derniers creux et bosses, sans toucher aux raccords
        d = [adoucir(f, cut.get((fi, 0)), cut.get((fi, -1)), f['n'] < 60) for fi, f in enumerate(F)]
        dire('profils repris', sum(v > 0 for v in d), 'ecart au releve', round(max(d), 2), 'm')
        for _ in range(4):
            p = raccorder(D, cut, passe, lateraux)
    [adoucir(f, cut.get((fi, 0)), cut.get((fi, -1)), f['n'] < 60) for fi, f in enumerate(F)]
    coucher(D, cut, passe, lateraux)
    couvrir(D)
    dire('raccords apres adoucissement', round(p, 4), 'm')
    for f in F:                                        # pente apres raccord
        f['pmax'] = float(np.abs(np.gradient(f['y'])).max())
    T, V = [], []
    pts = {D['rac'][v] for v in D['P'].values()}
    for fi, f in enumerate(F):
        s = abscisses(f['P'])
        ends = [cut.get((fi, 0), 0), s[-1] - cut.get((fi, -1), 0)]
        ends[0] = float(np.interp(ends[0], np.arange(f['n']), s)) if ends[0] else 0
        ends[1] = float(np.interp(f['n'] - 1 - cut.get((fi, -1), 0), np.arange(f['n']), s))

        def attr(r):
            k, sg = f['k'][r]
            e = E[k]
            vd, vi = (e['vd'], e['vi']) if sg > 0 else (e['vi'], e['vd'])
            nv = e['p']['nombre_de_voies'] or 2
            return (e['p']['nom_collaboratif_gauche'], choix.num(e), vd, vi, classe[k], e['p']['nature'] == 'Rond-point', nv if nv > 2 or not (vd and vi) else 2)
        C = []
        for a, (i, nd) in enumerate(f['noeuds']):
            bout = a in (0, len(f['noeuds']) - 1)
            if bout or len(G[nd]) > 2 or nd in pts or attr(a - 1) != attr(a):
                C.append([float(s[i]), nd, i, bout])
        C[0][0], C[-1][0] = ends[0], ends[1]
        # changement ville / campagne : un noeud de plus, si l'on est loin des autres
        for i in np.where(np.diff(f['ville'].astype(int)) != 0)[0]:
            if all(abs(c[0] - s[i]) > 25 for c in C):
                C.append([float(s[i]), None, int(i), False])
        C.sort(key=lambda c: c[2])
        C = [c for a, c in enumerate(C) if a == 0 or a == len(C) - 1 or (c[0] > C[0][0] + 1.7 and c[0] < C[-1][0] - 1.7) or perdu(c, fi)]
        # decoupe les troncons trop longs (duree de recherche, precision de la longueur)
        K = []
        for a, c in enumerate(C):
            if a and c[0] - C[a - 1][0] > 1600:
                m = int(math.ceil((c[0] - C[a - 1][0]) / 1500))
                for q in range(1, m):
                    x = C[a - 1][0] + (c[0] - C[a - 1][0]) * q / m
                    K.append([x, None, int(np.searchsorted(s, x)), False])
            K.append(c)
        C = K
        per = f['ferme']
        cs = CubicSpline(s, np.column_stack([f['P'], f['y']]), bc_type='periodic' if per else 'natural') if not per else CubicSpline(
            s, np.column_stack([np.vstack([f['P'][:-1], f['P'][:1]]), np.append(f['y'][:-1], f['y'][0])]), bc_type='periodic')
        S, refs = [], []
        for a in range(len(C) - 1):
            lo = C[a + 1][0] - C[a][0]
            nb = max(1, int(round(lo / 2)))
            u = C[a][0] + np.linspace(0, lo, nb + 1)
            t = len(T)
            mid = (C[a][2] + C[a + 1][2]) // 2
            r = int(f['rang'][min(mid, f['n'] - 1)])
            T.append({'fil': fi, 'i': (C[a][2], C[a + 1][2]), 'na': C[a][1], 'nz': C[a + 1][1], 'long': lo, 'u': u, 'attr': attr(r), 'k': f['k'][r]})
            if S:
                refs[-1].append((t, 0))
            else:
                S.append(u[0])
                refs.append([(t, 0)])
            for q in range(1, nb + 1):
                S.append(u[q])
                refs.append([(t, q)])
            for b in ('na', 'nz'):
                if T[-1][b] is None:
                    i = C[a][2] if b == 'na' else C[a + 1][2]
                    T[-1][b] = ('v', fi, i)
        S = np.array(S)
        p = cs(S)
        p[:, :2] = np.round((p[:, :2] - [X0, Z0]) * 256) / 256 + [X0, Z0]
        p[:, 2] = np.round((p[:, 2] + 10) * 100) / 100 - 10
        n, t = fil.normales(p[:, :2]) if not per else (None, None)
        if per:
            n, t = fil.normales(p[:-1, :2], True)
            n, t = np.vstack([n, n[:1]]), np.vstack([t, t[:1]])
        lin = lambda v, q: np.round(np.interp(S, s, v) / q) * q
        v = {'p': p[:, :2], 'y': p[:, 2], 'n': n, 't': t, 's': S, 'refs': refs, 'ferme': per, 'lg': lin(f['lg'], .05), 'ld': lin(f['ld'], .05), 'dv': lin(f['dv'], .001),
             'i': np.clip(np.interp(S, s, np.arange(f['n'])).round().astype(int), 0, f['n'] - 1), 'fil': fi}
        V.append(v)
    dire(len(T), 'troncons')
    D.update(passe=passe, lateraux=lateraux, seuls=seuls, cut=cut, T=T, V=V)


PERDUS = []


def perdu(c, fi):
    PERDUS.append((fi, c[2], c[1]))
    return False


def trop_pres(D):
    """noeuds avales par un carrefour voisin : le troncon qui les en separe disparait"""
    r = set()
    for fi, i, nd in PERDUS:
        f = D['F'][fi]
        if nd is None:
            continue
        a = next(q for q, (j, n) in enumerate(f['noeuds']) if n == nd and j == i)
        L = f['noeuds'][-1][0]
        l = f['k'][:a] if i < L / 2 else f['k'][a:]
        r |= {D['E'][k]['id'] for k, _ in l}
    PERDUS.clear()
    return r


def superflus(D):
    """petits liens que rien n'utilise et qui tiennent tout entiers dans les chaussees voisines"""
    us = {k for i in D['itin'] for s in ('aller', 'retour') for k, _ in i[s]}
    rate = {q[1] for q in D.get('rates', [])}
    r = set()
    for fi, f in enumerate(D['F']):
        if any(k in us or D['classe'][k] != 'C' for k, _ in f['k']):
            continue
        a, b = D['cut'].get((fi, 0), 0), D['cut'].get((fi, -1), 0)
        if fi in rate or (a and b and f['n'] - 1 - a - b < 3.7):
            r |= {D['E'][k]['id'] for k, _ in f['k']}
    return r | (chevauchees(D, us) if not r else set())


def chevauchees(D, us):
    """rues fermees couchees sur une autre chaussee (fourches serrees, sens uniques jumeaux) : deux bitumes au meme endroit
    n'ont pas la meme altitude, la roue sauterait de l'un a l'autre. On garde la plus importante."""
    V, F = D['V'], D['F']
    tout = np.concatenate([v['p'] for v in V])
    qui = np.concatenate([np.full(len(v['p']), i) for i, v in enumerate(V)])
    ou = np.concatenate([np.arange(len(v['p'])) for v in V])
    arbre = cKDTree(tout)
    simple = [not any(k in us or D['classe'][k] != 'C' for k, _ in f['k']) for f in F]
    rang = lambda i: (F[V[i]['fil']]['rg'], -len(V[i]['p']), i)
    pires = {}
    for i, v in enumerate(V):
        if not simple[v['fil']]:
            continue
        for c in (-.9, -.45, 0, .45, .9):
            d = np.where(c > 0, v['ld'], v['lg']) * c
            q = v['p'] + v['n'] * d[:, None]
            y = v['y'] + d * v['dv']
            for a, l in enumerate(arbre.query_ball_point(q, 7)):
                vus = set()
                for j in l:
                    o = qui[j]
                    if o == i or o in vus:
                        continue
                    w, b = V[o], ou[j]
                    e = q[a] - w['p'][b]
                    s = e @ w['n'][b]
                    if abs(e @ w['t'][b]) > 1.05 or not -w['lg'][b] < s < w['ld'][b]:
                        continue
                    h = abs(y[a] - w['y'][b] - s * w['dv'][b])
                    if h < 2.5:
                        vus.add(o)
                        m = pires.setdefault((i, o), [0, 0.])
                        m[0] += 1
                        m[1] = max(m[1], h)
    r = set()
    for (i, o), (m, h) in sorted(pires.items(), key=lambda x: -x[1][1]):
        if m < 8 and h < .045:
            continue
        x = i if not simple[V[o]['fil']] or rang(i) > rang(o) else o
        autre = o if x == i else i
        l = {D['E'][k]['id'] for k, _ in F[V[x]['fil']]['k']}
        if r & {D['E'][k]['id'] for k, _ in F[V[autre]['fil']]['k']} or l & r:
            continue
        r |= l
        dire('chevauchee', m, 'points', round(h, 2), 'm', np.round(V[x]['p'][0]), D['E'][F[V[x]['fil']]['k'][0][0]]['p']['nom_collaboratif_gauche'])
    return r


def bordures(D):
    F, E = D['F'], D['E']
    for f in F:
        pr = np.zeros(f['n'], bool)
        for x, z, r in PORTS:
            pr |= np.hypot(f['P'][:, 0] - x, f['P'][:, 1] - z) < r
        fil.cotes(f, D['src'], D['bat'], D['murs'], pr, f['imp'])
    for v in D['V']:
        f = F[v['fil']]
        i = v['i']
        for c in 'gd':
            v['a' + c] = np.round(f['a' + c][i] / .05) * .05
            v['h' + c] = f['h' + c][i]
            b = f['b' + c]
            t = np.zeros(len(i), int)
            for q in range(len(i)):
                w = b[i[q]:max(i[q] + 1, (i[q + 1] if q + 1 < len(i) else i[q]) + 1)]
                fort = w[w >= 3]
                t[q] = np.bincount(fort).argmax() if len(fort) else w[0]
            v['b' + c] = t
            v['o' + c] = t.copy()                      # le bord d'avant les carrefours
    dire('bords')


def genre_mur(D, a, b, defaut):
    """bord d'un coin de carrefour : ce que dit le terrain juste derriere"""
    m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    dx, dz = b[0] - a[0], b[1] - a[1]
    l = math.hypot(dx, dz) or 1
    nx, nz = dz / l, -dx / l                           # l'interieur est a droite : dehors = a gauche
    e = np.array([.5, 1, 2, 3, 4, 6])
    h = np.nan_to_num(D['src'][0].en(m[0] + nx * e, m[1] + nz * e), nan=0) - (a[2] + b[2]) / 2
    if h[:4].max() > 1.3:
        return 7
    if h.min() < -1.1:
        return defaut if defaut in (3, 4, 5, 6) else 3
    i, d = D['bat'][0].query_nearest(shapely.Point(*m), max_distance=1.6, return_distance=True)
    if len(d):
        return 9
    return defaut if defaut in (1, 2, 9) else 2


def mailles(D):
    """embouchures, puis effacement des bords a leur droit"""
    F, V, T = D['F'], D['V'], D['T']
    NM = collections.defaultdict(lambda: {'s': [], 't': [], 'poly': []})
    rates = 0
    for nd, l in D['lateraux'].items():
        fp, ip = D['passe'][nd]
        G = V[fp]
        iv = int(np.argmin(np.hypot(*(G['p'] - F[fp]['P'][ip]).T)))
        obst = None
        for fi, b in sorted(l, key=lambda q: (F[q[0]]['rg'], q[0])):
            v, f = V[fi], F[fi]
            i, sens = (0, 1) if b == 0 else (len(v['p']) - 1, -1)
            for c in 'gd':
                v['a' + c][i] = 0
            sec = v['t'][i] * sens                     # s'eloigne du carrefour
            dro = v['p'][i] + v['n'][i] * v['ld'][i]
            gau = v['p'][i] - v['n'][i] * v['lg'][i]
            yd, yg = v['y'][i] + v['ld'][i] * v['dv'][i], v['y'][i] - v['lg'][i] * v['dv'][i]
            j = int(np.argmin(np.hypot(*(G['p'] - v['p'][i]).T))) if G['ferme'] else max(0, iv - 40) + int(np.argmin(np.hypot(*(G['p'][max(0, iv - 40):iv + 41] - v['p'][i]).T)))
            cote = 1 if (v['p'][i] - G['p'][j]) @ G['n'][j] > 0 else -1
            # coins dans le sens horaire : vu du carrefour vers la rue, la gauche d'abord
            nn = np.array([-sec[1], sec[0]])
            C, yC = [gau, dro], [yg, yd]
            if (dro - gau) @ nn < 0:
                C, yC = [dro, gau], [yd, yg]
            t = D['cut'].get((fi, b), 0)
            k = np.arange(0, int(math.ceil(t)) + 1) if b == 0 else np.arange(f['n'] - 1 - int(math.ceil(t)), f['n'])
            lat = carrefours.ruban(f['P'][k] - f['N'][k] * f['lg'][k, None], f['P'][k] + f['N'][k] * f['ld'][k, None]) if len(k) > 1 else shapely.Polygon()
            bo = f['P'][0 if b == 0 else -1]
            no = F[fp]['P'][ip]
            lm = v['lg'][i] + v['ld'][i]
            if np.hypot(*(bo - no)) > lm / 2:          # noeuds fondus : la rue commence un peu plus loin
                lat = lat.union(shapely.LineString([bo + sec * .5, no]).buffer(lm / 2, cap_style='flat'))
            nez = shapely.Polygon([C[0] - sec * .6, C[1] - sec * .6, C[1] + sec * 5, C[0] + sec * 5])
            lat = lat.union(nez)
            s = abs(sec @ G['n'][j])
            r = 3.2 if s > .5 else .8 + 4.8 * s
            m = carrefours.embouchure(G, iv if not G['ferme'] else j, cote, C, sec, yC, lat, obst, None, r)
            ru = carrefours.ruban(v['p'] - v['n'] * v['lg'][:, None], v['p'] + v['n'] * v['ld'][:, None]) if len(v['p']) < 400 else carrefours.ruban(
                *(np.array(q) for q in ((v['p'] - v['n'] * v['lg'][:, None])[:40 if b == 0 else None][-40 if b else None:], (v['p'] + v['n'] * v['ld'][:, None])[:40 if b == 0 else None][-40 if b else None:])))
            obst = ru if obst is None else obst.union(ru)
            if m is None:
                rates += 1
                D.setdefault('rates', []).append((nd, fi, b, float(v['p'][i][0]), float(v['p'][i][1])))
                continue
            cont, i0, i1, poly = m
            obst = obst.union(poly)
            c = 'd' if cote > 0 else 'g'
            defaut = max((int(q) for q in (G['o' + c][i0], G['o' + c][min(i1, len(G['od']) - 1)], v['og'][i], v['od'][i]) if q not in (7, 8, 11)), default=2)
            cont = [q if q[3] == 0 else q[:3] + (genre_mur(D, q, cont[(a + 1) % len(cont)], defaut),) for a, q in enumerate(cont)]
            M = NM[nd]
            base = len(M['s'])
            tri = carrefours.oreilles([q[:2] for q in cont])
            if base + len(cont) > 255 or len(M['t']) + len(tri) > 255 or not tri:
                rates += 1
                continue
            M['s'] += [q[:3] + (q[3], a == len(cont) - 1) for a, q in enumerate(cont)]
            M['t'] += [tuple(base + a for a in q) for q in tri]
            M['poly'].append(poly)
            n = len(G['p']) - 1
            k = i0
            while True:
                G['a' + c][k] = 0
                if G['ferme'] and k in (0, n):
                    G['a' + c][0] = G['a' + c][n] = 0
                if k == i1:
                    break
                G['b' + c][k] = 0
                k = (k + 1) % n if G['ferme'] else k + 1
    dire('embouchures :', sum(len(m['poly']) for m in NM.values()), ' sans maillage :', rates)
    D['NM'] = {k: dict(v) for k, v in NM.items()}


def etancher(D):
    """aucun bord ne traverse une autre chaussee ; aucune ouverture ne donne sur rien"""
    V = D['V']
    quads, yq, qui, ou = [], [], [], []
    for fi, v in enumerate(V):
        A, B = v['p'] - v['n'] * v['lg'][:, None], v['p'] + v['n'] * v['ld'][:, None]
        quads.append(np.stack([A[:-1], A[1:], B[1:], B[:-1], A[:-1]], 1))
        yq.append(v['y'][:-1])
        qui.append(np.full(len(A) - 1, fi))
        ou.append(np.arange(len(A) - 1))
    quads, yq, qui, ou = map(np.concatenate, (quads, yq, qui, ou))
    pol = shapely.buffer(shapely.polygons(quads), 0)
    mp, my = [], []
    for nd, m in D['NM'].items():
        for a, p in enumerate(m['poly']):
            mp.append(p)
            my.append(m['s'][0][2])
    arbre, arb2 = STRtree(pol), STRtree(mp)
    my = np.array(my)

    def dans(p, y, fi, i, n):
        """le point est-il sur une autre chaussee, ou dans une embouchure ?"""
        pt = shapely.points(p)
        r = np.zeros(len(p), bool)
        a, b = arbre.query(pt, predicate='intersects')
        loin = (qui[b] != fi) | ((np.abs(ou[b] - i[a]) > 4) & (np.abs(ou[b] - i[a]) < n - 5))
        ok = loin & (np.abs(yq[b] - y[a]) < 1.8)
        r[a[ok]] = True
        a, b = arb2.query(pt, predicate='intersects')
        r[a[np.abs(my[b] - y[a]) < 2.5]] = True
        return r
    eff = rep = 0
    for fi, v in enumerate(V):
        n = len(v['p'])
        i = np.arange(n - 1)
        for c, sg, d in (('g', -1, 'lg'), ('d', 1, 'ld')):
            a = v['a' + c]
            bord = lambda e: v['p'] + v['n'] * (sg * (v[d] + e))[:, None]
            # accotement qui mord sur une autre chaussee : on le reduit
            for _ in range(8):
                q = dans(bord(a + .1), v['y'], fi, np.arange(n), n) & (a > 0)
                if not q.any():
                    break
                a[q] = np.maximum(0, np.round((a[q] - .35) / .05) * .05)
            e = bord(a + .05)
            m = np.zeros(n - 1, bool)
            for u in (.15, .5, .85):
                m |= dans(e[:-1] * (1 - u) + e[1:] * u, v['y'][:-1], fi, i, n)
            m &= v['b' + c][:-1] != 0
            v['b' + c][:-1][m] = 0
            eff += int(m.sum())
    # murs des embouchures
    murs = 0
    for nd, m in D['NM'].items():
        S = m['s']
        tete = 0
        for j, q in enumerate(S):
            nxt = S[tete] if q[4] else S[j + 1]
            if q[4]:
                tete = j + 1
            if q[3] == 0:
                continue
            dx, dz = nxt[0] - q[0], nxt[1] - q[1]
            l = math.hypot(dx, dz)
            if l < .02:
                S[j] = q[:3] + (0, q[4])
                continue
            # un point juste derriere le mur (l'interieur est a droite de l'arete)
            ok = 0
            for u in (.25, .5, .75) if l > 1 else (.5,):
                pt = shapely.Point(q[0] + dx * u + dz / l * .18, q[1] + dz * u - dx / l * .18)
                b = arbre.query(pt, predicate='intersects')
                t = (np.abs(yq[b] - q[2]) < 1.8).any()
                if not t:
                    b = arb2.query(pt, predicate='intersects')
                    t = (np.abs(my[b] - q[2]) < 2.5).any()
                ok += bool(t)
            if ok >= (2 if l > 1 else 1):
                S[j] = q[:3] + (0, q[4])
                murs += 1
    # une ouverture doit donner sur du bitume
    for fi, v in enumerate(V):
        n = len(v['p'])
        i = np.arange(n - 1)
        for c, sg, d in (('g', -1, 'lg'), ('d', 1, 'ld')):
            e = v['p'] + v['n'] * (sg * (v[d] + .3))[:, None]
            z = v['b' + c][:-1] == 0
            if not z.any():
                continue
            ok = np.zeros(n - 1, bool)
            for u in (.1, .5, .9):
                ok |= dans(e[:-1] * (1 - u) + e[1:] * u, v['y'][:-1], fi, i, n)
            m = z & ~ok
            # garde l'ouverture si elle jouxte une embouchure (pointe des coins ronds : leur mur ferme)
            pres = np.zeros(n - 1, bool)
            if m.any():
                pt = shapely.points((e[:-1] + e[1:])[m] / 2)
                a, b = arb2.query(pt, predicate='dwithin', distance=1.6)
                g = np.where(m)[0]
                pres[g[a[np.abs(my[b] - v['y'][g[a]]) < 2.5]]] = True
            m &= ~pres
            v['b' + c][:-1][m] = np.maximum(2, v['o' + c][:-1][m])
            rep += int(m.sum())
    dire('bords effaces dans une autre chaussee :', eff, ' murs d’embouchure ouverts :', murs, ' ouvertures refermees :', rep)
    D['quads'] = (pol, yq, qui, ou)


def drapeaux(D):
    F, V = D['F'], D['V']
    for v in V:
        f = F[v['fil']]
        i = v['i']
        dr = np.where(f['niv'][i] < 0, fil.TUNNEL, 0) | np.where(f['pont'][i], fil.PONT, 0) | np.where(f['ville'][i], fil.VILLE, 0)
        dr |= np.where((f['ville'][i] & (f['imp'][i] <= 5)) | (f['niv'][i] < 0), fil.LUMIERE, 0)
        k = np.abs(f['cb'])
        vue = gauss(fil.maximum_filter1d(k, 91), 8)
        dr |= np.where((vue[i] > 1 / 140) | (v['lg'] + v['ld'] < 6.4), fil.INTERDIT, 0)
        # stationnement : une bande de bitume de plus de 1,8 m a droite de la voie, en ville
        voie = np.where(f['larg'][i] >= 5, 3.1, 2.6)
        st = f['ville'][i] & (v['ld'] > voie + 1.75) & (v['bd'] != 0) & (np.abs(f['cb'][i]) < 1 / 40) & (f['niv'][i] == 0) & ~f['anneau'][i] & ~f['pont'][i]
        st = fil.minimum_filter1d(fil.maximum_filter1d(st.astype(np.uint8), 3), 9) > 0
        st = fil.maximum_filter1d(st.astype(np.uint8), 7) > 0
        dr |= np.where(st & (v['bd'] != 0), fil.STATION, 0)
        v['dr'] = dr


def ecrire(D, sortie=None):
    E, F, V, T, classe = D['E'], D['F'], D['V'], D['T'], D['classe']
    noms, nums, tunnels = [''], [''], []
    rang = lambda l, x: l.index(x) if x in l else (l.append(x), len(l) - 1)[1]
    nodes, posn = {}, []

    def noeud(cle, p, y):
        if cle not in nodes:
            nodes[cle] = len(posn)
            posn.append([float(p[0]), float(p[1]), float(y)])
        return nodes[cle]
    cols = {c: [] for c in ('x', 'z', 'y', 'dv', 'lg', 'ld', 'ag', 'ad', 'bg', 'bd', 'hg', 'hd', 'dr')}
    tr = {c: [] for c in ('nb', 'na', 'nz', 'lo', 'im', 'cl', 'vd', 'vi', 'vm', 'mq', 'rv', 'ru', 'nu', 'tu')}
    idx = [[] for _ in T]
    for v in V:
        for q, r in enumerate(v['refs']):
            for t, _ in r:
                idx[t].append(q)
        if v['ferme']:
            pass
    # position des noeuds : celle de la route qui passe
    place = {}
    for nd, (fi, i) in D['passe'].items():
        v = V[fi]
        q = int(np.argmin(np.hypot(*(v['p'] - F[fi]['P'][i]).T)))
        place[nd] = (v['p'][q], v['y'][q])
    for nd, (fi, b) in D['seuls'].items():
        v = V[fi]
        place[nd] = (v['p'][b], v['y'][b])
    for t, o in enumerate(T):
        v, f = V[o['fil']], F[o['fil']]
        q = np.array(idx[t])
        nom, nu, vd, vi, cl, ann, nv = o['attr']
        envers = not vd
        for b, j in (('na', q[0]), ('nz', q[-1])):
            noeud(o[b], *place.get(o[b], (v['p'][j], v['y'][j])))
        larg = float(np.median(v['lg'][q] + v['ld'][q]))
        if vd and vi:
            pente = (v['y'][q[-1]] - v['y'][q[0]])
            a, b = (1, 1) if nv < 3 or larg < 9 else (2, 1) if pente >= 0 else (1, 2)
            if nv >= 4 and larg > 12:
                a = b = 2
        else:
            a, b = max(1, min(nv if nv != 2 or larg > 5.6 else 1, int(larg / 2.6))), 0
            if ann:
                a = 1
        med = v['i'][q]
        k = np.abs(f['cb'][med])
        serre = float((k > 1 / 140).mean())
        mq = 0 if ann or cl == 'C' or larg < 5.3 or (a + b < 2) else 1
        if mq and a and b:
            mq = 2 if serre > .45 else 1
        c = [('lg', 'ld'), ('ag', 'ad'), ('bg', 'bd'), ('hg', 'hd')]
        w = {x: v[x][q].copy() for x in ('lg', 'ld', 'ag', 'ad', 'bg', 'bd', 'hg', 'hd', 'dr', 'y', 'dv')}
        w['x'], w['z'] = v['p'][q, 0], v['p'][q, 1]
        if envers:
            for x in ('bg', 'bd'):                     # le bord du point i vaut pour l'intervalle suivant
                w[x] = np.append(w[x][:-1][::-1], w[x][0])
            for x in w:
                if x not in ('bg', 'bd'):
                    w[x] = w[x][::-1]
            for x, y in c:
                w[x], w[y] = w[y], w[x]
            w['dv'] = -w['dv']
            a, b = b if b else a, 0
        else:
            for x in ('bg', 'bd'):
                w[x][-1] = w[x][-2]
        if envers:                                     # le stationnement etait note du cote droit du fil
            w['dr'] = w['dr'] & ~fil.STATION
        for x in cols:
            cols[x].append(w[x])
        o['code0'] = t * 2 + (1 if envers else 0)      # code pour aller dans le sens du fil
        tr['nb'].append(len(q))
        na, nz = nodes[o['na']], nodes[o['nz']]
        if envers:
            na, nz = nz, na
        tr['na'].append(na)
        tr['nz'].append(nz)
        tr['lo'].append(round(o['long'] * 20))
        tr['im'].append(int(np.median(f['imp'][med])) + (1 if cl == 'C' else 0))
        tr['cl'].append('ABC'.index(cl))
        tr['vd'].append(a)
        tr['vi'].append(b)
        tr['vm'].append(int(np.median(f['vm'][med])))
        tr['mq'].append(mq)
        tr['rv'].append(0 if int(np.median(f['imp'][med])) <= 2 else 1)
        tr['ru'].append(rang(noms, joli(nom)))
        tr['nu'].append(rang(nums, nu))
        tu = 0
        if (w['dr'] & fil.TUNNEL).any():
            tun = np.where(f['niv'] < 0)[0]
            m = int(np.median(med[(v['dr'][q] & fil.TUNNEL) > 0]))
            a0, z0 = m, m
            while a0 > 0 and f['niv'][a0 - 1] < 0:
                a0 -= 1
            while z0 < f['n'] - 1 and f['niv'][z0 + 1] < 0:
                z0 += 1
            cle = (o['fil'], a0)
            for j, x in enumerate(tunnels):
                if x['cle'] == cle:
                    tu = j + 1
            if not tu:
                ks = [E[k]['p']['nom_collaboratif_gauche'] or '' for k in set(f['ke'][a0:z0 + 1])]
                nt = next((joli(x) for x in ks if 'TUNNEL' in x), '')
                tunnels.append({'cle': cle, 'nom': nt or ('Tunnel' if z0 - a0 > 45 else 'Passage couvert'), 'long': z0 - a0, 'x': float(f['P'][(a0 + z0) // 2, 0]), 'z': float(f['P'][(a0 + z0) // 2, 1])})
                tu = len(tunnels)
        tr['tu'].append(tu)
    # genre des noeuds
    deg, ann, impn = collections.Counter(), collections.Counter(), collections.defaultdict(list)
    for t in range(len(T)):
        for b in ('na', 'nz'):
            deg[tr[b][t]] += 1
            ann[tr[b][t]] += T[t]['attr'][5]
            impn[tr[b][t]].append((tr['im'][t], T[t]['attr'][4]))
    inv = {v: k for k, v in nodes.items()}
    ouverts = {D['rac'][D['P'][q]] for q in ('quai',)}
    ng = []
    for n in range(len(posn)):
        if deg[n] == 1:
            ng.append(0 if inv[n] in ouverts else 5)
        elif ann[n]:
            ng.append(2)
        elif deg[n] == 2:
            ng.append(0)
        else:
            l = sorted(impn[n])
            v = V[D['passe'][inv[n]][0]]
            ville = F[v['fil']]['ville'][D['passe'][inv[n]][1]]
            gros = sum(1 for a, c in l if a <= 4 and c != 'C')
            ng.append(3 if ville and gros >= 3 and l[0][0] <= 3 else 4 if l[-1][0] - l[0][0] >= 2 or not ville else 1)
    P = {k: np.concatenate(v) for k, v in cols.items()}
    q = lambda v, base: np.round((np.asarray(v) - base) * 256).astype(int)
    u8 = lambda v: np.clip(np.round(v), 0, 255).astype(np.uint8)
    xs, zs = q(P['x'], X0), q(P['z'], Z0)
    pn = np.array(posn)
    nx, nz = q(pn[:, 0], X0), q(pn[:, 1], Z0)
    np_, nt, px, pz, py, pb, pi = [], [], [], [], [], [], []
    for n in range(len(posn)):
        m = D['NM'].get(inv[n])
        if not m:
            np_.append(0)
            nt.append(0)
            continue
        np_.append(len(m['s']))
        nt.append(len(m['t']))
        for x, z, y, b, fin in m['s']:
            px.append(round((x - posn[n][0]) * 20))
            pz.append(round((z - posn[n][1]) * 20))
            py.append(round((y - posn[n][2]) * 100))
            pb.append(b + (128 if fin else 0))
        for a in m['t']:
            pi += a
    u16 = lambda v: np.asarray(v).astype(np.uint16)
    sec = [('xm', u16(xs >> 8), 0), ('zm', u16(zs >> 8), 0), ('xf', (xs & 255).astype(np.uint8), 0), ('zf', (zs & 255).astype(np.uint8), 0),
           ('y', u16(np.round((P['y'] + 10) * 100)), 0), ('dv', u8(P['dv'] * 1000 + 128), 0)]
    sec += [(c, u8(P[c] * 20), 0) for c in ('lg', 'ld', 'ag', 'ad')]
    sec += [(c, u8(P[c]), 0) for c in ('bg', 'bd')]
    sec += [(c, u8(P[c] * 4 + 128), 0) for c in ('hg', 'hd')]
    sec += [('dr', u8(P['dr']), 0)]
    sec += [(c, u16(tr[c]), 0) for c in ('nb', 'na', 'nz', 'lo', 'ru')]
    sec += [(c, u8(np.array(tr[c])), 0) for c in ('im', 'cl', 'vd', 'vi', 'vm', 'mq', 'rv', 'nu', 'tu')]
    sec += [('nxm', u16(nx >> 8), 0), ('nzm', u16(nz >> 8), 0), ('nxf', (nx & 255).astype(np.uint8), 0), ('nzf', (nz & 255).astype(np.uint8), 0),
            ('ny', u16(np.round((pn[:, 2] + 10) * 100)), 0), ('ng', u8(np.array(ng)), 0), ('np', u8(np.array(np_)), 0), ('nt', u8(np.array(nt)), 0),
            ('px', np.array(px, np.int16), 0), ('pz', np.array(pz, np.int16), 0), ('py', np.array(py, np.int16), 0), ('pb', np.array(pb, np.uint8), 0), ('pi', np.array(pi, np.uint8), 0)]
    chemin = os.path.join(DST, 'reseau.bin')
    o = paquet(chemin, {'version': 1, 'points': len(xs), 'troncons': len(T), 'noeuds': len(posn)}, sec)
    dire('reseau.bin', o, 'octets', len(xs), 'points', len(T), 'troncons', len(posn), 'noeuds', collections.Counter(ng))
    D.update(noms=noms, nums=nums, tunnels=tunnels, nodes=nodes, posn=posn, tr=tr, ng=ng, cols=P)
    return D


def itineraires(D):
    """codes des troncons pour chaque itineraire, dans les deux sens"""
    F, T = D['F'], D['T']
    par = collections.defaultdict(list)
    for t, o in enumerate(T):
        par[o['fil']].append((o['i'][0], o['i'][1], t))
    ou = {}
    for fi, f in enumerate(F):
        for r, (k, s) in enumerate(f['k']):
            m = (f['noeuds'][r][0] + f['noeuds'][r + 1][0]) / 2
            t = next((t for a, b, t in par[fi] if a <= m <= b), None)
            if t is None:
                t = min(par[fi], key=lambda q: min(abs(q[0] - m), abs(q[1] - m)))[2]
            ou[k] = (t, s)
    out = []

    def codes(l):
        r = []
        for k, s in l:
            if k not in ou:
                continue                               # troncon contracte
            t, s0 = ou[k]
            c = T[t]['code0'] ^ (0 if s == s0 else 1)
            # tous les morceaux du fil entre deux troncons (decoupes ville, longueur)
            if r and r[-1] == c:
                continue
            r.append(c)
        return combler(D, r)
    for i in D['itin']:
        a, b = codes(i['aller']), codes(i['retour'])
        inverse = [c ^ 1 for c in a[::-1]]
        o = {'id': i['id'], 'nom': i['nom'], 'sens': 0, 'troncons': a, 'long': round(sum(T[c >> 1]['long'] for c in a), 1)}
        if b != inverse:
            o['retour'] = b
        out.append(o)
    N = Reseau()
    for o in out:                                      # le plus court chemin y demandait un demi-tour sur place
        if o['id'] in SANS_DEMI_TOUR:
            a, b = (trace(N, v) for v in SANS_DEMI_TOUR[o['id']])
            o['troncons'], o['long'] = a, round(sum(T[c >> 1]['long'] for c in a), 1)
            o.pop('retour', None)
            if b != [c ^ 1 for c in a[::-1]]:
                o['retour'] = b
    return out


# trajets repris a la main : au nez de ces fourches (160 degres, 3 m de rayon) aucune voiture ne tourne d'un seul coup. Points x, z ; aller, retour
SANS_DEMI_TOUR = {'boron': (((7932, -5660), (7983, -4317)), ((7983, -4317), (7932, -5660))),
                  'rade': (((7932, -5660), (8575, -5399), (8700, -5250), (8623, -5012)), ((8623, -5012), (8700, -5250), (8490, -5244)))}


def trace(N, points, maxi=152):
    """codes du plus court chemin par ces points sur les routes livrees (classes A et B), sans virage de plus de `maxi` degres"""
    R = N.R
    deb = lambda c: int(R['nz' if c & 1 else 'na'][c >> 1])
    fin = lambda c: int(R['na' if c & 1 else 'nz'][c >> 1])
    ok = lambda c: R['vi' if c & 1 else 'vd'][c >> 1] and R['cl'][c >> 1] < 2
    sort = collections.defaultdict(list)
    for c in range(2 * N.nt):
        if ok(c):
            sort[deb(c)].append(c)

    def cap(c, bout):
        q = N.points([c])[0]
        m = min(len(q) - 1, max(1, int(round(9 / (N.lo[c >> 1] / (len(q) - 1))))))
        v = N.p[q[-1]] - N.p[q[-1 - m]] if bout else N.p[q[m]] - N.p[q[0]]
        return math.degrees(math.atan2(v[1], v[0]))

    def pres(x, z):
        d = np.hypot(N.p[:, 0] - x, N.p[:, 1] - z)
        for i in np.argsort(d):
            t = int(np.searchsorted(N.deb, i, side='right') - 1)
            if R['cl'][t] < 2:
                return t
    r = []
    for a, z in zip(points, points[1:]):
        ta, tz = pres(*a), pres(*z)
        tas = [(0, (c,)) for c in ([r[-1]] if r else [2 * ta, 2 * ta + 1]) if ok(c)]
        vus = set()
        while tas:
            v, l = heapq.heappop(tas)
            c = l[-1]
            if c in vus:
                continue
            vus.add(c)
            if c >> 1 == tz:
                r = r[:-1] + list(l)
                break
            for s in sort[fin(c)]:
                g = abs((cap(s, 0) - cap(c, 1) + 180) % 360 - 180)
                if s >> 1 != c >> 1 and s not in vus and g <= maxi:
                    heapq.heappush(tas, (v + N.lo[s >> 1] + (60 if g > 110 else 0), l + (s,)))
        else:
            raise SystemExit('pas de trace de %s a %s' % (a, z))
    return r


def combler(D, r):
    """insere les morceaux manquants entre deux codes d'un meme fil"""
    T, tr = D['T'], D['tr']
    deb = lambda c: tr['nz'][c >> 1] if c & 1 else tr['na'][c >> 1]
    fin = lambda c: tr['na'][c >> 1] if c & 1 else tr['nz'][c >> 1]
    sort = collections.defaultdict(list)
    for t in range(len(T)):
        for c in (t * 2, t * 2 + 1):
            if (tr['vi'] if c & 1 else tr['vd'])[t]:
                sort[deb(c)].append(c)
    o = r[:1]
    for c in r[1:]:
        if fin(o[-1]) != deb(c):
            # petite recherche en largeur, sur le meme fil d'abord
            vus, file, ok = {fin(o[-1]): None}, [fin(o[-1])], False
            while file and not ok:
                n = file.pop(0)
                for q in sort[n]:
                    if fin(q) not in vus:
                        vus[fin(q)] = (n, q)
                        file.append(fin(q))
                        if fin(q) == deb(c):
                            ok = True
                if len(vus) > 4000:
                    break
            if not ok:
                raise SystemExit('itineraire coupe entre %s et %s' % (o[-1], c))
            n, l = deb(c), []
            while vus[n]:
                l.append(vus[n][1])
                n = vus[n][0]
            o += l[::-1]
        o.append(c)
    return o


if __name__ == '__main__':
    travail = sys.argv[1]
    quoi = sys.argv[2] if len(sys.argv) > 2 else 'tout'
    pic = os.path.join(travail, 'corniche', 'reseau.pkl')
    ret = retouches()
    if quoi == 'choix':
        E, N, P, classe, itin = choix.reseau(travail, ret)
        t = choix.tuiles(E, classe, 110)
        json.dump(t, open(os.path.join(travail, 'corniche', 'tuiles.json'), 'w'))
        dire(len(t), 'tuiles')
        raise SystemExit
    if quoi == 'itineraires':                          # les routes ne changent pas : on refait seulement les suites de codes
        with open(pic, 'rb') as fp:                    # ecrit par ce script, sur cette machine
            D = pickle.load(fp)
        with open(os.path.join(travail, 'corniche', 'itineraires.json'), 'w') as fp:
            json.dump(itineraires(D), fp)
        raise SystemExit
    if quoi == 'tout':
        memo = os.path.join(travail, 'corniche', 'fusions.json')     # ce que les passages precedents ont deja trouve
        m = lire_json(memo) if os.path.exists(memo) else {}
        contr, exclus = set(ret.get('contracter', [])) | set(m.get('contr', [])), set(m.get('exclus', []))
        for _ in range(8):
            D = geometrie(travail, ret, contr, exclus)
            decouper(D)
            plus = trop_pres(D)
            hors = set()
            if not plus:
                bordures(D)
                mailles(D)
                hors = superflus(D)
            dire('carrefours a fondre :', len(plus), ' liens superflus :', len(hors))
            contr |= plus
            exclus |= hors
            with open(memo, 'w') as fp:
                json.dump({'contr': sorted(contr), 'exclus': sorted(exclus)}, fp)
            if not plus and not hors:
                break
        etancher(D)
        drapeaux(D)
        ecrire(D)
        D['itins'] = itineraires(D)
        json.dump(D['itins'], open(os.path.join(travail, 'corniche', 'itineraires.json'), 'w'))
        for k in ('src', 'bat', 'murs', 'quads'):
            D.pop(k, None)
        with open(pic, 'wb') as fp:
            pickle.dump(D, fp)
        dire('fini')
