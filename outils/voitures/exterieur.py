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
        w = np.ones(len(V)); a = (V[:, 2] < -1.2); w[a & (np.abs(s.oeil(V)) < 0.02)] = 9; b = V[:, 2] > 1.3; w[b & (np.abs(galet(V, s.FE, 3.0, 0, 6)) < 0.02)] = 9; m = (V[:, 0] < 0.03) & (a | b); w[m] = np.maximum(w[m], 6); return w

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
        q.append(tube([(0.40, 0.235, 1.50), (0.40, 0.232, 1.66), (0.40, 0.232, 1.700), (0.40, 0.232, 1.698), (0.40, 0.232, 1.62)], [0.026, 0.026, 0.026, 0.0215, 0.021], 14, 'chrome', 'echappement', miroir=False, bouts=False)); q.append(tour([(0.001, 0), (0.024, 0)], 12, 'dessous', nom='echappement', miroir=False, inverse=True).bouge(T3(0.40, 0.232, 1.640) @ R3((0, 1, 0), -90)))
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
    yArche = 0.322; Rarche = (0.362, 0.356); cible = 3440; zones_doublure = (); fond_roue = 0.44; phx, phy, phr = 0.565, 0.625, 0.088; meta = dict(etrier=[0.03, 0.03, 0.03], feuEchelle=0.25)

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
        J('dessus', [(0.0, -1.66), (0.20, -1.655), (0.36, -1.60), (0.415, -1.45), (0.430, -1.0), (0.455, -0.62, 2), (0.30, -0.545), (0.0, -0.520)]); J('dessus', [(0.0, 1.17), (0.30, 1.18), (0.425, 1.24, 2), (0.410, 1.55), (0.36, 1.85), (0.32, 1.95)], garde=lambda P: P[:, 2] < 1.855)
        J('arriere', [(0.372, 0.74), (0.350, 0.66), (0.325, 0.56), (0.285, 0.43), (0.18, 0.405), (0.0, 0.40)], garde=lambda P: P[:, 2] > 1.850); J('cote', [(-0.92, 0.215), (-0.70, 0.214), (0.0, 0.212), (0.70, 0.214), (0.9, 0.215)], force=0.7)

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
        i = np.where((z < -1.55) & (y > 0.5))[0]
        if len(i): f = f.copy(); f[i] = smax(f[i], -np.maximum(np.hypot(x[i] - s.phx, y[i] - s.phy) - s.phr * 1.02, z[i] + 1.690), 0.006)
        i = np.where((z > -0.6) & (z < 1.3) & (y > 0.28))[0]
        if len(i): d = dist_poly(s.c_cockpit, np.stack([x, z], 1)[i]); f = f.copy(); f[i] = smax(f[i], -np.maximum(d + 0.10 * np.maximum(0.78 - y[i], 0) * 0, 0.34 - y[i]), 0.026)
        return s.creuser_roues(f, x, y, z, 0.008)

    def zones(s):
        roue = lambda P: np.maximum(np.minimum(np.hypot(Z(P) - s.ZA, Y(P) - s.yArche) - s.Rarche[0], np.hypot(Z(P) - s.ZR, Y(P) - s.yArche) - s.Rarche[1]) - 0.0012, Y(P) - 0.74)
        habit = lambda P: np.maximum(dist_poly(s.c_cockpit, P[:, [0, 2]]) - 0.001, 0.30 - Y(P)); gr = lambda P: np.maximum(galet(P, s.GR, 2.3, 0.0), Z(P) + 1.5)
        return [('dessous', 'dessous', lambda P: Y(P) - 0.190), ('liner', 'dessous', et(lambda P: roue(P) - 0.028, lambda P: X(P) - s.W(Z(P), Y(P)) + 0.016)), ('logement', 'chrome', lambda P: np.maximum(np.hypot(X(P) - s.phx, Y(P) - s.phy) - s.phr * 0.99, Z(P) + 1.55)), ('habitacle', 'cabine', habit), ('prise', 'grille', gr)]

    def ceinture(s, z): return np.full(np.shape(z), 0.83)

    def optiques(s, ph): return []

    def pare_brise(s, u, v):
        """nappe du pare-brise : u 0 (milieu) … 1 (montant), v 0 (bas) … 1 (haut)"""
        x = 0.615 * u - 0.060 * u * v ** 1.2; z0 = -0.520 + 0.34 * x ** 2 + 0.14 * x ** 4; yb = 0.812 - 0.05 * x ** 2; H = 1.236 - 0.028 * u ** 2 - yb; return np.stack([x, yb + H * v, z0 + 0.225 * v + 0.012 * v * (1 - v) * 4], -1)

    def poids(s, V): w = np.where((V[:, 1] < 0.24) | (V[:, 2] > 0.1) * (V[:, 1] < 0.7) * (V[:, 0] < 0.6) * (V[:, 2] < 1.0) * 1 > 0, 0.4, 1.0); w[(V[:, 2] < -1.5) & (np.abs(galet(V, s.GR, 2.3)) < 0.03)] = 5; return w

    def accessoires(s):
        q = []; U_, V_ = np.meshgrid(np.linspace(0, 1, 7), np.linspace(0, 1, 5)); g = nappe(s.pare_brise(U_, V_), 'vitre', 'pare'); g.T = g.T if g.N[:, 2].mean() < 0 else g.T[:, ::-1]; g.N = g.N if g.N[:, 2].mean() < 0 else -g.N; q.append(g)
        r = g.copie(); r.T = r.T[:, ::-1]; r.N = -r.N; r.V = r.V + (0, 0, 0.004); r.nom = 'pare.dos'; q.append(r)
        c = np.concatenate([s.pare_brise(np.linspace(0, 1, 9), np.zeros(9)), s.pare_brise(np.ones(6), np.linspace(0.12, 0.92, 6)), s.pare_brise(np.linspace(1, 0, 10), np.ones(10))]); q.append(tube(c, 0.0095, 6, 'chrome', 'cadre', bouts=False, haut=(0.3, 0.2, 1)))
        for k in phare_rond(s.phr, 0.060, 0.014, n=22): q.append(k.bouge(T3(s.phx, s.phy, -1.772) @ R3((0, 1, 0), 3) @ R3((1, 0, 0), -4)))
        for (x, y, r, a) in ((s.FE[0], s.FE[1], 0.040, 'feu'), (s.FE2[0], s.FE2[1], 0.032, 'cligno')): P, N = s.sur('arriere', [(x, y)]); q += [k.bouge(T3(*(P[0] + N[0] * 0.013)) @ R3((0, 1, 0), 10)) for k in feu_rond(r, mat=a, n=14)]
        P, N = s.sur('avant', [(0.505, 0.415)]); q += [k.bouge(T3(*(P[0] + N[0] * 0.012)) @ R3((0, 1, 0), 180 - 14)) for k in feu_rond(0.028, mat='cligno', n=12)]
        # calandre : cercle et barrettes chromés
        t = np.linspace(-90, 90, 22); u = np.sign(np.cos(np.radians(t))) * np.abs(np.cos(np.radians(t))) ** (2 / 2.3); v = np.sign(np.sin(np.radians(t))) * np.abs(np.sin(np.radians(t))) ** (2 / 2.3); P, N = s.sur('avant', np.stack([s.GR[2] * 1.03 * u, s.GR[1] + s.GR[3] * 1.07 * v], 1)); q.append(tube(P + N * 0.003, 0.0085, 6, 'chrome', 'calandre', bouts=False, haut=(0, 0, 1)))
        for k in (-2, -1, 0, 1, 2): y = s.GR[1] + k * 0.034; xm = s.GR[2] * (1 - (abs(y - s.GR[1]) / s.GR[3]) ** 2.3) ** (1 / 2.3) - 0.004; xs = np.linspace(0, xm, 5); q.append(tube(np.stack([xs, np.full(5, y), -1.846 + 0.18 * xs ** 2 + 1.0 * xs ** 4], 1), 0.0045, 4, 'chrome', 'barrette', bouts=False, plat=1.3))
        # pare-chocs fins, en deux lames devant, et butoirs
        a = np.linspace(0.0, 1.0, 9); av = np.stack([0.20 + 0.50 * a, np.full(9, 0.345) + 0.02 * a, -1.868 + 0.085 * a + 0.33 * a ** 4], 1); q.append(tube(av, 0.020, 8, 'chrome', 'pare-chocs', plat=1.25, haut=(0, 1, 0))); q.append(tube([(0.205, 0.300, -1.878), (0.205, 0.345, -1.892), (0.205, 0.400, -1.880)], [0.012, 0.017, 0.010], 8, 'chrome', 'butoir', haut=(0, 0, 1)))
        ar = np.stack([0.0 + 0.66 * a, np.full(9, 0.375), 2.085 - 0.10 * a ** 2 - 0.24 * a ** 5], 1); q.append(tube(ar, 0.021, 8, 'chrome', 'pare-chocs', plat=1.25, bouts=False)); q.append(tube([(0.30, 0.325, 2.080), (0.30, 0.375, 2.100), (0.30, 0.43, 2.082)], [0.012, 0.017, 0.010], 8, 'chrome', 'butoir', haut=(0, 0, 1)))
        for k in range(2): zv = np.linspace(-0.62 + 0.035 * k, -0.43, 5); P, N = s.sur('cote', np.stack([zv, np.full(5, 0.560 - 0.050 * k)], 1)); q.append(baguette(P, N, 0.012, 0.007, 'chrome', 'ouie'))
        zs = np.linspace(-0.70, 0.72, 12); P, N = s.sur('cote', np.stack([zs, np.full(12, 0.248)], 1)); q.append(baguette(P, N, 0.020, 0.005, 'chrome', 'filet')); q.append(poignee_chrome(s, 0.485, 0.685, 0.115))
        for y, c in ((0.24, 0.0),): q += [tube([(0.33, y + 0.03, 1.80), (0.33, y - 0.004, 1.95), (0.33, y - 0.004, 2.055), (0.33, y - 0.004, 2.05), (0.33, y - 0.004, 1.98)], [0.020, 0.020, 0.0205, 0.016, 0.015], 12, 'chrome', 'echappement', miroir=False, bouts=False), tour([(0.001, 0), (0.018, 0)], 10, 'dessous', nom='echappement', miroir=False, inverse=True).bouge(T3(0.33, y - 0.004, 1.99) @ R3((0, 1, 0), -90))]
        r = tour([(0.0008, 0.012), (0.030, 0.012), (0.046, 0.004), (0.050, -0.006), (0.044, -0.022), (0.015, -0.046), (0.001, -0.050)], 14, 'chrome', nom='retro', inverse=True).bouge(R3((0, 1, 0), -90)); r.L[(r.V[r.T][:, :, 2].mean(1) > 0.009)] = M['miroir']; P, N = s.sur('cote', [(-0.30, 0.795)]); q.append(r.bouge(T3(P[0, 0] + 0.055, 0.925, -0.29) @ R3((0, 1, 0), -8))); q.append(tube([(P[0, 0] - 0.01, 0.79, -0.300), (P[0, 0] + 0.028, 0.86, -0.305), (P[0, 0] + 0.055, 0.905, -0.312)], [0.010, 0.006, 0.006], 6, 'chrome', 'retro.pied'))
        P, N = s.sur('dessus', [(0.50, 1.36)]); b = tour([(0.0008, 0.016), (0.020, 0.015), (0.034, 0.010), (0.038, 0.0), (0.044, -0.004)], 14, 'chrome', nom='bouchon', miroir=False, inverse=True).bouge(R3((0, 0, 1), 90)); q.append(b.bouge(T3(P[0, 0], P[0, 1] + 0.003, P[0, 2]) @ R3((0, 0, 1), -math.degrees(math.asin(N[0, 0])))))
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
        for x, y, r in ((0.33, 0.755, 0.045), (0.22, 0.755, 0.045), (0.12, 0.770, 0.026), (0.03, 0.770, 0.026)): k = tour([(0.0008, 0.004), (r * 0.9, 0.003), (r, 0.009), (r * 1.15, 0.0)], 12, 'chrome', nom='cadran', miroir=False, inverse=True).bouge(T3(-x, y, -0.162) @ R3((0, 1, 0), -90)); k.L[np.hypot(k.V[k.T][:, :, 0].mean(1) + x, k.V[k.T][:, :, 1].mean(1) - y) < r * 0.85] = M['laque']; q.append(k)
        for x in (0.30,): a = siege(300, 'sellerie', l=0.225, appui=False, dossier=0.50, incl=20); a.miroir = True; q.append(a.bouge(T3(x, 0.46, 0.44)))
        c = conducteur(900, volant=(0, 0.33, -0.36), r_volant=0.185, habit='tissu').bouge(T3(-0.30, 0.45, 0.42)); q.append(c); v = volant(0.185, 3, 'bois', 30, 0.0105).bouge(T3(-0.30, 0.78, 0.06) @ R3((1, 0, 0), -24)); v.piece = 'volant'; q.append(v); s.axeVolant = ([-0.30, 0.78, 0.06], [0, math.sin(rad(24)), math.cos(rad(24))]); q.append(tube([(-0.30, 0.775, 0.045), (-0.30, 0.71, -0.17)], 0.014, 6, 'chrome', 'colonne', miroir=False))
        q.append(tube([(0.0, 0.42, 0.02), (0.0, 0.53, 0.05), (0.0, 0.575, 0.045)], [0.007, 0.006, 0.017], 8, 'chrome', 'levier', miroir=False)); q.append(tube([s.pare_brise(np.array([0.0]), np.array([0.93]))[0] + (0, 0, 0.012), (0, 1.165, -0.235)], 0.004, 4, 'chrome', 'retro.int', miroir=False)); q.append(plein(lambda P: pave(P, (0, 1.150, -0.232), (0.085, 0.024, 0.010), 0.009), (-0.1, 1.11, -0.26), (0.1, 1.19, -0.20), 0.006, 60, 'chrome', 'retro.int', zones=[('miroir', lambda P: -(P[:, 2] + 0.2245))], miroir=False)); return q

    def roue(s):
        rj, l = 0.196, 0.158; d = l / 2; b = 10; th = math.pi / b
        def dessin(x, r, a):
            prof = 0.020 + 0.020 * marche(0.17, 0.12, r) + 0.012 * bosse(r - 0.115, 0.030); voile = np.abs(x - prof) - 0.0042; tr = np.hypot((r - 0.142) / 1.0, r * (th - a)) - 0.0165; v = smax(voile, -tr, 0.006); v = smax(v, r - rj, 0.004); en = np.hypot(r / 0.088, np.maximum(x - 0.030, 0) / 0.040) - 1; en = smax(en * 0.045, 0.020 - x, 0.004); return smin(v, en, 0.003)
        return dict(dessin=dessin, branches=b, rj=rj, l=l, x=0.25, n=1150, mat='jante', surete=0, part1=0.16, zones=[('chrome', lambda P: np.maximum(np.hypot(P[:, 1], P[:, 2]) - 0.0885, 0.021 - P[:, 0])), ('chrome', lambda P: np.maximum(rj - 0.012 - np.hypot(P[:, 1], P[:, 2]), d * 0.6 - P[:, 0]))], disque=0.110)

    def motif_feu(s, x, y): return np.stack([np.full(len(x), 0.8), np.full(len(x), 1.0), np.zeros(len(x))], 1)

    def eclats(s):
        r = []; P = s.sur('arriere', [s.FE[:2], s.FE2[:2]])[0]; A = s.sur('avant', [(0.505, 0.415)])[0]
        for g in (-1, 1): r += [[0, g * s.phx, s.phy, -1.80, 0.21], [1, g * s.phx, s.phy, -1.80, 0.12], [2, g * P[0, 0], P[0, 1], P[0, 2] + 0.03, 0.14], [4, g * P[1, 0], P[1, 1], P[1, 2] + 0.03, 0.12], [4, g * A[0, 0], A[0, 1], A[0, 2] - 0.03, 0.11]]
        return [[k[0]] + [round(float(c), 4) for c in k[1:]] for k in r]


