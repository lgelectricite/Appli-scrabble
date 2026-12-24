"""
Crampons — le « Sanglier 700 », quad utilitaire 4×4 : dessin original, cotes du § 5.2 de docs/JEU-QUAD.md.

    python sanglier.py geo | esq … | tout | moteur … | photo … | planche          (voir l’en-tête d’atelier.py)

Le côté droit est modelé, le gauche est son reflet ; seuls le variateur (à gauche), l’échappement (à droite) et les commandes diffèrent.
"""
import math, sys
import numpy as np
import atelier as A
from atelier import Maille, Nappe, Galbe, T, R, Ech, MIROIR, app, viser, repere, lisse, coude, trace, rectangle, cercle, VERS_X, rad

F = A.FICHES['sanglier']
E = A.Engin('sanglier', F)
ZAV, ZAR = F['ess']; YA = F['axe'][0]
V = lambda *a: np.array(a, float)

# ===================================================================== trains
DIR = A._n(V(0, 1.08, -0.265) - V(0, 0.41, -0.536))             # axe de la colonne de direction
COL = V(0, 1.08, -0.265)
BRAS = {'av': dict(z=ZAV, s=-1, x=F['vx'][0], b=((0.115, 0.322), (0.420, 0.232)), h=((0.150, 0.484), (0.392, 0.412)), kp=0.4066, at=-0.168),
        'ar': dict(z=ZAR, s=-1, x=F['vx'][1], b=((0.115, 0.322), (0.398, 0.232)), h=((0.150, 0.478), (0.370, 0.410)), kp=0.3846, at=-0.208)}


def conge(a, r, b, d):
    """une arête r d’un filet (rang de points) devient deux rangs, à la distance d de part et d’autre : un congé, sans pli vif"""
    a, r, b = (np.asarray(q, float) for q in (a, r, b)); m = lambda q: np.minimum(d, 0.45 * np.linalg.norm(q - r, axis=1))[:, None]; return r + A._nn(a - r) * m(a), r + A._nn(b - r) * m(b)


def sur(N, x, z, r0=0.0, r1=None):
    """point et normale d’une nappe à l’aplomb de (x, z), normale vers le haut : pour y poser un pied, une vis"""
    qr, qk = np.linspace(r0, N.nr - 1 if r1 is None else r1, 61), np.linspace(0, N.nk - 1, 121); P = N.points(qr, qk); d = np.hypot(P[..., 0] - x, P[..., 2] - z); i, k = np.unravel_index(d.argmin(), d.shape); p, n = N.en(qr[i], qk[k]); return V(x, p[1], z), n if n[1] > 0 else -n


HT = 0.050                                                       # de l’attache haute de l’amortisseur à la portée du ressort


TETE = {'av': V(0.194, 0.770, ZAV - 0.004), 'ar': V(0.168, 0.7757, ZAR - 0.024)}


DISQUE = {'av': -0.032, 'ar': -0.044}                            # plan du disque, depuis le milieu de la roue


def trains():
    for e in ('av', 'ar'):
        q = BRAS[e]; z, i = q['z'], 0 if e == 'av' else 1; l, r = F['l'][i], F['r'][i]; lj, fj = (0.150, 0.040) if e == 'av' else (0.190, 0.052); c = V(q['x'], YA, z)
        zb = (z - 0.130, z + 0.120); zh = (z - 0.165, z + 0.095)
        # roue : pneu, jante, disque et sa cloche
        E.paire_piece('moyeu_%s*' % e, pivot=(q['kp'], YA, z), axe=V(q['h'][1][0] - q['b'][1][0], q['h'][1][1] - q['b'][1][1], 0) if e == 'av' else (0, 1, 0))
        E.paire_piece('roue_%s*' % e, 'moyeu_%s*' % e, pivot=c, axe=(1, 0, 0))
        P = A.pneu(r, l, F['jante'], lj, nom='pneu_' + e); J = A.jante(F['jante'], lj, face=fj, n=30, nom='jante_' + e); xd = DISQUE[e]; A.disque(J, xd, 0.094, n=14); J.tour([(0.032, xd - 0.016), (0.058, xd + 0.001), (0.036, xd + 0.018)], 10, 'acier_noir', VERS_X, vif=30, bande=True)
        if e == 'av': trains.P, trains.J = P, J
        else: P.calque(trains.P); J.calque(trains.J)
        E.paire_pneu(P, 'roue_%s*' % e, T(*c), A.pneu_loin(trains.P, r, l, F['jante'])); E.paire(J, 'roue_%s*' % e, T(*c), A.jante_loin(trains.J, F['jante'], lj, face=fj))
        # bras
        ro, rh = V(q['b'][1][0], q['b'][1][1], z), V(q['h'][1][0], q['h'][1][1], z); at = V(q['x'] + q['at'], 0.318, z - (0.034 if e == 'av' else 0.047)); hp = TETE[e]
        E.paire_piece('triBas_%s*' % e, pivot=(q['b'][0][0], q['b'][0][1], z), axe=(0, 0, 1), bout=ro, sur='moyeu_%s*' % e); E.paire_piece('triHaut_%s*' % e, pivot=(q['h'][0][0], q['h'][0][1], z), axe=(0, 0, 1), bout=rh, sur='moyeu_%s*' % e)
        E.paire(A.triangle((*q['b'][0], zb[0]), (*q['b'][0], zb[1]), ro, 0.0130, 0.026, n=6, patte=at, nom='triBas_' + e), 'triBas_%s*' % e)
        E.paire(A.triangle((*q['h'][0], zh[0]), (*q['h'][0], zh[1]), rh, 0.0110, 0.006, n=5, palier=0.038, nom='triHaut_' + e), 'triHaut_%s*' % e)
        M = Maille('durite_' + e, 0.8); M.tube(lisse([V(q['h'][0][0] - 0.030, q['h'][0][1] + 0.052, z + 0.040), V(q['h'][0][0] + 0.060, q['h'][0][1] + 0.024, z + 0.044), rh + V(-0.075, 0.018, 0.030), rh + V(-0.016, -0.004, 0.046)], 6), 0.0045, 4, 'caoutchouc'); E.paire(M, 'triHaut_%s*' % e)
        # combiné
        L = float(np.linalg.norm(at - hp)); H, B, S, h = A.amortisseur(L, haut=HT); m = viser(hp, at, (0, 0, 1)); u = A._n(at - hp); a0, a1 = hp + u * HT, hp + u * (HT + h)
        E.paire_piece('amortoHaut_%s*' % e, pivot=hp, axe=(0, 0, 1), bout=at, sur='triBas_%s*' % e); E.paire_piece('amortoBas_%s*' % e, 'triBas_%s*' % e, pivot=at, axe=(0, 0, 1), bout=hp, sur='caisse')
        E.paire_piece('ressort_%s*' % e, 'amortoHaut_%s*' % e, pivot=a0, axe=(0, 0, 1), bout=a1, sur='amortoBas_%s*' % e, etire=True)
        if e == 'av': trains.A = (H, B, S); trains.L = L
        if abs(L - trains.L) > 0.001: raise ValueError('amortisseurs de longueurs différentes : %.4f et %.4f' % (trains.L, L))
        H, B, S = trains.A; K = Maille('amorto_loin'); K.tube([(0, 0, 0.010), (0, 0, L * 0.555)], 0.0195, 3, 'alu'); E.paire(H, 'amortoHaut_%s*' % e, m, A.de_loin(K, H)); E.paire(B, 'amortoBas_%s*' % e, m, 0)
        K = Maille('ressort_loin'); [K.tube([(0, 0, h * q - 0.008), (0, 0, h * q + 0.008)], 0.031, 3, 'ressort') for q in (0.17, 0.50, 0.83)]; E.paire(S, 'ressort_%s*' % e, m @ T(0, 0, HT), A.de_loin(K, S))
        # demi-arbre
        a, b = V(0.100, 0.374, z), V(q['kp'] - 0.006, YA, z); E.paire_piece('cardan_%s*' % e, pivot=a, axe=(1, 0, 0), bout=b, sur='moyeu_%s*' % e, etire=True)
        E.paire(A.cardan(a, b, n=6, nom='cardan_' + e), 'cardan_%s*' % e)
        E.paire(fusee(e, q, ro, rh, c), 'moyeu_%s*' % e)
        # barre antiroulis : levier entre la barre et une biellette tenue par le bras
        s = -1 if e == 'av' else 1; yb, zb_ = 0.402, z + s * 0.192; p0, p1 = V(0.146, yb, zb_), V(0.216, 0.366, z + s * 0.085)
        E.paire_piece('antiroulis_%s*' % e, pivot=p0, axe=(1, 0, 0), bout=p1, sur='triBas_%s*' % e, etire=True); M = Maille('levier_' + e, 0.8); M.tube([p0 - V(0.010, 0, 0), p0 + V(0.012, -0.001, -s * 0.004), p0 + V(0.024, -0.004, -s * 0.020), p1 + V(0, 0, s * 0.010), p1 - V(0, 0, s * 0.012)], 0.0078, 5, bouts='f'); E.paire(M, 'antiroulis_%s*' % e)
        M = Maille('lien_' + e, 0.8); M.tube([p1 + V(0.006, 0.010, 0), p1 + V(0.010, -0.052, 0)], 0.0055, 5, 'zingue'); M.tour([(0.0105, -0.010), (0.0105, 0.010), (0, 0.011)], 6, 'caoutchouc', viser(p1 + V(0.004, 0, 0), p1 + V(1, 0, 0))); E.paire(M, 'triBas_%s*' % e)
        M = Maille('barre_' + e, 0.7); M.tube([V(-0.146, yb, zb_), V(0.146, yb, zb_)], 0.0085, 6)
        for sg in (-1, 1): M.tour([(0.0085, -0.0155), (0.0185, -0.0135), (0.0185, 0.0135), (0.0085, 0.0155)], 7, 'caoutchouc', T(sg * 0.104, yb, zb_) @ VERS_X, vif=40, bande=True)   # silentblocs
        E.pose(M)
    # direction
    E.piece('guidon', pivot=COL, axe=DIR); a, b = V(0.030, 0.405, -0.438), V(0.388, 0.338, -0.532); E.paire_piece('biellette_av*', 'guidon', pivot=a, axe=(0, 1, 0), bout=b, sur='moyeu_av*', etire=True)
    E.paire(A.biellette(a, b), 'biellette_av*'); E.meta['cinematique'] = {e: A.cinematique(E, e) for e in ('av', 'ar')}


def fusee(e, q, ro, rh, c):
    """porte-moyeu coulé entre les deux rotules, étrier de frein, bras de direction"""
    M = Maille('fusee_' + e, 0.8); z = q['z']; k = q['kp']; xd = c[0] + DISQUE[e]
    M.tour([(0.030, -0.030), (0.040, -0.022), (0.040, 0.016), (0.030, 0.022), (0.030, xd - k - 0.012)], 9, 'alu', T(k, YA, z) @ VERS_X, vif=35)
    for p in (ro, rh): M.boite((0.036, 0.030, abs(p[1] - YA) + 0.004), viser(V(k + 0.004, YA, z), p + V(0.006, 0, 0), (0, 0, 1)) @ T(0, 0, abs(p[1] - YA) / 2 + 0.004), 'alu', effile=(0.72, 0.8), sans='z')
    s = 1 if e == 'av' else -1                                                                  # étrier à cheval sur le disque
    m = T(xd, YA, z) @ R((1, 0, 0), 38 * s) @ T(0, 0.079, 0); M.boite((0.044, 0.042, 0.076), m, 'acier_noir', effile=(0.9, 0.9), ch=0.007); M.boite((0.024, 0.030, 0.054), m @ T(-0.030, -0.002, 0), 'alu', effile=(0.85, 0.85)); M.vis([app(m, (0.004, 0.0215, q_)) for q_ in (-0.022, 0.022)], None, 0.0052, 'six')
    if e == 'av': b = V(0.388, 0.338, -0.532); M.tube([V(k - 0.002, YA - 0.006, z + 0.026), V(0.392, 0.322, z + 0.075), b - V(0, 0.018, 0)], [0.013, 0.010, 0.0085], 6, 'alu', plat=0.7)
    return M


