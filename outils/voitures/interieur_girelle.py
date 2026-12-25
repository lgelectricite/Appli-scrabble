"""
Corniche — habitacle de la Girelle, sportive : cuir mat et maille technique, surpiqûres corail, compte-tours rond au centre du regard, volant à méplat,
palettes, console haute à basculeurs. Voir habitacle.py pour les étapes. Courbes relevées sur data/corniche/voitures/girelle.bin (coque.py).
"""
from habitacle import *

OEIL = (-0.37, 1.04, -0.02)
K = dict(ref=(1.02, -0.02), limite=0.80, ep_montant=0.022, min_montant=0.018, l_montant=(0.044, 0.060), monte=1.2, joint_haut=0.44, dir_montant=(-0.55, 0, -0.83), sol=0.20, tangage=-0.4, lunette_z=1.2, commodo=0.140, portee=0.52,
    miroir={'lunette': [0, 0.055, 0.335, 0.085, 1.15, 0.05], 'cotes': [0.60, 0.0, 0.20, 0.30, 0.10], 'tetes': [[0.37, -0.05, 0.40, 0.15, 0.10, 0.06, 0.45], [-0.37, -0.05, 0.40, 0.15, 0.10, 0.06, 0.45]]}, secteurs=[(-36, 40, 1), (40, 85.5, 0), (85.5, 94.5, 2), (94.5, 140, 0), (140, 216, 1), (216, 324, 0)],
    base=[(0, -0.167, -0.948), (0.2, -0.163, -0.914), (0.3, -0.162, -0.889), (0.4, -0.161, -0.847), (0.5, -0.155, -0.783), (0.56, -0.144, -0.722), (0.61, -0.134, -0.662)],
    entete=[(0, 0.203, -0.214), (0.2, 0.203, -0.208), (0.3, 0.201, -0.202), (0.4, 0.188, -0.212), (0.46, 0.170, -0.230), (0.51, 0.150, -0.250), (0.545, 0.136, -0.268)],
    ceinture=[(-0.95, 0.10, -0.167), (-0.847, 0.40, -0.161), (-0.783, 0.50, -0.155), (-0.722, 0.56, -0.144), (-0.662, 0.615, -0.134), (-0.60, 0.655, -0.130), (-0.40, 0.682, -0.124), (-0.1, 0.700, -0.114), (0.1, 0.701, -0.108), (0.4, 0.690, -0.092), (0.6, 0.664, -0.080), (1.0, 0.62, -0.075), (1.5, 0.56, -0.090)],
    haut=[(-0.25, 0.550, 0.143), (-0.1, 0.556, 0.163), (0.0, 0.550, 0.178), (0.2, 0.556, 0.168), (0.3, 0.566, 0.156), (0.4, 0.587, 0.118), (0.5, 0.611, 0.073), (0.57, 0.628, 0.040)],
    montant=[(-0.14, -0.672, -0.632), (-0.08, -0.596, -0.556), (0.0, -0.492, -0.452), (0.08, -0.385, -0.345), (0.14, -0.296, -0.256), (0.165, -0.258, -0.218)])
H = Habitacle('girelle', OEIL, K); P = H.P; xo = H.xo; CO = (226, 92, 46)
matiere('haut', (46, 47, 51), 'Leather037', 0.10, 0.10, (0.93, 0.04), 0.00016, usure=((56, 57, 60), 0.35), sale=0.40, alea=0.05)                  # velours technique : aucun reflet
matiere('cuir', (42, 42, 45), 'Leather026', 0.15, 0.16, (0.50, 0.12), 0.00010, usure=((66, 64, 62), 0.35), alea=0.03, sale=0.35)
matiere('velours', (42, 43, 47), 'Leather037', 0.07, 0.16, (0.94, 0.04), 0.00020, usure=((60, 60, 62), 0.55), alea=0.06, sale=0.45)                  # jante, lustrée aux mains
matiere('corail', (138, 50, 27), 'Leather026', 0.16, 0.14, (0.52, 0.10), 0.00010, usure=((168, 84, 54), 0.35), alea=0.03, sale=0.35)
matiere('maille', (74, 76, 82), 'Fabric030', 0.060, 0.9, (0.90, 0.10), 0.0006, usure=((78, 80, 84), 0.25), sale=0.35)
matiere('titane', (92, 92, 95), 'Metal009', 0.20, 0.30, (0.38, 0.12), 0.00001, metal=0.95, usure=((160, 160, 162), 0.4), sale=0.3)
matiere('bas', (54, 55, 59), 'Leather026', 0.18, 0.18, (0.64, 0.12), 0.00012, usure=((74, 74, 74), 0.3), sale=0.4)
matiere('montant', (58, 59, 62), 'Fabric030', 0.05, 0.35, (0.94, 0.05), 0.0002, sale=0.3, alea=0.03)
matiere('plafond', (50, 51, 54), 'Fabric034', 0.12, 0.30, (0.96, 0.04), 0.00025, sale=0.25, alea=0.03)
matiere('moquette', (36, 36, 39), 'Carpet012', 0.20, 1.0, (0.97, 0.08), 0.0018, sale=0.5)


