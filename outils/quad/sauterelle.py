"""
Crampons — la « Sauterelle 450 », quad sport à deux roues motrices : dessin original, cotes du § 5.2 de docs/JEU-QUAD.md.

    python sauterelle.py geo | esq … | tout | moteur … | photo … | planche        (voir l’en-tête d’atelier.py)

Tout l’inverse du Sanglier : un cadre de tubes qui se voit, un gros monocylindre au milieu, quatre lames de plastique tendues au-dessus des roues, une tête
d’insecte à deux yeux étroits. Derrière, un pont rigide : bras oscillant coulé (brasAr), axe, couronne et disque ; la chaîne est une pièce à elle, tendue du
pignon à la couronne. Le côté droit est modelé, le gauche est son reflet, sauf le moteur, la transmission (à gauche), le frein arrière et l’échappement (à droite).
"""
import math, sys
import numpy as np
import atelier as A
from atelier import Maille, Nappe, Galbe, T, R, Ech, MIROIR, app, viser, repere, lisse, coude, trace, rectangle, cercle, VERS_X, rad

F = A.FICHES['sauterelle']
E = A.Engin('sauterelle', F); E.teinte = tuple(A.lin(np.array((169, 58, 42)) / 255.0))          # la couleur d’office du menu
ZAV, ZAR = F['ess']; YAV, YAR = F['axe']; XAV, XAR = F['vx']
V = lambda *a: np.array(a, float)
HAUT = V(0, 1, 0)

A.matiere('cadre', (124, 126, 129), 0.40, 0.45, alea=0.05, var=0.09, sale=0.42, usure=((176, 175, 172), 0.45))                 # tubes d’acier, poudre gris titane
A.matiere('ressort_clair', (188, 187, 181), 0.40, alea=0.04, var=0.06, sale=0.34, usure=((120, 116, 110), 0.35))               # ressorts laqués blanc cassé
A.matiere('magnesium', (96, 91, 83), 0.50, 0.55, alea=0.07, var=0.10, sale=0.42, usure=((150, 146, 138), 0.45), grain='fonte')  # carters latéraux, bronze sourd
A.matiere('noir_moteur', (38, 39, 41), 0.50, 0.25, alea=0.07, var=0.10, sale=0.46, usure=((128, 126, 122), 0.55), grain='fonte')       # cylindre peint, arêtes à nu
A.matiere('envers', (150, 150, 150), 0.62, livree=1, alea=0.06, var=0.08, sale=0.85)                                          # dessous des ailes, teinté dans la masse, crotté
A.matiere('sangle', (34, 34, 35), 0.86, alea=0.10, var=0.05, sale=0.55, usure=((66, 66, 66), 0.4))                            # nylon tressé
A.matiere('chaine', (78, 74, 68), 0.38, 0.85, alea=0.12, var=0.14, sale=0.40)                                                 # acier gras
A.matiere('alu_anodise', (52, 53, 56), 0.36, 0.7, alea=0.04, var=0.08, sale=0.25, usure=((170, 170, 170), 0.6))               # aluminium anodisé noir


# ===================================================================== aides
def conge(a, r, b, d):
    """une arête r d’un filet (rang de points) devient deux rangs, à la distance d de part et d’autre : un congé, sans pli vif"""
    a, r, b = (np.asarray(q, float) for q in (a, r, b)); m = lambda q: np.minimum(d, 0.45 * np.linalg.norm(q - r, axis=1))[:, None]; return r + A._nn(a - r) * m(a), r + A._nn(b - r) * m(b)


