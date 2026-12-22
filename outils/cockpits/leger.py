"""
Ciel d’Azur — poste « leger » : la Cigale, monomoteur école à aile haute (deux places de front, banquette).

Repère : axe de l’avion, hauteur d’œil. L’œil du pilote est à (−0,28 ; 0 ; 0) ; dans le repère de l’avion il se place en (−0,28 ; 0,53 ; 0,10).
Au-delà du pare-brise et des portes, capot, hélice, ailes et haubans viennent du modèle extérieur (avion-modeles.js).
"""
from legers import *

OEIL = (-0.28, 0.0, 0.0)
matieres_communes()
matiere('tableau', (96, 95, 92), 'Plastic012A', 0.13, 0.34, (0.60, 0.20), 0.00016, usure=((156, 152, 142), 0.75), sale=0.35)      # planche : peinture craquelée gris ardoise
matiere('instrument', (58, 60, 62), 'Plastic012A', 0.12, 0.32, (0.52, 0.22), 0.00012, usure=((132, 130, 124), 0.65))
matiere('lunette', (30, 31, 32), 'Plastic013A', 0.10, 0.35, (0.38, 0.20), 0.00004, usure=((104, 102, 98), 0.55))
matiere('cuirbrun', (68, 45, 33), 'Leather037', 0.17, 0.46, (0.58, 0.22), 0.00024, usure=((146, 102, 70), 0.62), sale=0.4, alea=0.07)      # cuir patiné du bourrelet, des accoudoirs
matiere('casquette', (36, 35, 35), 'Fabric034', 0.20, 0.45, (0.95, 0.08), 0.00020, sale=0.4, alea=0.06)
matiere('plafond', (172, 166, 152), 'Fabric034', 0.16, 0.30, (0.95, 0.06), 0.00035, sale=0.3, alea=0.02)                           # feutrine crème du ciel de cabine
matiere('garni', (150, 142, 125), 'Leather026', 0.20, 0.14, (0.66, 0.10), 0.00010, usure=((180, 171, 152), 0.35), sale=0.4, alea=0.018)       # simili beige des portes
matiere('garni2', (118, 111, 100), 'Plastic012A', 0.20, 0.28, (0.62, 0.2), 0.00020, usure=((146, 138, 125), 0.30), sale=0.4)
matiere('siege', (92, 98, 104), 'Fabric066', 0.095, 1.25, (0.92, 0.10), 0.00045, usure=((128, 130, 130), 0.25), sale=0.35, alea=0.025)
matiere('sangle', (52, 54, 58), 'Fabric061', 0.05, 0.9, (0.85, 0.15), 0.0004, usure=((96, 96, 94), 0.4))
matiere('plancher', (58, 56, 54), 'Carpet012', 0.22, 1.1, (0.97, 0.1), 0.0020, sale=0.6, alea=0.08)
matiere('peint', (206, 206, 200), 'Plastic018B', 0.30, 0.25, (0.38, 0.2), 0.00004, usure=((150, 152, 152), 0.5))

P = Poste('leger', dens=800, larg_lum=1024, haut_lum=1024)
pieces_communes(P); moules_legers(P)
P.meta['force_lampe'] = {1: 11.0, 2: 7.0}

# ===================================================================== 1. coque : parois, vitrages, plafond
NIV = [(-1.07, 0.40), (-0.95, 0.475), (-0.75, 0.528), (-0.45, 0.548), (-0.28, 0.545), (-0.05, 0.530), (0.10, 0.514), (0.165, 0.500), (0.205, 0.45)]


def demi(y, z): return float(np.interp(y, [a for a, _ in NIV], [b for _, b in NIV]) * np.interp(z, [-1.0, -0.80, -0.60, 0.5, 1.05], [0.90, 0.970, 1.0, 1.0, 0.93]))


def mur(s, z, y, e=0.0): return np.array([s * (demi(y, z) + e), y, z])


# pare-brise : bord bas (il suit le dos du capot), bord haut (bord d’attaque)
BAS = [np.array(q) for q in ((0, -0.183, -0.965), (0.20, -0.192, -0.960), (0.36, -0.222, -0.935), (0.475, -0.268, -0.880), (0.530, -0.312, -0.800))]
HAUT = [np.array(q) for q in ((0, 0.236, -0.500), (0.20, 0.235, -0.498), (0.36, 0.229, -0.490), (0.455, 0.213, -0.472), (0.498, 0.180, -0.448))]
PORTE = [(-0.732, -0.284), (0.215, -0.294), (0.190, 0.124), (-0.424, 0.142)]          # jour de la fenêtre de porte, (z, y)
ARRIERE = [(0.375, -0.255), (0.905, -0.215), (0.800, 0.100), (0.375, 0.118)]


def arc_sym(C, n):
    d = [c * (-1, 1, 1) for c in C[:0:-1]] + list(C); return lisse(d, n)


def rayon_vers(c, d, poly):
    """point du polygone dans la direction d depuis c"""
    b = None
    for a, e in zip(poly, np.roll(poly, -1, 0)):
        u = e - a; det = d[0] * -u[1] + d[1] * u[0]
        if abs(det) < 1e-12: continue
        w = a - c; t = (w[0] * -u[1] + w[1] * u[0]) / det; k = (d[0] * w[1] - d[1] * w[0]) / det
        if t > 0 and -1e-6 <= k <= 1 + 1e-6 and (b is None or t < b): b = t
    return c + d * b


def coins_ronds(trou, r, n=5, m=4):
    """contour à coins ronds et côtés recoupés : les coins gardent tous leurs points"""
    a = arrondir(trou, r, n); k = len(a) // len(trou); o = []
    for i in range(len(trou)):
        c = a[i * k:(i + 1) * k]; q = a[((i + 1) * k) % len(a)]; o += list(c) + [c[-1] + (q - c[-1]) * t / m for t in range(1, m)]
    return np.array(o)


def cadre_fenetre(s, trou, dehors, n=5, r=0.055):
    """paroi percée : le jour, son bourrelet, le joint noir contre la glace"""
    h = coins_ronds(trou, r, n); c = h.mean(0); D = np.asarray(dehors, float); o = np.array([rayon_vers(c, p - c, D) for p in h])
    for q in D: o[np.argmin(np.linalg.norm(o - q, axis=1))] = q          # les coins de la paroi restent vifs
    f = lambda k, e: [mur(s, *(c + (p - c) * k(np.linalg.norm(p - c))), e) for p in h]; g = lambda d: (lambda L: 1 + d / L); M = Maille()
    M.anneaux([[mur(s, *p) for p in o], f(g(0.024), 0.0)], 'garni', 'b', dens=0.7, lum=0.9)
    M.anneaux([f(g(0.024), 0.0), f(g(0.020), -0.0070), f(g(0.008), -0.0080), f(g(0.0), -0.0010), f(g(-0.002), 0.012)], 'garni2', 'bbbb', dens=0.8, lum=0.9, use=[0.2, 0.7, 0.6, 0])
    M.anneaux([f(g(-0.002), 0.012), f(g(-0.010), 0.013), f(g(-0.013), 0.018)], 'joint', 'bb', dens=0.6, lum=0.7)
    return M


