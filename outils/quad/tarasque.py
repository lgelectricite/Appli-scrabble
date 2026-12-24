"""
Crampons — la « Tarasque 1000 », buggy 4×4 à deux places côte à côte : dessin original, cotes du § 5.2 de docs/JEU-QUAD.md.

    python tarasque.py geo | esq … | tout | moteur … | photo … | planche          (voir l’en-tête d’atelier.py)

Le côté droit est modelé, le gauche est son reflet ; le pilote est à gauche. Diffèrent : le poste de conduite, le variateur (à gauche), l’échappement (à droite).
Le thème : une carapace. Capot, toit et portières sont faits d’écailles qui se recouvrent, chacune un peu plus haute que la suivante ; les ouïes sont sous les écailles.
"""
import math, sys
import numpy as np
import atelier as A
from atelier import Maille, Nappe, Galbe, T, R, Ech, MIROIR, app, viser, repere, lisse, coude, rectangle, cercle, VERS_X, rad

F = A.FICHES['tarasque']
E = A.Engin('tarasque', F); E.teinte = (0.212, 0.296, 0.138)            # vert sauge : la couleur d’office du menu
ZAV, ZAR = F['ess']; YA = F['axe'][0]
V = lambda *a: np.array(a, float)
A.matieres_communes()
A.matiere('jante', (112, 113, 115), 0.36, 0.85, alea=0.05, var=0.09, sale=0.34, usure=((138, 138, 138), 0.45), grain='fonte')          # fonte d’aluminium laquée anthracite
A.matiere('ressort_ocre', (170, 122, 50), 0.38, alea=0.05, var=0.06, sale=0.34, usure=((128, 120, 110), 0.35))                       # fil laqué ocre
A.matiere('sangle', (134, 100, 48), 0.86, alea=0.07, var=0.08, sale=0.40, usure=((150, 126, 84), 0.3))                                 # sangle tissée
A.matiere('alu_noir', (52, 53, 56), 0.34, 0.6, alea=0.05, var=0.08, sale=0.30, usure=((170, 170, 170), 0.5))                         # aluminium anodisé noir


A.matiere('toile', (62, 62, 63), 0.90, alea=0.08, var=0.10, sale=0.30, usure=((92, 91, 89), 0.35), grain='cuir')                                  # toile enduite du milieu des sièges


# ===================================================================== outils
def trace(pts, n=2, tol=0.0011):
    """comme A.trace, mais chaque congé n’a que les pans qu’il lui faut : flèche sous « tol », n pans au plus"""
    P, ry = [], []
    for q in pts:
        if isinstance(q, np.ndarray) and q.ndim == 2: P += [tuple(z) for z in q]; ry += [0] * len(q)
        else: P.append((q[0], q[1])); ry.append(q[2] if len(q) > 2 else 0)
    N, c = len(P), []
    for i in range(N): c.append(cintre([P[i - 1], P[i], P[(i + 1) % N]], (0, ry[i], 0), n, tol)[1:-1])
    c = np.vstack(c); c = c[np.linalg.norm(c - np.roll(c, 1, 0), axis=1) > 1e-5]; return c if A._aire(c) > 0 else c[::-1]


def cintre(pts, r, n=2, tol=0.0020):
    """axe d’un tube cintré : comme A.coude, mais un coude peu marqué n’a qu’un pan"""
    P = np.asarray(pts, float); out = [P[:1]]
    for i in range(1, len(P) - 1):
        ri = r[i] if hasattr(r, '__len__') else r; u, v = A._n(P[i - 1] - P[i]), A._n(P[i + 1] - P[i]); t = math.pi - math.acos(np.clip(u @ v, -1, 1))
        k = 1 if ri <= tol or t < 0.02 else min(n, max(1, math.ceil(t / (2 * math.acos(1 - tol / ri)) - 1e-6))); out.append(coude(P[i - 1:i + 2], (0, ri, 0), k)[1:-1])
    return np.vstack(out + [P[-1:]])


def conge(a, r, b, d):
    """une arête r d’un filet (rang de points) devient deux rangs, à la distance d de part et d’autre : un congé, sans pli vif"""
    a, r, b = (np.asarray(q, float) for q in (a, r, b)); m = lambda q: np.minimum(d, 0.45 * np.linalg.norm(q - r, axis=1))[:, None]; return r + A._nn(a - r) * m(a), r + A._nn(b - r) * m(b)


def sur(N, x, z, r0=0.0, r1=None):
    """point et normale d’une nappe à l’aplomb de (x, z), normale vers le haut : pour y poser un pied, une vis"""
    qr, qk = np.linspace(r0, N.nr - 1 if r1 is None else r1, 61), np.linspace(0, N.nk - 1, 121); P = N.points(qr, qk); d = np.hypot(P[..., 0] - x, P[..., 2] - z); i, k = np.unravel_index(d.argmin(), d.shape); p, n = N.en(qr[i], qk[k]); return V(x, p[1], z), n if n[1] > 0 else -n


def patte(M, p, n, dx, l=0.040, h=0.025, e=0.004, oeillet=0.0, vis=2):
    """platine de tôle vissée sur une surface : centre p, normale n, long côté vers dx ; œillet de caoutchouc autour, si l’on veut"""
    m = repere(p + n * 0.0006, dx - n * (n @ dx), np.cross(n, dx)); M.extrude(trace([(-l / 2, -h / 2, h * 0.3), (l / 2, -h / 2, h * 0.3), (l / 2, h / 2, h * 0.3), (-l / 2, h / 2, h * 0.3)], 1), e, m, 'acier_noir', vif=70)
    if vis: M.vis([app(m, (q * l * 0.34, 0, e)) for q in (-1, 1)], n, 0.0052, 'six')
    if oeillet: M.tour([(oeillet, 0.0005), (oeillet * 0.92, 0.0050), (oeillet * 0.45, 0.0058)], 9, 'caoutchouc', m, vif=70)
    return m


def soudure(M, p, n, r, larg=0.0065):
    """cordon autour du pied d’un tube de rayon r, posé en p sur une surface de normale n"""
    m = viser(p, p + n); M.cordon([app(m, (r * math.cos(a), r * math.sin(a), 0.001)) for a in np.linspace(0, 2 * np.pi, 13)[:-1]], larg)


def ote(M, garde):
    """ne garde que les faces dont garde(numéro) est vrai"""
    g = [k for k in range(len(M.f)) if garde(k)]
    for q in ('f', 'uv', 'nn', 'c', 'us', 'src'): setattr(M, q, [getattr(M, q)[k] for k in g])
    neuf = {k: i for i, k in enumerate(g)}; M.src = [None if q is None else (neuf[q[0]], q[1]) for q in M.src]


def redresser(M, k0, c=0.35):
    """normales d’angle ramenées vers l’endroit de leur face, là où une coque se replie en haut (à partir de la face k0)"""
    v = np.array(M.v)
    for k in range(k0, len(M.f)):
        p = v[list(M.f[k])]
        for i in range(1, len(p) - 1): g = A._n(np.cross(p[i] - p[0], p[i + 1] - p[0])); M.nn[k] = [tuple(A._n(np.array(n) + g * max(0.0, c - np.dot(n, g)))) for n in M.nn[k]]


def boucler(M, b, k0, c, n, K):
    """tube refermé sur lui-même (K sections de n points, premier sommet b, première face k0, axe passant par c) : ses deux bouts se rejoignent sur la bissectrice, sans jour ni saut de lumière"""
    z = b + (K - 1) * n; e = k0 + (K - 2) * n
    for j in range(n):
        p, o = np.array(M.v[b + j]) - c, np.array(M.v[z + j]) - c; w = A._n(p + o) * np.linalg.norm(p); M.v[b + j] = M.v[z + j] = tuple(c + w)
    for j in range(n):
        u, v = list(M.nn[k0 + j]), list(M.nn[e + j]); u[0] = v[3] = tuple(A._n(np.array(u[0]) + v[3])); u[1] = v[2] = tuple(A._n(np.array(u[1]) + v[2])); M.nn[k0 + j], M.nn[e + j] = u, v


def calque(M, c, l, cotes=(1, -1)):
    """faces posées des deux côtés (l : quatre coins à droite, dans l’ordre des siens) sur le patron de la face du même moule dont le milieu est c, déjà peinte. Pas un point d’atlas de plus ; normales lissées"""
    v = np.array(M.v); k = min((k for k, q in enumerate(M.src) if q is None), key=lambda k: np.linalg.norm(v[list(M.f[k])].mean(0) - c)); L = np.array(l, float); n = A._nn(np.cross(L[:, 2] - L[:, 0], L[:, 3] - L[:, 1])); assert len(M.f[k]) == 4, 'patron à trois coins'
    for i, P in enumerate(L):
        nn = [A._n(sum(m for Q, m in zip(L, n) if np.linalg.norm(Q - p, axis=1).min() < 1e-6 and m @ n[i] > 0.7)) for p in P]
        for s in cotes: M.f.append(tuple([M.som((s * x, y, z)) for x, y, z in P][::s])); M.uv.append(None); M.nn.append([(s * a, b, d) for a, b, d in nn][::s]); M.c.append(M.c[k]); M.us.append(0.0); M.src.append((k, s < 0))
    M._fini = None; return M


def demi(M):
    """retire les faces à gauche de l’axe, puis ajoute le reflet"""
    Vv = np.array(M.v); ote(M, lambda k: Vv[list(M.f[k]), 0].max() > 1e-5)
    for i, p in enumerate(M.v):
        if p[0] < 0: M.v[i] = (0.0, p[1], p[2])
    M.symetrie(); return M


def cerne(r, z, n=24, m=None):
    """un tour de cercle autour de z, pour un trait peint sur une pièce ronde"""
    P = np.array([(r * math.cos(a), r * math.sin(a), z) for a in np.linspace(0, 2 * np.pi, n + 1)[:-1]]); return P if m is None else app(m, P)


def boucle(N, r0, r1, k0, k1, n=14, m=6):
    """contour fermé d’une trappe sur une nappe"""
    return np.concatenate([N.travers(k0, r0, r1, n), N.ligne(r1, k0, k1, m)[1:], N.travers(k1, r1, r0, n)[1:], N.ligne(r0, k1, k0, m)[1:-1]])


def ruban(M, P, n, larg, mat='sangle', fil=True):
    """sangle plate le long de P, normale n (une par point) ; deux piqûres"""
    P, n = np.asarray(P, float), A._nn(np.asarray(n, float)); t = A._nn(np.gradient(P, axis=0)); q = A._nn(np.cross(n, t)) * (larg / 2); N = Nappe([P - q, P + q]); M.nappe(N, 1, 1, mat)
    if fil: [M.couture(N.ligne(a, 0.02, len(P) - 1.02, 90), 0.0060, (188, 170, 134), 0.0012) for a in (0.09, 0.91)]


# ===================================================================== trains : cotes
BRAS = {'av': dict(z=ZAV, x=F['vx'][0], b=((0.130, 0.395), (0.625, 0.270)), h=((0.175, 0.560), (0.600, 0.470)), kp=0.6127),
        'ar': dict(z=ZAR, x=F['vx'][1], b=((0.090, 0.420), (0.580, 0.297)), h=((0.100, 0.575), (0.565, 0.447)), kp=0.5720)}
LC, HT, BC = 0.650, 0.100, 0.070                                 # combiné : entre attaches au repos, de l’attache haute à la portée du ressort, de la portée basse à l’attache basse
PIED = {'av': V(0.475, 0.340, ZAV - 0.045), 'ar': V(0.455, 0.487, 0.960)}
TETE = {'av': V(0.285, 0, ZAV - 0.045), 'ar': V(0.410, 0, 0.635)}
for e in PIED: d = TETE[e] - PIED[e]; TETE[e][1] = PIED[e][1] + math.sqrt(LC ** 2 - d[0] ** 2 - d[2] ** 2)
ARM = V(0.420, 0.440, 0.420)                                     # articulation du bras tiré
BAGUE = V(0.532, YA, ZAR)                                        # bague au bout du bras tiré, autour du porte-moyeu
DISQUE = {'av': -0.024, 'ar': -0.034}                            # plan du disque, depuis le milieu de la roue
CREM = V(0.215, 0.515, -1.030); LEVIER = V(0.602, 0.395, -1.030)  # bout de crémaillère, levier de direction
LJ = (0.178, 0.203)                                              # largeurs de jante : 7 et 8 pouces
SCULPT = [('barre', [(-0.17, 0.00, 0.25), (0.30, 0.09, 0.36), (0.71, 0.27, 0.56)]), ('epaule', 0.40, (0.60, 0.86), (0.76, 1.04))]


def spires(S, r, d, h, tours, n, m=None, plein=0.7, mat='ressort_ocre'):
    """ressort hélicoïdal autour de z, comme Maille.ressort, mais en deux facettes à normales rondes au lieu de trois : pour le même prix, des spires une fois et demie plus serrées"""
    m = np.eye(4) if m is None else m; K = int(round(tours * n)); q = np.arange(K + 1) / n; z = np.interp(q, [0, plein, tours - plein, tours], [d * 0.4, d * (0.4 + plein), h - d * (0.4 + plein), h - d * 0.4]); w = q * 2 * np.pi
    ce = np.column_stack([r * np.cos(w), r * np.sin(w), z]); ra = np.column_stack([np.cos(w), np.sin(w), 0 * w]); an = np.array([-108, 0, 108]) * np.pi / 180; N = ra[:, None] * np.cos(an)[None, :, None] + V(0, 0, 1) * np.sin(an)[None, :, None]; A_ = ce[:, None] + N * d / 2; ca = S.carte(mat, 1.0); I = [[S.som(p) for p in app(m, a)] for a in A_]; pas = 2 * math.pi * r / n; per = d / 2 * rad(108)
    for i in range(K):
        for j in range(2): S.face([I[i][j], I[i + 1][j], I[i + 1][j + 1], I[i][j + 1]], ca, [(0, j * per), (pas, j * per), (pas, (j + 1) * per), (0, (j + 1) * per)], [N[i, j], N[i + 1, j], N[i + 1, j + 1], N[i, j + 1]])


def combine(L):
    """combiné long débattement, de l’attache haute (z = 0) à la basse (z = L) : corps fileté, écrou de précharge, deux ressorts en série et leur bague, bonbonne séparée et sa
    durite. Rend corps, tige, ressorts (de 0 à h, à poser en z = HT), h"""
    H, B, S = Maille('amorto_corps', 1.0), Maille('amorto_tige', 0.9), Maille('ressort', 1.0); rr, fil, rb, rc = 0.0405, 0.0122, 0.0290, 0.0478; zc = 0.600 * L; yb = 0.0790; h = L - BC - HT
    oeil = lambda M, z: M.tour([(0.0165, -0.0175), (0.0165, 0.0175)], 9, 'acier_noir', T(0, 0, z) @ R((1, 0, 0), -90))
    oeil(H, 0); H.tour([(0.0165, 0.010), (0.0315, 0.026), (0.0315, 0.0810), (rc, 0.0815), (rc, HT - 0.0015), (rb, HT - 0.0010), (rb, zc)], 8, 'alu', None, vif=35, mats=['alu', 'alu', 'alu_noir', 'alu_noir', 'alu_noir', 'alu'], bande=True)
    H.boite((0.030, yb - 0.010, 0.030), T(0, -yb / 2 - 0.004, 0.056), 'alu', effile=(1, 1), sans='yY'); m = T(0, -yb, 0); H.tour([(0, 0.0325), (0.0215, 0.0325), (0.0258, 0.0385), (0.0258, 0.2365), (0.0225, 0.2445), (0, 0.2455)], 7, 'alu', m, vif=35, mats=['alu_noir', 'alu_noir', 'alu', 'alu_noir', 'alu_noir'], bande=True)
    H.tube(lisse([(0.010, -0.012, 0.012), (0.012, -0.036, -0.012), (0.006, -yb * 0.92, 0.004), (0, -yb, 0.0325)], 3), 0.0056, 3, 'caoutchouc')
    for k in range(26): H.rainure(cerne(rb, HT + 0.006 + k * 0.0048), 0.0024, 0.0010, 0.45, True)                              # filetage
    for k in range(14): a = 2 * math.pi * k / 14; H.rainure([(rc * math.cos(a), rc * math.sin(a), HT - 0.0165), (rc * math.cos(a), rc * math.sin(a), HT - 0.0090)], 0.0055, 0.0026, 0.7)
    H.rainure(cerne(rc, HT - 0.0070), 0.0016, 0.0010, 0.7, True); [H.rainure(cerne(0.0258, q, m=m), 0.0024, 0.0011, 0.5, True) for q in (0.0545, 0.2245)]; H.rainure(cerne(0.0315, 0.058), 0.0020, 0.0010, 0.5, True)
    oeil(B, L); z = L - BC; B.tour([(0.0098, 0.255), (0.0098, z - 0.034), (0.0190, z - 0.032), (0.0170, z - 0.001), (rc - 0.001, z), (rc - 0.001, z + 0.0065), (0.0230, z + 0.0190), (0.0165, L - 0.012)], 6, 'alu', None, vif=35, mats=['chrome', 'caoutchouc', 'caoutchouc', 'alu_noir', 'alu_noir', 'alu', 'alu'], bande=True); B.ao_min = 0.55
    h1 = 0.150; spires(S, rr, fil * 0.92, h1, 4.0, 8); spires(S, rr, fil * 1.08, h - h1 - 0.010, 8.5, 8, T(0, 0, h1 + 0.010))
    S.tour([(rr - 0.0075, h1 - 0.0050), (rr + 0.0080, h1 - 0.0040), (rr + 0.0080, h1 + 0.0140), (rr - 0.0075, h1 + 0.0150)], 8, 'noir_lisse', None, vif=30, bande=True); return H, B, S, h


def jante(lj, face, nom):
    """jante coulée à sept branches et couronne de serrage du talon, vingt et un boulons"""
    r, b = F['jante'] / 2, lj / 2; tr = A.trace; A.trace = lambda P, n=3: trace([q if len(q) < 3 or q[2] > 0.012 else (*q[:2], q[2] * 0.55) for q in P], n, 0.0024)          # au moyeu, les fenêtres ont l’angle plus vif
    try: J = A.jante(F['jante'], lj, branches=7, face=face, creux=0.022, moyeu=0.066, entraxe=0.0685, ecrous=4, n=21, mats=('jante', 'noir_jante', 'noir_jante'), nom=nom, large=0.036)
    finally: A.trace = tr
    X = np.array(J.v); w = np.hypot(X[:, 1], X[:, 2]); ote(J, lambda k: not (w[list(J.f[k])].min() > r - 0.014 and (X[list(J.f[k]), 0].min() < b * 0.4 or w[list(J.f[k])].max() > r + 0.005)))                        # ni lèvre, sous la couronne, ni fût à vingt-quatre pans
    kf = len(J.cartes); J.tour([(r - 0.0066, b * 0.62), (r - 0.0125, -b + 0.016), (r + 0.0115, -b - 0.0070)], 14, 'noir_jante', VERS_X, vif=50, rep=7, bande=True)
    J.loin = (len(J.cartes), kf, 2); J.tour([(r + 0.0285, b + 0.0142), (r - 0.0070, b + 0.0155), (r - 0.0090, b + 0.0030)], 21, 'alu_usine', VERS_X, vif=30, rep=7, bande=True); q = lambda a, w, z: app(VERS_X, (w * math.cos(rad(a)), w * math.sin(rad(a)), z))
    J.vis([q(360 / 21 * (k + 0.5), r + 0.0095, b + 0.0149) for k in range(21)], (1, 0, 0), 0.0056, 'six'); [J.rainure([q(a, r + w, b + 0.0148) for a in range(0, 360, 6)], 0.0026, 0.0013, 0.55, True) for w in (0.0205, -0.0010)]
    return J


def trains():
    for e in ('av', 'ar'):
        q = BRAS[e]; z, i = q['z'], 0 if e == 'av' else 1; l, r = F['l'][i], F['r'][i]; c = V(q['x'], YA, z); k = q['kp']; fj = (0.052, 0.062)[i]
        ro, rh = V(*q['b'][1], z), V(*q['h'][1], z)
        E.paire_piece('moyeu_%s*' % e, pivot=(k, YA, z), axe=(rh - ro) if e == 'av' else (0, 1, 0)); E.paire_piece('roue_%s*' % e, 'moyeu_%s*' % e, pivot=c, axe=(1, 0, 0))
        P = A.pneu(r, l, F['jante'], LJ[i], pas=12, creux=0.0235, sculpture=SCULPT, texte=('CRAMPON', '30-10-14  8 PLIS'), nom='pneu_' + e, descente=0.046, talon=False); J = jante(LJ[i], fj, 'jante_' + e); xd = DISQUE[e]
        A.disque(J, xd, 0.124, 0.005, 0.078, n=12); J.tour([(0.040, xd - 0.020), (0.080, xd + 0.001), (0.056, fj - 0.030)], 8, 'acier_noir', VERS_X, vif=30, bande=True)
        if e == 'av': trains.P, trains.J = P, J
        else: P.calque(trains.P); J.calque(trains.J)
        E.paire_pneu(P, 'roue_%s*' % e, T(*c), A.pneu_loin(trains.P, r, l, F['jante'], 0.0235)); E.paire(J, 'roue_%s*' % e, T(*c), A.jante_loin(trains.J, F['jante'], LJ[i], 7, fj, cartes=trains.J.loin))
    train_avant(); train_arriere(); H, B, S, h = combine(LC); trains.C = (H, B, S)
    for e, haut, su in (('av', (0, 0, 1), 'triBas_av*'), ('ar', (-1, 0, 0), 'bras_ar*')):
        hp, at = TETE[e], PIED[e]; u = A._n(at - hp); m = viser(hp, at, haut); a0, a1 = hp + u * HT, hp + u * (HT + h); ax = (0, 0, 1) if e == 'av' else (1, 0, 0)
        E.paire_piece('amortoHaut_%s*' % e, pivot=hp, axe=ax, bout=at, sur=su); E.paire_piece('amortoBas_%s*' % e, su, pivot=at, axe=ax, bout=hp, sur='caisse')
        E.paire_piece('ressort_%s*' % e, 'amortoHaut_%s*' % e, pivot=a0, axe=ax, bout=a1, sur='amortoBas_%s*' % e, etire=True)
        K = Maille('amorto_loin'); K.tube([(0, 0, 0.010), (0, 0, LC * 0.58)], 0.0300, 3, 'alu'); K.tube([(0, -0.079, 0.020), (0, -0.079, 0.231)], 0.0270, 3, 'alu'); E.paire(H, 'amortoHaut_%s*' % e, m, A.de_loin(K, H)); E.paire(B, 'amortoBas_%s*' % e, m, 0)
        K = Maille('ressort_loin'); [K.tube([(0, 0, h * g - 0.011), (0, 0, h * g + 0.011)], 0.045, 4, 'ressort_ocre') for g in (0.08, 0.28, 0.50, 0.72, 0.93)]; E.paire(S, 'ressort_%s*' % e, m @ T(0, 0, HT), A.de_loin(K, S))
    E.meta['cinematique'] = {e: A.cinematique(E, e) for e in ('av', 'ar')}