def zb(x): return -0.612 - 0.055 * (np.abs(x) / 0.62) ** 2.4
XL = 0.632


def planche():
    U = np.array([-1, -0.95, -0.85, -0.72, -0.58, -0.44, -0.30, -0.15, 0, 0.15, 0.30, 0.44, 0.58, 0.72, 0.85, 0.95, 1.0]); b = H.base; o = np.argsort(b[:, 0]); bx, by, bz = b[o].T; rang = lambda f: [f(u) for u in U]; vague = lambda x: 0.010 * np.exp(-((x - xo) / 0.16) ** 2)
    def dessus(t):
        def f(u): xa = u * 0.612; za, ya = np.interp(xa, bx, bz) + 0.002, np.interp(xa, bx, by) - 0.004; xl = u * XL; zl = zb(xl) - 0.055; return (xa + (xl - xa) * t, ya + (-0.196 + vague(xl) - ya) * t + 0.004 * math.sin(math.pi * t), za + (zl - za) * t)
        return f
    lev = lambda dz, y, k=1.0: (lambda u: (u * XL, y + k * vague(u * XL), zb(u * XL) + dz))
    M = Maille(); M.nappe([rang(dessus(t)) for t in (0, 0.35, 0.7, 1.0)] + [rang(lev(*q)) for q in ((-0.022, -0.1945), (-0.004, -0.1985), (0.004, -0.2070), (0.002, -0.2170), (-0.010, -0.2250), (-0.030, -0.2290))], 'haut', dens=0.85, lum=1.1); H.fixe('planche', M, vers=(0, 0, 0))
    M = Maille(); M.nappe([rang(lev(*q, 0.3)) for q in ((-0.030, -0.2290), (-0.050, -0.2330), (-0.066, -0.2500), (-0.070, -0.2900), (-0.058, -0.3280), (-0.034, -0.3440))], 'maille', dens=0.85, lum=0.9); H.fixe('gorge', M, vers=(0, -0.2, 0))
    M = Maille(); M.nappe([rang(lev(*q, 0.0)) for q in ((-0.034, -0.3440), (-0.014, -0.3470), (-0.004, -0.3560), (-0.004, -0.3720), (-0.016, -0.3860), (-0.040, -0.3960))], 'corail', dens=0.9, lum=0.9); H.fixe('bourrelet', M, vers=(0, -0.3, 0))
    M = Maille(); M.nappe([rang(lev(*q, 0.0)) for q in ((-0.040, -0.3960), (-0.044, -0.4200), (-0.070, -0.5000), (-0.130, -0.5600), (-0.22, -0.60))], 'bas', dens=0.5, lum=0.7); H.fixe('bas_planche', M, vers=(0, -0.4, 0))
    M = Maille(); M.tube([lev(-0.0370, -0.3425, 0.0)(u) for u in U], 0.0020, 0.0020, 6, 'titane', Y, False, dens=0.5, lum=0.6); M.tube([lev(-0.0425, -0.3975, 0.0)(u) for u in U], 0.0020, 0.0020, 6, 'titane', Y, False, dens=0.4, lum=0.5); P.fixe('filets', M)
    points(P, lambda c, t: np.array((0, 0.75, 0.66)), [np.array(lev(-0.0090, -0.1962)(u)) for u in np.linspace(-0.97, 0.97, 44)], CO, pas=0.0080, l=0.0054, e=0.0012)
    points(P, lambda c, t: np.array((0, 0.80, 0.60)), [np.array(lev(-0.0195, -0.3452, 0.0)(u)) for u in np.linspace(-0.97, 0.97, 30)], (228, 214, 196), pas=0.0085, l=0.0054, e=0.0011)
    N_ = [np.array(dessus(0.10)(u)) for u in U[3:14]]; L = [N_[0]] + [a + (b - a) * t for a, b in zip(N_[:-1], N_[1:]) for t in (0.5, 1.0)]
    for a, c in zip(L[:-1], L[1:]): d = nn(c - a); k = repere((a + c) / 2 + (0, 0.0014, 0), d, nn(np.cross(d, (0, -1, 0.1)))); k = k if k[1, 2] > 0 else k @ R(X, 180); w = float(np.linalg.norm(c - a)) * 0.47; P.trait(k, [(-w, 0), (w, 0)], 0.013, (14, 14, 15), 0.0006, 0)


