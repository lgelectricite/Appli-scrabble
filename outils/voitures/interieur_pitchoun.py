"""
Corniche — habitacle de la Pitchoun, petite citadine : planche claire, un gros compteur rond, un écran de sept pouces, levier au tableau.
Voir habitacle.py pour les étapes. Courbes relevées sur data/corniche/voitures/pitchoun.bin (coque.py).
"""
from habitacle import *

OEIL = (-0.345, 1.225, 0.10)
K = dict(ref=(1.205, 0.10), limite=0.80, ep_montant=0.024, min_montant=0.028, sol=0.24, tangage=-3.3, lunette_z=1.45, miroir={'lunette': [0, 0.02, 0.53, 0.115, 1.42, 0.05], 'cotes': [0.62, 0.0, 0.78, 0.14, 0.34], 'tetes': [[0.345, -0.02, 0.36, 0.13, 0.082, 0.05, 0.5], [-0.345, -0.02, 0.36, 0.13, 0.082, 0.05, 0.5], [0.31, -0.02, 1.24, 0.11, 0.055, 0.04, 0.8], [-0.31, -0.02, 1.24, 0.11, 0.055, 0.04, 0.8]]}, commodo=0.158,
    base=[(0, -0.217, -1.059), (0.2, -0.217, -1.041), (0.4, -0.217, -0.980), (0.5, -0.216, -0.933), (0.55, -0.215, -0.905), (0.60, -0.212, -0.865), (0.645, -0.205, -0.800)],
    entete=[(0, 0.213, -0.306), (0.2, 0.211, -0.300), (0.4, 0.203, -0.286), (0.5, 0.190, -0.279), (0.555, 0.168, -0.290), (0.590, 0.140, -0.310)],
    ceinture=[(-1.06, 0.10, -0.217), (-0.98, 0.40, -0.217), (-0.933, 0.50, -0.216), (-0.905, 0.55, -0.215), (-0.865, 0.60, -0.212), (-0.80, 0.645, -0.205), (-0.70, 0.690, -0.196), (-0.60, 0.710, -0.190), (-0.5, 0.714, -0.189), (-0.3, 0.720, -0.189), (0, 0.722, -0.188), (0.3, 0.723, -0.186), (0.5, 0.720, -0.177), (0.7, 0.717, -0.168), (0.9, 0.713, -0.160), (1.1, 0.703, -0.148), (1.5, 0.665, -0.135)],
    haut=[(-0.33, 0.605, 0.110), (-0.27, 0.605, 0.137), (-0.2, 0.600, 0.158), (-0.1, 0.596, 0.173), (0.0, 0.595, 0.178), (0.2, 0.600, 0.173), (0.35, 0.604, 0.168), (0.6, 0.606, 0.163), (0.8, 0.608, 0.153), (1.0, 0.606, 0.140), (1.25, 0.590, 0.115), (1.42, 0.570, 0.095)],
    montant=[(-0.215, -0.752, -0.708), (-0.16, -0.712, -0.668), (-0.10, -0.665, -0.622), (-0.06, -0.632, -0.588), (-0.02, -0.595, -0.545), (0.02, -0.545, -0.485), (0.06, -0.495, -0.415), (0.10, -0.435, -0.345), (0.14, -0.378, -0.278), (0.165, -0.340, -0.235)])
H = Habitacle('pitchoun', OEIL, K); P = H.P
matiere('haut', (62, 63, 66), 'Leather026', 0.16, 0.12, (0.82, 0.08), 0.00012, sale=0.35, alea=0.03)
matiere('creme', (196, 187, 166), 'Plastic013A', 0.10, 0.06, (0.30, 0.10), 0.00002, usure=((214, 208, 192), 0.3), sale=0.30, alea=0.015)          # bandeau laqué crème, un peu jauni
matiere('bas', (92, 92, 92), 'Plastic012A', 0.15, 0.25, (0.68, 0.15), 0.00014, usure=((126, 126, 124), 0.3), sale=0.4)
matiere('garni', (142, 140, 134), 'Fabric030', 0.09, 0.55, (0.94, 0.10), 0.0004, sale=0.35, alea=0.03)
matiere('siege', (124, 126, 126), 'Fabric030', 0.09, 0.75, (0.94, 0.10), 0.0005, usure=((146, 146, 144), 0.25), sale=0.35, alea=0.03)
matiere('siege2', (74, 76, 80), 'Fabric066', 0.095, 0.9, (0.94, 0.10), 0.0005, usure=((108, 108, 108), 0.25), sale=0.35)
matiere('mimosa', (206, 150, 34), 'Plastic013A', 0.10, 0.15, (0.36, 0.15), 0.00003, usure=((222, 188, 110), 0.3))
xo = H.xo


