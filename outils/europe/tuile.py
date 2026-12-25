#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : fabrication d'UNE tuile du pavage (voir docs/EUROPE.md).

Niveau n : cote C = 4096 x 2^n metres ; tuile (i, j) : x de i*C a (i+1)*C, z de j*C a (j+1)*C.
  photo   512 x 512, C/512 metres par pixel (niveau 0 : 8 m ; 3 : 64 m)
  relief  129 x 129 altitudes, bords partages avec les voisines, C/128 metres de pas
  eau     256 x 256, distance signee au rivage : 128 + 8 x (pixels de photo), positive a terre
  bati, bois, champs   128 x 128, part du sol couverte (0..255)
"""
import io, os, struct, zlib
import numpy as np
from PIL import Image
from scipy import ndimage
import sources as S

_ICI = os.path.dirname(os.path.abspath(__file__))
_K = np.load(os.path.join(_ICI, 'couleurs.npz'))
MER = np.array([.055, .17, .25], 'f4')              # le large, sous l'eau dessinee par l'appli (monde.json, solMer)
LUM = np.array([.30, .59, .11], 'f4')


def _azur(y):
    """couleurs calees sur la photo aerienne de la Cote d'Azur (memes moyennes, memes ecarts)"""
    v = (np.clip(y, 0, None) ** .5 - _K['ma']) @ _K['T'] + _K['mb']
    return np.where(v > .72, .72 + .28 * (1 - np.exp(-(v - .72) / .28)), v)


def _naturel(y):
    """le rendu du reste de l'Europe : courbe douce, verts frais sans exces"""
    y = np.clip(y - np.array([.003, .005, .010], 'f4'), 0, None)
    v = (1 - np.exp(-y * 4.1)) ** (1 / 1.72)
    g = (v @ LUM)[..., None]
    vert = np.clip((v[..., 1:2] - np.maximum(v[..., 0:1], v[..., 2:3])) * 8, 0, 1)
    return g + (v - g) * (1.12 - .10 * vert) + vert * np.array([.030, .018, .004], 'f4')


def couleurs(rvb, x, z):
    """reflectances (h, w, 3) -> couleurs 0..1 ; pres de la zone detaillee, on glisse vers ses couleurs"""
    dx = np.maximum(np.abs(x) - 28672, 0)
    dz = np.maximum(np.abs(z) - 20480, 0)
    t = np.clip((np.hypot(dx, dz) - 30000) / 220000, 0, 1)
    w = (1 - t * t * (3 - 2 * t))[..., None].astype('f4')
    v = _naturel(rvb)
    if w.max() > 0:
        v = v * (1 - w) + _azur(rvb) * w
    return np.clip(v, 0, 1).astype('f4')


def relever(v, d):
    """contraste local : les parcelles des plaines, pales vues du satellite, redeviennent lisibles ; rien sur l'eau ni la ou c'est deja net"""
    L = v @ LUM
    det = L - ndimage.gaussian_filter(L, 5, mode='nearest')
    sig = np.sqrt(ndimage.gaussian_filter(det * det, 14, mode='nearest'))
    g = np.clip((.050 / (sig + .008)) ** .6, 1, 1.9) - 1
    g = g * np.clip(d, 0, 1)
    c = v - L[..., None]
    dc = c - np.stack([ndimage.gaussian_filter(c[..., k], 5, mode='nearest') for k in range(3)], -1)
    return v + (g * det)[..., None] + (.8 * g)[..., None] * dc


