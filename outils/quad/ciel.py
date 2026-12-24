#!/usr/bin/env python3
"""Crampons : les nuages et les nappes du ciel, data/quad/ciel/ (docs/JEU-QUAD.md, § 6.3 ; js/sim/quad-ciel.js).

    ATELIER=/chemin/de/travail python3 outils/quad/ciel.py <étape>…      étapes, dans l’ordre : simuler, planche, nappes (ou « tout »)

Aucune donnée extérieure : tout est calculé ici. Il faut gcc (avec OpenMP), numpy, scipy, OpenCV et Pillow. FILS : nombre de fils (2).

simuler   (deux heures sur deux fils) de vrais cumulus, par ciel.c : des bulles d’air chaud et humide montent, condensent, se mélangent à l’air sec. Une grille d’eau par minute.
planche   (une heure) chaque case de la planche : le nuage vu de côté ou de dessous, éclairé grain à grain (diffusions multiples) par un soleil venu de quatre azimuts et de deux
          hauteurs, plus le ciel et le sol. Les cases déjà faites ne se refont que si leur recette change. → ciel/nuages.webp
nappes    (une minute) les couches d’altitude, sans couture : cirrus, moutons, plafond de pluie ; et la Voie lactée. → ciel/hauts.webp

nuages.webp : feuille grise de 2 048 × 3 040, dix feuilles (racine carrée de la lumière, à ECH près) : les quatre azimuts à 7° (gauche-droite puis haut-bas), les quatre à 40°, toutes de
1 024 × 608 ; dessous, à gauche l’opacité (1 024 × 608), à droite ce qui vient du ciel puis du sol (512 × 304). Base du nuage à 6 % du bas de sa case.
hauts.webp : feuille grise de 1 024 × 1 024 : cirrus, moutons ; plafond, Voie lactée (longitude, latitude galactiques de −45° à 45°).
Les cases (place, taille, part occupée) sont recopiées dans CASES, en tête de js/sim/quad-ciel.js : les deux restent d’accord.
"""
import hashlib, json, os, subprocess, sys
import numpy as np

ICI = os.path.dirname(os.path.abspath(__file__))
DEPOT = os.path.dirname(os.path.dirname(ICI))
ATELIER = os.environ.get('ATELIER') or os.path.join(os.path.dirname(DEPOT), 'atelier')
BASE = os.path.join(ATELIER, 'ciel', 'nuages')
SORTIE = os.path.join(DEPOT, 'data', 'quad', 'ciel')
OUTIL = os.path.join(BASE, 'ciel')
FILS = os.environ.get('FILS', '2')

# nom, mailles, étages, maille (m), minutes, graine, genre (voir GENRES dans ciel.c)
CHAMPS = [('e1', 128, 60, 16, 11, 5, 1), ('g0', 256, 128, 8, 11, 7, 0), ('p1', 128, 64, 8, 9, 1, 3), ('p2', 128, 64, 8, 9, 2, 3), ('p3', 128, 64, 8, 9, 3, 3), ('e0', 128, 72, 16, 12, 3, 0), ('e3', 128, 64, 16, 11, 7, 0),
          ('h0', 256, 40, 10, 11, 21, 4)]