def etrier(M, xd, z, a):
    """étrier de frein à deux pistons, à cheval sur le disque (plan x = xd), a : angle depuis la verticale, vers l’arrière"""
    m = T(xd, YA, z) @ R((1, 0, 0), a) @ T(0, 0.108, 0); M.boite((0.050, 0.044, 0.094), m, 'alu_noir', effile=(0.9, 0.9), ch=0.009); M.boite((0.026, 0.034, 0.066), m @ T(-0.033, -0.003, 0), 'alu', effile=(0.85, 0.85)); M.vis([app(m, (0.004, 0.0225, q)) for q in (-0.028, 0.028)], None, 0.0060, 'six'); return m


def train_avant():
    q = BRAS['av']; z = ZAV; k = q['kp']; ro, rh = V(*q['b'][1], z), V(*q['h'][1], z); at = PIED['av']; xd = q['x'] + DISQUE['av']
    E.paire_piece('triBas_av*', pivot=(*q['b'][0], z), axe=(0, 0, 1), bout=ro, sur='moyeu_av*'); E.paire_piece('triHaut_av*', pivot=(*q['h'][0], z), axe=(0, 0, 1), bout=rh, sur='moyeu_av*')
    M = A.triangle((*q['b'][0], z - 0.185), (*q['b'][0], z + 0.165), ro, 0.0165, 0.034, n=6, patte=at, larg=0.0210, palier=0.052, nom='triBas_av'); E.paire(M, 'triBas_av*')
    M = A.triangle((*q['h'][0], z - 0.285), (*q['h'][0], z + 0.125), rh, 0.0135, 0.016, n=6, palier=0.044, nom='triHaut_av'); E.paire(M, 'triHaut_av*')
    M = Maille('durite_av', 0.8); b = V(q['h'][0][0], q['h'][0][1], z); M.tube(lisse([b + V(-0.030, 0.060, 0.100), b + V(0.080, 0.022, 0.085), rh + V(-0.120, 0.044, 0.045), rh + V(-0.030, 0.010, 0.060), V(xd - 0.040, YA + 0.075, z + 0.075)], 8), 0.0052, 4, 'caoutchouc'); E.paire(M, 'triHaut_av*')
    a, b = V(0.112, 0.450, z), V(k - 0.004, YA, z); E.paire_piece('cardan_av*', pivot=a, axe=(1, 0, 0), bout=b, sur='moyeu_av*', etire=True); E.paire(A.cardan(a, b, 0.0135, 0.0460, 0.0440, 0.100, 0.082, 2, 6, nom='cardan_av'), 'cardan_av*')
    # porte-moyeu coulé, levier de direction, étrier
    M = Maille('fusee_av', 0.8); c = trace([(-0.028, -0.112, 0.012), (0.028, -0.112, 0.012), (0.034, -0.062), (0.058, -0.022), (0.058, 0.024), (0.034, 0.060), (0.024, 0.116, 0.010), (-0.024, 0.116, 0.010), (-0.034, 0.060), (-0.056, 0.024), (-0.056, -0.022), (-0.034, -0.062)], 1)
    M.extrude(c[:, ::-1] * (1, 1), 0.034, repere(V(k + 0.001, YA, z), V(0, 1, 0), V(0, 0, 1)), 'alu', faces='Zz', ch=0.005, vif=50); M.tour([(0.046, 0.030), (0.040, xd - k - 0.010)], 11, 'alu', T(k, YA, z) @ VERS_X); M.tour([(0.046, -0.024), (0.052, -0.014), (0.052, 0.004)], 10, 'alu', T(k, YA, z) @ VERS_X, vif=35, bande=True)
    M.tube([V(k + 0.016, YA + 0.010, z + 0.045), V(k + 0.006, YA + 0.012, z + 0.085), LEVIER - V(0, 0.020, 0)], [0.017, 0.013, 0.0115], 7, 'alu', bouts='f', plat=0.72); etrier(M, xd, z, 52)
    M.vis([(k + 0.036, YA + 0.044 * math.cos(rad(a)), z + 0.044 * math.sin(rad(a))) for a in range(45, 405, 90)], (1, 0, 0), 0.0050, 'six'); E.paire(M, 'moyeu_av*')
    # barre antiroulis : levier entre la barre et une biellette tenue par le bras
    p0, p1 = V(0.205, 0.470, z - 0.262), V(0.338, 0.418, z - 0.105); E.paire_piece('antiroulis_av*', pivot=p0, axe=(1, 0, 0), bout=p1, sur='triBas_av*', etire=True)
    M = Maille('levier_av', 0.8); M.tube([p0 - V(0.012, 0, 0), p0 + V(0.020, -0.002, 0.004), p0 + V(0.040, -0.010, 0.026), p1 + V(-0.006, 0.004, -0.024), p1 + V(0.002, 0, 0.014)], [0.0095, 0.0095, 0.0095, 0.0105, 0.0105], 5, bouts='f', plat=1.0); E.paire(M, 'antiroulis_av*')
    M = Maille('lien_av', 0.8); M.tube([p1 + V(0.016, 0.012, 0), p1 + V(0.020, -0.062, 0)], 0.0065, 5, 'zingue', bouts='d'); M.tour([(0.0125, -0.011), (0.0125, 0.011), (0, 0.012)], 7, 'caoutchouc', viser(p1 + V(0.010, 0, 0), p1 + V(1, 0, 0))); E.paire(M, 'triBas_av*')
    M = Maille('barre_av', 0.7); M.tube([V(-0.205, 0.470, z - 0.262), V(0.205, 0.470, z - 0.262)], 0.0105, 7)
    for sg in (-1, 1): M.tour([(0.0105, -0.0175), (0.0215, -0.0155), (0.0215, 0.0155), (0.0105, 0.0175)], 8, 'caoutchouc', T(sg * 0.150, 0.470, z - 0.262) @ VERS_X, vif=40, bande=True)
    E.pose(M)
    # direction : crémaillère, soufflet porté par la biellette, rotule
    a, b = CREM, LEVIER; L = float(np.linalg.norm(b - a)); m = viser(a, b); E.paire_piece('biellette_av*', pivot=a, axe=(0, 1, 0), bout=b, sur='moyeu_av*', etire=True); M = Maille('biellette', 0.8); M.soufflet(0.0270, 0.0165, 0.135, 3, 6, 'caoutchouc', m @ T(0, 0, -0.012))
    M.tour([(0.0085, 0.110), (0.0085, L - 0.075), (0.0115, L - 0.070), (0.0115, L - 0.030), (0.0080, L - 0.026), (0.0080, L - 0.006)], 6, 'zingue', m, vif=50, bande=True, mats=['acier_noir', 'zingue', 'zingue', 'zingue', 'zingue']); M.tour([(0.0130, -0.020), (0.0175, 0.000), (0, 0.0150)], 6, 'acier_noir', viser(b, b + V(0, 1, 0)), vif=60, bande=True); E.paire(M, 'biellette_av*')
    M = Maille('cremaillere', 0.8); M.tube([V(-0.205, a[1], a[2]), V(0.205, a[1], a[2])], 0.0225, 9, 'alu'); M.tour([(0.030, -0.040), (0.030, 0.052), (0.018, 0.060), (0.018, 0.090), (0, 0.091)], 9, 'alu', T(-0.085, a[1], a[2]) @ R((1, 0, 0), -62), vif=35, bande=True)
    for sg in (-1, 1): M.tour([(0.0225, -0.020), (0.0320, -0.017), (0.0320, 0.017), (0.0225, 0.020)], 9, 'acier_noir', T(sg * 0.150, a[1], a[2]) @ VERS_X, vif=30, bande=True)
    E.pose(M)


SECT = [(0.422, 0.440, 0.448, 0.0190, 0.0280), (0.430, 0.436, 0.540, 0.0235, 0.0430), (0.443, 0.415, 0.720, 0.0255, 0.0530), (0.456, 0.396, 0.890, 0.0265, 0.0540), (0.480, 0.384, 1.010, 0.0265, 0.0520), (0.520, 0.373, 1.090, 0.0270, 0.0540)]     # bras tiré : x, y, z du milieu, demi-largeur, demi-hauteur


def train_arriere():
    q = BRAS['ar']; z = ZAR; zl = z + 0.072; k = q['kp']; at = PIED['ar']; xd = q['x'] + DISQUE['ar']
    E.paire_piece('bras_ar*', pivot=ARM, axe=(1, 0, 0), bout=BAGUE, sur='moyeu_ar*', etire=True)
    for nom, (p, b) in (('triBas_ar*', q['b']), ('triHaut_ar*', q['h'])): E.paire_piece(nom, pivot=(*p, zl), axe=(0, 0, 1), bout=(*b, zl), sur='moyeu_ar*')
    # bras tiré : caisson soudé, plus haut au milieu, chape du combiné, bague au bout
    M = Maille('bras_ar', 0.75); B = [np.array([(x + a * s, y + b * t, zz) for s, t in ((0.55, 1), (1, 0.72), (1, -0.72), (0.55, -1), (-0.55, -1), (-1, -0.72), (-1, 0.72), (-0.55, 1))]) for x, y, zz, a, b in SECT]; M.anneaux(B, 'acier_noir', vif=30)
    M.tour([(0.0340, -0.038), (0.0340, 0.038), (0.0140, 0.040)], 8, 'acier_noir', T(*ARM) @ VERS_X, vif=30, mats=['acier_noir', 'caoutchouc']); M.tour([(0.0140, -0.041), (0.0340, -0.038)], 8, 'caoutchouc', T(*ARM) @ VERS_X, vif=30)
    M.tour([(0.0600, -0.028), (0.0790, -0.026), (0.0790, 0.026), (0.0600, 0.028)], 11, 'acier_noir', T(*BAGUE) @ VERS_X, vif=30)
    for sg in (-1, 1): M.extrude(np.array([(at[2] - 0.060, 0.430), (at[2] + 0.052, 0.428), (at[2] + 0.020, at[1] + 0.014), (at[2] - 0.018, at[1] + 0.017)]), 0.0050, repere(V(at[0] + sg * 0.0215 - 0.0025, 0, 0), V(0, 0, 1), V(0, 1, 0)) @ Ech(1, 1, -1), 'acier_noir', faces='Zz')
    M.tour([(0, -0.034), (0.0105, -0.033), (0.0105, 0.033), (0, 0.034)], 6, 'zingue', T(*at) @ VERS_X, vif=30)
    for i, s in ((0, 1), (0, -1)): M.cordon(np.array([(x + a * 0.80, y + s * b * 0.90, zz) for x, y, zz, a, b in SECT]), 0.007, False)
    for zz, r in ((0.600, 0.0165), (0.690, 0.0200), (0.790, 0.0215)): x, y, a = (float(np.interp(zz, [s[2] for s in SECT], [s[j] for s in SECT])) for j in (0, 1, 3)); [M.vis((x + sg * a, y, zz), (sg, 0, 0), r, 'trou') for sg in (-1, 1)]; [M.nervure(np.array([(x + sg * a, y + (r + 0.004) * math.cos(t), zz + (r + 0.004) * math.sin(t)) for t in np.linspace(0, 2 * np.pi, 25)[:-1]]), 0.005, 0.0018, True) for sg in (-1, 1)]
    K = Maille('bras_loin'); K.anneaux([b[[0, 2, 4, 6]] for b in (B[0], B[2], B[4], B[5])], 'acier_noir', vif=30); K.tour([(0.076, -0.026), (0.076, 0.026)], 6, 'acier_noir', T(*BAGUE) @ VERS_X); E.paire(M, 'bras_ar*', loin=A.de_loin(K, M))
    # biellettes de guidage : tube droit, embouts à rotule
    for nom, (p, b) in (('triBas_ar', q['b']), ('triHaut_ar', q['h'])):
        a, b = V(*p, zl), V(*b, zl); L = float(np.linalg.norm(b - a)); M = Maille(nom, 0.8); m = viser(a, b, (0, 0, 1)); M.tour([(0.0100, 0.010), (0.0100, 0.040), (0.0150, 0.046), (0.0150, L - 0.046), (0.0100, L - 0.040), (0.0100, L - 0.010)], 6, 'acier_noir', m, vif=50, bande=True, mats=['zingue', 'acier_noir', 'acier_noir', 'acier_noir', 'zingue'])
        for s in (0, L): M.tour([(0.0110, -0.0120), (0.0185, -0.0085), (0.0185, 0.0085), (0.0110, 0.0120)], 8, 'zingue', m @ T(0, 0, s) @ R((1, 0, 0), 90), vif=30); M.tour([(0, -0.0170), (0.0105, -0.0165), (0.0105, 0.0165), (0, 0.0170)], 5, 'acier', m @ T(0, 0, s) @ R((1, 0, 0), 90), vif=30)
        E.paire(M, nom + '*', loin=0.6)
    a, b = V(0.112, 0.456, z), V(k - 0.030, YA, z); E.paire_piece('cardan_ar*', pivot=a, axe=(1, 0, 0), bout=b, sur='moyeu_ar*', etire=True); E.paire(A.cardan(a, b, 0.0135, 0.0460, 0.0440, 0.100, 0.082, 2, 6, nom='cardan_ar'), 'cardan_ar*')
    # porte-moyeu : fourreau dans la bague du bras, platine à deux oreilles, étrier
    M = Maille('fusee_ar', 0.8); M.tour([(0.044, -0.078), (0.0585, -0.074), (0.0585, 0.034), (0.042, 0.040), (0.040, xd - k - 0.010)], 11, 'alu', T(k, YA, z) @ VERS_X, vif=35, bande=True)
    c = trace([(-0.052, -0.050, 0.02), (0.020, -0.070), (0.056, -0.094, 0.012), (0.092, -0.090, 0.014), (0.092, -0.056, 0.014), (0.062, -0.030), (0.062, 0.038), (0.092, 0.062, 0.014), (0.092, 0.096, 0.014), (0.056, 0.098), (0.010, 0.066), (-0.052, 0.050, 0.02)], 1)
    for x in (k - 0.004, k + 0.024): M.extrude(c, 0.0070, repere(V(x, YA, z), V(0, 0, 1), V(0, 1, 0)) @ Ech(1, 1, -1), 'alu', faces='Zz', vif=50)
    etrier(M, xd, z, -56); E.paire(M, 'moyeu_ar*')
    # barre antiroulis : devant le moteur ; long levier vers l’arrière, biellette sur le bras tiré
    p0, p1 = V(0.345, 0.600, 0.600), V(0.374, 0.590, 0.875); E.paire_piece('antiroulis_ar*', pivot=p0, axe=(1, 0, 0), bout=p1, sur='bras_ar*', etire=True)
    M = Maille('levier_ar', 0.8); M.tube([p0 - V(0.014, 0, 0), p0 + V(0.012, 0, 0.004), p0 + V(0.026, 0, 0.034), p1 + V(0, 0, -0.030), p1 + V(0, 0, 0.014)], [0.0105, 0.0105, 0.0105, 0.0110, 0.0110], 5, bouts='f'); E.paire(M, 'antiroulis_ar*')
    b = V(0.418, 0.432, 0.880); M = Maille('lien_ar', 0.8); M.tube([p1 + V(0.014, 0.012, 0), b], 0.0070, 5, 'zingue', bouts='d'); M.tour([(0.0125, -0.011), (0.0125, 0.011), (0, 0.012)], 7, 'caoutchouc', viser(p1 + V(0.010, 0, 0), p1 + V(1, 0, 0))); E.paire(M, 'bras_ar*')
    M = Maille('barre_ar', 0.7); M.tube([V(-0.345, 0.600, 0.600), V(0.345, 0.600, 0.600)], 0.0110, 7); E.pose(M)


# ===================================================================== cadre et arceau-cage
RC = 0.0235                                                      # tubes de la cage : 47 mm
MONT = [V(0.545, 0.395, -0.640), V(0.668, 0.700, -0.610), V(0.712, 1.030, -0.535), V(0.565, 1.765, -0.205), V(0.582, 1.7605, 0.600), V(0.500, 1.120, 1.330)]          # montant avant, longeron de toit, jambe arrière
ARCEAU = [V(0.600, 0.395, 0.600), V(0.715, 0.620, 0.610), V(0.738, 1.030, 0.625), V(0.585, 1.7605, 0.600), V(0, 1.7750, 0.600)]
MONTANT, HOOP = cintre(MONT, (0, 0.16, 0.30, 0.12, 0.12, 0)), cintre(ARCEAU, (0, 0.16, 0.30, 0.11, 0))


def gousset(M, c, a, b, la, lb, e=0.0045, trou=0.0):
    """gousset de tôle dans l’angle (a, c, b) : deux bords le long des tubes, le troisième creusé ; trou d’allègement peint"""
    c, a, b = (np.asarray(q, float) for q in (c, a, b)); u, v = A._n(a - c), A._n(b - c); m = repere(c, u, v); w = np.array((v @ m[:3, 0], v @ m[:3, 1])); p, q = np.array((la, 0.0)), w * lb; d = 0.012; mi = (p + q) * 0.36
    M.extrude(np.vstack([w * d + (d, 0), p + w * d * 0.3, lisse([p + w * d, mi, q + (d, 0)], 4)[1:-1], q + (d * 0.3, 0)]), e, m @ T(0, 0, -e / 2), 'acier_noir', faces='Zz', vif=25)
    if trou: t = (p + q) * 0.235; [M.vis(app(m, (*t, sg * e / 2)), m[:3, 2] * sg, trou, 'trou') for sg in (-1, 1)]


def cage():
    M = Maille('cage', 0.75); M.tube(MONTANT, RC, 7); M.tube(HOOP, RC, 7); M.tube(lisse([MONT[3] + V(-0.010, 0.002, 0.004), V(0.30, 1.775, -0.226), V(0, 1.777, -0.234)], 3), RC, 7)                    # traverse avant du toit
    M.tube([V(0.738, 1.084, 0.6275), V(0, 1.084, 0.6350)], 0.0205, 7)                                                                                       # barre des harnais ; les combinés arrière y pendent
    M.tube(coude([(0.030, 1.772, 0.605), (0.180, 1.590, 0.812), (0.505, 1.215, 1.226)], (0, 0.6, 0), 2), 0.0190, 7)                                          # V arrière
    gousset(M, MONT[3], MONT[2], MONT[4], 0.170, 0.190, trou=0.015); gousset(M, ARCEAU[3] + V(0.004, 0, 0), ARCEAU[2], MONT[3], 0.150, 0.150, trou=0.013); gousset(M, MONT[4], ARCEAU[2] - V(0.03, 0, 0), MONT[5], 0.150, 0.170, trou=0.014)
    gousset(M, V(0.560, 1.776, -0.208), V(0, 1.776, -0.208), MONT[2], 0.110, 0.110)
    p = MONT[5]; M.extrude(rectangle(0.104, 0.088, 0.014, 1), 0.006, viser(p + V(0, -0.006, 0.002), p + V(0, 1, 0), (0, 0, 1)), 'acier_noir', ch=0.0015); M.vis([p + V(a, 0.0, b + 0.002) for a in (-0.038, 0.038) for b in (-0.030, 0.030)], (0, 1, 0), 0.0070, 'six')
    for p, n, r in ((HOOP[-3], V(0, 0, -1), RC), (V(0.720, 1.084, 0.6275), V(1, 0, 0), 0.0215), (V(0.492, 1.230, 1.210), V(-0.6, 0.65, -0.75), 0.0195), (p, V(0, 1, 0), RC + 0.001), (V(0.050, 1.750, 0.634), V(-0.3, 0.7, -0.6), 0.0195)): soudure(M, p, A._n(n), r)
    M.symetrie(); K = Maille('cage_loin'); K.tube([MONT[1], MONT[2], MONT[3], MONT[4], MONT[5]], RC, 4); K.tube([ARCEAU[1], ARCEAU[2], ARCEAU[3], ARCEAU[4]], RC, 4); K.tube([MONT[3], V(0, 1.777, -0.234)], RC, 3); K.tube([V(0.030, 1.772, 0.605), V(0.505, 1.215, 1.226)], 0.0190, 3); K.tube([V(0.738, 1.084, 0.6275), V(0, 1.084, 0.6350)], 0.0205, 3); K.symetrie(); E.pose(M, loin=A.de_loin(K, M))


