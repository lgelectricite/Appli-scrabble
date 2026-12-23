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
BRAS = {'av': dict(z=ZAV, s=-1, x=F['vx'][0], b=((0.115, 0.322), (0.420, 0.232)), h=((0.150, 0.484), (0.392, 0.412)), kp=0.4066, at=-0.163),
        'ar': dict(z=ZAR, s=-1, x=F['vx'][1], b=((0.115, 0.322), (0.398, 0.232)), h=((0.150, 0.478), (0.370, 0.410)), kp=0.3846, at=-0.208)}


def trains():
    for e in ('av', 'ar'):
        q = BRAS[e]; z, i = q['z'], 0 if e == 'av' else 1; l, r = F['l'][i], F['r'][i]; lj = 0.150 if e == 'av' else 0.190; c = V(q['x'], YA, z)
        zb = (z - 0.130, z + 0.120); zh = (z - 0.165, z + 0.095)
        # roue : pneu, jante, disque
        E.paire_piece('moyeu_%s*' % e, pivot=(q['kp'], YA, z), axe=V(q['h'][1][0] - q['b'][1][0], q['h'][1][1] - q['b'][1][1], 0) if e == 'av' else (0, 1, 0))
        E.paire_piece('roue_%s*' % e, 'moyeu_%s*' % e, pivot=c, axe=(1, 0, 0))
        P = A.pneu(r, l, F['jante'], lj, nom='pneu_' + e); J = A.jante(F['jante'], lj, face=0.040 if e == 'av' else 0.052, nom='jante_' + e); A.disque(J, -0.052 if e == 'av' else -0.058)
        if e == 'av': trains.P, trains.J = P, J
        else: P.calque(trains.P); J.calque(trains.J)
        E.paire(P, 'roue_%s*' % e, T(*c), A.pneu_loin(P if e == 'av' else trains.P, r, l, F['jante'])); E.paire(J, 'roue_%s*' % e, T(*c), 2.0)
        # bras
        ro, rh = V(q['b'][1][0], q['b'][1][1], z), V(q['h'][1][0], q['h'][1][1], z); at = V(q['x'] + q['at'], 0.318, z - 0.047); hp = V(0.205 if e == 'av' else 0.178, 0.770, z - 0.024)
        E.paire_piece('triBas_%s*' % e, pivot=(q['b'][0][0], q['b'][0][1], z), axe=(0, 0, 1), bout=ro, sur='moyeu_%s*' % e); E.paire_piece('triHaut_%s*' % e, pivot=(q['h'][0][0], q['h'][0][1], z), axe=(0, 0, 1), bout=rh, sur='moyeu_%s*' % e)
        E.paire(A.triangle((*q['b'][0], zb[0]), (*q['b'][0], zb[1]), ro, 0.0130, 0.026, patte=at, nom='triBas_' + e), 'triBas_%s*' % e)
        E.paire(A.triangle((*q['h'][0], zh[0]), (*q['h'][0], zh[1]), rh, 0.0110, 0.010, palier=0.038, nom='triHaut_' + e), 'triHaut_%s*' % e)
        M = Maille('durite_' + e, 0.8); M.tube(lisse([V(q['h'][0][0] - 0.004, q['h'][0][1] + 0.052, z + 0.040), V(q['h'][0][0] + 0.060, q['h'][0][1] + 0.024, z + 0.044), rh + V(-0.075, 0.018, 0.030), rh + V(-0.016, -0.004, 0.046)], 6), 0.0045, 4, 'caoutchouc'); E.paire(M, 'triHaut_%s*' % e)
        # combiné
        L = float(np.linalg.norm(at - hp)); H, B, S, h = A.amortisseur(L); m = viser(hp, at, (0, 0, 1)); u = A._n(at - hp); a0, a1 = hp + u * 0.045, hp + u * (0.045 + h)
        E.paire_piece('amortoHaut_%s*' % e, pivot=hp, axe=(0, 0, 1), bout=at, sur='triBas_%s*' % e); E.paire_piece('amortoBas_%s*' % e, 'triBas_%s*' % e, pivot=at, axe=(0, 0, 1), bout=hp, sur='caisse')
        E.paire_piece('ressort_%s*' % e, 'amortoHaut_%s*' % e, pivot=a0, axe=(0, 0, 1), bout=a1, sur='amortoBas_%s*' % e, etire=True)
        if e == 'av': trains.A = (H, B, S)
        H, B, S = trains.A; E.paire(H, 'amortoHaut_%s*' % e, m); E.paire(B, 'amortoBas_%s*' % e, m); E.paire(S, 'ressort_%s*' % e, m @ T(0, 0, 0.045))
        # demi-arbre
        a, b = V(0.100, 0.374, z), V(q['kp'] - 0.006, YA, z); E.paire_piece('cardan_%s*' % e, pivot=a, axe=(1, 0, 0), bout=b, sur='moyeu_%s*' % e, etire=True)
        E.paire(A.cardan(a, b, nom='cardan_' + e), 'cardan_%s*' % e)
        E.paire(fusee(e, q, ro, rh, c), 'moyeu_%s*' % e)
        # barre antiroulis : levier entre la barre et une biellette tenue par le bras
        s = -1 if e == 'av' else 1; p0, p1 = V(0.165, 0.420, z + s * 0.205), V(0.232, 0.372, z + s * 0.085)
        E.paire_piece('antiroulis_%s*' % e, pivot=p0, axe=(1, 0, 0), bout=p1, sur='triBas_%s*' % e, etire=True); M = Maille('levier_' + e, 0.8); M.tube([p0, p0 + V(0.024, -0.002, -s * 0.012), p1 + V(0, 0, s * 0.010), p1 - V(0, 0, s * 0.012)], 0.0078, 5); E.paire(M, 'antiroulis_%s*' % e)
        M = Maille('lien_' + e, 0.8); M.tube([p1 + V(0.006, 0.010, 0), p1 + V(0.010, -0.056, 0)], 0.0055, 5, 'zingue'); M.tour([(0.0105, -0.010), (0.0105, 0.010), (0, 0.011)], 6, 'caoutchouc', viser(p1 + V(0.004, 0, 0), p1 + V(1, 0, 0))); E.paire(M, 'triBas_%s*' % e)
        M = Maille('barre_' + e, 0.7); M.tube([V(-0.165, 0.420, z + s * 0.205), V(0.165, 0.420, z + s * 0.205)], 0.0085, 6)
        for sg in (-1, 1): M.boite((0.030, 0.034, 0.034), T(sg * 0.112, 0.418, z + s * 0.205), 'caoutchouc')
        E.pose(M)
    # direction
    E.piece('guidon', pivot=COL, axe=DIR); a, b = V(0.030, 0.405, -0.438), V(0.388, 0.338, -0.532); E.paire_piece('biellette_av*', 'guidon', pivot=a, axe=(0, 1, 0), bout=b, sur='moyeu_av*', etire=True)
    E.paire(A.biellette(a, b), 'biellette_av*'); E.meta['cinematique'] = {e: A.cinematique(E, e) for e in ('av', 'ar')}


def fusee(e, q, ro, rh, c):
    """porte-moyeu coulé entre les deux rotules, étrier de frein, bras de direction"""
    M = Maille('fusee_' + e, 0.8); z = q['z']; k = q['kp']
    M.tour([(0.030, -0.030), (0.040, -0.022), (0.040, 0.018), (0.030, 0.024), (0.026, c[0] - k - 0.045)], 9, 'alu', T(k, YA, z) @ VERS_X, vif=35)
    for p in (ro, rh): M.boite((0.036, 0.030, abs(p[1] - YA) + 0.004), viser(V(k + 0.004, YA, z), p + V(0.006, 0, 0), (0, 0, 1)) @ T(0, 0, abs(p[1] - YA) / 2 + 0.004), 'alu', effile=(0.72, 0.8), sans='z')
    xd = c[0] - (0.052 if e == 'av' else 0.058); s = 1 if e == 'av' else -1                                                      # étrier à cheval sur le disque
    m = T(xd, YA, z) @ R((1, 0, 0), 38 * s) @ T(0, 0.083, 0); M.boite((0.046, 0.044, 0.078), m, 'acier_noir', effile=(0.9, 0.9), ch=0.006); M.boite((0.026, 0.030, 0.056), m @ T(-0.030, -0.002, 0), 'alu', effile=(0.85, 0.85))
    if e == 'av': b = V(0.388, 0.338, -0.532); M.tube([V(k - 0.002, YA - 0.006, z + 0.026), V(0.392, 0.322, z + 0.075), b - V(0, 0.018, 0)], [0.013, 0.010, 0.0085], 6, 'alu', plat=0.7)
    return M