def tables(zs, ys, C): return table2(zs, ys, np.transpose(C))                      # une ligne par section, une colonne par hauteur


class Coque2(Voiture):
    """squelette commun aux trois voitures récentes : caisse S × largeur W, pavillon H × largeur G, creusements"""
    zones_doublure = ('cabine', 'toit'); kc, kg, raccord = 0.10, 0.10, 0.022

    def roue_zone(s, P): return np.maximum(np.minimum(np.hypot(Z(P) - s.ZA, Y(P) - s.yArche) - s.Rarche[0], np.hypot(Z(P) - s.ZR, Y(P) - s.yArche) - s.Rarche[1]) - 0.0012, np.maximum(Y(P) - 0.80, s.fond_roue - 0.02 - X(P)))

    def poids(s, V):
        w = np.ones(len(V)); a = V[:, 2] < s.ZA; w[a & (np.abs(s.oeil(V)) < 0.02)] = 9; b = V[:, 2] > s.ZR; w[b & (np.abs(s.feu_(V)) < 0.02)] = 9; m = (V[:, 0] < 0.03) & (a | b); w[m] = np.maximum(w[m], 6); return w

    def plaques(s, yav, yar, iav, iar, bav=0.004, bar=0.0, la=0.42):
        r = s.repere; return [s.pose(s.r_plaque, r('arriere', 0.0, yar, avance=0.005), 0.46, 'plaque', 'plaque', bombe=bar), s.pose(s.r_plaque, r('avant', 0.0, yav, avance=0.007), la, 'plaque', 'plaque', bombe=bav), s.pose(s.r_insigne, r('avant', 0.0, iav, avance=0.002), 0.068, 'inscription', 'insigne', rond=True), s.pose(s.r_insigne, r('arriere', 0.0, iar, avance=0.002), 0.066, 'inscription', 'insigne', rond=True)]

    def ligne_sur(s, axe, pts, l, e, mat, nom, pas=0.05): P, N = s.sur(axe, dense(np.asarray(pts, float), pas, False)); return baguette(P, N, l, e, mat, nom)

    def lentilles(s, pts, r, recul=0.040, chrome='chrome', n=16):
        q = []
        for p in s.sur('avant', pts)[0]: c = tour([(r * 1.30, 0.002, 1), (r * 1.10, 0.009, 1), (r, 0.0), (r * 0.99, 0.004, 1), (r * 0.90, 0.016), (r * 0.55, 0.027), (0.0008, 0.031)], n, chrome, nom='projecteur'); c.L = np.where((c.V[c.T][:, :, 0].mean(1) > 0.0035) & (np.hypot(c.V[c.T][:, :, 1], c.V[c.T][:, :, 2]).mean(1) < r * 1.02), M['projecteur'], M[chrome]); q.append(c.bouge(T3(*(p + np.array([0, 0, recul]))) @ R3((0, 1, 0), 90)))
        return q

    def halos(s, av, vei, ar, cl, re, trois=None, cla=None, t=(0.20, 0.12, 0.16)):
        A = s.sur('avant', [av, vei, cla or vei])[0]; R_ = s.sur('arriere', [ar, cl, re])[0]; r = []
        for g in (-1, 1): r += [[0, g * A[0, 0], A[0, 1], A[0, 2] - 0.012, t[0]], [1, g * A[1, 0], A[1, 1], A[1, 2] - 0.012, t[1]], [2, g * R_[0, 0], R_[0, 1], R_[0, 2] + 0.02, t[2]], [4, g * R_[1, 0], R_[1, 1], R_[1, 2] + 0.02, 0.11], [5, g * R_[2, 0], R_[2, 1], R_[2, 2] + 0.02, 0.10], [4, g * A[2, 0], A[2, 1], A[2, 2] - 0.02, 0.11]]
        if trois: r.append([3, 0.0, trois[0], trois[1], 0.12])
        return [[k[0]] + [round(float(c), 4) for c in k[1:]] for k in r]


