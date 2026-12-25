"""
Corniche — habitacle de la Nacre, familiale électrique : planche en vague de frêne clair, écran de conduite en bandeau au-dessus d’un petit volant, grande
tablette centrale, console pont, toit panoramique. Voir habitacle.py pour les étapes. Courbes relevées sur data/corniche/voitures/nacre.bin (coque.py).
"""
from habitacle import *

OEIL = (-0.38, 1.20, 0.06)
K = dict(qpos=12000, ref=(1.17, 0.06), limite=0.82, ep_montant=0.024, min_montant=0.018, l_montant=(0.046, 0.066), monte=0.6, dir_montant=(-0.55, 0, -0.83), sol=0.26, tangage=-3.6, lunette_z=1.7, commodo=0.145, portee=0.64,
    miroir={'lunette': [0, 0.005, 0.49, 0.120, 1.65, 0.05], 'cotes': [0.66, -0.02, 0.80, 0.55, 0.12], 'tetes': [[0.38, -0.02, 0.46, 0.13, 0.085, 0.05, 0.5], [-0.38, -0.02, 0.46, 0.13, 0.085, 0.05, 0.5], [0.33, -0.05, 1.36, 0.11, 0.055, 0.04, 0.8], [-0.33, -0.05, 1.36, 0.11, 0.055, 0.04, 0.8]]},
    base=[(0, -0.211, -1.190), (0.188, -0.210, -1.170), (0.364, -0.209, -1.117), (0.477, -0.208, -1.060), (0.552, -0.202, -1.001), (0.626, -0.191, -0.924), (0.655, -0.180, -0.872)],
    entete=[(0, 0.197, -0.275), (0.157, 0.195, -0.273), (0.252, 0.193, -0.265), (0.364, 0.189, -0.250), (0.43, 0.180, -0.258), (0.50, 0.166, -0.267), (0.535, 0.154, -0.280)],
    ceinture=[(-1.17, 0.19, -0.210), (-1.118, 0.364, -0.209), (-1.062, 0.477, -0.208), (-1.002, 0.552, -0.202), (-0.925, 0.626, -0.192), (-0.881, 0.653, -0.181), (-0.802, 0.700, -0.175), (-0.72, 0.720, -0.173), (-0.5, 0.729, -0.169), (-0.3, 0.735, -0.166), (0.0, 0.738, -0.162), (0.3, 0.737, -0.155), (0.7, 0.725, -0.145), (1.0, 0.706, -0.132), (1.3, 0.671, -0.110), (1.6, 0.62, -0.100)],
    haut=[(-0.28, 0.548, 0.146), (-0.2, 0.576, 0.160), (-0.1, 0.579, 0.172), (0.0, 0.580, 0.178), (0.3, 0.583, 0.178), (0.6, 0.584, 0.170), (0.8, 0.588, 0.152), (1.0, 0.594, 0.108), (1.2, 0.606, 0.070), (1.4, 0.620, 0.030)],
    montant=[(-0.185, -0.895, -0.850), (-0.10, -0.785, -0.742), (0.0, -0.622, -0.580), (0.073, -0.480, -0.438), (0.12, -0.382, -0.342), (0.155, -0.305, -0.268), (0.170, -0.275, -0.238)])