# ===================================================================== cadre
def cadre():
    M = Maille('longerons', 0.5); r = 0.0150
    M.tube(coude([(0.108, 0.420, -0.900), (0.112, 0.322, -0.800), (0.115, 0.318, -0.400), (0.150, 0.316, -0.240), (0.150, 0.316, 0.240), (0.115, 0.318, 0.400), (0.115, 0.322, 0.840)], 0.10, 1), r, 5)
    M.tube(coude([(0.115, 0.322, -0.800), (0.138, 0.560, -0.790), (0.140, 0.780, -0.755), (0.135, 0.805, -0.440), (0.128, 0.765, -0.100), (0.128, 0.765, 0.320), (0.130, 0.800, 0.860)], 0.07, 1), 0.0130, 5)
    M.tube([(0.112, 0.322, -0.520), (0.142, 0.560, -0.545), (0.139, 0.793, -0.580)], 0.0120, 5); M.tube([(0.150, 0.320, -0.230), (0.146, 0.560, -0.330), (0.135, 0.795, -0.420)], 0.0130, 5)
    M.tube([(0.150, 0.320, 0.235), (0.140, 0.560, 0.380), (0.129, 0.768, 0.440)], 0.0130, 5); M.tube([(0.113, 0.322, 0.500), (0.142, 0.560, 0.480)], 0.0110, 5); M.tube([(0.115, 0.322, 0.800), (0.138, 0.560, 0.790), (0.130, 0.795, 0.830)], 0.0120, 5)
    E.paire(M, loin=0.6)
    M = Maille('traverses', 0.6)                                                                # tours d’amortisseurs, traverses
    for z in (ZAV - 0.024, ZAR - 0.024):
        M.tube([(-0.222, 0.772, z), (0.222, 0.772, z)], 0.0140, 6, bouts='df')
        for sg in (-1, 1): M.extrude(trace([(-0.030, -0.034, 0.01), (0.030, -0.034, 0.01), (0.022, 0.016, 0.008), (-0.022, 0.016, 0.008)], 1), 0.004, T(sg * 0.180 - 0.002, 0.772, z) @ R((0, 1, 0), 90), faces='Zz')
    E.pose(M, loin=0.6)
    M = Maille('ponts', 0.6)                                                                    # carters de différentiels, le même devant et derrière
    for z, s in ((0.0, 1),):
        M.tour([(0.034, -0.092), (0.046, -0.088), (0.050, -0.040), (0.079, -0.024), (0.079, 0.022), (0.052, 0.034), (0.046, 0.088), (0.034, 0.092)], 9, 'moteur', T(0, 0.378, z) @ VERS_X, vif=32, bande=True)
        M.tour([(0.052, 0.0), (0.044, 0.060), (0.028, 0.085), (0.024, 0.150)], 7, 'moteur', viser((0.012, 0.382, z - s * 0.050), (0.012, 0.386, z - s * 0.4)), vif=32, bande=True); M.vis([(0.0, 0.378 + 0.066 * math.cos(rad(a)), 0.066 * math.sin(rad(a))) for a in range(15, 375, 60)], None, 0.005, 'six'); M.nervure([(-0.002, 0.378 + 0.080 * math.cos(rad(a)), 0.080 * math.sin(rad(a))) for a in range(0, 360, 12)], 0.010, 0.003, True)
    E.pose(M, 'caisse', T(0, 0, ZAR)); E.pose(M, 'caisse', T(0, 0, ZAV) @ R((0, 1, 0), 180))
    # sabots de protection
    G = Galbe('xz', lambda x, z: 0.2905 + np.clip(-0.80 - z, 0, None) * 0.62 + np.clip(-0.775 - z, 0, 0.025) ** 2 * 8, sens=-1); M = Maille('sabot', 0.40)
    M.decoupe(G, trace([(0, -0.985), (0.095, -0.985, 0.03), (0.146, -0.80, 0.05), (0.128, -0.46, 0.05), (0.146, -0.24, 0.05), (0.178, 0.10, 0.05), (0.178, 0.26, 0.05), (0.158, 0.42, 0.05), (0.150, 0.86, 0.03), (0, 0.86)], 1), 'noir', pas=0.0, r=0.004, prof=0.022, axe=True, lignes=[lisse([(0, -0.80), (0.150, -0.80)], 1)]); M.symetrie(); E.pose(M, loin=0.35)


# ===================================================================== moteur, variateur, échappement
def moteur():
    M = Maille('bloc', 0.6); M.boite((0.250, 0.205, 0.330), T(0.0, 0.445, 0.030), 'moteur', ch=0.030, dens=0.6); M.boite((0.215, 0.150, 0.190), T(0, 0.40, 0.200) @ R((1, 0, 0), 12), 'moteur', ch=0.028, sans='z', dens=0.5)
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
        M.rainure([(sx * 0.106, 0.697, 0.055), (sx * 0.106, 0.697, 0.585)], 0.0040, 0.0022, 0.6); M.rainure([(sx * 0.106, 0.592, 0.350), (sx * 0.106, 0.712, 0.350)], 0.0050, 0.0030, 0.7); M.vis([(sx * 0.106, 0.708, q) for q in (0.090, 0.170, 0.250, 0.400, 0.480, 0.560)], (sx, 0, 0), 0.0065, 'btr')
    E.pose(M)
    # variateur, à gauche : carter allongé nervuré
    M = Maille('variateur', 0.9); a, b = (-0.085, 0.472), (0.165, 0.480); r0, r1 = 0.100, 0.114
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
    for q in M.v[:0]: pass
    E.pose(M)
    # échappement, à droite : collecteur, pare-chaleur vu par les ouïes du flanc, silencieux
    P = lisse([(0.050, 0.655, -0.165), (0.108, 0.650, -0.222), (0.146, 0.622, -0.190), (0.153, 0.602, -0.060), (0.151, 0.602, 0.120), (0.150, 0.606, 0.300), (0.190, 0.604, 0.480), (0.232, 0.604, 0.660)], 11); M = Maille('echappement', 0.9); M.tube(P, 0.0205, 7, 'inox')
    M.cordon([P[1] + (V(0, 1, 0) * math.cos(t) + A._n(np.cross(P[2] - P[0], (0, 1, 0))) * math.sin(t)) * 0.0205 for t in np.linspace(0, 2 * np.pi, 13)[:-1]], 0.007); M.peinture = lambda Z: A.chauffe(Z, np.clip((Z.P[:, 2] + 0.24) / 0.90, 0, 1), Z.P[:, 2] < 0.655)
    m = viser((0.232, 0.603, 0.645), (0.236, 0.636, 1.0)); M.tour([(0.024, 0.0), (0.052, 0.040), (0.062, 0.055), (0.062, 0.330), (0.056, 0.345), (0.022, 0.352), (0.021, 0.395), (0.016, 0.396), (0.016, 0.360)], 12, 'inox', m, vif=32, mats=['inox', 'inox', 'acier_noir', 'inox', 'inox', 'inox', 'inox', 'noir_mat'], oval=1.12)
    for q in (0.068, 0.318): M.nervure([app(m, (0.0625 * math.cos(t), 0.0700 * math.sin(t), q)) for t in np.linspace(0, 2 * np.pi, 33)[:-1]], 0.010, 0.0016, True)
    E.pose(M); M = Maille('pare_chaleur', 1.1); P = lisse([(0.1535, 0.602, -0.070), (0.151, 0.602, 0.120), (0.150, 0.606, 0.290)], 4); G = [[p + (np.cos(a) * 0.028, np.sin(a) * 0.028, 0) for p in P] for a in np.radians((-62, -20, 25, 70))]
    N = Nappe(G); M.nappe(N, 1, 1, 'alu_usine', bords='azdf', r=0.0015, prof=0.004, inverse=True)
    for k in np.linspace(0.35, 3.65, 11): M.rainure(N.points(np.linspace(0.9, 2.1, 6), [k])[:, 0], 0.0075, 0.003, 0.9)
    E.pose(M)


# ===================================================================== carrosserie : passages de roue, ailes, élargisseurs
# lèvre (z, y, x), arête d’épaule et joint avec l’aile, de l’avant vers l’arrière
LEV_AV = [(-0.978, 0.652, 0.506), (-0.944, 0.688, 0.548), (-0.888, 0.735, 0.579), (-0.805, 0.778, 0.592), (-0.680, 0.803, 0.599), (-0.548, 0.788, 0.599), (-0.428, 0.727, 0.595), (-0.347, 0.632, 0.588), (-0.302, 0.530, 0.579), (-0.281, 0.437, 0.571)]
JOI_AV = [(-0.992, 0.690, 0.442), (-0.966, 0.734, 0.476), (-0.912, 0.791, 0.507), (-0.815, 0.838, 0.527), (-0.685, 0.859, 0.536), (-0.532, 0.846, 0.537), (-0.392, 0.785, 0.533), (-0.296, 0.686, 0.526), (-0.250, 0.570, 0.522), (-0.234, 0.456, 0.518)]
LEV_AR = [(0.294, 0.440, 0.571), (0.308, 0.530, 0.580), (0.340, 0.632, 0.591), (0.415, 0.730, 0.597), (0.540, 0.799, 0.600), (0.680, 0.818, 0.600), (0.815, 0.790, 0.598), (0.908, 0.741, 0.591), (0.965, 0.686, 0.580), (0.999, 0.634, 0.560)]
JOI_AR = [(0.246, 0.456, 0.518), (0.254, 0.568, 0.522), (0.287, 0.682, 0.527), (0.374, 0.782, 0.533), (0.522, 0.842, 0.538), (0.685, 0.857, 0.539), (0.845, 0.834, 0.536), (0.954, 0.783, 0.523), (1.009, 0.724, 0.501), (1.032, 0.668, 0.472)]


def xyz(l): return [V(q[2], q[1], q[0]) for q in l]


