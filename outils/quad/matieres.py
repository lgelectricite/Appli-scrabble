#!/usr/bin/env python3
"""Crampons : les matières du sol, data/quad/matieres/ (docs/JEU-QUAD.md, § 3.2).

    ATELIER=/chemin/de/travail python3 outils/quad/matieres.py <étape>…      étapes, dans l’ordre : telecharger, fabriquer, planches, controle, rendus (ou « tout »)

Entrées : photographies de sols CC0 (Poly Haven, ambientCG), en 2 048², gardées dans ATELIER/matieres/src.
Sorties : couleur.webp (carreaux de 512², vraie couleur, opaque), relief.webp (planche grise : normale x, normale y, hauteur, rugosité) et matieres.json.

Idées directrices
- Tout se calcule en lumière linéaire et en mètres. La hauteur d’une photographie de sol n’a pas d’unité : on la retrouve en comparant sa pente à celle de la carte
  de normales, qui, elle, est vraie. Les pentes se moyennent (jamais les normales), la hauteur reste juste à toutes les échelles.
- Un carreau de deux mètres se voit cent fois dans l’image. On ôte donc ce que l’œil retrouve : grandes taches, objets seuls de leur espèce, lumière du jour de la
  prise de vue. On garde le grain, les cailloux, les fissures : bande par bande, du plus fin au plus large.
- La teinte moyenne est celle que les photos aériennes de l’IGN montrent aux trois endroits, ramenée à un vrai pouvoir réfléchissant par la même courbe que
  js/sim/monde.js : le sol proche et le sol lointain ont la même couleur.
- Les mélanges (herbe, litière, boue) se font par la hauteur : la paille dépasse de la terre, les feuilles se posent sur les aiguilles.

Conventions : première ligne en haut, normales « OpenGL » (y vers le haut de l’image), hauteur centrée (0,5 = sol moyen) avec son étendue en mètres dans
matieres.json, rugosité et « moyenne » linéaires.
"""
import io, json, os, subprocess, sys, time, zipfile
import numpy as np

ICI = os.path.dirname(os.path.abspath(__file__))
DEPOT = os.path.dirname(os.path.dirname(ICI))
ATELIER = os.environ.get('ATELIER') or os.path.join(os.path.dirname(DEPOT), 'atelier')
BASE = os.path.join(ATELIER, 'matieres')
SRC, TRAVAIL, PLANCHES = (os.path.join(BASE, n) for n in ('src', 'travail', 'planches'))
SORTIE = os.path.join(DEPOT, 'data', 'quad', 'matieres')
G = 1024                                    # pixels de travail par carreau
K = 512                                     # pixels livrés par carreau


def dire(*a): print(*a, flush=True)


# ======================================================================================================================= 1. téléchargement
def lire(url, essais=5):
    import requests
    e = None
    for i in range(essais):
        try:
            r = requests.get(url, timeout=180, headers={'User-Agent': 'map-fetch/1.0'})
            if r.status_code == 200:
                return r.content
            e = r.status_code
            if e in (403, 404):
                break
        except requests.RequestException as x:
            e = repr(x)[:200]
        time.sleep(2 * (i + 1))
    raise RuntimeError('%s : %s' % (url, e))


def poser(f, octets):
    os.makedirs(os.path.dirname(f), exist_ok=True)
    with open(f + '.part', 'wb') as s:
        s.write(octets)
    os.replace(f + '.part', f)


def fichiers_ph(ident):
    """les cinq cartes d’une matière de Poly Haven, en 2 048²"""
    d = os.path.join(SRC, 'ph', ident)
    liste = os.path.join(d, 'fichiers.json')
    if not os.path.exists(liste):
        poser(liste, lire('https://api.polyhaven.com/files/' + ident))
    j, out = json.load(open(liste)), {}
    for cle, noms, sortes in (('c', ('Diffuse', 'diffuse', 'Color', 'col_01', 'col_1', 'diff', 'Col', 'coll1'), ('jpg', 'png')), ('n', ('nor_gl',), ('jpg', 'png')),
                              ('h', ('Displacement',), ('png', 'jpg')), ('r', ('Rough', 'rough'), ('jpg', 'png')), ('a', ('AO', 'ao'), ('jpg', 'png'))):
        n = next((x for x in noms if x in j), None)
        if n is None:
            continue
        res = '2k' if '2k' in j[n] else '1k'
        e = next(x for x in sortes if x in j[n][res])
        u = j[n][res][e]['url']
        if not u.startswith('https://dl.polyhaven.org/'):
            raise RuntimeError('adresse inattendue : ' + u)
        f = os.path.join(d, '%s_%s.%s' % (n, res, e))
        if not os.path.exists(f):
            poser(f, lire(u))
        out[cle] = f
    return out


def fichiers_acg(ident):
    """les cinq cartes d’une matière d’ambientCG, en 2 048² (archive : on n’en sort que les images)"""
    d = os.path.join(SRC, 'acg', ident)
    os.makedirs(d, exist_ok=True)
    if not any(x.endswith('_Color.jpg') for x in os.listdir(d)):
        z = zipfile.ZipFile(io.BytesIO(lire('https://ambientcg.com/get?file=%s_2K-JPG.zip' % ident)))
        for n in z.namelist():
            if n.lower().endswith('.jpg') and '/' not in n and '..' not in n:
                poser(os.path.join(d, n), z.read(n))
    f = lambda s: next((os.path.join(d, x) for x in sorted(os.listdir(d)) if x.endswith(s + '.jpg')), None)
    return {k: f(s) for k, s in (('c', '_Color'), ('n', '_NormalGL'), ('h', '_Displacement'), ('r', '_Roughness'), ('a', '_AmbientOcclusion')) if f(s)}


def fichiers(ident):
    return fichiers_acg(ident) if ident[0].isupper() else fichiers_ph(ident)