H = Habitacle('nacre', OEIL, K); P = H.P; xo = H.xo; TU = (112, 206, 210)
matiere('haut', (54, 61, 66), 'Leather026', 0.17, 0.12, (0.84, 0.06), 0.00012, sale=0.30, alea=0.03)
matiere('frene', (166, 132, 90), 'Wood095', 0.40, 0.90, (0.44, 0.10), 0.00004, usure=((184, 154, 114), 0.25), sale=0.25, alea=0.02)                 # frêne clair, à pores ouverts
matiere('perle', (146, 141, 131), 'Leather026', 0.17, 0.14, (0.60, 0.10), 0.00010, usure=((164, 159, 149), 0.3), sale=0.50, alea=0.03)
matiere('lin', (122, 119, 112), 'Fabric030', 0.075, 0.75, (0.94, 0.08), 0.0005, usure=((140, 137, 130), 0.25), sale=0.40, alea=0.03)
matiere('siege', (134, 130, 122), 'Fabric030', 0.080, 0.70, (0.94, 0.10), 0.0005, usure=((178, 174, 166), 0.25), sale=0.40, alea=0.03)
matiere('siege2', (66, 78, 84), 'Leather026', 0.16, 0.16, (0.62, 0.10), 0.00012, usure=((96, 106, 110), 0.3), sale=0.35)
matiere('bas', (82, 87, 89), 'Plastic012A', 0.15, 0.22, (0.70, 0.12), 0.00014, usure=((114, 117, 118), 0.3), sale=0.4)
matiere('cuir', (52, 58, 62), 'Leather026', 0.15, 0.14, (0.54, 0.10), 0.00008, usure=((84, 88, 90), 0.25), alea=0.03, sale=0.35)
matiere('cuirperf', (46, 52, 56), 'Leather037', 0.12, 0.20, (0.62, 0.10), 0.00012, usure=((80, 84, 86), 0.25), alea=0.03, sale=0.35)
matiere('moquette', (84, 86, 86), 'Carpet012', 0.20, 1.0, (0.97, 0.08), 0.0018, sale=0.5)


def zb(x): return -0.668 - 0.060 * (np.abs(x) / 0.68) ** 2.6
XL = float(H.xc(zb(0.66))) - 0.020
def onde(x): return 0.017 * np.cos(np.pi * (np.asarray(x) - xo) / 0.62)                       # la vague : haute devant chaque passager, creuse au milieu


def planche():
    U = np.array([-1, -0.96, -0.87, -0.75, -0.62, -0.49, -0.36, -0.22, -0.08, 0.06, 0.20, 0.34, 0.48, 0.62, 0.75, 0.87, 0.96, 1.0]); b = H.base; o = np.argsort(b[:, 0]); bx, by, bz = b[o].T; rang = lambda f: [f(u) for u in U]
    def dessus(t):
        def f(u): xa = u * 0.654; za, ya = np.interp(xa, bx, bz) + 0.004, np.interp(xa, bx, by) - 0.006; xl = u * XL; zl = zb(xl) - 0.060; return (xa + (xl - xa) * t, ya + (-0.2310 + 0.35 * onde(xl) - ya) * t + 0.004 * math.sin(math.pi * t), za + (zl - za) * t)
        return f
    lev = lambda dz, y, k=1.0: (lambda u: (u * XL, y + k * float(onde(u * XL)), zb(u * XL) + dz))
    M = Maille(); M.nappe([rang(dessus(t)) for t in (0, 0.3, 0.6, 0.85, 1.0)] + [rang(lev(*q)) for q in ((-0.028, -0.2325, 0.5), (-0.006, -0.2370, 0.7), (0.004, -0.2450, 0.85), (0.002, -0.2550, 1), (-0.010, -0.2620, 1), (-0.026, -0.2650, 1))], 'haut', dens=0.8, lum=1.1); H.fixe('planche', M, vers=(0, 0, 0))
    M = Maille(); M.nappe([rang(lev(*q)) for q in ((-0.026, -0.2650), (-0.030, -0.2730))], 'noirmat', dens=0.3, lum=0.6); H.fixe('fente', M, vers=(0, -0.2, 0))
    M = Maille(); M.nappe([rang(lev(*q)) for q in ((-0.030, -0.2730), (-0.010, -0.2790), (0.004, -0.2960), (0.010, -0.3180), (0.004, -0.3390), (-0.012, -0.3520))], 'frene', dens=1.25, lum=1.1); H.fixe('vague', M, vers=(0, -0.2, 0))
    M = Maille(); M.nappe([rang(lev(*q)) for q in ((-0.012, -0.3520), (-0.020, -0.3560))], 'noirmat', dens=0.3, lum=0.5); M.nappe([rang(lev(*q)) for q in ((-0.020, -0.3560), (-0.004, -0.3600), (0.002, -0.3720, 0.8), (-0.002, -0.3960, 0.5), (-0.022, -0.4300, 0.2), (-0.060, -0.4700, 0))], 'perle', dens=0.75, lum=0.9); M.nappe([rang(lev(*q, 0)) for q in ((-0.060, -0.4700), (-0.066, -0.4760), (-0.12, -0.55), (-0.22, -0.60))], 'bas', dens=0.4, lum=0.6); H.fixe('genoux', M, vers=(0, -0.3, 0))
    # filet de lumière sous la vague, surpiqûre
    q = [np.array(lev(-0.0155, -0.3540)(u)) for u in np.linspace(-0.985, 0.985, 40)]
    for a, c in zip(q[:-1], q[1:]): d = c - a; k = repere((a + c) / 2, d, nn(np.cross((0, 0.10, 1), d))); w = np.linalg.norm(d) / 2; P.trait(k, [(-w, 0), (w, 0)], 0.0020, TU, 0.0012, 1.0)
    points(P, lambda c, t: np.array((0, 0.75, 0.66)), [np.array(lev(-0.0165, -0.2342, 0.6)(u)) for u in np.linspace(-0.97, 0.97, 46)], (170, 178, 180), pas=0.0085, l=0.0056, e=0.0011)
    N_ = [np.array(dessus(0.07)(u)) for u in U[3:15]]; L = [N_[0]] + [a + (b - a) * t for a, b in zip(N_[:-1], N_[1:]) for t in (0.5, 1.0)]
    for a, c in zip(L[:-1], L[1:]): d = nn(c - a); k = repere((a + c) / 2 + (0, 0.0014, 0), d, nn(np.cross(d, (0, -1, 0.1)))); k = k if k[1, 2] > 0 else k @ R(X, 180); w = float(np.linalg.norm(c - a)) * 0.47; P.trait(k, [(-w, 0), (w, 0)], 0.014, (18, 20, 21), 0.0006, 0)