def elargisseur(nom, lev, joi):
    """bande noire grainée du joint à la lèvre, épaule marquée, rivets de plastique"""
    L, J = np.array(xyz(lev)), np.array(xyz(joi)); S = J * 0.42 + L * 0.58; S[:, 0] = L[:, 0] - 0.007; S += (J - L) * V(0, 0.17, 0.17); M1 = (J + S) / 2 + (0.004, 0.004, 0); L2 = L * 0.5 + S * 0.5 + V(0.0035, 0, 0)
    M = Maille(nom, 1.0); N = Nappe([J, M1, S, L2, L], plis_r=(2,)); M.nappe(N, [1, 1, 1, 1], [1, 1, 2, 2, 1, 2, 2, 1, 1], 'noir', bords='azdf', r=0.004, prof=0.013)
    M.vis([N.en(0.42, k)[0] for k in (0.45, 1.75, 3.1, 4.5, 5.9, 7.2, 8.5)], None, 0.0085, 'agrafe'); M.rainure(N.ligne(3.45, 0.15, 8.85, 60), 0.0030, 0.0011, 0.35); E.paire(M); return N


def etiquette(M, N, r, k, cote, l, h, titre, lignes=(), bande=(226, 176, 28)):
    """étiquette d’usine posée sur la tôle M (nappe N), lisible par le pilote ; cote −1 : sur la pièce de gauche"""
    p, n = N.en(r, k); p, n = p * V(cote, 1, 1), n * V(cote, 1, 1); n = n if n[1] > 0 else -n; m = repere(p, V(1, 0, 0), np.cross(n, V(1, 0, 0))); B = Maille(); B.ajoute(M, None if cote > 0 else MIROIR); Q = Maille('etiquette', 1.0); Q.pastille(B, m, l / 1000, h / 1000, A.etiquette(titre, lignes, l, h, bande)); E.pose(Q)


def ailes():
    elargisseur('elargAv', LEV_AV, JOI_AV); elargisseur('elargAr', LEV_AR, JOI_AR)
    J = np.array(xyz(JOI_AV)); e = V(-0.0045, 0.0, 0)                                              # aile avant, couleur : du joint au capot
    r0 = J[2:8] + e; r0[0] += (0, 0.001, 0.010)
    r1 = np.array([(0.440, 0.796, -0.930), (0.462, 0.862, -0.825), (0.466, 0.880, -0.688), (0.462, 0.871, -0.535), (0.450, 0.820, -0.400), (0.440, 0.730, -0.310)])
    r2 = np.array([(0.330, 0.800, -0.938), (0.335, 0.856, -0.832), (0.338, 0.874, -0.690), (0.334, 0.876, -0.540), (0.326, 0.848, -0.415), (0.318, 0.775, -0.330)])
    r3 = np.array([(0.212, 0.800, -0.946), (0.212, 0.848, -0.842), (0.212, 0.872, -0.692), (0.210, 0.884, -0.545), (0.205, 0.884, -0.430), (0.200, 0.835, -0.350)])
    M = Maille('aileAv', 1.1); N = Nappe([r0, r1, r2, r3], plis_r=(1,)); M.nappe(N, [2, 2, 1], [2, 2, 1, 2, 2], 'livree', bords='azdf', r=0.004, prof=0.012, inverse=True)
    M.rainure(N.ligne(2.62, 0.35, 4.3, 40), 0.0045, 0.0016, 0.30); M.vis([N.en(2.84, k)[0] for k in (0.5, 4.3)], None, 0.0075, 'agrafe'); M.vis(N.en(0.18, 0.30)[0], None, 0.0065, 'agrafe'); E.paire(M); etiquette(M, N, 1.62, 3.55, -1, 74, 44, 'ATTENTION', ['CASQUE OBLIGATOIRE', 'PENTE MAXI 25°'])
    J = np.array(xyz(JOI_AR)); r0 = J[2:8] + e                                                    # aile arrière
    r1 = np.array([(0.432, 0.722, 0.318), (0.452, 0.812, 0.395), (0.464, 0.860, 0.530), (0.466, 0.874, 0.688), (0.460, 0.855, 0.856), (0.446, 0.798, 0.978)])
    r2 = np.array([(0.318, 0.742, 0.322), (0.325, 0.822, 0.392), (0.335, 0.858, 0.526), (0.338, 0.868, 0.690), (0.332, 0.858, 0.862), (0.325, 0.812, 0.992)])
    r3 = np.array([(0.186, 0.770, 0.325), (0.182, 0.828, 0.388), (0.186, 0.848, 0.522), (0.205, 0.862, 0.692), (0.205, 0.858, 0.868), (0.205, 0.822, 1.002)])
    M = Maille('aileAr', 1.1); N = Nappe([r0, r1, r2, r3], plis_r=(1,)); M.nappe(N, [2, 2, 1], [2, 2, 1, 2, 2], 'livree', bords='azdf', r=0.004, prof=0.012, inverse=True)
    M.rainure(N.ligne(2.45, 1.2, 4.6, 40), 0.0045, 0.0016, 0.30); M.vis([N.en(2.75, k)[0] for k in (2.0, 4.5)], None, 0.0075, 'agrafe'); M.vis(N.en(0.18, 4.7)[0], None, 0.0065, 'agrafe'); E.paire(M); etiquette(M, N, 1.75, 1.30, 1, 56, 34, 'PRESSION PNEUS', ['AV 0,35 BAR', 'AR 0,35 BAR'], (196, 196, 192))
    for nom, lev, zi in (('passageAv', LEV_AV, -1), ('passageAr', LEV_AR, 1)):                      # doublures des passages de roue : ce qu’on voit sous l’aile
        L = np.array(xyz(lev))[[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]]; ce = V(0, 0.40, ZAV if zi < 0 else ZAR); a = L - V(0.012, 0, 0); b = L * 1.0; b[:, 0] = 0.36; b += A._nn((L - ce) * V(0, 1, 1)) * 0.024
        if zi < 0: b[:3, 1:] = (0.715, -0.898), (0.735, -0.893), (0.765, -0.880); a[0] = (0.478, 0.690, -0.940)                      # reste derrière l’optique
        else: b[8:, 1:] = (0.725, 0.972), (0.712, 0.990)                                         # passe au-dessus du silencieux
        c = b.copy(); c[:, 0] = 0.190
        M = Maille(nom, 0.5); N = Nappe([a, b, c]); M.nappe(N, 1, 1, 'dessous'); M.nervure(N.ligne(0.75, 0.5, 8.5, 50), 0.018, 0.003); M.nervure(N.ligne(1.4, 0.5, 8.5, 50), 0.018, 0.003); E.paire(M, loin=0.6)


def capot():
    z = np.array((-0.952, -0.845, -0.695, -0.548, -0.432, -0.352)); c = np.column_stack([0 * z, (0.822, 0.864, 0.888, 0.899, 0.914, 0.952), z]); b = np.column_stack([0 * z + (0.208, 0.208, 0.208, 0.206, 0.201, 0.196), (0.8005, 0.8485, 0.8725, 0.8845, 0.8850, 0.838), (-0.946, -0.842, -0.692, -0.545, -0.430, -0.352)])
    q = np.column_stack([0 * z + (0.120, 0.124, 0.126, 0.124, 0.118, 0.110), (0.820, 0.8640, 0.8880, 0.8990, 0.9120, 0.940), z]); i = q * (1, 1, 1) + V(-0.018, -0.0085, 0); M = Maille('capot', 1.1)
    N = Nappe([b, q, i, c], plis_r=(1, 2)); M.nappe(N, [2, 1, 2], [2, 1, 1, 2, 2], 'livree', bords='adf', r=0.004, prof=0.012, inverse=True)
    for u in (2.34, 2.62): M.nervure(N.ligne(u, 0.45, 3.6, 40), 0.012, 0.0032, plat=0.3)                                                       # nervures longues, ouïes
    for k in (3.95, 4.12, 4.29): M.rainure(N.travers(k, 2.10, 2.92, 14), 0.0090, 0.0045, 0.85)
    M.rainure(N.ligne(0.55, 0.3, 4.4, 40), 0.0045, 0.0016, 0.30); M.vis([N.en(0.30, k)[0] for k in (0.4, 4.4)], None, 0.0075, 'agrafe'); M.symetrie(); E.pose(M)


# ===================================================================== façade, optiques, calandre
FACE = Galbe('xy', [(0, 0.80, -0.952), (0, 0.70, -0.972), (0, 0.60, -0.972), (0, 0.53, -0.955), (0.20, 0.80, -0.948), (0.20, 0.70, -0.968), (0.20, 0.60, -0.970), (0.20, 0.53, -0.955), (0.34, 0.80, -0.938), (0.36, 0.72, -0.962), (0.36, 0.62, -0.985), (0.34, 0.54, -0.975), (0.47, 0.785, -0.925), (0.455, 0.71, -0.965), (0.41, 0.63, -0.992)], sens=-1, sym=True, lisser=1e-6)
OPT = trace([(0.158, 0.668, 0.012), (0.300, 0.676, 0.030), (0.430, 0.738, 0.030), (0.462, 0.778, 0.010), (0.300, 0.784, 0.05), (0.172, 0.768, 0.014)], 2)
CAL = trace([(0, 0.575), (0.098, 0.575, 0.016), (0.140, 0.668, 0.020), (0.140, 0.768, 0.014), (0, 0.782)], 2)