def coque():
    for s, g in ((-1, 'G'), (1, 'D')):
        av = [(p[2], p[1]) for p in lisse([BAS[-1], (BAS[-1] + HAUT[-1]) / 2 + (0, 0, 0.004), HAUT[-1]], 5)]; av[-1] = (av[-1][0] + 0.004, 0.178)
        M = cadre_fenetre(s, PORTE, [av[0], (-0.800, -0.350), (0.300, -0.350), (0.300, 0.176), av[-1]]); P.fixe('porte_haut' + g, M)
        M = cadre_fenetre(s, ARRIERE, [(0.300, -0.350), (1.03, -0.350), (1.03, 0.160), (0.300, 0.176)], 4, 0.05); P.fixe('arriere_haut' + g, M)
        P.vitre(g + '1', [mur(s, *q, 0.016) for q in ((-0.762, -0.309), (0.240, -0.318), (0.210, 0.148), (-0.440, 0.166))], g)
        P.vitre(g + '2', [mur(s, *q, 0.016) for q in ((0.350, -0.280), (0.930, -0.240), (0.820, 0.124), (0.350, 0.142))], g)
        # bas de paroi : joue, porte, arrière
        for nom, z0, z1, n, mat, ys in (('joue', -0.985, -0.640, 4, 'garni2', (-0.335, -0.45, -0.60, -0.755)), ('porte_bas', -0.640, 0.300, 7, 'garni', (-0.335, -0.45, -0.60, -0.755)), ('arriere_bas', 0.300, 1.02, 5, 'garni', (-0.335, -0.45, -0.60, -0.755)), ('plinthe', -0.985, 1.02, 9, 'plancher', (-0.750, -0.90, -1.07))):
            M = Maille(); G = [[mur(s, z, y, 0.0012) for z in np.linspace(z0, z1, n)] for y in ys]
            if nom == 'joue': G.insert(0, [np.array((s * a, y, z)) for a, y, z in ((0.440, -0.275, -0.915), (0.502, -0.296, -0.850), (0.5345, -0.318, -0.790), (0.547, -0.331, -0.640))])
            M.nappe(G, mat, dens=0.55, lum=0.8); P.fixe(nom + g, M)
    # plafond : feutrine tendue d’un bord à l’autre
    xs = np.array([-0.500, -0.478, -0.430, -0.355, -0.250, -0.125, 0, 0.125, 0.250, 0.355, 0.430, 0.478, 0.500]); ye = np.array([0.172, 0.196, 0.216, 0.229, 0.237, 0.241, 0.243, 0.241, 0.237, 0.229, 0.216, 0.196, 0.172]); av = arc_sym(HAUT, 41)
    G = [[(np.interp(x, av[:, 0], av[:, 0]), np.interp(x, av[:, 0], av[:, 1]), np.interp(x, av[:, 0], av[:, 2])) for x in xs]]
    for z, b in ((-0.36, 0), (-0.12, 0), (0.15, 0), (0.45, -0.004), (0.75, -0.014), (1.02, -0.030)): k = np.interp(z, [0.5, 1.05], [1, 0.93]); G.append([(x * k, y + b * (1 if abs(x) < 0.45 else 0.7), z) for x, y in zip(xs, ye)])
    M = Maille(); M.nappe(G, 'plafond', dens=0.6, lum=0.9); P.fixe('plafond', M)
    # baguette du haut de pare-brise, joints de glace
    h = arc_sym(HAUT, 25); b = arc_sym(BAS, 31); M = Maille(); M.tube(h + (0, -0.004, 0.012), 0.011, 0.015, 8, 'garni2', Y, dens=0.6, lum=0.8); P.fixe('baguette', M)
    M = Maille(); M.tube(h + (0, -0.006, -0.006), 0.006, 0.006, 6, 'joint', Y, False, dens=0.4, lum=0.5)
    for s in (-1, 1): M.tube([(p * (s, 1, 1)) + (0, 0, -0.004) for p in lisse([BAS[-1], (BAS[-1] + HAUT[-1]) / 2 + (0, 0, 0.004), HAUT[-1]], 7)], 0.008, 0.008, 6, 'joint', X, False, dens=0.4, lum=0.5)
    M.tube(b + (0, 0.002, 0.004), 0.007, 0.006, 6, 'joint', Y, False, dens=0.4, lum=0.5); P.fixe('joints_glace', M)
    # habillage du montant avant : bande gaufrée entre pare-brise et porte
    c = lambda i, s: BAS[i] * (s, 1, 1); d = lambda i, s: HAUT[i] * (s, 1, 1)
    P.vitre('F', [c(2, -1), c(2, 1), d(2, 1), d(2, -1)], 'F')
    for s, g in ((-1, 'g'), (1, 'd')): P.vitre('F' + g, [BAS[1] * (s, 1, 1), BAS[4] * (s, 1, 1) + (s * 0.006, -0.01, 0), HAUT[4] * (s, 1, 1) + (s * 0.006, 0.01, 0), HAUT[1] * (s, 1, 1)], 'F')
    # cloison arrière et lunette
    M = Maille(); trou = arrondir([(-0.33, -0.10), (0.33, -0.10), (0.28, 0.115), (-0.28, 0.115)], 0.045, 3); n = 32; h = reechantillonner(trou, n); q = [mur(-1, 1.02, y)[:2] for y in (-1.07, -0.75, -0.335, -0.05, 0.15)]; D = np.array(q + [(-0.36, 0.212), (0, 0.213), (0.36, 0.212)] + [(-x, y) for x, y in q[::-1]])
    ce = np.array((0, 0.0)); o = np.array([rayon_vers(ce, p - ce, D) for p in h])
    for w in D: o[np.argmin(np.linalg.norm(o - w, axis=1))] = w
    f = lambda q, z: np.column_stack([q, np.full(len(q), z)]); M.anneaux([f(o, 1.02), f(h * 1.05, 1.02), f(h * 1.03, 1.012), f(h, 1.022), f(h * 0.985, 1.035)], 'garni', 'pbbb', dens=0.35, lum=0.6, mats=['plafond', 'garni2', 'garni2', 'joint']); P.fixe('cloison', M)
    P.vitre('A', [(-0.35, -0.115, 1.04), (0.35, -0.115, 1.04), (0.30, 0.125, 1.04), (-0.30, 0.125, 1.04)], 'D')


coque()


# ===================================================================== 2. casquette et bourrelet
def y_levre(x): return -0.158 - 0.062 * (np.abs(x) / 0.53) ** 3.2


XC = np.linspace(-0.547, 0.547, 23); BASC = arc_sym(BAS, 61)


