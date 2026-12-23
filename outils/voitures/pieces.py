"""
Corniche — pièces communes aux voitures : lots de triangles, roues, optiques, sièges, rétroviseurs, baguettes.
Un lot = un morceau rigide d'une seule pièce mobile, avec une matière par triangle. Tout est dessiné pour le côté droit ; « miroir » le recopie à gauche.
"""
import math
import numpy as np
from forme import *

# matières : numéro lu par le nuanceur de js/sim/voiture-modeles.js, et couleur d'aperçu (r, v, b, métal, vernis, rugosité, éclat, verre)
MATIERES = {
    'peinture': (0, (0.93, 0.60, 0.04, 0, 1)), 'peinture2': (1, (0.80, 0.78, 0.72, 0, 1)), 'laque': (2, (0.012, 0.013, 0.015, 0, 1)), 'plastique': (3, (0.035, 0.036, 0.038, 0, 0.12)),
    'chrome': (4, (0.86, 0.87, 0.88, 1, 0.9)), 'jante': (5, (0.62, 0.63, 0.65, 1, 0.6)), 'jante2': (6, (0.05, 0.052, 0.056, 0.4, 0.8)), 'pneu': (7, (0.022, 0.022, 0.023, 0, 0.05)),
    'disque': (8, (0.35, 0.34, 0.33, 1, 0.2)), 'etrier': (9, (0.45, 0.03, 0.02, 0, 0.7)), 'dessous': (10, (0.018, 0.018, 0.019, 0, 0)), 'cabine': (11, (0.055, 0.056, 0.06, 0, 0.05)),
    'sellerie': (12, (0.22, 0.13, 0.08, 0, 0.12)), 'reflecteur': (13, (0.75, 0.76, 0.78, 1, 0.9)), 'veilleuse': (14, (0.9, 0.93, 1.0, 0, 0.5, 0, 0.9)), 'projecteur': (15, (0.35, 0.40, 0.46, 0.3, 1)),
    'cligno': (16, (0.85, 0.35, 0.03, 0, 0.8, 0, 0.1)), 'feu': (17, (0.42, 0.012, 0.010, 0, 1, 0, 0.12)), 'plaque': (18, (0.85, 0.85, 0.82, 0, 0.2)), 'grille': (19, (0.014, 0.014, 0.015, 0, 0.3)),
    'peau': (20, (0.55, 0.34, 0.24, 0, 0.05)), 'tissu': (21, (0.10, 0.16, 0.26, 0, 0)), 'toile': (22, (0.05, 0.05, 0.055, 0, 0)), 'bois': (23, (0.24, 0.11, 0.05, 0, 0.7)), 'miroir': (24, (0.8, 0.82, 0.85, 1, 1)),
    'cheveux': (25, (0.05, 0.03, 0.02, 0, 0.05)), 'recul': (26, (0.80, 0.80, 0.80, 0, 0.9)), 'inscription': (27, (0.9, 0.9, 0.9, 0, 0.5)),
    'branche': (28, (0.62, 0.63, 0.65, 1, 0.6)), 'catadioptre': (29, (0.42, 0.012, 0.010, 0, 1)), 'flou': (35, (0.9, 0.9, 0.9, 0, 0, 0, 0, 1)),
    'vitre': (32, (0.78, 0.86, 0.82, 0, 1, 0, 0, 1)), 'fumee': (33, (0.16, 0.17, 0.18, 0, 1, 0, 0, 1)), 'glace': (34, (0.96, 0.97, 0.98, 0, 1, 0, 0, 1)), 'ombre': (99, (1, 0, 1)),
}
M = {k: v[0] for k, v in MATIERES.items()}
APERCU = {v[0]: v[1] for v in MATIERES.values()}