def ecrans():
    # bandeau de conduite, au-dessus du volant ; il sort de la planche sur un pied
    m = T(xo, -0.2350, -0.652) @ R(X, -15); f = lambda k, z, l=0.276, h=0.104, r=0.020: [(x, y, z) for x, y in contour(l + k, h + k, max(r + k / 2, 0.002), 5)]
    M = Maille(); M.plaque(contour(0.276, 0.104, 0.020, 5), 0.0070, 'piano', 0.0012, z0=-0.004, dens=0.6, use=0.1); M.anneaux([f(-0.030, -0.030), f(-0.004, -0.022), f(0.0036, -0.010), f(0.0040, 0.0012), f(0.0, 0.0030)], 'satin', 'bbbp', fond=False, dens=0.6, use=[0, 0.2, 0.3, 0.2]); P.fixe('bandeau', M, m); P.ecran('combine', m, 0.2580, 0.0860, z=0.0036)
    # tablette centrale
    m = T(0.052, -0.2960, -0.628) @ R(Y, -9) @ R(X, -15); g = lambda k, z: f(k, z, 0.232, 0.154, 0.014); M = Maille(); M.plaque(contour(0.232, 0.154, 0.014, 5), 0.0070, 'piano', 0.0012, z0=-0.004, dens=0.5, use=0.1); M.anneaux([g(-0.040, -0.034), g(-0.004, -0.020), g(0.0036, -0.009), g(0.0040, 0.0012), g(0.0, 0.0030)], 'satin', 'bbbp', fond=False, dens=0.6, use=[0, 0.2, 0.3, 0.2]); P.fixe('tablette', M, m); P.ecran('central', m, 0.2160, 0.1350, z=0.0036)
    H.molette(T(0.052, -0.3985, float(zb(0)) + 0.0015) @ R(X, 8), 0, 0, 0.0215, 0.0200, 'frene', 'satin', index=20, nom='mol_pont')
    for c, t in ((-1, '§degivre'), (1, '§detresse')): H.bouton(T(0.052 + c * 0.052, -0.3985, float(zb(0)) + 0.0010) @ R(X, 8), 0, 0, 0.030, 0.016, t, mat='piano', e=0.0030, taille=0.0088, r=0.005, coul=(232, 236, 238) if c < 0 else (240, 80, 60))
    # bouches d’air fines dans la vague
    for i, (x, l) in enumerate(((-0.628, 0.086), (0.265, 0.135), (0.590, 0.110))): H.aerateur('aer%d' % i, T(x, -0.3130 + float(onde(x)), float(zb(x)) + 0.0110) @ R(Y, math.degrees(math.atan(0.2294 * (abs(x) / 0.68) ** 1.6)) * np.sign(x)) @ R(X, -3), l, 0.026, lames=2, bague='satin', r=0.010, vert=4, incl=-14)
    P.texte(T(0.425, -0.3130 + float(onde(0.425)), float(zb(0.425)) + 0.0098) @ R(Y, 6.1) @ R(X, -3), 'Nacre', 0, 0, 0.0135, (92, 70, 46), z=0.0012, lum=0.0, gras=600)