def percages(M, m, r, ri, e, n):
    """trous d’allégement d’un disque de A.disque (n pans), peints tout autour sur ses deux faces : peu importe le secteur que garde la carte"""
    M.details = [d for d in M.details if d.get('tete') != 'trou']; pe = 2 * math.pi / (n // 2); t_ = [(ri + (r - ri) * q, pe * a) for q, a in ((0.26, 0.17), (0.54, 0.44), (0.82, 0.71))]
    def f(a, b): q, w = np.hypot(a, b), np.arctan2(b, a) % pe; o = A.marche(0.0044, 0.0033, np.min([np.hypot(q - rr, (np.abs(w - t) - pe * (np.abs(w - t) > pe / 2)) * rr) for rr, t in t_], 0)); return dict(h=-0.0012 * o, col=(13, 13, 14), op=o, rug=0.8, occ=1 - 0.6 * o)
    for sg in (-1, 1): M.motif(m @ T(0, 0, sg * e / 2) @ (np.eye(4) if sg > 0 else R((1, 0, 0), 180)), 2 * r, 2 * r, f, 0.0016)


def etrier(M, m, x, sg):
    """ce qui se lit sur un étrier : le logement du piston, ses deux vis, le joint des demi-corps ; m : son repère, x : la face du dehors, du côté sg"""
    n = m[:3, 0] * sg; M.rainure([app(m, (x, -0.002 + 0.0095 * math.cos(a), 0.0095 * math.sin(a))) for a in np.linspace(0, 2 * np.pi, 17)[:-1]], 0.0022, 0.0014, 0.6, True); M.vis([app(m, (x, -0.002, q)) for q in (-0.0185, 0.0185)], n, 0.0042, 'btr')
    M.rainure([app(m, (-0.006 * sg, 0.020, q)) for q in (-0.034, 0.034)], 0.0030, 0.0018, 0.7)


def fils(J, r, mat, *P, n=3):
    """pièce de loin en tubes à trois pans, aux couleurs de J : réduits par la machine, des tubes deviennent des lambeaux de tôle"""
    K = Maille(J.nom + '_loin'); [K.tube(p, r, n, mat) for p in P]; return A.de_loin(K, J)


def ajours(Z):
    """une fente qui traverse la tôle ne garde pas la terre : le noir y reste noir, seules ses lèvres sont poudrées"""
    w = A.marche(0.62, 0.40, Z.occ); Z.sale -= 1.4 * w; Z.col *= (1 - 0.45 * w)[:, None]


def patte(M, p, n, dx, l=0.040, h=0.025, e=0.004, vis=2, mat='acier_noir'):
    """platine de tôle vissée : centre p, normale n, long côté vers dx"""
    p, n, dx = V(*p), A._n(V(*n)), V(*dx); m = repere(p + n * 0.0006, dx - n * (n @ dx), np.cross(n, dx)); M.extrude(trace([(-l / 2, -h / 2, h * 0.3), (l / 2, -h / 2, h * 0.3), (l / 2, h / 2, h * 0.3), (-l / 2, h / 2, h * 0.3)], 1), e, m, mat, vif=70)
    if vis: M.vis([app(m, (q * l * 0.34, 0, e)) for q in ((-1, 1) if vis == 2 else (0,))], n, 0.0052, 'six')
    return m


def soudure(M, p, n, r, larg=0.0060):
    """cordon autour du pied d’un tube de rayon r, posé en p sur une surface de normale n"""
    p, n = V(*p), A._n(V(*n)); m = viser(p, p + n); M.cordon([app(m, (r * math.cos(a), r * math.sin(a), 0.001)) for a in np.linspace(0, 2 * np.pi, 13)[:-1]], larg)


def gousset(M, P, e=0.004, mat='cadre'):
    """tôle soudée dans un angle de tubes : contour plan P (points de l’espace), épaisseur e"""
    P = np.asarray(P, float); n = A._n(np.cross(P[1] - P[0], P[2] - P[0])); x = A._n(P[1] - P[0]); m = repere(P[0] - n * e / 2, x, np.cross(n, x)); q = np.linalg.inv(m); M.extrude(app(q, P)[:, :2], e, m, mat, faces='Zz', vif=50); return M


def garder(M, g):
    """ne garde que les faces g (numéros)"""
    for q in ('f', 'uv', 'nn', 'c', 'us', 'src'): setattr(M, q, [getattr(M, q)[k] for k in g])
    neuf = {k: i for i, k in enumerate(g)}; M.src = [None if q is None else (neuf[q[0]], q[1]) for q in M.src]


def demi(M):
    """retire les faces à gauche de l’axe, puis ajoute le reflet"""
    Vv = np.array(M.v); garder(M, [k for k, f in enumerate(M.f) if Vv[list(f), 0].max() > 1e-5])
    for i, p in enumerate(M.v):
        if p[0] < 0: M.v[i] = (0.0, p[1], p[2])
    M.symetrie(); return M


# ===================================================================== roues
SCULPT_AV = [('bloc', [(-0.10, 0.05), (0.17, 0.02), (0.46, 0.13), (0.46, 0.42), (0.17, 0.31), (-0.10, 0.34)]), ('epaule', 0.54, (0.50, 0.80), (0.56, 0.87))]
SCULPT_AR = [('bloc', [(-0.07, 0.04), (0.31, 0.10), (0.31, 0.36), (-0.07, 0.30)]), ('bloc', [(0.36, 0.44), (0.66, 0.50), (0.66, 0.78), (0.36, 0.72)]), ('epaule', 0.60, (0.92, 1.20), (0.98, 1.27))]
ROUE = {'av': dict(lj=0.138, face=0.030, pas=12, creux=0.0145, sc=SCULPT_AV, texte=('CRAMPON', '21-7-10  4 PLIS'), disque=-0.030), 'ar': dict(lj=0.206, face=0.008, pas=11, creux=0.0165, sc=SCULPT_AR, texte=('CRAMPON', '20-10-10  4 PLIS'), disque=None)}


def jante_sport(d, l, face, nom, arriere=False, n=0, fen=8):
    """jante d’aluminium repoussé : rebord qui monte jusqu’au cordon du pneu (boulonné derrière, roulé devant), cuvette profonde, voile bombé percé de huit lumières rayonnées, quatre écrous dans leur bossage. Derrière, l’écrou
    crénelé de l’axe et sa goupille ; devant, un cache-poussière"""
    from scipy.interpolate import PchipInterpolator
    n = n or (24 if arriere else 32); r, b = d / 2, l / 2; M = Maille(nom, 1.25); th = math.pi / fen; rv, q0 = r - 0.0205, 0.0665; a0 = -180 / fen
    M.tour([(r + 0.0225, b + 0.0138), (r + 0.0160, b + 0.0172), (r - 0.0050, b + 0.0172), (rv, face + 0.0065)] if arriere else [(r + 0.0225, b + 0.0138), (r + 0.0090, b + 0.0172), (r - 0.0050, b + 0.0120), (rv, face + 0.0065)], n, 'alu_usine', VERS_X, vif=30 if arriere else 75, rep=fen, bande=True, a0=a0)
    if arriere: M.vis([app(VERS_X, ((r + 0.0056) * math.cos(a), (r + 0.0056) * math.sin(a), b + 0.0172)) for a in np.arange(16) * math.pi / 8 + 0.2], None, 0.0046, 'btr', (120, 119, 115)); M.rainure([app(VERS_X, ((r - 0.0012) * math.cos(a), (r - 0.0012) * math.sin(a), b + 0.0172)) for a in np.linspace(0, 2 * np.pi, 49)[:-1]], 0.0018, 0.0012, 0.7, True)
    M.tour([(rv + 0.001, face - 0.002), (r - 0.0120, -b + 0.014), (r + 0.0225, -b - 0.0138)], 16, 'alu_mat', VERS_X, vif=50, rep=4, bande=True)                                # fût, côté frein
    h_ = PchipInterpolator([0, q0, q0 + 0.007, (q0 + rv) / 2, rv - 0.008, rv], [face - 0.0045, face - 0.0045, face + 0.0005, face + 0.0052, face + 0.0052, face + 0.0065]); G = Galbe('xy', lambda x, y: h_(np.minimum(np.hypot(x, y), rv)))
    pol = lambda q, a: (q * math.cos(a), q * math.sin(a)); ri, re_ = q0 + 0.0090, rv - 0.0065; ai, ae = th * 0.50, th * 0.60
    f = trace([(*pol(ri, -ai), 0.0080), (*pol(re_, -ae), 0.0090), (*pol(re_, ae), 0.0090), (*pol(ri, ai), 0.0080)], 1); k = n // fen
    ex = [pol(rv, a) for a in np.linspace(-th, th, k + 1)] + [pol(q0, a) for a in np.linspace(th, -th, 3)]
    B = Maille(); B.decoupe(G, np.array(ex), 'alu_usine', trous=[f], pas=0, r=0.0, prof=0.0065, nus=lambda c: np.ones(len(c), bool)); M.repete(B, [VERS_X @ R((0, 0, 1), 360 / fen * i) for i in range(fen)])
    b_ = f + A._dehors(f) * 0.0032; M.nervure([app(VERS_X, (*q, h_(np.hypot(*q)))) for q in b_], 0.0056, 0.0016, True)                    # bord embouti des lumières
    f0 = face - 0.0045; M.rainure([app(VERS_X, (0.0905 * math.cos(a), 0.0905 * math.sin(a), face + 0.005)) for a in np.linspace(0, 2 * np.pi, 49)[:-1]], 0.0020, 0.0008, 0.25, True)
    if arriere:
        M.tour([(q0, f0), (0.0370, f0 + 0.0010), (0.0355, f0 - 0.0060), (0.0212, f0 - 0.0050)], 16, 'alu_usine', VERS_X, vif=35, a0=a0, mats=['alu_usine', 'alu_mat', 'acier'])
        M.tour([(0.0215, f0 - 0.0024), (0.0215, f0 + 0.0120), (0.0170, f0 + 0.0130), (0.0165, f0 + 0.0190), (0.0105, f0 + 0.0190), (0.0100, f0 + 0.0270), (0, f0 + 0.0275)], 6, 'zingue', VERS_X, vif=25, mats=['zingue', 'zingue', 'zingue', 'zingue', 'acier', 'acier'])
        M.tube([app(VERS_X, q) for q in ((-0.021, 0.0, f0 + 0.0165), (0.020, 0.0, f0 + 0.0165), (0.024, 0.005, f0 + 0.0125))], 0.0017, 4, 'zingue')                       # goupille
    else: M.tour([(q0, f0), (0.0345, f0 + 0.0010), (0.0335, f0 + 0.0150), (0.0285, f0 + 0.0190), (0, f0 + 0.0200)], 16, 'zingue', VERS_X, vif=40, a0=a0, mats=['alu_usine', 'zingue', 'zingue', 'zingue'])
    e = Maille(); e.tour([(0.0100, 0), (0.0100, 0.0135), (0, 0.0168)], 6, 'zingue', None, vif=25); M.repete(e, [VERS_X @ R((0, 0, 1), 90 * i + 45) @ T(0.0525, 0, f0 + 0.0003) for i in range(4)])
    for i in range(4): a = rad(90 * i + 45); M.details.append(dict(genre='motif', m=VERS_X @ T(0.0525 * math.cos(a), 0.0525 * math.sin(a), f0), larg=0.034, haut=0.034, epais=0.004, f=lambda x, y: dict(h=-0.0014 * (np.hypot(x, y) < 0.0142), occ=np.where(np.hypot(x, y) < 0.0146, 0.55, 1.0))))
    return M


def jante_loin(J, d, l, face, fen=8):
    """de loin : la lèvre, la cuvette, le voile plein et le noir des lumières"""
    r, b = d / 2, l / 2; K = Maille('jante_loin'); K.tour([(r + 0.0200, b + 0.0140), (r - 0.0050, b + 0.0150), (r - 0.0205, face + 0.006), (0.034, face), (0, face + 0.010)], 10, 'alu_usine', VERS_X, vif=60)
    for i in range(0, fen, 2): a, w = 2 * math.pi * i / fen, 0.36; q = [app(VERS_X, (rr * math.cos(a + s * w * k), rr * math.sin(a + s * w * k), face + 0.0085)) for rr, k, s in ((0.076, 0.6, -1), (0.100, 1, -1), (0.100, 1, 1), (0.076, 0.6, 1))]; K.facette(q, (1, 0, 0), 'alu_mat')
    return A.de_loin(K, J)


# ===================================================================== trains
COL = V(0, 1.018, -0.272); DIR = A._n(COL - V(0, 0.352, -0.506))                               # colonne de direction : tête, axe
BB, BR, HB, HR = V(0.104, 0.292, 0), V(0.4500, 0.1720, 0), V(0.114, 0.452, 0), V(0.4385, 0.3500, 0)          # triangles avant : ancrage et rotule, bas puis haut (x, y)
KP = 0.4445                                                                                     # pivot de fusée, à hauteur d’essieu
HAV, BAV = V(0.146, 0.692, ZAV + 0.004), V(0.336, 0.256, ZAV + 0.004); HT = 0.050              # amortisseur avant : attache haute, basse ; portée du ressort
PIV, AXE = V(0, 0.336, 0.206), V(0, YAR, ZAR); HAR, BAR = V(0, 0.676, 0.262), V(0, 0.3370, 0.412)         # bras arrière : pivot, essieu ; son amortisseur
PIGNON = V(-0.1360, 0.352, 0.128); RC0, RC1 = 0.0300, 0.0860                                     # pignon de sortie, rayons primitifs du pignon et de la couronne


def spires(r, d, h, tours, n, mat):
    """ressort hélicoïdal de 0 à h : comme A.ressort, mais le fil n’a que sa moitié du dehors, en deux facettes (quatre triangles par pan) : le corps cache l’autre"""
    M = Maille('ressort', 1.0); K = int(round(tours * n)); q = np.arange(K + 1) / n; p = 0.85; z = np.interp(q, [0, p, tours - p, tours], [d * 0.4, d * (0.4 + p), h - d * (0.4 + p), h - d * 0.4]); w = q * 2 * np.pi; an = np.radians((-82.0, 0.0, 82.0)); ca = M.carte(mat); pas = 2 * math.pi * r / n
    N = np.stack([np.cos(w)[:, None] * np.cos(an), np.sin(w)[:, None] * np.cos(an), np.broadcast_to(np.sin(an), (K + 1, 3))], -1); P = np.column_stack([r * np.cos(w), r * np.sin(w), z])[:, None] + N * d / 2; ids = [[M.som(c) for c in l] for l in P]; l = d / 2 * rad(82)
    for i in range(K):
        for j in (0, 1): M.face((ids[i][j], ids[i + 1][j], ids[i + 1][j + 1], ids[i][j + 1]), ca, ((0, j * l), (pas, j * l), (pas, (j + 1) * l), (0, (j + 1) * l)), (N[i, j], N[i + 1, j], N[i + 1, j + 1], N[i, j + 1]))
    return M


def combine(e, hp, at, haut, bas, tours, sur_h, piece_b, **k):
    """un combiné ressort-amortisseur entre hp (caisse) et at (bras) : trois pièces, trois moules"""
    L = float(np.linalg.norm(at - hp)); H, B, S, h = A.amortisseur(L, 0.0272, 0.0104, tours, 0.0184, haut, bas, mats=('acier_noir', 'alu_usine', 'ressort_clair', 'chrome'), n=8, pans=3, **k); S = spires(0.0272, 0.0116, h, tours, 9, 'ressort_clair'); axe = (0, 0, 1) if abs((at - hp)[0]) > 0.01 else (1, 0, 0); m = viser(hp, at, (0, 0, 1)); u = A._n(at - hp); a0, a1 = hp + u * haut, hp + u * (haut + h)
    for M, n in ((H, 'corps'), (B, 'tige'), (S, 'ressort')): M.nom = 'amorto_%s_%s' % (n, e)
    K = Maille('amorto_loin'); K.tube([(0, 0, 0.010), (0, 0, L * 0.555)], 0.0195, 3, 'alu_usine'); K = A.de_loin(K, H); Q = Maille('ressort_loin'); [Q.tube([(0, 0, h * q - 0.008), (0, 0, h * q + 0.008)], 0.030, 3, 'ressort_clair') for q in (0.17, 0.50, 0.83)]; Q = A.de_loin(Q, S)
    f, p = (E.paire_piece, E.paire) if '*' in e else (E.piece, E.pose)
    f('amortoHaut_' + e, pivot=hp, axe=axe, bout=at, sur=piece_b); f('amortoBas_' + e, piece_b, pivot=at, axe=axe, bout=hp, sur='caisse'); f('ressort_' + e, 'amortoHaut_' + e, pivot=a0, axe=axe, bout=a1, sur='amortoBas_' + e, etire=True)
    p(H, 'amortoHaut_' + e, m, K); p(B, 'amortoBas_' + e, m, 0); p(S, 'ressort_' + e, m @ T(0, 0, haut), Q)


def roues():
    for e, i, x, y, z in (('av', 0, XAV, YAV, ZAV), ('ar', 1, XAR, YAR, ZAR)):
        q = ROUE[e]; r, l = F['r'][i], F['l'][i]; c = V(x, y, z)
        E.paire_piece('moyeu_%s*' % e, pivot=(KP, y, z) if e == 'av' else c, axe=V(HR[0] - BR[0], HR[1] - BR[1], 0) if e == 'av' else (0, 1, 0)); E.paire_piece('roue_%s*' % e, 'moyeu_%s*' % e, pivot=c, axe=(1, 0, 0))
        P = A.pneu(r, l, F['jante'], q['lj'], q['pas'], q['creux'], q['sc'], q['texte'], nom='pneu_' + e, descente=0.034, talon=False); J = jante_sport(F['jante'], q['lj'], q['face'], 'jante_' + e, e == 'ar'); K = jante_loin(J, F['jante'], q['lj'], q['face'])
        if e == 'av': xd = q['disque']; A.disque(J, xd, 0.082, 0.0038, 0.046, 14); percages(J, VERS_X @ T(0, 0, xd), 0.082, 0.046, 0.0038, 14); J.tour([(0.030, xd - 0.012), (0.049, xd + 0.002), (0.034, xd + 0.020), (0.034, q['face'] - 0.004)], 8, 'acier_noir', VERS_X, vif=30, bande=True)
        else: J.tour([(0.024, -0.170), (0.030, -0.050), (0.060, -0.012), (0.060, 0.0030)], 8, 'alu', VERS_X, vif=30, bande=True)                                 # moyeu arrière, cannelé sur l’axe
        E.paire_pneu(P, 'roue_%s*' % e, T(*c), A.pneu_loin(P, r, l, F['jante'], q['creux'])); E.paire(J, 'roue_%s*' % e, T(*c), K)


def fusee():
    """porte-moyeu forgé entre les deux rotules, étrier de frein, bras de direction"""
    M = Maille('fusee', 0.8); z = ZAV; xd = XAV + ROUE['av']['disque']; k = KP
    M.tour([(0, -0.024), (0.024, -0.026), (0.034, -0.019), (0.034, 0.012), (0.026, 0.018), (0.026, xd - k - 0.010)], 9, 'alu', T(k, YAV, z) @ VERS_X, vif=35); M.vis((k - 0.024, YAV, z), (-1, 0, 0), 0.0100, 'six')
    for p, l in ((BR + (0, 0, z), 1.0), (HR + (0, 0, z), 1.0)): d = abs(p[1] - YAV); M.boite((0.030, 0.026, d + 0.004), viser(V(k + 0.004, YAV, z), p + V(0.004, 0, 0), (0, 0, 1)) @ T(0, 0, d / 2 + 0.004), 'alu', effile=(0.72, 0.8), sans='z')
    m = T(xd, YAV, z) @ R((1, 0, 0), -34) @ T(0, 0.0705, 0); M.boite((0.042, 0.038, 0.070), m, 'noir_moteur', effile=(0.84, 0.80)); M.boite((0.022, 0.028, 0.050), m @ T(-0.028, -0.002, 0), 'alu', effile=(0.85, 0.85)); M.vis([app(m, (0.004, 0.0195, q_)) for q_ in (-0.020, 0.020)], None, 0.0050, 'six'); etrier(M, m, -0.039, -1)
    M.tube(lisse([HR + V(-0.030, 0.021, z + 0.010), HR + V(-0.032, 0.022, z - 0.026), app(m, (-0.028, 0.011, 0.006))], 3), 0.0042, 4, 'caoutchouc')                              # flexible de frein, de la rotule à l’étrier
    M.tube([V(k - 0.002, YAV - 0.004, z + 0.022), V(0.418, 0.306, z + 0.066), TIR[1] - V(0, 0.017, 0)], [0.0120, 0.0095, 0.0080], 6, 'alu', plat=0.7); return M


TIR = (V(0.030, 0.404, -0.4120), V(0.3980, 0.2980, -0.5400))                                    # biellettes : derrière le pied de la colonne et les montants, au bras de fusée


def trains():
    z = ZAV; ro, rh = BR + (0, 0, z), HR + (0, 0, z)
    E.paire_piece('triBas_av*', pivot=BB + (0, 0, z), axe=(0, 0, 1), bout=ro, sur='moyeu_av*'); E.paire_piece('triHaut_av*', pivot=HB + (0, 0, z), axe=(0, 0, 1), bout=rh, sur='moyeu_av*')
    M = A.triangle(BB + (0, 0, z - 0.128), BB + (0, 0, z + 0.120), ro, 0.0128, 0.022, n=6, patte=BAV, nom='triBas'); E.paire(M, 'triBas_av*', loin=fils(M, 0.0150, 'acier_noir', *[[BB + (0, 0, z + q), (BB + ro + (0, 0, z + q)) / 2 + (0, 0.020, 0), ro] for q in (-0.128, 0.120)]))
    M = A.triangle(HB + (0, 0, z - 0.105), HB + (0, 0, z + 0.098), rh, 0.0105, 0.004, n=6, palier=0.036, nom='triHaut'); E.paire(M, 'triHaut_av*', loin=fils(M, 0.0125, 'acier_noir', *[[HB + (0, 0, z + q), rh] for q in (-0.105, 0.098)]))
    M = Maille('durite_av', 0.8); M.tube([V(0.1070, 0.4690, z + 0.085), V(0.1200, 0.4850, z + 0.076), V(0.1560, 0.4845, z + 0.064), V(0.2220, 0.4480, z + 0.053), rh + V(-0.090, 0.026, 0.034), rh + V(-0.030, 0.021, 0.010)], 0.0042, 4, 'caoutchouc'); E.paire(M, 'triHaut_av*')
    combine('av*', HAV, BAV, HT, 0.098, 8.6, 'caisse', 'triBas_av*'); E.paire(fusee(), 'moyeu_av*')
    E.piece('guidon', pivot=COL, axe=DIR); a, b = TIR; E.paire_piece('biellette_av*', 'guidon', pivot=a, axe=(0, 1, 0), bout=b, sur='moyeu_av*', etire=True); M = A.biellette(a, b, 0.0070, 'alu_mat'); E.paire(M, 'biellette_av*', loin=fils(M, 0.0085, 'alu_mat', [a, b])); E.meta['cinematique'] = {'av': A.cinematique(E, 'av')}



# ===================================================================== pont arrière : bras oscillant, essieu, chaîne, disque
def bras_arriere():
    """bras de fonte d’aluminium : deux poutres galbées, un pontet pour l’amortisseur, le porte-roulements ; l’axe d’acier d’une roue à l’autre"""
    E.piece('brasAr', pivot=PIV, axe=(1, 0, 0), bout=AXE, sur='moyeu_arD', etire=True); M = Maille('bras', 0.9)
    st = [((0.084, 0.336, 0.206), 0.030, 0.056), ((0.087, 0.332, 0.262), 0.032, 0.080), ((0.085, 0.311, 0.395), 0.032, 0.086), ((0.074, 0.279, 0.520), 0.032, 0.068), ((0.062, 0.249, 0.612), 0.030, 0.088)]
    P = np.array([q[0] for q in st], float); t = A._nn(np.gradient(P, axis=0)); B = []
    for (p, w, h), d in zip(st, t): x = A._n(V(1, 0, 0) - d * d[0]); y = np.cross(d, x); y = y if y[1] > 0 else -y; B.append([V(*p) + x * a + y * b for a, b in trace([(-w / 2, -h / 2, 0.011), (w / 2, -h / 2, 0.011), (w / 2, h / 2, 0.011), (-w / 2, h / 2, 0.011)], 1)])
    Q = Maille(); Q.anneaux(B, 'alu', vif=62); Q.tour([(0.020, -0.019), (0.0320, -0.0175), (0.0320, 0.0175), (0.020, 0.019)], 9, 'alu', T(0.084, *PIV[1:]) @ VERS_X, vif=30, bande=True, mats=['acier_noir', 'alu', 'acier_noir'])
    Q.rainure([V(0.1035, 0.334, 0.285), V(0.1015, 0.312, 0.395), V(0.0905, 0.284, 0.505)], 0.034, 0.0045, 0.30); M.ajoute(Q); M.symetrie()                                  # évidement de fonderie le long de la poutre
    M.boite((0.142, 0.046, 0.060), T(0, 0.316, 0.300) @ R((1, 0, 0), 9), 'alu', sans='xX', effile=(1, 0.85)); M.boite((0.150, 0.036, 0.052), T(0, 0.302, 0.428) @ R((1, 0, 0), 12), 'alu', sans='xX')
    for sg in (-1, 1): M.boite((0.007, 0.052, 0.046), T(sg * 0.0220, 0.328, 0.414) @ R((1, 0, 0), 12), 'alu', effile=(1, 0.7), sans='y')
    M.tour([(0, -0.034), (0.0095, -0.033), (0.0095, 0.033), (0, 0.034)], 6, 'zingue', T(*BAR) @ VERS_X, vif=30)
    M.tour([(0.0500, -0.082), (0.0500, -0.046), (0.0430, -0.036), (0.0430, 0.036), (0.0500, 0.046), (0.0500, 0.082)], 12, 'alu', T(*AXE) @ VERS_X, vif=30, bande=True)       # porte-roulements, excentrique de tension
    for x in (-0.063, 0.063): M.vis([(x, YAR + 0.050 * math.cos(rad(a)), ZAR + 0.050 * math.sin(rad(a))) for a in (28, 152, 208, 332)], None, 0.0055, 'btr'); M.rainure([(x * 1.0, YAR + 0.050 * math.cos(q), ZAR + 0.050 * math.sin(q)) for q in np.linspace(0, 2 * np.pi, 33)[:-1]], 0.0026, 0.0016, 0.7, True)
    A_ = Maille(); A_.tour([(0.0165, 0.078), (0.0165, 0.335)], 8, 'acier', VERS_X); M.repete(A_, [T(*AXE), T(*AXE) @ R((0, 1, 0), 180)])
    m = T(0.137, YAR, ZAR) @ R((1, 0, 0), -52) @ T(0, 0.079, 0); M.boite((0.046, 0.040, 0.072), m, 'noir_moteur', effile=(0.84, 0.80)); M.boite((0.024, 0.030, 0.050), m @ T(0.030, -0.002, 0), 'alu', effile=(0.85, 0.85)); M.vis([app(m, (0.0, 0.0205, q)) for q in (-0.021, 0.021)], None, 0.0052, 'six'); etrier(M, m, 0.042, 1); bec = app(m, (0.012, 0.016, -0.016)), app(m, (0.014, 0.046, -0.022))
    M.boite((0.060, 0.012, 0.062), m @ T(-0.046, -0.018, 0), 'alu', sans='X')                                                                    # étrier, sa patte sur le porte-roulements
    G = Galbe('xz', lambda x, z: 0.1870 + 1.5 * np.clip(0.600 - z, 0, None) ** 1.5 + 1.5 * np.clip(z - 0.650, 0, None) ** 1.4, sens=-1); c = trace([(0, 0.548), (0.052, 0.548, 0.012), (0.116, 0.580, 0.014), (0.116, 0.664, 0.018), (0, 0.690)], 1); M_ = Maille(); M_.decoupe(G, c, 'acier_noir', pas=0.0, r=0.0, prof=0.0045, axe=True)
    M_.symetrie(); M.ajoute(M_, T(0, -0.036, 0)); [M.boite((0.026, 0.0470, 0.0045), T(sg * 0.060, 0.1745, 0.622), 'acier_noir', sans='yY') for sg in (-1, 1)]; M.vis([(sg * 0.040, 0.1500, z) for sg in (-1, 1) for z in (0.62, 0.67)], (0, -1, 0), 0.006, 'btr'); K = Maille('bras_loin')
    for sg in (-1, 1): K.anneaux([[(sg * (x + a * 0.015), y + b * h / 2, z) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for (x, y, z), w, h in (st[0], st[2], st[4])], 'alu', vif=62)
    K.boite((0.142, 0.046, 0.150), T(0, 0.309, 0.360) @ R((1, 0, 0), 11), 'alu', sans='xXzZ'); K.tour([(0.0480, -0.082), (0.0480, 0.082)], 6, 'alu', T(*AXE) @ VERS_X); K.tube([AXE - V(0.300, 0, 0), AXE + V(0.300, 0, 0)], 0.0180, 3, 'acier'); E.pose(M, 'brasAr', loin=A.de_loin(K, M))
    M = Maille('durite_ar', 0.8); M.tube(lisse([(0.074, 0.372, 0.215), (0.112, 0.366, 0.300), (0.118, 0.350, 0.420), bec[1], bec[0]], 6), 0.0042, 4, 'caoutchouc'); E.pose(M, 'brasAr')
    # couronne et disque : ils tournent avec les roues
    M = Maille('couronne', 1.1); m = T(PIGNON[0], YAR, ZAR) @ VERS_X; M.tour([(0.034, -0.0028), (RC1 - 0.0010, -0.0028), (RC1 + 0.0010, 0.0028), (0.034, 0.0028)], 20, 'acier', m, vif=30, rep=4, bande=False); M.tour([(0.0165, -0.014), (0.050, -0.0125), (0.050, -0.003)], 9, 'alu_anodise', m, vif=30); M.tour([(0.050, 0.003), (0.050, 0.0100), (0.030, 0.0120), (0.030, 0.044), (0.0480, -0.0812 - PIGNON[0])], 9, 'alu_anodise', m, vif=30, bande=True)                  # leurs moyeux coiffent le porte-roulements : joints à lèvre
    for sg in (-1, 1):
        M.motif(m @ T(0, 0, sg * 0.0028) @ (np.eye(4) if sg > 0 else R((1, 0, 0), 180)), 0.176, 0.176, lambda a, b: dict(h=-0.0026 * ((np.abs((np.arctan2(b, a) / (2 * np.pi) * 40) % 1 - 0.5) < 0.24) & (np.hypot(a, b) > RC1 - 0.0052)), col=(12, 12, 12), op=((np.abs((np.arctan2(b, a) / (2 * np.pi) * 40) % 1 - 0.5) < 0.24) & (np.hypot(a, b) > RC1 - 0.0052)) * 0.95 + ((np.abs((np.arctan2(b, a) / (2 * np.pi) * 8) % 1 - 0.5) < 0.30) & (np.abs(np.hypot(a, b) - 0.0655) < 0.0065)) * 0.92), 0.004)      # dents et ajours, peints
    E.pose(M, 'roue_arG')
    M = Maille('disque_ar', 1.0); A.disque(M, 0.1370, 0.0880, 0.0042, 0.046, 16); percages(M, VERS_X @ T(0, 0, 0.1370), 0.0880, 0.046, 0.0042, 16); M.tour([(0.0480, 0.0812), (0.034, 0.090), (0.052, 0.1335), (0.052, 0.1405), (0.030, 0.1425), (0.030, 0.170), (0.0165, 0.172)], 10, 'alu_anodise', VERS_X, vif=30, bande=True); E.pose(M, 'roue_arD', T(0, YAR, ZAR))
    # chaîne : tendue du pignon à la couronne, elle garde ses deux bouts dans toutes les poses
    E.piece('chaine', pivot=PIGNON, axe=(1, 0, 0), bout=(PIGNON[0], YAR, ZAR), sur='brasAr', etire=True); a, b = PIGNON[1:], V(YAR, ZAR); d = b - a; D = np.linalg.norm(d); u = d / D; w = V(u[1], -u[0]); w = w if w[0] > 0 else -w; s_ = math.asin((RC1 - RC0) / D); c = []
    for ce, r, a0, a1, n in ((a, RC0, math.pi / 2 + s_, 1.5 * math.pi - s_, 4), (b, RC1, -math.pi / 2 - s_, math.pi / 2 + s_, 8)):
        for q in np.linspace(a0, a1, n + 1): c.append(ce + (u * math.cos(q) + w * math.sin(q)) * r)
    c = np.array(c); ha, ba = (c[-1] + c[0]) / 2 + (-0.0035, 0), (c[4] + c[5]) / 2 + (-0.0050, 0); c = np.vstack([c[:5], ba, c[5:], ha, c[:1]]); P = np.column_stack([np.full(len(c), PIGNON[0]), c]); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); M = Maille('chaine', 1.6); M.tube(P, 0.0088, 4, 'chaine', haut=(1, 0, 0), a0=45)
    def maillons(Z):
        d_, i, k = np.full(len(Z.P), 9.0), np.zeros(len(Z.P)), 0
        for q in range(len(P) - 1): e = P[q + 1] - P[q]; l = e @ e; v = np.clip(((Z.P - P[q]) @ e) / l, 0, 1); g = np.linalg.norm(Z.P - P[q] - v[:, None] * e, axis=1); o = g < d_; d_[o] = g[o]; i[o] = (L[q] + v[o] * math.sqrt(l))
        n = round(L[-1] / 0.01588 / 2) * 2; s = i / L[-1] * n; f = s % 1; ext = (np.floor(s) % 2) < 0.5; cote = np.abs(Z.N[:, 0]) > 0.6; e = np.abs(f - 0.5); axe_ = np.minimum(f, 1 - f) * 0.01588
        Z.h += np.where(cote, np.where(ext, 0.0012, 0.0) - 0.0018 * (e > 0.42) * ext + 0.0010 * (axe_ < 0.0026), np.where(e < 0.27, -0.0045, 0.0)); k = np.where(cote, np.where(axe_ < 0.0026, 1.35, np.where(ext, 1.0, 0.62)), np.where(e < 0.27, 0.28, 0.9)); Z.col *= k[:, None]
    M.peinture = maillons; E.pose(M, 'chaine')
    combine('ar', HAR, BAR, 0.046, 0.086, 6.4, 'caisse', 'brasAr')


# ===================================================================== cadre
def cadre():
    """berceau double de tubes ronds, tours d’amortisseurs, boucle arrière ; platines de bras découpées, goussets, cordons"""
    M = Maille('berceau', 0.6); c = 'cadre'
    M.tube(coude([(0.068, 0.352, -0.848), (0.078, 0.2885, -0.775), (0.080, 0.2870, -0.500), (0.108, 0.2730, -0.300), (0.108, 0.2680, 0.070), (0.108, 0.3000, 0.168)], (0, 0.05, 0.08, 0.08, 0.06, 0), 1), 0.0140, 6, c, bouts='d')
    M.tube(coude([(0.120, 0.7180, -0.716), (0.119, 0.7180, -0.540), (0.103, 0.7560, -0.350), (0.099, 0.7690, -0.100), (0.101, 0.7050, 0.135), (0.108, 0.5450, 0.222), (0.108, 0.3600, 0.206)], (0, 0.08, 0.10, 0.12, 0.09, 0.08, 0), 2), 0.0140, 7, c, bouts='d')
    M.tube([(0.1045, 0.7540, -0.3280), (0.1080, 0.5000, -0.3320), (0.1080, 0.2760, -0.2780)], 0.0135, 6, c); M.tube([(0.0790, 0.2890, -0.7560), (0.0900, 0.4520, -0.7440), (0.1180, 0.7120, -0.6900)], 0.0120, 6, c); M.tube([(0.0800, 0.2880, -0.5240), (0.0920, 0.4520, -0.5340), (0.1170, 0.7120, -0.5680)], 0.0120, 6, c)
    M.tube(coude([(0.0985, 0.7560, -0.020), (0.0970, 0.7480, 0.200), (0.0930, 0.7690, 0.6860), (0, 0.7690, 0.6960)], (0, 0.2, 0.03, 0), 2), 0.0110, 6, c); M.tube([(0.1080, 0.4900, 0.2170), (0.0960, 0.7560, 0.4560)], 0.0110, 6, c)
    for p, n, r in ((V(0.1048, 0.7400, -0.3283), (0, -1, 0), 0.0143), (V(0.1080, 0.2905, -0.2820), (0, 1, -0.24), 0.0143), (V(0.0795, 0.3040, -0.7550), (0, 1, 0.1), 0.0128), (V(0.0805, 0.3030, -0.5250), (0, 1, -0.05), 0.0128), (V(0.1078, 0.4960, 0.2220), (0, 0.72, 0.68), 0.0118), (V(0.0965, 0.7440, 0.4450), (0, -0.72, -0.68), 0.0118), (V(0.0985, 0.7535, -0.004), (0, 0, 1), 0.0118)): soudure(M, p, n, r)
    gousset(M, [(0.1050, 0.7480, -0.316), (0.1052, 0.7000, -0.318), (0.1005, 0.7580, -0.262)]); gousset(M, [(0.119, 0.7120, -0.5600), (0.1105, 0.6400, -0.5560), (0.1120, 0.7300, -0.4950)])
    E.paire(M, loin=fils(M, 0.0145, c, [(0.069, 0.346, -0.846), (0.080, 0.287, -0.745), (0.108, 0.271, -0.300), (0.108, 0.268, 0.080), (0.108, 0.302, 0.168)], [(0.118, 0.712, -0.690), (0.079, 0.292, -0.756)], [(0.117, 0.712, -0.568), (0.080, 0.290, -0.524)],
                         [(0.1045, 0.754, -0.328), (0.108, 0.276, -0.278)], [(0.101, 0.705, 0.135), (0.108, 0.545, 0.222), (0.108, 0.360, 0.206)], [(0.108, 0.490, 0.217), (0.096, 0.756, 0.456)]))
    M = Maille('platines', 0.8); p = trace([(0.150, 0.262, 0.012), (0.226, 0.276, 0.02), (0.250, 0.345, 0.02), (0.232, 0.425, 0.015), (0.196, 0.430, 0.015), (0.176, 0.345, 0.03), (0.146, 0.300, 0.012)], 1); m = repere(V(0.1035, 0, 0), (0, 0, -1), (0, 1, 0)); M.extrude(p * (-1, 1), 0.0090, m, 'alu_mat', faces='Z')     # platine de bras
    M.tour([(0.0165, 0), (0.0165, 0.0075), (0.0080, 0.0085), (0, 0.0086)], 6, 'zingue', T(0.1125, *PIV[1:]) @ VERS_X, vif=30); M.vis([(0.1125, 0.283, 0.190), (0.1125, 0.408, 0.214)], (1, 0, 0), 0.0055, 'btr')
    for y, x, zs in ((BB[1], 0.0925, (-0.128, 0.120)), (HB[1], 0.1025, (-0.105, 0.098))):                                                              # chapes des triangles
        for dz in zs:
            w = 0.0275 if y < 0.4 else 0.0235; h = 0.0205 if y < 0.4 else 0.0180; M.nappe(Nappe([[(x1, q, ZAV + dz + s_ * w) for x1, s_ in ((x + 0.034, -1), (x, -1), (x, 1), (x + 0.034, 1))] for q in (y - h, y + (h if y > 0.4 or dz < 0 else 0.010))], (), (1, 2)), 1, 1, 'acier_noir', bords='df', r=0, prof=0.0045)
            for s_ in (-1, 1): M.vis((BB[0] if y < 0.4 else HB[0], y, ZAV + dz + s_ * w), (0, 0, s_), 0.0085, 'six')          # têtes de l’axe
    y = HAV[1]; ch = trace([(0.108, y - 0.026), (0.112, y + 0.030), (0.140, y + 0.026), (HAV[0] + 0.017, y + 0.006), (HAV[0] + 0.013, y - 0.016), (HAV[0] - 0.012, y - 0.020)], 1)
    for zz in (-1, 1): M.extrude(ch, 0.0040, T(0, 0, HAV[2] + zz * 0.0200 - 0.002), 'acier_noir', faces='Zz')
    M.tour([(0, -0.031), (0.0095, -0.030), (0.0095, 0.030), (0, 0.031)], 6, 'zingue', T(*HAV), vif=30); E.paire(M, loin=0.3)
    M = Maille('traverses', 0.6); tr = lambda x, y, z, r=0.0120, n=6: M.tube([(-x, y, z), (x, y, z)], r, n, c)
    tr(0.078, 0.2885, -0.775); tr(0.080, 0.2870, -0.500); tr(0.118, 0.7170, HAV[2]); tr(0.108, 0.2690, 0.050); tr(0.101, HAR[1] + 0.024, HAR[2] - 0.004, 0.0135); tr(0.103, *PIV[1:], 0.0150, 8); tr(0.102, 0.7560, -0.335)
    for sg in (-1, 1): M.boite((0.006, 0.050, 0.044), T(sg * 0.0220, HAR[1] + 0.004, HAR[2]), c, effile=(1, 0.8), sans='')
    M.tour([(0, -0.032), (0.0095, -0.031), (0.0095, 0.031), (0, 0.032)], 6, 'zingue', T(*HAR) @ VERS_X, vif=30)
    h = COL - DIR * 0.262; M.boite((0.058, 0.050, 0.030), viser(h - DIR * 0.015, h + DIR, (0, 0, -1)) @ T(0, 0, 0.015), 'alu', ch=0.008); h = COL - DIR * 0.694; M.boite((0.110, 0.060, 0.010), viser(h, h + DIR, (0, 0, -1)), 'acier_noir', ch=0.010); E.pose(M, loin=0)            # paliers de colonne
    # sabots d’aluminium sous le berceau et sous le nez
    G = Galbe('xz', lambda x, z: 0.2530 + 0.0165 * A.marche(-0.30, -0.50, z) + 0.62 * np.clip(-0.775 - z, 0, None) ** 1.12, sens=-1); M = Maille('sabot', 0.5)
    M.decoupe(G, trace([(0, -0.868), (0.070, -0.868, 0.02), (0.088, -0.770, 0.03), (0.092, -0.480, 0.05), (0.118, -0.290, 0.05), (0.118, 0.060, 0.02), (0.090, 0.120, 0.02), (0, 0.120)], 1), 'alu_mat', pas=0.0, r=0.0, prof=0.0060, axe=True, lignes=[np.array([(0, -0.775), (0.087, -0.775)]), np.array([(0, -0.480), (0.092, -0.480)]), np.array([(0, -0.300), (0.1165, -0.300)])])
    for z_ in (-0.68, -0.59, -0.20, -0.12, -0.04): M.rainure(G.p(np.array([(0.030, z_), (0.072, z_)])), 0.020, 0.004, 0.8)                                                # lumières de vidange
    M.vis(G.p(np.array([(0.075, -0.80), (0.080, -0.52), (0.102, -0.27), (0.102, 0.03)])), None, 0.0065, 'btr'); M.symetrie(); E.pose(M, loin=0.2)


# ===================================================================== moteur, échappement
CYL = T(0, 0.4580, -0.0920) @ R((1, 0, 0), -90 - 8)                                              # axe du cylindre : z vers le haut et l’avant, y vers l’avant


def moteur():
    """gros monocylindre à double arbre : carter en deux moitiés, couvercles boulonnés, fût noir à ailettes affleurées, culasse nue"""
    M = Maille('carter', 0.75); dr = lambda x: repere(V(x, 0, 0), (0, 0, -1), (0, 1, 0)); ga = lambda x: repere(V(-x, 0, 0), (0, 0, 1), (0, 1, 0))                     # repères de flanc : dehors = z ; à droite a = −z du quad, à gauche a = z
    c = trace([(-0.150, 0.284, 0.03), (0.112, 0.284, 0.03), (0.152, 0.318, 0.02), (0.156, 0.392, 0.03), (0.104, 0.446, 0.03), (-0.010, 0.460, 0.01), (-0.176, 0.474, 0.012), (-0.206, 0.415, 0.03), (-0.206, 0.335, 0.03)], 1)
    for m, s_ in ((dr(0.0), -1), (ga(0.0), 1)): M.extrude(c * (s_, 1), 0.0880, m, 'moteur', faces='Z', ch=0.0070, dens=0.8)
    M.rainure([(0.0006, a[1], a[0]) for a in lisse(np.vstack([c, c[:1]]), pas=0.03)], 0.0034, 0.0016, 0.6)                                                        # plan de joint des demi-carters
    M.vis([V(sg * 0.0885, y, z) for sg in (-1, 1) for z, y in ((-0.188, 0.330), (-0.190, 0.418), (0.140, 0.330), (0.142, 0.392), (0.000, 0.448))], None, 0.0052, 'btr')
    # à droite : embrayage et pompe à eau sous un même couvercle
    b = trace([(-0.128, 0.300, 0.02), (-0.040, 0.292, 0.03), (0.072, 0.290, 0.05), (0.130, 0.330, 0.05), (0.126, 0.410, 0.05), (0.040, 0.446, 0.05), (-0.040, 0.420, 0.05), (-0.120, 0.394, 0.03)], 1) * (-1, 1)
    M.extrude(b, 0.0200, dr(0.0880), 'magnesium', faces='Z', ch=0.0050); g = lambda x, z, y: T(x, y, z) @ VERS_X
    M.tour([(0.0700, 0), (0.0690, 0.0130), (0.0600, 0.0185), (0, 0.0190)], 16, 'magnesium', g(0.1080, 0.052, 0.368), vif=32, dens=1.1); M.rainure([app(g(0.1080, 0.052, 0.368), (0.0555 * math.cos(a), 0.0555 * math.sin(a), 0.0186)) for a in np.linspace(0, 2 * np.pi, 41)[:-1]], 0.0036, 0.0020, 0.6, True); M.vis([app(g(0.1080, 0.052, 0.368), (0.0635 * math.cos(rad(a)), 0.0635 * math.sin(rad(a)), 0.0165)) for a in range(0, 360, 60)], None, 0.0048, 'btr')
    M.tour([(0.0360, 0), (0.0350, 0.0140), (0.0200, 0.0220), (0, 0.0230)], 10, 'magnesium', g(0.1080, -0.082, 0.346), vif=40); M.vis([app(g(0.1080, -0.082, 0.346), (0.0310 * math.cos(rad(a)), 0.0310 * math.sin(rad(a)), 0.0150)) for a in (30, 150, 270)], None, 0.0042, 'btr')
    n = A.ecrire('450', 120, 1.25, 0.18, (30, 29, 27), 1.0); M.autocollant(dr(0.1255) @ T(-0.052, 0.368, 0), 0.066, 0.066 * 120 / n.shape[1], n, epais=0.010, relief=0.0009)
    # à gauche : volant magnétique, carter de pignon (il cache l’entrée de la chaîne)
    b = trace([(-0.150, 0.310, 0.03), (-0.050, 0.292, 0.03), (0.020, 0.312, 0.03), (0.020, 0.420, 0.03), (-0.050, 0.436, 0.04), (-0.150, 0.412, 0.04)], 1); M.extrude(b, 0.0160, ga(0.0880), 'magnesium', faces='Z', ch=0.0045); h = lambda x, z, y: T(-x, y, z) @ R((0, 1, 0), -90)
    M.tour([(0.0580, 0), (0.0560, 0.0220), (0.0460, 0.0300), (0, 0.0320)], 14, 'magnesium', h(0.1040, -0.078, 0.362), vif=34, dens=1.1); M.vis([app(h(0.1040, -0.078, 0.362), (0.0500 * math.cos(rad(a)), 0.0500 * math.sin(rad(a)), 0.0280)) for a in range(30, 390, 72)], None, 0.0048, 'btr')
    b = trace([(0.072, 0.300, 0.02), (0.150, 0.292, 0.03), (0.182, 0.330, 0.02), (0.186, 0.380, 0.02), (0.150, 0.412, 0.03), (0.078, 0.410, 0.02)], 1); M.extrude(b, 0.0660, ga(0.0880), 'noir', faces='Z', effile=(1, 1)); [M.rainure([app(ga(0.1540), (z, y0, 0)), app(ga(0.1540), (z + 0.018, y1, 0))], 0.0070, 0.0040, 0.85) for z, y0, y1 in ((0.090, 0.322, 0.388), (0.110, 0.318, 0.392), (0.130, 0.318, 0.390))]
    K = Maille('carter_loin'); K.boite((0.190, 0.180, 0.350), T(0, 0.372, -0.026), 'moteur'); K.tour([(0.066, 0.0), (0, 0.002)], 8, 'magnesium', g(0.120, 0.052, 0.368)); E.pose(M, loin=A.de_loin(K, M))
    M = Maille('cylindre', 0.9); q = trace([(-0.0830, -0.0890, 0.026), (0.0830, -0.0890, 0.026), (0.0830, 0.0890, 0.026), (-0.0830, 0.0890, 0.026)], 1); M.extrude(q * 0.82, 0.146, CYL, 'noir_moteur', faces='', dens=0.6)
    A_ = Maille(); A_.extrude(q, 0.0074, None, 'noir_moteur', faces='Z', ch=0.0022, use=1.0, dens=0.7); M.repete(A_, [CYL @ T(0, 0, 0.018 + 0.0208 * k) for k in range(6)])
    M.extrude(q * (0.98, 1.0), 0.0760, CYL @ T(0, 0, 0.1430), 'moteur', faces='Zz', ch=0.0060, vif=50)                                                          # culasse
    for sx in (-1, 1):
        M.vis([app(CYL, (sx * 0.0815, y, 0.181)) for y in (-0.052, 0.052)], (sx, 0, 0), 0.0070, 'six'); [M.rainure([app(CYL, (sx * 0.0815, -0.062, z)), app(CYL, (sx * 0.0815, 0.062, z))], 0.0055, 0.0030, 0.7) for z in (0.157, 0.204)]
    u = np.array([(-0.0720, 0.219), (0.0720, 0.219), (0.0775, 0.240), (0.0630, 0.265), (0.0385, 0.270), (0.0145, 0.256), (-0.0145, 0.256), (-0.0385, 0.270), (-0.0630, 0.265), (-0.0775, 0.240)]); m = CYL @ repere(V(-0.0700, 0, 0), (0, 1, 0), (0, 0, 1)); M.extrude(u, 0.1400, m, 'magnesium', faces='Zz', ch=0.0040, vif=70)      # couvre-arbres à deux bosses
    M.vis([app(CYL, (sx * 0.0710, y, 0.2470)) for sx in (-1, 1) for y in (-0.050, 0.050)], (1, 0, 0), 0.0065, 'btr'); M.tour([(0.0100, 0), (0.0095, 0.031), (0.0075, 0.052)], 6, 'noir_mat', CYL @ T(-0.080, 0.012, 0.190) @ R((0, 1, 0), -78), vif=35, bande=True); M.tube(lisse([app(CYL, (-0.130, 0.012, 0.202)), app(CYL, (-0.146, 0.0, 0.236)), V(-0.112, 0.752, -0.086)], 3), 0.0040, 4, 'caoutchouc')      # bougie et son fil
    # admission : pipe, corps de papillon, manchon vers la boîte à air
    a = app(CYL, (0, -0.086, 0.180)); M.tube(lisse([a, a + V(0, 0.006, 0.034), V(0, 0.660, 0.060)], 2), [0.0310, 0.0290, 0.0290], 9, 'caoutchouc'); M.tour([(0.0290, 0), (0.0330, 0.004), (0.0330, 0.050), (0.0290, 0.054)], 10, 'alu', viser((0, 0.652, 0.040), (0, 0.670, 0.100)), vif=30, bande=True); M.boite((0.030, 0.034, 0.030), T(0.044, 0.665, 0.070), 'noir', effile=(0.8, 0.8))
    M.tube([(0, 0.670, 0.090), (0, 0.694, 0.140)], [0.0310, 0.0400], 9, 'caoutchouc')
    K = Maille('cylindre_loin'); [K.boite((a, b, c), CYL @ T(0, 0, h), k, sans=q) for a, b, c, h, k, q in ((0.158, 0.170, 0.140, 0.075, 'noir_moteur', 'zZ'), (0.164, 0.178, 0.078, 0.182, 'moteur', ''), (0.140, 0.146, 0.044, 0.242, 'magnesium', 'z'))]; E.pose(M, loin=A.de_loin(K, M))
    M = Maille('annexes', 0.8); M.tour([(0, -0.062), (0.0270, -0.058), (0.0270, 0.052), (0.0170, 0.058), (0, 0.075)], 7, 'noir_moteur', T(0.012, 0.4785, 0.0400) @ VERS_X, vif=35, bande=True); M.tube(lisse([(-0.030, 0.503, 0.044), (-0.046, 0.556, 0.078), (-0.066, 0.640, 0.124), (-0.078, 0.708, 0.170)], 4), 0.0046, 4, 'caoutchouc')                  # démarreur et son câble
    m = T(0, 0.4060, -0.3000) @ R((1, 0, 0), -6); M.boite((0.150, 0.062, 0.150), m @ R((1, 0, 0), -90), 'alu_mat', ch=0.016, dens=0.9); M.tour([(0.0190, 0), (0.0190, 0.014), (0, 0.016)], 9, 'noir_lisse', m @ T(0.040, 0.074, 0) @ R((1, 0, 0), -90), vif=35); M.vis([app(m, (q, 0.050, -0.031)) for q in (-0.060, 0.060)] + [app(m, (q, -0.050, -0.031)) for q in (-0.060, 0.060)], None, 0.0055, 'six'); M.boite((0.206, 0.024, 0.0100), m @ T(0, 0.030, -0.0295), 'acier_noir')
    M.tube(lisse([app(m, (-0.050, -0.068, 0.010)), app(m, (-0.056, -0.088, 0.040)), V(-0.060, 0.337, -0.197)], 3), 0.0090, 4, 'caoutchouc'); M.tube(lisse([app(m, (0.055, 0.062, 0.028)), app(m, (0.074, 0.080, 0.060)), V(0.080, 0.452, -0.165)], 3), 0.0090, 4, 'caoutchouc')                     # réservoir d’huile du carter sec
    M.boite((0.030, 0.052, 0.040), T(-0.089, 0.7215, -0.205) @ R((1, 0, 0), 12), 'noir', ch=0.004); M.tube(lisse([(-0.097, 0.880, -0.320), (-0.112, 0.760, -0.300), (-0.1135, 0.7520, -0.120), (-0.112, 0.7560, 0.060), (-0.108, 0.7450, 0.240)], 6), 0.0070, 4, 'caoutchouc')                                                     # bobine, faisceau le long du cadre
    E.pose(M, loin=0)
    # radiateur, derrière la colonne et dans son plan ; ventilateur, durites
    ce = COL - DIR * ((COL[1] - 0.602) / DIR[1]); av = np.cross(V(1, 0, 0), DIR); av = av if av[2] < 0 else -av; m = repere(ce - av * 0.0325, (-1, 0, 0), DIR); M = Maille('radiateur', 0.7)                              # z du repère : vers l’avant
    M.boite((0.230, 0.200, 0.030), m, 'noir_mat', sans='xX', dens=0.6)
    for sx in (-1, 1): M.boite((0.032, 0.206, 0.036), m @ T(sx * 0.130, 0, 0), 'alu_mat', effile=(1, 1), ch=0.007)
    for sx in (-1, 1):                                                                           # bacs sertis sur le faisceau, nervurés
        for sz in (-1, 1): M.rainure([app(m, (sx * 0.1200, q, sz * 0.018)) for q in (-0.099, 0.099)], 0.0030, 0.0018, 0.6); M.vis([app(m, (sx * 0.1165, q, sz * 0.018)) for q in np.linspace(-0.090, 0.090, 10)], None, 0.0026, 'trou')
        for q in np.linspace(-0.080, 0.080, 6): M.nervure([app(m, (sx * 0.1262, q, -0.018)), app(m, (sx * 0.1460, q, -0.010)), app(m, (sx * 0.1460, q, 0.010)), app(m, (sx * 0.1262, q, 0.018))], 0.0060, 0.0020)
    ail = lambda a, b: dict(h=-0.004 * (np.abs((b / 0.010) % 1 - 0.5) < 0.36) * (0.6 + 0.4 * (np.abs((a / 0.0032) % 1 - 0.5) < 0.3)), col=(64, 64, 66)); M.motif(m @ T(0, 0, 0.015), 0.228, 0.196, ail); M.motif(m @ T(0, 0, -0.015) @ R((0, 1, 0), 180), 0.228, 0.196, ail); M.tour([(0.080, 0), (0.080, 0.027), (0.070, 0.014), (0.030, 0.014), (0, 0.026)], 12, 'noir', m @ T(0, 0, -0.015) @ R((0, 1, 0), 180), vif=35)
    M.tour([(0.0150, 0), (0.0150, 0.014), (0.0195, 0.016), (0.0195, 0.025), (0, 0.027)], 9, 'zingue', m @ T(-0.131, 0.103, 0.004) @ R((1, 0, 0), -90), vif=35); K = Maille('radiateur_loin'); K.boite((0.292, 0.206, 0.034), m, 'noir_mat', sans='yY'); E.pose(M, loin=A.de_loin(K, M))
    M = Maille('durites', 0.8); a, b = app(m, (0.132, 0.072, -0.018)), app(m, (-0.132, -0.080, -0.018))
    M.tube(lisse([a, a + V(-0.002, 0.004, 0.030), V(-0.110, 0.662, -0.215), app(CYL, (-0.079, 0.040, 0.186))], 6), 0.0125, 5, 'caoutchouc'); M.tube(lisse([b, b + V(0.004, -0.006, 0.032), V(0.128, 0.440, -0.240), V(0.122, 0.386, -0.140), V(0.118, 0.365, -0.096)], 7), 0.0125, 5, 'caoutchouc'); E.pose(M, loin=0)


SIL = (V(0.198, 0.6260, 0.428), V(0.2320, 0.7020, 0.868))


def echappement():
    """tube coudé devant la culasse, passé dehors le long du cadre ; silencieux ovale relevé, tenu à la boucle arrière"""
    p0 = app(CYL, (0.016, 0.0880, 0.182)); P = lisse([p0, p0 + V(0.006, -0.012, -0.040), V(0.064, 0.562, -0.2700), V(0.118, 0.527, -0.2560), V(0.152, 0.508, -0.190), V(0.158, 0.502, -0.080), V(0.158, 0.508, 0.060), V(0.152, 0.538, 0.190), V(0.170, 0.594, 0.320), SIL[0]], 15); M = Maille('echappement', 0.85); M.tube(P, 0.0195, 7, 'inox')
    def patine(Z): A.chauffe(Z, np.clip((Z.P[:, 2] + 0.26) / 0.80, 0, 1), Z.P[:, 2] < 0.40)
    M.peinture = patine; u = A._n(P[1] - P[0]); M.tour([(0.0300, 0.0), (0.0300, 0.0070), (0.0205, 0.0090)], 10, 'acier', viser(p0 - u * 0.001, p0 + u), vif=35)
    for q in (0.30, 0.97): i = int(q * (len(P) - 1)); d = A._n(P[i + 1] - P[i]) if i + 1 < len(P) else A._n(P[i] - P[i - 1]); soudure(M, P[i], d, 0.0195, 0.0070)
    m = viser(*SIL); l = float(np.linalg.norm(SIL[1] - SIL[0])); M.tour([(0.0200, -0.004), (0.0475, 0.036), (0.0518, 0.043), (0.0518, 0.060), (0.0518, l - 0.046), (0.0518, l - 0.020), (0.0420, l - 0.002), (0.0203, l + 0.003)], 16, 'alu_mat', m, vif=30, mats=['inox', 'noir', 'noir', 'alu_usine', 'noir', 'noir', 'noir'], oval=1.14); [M.rainure([app(m, (0.0518 * math.cos(a), 0.0518 * 1.14 * math.sin(a), q)) for a in np.linspace(0, 2 * np.pi, 41)[:-1]], 0.0030, 0.0018, 0.75, True) for q in (0.0605, l - 0.0465)]; M.tour([(0.0235, l), (0.0230, l + 0.026), (0.0185, l + 0.027), (0.0180, l - 0.012), (0, l - 0.012)], 10, 'inox', m, vif=30, mats=['inox', 'inox', 'noir_mat', 'noir_mat'])
    M.vis([app(m, (0.0518 * math.cos(rad(a)), 0.0518 * 1.14 * math.sin(rad(a)), q)) for a in range(0, 360, 45) for q in (0.051, l - 0.032)], None, 0.0034, 'btr')
    b = A.ecrire('SAUTERELLE', 90, 1.2, 0.16, (36, 37, 39), 1.0); M.autocollant(repere(app(m, (0.0518, 0, 0.174)), A._n(SIL[0] - SIL[1]), A._n(np.cross(V(1, 0, 0), A._n(SIL[0] - SIL[1])))), 0.172, 0.172 * 90 / b.shape[1], b, epais=0.016, relief=0.0)
    q = app(m, (0, 0, 0.300)); M.anneaux([[app(m, (0.0540 * math.cos(a), 0.0540 * 1.14 * math.sin(a), z)) for a in np.linspace(0, 2 * np.pi, 16)[:-1]] for z in (0.288, 0.312)], 'acier_noir', vif=30); a, b = q + V(-0.020, 0.048, 0), V(0.0945, 0.7640, 0.6200); M.boite((0.0045, 0.030, float(np.linalg.norm(b - a))), viser(a, b, (0, 0, 1)) @ T(0, 0, float(np.linalg.norm(b - a)) / 2), 'acier_noir', sans='zZ')
    K = Maille('echappement_loin'); K.tube([p0, (0.075, 0.556, -0.268), (0.155, 0.506, -0.180), (0.158, 0.505, 0.060), SIL[0]], 0.022, 3, 'inox'); K.tour([(0.030, 0.010), (0.052, 0.045), (0.052, l - 0.010), (0.020, l), (0, l)], 7, 'alu_usine', m, vif=35, mats=['noir', 'alu_usine', 'noir', 'noir_mat'], oval=1.14); E.pose(M, loin=A.de_loin(K, M))



# ===================================================================== carrosserie : tôles tendues entre lignes de caractère
def peser(M, a, b):
    """normales des faces a … b pondérées par l’aire : les panneaux restent tendus, le virage tient dans le congé ; les bords roulés qui suivent s’y raccordent"""
    P = np.array(M.v); cle = lambda i: tuple(np.round(P[i], 6)); coin = {}; ng = []
    for f in M.f[a:b]:
        q = P[list(f)]; n = np.cross(q[2] - q[0], q[-1] - q[1]) / 2 if len(f) == 4 else np.cross(q[1] - q[0], q[2] - q[0]) / 2; ng.append(n)
        for i in f: coin.setdefault(cle(i), []).append(n)
    neuf = {k: A._n(sum(v)) for k, v in coin.items()}
    for j in range(a, b): M.nn[j] = [tuple(neuf[cle(i)]) for i in M.f[j]]
    for j in range(b, len(M.f)): M.nn[j] = [tuple(neuf[cle(i)]) if cle(i) in neuf and neuf[cle(i)] @ np.array(n) > 0.6 else n for i, n in zip(M.f[j], M.nn[j])]


def tendu(M, L, ek, mat, bords='azdf', r=0.0035, prof=0.012, inverse=True, dens=1.0, **k):
    """tôle tendue du bord vers l’axe. L : lignes de caractère (K points), ou (ligne, congé[, pans du congé]) ; entre deux lignes, un nombre donne le bombé du panneau.
    ek : pans par intervalle, le long des lignes"""
    li, bo = [], {}
    for q in L:
        if isinstance(q, float): bo[len(li)] = q
        else: q = q if isinstance(q, tuple) else (q, 0.0, 1); li.append((np.asarray(q[0], float), q[1], q[2] if len(q) > 2 else 1))
    rg = []
    for i, (l, d, n) in enumerate(li):
        if i in bo and i: rg.append(bo[i])
        if d: a, b = conge(li[i - 1][0], l, li[i + 1][0], d); rg += [a] + ([(a + 2 * l + b) / 4] if n > 1 else []) + [b]
        else: rg.append(l)
    for i, q in enumerate(rg):
        if isinstance(q, float): a, b = rg[i - 1], rg[i + 1]; n = A._nn(np.cross(np.gradient((a + b) / 2, axis=0), b - a)); rg[i] = (a + b) / 2 + n * q * (-1 if inverse else 1)
    S = Nappe(np.array(rg)); f0 = len(M.f); M.nappe(S, 1, ek, mat, bords=bords, r=r, prof=prof, inverse=inverse, dens=dens, **k); nk = int(np.sum(ek) if hasattr(ek, '__len__') else ek * (S.nk - 1)); f1 = f0 + (S.nr - 1) * nk; peser(M, f0, f1)
    if k.get('dos'):                                                                             # le retour du bord vers le dos ne se voit jamais : le bord pend, simplement
        o = f1; g = list(range(o))
        for b in bords: n = nk if b in 'az' else S.nr - 1; q = 2 if (r.get(b, r.get('', 0)) if isinstance(r, dict) else r) else 1; g += range(o, o + q * n); o += (q + 1) * n
        garder(M, g + list(range(o, len(M.f)))); M.cartes[-1]['menu'] = True                 # réduit de loin avec la tôle, il la percerait
    return S


# lignes du capot et de l’aile avant, du nez au poste (sept stations) : échine, arête du plateau, épaule, creux, crête, bord
AV_ = {k: np.array(v, float) for k, v in dict(
    echine=[(0, 0.742, -0.902), (0, 0.796, -0.815), (0, 0.844, -0.710), (0, 0.884, -0.600), (0, 0.914, -0.500), (0, 0.936, -0.415), (0, 0.949, -0.350)],
    arete=[(0.030, 0.7425, -0.898), (0.046, 0.791, -0.815), (0.058, 0.838, -0.710), (0.065, 0.877, -0.600), (0.069, 0.906, -0.500), (0.070, 0.928, -0.415), (0.069, 0.941, -0.350)],
    epaule=[(0.066, 0.7440, -0.888), (0.091, 0.783, -0.808), (0.109, 0.825, -0.706), (0.121, 0.861, -0.598), (0.126, 0.887, -0.499), (0.124, 0.902, -0.415), (0.117, 0.908, -0.350)],
    creux=[(0.124, 0.7545, -0.867), (0.151, 0.766, -0.796), (0.172, 0.783, -0.703), (0.185, 0.799, -0.598), (0.191, 0.802, -0.501), (0.187, 0.780, -0.418), (0.176, 0.736, -0.354)],
    crete=[(0.300, 0.796, -0.812), (0.345, 0.818, -0.762), (0.377, 0.835, -0.688), (0.391, 0.837, -0.598), (0.385, 0.812, -0.510), (0.363, 0.754, -0.436), (0.333, 0.676, -0.380)],
    bord=[(0.424, 0.796, -0.776), (0.487, 0.807, -0.724), (0.530, 0.811, -0.662), (0.541, 0.800, -0.594), (0.529, 0.764, -0.518), (0.499, 0.704, -0.454), (0.452, 0.632, -0.402)]).items()}
# aile arrière, du garde-jambe à la pointe (huit stations) : le long de la selle, creux, crête en diagonale, bord
AR_ = {k: np.array(v, float) for k, v in dict(
    selle=[(0.128, 0.700, 0.140), (0.126, 0.742, 0.172), (0.126, 0.775, 0.230), (0.130, 0.789, 0.320), (0.134, 0.796, 0.430), (0.136, 0.803, 0.560), (0.133, 0.812, 0.690), (0.118, 0.822, 0.800)],
    creux=[(0.186, 0.650, 0.190), (0.192, 0.694, 0.226), (0.198, 0.738, 0.286), (0.204, 0.764, 0.372), (0.210, 0.779, 0.480), (0.212, 0.792, 0.602), (0.205, 0.808, 0.728), (0.186, 0.826, 0.832)],
    crete=[(0.256, 0.637, 0.218), (0.282, 0.703, 0.256), (0.312, 0.763, 0.318), (0.344, 0.803, 0.408), (0.372, 0.829, 0.518), (0.392, 0.847, 0.640), (0.400, 0.861, 0.758), (0.386, 0.871, 0.848)],
    bord=[(0.394, 0.594, 0.264), (0.464, 0.642, 0.316), (0.506, 0.696, 0.374), (0.531, 0.740, 0.454), (0.541, 0.771, 0.552), (0.532, 0.796, 0.658), (0.504, 0.820, 0.762), (0.452, 0.844, 0.838)]).items()}


NOIR_ = (25, 26, 28)
# décor : la patte de la sauterelle, cuisse et tibia qui se rejoignent en un genou vif (vue de dessus : x, z)
PATTE_AV = [V((0.214, -0.566), (0.470, -0.736), (0.517, -0.684), (0.526, -0.600), (0.498, -0.462), (0.493, -0.588), (0.466, -0.652), (0.226, -0.520)), V((0.232, -0.496), (0.446, -0.620), (0.472, -0.566), (0.476, -0.492), (0.455, -0.560), (0.434, -0.584), (0.238, -0.480))]
PATTE_AR = [V((0.196, 0.800), (0.296, 0.604), (0.498, 0.418), (0.525, 0.468), (0.526, 0.566), (0.509, 0.506), (0.482, 0.474), (0.326, 0.632), (0.222, 0.806)), V((0.244, 0.806), (0.342, 0.650), (0.470, 0.512), (0.488, 0.540), (0.360, 0.672), (0.262, 0.808))]
BANDE = V((-0.02, -0.812), (0.0, -0.812), (0.020, -0.758), (0.043, -0.665), (0.054, -0.560), (0.058, -0.450), (0.059, -0.320), (-0.02, -0.320))


def aplat(Z, poly, axes=(0, 2), coul=NOIR_, rug=0.42, b=0.0009):
    """polygone imprimé en projection, au bord net"""
    P = Z.P[:, axes].astype(float); k = np.where((np.abs(P - poly.mean(0)) < np.ptp(poly, axis=0)).all(1))[0]
    if not len(k): return
    d = A.dist_ligne(P[k], poly, True)[0]; m = A.marche(-b, b, np.where(A.dedans(P[k], poly), d, -d)) * (Z.N[k, 3 - sum(axes)] > 0.15); Z.col[k] += (A.lin(np.array(coul) / 255.0) - Z.col[k]) * m[:, None]; Z.rug[k] += (rug - Z.rug[k]) * m


def crotte(Z, bord):
    """ce que lèvent les roues, sur une tôle teintée dans la masse ; bord : de 0 (à l’abri) à 1 (au ras de l’arête exposée). Un voile mat, en nuages, puis des éclats de
    boue sèche, plus sombres. La teinte du menu multiplie toute la tôle : le voile n’y est qu’un éclaircissement, l’éclat qu’un assombrissement"""
    n = A.fbm(Z.P, 9.0, 4, 151); v = np.clip(0.12 + bord, 0, 1) * A.marche(0.40, 0.70, n); Z.col += (0.76 - Z.col) * (0.26 * v)[:, None]; Z.rug += (0.80 - Z.rug) * 0.62 * v
    c = 0.10 * bord + 0.16 * (A.bruit(Z.P, 14.0, 83) - 0.5) * 2; e = np.maximum(A.marche(0.76, 0.80, 0.55 * A.bruit(Z.P, 190.0, 61) + 0.45 * A.bruit(Z.P, 71.0, 67) + c - 0.04), A.marche(0.80, 0.85, 0.6 * A.bruit(Z.P, 430.0, 71) + 0.4 * A.bruit(Z.P, 160.0, 73) + c))
    e = e * A.marche(0.02, 0.40, bord) * (0.45 + 0.55 * A.bruit(Z.P, 60.0, 89)); Z.col *= (1 - 0.60 * e)[:, None]; Z.rug += (0.90 - Z.rug) * e; Z.h += 0.0003 * e


def avis(M, S, r, k, cote, l, h, titre, lignes=(), bande=(226, 176, 28)):
    """étiquette d’usine (l × h mm), posée d’un seul côté sur une tôle qui a son reflet : son texte se lit"""
    p, n = S.en(r, k); p, n = p * V(cote, 1, 1), n * V(cote, 1, 1); n = n if n[1] > 0 else -n; m = repere(p, V(1, 0, 0) - n * n[0], np.cross(n, V(1, 0, 0) - n * n[0])); B = Maille(); B.ajoute(M, None if cote > 0 else MIROIR); Q = Maille('etiquette', 1.0); Q.pastille(B, m, l / 1000, h / 1000, A.etiquette(titre, lignes, l, h, bande), nx=3, ny=2, ecart=0.0010); E.pose(Q, loin=0)


def ailes():
    q = AV_; M = Maille('capotAv', 1.15); ek = [2, 2, 2, 1, 2, 1]
    ailes.av = tendu(M, [q['bord'], 0.0030, (q['crete'], 0.009), -0.0030, (q['creux'], 0.020, 2), 0.0015, (q['epaule'], 0.009), (q['arete'], 0.005), q['echine']], ek, 'livree', bords='adf', r={'a': 0.0035, 'd': 0.0035, 'f': 0}, prof=0.013, dos='envers', lache=(3, 2), ep=0.0115); S = ailes.av
    for k in range(4): M.rainure([S.en(r_, 2.62 + 0.46 * k + 0.20 * (9.0 - r_))[0] for r_ in np.linspace(8.85, 7.35, 7)], 0.0170, 0.0070, 0.96)                                        # ouïes du radiateur au flanc du capot
    M.vis([S.en(*q_)[0] for q_ in ((5.9, 4.7), (5.9, 1.3), (1.2, 5.35), (12.6, 5.55))], None, 0.0062, 'btr'); ex = lambda P: np.maximum(A.marche(0.34, 0.51, np.abs(P[:, 0])), 0.7 * A.marche(-0.80, -0.89, P[:, 2])); M.peinture = lambda Z: [ajours(Z), crotte(Z, ex(Z.P))] + [aplat(Z, q_) for q_ in PATTE_AV + [BANDE]]; avis(M, S, 4.5, 4.25, -1, 62, 38, 'ATTENTION', ['CASQUE OBLIGATOIRE', 'UN SEUL PILOTE']); M.symetrie(); E.pose(M)
    q = AR_; M = Maille('aileAr', 1.15); ailes.ar = tendu(M, [q['bord'], 0.0030, (q['crete'], 0.0075), -0.0030, (q['creux'], 0.016, 2), 0.0010, q['selle']], [1, 2, 2, 1, 2, 1, 1], 'livree', bords='adf', r={'a': 0.0035, 'd': 0.0035, 'f': 0.0035}, prof=0.013, dos='envers', lache=(3, 2), ep=0.012); S = ailes.ar
    M.vis([S.en(*q_)[0] for q_ in ((6.6, 2.4), (6.6, 4.9), (1.0, 0.45), (6.2, 6.6))], None, 0.0062, 'btr'); ex_ = lambda P: np.maximum(A.marche(0.44, 0.27, P[:, 2]) * A.marche(0.77, 0.63, P[:, 1]), 0.7 * A.marche(0.42, 0.52, np.abs(P[:, 0]))); M.peinture = lambda Z: [crotte(Z, ex_(Z.P))] + [aplat(Z, q_) for q_ in PATTE_AR]; avis(M, S, 3.5, 6.0, 1, 52, 32, 'PRESSION PNEUS', ['AV 0,30 BAR', 'AR 0,28 BAR'], (196, 196, 192)); E.paire(M)
    # bavettes de plastique noir : derrière la roue avant, et devant la roue arrière au droit du talon
    M = Maille('bavette', 0.8); tendu(M, [V((0.268, 0.580, -0.348), (0.334, 0.552, -0.346), (0.400, 0.548, -0.354)), 0.006, V((0.206, 0.731, -0.379), (0.336, 0.682, -0.401), (0.444, 0.640, -0.420))], 2, 'noir', bords='adf', r=0.0025, prof=0.010, inverse=False)
    for u in (0.30, 0.5, 0.70): M.nervure([(0.225 + 0.21 * u, 0.668 - 0.055 * u, -0.366), (0.268 + 0.132 * u, 0.572 - 0.024 * u, -0.348)], 0.012, 0.0035)
    E.paire(M)
    # garde-talon : un arceau d’aluminium au bout du marchepied, son filet tendu dedans
    M = Maille('garde_talon', 0.9); P = lisse(coude(NERF, (0, 0.10, 0.055, 0.055, 0.055, 0.055, 0.10, 0), 1)[7:], 60); pied = lambda q: P[np.linalg.norm(P - q, axis=1).argmin()]; B_ = V(pied((0.276, 0.290, 0.275)), (0.286, 0.486, 0.252), (0.428, 0.476, 0.268), pied((0.494, 0.322, 0.311))); M.tube(coude(B_, (0, 0.045, 0.060, 0), 2), 0.0080, 5, 'alu_mat'); g = lambda u, v: B_[0] * (1 - u) * (1 - v) + B_[3] * u * (1 - v) + B_[1] * (1 - u) * v + B_[2] * u * v
    boucles = []
    for u, x_ in ((0.23, 0.310), (0.51, 0.385), (0.78, 0.460)): a, b = pied((x_, 0.300, 0.290)) + (0, 0.0115, -0.002), g(u, 1.0); x = A._n(B_[3] - B_[0]) * 0.0125; M.nappe(Nappe([[a - x, b - x], [a + x, b + x]]), 1, 1, 'sangle'); boucles.append(b)          # en bas, au droit des sangles du marchepied
    for v in (0.40, 0.70): a, b = g(0.0, v), g(1.0, v); x = V(0, 0.0125, -0.003); M.nappe(Nappe([[a - x, b - x], [a + x, b + x]]), 1, 1, 'sangle', inverse=True); boucles += [a, b]
    def bouclees(Z): k = np.max([A.marche(0.0172, 0.0156, np.linalg.norm(Z.P - q, axis=1)) for q in boucles], 0) * np.isin(Z.carte, alu); Z.col += (A.lin(np.array((36, 36, 37)) / 255.0) - Z.col) * k[:, None]; Z.h += 0.0014 * k; Z.rug += (0.85 - Z.rug) * k
    alu = [i for i, c in enumerate(M.cartes) if c['mat'] == 'alu_mat']; M.peinture = bouclees; E.paire(M)


def selle():
    """assise plate et longue : dessus tendu, flancs qui rentrent sous l’arête ; étroite aux genoux, relevée au bout"""
    z = np.array((-0.064, -0.030, 0.060, 0.170, 0.300, 0.430, 0.560, 0.668, 0.706, 0.722)); yc = np.array((0.886, 0.872, 0.832, 0.8105, 0.8120, 0.8240, 0.8400, 0.8520, 0.8440, 0.8240)); w = np.array((0.046, 0.060, 0.082, 0.106, 0.126, 0.134, 0.131, 0.119, 0.105, 0.094))
    yb = np.array((0.826, 0.806, 0.776, 0.762, 0.768, 0.778, 0.788, 0.796, 0.794, 0.782)); wb = np.array((0.084, 0.093, 0.106, 0.118, 0.131, 0.137, 0.134, 0.123, 0.112, 0.103)); p = lambda x, y: np.column_stack([x + 0 * z, y, z]); M = Maille('selle', 1.35)
    selle.S = tendu(M, [p(wb, yb), 0.0030, (p(w, yc - 0.004), 0.020, 2), 0.0030, p(0, yc)], [1, 1, 2, 2, 1, 1, 1, 1, 1], 'skai', bords='adf', r={'a': 0, 'd': 0, 'f': 0}, prof=0.010); S = selle.S
    M.couture(lisse([S.en(4.35, k)[0] for k in np.linspace(0.25, 6.55, 22)] + [S.en(4.62, 6.86)[0], S.en(5.15, 6.93)[0], S.en(5.998, 6.95)[0]], 70), 0.0060, (108, 107, 104), 0.0013); M.couture([S.en(1.55, k)[0] for k in np.linspace(0.25, 7.75, 60)], 0.0060, (108, 107, 104), 0.0013); M.rainure(lisse([S.en(4.15, k)[0] for k in np.linspace(0.05, 6.75, 22)] + [S.en(4.45, 7.04)[0], S.en(5.10, 7.11)[0], S.en(5.998, 7.13)[0]], 70), 0.0030, 0.0014, 0.35)
    for k in np.linspace(2.15, 5.9, 19): M.nervure([S.en(q, k)[0] for q in np.linspace(4.55, 6.0, 5)], 0.0085, 0.0016)
    M.symetrie(); i = [1, 2, 3, 5, 7, 8]; M.nappe(Nappe([np.column_stack([sg * (wb[i] - 0.0035), yb[i] + 0.0045, z[i]]) for sg in (1, -1)]), 1, 1, 'dessous'); E.pose(M)          # son fond de plastique noir


def reservoir():
    """couvercle de réservoir étroit, entre capot et selle ; bouchon et sa mise à l’air, soufflet de la colonne"""
    z = np.array((-0.358, -0.290, -0.210, -0.130, -0.066)); p = lambda x, y: np.column_stack([x, y, z]); M = Maille('reservoir', 1.3)
    reservoir.S = tendu(M, [p((0.1215, 0.1212, 0.1162, 0.1057, 0.0885), (0.854, 0.857, 0.850, 0.832, 0.808)), (p((0.1145, 0.1150, 0.1110, 0.1000, 0.0820), (0.9025, 0.911, 0.905, 0.880, 0.844)), 0.012, 2), 0.0015, (p((0.068, 0.068, 0.065, 0.058, 0.046), (0.9345, 0.945, 0.940, 0.914, 0.8745)), 0.008), p((0, 0, 0, 0, 0), (0.9420, 0.952, 0.948, 0.923, 0.882))], [1, 2, 2, 1], 'noir', bords='adf', r=0, prof=0.012); S = reservoir.S
    M.nappe(Nappe([V((0.0885, 0.790, -0.092), (0.0875, 0.815, -0.092), (0.082, 0.851, -0.092), (0.046, 0.881, -0.092), (0, 0.889, -0.092)), V((0.084, 0.778, -0.034), (0.0805, 0.798, -0.034), (0.0700, 0.821, -0.034), (0.044, 0.857, -0.034), (0, 0.8620, -0.034))], plis_k=[1, 2, 3]), 1, 1, 'noir_mat')      # par le joint de la selle on voit du noir, pas le sol
    M.nervure(S.ligne(4.0, 0.30, 3.75, 40), 0.0110, 0.0022); M.rainure(S.ligne(4.45, 0.30, 3.75, 40), 0.0030, 0.0014, 0.35); M.vis([S.en(4.05, 0.13)[0], S.en(3.9, 3.88)[0]], None, 0.0060, 'btr')          # moulures le long du genou, vis de fixation
    M.rainure([(0.0530 * math.cos(a), S.en(6.5, 2.17)[0][1], -0.196 + 0.0530 * math.sin(a)) for a in np.linspace(-np.pi / 2, np.pi / 2, 25)], 0.0060, 0.0024, 0.55); M.symetrie(); E.pose(M)                     # collerette du bouchon
    M = Maille('bouchon', 1.6); m = viser(V(0, 0.9455, -0.196), V(0, 0.9455, -0.196) + A._n(V(0, 1, 0.16))); M.tour([(0.043, 0), (0.0415, 0.0045), (0.0365, 0.005), (0.0360, 0.020), (0.0325, 0.024), (0, 0.0255)], 12, 'noir', m, vif=40, mats=['noir_lisse'] * 2 + ['noir'] * 3)
    for k in range(14): a = 2 * math.pi * (k + 0.5) / 14; M.rainure([app(m, (0.0365 * math.cos(a), 0.0365 * math.sin(a), q)) for q in (0.006, 0.0215)], 0.0060, 0.0024, 0.45)
    M.tour([(0.0075, 0.0235), (0.0062, 0.036), (0, 0.037)], 6, 'noir_lisse', m, vif=40); M.tube(lisse([app(m, (0, 0, 0.034)), app(m, (0.004, -0.030, 0.056)), V(0.012, 0.985, -0.262), COL - DIR * 0.060 + V(0.014, 0, 0.010)], 7), 0.0040, 4, 'caoutchouc'); K = Maille('bouchon_loin'); K.tour([(0.0415, 0), (0.0365, 0.022), (0, 0.025)], 6, 'noir', m, vif=40); E.pose(M, loin=A.de_loin(K, M))
    M = Maille('soufflet', 1.0); c = COL - DIR * 0.083; M.tour([(0.040, -0.004), (0.0345, 0.008), (0.0285, 0.007), (0.0230, 0.016), (0.0130, 0.024)], 9, 'caoutchouc', viser(c, COL, (0, 0, -1)), vif=60, bande=True); E.pose(M)


FLANC = {k: np.array(v, float) for k, v in dict(
    haut=[(0.1232, 0.8670, -0.3620), (0.1262, 0.8700, -0.2880), (0.1205, 0.8630, -0.2050), (0.1095, 0.8440, -0.1250), (0.0975, 0.8170, -0.0500), (0.0990, 0.8080, -0.0080)],
    pli=[(0.1490, 0.7960, -0.3630), (0.1810, 0.7850, -0.2900), (0.1850, 0.7850, -0.2080), (0.1640, 0.7950, -0.1200), (0.1330, 0.7970, -0.0440), (0.1150, 0.7940, 0.0050)],
    bas=[(0.1660, 0.6860, -0.3640), (0.1720, 0.6640, -0.2960), (0.1750, 0.6960, -0.2120), (0.1540, 0.7430, -0.1200), (0.1260, 0.7660, -0.0380), (0.1120, 0.7640, 0.0120)]).items()}


def ouies():
    """flancs entre capot et selle, en deux pièces : la tôle teintée affleure le réservoir et se replie sous sa ligne ; dessous, l’écope noire du radiateur, qui porte le nom"""
    q = FLANC; M = Maille('flanc', 1.4); ouies.S = tendu(M, [q['haut'], 0.0020, (q['pli'], 0.007), q['pli'] + (q['bas'] - q['pli']) * 0.20], [1, 2, 2, 1, 1], 'livree', bords='azd', r={'z': 0.0020, 'a': 0, 'd': 0}, prof=0.006, inverse=False); S = ouies.S; h = q['haut'][:5]; M.nappe(Nappe([h + (-0.0110, -0.0125, 0), h - (0.0012, 0.0016, 0)]), 1, 1, 'noir_mat', inverse=False)          # le jeu entre flanc et réservoir a un fond
    M.vis([S.en(1.0, 0.25)[0], S.en(1.0, 4.2)[0]], None, 0.0062, 'btr'); E.paire(M)
    d = q['bas'] - q['pli']; a = q['pli'] + d * 0.12 - (0.0055, 0, 0); b = q['bas'].copy()
    for sg in (1, -1):
        M = Maille('ecope_' + 'GD'[sg > 0], 1.4); o = Maille(); S = tendu(o, [a, -0.0030, b], [1, 2, 2, 1, 1], 'noir', bords='zdf', r=0.0025, prof=0.008, inverse=False, dos='dessous', lache=(2, 2), ep=0.0065)
        for k in range(3): o.rainure([S.en(r_, 0.26 + 0.24 * k + 0.10 * (1 - r_))[0] for r_ in (0.45, 1.0, 1.65)], 0.0150, 0.0060, 0.95)
        M.ajoute(o, None if sg > 0 else MIROIR); g = lambda r_, k: S.en(r_, k)[0] * (sg, 1, 1); p, n = g(0.92, 2.02), S.en(0.92, 2.02)[1] * (sg, 1, 1); av_ = A._n(g(0.92, 1.4) - g(0.92, 2.6)) * sg; av_ = A._n(av_ - n * (av_ @ n)); t = A.ecrire('SAUTERELLE', 110, 1.3, 0.20, (214, 213, 207), 1.0)
        M.autocollant(repere(p, av_, np.cross(n, av_)), 0.172, 0.172 * t.shape[0] / t.shape[1], t, epais=0.016, relief=0.0); M.peinture = ajours; E.pose(M)


# --------------------------------------------------------------------- la tête : lame, masque noir, deux yeux étroits
FACE = Galbe('xy', [(0, 0.740, -0.8720), (0, 0.670, -0.8860), (0, 0.600, -0.8780), (0.100, 0.765, -0.8520), (0.100, 0.700, -0.8660), (0.100, 0.620, -0.8580), (0.200, 0.785, -0.8230), (0.200, 0.730, -0.8370), (0.160, 0.660, -0.8420), (0.240, 0.775, -0.8080)], sens=-1, sym=True, lisser=1e-6)
OEIL = trace([(0.0540, 0.6745, 0.010), (0.1180, 0.6845, 0.030), (0.1820, 0.7160, 0.030), (0.2150, 0.7640, 0.006), (0.1240, 0.7420, 0.050), (0.0570, 0.7250, 0.010)], 1)
CUV = ((0.0930, 0.7078, 0.0203), (0.1465, 0.7262, 0.0155))                                      # centre et rayon des deux projecteurs


def tete():
    c = V((0, 0.7340, -0.9000), (0, 0.7080, -0.9120), (0, 0.6720, -0.9170), (0, 0.6360, -0.9120), (0, 0.6040, -0.8990)); s = V((0.0370, 0.7360, -0.8890), (0.0350, 0.7080, -0.8970), (0.0310, 0.6720, -0.9010), (0.0245, 0.6360, -0.8990), (0.0150, 0.6040, -0.8920)); m = V((0.0060, 0, 0.0010),) + c
    M = Maille('lame', 1.4); tendu(M, [s, 0.0015, (m, 0.0030), c], [2, 1, 1, 1], 'livree', bords='a', r=0.003, prof=0.009, inverse=False); M.symetrie(); E.pose(M)
    M = Maille('masque', 1.2); ext = trace([(0, 0.5985), (0.060, 0.5985, 0.01), (0.128, 0.6240, 0.02), (0.178, 0.6700, 0.02), (0.2250, 0.7420, 0.015), (0.2340, 0.7780, 0.006), (0.110, 0.7560), (0.036, 0.7380), (0, 0.7355)], 1)
    M.decoupe(FACE, ext, 'noir', trous=[OEIL], pas=0.0, r=0.0035, prof=0.016, axe=True); q = lambda *l: FACE.p(np.array(l)); M.vis(q((0.1700, 0.6860), (0.0420, 0.6120)), None, 0.0065, 'agrafe')
    for k in range(3): M.rainure(q((0.060 + 0.026 * k, 0.632 + 0.0060 * k), (0.078 + 0.026 * k, 0.660 + 0.0070 * k)), 0.0110, 0.0060, 0.95)                   # ouïes, comme des mandibules
    M.peinture = ajours; M.symetrie(); E.pose(M)
    # optique : platine brillante, deux cuvettes à lentille, trait de jour sous la paupière ; glace bombée
    M = Maille('optique', 1.8); d = A._dehors(OEIL); n = FACE.n(OEIL); h = FACE.p(OEIL); K = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) + 0.018, sens=-1); bo = OEIL - d * 0.004; fo = K.p(bo); c = M.carte('noir_lisse', 1.0, True); a, b = [M.som(p - q_ * 0.012) for p, q_ in zip(h, n)], [M.som(p) for p in fo]; k = len(OEIL)
    for i in range(k): M.face((a[i], b[i], b[(i + 1) % k], a[(i + 1) % k]), c)
    M.decoupe(K, bo, 'noir_lisse', trous=[cercle(r, 10, x, y, 18) for x, y, r in CUV], pas=0.0, r=0.0, prof=0.0)
    for x, y, r in CUV:
        p, nn = K.p((x, y))[0], K.n((x, y))[0]; m = viser(p, p + nn); M.tour([(r + 0.0030, -0.0012), (r + 0.0008, 0.0032), (r * 0.62, -0.0185)], 10, 'reflecteur', m, vif=25, mats=['alu_mat', 'reflecteur'], a0=18); M.tour([(r * 0.66, -0.0170), (r * 0.48, -0.0060), (0, -0.0008)], 8, 'lentille', m, vif=75)
        M.motif(m @ T(0, 0, -0.006), r * 1.34, r * 1.34, A.lentille(r * 0.66), 0.016)
    G = lisse([(0.0600, 0.6815), (0.1180, 0.6925), (0.1790, 0.7225), (0.2070, 0.7575)], 7); P = K.p(G); M.jonc(P, np.linspace(0.0062, 0.0046, len(G)), np.linspace(0.0062, 0.0042, len(G)), K.n(G), 3, 'led', dens=1.2); led = len(M.cartes) - 3
    def coeur(Z): j = np.isin(Z.carte, (led, led + 1, led + 2)); e = A.dist_ligne(Z.P[j][:, :2], G)[0]; Z.col[j] *= (0.52 + 0.48 * np.exp(-(e / 0.0017) ** 2))[:, None]
    M.peinture = coeur; nz = V(0.10, 0.05, -1); av = lambda P, e: K.p(np.atleast_2d(np.asarray(P, float)[:, :2])) + V(0, 0, -e); f = [('noir_lisse', av(OEIL + d * 0.002, 0.012)[::2], nz)] + [(q_, av(cercle(r * w, 6, x, y, 15), e), nz) for x, y, r in CUV for q_, w, e in (('reflecteur', 0.96, 0.0145), ('lentille', 0.62, 0.0160))]
    f += [('led', av(np.array([p + V(0, 0.005), q_ + V(0, 0.005), q_ - V(0, 0.004), p - V(0, 0.004)]), 0.017), nz) for p, q_ in zip(G[:-1:3], G[3::3])]; E.paire(M, loin=A.plaques_loin(M, f))
    M = Maille('glace', 0.9); D = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) - 0.0006 - 0.0040 * A.marche(0, 0.022, A.dist_ligne(np.column_stack([x, y]), OEIL, True)[0]), sens=-1); M.decoupe(D, OEIL - d * 0.0020, 'verre', pas=0.040, r=0.0, prof=0.0, bords=False); E.paire(M, loin=0)
    # conduit d’air : du masque au radiateur, derrière les tubes ; il ferme le jour
    M = Maille('conduit', 0.8); ST = np.array([(-0.8500, 0.0790, 0.0990, 0.4970, 0.7110), (-0.8360, 0.0790, 0.0990, 0.4970, 0.7110), (-0.8310, 0.0755, 0.0960, 0.5000, 0.7095), (-0.7000, 0.0690, 0.0930, 0.5270, 0.7015), (-0.5600, 0.0760, 0.0970, 0.5180, 0.7030), (-0.4700, 0.1010, 0.1080, 0.4900, 0.7150)])      # z, demi-largeurs et hauteurs, en bas puis en haut
    inc = lambda z, y: 0.351 * A.marche(-0.60, -0.47, z) * (y - 0.602) + 0.15 * A.marche(-0.79, -0.85, z) * (y - 0.486)          # la sortie est dans le plan du radiateur, l’entrée recule sous les optiques
    def coupe(q, c=0.017, e=0.0): z, xb, xh, yb, yh = q; return [(x, y, z + inc(z, y)) for x, y in ((-xb + c, yb + e), (xb - c, yb + e), (xb - e, yb + c), (xh - e, yh - c), (xh - c, yh - e), (-xh + c, yh - e), (-xh + e, yh - c), (-xb + e, yb + c))]
    M.anneaux([coupe(q) for q in ST], 'noir', vif=50); M.anneaux([coupe(q, 0.017, 0.004) for q in (ST[0], (-0.8000, *[np.interp(-0.8000, ST[:, 0], ST[:, i]) for i in range(1, 5)]))], 'noir_mat', vif=50, dedans=True, bouts='f')
    def flanc(z, y): q = [np.interp(z, ST[:, 0], ST[:, i]) for i in range(1, 5)]; t = np.clip((y - q[2] - 0.017) / (q[3] - q[2] - 0.034), 0, 1); return V(q[0] + (q[1] - q[0]) * t, y, z + inc(z, y))
    L = [flanc(z, 0.618 + 0.10 * (z + 0.83)) for z in np.linspace(-0.828, -0.476, 16)]
    for sg in (V(1, 1, 1), V(-1, 1, 1)):                                                          # joint des deux coquilles et ses agrafes, nervures du dessous, ouïes d’extraction à la sortie
        M.rainure([q * sg for q in L], 0.0034, 0.0020, 0.55); M.nervure([q * sg + (0, 0.0065, 0) for q in L], 0.0070, 0.0026); M.vis([flanc(z, 0.618 + 0.10 * (z + 0.83)) * sg for z in (-0.775, -0.640, -0.520)] + [flanc(-0.843, y) * sg for y in (0.535, 0.680)], sg * (1, 0, 0), 0.0075, 'agrafe')
        for z in (-0.795, -0.745, -0.695, -0.645): M.nervure([flanc(z, 0.548) * sg, flanc(z + 0.020, 0.598) * sg], 0.0130, 0.0038)
        for k in range(4): M.rainure([flanc(-0.590 + 0.027 * k, 0.548 - 0.006 * k) * sg, flanc(-0.570 + 0.027 * k, 0.608 - 0.004 * k) * sg], 0.0120, 0.0055, 0.95)
    for y in (0.523, 0.551, 0.579): M.boite((0.1504 + 0.222 * (y - 0.514), 0.0085, 0.018), T(0, y, -0.838 + 0.15 * (y - 0.486)) @ R((1, 0, 0), 16), 'noir', sans='xXZ')
    for sx in (-1, 1): M.boite((0.0190, 0.0200, 0.0130), T(sx * 0.1015, 0.6840, -0.5580), 'caoutchouc', sans='xX')          # ses plots, aux montants du cadre
    M.peinture = ajours; K = Maille('conduit_loin'); K.anneaux([[(x, y, z) for x, y in ((-xb, yb), (xb, yb), (xh, yh), (-xh, yh))] for z, xb, xh, yb, yh in ST[[0, 3, 5]]], 'noir', vif=20); E.pose(M, loin=A.de_loin(K, M))

