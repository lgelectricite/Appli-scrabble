"""Corniche, D3 : relief fin recousu a la route, photo sans bitume, relief lointain adapte.
   python3 -I outils/corniche/sol.py <travail>              tout
   python3 -I outils/corniche/sol.py <travail> relief       s/c_r.bin (relief 2 m, natures), relief32.bin
   python3 -I outils/corniche/sol.py <travail> photo        sol/i_j.webp (1 m par pixel, marge 4)
Lit reseau.bin (D2). Une tuile = 512 m, 257 x 257 noeuds ; un secteur = 4 x 4 tuiles."""
import collections, json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree
from commun import CX, CY, DST, H, L, SEC, TUI, X0, Z0, lire_json, lire_paquet, monde, paquet, sources

ZL, ZH = int(L), int(H)
SOUS = .35                                             # le sol passe 35 cm sous la chaussee
BORD = 14                                              # noeuds calcules en plus autour d'une tuile, pour lisser sans couture
GARDE = 2.35                                           # et y reste au moins jusque-la, pour qu'aucun triangle de 2 m ne la perce
T0 = time.time()
Z0N = -20480                                           # coin nord-ouest du socle (data/cote-azur)
X0N = -28672


def dire(*a):
    print('%6.0f s ' % (time.time() - T0), *a, flush=True)


def tuiles_presentes(travail):
    return [tuple(q) for q in lire_json(os.path.join(travail, 'corniche', 'tuiles.json'))]