def casquette():
    M = Maille(); G = []
    for k in (0, 0.25, 0.55, 0.85, 1.0):
        l = []
        for x in XC:
            a = np.array((x, y_levre(x) - 0.0025, -0.617)); xb = x * 0.995; b = np.array((xb, np.interp(xb, BASC[:, 0], BASC[:, 1]) + 0.004, np.interp(xb, BASC[:, 0], BASC[:, 2]) + 0.004)); p = a + (b - a) * k; p[1] += 0.010 * math.sin(k * math.pi) * (1 - (abs(x) / 0.53) ** 4); l.append(p)
        G.append(l)
    M.nappe(G, 'casquette', dens=0.75, lum=1.0)
    P.fixe('casquette', M)
    # bourrelet de cuir : profil rond, retour sous la lèvre
    pr = [(-0.668, -0.027), (-0.645, -0.030), (-0.618, -0.031), (-0.601, -0.026), (-0.593, -0.016), (-0.594, -0.006), (-0.601, 0.0005), (-0.611, 0.0025), (-0.622, -0.0005)]
    M = Maille(); M.nappe([[(x, y_levre(x) + dy, z) for x in XC] for z, dy in pr], 'cuirbrun', dens=1.15, lum=1.1, use=0.0); M.us = [0.55 if 4 * 22 <= i < 7 * 22 else 0.15 for i in range(len(M.us))]
    L = float(np.sum(np.linalg.norm(np.diff([(x, y_levre(x)) for x in XC], axis=0), axis=1)))
    def coud(d):
        for v in (0.0300, 0.0820): d.couture([(0.004, v), (L - 0.004, v)], 0.0052, (196, 170, 132), 0.0011)
        for u in (0.225, 0.500, 0.862): d.ligne([(u, 0.0), (u, 0.12)], 0.0012, (30, 18, 12), creux=-0.0006); d.couture([(u + 0.004, 0.004), (u + 0.004, 0.11)], 0.0050, (196, 170, 132), 0.0010); d.couture([(u - 0.004, 0.004), (u - 0.004, 0.11)], 0.0050, (196, 170, 132), 0.0010)
        r = d.r
        for _ in range(70): u, v = r.random() * L, 0.03 + r.random() * 0.055; a = r.random() * 3.1; e = 0.004 + 0.012 * r.random(); d.ligne([(u, v), (u + math.cos(a) * e, v + math.sin(a) * e * 0.4)], 0.00035, (168, 126, 92, 70))
    P.fixe('bourrelet', M, None, coud)


casquette()

# ===================================================================== 3. planche de bord
PLA = repere((0, -0.335, -0.650), X, (0, math.cos(rad(9)), -math.sin(rad(9))))
def ploc(y): return (y + 0.335) / math.cos(rad(9))                                    # hauteur du poste → hauteur dans la planche
GRIS = (214, 216, 212)


def fac(nom, l, h, x, y, rep=PLA, mat='instrument', ep=0.0032, z=0.0, peint=None, fix=True, dens=1.0, r=0.004, lum=1.15):
    M = Maille(); M.plaque(contour(l, h, r, 2), ep, mat, 0.0009, dens=dens, lum=lum); m = P.fixe('fac_' + nom, M, rep @ T(x, y, z), peint) @ T(0, 0, ep)
    if fix:
        for a in (-1, 1):
            for b in (-1, 1): P.pose('fixation', m @ T(a * (l / 2 - 0.0062), b * (h / 2 - 0.0062), 0) @ E(0.8, 0.8, 1))
    return m


def gratte(d, n=60, l=0.02, coul=(150, 148, 140)):
    """fines rayures de service"""
    r = d.r; w, h = d.b - d.a
    for _ in range(n): x, y, a, e = d.a[0] + r.random() * w, d.a[1] + r.random() * h, r.random() * 3.14, l * (0.2 + r.random()); d.ligne([(x, y), (x + math.cos(a) * e, y + math.sin(a) * e)], 0.00032, coul + (60,))