# le bloc d’instruments : compte-tours rond, sous une casquette gainée
MC = T(xo, -0.2685, -0.596) @ R(X, -16)


def bloc():
    m = MC; n = 44; t = np.arange(n) / n * 2 * np.pi; c, s_ = np.cos(t), np.sin(t); up = np.clip(s_ + 0.30, 0, None) ** 1.3; f = lambda r, z, k=0.0: np.column_stack([r * c * (1 + 0.05 * k), r * s_, np.broadcast_to(z, n)])
    M = Maille(); M.anneaux([f(0.086, -0.10), f(0.0845, 0.010 + 0.022 * up), f(0.0825, 0.016 + 0.034 * up), f(0.0785, 0.018 + 0.036 * up), f(0.0740, 0.015 + 0.033 * up), f(0.0720, 0.010 + 0.024 * up), f(0.0700, 0.006)], 'haut', 'b' * 6, dens=1.0, lum=1.1, use=[0, 0.1, 0.4, 0.3, 0.1, 0]); H._dehors(M, lambda p: np.array((p[0], p[1], 0)) / max(math.hypot(p[0], p[1]), 1e-6) * 0.078); P.fixe('casquette', M, m)
    M = Maille(); M.tour([(0.0705, 0.0060), (0.0640, 0.0090), (0.0605, 0.0092), (0.0580, 0.0070), (0.0560, 0.0030)], n, 'titane', tete=False, use=[0.1, 0.2, 0.3, 0.1], dens=0.9, mats=['noir', 'titane', 'titane', 'noir']); P.fixe('lunette', M, m); P.ecran('combine', m, 0.1124, 0.1124, z=0.0024)
    points(P, lambda q, t: q - (m[:3, 3] + m[:3, 2] * 0.03), [app(m, (0.0815 * math.cos(a), 0.0815 * math.sin(a), 0.0175 + 0.0355 * max(math.sin(a) + 0.30, 0) ** 1.3)) for a in np.linspace(rad(8), rad(172), 26)], CO, pas=0.0072, l=0.0050, e=0.0011, z=0.0014)
    # ailettes : feux à gauche, essuie-glace et rhéostat à droite
    for c_, ic in ((-1, ('§feux', '§brume')), (1, ('§balai', '§degivre'))):
        q = m @ T(c_ * 0.1130, -0.022, -0.012) @ R(Y, -c_ * 16); M = Maille(); M.plaque(contour(0.046, 0.066, 0.010, 4), 0.010, 'noir', 0.0020, z0=-0.02, dens=0.8, use=0.3); P.fixe('ailette%d' % (c_ > 0), M, q)
        for i, t_ in enumerate(ic): H.bouton(q @ T(0, 0, -0.0100), 0, 0.0165 - i * 0.033, 0.034, 0.026, t_, mat='piano', e=0.0024, taille=0.0092, r=0.004, lum=0.9)


