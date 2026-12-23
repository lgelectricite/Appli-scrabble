"""
Corniche — carrosseries des cinq voitures (cahier : docs/JEU-VOITURE.md, § 4.1). Chaque classe est une voiture : ses courbes, ses zones, ses accessoires.

    VOITURES=<dossier de travail> python3 outils/voitures/exterieur.py <voiture> apercu [h=0.008] [vues=34av,feu,…]       image de contrôle
    VOITURES=<dossier de travail> python3 outils/voitures/exterieur.py <voiture> ecrire                                   data/corniche/voitures/<voiture>.bin et -peau.webp
"""
import math, os, sys
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from caisse import *

X, Y, Z = (lambda P: P[:, 0]), (lambda P: P[:, 1]), (lambda P: P[:, 2])


def galet(P, c, n=2.5, e=0.0, tour_=0.0, axes=(0, 1)):
    """superellipse c = (u, v, demi-axe u, demi-axe v), tournée de tour_ degrés"""
    u, v = P[:, axes[0]] - c[0], P[:, axes[1]] - c[1]; a, b = math.cos(rad(tour_)), math.sin(rad(tour_)); u, v = u * a + v * b, v * a - u * b; return ((np.abs(u / c[2]) ** n + np.abs(v / c[3]) ** n) ** (1 / n) - 1) * min(c[2], c[3]) - e


def et(*f): return lambda P: np.maximum.reduce([g(P) for g in f])


def ou(*f): return lambda P: np.minimum.reduce([g(P) for g in f])


def dans(poly, axes): return lambda P: dist_poly(poly, P[:, list(axes)])