def planche():
    xs = np.linspace(-0.525, 0.525, 21); ht = [ploc(y_levre(x) - 0.030) for x in xs]; co = [(-0.528, -0.168), (0.528, -0.168)] + [(x, h) for x, h in zip(xs[::-1], ht[::-1])]
    def f(d):
        gratte(d, 120, 0.03, (170, 166, 156))
        for x in (-0.026, 0.142): d.rainure([(x, -0.17), (x, 0.17)], 0.0012, 0.0006)
    M = Maille(); M.plaque(co, 0.004, 'tableau', 0.0010, z0=-0.004, dens=0.75); P.fixe('planche', M, PLA, f)
    # --- instruments de vol
    ox, oy = 0.2665, -0.0305; r1, r2 = 0.0835, -0.0135; M = Maille(); M.plaque(arrondir([(-0.236, -0.116), (0.236, -0.116), (0.236, 0.116), (-0.128, 0.116), (-0.236, 0.078)], 0.004, 2), 0.0032, 'instrument', 0.0009, dens=1.0, lum=1.15); v = P.fixe('fac_vol', M, PLA @ T(-0.2665, 0.0305, 0), lambda d: gratte(d, 90)) @ T(0, 0, 0.0032)      # coin haut gauche coupé : il suit la lèvre
    for x, y in ((-0.2298, -0.1098), (0.2298, -0.1098), (0.2298, 0.1098), (-0.2298, 0.0700)): P.pose('fixation', v @ T(x, y, 0) @ E(0.8, 0.8, 1))
    for nom, x, y, t in (('cadran_vitesse', -0.377, r1, None), ('cadran_horizon', -0.282, r1, None), ('cadran_alti', -0.187, r1, None), ('cadran_virage', -0.377, r2, None), ('cadran_cap', -0.282, r2, None), ('cadran_vario', -0.187, r2, None), ('cadran_ils', -0.090, r1, None), ('cadran_tours', -0.090, r2, None)):
        cadran_creux(P, v, nom, x + ox, y + oy, 0.0785)
    for nom, y in (('cadran_depression', 0.0790), ('cadran_essence', 0.0270), ('cadran_huile', -0.0250)): cadran_creux(P, v, nom, -0.466 + ox, y + oy, 0.0475, 0.0070, 22)
    for k, x in ((0, -0.377), (1, -0.282), (2, -0.187)):      # boutons de calage sous les cadrans
        if k == 0: continue
        q = v @ T(x + ox - 0.036, (r1 if k == 2 else r2) + oy - 0.041, 0); P.pose('rheostat', q @ E(0.62, 0.62, 0.7))
    P.pose('rheostat', v @ T(-0.090 + ox - 0.036, r1 + oy - 0.041, 0) @ E(0.62, 0.62, 0.7)); P.texte(v, 'OBS', -0.090 + ox - 0.020, r1 + oy - 0.0445, 0.0022)
    q = v @ T(-0.466 + ox, -0.0640 + oy, 0); P.pose('collier', q @ E(0.72, 0.72, 0.8)); P.pose('bouton_rond', q @ T(0, 0, 0.004) @ E(1.7, 1.7, 1.6), P.piece('demarreur', 'trans', q, (0, 0, -1), (0, 0, 0), 0, 0.003, 'moteur1.demarrage', None, pos=0)); P.texte(q, 'DÉMARREUR', 0, -0.0150, 0.0024)
    # --- radios
    def tole(d): gratte(d, 40)
    rx = 0.058
    a = fac('voyants', 0.160, 0.026, rx, 0.1330, r=0.003)
    for k, (n, t, c) in enumerate((('voyant.decrochage', 'DÉCROCH.', (255, 60, 40)), ('voyant.essence', 'ESSENCE', (255, 165, 40)), ('voyant.huile', 'HUILE', (255, 60, 40)), ('voyant.batterie', 'CHARGE', (255, 165, 40)))): voyant_rond(P, a, n, -0.060 + k * 0.032, 0.0040, c, t, 0.0023, -0.0112)
    q = a @ T(0.0640, 0.0040, 0); P.pose('bouton_rond', q @ E(1.2, 1.2, 1.2), P.piece('acquit', 'trans', q, (0, 0, -1), (0, 0, 0), 0, 0.0025, 'alarme.acquit', None, pos=0)); P.texte(q, 'ACQUIT', 0, -0.0112, 0.0023)
    b = fac('audio', 0.160, 0.030, rx, 0.1035, peint=tole)
    for k, t in enumerate(('COM 1', 'COM 2', 'NAV 1', 'NAV 2', 'HP', 'CASQUE')): q = b @ T(-0.052 + k * 0.0165, -0.0025, 0); P.pose('touche', q @ E(1.0, 0.9, 1)); P.texte(q, t, 0, 0.0085, 0.0019)
    molette(P, b, 'audio.vol', 0.060, 0.0, 'rheostat'); P.texte(b, 'INTERPHONE', 0.060, 0.0115, 0.0018)
    for i, y in ((1, 0.0590), (2, 0.0030)):
        c = fac('navcom%d' % i, 0.160, 0.0530, rx, y, peint=tole, dens=1.1); g = c @ T(0, 0.0065, 0)
        M = Maille(); M.cadre(contour(0.1310, 0.0305, 0.002, 1), contour(0.1250, 0.0250, 0.001, 1), 0.0030, 0.0022, 'noir', 0.0008, biseau=0.0010); P.moules.setdefault('cadre_navcom', M); P.pose('cadre_navcom', g @ T(0, 0.0020, 0)); P.ecran('navcom%d' % i, g, 0.1250, 0.0250, z=0.0010 ) ; P.ecrans[-1]['m'] = P.ecrans[-1]['m'] @ T(0, 0.0020, 0)
        for x, n in ((-0.058, 'com'), (0.058, 'nav')): molette(P, c, '%s%d.freq' % (n, i), x, -0.0165, 'molette_double')
        for k, t in enumerate(('C', '<>', 'ID', '<>', 'T')): q = c @ T(-0.028 + k * 0.014, -0.0170, 0); P.pose('touche', q @ E(0.86, 0.80, 1)); P.texte(q, t, 0, 0, 0.0024, z=0.0034)
    t = fac('transpondeur', 0.160, 0.0360, rx, -0.0435, peint=tole); P.ecran('transpondeur', t, 0.066, 0.0165, z=0.0008); P.ecrans[-1]['m'] = P.ecrans[-1]['m'] @ T(-0.012, 0.0060, 0)
    for k in range(8): q = t @ T(-0.0365 + k * 0.0092, -0.0110, 0); P.pose('touche', q @ E(0.62, 0.72, 0.8)); P.texte(q, str(k), 0, 0, 0.0030, z=0.0028)
    selecteur(P, t, 'transp', 0.058, -0.0010, ('', 'VEILLE', 'ON', 'ALT'), None, True, 3, 34, 0.0125, 0.0018); P.pose('bouton_rond', t @ T(-0.066, 0.0055, 0)); P.texte(t, 'IDENT', -0.066, -0.0035, 0.0019)
    P.texte(t, 'TRANSPONDEUR', -0.012, 0.0158, 0.0018)
    # --- côté passager : plaque d’immatriculation, instruments de servitude, boîte à gants, disjoncteurs
    dx = 0.325
    M = Maille(); M.plaque(contour(0.105, 0.022, 0.002, 1), 0.0012, 'alu', 0.0004); q = P.fixe('plaque_immat', M, PLA @ T(dx + 0.095, 0.092, 0), lambda d: gratte(d, 40, 0.01, (90, 90, 92))); P.texte(q, 'GG-CIG', 0, 0, 0.0100, (30, 31, 34), z=0.0016, gras=700, lum=0)
    for nom, x in (('cadran_montre', 0.183), ('cadran_ampere', 0.247)): cadran_creux(P, PLA, nom, x, 0.090, 0.0475, 0.0070, 22)
    h = fac('compteur', 0.060, 0.030, 0.315, 0.0905, r=0.003); P.ecran('horametre', h, 0.040, 0.0110, z=0.0008, passif=True); P.texte(h, 'HEURES', 0, 0.0095, 0.0022)
    M = Maille(); M.plaque(contour(0.300, 0.108, 0.010, 3), 0.0060, 'garni2', 0.0018, dens=0.9); q = P.fixe('boite_gants', M, PLA @ T(dx + 0.004, 0.0000, 0), lambda d: [d.couture(contour(0.284, 0.092, 0.006, 3).tolist() + [contour(0.284, 0.092, 0.006, 3)[0].tolist()], 0.0052, (206, 196, 172)), gratte(d, 50, 0.02, (190, 180, 160))]) @ T(0, 0, 0.006)
    M = Maille(); M.tour([(0.0125, 0), (0.0122, 0.003), (0.009, 0.0045)], 14, 'chrome', use=[0.3, 0.5]); M.boite((0, 0, 0.006), (0.0036, 0.017, 0.006), 'chrome', 0.0010); P.moule('serrure', M); P.pose('serrure', q @ T(0, 0.036, 0)); P.texte(q, 'CARTES ET CARNET DE ROUTE', 0, -0.036, 0.0044, (52, 46, 38), lum=0)
    e = fac('disj', 0.330, 0.058, dx + 0.004, -0.1020, peint=lambda d: [gratte(d, 50), d.rainure([(-0.160, 0.0), (0.160, 0.0)], 0.0008, 0.0003)])
    xs = [-0.148 + 0.0225 * i for i in range(3)] + [0.004 + 0.0240 * i for i in range(7)]          # la place du volant de droite reste libre
    for y, noms in ((0.0090, ('BATT', 'ALT', 'RADIO 1', 'RADIO 2', 'TRANSP', 'PHARE', 'FEUX', 'POMPE', 'VOLETS', 'SONDE')), (-0.0190, ('INSTR', 'DÉM', 'HORIZON', 'BALISE', 'PRISE', 'CABINE', 'INTERPH', 'ILS', 'RÉCH', 'LIBRE'))):
        for x, n in zip(xs, noms): q = e @ T(x, y, 0); P.pose('disjoncteur', q); P.texte(q, n, 0, 0.0095, 0.0022)


