#!/usr/bin/env python3
"""
Crampons : la photo aérienne au pas de 20 cm, préparée pour servir de sol (data/quad/cartes/<carte>-photo-hd.bin ; docs/JEU-QUAD.md, § 3.4).

    python3 outils/quad/photo_hd.py [carte ...] [étape ...]

Étapes, dans l'ordre : assembler, champs, fils, caler, masques, teintes, rubans, composer, raccord, peser, juger, ecrire, controler. Sans étape nommée : toutes. Chacune relit ce que la précédente a gardé
dans ATELIER/finesse/photo/etapes (4 Go par carte). TERRAIN : le dossier de terrain.py (défaut : ATELIER/terrain) ; FILS (2 par défaut) processus se partagent les tuiles de
512 m, lues avec 64 m de marge : jamais une carte entière en mémoire. SORTIE : où écrire (défaut : data/quad/cartes).

Une photo prise d'avion n'est pas un sol : elle porte les ombres d'un matin d'été, la cime des arbres là où le jeu en plante de vrais, des voitures. On garde tout ce qu'elle
sait du terrain, et l'on refait le reste :
  - la couleur est celle de la photo de base (cartes/<carte>-photo.webp) : même mise en couleurs, puis les basses fréquences recalées dessus. Là où des arbres s'effacent, le sol
    est plus clair que la base, qui les montre encore : photo20 est ce sol, photo40 fait la moitié du chemin (sauf au bord des carreaux absents de photo20, où elle prend le relais
    au ras du sol), photo80 a la teinte de la base ; rien ne saute de l'une à l'autre ;
  - ombres portées : le relief laser et la direction du soleil disent où les chercher, l'infrarouge et la clarté disent où elles sont vraiment. La clarté qui reste dans l'ombre
    donne la forme de ce qu'elle cache (piste, herbe, dalle), le sol éclairé des alentours en donne la teinte, et son grain vient de carrés de sol nu qui lui ressemblent ;
  - arbres de plus de trois mètres en bois clairsemé, bosquets, maisons : la teinte la plus courante des clairières voisines, et leur grain. Dans le maquis bas, la
    photo reste, avec ses barres de rocher ; les arbres qui en dépassent y deviennent une litière. Sous la forêt fermée, la photo reste aussi, ombres adoucies ;
  - pistes : chaque piste est déroulée comme un ruban ; ce que l'ombre, un houppier ou une voiture en cache est refait d'après la même piste, un peu plus loin, dans la même ornière ;
  - voitures, bâches, ponts, câbles des lignes à haute tension : effacés.
"""
import io, json, os, pickle, sys, time
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import numpy as np
import cv2
import functools
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from scipy import ndimage
from scipy.spatial import cKDTree

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import terrain as T                                                      # noqa: E402
from images import Paquet, lire as lire_paquet                           # noqa: E402
from matieres import webp                                                # noqa: E402
from table import CARTES                                                 # noqa: E402

FILS = int(os.environ.get('FILS', '2'))
T.TRAVAIL = os.environ.get('TERRAIN') or T.TRAVAIL                       # les résultats intermédiaires de terrain.py : ceux d'où sortent les cartes livrées (les pistes surtout)
TRAVAIL = os.path.join(T.ATELIER, 'finesse', 'photo')
ETAPES_ = os.path.join(TRAVAIL, 'etapes')
TUILES = os.path.join(T.ATELIER, 'finesse', 'ortho20')                    # tuiles de 512 m, 2 560² points : <carte>-<rvb|irc>-<i>-<j>
COTE = 2560
PAS = .2
NN = 12800                                                               # points de la carte entière
TU, MG = 2560, 320                                                       # tuile de travail et sa marge, en points
Q = 4                                                                    # grille des teintes : 0,8 m
NQ = NN // Q
NOIR = 36.0                                                              # clarté de l'ombre la plus noire : le voile de l'atmosphère
CLARTE = np.float32([.30, .59, .11])

# direction du soleil (azimut, hauteur, en degrés) : la meilleure corrélation entre les ombres portées du relief laser et les points sombres de la photo (0,81 ; 0,60 ; 0,67)
SOLEIL = {'barnabe': (106, 45), 'esterel': (162, 64), 'esteron': (120, 54)}
# tuiles où la mosaïque courante de l'IGN mêle deux vols : on y prend l'édition 2023, d'un seul jour sur tout le carré, identique partout ailleurs au point près
EDITION = {'esterel': ('2023', [(0, 0), (0, 1), (0, 3), (1, 3), (2, 3), (0, 4), (1, 4), (2, 4)])}