# ======================================================================================================================= 2. images, filtres (tout est raccordable)
def lin(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4).astype(np.float32)
def srvb(c): return np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - .055).astype(np.float32)
def clarte(c): return c[..., 0] * .2126 + c[..., 1] * .7152 + c[..., 2] * .0722
def lisse(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def ouvrir(f, gris):
    import cv2
    cv2.setNumThreads(2)
    a = cv2.imread(f, cv2.IMREAD_UNCHANGED)
    if a is None:
        raise RuntimeError('image illisible : ' + f)
    a = a.astype(np.float32) / (65535. if a.dtype == np.uint16 else 255.)
    if a.ndim == 3:
        a = a[..., 2::-1]
        return a[..., 1] if gris else a
    return a if gris else np.repeat(a[..., None], 3, 2)


def reduire(a, n):
    """moyenne exacte par blocs"""
    k = a.shape[0] // n
    return a.reshape((n, k, n, k) + a.shape[2:]).mean((1, 3)).astype(np.float32)


def flou(a, s):
    """flou gaussien d’écart type s pixels, sur le tore"""
    n = a.shape[0]
    f = np.fft.fftfreq(n)[:, None] ** 2
    g = np.exp(-2 * np.pi ** 2 * s * s * (f + (np.fft.rfftfreq(n)[None] ** 2)))
    if a.ndim == 2:
        return np.fft.irfft2(np.fft.rfft2(a) * g, s=a.shape).astype(np.float32)
    return np.stack([flou(a[..., i], s) for i in range(a.shape[2])], 2)


def bruit(graine, taille, echelle, octaves=3):
    """taches raccordables, moyenne 0, écart type 1 ; « echelle » : largeur en mètres des plus grandes"""
    r, n = np.random.default_rng(graine), 0
    for o in range(octaves):
        b = flou(r.standard_normal((G, G)).astype(np.float32), echelle / 2 ** o / taille * G / 3.2)
        n = n + b / b.std() * .55 ** o
    n -= n.mean()
    return n / n.std()


def pentes(h, taille):
    """pente vers la droite et vers le haut de l’image"""
    p = 2 * taille / h.shape[0]
    return (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / p, (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / p


# ======================================================================================================================= 3. une photographie de sol
class Couche:
    """c couleur linéaire, sx et sy pentes (droite, haut), h hauteur en mètres (moyenne 0), r rugosité, a creux (1 = à découvert), taille du carreau en mètres"""
    def __init__(o, **k): o.__dict__.update(k)
    def copie(o, **k): d = dict(o.__dict__); d.update(k); return Couche(**d)


def couche(ident, taille, native=None):
    """native : vraie largeur de la photographie quand on l’agrandit un peu (les cotes suivent, les pentes restent)"""
    f = fichiers(ident)
    n = ouvrir(f['n'], False) * 2 - 1
    z = np.maximum(n[..., 2], .12)
    sx, sy = np.clip(-n[..., 0] / z, -6, 6), np.clip(-n[..., 1] / z, -6, 6)
    m = Couche(ident=ident, taille=taille, c=reduire(lin(ouvrir(f['c'], False)), G), sx=reduire(sx, G), sy=reduire(sy, G), h=reduire(ouvrir(f['h'], True), G),
               r=reduire(ouvrir(f['r'], True), G), a=reduire(ouvrir(f['a'], True), G) if 'a' in f else np.ones((G, G), np.float32))
    m.sx -= m.sx.mean(); m.sy -= m.sy.mean()
    # la vraie hauteur : celle dont les pentes ressemblent le plus à celles des normales
    h, u, v = reduire(m.h, 512), reduire(m.sx, 512), reduire(m.sy, 512)
    gx, gy = pentes(h, taille)
    x, y = np.concatenate([gx.ravel(), gy.ravel()]), np.clip(np.concatenate([u.ravel(), v.ravel()]), -3, 3)
    s = float((x * y).sum() / (x * x).sum())
    m.accord = float((x * y).sum() / np.sqrt((x * x).sum() * (y * y).sum()))
    m.h = (m.h - m.h.mean()) * s
    m.lumiere = jour(m)
    return m


def jour(m):
    """lumière du jour restée dans la photographie : dans quel sens, et de combien, la clarté suit-elle la pente ?"""
    l = np.log(clarte(m.c) + 1e-3)
    l = l - flou(l, 12)
    sx, sy = np.clip(m.sx, -1, 1), np.clip(m.sy, -1, 1)
    A = np.stack([sx.ravel(), sy.ravel(), np.ones(sx.size, np.float32)], 1)[::7]
    k = np.linalg.lstsq(A, l.ravel()[::7], rcond=None)[0]
    return float(k[0]), float(k[1])


def eteindre(m):
    """ôte cette lumière"""
    kx, ky = m.lumiere
    e = np.exp(np.clip(-(kx * np.clip(m.sx, -1, 1) + ky * np.clip(m.sy, -1, 1)), -.7, .7))
    m.c = m.c * e[..., None]
    return m


def tourner(m, q):
    """quarts de tour (sens inverse des aiguilles d’une montre) : les pentes tournent avec l’image"""
    r = lambda a: np.rot90(a, q).copy()
    x, y = r(m.sx), r(m.sy)
    x, y = [(x, y), (-y, x), (-x, -y), (y, -x)][q % 4]
    return m.copie(c=r(m.c), sx=x, sy=y, h=r(m.h), r=r(m.r), a=r(m.a))


def decaler(m, dx, dy):
    r = lambda a: np.roll(a, (int(dy * G), int(dx * G)), (0, 1))
    return m.copie(c=r(m.c), sx=r(m.sx), sy=r(m.sy), h=r(m.h), r=r(m.r), a=r(m.a))


def paver(m, k):
    """k × k fois le même carreau dans un carreau k fois plus large"""
    r = lambda a: reduire(np.tile(a, (k, k) + (1,) * (a.ndim - 2)), G)
    return m.copie(taille=m.taille * k, c=r(m.c), sx=r(m.sx), sy=r(m.sy), h=r(m.h), r=r(m.r), a=r(m.a))


# ----------------------------------------------------------------------------------------------------------------------- couleur
def bandes(a, taille, larges=(.02, .04, .08, .16, .32, .64)):
    """du plus fin au plus large, puis le fond"""
    g, out = a, []
    for l in larges:
        b = flou(a, l / taille * G / 2.6)
        out.append(g - b)
        g = b
    return out, g


def calmer(a, taille, gains, coupe):
    """chaque bande a son gain ; ce qui dépasse « coupe » écarts types est ramené en douceur : plus d’objet que l’œil reconnaît d’un carreau à l’autre"""
    d, fond = bandes(a, taille)
    s = fond.mean() + (fond - fond.mean()) * gains[-1]
    for b, g in zip(d, gains):
        e = b.std() * coupe + 1e-6
        s = s + e * np.tanh(b / e) * g
    return s


def etalonner(m, cible, gains=(1, 1, 1, .85, .45, .15, .0), coupe=3.2, contraste=1., teintes=1., plancher=.0):
    """clarté par bandes, puis teinte moyenne = cible. « teintes » : part gardée des différences de couleur ; « plancher » relève les ombres"""
    l = np.log(np.maximum(clarte(m.c), 2e-3))
    u, v = np.log(np.maximum(m.c[..., 0], 1e-3)) - l, np.log(np.maximum(m.c[..., 2], 1e-3)) - l
    q = lisse(-2.6, -1.2, l - l.mean())                     # dans le noir, la couleur d’une photographie n’est que du bruit
    u, v = u.mean() + (u - u.mean()) * q, v.mean() + (v - v.mean()) * q
    l = calmer(l, m.taille, gains, coupe) * contraste
    gc = [g * teintes for g in gains[:3]] + [g * teintes * .9 for g in gains[3:]]
    u, v = calmer(u, m.taille, gc, coupe * .75), calmer(v, m.taille, gc, coupe * .75)
    y = np.exp(l - l.mean())
    if plancher:
        y = plancher + (1 - plancher) * y
    y /= y.mean()
    c = np.asarray(cible, np.float32)
    yc = float(clarte(c[None])[0])
    r, b = np.exp(u - u.mean()) * c[0] / yc, np.exp(v - v.mean()) * c[2] / yc
    r, b = np.clip(r, .1, 4), np.clip(b, .02, 3)
    g = np.maximum((1 - .2126 * r - .0722 * b) / .7152, .05)
    p = np.stack([r, g, b], 2) * (y * yc)[..., None]
    for _ in range(4):
        p = np.clip(p * (c / p.mean((0, 1))), .004, .92)
    m.c = p.astype(np.float32)
    return m


def brouiller(m, graine, echelle=.5, relief=None):
    """la même matière tournée d’un quart et décalée, posée par plaques sur elle-même : plus de lignes ni de rangs qui se répondent d’un carreau à l’autre"""
    b = decaler(tourner(m, 1), .37, .61)
    e = float(m.h.std())
    return poser_sur(m, b, (relief or 2.2 * e) * bruit(graine, m.taille, echelle), 1.2 * e)


def aplatir(m, gains):
    """relief : un gain par bande (les mêmes que la clarté) ; pentes et hauteur subissent le même filtre et restent d’accord. Le large appartient au terrain"""
    def f(a):
        d, fond = bandes(a, m.taille)
        return (sum(b * g for b, g in zip(d, gains)) + (fond - fond.mean()) * gains[-1]).astype(np.float32)
    m.sx, m.sy, m.h = f(m.sx), f(m.sy), f(m.h)
    return m


def rugueux(m, moyenne, ecart, creux=0.):
    """rugosité linéaire : la carte de la photographie, recalée ; « creux » : ce que perdent les creux (eau, limon lissé)"""
    r = m.r - flou(m.r, .3 / m.taille * G)
    r = r / (r.std() + 1e-6) * ecart
    if creux:
        k = lisse(-1.6, .8, m.h / (m.h.std() + 1e-9))
        r = r - creux * (1 - k)
    m.r = np.clip(r - r.mean() + moyenne, .12, 1).astype(np.float32)
    return m


# ----------------------------------------------------------------------------------------------------------------------- mélange par la hauteur
def poser_sur(A, B, seuil, douceur):
    """B se pose sur A là où il dépasse : seuil (m, image ou nombre) > 0 favorise B ; douceur : largeur du passage en mètres de hauteur"""
    d = B.h + seuil - A.h
    w = lisse(-douceur, douceur, d)
    q = w[..., None]
    h = A.h * (1 - w) + (B.h + seuil) * w
    dx, dy = pentes(flou(w, .7), A.taille)
    e = np.clip(B.h + seuil - A.h, -.02, .02)
    return A.copie(c=A.c * (1 - q) + B.c * q, sx=A.sx * (1 - w) + B.sx * w + dx * e, sy=A.sy * (1 - w) + B.sy * w + dy * e, h=h - h.mean(), r=A.r * (1 - w) + B.r * w,
                   a=A.a * (1 - w) + B.a * w, part=float(w.mean()))


def groupes(masque):
    """numérote les taches d’un masque, sur le tore"""
    from scipy import ndimage
    n, k = ndimage.label(masque)
    if not k:
        return []
    p = list(range(k + 1))
    def racine(i):
        while p[i] != i:
            i = p[i]
        return i
    for u, v in ((n[0], n[-1]), (n[:, 0], n[:, -1])):
        for i, j in set(zip(u.tolist(), v.tolist())):
            if i and j:
                p[racine(i)] = racine(j)
    r = np.array([racine(i) for i in range(k + 1)])
    n = r[n]
    return [n == i for i in np.unique(n) if i]


def singularites(m, large=.07):
    """ce que l’œil retrouve d’un carreau à l’autre : endroits plus sombres, plus clairs, plus contrastés ou plus creusés que le reste (écarts à la médiane)"""
    s = large / m.taille * G
    l = np.log(clarte(m.c) + .004)
    l = l - flou(l, .5 / m.taille * G)
    u = np.log((m.c[..., 0] + .01) / (m.c[..., 1] + .01))
    e = 0
    for v in (np.abs(flou(l, s)), np.abs(flou(u - flou(u, .5 / m.taille * G), s)), flou((l - flou(l, s)) ** 2, s) ** .5, flou(np.clip(m.sx, -2, 2) ** 2 + np.clip(m.sy, -2, 2) ** 2, s) ** .5, np.abs(flou(m.h, s))):
        d = np.median(v)
        e = np.maximum(e, (v - d) / (np.median(np.abs(v - d)) * 1.48 + 1e-9))
    return e


def homogene(m, seuil=2.6, tours=2, graine=1, droit=False, large=.07):
    """remplace les singularités par un autre morceau de la même photographie, choisi pour sa banalité et raccordé par la hauteur. droit : morceaux pris sur la même ligne"""
    r = np.random.default_rng(graine)
    marge = .02 / m.taille * G
    n = 0
    for _ in range(tours):
        S = singularites(m, large)
        M = flou((S > seuil).astype(np.float32), marge) > .12
        for g in groupes(M):
            w = np.clip(flou(g.astype(np.float32), marge) * 1.7, 0, 1)
            if w.sum() < 30:
                continue
            best = None
            for _k in range(60):
                d = (int(r.integers(G)) if not droit else 0, int(r.integers(G)))
                c = float((np.roll(S, d, (0, 1)) * w).sum())
                if best is None or c < best[0]:
                    best = (c, d)
            R = lambda a, d=best[1]: np.roll(a, d, (0, 1))
            dh = R(m.h) - m.h
            q = lisse(0, 1, np.clip(w * 1.6 - .3 + np.clip(dh / (m.h.std() * 3 + 1e-9), -.3, .3), 0, 1))
            m = m.copie(c=m.c + (R(m.c) - m.c) * q[..., None], sx=m.sx + (R(m.sx) - m.sx) * q, sy=m.sy + (R(m.sy) - m.sy) * q, h=m.h + dh * q, r=m.r + (R(m.r) - m.r) * q)
            n += 1
    m.reprises = n
    return m


def recoudre(m, large=.05):
    """photographie dont le haut et le bas ne se raccordent pas tout à fait : une bande prise au milieu, au bord irrégulier, couvre la couture"""
    y = np.abs((np.arange(G)[:, None] / G + .5) % 1 - .5) * m.taille
    w, n = lisse(large, .5 * large, y + .3 * large * bruit(61, m.taille, .12)), decaler(m, .31, .5)
    q = lisse(0, 1, np.clip(w * 1.6 - .3 + np.clip((n.h - m.h) / (m.h.std() * 3 + 1e-9), -.3, .3), 0, 1))
    return m.copie(c=m.c + (n.c - m.c) * q[..., None], sx=m.sx + (n.sx - m.sx) * q, sy=m.sy + (n.sy - m.sy) * q, h=m.h + (n.h - m.h) * q, r=m.r + (n.r - m.r) * q)


# ======================================================================================================================= 4. la teinte : ce que montre l’IGN
def reflet(photo):
    """pouvoir réfléchissant d’un sol d’après sa valeur (linéaire) dans la photo aérienne : la courbe de js/sim/monde.js"""
    a = np.asarray(photo, float)
    a = a / (1 + 1.15 * a)
    y = a @ [.30, .59, .11]
    return tuple(np.round(np.maximum(0, y + (a - y) * 1.16) * 1.10, 4))


# ======================================================================================================================= 5. les quatorze matières
RELIEF = (1, 1, 1, 1, .8, .5, .15)            # réglage d’office du relief : le fin intact, les bosses de plus de 60 cm laissées au terrain


def m_calcaire():
    # la même dalle, tournée d’un quart par plaques : le réseau de fissures n’a plus ni sens ni rang que l’on retrouve
    m = homogene(brouiller(aplatir(eteindre(couche('marble_rock_01', 2.0)), RELIEF), 33, .6), 3.8)
    return rugueux(etalonner(m, (.335, .325, .290), gains=(1, 1, 1, .9, .6, .25, 0), coupe=2.2, contraste=1.05, teintes=.8), .86, .05)


def m_rhyolite():
    m = homogene(aplatir(eteindre(couche('rock_face', 2.4)), RELIEF), 3.6)
    l = tourner(couche('tiger_rock', 2.4), 1)              # lichens gris et croûtes sombres, pris à une autre roche rouge
    m.c = m.c * np.clip(l.c / l.c.mean((0, 1)), .25, 2.5) ** .4
    return rugueux(etalonner(m, (.208, .111, .076), gains=(1.1, 1.1, 1, .8, .45, .15, 0), coupe=2.8, contraste=1.15, teintes=.9), .84, .05)


def m_pierrier():
    m = homogene(homogene(recoudre(aplatir(eteindre(couche('rocks_ground_01', 2.0)), RELIEF)), 2.4, 3, large=.10), 2.8, 2, 5, large=.05)
    return rugueux(etalonner(m, (.300, .283, .240), gains=(1, 1, .95, .75, .4, .15, 0), coupe=2.1, teintes=.6, contraste=1.1), .86, .04)


def m_gravier():
    m = homogene(aplatir(eteindre(couche('Ground022', 2.0)), RELIEF), 3.0, large=.05)
    return rugueux(etalonner(m, (.385, .352, .278), contraste=1.25, teintes=.5), .90, .04)


def m_galets():
    m = homogene(aplatir(eteindre(couche('ganges_river_pebbles', 2.16)), RELIEF), 3.8, 1)
    return rugueux(etalonner(m, (.345, .330, .285), coupe=2.2, contraste=1.05, teintes=.62), .72, .06)


def m_sable():
    m = homogene(aplatir(eteindre(couche('sand_03', 2.0)), (1.2, 1.1, 1, 1, .8, .5, .1)), 3.0)
    return rugueux(etalonner(m, (.360, .328, .250), gains=(1.6, 1.5, 1.2, .8, .4, .1, 0)), .93, .02)


def m_terre():
    m = homogene(aplatir(eteindre(couche('rocky_trail_02', 2.0)), RELIEF), 2.4, 3, large=.06)
    return rugueux(etalonner(m, (.340, .262, .176), contraste=1.35, teintes=.6), .92, .03)


def m_herbe():
    t = 2.2
    terre = etalonner(eteindre(tourner(couche('rocky_trail_02', t), 1)), (.175, .125, .080), contraste=1.2, teintes=.5)
    paille = etalonner(eteindre(couche('withered_grass', t)), (.270, .222, .126), contraste=1.45, teintes=.7)
    verte = etalonner(eteindre(couche('grass_ground', t)), (.168, .148, .078), contraste=1.5, teintes=.5)
    m = poser_sur(terre, paille, .0042 + .0032 * bruit(3, t, .16), .003)
    m = poser_sur(m, verte, -.0030 + .0024 * bruit(8, t, .09), .006)
    m = homogene(aplatir(m, RELIEF), 2.6, 3)
    return rugueux(etalonner(m, (.212, .171, .100), gains=(1, 1, 1, .7, .3, .08, 0)), .95, .02)          # après le mélange : ses plaques ne doivent pas se répondre d’un carreau à l’autre


def m_litiere():
    aig = etalonner(eteindre(couche('forrest_ground_03', 2.0)), (.137, .087, .052), contraste=1.6, teintes=.8)
    fe = etalonner(eteindre(couche('winter_leaves', 2.0)), (.168, .115, .068), contraste=1.15, teintes=1.)
    m = poser_sur(aig, fe, .0006 + .0020 * bruit(5, 2.0, .09), .0015)
    m = homogene(aplatir(m, RELIEF), 2.8)
    return rugueux(etalonner(m, (.145, .096, .058), gains=(1, 1, 1, .7, .3, .08, 0)), .90, .03)


def m_boue():
    a, b = paver(couche('brown_mud_03', 1.3), 2), paver(couche('brown_mud_02', 1.3), 2)
    m = poser_sur(a, decaler(tourner(b, 1), .13, .31), .012 * bruit(11, 2.6, .9), .006)
    m = aplatir(poser_sur(m, decaler(tourner(a, 2), .37, .21), .014 * bruit(12, 2.6, .9), .006), RELIEF)
    m.lumiere = (0, 0)
    m = rugueux(etalonner(homogene(m, 3.0), (.150, .124, .092), teintes=.7, contraste=.9), .62, .06)
    # l’eau et le limon remplissent les creux : plus lisses, plus sombres, à plat
    niveau = np.percentile(m.h, 16)
    w = lisse(.0015, -.0025, m.h - niveau)
    p = 1 - w * .93
    m.sx, m.sy, m.h = m.sx * p, m.sy * p, np.maximum(m.h, niveau - .002)
    m.h -= m.h.mean()
    m.r = m.r * (1 - w) + .16 * w
    m.c = m.c * (1 - .42 * w[..., None])
    return m


def m_goudron():
    m = homogene(aplatir(eteindre(couche('Asphalt031', 2.0)), RELIEF), 2.6)
    return rugueux(etalonner(m, (.184, .185, .176), gains=(.65, 1.05, 1.3, 1, .5, .2, 0), contraste=1.15), .84, .04)


def m_pierre():
    m = aplatir(eteindre(couche('stone_wall', 2.0)), (1, 1, 1, 1, 1, .6, .2))
    return rugueux(etalonner(m, (.315, .285, .225), gains=(1, 1, 1, 1, .8, .3, 0), teintes=.9), .88, .04)


def m_bois():
    """bois gris et fendu, sans joints : il va aux rondins comme aux planches. La photographie ne fait qu’un demi-mètre : on en fait un mètre, par longues bandes glissées dans
    le fil, dont les bords suivent les fentes"""
    m = paver(eteindre(tourner(couche('rough_wood', .5), 1)), 2)
    m.lumiere = (0, 0)
    y = np.arange(G, dtype=np.float32)[:, None] / G + .010 * bruit(41, 1.0, .3)
    for a, b, dx in ((.05, .19, .23), (.31, .44, .41), (.44, .60, .11), (.72, .91, .33)):
        n, q = decaler(m, dx, 0), lisse(-.004, .004, np.minimum(y - a, b - y))
        gx, gy = pentes(q, 1.0)
        m = m.copie(c=m.c + (n.c - m.c) * q[..., None], sx=m.sx + (n.sx - m.sx) * q + gx * (n.h - m.h), sy=m.sy + (n.sy - m.sy) * q + gy * (n.h - m.h), h=m.h + (n.h - m.h) * q,
                    r=m.r + (n.r - m.r) * q, a=m.a + (n.a - m.a) * q)
        # une fente de séchage court le long de chaque bord, plus ou moins ouverte
        e = np.exp(-(np.minimum(np.abs(y - a), np.abs(y - b)) / .0016) ** 2) * lisse(-.9, .8, bruit(50 + int(100 * a), 1.0, .4))
        gx, gy = pentes(-.004 * e, 1.0)
        m = m.copie(c=m.c * (1 - .72 * e[..., None]), sx=m.sx + gx, sy=m.sy + gy, h=m.h - .004 * e)
    m = aplatir(m, (1, 1, 1, 1, .9, .6, 0))
    return rugueux(etalonner(m, (.215, .180, .138), gains=(1.1, 1.1, 1, .8, .5, .25, 0), coupe=1.7, contraste=1.15, teintes=.6), .82, .05)


def m_labour():
    m = homogene(brouiller(aplatir(eteindre(couche('farm_soil', 2.0)), (1, 1, 1, .9, .6, .3, 0)), 21), 2.8)
    return rugueux(etalonner(m, (.160, .088, .055), gains=(1, 1, 1, .8, .35, .1, 0), teintes=.6), .95, .02)


NATURES = ('calcaire', 'rhyolite', 'pierrier', 'gravier', 'galets', 'sable', 'terre', 'herbe', 'litiere', 'boue', 'goudron', 'pierre', 'bois', 'labour')
SOURCES = {                                  # photographies employées : la première donne le relief ou le fond, les suivantes s’y mêlent
    'calcaire': 'marble_rock_01', 'rhyolite': 'rock_face, tiger_rock', 'pierrier': 'rocks_ground_01', 'gravier': 'Ground022', 'galets': 'ganges_river_pebbles',
    'sable': 'sand_03', 'terre': 'rocky_trail_02', 'herbe': 'withered_grass, grass_ground, rocky_trail_02', 'litiere': 'forrest_ground_03, winter_leaves',
    'boue': 'brown_mud_03, brown_mud_02', 'goudron': 'Asphalt031', 'pierre': 'stone_wall', 'bois': 'rough_wood', 'labour': 'farm_soil'}


def telecharger():
    for i in sorted({x for l in SOURCES.values() for x in l.split(', ')}):
        dire(i, len(fichiers(i)), 'cartes')


def fabriquer(noms):
    os.makedirs(TRAVAIL, exist_ok=True)
    for n in noms:
        t = time.time()
        m = globals()['m_' + n]()
        h = reduire(m.h, K)
        np.savez(os.path.join(TRAVAIL, n + '.npz'), c=reduire(m.c, K), sx=reduire(m.sx, K), sy=reduire(m.sy, K), h=h, r=reduire(m.r, K), taille=m.taille)
        dire('%-9s %.2f m  relief %.1f cm (2-98 %% : %.1f)  lumière du jour %+.2f %+.2f  accord pente/hauteur %.2f  part posée %.2f  reprises %d  %.0f s' % (
            n, m.taille, 100 * (h.max() - h.min()), 100 * (np.percentile(h, 98) - np.percentile(h, 2)), *m.lumiere, m.accord, getattr(m, 'part', 0),
            getattr(m, 'reprises', 0), time.time() - t))


# ======================================================================================================================= 6. planches livrées
def webp(a, qualite, **reglages):
    """WebP réglé finement (libwebp de Pillow, par ctypes) : même quantité de bits partout, filtre anti-blocs léger. À défaut, l’enregistrement ordinaire de Pillow"""
    from PIL import Image
    a = np.ascontiguousarray(np.repeat(a[..., None], 3, 2) if a.ndim == 2 else a)
    try:
        return webp_fin(a, qualite, reglages)
    except (OSError, IndexError, AttributeError, RuntimeError) as x:
        dire('  codeur fin indisponible (%s) : Pillow ordinaire' % x)
        b = io.BytesIO()
        Image.fromarray(a).save(b, 'WEBP', quality=qualite, method=6)
        return b.getvalue()


def webp_fin(a, qualite, reglages):
    import ctypes as C, glob, PIL
    d = os.path.join(os.path.dirname(os.path.dirname(PIL.__file__)), 'pillow.libs')
    for f in glob.glob(d + '/libsharpyuv*'):
        C.CDLL(f, mode=C.RTLD_GLOBAL)
    L = C.CDLL(sorted(glob.glob(d + '/libwebp-*'))[0])
    I, P, ABI = C.c_int, C.c_void_p, 0x020f

    class Reglage(C.Structure):
        _fields_ = [('lossless', I), ('quality', C.c_float)] + [(n, I) for n in ('method', 'image_hint', 'target_size')] + [('target_PSNR', C.c_float)] + [(n, I) for n in (
            'segments sns_strength filter_strength filter_sharpness filter_type autofilter alpha_compression alpha_filtering alpha_quality pass_ show_compressed preprocessing '
            'partitions partition_limit emulate_jpeg_size thread_level low_memory near_lossless exact use_delta_palette use_sharp_yuv qmin qmax').split()]

    class Dessin(C.Structure):
        _fields_ = [(n, I) for n in ('use_argb', 'colorspace', 'width', 'height')] + [(n, P) for n in 'yuv'] + [('y_stride', I), ('uv_stride', I), ('a', P), ('a_stride', I),
                    ('pad1', C.c_uint32 * 2), ('argb', P), ('argb_stride', I), ('pad2', C.c_uint32 * 3), ('writer', P), ('custom_ptr', P), ('extra_info_type', I), ('extra_info', P),
                    ('stats', P), ('error_code', I), ('progress_hook', P), ('user_data', P), ('pad3', C.c_uint32 * 3), ('pad4', P), ('pad5', P), ('pad6', C.c_uint32 * 8),
                    ('memory', P), ('memory_argb', P), ('pad7', P * 2)]

    class Tampon(C.Structure):
        _fields_ = [('mem', P), ('size', C.c_size_t), ('max_size', C.c_size_t), ('pad', C.c_uint32)]

    c, p, t = Reglage(), Dessin(), Tampon()
    if not L.WebPConfigInitInternal(C.byref(c), 0, C.c_float(qualite), ABI) or not L.WebPPictureInitInternal(C.byref(p), ABI):
        raise RuntimeError('version de libwebp')
    c.method, c.sns_strength, c.filter_strength = 6, 0, 20
    for n, v in reglages.items():
        setattr(c, n, v)
    p.width, p.height, p.use_argb = a.shape[1], a.shape[0], reglages.get('use_sharp_yuv', 0)
    if not L.WebPPictureImportRGB(C.byref(p), P(a.ctypes.data), a.shape[1] * 3):
        raise RuntimeError('image refusée')
    L.WebPMemoryWriterInit(C.byref(t))
    p.writer, p.custom_ptr = C.cast(L.WebPMemoryWrite, P).value, C.cast(C.pointer(t), P).value
    ok = L.WebPEncode(C.byref(c), C.byref(p))
    b = C.string_at(t.mem, t.size) if ok else b''
    L.WebPPictureFree(C.byref(p)); L.WebPMemoryWriterClear(C.byref(t))
    if not ok:
        raise RuntimeError('codage refusé (%d)' % p.error_code)
    return b


Q_COULEUR, Q_RELIEF = 56, 6.4
# Étendue des normales (valeur de x ou y codée par 255). Petite : normales finement codées, pour les matières lisses où l’œil voit tout ; grande : grossièrement, là où
# le grain cache l’erreur. C’est ainsi que le poids se partage. Le second nombre ôte le grain le plus fin (flou en pixels), coûteux et invisible dans le jeu.
NORMALES = {'calcaire': (.6, 0), 'rhyolite': (.7, 0), 'pierrier': (1, .3), 'gravier': (1.1, .35), 'galets': (.95, .3), 'sable': (.47, 0), 'terre': (1, .35), 'herbe': (1.1, .4),
            'litiere': (1.2, .4), 'boue': (1, .3), 'goudron': (.5, .5), 'pierre': (.96, 0), 'bois': (.8, 0), 'labour': (1.2, .4)}
octet = lambda v: np.clip(np.round(v), 0, 255).astype(np.uint8)


def coller(planche, carreau, u, v, m):
    """pose un carreau avec une marge de m pixels où il se continue lui-même : sans elle, le filtre de blocs de WebP mêlerait les bords de deux voisins et le raccord se verrait"""
    planche[v - m:v + K + m, u - m:u + K + m] = np.pad(carreau, ((m, m), (m, m)) + ((0, 0),) * (carreau.ndim - 2), 'wrap')


def planches():
    from PIL import Image
    os.makedirs(SORTIE, exist_ok=True)
    mc, md = 8, 4                                                              # marges : le filtre touche 3 pixels, et 6 en couleur, où la teinte est à demi-finesse
    pc, pd = K + 2 * mc, K + 2 * md
    table, C_, D_ = [], np.zeros((2 * pc, 7 * pc, 3), np.uint8), np.full((7 * pd, 8 * pd), 128, np.uint8)
    for i, n in enumerate(NATURES):
        d = np.load(os.path.join(TRAVAIL, n + '.npz'))
        nor, s = NORMALES[n]
        sx, sy = (flou(d['sx'], s), flou(d['sy'], s)) if s else (d['sx'], d['sy'])
        q = 1 / np.sqrt(1 + sx ** 2 + sy ** 2)
        h = flou(d['h'], 3 if n == 'goudron' else 1.4)                         # la hauteur ne sert qu’à mêler deux matières : inutile de payer son grain
        rel = round(float(np.percentile(np.abs(h), 99.8)) * 2.04, 4)
        u, v = mc + i % 7 * pc, mc + i // 7 * pc
        coller(C_, octet(srvb(d['c']) * 255), u, v, mc)
        cases = [(md + (i % 2 * 4 + j) * pd, md + i // 2 * pd) for j in range(4)]
        for (a, b), t in zip(cases, (127.5 - 127.5 * sx * q / nor, 127.5 - 127.5 * sy * q / nor, 127.5 + 255 * h / rel, 255 * flou(d['r'], 1.3))):
            coller(D_, octet(t), a, b, md)
        table.append({'id': n, 'natures': [i], 'taille': round(float(d['taille']), 3), 'moyenne': None, 'relief': rel, 'normale': nor, 'rugosite': round(float(d['r'].mean()), 3),
                      'couleur': [u, v], 'donnees': [list(c) for c in cases], 'source': SOURCES[n]})
    for nom, a, q, k in (('couleur.webp', C_, Q_COULEUR, {'use_sharp_yuv': 1}), ('relief.webp', D_, Q_RELIEF, {})):
        b = webp(a, q, **k)
        poser(os.path.join(SORTIE, nom), b)
        dire('%-13s %d × %d  %.1f ko' % (nom, a.shape[1], a.shape[0], len(b) / 1e3))
    livre = lin(np.asarray(Image.open(os.path.join(SORTIE, 'couleur.webp')).convert('RGB')).astype(np.float32) / 255)
    for t in table:
        u, v = t['couleur']
        t['moyenne'] = [round(float(z), 4) for z in livre[v:v + K, u:u + K].mean((0, 1))]
    j = '[\n' + ',\n'.join(json.dumps(t, ensure_ascii=False, separators=(',', ':')) for t in table) + '\n]\n'
    poser(os.path.join(SORTIE, 'matieres.json'), j.encode('utf8'))
    dire('matieres.json  %.1f ko' % (len(j) / 1e3), ' total %.1f ko' % (sum(os.path.getsize(os.path.join(SORTIE, f)) for f in ('couleur.webp', 'relief.webp', 'matieres.json')) / 1e3))


# ======================================================================================================================= 7. contrôles : on relit ce qui est livré
def livrees():
    """les matières telles que le jeu les lira : [(fiche, couleur linéaire, normale x, normale y, hauteur en mètres, rugosité)]"""
    from PIL import Image
    c = np.asarray(Image.open(os.path.join(SORTIE, 'couleur.webp')).convert('RGB')).astype(np.float32) / 255
    d = np.asarray(Image.open(os.path.join(SORTIE, 'relief.webp')).convert('RGB')).astype(np.float32)[..., 1] / 255
    for t in json.load(open(os.path.join(SORTIE, 'matieres.json'), encoding='utf8')):
        u, v = t['couleur']
        x, y, h, r = (d[b:b + K, a:a + K] for a, b in t['donnees'])
        yield t, lin(c[v:v + K, u:u + K]), (x * 2 - 1) * t['normale'], (y * 2 - 1) * t['normale'], (h - .5) * t['relief'], r


def couture(a, etendue=1.):
    """marche au raccord : l’œil voit une ligne quand l’écart entre les deux bords reste du même signe sur seize pixels. On rend cet écart, (au raccord, entre deux lignes
    ordinaires), en 255e de l’étendue du canal"""
    a = a.reshape(K, K, -1) / etendue * 255
    marche = lambda b: np.sqrt((b.reshape(-1, K // 16, 16, b.shape[-1]).mean(2) ** 2).mean((1, 2)))
    lignes = [marche(np.roll(b, -1, 0) - b) for b in (a, a.swapaxes(0, 1))]
    return max(l[-1] for l in lignes), max(float(l[:-1].mean()) for l in lignes)


def controle():
    dire('matière     moyenne linéaire       marche au raccord / ordinaire : couleur, normale, hauteur, rugosité      écarts au travail : couleur dB, normale °, hauteur mm, rugosité ; grandes taches % ; accord pente/hauteur')
    for t, c, x, y, h, r in livrees():
        d = np.load(os.path.join(TRAVAIL, t['id'] + '.npz'))
        q = 1 / np.sqrt(1 + d['sx'] ** 2 + d['sy'] ** 2)
        n0, n1 = np.stack([-d['sx'] * q, -d['sy'] * q, q], 2), np.stack([x, y, np.sqrt(np.clip(1 - x * x - y * y, 0, 1))], 2)
        ang = np.degrees(np.arccos(np.clip((n0 * n1).sum(2) / np.linalg.norm(n1, axis=2), -1, 1))).mean()
        l = clarte(c)
        gx, gy = pentes(h, t['taille'])
        z = np.sqrt(np.clip(1 - x * x - y * y, .05, 1))
        a, b = np.concatenate([gx.ravel(), gy.ravel()]), np.concatenate([(-x / z).ravel(), (-y / z).ravel()])
        m = [couture(srvb(c)), couture(np.stack([x, y], 2), 2 * t['normale']), couture(h, t['relief']), couture(r)]
        dire('%-9s %.3f %.3f %.3f   %s   %4.1f dB  %4.1f°  %3.1f mm  %.3f   %4.1f %%   %.2f' % (
            t['id'], *c.mean((0, 1)), '  '.join('%4.1f/%.1f' % z for z in m), 10 * np.log10(1 / ((srvb(c) - srvb(d['c'])) ** 2).mean()), ang,
            1000 * np.abs(h - d['h']).mean(), np.abs(r - d['r']).mean(), 100 * flou(l, .3 / t['taille'] * K).std() / l.mean(), (a * b).sum() / np.sqrt((a * a).sum() * (b * b).sum())))


def rendus(noms=NATURES, taille=(720, 480), rayons=24):
    """six mètres de chaque matière sous un soleil à 14° : à gauche le vrai relief (hauteur livrée, maillage fin), à droite ce que montrera le jeu (sol plat, normales livrées)"""
    import bpy
    d = os.path.join(TRAVAIL, 'rendus')
    os.makedirs(d, exist_ok=True)
    for t, c, x, y, h, r in livrees():
        if t['id'] not in noms:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        S = bpy.context.scene

        def image(nom, a, brut):
            m = bpy.data.images.new(nom, K, K, float_buffer=True, is_data=brut)
            z = np.ones((K, K, 4), np.float32)
            z[..., :a.shape[2] if a.ndim == 3 else 3] = a if a.ndim == 3 else a[..., None]
            if not brut:
                m.colorspace_settings.name = 'Linear Rec.709'
            m.pixels.foreach_set(z[::-1].ravel())
            m.update()
            return m
        ic, ir = image('couleur', c, False), image('rugosite', r, True)
        i_n = image('normale', np.stack([x, y, np.sqrt(np.clip(1 - x * x - y * y, .01, 1))], 2) * .5 + .5, True)
        for cote in (0, 1):
            m = bpy.data.materials.new('m%d' % cote)
            m.use_nodes = True
            N, L = m.node_tree.nodes, m.node_tree.links
            b = N['Principled BSDF']
            b.inputs['Specular IOR Level'].default_value = .35
            co, ra = N.new('ShaderNodeTexImage'), N.new('ShaderNodeTexImage')
            co.image, ra.image = ic, ir
            L.new(co.outputs[0], b.inputs['Base Color']); L.new(ra.outputs[0], b.inputs['Roughness'])
            if cote:
                ti, no = N.new('ShaderNodeTexImage'), N.new('ShaderNodeNormalMap')
                ti.image = i_n
                L.new(ti.outputs[0], no.inputs['Color']); L.new(no.outputs[0], b.inputs['Normal'])
            nx, ny = (376, 751) if not cote else (2, 2)
            u, v = np.meshgrid(np.linspace(-3, 0, nx) + 3 * cote, np.linspace(-3, 3, ny))
            uv = np.stack([u, v], 2).reshape(-1, 2) / t['taille']
            z = np.zeros(u.size)
            if not cote:
                p, q = (uv[:, 0] * K) % K, (-uv[:, 1] * K) % K
                i, j = p.astype(int), q.astype(int)
                fx, fy, i1, j1 = p - i, q - j, (i + 1) % K, (j + 1) % K
                z = (h[j, i] * (1 - fx) + h[j, i1] * fx) * (1 - fy) + (h[j1, i] * (1 - fx) + h[j1, i1] * fx) * fy
            k = np.arange(nx * ny).reshape(ny, nx)
            f = np.stack([k[:-1, :-1], k[:-1, 1:], k[1:, 1:], k[1:, :-1]], 2).reshape(-1, 4)
            g = bpy.data.meshes.new('g')
            g.from_pydata(np.column_stack([u.ravel(), v.ravel(), z]).tolist(), [], f.tolist())
            g.uv_layers.new(name='uv').data.foreach_set('uv', uv[f.ravel()].astype(np.float32).ravel())
            g.shade_smooth()
            g.materials.append(m)
            S.collection.objects.link(bpy.data.objects.new('sol%d' % cote, g))
        so = bpy.data.lights.new('s', 'SUN')
        so.energy, so.angle, so.color = 5.2, .0095, (1, .87, .70)
        o = bpy.data.objects.new('s', so)
        o.rotation_euler = (np.radians(76), 0, np.radians(-62))
        S.collection.objects.link(o)
        w = bpy.data.worlds.new('w')
        w.use_nodes = True
        w.node_tree.nodes['Background'].inputs[0].default_value = (.42, .58, .85, 1)
        w.node_tree.nodes['Background'].inputs[1].default_value = .55
        S.world = w
        ca = bpy.data.cameras.new('c')
        ca.lens, ca.sensor_width = 26, 36
        o = bpy.data.objects.new('c', ca)
        o.location, o.rotation_euler = (0, -4.0, 1.55), (np.radians(66), 0, 0)
        S.collection.objects.link(o)
        S.camera = o
        S.render.engine = 'CYCLES'
        S.cycles.samples, S.cycles.use_denoising, S.cycles.max_bounces = rayons, True, 3
        S.render.threads_mode, S.render.threads = 'FIXED', 2
        S.render.resolution_x, S.render.resolution_y = taille
        S.view_settings.view_transform = 'AgX'
        S.view_settings.exposure = .1
        S.render.image_settings.file_format = 'PNG'
        S.render.filepath = os.path.join(d, t['id'] + '.png')
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        dire('rendu', t['id'], '%.0f s' % (time.time() - t0))


def assembler():
    """planche des rendus et planche 3 × 3 des couleurs livrées, éclairées simplement"""
    from PIL import Image, ImageDraw
    d, l = os.path.join(TRAVAIL, 'rendus'), [n for n in NATURES if os.path.exists(os.path.join(TRAVAIL, 'rendus', n + '.png'))]
    os.makedirs(PLANCHES, exist_ok=True)
    if l:
        a, b = Image.open(os.path.join(d, l[0] + '.png')).size
        P = Image.new('RGB', (3 * a, (len(l) + 2) // 3 * b))
        for i, n in enumerate(l):
            P.paste(Image.open(os.path.join(d, n + '.png')).convert('RGB'), (i % 3 * a, i // 3 * b))
            ImageDraw.Draw(P).text((i % 3 * a + 6, i // 3 * b + 4), n, fill=(255, 255, 0), font_size=22, stroke_width=2, stroke_fill=(0, 0, 0))
        P.save(os.path.join(PLANCHES, 'rendus.jpg'), quality=90)
    P = Image.new('RGB', (5 * 480, 3 * 480))
    L = np.array([-.50, .50, .707])
    for i, (t, c, x, y, h, r) in enumerate(livrees()):
        z = np.sqrt(np.clip(1 - x * x - y * y, 0, 1))
        e = c * (np.clip(x * L[0] + y * L[1] + z * L[2], 0, None)[..., None] * np.array([1.5, 1.42, 1.28]) + np.array([.42, .5, .62]))
        e = octet(255 * srvb(np.clip(np.tile(e, (3, 3, 1)) * .95, 0, 1)))
        P.paste(Image.fromarray(e).resize((480, 480), Image.LANCZOS), (i % 5 * 480, i // 5 * 480))
        ImageDraw.Draw(P).text((i % 5 * 480 + 6, i // 5 * 480 + 4), '%s, 3 x 3 x %.2f m' % (t['id'], t['taille']), fill=(255, 255, 0), font_size=18, stroke_width=2, stroke_fill=(0, 0, 0))
    P.save(os.path.join(PLANCHES, 'carreaux-3x3.jpg'), quality=90)
    dire(os.path.join(PLANCHES, 'rendus.jpg'), os.path.join(PLANCHES, 'carreaux-3x3.jpg'))


ETAPES = {'telecharger': telecharger, 'fabriquer': lambda: fabriquer(NATURES), 'planches': planches, 'controle': controle, 'rendus': rendus, 'assembler': assembler}

if __name__ == '__main__':
    e = sys.argv[1:] or ['?']
    if e[0] in ('fabriquer', 'rendus') and len(e) > 1 and e[1] in NATURES:
        globals()[e[0]](e[1:])                              # quelques matières seulement
    else:
        for k in (list(ETAPES) if e == ['tout'] else e):
            if k not in ETAPES:
                sys.exit('étapes : ' + ', '.join(ETAPES) + ' (ou « tout »)')
            ETAPES[k]()