def zb(x): return -0.635 - 0.050 * (np.abs(x) / 0.65) ** 2.6                       # lèvre de la planche
def larg(z): return float(H.xc(z)) - 0.020


def planche():
    U = np.array([-1, -0.96, -0.86, -0.72, -0.56, -0.40, -0.24, -0.08, 0.08, 0.24, 0.40, 0.56, 0.72, 0.86, 0.96, 1.0]); b = H.base; o = np.argsort(b[:, 0]); bx, by, bz = b[o].T
    def rang(f): return [f(u) for u in U]
    def dessus(t):
        def f(u):
            xa = u * 0.655; za, ya = np.interp(xa, bx, bz) + 0.010, np.interp(xa, bx, by) - 0.010; xl = u * larg(zb(0.60)); zl = zb(xl) - 0.050; yl = -0.193; w = t; return (xa + (xl - xa) * w, ya + (yl - ya) * w + 0.006 * math.sin(math.pi * w), za + (zl - za) * w)
        return f
    def lev(dz, y): return lambda u: (u * larg(zb(0.60)), y, zb(u * larg(zb(0.60))) + dz)
    M = Maille(); M.nappe([rang(dessus(t)) for t in (0, 0.3, 0.65, 1.0)] + [rang(lev(*q)) for q in ((-0.022, -0.1915), (-0.006, -0.1950), (0.0005, -0.2025), (0.0, -0.2105), (-0.007, -0.2170), (-0.026, -0.2190))], 'haut', dens=0.8, lum=1.1); H.fixe('planche', M, vers=(0, 0, 0))
    M = Maille(); M.nappe([rang(lev(*q)) for q in ((-0.026, -0.2190), (-0.030, -0.2290))], 'noirmat', dens=0.3, lum=0.6); M.nappe([rang(lev(*q)) for q in ((-0.030, -0.2290), (-0.019, -0.2330), (-0.009, -0.2460), (-0.004, -0.2700), (-0.006, -0.3000), (-0.014, -0.3240), (-0.028, -0.3360))], 'creme', dens=0.85, lum=1.1, use=0.05); H.fixe('bandeau', M, vers=(0, -0.2, 0))
    # vide-poche ouvert sous le bandeau, puis bas de planche
    M = Maille(); M.nappe([rang(lev(*q)) for q in ((-0.028, -0.336), (-0.036, -0.342), (-0.165, -0.350), (-0.175, -0.398), (-0.040, -0.408))], 'noirmat', dens=0.45, lum=0.7); M.nappe([rang(lev(*q)) for q in ((-0.040, -0.408), (-0.020, -0.4035), (-0.010, -0.4080), (-0.008, -0.4200), (-0.018, -0.480), (-0.060, -0.540), (-0.160, -0.590))], 'bas', dens=0.6, lum=0.8); H.fixe('bas_planche', M, vers=(0, -0.32, 0))
    # filets chromés du bandeau
    M = Maille()
    for dz, y, r in ((-0.0205, -0.2310, 0.0022), (-0.0190, -0.3305, 0.0022)): M.tube([lev(dz, y)(u) for u in U], r, r, 6, 'chrome', Y, False, dens=0.5, lum=0.6)
    P.fixe('filets', M)
    # surpiqûre de la casquette, fente de dégivrage, haut-parleurs d’aigus
    points(P, lambda c, t: np.array((0, 0.75, 0.66)), [np.array(lev(-0.0085, -0.1938)(u)) for u in np.linspace(-0.98, 0.98, 40)], (206, 196, 172), pas=0.0085, l=0.0056, e=0.0012)
    N_ = [np.array(dessus(0.10)(u)) for u in U[3:13]]; L = [N_[0]] + [a + (b - a) * t for a, b in zip(N_[:-1], N_[1:]) for t in (0.5, 1.0)]
    for a, c in zip(L[:-1], L[1:]): d = nn(c - a); k = repere((a + c) / 2 + (0, 0.0012, 0), d, nn(np.cross(d, (0, -1, 0.1)))); k = k if k[1, 2] > 0 else k @ R(X, 180); w = float(np.linalg.norm(c - a)) * 0.47; P.trait(k, [(-w, 0), (w, 0)], 0.017, (20, 21, 22), 0.0006, 0); [P.trait(k, [(x, -0.007), (x, 0.007)], 0.0014, (70, 71, 72), 0.0010, 0) for x in np.linspace(-w * 0.9, w * 0.9, 7)]