def centre():
    m = T(0.036, -0.2830, -0.594) @ R(Y, -9) @ R(X, -16); f = lambda k, z: [(x, y, z) for x, y in contour(0.156 + k, 0.100 + k, 0.007 + k / 2, 4)]; M = Maille(); M.plaque(contour(0.156, 0.100, 0.007, 4), 0.0085, 'piano', 0.0012, z0=-0.004, dens=0.7, use=0.1); M.anneaux([f(-0.010, -0.060), f(0.0030, -0.014), f(0.0046, -0.004), f(0.0040, 0.0030), f(0.0, 0.0030)], 'titane', 'bbbp', fond=False, dens=0.6, use=[0, 0.2, 0.4, 0.2]); P.fixe('dalle', M, m); P.ecran('central', m, 0.1400, 0.0840, z=0.0052)
    # platine des basculeurs, sous l’écran
    q = T(0.020, -0.3950, -0.602) @ R(X, -30); M = Maille(); M.plaque(contour(0.206, 0.058, 0.010, 4), 0.0060, 'titane', 0.0016, z0=-0.012, dens=0.9, use=0.3); P.fixe('platine', M, q)
    M = Maille(); M.boite((0, 0, 0.0055), (0.0150, 0.0300, 0.0110), 'noir', 0.0016, '-z', rayon=0.003, n=2, dens=0.9); M.boite((0, 0.0070, 0.0125), (0.0110, 0.0130, 0.0060), 'satin', 0.0012, '-z', rayon=0.002, n=2, dens=0.9); P.moule('basculeur', M); M = Maille(); M.tube([(0, -0.019, 0), (0, -0.017, 0.016), (0, 0, 0.021), (0, 0.017, 0.016), (0, 0.019, 0)], 0.0016, 0.0016, 6, 'titane', X, False, dens=0.6); P.moule('arceau', M)
    for i, t in enumerate(('§froid', '§vent', '§lave', '§son', '§serrure', '§detresse')):
        x = -0.0800 + i * 0.0320; P.pose('basculeur', q @ T(x, 0.004, -0.0056) @ R(X, 8 if i % 2 else -8)); P.texte(q, t, x, -0.0222, 0.0070, (236, 236, 234) if i < 5 else (240, 70, 48), z=-0.0048, lum=0.9)
        if i < 5: P.pose('arceau', q @ T(x + 0.0160, 0.004, -0.0060))
    for c, x in ((-1, -0.122), (1, 0.206)): H.aerateur_rond(T(x, -0.2850, float(zb(x)) - 0.0665) @ R(Y, -c * 6) @ R(X, -4), 0.0290, bague='corail', nom='aer_g', lames=3)
    for c in (-1, 1): H.aerateur_rond(T(c * 0.566, -0.2850, float(zb(0.566)) - 0.0600) @ R(Y, -c * 14) @ R(X, -4), 0.0290, bague='corail', nom='aer_g', lames=3)
    P.texte(T(0.392, -0.2880, float(zb(0.392)) - 0.0695) @ R(Y, 6.4) @ R(X, 3), 'Girelle', 0, 0, 0.0175, CO, z=0.0030, lum=0.0, gras=700)