class Lot:
    def __init__(s, nom, V, N, T, L, piece='caisse', miroir=True, uv=None):
        s.nom, s.V, s.N, s.T, s.piece, s.miroir, s.uv = nom, np.asarray(V, float), np.asarray(N, float), np.asarray(T, int).reshape(-1, 3), piece, miroir, uv
        s.L = np.full(len(s.T), M[L]) if isinstance(L, str) else np.asarray(L, int); s.serrer()

    def serrer(s):
        if len(s.T): u, i = np.unique(s.T, return_inverse=True); s.V, s.N, s.T = s.V[u], s.N[u], i.reshape(-1, 3); s.uv = None if s.uv is None else s.uv[u]
        return s

    def bouge(s, m):
        m = np.asarray(m, float); r = m[:3, :3]; s.V = s.V @ r.T + m[:3, 3]; s.N = unitaire(s.N @ np.linalg.inv(r)); 
        if np.linalg.det(r) < 0: s.T = s.T[:, ::-1]
        return s

    def copie(s): return Lot(s.nom, s.V.copy(), s.N.copy(), s.T.copy(), s.L.copy(), s.piece, s.miroir, None if s.uv is None else s.uv.copy())

    def coins(s):
        """triangles et normales, copie du côté gauche comprise (aperçu, occultation)"""
        t, n = s.V[s.T], s.N[s.T]; l = s.L
        if s.miroir: k = np.array([-1, 1, 1]); t = np.concatenate([t, (t * k)[:, ::-1]]); n = np.concatenate([n, (n * k)[:, ::-1]]); l = np.concatenate([l, l])
        return t, n, l


def alleger(q, part, mini=8, poids_n=0.06):
    """même pièce, plus simple : sommets confondus d'abord recousus, puis réduction"""
    cle = np.round(np.concatenate([q.V * 5000, q.N * 6], 1)).astype(int); u, i, inv = np.unique(cle, axis=0, return_index=True, return_inverse=True); T = inv.reshape(-1)[q.T]; k = (T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2]); T, L = T[k], q.L[k]
    T, L = simplifier(q.V[i], T, L, q.N[i], max(mini, int(len(T) * part)), poids_n, bord=4, accord=-0.3); return Lot(q.nom, q.V[i], q.N[i], T, L, q.piece, q.miroir, None if q.uv is None else q.uv[i])


def fondre(nom, lots, piece='caisse', miroir=True):
    V, N, T, L, b = [], [], [], [], 0
    for q in lots: V.append(q.V); N.append(q.N); T.append(q.T + b); L.append(q.L); b += len(q.V)
    return Lot(nom, np.concatenate(V), np.concatenate(N), np.concatenate(T), np.concatenate(L), piece, miroir)


def T3(x=0, y=0, z=0): m = np.eye(4); m[:3, 3] = (x, y, z); return m


def R3(axe, deg):
    a = np.asarray(axe, float); a = a / np.linalg.norm(a); c, s = math.cos(rad(deg)), math.sin(rad(deg)); K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]]); m = np.eye(4); m[:3, :3] = np.eye(3) + s * K + (1 - c) * K @ K; return m


# ===================================================================== formes simples
def nappe(G, mat, nom='nappe', boucle=False, inverse=False, **k):
    """grille R × C de points → lot lisse ; boucle : la dernière colonne rejoint la première"""
    G = np.asarray(G, float); R, C = G.shape[:2]; i = np.arange(R * C).reshape(R, C); a, b = i[:-1, :-1].ravel(), i[:-1, 1:].ravel(); c, d = i[1:, 1:].ravel(), i[1:, :-1].ravel()
    if boucle: w = i[:, -1]; q = i[:, 0]; a = np.concatenate([a, w[:-1]]); b = np.concatenate([b, q[:-1]]); c = np.concatenate([c, q[1:]]); d = np.concatenate([d, w[1:]])
    T = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)]); T = T[:, ::-1] if inverse else T; V = G.reshape(-1, 3)
    p = V[T]; ar = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1); T = T[ar > 1e-10]; return Lot(nom, V, normales(V, T), T, mat, **k)


def tour(prof, n, mat, axe='x', nom='tour', angle=(0, 360), mats=None, **k):
    """tournage d'un profil [(rayon, hauteur, arête?)…] autour de l'axe x ; un point marqué 1 garde une arête vive"""
    P = []
    for p in prof: P.append(p[:2]); P += [p[:2]] if len(p) > 2 and p[2] else []
    P = np.array(P, float); ferme = angle[1] - angle[0] >= 360; t = np.radians(np.linspace(angle[0], angle[1], n + 1))[:n if ferme else n + 1]; r, h = P[:, 0][:, None], P[:, 1][:, None]
    G = np.stack([np.broadcast_to(h, (len(P), len(t))), r * np.cos(t), r * np.sin(t)], -1); q = nappe(G, mat if isinstance(mat, str) else 'plastique', nom, boucle=ferme, **k)
    if axe == 'z': q.bouge(np.array([[0, 0, 1, 0], [0, 1, 0, 0], [-1, 0, 0, 0], [0, 0, 0, 1]], float))
    if axe == 'y': q.bouge(np.array([[0, 1, 0, 0], [1, 0, 0, 0], [0, 0, -1, 0], [0, 0, 0, 1]], float))
    return q