# ------------------------------------------------------------------ mer
def mer8(travail):
    """masque de mer du socle, a 8 m, recadre sur la zone (marge de 8 pixels)"""
    m = np.load(os.path.join(travail, 'mer8.npy'))
    a, b = int((X0 - X0N) / 8), int((Z0 - Z0N) / 8)
    return m[b - 8:b + ZH // 8 + 8, a - 8:a + ZL // 8 + 8]


def en_mer(m, x, z):
    u, v = (x - X0) / 8 + 8 - .5, (z - Z0) / 8 + 8 - .5
    return ndimage.map_coordinates(m.astype('f4'), [np.clip(v, 0, m.shape[0] - 1), np.clip(u, 0, m.shape[1] - 1)], order=1)


# ------------------------------------------------------------------ la route vue par le sol
class Routes:
    def __init__(self):
        from planches import Reseau
        N = self.N = Reseau()
        dr = N.R['dr'].astype(int)
        self.t = np.stack([N.n[:, 1], -N.n[:, 0]], 1)
        self.tunnel, self.pont = (dr & 1) > 0, (dr & 2) > 0
        nb = np.diff(N.deb)
        self.pas = np.repeat(N.lo / np.maximum(1, nb - 1), nb)
        self.bout = np.zeros(len(N.p), bool)
        self.bout[N.deb[:-1]] = self.bout[N.deb[1:] - 1] = True
        # bord a l'intervalle -> au point : le plus fort des deux
        g, d = N.R['bg'].astype(int), N.R['bd'].astype(int)
        mur = lambda b: (b == 7) | (b == 8)
        dec = lambda b: np.concatenate([b[:1], b[:-1]])
        self.murg, self.murd = mur(g) | mur(dec(g)), mur(d) | mur(dec(d))
        self.arbre = cKDTree(N.p)
        # maillages de carrefour : des triangles, en plan et en altitude
        self.tri = []
        for i, (S, b, T) in N.mail.items():
            for a in T:
                self.tri.append(S[a])
        self.tri = np.array(self.tri) if self.tri else np.zeros((0, 3, 3))
        self.arbtri = cKDTree(self.tri[:, :, :2].mean(1)) if len(self.tri) else None
        self.rtri = np.hypot(*(self.tri[:, :, :2] - self.tri[:, :, :2].mean(1)[:, None]).transpose(2, 0, 1)).max(1) if len(self.tri) else np.zeros(0)

    def coudre(self, X, Z, nat):
        """altitude du sol fin aux points donnes ; nat = terrain naturel. Rend aussi l'ecart au bord de la plate-forme (99 : loin)"""
        N = self.N
        P = np.stack([X, Z], 1)
        dist, idx = self.arbre.query(P, k=24, distance_upper_bound=20, workers=2)
        ok = np.isfinite(dist)
        idx = np.where(ok, idx, 0)
        v = P[:, None] - N.p[idx]
        u = (v * self.t[idx]).sum(2)
        d = (v * N.n[idx]).sum(2)
        tol = self.pas[idx] * .75 + .4 + np.abs(d) * .12
        ok &= np.abs(u) < tol
        dr = d > 0
        demi = np.where(dr, (N.ld + N.ad)[idx], (N.lg + N.ag)[idx])
        e = np.abs(d) - demi
        dd = np.sign(d) * np.minimum(np.abs(d), demi)
        yb = N.y[idx] + dd * N.dv[idx] - SOUS
        mur = np.where(dr, self.murd[idx], self.murg[idx])
        libre = self.pont[idx] | self.tunnel[idx]
        # au-dessus d'un tunnel : le terrain reste, sauf s'il plonge dans la voute
        tun = ok & self.tunnel[idx] & (e < 2)
        y0 = N.y[idx] + dd * N.dv[idx]
        out = nat.copy()
        for k in np.where(tun.any(0))[0]:
            m = tun[:, k]
            h = nat[m] - y0[m, k]
            out[m] = np.where(h < 2.4, np.minimum(nat[m], y0[m, k] - SOUS), np.maximum(nat[m], y0[m, k] + 5.6))
        ouv = ok & ~libre
        # le plus proche bord ouvert
        ee = np.where(ouv, e + (dist > 0) * 1e-4 * dist, 99.)
        k = ee.argmin(1)
        i = np.arange(len(P))
        em, ym, mm = ee[i, k], yb[i, k], mur[i, k]
        t = np.clip((em - 3) / 6, 0, 1)
        t = t * t * (3 - 2 * t)
        base = np.where(mm & (em > GARDE), out, ym * (1 - t) + out * t)
        base = np.where(em < 9, base, out)
        # jamais au-dessus d'une chaussee, meme voisine
        haut = np.where(ouv & (e < GARDE), yb, 1e9).min(1)
        r = np.minimum(base, haut)
        # carrefours
        if self.arbtri is not None:
            pres = np.where(em < 14)[0]
            if len(pres):
                l = self.arbtri.query_ball_point(P[pres], 12)
                a = np.repeat(pres, [len(q) for q in l])
                b = np.concatenate([np.array(q, int) for q in l]) if len(a) else np.zeros(0, int)
                if len(a):
                    b = b.astype(int)
                    T = self.tri[b]
                    q = P[a]
                    m = dist_triangle(q, T[:, :, :2]) < GARDE
                    a, T = a[m], T[m]
                    y = T[:, :, 2].min(1) - SOUS
                    np.minimum.at(r, a, y)
                    em[a] = np.minimum(em[a], 0)
        return r, em


def dist_triangle(p, T):
    """distance d'un point a un triangle (0 dedans)"""
    r = np.full(len(p), 1e9)
    s = np.zeros((len(p), 3))
    for k in range(3):
        a, b = T[:, k], T[:, (k + 1) % 3]
        ab, ap = b - a, p - a
        f = np.clip((ap * ab).sum(1) / np.maximum(1e-9, (ab * ab).sum(1)), 0, 1)
        r = np.minimum(r, np.hypot(*(ap - ab * f[:, None]).T))
        s[:, k] = ab[:, 0] * ap[:, 1] - ab[:, 1] * ap[:, 0]
    dedans = (s >= 0).all(1) | (s <= 0).all(1)
    return np.where(dedans, 0, r)


# ------------------------------------------------------------------ relief
def alti2(travail):
    """RGE ALTI 2 m deja telecharge pour le socle : secours des quelques trous"""
    d = os.path.join(travail, 'alti2')
    cache = {}

    def en(x, z):
        E, N = x + CX, CY - z
        o = np.full(x.shape, np.nan)
        i, j = np.floor((E - 1044816) / 2048).astype(int), np.floor((N - 6293480) / 2048).astype(int)
        for a, b in set(zip(i.ravel(), j.ravel())):
            p = os.path.join(d, '%d_%d.bil' % (1044816 + a * 2048, 6293480 + b * 2048))
            if not os.path.exists(p):
                continue
            if p not in cache:
                q = np.fromfile(p, '<f4').reshape(1024, 1024)
                cache[p] = np.where(q < -90, np.nan, q)
            m = (i == a) & (j == b)
            u = np.clip(((E[m] - 1044816 - a * 2048) / 2).astype(int), 0, 1023)
            v = np.clip(((6293480 + (b + 1) * 2048 - N[m]) / 2).astype(int), 0, 1023)
            o[m] = cache[p][v, u]
        return o
    return en


def relief(travail):
    mnt, mns, photo = sources(travail)
    T = tuiles_presentes(travail)
    M, dmer = mer8(travail), None
    dmer = ndimage.distance_transform_edt(M) * 8
    R = Routes()
    aide = alti2(travail)
    veg, bat, sable = surfaces_topo(travail)
    dire('routes et surfaces lues')
    os.makedirs(os.path.join(DST, 's'), exist_ok=True)
    sect = collections.defaultdict(list)
    for i, j in T:
        sect[i // 4, j // 4].append((i, j))
    bas = {}
    for (c, r), l in sorted(sect.items()):
        hs, ms = [], []
        for i, j in sorted(l, key=lambda q: (q[1], q[0])):
            x0, z0 = X0 + i * TUI, Z0 + j * TUI
            g = (np.arange(257 + 2 * BORD) - BORD) * 2.0
            X, Z = np.meshgrid(x0 + g, z0 + g)
            nat = np.nanmean([mnt.en(X + a, Z + b) for a, b in ((-.5, -.5), (.5, -.5), (-.5, .5), (.5, .5), (0, 0))], 0)
            trou = np.isnan(nat)
            if trou.any():
                q = aide(X, Z)
                nat = np.where(trou, np.where(np.isnan(q), np.where(en_mer(M, X, Z) > .3, 0, np.nan), q), nat)
                if np.isnan(nat).any():
                    nat = nat[tuple(ndimage.distance_transform_edt(np.isnan(nat), return_distances=False, return_indices=True))]
            # mer : le sol plonge sous l'eau du socle
            em = en_mer(M, X, Z)
            eau = (nat < .35) & (em > .15)
            eau |= (nat < .12) & (en_mer(M, X, Z) > .02)
            d = ndimage.map_coordinates(dmer, [np.clip((Z - Z0) / 8 + 7.5, 0, dmer.shape[0] - 1), np.clip((X - X0) / 8 + 7.5, 0, dmer.shape[1] - 1)], order=1)
            fond = -.5 - np.minimum(5.5, d * .12)
            h = np.where(eau, np.minimum(nat, fond), np.maximum(nat, .12))
            h, e = R.coudre(X.ravel(), Z.ravel(), h.ravel())
            h, e = h.reshape(X.shape), e.reshape(X.shape)
            # loin de la route, le detail coute cher et ne se voit pas : lisse, puis arrondi plus gros
            loin = (R.arbre.query(np.stack([X.ravel(), Z.ravel()], 1), workers=2)[0] - 5).reshape(X.shape)
            lis = lambda a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((loin - a) / (b - a), 0, 1))
            h1, h2 = ndimage.gaussian_filter(h, 1.5, mode='nearest'), ndimage.gaussian_filter(h, 3, mode='nearest')
            h1 = h1 + .7 * ndimage.gaussian_filter(h - h1, 1.5, mode='nearest')
            k1, k2 = lis(13, 24), lis(60, 110)
            q = h * (1 - k1) + (h1 * (1 - k2) + h2 * k2) * k1
            h = np.where(eau, np.minimum(q, -.4), np.maximum(q, np.where(h > .1, .1, q)))
            pas = np.where(eau, 10, np.where(loin > 110, 8, np.where(loin > 45, 4, np.where(loin > 13, 2, 1))))
            q = np.round((h + 20) / .05 / pas) * pas
            w = slice(BORD, BORD + 257)
            h, e, eau = (q * .05 - 20)[w, w], e[w, w], eau[w, w]
            hs.append(np.clip(q[w, w], 0, 65535).astype(np.uint16))
            ms.append(natures(photo, mnt, mns, x0, z0, h, eau, e, veg, bat, sable))
            bas[i, j] = h
        meta = {'tuiles': ['%d_%d' % q for q in sorted(l, key=lambda q: (q[1], q[0]))], 'pas': 2, 'unite': .05, 'base': -20}
        o = paquet(os.path.join(DST, 's', '%d_%d.bin' % (c, r)), meta, [('h', np.concatenate(hs), 257), ('m', np.concatenate(ms), 64)])
        dire('s/%d_%d.bin' % (c, r), o // 1024, 'Ko', len(l), 'tuiles')
    lointain(bas, M)


def surfaces_topo(travail):
    """vegetation, batiments, plages, en polygones du monde"""
    def lire(nom):
        for p in (os.path.join(travail, 'corniche', 'topo', nom + '.json'),):
            if os.path.exists(p):
                return lire_json(p)
        import glob
        r, vus = [], set()
        for p in glob.glob(os.path.join(travail, 'topo', nom, '*.json')):
            for f in json.load(open(p, encoding='utf8'))['features']:
                k = f['properties'].get('cleabs') or f.get('id')
                if k not in vus and f['geometry']:
                    vus.add(k)
                    r.append(f)
        return r

    def anneaux(l, garde):
        o = []
        for f in l:
            v = garde(f['properties'])
            if v is None:
                continue
            g = f['geometry']
            for q in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]):
                a = np.array([monde(p)[:2] for p in q[0]])
                if a[:, 0].max() < X0 or a[:, 0].min() > X0 + ZL or a[:, 1].max() < Z0 or a[:, 1].min() > Z0 + ZH:
                    continue
                o.append((a, v, a.min(0), a.max(0)))
        return o
    VEG = {'Bois': 1, 'Forêt fermée de conifères': 1, 'Forêt fermée de feuillus': 1, 'Forêt fermée mixte': 1, 'Forêt ouverte': 1, 'Haie': 2, 'Lande ligneuse': 1, 'Verger': 2, 'Vigne': 2}
    return (anneaux(lire('vegetation'), lambda p: VEG.get(p.get('nature'), 2)), anneaux(lire('batiment'), lambda p: 1), [])