def console():
    """console haute : appui-genoux, démarrage, touches de marche, fourre-tout, accoudoir"""
    L = [(-0.150, -0.640), (-0.420, -0.640), (-0.440, -0.560), (-0.4600, -0.470), (-0.505, -0.350), (-0.545, -0.200), (-0.560, 0.0), (-0.560, 0.36)]; L = L[2:]; yb = H.sol; M = Maille(); w = 0.094; G = []
    for y, z in L: G.append([(-w - 0.012, yb, z), (-w, y - 0.030, z), (-w + 0.006, y - 0.010, z), (-w + 0.018, y, z), (0, y + 0.001, z), (w - 0.018, y, z), (w - 0.006, y - 0.010, z), (w, y - 0.030, z), (w + 0.012, yb, z)])
    M.nappe(G, 'cuir', dens=0.7, lum=0.8); H._dehors(M, lambda p: np.array((0, yb - 0.2, p[2]))); P.fixe('console', M)
    pl = lambda z: (float(np.interp(z, [q[1] for q in L], [q[0] for q in L])), math.degrees(math.atan2(np.interp(z + 0.02, [q[1] for q in L], [q[0] for q in L]) - np.interp(z - 0.02, [q[1] for q in L], [q[0] for q in L]), 0.04)))
    def sur(z, dy=0.002): y, a = pl(z); return T(0, y + dy, z) @ R(X, -90 - a)
    m = sur(-0.415); M = Maille(); M.plaque(contour(0.140, 0.112, 0.012, 4), 0.0040, 'titane', 0.0014, z0=-0.003, dens=0.9, use=0.3); P.fixe('platine2', M, m)
    H.bouton(m @ T(0, 0, 0.0008), 0, 0.026, 0.044, 0.044, None, mat='corail', e=0.0060, r=0.010); P.texte(m, 'DÉMARRAGE', 0, 0.030, 0.0056, (250, 244, 236), z=0.0075, lum=0.9, gras=700); P.texte(m, '§marche', 0, 0.0185, 0.0080, (250, 244, 236), z=0.0075, lum=0.9)
    for i, t in enumerate(('R', 'N', 'A')): H.bouton(m @ T(0, 0, 0.0008), -0.044 + i * 0.044, -0.030, 0.038, 0.030, t, mat='piano', e=0.0034, taille=0.0120, r=0.006, lum=1.0, coul=(255, 122, 64) if i == 2 else (232, 234, 236))
    H.molette(m, -0.048, 0.026, 0.0135, 0.0150, 'noir', 'satin', index=40, nom='mol_mode'); H.molette(m, 0.048, 0.026, 0.0135, 0.0150, 'noir', 'satin', index=-30, nom='mol_mode'); P.texte(m, 'ROUTE', -0.048, 0.0465, 0.0036, (230, 230, 228), z=0.0014, lum=0.9); P.texte(m, 'SON', 0.048, 0.0465, 0.0036, (230, 230, 228), z=0.0014, lum=0.9)
    m = sur(-0.250); M = Maille(); M.cadre(contour(0.128, 0.150, 0.016, 4), contour(0.112, 0.134, 0.010, 4), 0.003, 0.030, 'noir', 0.0012, dens=0.7); M.plaque(contour(0.112, 0.134, 0.010, 4), 0.001, 'caoutchouc', 0.0003, z0=-0.026, flanc=False, dens=0.6); P.fixe('videpoche', M, m)
    M = Maille(); M.boite((0, 0, 0), (0.074, 0.016, 0.044), 'noir', 0.004, rayon=0.008, n=3, dens=0.8); P.fixe('lunettes_etui', M, m @ T(0.004, 0.012, -0.016) @ R(X, 90) @ R(Y, 18))
    for c in (-1, 1): points(P, lambda q, t: np.array((c * 0.45, 0.9, 0)), [(c * (w - 0.0145), y + 0.0004, z) for y, z in L if z > -0.50], CO, pas=0.0088, l=0.0058, e=0.0012)


