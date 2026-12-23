#!/usr/bin/env python3
"""
GGgames - decor 3D « Côte d’Azur » : fabrication des fichiers servis par l'appli.

    python3 outils/cote-azur/fabriquer.py <dossier_de_travail> <etape> [...]

Etapes : mer, relief, vegetation, sol, aero, batiments, routes, loin, index (ou « tout »).
Entree : le dossier rempli par telecharger.py. Sortie : data/cote-azur/.
Repere de l'appli : origine au centre de la zone, x vers l'est, z vers le SUD,
y = altitude, en metres. Format des paquets .bin : voir js/sim/outils.js.
"""
import glob, json, math, os, struct, sys, zlib
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

SRC = os.path.abspath(sys.argv[1])
ICI = os.path.dirname(os.path.abspath(__file__))
DST = os.path.normpath(os.path.join(ICI, '..', '..', 'data', 'cote-azur'))
X0, Y0, NC, NR, T = 1010000, 6273000, 7, 5, 8192
X1, Y1 = X0 + NC * T, Y0 + NR * T            # est, nord
CX, CY = (X0 + X1) / 2, (Y0 + Y1) / 2        # origine du monde
MARGE = 4                                    # pixels de debord autour de chaque tuile (bords sans couture)

# pistes : seuils en Lambert 93, releves sur la photo aerienne (voir index)
PISTES = json.load(open(os.path.join(ICI, 'pistes.json'), encoding='utf8'))