# ===================================================================== cadre
def cadre():
    M = Maille('longerons', 0.5); r = 0.0150
    M.tube(coude([(0.108, 0.420, -0.900), (0.112, 0.322, -0.800), (0.115, 0.318, -0.400), (0.150, 0.316, -0.240), (0.150, 0.316, 0.240), (0.115, 0.318, 0.400), (0.115, 0.322, 0.860)], 0.10, 1), r, 5, bouts='f')
    M.tube(coude([(0.115, 0.322, -0.800), (0.138, 0.560, -0.790), (0.140, 0.780, -0.755), (0.135, 0.805, -0.440), (0.128, 0.765, -0.100), (0.128, 0.765, 0.320), (0.130, 0.794, 0.860)], 0.07, 1), 0.0130, 5)
    M.tube([(0.112, 0.322, -0.520), (0.142, 0.560, -0.545), (0.139, 0.793, -0.580)], 0.0120, 6); M.tube([(0.150, 0.320, -0.230), (0.146, 0.560, -0.330), (0.135, 0.795, -0.420)], 0.0130, 6)
    M.tube([(0.150, 0.320, 0.235), (0.140, 0.560, 0.380), (0.129, 0.768, 0.440)], 0.0130, 6); M.tube([(0.113, 0.322, 0.500), (0.142, 0.560, 0.480)], 0.0110, 6); M.tube([(0.115, 0.322, 0.800), (0.138, 0.560, 0.790), (0.130, 0.790, 0.830)], 0.0120, 6)
    E.paire(M, loin=0.4)
    M = Maille('traverses', 0.6)                                                                # tours d’amortisseurs : une traverse, deux chapes de tôle, l’axe
    for e in ('av', 'ar'):
        h = TETE[e]; y = h[1] + 0.026; M.tube([(-0.150, y, h[2]), (0.150, y, h[2])], 0.0130, 6, bouts='df')
        for sg in (-1, 1):
            c = trace([(0.112, y - 0.030), (0.118, y + 0.017), (0.152, y + 0.019), (h[0] + 0.020, h[1] + 0.010), (h[0] + 0.012, h[1] - 0.018), (h[0] - 0.018, h[1] - 0.019)], 1) * (sg, 1)
            for zz in (-1, 1): M.extrude(c, 0.0040, T(0, 0, h[2] + zz * 0.0180 - 0.002), 'acier_noir', faces='Zz')
            M.tour([(0, -0.030), (0.0095, -0.029), (0.0095, 0.029), (0, 0.030)], 6, 'zingue', T(sg * h[0], h[1], h[2]), vif=30)
    E.pose(M, loin=0.5)
    M = Maille('ponts', 0.65)                                                                    # carters de différentiels, le même devant et derrière
    M.tour([(0.034, -0.092), (0.046, -0.088), (0.050, -0.040), (0.079, -0.024), (0.079, 0.022), (0.052, 0.034), (0.046, 0.088), (0.034, 0.092)], 14, 'moteur', T(0, 0.378, 0) @ VERS_X, vif=32, bande=True)
    M.tour([(0.052, 0.0), (0.044, 0.060), (0.028, 0.085), (0.024, 0.150)], 8, 'moteur', viser((0.012, 0.382, -0.050), (0.012, 0.386, -0.4)), vif=32, bande=True)
    for a in range(0, 360, 45): c, s = math.cos(rad(a)), math.sin(rad(a)); M.nervure([(x, 0.378 + r_ * c, r_ * s) for x, r_ in ((0.030, 0.060), (0.045, 0.049), (0.080, 0.0465))], 0.007, 0.0035); M.nervure([(x, 0.378 + r_ * c, r_ * s) for x, r_ in ((-0.032, 0.066), (-0.045, 0.050), (-0.080, 0.0465))], 0.007, 0.0035)
    M.vis([(-0.026, 0.378 + 0.0745 * math.cos(rad(a)), 0.0745 * math.sin(rad(a))) for a in range(20, 380, 45)], None, 0.0055, 'six'); M.nervure([(-0.002, 0.378 + 0.080 * math.cos(rad(a)), 0.080 * math.sin(rad(a))) for a in range(0, 360, 12)], 0.010, 0.003, True); M.rainure([(-0.002, 0.378 + 0.0795 * math.cos(rad(a)), 0.0795 * math.sin(rad(a))) for a in range(0, 360, 12)], 0.0022, 0.0012, 0.7, True)
    K = Maille('ponts_loin'); K.tour([(0.044, -0.092), (0.080, -0.010), (0.044, 0.092)], 5, 'moteur', T(0, 0.378, 0) @ VERS_X); K = A.de_loin(K, M); E.pose(M, 'caisse', T(0, 0, ZAR), K); E.pose(M, 'caisse', T(0, 0, ZAV) @ R((0, 1, 0), 180), K)
    # sabots de protection
    G = Galbe('xz', lambda x, z: 0.2905 + np.clip(-0.80 - z, 0, None) * 0.62 + np.clip(-0.775 - z, 0, 0.025) ** 2 * 8, sens=-1); M = Maille('sabot', 0.45)
    M.decoupe(G, trace([(0, -0.985), (0.095, -0.985, 0.03), (0.146, -0.80, 0.05), (0.128, -0.46, 0.05), (0.146, -0.24, 0.05), (0.178, 0.10, 0.05), (0.178, 0.26, 0.05), (0.158, 0.42, 0.05), (0.150, 0.86, 0.03), (0, 0.86)], 1), 'noir', pas=0.0, r=0.004, prof=0.022, axe=True, lignes=[lisse([(0, -0.80), (0.150, -0.80)], 1)])
    for x in (0.030, 0.060, 0.090): M.nervure(G.p(np.array([(x, -0.955), (x, -0.830)])), 0.010, 0.0035)
    for z_ in (-0.62, -0.10, 0.18, 0.62): M.rainure(G.p(np.array([(0.0, z_), (0.085, z_)])), 0.030, 0.005, 0.7)                                             # lumières d’évacuation de la boue
    M.symetrie(); E.pose(M, loin=0.2)


# ===================================================================== moteur, variateur, échappement
def moteur():
    M = Maille('bloc', 0.5); M.boite((0.250, 0.205, 0.330), T(0.0, 0.445, 0.030), 'moteur', ch=0.030, dens=0.6); M.boite((0.215, 0.150, 0.190), T(0, 0.40, 0.200) @ R((1, 0, 0), 12), 'moteur', ch=0.028, sans='z', dens=0.5)
    c = T(0, 0.520, -0.060) @ R((1, 0, 0), -90 - 14)                                              # cylindre, z vers le haut et l’avant
    A_ = Maille(); A_.boite((0.186, 0.172, 0.0075), None, 'alu', ch=0.022, dens=0.5); M.repete(A_, [c @ T(0, 0, 0.026 + k * 0.0250) for k in range(5)])                       # ailettes
    M.boite((0.142, 0.136, 0.140), c @ T(0, 0, 0.070), 'alu', ch=0.018, sans='zZ'); M.boite((0.172, 0.152, 0.066), c @ T(0, 0, 0.176), 'moteur', ch=0.022, effile=(0.94, 0.90)); M.boite((0.150, 0.128, 0.028), c @ T(0, 0, 0.222), 'noir_lisse', ch=0.020, effile=(0.9, 0.86), sans='z')
    for sx in (-1, 1):
        for q in (-0.05, 0.0, 0.05): M.vis(app(c, (sx * 0.0865, q, 0.176)), None, 0.0055, 'six')
    # côté droit : carter d’allumage, démarreur, pompe
    m = T(0.122, 0.452, -0.020) @ VERS_X; M.tour([(0.088, 0), (0.086, 0.034), (0.074, 0.046), (0, 0.051)], 12, 'moteur', m, vif=32); M.tour([(0.030, 0), (0.029, 0.115), (0.020, 0.122), (0, 0.123)], 8, 'acier_noir', T(0.085, 0.560, 0.150) @ R((0, 1, 0), 180), vif=35, bande=True)
    M.vis([app(m, (0.080 * math.cos(rad(a)), 0.080 * math.sin(rad(a)), 0.043)) for a in range(0, 360, 45)], None, 0.0050, 'six'); M.tour([(0.020, 0), (0.024, 0.006), (0.024, 0.026), (0.016, 0.034), (0, 0.035)], 8, 'moteur', T(0.122, 0.392, 0.115) @ VERS_X, vif=35, bande=True)
    M.rainure([(0.0, 0.553, -0.140), (0.128, 0.553, -0.140), (0.128, 0.553, 0.200), (0, 0.553, 0.200)], 0.003, 0.0012, 0.6)
    # durites et faisceau
    M.tube(lisse([(0.060, 0.690, -0.130), (0.120, 0.700, -0.180), (0.150, 0.640, -0.290), (0.120, 0.620, -0.460), (0.092, 0.690, -0.700), (0.090, 0.742, -0.888)], 7), 0.0140, 5, 'caoutchouc'); M.tube(lisse([(0.110, 0.400, 0.110), (0.165, 0.420, 0.060), (0.168, 0.500, -0.150), (0.130, 0.520, -0.350), (0.092, 0.530, -0.700), (0.090, 0.575, -0.888)], 7), 0.0130, 5, 'caoutchouc')
    M.tube(lisse([(-0.050, 0.600, -0.130), (-0.120, 0.640, -0.120), (-0.150, 0.640, 0.020), (-0.120, 0.620, 0.170), (-0.060, 0.600, 0.260)], 5), 0.0070, 4, 'caoutchouc'); M.boite((0.212, 0.172, 0.585), T(0.0, 0.652, 0.320), 'noir', ch=0.026)                                                          # boîte à air et coffre de batterie, nervures, agrafes
    for sx in (-1, 1):
        for q in range(11): M.nervure([(sx * 0.106, 0.590, 0.075 + 0.050 * q), (sx * 0.106, 0.676, 0.075 + 0.050 * q)], 0.010, 0.0035)
        M.nervure([(sx * 0.054, 0.606, 0.6125), (sx * 0.054, 0.682, 0.6125)], 0.010, 0.0035); M.vis([(sx * 0.072, 0.6035, 0.6125), (sx * 0.072, 0.7090, 0.6125)], (0, 0, 1), 0.0060, 'btr')
        M.rainure([(sx * 0.106, 0.697, 0.055), (sx * 0.106, 0.697, 0.585)], 0.0040, 0.0022, 0.6); M.rainure([(sx * 0.106, 0.592, 0.350), (sx * 0.106, 0.712, 0.350)], 0.0050, 0.0030, 0.7); M.vis([(sx * 0.106, 0.708, q) for q in (0.090, 0.170, 0.250, 0.400, 0.480, 0.560)], (sx, 0, 0), 0.0065, 'btr')
    M.nervure([(0, 0.606, 0.6125), (0, 0.682, 0.6125)], 0.010, 0.0035); M.rainure([(-0.080, 0.694, 0.6125), (0.080, 0.694, 0.6125)], 0.0042, 0.0022, 0.6); M.rainure([(-0.080, 0.596, 0.6125), (0.080, 0.596, 0.6125)], 0.0030, 0.0014, 0.4)
    K = Maille('bloc_loin'); K.boite((0.200, 0.345, 0.560), T(0, 0.5125, 0.010), 'moteur', effile=(1, 0.8)); E.pose(M, loin=A.de_loin(K, M))
    # variateur, à gauche : carter allongé nervuré
    M = Maille('variateur', 0.75); a, b = (-0.085, 0.472), (0.165, 0.480); r0, r1 = 0.100, 0.114
    w = np.concatenate([np.column_stack([a[0] + r0 * np.cos(t), a[1] + r0 * np.sin(t)]) for t in [np.linspace(rad(95), rad(265), 8)]] + [np.column_stack([b[0] + r1 * np.cos(t), b[1] + r1 * np.sin(t)]) for t in [np.linspace(rad(-85), rad(85), 9)]]); ct = np.mean([a, b], 0); B = []
    for k, x in ((1.0, 0.118), (1.0, 0.160), (0.975, 0.166), (0.90, 0.182), (0.76, 0.190), (0.34, 0.191)): B.append(np.column_stack([np.full(len(w), -x), ct[1] + (w[:, 1] - ct[1]) * k, ct[0] + (w[:, 0] - ct[0]) * k]))
    c = M.carte('noir', 1.0, True); n = len(w); ids = [[M.som(p) for p in q] for q in B]
    for i in range(len(B) - 1):
        for j in range(n): M.face((ids[i][j], ids[i][(j + 1) % n], ids[i + 1][(j + 1) % n], ids[i + 1][j]), c)
    fc = B[-1]; k = M.som(fc.mean(0))
    for j in range(n): M.face((ids[-1][j], ids[-1][(j + 1) % n], k), c)
    M.vis(B[2][::2] * 0.5 + B[3][::2] * 0.5, (-1, 0, 0), 0.0055, 'six')
    for (z, y), r in ((a, 0.062), (b, 0.074)):
        for t in range(0, 360, 30): M.nervure([(-0.190, y + 0.018 * math.sin(rad(t)), z + 0.018 * math.cos(rad(t))), (-0.184, y + r * math.sin(rad(t)), z + r * math.cos(rad(t)))], 0.006, 0.0026)
    E.pose(M); M = Maille('admission', 0.8); M.tube(lisse([(-0.140, 0.560, -0.120), (-0.148, 0.625, -0.150), (-0.140, 0.690, -0.120), (-0.100, 0.740, -0.060)], 4), 0.0270, 7, 'caoutchouc'); M.tube(lisse([(-0.150, 0.570, 0.215), (-0.158, 0.625, 0.235), (-0.150, 0.690, 0.200), (-0.100, 0.740, 0.120)], 4), 0.0270, 7, 'caoutchouc')
    E.pose(M)
    # échappement, à droite : collecteur, pare-chaleur vu par les ouïes du flanc, silencieux ; dans le passage de roue, le tube est culotté et crotté
    def _patine(Z):
        A.chauffe(Z, np.clip((Z.P[:, 2] + 0.24) / 0.90, 0, 1), Z.P[:, 2] < 0.655); k = 0.88 * A.marche(0.270, 0.315, Z.P[:, 2]) * (1 - A.marche(0.645, 0.662, Z.P[:, 2])); Z.col += (A.lin(np.array((50, 43, 37)) / 255.0) - Z.col) * k[:, None]; Z.rug += (0.64 - Z.rug) * k
    P = lisse([(0.050, 0.655, -0.165), (0.108, 0.650, -0.222), (0.146, 0.622, -0.190), (0.153, 0.602, -0.060), (0.151, 0.602, 0.120), (0.150, 0.606, 0.300), (0.190, 0.604, 0.480), (0.232, 0.604, 0.660)], 11); M = Maille('echappement', 0.8); M.tube(P, 0.0205, 7, 'inox')
    M.cordon([P[1] + (V(0, 1, 0) * math.cos(t) + A._n(np.cross(P[2] - P[0], (0, 1, 0))) * math.sin(t)) * 0.0205 for t in np.linspace(0, 2 * np.pi, 13)[:-1]], 0.007); M.peinture = _patine
    m = viser((0.232, 0.603, 0.645), (0.236, 0.636, 1.0)); M.tour([(0.024, 0.0), (0.052, 0.040), (0.062, 0.055), (0.062, 0.330), (0.056, 0.345), (0.022, 0.352), (0.021, 0.395), (0.016, 0.396), (0.016, 0.360)], 14, 'inox', m, vif=32, mats=['inox', 'inox', 'acier_noir', 'inox', 'inox', 'inox', 'inox', 'noir_mat'], oval=1.12)
    for q in (0.068, 0.318): M.nervure([app(m, (0.0625 * math.cos(t), 0.0700 * math.sin(t), q)) for t in np.linspace(0, 2 * np.pi, 33)[:-1]], 0.010, 0.0016, True)
    K = Maille('echappement_loin'); K.tube([(0.150, 0.603, -0.200), (0.150, 0.606, 0.300), (0.232, 0.604, 0.660)], 0.025, 3, 'inox'); K.tour([(0.060, 0.040), (0.060, 0.340), (0.021, 0.352), (0, 0.353)], 6, 'inox', m, vif=32, mats=['inox', 'inox', 'noir_mat'], oval=1.12); E.pose(M, loin=A.de_loin(K, M)); M = Maille('pare_chaleur', 1.1); P = lisse([(0.1535, 0.602, -0.070), (0.151, 0.602, 0.120), (0.150, 0.606, 0.290)], 4); G = [[p + (np.cos(a) * 0.028, np.sin(a) * 0.028, 0) for p in P] for a in np.radians((-62, -20, 25, 70))]
    N = Nappe(G); M.nappe(N, 1, 1, 'alu_usine', bords='azdf', r=0.0015, prof=0.004, inverse=True)
    for k in np.linspace(0.35, 3.65, 11): M.rainure(N.points(np.linspace(0.9, 2.1, 6), [k])[:, 0], 0.0075, 0.003, 0.9)
    E.pose(M)