def cadre():
    r = 0.0165; M = Maille('longerons', 0.5)
    M.tube(coude([(0.104, 0.392, -1.430), (0.104, 0.384, -0.930), (0.300, 0.384, -0.760), (0.545, 0.386, -0.620), (0.548, 0.386, 0.560), (0.330, 0.386, 0.700), (0.104, 0.390, 0.850), (0.100, 0.404, 1.290)], 0.10, 1), r, 4, bouts='df', a0=45)
    M.tube(coude([(0.146, 0.550, -1.455), (0.150, 0.560, -0.900), (0.320, 0.640, -0.760)], 0.08, 1), 0.0150, 5, bouts='df'); M.tube([(0.106, 0.390, -1.420), (0.146, 0.550, -1.438), (0.176, 0.800, -1.400)], 0.0150, 5)
    M.tube([(0.106, 0.388, -0.945), (0.150, 0.560, -0.955)], 0.0140, 5); M.tube([(0.106, 0.388, -1.190), (0.150, 0.556, -1.190), (0.236, 0.940, -1.190)], 0.0150, 5)
    M.tube(coude([(0.106, 0.396, 0.930), (0.120, 0.640, 0.940), (0.330, 0.868, 0.860)], 0.10, 1), 0.0150, 5); M.tube(coude([(0.330, 0.868, 0.690), (0.330, 0.868, 1.470)], 0.10, 1), 0.0150, 5, bouts='df'); M.tube([(0.102, 0.402, 1.262), (0.118, 0.640, 1.268), (0.330, 0.862, 1.300)], 0.0150, 5); M.tube([(0.120, 0.632, 0.900), (0.118, 0.640, 1.360)], 0.0140, 5, bouts='f')
    E.paire(M, loin=0.35)
    # tours d’amortisseurs : traverse, deux chapes de tôle, l’axe
    M = Maille('traverses', 0.6); h = TETE['av']; y = 0.9500; M.tube([(-0.262, y, h[2]), (0.262, y, h[2])], 0.0150, 6, bouts='df')
    for sg in (-1, 1):
        c = trace([(0.224, 0.875), (0.222, y + 0.016), (0.262, y + 0.022, 0.01), (h[0] + 0.020, h[1] + 0.014, 0.01), (h[0] + 0.016, h[1] - 0.022, 0.01), (h[0] - 0.016, h[1] - 0.026)], 1) * (sg, 1)
        for zz in (-1, 1): M.extrude(c, 0.0045, T(0, 0, h[2] + zz * 0.0205 - 0.00225), 'acier_noir', faces='Zz')
        M.tour([(0, -0.033), (0.0105, -0.032), (0.0105, 0.032), (0, 0.033)], 6, 'zingue', T(sg * h[0], h[1], h[2]), vif=30)
        h2 = TETE['ar']; c = trace([(0.600, h2[1] - 0.020, 0.01), (0.652, h2[1] - 0.022, 0.01), (0.660, h2[1] + 0.020), (0.656, 1.094, 0.01), (0.610, 1.094, 0.01), (0.603, h2[1] + 0.020)], 1)
        for xx in (-1, 1): M.extrude(c, 0.0045, repere(V(sg * h2[0] + xx * 0.0205 - 0.00225, 0, 0), V(0, 0, 1), V(0, 1, 0)) @ Ech(1, 1, -1), 'acier_noir', faces='Zz')
        M.tour([(0, -0.033), (0.0105, -0.032), (0.0105, 0.032), (0, 0.033)], 6, 'zingue', T(sg * h2[0], h2[1], h2[2]) @ VERS_X, vif=30)
    E.pose(M, loin=0.4)
    # carters de différentiels, le même devant et derrière
    M = Maille('ponts', 0.65); M.tour([(0.038, -0.108), (0.052, -0.103), (0.056, -0.046), (0.088, -0.028), (0.088, 0.026), (0.056, 0.040), (0.052, 0.103), (0.038, 0.108)], 10, 'moteur', VERS_X, vif=32, bande=True); M.tour([(0.058, 0.0), (0.050, 0.066), (0.030, 0.094), (0.026, 0.170)], 7, 'moteur', viser((0.014, 0.004, -0.056), (0.014, 0.010, -0.4)), vif=32, bande=True)
    for a in range(0, 360, 45): c, s = math.cos(rad(a)), math.sin(rad(a)); M.nervure([(x, r_ * c, r_ * s) for x, r_ in ((0.036, 0.068), (0.052, 0.055), (0.092, 0.0525))], 0.008, 0.0038); M.nervure([(x, r_ * c, r_ * s) for x, r_ in ((-0.036, 0.074), (-0.052, 0.056), (-0.092, 0.0525))], 0.008, 0.0038)
    M.vis([(-0.030, 0.083 * math.cos(rad(a)), 0.083 * math.sin(rad(a))) for a in range(20, 380, 45)], None, 0.0062, 'six'); M.nervure([(-0.002, 0.089 * math.cos(rad(a)), 0.089 * math.sin(rad(a))) for a in range(0, 360, 12)], 0.011, 0.003, True)
    K = Maille('ponts_loin'); K.tour([(0.050, -0.105), (0.088, -0.010), (0.050, 0.105)], 5, 'moteur', VERS_X); K = A.de_loin(K, M); E.pose(M, 'caisse', T(0, 0.456, ZAR), K); E.pose(M, 'caisse', T(0, 0.450, ZAV) @ R((0, 1, 0), 180), K)
    # platine des biellettes arrière : aluminium épais, boulonnée au cadre ; crochet de remorquage
    zl = ZAR + 0.072; q = BRAS['ar']; M = Maille('platine_ar', 1.0); c = trace([(0, 0.372), (0.070, 0.372, 0.02), (0.112, 0.400, 0.018), (0.116, 0.436, 0.012), (0.076, 0.470, 0.03), (0.080, 0.535, 0.03), (0.126, 0.560, 0.014), (0.124, 0.598, 0.016), (0.060, 0.622, 0.02), (0, 0.622)], 1); G = Galbe('xy', lambda x, y: 0 * x + zl + 0.030)
    M.decoupe(G, c, 'alu_usine', trous=[trace([(0.012, 0.478, 0.012), (0.048, 0.490, 0.012), (0.044, 0.545, 0.012), (0.012, 0.556, 0.012)], 1)], pas=0.0, r=0.0015, prof=0.009, axe=True); M.vis([(x, y, zl + 0.030) for x, y in ((*q['b'][0],), (*q['h'][0],))], (0, 0, 1), 0.0105, 'six'); M.vis([(0.034, 0.396, zl + 0.030), (0.030, 0.600, zl + 0.030)], (0, 0, 1), 0.0075, 'six'); M.symetrie()
    E.pose(M, loin=0.4)


def toit():
    """toit de trois écailles : chacune recouvre la suivante, bord arrière en arc, arête au milieu ; posé sur les tubes par des colliers"""
    co = lambda x: 0.055 * (1 - (x / 0.60) ** 2); X = np.array([0, 0.055, 0.330, 0.560, 0.6100, 0.6190]); dy = np.array([0.0045, 0.0, -0.0045, -0.0150, -0.0290, -0.0530]); M = Maille('toit', 0.95)
    top = lambda z: 1.8095 + 0.0085 * (1 - ((z - 0.20) / 0.48) ** 2)
    for i, (z0, z1) in enumerate(((-0.290, 0.005), (-0.012, 0.300), (0.283, 0.640))):
        zz = np.linspace(z0, z1, 4); G = []
        for x, d in zip(X, dy):
            a = zz + np.interp(zz, [-0.29, -0.06], [-0.35, 1.0]) * co(x); a = a if i < 2 else np.array([a[0], a[1], a[2] - co(x) * 0.25, z1 + 0.010 - 0.10 * (x / 0.62) ** 4 * 0.3]); G.append([V(x * (1 - 0.030 * (0.6 - z) * 0.9), top(z) + d + (0.0075 * (k / 3) if i < 2 else 0.0) - (0.0020 if k == 0 and i else 0) - (0.010 if i == 0 and k == 0 else 0) - (0.008 if i == 2 and k == 3 else 0), z) for k, z in enumerate(a)])
        N = Nappe(G, plis_r=(1,)); M.nappe(N, 1, np.array([0, 1.4, 3.0]) if i < 2 else 1, 'livree', bords='zf' + ('d' if i == 0 else ''), r=0.0035, prof=0.012 if i < 2 else 0.020); toit.N = getattr(toit, 'N', []) + [N]
        M.rainure(N.ligne(2.70, 0.05, 2.9, 24), 0.0045, 0.0016, 0.30); M.vis([N.en(2.25, k)[0] for k in ((0.35,), (1.5,), (2.6,))[i]], None, 0.0090, 'agrafe')
    M.symetrie(); E.pose(M)


# ===================================================================== avant : ailes, élargisseurs, capot, façade
# lèvre (z, y, x), arête d’épaule et joint avec l’aile, de l’avant vers l’arrière
LEV_AV = [(-1.470, 0.925, 0.700), (-1.420, 0.978, 0.775), (-1.330, 1.020, 0.812), (-1.230, 1.042, 0.826), (-1.120, 1.048, 0.830), (-1.010, 1.038, 0.828), (-0.900, 1.004, 0.822), (-0.815, 0.945, 0.812), (-0.755, 0.868, 0.800), (-0.720, 0.780, 0.790), (-0.700, 0.680, 0.780)]
JOI_AV = [(-1.492, 0.955, 0.640), (-1.440, 1.014, 0.712), (-1.344, 1.062, 0.754), (-1.236, 1.088, 0.770), (-1.120, 1.096, 0.775), (-1.002, 1.084, 0.773), (-0.876, 1.046, 0.768), (-0.780, 0.978, 0.760), (-0.714, 0.888, 0.750), (-0.676, 0.790, 0.742), (-0.655, 0.685, 0.735)]
LEV_AR = [(0.720, 0.700, 0.790), (0.735, 0.800, 0.800), (0.775, 0.900, 0.815), (0.845, 0.985, 0.826), (0.945, 1.045, 0.830), (1.060, 1.075, 0.830), (1.180, 1.080, 0.830), (1.300, 1.060, 0.830), (1.400, 1.005, 0.822), (1.470, 0.930, 0.808), (1.500, 0.870, 0.790)]
JOI_AR = [(0.676, 0.706, 0.745), (0.692, 0.812, 0.752), (0.735, 0.922, 0.762), (0.812, 1.018, 0.770), (0.925, 1.086, 0.775), (1.054, 1.120, 0.776), (1.184, 1.126, 0.776), (1.318, 1.104, 0.774), (1.432, 1.042, 0.764), (1.508, 0.955, 0.746), (1.538, 0.880, 0.722)]


def xyz(l): return [V(q[2], q[1], q[0]) for q in l]


def elargisseur(nom, lev, joi, prof=0.016):
    """bande noire grainée du joint à la lèvre, épaule arrondie, rivets de plastique"""
    L, J = np.array(xyz(lev)), np.array(xyz(joi)); S = J * 0.40 + L * 0.60; S[:, 0] = L[:, 0] - 0.005; S += (J - L) * V(0, 0.20, 0.20); L2 = L * 0.52 + S * 0.48 + V(0.0040, 0, 0); s1, s2 = conge(J, S, L2, 0.0085)
    M = Maille(nom, 1.0); N = Nappe([J, s1, s2, L2, L]); M.nappe(N, 1, [1, 1, 2, 1, 1, 2, 1, 1, 1, 1], 'noir', bords='zdf', r={'z': 0.0045, 'd': 0.004, 'f': 0.003}, prof=prof)
    M.vis([N.en(0.45, k)[0] for k in (0.45, 1.6, 2.8, 4.0, 5.2, 6.4, 7.6, 8.6, 9.5)], None, 0.0090, 'agrafe'); M.rainure(N.ligne(3.45, 0.15, 9.85, 60), 0.0034, 0.0012, 0.35); E.paire(M); return N


def roule(P, dy, dz):
    """ajoute devant chaque rang un point qui plonge : le bord d’attaque s’arrondit avant le joint"""
    P = np.asarray(P, float); return np.vstack([P[:1] + (0, -dy, -dz), P])


# aile avant, de l’élargisseur au capot : crête, versant, creux, joint ; sept stations du nez au tablier
AILE = [[(0.655, 1.032, -1.452), (0.682, 1.084, -1.350), (0.694, 1.110, -1.238), (0.699, 1.118, -1.122), (0.697, 1.108, -0.998), (0.691, 1.080, -0.872), (0.684, 1.034, -0.768)],
        [(0.545, 0.995, -1.462), (0.556, 1.048, -1.360), (0.560, 1.080, -1.246), (0.560, 1.094, -1.124), (0.560, 1.094, -0.996), (0.558, 1.083, -0.868), (0.556, 1.064, -0.764)],
        [(0.405, 0.932, -1.470), (0.412, 0.984, -1.366), (0.416, 1.022, -1.250), (0.418, 1.045, -1.126), (0.420, 1.059, -0.996), (0.422, 1.066, -0.868), (0.424, 1.067, -0.764)],
        [(0.300, 0.884, -1.474), (0.305, 0.940, -1.370), (0.308, 0.982, -1.252), (0.310, 1.012, -1.126), (0.312, 1.034, -0.996), (0.314, 1.050, -0.868), (0.316, 1.060, -0.764)]]
ZCAP = np.array((-1.474, -1.370, -1.252, -1.126, -0.996, -0.868, -0.764))
YVAL, YCRE, YCEN = np.array((0.853, 0.912, 0.960, 0.998, 1.027, 1.049, 1.063)), np.array((0.870, 0.934, 0.986, 1.026, 1.055, 1.076, 1.089)), np.array((0.873, 0.938, 0.992, 1.033, 1.063, 1.084, 1.096))


def aile_avant():
    """aile teintée dans la masse : crête tendue de l’optique à la portière, versant vers le capot"""
    elargisseur('elargAv', LEV_AV, JOI_AV); J = np.array(xyz(JOI_AV))[1:8] + V(-0.0045, 0, 0); r1, r2, r3, r4 = (np.array(q, float) for q in AILE); ra, rb = conge(J, r1, r2, 0.024)
    j0 = V(JOI_AV[0][2], JOI_AV[0][1], JOI_AV[0][0]); G = [np.vstack([J[0] + (j0 - J[0]) * 0.20, J])] + [roule(q, 0.013, 0.012) for q in (ra, rb, r2, r3, r4)]; M = Maille('aileAv', 1.1); N = Nappe(G); M.nappe(N, [2, 1, 2, 1, 1], [1, 2, 1, 1, 1, 1, 1], 'livree', bords='azdf', r={'d': 0.003, 'f': 0.004}, prof=0.012, inverse=True); aile_avant.N = N
    M.rainure(N.ligne(3.30, 1.0, 7.0, 50), 0.0045, 0.0016, 0.30); M.vis([N.en(4.80, k)[0] for k in (1.5, 6.5)], None, 0.0080, 'agrafe'); M.vis(N.en(0.20, 1.4)[0], None, 0.0070, 'agrafe'); E.paire(M)


def capot():
    """capot court : deux joues teintées et, entre elles, trois écailles noires qui se recouvrent ; prise d’air sous la première, ouïes du radiateur sous les autres"""
    z = ZCAP; b = np.array(AILE[3]) - V(0.0042, 0, 0); v = np.column_stack([0 * z + (0.198, 0.202, 0.205, 0.207, 0.208, 0.208, 0.208), YVAL, z - 0.002]); c = np.column_stack([0 * z + (0.146, 0.150, 0.153, 0.155, 0.155, 0.154, 0.153), YCRE, z - 0.004]); i = c + V(-0.016, -0.0120, 0); va, vb = conge(b, v, c, 0.016); ca, cb = conge(v, c, i, 0.0080)
    M = Maille('capot', 1.1); N = Nappe([roule(q, 0.013, 0.012) for q in (b, va, vb, ca, cb, i)]); M.nappe(N, [1, 1, 1, 1, 1], [1, 2, 1, 1, 1, 1, 1], 'livree', bords='azdf', r={'d': 0.003, 'f': 0.004, 'z': 0.0}, prof=0.012, inverse=True); M.rainure(N.ligne(0.55, 1.0, 6.8, 40), 0.0045, 0.0016, 0.25); M.vis([N.en(0.35, k)[0] for k in (1.35, 6.6)], None, 0.0075, 'agrafe'); E.paire(M); capot.N = N
    X = np.array((0.1285, 0.100, 0.052, 0.0)); M = Maille('ecailles', 1.35); yc = lambda x, q: np.interp(q, z, YCEN) - (np.interp(q, z, YCEN) - np.interp(q, z, YCRE) + 0.0125) * (x / 0.130) ** 2 * 1.0; tr = lambda x: 0.034 * (1 - (x / 0.130) ** 2)
    for k, (z0, z1, h0, h1) in enumerate(((-1.440, -1.235, 0.0165, 0.0150), (-1.262, -1.050, -0.0010, 0.0150), (-1.077, -0.850, -0.0010, 0.0150), (-0.877, -0.768, -0.0010, 0.0030))):
        G = []
        for x in X: a = np.linspace(z0, z1, 4); f = np.interp(a, [z0, z1], [1.0 if k == 0 else 1.0, 1.0 if k < 3 else 0.0]); a = a + tr(x) * f; e = np.interp(np.linspace(0, 1, 4), (0, 1), (h0, h1)) * (1 - 0.80 * (x / 0.1285) ** 4); G.append(np.column_stack([0 * a + x, yc(x, a) + e, a]))
        S = Nappe(G); M.nappe(S, 1, [1, 1, 1], 'noir', bords='f' if k else 'df', r=0.0030, prof=0.0160, inverse=True)
        if k == 0: M.vis([S.en(0.35, 0.3)[0], S.en(0.35, 2.6)[0]], None, 0.0055, 'btr')
        elif k < 3: M.vis(S.en(0.35, 2.6)[0], None, 0.0055, 'btr')
    M.symetrie(); E.pose(M, loin=0.7); M = Maille('fond_capot', 0.4); G = [[V(x, yc(0, q) - 0.016, q) for q in np.linspace(-1.468, -0.780, 5)] for x in (0.134, 0.0)]; M.nappe(Nappe(G), 1, 1, 'noir_mat', inverse=True)      # le noir des ouïes
    M.symetrie(); E.pose(M, loin=0.0)


FACE = Galbe('xy', [(0, 0.868, -1.478), (0, 0.80, -1.497), (0, 0.72, -1.492), (0, 0.60, -1.470), (0.20, 0.862, -1.478), (0.20, 0.80, -1.493), (0.20, 0.70, -1.486), (0.20, 0.58, -1.462), (0.33, 0.90, -1.475), (0.33, 0.82, -1.484), (0.33, 0.70, -1.468), (0.30, 0.58, -1.450), (0.45, 0.96, -1.472), (0.45, 0.87, -1.488),
                    (0.56, 1.005, -1.466), (0.58, 0.92, -1.489), (0.66, 1.035, -1.452), (0.66, 0.95, -1.487), (0.70, 0.985, -1.468)], sens=-1, sym=True, lisser=1e-6)
OPT = trace([(0.176, 0.772, 0.012), (0.345, 0.802, 0.06), (0.500, 0.868, 0.06), (0.630, 0.956, 0.010), (0.600, 0.984, 0.014), (0.400, 0.910, 0.08), (0.290, 0.864, 0.06), (0.187, 0.838, 0.012)], 2)
CAL = trace([(0, 0.700), (0.136, 0.700, 0.016), (0.166, 0.748, 0.024), (0.150, 0.832, 0.016), (0, 0.842)], 2)
CU = ((0.2320, 0.8065, 0.0255), (0.3120, 0.8290, 0.0255), (0.3930, 0.8620, 0.0225))
BAS = [(0, 0.683), (0.196, 0.683, 0.010), (0.214, 0.590, 0.03), (0.244, 0.540, 0.020), (0.300, 0.552, 0.020), (0.322, 0.690, 0.06), (0.352, 0.780, 0.05), (0.520, 0.863, 0.06), (0.643, 0.949, 0.012)]
HAUT = [(0.660, 1.0085, 0.012), (0.543, 0.9785), (0.404, 0.9165), (0.299, 0.8690), (0.204, 0.8395, 0.02), (0.158, 0.8480, 0.012), (0.120, 0.8600, 0.012), (0, 0.8610)]


