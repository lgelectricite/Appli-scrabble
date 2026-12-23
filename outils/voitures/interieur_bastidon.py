"""
Corniche — habitacle du Bastidon, fourgonnette de livraison : plastiques grainés gris usés aux angles, deux cadrans ronds et un petit afficheur ambre,
autoradio à écran, levier au tableau, gobelet, bordereaux du jour sous leur pince, cloison et colis à l’arrière.
Voir habitacle.py pour les étapes. Courbes relevées sur data/corniche/voitures/bastidon.bin (coque.py).
"""
from habitacle import *

OEIL = (-0.42, 1.47, -0.36)
K = dict(qpos=12000, ref=(1.45, -0.36), limite=0.86, ep_montant=0.024, min_montant=0.030, sol=0.38, tangage=-5.4, lunette_z=2.7, commodo=0.165, portee=0.60,
    miroir={'lunette': [0, -0.02, 0.60, 0.20, 2.68, 0.03], 'cotes': [0.70, -0.05, -0.20, 0.45, 0.20], 'tetes': [[0.42, -0.02, 0.36, 0.13, 0.082, 0.05, 0.5], [-0.42, -0.02, 0.36, 0.13, 0.082, 0.05, 0.5], [0.0, -0.05, 2.70, 0.040, 0.30, 0.01, 0.3], [0.30, -0.30, 1.6, 0.20, 0.16, 0.01, 1.0]]},
    base=[(0, -0.292, -1.002), (0.2, -0.292, -0.989), (0.3, -0.292, -0.974), (0.4, -0.292, -0.950), (0.5, -0.292, -0.921), (0.6, -0.292, -0.882), (0.65, -0.287, -0.854), (0.70, -0.277, -0.815)],
    entete=[(0, 0.253, -0.346), (0.2, 0.249, -0.336), (0.4, 0.248, -0.315), (0.5, 0.241, -0.303), (0.55, 0.228, -0.308), (0.60, 0.208, -0.321), (0.65, 0.183, -0.336)],
    ceinture=[(-1.0, 0.10, -0.292), (-0.95, 0.40, -0.292), (-0.882, 0.60, -0.292), (-0.815, 0.70, -0.285), (-0.70, 0.766, -0.288), (-0.60, 0.778, -0.287), (-0.5, 0.788, -0.287), (-0.3, 0.804, -0.288), (0.0, 0.816, -0.287), (0.3, 0.823, -0.284), (0.5, 0.826, -0.284)],
    haut=[(-0.34, 0.700, 0.120), (-0.27, 0.716, 0.150), (-0.2, 0.718, 0.166), (-0.1, 0.716, 0.198), (0.0, 0.722, 0.206), (0.2, 0.734, 0.207), (0.35, 0.742, 0.198), (0.5, 0.75, 0.19)],
    montant=[(-0.275, -0.752, -0.722), (-0.22, -0.708, -0.680), (-0.14, -0.642, -0.602), (-0.06, -0.572, -0.512), (0.02, -0.498, -0.430), (0.06, -0.458, -0.390), (0.10, -0.420, -0.345), (0.14, -0.375, -0.285), (0.18, -0.335, -0.225)])
H = Habitacle('bastidon', OEIL, K); P = H.P; xo = H.xo; VT = (64, 150, 108)
matiere('haut', (68, 71, 73), 'Plastic012A', 0.15, 0.30, (0.78, 0.12), 0.00018, usure=((112, 114, 114), 0.35), sale=0.55, alea=0.03)
matiere('bas', (94, 97, 98), 'Plastic012A', 0.15, 0.30, (0.70, 0.15), 0.00018, usure=((142, 143, 142), 0.45), sale=0.65, alea=0.03)
matiere('garni', (112, 114, 112), 'Fabric030', 0.10, 0.60, (0.95, 0.10), 0.0004, usure=((132, 133, 131), 0.3), sale=0.55, alea=0.03)
matiere('siege', (72, 76, 78), 'Fabric030', 0.10, 0.90, (0.95, 0.10), 0.0006, usure=((112, 113, 112), 0.45), sale=0.55, alea=0.04)
matiere('siege2', (44, 47, 50), 'Fabric066', 0.095, 0.9, (0.94, 0.10), 0.0005, usure=((92, 93, 93), 0.4), sale=0.45)
matiere('passepoil', (40, 104, 74), 'Leather026', 0.1, 0.1, (0.6, 0.1), 0.00005)
matiere('tole', (150, 152, 150), 'Plastic013A', 0.12, 0.10, (0.46, 0.14), 0.00003, usure=((172, 172, 168), 0.3), sale=0.55, alea=0.02)
matiere('carton', (166, 124, 80), 'Fabric034', 0.30, 0.30, (0.92, 0.05), 0.00010, usure=((184, 146, 102), 0.5), sale=0.40, alea=0.05)