# ===================================================================== carrosserie : passages de roue, ailes, élargisseurs
# lèvre (z, y, x), arête d’épaule et joint avec l’aile, de l’avant vers l’arrière
LEV_AV = [(-0.985, 0.668, 0.500), (-0.948, 0.712, 0.545), (-0.888, 0.764, 0.578), (-0.800, 0.808, 0.594), (-0.672, 0.830, 0.600), (-0.540, 0.812, 0.600), (-0.424, 0.745, 0.596), (-0.345, 0.640, 0.589), (-0.302, 0.530, 0.580), (-0.281, 0.437, 0.571)]
JOI_AV = [(-0.996, 0.700, 0.440), (-0.970, 0.752, 0.474), (-0.912, 0.816, 0.505), (-0.812, 0.866, 0.524), (-0.678, 0.888, 0.530), (-0.524, 0.872, 0.531), (-0.388, 0.804, 0.528), (-0.294, 0.692, 0.524), (-0.250, 0.572, 0.521), (-0.234, 0.456, 0.518)]
LEV_AR = [(0.294, 0.440, 0.571), (0.306, 0.534, 0.580), (0.334, 0.640, 0.591), (0.402, 0.736, 0.597), (0.520, 0.793, 0.600), (0.676, 0.806, 0.600), (0.822, 0.783, 0.598), (0.926, 0.737, 0.590), (0.984, 0.686, 0.576), (1.006, 0.640, 0.556)]
JOI_AR = [(0.246, 0.456, 0.518), (0.254, 0.568, 0.522), (0.284, 0.686, 0.527), (0.366, 0.785, 0.531), (0.510, 0.837, 0.533), (0.680, 0.848, 0.533), (0.852, 0.824, 0.530), (0.962, 0.774, 0.518), (1.014, 0.718, 0.497), (1.034, 0.666, 0.470)]


def xyz(l): return [V(q[2], q[1], q[0]) for q in l]


def elargisseur(nom, lev, joi):
    """bande noire grainée du joint à la lèvre, épaule arrondie, rivets de plastique"""
    L, J = np.array(xyz(lev)), np.array(xyz(joi)); S = J * 0.40 + L * 0.60; S[:, 0] = L[:, 0] - 0.005; S += (J - L) * V(0, 0.20, 0.20); L2 = L * 0.52 + S * 0.48 + V(0.0040, 0, 0); s1, s2 = conge(J, S, L2, 0.0085)
    M = Maille(nom, 1.05); N = Nappe([J, s1, s2, L2, L]); M.nappe(N, 1, [1, 2, 2, 2, 2, 2, 2, 1, 1], 'noir', bords='azdf', r={'z': 0.0045, 'd': 0.004, 'f': 0.004}, prof=0.014)
    M.vis([N.en(0.45, k)[0] for k in (0.45, 1.75, 3.1, 4.5, 5.9, 7.2, 8.5)], None, 0.0085, 'agrafe'); M.rainure(N.ligne(3.45, 0.15, 8.85, 60), 0.0034, 0.0012, 0.35); E.paire(M); return N


def etiquette(M, N, r, k, cote, l, h, titre, lignes=(), bande=(226, 176, 28)):
    """étiquette d’usine posée sur la tôle M (nappe N), lisible par le pilote ; cote −1 : sur la pièce de gauche"""
    p, n = N.en(r, k); p, n = p * V(cote, 1, 1), n * V(cote, 1, 1); n = n if n[1] > 0 else -n; m = repere(p, V(1, 0, 0), np.cross(n, V(1, 0, 0))); B = Maille(); B.ajoute(M, None if cote > 0 else MIROIR); Q = Maille('etiquette', 1.0); Q.pastille(B, m, l / 1000, h / 1000, A.etiquette(titre, lignes, l, h, bande)); E.pose(Q)


def ailes():
    """ailes teintées dans la masse : une couronne arrondie au droit de la roue, un creux tendu vers le capot, pas de pli vif"""
    elargisseur('elargAv', LEV_AV, JOI_AV); elargisseur('elargAr', LEV_AR, JOI_AR)
    J = np.array(xyz(JOI_AV)); e = V(-0.0045, 0.0, 0)                                              # aile avant : du joint au capot
    r0 = J[2:8] + e; r0[0] += (0, -0.004, 0.004)
    r1 = np.array([(0.440, 0.8025, -0.932), (0.456, 0.884, -0.826), (0.460, 0.908, -0.690), (0.456, 0.898, -0.535), (0.444, 0.840, -0.398), (0.434, 0.742, -0.306)])
    r2 = np.array([(0.330, 0.800, -0.940), (0.335, 0.864, -0.836), (0.338, 0.887, -0.690), (0.334, 0.889, -0.540), (0.326, 0.858, -0.415), (0.318, 0.782, -0.330)])
    r3 = np.array([(0.212, 0.798, -0.948), (0.212, 0.858, -0.845), (0.212, 0.885, -0.692), (0.210, 0.896, -0.545), (0.205, 0.892, -0.430), (0.200, 0.838, -0.350)])
    ra, rb = conge(r0, r1, r2, 0.016); M = Maille('aileAv', 1.15); N = Nappe([r0, ra, rb, r2, r3]); M.nappe(N, [2, 1, 2, 1], 2, 'livree', bords='azdf', r={'d': 0.004, 'f': 0.004}, prof=0.012, inverse=True)
    M.rainure(N.ligne(3.60, 0.0, 5.0, 50), 0.0045, 0.0016, 0.30); M.vis([N.en(3.84, k)[0] for k in (0.5, 4.3)], None, 0.0075, 'agrafe'); M.vis(N.en(0.18, 0.30)[0], None, 0.0065, 'agrafe'); E.paire(M); ailes.av = N; etiquette(M, N, 2.62, 3.55, -1, 74, 44, 'ATTENTION', ['CASQUE OBLIGATOIRE', 'PENTE MAXI 25°'])
    J = np.array(xyz(JOI_AR)); r0 = J[2:8] + e                                                    # aile arrière
    r1 = np.array([(0.432, 0.716, 0.318), (0.450, 0.803, 0.395), (0.460, 0.851, 0.530), (0.462, 0.864, 0.688), (0.456, 0.844, 0.856), (0.444, 0.784, 0.976)])
    r2 = np.array([(0.318, 0.738, 0.322), (0.325, 0.811, 0.392), (0.335, 0.838, 0.526), (0.338, 0.844, 0.690), (0.332, 0.834, 0.862), (0.325, 0.793, 0.990)])
    r3 = np.array([(0.186, 0.768, 0.325), (0.182, 0.820, 0.388), (0.186, 0.834, 0.522), (0.205, 0.846, 0.692), (0.205, 0.841, 0.868), (0.205, 0.805, 1.000)])
    ra, rb = conge(r0, r1, r2, 0.016); M = Maille('aileAr', 1.15); N = Nappe([r0, ra, rb, r2, r3]); M.nappe(N, [2, 1, 2, 1], 2, 'livree', bords='azdf', r={'d': 0.004, 'f': 0.004}, prof=0.012, inverse=True)
    M.rainure(N.ligne(3.45, 0.0, 5.0, 50), 0.0045, 0.0016, 0.30); M.vis([N.en(3.75, k)[0] for k in (2.0, 4.5)], None, 0.0075, 'agrafe'); M.vis(N.en(0.18, 4.7)[0], None, 0.0065, 'agrafe'); E.paire(M); ailes.ar = N; etiquette(M, N, 2.75, 1.30, 1, 56, 34, 'PRESSION PNEUS', ['AV 0,35 BAR', 'AR 0,35 BAR'], (196, 196, 192))


def passages():
    """doublures des passages de roue : la voûte, sous l’aile, et une joue contre le cadre, percée pour l’amortisseur ; on ne voit plus le jour au travers"""
    for nom, lev, zi in (('passageAv', LEV_AV, -1), ('passageAr', LEV_AR, 1)):
        L = np.array(xyz(lev)); ce = V(0, 0.40, ZAV if zi < 0 else ZAR); a = L - V(0.009, 0, 0) + A._nn((L - ce) * V(0, 1, 1)) * (0.004 if zi < 0 else 0.009); b = L * 1.0; b[:, 0] = 0.36; b += A._nn((L - ce) * V(0, 1, 1)) * 0.024
        if zi < 0: b[:3, 1:] = (0.716, -0.918), (0.757, -0.908), (0.790, -0.888); a[0] = (0.480, 0.692, -0.962); a[5:8, 2] += 0.012; b[5:8, 2] += 0.012                     # reste derrière l’optique
        else: b[8:, 1:] = (0.714, 0.972), (0.706, 0.986); b[:3, 2] += (0.021, 0.020, 0.010); a[:2, 2] += 0.0015          # passe au-dessus du silencieux, et devant le marchepied et son tablier
        c = b.copy(); c[:, 0] = 0.128
        M = Maille(nom, 0.6); N = Nappe([a, b, c]); M.nappe(N, 1, 1, 'dessous'); M.nervure(N.ligne(0.75, 0.5, 8.5, 50), 0.018, 0.003); M.nervure(N.ligne(1.4, 0.5, 8.5, 50), 0.018, 0.003)
        if zi > 0: M.rainure([V(0.1526, 0.6059, 0.3157) + (V(1, 0, 0) * math.cos(t) + V(0, 0.982, 0.187) * math.sin(t)) * 0.0270 for t in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.015, 0.004, 1.0, True)        # trou au large, bague noire, où passe le tuyau d’échappement (bouché à gauche)
        K = Maille(nom + '_loin'); K.nappe(N, np.array([1.0]), np.array([2.0, 4.5, 7.0]), 'dessous'); E.paire(M, loin=A.de_loin(K, M))
        k = c[(1 if zi < 0 else 1):(9 if zi < 0 else 9)]; k = k[np.argsort(k[:, 2])] if zi > 0 else k; bas = 0.470; zz = [k[0][2] + 0.004, k[-1][2] - 0.004]                                                             # joue : sous la voûte, jusqu’au bras
        P = [(q[2], min(q[1] + 0.004, 0.880)) for q in k if q[1] > bas + 0.02]; P = [(P[0][0], bas)] + P + [(P[-1][0], bas)]; M = Maille('joue' + nom[-2:], 0.5); D = Galbe('zy', lambda z, y: 0.1275 + 0 * z); M.decoupe(D, np.array(P), 'dessous', pas=0.0, r=0.0, prof=0.0)
        zc = ZAV if zi < 0 else ZAR
        for q in np.arange(-0.24, 0.25, 0.08): M.nervure([(0.128, bas + 0.03, zc + q), (0.128, 0.745, zc + q)], 0.020, 0.004)
        M.vis([(0.128, bas + 0.05, zc + q) for q in (-0.20, 0.20)] + [(0.128, 0.72, zc + q) for q in (-0.20, 0.20)], (1, 0, 0), 0.0085, 'agrafe'); K = Maille(M.nom + '_loin'); K.decoupe(D, np.array(P[:2] + P[3:-2:2] + P[-2:]), 'dessous', pas=0.0, r=0.0, prof=0.0, bords=False); E.paire(M, loin=A.de_loin(K, M))


def capot():
    """capot en deux matières : deux nervures teintées, arrondies, et entre elles un creux de plastique noir nervuré, avec les ouïes du radiateur"""
    z = np.array((-0.952, -0.845, -0.695, -0.548, -0.432, -0.352)); c = np.column_stack([0 * z, (0.813, 0.868, 0.899, 0.914, 0.920, 0.955), z]); b = np.column_stack([0 * z + (0.208, 0.208, 0.208, 0.206, 0.201, 0.196), (0.7985, 0.8585, 0.8855, 0.8965, 0.893, 0.841), (-0.948, -0.845, -0.692, -0.545, -0.430, -0.352)])
    q = np.column_stack([0 * z + (0.120, 0.124, 0.126, 0.124, 0.118, 0.110), (0.8145, 0.8765, 0.9080, 0.9220, 0.9245, 0.944), z]); i = q + V(-0.020, -0.0110, 0); qa, qb = conge(b, q, i, 0.0085); ia, ib = conge(q, i, c, 0.0060); M = Maille('capot', 1.2)
    N = Nappe([b, qa, qb, ia, ib, c]); M.nappe(N, [2, 1, 1, 1, 1], [2, 2, 1, 2, 2], 'livree', bords='adf', r={'d': 0.004}, prof=0.012, inverse=True, fen=(0, 3, 0, 5)); M.nappe(N, 1, [2, 2, 1, 2, 2], 'noir', bords='df', r={'d': 0.004}, prof=0.012, inverse=True, fen=(3, 5, 0, 5)); M.rainure(N.ligne(3.05, 0, 5, 50), 0.0040, 0.0020, 0.8)
    for u in (4.34, 4.67, 4.985): M.nervure(N.ligne(u, 0.30, 3.6, 40), 0.012, 0.0036, plat=0.3)                                                       # nervures longues, ouïes
    for k in (3.95, 4.12, 4.29): M.rainure(N.travers(k, 4.10, 4.92, 14), 0.0090, 0.0045, 0.85)
    M.rainure(N.ligne(0.55, 0.3, 4.4, 40), 0.0045, 0.0016, 0.30); M.vis([N.en(0.30, k)[0] for k in (0.4, 4.4)], None, 0.0075, 'agrafe'); M.symetrie(); E.pose(M); capot.N = N


# ===================================================================== façade, optiques, calandre
FACE = Galbe('xy', [(0, 0.80, -0.952), (0, 0.70, -0.972), (0, 0.60, -0.972), (0, 0.53, -0.955), (0.20, 0.80, -0.948), (0.20, 0.70, -0.968), (0.20, 0.60, -0.970), (0.20, 0.53, -0.955), (0.34, 0.80, -0.938), (0.36, 0.72, -0.962), (0.36, 0.62, -0.985), (0.34, 0.54, -0.975), (0.47, 0.785, -0.925), (0.455, 0.71, -0.965), (0.41, 0.63, -0.992)], sens=-1, sym=True, lisser=1e-6)
OPT = trace([(0.158, 0.668, 0.012), (0.300, 0.676, 0.030), (0.430, 0.738, 0.030), (0.462, 0.778, 0.010), (0.300, 0.784, 0.05), (0.172, 0.768, 0.014)], 2)
CAL = trace([(0, 0.575), (0.098, 0.575, 0.016), (0.140, 0.668, 0.020), (0.140, 0.768, 0.014), (0, 0.782)], 2)


def facade():
    M = Maille('facade', 1.05); ext = trace([(0, 0.545), (0.225, 0.552, 0.02), (0.298, 0.592, 0.03), (0.412, 0.6535), (0.451, 0.707), (0.495, 0.7965, 0.011), (0.330, 0.7965), (0.210, 0.7945), (0.145, 0.8085, 0.01), (0.090, 0.8105), (0, 0.8110), (0, 0.782)], 2)
    c = [tuple(q) for q in ext]; k0 = min(range(len(c)), key=lambda k: abs(c[k][0]) + abs(c[k][1] - 0.782)); c = c[k0:] + c[:k0]; g = [tuple(q) for q in CAL]; j = min(range(len(g)), key=lambda k: abs(g[k][0]) + abs(g[k][1] - 0.782)); g = g[j:] + g[:j]; g = g[::-1]; g = [g[-1]] + g[:-1]
    P = np.array([c[0]] + [q for q in g if q[0] > 1e-6] + [(0, 0.575)] + c[1:]); M.decoupe(FACE, P, 'noir', trous=[OPT], pas=0.055, r=0.004, prof=0.018, axe=True); s = lambda *l: FACE.p(np.array(l))
    M.vis(s((0.150, 0.796), (0.232, 0.570), (0.385, 0.652), (0.150, 0.560)), None, 0.0075, 'agrafe')
    for k in range(4): x = 0.200 + k * 0.030; M.rainure(s((x, 0.588 + k * 0.004), (x + 0.020, 0.640 + k * 0.005)), 0.0105, 0.0050, 0.9)                          # ouïes sous les phares
    M.rainure(FACE.p(lisse([(0.182, 0.655), (0.300, 0.660), (0.420, 0.712), (0.470, 0.768)], 24)), 0.0035, 0.0014, 0.4); M.symetrie(); E.pose(M)
    # optique : platine noire brillante, trois cuvettes à projecteur, jonc de jour ; la glace, bombée
    M = Maille('optique', 1.7); d = A._dehors(OPT); n = FACE.n(OPT); h = FACE.p(OPT); K = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) + 0.021, sens=-1); bo = OPT - d * 0.005; fo = K.p(bo); c = M.carte('noir_lisse', 1.0, True); a, b = [M.som(p - q * 0.014) for p, q in zip(h, n)], [M.som(p) for p in fo]; N = len(OPT); CU = ((0.2065, 0.7235, 0.0310), (0.2835, 0.7290, 0.0310), (0.3560, 0.7455, 0.0248))
    for i in range(N): M.face((a[i], b[i], b[(i + 1) % N], a[(i + 1) % N]), c)
    M.decoupe(K, bo, 'noir_lisse', trous=[cercle(r, 13, x, y, 180 / 13) for x, y, r in CU], pas=0.0, r=0.0, prof=0.0)
    for x, y, r in CU:
        p, nn = K.p((x, y))[0], K.n((x, y))[0]; m = viser(p, p + nn); M.tour([(r + 0.0032, -0.0015), (r + 0.0010, 0.0032), (r * 0.62, -0.0215)], 13, 'reflecteur', m, vif=25, mats=['noir_lisse', 'reflecteur'], a0=180 / 13); M.tour([(r * 0.63, -0.0216), (r * 0.46, -0.0100), (0, -0.0050)], 10, 'lentille', m, vif=75, bande=False)
        M.motif(m @ T(0, 0, -0.010), r * 1.30, r * 1.30, A.lentille(r * 0.64), 0.016); M.rainure([app(m, (r * 0.80 * math.cos(q), r * 0.80 * math.sin(q), -0.0095)) for q in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.0020, 0.0010, 0.25, True)
    G = lisse([(0.1595, 0.6815), (0.235, 0.6830), (0.310, 0.6935), (0.385, 0.7270), (0.447, 0.7690)], 12); P = K.p(G); M.jonc(P, np.linspace(0.0082, 0.0055, len(G)), np.linspace(0.0072, 0.0045, len(G)), K.n(G), 3, 'led', dens=1.2); led = len(M.cartes) - 3
    for k in range(11): q = np.interp((k + 1) / 12, np.linspace(0, 1, len(G)), np.arange(len(G))); i = int(q); v = G[i] + (G[min(i + 1, len(G) - 1)] - G[i]) * (q - i); M.rainure(K.p(np.array([v + (0.001, 0.007), v + (0.004, 0.019 - 0.0008 * k)])), 0.0016, 0.0008, 0.3)                                    # stries de la platine, au-dessus du jonc
    def coeur(Z): k = np.isin(Z.carte, (led, led + 1, led + 2)); e = A.dist_ligne(Z.P[k][:, :2], G)[0]; Z.col[k] *= (0.52 + 0.48 * np.exp(-(e / 0.0021) ** 2))[:, None]
    M.peinture = coeur; nz = V(0.10, 0.05, -1); av = lambda P, e: K.p(np.atleast_2d(np.asarray(P, float)[:, :2])) + V(0, 0, -e); g = G[::3] if len(G[::3]) > 3 else G; f = [('noir_lisse', av(OPT + d * 0.002, 0.012)[::2], nz)] + [(q, av(cercle(r * w, 6, x, y, 15), e), nz) for x, y, r in CU for q, w, e in (('reflecteur', 0.96, 0.0145), ('lentille', 0.58, 0.0160))]
    f += [('led', av(np.array([p + V(0, 0.006), q + V(0, 0.006), q - V(0, 0.005), p - V(0, 0.005)]), 0.017), nz) for p, q in zip(G[:-1:3], G[3::3])]; E.paire(M, loin=A.plaques_loin(M, f))
    M = Maille('glace', 0.9); D = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) - 0.0008 - 0.0045 * A.marche(0, 0.032, A.dist_ligne(np.column_stack([x, y]), OPT, True)[0]), sens=-1); M.decoupe(D, OPT - d * 0.0022, 'verre', pas=0.045, r=0.0, prof=0.0, bords=False); E.paire(M, loin=0)
    # calandre : cadre, barres, radiateur derrière
    M = Maille('calandre', 1.2); K = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) + 0.006, sens=-1); P = trace([(0, 0.5765), (0.097, 0.5765, 0.016), (0.1385, 0.668, 0.020), (0.1385, 0.7665, 0.014), (0, 0.7805), (0, 0.764), (0.124, 0.752, 0.010), (0.124, 0.672, 0.016), (0.086, 0.592, 0.012), (0, 0.592)], 2); M.decoupe(K, P, 'noir_lisse', pas=0.0, r=0.003, prof=0.02, axe=True)
    for y in (0.622, 0.654, 0.686, 0.718): x1 = np.interp(y, [0.592, 0.672, 0.752], [0.088, 0.126, 0.126]); a, b = K.p((0, y))[0], K.p((x1, y))[0]; m = repere((a + b) / 2 + V(0, 0, 0.004), a - b, (0, 1, -0.10)); M.boite((np.linalg.norm(b - a), 0.0105, 0.020), m, 'noir_lisse', sans='xXz', effile=(1, 0.6))
    M.symetrie(); C = Maille('calandre_loin'); C.decoupe(K, np.array([(0, 0.580), (0.095, 0.580), (0.136, 0.668), (0.136, 0.764), (0, 0.779)]), 'noir_lisse', pas=0.0, r=0.0, prof=0.0, bords=False)
    for y, x1 in ((0.635, 0.110), (0.680, 0.128), (0.725, 0.128)): p, q = K.p(np.array([(0, y), (x1, y)])); C.face([C.som(o) for o in (p + V(0, 0, 0), q, q + V(0, -0.012, -0.013), p + V(0, -0.012, -0.013))], C.carte('noir_lisse'), [(0, 0), (1e-3, 0), (1e-3, 1e-3), (0, 1e-3)], [(0, 0.75, -0.66)] * 4)
    C.symetrie(); E.pose(M, loin=A.de_loin(C, M))
    M = Maille('radiateur', 0.6); M.boite((0.330, 0.250, 0.030), T(0, 0.660, -0.905) @ R((1, 0, 0), 4) @ R((0, 1, 0), 180), 'acier_noir', sans='z'); ail = lambda a, b: dict(h=-0.004 * (np.abs((b / 0.011) % 1 - 0.5) < 0.36) * (0.6 + 0.4 * (np.abs((a / 0.0032) % 1 - 0.5) < 0.3)), col=(58, 58, 60)); M.motif(T(0, 0.660, -0.921) @ R((1, 0, 0), 4) @ R((0, 1, 0), 180), 0.290, 0.215, ail); E.pose(M, loin=0)