# =====================================================================================================================
class Girelle(Coque2):
    """berlinette à moteur central : cabine avancée, prises d'air creusées dans les flancs, arcs-boutants, extracteur, feux d'un seul trait"""
    id = 'girelle'; emp, porteAv, porteAr, L, l, h, rayon, voies = 2.55, 0.90, 0.80, 1.83, 4.25, 1.29, 0.340, (1.56, 1.58)
    yArche = 0.341; Rarche = (0.374, 0.382); cible = 4300; fond_roue = 0.52; meta = dict(etrier=[0.75, 0.16, 0.01])

    def dessiner(s):
        s.S = grille_dist(s.silhouette([(1.45, .165), (0, .125), (-1.45, .135), (-1.92, .150), (-2.10, .195), (-2.165, .29), (-2.16, .40), (-2.10, .500), (-1.88, .592), (-1.5, .680), (-1.05, .765), (-.6, .835), (0, .870), (.7, .905), (1.25, .950), (1.70, .962), (1.99, .958, 2), (2.05, .905), (2.030, .78), (2.05, .60), (2.065, .47), (2.0, .30), (1.80, .19)], s.z0, s.z1))
        s.H = grille_dist(s.silhouette([(1.9, .75), (.4, .65), (-.8, .70), (-1.18, .735), (-1.0, .835), (-.66, 1.035), (-.32, 1.200), (-.02, 1.278), (.28, 1.288), (.62, 1.250), (1.05, 1.145), (1.5, 1.025), (1.80, .955), (1.92, .88)], None, None, 1.29, 1.0))
        zs = [-2.17, -1.85, -1.275, -.8, -.3, .25, .75, 1.275, 1.70, 2.08]; ys = [.10, .22, .34, .46, .58, .70, .80, .90, 1.0, 1.1]
        s.W = tables(zs, ys, [[.62, .72, .755, .755, .74, .72, .70, .68, .64, .60], [.75, .835, .862, .860, .850, .835, .82, .80, .77, .72], [.81, .868, .890, .894, .893, .888, .876, .855, .82, .78], [.825, .868, .873, .866, .862, .868, .872, .855, .82, .78], [.835, .865, .862, .846, .843, .855, .868, .860, .83, .79],
                              [.84, .872, .870, .857, .855, .868, .885, .882, .855, .81], [.845, .888, .896, .894, .894, .901, .907, .903, .878, .83], [.835, .892, .910, .914, .915, .915, .913, .908, .886, .84], [.80, .872, .893, .900, .901, .900, .896, .888, .862, .81], [.73, .81, .84, .85, .852, .852, .848, .838, .81, .76]])
        s.G = tables([-1.1, -.7, -.3, .2, .7, 1.1, 1.5, 1.9], [.75, .90, 1.02, 1.14, 1.24, 1.32], [[.66, .62, .56, .50, .42, .34], [.72, .675, .625, .565, .48, .40], [.748, .705, .655, .595, .515, .435], [.755, .712, .662, .602, .522, .44], [.735, .69, .64, .578, .495, .41], [.69, .645, .595, .53, .45, .36], [.62, .58, .53, .47, .39, .30], [.54, .50, .45, .39, .32, .24]])
        s.ligne = courbe([(-2.2, .50), (-1.7, .610), (-1.2, .690), (-.8, .725), (-.2, .765), (.5, .815), (1.0, .855), (1.5, .880), (2.1, .885)])
        s.PH = (.655, .515, .165, .036); s.FE = (.520, .800, .285, .030); s.boite_feu = (.20, .74, .84, .86)
        s.c_prise = arrondi([(-.5, .195), (.36, .195), (.42, .285), (.35, .345), (-.5, .345)], .03); s.c_ouie = arrondi([(.500, .205), (.770, .235), (.790, .335), (.760, .375), (.545, .340)], .025)
        s.c_flanc = arrondi([(.16, .610, .05), (.800, .415, .05), (.862, .52, .03), (.835, .790, .03), (.68, .800, .06)], .05); s.c_bandeau = arrondi([(-.84, .745), (.84, .745), (.84, .855), (-.84, .855)], .028); s.c_plaque = arrondi([(-.5, .505), (.27, .505), (.295, .640), (-.5, .640)], .02); s.c_diff = arrondi([(-.62, .10), (.62, .10), (.56, .345), (.42, .400), (-.42, .400), (-.56, .345)], .04)
        J = s.joint; J('cote', [(-.79, .235), (-.835, .45), (-.830, .72), (-.755, .900)]); J('cote', [(-.79, .235, 2), (-.2, .222), (.32, .230, 2), (.430, .36), (.500, .55), (.515, .78), (.555, .955)])
        J('dessus', [(0, -1.985), (.25, -1.955), (.47, -1.83), (.545, -1.45), (.575, -.98)]); J('dessus', [(.415, .50), (.405, 1.2), (.44, 1.72), (.52, 1.90)]); J('cote', [(-1.79, .535), (-1.64, .500)]); J('cote', [(1.655, .585), (2.06, .585)], garde=lambda P: P[:, 0] > .78); J('arriere', [(.305, .585), (.84, .585)], garde=lambda P: P[:, 0] < .785)
        s.contour('avant', s.oeil, s.PH[:2]); J('cote', [(-.33, .800), (-.18, .806)], force=.5)

    def oeil(s, P): return smax(galet(P, s.PH, 2.6, 0, 11), 0.96 * (P[:, 1] - s.PH[1] - .020 - .10 * (P[:, 0] - s.PH[0])), .012)

    def feu_(s, P): return galet(P, s.FE, 6.0, 0, 0)

    def ceinture(s, z): return np.interp(z, [-1.1, -.6, .2, .6, 1.6], [.838, .872, .908, .935, .96])

    def F(s, P):
        x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; x2 = x * x; fa, fr = marche(-.9, -1.9, z), marche(1.3, 1.9, z); z1 = z - fa * (.16 * x2 + .62 * x2 * x2) + fr * (.06 * x2 + .20 * x2 * x2)
        aile = marche(.36, .66, x) * marche(1.10, .84, x); y1 = y + .020 * x2 + .05 * x2 * x2 - aile * (.098 * fenetre(z, -2.05, -1.48, -1.10, -.55) + .022 * marche(.4, 1.0, z)) + .010 * marche(.30, .14, x) * fenetre(z, -2.0, -1.6, -1.1, -.9) + .030 * marche(.40, .28, x) * marche(1.55, 1.72, z) * marche(2.0, 1.9, z) * 0
        b = s.S(z1, y1); w = s.W(z, y); ep = y - s.ligne(z); fl = fenetre(z, -2.0, -1.5, 1.6, 2.0); w = w - fl * .15 * (absr(ep, .012) + ep) - fl * .008 * bosse(ep + .045, .040)
        d = y - (.40 + .05 * z); w = w - fenetre(z, -.98, -.6, .2, .7) * .024 * np.where(d > 0, bosse(d, .11), bosse(d, .085)); ra, rr = s.rayon_arche(y, z)
        for r, R in ((ra, s.Rarche[0]), (rr, s.Rarche[1])): w = w + (.014 * marche(R + .12, R + .04, r)) * marche(.20, .34, y) * marche(.95, .80, y)
        f = smax(b, x - w, (.048 + .027 * marche(-.9, -.4, z) + .12 * marche(-1.6, -2.1, z) + .07 * marche(1.6, 2.0, z)) * marche(.10, .45, y) + .04)
        z2 = z - (.44 - .20 * marche(.95, 1.25, y)) * x2 * marche(.25, -.45, z); y2 = y + .055 * x2 + .10 * x2 * x2 + .055 * marche(.42, .30, x) * marche(.50, .72, z); g = smax(s.H(z2, y2), x - s.G(z, y), .075 + .05 * marche(-.4, .3, z)); f = smin(f, g, .030)
        i = np.where((np.abs(z - .6) < .55) & (y > .3) & (y < .9) & (x > .6))[0]
        if len(i): zi = z[i]; f = f.copy(); f[i] += .085 * marche(.20, .74, zi) ** 1.3 * marche(.004, -.022, dist_poly(s.c_flanc, np.stack([zi, y[i]], 1)))
        i = np.where(z < -1.7)[0]; Q = np.stack([x, y], 1)
        if len(i): q = Q[i]; f = f.copy(); f[i] += .055 * marche(.004, -.018, dist_poly(s.c_prise, q)) + .045 * marche(.004, -.018, dist_poly(s.c_ouie, q)) + .010 * marche(.10, .0, np.abs(y[i] - .43 - .08 * x[i])) * marche(.2, .7, x[i]) * 0
        i = np.where(z > 1.7)[0]
        if len(i): q = Q[i]; f = f.copy(); f[i] += .030 * marche(.004, -.012, dist_poly(s.c_bandeau, q)) + .016 * marche(.003, -.010, dist_poly(s.c_plaque, q)) + .075 * marche(.004, -.030, dist_poly(s.c_diff, q))
        return s.creuser_roues(f, x, y, z, .007)

    def zones(s):
        xy = (0, 1); devant, derriere = (lambda P: Z(P) + 1.70), (lambda P: 1.70 - Z(P)); flanc = lambda P: .40 - X(P)
        toit = arrondi([(-.7, -.02), (.34, .03), (.475, .16, .12), (.49, .50, .1), (.46, 2.0), (-.7, 2.0)], .05); pare = arrondi([(-.7, .848), (.47, .858), (.622, .888, .03), (.470, 1.190, .04), (.32, 1.222), (-.7, 1.236)], .05); capo = arrondi([(-.7, .56), (.325, .56), (.345, 1.30), (.28, 1.55), (-.7, 1.55)], .05)
        v1 = arrondi([(-.86, .880, .02), (.40, .925, .02), (.585, 1.045, .03), (.30, 1.178, .10), (-.02, 1.205), (-.36, 1.135)], .06); bas = lambda P: Y(P) - np.interp(Z(P), [-2.2, -1.9, -1.6, -.9, .9, 1.6, 2.1], [.178, .180, .200, .225, .235, .30, .30])
        return [('bas', 'plastique', bas), ('dessous', 'dessous', lambda P: Y(P) - .150), ('liner', 'dessous', s.roue_zone), ('cabine', 'laque', et(lambda P: s.ceinture(Z(P)) - .012 - Y(P), lambda P: smax(-(Z(P) + 1.16 - .40 * X(P) ** 2), Z(P) - .66 + .3 * (Y(P) - .95), .01))), ('toit', 'peinture', et(dans(toit, (0, 2)), lambda P: 1.0 - Y(P))),
                ('pare', 'vitre', et(dans(pare, xy), lambda P: Z(P) - .02)), ('lunette', 'fumee', et(dans(capo, (0, 2)), lambda P: .90 - Y(P))), ('vit1', 'fumee', et(dans(v1, (2, 1)), flanc)), ('phare', 'glace', et(s.oeil, devant)),
                ('prise', 'grille', et(lambda P: np.minimum(dist_poly(s.c_prise, P[:, [0, 1]]), dist_poly(s.c_ouie, P[:, [0, 1]])) + .003, devant)), ('ouieflanc', 'grille', et(lambda P: dist_poly(s.c_flanc, P[:, [2, 1]]) + .008, lambda P: .655 - Z(P) - .25 * (Y(P) - .6), lambda P: .55 - X(P))),
                ('bandeau', 'laque', et(lambda P: dist_poly(s.c_bandeau, P[:, [0, 1]]) + .001, derriere)), ('feu', 'feu', et(s.feu_, derriere)), ('extracteur', 'plastique', et(lambda P: dist_poly(s.c_diff, P[:, [0, 1]]) - .012, derriere)), ('plaqueAr', 'plastique', et(lambda P: dist_poly(s.c_plaque, P[:, [0, 1]]) + .002, derriere))]

    def eclats(s): return s.halos((.62, .508), (.74, .525), (.60, .80), (.70, .80), (.25, .80), cla=(.77, .53), t=(.17, .10, .14))

    def optiques(s, ph):
        q = [cuvette(ph, (-.010, 0, .060), 'laque', 'laque', 'phare.creux', .95)]; q += s.lentilles([(.585, .502), (.660, .510)], .0195, .036, 'chrome', 14)
        P, _ = s.sur('avant', np.stack([np.linspace(.52, .800, 14), .494 + .055 * np.linspace(0, 1, 14) - .010], 1)); q.append(tube(P + (0, .0, .012), .0050, 5, 'veilleuse', 'phare.anneau', haut=(0, 0, 1))); return q

    def accessoires(s):
        q = [retro(200, dim=(.098, .058, .046), bras=(-.085, -.040, .01), mat='laque', cligno=True).bouge(T3(.935, .960, -.650))]
        for (a, b, pc) in (((-.40, .872), (.10, .955), 'essuieG'), ((.10, .872), (.52, .940), 'essuieD')): q += essuie(s, 'avant', a, b, pc)
        for z in np.linspace(.70, 1.42, 6): x = np.linspace(0, .315 - .02 * max(0, z - 1.2), 5); P, N = s.sur('dessus', np.stack([x, np.full(5, z)], 1)); n = unitaire(N + np.array([0, .25, -.9])); q.append(baguette(P + N * .016, n, .060, .004, 'laque', 'persienne'))
        for x in (.17, .33, .48): q.append(plein(lambda P, x=x: pave(P, (x, .262, 1.900), (.0055, .046, .085), .005), (x - .02, .19, 1.79), (x + .02, .33, 2.01), .007, 40, 'plastique', 'ailette'))
        q.append(tube([(.090, .372, 1.9), (.090, .372, 2.050), (.090, .372, 2.062), (.090, .372, 2.056), (.090, .372, 1.93)], [.046, .046, .046, .040, .038], 16, 'chrome', 'echappement', bouts=False)); q.append(tour([(.001, 0), (.040, 0)], 12, 'dessous', nom='echappement', inverse=True).bouge(T3(.090, .372, 1.975) @ R3((0, 1, 0), -90)))
        q.append(s.ligne_sur('avant', [(0, .172), (.40, .176), (.74, .205)], .030, .010, 'plastique', 'lame', .07)); q.append(s.ligne_sur('arriere', [(.60, .455), (.76, .462)], .022, .004, 'catadioptre', 'catadioptre')); q.append(s.ligne_sur('arriere', [(0, .938), (.13, .938)], .010, .004, 'feu', 'stop3')); q += s.plaques(.395, .572, .575, .892, la=.40)
        P, N = s.sur('cote', np.stack([np.linspace(-.32, -.16, 5), np.full(5, .800)], 1)); q.append(baguette(P, N, .014, .004, 'laque', 'poignee')); return q

    def interieur(s): return s.habitacle(s.ceinture, -.62, -.90, .56, [(.37, .315, .02, False)], (.37, .315, -.02, dict(habit='tissu', incl=26)), (-.37, .700, -.475, .165, 22), sell='sellerie', plancher=.22)

    def roue(s):
        rj, l = .245, .232; d = l / 2; b = 10
        def dessin(x, r, a):
            t = r * a; prof = d * .86 - .050 * marche(.215, .05, r); w = .0125 - .003 * marche(.06, .16, r) + .012 * marche(.19, .235, r); br = smax(t - w, np.abs(x - prof) - .015, .007); moy = smax(r - .050, np.abs(x - d * .44) - .024, .010); cap = smax(r - .030, np.abs(x - d * .52) - .022, .006); return smin(smax(smin(br, moy, .018), r - rj, .004), cap, .003)
        return dict(dessin=dessin, branches=b, rj=rj, l=l, x=.62, n=1150, zones=[('jante2', lambda P: np.maximum(P[:, 0] - d * .30, np.hypot(P[:, 1], P[:, 2]) - (rj - .012)))], disque=.170, part1=.16)

    def motif_feu(s, x, y):
        d = s.feu_(np.stack([x, y], 1)); an = marche(-.002, -.005, d) * marche(-.017, -.013, d); co = marche(-.018, -.021, d); cl = marche(.62, .63, x); re = marche(.30, .29, x); return np.stack([an, co * (1 - cl) * (1 - re), co * np.maximum(cl, re)], 1)


