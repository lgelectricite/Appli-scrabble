"""
Corniche — sculpture des carrosseries : tout ce qui sert à dessiner une voiture par ses courbes, puis à en tirer un maillage léger.

Principe
--------
Une caisse est l'ensemble des points où F(x, y, z) < 0. F s'assemble comme le ferait un styliste : une silhouette de profil (fermée), une largeur
qui dépend de la hauteur et de la longueur, un dessus bombé, une cabine posée dessus, puis des creux et des bosses (passages de roue, ailes, prises
d'air). Les courbes sont des B-splines cubiques données par leur polygone de contrôle : elles ne peuvent pas onduler, et leurs reflets non plus.

    silhouette, tables    trace(), table2(), Grille      courbes et surfaces de contrôle, lues par interpolation cubique
    assemblage            smax(), smin(), creux()        raccords à courbure continue (jamais d'arc de cercle collé : le reflet y casserait)
    maillage              mailler()                      6 mm partout, sommets ramenés exactement sur F = 0
    découpe               couper()                       les frontières de matière (vitres, phares, calandre) deviennent de vraies arêtes
    réduction             simplifier()                   geo.cpp : garde des sommets de la surface, avec leur normale exacte
    contrôle              Vue().rendre()                 aperçu en quelques secondes ; decor=1 : bandes, pour voir la moindre bosse

Repère : mètres, x à droite, y en haut, z vers l'arrière (nez vers −z) ; origine au sol, au milieu des essieux. On ne sculpte que x ≥ 0.
"""
import ctypes, math, os, subprocess, tempfile
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

ICI = os.path.dirname(os.path.abspath(__file__))
TRAVAIL = os.environ.get('VOITURES', os.path.join(tempfile.gettempdir(), 'corniche-voitures'))
rad = math.radians


# ===================================================================== calculs lourds
def _lib():
    os.makedirs(TRAVAIL, exist_ok=True); src, so = os.path.join(ICI, 'geo.cpp'), os.path.join(TRAVAIL, 'geo.so')
    if not os.path.exists(so) or os.path.getmtime(so) < os.path.getmtime(src):
        subprocess.check_call(['g++', '-O3', '-march=native', '-shared', '-fPIC', '-fopenmp', '-std=c++17', src, '-o', so + '.%d' % os.getpid()]); os.replace(so + '.%d' % os.getpid(), so)
    return ctypes.CDLL(so)


LIB = _lib()
_f, _d, _i = np.float32, np.float64, np.int32


def _p(a): return a.ctypes.data_as(ctypes.c_void_p)


# ===================================================================== courbes
def _base(u):
    return np.stack([(1 - u) ** 3, 3 * u ** 3 - 6 * u ** 2 + 4, -3 * u ** 3 + 3 * u ** 2 + 3 * u + 1, u ** 3], -1) / 6


def bspline(P, n=24, ferme=False):
    """B-spline cubique uniforme de polygone P (N × k), n points par segment ; ouverte : passe par les deux bouts"""
    P = np.asarray(P, float); u = np.arange(n) / n; B = _base(u)
    if ferme:
        N = len(P); return np.concatenate([B @ P[[(i - 1) % N, i, (i + 1) % N, (i + 2) % N]] for i in range(N)])
    Q = np.concatenate([[2 * P[0] - P[1]], P, [2 * P[-1] - P[-2]]]); return np.concatenate([B @ Q[i:i + 4] for i in range(len(Q) - 3)] + [P[-1:]])


def trace(pts, n=24, ferme=True):
    """polygone de contrôle dont un point (a, b, m) compte m fois : m = 2 coin serré, m = 3 arête"""
    P = []
    for p in pts: P += [p[:2]] * int(p[2] if len(p) > 2 else 1)
    return bspline(P, n, ferme)


def courbe(pts, n=40):
    """fonction lisse y(z) d'après son polygone de contrôle ; prolongée à plat"""
    c = bspline([(p[0], p[1]) for p in pts], n); return lambda z: np.interp(z, c[:, 0], c[:, 1])


class Grille:
    """fonction de deux variables tabulée, lue par interpolation cubique (dérivées continues)"""
    def __init__(s, u0, v0, pas, val):
        s.u0, s.v0, s.pas, s.c = u0, v0, pas, ndimage.spline_filter(np.asarray(val, float), order=3, mode='nearest').astype(_f)

    def __call__(s, u, v):
        return ndimage.map_coordinates(s.c, [(np.asarray(u, float) - s.u0) / s.pas, (np.asarray(v, float) - s.v0) / s.pas], order=3, mode='nearest', prefilter=False)