# =====================================================================================================================
class Pitchoun(Voiture):
    """petite citadine : regard en galets inclinés, bouche en sourire, cabine flottante, épaules rebondies, roues aux quatre coins"""
    id = 'pitchoun'; emp, porteAv, porteAr, L, l, h, rayon, voies = 2.42, 0.62, 0.51, 1.62, 3.55, 1.50, 0.286, (1.41, 1.40)
    yArche = 0.292; Rarche = (0.338, 0.338); cible = 4000; zones_doublure = ('cabine', 'toit')

    def dessiner(s):
        s.S = grille_dist(s.silhouette([(1.40, 0.19), (0, 0.17), (-1.40, 0.18), (-1.66, 0.19), (-1.79, 0.235), (-1.84, 0.34), (-1.845, 0.50), (-1.825, 0.66), (-1.785, 0.785), (-1.69, 0.860, 2), (-1.45, 0.905), (-1.15, 0.945), (-0.85, 0.985), (-0.5, 1.0), (0, 1.0), (0.9, 1.0),
                                (1.45, 1.0), (1.62, 0.985), (1.70, 0.93), (1.715, 0.80), (1.73, 0.66), (1.77, 0.54), (1.775, 0.40), (1.72, 0.27), (1.60, 0.20)], s.z0, s.z1))
        s.H = grille_dist(s.silhouette([(1.5, 0.75), (0.4, 0.70), (-0.7, 0.75), (-1.16, 0.83), (-1.02, 0.955), (-0.74, 1.13), (-0.46, 1.31), (-0.20, 1.445), (0.16, 1.51), (0.65, 1.515), (1.10, 1.485), (1.44, 1.435, 2), (1.545, 1.36), (1.625, 1.14), (1.685, 0.97), (1.70, 0.85)], None, None, 1.50))
        zs = [-1.86, -1.62, -1.21, -0.80, -0.3, 0.3, 0.85, 1.21, 1.5, 1.76]; ys = [0.10, 0.24, 0.38, 0.52, 0.65, 0.76, 0.85, 0.93, 1.02, 1.12]
        s.W = table2(zs, ys, [[.66, .72, .75, .73, .72, .72, .73, .75, .72, .66], [.70, .752, .783, .770, .762, .762, .770, .785, .758, .70], [.72, .772, .800, .787, .780, .782, .792, .803, .778, .72], [.73, .782, .808, .796, .790, .793, .800, .810, .788, .732],
                              [.732, .785, .812, .803, .800, .802, .806, .813, .793, .738], [.725, .780, .810, .806, .805, .806, .808, .812, .792, .735], [.70, .762, .798, .800, .800, .801, .803, .803, .780, .725], [.665, .735, .772, .778, .779, .780, .782, .780, .757, .70],
                              [.615, .69, .730, .742, .745, .747, .747, .742, .72, .665], [.55, .63, .675, .69, .695, .695, .695, .69, .67, .615]])
        s.G = table2([-1.2, -0.7, -0.3, 0.2, 0.8, 1.2, 1.5, 1.75], [0.80, 0.95, 1.08, 1.22, 1.36, 1.50, 1.60], [[.71, .742, .756, .760, .760, .752, .735, .70], [.69, .722, .736, .740, .740, .732, .716, .68], [.655, .690, .705, .710, .710, .702, .684, .65], [.61, .645, .661, .667, .667, .659, .64, .605],
                              [.555, .592, .608, .614, .614, .606, .587, .552], [.485, .522, .538, .544, .544, .536, .516, .48], [.40, .44, .455, .46, .46, .45, .43, .40]])
        s.ligne = courbe([(-1.9, 0.775), (-1.4, 0.80), (-0.8, 0.83), (0, 0.862), (0.8, 0.885), (1.3, 0.895), (1.8, 0.89)])      # arête d'épaule, du phare au feu
        s.creux = courbe([(-1.0, 0.36), (-0.6, 0.40), (0, 0.43), (0.6, 0.47), (1.0, 0.54)])                                     # creux du bas de porte
        s.PH = (0.540, 0.692, 0.142, 0.096); s.FE = (0.655, 0.735, 0.068, 0.130); s.boite_feu = (0.55, 0.59, 0.76, 0.88)
        q = lambda x: 0.640 + 0.026 * (x / 0.40) ** 2                                                                            # bouche fine d'un phare à l'autre
        xs = np.linspace(-0.415, 0.415, 17); s.c_sourire = np.concatenate([np.stack([xs, q(xs) + 0.019 - 0.007 * (xs / 0.4) ** 2], 1), np.stack([xs[::-1], q(xs[::-1]) - 0.019 + 0.008 * (xs / 0.4) ** 2], 1)])
        s.c_prise = arrondi([(-0.5, 0.262), (0.46, 0.262), (0.52, 0.33), (0.44, 0.405), (-0.44, 0.405)], 0.035); s.c_ouie = arrondi([(0.610, 0.330), (0.662, 0.345), (0.668, 0.445), (0.632, 0.458)], 0.016); s.c_plaque = arrondi([(-0.5, 0.395), (0.29, 0.395), (0.31, 0.535), (-0.5, 0.535)], 0.02)
        s.portiere()

    def oeil(s, P):
        """contour du phare : un galet incliné, coupé en haut par la paupière du capot"""
        return smax(galet(P, s.PH, 2.5, 0, 12), 0.95 * (P[:, 1] - s.PH[1] - 0.050 - 0.20 * (P[:, 0] - s.PH[0])), 0.03)

    def portiere(s):
        J = s.joint
        J('cote', [(-0.655, 0.255), (-0.700, 0.50), (-0.715, 0.80), (-0.690, 0.985)], r=0.10); J('cote', [(0.430, 0.255), (0.475, 0.60), (0.500, 0.90), (0.505, 1.02)], r=0.12); J('cote', [(-0.655, 0.255), (0.70, 0.262), (0.812, 0.36), (0.905, 0.575), (1.06, 0.700), (1.215, 0.76), (1.255, 0.90), (1.27, 1.04)], r=0.07)
        J('dessus', [(0.0, -1.668), (0.20, -1.664), (0.42, -1.632), (0.60, -1.52), (0.615, -1.25), (0.63, -0.93)], r=0.14)                     # capot
        J('avant', [(0.0, 0.470), (0.35, 0.474), (0.50, 0.500), (0.62, 0.500)]); J('cote', [(-1.82, 0.500), (-1.478, 0.500)], garde=lambda P: P[:, 0] > 0.60); J('arriere', [(0.0, 0.560), (0.30, 0.560), (0.500, 0.563), (0.560, 0.60), (0.562, 0.80), (0.575, 1.00)])
        J('arriere', [(0.562, 0.585), (0.66, 0.585)]); J('cote', [(1.39, 0.585), (1.72, 0.585)], garde=lambda P: P[:, 0] > 0.562); s.contour('avant', s.oeil, s.PH[:2]); s.contour('arriere', lambda P: galet(P, s.FE, 3.0, 0, 6), s.FE[:2])

    def F(s, P):
        x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; x2 = x * x; fa, fr = marche(-0.75, -1.6, z), marche(0.95, 1.6, z)
        z1 = z - fa * (0.16 * x2 + 0.40 * x2 * x2) + fr * (0.10 * x2 + 0.28 * x2 * x2); cap = marche(-0.75, -1.05, z) * marche(-1.85, -1.55, z)
        y1 = y + 0.045 * x2 + 0.10 * x2 * x2 - cap * 0.012 * marche(0.42, 0.33, x)                                               # capot nervuré
        b = s.S(z1, y1); w = s.W(z, y); ep = y - s.ligne(z); fl = fenetre(z, -1.75, -1.35, 1.35, 1.72)
        w = w - fl * 0.16 * (absr(ep, 0.016) + ep) - fl * 0.0085 * bosse(ep + 0.050, 0.045)                                      # arête d'épaule et creux dessous
        d = y - s.creux(z); w = w - fenetre(z, -0.95, -0.55, 0.45, 0.95) * 0.019 * np.where(d > 0, bosse(d, 0.050), bosse(d, 0.115)); ra, rr = s.rayon_arche(y, z)
        for r, R in ((ra, s.Rarche[0]), (rr, s.Rarche[1])): w = w + (0.016 * marche(R + 0.115, R + 0.045, r) + 0.004 * marche(R + 0.034, R + 0.026, r)) * marche(0.20, 0.32, y) * marche(0.86, 0.72, y)
        kb = (0.085 + 0.20 * marche(-1.35, -1.75, z) + 0.17 * marche(1.38, 1.70, z)) * marche(0.12, 0.42, y) + 0.05; b = smax(b, x - w, kb)
        z2 = z - (0.36 - 0.18 * marche(1.0, 1.45, y)) * x2 * marche(0.15, -0.45, z) + 0.15 * x2 * marche(0.9, 1.5, z); y2 = y + 0.065 * x2 + 0.10 * x2 * x2
        g = smax(s.H(z2, y2), x - s.G(z, y), 0.095 + 0.07 * marche(-0.35, 0.35, z)); f = smin(b, g, 0.022)
        av = np.where(z < -1.2)[0]; Q = np.stack([x, y], 1)
        if len(av): f = f.copy(); q = Q[av]; f[av] += 0.045 * marche(0.004, -0.016, dist_poly(s.c_prise, q)) + 0.022 * marche(0.003, -0.010, dist_poly(s.c_ouie, q)) + 0.018 * marche(0.003, -0.010, dist_poly(s.c_sourire, q))
        ar = np.where(z > 1.3)[0]
        if len(ar): q = Q[ar]; f[ar] += 0.022 * marche(0.004, -0.014, dist_poly(s.c_plaque, q))
        return s.creuser_roues(f, x, y, z)

    def zones(s):
        roue = lambda P: np.maximum(np.minimum(np.hypot(Z(P) - s.ZA, Y(P) - s.yArche) - s.Rarche[0], np.hypot(Z(P) - s.ZR, Y(P) - s.yArche) - s.Rarche[1]) - 0.0012, Y(P) - 0.75)
        cabine = et(lambda P: s.ceinture(Z(P)) - Y(P), lambda P: smax(-(Z(P) + 1.12 - 0.34 * X(P) ** 2), Z(P) - 1.80, 0.01))
        toit = arrondi([(-0.7, -0.175), (0.42, -0.115), (0.545, 0.03, 0.10), (0.575, 0.60, 0.4), (0.545, 1.40, 0.06), (0.40, 1.60), (-0.7, 1.60)], 0.05); pare = arrondi([(-0.7, 0.995), (0.50, 0.985), (0.640, 0.995, 0.03), (0.515, 1.395, 0.03), (0.35, 1.415), (-0.7, 1.425)], 0.05); lun = arrondi([(-0.7, 1.055), (0.50, 1.05), (0.605, 1.075, 0.05), (0.525, 1.335, 0.05), (0.38, 1.360), (-0.7, 1.368)], 0.04)
        v1 = arrondi([(-0.735, 1.015, 0.02), (0.475, 1.020, 0.018), (0.415, 1.375, 0.02), (0.05, 1.385), (-0.165, 1.352, 0.06)], 0.05); v2 = arrondi([(0.555, 1.025, 0.018), (1.22, 1.055, 0.05), (1.305, 1.20, 0.08), (1.18, 1.345, 0.05), (0.495, 1.375, 0.02)], 0.05)
        bas = et(lambda P: Y(P) - np.interp(Z(P), [-1.86, -1.45, -0.9, 0.9, 1.45, 1.62, 1.8], [0.245, 0.255, 0.285, 0.30, 0.36, 0.385, 0.385])); xy = (0, 1); flanc = lambda P: 0.40 - X(P); devant = lambda P: Z(P) + 1.25; derriere = lambda P: 1.35 - Z(P)
        return [('bas', 'plastique', bas), ('arches', 'plastique', et(lambda P: roue(P) - 0.0265, lambda P: Y(P) - 0.72)), ('dessous', 'dessous', lambda P: Y(P) - 0.196), ('liner', 'dessous', roue), ('cabine', 'laque', cabine), ('toit', 'peinture2', et(dans(toit, (0, 2)), lambda P: 1.30 - Y(P), lambda P: Z(P) - 1.462 + 0.12 * X(P) ** 2)),
                ('pare', 'vitre', et(dans(pare, xy), lambda P: Z(P) + 0.02)), ('lunette', 'fumee', et(dans(lun, xy), lambda P: 1.30 - Z(P))), ('vit1', 'vitre', et(dans(v1, (2, 1)), flanc)), ('vit2', 'fumee', et(dans(v2, (2, 1)), flanc)),
                ('phare', 'glace', et(s.oeil, devant)), ('feu', 'feu', et(lambda P: galet(P, s.FE, 3.0, 0, 6), derriere)), ('sourire', 'laque', et(lambda P: dist_poly(s.c_sourire, P[:, [0, 1]]) + 0.001, devant)), ('prise', 'grille', et(lambda P: np.minimum(dist_poly(s.c_prise, P[:, [0, 1]]) + 0.004, dist_poly(s.c_ouie, P[:, [0, 1]]) + 0.002), devant)), ('plaqueAr', 'plastique', et(lambda P: dist_poly(s.c_plaque, P[:, [0, 1]]) + 0.002, derriere))]

    def poids(s, V):
        w = np.ones(len(V)); a = (V[:, 2] < -1.2); w[a & (np.abs(s.oeil(V)) < 0.02)] = 9; b = V[:, 2] > 1.3; w[b & (np.abs(galet(V, s.FE, 3.0, 0, 6)) < 0.02)] = 9; return w

    def eclats(s):
        """halos : [genre (0 projecteur, 1 veilleuse, 2 feu arrière, 3 troisième stop, 4 clignotant, 5 recul), x, y, z, taille]"""
        P = s.sur('avant', [(s.PH[0] - 0.045, s.PH[1] - 0.008), (s.PH[0] + 0.05, s.PH[1])])[0]; Q = s.sur('arriere', [(s.FE[0], s.FE[1] + 0.02), (s.FE[0], s.FE[1] - 0.09), (0.0, 1.402)])[0]; r = []
        for sg in (-1, 1): r += [[0, sg * P[0, 0], P[0, 1], P[0, 2] - 0.01, 0.22], [1, sg * P[1, 0], P[1, 1], P[1, 2] - 0.01, 0.13], [2, sg * Q[0, 0], Q[0, 1], Q[0, 2] + 0.02, 0.17], [4, sg * Q[1, 0], Q[1, 1], Q[1, 2] + 0.02, 0.11], [5, sg * Q[1, 0], Q[1, 1], Q[1, 2] + 0.02, 0.10], [4, sg * (P[1, 0] + 0.02), P[1, 1], P[1, 2] - 0.02, 0.11]]
        r.append([3, 0.0, Q[2, 1], Q[2, 2] + 0.02, 0.12]); return [[k[0]] + [round(float(c), 4) for c in k[1:]] for k in r]

    def ceinture(s, z): return np.interp(z, [-1.2, -0.6, 0.5, 1.4, 1.8], [0.975, 0.978, 0.99, 1.012, 1.02])

    def optiques(s, ph):
        """phare : fond noir laqué, veilleuse en anneau ouvert, deux projecteurs à lentille"""
        cx, cy, ax, ay = s.PH; prof = np.array([-0.012, 0.0, 0.070]); P, N = s.sur('avant', [(cx - 0.045, cy - 0.008), (cx + 0.062, cy + 0.018)]); q = [cuvette(ph, prof, 'laque', 'laque', 'phare.creux', 0.94)]; t = np.radians(np.linspace(-190, 14, 26)); u, v = 0.80 * ax * np.sign(np.cos(t)) * np.abs(np.cos(t)) ** 0.84, 0.80 * ay * np.sign(np.sin(t)) * np.abs(np.sin(t)) ** 0.84; a, b = math.cos(rad(12)), math.sin(rad(12))
        l, _ = s.sur('avant', np.stack([cx + u * a - v * b, cy + u * b + v * a], 1)); q.append(tube(l + np.array([0, 0, 0.022]), 0.0068, 6, 'veilleuse', 'phare.anneau', haut=(0, 0, 1)))
        for p, r in zip(P, (0.036, 0.033)): c = tour([(r * 1.32, 0.002, 1), (r * 1.10, 0.010, 1), (r, 0.0), (r * 0.99, 0.004, 1), (r * 0.92, 0.017), (r * 0.62, 0.028), (r * 0.25, 0.034), (0.0008, 0.035)], 18, 'chrome', nom='projecteur'); c.L = np.where(c.V[c.T][:, :, 0].mean(1) > 0.0035, M['projecteur'], M['chrome']); c.L[np.hypot(c.V[c.T][:, :, 1], c.V[c.T][:, :, 2]).mean(1) > r * 1.02] = M['chrome']; q.append(c.bouge(T3(*(p + np.array([0, 0, 0.046]))) @ R3((0, 1, 0), 90)))
        return q

    def accessoires(s):
        q = [retro().bouge(T3(0.875, 1.045, -0.565))]; po = lambda z, y, l: baguette_poignee(s, z, y, l); q += [po(0.335, 0.795, 0.165), po(1.075, 0.835, 0.150)]
        for (xa, ya), (xb, yb), pc in (((-0.42, 0.992), (0.06, 1.09), 'essuieG'), ((0.13, 0.992), (0.545, 1.075), 'essuieD')): q += essuie(s, 'avant', (xa, ya), (xb, yb), pc)
        q += essuie(s, 'arriere', (0.0, 1.03), (0.33, 1.075), 'caisse'); q.append(tour([(0.0, 0.0), (0.012, 0.0), (0.010, 0.020), (0.004, 0.026), (0.0025, 0.20), (0.0, 0.205)], 7, 'plastique', nom='antenne', miroir=False).bouge(T3(0, 1.493, 0.10) @ R3((1, 0, 0), 62) @ R3((0, 0, 1), 90)))
        q.append(tube([(0.40, 0.235, 1.50), (0.40, 0.232, 1.66), (0.40, 0.232, 1.700), (0.40, 0.232, 1.698), (0.40, 0.232, 1.62)], [0.026, 0.026, 0.026, 0.0215, 0.021], 14, 'chrome', 'echappement', miroir=False, bouts=False)); q.append(tour([(0.001, 0), (0.024, 0)], 12, 'dessous', nom='echappement', miroir=False).bouge(T3(0.40, 0.232, 1.640) @ R3((0, 1, 0), -90)))
        for y, z in ((0.315, 0.0),): P, N = s.sur('arriere', [(0.52, y), (0.68, y)]); q.append(baguette(dense(P, 0.04, False), np.repeat(N[:1], len(dense(P, 0.04, False)), 0), 0.026, 0.004, 'catadioptre', 'catadioptre'))
        P, N = s.sur('arriere', np.stack([np.linspace(0.0, 0.16, 5), np.full(5, 1.402)], 1)); q.append(baguette(P, N, 0.014, 0.004, 'feu', 'stop3')); s.peint_stop3 = True
        q.append(s.pose(s.r_plaque, s.repere('arriere', 0.0, 0.466, avance=0.004), 0.44, 'plaque', 'plaque')); q.append(s.pose(s.r_plaque, s.repere('avant', 0.0, 0.455, avance=0.006), 0.40, 'plaque', 'plaque', bombe=0.004)); q.append(s.pose(s.r_insigne, s.repere('avant', 0.0, 0.700, avance=0.002), 0.070, 'inscription', 'insigne', rond=True)); q.append(s.pose(s.r_insigne, s.repere('arriere', 0.0, 0.905, avance=0.002), 0.064, 'inscription', 'insigne', rond=True)); return q

    def interieur(s):
        return s.habitacle(s.ceinture, -0.56, -0.98, 1.50, [(0.345, 0.60, 0.22, False), (0.36, 0.64, 1.02, True)], (0.345, 0.60, 0.20, dict(habit='tissu')), (-0.345, 0.985, -0.30, 0.175, 24))

    def roue(s):
        rj, l = 0.198, 0.178; d = l / 2
        def dessin(x, r, a):
            t = r * a; prof = d * 0.82 - 0.026 * marche(0.18, 0.04, r); w = 0.040 - 0.010 * marche(0.05, 0.15, r); bras = smax(t - w, np.abs(x - prof + 0.014 * marche(0.0, 0.035, t)) - 0.013, 0.012); bras = smax(bras, -np.maximum(smax(np.abs(t) - 0.0085, 0.065 - r, 0.004), prof + 0.002 - x), 0.004)
            moy = smax(r - 0.056, np.abs(x - d * 0.66) - 0.022, 0.012); cap = smax(r - 0.028, np.abs(x - d * 0.70) - 0.026, 0.006); return smin(smax(smin(bras, moy, 0.022), r - rj, 0.004), cap, 0.003)
        return dict(dessin=dessin, branches=5, rj=rj, l=l, x=0.70, zones=[('jante2', lambda P: np.maximum(P[:, 0] - d * 0.50, np.hypot(P[:, 1], P[:, 2]) - (rj - 0.012)))], disque=0.125)

    def motif_feu(s, x, y):
        """feu arrière : contour de veille, cœur de stop, bande de clignotant et de recul au pied ; rend (veille, stop, orange)"""
        P = np.stack([x, y], 1); d = galet(P, s.FE, 3.0, 0, 6); bas = marche(s.FE[1] - 0.050, s.FE[1] - 0.060, y); an = marche(-0.004, -0.008, d) * marche(-0.026, -0.021, d); co = marche(-0.031, -0.036, d); return np.stack([an, co * (1 - bas), co * bas], 1)