def patte(M, p, n, dx, l=0.040, h=0.025, e=0.004, oeillet=0.0, vis=2):
    """platine de tôle vissée sur une surface : centre p, normale n, long côté vers dx ; œillet de caoutchouc autour, si l’on veut"""
    m = repere(p + n * 0.0006, dx - n * (n @ dx), np.cross(n, dx)); M.extrude(trace([(-l / 2, -h / 2, h * 0.3), (l / 2, -h / 2, h * 0.3), (l / 2, h / 2, h * 0.3), (-l / 2, h / 2, h * 0.3)], 1), e, m, 'acier_noir', vif=70)
    if vis: M.vis([app(m, (q * l * 0.34, 0, e)) for q in (-1, 1)], n, 0.0052, 'six')
    if oeillet: M.tour([(oeillet, 0.0005), (oeillet * 0.92, 0.0050), (oeillet * 0.45, 0.0058)], 9, 'caoutchouc', m, vif=70)
    return m


def soudure(M, p, n, r, larg=0.0065):
    """cordon autour du pied d’un tube de rayon r, posé en p sur une surface de normale n"""
    m = viser(p, p + n); M.cordon([app(m, (r * math.cos(a), r * math.sin(a), 0.001)) for a in np.linspace(0, 2 * np.pi, 13)[:-1]], larg)


# ===================================================================== flancs, console, selle, passages de pieds
FLANC = Galbe('zy', [(-0.34, 0.80, 0.203), (-0.34, 0.90, 0.192), (-0.32, 0.72, 0.205), (-0.20, 0.92, 0.158), (-0.20, 0.80, 0.176), (-0.20, 0.68, 0.186), (0.0, 0.88, 0.142), (0.0, 0.78, 0.168), (0.0, 0.66, 0.184), (0.0, 0.55, 0.188), (0.18, 0.84, 0.168), (0.18, 0.76, 0.186), (0.18, 0.66, 0.194), (0.18, 0.55, 0.192), (0.33, 0.82, 0.200), (0.33, 0.74, 0.206), (0.33, 0.62, 0.202), (-0.26, 0.55, 0.196)], lisser=1e-6)


def livree_flanc(sg):
    """décor du flanc, image posée à plat sur le plan (z, y) : un coin graphite qui s’ouvre vers l’avant, le nom en réserve, un filet clair. sg : 1 à droite, −1 à gauche"""
    import cv2
    z0, z1, y0, y1, k = -0.350, 0.335, 0.655, 0.915, 3000.0; L, H = int((z1 - z0) * k), int((y1 - y0) * k); im = np.zeros((H, L, 4), np.uint8); px = lambda P: np.column_stack([((z1 - P[:, 0]) if sg > 0 else (P[:, 0] - z0)) * k, (y1 - P[:, 1]) * k])
    def plein(P, c): cv2.fillPoly(im, [np.round(px(np.asarray(P, float)) * 16).astype(np.int32)], (*c, 255), cv2.LINE_AA, 4)
    ba = lisse([(0.300, 0.7700), (0.200, 0.7270), (0.060, 0.6960), (-0.060, 0.6900), (-0.170, 0.7080), (-0.262, 0.7440)], 60); ha = lisse([(0.300, 0.7730), (0.200, 0.7600), (0.060, 0.7550), (-0.060, 0.7620), (-0.170, 0.7830), (-0.225, 0.8020)], 60); gr = (46, 47, 49)
    plein(np.vstack([ba, ha[::-1]]), gr); f0, f1 = ha + (0, 0.0055), ha + (0, 0.0085); plein(np.vstack([f0[4:], f1[4:][::-1]]), (250, 250, 250))
    for i in range(3): a = -0.246 - 0.020 * i; plein([(a + 0.004, 0.7520 + 0.0080 * i), (a - 0.0080, 0.7565 + 0.0080 * i), (a + 0.0240, 0.8085 + 0.0080 * i), (a + 0.0360, 0.8045 + 0.0080 * i)], gr)
    def mot(t, z, y, h, c, pente, tourne, reserve=False):
        q = A.ecrire(t, 200, 1.28, pente, (255, 255, 255), 1.05)[..., 3]; e = h * k / 200; w, h_ = q.shape[1] * e, q.shape[0] * e; o = px(np.array([(z, y)]))[0]; m = cv2.getRotationMatrix2D((q.shape[1] / 2, q.shape[0] / 2), tourne * sg, e); m[:, 2] += o - (q.shape[1] / 2, q.shape[0] / 2); a = cv2.warpAffine(q, m, (L, H), flags=cv2.INTER_AREA).astype(np.float32)[..., None] / 255
        if reserve: im[..., 3:] = (im[..., 3:] * (1 - a)).astype(np.uint8)
        else: im[..., :3] = (im[..., :3] * (1 - a) + np.array(c) * a).astype(np.uint8); im[..., 3:] = np.maximum(im[..., 3:], (a * 255).astype(np.uint8))
    mot('SANGLIER', -0.030, 0.7245, 0.0370, None, 0.20, -4.5, True); mot('700', -0.236, 0.8600, 0.0460, gr, 0.20, -2.0); mot('4×4', 0.226, 0.7905, 0.0170, gr, 0.20, 3.0)
    return im, (z1 - z0, y1 - y0), ((z0 + z1) / 2, (y0 + y1) / 2)


def flancs():
    M = Maille('flanc', 1.55); c = trace([(-0.345, 0.826, 0.01), (-0.338, 0.760, 0.02), (-0.245, 0.704, 0.05), (-0.060, 0.668, 0.10), (0.140, 0.684, 0.10), (0.290, 0.745, 0.05), (0.326, 0.770, 0.01), (0.322, 0.806, 0.01), (0.150, 0.819, 0.10), (-0.030, 0.846, 0.10), (-0.150, 0.905, 0.08), (-0.300, 0.905, 0.04)], 2); M.decoupe(FLANC, c, 'livree', pas=0.075, r=0.004, prof=0.012)
    s = lambda l: FLANC.p(np.array(l)); M.rainure(s(lisse([(-0.318, 0.768), (-0.215, 0.722), (-0.045, 0.683), (0.130, 0.697), (0.285, 0.757)], 40)), 0.0040, 0.0015, 0.30); M.vis(s([(-0.312, 0.880), (0.296, 0.775)]), None, 0.0085, 'btr')
    G = Maille('flanc_gauche', 1.55); G.ajoute(M, MIROIR)                                                                                # l’autre côté a sa place : ses lettres se lisent à l’endroit
    for D, sg in ((M, 1), (G, -1)):
        im, (l, h), (z, y) = livree_flanc(sg); D.autocollant(repere(V(0.180 * sg, y, z), V(0, 0, -sg), V(0, 1, 0)), l, h, im, epais=0.06)
    E.pose(M); E.pose(G)
    # bas de flanc noir, ajouré
    M = Maille('flancBas', 1.0); D = Galbe('zy', lambda z, y: FLANC.h(np.column_stack([z, y])) - 0.004)
    c = trace([(-0.300, 0.728, 0.015), (-0.282, 0.530, 0.02), (-0.262, 0.521, 0.01), (0.278, 0.521, 0.01), (0.300, 0.530, 0.02), (0.315, 0.735, 0.015), (0.290, 0.738, 0.03), (0.140, 0.678, 0.10), (-0.060, 0.662, 0.10), (-0.245, 0.698, 0.05)], 2)
    tr = [trace(q, 1) for q in ([(-0.248, 0.676, 0.012), (-0.244, 0.556, 0.012), (-0.190, 0.556, 0.015), (-0.120, 0.650, 0.02)], [(-0.090, 0.644, 0.015), (-0.158, 0.556, 0.015), (-0.030, 0.556, 0.015), (0.030, 0.640, 0.015)], [(0.062, 0.643, 0.015), (0.004, 0.556, 0.015), (0.120, 0.556, 0.015), (0.168, 0.664, 0.015)], [(0.200, 0.674, 0.015), (0.154, 0.556, 0.015), (0.262, 0.556, 0.015), (0.272, 0.704, 0.015)])]
    M.decoupe(D, c, 'noir', trous=tr, pas=0.0, r=0.0, prof=0.012); M.vis(D.p(np.array([(-0.275, 0.545), (0.288, 0.545), (0.290, 0.716)])), None, 0.0075, 'agrafe')
    K = Maille('flancBas_loin'); K.decoupe(D, np.array([(-0.300, 0.728), (-0.282, 0.525), (0.300, 0.525), (0.315, 0.735), (0.140, 0.678), (-0.060, 0.662), (-0.245, 0.698)]), 'noir', trous=[q[[int(round(i * (len(q) - 1) / 3)) for i in range(4)]] for q in tr], pas=0.0, r=0.0, prof=0.0, bords=False); E.paire(M, loin=A.de_loin(K, M))