def portes():
    H.flanc(-0.640, 0.330, 'porte', [(0.001, 0.003, 'joint'), (-0.004, 0.013, 'haut'), (-0.004, 0.036, 'haut'), (0.012, 0.050, 'haut'), (0.052, 0.058, 'corail'), (0.064, 0.050, 'corail'), (0.150, 0.054, 'corail'), (0.158, 0.064, 'maille'), (0.166, 0.064, 'maille'), (0.300, 0.060, 'maille'), (0.310, 0.050, 'bas'), (0.55, 0.036, 'bas'), (0.72, 0.030, 'bas')], n=10)
    H.symetrique(lambda c, g: H.fixe('joue' + g, (lambda M: (M.nappe([[(c * x, y, z) for z, x in ((-0.95, 0.52), (-0.78, 0.585), (-0.60, 0.612))] for y in (-0.235, -0.42, -0.70, -0.90)], 'bas', dens=0.35, lum=0.4), M)[1])(Maille()), vers=(0, -0.5, -0.7)))
    H.flanc(0.330, 1.40, 'arriere', [(0.001, 0.003, 'joint'), (-0.004, 0.013, 'haut'), (0.004, 0.050, 'haut'), (0.060, 0.056, 'bas'), (0.40, 0.050, 'bas'), (0.72, 0.036, 'bas')], n=6, dens=0.3, lum=0.4)
    def un(c, g):
        w = lambda z, h, r: H.mur(c, z, h, r); M = Maille(); M.tube(lisse([w(-0.50, 0.240, 0.060), w(-0.46, 0.224, 0.094), w(-0.36, 0.214, 0.108), w(-0.10, 0.206, 0.112), w(0.12, 0.206, 0.108), w(0.22, 0.216, 0.084), w(0.24, 0.230, 0.058)], 13), 0.026, 0.017, 10, 'cuir', X, dens=0.7, lum=0.8); P.fixe('accoudoir' + g, M)
        points(P, lambda q, t: np.array((-c * 0.4, 0.9, 0)), [w(z, 0.189, 0.110) for z in np.linspace(-0.34, 0.12, 9)], CO, pas=0.0085, l=0.0056, e=0.0012) if c < 0 else None
        M = Maille(); sangle(M, [w(-0.31, 0.108, 0.056), w(-0.30, 0.105, 0.074), w(-0.20, 0.103, 0.082), w(-0.10, 0.105, 0.074), w(-0.09, 0.108, 0.056)], 0.0110, Y, n=8, dens=0.8); P.fixe('tirant' + g, M)
        m = repere(w(-0.440, 0.098, 0.0530), (0, 0, c), Y); M = Maille(); M.boite((0, 0, 0.002), (0.088, 0.030, 0.012), 'titane', 0.003, '-z', rayon=0.010, n=4, dens=0.9); M.boite((0.004 * c, -0.002, 0.0095), (0.062, 0.014, 0.004), 'noir', 0.0012, '-z', rayon=0.005, n=3, dens=0.8); P.fixe('poignee' + g, M, m)
        m = repere(w(-0.500, 0.400, 0.054), (0, 0, c), Y); M = Maille(); M.tour([(0.076, 0), (0.074, 0.006), (0.067, 0.0075), (0.062, 0.0045)], 26, 'titane', tete='noir', dens=0.8, use=[0.2, 0.3, 0.1]); P.fixe('hp' + g, M, m, peinture=(lambda d: d.trous(-0.060, -0.060, 0.060, 0.060, 0.0052, 0.0016, (0, 0, 0.058))) if c < 0 else None)
        H.ceinture(c, 0.420, 0.030, None, g)
    H.symetrique(un)
    v = H.mur(-1, -0.300, 0.1955, 0.108); m = repere(v, (0, 0, -1), (1, 0, 0)); m = m if m[1, 2] > 0 else repere(v, (0, 0, 1), (1, 0, 0)); M = Maille(); M.boite((0, 0, 0), (0.120, 0.036, 0.008), 'titane', 0.002, rayon=0.010, n=3, dens=0.8); P.fixe('leve_vitres', M, m)
    for x in (-0.034, 0.0, 0.034): H.bouton(m @ T(0, 0, 0.004), x, 0, 0.024, 0.022, mat='noir', e=0.004)