def pare_chocs():
    """boucle légère d’aluminium, plaque ajourée"""
    M = Maille('pare_chocs', 1.0); r = 0.0125; M.tube(coude([(0.0697, 0.3410, -0.8355), (0.086, 0.410, -0.906), (0.116, 0.500, -0.9310), (0.1240, 0.5720, -0.9290), (0, 0.5740, -0.9325)], (0, 0.05, 0.05, 0.045, 0), 2), r, 6, 'alu_mat'); M.tube([(0.0980, 0.4450, -0.9165), (0, 0.4450, -0.9200)], 0.0105, 6, 'alu_mat'); soudure(M, V(0.0920, 0.4450, -0.9170), V(-1, 0, 0), 0.0105)
    G = Galbe('xy', lambda x, y: -0.9195 - 0.10 * (y - 0.447), sens=-1); M.decoupe(G, trace([(0, 0.452), (0.0880, 0.452, 0.010), (0.1100, 0.5640, 0.010), (0, 0.5640)], 1), 'alu_mat', trous=[trace([(0.018, 0.4660, 0.008), (0.0740, 0.4660, 0.012), (0.0880, 0.5400, 0.012), (0.018, 0.5400, 0.008)], 1)], pas=0.0, r=0.0, prof=0.0035, axe=True)
    M.boite((0.0130, 0.052, 0.034), T(0.0720, 0.372, -0.852) @ R((1, 0, 0), 24), 'acier_noir', effile=(1, 0.8)); M.vis([(0.0790, 0.360, -0.850), (0.0790, 0.384, -0.862)], (1, 0, 0), 0.0055, 'six'); demi(M); g = V((0.0697, 0.341, -0.8355), (0.100, 0.455, -0.918), (0.124, 0.566, -0.930))
    K = Maille('pare_chocs_loin'); K.tube(np.vstack([g * (-1, 1, 1), g[::-1]]), 0.0145, 3, 'alu_mat'); K.tube([(-0.098, 0.446, -0.918), (0.098, 0.446, -0.918)], 0.0125, 3, 'alu_mat'); [K.facette([(a, 0.452, -0.920), (b, 0.452, -0.920), (d, 0.562, -0.931), (c, 0.562, -0.931)], (0, 0, -1), 'alu_mat') for a, b, c, d in ((-0.018, 0.018, -0.018, 0.018), (0.074, 0.092, 0.088, 0.112), (-0.092, -0.074, -0.112, -0.088))]; E.pose(M, loin=A.de_loin(K, M))


