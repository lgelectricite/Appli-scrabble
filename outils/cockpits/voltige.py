"""
Ciel d’Azur — poste « voltige » : le Mistral, biplace en tandem à aile basse, place avant sous une verrière bulle d’un seul tenant.

Repère : axe de l’avion, hauteur d’œil. L’œil est à l’origine, soit (0 ; 0,65 ; 0,12) dans le repère de l’avion.
Le capot, les ailes et la mire de voltige du saumon gauche viennent du modèle extérieur (avion-modeles.js). La glace de la bulle est une
grille courbe (meta « verre ») ; pour la lumière, six grands quadrilatères l’enveloppent, qui se recouvrent pour ne laisser aucune couture.
"""
from legers import *

OEIL = (0.0, 0.0, 0.0)
matieres_communes()
matiere('carbone', (40, 41, 44), 'Fabric004', 0.052, 0.85, (0.27, 0.10), 0.00002, usure=((96, 97, 100), 0.30), sale=0.3, alea=0.02)          # tissu de carbone verni
matiere('carbonemat', (44, 45, 47), 'Fabric004', 0.052, 0.75, (0.58, 0.12), 0.00006, usure=((98, 98, 98), 0.35), sale=0.45, alea=0.03)
matiere('instrument', (62, 63, 65), 'Plastic012A', 0.12, 0.32, (0.52, 0.22), 0.00012, usure=((132, 130, 124), 0.6))
matiere('lunette', (30, 31, 32), 'Plastic013A', 0.10, 0.35, (0.38, 0.20), 0.00004, usure=((108, 107, 104), 0.6))
matiere('tube', (140, 146, 142), 'PaintedMetal004', 0.30, 0.20, (0.40, 0.2), 0.00004, usure=((88, 86, 82), 0.40), sale=0.4, alea=0.02)      # tubes d’acier peints, éclats jusqu’au métal
matiere('toile', (150, 146, 134), 'Fabric066', 0.10, 0.45, (0.72, 0.10), 0.00012, sale=0.5, alea=0.03)                                   # entoilage vu de l’intérieur
matiere('cuirnoir', (46, 45, 45), 'Leather037', 0.17, 0.40, (0.52, 0.22), 0.00022, usure=((112, 108, 102), 0.55), sale=0.35, alea=0.05)
matiere('rougecuir', (128, 22, 24), 'Leather026', 0.20, 0.25, (0.50, 0.15), 0.00010, usure=((176, 74, 66), 0.5), sale=0.35, alea=0.05)
matiere('sangle', (138, 24, 26), 'Fabric061', 0.05, 0.75, (0.82, 0.15), 0.0004, usure=((178, 92, 86), 0.4))
matiere('boucle', (176, 178, 182), 'Metal009', 0.22, 0.5, (0.28, 0.22), 0.00002, metal=1.0, usure=((214, 214, 214), 0.5))
matiere('bleu', (24, 62, 150), 'Plastic013A', 0.10, 0.4, (0.36, 0.25), 0.00004, usure=((90, 120, 190), 0.4))
matiere('plancher', (104, 107, 110), 'Metal009', 0.25, 0.45, (0.46, 0.22), 0.00004, metal=0.6, usure=((134, 137, 140), 0.25), sale=0.55)
matiere('placard', (104, 14, 16), 'Plastic013A', 0.10, 0.3, (0.5, 0.2), 0.00003, usure=((150, 90, 84), 0.4))
matiere('mat', (30, 30, 31), 'Fabric034', 0.20, 0.40, (0.95, 0.06), 0.00016, sale=0.35, alea=0.03)                              # feutrine anti-reflet de la casquette

P = Poste('voltige', dens=800, larg_lum=1024, haut_lum=1024)
pieces_communes(P); moules_legers(P)
P.meta['force_lampe'] = {1: 9.0, 2: 8.0}

# ===================================================================== 1. bulle, lisse, coque
BZ = [-0.865, -0.80, -0.72, -0.60, -0.47, -0.32, -0.17, 0.0, 0.18, 0.38, 0.58, 0.78, 0.98, 1.16, 1.33]
_z = [-0.86, -0.72, -0.50, -0.17, 0.18, 0.58, 0.98, 1.33, 1.63]
def bulle(z, t, e=0.0):
    """point de la verrière : t de −1 (lisse gauche) à 1 (lisse droite)"""
    q = lambda v: (lambda L: float(np.interp(z, L[:, 0], L[:, 1])))(lisse([(a, b) for a, b in zip(_z, v)], 60))
    h, l, m = q((-0.232, -0.105, 0.072, 0.242, 0.312, 0.282, 0.152, -0.022, -0.19)), q((0.245, 0.325, 0.372, 0.390, 0.390, 0.376, 0.342, 0.272, 0.14)), q((-0.30, -0.30, -0.27, -0.25, -0.24, -0.24, -0.25, -0.27, -0.29)); b = y_lisse(z)
    if z < -0.45: l = min(l, float(np.interp(z, PIED[26:, 2], PIED[26:, 0])) + 0.002)          # au nez, la glace reste dans son jonc
    a = t * math.pi / 2; s, c = math.sin(a), math.cos(a); y = m + (h - m) * abs(c) ** 0.92; k = abs(t) ** 6; return np.array([(l + e) * np.sign(s) * abs(s) ** 0.95, y * (1 - k) + (b if abs(t) > 0.999 else y) * k + e * c, z])


def y_lisse(z): return float(np.interp(z, [-0.87, -0.78, -0.60, -0.40, 0.9, 1.4], [-0.262, -0.300, -0.342, -0.358, -0.358, -0.33]))


def bord(z): return float(np.interp(z, _z, (0.245, 0.325, 0.366, 0.374, 0.374, 0.366, 0.338, 0.270, 0.14)))