RAYONS, ECH, QUALITE, HAUT = 144, .42, 78, 608
# opaque : épaisseur du nuage ; plus bas, la lumière le traverse et ses bords s’effilochent. serre : réduit dans sa case, base en place
CASES = [
    {'champ': 'g0-07', 'az': 180, 'site': 12, 'x': 0, 'y': 0, 'l': 512, 'h': 256, 'flou': .5, 'serre': .95},      # deux grands
    {'champ': 'g0-08', 'az': 0, 'site': 11, 'x': 512, 'y': 0, 'l': 512, 'h': 256, 'flou': .5, 'serre': .95},
    {'champ': 'e1-07', 'az': 180, 'site': 12, 'x': 0, 'y': 256, 'l': 256, 'h': 128},                              # sept moyens
    {'champ': 'e1-07', 'az': 300, 'site': 12, 'x': 256, 'y': 256, 'l': 256, 'h': 128},
    {'champ': 'g0-06', 'az': 0, 'site': 12, 'x': 512, 'y': 256, 'l': 256, 'h': 128},
    {'champ': 'g0-07', 'az': 60, 'site': 12, 'x': 768, 'y': 256, 'l': 256, 'h': 128},
    {'champ': 'e3-07', 'az': 0, 'site': 10, 'x': 0, 'y': 384, 'l': 256, 'h': 128, 'opaque': .7, 'grain': 1.5, 'rayons': 96},
    {'champ': 'h0-06', 'az': 45, 'site': 10, 'x': 256, 'y': 384, 'l': 256, 'h': 128, 'opaque': .7, 'grain': 1.5, 'rayons': 96},
    {'champ': 'e1-09', 'az': 60, 'site': 10, 'x': 512, 'y': 384, 'l': 256, 'h': 128, 'opaque': .5, 'grain': 1.5, 'rayons': 96},
    {'champ': 'g0-07', 'az': 0, 'site': 90, 'x': 768, 'y': 384, 'l': 256, 'h': 128},                               # un nuage vu d’en dessous, plus large que haut
    {'champ': 'p2-09', 'az': 0, 'site': 12, 'x': 0, 'y': 512, 'l': 192, 'h': 96, 'opaque': .6, 'grain': 2, 'de': [256, 128]},      # deux lambeaux
    {'champ': 'p1-09', 'az': 90, 'site': 12, 'x': 192, 'y': 512, 'l': 192, 'h': 96, 'opaque': .6, 'grain': 2, 'de': [256, 128]},
    {'champ': 'e1-06', 'az': 120, 'site': 10, 'x': 384, 'y': 512, 'l': 192, 'h': 96, 'opaque': .35, 'grain': 2, 'rayons': 96},      # trois petits, à demi transparents
    {'champ': 'p3-06', 'az': 0, 'site': 10, 'x': 576, 'y': 512, 'l': 192, 'h': 96, 'opaque': .8, 'grain': 2, 'rayons': 96},
    {'champ': 'e0-06', 'az': 0, 'site': 10, 'x': 768, 'y': 512, 'l': 192, 'h': 96, 'opaque': .35, 'grain': 2, 'rayons': 96},
    {'procede': 'rideau', 'x': 960, 'y': 512, 'l': 64, 'h': 96, 'flou': 0},                                       # la pluie au loin
]


def dire(*a): print(*a, flush=True)


# ======================================================================================================================= 1. simulation
def outil():
    os.makedirs(BASE, exist_ok=True)
    src = os.path.join(ICI, 'ciel.c')
    if not os.path.exists(OUTIL) or os.path.getmtime(OUTIL) < os.path.getmtime(src):
        subprocess.run(['gcc', '-O3', '-march=native', '-ffast-math', '-fopenmp', src, '-o', OUTIL, '-lm'], check=True)
    return OUTIL


def lancer(*a, **k):
    return subprocess.run(['nice', '-n', '10', outil()] + [str(x) for x in a], check=True, env=dict(os.environ, OMP_NUM_THREADS=FILS), **k)


def simuler():
    for nom, n, h, pas, minutes, graine, genre in CHAMPS:
        voulus = [c['champ'] for c in CASES if c.get('champ', '').startswith(nom + '-')]              # les instants dont la planche a besoin
        if voulus and all(os.path.exists(os.path.join(BASE, v + '.bin')) for v in voulus): dire(nom, ': déjà là'); continue
        dire('simulation', nom); lancer('simule', os.path.join(BASE, nom), n, h, pas, minutes, graine, genre)


# ======================================================================================================================= 2. planche
def lire(p):
    d = open(p, 'rb').read(); l, h, c, _ = np.frombuffer(d[:16], np.int32)
    return np.frombuffer(d[16:], np.float32).reshape(h, l, c).copy()


def grille(p): return np.fromfile(p, np.int32, 3), float(np.fromfile(p, np.float32, 1, offset=16)[0])