def facade():
    M = Maille('facade', 1.0); ext = trace([(0, 0.545), (0.225, 0.552, 0.02), (0.298, 0.592, 0.03), (0.412, 0.6535), (0.451, 0.707), (0.494, 0.779, 0.011), (0.330, 0.797), (0.210, 0.7975), (0, 0.8185), (0, 0.782)], 2)
    c = [tuple(q) for q in ext]; k0 = min(range(len(c)), key=lambda k: abs(c[k][0]) + abs(c[k][1] - 0.782)); c = c[k0:] + c[:k0]; g = [tuple(q) for q in CAL]; j = min(range(len(g)), key=lambda k: abs(g[k][0]) + abs(g[k][1] - 0.782)); g = g[j:] + g[:j]; g = g[::-1]; g = [g[-1]] + g[:-1]
    P = np.array([c[0]] + [q for q in g if q[0] > 1e-6] + [(0, 0.575)] + c[1:]); M.decoupe(FACE, P, 'noir', trous=[OPT], pas=0.055, r=0.004, prof=0.016, axe=True); s = lambda *l: FACE.p(np.array(l))
    M.vis(s((0.115, 0.800), (0.232, 0.570), (0.385, 0.652), (0.150, 0.560)), None, 0.0075, 'agrafe')
    for k in range(4): x = 0.200 + k * 0.030; M.rainure(s((x, 0.588 + k * 0.004), (x + 0.020, 0.640 + k * 0.005)), 0.0105, 0.0050, 0.9)                          # ouïes sous les phares
    M.rainure(FACE.p(lisse([(0.182, 0.655), (0.300, 0.660), (0.420, 0.712), (0.470, 0.768)], 24)), 0.0035, 0.0014, 0.4); M.symetrie(); E.pose(M)
    # optique : cuvette, projecteurs à LED, défense lumineuse, glace
    M = Maille('optique', 1.5); d = A._dehors(OPT); n = FACE.n(OPT); h = FACE.p(OPT); fo = FACE.p(OPT - d * 0.010) + V(0, 0, 0.046); c = M.carte('noir_lisse', 1.0, True); a, b = [M.som(p - q * 0.012) for p, q in zip(h, n)], [M.som(p) for p in fo]; N = len(OPT)
    for i in range(N): M.face((a[i], b[i], b[(i + 1) % N], a[(i + 1) % N]), c)
    import bpy
    from mathutils.geometry import tessellate_polygon
    from mathutils import Vector
    for t in tessellate_polygon([[Vector((x, y, 0)) for x, y in OPT]]): p = OPT[list(t)]; t = t if A._x2(p[1] - p[0], p[2] - p[0]) < 0 else t[::-1]; M.face([b[i] for i in t], c)
    for x, y, r in ((0.205, 0.722, 0.031), (0.282, 0.728, 0.031), (0.352, 0.746, 0.024)):
        z = float(FACE.h((x, y))[0]); m = T(x, y, z + 0.040) @ R((0, 1, 0), 180); M.tour([(r, 0.0), (r, 0.020), (r * 0.88, 0.021), (r * 0.62, 0.004)], 8, 'reflecteur', m, vif=30, mats=['noir_lisse', 'chrome', 'reflecteur'], a0=22.5); M.tour([(r * 0.66, 0.006), (r * 0.46, 0.017), (0, 0.021)], 8, 'lentille', m, vif=70, a0=22.5); M.motif(m, r * 1.5, r * 1.5, A.lentille(r * 0.66))
    G = lisse([(0.168, 0.681), (0.235, 0.683), (0.310, 0.693), (0.385, 0.727), (0.446, 0.769)], 7); t = np.linspace(0.0062, 0.0038, len(G)); P = FACE.p(G) + V(0, 0, 0.012); M.tube(P, t, 4, 'led', bouts='df'); E.paire(M)
    M = Maille('glace', 0.8); D = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) - 0.0015, sens=-1); M.decoupe(D, OPT - d * 0.0025, 'verre', pas=0.09, r=0.002, prof=0.0, bords=False); E.paire(M)
    # calandre : cadre, barres, radiateur derrière
    M = Maille('calandre', 1.2); K = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) + 0.006, sens=-1); P = trace([(0, 0.5765), (0.097, 0.5765, 0.016), (0.1385, 0.668, 0.020), (0.1385, 0.7665, 0.014), (0, 0.7805), (0, 0.764), (0.124, 0.752, 0.010), (0.124, 0.672, 0.016), (0.086, 0.592, 0.012), (0, 0.592)], 2); M.decoupe(K, P, 'noir_lisse', pas=0.0, r=0.003, prof=0.02, axe=True)
    for y in (0.622, 0.654, 0.686, 0.718): x1 = np.interp(y, [0.592, 0.672, 0.752], [0.088, 0.126, 0.126]); a, b = K.p((0, y))[0], K.p((x1, y))[0]; m = repere((a + b) / 2 + V(0, 0, 0.004), a - b, (0, 1, -0.10)); M.boite((np.linalg.norm(b - a), 0.0105, 0.020), m, 'noir_lisse', sans='xXz', effile=(1, 0.6))
    M.symetrie(); E.pose(M)
    M = Maille('radiateur', 0.6); M.boite((0.330, 0.250, 0.030), T(0, 0.660, -0.905) @ R((1, 0, 0), 4) @ R((0, 1, 0), 180), 'acier_noir', sans='z'); ail = lambda a, b: dict(h=-0.004 * (np.abs((b / 0.011) % 1 - 0.5) < 0.36) * (0.6 + 0.4 * (np.abs((a / 0.0032) % 1 - 0.5) < 0.3)), col=(46, 46, 48)); M.motif(T(0, 0.660, -0.921) @ R((1, 0, 0), 4) @ R((0, 1, 0), 180), 0.290, 0.215, ail); E.pose(M)


# ===================================================================== flancs, console, selle, passages de pieds
FLANC = Galbe('zy', [(-0.34, 0.80, 0.203), (-0.34, 0.90, 0.192), (-0.32, 0.72, 0.205), (-0.20, 0.92, 0.158), (-0.20, 0.80, 0.176), (-0.20, 0.68, 0.186), (0.0, 0.88, 0.142), (0.0, 0.78, 0.168), (0.0, 0.66, 0.184), (0.0, 0.55, 0.188), (0.18, 0.84, 0.168), (0.18, 0.76, 0.186), (0.18, 0.66, 0.194), (0.18, 0.55, 0.192), (0.33, 0.82, 0.200), (0.33, 0.74, 0.206), (0.33, 0.62, 0.202), (-0.26, 0.55, 0.196)], lisser=1e-6)


def flancs():
    M = Maille('flanc', 1.15); c = trace([(-0.345, 0.826, 0.01), (-0.338, 0.760, 0.02), (-0.245, 0.704, 0.05), (-0.060, 0.668, 0.10), (0.140, 0.684, 0.10), (0.290, 0.745, 0.05), (0.326, 0.770, 0.01), (0.322, 0.806, 0.01), (0.150, 0.819, 0.10), (-0.030, 0.846, 0.10), (-0.150, 0.905, 0.08), (-0.300, 0.905, 0.04)], 2); M.decoupe(FLANC, c, 'livree', pas=0.075, r=0.004, prof=0.012)
    s = lambda l: FLANC.p(np.array(l)); M.rainure(s(lisse([(-0.318, 0.768), (-0.215, 0.726), (-0.045, 0.697), (0.130, 0.709), (0.285, 0.762)], 40)), 0.0040, 0.0015, 0.30); M.vis(s([(-0.312, 0.880), (0.296, 0.775)]), None, 0.0085, 'btr')
    G = Maille('flanc_gauche', 1.15); G.ajoute(M, MIROIR)                                                                                # l’autre côté a sa place : ses lettres se lisent à l’endroit
    defense = lambda u, v: (np.abs(v - 0.5 - 0.42 * (u - 0.5) ** 2 * 4 + 0.20) < 0.16 * np.clip(1.05 - u, 0, 1) ** 0.7)
    for D, sg in ((M, 1), (G, -1)):
        def pose(z, y, l, h, im, tourne): p = FLANC.p((z, y))[0] * V(sg, 1, 1); n = FLANC.n((z, y))[0] * V(sg, 1, 1); D.autocollant(repere(p, V(0, 0, -sg), np.cross(n, V(0, 0, -sg))) @ R((0, 0, 1), tourne * sg), l, h, im)
        gris = (52, 53, 55); t = A.ecrire('SANGLIER', 96, 1.20, 0.22 , gris, 1.1); pose(-0.055, 0.767, 0.300, 0.300 * 96 / t.shape[1], t, -7.0); t = A.ecrire('700', 120, 1.35, 0.22, (120, 122, 124), 1.0); pose(0.205, 0.776, 0.092, 0.092 * 120 / t.shape[1], t, 4.0)
        t = A.ecrire('4×4', 90, 1.2, 0.22, (120, 122, 124), 1.0); pose(-0.268, 0.838, 0.066, 0.066 * 90 / t.shape[1], t, -3.0)
    E.pose(M); E.pose(G)
    # bas de flanc noir, ajouré
    M = Maille('flancBas', 1.0); D = Galbe('zy', lambda z, y: FLANC.h(np.column_stack([z, y])) - 0.004)
    c = trace([(-0.300, 0.728, 0.015), (-0.282, 0.530, 0.02), (-0.262, 0.521, 0.01), (0.278, 0.521, 0.01), (0.300, 0.530, 0.02), (0.315, 0.735, 0.015), (0.290, 0.738, 0.03), (0.140, 0.678, 0.10), (-0.060, 0.662, 0.10), (-0.245, 0.698, 0.05)], 2)
    tr = [trace(q, 1) for q in ([(-0.248, 0.676, 0.012), (-0.244, 0.556, 0.012), (-0.190, 0.556, 0.015), (-0.120, 0.650, 0.02)], [(-0.090, 0.644, 0.015), (-0.158, 0.556, 0.015), (-0.030, 0.556, 0.015), (0.030, 0.640, 0.015)], [(0.062, 0.643, 0.015), (0.004, 0.556, 0.015), (0.120, 0.556, 0.015), (0.168, 0.664, 0.015)], [(0.200, 0.674, 0.015), (0.154, 0.556, 0.015), (0.262, 0.556, 0.015), (0.272, 0.704, 0.015)])]
    M.decoupe(D, c, 'noir', trous=tr, pas=0.0, r=0.0, prof=0.012); M.vis(D.p(np.array([(-0.275, 0.545), (0.288, 0.545), (0.290, 0.716)])), None, 0.0075, 'agrafe'); E.paire(M)