def _bloc(a, k):
    h, w = a.shape[:2]
    return a.reshape(h // k, k, w // k, k, *a.shape[2:]).mean((1, 3))


def coin(n, i, j):
    c = 4096.0 * 2 ** n
    return i * c, j * c, c


def eau_et_sol(n, i, j):
    """distance signee, bati, bois : lus dans la carte d'occupation du sol, avec un debord pour la distance"""
    x0, z0, c = coin(n, i, j)
    m, k = 40, 512                                   # debord, pixels par cote
    p = c / k
    g = (np.arange(k + 2 * m) - m + .5) * p
    lon, lat = S.grille_geo(x0 + g, z0 + g)
    cl = S.classes(lon, lat, p)
    mer = (cl == 80) | (cl == 0)
    if mer.all():
        d = np.full(mer.shape, -99.0)
    elif not mer.any():
        d = np.full(mer.shape, 99.0)
    else:
        # demi-pixel de chaque cote : le zero tombe entre les deux pixels
        d = np.where(mer, .5 - ndimage.distance_transform_edt(mer), ndimage.distance_transform_edt(~mer) - .5)
        d = ndimage.gaussian_filter(d, .7)
    dedans = slice(m, m + k)
    d = d[dedans, dedans]
    cl = cl[dedans, dedans]
    eau = np.clip(np.rint(128 + 8 * _bloc(d, 2)), 0, 255).astype('u1')
    part = lambda v: np.clip(np.rint(_bloc((cl == v).astype('f4'), 4) * 255), 0, 255).astype('u1')
    return dict(eau=eau, bati=part(50), bois=part(10), champs=part(40), d=d.astype('f4'), neige=(cl == 70))


def photo(n, i, j, sol, haut):
    """512 x 512 x 3 en octets ; sans image : neige sur les sommets, couleur du large en mer"""
    x0, z0, c = coin(n, i, j)
    k = 512
    fin = 1 if n == 0 else 2                         # au-dela de la finesse du satellite, deux lectures par pixel et par sens
    p = c / k
    g = (np.arange(k * fin) + .5) * p / fin
    X, Z = np.meshgrid(x0 + g, z0 + g)
    lon, lat = S.grille_geo(x0 + g, z0 + g)
    a = np.moveaxis(S.photo(lon, lat, p / 1.6), 0, -1)
    vide = a[..., :3].max(-1) <= 0
    pleins = (~vide).astype('f4')[..., None]
    if fin > 1:
        s = _bloc(a[..., :3] * pleins, fin)
        q = _bloc(pleins, fin)
        rvb = s / np.maximum(q, 1e-6)
        trou = q[..., 0] < .5
        X, Z = X[::fin, ::fin], Z[::fin, ::fin]
    else:
        rvb, trou = a[..., :3], vide
    v = couleurs(rvb, X, Z)
    d = sol['d']
    if trou.any():
        # sommets eblouissants : le satellite n'a rien garde ; neige ombree par le relief
        h = ndimage.zoom(haut, 511 / 128, order=1)[:k, :k] if haut.shape[0] == 129 else haut
        gy, gx = np.gradient(h, p)
        om = np.clip((1 + (gx * .55 + gy * .45) * .9) / np.sqrt(1 + gx * gx + gy * gy), .35, 1.05)
        neige = np.stack([.86 * om, .90 * om, .955 * np.clip(om + .06, 0, 1.02)], -1)
        f = ndimage.gaussian_filter(trou.astype('f4'), 1.2)[..., None]
        f = np.maximum(f, trou[..., None])
        v = v * (1 - f) + np.clip(neige, 0, 1).astype('f4') * f
    v = relever(v, d)
    # la mer et les grands lacs : la couleur du large au-dela de deux pixels du bord, le vrai fond pres du rivage
    f = np.clip((-d - 1.0) / 5.0, 0, 1)[..., None]
    f = np.where((d < 0)[..., None] & trou[..., None], 1.0, f)
    v = v * (1 - f) + MER * f
    return np.clip(np.rint(v * 255), 0, 255).astype('u1')


def altitudes(n, i, j):
    """129 x 129 altitudes en metres (pas C/128) : moyenne du terrain autour du point, un peu tiree vers les cretes"""
    x0, z0, c = coin(n, i, j)
    pas = c / 128
    src = 30.0 if n <= 1 else 90.0
    k = max(1, min(4, int(round(pas / src))))
    g = (np.arange(129 * k) - (k - 1) / 2) * pas / k
    lon, lat = S.grille_geo(x0 + g, z0 + g)
    h = S.relief(lon, lat, pas / k)
    if k > 1:
        b = h.reshape(129, k, 129, k)
        h = b.mean((1, 3)) * .7 + b.max((1, 3)) * .3
    return h.astype('f4')


def noeuds(a):
    """512 x 512 valeurs au centre des pixels -> 129 x 129 aux coins des mailles du relief"""
    k = np.minimum(np.arange(129) * 4, 511)
    m = np.maximum(k - 1, 0)
    return (a[np.ix_(k, k)] + a[np.ix_(m, m)] + a[np.ix_(k, m)] + a[np.ix_(m, k)]) / 4


def poser(h, d):
    """la mer a zero, la terre au-dessus ; les lacs gardent leur altitude"""
    e = noeuds(d)
    h = np.where((e < 0) & (h < 4), 0, h)
    return np.where(e >= 0, np.maximum(h, .8), np.maximum(h, 0)).astype('f4')


def agrandir(h, i, j, k):
    """le relief 129 x 129 d'une ancetre, k niveaux au-dessus, relu aux noeuds de la tuile (i, j)"""
    c = 2 ** k
    g = lambda q: (np.arange(129) + (q % c) * 128) / c
    return ndimage.map_coordinates(h, np.meshgrid(g(j), g(i), indexing='ij'), order=1, mode='nearest').astype('f4')


def aplanir(h, n, i, j, pistes, eau=None):
    """couche le terrain sous les pistes : [{a:(x,z,y), b:(x,z,y), largeur}] ; `eau` (129 x 129, vrai = eau) reste a sa place"""
    x0, z0, c = coin(n, i, j)
    pas = c / 128
    g = np.arange(129) * pas
    X, Z = np.meshgrid(x0 + g, z0 + g)
    poids = np.zeros(h.shape, 'f4')
    somme = np.zeros(h.shape, 'f8')
    fort = np.zeros(h.shape, 'f4')
    for p in pistes:
        (ax, az, ay), (bx, bz, by) = p['a'], p['b']
        lg = float(np.hypot(bx - ax, bz - az))
        ux, uz = (bx - ax) / lg, (bz - az) / lg
        s = (X - ax) * ux + (Z - az) * uz
        t = np.abs((X - ax) * -uz + (Z - az) * ux)
        demi, fondu = max(p['largeur'] / 2 + 60, 1.5 * pas), max(220.0, 3 * pas)
        bout = np.maximum(np.maximum(-250 - s, s - lg - 250), 0)
        d = np.hypot(bout, np.maximum(t - demi, 0))
        if d.min() > fondu:
            continue
        k = np.clip(1 - d / fondu, 0, 1)
        w = (k * k * (3 - 2 * k)).astype('f4')
        if eau is not None:                          # l'eau ne monte pas ; la piste, elle, tient bon
            sur = (t < p['largeur'] / 2 + 15) & (s > -60) & (s < lg + 60)
            w = np.where(eau & ~sur, 0, w)
        plan = ay + (by - ay) * np.clip(s / lg, 0, 1)
        q = w / (d + 20)
        somme += plan * q
        poids += q
        fort = np.maximum(fort, w)
    return np.where(poids > 0, h * (1 - fort) + somme / np.maximum(poids, 1e-9) * fort, h).astype('f4')


# ---------------------------------------------------------------- rangement

def serre(a):
    """predicteur du plan (gauche + dessus - diagonale) ; octets faibles, puis octets forts ; puis deflate"""
    a = np.asarray(a)
    m = a.astype('i4')
    d = m.copy()
    d[:, 1:] -= m[:, :-1]
    d[1:, :] -= m[:-1, :]
    d[1:, 1:] += m[:-1, :-1]
    if a.dtype == np.uint8:
        return zlib.compress((d & 255).astype('u1').tobytes(), 9)
    d &= 65535
    return zlib.compress((d & 255).astype('u1').tobytes() + (d >> 8).astype('u1').tobytes(), 9)


def desserre(z, h, w, deux):
    """l'inverse de serre() : pour les controles"""
    b = np.frombuffer(zlib.decompress(z), 'u1').astype('i4')
    d = (b[:h * w] + (b[h * w:] << 8) if deux else b).reshape(h, w)
    v = np.cumsum(np.cumsum(d, 0), 1)
    return (((v + 32768) & 65535) - 32768).astype('i2') if deux else (v & 255).astype('u1')


def altitudes_de(r):
    """les altitudes d'une tuile codee (metres), ou None si elle s'en remet a son ancetre"""
    if not r.get('relief'):
        return None
    m, z = r['relief']
    return desserre(z, m['n'], m['n'], True).astype('f4') * m['pas'] + m['base']


def _avif(a, q):
    b = io.BytesIO()
    Image.fromarray(a).save(b, 'AVIF', quality=q, speed=6, max_threads=1)
    return b.getvalue()


def image(a, n, q=None):
    """WebP pour les etages grossiers (lisibles par tous les telephones), AVIF pour les autres, d'une qualite reglee sur le poids"""
    if n >= 5:
        b = io.BytesIO()
        Image.fromarray(a).save(b, 'WEBP', quality=q or 44, method=6)
        return b.getvalue()
    if q:
        return _avif(a, q)
    z = _avif(a, 40)
    k = len(z) / 1024 * (512 * 512 / (a.shape[0] * a.shape[1]))
    q = int(round(40 + np.clip((15.5 - k) * 1.1, -6, 12)))
    return z if abs(q - 40) < 2 else _avif(a, q)


def coder_relief(h, n):
    """65 x 65 quand le terrain est assez doux pour s'en contenter, 129 x 129 sinon ; pas de 0,25 a 8 m, selon la rugosite"""
    base = float(np.floor(h.min()))
    if n >= 2:                                       # le bruit du radar, en plaine, coute cher et ne se voit pas
        doux = ndimage.gaussian_filter(h, .8)
        rug = np.clip(ndimage.gaussian_filter(np.abs(h - ndimage.gaussian_filter(h, 2.5)), 3) / (4.0 * 2 ** max(0, n - 2)), 0, 1)
        g = doux * (1 - rug) + h * rug
        g[0], g[-1], g[:, 0], g[:, -1] = h[0], h[-1], h[:, 0], h[:, -1]      # les bords sont ceux de la voisine
        h = g
    # ce que l'oeil distingue : l'ecart d'un point a la moyenne de ses voisins
    lap = np.abs(h[1:-1, 1:-1] - (h[:-2, 1:-1] + h[2:, 1:-1] + h[1:-1, :-2] + h[1:-1, 2:]) / 4)
    r = float(np.sqrt((lap * lap).mean()))
    mini = .25 if n <= 1 else 1.0 if n == 2 else 2.0 if n <= 4 else 4.0
    pas = mini
    while pas < (2 if n <= 1 else 8) and pas * 2 < r / 1.6:
        pas *= 2
    p = h[::2, ::2]
    lin = np.empty_like(h)
    lin[::2, ::2] = p
    lin[1::2, ::2] = (p[1:] + p[:-1]) / 2
    lin[:, 1::2] = (lin[:, :-2:2] + lin[:, 2::2]) / 2
    e = np.abs(lin - h)
    lim = (1.0, 1.5, 3.0, 6.0)[min(n, 3)] * (1 if n < 4 else 2 ** (n - 3))
    petit = float(np.sqrt((e * e).mean())) < lim and float(np.percentile(e, 99.5)) < 4 * lim
    a = p if petit else h
    v = np.rint((a - base) / pas).astype('i2')
    return dict(n=v.shape[0], base=base, pas=pas), serre(v)


def famille(enfants):
    """[None | 'mer' | dict(photo=octets, webp=bool, relief=(meta, octets), eau, bati, bois)] x 4 -> le fichier"""
    import json
    tete, corps = [], b''
    for e in enfants:
        if e is None or isinstance(e, str):
            tete.append({'e': 0 if e is None else 1})
            continue
        t = {'e': 2}
        for nom in ('photo', 'relief', 'eau', 'bati', 'bois', 'champs'):
            if e.get(nom) is None:
                continue
            m, z = e[nom] if isinstance(e[nom], tuple) else ({}, e[nom])
            t[nom] = [len(corps), len(z)] + list(m.values())
            corps += z
        tete.append(t)
    h = json.dumps({'v': 1, 'k': tete}, separators=(',', ':')).encode()
    return b'GGE1' + struct.pack('<I', len(h)) + h + corps


def pareil(h, g, n):
    """le relief de l'ancetre suffit-il ? (ecart que l'on ne verrait pas)"""
    e = np.abs(h - g)
    return float(np.sqrt((e * e).mean())) < 2.5 and float(np.percentile(e, 99)) < 8 and float(e.max()) < 20


def coder(n, p, h, sol, cote=512, q=None):
    """tout ce qu'une tuile range dans le fichier de sa famille"""
    if cote != 512:
        p = np.asarray(Image.fromarray(p).resize((cote, cote), Image.LANCZOS))
    r = dict(photo=({'cote': cote, 'type': 'webp' if n >= 5 else 'avif'}, image(p, n, q)))
    if h is not None:
        r['relief'] = coder_relief(h, n)
    eau = sol['eau']                                 # 256 -> 128, par pas d'un pixel de photo
    e = np.clip(np.rint(_bloc(eau.astype('f4'), 2) / 8), 0, 31).astype('u1')
    if e.min() < 31:
        r['eau'] = ({'cote': 128}, serre(e))
    b = sol['bati'] if n <= 3 else np.rint(_bloc(sol['bati'].astype('f4'), 2)).astype('u1')
    b = np.rint(b / 17.0).astype('u1')
    if b.max() > 0:
        r['bati'] = ({'cote': b.shape[0]}, serre(b))
    for nom in ('bois', 'champs') if n <= 3 else ():
        w = np.rint(_bloc(sol[nom].astype('f4'), 2) / 255 * 7).astype('u1')
        if w.max() > 0:
            r[nom] = ({'cote': 64}, serre(w))
    return r