def facade():
    """masque noir : bande d’optiques montante, calandre au milieu, deux mandibules de part et d’autre du treuil"""
    M = Maille('facade', 1.05); ext = trace(BAS + HAUT, 2); c = [tuple(q) for q in ext]; k = min(range(len(c)), key=lambda j: abs(c[j][0]) + abs(c[j][1] - 0.683)); c = c[k:] + c[:k]; g = [tuple(q) for q in CAL]; k = min(range(len(g)), key=lambda j: abs(g[j][0]) + abs(g[j][1] - 0.700)); g = g[k:] + g[:k]
    M.decoupe(FACE, np.array(c + g[::-1]), 'noir', trous=[OPT], pas=0.120, r=0.004, prof=0.014, axe=True); s = lambda *l: FACE.p(np.array(l)); M.vis(s((0.085, 0.853), (0.268, 0.574), (0.600, 0.918), (0.178, 0.692)), None, 0.0080, 'agrafe')
    for k in range(4): y = 0.606 + k * 0.034; M.rainure(s((0.238 + k * 0.006, y), (0.300 + k * 0.006, y + 0.016)), 0.0125, 0.0055, 0.92)                                    # ouïes des mandibules
    M.rainure(FACE.p(lisse([(0.196, 0.758), (0.345, 0.788), (0.505, 0.856), (0.630, 0.940)], 24)), 0.0035, 0.0014, 0.4); M.symetrie(); E.pose(M)
    # optique : platine noire brillante, trois cuvettes à projecteur, jonc de jour en sourcil ; la glace, bombée
    M = Maille('optique', 1.7); d = A._dehors(OPT); n = FACE.n(OPT); h = FACE.p(OPT); K = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) + 0.023, sens=-1); bo = OPT - d * 0.005; fo = K.p(bo); c = M.carte('noir_lisse', 1.0, True); a, b = [M.som(p - q * 0.014) for p, q in zip(h, n)], [M.som(p) for p in fo]; N = len(OPT)
    for i in range(N): M.face((a[i], b[i], b[(i + 1) % N], a[(i + 1) % N]), c)
    M.decoupe(K, bo, 'noir_lisse', trous=[cercle(r, 12, x, y, 15) for x, y, r in CU], pas=0.0, r=0.0, prof=0.0)
    for x, y, r in CU:
        p, nn = K.p((x, y))[0], K.n((x, y))[0]; nn = A._n(nn + V(0, 0, -0.8)); m = viser(p, p + nn); M.tour([(r + 0.0006, 0.0002), (r * 0.62, -0.0230)], 12, 'reflecteur', m, vif=25, a0=15); M.nervure(K.p(cercle(r + 0.0036, 24, x, y)), 0.0042, 0.0016, True); M.tour([(r * 0.63, -0.0231), (r * 0.46, -0.0110), (0, -0.0055)], 9, 'lentille', m, vif=75)
        M.motif(m @ T(0, 0, -0.010), r * 1.30, r * 1.30, A.lentille(r * 0.64), 0.016); M.rainure([app(m, (r * 0.80 * math.cos(q), r * 0.80 * math.sin(q), -0.0100)) for q in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.0020, 0.0010, 0.25, True)
    G = lisse([(0.2000, 0.8290), (0.290, 0.8545), (0.390, 0.8965), (0.500, 0.9430), (0.6000, 0.9720)], 8); P = K.p(G); M.jonc(P, np.linspace(0.0080, 0.0060, len(G)), np.linspace(0.0070, 0.0050, len(G)), K.n(G), 3, 'led', dens=1.2); led = len(M.cartes) - 3
    G2 = lisse([(0.452, 0.8720), (0.530, 0.9170), (0.6060, 0.9560)], 5); M.jonc(K.p(G2), np.linspace(0.0170, 0.0100, len(G2)), 0.0060, K.n(G2), 3, 'ambre', dens=1.2)
    for k in range(16): v = G2[0] + (G2[-1] - G2[0]) * (k + 0.5) / 16; M.rainure(K.p(np.array([v + (-0.006, 0.011), v + (0.006, -0.011)])), 0.0020, 0.0010, 0.35)               # stries du clignotant
    def coeur(Z): k = np.isin(Z.carte, (led, led + 1, led + 2)); e = A.dist_ligne(Z.P[k][:, :2], G)[0]; Z.col[k] *= (0.52 + 0.48 * np.exp(-(e / 0.0021) ** 2))[:, None]
    M.peinture = coeur; nz = V(0.10, 0.05, -1); av = lambda P, e: K.p(np.atleast_2d(np.asarray(P, float)[:, :2])) + V(0, 0, -e); f = [('noir_lisse', av(OPT[(OPT[:, 0] < 0.37)] , 0.013), nz), ('noir_lisse', av(np.vstack([OPT[(OPT[:, 0] > 0.34)]]), 0.0135), nz)] + [(q, av(cercle(r * w, 6, x, y, 15), e), nz) for x, y, r in CU for q, w, e in (('reflecteur', 0.96, 0.0155), ('lentille', 0.58, 0.0170))]
    f += [('led', av(np.array([p + V(0, 0.006), q + V(0, 0.006), q - V(0, 0.005), p - V(0, 0.005)]), 0.018), nz) for p, q in zip(G[:-1:3], G[3::3])]; E.paire(M, loin=A.plaques_loin(M, f))
    M = Maille('glace', 0.9); D = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) - 0.0008 - 0.0050 * A.marche(0, 0.034, A.dist_ligne(np.column_stack([x, y]), OPT, True)[0]), sens=-1); M.decoupe(D, OPT - d * 0.0022, 'verre', pas=0.050, r=0.0, prof=0.0, bords=False); E.paire(M, loin=0)
    # calandre : cadre, lames en écailles ; radiateur et ventilateur derrière
    M = Maille('calandre', 1.2); K = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) + 0.005, sens=-1); P = trace([(0, 0.7015), (0.1350, 0.7015, 0.016), (0.1645, 0.748, 0.024), (0.1485, 0.8305, 0.016), (0, 0.8405), (0, 0.8270), (0.138, 0.8190, 0.012), (0.1510, 0.749, 0.018), (0.1280, 0.7140, 0.010), (0, 0.7140)], 2); M.decoupe(K, P, 'noir_lisse', pas=0.0, r=0.003, prof=0.022, axe=True)
    for j, y in enumerate((0.7395, 0.7670, 0.7945)):
        x1 = float(np.interp(y, [0.714, 0.749, 0.819], [0.128, 0.151, 0.138])); u = np.linspace(0, x1, 4); a = np.column_stack([u, y + 0.010 - 0.012 * np.cos(u / x1 * np.pi * 1.0) * 0.5, 0 * u]); a[:, 2] = K.h(a[:, :2]) + 0.002; b_ = a + V(0, -0.0165, 0.017); M.nappe(Nappe([a, b_]), 1, 1, 'noir_lisse', bords='a', r=0.0018, prof=0.008, inverse=False)
    M.symetrie(); C = Maille('calandre_loin'); C.decoupe(K, np.array([(0, 0.702), (0.134, 0.702), (0.164, 0.748), (0.148, 0.830), (0, 0.840)]), 'noir_lisse', pas=0.0, r=0.0, prof=0.0, bords=False)
    for y, x1 in ((0.742, 0.142), (0.772, 0.142), (0.802, 0.136)): p, q = K.p(np.array([(0, y), (x1, y)])); C.face([C.som(o) for o in (p, q, q + V(0, -0.012, -0.013), p + V(0, -0.012, -0.013))], C.carte('noir_lisse'), [(0, 0), (1e-3, 0), (1e-3, 1e-3), (0, 1e-3)], [(0, 0.75, -0.66)] * 4)
    C.symetrie(); E.pose(M, loin=A.de_loin(C, M))
    M = Maille('radiateur', 0.6); m = T(0, 0.775, -1.405) @ R((1, 0, 0), -8) @ R((0, 1, 0), 180); M.boite((0.400, 0.200, 0.036), m, 'acier_noir', sans='z'); ail = lambda a, b: dict(h=-0.004 * (np.abs((b / 0.011) % 1 - 0.5) < 0.36) * (0.6 + 0.4 * (np.abs((a / 0.0032) % 1 - 0.5) < 0.3)), col=(58, 58, 60)); M.motif(m @ T(0, 0, 0.019), 0.360, 0.172, ail); E.pose(M, loin=0)


def passage_avant():
    """doublure du passage de roue : la voûte sous l’aile, la retombée derrière la roue, une joue contre le cadre ; on ne voit plus le jour au travers"""
    L = np.array(xyz(LEV_AV)); a = L - V(0.009, 0, 0) + A._nn((L - V(0, 0.42, ZAV)) * V(0, 1, 1)) * 0.004; a = np.vstack([a, (0.738, 0.480, -0.668)])
    b = np.array([(0.560, 0.914, -1.462), (0.560, 0.988, -1.422), (0.560, 1.034, -1.335), (0.560, 1.066, -1.232), (0.560, 1.080, -1.120), (0.560, 1.079, -1.010), (0.560, 1.062, -0.900), (0.580, 0.995, -0.795), (0.640, 0.900, -0.704), (0.655, 0.790, -0.676), (0.658, 0.660, -0.668), (0.658, 0.450, -0.668)])
    c = np.array([(0.430, 0.852, -1.456), (0.345, 0.890, -1.425), (0.335, 0.940, -1.335), (0.332, 0.980, -1.232), (0.332, 1.004, -1.120), (0.332, 1.022, -1.010), (0.332, 1.026, -0.900), (0.345, 0.985, -0.850), (0.480, 0.920, -0.784), (0.560, 0.790, -0.722), (0.562, 0.660, -0.720), (0.562, 0.450, -0.720)])
    M = Maille('passageAv', 0.6); N = Nappe([a, b, c]); M.nappe(N, 1, 1, 'dessous'); M.nervure(N.ligne(0.75, 0.5, 10.5, 60), 0.018, 0.003); M.nervure(N.ligne(1.4, 0.5, 9.0, 50), 0.018, 0.003); M.vis([N.en(0.35, k)[0] for k in (2.0, 4.0, 6.0, 9.0)], None, 0.0085, 'agrafe')
    # deux fermetures de plus, sans atlas : de la voûte à la joue intérieure, et du haut du tablier au bord de la planche (d’en bas, on voyait le dessous de l’aile et le dedans de la planche)
    P = [(V(x + 0.020, y + 0.004, z), V(0.2125, j, z)) for z, x, y, j in ((-1.425, 0.345, 0.890, 0.833), (-1.232, 0.332, 0.980, 0.957), (-1.010, 0.332, 1.022, 0.999), (-0.802, 0.345, 1.005, 1.012))]; B = [(V(x, 0.925, z), V(x, y, -0.790)) for x, z, y in ((0, -0.832, 1.074), (0.340, -0.826, 1.034), (0.500, -0.708, 1.042), (0.658, -0.625, 1.018))]
    calque(M, V(0.446, 1.047, -0.955), [(d[0], e[0], e[1], d[1]) for d, e in zip(P[:-1], P[1:])] + [(e[0], d[0], d[1], e[1]) for d, e in zip(B[:-1], B[1:])], (1,))
    K = Maille('passageAv_loin'); K.nappe(Nappe([a - V(0.006, 0.012, 0), b - V(0, 0.034, 0), c - V(0, 0.030, 0)]), np.array([1.0]), np.array([2.0, 4.0, 6.0, 7.5, 9.0]), 'dessous'); E.paire(M, loin=A.de_loin(K, M))
    P = np.array([(-1.455, 0.622), (-1.455, 0.800), (-1.360, 0.905), (-1.240, 0.955), (-1.110, 0.985), (-0.950, 1.008), (-0.860, 1.008), (-0.860, 0.622)]); M = Maille('joueAv', 0.5); D = Galbe('zy', lambda z, y: 0.2125 + 0 * z); M.decoupe(D, P, 'dessous', pas=0.0, r=0.0, prof=0.0)
    for q in np.arange(-1.40, -0.88, 0.085): M.nervure([(0.2125, 0.650, q), (0.2125, 0.880, q)], 0.020, 0.004)
    M.vis([(0.2125, 0.645, q) for q in (-1.42, -1.27, -1.10, -0.90)], (1, 0, 0), 0.0085, 'agrafe'); K = Maille('joueAv_loin'); K.decoupe(D, P[[0, 1, 4, 6, 7]], 'dessous', pas=0.0, r=0.0, prof=0.0, bords=False); E.paire(M, loin=A.de_loin(K, M))


def tablier():
    """paroi des pieds, vue du dedans comme du dehors : elle contourne la roue braquée"""
    X = np.array([(0.0, -0.862), (0.200, -0.862), (0.340, -0.856), (0.430, -0.796), (0.500, -0.738), (0.570, -0.694), (0.658, -0.655)]); G = [[V(x, y, z + dz) for x, z in X] for y, dz in ((0.930, 0.030), (0.780, 0.004), (0.560, 0.0), (0.376, 0.012))]
    M = Maille('tablier', 0.7); N = Nappe(G, plis_k=(5,)); M.nappe(N, 1, [1, 1, 1, 1, 1, 1], 'noir'); [M.nervure(N.travers(k, 0.4, 2.7, 16), 0.016, 0.0040) for k in np.arange(0.5, 5.9, 0.5)]; M.symetrie(); E.pose(M, loin=0.5)


# ===================================================================== flancs : portière, panneaux de caisse, bas de caisse
PORTE = Galbe('zy', [(-0.72, 1.00, 0.757), (-0.72, 0.75, 0.752), (-0.72, 0.50, 0.733), (-0.46, 1.03, 0.752), (-0.46, 0.80, 0.764), (-0.46, 0.50, 0.738), (-0.20, 0.96, 0.758), (-0.20, 0.74, 0.773), (-0.20, 0.50, 0.744), (0.05, 0.94, 0.760), (0.05, 0.74, 0.776), (0.05, 0.50, 0.745), (0.32, 0.96, 0.761), (0.32, 0.76, 0.775), (0.32, 0.50, 0.745),
                    (0.54, 1.03, 0.758), (0.54, 0.80, 0.769), (0.54, 0.50, 0.741), (0.72, 1.00, 0.760), (0.72, 0.80, 0.764), (0.72, 0.50, 0.738)], lisser=1e-6)
VAGUE = [(-0.70, 0.800), (-0.56, 0.742), (-0.40, 0.700), (-0.20, 0.676), (0.02, 0.676), (0.24, 0.704), (0.42, 0.752), (0.56, 0.806), (0.72, 0.880)]          # recouvrement des deux écailles, d’un passage de roue à l’autre
SEUIL_P = [(-0.462, 1.014), (-0.330, 0.973), (-0.160, 0.942), (0.040, 0.930), (0.240, 0.944), (0.400, 0.972), (0.528, 1.010)]                                  # haut de la portière


def coupe(L, z0, z1, n):
    """la portion d’une ligne (z, y) entre deux abscisses, en n pans"""
    c = lisse(L, 80); z = np.linspace(z0, z1, n + 1); return [(float(a), float(np.interp(a, c[:, 0], c[:, 1]))) for a in z]


def flancs():
    """demi-portière et panneaux de caisse, chacun de deux écailles : celle du haut, teintée, recouvre celle du bas, noire"""
    dessous_ = Galbe('zy', lambda z, y: PORTE.h(np.column_stack([z, y])) - 0.0085)
    M = Maille('porte', 1.05); hb = coupe(SEUIL_P, -0.462, 0.528, 7); va = coupe(VAGUE, -0.462, 0.528, 8); c = trace([(*va[0], 0.006)] + [tuple(q) for q in va[1:-1]] + [(*va[-1], 0.006), (*hb[-1], 0.030)] + [tuple(q) for q in hb[-2:0:-1]] + [(*hb[0], 0.030)], 2); M.decoupe(PORTE, c, 'livree', pas=0.135, r=0.0035, prof=0.014)
    bas = trace([(-0.462, 0.560, 0.020), (-0.430, 0.528, 0.030), (0.485, 0.528, 0.040), (0.528, 0.572, 0.030)] + [(z, y + 0.012) for z, y in va[::-1]], 2);
    s = lambda G, *l: G.p(np.array(l)); M.rainure(PORTE.p(np.array([(z, y + 0.016) for z, y in coupe(VAGUE, -0.44, 0.505, 40)])), 0.0040, 0.0014, 0.30)                                  # filet le long du recouvrement
    P = trace([(0.330, 0.846, 0.014), (0.452, 0.868, 0.014), (0.447, 0.906, 0.014), (0.326, 0.884, 0.014)], 5); M.motif(repere(PORTE.p((0.389, 0.876))[0], V(0, 0.17, -1.0), V(0, 1, 0)), 0.150, 0.075, lambda x, y, P=P: _creux(x, y, P), 0.03)                       # empreinte de la poignée
    M.vis(s(PORTE, (-0.440, 0.950), (0.502, 0.940), (0.500, 0.842), (-0.440, 0.742)), None, 0.0070, 'btr')
    h = PORTE.p(np.array(coupe(SEUIL_P, -0.450, 0.515, 7))) + V(-0.0100, -0.0015, 0); M.tube(np.vstack([h[0] + V(-0.004, -0.042, -0.010), h, h[-1] + V(-0.004, -0.042, 0.010)]), 0.0125, 6, 'acier_noir', bouts='')                                    # le tube du haut, où l’on pose le bras
    G = [[V(PORTE.h(np.array([[z, y]]))[0] - 0.036, y, z) for z in (-0.440, -0.10, 0.22, 0.505)] for y in (0.955, 0.900, 0.503)]; G[0] = [V(q[0] + 0.012, float(np.interp(q[2], [a for a, _ in SEUIL_P], [b for _, b in SEUIL_P])) - 0.012, q[2]) for q in G[0]]; N = Nappe(G, plis_r=(1,)); M.nappe(N, 1, 1, 'noir', inverse=True)                     # contre-porte
    po = np.concatenate([N.ligne(1.38, 0.95, 2.45, 16), N.ligne(1.86, 2.35, 1.05, 14)]); M.nervure(po, 0.0085, 0.0035, True); M.couture(np.concatenate([N.ligne(1.10, 0.18, 2.82, 24), N.ligne(1.93, 2.82, 0.18, 24)]), 0.0075, (150, 126, 84), 0.0013, True); pz = N.en(1.62, 1.70)[0]; maille = lambda a, b: np.hypot((a / 0.0135 + 0.5 * (np.floor(b / 0.0117) % 2)) % 1 - 0.5, (b / 0.0117 % 1 - 0.5) * 0.87) < 0.36
    M.motif(repere(pz, V(0, 0, 1), V(0, 1, 0)), 0.40, 0.150, lambda a, b: dict(h=np.where(maille(a, b), -0.0018, 0.0), col=(7, 7, 8), op=maille(a, b) * 0.75), 0.010)                    # vide-poches en filet, piqûre du panneau
    g = N.points(np.array([1.12]), np.linspace(0.42, 0.98, 5))[0]; d = np.array([0.0, 0.020, 0.026, 0.020, 0.0]); ruban(M, g + np.column_stack([-d - 0.0015, 0 * d, 0 * d]), [(-1, 0.05, 0)] * 5, 0.030); M.vis([g[0] + V(-0.0030, 0, 0.012), g[-1] + V(-0.0030, 0, -0.012)], (-1, 0, 0), 0.0065, 'btr')                          # sangle de tirage
    K = Maille('porte_loin'); f = [(PORTE.p(q), 'livree') for q in ([va[0], va[4], hb[3], hb[0]], [va[4], va[-1], hb[-1], hb[3]])] + [(dessous_.p(q), 'noir') for q in ([(-0.462, 0.53), (0.528, 0.53), va[-1], va[4]], [(-0.462, 0.53), va[4], va[0]])]
    for P, mat in f: K.facette(P, V(1, 0, 0), mat)
    E.paire(M, loin=A.de_loin(K, M))
    # écaille du bas, une par côté : le nom doit se lire à droite comme à gauche
    O = Maille(); O.decoupe(dessous_, bas, 'noir', pas=0.0, r=0.0035, prof=0.014)
    for sg in (1, -1):
        M = Maille('porteBas' + 'GD'[sg > 0], 1.10); M.ajoute(O, None if sg > 0 else MIROIR); c = lambda *l: s(dessous_, *l) * (sg, 1, 1); M.vis(c((-0.436, 0.600), (-0.428, 0.555), (0.505, 0.585), (0.475, 0.553), (0.02, 0.545)), None, 0.0080, 'agrafe')
        for z, h in ((-0.375, 0.640), (-0.330, 0.632), (-0.285, 0.624), (0.330, 0.640), (0.375, 0.652), (0.420, 0.664)): M.nervure(c((z, 0.562), (z + 0.026, h)), 0.0150, 0.0042)
        for t, z, y, h, co in (('TARASQUE', 0.020, 0.6080, 0.0420, (152, 151, 147)), ('1000', 0.020 - sg * 0.112, 0.5650, 0.0190, (158, 112, 50))): t = A.ecrire(t, 220, 1.32, 0.20, co, 1.10); M.autocollant(repere(c((z, y))[0], V(0, 0, -sg), V(0, 1, 0)), h * t.shape[1] / t.shape[0], h, t, epais=0.03, relief=0.0007, rug=0.45)
        E.pose(M, loin=0)
    # charnières et loquet
    M = Maille('charniere', 0.9); p = PORTE.p((-0.470, 0.610))[0] + V(-0.003, 0, 0)
    for y in (0.610, 0.900): q = PORTE.p((-0.468, y))[0] + V(0.005, 0, 0); M.tube([q - V(0, 0.026, 0), q + V(0, 0.026, 0)], 0.0085, 6, 'acier_noir', bouts='df'); M.boite((0.046, 0.040, 0.0045), repere(q + V(-0.002, 0, 0.026), V(0, 0, -1), V(0, 1, 0)), 'acier_noir', sans='z'); M.vis([q + V(0.0005, b, 0.034) for b in (-0.011, 0.011)], (1, 0, 0), 0.0050, 'six')
    E.paire(M, loin=0)
    # quart avant : de l’élargisseur à la portière ; il cache le pied du montant
    J = np.array([(z, y) for z, y, x in JOI_AV]); z0 = lambda y: float(np.interp(-y, -J[6:, 1], J[6:, 0])) + 0.006
    M = Maille('quartAv', 1.05); av = coupe(VAGUE, -0.70, -0.4675, 3); av[0] = (z0(0.79), 0.790); c = trace([(*av[0], 0.004), av[1], av[2], (*av[3], 0.005), (-0.4675, 1.018, 0.020), (-0.560, 1.052, 0.03), (z0(1.010), 1.012, 0.010), (z0(0.935), 0.935), (z0(0.865), 0.865)], 2); M.decoupe(PORTE, c, 'livree', pas=0.0, r=0.0035, prof=0.030)
    c = trace([(z0(0.690), 0.690), (-0.668, 0.520, 0.02), (-0.4675, 0.520, 0.012), (av[3][0], av[3][1] + 0.012), (av[2][0], av[2][1] + 0.012), (av[1][0], av[1][1] + 0.012), (av[0][0], av[0][1] + 0.012)], 2); M.decoupe(dessous_, c, 'noir', pas=0.0, r=0.0035, prof=0.030)
    for k in range(3): z = -0.600 + 0.040 * k; M.rainure(s(PORTE, (z, 0.985 - 0.012 * k), (z - 0.014, 0.905 - 0.010 * k)), 0.0135, 0.0065, 0.92)                                         # trois ouïes
    M.vis(s(PORTE, (-0.500, 0.985), (-0.500, 0.765)), None, 0.0070, 'btr'); M.vis(s(dessous_, (-0.500, 0.560), (-0.640, 0.560)), None, 0.0080, 'agrafe'); E.paire(M, loin=0.8)
    # quart arrière : de la portière à l’élargisseur, avec la prise d’air du moteur
    J = np.array([(z, y) for z, y, x in JOI_AR]); z1 = lambda y: float(np.interp(y, J[:5, 1], J[:5, 0])) - 0.006
    M = Maille('quartAr', 1.05); av = coupe(VAGUE, 0.5335, 0.72, 3); av[3] = (z1(0.862), 0.862); air = trace([(0.584, 0.862, 0.012), (0.672, 0.906, 0.012), (0.722, 0.992, 0.010), (0.584, 0.992, 0.012)], 2); c = trace([(*av[0], 0.005), av[1], av[2], (*av[3], 0.004), (z1(0.925), 0.925), (z1(1.000), 1.000), (z1(1.060), 1.060, 0.006), (0.660, 1.052, 0.03), (0.5335, 1.014, 0.020)], 2); M.decoupe(PORTE, c, 'livree', trous=[air], pas=0.0, r=0.0035, prof=0.028)
    c = trace([(0.5335, 0.520, 0.012), (z1(0.700) - 0.004, 0.520, 0.02), (z1(0.704), 0.704), (z1(0.800), 0.800), (av[3][0], av[3][1] + 0.012), (av[2][0], av[2][1] + 0.012), (av[1][0], av[1][1] + 0.012), (av[0][0], av[0][1] + 0.012)], 2); M.decoupe(dessous_, c, 'noir', pas=0.0, r=0.0035, prof=0.030)
    fond = Galbe('zy', lambda z, y: PORTE.h(np.column_stack([z, y])) - 0.026); q = air + A._dehors(air) * 0.004; M.decoupe(fond, q, 'noir_mat', pas=0.0, r=0.0, prof=0.0, bords=False)
    for y in (0.892, 0.921, 0.950, 0.979):                                                                                                                                          # quatre lames en écailles
        zz = float(np.interp(y, [0.862, 0.906, 0.992], [0.584, 0.672, 0.722])); a = np.array([(0.582, y), (zz + 0.002, y)]); G = [PORTE.p(a) + V(-0.0045, 0.004, 0), PORTE.p(a - (0, 0.0145)) + V(-0.0200, 0, 0)]; M.nappe(Nappe([np.array(G[0]), np.array(G[1])]), 1, 1, 'noir', bords='a', r=0.0015, prof=0.006)
    M.vis(s(PORTE, (0.562, 0.988), (0.562, 0.838), (0.764, 1.034)), None, 0.0070, 'btr'); M.vis(s(dessous_, (0.562, 0.560), (0.648, 0.560)), None, 0.0080, 'agrafe'); E.paire(M, loin=0.8)