# contour du pied de verrière : du flanc gauche au nez puis au flanc droit
PIED = lisse([(-0.374, -0.358, 1.00), (-0.376, -0.358, 0.60), (-0.374, -0.358, 0.18), (-0.374, -0.358, -0.17), (-0.366, -0.350, -0.48), (-0.335, -0.326, -0.68), (-0.262, -0.288, -0.815), (-0.140, -0.256, -0.868), (0, -0.246, -0.880), (0.140, -0.256, -0.868), (0.262, -0.288, -0.815), (0.335, -0.326, -0.68), (0.366, -0.350, -0.48), (0.374, -0.358, -0.17), (0.374, -0.358, 0.18), (0.376, -0.358, 0.60), (0.374, -0.358, 1.00)], 53)
FL = [(-0.352, 0.372), (-0.40, 0.392), (-0.50, 0.410), (-0.70, 0.416), (-0.90, 0.392), (-1.06, 0.330)]


def flanc(s, z, y, e=0.0): return np.array([s * (float(np.interp(-y, [-a for a, _ in FL], [b for _, b in FL])) * float(np.interp(z, [-1.0, -0.70, -0.40, 0.7, 1.35], [0.80, 0.93, 1.0, 1.0, 0.88])) + e), y, z])


def coque():
    M = Maille(); M.tube(PIED + (0, 0.004, 0), 0.0110, 0.0150, 9, 'noir', Y, dens=0.5, lum=0.6); P.fixe('jonc', M)
    M = Maille(); q = PIED * (0.955, 1, 0.985) + (0, -0.008, 0); M.tube(q, 0.0130, 0.0180, 9, 'cuirnoir', Y, dens=0.55, lum=0.6); P.fixe('bourrelet_lisse', M)
    for i in range(3, len(PIED) - 3, 2):      # vis du jonc
        t = nn(PIED[i + 1] - PIED[i - 1]); n = nn(np.cross(t, Y) if np.cross(t, Y) @ (np.array((0, 0, 0.1)) - PIED[i]) > 0 else -np.cross(t, Y)); k = repere(PIED[i] + (0, 0.004, 0) + nn(n + (0, 0.9, 0)) * 0.0125, t, np.cross(nn(n + (0, 0.9, 0)), t)); P.texte(k, '§vis', 0, 0, 0.0075, (60, 61, 62), lum=0, z=0.0008, angle=i * 37)
    zs = [-0.98, -0.80, -0.62, -0.42, -0.20, 0.05, 0.30, 0.60, 0.95, 1.30]
    for s, g in ((-1, 'G'), (1, 'D')):
        M = Maille(); M.nappe([[flanc(s, z, y) for z in zs] for y in (-0.352, -0.40, -0.50, -0.60)], 'carbonemat', dens=0.75, lum=0.9); P.fixe('flanc_haut' + g, M)
        M = Maille(); M.nappe([[flanc(s, z, y, 0.001) for z in zs] for y in (-0.60, -0.70, -0.90, -1.06)], 'toile', dens=0.45, lum=0.7); P.fixe('flanc_bas' + g, M, None, lambda d: [d.ligne([(d.a[0], v), (d.b[0], v)], 0.010, (118, 104, 82, 90)) for v in np.linspace(d.a[1] + 0.06, d.b[1] - 0.05, 4)] + [d.ligne([(u, d.a[1]), (u, d.b[1])], 0.022, (164, 160, 148, 120)) for u in np.arange(d.a[0] + 0.12, d.b[0], 0.32)] + [d.couture([(u + e, d.a[1]), (u + e, d.b[1])], 0.012, (120, 116, 104), 0.0010) for u in np.arange(d.a[0] + 0.12, d.b[0], 0.32) for e in (-0.004, 0.004)])
        for n, pts, gr in (('1', [(s * 0.405, -0.385, -0.86), (s * 0.405, -0.385, 1.32), (s * 0.405, 0.36, 1.32), (s * 0.405, 0.36, -0.86)], g), ('2', [(s * 0.44, 0.33, -0.25), (s * 0.44, 0.33, 1.34), (s * -0.03, 0.33, 1.34), (s * -0.03, 0.33, -0.25)], g)): P.vitre(g + n, pts, gr)
    P.vitre('F1', [(-0.44, -0.34, -0.885), (0.44, -0.34, -0.885), (0.44, 0.36, -0.885), (-0.44, 0.36, -0.885)], 'F'); P.vitre('F2', [(-0.44, 0.33, -0.90), (0.44, 0.33, -0.90), (0.44, 0.33, -0.20), (-0.44, 0.33, -0.20)], 'F')
    P.vitre('A1', [(-0.44, -0.45, 1.335), (0.03, -0.45, 1.335), (0.03, 0.36, 1.335), (-0.44, 0.36, 1.335)], 'G'); P.vitre('A2', [(0.44, -0.45, 1.335), (-0.03, -0.45, 1.335), (-0.03, 0.36, 1.335), (0.44, 0.36, 1.335)], 'D')
    # plancher de tôle, cloison pare-feu, plage arrière
    M = Maille(); M.nappe([[(x, -1.055 + (0.0 if z > -0.7 else 0.03), z) for x in np.linspace(-0.345, 0.345, 5)] for z in (-1.02, -0.80, -0.45, -0.10, 0.30, 0.70, 1.30)], 'plancher', dens=0.4, lum=0.6); P.fixe('plancher', M, None, lambda d: [d.vis(x, y, 0.0035) for x in np.linspace(d.a[0] + 0.04, d.b[0] - 0.04, 6) for y in np.arange(d.a[1] + 0.05, d.b[1], 0.14)] + [d.rainure([(d.a[0], y), (d.b[0], y)], 0.0012) for y in np.arange(d.a[1] + 0.3, d.b[1], 0.56)])
    M = Maille(); M.nappe([[(x * k, y, -1.00) for x in np.linspace(-0.36, 0.36, 4)] for y, k in ((-1.06, 1), (-0.70, 1), (-0.40, 0.92), (-0.35, 0.60))], 'noirmat', dens=0.25, lum=0.35); P.fixe('pare_feu', M)
    M = Maille(); M.nappe([[(x * k, y - 0.10 * abs(x / 0.33) ** 3, z) for x in np.linspace(-0.36, 0.36, 9)] for z, y, k in ((0.93, -0.300, 1.0), (1.05, -0.272, 0.96), (1.30, -0.262, 0.80))], 'carbonemat', dens=0.6, lum=0.6); P.fixe('plage', M)
    M = Maille(); M.nappe([[(x, y, 1.30) for x in np.linspace(-0.40, 0.40, 5)] for y in (-1.06, -0.70, -0.26)], 'toile', dens=0.25, lum=0.35); P.fixe('cloison', M)