def console():
    """du capot à la selle : pied de colonne, bouchon de réservoir"""
    z = np.array((-0.415, -0.345, -0.270, -0.170, -0.072)); c = np.column_stack([0 * z, (0.930, 0.968, 0.985, 0.978, 0.930), z]); m = np.column_stack([(0.100, 0.100, 0.098, 0.092, 0.080), (0.925, 0.960, 0.977, 0.970, 0.922), z]); b = np.column_stack([(0.196, 0.190, 0.170, 0.150, 0.135), (0.887, 0.898, 0.916, 0.904, 0.862), z]); ma, mb = conge(b, m, c, 0.010)
    M = Maille('console', 1.4); N = Nappe([b, ma, mb, c]); M.nappe(N, [2, 1, 1], [1, 2, 2, 2], 'noir', bords='adf', r=0.004, prof=0.014, inverse=True); M.vis([N.en(0.35, k)[0] for k in (0.5, 3.3)], None, 0.0065, 'btr'); M.rainure(N.ligne(0.62, 0.25, 3.7, 30), 0.0035, 0.0014, 0.4)
    cav = lambda a, b: dict(h=0.0011 * (np.abs(((a + b) / 0.011) % 1 - 0.5) < 0.30) * (np.abs(((a - b) / 0.011) % 1 - 0.5) < 0.30)); p, n = N.en(0.32, 2.6); M.motif(repere(p, V(0, -0.35, 1), np.cross(n, V(0, -0.35, 1))), 0.130, 0.040, cav); M.symetrie(); E.pose(M); console.N = N
    p, n = V(0, 0.980, -0.172), V(0, 1, 0.05); M = Maille('bouchon', 2.0); m = viser(p, p + n); M.tour([(0.047, -0.004), (0.045, 0.006), (0.037, 0.008), (0.035, 0.027), (0, 0.032)], 16, 'noir', m, vif=32)
    for k in range(24): a = 2 * math.pi * k / 24; M.nervure(app(m, np.array([(0.037 * math.cos(a), 0.037 * math.sin(a), 0.010), (0.0355 * math.cos(a), 0.0355 * math.sin(a), 0.024)])), 0.0045, 0.0014)
    t = A.ecrire('ESSENCE', 64, 1.1, 0, (158, 158, 160)); M.autocollant(repere(app(m, V(0, 0, 0.031)), (1, 0, 0), (0, 0.05, -1)), 0.048, 0.048 * 64 / t.shape[1], t, epais=0.008); E.pose(M)
    M = Maille('reservoir', 0.4); M.boite((0.230, 0.4025, 0.275), T(0, 0.70125, -0.3225), 'dessous', ch=0.024)                             # réservoir : ferme les jours entre capot, console et flancs
    for sx in (-1, 1): [M.nervure([(sx * 0.115, 0.530, q), (sx * 0.115, 0.670, q)], 0.016, 0.0040) for q in (-0.405, -0.350, -0.295, -0.240)]
    E.pose(M); M = Maille('ventilateur', 0.5); M.boite((0.185, 0.150, 0.130), T(-0.0225, 0.605, -0.820), 'noir', sans='z'); [M.rainure([(-0.115, y, -0.755), (0.070, y, -0.755)], 0.010, 0.004, 0.5) for y in (0.560, 0.590, 0.620, 0.650)]; E.pose(M)   # derrière le radiateur
    # pied de colonne : collerette dans le plan de la console, soufflet biais jusqu’à l’axe
    t = np.linspace(0, 2 * np.pi, 11)[:-1] + rad(18); p, n = sur(N, 0.0001, -0.303); p[0] = 0; n = A._n(n * (0, 1, 1)); m0 = viser(p, p + n, (0, 0, -1)); h = COL - DIR * 0.040; m1 = viser(h, h + DIR, (0, 0, -1)); M = Maille('soufflet_colonne', 1.3); an = lambda m, r, d: app(m, np.column_stack([r * np.cos(t), r * np.sin(t), 0 * t + d])); B = [an(m0, 0.045, -0.002), an(m0, 0.044, 0.0040), an(m0, 0.036, 0.0050)]
    for i, (k, r) in enumerate(((0.10, 0.0290), (0.24, 0.0345), (0.38, 0.0250), (0.52, 0.0300), (0.66, 0.0215), (0.80, 0.0255), (0.96, 0.0175))): B.append(an(m0, r, 0.006) * (1 - k) + an(m1, r, 0.0) * k)
    M.anneaux(B, 'caoutchouc', vif=80); M.vis([app(m0, (0.0400 * math.cos(q), 0.0400 * math.sin(q), 0.0045)) for q in np.radians((90, 210, 330))], n, 0.0034, 'croix'); E.pose(M)


def commandes():
    """ce que la main et le pied droits trouvent : sélecteur de vitesses et sa grille, contacteur, prise 12 V, pédale de frein"""
    N = console.N; p, n = N.en(0.66, 2.95); n = n if n[1] > 0 else -n; x = A._n(V(0, -0.30, 1) - n * (n @ V(0, -0.30, 1))); m = repere(p + n * 0.0008, x, np.cross(n, x)); M = Maille('selecteur', 2.0)                             # x : vers l’arrière, y : vers l’axe
    M.extrude(trace([(-0.050, -0.021, 0.007), (0.050, -0.021, 0.007), (0.050, 0.021, 0.007), (-0.050, 0.021, 0.007)], 2), 0.0032, m, 'acier_noir', ch=0.0010); u = [(-0.038, 0.0035), (0.038, 0.0035)]; M.rainure([app(m, (a, b, 0.0032)) for a, b in u], 0.0088, 0.0040, 1.0)
    for k, l in enumerate('HLRNP'): a = -0.036 + 0.018 * k; t = A.ecrire(l, 64, 1.2, 0, (214, 214, 210)); M.autocollant(m @ T(a, -0.0120, 0.0032) @ R((0, 0, 1), 90), 0.0072 * t.shape[1] / 64, 0.0072, t, epais=0.004, relief=0.0); M.rainure([app(m, (a, 0.0035, 0.0032)), app(m, (a, 0.0095, 0.0032))], 0.0070, 0.0040, 1.0)
    M.vis([app(m, (a, 0.0, 0.0032)) for a in (-0.0455, 0.0455)], n, 0.0032, 'btr'); a = app(m, (0.018, 0.0035, 0.002)); b = a + n * 0.060 + V(0, 0.030, -0.004); M.tube(lisse([a, a + n * 0.026 + V(0, 0.004, 0), b], 2), 0.0050, 6, 'zingue'); d = A._n(b - a); M.tour([(0.0080, -0.014), (0.0160, 0.003), (0.0125, 0.0140), (0, 0.0175)], 9, 'noir_lisse', viser(b, b + d), vif=75, bande=True); M.tour([(0.0125, 0.000), (0.0095, 0.006), (0.0062, 0.010)], 8, 'caoutchouc', viser(a, a + n), vif=60, bande=True); E.pose(M)
    M = Maille('contact', 2.2); p, n = sur(N, 0.058, -0.232); p, n = p * (-1, 1, 1), n * (-1, 1, 1); m = viser(p, p + n, (0, 0, -1)); M.tour([(0.0165, -0.001), (0.0160, 0.0050), (0.0118, 0.0062), (0, 0.0058)], 12, 'noir_lisse', m, vif=35, mats=['zingue', 'zingue', 'noir_lisse']); M.boite((0.0032, 0.0090, 0.0120), m @ T(0, 0, 0.0115), 'zingue', sans='z'); M.boite((0.0070, 0.0240, 0.0170), m @ T(0, 0, 0.0255), 'noir', ch=0.0028)
    t = A.ecrire('ON OFF', 40, 1.1, 0, (190, 190, 188)); M.autocollant(m @ T(0, 0, 0.0055), 0.0230, 0.0230 * 40 / t.shape[1], t, epais=0.0015, relief=0.0); E.pose(M)
    M = Maille('prise', 2.0); p, n = sur(N, 0.058, -0.232); m = viser(p, p + n, (0, 0, -1)); M.tour([(0.0170, -0.001), (0.0165, 0.0050), (0.0150, 0.0060), (0.0145, 0.0095), (0, 0.0105)], 12, 'caoutchouc', m, vif=35); t = A.ecrire('12 V', 56, 1.15, 0, (196, 196, 194)); M.autocollant(m @ T(0, 0, 0.0100), 0.0190, 0.0190 * 56 / t.shape[1], t, epais=0.004, relief=0.0002); E.pose(M)
    M = Maille('pedale', 1.5); c = V(0.300, 0.452, -0.128); n = A._n(V(-0.05, 0.62, 0.78)); m = repere(c, (1, 0, 0), np.cross(n, (1, 0, 0))); M.extrude(trace([(-0.030, -0.0175, 0.005), (0.030, -0.0175, 0.005), (0.030, 0.0175, 0.005), (-0.030, 0.0175, 0.005)], 1), 0.0070, m, 'acier_noir', ch=0.0015)
    M.motif(m @ T(0, 0, 0.0070), 0.056, 0.032, lambda a, b: dict(h=0.0024 * (np.abs(((b / 0.0072) % 1) - 0.5) < 0.24) * (np.abs(((a / 0.0100) % 1) - 0.5) < 0.38)), 0.004); M.tube([c - n * 0.001, c + V(-0.018, -0.014, -0.030), c + V(-0.060, 0.004, -0.076), c + V(-0.088, 0.018, -0.100)], 0.0075, 6, 'acier_noir', plat=0.75); E.pose(M)


def selle():
    """assise galbée, fermée tout autour : la jupe descend entre les flancs, à quelques millimètres ; l’arrière s’arrondit jusqu’au coffre"""
    z = np.array((-0.112, -0.040, 0.080, 0.200, 0.310, 0.420, 0.484, 0.519, 0.540, 0.549)); yc = np.array((0.893, 0.922, 0.905, 0.900, 0.907, 0.932, 0.941, 0.932, 0.903, 0.872)); w = np.array((0.066, 0.095, 0.121, 0.146, 0.163, 0.168, 0.162, 0.146, 0.112, 0.070)); yb = np.array((0.858, 0.842, 0.818, 0.806, 0.800, 0.816, 0.826, 0.830, 0.832, 0.833)); fl = np.array([float(FLANC.h((q, 0.83 if q < 0 else 0.81))[0]) for q in np.clip(z, -0.10, 0.31)]) - 0.006; wb = np.where(z < 0.33, fl, 0.177); wb[0] = 0.110; wb[1] = min(wb[1], 0.140); wb[-4:] = 0.172, 0.155, 0.120, 0.077
    co = np.array((1, 1, 1, 1, 1, 1, 1, 0.9, 0.6, 0.3)); f = lambda k, dy: np.column_stack([w * k, yc - dy * co, z]); c, s1, s2, s3 = f(0, 0), f(0.52, 0.002), f(0.88, 0.013), f(1.050, 0.034); mi = np.column_stack([np.maximum(wb * 0.45 + w * 1.05 * 0.55, w * 1.04), yb * 0.45 + (yc - 0.034 * co) * 0.55, z]); b = np.column_stack([wb, yb, z])
    M = Maille('selle', 1.35); N = Nappe([b, mi, s3, s2, s1, c]); M.nappe(N, 1, [1, 1, 2, 2, 2, 1, 1, 1, 1], 'skai', bords='af', r=0.006, prof=0.020, inverse=True)
    M.rainure(N.ligne(2.55, 0.12, 7.6, 80), 0.0046, 0.0020, 0.55); M.couture(N.ligne(2.74, 0.12, 7.6, 170), 0.0060, (90, 90, 92), 0.0012)                       # joints des trois pièces de skaï, surpiqûre sur le bord
    for k in (1.55, 4.05): M.rainure(N.travers(k, 2.55, 5.0, 30), 0.0046, 0.0020, 0.55); M.couture(N.travers(k + 0.075, 2.60, 5.0, 60), 0.0060, (90, 90, 92), 0.0012)
    M.nervure(N.ligne(0.40, 0.0, 9.0, 90), 0.0060, 0.0028); M.rainure(N.ligne(0.58, 0.0, 9.0, 90), 0.0030, 0.0014, 0.7)                                         # passepoil au-dessus de l’embase
    M.symetrie(); E.pose(M)