def commandes_moteur():
    """bas de planche : contact, interrupteurs, tirettes, volets, frein"""
    b = fac('bas', 0.300, 0.056, -0.3525, -0.1210, peint=lambda d: gratte(d, 60)); ox = 0.3525
    cle_contact(P, b, -0.470 + ox, 0.0040)
    for x, n, c, t, p, ro in ((-0.4370, 'sw.batt', 'batterie', 'BATT.', 1, True), (-0.4175, 'sw.alt', 'generatrice1', 'ALTERN.', 1, True), (-0.3960, 'sw.pompe', 'pompe.secours', 'POMPE', 0, False), (-0.3765, 'sw.sonde', 'degivrage.sondes', 'SONDE', 0, False), (-0.3570, 'sw.phare', None, 'PHARE', 0, False), (-0.3375, 'sw.feux', None, 'FEUX', 1, False), (-0.2370, 'sw.delest', 'delestage', 'DÉLEST.', 0, False), (-0.2170, 'sw.detresse', 'detresse', 'DÉTRESSE', 0, True)): large(P, b, n, x + ox, 0.0055, t, c, p, ro, 0.0021)
    m = fac('moteur', 0.300, 0.064, 0.058 - 0.004, -0.1070, peint=lambda d: gratte(d, 60))
    for x, n, mo, piece, t in ((-0.112, 'rechauffe', 'tirette_noire', dict(cle='rechauffe', tirette=1, de=0.0, a=0.034, pos=0), 'RÉCHAUFFE|CARBURATEUR'), (-0.048, 'gaz1.1', 'tirette_gaz', dict(cle='moteur1.gaz', de=0.062, a=0.0, pos=0.5), 'GAZ|POUSSER = PLEIN'), (0.018, 'melange', 'tirette_melange', dict(cle='moteur1.robinet', tirette=1, de=0.055, a=0.0, pos=1), 'MÉLANGE|TIRER = ÉTOUFFOIR')):
        q = m @ T(x, 0.0050, 0); P.pose('collier', q); P.pose(mo, q, P.piece(n, 'trans', q, Z, (0, 0, 0), **piece))
        for k, l in enumerate(t.split('|')): P.texte(q, l, 0, -0.0250 - k * 0.0038, 0.0028 if k == 0 else 0.0018)
    # volets : palette en forme d’aile dans une coulisse crantée
    q = m @ T(0.082, 0.0035, 0); M = Maille(); M.cadre(contour(0.022, 0.052, 0.003, 1), contour(0.008, 0.042, 0.002, 1), 0.0030, 0.0028, 'noir', 0.0008); P.moule('coulisse', M); P.pose('coulisse', q)
    M = Maille(); M.tube([(0, 0, 0), (0, 0, 0.022)], 0.0028, 0.0028, 6, 'chrome', Y, False, dens=0.5); M.boite((0, 0, 0.026), (0.036, 0.0110, 0.0085), 'ivoire', 0.0030, rayon=0.004, n=2); P.moule('palette_volets', M); P.pose('palette_volets', q @ T(0, 0.0180, 0), P.piece('volets', 'trans', q, (0, -1, 0), de=0, a=0.036, pos=0))
    for k, t in enumerate(('0°', '10°', '20°', '30°')): P.texte(q, t, 0.0200, 0.0180 - k * 0.0120, 0.0028)
    P.texte(q, 'VOLETS', 0, 0.0300, 0.0025)
    # bord bas rembourré, frein de parc
    M = Maille(); M.tube([(x, -0.500 - 0.004 * math.cos(x * 5), -0.640) for x in np.linspace(-0.525, 0.525, 13)], 0.016, 0.020, 8, 'cuirbrun', Y, dens=0.8, lum=0.7); P.fixe('bas_planche', M)
    M = Maille(); M.tube([(0, 0, -0.03), (0, 0, 0.030)], 0.005, 0.005, 7, 'chrome', Y, False, dens=0.5); M.tube([(-0.030, 0, 0.034), (0.030, 0, 0.034)], 0.0075, 0.0075, 8, 'noir', Y, dens=0.8); P.moule('frein', M)
    q = repere((-0.455, -0.552, -0.625), X, (0, 1, 0.2)); P.pose('frein', q, P.piece('frein.parc', 'trans', q, Z, de=0, a=0.045, pos=0)); P.pose('collier', q @ E(0.8, 0.8, 1)); P.texte(q, 'FREIN DE PARC', 0.0, 0.0150, 0.0032, z=0.001)


planche(); commandes_moteur()
lampe_rampe(P, 'rampe', 0.46, 0.005, 0.010)
for x in (-0.262, 0.262): P.pose('rampe', T(x, -0.1995, -0.640) @ R(Z, -5.5 if x > 0 else 5.5))


# ===================================================================== 4. volants, palonniers, pylône
def volants():
    M = Maille(); M.boite((0, 0, 0), (0.088, 0.066, 0.040), 'noir', 0.008, rayon=0.018, n=3, dens=1.0); M.tour([(0.0235, 0.018), (0.0230, 0.0225), (0.0205, 0.0235)], 22, 'chrome', use=[0.3, 0.5], tete=False); M.tour([(0.0205, 0.0215), (0.0190, 0.0240), (0.0100, 0.0258)], 22, 'noir', use=[0.1, 0.4])
    for s in (-1, 1):
        L = lisse([(s * 0.034, -0.006, 0.0), (s * 0.075, -0.012, 0.003), (s * 0.115, -0.006, 0.007), (s * 0.140, 0.020, 0.012), (s * 0.150, 0.060, 0.014), (s * 0.144, 0.100, 0.009), (s * 0.132, 0.122, 0.002)], 13)
        M.tube(L[:6], np.linspace(0.0115, 0.0130, 6), np.linspace(0.0135, 0.0150, 6), 9, 'noir', Z, dens=0.9)
        G = np.concatenate([L[4:], [L[-1] + (L[-1] - L[-2]) * k for k in (0.16, 0.27, 0.33)]]); M.tube(G, [0.0142, 0.0152, 0.0158, 0.0162, 0.0162, 0.0160, 0.0157, 0.0154, 0.0150, 0.0138, 0.0108, 0.0055], [0.0160, 0.0172, 0.0182, 0.0188, 0.0190, 0.0186, 0.0181, 0.0177, 0.0172, 0.0158, 0.0124, 0.0062], 11, 'cuirbrun', Z, dens=1.1)
        M.tour([(0.0165, 0.0), (0.0170, 0.004), (0.0165, 0.008)], 10, 'alu', use=[0.5, 0.5]) if False else None
    M.boite((-0.133, 0.117, 0.0165), (0.012, 0.014, 0.008), 'rouge', 0.002, '-z'); P.moule('volant', M)
    M = Maille(); M.tour([(0.0130, -0.32), (0.0130, -0.018)], 12, 'chrome', tete=False, dens=0.6); P.moule('axe_volant', M)
    M = Maille(); M.tour([(0.034, 0), (0.033, 0.006), (0.024, 0.010), (0.0145, 0.018)], 18, 'noir', use=[0.3, 0.5, 0.3], tete=False); P.moule('collerette', M)
    for s, g in ((-1, 'G'), (1, 'D')):
        a = P.piece('manche' + g, 'trans', None, Z, (0, 0, 0), -0.050, 0.085, None, None, pos=0.5, etat='profondeur'); h = T(s * 0.28, -0.437, -0.455); b = P.piece('volant' + g, 'rot', h, Z, (0, 0, 0), 75, -75, None, None, pos=0.5, parent=a, etat='ailerons')
        P.pose('volant', h, b); P.pose('axe_volant', h, b); P.pose('collerette', T(s * 0.28, -0.437, -0.637))
        if s < 0: P.texte(h, 'C', 0, 0, 0.0130, (206, 178, 132), z=0.0262, gras=700, piece=b, lum=0.1)
    for s, g in ((-1, 'G'), (1, 'D')): pedales(P, s * 0.28, -0.900, -0.850, 0.090, g)