def console():
    """du capot à la selle : pied de colonne, bouchon de réservoir"""
    z = np.array((-0.415, -0.345, -0.270, -0.170, -0.072)); c = np.column_stack([0 * z, (0.930, 0.968, 0.985, 0.978, 0.930), z]); m = np.column_stack([(0.100, 0.100, 0.098, 0.092, 0.080), (0.925, 0.960, 0.977, 0.970, 0.922), z]); b = np.column_stack([(0.196, 0.190, 0.170, 0.150, 0.135), (0.880, 0.898, 0.916, 0.904, 0.862), z])
    M = Maille('console', 1.3); N = Nappe([b, m, c], plis_r=(1,)); M.nappe(N, [2, 1], [1, 2, 2, 2], 'noir', bords='adf', r=0.004, prof=0.014, inverse=True); M.vis([N.en(0.35, k)[0] for k in (0.5, 3.3)], None, 0.0065, 'btr'); M.rainure(N.ligne(0.62, 0.25, 3.7, 30), 0.0035, 0.0014, 0.4)
    cav = lambda a, b: dict(h=0.0011 * (np.abs(((a + b) / 0.011) % 1 - 0.5) < 0.30) * (np.abs(((a - b) / 0.011) % 1 - 0.5) < 0.30)); p, n = N.en(0.32, 2.6); M.motif(repere(p, V(0, -0.35, 1), np.cross(n, V(0, -0.35, 1))), 0.130, 0.040, cav); M.symetrie(); E.pose(M)
    p, n = V(0, 0.980, -0.172), V(0, 1, 0.05); M = Maille('bouchon', 2.4); m = viser(p, p + n); M.tour([(0.047, -0.004), (0.045, 0.006), (0.037, 0.008), (0.035, 0.027), (0, 0.032)], 14, 'noir', m, vif=32)
    for k in range(24): a = 2 * math.pi * k / 24; M.nervure(app(m, np.array([(0.037 * math.cos(a), 0.037 * math.sin(a), 0.010), (0.0355 * math.cos(a), 0.0355 * math.sin(a), 0.024)])), 0.0045, 0.0014)
    t = A.ecrire('ESSENCE', 64, 1.1, 0, (158, 158, 160)); M.autocollant(repere(app(m, V(0, 0, 0.031)), (1, 0, 0), (0, 0.05, -1)), 0.055, 0.055 * 64 / t.shape[1], t, epais=0.008); E.pose(M)
    M = Maille('reservoir', 0.4); M.boite((0.230, 0.4025, 0.275), T(0, 0.70125, -0.3225), 'dessous', ch=0.024)                             # réservoir : ferme les jours entre capot, console et flancs
    for sx in (-1, 1): [M.nervure([(sx * 0.115, 0.530, q), (sx * 0.115, 0.670, q)], 0.016, 0.0040) for q in (-0.405, -0.350, -0.295, -0.240)]
    E.pose(M); M = Maille('ventilateur', 0.5); M.boite((0.185, 0.150, 0.130), T(-0.0225, 0.605, -0.820), 'noir', sans='z'); [M.rainure([(-0.115, y, -0.755), (0.070, y, -0.755)], 0.010, 0.004, 0.5) for y in (0.560, 0.590, 0.620, 0.650)]; E.pose(M)   # derrière le radiateur
    M = Maille('soufflet_colonne', 0.9); M.soufflet(0.036, 0.020, 0.055, 2, 8, 'caoutchouc', viser(COL - DIR * 0.105, COL)); E.pose(M)


def selle():
    z = np.array((-0.086, -0.030, 0.080, 0.200, 0.310, 0.420, 0.490, 0.524)); yc = np.array((0.899, 0.922, 0.905, 0.900, 0.907, 0.932, 0.941, 0.922)); w = np.array((0.078, 0.098, 0.120, 0.142, 0.158, 0.164, 0.158, 0.140)); yb = np.array((0.846, 0.836, 0.822, 0.812, 0.812, 0.826, 0.838, 0.852)); wb = w + (0.010, 0.014, 0.016, 0.018, 0.018, 0.016, 0.014, 0.006)
    f = lambda k, dy: np.column_stack([w * k, yc - np.array(dy), z]); c, s1, s2, s3 = f(0, 0), f(0.52, 0.002), f(0.90, 0.013), f(1.060, 0.036); mi = np.column_stack([wb * 1.02, yb * 0.55 + (yc - 0.036) * 0.45, z]); b = np.column_stack([wb, yb, z])
    M = Maille('selle', 1.25); N = Nappe([b, mi, s3, s2, s1, c]); M.nappe(N, [1, 1, 1, 1, 1], [1, 1, 2, 2, 2, 1, 1], 'skai', bords='adf', r=0.008, prof=0.022, inverse=True)
    M.rainure(N.ligne(2.55, 0.12, 6.8, 80), 0.0050, 0.0022, 0.60); M.couture(N.ligne(2.76, 0.12, 6.8, 120), 0.0115, (122, 120, 114), 0.0022)                       # joints des trois pièces de skaï, surpiqûre sur le bord
    for k in (1.55, 4.05): M.rainure(N.travers(k, 2.55, 5.0, 30), 0.0050, 0.0022, 0.60); M.couture(N.travers(k + 0.085, 2.62, 5.0, 40), 0.0115, (122, 120, 114), 0.0022)
    M.symetrie(); E.pose(M)


def marchepieds():
    x = [(0.578, 0.352, 0.45), (0.579, 0.389, 0.62), (0.561, 0.393, 0.80), (0.546, 0.372, 1), (0.244, 0.372, 1), (0.212, 0.450, 0.55), (0.200, 0.532, 0.10), (0.186, 0.535, 0.0)]; z = (-0.272, -0.250, -0.215, 0.236, 0.268, 0.288); dy, dx = (0.150, 0.055, 0.0, 0.0, 0.055, 0.150), (-0.026, -0.011, 0.0, 0.0, -0.011, -0.026)
    G = [[V(a + (e if i < 4 else 0), b + d * f, c) for c, d, e in zip(z, dy, dx)] for i, (a, b, f) in enumerate(x)]; M = Maille('marchepied', 0.95); N = Nappe(G, plis_r=(1, 2, 3, 4, 5, 6), plis_k=(1, 2, 3, 4)); M.nappe(N, 1, [1, 1, 1, 1, 1], 'noir', bords='a', r=0.003, prof=0.012, inverse=True)
    pic = lambda a, b: dict(h=0.0042 * np.clip(1.7 - np.maximum(np.abs(((a / 0.030) % 1) - 0.5), np.abs(((b / 0.030 + 0.5 * (np.floor(a / 0.030) % 2)) % 1) - 0.5)) * 6.0, 0, 1)); M.motif(T(0.395, 0.372, 0.012) @ R((1, 0, 0), -90), 0.270, 0.400, pic, 0.012)
    for xx in (0.268, 0.300): M.motif(T(xx, 0.372, 0.012) @ R((1, 0, 0), -90), 0.014, 0.300, lambda a, b: dict(h=-0.004, col=(9, 9, 9), op=(np.abs(((b / 0.060) % 1) - 0.5) < 0.36) * 1.0), 0.012)
    M.nervure(N.travers(1.5, 5.15, 5.85, 8), 0.016, 0.004); M.nervure(N.travers(2.5, 5.15, 5.85, 8), 0.016, 0.004); M.nervure(N.travers(3.5, 5.15, 5.85, 8), 0.016, 0.004); E.paire(M, loin=0.75)
    M = Maille('repose_pied', 1.3); M.extrude(trace([(0.262, -0.036, 0.01), (0.520, -0.036, 0.012), (0.520, 0.076, 0.012), (0.262, 0.076, 0.01)], 1), 0.024, T(0, 0.375, 0) @ R((1, 0, 0), 90) @ Ech(1, 1, -1), 'acier_noir', ch=0.004)
    M.motif(T(0.391, 0.400, 0.020) @ R((1, 0, 0), -90), 0.236, 0.096, lambda a, b: dict(h=0.0034 * (np.abs(((b / 0.0165) % 1) - 0.5) < 0.24) * (np.abs(((a / 0.014) % 1) - 0.5) < 0.36)), 0.008); M.vis([(0.285, 0.400, 0.020), (0.497, 0.400, 0.020)], (0, 1, 0), 0.0065, 'six'); E.paire(M)
    # tablier : de l’aile avant au marchepied
    J = np.array(xyz(JOI_AV)); o = J[7:10] + V(-0.004, 0, 0); i = np.array([(0.200, 0.832, -0.346), (0.200, 0.660, -0.292), (0.205, 0.500, -0.268)]); m = (o + i) / 2 + V(0, 0.0, 0.006); m[0] = (0.360, 0.750, -0.322); M = Maille('tablier', 0.8); N = Nappe([o, m, i]); M.nappe(N, 2, 1, 'noir', bords='azdf', r=0.0, prof=0.010, inverse=True)
    for u in (0.45, 0.80, 1.15, 1.50): M.nervure(N.travers(1.0, 0, 0)[:1] * 0 + N.points([u], np.linspace(0.45, 1.75, 16))[0], 0.012, 0.0035)
    E.paire(M)
    J = np.array(xyz(JOI_AR)); o = J[0:3] + V(-0.004, 0, 0); i = np.array([(0.205, 0.500, 0.290), (0.205, 0.640, 0.303), (0.192, 0.766, 0.322)]); m = (o + i) / 2 + V(0, 0, -0.006); M = Maille('tablier_ar', 0.8); N = Nappe([o, m, i]); M.nappe(N, 2, 1, 'noir', bords='azdf', r=0.0, prof=0.010, inverse=True)
    for u in (0.45, 0.80, 1.15, 1.50): M.nervure(N.points([u], np.linspace(0.25, 1.55, 16))[0], 0.012, 0.0035)
    E.paire(M)