# =====================================================================================================================
class Nacre(Coque2):
    """berline électrique : un seul arc du capot à la malle, trait de lumière devant et derrière, toit de verre, poignées affleurantes, roues presque pleines"""
    id = 'nacre'; emp, porteAv, porteAr, L, l, h, rayon, voies = 2.80, 0.85, 0.90, 1.86, 4.55, 1.46, 0.338, (1.60, 1.61)
    yArche = .345; Rarche = (.386, .386); cible = 4300; fond_roue = .53; meta = dict(etrier=[.10, .11, .12])

    def dessiner(s):
        s.S = grille_dist(s.silhouette([(1.5, .180), (0, .145), (-1.55, .155), (-2.02, .172), (-2.19, .225), (-2.24, .34), (-2.245, .50), (-2.205, .625), (-2.08, .722), (-1.75, .808), (-1.35, .872), (-.95, .920), (0, .955), (1.0, .985), (1.7, 1.010), (2.05, 1.030), (2.262, 1.036, 2), (2.255, .960), (2.180, .82), (2.205, .68), (2.268, .555), (2.262, .37), (2.12, .23), (1.85, .185)], s.z0, s.z1))
        s.H = grille_dist(s.silhouette([(2.0, .78), (.4, .70), (-1.0, .78), (-1.36, .845), (-1.10, .975), (-.72, 1.165), (-.32, 1.335), (.05, 1.435), (.42, 1.460), (.85, 1.430), (1.35, 1.315), (1.80, 1.155), (2.10, 1.045), (2.2, .95)], None, None, 1.46))
        zs = [-2.24, -1.9, -1.4, -.85, -.3, .3, .9, 1.4, 1.85, 2.30]; ys = [.10, .24, .38, .52, .66, .80, .90, 1.0, 1.1]
        s.W = tables(zs, ys, [[.68, .765, .80, .80, .79, .775, .755, .73, .69], [.77, .848, .872, .872, .864, .852, .835, .81, .77], [.815, .880, .906, .911, .909, .901, .887, .862, .82], [.832, .884, .905, .906, .906, .909, .902, .877, .836], [.837, .887, .903, .901, .904, .913, .911, .887, .846], [.837, .887, .904, .903, .908, .919, .919, .895, .852],
                              [.832, .887, .911, .915, .919, .926, .923, .901, .857], [.815, .881, .913, .921, .926, .929, .923, .901, .856], [.775, .850, .885, .896, .898, .898, .890, .867, .82], [.67, .765, .81, .822, .825, .822, .812, .787, .74]])
        s.G = tables([-1.2, -.7, -.3, .3, .9, 1.4, 1.8, 2.2], [.85, 1.0, 1.12, 1.25, 1.38, 1.50], [[.74, .69, .64, .58, .50, .42], [.768, .723, .678, .618, .543, .453], [.780, .740, .695, .637, .565, .475], [.786, .748, .704, .647, .574, .487], [.776, .738, .693, .633, .557, .467], [.742, .697, .647, .582, .50, .41], [.69, .64, .587, .522, .44, .35], [.625, .572, .518, .45, .37, .29]])
        s.ligne = courbe([(-2.3, .66), (-1.8, .745), (-1.2, .805), (-.5, .840), (.4, .870), (1.2, .893), (1.8, .900), (2.3, .905)])
        s.PH = (.640, .608, .150, .036); s.FE = (.45, .895, .470, .0215); s.boite_feu = (0.0, .85, .93, .94)
        s.c_prise = arrondi([(-.5, .225), (.52, .225), (.60, .300), (.53, .372), (-.5, .372)], .035); s.c_ouie = arrondi([(.690, .310), (.742, .325), (.752, .430), (.715, .455)], .016); s.c_plaque = arrondi([(-.5, .560), (.29, .560), (.315, .705), (-.5, .705)], .02)
        J = s.joint; J('cote', [(-.79, .262), (-.850, .50), (-.865, .78), (-.835, .965)]); J('cote', [(.245, .262), (.235, .60), (.225, .85), (.215, 1.01)]); J('cote', [(-.79, .262), (.80, .262, 2), (.955, .40), (1.03, .63), (1.16, .765), (1.29, .87), (1.345, 1.03)])
        J('dessus', [(0, -2.045), (.30, -2.020), (.55, -1.93), (.665, -1.70), (.690, -1.30), (.705, -.95)]); J('cote', [(-2.16, .470), (-1.755, .470)], garde=lambda P: P[:, 0] > .640); J('avant', [(.45, .470), (.68, .470)], garde=lambda P: P[:, 0] < .645); J('cote', [(1.755, .560), (2.2, .560)], garde=lambda P: P[:, 0] > .60); J('arriere', [(0, .525), (.40, .525), (.60, .545), (.655, .62), (.665, .85)]); J('arriere', [(0, .938), (.45, .938), (.90, .936)], garde=lambda P: P[:, 0] < .80); J('cote', [(1.62, .936), (2.2, .936)], garde=lambda P: P[:, 0] > .795)
        s.contour('avant', s.oeil, s.PH[:2]); s.poignees = [(.075, .838), (1.045, .868)]
        for z, y in s.poignees: s.contour('cote', lambda P, z=z, y=y: galet(P, (z, y, .098, .0165), 3.2), (z, y), force=.7)
        s.contour('cote', lambda P: galet(P, (-1.02, .735, .060, .050), 4.0), (-1.02, .735), force=.6)

    def oeil(s, P): return smax(galet(P, s.PH, 2.8, 0, 7), .97 * (P[:, 1] - s.PH[1] - .022 - .06 * (P[:, 0] - s.PH[0])), .012)

    def feu_(s, P): return galet(P, s.FE, 9.0, 0, 0)

    def ceinture(s, z): return np.interp(z, [-1.2, -.6, .4, 1.4, 1.9], [.955, .965, .985, 1.010, 1.03])

    def F(s, P):
        x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; x2 = x * x; fa, fr = marche(-1.0, -1.95, z), marche(1.4, 2.1, z); z1 = z - fa * (.14 * x2 + .50 * x2 * x2) + fr * (.08 * x2 + .26 * x2 * x2)
        y1 = y + .035 * x2 + .07 * x2 * x2 - marche(.45, .66, x) * marche(.98, .78, x) * .030 * fenetre(z, -2.05, -1.55, -1.15, -.75); b = s.S(z1, y1); w = s.W(z, y); ep = y - s.ligne(z); fl = fenetre(z, -2.05, -1.55, 1.7, 2.15)
        w = w - fl * .15 * (absr(ep, .018) + ep) - fl * .007 * bosse(ep + .055, .050); d = y - (.375 + .045 * z); w = w - fenetre(z, -1.1, -.65, .75, 1.15) * .020 * np.where(d > 0, bosse(d, .060), bosse(d, .10)); ra, rr = s.rayon_arche(y, z)
        for r, R in ((ra, s.Rarche[0]), (rr, s.Rarche[1])): w = w + (.012 * marche(R + .12, R + .04, r) + .003 * marche(R + .030, R + .022, r)) * marche(.20, .34, y) * marche(.92, .78, y)
        f = smax(b, x - w, (.085 + .15 * marche(-1.7, -2.15, z) + .10 * marche(1.75, 2.2, z)) * marche(.12, .45, y) + .045)
        z2 = z - (.38 - .18 * marche(1.0, 1.42, y)) * x2 * marche(.2, -.5, z) + .16 * x2 * marche(1.2, 1.9, z); y2 = y + .060 * x2 + .11 * x2 * x2; g = smax(s.H(z2, y2), x - s.G(z, y), .085 + .06 * marche(-.4, .3, z)); f = smin(f, g, .026); Q = np.stack([x, y], 1); i = np.where(z < -1.75)[0]
        if len(i): q = Q[i]; f = f.copy(); f[i] += .045 * marche(.004, -.016, dist_poly(s.c_prise, q)) + .022 * marche(.003, -.010, dist_poly(s.c_ouie, q))
        i = np.where(z > 1.75)[0]
        if len(i): q = Q[i]; f = f.copy(); f[i] += .020 * marche(.004, -.012, dist_poly(s.c_plaque, q))
        return s.creuser_roues(f, x, y, z, .008)

    def poids(s, V):
        w = super().poids(V); m = (np.abs(V[:, 2] - 2.09) < .05) & (V[:, 1] > .92); w[m] = np.maximum(w[m], 7); return w

    def zones(s):
        xy = (0, 1); devant, derriere = (lambda P: Z(P) + 1.70), (lambda P: 1.70 - Z(P)); flanc = lambda P: .42 - X(P)
        toit = arrondi([(-.7, -.07), (.36, -.03), (.455, .07, .10), (.462, .75, .2), (.42, 1.02, .06), (-.7, 1.05)], .06); pare = arrondi([(-.7, .955), (.52, .962), (.668, .985, .03), (.535, 1.330, .03), (.36, 1.362), (-.7, 1.376)], .05); lun = arrondi([(-.7, 1.125), (.43, 1.115), (.505, 1.40, .1), (.500, 2.02, .06), (.40, 2.075), (-.7, 2.085)], .06)
        v1 = arrondi([(-.945, .992, .018), (.175, 1.010, .015), (.135, 1.350, .02), (-.10, 1.340), (-.44, 1.225)], .05); v2 = arrondi([(.275, 1.012, .015), (1.20, 1.040), (1.50, 1.075, .03), (1.30, 1.205, .1), (.95, 1.308), (.235, 1.352, .02)], .05); bas = lambda P: Y(P) - np.interp(Z(P), [-2.3, -1.9, -1.6, -.9, .9, 1.7, 2.3], [.205, .208, .225, .250, .255, .36, .385])
        return [('bas', 'plastique', bas), ('dessous', 'dessous', lambda P: Y(P) - .170), ('liner', 'dessous', s.roue_zone), ('cabine', 'laque', et(lambda P: s.ceinture(Z(P)) - .006 - Y(P), lambda P: smax(-(Z(P) + 1.36 - .40 * X(P) ** 2), Z(P) - 2.09, .01))), ('toit', 'fumee', et(dans(toit, (0, 2)), lambda P: 1.25 - Y(P))),
                ('pare', 'vitre', et(dans(pare, xy), lambda P: Z(P) - .02)), ('lunette', 'fumee', et(dans(lun, (0, 2)), lambda P: 1.02 - Y(P))), ('vit1', 'vitre', et(dans(v1, (2, 1)), flanc)), ('vit2', 'fumee', et(dans(v2, (2, 1)), flanc)), ('phare', 'glace', et(s.oeil, devant)),
                ('prise', 'grille', et(lambda P: np.minimum(dist_poly(s.c_prise, P[:, [0, 1]]), dist_poly(s.c_ouie, P[:, [0, 1]])) + .003, devant)), ('feu', 'feu', et(s.feu_, derriere)), ('plaqueAr', 'plastique', et(lambda P: dist_poly(s.c_plaque, P[:, [0, 1]]) + .002, derriere))]

    def eclats(s): return s.halos((.61, .600), (.45, .672), (.72, .895), (.86, .895), (.55, .895), trois=(1.075, 2.10), cla=(.76, .615), t=(.18, .13, .15))

    def optiques(s, ph): q = [cuvette(ph, (-.012, 0, .060), 'laque', 'laque', 'phare.creux', .95)]; return q + s.lentilles([(.560, .598), (.632, .606), (.704, .614)], .0185, .036, 'chrome', 14)

    def accessoires(s):
        q = [retro(200, dim=(.105, .058, .046), bras=(-.085, -.045, -.01), mat='peinture', cligno=True).bouge(T3(.950, 1.045, -.700))]
        for (a, b, pc) in (((-.46, .958), (.08, 1.055), 'essuieG'), ((.12, .958), (.58, 1.040), 'essuieD')): q += essuie(s, 'avant', a, b, pc)
        x = np.linspace(0, .772, 14); P, N = s.sur('avant', np.stack([x, .668 + .010 * x], 1)); q.append(baguette(P, N, .0135, .0060, 'veilleuse', 'phare.barre'))
        for z, y in s.poignees: P, N = s.sur('cote', np.stack([np.linspace(z - .090, z + .090, 5), np.full(5, y)], 1)); q.append(baguette(P, N, .026, .0022, 'peinture', 'poignee'))
        q.append(s.ligne_sur('arriere', [(.50, .395), (.70, .402)], .022, .004, 'catadioptre', 'catadioptre')); q.append(s.ligne_sur('cote', [(-.95, .985), (.2, 1.000), (1.25, 1.030), (1.50, 1.060)], .011, .0065, 'chrome', 'jonc', .08))
        for y in (.262, .298, .334): x = np.linspace(0, .53, 5); P, N = s.sur('avant', np.stack([x, np.full(5, y)], 1)); q.append(tube(P + (0, 0, -.022), .0042, 4, 'laque', 'barrette', bouts=False))
        q += s.plaques(.455, .632, .735, .815, la=.42); return q

    def interieur(s): return s.habitacle(s.ceinture, -.72, -1.08, 1.62, [(.38, .47, .06, False), (.38, .49, .92, True)], (.38, .47, .03, dict(habit='tissu')), (-.38, .855, -.47, .178, 24), plancher=.26)

    def roue(s):
        rj, l = .236, .215; d = l / 2; b = 5; th = math.pi / b
        def dessin(x, r, a):
            prof = d * .80 - .016 * marche(.20, .03, r) + .004 * bosse(r - .15, .05); v = np.abs(x - prof) - .0055; t = r * (th - a); fe = smax(t - (.012 + .026 * marche(.11, .20, r)), np.abs(r - .158) - .052, .010); gr = np.abs(r * a - .030 * marche(.03, .2, r) - .004); v = smax(v, -fe, .004); v = v + .0030 * marche(.004, .0015, gr) * marche(.07, .09, r); v = smax(v, r - rj, .004); cap = smax(r - .032, np.abs(x - d * .70) - .016, .006); return smin(v, cap, .003)
        return dict(dessin=dessin, branches=b, rj=rj, l=l, x=.62, n=1000, part1=.18, zones=[('laque', lambda P: np.maximum(np.hypot(P[:, 1], P[:, 2]) - .082, .034 - np.hypot(P[:, 1], P[:, 2]))), ('jante2', lambda P: P[:, 0] - d * .45)], disque=.150)

    def motif_feu(s, x, y):
        d = s.feu_(np.stack([x, y], 1)); b = marche(-.002, -.005, d); lig = marche(.0060, .0035, np.abs(y - s.FE[1])); cl = marche(.80, .81, x); re = fenetre(x, .50, .51, .59, .60); return np.stack([b * np.maximum(lig, .22), b * (1 - lig) * marche(.62, .63, x) * (1 - cl), b * (1 - lig) * np.maximum(cl, re)], 1)