def calque(l, x0, z0, cote, n):
    im = Image.new('L', (n, n), 0)
    d = ImageDraw.Draw(im)
    k = n / cote
    for a, v, lo, hi in l:
        if hi[0] < x0 or lo[0] > x0 + cote or hi[1] < z0 or lo[1] > z0 + cote:
            continue
        d.polygon([((q[0] - x0) * k, (q[1] - z0) * k) for q in a], fill=v)
    return np.array(im)


def natures(photo, mnt, mns, x0, z0, h, eau, e, veg, bat, sable):
    """64 x 64 cases de 8 m : nature (4 bits bas), densite de petite vegetation (4 bits hauts)"""
    p = photo.fenetre(x0, z0, x0 + TUI, z0 + TUI).astype('f4')
    p = p.reshape(256, 8, 256, 8, 3).mean((1, 3))
    r, g, b = p[..., 0], p[..., 1], p[..., 2]
    lum = (r + g + b) / 3
    vert = (g - (r + b) / 2) / np.maximum(20, lum)
    chaud = (r - b) / np.maximum(20, lum)
    haut = np.nan_to_num(mns.fenetre(x0, z0, x0 + TUI, z0 + TUI) - mnt.fenetre(x0, z0, x0 + TUI, z0 + TUI), nan=0).reshape(256, 4, 256, 4).mean((1, 3))
    gz, gx = np.gradient(h, 2.0)
    pente = np.hypot(gx, gz)[:256, :256]
    v = calque(veg, x0, z0, TUI, 256)
    m = calque(bat, x0, z0, TUI, 256)
    mb = ndimage.uniform_filter((m > 0).astype('f4'), 25)
    mer = eau[:256, :256]
    alt = h[:256, :256]
    s = np.full((256, 256), 3, int)
    vegetal = (vert > .035) | (haut > .35) & (m == 0)
    s[vegetal & (mb > .07)] = 2
    s[vegetal & (mb <= .07)] = 1
    s[(v == 1) & (mb <= .12)] = 1
    s[~vegetal & (mb > .10) & (np.abs(chaud) < .22) & (v == 0)] = 4
    pres = ndimage.distance_transform_edt(~mer) * 2 if mer.any() else np.full((256, 256), 999.)
    s[~vegetal & (pres < 45) & (alt < 3.2) & (pente < .22) & (lum > 135) & (mb < .1)] = 5
    s[(pente > 1.0) & ~((haut > 1.5) & (pente < 1.4))] = 0
    s[~vegetal & (pente > .62) & (mb < .1)] = 0
    s[mer] = 6
    dens = np.clip((vert - .0) * 6, 0, 1) * .6 + np.clip(haut / 1.2, 0, 1) * (haut < 3) * .7 + (haut >= 3) * .35
    dens = np.where(np.isin(s, (0, 1, 2, 3)), dens, 0) * np.where(s == 0, .5, 1)
    dens[(e[:256, :256] < .2) | (m > 0) | mer] = 0
    c = np.zeros((7, 64, 64))
    for k in range(7):
        c[k] = ((s == k) & (e[:256, :256] > 0)).reshape(64, 4, 64, 4).sum((1, 3))
    q = c.argmax(0)
    q[c.sum(0) == 0] = 4
    dn = np.clip(np.round(dens.reshape(64, 4, 64, 4).mean((1, 3)) * 15), 0, 15).astype(int)
    return (q | dn << 4).astype(np.uint8)


