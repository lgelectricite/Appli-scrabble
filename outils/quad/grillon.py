"""
Crampons — le « Grillon 300 », petit quad facile à deux roues motrices : dessin original, cotes du § 5.2 de docs/JEU-QUAD.md.

    python grillon.py geo | esq … | tout | moteur … | photo … | planche          (voir l’en-tête d’atelier.py)

Rond et compact : un seul gros phare sous une casquette, deux ailes enveloppantes, moteur à ailettes à découvert, pont arrière rigide à arbre, jantes d’acier embouties.
Le côté droit est modelé, le gauche est son reflet ; diffèrent le variateur et l’arbre (à gauche), le lanceur, l’échappement et le frein arrière (à droite), les commandes.
LIVRAISON=<dossier> : écrit le paquet ailleurs que dans data/quad/vehicules, pour un essai.
"""
import math, os, sys
import numpy as np
import atelier as A
from atelier import Maille, Nappe, Galbe, T, R, Ech, MIROIR, app, viser, repere, lisse, coude, trace, rectangle, cercle, VERS_X, rad

A.SORTIE = os.environ.get('LIVRAISON') or A.SORTIE
F = A.FICHES['grillon']
E = A.Engin('grillon', dict(F, budget=F['budget'][:3] + (85,) + F['budget'][4:]))      # carte de couleur : 85 Ko au lieu des 150 permis ; l’œil n’y perd rien (0,93 niveau d’écart au lieu de 0,76) et la base du jeu tient sous ses 9 Mo
E.teinte = tuple(float(q) for q in A.lin(np.array((47, 127, 147)) / 255.0))      # « bleu rivière », la couleur d’office du menu
ZAV, ZAR = F['ess']; YA = F['axe'][0]
V = lambda *a: np.array(a, float)
TOUR = np.linspace(0, 2 * np.pi, 25)[:-1]

A.matiere('livree', (200, 200, 200), 0.41, livree=0.93, alea=0.040, var=0.13, sale=0.62, usure=((176, 176, 176), 0.45))      # plastique teinté dans la masse : la teinte n’en fait que 93 %, le reste est le gris d’un plastique qui a vécu
A.matiere('ivoire', (178, 170, 151), 0.43, alea=0.055, var=0.11, sale=0.75, usure=((112, 102, 90), 0.55))        # tôle laquée : jantes, ressorts
A.matiere('fonte_noire', (52, 52, 53), 0.58, 0.35, alea=0.08, var=0.10, sale=0.55, usure=((128, 126, 122), 0.40), grain='fonte')      # carters peints
A.matiere('fonte_alu', (126, 124, 119), 0.54, 0.75, alea=0.10, var=0.10, sale=0.55, usure=((160, 158, 154), 0.35), grain='fonte')          # alu coulé, brut de sable
A.matiere('alu_satine', (112, 112, 111), 0.50, 0.9, alea=0.05, var=0.10, sale=0.30, usure=((158, 158, 156), 0.4))        # brides et pattes d’aluminium
A.matiere('bande', (186, 179, 160), 0.38, alea=0.03, var=0.07, sale=0.40, usure=((150, 142, 126), 0.25))          # film adhésif ivoire
A.matiere('gomme', (55, 54, 53), 0.88, alea=0.13, var=0.08, sale=0.95, usure=((74, 73, 71), 0.60), grain='gomme')      # pneus qui roulent dans la poussière
A.matiere('feu_cata', (112, 13, 11), 0.20, alea=0.0, var=0.0, sale=0.1)
A.matiere('pot', (33, 32, 31), 0.62, 0.25, alea=0.12, var=0.12, sale=0.45, usure=((96, 88, 80), 0.35))            # peinture mate qui tient la chaleur


# ===================================================================== petits outils
def conge(a, r, b, d):
    """une arête r d’un filet (rang de points) devient deux rangs, à la distance d de part et d’autre : un congé, sans pli vif"""
    a, r, b = (np.asarray(q, float) for q in (a, r, b)); m = lambda q: np.minimum(d, 0.45 * np.linalg.norm(q - r, axis=1))[:, None]
    return r + A._nn(a - r) * m(a), r + A._nn(b - r) * m(b)


def sur(N, x, z, r0=0.0, r1=None):
    """point et normale d’une nappe à l’aplomb de (x, z), normale vers le haut : pour y poser un pied, une vis"""
    qr, qk = np.linspace(r0, N.nr - 1 if r1 is None else r1, 61), np.linspace(0, N.nk - 1, 121); P = N.points(qr, qk); d = np.hypot(P[..., 0] - x, P[..., 2] - z)
    i, k = np.unravel_index(d.argmin(), d.shape); p, n = N.en(qr[i], qk[k]); return V(x, p[1], z), n if n[1] > 0 else -n


def rond(m, r, z=0.0, t=TOUR, ry=None):
    """points d’un cercle de rayon r, à la hauteur z du repère m"""
    return [app(m, (r * math.cos(a), (ry or r) * math.sin(a), z)) for a in t]


def soudure(M, p, n, r, larg=0.0065):
    """cordon autour du pied d’un tube de rayon r, posé en p sur une surface de normale n"""
    M.cordon(rond(viser(p, p + np.asarray(n, float)), r, 0.001, np.linspace(0, 2 * np.pi, 13)[:-1]), larg)


def patte(M, p, n, dx, l=0.040, h=0.025, e=0.004, vis=2, mat='acier_noir'):
    """platine de tôle vissée sur une surface : centre p, normale n, long côté vers dx"""
    n = A._n(np.asarray(n, float)); m = repere(p + n * 0.0006, dx - n * (n @ dx), np.cross(n, dx))
    M.extrude(trace([(-l / 2, -h / 2, h * 0.3), (l / 2, -h / 2, h * 0.3), (l / 2, h / 2, h * 0.3), (-l / 2, h / 2, h * 0.3)], 1), e, m, mat, vif=70)
    if vis: M.vis([app(m, (q * l * 0.34, 0, e)) for q in ((-1, 1) if vis > 1 else (0,))], n, 0.0052, 'six')
    return m


def demi(M):
    """retire les faces à gauche de l’axe, puis ajoute le reflet"""
    Vv = np.array(M.v); g = [k for k, f in enumerate(M.f) if Vv[list(f), 0].max() > 1e-5]
    for q in ('f', 'uv', 'nn', 'c', 'us', 'src'): setattr(M, q, [getattr(M, q)[k] for k in g])
    neuf = {k: i for i, k in enumerate(g)}; M.src = [None if q is None else (neuf[q[0]], q[1]) for q in M.src]
    for i, p in enumerate(M.v):
        if p[0] < 0: M.v[i] = (0.0, p[1], p[2])
    M.symetrie(); return M


# ===================================================================== trains
DIR = A._n(V(0, 0.665, 0.216)); COL = V(0, 0.962, -0.2465)       # axe de la colonne de direction, et son sommet
BRAS = dict(b=((0.085, 0.258), (0.343, 0.192)), h=((0.118, 0.392), (0.322, 0.352)), kp=0.3335)
HT, BT = 0.045, 0.082                                            # de chaque attache de l’amortisseur à la portée du ressort
TETE_AV, PIED_AV = V(0.150, 0.5904, ZAV + 0.004), V(0.236, 0.262, ZAV - 0.016)
PIVOT, ESSIEU = V(0, 0.318, 0.165), V(0, YA, ZAR)                # articulation du pont arrière, et son axe
TETE_AR, PIED_AR = V(0, 0.6548, 0.285), V(0, 0.335, 0.400)
LJ = (0.135, 0.190); DISQUE = -0.033                             # largeur des jantes ; plan du disque avant, depuis le milieu de la roue
CRAMPONS = [('barre', [(-0.17, 0.02, 0.27), (0.13, 0.10, 0.36), (0.40, 0.02, 0.25)]), ('bloc', [(0.50, 0.38), (0.52, 0.12), (0.80, 0.20), (0.79, 0.47)]), ('epaule', 0.60, (0.68, 0.95), (0.70, 0.98))]


def jante_acier(d, l, face, trous=8, n=24, nom='jante'):
    """Jante d’acier emboutie, laquée : lèvre roulée, fût, voile bombé d’une nervure annulaire et percé de lumières à bord tombé, quatre écrous, cache de moyeu.
    d : diamètre au siège du pneu ; l : largeur ; face : x du sommet de la nervure. Repère local de la roue. Cinq cent soixante triangles environ."""
    from scipy.interpolate import PchipInterpolator
    r, b = d / 2, l / 2; M = Maille(nom, 1.25); qe = r - 0.0195
    M.tour([(r + 0.0150, b + 0.0008), (r + 0.0085, b + 0.0085), (r - 0.0040, b + 0.0035)], n, 'ivoire', VERS_X, vif=80, rep=2, bande=True)                       # lèvre roulée
    M.tour([(r - 0.0040, b + 0.0035), (qe + 0.0004, face - 0.0125), (r + 0.0115, -b - 0.0070)], n, 'ivoire', VERS_X, vif=50, rep=4, bande=True)                   # fût
    h_ = PchipInterpolator([0, 0.040, 0.0585, 0.0680, 0.0790, 0.0950, qe], [face - 0.0125, face - 0.0125, face - 0.0115, face - 0.0040, face, face - 0.0045, face - 0.0135])
    G = Galbe('xy', lambda x, y: h_(np.minimum(np.hypot(x, y), qe))); th = math.pi / trous; pol = lambda q, a: (q * math.cos(a), q * math.sin(a))
    F_ = trace([(*pol(0.0785, -th * 0.52), 0.0070), (*pol(0.0985, -th * 0.60), 0.0085), (*pol(0.0985, th * 0.60), 0.0085), (*pol(0.0785, th * 0.52), 0.0070)], 1)
    k = n // trous; ex = [pol(qe, a) for a in np.linspace(-th, th, k + 1)] + [pol(0.076, th)] + [pol(0.026, a) for a in (th, -th)] + [pol(0.076, -th)]
    B = Maille(); B.decoupe(G, np.array(ex), 'ivoire', trous=[F_], pas=0, r=0.0, prof=0.0075, nus=lambda c: np.full(len(c), np.hypot(c[:, 0], c[:, 1]).max() > 0.105)); B.nervure(G.p(F_ * 1.0), 0.0052, 0.0012, True, 0.2)
    M.repete(B, [VERS_X @ R((0, 0, 1), 360 / trous * i) for i in range(trous)])
    m0 = VERS_X @ T(0, 0, face); M.rainure(rond(m0, qe - 0.0030, -0.0125), 0.0050, 0.0014, 0.55, True); M.cordon(rond(m0, qe - 0.0008, -0.0130), 0.0050)          # voile soudé dans le fût
    M.tour([(0.0275, -0.0128), (0.0265, 0.0020), (0.0205, 0.0062), (0, 0.0072)], 10, 'noir_lisse', m0, vif=50); M.rainure(rond(m0, 0.0165, 0.0066), 0.0024, 0.0010, 0.5, True)      # cache de moyeu
    e = Maille(); e.tour([(0.0098, 0), (0.0098, 0.0125), (0, 0.0145)], 6, 'zingue', None, vif=15); M.repete(e, [VERS_X @ R((0, 0, 1), 90 * i + 22.5) @ T(0.0475, 0, face - 0.0122) for i in range(4)])
    for i in range(4): a = rad(90 * i + 22.5); M.details.append(dict(genre='motif', m=VERS_X @ T(0.0475 * math.cos(a), 0.0475 * math.sin(a), face - 0.0122), larg=0.032, haut=0.032, epais=0.004, f=lambda x, y: dict(h=-0.0012 * (np.hypot(x, y) < 0.0138), col=(70, 66, 60), op=A.marche(0.0150, 0.0128, np.hypot(x, y)) * 0.75, occ=np.where(np.hypot(x, y) < 0.0145, 0.62, 1.0))))
    M.vis(app(VERS_X, np.array((0.104 * math.cos(th * 1.0), 0.104 * math.sin(th * 1.0), face - 0.0095))), None, 0.0040, 'agrafe')
    def vecu(Z):
        q = np.hypot(Z.P[:, 1], Z.P[:, 2]); n_ = A.fbm(Z.P, 18.0, 4, 13); k = A.marche(r + 0.0108, r + 0.0118, q) * (Z.P[:, 0] > b - 0.004); Z.col += (0.036 - Z.col) * k[:, None]; Z.rug += (0.85 - Z.rug) * k            # le talon du pneu mord sur la lèvre : un bord bien rond
        Z.sale += 0.85 * A.marche(b - 0.004, face - 0.004, Z.P[:, 0]) * A.marche(qe - 0.006, qe, q) * (0.35 + 1.1 * n_) + 0.55 * A.marche(qe - 0.022, qe - 0.004, q) * n_ + 0.45 * A.marche(0.52, 0.72, A.fbm(Z.P, 45.0, 3, 19)) + 0.40 * A.marche(b, face + 0.010, Z.P[:, 0]) * A.marche(0.35, 0.65, n_)      # la terre tient au fond du fût, contre le voile
        a_ = np.arctan2(Z.P[:, 2], Z.P[:, 1]); e_ = A.marche(0.735, 0.775, A.bruit(Z.P, 130.0, 47) * 0.6 + A.bruit(Z.P, 43.0, 53) * 0.4) * A.marche(r - 0.012, r + 0.004, q) * (Z.P[:, 0] > b - 0.012); Z.col += ((0.060, 0.040, 0.030) - Z.col) * (0.85 * e_)[:, None]; Z.rug += (0.80 - Z.rug) * e_; Z.h -= 0.0003 * e_          # éclats de laque, où la tôle rouille
        co = A.marche(0.60, 0.80, A.fbm(np.column_stack([a_ * 6.0, q * 5.0, 0 * q]), 1.6, 3, 59)) * A.marche(0.050, 0.070, q) * A.marche(qe + 0.002, qe - 0.004, q); Z.col *= (1 - 0.16 * co)[:, None]; Z.sale += 0.30 * co      # coulures en étoile
    M.peinture = vecu; return M