def rend(ent, sor, l, h, rayons, c, larg, haut, cote):
    """une image de douze couches : lumière de quatre azimuts à 7°, à 40°, ciel, sol, opacité, profondeur"""
    (nx, ny, nz), dx = grille(ent)
    lancer('eclaire', ent, sor, l, h, rayons, c['az'], c['site'], 1, c.get('opaque', 1), c.get('grain', 1), 0, 4, 0, nx, ny, nz, '%.1f' % larg, '%.1f' % haut, '%.1f' % cote, stdout=subprocess.DEVNULL)
    return lire(sor)


def case(c):
    """cadrage serré, trouvé sur une petite image ; base du nuage à 6 % du bas (vu d’en dessous : au milieu)"""
    if c.get('procede') == 'rideau': return rideau(c['l'], c['h'])
    ent = os.path.join(BASE, c['champ'] + '.bin'); l, h = c.get('de') or (c['l'], c['h']); rayons = c.get('rayons', RAYONS); (nx, ny, nz), dx = grille(ent)
    larg, haut, cote = nx * dx * 1.05, ny * dx * .5, 0.0; cle = json.dumps([{q: v for q, v in c.items() if q not in ('flou', 'x', 'y', 'l', 'h', 'de', 'serre', 'rayons')}, l, h, rayons]); nom = os.path.join(BASE, 'case-' + hashlib.md5(cle.encode()).hexdigest()[:10])
    if os.path.exists(nom + '.json') and os.path.exists(nom + '.raw'): return lire(nom + '.raw')
    for _ in range(2):
        a = rend(ent, nom + '.essai', 160, 80, 24, c, larg, haut, cote)[:, :, 10]; m = a > .10; xs = np.where(m.sum(0) > 1)[0]; ys = np.where(m.sum(1) > 2)[0]
        p = larg / 160; x0, x1, y0, y1 = xs[0], xs[-1] + 1, ys[0], ys[-1] + 1
        if c['site'] > 80:
            larg = max(2 * max(80 - x0, x1 - 80) / .93, 2 * max(40 - y0, y1 - 40) / .88 * 2) * p; dire('part occupée de la case (CASES.dessous) : %.3f' % ((x1 - x0) * p / larg)); continue
        n = max((x1 - x0) / .93, (y1 - y0) / .88 * 2) * p; cote += ((x0 + x1) / 2 - 80) * p; haut += (40 - y1) * p + n / 2 * (.5 - .06); larg = n
    im = rend(ent, nom + '.raw', l, h, rayons, c, larg, haut, cote); os.remove(nom + '.essai'); open(nom + '.json', 'w').write(cle); dire(c['champ'], c['az'], 'largeur %.0f m' % larg)
    return im


def rideau(l, h):
    """rideau de pluie : stries douces, un peu penchées, bords fondus"""
    r = np.random.RandomState(5); x = np.arange(l); s = np.zeros(l)
    for n, k in ((5, 1.0), (11, .7), (23, .45), (47, .22)): s += k * np.interp(x, np.linspace(0, l, n), r.rand(n) - .5)
    s = np.clip(.62 + s * .62, .08, 1); y = (np.arange(h) + .5) / h; b = np.clip(np.minimum(x + .5, l - x - .5) / (l * .30), 0, 1); b = b * b * (3 - 2 * b); im = np.zeros((h, l, 12), np.float32)
    for j in range(h): im[j, :, 10] = np.clip(b * np.interp(x + 9 * (y[j] - .5), x, s) * (1 - .30 * y[j]) * np.clip((1 - y[j]) * 9, 0, 1) * np.clip((y[j] - .09) * 11, 0, 1), 0, 1)
    im[:, :, :10] = .2 * im[:, :, 10:11]; return im


def cadrer(im, c):
    """réduit l’image à la taille de sa case, et serre le nuage autour de sa base (le haut ne touche plus le bord)"""
    import cv2
    l, h, s = c['l'], c['h'], c.get('serre', 1); H, L = im.shape[:2]
    if (L, H) != (l, h): im = np.dstack([cv2.resize(im[:, :, n], (l, h), interpolation=cv2.INTER_AREA) for n in range(im.shape[2])])
    if s != 1: M = np.float32([[s, 0, l * (1 - s) / 2], [0, s, h * .94 * (1 - s)]]); im = np.dstack([cv2.warpAffine(im[:, :, n], M, (l, h), flags=cv2.INTER_AREA) for n in range(im.shape[2])])
    return im