# ===================================================================== porte-bagages, pare-chocs, treuil, queue
def porte_bagages():
    for nom, y, z0, z1, x0, x1, pieds in (('av', 0.921, -0.985, -0.440, 0.405, 0.385, ((0.30, -0.93, 0.80), (0.30, -0.50, 0.86))), ('ar', 0.913, 0.560, 1.045, 0.372, 0.400, ((0.30, 0.62, 0.85), (0.30, 0.97, 0.80)))):
        M = Maille('rack_' + nom, 0.85); r = 0.0125; n = 5 if nom == 'av' else 4
        M.tube(coude([(0, y, z0), (x0, y, z0), (x1, y, z1), (0, y, z1)], (0, 0.075, 0.075, 0), 2), r, 6)
        M.tube([(0.200, y - 0.0125, z0 + 0.01), (0.200, y - 0.0125, z1 - 0.01)], 0.0095, 5)
        s = -1 if nom == 'av' else 1; zz = z0 if nom == 'av' else z1; M.tube(coude([(0.235, y, zz), (0.235, y + 0.048, zz + s * 0.004), (0, y + 0.048, zz + s * 0.004)], (0, 0.03, 0), 1), 0.0095, 5)                          # ridelle
        for x, z, yb in pieds: M.tube(coude([(x, y - 0.006, z), (x - 0.012, yb + 0.02, z), (x - 0.05, yb - 0.03, z)], 0.02, 1), 0.0095, 5); M.cordon([(x + 0.011 * math.cos(a), y - 0.013, z + 0.011 * math.sin(a)) for a in np.linspace(0, 2 * np.pi, 9)[:-1]], 0.007)
        demi(M); D = Maille(); X = (x0 + x1) / 2; D.boite((2 * X - 0.010, 0.006, 0.030), T(0, 0.002, 0), 'acier_noir', sans='xX')                                    # lattes : un seul patron, d’un bord à l’autre
        for sg in (-1, 1): D.vis((sg * 0.200, 0.005, 0), (0, 1, 0), 0.0055, 'btr'); D.cordon([(sg * (X - 0.006), 0.006, -0.015), (sg * (X - 0.006), 0.006, 0.015)], 0.006, False)
        t = (np.arange(n) + 0.9) / (n + 0.8); M.repete(D, [T(0, y, z0 + (z1 - z0) * q) @ Ech((x0 + (x1 - x0) * q) / X, 1, 1) for q in t]); E.pose(M)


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
    M.tube(coude([(0.150, 0.372, -0.905), (0.160, 0.420, -1.012), (0.165, 0.540, -1.043), (0.158, 0.735, -1.018), (0, 0.735, -1.022)], (0, 0.05, 0.06, 0.055, 0), 2), r, 7)
    M.tube(coude([(0.163, 0.600, -1.040), (0.292, 0.603, -1.030), (0.322, 0.553, -1.016), (0.280, 0.500, -1.018), (0.164, 0.496, -1.036)], (0, 0.045, 0.030, 0.045, 0), 2), 0.0130, 6); M.tube([(0, 0.560, -1.041), (0.165, 0.560, -1.041)], 0.0130, 6); M.tube([(0.158, 0.700, -1.022), (0.160, 0.690, -0.930)], 0.0115, 5)
    M.extrude(trace([(-0.024, -0.052, 0.006), (0.020, -0.052, 0.006), (0.020, 0.040, 0.010), (-0.010, 0.040, 0.010)], 1), 0.005, T(0.1475, 0.395, -0.945) @ R((0, 1, 0), 90), 'acier_noir', faces='Zz')                                             # platine boulonnée au cadre
    M.vis([(0.1525, 0.372, -0.945), (0.1525, 0.412, -0.945)], (1, 0, 0), 0.0065, 'six')
    for p, a in ((V(0.163, 0.560, -1.041), (1, 0, 0)), (V(0.165, 0.600, -1.040), (1, 0, 0))): u, w = A._n(np.cross(a, (0, 1, 0))), V(0, 1, 0); M.cordon([p + V(-0.014 if p[1] < 0.58 else 0.016, 0, 0) + (u * math.cos(t) + w * math.sin(t)) * 0.0135 for t in np.linspace(0, 2 * np.pi, 11)[:-1]], 0.008)
    demi(M); E.pose(M)
    # treuil : flasques, moteur, tambour (pièce mobile), guide à rouleaux, câble, crochet
    x, y, z = F['treuil']; c = V(0, y + 0.006, -0.893); M = Maille('treuil', 0.85)
    for s, l in ((-1, 0.112), (1, 0.078)):
        M.boite((0.012, 0.122, 0.108), T(s * 0.062, c[1], c[2]), 'alu', sans='yY'); m = T(s * 0.068, c[1], c[2]) @ R((0, 1, 0), 90 * s); M.tour([(0.050, 0), (0.050, l * 0.86), (0.040, l), (0, l + 0.002)], 10, 'noir', m, vif=32)
        M.vis([app(m, (0.040 * math.cos(a), 0.040 * math.sin(a), l)) for a in np.radians((45, 135, 225, 315))], None, 0.0040, 'btr')
        for a in range(0, 360, 30): M.nervure(app(m, np.array([(0.0505 * math.cos(rad(a)), 0.0505 * math.sin(rad(a)), 0.012), (0.0505 * math.cos(rad(a)), 0.0505 * math.sin(rad(a)), l * 0.80)])), 0.006, 0.0022)
    M.boite((0.250, 0.006, 0.120), T(0, c[1] - 0.064, c[2]), 'acier_noir', sans='xX'); g = -0.968
    M.extrude(trace([(-0.106, -0.036, 0.008), (0.106, -0.036, 0.008), (0.106, 0.036, 0.008), (-0.106, 0.036, 0.008)], 1), 0.005, T(0, y, g + 0.030) @ R((0, 1, 0), 180), 'acier_noir', faces='Zz')
    for a, b in (((-0.082, y + 0.021, g), (0.082, y + 0.021, g)), ((-0.082, y - 0.021, g), (0.082, y - 0.021, g)), ((-0.080, y - 0.030, g - 0.012), (-0.080, y + 0.030, g - 0.012)), ((0.080, y - 0.030, g - 0.012), (0.080, y + 0.030, g - 0.012))): M.tube([a, b], 0.0095, 6, 'zingue', bouts='df')
    M.tube([(0.018, y + 0.034, c[2]), (0, y, g), (0, y, z - 0.002)], 0.0032, 5, 'acier'); M.tour([(0.007, 0), (0.009, 0.012), (0.009, 0.026), (0.0065, 0.036)], 7, 'zingue', viser((0, y, z), (0, y, z - 1)), vif=40, bande=True)
    h = lisse([(0, y, z - 0.034), (0, y - 0.004, z - 0.050), (0.001, y - 0.030, z - 0.056), (0.0, y - 0.052, z - 0.042), (0, y - 0.050, z - 0.022), (0, y - 0.034, z - 0.016)], 6); M.tube(h, [0.0075, 0.0088, 0.0104, 0.0104, 0.0090, 0.0072, 0.0050][:len(h)], 5, 'rouge_mat', bouts='f'); E.pose(M)
    E.piece('treuil', pivot=c, axe=(1, 0, 0)); M = Maille('tambour', 0.9); M.tour([(0.052, -0.056), (0.052, -0.052), (0.035, -0.051), (0.035, 0.051), (0.052, 0.052), (0.052, 0.056)], 12, 'acier', T(*c) @ VERS_X, vif=30, mats=['acier_noir', 'acier_noir', 'acier', 'acier_noir', 'acier_noir'])
    for k in range(15): xx = -0.049 + k * 0.007; M.nervure(np.array([(xx, c[1] + 0.035 * math.cos(a), c[2] + 0.035 * math.sin(a)) for a in np.linspace(0, 2 * np.pi, 33)[:-1]]), 0.0064, 0.0022, True, 0.05)
    E.pose(M, 'treuil')


