#!/usr/bin/env python3
"""Crampons : les matières des maisons, data/quad/matieres/maisons-hd.bin (format GGT1, § 3.4 de docs/JEU-QUAD.md).

    ATELIER=/chemin/de/travail python3 -I outils/quad/maisons.py <étape>…       étapes, dans l’ordre : telecharger, fabriquer, paquet, planches, controle (ou « tout »)
    … fabriquer tuiles bois        quelques couches seulement ;  … apercu crepi : la planche d’avant l’encodage ;  … paquet 60 : qualité d’essai (98 pour livrer)

Python de l’atelier (numpy, scipy, scikit-image, opencv, requests, astc-encoder-py). ATELIER : dossier de travail (défaut : ../atelier/maisons à côté du dépôt). Cinq minutes en tout ; finir par
outils/quad/table.py (poids et empreintes de quad.json).

Cinq couches, dans cet ordre : crepi, crepi-vieux, pierre, tuiles, bois. Deux tableaux ASTC : « couleur » (rvb sRVB, hauteur dans l’alpha) en 512², « relief » (normale x, normale y, rugosité,
creux) en 1 024². Normale = 2v − 1, y vers le haut de l’image ; hauteur = (v − 0,5) × relief ; creux : 1 à l’air libre. fiche.couches[c] = {id, taille : [mètres en u, en v], moyenne : couleur
linéaire moyenne des blocs relus (la couleur se divise par elle : la teinte vient du jeu), relief (m), rugosite, creux} ; et pour les tuiles files et rangs, pour le bois planches.

Entrées : photographies CC0 (Poly Haven, ambientCG) en 2K, gardées dans ATELIER/sources/<nom>. Ce que l’on en fait :
- crepi        le grain d’un enduit taloché, sur les molles ondulations d’un autre ; presque uni.
- crepi-vieux  un vieil enduit à la chaux, repris et taché, posé sur la maçonnerie de la couche « pierre » avec une vraie épaisseur : là où il s’use, le haut des pierres perce d’abord.
- pierre       un mur de moellons de quatre mètres sur deux, cousu à son reflet le long des joints : quatre mètres sur quatre.
- tuiles       chaque tuile canal de la photographie est repérée sur le relief mesuré, redressée, puis reposée : files droites, rangs réguliers à un ou deux centimètres près. Le bas de l’image
               est le bas de la pente ; le creux entre deux files tombe sur u = i × 21 cm, le bout des tuiles sur v = j × 34,5 cm.
- bois         des planches peintes usées, fil vertical, toutes de dix centimètres ; les joints tombent sur u = i × 10 cm.

La hauteur d’une photographie n’a pas d’unité : on la retrouve en comparant sa pente à celle des normales, qui sont vraies. Chaque matière porte h (m) et dx, dy, la pente fine que h ne montre pas ;
après n’importe quel mélange, la pente est celle de h, plus dx et dy : la lumière et la hauteur restent d’accord. Tout est périodique : aucun raccord."""
import json, os, sys, time
sys.dont_write_bytecode = True                                                                         # aucun fichier de travail dans le dépôt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cv2
import numpy as np
import matieres as M
from images import Paquet, decoder, lire as ouvrir_paquet, octet, relire
from matieres import clarte, dire, lin, lisse, srvb

ATELIER = os.environ.get('ATELIER') or os.path.join(os.path.dirname(M.DEPOT), 'atelier', 'maisons')
SRC, TRAVAIL, PLANCHES = (os.path.join(ATELIER, n) for n in ('sources', os.path.join('matieres', 'travail'), 'matieres'))
LIVRE = os.path.join(M.SORTIE, 'maisons-hd.bin')
M.HD = TRAVAIL                                                                                          # les blocs déjà serrés s’y gardent
K, KC = 1024, 512                                                                                       # points livrés : relief, couleur
COUCHES = ('crepi', 'crepi-vieux', 'pierre', 'tuiles', 'bois')
SOURCES = {'PaintedPlaster017': 2.4, 'clay_plaster': 2.0, 'medieval_wall_01': 2.6, 'Bricks078': 4.0, 'clay_roof_tiles_02': 5.04, 'Planks028': .84}      # largeur vraie de la photographie (m)
POIDS = {'couleur': (1, 1, 1, .5), 'relief': (2, 2, .5, .7)}                                            # part de chaque canal dans l’erreur que l’encodeur répartit
cv2.setNumThreads(2)


# ======================================================================================================================= 1. téléchargement
def telecharger():
    """les cinq cartes de chaque photographie, en 2K"""
    import io, zipfile
    for nom in SOURCES:
        d = os.path.join(SRC, nom)
        if os.path.exists(os.path.join(d, 'fini')):
            continue
        if nom[0].isupper():                                                                            # ambientCG : une archive, dont on ne sort que les images attendues
            z = zipfile.ZipFile(io.BytesIO(M.lire('https://ambientcg.com/get?file=%s_2K-JPG.zip' % nom)))
            for q, fin in (('c', '_Color.jpg'), ('n', '_NormalGL.jpg'), ('h', '_Displacement.jpg'), ('r', '_Roughness.jpg')):
                M.poser(os.path.join(d, q + '.jpg'), z.read(next(n for n in z.namelist() if n.endswith(fin) and '/' not in n)))
        else:
            j = json.loads(M.lire('https://api.polyhaven.com/files/' + nom))
            for q, noms, sortes in (('c', ('Diffuse', 'diffuse', 'diff', 'col_01'), ('jpg', 'png')), ('n', ('nor_gl',), ('jpg', 'png')), ('h', ('Displacement',), ('png', 'jpg')), ('r', ('Rough', 'rough'), ('jpg', 'png'))):
                e = j[next(n for n in noms if n in j)]['2k']
                s = next(x for x in sortes if x in e)
                if not e[s]['url'].startswith('https://dl.polyhaven.org/'):
                    raise RuntimeError('adresse inattendue : ' + e[s]['url'])
                M.poser(os.path.join(d, q + '.' + s), M.lire(e[s]['url']))
        M.poser(os.path.join(d, 'fini'), b'')
        dire(nom)


# ======================================================================================================================= 2. outils : tout est périodique, tout se compte en mètres
def canaux(f, a): return np.stack([f(a[..., i]) for i in range(a.shape[2])], 2)


def flou(a, s, taille):
    """flou gaussien d’écart type s mètres (un nombre, ou (en u, en v))"""
    if a.ndim == 3:
        return canaux(lambda b: flou(b, s, taille), a)
    (h, l), (sx, sy) = a.shape, s if isinstance(s, tuple) else (s, s)
    y, x = np.fft.fftfreq(h)[:, None] * h / taille[1] * sy, np.fft.rfftfreq(l)[None] * l / taille[0] * sx
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * np.pi ** 2 * (x * x + y * y)), s=a.shape).astype(np.float32)