def lisser(v):
    """le grain du hasard s’en va, les bourgeons restent : filtre bilatéral, en échelle relative"""
    import cv2
    e = v.max() or 1; u = np.sqrt(np.clip(v / e, 0, None)).astype(np.float32)
    u = cv2.bilateralFilter(u, 9, .055, 2.4); u = cv2.bilateralFilter(u, 7, .035, 2.0); return u * u * e


def etaler(c, a):
    """la couleur (non multipliée) se prolonge au-delà du bord : réductions, puis retour"""
    import cv2
    P = [(c * a, a)]; demi = dict(fx=.5, fy=.5, interpolation=cv2.INTER_AREA)
    while min(P[-1][1].shape) > 2: q, p = P[-1]; P.append((cv2.resize(q, None, **demi), cv2.resize(p, None, **demi)))
    r = P[-1][0] / np.maximum(P[-1][1], 1e-4)
    for q, p in P[-2::-1]: r = cv2.resize(r, (p.shape[1], p.shape[0]), interpolation=cv2.INTER_LINEAR); k = np.clip(p * 6, 0, 1); r = q / np.maximum(p, 1e-4) * k + r * (1 - k)
    return r


def ecrire(u, nom, qualite):
    from PIL import Image
    os.makedirs(SORTIE, exist_ok=True); p = os.path.join(SORTIE, nom); Image.fromarray(u).save(p, quality=qualite, method=6); dire(p, os.path.getsize(p), 'octets')