def table2(us, vs, C, pas=0.01, n=24):
    """surface de contrôle : C[j][i] à la hauteur vs[j] et à l'abscisse us[i] → fonction (u, v)"""
    C = np.asarray(C, float); assert C.shape == (len(vs), len(us)), C.shape
    I = np.eye(len(us)); J = np.eye(len(vs)); Bu, Bv = bspline(I, n), bspline(J, n); u, v = Bu @ np.asarray(us, float), Bv @ np.asarray(vs, float); G = Bv @ C @ Bu.T
    U, V = np.arange(us[0], us[-1] + pas / 2, pas), np.arange(vs[0], vs[-1] + pas / 2, pas)
    H = np.stack([np.interp(U, u, g) for g in G]); H = np.stack([np.interp(V, v, h) for h in H.T]); return Grille(U[0], V[0], pas, H)


def dist_poly(P, Q, ferme=True):
    """distance signée (négative dedans) des points Q (M × 2) au polygone fin P ; ouvert : distance simple"""
    P = np.asarray(P, float); Q = np.asarray(Q, float)
    if ferme and np.linalg.norm(P[0] - P[-1]) < 1e-9: P = P[:-1]
    A = P if ferme else P[:-1]; B = np.roll(P, -1, 0) if ferme else P[1:]; best = np.full(len(Q), 1e9); sg = np.zeros(len(Q), bool)
    arb = cKDTree(P); _, k = arb.query(Q); N = len(P)
    for d in (-2, -1, 0, 1):
        i = (k + d) % len(A) if ferme else np.clip(k + d, 0, len(A) - 1); a, b = A[i], B[i]; e = b - a; w = Q - a; t = np.clip((w * e).sum(1) / np.maximum((e * e).sum(1), 1e-18), 0, 1); q = np.hypot(*(w - e * t[:, None]).T); best = np.minimum(best, q)
    if not ferme: return best
    x, y = Q[:, 0], Q[:, 1]; dedans = np.zeros(len(Q), bool)
    for k in range(0, len(Q), 200000):
        X, Y = x[k:k + 200000], y[k:k + 200000]; r = np.zeros(len(X), bool)
        for a, b in zip(A, B):
            if a[1] == b[1]: continue
            m = (Y >= min(a[1], b[1])) & (Y < max(a[1], b[1]))
            if m.any(): r[m] ^= X[m] < a[0] + (Y[m] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
        dedans[k:k + 200000] = r
    return np.where(dedans, -best, best)


def grille_dist(P, marge=0.35, pas=0.006):
    P = np.asarray(P, float); a, b = P.min(0) - marge, P.max(0) + marge; U, V = np.arange(a[0], b[0], pas), np.arange(a[1], b[1], pas)
    q = np.stack(np.meshgrid(U, V, indexing='ij'), -1).reshape(-1, 2); return Grille(U[0], V[0], pas, dist_poly(P, q).reshape(len(U), len(V)))


# ===================================================================== assemblage
def smax(a, b, k):
    """le plus grand des deux, raccord à courbure continue de largeur k"""
    k = np.maximum(k, 1e-5); h = np.maximum(k - np.abs(a - b), 0) / k; return np.maximum(a, b) + h * h * h * k / 6


def smin(a, b, k): return -smax(-a, -b, k)


def marche(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1); return t * t * t * (t * (6 * t - 15) + 10)


def bosse(v, l): return np.exp(-(v / l) ** 2)


def absr(v, r):
    """valeur absolue à pointe arrondie : une arête de carrosserie de rayon ≈ r"""
    return np.sqrt(v * v + r * r) - r


# ===================================================================== maillage
def gradient(F, P, e=0.0012):
    g = np.empty_like(P)
    for k in range(3):
        d = np.zeros(3); d[k] = e; g[:, k] = (F(P + d) - F(P - d)) / (2 * e)
    return g


def unitaire(g): return g / np.maximum(np.linalg.norm(g, axis=1), 1e-12)[:, None]


def poser(F, P, tours=3, dmax=0.012):
    """ramène les points sur F = 0 en suivant la pente"""
    for _ in range(tours):
        g = gradient(F, P); f = F(P); d = -(f / np.maximum((g * g).sum(1), 0.05))[:, None] * g; l = np.linalg.norm(d, axis=1); P = P + d * np.minimum(1, dmax / np.maximum(l, 1e-9))[:, None]
    return P


def mailler(F, a, b, h=0.006, gros=4, marge=2.6):
    """nappe de cubes : grille fine seulement là où la surface passe ; rend (sommets, triangles), faces tournées vers F > 0"""
    a, b = np.asarray(a, float), np.asarray(b, float); H = h * gros; n = np.ceil((b - a) / H).astype(int); ax = [a[k] + H * (np.arange(n[k]) + 0.5) for k in range(3)]
    c = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3); f = np.concatenate([F(q) for q in np.array_split(c, max(1, len(c) // 400000))])
    G = np.repeat(np.repeat(np.repeat(np.where(f < 0, -1, 1).astype(_f).reshape(n), gros, 0), gros, 1), gros, 2); prox = np.where((np.abs(f) < H * marge).reshape(n))
    B = np.stack(prox, 1); o = np.stack(np.meshgrid(*[np.arange(gros)] * 3, indexing='ij'), -1).reshape(-1, 3)
    for bl in np.array_split(B, max(1, len(B) // 6000)):
        i = (bl[:, None] * gros + o[None]).reshape(-1, 3); G[i[:, 0], i[:, 1], i[:, 2]] = F(a + (i + 0.5) * h)
    s = G < 0; N = np.array(G.shape); vide = np.zeros(N - 1, bool)
    tout = np.ones(N - 1, bool); rien = np.ones(N - 1, bool)
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1): q = s[dx:N[0] - 1 + dx, dy:N[1] - 1 + dy, dz:N[2] - 1 + dz]; tout &= q; rien &= ~q
    act = ~(tout | rien); idx = np.full(N - 1, -1, np.int64); cel = np.stack(np.where(act), 1); idx[act] = np.arange(len(cel))
    som, cpt = np.zeros((len(cel), 3)), np.zeros(len(cel)); quads = []
    for axe in range(3):
        d = np.zeros(3, int); d[axe] = 1; u, v = (axe + 1) % 3, (axe + 2) % 3
        s0 = s[tuple(slice(0, N[k] - d[k]) for k in range(3))]; s1 = s[tuple(slice(d[k], N[k]) for k in range(3))]; e = np.stack(np.where(s0 != s1), 1)
        g0 = G[tuple(e.T)]; g1 = G[tuple((e + d).T)]; t = g0 / (g0 - g1); p = e.astype(float); p[:, axe] += t; coin = []
        for du, dv in ((0, 0), (-1, 0), (-1, -1), (0, -1)):
            q = e.copy(); q[:, u] += du; q[:, v] += dv; ok = ((q >= 0) & (q < N - 1)).all(1); k = np.full(len(q), -1, np.int64); k[ok] = idx[tuple(q[ok].T)]; coin.append(k); m = k >= 0; np.add.at(som, k[m], p[m]); np.add.at(cpt, k[m], 1)
        coin = np.stack(coin, 1); ok = (coin >= 0).all(1); inv = (g0 < 0)[ok]; coin = coin[ok]; coin[~inv] = coin[~inv][:, ::-1]; quads.append(coin)
    V = a + (som / np.maximum(cpt, 1)[:, None] + 0.5) * h; Q = np.concatenate(quads)
    d0, d1 = np.linalg.norm(V[Q[:, 0]] - V[Q[:, 2]], axis=1), np.linalg.norm(V[Q[:, 1]] - V[Q[:, 3]], axis=1); m = (d0 <= d1)[:, None]
    T = np.concatenate([np.where(m, Q[:, [0, 1, 2]], Q[:, [0, 1, 3]]), np.where(m, Q[:, [0, 2, 3]], Q[:, [1, 2, 3]])]); return V, T


def compacter(V, T, *plus):
    u, i = np.unique(T, return_inverse=True); return (V[u], i.reshape(T.shape)) + tuple(p[u] for p in plus)


def couper(V, T, L, g, snap=0.14):
    """fait passer des arêtes par la ligne g = 0 (g : fonction des points) ; rend V, T, L et la valeur de g par sommet, nulle sur la ligne"""
    V = V.copy(); G = g(V); E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); a, b = G[E[:, 0]], G[E[:, 1]]; m = a * b < 0; e = E[m]; t = a[m] / (a[m] - b[m])
    z = np.zeros(len(V), bool); z[e[t < snap, 0]] = True; z[e[t > 1 - snap, 1]] = True
    for k, w in ((0, t < snap), (1, t > 1 - snap)):
        q = e[w]; tt = t[w][:, None]; V[q[:, k]] = V[q[:, 0]] * (1 - tt) + V[q[:, 1]] * tt
    G = np.where(z, 0.0, G); a, b = G[E[:, 0]], G[E[:, 1]]; m = a * b < 0
    if not m.any(): return V, T, L, G
    e = np.sort(E[m], 1); cle = e[:, 0] * len(V) + e[:, 1]; u = np.unique(cle); i, j = u // len(V), u % len(V); t = (G[i] / (G[i] - G[j]))[:, None]; nV = np.concatenate([V, V[i] * (1 - t) + V[j] * t]); nG = np.concatenate([G, np.zeros(len(u))]); n0 = len(V)
    def neuf(p, q): lo, hi = np.minimum(p, q), np.maximum(p, q); return n0 + np.searchsorted(u, lo * n0 + hi)
    s = np.sign(G[T]).astype(int); x = np.stack([s[:, k] * s[:, (k + 1) % 3] < 0 for k in range(3)], 1); nx = x.sum(1); Ts, Ls = [T[nx == 0]], [L[nx == 0]]
    for k in range(3):        # une seule arête coupée : le sommet d'en face est sur la ligne
        w = (nx == 1) & x[:, k]; A, B, C = T[w, k], T[w, (k + 1) % 3], T[w, (k + 2) % 3]
        if len(A): M = neuf(A, B); Ts += [np.stack([A, M, C], 1), np.stack([M, B, C], 1)]; Ls += [L[w]] * 2
        w = (nx == 2) & ~x[:, k]; A, B, C = T[w, k], T[w, (k + 1) % 3], T[w, (k + 2) % 3]        # A et B du même côté, C de l'autre
        if len(A): P, Q = neuf(B, C), neuf(C, A); Ts += [np.stack([A, B, P], 1), np.stack([A, P, Q], 1), np.stack([Q, P, C], 1)]; Ls += [L[w]] * 3
    return nV, np.concatenate(Ts), np.concatenate(Ls), nG


def etiqueter(V, T, L, g, nom, F=None):
    """découpe le long de g = 0 puis donne l'étiquette nom à ce qui est dedans (g < 0)"""
    V, T, L, G = couper(V, T, L, g); d = G[T].sum(1) < 0; L = L.copy(); L[d] = nom
    if F is not None: m = np.abs(G) < 1e-9; V[m] = poser(F, V[m], 2)
    return V, T, L


def simplifier(V, T, L, N, cible, poids_n=0.10, bord=30.0, erreur=1e9, poids=None, accord=0.2):
    LIB.souplesse(ctypes.c_double(accord)); V = np.ascontiguousarray(V, _d); N = np.ascontiguousarray(N, _d); T = np.ascontiguousarray(T, _i).copy(); L = np.ascontiguousarray(L, _i).copy(); w = None if poids is None else np.ascontiguousarray(poids, _d)
    n = LIB.simplifier(len(V), _p(V), _p(N), len(T), _p(T), _p(L), int(cible), ctypes.c_double(erreur), ctypes.c_double(poids_n), ctypes.c_double(bord), None if w is None else _p(w)); return T[:n].astype(np.int64), L[:n].astype(np.int64)


def normales(V, T):
    n = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); N = np.zeros_like(V)
    for k in range(3): np.add.at(N, T[:, k], n)
    return unitaire(N)


def occulter(tris, P, N, rayons=96, dmax=2.5, sol=0.0, avance=0.004):
    t = np.ascontiguousarray(tris, _f).reshape(-1, 9); P = np.ascontiguousarray(P, _f); N = np.ascontiguousarray(N, _f); o = np.zeros(len(P), _f)
    LIB.occulter(len(t), _p(t), len(P), _p(P), _p(N), rayons, ctypes.c_float(dmax), ctypes.c_float(-99 if sol is None else sol), ctypes.c_float(avance), _p(o)); return o


def toucher(tris, P, Dr, dmax=9.0):
    t = np.ascontiguousarray(tris, _f).reshape(-1, 9); P = np.ascontiguousarray(P, _f); Dr = np.ascontiguousarray(Dr, _f); o = np.zeros(len(P), _f)
    LIB.toucher(len(t), _p(t), len(P), _p(P), _p(Dr), ctypes.c_float(dmax), _p(o)); return o


def arrondi(pts, r, n=5, ferme=True):
    """polygone dont chaque coin est arrondi (rayon commun, ou troisième valeur du point)"""
    out = []; N = len(pts)
    for i in range(N):
        p, a, b = [np.asarray(pts[k % N][:2], float) for k in (i, i - 1, i + 1)]; ri = pts[i][2] if len(pts[i]) > 2 else r
        if not ferme and i in (0, N - 1) or ri <= 0: out.append(p); continue
        la, lb = np.linalg.norm(a - p), np.linalg.norm(b - p); u, v = (a - p) / la, (b - p) / lb; t = math.acos(np.clip(u @ v, -1, 1)); d = min(ri / max(math.tan(t / 2), 1e-6), la * 0.49, lb * 0.49)
        for k in range(n + 1): q = k / n; out.append((1 - q) ** 2 * (p + u * d) + 2 * q * (1 - q) * p + q * q * (p + v * d))
    return np.array(out)


def dense(P, pas=0.01, ferme=True):
    """rééchantillonne une ligne brisée à pas constant"""
    P = np.asarray(P, float); P = np.concatenate([P, P[:1]]) if ferme else P; s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); n = max(2, int(round(s[-1] / pas)) + 1); t = np.linspace(0, s[-1], n); Q = np.stack([np.interp(t, s, P[:, k]) for k in range(P.shape[1])], 1); return Q[:-1] if ferme else Q


def percer(F, P, axe, sens, loin=1.3, pas=0.02):
    """premier point de la surface rencontré en venant de l'infini le long d'un axe (sens : direction du regard) ; P : points, la coordonnée axe est ignorée"""
    P = np.array(P, float); P[:, axe] = -sens * loin; reste = np.ones(len(P), bool)
    for _ in range(int(2 * loin / pas)):
        f = F(P); reste &= f > 0
        if not reste.any(): break
        P[reste, axe] += sens * pas
    a, b = P[:, axe] - sens * pas, P[:, axe].copy()
    for _ in range(14): m = (a + b) / 2; Q = P.copy(); Q[:, axe] = m; d = F(Q) > 0; a, b = np.where(d, m, a), np.where(d, b, m)
    P[:, axe] = (a + b) / 2; return P


# ===================================================================== aperçu
class Vue:
    """aperçu rapide : tris (M × 3 × 3), nors (M × 3 × 3), lab (M), mats {étiquette: (r, v, b, métal, vernis, rugosité, éclat, verre)}"""
    def __init__(s, tris, nors, lab, mats, ao=None):
        k = max(max(mats), int(lab.max())) + 1; m = np.zeros((k, 8), _f); m[:, :3] = 0.5
        for i, v in mats.items(): m[i, :len(v)] = v
        s.t, s.n, s.l, s.m, s.ao = np.ascontiguousarray(tris, _f), np.ascontiguousarray(nors, _f), np.ascontiguousarray(lab, _i), m, None if ao is None else np.ascontiguousarray(ao, _f)

    def rendre(s, oeil, cible, fov=24, L=960, H=540, spp=4, soleil=(-0.55, 0.52, -0.65), decor=0, expo=1.0):
        o, c = np.asarray(oeil, float), np.asarray(cible, float); av = unitaire((c - o)[None])[0]; dr = unitaire(np.cross(av, (0, 1, 0))[None])[0]; ha = np.cross(dr, av); cam = np.concatenate([o, dr, ha, av]).astype(_f); S = unitaire(np.array([soleil], float))[0].astype(_f); im = np.zeros((H, L, 3), _f)
        LIB.rendre(len(s.t), _p(s.t), _p(s.n), _p(s.l), _p(s.m), _p(cam), ctypes.c_float(math.tan(rad(fov) / 2)), L, H, spp, _p(S), decor, None if s.ao is None else _p(s.ao), _p(im))
        x = im * expo * 0.85; x = np.clip((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1); return (np.where(x < 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055) * 255 + 0.5).astype(np.uint8)