QUEUE = Galbe('xy', [(0, 0.82, 1.006), (0, 0.72, 1.026), (0, 0.65, 1.016), (0.22, 0.82, 1.008), (0.22, 0.72, 1.030), (0.22, 0.64, 1.018), (0.45, 0.785, 0.984), (0.45, 0.70, 1.022), (0.43, 0.62, 1.034)], sym=True, lisser=1e-6)
FEU = trace([(0.232, 0.716, 0.012), (0.438, 0.690, 0.018), (0.474, 0.766, 0.014), (0.262, 0.793, 0.012)], 2)


def queue():
    M = Maille('queue', 1.0); D = QUEUE; gr = trace([(0, 0.690), (0.150, 0.690, 0.018), (0.182, 0.772, 0.018), (0, 0.772)], 2)
    ext = [tuple(q) for q in trace([(0, 0.772), (0, 0.814), (0.205, 0.812), (0.322, 0.798), (0.510, 0.768, 0.005), (0.489, 0.700), (0.440, 0.612, 0.012), (0.330, 0.606, 0.02), (0.300, 0.652, 0.03), (0.170, 0.652, 0.03), (0.130, 0.622, 0.03), (0, 0.622), (0, 0.690)], 2)]
    P = np.array(ext + [tuple(q) for q in gr[::-1] if q[0] > 1e-6]); M.decoupe(D, P, 'noir', trous=[FEU], pas=0.07, r=0.004, prof=0.014, axe=True); s = lambda *l: D.p(np.array(l)); M.vis(s((0.205, 0.795), (0.415, 0.640), (0.090, 0.645), (0.480, 0.758)), None, 0.0075, 'agrafe'); M.rainure(D.p(lisse([(0.205, 0.690), (0.330, 0.668), (0.462, 0.668)], 16)), 0.0035, 0.0014, 0.4)
    K = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) - 0.016); fo = trace([(0, 0.688), (0.153, 0.688), (0.186, 0.775), (0, 0.775)], 0); M.decoupe(K, fo, 'noir_mat', pas=0.0, bords=False, axe=True)
    for y in (0.710, 0.732, 0.754): x1 = np.interp(y, [0.690, 0.772], [0.150, 0.182]) + 0.004; a, b = K.p((0, y))[0], K.p((x1, y))[0]; m = repere((a + b) / 2 + V(0, 0, 0.008), b - a, (0, 1, 0.25)); M.boite((np.linalg.norm(b - a), 0.0100, 0.016), m, 'noir_lisse', sans='xXz', effile=(1, 0.6))
    M.symetrie(); E.pose(M)
    M = Maille('feu_ar', 1.4); d = A._dehors(FEU); K = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) - 0.018); M.decoupe(K, FEU, 'noir_lisse', pas=0.0, bords=False)
    p = K.p(coude([(0.292, 0.778, 0), (0.452, 0.757, 0), (0.429, 0.706, 0), (0.262, 0.728, 0)], (0, 0.014, 0.014, 0), 2)[:, :2]) + V(0, 0, 0.007); M.tube(p, 0.0066, 5, 'feu', bouts='df')                                                     # guide de lumière en défense, retourné
    M.boite((0.118, 0.0135, 0.008), repere(K.p((0.352, 0.7425))[0] + V(0, 0, 0.004), V(1, -0.13, 0), V(0.13, 1, 0)), 'ambre', sans='z', effile=(0.96, 0.8)); K2 = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) + 0.002); M.decoupe(K2, FEU - d * 0.0025, 'verre_rouge', pas=0.0, bords=False); E.paire(M)
    M = Maille('catadioptre', 1.0); K = Galbe('xy', lambda x, y: D.h(np.column_stack([x, y])) + 0.003); M.decoupe(K, trace([(0.345, 0.632, 0.006), (0.425, 0.630, 0.006), (0.437, 0.655, 0.006), (0.352, 0.657, 0.006)], 1), 'feu_cata', pas=0.0, r=0.002, prof=0.008); E.paire(M)
    # coffre entre selle et queue, attelage
    z = (0.505, 0.640, 0.800, 0.920, 1.004); y0 = (0.838, 0.862, 0.866, 0.858, 0.824); c = [V(0, y, q) for y, q in zip(y0, z)]; b = [V(x, y - 0.004, q) for x, y, q in zip((0.183, 0.202, 0.202, 0.202, 0.202), y0, z)]; M = Maille('coffre', 0.8); N = Nappe([b, c]); M.nappe(N, 2, 1, 'noir', bords='adf', r=0.004, prof=0.030, inverse=True)
    M.rainure(np.array([N.en(0.2, 1.3)[0], N.en(0.2, 3.3)[0], N.en(1.0, 3.3)[0]]), 0.004, 0.002, 0.7); M.rainure(np.array([N.en(0.2, 1.3)[0], N.en(1.0, 1.3)[0]]), 0.004, 0.002, 0.7); M.symetrie(); E.pose(M); etiquette(M, N, 1.0, 3.42, 1, 92, 17, 'CHARGE MAXI 80 KG', (), (222, 219, 208))
    M = Maille('attelage', 0.8); M.extrude(trace([(-0.045, 0, 0.004), (0.045, 0, 0.004), (0.030, 0.150, 0.02), (-0.030, 0.150, 0.02)], 2), 0.008, T(0, 0.396, 0.900) @ R((1, 0, 0), 90), 'acier_noir', faces='Zz', ch=0.0)
    M.tour([(0.013, 0.0), (0.013, 0.018), (0.024, 0.030), (0.024, 0.044), (0.012, 0.054), (0, 0.055)], 9, 'chrome', T(0, 0.404, 1.022) @ R((1, 0, 0), -90), vif=60, bande=True); M.boite((0.050, 0.050, 0.140), T(0, 0.366, 0.892), 'acier_noir'); M.tube([(-0.115, 0.334, 0.842), (0.115, 0.334, 0.842)], 0.0140, 6); M.boite((0.070, 0.050, 0.008), T(0, 0.352, 0.858), 'acier_noir', sans='z'); E.pose(M)