def _creux(x, y, P, prof=0.007):
    """empreinte creusée : le contour P (z, y), centré, vu en repère local ; pour un motif"""
    c = P - P.mean(0); w = np.stack([-x, y], -1).reshape(-1, 2); d = A.dist_ligne(w, c, True)[0]; i = A.dedans(w, c); e = np.where(i, d, -d).reshape(x.shape); return dict(h=-prof * A.marche(0, 0.010, e), occ=1 - 0.35 * A.marche(0, 0.010, e))


def bas_de_caisse():
    """seuil noir et tube de protection"""
    Z = (-0.664, -0.560, -0.10, 0.40, 0.680); S = [(0.610, 0.497), (0.700, 0.508), (0.738, 0.500), (0.746, 0.470), (0.728, 0.415), (0.690, 0.386), (0.600, 0.374)]; f = lambda z: 0.010 * A.marche(-0.52, -0.66, z) + 0.012 * A.marche(0.55, 0.68, z)
    G = [[V(x - f(z) * (x > 0.65), y, z) for z in Z] for x, y in S]; N = Nappe(G); M = Maille('basCaisse', 0.85); M.nappe(N, [1, 1, 1, 1, 1, 1], 1, 'noir', bords='df', r=0.004, prof=0.02); M.vis([N.en(3.5, k)[0] for k in (0.7, 1.35, 2.0, 2.6, 3.4)], None, 0.0085, 'agrafe')
    for k in np.arange(0.35, 3.8, 0.22): M.nervure(N.travers(k, 0.35, 0.98, 6), 0.010, 0.0025)                                                                                     # seuil strié, où l’on pose le pied
    M.tube(coude([(0.560, 0.390, -0.585), (0.735, 0.418, -0.500), (0.735, 0.418, 0.500), (0.560, 0.390, 0.590)], 0.08, 2), 0.0220, 7, 'acier_noir'); [soudure(M, V(0.735, 0.418, z) + V(-0.021, -0.004, 0), V(-1, -0.15, 0), 0.0155) for z in (-0.28, 0.26)]
    for z in (-0.28, 0.26): M.tube([(0.552, 0.387, z), (0.735, 0.416, z)], 0.0150, 5)
    E.paire(M, loin=0.7)


# ===================================================================== arrière : ailes, benne, hayon, feux, pare-chocs
def aile_arriere():
    elargisseur('elargAr', LEV_AR, JOI_AR, 0.011); J = np.array(xyz(JOI_AR))[3:11] + V(-0.0045, 0, 0)
    r1 = np.array([(0.702, 1.078, 0.800), (0.706, 1.128, 0.908), (0.708, 1.150, 1.052), (0.708, 1.154, 1.188), (0.704, 1.132, 1.330), (0.692, 1.082, 1.440), (0.676, 1.010, 1.505), (0.664, 0.930, 1.528)])
    r2 = np.array([(0.572, 1.094, 0.790), (0.574, 1.122, 0.898), (0.576, 1.130, 1.050), (0.576, 1.128, 1.190), (0.574, 1.116, 1.330), (0.568, 1.090, 1.436), (0.560, 1.050, 1.496), (0.556, 1.000, 1.520)])
    r3 = np.array([(0.446, 1.090, 0.786), (0.446, 1.106, 0.898), (0.446, 1.112, 1.050), (0.446, 1.112, 1.190), (0.446, 1.112, 1.330), (0.446, 1.098, 1.432), (0.446, 1.072, 1.488), (0.446, 1.040, 1.512)])
    k = slice(0, 7); ra, rb = conge(J, r1, r2, 0.024); G = [q[k] for q in (J, ra, rb, r2, r3)]; 
    M = Maille('aileAr', 1.1); N = Nappe(G); M.nappe(N, [2, 1, 2, 1], [1, 1, 1, 1, 1, 1], 'livree', bords='azdf', r={'d': 0.004, 'f': 0.004}, prof=0.012, inverse=True); aile_arriere.N = N
    M.rainure(N.ligne(3.40, 0.05, 5.95, 50), 0.0045, 0.0016, 0.30); M.vis([N.en(3.80, q)[0] for q in (0.6, 2.4, 5.4)], None, 0.0080, 'agrafe'); E.paire(M)


ARR = Galbe('xy', [(0, 1.09, 1.500), (0, 0.98, 1.512), (0, 0.86, 1.508), (0.30, 1.09, 1.500), (0.30, 0.98, 1.512), (0.30, 0.86, 1.508), (0.45, 1.06, 1.498), (0.45, 0.95, 1.512), (0.45, 0.80, 1.512), (0.60, 1.04, 1.496), (0.60, 0.93, 1.519), (0.60, 0.80, 1.523), (0.720, 0.990, 1.500), (0.746, 0.955, 1.505), (0.722, 0.880, 1.534), (0.730, 0.800, 1.540)], sym=True, lisser=1e-6)
FEU = trace([(0.476, 0.884, 0.012), (0.612, 0.886, 0.05), (0.690, 0.908, 0.020), (0.714, 0.950, 0.012), (0.640, 0.966, 0.06), (0.560, 0.990, 0.06), (0.476, 1.012, 0.012)], 2)


def passage_arriere():
    """doublure du passage : la voûte sous l’aile ; la joue ne ferme que derrière l’essieu : devant, on voit le moteur, le variateur et le combiné"""
    L = np.array(xyz(LEV_AR)); a = L - V(0.009, 0, 0) + A._nn((L - V(0, 0.42, ZAR)) * V(0, 1, 1)) * 0.004; M = Maille('passageAr', 0.6)
    b = np.array([(0.600, 0.700, 0.696), (0.600, 0.806, 0.708), (0.600, 0.916, 0.742), (0.600, 1.012, 0.812), (0.590, 1.064, 0.920), (0.590, 1.088, 1.056), (0.590, 1.090, 1.186), (0.590, 1.074, 1.320), (0.590, 1.030, 1.425), (0.590, 0.955, 1.484), (0.590, 0.800, 1.500)]); c = b.copy(); c[:, 0] = 0.440; c[:3, 0] = 0.520; c[:3, 2] -= 0.004; c[4:9, 1] -= 0.004
    N = Nappe([a, b, c]); M.nappe(N, 1, 1, 'dessous'); [M.nervure(N.ligne(q, 0.5, 9.5, 60), 0.018, 0.003) for q in (0.70, 1.35)]; M.vis([N.en(0.35, k)[0] for k in (1.5, 4.0, 6.5, 9.0)], None, 0.0085, 'agrafe')
    P = np.array([(1.085, 1.082), (1.180, 1.086), (1.320, 1.070), (1.425, 1.026), (1.484, 0.952), (1.500, 0.700), (1.220, 0.700)]); D = Galbe('zy', lambda z, y: 0.4405 + 0 * z); M.decoupe(D, P, 'dessous', pas=0.0, r=0.0, prof=0.0); [M.nervure([(0.4405, 0.74, q), (0.4405, 1.0, q)], 0.020, 0.004) for q in (1.20, 1.29, 1.38)]
    calque(M, V(0.515, 0.877, 1.492), [[V(x, y, 1.4785) for x, y in ((0.398, 0.806), (0.485, 0.806), (0.485, 0.900), (0.398, 0.900))]], (1,))  # bavette derrière le raccord du hayon et de la joue du feu
    K = Maille('passageAr_loin'); K.nappe(N, np.array([1.0]), np.array([2.0, 4.0, 6.0, 7.5, 9.0]), 'dessous'); K.decoupe(D, P[[0, 2, 4, 5, 6]], 'dessous', pas=0.0, r=0.0, prof=0.0, bords=False); E.paire(M, loin=A.de_loin(K, M))


def arriere():
    """joues noires et feux, hayon de deux écailles au nom de la machine, barre de poussée au-dessus de la roue de secours"""
    M = Maille('queue', 1.05); D = ARR; s = lambda *l: D.p(np.array(l))
    M.decoupe(D, trace([(0.452, 0.812, 0.02), (0.680, 0.800, 0.03), (0.7125, 0.868), (0.7360, 0.946), (0.7370, 0.972, 0.010), (0.676, 0.996), (0.562, 1.036), (0.452, 1.058, 0.010)], 2), 'noir', trous=[FEU], pas=0.0, r=0.004, prof=0.020)
    M.vis(s((0.468, 1.034), (0.470, 0.836), (0.672, 0.826)), None, 0.0080, 'agrafe'); [M.rainure(s((0.500 + k * 0.036, 0.836), (0.514 + k * 0.036, 0.862)), 0.0110, 0.0050, 0.9) for k in range(4)]; E.paire(M)
    # feu : cuvette à réflecteur prismatique, guide de lumière en chevron, clignotant ; une seule glace fumée, bombée
    M = Maille('feu_ar', 1.7); d = A._dehors(FEU); h, n = D.p(FEU), D.n(FEU); K = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) - 0.018); bo = FEU - d * 0.004; fo = K.p(bo); c = M.carte('noir_lisse', 1.0, True); a, b = [M.som(p - q * 0.010) for p, q in zip(h, n)], [M.som(p) for p in fo]; N = len(FEU)
    for i in range(N): M.face((a[(i + 1) % N], b[(i + 1) % N], b[i], a[i]), c)
    M.decoupe(K, bo, 'feu_fond', pas=0.0, bords=False); p0 = K.p((0.590, 0.940))[0]; m = repere(p0, V(1, -0.10, 0), V(0.10, 1, 0)); pri = lambda u, v: dict(h=0.0016 * (np.abs(((u + v) / 0.0085) % 1 - 0.5) + np.abs(((u - v) / 0.0085) % 1 - 0.5)), op=(np.abs(v) < 0.018) * (np.abs(u) < 0.085) * 1.0); M.motif(m, 0.190, 0.060, pri, 0.02)
    g = cintre([(0.4900, 0.9930, 0), (0.6350, 0.9490, 0), (0.6960, 0.9395, 0), (0.6750, 0.9130, 0), (0.6050, 0.9010, 0), (0.4900, 0.8990, 0)], (0, 0.05, 0.007, 0.012, 0.05, 0), 3, 0.0008)[:, :2]; G = K.p(g); M.jonc(G, 0.0125, 0.0100, K.n(g), 3, 'feu', dens=1.1); u = np.array([(0.4900, 0.9270), (0.6300, 0.9250)]); M.jonc(K.p(u), 0.0130, 0.0080, K.n(u), 3, 'ambre')
    av = lambda P, e: K.p(np.asarray(P, float)[:, :2]) + V(0, 0, e); f = [('feu_fond', av(FEU + d * 0.002, 0.010)[::2], V(0, 0, 1))]
    f += [('feu', av([p + w * 0.007, q + w * 0.007, q - w * 0.007, p - w * 0.007], 0.014), V(0, 0, 1)) for p, q, w in ((V(0.490, 0.993), V(0.680, 0.940), V(0.27, 0.96)), (V(0.675, 0.912), V(0.490, 0.899), V(-0.07, 1.0)))]; E.paire(M, loin=A.plaques_loin(M, f))
    M = Maille('glace_ar', 0.9); K2 = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) + 0.0008 + 0.0040 * A.marche(0, 0.028, A.dist_ligne(np.column_stack([x, y]), FEU, True)[0])); M.decoupe(K2, FEU - d * 0.0022, 'verre_rouge', pas=0.050, r=0.0, prof=0.0, bords=False); E.paire(M, loin=0)
    # hayon
    li = [(0, 0.934), (0.150, 0.936), (0.300, 0.944), (0.4400, 0.962)]; M = Maille('hayon', 1.2); deux = lambda P: [*P, *[(-q[0], *q[1:]) for q in P[::-1] if q[0] > 0]]; M.decoupe(D, trace(deux([(0, 0.934), (0.150, 0.936), (0.300, 0.944), (0.4400, 0.962, 0.006), (0.4400, 1.052, 0.020), (0.330, 1.076, 0.05), (0, 1.080)]), 2), 'livree', pas=0.0, r=0.0035, prof=0.016); bas = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) - 0.0085)
    M.decoupe(bas, trace(deux([(0, 0.862), (0.430, 0.862, 0.02), (0.4400, 0.974), (0.300, 0.956), (0.150, 0.948), (0, 0.946)]), 2), 'noir', pas=0.0, r=0.0035, prof=0.016); [M.rainure(D.p(np.array([(e * x, y + 0.015) for x, y in coupe(li, 0, 0.424, 20)])), 0.0040, 0.0014, 0.30) for e in (1, -1)]
    M.vis(D.p(np.array([(e, y) for e in (0.418, -0.418) for y in (1.036, 0.982)])), None, 0.0070, 'btr'); M.vis(bas.p(np.array([(e, y) for e in (0.418, -0.418) for y in (0.884, 0.940)])), None, 0.0080, 'agrafe')
    t = A.ecrire('TARASQUE', 200, 1.30, 0.20, (40, 41, 43), 1.12); l = 0.470; M.autocollant(repere(D.p((0, 1.007))[0], V(1, 0, 0), V(0, 1, 0)), l, l * t.shape[0] / t.shape[1], t, epais=0.03, relief=0.0010)
    for x, q, hh in ((-0.335, '1000', 0.030), (0.340, '4×4', 0.030)): t = A.ecrire(q, 120, 1.25, 0.20, (150, 150, 150), 1.05); M.autocollant(repere(bas.p((x, 0.906))[0], V(1, 0, 0), V(0, 1, 0)), hh * t.shape[1] / t.shape[0], hh, t, epais=0.02, relief=0.0006)
    m = repere(bas.p((0, 0.905))[0], V(1, 0, 0), V(0, 1, 0)); M.extrude(trace([(-0.070, -0.022, 0.010), (0.070, -0.022, 0.010), (0.062, 0.022, 0.010), (-0.062, 0.022, 0.010)], 2), 0.010, m, 'noir_lisse', ch=0.003); M.boite((0.092, 0.020, 0.010), m @ T(0, 0.004, 0.014), 'acier_noir', effile=(0.94, 0.7), sans='z')          # poignée
    K = Maille('hayon_loin'); [K.facette(D.p(np.array([(0, 0.934), (e * 0.44, 0.962), (e * 0.44, 1.060), (0, 1.080)])) + V(0, 0, 0.006), V(0, 0, 1), 'livree') for e in (1, -1)]; [K.facette(bas.p(np.array([(0, 0.862), (e * 0.44, 0.862), (e * 0.44, 0.97), (0, 0.945)])) + V(0, 0, 0.002), V(0, 0, 1), 'noir') for e in (1, -1)]; E.pose(M, loin=A.de_loin(K, M))
    M = Maille('arceau_benne', 0.9); M.tube(coude([(0.415, 1.040, 1.466), (0.405, 1.183, 1.492), (0, 1.187, 1.494)], (0, 0.055, 0), 3), 0.0160, 7, 'acier_noir', bouts='d'); m = viser(V(0.4135, 1.096, 1.476), V(0.4135, 1.2, 1.4865)); M.tour([(0.030, -0.0040), (0.030, 0.0020), (0.0160, 0.0040)], 8, 'caoutchouc', m, vif=40); M.symetrie(); E.pose(M)


def benne():
    """bac de plastique grainé : fond nervuré, parois, rebord qui passe sous les ailes ; devant, elle se resserre entre les combinés"""
    y0, y1 = 0.888, 1.098; P = [(0.336, 0.740), (0.352, 0.800), (0.398, 0.870), (0.402, 1.100), (0.402, 1.488)]; M = Maille('benne', 0.8)
    N = Nappe([[V(x - 0.014, y0, z) for x, z in P], [V(x, y0 + 0.020, z) for x, z in P], [V(x + 0.004, y1 - 0.014, z) for x, z in P], [V(x + 0.012, y1, z) for x, z in P], [V(max(x + 0.030, 0.452 if z > 0.80 else 0), y1 + 0.002, z) for x, z in P]], plis_r=(1,), plis_k=(1, 2)); M.nappe(N, 1, 1, 'noir'); [M.nervure(N.travers(k, 0.8, 2.2, 8), 0.024, 0.005) for k in (2.35, 2.75, 3.25, 3.62)]
    G = [[V(0, y0, z) for z in (0.740, 1.488)], [V(0.322, y0, 0.740), V(0.388, y0, 1.488)]]; M.nappe(Nappe(G), 1, 1, 'noir'); [M.nervure([(x, y0, 0.78), (x, y0, 1.46)], 0.026, 0.007) for x in (0.05, 0.15, 0.25, 0.35)]
    f = Nappe([[V(0, y, z), V(0.334, y, z)] for y, z in ((y1 + 0.002, 0.722), (y1, 0.734), (y1 - 0.014, 0.738), (y0, 0.742))], plis_r=(1, 2)); M.nappe(f, 1, 1, 'noir', bords='a', r=0.003, prof=0.030, inverse=True); [M.nervure(f.travers(k, 2.05, 2.9, 6), 0.024, 0.005) for k in (0.2, 0.6)]
    g = Nappe([[V(0, y, 1.486), V(0.402, y, 1.486)] for y in (1.074, y0)]); M.nappe(g, 1, 1, 'noir'); M.symetrie(); K = Maille('benne_loin')
    K.facette([V(-0.38, 0.95, 1.482), V(0.38, 0.95, 1.482), V(0.34, 0.95, 0.745), V(-0.34, 0.95, 0.745)], V(0, 1, 0), 'noir'); K.facette([V(-0.34, 0.95, 0.745), V(0.34, 0.95, 0.745), V(0.34, 1.096, 0.735), V(-0.34, 1.096, 0.735)], V(0, 0, 1), 'noir')
    for e in (1, -1): K.facette([V(e * x, y, z) for x, y, z in ((0.390, 0.95, 0.80), (0.390, 0.95, 1.482), (0.412, 1.098, 1.482), (0.400, 1.098, 0.80))], V(-e, 0.1, 0), 'noir'); K.facette([V(e * x, 1.098, z) for x, z in ((0.400, 0.80), (0.412, 1.482), (0.452, 1.482), (0.452, 0.80))], V(0, 1, 0), 'noir')
    E.pose(M, loin=A.de_loin(K, M))
    M = Maille('dessous_benne', 0.4); q = [(0.31, 0.742), (0.31, 0.840), (0.385, 0.900), (0.385, 1.486)]; M.nappe(Nappe([[V(0, y0 - 0.006, z) for _, z in q], [V(x, y0 - 0.006, z) for x, z in q], [V(x + 0.024, y0 + 0.10, z) for x, z in q]], plis_r=(1,)), 1, 1, 'dessous', inverse=True); M.symetrie()
    calque(M, V(0.192, 0.882, 1.193), [[V(0.003, y, z) for y, z in q] for q in (((0.735, 0.800), (0.882, 0.800), (0.882, 1.320), (0.735, 1.320)), ((0.790, 1.320), (0.882, 1.320), (0.882, 1.484), (0.838, 1.484)))]); E.pose(M, loin=0)  # cloison debout sur le silencieux : plus de jour d’un flanc à l’autre