def marchepieds():
    x = [(0.578, 0.352, 0.45), (0.579, 0.389, 0.62), (0.561, 0.393, 0.80), (0.546, 0.372, 1), (0.244, 0.372, 1), (0.212, 0.450, 0.55), (0.200, 0.532, 0.10), (0.186, 0.535, 0.0)]; z = (-0.272, -0.250, -0.215, 0.236, 0.268, 0.288); dy, dx = (0.150, 0.055, 0.0, 0.0, 0.055, 0.150), (-0.026, -0.011, 0.0, 0.0, -0.011, -0.026)
    G = [[V(a + (e if i < 4 else 0), b + d * f, c) for c, d, e in zip(z, dy, dx)] for i, (a, b, f) in enumerate(x)]; M = Maille('marchepied', 1.0); N = Nappe(G, plis_r=(1, 2, 3, 4, 5, 6), plis_k=(1, 2, 3, 4)); M.nappe(N, 1, [1, 1, 1, 1, 1], 'noir', bords='a', r=0.003, prof=0.012, inverse=True)
    pic = lambda a, b: dict(h=0.0042 * np.clip(1.7 - np.maximum(np.abs(((a / 0.030) % 1) - 0.5), np.abs(((b / 0.030 + 0.5 * (np.floor(a / 0.030) % 2)) % 1) - 0.5)) * 6.0, 0, 1)); M.motif(T(0.395, 0.372, 0.012) @ R((1, 0, 0), -90), 0.270, 0.400, pic, 0.012)
    for xx in (0.268, 0.300): M.motif(T(xx, 0.372, 0.012) @ R((1, 0, 0), -90), 0.014, 0.300, lambda a, b: dict(h=-0.004, col=(9, 9, 9), op=(np.abs(((b / 0.060) % 1) - 0.5) < 0.36) * 1.0), 0.012)
    M.nervure(N.travers(1.5, 5.15, 5.85, 8), 0.016, 0.004); M.nervure(N.travers(2.5, 5.15, 5.85, 8), 0.016, 0.004); M.nervure(N.travers(3.5, 5.15, 5.85, 8), 0.016, 0.004); E.paire(M, loin=0.75)
    M = Maille('dessous_pieds', 0.45); g = [[p - V(0.002 if i == 0 else 0, 0.006, 0) for p in G[i][1:5]] for i in (1, 3, 4, 5)]; N = Nappe(g, plis_r=(1, 2), plis_k=(1, 2)); M.nappe(N, 1, 1, 'dessous')                                                    # le dessous, propre à lui
    for q in (0.30, 0.55, 0.80): M.nervure(N.points([1 + q], np.linspace(1.05, 1.95, 12))[0], 0.018, 0.0045)
    E.paire(M, loin=0.0)
    M = Maille('repose_pied', 1.3); M.extrude(trace([(0.262, -0.036, 0.01), (0.520, -0.036, 0.012), (0.520, 0.076, 0.012), (0.262, 0.076, 0.01)], 1), 0.024, T(0, 0.375, 0) @ R((1, 0, 0), 90) @ Ech(1, 1, -1), 'acier_noir', ch=0.004)
    M.motif(T(0.391, 0.400, 0.020) @ R((1, 0, 0), -90), 0.236, 0.096, lambda a, b: dict(h=0.0034 * (np.abs(((b / 0.0165) % 1) - 0.5) < 0.24) * (np.abs(((a / 0.014) % 1) - 0.5) < 0.36)), 0.008); M.vis([(0.285, 0.400, 0.020), (0.497, 0.400, 0.020)], (0, 1, 0), 0.0065, 'six'); E.paire(M)
    # tablier : de l’aile avant au marchepied
    J = np.array(xyz(JOI_AV)); o = J[7:10] + V(-0.004, 0, 0); i = np.array([(0.200, 0.834, -0.346), (0.200, 0.660, -0.292), (0.205, 0.500, -0.268)]); m = (o + i) / 2 + V(0, 0.0, 0.006); m[0] = (0.360, 0.757, -0.322); M = Maille('tablier', 0.9); N = Nappe([o, m, i]); M.nappe(N, 2, 1, 'noir', bords='azdf', r=0.0, prof=0.010, inverse=True)
    for u in (0.45, 0.80, 1.15, 1.50): M.nervure(N.points([u], np.linspace(0.45, 1.75, 16))[0], 0.012, 0.0035)
    K = Maille('tablier_loin'); K.nappe(N, 1, 1, 'noir', inverse=True); E.paire(M, loin=A.de_loin(K, M))
    J = np.array(xyz(JOI_AR)); o = J[0:3] + V(-0.004, 0, 0); i = np.array([(0.205, 0.500, 0.290), (0.205, 0.640, 0.303), (0.192, 0.764, 0.322)]); m = (o + i) / 2 + V(0, 0, -0.006); M = Maille('tablier_ar', 0.9); N = Nappe([o, m, i]); M.nappe(N, 2, 1, 'noir', bords='azdf', r=0.0, prof=0.010, inverse=True)
    for u in (0.45, 0.80, 1.15, 1.50): M.nervure(N.points([u], np.linspace(0.25, 1.55, 16))[0], 0.012, 0.0035)
    K = Maille('tablier_ar_loin'); K.nappe(N, 1, 1, 'noir', inverse=True); E.paire(M, loin=A.de_loin(K, M))


# ===================================================================== porte-bagages, pare-chocs, treuil, queue
def porte_bagages():
    for nom, y, z0, z1, x0, x1, pieds, N in (('av', 0.955, -0.985, -0.440, 0.405, 0.385, (-0.905, -0.500), ailes.av), ('ar', 0.897, 0.560, 1.045, 0.372, 0.400, (0.640, 0.940), ailes.ar)):
        M = Maille('rack_' + nom, 0.9); r = 0.0125; n = 5 if nom == 'av' else 4; xb = 0.300
        M.tube(coude([(0, y, z0), (x0, y, z0), (x1, y, z1), (0, y, z1)], (0, 0.075, 0.075, 0), 3), r, 7)
        M.tube([(xb, y - 0.0125, z0 + 0.008), (xb, y - 0.0125, z1 - 0.008)], 0.0095, 6)          # longeron, à l’aplomb des pieds
        s = -1 if nom == 'av' else 1; zz = z0 if nom == 'av' else z1; M.tube(coude([(0.235, y, zz), (0.235, y + 0.048, zz + s * 0.004), (0, y + 0.048, zz + s * 0.004)], (0, 0.03, 0), 3), 0.0095, 6); soudure(M, V(0.235, y + 0.0115, zz), V(0, 1, 0), 0.0105)                          # ridelle
        for z in pieds:
            p, nn = sur(N, xb - 0.004, z); M.menu = True; M.tube([V(xb, y - 0.018, z), p + nn * 0.002], 0.0095, 6); patte(M, p, nn, V(1, 0, 0), 0.052, 0.030); soudure(M, V(xb, y - 0.021, z), V(0, -1, 0), 0.0100); M.menu = False
        demi(M); D = Maille(); X = (x0 + x1) / 2; D.boite((2 * X - 0.010, 0.006, 0.030), T(0, 0.002, 0), 'acier_noir', sans='xX')                                    # lattes : un seul patron, d’un bord à l’autre
        for sg in (-1, 1): D.vis((sg * xb, 0.005, 0), (0, 1, 0), 0.0055, 'btr'); D.cordon([(sg * (X - 0.006), 0.006, -0.015), (sg * (X - 0.006), 0.006, 0.015)], 0.006, False)
        t = (np.arange(n) + 0.9) / (n + 0.8); M.repete(D, [T(0, y, z0 + (z1 - z0) * q) @ Ech((x0 + (x1 - x0) * q) / X, 1, 1) for q in t])
        K = Maille('rack_loin'); K.tube([(-x0, y, z0), (x0, y, z0), (x1, y, z1), (-x1, y, z1), (-x0, y, z0)], r, 3); K.tube([(-0.235, y, zz), (-0.226, y + 0.048, zz + s * 0.004), (0.226, y + 0.048, zz + s * 0.004), (0.235, y, zz)], 0.0110, 3)
        for q in t: zl, xl = z0 + (z1 - z0) * q, x0 + (x1 - x0) * q; K.facette([(-xl, y + 0.005, zl - 0.015), (xl, y + 0.005, zl - 0.015), (xl, y + 0.005, zl + 0.015), (-xl, y + 0.005, zl + 0.015)], (0, 1, 0))
        for sg in (-1, 1):
            K.facette([(sg * xb - 0.010, y - 0.010, z0), (sg * xb + 0.010, y - 0.010, z0), (sg * xb + 0.010, y - 0.010, z1), (sg * xb - 0.010, y - 0.010, z1)], (0, 1, 0))
            for z in pieds: p = sur(N, xb - 0.004, z)[0]; d = 0.0075 * s; K.facette([(sg * (xb - 0.0075), y - 0.012, z - d), (sg * (xb + 0.0075), y - 0.012, z + d), (sg * (xb + 0.0075), p[1], z + d), (sg * (xb - 0.0075), p[1], z - d)], (sg, 0, -s))
        E.pose(M, loin=A.de_loin(K, M))


def demi(M):
    """retire les faces à gauche de l’axe, puis ajoute le reflet"""
    Vv = np.array(M.v); g = [k for k, f in enumerate(M.f) if Vv[list(f), 0].max() > 1e-5]
    for q in ('f', 'uv', 'nn', 'c', 'us', 'src'): setattr(M, q, [getattr(M, q)[k] for k in g])
    neuf = {k: i for i, k in enumerate(g)}; M.src = [None if q is None else (neuf[q[0]], q[1]) for q in M.src]
    for i, p in enumerate(M.v):
        if p[0] < 0: M.v[i] = (0.0, p[1], p[2])
    M.symetrie(); return M