# le gros compteur rond sous sa visière
MC = T(xo, -0.262, -0.610) @ R(X, -17)


def compteur():
    m = MC; n = 40; t = np.arange(n) / n * 2 * np.pi; c, s_ = np.cos(t), np.sin(t); av = lambda k: 0.016 + k * np.clip(s_ + 0.25, 0, None) ** 1.4; f = lambda r, z: np.column_stack([r * c, r * s_, np.broadcast_to(z, n)])
    M = Maille(); M.anneaux([f(0.100, -0.10), f(0.0985, av(0.018)), f(0.0965, av(0.030)), f(0.0925, av(0.0335)), f(0.0880, av(0.0310)), f(0.0855, av(0.024)), f(0.0830, 0.010)], 'haut', 'b' * 6, dens=1.0, lum=1.1, use=[0, 0.1, 0.4, 0.3, 0.1, 0]); H._dehors(M, lambda p: np.array((p[0], p[1], 0)) / max(math.hypot(p[0], p[1]), 1e-6) * 0.0915); P.fixe('visiere', M, m)
    M = Maille(); M.tour([(0.0850, 0.004), (0.0850, 0.0105), (0.0820, 0.0125), (0.0785, 0.0105), (0.0760, 0.0010)], n, 'chrome', tete=False, use=[0, 0.2, 0.2, 0], dens=0.8); P.fixe('lunette', M, m)
    M = Maille(); M.tour([(0.0765, 0.0012), (0.0500, 0.0012), (0.0488, 0.0042), (0.0470, 0.0042), (0.0460, 0.0030)], n, 'cadran', tete=True, dens=0.7, mats=['cadran', 'satin', 'satin', 'noir']); P.fixe('fond_cadran', M, m)
    a = lambda v: rad(225 - 270 * v / 180)
    for v in range(0, 181, 5): g = v % 20 == 0; q = a(v); r0 = 0.0660 if g else 0.0690 if v % 10 == 0 else 0.0706; P.trait(m, [(math.cos(q) * r0, math.sin(q) * r0), (math.cos(q) * 0.0735, math.sin(q) * 0.0735)], 0.0014 if g else 0.0007, (246, 243, 234) if v < 130 else (255, 150, 90), 0.0017, 1.0)
    for v in range(0, 181, 20): q = a(v); P.texte(m, str(v), math.cos(q) * 0.0585, math.sin(q) * 0.0585, 0.0056, (246, 243, 234), z=0.0017, lum=1.0)
    P.texte(m, 'km/h', 0, -0.0585, 0.0034, (190, 190, 184), z=0.0017, lum=0.9)
    p = P.piece('compteur', 'rot', m, Z, (0, 0, 0), 225 - 90, -45 - 90, 'compteur', None, pos=0); M = Maille(); M.anneaux([[(-0.0016, 0.0455, 0.0052), (0.0016, 0.0455, 0.0052), (0.0006, 0.0700, 0.0046), (-0.0006, 0.0700, 0.0046)], [(-0.0010, 0.0462, 0.0064), (0.0010, 0.0462, 0.0064), (0.0004, 0.0695, 0.0052), (-0.0004, 0.0695, 0.0052)]], 'aiguille', 'p', tete=True, dens=0.8); lampe(M, 1); P.moule('aiguille', M); P.pose('aiguille', m, p)
    P.ecran('combine', m, 0.0750, 0.0469, z=0.0034)


