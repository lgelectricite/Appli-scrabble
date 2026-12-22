"""Corniche : ou est vraiment le bitume ? Pour chaque fil, tous les 2 m, profil en travers de la photo 0,25 m et du lidar 0,5 m,
puis les deux bords les plus vraisemblables tout le long (programmation dynamique)."""
import math
import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter

D = np.arange(-11, 11.01, .25)          # positions en travers
PAS = 2.0


def abscisses(p):
    return np.concatenate([[0], np.cumsum(np.hypot(np.diff(p[:, 0]), np.diff(p[:, 1])))])


def reguliers(p, pas=1.0):
    """points tous les `pas` metres (la derniere longueur est ajustee) ; colonnes supplementaires interpolees"""
    s = abscisses(p)
    g = np.concatenate([[True], np.diff(s) > 1e-6])
    s, p = s[g], p[g]
    n = max(2, int(round(s[-1] / pas)))
    t = np.linspace(0, s[-1], n + 1)
    return np.stack([np.interp(t, s, p[:, i]) for i in range(p.shape[1])], 1), t


def gauss(v, sigma, ferme=False, axe=0):
    """lissage qui garde les bouts en place (prolongement par symetrie centrale)"""
    v = np.asarray(v, float)
    if sigma <= 0 or len(v) < 3:
        return v.copy()
    if ferme:
        return gaussian_filter1d(v, sigma, axis=axe, mode='wrap')
    k = min(len(v) - 1, int(4 * sigma) + 1)
    a = 2 * v[0] - v[k:0:-1]
    b = 2 * v[-1] - v[-2:-k - 2:-1]
    return gaussian_filter1d(np.concatenate([a, v, b]), sigma, axis=axe, mode='nearest')[k:k + len(v)]


def normales(p, ferme=False):
    """vecteur a droite de la marche"""
    if ferme:
        t = np.roll(p, -1, 0) - np.roll(p, 1, 0)
    else:
        t = np.gradient(p, axis=0)
    t /= np.maximum(1e-9, np.hypot(t[:, 0], t[:, 1]))[:, None]
    return np.stack([-t[:, 1], t[:, 0]], 1), t


def note_bitume(rgb, mnt, mns, axe):
    """de -1 (surement pas) a +1 (surement de la chaussee), 0 = on ne voit rien"""
    v = rgb.max(-1)
    u = rgb.min(-1)
    lum = rgb.mean(-1) / 255
    chroma = np.stack([rgb[..., 0] - rgb[..., 1], rgb[..., 2] - rgb[..., 1]], -1) / np.maximum(20, v)[..., None]
    sat = (v - u) / np.maximum(20, v)
    haut = np.nan_to_num(mns - mnt, nan=0)
    couvert = haut > 2.2                                   # arbre, batiment ou pont au-dessus
    n = len(rgb)
    # teinte de reference : l'axe, sur 120 m, la ou il est a decouvert
    ref = np.zeros((n, 3))
    m = axe & ~couvert & (haut < .4)
    val = np.concatenate([lum[..., None], chroma], -1)
    der = np.array([.45, 0, 0])
    for i in range(0, n, 10):
        a, b = max(0, i - 30), min(n, i + 40)
        w = val[a:b][m[a:b]]
        if len(w) > 40:
            der = np.median(w, 0)
        ref[i:i + 10] = der
    ref = gauss(ref, 8)
    dl = np.abs(np.log(np.maximum(lum, .03) / np.maximum(ref[:, None, 0], .05)))
    dc = np.hypot(chroma[..., 0] - ref[:, None, 1], chroma[..., 1] - ref[:, None, 2])
    s = 1.35 - (dl / .28) ** 1.4 * .55 - (dc / .055) ** 1.5 * .7
    vert = (2 * rgb[..., 1] - rgb[..., 0] - rgb[..., 2]) / np.maximum(30, v)
    s -= np.clip((vert - .06) / .06, 0, 2)
    ombre = lum < .22                                      # ombre portee : la couleur ne dit presque rien
    s = np.where(ombre, s * .3, s)
    blanc = (lum > .62) & (sat < .12) & (ref[:, None, 0] < .55)      # marquage : fin, donc neutre
    s = np.where(blanc, np.maximum(s, .1), s)
    s = np.clip(s, -1, 1)
    s = np.where(couvert, 0, s)
    bas = (haut > .35) & (haut <= 2.2)
    s = np.where(bas, np.minimum(s, -.15), s)              # voiture, haie, muret : peu probable, sans l'exclure
    # relief : la chaussee est lisse en travers
    g = np.abs(np.gradient(np.nan_to_num(mnt, nan=0), .25, axis=1))
    g = np.maximum(g, np.maximum(np.roll(g, 1, 1), np.roll(g, -1, 1)))
    s = np.where(g > .28, np.minimum(s, -.35 - np.clip((g - .28) * 1.6, 0, .65)), s)
    return s, couvert, g