def console():
    """pont flottant entre les sièges : sélecteur, chargeur de téléphone, porte-gobelets"""
    yb = H.sol; L = [(-0.470, -0.700), (-0.488, -0.600), (-0.516, -0.480), (-0.535, -0.300), (-0.545, 0.0), (-0.545, 0.340)]; w = 0.098; G = [[(-w + 0.010, y - 0.060, z), (-w, y - 0.040, z), (-w, y - 0.012, z), (-w + 0.010, y, z), (0, y, z), (w - 0.010, y, z), (w, y - 0.012, z), (w, y - 0.040, z), (w - 0.010, y - 0.060, z), (0, y - 0.064, z)] for y, z in L]
    M = Maille(); M.nappe([list(g[:5]) for g in G], 'perle', dens=0.5, lum=0.7); M.nappe([list(g[4:9]) for g in G], 'perle', dens=0.5, lum=0.7); M.nappe([list(g[8:]) + [g[0]] for g in G], 'bas', dens=0.2, lum=0.3); H._dehors(M, lambda p: np.array((0, float(np.interp(p[2], [q[1] for q in L], [q[0] for q in L])) - 0.032, p[2]))); P.fixe('pont', M)
    hy = lambda z: float(np.interp(z, [q[1] for q in L], [q[0] for q in L])); pente = lambda z: math.degrees(math.atan2(hy(z + 0.03) - hy(z - 0.03), 0.06)); sur = lambda z, dy=0.001: T(0, hy(z) + dy, z) @ R(X, -90 - pente(z))
    m = sur(-0.395); M = Maille(); M.plaque(contour(0.166, 0.290, 0.026, 5), 0.0040, 'frene', 0.0014, z0=-0.002, dens=1.0, use=0.2); P.fixe('plateau', M, m)
    M = Maille(); M.cadre(contour(0.092, 0.150, 0.014, 4), contour(0.084, 0.142, 0.010, 4), 0.0030, 0.010, 'satin', 0.0008, dens=0.7); M.plaque(contour(0.084, 0.142, 0.010, 4), 0.0008, 'caoutchouc', 0.0002, z0=-0.0062, flanc=False, dens=0.6); P.fixe('chargeur', M, m @ T(-0.026, 0.056, 0.0030))
    M = Maille(); M.boite((0, 0, 0.004), (0.072, 0.146, 0.008), 'piano', 0.0030, '-z', rayon=0.010, n=4, dens=0.7); P.fixe('telephone', M, m @ T(-0.024, 0.056, -0.0020) @ R(Z, 3)); P.texte(m @ T(-0.024, 0.056, -0.0020) @ R(Z, 3), '10:24', 0, 0.040, 0.0130, (210, 220, 224), z=0.0084, lum=0.5)
    q = m @ T(0.0, -0.082, 0.0020); H.molette(q, 0, 0, 0.0290, 0.0210, 'satin', 'satin', index=0, nom='selecteur')
    for i, t in enumerate(('R', 'N', 'D')): P.texte(q, t, 0.0540 * math.sin(rad((i - 1) * 42)), 0.0540 * math.cos(rad((i - 1) * 42)) - 0.008, 0.0078, (40, 34, 26) if i < 2 else (20, 120, 130), z=0.0014, lum=0.9, gras=700)
    H.bouton(q @ T(0.046, 0.150, 0.0), 0, 0, 0.034, 0.022, '§marche', mat='piano', e=0.0030, taille=0.0100, r=0.006); H.bouton(q @ T(0.046, 0.118, 0.0), 0, 0, 0.034, 0.022, 'P', mat='piano', e=0.0030, taille=0.0090, r=0.006)
    n = 24
    for i, z in enumerate((-0.185, -0.095)):
        q = sur(z) @ T(0, 0, 0.001); M = Maille(); M.tour([(0.0440, 0), (0.0440, 0.0025), (0.0395, 0.0030), (0.0380, -0.045)], n, 'satin', tete='noirmat', dens=0.5, use=[0.1, 0.3, 0.1], mats=['satin', 'satin', 'noirmat', 'noirmat'][:3]); P.fixe('gobelet%d' % i, M, q)
    q = sur(-0.185); M = Maille(); M.tour([(0.0310, -0.040), (0.0345, 0.030), (0.0372, 0.085), (0.0380, 0.088), (0.0380, 0.096), (0.0350, 0.099), (0.0320, 0.099), (0.0310, 0.095)], 26, 'papier', tete='noir', dens=0.8, use=[0, 0, 0.1, 0.3, 0.3, 0.2, 0.1], mats=['papier', 'papier', 'papier', 'noir', 'noir', 'noir', 'noir']); P.fixe('cafe', M, q); P.texte(q @ T(0, 0.0358, 0.052) @ R(X, -90) @ R(Z, 180), 'Le Mistral', 0, 0, 0.0100, (40, 92, 110), z=0.0010, lum=0, gras=700); P.texte(q @ T(0, -0.0358, 0.052) @ R(X, 90 - 4), 'Le Mistral', 0, 0, 0.0100, (40, 92, 110), z=0.0010, lum=0, gras=700)
    M = Maille(); M.boite((0, hy(0.17) + 0.020, 0.17), (0.176, 0.050, 0.300), 'siege2', 0.014, rayon=0.03, n=4, dens=0.6, lum=0.6); M.boite((0, (hy(0.17) + yb) / 2 - 0.02, 0.17), (0.150, hy(0.17) - yb - 0.02, 0.260), 'bas', 0.01, '-y', dens=0.25, lum=0.3); P.fixe('accoudoir_c', M)