def jante_acier_loin(J, d, l, face, trous=8, n=12):
    """la même, de loin : lèvre claire, fond de fût sombre, voile clair percé de lumières (des plaques noires posées dessus)"""
    M = Maille(J.nom + '_loin'); r, b = d / 2, l / 2; c0, c1 = A._emprunt(M, J, 0), A._emprunt(M, J, 2); cn = A._emprunt(M, J, next(i for i, q in enumerate(J.cartes) if q['mat'] == 'noir_lisse')); uv = [(0, 0), (1e-3, 0), (1e-3, 1e-3), (0, 1e-3)]
    P = lambda q, a, x: M.som((x, q * math.cos(a), q * math.sin(a))); w = np.arange(n) / n * 2 * np.pi; e, i, c = [P(r + 0.011, a, b + 0.004) for a in w], [P(r - 0.018, a, face - 0.012) for a in w], M.som((face - 0.004, 0, 0)); no = [A._n((0.8, -0.6 * math.cos(a), -0.6 * math.sin(a))) for a in w]
    for j in range(n): k = (j + 1) % n; M.face((e[j], e[k], i[k], i[j]), c0, uv, [no[j], no[k], no[k], no[j]]); M.face((c, i[j], i[k]), c1, uv[:3], [(1, 0, 0)] * 3)
    q = [P(r, a, -b) for a in w[::2]]
    for j in range(1, len(q) - 1): M.face((q[0], q[j + 1], q[j]), cn, uv[:3], [(-1, 0, 0)] * 3)
    for j in range(trous): a = 2 * math.pi * j / trous; f = [P(q_, a + s * 0.20, face + 0.0015) for q_, s in ((0.078, -0.9), (0.100, -1), (0.100, 1), (0.078, 0.9))]; M.face(f, cn, uv, [(1, 0, 0)] * 4)
    return M


def roues():
    for e, i in (('av', 0), ('ar', 1)):
        l, r, lj = F['l'][i], F['r'][i], LJ[i]; c = V(F['vx'][i], YA, F['ess'][i]); fj = 0.026 if i == 0 else 0.040
        E.paire_piece('moyeu_%s*' % e, pivot=(BRAS['kp'], YA, ZAV) if i == 0 else c, axe=V(BRAS['h'][1][0] - BRAS['b'][1][0], BRAS['h'][1][1] - BRAS['b'][1][1], 0) if i == 0 else (0, 1, 0))
        E.paire_piece('roue_%s*' % e, 'moyeu_%s*' % e, pivot=c, axe=(1, 0, 0))
        P = A.pneu(r, l, F['jante'], lj, pas=10, creux=0.0165, sculpture=CRAMPONS, texte=('CRAMPON', '22-10  4 PLIS'), nom='pneu_' + e, descente=0.034); J = jante_acier(F['jante'], lj, fj, nom='jante_' + e)
        if i == 0: roues.P, roues.J = P, J
        else: P.calque(roues.P); J.calque(roues.J)
        E.paire_pneu(P, 'roue_%s*' % e, T(*c), A.pneu_loin(roues.P, r, l, F['jante'], 0.0165, 10)); E.paire(J, 'roue_%s*' % e, T(*c), jante_acier_loin(roues.J, F['jante'], lj, fj))
        M = Maille('moyeu_' + e, 0.8)                             # ce qui tourne derrière le voile : disque et cloche devant, bout d’arbre cannelé derrière
        if i == 0: A.disque(M, DISQUE, 0.075, ri=0.040, n=12); M.tour([(0.044, DISQUE - 0.002), (0.044, fj - 0.018), (0.056, fj - 0.0145)], 8, 'fonte_noire', VERS_X, vif=30, bande=True)
        else: M.tour([(0.0155, -0.150), (0.0155, -0.060), (0.0300, -0.050), (0.0340, fj - 0.030), (0.0560, fj - 0.0150)], 8, 'fonte_noire', VERS_X, vif=35, bande=True)
        E.paire(M, 'roue_%s*' % e, T(*c), 0)


def combine(nom, haut, bas, porteur, axe, haut_vers, paire=True):
    """combiné ressort-amortisseur entre l’attache haute (caisse) et l’attache basse (portée par « porteur ») ; le même moule sert aux trois"""
    L = float(np.linalg.norm(bas - haut)); et = '*' if paire else ''
    if not hasattr(combine, 'M'): combine.L = L; combine.M = A.amortisseur(L, rr=0.0265, fil=0.0092, tours=5.8, corps=0.0172, haut=HT, bas=BT, reserve=False, mats=('acier_noir', 'alu', 'ivoire', 'chrome'), n=8, zc=0.53, pans=8)
    if abs(L - combine.L) > 0.0015: raise ValueError('amortisseurs de longueurs différentes : %.4f et %.4f' % (combine.L, L))
    H, B, S, h = combine.M; m = viser(haut, bas, haut_vers); u = A._n(bas - haut); a0, a1 = haut + u * HT, haut + u * (HT + h); po, pi = (E.paire, E.paire_piece) if paire else (E.pose, E.piece)
    pi('amortoHaut_%s%s' % (nom, et), pivot=haut, axe=axe, bout=bas, sur=porteur); pi('amortoBas_%s%s' % (nom, et), porteur, pivot=bas, axe=axe, bout=haut, sur='caisse'); pi('ressort_%s%s' % (nom, et), 'amortoHaut_%s%s' % (nom, et), pivot=a0, axe=axe, bout=a1, sur='amortoBas_%s%s' % (nom, et), etire=True)
    K = Maille('amorto_loin'); K.tube([(0, 0, 0.010), (0, 0, L * 0.53)], 0.0175, 3, 'alu'); po(H, 'amortoHaut_%s%s' % (nom, et), m, A.de_loin(K, H)); po(B, 'amortoBas_%s%s' % (nom, et), m, 0)
    K = Maille('ressort_loin'); [K.tube([(0, 0, h * q - 0.008), (0, 0, h * q + 0.008)], 0.029, 3, 'ivoire') for q in (0.17, 0.50, 0.83)]; po(S, 'ressort_%s%s' % (nom, et), m @ T(0, 0, HT), A.de_loin(K, S))


def train_avant():
    q = BRAS; z = ZAV; ro, rh = V(*q['b'][1], z), V(*q['h'][1], z); zb, zh = (z - 0.102, z + 0.098), (z - 0.142, z + 0.086)
    E.paire_piece('triBas_av*', pivot=(*q['b'][0], z), axe=(0, 0, 1), bout=ro, sur='moyeu_av*'); E.paire_piece('triHaut_av*', pivot=(*q['h'][0], z), axe=(0, 0, 1), bout=rh, sur='moyeu_av*')
    E.paire(A.triangle((*q['b'][0], zb[0]), (*q['b'][0], zb[1]), ro, 0.0118, 0.022, n=6, palier=0.040, patte=PIED_AV, nom='triBas', larg=0.0185), 'triBas_av*')
    E.paire(A.triangle((*q['h'][0], zh[0]), (*q['h'][0], zh[1]), rh, 0.0098, 0.005, n=5, palier=0.034, nom='triHaut'), 'triHaut_av*')
    M = Maille('durite_av', 0.8); M.tube(lisse([V(0.100, 0.440, z + 0.050), V(0.165, 0.414, z + 0.052), rh + V(-0.070, 0.020, 0.030), rh + V(-0.012, -0.010, 0.046)], 6), 0.0042, 4, 'caoutchouc'); E.paire(M, 'triHaut_av*', loin=0)
    combine('av', TETE_AV, PIED_AV, 'triBas_av*', (0, 0, 1), (0, 0, 1))
    # porte-moyeu, étrier, bras de direction
    c = V(F['vx'][0], YA, z); k = q['kp']; xd = c[0] + DISQUE; b = V(0.318, 0.284, z + 0.100); M = Maille('fusee', 0.8)
    M.tour([(0.024, -0.026), (0.033, -0.020), (0.033, 0.008), (0.025, 0.013), (0.025, xd - k - 0.004)], 9, 'alu', T(k, YA, z) @ VERS_X, vif=35)
    for p in (ro, rh): M.boite((0.030, 0.026, abs(p[1] - YA) + 0.004), viser(V(k + 0.002, YA, z), p + V(0.004, 0, 0), (0, 0, 1)) @ T(0, 0, abs(p[1] - YA) / 2 + 0.004), 'alu', effile=(0.72, 0.8), sans='z')
    m = T(xd, YA, z) @ R((1, 0, 0), 38) @ T(0, 0.066, 0); M.boite((0.040, 0.036, 0.062), m, 'acier_noir', effile=(0.9, 0.9), ch=0.006); M.boite((0.022, 0.026, 0.044), m @ T(-0.027, -0.002, 0), 'alu', effile=(0.85, 0.85)); M.vis([app(m, (0.004, 0.0185, q_)) for q_ in (-0.018, 0.018)], None, 0.0048, 'six')
    M.tube([V(k - 0.002, YA - 0.004, z + 0.022), V(0.322, 0.270, z + 0.066), b - V(0, 0.016, 0)], [0.0115, 0.0090, 0.0080], 6, 'alu', plat=0.7); E.paire(M, 'moyeu_av*')
    # direction
    E.piece('guidon', pivot=COL, axe=DIR); a = V(0.030, 0.340, -0.356); E.paire_piece('biellette_av*', 'guidon', pivot=a, axe=(0, 1, 0), bout=b, sur='moyeu_av*', etire=True); E.paire(A.biellette(a, b, 0.0070), 'biellette_av*'); E.meta['cinematique'] = {'av': A.cinematique(E, 'av')}


def pont_arriere():
    """pont rigide : l’arbre de transmission dans le bras gauche, son renvoi d’angle, le tube d’essieu, un tambour à ailettes à droite, un seul combiné au milieu"""
    p, o = PIVOT, ESSIEU; M = Maille('pont', 0.85); xg = -0.072; y = lambda z: p[1] + (o[1] - p[1]) * (z - p[2]) / (o[2] - p[2])
    M.tour([(0.0130, -0.105), (0.0215, -0.104), (0.0215, 0.104), (0.0130, 0.105)], 8, 'acier_noir', T(*p) @ VERS_X, vif=40, mats=['caoutchouc', 'acier_noir', 'caoutchouc'])                                        # tube d’articulation
    a, b = V(xg, p[1], p[2] + 0.018), V(xg, o[1] + 0.003, o[2] - 0.030); m = viser(a, b); L = float(np.linalg.norm(b - a))
    M.tour([(0.0330, 0.000), (0.0250, 0.014), (0.0320, 0.026), (0.0255, 0.038), (0.0290, 0.050)], 7, 'caoutchouc', m, vif=80, bande=True)                                                                          # soufflet du cardan
    M.tour([(0.0270, 0.050), (0.0258, 0.062), (0.0258, L - 0.080), (0.0330, L - 0.054), (0.0400, L - 0.022)], 9, 'fonte_noire', m, vif=35, bande=True); soudure(M, app(m, (0, 0, L - 0.079)), V(0, 0, -1), 0.0262)
    c = T(xg, o[1], o[2]) @ VERS_X; M.tour([(0.0290, -0.057), (0.0320, -0.034), (0.0490, -0.026), (0.0555, -0.015), (0.0555, 0.006), (0.0598, 0.007), (0.0598, 0.015), (0.0520, 0.019), (0.0300, 0.036), (0.0230, 0.050)], 12, 'fonte_alu', c, vif=32, bande=True)      # renvoi d’angle : carter nervuré, bride boulonnée
    for t in range(0, 360, 45):
        w, s = math.cos(rad(t)), math.sin(rad(t)); M.nervure([app(c, (r_ * w, r_ * s, x)) for r_, x in ((0.0555, -0.012), (0.049, -0.026), (0.032, -0.0345))], 0.0060, 0.0030); M.vis(app(c, (0.0555 * w, 0.0555 * s, 0.0165)), None, 0.0044, 'six')
    M.rainure(rond(c, 0.0598, 0.011), 0.0020, 0.0012, 0.7, True); M.vis(app(c, (0, -0.0535, -0.004)), None, 0.0070, 'btr')
    for x0, mm in ((xg + 0.046, c @ T(0, 0, -xg)), (-xg + 0.056, T(0, o[1], o[2]) @ R((0, 1, 0), -90))): M.tour([(0.0220, x0), (0.0220, 0.220), (0.0310, 0.225), (0.0310, 0.251), (0.0170, 0.256)], 8, 'acier_noir', mm, vif=35, bande=True)      # trompettes et paliers
    # bras droit, traverse et chape du combiné
    d = lisse([V(0.076, p[1], p[2] + 0.012), V(0.082, y(0.30) + 0.012, 0.300), V(0.096, y(0.42) + 0.010, 0.420), V(0.100, o[1] + 0.006, o[2] - 0.014)], 4); M.tube(d, 0.0165, 7); soudure(M, d[0], d[1] - d[0], 0.0170); soudure(M, d[-1], d[-2] - d[-1], 0.0170)
    zt = PIED_AR[2] - 0.004; M.tube([V(xg + 0.020, y(zt) + 0.001, zt), V(0.092, y(zt) + 0.010, zt)], 0.0135, 6)
    for sg in (-1, 1): M.extrude(trace([(-0.030, -0.052), (0.026, -0.052), (0.015, 0.010, 0.012), (-0.015, 0.010, 0.012)], 1), 0.0042, repere(PIED_AR + V(sg * 0.0200 - 0.0021, 0, 0), (0, 0, -1), (0, 1, 0)), 'acier_noir', faces='Zz')
    M.tour([(0, -0.030), (0.0092, -0.029), (0.0092, 0.029), (0, 0.030)], 6, 'zingue', T(*PIED_AR) @ VERS_X, vif=30)
    # frein : tambour étanche à ailettes, levier, câble
    t = T(0, o[1], o[2]) @ VERS_X; M.tour([(0.0300, 0.118), (0.0500, 0.121), (0.0560, 0.131), (0.0560, 0.157), (0.0430, 0.168), (0.0240, 0.170)], 12, 'fonte_noire', t, vif=30, bande=True); [M.rainure(rond(t, 0.0562, x), 0.0038, 0.0034, 0.75, True) for x in (0.1365, 0.1440, 0.1515)]
    q = V(0.116, o[1] + 0.036, o[2] - 0.026); M.boite((0.0060, 0.066, 0.016), T(*(q + V(-0.004, 0.026, 0))) @ R((1, 0, 0), -14), 'zingue'); M.tour([(0.0105, -0.008), (0.0105, 0.004), (0, 0.005)], 6, 'zingue', T(*q) @ R((0, 1, 0), -90), vif=30)
    M.tube(lisse([q + V(-0.004, 0.054, -0.016), V(0.108, 0.360, 0.440), V(0.092, 0.375, 0.300), V(0.080, 0.390, 0.215)], 5), 0.0036, 4, 'caoutchouc')
    K = Maille('pont_loin'); K.tour([(0.022, -0.250), (0.0575, -0.085), (0.0575, -0.055), (0.022, 0.030), (0.022, 0.250)], 6, 'acier_noir', t, vif=40); K.tour([(0.055, 0.120), (0.055, 0.162), (0.022, 0.170)], 6, 'fonte_noire', t, vif=40); K.tube([a, b], 0.028, 4, 'fonte_noire'); K.tube([d[0], d[-1]], 0.0165, 3, 'acier_noir')
    E.pose(M, 'brasAr', loin=A.de_loin(K, M))