def secours():
    """la roue de secours, couchée dans la benne ; seules les faces qu’on en voit sont livrées. Deux sangles, un cliquet. Une pièce à part : le jeu peut l’ôter quand la benne porte autre chose"""
    def partiel(P, garde, nom):
        f = P.fini(); g = garde(f['p'], f['n'], np.array([i['mat'] for i in f['iles']])[f['ile']]); S = Maille(nom, P.dens); S.cartes = P.cartes; S.modele = P; S._fini = {k: (v if k == 'iles' else v[g]) for k, v in f.items()}; return S
    c = V(0, 0.900 + 0.125 + 0.002, 1.112); E.piece('secours', pivot=c); m = T(*c) @ R((0, 0, 1), 90) @ R((1, 0, 0), 9); vers = lambda n: n[..., 0].mean(1)
    P = partiel(trains.P, lambda p, n, k: p[..., 0].max(1) > 0.012, 'secours_pneu'); J = partiel(trains.J, lambda p, n, k: (p[..., 0].mean(1) > 0.0) & (vers(n) > -0.15) & ~np.isin(k, ('zingue', 'acier', 'acier_noir')), 'secours_jante')
    E.pose(P, 'secours', m, A.pneu_loin(trains.P, F['r'][0], F['l'][0], F['jante'], 0.0235, 9)); E.pose(J, 'secours', m, 0)
    M = Maille('sangles', 1.0); y = c[1] + 0.128; d = 0.0225
    for x in (-0.150, 0.150):
        w = [(1.060, 0.746), (1.150, 0.768), (y + 0.0005, 0.812), (y + 0.0035, 1.112), (y + 0.0005, 1.412), (1.150, 1.456), (1.070, 1.480)]; N = Nappe([[V(x + a, yy, zz) for yy, zz in w] for a in (-d, d)], plis_k=(2, 4)); M.nappe(N, 1, 1, 'sangle', bords='az', r=0.0, prof=0.0022)
        for a in (0.10, 0.90): M.couture(N.ligne(a, 0.05, 5.95, 150), 0.0060, (196, 178, 140), 0.0012)
    m = T(-0.150, y + 0.0045, 0.985) @ R((1, 0, 0), -90); M.boite((0.056, 0.084, 0.0050), m @ T(0, 0, 0.002), 'zingue', sans='z'); M.boite((0.050, 0.060, 0.016), m @ T(0, 0.008, 0.012), 'acier_noir', effile=(0.96, 0.7), sans='z'); M.tube([app(m, (-0.031, -0.022, 0.012)), app(m, (0.031, -0.022, 0.012))], 0.0065, 6, 'zingue', bouts='df'); E.pose(M, 'secours', loin=0.6)