def paquet(nom, meta, sections):
    corps, tete = b'', []
    for n, a, pas in sections:
        a = np.asarray(a)
        typ = {'uint8': 'u8', 'uint16': 'u16', 'int16': 'i16'}[a.dtype.name]
        m = a.reshape(-1, pas).astype(np.int64)
        d = m.copy()
        d[:, 1:] -= m[:, :-1]
        d[1:, 0] -= m[:-1, 0]
        if typ == 'u8':
            brut = (d & 255).astype(np.uint8).tobytes()
        else:
            d &= 65535
            brut = (d & 255).astype(np.uint8).tobytes() + (d >> 8).astype(np.uint8).tobytes()
        z = zlib.compress(brut, 9)
        tete.append({'nom': n, 'type': typ, 'n': int(a.size), 'pas': int(pas), 'debut': len(corps), 'taille': len(z)})
        corps += z
    h = json.dumps({'meta': meta, 'sections': tete}, ensure_ascii=False, separators=(',', ':')).encode('utf8')
    chemin = os.path.join(DST, nom)
    with open(chemin, 'wb') as f:
        f.write(b'GGP1' + struct.pack('<I', len(h)) + h + corps)
    print(nom, os.path.getsize(chemin) // 1024, 'Ko', [(t['nom'], t['taille'] // 1024) for t in tete], flush=True)


def entites(nom):
    vus = set()
    for p in sorted(glob.glob(os.path.join(SRC, 'topo', nom, '*.json'))):
        for f in json.load(open(p, encoding='utf8'))['features']:
            c = f['properties'].get('cleabs') or f['id']
            if c in vus or not f['geometry']:
                continue
            vus.add(c)
            yield f


def polys(g):
    if g['type'] == 'Polygon':
        yield g['coordinates']
    elif g['type'] == 'MultiPolygon':
        for p in g['coordinates']:
            yield p


def lignes(g):
    if g['type'] == 'LineString':
        yield g['coordinates']
    elif g['type'] == 'MultiLineString':
        for p in g['coordinates']:
            yield p


def alti8():
    """relief brut a 8 m (7168 x 5120), nord en haut, trous a NaN"""
    p = os.path.join(SRC, 'alti8.npy')
    if os.path.exists(p):
        a = np.load(p)
    else:
        a = np.vstack([np.hstack([np.fromfile(os.path.join(SRC, 'alti', '%d_%d.bil' % (X0 + T * c, Y0 + T * (NR - 1 - r))),
                                              '<f4').reshape(1024, 1024) for c in range(NC)]) for r in range(NR)])
        np.save(p, a)
    a = a.copy()
    a[a < -100] = np.nan
    return a


def pix(pts, pas):
    return [((q[0] - X0) / pas, (Y1 - q[1]) / pas) for q in pts]


# ---------------------------------------------------------------- mer
def mer():
    """masque de mer a 8 m : le trait de cote de la BD TOPO ferme le bassin, on remplit depuis le large"""
    a = alti8()
    H, W = a.shape
    im = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(im)
    for f in entites('cote'):
        for l in lignes(f['geometry']):
            d.line(pix(l, 8), fill=1, width=2)
    mur = np.array(im) > 0
    haut = np.nan_to_num(a, nan=0) > 1.2
    libre = ~mur & ~haut
    lab, _ = ndimage.label(libre)
    graine = lab[H - 10, W - 10]
    m = lab == graine
    m = ndimage.binary_dilation(m, iterations=1) & ~haut   # jusqu'au milieu du trait
    # eaux interieures notables (ports, lacs)
    im2 = Image.new('L', (W, H), 0)
    d2 = ImageDraw.Draw(im2)
    n = 0
    for f in entites('eau'):
        for p in polys(f['geometry']):
            xs = [q[0] for q in p[0]]; ys = [q[1] for q in p[0]]
            if (max(xs) - min(xs)) * (max(ys) - min(ys)) < 40000:
                continue
            nat = (f['properties'].get('nature') or '').lower()
            if 'lac' in nat or 'retenue' in nat or 'plan' in nat or 'mare' in nat or 'bassin' in nat:
                d2.polygon(pix(p[0], 8), fill=1); n += 1
                for tr in p[1:]:
                    d2.polygon(pix(tr, 8), fill=0)
    lacs = np.array(im2) > 0
    np.save(os.path.join(SRC, 'mer8.npy'), m)
    np.save(os.path.join(SRC, 'lacs8.npy'), lacs)
    print('mer', round(m.mean(), 4), 'lacs', n, round(lacs.mean(), 5), 'mer haute', float(np.nanmax(np.where(m, np.nan_to_num(a), 0))), flush=True)
    Image.fromarray(((m * 200 + lacs * 255).clip(0, 255)).astype('u1')).resize((1792, 1280)).save(os.path.join(SRC, 'v_mer.png'))
    # distance signee au rivage, a 16 m, 2 m par cran, 128 = rivage, < 128 = mer
    eau = m | lacs
    dt = ndimage.distance_transform_edt(~eau) - ndimage.distance_transform_edt(eau)
    dt = dt.reshape(H // 2, 2, W // 2, 2).mean((1, 3)) * 8
    q = np.clip(np.round(128 + dt / 2), 0, 255).astype(np.uint8)
    paquet('rivage.bin', {'l': W // 2, 'h': H // 2, 'pas': 16, 'cran': 2, 'zero': 128}, [('d', q, W // 2)])


# ---------------------------------------------------------------- relief
def piste_xy(p):
    return np.array(p['a'], float), np.array(p['b'], float)


def relief():
    a = np.nan_to_num(alti8(), nan=0.0)
    trou = np.isnan(alti8())
    m = np.load(os.path.join(SRC, 'mer8.npy'))
    # le petit coin italien : Copernicus
    if os.path.exists(os.path.join(SRC, 'italie8.npy')):
        it = np.load(os.path.join(SRC, 'italie8.npy'))
        a = np.where(trou & ~m, it, a)
    a[m] = 0
    a = np.maximum(a, np.where(m, 0, 0.4))
    # sommets tous les 32 m : moyenne locale legere (garde les cretes)
    f = ndimage.uniform_filter(a, 3, mode='nearest')
    H, W = a.shape
    ys = np.minimum(np.arange(NR * 256 + 1) * 4, H) - 0.5
    xs = np.minimum(np.arange(NC * 256 + 1) * 4, W) - 0.5
    g = ndimage.map_coordinates(f, np.meshgrid(ys, xs, indexing='ij'), order=1, mode='nearest')
    mm = ndimage.map_coordinates(m.astype('f4'), np.meshgrid(ys, xs, indexing='ij'), order=1, mode='nearest')
    g = np.where(mm > 0.5, 0, np.maximum(g, 0.4))
    # plates-formes des pistes : plan incline entre les deux seuils, raccord doux
    E = X0 + np.arange(NC * 256 + 1) * 32.0
    N = Y1 - np.arange(NR * 256 + 1) * 32.0
    EE, NN = np.meshgrid(E, N)
    for p in PISTES:
        A, B = piste_xy(p)
        L = np.hypot(*(B - A)); u = (B - A) / L
        t = (EE - A[0]) * u[0] + (NN - A[1]) * u[1]
        s = np.abs(-(EE - A[0]) * u[1] + (NN - A[1]) * u[0])
        h = p['alt'][0] + (p['alt'][1] - p['alt'][0]) * np.clip(t / L, 0, 1)
        hors = np.hypot(np.maximum(s - (p['largeur'] / 2 + 40), 0), np.maximum(np.maximum(-t, t - L) - 60, 0))
        k = np.clip(1 - hors / 90, 0, 1); k = k * k * (3 - 2 * k)
        k = np.where(mm > 0.5, 0, k)
        g = g * (1 - k) + h * k
        print(p['id'], round(L), 'm, cap', round(math.degrees(math.atan2(u[0], u[1])) % 360, 1))
    q = np.clip(np.round(g * 4), 0, 65535).astype(np.uint16)
    paquet('relief.bin', {'l': q.shape[1], 'h': q.shape[0], 'pas': 32, 'unite': 0.25}, [('y', q, q.shape[1])])
    print('max', g.max())


# ---------------------------------------------------------------- vegetation
def vegetation():
    """couverture boisee par cellule de 32 m : 6 bits de densite, 2 bits de type
    (0 feuillus / mixte, 1 coniferes, 2 oliviers et vergers, 3 maquis bas)"""
    W, H = NC * 1024, NR * 1024
    couv = np.zeros((4, H // 4, W // 4), 'f4')
    im = [Image.new('L', (W, H), 0) for _ in range(4)]
    d = [ImageDraw.Draw(i) for i in im]
    poids = {'Forêt fermée de conifères': (1, 1), 'Forêt fermée de feuillus': (0, 1), 'Forêt fermée mixte': (0, 1),
             'Forêt ouverte': (0, .45), 'Bois': (0, .9), 'Haie': (0, .8), 'Verger': (2, .5), 'Lande ligneuse': (3, .6),
             'Zone arborée': (0, .8), 'Vigne': (3, .15), 'Peupleraie': (0, .9)}
    c = {}
    for f in entites('vegetation'):
        nat = f['properties'].get('nature'); c[nat] = c.get(nat, 0) + 1
        k, p = poids.get(nat, (0, .6))
        for q in polys(f['geometry']):
            d[k].polygon(pix(q[0], 8), fill=int(p * 100))
            for tr in q[1:]:
                if len(tr) > 3:
                    d[k].polygon(pix(tr, 8), fill=0)
    print(c)
    for k in range(4):
        couv[k] = np.array(im[k], 'f4').reshape(H // 4, 4, W // 4, 4).mean((1, 3)) / 100
    m = np.load(os.path.join(SRC, 'mer8.npy')).reshape(H // 4, 4, W // 4, 4).mean((1, 3))
    typ = couv.argmax(0); tot = np.clip(couv.sum(0), 0, 1)
    tot[m > .3] = 0
    q = (np.round(tot * 63).astype(np.uint8) | (typ << 6).astype(np.uint8))
    q[tot == 0] = 0
    paquet('vegetation.bin', {'l': W // 4, 'h': H // 4, 'pas': 32}, [('v', q, W // 4)])


# ---------------------------------------------------------------- photo du sol
def etalonner(a):
    """photo aerienne -> couleurs de decor : voile bleu retire, ombres debouchees, un peu de vivacite"""
    f = a.astype('f4') / 255
    f = np.clip((f - np.array([.035, .045, .070], 'f4')) / np.array([.93, .93, .90], 'f4'), 0, 1)
    f = f ** 0.76
    g = f @ np.array([.30, .59, .11], 'f4')
    f = g[..., None] + (f - g[..., None]) * 1.34
    return np.clip(f, 0, 1)


FOND = np.array([.055, .17, .25], 'f4')      # couleur du large, sous l'eau dessinee par l'appli


def ortho(x0, y0, x1, y1):
    """mosaique brute a 2 m/pixel, nord en haut"""
    w, h = int((x1 - x0) / 2), int((y1 - y0) / 2)
    out = np.full((h, w, 3), 255, np.uint8)
    for x in range(X0 + int((x0 - X0) // 4096) * 4096, int(math.ceil(x1)), 4096):
        for y in range(Y0 + int((y0 - Y0) // 4096) * 4096, int(math.ceil(y1)), 4096):
            p = os.path.join(SRC, 'ortho', '%d_%d.jpg' % (x, y))
            if not os.path.exists(p):
                continue
            a = np.array(Image.open(p).convert('RGB'))
            # intersection
            ex0, ex1 = max(x, x0), min(x + 4096, x1); ny0, ny1 = max(y, y0), min(y + 4096, y1)
            if ex0 >= ex1 or ny0 >= ny1:
                continue
            sx, sy = int((ex0 - x) / 2), int((y + 4096 - ny1) / 2)
            dx, dy = int((ex0 - x0) / 2), int((y1 - ny1) / 2)
            ww, hh = int((ex1 - ex0) / 2), int((ny1 - ny0) / 2)
            out[dy:dy + hh, dx:dx + ww] = a[sy:sy + hh, sx:sx + ww]
    return out


def dist_mer():
    p = os.path.join(SRC, 'dmer.npy')
    if os.path.exists(p):
        return np.load(p)
    m = np.load(os.path.join(SRC, 'mer8.npy'))
    d = (ndimage.distance_transform_edt(m) * 8).astype('f4')   # distance au rivage, en mer
    np.save(p, d)
    return d


def ech(a, x0, y1, pas, w, h):
    """echantillonne une grille a 8 m sur une image quelconque"""
    xs = (x0 + (np.arange(w) + .5) * pas - X0) / 8 - .5
    ys = (Y1 - (y1 - (np.arange(h) + .5) * pas)) / 8 - .5
    return ndimage.map_coordinates(a, np.meshgrid(ys, xs, indexing='ij'), order=1, mode='nearest')


def noyer(f, x0, y1, pas):
    """la mer au large devient unie (la photo n'y sert a rien) ; pres du bord on garde les fonds clairs"""
    h, w = f.shape[:2]
    d = ech(dist_mer(), x0, y1, pas, w, h)
    k = np.clip((d - 60) / 260, 0, 1)[..., None]
    blanc = (f.min(-1) > .97) & (d > 20)
    k = np.where(blanc[..., None], 1, k)
    return f * (1 - k) + FOND * k


def une_tuile(cr):
    c, r = cr
    n = 2048
    pas = T / (n - 2 * MARGE)
    x0 = X0 + c * T - MARGE * pas; y1 = Y1 - r * T + MARGE * pas
    cote = n * pas
    b = ortho(x0 - 64 - x0 % 2, y1 - cote - 64 - (y1 - cote) % 2, x0 + cote + 64, y1 + 64)
    bx0 = x0 - 64 - x0 % 2; by0 = y1 - cote - 64 - (y1 - cote) % 2
    im = Image.fromarray(b)
    H = b.shape[0]
    by1 = by0 + H * 2
    boite = ((x0 - bx0) / 2, (by1 - y1) / 2, (x0 + cote - bx0) / 2, (by1 - (y1 - cote)) / 2)
    im = im.resize((n, n), Image.LANCZOS, box=boite)
    brut = np.array(im)
    # le debord hors de la zone (4 pixels) n'a pas de photo : on repete le bord
    if r == 0:
        brut[:MARGE + 1] = brut[MARGE + 1]
    if r == NR - 1:
        brut[-MARGE - 1:] = brut[-MARGE - 2]
    if c == 0:
        brut[:, :MARGE + 1] = brut[:, MARGE + 1][:, None]
    if c == NC - 1:
        brut[:, -MARGE - 1:] = brut[:, -MARGE - 2][:, None]
    f = etalonner(brut)
    it = os.path.join(SRC, 'italie_rgb.npy')
    if os.path.exists(it) and c == NC - 1:
        g = np.load(it, mmap_mode='r')
        trou = brut.min(-1) > 250
        trou = ndimage.binary_dilation(ndimage.binary_opening(trou, iterations=6), iterations=14)
        if trou.any():
            can = np.stack([ech(g[..., k].astype('f4'), x0, y1, pas, n, n) for k in range(3)], -1)
            k = ndimage.gaussian_filter(trou.astype('f4'), 5)[..., None]
            k = np.clip(k * 1.6, 0, 1)
            f = f * (1 - k) + can * k
    f = noyer(f, x0, y1, pas)
    a = Image.fromarray((f * 255 + .5).astype(np.uint8))
    os.makedirs(os.path.join(DST, 'sol', 'hd'), exist_ok=True)
    a.save(os.path.join(DST, 'sol', 'hd', '%d_%d.webp' % (c, r)), quality=66, method=6)
    a.resize((1024, 1024), Image.BOX).save(os.path.join(DST, 'sol', '%d_%d.webp' % (c, r)), quality=70, method=6)
    return c, r


def tuiles_de_terre():
    m = np.load(os.path.join(SRC, 'mer8.npy'))
    d = dist_mer()
    return [(c, r) for r in range(NR) for c in range(NC) if d[r * 1024:(r + 1) * 1024, c * 1024:(c + 1) * 1024].min() < 200]


def sol():
    from concurrent.futures import ProcessPoolExecutor
    l = tuiles_de_terre()
    with ProcessPoolExecutor(4) as ex:
        for c, r in ex.map(une_tuile, l):
            pass
    t = [sum(os.path.getsize(p) for p in glob.glob(os.path.join(DST, 'sol', s, '*.webp'))) // 1024 for s in ('', 'hd')]
    print('sol', len(l), 'tuiles', t, 'Ko', flush=True)


AEROS = {'nice': (1037600, 6290950, 4096), 'cannes': (1018000, 6278300, 3072)}   # x ouest, y sud, cote


def aero():
    os.makedirs(os.path.join(DST, 'aero'), exist_ok=True)
    for nom, (x0, y0, cote) in AEROS.items():
        f = sorted(glob.glob(os.path.join(SRC, 'aero_' + nom, '*.jpg')))
        xy = [tuple(int(v) for v in os.path.basename(p)[:-4].split('_')) for p in f]
        bx, by = min(p[0] for p in xy), min(p[1] for p in xy)
        n = max(p[0] for p in xy) - bx + 2048
        b = np.zeros((n, n, 3), np.uint8)
        for p, (x, y) in zip(f, xy):
            j = n - (y - by) - 2048
            b[j:j + 2048, x - bx:x - bx + 2048] = np.array(Image.open(p).convert('RGB'))
        im = Image.fromarray(b).crop((x0 - bx, n - (y0 - by) - cote, x0 - bx + cote, n - (y0 - by))).resize((2048, 2048), Image.LANCZOS)
        g = noyer(etalonner(np.array(im)), x0, y0 + cote, cote / 2048)
        Image.fromarray((g * 255 + .5).astype(np.uint8)).save(os.path.join(DST, 'aero', nom + '.webp'), quality=74, method=6)
        print(nom, os.path.getsize(os.path.join(DST, 'aero', nom + '.webp')) // 1024, 'Ko', flush=True)


# ---------------------------------------------------------------- batiments
def tranches(poly, mrr):
    """un batiment en L, en U… devient plusieurs boites : on le coupe en tranches le long de son grand cote"""
    from shapely.geometry import Polygon, box
    from shapely import affinity
    q = list(mrr.exterior.coords)
    e = [(math.hypot(q[i + 1][0] - q[i][0], q[i + 1][1] - q[i][1]), i) for i in range(2)]
    L, i = max(e); l = min(e)[0]
    ang = math.degrees(math.atan2(q[i + 1][1] - q[i][1], q[i + 1][0] - q[i][0]))
    o = mrr.centroid
    if poly.area / max(mrr.area, 1) > .72 or poly.area < 350:
        return [(o.x, o.y, L, l, ang)]
    P = affinity.rotate(poly, -ang, origin=o)
    n = max(3, min(12, int(L / 9)))
    morceaux = []
    for k in range(n):
        a = o.x - L / 2 + L * k / n; b = a + L / n
        s = P.intersection(box(a, o.y - l, b, o.y + l))
        for g in (s.geoms if hasattr(s, 'geoms') else [s]):
            if g.is_empty or g.area < 12:
                continue
            x0, y0, x1, y1 = g.bounds
            f = morceaux[-1] if morceaux else None
            if f and abs(f[1] - y0) < 3 and abs(f[3] - y1) < 3 and abs(f[2] - a) < .1:
                f[2] = b
            else:
                morceaux.append([a, y0, b, y1])
    out = []
    ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    for x0, y0, x1, y1 in morceaux:
        dx, dy = (x0 + x1) / 2 - o.x, (y0 + y1) / 2 - o.y
        L2, l2, an = x1 - x0, y1 - y0, ang
        if l2 > L2:
            L2, l2, an = l2, L2, ang + 90
        out.append((o.x + dx * ca - dy * sa, o.y + dx * sa + dy * ca, L2, l2, an))
    return out or [(o.x, o.y, L, l, ang)]


def page_bat(p):
    from shapely.geometry import Polygon
    out = []
    for f in json.load(open(p, encoding='utf8'))['features']:
        if not f['geometry']:
            continue
        pr = f['properties']
        h = pr.get('hauteur') or 0
        for k, g in enumerate(polys(f['geometry'])):
            try:
                P = Polygon([(q[0], q[1]) for q in g[0]], [[(q[0], q[1]) for q in t] for t in g[1:] if len(t) > 3])
                if not P.is_valid:
                    P = P.buffer(0)
                if P.is_empty or P.area < 45:
                    continue
                hh = h if h else (4 if P.area < 250 else 6)
                if hh < 2.5 or (pr.get('construction_legere') and P.area < 150):
                    continue
                if hasattr(P, 'geoms'):
                    P = max(P.geoms, key=lambda z: z.area)
                res = {'Résidentiel': 0, 'Industriel': 1, 'Commercial et services': 2}.get(pr.get('usage_1'), 3)
                for b in tranches(P, P.minimum_rotated_rectangle):
                    out.append((pr.get('cleabs', '') + str(k),) + b + (hh, res))
            except Exception as e:
                print('batiment ignore', pr.get('cleabs'), e)
    return out


def batiments():
    from concurrent.futures import ProcessPoolExecutor
    cache = os.path.join(SRC, 'bat.npy')
    if not os.path.exists(cache):
        vus, tout = set(), []
        with ProcessPoolExecutor(4) as ex:
            for l in ex.map(page_bat, sorted(glob.glob(os.path.join(SRC, 'topo', 'batiments', '*.json')))):
                nv = {b[0] for b in l} - vus
                tout += [b[1:] for b in l if b[0] in nv]
                vus |= nv
        np.save(cache, np.array(tout, 'f8'))
    B = np.load(cache)
    ok = (B[:, 0] > X0 + 5) & (B[:, 0] < X1 - 5) & (B[:, 1] > Y0 + 5) & (B[:, 1] < Y1 - 5) & (B[:, 2] > 4) & (B[:, 3] > 3)
    B = B[ok]
    vol = B[:, 2] * B[:, 3] * B[:, 5]
    # importance : le volume, et le littoral (survole a basse altitude) passe avant l'arriere-pays
    m = np.load(os.path.join(SRC, 'mer8.npy'))
    dterre = ndimage.distance_transform_edt(~m) * 8
    ix = np.clip(((B[:, 0] - X0) / 8).astype(int), 0, m.shape[1] - 1); iy = np.clip(((Y1 - B[:, 1]) / 8).astype(int), 0, m.shape[0] - 1)
    imp = vol * np.where(dterre[iy, ix] < 3000, 2.2, 1.0)
    garde = np.argsort(-imp)[:230000]
    B, vol, ix, iy = B[garde], vol[garde], ix[garde], iy[garde]
    # la couleur du toit vient de la photo (2 m/pixel), tuile par tuile
    coul = np.zeros((len(B), 3), 'f4')
    for x in range(X0, X1, 4096):
        for y in range(Y0, Y1, 4096):
            s = np.where((B[:, 0] >= x) & (B[:, 0] < x + 4096) & (B[:, 1] >= y) & (B[:, 1] < y + 4096))[0]
            p = os.path.join(SRC, 'ortho', '%d_%d.jpg' % (x, y))
            if not len(s) or not os.path.exists(p):
                continue
            im = etalonner(np.array(Image.open(p).convert('RGB').filter(ImageFilter.BoxBlur(1))))
            px = np.clip(((B[s, 0] - x) / 2).astype(int), 0, 2047); py = np.clip(((y + 4096 - B[s, 1]) / 2).astype(int), 0, 2047)
            coul[s] = im[py, px]
    c565 = ((np.round(coul[:, 0] * 31).astype(int) << 11) | (np.round(coul[:, 1] * 63).astype(int) << 5) | np.round(coul[:, 2] * 31).astype(int)).astype(np.uint16)
    # rangement par carre de 2 048 m, du plus gros au plus petit
    cx = ((B[:, 0] - X0) // 2048).astype(int); cy = ((Y1 - B[:, 1]) // 2048).astype(int)
    nx = NC * 4; carre = cy * nx + cx
    o = np.lexsort((-vol, carre))
    B, c565, carre = B[o], c565[o], carre[o]
    nb = np.bincount(carre, minlength=nx * NR * 4).astype(np.uint16)
    x = np.round((B[:, 0] - X0 - (carre % nx) * 2048) * 8).clip(0, 16383).astype(np.uint16)
    z = np.round((Y1 - B[:, 1] - (carre // nx) * 2048) * 8).clip(0, 16383).astype(np.uint16)
    L = np.round(B[:, 2]).clip(1, 255).astype(np.uint8); l = np.round(B[:, 3]).clip(1, 255).astype(np.uint8)
    # angle dans l'appli : rotation autour de y (sens trigonometrique vu de dessus, x est, z sud) = angle Lambert
    an = np.round((B[:, 4] % 180) / 180 * 256).astype(int) % 256
    h = np.round(B[:, 5] * 2).clip(4, 255).astype(np.uint8)
    n = len(B)
    paquet('batiments.bin', {'carre': 2048, 'nx': nx, 'nz': NR * 4, 'n': n,
           'doc': 'x,z en 1/8 m dans le carre ; L,l en m ; a : 256 = 180° ; h en 1/2 m ; c : toit RVB565 ; u : 0 logement 1 industrie 2 commerce 3 autre'},
           [('nb', nb, nx), ('x', x, 1 if False else n), ('z', z, n), ('L', L, n), ('l', l, n), ('a', an.astype(np.uint8), n), ('h', h, n), ('c', c565, n), ('u', B[:, 6].astype(np.uint8), n)])
    print(n, 'boites, max par carre', nb.max(), 'hauteur max', h.max() / 2)


# ---------------------------------------------------------------- routes
def routes():
    """grands axes (importance 1 a 4) : traces simplifies, pour l'eclairage de nuit et la circulation"""
    from shapely.geometry import LineString
    pts, lg, imp, larg = [], [], [], []
    for f in entites('routes'):
        p = f['properties']
        i = int(p.get('importance') or 9) if str(p.get('importance') or '').isdigit() else 9
        if i > 4 or p.get('fictif') or str(p.get('position_par_rapport_au_sol') or '0').startswith('-'):
            continue
        for l in lignes(f['geometry']):
            s = LineString([(q[0], q[1]) for q in l]).simplify(2.0)
            c = [q for q in s.coords if X0 < q[0] < X1 and Y0 < q[1] < Y1]
            if len(c) < 2 or s.length < 15:
                continue
            for q in c:
                pts.append((q[0] - X0, Y1 - q[1]))
            lg.append(min(len(c), 65535)); imp.append(i); larg.append(min(255, round((p.get('largeur_de_chaussee') or 5) * 10)))
    P = np.round(np.array(pts)).astype(np.uint16)
    print(len(lg), 'troncons', len(P), 'points', np.bincount(imp))
    paquet('routes.bin', {'n': len(lg), 'doc': 'x,z en m depuis le coin nord-ouest'},
           [('nb', np.array(lg, np.uint16), len(lg)), ('imp', np.array(imp, np.uint8), len(lg)), ('larg', np.array(larg, np.uint8), len(lg)),
            ('x', P[:, 0], len(P)), ('z', P[:, 1], len(P))])


# ---------------------------------------------------------------- lointain
def loin():
    import rasterio
    from rasterio.merge import merge
    from pyproj import Transformer
    R = 102400
    v84 = Transformer.from_crs(2154, 4326, always_xy=True)
    v38 = Transformer.from_crs(2154, 3857, always_xy=True)
    src = [rasterio.open(p) for p in sorted(glob.glob(os.path.join(SRC, 'loin', 'Copernicus*.tif')))]
    m, tr = merge(src)
    m = m[0]

    def haut(E, N):
        lo, la = v84.transform(E, N)
        return ndimage.map_coordinates(m, [(np.asarray(la) - tr.f) / tr.e - .5, (np.asarray(lo) - tr.c) / tr.a - .5], order=1, mode='constant', cval=0)
    s2 = sorted(glob.glob(os.path.join(SRC, 'loin', 's2_*.jpg')))
    xy = [tuple(int(v) for v in os.path.basename(p)[3:-4].split('_')) for p in s2]
    bx, by = min(p[0] for p in xy), min(p[1] for p in xy); ex, ey = max(p[0] for p in xy) + 80000, max(p[1] for p in xy) + 80000
    M = np.zeros(((ey - by) // 80, (ex - bx) // 80, 3), np.uint8)
    for p, (x, y) in zip(s2, xy):
        j = (ey - y - 80000) // 80; i = (x - bx) // 80
        M[j:j + 1000, i:i + 1000] = np.array(Image.open(p).convert('RGB'))

    def rgb(E, N, flou=0):
        px, py = v38.transform(E, N)
        A = ndimage.uniform_filter(M, (flou, flou, 1)) if flou > 1 else M
        c = [(ey - np.asarray(py)) / 80 - .5, (np.asarray(px) - bx) / 80 - .5]
        return np.stack([ndimage.map_coordinates(A[..., k].astype('f4'), c, order=1, mode='nearest') for k in range(3)], -1)
    # image lointaine : meme etalonnage de couleur que la zone proche (moyenne et ecart type sur la partie commune, a terre)
    n = 2048; pas = 2 * R / n
    E, N = np.meshgrid(CX - R + (np.arange(n) + .5) * pas, CY + R - (np.arange(n) + .5) * pas)
    h = haut(E, N)
    im = rgb(E, N, 2) / 255
    dedans = (np.abs(E - CX) < NC * T / 2 - 200) & (np.abs(N - CY) < NR * T / 2 - 200) & (h > 5)
    proche = np.zeros((NR * 1024, NC * 1024, 3), 'f4')
    for c, r in tuiles_de_terre():
        t = np.array(Image.open(os.path.join(DST, 'sol', '%d_%d.webp' % (c, r))).resize((1024, 1024)), 'f4') / 255
        proche[r * 1024:(r + 1) * 1024, c * 1024:(c + 1) * 1024] = t
    pr = ndimage.uniform_filter(proche, (13, 13, 1))
    ys, xs = np.where(dedans)
    q = pr[((Y1 - N[ys, xs]) / 8).astype(int), ((E[ys, xs] - X0) / 8).astype(int)]
    s = im[ys, xs]
    ga, of = q.std(0) / s.std(0), None
    ga = np.clip(ga, .6, 2.2); of = q.mean(0) - s.mean(0) * ga
    print('etalonnage lointain', ga, of)

    def corr(a):
        return np.clip(a * ga + of, 0, 1)
    im = corr(im)
    eau = ndimage.binary_opening(h <= 0.01, iterations=2)
    im = np.where(eau[..., None], FOND, im)
    Image.fromarray((im * 255 + .5).astype(np.uint8)).save(os.path.join(DST, 'loin.webp'), quality=70, method=6)
    k = 513; E2, N2 = np.meshgrid(CX - R + np.arange(k) * 400., CY + R - np.arange(k) * 400.)
    hb = ndimage.gaussian_filter(m, 1.2)
    lo, la = v84.transform(E2, N2)
    h2 = ndimage.map_coordinates(hb, [(la - tr.f) / tr.e - .5, (lo - tr.c) / tr.a - .5], order=1, mode='constant', cval=0)
    paquet('loin.bin', {'l': k, 'h': k, 'pas': 400, 'unite': 1}, [('y', np.clip(np.round(h2), 0, 65535).astype(np.uint16), k)])
    print('loin.webp', os.path.getsize(os.path.join(DST, 'loin.webp')) // 1024, 'Ko')
    # le coin italien de la zone detaillee (que les donnees de l'IGN ne couvrent pas)
    a = alti8()
    E3, N3 = np.meshgrid(X0 + (np.arange(NC * 1024) + .5) * 8, Y1 - (np.arange(NR * 1024) + .5) * 8)
    it = np.zeros(a.shape, 'f4'); co = np.zeros(a.shape + (3,), np.float16)
    s = slice((NC - 1) * 1024, None)
    it[:, s] = haut(E3[:, s], N3[:, s])
    # couleurs du meme satellite, mais au pas de 10 m
    det = sorted(glob.glob(os.path.join(SRC, 'loin', 'it_*.jpg')))
    xy = [tuple(int(v) for v in os.path.basename(p)[3:-4].split('_')) for p in det]
    dx, dy = min(p[0] for p in xy), min(p[1] for p in xy); hy = max(p[1] for p in xy) + 4000; hx = max(p[0] for p in xy) + 4000
    D = np.zeros(((hy - dy) // 10, (hx - dx) // 10, 3), 'f4')
    for p, (x, y) in zip(det, xy):
        j = (hy - y - 4000) // 10; i = (x - dx) // 10
        D[j:j + 400, i:i + 400] = np.array(Image.open(p).convert('RGB'))
    px, py = v38.transform(E3[:, s], N3[:, s])
    cc = [(hy - np.asarray(py)) / 10 - .5, (np.asarray(px) - dx) / 10 - .5]
    fin = np.stack([ndimage.map_coordinates(D[..., k], cc, order=1, mode='nearest') for k in range(3)], -1)
    print('coin italien : pas couvert', float(((cc[0] < -1) | (cc[0] > D.shape[0]) | (cc[1] < -1) | (cc[1] > D.shape[1]))[:, 500:].mean()))
    co[:, s] = corr(fin / 255)
    np.save(os.path.join(SRC, 'italie8.npy'), it); np.save(os.path.join(SRC, 'italie_rgb.npy'), co)


def index():
    def w(p):
        return {'x': round(p[0] - CX, 1), 'z': round(CY - p[1], 1)}
    l = tuiles_de_terre()
    fic = {}
    for d, _, fs in os.walk(DST):
        for f in fs:
            if f.endswith(('.webp', '.bin')):
                p = os.path.join(d, f)
                fic[os.path.relpath(p, DST).replace(os.sep, '/')] = os.path.getsize(p)
    pistes = []
    for p in PISTES:
        A, B = piste_xy(p); u = B - A
        pistes.append({'id': p['id'], 'aero': p['aero'], 'noms': p['noms'], 'a': dict(w(A), y=p['alt'][0]), 'b': dict(w(B), y=p['alt'][1]),
                       'largeur': p['largeur'], 'longueur': round(float(np.hypot(*u)), 1), 'cap': round(math.degrees(math.atan2(u[0], u[1])) % 360, 2),
                       'surface': p['surface']})
    d = {'version': 1, 'zone': {'x0': X0 - CX, 'z0': CY - Y1, 'l': NC * T, 'h': NR * T}, 'tuile': T, 'colonnes': NC, 'rangees': NR,
         'margeTuile': MARGE / 2048, 'solMer': [round(float(v), 3) for v in FOND],
         'tuiles': ['%d_%d' % t for t in l],
         'aero': {k: {'x0': v[0] - CX, 'z0': CY - (v[1] + v[2]), 'cote': v[2]} for k, v in AEROS.items()},
         'loin': {'x0': -102400, 'z0': -102400, 'cote': 204800},
         'pistes': pistes, 'fichiers': dict(sorted(fic.items()))}
    json.dump(d, open(os.path.join(DST, 'monde.json'), 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    print('total', sum(fic.values()) // 1024, 'Ko')


ORDRE = ['mer', 'relief', 'vegetation', 'sol', 'aero', 'batiments', 'routes', 'loin', 'index']
if __name__ == '__main__':
    os.makedirs(DST, exist_ok=True)
    for e in (sys.argv[2:] or ['tout']):
        for f in (ORDRE if e == 'tout' else [e]):
            globals()[f]()