def dire(*a): print(*a, flush=True)
def f_(c, nom, ext='npy'): return os.path.join(ETAPES_, '%s-%s.%s' % (c, nom, ext))
def lisse(a, b, v):
    t = np.clip((np.asarray(v, np.float32) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)
def flou(a, s): return cv2.GaussianBlur(a, (0, 0), float(s), borderType=cv2.BORDER_REPLICATE)
def flou_large(a, s, q=4):
    """un flou large, calculé sur une image réduite q fois : même résultat à l'œil, cinquante fois moins de travail"""
    return cv2.resize(flou(reduire(a, q), s / q), (a.shape[1], a.shape[0]), interpolation=cv2.INTER_LINEAR)
def rond(r): return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
def etendre(a, r): return cv2.dilate(a, rond(r))
def reduire(a, q): return cv2.resize(a, (a.shape[1] // q, a.shape[0] // q), interpolation=cv2.INTER_AREA)
def pleine(a, k): return cv2.morphologyEx(np.asarray(a).astype(np.uint8), cv2.MORPH_OPEN, np.ones((k, k), np.uint8))      # ce qui a au moins k points de large
def prolonger(coeur, autour, r):
    """le cœur d'une tache, étendu de proche en proche à ce qui le touche et lui ressemble encore (« autour »), sur r points au plus : le pare-brise, le capot, l'ombre d'une voiture blanche"""
    coeur, autour = (np.array(v).astype(np.uint8) for v in (coeur, autour))
    autour |= coeur
    for _ in range(r):
        coeur = cv2.dilate(coeur, np.ones((3, 3), np.uint8)) & autour
    return coeur
def garder(c, nom, a):
    p = f_(c, nom)
    with open(p + '.neuf', 'wb') as f:
        np.save(f, a)
    os.replace(p + '.neuf', p)
def neuf(c, nom, forme, genre=np.uint8): return np.lib.format.open_memmap(f_(c, nom), 'w+', genre, forme)
def ouvrir(c, nom, mode='r'): return np.load(f_(c, nom), mmap_mode=mode)


def decoupe(a, i0, j0, n, q=1):
    """le carré de n points (à l'échelle 1/q) dont le coin est (i0, j0) ; au-delà du bord, le dernier point est répété"""
    i0, j0, n, N = i0 // q, j0 // q, n // q, a.shape[0]
    if i0 >= 0 and j0 >= 0 and i0 + n <= N and j0 + n <= N:
        return np.array(a[j0:j0 + n, i0:i0 + n])
    I, J = np.clip(np.arange(i0, i0 + n), 0, N - 1), np.clip(np.arange(j0, j0 + n), 0, N - 1)
    return np.array(a[J[0]:J[-1] + 1, I[0]:I[-1] + 1])[np.ix_(J - J[0], I - I[0])]


def monter(a, i0, j0, n, pas, origine):
    """une grille plus large (pas en mètres, premier centre à « origine » mètres du coin) amenée au pas de 20 cm sur le carré demandé"""
    u0, v0 = ((i0 + .5) * PAS - origine) / pas, ((j0 + .5) * PAS - origine) / pas
    x, y, m = int(np.floor(u0)) - 2, int(np.floor(v0)) - 2, int(n * PAS / pas) + 6
    I, J = np.clip(np.arange(x, x + m), 0, a.shape[1] - 1), np.clip(np.arange(y, y + m), 0, a.shape[0] - 1)
    s = np.array(a[J[0]:J[-1] + 1, I[0]:I[-1] + 1])[np.ix_(J - J[0], I - I[0])].astype(np.float32)
    M = np.float32([[PAS / pas, 0, u0 - x], [0, PAS / pas, v0 - y]])
    return cv2.warpAffine(s, M, (n, n), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)


def atelier(f, t):
    """le même travail sur une liste de tâches, à FILS processus d'un seul fil"""
    with ProcessPoolExecutor(FILS, mp_context=get_context('spawn'), initializer=cv2.setNumThreads, initargs=(1,)) as p:      # un processus tué faute de mémoire : une erreur, pas une attente sans fin
        return list(p.map(f, *zip(*t)))


def par_tuiles(f, c, *plus):
    t = [(c, i, j) + plus for j in range(NN // TU) for i in range(NN // TU)]
    if FILS < 2:
        return [f(*k) for k in t]
    return atelier(f, t)


# ================================================================== la photo, d'un seul tenant et d'un seul jour
def assembler(c):
    from PIL import Image
    import requests
    s = requests.Session()
    s.headers['User-Agent'] = 'map-fetch/1.0'
    annee, autres = EDITION.get(c, ('', []))
    if os.path.exists(f_(c, 'calage2')):
        os.remove(f_(c, 'calage2'))
    for sorte, couche, ext, fmt in (('rvb', 'ORTHOIMAGERY.ORTHOPHOTOS', 'png', 'image/png'), ('irc', 'ORTHOIMAGERY.ORTHOPHOTOS.IRC', 'jpg', 'image/jpeg')):
        a = neuf(c, sorte + '20', (NN, NN, 3))
        for j in range(5):
            for i in range(5):
                autre = (i, j) in autres
                d = os.path.join(TRAVAIL, 'ortho20-' + annee) if autre else TUILES
                p = os.path.join(d, '%s-%s-%d-%d.%s' % (c, sorte, i, j, ext))
                if not os.path.exists(p):
                    os.makedirs(d, exist_ok=True)
                    e, n = 1038672 + CARTES[c]['x0'] + 512 * i, 6293480 - CARTES[c]['z0'] - 512 * j
                    nom = couche if not autre else couche.replace('ORTHOPHOTOS', 'ORTHOPHOTOS' + annee) if sorte == 'rvb' else couche + '.' + annee
                    r = T.demande(s, T.WMS, dict(SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap', LAYERS=nom, STYLES='', CRS='EPSG:2154', BBOX='%d,%d,%d,%d' % (e, n - 512, e + 512, n),
                                                 WIDTH=TU, HEIGHT=TU, FORMAT=fmt))
                    with open(p + '.part', 'wb') as f:
                        f.write(r.content)
                    os.replace(p + '.part', p)
                a[j * TU:(j + 1) * TU, i * TU:(i + 1) * TU] = np.asarray(Image.open(p).convert('RGB'))
        a.flush()
    dire(c, 'assembler : photo et infrarouge,', NN, 'points de côté', '; édition %s sur %d tuiles' % (annee, len(autres)) if autres else '')


# ================================================================== les lignes à haute tension
"""
Vus d'avion, les câbles d'une ligne à haute tension barrent le plateau de Saint-Barnabé de fils clairs, d'un point de large. Entre deux pylônes, chacun est une parabole
très plate : on les cherche tous d'un bout à l'autre de la portée, là où la crête fine se répète sur des centaines de mètres, et l'on retire de la photo ce qu'ils lui ajoutent.
"""
LIGNES = {'barnabe': [[(-715, 1647), (30, 1953), (447, 2125), (904, 2313), (1369, 2506), (1865, 2707)],
                      [(2868, 345), (2310, 318), (1487, 273), (1257, 440), (1051, 582), (552, 940), (204, 940), (-335, 952)]]}      # IGN, BD TOPO : pylônes


def conducteurs(a, p, q, rigueur=1.0, demi=30.0, bloc=20, maxi=26):
    """les fils visibles entre les pylônes p et q (mètres depuis le coin de l'image a) : tracés au pas de 4 m (en points), et leur direction"""
    L = np.hypot(*(q - p)); u = (q - p) / L; v = np.array([-u[1], u[0]])
    s, d = np.arange(0, L, PAS), np.arange(-demi, demi + 1e-6, PAS)
    X, Y = ((p[k] + s[:, None] * u[k] + d[None] * v[k]) / PAS - .5 for k in (0, 1))
    ok = (X > 1) & (Y > 1) & (X < a.shape[1] - 2) & (Y < a.shape[0] - 2)
    n, m = len(s) // bloc, len(d)
    moy = lambda t: t[:n * bloc].reshape(n, bloc, m).mean(1)             # noqa: E731
    k = np.nonzero(moy(ok.astype(np.float32)).mean(1) > .5)[0]
    if len(k) < 6:
        return []
    l = lire_points(a, X, Y).astype(np.float32) @ CLARTE
    en_travers_ = lambda t, e: cv2.GaussianBlur(t, (0, 0), sigmaX=e, sigmaY=.01)                       # noqa: E731
    r = np.where(ok, np.clip(en_travers_(l, .8) - en_travers_(l, 2.6), -6, 10), 0)
    R = en_travers_(moy(r), .8)
    brut = R.copy()
    t = (np.arange(n) + .5) / n
    bruit = R[k].std(0).mean() / np.sqrt(len(k)) * 1.25
    trace = lambda a0, e, c, t: a0 + e * (t - .5) + 4 * c * t * (1 - t)  # noqa: E731
    sortie = []
    for _ in range(maxi):
        best = (-1, None)
        for c in range(-36, 37, 3):
            for e in range(-24, 25, 2):
                a0 = np.arange(8, m - 8, 2)
                z = trace(a0[None], e, c, t[k, None])
                w = (R[k[:, None], np.clip(np.rint(z).astype(int), 0, m - 1)] * ((z > 1) & (z < m - 2))).mean(0)
                if w.max() > best[0]:
                    best = (w.max(), (a0[w.argmax()], e, c))
        a0, e, c = best[1]
        for f in (1, .5):
            C = [(a0 + x * f, e + y * f * 2, c + w * f * 2) for x in range(-2, 3) for y in range(-2, 3) for w in range(-2, 3)]
            V = [R[k, np.clip(np.rint(trace(*o, t[k])).astype(int), 0, m - 1)].mean() for o in C]
            a0, e, c = C[int(np.argmax(V))]
        if max(V) < max(.7, 4.5 * bruit) * rigueur:
            break
        z = suivre(brut, trace(a0, e, c, t))
        k_ = np.rint(z).astype(int)
        for i in range(n):
            R[i, max(0, k_[i] - 2):k_[i] + 3] = 0
        sortie.append((((p + s[bloc // 2::bloc][:n, None] * u + ((z - (m - 1) / 2) * PAS)[:, None] * v) / PAS - .5), u))
    return sortie


def suivre(R, z, large=2):
    """le relief redresse la photo, et tord un peu les fils : le chemin de crête le plus fort à moins de 40 cm du tracé"""
    n, m = R.shape
    o = np.arange(-large, large + 1)
    V = R[np.arange(n)[:, None], np.clip(np.rint(z)[:, None].astype(int) + o, 0, m - 1)]
    S, D = V[0].copy(), np.zeros((n, len(o)), np.int8)
    for i in range(1, n):
        W = np.stack([np.r_[-9e9, S[:-1]] - .8, S, np.r_[S[1:], -9e9] - .8])
        D[i] = W.argmax(0) - 1
        S = W.max(0) + V[i]
    k = np.zeros(n, int); k[-1] = S.argmax()
    for i in range(n - 1, 0, -1):
        k[i - 1] = k[i] + D[i, k[i]]
    return ndimage.gaussian_filter1d(np.rint(z) + o[k], 1.0)


def oter_fil(a, w, u, autres, piste, profil=None, large=3.0):
    """Un câble de trois centimètres ne cache rien : il ajoute un peu de clarté à deux ou trois points de large, plus sur la forêt que sur la pierre. Le brin entier en donne le
    profil ; on le retire, et le sol qui était dessous revient tel quel. Rien n'est inventé ni flouté. Avec son profil déjà connu : une retouche, en plus ou en moins"""
    n, v = (len(w) - 1) * 20, np.array([-u[1], u[0]])
    t = np.arange(2 * n + 1) / 40
    x, y = (np.interp(t, np.arange(len(w)), w[:, k]) for k in (0, 1))
    e = np.arange(-7, 7.01, .5)
    L = np.unique(np.floor(np.stack([x[:, None] + e * v[0], y[:, None] + e * v[1]], -1) + .5).astype(int).reshape(-1, 2), axis=0)
    L = L[((L >= 0) & (L < a.shape[1::-1])).all(1)]
    s_ = (L - w[0]) @ u
    d = ((L - np.stack([np.interp(s_, t * 20, x), np.interp(s_, t * 20, y)], 1)) @ v)
    ok = (s_ >= 0) & (s_ < n) & (np.abs(d) <= 7) & (piste(L) > .6)      # le bord d'une piste claire ressemble trop à un fil : on ne touche pas à la chaussée
    L, s_, d = L[ok], s_[ok], d[ok]
    if len(L) < 4000:
        return None
    P, b, nb = a[L[:, 1], L[:, 0]], (s_ / 20).astype(int), n // 20
    somme = lambda m, V: np.stack([np.bincount(b[m], V[m, k], nb) for k in range(V.shape[1])], 1)      # noqa: E731
    m = np.abs(d) > 3.2
    g = np.where(autres[L[:, 1], L[:, 0]] > 0, .02, 1).astype(np.float32)[:, None]            # sur un autre fil : presque rien, mais jamais rien du tout
    f = lambda V, g: ndimage.gaussian_filter1d(V, g, axis=0)             # noqa: E731
    X = f(somme(m, P * g), 1.0) / np.maximum(f(somme(m, g), 1.0), 1e-3)     # les bords, tous les quatre mètres
    D = np.clip(P - X[b], -30, 30)
    K, premier = np.arange(-3, 3.01, .25), profil is None
    if premier:
        profil = np.stack([D[np.abs(d - q) <= .25].mean(0) for q in K])
        profil = np.maximum(profil, 0) * (1 - lisse(1.6, 2.8, np.abs(K)))[:, None]
        if (profil @ CLARTE).max() < 2.5:                                # un fil rêvé
            return None
    lu = lambda T_: np.stack([np.interp(d, K, T_[:, k], 0, 0) for k in range(3)], 1).astype(np.float32)      # noqa: E731
    ote, cote = lu(profil), lu(np.gradient(profil, .25, axis=0))         # le profil, et ce qu'il devient si le tracé est à côté du fil d'une fraction de point
    # dosé de proche en proche : sur la forêt sombre, un fil ajoute bien plus que sur la pierre claire
    m = np.abs(d) < (1.6 if premier else 2.2)
    vu, c0, c1 = ((v @ CLARTE)[:, None] for v in (D, ote, cote))
    S = lambda v: f(somme(m, v), large)                                  # noqa: E731
    s00, s01, s11, t0, t1 = S(c0 * c0) + 1e-3, S(c0 * c1), S(c1 * c1), S(vu * c0), S(vu * c1)
    if premier:
        a[L[:, 1], L[:, 0]] = P - ote * np.clip(t0 / s00, 0, 4)[b]
        return profil
    s11 = s11 + .1 * s00
    k = s00 * s11 - s01 * s01
    a[L[:, 1], L[:, 0]] = P - ote * np.clip((t0 * s11 - t1 * s01) / k, -1, 1)[b] - cote * np.clip((t1 * s00 - t0 * s01) / k, -1, 1)[b]
    return profil


def fils_portee(c, p, q):
    a, d = ouvrir(c, 'rvb20', 'r+'), ouvrir(c, 'piste50')
    p, q = np.array(p, float), np.array(q, float)
    (x0, y0), (x1, y1) = np.clip([np.minimum(p, q) / PAS - 180, np.maximum(p, q) / PAS + 180], 0, NN).astype(int)
    if min(x1 - x0, y1 - y0) < 100:
        return []
    R = np.array(a[y0:y1, x0:x1]).astype(np.float32)
    avant, coin, tous = R.copy(), np.array([x0, y0]), []
    piste = lambda L: d[np.clip(((L[:, 1] + y0) * .4 + .5).astype(int), 0, d.shape[0] - 1), np.clip(((L[:, 0] + x0) * .4 + .5).astype(int), 0, d.shape[1] - 1)]     # noqa: E731
    def oter(w, u, *plus):
        m = np.zeros(R.shape[:2], np.uint8)
        for o in tous:
            if o[0] is not w:
                cv2.polylines(m, [np.round(o[0]).astype(np.int32)], False, 1, 4)
        return oter_fil(R, w, u, m, piste, *plus)
    premiers = []
    for rigueur in (1, 1, .7, .55):                                       # les passages suivants trouvent ceux que leurs voisins cachaient
        F = conducteurs(R, p - coin * PAS, q - coin * PAS, rigueur)
        if not F:
            break
        tous += F
        for w, u in F:
            f = oter(w, u)
            if f is not None and all(np.abs(w - o[0]).max(-1).mean() > 1 for o in premiers):
                premiers.append((w, u, f))
    tous = premiers
    for large in (3, 2, 1.2, 1.2):                                       # deux fils à trois points l'un de l'autre se gênent : chacun reprend sa part, à tour de rôle
        for w, u, f in premiers:
            oter(w, u, f, large)
    R = np.clip(R, avant - 60, avant + 1)                                 # un fil n'a pu qu'éclaircir
    m = np.abs(R - avant).max(-1) > .4
    a[y0:y1, x0:x1][m] = np.clip(R[m] + .5, 0, 255).astype(np.uint8)
    a.flush()
    return [float((o[2] @ CLARTE).max()) for o in premiers]


def fils(c):
    """efface les câbles, dans la photo même"""
    r = atelier(fils_portee, [(c, p, q) for ligne in LIGNES.get(c, []) for p, q in zip(ligne[:-1], ligne[1:])]) if c in LIGNES else []
    force = sum(r, [])
    dire(c, 'fils : %d brins retirés, qui ajoutaient %.0f niveaux de clarté en médiane' % (len(force), np.median(force) if force else 0))


# ================================================================== ce que le relief laser sait : hauteurs, ombres portées, bâtiments, pistes
def portee(S, azimut, hauteur, pas, loin):
    """hauteur de l'ombre en chaque point : le plus haut, sur le rayon qui mène au soleil, de la surface moins ce que le rayon a gagné"""
    a, t = np.radians(azimut), np.tan(np.radians(hauteur))
    dx, dz, H, s = np.sin(a), -np.cos(a), S.copy(), pas
    while s < loin:
        M = np.float32([[1, 0, dx * s / pas], [0, 1, dz * s / pas]])
        H = np.maximum(H, cv2.warpAffine(H, M, (H.shape[1], H.shape[0]), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE) - s * t)
        s *= 2
    return H


def champs(c):
    """grilles à 50 cm, marge de 128 m comprise (premier centre à −127,75 m) ; distances aux pistes, à la limite et tabliers des ponts aux nœuds"""
    Z = np.asarray(T.lire(c, 'MNT', 'r'), np.float32)
    H = np.clip(np.nan_to_num(np.asarray(T.lire(c, 'MNH', 'r'), np.float32)), 0, 60)
    n, H0 = Z.shape[0], H
    o = portee(Z + H, *SOLEIL[c], .5, 160) - Z
    garder(c, 'ombre50', o.astype(np.float16))
    bat = T.masque(c, ('batiment',), pas=.5, n=n, marge=128.0).astype(np.uint8)
    if os.path.exists(T.f_travail('%s-rochers.npy' % c)):                  # les hauts rochers sont dans le modèle des hauteurs avec les arbres : la photo garde les premiers
        H = np.where(np.asarray(T.lire(c, 'rochers', 'r'), np.float32) > .4 * H, 0, H)
    garder(c, 'haut50', H.astype(np.float16))
    garder(c, 'piste50', T.bande_pistes(c, forme=2 * COTE + 1, pas=.5)[0].astype(np.float16))
    petit = cv2.blur(cv2.resize((H > 1).astype(np.float32), (n // 4, n // 4), interpolation=cv2.INTER_AREA), (9, 9))
    garder(c, 'fourre2', petit.astype(np.float16))
    q = np.array(json.load(open(T.f_travail('%s-lieux.json' % c), encoding='utf8'))['limite']) - [CARTES[c]['x0'], CARTES[c]['z0']]
    m = T.dessiner((COTE // 2 + 1,) * 2, [q], 2.0, plein=True) == 0
    garder(c, 'dehors2', (ndimage.distance_transform_edt(m) * 2).astype(np.float16))
    l, k = ndimage.label(etendre(etendre(bat, 3) & (H0 > 1.6).astype(np.uint8), 1))      # les toits : le jeu a ses maisons ; loin hors de la limite, ils restent, tout entiers
    loin = ndimage.mean(cv2.warpAffine(ouvrir(c, 'dehors2').astype(np.float32), np.float32([[.25, 0, -63.875], [0, .25, -63.875]]), (n, n), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                                       borderMode=cv2.BORDER_REPLICATE), l, np.arange(k + 1))
    garder(c, 'bati50', ((loin < 45) & (np.arange(k + 1) > 0))[l].astype(np.uint8))
    lit = np.kron(T.lire(c, 'nature') == T.GALETS, np.ones((2, 2), bool))[:COTE + 1, :COTE + 1] | T.lire(c, 'mouille')
    garder(c, 'tablier1', ndimage.binary_dilation(T.lire(c, 'pont') & lit, iterations=3).astype(np.uint8))      # le même masque que terrain.py : la base n'a plus de pont ici
    dire(c, 'champs : %.0f %% du sol à l\'ombre, %.0f %% sous des arbres de plus de trois mètres' % (100 * (o[::4, ::4] > .5).mean(), 100 * (H[::4, ::4] > 3).mean()))


# ================================================================== la photo, posée sur le relief laser
"""
L'IGN redresse ses photos sur un relief plus ancien et plus lisse que le laser. Presque partout elles tombent juste, à trente centimètres près ; mais sur quelques versants de Saint-Barnabé
la photo glisse d'un mètre à un mètre et demi, et le rocher blanc se peint dans l'herbe, à côté de la bosse que montent les roues. Or, sur un sol nu, le laser dit ce que la photo doit montrer :
clair le versant tourné vers le soleil, claire la pierre qui dépasse. Par carrés de quarante mètres, on cherche le décalage qui accorde le mieux les deux, on fait la moyenne entre voisins, et
l'on déplace la photo d'autant, là où il y a plus de trente centimètres à rattraper.
"""
CASE = 10.0                                                              # pas de la grille des décalages, en mètres
DEPLACEE = ('barnabe',)                                                  # ailleurs, trop peu de sol nu pour le mesurer ainsi ; les arbustes bas y disent quinze centimètres d'écart, en médiane


def decalage(c):
    """de combien la photo est à côté du relief, en mètres (vers l'est, vers le sud), tous les dix mètres"""
    n, pas, B, m = NN // 2, 2 * PAS, 100, 8                               # à 40 cm : carrés de 100 points, décalages d'au plus huit points
    a40 = lambda a: monter40(a, n, pas)                                  # noqa: E731
    Z = np.nan_to_num(np.asarray(T.lire(c, 'MNT', 'r'), np.float32)); H = np.clip(np.nan_to_num(np.asarray(T.lire(c, 'MNH', 'r'), np.float32)), 0, 60)
    az, ha = np.radians(SOLEIL[c])
    Z = np.where(H < 1.2, Z + H, Z)                                       # le modèle de terrain rabote les pierres basses : elles sont restées dans celui des hauteurs
    gx, gz = (cv2.Sobel(Z, cv2.CV_32F, *k, ksize=3, scale=1 / 4) for k in ((1, 0), (0, 1)))
    soleil = a40(np.clip((-gx * np.sin(az) * np.cos(ha) + np.sin(ha) + gz * np.cos(az) * np.cos(ha)) / np.sqrt(1 + gx * gx + gz * gz), 0, 1))
    bosse = a40(np.clip(Z - flou(Z, 4), -1, 1))
    nu = (a40(cv2.dilate(((H > 1.2) | (np.asarray(ouvrir(c, 'ombre50')) > .35)).astype(np.float32), np.ones((5, 5), np.uint8))) < .02).astype(np.float32)
    del Z, H, gx, gz
    photo, vue = ouvrir(c, 'rvb20'), np.concatenate([reduire(np.asarray(ouvrir(c, 'rvb20')[j:j + 800]).astype(np.float32), 2) @ CLARTE for j in range(0, NN, 800)])
    vue = np.log(np.maximum(vue - NOIR + 6, 4))
    poids = np.maximum(flou(nu, 12), .02)
    vue, soleil, bosse = ((v - flou(v * nu, 12) / poids) * nu for v in (vue, soleil, bosse))
    fen, somme = np.outer(np.hanning(B), np.hanning(B)).astype(np.float32), cv2.integral(nu)
    N = int(COTE / CASE)
    S, W = np.zeros((N, N, 2 * m + 1, 2 * m + 1), np.float32), np.zeros((N, N), np.float32)
    for v in range(N):
        for u in range(N):
            x, y = (min(max(int((k + .5) * CASE / pas) - B // 2, 0), n - B) for k in (u, v))
            part = (somme[y + B, x + B] - somme[y, x + B] - somme[y + B, x] + somme[y, x]) / B / B
            if part < .6:
                continue
            f, g, h = (t[y:y + B, x:x + B] * fen for t in (vue, soleil, bosse))
            F = np.fft.rfft2(f)
            r, s = (np.roll(np.fft.irfft2(F * np.conj(np.fft.rfft2(t)), (B, B)), (m, m), (0, 1))[:2 * m + 1, :2 * m + 1] for t in (g, h))
            gg, gh, hh = (g * g).sum(), (g * h).sum(), (h * h).sum()      # à chaque décalage, la meilleure somme des deux indices : l'un tire la bosse vers le soleil, l'autre l'en éloigne
            d = gg * hh - gh * gh + 1e-9
            k, l = (r * hh - s * gh) / d, (s * gg - r * gh) / d
            S[v, u] = np.where(k > 0, np.maximum(k * r + l * s, 0), 0) / max((f * f).sum(), 1e-9) * part ** 2      # la part de la photo que le laser explique
            W[v, u] = part ** 2
    bord = dict(borderType=cv2.BORDER_CONSTANT)
    lis = lambda a, s: np.stack([cv2.GaussianBlur(k, (0, 0), s, **bord) for k in np.moveaxis(a.reshape(N, N, -1), 2, 0)], 2).reshape(a.shape)      # noqa: E731
    S, W = lis(S, 3.5) / np.maximum(lis(W, 3.5), 1e-3)[..., None, None], lis(W, 3.5)
    y, x = np.clip(np.unravel_index(S.reshape(N, N, -1).argmax(-1), (2 * m + 1,) * 2), 1, 2 * m - 1)
    j, i = np.ogrid[:N, :N]
    e = lambda a, b: S[j, i, y + a, x + b]                                # noqa: E731
    fin = lambda p, q: np.clip((q - p) / np.maximum(2 * (2 * e(0, 0) - p - q), 1e-9), -1, 1)              # le sommet, entre deux points
    D = np.dstack([x - m + fin(e(0, -1), e(0, 1)), y - m + fin(e(-1, 0), e(1, 0))]).astype(np.float32) * pas
    # on n'y croit que si le sol nu ne manque pas, s'il explique quelque chose, et nettement mieux que l'absence de décalage : autour d'un arbre seul dans un pré, il se trompe
    sur = (lisse(.15, .35, W) * lisse(.03, .06, e(0, 0)) * lisse(1.15, 1.45, e(0, 0) / np.maximum(S[:, :, m, m], 1e-4))).astype(np.float32)
    D = np.dstack([cv2.medianBlur(D[..., k], 5) for k in (0, 1)])
    L = lis(D * sur[..., None], 2.5) / (lis(sur, 2.5) + .12)[..., None]
    return L * lisse(.25, .55, np.hypot(*np.moveaxis(L, 2, 0)))[..., None]


def monter40(a, n, pas):
    """une grille de terrain.py à 50 cm, marge comprise, amenée au pas de 40 cm"""
    o = (.5 * pas + 127.75) / .5
    return cv2.warpAffine(np.asarray(a, np.float32), np.float32([[pas / .5, 0, o], [0, pas / .5, o]]), (n, n), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)


@functools.lru_cache(4)
def calage(c): return np.array(ouvrir(c, 'calage2')) if os.path.exists(f_(c, 'calage2')) else np.zeros((COTE // 2,) * 2 + (2,), np.float32)


def place(c, q):
    """un objet relevé sur la photo de l'IGN (x, z, puis ce que l'on veut), là où la photo calée le montre"""
    i, j = (int(min(max(k / 2, 0), COTE // 2 - 1)) for k in q[:2])
    dx, dz = calage(c)[j, i]
    return (q[0] - float(dx), q[1] - float(dz)) + tuple(q[2:])


def deplacer(c, nom, D):
    """une photo de 20 cm déplacée sur place, d'après un champ au pas de deux mètres"""
    n = len(D)
    m = int(np.ceil(np.hypot(*np.moveaxis(D, 2, 0)).max() / PAS)) + 6
    a, haut = ouvrir(c, nom, 'r+'), None
    for y in range(0, NN, 640):
        r = np.clip((np.arange(y, y + 640) + .5) * PAS / 2 - .5, 0, n - 1.001)
        k, t = r.astype(int), (r - r.astype(int)).astype(np.float32)[:, None, None]
        d = cv2.resize(D[k] * (1 - t) + D[k + 1] * t, (NN, 640), interpolation=cv2.INTER_LINEAR) / PAS
        b = np.array(a[y:min(y + 640 + m, NN)])
        avant = haut if haut is not None else np.repeat(b[:1], m, 0)
        haut = b[640 - m:640].copy()                                  # les rangées que la bande suivante lira, avant de les remplacer
        s = np.concatenate([avant, b, np.repeat(b[-1:], max(0, 640 + m - len(b)), 0)])
        for x in range(0, NN, 3200):                                  # remap n'accepte pas plus de 32 767 colonnes, et n'en demande pas tant
            e = d[:, x:x + 3200]
            z = np.abs(e).max(-1) > .02
            if z.any():
                i0, i1 = max(0, x - m), min(NN, x + 3200 + m)
                gx = np.arange(x, x + 3200, dtype=np.float32)[None] - i0 + e[..., 0]; gy = np.arange(640, dtype=np.float32)[:, None] + m + e[..., 1]
                a[y:y + 640, x:x + 3200][z] = cv2.remap(s[:, i0:i1], gx, gy, cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)[z]
    a.flush()


def caler(c):
    """la photo et l'infrarouge, déplacés sur place ; une seule fois : « assembler » efface la trace. Les pistes, elles, ont été tracées sur la photo, et le relief aplani sous elles : la photo
    y reste où elle est, et le décalage ne revient qu'à dix mètres de là"""
    if c not in DEPLACEE or os.path.exists(f_(c, 'calage2')):
        return dire(c, 'caler :', 'déjà fait' if c in DEPLACEE else 'la photo tombe juste')
    n = COTE // 2                                                         # le champ appliqué : un point tous les deux mètres ; celui qu'on a mesuré, pistes comprises, reste dans calage10
    D = decalage(c)                                                       # (terrain.py le lit, pour juger un rocher sur la photo de ce rocher)
    garder(c, 'calage10', D)
    D = cv2.resize(D, (n, n), interpolation=cv2.INTER_LINEAR) * lisse(2, 10, np.asarray(ouvrir(c, 'piste50')[2::4, 2::4]).astype(np.float32)[:n, :n])[..., None]
    l = np.hypot(*np.moveaxis(D, 2, 0))
    for nom in ('rvb20', 'irc20') if l.max() > 0 else ():
        deplacer(c, nom, D)
    garder(c, 'calage2', D.astype(np.float32))
    calage.cache_clear()
    dire(c, 'caler : photo déplacée sur %.0f %% de la carte, de %.1f m au plus' % (100 * (l > .25).mean(), l.max()))


# ================================================================== où est l'ombre, où est l'arbre
# ce qui n'est pas du sol et que le laser ne dit pas (voitures, bâches, reflets), relevé à l'œil : x, z, longueur, largeur, cap (mètres depuis le coin, degrés)
OBJETS = {
    'barnabe': [
        (28.5, 1952, 11, 10, 0), (449, 2124, 15, 12, 0), (902.6, 2312, 11, 10, 0), (1371.6, 2505, 11, 10, 0), (204, 938, 32, 8, 0),                          # pylônes
        (553, 935.8, 42, 13, 163), (1047.3, 590.9, 34, 14, 150), (1252.4, 443.5, 35, 16, 147), (1481.6, 275.8, 43, 14, 167), (2326.3, 321.5, 35, 10, 0),
        (1788.3, 1296, 6, 4.5, 160), (1809.9, 1354.8, 7, 3.6, 158), (1740.8, 1334.1, 5.5, 3, 85), (1731, 1330.5, 24, 4.5, 30), (1746, 1341, 11, 6, 80),       # le hameau
        (1757, 1340.5, 9, 4, 90), (1773.5, 1336.3, 24, 14.5, 90), (1759.5, 1335.7, 9, 10, 90), (1762, 1357.7, 9, 6, 90), (1810, 1339.5, 9, 7, 0),
        (1720, 1349, 11, 8, 0), (1822.5, 1341, 16, 19, 0), (1858.4, 1234.8, 6, 4, 10), (1916, 1230.2, 15, 5, 99), (1842.5, 1257.2, 10, 3.6, 90), (1886.5, 1269, 6, 9, 0),
        (1894.5, 1266.6, 6, 3, 90), (1867.5, 1282.3, 11, 10, 0), (1887, 1289.6, 18, 5, 95), (1889, 1296, 11, 8, 110), (1906, 1299.5, 12, 9, 115), (1913.8, 1302.6, 6, 4, 20),
        (1978.5, 1326.2, 4, 4, 0), (1941.5, 1201.5, 45, 21, 94), (1966.5, 1207.5, 9, 9, 0), (1886, 1217.4, 14, 3.6, 105), (1896, 1224.8, 13, 2.4, 92),
        (2166.4, 1435.7, 7.5, 4.6, 163), (2170.5, 1441.9, 7, 4.4, 0), (2175.9, 1446, 7.6, 4.4, 150), (2159.4, 1433.2, 4.6, 3, 155), (2170, 1463.6, 6, 6, 90),   # caravanes
        (2115.7, 1732.7, 5, 4.6, 0), (2127.4, 1723.2, 4, 3, 90),                                                                                            # le parking
        (476, 620.2, 6.6, 3.6, 165), (480.5, 622.1, 6, 3.4, 165), (491.4, 621.3, 5.6, 3.4, 125), (504.5, 625.6, 6, 3.6, 55), (478.5, 634.5, 6, 2, 165),          # l'Adrech d'Eynesi
        (471.2, 608.4, 6.6, 5, 0), (537.6, 923.2, 7.6, 1.4, 132), (1385.8, 1479.8, 7.6, 4.2, 115), (1390.7, 1471.1, 4.6, 3.6, 15), (523, 611.8, 28, 12, 62), (542.3, 614.3, 6, 3.6, 30), (545, 619.8, 5, 4, 60), (567.2, 586.2, 6, 6, 20),
        (597.5, 613.6, 6, 4.5, 30), (615, 624.2, 3, 3, 0), (1399.5, 1341.2, 5, 5, 0), (1394.5, 1213.2, 2.4, 2.4, 0), (2271.6, 1439.4, 5, 5, 0),                         # voiture, balles de foin
        (1061.2, 967.4, 20, 8.5, 127), (1380.2, 1726.5, 4.4, 3.6, 40), (1389.4, 1727.8, 4, 4, 0), (1398.9, 1730.8, 5, 5, 0), (1396.3, 1735.5, 4.4, 4.4, 0),      # bâches, remises
        (1049.1, 1072.6, 8, 4.6, 95), (1042.9, 1096.5, 6, 3.4, 8), (1040.4, 1099.4, 5, 5, 0), (1047.5, 1090, 15, 8, 60), (1066, 1103.4, 5, 4, 90),
        (1811.5, 1351.3, 4, 3.4, 120), (1812, 1361.9, 5, .6, 105), (1792.4, 1293.8, 4.4, .6, 105), (1402.4, 1702.6, 4, 3, 30), (2122.2, 1723.4, 4, 1.6, 115)],             # restes, ombres de poteaux
    'esterel': [
        (1013.2, 438, 6, 3.4, 75), (931.3, 478.3, 18, 5, 57), (913, 494.2, 6, 4, 160), (917.8, 481.7, 7, 2, 135), (1600, 2129.7, 9, 3.6, 0), (1600.1, 2154.7, 4.6, 4.4, 0),   # voitures, engins
        (1543.4, 1976.7, 5.4, 4, 40), (1545.1, 1986.8, 4.4, 3.4, 0), (1531.8, 1056, 4.4, 3.4, 60), (1533.3, 1073.5, 7, 2, 150), (2336.6, 1623.5, 3, 3, 0), (1778.4, 1423.4, 4.4, 4, 40),
        (2026.6, 2479, 8.5, 4.6, 105), (2008.2, 2493.8, 3.6, 3.6, 0),
        (1380, 1262.5, 27, 9, 172), (394.8, 402.7, 10.5, 8, 175), (394, 411.7, 7, 6, 0), (344.3, 552.3, 22, 8.6, 170), (597.5, 21.5, 40, 10, 102), (598, 36.3, 4, 4, 0),       # cabanes, bennes, piscine
        (880.5, 540, 9.5, 4.4, 12), (874.5, 553, 14, 6, 15), (871.5, 569, 9.5, 5, 35), (870, 575, 6, 4, 60), (866, 582, 9.5, 5, 15), (887.5, 521, 11, 4.4, 12),                 # le chantier naval
        (898.3, 530.5, 8, 4.4, 15), (901, 521.5, 8, 4, 12), (886, 558, 7, 3.4, 10), (893, 521, 6, 3, 10), (839, 545, 33, 10, 14),
        (711.2, 480.8, 5.8, 3, 20), (709.6, 486, 5, 3, 12), (713, 476.4, 3.4, 1, 75), (718.6, 475.4, 4, 1, 75)],                                                                  # deux voitures, une barrière
    'esteron': [
        (114.2, 1697.5, 10.5, 7, 172), (2230.5, 1725.5, 8, 4, 140), (2243.8, 1746.8, 8, 4, 145), (2215.8, 1746.7, 11, 5, 110), (2202.5, 1745, 6, 4, 90),                    # au bord des pistes
        (2111.4, 1610.2, 6, 3.6, 85), (2282.5, 1820, 7, 4, 150), (2299.2, 1861.7, 7, 5.6, 160), (2304.7, 1868.7, 11, 6, 160), (2306.7, 1879.2, 10, 6, 155),
        (1754.4, 1033.4, 10, 6, 170), (1766.9, 1030.8, 8, 7, 0), (1961.6, 1547.7, 14.5, 7.4, 142), (1973.6, 1570.9, 6, 4.4, 90), (1826, 814, 4, 4, 0),
        (1442, 289, 12, 4, 125), (1449.5, 289.5, 5.5, 3.6, 115), (1432.3, 434.8, 17, 4, 133), (1364, 452, 7, 4, 25), (1374, 442.5, 6.4, 3.6, 50),                              # le pont des Iscles
        (1376.5, 436.5, 7, 4, 45), (1380.3, 430, 6, 6, 45), (1373, 430.5, 4, 3, 45), (1388.3, 444.5, 5.5, 3.4, 55), (1399, 437, 3.4, 3, 45), (1415.5, 452.5, 5.5, 3.4, 125),
        (1421.5, 451, 4, 3, 120), (1422, 471, 4, 4, 0),
        (1525.8, 626.9, 6, 3.2, 152), (1527.7, 630.6, 6, 3.2, 152), (1530.5, 635.6, 6, 3.2, 152), (1533.2, 639.9, 6, 3.2, 152), (1545.5, 668.3, 6, 3.2, 150),                # la route
        (1548.5, 672.8, 6, 3.2, 150), (1551.2, 677.1, 6, 3.2, 150), (1556.2, 684.8, 6, 3.2, 150), (1575.6, 708, 6, 3.2, 148), (1583.5, 720.1, 6, 3.2, 148),
        (1484.5, 558.5, 6, 3.2, 165), (1488.8, 572.1, 6, 3.2, 168), (1544.9, 697.9, 6.5, 3.4, 72), (1548.3, 702.9, 4, 3.4, 70),
        (934.2, 405.1, 8, 3.8, 5), (932.1, 420.9, 11.5, 3.8, 0), (933.6, 412.3, 5, 1.2, 4),
        (1682.3, 859.9, 7, 3.6, 147), (1740.2, 938.1, 7, 3.6, 148), (1953.4, 1221.7, 6, 3.4, 145), (2167.2, 1601.6, 6, 4.5, 90), (2170.6, 1613, 7, 3.6, 158),
        (2178.7, 1626.7, 6.5, 3.6, 145), (2189.3, 1640.2, 6, 3.4, 150), (2202.8, 1657.6, 10.5, 4.4, 145), (2245.7, 1716.8, 6, 3.4, 152), (2451.8, 2475, 11, 4.6, 175),
        (2164.5, 1589.5, 7.5, 5.4, 165), (2053.4, 1591.1, 2, 1.6, 0), (2052.4, 1603, 2, 1.6, 0),
        (1541, 702.5, 14, 9, 65), (1527, 718, 10, 8, 60), (1535, 728.5, 9, 5, 150), (1540, 721, 4, 4, 0),                                                                    # les jardins le long de la route
        (2094.5, 1233, 15, 4.4, 140), (2083.6, 1187.3, 18, 18, 0), (2081, 1199.5, 25, 17, 130), (2066.5, 1142.5, 14, 6, 115), (2050, 1149, 24, 20, 45), (2137, 1229, 10.5, 5, 30),                          # l'usine
        (663.5, 2234, 8, 5.4, 0), (672, 2237, 7, 6, 0), (668.4, 2244, 6, 5.6, 0), (671, 2261.5, 7.5, 6.6, 0),                                                                  # fermes et villas
        (961.8, 377.9, 5.5, 3, 60), (970.5, 395.1, 7, 4, 130), (960.7, 388.3, 9, 6, 150), (955.3, 396.7, 12, 4, 48), (966, 405.5, 18, 9, 130), (977.9, 399.1, 5, 3.6, 130),
        (564.1, 1769, 5.4, 3.4, 120), (561.3, 1744.6, 5, 4, 0), (562.3, 1752.7, 4, 3, 90), (558.2, 1749.7, 5, 5, 0), (538, 1779.7, 52, 8.5, 76),
        (259.5, 1999.5, 27, 14, 8), (270, 2001.2, 5, 4, 0), (277.2, 1991.7, 5.5, 5, 0), (278.5, 2007.7, 5, 5, 0),
        (916, 936.5, 20, 14, 18), (908, 930.3, 8, 7, 0), (915.9, 947.7, 7, 6, 0), (905.2, 958, 6, 7, 0), (921, 948.8, 7, 4, 20),
        (946, 928, 13, 10, 100), (932.3, 932.5, 4.5, 4.5, 0), (951.3, 970.1, 2.6, 2.6, 0), (894.9, 952.3, 6.5, 3, 150),
        (691.5, 580, 13, 13, 0), (665, 587.5, 20, 8, 170), (794.4, 502, 6.5, 6, 45), (795.3, 520.3, 3.4, 3.4, 0),
        (789.2, 2215.2, 5.6, 3, 115), (788, 2218, 5.8, 3.2, 113), (629.2, 2542.3, 3.2, 2, 75), (2178.4, 1570, 6, 3.4, 42), (1017.4, 25.3, 3.2, 2.4, 115), (160.4, 846.8, 2.4, 2.4, 0),
        (2200.5, 1319, 44, 6.5, 23), (2214, 1311, 24, 10, 20), (2216.5, 1345.5, 8, 7, 20), (2196.5, 1349, 8, 6, 20), (2190.5, 1318, 12, 9, 30), (2208.4, 1370, 7, 3.2, 136), (2205.4, 1361.8, 3.6, 3, 30),
        (2143.8, 1231.5, 7.6, 4, 5), (2142.8, 1224.6, 4, 3.4, 10), (2147.6, 1235, 7, 4, 25), (2149, 1228.6, 5, 3, 25), (2132.3, 1249.5, 9, 5, 25)]}                                    # l'usine, encore
# parkings et cours : tout ce qui n'a pas la teinte du revêtement s'en va ; polygones, mètres depuis le coin
AIRES = {'esterel': [[(836, 576), (866, 585), (872, 596), (856, 612), (852, 634), (816, 622), (812, 600), (818, 586)]],
         'esteron': [[(2094, 1184), (2101, 1184), (2139, 1212), (2133, 1232), (2121, 1246), (2104, 1242), (2084, 1220), (2086, 1212), (2092, 1200), (2092, 1190)],
                     [(1561, 746), (1574, 740), (1581, 747), (1569, 757)]]}
# ombres des pylônes, trop fines pour le reste de la méthode : des bandes (x, z, x, z, largeur), une par poutre, mesurées sur la photo calée ; dans ces bandes, tout trait sombre plus étroit
# qu'un mètre et demi s'efface, la pierre entre elles reste
TREILLIS = {'barnabe': [(8, 1947.5, 25, 1951.5, 9), (3, 1940, 2, 1953, 8), (424, 2121, 447, 2124.5, 9), (431, 2113.5, 425, 2127.5, 5.5), (880, 2307, 901, 2311.5, 9), (884.5, 2301, 879.5, 2313, 5.5),
                        (1358, 2503.5, 1369, 2507.5, 4),
                        (168, 926, 169, 944, 6), (168, 936, 188, 940, 7), (186, 937, 200, 940, 2), (187, 942, 200, 947, 2),
                        (531, 932.2, 551, 934, 2.4), (536, 940, 549, 944.5, 2.6), (531, 936, 549, 939, 8), (530, 941, 534.5, 950, 3.4),
                        (1011, 561, 1019.5, 580, 3.6), (1015, 570, 1038, 580, 8), (1029, 578, 1033.5, 587, 3),
                        (1220.5, 416, 1231, 431, 9), (1229, 430, 1245, 433.5, 8),
                        (1450, 244.5, 1455.5, 262, 4), (1461.5, 244.5, 1463, 262, 4), (1452, 263, 1477, 268, 9), (1467, 261.8, 1488, 264.5, 2), (1467, 268, 1479.5, 275.5, 2.2),
                        (1460, 268, 1465, 283.5, 4), (1453, 262, 1452, 273, 4.6),
                        (2296, 290, 2297, 302, 4), (2295, 302, 2292.5, 314, 5.6), (2307, 290, 2305, 300, 4), (2305.5, 299, 2302.5, 321, 4), (2303, 319, 2298.6, 325.5, 1.8),
                        (2291, 303, 2323, 310, 2.4), (2303, 309, 2316, 315, 3), (2301, 306, 2322, 311.5, 8)]}


def tuile_brute(c, i, j):
    x, y, n = i * TU - MG, j * TU - MG, TU + 2 * MG
    a, b = (decoupe(ouvrir(c, k), x, y, n).astype(np.float32) for k in ('rvb20', 'irc20'))
    return x, y, n, a, b


def tablier(c, x, y, n):
    """le lit de la rivière sous les ponts, que la photo ne montre pas"""
    return lisse(.2, .6, monter(ouvrir(c, 'tablier1'), x, y, n, 1.0, 0.0))


def polygone(k, x, y, n):
    """un polygone (mètres depuis le coin de la carte) peint dans le carré de travail"""
    t = np.zeros((n, n), np.uint8)
    cv2.fillPoly(t, [np.round(np.asarray(k, float).reshape(-1, 2) / PAS - [x, y]).astype(np.int32)], 1)
    return t


def cadre(q, x, y, n):
    """un objet de la liste (x, z, longueur, largeur, cap) peint de même ; None s'il est ailleurs"""
    m = (q[2] + q[3]) / 2 + 2
    if not (x * PAS - m < q[0] < (x + n) * PAS + m and y * PAS - m < q[1] < (y + n) * PAS + m):
        return None
    return polygone(T.coins((q[0], q[1], q[4], q[3], q[2])), x, y, n)


def artificiel(a, eau, hors, la, ombre, arbre, route):
    """les couleurs que la nature n'a pas ici : blanc franc, bleu, turquoise d'une voiture, d'une bâche, d'une piscine ; taches d'un mètre carré au moins, à moins de 45 m de la limite. Puis
    ce qui les touche et n'a pas la clarté du sol (pare-brise, capot, ombre), sur deux mètres, sans mordre sur les arbres ni sur leurs ombres : elles aussi sont bleues. Sur une chaussée, une
    bande blanche de cinquante centimètres est peinte : elle reste"""
    R, V, B = a[..., 0], a[..., 1], a[..., 2]
    haut = a.max(-1)
    blanc = a.min(-1) > 232
    blanc = np.where(route, pleine(blanc, 4) > 0, blanc)
    m = blanc | ((B - R > np.where(ombre > .5, 36, 22)) & (B >= V - 4) & (haut > 105)) | ((V - R > 25) & (B - R > 25) & (haut > 120))
    m = cv2.morphologyEx((m & (eau < .05)).astype(np.uint8), cv2.MORPH_CLOSE, rond(3))
    _, q, t, g = cv2.connectedComponentsWithStats(m, connectivity=8)
    bon = (t[:, cv2.CC_STAT_AREA] >= 25) & (hors[tuple(np.nan_to_num(g[:, ::-1]).astype(int).T)] < 45)
    bon[0] = False
    return etendre(prolonger(etendre(bon[q].astype(np.uint8), 2), pleine(((la < .66) | (la > 1.45) | (m > 0)) & ~arbre, 2), 9), 5).astype(np.float32)


def large_ombre(m, coeur, r):
    """1 là où la tache tient à un cœur, ou bien à un carré d'un mètre qu'elle remplit ; r points au plus à partir de là"""
    coeur = pleine(coeur, 5) | pleine(m > .5, 5)
    return flou(etendre(prolonger(coeur, m > .1, r), 1).astype(np.float32), .7)


def masques_tuile(c, i, j):
    x, y, n, a, b = tuile_brute(c, i, j)
    g50 = lambda k: monter(ouvrir(c, k), x, y, n, .5, -127.75)                                         # noqa: E731
    h, o, bat = g50('haut50'), g50('ombre50'), g50('bati50')
    fourre = monter(ouvrir(c, 'fourre2'), x, y, n, 2.0, -127.0)
    eau = monter(T.lire(c, 'mouille', 'r').astype(np.uint8), x, y, n, 1.0, 0.0)
    lum, pir = a @ CLARTE, b[..., 0]
    # le sol nu et ensoleillé du voisinage : ce que vaudraient ici l'infrarouge et la clarté sans ombre
    e = ((o < .1) & (h < 1) & (bat < .1) & (eau < .1)).astype(np.float32)
    We = flou(reduire(e, Q), 10)
    ici = lambda v: cv2.resize(flou(reduire(v * e, Q), 10) / np.maximum(We, 1e-3), (n, n), interpolation=cv2.INTER_LINEAR)    # noqa: E731
    nu = (pir - 14) / (np.maximum(ici(pir), 75) - 14)
    la = (lum - NOIR + 2) / (np.maximum(ici(lum), 60) - NOIR + 2)
    ombre = (1 - lisse(.40, .70, nu)) * (1 - lisse(.45, .85, la)) * etendre(lisse(.35, 1.1, o), 5) * (1 - lisse(.2, .6, eau))
    # les fentes d'un lapiaz sont à l'ombre aussi, mais ce sont elles qui le dessinent : hors des pistes, une ombre ne s'éclaire que si elle a quelque part un mètre de large
    piste = monter(ouvrir(c, 'piste50'), x, y, n, .5, 0.0)
    ombre *= np.maximum(large_ombre(ombre, ombre > .5, 12), 1 - lisse(1.5, 2.5, piste))
    # cimes : plus de trois mètres ; l'arbuste isolé dans un pré compte aussi, le fourré de maquis non
    s = 1.7 + 1.1 * lisse(.25, .45, fourre)
    cime = lisse(0, .8, h - s) * (bat < .5)
    cime = cv2.morphologyEx(etendre(cime, 3), cv2.MORPH_CLOSE, rond(7))
    # la photo n'est pas prise tout à fait d'aplomb : ce qui reste de sombre au pied d'une cime en fait partie ; au bord d'une ombre aussi, mais pas l'arbuste bas au soleil, que
    # l'infrarouge montre vivant : entre deux barres de rocher, c'est lui qui dessine le rocher
    pres = lambda m: etendre((m > .5).astype(np.uint8), 8).astype(np.float32)                          # noqa: E731
    reste = np.maximum(pres(cime), pres(ombre) * (1 - lisse(.65, .9, flou(nu, 1.5)))) * (1 - lisse(.52, .72, la)) * (1 - lisse(.2, .6, eau))
    trou = np.maximum(cime, cv2.morphologyEx(reste * large_ombre(reste, cime > .5, 8), cv2.MORPH_OPEN, rond(1)))
    objet = np.maximum(etendre((bat > .5).astype(np.float32), 4), artificiel(a, eau, monter(ouvrir(c, 'dehors2'), x, y, n, 2.0, 0.0), la, ombre, (h > 1.5) | (o > .35), piste < .5))
    for q in OBJETS[c]:
        t = cadre(place(c, q), x, y, n)
        if t is not None:
            objet = np.maximum(objet, etendre(t, 4))
    l = flou(lum, .7)
    for u, v, u1, v1, e in TREILLIS.get(c, []):
        t = np.zeros((n, n), np.uint8)
        cv2.line(t, *[tuple(int(round(k / PAS)) - o for k, o in zip(q, (x, y))) for q in ((u, v), (u1, v1))], 1, int(round(e / PAS)))
        if t.any():
            clos = cv2.morphologyEx(l, cv2.MORPH_CLOSE, rond(4))
            objet = np.maximum(objet, etendre(lisse(.12, .26, (clos - l) / np.maximum(clos - NOIR, 12)) * t, 1))
    for k in AIRES.get(c, []):
        t = polygone([place(c, q) for q in k], x, y, n)
        if t.any():
            sol = a[(t > 0) & (ombre < .1) & (np.maximum(trou, objet) < .1)]
            sol = np.median(sol, 0) if len(sol) else a.mean((0, 1))
            autre = np.abs(cv2.GaussianBlur(a, (0, 0), .7) - sol).max(-1)
            autre = prolonger(pleine(autre > 20, 5), pleine(autre > 13, 2), 8)      # une marque peinte a moins d'un mètre de large
            objet = np.maximum(objet, etendre((autre * t).astype(np.float32), 3))
    trou = np.maximum.reduce([trou, objet, tablier(c, x, y, n)])
    sur = (etendre(np.maximum(trou, ombre), 3) < .06) & (eau < .3)
    sur = cv2.erode(sur.astype(np.uint8), rond(1))
    k = slice(MG, MG + TU)
    J, I = slice(j * TU, (j + 1) * TU), slice(i * TU, (i + 1) * TU)
    for nom, v in (('ombre20', ombre), ('trou20', trou), ('objet20', objet), ('sur20', sur.astype(np.float32))):
        ouvrir(c, nom, 'r+')[J, I] = (np.clip(v[k, k], 0, 1) * 255 + .5).astype(np.uint8)
    ouvrir(c, 'cime80', 'r+')[J.start // Q:J.stop // Q, I.start // Q:I.stop // Q] = (reduire(np.clip(cime[k, k], 0, 1), Q) * 255 + .5).astype(np.uint8)
    return float((ombre[k, k] > .5).mean()), float((trou[k, k] > .5).mean()), float(sur[k, k].mean())


def masques(c):
    for nom in ('ombre20', 'trou20', 'objet20', 'sur20'):
        neuf(c, nom, (NN, NN))
    neuf(c, 'cime80', (NQ, NQ))
    r = np.array(par_tuiles(masques_tuile, c)).mean(0)
    dire(c, 'masques : ombre %.1f %%, cimes et objets %.1f %%, sol sûr %.1f %%' % tuple(100 * r))


def foret_fermee(c):
    """une masse de houppiers où tient un disque de dix-huit mètres garde sa photo jusqu'à sa lisière ; le reste, bosquets et arbres isolés, s'efface"""
    d = cv2.morphologyEx((np.asarray(ouvrir(c, 'cime80')) > 128).astype(np.uint8), cv2.MORPH_CLOSE, rond(1))
    m = cv2.morphologyEx(d, cv2.MORPH_OPEN, rond(11))
    for _ in range(5):                                                   # le disque ne rentre pas dans les recoins de la lisière : on les reprend, sur quatre mètres
        m = etendre(m, 1) & d
    q, _ = ndimage.label(m, np.ones((3, 3)))
    m = (np.bincount(q.ravel()) * (Q * PAS) ** 2 > BOSQUET)[q] & (q > 0)
    m = flou(m.astype(np.float32), 1.2)
    garder(c, 'masse80', (m * 255 + .5).astype(np.uint8))
    return 100 * float(m.mean())


# ================================================================== la teinte de ce qui manque, à 80 cm, sur toute la carte
BOSQUET = 1500                                                           # mètres carrés : en dessous, un bosquet, qui s'efface comme un arbre seul s'il est entouré de sol nu
ASSEZ = .10                                                              # part de sol nu, à une dizaine de mètres à la ronde, au-dessous de laquelle on ne touche à rien
MAQUIS = .22                                                             # part d'arbustes de 50 cm à 2,8 m, sur une vingtaine de mètres, au-dessus de laquelle la photo reste


def tirer(a, w, tours=9):
    """prolonge partout une valeur (ou une couleur) connue là où w > 0 : pyramide de moyennes pondérées"""
    f = (lambda v: v) if a.ndim == 2 else (lambda v: v[..., None])
    P = [(a * f(w), w)]
    for _ in range(tours):
        A, W = P[-1]
        if min(W.shape) < 6:
            break
        P.append((cv2.pyrDown(A), cv2.pyrDown(W)))
    A, W = P[-1]
    F = A / f(np.maximum(W, 1e-6))
    for A, W in reversed(P[:-1]):
        k = f(np.clip(W * 1.5, 0, 1))
        F = A / f(np.maximum(W, 1e-6)) * k + cv2.pyrUp(F, dstsize=(W.shape[1], W.shape[0])) * (1 - k)
    return F


def reductions_tuile(c, i, j):
    """sommes à 80 cm des points sûrs hors piste, de l'ombre franche, vigueur du grain et sa pointe la plus haute"""
    x, y, n, a, _ = tuile_brute(c, i, j)
    sur = decoupe(ouvrir(c, 'sur20'), x, y, n).astype(np.float32) / 255
    om = decoupe(ouvrir(c, 'ombre20'), x, y, n)
    tr = decoupe(ouvrir(c, 'trou20'), x, y, n)
    d = monter(ouvrir(c, 'piste50'), x, y, n, .5, 0.0)
    so = sur * (d > .5)
    lum = a @ CLARTE
    m = flou_large(so, 15)
    v = (lum - flou_large(lum * so, 15) / np.maximum(m, 1e-3)) ** 2 * so
    franc = cv2.erode(((om > 235) & (tr < 60)).astype(np.uint8), rond(2)).astype(np.float32)
    k = slice(MG, MG + TU)
    r = lambda t: reduire(t[k, k], Q)                                    # noqa: E731
    J, I = slice(j * TU // Q, (j + 1) * TU // Q), slice(i * TU // Q, (i + 1) * TU // Q)
    pointe = np.sqrt(v[k, k]).reshape(TU // Q, Q, TU // Q, Q).max((1, 3))
    ouvrir(c, 'teinte80', 'r+')[J, I] = np.dstack([r(a * so[..., None]), r(so), r(v), r(np.maximum(lum - NOIR, .8) * franc), r(franc), pointe])


def teintes(c):
    ferme = foret_fermee(c)
    neuf(c, 'teinte80', (NQ, NQ, 8), np.float32)
    par_tuiles(reductions_tuile, c)
    R = np.asarray(ouvrir(c, 'teinte80'))
    w = np.array(R[..., 3])
    A = R[..., :3] / np.maximum(w, 1e-3)[..., None]
    w = np.where(w > .12, w, 0)
    vue = flou(w, 10)                                                    # part de sol nu que l'on voit, à une dizaine de mètres à la ronde
    garder(c, 'vue80', vue.astype(np.float16))
    garder(c, 'large80', np.maximum(vue, flou_large(w, 25)).astype(np.float16))          # la même, à vingt mètres : au milieu d'un bosquet, on sait encore quel pré l'entoure
    garder(c, 'clair80', a_refaire(c, vue))
    t = np.log2(np.maximum(A @ CLARTE - NOIR, 4))
    # l'ombre franche : sa clarté, et de combien il faut la relever pour rejoindre le sol éclairé du bord
    wo = np.array(R[..., 6])
    to = np.log2(np.maximum(R[..., 5] / np.maximum(wo, 1e-3), 1.2))
    wo = np.where(wo > .25, wo, 0)
    bord = tirer(t, w)
    wr = wo * np.clip(flou(w, 2.0) * 4, 0, 1) + 1e-6 * wo
    d = np.clip(bord - to, .5, 3.8)
    rel = flou(d * wr, 8) / np.maximum(flou(wr, 8), 1e-9)
    loin = lisse(1e-4, 4e-3, flou(wr, 8))
    med = float(np.median(d[wr > .3])) if (wr > .3).any() else 2.2
    rel = rel * loin + med * (1 - loin)                                 # une ombre sans bord connu (falaise, forêt) : le rapport habituel de la carte
    vise = to + rel
    # une dizaine de familles de clarté ; chacune prolonge sa couleur, et l'on sait sa part alentour
    numO = np.zeros((NQ, NQ, 3), np.float32); denO = np.zeros((NQ, NQ), np.float32)
    numM = np.zeros((NQ, NQ, 3), np.float32); denM = np.zeros((NQ, NQ), np.float32)
    PASF = .5
    for k in np.arange(3.0, 7.6, PASF):
        m = np.clip(1 - np.abs(t - k) / PASF, 0, 1)
        if k <= 3: m = np.where(t < 3, 1, m)
        if k + PASF >= 7.6: m = np.where(t > k, 1, m)
        wb = w * m
        if wb.sum() < 50:
            continue
        F = tirer(A, wb)
        part = flou(np.clip(tirer(m.astype(np.float32), w), 0, 1), 8.0)     # à une dizaine de mètres à la ronde
        tb = np.log2(np.maximum(F @ CLARTE - NOIR, 3))
        g = np.exp(-(vise - tb) ** 2 / (2 * .30 ** 2)) * (part + .015)
        numO += F * g[..., None]; denO += g
        g = np.maximum(part, 1e-3) ** 2.6
        numM += F * g[..., None]; denM += g
        del F, part, g
    M = numM / np.maximum(denM, 1e-9)[..., None]
    O = numO / np.maximum(denO, 1e-9)[..., None]
    k = np.exp2(np.clip(vise - np.log2(np.maximum(O @ CLARTE - NOIR, 3)), -.5, .5) * .7)[..., None]
    O = NOIR + (O - NOIR) * k
    p = np.clip(flou(wo, .8) * 2, 0, 1)
    p = (p * lisse(.02, .2, denO))[..., None]
    garder(c, 'fond80', (O * p + M * (1 - p)).astype(np.float16))
    fond = (O * p + M * (1 - p)).astype(np.float32)
    del numO, denO, numM, denM, O, M
    n = choisir_grain(c, A, w, np.array(R[..., 4]), np.array(R[..., 7]), fond)
    dire(c, 'teintes : ombres relevées de %.1f fois en médiane ; %d morceaux de sol dans la banque, pris à %.0f m en médiane ; à refaire : %.0f %% de ce qui cache le sol ; forêt fermée : %.1f %%' % (2 ** med, *n, ferme))


def a_refaire(c, vue):
    """ce qui s'efface, à 80 cm : houppiers (un arbre s'en va tout entier, ou reste tout entier) et ombres ; seulement là où l'on voit assez de sol pour savoir quoi mettre, et pas dans le
    maquis bas : ses buissons ronds sur la terre rose, ses barres de rocher entre les arbustes, rien de ce que l'on referait ne les vaut. Il garde sa photo, ombres adoucies ; les arbres
    qui en dépassent, troisième couche, y deviennent une litière"""
    a80 = lambda v, o: cv2.warpAffine(v, np.float32([[.4, 0, o], [0, .4, o]]), (NQ, NQ), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)      # noqa: E731
    H = np.asarray(ouvrir(c, 'haut50'))
    bas = cv2.resize(((H > .5) & (H < 2.8)).astype(np.float32), (H.shape[1] // 4, H.shape[0] // 4), interpolation=cv2.INTER_AREA)
    maquis = a80(cv2.blur(bas, (11, 11)), 63.7) > MAQUIS
    ferme = (np.asarray(ouvrir(c, 'masse80')) > 128) | maquis
    d = a80(np.asarray(ouvrir(c, 'dehors2')).astype(np.float32), .2)
    q, n = ndimage.label((np.asarray(ouvrir(c, 'cime80')) > 90) & (np.asarray(ouvrir(c, 'masse80')) <= 128), np.ones((3, 3)))
    oui, tapis = np.zeros((2, n + 1), bool)
    if n:
        t = np.arange(1, n + 1)
        assez = ndimage.mean(vue, q, t) > ASSEZ
    loin, (y, x) = ndimage.distance_transform_edt(q == 0, return_indices=True)
    if n:                                                                # un bosquet : son cœur est loin de tout sol nu, mais sa lisière en est entourée
        autour = np.where((loin > 2) & (loin < 10), q[y, x], 0).ravel()
        autour = np.bincount(autour, vue.ravel(), n + 1)[1:] / np.maximum(np.bincount(autour, minlength=n + 1)[1:], 1)
        assez |= (np.bincount(q.ravel(), minlength=n + 1)[1:] * (Q * PAS) ** 2 < 2 * BOSQUET) & (autour > .25)
        assez &= ndimage.mean(d, q, t) < 35
        oui[1:] = assez & (ndimage.mean(maquis, q, t) < .5)
        tapis[1:] = assez & ~oui[1:]
    ombre = ((vue > ASSEZ) | ((loin < 14) & oui[q[y, x]])) & ~ferme       # et l'ombre d'un arbre qui s'en va s'en va avec lui
    ombre = cv2.medianBlur(ombre.astype(np.uint8), 5) > 0
    arbre = np.where(loin < 5, oui[q[y, x]] & (np.asarray(ouvrir(c, 'masse80')) <= 128), ombre & (d < 35))
    return np.clip(np.dstack([flou(v.astype(np.float32), .8) for v in (arbre, ombre, (loin < 4) & tapis[q[y, x]])]) * 255 + .5, 0, 255).astype(np.uint8)


PAS_DU_SOL = {'esterel': [(367, 556, 14), (2340, 230, 190)], 'barnabe': [(471.2, 608.4, 5)]}     # un chantier, des piscines et leurs terrasses, une pile de bois : tirés au cordeau, ils se reconnaîtraient d'une copie à l'autre (x, z, rayon)


def choisir_grain(c, A, w, v, pointe, fond):
    """la banque : tous les carrés de 9,6 m où l'on ne voit que du sol nu. Pour chaque morceau à refaire (tous les 4,8 m), l'un des trente qui lui vont le mieux : même teinte, même vigueur, pas trop loin"""
    B, H = 12, 6                                                         # en cases de 80 cm
    P2 = np.maximum(flou(w, 3 / .8), 1e-3)
    bas = flou(A * w[..., None], 3 / .8) / P2[..., None]                  # ce que l'on ôte de la photo pour n'en garder que le grain
    garder(c, 'bas80', bas.astype(np.float16))
    boite = lambda t: cv2.boxFilter(t.astype(np.float32), -1, (B, B), anchor=(0, 0), borderType=cv2.BORDER_CONSTANT)[:NQ - B + 1:H, :NQ - B + 1:H]      # noqa: E731
    pw = boite(w)
    y, x = np.nonzero(pw > .985)
    loin = np.ones(len(x), bool)
    for u, z, r in (place(c, q) for q in PAS_DU_SOL.get(c, [])):
        loin &= np.hypot((x * H + B / 2) * .8 - u, (y * H + B / 2) * .8 - z) > r
    y, x = y[loin], x[loin]
    vigueur = np.log2(np.sqrt(boite(v)[y, x] / pw[y, x]) + 1)
    haut = cv2.dilate(pointe.astype(np.float32), np.ones((B, B), np.uint8), anchor=(0, 0))[:NQ - B + 1:H, :NQ - B + 1:H][y, x]                              # une pierre blanche seule dans un pré : pas deux fois
    saillie = np.maximum(np.log2(np.maximum(haut, 1) / np.exp2(vigueur)) - 2.1, 0)
    fiche = lambda t, g, s, px, pz: np.column_stack([t, 9 * g, 8 * s, .035 * px, .035 * pz]).astype(np.float32)                                              # noqa: E731
    teinte = np.stack([boite(A[..., b] * w)[y, x] / pw[y, x] for b in range(3)], 1)
    px, pz = (x * H + B / 2) * .8, (y * H + B / 2) * .8
    arbre = cKDTree(fiche(teinte, vigueur, saillie, px, pz))
    # les morceaux à refaire
    e = np.log2(np.sqrt(v / np.maximum(w, 1e-3)) + 1)
    vig = flou(tirer(e, np.where(w > .2, w, 0)), 6)
    lieu = flou(fond, 3)
    n = NQ // H + 3
    X, Z = np.meshgrid(np.arange(-1, n - 1) * H + B // 2, np.arange(-1, n - 1) * H + B // 2)
    i, j = np.clip(X, 0, NQ - 1).ravel(), np.clip(Z, 0, NQ - 1).ravel()
    q = fiche(lieu[j, i], vig[j, i], np.zeros(len(i)), i * .8, j * .8)
    d, k = arbre.query(q, k=30, workers=FILS)
    k = np.take_along_axis(k, (d + np.random.default_rng(3).uniform(0, 7, d.shape)).argsort(1), 1)
    pris = np.full((n + 4, n + 8), -1, np.int32)                          # jamais deux fois le même à moins de vingt mètres : le pas de la grille se verrait
    for r, c_ in enumerate(k.tolist()):
        a, b = divmod(r, n)
        vus = set(pris[a:a + 5, b:b + 9].ravel().tolist())
        pris[a + 4, b + 4] = next((v for v in c_ if v not in vus), c_[r % len(c_)])
    k = pris[4:, 4:-4].ravel()
    garder(c, 'source24', np.stack([x[k] * H * Q, y[k] * H * Q], 1).astype(np.int32).reshape(n, n, 2))
    garder(c, 'gain24', np.exp2(np.clip(vig[j, i] - vigueur[k], -.7, .5)).astype(np.float32).reshape(n, n))
    pres = flou(tirer(e, np.where(w > .2, w, 0)), 1.5)                    # à l'intérieur d'un morceau : le bord d'une aire battue reste lisse, même si le maquis commence à deux pas
    garder(c, 'force80', (np.exp2(np.clip(pres - vig, -1.6, .2)) * 255 / 1.15 + .5).astype(np.uint8))
    return len(x), np.median(np.hypot(px[k] - i * .8, pz[k] - j * .8)), 100 * float((np.asarray(ouvrir(c, 'clair80'))[..., 0] > 128)[w < .5].mean())


# ================================================================== les pistes, déroulées
"""
Une piste se répète le long de son axe : ornières, bande d'herbe au milieu, bas-côtés restent au même écart de l'axe. Déroulée, elle devient une image étroite et longue ;
ce qui y manque (ombre, houppier, voiture) se refait en glissant le long du ruban, jamais en travers : la teinte par une pyramide à une dimension, le grain par des morceaux pris
plus loin dans la même ornière. Ce qui est bien plus sombre, ou bien plus clair, que son ruban n'est pas la piste : on le refait aussi.
"""
LARGE = 1.5                                                              # au-dessous, un sentier : son tracé n'est pas assez sûr, il est traité comme le sol
BORD = 1.2                                                               # mètres de bas-côté gardés avec la piste
COTES = 4.2                                                              # et ceux dont on prolonge la teinte, à 80 cm


def tirer_en_long(a, w, tours=11):
    f = lambda v: v[..., None]                                           # noqa: E731
    def moitie(v):
        if len(v) % 2: v = np.concatenate([v, v[-1:]])
        return (v[::2] + v[1::2]) / 2
    P = [(a * f(w), w)]
    for k in range(tours):
        A, W = P[-1]
        if len(W) < 4:
            break
        A, W = moitie(A), moitie(W)
        if k > 3:                                                       # très loin de tout point sûr, un peu de large
            A, W = (cv2.blur(v, (3, 1), borderType=cv2.BORDER_REPLICATE).reshape(v.shape) for v in (A, W))
        P.append((A, W))
    A, W = P[-1]
    for t in (1.5, 5, 15, 45):                                           # une colonne jamais vue prend la teinte de ses voisines
        vide = W < 1e-3
        B, V = (cv2.GaussianBlur(v, (0, 0), sigmaX=t, sigmaY=.01, borderType=cv2.BORDER_REPLICATE).reshape(v.shape) for v in (A, W))
        A, W = np.where(f(vide), B, A), np.where(vide, V, W)
    y = np.nonzero((W > 1e-3).any(1))[0]                                 # la moitié d'une piste que l'on ne voit nulle part : la teinte de l'autre
    if 0 < len(y) < len(W):
        k = y[np.abs(np.arange(len(W))[:, None] - y[None]).argmin(1)]
        A, W = A[k], W[k]
    F = A / f(np.maximum(W, 1e-6))
    for A, W in reversed(P[:-1]):
        n = len(W)
        U = cv2.resize(F, (F.shape[1], 2 * len(F)), interpolation=cv2.INTER_LINEAR).reshape(2 * len(F), F.shape[1], -1)[:n]
        k = f(np.clip(W * 1.2, 0, 1))
        F = A / f(np.maximum(W, 1e-6)) * k + U * (1 - k)
    return F


def lire_points(a, x, y):
    """échantillons bilinéaires d'une grande image sur disque, aux points (x, y) en pixels"""
    x, y = np.clip(x, 0, a.shape[1] - 1.001), np.clip(y, 0, a.shape[0] - 1.001)
    i, j = x.astype(np.int32), y.astype(np.int32)
    u, v = (x - i).astype(np.float32), (y - j).astype(np.float32)
    if a.ndim == 3: u, v = u[..., None], v[..., None]
    return (a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v


def derouler(c, p):
    """une piste déroulée : axe (n, 2) au pas de 20 cm, normales, largeur, demi-largeur du ruban en points, photo (n, m, 3), part sûre, teinte prolongée en long, ce qui n'est pas la piste"""
    pts = np.asarray(p['pts'], float)[:, :2]
    q = T.reechantillonner(pts, PAS)
    if len(q) < 25:
        return None
    s = T.abscisses(pts)
    l = np.interp(np.linspace(0, s[-1], len(q)), s, p['larg'])
    if np.median(l) < LARGE:
        return None
    N = T.normales(q, 8)
    m = int(np.ceil((l.max() / 2 + COTES) / PAS))
    e = np.arange(-m, m + 1)
    X = q[:, None, 0] / PAS - .5 + e[None] * N[:, None, 0]
    Y = q[:, None, 1] / PAS - .5 + e[None] * N[:, None, 1]
    a = lire_points(ouvrir(c, 'rvb20'), X, Y).astype(np.float32)
    w = lire_points(ouvrir(c, 'sur20'), X, Y).astype(np.float32) / 255
    w = ((w > .75) & (X > 0) & (Y > 0) & (X < NN - 1) & (Y < NN - 1)).astype(np.float32)
    w *= cv2.dilate(((a[..., 2] - a[..., 0] > 14) & (a[..., 1] - a[..., 0] > 14)).astype(np.uint8), rond(2)) == 0        # la rivière ou une piscine, au bord, ne disent rien de la piste
    dans = np.abs(e)[None] * PAS <= l[:, None] / 2 + .3                   # la chaussée elle-même : seule jugée sur sa clarté
    dur = p['nature'] == T.GOUDRON
    lum = a @ CLARTE - NOIR + 2
    for tour in range(3):                                               # ce qui s'écarte trop du ruban en sort
        F = tirer_en_long(a, w)
        r = lum / np.maximum(F @ CLARTE - NOIR + 2, 6)
        w = w * np.where(dans, (r > (.62, .66, .70)[tour]) & (r < ((2.2, 2.0, 1.9) if dur else (1.75, 1.6, 1.5))[tour]), 1)
    F = tirer_en_long(a, w)
    r = cv2.GaussianBlur(lum, (0, 0), .8) / np.maximum(F @ CLARTE - NOIR + 2, 6)
    ote = np.where(dans, np.maximum(1 - lisse(.52, .74, r), lisse(2.0, 2.4, r) if dur else lisse(1.55, 1.9, r)), 0).astype(np.float32)
    ote = cv2.dilate(cv2.morphologyEx(ote, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)), rond(2))
    b = cv2.GaussianBlur(a, (0, 0), .8)
    if dur:                                                              # une voiture : une tache pleine de plus d'un mètre de côté ; les marques au sol sont plus fines
        u = np.abs((b - F) @ (np.eye(3, dtype=np.float32) - CLARTE[:, None])).max(-1)      # écart de couleur, à clarté égale
        tache = pleine(((r > 1.2) | (r < .8) | (u > 14)) & dans, 6)
        tache = prolonger(tache, pleine(((r > 1.13) | (r < .87) | (u > 8)) & dans, 2), 12)     # puis tout ce qui la touche et n'est pas la route : le bout arrondi d'un capot, une ombre mince
        ote = np.maximum(ote, cv2.dilate(tache, rond(4)))
    u = (b - F) @ np.float32([-1, 0, 1])                                  # plus bleu et plus sombre que la piste : le reste d'une ombre
    tache = prolonger(pleine((u > 11) & (r < .97) & dans, 3), pleine((u > 6) & (r < 1) & dans, 2), 8)
    ote = np.maximum(ote, cv2.dilate(tache, rond(2)))
    w = w * (ote < .5)
    w = w * np.where(dans & (cv2.erode(w, rond(3)) < .5) & (r < .88), 0, 1)    # au bord de ce que l'on voit, le sombre est encore de l'ombre : il ferait un trait au milieu du raccord
    w = cv2.morphologyEx(w.astype(np.float32), cv2.MORPH_OPEN, rond(1))
    vu = (w * dans).sum(1) / np.maximum(dans.sum(1), 1)                    # part de la chaussée que l'on voit vraiment, point par point le long de l'axe
    F = tirer_en_long(a, w)
    # les bas-côtés, à 80 cm : leur teinte prolongée en long, et la confiance qu'elle mérite (à quelle distance, au même écart de l'axe, on en a vu)
    M = m // 4
    coupe = np.s_[::4, m - 4 * M:m + 4 * M + 1:4]
    cache = cv2.GaussianBlur(w, (0, 0), 4) < .35
    pres = ndimage.distance_transform_edt(cache, sampling=(PAS, 100.0)) if not cache.all() else np.full(w.shape, 99.0)
    cote = (cv2.GaussianBlur(F, (0, 0), 2)[coupe].astype(np.float32), (1 - lisse(5, 22, pres))[coupe], M)
    k = int(np.ceil((l.max() / 2 + BORD) / PAS))
    a, w, F, ote, dans = (v[:, m - k:m + k + 1].copy() for v in (a, w, F, ote, dans))
    return dict(q=q, N=N, l=l, m=k, a=a, w=w, F=F, ote=ote, vu=vu, nature=int(p['nature']), dans=dans, cote=cote)


RELATIF = np.linspace(-1.8, 1.8, 19, dtype=np.float32)                    # écart à l'axe, en demi-largeurs


def en_travers(r, y):
    """profil de teinte aux lignes y, à largeur ramenée à un : (len(y), 19, 3)"""
    x = r['m'] + RELATIF[None] * r['l'][y][:, None] / 2 / PAS
    x = np.clip(x, 0, 2 * r['m'] - .001); i = x.astype(int); u = (x - i)[..., None]
    k = np.asarray(y)[:, None]
    return r['F'][k, i] * (1 - u) + r['F'][k, i + 1] * u


def moyenne(r, y0, y1, v=None):
    """la moyenne sur la chaussée, des lignes y0 à y1"""
    v = r['F'] if v is None else v
    return (v[y0:y1] * r['dans'][y0:y1, :, None]).sum((0, 1)) / max(1, r['dans'][y0:y1].sum())


def bas_cotes(c, R):
    """au bord d'une piste, ce qu'un arbre cache ressemble à ce que l'on voit un peu plus loin au même écart de l'axe, plutôt qu'à la clairière voisine : corrige la teinte du sol à refaire"""
    F = np.asarray(ouvrir(c, 'fond80')).astype(np.float32)
    K = [k for k, r in enumerate(R) if r is not None]
    axe = np.concatenate([R[k]['q'][::4] for k in K]); num = np.concatenate([np.full(len(R[k]['q'][::4]), k) for k in K]); rang = np.concatenate([np.arange(len(R[k]['q'][::4])) for k in K])
    d = cv2.resize(np.asarray(ouvrir(c, 'piste50')[:2 * COTE, :2 * COTE], np.float32), (NQ, NQ), interpolation=cv2.INTER_LINEAR)
    v, u = np.nonzero(d < COTES)
    P = np.stack([u + .5, v + .5], 1) * PAS * Q
    r, i = cKDTree(axe).query(P, distance_upper_bound=12.0)
    ok = np.isfinite(r)
    u, v, P, i = u[ok], v[ok], P[ok], i[ok]
    D, W = np.zeros((NQ, NQ, 3), np.float32), np.zeros((NQ, NQ), np.float32)
    for k in np.unique(num[i]):
        m = num[i] == k
        y = rang[i[m]]
        T_, C, M = R[k]['cote']
        e = ((P[m] - R[k]['q'][::4][y]) * R[k]['N'][::4][y]).sum(1)
        col = np.clip(np.rint(e / PAS / 4).astype(int) + M, 0, 2 * M)
        g = C[y, col] * (1 - lisse(COTES - 1.4, COTES, np.abs(e) - R[k]['l'][::4][y] / 2))
        D[v[m], u[m]] = (T_[y, col] - F[v[m], u[m]]) * g[:, None]
        W[v[m], u[m]] = g
    garder(c, 'fond80b', (F + flou(D, .8)).astype(np.float16))
    return 100 * float((W > .5).sum()) / max(1, len(u))


def accorder(c, R, K):
    """deux retouches des teintes prolongées : une piste de terre n'est pas plus sombre que le sol qui la porte ; au carrefour, celle qui finit prend la teinte de celle qui passe"""
    fond, vue = np.asarray(ouvrir(c, 'fond80')), np.asarray(ouvrir(c, 'vue80'))
    for k in K:
        r = R[k]
        if r['nature'] == T.GOUDRON:
            continue
        y = np.arange(0, len(r['q']), 10)
        i = np.clip((r['q'][y] / .8).astype(int), 0, NQ - 1)
        s = np.column_stack([fond[i[:, 1], i[:, 0]], vue[i[:, 1], i[:, 0]]]).astype(np.float32)
        s = cv2.GaussianBlur(s, (0, 0), sigmaX=.01, sigmaY=4, borderType=cv2.BORDER_REPLICATE)
        s = np.stack([np.interp(np.arange(len(r['q'])), y, s[:, b]) for b in range(4)], 1).astype(np.float32)
        s, connu = s[:, :3], lisse(.08, .25, s[:, 3])                      # sous les arbres, on ne sait rien de ce sol : pas de comparaison
        d = (r['F'] * r['dans'][..., None]).sum(1) / np.maximum(r['dans'].sum(1), 1)[:, None]
        t = (1 - lisse(.85, 1.08, (d @ CLARTE - NOIR) / np.maximum(s @ CLARTE - NOIR, 5))) * connu
        r['F'] = (r['F'] + ((s * 1.06 - d) * t[:, None])[:, None]).astype(np.float32)
    axe = np.concatenate([R[k]['q'] for k in K]); num = np.concatenate([np.full(len(R[k]['q']), k) for k in K]); rang = np.concatenate([np.arange(len(R[k]['q'])) for k in K])
    arbre = cKDTree(axe)
    ecarts = []
    for k in K:
        r = R[k]; n = len(r['q'])
        for bout in (0, n - 1):
            v = np.array(arbre.query_ball_point(r['q'][bout], 1.5))
            C, P = [], []
            for q in np.unique(num[v]):
                y = int(np.median(rang[v[num[v] == q]])); m = len(R[q]['q'])
                a, b = max(0, y - 15), min(m, y + 16)
                C.append(moyenne(R[q], a, b)); P.append((R[q]['vu'][a:b].mean() + .05) * (3 if 20 < y < m - 20 else 1))
            if len(C) > 1:
                ecarts.append((k, bout, np.average(C, 0, P) - moyenne(r, max(0, bout - 15), bout + 16)))
    for k, bout, e in ecarts:
        r = R[k]
        d = np.abs(np.arange(len(r['q'])) - bout) * PAS
        r['F'] = r['F'] + ((1 - lisse(1, 14, d))[:, None] * e)[:, None].astype(np.float32)


def ailleurs(R, K):
    """pour chaque piste, les points de son axe qui ne sont pas sur la chaussée d'une autre : au carrefour, ce que l'on voit, c'est l'autre"""
    axe = np.concatenate([R[k]['q'][::5] for k in K]); num = np.concatenate([np.full(len(R[k]['q'][::5]), k) for k in K]); demi = np.concatenate([R[k]['l'][::5] / 2 for k in K])
    r = {}
    for k in K:
        m = num != k
        d, i = cKDTree(axe[m]).query(R[k]['q'], k=6, distance_upper_bound=8.0)
        r[k] = ~(d < np.append(demi[m], 0)[i] + .6).any(1)
    return r


def traits(l, dans):
    """ce que chaque point porte de trait (une fente, l'ombre d'un poteau, une bande peinte) : contraste sur 2,6 m de long, en travers de la piste ou, à 70 %, dans son sens ; pas les bords"""
    L, l, r = 13, (l * dans).astype(np.float32), np.zeros(l.shape, np.float32)
    y, x = np.mgrid[-L:L + 1, -L:L + 1]
    for t, k in [(t, 1) for t in (-40, -27, -13, 0, 13, 27, 40)] + [(t, .7) for t in (75, 90, 105)]:
        s, e = x * np.cos(np.radians(t)) + y * np.sin(np.radians(t)), y * np.cos(np.radians(t)) - x * np.sin(np.radians(t))
        long = np.abs(s) <= L / 2
        a, u = long * np.exp(-e * e / .98), long * (np.abs(np.abs(e) - 3) <= 1)
        r = np.maximum(r, k * np.abs(cv2.filter2D(l, -1, (a / a.sum() - u / u.sum()).astype(np.float32), borderType=cv2.BORDER_REFLECT)))
    return r


def completer(c, R):
    """complète les rubans : teinte des pistes que l'on ne voit nulle part (les plus proches de même nature), puis grain, pris sur des morceaux entièrement vus"""
    K = [k for k, r in enumerate(R) if r is not None]
    # ce que son grain a de vigueur, mesuré partout où l'on voit la piste, même par bribes : une route lisse le reste sous les arbres
    vigueur = {}
    for k in K:
        r = R[k]
        en_long = lambda v: cv2.GaussianBlur(v, (0, 0), sigmaX=.01, sigmaY=9, borderType=cv2.BORDER_REPLICATE)      # noqa: E731
        w = r['w'] * r['dans']
        g = (r['a'] - en_long(r['a'] * w[..., None]) / np.maximum(en_long(w), 1e-3)[..., None]) / np.maximum(r['F'] @ CLARTE - NOIR, 12)[..., None]
        w = cv2.erode(w, np.ones((9, 1), np.uint8)) * (en_long(w) > .3)
        if w.sum() > 600:                                                # vingt-quatre mètres carrés
            vigueur[k] = float(np.log2(np.sqrt((((.3 * np.tanh(g / .3)) ** 2).mean(-1) * w).sum() / w.sum()) + 1e-3))
    vigueur_c = {g: float(np.median([v for k, v in vigueur.items() if R[k]['nature'] == g])) for g in {R[k]['nature'] for k in vigueur}}
    seule = ailleurs(R, K)
    vus = [k for k in K if (R[k]['vu'] > .6).sum() > max(60, .04 * len(R[k]['q'])) and ((R[k]['vu'] > .6) & seule[k]).sum() > 15]
    P, C, num = [], [], []
    for k in vus:
        y = np.nonzero(R[k]['vu'] > .6)[0][::10]
        P.append(R[k]['q'][y]); C.append(en_travers(R[k], y)); num.append(np.full(len(y), R[k]['nature']))
    P, C, num = np.concatenate(P), np.concatenate(C), np.concatenate(num)
    # une piste cachée tout du long est sous les arbres : elle ressemble à celles que l'on entrevoit en forêt, pas à la piste blanche du lit de la rivière
    foret = flou(np.asarray(ouvrir(c, 'masse80')).astype(np.float32) / 255, 10)
    f = foret[tuple(np.clip((P[:, ::-1] / .8).astype(int), 0, NQ - 1).T)] > .4
    lots = {g: m for g in np.unique(num) for m in (num == g, (num == g) & f) if m.sum() > 60}                       # le second, plus juste, l'emporte s'il est assez fourni
    lots['autre'] = f if f.sum() > 60 else np.ones(len(P), bool)
    arbres = {g: (cKDTree(P[m]), C[m], float(np.median(C[m][:, 5:14] @ CLARTE)) - NOIR) for g, m in lots.items()}
    for k in set(K) - set(vus):
        r = R[k]
        y = np.arange(0, len(r['q']), 25)
        arbre, coul, clarte = arbres.get(r['nature'], arbres['autre'])
        _, i = arbre.query(r['q'][y], k=60)
        T_ = np.median(coul[i], 1)
        a_soi = np.nonzero((r['vu'] > .5) & seule[k])[0]                   # le peu que l'on en voit compte plus que ses voisines
        if len(a_soi) >= 5:
            soi = np.median(en_travers(r, a_soi), 0)
            T_ = T_ + (soi - T_) * min(1, len(a_soi) / 40)
        T_ = cv2.GaussianBlur(T_.reshape(len(y), -1).astype(np.float32), (0, 0), sigmaX=.01, sigmaY=3, borderType=cv2.BORDER_REPLICATE).reshape(len(y), 19, 3)
        T_ = NOIR + (T_ - NOIR) * min(1, 1.1 * clarte / max(float(np.median(T_[:, 5:14] @ CLARTE)) - NOIR, 1))
        x = np.clip((np.arange(2 * r['m'] + 1) - r['m'])[None] * PAS / (r['l'][:, None] / 2), -1.8, 1.8)
        r['F'] = cv2.remap(T_, ((x + 1.8) / .2).astype(np.float32), np.repeat((np.arange(len(r['q'])) / 25).astype(np.float32)[:, None], x.shape[1], 1), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        r['w'][:] = 0; r['ote'][:] = r['dans']
    accorder(c, R, K)
    # la banque des morceaux entiers : 6,4 m de long
    B, H = 32, 16
    fen = np.hanning(B + 1)[:-1][:, None].astype(np.float32)
    G, banque = {}, []
    for k in vus:
        r = R[k]
        g = r['a'] - cv2.GaussianBlur(r['a'], (0, 0), sigmaX=.01, sigmaY=9, borderType=cv2.BORDER_REPLICATE)      # le long de l'axe seulement : le profil en travers est dans la teinte
        G[k] = .3 * np.tanh(g / np.maximum(r['F'] @ CLARTE - NOIR, 12)[..., None] / .3)                              # sans les trous noirs ni les éclats
        l, coeur = (G[k] @ CLARTE).astype(np.float32), cv2.erode(r['dans'].astype(np.uint8), np.ones((1, 7), np.uint8)) > 0
        marque = traits(l, r['dans']) * coeur
        plein = (r['w'] * r['dans']).sum(1) >= r['dans'].sum(1) * .97
        bon = np.convolve(plein, np.ones(B + 40), 'valid') > B + 38       # et sûr un peu au-delà : le flou en long n'y a rien pris de faux
        for y in np.nonzero(bon)[0][::6] + 20:
            banque.append((k, y, r['l'][y], r['nature'], *moyenne(r, y, y + B), *r['q'][y], np.log2(np.sqrt((moyenne(r, y, y + B, G[k] ** 2)).mean()) + 1e-3),
                           marque[y:y + B].max() / (1.48 * np.median(np.abs(l[y:y + B][coeur[y:y + B]])) + .008) if coeur[y:y + B].any() else 0))
    banque = np.array(banque, np.float32)
    neufs = 0
    rng = np.random.default_rng(11)
    dernier = np.full(len(banque), -99.0)
    for k in K:
        r = R[k]
        n, m, force = len(r['q']), r['m'], vigueur.get(k, vigueur_c.get(r['nature'], -3.5))
        out = np.zeros_like(r['F']); s2 = np.zeros((n, 1), np.float32)
        for y in range(-H, n, H):
            y0, y1 = max(y, 0), min(y + B, n)
            if r['w'][y0:y1].min() > .5:
                continue
            neufs += 1
            teinte = moyenne(r, y0, y1)
            x, z = r['q'][y0]
            loin = np.hypot(banque[:, 7] - x, banque[:, 8] - z)
            cout = np.abs(banque[:, 4:7] - teinte).mean(1) + 6 * np.abs(banque[:, 2] - r['l'][y0]) + 14 * (banque[:, 3] != r['nature']) + np.minimum(loin, 600) * .012 + rng.uniform(0, 5, len(banque)) \
                + 9 * np.abs(banque[:, 9] - force) + 40 * lisse(2.5, 5, banque[:, 10]) \
                + 60 * (neufs - dernier < 14)
            j = int(cout.argmin())
            dernier[np.abs(banque[:, 1] - banque[j, 1]) + 1e6 * (banque[:, 0] != banque[j, 0]) < B] = neufs
            ks, ys = int(banque[j, 0]), int(banque[j, 1])
            ms = R[ks]['m']
            col = np.arange(-m, m + 1)
            col = np.where(np.abs(col) > ms, np.sign(col) * (2 * ms - np.abs(col)), col)              # au-delà du bord connu : en miroir
            if rng.random() < .5: col = -col
            f = fen[y0 - y:y1 - y] * 2 ** np.clip(force - banque[j, 9], -2.5, .3)
            out[y0:y1] += G[ks][ys + y0 - y:ys + y1 - y][:, np.clip(col + ms, 0, 2 * ms)] * f[..., None]
            s2[y0:y1] += fen[y0 - y:y1 - y] ** 2
        T_ = r['F'] + out / np.sqrt(np.maximum(s2, 1e-6))[..., None] * np.maximum(r['F'] @ CLARTE - NOIR, 12)[..., None]
        g = cv2.GaussianBlur(cv2.dilate(1 - r['w'], rond(1)), (0, 0), 1.0)[..., None]
        r['neuf'] = r['a'] * (1 - g) + T_ * g
    return K, len(vus), len(banque)


def rubans(c):
    P = T.lire_pistes(c)
    R = atelier(derouler, [(c, q) for q in P])
    dire(c, 'bas-côtés prolongés sur %.0f %% de leur surface' % bas_cotes(c, R))
    K, vus, morceaux = completer(c, R)
    rng = np.random.default_rng(5)
    onde, touffe = (b[16:528, 16:528] / b[16:528, 16:528].std() for b in (flou(rng.normal(size=(544, 544)).astype(np.float32), s) for s in (4, 1.2)))      # le bord d'une piste n'est pas tiré au cordeau
    im = neuf(c, 'ruban20', (NN, NN, 3)); poids = neuf(c, 'chaussee20', (NN, NN)); ote = neuf(c, 'ote20', (NN, NN))
    def lu(I, a, b):
        I = I.astype(np.float32)
        return np.concatenate([cv2.remap(I, b[s:s + 30000].astype(np.float32)[None], a[s:s + 30000].astype(np.float32)[None], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[0]
                               for s in range(0, len(a), 30000)])
    arbres = {k: (cKDTree(R[k]['q']), R[k]['q'].min(0), R[k]['q'].max(0)) for k in K}
    for j in range(NN // TU):
        for i in range(NN // TU):
            d = monter(ouvrir(c, 'piste50'), i * TU, j * TU, TU, .5, 0.0)
            v, u = np.nonzero(d < 1.3)
            if not len(u):
                continue
            P = np.stack([(u + i * TU + .5) * PAS, (v + j * TU + .5) * PAS], 1)
            t = np.zeros((TU, TU, 3), np.float32); so = np.zeros((TU, TU), np.float32); po = np.zeros((TU, TU), np.float32); ot = np.zeros((TU, TU), np.float32)
            for k in K:                                                  # au carrefour, les pistes se fondent l'une dans l'autre : celle qui finit s'efface devant celle qui passe
                R_, (arbre, bas, haut) = R[k], arbres[k]
                g = R_['l'].max() / 2 + 1.3
                m = np.nonzero(((P > bas - g) & (P < haut + g)).all(1))[0]
                if not len(m):
                    continue
                r, z = arbre.query(P[m], distance_upper_bound=g)
                m, z = m[np.isfinite(r)], z[np.isfinite(r)]
                if not len(m):
                    continue
                e = P[m] - R_['q'][z]
                N = R_['N'][z]
                long = (e[:, 0] * N[:, 1] - e[:, 1] * N[:, 0]) / PAS
                a = z + long; b_ = (e * N).sum(1) / PAS + R_['m']
                y, x = v[m], u[m]
                l = R_['l'][z]
                ec = np.abs(b_ - R_['m']) * PAS - l / 2                         # au-delà du bord de la chaussée
                flotte = np.minimum(.22, .055 * l) * onde[y % 512, x % 512] + .13 * touffe[y % 512, x % 512]      # à la mesure de la piste : un sentier ne double pas de largeur en deux mètres
                bout = lisse(5, 1.5, np.maximum(-a, a - len(R_['q']) + 1))      # et au-delà du bout de la piste, en points : deux pistes bout à bout se recouvrent, sans fente
                p_ = (1 - lisse(-.45, .75, ec + flotte)) * bout
                w = p_ * (lisse(0, 3.5, np.minimum(a, len(R_['q']) - 1 - a) * PAS) + .01) + 1e-5
                t[y, x] += lu(R_['neuf'], a, b_) * w[:, None]; so[y, x] += w
                po[y, x] = np.maximum(po[y, x], p_)
                ot[y, x] += np.clip(lu(R_['ote'], a, b_), 0, 1) * (1 - lisse(.1, .5, ec)) * w
            so = np.maximum(so, 1e-9)
            J, I = slice(j * TU, (j + 1) * TU), slice(i * TU, (i + 1) * TU)
            im[J, I], poids[J, I], ote[J, I] = np.clip(t / so[..., None] + .5, 0, 255), 255 * po + .5, 255 * np.clip(ot / so, 0, 1) + .5
    n = sum(len(R[k]['q']) for k in K) * PAS / 1000
    dire(c, 'rubans : %d pistes, dont %d que l\'on voit, %.1f km déroulés, %d morceaux entiers' % (len(K), vus, n, morceaux),
         '; pris pour autre chose que la piste : %.1f %% de la chaussée' % (100 * (np.asarray(ote[::4, ::4]) > 128).sum() / max(1, (np.asarray(poids[::4, ::4]) > 200).sum())))


# ================================================================== la teinte de la photo de base
def etal_tuile(c, i, j):
    J, I = slice(j * TU, (j + 1) * TU), slice(i * TU, (i + 1) * TU)
    ouvrir(c, 'etal80', 'r+')[J.start // Q:J.stop // Q, I.start // Q:I.stop // Q] = reduire(T.etalonner(ouvrir(c, 'rvb20')[J, I]), Q)


def lire_base(c):
    """la photo de base livrée, entre 0 et 1"""
    from PIL import Image
    return np.asarray(Image.open(os.path.join(T.DST, '%s-photo.webp' % c)).convert('RGB')).astype(np.float32) / 255


def recalage(c):
    """de quoi multiplier la photo fine, mise en couleurs, pour que ses basses fréquences soient celles de la base : comparaison à photo égale, avant toute retouche"""
    neuf(c, 'etal80', (NQ, NQ, 3), np.float32)
    par_tuiles(etal_tuile, c)
    h = np.asarray(ouvrir(c, 'etal80'))
    b = cv2.resize(lire_base(c), (NQ, NQ), interpolation=cv2.INTER_LINEAR)
    m = 1 - np.clip(etendre(cv2.resize(ouvrir(c, 'tablier1')[:COTE, :COTE].astype(np.float32), (NQ, NQ), interpolation=cv2.INTER_LINEAR), 6), 0, 1)    # la base n'a plus ses ponts
    def rapport(s):
        w = np.maximum(flou(m, s / .8), 1e-3)[..., None]
        return (flou(b * m[..., None], s / .8) / w + .02) / (flou(h * m[..., None], s / .8) / w + .02)
    C = rapport(6.0)
    if c in EDITION:                                                    # là, la base vient d'un autre jour : seules les teintes de grande étendue se comparent
        z = np.zeros((NQ, NQ, 2), np.float32)                           # le coin nord-ouest, le coin sud-ouest
        for axe, u, v0, v1 in T.COUTURES[c]:
            if axe == 'x' and v0 == 0: z[:int(v1 / .8), :int(u / .8), 0] = 1
            if axe == 'z': z[int(u / .8):, :int(v1 / .8), 1] = 1
        z = flou(z, 15 / .8)
        nord, z = z[..., :1], z.sum(-1, keepdims=True)
        C = C * (1 - z) + rapport(30.0) * z
        garder(c, 'clairs80', (C * (1 - nord) + .93 * nord).astype(np.float32))      # au nord-ouest, ce jour-là, la forêt était plus claire que d'habitude, mais pas les pistes
    C = np.clip(C, .6, 1.8)
    garder(c, 'recalage80', C.astype(np.float32))
    dire(c, 'recalage : rapport à la base', np.round(C.mean((0, 1)), 3), 'de', np.round(np.quantile(C, .01, (0, 1)), 2), 'à', np.round(np.quantile(C, .99, (0, 1)), 2))


# ================================================================== composition


SOUS_BOIS = np.float32([[.10, .11, .14], [.20, .21, .25]])                # de combien la litière assombrit le sol, par couleur : sous un arbre seul, au milieu d'un fourré
LITIERE = (.55, .6)                                                      # dans le maquis : la clarté de la litière, face à celle du sol nu ; et ce qu'elle prend de la cime


def grain(c, besoin, x, y, n):
    """le grain du sol, morceau par morceau (9,6 m, à moitié recouverts), pris dans la banque ; la grille des morceaux est celle de la carte, les tuiles se raccordent donc au point près"""
    B, H = 48, 24
    fen = np.outer(*[np.hanning(B + 1)[:-1].astype(np.float32)] * 2)
    photo, bas, source, gain = (ouvrir(c, k) for k in ('rvb20', 'bas80', 'source24', 'gain24'))
    out, s2 = np.zeros((n, n, 3), np.float32), np.zeros((n, n), np.float32)
    voulu = cv2.integral(besoin.astype(np.uint8))                       # rien à faire là où la photo reste
    for gy in range((y // H - 1) * H, y + n, H):
        for gx in range((x // H - 1) * H, x + n, H):
            u0, v0 = gx - x, gy - y
            a0, a1, b0, b1 = max(v0, 0), min(v0 + B, n), max(u0, 0), min(u0 + B, n)
            if a1 <= a0 or b1 <= b0 or voulu[a1, b1] - voulu[a0, b1] - voulu[a1, b0] + voulu[a0, b0] == 0:
                continue
            j, i = min(max(gy // H + 1, 0), len(source) - 1), min(max(gx // H + 1, 0), len(source) - 1)
            sx, sy = source[j, i]
            t = cv2.resize(decoupe(bas, int(sx) - 4, int(sy) - 4, B + 8, Q).astype(np.float32), (B + 8, B + 8), interpolation=cv2.INTER_LINEAR)[4:-4, 4:-4]
            h = photo[sy:sy + B, sx:sx + B] - t
            l = np.abs(h @ CLARTE)
            l /= max(3.2 * float(np.sqrt((l * l).mean())), 6)              # ni éclat blanc ni trou noir
            h *= (gain[j, i] * np.tanh(l) / np.maximum(l, 1e-3))[..., None]
            k = np.s_[a0 - v0:a1 - v0, b0 - u0:b1 - u0]
            f = fen[k]
            out[a0:a1, b0:b1] += h[k] * f[..., None]
            s2[a0:a1, b0:b1] += f * f
    return out / np.sqrt(np.maximum(s2, 1e-4))[..., None]


def sous_un_pont(c, r, sol, M, pont, x, y, n):
    """sous un pont : la rive, faite comme le reste du sol ; l'eau, sa teinte prolongée de l'amont à l'aval et ses rides prises juste à côté"""
    eau = lisse(.35, .65, monter(flou(T.lire(c, 'mouille', 'r').astype(np.float32), 1.0), x, y, n, 1.0, 0.0))
    w = ((etendre(np.maximum(M, pont), 5) < .02) & (eau > .9)).astype(np.float32)
    grand = lambda v: cv2.resize(v, (n, n), interpolation=cv2.INTER_LINEAR)                            # noqa: E731
    W = reduire(w, Q)
    e = grand(tirer(reduire(r * w[..., None], Q) / np.maximum(W, 1e-3)[..., None], W))
    v = flou_large(w, 6)
    rides = (r - flou_large(r * w[..., None], 6) / np.maximum(v, .02)[..., None]) * w[..., None]
    vide = ((etendre(pont, 9) > .05) & (eau > .05)).astype(np.float32)
    glisse = lambda t, o, q=1: cv2.warpAffine(t, np.float32([[1, 0, o[0] / q], [0, 1, o[1] / q]]), t.shape[1::-1], flags=cv2.INTER_NEAREST | cv2.WARP_INVERSE_MAP, borderValue=0)      # noqa: E731
    essais = [(int(4 * round(d * np.cos(t) / 4)), int(4 * round(d * np.sin(t) / 4))) for d in range(60, 200, 12) for t in np.arange(0, 2 * np.pi, np.pi / 12)]
    for _ in range(3):
        V = reduire(vide, Q)
        if V.sum() < 1:
            break
        o = max(essais, key=lambda o: float((glisse(W, o, Q) * V).sum()))
        g = glisse(w, o) * vide
        e += glisse(rides, o) * g[..., None]
        vide = vide * (1 - g)
    return r + (sol + (e - sol) * eau[..., None] - r) * np.minimum(M, flou(etendre(pont, 2), 1.5))[..., None]


def composer_tuile(c, i, j, sortie='hd20'):
    x, y, n, a, _ = tuile_brute(c, i, j)
    u = lambda k: decoupe(ouvrir(c, k), x, y, n).astype(np.float32) / 255              # noqa: E731
    g80 = lambda k: cv2.resize(decoupe(ouvrir(c, k), x, y, n, Q).astype(np.float32), (n, n), interpolation=cv2.INTER_LINEAR)      # noqa: E731
    ombre, trou, objet, chaussee, ote = (u(k) for k in ('ombre20', 'trou20', 'objet20', 'chaussee20', 'ote20'))
    dedans = 1 - lisse(20, 45, monter(ouvrir(c, 'dehors2'), x, y, n, 2.0, 0.0))
    vue, pont, clair = g80('large80'), tablier(c, x, y, n), g80('clair80') / 255
    # la teinte éclairée du lieu, arbres compris
    w = (1 - ombre) * (1 - objet) * (1 - pont)
    lit = flou_large(w, 15)
    W = reduire(w, Q)
    loin = tirer(reduire(a * w[..., None], Q) / np.maximum(W, 1e-3)[..., None], np.where(W > .1, W, 0))                       # au cœur d'une grande ombre : la teinte de ses bords
    loin = cv2.resize(loin, (n, n), interpolation=cv2.INTER_LINEAR)
    moy = loin + (flou_large(a * w[..., None], 15) / np.maximum(lit, .02)[..., None] - loin) * lisse(.02, .1, lit)[..., None]
    M = np.maximum.reduce([trou * clair[..., 0], ombre * (1 - trou) * clair[..., 1], objet, np.maximum.reduce([trou, ombre, ote]) * chaussee * dedans])
    M = flou(np.clip(etendre(np.maximum(M, pont), 2) * 1.2, 0, 1), 1.5)[..., None]
    # le sol refait : teinte des clairières voisines, tirée vers celle du lieu quand on n'en voit que des bribes ; grain ; piste
    peu = (1 - lisse(.05, .25, vue)) * lisse(.02, .1, lit) * (1 - flou_large(etendre(pont, 15), 15))
    fond = g80('fond80b')
    tapis = LITIERE[1] * flou(trou, 1.5) * clair[..., 2]
    semis = grain(c, etendre(np.maximum(M[..., 0], tapis), 12) > .003, x, y, n) * (g80('force80') / 255 * 1.15)[..., None]
    l = np.maximum(fond @ CLARTE - NOIR, 1)                                # une cour claire au milieu d'un pré est lisse : le grain du pré y ferait des taches
    semis *= (1 - .7 * lisse(1.15, 1.5, l / flou_large(l, 25)))[..., None]
    neuf_ = fond + (moy - fond) * peu[..., None] * .7 + semis
    cime = np.clip(g80('cime80') / 255, 0, 1) * (1 - np.maximum(objet, pont))
    dense = lisse(.22, .62, flou_large(cime, 35))[..., None]              # sous un houppier : feuilles et aiguilles tombées, d'autant plus que les arbres se touchent
    litiere = flou(np.clip(trou - objet - pont, 0, 1), 5)[..., None] * SOUS_BOIS[0] * (1 - dense) + flou(cime, 7)[..., None] * SOUS_BOIS[1] * dense
    neuf_ = NOIR + (neuf_ - NOIR) * (1 - litiere)
    # entre des arbres qui s'en vont, des bribes d'herbe d'ombre, trop vertes et aux bords francs, resteraient en îlots : elles partent aussi ; pas la pierre ni le muret, plus clairs
    seul = lisse(.5, .8, flou_large(M[..., 0], 13)) * (1 - lisse(1.05, 1.35, flou(np.maximum(a @ CLARTE - NOIR, 0), 1.5) / np.maximum(fond @ CLARTE - NOIR, 4))) * (1 - flou(chaussee, 2))
    M = np.maximum(M, flou(seul, 2)[..., None])
    neuf_ += (decoupe(ouvrir(c, 'ruban20'), x, y, n).astype(np.float32) - neuf_) * chaussee[..., None]
    # l'ombre qui reste (sous-bois fermé, maquis, jardins hors limite) : relevée dans la teinte de ce qui l'entoure, sans changer la clarté moyenne du lieu
    l = np.maximum(a @ CLARTE - NOIR, 1) / np.maximum(moy @ CLARTE - NOIR, 4)
    voile = np.maximum(ombre, flou(etendre(ombre, 3), .8) * (1 - lisse(.25, .7, l))) * .9                # jusqu'aux derniers points sombres qui la touchent : sinon, un liseré bleu
    doux = a + (NOIR + (moy - NOIR) * (.4 + .6 * np.minimum(l, 2) ** .7)[..., None] - a) * voile[..., None]
    # un caillou clair au milieu d'une ombre n'en fait pas partie, mais il en a pris le bleu : l'ombre partie, ce serait un point bleu. Il prend la teinte du sol au soleil
    b_ = a[..., 2] - a[..., 0]
    bleu = lisse(0, 12, b_) * (1 - lisse(35, 60, b_)) * (1 - lisse(3, 10, a[..., 1] - np.maximum(a[..., 0], a[..., 2]))) * lisse(1.1, 1.6, l) * (1 - voile)
    bleu *= flou(etendre(np.maximum(ombre, trou * clair[..., 2]), 8), 3) * lisse(.7, 1, (a @ CLARTE - NOIR) / np.maximum(fond @ CLARTE - NOIR, 4))
    pierre = (fond + (fond @ CLARTE)[..., None]) / 2 - NOIR
    doux += (NOIR + pierre * (np.maximum(a @ CLARTE - NOIR, 1) / np.maximum(pierre @ CLARTE, 4))[..., None] - doux) * bleu[..., None]
    clarte = lambda t: flou_large(np.maximum(t @ CLARTE - NOIR, 1), 40, 8)              # noqa: E731
    doux = NOIR + (doux - NOIR) * (clarte(a) / clarte(a + (doux - a) * (1 - M)))[..., None]              # les ombres refaites, elles, ne se compensent pas : le sol à côté garde sa clarté
    # dans le maquis bas, l'arbre qui dépasse reste à sa place, mais sa cime devient ce qu'elle cache : une litière sombre, où l'on devine encore la photo
    litiere = NOIR + (fond * .6 + (fond @ CLARTE)[..., None] * .4 + semis * .8 - NOIR) * LITIERE[0] + (doux - flou_large(doux, 8)) * .45
    doux += (litiere - doux) * tapis[..., None]
    r = doux * (1 - M) + neuf_ * M
    def fin(v):
        v, C = T.etalonner(np.clip(v, 0, 255)), g80('recalage80')
        if c in EDITION:
            C += (g80('clairs80') - C) * lisse(.5, .75, flou(v, 3) @ CLARTE)[..., None]
        return v * C
    r = fin(r)
    if pont.any():
        r = sous_un_pont(c, r, fin(neuf_), M[..., 0], pont, x, y, n)
    k = slice(MG, MG + TU)
    J, I = slice(j * TU, (j + 1) * TU), slice(i * TU, (i + 1) * TU)
    ouvrir(c, sortie, 'r+')[J, I] = (np.clip(r[k, k], 0, 1) * 255 + .5).astype(np.uint8)
    ouvrir(c, 'refait20', 'r+')[J, I] = (np.clip(M[k, k, 0], 0, 1) * 255 + .5).astype(np.uint8)


def raccord(c):
    """de quoi multiplier la photo finie, à une quinzaine de mètres à la ronde, pour retrouver la clarté de la base, arbres effacés compris : tout le chemin pour photo80, la moitié
    pour photo40, sauf là où photo20 manque : photo40 y prend le relais au ras du sol, et le bord ne doit pas se voir. L'ombre des arbres bleuit la base : on n'en suit la couleur
    que d'un tiers, sans quoi les routes et les cailloux bleuiraient au loin"""
    h, b = ouvrir(c, 'hd20'), cv2.resize(lire_base(c), (NQ, NQ), interpolation=cv2.INTER_LINEAR)
    h = np.concatenate([reduire(np.array(h[j:j + 640]).astype(np.float32), Q) for j in range(0, NN, 640)]) / 255
    r = np.clip((flou(b, 16 / .8) + .02) / (flou(h, 16 / .8) + .02), .6, 1.6)
    l = (r @ CLARTE)[..., None]
    r = l * (r / l) ** .3
    garder(c, 'raccord80', r)
    la = np.kron([[interet(c, 'photo20', i, j) is not None for i in range(50)] for j in range(50)], np.ones((64, 64)))
    garder(c, 'raccord40', r ** (.5 * lisse(2, 30, ndimage.distance_transform_edt(la) * PAS * Q))[..., None])


def composer(c):
    recalage(c)
    neuf(c, 'hd20', (NN, NN, 3)); neuf(c, 'refait20', (NN, NN))
    par_tuiles(composer_tuile, c)
    dire(c, 'composer : %.1f %% de la carte refaits' % (100 * (np.asarray(ouvrir(c, 'refait20')[::4, ::4]) > 128).mean()))


# ================================================================== compression
"""
Chaque carreau de 256 points est une image à part, que le jeu charge seule. La qualité se dose carreau par carreau : on pèse chacun à quelques qualités, on mesure l'erreur que
l'œil verrait (il en pardonne plus dans un fouillis de pierres que sur un aplat, et moins quand tout un bloc change de teinte), on la compte plus cher près des pistes, et chaque
octet va là où il rapporte le plus. Dans un carreau aussi, les aplats sont mieux servis que les fouillis (sns_strength) : à poids égal, un cinquième d'erreur en moins, mesuré.
"""
POIDS = 12.95e6                                                          # le contrat dit 13 Mo au plus par carte, en-tête compris
QUALITES = (18, 24, 30, 36, 42, 50, 60, 73, 86)                          # la plus basse : loin des pistes seulement. En dessous, la pierraille devient une bouillie
CODEUR = dict(use_sharp_yuv=1, method=6, sns_strength=65, segments=4, filter_strength=50)
MOSAIQUES = {'photo20': (1, 50, 1.0, 0), 'photo40': (2, 25, 1.2, 1), 'photo80': (4, 13, 2.8, 3)}      # réduction, carreaux par côté, prix d'une erreur, qualité la plus basse
MARCHE, SEUIL = 60.0, .8                                                 # prix d'une marche entre deux carreaux voisins ; à partir d'où elle compte (1 : on commence à la voir)
MASQUE = .75                                                             # l'œil pardonne plus dans un fouillis : 0, pas du tout ; 1, autant que le fouillis est fort
PRES = (8, 1)                                                            # là où passe une piste ou une mission (à moins de 8 m), photo20 ne descend pas sous cette qualité-là
# Là où les missions quittent les pistes (d'après les tracés de js/sim/quad-missions.js), en mètres depuis le coin nord-ouest : on y franchit au pas, les yeux sur le sol. Comptés comme
# des pistes. Une mission qui bouge de vingt mètres n'y change rien ; une nouvelle, loin des pistes, est à ajouter ici, puis : raccord, peser, juger, ecrire.
PASSAGES = {
    'barnabe': [[(1401, 1224), (1424, 1226), (1455, 1263), (1454, 1276), (1429, 1298), (1427, 1307), (1447, 1363), (1444, 1399)],     # premiers tours de roue
                [(1705, 1885), (1704, 1873), (1712, 1862), (1744, 1858), (1760, 1866)], [(1548, 1427), (1544, 1451), (1541, 1475), (1538, 1490), (1540, 1502), (1548, 1514)],        # les quatre roues ; la gamme courte
                [(421, 1290), (412, 1224)], [(747, 1592), (763, 1528), (732, 1514)],                                                  # les ponts croisés ; le lapiaz
                [(2176, 374), (2158, 362), (2154, 352), (2156, 286), (2147, 271), (2165, 232)],                                       # l'escalier
                [(376, 2078), (370, 2050), (392, 2008), (396, 1932), (392, 1924)], [(1437, 1467), (1401, 1459), (1376, 1476), (1397, 1532)],     # le berger ; les zones de trial
                [(734, 1284), (692, 1286), (702, 1322), (712, 1331)], [(2051, 678), (2074, 664), (2063, 643), (2048, 646), (2049, 630), (2081, 634), (2090, 650), (2090, 666), (2072, 684), (2056, 690)],
                [(543, 1582), (559, 1609)], [(260, 2399), (286, 2416)]],                                                              # deux vrais franchissements, encore sans mission
    'esterel': [[(1658, 1248), (1692, 1256)], [(1553, 2179), (1576, 2171), (1573, 2161)]],                             # le pierrier rouge ; une zone de trial
    'esteron': [[(2470, 1885), (2443, 1820), (2356, 1764), (2312, 1691), (2282, 1601), (2290, 1562), (2244, 1495), (2203, 1413), (2121, 1374), (2074, 1332), (2062, 1256), (2007, 1167),
                 (1937, 1093), (1861, 1006), (1800, 915)], [(2433, 1791), (2394, 1784), (2360, 1726), (2326, 1684)], [(600, 520), (650, 501)]]}     # le lit, à la remontée ; un dépannage
AU_PAS = 3                                                               # un carreau que traverse un tel passage compte triple
PORTEE = {'barnabe': 30, 'esterel': 30}                                  # à plus de 30 m d'une piste, pas de photo20 (l'Estéron la garde : on y roule dans tout le lit de la rivière)
RELAIS = 1.6                                                             # une erreur de photo40, agrandie, en vaut 1,6 de photo20 : mesuré
RACCORD = {'photo40': 'raccord40', 'photo80': 'raccord80'}


def ouvrir_webp(o):
    from PIL import Image
    return np.asarray(Image.open(io.BytesIO(o)).convert('RGB'))


def carreau(c, nom, i, j):
    """256 x 256 points de la photo finie ; au-delà du bord de la carte, le dernier point est répété"""
    q = MOSAIQUES[nom][0]
    a = decoupe(ouvrir(c, 'hd20'), i * 256 * q, j * 256 * q, 256 * q)
    if q == 1:
        return a
    k = cv2.resize(decoupe(ouvrir(c, RACCORD[nom]), i * 256 * q, j * 256 * q, 256 * q, Q), (256, 256), interpolation=cv2.INTER_LINEAR)
    return np.clip(reduire(a.astype(np.float32), q) * k + .5, 0, 255).astype(np.uint8)


def en_ycc(a): return a.astype(np.float32) @ np.float32([[.299, -.169, .5], [.587, -.331, -.419], [.114, .5, -.081]])


@functools.lru_cache(2)
def eloignement(c):
    """en mètres, par cases de 4 m : la distance à la piste la plus proche, ou au passage de mission ; et la distance au passage de mission"""
    n = COTE // 4
    m = np.ones((n, n), np.uint8)
    for l in PASSAGES[c]:
        cv2.polylines(m, [np.int32(l) // 4], False, 0)
    p = (np.asarray(ouvrir(c, 'piste50'))[:8 * n, :8 * n].reshape(n, 8, n, 8).min((1, 3)) > 0).astype(np.uint8)
    return tuple(4 * np.minimum(cv2.distanceTransform(v, cv2.DIST_L2, 5), n) for v in (m & p, m))


def regard(c, nom, i, j):
    """ce qu'un carreau rapporte : plus près des pistes, presque rien où l'on ne va pas ; sa distance à la plus proche ; et si l'on y verra le sol de près : pas sous la forêt fermée,
    ni trop loin hors de la limite"""
    q = MOSAIQUES[nom][0]
    l = 256 * q * PAS
    x0, z0 = i * l, j * l
    ici = lambda k, pas: np.asarray(ouvrir(c, k)[int(z0 / pas):max(int(min(z0 + l, COTE) / pas), int(z0 / pas) + 1), int(x0 / pas):max(int(min(x0 + l, COTE) / pas), int(x0 / pas) + 1)],
                                    np.float32)                          # noqa: E731
    piste, hors, ferme = ici('piste50', .5), ici('dehors2', 2), float((ici('masse80', .8) > 128).mean())
    n = [int(np.clip(v / 4, 0, COTE // 4 - 1)) for v in (z0, z0 + l, x0, x0 + l)]
    d, pas = (v[n[0]:n[1] + 1, n[2]:n[3] + 1] for v in eloignement(c))
    w = .3 + .7 * float(np.exp(-d / 45).mean())                          # ce que l'on voit sans cesse, depuis la piste
    if pas.min() < 12:                                                   # une mission s'y joue au pas : trois fois plus longtemps sous les yeux
        w *= AU_PAS
    return MOSAIQUES[nom][2] * w * (1 - .45 * ferme) * (.35 + .65 * float((hors < 30).mean())), float(d.min()), bool(hors.min() <= 60 and (ferme <= .9 or piste.min() <= 4))


def interet(c, nom, i, j):
    """ce qu'un carreau rapporte, et sa distance à la piste la plus proche. None : pas de carreau.
    Depuis une piste, à plus de 30 m, l'œil au ras du sol ne distingue plus 20 cm de 40. Et dans la pierraille, au même poids, photo40 bien codée vaut mieux que photo20 mal codée : tout
    donner aux abords des pistes et à photo40 ôte à Saint-Barnabé un quart de l'erreur sur les pistes, et un sixième loin d'elles. Là où photo20 s'arrête, photo40 se voit de près : son
    erreur y compte d'autant plus."""
    w, d, sol = regard(c, nom, i, j)
    loin = PORTEE.get(c, COTE)
    if nom == 'photo20' and not (sol and d <= loin):
        return None
    if nom == 'photo40' and loin < COTE:
        w += RELAIS * sum(v for v, e, s in (regard(c, 'photo20', x, y) for y in (2 * j, 2 * j + 1) for x in (2 * i, 2 * i + 1)) if s and e > loin)
    return w, d


def coder(c, nom, i, j):
    if interet(c, nom, i, j) is None:
        return None
    a = np.ascontiguousarray(carreau(c, nom, i, j))
    return [webp(a, q, **CODEUR) for q in QUALITES]


def peser(c):
    """chaque carreau à toutes les qualités : c'est long, et cela ne dépend pas de la façon de partager"""
    T_ = [(c, nom, i, j) for nom, (_, n, _, _) in MOSAIQUES.items() for j in range(n) for i in range(n)]
    with open(f_(c, 'codes', 'pkl'), 'wb') as f:
        pickle.dump({t[1:]: v for t, v in zip(T_, atelier(coder, T_)) if v is not None}, f, protocol=4)


def bords(v, k): return v[:k], v[-k:], v[:, :k].swapaxes(0, 1), v[:, -k:].swapaxes(0, 1)       # les k rangées le long des quatre bords : haut, bas, gauche, droite


def grain_au_bord(b, k):
    """ce qui varie d'un point à l'autre le long d'un bord, par morceaux de k points"""
    return ((b - cv2.blur(b, (33, 1), borderType=cv2.BORDER_REFLECT)) ** 2).mean(0).reshape(-1, k).mean(1) ** .5


def juger_carreau(c, nom, i, j, codes):
    """Ce que l'on voit de chaque qualité : l'erreur ; et le long des quatre bords, la dérive de la teinte (par 64 et par 16 points), le grain gardé, qui la cache, et le grain perdu,
    le gros (les cailloux) et le fin (l'herbe). Il se mesure sur l'image décodée : à basse qualité un pré n'en a plus, et la moindre marche s'y voit."""
    y = en_ycc(carreau(c, nom, i, j))
    m = cv2.blur(y[..., 0], (9, 9))
    masque = 30 ** (1 - MASQUE) * (30 + np.maximum(cv2.blur(y[..., 0] ** 2, (9, 9)) - m * m, 0)) ** MASQUE
    par = lambda b: np.concatenate([b.reshape(-1, k, 3).mean(1) for k in (64, 16)])             # noqa: E731
    def grains(v):
        f = (v[..., 0] - cv2.blur(v[..., 0], (5, 5), borderType=cv2.BORDER_REFLECT)) ** 2
        return np.stack([[grain_au_bord(b, 64) for b in bords(v[..., 0], 16)], [b.mean(0).reshape(-1, 64).mean(1) ** .5 for b in bords(f, 24)]])
    E, B, G, F, brut = [], [], [], [], grains(y)
    for o in codes:
        d = en_ycc(ouvrir_webp(o))
        e = d - y
        E.append(float((e ** 2 @ np.float32([1, .5, .5]) / masque).mean() + 4 * ((reduire(e, 8) ** 2).sum(-1) / reduire(masque, 8)).mean()))
        B.append(np.stack([par(b.mean(0)) for b in bords(e, 4)]))
        G.append(np.stack([np.concatenate([grain_au_bord(b, k) for k in (64, 16)]) for b in bords(d[..., 0], 8)]))
        F.append(np.concatenate([grains(d), grains(d) - brut]))
    return interet(c, nom, i, j), E, np.array(B, np.float32), np.array(G, np.float32), np.array(F, np.float32), [len(o) for o in codes]


def juger(c):
    with open(f_(c, 'codes', 'pkl'), 'rb') as f:
        L = pickle.load(f)
    cle = list(L)
    with open(f_(c, 'juge', 'pkl'), 'wb') as f:
        pickle.dump((cle, atelier(juger_carreau, [(c, *k, L[k]) for k in cle])), f, protocol=4)


def marches(b1, b2, g1, g2, f1, f2):
    """Ce que l'on verrait entre deux carreaux voisins, à toutes leurs qualités ; 1 : on commence à voir le bord. Deux défauts : la teinte qui saute (un niveau et demi sur douze mètres
    suffit, sur un aplat), et un carreau net contre un carreau flou : ce que l'un a perdu de son grain et pas l'autre, le gros puis le fin."""
    e = (np.abs(b1[:, None] - b2[None]) * np.float32([1, .7, .7])).max(-1)
    g = (g1[:, None] + g2[None]) / 2
    perdu = np.abs(f1[:, None, 2:] - f2[None, :, 2:])
    gros = perdu[:, :, 0] / (.5 + .175 * np.maximum(f1[:, None, 0], f2[None, :, 0]))
    fin = perdu[:, :, 1] / (.5 + .06 * (f1[:1, None, 1] - f1[:1, None, 3] + f2[None, :1, 1] - f2[None, :1, 3]))
    return np.max([(e[..., :4] / (1 + .15 * g[..., :4])).max(-1), (e[..., 4:] / (2 + .3 * g[..., 4:])).max(-1), gros.max(-1), fin.max(-1)], 0)


def partager(O, E, paires, D, prix, pair, but):
    """Une qualité par carreau : le moins d'erreur pour ce poids. Deux carreaux codés à part ne tombent pas tout à fait sur la même teinte à leur bord commun : dans les cailloux rien ne se
    voit, mais sur un aplat une marche d'un niveau et demi sur douze mètres dessine le carreau. Elle compte donc comme une erreur, et le poids reste un plafond.
    D : marche au bord de chaque paire, à toutes les qualités, 1 là où elle commence à se voir ; pair : le damier, où l'on règle les blancs puis les noirs."""
    R, tous = len(O), np.arange(len(O))
    M = MARCHE * prix[:, None, None] * np.clip(D - SEUIL, 0, 3) ** 3
    g, d = paires.T
    def poids(n): return O[tous, n].sum()
    def cout(n): return E[tous, n].sum() + M[np.arange(len(g)), n[g], n[d]].sum()
    def seul(n):                                                         # ce que coûte chaque qualité de chaque carreau, ses voisins ne bougeant pas
        u = E.copy()
        np.add.at(u, g, M[np.arange(len(g)), :, n[d]]); np.add.at(u, d, M[np.arange(len(g)), n[g], :])
        return u
    def descendre(l, n):
        for _ in range(30):
            avant = n
            for coul in (0, 1):
                n = np.where(pair == coul, (seul(n) + l * O).argmin(1), n)
            if (n == avant).all():
                break
        return n
    bon = None
    for depart in (np.zeros(R, int), np.full(R, O.shape[1] - 1)):
        u, v = 1e-9, 1e-2                                                # le prix de l'octet, par dichotomie
        for _ in range(36):
            l = (u * v) ** .5
            n = descendre(l, depart)
            if poids(n) > but:
                u = l
            else:
                v = l
                if bon is None or cout(n) < cout(bon):
                    bon = n
    n, reste = bon.copy(), but - poids(bon)                              # ce qui reste du plafond va aux carreaux qui y gagnent le plus par octet
    for _ in range(4 * R):
        u = seul(n)
        gain, prise = u[tous, n][:, None] - u, O - O[tous, n][:, None]
        t = np.where((prise > 0) & (prise <= reste), gain / np.maximum(prise, 1), 0)
        r, q = np.unravel_index(t.argmax(), t.shape)
        if t[r, q] <= 0:
            break
        reste -= prise[r, q]; n[r] = q
    return n


def ecrire(c):
    with open(f_(c, 'codes', 'pkl'), 'rb') as f:
        L = pickle.load(f)
    with open(f_(c, 'juge', 'pkl'), 'rb') as f:
        cle, J = pickle.load(f)
    V, E, B, G, F, O = (np.array(v) for v in zip(*J))
    W, pres = V.T
    rang = {k: r for r, k in enumerate(cle)}
    bas = np.array([PRES[1] if k[0] == 'photo20' and d < PRES[0] else MOSAIQUES[k[0]][3] for k, d in zip(cle, pres)])
    E = np.where(np.arange(len(QUALITES)) < bas[:, None], 1e9, E * W[:, None])
    paires, D = [], []
    for (nom, i, j), r in rang.items():
        for v, x, y in ((rang.get((nom, i + 1, j)), 3, 2), (rang.get((nom, i, j + 1)), 1, 0)):
            if v is not None:
                paires.append((r, v)); D.append(marches(B[r][:, x], B[v][:, y], G[r][:, x], G[v][:, y], F[r][:, :, x], F[v][:, :, y]))
    paires, D = np.array(paires), np.array(D)
    n = partager(O.astype(float), E, paires, D, W[paires].mean(1), np.array([(i + j) % 2 for _, i, j in cle]), POIDS)
    X = CARTES[c]
    P = Paquet(auteur='IGN, BD ORTHO et BD ORTHO IRC, Licence Ouverte 2.0', carte=c)
    choix = {k: L[k][q] for k, q in zip(cle, n)}
    for nom, (q, m, _, _) in MOSAIQUES.items():
        P.mosaique(nom, lambda i, j: choix.get((nom, i, j)), pas=PAS * q, cote=256, nx=m, ny=m, x0=X['x0'], z0=X['z0'])
        z = [(QUALITES[g], len(choix[k])) for k, g in zip(cle, n) if k[0] == nom]
        dire(c, nom, ': %d carreaux sur %d, %.2f Mo, qualité médiane %d (de %d à %d)' % (len(z), m * m, sum(o for _, o in z) / 1e6, np.median([q for q, _ in z]), min(z)[0], max(z)[0]))
    p = os.path.join(SORTIE, '%s-photo-hd.bin' % c)
    os.makedirs(SORTIE, exist_ok=True)
    P.ecrire(p)
    t = os.path.getsize(p)
    if t > 13e6:
        raise SystemExit('%s : %.2f Mo, plus que les 13 du contrat' % (p, t / 1e6))
    d = D[np.arange(len(D)), n[paires[:, 0]], n[paires[:, 1]]]
    dire(c, 'écrit :', p, '%.2f Mo ; marches entre carreaux voisins, 1 là où elles se verraient : 90 %% %.2f, 99 %% %.2f, pire %.2f' % (t / 1e6, *np.percentile(d, [90, 99, 100])))


# ================================================================== contrôle, d'après le fichier livré
def relire(c, nom, chemin=None):
    """une mosaïque recollée, et la carte de ses carreaux ; sans carreau : zéro"""
    fiche, o = lire_paquet(chemin or os.path.join(SORTIE, '%s-photo-hd.bin' % c))
    m = fiche['mosaiques'][nom]
    n, k, la = m['nx'], m['cote'], np.zeros((m['ny'], m['nx']), bool)
    a, d = np.zeros((m['ny'] * k, n * k, 3), np.uint8), m['debut']
    for r, p in enumerate(m['poids']):
        if p:
            j, i = divmod(r, n)
            a[j * k:(j + 1) * k, i * k:(i + 1) * k] = ouvrir_webp(bytes(o[d:d + p])); la[j, i] = True
            d += p
    return a, la


def controler(c):
    p = os.path.join(SORTIE, '%s-photo-hd.bin' % c)
    dire(c, 'contrôle : %.2f Mo' % (os.path.getsize(p) / 1e6))
    base = lire_base(c) * 255
    refait = reduire(np.asarray(ouvrir(c, 'refait20')).astype(np.float32) / 255, 64)                       # part retouchée, par cases de 12,8 m
    for nom, (q, _, _, _) in MOSAIQUES.items():
        a, la = relire(c, nom)
        # bords : l'écart entre deux colonnes voisines, de part et d'autre d'un bord de carreau, et partout ailleurs
        l = a @ CLARTE
        dx, dy = np.abs(np.diff(l, axis=1)), np.abs(np.diff(l, axis=0))
        plein = np.kron(la, np.ones((256, 256), bool))
        b = lambda d, m, s: (float(d[:, 255::256][m[:, 255::256]].mean()), float(np.delete(d, np.s_[255::256], 1)[np.delete(m, np.s_[255::256], 1)].mean())) if s else None      # noqa: E731
        bx, ix = b(dx, plein[:, :-1] & plein[:, 1:], 1)
        by, iy = b(dy.T, (plein[:-1] & plein[1:]).T, 1)
        n = min(len(a), NN // q)
        r = reduire(a[:n, :n].astype(np.float32), 64 // q)
        B = cv2.resize(base, (r.shape[1],) * 2, interpolation=cv2.INTER_AREA)
        ok = reduire(plein[:n, :n].astype(np.float32), 64 // q) > .99
        e, f = np.abs(r - B).mean(-1), refait[:len(r), :len(r)] < .01
        dire('   %s : %d carreaux ; écart entre points voisins, au bord des carreaux %.2f et %.2f, ailleurs %.2f et %.2f ; écart à la base par cases de 12,8 m, sol non retouché : %.1f (95 %% : %.1f), partout : %.1f'
             % (nom, la.sum(), bx, by, ix, iy, e[ok & f].mean(), np.quantile(e[ok & f], .95), e[ok].mean()))


SORTIE = os.environ.get('SORTIE') or T.DST
ETAPES = [assembler, champs, fils, caler, masques, teintes, rubans, composer, raccord, peser, juger, ecrire, controler]


def principal():
    cv2.setNumThreads(FILS)
    mots = sys.argv[1:]
    cartes = [m for m in mots if m in CARTES] or list(CARTES)
    noms = [m for m in mots if m not in CARTES]
    os.makedirs(ETAPES_, exist_ok=True)
    for c in cartes:
        for e in ETAPES:
            if noms and e.__name__ not in noms:
                continue
            t = time.time()
            e(c)
            dire('   %s %s : %d s' % (c, e.__name__, time.time() - t))


if __name__ == '__main__':
    principal()