coque()


# ===================================================================== 2. treillis de tubes d’acier
def treillis():
    M = Maille(); r = 0.0115; t = lambda pts, a=r, n=9: M.tube(pts, a, a, n, 'tube', X if abs(np.subtract(pts[-1], pts[0])[0]) < 0.2 else Y, True, dens=0.8, lum=0.7)
    for s in (-1, 1):
        f = lambda z, y: flanc(s, z, y, -0.022)
        t([f(z, -0.465) for z in (-0.96, -0.62, -0.42, 0.05, 0.60, 1.28)], 0.0125); t([f(z, -0.985) for z in (-0.96, -0.62, -0.42, 0.05, 0.60, 1.28)], 0.0125)
        for z in (-0.60, 0.06, 0.46, 1.02): t([f(z, -0.465), f(z, -0.70), f(z, -0.985)])
        for z0, z1 in ((-0.60, 0.06), (0.46, 0.06), (0.46, 1.02)): t([f(z0, -0.985), (f(z0, -0.985) + f(z1, -0.465)) / 2 + (s * -0.002, 0, 0), f(z1, -0.465)], 0.0100)
        # goussets soudés aux nœuds
        for z in (-0.60, 0.06, 0.46, 1.02):
            for y in (-0.465, -0.985): p = f(z, y); M.tour([(0.0165, -0.016), (0.0175, -0.006), (0.0175, 0.006), (0.0165, 0.016)], 9, 'tube', dens=0.6, use=[0.6, 0.4, 0.6], fond=True) if False else None
    for z in (0.46, 1.02): t([flanc(-1, z, -0.465, -0.022), (0, -0.465, z), flanc(1, z, -0.465, -0.022)]); t([flanc(-1, z, -0.985, -0.022), (0, -0.985, z), flanc(1, z, -0.985, -0.022)])
    P.fixe('treillis', M)
    # arceau de retournement entre les deux places, et ses jambes de force
    M = Maille(); A = lisse([(-0.345, -0.47, 0.46), (-0.338, -0.30, 0.46), (-0.312, -0.02, 0.455), (-0.225, 0.135, 0.45), (0, 0.185, 0.448), (0.225, 0.135, 0.45), (0.312, -0.02, 0.455), (0.338, -0.30, 0.46), (0.345, -0.47, 0.46)], 25); M.tube(A, 0.0155, 0.0155, 11, 'tube', Z, dens=0.9, lum=0.8)
    for s in (-1, 1): M.tube([(s * 0.250, 0.105, 0.452), (s * 0.300, -0.18, 0.72), (s * 0.338, -0.465, 0.99)], 0.0115, 0.0115, 9, 'tube', X, dens=0.7, lum=0.6)
    M.tube([(-0.318, -0.10, 0.455), (0, -0.10, 0.455), (0.318, -0.10, 0.455)], 0.0125, 0.0125, 9, 'tube', Y, dens=0.8, lum=0.7); P.fixe('arceau', M)
    M = Maille(); M.tube(lisse([(-0.10, 0.176, 0.445), (0, 0.186, 0.444), (0.10, 0.176, 0.445)], 5), 0.024, 0.026, 9, 'cuirnoir', Z, dens=0.8); P.fixe('mousse_arceau', M)



def arceau_avant():
    """cadre avant de la verrière, sa poignée, et la prise d’air ronde posée sur la glace à gauche"""
    z = -0.425; ts = np.linspace(-1, 1, 33); A = np.array([bulle(z, t, -0.012) for t in ts]); A[0] = (-0.352, -0.352, z); A[-1] = (0.352, -0.352, z)
    M = Maille(); M.tube(A, 0.0095, 0.0125, 10, 'noirmat', Z, dens=1.0, lum=1.0); P.fixe('cadre_avant', M); M = Maille(); M.tour([(0.0042, 0), (0.0040, 0.0012), (0.0022, 0.0020)], 8, 'boucle', use=[0.3, 0.6]); P.moule('rivet', M)
    for i in range(3, 30, 3): n = nn((0, -0.05, 0.05) - A[i] * (1, 1, 0)) ; P.pose('rivet', repere(A[i] + n * 0.0090, Z, np.cross(n, Z)))
    M = Maille(); M.tube(lisse([bulle(z, 0.62, -0.020), bulle(z, 0.60, -0.050) + (0, 0, 0.012), bulle(z, 0.52, -0.052) + (0, 0, 0.012), bulle(z, 0.50, -0.020)], 15), 0.0065, 0.0065, 10, 'rougecuir', Z, dens=0.8); P.fixe('poignee_verriere', M)
    # petite fenêtre coulissante découpée dans la glace, à gauche : filet noir, glissière, bouton
    F = arrondir([(-0.290, -0.950), (-0.060, -0.950), (-0.080, -0.800), (-0.270, -0.800)], 0.028, 4); b = [bulle(a, t, -0.003) for a, t in F]; M = Maille(); M.tube(b + [b[0]], 0.0018, 0.0026, 5, 'joint', X, False, dens=0.5, lum=0.6)
    for t in (-0.966, -0.785): M.tube([bulle(a, t, -0.004) for a in np.linspace(-0.300, 0.15, 7)], 0.0016, 0.0026, 5, 'noirmat', X, dens=0.5, lum=0.6)
    P.fixe('fenetre_bulle', M); p = bulle(-0.095, -0.875, -0.003); n = nn(np.cross(bulle(-0.08, -0.875) - bulle(-0.11, -0.875), bulle(-0.095, -0.85) - bulle(-0.095, -0.90))); n = n if n[0] > 0 else -n
    M = Maille(); M.tour([(0.0110, 0), (0.0112, 0.004), (0.0085, 0.0075), (0.0080, 0.012), (0.0060, 0.0135)], 16, 'noir', use=[0.3, 0.5, 0.3, 0.6]); P.moule('bouton_fenetre', M); P.pose('bouton_fenetre', repere(p, Z, np.cross(n, Z)))