def bords(s, g, larg, decal, mini, maxi):
    """programmation dynamique : bord gauche a(i), bord droit b(i), indices dans D"""
    n, m = s.shape
    cum = np.concatenate([np.zeros((n, 1)), np.cumsum(s, 1)], 1) * .25     # integrale de la note, en metres
    A = np.where((D >= -9.6) & (D <= 1.8))[0]
    B = np.where((D >= -1.8) & (D <= 9.6))[0]
    da, db = D[A], D[B]
    W = db[None, :] - da[:, None]
    C = (db[None, :] + da[:, None]) / 2
    interdit = (W < mini) | (np.abs(C) > decal) | (W > maxi)
    marche = np.zeros((n, m + 1))
    marche[:, 1:-1] = np.minimum(np.maximum(g[:, 1:], g[:, :-1]), 1)       # un bord aime une rupture du relief
    lam = .55                                                              # prix d'un quart de metre d'ecart
    best = np.zeros((len(A), len(B)))
    dec = np.zeros((n, len(A), len(B)), np.int8)
    PEN = [(x, y) for x in (0, -1, 1) for y in (0, -1, 1)]
    for i in range(n):
        gain = cum[i][B + 1][None, :] - cum[i][A][:, None]
        # hors de la chaussee, on voudrait voir autre chose que du bitume, sur 1,5 m
        dehors = (cum[i][A] - cum[i][np.maximum(A - 6, 0)])[:, None] + (cum[i][np.minimum(B + 7, m)] - cum[i][B + 1])[None, :]
        w0 = larg[i]
        gain = gain - .55 * dehors - .5 * np.maximum(0, w0 - .3 - W) - .42 * np.maximum(0, W - w0 - 1.6) - .10 * np.maximum(0, np.abs(C) - 1) ** 2
        gain = gain + .25 * (marche[i][A][:, None] + marche[i][B + 1][None, :])
        gain[interdit] = -1e6
        if i == 0:
            best = gain
            continue
        meil = None
        for c, (x, y) in enumerate(PEN):
            q = np.full_like(best, -1e9)
            q[max(0, x):len(A) + min(0, x), max(0, y):len(B) + min(0, y)] = best[max(0, -x):len(A) + min(0, -x), max(0, -y):len(B) + min(0, -y)]
            q = q - lam * (abs(x) + abs(y))
            if meil is None:
                meil, ch = q, np.zeros(q.shape, np.int8)
            else:
                k = q > meil
                meil = np.where(k, q, meil)
                ch = np.where(k, np.int8(c), ch)
        dec[i] = ch
        best = meil + gain
    a, b = np.unravel_index(np.argmax(best), best.shape)
    ra, rb = np.zeros(n), np.zeros(n)
    for i in range(n - 1, -1, -1):
        ra[i], rb[i] = da[a] - .125, db[b] + .125
        x, y = PEN[dec[i, a, b]]
        a, b = a - x, b - y
    return ra, rb


def mesurer(p, info, src, ferme=False):
    """p : points du fil tous les 2 m (x, z), info : dict de tableaux par point {larg, aveugle, uni, gmax, dmax, lat}"""
    mnt, mns, photo = src
    base = np.stack([gauss(p[:, 0], 2.5, ferme), gauss(p[:, 1], 2.5, ferme)], 1)
    n, _ = normales(base, ferme)
    X = p[:, 0:1] + n[:, 0:1] * D[None, :]
    Z = p[:, 1:2] + n[:, 1:2] * D[None, :]
    rgb = photo.en(X, Z)
    a, b = mnt.en(X, Z), mns.en(X, Z)
    vide = rgb.sum(-1) == 0
    axe = np.broadcast_to(np.abs(D) < 1.3, vide.shape)
    s, couvert, g = note_bitume(rgb, a, b, axe)
    s = np.where(vide | np.isnan(a), 0, s)
    s[info['aveugle']] = 0
    g[info['aveugle']] = 0
    # la ou debouche une rue, le bitume continue : on ne regarde plus au-dela de la largeur connue
    for cote, L in ((-1, info['latg']), (1, info['latd'])):
        q = L[:, None] & (D[None, :] * cote > info['larg'][:, None] / 2 + .4)
        s = np.where(q, -.12, s)
    # chaussees voisines (voies separees) : chacune chez soi
    s = np.where(D[None, :] < -info['gmax'][:, None], -1, s)
    s = np.where(D[None, :] > info['dmax'][:, None], -1, s)
    ra, rb = bords(s, g, info['larg'], 3.5, 2.6, 15)
    vu = (np.abs(s) > .3).mean(1)
    return ra, rb, vu, n