def zb(x): return -0.655 - 0.050 * (np.abs(x) / 0.72) ** 2.6
def pente(x): return math.degrees(math.atan(0.050 * 2.6 / 0.72 * (abs(x) / 0.72) ** 1.6)) * np.sign(x)
XL = float(H.xc(zb(0.70))) - 0.022


def planche():
    U = np.array([-1, -0.97, -0.88, -0.75, -0.60, -0.45, -0.30, -0.15, 0, 0.15, 0.30, 0.45, 0.60, 0.75, 0.88, 0.97, 1.0]); b = H.base; o = np.argsort(b[:, 0]); bx, by, bz = b[o].T; rang = lambda f: [f(u) for u in U]
    def dessus(t):
        def f(u): xa = u * 0.700; za, ya = np.interp(xa, bx, bz) + 0.004, np.interp(xa, bx, by) - 0.008; xl = u * XL; zl = zb(xl) - 0.050; return (xa + (xl - xa) * t, ya + (-0.3080 - ya) * t + 0.003 * math.sin(math.pi * t), za + (zl - za) * t)
        return f
    lev = lambda dz, y: (lambda u: (u * XL, y, zb(u * XL) + dz))
    M = Maille(); M.nappe([rang(dessus(t)) for t in (0, 0.3, 0.6, 0.85, 1.0)] + [rang(lev(*q)) for q in ((-0.034, -0.3015), (-0.016, -0.3010), (0.000, -0.3060), (0.008, -0.3170), (0.006, -0.3300), (-0.006, -0.3370))], 'haut', dens=0.85, lum=1.1); H.fixe('planche', M, vers=(0, 0, 0))
    # façade : bandeau supérieur, vide-poche côté passager, bas
    x1 = 0.215; F = [(-0.006, -0.3370), (-0.012, -0.3420), (-0.006, -0.3480), (-0.004, -0.3600), (-0.004, -0.4600), (-0.008, -0.4700)]
    UG = np.array([-XL, -0.72, -0.62, -0.50, -0.36, -0.22, -0.08, 0.06, x1]); UD = np.array([x1, 0.30, 0.42, 0.54, 0.66, XL]); lig = lambda X_, dz, y: [(x, y, float(zb(x)) + dz) for x in X_]
    M = Maille(); M.nappe([lig(UG, *q) for q in F], 'bas', dens=0.75, lum=1.0); H.fixe('facade', M, vers=(0, -0.3, 0))
    M = Maille(); M.nappe([lig(UD, *q) for q in ((-0.006, -0.3370), (-0.016, -0.3420), (-0.190, -0.3480), (-0.200, -0.4120), (-0.030, -0.4200))], 'noirmat', dens=0.45, lum=0.8); M.nappe([lig(UD, *q) for q in ((-0.030, -0.4200), (-0.006, -0.4120), (0.006, -0.4120), (0.010, -0.4190), (0.002, -0.4320), (-0.008, -0.4700))], 'bas', dens=0.75, lum=1.0); H.fixe('videpoche', M, vers=(0.4, -0.37, 0))
    M = Maille(); M.nappe([[(x1, y, float(zb(x1)) + dz) for dz in (-0.195, -0.10, -0.012)] for y in (-0.342, -0.38, -0.420)], 'noirmat', dens=0.4, lum=0.6); H.fixe('joue_vp', M, vers=(0.5, -0.38, -0.7))
    M = Maille(); M.nappe([rang(lev(*q)) for q in ((-0.008, -0.4700), (-0.014, -0.4760), (-0.010, -0.4820), (-0.016, -0.5400), (-0.060, -0.6100), (-0.170, -0.6500))], 'bas', dens=0.55, lum=0.7); H.fixe('bas_planche', M, vers=(0, -0.42, 0))
    N_ = [np.array(dessus(0.07)(u)) for u in U[2:15]]; L = [N_[0]] + [a + (b - a) * t for a, b in zip(N_[:-1], N_[1:]) for t in (0.5, 1.0)]
    for a, c in zip(L[:-1], L[1:]): d = nn(c - a); k = repere((a + c) / 2 + (0, 0.0014, 0), d, nn(np.cross(d, (0, -1, 0.1)))); k = k if k[1, 2] > 0 else k @ R(X, 180); w = float(np.linalg.norm(c - a)) * 0.47; P.trait(k, [(-w, 0), (w, 0)], 0.020, (20, 21, 22), 0.0006, 0); [P.trait(k, [(x, -0.008), (x, 0.008)], 0.0016, (74, 76, 78), 0.0010, 0) for x in np.linspace(-w * 0.9, w * 0.9, 6)]
    # nervures antidérapantes du plateau
    for i in range(7): z = -0.905 + i * 0.022; P.trait(T(0.30, -0.3035 - 0.0012 * i, z) @ R(X, -90), [(-0.20, 0), (0.20, 0)], 0.0050, (44, 46, 48), 0.0008, 0)