treillis(); arceau_avant()


# ===================================================================== 3. casquette de carbone et planche
def y_levre(x): return -0.186 - 0.150 * (np.abs(x) / 0.352) ** 2.6


XC = 0.352 * np.sin(np.linspace(-1, 1, 25) * math.pi / 2)


def casquette():
    C = [i for i, p in enumerate(PIED) if p[2] < -0.555]; av = PIED[C] * (0.975, 1, 0.985) + (0, 0.004, 0); a = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(av, axis=0), axis=1))]); a = a / a[-1] * 2 - 1; u = np.sign(XC) * np.abs(XC / 0.352) ** 1.15
    avant = np.stack([np.interp(u, a, av[:, k]) for k in range(3)], 1); G = []
    for k in (0, 0.12, 0.35, 0.65, 1.0): G.append([(lambda p: p + (0, 0.020 * math.sin(k * math.pi) * (1 - abs(x / 0.352) ** 3), 0))((np.array((x, y_levre(x), -0.578)) * (1 - k) + avant[i] * k)) for i, x in enumerate(XC)])
    M = Maille(); M.nappe(G, 'mat', dens=1.0, lum=1.1); P.fixe('casquette', M)
    pr = [(-0.640, -0.018), (-0.600, -0.022), (-0.580, -0.0205), (-0.568, -0.014), (-0.5645, -0.005), (-0.569, 0.0030), (-0.579, 0.0050), (-0.590, 0.0005)]; L = float(np.sum(np.linalg.norm(np.diff([(x, y_levre(x)) for x in XC], axis=0), axis=1)))
    M = Maille(); M.nappe([[(x * 1.004, y_levre(x) + dy, z) for x in XC] for z, dy in pr], 'cuirnoir', dens=1.2, lum=1.1, use=0.35); P.fixe('bourrelet', M, None, lambda d: [d.couture([(0.004, v), (L - 0.004, v)], 0.0052, (188, 40, 40), 0.0012) for v in (0.0420, 0.0790)])


casquette()
PLA = repere((0, -0.335, -0.628), X, (0, math.cos(rad(10)), -math.sin(rad(10))))
def ploc(y): return (y + 0.335) / math.cos(rad(10))


def fac(nom, l, h, x, y, rep=PLA, mat='instrument', ep=0.0032, z=0.0, peint=None, fix=True, dens=1.0, r=0.004, lum=1.15):
    M = Maille(); M.plaque(contour(l, h, r, 2), ep, mat, 0.0009, dens=dens, lum=lum); m = P.fixe('fac_' + nom, M, rep @ T(x, y, z), peint) @ T(0, 0, ep)
    if fix:
        for a in (-1, 1):
            for b in (-1, 1): P.pose('fixation', m @ T(a * (l / 2 - 0.0062), b * (h / 2 - 0.0062), 0) @ E(0.8, 0.8, 1))
    return m


def figures(d):
    """le programme du jour : une suite de figures au trait, sur une fiche"""
    k = (30, 34, 44); r = (180, 30, 30); d.rect(d.a[0], d.a[1], d.b[0], d.b[1], (168, 165, 154)); d.ligne([(-0.062, 0.030), (0.062, 0.030)], 0.0007, (150, 150, 150)); d.texte('PROGRAMME LIBRE', 0, 0.036, 0.0050, k, gras=700)
    arc_ = lambda x, y, a, b, q=0.009, n=18: [(x + q * math.cos(rad(t)), y + q * math.sin(rad(t))) for t in np.linspace(a, b, n)]
    F = [[(-0.058, 0.004)] + arc_(-0.047, 0.013, -90, 270) + [(-0.036, 0.004)], [(-0.026, 0.004), (-0.019, 0.004), (-0.019, 0.024), (-0.012, 0.024)], [(-0.002, 0.004), (0.004, 0.004)] + arc_(0.004, 0.013, -90, 90) + [(-0.004, 0.022)], [(0.018, 0.004), (0.024, 0.004), (0.034, 0.022), (0.041, 0.022)], [(0.050, 0.022), (0.056, 0.022), (0.056, 0.002)],
         [(-0.058, -0.024), (-0.046, -0.024), (-0.034, -0.010)] + arc_(-0.028, -0.016, 130, -40, 0.0085) + [(-0.044, -0.026)], [(-0.014, -0.026), (-0.008, -0.026), (-0.008, -0.006), (-0.004, -0.006), (-0.004, -0.026), (0.003, -0.026)], [(0.014, -0.016), (0.036, -0.016)], [(0.046, -0.008), (0.051, -0.008), (0.051, -0.028), (0.058, -0.028)]]
    for i, f in enumerate(F): d.ligne(f, 0.0011, k); d.rond(f[0][0], f[0][1], 0.0014, k); d.texte(str(i + 1), f[0][0] - 0.001, f[0][1] - 0.0052, 0.0034, r, gras=700)
    d.ligne(arc_(-0.019, 0.015, 200, 480, 0.0035), 0.0008, r); d.ligne([(0.024, -0.0125), (0.026, -0.016), (0.024, -0.0195)], 0.0009, r)