def pylone():
    """console centrale : volant de compensateur, sélecteur de réservoir au pied"""
    S_ = lambda y, z0, z1, l: [(-l, y, z0), (l, y, z0), (l, y, z1), (-l, y, z1)]
    M = Maille(); M.anneaux([S_(-1.07, -0.96, -0.330, 0.105), S_(-0.955, -0.96, -0.330, 0.100), S_(-0.880, -0.96, -0.450, 0.090), S_(-0.62, -0.96, -0.560, 0.082), S_(-0.495, -0.96, -0.600, 0.080)], 'garni2', 'bbbb', dens=0.6, lum=0.8, use=[0.1, 0.2, 0.15, 0.1]); P.fixe('pylone', M)
    q = repere((0, -0.9175, -0.390), X, (0, 0.848, -0.530)); q = repere((0, -0.9175, -0.390), X, nn((0, 0.075, -0.120))) @ T(0, 0, 0.001)
    M = Maille(); M.plaque(contour(0.132, 0.112, 0.012, 3), 0.0025, 'rouge', 0.0008, dens=0.9)
    f = P.fixe('fac_essence', M, q, lambda d: [d.rond(0, 0, 0.040, (26, 26, 28), bord=0.0012), gratte(d, 30, 0.02, (220, 120, 110))]) @ T(0, 0, 0.0025)
    M = Maille(); M.tour([(0.022, 0), (0.021, 0.010), (0.015, 0.014)], 18, 'metal', use=[0.4, 0.6]); M.tube([(0, -0.012, 0.013), (0, 0.016, 0.017), (0, 0.040, 0.016), (0, 0.050, 0.010)], [0.0090, 0.0085, 0.0060, 0.0030], [0.0060, 0.0065, 0.0055, 0.0040], 9, 'rouge', X, dens=1.0); P.moule('levier_essence', M)
    P.pose('levier_essence', f @ T(0, -0.006, 0), P.piece('reservoir', 'rot', f @ T(0, -0.006, 0), Z, (0, 0, 0), 68, -68, 'reservoir', None, pos=0.5, valeurs={'gauche': 0, 'deux': 0.5, 'droite': 1}))
    P.texte(f, 'LES DEUX', 0, 0.0480, 0.0044, (250, 248, 240), gras=700); P.texte(f, 'GAUCHE', -0.0420, 0.0170, 0.0040, (250, 248, 240), gras=700, angle=0); P.texte(f, 'DROITE', 0.0420, 0.0170, 0.0040, (250, 248, 240), gras=700); P.texte(f, '50 L', -0.0420, 0.0100, 0.0032, (250, 248, 240)); P.texte(f, '50 L', 0.0420, 0.0100, 0.0032, (250, 248, 240)); P.texte(f, 'ESSENCE', 0, -0.0440, 0.0050, (250, 248, 240), gras=700)
    # volant de compensateur, à moitié noyé dans la face avant
    q = repere((-0.030, -0.690, -0.555), (0, 0, -1), Y); M = Maille(); M.tour([(0.062, -0.010), (0.072, -0.008), (0.0745, 0.0), (0.072, 0.008), (0.062, 0.010)], 36, 'noir', creneaux=18, k=0.035, de=(1, 3), use=[0.2, 0.7, 0.7, 0.2], fond=True); P.moule('roue_comp', M); P.pose('roue_comp', q)
    g = repere((0, -0.690, -0.530), X, nn((0, 0.26, -0.06))) ; P.texte(g, 'COMPENSATEUR', 0.034, 0.036, 0.0030, (40, 38, 34), lum=0, z=0.012); P.texte(g, 'PIQUER', 0.034, 0.024, 0.0026, (40, 38, 34), lum=0, z=0.012); P.texte(g, 'CABRER', 0.034, -0.030, 0.0026, (40, 38, 34), lum=0, z=0.012)
    # micro à main sur son crochet
    M = Maille(); M.boite((0, 0, 0.016), (0.052, 0.074, 0.030), 'noir', 0.007, rayon=0.012, n=2); P.moule('micro', M); P.peintures['micro'] = lambda d: d.trous(-0.018, -0.004, 0.018, 0.028, 0.0040, 0.0011)
    m = repere((0.052, -0.600, -0.560), X, nn((0, 0.26, -0.08))); P.pose('micro', m)
    M = Maille(); t = np.linspace(0, 7 * 2 * np.pi, 58); ax = lisse([(0.052, -0.640, -0.545), (0.060, -0.760, -0.480), (0.074, -0.800, -0.500), (0.070, -0.740, -0.548)], 58); M.tube(ax + np.stack([0.006 * np.cos(t), 0 * t, 0.006 * np.sin(t)], 1), 0.0020, 0.0020, 4, 'noir', Y, False, dens=0.3); P.moule('cordon', M); P.pose('cordon', np.eye(4))


volants(); pylone()


# ===================================================================== 5. plancher, sièges, banquette
def siege(s, x, z):
    A = Maille(); do = repere((0, 0.330, 0.232), (-1, 0, 0), (0, 1, 0.20))
    Q = Maille(); boudin(Q, 0.330, 0.450, 0.112, 'siege', 0.030, 0.016, 0.020, 3, 0.9, 0.6, 0.0016); A.ajoute(Q, repere((0, -0.110, 0.0), X, (0, 0.09, -1)))
    for t in (-1, 1): Q = Maille(); boudin(Q, 0.090, 0.462, 0.122, 'cuirbrun', 0.040, 0.010, 0, 4, 0.75, 0.5); A.ajoute(Q, repere((t * 0.196, -0.104, 0.0), X, (0, 0.09, -1)))
    Q = Maille(); boudin(Q, 0.290, 0.530, 0.070, 'siege', 0.035, 0.018, 0.012, 3, 0.9, 0.6, 0.0016); A.ajoute(Q, do @ T(0, -0.01, 0.012))
    for t in (-1, 1): Q = Maille(); boudin(Q, 0.095, 0.562, 0.098, 'cuirbrun', 0.044, 0.010, 0, 4, 0.75, 0.5); A.ajoute(Q, do @ T(t * 0.180, -0.006, 0.002))
    Q = Maille(); boudin(Q, 0.250, 0.158, 0.052, 'cuirbrun', 0.050, 0.008, 0.004, 5, 0.75, 0.55); A.ajoute(Q, do @ T(0, 0.362, 0.0)); Q = Maille(); boudin(Q, 0.250, 0.158, 0.034, 'cuirbrun', 0.050, 0.004, 0, 5, 0.5, 0.45); A.ajoute(Q, do @ T(0, 0.362, 0.0) @ R(Y, 180))
    for t in (-0.045, 0.045): Q = Maille(); Q.tube([(t, 0.24, -0.008), (t, 0.32, -0.008)], 0.005, 0.005, 6, 'chrome', X, False, dens=0.4); A.ajoute(Q, do)
    Q = Maille(); f = lambda l, h, zz: np.column_stack([contour(l, h, 0.05, 3), np.full(16, zz)]); Q.anneaux([f(0.34, 0.48, -0.034), f(0.392, 0.534, -0.022), f(0.396, 0.538, 0.012)], 'noirmat', 'pb', fond=True, dens=0.45, lum=0.5, use=[0.4, 0.5]); A.ajoute(Q, do)
    Q = Maille(); Q.boite((0, -0.130, 0.01), (0.40, 0.050, 0.42), 'garni2', 0.010, dens=0.4, lum=0.4)
    for t in (-0.165, 0.165):
        Q.tube([(t, -0.150, -0.17), (t, -0.295, -0.20)], 0.011, 0.011, 7, 'metal', X, False, dens=0.3, lum=0.4); Q.tube([(t, -0.150, 0.18), (t, -0.295, 0.22)], 0.011, 0.011, 7, 'metal', X, False, dens=0.3, lum=0.4); Q.boite((t, -0.300, 0.01), (0.034, 0.014, 0.62), 'alu', 0.003, dens=0.3, lum=0.4)
    A.ajoute(Q)
    for t in (-1, 1): Q = Maille(); Q.tube(lisse([app(do, (t * 0.137, 0.230, 0.066)), app(do, (t * 0.137, 0.0, 0.078)), app(do, (t * 0.137, -0.240, 0.070))], 7), 0.0042, 0.0042, 5, 'noirmat', X, dens=0.4, lum=0.4); A.ajoute(Q)
    # ceinture trois points : sangle ventrale, baudrier, boucle
    Q = Maille(); sangle(Q, [(-0.236, -0.06, 0.13), (-0.200, 0.022, 0.09), (-0.10, 0.026, 0.060), (0.0, 0.020, 0.062), (0.10, 0.026, 0.060), (0.200, 0.022, 0.09), (0.236, -0.06, 0.13)], 0.0225, Z, n=12)
    sangle(Q, [app(do, (0.150 * s, 0.300, 0.040)), app(do, (0.130 * s, 0.200, 0.092)), app(do, (0.045 * s, 0.0, 0.086)), app(do, (-0.080 * s, -0.200, 0.108)), app(do, (-0.140 * s, -0.255, 0.140))], 0.0225, X, n=11); Q.boite((-0.105 * s, 0.0290, 0.066), (0.052, 0.014, 0.046), 'chrome', 0.004, rayon=0.006, n=2, dens=0.8); A.ajoute(Q)
    return A