# =====================================================================================================================
class Farandole(Voiture):
    """cabriolet des années 60 : ailes galbées qui courent sur les phares, calandre ovale, pare-brise cerclé de chrome, capote repliée"""
    id = 'farandole'; emp, porteAv, porteAr, L, l, h, rayon, voies = 2.25, 0.75, 0.95, 1.55, 3.95, 1.25, 0.313, (1.28, 1.27)
    yArche = 0.322; Rarche = (0.362, 0.356); cible = 4300; zones_doublure = (); fond_roue = 0.44; phx, phy, phr = 0.565, 0.625, 0.088; meta = dict(etrier=[0.03, 0.03, 0.03], feuEchelle=0.25)

    def dessiner(s):
        s.S = grille_dist(s.silhouette([(1.30, 0.175), (0, 0.155), (-1.25, 0.17), (-1.58, 0.205), (-1.76, 0.29), (-1.85, 0.40), (-1.875, 0.52), (-1.845, 0.625), (-1.73, 0.695), (-1.45, 0.745), (-1.05, 0.780), (-0.55, 0.815), (-0.1, 0.828), (0.4, 0.828), (0.9, 0.825), (1.3, 0.805), (1.65, 0.755), (1.92, 0.675), (2.045, 0.585), (2.075, 0.49), (2.03, 0.385), (1.88, 0.285), (1.62, 0.21)], s.z0, s.z1))
        zs = [-1.88, -1.62, -1.125, -0.7, -0.25, 0.25, 0.75, 1.125, 1.60, 2.08]; ys = [0.10, 0.22, 0.34, 0.46, 0.58, 0.68, 0.77, 0.86, 0.96]
        s.W = table2(zs, ys, [[.50, .58, .64, .65, .65, .65, .65, .64, .58, .46], [.56, .655, .715, .705, .700, .700, .705, .715, .655, .54], [.60, .705, .758, .738, .730, .730, .742, .762, .705, .59], [.62, .728, .775, .755, .747, .748, .760, .780, .728, .62],
                              [.615, .728, .772, .758, .751, .752, .765, .780, .730, .62], [.59, .705, .752, .748, .744, .746, .758, .768, .715, .595], [.54, .660, .712, .722, .722, .724, .735, .738, .682, .55], [.47, .590, .650, .670, .674, .676, .686, .684, .620, .49], [.38, .50, .565, .59, .595, .597, .606, .600, .535, .40]])
        s.yf = courbe([(-1.95, 0.60), (-1.72, 0.640), (-1.45, 0.672), (-1.10, 0.688), (-0.70, 0.655), (-0.25, 0.60), (0.3, 0.55), (1.0, 0.45)]); s.rf = courbe([(-1.95, 0.095), (-1.76, 0.118), (-1.45, 0.136), (-1.10, 0.148), (-0.70, 0.150), (-0.2, 0.14), (0.3, 0.12)]); s.xf = courbe([(-1.95, 0.55), (-1.6, 0.575), (-1.1, 0.600), (-0.6, 0.605), (0.2, 0.60)])
        s.yr = courbe([(0.2, 0.52), (0.6, 0.60), (0.95, 0.665), (1.25, 0.675), (1.60, 0.640), (1.95, 0.560), (2.1, 0.51)]); s.rr = courbe([(0.2, 0.12), (0.7, 0.145), (1.1, 0.158), (1.5, 0.142), (1.85, 0.105), (2.1, 0.07)]); s.xr = courbe([(0.2, 0.60), (0.8, 0.600), (1.2, 0.605), (1.6, 0.585), (2.1, 0.52)])
        s.GR = (0.0, 0.470, 0.315, 0.108); s.c_cockpit = arrondi([(-0.7, -0.30), (0.40, -0.285), (0.590, -0.20, 0.12), (0.600, 0.35, 0.3), (0.575, 0.86, 0.14), (0.40, 0.965), (-0.7, 0.985)], 0.10); s.boite_feu = (0.40, 0.42, 0.62, 0.62); s.FE = (0.548, 0.545, 0.040, 0.040); s.FE2 = (0.548, 0.452, 0.034, 0.034); s.joints_()

    def joints_(s):
        J = s.joint; J('cote', [(-0.335, 0.80), (-0.345, 0.55), (-0.325, 0.31, 2), (0.0, 0.300), (0.45, 0.312, 2), (0.575, 0.50), (0.615, 0.68), (0.62, 0.815)])
        J('dessus', [(0.0, -1.66), (0.20, -1.655), (0.36, -1.60), (0.415, -1.45), (0.430, -1.0), (0.455, -0.62, 2), (0.30, -0.545), (0.0, -0.520)]); J('dessus', [(0.0, 1.17), (0.30, 1.18), (0.425, 1.24, 2), (0.410, 1.55), (0.36, 1.85), (0.32, 1.95)])
        J('arriere', [(0.32, 0.66), (0.315, 0.56), (0.28, 0.43), (0.18, 0.405), (0.0, 0.40)]); J('cote', [(-0.92, 0.215), (-0.70, 0.214), (0.0, 0.212), (0.70, 0.214), (0.9, 0.215)], force=0.7)

    def tube_(s, x, y, z, xa, ya, ra): return np.hypot(x - xa(z), (y - ya(z)) * 1.0) - ra(z)

    def F(s, P):
        x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; x2 = x * x; fa, fr = marche(-0.9, -1.7, z), marche(1.2, 1.9, z)
        z1 = z - fa * (0.18 * x2 + 1.0 * x2 * x2) + fr * (0.22 * x2 + 0.55 * x2 * x2); y1 = y + 0.10 * x2 + 0.16 * x2 * x2 - 0.012 * marche(0.17, 0.05, x) * fenetre(z, -1.80, -1.45, -0.75, -0.45)
        b = s.S(z1, y1); w = s.W(z, y); ra, rr = s.rayon_arche(y, z)
        for r, R in ((ra, s.Rarche[0]), (rr, s.Rarche[1])): w = w + (0.006 * marche(R + 0.09, R + 0.03, r) + 0.006 * marche(R + 0.022, R + 0.010, r)) * marche(0.18, 0.30, y) * marche(0.80, 0.66, y)
        f = smax(b, x - w, (0.13 + 0.12 * marche(-1.3, -1.8, z) + 0.12 * marche(1.5, 2.0, z)) * marche(0.10, 0.45, y) + 0.05)
        q = smax(s.tube_(x, y, z, s.xf, s.yf, s.rf), np.maximum(-1.755 - z, z - 0.45), 0.05); f = smin(f, q, 0.115 * marche(-1.95, -1.4, z) + 0.03); q = smax(s.tube_(x, y, z, s.xr, s.yr, s.rr), np.maximum(0.10 - z, z - 2.02), 0.08); f = smin(f, q, 0.13)
        f = smax(f, x - w - 0.004, 0.02); i = np.where((z < -1.5) | (z > 1.7))[0]
        if len(i):                                                                                          # calandre, logement des phares
            p = np.stack([x, y], 1)[i]; zi = z[i]; f = f.copy(); f[i] += np.where(zi < 0, 0.060 * marche(0.004, -0.018, galet(p, s.GR, 2.3)), 0)
        i = np.where((z > -0.6) & (z < 1.3) & (y > 0.28))[0]
        if len(i): d = dist_poly(s.c_cockpit, np.stack([x, z], 1)[i]); f = f.copy(); f[i] = smax(f[i], -np.maximum(d + 0.10 * np.maximum(0.78 - y[i], 0) * 0, 0.34 - y[i]), 0.026)
        return s.creuser_roues(f, x, y, z, 0.008)

    def zones(s):
        roue = lambda P: np.maximum(np.minimum(np.hypot(Z(P) - s.ZA, Y(P) - s.yArche) - s.Rarche[0], np.hypot(Z(P) - s.ZR, Y(P) - s.yArche) - s.Rarche[1]) - 0.0012, Y(P) - 0.74)
        habit = lambda P: np.maximum(dist_poly(s.c_cockpit, P[:, [0, 2]]) - 0.001, 0.30 - Y(P)); gr = lambda P: np.maximum(galet(P, s.GR, 2.3, 0.0), Z(P) + 1.5)
        return [('dessous', 'dessous', lambda P: Y(P) - 0.190), ('liner', 'dessous', et(roue, lambda P: X(P) - 5)), ('habitacle', 'cabine', habit), ('prise', 'grille', gr)]

    def ceinture(s, z): return np.full(np.shape(z), 0.83)

    def optiques(s, ph): return []

    def pare_brise(s, u, v):
        """nappe du pare-brise : u 0 (milieu) … 1 (montant), v 0 (bas) … 1 (haut)"""
        x = 0.615 * u - 0.060 * u * v ** 1.2; z0 = -0.520 + 0.34 * x ** 2 + 0.14 * x ** 4; yb = 0.812 - 0.05 * x ** 2; H = 1.236 - 0.028 * u ** 2 - yb; return np.stack([x, yb + H * v, z0 + 0.225 * v + 0.012 * v * (1 - v) * 4], -1)

    def poids(s, V): w = np.ones(len(V)); w[(V[:, 2] < -1.5) & (np.abs(galet(V, s.GR, 2.3)) < 0.03)] = 5; return w

    def accessoires(s):
        q = []; U_, V_ = np.meshgrid(np.linspace(0, 1, 7), np.linspace(0, 1, 5)); g = nappe(s.pare_brise(U_, V_), 'vitre', 'pare'); g.T = g.T if g.N[:, 2].mean() < 0 else g.T[:, ::-1]; g.N = g.N if g.N[:, 2].mean() < 0 else -g.N; q.append(g)
        r = g.copie(); r.T = r.T[:, ::-1]; r.N = -r.N; r.V = r.V + (0, 0, 0.004); r.nom = 'pare.dos'; q.append(r)
        c = np.concatenate([s.pare_brise(np.linspace(0, 1, 9), np.zeros(9)), s.pare_brise(np.ones(6), np.linspace(0.12, 0.92, 6)), s.pare_brise(np.linspace(1, 0, 10), np.ones(10))]); q.append(tube(c, 0.0095, 6, 'chrome', 'cadre', bouts=False, haut=(0.3, 0.2, 1)))
        for k in phare_rond(s.phr, 0.060, 0.014): q.append(k.bouge(T3(s.phx, s.phy, -1.772) @ R3((0, 1, 0), 3) @ R3((1, 0, 0), -4)))
        for (x, y, r, a) in ((s.FE[0], s.FE[1], 0.040, 'feu'), (s.FE2[0], s.FE2[1], 0.032, 'cligno')): P, N = s.sur('arriere', [(x, y)]); q += [k.bouge(T3(*(P[0] + N[0] * 0.006)) @ R3((0, 1, 0), 10)) for k in feu_rond(r, mat=a)]
        P, N = s.sur('avant', [(0.505, 0.415)]); q += [k.bouge(T3(*(P[0] + N[0] * 0.006)) @ R3((0, 1, 0), 180 - 14)) for k in feu_rond(0.028, mat='cligno', n=14)]
        # calandre : cercle et barrettes chromés
        t = np.linspace(-90, 90, 22); u = np.sign(np.cos(np.radians(t))) * np.abs(np.cos(np.radians(t))) ** (2 / 2.3); v = np.sign(np.sin(np.radians(t))) * np.abs(np.sin(np.radians(t))) ** (2 / 2.3); P, N = s.sur('avant', np.stack([s.GR[2] * 1.03 * u, s.GR[1] + s.GR[3] * 1.07 * v], 1)); q.append(tube(P + N * 0.003, 0.0085, 6, 'chrome', 'calandre', bouts=False, haut=(0, 0, 1)))
        for k in (-2, -1, 0, 1, 2): y = s.GR[1] + k * 0.034; xm = s.GR[2] * (1 - (abs(y - s.GR[1]) / s.GR[3]) ** 2.3) ** (1 / 2.3) - 0.004; xs = np.linspace(0, xm, 5); q.append(tube(np.stack([xs, np.full(5, y), -1.846 + 0.18 * xs ** 2 + 1.0 * xs ** 4], 1), 0.0045, 4, 'chrome', 'barrette', bouts=False, plat=1.3))
        # pare-chocs fins, en deux lames devant, et butoirs
        a = np.linspace(0.0, 1.0, 9); av = np.stack([0.20 + 0.50 * a, np.full(9, 0.345) + 0.02 * a, -1.868 + 0.085 * a + 0.33 * a ** 4], 1); q.append(tube(av, 0.020, 8, 'chrome', 'pare-chocs', plat=1.25, haut=(0, 1, 0))); q.append(tube([(0.205, 0.300, -1.878), (0.205, 0.345, -1.892), (0.205, 0.400, -1.880)], [0.012, 0.017, 0.010], 8, 'chrome', 'butoir', haut=(0, 0, 1)))
        ar = np.stack([0.0 + 0.66 * a, np.full(9, 0.375), 2.085 - 0.10 * a ** 2 - 0.24 * a ** 5], 1); q.append(tube(ar, 0.021, 8, 'chrome', 'pare-chocs', plat=1.25, bouts=False)); q.append(tube([(0.30, 0.325, 2.080), (0.30, 0.375, 2.100), (0.30, 0.43, 2.082)], [0.012, 0.017, 0.010], 8, 'chrome', 'butoir', haut=(0, 0, 1)))
        zs = np.linspace(-0.70, 0.72, 12); P, N = s.sur('cote', np.stack([zs, np.full(12, 0.248)], 1)); q.append(baguette(P, N, 0.020, 0.005, 'chrome', 'filet')); q.append(poignee_chrome(s, 0.485, 0.685, 0.115))
        for y, c in ((0.24, 0.0),): q += [tube([(0.33, y, 1.7), (0.33, y - 0.004, 1.95), (0.33, y - 0.004, 2.055), (0.33, y - 0.004, 2.05), (0.33, y - 0.004, 1.98)], [0.020, 0.020, 0.0205, 0.016, 0.015], 12, 'chrome', 'echappement', miroir=False, bouts=False), tour([(0.001, 0), (0.018, 0)], 10, 'dessous', nom='echappement', miroir=False).bouge(T3(0.33, y - 0.004, 1.99) @ R3((0, 1, 0), -90))]
        r = tour([(0.0008, 0.012), (0.030, 0.012), (0.046, 0.004), (0.050, -0.006), (0.044, -0.022), (0.015, -0.046), (0.001, -0.050)], 16, 'chrome', nom='retro').bouge(R3((0, 1, 0), -90)); r.L[(r.V[r.T][:, :, 2].mean(1) > 0.009)] = M['miroir']; P, N = s.sur('cote', [(-0.30, 0.795)]); q.append(r.bouge(T3(P[0, 0] + 0.055, 0.925, -0.29) @ R3((0, 1, 0), -8))); q.append(tube([(P[0, 0] - 0.01, 0.79, -0.300), (P[0, 0] + 0.028, 0.86, -0.305), (P[0, 0] + 0.055, 0.905, -0.312)], [0.010, 0.006, 0.006], 6, 'chrome', 'retro.pied'))
        P, N = s.sur('dessus', [(0.50, 1.36)]); b = tour([(0.0008, 0.016), (0.020, 0.015), (0.034, 0.010), (0.038, 0.0), (0.044, -0.004)], 16, 'chrome', nom='bouchon', miroir=False).bouge(R3((0, 0, 1), 90)); q.append(b.bouge(T3(P[0, 0], P[0, 1] + 0.003, P[0, 2]) @ R3((0, 0, 1), -math.degrees(math.asin(N[0, 0])))))
        for i, (xp, xb, pc) in enumerate(((-0.40, -0.02, 'essuieG'), (0.06, 0.44, 'essuieD'))):
            t = np.linspace(0, 1, 7); x = xp + (xb - xp) * t; v = 0.04 + 0.17 * t; W_ = s.pare_brise(np.abs(x) / 0.615, v); W_[:, 0] = x; n = unitaire(np.array([[0, 0.42, -0.9]])); W_ = W_ + n * 0.010; k = [tube(W_[1:], 0.0035, 4, 'dessous', 'balai', miroir=False), tube([W_[0] + n[0] * 0.006, W_[2] + n[0] * 0.012, W_[4] + n[0] * 0.004], 0.0045, 4, 'chrome', 'bras', miroir=False)]
            for c in k: c.piece = pc
            q += k; s.essuies = getattr(s, 'essuies', {}); s.essuies[pc] = [W_[0].round(4).tolist(), n[0].round(4).tolist()]
        # capote repliée : trois plis de toile et le couvre-capote
        def pli(P):
            x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; zz = z - 0.10 * (1 - (x / 0.62) ** 2) * 0; f = 9.0
            for (cy, cz, ry, rz) in ((0.845, 1.005, 0.050, 0.120), (0.882, 0.985, 0.034, 0.095), (0.905, 1.015, 0.028, 0.080)): d = (np.hypot((y - cy + 0.05 * x * x) / ry, (z - cz + 0.16 * x ** 2.4) / rz) - 1) * ry; f = smin(f, smax(d, x - 0.575 + 0.02 * (cy - 0.845) / 0.06, 0.05), 0.010)
            return f + 0.0025 * np.sin(x * 38 + z * 9) * marche(0.1, 0.5, x)
        q.append(plein(pli, (-0.01, 0.76, 0.80), (0.62, 0.96, 1.16), 0.009, 300, 'toile', 'capote', erreur=1e9, zones=[('ombre', lambda P: P[:, 0])])); c = q[-1]; k = c.L != M['ombre']; c.T, c.L = c.T[k], c.L[k]; c.serrer()
        q.append(s.pose(s.r_plaque, T3(0, 0.300, 2.062) @ R3((1, 0, 0), -8), 0.42, 'plaque', 'plaque')); q.append(s.pose(s.r_plaque, T3(0, 0.300, -1.886) @ R3((0, 1, 0), 180), 0.38, 'plaque', 'plaque', bombe=0.004)); q.append(s.pose(s.r_insigne, s.repere('avant', 0.0, 0.632, avance=0.002), 0.055, 'inscription', 'insigne', rond=True)); q.append(s.pose(s.r_insigne, s.repere('arriere', 0.0, 0.600, avance=0.002), 0.050, 'inscription', 'insigne', rond=True)); return q

    def interieur(s):
        zs = np.array([-0.30, -0.28, -0.20, -0.17, -0.17, -0.20]); ys = np.array([0.822, 0.835, 0.832, 0.80, 0.66, 0.60]); xs = np.linspace(0, 0.575, 6); q = [nappe(np.stack([np.stack([np.full(6, x), ys - 0.03 * x * x, zs + 0.10 * x * x], 1) for x in xs], 1), 'peinture', 'planche', inverse=True)]
        for x, y, r in ((0.33, 0.755, 0.045), (0.22, 0.755, 0.045), (0.12, 0.770, 0.026), (0.03, 0.770, 0.026)): k = tour([(0.0008, 0.004), (r * 0.9, 0.003), (r, 0.009), (r * 1.15, 0.0)], 14, 'chrome', nom='cadran', miroir=False).bouge(T3(-x, y, -0.162) @ R3((0, 1, 0), -90)); k.L[np.hypot(k.V[k.T][:, :, 0].mean(1) + x, k.V[k.T][:, :, 1].mean(1) - y) < r * 0.85] = M['laque']; q.append(k)
        for x in (0.30,): a = siege(300, 'sellerie', l=0.225, appui=False, dossier=0.50, incl=20); a.miroir = True; q.append(a.bouge(T3(x, 0.46, 0.44)))
        c = conducteur(900, volant=(0, 0.33, -0.36), r_volant=0.185, habit='tissu').bouge(T3(-0.30, 0.45, 0.42)); q.append(c); v = volant(0.185, 3, 'bois', 30, 0.0105).bouge(T3(-0.30, 0.78, 0.06) @ R3((1, 0, 0), -24)); v.piece = 'volant'; q.append(v); s.axeVolant = ([-0.30, 0.78, 0.06], [0, math.sin(rad(24)), math.cos(rad(24))]); q.append(tube([(-0.30, 0.775, 0.045), (-0.30, 0.71, -0.17)], 0.014, 6, 'chrome', 'colonne', miroir=False))
        q.append(tube([(0.0, 0.42, 0.02), (0.0, 0.53, 0.05), (0.0, 0.575, 0.045)], [0.007, 0.006, 0.017], 8, 'chrome', 'levier', miroir=False)); q.append(tube([s.pare_brise(np.array([0.0]), np.array([0.93]))[0] + (0, 0, 0.012), (0, 1.165, -0.235)], 0.004, 4, 'chrome', 'retro.int', miroir=False)); q.append(plein(lambda P: pave(P, (0, 1.150, -0.232), (0.085, 0.024, 0.010), 0.009), (-0.1, 1.11, -0.26), (0.1, 1.19, -0.20), 0.006, 60, 'chrome', 'retro.int', zones=[('miroir', lambda P: -(P[:, 2] + 0.2245))], miroir=False)); return q

    def roue(s):
        rj, l = 0.196, 0.158; d = l / 2; b = 10; th = math.pi / b
        def dessin(x, r, a):
            prof = 0.020 + 0.020 * marche(0.17, 0.12, r) + 0.012 * bosse(r - 0.115, 0.030); voile = np.abs(x - prof) - 0.0042; tr = np.hypot((r - 0.142) / 1.0, r * (th - a)) - 0.0165; v = smax(voile, -tr, 0.006); v = smax(v, r - rj, 0.004); en = np.hypot(r / 0.088, np.maximum(x - 0.030, 0) / 0.040) - 1; en = smax(en * 0.045, 0.020 - x, 0.004); return smin(v, en, 0.003)
        return dict(dessin=dessin, branches=b, rj=rj, l=l, x=0.25, n=1700, mat='jante', surete=0, part1=0.16, zones=[('chrome', lambda P: np.maximum(np.hypot(P[:, 1], P[:, 2]) - 0.0885, 0.021 - P[:, 0])), ('chrome', lambda P: np.maximum(rj - 0.012 - np.hypot(P[:, 1], P[:, 2]), d * 0.6 - P[:, 0]))], disque=0.110)

    def motif_feu(s, x, y): return np.stack([np.full(len(x), 0.8), np.full(len(x), 1.0), np.zeros(len(x))], 1)

    def eclats(s):
        r = []; P = s.sur('arriere', [s.FE[:2], s.FE2[:2]])[0]; A = s.sur('avant', [(0.505, 0.415)])[0]
        for g in (-1, 1): r += [[0, g * s.phx, s.phy, -1.80, 0.21], [1, g * s.phx, s.phy, -1.80, 0.12], [2, g * P[0, 0], P[0, 1], P[0, 2] + 0.03, 0.14], [4, g * P[1, 0], P[1, 1], P[1, 2] + 0.03, 0.12], [4, g * A[0, 0], A[0, 1], A[0, 2] - 0.03, 0.11]]
        return [[k[0]] + [round(float(c), 4) for c in k[1:]] for k in r]