def centre():
    """écran de sept pouces, molettes de climatisation, touches, levier au tableau"""
    m = T(0.030, -0.217, -0.602) @ R(Y, -7) @ R(X, -12); M = Maille(); M.plaque(contour(0.182, 0.118, 0.012, 4), 0.0095, 'piano', 0.0012, z0=-0.004, dens=0.7, use=0.1); f = lambda k, z: [(x, y, z) for x, y in contour(0.182 + k, 0.118 + k, 0.012 + k / 2, 4)]; M.anneaux([f(-0.016, -0.055), f(0.0024, -0.012), f(0.0040, -0.004), f(0.0036, 0.0022), f(0.0, 0.0022)], 'noir', 'bbbp', fond=False, dens=0.6, use=[0, 0.2, 0.3, 0.1]); P.fixe('dalle', M, m); P.ecran('central', m, 0.155, 0.093, z=0.0062)
    for i, t in enumerate(('§maison', '§note', '§tel', '§voix')): P.texte(m, t, -0.0840, 0.030 - i * 0.020, 0.0062, (214, 216, 218), z=0.0060, lum=0.8)
    H.molette(m, 0.0838, -0.036, 0.0052, 0.007, 'noir', nom='mol_son'); P.texte(m, '§marche', 0.0838, 0.034, 0.0058, (214, 216, 218), z=0.0060, lum=0.8)
    # bandeau : trois molettes, deux touches
    q = T(0.030, -0.3075, zb(0) - 0.0045) @ R(X, -12)
    for i, (x, a, tx) in enumerate(((-0.066, -40, ((-150, '§froid'), (150, '§visage'))), (0.0, 30, ()), (0.066, 90, ((-150, '§vent'), (150, '§degivre'))))):
        H.molette(q, x, 0, 0.0190, 0.0185, index=a, nom='mol_clim')
        for g, t in tx: w = rad(90 - g); P.texte(q, t, math.cos(w) * 0.0275, math.sin(w) * 0.0265, 0.0058, (70, 66, 58), z=0.0010, lum=0.9)
        for g in range(-135, 136, 27): w = rad(90 - g); c = (70, 66, 58) if i != 1 else tuple(int(v) for v in np.array((60, 120, 190)) + (np.array((200, 70, 40)) - (60, 120, 190)) * (g + 135) / 270); P.trait(q, [(math.cos(w) * 0.0218, math.sin(w) * 0.0218), (math.cos(w) * 0.0236, math.sin(w) * 0.0236)], 0.0014, c, 0.0010, 0.9)
    # détresse et verrouillage entre l’écran et les molettes
    d = T(0.030, -0.2795, zb(0) - 0.003) @ R(X, -4)
    for x, t, c in ((-0.0105, '§detresse', (235, 70, 50)), (0.0105, '§serrure', (232, 234, 236))): H.bouton(d, x, 0, 0.018, 0.0105, t, coul=c, taille=0.0066, e=0.0026)
    # console du levier
    M = Maille(); M.boite((0, 0, 0), (0.168, 0.20, 0.18), 'bas', 0.012, '-z', rayon=0.036, n=5, dens=0.6, lum=0.9); P.fixe('console', M, T(0.0, -0.498, -0.700) @ R(X, -38))
    H.levier((0.0, -0.442, -0.632), h=0.092, incl=40, rapports=5)