def planche():
    ht = [(x * 0.985, ploc(y_levre(x) - 0.012)) for x in XC[::-1]]; co = [(-0.338, -0.205), (0.338, -0.205), (0.345, -0.10)] + ht + [(-0.345, -0.10)]
    M = Maille(); M.plaque(co, 0.0035, 'carbone', 0.0012, z0=-0.0035, dens=1.0, lum=1.1); P.fixe('planche', M, PLA)
    r1, r2 = 0.0735, -0.0190
    for nom, x in (('cadran_vitesse', -0.1440), ('cadran_gmetre', -0.0480), ('cadran_alti', 0.0480), ('cadran_tours', 0.1440)): cadran_creux(P, PLA, nom, x, r1 - (0.0055 if abs(x) > 0.1 else 0), 0.0785, 0.0090)
    for nom, x in (('cadran_admission', -0.1360), ('cadran_virage', -0.0480), ('cadran_cap', 0.0480), ('cadran_culasse', 0.1360)): cadran_creux(P, PLA, nom, x, r2 - (0.0 if abs(x) < 0.1 else 0.0035), 0.0700 if abs(x) < 0.1 else 0.0600, 0.0080, 26)
    cadran_creux(P, PLA, 'cadran_essence', -0.2180, 0.0220, 0.0475, 0.0070, 22); cadran_creux(P, PLA, 'cadran_ampere', 0.2180, 0.0220, 0.0475, 0.0070, 22)
    # liserés d’alerte et placards
    for x, t in ((-0.2180, 'VOLTIGE|+8 G   −6 G'), (0.2180, 'VITESSE MAXI|340 KM/H')):
        M = Maille(); M.plaque(contour(0.066, 0.0215, 0.002, 1), 0.0010, 'placard', 0.0003); P.moules.setdefault('placard', M); q = PLA @ T(x, -0.0245, 0); P.pose('placard', q)
        for k, l in enumerate(t.split('|')): P.texte(q, l, 0, 0.0042 - k * 0.0086, 0.0034 if k == 0 else 0.0044, (250, 246, 236), z=0.0014, gras=700, lum=0.4)
    # voyants, radio, interrupteurs
    a = fac('voyants', 0.134, 0.020, 0, 0.1285, r=0.003, fix=False)
    for k, (n, t, c) in enumerate((('voyant.decrochage', 'DÉCROCH.', (255, 60, 40)), ('voyant.essence', 'ESSENCE', (255, 165, 40)), ('voyant.huile', 'HUILE', (255, 60, 40)), ('voyant.batterie', 'CHARGE', (255, 165, 40)))): voyant_rond(P, a, n, -0.048 + k * 0.032, 0.0025, c, t, 0.0020, -0.0098)
    c = fac('radio', 0.160, 0.040, 0.080, -0.0905, dens=1.1); M = Maille(); M.cadre(contour(0.0860, 0.0240, 0.002, 1), contour(0.0800, 0.0190, 0.001, 1), 0.0030, 0.0022, 'noir', 0.0008, biseau=0.0010); P.moule('cadre_radio', M); g = c @ T(-0.014, 0.0055, 0.002); P.pose('cadre_radio', g @ T(0, 0, -0.002)); P.ecran('radio_simple', g, 0.0800, 0.0190, z=0.0010)
    molette(P, c, 'com.freq', 0.058, 0.0, 'molette_double'); molette(P, c, 'com.vol', -0.068, 0.0, 'rheostat')
    for k, t in enumerate(('MEM', '<>', '121,5')): q = c @ T(-0.034 + k * 0.020, -0.0130, 0); P.pose('touche', q @ E(1.1, 0.72, 1)); P.texte(q, t, 0, 0, 0.0022, z=0.0034)
    b = fac('contacts', 0.160, 0.052, -0.082, -0.0905); cle_contact(P, b, -0.0510, 0.0010)
    for k, (n, cl, t, p, ro) in enumerate((('sw.batt', 'batterie', 'BATT', 1, True), ('sw.alt', 'generatrice1', 'ALT', 1, True), ('sw.pompe', 'pompe.secours', 'POMPE', 0, False), ('sw.fumee', 'fumee', 'FUMÉE', 0, False), ('sw.feux', None, 'FEUX', 1, False))): large(P, b, n, -0.0190 + k * 0.0210, 0.0045, t, cl, p, ro, 0.0023)
    e = fac('bas', 0.330, 0.034, 0, -0.1390, dens=0.9)
    for k, (cl, t, p) in enumerate((('degivrage.sondes', 'SONDE', 0), ('rechauffe', 'RÉCHAUFFE', 0), ('delestage', 'DÉLESTAGE', 0), ('detresse', 'DÉTRESSE', 0))): bascule(P, e, 'mini%d' % k, -0.140 + k * 0.030, -0.0035, cl, etat=p); P.texte(e, t, -0.140 + k * 0.030, 0.0125, 0.0021)
    q = e @ T(0.000, 0.0, 0); P.pose('bouton_rond', q @ E(1.7, 1.7, 1.3), P.piece('demarreur', 'trans', q, (0, 0, -1), (0, 0, 0), 0, 0.003, 'moteur1.demarrage', None, pos=0)); P.texte(q, 'DÉMARREUR', 0, 0.0125, 0.0021)
    q = e @ T(0.034, 0.0, 0); P.pose('bouton_rond', q @ E(1.7, 1.7, 1.3), P.piece('acquit', 'trans', q, (0, 0, -1), (0, 0, 0), 0, 0.003, 'alarme.acquit', None, pos=0)); P.texte(q, 'ALARME', 0, 0.0125, 0.0021)
    for k, t in enumerate(('BATT', 'ALT', 'RADIO', 'POMPE', 'FUMÉE')): q = e @ T(0.066 + k * 0.021, -0.0035, 0); P.pose('disjoncteur', q); P.texte(q, t, 0, 0.0160, 0.0020)
    # fiche du programme, tenue par deux pinces sous la planche
    M = Maille(); M.plaque(contour(0.134, 0.086, 0.002, 1), 0.0012, 'papier', 0.0003, dens=1.3, lum=0.9); q = repere((0, -0.548, -0.560), X, nn((0, 0.90, -0.34))); P.fixe('fac_fiche', M, q, figures); M = Maille(); M.boite((0, 0, 0.004), (0.026, 0.014, 0.008), 'boucle', 0.002); P.moule('pince', M)
    for x in (-0.045, 0.045): P.pose('pince', q @ T(x, 0.041, 0))
    M = Maille(); M.plaque(contour(0.150, 0.104, 0.006, 2), 0.003, 'carbonemat', 0.0008, z0=-0.0035); P.fixe('porte_fiche', M, q)