def portes():
    H.flanc(-0.800, 0.140, 'porte', [(0.001, 0.003, 'joint'), (-0.004, 0.013, 'haut'), (-0.005, 0.034, 'haut'), (0.006, 0.050, 'haut'), (0.036, 0.054, 'frene'), (0.044, 0.049, 'frene'), (0.088, 0.050, 'frene'), (0.094, 0.056, 'lin'), (0.100, 0.053, 'lin'), (0.205, 0.058, 'perle'), (0.212, 0.066, 'perle'), (0.290, 0.066, 'bas'), (0.42, 0.058, 'bas'), (0.60, 0.044, 'bas'), (0.80, 0.036, 'bas')], n=10)
    H.symetrique(lambda c, g: H.fixe('joue' + g, (lambda M: (M.nappe([[(c * x, y, z) for z, x in ((-1.08, 0.60), (-0.90, 0.655), (-0.74, 0.672))] for y in (-0.270, -0.45, -0.75, -0.98)], 'bas', dens=0.35, lum=0.4), M)[1])(Maille()), vers=(0, -0.5, -0.7)))
    H.flanc(0.140, 1.58, 'arriere', [(0.001, 0.003, 'joint'), (-0.004, 0.013, 'haut'), (0.0, 0.050, 'haut'), (0.036, 0.054, 'frene'), (0.088, 0.050, 'frene'), (0.094, 0.056, 'lin'), (0.22, 0.056, 'bas'), (0.55, 0.046, 'bas'), (0.80, 0.036, 'bas')], n=8, dens=0.3, lum=0.45)
    def un(c, g):
        w = lambda z, h, r: H.mur(c, z, h, r); M = Maille(); M.tube(lisse([w(-0.58, 0.292, 0.066), w(-0.55, 0.272, 0.098), w(-0.44, 0.262, 0.116), w(-0.18, 0.256, 0.120), w(0.02, 0.258, 0.116), w(0.09, 0.268, 0.094), w(0.11, 0.282, 0.062)], 13), 0.027, 0.020, 10, 'siege2', X, dens=0.7, lum=0.8); P.fixe('accoudoir' + g, M)
        m = repere(w(-0.480, 0.150, 0.0555), (0, 0, c), Y); M = Maille(); M.boite((0, 0, 0.001), (0.120, 0.034, 0.010), 'noir', 0.003, '-z', rayon=0.014, n=5, dens=0.8); M.tube([(-0.048 * c, 0, 0.006), (-0.030 * c, 0, 0.0125), (0.020 * c, 0, 0.0145), (0.046 * c, 0, 0.012)], [0.0060, 0.0085, 0.0085, 0.0055], [0.0040, 0.0036, 0.0032, 0.0025], 10, 'satin', Y, dens=0.8); P.fixe('poignee' + g, M, m)
        m = repere(w(-0.620, 0.480, 0.054), (0, 0, c), Y); M = Maille(); M.tour([(0.080, 0), (0.078, 0.006), (0.070, 0.0075), (0.064, 0.0045)], 26, 'bas', tete='noir', dens=0.8, use=[0.2, 0.3, 0.1]); P.fixe('hp' + g, M, m, peinture=(lambda d: d.trous(-0.062, -0.062, 0.062, 0.062, 0.0056, 0.0017, (0, 0, 0.060))) if c < 0 else None)
        L = [w(z, 0.0405, 0.0520) for z in np.linspace(-0.76, 0.10, 16)]
        for a, b_ in zip(L[:-1], L[1:]): d = b_ - a; k = repere((a + b_) / 2, d * -c, Y); h = np.linalg.norm(d) / 2; P.trait(k, [(-h, 0), (h, 0)], 0.0020, TU, 0.0010, 1.0)
        H.ceinture(c, 0.165, 0.120, None, g)
    H.symetrique(un); v = H.mur(-1, -0.440, 0.2405, 0.108); m = repere(v, (0, 0, -1), (1, 0, 0)); m = m if m[1, 2] > 0 else repere(v, (0, 0, 1), (1, 0, 0)); M = Maille(); M.boite((0, 0, 0), (0.130, 0.040, 0.010), 'piano', 0.002, rayon=0.010, n=3, dens=0.8); P.fixe('leve_vitres', M, m)
    for x in (-0.040, -0.012, 0.016, 0.044): H.bouton(m @ T(0, 0, 0.005), x, 0, 0.020, 0.024, mat='noir', e=0.004)