MC = T(xo, -0.3540, -0.655) @ R(X, -20)


def bloc():
    """combiné : deux cadrans gravés, afficheur ambre au milieu, visière"""
    m = MC; f = lambda l, h, z, r, dy=0.0: [(x, y + dy, z) for x, y in contour(l, h, r, 6)]
    M = Maille(); av = lambda P_, k: [(x, y, z + k * max(0.0, (y + 0.02) / 0.06)) for x, y, z in P_]
    M.anneaux([f(0.300, 0.124, -0.09, 0.046), av(f(0.298, 0.122, 0.010, 0.046), 0.030), av(f(0.292, 0.117, 0.018, 0.043), 0.036), av(f(0.284, 0.110, 0.018, 0.040), 0.036), av(f(0.276, 0.103, 0.012, 0.037), 0.028), f(0.270, 0.097, 0.002, 0.034)], 'haut', 'b' * 5, dens=1.0, lum=1.1, use=[0, 0.1, 0.5, 0.4, 0.1]); P.fixe('visiere', M, m)
    M = Maille(); M.plaque(contour(0.272, 0.099, 0.035, 6), 0.0020, 'noirmat', 0.0004, z0=-0.002, flanc=False, dens=0.6); P.fixe('fond_combine', M, m)
    BL, GR = (240, 242, 238), (170, 174, 172)
    def cadran(nom, x, r, v0, v1, pas, gr, texte, unite, cle, rouge=None, a0=222, a1=-42, div=1.0, petit=5):
        q = m @ T(x, 0.0, 0.0); M = Maille(); M.tour([(r + 0.0030, 0.0010), (r + 0.0030, 0.0052), (r + 0.0012, 0.0062), (r - 0.0006, 0.0050), (r - 0.0010, 0.0026)], 36, 'satin', tete='cadran', dens=0.8, use=[0, 0.2, 0.2, 0]); P.fixe('cadran_' + nom, M, q); a = lambda v: rad(a0 + (a1 - a0) * (v - v0) / (v1 - v0)); n = int(round((v1 - v0) / pas))
        for i in range(n + 1): v = v0 + i * pas; g = i % gr == 0; w = a(v); r0 = r * (0.83 if g else 0.885); c = (232, 70, 40) if rouge and v >= rouge else BL; P.trait(q, [(math.cos(w) * r0, math.sin(w) * r0), (math.cos(w) * r * 0.945, math.sin(w) * r * 0.945)], 0.0013 if g else 0.0006, c, 0.0029, 1.0)
        for v, t in texte: w = a(v); P.texte(q, t, math.cos(w) * r * 0.68, math.sin(w) * r * 0.68, r * 0.135, BL, z=0.0029, lum=1.0)
        P.texte(q, unite, 0, -r * 0.46, r * 0.085, GR, z=0.0029, lum=0.9); p = P.piece(cle, 'rot', q, Z, (0, 0, 0), a0 - 90, a1 - 90, cle, None, pos=0)
        if 'aig' not in P.moules: M = Maille(); M.anneaux([[(-0.0014, -0.008, 0.0046), (0.0014, -0.008, 0.0046), (0.0005, 0.0335, 0.0044), (-0.0005, 0.0335, 0.0044)], [(-0.0009, -0.0075, 0.0056), (0.0009, -0.0075, 0.0056), (0.0003, 0.0330, 0.0050), (-0.0003, 0.0330, 0.0050)]], 'aiguille', 'p', tete=True, dens=0.8); lampe(M, 1); P.moule('aig', M); M = Maille(); M.tour([(0.0062, 0.003), (0.0060, 0.0075), (0.0048, 0.0086)], 16, 'noir', tete=True, dens=0.7); P.moule('moyeu_aig', M)
        P.pose('aig', q, p); P.pose('moyeu_aig', q)
    cadran('vitesse', -0.0840, 0.0415, 0, 180, 5, 4, [(v, str(v)) for v in range(0, 181, 40)], 'km/h', 'compteur'); cadran('tours', 0.0840, 0.0415, 0, 6000, 250, 4, [(v, str(v // 1000)) for v in range(0, 6001, 1000)], '× 1 000', 'compte-tours', rouge=4750)
    M = Maille(); M.cadre(contour(0.0760, 0.0440, 0.005, 3), contour(0.0690, 0.0370, 0.003, 3), 0.0050, 0.003, 'noir', 0.0010, dens=0.8); P.fixe('cadre_lcd', M, m @ T(0, -0.0080, 0)); P.ecran('combine', m @ T(0, -0.0080, 0), 0.0700, 0.0350, z=0.0020)
    for x, t, c, cle in ((-0.0230, '§gauche', (10, 170, 48), 'clignotant.g'), (0.0230, '§droite', (10, 170, 48), 'clignotant.d')):
        q = m @ T(x, 0.0275, 0.0010); p = P.piece('voyant.' + cle[-1], 'voyant', cle=cle, coul=[v / 255 for v in c]); M = Maille(); s_ = -1 if cle[-1] == 'g' else 1; f = [(0.0066, 0.0), (0.0, 0.0056), (0.0, 0.0024), (-0.0058, 0.0024), (-0.0058, -0.0024), (0.0, -0.0024), (0.0, -0.0056)]; M.plaque([(x_ * s_, y_) for x_, y_ in f][::s_], 0.0016, 'voyant', 0.0004, dens=0.9); lampe(M, 3); P.moule('fleche_' + cle[-1], M); P.pose('fleche_' + cle[-1], q, p)
    # platine de gauche : feux, hauteur des phares
    q = T(-0.655, -0.4260, float(zb(0.655)) - 0.0020) @ R(Y, pente(-0.655)) @ R(X, -1); H.bouton(q, 0.0, 0.018, 0.046, 0.026, '§feux', e=0.0040, taille=0.0100, r=0.004); H.bouton(q, 0.0, -0.014, 0.046, 0.026, '§brume', e=0.0040, taille=0.0100, r=0.004)


def centre():
    m = T(0.020, -0.3820, float(zb(0)) + 0.0010) @ R(Y, -4) @ R(X, -9); f = lambda k, z: [(x, y, z) for x, y in contour(0.196 + k, 0.112 + k, 0.007 + k / 2, 4)]; M = Maille(); M.plaque(contour(0.196, 0.112, 0.007, 4), 0.0080, 'noir', 0.0012, z0=-0.006, dens=0.8, use=0.3); M.anneaux([f(0.020, -0.012), f(0.018, -0.001), f(0.010, 0.0030), f(0.001, 0.0022)], 'bas', 'bbb', dens=0.8, use=[0.1, 0.5, 0.2]); P.fixe('autoradio', M, m); P.ecran('central', m, 0.1450, 0.0870, z=0.0046)
    for i, t in enumerate(('§maison', '§note', '§tel')): H.bouton(m @ T(0, 0, 0.0020), -0.0850, 0.030 - i * 0.030, 0.0180, 0.0240, t, e=0.0030, taille=0.0078)
    H.molette(m @ T(0, 0, 0.002), 0.0850, 0.026, 0.0095, 0.0120, index=0, nom='mol_son'); H.bouton(m @ T(0, 0, 0.0020), 0.0850, -0.022, 0.0180, 0.0300, '§detresse', coul=(240, 74, 50), e=0.0030, taille=0.0090)
    q = T(0.020, -0.5120, float(zb(0)) - 0.0110) @ R(X, -2)
    for i, (x, a, tx) in enumerate(((-0.070, -40, ((-140, '§froid'), (140, '§visage'))), (0.0, 30, ()), (0.070, 90, ((-140, '§vent'), (140, '§degivre'))))):
        H.molette(q, x, 0, 0.0215, 0.0200, index=a, nom='mol_clim')
        for g, t in tx: w = rad(90 - g); P.texte(q, t, math.cos(w) * 0.0310, math.sin(w) * 0.0300, 0.0066, (232, 234, 232), z=0.0012, lum=0.9)
        for g in range(-135, 136, 27): w = rad(90 - g); c = (232, 234, 232) if i != 1 else tuple(int(v) for v in np.array((70, 140, 220)) + (np.array((226, 80, 44)) - (70, 140, 220)) * (g + 135) / 270); P.trait(q, [(math.cos(w) * 0.0245, math.sin(w) * 0.0245), (math.cos(w) * 0.0266, math.sin(w) * 0.0266)], 0.0015, c, 0.0012, 0.9)
    M = Maille(); M.boite((0, 0, 0), (0.190, 0.22, 0.20), 'bas', 0.014, '-z', rayon=0.040, n=5, dens=0.6, lum=0.9); P.fixe('console', M, T(0.020, -0.655, -0.700) @ R(X, -36)); H.levier((0.020, -0.5900, -0.628), h=0.108, incl=38, rapports=5, mat='noir', soufflet='caoutchouc', anneau='noir')
    for i, (x, l) in enumerate(((-0.690, 0.058), (-0.172, 0.072), (0.176, 0.056))): H.aerateur('aer%d' % i, T(x, -0.3900 if i else -0.3700, float(zb(x)) - 0.0010) @ R(Y, pente(x)) @ R(X, -1), l, 0.060 if i else 0.036, lames=5 if i else 3, r=0.008, vert=3)
    # boîte à gants
    y0, y1 = -0.4950, -0.5900; x0, x1 = 0.235, 0.650; z = lambda x, y: float(zb(x)) + float(np.interp(-y, [0.482, 0.540, 0.610], [-0.010, -0.016, -0.060]))
    for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
        for t in range(4): u, v = [np.array(a) + (np.array(b) - a) * (t + e) / 4 for e in (0, 1)]; A, B = np.array((*u, z(*u))), np.array((*v, z(*v))); k = repere((A + B) / 2, B - A, np.cross((0, 0.1, 1), B - A)); w = np.linalg.norm(B - A) / 2; P.trait(k, [(-w, 0), (w, 0)], 0.0028, (22, 23, 24), 0.0008, 0)
    H.bouton(T((x0 + x1) / 2, -0.5100, z((x0 + x1) / 2, -0.510)) @ R(Y, pente(0.44)), 0, 0, 0.080, 0.018, e=0.005)
    P.texte(T(0.440, -0.4440, float(zb(0.44)) - 0.0005) @ R(Y, pente(0.44)) @ R(X, 14), 'Bastidon', 0, 0, 0.0145, (188, 192, 190), z=0.0012, lum=0.0, gras=700)


def bazar():
    """la tournée du jour : bordereaux sous leur pince, crayon, gobelet, colis"""
    m = T(0.330, -0.2990, -0.800) @ R(Y, -11) @ R(X, -90 + 3); M = Maille(); M.plaque(contour(0.232, 0.176, 0.008, 3), 0.0040, 'bois_pince', 0.0010, dens=0.7, use=0.5); P.fixe('planchette', M, m)
    M = Maille(); [M.boite((0.002 * i, -0.001 * i, 0.0046 + 0.0012 * i), (0.212 - 0.002 * i, 0.150, 0.0011), 'papier', 0.0003, '-z', dens=0.6) for i in range(2)]; P.fixe('bordereaux', M, m @ R(Z, 1.5)); q = m @ R(Z, 1.5) @ T(0, 0, 0.0066)
    P.trait(q, [(-0.100, 0.060), (0.100, 0.060)], 0.018, (40, 104, 74), 0.0, 0); P.texte(q, 'TOURNÉE DU JOUR', -0.030, 0.060, 0.0090, (250, 250, 246), z=0.0004, lum=0, gras=700); P.texte(q, 'n° 27', 0.080, 0.060, 0.0076, (250, 250, 246), z=0.0004, lum=0)
    for i, (t, fait) in enumerate((('Vieux port, quai haut : 3 colis', 1), ('Marché couvert : 2 cageots', 1), ('Hôtel du col : 1 carton', 0), ('Atelier du phare : 4 colis', 0))):
        y = 0.036 - i * 0.023; P.texte(q, t, 0.010, y, 0.0068, (48, 52, 60), z=0.0004, lum=0); P.trait(q, [(-0.100, y - 0.0115), (0.100, y - 0.0115)], 0.0008, (176, 180, 182), 0.0004, 0); c = [(-0.098, y - 0.004), (-0.090, y - 0.004), (-0.090, y + 0.004), (-0.098, y + 0.004), (-0.098, y - 0.004)]; P.trait(q, c, 0.0008, (48, 52, 60), 0.0004, 0)
        if fait: P.trait(q, [(-0.0970, y), (-0.0945, y - 0.003), (-0.0885, y + 0.006)], 0.0014, (30, 80, 180), 0.0006, 0)
    M = Maille(); M.boite((0, 0.082, 0.010), (0.086, 0.022, 0.010), 'chrome', 0.003, '-z', rayon=0.005, n=3, dens=0.9); M.tube([(-0.034, 0.090, 0.012), (-0.034, 0.098, 0.022), (0.034, 0.098, 0.022), (0.034, 0.090, 0.012)], 0.0018, 0.0018, 6, 'chrome', Z, False, dens=0.6); M.tube([(-0.092, -0.052, 0.0104), (0.030, -0.074, 0.0104)], 0.0036, 0.0036, 6, 'crayon', Z, dens=0.8); M.tube([(0.030, -0.074, 0.0104), (0.044, -0.0765, 0.0104)], [0.0034, 0.0006], [0.0034, 0.0006], 6, 'papier', Z, dens=0.6); P.fixe('pince', M, m)
    # gobelet dans son anneau, au bout de la planche
    c = np.array((-0.205, -0.3130, -0.722)); M = Maille(); M.tour([(0.0440, -0.006), (0.0440, 0.0040), (0.0405, 0.0058), (0.0385, 0.0040), (0.0375, -0.030)], 24, 'haut', tete='noirmat', dens=0.6, use=[0.1, 0.5, 0.3, 0]); P.fixe('porte_gobelet', M, T(*c) @ R(X, -90)); M = Maille(); M.tour([(0.0290, -0.026), (0.0330, 0.030), (0.0350, 0.058), (0.0360, 0.0605), (0.0360, 0.0660), (0.0335, 0.0690), (0.0310, 0.0690), (0.0300, 0.0655)], 24, 'kraft', tete='noir', dens=0.8, use=[0, 0, 0.1, 0.3, 0.3, 0.2, 0.1], mats=['kraft', 'kraft', 'noir', 'noir', 'noir', 'noir', 'noir']); P.fixe('gobelet', M, T(*c) @ R(X, -90))
    def colis(nom, c, l, h, p, ry, t=None):
        m = T(*c) @ R(Y, ry); M = Maille(); M.boite((0, 0, 0), (l, h, p), 'carton', 0.004, '-y', dens=0.55, lum=0.6); P.fixe(nom, M, m)
        for k, w in ((m @ T(0, h / 2, 0) @ R(X, -90), p), (m @ T(0, 0, p / 2), h)): P.trait(k, [(0, -w / 2 + 0.002), (0, w / 2 - 0.002)], 0.046, (196, 160, 104), 0.0010, 0)
        if t: k = m @ T(0, h / 2, 0) @ R(X, -90); P.trait(k, [(-0.055, 0.02), (0.055, 0.02)], 0.070, (244, 243, 236), 0.0016, 0); P.texte(k, t, 0, 0.036, 0.0110, (190, 50, 34), z=0.0022, lum=0, gras=700); P.texte(k, 'Ne pas retourner', 0, 0.018, 0.0060, (50, 52, 56), z=0.0022, lum=0); [P.trait(k, [(x, -0.008), (x, 0.004)], 0.0014 + 0.0010 * (i % 3 == 0), (30, 30, 32), 0.0022, 0) for i, x in enumerate(np.linspace(-0.040, 0.040, 19))]
    colis('colis_siege', (0.430, -0.530, -0.060), 0.34, 0.200, 0.27, -8, 'FRAGILE')
    for i, (x, y, z, l, h, p, a) in enumerate(((0.44, -0.86, 1.30, 0.52, 0.42, 0.50, 4), (0.42, -0.51, 1.32, 0.40, 0.26, 0.40, -7), (-0.48, -0.90, 1.55, 0.46, 0.34, 0.60, -3), (0.46, -0.80, 2.00, 0.48, 0.54, 0.44, 2))): colis('colis%d' % i, (x, y, z), l, h, p, a)


def portes():
    H.flanc(-0.730, 0.400, 'porte', [(0.002, 0.003, 'joint'), (-0.004, 0.013, 'haut'), (-0.006, 0.036, 'haut'), (0.004, 0.052, 'haut'), (0.030, 0.058, 'haut'), (0.066, 0.058, 'garni'), (0.072, 0.052, 'garni'), (0.170, 0.054, 'garni'), (0.178, 0.064, 'bas'), (0.186, 0.066, 'bas'), (0.270, 0.066, 'bas'), (0.420, 0.056, 'bas'), (0.560, 0.048, 'bas'), (0.800, 0.040, 'bas')], n=9)
    H.symetrique(lambda c, g: H.fixe('joue' + g, (lambda M: (M.nappe([[(c * x, y, z) for z, x in ((-0.99, 0.58), (-0.84, 0.668), (-0.71, 0.708))] for y in (-0.340, -0.50, -0.80, -1.12)], 'bas', dens=0.4, lum=0.5), M)[1])(Maille()), vers=(0, -0.5, -0.7)))
    def un(c, g):
        w = lambda z, h, r: H.mur(c, z, h, r); M = Maille(); M.tube(lisse([w(-0.52, 0.262, 0.064), w(-0.49, 0.246, 0.096), w(-0.40, 0.238, 0.110), w(-0.15, 0.236, 0.114), w(0.08, 0.240, 0.112), w(0.16, 0.250, 0.092), w(0.18, 0.262, 0.062)], 13), 0.026, 0.020, 10, 'haut', X, dens=0.7, lum=0.8); P.fixe('accoudoir' + g, M)
        m = repere(w(-0.455, 0.122, 0.0550), (0, 0, c), Y); M = Maille(); M.cadre(contour(0.118, 0.052, 0.020, 4), contour(0.104, 0.038, 0.014, 4), 0.004, 0.014, 'noir', 0.0012, dens=0.8); M.plaque(contour(0.104, 0.038, 0.014, 4), 0.001, 'noirmat', 0.0003, z0=-0.0105, flanc=False, dens=0.4); M.tube([(-0.044 * c, 0, -0.004), (-0.030 * c, 0, 0.004), (0.020 * c, 0, 0.0075), (0.046 * c, 0, 0.006)], [0.0060, 0.0085, 0.0085, 0.0055], [0.0040, 0.0036, 0.0032, 0.0025], 10, 'noir', Y, dens=0.8); P.fixe('poignee' + g, M, m)
        M = Maille(); M.nappe([[w(z, h, r) for z in (-0.60, -0.40, -0.10, 0.10)] for h, r in ((0.680, 0.050), (0.560, 0.120), (0.548, 0.124), (0.544, 0.120), (0.552, 0.112), (0.660, 0.052))], 'bas', dens=0.4, lum=0.5); H._dehors(M, lambda p: np.array((c * 0.72, -0.87, p[2]))); P.fixe('bac' + g, M)
        m = repere(w(-0.560, 0.430, 0.0570), (0, 0, c), Y); M = Maille(); M.tour([(0.080, 0), (0.078, 0.006), (0.070, 0.0075), (0.064, 0.0045)], 26, 'bas', tete='noir', dens=0.8, use=[0.2, 0.3, 0.1]); P.fixe('hp' + g, M, m, peinture=(lambda d: d.trous(-0.062, -0.062, 0.062, 0.062, 0.0056, 0.0017, (0, 0, 0.060))) if c < 0 else None)
        H.ceinture(c, 0.375, 0.120, None, g)
    H.symetrique(un); v = H.mur(-1, -0.385, 0.2165, 0.100); m = repere(v, (0, 0, -1), (1, 0, 0)); m = m if m[1, 2] > 0 else repere(v, (0, 0, 1), (1, 0, 0)); M = Maille(); M.boite((0, 0, 0), (0.110, 0.040, 0.010), 'noir', 0.002, rayon=0.010, n=3, dens=0.8); P.fixe('leve_vitres', M, m)
    for x in (-0.028, 0.006): H.bouton(m @ T(0, 0, 0.005), x, 0, 0.022, 0.026, e=0.004)


def cabine():
    matiere('bois_pince', (120, 82, 50), 'Wood066', 0.25, 0.5, (0.62, 0.1), 0.00004, usure=((158, 120, 82), 0.5), sale=0.4); matiere('crayon', (226, 170, 40), 'Plastic013A', 0.1, 0.05, (0.35, 0.1), 0.00002)
    H.cadre_pare(); H.ciel(z1=0.425); H.pied('pied_milieu', 0.330, 0.425, lh=(-0.015, -0.02)); yb = H.sol
    M = Maille(); M.nappe([[(x, yb, z) for x in (-0.80, -0.40, 0, 0.40, 0.80)] for z in (-0.90, -0.4, 0.0, 0.43)], 'caoutchouc', dens=0.4, lum=0.5); H.fixe('plancher', M, vers=(0, 0, 0))
    M = Maille(); M.nappe([[(x, y, z) for x in (-0.76, -0.35, 0, 0.35, 0.76)] for y, z in ((yb, -0.84), (-0.86, -0.98), (-0.62, -0.98))], 'caoutchouc', dens=0.3, lum=0.5); H.fixe('tablier', M, vers=(0, -0.5, 0)); H.pedales(-0.830, -0.820)
    H.siege('siege', (xo, -0.665, 0.040)); P.fixe('siege', None, T(-xo, -0.665, 0.040))
    # cloison de tôle : panneau nervuré, ouverture grillagée ; caisse et portes arrière au-delà
    zc = 0.430; ox, oy0, oy1 = 0.46, -0.130, 0.250; xs = (-0.84, -0.65, -ox, -0.2, 0.2, ox, 0.65, 0.84); M = Maille(); q = lambda x0, x1, y0, y1, nx=2, ny=2: M.nappe([[(x, y, zc) for x in np.linspace(x0, x1, nx)] for y in np.linspace(y0, y1, ny)], 'tole', dens=0.4, lum=0.6)
    q(-0.86, 0.86, yb, oy0, 5, 4); q(-0.86, -ox, oy0, oy1); q(ox, 0.86, oy0, oy1); q(-0.86, 0.86, oy1, 0.36, 5, 2); H._dehors(M, lambda p: np.array((p[0], p[1], 5.0))); P.fixe('cloison', M)
    M = Maille(); [M.tube([a, b], 0.011, 0.011, 6, 'joint', Z, False, dens=0.4, lum=0.5) for a, b in (((-ox, oy0, zc), (ox, oy0, zc)), ((ox, oy0, zc), (ox, oy1, zc)), ((ox, oy1, zc), (-ox, oy1, zc)), ((-ox, oy1, zc), (-ox, oy0, zc)))]
    for x in np.linspace(-0.36, 0.36, 5): M.tube([(x, oy0, zc), (x, oy1, zc)], 0.0045, 0.0045, 5, 'noir', Z, False, dens=0.25, lum=0.4)
    for y in (-0.36, -0.60, -0.84): M.boite((0, y, zc - 0.004), (1.40, 0.030, 0.012), 'tole', 0.005, '-z', dens=0.3, lum=0.4)
    P.fixe('grille', M)
    M = Maille(); W, yt, z1 = 0.80, 0.345, 2.350; f = lambda pts, n=(2, 4): M.nappe([[tuple(np.array(pts[0]) + (np.array(pts[1]) - pts[0]) * u + (np.array(pts[3]) - pts[0]) * v) for u in np.linspace(0, 1, n[1])] for v in np.linspace(0, 1, n[0])], 'tole', dens=0.18, lum=0.35)
    f(((-W, yb, zc), (-W, yb, z1), (-W, yt, z1), (-W, yt, zc)), (3, 5)); f(((W, yb, zc), (W, yb, z1), (W, yt, z1), (W, yt, zc)), (3, 5)); f(((-W, yb, zc), (W, yb, zc), (W, yb, z1), (-W, yb, z1)), (5, 3)); f(((-W, yt, zc), (W, yt, zc), (W, yt, z1), (-W, yt, z1)), (5, 3))
    y0, y1, xa, xb = -0.300, 0.184, 0.045, 0.631
    for c in (-1, 1):
        f(((c * 0.0, yb, z1), (c * W, yb, z1), (c * W, y0, z1), (c * 0.0, y0, z1)), (2, 2)); f(((c * 0.0, y1, z1), (c * W, y1, z1), (c * W, yt, z1), (c * 0.0, yt, z1)), (2, 2)); f(((c * 0.0, y0, z1), (c * xa, y0, z1), (c * xa, y1, z1), (c * 0.0, y1, z1)), (2, 2)); f(((c * xb, y0, z1), (c * W, y0, z1), (c * W, y1, z1), (c * xb, y1, z1)), (2, 2))
    H.fixe('caisse', M, vers=(0, -0.35, 1.40))
    H.retroviseur((0.0, 0.140, -0.480), l=0.200, h=0.056, r=0.020, pied_=(0.0, 0.215, -0.415))
    for c in (-1, 1): H.pare_soleil((c * 0.360, 0.214, -0.215), l=0.34, h=0.135, incl=4)
    H.plafonnier((0.0, float(H.C.toit(0, -0.12)[0]) - 0.034, -0.12))


def volant():
    m = H.volant((xo, -0.3820, -0.440), 32, r=0.186, a=0.0145, b=0.0165, mats=('caoutchouc', 'caoutchouc'), coutures=None, pouces=0.16, creux=0.034); pv, zc = H.pv, H.zc
    for g in (180, 0): H.branche(g, 0.082, 0.040, 1, 1, 'noir', r0=0.036, dec=0.004 * (1 if g else -1), ep_=0.014)
    H.branche(270, 0.070, 0.040, 1, 1, 'noir', r0=0.036, ep_=0.014); H.coussin(0.150, 0.120, 0.034, 'noir', r=0.040, bombe=0.011, d=0.034)
    H.colonne()


planche(); bloc(); centre(); cabine(); bazar(); portes(); volant()
b, e = np.array(K['base']), np.array(K['entete']); H.vitres([('F', 'F', [b[6] * (-1, 1, 1), b[6], e[5], e[5] * (-1, 1, 1)])])
for c, g in ((-1, 'G'), (1, 'D')):
    f = lambda z, h: (c * float(H.xc(z) if not h else H.xh(z)), float(H.yc(z) if not h else H.yh(z)), z); H.vitres([(g + '1', g, [f(-0.70, 0), f(0.34, 0), f(0.34, 1), f(-0.30, 1)])])
H.vitres([('A', 'F', [(-0.63, -0.29, 2.36), (0.63, -0.29, 2.36), (0.63, 0.19, 2.36), (-0.63, 0.19, 2.36)])])
P.facteur = {'caisse': 0.8, 'colis?': 0.7, 'siege': 0.75, 'plancher': 0.6, 'tablier': 0.5, 'cloison': 0.8, 'joue*': 0.6}
VUES = {'pilote': ((xo, 0, 0), 0, K['tangage'], 62), 'large': ((0.0, 0.02, 0.30), 0, -14, 80), 'bas': ((xo, 0, 0), 14, -38, 62), 'gauche': ((xo, 0, 0), -65, -14, 62), 'droite': ((xo, 0, 0), 60, -18, 62), 'compteur': ((xo, -0.10, -0.30), 0, -34, 44), 'centre': ((-0.10, -0.10, -0.20), 14, -34, 54), 'arriere': ((0, 0.02, -0.35), 180, -10, 72), 'plafond': ((xo, 0, 0.1), 15, 32, 62)}
if __name__ == '__main__':
    H.lancer(VUES, {'boite': [0.76, 0.32, 1.09, -0.95, 0.43], 'verre': H.verre_pare() if sys.argv[1:2] == ['paquet'] else None, 'toiles': {'vive': {'l': 240, 'h': 120, 'zones': {'combine': [0, 0, 240, 120]}}, 'lente': {'l': 400, 'h': 240, 'zones': {'central': [0, 0, 400, 240]}}}})