# ===================================================================== protections latérales : tube, filet, repose-pied à dents, pédales
NERF = [(0.1120, 0.2900, -0.2620), (0.300, 0.300, -0.304), (0.560, 0.330, -0.320), (0.6055, 0.338, -0.262), (0.6055, 0.338, 0.262), (0.560, 0.332, 0.320), (0.300, 0.292, 0.286), (0.1180, 0.2640, 0.150)]
YSOL = F['pieds'][1]                                                                             # le dessus des dents : la semelle y pose


def protections():
    M = Maille('nerf', 0.9); r = 0.0145; P = coude(NERF, (0, 0.10, 0.055, 0.055, 0.055, 0.055, 0.10, 0), 1); M.tube(P, r, 6, 'alu_mat', bouts='df'); M.tube([(0.2350, 0.2965, -0.2900), (0.2350, 0.2900, 0.040), (0.2350, 0.2822, 0.2385)], 0.0100, 5, 'alu_mat'); M.tube([(0.1140, 0.2820, 0.040), (0.440, 0.2850, 0.040), (0.520, 0.3000, 0.040), (0.5980, 0.3360, 0.040)], 0.0125, 6, 'alu_mat')
    for p, n, q in ((V(0.2350, 0.2965, -0.2790), (0, 0, 1), 0.0105), (V(0.2350, 0.2828, 0.2260), (0, 0, -1), 0.0105), (V(0.5900, 0.3320, 0.040), (-1, -0.4, 0), 0.0130)): soudure(M, p, n, q)
    tx, tz = (0.310, 0.385, 0.460, 0.535), ((-0.232, -0.166, -0.100), (0.136, 0.200, 0.264))
    def attaches(Z):                                                                             # les sangles font le tour des tubes
        k = np.zeros(len(Z.P)); bord = np.abs(Z.P[:, 0] - 0.6055) < 0.017; dedans_ = np.abs(Z.P[:, 0] - 0.2350) < 0.0125
        for z in tz[0] + tz[1]: k = np.maximum(k, (bord | dedans_) * A.marche(0.0155, 0.0135, np.abs(Z.P[:, 2] - z)))
        for x in tx: k = np.maximum(k, ((Z.P[:, 2] < -0.27) | (Z.P[:, 2] > 0.27) | (np.abs(Z.P[:, 2] - 0.040) < 0.0145)) * (np.abs(Z.P[:, 0] - x) < 0.0150))
        Z.col += (A.lin(np.array((36, 36, 37)) / 255.0) - Z.col) * k[:, None]; Z.h += 0.0016 * k; Z.rug += (0.85 - Z.rug) * k
    M.peinture = attaches; patte(M, V(0.1225, 0.2860, -0.2660), V(1, 0.05, -0.1), V(0, 0.3, 1), 0.054, 0.040); patte(M, V(0.1225, 0.2660, 0.1300), V(1, 0, 0), V(0, 0.1, 1), 0.054, 0.034)
    K = Maille('nerf_loin'); K.tube([NERF[0], *NERF[2:]], 0.0165, 3, 'alu_mat'); K.tube([(0.2350, 0.2950, -0.2950), (0.2350, 0.2830, 0.2550)], 0.0115, 3, 'alu_mat'); E.paire(M, loin=A.de_loin(K, M))
    M = Maille('filet', 1.0); w = 0.0135; sang = lambda a, b, dx, f: [M.nappe(Nappe([[q + s * dx * w for q in (a, (a + b) / 2 - V(0, f, 0), b)] for s in (-1, 1)]), 1, 1, 'sangle', inverse=dx[0] < 0.5)]; y = lambda x: float(np.interp(x, [0.235, 0.6055], [0.3030, 0.3520]))
    for z in tz[0] + tz[1]: a, b = V(0.2350, 0.2990 if z < 0 else 0.2940, z) if z < 0.25 else V(0.2720, 0.2995, z), V(0.6055, 0.3510, z); sang(a, b, V(0, 0, 1), 0.004)
    for x in tx:                                                                                 # au droit du repose-pied, elles s’accrochent à ses deux plaques ; au large, au tube du milieu
        a, b = (V(x, YSOL - 0.0165, -0.013), V(x, YSOL - 0.0165, 0.093)) if x < 0.47 else (V(x, 0.3185, 0.030), V(x, 0.3185, 0.050)); sang(V(x, y(x) - 0.0030, -0.300 - (x - 0.3) * 0.06), a, V(1, 0, 0), 0.0065); sang(b, V(x, y(x) - 0.0060, 0.290 + (x - 0.3) * 0.11), V(1, 0, 0), 0.0065)
    def tresse(Z): Z.h += 0.0005 * np.sin(Z.P[:, 0] * 2400) * np.sin(Z.P[:, 2] * 2400)
    M.peinture = tresse; E.paire(M)
    M = Maille('repose_pied', 1.3); x0, x1, z0, z1 = 0.268, 0.466, -0.014, 0.094; d = 6
    dents = [(x0, YSOL - 0.026)] + [(x1, YSOL - 0.026)] + [(x1 - (x1 - x0) * k / (2 * d), YSOL - (0.0 if k % 2 else 0.0125)) for k in range(2 * d + 1)]
    for z, m in ((z0, repere(V(0, 0, z0 + 0.0022), (-1, 0, 0), (0, 1, 0))), (z1, T(0, 0, z1 - 0.0022))): M.extrude([((-x if z == z0 else x), y) for x, y in dents], 0.0045, m, 'acier_noir', faces='Z', vif=20)
    M.decoupe(Galbe('xz', lambda x, z: 0 * x + YSOL - 0.0140), trace([(x0, z0, 0), (x1, z0, 0), (x1, z1, 0), (x0, z1, 0)], 0), 'acier_noir', trous=[rectangle(0.070, 0.066, 0.008, 1, x0 + 0.054, 0.040), rectangle(0.070, 0.066, 0.008, 1, x1 - 0.054, 0.040)], pas=0.0, r=0.0, prof=0.010, nus=lambda c: np.ones(len(c), bool))
    M.boite((0.060, 0.012, 0.030), T(0.300, 0.2960, 0.040), 'acier_noir', sans='yY'); M.boite((0.0045, 0.024, z1 - z0), T(x1 + 0.0022, YSOL - 0.0190, 0.040), 'acier_noir', effile=(1, 1)); E.paire(M)
    # pédale de frein à droite, sélecteur à gauche
    M = Maille('pedale', 1.4); c_ = V(0.292, 0.372, -0.122); n = A._n(V(0, 0.90, 0.44)); m = repere(c_, (1, 0, 0), np.cross(n, (1, 0, 0))); M.extrude(trace([(-0.026, -0.017, 0.005), (0.026, -0.017, 0.005), (0.026, 0.017, 0.005), (-0.026, 0.017, 0.005)], 1), 0.0065, m, 'alu_mat', ch=0.0012); M.motif(m @ T(0, 0, 0.0065), 0.050, 0.032, lambda a, b: dict(h=0.0022 * (np.abs(((b / 0.0080) % 1) - 0.5) < 0.24) * (np.abs(((a / 0.0100) % 1) - 0.5) < 0.38)), 0.004)
    M.tube([c_ - n * 0.001, c_ + V(-0.016, -0.012, 0.022), V(0.226, 0.330, -0.040), V(0.196, 0.306, 0.020), V(0.150, 0.300, 0.062)], [0.0080, 0.0080, 0.0085, 0.0090, 0.0100], 6, 'alu_mat', plat=0.7); M.tour([(0.0150, -0.032), (0.0150, 0.012), (0, 0.014)], 8, 'zingue', T(0.142, 0.300, 0.066) @ VERS_X, vif=30, bande=True); E.pose(M, loin=0)
    M = Maille('selecteur', 1.4); a = V(-0.150, 0.352, 0.026); b = V(-0.196, 0.372, -0.118); M.tour([(0.0085, -0.066), (0.0140, -0.010), (0.0140, 0.010), (0, 0.011)], 7, 'zingue', T(*a) @ R((0, 1, 0), -90), vif=30, bande=True); M.tube([a + V(-0.004, 0, 0), a + V(-0.020, 0.006, -0.050), b], [0.0085, 0.0070, 0.0075], 6, 'alu_mat', plat=0.65, haut=(1, 0, 0)); M.tour([(0.0060, 0), (0.0105, 0.004), (0.0105, 0.066), (0, 0.068)], 8, 'caoutchouc', T(*b) @ R((0, 1, 0), -90), vif=45, bande=True); E.pose(M, loin=0)