def details():
    for x, y in ((-0.598, -0.283), (0.205, -0.283), (0.598, -0.283)): H.aerateur_rond(T(x, y, zb(x) + 0.0015) @ R(Y, -np.sign(x) * (12 if abs(x) > 0.5 else 3)) @ R(X, -2), 0.0335)
    q = T(0.400, -0.281, zb(0.40) - 0.0015) @ R(Y, -6) @ R(X, -1); P.texte(q, 'Pitchoun', 0, 0, 0.0125, (150, 112, 28), z=0.0050, lum=0.0, gras=700)
    # boîte à gants : jeu, serrure
    y0, y1 = -0.424, -0.520; x0, x1 = 0.175, 0.560; z = lambda x, y: zb(x) + np.interp(-y, [0.408, 0.420, 0.480, 0.540], [-0.010, -0.008, -0.018, -0.060])
    for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
        for t in range(4): u, v = [np.array(a) + (np.array(b) - a) * (t + e) / 4 for e in (0, 1)]; A, B = np.array((*u, z(*u))), np.array((*v, z(*v))); k = repere((A + B) / 2, B - A, np.cross((0, 0.1, 1), B - A)); w = np.linalg.norm(B - A) / 2; P.trait(k, [(-w, 0), (w, 0)], 0.0026, (14, 14, 15), 0.0006, 0)
    H.bouton(T((x0 + x1) / 2, -0.437, z(0.37, -0.437)) @ R(X, 4), 0, 0, 0.070, 0.016, mat='noir', e=0.004)
    q = T(0.330, -0.4005, -0.735) @ R(Y, -12) @ R(X, -90); H.plan_cote(q, 0.105, 0.150)


def portes():
    H.flanc(-0.735, 0.380, 'porte', [(0.002, 0.003, 'joint'), (-0.004, 0.013, 'haut'), (-0.006, 0.036, 'haut'), (0.004, 0.050, 'haut'), (0.026, 0.056, 'haut'), (0.060, 0.056, 'garni'), (0.066, 0.050, 'garni'), (0.110, 0.052, 'garni'), (0.185, 0.054, 'bas'), (0.192, 0.062, 'bas'), (0.250, 0.062, 'bas'), (0.400, 0.056, 'bas'), (0.520, 0.048, 'bas'), (0.640, 0.040, 'bas'), (0.810, 0.036, 'bas')], n=9)
    H.symetrique(lambda c, g: H.fixe('joue' + g, (lambda M: (M.nappe([[(c * x, y, z) for z, x in ((-1.0, 0.60), (-0.86, 0.655), (-0.70, 0.664))] for y in (-0.275, -0.45, -0.75, -1.0)], 'bas', dens=0.4, lum=0.5), M)[1])(Maille()), vers=(0, -0.5, -0.7)))
    H.flanc(0.380, 1.42, 'arriere', [(0.002, 0.003, 'joint'), (-0.004, 0.013, 'haut'), (0.0, 0.050, 'haut'), (0.060, 0.056, 'bas'), (0.40, 0.052, 'bas'), (0.65, 0.040, 'bas'), (0.81, 0.036, 'bas')], n=6, dens=0.35, lum=0.5)
    def un(c, g):
        w = lambda z, h, r: H.mur(c, z, h, r)
        M = Maille(); M.tube(lisse([w(-0.52, 0.262, 0.060), w(-0.49, 0.246, 0.092), w(-0.40, 0.238, 0.108), w(-0.15, 0.236, 0.112), w(0.08, 0.240, 0.110), w(0.16, 0.250, 0.090), w(0.18, 0.262, 0.060)], 13), 0.026, 0.020, 10, 'haut', X, dens=0.7, lum=0.8); P.fixe('accoudoir' + g, M)
        m = repere(w(-0.455, 0.128, 0.0535), (0, 0, c), Y); M = Maille(); M.cadre(contour(0.118, 0.052, 0.020, 4), contour(0.104, 0.038, 0.014, 4), 0.004, 0.014, 'noir', 0.0012, dens=0.8); M.plaque(contour(0.104, 0.038, 0.014, 4), 0.001, 'noirmat', 0.0003, z0=-0.0105, flanc=False, dens=0.4); M.tube([(-0.044 * c, 0, -0.004), (-0.030 * c, 0, 0.004), (0.020 * c, 0, 0.0075), (0.046 * c, 0, 0.006)], [0.0060, 0.0085, 0.0085, 0.0055], [0.0040, 0.0036, 0.0032, 0.0025], 10, 'chrome', Y, dens=0.8); P.fixe('poignee' + g, M, m)
        m = repere(w(-0.560, 0.430, 0.0555), (0, 0, c), Y); M = Maille(); M.tour([(0.080, 0), (0.078, 0.006), (0.070, 0.0075), (0.064, 0.0045)], 26, 'bas', tete='noir', dens=0.8, use=[0.2, 0.3, 0.1]); P.fixe('hp' + g, M, m, peinture=(lambda d: d.trous(-0.062, -0.062, 0.062, 0.062, 0.0056, 0.0017, (0, 0, 0.060))) if c < 0 else None)
        H.ceinture(c, 0.405, 0.115, None, g)
    H.symetrique(un)
    m = repere(H.mur(-1, -0.385, 0.2165, 0.098), (0, 0, -1), (1, 0, 0)); m = m if m[1, 2] > 0 else repere(H.mur(-1, -0.385, 0.2165, 0.098), (0, 0, 1), (1, 0, 0)); M = Maille(); M.boite((0, 0, 0), (0.130, 0.040, 0.010), 'piano', 0.002, rayon=0.010, n=3, dens=0.8); P.fixe('leve_vitres', M, m)
    for x in (-0.040, -0.012, 0.016): H.bouton(m @ T(0, 0, 0.005), x, 0, 0.020, 0.024, mat='noir', e=0.004)