def poignee_chrome(s, z, y, l):
    m = s.repere('cote', z, y); f = lambda P: smin(capsule(P, (-l * 0.42, 0, 0.020), (l * 0.42, 0, 0.022), 0.0065, 0.0085), np.minimum(capsule(P, (-l * 0.36, 0, -0.004), (-l * 0.36, 0, 0.020), 0.006), capsule(P, (l * 0.36, 0, -0.004), (l * 0.36, 0, 0.022), 0.008)), 0.006); return plein(f, (-l / 2 - 0.01, -0.02, -0.006), (l / 2 + 0.012, 0.02, 0.036), 0.0038, 100, 'chrome', 'poignee').bouge(m)


# ===================================================================== accessoires partagés
def baguette_poignee(s, z, y, l, mat='peinture', e=0.026):
    """poignée : barrette sur deux pieds, dans l'axe de la portière"""
    m = s.repere('cote', z, y); f = lambda P: smin(pave(P, (0, 0, e), (l / 2, 0.0115, 0.0065), 0.0062), np.minimum(pave(P, (l * 0.40, 0, e * 0.4), (0.014, 0.0095, e * 0.62), 0.006), pave(P, (-l * 0.40, 0, e * 0.4), (0.014, 0.0095, e * 0.62), 0.006)), 0.006)
    return plein(f, (-l / 2 - 0.01, -0.02, -0.006), (l / 2 + 0.01, 0.02, e + 0.012), 0.004, 96, mat, 'poignee').bouge(m)