def tube(pts, r, n, mat, nom='tube', ferme=False, bouts=True, plat=1.0, haut=(0, 1, 0), **k):
    """tube le long d'une ligne ; r : rayon ou rayon par point ; plat : aplatissement selon « haut »"""
    P = np.asarray(pts, float); K = len(P); r = np.broadcast_to(np.asarray(r, float), (K,)); t = np.roll(P, -1, 0) - np.roll(P, 1, 0)
    if not ferme: t[0], t[-1] = P[1] - P[0], P[-1] - P[-2]
    t = unitaire(t); a = unitaire(np.cross(np.broadcast_to(haut, t.shape), t)); b = np.cross(t, a); q = np.arange(n) / n * 2 * np.pi; G = P[:, None] + r[:, None, None] * (np.cos(q)[None, :, None] * a[:, None] + plat * np.sin(q)[None, :, None] * b[:, None])
    if ferme: G = np.concatenate([G, G[:1]])
    elif bouts: G = np.concatenate([np.repeat(P[:1, None], n, 1), G, np.repeat(P[-1:, None], n, 1)])
    return nappe(G, mat, nom, boucle=True, **k)


def baguette(P, N, l, e, mat, nom='baguette', ferme=False, cote=None, **k):
    """baguette bombée posée sur la carrosserie : ligne P, normales N, largeur l, épaisseur e ; cote : décalage dans le sens de la largeur"""
    P, N = np.asarray(P, float), unitaire(np.asarray(N, float)); t = np.roll(P, -1, 0) - np.roll(P, 1, 0)
    if not ferme: t[0], t[-1] = P[1] - P[0], P[-1] - P[-2]
    b = unitaire(np.cross(N, unitaire(t))); G = np.stack([P + b * l * u + N * h for u, h in ((-0.5, -0.0015), (-0.42, e * 0.75), (0, e), (0.42, e * 0.75), (0.5, -0.0015))], 1)
    if ferme: G = np.concatenate([G, G[:1]])
    return nappe(G, mat, nom, inverse=True, **k)


def plein(F, a, b, h, cible, mat, nom='plein', zones=(), poids_n=0.05, erreur=1e9, vive=0.0, **k):
    """solide défini par F, réduit à « cible » triangles ; zones : [(matière, g)] découpées dans la surface"""
    V, T = mailler(F, a, b, h); V = poser(F, V, 2, h); L = np.full(len(T), M[mat])
    for m, g in zones: V, T, L = etiqueter(V, T, L, g, M[m])
    N = unitaire(gradient(F, V)); T, L = simplifier(V, T, L, N, cible, poids_n, erreur=erreur); return Lot(nom, V, N, T, L, **k)


def boucles(T):
    """bords ouverts d'un paquet de triangles, en boucles orientées (la matière à gauche)"""
    E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); s = set(map(tuple, E)); suite = {}
    for a, b in E:
        if (b, a) not in s: suite.setdefault(int(a), []).append(int(b))
    out = []
    while suite:
        a = next(iter(suite)); l = [a]
        while l[-1] in suite:
            v = suite[l[-1]]; b = v.pop(); 
            if not v: del suite[l[-1]]
            if b == l[0]: break
            l.append(b)
        if len(l) > 2: out.append(l)
    return out