def toit():
    """garniture de toit autour du grand vitrage"""
    hw, z0, z1 = 0.452, -0.118, 0.965; e = np.array(K['entete']); toit = lambda x, z: float(np.nan_to_num(H.C.toit(x, z)[0], neginf=0.30)); M = Maille(); xs = np.array((-0.535, -0.45, -0.30, -0.15, 0, 0.15, 0.30, 0.45, 0.535))
    G = [[(x, float(np.interp(abs(x), e[:, 0], e[:, 1])) - 0.004, float(np.interp(abs(x), e[:, 0], e[:, 2])) + 0.004) for x in xs], [(x * 1.005, min(toit(x, -0.20) - 0.028, 0.180 if abs(x) < 0.5 else 0.142), -0.200) for x in xs], [(x * 1.01, min(toit(x, z0) - 0.028, 0.215 if abs(x) < 0.5 else 0.158), z0) for x in xs]]; M.nappe(G, 'plafond', dens=0.7, lum=1.0)
    def cote(c):
        L = []
        for z in (z0, 0.1, 0.35, 0.6, 0.8, z1): xh, yh = float(H.xh(z)), float(H.yh(z)); yt = toit(hw, z) - 0.030; L.append([(c * (xh - 0.004), yh + 0.004, z), (c * (xh - 0.024), yh + 0.008, z), (c * (xh - 0.048), min(yh + 0.026, yt), z), (c * (hw + 0.020), yt, z), (c * hw, yt - 0.002, z), (c * (hw - 0.006), yt + 0.022, z)])
        return L
    for c in (-1, 1): M.nappe(cote(c), 'plafond', dens=0.5, lum=0.8)
    for za, zb_ in ((z0, z0 + 0.006), (z1, z1 - 0.006)): M.nappe([[(x, toit(x, za) - 0.030, za) for x in xs[1:-1]], [(x, toit(x, za) - 0.006, zb_) for x in xs[1:-1]]], 'plafond', dens=0.4, lum=0.6)
    M.nappe([[(x, toit(x, z) - 0.030, z) for x in xs[1:-1]] for z in (z1, 1.03)], 'plafond', dens=0.4, lum=0.5); H.fixe('ciel', M, vers=(0, -0.3, 0.3)); H.vitres([('T', 'F', [(-hw, 0.232, z0), (hw, 0.232, z0), (hw, 0.236, z1), (-hw, 0.236, z1)])])
    for z in (0.42,): M = Maille(); M.boite((0, toit(0, z) - 0.020, z), (2 * hw, 0.014, 0.050), 'plafond', 0.004, dens=0.4, lum=0.6); P.fixe('traverse', M)


