#!/usr/bin/env python3
"""GGgames - Corniche : planches d'images pour la rue.

    python3 -I outils/corniche/atlas.py <travail>          (apres arbres.py et facades.py, qui remplissent <travail>)

data/corniche/mat/ :
  arbres.webp    couleur + alpha, toutes les essences sous 4 a 8 angles, puis les rameaux pour les arbres proches
  arbres-n.webp  normales (repere de l'image, moitie de la taille)
  facades.webp   couleur + alpha (alpha 0 = mur : le jeu y met son enduit)
  facades-n.webp R, V normale, B : 0 plein, 128 a teinter (volets, portes, stores), 255 vitre
  objets.webp    panneaux du code de la route, plaques d'egout, affiches inventees
  mat.json       rectangles [x, y, largeur, hauteur] en pixels, tailles reelles"""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage
from commun import DST

ESSENCES = ['parasol', 'alep', 'cypres', 'palmier', 'olivier', 'platane', 'laurier', 'bougain', 'agave', 'agrume', 'buisson']
RAMEAUX = {'parasol': 'r-pin', 'alep': 'r-pin', 'cypres': 'r-cypres', 'palmier': 'r-palme', 'olivier': 'r-olivier', 'platane': 'r-platane', 'laurier': 'r-laurier', 'bougain': 'r-bougain', 'agave': None, 'agrume': 'r-agrume', 'buisson': 'r-buisson'}
CADRE = {'parasol': 1.12, 'alep': 1.08, 'cypres': 1.06, 'palmier': 1.04, 'olivier': 1.06, 'platane': 1.14, 'laurier': 1.04, 'bougain': 1.02, 'agave': 1.02, 'agrume': 1.04, 'buisson': 1.02}
MARGE = 3


def ranger(tailles, large):
    """etageres : du plus haut au plus bas ; rend positions et hauteur totale"""
    o = sorted(range(len(tailles)), key=lambda i: (-tailles[i][1], -tailles[i][0]))
    x = y = haut = 0
    pos = [None] * len(tailles)
    etag = []                                                  # (y, hauteur, x libre)
    for i in o:
        w, h = tailles[i][0] + MARGE, tailles[i][1] + MARGE
        for e in etag:
            if e[1] >= h and e[2] + w <= large:
                pos[i] = (e[2], e[0])
                e[2] += w
                break
        else:
            pos[i] = (0, y)
            etag.append([y, h, w])
            y += h
    return pos, y


def etaler(a, tours=8):
    """la couleur deborde sous la transparence : pas de liseret quand la texture se reduit"""
    c, m = a[..., :-1].astype(float), a[..., -1] > 8
    if m.all() or not m.any():
        return a
    _, (iy, ix) = ndimage.distance_transform_edt(~m, return_indices=True)
    q = a.copy()
    q[..., :-1] = np.where(m[..., None], c, c[iy, ix]).astype(np.uint8)
    return q


def lire(p, ech=1.):
    im = Image.open(p).convert('RGBA')
    a = np.asarray(im).astype(float)
    if ech != 1.:
        n = (max(4, round(im.width * ech)), max(4, round(im.height * ech)))
        al = a[..., 3:] / 255.
        pm = np.concatenate([a[..., :3] * al, a[..., 3:]], 2)
        q = np.stack([np.asarray(Image.fromarray(pm[..., k].astype('f4'), 'F').resize(n, Image.LANCZOS)) for k in range(4)], 2)
        al = np.clip(q[..., 3:], 1, 255) / 255.
        a = np.concatenate([q[..., :3] / al, q[..., 3:]], 2)
    return np.clip(np.round(a), 0, 255).astype(np.uint8)