def cabine():
    H.cadre_pare(joint_='joint'); H.ciel(z1=0.565, ep=0.026); yb = H.sol
    M = Maille(); M.nappe([[(x, yb, z) for x in (-0.68, -0.40, -0.12, 0.12, 0.40, 0.68)] for z in (-0.80, -0.3, 0.2, 0.55)], 'moquette', dens=0.35, lum=0.5); H.fixe('plancher', M, vers=(0, 0, 0))
    M = Maille(); M.nappe([[(x, y, z) for x in (-0.64, -0.35, 0, 0.35, 0.64)] for y, z in ((yb, -0.78), (-0.72, -0.92), (-0.55, -0.92))], 'moquette', dens=0.3, lum=0.5); H.fixe('tablier', M, vers=(0, -0.5, 0)); H.pedales(-0.730, -0.690, trois=False, mat='titane', xs=(-0.115, -0.030, 0.095))
    def baquet(c, g):
        nom = 'baquet'
        M = Maille(); do = repere((0, 0.245, 0.330), (-1, 0, 0), (0, math.cos(rad(19)), math.sin(rad(19)))); B = lambda Q, l, h, e, mt, rep, b=0.03, r=0.014, cr=0.0, dn=0.6: (boudin(Q, l, h, e, mt, b, r, cr, 2, dn, 0.55), M.ajoute(Q, rep))
        if nom not in P.moules:
            s0 = repere((0, -0.105, 0.03), X, (0, 0.16, -1)); B(Maille(), 0.30, 0.46, 0.110, 'maille', s0, cr=0.010); [B(Maille(), 0.105, 0.47, 0.170, 'cuir', s0 @ T(k * 0.196, 0, 0.004) @ R(Y, -k * 14)) for k in (-1, 1)]; [B(Maille(), 0.28, 0.105, 0.105, 'maille', do @ T(0, y, 0), 0.022, 0.012, 0.006, 0.6) for y in (-0.215, -0.100, 0.015, 0.130)]; [B(Maille(), 0.105, 0.56, 0.165, 'cuir', do @ T(k * 0.190, -0.02, 0.006) @ R(Y, -k * 16)) for k in (-1, 1)]; B(Maille(), 0.40, 0.115, 0.095, 'corail', do @ T(0, 0.262, 0.004)); B(Maille(), 0.27, 0.165, 0.090, 'cuir', do @ T(0, 0.400, 0.010))
            Q = Maille(); Q.plaque([(-0.235, -0.31), (0.235, -0.31), (0.262, 0.05), (0.235, 0.27), (0.150, 0.33), (0.125, 0.47), (-0.125, 0.47), (-0.150, 0.33), (-0.235, 0.27), (-0.262, 0.05)], 0.040, 'noir', 0.012, dens=0.35, lum=0.4); M.ajoute(Q, do @ T(0, 0, 0.004) @ R(Y, 180)); M.boite((0, -0.185, 0.03), (0.44, 0.13, 0.46), 'noir', 0.01, '-z', dens=0.25, lum=0.35); P.moule(nom, M)
        P.fixe(nom, None if c > 0 else M, T(c * 0.37, -0.615, 0.060))
    H.symetrique(baquet)
    # plage, custodes et fond de lunette
    M = Maille(); M.nappe([[(x, y, z) for x in (-0.66, -0.36, 0, 0.36, 0.66)] for y, z in ((yb, 0.52), (-0.30, 0.56), (-0.150, 0.60), (-0.120, 0.70), (-0.110, 1.10), (-0.090, 1.50), (0.0, 1.55))], 'moquette', dens=0.28, lum=0.4); H.fixe('plage', M, vers=(0, 0.3, 0.3))
    def custode(c, g):
        z = np.array((0.50, 0.70, 0.90, 1.15, 1.40)); xa, ya = H.xc(z) - 0.004, H.yc(z) - 0.002; xb_, yb_ = np.array((0.42, 0.385, 0.375, 0.37, 0.37)), np.array((0.215, 0.165, 0.110, 0.050, -0.035)); A = np.column_stack([c * xa, ya, z]); B = np.column_stack([c * xb_, yb_, z]); M = Maille(); M.nappe([list(A + (B - A) * t + (0, 0.025 * math.sin(math.pi * t), 0)) for t in (0, 0.35, 0.7, 1.0)], 'plafond', dens=0.35, lum=0.5); H.fixe('custode' + g, M, vers=(0, -0.1, 0.8))
    H.symetrique(custode)
    H.retroviseur((-0.018, 0.112, -0.372), l=0.156, h=0.042, r=0.020, pied_=(-0.010, 0.185, -0.208))
    for c in (-1, 1): H.pare_soleil((c * 0.270, 0.172, -0.115), l=0.24, h=0.100, incl=2)
    H.plafonnier((0.0, float(H.C.toit(0, 0.02)[0]) - 0.029, 0.02), mat='noir')