def cabine():
    M = Maille(); M.nappe([[(x, -1.068 + (0.018 if z < -0.8 else 0), z) for x in np.linspace(-0.44, 0.44, 5)] for z in (-0.985, -0.80, -0.45, 0, 0.42, 0.62)], 'plancher', dens=0.42, lum=0.6); P.fixe('plancher', M)
    M = Maille(); M.nappe([[(x, y, -0.985 + 0.10 * max(0, -0.8 - y) / 0.27) for x in np.linspace(-0.50, 0.50, 5)] for y in (-1.07, -0.80, -0.50, -0.315)], 'noirmat', dens=0.22, lum=0.35); P.fixe('pare_feu', M)
    P.fixe('siegeG', siege(-1, 0, 0), T(-0.28, -0.765, 0.03)); P.fixe('siegeD', siege(1, 0, 0), T(0.28, -0.765, 0.06))
    # banquette arrière
    A = Maille(); 
    for t in (-0.236, 0.236): Q = Maille(); boudin(Q, 0.466, 0.42, 0.12, 'siege', 0.035, 0.014, 0.010, 3, 0.55, 0.45); A.ajoute(Q, repere((t, -0.84, 0.72), X, (0, 0.06, -1))); Q = Maille(); boudin(Q, 0.458, 0.52, 0.085, 'siege', 0.040, 0.018, 0.006, 3, 0.55, 0.45, 0.0016); A.ajoute(Q, repere((t, -0.50, 0.945), (-1, 0, 0), (0, 1, 0.14)))
   
    Q = Maille(); Q.boite((0, -0.955, 0.76), (0.90, 0.23, 0.44), 'garni2', 0.010, dens=0.3, lum=0.4); A.ajoute(Q); P.fixe('banquette', A)
    # portes : accoudoir de cuir, poignée, vide-poche, tirette de vitre
    for s, g in ((-1, 'G'), (1, 'D')):
        zd = (0, 0, -1) if s < 0 else (0, 0, 1); w = lambda z, y, e=0.0: mur(s, z, y, -e)
        M = Maille(); M.tube(lisse([w(-0.385, -0.476, -0.004), w(-0.360, -0.468, 0.022), w(-0.290, -0.462, 0.034), w(-0.10, -0.462, 0.037), w(0.08, -0.464, 0.036), w(0.155, -0.470, 0.024), w(0.182, -0.478, -0.004)], 15), [0.012, 0.020, 0.025, 0.027, 0.028, 0.028, 0.028, 0.028, 0.028, 0.028, 0.028, 0.027, 0.025, 0.020, 0.012], [0.020, 0.030, 0.036, 0.039, 0.040, 0.040, 0.040, 0.040, 0.040, 0.040, 0.040, 0.039, 0.036, 0.030, 0.020], 12, 'cuirbrun', Y, dens=0.9, lum=0.9); P.fixe('accoudoir' + g, M)
        up = nn((s * 0.017, 0.25, 0)); h = repere(w(-0.170, -0.615, 0.0), zd, up); M = Maille(); M.plaque(contour(0.780, 0.205, 0.035, 4), 0.010, 'siege', 0.004, dens=0.9, lum=0.9); M.anneaux([[(x, y, z_) for x, y in contour(0.780 + 2 * e, 0.205 + 2 * e, 0.035 + e, 4)] for e, z_ in ((0.010, 0.0), (0.0085, 0.0125), (0.0030, 0.0145), (-0.0015, 0.0095))], 'cuirbrun', 'bpb', dens=0.8, lum=0.8, use=[0, 0.6, 0]); P.fixe('garni_porte' + g, M, h, lambda d: [d.couture([(-0.36, y), (0.36, y)], 0.0055, (150, 152, 152), 0.0010) for y in (-0.034, 0.034)])
        h = repere(w(-0.480, -0.400, 0.0), zd, Y); M = Maille(); M.tour([(0.020, 0), (0.019, 0.006), (0.010, 0.010)], 14, 'chrome', use=[0.3, 0.5]); M.tube([(0, 0, 0.008), (0.0, 0, 0.020), (0.030, 0.004, 0.026), (0.075, 0.010, 0.024), (0.092, 0.012, 0.018)], [0.007, 0.0075, 0.007, 0.0065, 0.004], [0.007, 0.0075, 0.010, 0.010, 0.006], 8, 'chrome', Y, dens=0.8); P.moules.setdefault('poignee', M); P.pose('poignee', h @ (np.eye(4) if s > 0 else MIROIR))
        P.texte(h, 'OUVERT', -0.034 * -s * 1.0, 0.030, 0.0044, (70, 62, 50), lum=0); P.texte(h, 'FERMÉ', 0.034 * -s, 0.030, 0.0044, (70, 62, 50), lum=0)
        h = repere(w(-0.10, -0.850, 0.0), zd, nn((s * 0.075, 0.25, 0))); M = Maille(); M.plaque(contour(0.370, 0.150, 0.022, 3), 0.016, 'siege', 0.005, dens=0.8, lum=0.7); M.tube([(-0.186, 0.071, 0.012), (0.186, 0.071, 0.012)], 0.0060, 0.0075, 8, 'cuirbrun', Z, dens=0.7); P.moules.setdefault('vide_poche', M); P.pose('vide_poche', h)
        M = Maille(); M.boite((0, 0.045, 0.006), (0.215, 0.120, 0.006), 'papier', 0.002, dens=0.6); P.moules.setdefault('carte_pliee', M)
        if s < 0: P.pose('carte_pliee', h @ T(0.02, 0.022, 0.006) @ R(Z, 4)); P.texte(h @ T(0.02, 0.022, 0.006) @ R(Z, 4), 'CARTE AÉRONAUTIQUE', 0, 0.090, 0.0062, (30, 60, 110), z=0.0095, lum=0, gras=700); P.texte(h @ T(0.02, 0.022, 0.006) @ R(Z, 4), 'CÔTE D’AZUR · 1 : 250 000', 0, 0.078, 0.0040, (60, 60, 60), z=0.0095, lum=0)
        h = repere(w(-0.16, -0.300, 0.007), zd, Y); M = Maille(); M.boite((0, 0, 0.004), (0.060, 0.016, 0.008), 'chrome', 0.002); M.boite((0.012, 0.012, 0.010), (0.014, 0.040, 0.006), 'chrome', 0.002); P.moules.setdefault('loquet', M); P.pose('loquet', h)
        # baudrier au montant, poignée de maintien
        M = Maille(); sangle(M, [w(0.262, 0.140, 0.010), w(0.262, 0.02, 0.012), w(0.268, -0.18, 0.012), w(0.270, -0.40, 0.014)], 0.0225, Z, n=7); M.boite(tuple(w(0.262, 0.140, 0.012)), (0.018, 0.034, 0.052), 'noir', 0.004); P.fixe('baudrier' + g, M)
        M = Maille(); M.tube([w(-0.30, 0.150, 0.016), w(-0.285, 0.135, 0.036), w(-0.20, 0.128, 0.040), w(-0.115, 0.135, 0.036), w(-0.10, 0.150, 0.016)], 0.0085, 0.0085, 8, 'cuirbrun', X, dens=0.8); P.fixe('maintien' + g, M)
        # aérateur rond au coin du pare-brise
        h = repere(np.array((s * 0.452, 0.176, -0.430)), X, nn((0, 0.85, -0.35))); h = repere(np.array((s * 0.445, 0.170, -0.425)), (1, 0, 0.25 * s), (0, 1, -0.55)); M = Maille(); M.tour([(0.0170, -0.05), (0.0185, 0.0), (0.0185, 0.004)], 18, 'noir', tete=False, use=[0.2, 0.4]); M.tour([(0.0200, 0.002), (0.0200, 0.008), (0.0165, 0.0105), (0.0135, 0.0050)], 18, 'alu', tete='noirmat', use=[0.4, 0.6, 0.2]); P.moules.setdefault('aerateur', M); P.pose('aerateur', h)
    # sous le plafond : console de lecture, haut-parleur, pare-soleil relevés
    h = repere((0, 0.238, 0.02), X, (0, 0, -1)); h = repere((0, 0.238, 0.02), X, (0, 0, -1)) if np.cross(X, (0, 0, -1))[1] < 0 else repere((0, 0.238, 0.02), X, (0, 0, 1))
    M = Maille(); M.boite((0, 0, 0.010), (0.190, 0.300, 0.024), 'garni2', 0.007, rayon=0.022, n=3, dens=0.9)
    P.fixe('console_haute', M, h, lambda d: [d.trous(-0.055, 0.020, 0.055, 0.115, 0.0075, 0.0020, (0, 0.068, 0.045)), d.rond(0, 0.068, 0.050, (0, 0, 0, 70), bord=0.001)])
    M = Maille(); M.tour([(0.034, 0.022), (0.030, 0.030), (0.020, 0.034)], 18, 'lampe', lampe=2, dens=0.4)
    for c in M.cartes: c['lampe'] = 2
    P.moule('globe', M); P.pose('globe', h @ T(0, -0.070, 0)); M = Maille(); M.tour([(0.041, 0.020), (0.040, 0.027), (0.033, 0.028), (0.032, 0.022)], 18, 'chrome', use=[0.2, 0.5, 0.2], tete=False); P.moule('globe_bague', M); P.pose('globe_bague', h @ T(0, -0.070, 0))
    for s in (-1, 1):
        q = repere((s * 0.225, 0.2185, -0.395), X, (0, 0.05, -1)); q = q if q[1, 2] < 0 else repere((s * 0.225, 0.2185, -0.395), (-1, 0, 0), (0, 0.05, -1)); M = Maille(); M.boite((0, 0, 0), (0.290, 0.120, 0.012), 'garni', 0.004, rayon=0.018, n=3, dens=0.7); P.moules.setdefault('pare_soleil', M); P.pose('pare_soleil', q); M = Maille(); M.tube([(-0.150, 0.058, 0), (0.150, 0.058, 0)], 0.0045, 0.0045, 6, 'chrome', Y, dens=0.4); P.moules.setdefault('tringle', M); P.pose('tringle', q)
    # compas magnétique pendu au montant haut
    M = Maille(); M.boite((0, 0, 0.018), (0.056, 0.045, 0.036), 'noir', 0.005, rayon=0.012, n=3, dens=1.0); M.boite((0, 0.038, 0.010), (0.011, 0.042, 0.008), 'noirmat', 0.002, dens=0.6); P.moule('compas', M); h = repere((0.0, 0.152, -0.545), X, (0, 1, -0.05)); P.pose('compas', h); P.ecran('compas', h, 0.042, 0.025, z=0.0365, passif=True); P.texte(h, 'COMPAS', 0, 0.0168, 0.0026, z=0.0365)