# ===================================================================== sous la selle, queue, poignée arrière
def dessous_selle():
    M = Maille('boite_air', 0.6); M.boite((0.176, 0.082, 0.330), T(0, 0.7360, 0.285), 'noir', ch=0.014); M.boite((0.176, 0.034, 0.260), T(0, 0.7700, 0.575), 'dessous', ch=0.008)
    for sg in (-1, 1):
        for q in range(5): M.nervure([(sg * 0.088, 0.708, 0.160 + 0.055 * q), (sg * 0.088, 0.760, 0.160 + 0.055 * q)], 0.010, 0.0035)
    M.vis([(sg * 0.088, 0.767, z) for sg in (-1, 1) for z in (0.150, 0.285, 0.420)], None, 0.0065, 'btr'); E.pose(M)
    M = Maille('cache', 1.1); S = tendu(M, [V((0.081, 0.826, -0.060), (0.091, 0.803, -0.015), (0.100, 0.783, 0.045), (0.1065, 0.773, 0.100), (0.112, 0.7665, 0.150)), 0.0020, (V((0.100, 0.800, -0.060), (0.110, 0.782, -0.015), (0.1195, 0.762, 0.045), (0.1225, 0.752, 0.100), (0.1225, 0.748, 0.150)), 0.009),
        V((0.098, 0.772, -0.060), (0.110, 0.740, -0.015), (0.1185, 0.708, 0.045), (0.1205, 0.694, 0.100), (0.1195, 0.696, 0.150))], 1, 'noir', bords='zf', r=0.0028, prof=0.006, inverse=False); M.vis([S.en(3.45, 1.35)[0], S.en(3.40, 3.55)[0]], None, 0.0065, 'btr'); M.rainure(S.ligne(3.12, 0.15, 3.85, 24), 0.0030, 0.0013, 0.35); E.paire(M)          # il sort de sous la selle et passe derrière la pointe du flanc