def pare_chocs():
    M = Maille('pare_chocs', 1.0); r = 0.0165
    M.tube(coude([(0.150, 0.372, -0.905), (0.160, 0.420, -1.012), (0.165, 0.540, -1.043), (0.158, 0.735, -1.018), (0, 0.735, -1.022)], (0, 0.05, 0.06, 0.055, 0), 3), r, 8)
    M.tube(coude([(0.163, 0.600, -1.040), (0.292, 0.603, -1.030), (0.322, 0.553, -1.016), (0.280, 0.500, -1.018), (0.164, 0.496, -1.036)], (0, 0.045, 0.030, 0.045, 0), 2), 0.0130, 7); M.tube([(0, 0.560, -1.041), (0.165, 0.560, -1.041)], 0.0130, 7)
    a, b = V(0.163, 0.622, -1.037), V(0.153, 0.590, -0.966); M.menu = True; M.tube([a, b], 0.0110, 6); patte(M, b, A._n(a - b), V(0, 1, 0.2), 0.044, 0.040); M.menu = False                                          # patte haute : sur la façade, sous l’optique
    M.extrude(trace([(-0.024, -0.052, 0.006), (0.020, -0.052, 0.006), (0.020, 0.040, 0.010), (-0.010, 0.040, 0.010)], 1), 0.005, T(0.1475, 0.395, -0.945) @ R((0, 1, 0), 90), 'acier_noir', faces='Zz')                                             # platine boulonnée au cadre
    M.vis([(0.1525, 0.372, -0.945), (0.1525, 0.412, -0.945)], (1, 0, 0), 0.0065, 'six')
    for p, a, q in ((V(0.151, 0.560, -1.041), (1, 0, 0), 0.0135), (V(0.180, 0.601, -1.040), (1, 0, 0), 0.0135), (V(0.178, 0.4965, -1.034), (1, 0, 0), 0.0135), (a + (b - a) * 0.22, b - a, 0.0118)): m = viser(p, p + np.array(a)); M.cordon([app(m, (q * math.cos(t), q * math.sin(t), 0)) for t in np.linspace(0, 2 * np.pi, 13)[:-1]], 0.008)
    demi(M); K = Maille('pare_chocs_loin'); K.tube([(0.150, 0.372, -0.905), (0.163, 0.450, -1.024), (0.161, 0.712, -1.021), (0.132, 0.735, -1.019), (0, 0.735, -1.022)], r, 4)
    K.tube([(0.163, 0.600, -1.040), (0.288, 0.602, -1.030), (0.319, 0.553, -1.016), (0.276, 0.501, -1.018), (0.164, 0.496, -1.036)], 0.0135, 3); K.tube([(0, 0.560, -1.041), (0.165, 0.560, -1.041)], 0.0135, 3); K.symetrie(); E.pose(M, loin=A.de_loin(K, M))
    # treuil : flasques, moteur et réducteur nervurés, tambour (pièce mobile), guide à rouleaux, câble, crochet
    x, y, z = F['treuil']; c = V(0, y + 0.006, -0.893); M = Maille('treuil', 0.9)
    for s, l in ((-1, 0.112), (1, 0.078)):
        M.boite((0.012, 0.122, 0.108), T(s * 0.062, c[1], c[2]), 'noir', sans='yY'); m = T(s * 0.068, c[1], c[2]) @ R((0, 1, 0), 90 * s); M.tour([(0.050, 0), (0.050, l * 0.86), (0.040, l), (0, l + 0.002)], 12, 'noir', m, vif=32)
        M.vis([app(m, (0.040 * math.cos(a), 0.040 * math.sin(a), l)) for a in np.radians((45, 135, 225, 315))], None, 0.0040, 'btr'); M.rainure([app(m, (0.050 * math.cos(a), 0.050 * math.sin(a), l * 0.30)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.0026, 0.0014, 0.7, True)
        for a in range(0, 360, 30): M.nervure(app(m, np.array([(0.0505 * math.cos(rad(a)), 0.0505 * math.sin(rad(a)), 0.012), (0.0505 * math.cos(rad(a)), 0.0505 * math.sin(rad(a)), l * 0.80)])), 0.006, 0.0022)
    M.boite((0.250, 0.006, 0.120), T(0, c[1] - 0.064, c[2]), 'acier_noir', sans='xX'); g = z + 0.010                                                                                 # g : axe des rouleaux couchés
    G = Galbe('xy', lambda x, y: 0 * x + g + 0.030, sens=-1); M.decoupe(G, trace([(x + a * 0.095, y + b * 0.0375, 0.008) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 1), 'acier_noir', trous=[rectangle(0.146, 0.034, 0, 1, x, y)], pas=0.0, r=0.0, prof=0.005)              # étrier de 190 × 75, quatre vis
    M.vis([(a * 0.087, y + b * 0.0295, g + 0.030) for a in (-1, 1) for b in (-1, 1)], (0, 0, -1), 0.0055, 'six')
    for a in (-1, 1):
        M.boite((0.005, 0.072, 0.048), T(a * 0.0925, y, g + 0.008), 'acier_noir', sans='Z'); M.boite((0.030, 0.005, 0.040), T(a * 0.0760, y + 0.0350, g + 0.004), 'acier_noir', sans='Z'); M.boite((0.030, 0.005, 0.040), T(a * 0.0760, y - 0.0350, g + 0.004), 'acier_noir', sans='Z')
    Q = Maille(); Q.tube([(-0.0895, 0, 0), (0.0895, 0, 0)], 0.0110, 10, 'zingue'); M.repete(Q, [T(0, y + 0.0215, g + 0.010), T(0, y - 0.0215, g + 0.010)]); Q = Maille(); Q.tube([(0, -0.0325, 0), (0, 0.0325, 0)], 0.0110, 10, 'zingue'); M.repete(Q, [T(-0.0745, y, g - 0.011), T(0.0745, y, g - 0.011)])
    M.tube([(0.018, y + 0.034, c[2]), (0, y, g), (0, y, z - 0.002)], 0.0032, 5, 'acier')
    # chape, axe, crochet forgé, linguet, sangle
    M.tour([(0.0060, 0.0), (0.0078, 0.005), (0.0072, 0.022)], 7, 'zingue', viser((0, y, z), (0, y, z - 1)), vif=40, bande=True)                                     # cosse sertie ; le câble sort en (0, 0,46, −0,98)
    for a in (-1, 1): M.boite((0.0034, 0.017, 0.026), T(a * 0.0070, y - 0.001, z - 0.030), 'zingue', sans='')
    M.tour([(0, -0.0125), (0.0042, -0.0120), (0.0042, 0.0120), (0, 0.0125)], 6, 'acier', T(0, y - 0.002, z - 0.036) @ VERS_X, vif=30)
    o = V(0, y - 0.002, z - 0.036); h = lisse([o + V(0, 0.004, 0.001), o + V(0, -0.010, -0.002), o + V(0, -0.026, -0.013), o + V(0, -0.046, -0.014), o + V(0, -0.060, -0.001), o + V(0, -0.058, 0.017), o + V(0, -0.044, 0.024)], 8); M.tube(h, np.interp(np.linspace(0, 1, len(h)), [0, 0.12, 0.45, 0.75, 1], [0.0062, 0.0056, 0.0085, 0.0072, 0.0030]), 6, 'rouge_mat', bouts='df', plat=1.25, haut=(1, 0, 0))
    M.boite((0.0080, 0.0022, 0.040), viser(o + V(0, -0.014, 0.001), o + V(0, -0.050, 0.021), (0, 0, 1)) @ T(0, 0, 0.0205), 'zingue', sans='')                                          # linguet à ressort
    w = lisse([o + V(0, -0.0525, -0.004), o + V(0, -0.075, 0.004), o + V(0, -0.105, 0.0), o + V(0, -0.118, -0.007), o + V(0, -0.103, -0.012), o + V(0, -0.074, -0.011), o + V(0, -0.0535, -0.005)], 8); S_ = Nappe([[p + V(a, 0, 0) for p in w] for a in (-0.0115, 0.0115)]); M.nappe(S_, 1, 1, 'rouge_mat')        # courte sangle de prise
    for a in (0.14, 0.86): M.couture(S_.ligne(a, 0.3, 7.7, 40), 0.0050, (196, 190, 178), 0.0012)
    K = Maille('treuil_loin'); K.boite((0.290, 0.105, 0.105), T(0, c[1], c[2]), 'noir', sans='z'); q = g - 0.014; K.facette([(-0.095, y - 0.0375, q), (0.095, y - 0.0375, q), (0.095, y + 0.0375, q), (-0.095, y + 0.0375, q)], (0, 0, -1), 'acier_noir')
    for a in (-1, 1): K.facette([(-0.085, y + a * 0.0215 - 0.010, q - 0.004), (0.085, y + a * 0.0215 - 0.010, q - 0.004), (0.085, y + a * 0.0215 + 0.010, q - 0.004), (-0.085, y + a * 0.0215 + 0.010, q - 0.004)], (0, 0.3, -1), 'zingue')
    K.tube([(0, y - 0.010, z - 0.036), (0, y - 0.118, z - 0.044)], 0.0130, 3, 'rouge_mat', plat=0.7); E.pose(M, loin=A.de_loin(K, M))
    E.piece('treuil', pivot=c, axe=(1, 0, 0)); M = Maille('tambour', 1.2); M.tour([(0.052, -0.056), (0.052, -0.052), (0.035, -0.051), (0.035, 0.051), (0.052, 0.052), (0.052, 0.056)], 14, 'acier', T(*c) @ VERS_X, vif=30, mats=['acier_noir', 'acier_noir', 'acier', 'acier_noir', 'acier_noir'])
    for k in range(15): xx = -0.049 + k * 0.007; M.nervure(np.array([(xx, c[1] + 0.035 * math.cos(a), c[2] + 0.035 * math.sin(a)) for a in np.linspace(0, 2 * np.pi, 33)[:-1]]), 0.0068, 0.0030, True, 0.05); M.rainure(np.array([(xx + 0.0035, c[1] + 0.035 * math.cos(a), c[2] + 0.035 * math.sin(a)) for a in np.linspace(0, 2 * np.pi, 33)[:-1]]), 0.0016, 0.0010, 0.8, True)      # câble en couches
    E.pose(M, 'treuil')


QUEUE = Galbe('xy', [(0, 0.806, 1.004), (0, 0.706, 1.026), (0, 0.636, 1.016), (0.22, 0.806, 1.006), (0.22, 0.706, 1.030), (0.22, 0.626, 1.018), (0.45, 0.771, 0.982), (0.45, 0.686, 1.022), (0.43, 0.606, 1.034)], sym=True, lisser=1e-6)
FEU = trace([(0.232, 0.702, 0.012), (0.438, 0.676, 0.018), (0.474, 0.752, 0.014), (0.262, 0.779, 0.012)], 3)


def queue():
    M = Maille('queue', 1.05); D = QUEUE; gr = trace([(0, 0.676), (0.150, 0.676, 0.018), (0.182, 0.758, 0.018), (0, 0.758)], 2)
    ext = [tuple(q) for q in trace([(0, 0.758), (0, 0.800), (0.205, 0.798), (0.322, 0.784), (0.506, 0.756, 0.006), (0.489, 0.686), (0.440, 0.606, 0.012), (0.330, 0.602, 0.02), (0.300, 0.652, 0.03), (0.170, 0.652, 0.03), (0.130, 0.612, 0.03), (0, 0.612), (0, 0.676)], 2)]
    P = np.array(ext + [tuple(q) for q in gr[::-1] if q[0] > 1e-6]); M.decoupe(D, P, 'noir', trous=[FEU], pas=0.07, r=0.004, prof=0.014, axe=True); s = lambda *l: D.p(np.array(l)); M.vis(s((0.205, 0.781), (0.415, 0.630), (0.090, 0.634), (0.480, 0.745)), None, 0.0075, 'agrafe'); M.rainure(D.p(lisse([(0.205, 0.677), (0.330, 0.659), (0.462, 0.657)], 16)), 0.0035, 0.0014, 0.4)
    K = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) - 0.016); fo = trace([(0, 0.674), (0.153, 0.674), (0.186, 0.761), (0, 0.761)], 0); M.decoupe(K, fo, 'noir_mat', pas=0.0, bords=False, axe=True)
    for y in (0.696, 0.718, 0.740): x1 = np.interp(y, [0.676, 0.758], [0.150, 0.182]) + 0.004; a, b = K.p((0, y))[0], K.p((x1, y))[0]; m = repere((a + b) / 2 + V(0, 0, 0.008), b - a, (0, 1, 0.25)); M.boite((np.linalg.norm(b - a), 0.0100, 0.016), m, 'noir_lisse', sans='xXz', effile=(1, 0.6))
    M.symetrie(); E.pose(M)
    # feu : cuvette à réflecteur prismatique, guide de lumière en C, clignotant ; une seule glace fumée, bombée
    M = Maille('feu_ar', 1.7); d = A._dehors(FEU); h, n = D.p(FEU), D.n(FEU); K = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) - 0.017); bo = FEU - d * 0.004; fo = K.p(bo); c = M.carte('noir_lisse', 1.0, True); a, b = [M.som(p - q * 0.010) for p, q in zip(h, n)], [M.som(p) for p in fo]; N = len(FEU)
    for i in range(N): M.face((a[(i + 1) % N], b[(i + 1) % N], b[i], a[i]), c)
    M.decoupe(K, bo, 'feu_fond', pas=0.0, bords=False); p0 = K.p((0.352, 0.7275))[0]; m = repere(p0, V(1, -0.13, 0), V(0.13, 1, 0)); pri = lambda u, v: dict(h=0.0016 * (np.abs(((u + v) / 0.0085) % 1 - 0.5) + np.abs(((u - v) / 0.0085) % 1 - 0.5)), op=(np.abs(v) < 0.021) * (np.abs(u) < 0.078) * 1.0); M.motif(m, 0.180, 0.060, pri, 0.02)
    G = K.p(coude([(0.292, 0.7635, 0), (0.4515, 0.7430, 0), (0.4290, 0.6920, 0), (0.2640, 0.7135, 0)], (0, 0.010, 0.010, 0), 4)[:, :2]); M.jonc(G, 0.0125, 0.0100, K.n(G[:, :2]), 3, 'feu', dens=1.1); u = K.p(np.array([(0.300, 0.7345), (0.412, 0.7200)])); M.jonc(u, 0.0125, 0.0080, K.n(u[:, :2]), 3, 'ambre'); av = lambda P, e: K.p(np.asarray(P, float)[:, :2]) + V(0, 0, e); f = [('feu_fond', av(FEU + d * 0.002, 0.010)[::2], V(0, 0, 1))]
    f += [('feu', av([p + w * 0.007, q + w * 0.007, q - w * 0.007, p - w * 0.007], 0.014), V(0, 0, 1)) for p, q, w in (((0.292, 0.7635), (0.4515, 0.7430), V(0.13, 1)), ((0.4290, 0.6920), (0.2640, 0.7135), V(0.13, 1)), ((0.4515, 0.7430), (0.4290, 0.6920), V(1, -0.4))) for p, q in ((V(*p), V(*q)),)]; E.paire(M, loin=A.plaques_loin(M, f))
    M = Maille('glace_ar', 0.9); K2 = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) + 0.0008 + 0.0035 * A.marche(0, 0.028, A.dist_ligne(np.column_stack([x, y]), FEU, True)[0])); M.decoupe(K2, FEU - d * 0.0022, 'verre_rouge', pas=0.045, r=0.0, prof=0.0, bords=False); E.paire(M, loin=0)
    M = Maille('catadioptre', 1.3); K = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) + 0.003); M.decoupe(K, trace([(0.345, 0.618, 0.006), (0.425, 0.616, 0.006), (0.437, 0.641, 0.006), (0.352, 0.643, 0.006)], 1), 'feu_cata', pas=0.0, r=0.002, prof=0.008); M.motif(repere(K.p((0.390, 0.630))[0], (1, 0, 0), (0, 1, 0)), 0.080, 0.022, lambda a, b: dict(h=0.0010 * (np.abs((a / 0.0045) % 1 - 0.5) + np.abs((b / 0.0045) % 1 - 0.5))), 0.012); E.paire(M)
    # coffre entre selle et queue, attelage
    z = (0.505, 0.640, 0.800, 0.920, 1.002); y0 = (0.826, 0.846, 0.850, 0.841, 0.808); c = [V(0, y, q) for y, q in zip(y0, z)]; b = [V(x, y - 0.004, q) for x, y, q in zip((0.183, 0.202, 0.202, 0.202, 0.202), y0, z)]; M = Maille('coffre', 0.9); N = Nappe([b, c]); M.nappe(N, 2, 2, 'noir', bords='adf', r=0.004, prof=0.030, inverse=True)
    M.rainure(np.array([N.en(0.2, 1.3)[0], N.en(0.2, 3.3)[0], N.en(1.0, 3.3)[0]]), 0.004, 0.002, 0.7); M.rainure(np.array([N.en(0.2, 1.3)[0], N.en(1.0, 1.3)[0]]), 0.004, 0.002, 0.7); M.symetrie(); E.pose(M); etiquette(M, N, 1.0, 3.42, 1, 92, 17, 'CHARGE MAXI 80 KG', (), (222, 219, 208))
    M = Maille('attelage', 1.0); M.extrude(trace([(-0.045, 0, 0.004), (0.045, 0, 0.004), (0.030, 0.150, 0.02), (-0.030, 0.150, 0.02)], 2), 0.008, T(0, 0.396, 0.900) @ R((1, 0, 0), 90), 'acier_noir', faces='Zz', ch=0.0)
    M.tour([(0.0165, 0.0), (0.0118, 0.008), (0.0118, 0.0205), (0.0217, 0.0285), (0.0250, 0.0410), (0.0212, 0.0540), (0.0100, 0.0622), (0, 0.0624)], 11, 'acier_gras', T(0, 0.399, 1.022) @ R((1, 0, 0), -90), vif=52, bande=True); M.tour([(0.0195, 0.0), (0.0195, 0.0035), (0.0150, 0.0036), (0.0145, 0.0150), (0, 0.0152)], 6, 'zingue', T(0, 0.388, 1.022) @ R((1, 0, 0), 90), vif=30)
    M.boite((0.050, 0.050, 0.140), T(0, 0.366, 0.892), 'acier_noir'); M.tube([(-0.115, 0.334, 0.842), (0.115, 0.334, 0.842)], 0.0140, 6); M.boite((0.070, 0.050, 0.008), T(0, 0.352, 0.858), 'acier_noir', sans='z'); M.vis([(sg * 0.025, 0.366, q) for sg in (-1, 1) for q in (0.850, 0.930)], None, 0.0060, 'six')
    K = Maille('attelage_loin'); K.facette([(-0.045, 0.403, 0.860), (0.045, 0.403, 0.860), (0.030, 0.403, 1.050), (-0.030, 0.403, 1.050)], (0, 1, 0)); K.facette([(-0.045, 0.403, 0.860), (0.045, 0.403, 0.860), (0.045, 0.334, 0.842), (-0.045, 0.334, 0.842)], (0, 0, 1)); K.tour([(0.012, 0.0), (0.025, 0.040), (0, 0.0624)], 4, 'acier_gras', T(0, 0.399, 1.022) @ R((1, 0, 0), -90)); E.pose(M, loin=A.de_loin(K, M))