planche()
lampe_rampe(P, 'rampe', 0.26, 0.004, 0.008); P.pose('rampe', T(0, -0.2120, -0.606)); lampe_rampe(P, 'rampe_cote', 0.09, 0.004, 0.008)
for s in (-1, 1): P.pose('rampe_cote', T(s * 0.190, -0.2330, -0.606) @ R(Z, -s * 14))


# ===================================================================== 4. manche, gaz, palonnier
def manche():
    b = (0, -0.985, -0.300); a = P.piece('manche', 'rot', T(*b), X, (0, 0, 0), -11, 13, None, None, pos=0.5, etat='profondeur'); c = P.piece('manche.lat', 'rot', T(*b), Z, (0, 0, 0), 12, -12, None, None, pos=0.5, parent=a, etat='ailerons')
    M = Maille(); L = lisse([(0, 0, 0), (0, 0.13, -0.012), (0, 0.27, -0.020), (0, 0.375, 0.004)], 9); M.tube(L, 0.0125, 0.0125, 11, 'tube', X, False, dens=0.8, lum=0.7)
    G = lisse([(0, 0.355, 0.000), (0, 0.385, 0.006), (0, 0.430, 0.012), (0, 0.475, 0.010), (0, 0.500, 0.002)], 11); M.tube(G, [0.0165, 0.0185, 0.0178, 0.0170, 0.0176, 0.0180, 0.0175, 0.0170, 0.0185, 0.0195, 0.0150], [0.0175, 0.0205, 0.0200, 0.0192, 0.0198, 0.0205, 0.0196, 0.0190, 0.0205, 0.0215, 0.0160], 12, 'cuirnoir', X, dens=1.2)
    M.tour([(0.0065, 0), (0.0060, 0.004)], 10, 'rouge') if False else None; M.boite((-0.0075, 0.503, 0.0165), (0.0095, 0.0095, 0.0100), 'rouge', 0.002, dens=0.8); M.boite((0.0075, 0.503, 0.0165), (0.0095, 0.0095, 0.0100), 'noir', 0.002, dens=0.8); M.boite((0, 0.470, -0.020), (0.0100, 0.0220, 0.0100), 'noirmat', 0.002, dens=0.7)
    P.moule('manche', M); P.pose('manche', T(*b), c)
    M = Maille(); n = 7; M.tour([(0.074 - 0.050 * k / n + (0.006 if k % 2 else -0.004), 0.092 * k / n) for k in range(n + 1)], 16, 'cuirnoir', dens=0.5, tete=False, use=[0.4] * n); P.moule('soufflet', M); P.pose('soufflet', repere((0, -1.052, -0.300), X, (0, 0, -1)))
    # barre de torsion et bielles de commande : la mécanique est à nu
    M = Maille(); M.tube([(0, -1.015, -0.34), (0, -1.015, 0.42)], 0.014, 0.014, 10, 'tube', X, dens=0.6, lum=0.5)
    for s in (-1, 1): M.tube([(s * 0.12, -1.00, -0.62), (s * 0.17, -1.005, 0.40)], 0.0045, 0.0045, 6, 'boucle', X, dens=0.4, lum=0.4); M.tube([(s * 0.10, -0.90, -0.80), (s * 0.24, -0.94, -0.10), (s * 0.30, -0.95, 0.44)], 0.0016, 0.0016, 4, 'boucle', X, dens=0.3, lum=0.4)
    P.fixe('bielles', M)