def pare_chocs_ar():
    r = 0.0205; M = Maille('pare_chocs_ar', 0.9); M.tube(coude([(0.480, 0.788, 1.494), (0.400, 0.780, 1.5305), (0, 0.780, 1.5305)], (0, 0.14, 0), 3), r, 7, bouts='d'); M.tube([(0.330, 0.868, 1.440), (0.330, 0.784, 1.520)], 0.0165, 7); soudure(M, V(0.330, 0.795, 1.509), A._n(V(0, 0.84, -0.80)), 0.0175); M.tube(coude([(0.118, 0.637, 1.340), (0.128, 0.633, 1.462), (0.150, 0.774, 1.527)], (0, 0.05, 0), 2), 0.0165, 7); soudure(M, V(0.1485, 0.7645, 1.5225), A._n(V(-0.14, -0.90, -0.42)), 0.0175)
    M.extrude(trace([(0.030, 0.716, 0.008), (0.110, 0.716, 0.02), (0.124, 0.765), (0.010, 0.765)], 1), 0.006, T(0, 0, 1.5265), 'acier_noir', faces='Zz', vif=30); demi(M)
    M.boite((0.052, 0.052, 0.086), T(0, 0.700, 1.509), 'acier_noir', sans='z'); M.boite((0.040, 0.040, 0.004), T(0, 0.700, 1.5505), 'noir_mat', sans='z'); M.nervure([(sx * 0.026, 0.700 + sy * 0.026, 1.5525) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 0.006, 0.002, True); M.tube([(-0.034, 0.700, 1.512), (0.034, 0.700, 1.512)], 0.0075, 6, 'zingue', bouts='df')
    K = Maille('pare_chocs_ar_loin'); K.tube([(-0.330, 0.852, 1.462), (-0.446, 0.784, 1.520), (0.446, 0.784, 1.520), (0.330, 0.852, 1.462)], r, 4); [K.tube([(e * 0.118, 0.637, 1.340), (e * 0.128, 0.633, 1.462), (e * 0.150, 0.774, 1.527)], 0.0165, 3) for e in (1, -1)]; E.pose(M, loin=A.de_loin(K, M))


# ===================================================================== dessous, moteur, variateur, échappement
def dessous():
    """sabot d’aluminium de bout en bout, relevé devant et derrière ; plancher strié ; cloison derrière les sièges, qui enjambe les bras tirés"""
    y = lambda x, z: 0.3605 + np.interp(-z, [0, 1.300, 1.360, 1.522], [0, 0, 0.022, 0.126]) + np.interp(z, [0, 1.255, 1.420], [0, 0, 0.060]); G = Galbe('xz', y, sens=-1); M = Maille('sabot', 0.5)
    M.decoupe(G, trace([(0, -1.522), (0.120, -1.522, 0.02), (0.132, -1.330), (0.128, -0.955, 0.04), (0.300, -0.780, 0.05), (0.300, 0.700, 0.05), (0.122, 0.880, 0.04), (0.118, 1.390, 0.02), (0, 1.390)], 1), 'alu_mat', pas=0.0, r=0.003, prof=0.012, axe=True, lignes=[np.array([(0.0, -1.350), (0.130, -1.350)]), np.array([(0.0, 1.262), (0.117, 1.262)])])
    for z in (-1.440, -1.220, -1.020, -0.60, -0.30, 0.0, 0.30, 0.60, 1.02, 1.20): M.rainure(G.p(np.array([(0.0, z), (0.062, z)])), 0.026, 0.005, 0.8)
    M.vis(G.p(np.array([(0.104, z) for z in (-1.49, -1.30, -1.02, 0.98, 1.22, 1.36)] + [(0.270, z) for z in (-0.70, -0.30, 0.10, 0.50)])), None, 0.0085, 'btr'); M.symetrie(); E.pose(M, loin=0.4)
    X = np.array([(0.086, -0.856), (0.340, -0.850), (0.430, -0.790), (0.498, -0.734), (0.520, -0.719), (0.606, -0.680), (0.622, -0.670), (0.712, -0.625)]); Y = (0.373, 0.373, 0.373, 0.373, 0.413, 0.413, 0.504, 0.508); M = Maille('plancher', 0.95)
    N = Nappe([[V(x, max(y, min(y + 0.100, 0.505)), z), V(x, y, z + 0.200), V(x, y, 0.338)] for (x, z), y in zip(X, Y)], plis_r=(3, 4, 5, 6), plis_k=(1,)); M.nappe(N, 1, 1, 'noir')
    pic = lambda a, b: dict(h=0.0036 * (np.abs(((a + 0.021 * (np.floor(b / 0.030) % 2)) / 0.042 % 1) - 0.5) < 0.36) * (np.abs((b / 0.030 % 1) - 0.5) < 0.20)); M.motif(T(0.350, 0.373, -0.330) @ R((1, 0, 0), -90), 0.480, 0.560, pic, 0.012); M.vis([(0.120, 0.373, -0.60), (0.590, 0.413, -0.40), (0.590, 0.413, -0.10), (0.120, 0.373, -0.10)], (0, 1, 0), 0.0070, 'btr'); M.symetrie(); E.pose(M, loin=0.3)
    P = [(0.375, 0.330), (0.520, 0.345), (0.548, 0.480), (0.610, 0.545), (0.880, 0.562)]; M = Maille('cloison', 0.6); N = Nappe([[V(x, y_, z) for y_, z in P] for x in (0, 0.300, 0.620)], plis_k=(1, 2, 3)); M.nappe(N, 1, 1, 'noir', bords='f', r=0.003, prof=0.014, inverse=True); [M.nervure(N.travers(k, 0, 1.95, 12), 0.018, 0.0045) for k in (3.25, 3.5, 3.75)]; M.symetrie(); E.pose(M, loin=0.4)


def moteur():
    """bicylindre en ligne de 999 cm³, en travers derrière les sièges : carter, cylindres, culasse, couvre-culasse, deux bobines, admission devant, collecteur derrière"""
    M = Maille('bloc', 0.6); x0 = 0.030; M.boite((0.330, 0.215, 0.255), T(x0, 0.498, 0.768), 'moteur', ch=0.026, dens=0.7); M.boite((0.200, 0.150, 0.110), T(x0 - 0.02, 0.462, 0.930), 'moteur', ch=0.022, sans='z', dens=0.6)
    c = T(x0, 0.600, 0.770) @ R((1, 0, 0), -90 + 13); M.boite((0.236, 0.150, 0.112), c @ T(0, 0, 0.054), 'alu', ch=0.018, sans='zZ'); M.boite((0.262, 0.178, 0.062), c @ T(0, 0, 0.138), 'moteur', ch=0.016); M.boite((0.232, 0.138, 0.044), c @ T(0, 0, 0.190), 'noir_lisse', ch=0.016, effile=(0.95, 0.90), sans='z')
    for sx in (-1, 1): M.tour([(0.020, 0), (0.0185, 0.016), (0.0125, 0.020), (0, 0.021)], 8, 'caoutchouc', c @ T(sx * 0.058, 0, 0.211), vif=40, bande=True); [M.vis(app(c, (sx * 0.1315, q, 0.138)), None, 0.0060, 'six') for q in (-0.055, 0.0, 0.055)]
    for k in range(3): M.nervure([app(c, (-0.118, -0.0755, 0.020 + 0.034 * k)), app(c, (0.118, -0.0755, 0.020 + 0.034 * k))], 0.008, 0.0030); M.nervure([app(c, (-0.118, 0.0755, 0.020 + 0.034 * k)), app(c, (0.118, 0.0755, 0.020 + 0.034 * k))], 0.008, 0.0030)
    for k in range(5): M.nervure([(x0 - 0.130 + 0.065 * k, 0.420, 0.896), (x0 - 0.130 + 0.065 * k, 0.575, 0.896)], 0.010, 0.0035)
    m = T(0.194, 0.505, 0.760) @ VERS_X; M.tour([(0.096, 0), (0.094, 0.036), (0.080, 0.050), (0, 0.054)], 14, 'moteur', m, vif=32); M.vis([app(m, (0.087 * math.cos(rad(a)), 0.087 * math.sin(rad(a)), 0.047)) for a in range(0, 360, 45)], None, 0.0055, 'six'); M.tour([(0.034, 0), (0.034, 0.062), (0.028, 0.070), (0, 0.071)], 9, 'noir_lisse', T(0.150, 0.432, 0.880) @ R((0, 1, 0), 40), vif=35, bande=True)       # carter d’allumage, filtre à huile
    M.tour([(0.030, 0), (0.029, 0.125), (0.018, 0.132), (0, 0.133)], 8, 'acier_noir', T(x0 - 0.02, 0.625, 0.895) @ VERS_X, vif=35, bande=True)                                      # démarreur
    for sx in (-1, 1): a = app(c, (sx * 0.058, 0.085, 0.140)); M.tour([(0.030, 0), (0.030, 0.034), (0.026, 0.036), (0.026, 0.062)], 9, 'alu', viser(a, a + V(0, 0.10, -1)), vif=35, mats=['caoutchouc', 'alu', 'alu'], bande=True)          # papillons
    M.boite((0.270, 0.105, 0.092), T(x0, 0.788, 0.622) @ R((1, 0, 0), 8), 'noir', ch=0.018)                                                                                          # caisson d’admission
    [M.nervure([(x0 - 0.110 + 0.044 * k, 0.8425, 0.585), (x0 - 0.110 + 0.044 * k, 0.8455, 0.655)], 0.009, 0.0035) for k in range(6)]
    K = Maille('bloc_loin'); K.boite((0.320, 0.420, 0.260), T(x0, 0.600, 0.780), 'moteur', effile=(0.8, 0.8)); E.pose(M, loin=A.de_loin(K, M))
    # durites d’eau, faisceau, gaines d’air jusqu’aux bouches hautes, derrière les appuie-tête
    M = Maille('durites', 0.8); M.tube(lisse([(0.120, 0.700, 0.690), (0.205, 0.690, 0.650), (0.232, 0.600, 0.640), (0.200, 0.470, 0.620), (0.090, 0.420, 0.580)], 6), 0.0155, 6, 'caoutchouc'); M.tube(lisse([(0.150, 0.560, 0.880), (0.215, 0.640, 0.900), (0.225, 0.740, 0.850), (0.180, 0.800, 0.790)], 5), 0.0110, 5, 'caoutchouc'); M.tube(lisse([(-0.050, 0.835, 0.800), (0.060, 0.862, 0.815), (0.170, 0.820, 0.830), (0.255, 0.700, 0.800), (0.262, 0.560, 0.830)], 6), 0.0075, 4, 'caoutchouc')
    E.pose(M, loin=0); M = Maille('gaine', 0.9); P = lisse([(0.250, 0.800, 0.655), (0.252, 0.900, 0.688), (0.250, 1.020, 0.690)], 3); M.tube(P, 0.0330, 7, 'caoutchouc', bouts=''); [M.nervure(np.array([P[0] + (P[-1] - P[0]) * t + V(0.0330 * math.cos(a), 0, 0.0330 * math.sin(a)) + V(0, 0, 0.012 * math.sin(math.pi * t)) for a in np.linspace(0, 2 * np.pi, 19)[:-1]]), 0.007, 0.0040, True) for t in np.linspace(0.08, 0.92, 9)]
    M.boite((0.150, 0.100, 0.056), T(0.250, 1.066, 0.691), 'noir', ch=0.010); [M.rainure([(0.190, 1.036 + 0.018 * k, 0.7185), (0.310, 1.036 + 0.018 * k, 0.7185)], 0.0100, 0.0060, 0.92) for k in range(4)]; M.vis([(0.184, 1.106, 0.7185), (0.316, 1.106, 0.7185)], (0, 0, 1), 0.0045, 'btr'); E.paire(M, loin=0.5)
    # variateur, à gauche : carter allongé nervuré, tendu entre les deux poulies
    M = Maille('variateur', 0.85); a, b = (0.725, 0.520), (0.975, 0.578); r0, r1 = 0.102, 0.122; t0 = math.atan2(b[1] - a[1], b[0] - a[0]); w = np.concatenate([np.column_stack([a[0] + r0 * np.cos(t), a[1] + r0 * np.sin(t)]) for t in [t0 + np.linspace(rad(95), rad(265), 7)]] + [np.column_stack([b[0] + r1 * np.cos(t), b[1] + r1 * np.sin(t)]) for t in [t0 + np.linspace(rad(-85), rad(85), 8)]]); ct = np.mean([a, b], 0); B = []
    for k, x in ((1.0, 0.170), (1.0, 0.256), (1.045, 0.258), (1.045, 0.270), (0.965, 0.276), (0.90, 0.306), (0.78, 0.319), (0.34, 0.321)): B.append(np.column_stack([np.full(len(w), -x), ct[1] + (w[:, 1] - ct[1]) * k, ct[0] + (w[:, 0] - ct[0]) * k]))
    c = M.carte('noir', 1.0, True); n = len(w); ids = [[M.som(p) for p in q] for q in B]
    for i in range(len(B) - 1):
        for j in range(n): M.face((ids[i][j], ids[i][(j + 1) % n], ids[i + 1][(j + 1) % n], ids[i + 1][j]), c)
    k = M.som(B[-1].mean(0)); [M.face((ids[-1][j], ids[-1][(j + 1) % n], k), c) for j in range(n)]; M.vis(B[3][::2] * 0.6 + B[4][::2] * 0.4, (-1, 0, 0), 0.0060, 'six')
    for (z, y), r in ((a, 0.068), (b, 0.084)): [M.nervure([(-0.3205, y + 0.020 * math.sin(rad(t)), z + 0.020 * math.cos(rad(t))), (-0.312, y + r * math.sin(rad(t)), z + r * math.cos(rad(t)))], 0.007, 0.0030) for t in range(0, 360, 30)]
    M.tube(lisse([(-0.215, 0.600, 0.700), (-0.222, 0.690, 0.672), (-0.246, 0.800, 0.655)], 3), 0.0300, 8, 'caoutchouc', bouts=''); t = A.ecrire('CVT', 80, 1.2, 0.1, (120, 120, 120)); M.autocollant(repere(V(-0.3208, 0.552, 0.850), V(0, 0.23, 1), V(0, 1, -0.23)), 0.060, 0.060 * t.shape[0] / t.shape[1], t, epais=0.01, relief=0.0008); E.pose(M)


def echappement():
    """deux tubes, un collecteur, un silencieux ovale en travers sous la benne, sortie à droite ; tôle perforée au-dessus"""
    def patine(Z): A.chauffe(Z, np.clip((Z.P[:, 2] - 0.86) / 0.62, 0, 1), Z.P[:, 2] < 1.30)
    M = Maille('echappement', 0.8); M.peinture = patine; g = V(0.030, 0.742, 1.300)
    for sx in (-1, 1): M.tube(lisse([(0.030 + sx * 0.058, 0.722, 0.895), (0.030 + sx * 0.058, 0.712, 0.950), (0.030 + sx * 0.046, 0.678, 1.010), (0.030 + sx * 0.018, 0.668, 1.080)], 3), 0.0200, 7, 'inox', bouts=''); M.tour([(0.034, -0.004), (0.034, 0.004), (0.020, 0.006)], 8, 'acier_noir', viser((0.030 + sx * 0.058, 0.722, 0.892), (0.030 + sx * 0.058, 0.712, 0.95)), vif=30)
    M.tube(lisse([(0.030, 0.668, 1.060), (0.030, 0.672, 1.130), (0.030, 0.700, 1.230), g], 3), 0.0265, 8, 'inox', bouts=''); m = T(-0.265, 0.742, 1.372) @ VERS_X; M.tour([(0, -0.008), (0.066, 0.000), (0.073, 0.010), (0.073, 0.520), (0.066, 0.530), (0, 0.538)], 14, 'inox', m, vif=32, oval=1.10, bande=False); M.vis([app(m, (0.052 * math.cos(a), 0.057 * math.sin(a), 0.5325)) for a in np.radians((30, 150, 270))], None, 0.0055, 'btr')
    for q in (0.030, 0.500): M.nervure([app(m, (0.0735 * math.cos(t), 0.0735 * 1.10 * math.sin(t), q)) for t in np.linspace(0, 2 * np.pi, 33)[:-1]], 0.012, 0.0018, True)
    M.tour([(0.0265, 0.0), (0.0265, 0.100), (0.0290, 0.101), (0.0290, 0.112), (0.0225, 0.112), (0.0225, 0.070)], 10, 'inox', viser((0.190, 0.712, 1.424), (0.205, 0.700, 1.60)), vif=32, mats=['inox', 'inox', 'inox', 'inox', 'noir_mat'])
    G = [[V(x, 0.742 + 0.0915 * math.sin(a), 1.372 + 0.0835 * math.cos(a)) for x in (-0.200, 0.200)] for a in np.radians((-32, 0, 34, 70, 108))]; N = Nappe(G); T_ = Maille('pare_chaleur', 1.0); T_.nappe(N, 1, 1, 'alu_usine', bords='azdf', r=0.0015, prof=0.004)
    for k in np.linspace(0.08, 0.92, 14): [T_.rainure(N.points(np.linspace(u, u + 0.55, 4), [k])[:, 0], 0.0100, 0.003, 0.9) for u in (0.25, 1.20, 2.15, 3.10)]
    for sx in (-1, 1): M.boite((0.030, 0.026, 0.034), T(sx * 0.119, 0.6580, 1.362), 'caoutchouc', sans='yY')            # deux silentblocs, sur les tubes du cadre
    E.pose(T_, loin=0); K = Maille('echappement_loin'); K.tour([(0.073, 0.0), (0.073, 0.530)], 6, 'inox', m, vif=32); E.pose(M, loin=A.de_loin(K, M))


# ===================================================================== poste de conduite
VOL, DIR = V(*F['mains']) * (1, 1, 1), A._n(V(0, 0.4695, 0.8829))                        # volant : centre, axe vers le pilote


def carte_ecran():
    """écran central : fond de carte, courbes de niveau, piste, flèche ; dessin original"""
    import cv2
    h, w = 300, 480; y, x = np.mgrid[0:h, 0:w].astype(float); P = np.stack([x.ravel() / 150, y.ravel() / 150, 0 * x.ravel()], 1); f = (np.sin(x / 71 + 0.8) + np.cos(y / 57 - x / 160) + 0.7 * np.sin((x + y) / 43) + 0.25 * np.sin(x / 19 - y / 27)); im = np.zeros((h, w, 3)); im[:] = (24, 36, 34); im += (f[..., None] - f.min()) * np.array((5.0, 7.5, 5.5))
    c = np.abs((f * 4.0) % 1 - 0.5) < 0.055; im[c] = im[c] * 0.55 + np.array((92, 104, 84)) * 0.45; g = np.abs((f * 0.8) % 1 - 0.5) < 0.018; im[g] = im[g] * 0.4 + np.array((132, 142, 116)) * 0.6; im = im.astype(np.uint8).copy()
    q = np.array([(-10, 238), (62, 226), (118, 176), (196, 168), (236, 120), (318, 112), (356, 58), (430, 44), (490, 12)], float); q = A.lisse(q, 10).round().astype(np.int32); cv2.polylines(im, [q], False, (206, 150, 62), 5, cv2.LINE_AA); cv2.fillPoly(im, [np.array([(236, 98), (252, 138), (236, 128), (220, 138)])], (226, 232, 232), cv2.LINE_AA)
    cv2.rectangle(im, (0, 0), (w, 34), (10, 13, 15), -1); cv2.rectangle(im, (w - 62, 34), (w, h), (14, 18, 20), -1); r = np.dstack([im, np.full((h, w), 255, np.uint8)])
    def met(t, x, y, k, c): q = A.ecrire(t, k, 0.95, 0.0, c); a = q[..., 3:] / 255.0; o = r[y:y + q.shape[0], x:x + q.shape[1], :3]; q = q[:o.shape[0], :o.shape[1]]; o[:] = o * (1 - a[:o.shape[0], :o.shape[1]]) + np.array(c) * a[:o.shape[0], :o.shape[1]]
    met('CAP 042', 12, 6, 24, (206, 212, 210)); met('ALT 0684 M', 214, 6, 24, (206, 212, 210)); [cv2.circle(r, (w - 31, 68 + 52 * k), 17, (118, 130, 130, 255), 2, cv2.LINE_AA) for k in range(5)]; met('N', w - 41, 56, 24, (222, 164, 74)); return r


def instruments(M, m, l, h):
    """afficheur du pilote : vitesse à l’arrêt, compte-tours, rapport ; en jeu, l’image vivante le remplace (meta.ecran)"""
    import cv2
    im = np.zeros((300, 480, 4), np.uint8); im[..., 3] = 255; im[..., :3] = (9, 16, 20)
    def met(t, x, y, k, c, g=1.0): q = A.ecrire(t, k, g, 0.0, c); a = q[..., 3:] / 255.0; r = im[y:y + q.shape[0], x:x + q.shape[1], :3]; r[:] = r * (1 - a) + np.array(c) * a
    for k in range(24): c = (206, 226, 232) if k < 4 else (56, 72, 78) if k < 19 else (118, 38, 30); x = 26 + k * 18; cv2.rectangle(im, (x, 26 + int(16 * (1 - k / 23))), (x + 11, 62), (*c, 255), -1)
    met('0', 196, 92, 116, (226, 240, 244), 0.9); met('KM/H', 292, 172, 32, (150, 172, 180), 0.9); met('4RM', 30, 98, 38, (96, 214, 130)); met('N', 46, 154, 62, (240, 196, 90)); met('0031.7', 276, 244, 30, (150, 172, 180), 0.9)
    for k in range(6): cv2.rectangle(im, (30 + k * 22, 246), (46 + k * 22, 268), ((206, 226, 232) if k < 5 else (56, 72, 78)) + (255,), -1)
    M.autocollant(m, l, h, im, epais=0.004, relief=0.0, rug=0.36); E.meta['ecran'] = {'piece': 'caisse', 'centre': A._l(app(m, (0, 0, 0))), 'droite': A._l(m[:3, 0] * l / 2), 'haut': A._l(m[:3, 1] * h / 2)}


def planche():
    """planche de bord d’un montant à l’autre ; pile centrale : carte, grille des rapports, sélecteur 2RM-4RM-BLOC, basculeurs ; casquette du pilote ; poignée du passager"""
    cap = lambda x: float(np.interp(x, [0, 0.153, 0.208, 0.316, 0.424, 0.556, 0.684], [1.099, 1.089, 1.063, 1.060, 1.067, 1.064, 1.034])); G = []
    for x in (0, 0.125, 0.200, 0.330, 0.500, 0.612, 0.655): t = (x / 0.655) ** 2; f = cap(x); G.append([V(x, y, z) for z, y in ((-0.800, f - 0.016), (-0.735, f - 0.007), (-0.620, 1.078 - 0.030 * t), (-0.520, 1.076 - 0.032 * t), (-0.470, 1.048 - 0.032 * t), (-0.447, 0.988 - 0.028 * t), (-0.450, 0.900), (-0.476, 0.822), (-0.540, 0.785))])
    N = planche.N = Nappe(G); M = Maille('planche', 1.1); M.nappe(N, 1, 1, 'noir', bords='zf', r=0.004, prof=0.030); M.rainure(N.travers(4.55, 0, 5.98, 70), 0.0036, 0.0022, 0.75); M.rainure(boucle(N, 2.30, 4.30, 5.10, 6.90), 0.0042, 0.0032, 0.88, True); M.jonc(N.travers(4.90, 1.1, 5.85, 5), 0.0100, 0.0035, N.en(3, 4.9)[1], 2, 'alu_noir', dens=0.8)
    a, b = N.travers(6.66, 3.0, 3.6, 5), N.en(3.3, 6.66)[1]; M.rainure(a, 0.0160, 0.0060, 0.95); p, n = N.en(5.05, 5.95); u = A._n(V(1, 0, 0) - n * n[0]); m = repere(p, u, np.cross(n, u)); tr = lambda a, b: (np.hypot((a / 0.0062 + 0.5 * (np.floor(b / 0.0054) % 2)) % 1 - 0.5, (b / 0.0054 % 1 - 0.5) * 0.87) < 0.30) & (np.hypot(a, b) < 0.040)
    M.motif(m, 0.100, 0.100, lambda a, b: dict(h=np.where(tr(a, b), -0.0016, 0.0) + 0.0016 * (np.abs(np.hypot(a, b) - 0.0445) < 0.0030), col=(6, 6, 7), op=tr(a, b) * 0.9), 0.02); M.symetrie()
    # joue de planche : elle ferme le jour jusqu’au quart avant et à l’aile (le montant de la cage la traverse), se retourne vers l’habitacle ; montant de porte, noir derrière le jeu de la portière
    P = [(V(0.650, a, z), V(0.738, b, w)) for z, w, a, b in ((-0.800, -0.800, 1.012, 0.975), (-0.735, -0.735, 1.021, 1.0187), (-0.620, -0.620, 1.034, 1.036), (-0.520, -0.520, 1.030, 1.0297), (-0.4765, -0.4765, 1.005, 1.011))]; B = [P[-1], (V(0.650, 0.905, -0.470), V(0.738, 0.905, -0.476)), (V(0.650, 0.815, -0.495), V(0.738, 0.815, -0.495))]
    calque(M, V(0.6534, 1.0293, -0.5713), [(r[1], f[1], f[0], r[0]) for f, r in zip(P[:-1], P[1:])] + [(b[0], b[1], h[1], h[0]) for h, b in zip(B[:-1], B[1:])] + [(V(0.724, 0.420, -0.435), V(0.724, 0.955, -0.435), V(0.711, 0.955, -0.490), V(0.711, 0.420, -0.490))]); E.pose(M, loin=0.30)
    # casquette et afficheur du pilote
    c = V(-0.34, 1.070, -0.466); n = A._n(V(0, 0.50, 0.866)); m = repere(c, (1, 0, 0), np.cross(n, (1, 0, 0))); M = Maille('instruments', 1.5); B = []
    for w, h, z, k in ((0.114, 0.066, -0.080, 0.0), (0.0945, 0.0600, 0.008, 0.10), (0.0905, 0.0565, 0.0145, 0.14), (0.0800, 0.0500, 0.0105, 0.10), (0.0765, 0.0480, -0.0045, 0.0)): o = trace([(-w, -h, 0.014), (w, -h, 0.014), (w, h * 0.50, 0.024), (w * 0.82, h, 0.028), (-w * 0.82, h, 0.028), (-w, h * 0.50, 0.024)], 1); B.append(app(m, np.column_stack([o, z + k * o[:, 1]])))
    M.anneaux(B, 'noir', vif=42, bouts='f', mats=['noir', 'noir', 'noir_lisse', 'noir_lisse']); M.extrude(rectangle(0.144, 0.090, 0, 1), 0.0012, m @ T(0, 0, -0.0045), 'noir_lisse', dessus='ecran'); instruments(M, m @ T(0, 0, -0.0033), 0.144, 0.090); E.pose(M, loin=0)
    # écran central
    c = V(0, 1.030, -0.440); n = A._n(V(0, 0.36, 0.93)); m = repere(c, (1, 0, 0), np.cross(n, (1, 0, 0))); M = Maille('carte', 1.7); M.extrude(trace([(-0.106, -0.066, 0.012), (0.106, -0.066, 0.012), (0.106, 0.066, 0.012), (-0.106, 0.066, 0.012)], 1), 0.032, m @ T(0, 0, -0.024), 'noir_lisse', ch=0.003, vif=50); M.autocollant(m @ T(0, 0.001, 0.008), 0.190, 0.190 * 300 / 480, carte_ecran(), epais=0.004, relief=0.0, rug=0.30)
    E.pose(M, loin=0)
    # pile centrale et tunnel
    q = np.array([(-0.452, 0.945), (-0.345, 0.790), (-0.318, 0.700), (-0.300, 0.628), (-0.258, 0.604), (0.350, 0.604)]); d = A._nn(np.gradient(q, axis=0)); nn = np.column_stack([-d[:, 1], d[:, 0]]); nn *= np.sign(nn[:, 1:2]); G = [[V(x, y - b * e, z - a * e) for (z, y), (a, b) in zip(q, nn)] for x, e in ((0, 0), (0.0755, 0), (0.0885, 0.0040), (0.0940, 0.0160))] + [[V(0.0985, 0.374, z) for z, y in q]]
    N = Nappe(G, plis_k=(1,)); K = Maille('tunnel', 1.0); K.nappe(N, 1, 1, 'noir'); K.rainure(boucle(N, 0.0, 0.90, 4.15, 4.88)[14:40], 0.0036, 0.0022, 0.8); [K.nervure(N.ligne(3.45 + 0.13 * k, 4.1, 4.95, 12), 0.010, 0.0030) for k in range(3)]; K.boite((0.196, 0.190, 0.420), T(0, 0.470, -0.650), 'noir', sans='zZy', dens=0.6)
    for z in (-0.170, -0.075): p = V(0, 0.604, z); K.vis(p, (0, 1, 0), 0.0365, 'trou'); K.nervure([p + V(0.0400 * math.cos(a), 0, 0.0400 * math.sin(a)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.0060, 0.0030, True)
    demi(K); E.pose(K, loin=0.3); o = V(0, 0.8675, -0.3985); n = A._n(V(0, 0.568, 0.823)); mp = repere(o, (1, 0, 0), np.cross(n, (1, 0, 0)))
    M = Maille('commandes', 2.6); M.extrude(trace([(-0.0230, -0.070, 0.006), (0.0230, -0.070, 0.006), (0.0230, 0.070, 0.006), (-0.0230, 0.070, 0.006)], 1), 0.0030, mp @ T(-0.0440, 0.004, 0), 'acier_noir', vif=30); g = mp @ T(-0.0440, 0.004, 0.0030); M.rainure([app(g, (0.0040, q, 0)) for q in (-0.057, 0.057)], 0.0095, 0.0050, 1.0)
    for k, l in enumerate('HLRNP'): y = 0.052 - 0.026 * k; t = A.ecrire(l, 64, 1.2, 0, (214, 214, 210)); M.autocollant(g @ T(-0.0125, y, 0), 0.0088 * t.shape[1] / 64, 0.0088, t, epais=0.004, relief=0.0); M.rainure([app(g, (0.0040, y, 0)), app(g, (0.0125, y, 0))], 0.0080, 0.0050, 1.0)
    a = app(g, (0.0050, -0.026, -0.004)); b = a + n * 0.080 + V(0.004, 0.046, 0.006); M.tube(lisse([a, a + n * 0.034 + V(0, 0.010, 0), b], 4), 0.0055, 6, 'zingue', bouts=''); w = A._n(b - a - n * 0.034); M.tour([(0.0090, -0.018), (0.0190, 0.002), (0.0165, 0.0170), (0, 0.0225)], 10, 'noir_lisse', viser(b, b + w), vif=75, bande=True); M.tour([(0.0150, 0.000), (0.0105, 0.008), (0.0065, 0.013)], 8, 'caoutchouc', viser(a + n * 0.004, a + n), vif=60, bande=True)
    M.extrude(trace([(0.0005, -0.0830, 0.006), (0.0740, -0.0830, 0.006), (0.0740, -0.0110, 0.006), (0.0005, -0.0110, 0.006)], 1), 0.0030, mp, 'acier_noir', vif=30)
    k = mp @ T(0.0370, -0.0540, 0.0030); M.tour([(0.0215, 0), (0.0180, 0.0050), (0.0158, 0.0210), (0, 0.0232)], 11, 'noir_lisse', k, vif=35, bande=True, mats=['alu_noir', 'noir_lisse', 'noir_lisse']); M.autocollant(k @ T(0, 0.0080, 0.0222), 0.0026, 0.0130, np.full((40, 8, 4), (226, 226, 220, 255), np.uint8), epais=0.004, relief=0.0)
    for t, x, y in (('2RM', 0.0135, -0.0270), ('4RM', 0.0370, -0.0205), ('BLOC', 0.0600, -0.0270)): t = A.ecrire(t, 64, 1.25, 0, (220, 220, 214)); M.autocollant(mp @ T(x, y, 0.0030), 0.0066 * t.shape[1] / 64, 0.0066, t, epais=0.004, relief=0.0)
    o2 = V(0, 0.745, -0.3315); n2 = A._n(V(0, 0.287, 0.958)); m2 = repere(o2, (1, 0, 0), np.cross(n2, (1, 0, 0)))
    for t, u, x, y in (('FEUX', mp, 0.0200, 0.0350), ('RAMPE', mp, 0.0540, 0.0350), ('TREUIL', m2, -0.0510, 0), ('VENT', m2, -0.0170, 0), ('AUX', m2, 0.0170, 0), ('AVERT', m2, 0.0510, 0)):
        M.boite((0.0270, 0.0430, 0.0095), u @ T(x, y, 0.0030), 'noir_lisse', sans='z', effile=(0.90, 0.88)); t = A.ecrire(t, 64, 1.1, 0, (206, 206, 202)); l = min(0.0185, 0.0062 * t.shape[1] / 64); M.autocollant(u @ T(x, y - 0.0100, 0.0080), l, l * 64 / t.shape[1], t, epais=0.003, relief=0.0); M.autocollant(u @ T(x, y + 0.0105, 0.0080), 0.0110, 0.0030, np.full((8, 30, 4), (190, 122, 52, 255), np.uint8), epais=0.003, relief=0.0)
    E.pose(M, loin=0)
    # poignée de maintien du passager
    M = Maille('maintien', 1.0); a = V(0.620, 0.980, -0.240); d = A._n(V(0.10, -1, 0.25)); M.tube(coude([(0.600, 1.050, -0.472), a - d * 0.100, a + d * 0.100, (0.610, 0.866, -0.464)], (0, 0.034, 0.034, 0), 2), 0.0115, 6); m = viser(a - d * 0.062, a); M.tour([(0.0115, 0), (0.0190, 0.003), (0.0160, 0.010), (0.0160, 0.114), (0.0190, 0.121), (0.0115, 0.124)], 8, 'caoutchouc', m, vif=45, bande=True); [M.rainure(cerne(0.0160, 0.016 + 0.0075 * k, 24, m), 0.0026, 0.0013, 0.5, True) for k in range(13)]
    for p in ((0.600, 1.050, -0.466), (0.610, 0.866, -0.458)): M.tour([(0.0300, 0), (0.0115, 0.0065)], 8, 'acier_noir', T(*p), vif=35)
    E.pose(M, loin=0.5)


def volant():
    """volant à trois branches creuses, jante gainée, surpiqûre ; colonne et son habillage"""
    M = Maille('colonne', 1.0); M.extrude(trace([(-0.036, -0.044, 0.014), (0.036, -0.044, 0.014), (0.036, 0.036, 0.016), (-0.036, 0.036, 0.016)], 1), 0.215, viser(VOL - DIR * 0.262, VOL, (0, 1, 0)), 'noir', ch=0.004, effile=(0.86, 0.86), vif=50); M.rainure([VOL - DIR * 0.250 + V(0.0365, -0.004, 0), VOL - DIR * 0.050 + V(0.0318, -0.004, 0)], 0.0022, 0.0012, 0.7); M.vis([VOL - DIR * q + V(0.036 - 0.0045 * k, -0.022, 0) for k, q in ((0, 0.23), (1, 0.08))], (1, 0, 0), 0.0036, 'croix'); E.pose(M, loin=0)
    E.piece('volant', pivot=VOL, axe=DIR); m = viser(VOL, VOL + DIR, (0, 1, 0)); M = Maille('volant', 1.4); R_ = 0.170; t = np.linspace(-np.pi, np.pi, 27); jante_ = app(m, np.column_stack([R_ * np.sin(t), R_ * np.cos(t), 0 * t])); M.tube(jante_, 0.0155, 6, 'skai', bouts='', haut=DIR, a0=30); boucler(M, 0, 0, jante_[0], 6, len(jante_))
    M.couture(app(m, np.column_stack([(R_ - 0.0148) * np.sin(t), (R_ - 0.0148) * np.cos(t), 0 * t - 0.004])), 0.0060, (150, 126, 84), 0.0012); [M.rainure(app(m, np.column_stack([(R_ + 0.0158 * np.cos(q)) * math.sin(rad(a)), (R_ + 0.0158 * np.cos(q)) * math.cos(rad(a)), 0.0158 * np.sin(q)])), 0.0022, 0.0012, 0.7, True) for a in (-118, -48, 48, 118) for q in [np.linspace(0, 2 * np.pi, 19)[:-1]]]
    for a in (102, 180, 258): s_, c_ = math.sin(rad(a)), math.cos(rad(a)); M.tube([app(m, (r * s_, r * c_, z)) for r, z in ((0.032, -0.030), (0.092, -0.022), (R_ - 0.008, -0.002))], [0.0185, 0.0155, 0.0150], 6, 'alu_noir', bouts='', plat=0.24, haut=DIR); [M.vis(app(m, (r * s_, r * c_, z)), DIR, q, 'trou') for r, z, q in ((0.074, -0.0215, 0.0075), (0.098, -0.016, 0.0065), (0.120, -0.007, 0.0055))]
    M.tour([(0.032, -0.044), (0.048, -0.030), (0.048, -0.014), (0.040, -0.008), (0, -0.004)], 12, 'noir_lisse', m, vif=35, mats=['alu_noir', 'alu_noir', 'noir', 'noir']); M.vis([app(m, (0.043 * math.sin(rad(a)), 0.043 * math.cos(rad(a)), -0.0105)) for a in range(0, 360, 60)], DIR, 0.0034, 'btr')
    q = np.linspace(0, 2 * np.pi, 33)[:-1]
    for r in (0.0150, 0.0285): M.rainure(app(m, np.column_stack([r * np.sin(q), r * np.cos(q), 0 * q - 0.004 - 0.1 * r])), 0.0020, 0.0010, 0.6, True)  # deux gorges rondes, sans emblème
    K = Maille('volant_loin'); K.tube(app(m, np.column_stack([R_ * np.sin(t[::4]), R_ * np.cos(t[::4]), 0 * t[::4]])), 0.0165, 3, 'skai', bouts='', haut=DIR); E.pose(M, 'volant', loin=A.de_loin(K, M))


def habitacle():
    """joues de pied, pédalier suspendu, cale-pieds, barre du passager ; caissons de siège"""
    M = Maille('joue_pied', 0.6); N = Nappe([[V(x, y, z) for x, z in ((0.652, -0.662), (0.700, -0.560), (0.714, -0.470))] for y in (0.800, 0.374)]); M.nappe(N, 1, 1, 'noir', inverse=True); E.paire(M, loin=0)
    n = A._n(V(0, 0.90, 0.44)); M = Maille('pedales', 1.3); st = lambda a, b: dict(h=0.0022 * (np.abs(((b / 0.0110) % 1) - 0.5) < 0.26) * (np.abs(((a / 0.0150) % 1) - 0.5) < 0.40))
    for x, y, z, l, h, d in ((-0.250, 0.4320, -0.690, 0.052, 0.110, -0.012), (-0.338, 0.4500, -0.700, 0.078, 0.062, 0.010)):
        c = V(x, y, z); m = repere(c, (1, 0, 0), np.cross(n, (1, 0, 0))); M.extrude(trace([(-l / 2, -h / 2, 0.007), (l / 2, -h / 2, 0.007), (l / 2, h / 2, 0.007), (-l / 2, h / 2, 0.007)], 1), 0.0070, m @ T(0, 0, -0.0070), 'alu_mat', vif=30); M.motif(m, l - 0.006, h - 0.006, st, 0.004); M.tube([c - n * 0.007, c + V(d * 0.5, 0.020, -0.070), c + V(d, 0.190, -0.105)], 0.0080, 5, 'acier_noir', plat=0.7, haut=(0, 0, 1), bouts='')
    m = repere(V(-0.424, 0.4330, -0.690), (1, 0, 0), np.cross(n, (1, 0, 0))); M.extrude(rectangle(0.070, 0.170, 0.006, 1), 0.016, m @ T(0, 0, -0.016), 'noir', vif=30); M.motif(m, 0.062, 0.160, st, 0.004); E.pose(M, loin=0)
    M = Maille('cale_pied', 0.9); M.tube(coude([(0.160, 0.376, -0.686), (0.160, 0.4255, -0.692), (0.462, 0.4255, -0.692)], (0, 0.03, 0), 2), 0.0125, 6, 'acier_noir'); [M.rainure([(x, 0.4375, -0.6960), (x, 0.4300, -0.6805)], 0.004, 0.0015, 0.4) for x in np.linspace(0.20, 0.44, 13)]; E.pose(M, loin=0)


SIEGE = np.array([(-0.150, 0.505), (-0.148, 0.560), (-0.110, 0.598), (-0.010, 0.611), (0.120, 0.587), (0.235, 0.573), (0.359, 0.613), (0.421, 0.706), (0.407, 0.805), (0.394, 0.960), (0.404, 1.140), (0.417, 1.290), (0.430, 1.395), (0.465, 1.424), (0.492, 1.405)])


def sieges():
    """deux baquets à fort maintien : milieu en toile, flancs en skaï, liseré ocre, coque noire ; harnais à quatre points posé sur l’assise"""
    q = SIEGE; t = A._nn(np.gradient(q, axis=0)); nn = np.column_stack([-t[:, 1], t[:, 0]]); K = np.arange(len(q)); bh = np.array([0.012, 0.030, 0.043, 0.045, 0.045, 0.045, 0.048, 0.055, 0.060, 0.060, 0.050, 0.020, 0.012, 0.005, 0.0]); ws = np.array([0.97, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.97, 0.74, 0.605, 0.545, 0.445]); do = np.interp(K, [5, 8], [0, 1])
    col = lambda x0, x1, e: [V((x0 + (x1 - x0) * do[k]) * ws[k], q[k, 1] + nn[k, 1] * e[k], q[k, 0] + nn[k, 0] * e[k]) for k in K]; u = np.ones(len(K)); ba = lambda *e: np.interp(K, [11, 12, 13, 14], e)     # le haut du dossier se bombe
    G = [col(0, 0, ba(0, 0, 0.004, 0.010)), col(0.145, 0.140, ba(0, 0, 0.003, 0.006)), col(0.200, 0.182, ba(0.006, 0.005, 0.002, 0)), col(0.224, 0.210, bh + ba(0, -0.004, -0.004, -0.006)), col(0.246, 0.238, 0.55 * bh + ba(0, -0.002, -0.006, -0.014)), col(0.252, 0.246, np.interp(K, [10, 11, 12, 13, 14], [-0.055, -0.050, -0.040, -0.030, -0.028]))]
    N = Nappe(G); M = Maille('siege', 1.0); f = len(q) - 1; ks = np.array([0, 1, 2, 3.4, 5, 6, 7, 8.4, 10, 11, 12, 13, 14.0]); M.nappe(N, 1, ks, 'toile', fen=(0, 2, 0, f)); M.nappe(N, 1, ks, 'skai', fen=(2, 5, 0, f))
    M.cordon(N.ligne(2.0, 0.3, f - 1.2, 80), 0.0075, False); M.couture(N.ligne(2.14, 0.3, f - 1.2, 90), 0.0070, (150, 126, 84), 0.0014); M.couture(N.ligne(3.55, 0.6, 10.4, 80), 0.0070, (96, 94, 90), 0.0012); [M.rainure(N.travers(k, 0, 1.92, 14), 0.0060, 0.0035, 0.55) for k in (2.15, 2.9, 3.65, 4.4, 5.15, 7.75, 8.35, 8.95, 9.55, 10.75, 11.4)]
    r = lambda x, k: x / (0.145 - 0.005 * np.interp(k, [5, 8], [0, 1])) / np.interp(k, K, ws); M.rainure(N.travers(10.15, r(0.042, 10.15), r(0.108, 10.15), 6), 0.0190, 0.0100, 1.0)
    bo = [(N.en(5, k)[0], e) for k, e in ((6.35, 0.020), (8.2, 0.034), (9.9, 0.038), (11, 0.034), (12, 0.030), (13, 0.022), (14, 0.010))]; S = Nappe([[V(p[0] * x, p[1] + (0.031 if e < 0.012 else 0.0) * (1 - x * x) ** 0.5, p[2] + e * f_) for x, f_ in ((0, 1), (0.62, 0.90), (1, 0))] for p, e in bo]); k0 = len(M.f); M.nappe(S, 1, 1, 'noir'); redresser(M, k0)
    [M.nervure(S.travers(k, 0.1, 4.6, 20), 0.012, 0.0035) for k in (0.45, 1.00)]; M.rainure([S.en(2.05, 0.31)[0], S.en(2.05, 0.74)[0]], 0.0200, 0.0100, 1.0); demi(M); M.boite((0.410, 0.170, 0.400), T(0, 0.460, 0.100), 'noir', sans='yYZ', dens=0.5); L_ = Maille('siege_loin'); L_.nappe(N, np.array([0, 3.0, 5.0]), np.array([0, 3.4, 5.4, 7.0, 10.5, 14.0]), 'skai'); L_.nappe(S, np.array([0, 3.0, 6.0]), np.array([0, 2.0]), 'noir'); demi(L_); E.paire(M, m=T(0.340, 0, 0), loin=A.de_loin(L_, M))
    # harnais : bretelles nouées à la barre, passées dans les fentes ; ventrales ; boucle tournante
    kq = ks
    def en(r_, k):                                                # le siège tel qu’il est maillé, à facettes : la sangle s’y pose sans jamais passer dessous
        i, j = min(max(int(np.searchsorted(kq, k, 'right')) - 1, 0), len(kq) - 2), min(int(r_), 4); a, b = (k - kq[i]) / (kq[i + 1] - kq[i]), r_ - j; c = [[N.en(j + v, kq[i + u])[0] for v in (0, 1)] for u in (0, 1)]
        return (c[0][0] * (1 - b) + c[0][1] * b) * (1 - a) + (c[1][0] * (1 - b) + c[1][1] * b) * a, N.en(r_, k)[1]
    M = Maille('harnais', 1.2); ks = np.array([10.15, 9.5, 8.6, 7.8, 7.1, 6.4, 5.6, 4.75]); xs = np.interp(ks, [4.75, 6.4, 10.15], [0.030, 0.058, 0.075]); P = [en(r(x, k), k) for x, k in zip(xs, ks)]; ruban(M, [p + n * 0.0055 for p, n in P], [n for _, n in P], 0.050)
    ruban(M, [(0.0230, 1.060, 0.640), (0.0230, 1.084, 0.6545), (0.0230, 1.1065, 0.6420), (0.0240, 1.1085, 0.6180), (0.074, 1.160, 0.492)], [(0, -0.4, 1), (0, 0.2, 1), (0, 1, 0.45), (0, 1, 0.1), (0, 1, 0.4)], 0.044)          # derrière le siège, elles se rapprochent : les chapes des combinés sont juste à côté
    L = [(0.24, 4.62), (0.90, 4.78), (1.65, 4.96), (2.0, 5.05), (2.55, 5.16), (3.0, 5.25), (3.5, 5.33), (4.0, 5.40), (4.7, 5.44)]; bd = [np.array([p + n * 0.0065 for p, n in (en(r_, k + d) for r_, k in L)]) for d in (0.21, -0.21)]; U = Nappe(bd); M.nappe(U, 1, 1, 'sangle'); [M.couture(U.ligne(a, 0.1, 7.9, 60), 0.0060, (188, 170, 134), 0.0012) for a in (0.09, 0.91)]; P = [en(*q) for q in L]
    a, b = en(0.62, 4.74); M.boite((0.034, 0.058, 0.0050), repere(a + b * 0.0085, A._n(P[1][0] - P[0][0]), np.cross(b, A._n(P[1][0] - P[0][0]))), 'zingue', sans='z')
    a, b = en(r(np.interp(8.0, [4.75, 6.4, 10.15], [0.030, 0.058, 0.075]), 8.0), 8.0); M.boite((0.056, 0.036, 0.0070), repere(a + b * 0.0075, (1, 0, 0), np.cross(b, (1, 0, 0))), 'acier_noir', sans='z', effile=(0.9, 0.9)); M.symetrie(); a, b = N.en(0, 4.55); m = viser(a, a + b, (0, 0, -1)); M.tour([(0.0320, 0.004), (0.0320, 0.016), (0.0270, 0.0215), (0.0170, 0.0205), (0, 0.0205)], 10, 'noir_lisse', m, vif=35, mats=['noir_lisse', 'noir_lisse', 'noir_lisse', 'zingue']); E.paire(M, m=T(0.340, 0, 0), loin=0)


# ===================================================================== pare-chocs avant, treuil, rampe à LED, rétroviseur
def pare_chocs():
    """arceau tubulaire sous la calandre, deux montants, quatre jambes ; deux manilles"""
    r = 0.0195; M = Maille('pare_chocs', 0.9); M.tube(coude([(0, 0.5075, -1.5305), (0.236, 0.5075, -1.5305), (0.326, 0.592, -1.5190), (0.296, 0.6915, -1.5150), (0, 0.6915, -1.5190)], (0, 0.07, 0.055, 0.055, 0), 2), r, 7, bouts=''); a, b = V(0.150, 0.5075, -1.5300), V(0.150, 0.6915, -1.5180); M.tube([a, b], 0.0145, 6, bouts='')
    for p, q in ((a, V(0.128, 0.482, -1.424)), (b, V(0.163, 0.692, -1.412))): M.tube([p, q], 0.0145, 6, bouts='')
    for p, n, w in ((a + V(0, r, 0), (0, 1, 0), 0.0150), (b - V(0, r, 0), (0, -1, 0), 0.0150), (a + V(0, 0, r), (0, 0, 1), 0.0150), (b + V(0, 0, r), (0, 0, 1), 0.0150)): soudure(M, p, V(*n), w)
    m = T(0.222, 0.4720, -1.5285); M.boite((0.0110, 0.0440, 0.0420), m, 'acier_noir', sans='Y'); M.tube([app(m, q) for q in lisse([(-0.0165, -0.006, 0), (-0.0215, -0.026, -0.002), (-0.0125, -0.047, -0.004), (0.0125, -0.047, -0.004), (0.0215, -0.026, -0.002), (0.0165, -0.006, 0)], 6)], 0.0062, 5, 'rouge_mat', bouts=''); M.tube([app(m, (-0.0260, -0.0070, 0)), app(m, (0.0245, -0.0070, 0))], 0.0072, 6, 'zingue', bouts='df')
    M.symetrie(); K = Maille('pare_chocs_loin'); K.tube([(0, 0.508, -1.530), (0.240, 0.508, -1.530), (0.322, 0.600, -1.518), (0.290, 0.691, -1.516), (0, 0.691, -1.519)], r, 4, bouts=''); K.tube([a, b], 0.0150, 3, bouts=''); K.symetrie(); E.pose(M, loin=A.de_loin(K, M))


def treuil():
    """treuil derrière le pare-chocs : flasques, moteur et réducteur nervurés, guide à rouleaux, câble, chape, crochet forgé, linguet ; tambour mobile"""
    x, y, z = F['treuil']; c = V(0, y + 0.006, z + 0.087); g = z + 0.010; M = Maille('treuil', 1.0)
    for s, l in ((-1, 0.108), (1, 0.076)):
        M.boite((0.012, 0.118, 0.106), T(s * 0.062, c[1], c[2]), 'noir', sans='yY'); m = T(s * 0.068, c[1], c[2]) @ R((0, 1, 0), 90 * s); M.tour([(0.050, 0), (0.050, l * 0.86), (0.040, l), (0, l + 0.002)], 11, 'noir', m, vif=32, bande=True); M.vis([app(m, (0.040 * math.cos(a), 0.040 * math.sin(a), l)) for a in np.radians((45, 135, 225, 315))], None, 0.0040, 'btr'); M.rainure(cerne(0.050, l * 0.30, 24, m), 0.0026, 0.0014, 0.7, True)
        for a in range(0, 360, 30): M.nervure(app(m, np.array([(0.0505 * math.cos(rad(a)), 0.0505 * math.sin(rad(a)), 0.012), (0.0505 * math.cos(rad(a)), 0.0505 * math.sin(rad(a)), l * 0.80)])), 0.006, 0.0022)
    M.boite((0.292, 0.006, 0.112), T(0, c[1] - 0.062, c[2] - 0.006), 'acier_noir', sans='xX'); G = Galbe('xy', lambda x, y: 0 * x + g + 0.030, sens=-1)
    M.decoupe(G, trace([(x + a * 0.095, y + b * 0.0375, 0.008) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 1), 'acier_noir', trous=[rectangle(0.146, 0.034, 0, 1, x, y)], pas=0.0, r=0.0, prof=0.005); M.vis([(a * 0.087, y + b * 0.0295, g + 0.030) for a in (-1, 1) for b in (-1, 1)], (0, 0, -1), 0.0055, 'six')
    for a in (-1, 1): M.boite((0.005, 0.072, 0.048), T(a * 0.0925, y, g + 0.008), 'acier_noir', sans='Z')
    Q = Maille(); Q.tube([(-0.0895, 0, 0), (0.0895, 0, 0)], 0.0112, 8, 'zingue', bouts=''); M.repete(Q, [T(0, y + 0.0215, g + 0.010), T(0, y - 0.0215, g + 0.010)]); Q = Maille(); Q.tube([(0, -0.0325, 0), (0, 0.0325, 0)], 0.0112, 8, 'zingue', bouts='df'); M.repete(Q, [T(-0.0745, y, g - 0.011), T(0.0745, y, g - 0.011)])
    M.tube([(0.018, y + 0.034, c[2]), (0, y, g), (0, y, z - 0.002)], 0.0032, 4, 'acier', bouts=''); M.tour([(0.0060, 0.0), (0.0078, 0.005), (0.0072, 0.022)], 6, 'zingue', viser((0, y, z), (0, y, z - 1)), vif=40, bande=True)
    for a in (-1, 1): M.boite((0.0034, 0.017, 0.026), T(a * 0.0070, y - 0.001, z - 0.030), 'zingue')
    o = V(0, y - 0.002, z - 0.036); h = lisse([o + V(0, 0.004, 0.001), o + V(0, -0.010, -0.002), o + V(0, -0.026, -0.013), o + V(0, -0.046, -0.014), o + V(0, -0.060, -0.001), o + V(0, -0.058, 0.017), o + V(0, -0.044, 0.024)], 9); M.tube(h, np.interp(np.linspace(0, 1, len(h)), [0, 0.12, 0.45, 0.75, 1], [0.0062, 0.0056, 0.0085, 0.0072, 0.0030]), 6, 'rouge_mat', bouts='df', plat=1.25, haut=(1, 0, 0)); M.boite((0.0080, 0.0022, 0.040), viser(o + V(0, -0.014, 0.001), o + V(0, -0.050, 0.021), (0, 0, 1)) @ T(0, 0, 0.0205), 'zingue')
    w = lisse([o + V(0, -0.0525, -0.004), o + V(0, -0.075, 0.004), o + V(0, -0.105, 0.0), o + V(0, -0.118, -0.007), o + V(0, -0.103, -0.012), o + V(0, -0.074, -0.011), o + V(0, -0.0535, -0.005)], 8); S_ = Nappe([[p + V(a, 0, 0) for p in w] for a in (-0.0115, 0.0115)]); M.nappe(S_, 1, 1, 'rouge_mat'); [M.couture(S_.ligne(a, 0.1, len(w) - 1.1, 40), 0.0050, (196, 190, 178), 0.0012) for a in (0.14, 0.86)]
    K = Maille('treuil_loin'); K.boite((0.290, 0.105, 0.105), T(0, c[1], c[2]), 'noir', sans='z'); q = g - 0.014; K.facette([(-0.095, y - 0.0375, q), (0.095, y - 0.0375, q), (0.095, y + 0.0375, q), (-0.095, y + 0.0375, q)], (0, 0, -1), 'acier_noir'); K.tube([(0, y - 0.010, z - 0.036), (0, y - 0.118, z - 0.044)], 0.0130, 3, 'rouge_mat', plat=0.7); E.pose(M, loin=A.de_loin(K, M))
    E.piece('treuil', pivot=c, axe=(1, 0, 0)); M = Maille('tambour', 1.0); M.tour([(0.050, -0.055), (0.035, -0.052), (0.035, 0.052), (0.050, 0.055)], 12, 'acier', T(*c) @ VERS_X, vif=30, mats=['acier_noir', 'acier', 'acier_noir']); E.pose(M, 'treuil', loin=0)
    for k in range(15): xx = -0.049 + k * 0.007; M.nervure(np.array([(xx, c[1] + 0.035 * math.cos(a), c[2] + 0.035 * math.sin(a)) for a in np.linspace(0, 2 * np.pi, 33)[:-1]]), 0.0068, 0.0030, True, 0.05); M.rainure(np.array([(xx + 0.0035, c[1] + 0.035 * math.cos(a), c[2] + 0.035 * math.sin(a)) for a in np.linspace(0, 2 * np.pi, 33)[:-1]]), 0.0016, 0.0010, 0.8, True)


def rampe():
    """rampe à LED sous la visière du toit : corps d’aluminium à ailettes, vingt-deux cuvettes, glace ; une pièce à part, elle s’allume avec les phares. Rétroviseur"""
    o = V(0, 1.7565, -0.3250); E.piece('rampe', pivot=o); m = T(*o) @ R((0, 1, 0), 180) @ R((1, 0, 0), 4); M = Maille('rampe', 1.2); an = lambda w, h, z, q=0.005: app(m, np.column_stack([trace([(-w, -h, q), (w, -h, q), (w, h, q), (-w, h, q)], 1), np.full(8, z)]))
    M.anneaux([an(0.404, 0.0180, -0.0500), an(0.4200, 0.0270, -0.0400), an(0.4200, 0.0270, -0.0020), an(0.4175, 0.0245, 0.0), an(0.4090, 0.0186, 0.0, 0.004), an(0.4080, 0.0172, -0.0120, 0.004)], 'alu_noir', vif=30, bouts='d', mats=['alu_noir', 'alu_noir', 'alu_noir', 'alu_noir', 'noir_lisse'])
    pl = lambda w, h, z, mat: M.nappe(Nappe([[app(m, (sx * w, sy * h, z)) for sx in (-1, 1)] for sy in (-1, 1)]), 1, 1, mat); pl(0.4080, 0.0172, -0.0118, 'lentille'); pas = 0.0367
    def cuve(a, b):
        u = ((a / pas) % 1 - 0.5) * pas; r = np.hypot(u, b); t = np.arctan2(b, u); d = r < 0.0160; e = np.maximum(np.abs(u), np.abs(b)) < 0.0026; g = 150 + 62 * np.cos(2 * t + 0.6) * (r / 0.016) + 34 * (r / 0.016); c = np.where(d, g, 20.0)[..., None] * np.array((1.0, 1.02, 1.05)); c = np.where(e[..., None], np.array((226, 204, 120.0)), c); return dict(h=np.where(d, -0.0070 * (1 - (r / 0.0160) ** 2), 0.0), col=np.clip(c, 0, 255), op=np.ones_like(r), rug=np.where(d, 0.12, 0.45))
    M.motif(m @ T(0, 0, -0.0118), 0.812, 0.0335, cuve, 0.003); pl(0.4095, 0.0190, -0.0012, 'verre'); [M.nervure([app(m, (x, 0.0270, -0.0385)), app(m, (x, 0.0270, -0.0060))], 0.0050, 0.0030) for x in np.linspace(-0.400, 0.400, 41)]
    for sx in (-1, 1): M.boite((0.024, 0.030, 0.034), T(sx * 0.300, 1.7640, -0.2630), 'acier_noir', sans='zZ'); M.vis([(sx * 0.3125, 1.7640, -0.2700)], (sx, 0, 0), 0.0065, 'six')
    M.tube(lisse([app(m, (-0.360, 0.004, -0.048)), (0.366, 1.7500, -0.2560), (0.390, 1.7560, -0.2420)], 4), 0.0038, 4, 'caoutchouc', bouts=''); K = Maille('rampe_loin'); K.boite((0.840, 0.054, 0.040), m @ T(0, 0, -0.022), 'alu_noir', sans='z'); K.facette([app(m, (sx * 0.405, sy * 0.017, 0.002)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))], (0, 0, -1), 'lentille'); E.pose(M, 'rampe', loin=A.de_loin(K, M))
    n = A._n(V(-0.12, -0.26, 1)); x = A._n(np.cross((0, 1, 0), n)); m = repere(V(0, 1.7050, -0.2060), x, np.cross(n, x)); M = Maille('retroviseur', 1.0); M.extrude(trace([(-0.128, -0.026, 0.020), (0.128, -0.026, 0.020), (0.118, 0.028, 0.022), (-0.118, 0.028, 0.022)], 2), 0.024, m @ T(0, 0, -0.024), 'noir_lisse', ch=0.0035, effile=(1, 1), fond=True, vif=50, dessus='chrome')
    for sx in (-1, 1): M.boite((0.022, 0.050, 0.016), T(sx * 0.062, 1.7400, -0.2215), 'noir', sans='yY')
    E.pose(M, loin=0)


def reperes():
    E.meta['demultiplication'] = 4.1                               # tours de volant pour un tour de roue
    for n, p in dict(mainD=(-0.1737, 0.9812, -0.2566), mainG=(-0.5063, 0.9812, -0.2566), piedD=(-0.250, 0.430, -0.640), piedG=(-0.430, 0.443, -0.620), assise=(-0.34, 0.62, 0.22), assiseP=(0.34, 0.62, 0.22), mainDP=(0.620, 0.980, -0.240), piedGP=(0.250, 0.443, -0.620), piedDP=(0.430, 0.443, -0.620), oeil=(-0.34, 1.43, 0.13), treuil=F['treuil'], echappement=(0.200, 0.704, 1.540), attelage=(0, 0.700, 1.560), porteBagagesAr=(0, 1.165, 1.045), porteBagagesAv=(0, 1.165, 1.045), plateau=(0, 0.905, 1.130)).items(): E.repere(n, p)          # porteBagages : sur la roue de secours ; plateau : le fond de la benne, une fois « secours » ôtée
    E.repere('phareD', (0.42, 0.86, -1.46), True); E.repere('feuD', (0.60, 0.96, 1.53), True)


trains(); cadre(); cage(); toit(); aile_avant(); capot(); facade(); passage_avant(); tablier(); flancs(); bas_de_caisse(); aile_arriere(); passage_arriere(); arriere(); benne(); secours(); pare_chocs_ar(); dessous(); moteur(); echappement(); planche(); volant(); habitacle(); sieges(); pare_chocs(); treuil(); rampe(); reperes()

for M in E.moules():                                              # creux où l’on doit voir la mécanique ou le poste : l’ombre cuite ne descend pas au noir
    M.ao_min = max(M.ao_min, dict(passageAv=0.26, passageAr=0.26, longerons=0.24, traverses=0.24, ponts=0.24, platine_ar=0.24, bloc=0.22, variateur=0.22, echappement=0.22, durites=0.20, gaine=0.20, treuil=0.22, cremaillere=0.22,
                                  tablier=0.24, plancher=0.28, cloison=0.26, tunnel=0.28, planche=0.28, pedales=0.24, cale_pied=0.24, colonne=0.26, joue_pied=0.24,
                                  siege=0.32, harnais=0.30, volant=0.30, instruments=0.30, carte=0.28, commandes=0.28, benne=0.20, maintien=0.26, porte=0.10).get(M.nom, 0.0))

if __name__ == '__main__':
    A.etapes(E)