# =====================================================================================================================
class Bastidon(Coque2):
    """fourgonnette de livraison : haute, pare-chocs noirs, rail de porte coulissante, deux vantaux derrière, enjoliveurs, filets de livraison"""
    id = 'bastidon'; emp, porteAv, porteAr, L, l, h, rayon, voies = 2.70, 0.75, 0.70, 1.75, 4.15, 1.85, 0.308, (1.48, 1.50)
    yArche = .316; Rarche = (.360, .356); cible = 4300; fond_roue = .50; zones_doublure = ('caisse', 'cabine', 'panneau'); meta = dict(etrier=[.03, .03, .03])

    def dessiner(s):
        s.S = grille_dist(s.silhouette([(1.5, .205), (0, .185), (-1.5, .195), (-1.93, .215), (-2.065, .275), (-2.095, .40), (-2.090, .545), (-2.055, .70), (-2.005, .855), (-1.91, .965), (-1.68, 1.045), (-1.35, 1.100), (-1.0, 1.130), (0, 1.13), (1.95, 1.13), (2.02, 1.05), (2.035, .62), (2.048, .42), (1.99, .275), (1.82, .215)], s.z0, s.z1))
        s.H = grille_dist(s.silhouette([(1.5, .42), (0, .42), (-.7, .50), (-1.1, .85), (-1.52, 1.045), (-1.30, 1.205), (-1.04, 1.435), (-.80, 1.640), (-.60, 1.772), (-.32, 1.832), (.3, 1.850), (1.2, 1.848), (1.80, 1.835), (1.945, 1.805), (2.005, 1.70), (2.024, 1.3), (2.032, .9), (2.03, .52)], None, None, 1.85))
        zs = [-2.10, -1.82, -1.35, -.9, -.3, .5, 1.35, 1.75, 2.05]; ys = [.10, .26, .42, .58, .74, .90, 1.0, 1.1, 1.2]
        s.W = tables(zs, ys, [[.72, .785, .805, .800, .787, .768, .75, .73, .71], [.775, .832, .848, .847, .840, .826, .812, .792, .77], [.80, .850, .864, .867, .867, .861, .851, .834, .815], [.812, .855, .867, .869, .871, .870, .866, .856, .84], [.816, .857, .867, .869, .872, .874, .873, .868, .857], [.816, .857, .867, .870, .873, .875, .875, .872, .865], [.812, .853, .865, .868, .871, .873, .873, .871, .865], [.795, .843, .857, .861, .863, .864, .864, .862, .856], [.765, .818, .835, .840, .842, .843, .843, .841, .835]])
        s.G = tables([-1.35, -.9, -.5, 0, .8, 1.5, 2.0], [1.0, 1.15, 1.30, 1.45, 1.60, 1.72, 1.85], [[.80, .765, .73, .69, .65, .60, .52], [.846, .817, .788, .753, .713, .668, .58], [.862, .846, .822, .793, .758, .718, .63], [.868, .856, .840, .818, .789, .755, .675], [.870, .859, .845, .826, .802, .771, .695], [.868, .858, .845, .827, .804, .774, .70], [.848, .838, .826, .808, .786, .757, .685]])
        s.ligne = courbe([(-2.1, .86), (-1.6, .93), (-1.0, .985), (0, 1.02), (1.0, 1.035), (2.05, 1.04)]); s.PH = (.610, .762, .118, .098); s.FE = (.762, 1.010, .052, .185); s.boite_feu = (.68, .80, .86, 1.22)
        s.c_calandre = arrondi([(-.60, .700), (.445, .700), (.470, .755), (.445, .815), (-.60, .815)], .025); s.c_prise = arrondi([(-.5, .275), (.50, .275), (.545, .335), (.50, .405), (-.5, .405)], .03); s.c_plaque = arrondi([(-.5, .640), (.29, .640), (.315, .785), (-.5, .785)], .02)
        s.c_panneau = arrondi([(.34, 1.120), (1.78, 1.120), (1.78, 1.560), (.34, 1.560)], .06); J = s.joint
        J('cote', [(-.985, .345), (-1.025, .60), (-1.045, .90), (-1.100, 1.105)]); J('cote', [(-.985, .345), (.045, .345)], force=.9); J('cote', [(.050, .345), (.050, 1.0), (.045, 1.745)]); J('cote', [(-1.02, 1.21), (-.62, 1.655), (-.42, 1.735), (.045, 1.745)], force=.8); J('cote', [(.100, .345), (.100, 1.0), (.092, 1.725, 2), (.97, 1.735, 2), (.985, 1.0), (.975, .70, 2), (.92, .50), (.84, .345, 2), (.100, .345)], force=.9)
        J('dessus', [(0, -1.945), (.35, -1.925), (.60, -1.80), (.690, -1.55), (.735, -1.25)]); J('avant', [(0, .640), (.42, .640), (.50, .640), (.78, .640)]); J('cote', [(-1.95, .640), (-1.715, .640)], garde=lambda P: P[:, 0] > .77); J('arriere', [(0, .555), (0, 1.730)], force=1.2); J('arriere', [(0, .550), (.66, .550, 2), (.705, .60), (.705, 1.60), (.665, 1.725, 2), (0, 1.738)])
        s.contour('avant', s.oeil, s.PH[:2]); s.contour('arriere', s.feu_, s.FE[:2]); s.contour('cote', lambda P: galet(P, (1.62, .86, .062, .062), 4.0), (1.62, .86), force=.8)

    def oeil(s, P): return smax(galet(P, s.PH, 3.0, 0, 5), .95 * (P[:, 0] - s.PH[0] - .108 + .16 * (P[:, 1] - s.PH[1])), .02)

    def feu_(s, P): return galet(P, s.FE, 5.0, 0, 0)

    def ceinture(s, z): return np.interp(z, [-1.5, -1.0, 0, 2], [1.125, 1.140, 1.150, 1.150])

    def F(s, P):
        x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; x2 = x * x; fa, fr = marche(-1.0, -1.85, z), marche(1.6, 1.95, z); z1 = z - fa * (.12 * x2 + .36 * x2 * x2) + fr * (.03 * x2 + .06 * x2 * x2); y1 = y + .030 * x2 + .05 * x2 * x2 - .012 * marche(.44, .36, x) * fenetre(z, -1.95, -1.7, -1.35, -1.15); b = s.S(z1, y1); w = s.W(z, y) * .967
        ep = y - s.ligne(z); fl = fenetre(z, -1.95, -1.5, 1.7, 2.0); w = w - fl * .020 * (absr(ep, .012) + ep) - fl * .006 * bosse(ep + .030, .026); d = y - .585; w = w - fenetre(z, -1.0, -.85, .8, .98) * .010 * marche(.075, .06, np.abs(d)); ra, rr = s.rayon_arche(y, z)
        for r, R in ((ra, s.Rarche[0]), (rr, s.Rarche[1])): w = w + (.020 * marche(R + .075, R + .062, r)) * marche(.18, .28, y) * marche(.85, .76, y)
        w = w + .016 * marche(.632, .618, y) * np.maximum(marche(-1.55, -1.66, z) * marche(s.Rarche[0] + .02, s.Rarche[0] + .08, ra), marche(1.66, 1.76, z) * marche(s.Rarche[1] + .02, s.Rarche[1] + .08, rr)); f = smax(b, x - w, (.075 + .12 * marche(-1.55, -2.0, z) + .015 * marche(1.6, 1.95, z)) * marche(.10, .45, y) + .035)
        z2 = z - (.26 - .10 * marche(1.2, 1.75, y)) * x2 * marche(.0, -.7, z) + .035 * x2 * marche(1.6, 1.95, z); y2 = y + .040 * x2 + .06 * x2 * x2 - .007 * marche(.012, .0, np.abs(np.abs(x - .30) - .15) - .018) * fenetre(z, -.45, -.25, 1.6, 1.8); g = smax(s.H(z2, y2), x - s.G(z, y) * .967, .075); f = smin(f, g, .018)
        i = np.where((x > .6) & (y > 1.05) & (y < 1.62) & (z > .25) & (z < 1.85))[0]
        if len(i): f = f.copy(); f[i] += .011 * marche(.004, -.012, dist_poly(s.c_panneau, np.stack([z[i], y[i]], 1)))
        Q = np.stack([x, y], 1); i = np.where(z < -1.6)[0]
        if len(i): q = Q[i]; f = f.copy(); f[i] += .035 * marche(.004, -.012, dist_poly(s.c_calandre, q)) + .040 * marche(.004, -.014, dist_poly(s.c_prise, q)) - .022 * marche(.632, .612, q[:, 1]) * marche(.20, .28, q[:, 1])
        i = np.where(z > 1.7)[0]
        if len(i): q = Q[i]; f = f.copy(); f[i] += .014 * marche(.003, -.010, dist_poly(s.c_plaque, q)) - .034 * marche(.525, .505, q[:, 1]) * marche(.20, .28, q[:, 1])
        return s.creuser_roues(f, x, y, z, .008)

    def zones(s):
        xy = (0, 1); devant, derriere = (lambda P: Z(P) + 1.55), (lambda P: 1.75 - Z(P)); flanc = lambda P: .45 - X(P); ar = lambda P: np.minimum(np.hypot(Z(P) - s.ZA, Y(P) - s.yArche) - s.Rarche[0], np.hypot(Z(P) - s.ZR, Y(P) - s.yArche) - s.Rarche[1])
        pare = arrondi([(-.8, 1.158), (.62, 1.158), (.752, 1.185, .03), (.655, 1.640, .05), (.50, 1.695), (-.8, 1.712)], .06); lun = arrondi([(.045, 1.170), (.635, 1.170), (.610, 1.640), (.045, 1.655)], .045); v1 = arrondi([(-1.115, 1.160, .025), (-.005, 1.165, .025), (-.005, 1.660, .03), (-.46, 1.655, .05), (-.70, 1.560)], .06)
        bas = lambda P: Y(P) - np.interp(Z(P), [-2.1, -1.66, -1.62, 1.68, 1.72, 2.1], [.612, .612, .315, .315, .500, .500]); r = lambda P: np.maximum(ar(P) - .0012, Y(P) - .74)
        return [('bas', 'plastique', bas), ('arches', 'plastique', et(lambda P: ar(P) - .064, lambda P: Y(P) - .76)), ('dessous', 'dessous', lambda P: Y(P) - .215), ('liner', 'dessous', r), ('panneau', 'peinture', et(lambda P: dist_poly(s.c_panneau, P[:, [2, 1]]), flanc)), ('cabine', 'laque', et(lambda P: dist_poly(pare, P[:, [0, 1]]) - .028, lambda P: Z(P) + .30, lambda P: 1.135 - Y(P))), ('montant', 'laque', et(lambda P: dist_poly(v1, P[:, [2, 1]]) - .022, flanc)),
                ('pare', 'vitre', et(dans(pare, xy), lambda P: Z(P) + .30)), ('lunette', 'fumee', et(dans(lun, xy), lambda P: 1.70 - Z(P))), ('vit1', 'vitre', et(dans(v1, (2, 1)), flanc)), ('phare', 'glace', et(s.oeil, devant)), ('feu', 'feu', et(s.feu_, derriere)),
                ('prise', 'grille', et(lambda P: np.minimum(dist_poly(s.c_calandre, P[:, [0, 1]]), dist_poly(s.c_prise, P[:, [0, 1]])) + .003, devant)), ('plaqueAr', 'plastique', et(lambda P: dist_poly(s.c_plaque, P[:, [0, 1]]) + .002, derriere))]

    def inscription(s, carte, P, N):
        """livrée : trois vagues et un soleil, qui se lisent pareil des deux côtés"""
        if carte != 'cote': return np.zeros(len(P))
        z, y = P[:, 2], P[:, 1]; r = np.zeros(len(P))
        for k in range(3): yy = .700 + .075 * k + (.045 - .010 * k) * np.sin(z * 2.35 + .7 * k + .3); l = (.017 - .003 * k) * marche(1.98, 1.0, z) + .004; r = np.maximum(r, marche(l + .0012, l - .0012, np.abs(y - yy)) * marche(-.95 + .18 * k, -.70 + .18 * k, z))
        d = np.hypot(z - 1.06, y - 1.335); an = np.arctan2(y - 1.335, z - 1.06); r = np.maximum(r, marche(.0865, .0845, d)); ra = np.abs((an * 12 / (2 * np.pi)) % 1 - .5) * 2 * np.pi / 12 * d; r = np.maximum(r, marche(.0075, .0055, ra) * marche(.108, .110, d) * marche(.150, .148, d)); return r

    def eclats(s): return s.halos((.600, .772), (.645, .700), (.765, 1.09), (.765, .965), (.765, .875), trois=(1.768, 2.02), cla=(.690, .74), t=(.21, .11, .15))

    def optiques(s, ph):
        q = [cuvette(ph, (-.012, 0, .075), 'reflecteur', 'reflecteur', 'phare.creux', .86)]; p = s.sur('avant', [(.600, .772)])[0][0]; q.append(tour([(.074, -.002), (.070, .006), (.062, -.012), (.040, -.030), (.012, -.038)], 20, 'chrome', nom='projecteur').bouge(T3(*(p + np.array([0, 0, .040]))) @ R3((0, 1, 0), 90))); q.append(tour([(.014, -.012), (.013, .004), (.008, .012), (.0008, .015)], 10, 'projecteur', nom='projecteur').bouge(T3(*(p + np.array([0, 0, .052]))) @ R3((0, 1, 0), 90)))
        P, _ = s.sur('avant', np.stack([np.linspace(.515, .705, 9), np.full(9, .690)], 1)); q.append(tube(P + (0, 0, .024), .0075, 5, 'veilleuse', 'phare.anneau', haut=(0, 0, 1))); return q

    def accessoires(s):
        q = [retro(220, dim=(.088, .115, .052), bras=(-.075, -.075, -.01), mat='plastique', pied='plastique', cligno=True).bouge(T3(.985, 1.235, -1.020))]
        for (a, b, pc) in (((-.50, 1.165), (.10, 1.285), 'essuieG'), ((.06, 1.165), (.62, 1.265), 'essuieD')): q += essuie(s, 'avant', a, b, pc)
        q += [baguette_poignee(s, -.095, .945, .150, 'plastique'), baguette_poignee(s, .230, .945, .150, 'plastique')]; q.append(s.ligne_sur('cote', [(1.02, 1.062), (1.80, 1.062)], .024, .003, 'dessous', 'rail', .1)); q.append(s.ligne_sur('cote', [(-.94, .585), (.80, .585)], .070, .008, 'plastique', 'baguette', .25))
        for y in (.735, .778): x = np.linspace(0, .455, 6); P, N = s.sur('avant', np.stack([x, np.full(6, y)], 1)); q.append(tube(P + (0, 0, -.022), .0060, 5, 'chrome', 'barrette', bouts=False, plat=1.4))
        P, N = s.sur('arriere', [(.020, .890), (.020, 1.070)]); q.append(tube(P + N * .022, .0095, 6, 'plastique', 'poignee', miroir=False))
        for y in (.72, 1.45): P, N = s.sur('arriere', [(.700, y - .035), (.700, y + .035)]); q.append(tube(P + N * .010, .0125, 6, 'plastique', 'charniere'))
        q.append(s.ligne_sur('arriere', [(.52, .420), (.70, .420)], .030, .004, 'catadioptre', 'catadioptre')); q.append(s.ligne_sur('arriere', [(0, 1.768), (.15, 1.768)], .016, .006, 'feu', 'stop3')); q += essuie(s, 'arriere', (.10, 1.165), (.42, 1.215), 'caisse')
        q.append(tour([(0, 0), (.013, 0), (.011, .020), (.004, .026), (.0025, .26), (0, .265)], 7, 'plastique', nom='antenne', miroir=False).bouge(T3(0, 1.842, -.30) @ R3((1, 0, 0), 60) @ R3((0, 0, 1), 90))); q += s.plaques(.485, .712, .885, .985, la=.44, bav=.003); q[-1] = s.pose(s.r_insigne, s.repere('arriere', .34, .985, avance=.002), .066, 'inscription', 'insigne', rond=True); return q

    def interieur(s):
        q = s.habitacle(s.ceinture, -1.00, -1.34, .30, [(.42, .745, -.36, False)], (.42, .745, -.38, dict(habit='tissu', incl=14)), (-.42, 1.125, -.86, .195, 36), plancher=.40); y = np.array([.45, 1.0, 1.35, 1.60, 1.76]); w = np.array([.80, .84, .80, .73, .55]); q.append(nappe(np.stack([np.stack([np.zeros(5), y, np.full(5, .02)], 1), np.stack([w, y, np.full(5, .02)], 1)], 1), 'cabine', 'cloison', inverse=False)); c = q[-1]
        if c.N[:, 2].mean() > 0: c.T, c.N = c.T[:, ::-1], -c.N
        return q

    def roue(s):
        rj, l = .200, .170; d = l / 2; b = 8; th = math.pi / b
        def dessin(x, r, a):
            prof = d * .60 + .010 * marche(.06, .10, r) - .012 * marche(.14, .185, r); v = np.abs(x - prof) - .0045; v = smax(v, -(np.hypot((r - .142) / 1.35, r * (th - a)) - .0135), .005); v = smax(v, r - .186, .004); fo = smax(np.abs(x - d * .30) - .005, r - rj, .004); bo = smax(r - .036, np.abs(x - d * .62) - .012, .006); return smin(smin(v, fo, .002), bo, .004)
        return dict(dessin=dessin, branches=b, rj=rj, l=l, x=.45, n=1150, mat='jante', part1=.14, zones=[('jante2', lambda P: P[:, 0] - d * .42), ('laque', lambda P: np.maximum(np.hypot(P[:, 1], P[:, 2]) - .037, d * .64 - P[:, 0]))], disque=.120)

    def motif_feu(s, x, y):
        d = s.feu_(np.stack([x, y], 1)); b = marche(-.003, -.006, d); h = y - s.FE[1]; sep = lambda c: marche(.0015, .0035, np.abs(h - c)); st = marche(.012, .014, h); cl = fenetre(h, -.092, -.090, .010, .012); re = marche(-.094, -.096, h); return np.stack([b * st * .8 * marche(-.012, -.010, d) + b * st * marche(-.012, -.014, d) * .35, b * st * marche(-.013, -.015, d), b * np.maximum(cl, re) * .9], 1)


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