def planche():
    import cv2
    from scipy.ndimage import gaussian_filter
    F = np.zeros((11, HAUT, 1024), np.float32); A = np.zeros((HAUT, 1024), np.float32)
    for c in CASES:
        im = cadrer(case(c), c); x, y, l, h, f = c['x'], c['y'], c['l'], c['h'], c.get('flou', .55); o = im[:, :, 10]
        a = np.clip((gaussian_filter(np.clip(o, 0, 1), f) - .012) / .972, 0, 1); i, j = np.arange(l) + .5, np.arange(h) + .5
        a *= np.clip(np.minimum(np.minimum(i, l - i)[None, :], np.minimum(j, h - j)[:, None]) / 5, 0, 1); A[y:y + h, x:x + l] = a
        for n in range(10):
            v = np.where(o > .02, lisser(im[:, :, n]) / np.maximum(o, 1e-3), 0); v = gaussian_filter(etaler(v, np.where(o > .02, o, 0)), f + .35)
            if not c.get('procede'):                                         # au bord, trop peu de rayons : la lumière du cœur, sauf si le bord brille davantage
                t = np.clip((o - .45) / .45, 0, 1); d = etaler(v, o * t * t * (3 - 2 * t) + 1e-5); q = np.clip((o - .25) / .6, 0, 1); d = d * (1 - q) + v * q; v = np.maximum(v, d * .96) if n < 8 else d
            F[n, y:y + h, x:x + l] = v
    dire('plus vive lumière %.3f, 99,9 %% sous %.3f (échelle %.2f)' % (F[:8].max(), np.percentile(F[:8][:, A > .3], 99.9), ECH))
    G = np.zeros((HAUT * 5, 2048), np.float32); g = lambda v, e: np.sqrt(np.clip(v / e, 0, 1)); petit = lambda v: cv2.resize(g(v, 1.0), (512, HAUT // 2), interpolation=cv2.INTER_AREA)
    for n in range(8): G[(n >> 1) * HAUT:(n >> 1) * HAUT + HAUT, (n & 1) * 1024:(n & 1) * 1024 + 1024] = g(F[n], ECH)
    G[HAUT * 4:, :1024] = A; G[HAUT * 4:HAUT * 9 // 2, 1024:1536] = petit(F[8]); G[HAUT * 9 // 2:, 1024:1536] = petit(F[9]); ecrire((G * 255 + .5).astype(np.uint8), 'nuages.webp', QUALITE)


# ======================================================================================================================= 3. nappes d’altitude
N = 512


def bruit(g, bas, haut, pente, sx=1.0, sy=1.0):
    """bruit sans couture, de « bas » à « haut » périodes par feuille ; sx, sy : étirement"""
    r = np.random.default_rng(g); fx = np.fft.fftfreq(N) * N * sx; fy = np.fft.fftfreq(N) * N * sy; k = np.sqrt(fx[None, :] ** 2 + fy[:, None] ** 2)
    a = np.where((k >= bas) & (k <= haut), np.maximum(k, 1e-6) ** -pente, 0) * np.exp(-(k / haut) ** 4); f = np.fft.ifft2(np.fft.fft2(r.normal(size=(N, N))) * a).real; return f / f.std()


def lisse(a, b, v): t = np.clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


Y, X = np.mgrid[0:N, 0:N].astype(np.float32)


def lu(f, x, y):
    from scipy.ndimage import map_coordinates
    return map_coordinates(f, [y, x], order=1, mode='grid-wrap')


def cirrus():
    """de la glace qui tombe : chaque tête laisse une traînée ; plus bas, le vent faiblit et tourne, la traînée se courbe en crochet"""
    from scipy.ndimage import gaussian_filter
    out = np.zeros((N, N)); vx, vy = bruit(11, 1, 5, 2.2), bruit(12, 1, 5, 2.2); ux, uy = bruit(13, 4, 18, 1.8), bruit(14, 4, 18, 1.8)
    for g, longueur, fins, poids, seuil, flou in ((21, 250, 34, 1.0, 1.25, .9), (22, 150, 70, .70, 1.45, .6), (25, 90, 120, .42, 1.45, .4), (27, 300, 14, .55, .95, 3.0)):
        tetes = np.maximum(0, bruit(g, 6, fins, .45, .9, 1.25) + .95 * bruit(g + 30, 1, 5, 1.4) - seuil) ** 1.3
        x, y, s, w = X.copy(), Y.copy(), np.zeros((N, N)), 0
        for n in range(0, longueur, 2):
            t = n / longueur; p = (1 - t) ** 1.5 * min(1, n / 7 + .2); s += p * lu(tetes, x, y); w += p
            a, b, c, d = lu(vx, x, y), lu(vy, x, y), lu(ux, x, y), lu(uy, x, y); x = x - 2 * (1.0 + .20 * a + .05 * c); y = y - 2 * (.02 + .27 * b + .07 * d + .42 * t * t)
        s = gaussian_filter(s / w, flou, mode='wrap'); out += poids * np.minimum(s / np.percentile(s, 99.0), 1.25)
    out *= 1 + .10 * bruit(31, 20, 120, .8, 1.5, .5).clip(-2, 2)
    out = np.maximum(0, out / np.percentile(out, 99.6) - .035); return np.clip(out, 0, 1) ** .85


def moutons():
    """altocumulus : des flocons ronds et inégaux, rangés par le vent, qui se touchent et se soudent ; leurs bords s’effilochent"""
    from scipy.ndimage import gaussian_filter
    from scipy.spatial import cKDTree
    r = np.random.default_rng(5); n = 1150; p = r.random((n, 2)) * N
    for _ in range(4):                                                       # les points s’écartent un peu les uns des autres
        d, i = cKDTree(p, boxsize=N).query(p, 4); v = np.zeros_like(p)
        for k in range(1, 4): q = p - p[i[:, k]]; q -= N * np.round(q / N); v += q / np.maximum(d[:, k:k + 1], 1) * np.maximum(0, 13 - d[:, k:k + 1]) * .30
        p = (p + v) % N
    rang = .5 + .5 * np.sin(2 * np.pi * (3 * X + 13 * Y) / N + 2.2 * bruit(44, 1, 5, 2)); f = np.zeros((N, N)); g = np.arange(-24, 25)
    for (x, y), a, s, c, w in zip(p, r.random(n), r.random(n), r.random(n), r.normal(size=n)):
        i, j = int(x), int(y); a = (.55 + .65 * a) * (.55 + .65 * rang[j % N, i % N]); s = 4.3 + 4.2 * s ** 1.5; w = .25 + .35 * w; u, v = np.meshgrid(g + i - x, g + j - y)
        u, v = u * np.cos(w) + v * np.sin(w), v * np.cos(w) - u * np.sin(w); f[np.ix_((g + j) % N, (g + i) % N)] += a * np.exp(-(u * u / (s * s * (1.25 + .5 * c)) + v * v / (s * s * (.85 - .2 * c))))
    f = lu(f, X + 1.5 * bruit(41, 18, 60, .8), Y + 1.5 * bruit(42, 18, 60, .8)); f = f * (1 + .16 * bruit(43, 10, 34, .6)) - .075 * bruit(45, 28, 120, 1.2) - .16
    f = 1 - np.exp(-1.15 * gaussian_filter(np.maximum(f, 0), .9, mode='wrap') ** 1.35); return np.clip(f / np.percentile(f, 99.8), 0, 1)      # épaisseur, puis opacité


def plafond():
    """le dessous d’une couche de pluie : ventres sombres, trouées plus claires ; 0,5 : la lumière moyenne"""
    from scipy.ndimage import gaussian_filter
    s, a = np.zeros((N, N)), 1.0; x, y = X + 9 * bruit(51, 2, 9, 2), Y + 9 * bruit(52, 2, 9, 2)
    for k, (b, h) in enumerate(((2, 4), (4, 8), (8, 16), (16, 34), (34, 80))):
        n = lu(bruit(60 + k, b, h, .3), x, y) if k < 3 else bruit(60 + k, b, h, .3); s += a * (1 - 1.25 * np.sqrt(n * n + .16)) if k in (1, 2, 3) else a * n; a *= .56
    s = gaussian_filter(s, .8, mode='wrap'); s = (s - s.mean()) / s.std(); return np.clip(.5 + .19 * s, 0, 1)


def voie():
    """la Voie lactée : le renflement du Sagittaire, la grande fente sombre jusqu’au Cygne"""
    l, b = X / N * 360, (Y / N - .5) * 90; l0 = np.where(l > 180, l - 360, l); g = lambda c, s: np.exp(-(((l0 - c + 180) % 360 - 180) / s) ** 2)
    larg = 6.5 + 4.5 * g(0, 28) + 1.5 * bruit(71, 1, 6, 1.5).clip(-1.5, 1.5); f = .30 + .70 * g(5, 55) + .30 * g(75, 30) + .12 * g(-75, 25)
    m = f * (.62 * np.exp(-(b / larg) ** 2) + .38 * np.exp(-(b / (larg * 2.1)) ** 2)) + .55 * g(0, 11) * np.exp(-((b + 1.5) / 8) ** 2); m *= np.clip(1 + .34 * bruit(72, 4, 60, 1.35), .25, 2.2)
    c = 1.2 + 2.6 * np.sin(np.radians(l0 * 1.9 + 20)) + 1.9 * bruit(73, 2, 14, 1.4); fente = np.exp(-((b - c) / (2.4 + 1.0 * bruit(74, 3, 20, 1.2).clip(-1, 1))) ** 2) * (g(32, 46) + .8 * g(-25, 22))
    m *= 1 - .74 * np.clip(fente, 0, 1); m *= 1 - lisse(33, 44, np.abs(b)); return np.clip(m / np.percentile(m, 99.8), 0, 1) ** .9


def nappes():
    ecrire((np.vstack([np.hstack([cirrus(), moutons()]), np.hstack([plafond(), voie()])]) * 255 + .5).astype(np.uint8), 'hauts.webp', 74)


ETAPES = {'simuler': simuler, 'planche': planche, 'nappes': nappes}
if __name__ == '__main__':
    demandes = sys.argv[1:] or ['aide']
    if demandes == ['tout']: demandes = list(ETAPES)
    if any(e not in ETAPES for e in demandes): sys.exit(__doc__)
    for e in demandes: ETAPES[e]()
