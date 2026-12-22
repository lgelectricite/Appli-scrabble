"""
Poste « amphibie » : Pélican (bombardier d’eau bimoteur à hélices). Poste original, dessiné par programme.

    POSTE=…/am-travail MATIERES=…/ck-matieres/src python amphibie.py geo | sens | atlas | rendre [vue…] | cuire jour|nuit|sonde | paquet

Un avion de travail : tôle peinte vert-de-gris et rivets apparents, montants épais, grandes vitres à coins ronds et deux lucarnes de toit, planche
ancienne d’une seule pièce où l’on a encastré des écrans modernes (les vieux trous sont bouchés par des platines), manettes de gaz et d’hélices
pendues au plafond, commandes de l’écope et du largage à bandes jaunes et noires, gros volants, sel et coulures d’eau.
"""
import sys
from commun import *
import commun

_n = commun._n

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
OEIL = (-0.50, 0.040, 0.0)
ECL = 'PaintedMetal004'                                                                     # peinture écaillée (CC0)
matieres_communes()
CR = (82, 84, 68)                                                                           # crasse : huile, poussière et sel
matiere('tole', (134, 143, 124), 'Plastic013A', 0.20, 0.20, (0.50, 0.20), 0.00016, usure=((158, 163, 148), 0.5), alea=0.10, taches=(CR, 0.30))         # peau intérieure, vert-de-gris
matiere('montant', (104, 115, 99), 'Plastic013A', 0.18, 0.20, (0.46, 0.22), 0.00016, usure=((146, 150, 138), 0.55), alea=0.08, taches=(CR, 0.30))
matiere('bride', (128, 136, 120), 'Plastic013A', 0.16, 0.18, (0.44, 0.22), 0.00012, usure=((150, 155, 142), 0.45), alea=0.08, taches=(CR, 0.30))                       # cadres boulonnés des vitres
matiere('planche', (94, 98, 94), 'Plastic012A', 0.16, 0.34, (0.60, 0.22), 0.00020, usure=((168, 170, 168), 1.0), sale=0.4, alea=0.06, eclats=(ECL, 0.26, (166, 167, 160), 0.6))            # vieille planche à peinture craquelée
matiere('facade', (106, 110, 105), 'Plastic012A', 0.16, 0.30, (0.55, 0.22), 0.00012, usure=((170, 172, 170), 0.8), alea=0.06, eclats=(ECL, 0.24, (172, 172, 164), 0.4), taches=((72, 72, 66), 0.32))
matiere('jaune_p', (214, 162, 30), 'Plastic013A', 0.10, 0.3, (0.44, 0.25), 0.00006, usure=((150, 146, 134), 0.95), alea=0.05, eclats=(ECL, 0.30, (128, 126, 118), 0.8))
matiere('rouge_p', (176, 32, 24), 'Plastic013A', 0.10, 0.3, (0.42, 0.25), 0.00006, usure=((196, 150, 140), 0.9), alea=0.05, eclats=(ECL, 0.30, (150, 146, 140), 0.7))
matiere('bleu_p', (44, 84, 138), 'Plastic013A', 0.10, 0.4, (0.40, 0.25), 0.00004, usure=((120, 140, 164), 0.8), alea=0.05)
matiere('bakelite', (44, 41, 39), 'Leather026', 0.18, 0.10, (0.40, 0.12), 0.00005, usure=((92, 78, 62), 0.6), alea=0.05)                                                                   # volants : noir brillant, bruni par les mains
matiere('acier', (134, 138, 140), 'Metal009', 0.22, 0.6, (0.40, 0.28), 0.00003, metal=0.9, usure=((190, 192, 194), 0.5))
matiere('noirplan', (42, 44, 45), 'Leather037', 0.22, 0.20, (0.80, 0.10), 0.00012, usure=((84, 82, 78), 0.45), sale=0.5, alea=0.06)                                                          # dessus de planche, antireflet
matiere('gaine', (58, 66, 70), 'Fabric030', 0.05, 0.9, (0.62, 0.15), 0.0004, sale=0.5, alea=0.08)
matiere('skai', (76, 64, 52), 'Leather037', 0.22, 0.55, (0.56, 0.25), 0.0005, usure=((128, 110, 88), 0.6), sale=0.45, alea=0.06)
matiere('toile', (116, 108, 86), 'Fabric030', 0.10, 0.9, (0.93, 0.12), 0.0006, sale=0.5, alea=0.07)
matiere('lino', (74, 78, 76), 'Rubber004', 0.24, 0.6, (0.78, 0.2), 0.0002, usure=((130, 130, 126), 0.5), sale=0.7, alea=0.09, eclats=(ECL, 0.7, (128, 128, 122), 0.6))
matiere('gilet', (222, 146, 26), 'Fabric061', 0.06, 0.6, (0.80, 0.15), 0.0004, sale=0.4)
matiere('adhesif', (204, 194, 160), 'Plastic018B', 0.3, 0.3, (0.8, 0.2), 0.0, sale=0.6)
matiere('creme', (196, 192, 176), 'Plastic013A', 0.10, 0.3, (0.46, 0.25), 0.00005, usure=((150, 140, 122), 0.6), alea=0.05)
P = Poste('amphibie', dens=800, larg_lum=1536, haut_lum=1536)
pieces_communes(P)
GEN = np.random.default_rng(41)


# ===================================================================== traces : écailles, coulures, sel, rivets (décalcomanies)
def symboles():
    """masques en niveaux de gris : la valeur donne l’opacité (0,16 → rien, 0,80 → plein)"""
    from PIL import Image, ImageDraw, ImageFilter
    S = commun.SYMBOLES; r = np.random.default_rng(23); im = lambda a: Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8))
    # rivet : tête ronde vue par son ombre
    n = 26; k = 6; a = Image.new('L', (n * k, n * k), 0); d = ImageDraw.Draw(a); c = n * k / 2; R0 = c * 0.90; d.ellipse((c - R0, c - R0, c + R0, c + R0), fill=170); d.ellipse((c - R0 * 0.80, c - R0 * 0.98, c + R0 * 0.80, c + R0 * 0.62), fill=30); S['§rivet'] = a.resize((n, n), Image.LANCZOS)
    # boulon : ombre portée, tête hexagonale plus sombre d’un côté
    n = 36; a = Image.new('L', (n * k, n * k), 0); d = ImageDraw.Draw(a); c = n * k / 2; R0 = c * 0.92; d.ellipse((c - R0 * 0.94, c - R0 * 0.88, c + R0 * 1.02, c + R0 * 1.06), fill=120); d.ellipse((c - R0 * 0.92, c - R0 * 0.94, c + R0 * 0.92, c + R0 * 0.90), fill=62)
    h = [(c + math.cos(rad(60 * i + 12)) * R0 * 0.62, c + math.sin(rad(60 * i + 12)) * R0 * 0.62) for i in range(6)]; d.polygon(h, fill=40)
    for i, v in enumerate((205, 190, 120, 60, 60, 130)): d.line((h[i], h[(i + 1) % 6]), fill=v, width=int(k * 1.6))
    S['§boulon'] = a.resize((n, n), Image.LANCZOS)
    # éclats de peinture : découpes de la photo, fondues sur les bords
    o = np.asarray(PH.lire(ECL, 'Opacity').resize((1024, 1024), Image.LANCZOS), float) / 255 if MATIERES else np.zeros((1024, 1024))
    yy, xx = np.mgrid[-1:1:96j, -1:1:160j]
    for i, (x, y) in enumerate(((850, 190), (170, 690), (690, 800), (1000, 10))):
        q = np.roll(o, (-y + 48, -x + 80), (0, 1))[:96, :160]; S['§eclat%d' % i] = im(np.clip((q - 0.30) * 2.2, 0, 1) * np.clip(1.7 - 1.6 * np.maximum(np.abs(xx) ** 3, np.abs(yy) ** 3) - 0.3 * np.hypot(xx, yy), 0, 1))
    # coulures d’eau : filets verticaux qui partent d’un joint
    for i in range(3):
        H, W = 176, 72; a = np.zeros((H, W)); y = np.linspace(0, 1, H)
        for _ in range(15):
            x0 = W * (0.10 + 0.80 * r.random()); L = 0.25 + 0.75 * r.random() ** 1.5; w = 1.0 + 3.6 * r.random() ** 2; f = 0.20 + 0.20 * r.random(); x = x0 + np.cumsum(r.normal(0, 0.16, H)); b = np.clip((L - y) / 0.22, 0, 1) * (0.55 + 0.45 * np.clip(y / 0.05, 0, 1)); a = np.maximum(a, f * b[:, None] * np.exp(-((np.arange(W)[None, :] - x[:, None]) / w) ** 2)); e = int(L * (H - 4)); a[max(0, e - 3):e + 2, int(np.clip(x[e], 1, W - 3)):int(np.clip(x[e], 1, W - 3)) + 2] += 0.08
        S['§coulure%d' % i] = im(a + 0.10 * np.clip(1 - y * 3, 0, 1)[:, None] * (np.abs(np.linspace(-1, 1, W)) < 0.85)[None, :] + 0.02)
    # sel : auréoles séchées, liseré plus blanc
    for i in range(2):
        H, W = 104, 176; g = lambda pas, s: bruit(H, W, pas, 1, 300 + i * 10 + s); yy, xx = np.mgrid[-1:1:H * 1j, -1:1:W * 1j]; h = 0.75 - np.hypot(xx, yy * 1.05) + g(34, 1) * 0.42 + g(12, 2) * 0.18 + g(5, 3) * 0.06
        a = np.clip(h * 3, 0, 1) * (0.26 + 0.16 * g(9, 4) + 0.10 * g(3, 5)) + 0.42 * np.exp(-((h - 0.05) / 0.035) ** 2) + 0.22 * np.exp(-((h - 0.30) / 0.03) ** 2); S['§sel%d' % i] = im(a * np.clip(3.2 * (1 - np.maximum(np.abs(xx), np.abs(yy))), 0, 1))


symboles()
SEL, RIV, NU, SUIE, ROUI = (206, 210, 202), (40, 45, 41), (166, 169, 164), (74, 76, 66), (88, 76, 58)


def tache(o, n, haut, nom, l, coul=SEL, angle=0.0, piece=-1, z=0.0008):
    """pose une trace à plat : o point de la paroi, n normale vers la cabine, haut direction du haut, l hauteur (m)"""
    n = _n(n); x = np.cross(haut, n); P.texte(repere(np.asarray(o, float) + n * z, x, np.cross(n, x)), nom, 0, 0, l, coul, z=0, lum=0, angle=angle, piece=piece)


def rivets(a, b, n, pas=0.030, r=0.0058, coul=RIV, nom='§rivet', z=0.0008):
    """ligne de rivets entre deux points d’une paroi de normale n"""
    a, b = np.asarray(a, float), np.asarray(b, float); L = np.linalg.norm(b - a); k = max(1, int(round(L / pas)))
    for i in range(k): tache(a + (b - a) * (i + 0.5) / k, n, Y if abs(_n(n)[1]) < 0.8 else (0, 0, -1), nom, r, coul, z=z)


def plan3(a, b, c): n = _n(np.cross(np.subtract(b, a), np.subtract(c, a))); return n, n @ np.asarray(a, float)


def coin(n, d, x=None, y=None, z=None):
    """point du plan n·p = d dont deux coordonnées sont données"""
    q = [x, y, z]; k = q.index(None); q[k] = 0; q[k] = (d - n @ np.array(q, float)) / n[k]; return np.array(q)


def lisse(P0, n):
    """courbe de Catmull-Rom passant par les points, n points"""
    P0 = np.asarray(P0, float); k = len(P0) - 1; out = []
    for t in np.linspace(0, k, n):
        i = min(int(t), k - 1); f = t - i; a, b, c, d = P0[max(i - 1, 0)], P0[i], P0[i + 1], P0[min(i + 2, k)]; out.append(0.5 * ((2 * b) + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3))
    return np.array(out)


def seg(a, b, x=X):
    """repère d’une surface tendue entre deux points (y, z) du plan de symétrie : origine au milieu, y local de a vers b"""
    a, b = np.array([0, *a], float), np.array([0, *b], float); return repere((a + b) / 2, x, b - a), float(np.linalg.norm(b - a))


# ===================================================================== 1. coque et vitrages (côté gauche, x < 0 ; l’autre en miroir)
def vitrages():
    F = [(-0.052, -0.345, -1.075), (-0.052, 0.350, -0.725), (-0.824, -0.299, -0.887)]; n, d = plan3(*F); F1 = [F[2], F[0], F[1], coin(n, d, x=-0.712, y=0.340)]
    S = [(-0.9445, -0.290, -0.824), (-1.122, -0.262, -0.070), (-0.8085, 0.335, -0.527)]; n, d = plan3(*S); S1 = [S[1], S[0], S[2], coin(n, d, y=0.325, z=-0.085)]
    A = [(-1.140, -0.255, 0.090), (-1.158, -0.245, 0.560), (-0.938, 0.318, 0.120)]; n, d = plan3(*A); A1 = [A[1], A[0], A[2], coin(n, d, y=0.305, z=0.500)]
    return [np.array(q, float) for q in (F1, S1, A1)]


VIT = vitrages()                                       # face, côté, arrière ; coins : bas arrière, bas avant, haut avant, haut arrière
SEUIL = [np.array(q, float) for q in ((0, -0.400, -1.075), (-0.894, -0.350, -0.862), (-1.140, -0.318, 0.010), (-1.166, -0.300, 0.650))]
LINTEAU = [np.array(q, float) for q in ((0, 0.408, -0.690), (-0.764, 0.396, -0.556), (-0.908, 0.386, 0.018), (-0.940, 0.372, 0.590))]
ZR = 1.22                                              # cloison arrière
TOIT = [np.array(q, float) for q in ((-0.735, 0.456, -0.440), (-0.320, 0.500, -0.420), (-0.320, 0.545, 0.060), (-0.800, 0.493, 0.060))]       # tuile de la lucarne
_nt, _dt = plan3(*TOIT[:3])
LUC = np.array([coin(_nt, _dt, x=a, z=b) for a, b in ((-0.728, 0.000), (-0.678, -0.372), (-0.392, -0.366), (-0.392, 0.000))])


def tableau_vitre(W, s=1):
    """normale vers la cabine et repère du plan d’une vitre (x de l’arrière vers l’avant)"""
    W = np.asarray(W, float) * (s, 1, 1); n = _n(np.cross(W[1] - W[0], W[2] - W[0])); n = n if n @ (W.mean(0) - (0, 0, -0.1)) < 0 else -n; x = _n(W[1] - W[0]); return n, repere(W.mean(0), x, np.cross(n, x))


def cadre_vitre(W, ext, s, ra, br, cp=5):
    """baie complète : joint de caoutchouc, bride boulonnée, retour du montant jusqu’aux bords de la tuile"""
    n = _n(np.cross(W[1] - W[0], W[2] - W[0])); n = n if n @ (W.mean(0) - (0, 0, -0.1)) < 0 else -n; x = _n(W[1] - W[0]); r = repere(W.mean(0), x, np.cross(n, x)); q = app(np.linalg.inv(r), W)[:, :2]
    d = 0.5 * np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]) > 0; q, ext = (q, ext) if d else (q[::-1], ext[::-1]); sz = 1 if r[:3, 2] @ n > 0 else -1; c0 = arrondir(q, ra, cp); N = len(c0); out = []
    for i in range(4):
        a, o, b = ext[i - 1], ext[i], ext[(i + 1) % 4]
        for t in (-0.18, -0.10, -0.035, 0, 0.06, 0.16): out.append(o + ((a - o) * -t if t < 0 else (b - o) * t))
    out = np.array(out); f = lambda dd, z: app(r, np.column_stack([decale(c0, -dd), np.full(N, z * sz)]))
    bo = [f(0, 0.001), f(0.0025, 0.0085), f(0.0100, 0.0085), f(0.0125, 0.0035), f(0.0125 + br, 0.0042), f(0.0130 + br, 0.0125), f(0.0170 + br, 0.0165)]
    u = bo[-1]; e = np.minimum(np.linalg.norm(out - u, axis=1), 0.08)[:, None]; bo += [u + (out - u) * 0.30 + n * e * 0.10, u + (out - u) * 0.72 + n * e * 0.07, out]
    if s < 0: bo = [b * (-1, 1, 1) for b in bo]
    M = Maille(); M.sym = True; bo = bo if s > 0 else [b[::-1] for b in bo]
    M.anneaux(bo, 'montant', 'bbbpbbppp', repere_plan=r if s > 0 else MIROIR @ r, mats=['joint', 'joint', 'joint', 'bride'] + ['montant'] * 5, use=[0, 0.5, 0, 0.55, 0.9, 0.6, 0.25, 0, 0], lum=0.75, dens=0.62); return M