def cuvette(q, vec, mat_fond, mat_paroi, nom='cuvette', serre=0.92, etages=2, rebord=0.0):
    """creux derrière une ouverture : q = lot de la surface ouverte (glace) ; ses bords descendent le long de vec, le fond ferme (serre : rétrécissement du fond)"""
    vec = np.asarray(vec, float); lots = []; c0 = q.V.mean(0)
    for l in boucles(q.T):
        P = q.V[l]; c = P.mean(0); G = [P + (c - P) * (1 - serre) * (i / etages) + vec * (i / etages) for i in range(etages + 1)]; lots.append(nappe(np.stack(G), mat_paroi, nom, boucle=True))
        F = G[-1]; d = c0 + vec - c0; V = np.concatenate([F, F.mean(0)[None]]); n = len(l); T = np.stack([np.arange(n), (np.arange(n) + 1) % n, np.full(n, n)], 1); lots.append(Lot(nom, V, np.repeat(-unitaire(vec[None]), n + 1, 0), T, mat_fond))
    return fondre(nom, lots)


# ===================================================================== roues (axe x, face visible vers +x, centre à l'origine)
def pneu(R, rj, l, n=40, fin=True):
    """R rayon, rj rayon de jante, l largeur"""
    d = l / 2; h = R - rj
    if fin: p = [(rj - 0.004, d * 0.80), (rj + 0.010, d * 0.93), (rj + 0.28 * h, d * 1.03), (rj + 0.60 * h, d * 1.02), (rj + 0.84 * h, d * 0.92), (rj + 0.955 * h, d * 0.80), (R - 0.0006, d * 0.60), (R, 0), (R - 0.0006, -d * 0.60), (rj + 0.90 * h, -d * 0.88), (rj + 0.45 * h, -d * 1.02), (rj - 0.004, -d * 0.85)]
    else: p = [(rj - 0.004, d * 0.82), (rj + 0.45 * h, d * 1.03), (rj + 0.90 * h, d * 0.86), (R, d * 0.35), (R, -d * 0.5), (rj + 0.6 * h, -d)]
    return tour(p, n, 'pneu', nom='pneu')