def sauver(nom, a, **k):
    p = os.path.join(DST, 'mat', nom)
    Image.fromarray(a).save(p, method=6, **k)
    print('%-16s %4d x %-4d %4d Ko' % (nom, a.shape[1], a.shape[0], os.path.getsize(p) // 1024))


def arbres(travail, large=1536, ech=.74):
    d = os.path.join(travail, 'arbres')
    C, meta = [], {}

    def prendre(nom, vues):
        A = [(lire(os.path.join(d, '%s-%d-c.png' % (nom, v))), lire(os.path.join(d, '%s-%d-n.png' % (nom, v)))) for v in range(vues)]
        m = np.max([a[..., 3] > 20 for a, _ in A], 0)
        v = np.where(m.any(1))[0]
        u = np.where(m.any(0))[0]
        mil = A[0][0].shape[1] / 2
        demi = int(min(mil, max(mil - u[0], u[-1] + 1 - mil) + 2))
        return A, int(mil), demi, max(0, v[0] - 2), A[0][0].shape[0]
    for e in ESSENCES:
        n = len([f for f in os.listdir(d) if f.startswith(e + '-') and f.endswith('-c.png')])
        A, mil, demi, haut, H = prendre(e, n)
        par = H / CADRE[e]                                     # pixels par unite de hauteur
        pied = H - .015 * par                                  # ligne du sol
        vrai = (pied - haut - 2) / par
        meta[e] = {'vues': [], 'demi': round(demi / par / vrai, 4), 'haut': round((pied - haut) / par / vrai, 4), 'pied': round((H - pied) / par / vrai, 4)}
        for a, b in A:
            C.append((e, a[haut:, mil - demi:mil + demi], b[haut:, mil - demi:mil + demi]))
    for r in dict.fromkeys(v for v in RAMEAUX.values() if v):
        A, mil, demi, haut, H = prendre(r, 1)
        C.append((r, A[0][0][haut:, mil - demi:mil + demi], A[0][1][haut:, mil - demi:mil + demi]))
        k = 1.16 if r in ('r-laurier', 'r-platane') else 1.04
        meta[r] = {'vues': [], 'demi': round(demi / H * k, 3), 'haut': round((H - haut) / H * k, 3)}
    k2 = lambda v: max(4, int(round(v * ech / 2)) * 2)          # tailles paires : la planche des normales est deux fois plus petite
    T = [(k2(a.shape[1]) + 1, k2(a.shape[0]) + 1) for _, a, _ in C]
    pos, h = ranger(T, large)
    h = int(math.ceil(h / 64) * 64)
    X, Y = np.zeros((h, large, 4), np.uint8), np.zeros((h, large, 4), np.uint8)
    for (e, a, b), (w, q), (x, y) in zip(C, T, pos):
        w, q = w - 1, q - 1
        for D, s in ((X, a), (Y, b)):
            al = s[..., 3:].astype(float) / 255.
            pm = np.concatenate([s[..., :3] * al, s[..., 3:]], 2)
            r = np.stack([np.asarray(Image.fromarray(pm[..., k].astype('f4'), 'F').resize((w, q), Image.LANCZOS)) for k in range(4)], 2)
            r = np.concatenate([r[..., :3] / np.clip(r[..., 3:], 1, 255) * 255, r[..., 3:]], 2)
            D[y:y + q, x:x + w] = etaler(np.clip(np.round(r), 0, 255).astype(np.uint8))
        meta[e]['vues'].append([x, y, w, q])
    os.makedirs(os.path.join(DST, 'mat'), exist_ok=True)
    X = etaler(X)
    sauver('arbres.webp', X, quality=76, alpha_quality=80, exact=True)
    n = etaler(Y)[..., :3].reshape(h // 2, 2, large // 2, 2, 3).mean((1, 3))
    sauver('arbres-n.webp', np.round(n).astype(np.uint8), quality=72)
    return {'taille': [large, h], 'essences': ESSENCES, 'rameaux': RAMEAUX, 'cases': meta}


def facades(travail, large=1024):
    from importlib import util
    d = os.path.join(travail, 'facades')
    noms = sorted(f[:-6] for f in os.listdir(d) if f.endswith('-c.png'))
    I = {n: [lire(os.path.join(d, '%s-%s.png' % (n, s))) for s in 'cnm'] for n in noms}
    T = [(I[n][0].shape[1], I[n][0].shape[0]) for n in noms]
    pos, h = ranger(T, large)
    h = int(math.ceil(h / 32) * 32)
    X, Y, meta = np.zeros((h, large, 4), np.uint8), np.zeros((h, large, 3), np.uint8), {}
    Y[..., :2] = 128
    for n, (w, q), (x, y) in zip(noms, T, pos):
        c, nn, m = I[n]
        X[y:y + q, x:x + w] = etaler(c)
        b = np.where(m[..., 0] > 127, 255, np.where(m[..., 1] > 127, 128, 0)).astype(np.uint8)
        nn = etaler(nn)
        Y[y:y + q, x:x + w] = np.dstack([np.where(c[..., 3] > 20, nn[..., 0], 128), np.where(c[..., 3] > 20, nn[..., 1], 128), b])
        meta[n] = {'case': [x, y, w, q], 'metres': [round(w / 96, 2), round(q / 96, 2)]}
    sauver('facades.webp', etaler(X), quality=86, alpha_quality=95, exact=True)
    sauver('facades-n.webp', Y, quality=88)
    return {'taille': [large, h], 'cases': meta}


# ------------------------------------------------------------------ panneaux et petits objets, dessines ici
E = 8
ROUGE, BLEU, BLANC, NOIR, BRUN = (190, 22, 34), (0, 74, 153), (246, 246, 242), (20, 20, 22), (112, 66, 34)


def police(t):
    for p in ('/usr/share/fonts/opentype/inter/Inter-Bold.otf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'):
        if os.path.exists(p):
            return ImageFont.truetype(p, t)
    return ImageFont.load_default(t)


class Dessin:
    def __init__(self, w=128, h=128):
        self.w, self.h = w, h
        self.im = Image.new('RGBA', (w * E, h * E), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)

    s = staticmethod(lambda v: [tuple(q * E for q in p) for p in v])

    def poly(self, p, c):
        self.d.polygon(self.s(p), fill=c + (255,))

    def rond(self, x, y, r, c):
        self.d.ellipse([(x - r) * E, (y - r) * E, (x + r) * E, (y + r) * E], fill=c + (255,) if c else (0, 0, 0, 0))

    def trait(self, p, l, c):
        self.d.line(self.s(p), fill=c + (255,), width=int(l * E), joint='curve')
        for x, y in (p[0], p[-1]):
            self.rond(x, y, l / 2, c)

    def cadre(self, x0, y0, x1, y1, r, c):
        self.d.rounded_rectangle([x0 * E, y0 * E, x1 * E, y1 * E], r * E, fill=c + (255,))

    def texte(self, x, y, t, h, c):
        self.d.text((x * E, y * E), t, font=police(int(h * E)), fill=c + (255,), anchor='mm')

    def fleche(self, p, l, c, t=2.2):
        self.trait(p, l, c)
        (x0, y0), (x1, y1) = p[-2], p[-1]
        a = math.atan2(y1 - y0, x1 - x0)
        u, v = math.cos(a), math.sin(a)
        self.poly([(x1 + u * l * t, y1 + v * l * t), (x1 - v * l * t * .8, y1 + u * l * t * .8), (x1 + v * l * t * .8, y1 - u * l * t * .8)], c)

    def fini(self):
        return etaler(np.asarray(self.im.resize((self.w, self.h), Image.LANCZOS)))


def triangle(haut=True):
    D = Dessin()
    for k, c in ((0, BLANC), (3, ROUGE), (15, BLANC)):
        r = 74 - k * 1.55
        a = [(64 + r * math.cos(t), (78 if haut else 50) + (-1 if haut else 1) * r * math.sin(t)) for t in (math.pi / 2, math.pi * 7 / 6, math.pi * 11 / 6)]
        g = [(64 + (x - 64) * .86, y) for x, y in a]
        D.poly(a, c)
        for x, y in a:
            pass
    return D


def limite(v):
    D = Dessin()
    D.rond(64, 64, 62, BLANC); D.rond(64, 64, 60, ROUGE); D.rond(64, 64, 45, BLANC)
    D.texte(64, 64, str(v), 56, NOIR)
    return D


def panneaux():
    L = []
    for v in (30, 50, 70):
        L.append(limite(v))
    for s in (-1, 1):
        D = triangle(); D.fleche([(64 - 9 * s, 104), (64 - 9 * s, 88), (64 - 7 * s, 78), (64, 70), (64 + 8 * s, 64)], 7, NOIR, 1.7); L.append(D)
    D = triangle(); D.fleche([(58, 106), (58, 98), (70, 88), (70, 82), (58, 73), (58, 66), (64, 58)], 6.5, NOIR, 1.5); L.append(D)
    D = Dessin()
    for r, c in ((63, BLANC), (60, ROUGE)):
        D.poly([(64 + r * 1.03 * math.cos(math.pi / 8 + k * math.pi / 4), 64 + r * 1.03 * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)], c)
    D.texte(64, 64, 'STOP', 38, BLANC); L.append(D)
    L.append(triangle(False))
    for barre in (0, 1):                                      # entree et sortie : le nom est ecrit par le jeu, dans le blanc
        D = Dessin(128, 64); D.cadre(1, 1, 127, 63, 5, ROUGE); D.cadre(6, 6, 122, 58, 2, BLANC)
        if barre:
            D.poly([(6, 58), (6, 50), (114, 6), (122, 6), (122, 14), (14, 58)], ROUGE)
        L.append(D)
    D = triangle()
    for k in range(3):
        a = k * 2 * math.pi / 3 - .4; D.fleche([(64 + 15 * math.cos(a + t), 84 + 15 * math.sin(a + t)) for t in np.linspace(0, 1.25, 8)], 5, NOIR, 1.7)
    L.append(D)
    D = triangle(); D.poly([(38, 82), (90, 104), (38, 104)], NOIR); D.texte(72, 76, '10 %', 17, NOIR); L.append(D)
    D = Dessin(); D.rond(64, 64, 62, BLANC); D.rond(64, 64, 60, ROUGE); D.cadre(18, 53, 110, 75, 2, BLANC); L.append(D)
    D = Dessin(); D.cadre(2, 2, 126, 126, 9, BLANC); D.cadre(5, 5, 123, 123, 7, BRUN)
    D.poly([(14, 98), (46, 50), (64, 74), (80, 56), (114, 98)], BLANC); D.rond(92, 34, 10, BLANC); D.trait([(16, 110), (112, 110)], 5, BLANC); L.append(D)
    D = Dessin(); D.cadre(2, 2, 126, 126, 9, BLANC); D.cadre(5, 5, 123, 123, 7, BLEU); D.poly([(20, 108), (20, 64), (28, 42), (44, 28), (64, 23), (84, 28), (100, 42), (108, 64), (108, 108)], BLANC)
    D.poly([(32, 108), (32, 66), (38, 50), (50, 40), (64, 36), (78, 40), (90, 50), (96, 66), (96, 108)], NOIR); D.poly([(57, 108), (62, 60), (66, 60), (71, 108)], BLANC); L.append(D)
    D = Dessin(); D.cadre(2, 2, 126, 126, 5, BLANC); D.cadre(5, 5, 123, 123, 3, BLEU); D.poly([(24, 14), (58, 14), (104, 64), (58, 114), (24, 114), (70, 64)], BLANC); L.append(D)
    noms = ['30', '50', '70', 'gauche', 'droite', 'lacets', 'stop', 'cedez', 'village', 'sortie', 'giratoire', 'descente', 'interdit', 'vue', 'tunnel', 'chevron']
    return dict(zip(noms, (D.fini() for D in L)))


def fonte(genre):
    """plaques et grilles de fonte, vues de dessus"""
    r = np.random.default_rng(5)
    D = Dessin(); g = (74, 72, 70); s = (40, 39, 38)
    if genre == 'egout':
        D.rond(64, 64, 63, s); D.rond(64, 64, 59, g); D.rond(64, 64, 52, s); D.rond(64, 64, 50, g)
        for i in range(-4, 5):
            for j in range(-4, 5):
                if math.hypot(i, j) < 4.4:
                    a = 5 if (i + j) % 2 else 0; D.poly([(64 + i * 11 - 4, 64 + j * 11 - 1.6 - a * 0), (64 + i * 11 + 4, 64 + j * 11 - 1.6), (64 + i * 11 + 4, 64 + j * 11 + 1.6), (64 + i * 11 - 4, 64 + j * 11 + 1.6)] if a else
                                                        [(64 + i * 11 - 1.6, 64 + j * 11 - 4), (64 + i * 11 + 1.6, 64 + j * 11 - 4), (64 + i * 11 + 1.6, 64 + j * 11 + 4), (64 + i * 11 - 1.6, 64 + j * 11 + 4)], (96, 94, 91))
    elif genre == 'trappe':
        D.cadre(1, 1, 127, 127, 2, s); D.cadre(5, 5, 62.5, 123, 1, g); D.cadre(65.5, 5, 123, 123, 1, g)
        for i in range(10):
            for x in (10, 71):
                D.trait([(x + (i % 2) * 2, 12 + i * 11.4), (x + 44 + (i % 2) * 2, 12 + i * 11.4)], 2.4, (98, 96, 93))
    else:
        D.cadre(1, 1, 127, 127, 2, s); D.cadre(5, 5, 123, 123, 1, g)
        for i in range(9):
            D.cadre(12, 11 + i * 12.4, 60, 17 + i * 12.4, 2, (10, 10, 11)); D.cadre(68, 11 + i * 12.4, 116, 17 + i * 12.4, 2, (10, 10, 11))
    a = D.fini().astype(float)
    b = ndimage.gaussian_filter(r.normal(size=a.shape[:2]), 1.2) * 34 + ndimage.gaussian_filter(r.normal(size=a.shape[:2]), 7) * 90
    a[..., :3] = np.clip(a[..., :3] + b[..., None] * [1, .93, .84], 4, 255)
    return a.astype(np.uint8)


def affiche(k):
    """affiches inventees, sans lieu ni date ni marque"""
    D = Dessin(86, 128)
    ciel, mer, soleil, titre = [((244, 190, 116), (28, 92, 128), (252, 240, 206), 'RÉGATES'), ((40, 60, 104), (16, 30, 62), (246, 222, 150), 'BAL DU PORT'), ((168, 214, 226), (22, 118, 150), (255, 214, 92), 'MARCHÉ')][k]
    D.cadre(0, 0, 86, 128, 0, ciel); D.rond(60, 38, 14, soleil); D.cadre(0, 74, 86, 128, 0, mer)
    if k == 0:
        for x, y, s in ((26, 82, 30), (58, 92, 20)):
            D.poly([(x, y - s), (x, y - 3), (x + s * .62, y - 3)], (250, 248, 240)); D.poly([(x - 2, y - s * .8), (x - 2, y - 3), (x - s * .4, y - 3)], (216, 62, 48)); D.poly([(x - s * .5, y), (x + s * .7, y), (x + s * .5, y + 4), (x - s * .4, y + 4)], (250, 248, 240))
    elif k == 1:
        for i in range(9):
            D.rond(8 + i * 9, 20 + 5 * math.sin(i * .9), 2.4, [(250, 210, 110), (232, 96, 84), (120, 200, 190)][i % 3])
        for i in range(7):
            D.cadre(4 + i * 12, 58 - i % 3 * 7, 14 + i * 12, 76, 0, (20, 24, 50)); D.cadre(7 + i * 12, 64 - i % 3 * 7, 9.5 + i * 12, 67 - i % 3 * 7, 0, (250, 214, 120))
    else:
        for i in range(5):
            D.poly([(4 + i * 17, 74), (8 + i * 17, 58), (18 + i * 17, 58), (21 + i * 17, 74)], [(230, 90, 60), (250, 246, 236)][i % 2]); D.rond(12 + i * 17, 86 + i % 2 * 8, 5.5, [(236, 140, 30), (200, 40, 50), (240, 210, 70)][i % 3])
    D.texte(43, 114, titre, 13 if len(titre) < 9 else 11, (250, 246, 236))
    return D.fini()


def objets(large=1024):
    I = panneaux()
    ordre = list(I)
    I.update({'egout': fonte('egout'), 'trappe': fonte('trappe'), 'avaloir': fonte('avaloir'), 'affiche-0': affiche(0), 'affiche-1': affiche(1), 'affiche-2': affiche(2)})
    noms = list(I)
    T = [(I[n].shape[1], I[n].shape[0]) for n in noms]
    pos, h = ranger(T, large)
    h = int(math.ceil(h / 32) * 32)
    X, meta = np.zeros((h, large, 4), np.uint8), {}
    for n, (w, q), (x, y) in zip(noms, T, pos):
        X[y:y + q, x:x + w] = I[n]
        meta[n] = [x, y, w, q]
    sauver('objets.webp', etaler(X), quality=84, alpha_quality=90, exact=True)
    return {'taille': [large, h], 'panneaux': ordre, 'cases': meta}


if __name__ == '__main__':
    t = sys.argv[1]
    p = os.path.join(DST, 'mat', 'mat.json')
    j = json.load(open(p, encoding='utf8')) if os.path.exists(p) else {}
    if os.path.isdir(os.path.join(t, 'arbres')):
        j['arbres'] = arbres(t)
    if os.path.isdir(os.path.join(t, 'facades')):
        j['facades'] = facades(t)
    j['objets'] = objets()
    with open(p, 'w', encoding='utf8') as f:
        json.dump(j, f, ensure_ascii=False, separators=(',', ':'))
    print('mat/ : %.2f Mo' % (sum(os.path.getsize(os.path.join(DST, 'mat', n)) for n in os.listdir(os.path.join(DST, 'mat'))) / 1e6))