def boulons(W, s, ra, dd, pas, cp=5, h=0.0085, nom='§boulon', coul=(30, 33, 31), garde=None):
    """boulons de la bride, posés à la distance dd du jour de la vitre"""
    n, r = tableau_vitre(W, s); q = app(np.linalg.inv(r), np.asarray(W) * (s, 1, 1))[:, :2]; q = q if np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]) > 0 else q[::-1]; sz = 1 if r[:3, 2] @ n > 0 else -1
    c = decale(arrondir(q, ra, cp), -dd); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.roll(c, -1, 0) - c, axis=1))]); K = int(L[-1] / pas); cc = np.vstack([c, c[:1]])
    for i in range(K):
        t = (i + 0.5) / K * L[-1]; o = app(r, np.array([[np.interp(t, L, cc[:, 0]), np.interp(t, L, cc[:, 1]), 0.0046 * sz]]))[0]
        if garde is None or garde(o): tache(o, n, Y if abs(n[1]) < 0.8 else (0, 0, -1), nom, h, coul, angle=(i * 47) % 60, z=0.0)


BRIDE = (0.020, 0.028, 0.032)
def coque():
    for s, g in ((1, 'G'), (-1, 'D')):
        for k, W in enumerate(VIT):
            P.fixe('baie%s%d' % (g, k), cadre_vitre(W, [SEUIL[k + 1], SEUIL[k], LINTEAU[k], LINTEAU[k + 1]], s, 0.070 if k else (0.075, 0.060, 0.060, 0.075), BRIDE[k])); P.vitre(g + 'FSA'[k], W * (s, 1, 1), 'F' if k == 0 else g); boulons(W, s, 0.070, 0.0125 + BRIDE[k] * 0.5, 0.062 if k < 2 else 0.080)
        P.fixe('baie%sT' % g, cadre_vitre(LUC, [TOIT[3], TOIT[0], TOIT[1], TOIT[2]], s, 0.055, 0.026)); P.vitre(g + 'T', LUC * (s, 1, 1), g); boulons(LUC, s, 0.055, 0.0255, 0.070)


coque()


def montants():
    """montant central boulonné, renforts des montants de côté, poignées de maintien"""
    a, b = np.array((0, -0.405, -1.062)), np.array((0, 0.402, -0.672)); y = _n(b - a); z = _n(np.cross(X, y)); r = repere((a + b) / 2, X, y); L = np.linalg.norm(b - a)
    M = Maille(); q = arrondir([(-0.027, 0), (0.027, 0), (0.0235, 0.030), (0.0125, 0.040), (-0.0125, 0.040), (-0.0235, 0.030)], 0.004, 1); t = np.linspace(-L / 2, L / 2, 5); M.anneaux([np.column_stack([q[:, 0] * k, np.full(len(q), v), q[:, 1] * k]) for v, k in zip(t, (1.25, 1.02, 1.0, 1.02, 1.25))], 'montant', 'bbbb', use=[0.55] * 4, dens=0.8, lum=0.8); P.fixe('meneau', M, r)
    for v in np.linspace(-L / 2 + 0.10, L / 2 - 0.06, 9): P.texte(r @ T(0, v, 0.0405), '§boulon', 0, 0, 0.0095, (30, 33, 31), lum=0, angle=(v * 9000) % 60)
    for i, v in enumerate((0.02, -0.16, 0.17)): P.texte(r @ T(0.003 * (i - 1), v, 0.0403), '§eclat%d' % i, 0, 0, 0.016, NU, lum=0, angle=90 + 20 * i)
    for s, g in ((1, 'G'), (-1, 'D')):
        for k, (h, l) in enumerate(((0.50, 0.066), (0.30, 0.060))):
            A, B = VIT[k][0] * 0.5 + VIT[k + 1][1] * 0.5, VIT[k][3] * 0.5 + VIT[k + 1][2] * 0.5; y = _n(B - A); n = -(A + B) / 2; n = _n(n - y * (n @ y)); D = np.linalg.norm(B - A); w0, w1 = (np.linalg.norm(VIT[k][i] - VIT[k + 1][j]) for i, j in ((0, 1), (3, 2))); o = (A + B) / 2 + n * 0.0165
            m = repere(o, np.cross(y, n), y); f0, f1 = w0 / 2 - 0.052, w1 / 2 - 0.046; M = Maille(); M.plaque(arrondir([(-f0, -D / 2), (f0, -D / 2), (f1, D / 2), (-f1, D / 2)], 0.012, 2), 0.0440, 'montant', 0.0016, z0=-0.0380, dens=0.85, lum=0.85)
            P.fixe('renfort%s%d' % (g, k), M, m if s > 0 else MIROIR @ m); mm = m @ T(0, 0, 0.0062)
            for v in np.linspace(-D / 2 + 0.022, D / 2 - 0.022, 9):
                for u in (-1, 1): e = (f0 + (f1 - f0) * (v / D + 0.5)) - 0.0095; q = app(mm, (u * e, v, 0)) * (s, 1, 1); tache(q, n * (s, 1, 1), y * (s, 1, 1), '§boulon', 0.0092, (30, 33, 31), angle=(v * 7000 + u * 20) % 60, z=0.0003)
            for i in range(3): q = app(mm, ((-1) ** i * 0.006, D * (0.30 - 0.30 * i) + 0.03, 0)) * (s, 1, 1); tache(q, n * (s, 1, 1), y * (s, 1, 1), '§eclat%d' % ((i + k) % 4), 0.020, ROUI if i == 1 else NU, angle=80 + 25 * i, z=0.0004)
            if k == 0:
                ys, ns = y * (s, 1, 1), n * (s, 1, 1); q = repere(app(m, (0, -0.232, 0.0064)) * (s, 1, 1), np.cross(ys, ns), ys); placard(q, 'KM/H', (('MAXIMALE', '407'), ('VOLETS, TRAIN', '250'), ('ÉCOPAGE', '120 – 200'), ('APPROCHE', '157')) if s > 0 else (('LARGAGE', '200'), ('ÉCOPAGE', '120 – 200'), ('PLEIN EN', '12 S'), ('HAUTEUR', '30 M')), min(2 * f0 - 0.004, 0.048)); print('placard : %.3f m de large' % min(2 * f0 - 0.004, 0.048)) if s > 0 else 0
            if k == 0: P.pose('poignee', repere(app(m, (0, 0.045, 0.036)) * (s, 1, 1), np.cross(y * (s, 1, 1), n * (s, 1, 1)), y * (s, 1, 1)) @ E(1, 1.25, 1))


def placard(m, titre, lignes, l):
    """plaque gravée tout en hauteur, blanche sur noir : intitulé, puis chiffre en jaune"""
    h = 0.0100 + 0.0142 * len(lignes); v = lambda e: [(0, -(h - e) / 2), (0, (h - e) / 2)]; a = l - 0.0016
    P.trait(m, [(0, -(h - l) / 2), (0, (h - l) / 2)], l, (150, 153, 148), 0.0002, 0); P.trait(m, [(0, -(h - 0.0016 - a) / 2), (0, (h - 0.0016 - a) / 2)], a, (26, 27, 28), 0.0005, 0); P.texte(m, titre, 0, h / 2 - 0.0055, 0.0036, (236, 236, 228), z=0.0009, gras=800, lum=0.15, larg=l - 0.005)
    for i, (t, c) in enumerate(lignes): y = h / 2 - 0.0125 - i * 0.0142; P.texte(m, t, 0, y, 0.0030, (214, 214, 206), z=0.0009, lum=0.15, larg=l - 0.005); P.texte(m, c, 0, y - 0.0062, 0.0054, (255, 214, 110), z=0.0009, gras=800, lum=0.15, larg=l - 0.005)


def moule_poignee():
    M = Maille(); M.tube(lisse([(0, -0.105, -0.030), (0, -0.100, -0.004), (0, -0.075, 0.012), (0, 0.075, 0.012), (0, 0.100, -0.004), (0, 0.105, -0.030)], 9), 0.0085, 0.0085, 8, 'acier', X, False, dens=0.8); M.tube([(0, -0.062, 0.012), (0, 0, 0.0125), (0, 0.062, 0.012)], 0.0118, 0.0118, 8, 'bakelite', X, True, dens=0.9)
    for v in (-1, 1): M.boite((0, v * 0.107, -0.030), (0.030, 0.034, 0.006), 'acier', 0.0015, '-z', rayon=0.008, dens=0.6)
    P.moule('poignee', M)


moule_poignee(); montants()


# ===================================================================== 2. dessus de planche
def y_levre(x): a = abs(x); return -0.173 - 0.040 * np.clip((a - 0.56) / 0.34, 0, 1.2) ** 2


def z_levre(x): a = abs(x); return -0.622 - 0.018 * np.clip((a - 0.70) / 0.2, 0, 1) ** 2 - 0.120 * np.clip((a - 0.83) / 0.09, 0, 1) ** 2


def casquette():
    M = Maille(); M.sym = True; e = np.array([0.915, 0.895, 0.86, 0.80, 0.70, 0.58, 0.46, 0.34, 0.26, 0.18, 0.10]); xs = np.concatenate([-e, [0], e[::-1]]); G = []
    for x in xs:
        a = abs(x); y, z = y_levre(x), z_levre(x); t = np.clip(a / 0.90, 0, 1); zb, yb = -1.072 + 0.196 * t ** 1.2, -0.392 + 0.046 * t
        G.append([(x, yb, zb), (x, y * 0.42 + yb * 0.58 + 0.012, z * 0.45 + zb * 0.55), (x, y - 0.012, z - 0.120), (x, y - 0.001, z - 0.034), (x, y, z - 0.017), (x, y - 0.0040, z - 0.0045), (x, y - 0.0100, z), (x, y - 0.0155, z - 0.0040), (x, y - 0.0185, z - 0.016), (x, y - 0.0200, z - 0.110)])
    M.nappe(np.array(G).transpose(1, 0, 2), 'noirplan', inverse=True, dens=0.72, lum=0.9); return M, np.array(G).transpose(1, 0, 2)


MC, GCAS = casquette()
def peindre_casquette(d):
    v = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(GCAS, axis=0), axis=2).mean(1))]); L = d.b[0]
    d.couture([(0.01, v[3] - 0.004), (L - 0.01, v[3] - 0.004)], 0.0070, (112, 104, 90)); d.couture([(0.01, v[8]), (L - 0.01, v[8])], 0.0070, (112, 104, 90)); d.ligne([(0, v[3] - 0.010), (L, v[3] - 0.010)], 0.0012, (12, 12, 12), creux=-0.0005)
    for q in (0.27, 0.50, 0.73): d.ligne([(L * q, 0), (L * q, v[3])], 0.0014, (10, 10, 11), creux=-0.0006)
P.fixe('casquette', MC, peinture=peindre_casquette)


# ===================================================================== 3. planche de bord
PLA = repere((0, -0.372, -0.716), X, (0, math.cos(rad(12)), -math.sin(rad(12)))); EP = 0.004
def facade(nom, l, h, x, y, rep, peint=None, mat='facade', z=0.0, r=0.0022, ep=0.0030, fix='vis', dens=1.0, lum=1.15):
    M = Maille(); M.plaque(contour(l, h, r, 2), ep, mat, 0.0008, dens=dens, lum=lum); m = rep @ T(x, y, z)

    def f(d):
        if peint: peint(d)
        for a in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            q = (a[0] * (l / 2 - 0.0070), a[1] * (h / 2 - 0.0070))
            if fix == 'vis': d.vis(*q, 0.0026)
            elif fix == 'quart': d.quart(*q, min(0.0040, h * 0.075))
    P.fixe(nom, M, m, f); return m @ T(0, 0, ep)


def afficheur(m, nom, x, y, l, h, bord=0.0026):
    """petit écran encastré dans un cadre noir"""
    k = 'cadre_%s' % nom; M = Maille(); M.cadre(contour(l + 2 * bord, h + 2 * bord, 0.0014, 1), contour(l, h, 0.0006, 1), 0.0022, 0.0020, 'noir', 0.0005, biseau=0.0009, dens=0.8); P.moule(k, M); P.pose(k, m @ T(x, y, 0)); P.ecran(nom, m @ T(x, y, 0), l, h, z=0.0004)


def grand_ecran(nom, m, l, h, b=0.0125):
    """écran moderne : cadre noir épais, neuf, vissé dans la vieille tôle, touches sous la dalle"""
    k = 'ecran_%dx%d' % (round(l * 1000), round(h * 1000))
    if k not in P.moules:
        M = Maille(); M.cadre(contour(l + 2 * b, h + 2 * b, 0.0075, 3), contour(l, h, 0.0030, 3), 0.0130, 0.0060, 'noir', 0.0018, biseau=0.0042, dens=0.95, lum=1.2, mat2='noirmat')

        def f(d):
            for x in (-0.5, 0.5):
                for y in (-0.5, 0.5): d.vis(x * (l + b * 1.0), y * (h + b * 1.0), 0.0019, 'fente')
            for i in range(5): d.rect((i - 2) * l * 0.17 - 0.0085, -h / 2 - b * 0.82, (i - 2) * l * 0.17 + 0.0085, -h / 2 - b * 0.34, (54, 56, 58), 0.0010, creux=0.0004, rug=0.4)
            d.rond(l / 2 - 0.006, -h / 2 - b * 0.58, 0.0019, (44, 46, 50), rug=0.15)
        P.moule(k, M, f)
    P.inst.append({'moule': k, 'm': m, 'piece': -1, 'teinte': 1.0, 'carte': True}); P.ecran(nom, m, l, h, z=0.0070)


def rond(m, nom, x, y, d, titre=None, vis=True, n=22):
    """vieux cadran rond : lunette épaisse vissée"""
    k = 'cadran_%d' % round(d * 1e4); r = d / 2; q = m @ T(x, y, 0)
    if k not in P.moules: M = Maille(); M.anneaux([np.column_stack([cercle(a, n), np.full(n, z)]) for a, z in ((r * 1.20, 0.0), (r * 1.18, 0.0042), (r * 1.10, 0.0060), (r * 1.02, 0.0050), (r * 0.985, 0.0008))], 'noir', use=[0.3, 0.9, 0.5, 0], dens=1.0, lum=1.0); P.moule(k, M)
    P.pose(k, q); P.ecran(nom, q, d, d, z=0.0012, rond=True, passif=True)
    if vis:
        for a in (45, 135, 225, 315): P.texte(q, '§vis', math.cos(rad(a)) * r * 1.40, math.sin(rad(a)) * r * 1.40, 0.0058, (176, 178, 176), lum=0, angle=a * 1.7)
    if titre: P.texte(q, titre, 0, -r * 1.2 - 0.0046, 0.0024)


def platine(m, x, y, d):
    """ancien trou d’instrument bouché par une platine de tôle à quatre vis"""
    k = 'platine_%d' % round(d * 1e3); q = m @ T(x, y, 0)
    if k not in P.moules: M = Maille(); M.tour([(d / 2, 0), (d / 2, 0.0012), (d / 2 - 0.0010, 0.0020)], 20, 'bride', use=[0.4, 0.8], dens=0.9); P.moule(k, M)
    P.pose(k, q)
    for a in (40, 130, 220, 310): P.texte(q, '§vis', math.cos(rad(a)) * d * 0.40, math.sin(rad(a)) * d * 0.40, 0.0056, (60, 62, 60), lum=0, angle=a * 1.7, z=0.0024)


def ruban(m, t, x, y, h=0.0030, fond=(22, 22, 24), coul=(236, 238, 236), angle=0.0, l=None, z=0.0005):
    """étiquette de ruban gaufré collée après coup (ou adhésif écrit à la main si le fond est clair)"""
    l = l or len(t) * h * 0.86 + 0.007; q = m @ T(x, y, 0) @ R(Z, angle); P.trait(q, [(-l / 2 + h, 0), (l / 2 - h, 0)], h * 2.1, fond, z, 0); P.texte(q, t, 0, 0, h, coul, z=z + 0.0003, gras=700, lum=0, larg=l - 0.004)