# le pont suit ses roues : comme tout bras à « bout », il s’oriente de son pivot vers l’essieu, porté par le moyeu droit (les deux montent ensemble) ; il s’allonge de 3 % au plus, pendu.
# Les moyeux arrière tiennent donc à la caisse, pas à lui : l’un porterait l’autre, et le jeu le poserait avec une image de retard
E.piece('brasAr', pivot=PIVOT, axe=(1, 0, 0), bout=ESSIEU, sur='moyeu_arD', etire=True)


# ===================================================================== carrosserie : le filet de chaque coque, rang par rang (du bord vers l’axe), de l’avant vers l’arrière
G_ = lambda *l: [np.array(r, float) for r in l]
PH, RPH = V(0, 0.6500, -0.806), 0.0865                          # le phare : centre de la glace, rayon
CAPOT = G_([(0.0985, 0.6140, -0.801), (0.1560, 0.6560, -0.758), (0.2010, 0.7060, -0.655), (0.2170, 0.7370, -0.545), (0.2110, 0.7580, -0.435), (0.1880, 0.7700, -0.345)],
           [(0.1065, 0.6600, -0.823), (0.1440, 0.7060, -0.772), (0.1830, 0.7450, -0.662), (0.1970, 0.7720, -0.546), (0.1900, 0.7920, -0.432), (0.1700, 0.8070, -0.338)],
           [(0.0905, 0.7120, -0.852), (0.1120, 0.7560, -0.788), (0.1400, 0.7880, -0.668), (0.1500, 0.8090, -0.548), (0.1450, 0.8270, -0.430), (0.1300, 0.8430, -0.334)],
           [(0.0520, 0.7440, -0.872), (0.0600, 0.7830, -0.798), (0.0760, 0.8110, -0.672), (0.0820, 0.8300, -0.550), (0.0790, 0.8470, -0.430), (0.0710, 0.8640, -0.332)],
           [(0.0000, 0.7560, -0.880), (0.0000, 0.7930, -0.802), (0.0000, 0.8200, -0.674), (0.0000, 0.8380, -0.550), (0.0000, 0.8550, -0.430), (0.0000, 0.8720, -0.331)])
AILE_AV = G_([(0.4690, 0.5930, -0.8605), (0.4880, 0.6360, -0.816), (0.4990, 0.6690, -0.715), (0.5010, 0.6800, -0.570), (0.4990, 0.6640, -0.425), (0.4910, 0.6100, -0.318), (0.4780, 0.5200, -0.262), (0.4660, 0.4250, -0.238)],
             [(0.4590, 0.6110, -0.875), (0.4850, 0.6740, -0.830), (0.4965, 0.7100, -0.719), (0.4985, 0.7200, -0.570), (0.4965, 0.7030, -0.418), (0.4885, 0.6480, -0.302), (0.4760, 0.5520, -0.243), (0.4645, 0.4400, -0.217)],
             [(0.4080, 0.6150, -0.888), (0.4280, 0.7030, -0.845), (0.4380, 0.7460, -0.718), (0.4410, 0.7560, -0.568), (0.4380, 0.7420, -0.414), (0.4320, 0.6900, -0.290), (0.4240, 0.5880, -0.223), (0.4180, 0.4540, -0.197)],
             [(0.3020, 0.6200, -0.872), (0.3180, 0.7140, -0.826), (0.3280, 0.7550, -0.705), (0.3320, 0.7680, -0.562), (0.3300, 0.7600, -0.418), (0.3250, 0.7200, -0.294), (0.3200, 0.6240, -0.221), (0.3180, 0.4700, -0.191)],
             [(0.1560, 0.6060, -0.770), (0.1760, 0.6700, -0.7225), (0.2075, 0.7110, -0.640), (0.2210, 0.7360, -0.545), (0.2150, 0.7570, -0.435), (0.1930, 0.7660, -0.340), (0.1880, 0.6800, -0.258), (0.1850, 0.5100, -0.205)])
AILE_AR = G_([(0.4660, 0.4300, 0.262), (0.4840, 0.5380, 0.302), (0.4960, 0.6280, 0.374), (0.5020, 0.6750, 0.482), (0.5030, 0.6840, 0.600), (0.4990, 0.6640, 0.712), (0.4870, 0.6240, 0.798), (0.4660, 0.6005, 0.8475)],
             [(0.4645, 0.4600, 0.245), (0.4815, 0.5760, 0.285), (0.4935, 0.6680, 0.363), (0.4995, 0.7160, 0.479), (0.5005, 0.7250, 0.602), (0.4965, 0.7060, 0.722), (0.4840, 0.6650, 0.814), (0.4600, 0.6195, 0.8600)],
             [(0.4150, 0.4900, 0.230), (0.4280, 0.6130, 0.270), (0.4380, 0.7050, 0.352), (0.4450, 0.7520, 0.474), (0.4460, 0.7600, 0.604), (0.4410, 0.7460, 0.730), (0.4300, 0.7080, 0.829), (0.4120, 0.6330, 0.877)],
             [(0.3100, 0.5080, 0.223), (0.3180, 0.6360, 0.261), (0.3250, 0.7220, 0.345), (0.3300, 0.7640, 0.470), (0.3310, 0.7700, 0.605), (0.3280, 0.7620, 0.734), (0.3210, 0.7330, 0.834), (0.3120, 0.6620, 0.881)],
             [(0.1850, 0.5250, 0.220), (0.1760, 0.6480, 0.254), (0.1720, 0.7200, 0.336), (0.1780, 0.7510, 0.465), (0.1860, 0.7580, 0.606), (0.1880, 0.7570, 0.736), (0.1880, 0.7410, 0.836), (0.1860, 0.7000, 0.880)])
PLAGE = V(0, 0.752, 0.440), V(0, 0.766, 0.520), V(0, 0.772, 0.610), V(0, 0.770, 0.740), V(0, 0.756, 0.836), V(0, 0.716, 0.880)      # l’axe de la plage arrière


BANDE = (1.20, 1.82)                                            # la bande ivoire, entre ces deux rangs du capot et de la cuve
CUVE = G_([(0.1865, 0.7655, -0.3405), (0.1725, 0.7420, -0.262), (0.1580, 0.7220, -0.198), (0.1500, 0.7120, -0.148), (0.1360, 0.7040, -0.092), (0.1130, 0.7000, -0.045)],
          [(0.1690, 0.8065, -0.3335), (0.1620, 0.8030, -0.260), (0.1550, 0.7990, -0.195), (0.1480, 0.7940, -0.146), (0.1300, 0.7820, -0.090), (0.1040, 0.7640, -0.040)],
          [(0.1292, 0.8425, -0.3295), (0.1290, 0.8460, -0.258), (0.1270, 0.8500, -0.192), (0.1210, 0.8530, -0.144), (0.1080, 0.8390, -0.086), (0.0860, 0.8120, -0.034)],
          [(0.0710, 0.8635, -0.3275), (0.0720, 0.8710, -0.256), (0.0720, 0.8770, -0.190), (0.0690, 0.8840, -0.143), (0.0630, 0.8700, -0.082), (0.0520, 0.8400, -0.029)],
          [(0.0000, 0.8715, -0.3265), (0.0000, 0.8790, -0.255), (0.0000, 0.8850, -0.189), (0.0000, 0.8920, -0.142), (0.0000, 0.8790, -0.080), (0.0000, 0.8480, -0.026)])


def bande(nom, G, er, ek, fen, bords, r, texte=None):
    """un morceau de coque habillé d’un film ivoire : un moule par côté, pour que le nom se lise à l’endroit sur les deux. texte : (mots, station, hauteur)"""
    for c, sg in (('D', 1), ('G', -1)):
        M = Maille(nom + c, 1.3); N = Nappe([g * V(sg, 1, 1) for g in G]); M.nappe(N, er, ek, 'bande', bords=bords, r=r, prof=0.012, inverse=sg > 0, fen=fen); [M.rainure(N.ligne(q, fen[2], fen[3], 60), 0.0020, 0.0005, 0.45) for q in fen[:2]]
        if texte: t = A.ecrire(texte[0], 96, 1.25, 0.16, (26, 44, 54), 0.35); n, x = N.en((fen[0] + fen[1]) / 2, texte[1])[1] * (-sg), V(0, 0, -sg); p = N.en((fen[0] + fen[1]) / 2, texte[1])[0]; x = N.points([(fen[0] + fen[1]) / 2], [texte[1] - 0.6 * sg])[0, 0] - N.points([(fen[0] + fen[1]) / 2], [texte[1] + 0.6 * sg])[0, 0]; M.autocollant(repere(p, x - n * (n @ x), np.cross(n, x)), texte[2] * t.shape[1] / t.shape[0], texte[2], t, epais=0.05, relief=0.0001)
        E.pose(M)


def ourlet(N, k0, k1, ray=0.0098, fonce=0.040):
    """jonc de caoutchouc noir le long du bord d’une aile. Peint sombre dans la part teintée : la teinte n’en fait qu’un noir"""
    from scipy.spatial import cKDTree
    a = cKDTree(N.ligne(0.0, k0, k1, 500))
    def f(Z): d = a.query(Z.P * V(0, 1, 1) + np.abs(Z.P) * V(1, 0, 0), distance_upper_bound=0.03)[0]; d = np.minimum(d, 0.03); k = A.marche(ray + 0.0009, ray - 0.0009, d); Z.col += (fonce * (0.85 + 0.3 * A.bruit(Z.P, 0.03, 5))[:, None] - Z.col) * k[:, None]; Z.rug += (0.66 - Z.rug) * k; Z.h += 0.0010 * A.marche(ray + 0.0012, ray - 0.0030, d); Z.sale *= 1 - 0.6 * k
    def g(Z): vecu(Z); f(Z)
    return g


def vecu(Z, bas=0.85):
    """plastique qui a servi : voile de poussière par plaques, coulures, zones lustrées par les bottes et les gants"""
    a, b = A.fbm(Z.P, 4.5, 4, 17), A.fbm(Z.P * V(1, 0.22, 1), 26.0, 3, 23); Z.rug += 0.26 * (a - 0.5) + 0.16 * (b - 0.5); Z.sale += 0.60 * A.marche(0.44, 0.72, a) + bas * A.marche(0.70, 0.50, Z.P[:, 1]) * A.marche(0.30, 0.70, b); Z.col *= (1 - 0.13 * A.marche(0.52, 0.80, b))[:, None]


def coudre(*noms, tol=0.00095):
    """deux nappes voisines roulent leur bord chacune de son côté : au bout du raccord, leurs points tombent à quelques dixièmes l’un de l’autre, et un fil de jour passe. On les réunit"""
    from scipy.spatial import cKDTree
    ms = [M for M in E.moules() if M.nom in noms]; X = np.concatenate([np.array(M.v, float) for M in ms]); de = np.cumsum([0] + [len(M.v) for M in ms]); u, w = np.unique(np.round(X, 6), axis=0, return_inverse=True); w = w.ravel(); li = {(w[de[i] + a], w[de[i] + b]) for i, M in enumerate(ms) for f in M.f for a in f for b in f}; pres = {}
    for _, a, b in sorted((float(np.linalg.norm(u[a] - u[b])), a, b) for a, b in cKDTree(u).query_pairs(tol) if (a, b) not in li):
        if a not in pres and b not in pres: pres[a] = pres[b] = 1; u[a] = u[b] = (u[a] + u[b]) / 2
    for i, M in enumerate(ms): M.v = [tuple(map(float, q)) for q in u[w[de[i]:de[i + 1]]]]; M._fini = None


def coques():
    """les deux ailes et le capot, teintés dans la masse ; un congé court sur l’épaule de l’aile, du phare au marchepied ; une bande ivoire du phare à la selle"""
    M = Maille('capot', 1.2); N = coques.capot = Nappe(CAPOT); kk = np.array((0, 0.5, 1, 2, 3, 4, 5.0)); r0, r1 = BANDE; M.nappe(N, np.array((0, 0.6, r0)), kk, 'livree', bords='adf', r={'a': 0.003, 'd': 0.005, 'f': 0.004}, prof=0.012, inverse=True, fen=(0, r0, 0, 5))
    M.nappe(N, np.array((r1, 2.45, 3.25, 4)), kk, 'livree', bords='df', r={'d': 0.005, 'f': 0.004}, prof=0.012, inverse=True, fen=(r1, 4, 0, 5)); M.nervure(N.ligne(4.0, 0.10, 4.85, 50), 0.030, 0.0030, plat=0.45); M.vis([N.en(0.42, k)[0] for k in (1.5, 4.5)], None, 0.0075, 'agrafe')
    ko = np.arange(6.0); K = Maille('capot_loin'); K.nappe(N, np.array((0, r0)), ko, 'livree', inverse=True, fen=(0, r0, 0, 5)); K.nappe(N, np.array((r1, 3.0, 4)), ko, 'livree', inverse=True, fen=(r1, 4, 0, 5)); K.symetrie()
    M.rainure(N.ligne(2.62, 0.55, 4.92, 70), 0.0060, 0.0018, 0.18); M.peinture = vecu; M.symetrie(); E.pose(M, loin=A.de_loin(K, M))                                                                       # ligne de caractère : une gorge douce au-dessus de la bande
    bande('bande', CAPOT, np.array((r0, r1)), kk, (r0, r1, 0, 5), 'df', {'d': 0.005, 'f': 0.004}, ('GRILLON 300', 3.05, 0.0225)); coudre('capot', 'bandeD', 'bandeG')
    for nom, r in (('aileAv', AILE_AV), ('aileAr', AILE_AR)):
        ra, rb = conge(r[0], r[1], r[2], 0.013); M = Maille(nom, 1.15); N = Nappe([r[0], ra, rb, r[2], r[3], r[4]]); setattr(coques, nom, N); M.peinture = ourlet(N, 0.0, 7.0)
        M.nappe(N, [1, 1, 2, 1, 1], [2, 2, 2, 2, 2, 2, 1], 'livree', bords='azdf', r={'a': 0.0045, 'z': 0.0, 'd': 0.0045, 'f': 0.0035}, prof=0.012, inverse=True); M.vis([N.en(0.78, k)[0] for k in ((0.7, 2.0, 3.3, 4.6, 5.7) if nom == 'aileAv' else (1.3, 2.4, 3.6, 4.8, 6.2))], None, 0.0068, 'agrafe')
        if nom == 'aileAv': M.vis([N.en(4.72, k)[0] for k in (1.6, 4.6)], None, 0.0075, 'agrafe'); M.nervure(N.ligne(2.72, 0.55, 5.05, 60), 0.020, 0.0034, plat=0.35); [M.nervure(N.travers(k, 2.45, 4.35, 24), 0.014, 0.0030, plat=0.3) for k in (5.50, 6.00, 6.50)]                # nervure du sommet, que prolongent celles de l’arrière ; trois autres raidissent le pan arrière
        else:
            for u in (3.10, 3.42, 3.74, 4.06): M.nervure(N.ligne(u, 2.35 + 0.10 * (u - 3.1), 5.75 - 0.25 * (u - 3.1), 40), 0.013, 0.0034, plat=0.35)             # élytres : quatre nervures sur le dessus
            [M.nervure(N.travers(k, 2.45, 4.30, 24), 0.014, 0.0030, plat=0.3) for k in (0.50, 1.00, 1.50)]; M.vis([N.en(4.75, k)[0] for k in (3.4, 5.6)], None, 0.0075, 'agrafe')
        E.paire(M)
    M = Maille('repetiteur', 1.4); N = coques.aileAv; p, n = N.en(0.60, 1.18); n = n * np.sign(n[0]); m = repere(p - n * 0.0006, V(0, 0, -1) - n * (n @ V(0, 0, -1)), np.cross(n, V(0, 0, -1))); M.extrude(trace([(-0.026, -0.0085, 0.0085), (0.026, -0.0085, 0.0085), (0.026, 0.0085, 0.0085), (-0.026, 0.0085, 0.0085)], 1), 0.0050, m, 'noir_lisse', dessus='ambre', vif=60)      # catadioptre ambre
    M.motif(m @ T(0, 0, 0.0050), 0.052, 0.017, lambda a, b: dict(h=0.0009 * (np.abs((a / 0.0040) % 1 - 0.5) + np.abs((b / 0.0040) % 1 - 0.5))), 0.010); E.paire(M)