FEU = trace([(-0.0780, 0.7620, 0.010), (0.0780, 0.7620, 0.010), (0.0900, 0.7935, 0.010), (-0.0900, 0.7935, 0.010)], 2)
QUEUE = Galbe('xy', lambda x, y: 0.8560 - 0.32 * (y - 0.775) - 1.1 * x ** 2)


def queue():
    """fin de coque : support noir, un seul feu en travers, catadioptres ; poignée d’aluminium"""
    M = Maille('queue', 1.2); M.decoupe(QUEUE, trace([(0, 0.7400), (0.0800, 0.7420, 0.012), (0.1120, 0.8040, 0.008), (0, 0.8080)], 1), 'noir', trous=[], pas=0.0, r=0.0035, prof=0.030, axe=True); M.symetrie(); E.pose(M)
    M = Maille('croupe', 0.9); S = tendu(M, [V((0.128, 0.7940, 0.622), (0.1225, 0.8050, 0.740), (0.104, 0.8110, 0.846)), (V((0.102, 0.8020, 0.622), (0.096, 0.8130, 0.740), (0.084, 0.8165, 0.846)), 0.008), 0.0010, V((0, 0.8030, 0.622), (0, 0.8170, 0.740), (0, 0.8200, 0.853))], [1, 2], 'noir', bords='af', r={'a': 0, 'f': 0.003}, prof=0.010)
    for z in (0.752, 0.776, 0.800, 0.824): M.nervure([(-0.060 * k, 0.8165, z) for k in (-1, 0, 1)], 0.0080, 0.0022)
    M.vis([(0.076, 0.8150, 0.738)], (0, 1, 0.06), 0.0080, 'agrafe'); M.symetrie(); E.pose(M)                                 # entre les ailes, derrière la selle
    M = Maille('feu_ar', 1.8); d = A._dehors(FEU); av = lambda P, e: QUEUE.p(np.asarray(P, float)[:, :2]) + V(0, 0, e); K = Galbe('xy', lambda x, y: QUEUE.h(np.column_stack([x, y])) + 0.0030); M.decoupe(K, FEU, 'feu_fond', pas=0.0, r=0.0015, prof=0.006); pri = lambda u, v: dict(h=0.0014 * (np.abs(((u + v) / 0.0080) % 1 - 0.5) + np.abs(((u - v) / 0.0080) % 1 - 0.5)))
    M.motif(repere(K.p((0, 0.7778))[0], (1, 0, 0), (0, 1, 0)), 0.170, 0.028, pri, 0.02)
    G = K.p(np.array([(-0.0740, 0.7850), (-0.030, 0.7830), (0, 0.7720), (0.030, 0.7830), (0.0740, 0.7850)])); M.jonc(G, 0.0080, 0.0070, K.n(G[:, :2]), 3, 'feu', dens=1.1); E.pose(M)
    M = Maille('glace_ar', 0.9); K2 = Galbe('xy', lambda x, y: QUEUE.h(np.column_stack([x, y])) + 0.0125); M.decoupe(K2, FEU - d * 0.0010, 'verre_rouge', pas=0.0, r=0.0, prof=0.008); E.pose(M, loin=0)
    M = Maille('poignee_ar', 1.0); M.tube(coude([(0.0930, 0.7560, 0.600), (0.1080, 0.7300, 0.740), (0.1120, 0.7180, 0.8920), (0, 0.7180, 0.8920)], (0, 0.08, 0.055, 0), 2), 0.0110, 6, 'alu_mat', bouts='d'); demi(M); E.pose(M)