cabine()
for k in 'porte_hautG porte_basD arriere_basD joueD plintheD arriere_hautG plancher cloison pylone'.split(): P.moules[k].retourner()
# joints de garniture et vis : ce qui manque le plus à une paroi nue
for g, s in (('G', -1), ('D', 1)):
    joint(P, 'porte_bas' + g, Z, -0.622, None, 0.0022); joint(P, 'porte_bas' + g, Z, 0.284, None, 0.0022); joint(P, 'porte_haut' + g, Z, 0.284, None, 0.0022, 0.12); joint(P, 'porte_bas' + g, Y, -0.366, None, 0.0014, 0.17, 0.0085); joint(P, 'arriere_bas' + g, Y, -0.366, None, 0.0014, 0.17, 0.0085); joint(P, 'joue' + g, Z, -0.80, None, 0.0018, 0.09)
for z in (-0.20, 0.30, 0.72): joint(P, 'plafond', Z, z, lambda p: abs(p[0]) > 0.11 or p[2] > 0.2, 0.0016)
P.facteur = {'plancher': 0.7, 'porte_haut*': 1.0, 'porte_bas*': 0.9, 'arriere*': 0.7, 'plafond': 0.9, 'cloison': 0.6, 'banquette': 0.55, 'siegeD': 0.8, 'planche': 1.2, 'casquette': 1.1, 'bourrelet': 1.7, 'fac_*': 1.8, 'boite_gants': 1.4, 'cad_*': 1.6, 'volant': 1.5, 'tirette*': 1.6, 'touche': 1.4, 'molette*': 1.6, 'rheostat': 1.5, 'selecteur*': 1.5, 'large_*': 1.6, 'bascule_cadre': 1.4, 'collier': 1.4}

VUES = {'pilote': (OEIL, 0, -3.4, 54), 'large': ((-0.05, 0.03, 0.62), 0, -10, 72), 'bas': (OEIL, 8, -50, 62), 'gauche': (OEIL, -75, -14, 62), 'droite': (OEIL, 70, -12, 62), 'planche': ((-0.20, -0.12, -0.20), 6, -18, 50), 'arriere': ((-0.1, 0.05, -0.35), 170, -12, 72), 'plafond': (OEIL, 15, 40, 62)}
if __name__ == '__main__':
    lancer(P, VUES, (OEIL, (0.28, 0, 0), (0, 0.05, 0.45), (-0.10, -0.10, -0.30)), {'oeil': {'x': OEIL[0], 'y': OEIL[1], 'z': OEIL[2], 'fov': 54, 'tangage': -3.4, 'place': {'x': -0.28, 'y': 0.53, 'z': 0.10}}, 'boite': [0.54, 0.245, -1.07, 0.98, 1.02], 'toiles': {
        'vive': {'l': 1024, 'h': 512, 'zones': {n: [i % 4 * 256, i // 4 * 256, 256, 256] for i, n in enumerate(('cadran_vitesse', 'cadran_horizon', 'cadran_alti', 'cadran_ils', 'cadran_virage', 'cadran_cap', 'cadran_vario', 'cadran_tours'))}},
        'lente': {'l': 1024, 'h': 384, 'zones': {**{n: [i * 170, 0, 168, 168] for i, n in enumerate(('cadran_essence', 'cadran_huile', 'cadran_depression', 'cadran_montre', 'cadran_ampere'))}, 'navcom1': [0, 176, 500, 100], 'navcom2': [512, 176, 500, 100], 'transpondeur': [0, 284, 320, 80], 'horametre': [340, 284, 220, 60], 'compas': [580, 284, 200, 120 - 24]}}}}, (0.0, -0.05, -0.20))