def gaz():
    m = repere((-0.352, -0.480, -0.300), (0, 0, -1), Y)      # x vers l’avant, z vers l’axe de l’avion
    M = Maille(); M.plaque(contour(0.215, 0.100, 0.018, 3), 0.022, 'carbone', 0.002, z0=-0.022, dens=1.0); f = P.fixe('fac_gaz', M, m, lambda d: [d.rect(-0.094, y - 0.003, 0.094, y + 0.003, (6, 6, 7), r=0.003, creux=-0.0006) for y in ()])
    M = Maille(); M.boite((0, -0.012, 0.010), (0.150, 0.052, 0.020), 'noir', 0.005, rayon=0.012, n=2, dens=0.8); P.fixe('bloc_gaz', M, m)
    for k, (n, cl, mat, h, de, a, pos, sup) in enumerate((('gaz1.1', 'moteur1.gaz', 'noir', 0.128, -30, 34, 0.5, {}), ('pas', None, 'bleu', 0.108, -28, 30, 0.9, {}), ('melange', 'moteur1.robinet', 'rouge', 0.096, -28, 30, 1.0, {'tirette': 1}))):
        x, z = 0.0, 0.0245 + k * 0.0155; q = m @ T(x, -0.020, z); M = Maille(); M.boite((0, h * 0.44, 0), (0.0100, h * 0.88, 0.0032), 'boucle', 0.0008, dens=0.6)
        if k == 0: M.tube([(0, h - 0.020, 0.0), (0, h + 0.004, 0.004), (0, h + 0.030, 0.007), (0, h + 0.042, 0.007)], [0.012, 0.0185, 0.0185, 0.0110], [0.012, 0.0175, 0.0175, 0.0100], 12, mat, X, dens=1.1)
        else: M.tour([(0.0060, -0.006), (0.0120, -0.0055), (0.0135, 0.0), (0.0120, 0.0055), (0.0060, 0.006)], 14, mat, use=[0.3, 0.7, 0.7, 0.3], fond=True, dens=1.0); M.v = [(x_, y_ + (h if i >= len(M.v) - 70 else 0), z_) for i, (x_, y_, z_) in enumerate(M.v)]
        P.moule('levier_' + n.split('1')[0], M); P.pose('levier_' + n.split('1')[0], q, P.piece(n, 'rot', q, Z, (0, 0, 0), -de, -a, cl, None, pos=pos, **sup))
    for x, y, t in ((0.070, 0.034, 'PLEIN GAZ'), (-0.074, 0.034, 'RALENTI')): P.texte(f, t, x, y, 0.0040, z=0.0008)
    P.texte(f, 'GAZ — PAS — MÉLANGE', 0, -0.0430, 0.0036, z=0.0008)
    # verrou de verrière, à droite, et robinet d’essence
    m = repere((0.352, -0.455, -0.300), (0, 0, 1), Y); M = Maille(); M.plaque(contour(0.150, 0.070, 0.014, 3), 0.018, 'carbone', 0.002, z0=-0.018, dens=1.0); f = P.fixe('fac_verrou', M, m); M = Maille(); M.tour([(0.013, 0), (0.012, 0.010)], 12, 'boucle'); M.tube([(0, 0, 0.010), (0.030, 0.004, 0.016), (0.072, 0.010, 0.016), (0.084, 0.011, 0.012)], [0.007, 0.0075, 0.0085, 0.005], [0.006, 0.0065, 0.0075, 0.004], 9, 'rouge', Y, dens=0.9); P.moule('verrou', M); P.pose('verrou', f @ T(-0.036, 0, 0)); P.texte(f, 'VERRIÈRE', 0.020, 0.0250, 0.0044, z=0.0008); P.texte(f, 'VERROUILLÉE', 0.020, -0.0200, 0.0036, (120, 220, 130), z=0.0008)
    m = repere((0.372, -0.640, -0.260), (0, 0, 1), Y); M = Maille(); M.plaque(contour(0.090, 0.090, 0.020, 3), 0.016, 'rouge', 0.002, z0=-0.016, dens=0.8); f = P.fixe('fac_robinet', M, m); M = Maille(); M.tour([(0.016, 0), (0.015, 0.010)], 14, 'boucle'); M.boite((0.012, 0, 0.014), (0.060, 0.013, 0.010), 'boucle', 0.003, rayon=0.005, n=2); P.moule('robinet', M); P.pose('robinet', f, P.piece('robinet.main', 'rot', f, Z, (0, 0, 0), 90, 0, 'moteur1.robinet', None, pos=1)); P.texte(f, 'ESSENCE', 0, 0.0320, 0.0052, z=0.0008, gras=700); P.texte(f, 'OUVERT', 0.0230, -0.0210, 0.0036, z=0.0008)


manche(); gaz(); pedales(P, 0, -0.900, -0.840, 0.150)