# ===================================================================== poste de pilotage
AXP = A._n(V(0.988, 0, 0.156)); MAIN = V(*F['mains']); po = lambda d: MAIN + AXP * (d + 0.066)       # le long de la poignée droite, depuis le bout du cintre


def poste():
    g = 'guidon'; ce = COL - DIR * 0.022 + V(0, 0, 0.004); yb = ce[1]; M = Maille('cintre', 1.0); P = coude([(0, yb, ce[2]), (0.062, yb, ce[2]), tuple(po(-0.285) - V(0, 0.002, 0)), tuple(po(0))], (0, 0.045, 0.050, 0), 2); M.tube(P, 0.0112, 7, 'alu_anodise', bouts='f'); demi(M)
    M.tube([(-0.128, yb + 0.036, ce[2] - 0.004), (0.128, yb + 0.036, ce[2] - 0.004)], 0.0070, 6, 'alu_anodise'); M.tour([(0.0100, -0.098), (0.0215, -0.096), (0.0215, 0.096), (0.0100, 0.098)], 9, 'mousse', T(0, yb + 0.036, ce[2] - 0.004) @ VERS_X, vif=50, bande=True); t = A.ecrire('SAUTERELLE', 90, 1.2, 0.16, (206, 206, 200), 1.0); n = A._n(V(0, 0.75, 0.66)); M.autocollant(repere(V(0, yb + 0.036, ce[2] - 0.004) + n * 0.0215, (1, 0, 0), np.cross(n, (1, 0, 0))), 0.150, 0.150 * 90 / t.shape[1], t, epais=0.012, relief=0.0); K = Maille('cintre_loin'); q_ = V((0.062, yb, ce[2]), po(-0.285), po(0)); K.tube(np.vstack([q_[::-1] * (-1, 1, 1), q_]), 0.0130, 3, 'alu_anodise'); K.tube([(-0.098, yb + 0.036, ce[2] - 0.004), (0.098, yb + 0.036, ce[2] - 0.004)], 0.0235, 4, 'mousse'); E.pose(M, g, loin=A.de_loin(K, M))
    M = Maille('poignee', 1.8); m = viser(po(-0.130), po(0)); M.tour([(0.0112, 0), (0.0215, 0.001), (0.0215, 0.005), (0.0160, 0.008), (0.0160, 0.126), (0.0185, 0.129), (0, 0.134)], 9, 'caoutchouc', m, vif=45, bande=True)
    for k in range(16): zz = 0.0130 + k * 0.0070; M.rainure(np.array([app(m, (0.0162 * math.cos(a), 0.0162 * math.sin(a), zz)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]]), 0.0026, 0.0013, 0.5, True)
    E.paire(M, g, loin=fils(M, 0.0185, 'caoutchouc', [po(-0.130), po(0)], n=4))
    M = Maille('levier', 1.3); c = po(-0.166); a = c + V(0.004, 0.0, -0.032); M.tour([(0.0112, -0.0110), (0.0180, -0.0100), (0.0180, 0.0100), (0.0112, 0.0110)], 8, 'alu_anodise', viser(c, c + AXP), vif=50, bande=True); M.boite((0.026, 0.018, 0.034), repere(c + V(0.003, 0.002, -0.025), AXP, (0, 1, 0)), 'alu_anodise', effile=(0.86, 0.80))
    b = po(-0.012) + V(0, -0.004, -0.050); M.tube(lisse([a, a + V(0.026, 0.0, -0.022), po(-0.085) + V(0, -0.003, -0.060), b], 4), [0.0064, 0.0062, 0.0058, 0.0060, 0.0050], 6, 'alu_mat', bouts='', haut=(0, 0, 1)); M.tour([(0.0035, -0.0055), (0.0066, -0.0020), (0.0066, 0.0025), (0, 0.0072)], 6, 'alu_mat', viser(b, b + V(1, 0.0, 0.35)), vif=80, bande=True); E.paire(M, g, loin=0)
    M = Maille('maitre_cylindre', 1.6); m = repere(c + V(0.004, 0.012, -0.036), AXP, (0, 0, -1)); M.boite((0.052, 0.020, 0.024), m @ T(-0.004, 0, -0.006), 'alu_anodise', effile=(0.92, 0.88)); M.extrude(trace([(-0.022, -0.017, 0.008), (0.024, -0.017, 0.008), (0.024, 0.016, 0.008), (-0.022, 0.016, 0.008)], 1), 0.036, m, 'noir_lisse', ch=0.0030, effile=(0.97, 0.95), vif=50); M.vis([app(m, (q, 0, 0.036)) for q in (-0.013, 0.015)], None, 0.0030, 'croix')
    M.tube(lisse([c + V(-0.026, 0.012, -0.040), c + V(-0.060, 0.012, -0.062), (0.110, yb + 0.030, -0.350), (0.050, yb - 0.040, -0.352), (0.030, 0.905, -0.340)], 6), 0.0042, 5, 'caoutchouc'); K = Maille('bocal_loin'); K.boite((0.046, 0.033, 0.036), m @ T(0.001, 0, 0.018), 'noir_lisse', sans='z'); E.pose(M, g, loin=A.de_loin(K, M))                        # durite de frein
    M = Maille('gachette', 1.9); c = po(-0.146); m = repere(c, AXP, (0, 1, 0)); corps = trace([(-0.024, -0.024, 0.014), (0.020, -0.026, 0.012), (0.021, 0.020, 0.011), (-0.023, 0.021, 0.015)], 2); w = viser(c - AXP * 0.014, c + AXP); M.extrude(corps, 0.028, w, 'noir', ch=0.0035, faces='Zz', effile=(0.94, 0.94), vif=50); M.vis([app(w, (x, y, 0.028)) for x, y in ((-0.014, 0.012), (0.012, -0.016))], None, 0.0026, 'croix')
    bo = MAIN + V(-0.061, -0.023, 0.039); M.tube([app(m, (0.004, -0.018, 0.010)), (app(m, (0.010, -0.022, 0.026)) + bo) / 2, bo], [0.0060, 0.0075, 0.0090], 6, 'alu_mat', bouts='f', plat=0.55, haut=AXP); M.tube(lisse([app(m, (-0.018, 0.004, -0.020)), app(m, (-0.070, 0.006, -0.066)), (0.120, yb + 0.050, -0.340), (0.040, yb - 0.030, -0.345), (0.022, 0.905, -0.335)], 6), 0.0036, 4, 'caoutchouc'); E.pose(M, g, loin=0)
    M = Maille('commodo', 1.7); c = po(-0.146) * V(-1, 1, 1); ax = AXP * V(-1, 1, 1); w = viser(c - ax * 0.014, c + ax); corps = trace([(-0.022, -0.024, 0.012), (0.022, -0.024, 0.014), (0.022, 0.021, 0.014), (-0.022, 0.021, 0.010)], 1); M.extrude(corps, 0.030, w, 'noir', ch=0.0030, faces='Zz', effile=(0.95, 0.95), vif=50); m = repere(c, -ax, (0, 1, 0))
    for u, v, l, h, k in ((-0.006, 0.010, 0.013, 0.010, 'rouge_mat'), (0.008, 0.010, 0.011, 0.010, 'noir_lisse'), (0.0, -0.008, 0.022, 0.009, 'noir_lisse')): M.boite((l, h, 0.008), m @ T(u, v, 0.0245), k, sans='z', effile=(0.85, 0.8))
    c = po(-0.166) * V(-1, 1, 1); M.tube(lisse([c + V(0.004, 0.002, -0.040), c + V(0.060, 0.010, -0.066), (-0.110, yb + 0.036, -0.345), (-0.048, yb - 0.030, -0.348), (-0.028, 0.905, -0.335)], 6), 0.0040, 5, 'caoutchouc'); E.pose(M, g, loin=0)
    # colonne : bride à deux pontets, tube, renvoi de direction
    M = Maille('colonne', 0.8); M.tube([COL - DIR * 0.694, COL - DIR * 0.055], 0.0125, 7, 'acier_noir'); M.extrude(rectangle(0.092, 0.050, 0.008, 1), 0.020, viser(COL - DIR * 0.058, COL + DIR, (0, 0, -1)), 'alu_mat', ch=0.002)
    for sx in (-1, 1): m = viser(V(sx * 0.031, yb, ce[2]), V(sx * 0.031, yb, ce[2]) + DIR, (0, 0, -1)); M.boite((0.024, 0.042, 0.038), m, 'alu_mat', ch=0.004); M.vis([app(m, (0, q, 0.019)) for q in (-0.014, 0.014)], DIR, 0.0040, 'btr'); M.rainure(app(m, np.array([(sx * 0.0121, -0.021, 0.0), (sx * 0.0121, 0.021, 0.0)])), 0.0018, 0.0014, 0.8)
    b = COL - DIR * 0.6500; M.extrude(trace([(-0.043, -0.086, 0.013), (0.043, -0.086, 0.013), (0.020, 0.020, 0.010), (-0.020, 0.020, 0.010)], 1), 0.010, viser(b, COL, (0, 0, -1)), 'acier_noir', faces='Zz'); K = Maille('colonne_loin'); K.tube([COL - DIR * 0.330, COL - DIR * 0.050], 0.0190, 4, 'acier_noir'); K.boite((0.092, 0.046, 0.072), viser(COL - DIR * 0.058, COL + DIR, (0, 0, -1)) @ T(0, 0, 0.026), 'alu_mat', sans='z'); E.pose(M, g, loin=A.de_loin(K, M))
    # afficheur, devant la mousse
    n = A._n(V(0, 0.80, 0.60)); c = V(0, yb + 0.034, ce[2] - 0.062); m = repere(c, (1, 0, 0), np.cross(n, (1, 0, 0))); M = Maille('tableau', 2.0); M.extrude(trace([(-0.052, -0.030, 0.012), (0.052, -0.030, 0.012), (0.044, 0.034, 0.014), (-0.044, 0.034, 0.014)], 2), 0.024, m @ T(0, 0, -0.024), 'noir', ch=0.004); M.extrude(trace([(-0.043, -0.0225, 0.004), (0.043, -0.0225, 0.004), (0.0365, 0.0265, 0.006), (-0.0365, 0.0265, 0.006)], 1), 0.0010, m, 'noir_lisse', dessus='ecran'); ecran(M, m @ T(0, 0, 0.0010)); a, b = COL - DIR * 0.050 + V(0, 0, 0.004), app(m, (0, 0.008, -0.0225)); M.boite((0.036, 0.0040, float(np.linalg.norm(b - a))), viser(a, b, (0, 1, 0)) @ T(0, 0, float(np.linalg.norm(b - a)) / 2), 'acier_noir', sans='zZ'); K = Maille('tableau_loin'); K.boite((0.098, 0.064, 0.024), m @ T(0, 0.002, -0.012), 'noir'); E.pose(M, g, loin=A.de_loin(K, M))