def cabine():
    H.cadre_pare(); toit(); H.pied('pied_milieu', 0.098, 0.190, lh=(-0.018, -0.012)); yb = H.sol
    M = Maille(); M.nappe([[(x, yb, z) for x in (-0.72, -0.40, -0.12, 0.12, 0.40, 0.72)] for z in (-0.85, -0.3, 0.3, 0.9, 1.45)], 'moquette', dens=0.33, lum=0.5); H.fixe('plancher', M, vers=(0, 0, 0))
    M = Maille(); M.nappe([[(x, y, z) for x in (-0.70, -0.35, 0, 0.35, 0.70)] for y, z in ((yb, -0.82), (-0.78, -1.0), (-0.58, -1.02))], 'moquette', dens=0.3, lum=0.5); H.fixe('tablier', M, vers=(0, -0.5, 0)); H.pedales(-0.800, -0.745, trois=False, mat='satin', xs=(-0.115, -0.030, 0.100))
    H.siege('siege', (xo, -0.640, 0.060), l=0.52); P.fixe('siege', None, T(-xo, -0.640, 0.060))
    B = lambda M, l, h, e, mt, rep: M.ajoute(boudin(Maille(), l, h, e, mt, 0.045, 0.014, 0.008, 2, 0.33, 0.4), rep); M = Maille()
    for c in (-1, 1): B(M, 0.62, 0.48, 0.13, 'siege', repere((c * 0.32, -0.680, 0.98), X, (0, 0.12, -1))); B(M, 0.62, 0.60, 0.11, 'siege', repere((c * 0.32, -0.330, 1.30), (-1, 0, 0), (0, 0.95, 0.30))); B(M, 0.24, 0.12, 0.07, 'siege2', repere((c * 0.33, -0.015, 1.375), (-1, 0, 0), (0, 0.98, 0.2)))
    M.boite((0, -0.84, 1.02), (1.28, 0.24, 0.44), 'noir', 0.01, '-z', dens=0.2, lum=0.3); P.fixe('banquette', M)
    M = Maille(); M.nappe([[(x, y, z) for x in (-0.62, -0.3, 0.3, 0.62)] for y, z in ((-0.12, 1.38), (-0.150, 1.40), (-0.165, 1.60), (-0.175, 2.0))], 'noir', dens=0.25, lum=0.4); H.fixe('tablette_ar', M, vers=(0, 0.3, 0.6))
    def custode(c, g):
        z = np.array((1.02, 1.2, 1.4, 1.7, 2.0)); xa = np.array((0.592, 0.602, 0.600, 0.55, 0.50)); ya = np.array((0.105, 0.062, 0.010, -0.09, -0.17)); xb_ = np.array((0.42, 0.485, 0.495, 0.50, 0.48)); yb_ = np.array((0.185, 0.145, 0.090, -0.015, -0.120)); M = Maille(); A, B_ = np.column_stack([c * xa, ya, z]), np.column_stack([c * xb_, yb_, z]); M.nappe([list(A + (B_ - A) * t) for t in (0, 0.5, 1)], 'plafond', dens=0.3, lum=0.5); H.fixe('custode' + g, M, vers=(0, -0.2, 0.9))
    H.symetrique(custode)
    H.retroviseur((-0.016, 0.108, -0.425), l=0.176, h=0.049, r=0.024, pied_=(-0.008, 0.169, -0.269))
    for c in (-1, 1): H.pare_soleil((c * 0.300, 0.160, -0.185), l=0.28, h=0.115, incl=6)
    H.plafonnier((0.0, 0.176, -0.165))
    H.croissants(T(0.360, -0.605, -0.040) @ R(Y, -24) @ R(X, -90 + 6))