TOUTES = {c.id: c for c in (Pitchoun, Farandole, Girelle, Nacre, Bastidon)}


def fabriquer(s, h=0.007, cible=4300):
    """niveau 0 : tout"""
    s.atlas = s.cartes(); s.details(np.zeros((TAILLE, TAILLE, 3), np.uint8)); s.coque(h); q = s.reduire(cible, poids=getattr(s, 'poids', None)); dit('réduite', {k: len(v.T) for k, v in q.items()}); ph = q.pop('phare', None); lots = s.optiques(ph) + [ph] if ph is not None else []
    lots += list(q.values()) + s.accessoires() + s.interieur() + assembler_roues(s); lots += [s.doublure(s.zones_doublure, 260)] if s.zones_doublure else []; s.lots = lots; return lots


PART1 = {'conducteur': 0.45, 'siege': 0.35, 'volant': 0.3, 'phare.anneau': 0.3, 'projecteur': 0.4, 'phare.creux': 0.35, 'retro': 0.4, 'poignee': 0.25, 'baignoire': 0.5, 'planche': 0.4, 'insigne': 0.5, 'capote': 0.35, 'cadre': 0.4, 'calandre': 0.4}
SANS1 = ('jante', 'pneu', 'disque', 'etrier', 'fond', 'flou', 'balai', 'bras', 'antenne', 'doublure', 'phare.anneau', 'echappement', 'catadioptre', 'cadran', 'levier', 'colonne', 'retro.int', 'ailette', 'butoir', 'ouie', 'charniere', 'retro.pied', 'phare.ampoule', 'bouchon', 'jonc', 'lame', 'pare.dos')