def mise(a, h, l):
    """la même image sur h × l points. Le spectre s’éteint en douceur : net, et rien ne se replie"""
    if a.ndim == 3:
        return canaux(lambda b: mise(b, h, l), a)
    H, L = a.shape
    if (H, L) == (h, l):
        return a.astype(np.float32)
    f, g, i, j = np.fft.fftshift(np.fft.fft2(a)), np.zeros((h, l), complex), min(H, h) // 2, min(L, l) // 2
    fondu = lambda k, court: np.cos(np.clip((np.abs(np.arange(-k, k)) / k - .8) / .2, 0, 1) * np.pi / 2) ** 2 if court else np.ones(2 * k)
    g[h // 2 - i:h // 2 + i, l // 2 - j:l // 2 + j] = f[H // 2 - i:H // 2 + i, L // 2 - j:L // 2 + j] * fondu(i, h < H)[:, None] * fondu(j, l < L)[None]
    return (np.fft.ifft2(np.fft.ifftshift(g)).real * (h * l / H / L)).astype(np.float32)


def pentes(h, taille):
    """pente vers la droite et vers le haut de l’image"""
    return (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * h.shape[1] / 2 / taille[0], (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * h.shape[0] / 2 / taille[1]


def bruit(graine, taille, echelle, octaves=3, etire=(1, 1)):
    """taches, moyenne 0, écart type 1 ; echelle : largeur des plus grandes (m) ; etire : allongement en u et en v"""
    r, n = np.random.default_rng(graine), 0
    for o in range(octaves):
        s = echelle / 2 ** o / 3.2
        b = flou(r.standard_normal((K, K)).astype(np.float32), (s * etire[0], s * etire[1]), taille)
        n = n + b / b.std() * .55 ** o
    n = n - n.mean()
    return n / n.std()


def doser(a, taille, gains, larges=(.012, .03, .08, .2, .5), coupe=3.):
    """bande par bande, du plus fin au plus large, puis le fond : un gain chacune. Ce qui dépasse « coupe » écarts types s’adoucit : plus rien que l’œil reconnaisse d’un carreau à l’autre"""
    s, g = 0, a
    for l, k in zip(larges, gains):
        b = flou(g, l, taille)
        e = (g - b).std() * coupe + 1e-9
        s, g = s + e * np.tanh((g - b) / e) * k, b
    return (s + (g - g.mean()) * gains[-1]).astype(np.float32)


class Matiere:
    """taille (m) ; c couleur linéaire ; h hauteur (m) ; dx, dy pente fine que h ne montre pas (droite, haut) ; r rugosité"""
    def __init__(o, **k): o.__dict__.update(k)
    def copie(o, **k): return Matiere(**dict(o.__dict__, **k))
    def partout(o, f): return o.copie(**{q: f(getattr(o, q)) for q in ('c', 'h', 'dx', 'dy', 'r')})
    def rouler(o, x, y): return o.partout(lambda a: np.roll(a, (int(y), int(x)), (0, 1)))
    def miroir(o):
        m = o.partout(lambda a: a[:, ::-1])
        return m.copie(dx=-m.dx)
    def melee(o, p, w):
        """o là où w = 0, p là où w = 1"""
        return o.copie(**{q: getattr(o, q) + (getattr(p, q) - getattr(o, q)) * (w[..., None] if q == 'c' else w) for q in ('c', 'h', 'dx', 'dy', 'r')})
    def paver(o, x, y): return o.partout(lambda a: np.tile(a, (y, x) + (1,) * (a.ndim - 2))).copie(taille=(o.taille[0] * x, o.taille[1] * y))


def photo(nom, pas=None):
    """une photographie, en mètres ; pas : points par mètre voulus"""
    d, L = os.path.join(SRC, nom), SOURCES[nom]

    def ouvrir(q, gris):
        a = cv2.imread(next(f for f in (os.path.join(d, q + e) for e in ('.png', '.jpg')) if os.path.exists(f)), cv2.IMREAD_UNCHANGED)
        a = a.astype(np.float32) / (65535. if a.dtype == np.uint16 else 255.)
        return (a[..., 1] if a.ndim == 3 else a) if gris else a[..., 2::-1]
    c, n, h, r = lin(ouvrir('c', False)), ouvrir('n', False) * 2 - 1, ouvrir('h', True), ouvrir('r', True)
    z, taille = np.maximum(n[..., 2], .15), (L, L * c.shape[0] / c.shape[1])
    sx, sy = np.clip(-n[..., 0] / z, -5, 5), np.clip(-n[..., 1] / z, -5, 5)
    sx, sy, s = sx - sx.mean(), sy - sy.mean(), L / 700
    gx, gy = pentes(flou(h, s, taille), taille)
    x, y = np.concatenate([gx.ravel(), gy.ravel()]), np.concatenate([flou(sx, s, taille).ravel(), flou(sy, s, taille).ravel()])
    k = float((x * y).sum() / (x * x).sum())
    dire('%-20s hauteur : %.1f mm pour un, accord des pentes %.2f' % (nom, 1000 * k, (x * y).sum() / np.sqrt((x * x).sum() * (y * y).sum())))
    h = (h - h.mean()) * k
    if pas:
        f = lambda a: mise(a, 2 * round(taille[1] * pas / 2), 2 * round(taille[0] * pas / 2))
        c, h, sx, sy, r = np.maximum(f(c), .002), f(h), f(sx), f(sy), f(r)
    gx, gy = pentes(h, taille)
    return Matiere(taille=taille, c=c, h=h, dx=sx - gx, dy=sy - gy, r=r)


def creuser(h, taille, rayons=(.004, .01, .025, .06, .12), directions=12):
    """part du ciel que voit chaque point : dans chaque direction, le plus haut des voisins ferme l’horizon"""
    o = 0
    for a in np.arange(directions) * 2 * np.pi / directions:
        p = 0
        for q in rayons:
            i, j = round(np.sin(a) * q * h.shape[0] / taille[1]), round(np.cos(a) * q * h.shape[1] / taille[0])
            if i or j:
                p = np.maximum(p, (np.roll(h, (-i, -j), (0, 1)) - h) / np.hypot(i * taille[1] / h.shape[0], j * taille[0] / h.shape[1]))
        o = o + 1 / (1 + p * p)
    return (o / directions).astype(np.float32)


def rapiecer(p, taille, pas, graine, franc=1., eviter=None, tourner=False):
    """la matière p sur un carreau plus grand qu’elle : des morceaux pris au hasard, retournés dans les deux sens (tourner : sous n’importe quel angle), un tous les « pas » mètres, le plus loin
    possible de ceux déjà pris. franc = 1 : ils se fondent sans perdre leur vigueur (un grain) ; franc > 1 : le plus fort l’emporte, et l’on garde ses contours. eviter : ce que l’on ne veut pas
    reprendre (une image de p, de 0 à 1)"""
    r, n, (H, L), noms = np.random.default_rng(graine), max(2, round(taille[0] / pas)), p.h.shape, ('c', 'h', 'dx', 'dy', 'r')
    R = K / n * 1.05
    i = np.arange(-int(R), int(R) + 1)
    j, i_ = np.meshgrid(i, i)
    bord = np.clip(1 - np.hypot(i_, j) / R, 0, 1)
    bord = (bord ** 2 * (3 - 2 * bord)).astype(np.float32)
    use = 0 * p.h if eviter is None else flou(eviter, R / H * p.taille[1] / 2.2, p.taille) * 4
    source = {q: np.pad(getattr(p, q), ((8, 8), (8, 8)) + ((0, 0),) * (q == 'c'), 'wrap') for q in noms}
    e, l = np.zeros((K, K, 2), np.float32), {q: np.zeros((K, K) + getattr(p, q).shape[2:], np.float32) for q in noms}
    for a, b in r.permutation(np.stack(np.divmod(np.arange(n * n), n), 1)):
        cy, cx = ((np.array([a, b]) + .5 + r.uniform(-.22, .22, 2)) * K / n).astype(int)
        y, x = min(np.column_stack([r.integers(0, H, 60), r.integers(0, L, 60)]), key=lambda t: use[t[0], t[1]])
        dy, dx = (np.abs(np.mod(np.arange(m) - o + m // 2, m) - m // 2) / R for m, o in ((H, y), (L, x)))
        use = use + np.exp(-2 * (dy[:, None] ** 2 + dx[None] ** 2))
        t, w = r.uniform(0, 2 * np.pi) if tourner else 0, bord
        A = np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]]) @ np.diag(r.choice((-1, 1), 2))
        X, Y = (np.mod(o + A[k, 0] * j + A[k, 1] * i_, m).astype(np.float32) + 8 for k, o, m in ((0, x, L), (1, y, H)))
        v = {q: cv2.remap(source[q], X, Y, cv2.INTER_CUBIC if tourner else cv2.INTER_NEAREST) for q in noms}
        v['dx'], v['dy'] = A[0, 0] * v['dx'] - A[1, 0] * v['dy'], A[1, 1] * v['dy'] - A[0, 1] * v['dx']      # la pente tourne avec le morceau
        if franc > 1:
            w = (w * np.exp(np.clip(v['h'] / (p.h.std() + 1e-9), -2, 2) * .25)) ** franc
        but = np.ix_((cy + i) % K, (cx + i) % K)
        for q in noms:
            l[q][but] += v[q] * (w[..., None] if q == 'c' else w)
        e[but] += np.dstack([w, w * w])
    d = np.sqrt(e[..., 1]) if franc == 1 else e[..., 0]
    return Matiere(taille=taille, **{q: v / (d[..., None] if q == 'c' else d) for q, v in l.items()})


def plages(graine, taille, n, rayon, mordu=.45):
    """n plages bien réparties, aux bords mordus : positif dedans, 1 au cœur"""
    r, m, champ = np.random.default_rng(graine), [], -9
    while len(m) < n:                                                                                   # chacune le plus loin possible des autres
        m.append(max(r.uniform(0, 1, (40, 2)), key=lambda t: min([9] + [np.hypot(*(np.abs((t - q + .5) % 1 - .5) * taille)) for q in m])))
    y, x = np.mgrid[0:K, 0:K] / K
    for q in m:
        a, s = r.uniform(.75, 1.35), rayon * r.uniform(.7, 1.25)
        champ = np.maximum(champ, 1 - np.hypot(((x - q[0] + .5) % 1 - .5) * taille[0] / a, ((y - q[1] + .5) % 1 - .5) * taille[1] * a) / s)
    return champ + mordu * bruit(graine + 1, taille, rayon * .9, 4)


def logs(c):
    """clarté, rouge et bleu relatifs, en logarithmes : c’est sur eux que l’on règle les contrastes"""
    y = np.log(np.maximum(clarte(c), 1e-3))
    return y, np.log(np.maximum(c[..., 0], 1e-3)) - y, np.log(np.maximum(c[..., 2], 1e-3)) - y


def apaiser(m, large=.15, seuil=1.1, fort=.9, coupe=1.7):
    """ce qui est bien plus heurté ou bien plus coloré que le reste du carreau, l’œil le retrouve au carreau suivant : là, et là seulement, un peu moins de relief et de contraste"""
    t, c, (px, py) = m.taille, np.dstack(logs(m.c)), pentes(m.h, m.taille)
    vu = [flou(a, .012, t) - flou(a, 2 * large, t) for a in (px + m.dx, py + m.dy, c[..., 0], c[..., 1] - c[..., 2])]      # ce que l’on en voit à quinze mètres
    e = sum(flou(a * a, large, t) / (a * a).mean() * k for a, k in zip(vu, (.35, .35, .2, .1)))
    g = flou(np.minimum(1, (seuil ** 2 / np.maximum(e, 1e-6)) ** (fort / 2)), large / 3, t)
    fond, plat = flou(c, large, t), flou(m.h, large, t)
    fond = np.dstack([doser(fond[..., k], t, (1, 1, 1, 1, 1, 1), coupe=coupe) + fond[..., k].mean() for k in range(3)])
    c = fond + (c - flou(c, large, t)) * g[..., None]
    dire('apaisé : de %.2f au plus fort, %.1f %% du carreau de plus d’un dixième' % (1 - g.min(), 100 * (g < .9).mean()))
    return m.copie(h=plat + (m.h - plat) * g, dx=m.dx * g, dy=m.dy * g, c=teinter(c[..., 0], c[..., 1], c[..., 2], tuple(m.c.mean((0, 1)))))


def teinter(y, u, v, moyenne):
    """l’inverse, ramené à une couleur moyenne"""
    m = np.array(moyenne, np.float32)
    c = np.dstack([np.exp(u), np.zeros_like(u), np.exp(v)]) * (m / clarte(m))
    c[..., 1] = np.maximum(1 - .2126 * c[..., 0] - .0722 * c[..., 2], .1) / .7152
    c = c * np.exp(y)[..., None]
    for _ in range(5):
        c = np.clip(c * (m / c.mean((0, 1))), .004, .93)
    return c.astype(np.float32)


# ======================================================================================================================= 3. les cinq matières
def crepi():
    taille = (3., 3.)
    p = photo('PaintedPlaster017', K / taille[0])
    y, u, v = logs(p.c)
    y = doser(y, p.taille, (1, 1, .9, .5, .2, 0), coupe=2.4)
    p = p.copie(c=np.dstack([y, u - u.mean(), v - v.mean()]), h=doser(p.h, p.taille, (.8, 1.7, 1.5, .5, 0, 0), coupe=2.6), dx=.75 * p.dx, dy=.75 * p.dy, r=p.r - p.r.mean())
    fente = flou(np.maximum(flou(y, .03, p.taille) - y, 0), .004, p.taille)                              # de fines fissures : elles se reconnaîtraient tous les trois mètres. On les couvre de ce qui est à côté
    fente = np.clip(flou((fente > np.percentile(fente, 97)).astype(np.float32), .012, p.taille) * 4, 0, 1)
    x, y = min(((x, y) for x in range(40, 400, 24) for y in range(40, 200, 24)), key=lambda d: (np.roll(fente, d[::-1], (0, 1)) * fente).mean())
    reste = fente * np.roll(fente, (y, x), (0, 1))
    p = p.melee(p.rouler(x, y), fente)
    g = rapiecer(p, taille, .5, 3, eviter=reste, tourner=True)
    o = photo('clay_plaster', K / taille[0])
    y, u, v = logs(o.c)
    o = o.copie(c=np.dstack([y - y.mean(), u - u.mean(), v - v.mean()]), h=doser(o.h, o.taille, (.4, .9, 1, .4, 0, 0), coupe=1.3), dx=0 * o.dx, dy=0 * o.dy, r=0 * o.r)
    o = rapiecer(o, taille, .5, 8, tourner=True)
    pente = lambda m: np.hypot((pentes(m.h, taille)[0] + m.dx).std(), (pentes(m.h, taille)[1] + m.dy).std())
    g, o = (m.copie(h=m.h * k, dx=m.dx * k, dy=m.dy * k) for m, k in ((g, .120 / pente(g)), (o, .026 / pente(o))))      # le grain du sable, et la main du maçon
    onde, tache = (np.tanh(b / 1.1) for b in (bruit(10, taille, .34, 2), bruit(5, taille, .5, 3, (1, 1.8))))      # le mur n’est jamais tout à fait plan : quelques millimètres sur vingt centimètres
    h = g.h + o.h + onde * .0022
    trous = lisse(2.2, 3.0, bruit(9, taille, .011, 1))                                                  # laissés par les grains que la taloche a traînés
    bosses = [(lambda b: b / b.std())(flou(g.h + .6 * o.h, s, taille) - flou(g.h + .6 * o.h, 4 * s, taille)) for s in (.005, .02)]
    m = Matiere(taille=taille, h=h - .0008 * trous, dx=g.dx, dy=g.dy, r=.9 + g.r * .4)
    y = g.c[..., 0] * 1.3 + o.c[..., 0] * .3 + .020 * bosses[0] + .013 * bosses[1] + .009 * bruit(11, taille, .16, 3) + .010 * tache - .15 * trous      # à l’ombre, seule la couleur montre le grain :
    m.c = teinter(y, g.c[..., 1] * .5 + .003 * tache - .003 * bosses[1], g.c[..., 2] * .5 - .006 * tache + .006 * bosses[1], (.560, .530, .470))      # les bosses usées sont claires, la poussière reste au creux
    return m, dict(ombre=.5)


def pierre():
    taille = (4., 4.)
    p = photo('Bricks078', K / taille[0])
    large = flou(p.h, .22, p.taille)
    p.h = p.h - large * .85                                                                             # le mur se redresse : les pierres seules dépassent
    e = np.percentile(p.h, 99.2) - np.median(p.h)
    p.h = np.where(p.h > e * .6, e * (.6 + .4 * np.tanh((p.h / e - .6) / .4)), p.h)
    y, u, v = logs(p.c)
    y = doser(y, p.taille, (1.1, 1.1, 1.15, 1.1, .5, .15), coupe=2.6)
    u, v = (doser(a, p.taille, (.5, .7, .8, .8, .4, .1), coupe=2.2) for a in (u, v))
    p.c = np.dstack([y, u, v])
    a, b = p.paver(1, 2), p.miroir().rouler(.37 * K, .21 * K).paver(1, 2)                                # le mur en haut, son reflet décalé en bas : deux coutures, au milieu et au bord
    tour = lambda h: np.roll(h, K // 2, 0)
    w, bord = couture(a.h, b.h), tour(1 - couture(tour(b.h), tour(a.h)))
    w[:K // 4], w[K * 3 // 4:] = bord[:K // 4], bord[K * 3 // 4:]
    m = a.melee(b, w)
    m.taille = taille
    m.r = np.clip(.9 + (m.r - m.r.mean()) * .6, .7, 1)
    m.c = teinter(*(m.c[..., i] for i in range(3)), (.430, .395, .325))
    return apaiser(m), dict(ombre=.55)


def couture(a, b, large=100):
    """part de b (0 à 1) quand la matière de hauteur a passe à celle de hauteur b, au-dessous de la mi-hauteur : la ligne serpente dans les joints, là où aucune pierre n’est coupée"""
    from skimage.graph import route_through_array
    z, w = slice(K // 2 - large, K // 2 + large), np.zeros((K, K), np.float32)
    A, B = a[z] / a.std(), b[z] / b.std()
    cout = np.exp(1.6 * np.clip(A, -1.5, 2)) + np.exp(1.6 * np.clip(B, -1.5, 2)) + 2 * np.abs(A - B) + .3
    cout = cout * (1 + 3 * np.linspace(-1, 1, 2 * large) ** 6)[:, None]
    k = int(np.argmin(cv2.blur(np.tile(cout, 3), (9, 9)).min(0)[K:2 * K]))                                # on part d’un joint franc et l’on y revient
    c = np.roll(cout, -k, 1)
    d, c = int(np.argmin(c[:, 0])), np.concatenate([c, c[:, :1]], 1)
    chemin = np.array(route_through_array(c, (d, 0), (d, K), fully_connected=False, geometric=False)[0])
    mur = np.ones((2 * large, K + 1), np.uint8)
    mur[chemin[:, 0], chemin[:, 1]] = 0
    _, zone = cv2.connectedComponents(mur, connectivity=4)
    w[K // 2 + large:], w[z] = 1, np.roll((zone == zone[-1, 5]).astype(np.float32)[:, :K], k, 1)
    return cv2.GaussianBlur(np.pad(w, 8, 'wrap'), (0, 0), 1.3)[8:-8, 8:-8]


def crepi_vieux():
    taille = (4., 4.)
    p = photo('medieval_wall_01', K / taille[0])
    y, u, v = logs(p.c)
    trou = lisse(1.2, 2.6, -doser(p.h, p.taille, (0, 1, 1, 1, .5, 0), coupe=9) / p.h.std() * 2)
    p.c = np.dstack([doser(y, p.taille, (1.1, 1.1, 1, .8, .4, 0), coupe=2.5), doser(u, p.taille, (.8, .8, .8, .7, .4, 0), coupe=2.2), doser(v, p.taille, (.8, .8, .8, .7, .4, 0), coupe=2.2)])
    p.h = doser(p.h, p.taille, (.8, .7, .5, .3, .1, 0), coupe=1.8)
    p = p.copie(dx=np.clip(p.dx, -.8, .8), dy=np.clip(p.dy, -.8, .8), r=p.r - p.r.mean())
    e = rapiecer(p, taille, .8, 12, franc=5., eviter=trou.astype(np.float32))                            # le vieil enduit, tel que photographié : éclats, coulures, reprises
    g = refaire('crepi')[0]                                                                             # et celui que l’on a passé par-dessus, lisse, là où l’on a réparé
    s = refaire('pierre')[0].miroir().rouler(.29 * K, .41 * K)
    y, u, v = logs(s.c)
    s.c = np.dstack([y - y.mean() - .09, u - u.mean() - .04, v - v.mean() + .07])
    nu = plages(21, taille, 13, .20)                                                                    # là où l’enduit s’en va
    mince = bruit(31, taille, .8, 2)
    niveau = float(np.percentile(s.h, 87)) + .0026 - .0034 * mince                                      # il couvre les pierres, au ras des plus hautes : leurs têtes percent, une à une, un peu partout
    dessous = flou(np.minimum(s.h, niveau), .03, taille)                                                # et l’on devine les autres dessous
    neuf = lisse(-.05, .12, plages(51, taille, 5, .52, .30)) * (1 - lisse(-.6, -.2, nu))
    he = niveau + (dessous - dessous.mean()) * .30 + e.h * .8 * (1 - .75 * neuf) + (g.h + .0022) * neuf - lisse(-.1, 1.1, nu) * .032 + bruit(23, taille, .06, 3) * .0008 * lisse(-.3, .1, nu)
    q = lisse(-.0022, .0022, s.h - he)
    m = e.copie(r=.9 + e.r * .5, dx=e.dx * (1 - .75 * neuf) + g.dx * neuf, dy=e.dy * (1 - .75 * neuf) + g.dy * neuf).melee(s, q)
    m.h = np.maximum(he, s.h)
    autour = np.clip(flou(q, .025, taille) * 1.6, 0, 1) * (1 - q)                                        # l’enduit se salit au bord des pierres
    tache = bruit(25, taille, .55, 3, (1, 1.8))
    m.c[..., 0] = m.c[..., 0] * (1 - .6 * neuf * (1 - q)) + ((.11 + logs(g.c)[0] - np.log(.532)) * neuf + .045 * tache * (1 - .5 * neuf)) * (1 - q) - .10 * autour
    m.c[..., 2] = m.c[..., 2] * (1 - .5 * neuf * (1 - q)) + .05 * neuf * (1 - q) - .05 * autour - .02 * tache
    m.c = teinter(m.c[..., 0], m.c[..., 1] - .02 * autour, m.c[..., 2], (.500, .455, .375))
    dire('pierres à nu sur %.1f %% du mur, reprises sur %.1f %%' % (100 * q.mean(), 100 * neuf.mean()))
    return apaiser(m), dict(ombre=.45, raide=2.2)


FILES, RANGS, FILE, RANG = 16, 10, .21, .345


def reperer(h):
    """les vingt-quatre files de la photographie (abscisse de chaque creux, ligne par ligne) et le bout de chaque tuile (une courbe en travers de la file)"""
    from scipy.signal import find_peaks
    N, H = 24, h.shape[0]
    d = flou(h, (4., 14.), (H, H))
    d = (d - d.mean()) / d.std()
    moyen = d.mean(0)
    phase = min(range(H // N), key=lambda x: moyen[(x + np.arange(N) * H // N) % H].sum())
    bord, ligne = 40, np.arange(-H // 4, H + H // 4)
    creux = np.zeros((N, H), np.float32)
    for k in range(N):
        x = phase + k * H / N + np.arange(-bord, bord + 1)
        c = d[np.ix_(ligne % H, x.astype(int) % H)] + 1.5e-4 * np.arange(-bord, bord + 1) ** 2
        T, S = c[0].copy(), np.zeros(c.shape, np.int32)
        for i in range(1, len(c)):
            v = np.stack([np.roll(T, 1) + .12, T, np.roll(T, -1) + .12])
            v[0, 0] = v[2, -1] = 1e9
            S[i] = v.argmin(0) - 1
            T = v.min(0) + c[i]
        j, chemin = int(T.argmin()), []
        for i in range(len(c) - 1, -1, -1):
            chemin.append(j)
            j += S[i, j]
        chemin = np.array(chemin[::-1], np.float32)
        creux[k] = x[0] + cv2.GaussianBlur(chemin[:, None], (0, 0), 9)[:, 0][H // 4:H // 4 + H]
    bouts = []
    for k in range(N):
        g, e = creux[k], creux[(k + 1) % N] + (H if k == N - 1 else 0)
        a = (np.arange(64) + .5) / 64
        bande = cv2.remap(np.pad(h, 200, 'wrap'), (g[:, None] + a[None] * (e - g)[:, None] + 200).astype(np.float32), np.repeat(np.arange(H, dtype=np.float32)[:, None] + 200, 64, 1), cv2.INTER_LINEAR)
        chute = np.roll(bande, 5, 0) - np.roll(bande, -5, 0)
        c = chute[:, 18:46].mean(1)
        s = np.concatenate([c, c[:H // 2]])
        pics = [q for q in find_peaks(s, height=.35 * np.percentile(c, 98.5), distance=62)[0] if 60 <= q < H + 60]
        L = []
        for q in pics:
            z = np.arange(q - 20, q + 21)
            f = chute[z % H] * np.exp(-((z - q) / 14.) ** 2)[:, None]
            v = z[f.argmax(0)].astype(np.float32)
            v[:9], v[-9:] = v[9], v[-10]                                                                # au bord, le relief est trop raide pour dire où finit la tuile
            v = cv2.GaussianBlur(cv2.medianBlur(v[None], 5), (0, 0), 1.6)[0]
            L.append(v)
        bouts.append(L)
    return creux, bouts


def tuiles():
    p = photo('clay_roof_tiles_02')
    H, taille = p.h.shape[0], (FILES * FILE, RANGS * RANG)
    pas = p.taille[0] / H
    y, u, v = logs(p.c)
    bord = 220
    large = [np.pad(a, bord, 'wrap') for a in (p.h, p.dx, p.dy, y, u, v, p.r)]
    creux, bouts = reperer(p.h)
    l, t = K // FILES, 112                                                                              # une tuile redressée : 64 × 112 points
    a, b = (np.arange(l) + .5) / l, (np.arange(t) + .5) / t
    profil = lambda a, b: np.maximum(1 - np.abs((a - .5) / (.445 + .025 * b)) ** 2.3, 0) ** .62
    L = []
    for k in range(24):
        g, e = creux[k], creux[(k + 1) % 24] + (H if k == 23 else 0)
        for haut, bas in zip(bouts[k], bouts[k][1:] + [bouts[k][0] + H]):
            long = float((bas - haut).mean())
            if not 98 < long < 178 or np.ptp(bas) > 17 or np.ptp(haut) > 17:                             # trop courte, trop longue, ou cassée
                continue
            Y = np.stack([np.interp(a, (np.arange(64) + .5) / 64, q) for q in (haut, bas)])
            Y = Y[0][None] + (b[:, None] * .975 + .012) * (Y[1] - Y[0])[None]
            G, E = (np.interp(Y, np.arange(-H, 2 * H), np.tile(q, 3)) for q in (g, e))
            X = G + a[None] * (E - G)
            q = [cv2.remap(c, (X + bord).astype(np.float32), (np.mod(Y, H) + bord).astype(np.float32), cv2.INTER_LINEAR) for c in large]
            A, B = np.meshgrid(a, b)
            base = np.stack([profil(A, B), np.ones_like(A), B - .5, A - .5, profil(A, B) * (B - .5)], 2)
            dans = np.abs(A - .5) < .40
            k_ = np.linalg.lstsq(base[dans], q[0][dans], rcond=None)[0]                                 # la forme se redessine, on ne garde de la photographie que ce qui s’en écarte
            reste = (q[0] - base @ k_) * lisse(.0, .14, .5 - np.abs(A - .5))
            L.append(dict(h=np.clip(reste, -.008, .008), dx=q[1], dy=q[2], y=q[3], u=q[4], v=q[5], r=q[6], bout=(bas - bas.mean()) * pas, faux=float(reste[dans].std()), haut=float(k_[0]), long=long * pas,
                          **{'m' + c: float(np.mean(q[i][dans])) for c, i in (('y', 3), ('u', 4), ('v', 5))}))
    entieres = len(L)
    L = sorted(L, key=lambda q: q['faux'])[:int(.76 * entieres)]                                         # les tuiles fendues ou tombées en travers se reconnaîtraient tous les trois mètres
    dire('%d tuiles repérées, %d entières, %d gardées ; hauteur %.1f cm, longueur %.1f cm' % (sum(map(len, bouts)), entieres, len(L), *(100 * np.median([q[c] for q in L]) for c in ('haut', 'long'))))
    r = np.random.default_rng(4)
    ton = np.array([q['my'] for q in L])
    ordre = np.argsort(np.abs(ton - np.median(ton)) + r.uniform(0, .25, len(L)))[:FILES * RANGS]         # ni les plus claires, ni les plus noires
    ordre = ordre[np.arange(FILES * RANGS) % len(ordre)]
    pose = r.permutation(ordre).reshape(RANGS, FILES)
    m = {c: float(np.mean([q[c] for q in L])) for c in ('my', 'mu', 'mv')}

    def trouble(q):                                                                                     # des tons bien mêlés : aucune tache que l’on retrouve d’un carreau à l’autre
        f = ton[q] - m['my']
        return sum(float((sum(np.roll(f, d, (0, 1)) for d in s) ** 2).mean()) / len(s) for s in (((0, 0), (0, 1)), ((0, 0), (1, 0)), tuple((i, j) for i in range(3) for j in range(3))))
    mieux = trouble(pose)
    for _ in range(9000):
        i, j = r.integers(0, pose.size, 2)
        q = pose.copy().ravel()
        q[i], q[j] = q[j], q[i]
        q = q.reshape(pose.shape)
        n = trouble(q)
        if n < mieux:
            pose, mieux = q, n
    S = {q: np.zeros((3 * K, K), np.float32) for q in ('h', 'dx', 'dy', 'y', 'u', 'v', 'r')}               # trois lignes par point : le bout des tuiles ne fait pas de marches
    ligne = (np.arange(3 * K) + .5) * taille[1] / 3 / K
    ecart = np.clip(r.normal(0, .008, (RANGS, FILES)), -.016, .016) + np.clip(r.normal(0, .004, FILES), -.008, .008)
    ecart += .009 * np.sin(2 * np.pi * (np.arange(FILES) / FILES + r.uniform(size=(RANGS, 1))))            # et chaque rang ondule un peu
    for i in range(FILES):
        fin = {}
        for j in range(-2, RANGS + 1):
            q = L[pose[j % RANGS, i]]
            w = np.interp(a, (np.arange(64) + .5) / 64, q['bout'])
            fin[j] = (j + 1) * RANG + ecart[j % RANGS, i] + np.clip(w, -.012, .012) + .004 * (1 - (2 * a - 1) ** 2)      # le bout vu d’en haut : un arc à peine creusé
        for j in range(-1, RANGS + 1):
            q = L[pose[j % RANGS, i]]
            g = np.random.default_rng(1000 * (j % RANGS) + i)
            s, biais, cote, tilt = g.choice((-1, 1)), g.normal(0, .014), g.normal(0, .010), g.normal(0, .003)
            for x in range(l):
                z = np.nonzero((ligne >= fin[j - 1][x]) & (ligne < fin[j][x]))[0]
                if not len(z):
                    continue
                B = (ligne[z] - fin[j - 1][x]) / (fin[j][x] - fin[j - 1][x])
                A = np.clip(a[x] + cote + biais * (B - .5), .008, .992)
                xs, ys = np.full(len(z), 0, np.float32) + (A if s > 0 else 1 - A) * l - .5, B * t - .5
                prendre = lambda c: cv2.remap(c, xs.astype(np.float32)[:, None], ys.astype(np.float32)[:, None], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[:, 0]
                C = i * l + x
                S['h'][z, C] = .068 * profil(A, B) + .017 * B * lisse(.0, .10, .5 - np.abs(A - .5)) + tilt + prendre(q['h'])
                S['dx'][z, C], S['dy'][z, C] = s * prendre(q['dx']), prendre(q['dy'])
                for c, k in (('y', .45), ('u', .55), ('v', .55)):                                       # d’une tuile à l’autre, des tons rapprochés
                    S[c][z, C] = prendre(q[c]) - k * (q['m' + c] - m['m' + c])
                S['r'][z, C] = prendre(q['r'])
    S = {q: cv2.GaussianBlur(np.pad(a.reshape(K, 3, K).mean(1), 8, 'wrap'), (0, 0), .45)[8:-8, 8:-8] for q, a in S.items()}
    y, u, v = S['y'] - S['y'].mean(), S['u'] - S['u'].mean(), S['v'] - S['v'].mean()
    chance = bruit(41, taille, .55, 2)                                                                  # le lichen : des plaques pâles, sur quelques tuiles
    lichen = lisse(1.75, 2.25, bruit(42, taille, .034, 3) + .55 * chance) * lisse(.25, .7, S['h'] / .068)
    mm = Matiere(taille=taille, h=S['h'] + .0012 * lichen, dx=np.clip(S['dx'], -1, 1) * .8, dy=np.clip(S['dy'], -1, 1) * .8, r=np.clip(.88 + (S['r'] - S['r'].mean()) * .5, .6, 1))
    y, u, v = np.clip(y, -1.6, 1.1) * .82, np.clip(u * .55, -.6, .5), np.clip(v * .55, -.9, .9)
    y, u, v = y * (1 - lichen * .7) + lichen * .38, u * (1 - lichen) - .24 * lichen, v * (1 - lichen) + .38 * lichen
    mm.c = teinter(y, u, v, (.330, .165, .090))
    return mm, dict(ombre=.30, files=FILES, rangs=RANGS, rayons=(.006, .014, .03, .06, .10))


PLANCHES_BOIS, LARGE = 16, .10


def bois():
    taille = (PLANCHES_BOIS * LARGE,) * 2
    p = photo('Planks028')
    H = p.h.shape[0]
    y, u, v = logs(p.c)
    sombre = flou(y, (1.5, 200.), (H, H)).mean(0)
    from scipy.signal import find_peaks
    s = np.tile(sombre, 2)
    joints = [q for q in find_peaks(-(s - cv2.blur(s[None], (61, 1))[0]), height=.10, distance=90)[0] if 40 <= q < H + 40]
    dire('joints du bois :', joints)
    usure = lisse(.25, .75, 1 - (u - np.percentile(u, 2)) / (np.median(u) - np.percentile(u, 2) + 1e-6))      # là où la peinture rouge n’est plus rouge : du bois nu
    dire('peinture partie sur %.1f %% de la photographie' % (100 * usure.mean()))
    y = doser(y, p.taille, (1, 1, 1, .7, .3, .0), larges=(.004, .012, .03, .08, .2), coupe=3.5)
    n, l = round(p.taille[1] / taille[1] * K / 2) * 2, K // PLANCHES_BOIS
    L = []
    for g, d in zip(joints, joints[1:] + [joints[0] + H]):
        x = (g + (np.arange(l) + .5) / l * (d - g)).astype(np.float32)
        f = lambda a: cv2.remap(np.pad(flou(a, (max((d - g) / l / 2.6, .01), H / n / 2.6), (H, H)), 64, 'wrap').astype(np.float32), np.repeat((np.mod(x, H) + 64)[None], n, 0),
                                np.repeat(((np.arange(n, dtype=np.float32) + .5) * H / n - .5 + 64)[:, None], l, 1), cv2.INTER_LINEAR)
        L.append({q: f(a) for q, a in (('h', p.h), ('dx', p.dx), ('dy', p.dy), ('y', y), ('w', usure), ('r', p.r))})
    r, S = np.random.default_rng(6), {q: np.zeros((K, K), np.float32) for q in L[0]}
    precedente = -1
    for k in range(PLANCHES_BOIS):
        choix = r.permutation([i for i in range(len(L)) if i != precedente])[:3]
        precedente = choix[0]
        coupes = np.sort((r.uniform() + np.arange(3) / 3 + r.uniform(-.06, .06, 3)) * K % K)               # trois morceaux bout à bout : la planche se ferme sans se répéter
        W = np.zeros((3, K, l), np.float32)
        cran = cv2.GaussianBlur(r.standard_normal((1, l)).astype(np.float32), (0, 0), 1.2)[0] * 60
        for q in range(3):
            d = np.mod(np.arange(K)[:, None] - coupes[q] - cran[None], K)
            e = (coupes[(q + 1) % 3] - coupes[q]) % K
            W[q] = np.clip(np.minimum(d / 26, (e + 26 - d) / 26), 0, 1)
        W /= W.sum(0)
        for q, i in enumerate(choix):
            sx, sy, o = r.choice((-1, 1)), r.choice((-1, 1)), r.integers(0, n)
            for c in S:
                a = L[i][c][:, ::sx][::sy] * (sx if c == 'dx' else sy if c == 'dy' else 1)
                S[c][:, k * l:(k + 1) * l] += W[q] * a[(np.arange(K) + o) % n]
        S['y'][:, k * l:(k + 1) * l] += r.normal(0, .05)
        S['h'][:, k * l:(k + 1) * l] += r.normal(0, .0007)
    a = np.abs(np.mod(np.arange(K) + .5, l) / l - .5) * 2                                                # le chant arrondi de chaque planche, et le jour entre deux
    joint = lisse(.80, .93, a)[None]
    S['h'] += (flou(S['h'], (.0001, .02), taille) - S['h']) * joint
    for q in ('dx', 'dy'):
        S[q] *= 1 - joint
    S['h'] += -.0045 * lisse(.93, 1, a)[None] - .0012 * lisse(.75, 1, a)[None]
    y = np.clip(S['y'] - S['y'].mean(), -1.6, .7)
    fil = flou(np.random.default_rng(61).standard_normal((K, K)).astype(np.float32), (.0009, .030), taille)      # la peinture s’écaille dans le sens du fil, surtout au bas et au bord des planches
    fil, veine = fil / fil.std(), -flou(S['h'], .0012, taille) + flou(S['h'], .006, taille)
    part = bruit(62, taille, .30, 3, (.35, 1.6)) + .55 * fil - .35 * veine / veine.std() + .5 * lisse(.6, .95, a)[None]
    w = np.maximum(np.clip(S['w'], 0, 1), lisse(1.55, 1.85, part))
    m = Matiere(taille=taille, h=S['h'] - .0003 * w, dx=np.clip(S['dx'], -.9, .9), dy=np.clip(S['dy'], -.9, .9), r=np.clip(.62 + (S['r'] - S['r'].mean()) * .5 + .25 * w, .35, 1))
    m.c = teinter(y * .95 + (.42 + .10 * fil) * w - .35 * lisse(.95, 1, a)[None], .16 * w, -.22 * w, (.400, .390, .370))
    dire('bois à nu sur %.1f %% des planches' % (100 * w.mean()))
    return m, dict(ombre=.5, planches=PLANCHES_BOIS, rayons=(.002, .004, .008, .02))


FAIRE = {'crepi': crepi, 'crepi-vieux': crepi_vieux, 'pierre': pierre, 'tuiles': tuiles, 'bois': bois}
_faites = {}


def refaire(n):
    if n not in _faites:
        _faites[n] = FAIRE[n]()
    m, e = _faites[n]
    return m.copie(), e


# ======================================================================================================================= 4. les cartes livrées
def fabriquer(noms):
    for n in noms:
        t0 = time.time()
        m, e = refaire(n)
        m.h = m.h - m.h.mean()
        sx, sy = pentes(m.h, m.taille)
        sx, sy, c = sx + m.dx, sy + m.dy, e.get('raide', 4.)
        c = np.minimum(1, c / np.maximum(np.hypot(sx, sy), 1e-6))                                         # une pente trop raide ferait un trait noir
        sx, sy = sx * c, sy * c
        o = creuser(m.h, m.taille, e.get('rayons', (.004, .01, .025, .06, .12)))
        f = o / o.mean()
        c = m.c * (1 + e['ombre'] * (np.clip(f, .2, 1.3) - 1))[..., None]                                # un peu de cette ombre dans la couleur : au loin, elle seule dessine encore les pierres et les files
        c = np.clip(c * (m.c.mean((0, 1)) / c.mean((0, 1))), .003, .95)
        relief = round(float(np.percentile(np.abs(m.h), 99.8)) * 2.08, 4)
        v = m.h / relief
        v = .5 + np.where(np.abs(v) > .36, np.sign(v) * (.36 + .135 * np.tanh((np.abs(v) - .36) / .135)), v)
        fiche = {'id': n, 'taille': [round(q, 4) for q in m.taille], 'relief': relief, 'rugosite': round(float(m.r.mean()), 3), **{q: e[q] for q in ('files', 'rangs', 'planches') if q in e}}
        os.makedirs(TRAVAIL, exist_ok=True)
        np.savez(os.path.join(TRAVAIL, n + '.npz'), c=c, v=v, sx=sx - sx.mean(), sy=sy - sy.mean(), r=np.clip(m.r, .08, 1), o=o, fiche=json.dumps(fiche))
        dire('%-12s %s  pentes %.3f %.3f  creux %.3f  %.0f s' % (n, json.dumps(fiche, ensure_ascii=False), sx.std(), sy.std(), o.mean(), time.time() - t0))


def cartes(n):
    d = np.load(os.path.join(TRAVAIL, n + '.npz'))
    return json.loads(str(d['fiche'])), {q: d[q] for q in ('c', 'v', 'sx', 'sy', 'r', 'o')}


def niveaux(k):
    """{image : [octets de chaque taille]}. Les pentes se moyennent, jamais les normales ; ce que la moyenne leur ôte passe dans la rugosité : au loin, le reflet s’étale au lieu de scintiller"""
    out, n, s2 = {'couleur': [], 'relief': []}, K, k['sx'] ** 2 + k['sy'] ** 2
    while n:
        sx, sy, r, o = (M.reduit(k[q], n) for q in ('sx', 'sy', 'r', 'o'))
        if n < K:
            r = np.clip(np.clip(r, 0, 1) ** 4 + np.maximum(M.reduit(s2, n) - sx * sx - sy * sy, 0), 0, 1) ** .25
        q = 1 / np.sqrt(1 + sx * sx + sy * sy)
        out['relief'].append(octet(255 * np.dstack([.5 - .5 * sx * q, .5 - .5 * sy * q, r, o])))
        if n <= KC:
            out['couleur'].append(octet(255 * np.dstack([srvb(np.clip(M.reduit(k['c'], n), 0, 1)), M.reduit(k['v'], n)])))
        n //= 2
    return out


def paquet(qualite=98., f=None):
    P, blocs = Paquet(couches=[]), {'couleur': [], 'relief': []}
    for n in COUCHES:
        t0 = time.time()
        fiche, k = cartes(n)
        for nom, L in niveaux(k).items():
            srgb, grandes = nom == 'couleur', [a for a in L if len(a) >= 128]
            reglages = srgb, qualite, POIDS[nom], srgb
            B = [M.serrer(a, *reglages) for a in grandes]
            lue = [decoder(b, len(a), len(a), 8, srgb).astype(np.float32) / 255 for a, b in zip(grandes, B)]
            if srgb:                                                                                    # la moyenne de ce qui sera lu ; les petites tailles s’y tiennent : aucune dérive au loin
                moyenne = np.mean([lin(a[..., :3]).mean((0, 1)) for a in lue], 0)
                voulu = lambda a: np.append(moyenne, k['v'].mean())
            else:
                creux = float(np.mean([a[..., 3].mean() for a in lue]))
                voulu = lambda a: a.reshape(-1, 4).mean(0) / 255
            blocs[nom].append(B + [M.serrer_juste(a, *reglages, voulu(a)) for a in L[len(grandes):]])
        fiche.update(moyenne=[round(float(q), 4) for q in moyenne], creux=round(creux, 3))
        P.fiche['couches'].append(fiche)
        dire('%-12s %s  %.0f s' % (n, json.dumps(fiche, ensure_ascii=False), time.time() - t0))
    for nom, B in blocs.items():
        l = KC if nom == 'couleur' else K
        P.fiche['images'][nom] = {'bloc': 8, 'srgb': nom == 'couleur', 'l': l, 'h': l, 'couches': len(COUCHES), 'niveaux': []}
        for i in range(len(B[0])):
            b = b''.join(q[i] for q in B)                                                                # toutes les couches d’une taille d’affilée
            P.fiche['images'][nom]['niveaux'].append([P._ajoute(b), len(b)])
    f = f or (LIVRE if qualite >= 98 else os.path.join(TRAVAIL, 'essai.bin'))
    dire(f, P.ecrire(f), 'octets')


# ======================================================================================================================= 5. planches et contrôles : on relit ce que la carte graphique verra
def lue(n, f=None):
    """fiche, couleur, relief : tels que le paquet f les donne ; f = '' : avant l’encodage"""
    if f == '':
        fiche, k = cartes(n)
        L = niveaux(k)
        return dict(fiche, moyenne=k['c'].mean((0, 1)).tolist()), L['couleur'][0] / np.float32(255), L['relief'][0] / np.float32(255)
    f = f or LIVRE
    fiche = ouvrir_paquet(f)[0]
    c = [q['id'] for q in fiche['couches']].index(n)
    return fiche['couches'][c], relire(f, 'couleur', c).astype(np.float32) / 255, relire(f, 'relief', c).astype(np.float32) / 255


def eclairer(C, R, moyenne, teinte, haut=22, azimut=135, ciel=.42):
    """la matière comme le jeu la verra : couleur linéaire rapportée à sa moyenne, teinte voulue, soleil rasant (azimut : 90 = d’en haut de l’image, 180 = de gauche)"""
    n = R[..., :2] * 2 - 1
    z, a, e = np.sqrt(np.clip(1 - (n ** 2).sum(-1), .02, 1)), np.radians(azimut), np.radians(haut)
    l = np.clip(n[..., 0] * np.cos(e) * np.cos(a) + n[..., 1] * np.cos(e) * np.sin(a) + z * np.sin(e), 0, None)
    l = l / l.mean() * .85
    c = np.clip(C[..., :3], 0, 1) / np.array(moyenne, np.float32) * np.array(teinte, np.float32)
    v = c * (l[..., None] * np.array([1.05, .98, .86]) + ciel * R[..., 3:] * np.array([.80, .95, 1.25]))
    v = v * .95
    return srvb(np.clip(v / (1 + .28 * v), 0, 1))


TEINTES = {'crepi': ((.62, .47, .30), (.58, .36, .26), (.66, .60, .50)), 'crepi-vieux': ((.60, .48, .33), (.55, .37, .27), (.55, .51, .43)), 'pierre': ((.42, .385, .32), (.36, .33, .28), (.46, .40, .30)),
           'tuiles': ((.40, .20, .115), (.34, .21, .145), (.46, .27, .16)), 'bois': ((.13, .22, .17), (.17, .25, .33), (.30, .17, .10))}


def vue(C, R, fiche, large, hauteur, ppm, teinte, **k):
    """un pan de large × hauteur mètres, ppm points par mètre, vu de face : à la taille de réduction que la carte graphique choisirait"""
    out = []
    for a in (np.dstack([lin(C[..., :3]), C[..., 3]]), R):
        (h, l), n = (max(8, 2 * round(t * ppm / 2)) for t in fiche['taille'][::-1]), a.shape[0]
        b = mise(a, min(h, n), min(l, n))
        y, x = np.mgrid[0:int(hauteur * ppm), 0:int(large * ppm)].astype(np.float32)
        y, x = (y + .5) / ppm / fiche['taille'][1] * b.shape[0] - .5, (x + .5) / ppm / fiche['taille'][0] * b.shape[1] - .5
        out.append(cv2.remap(np.pad(b, ((4, 4), (4, 4), (0, 0)), 'wrap').astype(np.float32), np.mod(x, b.shape[1]) + 4, np.mod(y, b.shape[0]) + 4, cv2.INTER_LINEAR))
    return eclairer(*out, fiche['moyenne'], teinte, **k)


def planches(noms, f=None):
    """pour chaque couche : trois carreaux sur trois, le mur de 12 m sur 7 (ou le toit de 10 m) vu de 15 m, un mètre de près sous trois soleils"""
    for n in noms:
        fiche, C, R = lue(n, f)
        T, pres = TEINTES[n], .8 if n == 'bois' else 1.4
        g = vue(C, R, fiche, 3 * fiche['taille'][0], 3 * fiche['taille'][1], 960 / 3 / fiche['taille'][1], T[0])
        d = vue(C, R, fiche, *((10, 7) if n == 'tuiles' else (12, 7)), 68.5, T[1], haut=35, azimut=120)
        a = [vue(C, R, fiche, pres, pres, 460 / pres, T[i], haut=h, azimut=z) for i, (h, z) in enumerate(((16, 180), (16, 90), (50, 45)))]
        h = max(g.shape[0], d.shape[0] + 470)
        P = np.full((h, g.shape[1] + 10 + max(d.shape[1], 1400), 3), .08, np.float32)
        P[:g.shape[0], :g.shape[1]] = g
        P[:d.shape[0], g.shape[1] + 10:g.shape[1] + 10 + d.shape[1]] = d
        for i, q in enumerate(a):
            x = g.shape[1] + 10 + i * 470
            P[d.shape[0] + 10:d.shape[0] + 10 + q.shape[0], x:x + q.shape[1]] = q
        cv2.imwrite(os.path.join(PLANCHES, 'planche-%s.png' % n), octet(P * 255)[..., ::-1])
        dire(os.path.join(PLANCHES, 'planche-%s.png' % n), P.shape)


def controle(f=None):
    """raccords, signe des normales, moyennes à toutes les tailles, écarts aux cartes d’avant l’encodage"""
    f = f or LIVRE
    fiche = ouvrir_paquet(f)[0]
    dire('%s  %.3f Mo' % (f, os.path.getsize(f) / 1e6))
    for i, t in enumerate(fiche['couches']):
        voulu = niveaux(cartes(t['id'])[1])
        L = [[relire(f, q, i, p).astype(np.float32) / 255 for p in range(len(fiche['images'][q]['niveaux']))] for q in ('couleur', 'relief')]
        derive = max(np.abs(lin(a[..., :3]).mean((0, 1)) / np.array(t['moyenne']) - 1).max() for a in L[0])
        C, R = L[0][0], L[1][0]
        bords, pas = [], (t.get('files') or t.get('planches') or KC // 8, t.get('rangs') or KC // 8)      # l’écart au raccord, rapporté à celui des lignes de même nature : bords de blocs, joints des tuiles, des planches
        for a in (C, R):
            for b, m in ((a, pas[0]), (a.swapaxes(0, 1), pas[1])):
                e = np.abs(b - np.roll(b, 1, 1)).mean((0, 2))
                e = sum(np.roll(e, q) for q in range(-8, 9)) if m == t.get('rangs') else e              # le bout des tuiles n’est pas aligné : on regarde trois centimètres autour
                bords.append(e[0] / e[np.round(np.arange(1, m) * len(e) / m).astype(int)].mean())
        n = R[..., :2] * 2 - 1
        z = np.sqrt(np.clip(1 - (n ** 2).sum(-1), .02, 1))
        h = mise(C[..., 3], K, K) * t['relief']
        s = 2 * t['taille'][0] / KC
        gx, gy = pentes(flou(h, s, t['taille']), t['taille'])
        x, y = flou(-n[..., 0] / z, s, t['taille']), flou(-n[..., 1] / z, s, t['taille'])
        accord = [float(np.corrcoef(a.ravel(), b.ravel())[0, 1]) for a, b in ((gx, x), (gy, y))]
        m = voulu['relief'][0][..., :2].astype(np.float32) / 127.5 - 1
        m, q = (np.dstack([a, np.sqrt(np.clip(1 - (a ** 2).sum(-1), .02, 1))]) for a in (m, n))
        angle = np.degrees(np.arccos(np.clip((m * q).sum(-1) / np.linalg.norm(m, axis=-1) / np.linalg.norm(q, axis=-1), -1, 1))).mean()
        db = 10 * np.log10(1 / ((C - voulu['couleur'][0] / 255.)[..., :3] ** 2).mean())
        dire('%-12s raccord %s  pentes et hauteur (droite, haut) %+.2f %+.2f  moyenne : au pire %.2f %%  couleur %.1f dB  normale %.1f°  rugosité %.3f  creux %.3f'
             % (t['id'], ' '.join('%.2f' % b for b in bords), *accord, 100 * derive, db, angle, R[..., 2].mean(), R[..., 3].mean()))


if __name__ == '__main__':
    e = sys.argv[1:] or ['?']
    noms = [n for n in e if n in COUCHES] or list(COUCHES)
    nombre = next((float(x) for x in e if x.replace('.', '').isdigit()), 98.)
    etapes = [x for x in e if x not in COUCHES and not x.replace('.', '').isdigit()]
    faire = {'telecharger': telecharger, 'fabriquer': lambda: fabriquer(noms), 'paquet': lambda: paquet(nombre), 'planches': lambda: planches(noms), 'controle': lambda: controle(os.path.join(TRAVAIL, 'essai.bin') if nombre < 98 else None), 'apercu': lambda: planches(noms, '')}
    for x in list(faire)[:5] if etapes == ['tout'] else etapes:
        if x not in faire:
            sys.exit('étapes : ' + ', '.join(faire) + ' (ou « tout »)')
        faire[x]()