def lointain(bas, M):
    """relief32.bin : ce que le socle dessine sous notre relief fin"""
    base = lire_paquet(os.path.join(DST, '..', 'cote-azur', 'relief.bin'))
    a = base['y'].reshape(base['meta']['h'], base['meta']['l']).astype(int)
    c0, r0 = int((X0 - X0N) / 32), int((Z0 - Z0N) / 32)
    y = a[r0:r0 + ZH // 32 + 1, c0:c0 + ZL // 32 + 1].copy()
    ni, nj = ZL // TUI, ZH // TUI
    pris = np.zeros((nj, ni), bool)
    plein = np.full((ZH // 2 + 1, ZL // 2 + 1), 9999., 'f4')
    for (i, j), h in bas.items():
        pris[j, i] = True
        v = plein[j * 256:j * 256 + 257, i * 256:i * 256 + 257]
        np.minimum(v, h.astype('f4'), out=v)
    mini = ndimage.minimum_filter(plein, size=65, mode='nearest')[::16, ::16]
    # un noeud est a l'interieur si les quatre tuiles qui l'entourent sont a nous
    q = np.pad(pris, 1)
    n = 16
    J, I = np.mgrid[0:ZH // 32 + 1, 0:ZL // 32 + 1]
    dedans = np.ones(J.shape, bool)
    for dj in (0, -1):
        for di in (0, -1):
            jj = np.where(J % n == 0, J // n + dj, J // n)
            ii = np.where(I % n == 0, I // n + di, I // n)
            dedans &= q[jj + 1, ii + 1]
    x, z = X0 + I * 32., Z0 + J * 32.
    mer = en_mer(M, x, z) > .5
    m = dedans & ~mer
    neuf = np.clip(np.round(np.maximum(.4, mini - 2) * 4), 0, 65535).astype(int)
    y[m] = np.minimum(y[m], neuf[m])
    o = paquet(os.path.join(DST, 'relief32.bin'), {'l': y.shape[1], 'h': y.shape[0], 'pas': 32, 'unite': .25, 'x0': X0, 'z0': Z0, 'colonne': c0, 'rangee': r0}, [('y', y.astype(np.uint16), y.shape[1])])
    dire('relief32.bin', o // 1024, 'Ko', int(m.sum()), 'noeuds abaisses sur', y.size)


# ------------------------------------------------------------------ photo
def etalonner(a):
    """memes couleurs que le socle (outils/cote-azur/fabriquer.py)"""
    f = a.astype('f4') / 255
    f = np.clip((f - np.array([.035, .045, .070], 'f4')) / np.array([.93, .93, .90], 'f4'), 0, 1)
    f = f ** 0.76
    g = f @ np.array([.30, .59, .11], 'f4')
    f = g[..., None] + (f - g[..., None]) * 1.34
    return np.clip(f, 0, 1)


FOND = np.array([.055, .17, .25], 'f4')


def combler(f, trou, toit):
    """efface les pixels marques : moyenne de ce qui les entoure, de proche en proche (pyramide), sans jamais prendre la couleur d'un toit"""
    w = (~trou & ~toit).astype('f4')
    nv = [(f * w[..., None], w)]
    while min(nv[-1][1].shape) > 4:
        c, q = nv[-1]
        h, l = (c.shape[0] + 1) // 2, (c.shape[1] + 1) // 2
        c2 = np.zeros((h * 2, l * 2, 3), 'f4')
        q2 = np.zeros((h * 2, l * 2), 'f4')
        c2[:c.shape[0], :c.shape[1]], q2[:q.shape[0], :q.shape[1]] = c, q
        nv.append((c2.reshape(h, 2, l, 2, 3).sum((1, 3)), q2.reshape(h, 2, l, 2).sum((1, 3))))
    r = nv[-1][0] / np.maximum(1e-3, nv[-1][1])[..., None]
    for c, q in nv[-2::-1]:
        g = np.repeat(np.repeat(r, 2, 0), 2, 1)[:c.shape[0], :c.shape[1]]
        g = ndimage.uniform_filter(g, (3, 3, 1), mode='nearest')
        k = np.minimum(1, q)[..., None]
        r = np.where(q[..., None] > 0, c / np.maximum(1e-3, q)[..., None], g) * k + g * (1 - k)
    return np.where(trou[..., None], r, f)


def photos(travail):
    from concurrent.futures import ProcessPoolExecutor
    T = tuiles_presentes(travail)
    os.makedirs(os.path.join(DST, 'sol'), exist_ok=True)
    total = 0
    with ProcessPoolExecutor(2, initializer=prepare_photo, initargs=(travail,)) as ex:
        for k, (n, o) in enumerate(ex.map(une_photo, T)):
            total += o
            if k % 20 == 19:
                dire(k + 1, 'tuiles', total // 1024, 'Ko')
    dire('sol/ :', len(T), 'tuiles', total // 1024, 'Ko')


def prepare_photo(travail):
    global W_photo, W_R, W_dmer, W_M, W_mnt, W_bat
    W_bat = surfaces_topo(travail)[1]
    W_mnt, _, W_photo = sources(travail)
    W_photo_cache = 40
    W_R = Routes()
    W_M = mer8(travail)
    W_dmer = ndimage.distance_transform_edt(W_M) * 8


def une_photo(t):
    i, j = t
    marge = 24                                         # de quoi remplir jusqu'au bord sans couture
    x0, z0 = X0 + i * TUI - marge, Z0 + j * TUI - marge
    n = TUI + 2 * marge
    p = W_photo.fenetre(x0, z0, x0 + n, z0 + n)
    vide = (p.reshape(n, 4, n, 4, 3).max((1, 3, 4)) == 0)
    f = p.reshape(n, 4, n, 4, 3).astype('f4').mean((1, 3))
    # le large, puis la chaussee
    masque = Image.new('L', (n * 2, n * 2), 0)
    d = ImageDraw.Draw(masque)
    N = W_R.N
    pr = (N.p[:, 0] > x0 - 12) & (N.p[:, 0] < x0 + n + 12) & (N.p[:, 1] > z0 - 12) & (N.p[:, 1] < z0 + n + 12)
    tun = N.R['dr'].astype(int) & 1
    q2 = lambda q: ((q[0] - x0) * 2, (q[1] - z0) * 2)
    for t in np.unique(np.searchsorted(N.deb, np.where(pr)[0], side='right') - 1):
        a = np.arange(N.deb[t], N.deb[t + 1])
        G, D = N.p[a] - N.n[a] * (N.lg[a] + 1.5)[:, None], N.p[a] + N.n[a] * (N.ld[a] + 1.5)[:, None]
        for k in range(len(a) - 1):
            if tun[a[k]] and tun[a[k + 1]]:
                continue
            d.polygon([q2(G[k]), q2(G[k + 1]), q2(D[k + 1]), q2(D[k])], fill=255)
    for k, (S, b, T) in N.mail.items():
        if abs(N.np[k, 0] - x0 - n / 2) < n and abs(N.np[k, 1] - z0 - n / 2) < n:
            for a in T:
                d.polygon([q2(S[s]) for s in a], fill=255, outline=255)
    trou = np.array(masque).reshape(n, 2, n, 2).max((1, 3)) > 0
    trou = ndimage.binary_dilation(trou)
    toit = ndimage.binary_dilation(calque(W_bat, x0, z0, n, n))
    f = combler(f, trou | vide, toit)
    f = etalonner(f)
    xs, zs = np.meshgrid(x0 + np.arange(n) + .5, z0 + np.arange(n) + .5)
    dm = ndimage.map_coordinates(W_dmer, [np.clip((zs - Z0) / 8 + 7.5, 0, W_dmer.shape[0] - 1), np.clip((xs - X0) / 8 + 7.5, 0, W_dmer.shape[1] - 1)], order=1)
    k = np.clip((dm - 60) / 260, 0, 1)
    k = np.where(vide & (dm > 0), 1, k)[..., None]
    f = f * (1 - k) + FOND * k
    c = marge - 4
    a = Image.fromarray((f[c:c + 520, c:c + 520] * 255 + .5).astype(np.uint8))
    p = os.path.join(DST, 'sol', '%d_%d.webp' % (i, j))
    a.save(p, quality=55, method=6)
    return t, os.path.getsize(p)


if __name__ == '__main__':
    travail = sys.argv[1]
    quoi = sys.argv[2] if len(sys.argv) > 2 else 'tout'
    if quoi in ('tout', 'relief'):
        relief(travail)
    if quoi in ('tout', 'photo'):
        photos(travail)