def passages():
    """doublures noires des passages de roue : la voûte sous l’aile, et une joue contre le cadre ; on ne voit pas le jour au travers"""
    for nom, r, zc in (('passageAv', AILE_AV, ZAV), ('passageAr', AILE_AR, ZAR)):
        ce = V(0, 0.36, zc); L = Nappe(r[:2]).points([0.0], np.linspace(0, 7, 9))[0]; h = A._nn((L - ce) * V(0, 1, 1)); a = L - V(0.0105, 0, 0) + h * 0.0035; b = L + h * 0.006; b[:, 0] = 0.330; c = b.copy(); c[:, 0] = 0.122
        if zc < 0: b[0, 1:] = 0.606, -0.846; b[1, 1:] = 0.664, -0.780; c[0, 1:] = 0.580, -0.757; c[1, 1:] = 0.634, -0.716; c[2, 1:] = 0.664, -0.664
        else: [q.__setitem__(8, q[7] + (q[8] - q[7]) * 0.58) for q in (a, b, c)]                      # le bout de la doublure s’arrête derrière le panneau de queue, sans le percer
        M = Maille(nom, 0.6); N = Nappe([a, b, c]); M.nappe(N, 1, 1, 'dessous'); [M.nervure(N.ligne(u, 0.5, 7.5, 50), 0.018, 0.003) for u in (0.75, 1.4)]
        if zc > 0: M.rainure(rond(viser(V(0.1520, 0.4985, 0.2600), V(0.1565, 0.5080, 0.3200)), 0.0235), 0.015, 0.004, 1.0, True)                                     # bague sombre où passe le tuyau d’échappement
        E.paire(M); P = [(q[2], q[1] + 0.004) for q in c if q[1] > 0.47]; P = ([(P[0][0], 0.555), P[0], (-0.742, 0.690), (-0.620, 0.755), (-0.335, 0.772), (-0.272, 0.762), (-0.260, 0.600)] + P[7:] + [(P[-1][0], 0.458), (-0.655, 0.458)]) if zc < 0 else ([(c[0][2] - 0.002, 0.432)] + P + [(P[-1][0], P[-1][1] - 0.03), (0.700, 0.470), (0.560, 0.430)])
        M = Maille('joue' + nom[-2:], 0.5); M.decoupe(Galbe('zy', lambda z_, y_: 0.1215 + 0 * z_), np.array(P), 'dessous', pas=0.0, r=0.0, prof=0.0); [M.nervure([(0.122, 0.475, zc + q), (0.122, 0.640, zc + q)], 0.020, 0.004) for q in np.arange(-0.16, 0.17, 0.08)]; E.paire(M)
    M = Maille('fond', 0.3); M.nappe(Nappe([[V(s_ * 0.1215, y, z) for z, y in ((0.348, 0.614), (0.436, 0.668), (0.644, 0.686), (0.809, 0.624))] for s_ in (1, -1)]), 1, 1, 'dessous')          # fond noir sous la selle, d’une joue à l’autre : du dessus, on ne voit pas le sol au travers
    M.nappe(Nappe([[V(s_ * 0.1213, y, -0.7450) for s_ in (1, -1)] for y in (0.555, 0.755)]), 1, 1, 'dessous'); E.pose(M)          # un autre derrière le phare : d’en bas, on ne voit pas le dedans du réservoir


FACE = Galbe('xy', [(0, 0.600, -0.790), (0, 0.540, -0.812), (0, 0.460, -0.806), (0, 0.400, -0.786), (0.12, 0.600, -0.772), (0.12, 0.520, -0.806), (0.12, 0.420, -0.788), (0.160, 0.640, -0.748), (0.160, 0.600, -0.764), (0.24, 0.610, -0.820), (0.30, 0.612, -0.858), (0.40, 0.605, -0.872), (0.45, 0.600, -0.858), (0.24, 0.550, -0.826), (0.36, 0.555, -0.856), (0.44, 0.570, -0.850), (0.20, 0.480, -0.806)], sens=-1, sym=True, lisser=1e-6)


def facade():
    """visage noir : sous le phare, une grille de radiateur d’huile ; sous les joues, deux ouïes ; le fond de l’entonnoir du phare"""
    ar = [(0.0965 * math.sin(rad(t)), 0.650 - 0.0965 * math.cos(rad(t))) for t in np.linspace(0, 66, 6)]
    P = ar + [(0.1120, 0.6300), (0.1520, 0.6400)] + [tuple(q) for q in trace([(0.1700, 0.6240), (0.300, 0.6300), (0.405, 0.6250), (0.4500, 0.6090, 0.010), (0.4500, 0.5910, 0.012), (0.340, 0.5740, 0.04), (0.226, 0.5460, 0.04), (0.166, 0.4500, 0.04), (0.142, 0.3940, 0.02), (0, 0.3920)], 2)[::-1]]
    gr = trace([(0, 0.4300), (0.0980, 0.4304, 0.014), (0.1200, 0.5200, 0.016), (0, 0.5270)], 2); j = [tuple(q) for q in gr if q[0] > 1e-6]
    M = Maille('facade', 1.05); M.decoupe(FACE, np.array(P + [(0, 0.4300)] + j + [(0, 0.5270)]), 'noir', pas=0.0, points=[(0.200, 0.575), (0.160, 0.545), (0.270, 0.590), (0.350, 0.598)], r=0.004, prof=0.016, axe=True); s_ = lambda *l: FACE.p(np.array(l, float))
    for k in range(3): M.rainure(FACE.p(lisse([(0.225 + 0.012 * k, 0.604 - 0.0135 * k), (0.320, 0.6080 - 0.0140 * k), (0.420 - 0.012 * k, 0.6070 - 0.0110 * k)], 10)), 0.0078, 0.0045, 0.9)      # ouïes
    M.vis(s_((0.180, 0.600), (0.440, 0.597), (0.160, 0.480), (0.135, 0.410)), None, 0.0075, 'agrafe'); M.symetrie(); E.pose(M)
    # derrière la grille : le faisceau du radiateur d’huile, et trois lames
    K = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) + 0.022, sens=-1); M = Maille('radiateur', 0.9); M.decoupe(K, trace([(0, 0.4240), (0.1040, 0.4240), (0.1260, 0.5290), (0, 0.5320)], 0), 'noir_mat', pas=0.0, bords=False, axe=True)
    M.motif(repere(K.p((0.0, 0.478))[0], (-1, 0, 0), (0, 1, 0)), 0.26, 0.12, lambda a, b: dict(h=0.0022 * (np.abs((b / 0.0110) % 1 - 0.5) < 0.17) - 0.0016 * (np.abs((a / 0.0042) % 1 - 0.5) < 0.22), col=(92, 92, 92), op=0.75 * (np.abs((b / 0.0110) % 1 - 0.5) < 0.17)), 0.03)
    for y in (0.4540, 0.4785, 0.5030): x1 = np.interp(y, [0.43, 0.52], [0.100, 0.121]); a, b = FACE.p((0, y))[0], FACE.p((x1, y))[0]; M.boite((float(np.linalg.norm(b - a)), 0.0085, 0.016), repere((a + b) / 2 + V(0, 0, 0.010), b - a, (0, 1, 0.15)), 'noir', sans='xXZ')
    M.symetrie(); E.pose(M)


def phare():
    """le gros phare rond : jonc clair, cuvette, projecteur au milieu, glace bombée ; il est au fond d’un entonnoir noir, sous la casquette du capot"""
    n = A._n(V(0, -0.05, -1)); m = viser(PH, PH + n); M = Maille('phare', 1.6); R0 = RPH; phare.m = m
    M.tour([(R0 + 0.0060, -0.010), (R0 + 0.0060, 0.0010), (R0 + 0.0020, 0.0052), (R0 - 0.0040, 0.0000)], 26, 'chrome', m, vif=50, rep=2, bande=True)
    M.tour([(R0 - 0.0040, 0.0000), (R0 - 0.013, -0.013), (0.056, -0.034), (0.0360, -0.040)], 26, 'reflecteur', m, vif=40, rep=2)
    M.tour([(0.0360, -0.040), (0.0375, -0.0170), (0.0320, -0.0150)], 13, 'noir_lisse', m, vif=40); M.tour([(0.0320, -0.0170), (0.0215, -0.0085), (0, -0.0045)], 13, 'lentille', m, vif=75, bande=False)
    M.motif(m @ T(0, 0, -0.010), 0.068, 0.068, A.lentille(0.0320), 0.018); M.tour([(R0 - 0.0010, 0.0034), (R0 * 0.70, 0.0135), (R0 * 0.36, 0.0180), (0, 0.0195)], 18, 'verre', m, vif=75, bande=False)
    K = Maille('phare_loin'); K.tour([(R0 + 0.0060, -0.004), (R0 - 0.0040, 0.0040)], 10, 'chrome', m, vif=50); K.tour([(R0 - 0.0040, 0.0040), (0.0360, -0.020)], 10, 'reflecteur', m, vif=40); K.tour([(0.0360, -0.020), (0, -0.0060)], 10, 'lentille', m, vif=75, bande=False); E.pose(M, loin=A.de_loin(K, M))      # un rival se reconnaît à son œil rond : il ne se laisse pas réduire au hasard
    M = Maille('entonnoir', 0.8); N = coques.capot; b = N.points(np.array((0, 0.6, *BANDE, 2.45, 3.25, 4)), [0.0])[:, 0]; w = [math.atan2(q[1] - PH[1], q[0]) for q in b]; f = np.array([app(m, (-(R0 + 0.0050) * math.cos(a), (R0 + 0.0050) * math.sin(a), 0.0)) for a in w]); c = np.array([PH + (q - PH) * V(0.965, 0.965, 1) + V(0, 0, 0.004) for q in b])
    M.nappe(Nappe([c, f]), 1, np.arange(len(b)).astype(float), 'noir', inverse=True); M.symetrie(); E.pose(M)


def console():
    """tableau noir creusé entre le capot et le réservoir : soufflet de colonne, contacteur à clé"""
    G = G_([(0.1270, 0.8360, -0.3290), (0.1270, 0.8400, -0.2600), (0.1250, 0.8440, -0.1860)], [(0.0680, 0.8540, -0.3290), (0.0680, 0.8600, -0.2600), (0.0680, 0.8680, -0.1860)], [(0, 0.8600, -0.3290), (0, 0.8660, -0.2600), (0, 0.8760, -0.1860)])
    M = Maille('console', 1.2); N = console.N = Nappe(G); M.nappe(N, 1, 1, 'noir', inverse=True); M.symetrie(); E.pose(M)
    p = COL - DIR * (COL[1] - 0.862) / DIR[1]; M = Maille('soufflet_colonne', 1.0); M.soufflet(0.036, 0.0225, 0.044, 2, 10, m=viser(p, p + DIR), creux=0.12); E.pose(M)
    M = Maille('contact', 2.2); p, n = sur(N, 0.084, -0.236); m = viser(p, p + n, (0, 0, -1)); M.tour([(0.0165, -0.001), (0.0160, 0.0050), (0.0118, 0.0062), (0, 0.0058)], 11, 'noir_lisse', m, vif=35, mats=['zingue', 'zingue', 'noir_lisse']); M.boite((0.0032, 0.0090, 0.0120), m @ T(0, 0, 0.0115), 'zingue', sans='z'); M.boite((0.0070, 0.0240, 0.0170), m @ T(0, 0, 0.0255), 'noir', ch=0.0028)
    t = A.ecrire('ON OFF', 40, 1.1, 0, (190, 190, 188)); M.autocollant(m @ T(0, 0, 0.0055), 0.0230, 0.0230 * 40 / t.shape[1], t, epais=0.0015, relief=0.0); E.pose(M)