def simplifie(s, n1=1150, n2=430, budget=5900, budget2=1180):
    """niveaux 1 (ombre portée, voisine) et 2 (au loin) ; chacun se resserre jusqu'à tenir son budget"""
    compte = lambda lots: sum(len(l.T) * (2 if l.miroir else 1) for l in lots)
    fine = s.brut; s.coque(0.024)                                       # une maille grossière suffit de loin, et n'a plus les replis fins où l'allègement s'accroche
    for essai in range(5):
        q = s.reduire(n1, accord=-0.3); fixe = list(q.values()) + assembler_roues(s, False) + ([s.doublure(s.zones_doublure, 90)] if s.zones_doublure else []); reste = [l for l in s.lots if l.nom not in q and l.nom not in SANS1]
        for k in (1.0, 0.8, 0.65, 0.5) + ((0.4,) if essai else ()):
            un = [l if len(l.T) < 14 else alleger(l, k * PART1.get(l.nom, 0.5), 6) for l in reste]; n = compte(fixe) + compte(un)
            if n <= budget: break
        dit('niveau 1', n, 'dont fixe', compte(fixe), 'serrage', k, 'caisse', n1)
        if n <= budget: break
        n1 = int(n1 * (0.92 - 0.6 * max(0.0, n - budget) / n))
    un += fixe; roues = []
    for i, (x, y, z) in enumerate(s.roues_xyz()):
        r = s.meta_roues; w = [tour([(r['jante'], s.voies[0] * 0 + 0.07), (r['pneu'], 0.055), (r['pneu'], -0.07)], 12, 'pneu', nom='pneu'), tour([(0.001, 0.045), (r['jante'], 0.068)], 12, 'jante', nom='jante')]
        for k, sens in zip(w, ((0, 1, 1), (1, 0, 0))):
            g = np.cross(k.V[k.T[:, 1]] - k.V[k.T[:, 0]], k.V[k.T[:, 2]] - k.V[k.T[:, 0]]); m = k.V[k.T].mean(1) * (0, 1, 1) + (1, 0, 0)
            if (g * m * sens).sum() < 0: k.T = k.T[:, ::-1]; k.N = -k.N if (k.N * (k.V * (0, 1, 1) + (1, 0, 0)) * sens).sum() < 0 else k.N
            k.bouge(T3(x, y, z)); k.piece = ('roueAv', 'roueAr')[i]; roues.append(k)
    for essai in range(6):
        deux = list(s.reduire(n2, fusion=s.fusion2, accord=-0.8 if essai < 2 else -0.98).values()) + roues; n = compte(deux); dit('niveau 2', n, 'caisse', n2)
        if n <= budget2: break
        n2 = int(n2 * 0.86)
    s.brut = fine
    for l in deux:
        if l.piece in ('roueAv', 'roueAr'): continue
        l.L[(l.L == M['vitre']) | (l.L == M['fumee'])] = M['laque']; l.L[l.L == M['glace']] = M['reflecteur']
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