def rayures(d, x0, y0, x1, y1, e, pas=0.013, dedans=None):
    """bande de danger jaune et noire autour d’un rectangle, puis fond"""
    d.rect(x0, y0, x1, y1, (206, 156, 30), rug=0.5); h = y1 - y0; x = x0 - h
    while x < x1: d.poly([(max(x0, x), y0 + max(0, x0 - x)), (max(x0, min(x1, x + pas / 2)), y0 + max(0, x0 - x - pas / 2)), (max(x0, min(x1, x + pas / 2 + h)), min(y1, y0 + max(0, x1 - x - pas / 2)) if x + pas / 2 + h > x1 else y1), (min(x1, x + h), min(y1, y0 + (x1 - x)) if x + h > x1 else y1)], (26, 26, 26)); x += pas
    d.rect(x0 + e, y0 + e, x1 - e, y1 - e, dedans or (94, 98, 94), 0.0015, rug=0.55)


LE, HE = 0.200, 0.160                                  # écrans de vol
def planche():
    # tôle d’une seule pièce, échancrée au-dessus des genoux, fond noir derrière les découpes
    b = [(-0.875, -0.150), (-0.735, -0.158), (-0.690, -0.120), (-0.330, -0.120), (-0.285, -0.170)]; c = b + [(-x, y) for x, y in b[::-1]] + [(0.875, 0.100), (0.800, 0.158), (-0.800, 0.158), (-0.875, 0.100)]
    M = Maille(); M.plaque(arrondir(c, 0.018, 3), EP, 'planche', 0.0012, z0=-0.0005, flanc=False, dens=0.95, lum=1.2, use=0.75)

    def f(d):
        for s in (-1, 1):
            d.rainure([(s * 0.262, -0.165), (s * 0.262, 0.155)], 0.0011)
            for v in np.arange(-0.145, 0.150, 0.042): d.vis(s * 0.254, v, 0.0026); d.vis(s * 0.270, v, 0.0026)
            for u in np.arange(0.36, 0.70, 0.082): d.vis(s * u, -0.111, 0.0028)
            for v in (-0.13, -0.05, 0.03): d.vis(s * 0.864, v, 0.0030)
        for u in np.arange(-0.78, 0.80, 0.104): d.vis(u, 0.150, 0.0028)
    P.fixe('planche', M, PLA, f); m = PLA @ T(0, 0, EP - 0.0005)
    for s, g in ((-1, 'G'), (1, 'D')):
        grand_ecran('pfd', m @ T(s * 0.612, 0.058, 0), LE, HE); grand_ecran('nd', m @ T(s * 0.382, 0.058, 0), LE, HE)
        # instruments d’origine, gardés en secours sur le bord
        for k, (n, t) in enumerate((('cadran_vitesse', 'VITESSE'), ('cadran_horizon', 'HORIZON'), ('cadran_alti', 'ALTITUDE'))): rond(m, n, s * 0.790, 0.093 - k * 0.078, 0.052, t)
        # sous les écrans : petits cadrans, platines, interrupteurs
        y = -0.072; rond(m, 'cadran_montre', s * 0.690, y, 0.038, None); rond(m, 'cadran_vario', s * 0.632, y, 0.038, None); platine(m, s * 0.574, y - 0.001, 0.046)
        for k, (t, cle) in enumerate((('PHARE', 'phares'), ('VITRE', 'degivrage.sondes'), ('SONDE 2', 'sonde.secours'))): x = s * (0.520 - k * 0.030); bascule(P, m, 'bas%d%s' % (k, g), x, y - 0.004, cle, etat=1 if k < 2 else 0); P.texte(m, t, x, y + 0.0135, 0.0023)
        selecteur(P, m, 'cmd_essuie' + g, s * 0.412, y - 0.002, ['ARRÊT', 'LENT', 'VITE'], 'essuie-glace', False, 0, 40, 0.0165, 0.0023); ruban(m, 'ESSUIE-GLACE', s * 0.412, y - 0.0215, 0.0026)
        for k, (t, c) in enumerate((('PLANCHE', 'lum.tableau'), ('ÉCRANS', 'lum.ecrans'))): molette(P, m, 'rh%d%s' % (k, g), s * (0.352 - k * 0.032), y - 0.002, 'rheostat', c, pos=0.6); P.texte(m, t, s * (0.352 - k * 0.032), y + 0.0135, 0.0022)
    ruban(m, 'ÉCRAN GAUCHE : CAP VRAI', -0.382, 0.1480, 0.0026); ruban(m, 'VOL DE NUIT : BAISSER LES ÉCRANS', 0.612, 0.1480, 0.0026, (204, 194, 160), (40, 40, 46), 0.6)
    M = Maille(); M.boite((0, -0.010, -0.040), (1.72, 0.300, 0.060), 'noirmat', 0.004, dens=0.20, lum=0.4); P.fixe('planche_fond', M, PLA)
    return m


PL = planche()


def alarmes(m, x, y, g):
    for k, (n, l, c) in enumerate((('alarme', 'ALARME', (255, 40, 25)), ('alerte', 'ALERTE', (255, 170, 30)))):
        q = m @ T(x + (k - 0.5) * 0.036, y, 0); pi = P.piece(n + g, 'trans', q, (0, 0, -1), a=0.0014, cle='alarme.acquit', pos=0); P.pose('poussoir_cadre', q @ E(1.62, 1.02, 1)); P.pose('poussoir', q @ E(1.62, 1.02, 1), pi); P.pose('lentille', q @ T(0, 0, 0.0050) @ E(1.62, 2.1, 0.3), P.piece(n + g + '.feu', 'voyant', coul=[round(v / 255, 3) for v in c])); P.texte(q, l, 0, 0, 0.0036, (12, 8, 6), z=0.0056, gras=800, lum=0.0)


def oeil_voyant(m, nom, x, y, coul, titre=None, d=0.013, h=0.0026):
    """gros voyant à facettes, comme sur les vieux avions"""
    if 'oeil_voyant' not in P.moules:
        M = Maille(); M.tour([(0.0082, 0), (0.0082, 0.0040), (0.0068, 0.0050)], 12, 'acier', tete=False, use=[0.4, 0.8], dens=0.8); P.moule('oeil_socle', M); M = Maille(); M.tour([(0.0068, 0.0030), (0.0064, 0.0062), (0.0044, 0.0086)], 12, 'voyant', lampe=3, dens=0.7)
        for c in M.cartes: c['lampe'] = 3
        P.moule('oeil_voyant', M)
    k = d / 0.0136; q = m @ T(x, y, 0) @ E(k, k, 1); P.pose('oeil_socle', q); P.pose('oeil_voyant', q, P.piece(nom, 'voyant', coul=coul))
    if titre:
        for i, t in enumerate(titre.split('|')): P.texte(m, t, x, y - 0.0125 * k - i * h * 1.4, h)


BLEU, VERT, AMBRE, ROUGE, BLANC = (0.20, 0.55, 1.0), (0.15, 1.0, 0.30), (1.0, 0.62, 0.10), (1.0, 0.16, 0.06), (0.95, 0.95, 0.88)