def essuie(s, axe, pivot, bout, piece, e=0.010):
    """balai d'essuie-glace posé sur la vitre ; le pivot et l'axe partent dans le paquet"""
    a, b = np.array(pivot, float), np.array(bout, float); P, N = s.sur(axe, [a + (b - a) * t for t in np.linspace(0, 1, 9)]); P = P + N * e; bal = tube(P[2:], 0.0045, 4, 'dessous', 'balai', plat=1.6, miroir=False); br = tube(np.stack([P[0] + N[0] * 0.006, P[3] + N[3] * 0.016, P[6] + N[6] * 0.007]), [0.008, 0.006, 0.004], 5, 'plastique', 'bras', miroir=False); q = [bal, br]
    for k in q: k.piece = piece
    if piece != 'caisse': s.essuies = getattr(s, 'essuies', {}); s.essuies[piece] = [P[0].round(4).tolist(), N[:5].mean(0).round(4).tolist()]
    return q


def assembler_roues(s, fin=True):
    """jante, pneu, disque, étrier, fond et disque de flou, aux quatre coins ; les branches portent leur propre matière : elles s'effacent à grande vitesse"""
    r = s.roue(); rj, l, b = r['rj'], r['l'], r['branches']; d = l / 2; n = r.get('n', 1300); ps = r.get('surete', 0.0); branche = ('branche', lambda P: np.maximum(np.maximum(np.hypot(P[:, 1], P[:, 2]) - (rj - 0.020), 0.052 - np.hypot(P[:, 1], P[:, 2])), d * 0.25 - P[:, 0]))
    if fin or not hasattr(s, '_jante'): s._jante = jante(rj, l, 0, r['dessin'], b, n, 0.0032, zones=[branche] + r['zones'], mat=r.get('mat', 'jante')); rr = (np.arange(8) + 0.5) / 8 * rj; th = math.pi / b; an = (np.arange(48) + 0.5) / 48 * th; xs = np.linspace(-0.3 * d, d + 0.03, 60); X_, R_, A_ = np.meshgrid(xs, rr, an, indexing='ij'); s.couvre = [round(float(c), 3) for c in (r['dessin'](X_.ravel(), R_.ravel(), A_.ravel()).reshape(X_.shape) < 0).any(0).mean(1)]; s.couvre[-1] = 1.0
    j = s._jante if fin else alleger(s._jante, r.get('part1', 0.13), 60); p = pneu(s.rayon + 0.006, rj, l, 36 if fin else 16, fin); di = disque(r['disque'], d * 0.12, 24 if fin else 10); fo = tour([(0.001, -d * 0.45), (rj - 0.006, -d * 0.45)], 18 if fin else 9, 'dessous', nom='fond'); q0 = [j, p, di, fo]
    if fin: q0 += [etrier(r['disque'] * 0.98, d * 0.12 - 0.001, 150), tour([(rj - 0.012, d * r['x']), (0.03, d * r['x'])], 24, 'flou', nom='flou')]
    out = []
    for i, (x, y, z) in enumerate(s.roues_xyz()):
        for q in q0: w = q.copie().bouge(T3(x, y, z)); w.piece = ('roueAv', 'roueAr')[i] if q.nom != 'etrier' else ('moyeuAv', 'moyeuAr')[i]; out.append(w)
    s.meta_roues = dict(roues=[list(c) for c in s.roues_xyz()], jante=rj, pneu=s.rayon + 0.006, couvre=s.couvre); return out