def reservoir():
    """fausse cuve teintée : ses flancs prolongent le capot de part et d’autre du tableau, entre les genoux ; bouchon à crans et son reniflard"""
    G = CUVE; M = Maille('reservoir', 1.25); N = reservoir.N = Nappe(G); r0, r1 = BANDE; kk = np.array((0, 1, 2, 2.5, 3, 3.5, 4, 5.0)); b = dict(inverse=True, prof=0.012, r={'a': 0.003, 'd': 0.004, 'f': 0.003, 'z': 0.003})
    M.nappe(N, np.array((0, 0.6, r0)), kk, 'livree', bords='adf', fen=(0, r0, 0, 5), **b); M.nappe(N, np.array((r1, 2)), kk, 'livree', bords='dz', fen=(r1, 2, 0, 2), **b); M.nappe(N, np.array((r1, 2, 2.5, 3, 4)), kk, 'livree', bords='f', fen=(r1, 2, 2, 5), **b); M.nappe(N, np.array((2, 2.5, 3, 4)), kk, 'livree', bords='df', fen=(2, 4, 2, 5), **b); M.peinture = vecu; M.symetrie()
    K = Maille('reservoir_loin'); [K.nappe(N, np.array(a, float), np.array(q, float), 'livree', inverse=True, fen=(a[0], a[-1], q[0], q[-1])) for a, q in (((0, r0), (0, 2, 4, 5)), ((r1, 2), (0, 2)), ((r1, 3, 4), (2, 4, 5)))]; K.symetrie(); E.pose(M, loin=A.de_loin(K, M))
    bande('bande_cuve', G, np.array((r0, r1)), kk, (r0, r1, 0, 5), 'df', {'d': 0.004, 'f': 0.003}); coudre('reservoir', 'bande_cuveD', 'bande_cuveG')
    M = Maille('couvre_joint', 0.5); J = [np.array([CAPOT[i][5] + V(0, 0, q) for i in range(4)]) * V(0.955, 1, 1) - V(0, 0.007, 0) for q in (-0.012, 0.016)]; M.nappe(Nappe(J), 1, 1, 'noir', inverse=False); E.paire(M, loin=0)                                       # languette noire sous le joint du capot : pas de jour
    p, n = N.en(4.0, 3.02); n = n * np.sign(n[1]); m = viser(p, p + V(0, n[1], n[2])); M = Maille('bouchon', 1.6); M.tour([(0.0370, -0.002), (0.0365, 0.0035), (0.0300, 0.0045), (0.0300, 0.0165), (0.0265, 0.0200), (0, 0.0215)], 13, 'noir', m, vif=38, mats=['noir_lisse', 'noir_lisse', 'noir', 'noir', 'noir'])
    for t in range(0, 360, 20): M.rainure([app(m, (0.0301 * math.cos(rad(t)), 0.0301 * math.sin(rad(t)), q)) for q in (0.006, 0.0165)], 0.0045, 0.0020, 0.5)
    q = app(m, (0, 0, 0.0205)); M.tube(lisse([q, q + V(0, 0.016, -0.010), q + V(0.004, 0.012, -0.046), COL - DIR * 0.054 + V(0.002, 0, 0.006)], 3), 0.0036, 4, 'caoutchouc'); E.pose(M)


def selle():
    """selle épaisse : dessus en skaï à joints, passepoil clair, flancs hauts ; elle descend jusqu’aux caches et se ferme derrière"""
    z = np.array((-0.062, 0.000, 0.090, 0.180, 0.280, 0.370, 0.430, 0.462, 0.479)); yc = np.array((0.839, 0.827, 0.806, 0.800, 0.807, 0.824, 0.829, 0.815, 0.782)); w = np.array((0.083, 0.097, 0.118, 0.138, 0.150, 0.150, 0.139, 0.114, 0.078)); yb = np.array((0.716, 0.704, 0.688, 0.678, 0.682, 0.712, 0.740, 0.750, 0.752)); wb = np.array((0.102, 0.120, 0.145, 0.161, 0.168, 0.161, 0.150, 0.126, 0.090))
    co = np.array((1, 1, 1, 1, 1, 1, 1, 0.8, 0.4)); f = lambda k, dy: np.column_stack([w * k, yc - dy * co, z]); c, s1, s2, s3 = f(0, 0), f(0.55, 0.002), f(0.90, 0.014), f(1.055, 0.038); mi = np.column_stack([wb * 0.45 + w * 1.095 * 0.55, yb * 0.42 + (yc - 0.038 * co) * 0.58, z]); b = np.column_stack([wb, yb, z])
    M = Maille('selle', 1.35); N = Nappe([b, mi, s3, s2, s1, c]); M.nappe(N, 1, [1, 1, 2, 2, 2, 1, 1, 1], 'skai', bords='af', r=0.006, prof=0.020, inverse=True); L = N.ligne(2.42, 0.0, 8.0, 240)
    M.nervure(L, 0.0072, 0.0030, plat=0.05); M.rainure(N.ligne(2.62, 0.05, 7.6, 90), 0.0030, 0.0014, 0.6); M.couture(N.ligne(2.74, 0.12, 7.4, 170), 0.0060, (150, 146, 136), 0.0013)
    for k in (2.10, 4.60): M.rainure(N.travers(k, 2.62, 5.0, 30), 0.0046, 0.0020, 0.55); M.couture(N.travers(k + 0.06, 2.70, 5.0, 60), 0.0060, (150, 146, 136), 0.0013)
    for u in np.arange(3.05, 4.99, 0.215): M.rainure(N.ligne(u, 2.22, 4.48, 40), 0.0070, 0.0022, 0.25)                                                              # assise côtelée
    from scipy.spatial import cKDTree
    a = cKDTree(L)
    def passepoil(Z): d = a.query(Z.P * V(0, 1, 1) + np.abs(Z.P) * V(1, 0, 0), distance_upper_bound=0.02)[0]; k = A.marche(0.0031, 0.0024, np.minimum(d, 0.02)); Z.col += (A.lin(np.array((188, 180, 160)) / 255.0) * (0.9 + 0.2 * A.bruit(Z.P, 0.02, 7))[:, None] - Z.col) * k[:, None]; Z.rug += (0.48 - Z.rug) * k
    M.peinture = passepoil; M.nervure(N.ligne(0.32, 0.0, 8.0, 90), 0.0060, 0.0028); M.symetrie(); E.pose(M)


def caches():
    """caches latéraux noirs sous la selle ; en dessous, le moteur reste à découvert"""
    D = caches.G = Galbe('zy', [(-0.080, 0.725, 0.110), (-0.080, 0.680, 0.126), (0.000, 0.722, 0.122), (0.000, 0.675, 0.136), (0.120, 0.695, 0.155), (0.250, 0.700, 0.168), (0.000, 0.640, 0.138), (0.120, 0.590, 0.152), (0.220, 0.560, 0.166)], lisser=1e-6)
    P = trace([(-0.074, 0.7180, 0.006), (-0.078, 0.6740, 0.010), (-0.020, 0.6460, 0.030), (0.080, 0.5920, 0.030), (0.150, 0.5380, 0.020), (0.2160, 0.5440, 0.012), (0.2420, 0.6300), (0.2700, 0.6930, 0.006), (0.180, 0.6880), (0.090, 0.6960), (0.000, 0.7220)], 1); M = Maille('cache', 1.1); M.decoupe(D, P, 'noir', pas=0.0, points=[(0.10, 0.650)], r=0.004, prof=0.014)
    for k in range(4): a = 0.122 + 0.022 * k; M.rainure(D.p(np.array([(a, 0.588 + 0.002 * k), (a + 0.015, 0.648)])), 0.0088, 0.0045, 0.9)                                    # prise d’air
    M.vis(D.p(np.array([(-0.060, 0.688), (0.196, 0.560), (0.248, 0.674)])), None, 0.0065, 'btr'); E.paire(M)


def plage():
    """plage arrière noire entre les ailes, sous le porte-bagages ; la queue noire et le nom ; un feu rond en obus sur chaque aile"""
    r = AILE_AR[4][3:] + V(-0.0040, 0.001, 0); c = np.array(PLAGE)[[0, 2, 3, 4, 5]]; M = Maille('plage', 0.95); N = plage.N = Nappe([r, (r * 0.55 + c * 0.45) + V(0, 0.004, 0), c]); M.nappe(N, 1, [1, 1, 1, 1], 'noir', bords='adf', r={'d': 0.0, 'f': 0.004}, prof=0.012, inverse=True)
    for u in (0.55, 0.95, 1.35, 1.75): M.nervure(N.ligne(u, 0.35, 3.1, 30), 0.012, 0.0032)
    M.symetrie(); E.pose(M); D = Galbe('xy', [(0, 0.720, 0.866), (0, 0.640, 0.872), (0, 0.560, 0.858), (0.18, 0.700, 0.866), (0.18, 0.620, 0.870), (0.18, 0.560, 0.856), (0.31, 0.660, 0.862), (0.40, 0.630, 0.858), (0.45, 0.600, 0.846), (0.30, 0.585, 0.862), (0.40, 0.585, 0.850)], sym=True, lisser=1e-6)
    P = trace([(0, 0.7120), (0.185, 0.6960), (0.312, 0.6580), (0.410, 0.6290), (0.4550, 0.6130, 0.006), (0.4450, 0.5955, 0.010), (0.330, 0.5750, 0.04), (0.190, 0.5700, 0.04), (0.140, 0.5480, 0.03), (0, 0.5480)], 2); M = Maille('queue', 1.0); M.decoupe(D, P, 'noir', pas=0.0, points=[(0.10, 0.630), (0.27, 0.622)], r=0.004, prof=0.014, axe=True)
    M.vis(D.p(np.array([(0.165, 0.680), (0.420, 0.6040), (0.120, 0.562)])), None, 0.0075, 'agrafe'); M.rainure(D.p(lisse([(0.0, 0.5930), (0.150, 0.5950), (0.260, 0.6060), (0.392, 0.6140)], 20)), 0.0045, 0.0016, 0.4); M.symetrie(); E.pose(M); plage.D = D
    M = Maille('nom', 1.2); p = D.p((0, 0.6500))[0]; n = D.n((0, 0.6500))[0]; m = repere(p - n * 0.0006, (1, 0, 0), np.cross(n, (1, 0, 0))); M.extrude(trace([(-0.1050, -0.0210, 0.007), (0.1050, -0.0210, 0.007), (0.1050, 0.0210, 0.007), (-0.1050, 0.0210, 0.007)], 1), 0.0040, m, 'noir_lisse', ch=0.0010); t = A.ecrire('GRILLON', 96, 1.35, 0.16, (190, 183, 165), 0.35); M.autocollant(m @ T(0, 0, 0.0040), 0.0235 * t.shape[1] / 96, 0.0235, t, epais=0.004, relief=0.0004); E.pose(M)
    c = V(0.3170, 0.7100, 0.8780); m = viser(c, c + V(0.05, 0.10, 1)); M = Maille('feu_ar', 1.6); M.tour([(0.0400, -0.058), (0.0400, -0.004), (0.0375, 0.0020), (0.0335, 0.0010)], 14, 'chrome', m, vif=45, bande=True, mats=['noir_lisse', 'chrome', 'chrome'])
    M.tour([(0.0335, 0.0010), (0.0325, -0.0060), (0.0205, -0.0065)], 14, 'feu_fond', m, vif=30); M.tour([(0.0205, -0.0065), (0.0160, 0.0010), (0, 0.0040)], 9, 'feu', m, vif=60, bande=False); M.motif(m, 0.07, 0.07, lambda a, b: dict(h=0.0012 * (np.abs(((a + b) / 0.0070) % 1 - 0.5) + np.abs(((a - b) / 0.0070) % 1 - 0.5))), 0.012)
    M.tour([(0.0335, 0.0010), (0.0240, 0.0085), (0, 0.0125)], 14, 'verre_rouge', m, vif=70, bande=False)
    K = Maille('feu_loin'); K.tour([(0.0400, -0.030), (0.0385, 0.0010), (0.0325, 0.0030)], 8, 'chrome', m, vif=45, mats=['noir_lisse', 'chrome']); K.tour([(0.0325, 0.0030), (0, 0.0085)], 8, 'feu', m, vif=60, bande=False); E.paire(M, loin=A.de_loin(K, M)); plage.feu = app(m, (0, 0, 0.010))
    M = Maille('catadioptre', 1.3); p = D.p((0.245, 0.6120))[0]; M.extrude(cercle(0.0215, 12), 0.0065, viser(p - V(0, 0, 0.001), p + V(0, 0, 1)), 'noir_lisse', dessus='feu_cata', vif=60); M.motif(T(*p) @ T(0, 0, 0.0065), 0.044, 0.044, lambda a, b: dict(h=0.0010 * (np.abs((a / 0.0045) % 1 - 0.5) + np.abs((b / 0.0045) % 1 - 0.5))), 0.012); E.paire(M)


def collants():
    """étiquettes d’usine, lisibles depuis la selle : elles se collent sur une tôle déjà posée ; à l’endroit des deux côtés"""
    W = {M.nom: M for M in E.moules()}
    for nom, N, r, k, cote, l, h, titre, lignes, bd in (('aileAv', coques.aileAv, 3.62, 4.42, -1, 66, 40, 'AVERTISSEMENT', ('CASQUE ET GANTS OBLIGATOIRES', 'PAS DE PASSAGER', 'LIRE LA NOTICE'), (226, 176, 28)), ('aileAv', coques.aileAv, 3.62, 4.42, 1, 58, 34, 'PNEUS A FROID', ('AV 0,28 BAR   AR 0,25 BAR', '22 × 7 - 10   22 × 10 - 10'), (206, 204, 196)), ('plage', plage.N, 1.36, 3.30, 1, 60, 24, 'CHARGE MAXI 30 KG', (), (222, 219, 208))):
        p, n = N.en(r, k); p, n = p * V(cote, 1, 1), n * V(cote, 1, 1); n = n if n[1] > 0 else -n; m = repere(p, V(1, 0, 0) - n * n[0], np.cross(n, V(1, 0, 0))); B = Maille(); B.ajoute(W[nom], None if cote > 0 else MIROIR); Q = Maille('etiquette', 1.0); Q.pastille(B, m, l / 1000, h / 1000, A.etiquette(titre, lignes, l, h, bd), ecart=0.0013); E.pose(Q)