# ===================================================================== poste de pilotage
def poste():
    x, y, z = F['mains']; g = 'guidon'; M = Maille('cintre', 1.0); P = coude([(0, 1.094, -0.262), (0.070, 1.094, -0.262), (0.165, 1.150, -0.248), (0.440, 1.1625, -0.205)], (0, 0.05, 0.05, 0), 2); M.tube(P, 0.0112, 7, bouts='f'); demi(M); E.pose(M, g); ax = A._n(P[-1] - P[-2]); o = P[-1]
    po = lambda d: o + ax * d                                                                    # le long de la poignée, depuis le bout
    M = Maille('poignee', 1.7); m = viser(po(-0.140), po(0)); M.tour([(0.0112, 0), (0.0225, 0.001), (0.0225, 0.005), (0.0168, 0.009), (0.0168, 0.134), (0.0190, 0.138), (0.0150, 0.143), (0, 0.144)], 9, 'caoutchouc', m, vif=45, bande=True)
    for k in range(17): zz = 0.0135 + k * 0.0070; M.rainure(np.array([app(m, (0.0170 * math.cos(a), 0.0170 * math.sin(a), zz)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]]), 0.0026, 0.0013, 0.5, True)
    E.paire(M, g)
    # leviers, commodos, gâchette
    M = Maille('levier', 1.15); c = po(-0.182); a = c + V(0.004, 0.0, -0.034); M.tour([(0.0112, -0.0125), (0.0185, -0.0115), (0.0185, 0.0115), (0.0112, 0.0125)], 8, 'acier_noir', viser(c, c + ax), vif=50, bande=True); M.boite((0.030, 0.022, 0.036), repere(c + V(0.003, 0.004, -0.027), ax, (0, 1, 0)), 'acier_noir', ch=0.005)
    M.extrude(trace([(-0.021, -0.016, 0.007), (0.027, -0.016, 0.007), (0.027, 0.014, 0.008), (-0.021, 0.014, 0.008)], 1), 0.026, repere(c + V(0.000, 0.013, -0.030), ax, (0, 0, -1)) @ R((0, 1, 0), 0), 'noir', ch=0.0025, effile=(0.96, 0.94), vif=50); M.rainure(app(repere(c + V(0.000, 0.013, -0.030), ax, (0, 0, -1)), np.array([(-0.021, -0.016, 0.019), (0.027, -0.016, 0.019), (0.027, 0.014, 0.019), (-0.021, 0.014, 0.019)])), 0.0024, 0.0012, 0.6, True)
    M.tube(lisse([a, a + V(0.030, 0.0, -0.020), po(-0.090) + V(0, -0.004, -0.058), po(-0.030) + V(0, -0.005, -0.056), po(-0.004) + V(0, -0.004, -0.046)], 5), [0.0070, 0.0066, 0.0060, 0.0056, 0.0058, 0.0066], 5, 'alu', bouts='f', plat=0.62); M.vis([c + V(-0.013, 0.039, -0.030), c + V(0.019, 0.040, -0.028)], (0, 1, 0), 0.0032, 'croix')
    M.tube(lisse([c + V(-0.014, 0.004, -0.022), c + V(-0.055, -0.004, -0.060), (0.120, 1.110, -0.312), (0.050, 1.050, -0.300), (0.022, 0.985, -0.300)], 6), 0.0042, 4, 'caoutchouc'); E.paire(M, g)                                                       # durites et gaines vers la colonne
    M = Maille('gachette', 1.9); c = po(-0.170); m = repere(c, ax, (0, 1, 0)); corps = trace([(-0.025, -0.025, 0.014), (0.020, -0.027, 0.012), (0.022, 0.021, 0.011), (-0.024, 0.022, 0.015)], 1); M.extrude(corps, 0.044, viser(c - ax * 0.024, c + ax), 'noir', ch=0.0035, faces='Zz', effile=(0.94, 0.94), vif=50); M.rainure(app(viser(c - ax * 0.024, c + ax), np.column_stack([corps, np.full(len(corps), 0.021)])), 0.0022, 0.0012, 0.6, True)
    M.tube([app(m, (0.012, -0.020, 0.010)), app(m, (0.022, -0.021, 0.030)), app(m, (0.040, -0.019, 0.046))], [0.0065, 0.0085, 0.0095], 5, 'noir_lisse', bouts='f', plat=0.55, haut=ax); t = A.ecrire('4×4', 48, 1.2, 0, (205, 205, 205)); M.autocollant(m @ T(-0.003, 0.004, 0.026), 0.031, 0.031 * 48 / t.shape[1], t, epais=0.004); E.pose(M, g)
    M = Maille('commodo', 1.5); m = MIROIR @ m @ MIROIR; cg, axg = c * V(-1, 1, 1), ax * V(-1, 1, 1); corps = trace([(-0.024, -0.027, 0.012), (0.024, -0.027, 0.014), (0.024, 0.023, 0.014), (-0.024, 0.023, 0.010)], 1); M.extrude(corps, 0.048, viser(cg - axg * 0.024, cg + axg), 'noir', ch=0.0035, faces='Zz', effile=(0.95, 0.95), vif=50); M.rainure(app(viser(cg - axg * 0.024, cg + axg), np.column_stack([corps, np.full(len(corps), 0.022)])), 0.0022, 0.0012, 0.6, True)
    for u, v, w, h, k in ((-0.012, 0.012, 0.014, 0.010, 'rouge_mat'), (0.010, 0.012, 0.016, 0.010, 'noir_lisse'), (0.0, -0.008, 0.030, 0.010, 'noir_lisse')): M.boite((w, h, 0.008), m @ T(u, v, 0.0265), k, sans='z', effile=(0.85, 0.8))
    E.pose(M, g)
    # protège-mains
    q = [((0.205, 1.118), -0.292), ((0.300, 1.112), -0.330), ((0.400, 1.108), -0.318), ((0.462, 1.110), -0.262), ((0.466, 1.120), -0.215)]; h = (0.028, 0.062, 0.078, 0.070, 0.034); G = [[V(a[0], a[1] + 0.012 + k * t, zz + (0.006 if k == 1 else -0.008 if k else 0)) for (a, zz), t in zip(q, h)] for k in (0, 0.5, 1)]
    M = Maille('protege_main', 1.0); N = Nappe(G); M.nappe(N, 1, [1, 2, 2, 1], 'noir', bords='azdf', r=0.003, prof=0.008, dos='noir', inverse=False); M.tube([G[1][0] + V(0, 0, 0.004), V(0.170, 1.148, -0.262)], 0.0075, 5, 'acier_noir'); M.rainure(N.ligne(0.30, 0.45, 3.55, 40), 0.0040, 0.0016, 0.40); [M.rainure(N.points(np.linspace(0.75, 1.55, 6), [k + 0.10 * q for q in (0,)])[:, 0], 0.0095, 0.0045, 0.85) for k in (1.55, 1.85, 2.15)]; M.vis(N.en(1.0, 0.22)[0], None, 0.006, 'btr'); E.paire(M, g)
    # colonne, pontets, boîtier d’écran et phare de guidon
    M = Maille('colonne', 0.9); M.tube([COL - DIR * 0.72, COL - DIR * 0.02], 0.0145, 7); M.extrude(rectangle(0.105, 0.052, 0.008, 1), 0.018, viser(COL - DIR * 0.022, COL + DIR, (0, 0, -1)), 'alu', ch=0.002)
    for sx in (-1, 1):
        m = viser(V(sx * 0.034, 1.094, -0.262), V(sx * 0.034, 1.094, -0.262) + DIR, (0, 0, -1)); M.boite((0.026, 0.044, 0.036), m, 'alu', ch=0.004); M.vis([app(m, (0, 0.015, 0.018)), app(m, (0, -0.015, 0.018))], DIR, 0.0042, 'btr')
    b = COL - DIR * 0.712; M.extrude(trace([(-0.040, 0.085, 0.01), (0.040, 0.085, 0.01), (0.022, -0.020, 0.02), (-0.022, -0.020, 0.02)], 1), 0.010, viser(b, b + DIR, V(0, -0.2, 1)), 'acier_noir', faces='Zz'); E.pose(M, g)
    n = A._n(V(0, 0.80, 0.60)); c = V(0, 1.186, -0.290); m = repere(c, (1, 0, 0), np.cross(n, (1, 0, 0))); M = Maille('tableau', 1.9)                          # z sort vers le pilote
    M.extrude(trace([(-0.074, -0.044, 0.016), (0.074, -0.044, 0.016), (0.062, 0.050, 0.018), (-0.062, 0.050, 0.018)], 2), 0.034, m @ T(0, 0, -0.030), 'noir', ch=0.005); M.extrude(trace([(-0.062, -0.034, 0.006), (0.062, -0.034, 0.006), (0.053, 0.041, 0.008), (-0.053, 0.041, 0.008)], 1), 0.0012, m @ T(0, 0, 0.0035), 'noir_lisse', dessus='ecran'); ecran(M, m @ T(0, 0, 0.0047)); E.pose(M, g)
    M = Maille('phare_guidon', 1.2); f = V(0, 1.157, -0.354); B = []                                                                                       # phare de guidon : un seul bloc large, en visière
    for w, hh, dz, dy in ((0.054, 0.027, 0.048, -0.002), (0.084, 0.041, 0.028, 0.002), (0.098, 0.043, -0.012, 0.0), (0.093, 0.036, -0.026, -0.003)): o_ = trace([(-w * 0.86, -hh, 0.018), (w * 0.86, -hh, 0.018), (w, hh * 0.25, 0.020), (w * 0.70, hh, 0.024), (-w * 0.70, hh, 0.024), (-w, hh * 0.25, 0.020)], 1); B.append(np.column_stack([o_[:, 0], o_[:, 1] + f[1] + dy, np.full(len(o_), f[2] + dz)]))
    c_ = M.carte('noir', 1.0, True); ids = [[M.som(p) for p in b_] for b_ in B]; k = len(B[0])
    for i in range(3):
        for j in range(k): M.face((ids[i][j], ids[i][(j + 1) % k], ids[i + 1][(j + 1) % k], ids[i + 1][j])[::-1], c_)
    M.extrude(trace([(-0.074, -0.030, 0.014), (0.074, -0.030, 0.014), (0.086, 0.006, 0.014), (0.060, 0.028, 0.018), (-0.060, 0.028, 0.018), (-0.086, 0.006, 0.014)], 1), 0.004, T(0, f[1] - 0.004, f[2] - 0.020) @ R((0, 1, 0), 180), 'noir_lisse')
    for sx in (-1, 1): m = T(sx * 0.036, f[1] - 0.005, f[2] - 0.024) @ R((0, 1, 0), 180); M.tour([(0.024, 0), (0.024, 0.007), (0.017, 0.002)], 10, 'chrome', m, vif=30, mats=['chrome', 'reflecteur']); M.tour([(0.018, 0.003), (0.011, 0.009), (0, 0.011)], 10, 'lentille', m, vif=70); M.motif(m, 0.040, 0.040, A.lentille(0.018))
    E.pose(M, g)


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
    x, y, z = F['mains']; E.repere('mainD', (x, y, z), True); E.repere('piedD', F['pieds'], True); E.repere('assise', F['assise']); E.repere('oeil', (0, 1.62, 0.12)); E.repere('treuil', F['treuil']); E.repere('phareD', (0.29, 0.73, -0.96), True); E.repere('feuD', (0.355, 0.742, 1.02), True); E.repere('phareGuidon', (0, 1.153, -0.384)); E.repere('echappement', (0.236, 0.64, 1.04)); E.repere('attelage', (0, 0.44, 1.022))


trains(); cadre(); moteur(); ailes(); capot(); facade(); flancs(); console(); selle(); marchepieds(); porte_bagages(); pare_chocs(); queue(); poste(); reperes()

if __name__ == '__main__':
    A.etapes(E)