TOUTES = {c.id: c for c in (Pitchoun, Farandole)}


def fabriquer(s, h=0.007, cible=4300):
    """niveau 0 : tout"""
    s.atlas = s.cartes(); s.details(np.zeros((TAILLE, TAILLE, 3), np.uint8)); s.coque(h); q = s.reduire(cible, poids=getattr(s, 'poids', None)); dit('réduite', {k: len(v.T) for k, v in q.items()}); ph = q.pop('phare', None); lots = s.optiques(ph) + [ph] if ph is not None else []
    lots += list(q.values()) + s.accessoires() + s.interieur() + assembler_roues(s); lots += [s.doublure(s.zones_doublure, 260)] if s.zones_doublure else []; s.lots = lots; return lots


def simplifie(s, n1=1150, n2=430):
    """niveaux 1 (ombre portée, voisine) et 2 (au loin)"""
    q = s.reduire(n1, accord=-0.3); un = []
    for l in s.lots:
        if l.nom in q or l.nom in ('jante', 'pneu', 'disque', 'etrier', 'fond', 'flou', 'balai', 'bras', 'antenne', 'doublure', 'phare.anneau', 'echappement', 'catadioptre'): continue
        un.append(l if len(l.T) < 24 else alleger(l, {'conducteur': 0.32, 'siege': 0.35, 'volant': 0.3, 'phare.anneau': 0.3, 'projecteur': 0.4, 'phare.creux': 0.35, 'retro': 0.4, 'poignee': 0.25, 'baignoire': 0.5, 'planche': 0.4, 'insigne': 0.5}.get(l.nom, 0.5)))
    un += list(q.values()) + assembler_roues(s, False) + ([s.doublure(s.zones_doublure, 90)] if s.zones_doublure else [])
    deux = list(s.reduire(n2, fusion=s.fusion2, accord=-0.8).values())
    for l in deux: l.L[(l.L == M['vitre']) | (l.L == M['fumee'])] = M['laque']; l.L[l.L == M['glace']] = M['reflecteur']
    for i, (x, y, z) in enumerate(s.roues_xyz()):
        r = s.meta_roues; w = [tour([(r['jante'], s.voies[0] * 0 + 0.07), (r['pneu'], 0.055), (r['pneu'], -0.07)], 12, 'pneu', nom='pneu'), tour([(0.001, 0.045), (r['jante'], 0.068)], 12, 'jante', nom='jante')]
        for k in w: k.bouge(T3(x, y, z)); k.piece = ('roueAv', 'roueAr')[i]; deux.append(k)
    for l in un + deux:
        if getattr(l, 'peau', False) and l.uv is None: s.deplier(l)
    return un, deux