def porte_bagages():
    """arceau de tube, quatre barreaux, ridelle derrière ; quatre pieds vissés sur la plage et le cadre"""
    M = Maille('rack', 0.9); y, z0, z1, x0, x1, r = 0.838, 0.500, 0.868, 0.262, 0.290, 0.0110; M.tube(coude([(0, y, z0), (x0, y, z0), (x1, y, z1), (0, y, z1)], (0, 0.060, 0.060, 0), 2), r, 7)
    M.tube(coude([(0.205, y, z1), (0.205, y + 0.044, z1 + 0.004), (0, y + 0.044, z1 + 0.004)], (0, 0.028, 0), 2), 0.0090, 6); soudure(M, V(0.205, y + 0.010, z1), V(0, 1, 0), 0.0100)
    for z, x in ((0.560, 0.150), (0.800, 0.150)):
        p, n = sur(plage.N, x, z); M.menu = True; M.tube([V(x + 0.012, y - 0.004, z), p + n * 0.002], 0.0090, 6); patte(M, p, n, V(1, 0, 0), 0.050, 0.030); M.menu = False; M.tube([(0, y - 0.0105, z), (x0 + (x1 - x0) * (z - z0) / (z1 - z0) - 0.006, y - 0.0105, z)], 0.0085, 6)
    demi(M); D = Maille(); X = 0.278; D.boite((2 * X - 0.012, 0.0055, 0.026), T(0, 0.002, 0), 'acier_noir', sans='xX'); [D.cordon([(q * (X - 0.007), 0.005, -0.012), (q * (X - 0.007), 0.005, 0.012)], 0.006, False) for q in (-1, 1)]; t = (0.20, 0.40, 0.60, 0.80); M.repete(D, [T(0, y, z0 + (z1 - z0) * q) @ Ech((x0 + (x1 - x0) * q) / X, 1, 1) for q in t])
    K = Maille('rack_loin'); K.tube([(-x0, y, z0), (x0, y, z0), (x1, y, z1), (-x1, y, z1), (-x0, y, z0)], r, 3); K.tube([(-0.205, y, z1), (-0.195, y + 0.044, z1), (0.195, y + 0.044, z1), (0.205, y, z1)], 0.0100, 3)
    for q in t: zl, xl = z0 + (z1 - z0) * q, x0 + (x1 - x0) * q; K.facette([(-xl, y + 0.005, zl - 0.013), (xl, y + 0.005, zl - 0.013), (xl, y + 0.005, zl + 0.013), (-xl, y + 0.005, zl + 0.013)], (0, 1, 0))
    for q in (-1, 1): [K.facette([(q * 0.155, y - 0.01, z - 0.008), (q * 0.155, y - 0.01, z + 0.008), (q * 0.150, 0.768, z + 0.008), (q * 0.150, 0.768, z - 0.008)], (q, 0, 0)) for z in (0.56, 0.80)]
    E.pose(M, loin=A.de_loin(K, M))


def marchepieds():
    """bac noir antidérapant entre les deux ailes, bordé d’un arceau ; cale-pied d’acier denté"""
    x = [(0.4600, 0.2920, 0.45), (0.4610, 0.3170, 0.62), (0.4480, 0.3200, 0.80), (0.4360, 0.3030, 1), (0.2200, 0.3030, 1), (0.1980, 0.3480, 0.55), (0.1860, 0.3950, 0.20)]; z = (-0.228, -0.208, -0.176, 0.212, 0.242, 0.258); dy, dx = (0.128, 0.046, 0.0, 0.0, 0.046, 0.128), (-0.004, -0.002, 0.0, 0.0, -0.002, -0.004)
    G = [[V(a + (e if i < 4 else 0), b + d * f, c) for c, d, e in zip(z, dy, dx)] for i, (a, b, f) in enumerate(x)]; M = Maille('marchepied', 1.0); N = Nappe(G, plis_r=(1, 2, 3, 4, 5), plis_k=(1, 2, 3, 4)); M.nappe(N, 1, 1, 'noir', bords='adf', r={'a': 0.003, '': 0.0}, prof=0.012, inverse=True)
    pic = lambda a, b: dict(h=0.0038 * np.clip(1.7 - np.maximum(np.abs(((a / 0.026) % 1) - 0.5), np.abs(((b / 0.026 + 0.5 * (np.floor(a / 0.026) % 2)) % 1) - 0.5)) * 6.0, 0, 1)); M.motif(T(0.345, 0.303, 0.018) @ R((1, 0, 0), -90), 0.170, 0.340, pic, 0.012)
    M.motif(T(0.242, 0.303, 0.018) @ R((1, 0, 0), -90), 0.016, 0.300, lambda a, b: dict(h=-0.004, col=(9, 9, 9), op=(np.abs(((b / 0.060) % 1) - 0.5) < 0.36) * 1.0), 0.012); [M.nervure(N.travers(k, 4.15, 5.85, 8), 0.016, 0.004) for k in (2.2, 2.4, 2.6, 2.8)]
    def dessous(Z): k = A.marche(0.250, 0.258, Z.P[:, 0]) * A.marche(0.457, 0.449, Z.P[:, 0]) * A.marche(-0.018, -0.010, Z.P[:, 2]) * A.marche(0.058, 0.050, Z.P[:, 2]) * (Z.P[:, 1] < 0.315); Z.ao += (np.maximum(Z.ao, 0.55) - Z.ao) * k
    M.peinture = dessous; E.paire(M, loin=0.75)          # sous le cale-pied, l’ombre ne se verrait que par-dessous, en rectangle noir
    M = Maille('arceau', 1.0); M.tube(coude([(0.112, 0.232, -0.196), (0.300, 0.256, -0.196), (0.4770, 0.2960, -0.180), (0.4800, 0.2980, 0.186), (0.300, 0.256, 0.222), (0.112, 0.244, 0.190)], (0, 0.05, 0.06, 0.06, 0.05, 0), 2), 0.0120, 6); M.tube([(0.112, 0.2330, 0.020), (0.4660, 0.2885, 0.020), (0.4775, 0.2966, 0.020)], [0.0125, 0.0125, 0.0105], 6); soudure(M, V(0.466, 0.289, 0.020), V(-1, -0.15, 0), 0.0130); E.paire(M)
    M = Maille('cale_pied', 1.3); M.extrude(trace([(0.255, -0.032, 0.008), (0.452, -0.032, 0.010), (0.452, 0.036, 0.010), (0.255, 0.036, 0.008)], 1), 0.024, T(0, 0.306, 0.018) @ R((1, 0, 0), 90) @ Ech(1, 1, -1), 'acier_noir', ch=0.0035)
    M.motif(T(0.3535, 0.330, 0.020) @ R((1, 0, 0), -90), 0.186, 0.060, lambda a, b: dict(h=0.0034 * (np.abs(((b / 0.0150) % 1) - 0.5) < 0.24) * (np.abs(((a / 0.013) % 1) - 0.5) < 0.36)), 0.008); M.vis([(0.272, 0.330, 0.020), (0.436, 0.330, 0.020)], (0, 1, 0), 0.0060, 'six'); E.paire(M)
    M = Maille('pedale', 1.5); c = V(0.262, 0.398, -0.118); n = A._n(V(-0.05, 0.62, 0.78)); m = repere(c, (1, 0, 0), np.cross(n, (1, 0, 0))); M.extrude(trace([(-0.026, -0.0165, 0.005), (0.026, -0.0165, 0.005), (0.026, 0.0165, 0.005), (-0.026, 0.0165, 0.005)], 1), 0.0070, m, 'acier_noir', ch=0.0015)
    M.motif(m @ T(0, 0, 0.0070), 0.048, 0.030, lambda a, b: dict(h=0.0024 * (np.abs(((b / 0.0072) % 1) - 0.5) < 0.24) * (np.abs(((a / 0.0100) % 1) - 0.5) < 0.38)), 0.004); M.tube(lisse([c - n * 0.001, c + V(-0.030, -0.030, -0.026), c + V(-0.078, -0.050, 0.020), c + V(-0.118, -0.060, 0.090)], 3), 0.0075, 6, 'acier_noir', plat=0.75); E.pose(M)


# ===================================================================== cadre, pare-chocs
def cadre():
    M = Maille('cadre', 0.55); r = 0.0135
    M.tube(coude([(0.080, 0.410, -0.812), (0.080, 0.2275, -0.735), (0.083, 0.2275, -0.420), (0.110, 0.2275, -0.250), (0.113, 0.2275, 0.110), (0.120, 0.300, 0.186), (0.102, 0.655, 0.292)], (0, 0.07, 0.10, 0.10, 0.06, 0.06, 0), 2), r, 6)                       # berceau
    M.tube(coude([(0.080, 0.405, -0.810), (0.098, 0.398, -0.700), (0.098, 0.400, -0.430), (0.082, 0.640, -0.335), (0.074, 0.684, -0.200), (0.088, 0.668, 0.020), (0.102, 0.655, 0.220), (0.104, 0.690, 0.500), (0.104, 0.704, 0.846)], (0, 0.05, 0.06, 0.06, 0.05, 0.08, 0.10, 0.10, 0), 2), 0.0125, 5, bouts='f')      # poutre haute
    M.tube([(0.098, 0.400, -0.690), (0.122, 0.606, -0.588)], 0.0110, 6); M.tube([(0.098, 0.402, -0.446), (0.122, 0.606, -0.546)], 0.0110, 6); M.tube([(0.083, 0.232, -0.456), (0.097, 0.400, -0.454)], 0.0120, 6); M.tube([(0.118, 0.330, 0.196), (0.104, 0.694, 0.620)], 0.0110, 6)
    K = Maille('cadre_loin'); [K.tube([V(*q) for q in w], r, 3) for w in ([(0.080, 0.410, -0.812), (0.080, 0.2275, -0.735), (0.110, 0.2275, -0.250), (0.113, 0.2275, 0.120), (0.103, 0.655, 0.292)], [(0.080, 0.405, -0.810), (0.098, 0.400, -0.430), (0.076, 0.680, -0.220), (0.104, 0.690, 0.500), (0.104, 0.704, 0.846)], [(0.098, 0.402, -0.446), (0.122, 0.606, -0.546)], [(0.118, 0.330, 0.196), (0.104, 0.694, 0.620)])]
    E.paire(M, loin=A.de_loin(K, M)); M = Maille('chapes', 0.7); h = TETE_AV; y = h[1] + 0.024; M.tube([(-0.150, y, h[2]), (0.150, y, h[2])], 0.0120, 6, bouts='df')
    for sg in (-1, 1):
        c = trace([(0.112, y - 0.026), (0.116, y + 0.015), (0.150, y + 0.016), (h[0] + 0.019, h[1] + 0.009), (h[0] + 0.011, h[1] - 0.017), (h[0] - 0.017, h[1] - 0.018)], 1) * (sg, 1); [M.extrude(c, 0.0040, T(0, 0, h[2] + q * 0.0178 - 0.002), 'acier_noir', faces='Zz') for q in (-1, 1)]; M.tour([(0, -0.028), (0.0092, -0.027), (0.0092, 0.027), (0, 0.028)], 6, 'zingue', T(sg * h[0], h[1], h[2]), vif=30)
        M.extrude(trace([(-0.030, -0.036, 0.006), (0.030, -0.036, 0.006), (0.020, 0.026, 0.012), (-0.020, 0.026, 0.012)], 1), 0.0050, T(sg * 0.112 - 0.0025, PIVOT[1], PIVOT[2]) @ R((0, 1, 0), 90), 'acier_noir', faces='Zz'); M.tour([(0.0115, 0), (0.0115, 0.0060), (0, 0.0065)], 6, 'zingue', T(sg * 0.1150, PIVOT[1], PIVOT[2]) @ R((0, 1, 0), 90 * sg), vif=30)
        M.extrude(trace([(-0.022, -0.026, 0.004), (0.022, -0.026, 0.004), (0.016, 0.022, 0.010), (-0.016, 0.022, 0.010)], 1), 0.0045, repere(TETE_AR + V(sg * 0.0205 - 0.00225, 0.006, 0), (0, 0, -1), (0, 1, 0)), 'acier_noir', faces='Zz')
    t = TETE_AR; M.tube([(-0.104, t[1] + 0.026, t[2]), (0.104, t[1] + 0.026, t[2])], 0.0125, 6); M.tour([(0, -0.030), (0.0092, -0.029), (0.0092, 0.029), (0, 0.030)], 6, 'zingue', T(*t) @ VERS_X, vif=30); M.tube([(-0.104, 0.704, 0.838), (0.104, 0.704, 0.838)], 0.0110, 6); M.tube([(-0.080, 0.300, -0.768), (0.080, 0.300, -0.768)], 0.0110, 6); E.pose(M, loin=0.2)
    G = Galbe('xz', lambda x, z_: 0.2125 + np.clip(-0.730 - z_, 0, None) * 1.75 + np.clip(-0.700 - z_, 0, 0.030) ** 2 * 12, sens=-1); M = Maille('sabot', 0.6); M.decoupe(G, trace([(0, -0.838), (0.070, -0.838, 0.02), (0.086, -0.700, 0.05), (0.092, -0.420, 0.05), (0.124, -0.240, 0.05), (0.126, 0.110, 0.05), (0.110, 0.190, 0.02), (0, 0.190)], 1), 'alu_mat', pas=0.0, r=0.003, prof=0.014, axe=True, lignes=[lisse([(0, -0.728), (0.0838, -0.728)], 1)])
    for q in (0.026, 0.056): M.nervure(G.p(np.array([(q, -0.820), (q, -0.560)])), 0.010, 0.0032)
    for q in (-0.52, -0.30, 0.02): M.rainure(G.p(np.array([(0.0, q), (0.060, q)])), 0.026, 0.005, 0.7)
    M.vis(G.p(np.array([(0.060, -0.812), (0.066, -0.640), (0.100, -0.10), (0.095, 0.160)])), None, 0.0070, 'btr'); M.symetrie(); E.pose(M, loin=0.3)


def pare_chocs():
    M = Maille('pare_chocs', 1.0); r = 0.0135; M.tube(coude([(0.092, 0.300, -0.770), (0.118, 0.330, -0.850), (0.182, 0.440, -0.874), (0.196, 0.545, -0.877), (0, 0.545, -0.8765)], (0, 0.05, 0.08, 0.050, 0), 2), r, 7); M.tube([(0, 0.4300, -0.8720), (0.174, 0.4300, -0.8720)], 0.0110, 7)
    a, b = V(0.150, 0.545, -0.8765), V(0.150, 0.5060, -0.806); M.menu = True; M.tube([a, b], 0.0090, 6); patte(M, b, A._n(a - b), V(0, 1, 0.2), 0.038, 0.034); M.menu = False; M.extrude(trace([(-0.020, -0.030, 0.006), (0.020, -0.030, 0.006), (0.020, 0.030, 0.008), (-0.020, 0.030, 0.008)], 1), 0.005, T(0.0915, 0.312, -0.785) @ R((0, 1, 0), 90), 'acier_noir', faces='Zz')
    for p, q, w in ((V(0.170, 0.4300, -0.8720), (1, 0, 0), 0.0115), (a + (b - a) * 0.20, b - a, 0.0098)): soudure(M, p, np.array(q, float), w, 0.007)
    demi(M); K = Maille('pare_chocs_loin'); K.tube([(0.092, 0.300, -0.770), (0.130, 0.350, -0.858), (0.186, 0.460, -0.874), (0.190, 0.530, -0.877), (0.165, 0.545, -0.877), (0, 0.545, -0.8765)], r, 4); K.tube([(0, 0.43, -0.872), (0.174, 0.43, -0.872)], 0.012, 3); K.symetrie(); E.pose(M, loin=A.de_loin(K, M))