def panneau_eau():
    """le cœur du métier : écope et largage, entre les deux pilotes, côté commandant"""
    l, h = 0.150, 0.196; m = facade('fac_eau', l, h, -0.176, 0.049, PL, lambda d: [rayures(d, -l / 2, -h / 2, l / 2, h / 2, 0.0065), d.rainure([(-0.066, -0.024), (0.066, -0.024)]), d.rect(-0.046, -0.010, -0.022, 0.064, (8, 8, 9), 0.006, creux=-0.0006, rug=0.9)], 'planche', dens=1.1)
    alarmes(m, 0, 0.080, 'G'); P.texte(m, 'ÉCOPE', -0.034, 0.0665, 0.0042, gras=800); P.texte(m, 'RENTRÉE', -0.0555, 0.052, 0.0021, angle=90); P.texte(m, 'SORTIE', -0.0555, 0.004, 0.0021, angle=90)
    # levier d’écope : gros bras jaune, tête en forme de pelle
    M = Maille(); M.tube([(0, 0, -0.010), (0, 0, 0.030), (0, 0, 0.056)], (0.0058, 0.0055, 0.0050), (0.0058, 0.0055, 0.0050), 8, 'acier', X, False, dens=0.8); G = []
    for t in np.linspace(-1, 1, 7): G.append([(t * 0.0215, 0.014 - 0.002 * t * t, 0.052 + 0.010 * t * t), (t * 0.0225, 0.004, 0.054 + 0.012 * t * t), (t * 0.0205, -0.008, 0.060 + 0.010 * t * t), (t * 0.0165, -0.016, 0.068 + 0.006 * t * t)])
    G = np.array(G); D = G + (0, -0.002, 0.0075); B = np.concatenate([G, D[:, ::-1]], 1); M.nappe(np.concatenate([B, B[:, :1]], 1), 'jaune_p', dens=1.0, use=0.65, boucle=True, inverse=True)
    for e in (0, 6): c = M.carte('jaune_p'); i = [M.som(p) for p in B[e]]; w = [(p[1], p[2]) for p in B[e]]; [M.face([i[k] for k in (t[::-1] if e else t)], [w[k] for k in (t[::-1] if e else t)], c, 0.6) for t in trianguler(w)]
    P.moule('levier_ecope', M); q = m @ T(-0.034, 0.027, 0); P.pose('levier_ecope', q, P.piece('ecope', 'rot', q, X, (0, 0, -0.034), -26, 30, 'ecope', ['RENTRÉE', 'SORTIE'], pos=0))
    for k, (n, t, c) in enumerate((('ecope.feu', 'ÉCOPAGE', BLEU), ('eau.plein.feu', 'PLEIN', VERT), ('eau.portes.feu', 'PORTES', AMBRE), ('eau.vide.feu', 'VIDE', BLANC))): oeil_voyant(m, n, 0.016 + (k % 2) * 0.036, 0.052 - (k // 2) * 0.034, c, t)
    P.texte(m, '120 À 200 KM/H', 0.034, -0.0045, 0.0026, (255, 206, 90), gras=700); P.texte(m, 'TRAIN RENTRÉ', 0.034, -0.0095, 0.0024, (255, 206, 90)); P.texte(m, 'VOLETS ÉCOPAGE', 0.034, -0.0145, 0.0024, (255, 206, 90))
    # poignée de largage : gros arceau rouge à tirer, collerette rayée
    M = Maille(); M.tour([(0.0200, 0), (0.0200, 0.0030), (0.0165, 0.0046), (0.0100, 0.0040)], 18, 'jaune_p', use=[0.5, 0.8, 0.3], dens=0.9); P.moule('largage_socle', M)
    M = Maille(); M.tube([(0, 0, -0.030), (0, 0, 0.022)], 0.0062, 0.0062, 8, 'acier', X, False, dens=0.7); M.tube(lisse([(0, 0, 0.018), (-0.024, 0, 0.022), (-0.046, 0, 0.028), (-0.050, 0, 0.040), (-0.044, 0, 0.049), (0, 0, 0.051), (0.044, 0, 0.049), (0.050, 0, 0.040), (0.046, 0, 0.028), (0.024, 0, 0.022), (0, 0, 0.018)], 17), 0.0085, 0.0085, 8, 'rouge_p', Y, False, dens=1.0)
    for k in range(len(M.us)): M.us[k] = 0.45
    P.moule('poignee_largage', M); q = m @ T(0, -0.058, 0); P.pose('largage_socle', q); P.pose('poignee_largage', q, P.piece('largage', 'trans', q, (0, 0, 1), a=0.030, cle='largage', pos=0)); P.texte(m, 'LARGAGE', 0.0, -0.0325, 0.0056, (255, 96, 70), gras=800); P.texte(m, 'TIRER', -0.045, -0.0835, 0.0030, (255, 96, 70), gras=700); P.texte(m, '30 M — 200 KM/H', 0.026, -0.0835, 0.0026)


def panneau_train():
    """levier de train et rappel terre / mer, l’erreur qu’un avion amphibie ne pardonne pas"""
    l, h = 0.150, 0.196; m = facade('fac_train', l, h, 0.176, 0.049, PL, lambda d: [d.rainure([(-0.066, -0.024), (0.066, -0.024)]), d.rect(0.022, -0.010, 0.046, 0.064, (8, 8, 9), 0.006, creux=-0.0006, rug=0.9)], 'facade', dens=1.1); alarmes(m, 0, 0.080, 'D')
    M = Maille(); M.tube([(0, 0, -0.010), (0, 0, 0.030), (0, 0, 0.050)], 0.0050, 0.0050, 8, 'acier', X, False, dens=0.8); W = Maille(); W.tour([(0.0075, -0.0090), (0.0145, -0.0100), (0.0195, -0.0070), (0.0210, 0), (0.0195, 0.0070), (0.0145, 0.0100), (0.0075, 0.0090)], 18, 'bakelite', fond=True, use=[0.2, 0.5, 0.8, 0.8, 0.5, 0.2]); W.tour([(0.0078, -0.0102), (0.0078, 0.0102)], 10, 'acier', fond=True); M.ajoute(W, T(0, 0, 0.060) @ R(Y, 90)); P.moule('levier_train', M)
    q = m @ T(0.034, 0.027, 0); P.pose('levier_train', q, P.piece('train', 'rot', q, X, (0, 0, -0.034), -26, 30, 'train', ['RENTRÉ', 'SORTI'], pos=1)); P.texte(m, 'TRAIN', 0.034, 0.0665, 0.0042, gras=800); P.texte(m, 'RENTRÉ', 0.0555, 0.052, 0.0021, angle=90); P.texte(m, 'SORTI', 0.0555, 0.004, 0.0021, angle=90)
    for k, x in enumerate((-0.034, -0.054, -0.014)): y = 0.054 if k == 0 else 0.040; oeil_voyant(m, 'train.feu%d' % k, x, y, VERT, None, 0.011); oeil_voyant(m, 'train.eau%d' % k, x, y - 0.036, BLEU, None, 0.011)
    P.texte(m, 'TERRE', -0.034, 0.0250, 0.0030, (120, 255, 140), gras=700); P.texte(m, 'MER', -0.034, -0.0105, 0.0030, (120, 180, 255), gras=700); P.pose('voyant', m @ T(-0.034, -0.0185, 0) @ E(1.7, 0.62, 1), P.piece('train.mouvement', 'voyant', coul=(1, 0.2, 0.08)))
    P.texte(m, 'AVANT DE TOUCHER L’EAU :', 0, -0.0330, 0.0032, (255, 206, 90), gras=700); P.texte(m, 'TRAIN RENTRÉ, TROIS FEUX BLEUS', 0, -0.0385, 0.0030, (255, 206, 90)); bascule(P, m, 'tsec', -0.045, -0.066, 'train.secours', etat=0, garde='rouge'); P.texte(m, 'TRAIN SEC.', -0.045, -0.0880, 0.0024); bascule(P, m, 'vsec', -0.005, -0.066, 'volets.secours', etat=0, garde='rouge'); P.texte(m, 'VOLETS SEC.', -0.005, -0.0880, 0.0024)
    k = m @ T(0.044, -0.064, 0); M = Maille(); M.tour([(0.0095, 0), (0.0095, 0.0030), (0.0070, 0.0040)], 12, 'acier'); M.tour([(0.0050, 0.002), (0.0050, 0.022)], 8, 'chrome', tete=False); M.boite((0, 0, 0.029), (0.042, 0.014, 0.015), 'rouge_p', 0.0045, rayon=0.004, n=2); P.moule('frein_parc', M); P.pose('frein_parc', k, P.piece('frein.parc', 'rot', k, Z, (0, 0, 0), 0, -90, 'frein.parc', ['LIBRE', 'SERRÉ'], pos=0)); P.texte(m, 'FREIN DE PARC', 0.044, -0.0880, 0.0024)


def centre():
    """écran des moteurs et de l’eau, vieux cadrans, pilote automatique"""
    grand_ecran('am_moteurs', PL @ T(0, 0.060, 0), 0.176, 0.160)
    for k, (n, t) in enumerate((('am_huile1', 'HUILE 1'), ('am_huile2', 'HUILE 2'), ('am_hydro', 'HYDRAULIQUE'), ('am_volts', 'BATTERIE'), ('am_eau', 'SOUTE À EAU'), ('am_volets', 'VOLETS'))): rond(PL, n, -0.205 + k * 0.082 if k < 3 else -0.205 + k * 0.082, -0.0885, 0.042, t)
    m = facade('fac_pa', 0.500, 0.036, 0, -0.146, PL, lambda d: [d.rainure([(x, -0.018), (x, 0.018)]) for x in (-0.125, 0.0, 0.125)], 'facade')
    for nom, x, l, t, cle in (('pa_vit', -0.187, 0.040, 'VITESSE', 'pa.vitesse'), ('pa_cap', -0.062, 0.036, 'CAP', 'pa.cap'), ('pa_alt', 0.062, 0.0488, 'ALTITUDE', 'pa.altitude')): afficheur(m, nom, x + 0.018, 0.001, l, 0.0150); P.texte(m, t, x + 0.018, 0.0130, 0.0024); molette(P, m, 'mol.' + nom, x - 0.030, -0.001, 'rheostat', cle, 3)
    for k, (nom, l, cle) in enumerate((('pa.tenue', 'TENIR', 'pa.tenue'), ('pa.route', 'ROUTE', 'pa.route'), ('pa.app', 'APP', 'pa.approche'))): poussoir(P, m, nom, 0.150 + k * 0.034, 0.000, l, '— —', cle, ch=(130, 255, 150), t=0.0030)


panneau_eau(); panneau_train(); centre()


# ===================================================================== 4. pylône bas entre les sièges
Q0, Q1, Q2 = (-0.545, -0.680), (-0.672, -0.420), (-0.690, 0.175)
PEN, LPEN = seg(Q1, Q0); PDE, LPDE = seg(Q2, Q1); HW = 0.150


def pylone():
    M = Maille(); M.sym = True
    for s in (-1, 1): M.nappe(np.array([[(s * HW, y, z), (s * (HW + 0.006), y - 0.010, z), (s * (HW + 0.006), -0.95, z), (s * (HW + 0.020), -1.22, z)] for y, z in ((Q0[0] - 0.002, Q0[1]), (Q1[0] - 0.002, Q1[1]), (Q2[0] - 0.002, Q2[1]))]).transpose(1, 0, 2), 'tole', inverse=s < 0, dens=0.42, lum=0.55, use=0.25)
    z, y = Q2[1], Q2[0]; M.nappe([[(x, yy, z) for x in (-HW - 0.006, 0, HW + 0.006)] for yy in (y - 0.002, y - 0.25, -1.22)], 'tole', inverse=True, dens=0.42, lum=0.5); P.fixe('pylone_corps', M)
    for s in (-1, 1): rivets((s * (HW + 0.0065), -0.715, -0.40), (s * (HW + 0.0065), -0.715, 0.16), (s, 0, 0), 0.034); rivets((s * (HW + 0.0122), -1.05, -0.60), (s * (HW + 0.0122), -1.05, 0.16), (s, 0, 0), 0.034)
    e = facade('pyl_pan', 2 * HW, LPEN, 0, 0, PEN, None, 'planche', fix='', ep=0.005, dens=0.8); grand_ecran('am_systemes', e @ T(0, 0.028, 0), 0.200, 0.160)
    for k, (t, c) in enumerate((('CABINE', 'cabine'), ('DÉTRESSE', 'detresse'))): q = e @ T(-0.062 + k * 0.124, -0.106, 0); P.pose('touche_claire', q @ E(1.3, 1, 1), P.piece('appel%d' % k, 'trans', q, (0, 0, -1), a=0.0015, cle=c, pos=0)); P.texte(q, t, 0, -0.0115, 0.0026)
    selecteur(P, e, 'transfert', 0.0, -0.106, ['G', '0', 'D'], 'transfert', False, 1, 45, 0.0160, 0.0027); P.texte(e, 'TRANSFERT', 0, -0.1265, 0.0024)
    f = facade('pyl_des', 2 * HW, LPDE, 0, 0, PDE, None, 'planche', fix='', ep=0.003, dens=0.5, lum=0.7); h = LPDE / 2; y = h - 0.004
    # volets à droite, compensateur à gauche : grandes roues noires sur le flanc du pylône
    hv = 0.140; m = f @ T(0, y - hv / 2, 0); M = Maille(); M.cadre(contour(0.034, 0.126, 0.008, 2), contour(0.014, 0.106, 0.004, 2), 0.0050, 0.0050, 'facade', 0.0010, dens=0.8); P.moule('secteur', M); q = m @ T(0.075, 0, 0); P.pose('secteur', q)
    M = Maille(); M.boite((0, 0, 0.050), (0.0050, 0.014, 0.130), 'acier', 0.0012, '-z', dens=0.6); s2 = arrondir([(-0.032, -0.004), (0.024, -0.013), (0.034, 0.0), (0.024, 0.012), (-0.028, 0.003)], 0.006, 2); g = lambda x, d: np.array([(x, v, 0.120 + u) for u, v in decale(s2, d)][::-1]); M.anneaux([g(-0.024, 0.002), g(-0.022, 0), g(0.022, 0), g(0.024, 0.002)], 'creme', 'bbb', fond=True, tete=True, use=[0.8, 0.35, 0.8], repere_plan=repere((0, 0, 0), Z, Y)); P.moule('levier_volets', M)
    P.pose('levier_volets', q, P.piece('volets', 'rot', q, X, (0, 0, -0.080), 20, -20, 'volets', ['0', 'ÉCOPAGE', 'DÉCOLLAGE', 'PLEINS'], pos=0))
    for k, t in enumerate(('0', 'ÉCOPAGE', 'DÉCOLL.', 'PLEINS')): P.texte(m, t, 0.0535, 0.046 - k * 0.0305, 0.0030, al='d', gras=700); P.trait(m, [(0.0550, 0.046 - k * 0.0305), (0.0600, 0.046 - k * 0.0305)], 0.0008)
    P.texte(m, 'VOLETS', 0.075, 0.0665, 0.0034, gras=800)
    M = Maille(); M.tour([(0.060, -0.011), (0.078, -0.013), (0.084, -0.009), (0.084, 0.009), (0.078, 0.013), (0.060, 0.011)], 30, 'bakelite', creneaux=15, k=0.045, de=(2, 3), fond=True, use=[0.2, 0.7, 0.8, 0.7, 0.2], dens=0.8); P.moule('roue_comp', M)
    for s in (-1, 1): q = repere((s * (HW + 0.020), Q1[0] - 0.045, -0.245), Z, Y) @ R(Y, 0 if s > 0 else 180); P.pose('roue_comp', q, P.piece('compens%s' % ('G' if s < 0 else 'D'), 'rot', q, Z, (0, 0, 0), 220 * s, -220 * s, None, None, pos=0.5)); P.trait(q @ T(0, 0, 0.0135), [(0.045, 0), (0.078, 0)], 0.004, (226, 226, 218), piece=P.pieces and len(P.pieces) - 1) if False else None
    M = Maille(); M.boite((0, 0, 0.0025), (0.060, 0.090, 0.005), 'facade', 0.001, '-z', dens=0.8); P.fixe('fac_comp', M, m @ T(-0.062, 0, 0)); P.texte(m, 'COMPENSATEUR', -0.062, 0.0365, 0.0030, z=0.0056, gras=700)
    for k, t in enumerate(('PIQUER', '', '0', '', 'CABRER')): P.trait(m, [(-0.050, 0.024 - k * 0.014), (-0.040 if t else -0.044, 0.024 - k * 0.014)], 0.0009, z=0.0056); P.texte(m, t, -0.056, 0.024 - k * 0.014, 0.0026, al='d', z=0.0056) if t else None
    y -= hv
    for nom, hh, fn in (('rad0', 0.078, radio), ('rad1', 0.078, radio), ('rad2', 0.062, transpondeur), ('rad3', 0.078, audio), ('rad4', 0.148, vide_poche)): m = facade(nom, 2 * HW - 0.010, hh - 0.002, 0, y - hh / 2, f, None, 'facade', fix='quart'); fn(m, 'G' if nom == 'rad0' else 'D'); y -= hh


def touche(m, t, x, y, ex=1.0): P.pose('touche_plate', m @ T(x, y, 0) @ E(ex, 1.15, 1)); P.texte(m, t, x, y, 0.0027, z=0.0034, gras=700)


def radio(m, g):
    n = '1' if g == 'G' else '2'; afficheur(m, 'navcom' + n, 0.0, 0.0140, 0.150, 0.0290, 0.004); P.texte(m, 'RADIO ' + n, -0.1130, 0.0265, 0.0034, gras=700); P.texte(m, 'RADIO', -0.052, 0.0352, 0.0024); P.texte(m, 'BALISE', 0.052, 0.0352, 0.0024); P.pose('touche_claire', m @ T(0, -0.0200, 0), P.piece('radio.echange' + g, 'trans', m, (0, 0, -1), a=0.0015, cle='radio.echange', pos=0)); P.texte(m, '↔', 0, -0.0200, 0.0052, (20, 20, 22), z=0.0043, lum=0)
    for s in (-1, 1): molette(P, m, 'radio%s%d' % (g, s), s * 0.1130, -0.0090, 'molette_double', 'radio.frequence', 3); [touche(m, t, s * (0.030 + k * 0.022), -0.0200, 1.2) for k, t in enumerate(('VHF', 'MER', 'FEU') if s > 0 else ('TOUR', 'SOL', 'NAV'))]


def transpondeur(m, g):
    afficheur(m, 'transpondeur', 0.050, 0.0060, 0.088, 0.0220, 0.004); P.texte(m, 'TRANSPONDEUR', 0.045, 0.0235, 0.0028, gras=700); selecteur(P, m, 'transp.mode', -0.085, -0.004, ['VEILLE', 'ALT', 'TRAFIC'], 'transpondeur', False, 2, 42, 0.0170, 0.0024); touche(m, 'IDENT', -0.020, 0.0050, 1.6); touche(m, 'VFR', -0.020, -0.0130, 1.6)


def audio(m, g):
    for i, t in enumerate(('VHF 1', 'VHF 2', 'SOL', 'INTER', 'NAV', 'ALERTE')): x = -0.110 + i * 0.044; bascule(P, m, 'aud%d' % i, x, 0.0100, None, etat=1 if i < 4 else 0); P.texte(m, t, x, 0.0285, 0.0028); P.pose('rheostat', m @ T(x, -0.0190, 0) @ R(Z, (i * 47) % 140 - 70) @ E(0.9))


def vide_poche(m, g):
    M = Maille(); M.cadre(contour(0.250, 0.124, 0.010, 2), contour(0.236, 0.110, 0.006, 2), 0.005, 0.022, 'planche', 0.0012, dens=0.7); c = M.carte('noirmat', 0.5, plan=True); q = contour(0.236, 0.110, 0.006, 2); i = [M.som((a, b, -0.017)) for a, b in q]; [M.face([i[k] for k in t], [q[k] for k in t], c) for t in trianguler(q)]; P.fixe('vide_poche', M, m)
    M = Maille(); M.tour([(0.0004, 0), (0.0036, 0.010), (0.0036, 0.120), (0.0030, 0.122)], 6, 'jaune', dens=0.5, mats=['ivoire', 'jaune', 'rouge']); P.fixe('crayon', M, m @ T(-0.090, -0.020, 0.0065) @ R(Z, -8) @ R(Y, 90), petit=True)
    M = Maille(); M.plaque(contour(0.130, 0.086, 0.006, 1), 0.012, 'noir', 0.0016, dens=0.7); P.fixe('carnet', M, m @ T(0.030, 0.004, -0.008) @ R(Z, 7), petit=True); M = Maille(); M.plaque(contour(0.122, 0.078, 0.003, 1), 0.0010, 'papier', 0.0003, z0=0.0122, dens=1.5); P.fixe('carnet_page', M, m @ T(0.030, 0.004, -0.008) @ R(Z, 7), lambda d: [d.texte('CARNET DE BORD', 0, 0.024, 0.0060, (60, 58, 52), gras=700), d.ligne([(-0.050, 0.014), (0.050, 0.014)], 0.0008, (90, 88, 80))] + [d.ligne([(-0.050, 0.004 - k * 0.009), (0.050, 0.004 - k * 0.009)], 0.0004, (150, 148, 138)) for k in range(5)] + [d.texte(t, -0.049, 0.007 - k * 0.009, 0.0042, (44, 58, 104), 'g') for k, t in enumerate(('08 h 40  huit pleins', '10 h 05  douze pleins', '11 h 30  ravitaillé'))], petit=True)


pylone()


# ===================================================================== 5. bloc des manettes, pendu au plafond
AX = (0.500, -0.560); RB = 0.150                       # axe des leviers (y, z), rayon du dessous bombé
def bloc_manettes():
    th = np.linspace(-62, 62, 11); L = 0.152; pr = [(AX[0] - RB * math.cos(rad(t)), AX[1] - RB * math.sin(rad(t))) for t in th]; pr = [(0.492, pr[0][1] + 0.006)] + pr + [(0.492, pr[-1][1] - 0.006)]
    M = Maille(); M.nappe([[(x, y, z) for x in (-L, -L + 0.003, L - 0.003, L)] for y, z in pr], 'planche', dens=1.0, lum=1.1, use=0.45)
    for s in (-1, 1): i = [M.som((s * L, y, z)) for y, z in pr]; w = [(z, y) for y, z in pr]; c = M.carte('planche', 0.9, 0.9, plan=True); [M.face([i[k] for k in (t if s < 0 else t[::-1])], [w[k] for k in (t if s < 0 else t[::-1])], c, 0.3) for t in trianguler(w)]
    P.fixe('bloc_manettes', M)
    S = lambda x, t, dr=0.0: repere((x, AX[0] - (RB + dr) * math.cos(rad(t)), AX[1] - (RB + dr) * math.sin(rad(t))), X, (0, -math.sin(rad(t)), math.cos(rad(t))))        # t > 0 : vers l’avant ; y local vers l’arrière : le haut du texte pour qui lève les yeux
    XS = (-0.112, -0.070, -0.021, 0.021, 0.068, 0.106)
    M = Maille(); tt = np.linspace(-38, 38, 9); G = [[(x, AX[0] - (RB + e) * math.cos(rad(t)), AX[1] - (RB + e) * math.sin(rad(t))) for x, e in ((-0.0085, 0), (-0.0070, 0.0026), (-0.0010, 0.0012), (0.0010, 0.0012), (0.0070, 0.0026), (0.0085, 0))] for t in tt]; M.nappe(G, 'noirmat', dens=0.8, lum=0.8)
    for x in XS: P.fixe('fente', M, T(x, 0, 0), petit=True)

    def levier(nom, x, tete, av, ar, cle, etats, pos, lg=1.0):
        k = repere((x, AX[0], AX[1]), X, Y); pi = P.piece(nom, 'rot', k, X, (0, 0, 0), ar, av, cle, etats, pos=pos); P.pose('tige_haute', k @ E(1, lg * 1.07, 1), pi); P.pose(tete, k @ T(0, -0.322 * lg + 0.300, 0), pi); return k, pi
    # tige plate cintrée, chromée par l’usage
    M = Maille(); M.boite((0, -0.205, 0), (0.0060, 0.150, 0.017), 'acier', 0.0018, dens=0.7); P.moule('tige_haute', M)
    # têtes : gaz = barre noire moletée large, hélices = boules bleues aplaties, essence = pavés rouges
    M = Maille(); M.tour([(0.0085, -0.0215), (0.0150, -0.0200), (0.0170, -0.0150), (0.0162, 0.0), (0.0170, 0.0150), (0.0150, 0.0200), (0.0085, 0.0215)], 16, 'bakelite', fond=True, use=[0.8, 0.7, 0.35, 0.35, 0.7, 0.8], dens=1.0); g = Maille(); g.ajoute(M, T(0, -0.300, 0) @ R(Y, 90)); P.moule('tete_gaz', g)
    M = Maille(); M.tour([(0.0060, 0.0210), (0.0130, 0.0170), (0.0185, 0.0080), (0.0195, -0.0010), (0.0165, -0.0110), (0.0090, -0.0170)][::-1], 16, 'bleu_p', fond=True, use=[0.8, 0.6, 0.3, 0.3, 0.6], dens=1.0); g = Maille(); g.ajoute(M, T(0, -0.298, 0) @ R(X, -90)); P.moule('tete_helice', g)
    M = Maille(); M.boite((0, -0.298, 0), (0.0260, 0.0300, 0.0240), 'rouge_p', 0.0050, rayon=0.0070, n=2); P.moule('tete_essence', M)
    M = Maille(); M.tube([(0, -0.236, 0.014), (0, -0.270, 0.024), (0, -0.286, 0.029)], (0.0045, 0.0045, 0.004), (0.003, 0.003, 0.0035), 6, 'acier', X, dens=0.7); M.tube([(-0.012, -0.288, 0.0295), (0.012, -0.288, 0.0295)], 0.0055, 0.0055, 8, 'rouge_p', Y, dens=0.7); P.moule('gachette', M)
    for k in (0, 1):
        r, pi = levier('gaz2.%d' % (k + 1), XS[k], 'tete_gaz', -26, 24, 'moteur%d.gaz' % (k + 1), None, 0.6); iv = P.piece('inv2.%d' % (k + 1), 'rot', r, X, (0, -0.258, 0.014), 0, 34, None, None, pos=0, parent=pi); P.pose('gachette', r @ T(0, -0.022, 0), iv)
        P.texte(r @ repere((0, -0.322, 0.0172), X, Y), str(k + 1), 0, 0, 0.0120, (226, 226, 218), z=0.0004, piece=pi, gras=800, lum=0.25)
        r, pi = levier('helice2.%d' % (k + 1), XS[2 + k], 'tete_helice', -26, 24, 'moteur%d.drapeau' % (k + 1), ['DRAPEAU', 'VOL'], 1, 0.94); P.texte(r @ repere((0, -0.2997, 0.0198), X, Y), str(k + 1), 0, 0, 0.0110, (226, 230, 236), z=0.0004, piece=pi, gras=800, lum=0.25)
        r, pi = levier('robinet2.%d' % (k + 1), XS[4 + k], 'tete_essence', -20, 22, 'moteur%d.robinet' % (k + 1), ['COUPÉ', 'OUVERT'], 1, 0.80); P.texte(r @ repere((0, -0.2556, 0.0121), X, Y), str(k + 1), 0, 0, 0.0100, (240, 226, 220), z=0.0004, piece=pi, gras=800, lum=0.25)
    # repères gravés sur le ventre du bloc, lus d’en dessous : tête en haut pour le pilote qui regarde vers l’avant
    for a, t, c in ((-0.091, 'GAZ', (240, 240, 236)), (0.0, 'HÉLICES', (150, 190, 250)), (0.087, 'ESSENCE', (255, 130, 110))):
        for q, w in ((44, 1), ): P.texte(S(a, -q - 6, 0.0005), t, 0, 0, 0.0052, c, gras=800)
    for t, a, b, c in ((30, 'PLEIN GAZ', 'PETIT PAS', 'OUVERT'), (-30, 'RALENTI', 'DRAPEAU', 'COUPÉ')):
        for x, l in ((-0.091, a), (0.0, b), (0.087, c)): P.texte(S(x, t, 0.0014), l, 0, 0, 0.0034 if len(l) < 7 else 0.0029, larg=0.024)
    for t in np.linspace(-30, 30, 7):
        for x in (-0.091, 0.0): P.trait(S(x, t, 0.0006), [(-0.0085, 0), (-0.0045, 0)], 0.0009); P.trait(S(x, t, 0.0006), [(0.0045, 0), (0.0085, 0)], 0.0009)
    # face arrière du bloc, tournée vers les pilotes : poignées feu et plaque
    f = repere((0, 0.462, AX[1] + 0.1385), X, (0, 1, -0.10)); m = facade('fac_feu', 0.292, 0.058, 0, 0, f, None, 'planche', fix='vis', z=0.0)
    M = Maille(); M.boite((0, 0, 0.012), (0.012, 0.012, 0.030), 'acier', 0.002, '-z', dens=0.6); M.boite((0, 0, 0.034), (0.052, 0.021, 0.020), 'rouge_p', 0.0055, rayon=0.0055, n=2); P.moule('poignee_feu', M)
    for k, x in enumerate((-0.088, 0.088)):
        q = m @ T(x, -0.004, 0); pi = P.piece('feu2.%d' % (k + 1), 'trans', q, (0, 0, 1), a=0.016, cle='moteur%d.feu' % (k + 1), pos=0); P.pose('poignee_feu', q, pi); P.texte(q, 'FEU %d' % (k + 1), 0, 0, 0.0066, (255, 236, 226), z=0.0445, piece=pi, gras=800, lum=0.3); P.pose('voyant', q @ T(0, 0.0215, 0) @ E(2.2, 0.9, 1), P.piece('feu2.%d.voyant' % (k + 1), 'voyant', coul=(1, 0.12, 0.05)))
        for e in (0, 1): z = m @ T((-0.030 + e * 0.022) + (0.038 if k else 0.0) - 0.0, -0.005, 0) if False else m @ T((-1 if k == 0 else 1) * (0.013 + e * 0.024), -0.005, 0); poussoir(P, z, 'ext2.%d.%d' % (k + 1, e + 1), 0, 0, 'PERCUTÉ', 'VIDE', 'moteur%d.extincteur%d' % (k + 1, e + 1), t=0.0022); P.texte(z, 'EXT. %d' % (e + 1), 0, 0.0150, 0.0024)


bloc_manettes()


# ===================================================================== 6. panneau de plafond : gros interrupteurs
PA, PB = (0.488, -0.330), (0.556, 0.290); PLF, LPLF = seg(PA, PB); WPL = 0.560
def plafonnier():
    M = Maille(); M.sym = True; f = lambda dx, dy, dz: [(-WPL / 2 - dx, PA[0] + dy, PA[1] - dz), (WPL / 2 + dx, PA[0] + dy, PA[1] - dz), (WPL / 2 + dx, PB[0] + dy, PB[1] + dz), (-WPL / 2 - dx, PB[0] + dy, PB[1] + dz)]
    M.anneaux([f(0.030, 0.040, 0.030), f(0.028, -0.006, 0.028), f(0.022, -0.012, 0.022), f(0.004, -0.012, 0.004), f(0.0, -0.006, 0.0), f(0.0, 0.010, 0.0)], 'montant', 'bbpbb', repere_plan=repere((0, 0, 0), X, Z), dens=0.6, lum=0.8, use=[0.3, 0.9, 0.3, 0.8, 0]); P.fixe('caisson', M)
    h0 = -LPLF / 2 + 0.003

    def module(nom, x, l, h, titre, mat='planche'):
        m = facade('plf_' + nom, l - 0.002, h - 0.002, x, h0 + h / 2, PLF, None, mat, z=-0.004); w = len(titre) * 0.0036 * 0.40 + 0.005; yy = h / 2 - 0.0075; P.texte(m, titre, 0, yy, 0.0038, gras=800); P.trait(m, [(-l / 2 + 0.016, yy - 0.004), (-l / 2 + 0.016, yy), (-w, yy)], 0.0006); P.trait(m, [(w, yy), (l / 2 - 0.016, yy), (l / 2 - 0.016, yy - 0.004)], 0.0006); return m

    def inter(m, nom, t, x, y, cle=None, etat=1, garde=None, feu=None):
        bascule(P, m, nom, x, y, cle, etat=etat, garde=garde); l = t.split('|')
        for j, q in enumerate(l): P.texte(m, q, x, y - (0.0205 if garde else 0.0135) - j * 0.0046, 0.0033)
        if feu: P.pose('voyant', m @ T(x, y + 0.021, 0) @ E(0.95, 0.8, 1), P.piece(nom + '.defaut', 'voyant', coul=(1, 0.6, 0.1), suit=cle, quand='defaut'))
    h = 0.112; m = module('dem', -0.140, 0.280, h, 'DÉMARRAGE')
    for k, x in enumerate((-0.090, 0.0)): selecteur(P, m, 'dem2.%d' % (k + 1), x, 0.004, ['ARR', 'AUTO', 'DÉM'], 'moteur%d.demarrage' % (k + 1), False, 1, 42, 0.0170, 0.0030); P.texte(m, 'MOTEUR %d' % (k + 1), x, -0.024, 0.0036, gras=700)
    inter(m, 'allum', 'ALLUMAGE', 0.062, 0.002, None, 1); inter(m, 'pompe_am', 'AMORÇAGE', 0.106, 0.002, None, 0, 'noir')
    m = module('elec', 0.140, 0.280, h, 'ÉLECTRICITÉ')
    for k, (t, c, g) in enumerate((('BATTERIE', 'batterie', None), ('ALT. 1', 'generatrice1', 1), ('ALT. 2', 'generatrice2', 1), ('PARC', None, None), ('DÉLESTAGE', 'delestage', None))): inter(m, 'elec%d' % k, t, -0.108 + k * 0.054, 0.000, c, 0 if k > 2 else 1, None, g)
    h0 += h; h = 0.112; m = module('carb', -0.140, 0.280, h, 'CARBURANT')
    for k, (t, c, g) in enumerate((('POMPE G', 'pompe.gauche', None), ('POMPE D', 'pompe.droite', None), ('INTERCOM.', 'intercom', None))): inter(m, 'carb%d' % k, t, -0.108 + k * 0.054, 0.000, c, 0 if k > 1 else 1, None, g)
    afficheur(m, 'essence', 0.082, 0.004, 0.086, 0.0236, 0.004); P.texte(m, 'TOTAL', 0.082, 0.0235, 0.0030)
    m = module('hydro', 0.140, 0.280, h, 'HYDRAULIQUE — EAU')
    for k, (t, c, g) in enumerate((('POMPE A', 'pompeA', 1), ('POMPE B', 'pompeB', 1), ('ANTIPATIN.', None, None), ('SOUTE AV', None, None), ('SOUTE ARR', None, None))): inter(m, 'hyd%d' % k, t, -0.108 + k * 0.054, 0.000, c, 1, None, g)
    h0 += h; h = 0.112; m = module('givre', -0.140, 0.280, h, 'DÉGIVRAGE')
    for k, (t, c) in enumerate((('AILES', 'degivrage.ailes'), ('MOTEURS', 'degivrage.moteurs'), ('SONDES', 'degivrage.sondes'), ('PARE-BRISE', None), ('HÉLICES', None))): inter(m, 'giv%d' % k, t, -0.108 + k * 0.054, 0.004, c, 0)
    m = module('feux', 0.140, 0.280, h, 'FEUX')
    for k, (t, c) in enumerate((('PHARES', 'phares'), ('ROULAGE', 'feux.roulage'), ('NAV', 'feux.nav'), ('ÉCLATS', 'feux.eclat'), ('MOUILLAGE', 'feux.mouillage'))): inter(m, 'feu%d' % k, t, -0.108 + k * 0.054, 0.004, c, 0 if k == 4 else 1)
    h0 += h; h = 0.112; m = module('lum', -0.140, 0.280, h, 'ÉCLAIRAGE DU POSTE')
    for k, (t, c) in enumerate((('PLANCHE', 'lum.tableau'), ('PLAFOND', 'lum.plafond'), ('ÉCRANS', 'lum.ecrans'), ('COMPAS', 'lum.compas'))): molette(P, m, 'rhc%d' % k, -0.099 + k * 0.066, 0.002, 'rheostat', c, pos=0.4 + 0.1 * k); P.texte(m, t, -0.099 + k * 0.066, -0.0150, 0.0033)
    m = module('divers', 0.140, 0.280, h, 'DIVERS')
    for k, (t, c, g) in enumerate((('MASQUES', 'masques', 'rouge'), ('POMPE DE|CALE', None, None), ('SIRÈNE', None, None), ('CHAUFFAGE', None, None), ('VENTIL.', None, None))): inter(m, 'div%d' % k, t, -0.108 + k * 0.054, 0.004, c, 1 if k > 2 else 0, g)
    h0 += h; h = LPLF / 2 - h0 - 0.003; m = module('disj', 0, 0.560, h, 'DISJONCTEURS'); r = np.random.default_rng(12); N = int((h - 0.030) / 0.030)
    for j in range(N):
        for i in range(15): x, y = -0.245 + i * 0.035, h / 2 - 0.030 - j * 0.030; P.pose('disjoncteur', m @ T(x, y, 0) @ E(1.25, 1.25, 1.7 if (i * 7 + j * 5) % 23 == 0 else 1.0)); P.texte(m, str([2, 3, 5, 5, 7, 10, 15][int(r.random() * 7)]), x, y, 0.0044, z=0.0082, lum=0.25); P.texte(m, MOTS[int(r.random() * len(MOTS))], x, y - 0.0125, 0.0026)


MOTS = ('RADIO 1', 'RADIO 2', 'PHARE G', 'PHARE D', 'POMPE 1', 'POMPE 2', 'VOLETS', 'TRAIN', 'ÉCOPE', 'SOUTE AV', 'SOUTE ARR', 'ÉCRAN 1', 'ÉCRAN 2', 'NAV', 'CALE', 'FEUX', 'ESSUIE G', 'ESSUIE D', 'HUILE 1', 'HUILE 2', 'GIVRE', 'VITRE')
plafonnier()


# ===================================================================== 7. plafond, parois, structure apparente
MI = lambda p, s: np.asarray(p, float) * (s, 1, 1)
INT = [np.array(q, float) for q in ((-0.320, 0.480, -0.600), (-0.320, 0.500, -0.420), (-0.320, 0.545, 0.060), (-0.320, 0.575, 0.590), (-0.320, 0.595, ZR))]
LAR = np.array((-0.950, 0.360, ZR)); SAR = np.array((-1.172, -0.300, ZR))


def bombe(a, b, n, k=0.10, hors=(0, 1, 0)):
    """profil tendu entre deux points, bombé vers l’extérieur"""
    a, b = np.asarray(a, float), np.asarray(b, float); L = np.linalg.norm(b - a); return [a + (b - a) * t + np.asarray(hors, float) * math.sin(math.pi * t) * k * L for t in np.linspace(0, 1, n)]


def plafond():
    M = Maille(); M.sym = True; M.nappe([[(x, y, z) for x in (-0.32, -0.12, 0.12, 0.32)] for y, z in ((0.480, -0.600), (0.500, -0.420), (0.545, 0.060), (0.575, 0.590), (0.595, ZR))], 'tole', inverse=True, dens=0.40, lum=0.6); P.fixe('plafond', M)
    L0, L1, L2, L3 = LINTEAU; T0, T3 = TOIT[0], TOIT[3]; TR, TS = np.array((-0.835, 0.505, 0.590)), np.array((-0.845, 0.505, ZR))
    for s, g in ((1, 'G'), (-1, 'D')):
        inv = s < 0; M = Maille(); M.sym = True
        # avant : du linteau des pare-brise au plafond
        a = [L0, L0 * 0.58 + L1 * 0.42, L0 * 0.30 + L1 * 0.70, L1]; b = [np.array((0, 0.480, -0.600)), INT[0], np.array((-0.520, 0.480, -0.520)), T0]; M.nappe(np.array([[MI(p, s) for p in bombe(u, v, 3, 0.12)] for u, v in zip(a, b)]).transpose(1, 0, 2), 'tole', inverse=inv, dens=0.55, lum=0.8, use=0.15)
        M.nappe([[MI(INT[0], s), MI(INT[1], s)], [MI((-0.520, 0.480, -0.520), s), MI((-0.52, 0.479, -0.430), s)], [MI(T0, s), MI(T0 + (0, 0, 0.0005), s)]], 'tole', inverse=not inv, dens=0.5, lum=0.7)
        # côté : du linteau latéral à la lucarne, puis arrière jusqu’à la cloison
        a = [L1, L1 * 0.5 + L2 * 0.5, L2]; b = [T0, T0 * 0.5 + T3 * 0.5, T3]; M.nappe(np.array([[MI(p, s) for p in bombe(u, v, 3, 0.12)] for u, v in zip(a, b)]).transpose(1, 0, 2), 'tole', inverse=inv, dens=0.5, lum=0.75, use=0.15)
        a = [L2, L3, LAR]; b = [T3, TR, TS]; M.nappe(np.array([[MI(p, s) for p in bombe(u, v, 3, 0.12)] for u, v in zip(a, b)]).transpose(1, 0, 2), 'tole', inverse=inv, dens=0.42, lum=0.6); a = b; b = INT[2:]; M.nappe(np.array([[MI(p, s) for p in bombe(u, v, 3, k)] for u, v, k in zip(a, b, (0, 0.03, 0.03))]).transpose(1, 0, 2), 'tole', inverse=inv, dens=0.42, lum=0.6)
        P.fixe('ciel' + g, M)
        # flanc arrière, sous le linteau
        M = Maille(); M.sym = True; M.nappe([[MI(p, s) for p in (L3, LAR)], [MI(p, s) for p in ((L3 + SEUIL[3]) / 2 + (-0.02, 0.02, 0), (LAR + SAR) / 2 + (-0.02, 0.02, 0))], [MI(p, s) for p in (SEUIL[3], SAR)]], 'tole', inverse=not inv, dens=0.35, lum=0.55); P.fixe('flanc_ar' + g, M)


def coque_reelle():
    """triangles de la peau gauche (baies, plafond, parois) : pour y poser structure, rivets et traces sans rien enfouir"""
    t = []
    for q in P.inst:
        n = q['moule']
        if n in ('baieG0', 'baieG1', 'baieG2', 'baieGT', 'cielG', 'flanc_arG', 'plafond', 'paroiG'): f = P.moules[n].fini(); t.append(app(q['m'], f['p'])[f['ix']])
    return np.concatenate(t)


def percute(t, o, d):
    """premier point de la peau sur le rayon o + k·d (Möller-Trumbore)"""
    e1, e2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]; h = np.cross(d, e2); a = (e1 * h).sum(1); a[np.abs(a) < 1e-12] = 1e-12; s_ = o - t[:, 0]; u = (s_ * h).sum(1) / a; q = np.cross(s_, e1); v = (q @ d) / a; k = (e2 * q).sum(1) / a
    ok = (u > -1e-6) & (v > -1e-6) & (u + v < 1 + 1e-6) & (k > 1e-4); return k[ok].min() if ok.any() else None


def couples():
    """couples de la coque : profilés en oméga rivetés sur la peau"""
    sec = [(-0.030, 0), (-0.015, 0), (-0.0125, 0.026), (0.0125, 0.026), (0.015, 0), (0.030, 0)]; peau = coque_reelle()
    for k, (z, a0, a1) in enumerate(((0.066, -19.5, 52), (0.615, -18, 60), (1.02, -18, 60))):
        c = np.array((-0.20, 0.0, z)); q = []
        for a in np.linspace(a0, a1, 15):
            d = np.array((-math.cos(rad(a)), math.sin(rad(a)), 0)); r = [percute(peau, c + (0, 0, e), d) for e in (-0.029, -0.012, 0.012, 0.029)]; q.append(c + d * (min(v for v in r if v) - 0.0035))
        q = np.array(q); t = np.gradient(q, axis=0); n = np.array([_n((-v[1], v[0], 0)) for v in t]); n = np.array([v if v @ (c - p) > 0 else -v for v, p in zip(n, q)])
        for s, g in ((1, 'G'), (-1, 'D')):
            G = [[(p + np.array((0, 0, a)) + v * b) * (s, 1, 1) for a, b in sec] for p, v in zip(q, n)]; M = Maille(); M.sym = True; M.nappe(np.array(G), 'montant', inverse=s < 0, dens=0.55, lum=0.7, use=0.35); P.fixe('couple%d%s' % (k, g), M)
            for i in range(14):
                a, b, v = q[i], q[i + 1], _n(n[i] + n[i + 1]); L = np.linalg.norm(b - a); N = max(1, int(L / 0.050))
                for j in range(N):
                    for e in (-0.0225, 0.0225): tache((a + (b - a) * (j + 0.5) / N + (0, 0, e) + v * 0.0008) * (s, 1, 1), v * (s, 1, 1), t[i] * (s, 1, 1), '§rivet', 0.0070, RIV)


def parois():
    for s, g in ((1, 'G'), (-1, 'D')):
        inv = s < 0; S = SEUIL; pts = [(-0.905, -0.345, -1.14), S[1], S[1] * 0.5 + S[2] * 0.5, S[2], S[3], SAR]; G = []
        for q in pts:
            x, y, z = q; xi = min(-0.838, x + 0.135)
            G.append([(x, y, z), (x + 0.012, y - 0.012, z), (x + 0.010, -0.440, z), (x + 0.024, -0.462, z), (xi - 0.016, -0.466, z), (xi - 0.003, -0.474, z), (xi, -0.490, z), (xi, -0.735, z), (xi - 0.030, -0.760, z), (xi - 0.030, -1.23, z)])
        G = np.array(G).transpose(1, 0, 2) * (s, 1, 1); M = Maille(); M.sym = True; M.nappe(G[:4], 'tole', inverse=not inv, dens=0.55, lum=0.8, use=0.15); M.nappe(G[3:8], 'montant', inverse=not inv, dens=0.60, lum=0.85, use=0.45); M.nappe(G[7:], 'tole', inverse=not inv, dens=0.28, lum=0.4); P.fixe('paroi' + g, M)
        # joue entre la planche et la paroi
        f = lambda *a: np.array(a) * (s, 1, 1); M = Maille(); M.nappe([[f(-0.872, -0.205, -0.800), f(-0.900, -0.225, -0.880)], [f(-0.872, -0.36, -0.715), f(-0.900, -0.36, -0.870)], [f(-0.872, -0.500, -0.680), f(-0.860, -0.500, -0.860)], [f(-0.872, -0.72, -0.68), f(-0.85, -0.72, -0.86)]], 'montant', inverse=not inv, dens=0.5, lum=0.6); P.fixe('joue' + g, M)
        # rivets le long de la tablette et du seuil, coulures de sel sous les vitres
        for a, b in ((S[1], S[2]), (S[2], S[3]), (S[3], SAR)): d = np.array((0.0115, -0.050, 0)); n = _n(np.cross(b - a, Y)) * (s, 1, 1); n = n if n[0] * s > 0 else -n; rivets((a + d) * (s, 1, 1), (b + d) * (s, 1, 1), n, 0.036, 0.0066)
        for i, (t, h, nm) in enumerate(((0.18, 0.125, '§coulure0'), (0.42, 0.11, '§coulure1'), (0.66, 0.13, '§coulure2'), (0.90, 0.10, '§coulure0'))): a = S[1] + (S[2] - S[1]) * t + (0.0125, -0.066, 0); n = _n(np.cross(S[2] - S[1], Y)); n = n if n[0] > 0 else -n; tache(a * (s, 1, 1), n * (s, 1, 1), Y, nm, h, SEL, z=0.0016)
    M = Maille(); M.sym = True; M.nappe([[(x, -0.498, -0.712) for x in (-0.86, -0.16, 0.16, 0.86)], [(x, -0.62, -1.02) for x in (-0.90, -0.16, 0.16, 0.90)], [(x, -1.10, -1.12) for x in (-0.90, -0.16, 0.16, 0.90)], [(x, -1.22, -1.04) for x in (-0.90, -0.16, 0.16, 0.90)]], 'noirmat', dens=0.22, lum=0.45); P.fixe('tablier', M)

    def f(d):       # tôle antidérapante à larmes
        for j in range(int((d.b[1] - d.a[1]) / 0.045)):
            for i in range(int((d.b[0] - d.a[0]) / 0.045)): x, y = d.a[0] + (i + 0.5) * 0.045, d.a[1] + (j + 0.5) * 0.045; k = 1 if (i + j) % 2 else -1; d.ligne([(x - 0.010, y - 0.010 * k), (x + 0.010, y + 0.010 * k)], 0.0050, (112, 114, 110), creux=0.0005, rug=0.45)
    M = Maille(); M.nappe([[(x, -1.220, z) for x in (-1.14, -0.30, 0.30, 1.14)] for z in (ZR, 0.5, -0.3, -1.06)], 'lino', dens=0.36, lum=0.45); P.fixe('plancher', M, peinture=f)


def cloison():
    """cloison étanche : porte ouverte sur la soute, réservoir d’eau jaune, gilets"""
    def f(d):
        d.rect(-0.31, -1.21, 0.31, 0.56, (18, 20, 20), 0.10, rug=0.9); d.rect(-0.255, -1.21, 0.255, 0.50, (30, 34, 33), 0.08, rug=0.9)
        d.rect(-0.25, -0.95, 0.25, 0.10, (150, 112, 28), 0.05, rug=0.6); d.rect(-0.235, -0.93, 0.235, -0.10, (176, 134, 34), 0.04, rug=0.5)
        for y in (-0.72, -0.45): d.rect(-0.25, y, 0.25, y + 0.035, (104, 80, 26), rug=0.5)
        d.texte('SOUTE À EAU', 0, -0.24, 0.044, (30, 28, 24), gras=800); d.texte('3 000 L', 0, -0.33, 0.044, (30, 28, 24), gras=800)
        d.rect(-0.335, -1.21, 0.335, 0.59, (74, 84, 78), 0.11, bord=0.030, creux=0.0006); d.rect(-0.305, -1.21, 0.305, 0.56, (14, 14, 14), 0.10, bord=0.008)
        for s in (-1, 1):
            x0 = s * 0.70; d.rect(x0 - 0.20, -0.42, x0 + 0.20, 0.30, (92, 104, 96), 0.012, creux=0.0004)
            for v in np.linspace(-0.40, 0.28, 12):
                for u in (-0.19, 0.19): d.rond(x0 + u, v, 0.0065, (52, 58, 54), creux=0.0004)
        d.rainure([(-1.1, -0.55), (-0.34, -0.55)], 0.003); d.rainure([(0.34, -0.55), (1.1, -0.55)], 0.003)
    M = Maille(); q = [(-1.19, -1.23), (1.19, -1.23), (1.19, -0.25), (0.965, 0.37), (0.85, 0.52), (0.32, 0.61), (-0.32, 0.61), (-0.85, 0.52), (-0.965, 0.37), (-1.19, -0.25)]; c = M.carte('tole', 0.35, 0.55, plan=True); i = [M.som((a, b, 0)) for a, b in q]; [M.face([i[k] for k in t], [q[k] for k in t], c) for t in trianguler(q)]; P.fixe('cloison', M, repere((0, 0, ZR - 0.01), (-1, 0, 0), Y), f)
    M = Maille(); M.tour([(0.050, 0), (0.058, 0.02), (0.058, 0.32), (0.044, 0.36), (0.018, 0.372), (0.018, 0.40)], 14, 'rouge_p', use=[0.6, 0.2, 0.5, 0.5, 0]); M.boite((0, 0.02, 0.41), (0.03, 0.10, 0.022), 'noir', 0.004); P.fixe('extincteur', M, repere((-0.72, -1.21, ZR - 0.12), X, (0, 0, -1)), petit=True)
    for x in (-0.60, -0.80, 0.70): M = Maille(); M.boite((0, 0, 0.040), (0.17, 0.26, 0.080), 'gilet', 0.022, '-z', rayon=0.035, n=2, dens=0.6); M.boite((0, 0.02, 0.0815), (0.176, 0.026, 0.004), 'sangle', 0.001, '-z', dens=0.6); P.fixe('gilet', M, repere((x, -0.18 if x < 0 else -0.10, ZR - 0.015), (-1, 0, 0), Y), petit=True)


plafond(); parois(); couples(); cloison()


# ===================================================================== 8. accessoires
def accessoires():
    # compas de secours sur le montant central
    M = Maille(); M.tour([(0.034, 0), (0.036, 0.010), (0.036, 0.044), (0.032, 0.050)], 16, 'noir', use=[0.2, 0.5, 0.7], dens=0.9); M.boite((0, 0.043, 0.012), (0.020, 0.036, 0.014), 'acier', 0.002, dens=0.6); P.moule('compas', M); h = repere((0, 0.088, -0.786), X, (0, 1, -0.05)); P.pose('compas', h); P.ecran('compas', h, 0.050, 0.0245, z=0.0506, passif=True); P.texte(h, 'COMPAS', 0, 0.0195, 0.0030, z=0.0506)
    # petits ventilateurs de cabine, à pales de caoutchouc
    M = Maille(); M.tour([(0.020, 0), (0.021, 0.018), (0.014, 0.026), (0.006, 0.030)], 12, 'noir', use=[0.3, 0.6, 0.3], dens=0.8); M.tour([(0.0065, 0.030), (0.0070, 0.044), (0.0030, 0.048)], 8, 'acier', dens=0.7)
    for k in range(4):
        a = rad(90 * k + 20); q = lambda r, da, z: (r * math.cos(a + da), r * math.sin(a + da), z); G = np.array([[q(r, -w, 0.043), q(r, 0, 0.0385), q(r, w, 0.034)] for r, w in ((0.007, 0.30), (0.024, 0.42), (0.043, 0.40), (0.050, 0.18))]); M.nappe(G, 'noirmat', dens=0.8); M.nappe(G - (0, 0, 0.0008), 'noirmat', inverse=True, dens=0.5)
    M.tube(lisse([(0, 0, 0.002), (0, 0.010, -0.018), (0, 0.030, -0.030), (0, 0.050, -0.032)], 6), 0.0055, 0.0055, 6, 'noir', X, False, dens=0.5); P.moule('ventilo', M)
    for s in (-1, 1): P.pose('ventilo', repere((s * 0.235, 0.372, -0.590), X, (0, 1, -0.10)) @ R(Y, -s * 14))
    # essuie-glaces : moteur sous le montant, long bras
    for s, g in ((1, 'G'), (-1, 'D')):
        W = VIT[0]; n = _n(np.cross(W[1] - W[0], W[2] - W[0])); n = n if n @ W.mean(0) > 0 else -n; x = _n(W[0] - W[1]); y = np.cross(n, x); y = y if y[1] > 0 else -y; o = W[1] * 0.90 + W[0] * 0.10 - y * 0.022 + n * 0.032; m = repere(o * (s, 1, 1), x * (s, 1, 1), y * (s, 1, 1)); sg = 1 if m[2, 2] < 0 else -1
        M = Maille(); M.tube([(0, 0, 0), (0.10, 0.012, 0.016 * sg), (0.34, 0.034, 0.010 * sg)], (0.012, 0.010, 0.006), (0.007, 0.006, 0.005), 5, 'noirmat', Y, dens=0.4); M.boite((0.345, 0.034, 0.000), (0.490, 0.013, 0.013), 'noirmat', 0.002, dens=0.3); M.boite((0, 0, 0.004 * sg), (0.052, 0.044, 0.024), 'noirmat', 0.004, dens=0.4); P.fixe('essuie' + g, M, m, None, petit=True, piece=P.piece('essuie' + g, 'rot', m, Z, (0, 0, 0), 88, 4, pos=0))
    # éclairage de planche, plafonniers
    M = Maille(); M.boite((0, 0, 0), (0.60, 0.006, 0.010), 'lampe', 0.001, dens=0.2)
    for c in M.cartes: c['lampe'] = 1
    P.moule('rampe', M); [P.pose('rampe', T(x, -0.2005, -0.690) @ E(k, 1, 1)) for x, k in ((-0.55, 0.85), (0.55, 0.85), (0, 0.7))]
    M = Maille(); M.tour([(0.044, 0), (0.044, 0.010), (0.036, 0.016), (0.032, 0.012)], 16, 'acier', use=[0, 0.5, 0], tete=False); P.moule('hublot', M); M = Maille(); M.tour([(0.032, 0.012), (0.026, 0.022), (0.010, 0.026)], 14, 'lampe', lampe=2, dens=0.4)
    for c in M.cartes: c['lampe'] = 2
    P.moule('globe', M)
    for x, y, z, n in ((-0.60, 0.532, 0.36, (0.10, -1, 0)), (0.60, 0.532, 0.36, (-0.10, -1, 0)), (0, 0.4705, -0.300, None)):
        if n is not None: m = repere((x, y, z), Z, np.cross(n, Z)); m = m if m[1, 2] < 0 else m @ R(X, 180); P.pose('hublot', m); P.pose('globe', m)
    # casque audio pendu au couple, cordon ; combiné de service ; thermos ; lampe torche ; hachette de secours
    M = Maille(); M.tube(lisse([(-0.072, -0.060, 0), (-0.080, 0.010, 0), (-0.050, 0.075, 0), (0, 0.098, 0), (0.050, 0.075, 0), (0.080, 0.010, 0), (0.072, -0.060, 0)], 11), 0.0035, 0.0100, 6, 'acier', Z, False, dens=0.6)
    for s in (-1, 1): W = Maille(); W.tour([(0.030, 0), (0.037, 0.008), (0.037, 0.022), (0.030, 0.034), (0.018, 0.038)], 14, 'bakelite', use=[0.2, 0.4, 0.5, 0.4]); W.tour([(0.024, 0.0), (0.034, -0.010), (0.030, -0.018), (0.014, -0.014)], 12, 'noirmat'); M.ajoute(W, T(s * 0.070, -0.068, 0) @ R(Y, 90 * s));
    M.tube(lisse([(-0.092, -0.080, 0.01), (-0.100, -0.120, 0.04), (-0.060, -0.140, 0.075)], 6), 0.0024, 0.0024, 5, 'noirmat', Z, False, dens=0.5); M.boite((-0.052, -0.142, 0.080), (0.024, 0.014, 0.014), 'noirmat', 0.004, dens=0.6); P.fixe('casque', M, repere((1.005, -0.030, 0.080), Z, Y) @ E(0.95), petit=True)
    M = Maille(); M.tour([(0.034, 0), (0.037, 0.006), (0.037, 0.170), (0.030, 0.190), (0.026, 0.192)], 16, 'bleu_p', use=[0.5, 0.2, 0.4, 0.5]); M.tour([(0.027, 0.192), (0.029, 0.196), (0.029, 0.236), (0.024, 0.242)], 14, 'acier', use=[0.2, 0.5, 0.6]); P.fixe('thermos', M, repere((-0.965, -0.4675, 0.300), X, (0, 0, -1)), petit=True)
    M = Maille(); M.tour([(0.013, 0), (0.014, 0.004), (0.014, 0.120), (0.021, 0.142), (0.022, 0.172), (0.018, 0.176)], 12, 'jaune_p', use=[0.5, 0.3, 0.3, 0.5, 0.6]); P.fixe('torche', M, repere((0.955, -0.450, 0.180), X, Y) @ R(Y, 0), petit=True)
    M = Maille(); M.tour([(0.028, 0), (0.028, 0.008), (0.014, 0.016), (0.012, 0.050)], 10, 'acier', use=[0, 0.5, 0.3]); M.tour([(0.036, 0.050), (0.054, 0.050), (0.060, 0.057), (0.054, 0.065), (0.036, 0.064), (0.010, 0.058)], 16, 'bakelite', fond=True, use=[0.2, 0.6, 0.7, 0.4, 0]); M.tour([(0.007, 0.060), (0.008, 0.072), (0.012, 0.090), (0.011, 0.098), (0.005, 0.102)], 8, 'bakelite', use=[0, 0.4, 0.6, 0.7]); P.moule('tiller', M)
    # pochettes à cartes sur le flanc des tablettes
    M = Maille(); M.plaque(contour(0.34, 0.170, 0.006, 1), 0.004, 'montant', 0.0015, dens=0.5); M.nappe([[(x, y, 0.004 + 0.034 * (1 - (abs(x) / 0.17) ** 4) * k) for x in np.linspace(-0.165, 0.165, 7)] for y, k in ((-0.080, 0.5), (-0.02, 1.0), (0.050, 1.0))], 'toile', dens=0.8); P.moule('pochette', M); M = Maille(); M.plaque(contour(0.215, 0.150, 0, 1), 0.008, 'papier', 0.0006, dens=0.8); P.moule('feuilles', M, lambda d: [d.rect(-0.09, 0.050, 0.02, 0.058, (60, 62, 70))] + [d.rect(-0.09, 0.040 - k * 0.011, -0.04 + 0.12 * ((k * 37) % 10) / 10, 0.043 - k * 0.011, (120, 122, 130)) for k in range(9)])
    for s, g in ((-1, 'G'), (1, 'D')):
        w = repere((s * 0.836, -0.600, 0.10), (0, 0, s), Y); w = w if w[0, 2] * s < 0 else w @ R(Y, 180); P.pose('pochette', w); P.pose('feuilles', w @ T(0.02, 0.052, 0.010) @ R(Z, 4 * s)); P.pose('feuilles', w @ T(-0.04, 0.036, 0.020) @ R(Z, -3 * s))
        # commande du train avant, sur la tablette : robuste volant à main
        h = repere((s * 0.935, -0.4645, -0.420), X, (0, 0.03, -1)); P.pose('tiller', h, P.piece('tiller' + g, 'rot', h, Z, (0, 0, 0), 70, -70, None, None, pos=0.5)); P.texte(h, 'ROULETTE AVANT', 0, 0.076, 0.0042, gras=700); ruban(h, 'SUR L’EAU : NE PAS TOUCHER', 0, 0.066, 0.0030)


accessoires()


def faisceau(pts, k=3, e=0.011, r=(0.0045, 0.0060, 0.0035), mats=('noirmat', 'sangle', 'noirmat'), n=9, haut=Y, nom='faisceau', colliers=5):
    """câbles ou tuyaux côte à côte, tenus par des colliers"""
    c = lisse(pts, n); t = np.gradient(c, axis=0); d = np.array([_n(np.cross(v, haut)) for v in t]); M = Maille()
    for i in range(k): M.tube(c + d * (i - (k - 1) / 2) * e, r[i], r[i], 5, mats[i], haut, False, dens=0.5, lum=0.5)
    for j in np.linspace(1, n - 2, colliers).round().astype(int): b = repere(c[j], d[j], np.cross(_n(t[j]), d[j])); W = Maille(); W.boite((0, 0, 0), (k * e + 0.010, 0.0150, 0.010), 'acier', 0.0015, dens=0.4, lum=0.5); M.ajoute(W, b)
    P.fixe(nom, M)


def equipements():
    """ce qu’un équipage ajoute et ce que le chantier laisse apparent : faisceaux, tuyaux, boîtiers, buses d’air, liseuses"""
    for s, g in ((1, 'G'), (-1, 'D')):
        f = lambda *a: np.array(a) * (s, 1, 1)
        faisceau([f(-0.780, 0.418, -0.500), f(-0.856, 0.416, -0.220), f(-0.915, 0.408, 0.030), f(-0.9280, 0.402, 0.34), f(-0.9360, 0.400, 0.60), f(-0.9400, 0.392, 1.18)], nom='faisceau' + g)
        faisceau([f(-0.838, -0.520, -0.86), f(-0.8280, -0.520, -0.4), f(-0.8280, -0.520, 0.1), f(-0.8280, -0.520, 0.6), f(-0.8280, -0.520, 1.18)], 2, 0.022, (0.0085, 0.0060), ('acier', 'gaine'), 9, X, 'tuyaux' + g, 6)
        # boîtier de casque et d’oxygène sur la tablette
        a = repere(f(-0.945, -0.440, -0.150), (0, 0, -s), (-0.50 * s, 0.866, 0)); M = Maille(); M.boite((0, -0.004, -0.028), (0.196, 0.094, 0.056), 'planche', 0.005, '-z', rayon=0.008, n=2, dens=0.7); P.fixe('boitier' + g, M, a, petit=True); m = facade('fac_casque' + g, 0.184, 0.082, 0, 0, a, lambda d: [d.rond(-0.058, 0.004, 0.0215, (150, 152, 148)), d.rond(-0.058, 0.004, 0.0195, (24, 25, 26), rug=0.3), d.ligne([(-0.058, 0.004), (-0.047, 0.015)], 0.0016, (240, 238, 226))] + [d.ligne([(-0.058 + math.cos(rad(t)) * 0.0150, 0.004 + math.sin(rad(t)) * 0.0150), (-0.058 + math.cos(rad(t)) * 0.0180, 0.004 + math.sin(rad(t)) * 0.0180)], 0.0011, (236, 234, 222)) for t in range(-40, 230, 30)], 'facade'); P.texte(m, 'OXYGÈNE', -0.058, 0.0335, 0.0044, gras=800); P.texte(m, 'BAR', -0.058, -0.0060, 0.0030)
        for i, (t, x) in enumerate((('INTERPHONE', 0.004), ('RADIO', 0.036))): P.pose('rheostat', m @ T(x, 0.006, 0) @ R(Z, 40 - 75 * i) @ E(1.25)); P.texte(m, t, x, 0.0260, 0.0036)
        for i, t in enumerate(('CASQUE', 'MICRO')): P.pose('prise', m @ T(0.070, 0.018 - i * 0.030, 0)); P.texte(m, t, 0.070, 0.0315 - i * 0.030, 0.0036)
        ruban(m, 'COMMANDANT' if s > 0 else 'COPILOTE', 0.012, -0.0290, 0.0050)
        # buse d’air orientable au bout de la tablette, liseuse sur le montant
        P.pose('buse', repere(f(-0.925, -0.4660, -0.690), X, (0, 0.45, -0.89)))
        A, B = VIT[0][0] * 0.5 + VIT[1][1] * 0.5, VIT[0][3] * 0.5 + VIT[1][2] * 0.5; y = _n(B - A); n = _n(-(A + B) / 2); n = _n(n - y * (n @ y)); o = A + (B - A) * 0.940 + n * 0.022; P.pose('liseuse', repere(o * (s, 1, 1), np.cross(y * (s, 1, 1), n * (s, 1, 1)), y * (s, 1, 1)))


def moules_equipements():
    M = Maille(); M.tour([(0.0085, 0), (0.0085, 0.0030), (0.0060, 0.0044), (0.0040, 0.0044), (0.0038, 0.0006)], 10, 'acier', use=[0.3, 0.7, 0.5, 0], dens=0.8); P.moule('prise', M)
    M = Maille(); M.tour([(0.036, 0), (0.036, 0.004), (0.029, 0.012), (0.0255, 0.012), (0.0240, 0.004)], 16, 'noir', use=[0.2, 0.6, 0.5, 0], dens=0.7, tete=False); M.tour([(0.0235, 0.002), (0.0215, 0.012), (0.0130, 0.0195), (0.0110, 0.0195), (0.0100, 0.006)], 14, 'acier', use=[0.2, 0.4, 0.7, 0], dens=0.7); P.moule('buse', M)
    M = Maille(); M.boite((0, 0, 0.004), (0.026, 0.036, 0.010), 'noir', 0.0020, '-z', dens=0.7); M.tube(lisse([(0, 0.004, 0.008), (0.002, 0.010, 0.030), (0.004, -0.010, 0.050), (0.004, -0.034, 0.052)], 7), 0.0038, 0.0038, 6, 'acier', X, False, dens=0.7); W = Maille(); W.tour([(0.0085, 0), (0.0105, 0.006), (0.0125, 0.034), (0.0118, 0.036), (0.0100, 0.030)], 12, 'noir', use=[0.4, 0.3, 0.7, 0.3], dens=0.8); M.ajoute(W, T(0.004, -0.030, 0.052) @ R(X, 96)); P.moule('liseuse', M)


moules_equipements(); equipements()


# ===================================================================== 9. volants massifs, palonniers, sièges
def volants():
    M = Maille(); M.sym = True; H = 0.0
    # moyeu de fonte peinte, carter de chaîne ; jante épaisse ouverte en haut, branches larges
    M.boite((0, -0.006, 0.002), (0.128, 0.104, 0.060), 'bakelite', 0.011, rayon=0.022, n=3, dens=1.0); M.plaque(contour(0.084, 0.060, 0.005, 2, 0, -0.004), 0.0030, 'creme', 0.0008, z0=0.0320, dens=1.2)
    for s in (-1, 1):
        L = lisse([(s * 0.050, -0.018, 0.0), (s * 0.104, -0.030, 0.004), (s * 0.150, -0.014, 0.010), (s * 0.176, 0.030, 0.014), (s * 0.182, 0.080, 0.014), (s * 0.172, 0.124, 0.008), (s * 0.158, 0.152, 0.000)], 13)
        a = np.interp(np.linspace(0, 1, 13), (0, 0.2, 0.45, 0.8, 1), (0.0170, 0.0165, 0.0190, 0.0210, 0.0180)); M.tube(L, a, a * 1.22, 10, 'bakelite', Z, dens=0.95)
        M.boite((s * 0.157, 0.150, 0.010), (0.036, 0.034, 0.032), 'bakelite', 0.0070, rayon=0.0090, n=2); M.boite((s * 0.141, 0.128, 0.030), (0.012, 0.012, 0.010), 'creme', 0.002, '-z')
    for k, c in enumerate(M.cartes):
        for i, q in enumerate(M.c):
            if q == k and c['mat'] == 'bakelite': M.us[i] = 0.32 + 0.38 * abs(math.sin(i * 0.9))
    P.moule('volant', M)
    # bouton de largage sur la corne gauche, sous un anneau jaune
    M = Maille(); M.tour([(0.0125, 0), (0.0125, 0.0060), (0.0095, 0.0072)], 14, 'jaune_p', tete=False, use=[0.4, 0.8]); P.moule('bague_largage', M); M = Maille(); M.tour([(0.0092, 0.0), (0.0092, 0.0085), (0.0070, 0.0105)], 14, 'rouge_p', use=[0.2, 0.7]); P.moule('bouton_largage', M)
    M = Maille(); M.tube([(0, 0, -0.026), (0, -0.030, -0.066), (0, -0.11, -0.096), (0, -0.84, -0.150)], (0.036, 0.040, 0.034, 0.034), (0.036, 0.040, 0.034, 0.034), 12, 'tole', X, False, dens=0.55); M.tour([(0.044, -0.030), (0.046, -0.020), (0.046, -0.004)], 14, 'acier', tete=False, dens=0.6); P.moule('manche', M)
    M = Maille(); n = 6; M.tour([(0.098 - 0.048 * k / n + (0.008 if k % 2 else -0.004), 0.125 * k / n) for k in range(n + 1)], 14, 'noirmat', dens=0.4, tete=False); P.moule('soufflet', M)
    for s, g in ((-1, 'G'), (1, 'D')):
        h = repere((s * 0.50, -0.440, -0.478), X, (0, 0.965, -0.262)); a = P.piece('manche' + g, 'rot', T(s * 0.50, -1.18, -0.60), X, (0, 0, 0), -6.5, 6.5, None, None, pos=0.5, etat='profondeur'); b = P.piece('volant' + g, 'rot', h, Z, (0, 0, 0), 62, -62, None, None, pos=0.5, parent=a, etat='ailerons')
        P.pose('volant', h, b); P.pose('manche', T(s * 0.50, -0.440, -0.478), a); P.pose('soufflet', repere((s * 0.50, -1.22, -0.640), X, (0, 0, -1)))
        q = h @ T(-0.157, 0.156, 0.0255); P.pose('bague_largage', q, b); P.pose('bouton_largage', q, P.piece('largage.volant' + g, 'trans', q, (0, 0, -1), a=0.0045, cle='largage', pos=0, parent=b)); P.texte(q, 'LARGAGE', 0, -0.0185, 0.0036, (255, 120, 90), z=0.0012, gras=800, piece=b)
        for k, (t, c) in enumerate((('AVANT L’ÉCOPAGE', (150, 30, 22)), ('TRAIN RENTRÉ', (44, 44, 48)), ('VOLETS ÉCOPAGE', (44, 44, 48)), ('ZONE LIBRE', (44, 44, 48)))): P.texte(h, t, 0, 0.0160 - k * 0.0118, 0.0052 if k == 0 else 0.0044, c, z=0.0355, gras=800 if k == 0 else 700, piece=b, larg=0.074, lum=0)
        for u, v in ((-0.036, 0.021), (0.036, 0.021), (-0.036, -0.029), (0.036, -0.029)): P.texte(h, '§vis', u, v, 0.0060, (70, 68, 62), z=0.0355, lum=0, piece=b, angle=u * 900)


def palonniers():
    M = Maille(); M.boite((0, 0, 0), (0.120, 0.150, 0.014), 'acier', 0.004, rayon=0.016, n=2, dens=0.7); M.boite((0, -0.080, 0.014), (0.120, 0.022, 0.032), 'acier', 0.004, dens=0.5); M.tube([(0, 0.02, -0.008), (0, -0.10, -0.10), (0, -0.20, -0.12)], 0.016, 0.016, 6, 'tole', X, False, dens=0.3); P.moule('pedale', M, lambda d: [d.ligne([(-0.048, y), (0.048, y)], 0.0060, (30, 30, 32), creux=0.0006, rug=0.9, metal=0) for y in np.linspace(-0.058, 0.058, 8)] + [d.rond(0, 0, 0.022, (120, 124, 126), rug=0.5)])
    for s, g in ((-1, 'G'), (1, 'D')):
        for t, c in ((-1, 'g'), (1, 'd')): h = repere((s * 0.50 + t * 0.110, -0.985, -0.905), X, (0, 0.86, -0.50)); P.pose('pedale', h, P.piece('pedale' + g + c, 'trans', h, (0, 0, 1), (0, 0, 0), -0.045 * t, 0.045 * t, None, None, pos=0.5, etat='palonnier'))


def coussin_rond(l, h, e, mat, bombe=0.014, r=0.05, creuse=0.0, dens=0.6, lum=0.55):
    """coussin rembourré à coins ronds : boudin sur le pourtour, couture, dessus bombé"""
    M = Maille(); c = lambda k, z: np.column_stack([contour(l * k, h * k if l > h else h - l * (1 - k), min(r, l / 2 - 0.001, h / 2 - 0.001) * (0.6 + 0.4 * k), 3), np.full(16, z)]); b = l if l < h else h; q = lambda d: 1 - d * 2 / l
    G = [c(q(0.012), 0.0), c(1, e * 0.30), c(1, e * 0.62), c(q(0.012), e * 0.90), c(q(0.034), e), c(q(min(0.105, b * 0.30)), e + bombe * 0.8)]
    for g in G[-1:]: g[:, 2] -= creuse * (1 - np.abs(g[:, 0]) / (l / 2)) ** 1.2
    ids = M.anneaux(G, mat, 'bbbpp', dens=dens, lum=lum, use=[0, 0.1, 0.35, 0.4, 0]); cc = M.carte(mat, dens, lum, plan=True); o = M.som((0, 0, e + bombe - creuse)); d = ids[-1]; p = [M.v[i] for i in d]
    for i in range(16): j = (i + 1) % 16; M.face((d[i], d[j], o), [tuple(p[i][:2]), tuple(p[j][:2]), (0, 0)], cc, 0)
    return M


def sieges():
    """sièges de travail : cuvette de tôle, tubes, coussins de skaï brun, housse de toile"""
    A = Maille(); A.sym = True; aj = lambda Q, m=None: A.ajoute(Q, m)
    Q = coussin_rond(0.46, 0.45, 0.095, 'skai', 0.014, 0.06, 0.020, 0.55, 0.5); aj(Q, repere((0, -0.100, 0), X, (0, 0.06, -1))); do = repere((0, 0.300, 0.240), (-1, 0, 0), (0, 1, 0.16))
    for y, h in ((-0.215, 0.180), (-0.025, 0.180), (0.165, 0.180)): Q = coussin_rond(0.42, h, 0.075, 'skai', 0.016, 0.045, 0.018, 0.55, 0.55); aj(Q, do @ T(0, y, 0.012))
    Q = coussin_rond(0.29, 0.165, 0.066, 'skai', 0.016, 0.060, 0.0, 0.6, 0.6); aj(Q, do @ T(0, 0.375, 0.006)); Q = Maille(); Q.boite((0, 0.372, -0.004), (0.27, 0.140, 0.022), 'montant', 0.010, rayon=0.04, n=2, dens=0.5, lum=0.5); aj(Q, do)
    Q = Maille(); f = lambda l, h, z: np.column_stack([contour(l, h, 0.05, 3), np.full(16, z)]); Q.anneaux([f(0.40, 0.58, -0.040), f(0.47, 0.64, -0.030), f(0.49, 0.65, 0.016), f(0.474, 0.634, 0.016), f(0.45, 0.61, -0.006)], 'montant', 'pbpb', fond=True, tete=True, dens=0.45, lum=0.5, use=[0.5, 0.5, 0.8, 0]); aj(Q, do)
    Q = Maille(); Q.boite((0, -0.140, 0.01), (0.49, 0.055, 0.47), 'montant', 0.010, dens=0.4, lum=0.4); aj(Q)
    for s in (-1, 1):       # tubes cintrés, rails, accoudoirs
        Q = Maille(); Q.tube(lisse([(s * 0.255, -0.150, -0.22), (s * 0.262, 0.105, -0.20), (s * 0.262, 0.135, -0.16), (s * 0.262, 0.135, 0.18), (s * 0.255, 0.16, 0.255)], 9), 0.0135, 0.0135, 7, 'acier', X, False, dens=0.5, lum=0.5); Q.boite((s * 0.262, 0.156, 0.0), (0.050, 0.030, 0.270), 'skai', 0.010, rayon=0.010, n=2, dens=0.6, lum=0.6); Q.tube([(s * 0.20, -0.16, -0.16), (s * 0.20, -0.43, -0.20)], 0.016, 0.016, 6, 'acier', X, False, dens=0.3, lum=0.4); Q.tube([(s * 0.20, -0.16, 0.16), (s * 0.20, -0.43, 0.20)], 0.016, 0.016, 6, 'acier', X, False, dens=0.3, lum=0.4); Q.boite((s * 0.20, -0.437, 0.02), (0.045, 0.018, 0.62), 'acier', 0.003, dens=0.25, lum=0.4); aj(Q)
        ch = lisse([app(do, (s * 0.075, 0.300, 0.030)), app(do, (s * 0.085, 0.22, 0.100)), app(do, (s * 0.090, 0.03, 0.098)), app(do, (s * 0.075, -0.17, 0.104)), app(do, (s * 0.030, -0.255, 0.135))], 9); Q = Maille(); Q.tube(ch, 0.0245, 0.0022, 4, 'sangle', X, False, dens=0.8, lum=0.5, sec=[(-1, -1), (1, -1), (1, 1), (-1, 1)]); aj(Q)
        ch = lisse([(s * 0.248, -0.055, 0.12), (s * 0.205, 0.016, 0.07), (s * 0.13, 0.016, 0.055), (s * 0.03, 0.014, 0.062)], 6); Q = Maille(); Q.tube(ch, 0.0025, 0.0245, 4, 'sangle', Y, False, dens=0.8, lum=0.5, sec=[(-1, -1), (1, -1), (1, 1), (-1, 1)]); aj(Q)
    Q = Maille(); Q.tour([(0.028, 0), (0.032, 0.006), (0.030, 0.014), (0.016, 0.018)], 12, 'metal', use=[0, 0.5, 0.5]); aj(Q, repere((0, 0.022, 0.060), X, (0, 0.35, -0.9)))
    for s in (-1, 1): P.fixe('siege', A, T(s * 0.50, -0.775, 0.0 if s > 0 else 0.10))


volants(); palonniers(); sieges()


# ===================================================================== 10. la vie du poste : sel, coulures, éclats, adhésifs
def patine():
    for s in (1, -1):
        for k, W in enumerate(VIT):               # sel dans les coins bas des cadres et coulures sur les montants
            n, r = tableau_vitre(W, s); w = W * (s, 1, 1); y = _n(w[2] - w[1]); a, b = w[0], w[1]; ex = _n(b - a); o = 0.0125 + BRIDE[k]
            for i, (t, nm, l) in enumerate(((0.10, '§sel0', 0.050), (0.88, '§sel1', 0.044), (0.52, '§sel1', 0.036))): tache(a + (b - a) * t - y * (o * 0.52) + n * 0.0044, n, y, nm, l * (0.7 if k == 0 else 1), SEL, angle=GEN.random() * 40 - 20, z=0.0006)
        for k in (0, 1):
            A, B = (VIT[k][0] * 0.5 + VIT[k + 1][1] * 0.5), (VIT[k][3] * 0.5 + VIT[k + 1][2] * 0.5); y = _n(B - A); n = -(A + B) / 2; n = _n(n - y * (n @ y))
            for i, t in enumerate((0.88, 0.40)): q = A + (B - A) * t + n * 0.0232; tache(q * (s, 1, 1), n * (s, 1, 1), y * (s, 1, 1), '§coulure%d' % ((i + k) % 3), 0.17, SUIE if i else SEL, z=0.0006)
        # genoux et mains : peinture usée sur le bord de la tablette et de la planche
        for z in (-0.66, -0.22, 0.02, 0.24): x = np.interp(z, [SEUIL[1][2], SEUIL[2][2], SEUIL[3][2]], [SEUIL[1][0], SEUIL[2][0], SEUIL[3][0]]) + 0.135; x = min(-0.838, x); tache((s * (x - 0.040), -0.4655, z), (0, 1, 0), (s, 0, 0), '§eclat%d' % (int(abs(z) * 10) % 4), 0.034, ROUI if z > -0.1 else NU, angle=GEN.random() * 60, z=0.0012)
    m = PL
    for x, y, nm, l, a in ((-0.300, -0.108, '§eclat0', 0.020, 30), (-0.700, -0.098, '§eclat1', 0.022, 10), (0.305, -0.110, '§eclat2', 0.022, 60), (-0.845, 0.030, '§eclat3', 0.026, 90), (0.845, -0.060, '§eclat0', 0.026, 80), (-0.272, 0.136, '§eclat2', 0.014, 0)): P.texte(m, nm, x, y, l, (150, 153, 150), lum=0, angle=a, z=0.0006)
    ruban(m, 'POMPE 2 : LENTE À FROID', 0.0, 0.1475, 0.0024, (204, 194, 160), (40, 40, 60), -0.8); ruban(PLF @ T(0, -LPLF / 2 - 0.0105, -0.0005), 'REMPLISSAGE : 12 SECONDES — 6 000 LITRES', 0, 0, 0.0036)



def pochoirs():
    """marques peintes au pochoir et rivets, posés sur la vraie peau par lancer de rayon"""
    peau = coque_reelle(); e = np.cross(peau[:, 1] - peau[:, 0], peau[:, 2] - peau[:, 0]); NOIRP, ROUGEP = (46, 50, 45), (150, 34, 26)
    def pose(t, o, d, haut, h, coul=NOIRP, gras=700, larg=None, dl=0.0):
        mi = (o[0] if o[0] else d[0]) > 0; g = np.array((-1.0 if mi else 1.0, 1, 1)); o, d, haut = np.array(o, float) * g, _n(d) * g, np.array(haut, float) * g; k = percute(peau, o, d)      # seule la peau gauche existe : la droite est son reflet
        if k is None: return print('  pochoir dans le vide :', t, o)
        p = o + d * k; q = np.abs(((peau.mean(1) - p) ** 2).sum(1)); i = int(np.argmin(np.where(np.abs(((p - peau[:, 0]) * e).sum(1)) / np.maximum(np.linalg.norm(e, axis=1), 1e-12) < 2e-3, q, 9))); n = _n(e[i]); n = n if n @ d < 0 else -n; p, n, haut = p * g, n * g, haut * g
        x = _n(np.cross(haut, n)); P.texte(repere(p + n * 0.0012 + x * dl, x, np.cross(n, x)), t, 0, 0, h, coul, z=0, lum=0, gras=gras, larg=larg)
    for s in (-1, 1):
        for z in (-0.42, 0.10, 0.62):                 # rivets de part et d’autre des raccords de tôle, sous la tablette
            for y in np.arange(-0.555, -0.86, -0.050): pose('§rivet', (0, y, z + 0.022), (s, 0, 0), Y, 0.0070, RIV)
        for z, t in ((-0.36, 'C 4'), (0.16, 'C 5'), (0.68, 'C 6')): pose(t, (0, -0.600, z), (s, 0, 0), Y, 0.0150, gras=800)
        pose('ISSUE DE SECOURS', (0, -0.385, 0.300), (s, 0, 0), Y, 0.0135, ROUGEP, 800); pose('POUSSER VERS L’EXTÉRIEUR', (0, -0.412, 0.300), (s, 0, 0), Y, 0.0070, ROUGEP, 700)
        pose('NE PAS S’APPUYER', (0, -0.385, -0.330), (s, 0, 0), Y, 0.0085); pose('NE RIEN POSER', (s * 0.885, 0, -0.470), (0, -1, 0), (s, 0, 0), 0.0080)
        pose('RETOUR HYDRAULIQUE', (0, -0.560, -0.150), (s, 0, 0), Y, 0.0065); pose('207 BAR', (0, -0.573, -0.150), (s, 0, 0), Y, 0.0065); pose('CÂBLES 28 V', (0, -0.500, 0.450), (s, 0, 0), Y, 0.0075)


patine(); pochoirs()
for t in P.textes:           # gravures du plafond : lues à plus d’un mètre, un peu plus grandes
    if 't' in t and t['m'][1, 3] > 0.47 and t['m'][2, 3] > -0.34 and t['t'][0] != '§' and t['h'] < 0.0042: t['h'] *= 1.12
P.facteur = {'baie*T': 0.7, 'baie?2': 0.5, 'baie*': 0.75, 'renfort*': 1.0, 'casquette': 1.0, 'cloison': 0.75, 'caisson': 0.75, 'plancher': 0.8, 'extincteur': 0.5, 'gilet': 0.6, 'planche_fond': 0.6, 'siege': 0.80, 'pylone_corps': 0.85, 'couple*': 0.8,
             'planche': 1.6, 'fac_*': 1.75, 'cadre_*': 1.45, 'ecran_*': 1.45, 'cadran_*': 1.4, 'platine_*': 1.4, 'pyl_*': 1.2, 'rad*': 1.3, 'plf_*': 1.10, 'volant': 1.35, 'bloc_manettes': 1.15, 'tete_*': 1.3, 'selecteur*': 1.5, 'rheostat': 1.5, 'bascule*': 1.5, 'levier_*': 1.4, 'poignee_*': 1.4, 'largage*': 1.4}
P.combler = {'baie*': (5, 0.35)}
RETOURNER = 'cielG cielD paroiG paroiD plafond flanc_arG flanc_arD bloc_manettes fente tablier meneau baieG0 baieG1 baieG2 baieGT baieD0 baieD1 baieD2 baieDT couple0G couple0D couple1G couple1D couple2G couple2D'      # parois bâties vers l’extérieur (étape « sens » pour vérifier)
for k in RETOURNER.split(): P.moules[k].retourner()
if '--sansjoints' not in sys.argv:
    for g in 'GD':
        for z in (-0.60, -0.12, 0.40): joint(P, 'paroi' + g, Z, z, lambda p: p[1] > -0.462, 0.0016, 0.0)
        for z in (-0.42, 0.10, 0.62): joint(P, 'paroi' + g, Z, z, lambda p: p[1] < -0.49, 0.0020, 0.0)
        joint(P, 'flanc_ar' + g, Y, 0.060, None, 0.0020); joint(P, 'ciel' + g, Z, 0.34, None, 0.0018)


# ===================================================================== étapes
VUES = {   # position, cap, tangage, fov vertical
    'pilote': (OEIL, 0, -5.8, 50), 'plafond': (OEIL, 28, 38, 64), 'manettes': (OEIL, 40, 20, 48), 'pylone': (OEIL, 40, -46, 60), 'droite': (OEIL, 72, -10, 62), 'gauche': (OEIL, -62, -14, 62), 'arriere': ((-0.35, 0.05, -0.35), 160, -8, 70),
    'large': ((0, 0.08, 0.72), 0, -8, 74), 'planche': ((-0.42, -0.20, -0.16), 4, -12, 46), 'eau': ((-0.20, -0.20, -0.36), 0, -14, 46), 'bas': (OEIL, 0, -52, 62), 'siege': ((0.10, 0.10, -0.55), 215, -30, 66)}

# toiles propres au poste : à gauche ce qui bouge en vol, à droite ce qui change lentement
TOILES = {'vive': {'l': 1536, 'h': 512, 'zones': {'pfd': [0, 0, 545, 436], 'nd': [545, 0, 545, 436], 'cadran_vitesse': [1090, 0, 176, 176], 'cadran_alti': [1266, 0, 176, 176], 'cadran_horizon': [1090, 176, 176, 176], 'cadran_vario': [1266, 176, 144, 144], 'compas': [1090, 356, 200, 98], 'pa_vit': [1300, 356, 176, 64], 'pa_cap': [1300, 424, 154, 64]}},
          'lente': {'l': 1280, 'h': 960, 'zones': {'am_moteurs': [0, 0, 563, 512], 'am_systemes': [563, 0, 640, 512], 'am_huile1': [0, 512, 144, 144], 'am_huile2': [144, 512, 144, 144], 'am_hydro': [288, 512, 144, 144], 'am_volts': [432, 512, 144, 144], 'am_eau': [576, 512, 144, 144], 'am_volets': [720, 512, 144, 144], 'cadran_montre': [864, 512, 128, 128],
                                                   'navcom1': [0, 660, 450, 87], 'navcom2': [0, 750, 450, 87], 'transpondeur': [460, 660, 320, 80], 'essence': [460, 745, 320, 88], 'pa_alt': [800, 660, 208, 64]}}}

if __name__ == '__main__': etapes(P, VUES, meta={'oeil': {'x': OEIL[0], 'y': OEIL[1], 'z': OEIL[2], 'fov': 50, 'tangage': -5.8}, 'toiles': TOILES, 'sel': 0.8})