def jante(rj, l, fond, dessin, branches, cible, h=0.0035, zones=None, mat='jante', nom='jante'):
    """
    Une demi-branche sculptée, puis recopiée en miroir et en rotation : la symétrie est parfaite et le maillage léger.
    dessin(x, r, a) : F de la partie visible (voile, branches, moyeu), a = angle (rad) à l'axe de la branche la plus proche ; fond : profondeur du tonneau
    """
    th = math.pi / branches; d = l / 2
    def F(P):
        x, r, a = P[:, 0], np.hypot(P[:, 1], P[:, 2]), np.arctan2(P[:, 2], P[:, 1]); a = np.abs((a + th) % (2 * th) - th)
        ton = np.maximum(np.abs(r - (rj - 0.008 + 0.006 * marche(d * 0.55, d * 0.95, x))) - 0.0065, np.abs(x) - d * 0.90)                          # tonneau
        lev = smax(np.abs(r - (rj - 0.003)) - 0.0085, np.abs(x - d * 0.90) - 0.0075, 0.007)                                              # rebord
        return smin(smin(ton, lev, 0.008), dessin(x, r, a), 0.010)
    a, b = (-d, -0.004, -0.004), (d + 0.03, rj + 0.02, (rj + 0.02) * math.sin(min(th, math.pi / 2)) + 0.004); V, T = mailler(F, a, b, h); V = poser(F, V, 2, h); L = np.full(len(T), M[mat])
    V, T, L = etiqueter(V, T, L, lambda P: -P[:, 2], 98); V, T, L = etiqueter(V, T, L, lambda P: P[:, 2] * math.cos(th) - P[:, 1] * math.sin(th), 97) ; k = (L == 97) & (V[T][:, :, 2].mean(1) > 0); T, L = T[k], np.full(k.sum(), M[mat])
    V, T = compacter(V, T); lim = np.abs(V[:, 2]) < 2e-4; V[lim, 2] = 0; V[:, 1] = np.maximum(V[:, 1], 0)
    for m, g in (zones or []): V, T, L = etiqueter(V, T, L, g, M[m])
    N = unitaire(gradient(F, V)); r = np.hypot(V[:, 1], V[:, 2]); w = np.where(V[:, 0] < -d * 0.1, 0.05, np.where(r > rj - 0.016, 5.0, 1.0)); T, L = simplifier(V, T, L, N, cible // (2 * branches), 0.03, bord=20, poids=w, accord=0.0); V, T, N = compacter(V, T, N); q = Lot(nom, V, N, T, L); mir = q.copie().bouge(np.diag([1, 1, -1, 1.0])); q = fondre(nom, [q, mir]); return fondre(nom, [q.copie().bouge(R3((1, 0, 0), 360 / branches * i)) for i in range(branches)])


def disque(r, x, n=28, etrier=True, couleur='etrier'):
    q = [tour([(r * 0.40, x + 0.020), (r * 0.52, x + 0.020, 1), (r * 0.54, x + 0.006, 1), (r, x + 0.006, 1), (r, x - 0.016, 1), (r * 0.4, x - 0.016)], n, 'disque', nom='disque')]
    return q[0]


def etrier(r, x, angle=25, couleur='etrier'):
    """étrier de frein, à l'avant ou à l'arrière du disque (angle depuis l'horizontale)"""
    G = []
    for a in np.radians(np.linspace(-27, 27, 6)):
        c, s = math.cos(a), math.sin(a); f = 1 - 0.25 * (abs(a) / 0.47) ** 3
        G.append([(x - 0.034, (r * 0.68) * c, r * 0.68 * s), (x + 0.030 * f, (r * 0.66) * c, r * 0.66 * s), (x + 0.040 * f, r * 0.74 * c, r * 0.74 * s), (x + 0.040 * f, r * 0.98 * c, r * 0.98 * s), (x + 0.024 * f, r * 1.10 * c, r * 1.10 * s), (x - 0.034, r * 1.10 * c, r * 1.10 * s)])
    G = np.array(G); q = [nappe(G, couleur, 'etrier', inverse=True)]
    for i, inv in ((0, False), (-1, True)): V = np.concatenate([G[i], G[i].mean(0)[None]]); T = np.array([[j, j + 1, 6] for j in range(5)]); T = T[:, ::-1] if inv else T; q.append(Lot('etrier', V, normales(V, T), T, couleur))
    return fondre('etrier', q).bouge(R3((1, 0, 0), angle))


# ===================================================================== sièges, conducteur, volant : vus à travers les vitres
def boule(P, c, r): return np.linalg.norm((P - np.asarray(c)) / np.asarray(r), axis=1) * min(r) - min(r)


def capsule(P, a, b, ra, rb=None):
    a, b = np.asarray(a, float), np.asarray(b, float); e = b - a; t = np.clip(((P - a) @ e) / (e @ e), 0, 1); rb = ra if rb is None else rb; return np.linalg.norm(P - a - e * t[:, None], axis=1) - (ra + (rb - ra) * t)


def pave(P, c, d, r):
    """boîte arrondie : centre, demi-côtés, rayon"""
    q = np.abs(P - np.asarray(c)) - (np.asarray(d) - r); return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - r


def tourner(P, c, axe, deg):
    c = np.asarray(c, float); return (P - c) @ R3(axe, deg)[:3, :3] + c


def siege(cible=170, mat='sellerie', l=0.23, appui=True, dossier=0.60, incl=20):
    """siège avant : assise au point (0, 0, 0) = creux des hanches"""
    def F(P):
        x = np.abs(P[:, 0]); a = pave(P, (0, -0.05, -0.20), (l, 0.075, 0.27), 0.06); Q = tourner(P, (0, -0.05, 0.05), (1, 0, 0), incl); f = pave(Q, (0, dossier / 2 - 0.05, 0.08), (l - 0.015, dossier / 2 + 0.02, 0.055 + 0.0), 0.05) + 0.02 * bosse(x, 0.10)
        f = smin(a, f, 0.03); 
        if appui: f = smin(f, pave(Q, (0, dossier + 0.075, 0.07), (0.125, 0.075, 0.045), 0.04), 0.004)
        return f
    return plein(F, (-l - 0.05, -0.20, -0.52), (l + 0.05, dossier + 0.18, 0.46), 0.014, cible, mat, 'siege', miroir=False)


def conducteur(cible=620, volant=(0, 0.33, -0.42), r_volant=0.18, habit='tissu', tete='cheveux', chapeau=None, incl=22):
    """personne assise, mains sur le volant ; hanches à l'origine, nez vers −z. Visage à peine modelé : on la voit à travers une vitre"""
    vx, vy, vz = volant; ep = np.array([0.19, 0.44, 0.10]); 
    def F(P):
        x = np.abs(P[:, 0]); S = np.stack([x, P[:, 1], P[:, 2]], 1); Q = tourner(S, (0, 0, 0), (1, 0, 0), incl)
        tr = smin(boule(Q, (0, 0.30, 0.0), (0.165, 0.25, 0.105)), boule(Q, (0, 0.06, -0.01), (0.165, 0.13, 0.12)), 0.10); tr = smin(tr, capsule(S, (0.03, 0.500, 0.165), (0.160, 0.470, 0.160), 0.056, 0.052), 0.07)
        cou = capsule(S, (0, 0.50, 0.165), (0, 0.61, 0.135), 0.052); t = smin(boule(S, (0, 0.715, 0.115), (0.074, 0.102, 0.092)), boule(S, (0, 0.660, 0.085), (0.050, 0.055, 0.062)), 0.03); nez = capsule(S, (0, 0.705, 0.028), (0, 0.680, 0.008), 0.010, 0.013); t = smin(t, nez, 0.02); che = np.maximum(boule(S, (0, 0.732, 0.128), (0.083, 0.106, 0.098)), -(S[:, 2] - 0.055 + 0.6 * (0.76 - S[:, 1])) * 0.8); t = smin(t, che, 0.008); ore = boule(S, (0.078, 0.705, 0.125), (0.010, 0.028, 0.017)); t = smin(t, ore, 0.006)
        ma = np.array([vx * 0 + r_volant * 0.95, vy + 0.05, vz + 0.02]); co = np.array([0.235, 0.24, -0.09]); br = smin(capsule(S, (0.185, 0.455, 0.155), co, 0.050, 0.042), capsule(S, co, ma, 0.040, 0.027), 0.02); br = smin(br, capsule(S, (0.150, 0.470, 0.160), (0.190, 0.440, 0.150), 0.052, 0.050), 0.03); mn = boule(S, ma + np.array([0, 0.005, -0.015]), (0.042, 0.045, 0.045)); ja = capsule(S, (0.10, 0.03, -0.02), (0.13, 0.13, -0.42), 0.085, 0.062)
        return smin(smin(smin(smin(tr, cou, 0.05), t, 0.03), smin(br, mn, 0.012), 0.035), ja, 0.05)
    peau = lambda P: np.minimum(np.maximum(0.545 - P[:, 1] + 0.10 * (P[:, 2] - 0.15), np.abs(P[:, 0]) - 0.11), np.linalg.norm((P - np.array([0, vy + 0.05, vz + 0.02])) * np.array([0, 1, 1]), axis=1) - 0.085)
    chev = lambda P: np.maximum(np.maximum(0.030 + 0.85 * np.maximum(0.795 - P[:, 1], 0) - P[:, 2], 0.630 - P[:, 1]), np.where((np.abs(P[:, 0]) > 0.079) & (P[:, 1] < 0.735), 1.0, -1.0) * 0.02)
    return plein(F, (-0.34, -0.12, -0.56), (0.34, 0.88, 0.30), 0.011, cible, habit, 'conducteur', zones=[('peau', peau), (tete, chev), ('laque', lambda P: np.maximum(np.maximum(np.abs(P[:, 1] - 0.722 + 0.05 * (P[:, 2] - 0.03)) - np.where(P[:, 2] < 0.062, 0.0165 - 0.10 * np.maximum(0.012 - np.abs(P[:, 0]), 0), 0.0045), P[:, 2] - 0.125), 0.60 - P[:, 1]))], poids_n=0.06, miroir=False)


def volant(r=0.18, branches=3, mat='cabine', n=26, fin=0.013):
    """volant vu du dehors ; axe z, face vers +z"""
    t = np.linspace(0, 2 * np.pi, n, endpoint=False); q = [tube(np.stack([r * np.cos(t), r * np.sin(t), t * 0], 1), fin, 6, mat, 'volant', ferme=True, haut=(0, 0, 1))]
    for i in range(branches): a = math.pi / 2 + math.pi + 2 * math.pi * i / branches if branches == 3 else i * math.pi; d = np.array([math.cos(a), math.sin(a), 0]); q.append(tube(np.stack([d * 0.03 - (0, 0, 0.02), d * r]), [0.016, 0.010], 5, mat, 'volant', plat=0.5, haut=(0, 0, 1)))
    q.append(tour([(0, 0.0), (0.045, -0.004), (0.055, -0.02), (0.05, -0.05)], 12, mat, 'z', 'volant')); f = fondre('volant', q, miroir=False); return f


def retro(cible=230, dim=(0.105, 0.070, 0.050), bras=(-0.075, -0.045, -0.01), mat='peinture', pied='laque', cligno=True):
    """rétroviseur droit : coque en galet, glace vers l'arrière (+z), bras vers la portière (−x). Origine au centre de la coque"""
    a, b, c = dim
    def F(P):
        x, y, z = P.T; q = (np.abs(x / a) ** 2.6 + np.abs(y / b) ** 2.6 + np.abs(np.where(z < 0, z / (c * 1.45), z / c)) ** 2.4) ** (1 / 2.5) * min(dim) - min(dim); q = smax(q, z - c * 0.62 - 0.12 * x, 0.012); cu = np.maximum(((x / (a - 0.010)) ** 2 * 1.0 + (y / (b - 0.010)) ** 2) ** 0.5 * b - b, (c * 0.62 + 0.12 * x - 0.007) - z); q = smax(q, -cu, 0.003)
        return smin(q, capsule(P, (bras[0] * 0.5, bras[1] * 0.6, bras[2]), (bras[0] - 0.035, bras[1], bras[2] + 0.005), 0.020, 0.024), 0.03)
    z = [(pied, lambda P: np.minimum(P[:, 1] + b * 0.42 + 0.25 * P[:, 0], P[:, 0] + a * 0.86)), ('miroir', lambda P: np.maximum(np.hypot(P[:, 0] / (a - 0.012), P[:, 1] / (b - 0.012)) * b - b, (c * 0.62 + 0.12 * P[:, 0] - 0.0135) - P[:, 2]))]
    if cligno: z.append(('cligno', lambda P: np.maximum(np.maximum(np.abs(P[:, 1] - 0.002) - 0.006, P[:, 2] + 0.004), 0.02 - P[:, 0])))
    return plein(F, (-0.16, -0.11, -0.10), (a + 0.02, b + 0.02, c + 0.02), 0.0055, cible, mat, 'retro', zones=z, poids_n=0.05)


def phare_rond(r, prof=0.055, cercle=0.012, bombe=0.020, n=26, retrait=0.0):
    """optique ronde regardant vers −z, centre de la glace à l'origine : cercle chromé, parabole, ampoule, glace bombée"""
    q = [tour([(r * 1.0, -retrait - 0.002), (r + cercle * 0.25, 0.007), (r + cercle * 0.65, 0.008), (r + cercle, 0.0), (r + cercle * 1.05, -0.020)], n, 'chrome', nom='phare.cercle', inverse=True), tour([(r * 0.05, -prof), (r * 0.35, -prof * 0.90), (r * 0.70, -prof * 0.58), (r * 0.92, -prof * 0.20), (r * 1.0, -retrait - 0.002)], n, 'reflecteur', nom='phare.parabole', inverse=True),
         tour([(0.0008, -prof + 0.036), (0.010, -prof + 0.032), (0.013, -prof + 0.018), (0.012, -prof)], 10, 'projecteur', nom='phare.ampoule', inverse=True), tour([(0.0008, bombe - retrait), (r * 0.35, bombe * 0.88 - retrait), (r * 0.70, bombe * 0.50 - retrait), (r * 1.0, -retrait)], n, 'glace', nom='phare.glace', inverse=True)]
    m = R3((0, 1, 0), 90); return [k.bouge(m) for k in q]


def feu_rond(r, cercle=0.007, bombe=0.012, n=18, mat='feu'):
    """feu arrière rond regardant vers +z"""
    q = [tour([(r, 0.002), (r + cercle * 0.5, 0.006), (r + cercle, 0.0), (r + cercle, -0.012)], n, 'chrome', nom='feu.cercle', inverse=True), tour([(0.0008, bombe), (r * 0.45, bombe * 0.85), (r * 0.8, bombe * 0.45), (r, 0.001)], n, mat, nom='feu.rond', inverse=True)]; m = R3((0, 1, 0), -90); return [k.bouge(m) for k in q]