def sortir(s, dossier=DST, cuire=True):
    un, deux = simplifie(s)
    for l in s.lots:
        if getattr(l, 'peau', False) and l.uv is None: s.deplier(l)
    f = os.path.join(dossier, s.id + '-peau.webp'); os.makedirs(dossier, exist_ok=True)
    if cuire: sc, lab = s.tous(s.lots); s.cuire_peau(sc[lab < 32], f)
    meta = dict(boite=[s.L, s.h, round(s.z0, 3), round(s.z1, 3)], feux=s.eclats(), feuEchelle=round(s.atlas['arriere'][2] / TAILLE, 4), essuies=getattr(s, 'essuies', None), volant=[[round(float(c), 4) for c in k] for k in s.axeVolant], **s.meta_roues); meta.update(getattr(s, 'meta', {})); return s.ecrire([s.lots, un, deux], meta, dossier)


if __name__ == '__main__':
    v = TOUTES[sys.argv[1]](); opt = dict(a.split('=') for a in sys.argv[2:] if '=' in a); fabriquer(v, float(opt.get('h', 0.007)), int(opt.get('n', v.cible))); par = {}
    for q in v.lots: par[q.nom] = par.get(q.nom, 0) + len(q.T) * (2 if q.miroir else 1)
    dit('triangles', sum(par.values()), par)
    if 'apercu' in sys.argv: v.apercu(opt.get('f', os.path.join(TRAVAIL, v.id + '.png')), opt['vues'].split(',') if 'vues' in opt else None, L=int(opt.get('L', 960)), H=int(opt.get('H', 540)))
    if 'ecrire' in sys.argv and 'compte' in sys.argv: print([(l.nom, len(l.T)) for l in simplifie(v)[0]], [(l.nom, len(l.T)) for l in simplifie(v)[1]])
    if 'ecrire' in sys.argv: sortir(v, cuire='sanspeau' not in sys.argv)