# ===================================================================== moteur, variateur, échappement
CYL = T(0, 0.4250, -0.0700) @ R((1, 0, 0), -90 - 25)            # le cylindre : z monte et penche vers l’avant


def moteur():
    """monocylindre refroidi par air : carter, sept ailettes, culasse, cache-culbuteurs, bougie, carburateur, boîte à air ; lanceur à ficelle à droite"""
    M = Maille('bloc', 0.75); M.boite((0.196, 0.186, 0.300), T(0, 0.3340, -0.030), 'moteur', ch=0.030); M.boite((0.150, 0.100, 0.130), T(0, 0.4300, 0.072) @ R((1, 0, 0), 14), 'moteur', ch=0.024, sans='z'); M.rainure([(0.0, 0.427, -0.150), (0.0, 0.427, 0.010)], 0.003, 0.0012, 0.6); g_ = T(0, 0.4300, 0.072) @ R((1, 0, 0), 14); q_ = [app(g_, (sx * 0.0755, y_, z_)) for sx in (1, -1) for y_, z_ in ((-0.030, -0.046), (0.032, -0.046), (0.032, 0.0), (0.032, 0.046), (-0.030, 0.046))]; M.vis(q_[:5], (1, 0, 0), 0.0052, 'six'); M.vis(q_[5:], (-1, 0, 0), 0.0052, 'six')
    for sx in (1, -1): M.rainure(app(g_, np.array([(sx * 0.0752, y_, z_) for y_, z_ in ((-0.042, -0.054), (0.040, -0.054), (0.040, 0.054), (-0.042, 0.054))])), 0.0022, 0.0012, 0.6, True); [M.nervure(app(g_, np.array([(sx * 0.0752, -0.020 + 0.018 * k, -0.034), (sx * 0.0752, -0.020 + 0.018 * k, 0.034)])), 0.0060, 0.0030) for k in range(3)]
    F_ = Maille(); F_.extrude(trace([(-0.074, -0.072, 0.020), (0.074, -0.072, 0.020), (0.074, 0.072, 0.020), (-0.074, 0.072, 0.020)], 1), 0.0062, None, 'alu', faces='Zz', dens=0.7); M.repete(F_, [CYL @ T(0, 0, 0.018 + k * 0.0152) for k in range(6)])
    H_ = Maille(); H_.extrude(trace([(-0.080, -0.066, 0.016), (0.080, -0.066, 0.016), (0.080, 0.066, 0.016), (-0.080, 0.066, 0.016)], 1), 0.0062, None, 'moteur', faces='Zz', dens=0.7); M.repete(H_, [CYL @ T(0, 0, 0.114 + k * 0.0150) for k in range(3)]); M.boite((0.106, 0.104, 0.150), CYL @ T(0, 0, 0.075), 'alu', ch=0.014, sans='zZ', dens=0.6)
    M.boite((0.104, 0.092, 0.034), CYL @ T(0, 0, 0.1690), 'fonte_noire', ch=0.016, effile=(0.94, 0.92), sans='z'); M.vis([app(CYL, (a * 0.040, b * 0.034, 0.186)) for a in (-1, 1) for b in (-1, 1)], None, 0.0050, 'six'); M.tour([(0.0170, 0), (0.0170, 0.011), (0, 0.0125)], 6, 'alu_usine', CYL @ T(0, -0.0455, 0.169) @ R((1, 0, 0), 90), vif=30)
    b = app(CYL, (0.076, 0.010, 0.140)); M.tour([(0.0080, 0), (0.0080, 0.012), (0.0100, 0.013), (0.0085, 0.040), (0.0050, 0.043)], 7, 'caoutchouc', viser(b, b + V(1, 0.45, 0.1)), vif=40, mats=['zingue', 'caoutchouc', 'caoutchouc', 'caoutchouc'], bande=True); M.tube(lisse([b + V(0.036, 0.018, 0.004), b + V(0.050, 0.055, 0.030), V(0.080, 0.665, -0.060), V(0.050, 0.700, -0.040)], 5), 0.0040, 4, 'caoutchouc')
    m = T(0.096, 0.3420, -0.070) @ VERS_X; M.tour([(0.0820, 0), (0.0800, 0.026), (0.0690, 0.040), (0.0330, 0.046), (0, 0.046)], 14, 'fonte_noire', m, vif=32)                                                                 # carter du lanceur : ouïes en étoile, poignée
    for t in range(0, 360, 30): M.rainure([app(m, (q * math.cos(rad(t)), q * math.sin(rad(t)), 0.0425 if q < 0.05 else 0.0405)) for q in (0.040, 0.064)], 0.0078, 0.0040, 0.9)
    M.vis([app(m, (0.0745 * math.cos(rad(a)), 0.0745 * math.sin(rad(a)), 0.034)) for a in range(30, 390, 60)], None, 0.0048, 'six'); q = V(0.134, 0.4180, -0.1080); M.tour([(0.0085, -0.010), (0.0085, 0.004), (0.0110, 0.006)], 7, 'noir', viser(q, q + V(0.5, 0.7, -0.35)), vif=40, bande=True); g = q + A._n(V(0.5, 0.7, -0.35)) * 0.014; M.tube([g - V(0, 0.010, 0.026), g + V(0, 0.010, 0.026)], 0.0068, 6, 'noir_lisse', bouts='df')
    M.boite((0.052, 0.078, 0.060), T(0.0, 0.5480, 0.022), 'alu_usine', ch=0.010); M.tour([(0.0240, 0), (0.0230, 0.022), (0, 0.027)], 9, 'alu_usine', T(0, 0.5120, 0.022) @ R((1, 0, 0), 90), vif=35); M.tube([app(CYL, (0, 0.060, 0.125)), V(0, 0.560, -0.030), V(0, 0.5520, 0.000)], 0.0220, 8, 'caoutchouc'); M.tube([(0, 0.5520, 0.048), (0, 0.5760, 0.082)], [0.026, 0.032], 8, 'caoutchouc')
    M.boite((0.184, 0.150, 0.178), T(0.0, 0.6000, 0.158), 'noir', ch=0.018); [M.nervure([(sx * 0.092, 0.545, 0.090 + 0.034 * k), (sx * 0.092, 0.655, 0.090 + 0.034 * k)], 0.010, 0.0032) for sx in (-1, 1) for k in range(5)]                                            # boîte à air, nervurée
    M.tube(lisse([(0.040, 0.455, 0.030), (0.072, 0.500, 0.034), (0.066, 0.560, 0.054), (0.050, 0.590, 0.074)], 3), 0.0070, 5, 'caoutchouc'); M.tube([V(*q) for q in ((0.084, 0.616, -0.336), (0.078, 0.6655, -0.196), (0.089, 0.646, -0.050), (0.086, 0.560, 0.040), (0.081, 0.470, 0.086), (0.080, 0.400, 0.150))], 0.0062, 5, 'caoutchouc'); M.tube([V(*q) for q in ((-0.084, 0.618, -0.336), (-0.080, 0.6690, -0.196), (-0.086, 0.622, -0.060), (-0.060, 0.542, 0.000), (-0.030, 0.520, 0.020))], 0.0036, 4, 'caoutchouc')      # reniflard, faisceau, câble des gaz
    K = Maille('bloc_loin'); K.boite((0.190, 0.186, 0.300), T(0, 0.334, -0.030), 'moteur', effile=(1, 0.8)); K.boite((0.150, 0.140, 0.180), CYL @ T(0, 0, 0.09), 'moteur', sans='z'); E.pose(M, loin=A.de_loin(K, M))
    # variateur, à gauche : carter allongé, nervuré ; sa prise d’air monte à la boîte à air, derrière le carburateur
    M = Maille('variateur', 0.85); a, b = (-0.062, 0.3440), (0.100, 0.3480); r0, r1 = 0.080, 0.084; w = np.concatenate([np.column_stack([q[0] + r * np.cos(t), q[1] + r * np.sin(t)]) for q, r, t in ((a, r0, np.linspace(rad(95), rad(265), 8)), (b, r1, np.linspace(rad(-85), rad(85), 9)))]); ct = np.mean([a, b], 0)
    B = [np.column_stack([np.full(len(w), -x), ct[1] + (w[:, 1] - ct[1]) * k, ct[0] + (w[:, 0] - ct[0]) * k]) for k, x in ((1.0, 0.096), (1.0, 0.138), (0.970, 0.144), (0.88, 0.158), (0.72, 0.164))]; M.anneaux(B, 'fonte_noire', vif=60, bouts='f'); M.vis((B[2] * 0.5 + B[3] * 0.5)[::2], (-1, 0, 0), 0.0050, 'six')
    for (z_, y_), r in ((a, 0.050), (b, 0.054)): [M.nervure([(-0.164, y_ + 0.016 * math.sin(rad(t)), z_ + 0.016 * math.cos(rad(t))), (-0.160, y_ + r * math.sin(rad(t)), z_ + r * math.cos(rad(t)))], 0.0058, 0.0026) for t in range(0, 360, 30)]
    M.rainure([(-0.117, q[1], q[2]) for q in B[0]], 0.0024, 0.0012, 0.7, True); P = lisse([(-0.122, 0.4180, 0.112), (-0.128, 0.4900, 0.114), (-0.122, 0.5500, 0.108), (-0.090, 0.6050, 0.112)], 4); M.tube(P, 0.0220, 8, 'caoutchouc')
    for q in np.linspace(0.6, len(P) - 1.7, 9): i = int(q); c = P[i] + (P[i + 1] - P[i]) * (q - i); M.rainure(rond(viser(c, c + P[i + 1] - P[i]), 0.0220), 0.0060, 0.0024, 0.35, True)                                                                   # gaine annelée
    E.pose(M)


def echappement():
    """collecteur patiné par la chaleur, écran perforé contre la jambe, silencieux court sous l’aile droite"""
    P = lisse([app(CYL, (0.0, -0.062, 0.128)), V(0.022, 0.4860, -0.238), V(0.082, 0.4560, -0.262), V(0.134, 0.4400, -0.205), V(0.1520, 0.4420, -0.090), V(0.1520, 0.4600, 0.080), V(0.1520, 0.4920, 0.235), V(0.1680, 0.5220, 0.360), V(0.1830, 0.5380, 0.440)], 14); M = Maille('echappement', 0.9); M.tube(P, 0.0165, 7, 'inox')
    def patine(Z): A.chauffe(Z, np.clip((Z.P[:, 2] + 0.26) / 0.62, 0, 1), Z.P[:, 2] < 0.440)
    M.peinture = patine; soudure(M, P[1], P[2] - P[0], 0.0170, 0.007); m = viser(V(0.1830, 0.5380, 0.432), V(0.1880, 0.5560, 0.780)); M.tour([(0.0190, 0.0), (0.0400, 0.028), (0.0460, 0.042), (0.0460, 0.300), (0.0410, 0.313), (0.0185, 0.318), (0.0180, 0.352), (0.0135, 0.353), (0.0135, 0.322)], 14, 'pot', m, vif=32, mats=['inox', 'inox', 'pot', 'alu_usine', 'alu_usine', 'inox', 'inox', 'noir_mat'], bande=True)
    for q in (0.055, 0.288): M.nervure(rond(m, 0.0462, q), 0.012, 0.0018, True)
    K = Maille('echappement_loin'); K.tube([P[3], V(0.152, 0.460, 0.080), V(0.183, 0.538, 0.440)], 0.020, 3, 'inox'); K.tour([(0.044, 0.030), (0.044, 0.305), (0.018, 0.318), (0, 0.330)], 6, 'pot', m, vif=32, mats=['pot', 'alu_usine', 'noir_mat']); E.pose(M, loin=A.de_loin(K, M))
    M = Maille('pare_chaleur', 1.1); P = lisse([(0.1530, 0.4430, -0.080), (0.1530, 0.4600, 0.080), (0.1530, 0.4890, 0.222)], 4); N = Nappe([[p + (np.cos(a) * 0.0240, np.sin(a) * 0.0240, 0) for p in P] for a in np.radians((-60, -20, 25, 72))]); M.nappe(N, 1, 1, 'acier_noir', bords='azdf', r=0.0015, prof=0.004, inverse=True); [M.rainure(N.points(np.linspace(0.9, 2.1, 6), [k])[:, 0], 0.0070, 0.003, 0.9) for k in np.linspace(0.35, 3.65, 10)]; E.pose(M)


# ===================================================================== poste de pilotage
AX = A._n(V(0.988, 0, 0.156)); BOUT = V(*F['mains']) + AX * 0.0625          # la poignée : sa direction, son bout