def volant():
    matiere('jonc', (178, 64, 32), 'Leather026', 0.10, 0.10, (0.55, 0.1), 0.00008)
    m = H.volant((xo, -0.3080, -0.440), 21, r=0.174, a=0.0150, b=0.0172, plat=0.020, mats=('velours', 'cuirperf', 'jonc'), coutures=CO, pouces=0.20, creux=0.036); pv, zc = H.pv, H.zc
    for g in (180, 0): H.branche(g, 0.074, 0.032, 1, 1, 'titane', r0=0.032, dec=0.006 * (1 if g else -1)); H.branche(g, 0.046, 0.016, 1, 1, 'noir', r0=0.032, ep_=0.0150)
    H.branche(270, 0.050, 0.026, 1, 1, 'titane', r0=0.032)
    H.coussin(0.118, 0.098, 0.030, 'cuir', r=0.034, bombe=0.010, d=0.032)
    M = Maille(); M.plaque(contour(0.040, 0.030, 0.008, 4), 0.0055, 'piano', 0.0012, dens=0.8, use=0.2); P.moule('touches', M)
    for c, ic in ((-1, ('−', '+')), (1, ('§tel', '§voix'))):
        q = m @ T(c * 0.0900, 0.002, zc + 0.0200) @ R(Y, -c * 9); P.pose('touches', q, pv)
        for i, t in enumerate(ic): P.texte(q, t, (i - 0.5) * 0.0185, 0, 0.0062, (232, 234, 236), z=0.0061, lum=0.9, piece=pv)
        k = m @ T(c * 0.0480, -0.0660, zc + 0.0160); M = Maille()
        if 'manettino' not in P.moules: M.tour([(0.0150, -0.012), (0.0150, 0.004), (0.0135, 0.0075), (0.0100, 0.0082)], 24, 'corail', creneaux=8, k=0.05, de=(0, 1), tete='noir', dens=0.9, use=[0.2, 0.5, 0.4]); P.moule('manettino', M)
        P.pose('manettino', k, pv); P.trait(k @ R(Z, 30 * c), [(0, 0.003), (0, 0.0095)], 0.0016, (246, 246, 244), 0.0085, 0.9); P.textes[-1]['piece'] = pv
    # palettes derrière la jante, fixées à la colonne : elles ne tournent pas avec le volant
    for c, cle, tx in ((-1, 'palette.g', '−'), (1, 'palette.d', '+')):
        q = m @ T(c * 0.106, 0.026, zc - 0.034); p = P.piece(cle, 'rot', q, Y, (-c * 0.05, 0, 0), 0, c * 7, cle, None, pos=0); M = Maille(); f = [(0.0, -0.046), (0.030, -0.054), (0.044, -0.030), (0.050, 0.020), (0.052, 0.062), (0.036, 0.074), (0.014, 0.060), (0.0, 0.030)]; f = [(c * x, y) for x, y in f]; f = f if c > 0 else f[::-1]; M.plaque(f, 0.0045, 'titane', 0.0014, dens=0.9, use=0.5); P.moule(cle, M); P.pose(cle, q, p); P.texte(q, tx, c * 0.032, 0.044, 0.0100, (240, 240, 238), z=0.0050, lum=0.4, piece=p)
    H.colonne()


planche(); bloc(); centre(); console(); portes(); cabine(); volant()
b, e = np.array(K['base']), np.array(K['entete']); H.vitres([('F', 'F', [b[5] * (-1, 1, 1), b[5], e[5], e[5] * (-1, 1, 1)])])
for c, g in ((-1, 'G'), (1, 'D')):
    f = lambda z, h: (c * float(H.xc(z) if not h else H.xh(z)), float(H.yc(z) if not h else H.yh(z)), z); H.vitres([(g + '1', g, [f(-0.60, 0), f(0.50, 0), f(0.42, 1), f(-0.20, 1)])])
H.vitres([('A', 'F', [(-0.335, -0.055, 1.50), (0.335, -0.055, 1.50), (0.335, 0.195, 0.62), (-0.335, 0.195, 0.62)])])
P.facteur = {'plancher': 0.6, 'tablier': 0.5, 'plage': 0.6, 'custode*': 0.6, 'arriere*': 0.6, 'baquet': 0.8, 'ciel': 0.8, 'joue*': 0.6}
VUES = {'pilote': ((xo, 0, 0), 0, K['tangage'], 62), 'large': ((0.0, 0.02, 0.35), 0, -14, 80), 'bas': ((xo, 0, 0), 14, -38, 62), 'gauche': ((xo, 0, 0), -65, -14, 62), 'droite': ((xo, 0, 0), 60, -14, 62), 'compteur': ((xo, -0.10, -0.30), 0, -26, 40), 'centre': ((-0.10, -0.10, -0.20), 14, -28, 54), 'arriere': ((0, 0.02, -0.35), 180, -10, 72), 'plafond': ((xo, 0, 0.1), 15, 32, 62)}
if __name__ == '__main__':
    H.lancer(VUES, {'boite': [0.60, 0.21, 0.84, -0.92, 1.2], 'verre': H.verre_pare() if sys.argv[1:2] == ['paquet'] else None, 'toiles': {'vive': {'l': 360, 'h': 360, 'zones': {'combine': [0, 0, 360, 360]}}, 'lente': {'l': 400, 'h': 240, 'zones': {'central': [0, 0, 400, 240]}}}})