def cabine():
    H.cadre_pare(); H.ciel(z1=1.44); H.pied('pied_milieu', 0.350, 0.455, lh=(-0.015, -0.02)); H.pied('pied_arriere', 1.13, 1.42, lh=(-0.06, 0.0), n=4)
    lun = next(b for b in H.C.boucles if b[:, 2].min() > 1.2 and abs(b[:, 0].mean()) < 0.05); H.fond(lun, 1.415, -0.56, ez=-0.03)
    yb = H.sol; M = Maille(); M.nappe([[(x, yb + (0.05 if abs(x) < 0.12 else 0), z) for x in (-0.72, -0.40, -0.14, -0.10, 0, 0.10, 0.14, 0.40, 0.72)] for z in (-0.80, -0.3, 0.3, 0.9, 1.42)], 'moquette', dens=0.35, lum=0.5); H.fixe('plancher', M, vers=(0, 0, 0))
    M = Maille(); M.nappe([[(x, y, z) for x in (-0.70, -0.35, 0, 0.35, 0.70)] for y, z in ((yb, -0.78), (-0.80, -0.93), (-0.62, -0.96), (-0.50, -0.80))], 'moquette', dens=0.3, lum=0.5); H.fixe('tablier', M, vers=(0, -0.5, 0))
    H.pedales(-0.755, -0.790)
    H.siege('siege', (xo, -0.660, 0.045)); P.fixe('siege', None, T(-xo, -0.660, 0.045))
    M = Maille(); [M.ajoute(boudin(Maille(), 0.60, 0.46, 0.13, 'siege', 0.04, 0.014, 0.010, 2, 0.35, 0.4), repere((c * 0.31, -0.70, 0.88), X, (0, 0.12, -1))) for c in (-1, 1)]; [M.ajoute(boudin(Maille(), 0.60, 0.60, 0.11, 'siege', 0.05, 0.018, 0.008, 2, 0.35, 0.4), repere((c * 0.31, -0.35, 1.20), (-1, 0, 0), (0, 0.96, 0.27))) for c in (-1, 1)]; [M.ajoute(boudin(Maille(), 0.22, 0.12, 0.07, 'siege2', 0.04, 0.010, 0, 2, 0.35, 0.4), repere((c * 0.31, -0.02, 1.27), (-1, 0, 0), (0, 0.98, 0.2))) for c in (-1, 1)]; M.boite((0, -0.86, 0.92), (1.22, 0.24, 0.42), 'noir', 0.01, '-z', dens=0.2, lum=0.3); P.fixe('banquette', M)
    M = Maille(); M.nappe([[(x, y, z) for x in (-0.66, -0.3, 0.3, 0.66)] for y, z in ((-0.10, 1.26), (-0.125, 1.27), (-0.13, 1.42))], 'noir', dens=0.3, lum=0.4); H.fixe('tablette', M, vers=(0, 0.3, 0))
    H.frein_main((0.02, -0.72, 0.02)); M = Maille(); M.boite((0, -0.80, 0.02), (0.15, 0.17, 0.60), 'bas', 0.012, dens=0.35, lum=0.5); P.fixe('tunnel', M)
    H.retroviseur((-0.012, 0.094, -0.402), l=0.178, h=0.051, r=0.021, pied_=(-0.006, 0.195, -0.300), tige=0.8)
    for c in (-1, 1): H.pare_soleil((c * 0.335, 0.165, -0.215), incl=2)
    H.plafonnier((0.0, float(H.C.toit(0, -0.10)[0]) - 0.031, -0.10))