def ecran(M, m):
    """afficheur de course : compte-tours en arc, rapport engagé, vitesse"""
    import cv2
    im = np.zeros((240, 380, 4), np.uint8); im[..., 3] = 255; im[..., :3] = (9, 14, 17)
    def met(t, x, y, h, c, g=1.0): q = A.ecrire(t, h, g, 0.0, c); a = q[..., 3:] / 255.0; r = im[y:y + q.shape[0], x:x + q.shape[1], :3]; r[:] = r * (1 - a) + np.array(c) * a
    for k in range(24): c = (206, 226, 232) if k < 4 else (54, 70, 76) if k < 19 else (118, 38, 30); x = 22 + k * 14; cv2.rectangle(im, (x, 24 + int(12 * (1 - k / 23))), (x + 9, 54), (*c, 255), -1)
    met('N', 28, 84, 92, (96, 214, 130)); met('0', 160, 84, 92, (226, 240, 244), 0.9); met('KM/H', 240, 146, 26, (150, 172, 180), 0.9); met('0041.7', 240, 194, 24, (150, 172, 180), 0.9)
    M.autocollant(m @ T(0, 0.0015, 0), 0.076, 0.076 * 240 / 380, im, epais=0.004, relief=0.0, rug=0.36); c = app(m, (0, 0.0015, 0)); E.meta['ecran'] = {'piece': 'guidon', 'centre': A._l(c), 'droite': A._l(m[:3, 0] * 0.036), 'haut': A._l(m[:3, 1] * 0.0225)}


def reperes():
    E.repere('mainD', F['mains'], True); E.repere('piedD', F['pieds'], True); E.repere('assise', F['assise']); E.repere('porteBagagesAr', (0, 0.846, 0.590)); E.repere('oeil', (0, 1.56, 0.08)); E.repere('phareD', (0.115, 0.715, -0.880), True); E.repere('feuD', (0.050, 0.778, 0.866), True); E.repere('echappement', tuple(SIL[1] + (SIL[1] - SIL[0]) * 0.08))


roues(); trains(); bras_arriere(); cadre(); moteur(); echappement(); ailes(); selle(); reservoir(); ouies(); tete(); pare_chocs(); protections(); dessous_selle(); queue(); poste(); reperes()

for M in E.moules():                                                                             # la mécanique se voit partout à travers le cadre : l’ombre cuite n’y descend pas au noir
    M.ao_min = max(M.ao_min, dict(berceau=0.24, traverses=0.24, platines=0.24, sabot=0.22, carter=0.22, cylindre=0.22, annexes=0.22, radiateur=0.20, durites=0.22, echappement=0.24, boite_air=0.18, conduit=0.18, bras=0.26, chaine=0.26, colonne=0.24).get(M.nom, 0.0))

if __name__ == '__main__':
    A.etapes(E)