def volant():
    m = H.volant((xo, -0.3720, -0.440), 25, r=0.170, a=0.0145, b=0.0165, plat=0.012, coutures=(176, 184, 186), pouces=0.12, creux=0.030, mats=('cuir', 'cuirperf')); pv, zc = H.pv, H.zc
    for g, d in ((180, -1), (0, 1)): H.branche(g, 0.058, 0.032, 1, 1, 'satin', r0=0.034, dec=-0.004 * d)
    H.branche(270, 0.090, 0.060, 1, 1, 'cuir', r0=0.030, ep_=0.012)
    H.coussin(0.136, 0.088, 0.028, 'cuir', r=0.040, bombe=0.009, d=0.030)
    M = Maille(); M.plaque(contour(0.046, 0.026, 0.012, 4), 0.0050, 'piano', 0.0012, dens=0.8, use=0.2); P.moule('touches', M)
    for c, ic in ((-1, ('−', '+')), (1, ('§tel', '§voix'))):
        q = m @ T(c * 0.0965, 0.0, zc + 0.0185) @ R(Y, -c * 9); P.pose('touches', q, pv)
        for i, t in enumerate(ic): P.texte(q, t, (i - 0.5) * 0.0205, 0, 0.0064, (232, 236, 238), z=0.0056, lum=0.9, piece=pv)
    H.colonne()


planche(); ecrans(); console(); portes(); cabine(); volant()
b, e = np.array(K['base']), np.array(K['entete']); H.vitres([('F', 'F', [b[5] * (-1, 1, 1), b[5], e[5], e[5] * (-1, 1, 1)])])
for c, g in ((-1, 'G'), (1, 'D')):
    f = lambda z, h: (c * float(H.xc(z) if not h else H.xh(z)), float(H.yc(z) if not h else H.yh(z)), z); H.vitres([(g + '1', g, [f(-0.82, 0), f(0.09, 0), f(0.075, 1), f(-0.24, 1)]), (g + '2', g, [f(0.20, 0), f(1.36, 0), f(1.04, 1), f(0.18, 1)])])
H.vitres([('A', 'F', [(-0.48, -0.14, 1.98), (0.48, -0.14, 1.98), (0.42, 0.19, 1.08), (-0.42, 0.19, 1.08)])])
P.facteur = {'banquette': 0.6, 'arriere*': 0.7, 'siege': 0.75, 'plancher': 0.6, 'tablier': 0.5, 'tablette_ar': 0.5, 'custode*': 0.6, 'joue*': 0.6}
VUES = {'pilote': ((xo, 0, 0), 0, K['tangage'], 62), 'large': ((0.0, 0.02, 0.35), 0, -14, 80), 'bas': ((xo, 0, 0), 14, -38, 62), 'gauche': ((xo, 0, 0), -65, -14, 62), 'droite': ((xo, 0, 0), 60, -14, 62), 'compteur': ((xo, -0.10, -0.30), 0, -22, 44), 'centre': ((-0.10, -0.10, -0.20), 14, -28, 54), 'arriere': ((0, 0.02, -0.35), 180, -10, 72), 'plafond': ((xo, 0, 0.1), 15, 32, 62)}
if __name__ == '__main__':
    H.lancer(VUES, {'boite': [0.66, 0.23, 0.98, -1.05, 1.5], 'verre': H.verre_pare() if sys.argv[1:2] == ['paquet'] else None, 'toiles': {'vive': {'l': 720, 'h': 240, 'zones': {'combine': [0, 0, 720, 240]}}, 'lente': {'l': 640, 'h': 400, 'zones': {'central': [0, 0, 640, 400]}}}})