# ===================================================================== poste de pilotage
def poste():
    x, y, z = F['mains']; g = 'guidon'; M = Maille('cintre', 1.0); P = coude([(0, 1.094, -0.262), (0.070, 1.094, -0.262), (0.165, 1.150, -0.248), (0.440, 1.1625, -0.205)], (0, 0.05, 0.05, 0), 2); M.tube(P, 0.0112, 8, bouts='f'); demi(M); E.pose(M, g); ax = A._n(P[-1] - P[-2]); o = P[-1]
    po = lambda d: o + ax * d                                                                    # le long de la poignée, depuis le bout
    M = Maille('poignee', 1.8); m = viser(po(-0.140), po(0)); M.tour([(0.0112, 0), (0.0225, 0.001), (0.0225, 0.005), (0.0168, 0.009), (0.0168, 0.134), (0.0190, 0.138), (0.0150, 0.143), (0, 0.144)], 10, 'caoutchouc', m, vif=45, bande=True)
    for k in range(17): zz = 0.0135 + k * 0.0070; M.rainure(np.array([app(m, (0.0170 * math.cos(a), 0.0170 * math.sin(a), zz)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]]), 0.0026, 0.0013, 0.5, True)
    E.paire(M, g)
    # leviers, commodos, gâchette
    M = Maille('levier', 1.3); c = po(-0.182); a = c + V(0.004, 0.0, -0.034); M.tour([(0.0112, -0.0125), (0.0185, -0.0115), (0.0185, 0.0115), (0.0112, 0.0125)], 9, 'acier_noir', viser(c, c + ax), vif=50, bande=True); M.boite((0.030, 0.022, 0.036), repere(c + V(0.003, 0.004, -0.027), ax, (0, 1, 0)), 'acier_noir', ch=0.005)
    m = repere(c + V(0.000, 0.013, -0.030), ax, (0, 0, -1)); M.extrude(trace([(-0.021, -0.016, 0.007), (0.027, -0.016, 0.007), (0.027, 0.014, 0.008), (-0.021, 0.014, 0.008)], 1), 0.026, m, 'noir', ch=0.0025, effile=(0.96, 0.94), vif=50); M.rainure(app(m, np.array([(-0.021, -0.016, 0.019), (0.027, -0.016, 0.019), (0.027, 0.014, 0.019), (-0.021, 0.014, 0.019)])), 0.0024, 0.0012, 0.6, True)
    b = po(-0.004) + V(0, -0.004, -0.046); M.tube(lisse([a, a + V(0.030, 0.0, -0.020), po(-0.090) + V(0, -0.004, -0.058), po(-0.030) + V(0, -0.005, -0.056), b], 6), [0.0066, 0.0064, 0.0061, 0.0060, 0.0060, 0.0056, 0.0050], 6, 'alu_mat', bouts='', plat=1.0, haut=(0, 0, 1)); M.tour([(0.0035, -0.0055), (0.0066, -0.0020), (0.0066, 0.0025), (0, 0.0072)], 7, 'alu_mat', viser(b, b + V(1, 0.0, 0.35)), vif=80, bande=True)
    M.vis([c + V(-0.013, 0.039, -0.030), c + V(0.019, 0.040, -0.028)], (0, 1, 0), 0.0032, 'croix')
    M.tube(lisse([c + V(-0.014, 0.004, -0.022), c + V(-0.055, -0.004, -0.060), (0.120, 1.110, -0.312), (0.050, 1.050, -0.300), (0.026, 0.985, -0.300)], 7), 0.0042, 4, 'caoutchouc'); E.paire(M, g)                                                       # durites et gaines vers la colonne
    M = Maille('gachette', 1.9); c = po(-0.170); m = repere(c, ax, (0, 1, 0)); corps = trace([(-0.025, -0.025, 0.014), (0.020, -0.027, 0.012), (0.022, 0.021, 0.011), (-0.024, 0.022, 0.015)], 2); M.extrude(corps, 0.044, viser(c - ax * 0.024, c + ax), 'noir', ch=0.0035, faces='Zz', effile=(0.94, 0.94), vif=50); M.rainure(app(viser(c - ax * 0.024, c + ax), np.column_stack([corps, np.full(len(corps), 0.021)])), 0.0022, 0.0012, 0.6, True)
    M.tube([app(m, (0.012, -0.020, 0.010)), app(m, (0.022, -0.021, 0.030)), app(m, (0.040, -0.019, 0.046))], [0.0065, 0.0085, 0.0095], 6, 'noir_lisse', bouts='f', plat=0.55, haut=ax); t = A.ecrire('4×4', 48, 1.2, 0, (205, 205, 205)); M.autocollant(m @ T(-0.003, 0.004, 0.026), 0.031, 0.031 * 48 / t.shape[1], t, epais=0.004); E.pose(M, g)
    M = Maille('commodo', 1.7); m = MIROIR @ m @ MIROIR; cg, axg = c * V(-1, 1, 1), ax * V(-1, 1, 1); corps = trace([(-0.024, -0.027, 0.012), (0.024, -0.027, 0.014), (0.024, 0.023, 0.014), (-0.024, 0.023, 0.010)], 2); M.extrude(corps, 0.048, viser(cg - axg * 0.024, cg + axg), 'noir', ch=0.0035, faces='Zz', effile=(0.95, 0.95), vif=50); M.rainure(app(viser(cg - axg * 0.024, cg + axg), np.column_stack([corps, np.full(len(corps), 0.022)])), 0.0022, 0.0012, 0.6, True)
    for u, v, w, h, k in ((-0.012, 0.012, 0.014, 0.010, 'rouge_mat'), (0.010, 0.012, 0.016, 0.010, 'noir_lisse'), (0.0, -0.008, 0.030, 0.010, 'noir_lisse')): M.boite((w, h, 0.008), m @ T(u, v, 0.0265), k, sans='z', effile=(0.85, 0.8))
    E.pose(M, g)
    # protège-mains : coque à bord roulé, moulure saillante, patte d’aluminium au bout du cintre, bride près du commodo
    q = [((0.204, 1.129, 1.154), -0.2880), ((0.226, 1.1195, 1.1705), -0.3040), ((0.268, 1.1125, 1.1870), -0.3230), ((0.330, 1.1085, 1.1965), -0.3320), ((0.392, 1.1080, 1.1965), -0.3190), ((0.440, 1.1115, 1.1890), -0.2860), ((0.465, 1.1190, 1.1760), -0.2450), ((0.4705, 1.1315, 1.1600), -0.2130)]; w = np.array([z_ for _, z_ in q]); L = np.array([a for a, _ in q]); tg = np.gradient(np.column_stack([L[:, 0], w]), axis=0); nn = A._nn(np.column_stack([tg[:, 1], 0 * w, -tg[:, 0]])); nn = nn * np.sign((nn * V(0.25, 0, -1)).sum(1))[:, None]
    G = [[V(a[0], a[1] + (a[2] - a[1]) * t, zz) + n_ * dn for a, zz, n_ in zip(L, w, nn)] for t, dn in ((0, -0.003), (0.40, 0.005), (0.52, 0.0105), (0.62, 0.0055), (1, -0.006))]
    M = Maille('protege_main', 1.15); N = Nappe(G, plis_r=(2,)); M.nappe(N, 1, [1, 1, 1, 2, 1, 1, 1], 'noir', bords='azdf', r={'a': 0.003, 'z': 0.003}, prof=0.0070, ep=0.0045, dos='noir', lache=(2, 1), inverse=False); [M.rainure(N.points(np.linspace(3.15, 3.80, 6), [k])[:, 0], 0.0085, 0.0040, 0.85) for k in (2.25, 2.60, 2.95, 3.30, 3.65)]; M.vis([N.en(1.0, 0.70)[0], N.en(1.0, 6.05)[0]], None, 0.006, 'btr')
    a, b = N.en(1.6, 6.10); M.tube([a - b * 0.004, V(0.462, 1.1500, -0.2080), V(0.4415, 1.1625, -0.2050)], 0.0125, 4, 'alu_mat', plat=0.20, haut=(0, 0.2, 1), a0=45); M.tour([(0.0080, 0), (0.0080, 0.0060), (0, 0.0065)], 6, 'zingue', viser(o, o + ax), vif=30)
    a, b = N.en(1.6, 0.70); r_ = po(-0.236); M.tube([a - b * 0.004, (a + r_) / 2 + V(-0.004, 0.004, 0.0), r_ + V(0, 0, -0.012)], 0.0070, 6, 'acier_noir', plat=0.7); M.tour([(0.0112, -0.0090), (0.0168, -0.0085), (0.0168, 0.0085), (0.0112, 0.0090)], 9, 'acier_noir', viser(r_, r_ + ax), vif=40, bande=True); K = Maille('protege_main_loin'); K.nappe(N, np.array([2.0]), np.array([1.0, 2.5, 4.5, 6.0]), 'noir'); E.paire(M, g, loin=A.de_loin(K, M))
    # colonne, pontets, boîtier d’écran et phare de guidon
    M = Maille('colonne', 0.7); M.tube([COL - DIR * 0.72, COL - DIR * 0.02], 0.0145, 8); M.extrude(rectangle(0.105, 0.052, 0.008, 1), 0.018, viser(COL - DIR * 0.022, COL + DIR, (0, 0, -1)), 'alu', ch=0.002)
    for sx in (-1, 1):
        m = viser(V(sx * 0.034, 1.094, -0.262), V(sx * 0.034, 1.094, -0.262) + DIR, (0, 0, -1)); M.boite((0.026, 0.044, 0.036), m, 'alu', ch=0.004); M.vis([app(m, (0, 0.015, 0.018)), app(m, (0, -0.015, 0.018))], DIR, 0.0042, 'btr'); M.rainure(app(m, np.array([(-0.0131, -0.022, 0.0), (-0.0131, 0.022, 0.0)])), 0.0018, 0.0014, 0.8); M.rainure(app(m, np.array([(0.0131, -0.022, 0.0), (0.0131, 0.022, 0.0)])), 0.0018, 0.0014, 0.8)
    b = COL - DIR * 0.712; M.extrude(trace([(-0.040, 0.085, 0.01), (0.040, 0.085, 0.01), (0.022, -0.020, 0.02), (-0.022, -0.020, 0.02)], 1), 0.010, viser(b, b + DIR, V(0, -0.2, 1)), 'acier_noir', faces='Zz'); E.pose(M, g, loin=A.tube_loin(M, [COL - DIR * 0.30, COL + DIR * 0.02], 0.020))
    n = A._n(V(0, 0.80, 0.60)); c = V(0, 1.186, -0.290); m = repere(c, (1, 0, 0), np.cross(n, (1, 0, 0))); M = Maille('tableau', 1.9)                          # z sort vers le pilote
    M.extrude(trace([(-0.074, -0.044, 0.016), (0.074, -0.044, 0.016), (0.062, 0.050, 0.018), (-0.062, 0.050, 0.018)], 3), 0.034, m @ T(0, 0, -0.030), 'noir', ch=0.005); M.extrude(trace([(-0.062, -0.034, 0.006), (0.062, -0.034, 0.006), (0.053, 0.041, 0.008), (-0.053, 0.041, 0.008)], 1), 0.0012, m @ T(0, 0, 0.0035), 'noir_lisse', dessus='ecran'); ecran(M, m @ T(0, 0, 0.0047)); E.pose(M, g)
    M = Maille('phare_guidon', 1.3); f = V(0, 1.157, -0.354); B = []                                                                                       # phare de guidon : un seul bloc large, en visière
    for w, hh, dz, dy in ((0.054, 0.027, 0.048, -0.002), (0.084, 0.041, 0.028, 0.002), (0.098, 0.043, -0.012, 0.0), (0.0965, 0.0405, -0.0235, -0.002), (0.0890, 0.0335, -0.0265, -0.003), (0.0850, 0.0300, -0.0165, -0.003)): o_ = trace([(-w * 0.86, -hh, 0.018), (w * 0.86, -hh, 0.018), (w, hh * 0.25, 0.020), (w * 0.70, hh, 0.024), (-w * 0.70, hh, 0.024), (-w, hh * 0.25, 0.020)], 1); B.append(np.column_stack([o_[:, 0], o_[:, 1] + f[1] + dy, np.full(len(o_), f[2] + dz)]))
    M.anneaux(B, 'noir', vif=42, bouts='f', mats=['noir', 'noir', 'noir', 'noir', 'noir_lisse'])
    for sx in (-1, 1): m = T(sx * 0.036, f[1] - 0.004, f[2] - 0.0170) @ R((0, 1, 0), 180); M.tour([(0.0262, 0), (0.0246, 0.0058), (0.0160, -0.0090)], 12, 'reflecteur', m, vif=30, mats=['noir_lisse', 'reflecteur']); M.tour([(0.0164, -0.0088), (0.0110, -0.0010), (0, 0.0020)], 10, 'lentille', m, vif=70); M.motif(m @ T(0, 0, -0.002), 0.034, 0.034, A.lentille(0.0165), 0.012)
    K = Maille('phare_loin'); B = [[(-w * 0.86, f[1] + dy - hh, f[2] + dz), (w * 0.86, f[1] + dy - hh, f[2] + dz), (w, f[1] + dy + hh * 0.25, f[2] + dz), (w * 0.70, f[1] + dy + hh, f[2] + dz), (-w * 0.70, f[1] + dy + hh, f[2] + dz), (-w, f[1] + dy + hh * 0.25, f[2] + dz)] for w, hh, dz, dy in ((0.060, 0.030, 0.045, 0.0), (0.098, 0.043, -0.022, 0.0))]; K.anneaux(B, 'noir', vif=42)
    K.facette(B[1][:4], (0, 0, -1), 'noir_lisse'); K.facette([B[1][q] for q in (0, 3, 4, 5)], (0, 0, -1), 'noir_lisse')
    for sx in (-1, 1): K.tour([(0.0195, 0), (0, 0.001)], 6, 'lentille', T(sx * 0.036, f[1] - 0.004, f[2] - 0.0235) @ R((0, 1, 0), 180))
    E.pose(M, g, loin=A.de_loin(K, M))


def ecran(M, m):
    """afficheur : vitesse à l’arrêt, compte-tours, jauge, témoins ; le jeu peut poser le sien par-dessus (meta.ecran)"""
    import cv2
    im = np.zeros((300, 440, 4), np.uint8); im[..., 3] = 255; im[..., :3] = (9, 16, 20)
    def met(t, x, y, h, c, g=1.0): q = A.ecrire(t, h, g, 0.0, c); a = q[..., 3:] / 255.0; r = im[y:y + q.shape[0], x:x + q.shape[1], :3]; r[:] = r * (1 - a) + np.array(c) * a
    for k in range(22): c = (206, 226, 232) if k < 4 else (56, 72, 78) if k < 18 else (118, 38, 30); x = 26 + k * 18; cv2.rectangle(im, (x, 28 + int(14 * (1 - k / 21))), (x + 11, 62), (*c, 255), -1)
    met('0', 168, 92, 112, (226, 240, 244), 0.9); met('KM/H', 262, 168, 32, (150, 172, 180), 0.9); met('4×4', 30, 96, 38, (96, 214, 130)); met('N', 44, 152, 60, (240, 196, 90)); met('0012.4', 250, 240, 30, (150, 172, 180), 0.9)
    for k in range(6): cv2.rectangle(im, (30 + k * 22, 244), (46 + k * 22, 266), ((206, 226, 232) if k < 5 else (56, 72, 78)) + (255,), -1)
    M.autocollant(m @ T(0, 0.0035, 0), 0.108, 0.108 * 300 / 440, im, epais=0.004, relief=0.0, rug=0.36); c = app(m, (0, 0.0035, 0)); E.meta['ecran'] = {'piece': 'guidon', 'centre': A._l(c), 'droite': A._l(m[:3, 0] * 0.052), 'haut': A._l(m[:3, 1] * 0.033)}


def reperes():
    x, y, z = F['mains']; E.repere('mainD', (x, y, z), True); E.repere('piedD', F['pieds'], True); E.repere('assise', F['assise']); E.repere('oeil', (0, 1.62, 0.12)); E.repere('treuil', F['treuil']); E.repere('phareD', (0.29, 0.73, -0.96), True); E.repere('feuD', (0.355, 0.728, 1.02), True); E.repere('phareGuidon', (0, 1.153, -0.384)); E.repere('echappement', (0.236, 0.64, 1.04)); E.repere('attelage', (0, 0.44, 1.022))


trains(); cadre(); moteur(); ailes(); passages(); capot(); facade(); flancs(); console(); commandes(); selle(); marchepieds(); porte_bagages(); pare_chocs(); queue(); poste(); reperes()

for M in E.moules():                                              # creux où l’on doit voir la mécanique : l’ombre cuite ne descend pas au noir
    M.ao_min = max(M.ao_min, dict(passageAv=0.26, passageAr=0.26, joueAv=0.26, joueAr=0.26, longerons=0.24, traverses=0.24, ponts=0.24, bloc=0.20, variateur=0.20, admission=0.20, echappement=0.20).get(M.nom, 0.0))

if __name__ == '__main__':
    A.etapes(E)