def poste():
    g = 'guidon'; po = lambda d: BOUT + AX * d; yb = 0.980; zb = -0.2522; M = Maille('cintre', 1.0); P = coude([(0, yb, zb), (0.066, yb, zb), tuple(po(-0.240)), tuple(BOUT)], (0, 0.045, 0.05, 0), 3); M.tube(P, 0.0112, 8, bouts='f'); demi(M); E.pose(M, g)
    M = Maille('poignee', 1.8); m = viser(po(-0.126), BOUT); M.tour([(0.0112, 0), (0.0215, 0.001), (0.0215, 0.005), (0.0162, 0.009), (0.0162, 0.120), (0.0185, 0.124), (0.0145, 0.129), (0, 0.130)], 9, 'caoutchouc', m, vif=45, bande=True); [M.rainure(rond(m, 0.0164, 0.0135 + k * 0.0070), 0.0026, 0.0013, 0.5, True) for k in range(15)]; E.paire(M, g)
    # leviers, commodo, gâchette au pouce
    M = Maille('levier', 1.3); c = po(-0.160); a = c + V(0.004, 0, -0.032); M.tour([(0.0112, -0.0115), (0.0175, -0.0105), (0.0175, 0.0105), (0.0112, 0.0115)], 8, 'acier_noir', viser(c, c + AX), vif=50, bande=True); M.boite((0.030, 0.022, 0.034), repere(c + V(0.003, 0.004, -0.026), AX, (0, 1, 0)), 'acier_noir', ch=0.005)
    m = repere(c + V(0.000, 0.012, -0.029), AX, (0, 0, -1)); M.extrude(trace([(-0.019, -0.014, 0.006), (0.024, -0.014, 0.006), (0.024, 0.013, 0.007), (-0.019, 0.013, 0.007)], 1), 0.022, m, 'noir', ch=0.0025, effile=(0.96, 0.94), vif=50); b = po(-0.006) + V(0, -0.004, -0.044)
    M.tube(lisse([a, a + V(0.028, 0.0, -0.018), po(-0.082) + V(0, -0.004, -0.055), po(-0.030) + V(0, -0.005, -0.053), b], 5), [0.0064, 0.0062, 0.0060, 0.0060, 0.0055, 0.0050], 6, 'alu_mat', haut=(0, 0, 1)); M.tour([(0.0035, -0.0050), (0.0064, -0.0018), (0.0064, 0.0025), (0, 0.0068)], 7, 'alu_mat', viser(b, b + V(1, 0.0, 0.35)), vif=80, bande=True)
    M.tube(lisse([c + V(-0.012, 0.004, -0.021), c + V(-0.046, -0.006, -0.052), (0.080, 0.972, -0.300), (0.036, 0.915, -0.300), (0.020, 0.868, -0.300)], 6), 0.0040, 4, 'caoutchouc'); E.paire(M, g)
    M = Maille('gachette', 1.9); c = po(-0.1480); k_ = trace([(-0.023, -0.024, 0.013), (0.019, -0.025, 0.011), (0.020, 0.020, 0.010), (-0.022, 0.021, 0.014)], 2); m = repere(c, AX, (0, 1, 0)); q = viser(c - AX * 0.021, c + AX); M.extrude(k_, 0.038, q, 'noir', ch=0.0035, faces='Zz', effile=(0.94, 0.94), vif=50); M.rainure(app(q, np.column_stack([k_, np.full(len(k_), 0.018)])), 0.0022, 0.0012, 0.6, True)
    M.tube([app(m, (0.010, -0.019, 0.010)), app(m, (0.016, -0.021, 0.028)), app(m, (0.0245, -0.022, 0.042))], [0.0062, 0.0080, 0.0088], 6, 'noir_lisse', bouts='f', plat=0.55, haut=AX); E.pose(M, g)
    M = Maille('commodo', 1.7); cg, ag = c * V(-1, 1, 1), AX * V(-1, 1, 1); m = MIROIR @ m @ MIROIR; k_ = trace([(-0.022, -0.026, 0.012), (0.022, -0.026, 0.013), (0.022, 0.022, 0.013), (-0.022, 0.022, 0.010)], 2); q = viser(cg - ag * 0.022, cg + ag); M.extrude(k_, 0.044, q, 'noir', ch=0.0035, faces='Zz', effile=(0.95, 0.95), vif=50); M.rainure(app(q, np.column_stack([k_, np.full(len(k_), 0.020)])), 0.0022, 0.0012, 0.6, True)
    for u, v, w, h, k in ((-0.010, 0.011, 0.013, 0.010, 'rouge_mat'), (0.010, 0.011, 0.014, 0.010, 'noir_lisse'), (0.0, -0.008, 0.028, 0.010, 'noir_lisse')): M.boite((w, h, 0.008), m @ T(u, v, 0.0255), k, sans='z', effile=(0.85, 0.8))
    E.pose(M, g)
    # protège-mains : petite coque teintée, bride au cintre, patte au bout
    q = [((0.196, 0.997, 1.022), -0.2830), ((0.222, 0.990, 1.036), -0.3010), ((0.268, 0.981, 1.054), -0.3160), ((0.322, 0.977, 1.062), -0.3170), ((0.372, 0.978, 1.058), -0.2990), ((0.408, 0.986, 1.047), -0.2650), ((0.424, 1.000, 1.033), -0.2230)]; w = np.array([z_ for _, z_ in q]); L = np.array([a for a, _ in q]); tg = np.gradient(np.column_stack([L[:, 0], w]), axis=0); nn = A._nn(np.column_stack([tg[:, 1], 0 * w, -tg[:, 0]])); nn = nn * np.sign((nn * V(0.25, 0, -1)).sum(1))[:, None]
    G = [[V(a[0], a[1] + (a[2] - a[1]) * t, zz) + n_ * dn for a, zz, n_ in zip(L, w, nn)] for t, dn in ((0, -0.003), (0.30, 0.0055), (0.68, 0.0060), (1, -0.004))]
    M = Maille('protege_main', 1.15); N = Nappe(G); M.nappe(N, 1, [1, 1, 1, 1, 1, 1], 'livree', bords='azdf', r={'a': 0.003, 'z': 0.003}, prof=0.0070, ep=0.0045, dos='noir', lache=(1, 1), inverse=True); M.vis([N.en(1.5, 0.75)[0], N.en(1.5, 5.45)[0]], None, 0.006, 'btr'); [M.rainure(N.points(np.linspace(0.95, 2.05, 10), [k])[:, 0], 0.0075, 0.0035, 0.95) for k in (2.70, 3.02, 3.34)]; M.rainure(N.ligne(0.42, 0.3, 5.7, 50), 0.0032, 0.0012, 0.3); M.peinture = vecu
    dedans = lambda k, d: (lambda p, n: p - n * (np.sign(n @ V(0.25, 0, -1)) * d))(*N.en(1.5, k)); M.tube([dedans(4.85, 0.0074), dedans(5.55, 0.0098), V(0.4180, 1.0230, -0.1960), BOUT + AX * 0.003], [0.0110, 0.0100, 0.0115, 0.0115], 4, 'alu_satine', plat=0.20, haut=(0, 0.2, 1), a0=45); M.tour([(0.0078, 0), (0.0078, 0.0058), (0, 0.0062)], 6, 'zingue', viser(BOUT, BOUT + AX), vif=30)
    a = dedans(0.80, 0.0095); r_ = po(-0.206); M.tube([a, (a + r_) / 2 + V(-0.004, 0.002, 0.0), r_ + V(0, 0, -0.012)], 0.0066, 6, 'acier_noir', plat=0.7); M.tour([(0.0112, -0.0085), (0.0162, -0.0080), (0.0162, 0.0080), (0.0112, 0.0085)], 6, 'acier_noir', viser(r_, r_ + AX), vif=40, bande=True); E.paire(M, g)
    # colonne, té, pontets, compteur rond
    M = Maille('colonne', 0.8); M.tube([COL - DIR * 0.660, COL - DIR * 0.014], 0.0130, 8); M.extrude(rectangle(0.098, 0.048, 0.008, 1), 0.016, viser(COL - DIR * 0.018, COL + DIR, (0, 0, -1)), 'alu', ch=0.002)
    for sx in (-1, 1): m = viser(V(sx * 0.032, yb, zb), V(sx * 0.032, yb, zb) + DIR, (0, 0, -1)); M.boite((0.024, 0.040, 0.034), m, 'alu', ch=0.004); M.vis([app(m, (0, 0.0135, 0.017)), app(m, (0, -0.0135, 0.017))], DIR, 0.0040, 'btr'); [M.rainure(app(m, np.array([(o * 0.0121, -0.020, 0.0), (o * 0.0121, 0.020, 0.0)])), 0.0018, 0.0014, 0.8) for o in (-1, 1)]
    b = COL - DIR * 0.652; M.extrude(trace([(-0.040, 0.080, 0.01), (0.040, 0.080, 0.01), (0.022, -0.018, 0.02), (-0.022, -0.018, 0.02)], 1), 0.009, viser(b, b + DIR, V(0, -0.2, 1)), 'acier_noir', faces='Zz'); E.pose(M, g, loin=A.tube_loin(M, [COL - DIR * 0.30, COL + DIR * 0.02], 0.018))
    n = A._n(V(0, 0.80, 0.60)); c = V(0, 1.0625, -0.2890); m = repere(c, (1, 0, 0), np.cross(n, (1, 0, 0))); M = Maille('compteur', 1.8)                          # z sort vers le pilote
    M.tour([(0.0200, -0.0400), (0.0440, -0.0310), (0.0535, -0.0060), (0.0535, 0.0060), (0.0500, 0.0085), (0.0465, 0.0040)], 19, 'noir', m, vif=45, mats=['noir', 'noir', 'noir', 'chrome', 'chrome']); M.tour([(0.0465, 0.0040), (0, 0.0040)], 19, 'noir_lisse', m)
    M.extrude(trace([(-0.0355, -0.0225, 0.004), (0.0355, -0.0225, 0.004), (0.0355, 0.0225, 0.004), (-0.0355, 0.0225, 0.004)], 1), 0.0010, m @ T(0, 0, 0.0040), 'noir_lisse', dessus='ecran'); ecran(M, m @ T(0, 0, 0.0050)); cadran(M, m @ T(0, 0, 0.0042)); M.tube([app(m, (0, -0.030, -0.030)), V(0, yb + 0.012, zb - 0.004)], 0.0110, 6, 'acier_noir'); E.pose(M, g)


def cadran(M, m):
    """graduations peintes autour de la fenêtre du compteur"""
    def f(a, b): r, t = np.hypot(a, b), np.degrees(np.arctan2(b, a)) % 10; gros = np.abs(((np.degrees(np.arctan2(b, a)) + 15) % 30) - 15) < 2.0; return dict(col=(206, 206, 200), op=1.0 * ((np.abs(t - 5) > 4.2) & (r > 0.0415) & (r < 0.0445) | gros & (r > 0.0385) & (r < 0.0445)) * (np.maximum(np.abs(a) - 0.0365, np.abs(b) - 0.0235) > 0))
    M.motif(m, 0.096, 0.096, f, 0.002)


def ecran(M, m):
    """afficheur : vitesse à l’arrêt, compte-tours, jauge ; le jeu peut poser le sien par-dessus (meta.ecran)"""
    import cv2
    im = np.zeros((280, 448, 4), np.uint8); im[..., 3] = 255; im[..., :3] = (9, 16, 20)
    def met(t, x, y, h, c, g=1.0): q = A.ecrire(t, h, g, 0.0, c); a = q[..., 3:] / 255.0; r = im[y:y + q.shape[0], x:x + q.shape[1], :3]; r[:] = r * (1 - a) + np.array(c) * a
    for k in range(22): c = (206, 226, 232) if k < 4 else (56, 72, 78) if k < 18 else (118, 38, 30); cv2.rectangle(im, (28 + k * 18, 24), (39 + k * 18, 48), (*c, 255), -1)
    met('0', 176, 78, 112, (226, 240, 244), 0.9); met('KM/H', 270, 150, 32, (150, 172, 180), 0.9); met('N', 52, 110, 64, (240, 196, 90)); met('0008.2', 256, 226, 28, (150, 172, 180), 0.9)
    for k in range(6): cv2.rectangle(im, (32 + k * 22, 230), (48 + k * 22, 252), ((206, 226, 232) if k < 5 else (56, 72, 78)) + (255,), -1)
    M.autocollant(m, 0.0660, 0.0660 * 280 / 448, im, epais=0.003, relief=0.0, rug=0.36); c = app(m, (0, 0, 0)); E.meta['ecran'] = {'piece': 'guidon', 'centre': A._l(c), 'droite': A._l(m[:3, 0] * 0.0330), 'haut': A._l(m[:3, 1] * 0.0206)}


def commandes():
    """levier de marche, dans sa coulisse gravée AV N AR, à gauche de la colonne"""
    M = Maille('selecteur', 1.7); p, n = sur(console.N, 0.086, -0.250); p, n = p * (-1, 1, 1), n * (-1, 1, 1); m = repere(p + n * 0.0004, (0, 0, -1), np.cross(n, (0, 0, -1))); M.extrude(trace([(-0.040, -0.017, 0.006), (0.040, -0.017, 0.006), (0.040, 0.017, 0.006), (-0.040, 0.017, 0.006)], 2), 0.0030, m, 'noir_lisse', vif=60); M.rainure([app(m, (q, 0.0060, 0.0030)) for q in (-0.030, 0.030)], 0.0080, 0.0040, 1.0)
    for t, a in (('AR', -0.026), ('N', 0.0), ('AV', 0.026)): t = A.ecrire(t, 56, 1.2, 0, (214, 214, 210)); M.autocollant(m @ T(a, -0.0075, 0.0030) @ R((0, 0, 1), -90), 0.0078 * t.shape[1] / 56, 0.0078, t, epais=0.004, relief=0.0)
    a = app(m, (0.0, 0.0060, 0.0)); b = a + n * 0.052 + V(-0.010, 0.026, 0.004); M.tube(lisse([a, a + n * 0.024 + V(0, 0.004, 0), b], 2), 0.0046, 6, 'zingue'); d = A._n(b - a); M.tour([(0.0070, -0.012), (0.0145, 0.003), (0.0115, 0.0125), (0, 0.0155)], 9, 'noir_lisse', viser(b, b + d), vif=75, bande=True); E.pose(M)


def reperes():
    E.repere('mainD', F['mains'], True); E.repere('piedD', F['pieds'], True); E.repere('assise', F['assise']); E.repere('oeil', (0, 1.52, 0.10)); E.repere('phareD', (0.030, PH[1], PH[2] - 0.020), True); E.repere('feuD', plage.feu, True); E.repere('echappement', (0.1885, 0.5575, 0.790))


roues(); train_avant(); pont_arriere(); combine('ar', TETE_AR, PIED_AR, 'brasAr', (1, 0, 0), (1, 0, 0), False); cadre(); moteur(); echappement(); coques(); passages(); facade(); phare(); console(); reservoir(); selle(); caches(); plage(); porte_bagages(); marchepieds(); pare_chocs(); commandes(); poste(); collants(); reperes()

for M in E.moules():                                              # creux où l’on doit voir la mécanique : l’ombre cuite ne descend pas au noir
    M.ao_min = max(M.ao_min, dict(passageAv=0.26, passageAr=0.26, joueAv=0.26, joueAr=0.26, cadre=0.24, chapes=0.24, pont=0.24, bloc=0.22, variateur=0.20, echappement=0.20).get(M.nom, 0.0))

if __name__ == '__main__':
    A.etapes(E)