def volant():
    m = H.volant((xo, -0.302, -0.455), 24, r=0.181)
    for g, d in ((180, -1), (0, 1)): H.branche(g, 0.062, 0.030, 1, 1, 'noir', r0=0.030)
    H.branche(270, 0.060, 0.034, 1, 1, 'noir', r0=0.030)
    pv, zc = H.pv, H.zc
    H.coussin(0.142, 0.118, 0.030, 'cuir', r=0.050, bombe=0.010, d=0.034)
    M = Maille(); M.plaque(contour(0.054, 0.030, 0.012, 4), 0.0055, 'piano', 0.0010, dens=0.8, use=0.2); P.moule('touches', M)
    for c, ic in ((-1, ('§son', '−', '+')), (1, ('§tel', '§voix', '§note'))):
        q = m @ T(c * 0.1040, 0.0, zc + 0.0165) @ R(Y, -c * 9); P.pose('touches', q, pv)
        for i, t in enumerate(ic): P.texte(q, t, (i - 1) * 0.0165, 0, 0.0056 if t[0] == '§' else 0.0070, (232, 234, 236), z=0.0060, lum=0.9, piece=pv)
    H.colonne()


planche(); compteur(); centre(); details(); portes(); cabine(); volant()
q = lambda *p: np.array(p, float)
e, b = np.array(K['entete']), np.array(K['base'])
H.vitres([('F', 'F', [b[4] * (-1, 1, 1), b[4], e[3], e[3] * (-1, 1, 1)])])
for c, g in ((-1, 'G'), (1, 'D')):
    f = lambda z, h: (c * float(H.xc(z) if not h else H.xh(z)), float(H.yc(z) if not h else H.yh(z)), z)
    H.vitres([(g + '1', g, [f(-0.76, 0), f(0.36, 0), f(0.34, 1), f(-0.20, 1)]), (g + '2', g, [f(0.44, 0), f(1.17, 0), f(1.10, 1), f(0.42, 1)])])
H.vitres([('A', 'D', [(-0.55, -0.14, 1.47), (0.55, -0.14, 1.47), (0.48, 0.13, 1.40), (-0.48, 0.13, 1.40)])])
P.facteur = {'fond': 0.6, 'banquette': 0.6, 'arriere*': 0.7, 'siege': 0.7, 'plancher': 0.6, 'tablier': 0.6}
VUES = {'pilote': ((xo, 0, 0), 0, K['tangage'], 62), 'large': ((0.0, 0.02, 0.35), 0, -12, 80), 'bas': ((xo, 0, 0), 14, -38, 62), 'gauche': ((xo, 0, 0), -65, -14, 62), 'droite': ((xo, 0, 0), 60, -14, 62), 'compteur': ((xo, -0.10, -0.30), 0, -24, 40), 'centre': ((-0.10, -0.12, -0.20), 12, -18, 50), 'arriere': ((0, 0.02, -0.35), 180, -10, 72), 'plafond': ((xo, 0, 0.1), 15, 32, 62)}
if __name__ == '__main__':
    H.lancer(VUES, {'boite': [0.62, 0.22, 0.98, -0.95, 1.35], 'verre': H.verre_pare() if sys.argv[1:2] == ['paquet'] else None, 'toiles': {'vive': {'l': 320, 'h': 200, 'zones': {'combine': [0, 0, 320, 200]}}, 'lente': {'l': 480, 'h': 288, 'zones': {'central': [0, 0, 480, 288]}}}})