# ===================================================================== 5. sièges baquets et harnais six points
def baquet(harnais=True):
    A = Maille(); do = repere((0, 0.335, 0.250), (-1, 0, 0), nn((0, 1, 0.36)))
    # coque de carbone : assise et dossier d’un seul tenant, bords relevés
    C = lisse([(0, 0.030, -0.255), (0, -0.030, -0.14), (0, -0.050, 0.02), (0, 0.010, 0.135), (0, 0.17, 0.205), (0, 0.42, 0.292), (0, 0.66, 0.375)], 15); W = np.interp(np.linspace(0, 1, 15), [0, 0.3, 0.6, 0.85, 1], [0.185, 0.205, 0.212, 0.205, 0.165]); G = []
    for p, w, q in zip(C, W, np.gradient(C, axis=0)): n = nn(np.cross(X, q)); n = n if n[1] > 0 or n[2] < 0 else -n; G.append([p + (t * w, 0, 0) + n * (0.075 * abs(t) ** 5) for t in (-1, -0.93, -0.8, -0.5, 0, 0.5, 0.8, 0.93, 1)])
    Q = Maille(); Q.nappe(G, 'carbone', dens=0.7, lum=0.7, inverse=True); A.ajoute(Q); Q = Maille(); Q.nappe([[np.array(p) - (0, 0.006, -0.006) for p in r] for r in G], 'carbonemat', dens=0.4, lum=0.5); A.ajoute(Q)
    for s in (0, 8): Q = Maille(); Q.tube([r[s] for r in G], 0.0060, 0.0060, 6, 'noirmat', X, dens=0.5, lum=0.5); A.ajoute(Q)
    # coussins : noir, bandes rouges
    Q = Maille(); Q.coussin(0.330, 0.340, 0.060, 'cuirnoir', 0.010, nx=6, ny=6, creuse=0.014, dens=0.8, lum=0.7, plis=0.002); A.ajoute(Q, repere((0, -0.046, -0.050), X, (0, 0.10, -1)))
    Q = Maille(); Q.coussin(0.300, 0.440, 0.050, 'cuirnoir', 0.012, nx=6, ny=7, creuse=0.010, dens=0.8, lum=0.7, plis=0.002); A.ajoute(Q, do @ T(0, -0.035, 0.004))
    for t in (-1, 1): Q = Maille(); Q.coussin(0.030, 0.400, 0.056, 'rougecuir', 0.012, nx=2, ny=6, dens=0.7, lum=0.6); A.ajoute(Q, do @ T(t * 0.095, -0.035, 0.012))
    Q = Maille(); Q.coussin(0.190, 0.120, 0.050, 'rougecuir', 0.012, nx=4, ny=4, dens=0.7, lum=0.6); A.ajoute(Q, do @ T(0, 0.285, 0.006))
    if harnais:
        Q = Maille()
        for s in (-1, 1):
            sangle(Q, [app(do, (s * 0.060, 0.330, 0.020)), app(do, (s * 0.066, 0.215, 0.074)), app(do, (s * 0.074, 0.05, 0.070)), app(do, (s * 0.066, -0.13, 0.082)), (s * 0.034, 0.075, 0.060), (s * 0.014, 0.052, 0.020)], 0.0240, X, n=12)          # bretelles
            Q.boite(tuple(app(do, (s * 0.071, 0.020, 0.075))), (0.058, 0.034, 0.008), 'boucle', 0.002, rayon=0.004, n=1)                                                                       # passants
            sangle(Q, [(s * 0.215, -0.020, 0.105), (s * 0.170, 0.036, 0.070), (s * 0.095, 0.046, 0.030), (s * 0.024, 0.043, 0.006)], 0.0240, Z, n=8)                                               # ventrale
            sangle(Q, [(s * 0.055, -0.020, -0.215), (s * 0.045, 0.020, -0.150), (s * 0.026, 0.034, -0.070), (s * 0.010, 0.042, -0.014)], 0.0190, X, n=7)                                          # sous-cutales
            Q.boite((s * 0.122, 0.046, 0.044), (0.040, 0.010, 0.054), 'boucle', 0.0025, rayon=0.004, n=1)
        # cliquet de serrage sur la ventrale, à gauche
        Q.tube([(-0.150, 0.056, 0.030), (-0.150, 0.060, 0.088)], 0.009, 0.009, 10, 'boucle', X, dens=0.7); Q.boite((-0.170, 0.060, 0.058), (0.052, 0.006, 0.040), 'boucle', 0.002, dens=0.7); A.ajoute(Q)
        # boucle ronde à déverrouillage rotatif
        b = repere((0, 0.050, 0.002), X, (0, 0.28, -0.96)); Q = Maille(); Q.tour([(0.0340, 0), (0.0350, 0.006), (0.0330, 0.012), (0.0240, 0.014), (0.0235, 0.018), (0.0200, 0.020)], 22, 'boucle', use=[0.2, 0.7, 0.4, 0.2, 0.6]); Q.boite((0, 0, 0.0215), (0.036, 0.0085, 0.006), 'rouge', 0.002); A.ajoute(Q, b)
    return A


P.fixe('siege', baquet(), T(0, -0.760, 0.060))
A2 = Maille(); A2.ajoute(baquet(False)); P.fixe('siege_ar', A2, T(0, -0.780, 0.88))
for k in 'plancher flanc_basD flanc_hautD plage cloison'.split(): P.moules[k].retourner()
P.facteur = {'casquette': 1.0, 'planche': 1.9, 'fac_*': 1.8, 'bourrelet': 1.6, 'cad_*': 1.6, 'manche': 1.6, 'levier*': 1.5, 'touche': 1.4, 'molette*': 1.5, 'rheostat': 1.5, 'large_*': 1.6, 'bascule*': 1.4, 'siege': 1.0, 'siege_ar': 0.5, 'plancher': 0.7, 'flanc_haut*': 1.1, 'flanc_bas*': 0.8, 'treillis': 0.9, 'cloison': 0.4, 'plage': 0.7, 'jonc': 1.0}
VERRE = [[bulle(z, t) for t in np.linspace(-1, 1, 15)] for z in BZ]

VUES = {'pilote': (OEIL, 0, -5, 54), 'large': ((0.0, 0.06, 0.42), 0, -14, 76), 'bas': (OEIL, 0, -55, 66), 'gauche': (OEIL, -80, -16, 62), 'droite': (OEIL, 75, -20, 62), 'arriere': ((0, 0.05, -0.30), 175, -14, 72), 'planche': ((0, -0.14, -0.22), 0, -18, 46)}
if __name__ == '__main__':
    lancer(P, VUES, (OEIL, (0.10, 0.02, -0.05), (0, 0.10, 0.30), (0, -0.12, -0.30), (-0.12, -0.10, 0.05)), {'oeil': {'x': 0, 'y': 0, 'z': 0, 'fov': 54, 'tangage': -5}, 'verre': {'rangs': len(VERRE), 'cols': len(VERRE[0]), 'p': [round(float(v), 4) for r in VERRE for p in r for v in p]}, 'boite': [0.42, 0.32, -1.06, 0.95, 1.30], 'toiles': {
        'vive': {'l': 1024, 'h': 512, 'zones': {n: [i % 4 * 256, i // 4 * 256, 256, 256] for i, n in enumerate(('cadran_vitesse', 'cadran_gmetre', 'cadran_alti', 'cadran_tours', 'cadran_virage', 'cadran_cap'))}},
        'lente': {'l': 1024, 'h': 300, 'zones': {**{n: [i * 194, 0, 192, 192] for i, n in enumerate(('cadran_admission', 'cadran_culasse', 'cadran_essence', 'cadran_ampere'))}, 'radio_simple': [0, 200, 380, 90]}}}}, (0.0, 0.02, -0.20))
