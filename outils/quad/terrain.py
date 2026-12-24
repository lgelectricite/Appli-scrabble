#!/usr/bin/env python3
"""
Crampons : fabrication des trois cartes de data/quad/cartes/ (docs/JEU-QUAD.md, par. 3).

    ATELIER=/chemin/de/travail python3 outils/quad/terrain.py <carte|toutes> <etape> [...]

Etapes, dans l'ordre : telecharger, pistes, largeurs, echos, rochers, eau, lieux, natures, vegetation, relief, affleure, photo, murs, natures_fines, ecrire, fin, ecrire_photo
(ou « tout »). « ecrire » refait la base (<carte>-relief.bin, <carte>-sol.bin) ; « fin », qui part d'elle, est toujours a relancer ensuite (<carte>-fin.bin). Changer les rochers oblige a
reprendre a « natures ».
Sources : IGN (LiDAR HD : terrain, hauteurs et nuage de points classe ; BD ORTHO et BD ORTHO IRC a 50 et a 20 cm ; BD TOPO), Licence Ouverte 2.0. Tout le telecharge et les resultats
intermediaires vivent dans ATELIER/terrain et ATELIER/finesse/ortho20 (hors du depot). Repere du jeu : x vers l'est, z vers le SUD, metres, origine Lambert 93
(1 038 672 ; 6 293 480).

Grilles de travail : le demi-metre (noeuds memes du laser pour le relief fin et les rochers ; pixels pour le reste ; 128 m de marge autour du carre), le metre (noeuds, 64 m de marge) et,
pour les voies et les dalles, les pixels de 20 cm.
"""
import io, json, math, os, struct, subprocess, sys, time, zlib
import numpy as np
import cv2
from scipy import ndimage
from scipy.spatial import cKDTree

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.normpath(os.path.join(ICI, '..', '..'))
ATELIER = os.environ.get('ATELIER') or os.path.normpath(os.path.join(RACINE, '..', 'atelier'))
TRAVAIL = os.path.join(ATELIER, 'terrain')
DST = os.path.join(RACINE, 'data', 'quad', 'cartes')
sys.path.insert(0, ICI)
from table import CARTES, table  # noqa: E402
sys.path.append(os.path.join(ATELIER, 'terrain', 'outils-py'))
try:                                         # facultatif : le meme format, dix pour cent plus petit (pip install --target ATELIER/terrain/outils-py zopfli)
    import zopfli.zlib as zopfli
except ImportError:
    zopfli = None

CX, CY = 1038672, 6293480
COTE = 2560
MARGE = 128                      # marge des donnees au demi-metre
N = COTE + 1
CALC, RHYO, PIERRIER, GRAVIER, GALETS, SABLE, TERRE, HERBE, LITIERE, BOUE, GOUDRON, PIERRE, BOIS, LABOUR = range(14)
cv2.setNumThreads(2)


def f_travail(*p):
    return os.path.join(TRAVAIL, *p)


def lire(c, k, mode=None):
    return np.load(f_travail('%s-%s.npy' % (c, k)), mmap_mode=mode)


def garder(c, k, a):
    f = f_travail('%s-%s.npy' % (c, k))
    with open(f + '.tmp', 'wb') as g:            # a cote, puis d'un coup : d'autres outils lisent ici (photo_hd.py)
        np.save(g, a)
    os.replace(f + '.tmp', f)
    return a


COUTURE = {'esterel': (1366.0, 1583.5)}      # a l'ouest et au sud de ce point, la photo vient d'un autre jour de prise de vue


def image(c, k):
    """photo (« ortho ») ou infrarouge (« irc »), les deux prises de vue mises au meme ton : on compare les bandes de 70 m de part et d'autre de la couture"""
    if c not in COUTURE:
        return lire(c, k, 'r')
    f = k + '-h'
    if not os.path.exists(f_travail('%s-%s.npy' % (c, f))):
        a = np.array(lire(c, k))
        X, Z = (int(round((v + MARGE) * 2)) for v in COUTURE[c])
        b = cv2.GaussianBlur(a, (0, 0), 2.0)
        ici = np.concatenate([b[Z + 4:Z + 144, :X].reshape(-1, 3), b[Z:, X - 144:X - 4].reshape(-1, 3)])
        la = np.concatenate([b[Z - 144:Z - 4, :X].reshape(-1, 3), b[Z:, X + 4:X + 144].reshape(-1, 3)])
        q = np.concatenate([np.linspace(.002, .02, 4), np.linspace(.05, .95, 19), np.linspace(.98, .998, 4)])
        T = np.zeros((256, 3), np.float32)
        for i in range(3):
            u, v = np.quantile(ici[:, i], q), np.quantile(la[:, i], q)
            T[:, i] = ndimage.gaussian_filter1d(np.interp(np.arange(256), np.concatenate([[0], u + np.arange(len(u)) * 1e-3, [255]]), np.concatenate([[max(0, v[0] - u[0])], v, [255]])), 4, mode='nearest')
        w = np.zeros(a.shape[:2], np.float32)
        w[Z:, :X] = 1
        w = cv2.GaussianBlur(w, (0, 0), 4)[..., None]
        z = np.s_[Z - 24:, :X + 24]
        n = np.stack([T[:, i][a[z][..., i]] for i in range(3)], -1)
        a[z] = np.clip(a[z] * (1 - w[z]) + n * w[z] + .5, 0, 255).astype(np.uint8)
        garder(c, f, a)
    return lire(c, f, 'r')


def lisse(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ================================================================== telechargement
WMS = 'https://data.geopf.fr/wms-r/wms'
WFS = 'https://data.geopf.fr/wfs/ows'
LIDAR = 'IGNF_LIDAR-HD_%s_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93'
COUCHES = {'MNT': LIDAR % 'MNT', 'MNT50': LIDAR % 'MNT', 'MNH': LIDAR % 'MNH', 'ortho': 'ORTHOIMAGERY.ORTHOPHOTOS', 'irc': 'ORTHOIMAGERY.ORTHOPHOTOS.IRC'}
LASER = ('MNT', 'MNT50', 'MNH')
# Les mesures du laser tombent sur les multiples de 50 cm. Demande au centre de nos pixels, le serveur rend pour le sol (MNT) la moyenne des quatre mesures voisines : c'est ce qu'il faut
# aux etapes qui cherchent une assise, mais une marche y perd la moitie de sa raideur. MNT50 est la meme couche demandee au droit des mesures, telle quelle ; l'element (j, i) y est le noeud
# (i / 2 - MARGE ; j / 2 - MARGE). Le modele des hauteurs (MNH), lui, est toujours rendu au plus proche : il a deja les noeuds de MNT50.
TOPO = ('troncon_de_route', 'batiment', 'surface_hydrographique', 'troncon_hydrographique', 'plan_d_eau', 'zone_de_vegetation', 'construction_lineaire',
        'lieu_dit_non_habite', 'zone_d_habitation', 'detail_orographique')


def demande(s, url, params, essais=6):
    err = None
    for i in range(essais):
        try:
            r = s.get(url, params=params, timeout=120)
            if r.status_code == 200 and not r.headers.get('content-type', '').startswith(('text/xml', 'application/xml')):
                return r
            err = (r.status_code, r.text[:200])
        except Exception as e:                               # noqa: BLE001 — reseau : on recommence
            err = repr(e)
        time.sleep(1.5 * (i + 1))
    raise RuntimeError('%s %s' % (url, err))


def telecharger(c):
    import concurrent.futures as cf
    import requests
    from PIL import Image
    s = requests.Session()
    s.headers['User-Agent'] = 'map-fetch/1.0'
    x0, z0 = CARTES[c]['x0'], CARTES[c]['z0']
    tu, cote = 352, COTE + 2 * MARGE
    nt = cote // tu
    os.makedirs(TRAVAIL, exist_ok=True)

    def une(q):
        k, i, j = q
        x, z = x0 - MARGE + i * tu, z0 - MARGE + j * tu
        d = .25 if k == 'MNT50' else 0
        p = dict(SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap', LAYERS=COUCHES[k], STYLES='', CRS='EPSG:2154', WIDTH=tu * 2, HEIGHT=tu * 2,
                 BBOX='%.2f,%.2f,%.2f,%.2f' % (x + CX - d, CY - z - tu + d, x + tu + CX - d, CY - z + d), FORMAT='image/x-bil;bits=32' if k in LASER else 'image/jpeg')
        r = demande(s, WMS, p)
        if k in LASER:
            return q, np.frombuffer(r.content, '<f4').reshape(tu * 2, tu * 2)
        return q, np.asarray(Image.open(io.BytesIO(r.content)).convert('RGB'))
    for k in COUCHES:
        if os.path.exists(f_travail('%s-%s.npy' % (c, k))):
            continue
        n = cote * 2
        a = np.zeros((n, n), np.float32) if k in LASER else np.zeros((n, n, 3), np.uint8)
        with cf.ThreadPoolExecutor(6) as ex:
            for q, b in ex.map(une, [(k, i, j) for j in range(nt) for i in range(nt)]):
                a[q[2] * tu * 2:(q[2] + 1) * tu * 2, q[1] * tu * 2:(q[1] + 1) * tu * 2] = b
        garder(c, k, a)
        print(c, k, a.shape, flush=True)

    def vingt(q):                                                                # la photo a 20 cm, par carres de 512 m
        k, i, j = q
        f = os.path.join(ORTHO20, '%s-%s-%d-%d.%s' % (c, k, i, j, {'rvb': 'png', 'irc': 'jpg'}[k]))
        if os.path.exists(f):
            return 0
        x, z = x0 + CX + 512 * i, CY - z0 - 512 * j
        r = demande(s, WMS, dict(SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap', LAYERS=COUCHES[{'rvb': 'ortho', 'irc': 'irc'}[k]], STYLES='', CRS='EPSG:2154', WIDTH=2560, HEIGHT=2560,
                                 BBOX='%d,%d,%d,%d' % (x, z - 512, x + 512, z), FORMAT={'rvb': 'image/png', 'irc': 'image/jpeg'}[k]))
        assert Image.open(io.BytesIO(r.content)).size == (2560, 2560)
        with open(f + '.tmp', 'wb') as g:
            g.write(r.content)
        os.replace(f + '.tmp', f)
        return 1
    os.makedirs(ORTHO20, exist_ok=True)
    with cf.ThreadPoolExecutor(3) as ex:
        n = sum(ex.map(vingt, [(k, i, j) for k in ('rvb', 'irc') for j in range(COTE // 512) for i in range(COTE // 512)]))
    if n:
        print(c, 'photo a 20 cm :', n, 'carres', flush=True)
    f = f_travail('%s-topo.json' % c)
    if not os.path.exists(f):
        b = (x0 + CX - 64, CY - z0 - COTE - 64, x0 + COTE + CX + 64, CY - z0 + 64)
        d = {}
        for t in TOPO:
            d[t], i = [], 0
            while True:
                r = demande(s, WFS, dict(SERVICE='WFS', VERSION='2.0.0', REQUEST='GetFeature', TYPENAMES='BDTOPO_V3:' + t, OUTPUTFORMAT='application/json', SRSNAME='EPSG:2154',
                                         CQL_FILTER="BBOX(geometrie,%d,%d,%d,%d,'EPSG:2154')" % b, COUNT=1000, STARTINDEX=i)).json()['features']
                d[t] += r
                i += len(r)
                if len(r) < 1000:
                    break
        with open(f, 'w', encoding='utf8') as g:
            json.dump(d, g)
        print(c, 'topo', {k: len(v) for k, v in d.items()}, flush=True)


# ================================================================== geometrie commune
_topo = {}


def topo(c):
    if c not in _topo:
        with open(f_travail('%s-topo.json' % c), encoding='utf8') as f:
            _topo[c] = json.load(f)
    return _topo[c]


def local(c, g):
    """Lambert 93 -> metres depuis le coin nord-ouest du carre"""
    g = np.asarray([q[:2] for q in g], float)
    return np.stack([g[:, 0] - CX - CARTES[c]['x0'], CY - g[:, 1] - CARTES[c]['z0']], 1)


def lignes(g):
    if g['type'] == 'LineString':
        return [g['coordinates']]
    if g['type'] == 'MultiLineString':
        return list(g['coordinates'])
    return []


def polygones(g):
    if g['type'] == 'Polygon':
        return [g['coordinates']]
    if g['type'] == 'MultiPolygon':
        return list(g['coordinates'])
    return []


def noeuds(a, marge=0):
    """tableau au demi-metre -> noeuds au metre (moyenne des quatre pixels qui entourent le noeud), avec « marge » noeuds de plus de chaque cote"""
    o, n = 2 * (MARGE - marge), N + 2 * marge
    b = np.asarray(a[o - 1:o + 2 * n - 1, o - 1:o + 2 * n - 1], np.float32)
    if b.ndim == 3:
        return cv2.resize(b, (n, n), interpolation=cv2.INTER_AREA)
    return (b[0::2, 0::2] + b[1::2, 0::2] + b[0::2, 1::2] + b[1::2, 1::2]) * .25


def monter(h):
    """noeuds du metre -> noeuds tous les 50 cm : interpolation a quatre points (-1, 9, 9, -1) / 16, axe par axe, bords recopies (docs/JEU-QUAD.md, par. 3.4)"""
    def un(a):
        g = np.pad(a, ((0, 0), (1, 1)), mode='edge')
        r = np.empty((a.shape[0], 2 * a.shape[1] - 1), np.float32)
        r[:, ::2] = a
        r[:, 1::2] = ((g[:, 1:-2] + g[:, 2:-1]) * 9 - (g[:, :-3] + g[:, 3:])) / 16
        return r
    return un(un(np.asarray(h, np.float32)).T).T


def dessiner(forme, traits, pas, origine=0.0, valeur=1, epais=None, plein=False, fond=None):
    """polylignes (ou polygones) en metres -> masque ; pixel k centre en origine + k * pas"""
    m = np.zeros(forme, np.uint8) if fond is None else fond
    for t in traits:
        p = np.round((np.asarray(t) - origine) / pas * 16).astype(np.int32)
        if plein:
            cv2.fillPoly(m, [p], valeur, cv2.LINE_8, 4)
        else:
            cv2.polylines(m, [p], False, valeur, max(1, int(round((epais or pas) / pas))), cv2.LINE_8, 4)
    return m


def reechantillonner(p, pas):
    p = np.asarray(p, float)
    d = np.hypot(*np.diff(p, axis=0).T)
    garde = np.concatenate([[True], d > 1e-6])
    p = p[garde]
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    if len(p) < 2 or s[-1] < 1e-3:
        return p[:1]
    n = max(2, int(round(s[-1] / pas)) + 1)
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])], 1)


# ================================================================== paquets GGP1 (lus par GG.sim.outils.lirePaquet)
def paquet(chemin, meta, sections):
    corps, tete = b'', []
    for n, a, pas in sections:
        a = np.asarray(a)
        typ = {'uint8': 'u8', 'uint16': 'u16', 'int16': 'i16'}[a.dtype.name]
        if a.size == 0:
            a, pas = np.zeros(1, a.dtype), 1
        pas = int(pas or a.size)
        reste = a.size % pas
        plat = np.concatenate([a.ravel(), np.zeros(pas - reste, a.dtype)]) if reste else a.ravel()
        m = plat.reshape(-1, pas).astype(np.int64)
        d = m.copy()
        d[:, 1:] -= m[:, :-1]
        d[1:, 0] -= m[:-1, 0]
        d = d.ravel()[:a.size]
        if typ == 'u8':
            brut = (d & 255).astype(np.uint8).tobytes()
        else:
            d &= 65535
            brut = (d & 255).astype(np.uint8).tobytes() + (d >> 8).astype(np.uint8).tobytes()
        z = zopfli.compress(brut, numiterations=10) if zopfli else zlib.compress(brut, 9)
        tete.append({'nom': n, 'type': typ, 'n': int(a.size), 'pas': pas, 'debut': len(corps), 'taille': len(z)})
        corps += z
    h = json.dumps({'meta': meta, 'sections': tete}, ensure_ascii=False, separators=(',', ':')).encode('utf8')
    with open(chemin, 'wb') as f:
        f.write(b'GGP1' + struct.pack('<I', len(h)) + h + corps)
    return {t['nom']: t['taille'] for t in tete}


def lire_paquet(chemin):
    with open(chemin, 'rb') as f:
        b = f.read()
    assert b[:4] == b'GGP1'
    n = struct.unpack('<I', b[4:8])[0]
    t = json.loads(b[8:8 + n].decode('utf8'))
    r = {'meta': t['meta']}
    for s in t['sections']:
        d = zlib.decompress(b[8 + n + s['debut']:8 + n + s['debut'] + s['taille']])
        k = s['n']
        v = np.frombuffer(d[:k], np.uint8).astype(np.int64)
        if s['type'] != 'u8':
            v = v + (np.frombuffer(d[k:], np.uint8).astype(np.int64) << 8)
        pas = s['pas']
        reste = k % pas
        m = (np.concatenate([v, np.zeros(pas - reste, np.int64)]) if reste else v).reshape(-1, pas).copy()
        m[:, 0] = np.cumsum(m[:, 0])
        r[s['nom']] = np.cumsum(m, 1).ravel()[:k].astype({'u8': np.uint8, 'u16': np.uint16, 'i16': np.int16}[s['type']])
    return r


# ================================================================== batiments
"""
Deux sources pour les memes maisons : data/cote-azur/batiments.bin, que le decor commun dessine (a partir de 45 m2, une boite par batiment), et la BD TOPO, dont les
contours sont exacts. Ce que l'on voit doit arreter : les boites du decor sont reprises telles quelles, sauf celles qui couvrent une route (un batiment en L ou une
cour, dont la boite englobe le passage) ; celles-la sont decoupees en rectangles. Les batiments que le decor laisse de cote (12 m2 et plus, abris compris) recoivent
la leur, a la hauteur que donne le laser.
"""


def cote_et_cap(r):
    """rectangle (shapely) -> x, z, cap du grand cote (degres, 0 nord, 90 est), l, L"""
    q = np.array(r.exterior.coords)[:4]
    a, b = q[1] - q[0], q[2] - q[1]
    if np.hypot(*a) < np.hypot(*b):
        a, b = b, a
    return (*q.mean(0), math.degrees(math.atan2(a[0], -a[1])) % 180, float(np.hypot(*b)), float(np.hypot(*a)))


def rectangles(P, reste=3):
    """un polygone -> des rectangles ; un batiment en L, en T ou en U est coupe dans le prolongement d'un de ses cotes, la ou cela laisse le moins de vide"""
    from shapely.geometry import LineString
    from shapely.ops import split
    r = P.minimum_rotated_rectangle
    if r.geom_type != 'Polygon':
        return []
    if not reste or P.area < 40 or P.area / r.area > .86:
        return [cote_et_cap(r)]
    mieux, c = (r.area * .94, None), np.array(P.exterior.coords)
    for a, b in zip(c[:-1], c[1:]):
        d = b - a
        if np.hypot(*d) < 1.5:
            continue
        d = d / np.hypot(*d) * 300
        m = [g for g in split(P, LineString([a - d, b + d])).geoms if g.area > 3]
        s = sum(g.minimum_rotated_rectangle.area for g in m)
        if len(m) > 1 and s < mieux[0]:
            mieux = (s, m)
    return [cote_et_cap(r)] if mieux[1] is None else [q for g in mieux[1] for q in rectangles(g, reste - 1)]


def coins(b, plus=0.0):
    """les quatre coins d'une boite (x, z, cap, l, L), agrandie de « plus » metres de chaque cote"""
    a = math.radians(b[2])
    f, r = np.array([math.sin(a), -math.cos(a)]) * (b[4] / 2 + plus), np.array([math.cos(a), math.sin(a)]) * (b[3] / 2 + plus)
    return np.array([[b[0], b[1]] + s * r + t * f for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))])


def boites(c):
    """
    Toutes les boites du carre : x, z, cap, l, L, hauteur au-dessus du sol, couleur du toit (RVB565, au ton du decor), genre (0 : dessinee par le decor commun, 1 : remplace une boite
    du decor, 2 : batiment que le decor ne dessine pas), numero dans batiments.bin (-1 : aucun). Et les numeros des boites du decor a cacher.
    """
    from shapely.geometry import Polygon, LineString
    from shapely.strtree import STRtree
    f = f_travail('%s-boites.json' % c)
    if os.path.exists(f):
        with open(f, encoding='utf8') as g:
            d = json.load(g)
        return np.array(d['boites'], float).reshape(-1, 9), d['caches']
    x0, z0 = CARTES[c]['x0'], CARTES[c]['z0']
    B = lire_paquet(os.path.join(RACINE, 'data', 'cote-azur', 'batiments.bin'))
    S, nx = B['meta']['carre'], B['meta']['nx']
    carre = np.repeat(np.arange(len(B['nb'])), B['nb'])
    X, Z = -28672 + (carre % nx) * S + B['x'] / 8 - x0, -20480 + (carre // nx) * S + B['z'] / 8 - z0
    commun = [(float(X[k]), float(Z[k]), (90 - float(B['a'][k]) * 180 / 256) % 180, float(B['l'][k]), float(B['L'][k]), B['h'][k] / 2, int(B['c'][k]), 0, int(k))
              for k in np.where((X > -20) & (X < COTE + 20) & (Z > -20) & (Z < COTE + 20))[0]]
    vrais = []
    for t in topo(c)['batiment']:
        for p in polygones(t['geometry']):
            P = Polygon(local(c, p[0]), [local(c, q) for q in p[1:] if len(q) > 3])
            P = P if P.is_valid else P.buffer(0)
            for P in getattr(P, 'geoms', [P]):
                if P.area >= 12:
                    vrais.append((P, t['properties'].get('hauteur') or 0))
    routes = [LineString(local(c, l)) for t in topo(c)['troncon_de_route'] if t['properties']['nature'] != 'Escalier' and not t['properties'].get('fictif') for l in lignes(t['geometry'])]
    arbre, rues = STRtree([P for P, _ in vrais]), STRtree(routes)
    mnh, photo_ = np.asarray(lire(c, 'MNH', 'r')), np.asarray(image(c, 'ortho'))

    def mesurer(P):
        """hauteur (90e centile du laser) et couleur du toit"""
        i0, j0, i1, j1 = ((np.array(P.bounds) + MARGE) * 2).astype(int) + [0, 0, 1, 1]
        m = np.zeros((j1 - j0, i1 - i0), np.uint8)
        cv2.fillPoly(m, [np.round(((np.array(P.exterior.coords) + MARGE) * 2 - [i0, j0]) * 16).astype(np.int32)], 1, cv2.LINE_8, 4)
        m = m[:mnh.shape[0] - j0, :mnh.shape[1] - i0] > 0
        v = mnh[j0:j1, i0:i1][m]
        k = np.clip(etalonner(np.median(photo_[j0:j1, i0:i1][m], 0)[None, None])[0, 0], 0, 1) * [31, 63, 31]
        return float(np.quantile(v, .9)), (int(round(k[0])) << 11) | (int(round(k[1])) << 5) | int(round(k[2]))
    out, caches, pris = [], [], np.zeros(len(vrais), bool)
    for b in commun:
        R = Polygon(coins(b))
        ici = [int(k) for k in arbre.query(R) if vrais[k][0].intersection(R).area > .15 * vrais[k][0].area]
        libre = R.buffer(-.8)
        for k in ici:
            libre = libre.difference(vrais[k][0].buffer(1.0))
        gene = max((routes[int(k)].intersection(libre).length for k in rues.query(libre)), default=0) if not libre.is_empty else 0
        if gene > 2.5 and ici:                   # la boite couvre un passage que le vrai batiment laisse libre
            caches.append(b[8])
        else:
            out.append(b)
            pris[ici] = True
    remplaces = {int(k) for b in commun if b[8] in caches for k in arbre.query(Polygon(coins(b))) if vrais[k][0].intersection(Polygon(coins(b))).area > .15 * vrais[k][0].area}
    for k, (P, ht) in enumerate(vrais):
        if pris[k] or not (0 < P.centroid.x < COTE and 0 < P.centroid.y < COTE):
            continue
        h, coul = mesurer(P)
        if h < 1.2 and not (ht and h > .6):      # plus rien ne tient debout ici
            continue
        for r in rectangles(P):
            if r[3] >= 1.2 and r[3] * r[4] >= 6:
                out.append((*r, min(max(h, 1.8), max(ht * 1.3, 4) if ht else 12), coul, 1 if k in remplaces else 2, -1))
    out = [q for q in out if 0 < q[0] < COTE and 0 < q[1] < COTE]
    out.sort(key=lambda q: q[7] > 0)
    with open(f, 'w', encoding='utf8') as g:
        json.dump({'boites': [[round(float(v), 3) for v in q] for q in out], 'caches': caches}, g)
    print(c, 'boites', len(out), 'dont', sum(q[7] == 0 for q in out), 'du decor commun,', len(caches), 'remplacees :', [(round(b[0]), round(b[1]), b[3], b[4]) for b in commun if b[8] in caches], flush=True)
    return np.array(out, float).reshape(-1, 9), caches


def pres_des_murs(c, centre=.25):
    """distance (m) au batiment le plus proche, au demi-metre (pixels ; « centre » nul : noeuds), negative a l'interieur : boites et vrais contours reunis"""
    n = 2 * (COTE + 2 * MARGE)
    m = np.ones((n, n), np.uint8)
    for b in boites(c)[0]:
        dessiner(None, [coins(b)], .5, -MARGE + centre, 0, plein=True, fond=m)
    for t in topo(c)['batiment']:
        for p in polygones(t['geometry']):
            dessiner(None, [local(c, p[0])], .5, -MARGE + centre, 0, plein=True, fond=m)
    return (cv2.distanceTransform(m, cv2.DIST_L2, cv2.DIST_MASK_PRECISE) - cv2.distanceTransform(1 - m, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)) * .5


# un merlon de gravier barrait, le jour du laser, la piste large que montre la photo, plus recente : arase (axe et demi-largeur, en metres)
ARASER = {'esteron': [([(1941, 1353.5), (1930, 1362.8), (1911, 1381), (1894, 1392.3), (1870, 1404.5)], 8.0)]}


def tendre(a, m):
    """a, ou la zone m est remplacee par la surface la plus tendue (laplacien nul) entre ses bords"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import spsolve
    J, I = np.where(m)
    if not len(J):
        return a
    no = np.full(a.shape, -1, np.int64)
    no[J, I] = np.arange(len(J))
    b, poids, L = np.zeros(len(J)), np.zeros(len(J)), []
    for dj, di in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        j, i = J + dj, I + di
        ok = (j >= 0) & (i >= 0) & (j < a.shape[0]) & (i < a.shape[1])
        k = np.where(ok)[0]
        v = no[j[k], i[k]]
        poids[k] += 1
        b[k[v < 0]] += a[j[k[v < 0]], i[k[v < 0]]]
        L.append((k[v >= 0], v[v >= 0]))
    r, q = (np.concatenate([l[e] for l in L]) for e in (0, 1))
    k = np.arange(len(J))
    out = a.copy()
    out[J, I] = spsolve(coo_matrix((np.concatenate([poids, -np.ones(len(r))]), (np.concatenate([k, r]), np.concatenate([k, q]))), (len(J), len(J))).tocsr(), b)
    return out


def mnt(c, natif=False):
    """le sol releve par le laser, au demi-metre (pixels ; « natif » : les mesures elles-memes, a leurs noeuds), une fois arases les tas qui barraient une piste que la photo montre libre"""
    a = np.asarray(lire(c, 'MNT50' if natif else 'MNT', 'r'))
    for axe, l in ARASER.get(c, []):
        a = np.array(a, np.float32)
        q = (reechantillonner(np.array(axe, float), .5) + MARGE) * 2 - (0 if natif else .5)
        u, v = (np.floor(q.min(0) - 2 * l) - 3).astype(int), (np.ceil(q.max(0) + 2 * l) + 4).astype(int)
        Z, X = np.mgrid[u[1]:v[1], u[0]:v[0]]
        d, _ = cKDTree(q).query(np.stack([X.ravel(), Z.ravel()], 1))
        k = (slice(u[1], v[1]), slice(u[0], v[0]))
        a[k] = tendre(a[k], d.reshape(X.shape) < 2 * l)
    return a


# ================================================================== pistes
"""
La BD TOPO donne le reseau (qui rejoint quoi) a deux ou trois metres pres ; l'assise vraie se lit dans le laser (une plate-forme presque plane en travers) et
sur la photo (une bande claire). On cherche donc, dans un couloir autour du trace, le chemin de moindre cout (programmation dynamique), deux fois : large, puis fin.
"""
SENTIER = (1.5, .22)              # un sentier garde : largeur mediane (m) et nettete de l'assise au moins
LARGEUR = {'Chemin': (2.4, 1.7, 5.0), 'Route empierrée': (3.4, 2.2, 8.0), 'Sentier': (1.4, .9, 3.0)}      # d'usage, au moins, au plus


# pistes bien visibles sur la photo ou dans le laser (ornieres) mais absentes de la BD TOPO, relevees a la main : genre, nature, largeur (0 : a mesurer), nom, points
AJOUTS = {'barnabe': [
    # le terrain de jeu de Pra de Paoulo : des ornieres relevees en virage autour d'une mare de boue
    ('Chemin', TERRE, 2.8, 'Boucle de Pra de Paoulo', [(2149.4, 365.6), (2143.6, 363.3), (2137.6, 365.7), (2134.5, 371.3), (2135.5, 376.5), (2140.6, 380.6), (2148.8, 382.8), (2156.3, 386.9), (2162.5, 391.4),
     (2168.1, 397.1), (2173.1, 404), (2177.3, 409.6), (2180.9, 416.1), (2183.4, 423.4), (2184.6, 429.4), (2188.6, 434.6), (2195.4, 435.6), (2204.1, 434.2), (2212.8, 432.1), (2221.5, 429.2), (2230.2, 426.3), (2240, 424.5)]),
    ('Chemin', TERRE, 2.8, 'Boucle de Pra de Paoulo', [(2149.4, 365.6), (2157.5, 366.6), (2166.3, 368.5), (2178.8, 369.8), (2196.3, 371), (2205, 373.1), (2213.8, 379.4), (2221.3, 385.6), (2226.3, 391.3), (2227.8, 398.1),
     (2226.9, 405), (2223.8, 410), (2216, 418)]),
    ('Chemin', TERRE, 0, 'Chemin de Pra de Paoulo', [(2240, 424.5), (2249.6, 420.4), (2260.8, 416.9), (2272, 414.8), (2286.4, 415.3), (2304, 411.6), (2318, 409.5), (2334, 407), (2350, 403.5), (2366.4, 398.8), (2382, 391)]),
    # l'Adrech : deux pistes cote a cote, une planche au-dessus de l'autre ; la base ne connait que celle du haut
    ('Chemin', TERRE, 0, 'Chemin de l’Adrech', [(177.5, 588), (174, 595), (171, 600.5), (166, 609), (162.5, 618), (160.8, 627), (160, 636), (158.6, 645), (157.6, 655), (156.2, 664), (152, 673.8), (146.5, 681.5),
     (141.2, 688.4), (134.3, 695.6), (127, 703), (121.5, 710.5), (117.5, 716), (109.5, 725.8), (102.5, 733.5), (97, 740.5), (93.5, 747), (92, 753)])],
    'esteron': [
    ('Route empierrée', GRAVIER, 0, 'Boucle des Iscles', [(2070, 1460), (2062.5, 1450.6), (2036.3, 1411.3), (2010, 1373.8), (1990, 1347.5), (1976, 1343.8), (1964.3, 1349.6), (1952, 1356.8), (1939.8, 1364.9),
     (1930.6, 1372), (1921.5, 1377.7), (1910.7, 1384.3), (1901.6, 1391.5), (1894.5, 1398.8), (1893, 1406.5), (1895.2, 1414.1), (1900.8, 1430.9), (1907, 1449.3), (1912.5, 1486.3), (1918.1, 1520), (1927.5, 1553.8), (1942.5, 1572.5), (1968.8, 1583), (2002.5, 1585.6), (2025, 1587.5)]),
    ('Route empierrée', GRAVIER, 0, 'Boucle des Iscles', [(2025, 1587.5), (2032.5, 1568.8), (2047.5, 1546.3), (2062.5, 1520), (2073.8, 1490), (2075.6, 1467.5), (2070, 1460)]),
    ('Route empierrée', GRAVIER, 0, 'Boucle des Iscles', [(2025, 1587.5), (2047.5, 1598), (2073.8, 1599.5), (2099.3, 1598)]),
    ('Chemin', TERRE, 0, 'Piste des Iscles', [(2076, 1442), (2077, 1454), (2074, 1467)]),
    ('Chemin', GRAVIER, 2.8, 'Piste du Lac', [(2174, 1660), (2183, 1668), (2190, 1672.5), (2197, 1674.5), (2203, 1676)]),         # l'entree du pre, depuis le bord de la route
    ('Chemin', GRAVIER, 3.2, 'Piste des Gravières', [(2203, 1606), (2224, 1598), (2241, 1612), (2252, 1632), (2266, 1648), (2284, 1671), (2300, 1700), (2320, 1735), (2344, 1772), (2372, 1794), (2404, 1799),
     (2436, 1804), (2458, 1816), (2452, 1846), (2447, 1880), (2452, 1908), (2461, 1926), (2472, 1917), (2483, 1902), (2484, 1872), (2478, 1842), (2458, 1816)])]}


# la ou la BD TOPO passe a quinze ou vingt metres de la vraie piste (hors du couloir de recalage) : le bon passage, releve sur la photo et le laser
CORRIGER = {'barnabe': [[(1086, 2062), (1100, 2066.5), (1114, 2071), (1127, 2076.5), (1139, 2080), (1150, 2077.5), (1158, 2071.5), (1168, 2067), (1180, 2064), (1192, 2060), (1202, 2051), (1209, 2042), (1212, 2031),
                         (1217, 2020), (1226, 2011)],
    # Route de Saint-Barnabé sous ses arbres : le milieu de ce que l'on voit de goudron entre les couronnes
    [(1837, 1380), (1848.3, 1381), (1860.4, 1385.4), (1866.5, 1391.5), (1871.4, 1397.3), (1877, 1404), (1888, 1415), (1896, 1423.6), (1902, 1430.6), (1908.6, 1439), (1913.6, 1445), (1925.4, 1461), (1936, 1474)],
    [(2036, 1602.5), (2050.4, 1618.2), (2063.4, 1633.2), (2068, 1640.4), (2079.7, 1652.1), (2085.6, 1659.3), (2090.8, 1665.8), (2102.7, 1680.8), (2111.7, 1692.5), (2122, 1701.7), (2129, 1709.8)]],
            'esteron': [
    # Chemin du Pharaon, sous les arbres : la chaussee passe entre le talus du pre et le mur de la planche, pas sur la planche
    [(580.3, 1822), (579.5, 1828), (577.9, 1834), (575.3, 1839.5), (571.8, 1845), (569.8, 1850), (567.3, 1855), (566.8, 1860), (567.4, 1865), (568.5, 1870), (569.9, 1876), (571, 1883)],
    # Route de la Clave : le virage au passage du vallon
    [(1278, 225.6), (1284, 226.2), (1290, 226.4), (1295, 226.2), (1299, 226.9), (1302.3, 229), (1305, 232.5), (1307, 237), (1308.1, 241), (1308.7, 245), (1309.8, 249), (1311.5, 253.5)],
    # Route du Petit Plan : au bord de la planche, dans la trace claire
    [(404.5, 297), (406.3, 304), (408.2, 310), (411, 318), (414, 326), (417, 334), (419.5, 342), (421.5, 350), (422.5, 356), (424.5, 362.5), (429, 371)]]}


# traces de la BD TOPO dont ni la photo ni le laser ne montrent rien (un point de chacun) : ils coupaient murets, ravins et talus
RETIRER = {'esterel': [(2176, 672)], 'esteron': [(750, 622), (1400, 1283), (1986, 1692), (1198, 70), (1355, 214), (2315, 2265), (1942, 2048)]}


def corriger(T, q):
    """remplace, dans le troncon qui passe le plus pres des deux bouts, tout ce qui va de l'un a l'autre ; le recalage restera colle a ce releve"""
    q = np.array(q, float)
    d = [max(np.hypot(*(reechantillonner(t['pts'], 2.0) - b).T).min() for b in (q[0], q[-1])) for t in T]
    t = T[int(np.argmin(d))]
    p = reechantillonner(t['pts'], 2.0)
    i, j = (int(np.hypot(*(p - b).T).argmin()) for b in (q[0], q[-1]))
    if i > j:
        q, i, j = q[::-1], j, i
    assert min(d) < 15 and j > i, (q[0], min(d))
    t['pts'] = np.concatenate([p[:max(i, 1)], q, p[min(j, len(p) - 1):]])
    t.setdefault('guide', []).append(q)


def pres_du_guide(P, guides):
    """distance de chaque point aux releves faits a la main ; infinie au-dela de leurs bouts ou a plus de huit metres"""
    d = np.full(len(P), np.inf)
    for g in guides or ():
        r = reechantillonner(g, .5)
        a, k = cKDTree(r).query(P)
        d = np.minimum(d, np.where((k > 0) & (k < len(r) - 1) & (a < 8), a, np.inf))
    return d


def greffer(T, noeud, q, R=14.0):
    """le bout d'un trace ajoute rejoint le troncon le plus proche, que l'on coupe a cet endroit ; rend le point commun"""
    mieux = (R, None, None, None)
    for i, t in enumerate(T):
        a, b = t['pts'][:-1], t['pts'][1:]
        e = b - a
        u = np.clip(((q - a) * e).sum(1) / np.maximum((e * e).sum(1), 1e-9), 0, 1)
        P = a + e * u[:, None]
        d = np.hypot(*(P - q).T)
        k = int(d.argmin())
        if d[k] < mieux[0] and t['sol'] == '0':
            mieux = (d[k], i, k, P[k])
    _, i, k, P = mieux
    if i is None:
        return q
    t = T[i]
    for bout in (0, -1):
        if np.hypot(*(t['pts'][bout] - P)) < 3:
            return t['pts'][bout]
    P = np.round(P, 1)
    u, v = np.concatenate([t['pts'][:k + 1], [P]]), np.concatenate([[P], t['pts'][k + 1:]])
    T[i] = dict(t, pts=u, b=noeud(P))
    T.append(dict(t, pts=v, a=noeud(P)))
    return P


def troncons(c):
    """les troncons de la BD TOPO, plus les traces ajoutes a la main (AJOUTS) ; a et b : numeros des noeuds de bout"""
    T, no = [], {}

    def noeud(q):
        return no.setdefault((round(q[0], 1), round(q[1], 1)), len(no))

    def ajoute(q, **k):
        q = q[np.concatenate([[True], np.hypot(*np.diff(q, axis=0).T) > .05])]
        if len(q) < 2:
            return
        if ((q < -60) | (q > COTE + 60)).any():                                 # au-dela de soixante metres hors du carre : coupe
            q = reechantillonner(q, 2.0)
            e, n = ndimage.label(((q > -60) & (q < COTE + 60)).all(1))
            for z in ndimage.find_objects(e):
                if z[0].stop - z[0].start > 1:
                    T.append(dict(k, pts=q[z[0]], a=noeud(q[z[0].start]), b=noeud(q[z[0].stop - 1])))
            return
        T.append(dict(k, pts=q, a=noeud(q[0]), b=noeud(q[-1])))
    for f in topo(c)['troncon_de_route']:
        p = f['properties']
        if p.get('fictif') or p['nature'] in ('Bac ou liaison maritime', 'Escalier'):
            continue
        for l in lignes(f['geometry']):
            q = local(c, l)
            sol = str(p.get('position_par_rapport_au_sol'))
            if sol != '0' and abscisses(q)[-1] < 16 and not any(np.hypot(*(q - r).T).min() < 40 for b in PONTS.get(c, []) for r in ((b[1], b[2]), (b[4], b[5]))):
                sol = '0'                        # un ponceau : la piste passe, le relief le comble (etape « relief »)
            if any(np.hypot(*(reechantillonner(q, 1.0) - r).T).min() < 4 for r in RETIRER.get(c, [])):
                continue
            ajoute(q, genre=p['nature'], nom=(p.get('nom_voie_ban_gauche') or p.get('nom_collaboratif_gauche') or '').strip(), itin=p.get('cpx_toponyme_itineraire_autre') or '',
                   sol=sol, num=p.get('cpx_numero') or '', larg=p.get('largeur_de_chaussee') or 0)
    for genre, nature, larg, nom, q in AJOUTS.get(c, []):
        q = np.array(q, float)
        for bout in (0, -1):
            q[bout] = greffer(T, noeud, q[bout])
        ajoute(q, genre=genre, nom=nom, itin='', sol='0', num='', larg=0, main=(nature, larg))
    for q in CORRIGER.get(c, []):
        corriger(T, q)
    return T, no


NOMS = {
    # comme la BD TOPO les ecrit -> comme on les lit
    "Route de Saint Barnabé": 'Route de Saint-Barnabé', "Chemin d'Eynesi": 'Chemin d’Eynesi', 'DOM DE MAURE VIEIL': 'Route de Maure Vieil', 'DFCI DE LA CADIERE': 'Piste de la Cadière',
    'DFCI DU PONT SARRAZIN': 'Piste du Pont Sarrazin', 'DFCI DES MINEURS': 'Piste des Mineurs', 'DFCI DES 3 COLS': 'Piste des Trois Cols', 'DFCI DES SAOUMES': 'Piste des Saoumes',
    'DFCI DES GRUES': 'Piste des Grues', 'DFCI DES OEUFS DE BOUCS': 'Piste des Œufs de Bouc', 'AV CACTUS': 'Avenue Cactus Roc', 'Route du pont Charles Albert': 'Route du Pont Charles-Albert',
    'Route du pont charles Albert': 'Route du Pont Charles-Albert', 'RTE DES ISCLES': 'Route des Iscles', "Route de l'Esteron": 'Route de l’Estéron', 'RTE METROPOLITAINE 1': 'Route Métropolitaine 1'}
ITINERAIRES = [('Grand Parcours des Baous', 'Chemin des Baous'), ('Tour du Serre de la Lune', 'Tour du Serre de la Lune'), ('la Maralpine', 'Chemin de Courmes'), ('Rocher des Monges', 'Sentier des Monges'),
               ('Crête des Grues', 'Sentier de la Crête des Grues'), ('Circuit de la Californie', 'Sentier de la Californie'), ('Tour du Mont Saint-Martin', 'Sentier du Mont Saint-Martin'),
               ('Circuit du Roc Rouge', 'Sentier du Roc Rouge'), ('Tour des Cinq Cols', 'Sentier des Cinq Cols')]
# pistes sans nom dans la base : baptisees d'apres le lieu qu'elles desservent (un point pris sur chacune)
BAPTISER = {
    'barnabe': [(1372, 542, 'Piste de Colle Martine'), (1661, 2008, 'Piste de Clos Ibaud'), (2147, 329, 'Piste de Pra de Paoulo'), (2145, 275, 'Piste de Pra de Paoulo'), (1390, 1307, 'Piste des Crotes'),
                (1400, 1917, 'Chemin de Clos Ibaud'), (977, 2147, 'Chemin de Courmes'), (1099, 2225, 'Chemin de Courmes'), (1104, 748, 'Piste de Colle Martine'), (1518, 446, 'Chemin de Colle Martine'),
                (2247, 426, 'Chemin du Point d’Areno'), (406, 614, 'Chemin de l’Adrech'), (2319, 1152, 'Chemin de Nougueiret'), (2478, 1268, 'Chemin de Nougueiret'), (2217, 2279, 'Chemin de Sambre Brune'),
                (643, 652, 'Chemin de l’Adrech'), (446, 943, 'Chemin du Collet de Pary'), (2291, 1428, 'Chemin de Nougueiret'), (2158, 2039, 'Chemin de Clos Ibaud'),
                (1304, 802, 'Chemin de Saint-Barnabé'), (511, 384, 'Montée de l’Adrech'), (2262, 166, 'Chemin du Point d’Areno'), (607, 2087, 'Chemin de Pousseires'), (1720, 273, 'Chemin de Pey Subert'),
                (1177, 305, 'Piste de Pey Subert'), (1212, 2021, 'Chemin de Clos Ibaud'), (1038, 2420, 'Chemin de Sambre Brune'), (2221, 451, 'Chemin de Pra de Paoulo'), (2118, 476, 'Chemin de Pra de Paoulo'),
                (2167, 1279, 'Chemin de Nougueiret'), (2444, 1306, 'Chemin de Nougueiret'), (129, 2151, 'Chemin de la Baisse'), (114, 2382, 'Chemin de la Baisse'), (132, 2087, 'Chemin de la Baisse'),
                (2382, 2185, 'Chemin de la Bégude'), (1446, 1590, 'Chemin des Crotes'), (1836, 521, 'Chemin de Colle Martine')],
    'esterel': [(1807, 912, 'Piste de la Californie'), (2128, 1590, 'Piste du Rocher des Monges'), (939, 1702, 'Piste de Maure Vieil'), (2332, 2312, 'Piste du Col de Théoule'), (255, 299, 'Piste du Roc Rouge'),
                (1058, 1062, 'Piste de la Rague'), (1247, 1147, 'Piste de la Rague'), (154, 748, 'Piste du Mont Saint-Martin'), (702, 1373, 'Piste du Pont Sarrazin'), (788, 884, 'Chemin de la Rague'),
                (2237, 2233, 'Chemin du Col de Théoule'), (337, 574, 'Route de Maure Vieil'), (621, 801, 'Chemin de Maure Vieil'), (890, 521, 'Piste de Maure Vieil'),
                (2158, 2041, 'Sentier du Col de Théoule'), (483, 1413, 'Sentier du Mont Saint-Martin'), (288, 1057, 'Sentier du Mont Saint-Martin'), (1936, 1865, 'Sentier des Monges'),
                (1657, 1622, 'Chemin des Monges'), (1163, 755, 'Sentier de la Californie'), (2055, 1061, 'Sentier de Théoule'), 
                (1153, 162, 'Sentier du Roc Rouge'), (718, 299, 'Sentier du Roc Rouge'), (672, 85, 'Chemin du Roc Rouge'), (777, 219, 'Chemin du Roc Rouge'), (1679, 1242, 'Sentier de la Cadière'),
                (465, 494, 'Chemin de Maure Vieil'), (378, 455, 'Chemin de Maure Vieil'),
                (748, 217, 'Chemin du Roc Rouge'), (1590, 1032, 'Chemin de la Californie'), (726, 585, 'Sentier de Maure Vieil'), (82, 675, 'Sentier du Mont Saint-Martin'), (2236, 2506, 'Sentier de l’Esquillon')],
    'esteron': [(1955, 1918, 'Piste du Lac'), (2305, 2127, 'Tour du Lac du Broc'), (1932, 2122, 'Tour du Lac du Broc'), (2381, 2093, 'Piste du Lac'), (1895, 1191, 'Piste des Iscles'), (1822, 276, 'Piste de la Clave'),
                (1833, 310, 'Piste de la Clave'), (1889, 379, 'Piste de la Clave'), (1014, 604, 'Chemin de la Pauparelle'), (1044, 1328, 'Chemin de la Germaine'), (854, 896, 'Chemin de la Germaine'),
                (109, 1083, 'Piste de Sainte-Marguerite'), (1456, 295, 'Piste du Pont'), (648, 2334, 'Chemin du Pharaon'), (647, 2006, 'Chemin du Pharaon'),
                (921, 2036, 'Piste du Pharaon'), (1173, 1007, 'Sentier des Soubrans'), (1583, 1218, 'Piste du Gipax'),
                (1857, 761, 'Route de Moulin Noù'), (1893, 915, 'Sentier de Moulin Noù'), (2388, 1991, 'Route du Lac'), (2176, 1666, 'Piste du Lac'), (1865, 1447, 'Sentier du Gipax'), (576, 1955, 'Chemin du Pharaon'),
                (164, 744, 'Chemin de Fougassière'), (1003, 1370, 'Chemin de la Germaine'), (924, 1410, 'Sentier de la Germaine'), 
                (2104, 1241, 'Route de la Mesta'), (2272, 1438, 'Route de la Mesta'), (472, 1009, 'Chemin de Sainte-Marguerite'), (743, 731, 'Chemin du Plan'), (126, 1809, 'Chemin de la Tourisse'),
                (1858, 2287, 'Route du Brec'), (1657, 628, 'Chemin de Moulin Noù'), (1734, 1028, 'Chemin des Iscles')]}


def nommer(c, out):
    for p in out:
        if p['nom']:
            p['nom'] = NOMS.get(p['nom'], p['nom']).replace("'", '’')
        else:
            p['nom'] = next((n for k, n in ITINERAIRES if k in p['itin'] and (p['genre'] == 'Sentier') == n.startswith('Sentier')), '')
    for x, z, nom in BAPTISER.get(c, []):
        d = [np.hypot(*(reechantillonner(np.array(p['pts']), 2.0) - [x, z]).T).min() if len(p['pts']) > 1 else 1e9 for p in out]
        k = int(np.argmin(d))
        if d[k] > 12:
            print(c, 'nom sans piste :', nom, x, z, round(d[k], 1), flush=True)
        elif not out[k]['nom']:
            out[k]['nom'] = nom
    for p in out:
        if not p['nom'] and p['num']:
            p['nom'] = 'Route ' + p['num']


def souder(T):
    """
    Les troncons deviennent des voies : a chaque noeud, les deux branches qui se prolongent le mieux n'en font qu'une, qui passera sans s'arreter ;
    les autres viendront s'y accrocher. Chaque point garde le numero de son troncon (nom, genre).
    """
    V = {i: {'pts': t['pts'], 'tag': np.full(len(t['pts']), i), 'a': t['a'], 'b': t['b'], 'sol': t['sol']} for i, t in enumerate(T)}
    au = {}
    for i, v in V.items():
        au.setdefault(v['a'], []).append((i, 0))
        au.setdefault(v['b'], []).append((i, 1))

    def dir_(i, bout):
        p = T[i]['pts'] if bout == 0 else T[i]['pts'][::-1]
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
        d = min(12, s[-1])
        e = np.array([np.interp(d, s, p[:, 0]), np.interp(d, s, p[:, 1])]) - p[0]
        return e / max(np.hypot(*e), 1e-6)
    lien = {}                                    # (troncon, bout) -> (troncon, bout)
    for k, l in au.items():
        paires = []
        for x in range(len(l)):
            for y in range(x + 1, len(l)):
                (i, bi), (j, bj) = l[x], l[y]
                if i == j or T[i]['sol'] != '0' or T[j]['sol'] != '0' or any((T[k].get('main') or (0, 0))[1] for k in (i, j)):      # un trace garde tel quel reste seul
                    continue
                u, v = dir_(i, bi), dir_(j, bj)
                ecart = math.degrees(math.acos(float(np.clip(-(u @ v), -1, 1))))      # 0 : tout droit
                ri, rj = T[i]['genre'] in LARGEUR, T[j]['genre'] in LARGEUR
                if ri != rj or (len(l) > 2 and ecart > 100):
                    continue
                note = ecart - 25 * (T[i]['genre'] == T[j]['genre']) - 25 * (T[i]['nom'] == T[j]['nom'] != '') + 30 * ('Sentier' in (T[i]['genre'], T[j]['genre']) and T[i]['genre'] != T[j]['genre'])
                paires.append((note, (i, bi), (j, bj)))
        pris = set()
        for _, u, v in sorted(paires, key=lambda q: q[0]):
            if u in pris or v in pris:
                continue
            pris |= {u, v}
            lien[u], lien[v] = v, u
    vu, voies = set(), []

    def suivre(i, entree):
        """depuis le bout « entree » du troncon i, jusqu'au bout de la voie"""
        ch = []
        while i not in vu:
            vu.add(i)
            ch.append((i, entree))
            s = lien.get((i, 1 - entree))
            if s is None:
                break
            i, entree = s
        return ch
    for tour in (0, 1):                          # d'abord depuis les vrais bouts, puis les boucles
        for i in V:
            for e in (0, 1):
                if i in vu or (tour == 0 and (i, e) in lien):
                    continue
                ch = suivre(i, e)
                pts, tag = [], []
                for q, (j, en) in enumerate(ch):
                    p = V[j]['pts'] if en == 0 else V[j]['pts'][::-1]
                    pts.append(p if q == 0 else p[1:])
                    tag.append(np.full(len(pts[-1]), j))
                j0, e0 = ch[0]
                j1, e1 = ch[-1]
                voies.append({'pts': np.concatenate(pts), 'tag': np.concatenate(tag), 'a': V[j0]['b' if e0 else 'a'], 'b': V[j1]['a' if e1 else 'b'], 'sol': V[j0]['sol'],
                              'dans': [j for j, _ in ch], 'noeuds': {V[j]['a'] for j, _ in ch} | {V[j]['b'] for j, _ in ch}})
    return voies


class Images:
    """ce que l'on sonde en travers d'une piste, au demi-metre"""

    def __init__(self, c):
        self.z = mnt(c)
        self.zn = cv2.GaussianBlur(self.z, (0, 0), 1.0)                       # a la finesse du relief livre (noeuds au metre)
        o = np.asarray(image(c, 'ortho'))
        self.l = cv2.GaussianBlur(o.astype(np.float32) @ np.array([.4, .4, .2], np.float32) / 255, (0, 0), .8)
        self.v = np.clip(np.asarray(lire(c, 'MNH', 'r')), 0, 30)
        self.b = pres_des_murs(c)
        o, i = cv2.GaussianBlur(o, (0, 0), 1.2).astype(np.float32), cv2.GaussianBlur(np.asarray(image(c, 'irc'))[..., :2], (0, 0), 1.2).astype(np.float32)
        vif, terne = o.max(-1), o.min(-1)
        # le goudron : gris (rouge = vert = bleu), et presque noir dans l'infrarouge
        self.g = lisse(.13, .07, (vif - terne) / (vif + 8)) * lisse(-.03, -.12, (i[..., 0] - i[..., 1]) / (i[..., 0] + i[..., 1] + 8)) * lisse(55, 80, vif)
        # une trace claire de la largeur d'un chemin, dans n'importe quel sens
        self.k = np.clip((cv2.GaussianBlur(self.l, (0, 0), 1.6) - cv2.GaussianBlur(self.l, (0, 0), 6.0)) / .06, -1, 1.5) * np.clip(1 - cv2.GaussianBlur(self.v, (0, 0), 1.6) / 2.5, 0, 1)

    def en(self, a, x, z):
        return cv2.remap(a, ((x + MARGE) * 2 - .5).astype(np.float32), ((z + MARGE) * 2 - .5).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

    def sur(self, a, p):
        return self.en(a, p[:, :1], p[:, 1:])[:, 0]


def normales(p, s=1.2):
    d = np.gradient(p, axis=0)
    d = ndimage.gaussian_filter1d(d, s, axis=0, mode='nearest')
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
    return np.stack([-d[:, 1], d[:, 0]], 1)


def moyenne_glissante(a, k):
    return ndimage.uniform_filter1d(a, max(1, int(k)), axis=1, mode='nearest')


def recaler(I, p, R, pas, demi, epingle, raideur, retenue, guides=None):
    """une passe : rend les points decales et la qualite (0..1) de ce qui a ete vu. « guides » : releves faits a la main, que l'on ne quitte pas"""
    dt = .25
    n = normales(p)
    T = R + demi + 3.0
    t = np.arange(-T, T + dt / 2, dt)
    X, Z = p[:, :1] + n[:, :1] * t, p[:, 1:] + n[:, 1:] * t
    z, l, v, b = I.en(I.z, X, Z), I.en(I.l, X, Z), I.en(I.v, X, Z), I.en(I.b, X, Z)
    k = int(round(2 * demi / dt)) | 1
    # droite ajustee sur la largeur de la piste : pente en travers et irregularite
    u = (np.arange(k) - k // 2) * dt
    s2 = (u ** 2).sum()
    pente = ndimage.correlate1d(z, u / s2, axis=1, mode='nearest')
    moy = moyenne_glissante(z, k)
    var = np.maximum(moyenne_glissante(z * z.astype(np.float64), k) - moy.astype(np.float64) ** 2 - pente ** 2 * s2 / k, 0)
    rug = np.sqrt(var)
    kl = int(round(1.6 / dt)) | 1
    lm = moyenne_glissante(l, kl)
    d = int(round((demi + 1.3) / dt))
    cote = (np.roll(lm, d, 1) + np.roll(lm, -d, 1)) / 2
    vm = moyenne_glissante(v, kl)
    vis = np.clip(1 - vm / 2.5, 0, 1)
    contraste = np.clip((lm - cote) / .10, -1, 1.6) * vis
    cout = np.clip(np.abs(pente) / .30, 0, 1.6) + .7 * np.clip(rug / .07, 0, 1.6) - .9 * contraste + .55 * np.clip(vm / 1.5, 0, 1.4)
    cout = ndimage.gaussian_filter1d(cout, 1.0, axis=0, mode='nearest') + 6 * np.clip(demi + .5 - b, 0, 1)          # jamais contre une maison
    m = int(round(R / dt))
    c0 = len(t) // 2
    o = np.arange(-m, m + 1, max(1, int(round(pas / dt))))
    C = cout[:, c0 + o] + retenue * (o * dt / R) ** 2
    if guides:
        d = pres_du_guide(np.stack([X[:, c0 + o].ravel(), Z[:, c0 + o].ravel()], 1), guides).reshape(C.shape)
        C += np.where(np.isfinite(d).mean(1, keepdims=True) > .5, .5 * np.minimum(d, 8) ** 2, 0)
    if epingle[0]:
        C[0] += 1e3 * (np.abs(o) > 0)
    if epingle[1]:
        C[-1] += 1e3 * (np.abs(o) > 0)
    ds = np.hypot(*np.diff(p, axis=0).T)
    q = (o[:, None] - o[None, :]) * dt
    A = C[0].copy()
    B = np.zeros((len(p), len(o)), np.int32)
    H = moy[:, c0 + o]
    for i in range(1, len(p)):
        g = np.abs(H[i][:, None] - H[i - 1][None, :]) / np.hypot(max(ds[i - 1], .3), q)                            # pente en long : une piste ne saute pas un mur
        w = A[None, :] + raideur * (q / max(ds[i - 1], .3)) ** 2 + 45 * np.maximum(g - .28, 0) ** 2
        B[i] = w.argmin(1)
        A = w[np.arange(len(o)), B[i]] + C[i]
    j = int(A.argmin())
    ch = np.zeros(len(p), int)
    for i in range(len(p) - 1, -1, -1):
        ch[i] = j
        j = B[i, j]
    dec = o[ch] * dt
    vu = cout[np.arange(len(p)), c0 + o[ch]]
    fond = np.median(cout[:, c0 - m:c0 + m + 1], 1)
    return dec, n, np.clip((fond - vu) / 1.2, 0, 1)


def adoucir(p, sigma, pas, fixe=(True, True)):
    """lissage le long du trace ; les bouts restent en place, raccordes en douceur"""
    if len(p) < 4:
        return p
    q = np.stack([ndimage.gaussian_filter1d(p[:, k], sigma / pas, mode='nearest') for k in (0, 1)], 1)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    for bout, i in ((0, 0), (1, -1)):
        if fixe[bout]:
            d = np.abs(s - s[i])
            k = np.exp(-(d / (sigma * 1.6)) ** 2)[:, None]
            q = q + (p[i] - q[i]) * k
    return q


def profil(I, q, voie=.55, z=None):
    """le long du trace, tous les 50 cm : points, pente en long sur 2 m (moyenne des deux roues), devers"""
    a = reechantillonner(q, .5)
    if len(a) < 6:
        return a, np.zeros(len(a)), np.zeros(len(a))
    n = normales(a, 4.0)
    g, d = (I.sur(I.zn if z is None else z, a + e * voie * n) for e in (1, -1))
    m = np.pad((g + d) / 2, 2, mode='reflect', reflect_type='odd')
    return a, (m[4:] - m[:-4]) / 2, (g - d) / (2 * voie)


def assise(I, q):
    """ce qui trahit un vrai passage : la part du devers du versant que la plate-forme efface (NaN en terrain plat), et la trace claire sur la photo"""
    a, _, dev = profil(I, q)
    n = normales(a, 3.0)
    g = np.abs(I.sur(I.zn, a + 5 * n) - I.sur(I.zn, a - 5 * n)) / 10
    k = g > .2
    return 1 - float(np.median(np.abs(dev)[k] / g[k])) if k.sum() > 20 else np.nan, float(I.sur(I.k, a).mean())


DIRS = [(a, b) for a in range(-2, 3) for b in range(-2, 3) if math.gcd(a, b) == 1]


def detour(I, q, i0, i1, demi, R, seuil, arrivees=None):
    """
    Le passage le plus facile du point i0 au point i1 (ou a l'une des « arrivees »), a moins de R metres de l'axe : plus court chemin sur une grille de 1 m, seize
    directions. La pente en long et le devers sont comptes dans le sens de la marche ; le trait clair, le sol degage et l'axe d'origine attirent, les murs repoussent.
    """
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    a = reechantillonner(q[i0:i1 + 1], 1.0)
    o = np.floor(a.min(0) - R - 2)
    nx, nz = (np.ceil(a.max(0) + R + 2) - o + 1).astype(int)
    X, Z = np.meshgrid(o[0] + np.arange(nx), o[1] + np.arange(nz))
    z, v, k, b = I.en(I.zn, X, Z), I.en(I.v, X, Z), I.en(I.k, X, Z), I.en(I.b, X, Z)
    gz, gx = np.gradient(cv2.GaussianBlur(z, (0, 0), .7))
    d = cv2.distanceTransform(1 - dessiner((nz, nx), [a - o], 1.0), cv2.DIST_L2, 5)
    base = 1 + 1.0 * (d / R) ** 2 - .45 * k + .35 * np.clip(v / 1.5, 0, 1.4) + 10 * np.clip(demi + .6 - b, 0, 2)
    base[d > R] = 1e4
    J, C = np.mgrid[:nz, :nx]
    L = []
    for u, w in DIRS:
        ok = (J + w >= 0) & (J + w < nz) & (C + u >= 0) & (C + u < nx)
        j, i = J[ok], C[ok]
        j2, i2, l = j + w, i + u, math.hypot(u, w)
        lon = np.abs(z[j2, i2] - z[j, i]) / l
        dev = np.abs((gx[j, i] + gx[j2, i2]) * w - (gz[j, i] + gz[j2, i2]) * u) / (2 * l)
        L.append((j * nx + i, j2 * nx + i2, l * (.5 * (base[j, i] + base[j2, i2]) + 2.0 * np.clip(dev / .28, 0, 3) ** 2 + 60 * np.maximum(lon - .7 * seuil, 0) ** 2 + 300 * np.maximum(lon - 1.1 * seuil, 0) ** 2)))
    r, s, w = (np.concatenate([m[e] for m in L]) for e in range(3))
    G = coo_matrix((w, (r, s)), (nx * nz, nx * nz)).tocsr()
    case = lambda p: int(np.clip(round(p[1] - o[1]), 0, nz - 1)) * nx + int(np.clip(round(p[0] - o[0]), 0, nx - 1))                    # noqa: E731
    D, pred = dijkstra(G, indices=case(a[0]), return_predecessors=True)
    fin = a[-1]
    if arrivees is not None and len(arrivees):
        c = [D[case(p)] + .6 * np.hypot(*(p - a[-1])) if d[tuple(np.clip(np.round(p - o).astype(int), 0, [nx - 1, nz - 1]))[::-1]] <= R else 1e9 for p in arrivees]
        fin = arrivees[int(np.argmin(c))]
    k = case(fin)
    ch = []
    while k >= 0 and k != case(a[0]):
        ch.append((k % nx + o[0], k // nx + o[1]))
        k = pred[k]
    ch = np.array([a[0]] + ch[::-1][:-1] + [fin])
    return adoucir(reechantillonner(ch, 1.0), 2.2, 1.0)


SEUILS = {GOUDRON: (.27, .16), GRAVIER: (.34, .26), TERRE: (.38, .34)}          # pente en long et devers au-dela desquels on cherche mieux
SEUIL_SENTIER = (.55, .55)


def defauts(I, q, w, seuil):
    """note de chaque demi-metre : ce qui depasse en pente, en devers, ou empiete sur un mur"""
    a, lon, dev = profil(I, q)
    s = abscisses(a)
    wa = np.interp(s / max(s[-1], 1e-6), np.linspace(0, 1, len(w)), w)
    mur = np.clip(wa / 2 + .3 - I.sur(I.b, a), 0, None)
    return a, s, 6 * np.maximum(np.abs(lon) - seuil[0], 0) + 2 * np.maximum(np.abs(dev) - seuil[1], 0) + 2 * mur, lon, dev, mur


def redresser(I, q, w, seuil, demi, accroches=(None, None), quoi='', zone=None, guides=None):
    """
    La ou l'axe saute un mur, coupe un ravin, prend un talus en travers ou frole une maison, on cherche dans une fenetre autour du defaut un passage plus facile ; il
    n'est garde que s'il est vraiment meilleur. « accroches » : a chaque bout, les points de la voie rejointe, le long de laquelle la jonction peut glisser.
    """
    fait = []
    for tour in range(4):
        a, s, note, lon, dev, mur = defauts(I, q, np.full(len(q), 2 * demi) if w is None else w, seuil)
        note = ndimage.uniform_filter1d(note, 5) * (~np.isin(np.round(s / 6), fait)) * np.isinf(pres_du_guide(a, guides))
        if len(a) < 12 or note.max() < .10:
            break
        k = int(note.argmax())
        x = a[k]
        sq = abscisses(q)
        avant = float(np.sum(note[np.abs(s - s[k]) < 45]))
        mieux = None
        for d in (18, 32, 55):
            for R in (7, 12, 18):
                if R > d:
                    continue
                i0, i1 = int(np.searchsorted(sq, max(0, s[k] - d))), int(min(np.searchsorted(sq, s[k] + d), len(q) - 1))
                b0 = accroches[0] if i0 == 0 else None
                b1 = accroches[1] if i1 == len(q) - 1 else None
                p = q
                if b0 is not None and b1 is None:                    # on part toujours du bout tenu
                    p, i0, i1, b1 = q[::-1], len(q) - 1 - i1, len(q) - 1 - i0, b0
                if i1 - i0 < 3:
                    continue
                c = detour(I, p, i0, i1, demi, R, seuil[0], None if b1 is None else b1[np.hypot(*(b1 - p[i1]).T) < 18])
                r = np.concatenate([p[:i0], reechantillonner(c, 2.0), p[i1 + 1:]])
                r = r if p is q else r[::-1]
                _, s2, n2, _, _, _ = defauts(I, r, np.full(len(r), 2 * demi) if w is None else np.interp(np.linspace(0, 1, len(r)), np.linspace(0, 1, len(w)), w), seuil)
                pres = np.hypot(*(reechantillonner(r, .5)[:len(n2)] - x).T) < 45 + R if len(n2) else np.zeros(0, bool)
                apres = float(np.sum(n2[pres])) + .012 * R + .004 * d + .02 * max(0, abscisses(r)[-1] - sq[-1])
                if mieux is None or apres < mieux[0]:
                    mieux = (apres, r, R, d)
        fait += [round(s[k] / 6) + e for e in (-1, 0, 1)]
        if mieux and mieux[0] < .75 * avant:
            if zone is None or zone[tuple(np.clip(x[::-1].astype(int), 0, COTE))]:
                print('     %s (%d, %d) : pente %.2f, devers %.2f, mur %.1f ; note %.2f -> %.2f (a %d m, fenetre %d m)' % (
                    quoi, x[0], x[1], np.abs(lon[max(0, k - 8):k + 9]).max(), np.abs(dev[max(0, k - 8):k + 9]).max(), mur[max(0, k - 8):k + 9].max(), avant, mieux[0], mieux[2], mieux[3]), flush=True)
            r = adoucir(reechantillonner(mieux[1], 2.0), 2.0, 2.0)
            if w is not None:
                w = np.interp(np.linspace(0, 1, len(r)), np.linspace(0, 1, len(w)), w)
            q, fait = r, []
    return q, w


def combler_trous(v, w0, k):
    """les largeurs que l'on n'a pas pu lire (NaN) prennent la mediane de leurs voisines, ou la largeur d'usage"""
    ok = np.isfinite(v)
    if ok.mean() < .15:
        return np.full(len(v), w0)
    s = np.arange(len(v))
    p = np.exp(-((s[:, None] - s[None, ok]) / k) ** 2)
    m = (p @ v[ok] + .05 * w0) / (p.sum(1) + .05)
    return np.where(ok, np.nan_to_num(v), m)


def largeur(I, p, genre, l0):
    """largeur roulable, et decalage vers le milieu : on s'ecarte de l'axe tant que c'est plat, clair et degage. Rien ne l'arrete a six metres : on ne sait pas, et l'on
    prend la largeur des endroits voisins ou d'usage"""
    dt = .25
    n = normales(p)
    t = np.arange(0, 6.01, dt)
    out = []
    for sg in (1, -1):
        X, Z = p[:, :1] + sg * n[:, :1] * t, p[:, 1:] + sg * n[:, 1:] * t
        z = ndimage.gaussian_filter1d(I.en(I.z, X, Z), 1.0, axis=0, mode='nearest')
        l = ndimage.gaussian_filter1d(I.en(I.l, X, Z), 1.4, axis=0, mode='nearest')
        v = ndimage.gaussian_filter1d(I.en(I.v, X, Z), .7, axis=0, mode='nearest')
        out.append((z, l, v))
    zd = (out[0][0][:, 3] - out[1][0][:, 3]) / (2 * 3 * dt)          # pente en travers de la plate-forme
    w0, lmin, lmax = LARGEUR.get(genre, (3.4, 2.6, 9))
    r = []
    for sg, (z, l, v) in zip((1, -1), out):
        g = np.gradient(z, dt, axis=1) - sg * zd[:, None]
        ecart = np.abs(z - z[:, :1] - sg * zd[:, None] * t)
        centre = l[:, :4].mean(1, keepdims=True)
        hors = l[:, -8:].mean(1, keepdims=True)
        sombre = ((centre - hors) > .03) & (l < centre - .5 * (centre - hors)) & (v[:, :3].mean(1, keepdims=True) < 1.5)
        fin = (np.abs(ndimage.uniform_filter1d(g, 3, axis=1)) > .38) | (ecart > .20) | sombre | (v > 1.6)
        fin[:, :3] = False
        a = np.where(fin.any(1), t[fin.argmax(1)], np.nan)
        r.append(np.where(a > lmax * .5 + 1.2, np.nan, a))
    r = [combler_trous(a, w0 / 2, 14) for a in r]
    k = max(3, int(round(24 / 2.0)) | 1)
    r = [ndimage.median_filter(a, k, mode='nearest') for a in r]
    w = ndimage.gaussian_filter1d(np.clip(r[0] + r[1], lmin, lmax), 3, mode='nearest')
    dec = ndimage.gaussian_filter1d(np.clip((r[0] - r[1]) / 2, -1.2, 1.2), 4, mode='nearest')
    l0 = np.asarray(l0, float) * np.ones(len(p))
    return np.where(l0 > .5, np.clip(w, l0 * .85, np.maximum(l0, .1) * 1.5), w), dec, n


def chaussee(I, p, l0, tour=0, R=14.0):
    """
    Une route goudronnee : la bande grise et plate, lue sur la photo et dans le laser, en moyenne le long du trace. Sous les arbres, la plate-forme du laser seule.
    Rend la largeur, le decalage vers son milieu et les normales. La base ne donne qu'une largeur d'usage (l0) : on va jusqu'au double.
    """
    dt = .25
    n = normales(p, 3.0)
    t = np.arange(-R, R + dt / 2, dt)
    c0 = len(t) // 2
    X, Z = p[:, :1] + n[:, :1] * t, p[:, 1:] + n[:, 1:] * t
    z, l, v, g, b = (I.en(a, X, Z) for a in (I.z, I.l, I.v, I.g, I.b))
    z = ndimage.gaussian_filter1d(z, 1.0, axis=0, mode='nearest')
    k = np.abs(t) <= 1.6
    pente = (z[:, k] * t[k]).sum(1) / (t[k] ** 2).sum()
    e = z - z[:, k].mean(1)[:, None] - pente[:, None] * t
    ge = np.abs(ndimage.uniform_filter1d(np.gradient(e, dt, axis=1), 3, axis=1))
    plat = lisse(.34, .16, np.abs(e) - .012 * np.abs(t)) * lisse(.30, .12, ge) * (b > .3)
    arbre = lisse(1.0, 2.2, v)
    centre = np.median(l[:, np.abs(t) < 1.5], 1)[:, None]
    ton = lisse(.20, .10, np.abs(l - centre))                                # le meme gris que sous nos roues
    note = plat * ((1 - arbre) * (.25 + .75 * g) * (.4 + .6 * ton) + arbre * .60)
    note = ndimage.gaussian_filter1d(note, 4.0, axis=0, mode='nearest') - .46
    # le milieu : la bande de 3 m la plus sure, a six metres au plus de l'axe la ou l'on voit la route ; tout pres sous les arbres
    vu = ((1 - arbre)[:, np.abs(t) < 3].mean(1) > .5)
    lim = lisse(.35, .75, ndimage.uniform_filter1d(vu.astype(float), 7))
    lim = .4 * lim + .02 if tour else .6 + 5.4 * lim
    m = moyenne_glissante(note, 13) - .035 * np.abs(t)
    m[np.abs(t)[None] > lim[:, None]] = -9
    o = m.argmax(1)
    o = ndimage.median_filter(o, 15, mode='nearest')
    l0 = np.asarray(l0, float) * np.ones(len(p))
    base, l_max = np.where(l0 > .5, l0, 3.4), np.where(l0 > .5, 2.1 * l0, 9)
    ga, dr = np.zeros(len(p)), np.zeros(len(p))
    j = np.arange(len(t))
    for i in range(len(p)):
        c = np.cumsum(note[i, o[i]:] - .015)
        d = np.cumsum(note[i, o[i]::-1] - .015)
        dr[i], ga[i] = t[o[i] + int(c.argmax())], t[o[i] - int(d.argmax())]
    ga, dr = (ndimage.median_filter(a, 17, mode='nearest') for a in (ga, dr))
    w = dr - ga
    mil = (dr + ga) / 2
    haut = np.where(ndimage.uniform_filter1d(vu.astype(float), 9) > .4, l_max, 1.35 * base + .4)
    w2 = np.clip(w, .95 * base, haut)
    mil = np.where(w > w2, np.clip(0, ga + w2 / 2, dr - w2 / 2), mil)        # plus large que permis : on reste au plus pres de l'axe
    s = 5.0
    return ndimage.gaussian_filter1d(w2, s, mode='nearest'), ndimage.gaussian_filter1d(np.clip(mil, -lim, lim), s, mode='nearest'), n


def ecarter(I, q, w, bouts):
    """aucune maison sur la chaussee : l'axe se decale en douceur vers le cote libre, et la voie se resserre s'il le faut. « bouts » : 0 la ou l'axe est tenu"""
    for _ in range(3):
        n = normales(q, 2.0)
        t = np.arange(0, 9.01, .25)
        libre = []
        for sg in (1, -1):
            b = I.en(I.b, q[:, :1] + sg * n[:, :1] * t, q[:, 1:] + sg * n[:, 1:] * t) < .35
            b[:, -1] = True
            libre.append(ndimage.minimum_filter1d(t[b.argmax(1)], 5, mode='nearest'))
        a, b = libre                                                          # place a droite et a gauche de l'axe
        w = np.minimum(w, np.maximum(a + b - .3, 2.0))
        haut, bas = a - w / 2 - .15, w / 2 + .15 - b                          # le decalage permis
        if (haut >= 0).all() and (bas <= 0).all():
            break
        mil = (haut + bas) / 2
        haut, bas = np.where(haut < bas, mil, haut) * bouts, np.where(haut < bas, mil, bas) * bouts
        d = np.clip(np.zeros(len(q)), bas, haut)
        for _ in range(160):
            d = np.clip(.97 * ndimage.uniform_filter1d(d, 3, mode='nearest'), bas, haut)
        q = q + n * d[:, None]
        w = np.minimum(w, ndimage.gaussian_filter1d(w, 1.5, mode='nearest') + .1)
    return q, w


def caler(I, q, w, libre):
    """derniere retouche : la ou les roues seraient nettement plus a plat juste a cote (un trace qui coupe un virage dans le talus), l'axe glisse d'au plus 2,5 m en travers. « libre »
    vaut 0 aux bouts tenus ; un sol deja plat, une route large ne bougent pas"""
    if len(q) < 6:
        return q
    s = abscisses(q)
    a = reechantillonner(q, 1.0)
    sa = np.linspace(0, s[-1], len(a))
    n, u, m = normales(a, 3.0), np.clip(np.interp(sa, s, w) / 2 - .3, .8, 2.2), 2.5 * np.interp(sa, s, libre)
    D = np.arange(-10, 11) * .25
    C = np.empty((len(D), len(a)))
    for i, d in enumerate(D):
        z = np.stack([I.sur(I.zn, a + n * (d + u * k)[:, None]) for k in (-1, -.5, 0, .5, 1)])
        serre = np.maximum(0, np.interp(sa, s, w) / 2 + .2 - I.sur(I.b, a + n * d))                         # ni vers une maison
        C[i] = np.minimum(np.abs(z - z.mean(0)).max(0), 1.2) + .10 * abs(d) + 3 * serre + 9 * np.maximum(0, abs(d) - m)
    C = ndimage.uniform_filter1d(C, 5, axis=1, mode='nearest')
    ou, t = np.zeros(C.shape, np.int8), C[:, 0].copy()
    for j in range(1, C.shape[1]):                                              # un quart de metre de cote par metre de long, au plus
        v = np.stack([np.concatenate([[1e9], t[:-1]]) + .10, t, np.concatenate([t[1:], [1e9]]) + .10])
        ou[:, j] = v.argmin(0) - 1
        t = v.min(0) + C[:, j]
    k = int(t.argmin())
    d = np.zeros(len(a))
    for j in range(len(a) - 1, -1, -1):
        d[j] = D[k]
        k += ou[k, j]
    d = ndimage.gaussian_filter1d(d, 2.0, mode='nearest')
    return q + normales(q, 3.0) * np.interp(s, sa, d)[:, None]


def abscisses(p):
    return np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])


def suivre_assise(I, p, route, tenus, passes, guides=None):
    """recale, lisse, recommence ; rend les points au pas de 2 m et la qualite"""
    demi = 2.0 if route else 1.3
    q, qual = p, None
    for R, pas, raideur, retenue in passes:
        dec, n, qual = recaler(I, q, R, pas, demi, tenus, raideur, retenue, guides)
        q = q + n * ndimage.gaussian_filter1d(dec, 1.1, mode='nearest')[:, None]
        q = adoucir(reechantillonner(q, 2.0), 2.3, 2.0)
    return q, float(qual.mean())


def aux_culees(c, p, tag):
    """une voie s'arrete aux culees des ponts de la riviere (PONTS) : ce qui est sur le tablier est retire. Rend aussi, a chaque bout, la culee touchee (pont, bout) ou None"""
    fin = [None, None]
    for k, (_, x1, z1, _, x2, z2, _, l) in enumerate(PONTS.get(c, [])):
        A, B = np.array([x1, z1]), np.array([x2, z2])
        L = np.hypot(*(B - A))
        u = (B - A) / L
        t, e = (p - A) @ u, np.abs((p - A) @ np.array([-u[1], u[0]]))
        sur = (t > 0) & (t < L) & (e < l / 2 + 6)
        if sur.any():
            r, n = ndimage.label(~sur)
            if not n:
                return p[:0], tag[:0], fin
            q = np.where(r == 1 + int(np.argmax(np.bincount(r.ravel())[1:])))[0]
            for bout, i, voisin in ((0, q[0], q[0] - 1), (1, q[-1], q[-1] + 1)):
                if 0 <= voisin < len(p):
                    fin[bout] = (k, int(t[voisin] > L / 2))
            p, tag = p[q], tag[q]
        for bout, i in ((0, 0), (1, -1)):
            for cote, E in enumerate((A, B)):
                if fin[bout] is None and len(p) and np.hypot(*(p[i] - E)) < l / 2 + 3:
                    fin[bout] = (k, cote)
    return p, tag, fin


def pistes(c):
    I = Images(c)
    T, no = troncons(c)
    zone = dessiner((N, N), [contour(c)], 1.0, plein=True) > 0
    dehors = lambda p: np.maximum(np.maximum(-p, p - COTE).max(1), 0).min() > 40                        # noqa: E731
    T = [t for t in T if not dehors(t['pts'])]
    # les sentiers : seuls restent ceux ou un quad passe, d'apres l'assise mesuree
    garde = []
    for t in T:
        if t['genre'] == 'Sentier':
            p = reechantillonner(t['pts'], 2.0)
            if t['sol'] != '0':
                continue
            if len(p) < 11:                      # trop court pour en juger : il reste s'il relie quelque chose
                garde.append(t)
                continue
            q, qual = suivre_assise(I, adoucir(p, 2.0, 2.0), False, (False, False), ((4.0, .5, 1.6, .35), (1.5, .25, 3.0, .25)))
            w, _, _ = largeur(I, q, 'Sentier', 0)
            plate, clair = assise(I, q)
            if np.median(w) < SENTIER[0] or (qual < SENTIER[1] and not (plate > .7 or clair > .4)) or (len(q) > 30 and plate < .36 and clair < .125):
                continue
        garde.append(t)
    T = garde
    # un sentier garde mais qui ne touche plus rien ne sert pas
    for _ in range(6):
        n_ = {}
        for t in T:
            for k in {t['a'], t['b']}:
                n_[k] = n_.get(k, 0) + 1
        T = [t for t in T if t['genre'] != 'Sentier' or n_[t['a']] > 1 or n_[t['b']] > 1]
    V = souder(T)
    ordre = {'Route à 2 chaussées': 0, 'Route à 1 chaussée': 1, 'Rond-point': 1, 'Route empierrée': 2, 'Chemin': 3, 'Sentier': 4}
    for v in V:
        v['route'] = T[v['dans'][0]]['genre'] not in LARGEUR
        v['rang'] = min(ordre.get(T[j]['genre'], 5) for j in v['dans'])
        v['long'] = abscisses(v['pts'])[-1]
    V = [v for v in V if v['sol'] == '0' and v['long'] > 5]
    V.sort(key=lambda v: (v['rang'], -v['long']))
    fait = []                                    # les voies deja posees : les suivantes s'y accrochent
    culees = {}                                  # a chaque culee, la voie qui prolonge le mieux le tablier : elle en prend l'axe et la largeur
    for i, v in enumerate(V):
        p, _, cul = aux_culees(c, reechantillonner(v['pts'], 2.0), np.zeros(len(reechantillonner(v['pts'], 2.0)), int))
        for bout in (0, 1):
            if cul[bout] and len(p) > 2:
                _, x1, z1, _, x2, z2, _, _ = PONTS[c][cul[bout][0]]
                a, b = p[-bout] - p[(min(12, len(p) - 1), max(-13, -len(p)))[bout]], np.array([x2 - x1, z2 - z1])
                droit = abs(a @ b) / max(np.hypot(*a) * np.hypot(*b), 1e-6) - .2 * v['rang']
                if droit > culees.get(cul[bout], (-9,))[0]:
                    culees[cul[bout]] = (droit, i)
    inv = {k: q for q, k in no.items()}

    def accroche(k, q):
        """le point ou une branche rejoint, au noeud k, une voie deja posee, et les points de cette voie"""
        mieux = None
        for f in fait:
            if k in f['noeuds']:
                d = np.hypot(*(f['q'] - q).T)
                i = int(d.argmin())
                if d[i] < (14 if f['route'] else 10) and (mieux is None or d[i] < mieux[0]):
                    mieux = (d[i], f['q'][i], f['q'])
        return (None, None) if mieux is None else mieux[1:]
    for num, v in enumerate(V):
        p = reechantillonner(v['pts'], 2.0)
        s0 = abscisses(v['pts'])
        tag = v['tag'][np.clip(np.searchsorted(s0, np.linspace(0, s0[-1], len(p))), 0, len(s0) - 1)]
        p = adoucir(p, 2.0, 2.0)
        p, tag, cul = aux_culees(c, p, tag)
        if len(p) < 3:
            v['q'] = np.zeros((0, 2))
            continue
        ends, suite = map(list, zip(*(accroche(v[k], np.array(inv[v[k]])) for k in 'ab')))
        premier = [False, False]
        for bout in (0, 1):
            if cul[bout]:                        # la plus grande route prend l'axe du tablier, les autres se rangent a cote
                k, cote = cul[bout]
                _, x1, z1, _, x2, z2, _, l = PONTS[c][k]
                E, u = np.array([(x1, z1), (x2, z2)][cote]), np.array([x2 - x1, z2 - z1])
                u = np.array([-u[1], u[0]]) / np.hypot(*u)
                premier[bout] = culees[cul[bout]][1] == num
                e = 0 if premier[bout] else float(np.clip((p[-bout] - E) @ u, -max(l / 2 - 2.5, 0), max(l / 2 - 2.5, 0)))
                ends[bout], suite[bout] = E + e * u, None
        main = [T[j].get('main') for j in v['dans']]
        guides = [g for j in v['dans'] for g in T[j].get('guide', [])]
        if any(main):                            # trace ajoute : ses bouts sont ou on les a mis
            ends = [np.array(inv[v[k]], float) if e is None else e for k, e in zip('ab', ends)]
        s = abscisses(p)
        for e, i in zip(ends, (0, -1)):
            if e is not None:
                p = p + (e - p[i]) * np.exp(-(np.abs(s - s[i]) / 9.0) ** 2)[:, None]
        tenus = tuple(e is not None for e in ends)
        releve = main[0][1] if main[0] and len(main) == 1 else 0                # largeur connue : trace garde tel quel
        genre = T[max(v['dans'], key=lambda j: abscisses(T[j]['pts'])[-1])]['genre']
        nat = GOUDRON if v['route'] else GRAVIER if genre == 'Route empierrée' else TERRE
        q, v['qual'] = (adoucir(p, 4.0, 2.0), 1.0) if releve else suivre_assise(I, p, v['route'], tenus, ((3.5 if v['route'] else 5.0, .5, 1.6, .35), (2.5, .25, 3.0, .25), (1.25, .25, 3.0, .25)), guides)
        w0 = np.full(len(q), releve or (3.4 if v['route'] else LARGEUR[genre][0]))
        nom = '#%d %s %s' % (len(fait), genre, T[v['dans'][0]]['nom'])
        q, w0 = redresser(I, q, w0, SEUIL_SENTIER if genre == 'Sentier' else SEUILS[nat], w0[0] / 2, suite, nom, zone, guides)
        ends = [None if e is None else q[i] for e, i in zip(ends, (0, -1))]
        t = tag[np.round(np.linspace(0, len(tag) - 1, len(q))).astype(int)]
        l0 = ndimage.gaussian_filter1d(np.array([float(T[j]['larg'] or 0) for j in t]), 2.0, mode='nearest')
        s = abscisses(q)
        tenir = lambda s: np.prod([np.ones(len(s))] + [1 - np.exp(-(np.abs(s - s[i]) / 9.0) ** 2) for e, i in zip(ends, (0, -1)) if e is not None], 0)      # noqa: E731
        if releve:
            w = np.full(len(q), float(releve))
        elif v['route']:
            for tour in range(3):
                w, dec, n = chaussee(I, q, l0, tour)
                q = adoucir(q + n * (np.where(np.isfinite(pres_du_guide(q, guides)), np.clip(dec, -.3, .3), dec) * tenir(s))[:, None], 4.0, 2.0)
                s = abscisses(q)
        else:
            w, dec, n = largeur(I, q, genre, l0)
            q = adoucir(q + n * (dec * tenir(s))[:, None], 2.0, 2.0)
        s = abscisses(q)
        q, w = ecarter(I, q, w, np.minimum(1, tenir(s) * 1.5) if any(tenus) else np.ones(len(q)))
        q = adoucir(q, 1.5, 2.0)
        if not releve:
            q = caler(I, q, w, np.minimum(1, tenir(s) * 1.5) if any(tenus) else np.ones(len(q)))
        for e, i in zip(ends, (0, -1)):
            if e is not None:
                q[i] = e
        serre = I.sur(I.b, q) < w / 2                                           # un bout libre qui vient mourir contre une maison s'arrete avant
        i0 = int((~serre).argmax()) if ends[0] is None and serre[0] else 0
        i1 = len(q) - (int((~serre[::-1]).argmax()) if ends[1] is None and serre[-1] else 0)
        if (i0 or i1 < len(q)) and i1 - i0 > 3 and i0 < 6 and len(q) - i1 < 6:
            q, w, t = q[i0:i1], w[i0:i1], t[i0:i1]
        bornes = np.array([LARGEUR.get(T[j]['genre'], (0, 2.6, 14))[1:] for j in t])           # chaque bout de voie garde la largeur de son genre
        w = np.clip(w, *[ndimage.gaussian_filter1d(bornes[:, k].astype(float), 2.0, mode='nearest') for k in (0, 1)]) if not releve else w
        s = abscisses(q)
        for bout in (0, 1):                      # la chaussee s'elargit jusqu'au tablier
            if premier[bout]:
                l = PONTS[c][cul[bout][0]][7]
                w = np.maximum(w, w + (l - w) * (1 - lisse(3, 26, np.abs(s - s[-bout]))))
        v['q'], v['w'], v['t'] = q, w, t
        fait.append(v)
    out, bilan = [], {}
    for v in V:
        if not len(v['q']):
            continue
        q, w, t = v['q'], v['w'], v['t']
        t = np.concatenate([t[1:-1], t[-2:-1] if len(t) > 2 else t[-1:]])                       # de chaque pas : le troncon ou il arrive
        cle = [(T[j]['genre'], T[j]['nom']) for j in t]
        ok = ((q >= 0) & (q <= COTE)).all(1)
        if T[v['dans'][0]]['genre'] == 'Sentier' and len(q) > 4:               # un sentier s'arrete au bord d'une marche de plus de 45 degres et reprend apres
            a, lon, _ = profil(I, q)
            for i in np.where(np.abs(lon) > 1.0)[0]:
                ok &= np.hypot(*(q - a[i]).T) > 2.5
        ok = ok[:-1] & ok[1:]
        i = 0
        while i < len(q) - 1:
            if not ok[i]:
                i += 1
                continue
            j = i
            while j < len(q) - 1 and ok[j] and cle[j] == cle[i]:
                j += 1
            genre, nom = cle[i]                                                 # deux morceaux qui se suivent ont un point commun
            k = np.unique(np.concatenate([np.arange(i, j + 1, 2), [j]]))        # un point tous les quatre metres environ
            nature = (T[t[i]].get('main') or ({'Chemin': TERRE, 'Route empierrée': GRAVIER, 'Sentier': TERRE}.get(genre, GOUDRON),))[0]
            out.append({'nom': nom, 'itin': T[t[i]]['itin'], 'num': T[t[i]]['num'], 'genre': genre, 'nature': nature, 'qual': round(v['qual'], 2), 'pts': np.round(q[k], 2).tolist(),
                        'larg': np.round(w[k], 2).tolist()})
            bilan[genre] = bilan.get(genre, 0) + (j - i) * 2 / 1000
            i = j
    nommer(c, out)
    for p in out:                                # un « sentier » de la base large comme un chariot et en pente douce : un vieux chemin
        if p['genre'] == 'Sentier' and len(p['pts']) > 8 and np.median(p['larg']) >= 2.4 and np.quantile(p['larg'], .1) >= 1.9:
            _, lon, dev = profil(I, np.array(p['pts']))
            if np.quantile(np.abs(lon), .95) < .30 and np.quantile(np.abs(dev), .95) < .33:
                p['genre'] = 'Chemin'
    for nom in ('axes', 'pistes'):               # l'etape « largeurs » repart des axes et refait les pistes
        with open(f_travail('%s-%s.json' % (c, nom)), 'w', encoding='utf8') as f:
            json.dump(out, f, ensure_ascii=False)
    print(c, 'pistes', len(out), {k: round(v, 1) for k, v in bilan.items()}, 'km', flush=True)
    for k, p in enumerate(out):                  # ce qui reste a voir
        q, w = np.array(p['pts']), np.array(p['larg'])
        if len(q) < 3:
            continue
        a, s, note, lon, dev, mur = defauts(I, q, w, SEUIL_SENTIER if p['genre'] == 'Sentier' else (.40, .45))
        e, n = ndimage.label(ndimage.maximum_filter1d(note, 9) > .06)
        for z in ndimage.find_objects(e):
            i = z[0].start + int(note[z[0]].argmax())
            print('   reste' if zone[tuple(np.clip(a[i, ::-1].astype(int), 0, COTE))] else '   (hors limite) reste', '#%d %s (%s) en (%d, %d) a %d m : pente %.2f, devers %.2f, mur %.1f' % (k, p['nom'], p['genre'], a[i, 0], a[i, 1], s[i], np.abs(lon[z[0]]).max(), np.abs(dev[z[0]]).max(), mur[z[0]].max()), flush=True)


def lire_pistes(c):
    with open(f_travail('%s-pistes.json' % c), encoding='utf8') as f:
        return json.load(f)


# ================================================================== largeurs
"""
La largeur roulee, lue tous les metres sur la photo a 20 cm : la bande qui ressemble aux traces de roues, et pas a ce qui l'entoure, dans la vraie couleur et l'infrarouge.
Sous les arbres et dans l'ombre, l'assise plate que montre le laser. Les deux bords sont cherches ensemble le long de la voie (programmation dynamique) : ils ne bougent
que peu a peu. L'axe glisse au milieu de ce que l'on a vu, d'un metre au plus ; ni le nombre des voies, ni leur ordre, ni leurs jonctions ne changent.
"""
ORTHO20 = os.path.join(ATELIER, 'finesse', 'ortho20')         # <carte>-<rvb|irc>-<i>-<j>.<png|jpg> : carres de 512 m, 2 560 pixels, i vers l'est, j vers le sud
LARGEURS = {'Sentier': (.6, 2.6, 1.0), 'Chemin': (1.2, 4.6, 2.0), 'Route empierrée': (1.8, 8.0, 3.2)}      # ce que l'on cherche : au moins, au plus, d'habitude
PLANCHER = {'Sentier': 1.5, 'Chemin': 2.0, 'Route empierrée': 4.2, 'goudron': 3.4}                         # ce qu'il faut pour jouer
PLAFOND = {'Sentier': 2.4, 'Chemin': 4.2, 'Route empierrée': 8.0, 'goudron': 15.0}
# retouches d'axe faites a la main, au milieu de la plate-forme que montre le laser : un point de la voie, le releve
AXES = {'esteron': [
    ((1303, 232), [(1284, 227.3), (1288, 227.4), (1292, 227.9), (1295.9, 228.4), (1298.3, 228.6), (1300.6, 229.2), (1302.4, 230.1), (1304.1, 231.2), (1305.5, 232.8), (1306.4, 234.5), (1306.9, 236.3), (1307.2, 238.2),
                   (1307.6, 240.1), (1308, 242), (1308.4, 244), (1308.8, 246), (1309.2, 248), (1309.9, 250), (1311, 251.7), (1312.4, 253.4), (1313.7, 254.9), (1315, 256.4), (1316.4, 257.8)]),      # Route de la Clave
    ((1405, 748), [(1401.4, 747.3), (1404.5, 748.6), (1407.5, 749.4), (1411, 749.5), (1414, 749.0), (1416.4, 748.5)])]}      # le chemin qui debouche route du Pont Charles-Albert contourne le bout du mur


class Photo20:
    """l'orthophoto a 20 cm, lue par fenetres (pixels comptes depuis le coin de la carte) ; garde les derniers carres ouverts. « calee » : deplacee comme l'atelier de la photo la deplace, la
    ou elle tombe a cote du laser (quelques versants de Saint-Barnabe, d'un metre a un metre et demi)"""

    def __init__(self, c, k, reserve=9, calee=False):
        self.nom, self.ext, self.reserve, self.carres = '%s-%s' % (c, k), {'rvb': 'png', 'irc': 'jpg'}[k], reserve, {}
        f = os.path.join(ATELIER, 'finesse', 'photo', 'etapes', '%s-calage10.npy' % c)                      # (vers l'est, vers le sud), en metres, par cases de dix metres
        self.glisse = np.load(f).astype(np.float32) if calee and os.path.exists(f) else None

    def carre(self, i, j):
        from PIL import Image
        if (i, j) not in self.carres:
            while len(self.carres) >= self.reserve:
                self.carres.pop(next(iter(self.carres)))
            with Image.open(os.path.join(ORTHO20, '%s-%d-%d.%s' % (self.nom, i, j, self.ext))) as im:
                self.carres[i, j] = np.asarray(im.convert('RGB'))
        return self.carres[i, j]

    def fenetre(self, i0, i1, j0, j1):
        out, m = self.brute(i0, i1, j0, j1), 5 * COTE
        for i in range(i0, i1, 1280) if self.glisse is not None else ():
            k = min(i + 1280, i1)
            X, Y = np.meshgrid(np.arange(i, k, dtype=np.float32), np.arange(j0, j1, dtype=np.float32))
            d = 5 * cv2.remap(self.glisse, (X + .5) / 50 - .5, (Y + .5) / 50 - .5, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            t = int(np.ceil(np.abs(d).max())) + 2
            if t > 3:
                a, b = max(0, i - t), max(0, j0 - t)
                out[:, i - i0:k - i0] = cv2.remap(self.brute(a, min(m, k + t), b, min(m, j1 + t)), X - a + d[..., 0], Y - b + d[..., 1], cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        return out

    def brute(self, i0, i1, j0, j1):
        n = 2560
        out = np.empty((j1 - j0, i1 - i0, 3), np.uint8)
        for j in range(j0 // n, (j1 - 1) // n + 1):
            for i in range(i0 // n, (i1 - 1) // n + 1):
                a, b, u, v = max(i0, i * n), min(i1, (i + 1) * n), max(j0, j * n), min(j1, (j + 1) * n)
                out[u - j0:v - j0, a - i0:b - i0] = self.carre(i, j)[u - j * n:v - j * n, a - i * n:b - i * n]
        return out

    def en(self, X, Z):
        """aux points (X, Z), en metres depuis le coin"""
        i0, i1 = np.clip([int(X.min() * 5) - 3, int(X.max() * 5) + 4], 0, COTE * 5)
        j0, j1 = np.clip([int(Z.min() * 5) - 3, int(Z.max() * 5) + 4], 0, COTE * 5)
        a = self.fenetre(i0, max(i1, i0 + 1), j0, max(j1, j0 + 1))
        return cv2.remap(a, (X * 5 - .5 - i0).astype(np.float32), (Z * 5 - .5 - j0).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def fermer(f, r):
    """comble l'herbe entre deux traces de roues : le plus petit des deux maximums, a gauche et a droite, sur r colonnes (r pair)"""
    m = lambda o: ndimage.maximum_filter1d(f, r + 1, axis=1, origin=o, mode='nearest')                 # noqa: E731
    return np.minimum(m(r // 2), m(-(r // 2)))


def note_photo(t, o, i, v, l0, pas, sentier):
    """
    Vraisemblance (-1 a 1) d'etre sur la voie, par comparaison locale de la voie et de ses cotes (axe discriminant de cinq grandeurs). La teinte de la voie est apprise
    deux fois : au milieu, puis sur ce qui lui ressemble a portee de roues : l'herbe entre deux traces n'en fait plus partie. Rend aussi ce que vaut cette comparaison (0..1).
    """
    o, i = (cv2.GaussianBlur(a, (0, 0), sigmaX=1.0, sigmaY=.25 / pas + .01) for a in (o, i))
    l = o.mean(-1)
    F = np.stack([l / 90, (i[..., 0] - i[..., 1]) / (i[..., 0] + i[..., 1] + 8), np.log((o[..., 0] + 12) / (o[..., 1] + 12)), np.log((o[..., 0] + 12) / (o[..., 2] + 12)), i[..., 0] / 90], -1)
    voit = (ndimage.maximum_filter1d(v, 9, axis=1) < 1.3) & (l > np.maximum(38, .42 * np.median(l)))
    hors = voit & ((np.abs(t) > l0 / 2 + .9) & (np.abs(t) < l0 / 2 + 4.0))[None]
    dans = voit & (np.abs(t) < (.35 if sentier else max(.45, .30 * l0)))[None]
    if dans.sum() < 100 / pas or hors.sum() < 100 / pas:
        return np.zeros(l.shape), np.zeros(len(l))
    s = 10 / pas
    hasard = np.random.default_rng(1)

    def etat(m):
        p = ndimage.gaussian_filter1d(m.sum(1).astype(float), s, mode='nearest') + 1e-3
        return p, ndimage.gaussian_filter1d((F * m[..., None]).sum(1), s, axis=0, mode='nearest') / p[:, None]
    _, m0 = etat(hors)
    for tour in range(3):
        p1, m1 = etat(dans)
        R = np.concatenate([(F - m1[:, None])[dans], (F - m0[:, None])[hors]])
        C = np.cov(R[hasard.integers(0, len(R), min(len(R), 150000))].T) + np.eye(5) * 2e-4
        W = np.linalg.solve(C, (m1 - m0).T).T
        d2 = (W * (m1 - m0)).sum(1)
        g = ((F - ((m1 + m0) / 2)[:, None]) * W[:, None]).sum(-1) / np.maximum(d2, .05)[:, None]      # .5 sur la voie, -.5 a cote
        if tour < 2:
            cand = voit & (np.abs(t) < (.9 if sentier else max(1.3, l0 / 2 + .2)))[None]
            h = ndimage.gaussian_filter1d(g, 1.5 / pas, axis=0, mode='nearest')
            neuf = cand & (h > .45 * ndimage.gaussian_filter1d(np.where(cand, h, -9).max(1).clip(-1, 3), 3 / pas, mode='nearest')[:, None])
            if neuf.sum() < 75 / pas:
                break
            dans = neuf
    vu = voit[:, np.abs(t) < l0 / 2 + .8].mean(1)
    return np.where(voit, np.tanh(2.4 * (g - .16)), 0), ndimage.gaussian_filter1d(vu, 2 / pas, mode='nearest') * np.clip(np.sqrt(np.maximum(d2, 0)) / 1.6, 0, 1) * np.clip(p1 / 3, 0, 1)


def note_laser(t, z, pas):
    """l'assise (-1 a .5) : ce qui reste a quelques centimetres du plan qui passe sous la voie ; et l'ecart a ce plan"""
    dt = t[1] - t[0]
    z = ndimage.gaussian_filter1d(z, .8 / pas, axis=0, mode='nearest')
    k = np.abs(t) <= .8
    zc = z[:, k].mean(1)
    pente = ndimage.gaussian_filter1d(((z[:, k] - zc[:, None]) * t[k]).sum(1) / (t[k] ** 2).sum(), 1.5 / pas, mode='nearest')
    e = z - zc[:, None] - pente[:, None] * t
    g = np.abs(ndimage.uniform_filter1d(np.gradient(e, dt, axis=1), 5, axis=1, mode='nearest'))
    return np.clip(1.6 - np.maximum(np.abs(e) / .11, g / .22), -1, .5), e


def couloir(F, t, bornes, off=1.4):
    """les deux bords qui enferment le plus de note, metre par metre : programmation dynamique sur le milieu et la largeur"""
    lm, lM, l0 = bornes
    n, dt = len(F), t[1] - t[0]
    O, L = np.arange(-off, off + 1e-6, .1), np.arange(lm, lM + 1e-6, .1 if lM < 5 else .2)
    S = np.concatenate([np.zeros((n, 1)), np.cumsum(F, 1)], 1) * dt
    a, b = (np.clip(np.round((O[:, None] + g * L[None] / 2 - t[0]) / dt).astype(int), 0, len(t)) for g in (-1, 1))
    G = S[:, b] - S[:, a] - .02 * (L - l0) ** 2 - .125 * (O ** 2)[None, :, None]
    dep = [(u, v) for u in (-1, 0, 1) for v in (-1, 0, 1)]
    prix = [.19 * abs(u) + .105 * abs(v) for u, v in dep]
    A, B = G[0].copy(), np.zeros(G.shape, np.int8)
    for i in range(1, n):
        Q = np.pad(A, 1, constant_values=-1e9)
        V = np.stack([Q[1 + u:1 + u + len(O), 1 + v:1 + v + len(L)] - p for (u, v), p in zip(dep, prix)])
        B[i] = V.argmax(0)
        A = V.max(0) + G[i]
    u, v = np.unravel_index(A.argmax(), A.shape)
    o, l = np.zeros(n), np.zeros(n)
    for i in range(n - 1, -1, -1):
        o[i], l[i] = O[u], L[v]
        if i:
            du, dv = dep[B[i, u, v]]
            u, v = u + du, v + dv
    return o, l


def mesurer(I, vraie, infra, p):
    """tous les metres le long de la voie p : abscisse, decalage du milieu (dans le sens de normales()), largeur, part de ce que la photo a montre (0 : laser seul)"""
    pas, dt, demi = .25, .1, 9.0
    P = np.array(p['pts'])
    q = reechantillonner(P, pas)
    n, t = normales(q, 3.0), np.arange(-demi, demi + dt / 2, dt)
    X, Z = q[:, :1] + n[:, :1] * t, q[:, 1:] + n[:, 1:] * t
    o, i = (np.concatenate([im.en(X[k:k + 800], Z[k:k + 800]) for k in range(0, len(q), 800)]).astype(np.float32) for im in (vraie, infra))
    genre = p['genre']
    larg = float(np.median(np.interp(abscisses(q), abscisses(P), p['larg'])))
    bornes = LARGEURS.get(genre, (2.4, 15.0, larg))
    a, vu = note_photo(t, o, i, I.en(I.v, X, Z), min(max(.8 * larg, 1.2), {'Sentier': 1.2, 'Chemin': 2.2}.get(genre, 99)), pas, genre == 'Sentier')
    b, e = note_laser(t, I.en(I.z, X, Z), pas)
    a = ndimage.gaussian_filter1d(a, 1.2 / pas, axis=0, mode='nearest')
    a = np.where(a < 0, np.maximum(a, np.minimum(fermer(a, 4 if genre == 'Sentier' else 14), .5)), a)
    F = (a + .25 * np.minimum(b, 0)) * vu[:, None] + .6 * b * (1 - vu[:, None]) - 1.5 * (np.abs(e) > .35)
    k = int(round(1 / pas))
    m = max(1, len(q) // k)
    F, vu = (np.stack([x[j * k:(j + 1) * k].mean(0) for j in range(m)]) for x in (F, vu))
    return ((np.arange(m) + .5) * k * pas, *couloir(F, t, bornes), vu, *place(t, e))


def place(t, e, haut=.22):
    """de chaque cote de l'axe, tous les metres : jusqu'ou le sol reste a moins de « haut » metres du plan de la voie (au-dela : un talus, un mur, un ravin)"""
    out = []
    for sg in (1, -1):
        k = t * sg >= 0
        f = np.abs(e[:, k][:, ::sg]) > haut
        f[:, -1] = True
        d = np.abs(t[k][::sg])[f.argmax(1)]
        out.append(np.array([d[j:j + 4].min() for j in range(0, max(1, len(d) // 4 * 4), 4)]))
    return out


def retoucher(c, P):
    """les retouches d'axe faites a la main (AXES) : le releve prend la place de ce que la voie faisait entre ses deux bouts"""
    faites = {}
    for (x, z), g in AXES.get(c, []):
        g = np.array(g, float)
        k = min((k for k, p in enumerate(P) if len(p['pts']) > 2), key=lambda k: np.hypot(*(reechantillonner(P[k]['pts'], .5) - [x, z]).T).min())
        q, l = np.array(P[k]['pts']), np.array(P[k]['larg'])
        i, j = (int(np.hypot(*(q - b).T).argmin()) for b in (g[0], g[-1]))
        if i > j:
            g, i, j = g[::-1], j, i
        i = i if np.hypot(*(q[i] - g[0])) > 1.5 and i + 1 < j else max(i - 1, 0)
        j = len(q) if j == len(q) - 1 else j + 1
        P[k] = dict(P[k], pts=np.concatenate([q[:i + 1], g, q[j:]]).tolist(), larg=np.concatenate([l[:i + 1], np.full(len(g), l[i:j].mean()), l[j:]]).tolist())
        faites.setdefault(k, []).append(g)
        print(c, 'axe retouche : #%d %s, %d points' % (k, P[k]['nom'], len(g)), flush=True)
    return faites


def pied_de(q, p):
    """le point de la ligne q le plus proche de p : distance, abscisse, point, direction"""
    e = np.diff(q, axis=0)
    u = np.clip(((p - q[:-1]) * e).sum(1) / np.maximum((e * e).sum(1), 1e-9), 0, 1)
    m = q[:-1] + e * u[:, None]
    d = np.hypot(*(m - p).T)
    k = int(d.argmin())
    l = np.hypot(*e.T)
    return float(d[k]), float(l[:k].sum() + u[k] * l[k]), m[k], e[k] / max(l[k], 1e-9)


def nouer(P):
    """a chaque bout de chaque voie : ('suite', [(voie, bout)]) quand d'autres bouts s'y trouvent, ('sur', voie, abscisse) quand il se pose sur l'axe d'une autre, ou None"""
    E = {(k, b): np.array(p['pts'][-b]) for k, p in enumerate(P) for b in (0, 1)}
    out = {}
    for (k, b), e in E.items():
        amis = [a for a, f in E.items() if a != (k, b) and np.hypot(*(f - e)) < .6]
        sur = min(((*pied_de(np.array(p['pts']), e)[:2], j) for j, p in enumerate(P) if j != k and len(p['pts']) > 1 and (np.abs(np.array(p['pts']) - e).max(1) < 40).any()), default=(9, 0, 0))
        long = abscisses(np.array(P[sur[2]]['pts']))[-1]
        out[k, b] = ('sur', sur[2], sur[1]) if sur[0] < .6 and 1 < sur[1] < long - 1 else ('suite', amis) if amis else None
    return out


def courbure(a, k=3):
    """de combien tourne une ligne au pas d'un metre (radians par metre), sur deux fois k metres"""
    t = ndimage.gaussian_filter1d(np.gradient(a, axis=0), 1.0, axis=0, mode='nearest')
    g = np.unwrap(np.arctan2(t[:, 1], t[:, 0]))
    return np.pad(np.abs(g[2 * k:] - g[:-2 * k]) / (2 * k), k, mode='edge') if len(g) > 2 * k + 1 else np.zeros(len(g))


def largeurs(c):
    """les largeurs de toutes les voies, et leurs axes au milieu de la trace (voir plus haut) : axes.json -> pistes.json"""
    f = f_travail('%s-axes.json' % c)
    if not os.path.exists(f):                    # un dossier de travail d'avant cette etape
        with open(f, 'w', encoding='utf8') as g:
            json.dump(lire_pistes(c), g, ensure_ascii=False)
    with open(f, encoding='utf8') as g:
        P = json.load(g)
    I, vraie, infra = Images(c), Photo20(c, 'rvb'), Photo20(c, 'irc')
    faites = retoucher(c, P)
    noeud = nouer(P)
    M = [mesurer(I, vraie, infra, p) if abscisses(np.array(p['pts']))[-1] > 3 else None for p in P]
    genre = lambda p: p['genre'] if p['genre'] in LARGEUR else 'goudron'                                # noqa: E731
    usage = {}                                   # la largeur courante de chaque genre sur cette carte, la ou la photo la montre
    for g in PLANCHER:
        v = np.concatenate([m[2][m[3] > .6] for m, p in zip(M, P) if m and genre(p) == g] or [np.zeros(0)])
        usage[g] = float(np.median(v)) if len(v) > 50 and g != 'Sentier' else PLANCHER[g]
    D, S, Q = [], [], []
    # ------------------------------------------------ l'axe au milieu de la trace
    for k, p in enumerate(P):
        q = np.array(p['pts'])
        s = abscisses(q)
        a = reechantillonner(q, 1.0)
        sa = np.linspace(0, s[-1], len(a))
        d = np.zeros((len(a), 2))
        if M[k] is not None and len(a) > 5:
            sm, o, _, vu = M[k][:4]
            w = np.interp(sa, sm, lisse(.25, .55, vu))
            o = ndimage.gaussian_filter1d(np.interp(sa, sm, o) * w, 4, mode='nearest') / np.maximum(ndimage.gaussian_filter1d(w, 4, mode='nearest'), .35)
            for g in faites.get(k, []):
                o = np.where(cKDTree(reechantillonner(g, .5)).query(a)[0] < 6, 0, o)
            for x, z, *_ in [(b[1], b[2]) for b in PONTS.get(c, [])] + [(b[4], b[5]) for b in PONTS.get(c, [])]:      # les culees ne bougent pas
                o = o * lisse(4, 24, np.hypot(a[:, 0] - x, a[:, 1] - z))
            d = normales(a, 3.0) * np.clip(ndimage.gaussian_filter1d(o, 2, mode='nearest'), -1.0, 1.0)[:, None]
        D.append(d); S.append(sa); Q.append(a)

    def bout_a(k, b, vers):
        """le bout b de la voie k bouge de « vers » ; le decalage rejoint le sien en vingt metres"""
        s = np.abs(S[k] - S[k][-b])
        D[k] += (np.asarray(vers) - D[k][-b]) * np.exp(-(s / 9.0) ** 2)[:, None]
    for (k, b), n in noeud.items():              # deux bouts qui se suivent bougent ensemble ; un carrefour de bouts ne bouge pas
        if n is None or n[0] == 'suite':
            amis = n[1] if n else []
            if len(amis) == 1 and (k, b) < amis[0]:
                j, e = amis[0]
                t = [Q[u][-v] - Q[u][min(6, len(Q[u]) - 1) if v == 0 else max(-7, -len(Q[u]))] for u, v in ((k, b), (j, e))]
                droit = -(t[0] @ t[1]) / max(np.hypot(*t[0]) * np.hypot(*t[1]), 1e-6) > .8
                m = (D[k][-b] + D[j][-e]) / 2 if droit else np.zeros(2)
                bout_a(k, b, m)
                bout_a(j, e, m)
            elif len(amis) > 1 or not n:
                bout_a(k, b, (0, 0))
        else:
            bout_a(k, b, (0, 0))
    for tour in range(4):                        # jamais vers un mur, un talus ou un devers : la ou l'axe d'avant valait mieux, on y revient
        change = 0
        for k, p in enumerate(P):
            if len(Q[k]) < 12 or not np.abs(D[k]).any():
                continue
            seuil = SEUIL_SENTIER if p['genre'] == 'Sentier' else SEUILS[p['nature'] if p['nature'] in SEUILS else TERRE]
            l = np.interp(S[k], abscisses(np.array(p['pts'])), p['larg'])
            u, v = (defauts(I, x, l, seuil)[2] for x in (Q[k], Q[k] + D[k]))
            m = min(len(u), len(v))
            e = ndimage.uniform_filter1d(v[:m] - u[:m], 21)
            if e.max() > .012:
                pire = np.interp(S[k], np.linspace(0, S[k][-1], m), ndimage.maximum_filter1d((e > .012).astype(float), 31))
                D[k] = D[k] * (1 - ndimage.gaussian_filter1d(pire, 5, mode='nearest'))[:, None]
                change += 1
        if not change:
            break
    A = [q + d for q, d in zip(Q, D)]
    for (k, b), n in noeud.items():              # et chaque branche se repose sur l'axe de la voie qu'elle rejoint
        if n and n[0] == 'sur':
            q = A[n[1]]
            e = q[int(np.clip(np.abs(S[n[1]] - n[2]).argmin(), 0, len(q) - 1))]
            e = pied_de(q, e)[2]
            s = np.abs(S[k] - S[k][-b])
            A[k] = A[k] + (e - A[k][-b]) * np.exp(-(s / 7.0) ** 2)[:, None]
    # ------------------------------------------------ les largeurs
    croise = {}                                  # sur chaque voie, les abscisses ou une autre debouche
    for (k, b), n in noeud.items():
        if n and n[0] == 'sur':
            croise.setdefault(n[1], []).append((n[2], genre(P[k])))
    out, bilan = [], {}
    for k, p in enumerate(P):
        q0 = np.array(p['pts'])
        s0 = abscisses(q0)
        g = genre(p)
        bas, haut = PLANCHER[g], PLAFOND[g]
        if g == 'Route empierrée' and c == 'barnabe':
            bas = 2.6
        sa, a = S[k], A[k]
        if M[k] is None or len(sa) < 4:
            w = np.maximum(np.interp(sa, s0, np.minimum(p['larg'], max(usage[g], bas))), bas)
        else:
            sm, _, l, vu, ga, dr = M[k]
            # la ou la photo ne montre rien : l'assise du laser, mais guere plus que ce que l'on voit de la voie aux alentours ; un sentier cache reste un sentier
            ok = vu > (.6 if g == 'Sentier' else .45)
            pr = np.exp(-((sm[:, None] - sm[None]) / 30) ** 2) * ok[None]
            pres = (pr @ l + .5 * usage[g]) / (pr.sum(1) + .5)
            e = lisse(.45, .7, vu) if g == 'Sentier' else lisse(.2, .5, vu)
            l = e * l + (1 - e) * np.minimum(l, pres + (.1 if g == 'Sentier' else .3))
            l = ndimage.gaussian_filter1d(ndimage.median_filter(l, 9, mode='nearest'), 3.5, mode='nearest')
            w = np.interp(sa, sm, l)
            w = np.clip(w, bas, haut)
            # virages serres
            r = ndimage.gaussian_filter1d(ndimage.maximum_filter1d(courbure(a), 5), 2, mode='nearest')
            large = {'Sentier': .35, 'Chemin': .7}.get(g, 1.0) * np.clip(40 * r ** 2, 0, 1.2)
            base = ndimage.gaussian_filter1d(ndimage.median_filter(w, 41, mode='nearest'), 4, mode='nearest')
            w = np.maximum(w, base + large)
        # carrefours : la voie qui debouche s'evase, celle qui la recoit s'elargit un peu
        s = sa - sa[0]
        for b in (0, 1):
            n = noeud[k, b]
            if n and n[0] == 'sur' and g != 'Sentier':
                demi = float(np.median(P[n[1]]['larg'])) / 2
                w = w + (1.4 if g == 'goudron' else 1.0) * (1 - lisse(demi, demi + 6, np.abs(s - s[-b])))
        for x, qui in croise.get(k, []):
            if g != 'goudron' and qui != 'Sentier':
                w = w + .5 * (1 - lisse(1, 7, np.abs(s - x)))
        for b, cul in enumerate(aux_culees(c, a, np.zeros(len(a), int))[2]):      # la chaussee s'elargit jusqu'au tablier
            if cul and p['genre'] not in LARGEUR and abs(np.interp(s0[-1] * b, s0, p['larg']) - PONTS[c][cul[0]][7]) < .5:
                l = PONTS[c][cul[0]][7]
                w = np.maximum(w, w + (l - w) * (1 - lisse(3, 26, np.abs(s - s[-b]))))
        libre = np.minimum(1, np.prod([1 - np.exp(-(np.abs(s - s[-b]) / 9.0) ** 2) for b in (0, 1) if noeud[k, b]] or [np.ones(len(s))], 0) * 1.5)
        a2, w = ecarter(I, a, w, libre) if len(a) > 8 else (a, w)
        # au pas d'origine : autant de points, dans le meme ordre
        r = np.interp(s0, sa, np.arange(len(sa)))
        q = np.stack([np.interp(r, np.arange(len(sa)), a2[:, j]) for j in (0, 1)], 1) + (q0 - np.stack([np.interp(r, np.arange(len(sa)), Q[k][:, j]) for j in (0, 1)], 1))
        l = np.interp(s0, sa, w)
        out.append(dict(p, pts=np.round(np.clip(q, 0, COTE), 2).tolist(), larg=np.round(l, 2).tolist()))
        x = bilan.setdefault(g, [[], [], []])
        x[0].append(np.interp(sa, s0, p['larg'])); x[1].append(w); x[2].append(np.hypot(*(a2 - Q[k]).T))
    for g, x in bilan.items():
        u, v, d = map(np.concatenate, x)
        print(c, '%-16s %5.1f km : largeur mediane %.2f -> %.2f m (de %.2f a %.2f pour neuf sur dix) ; axe deplace de %.2f m en moyenne, %.2f au plus' % (g, len(u) / 1000, np.median(u), np.median(v), *np.quantile(v, [.05, .95]), d.mean(), d.max()), flush=True)
    with open(f_travail('%s-pistes.json' % c), 'w', encoding='utf8') as g:
        json.dump(out, g, ensure_ascii=False)


# ================================================================== sol nu
"""
Le modele du sol de l'IGN est interpole : la ou la foret n'a laisse passer que de rares rayons, il est fait de triangles plans, avec des aretes vives. On les
reconnait a leur courbure exactement nulle ; leur part donne l'ecart entre deux points mesures, donc la largeur du lissage. Partout ailleurs le releve est garde
tel quel : ressauts, murets, talus et assises des pistes restent nets.
"""


BORNE = .30


def triangles(a):
    """part des pixels sans aucune courbure, autour de chaque pixel"""
    k = np.float32([1, -2, 1])
    f = lambda q: np.abs(cv2.filter2D(a, cv2.CV_32F, q))                                               # noqa: E731
    m = np.maximum(np.maximum(f(k.reshape(1, 3)), f(k.reshape(3, 1))), f(np.float32([[.5, 0, -.5], [0, 0, 0], [-.5, 0, .5]])))
    return cv2.GaussianBlur((m < .0015).astype(np.float32), (0, 0), 6.0)


def sans_triangles(a):
    """le releve, ses triangles lisses ; et la part du carre qui en a eu besoin"""
    p = triangles(a)
    s = .55 * 3.0 / (1 - np.sqrt(np.clip(p, 0, .7))) * lisse(.004, .022, p)
    s = cv2.GaussianBlur(np.minimum(s, 8).astype(np.float32), (0, 0), 4.0)
    niv = [0, .8, 1.2, 1.7, 2.4, 3.3, 4.6, 6.4, 8.5]
    b, avant = a.copy(), a
    for u, v in zip(niv[:-1], niv[1:]):
        g = cv2.GaussianBlur(a, (0, 0), v)
        b += (g - avant) * np.clip((s - u) / (v - u), 0, 1)
        avant = g
    return a + BORNE * np.tanh((b - a) / BORNE), float((s > .4).mean())           # jamais a plus de trente centimetres du releve


def sol_demi(c):
    """releve laser au demi-metre (pixels, marges comprises), triangles lisses"""
    return sans_triangles(np.array(mnt(c), np.float32))


GRAIN = (.016, .010)             # le grain du laser, en metres : dans l'herbe et sur les voies, dans la roche
TIERS = np.float32([.25, .5, .25])


def sol_50(c):
    """le sol nu a 50 cm, aux noeuds memes du laser (le carre, sans marge) : ses marches y gardent leur arete. Ce qu'un noeud a de different de ses voisins (moins de deux metres de large) est
    garde entier la ou il depasse le grain du laser, un a deux centimetres ; la ou il n'est que ce grain (chaussee, pre), et sous l'eau, il s'efface"""
    a, _ = sans_triangles(np.array(mnt(c, True), np.float32))
    m = cv2.sepFilter2D(a, -1, TIERS, TIERS, borderType=cv2.BORDER_REPLICATE)
    o, n = 2 * MARGE, 2 * COTE + 1
    a, m = a[o:o + n, o:o + n] - m[o:o + n, o:o + n], m[o:o + n, o:o + n]
    g = GRAIN[0] + (GRAIN[1] - GRAIN[0]) * doubler(doubler(flou(np.isin(lire(c, 'nature'), (CALC, RHYO, PIERRIER)), .7)))
    a *= np.clip(1 - g * g / np.maximum(flou(a * a, 1.5), 1e-9), 0, 1)
    a *= 1 - np.clip(2 * doubler(flou(lire(c, 'mouille'), 1.0)), 0, 1)
    return m + a


def sol_nu(c):
    """le meme aux noeuds du metre (garde dans <carte>-sol.npy)"""
    if not os.path.exists(f_travail('%s-sol.npy' % c)):
        b, part = sol_demi(c)
        garder(c, 'sol', noeuds(b))
        print(c, 'sol nu : lisse sur', round(part, 3), flush=True)
    return lire(c, 'sol', 'r')


# ================================================================== echos
"""
Un buisson laisse passer une partie du faisceau laser : il rend souvent plusieurs echos pour un seul tir ; une pierre n'en rend jamais qu'un. Le nuage de points du LiDAR HD le dit, point par
point. On en tire, aux noeuds de 50 cm, ce qui depasse du sol de plus de vingt-cinq centimetres : combien de points, combien d'entre eux etaient seuls de leur tir, et leur eclat dans
l'infrarouge, combien l'IGN a ranges parmi les constructions. Les dalles d'un kilometre (200 Mo) se lisent en memoire, une par une : il n'en reste sur le disque que ces quatre nombres.
"""


def echos(c):
    """<carte>-echos.npy : quatre grilles d'octets (points hauts, dont seuls, eclat moyen, dont construits), un element par noeud de 50 cm du carre ; demande laspy et lazrs (pip install --target
    ATELIER/terrain/outils-py)"""
    import laspy
    import requests
    s = requests.Session()
    s.headers['User-Agent'] = 'map-fetch/1.0'
    ox, oy, n = CX + CARTES[c]['x0'], CY - CARTES[c]['z0'], 2 * COTE + 1
    D = demande(s, WFS, dict(SERVICE='WFS', VERSION='2.0.0', REQUEST='GetFeature', TYPENAMES='IGNF_LIDAR-HD_METADONNEE:metadata', OUTPUTFORMAT='application/json', SRSNAME='EPSG:2154', COUNT=100,
                             CQL_FILTER="BBOX(geom,%d,%d,%d,%d,'EPSG:2154')" % (ox, oy - COTE, ox + COTE, oy))).json()['features']
    z0 = np.array(mnt(c, True)[2 * MARGE:2 * MARGE + n, 2 * MARGE:2 * MARGE + n])
    E = np.zeros((4, n, n), np.uint8)
    os.makedirs(f_travail('echos'), exist_ok=True)
    quoi = laspy.DecompressionSelection
    quoi = quoi.XY_RETURNS_CHANNEL | quoi.Z | quoi.CLASSIFICATION | quoi.INTENSITY
    for d in sorted((d['properties'] for d in D), key=lambda d: d['coordonnees_nw']):
        a, b = map(int, d['coordonnees_nw'].split('-'))                                                      # coin nord-ouest de la dalle, en kilometres
        i0, j0, i1, j1 = max(0, (1000 * a - ox) * 2), max(0, (oy - 1000 * b) * 2), min(n, (1000 * a + 1000 - ox) * 2 + 1), min(n, (oy - 1000 * b + 1000) * 2 + 1)
        if i1 - i0 < 4 or j1 - j0 < 4:
            continue
        f, t = f_travail('echos', '%s-%d-%d.npy' % (c, a, b)), time.time()
        if not os.path.exists(f):
            r = demande(s, d['url_npl'], None)
            w = i1 - i0
            l = w * (j1 - j0)
            G = np.zeros((4, l))
            with laspy.open(io.BytesIO(r.content), laz_backend=laspy.LazBackend.Lazrs, decompression_selection=quoi) as g:
                for q in g.chunk_iterator(1500000):
                    x, z, t_ = (np.asarray(q.x) - ox) * 2, (oy - np.asarray(q.y)) * 2, np.asarray(q.classification)
                    k = (x > max(i0 - .5, 0)) & (x < min(i1 - .5, n - 1)) & (z > max(j0 - .5, 0)) & (z < min(j1 - .5, n - 1)) & ~np.isin(t_, (7, 18, 65, 66))
                    x, z = x[k], z[k]
                    h = np.asarray(q.z)[k] - ndimage.map_coordinates(z0, [z, x], order=1)
                    m = (h > .25) & (h < 8)
                    k, m = np.where(k)[0][m], (np.round(z[m]).astype(int) - j0) * w + np.round(x[m]).astype(int) - i0
                    G += [np.bincount(m, v, l) for v in (np.ones(len(m)), np.asarray(q.number_of_returns)[k] == 1, np.asarray(q.intensity)[k] / 257, np.isin(t_[k], (6, 17, 64)))]
            G[2] /= np.maximum(G[0], 1)
            G = np.clip(np.round(G), 0, 255).astype(np.uint8).reshape(4, j1 - j0, w)
            with open(f + '.tmp', 'wb') as g:
                np.save(g, G)
            os.replace(f + '.tmp', f)
            print(c, '   dalle %d-%d : %.0f Mo, %.0f s' % (a, b, len(r.content) / 1e6, time.time() - t), flush=True)
            del r
        G, e = np.load(f), E[:, j0:j1, i0:i1]
        k = G[0] > e[0]                                                                                     # au bord commun de deux dalles : celle qui a le plus de points
        e[:, k] = G[:, k]
    garder(c, 'echos', E)
    print(c, 'echos : %.0f %% des noeuds ont quelque chose de haut ; un seul echo par tir : %.0f %% des points' % (100 * (E[0] > 0).mean(), 100 * E[1].sum(dtype=float) / E[0].sum(dtype=float)), flush=True)


# ================================================================== rochers
"""
Le modele de terrain de l'IGN prend les rochers raides pour des buissons, et les rabote : les barres de rhyolite du Rocher des Monges y perdent deux ou trois metres, les murets et les
blocs du lapiaz quarante centimetres a un metre. Ils sont restes dans le modele des hauteurs (MNH), au milieu des vraies plantes, des toits et des bateaux. On les y reprend, aux noeuds
memes du laser, sans rien adoucir : le sol et la hauteur reunis redonnent la surface relevee, arete comprise.
Tout se juge par sommet : une bosse, ce sont les noeuds dont la plus grande pente mene au meme point haut. Un buisson pousse sur une dalle claire, et son pied se confond avec elle ; mais
son tiers le plus haut, lui, verdit dans l'infrarouge et rend plusieurs echos par tir. A l'Esteron, les taches trouvees ainsi sont presque toutes des branches au-dessus d'un chemin
clair : on n'y touche pas.
"""
# Combien une bosse a de chances d'etre de la pierre (en logarithme : 0, une sur deux ; 1, trois sur quatre ; 2, neuf sur dix), d'apres la clarte et l'indice vert de son tiers le plus haut, et la
# part des tirs a un seul echo, qui compte d'autant plus que la bosse est haute. Regle ajustee sur les bosses de chaque carte, sans rien etiqueter a la main : les pierres sures (tres claires, sans
# vert) et les plantes (vertes, ou grises) ont chacune leur loi d'echos ; la part de chacune dans une case (vert, clarte) s'en deduit au maximum de vraisemblance. La rhyolite est plus sombre que
# le calcaire, et le maquis bas, si serre, rend lui aussi un seul echo : a l'Esterel, les echos ne parlent qu'au-dessus de deux metres.
# clair, pente, plafond : clarte qui fait pencher vers la pierre, poids d'un point de clarte, clarte au-dela de laquelle on ne gagne plus ; vert : poids de l'indice vert ; echos : part de tirs seuls qui
# ne dit rien, a + b / hauteur, poids au-dessus et au-dessous ; des : hauteurs (m) entre lesquelles les echos se mettent a compter ; haut : hauteur du sommet, au plus (m) ; aire : au moins (m2)
ROCHERS = {'barnabe': dict(clair=148.5, pente=.055, plafond=190, vert=14, echos=(.57, .21, 17, 12), des=(0, .1), haut=6.0, aire=1.5),
           'esterel': dict(clair=124.8, pente=.10, plafond=108, vert=26, echos=(.45, .75, 12, 12), des=(1.2, 2.4), haut=8.0, aire=3.0)}
# ce que la photo ne distingue pas d'une pierre : toits, bateaux, reservoirs, depots, abris ; un arbre au-dessus d'une dalle (x, z, rayon, en metres depuis le coin nord-ouest)
PAS_UN_ROCHER = {
    'barnabe': [(83, 2101, 8), (1939, 1197, 10), (1727, 1332, 10), (2411, 1306, 8), (1479, 2295, 8), (2304, 2005, 8), (1891, 1287, 8), (2094, 1167, 7), (1838, 1256, 6), (2466, 1219, 8),
                (1415, 1696, 7), (1207, 1560, 8), (491, 621, 5), (1407, 1525, 8), (2393, 1491, 8), (1049, 1087, 9), (2455, 1235, 5), (1939, 1114, 6), (1895, 1571, 5), (1138, 2475, 7),
                (1452, 1471, 7), (570, 575, 5), (1211, 982, 6), (1174, 1140, 12)],
    'esterel': [(819, 257, 16), (1379, 1254, 9), (1380, 1262, 9), (842, 585, 10), (844, 528, 8), (840, 622, 13), (883, 524, 8), (885, 502, 9), (1382, 1273, 6)]}
ROCHER_QUAND_MEME = {'esterel': [(169, 1453, 9)]}                 # une falaise que l'IGN a rangee parmi les constructions, a neuf cents metres de la premiere maison


def ronds(n, lieux):
    """masque des noeuds de 50 cm du carre a moins de r metres de (x, z), pour chaque (x, z, r)"""
    m, g = np.zeros((n, n), np.uint8), np.arange(n) / 2
    for x, z, r in lieux:
        u, v = (slice(max(0, int(2 * (q - r))), int(2 * (q + r)) + 2) for q in (x, z))
        m[v, u] |= np.hypot(g[None, u] - x, g[v, None] - z) < r
    return m


def construits(c, E):
    """aux noeuds de 50 cm, nombre de points que l'IGN dit construits, sauf la ou il s'est trompe"""
    return np.asarray(E[3]) * (1 - ronds(E.shape[1], ROCHER_QUAND_MEME.get(c, [])))


def aux_noeuds(c, k, f, bande=640):
    """f(photo a 20 cm), en moyenne sur une soixantaine de centimetres autour de chaque noeud de 50 cm du carre"""
    P, n, m, out = Photo20(c, k, 12, True), 2 * COTE + 1, 5 * COTE, []
    for j in range(0, n, bande):
        l = min(bande, n - j)
        u, v = max(0, 5 * j // 2 - 12), min(m, 5 * (j + l) // 2 + 12)
        a = cv2.GaussianBlur(f(P.fenetre(0, m, u, v).astype(np.float32)).astype(np.float32), (0, 0), 1.25, borderType=cv2.BORDER_REPLICATE)
        out.append(cv2.warpAffine(a, np.float32([[2.5, 0, -.5], [0, 2.5, 2.5 * j - .5 - u]]), (n, l), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE))
    return np.concatenate(out)


def bosses(h, seuil, bande=640):
    """numero de bosse de chaque noeud ou h depasse le seuil (0 ailleurs) : celui du sommet ou mene sa plus grande pente"""
    n, l = h.shape
    g = np.where(h > seuil, cv2.GaussianBlur(h, (0, 0), .8), -1).astype(np.float32)
    vers = np.arange(n * l, dtype=np.int32).reshape(n, l)
    for j in range(0, n, bande):
        k = min(bande, n - j)
        a = np.pad(g[max(0, j - 1):j + k + 1], ((int(j == 0), int(j + k == n)), (1, 1)), constant_values=-2)
        mieux = a[1:-1, 1:-1].copy()
        for dj, di in ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)):
            b = a[1 + dj:1 + dj + k, 1 + di:1 + di + l]
            m = b > mieux
            mieux[m] = b[m]
            vers[j:j + k][m] = (np.arange(j * l, (j + k) * l, dtype=np.int32).reshape(k, l) + dj * l + di)[m]
    p, m = vers.ravel(), g.ravel() >= 0
    while True:
        q = p[p]
        if np.array_equal(q, p):
            break
        p = q
    cime = np.zeros(n * l, np.int32)
    s = np.unique(p[m])
    cime[s] = np.arange(1, len(s) + 1)
    return np.where(m, cime[p], 0).reshape(n, l)


def sommets(c):
    """les bosses du modele des hauteurs de 25 cm a 8 m, et ce que l'on sait de chacune : hauteurs, surface, puis, de son tiers le plus haut, l'indice vert, la clarte et la part de couleurs que la
    nature n'a pas ici, enfin la part des tirs a un seul echo et celle que l'IGN dit construite. Gardees dans <carte>-bosses.npy et <carte>-sommets.npy"""
    o, n = 2 * MARGE, 2 * COTE + 1
    h = np.clip(np.asarray(lire(c, 'MNH', 'r')[o:o + n, o:o + n], np.float32), 0, 30)
    b = bosses(h, .06)
    k = b.max() + 1
    haut = np.zeros(k, np.float32)
    np.maximum.at(haut, b.ravel(), h.ravel())
    ok = (haut > .25) & (haut < 8)
    ok[0] = False
    no = np.zeros(k, np.int32)
    no[ok] = np.arange(1, ok.sum() + 1)
    b = garder(c, 'bosses', no[b])
    k = int(ok.sum()) + 1
    i = np.flatnonzero(b)
    e, H = b.ravel()[i], h.ravel()[i]
    nb = np.bincount(e, minlength=k)
    T = np.zeros((k, 9), np.float32)
    T[1:, 0], T[:, 1], T[:, 2] = haut[ok], np.bincount(e, H, k) / np.maximum(nb, 1), nb / 4
    r = np.lexsort((-H, e))
    rang = np.arange(len(r)) - np.concatenate([[0], np.cumsum(nb)])[e[r]]
    r = r[rang < np.ceil(.3 * nb[e[r]])]                       # le tiers le plus haut de chacune
    i, e = i[r], e[r]
    nh = np.bincount(e, minlength=k)
    milieu = np.concatenate([[0], np.cumsum(nh)])[:-1] + nh // 2
    vif = lambda a: (a.min(-1) > 232) | ((a[..., 2] - a[..., 0] > 22) & (a[..., 2] >= a[..., 1] - 4) & (a.max(-1) > 105)) | ((a[..., 1] - a[..., 0] > 25) & (a[..., 2] - a[..., 0] > 25) & (a.max(-1) > 120))     # noqa: E731
    v = aux_noeuds(c, 'irc', lambda a: (a[..., 0] - a[..., 1]) / (a[..., 0] + a[..., 1] + 8)).ravel()[i]
    w = aux_noeuds(c, 'rvb', lambda a: np.stack([a.mean(-1), vif(a)], -1)).reshape(-1, 2)[i]
    for q, v in ((3, v), (4, w[:, 0])):
        T[1:, q] = v[np.lexsort((v, e))][milieu[1:]]
    T[:, 5] = np.bincount(e, w[:, 1], k) / np.maximum(nh, 1)
    E = lire(c, 'echos', 'r')
    total, seuls, bati = (np.bincount(b.ravel(), np.asarray(a).ravel(), k) for a in (E[0], E[1], construits(c, E)))
    T[:, 6], T[:, 7], T[:, 8] = seuls / np.maximum(total, 1), bati / np.maximum(total, 1), total
    garder(c, 'sommets', T)
    print(c, 'sommets :', k - 1, 'bosses de 25 cm a 8 m', flush=True)


def pierre(c, T):
    """logarithme des chances que chaque bosse soit de la pierre (voir ROCHERS)"""
    q = ROCHERS[c]
    a, b, plus, moins = q['echos']
    e = np.where(T[:, 8] >= 6, T[:, 6] - a - b / np.maximum(T[:, 0], .3), 0)
    return q['pente'] * (np.minimum(T[:, 4], q['plafond']) - q['clair']) - q['vert'] * np.clip(T[:, 3], -.2, .3) + lisse(*q['des'], T[:, 0]) * np.clip(np.where(e > 0, plus, moins) * e, -2.2, 4.5)


def rochers(c):
    """hauteur de roche a rendre au releve, aux noeuds de 50 cm (meme grille que MNH), gardee dans <carte>-rochers.npy"""
    m = 2 * (COTE + 2 * MARGE)
    R = np.zeros((m, m), np.float32)
    if c in ROCHERS:
        sommets(c)
        o, n = 2 * MARGE, 2 * COTE + 1
        ici = (slice(o, o + n), slice(o, o + n))
        haut, aire = ROCHERS[c]['haut'], ROCHERS[c]['aire']
        h = np.clip(np.asarray(lire(c, 'MNH', 'r')[ici], np.float32), 0, 30)
        b, T = lire(c, 'bosses'), lire(c, 'sommets')
        ok = (T[:, 7] < .3) & (T[:, 5] < .3) & (T[:, 0] < haut) & (T[:, 0] > .3) & ((T[:, 6] > .35) | (T[:, 8] < 6))      # presque aucun tir seul : une branche, un fil au-dessus du sol
        # ce qui n'en est pas : la liste ci-dessus, ce que l'atelier de la photo a efface, et toute tache qui touche un batiment
        sur, non = pierre(c, T), ronds(n, PAS_UN_ROCHER.get(c, []))
        import photo_hd
        dessiner(None, [coins((x, z, cap, l, L)) for x, z, L, l, cap in photo_hd.OBJETS[c]] + photo_hd.AIRES.get(c, []) +
                 [coins((x, z, 0, 18, 18)) for t in photo_hd.LIGNES.get(c, []) for x, z in t], .5, plein=True, fond=non)
        ok &= np.bincount(b.ravel(), non.ravel(), len(T)) < .2 * 4 * T[:, 2]
        ok[0] = False
        # une bosse douteuse suit celle dont on est sur, si elle la touche
        z = seuil_double(np.where(ok, sur - .5 * lisse(1.0, 1.6, T[:, 0]), -9)[b], 0, .85, True, 1)
        mur = np.pad(pres_des_murs(c, 0.0), ((0, 1), (0, 1)), mode='edge')[ici]
        E = lire(c, 'echos', 'r')
        mur = np.minimum(mur, .5 * ndimage.distance_transform_edt(~ndimage.binary_opening((np.asarray(E[0]) > 1) & (construits(c, E) > .5 * np.asarray(E[0])), np.ones((5, 5)))))
        e, k = ndimage.label(z & (h > .15) & (mur < 15))
        touche = np.bincount(e.ravel(), (mur < 3).ravel(), k + 1) > 0
        touche[0] = False
        z &= ~touche[e] & (mur > 2)
        e, k = ndimage.label(z & (h > .15))
        petit = np.bincount(e.ravel(), minlength=k + 1) < 4 * aire
        petit[0] = False
        z &= ~petit[e]
        # la hauteur relevee, telle quelle ; la ou une plante cache la suite du rocher, il descend jusqu'au sol en un metre
        d, (J, I) = ndimage.distance_transform_edt(~z, return_indices=True)
        r = np.where(z, h, np.where((d < 2.5) & (h > .3), np.minimum(h, h[J, I]) * np.clip(1 - d / 2.5, 0, 1), 0))
        # rien sur les voies
        d, _ = bande_pistes(c, 0.0, forme=n, pas=.5)
        r *= lisse(.8, 2.0, d + .2)
        r[r < .03] = 0
        R[ici] = r
        dans = r[~dehors(c, n, .5)]
        print(c, 'rochers rendus au relief :', int(ndimage.label(r > .2)[1]), ', %.0f m2 dans la limite, %.1f m au plus' % ((dans > .2).sum() / 4, dans.max()), flush=True)
    garder(c, 'rochers', R.astype(np.float16))


def rendus(c):
    """les rochers aux noeuds de 50 cm du carre"""
    o, n = 2 * MARGE, 2 * COTE + 1
    return np.asarray(lire(c, 'rochers', 'r')[o:o + n, o:o + n], np.float32)


def hauteurs(c):
    """hauteur des plantes et des batiments au-dessus du sol (MNH), sans les rochers"""
    h, R = np.array(lire(c, 'MNH'), np.float32), lire(c, 'rochers', 'r')
    return np.where(R > .15, np.maximum(h - R, 0) * (h - R > .5), h) if c in ROCHERS else h


def choses(c):
    """noeuds de 50 cm du carre dont la hauteur n'est ni une plante ni un rocher (bateau, voiture, cabane) : rien de vert, et a moins de soixante metres d'une maison ou les tirs
    du laser ne traversent rien, ou dans la liste PAS_UN_ROCHER"""
    E = np.asarray(lire(c, 'echos', 'r')[:2], np.float32)
    tous, seuls = (cv2.boxFilter(a, -1, (3, 3)) for a in E)
    vert = aux_noeuds(c, 'irc', lambda a: (a[..., 0] - a[..., 1]) / (a[..., 0] + a[..., 1] + 8))
    pres = np.repeat(np.repeat(ndimage.distance_transform_edt(~masque(c, ['batiment'])) < 60, 2, 0), 2, 1)[:len(vert), :len(vert)]
    m = (vert < .05) & ((pres & (tous > .5) & (seuls > .8 * tous)) | (ronds(len(vert), PAS_UN_ROCHER.get(c, [])) > 0))
    m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return (cv2.dilate(m, np.ones((5, 5), np.uint8)) > 0) & (vert < .1)


# ================================================================== eau
"""
L'eau se voit sans equivoque dans le proche infrarouge, qu'elle absorbe : l'indice (vert - infrarouge) / (vert + infrarouge) vaut 0,1 sur les galets et plus de 0,3
des qu'il y a dix centimetres d'eau. Le laser, lui, donne l'altitude de la surface. La profondeur, que ni l'un ni l'autre ne mesurent, se lit en partie dans la
couleur (le rouge s'eteint avant le vert) ; on la cale sur des valeurs de riviere mediterraneenne : gues de 0,2 a 0,5 m, trous de 1 a 1,8 m.
"""


def masque(c, noms, cond=lambda p: True, pas=1.0, n=N, marge=0.0):
    """polygones de la BD TOPO (couche, condition) -> booleens aux noeuds"""
    m = np.zeros((n, n), np.uint8)
    for t in noms:
        for f in topo(c)[t]:
            if not cond(f['properties']):
                continue
            for p in polygones(f['geometry']):
                dessiner(None, [local(c, p[0])], pas, -marge, 1, plein=True, fond=m)
                for t2 in p[1:]:
                    dessiner(None, [local(c, t2)], pas, -marge, 0, plein=True, fond=m)
    return m > 0


def flou(a, s):
    return cv2.GaussianBlur(np.asarray(a, np.float32), (0, 0), float(s), borderType=cv2.BORDER_REPLICATE)


def flou_dans(a, m, s):
    """moyenne gaussienne des seules valeurs de m"""
    p = m.astype(np.float32)
    return flou(np.where(m, a, 0), s) / np.maximum(flou(p, s), 1e-4)


def seuil_double(v, bas, haut, ou, assez):
    """zones ou v > bas, a condition d'y trouver « assez » de points ou v > haut"""
    e, n = ndimage.label((v > bas) & ou, np.ones((3, 3)))
    q = np.bincount(e.ravel(), ((v > haut) & ou).ravel(), n + 1)
    q[0] = 0
    return (q >= assez)[e]


def sans_miettes(m, mini, trous):
    for v, k in ((True, mini), (False, trous)):
        e, n = ndimage.label(m == v)
        t = np.bincount(e.ravel(), minlength=n + 1)
        t[0] = 1 << 30
        m = np.where(t[e] < k, not v, m)
    return m


def aval(m, h):
    """distance a parcourir dans l'eau jusqu'a la sortie de chaque plan d'eau, voisin d'aval et ordre des points (scipy : plus courts chemins)"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    J, I = np.where(m)
    no = np.full(m.shape, -1, np.int64)
    no[J, I] = np.arange(len(J))
    mi = ndimage.distance_transform_edt(np.pad(m, 1))[1:-1, 1:-1]
    L = []
    for dj, di in ((0, 1), (1, 0), (1, 1), (1, -1)):
        a, b = J + dj, I + di
        ok = (a < m.shape[0]) & (b >= 0) & (b < m.shape[1])
        k = np.where(ok)[0]
        v = no[a[k], b[k]]
        k, v = k[v >= 0], v[v >= 0]
        w = math.hypot(dj, di) * (1 + 1.2 / np.minimum(mi[J[k], I[k]], 6))          # le courant tient le milieu
        L += [(k, v, w), (v, k, w)]
    r, q, w = (np.concatenate([l[i] for l in L]) for i in range(3))
    G = coo_matrix((w, (r, q)), (len(J), len(J))).tocsr()
    e, n = ndimage.label(m, np.ones((3, 3)))
    bas, src = flou_dans(h, m, 5), []
    for i, z in enumerate(ndimage.find_objects(e)):
        if z is None:
            continue
        dans = e[z] == i + 1
        bord = np.zeros(m.shape, bool)
        bord[:2] = bord[-2:] = bord[:, :2] = bord[:, -2:] = True
        b2 = dans & bord[z]
        g = np.where(b2 if b2.any() else dans, bas[z], 1e9)
        j, k = np.unravel_index(int(g.argmin()), g.shape)
        # toute la largeur de la sortie sert de depart
        f, _ = ndimage.label(b2, np.ones((3, 3)))
        if b2.any() and (f == f[j, k]).sum() < 90:
            for y, x in zip(*np.where(f == f[j, k])):
                src.append(no[y + z[0].start, x + z[1].start])
        else:
            src.append(no[j + z[0].start, k + z[1].start])
    d, pred, _ = dijkstra(G, indices=np.array(src), min_only=True, return_predecessors=True)
    return J, I, d, pred


# bras etroits de la riviere, trop maigres pour le seuil de l'infrarouge : leur fil, releve sur la photo (on y accepte un indice plus faible)
BRAS = {'esteron': [[(2230, 1557), (2237, 1572), (2244, 1586), (2250, 1601), (2258, 1615), (2268, 1627), (2280, 1637), (2292, 1648), (2305, 1657), (2320, 1667), (2335, 1677), (2350, 1684.5), (2365, 1692), (2372, 1699)]]}
# mares absentes de la base, noires dans l'infrarouge et parfaitement planes dans le laser : centre, demi-axes de la zone ou chercher, altitude ; le contour vient de l'infrarouge
MARES = {'esterel': [(135.5, 739, 19, 14, 59.1)]}
# surfaces d'eau de la base a laisser a sec : la piscine d'un particulier, et le bassin maconne traite a part
SANS_EAU = {'esteron': [(416, 912)], 'barnabe': [(1492, 2224)]}
# bassins maconnes : contour, profondeur d'eau. Bords droits, parois verticales, fond de pierre
BASSINS = {'barnabe': [([(1487, 2216.3), (1498.6, 2215.2), (1499.6, 2219), (1499.4, 2228), (1497.5, 2232), (1494, 2234), (1488.3, 2233.8)], 1.3)]}


def eau(c):
    h = np.array(sol_nu(c))
    irc, o = noeuds(image(c, 'irc')), noeuds(image(c, 'ortho'))
    veg = noeuds(np.clip(hauteurs(c), 0, 30))
    v, ir = irc[..., 2], irc[..., 0]
    ind = flou((v - ir) / (v + ir + 8), 1.0)
    riv = masque(c, ['surface_hydrographique'], lambda p: p['nature'] == 'Ecoulement naturel')
    plans = masque(c, ['surface_hydrographique'], lambda p: p['nature'] != 'Ecoulement naturel')
    tour = np.arange(24) * math.pi / 12
    plans |= dessiner((N, N), [np.stack([x + a * np.cos(tour), y + b * np.sin(tour)], 1) for x, y, a, b, _ in MARES.get(c, [])], 1.0, plein=True) > 0
    e, _ = ndimage.label(plans)
    for x, y in SANS_EAU.get(c, []):
        plans &= e != (e[y, x] or -1)
    surf = np.full((N, N), np.nan, np.float32)
    fond, cour, prof = h.copy(), np.zeros((N, N, 2), np.float32), np.zeros((N, N), np.float32)
    rouge = flou(np.log((o[..., 1] + 10) / (o[..., 0] + 10)), 2.5)
    # ------------------------------------------------ riviere
    m = np.zeros((N, N), bool)
    pont = np.zeros((N, N), np.uint8)
    if c == 'esteron' and riv.any():
        ou = ndimage.binary_dilation(riv, iterations=16)
        m = seuil_double(ind, .235, .34, ou & (veg < 2.5), 25)
        e, n = ndimage.label(m, np.ones((3, 3)))                                  # hors de la surface de la base, seulement ce qui y touche
        m = (np.bincount(e.ravel(), (m & ndimage.binary_dilation(riv, iterations=4)).ravel(), n + 1) > 25)[e]
        fil = dessiner((N, N), [np.array(q, float) for q in BRAS.get(c, [])], 1.0, epais=2) > 0
        if fil.any():
            m |= seuil_double(ind, .15, .20, (ndimage.distance_transform_edt(~fil) < 5) & (veg < 2.5), 25)
        # sous les ponts et sous les branches, l'eau continue
        for f in topo(c)['troncon_de_route']:
            if str(f['properties'].get('position_par_rapport_au_sol')) not in ('0', 'None'):
                for l in lignes(f['geometry']):
                    dessiner(None, [local(c, l)], 1.0, 0.0, 1, epais=(f['properties'].get('largeur_de_chaussee') or 6) + 16, fond=pont)
        r = 15
        disque = np.hypot(*np.mgrid[-r:r + 1, -r:r + 1]) <= r
        m = np.where(pont > 0, flou(np.where(pont > 0, 0, m), 9) / np.maximum(flou(pont == 0, 9), 1e-3) > .5, m)
        ferme = ndimage.binary_closing(np.pad(m, r), disque[r - 5:r + 6, r - 5:r + 6])[r:-r, r:-r]
        m = m | (ferme & ou & ((veg > 1.5) | (pont > 0)))
        m = flou(sans_miettes(m, 150, 60), 1.6) > .5
        m = sans_miettes(m, 150, 60)
    if m.any():
        # le pied des berges raides n'est pas dans l'eau
        for _ in range(2):
            m = m & (h - flou_dans(h, ndimage.binary_erosion(m, iterations=2), 5) < .40)
            m = sans_miettes(flou(m, 1.3) > .5, 150, 60)
        J, I, d, pred = aval(m, h)
        zl = flou_dans(h, ndimage.binary_erosion(m) | (m & (ndimage.distance_transform_edt(m) < 2)), 3.0)[J, I]
        e = ndimage.label(m, np.ones((3, 3)))[0][J, I]
        z = np.zeros(len(J))
        for k in np.unique(e):                   # profil en long : il descend toujours
            q = np.where(e == k)[0]
            b = (d[q] / 6).astype(int)
            nb = b.max() + 1
            n_ = np.bincount(b, minlength=nb)
            p = np.bincount(b, zl[q], nb) / np.maximum(n_, 1)
            p = np.interp(np.arange(nb), np.where(n_ > 0)[0], p[n_ > 0])
            p = monotone(p, np.maximum(n_, 1))
            p = monotone(ndimage.gaussian_filter1d(p, 1.5, mode='nearest'), np.ones(nb)) + np.arange(nb) * 6 * 2e-4
            z[q] = np.interp(d[q] / 6 - .5, np.arange(nb), p)
        R = np.zeros((N, N), np.float32)
        R[J, I] = zl - z                         # deux bras voisins n'ont pas la meme altitude ; on croit les mesures les plus basses, les autres sont deja sur la rive
        bas = -ndimage.maximum_filter(np.where(m, -R, -9.0), 13)
        q = np.where(m, np.exp(-np.clip(R - bas, 0, 3) / .10), 0).astype(np.float32)
        R = flou(R * q, 8) / np.maximum(flou(q, 8), 1e-6)
        z = z + np.clip(R[J, I], -1.5, 1.5)
        for i in np.argsort(d):                  # de l'aval vers l'amont : jamais plus bas que le point suivant
            if pred[i] >= 0 and z[i] < z[pred[i]] + 1e-4:
                z[i] = z[pred[i]] + 1e-4
        S = np.zeros((N, N), np.float32)
        S[J, I] = z
        S = np.where(m, flou_dans(S, m, 2.0), 0)
        D = np.zeros((N, N), np.float32)
        D[J, I] = d
        # profondeur : la couleur donne les creux et les bosses, la rive la pente
        di = ndimage.distance_transform_edt(m) - .5
        cible = np.clip(9.5 * (flou_dans(rouge, m & (di > 1), 4) - .012), .24, 1.8)
        cible *= lisse(.20, .42, flou_dans(ind, m, 3)) * .5 + .5
        # les gues : tous les 230 m environ, la ou le lit est deja le moins profond
        gues = []
        g = np.where((d > 60) & (di[J, I] > 2))[0]
        nb = int(d[g].max() / 12) + 1
        b = (d[g] / 12).astype(int)
        moy = np.bincount(b, cible[J, I][g], nb) / np.maximum(np.bincount(b, minlength=nb), 1)
        moy[np.bincount(b, minlength=nb) == 0] = 9
        moy = ndimage.gaussian_filter1d(moy, 1.0)
        for k in range(0, nb, 19):
            i = k + int(moy[k:k + 19].argmin())
            if moy[i] < 5 and all(abs(i - q) > 8 for q in gues):
                gues.append(i)
        for i in gues:
            a = np.exp(-((D - (i + .5) * 12) / 13.0) ** 2) * m
            cible = cible * (1 - a) + np.minimum(cible, .36) * a
        # la berge d'en face est-elle raide ? la pente se prolonge sous l'eau
        gz, gx = np.gradient(flou(h, 1.0))
        rive = flou_dans(np.hypot(gx, gz), ndimage.binary_dilation(m, iterations=4) & ~m, 3)
        k = np.clip(rive * .9, .18, .65)
        cible = flou_dans(cible, m, 1.5)
        prof = np.where(m, cible * (1 - np.exp(-np.maximum(di, .3) * k / np.maximum(cible, .05))), 0).astype(np.float32)
        surf = np.where(m, S, np.nan).astype(np.float32)
        fond = np.where(m, S - prof, h)
        # courant : vers l'aval, vite dans les radiers, lent dans les trous et au bord (Manning)
        Ds = flou_dans(D, m, 4)
        gz, gx = np.gradient(np.where(m, Ds, 0))
        dedans = ndimage.binary_erosion(m, np.ones((3, 3)))
        gx, gz = flou_dans(np.where(dedans, gx, 0), dedans, 3), flou_dans(np.where(dedans, gz, 0), dedans, 3)
        nor = np.maximum(np.hypot(gx, gz), 1e-6)
        gz2, gx2 = np.gradient(flou_dans(S, m, 9))
        pente = flou_dans(np.where(dedans, np.hypot(gx2, gz2), 0), dedans, 7)
        vit = np.clip(np.maximum(prof, .05) ** (2 / 3) * np.sqrt(np.clip(pente, 2e-4, .03)) / .042, 0, 1.8)
        vit = np.where(m, np.maximum(vit, .3 * lisse(.1, .4, prof)), 0)
        cour = np.stack([-gx / nor * vit, -gz / nor * vit], -1).astype(np.float32)
        gues = [(round(float(I[q].mean())), round(float(J[q].mean()))) for q in (g[b == i] for i in gues)]
        print(c, 'riviere', int(m.sum()), 'm2, pente', [round(float(q), 2) for q in np.quantile(z, [0, .5, 1])], 'profondeur', np.round(np.quantile(prof[m], [.1, .25, .5, .75, .95, 1]), 2),
              'courant', np.round(np.quantile(vit[m], [.1, .5, .9]), 2), 'gues', gues, flush=True)
    # ------------------------------------------------ lac, retenues, mares : une surface plane
    courante = m.copy()
    e, nb = ndimage.label(plans & ~m)
    mares = {int(e[int(y), int(x)]): alt for x, y, _, _, alt in MARES.get(c, [])}
    for i, z in enumerate(ndimage.find_objects(e)):
        z = tuple(slice(max(0, q.start - 14), min(N, q.stop + 14)) for q in z)
        poly = e[z] == i + 1
        aire = int(poly.sum())
        w = seuil_double(ind[z], .06 if i + 1 in mares else .22, .32, ndimage.binary_dilation(poly, iterations=2) & (veg[z] < 2.5) & (h[z] < mares.get(i + 1, 1e4) + .40), max(6, aire // 60))
        if aire < 30 or w.sum() < max(20, .12 * aire):
            continue
        w = sans_miettes(flou(w, 1.2) > .5, 20, 25)
        niv = mares.get(i + 1) or float(np.median(h[z][w]))
        di = ndimage.distance_transform_edt(np.pad(w, 1, mode='edge'))[1:-1, 1:-1] - .5
        grand = aire > 20000
        if grand:
            cible = np.clip(7.5 * (flou_dans(rouge[z], w, 4) - .03), .5 - .28 * lisse(.44, .28, flou_dans(ind[z], w, 3)), 4.8)       # l'infrarouge, que trente centimetres d'eau eteignent, voit encore la vase du fond
            pr = cible * (1 - np.exp(-np.maximum(di, .3) * .22 / cible))
        else:
            t = min(2.2, .5 + math.sqrt(aire) * .035)
            pr = t * (1 - np.exp(-np.maximum(di, .3) * .35 / t))
        fond[z] = np.where(w, niv - pr, fond[z])
        if grand:                                # la greve a sec, que le laser a aplatie avec le lac : elle remonte doucement
            do = ndimage.distance_transform_edt(~w)
            db = ndimage.distance_transform_edt(poly)
            greve = niv + .06 + np.minimum(.055 * do, .9) * np.clip(db / 8, 0, 1)
            fond[z] = np.where(poly & ~w, np.maximum(fond[z], greve), fond[z])
        surf[z] = np.where(w, niv, surf[z])
        prof[z] = np.where(w, pr, prof[z])
        m[z] |= w
        x, y = np.array(np.where(w))[::-1].mean(1) + [z[1].start, z[0].start]
        print(c, 'plan d’eau', int(w.sum()), 'm2 sur', aire, 'a', (int(x), int(y)), 'altitude', round(niv, 2), 'fond', round(float(pr.max()), 2), flush=True)
    # ------------------------------------------------ bassins maconnes
    bassin = np.zeros((N, N), bool)
    for q, creux in BASSINS.get(c, []):
        w = dessiner((N, N), [np.array(q, float)], 1.0, plein=True) > 0
        margelle = ndimage.binary_dilation(w, np.ones((3, 3))) & ~w
        niv = float(np.median(h[ndimage.binary_erosion(w)]))
        print(c, 'bassin', int(w.sum()), 'm2, altitude', round(niv, 2), 'margelle', np.round(np.quantile(h[margelle], [0, .5, 1]) - niv, 2), flush=True)
        fond = np.where(w, niv - creux, np.where(margelle, np.maximum(fond, niv + .15), fond)).astype(np.float32)
        surf[w], prof[w] = niv, creux
        m |= w
        bassin |= w | margelle
    # ------------------------------------------------ la ou la base coupe une riviere en deux surfaces qui se touchent : pas de seuil a leur frontiere
    joint = ndimage.binary_dilation(courante, iterations=2) & ndimage.binary_dilation(m & ~courante, iterations=2)
    if joint.any():
        dj = ndimage.distance_transform_edt(~joint)
        di = ndimage.distance_transform_edt(np.pad(m, 1, mode='edge'))[1:-1, 1:-1]
        k = m & (dj <= 10)
        prof = np.where(k, np.maximum(prof, flou_dans(prof, m & (dj > 10) & (dj < 40), 9) * (1 - np.exp(-di * .45))), prof).astype(np.float32)
        fond = np.where(k, surf - prof, fond)
    # ------------------------------------------------ la surface deborde un peu sous la rive, et la rive reste au-dessus d'elle
    if m.any():
        do, (jj, ii) = ndimage.distance_transform_edt(~m, return_indices=True)
        ext = np.where(do < 16, np.nan_to_num(surf)[jj, ii], np.nan)
        pres = (do < 16) & ~m
        lis = flou_dans(np.nan_to_num(ext), do < 16, 1.5)
        ext = np.where(m, surf, np.where(pres, lis, np.nan))
        monte = np.maximum(np.nan_to_num(ext) + .05 + .04 * np.maximum(do - 1, 0) - fond, 0) * (1 - lisse(6, 16, do))
        fond = np.where(pres, fond + monte, fond)
        surf = np.where(do < 7.5, ext, np.nan).astype(np.float32)
    garder(c, 'eau', surf)
    garder(c, 'mouille', m)
    garder(c, 'pont', pont > 0)
    garder(c, 'bassin', bassin)
    garder(c, 'profondeur', prof.astype(np.float32))
    garder(c, 'fond', fond.astype(np.float32))
    garder(c, 'courant', cour)


def monotone(y, w):
    """regression croissante (reunion des voisins qui se contredisent)"""
    v, p, n = [], [], []
    for a, b in zip(y, w):
        v.append(float(a)); p.append(float(b)); n.append(1)
        while len(v) > 1 and v[-2] > v[-1]:
            s = p[-2] + p[-1]
            v[-2] = (v[-2] * p[-2] + v[-1] * p[-1]) / s
            p[-2] = s
            n[-2] += n[-1]
            v.pop(); p.pop(); n.pop()
    return np.repeat(v, n)


# ================================================================== natures du sol
"""
Chaque nature recoit une note, faite de ce que montrent la photo (clarte, rouge, grain), l'infrarouge (vegetation vivante), le laser (pente, rudesse, hauteur
des plantes) et l'eau ; les notes sont legerement lissees, la meilleure l'emporte : les contours suivent ceux du terrain. Les miettes de moins de 24 m2 sont rendues
a leurs voisines, puis viennent les pistes, les routes et les batiments, qui sont connus exactement.
"""


def L_(p):
    return lisse(.02, .15, p)


def traits(c):
    """grandeurs lues sur les images, aux noeuds (1 m)"""
    o = noeuds(cv2.GaussianBlur(np.asarray(image(c, 'ortho')), (0, 0), 1.0)).astype(np.float32)
    i = noeuds(cv2.GaussianBlur(np.asarray(image(c, 'irc')), (0, 0), 1.0)).astype(np.float32)
    h = noeuds(mnt(c))
    t = {'l': o.mean(-1) / 255, 'rg': np.log((o[..., 0] + 12) / (o[..., 1] + 12)), 'rb': np.log((o[..., 0] + 12) / (o[..., 2] + 12)),
         'vie': (i[..., 0] - i[..., 1]) / (i[..., 0] + i[..., 1] + 8), 'eau': (i[..., 2] - i[..., 0]) / (i[..., 2] + i[..., 0] + 8),
         'veg': noeuds(np.clip(hauteurs(c), 0, 40))}
    gz, gx = np.gradient(flou(h, 1.5))
    t['pente'], t['nord'] = np.hypot(gx, gz), gz
    r = h - flou(h, 2.0)
    t['rude'] = np.sqrt(np.maximum(flou(r * r, 2.2), 0))
    lum = np.asarray(image(c, 'ortho')).astype(np.float32) @ np.float32([.3, .59, .11]) / 255
    ras = cv2.erode((hauteurs(c) < .8).astype(np.uint8), np.ones((5, 5), np.uint8))       # le grain du sol, pas celui des arbres
    r = lum - flou_dans(lum, ras, 3)
    t['grain'] = noeuds(np.sqrt(np.maximum(flou_dans(r * r, ras, 3.5), 0)) * L_(flou(ras, 3.5)))
    t['h'] = h
    return t


def cuvettes(h, tours=2600):
    """profondeur de l'eau qui resterait dans les creux fermes (reconstruction par le bord), au pas du tableau"""
    f = np.full(h.shape, float(h.max()) + 1, np.float32)
    f[0], f[-1], f[:, 0], f[:, -1] = h[0], h[-1], h[:, 0], h[:, -1]
    k = np.ones((3, 3), np.uint8)
    for i in range(tours):
        g = np.maximum(h, cv2.erode(f, k))
        if i % 100 == 99 and np.abs(f - g).max() < 1e-4:
            break
        f = g
    return f - h


def ruissellement(h):
    """surface drainee (m2) par chaque noeud d'une grille de 4 m : l'eau suit la plus forte pente"""
    n = h.shape[0]
    g = np.pad(h, 1, constant_values=1e9)
    P = np.stack([(h - g[1 + a:1 + a + n, 1 + b:1 + b + n]) / math.hypot(a, b) for a in (-1, 0, 1) for b in (-1, 0, 1) if a or b])
    k = P.argmax(0)
    V = np.array([(a, b) for a in (-1, 0, 1) for b in (-1, 0, 1) if a or b])
    J, I = np.mgrid[:n, :n]
    vers = np.where(P.max(0) > 0, (J + V[k][..., 0]) * n + I + V[k][..., 1], -1).ravel()
    q = [16.0] * (n * n)
    vers = vers.tolist()
    for i in np.argsort(-h.ravel(), kind='stable').tolist():
        j = vers[i]
        if j >= 0:
            q[j] += q[i]
    return np.array(q, np.float32).reshape(n, n)


def bande_pistes(c, plus=0.0, genres=None, forme=N, pas=1.0, mini=0.0):
    """distance signee au bord de la piste la plus proche (negative dedans), et son numero ; bande elargie de « plus » metres de chaque cote, d'au moins « mini » metres de l'axe au bord"""
    d = np.full((forme, forme), 99.0, np.float32)
    q = np.full((forme, forme), -1, np.int16)
    for k, p in enumerate(lire_pistes(c)):
        if genres and p['genre'] not in genres:
            continue
        P, W = np.array(p['pts']) / pas, np.maximum(np.array(p['larg']) / 2 + plus, mini)
        for a, b, u, v in zip(P[:-1], P[1:], W[:-1], W[1:]):
            r = (max(u, v) + 6) / pas
            i0, i1 = int(max(0, min(a[0], b[0]) - r)), int(min(forme, max(a[0], b[0]) + r + 2))
            j0, j1 = int(max(0, min(a[1], b[1]) - r)), int(min(forme, max(a[1], b[1]) + r + 2))
            if i0 >= i1 or j0 >= j1:
                continue
            Y, X = np.mgrid[j0:j1, i0:i1]
            e = b - a
            t = np.clip(((X - a[0]) * e[0] + (Y - a[1]) * e[1]) / max(e @ e, 1e-6), 0, 1)
            z = np.hypot(X - a[0] - t * e[0], Y - a[1] - t * e[1]) * pas - (u + (v - u) * t)
            m = z < d[j0:j1, i0:i1]
            d[j0:j1, i0:i1][m] = z[m]
            q[j0:j1, i0:i1][m] = k
    return d, q


def dehors(c, n, pas):
    """vrai a plus de 30 m hors de la limite roulable (grille de n x n, au pas de « pas » metres) : on n'y va pas, les cartes peuvent y etre plus simples"""
    with open(f_travail('%s-lieux.json' % c), encoding='utf8') as f:
        q = np.array(json.load(f)['limite']) - [CARTES[c]['x0'], CARTES[c]['z0']]
    return ndimage.distance_transform_edt(dessiner((n, n), [q], pas, plein=True) == 0) * pas > 30


VOISINS = np.float32([[.7, 1, .7], [1, 0, 1], [.7, 1, .7]]) / 6.8


def ranger(A, beta, tours=14):
    """
    Etiquetage regularise (modele de Potts, relaxation en damier) : chaque case prend l'etiquette de meilleure note A[k], sachant que « beta » recompense la part
    des voisines qui portent la meme. Les contours se simplifient la ou l'on hesite, et restent la ou l'image est nette.
    """
    e = A.argmax(0)
    J, I = np.mgrid[:A.shape[1], :A.shape[2]]
    dam = (J + I) & 1
    for t in range(tours):
        n = 0
        for d in (0, 1):
            mieux, q = np.full(e.shape, -1e9, np.float32), e.copy()
            for k in range(len(A)):
                v = A[k] + beta * cv2.filter2D((e == k).astype(np.float32), -1, VOISINS, borderType=cv2.BORDER_REPLICATE)
                w = v > mieux
                mieux[w] = v[w]
                q[w] = k
            q = np.where(dam == d, q, e)
            n += int((q != e).sum())
            e = q
        if n < e.size * 2e-5:
            break
    return e


def lit_naturel(c):
    """le lit de la riviere et ses rives (1 m)"""
    return ndimage.binary_dilation(masque(c, ['surface_hydrographique'], lambda p: p['nature'] in ('Ecoulement naturel', 'Lac')), iterations=5)


def notes(c, t):
    """ce que vaut chaque nature a chaque noeud (1 m), d'apres les images et le relief"""
    l, rg, rb, vie, veg, pente, rude, grain = (t[k] for k in ('l', 'rg', 'rb', 'vie', 'veg', 'pente', 'rude', 'grain'))
    L = lisse
    fond = lire(c, 'fond')
    arbre = L(1.1, 2.2, flou(veg, 1.2))
    nu = 1 - L(.7, 1.8, flou(veg, 1.0))
    plat = 1 - L(.18, .42, pente)
    S = {}
    if c == 'barnabe':
        roc = .55 * L(.030, .075, grain) + .55 * L(.20, .02, vie) + .45 * L(.33, .50, l) + .15 * L(.04, .12, rude)
        S[CALC] = roc * nu * (1 - .8 * L(.10, .16, rg))
        S[PIERRIER] = (.62 * L(.20, .04, vie) + .3 * L(.33, .45, l)) * nu * L(.24, .42, pente) * L(.10, .05, rude)
        S[LABOUR] = 1.6 * L(.075, .13, flou(rg, 2)) * L(.10, -.02, flou(vie, 2)) * L(.6, .1, veg) * plat
        S[TERRE] = .95 * L(.09, .17, rb) * L(.17, .06, vie) * L(.05, .025, grain) * nu
        S[HERBE] = (.57 + .40 * L(.12, .30, vie)) * nu
        S[LITIERE] = 1.05 * arbre
    elif c == 'esterel':
        aride = L(.13, .02, vie)
        S[RHYO] = (.75 * L(.085, .16, rude) + .35 * L(.45, .75, pente) + .25 * L(.03, .07, grain)) * aride * L(3.0, 1.6, flou(veg, 1.0))
        clair = L(.25, .36, l) * L(-.03, .05, rb)
        S[PIERRIER] = (.30 + .30 * L(.18, .40, pente) + .38 * clair) * L(.20, .08, vie) * L(3.0, 1.3, veg)
        S[TERRE] = (.66 * L(.34, .16, pente) + .15 * L(.09, .16, rb) + .30 * clair * L(.45, .25, pente)) * L(.19, .08, vie) * L(2.2, .8, veg)
        S[GRAVIER] = 1.15 * L(.42, .58, l) * L(.02, -.05, vie) * plat * nu
        S[HERBE] = np.maximum(.9 * L(.22, .36, vie) * nu * plat,                                            # et l'herbe seche des clairieres, au fond des vallons
                              .80 * L(.40, .33, l) * L(-.02, .08, vie) * L(.9, .3, flou(veg, 1.2)) * L(.40, .22, pente) * L(150, 110, fond))
        S[LITIERE] = .30 + .60 * L(1.6, 3.0, flou(veg, 1.2)) + .30 * L(.12, .24, vie)
    else:
        lit = flou(lit_naturel(c), 2.0)
        sous = flou(lire(c, 'pont'), 1.5) * lit
        S[GALETS] = np.maximum(1.3 * lit * L(.36, .55, l) * L(.10, -.02, vie) * L(1.4, .5, veg), 2 * sous)
        S[SABLE] = 1.45 * lit * L(.50, .66, flou(l, 1.5)) * L(.034, .021, flou(grain, 1.5)) * L(.06, -.04, vie) * nu
        S[BOUE] = 1.4 * lit * (1 - L(.45, .62, l)) * L(.13, .20, flou(t['eau'], 1.5)) * nu * L(.5, .25, pente)
        S[CALC] = (.85 * L(.75, 1.15, pente) + .3 * L(.08, .18, rude) * L(.4, .7, pente)) * L(.22, .08, vie) * L(3.5, 1.5, veg)
        S[PIERRIER] = .80 * L(.30, .55, pente) * L(.16, .05, vie) * L(1.6, .7, veg)
        S[LABOUR] = 1.25 * L(.045, .025, flou(rude, 2)) * L(.030, .018, flou(grain, 2)) * L(.12, .07, flou(vie, 2)) * L(.06, .11, flou(rb, 2)) * L(.14, .07, pente) * L(.5, .15, veg)
        S[GRAVIER] = 1.05 * L(.44, .60, l) * L(.02, -.05, vie) * plat * nu * (1 - lit)
        S[TERRE] = .86 * L(.16, .06, vie) * nu * L(.5, .25, pente)
        S[HERBE] = (.50 + .42 * L(.12, .28, vie) + .35 * L(.47, .40, l) * L(-.10, 0, vie) * L(.18, .08, vie)) * nu * L(.75, .45, pente)      # friche seche comprise
        S[LITIERE] = .30 + .80 * arbre
    return S


def natures(c):
    t = traits(c)
    l, rb, vie, veg, pente, rude = (t[k] for k in ('l', 'rb', 'vie', 'veg', 'pente', 'rude'))
    L = lisse
    mou, prof = lire(c, 'mouille'), lire(c, 'profondeur')
    fond = lire(c, 'fond')
    arbre = L(1.1, 2.2, flou(veg, 1.2))
    S = notes(c, t)
    cles = sorted(S)
    n2 = COTE // 2 + 1
    A = np.stack([flou(np.clip(S[k], 0, 2), 1.2)[::2, ::2] for k in cles])
    if os.environ.get('GARDER'):
        np.save(f_travail('essais', '%s-notes.npy' % c), A)
    nat = np.array(cles, np.uint8)[ranger(A, np.where(dehors(c, n2, 2.0), 2.2, .7).astype(np.float32))]
    # labours et sables n'existent qu'en grand
    for k, mini, repli in ((LABOUR, 260, TERRE), (SABLE, 60, GALETS)):
        e, nb = ndimage.label(nat == k)
        q = np.bincount(e.ravel(), minlength=nb + 1) * 4
        q[0] = 1 << 30
        nat[q[e] < mini] = repli
    nat = miettes(nat, 8)
    m2 = mou[::2, ::2]
    # ------------------------------------------------ fond de l'eau et rives
    if c == 'esteron':
        nat[m2] = GALETS
        lac = ndimage.binary_opening(m2, iterations=12)
        nat[lac & (prof[::2, ::2] > 1.0)] = SABLE
        # la graviere decante ses eaux de lavage dans un coin du lac : une vase grise, ni blanche comme les galets, ni ocre comme la terre, que l'infrarouge voit mouillee
        bassin = masque(c, ['surface_hydrographique'], lambda p: p['nature'] == 'Lac', pas=2.0, n=n2)
        vase = bassin & ((flou(rb, 2) > .045) & (flou(l, 2) < .67) & (flou(t['eau'], 2) > .15) & (flou(prof, 2) < .62))[::2, ::2]
        vase = sans_miettes(flou(vase, 1.2) > .5, 30, 30)
        haut_fond = bassin & m2 & ((flou(prof, 1.5) < .62) & (flou(l, 2) > .46))[::2, ::2]                 # et le reste de la meme eau trouble, tant que l'on devine le fond
        nat[sans_miettes(flou(ndimage.binary_dilation(vase, iterations=11, mask=haut_fond | vase), 1.2) > .5, 30, 30)] = BOUE
    else:                                                                 # une mare : deux metres de vase autour, de la terre au fond (pas de vase sous l'eau : le sol y mettrait des ornieres)
        mare = m2 & ~lire(c, 'bassin')[::2, ::2]
        nat[ndimage.binary_dilation(mare, np.ones((3, 3))) & ~m2] = BOUE
        nat[mare] = TERRE
    # ------------------------------------------------ creux fermes ou l'eau stagne : de la boue la ou la photo est sombre et l'infrarouge eteint ; sinon l'herbe y pousse, et le sol reste mouille
    cu = cuvettes(flou(fond, 1.0)[::2, ::2])
    e, nb = ndimage.label(cu > .05)
    haut = ndimage.maximum(cu, e, np.arange(nb + 1))
    haut[0] = 0
    aire = np.bincount(e.ravel(), minlength=nb + 1) * 4
    bas = (cu > np.maximum(haut[e] - .16, .05)) & (aire[e] > 24) & (haut[e] > .08)
    tendre = np.isin(nat, (HERBE, TERRE, LITIERE, LABOUR))
    pl2 = pente[::2, ::2] < .22
    morte = (flou(vie, 2)[::2, ::2] < .07) & (flou(l, 2)[::2, ::2] < .45) & (flou(veg, 2)[::2, ::2] < 1.0)
    morte &= (flou(t['eau'], 2)[::2, ::2] > .05) & (flou(rb, 2)[::2, ::2] > -.10)      # l'infrarouge la voit mouillee (la terre des cours, non), et ce n'est pas l'ombre bleue d'un arbre
    boue = bas & tendre & ((nat != LABOUR) | (haut[e] > .5)) & ~m2 & pl2 & morte & ((aire[e] < 1500) | (haut[e] > .5))      # un creux de dix centimetres dans un champ reste du labour
    boue = flou(boue, .9) > .5
    e2, nb = ndimage.label(boue)
    q = np.bincount(e2.ravel(), minlength=nb + 1) * 4
    q[0] = 0
    boue = (q >= 24)[e2]
    nat[boue & tendre] = BOUE
    e2, nb = ndimage.label(nat == BOUE)                                   # pas de confettis de boue
    q = np.bincount(e2.ravel(), minlength=nb + 1) * 4
    q[0] = 1 << 30
    nat[q[e2] < 30] = TERRE
    if c == 'esteron':
        nat[(q[e2] < 30) & lit_naturel(c)[::2, ::2]] = GALETS
    if c == 'barnabe':                                                    # au bord d'une mare a sec, l'ombre grise des arbres sur un sol plat et lisse n'est pas du rocher
        ombree = np.isin(nat, (CALC, PIERRIER)) & (flou(rude, 2)[::2, ::2] < .075) & pl2 & (haut[e] > .08) & (cu > 0)
        nat[ombree & (ndimage.distance_transform_edt(nat != BOUE) < 6)] = BOUE
        nat = miettes(nat, 8)
    e2, nb = ndimage.label(ndimage.binary_dilation(nat == LABOUR, iterations=2))      # une cour de ferme, le fond d'une mare : de la terre nue, pas des sillons
    q = np.bincount(e2.ravel(), weights=(nat == LABOUR).ravel(), minlength=nb + 1) * 4
    nat[(nat == LABOUR) & (q[e2] < 600)] = TERRE
    if c in ROCHERS:                                                      # les rochers que le modele de l'IGN avait rabotes
        nat[(flou(rendus(c)[::2, ::2] > .2, .8) > .5)[::2, ::2] & ~m2] = CALC if c == 'barnabe' else RHYO
    garder(c, 'nature-nue', nat)                                          # l'etape « fin » en repart
    # ------------------------------------------------ ce que l'on connait exactement
    d, quel = bande_pistes(c, .30, forme=n2, pas=2.0, mini=1.05)          # la voie telle qu'elle est, sans jamais s'interrompre entre deux noeuds
    P = lire_pistes(c)
    np_ = np.array([p['nature'] for p in P] + [0], np.uint8)
    route = np.array([p['nature'] == GOUDRON for p in P] + [False])
    sur = (d < 0) & (quel >= 0)
    nat[sur & ~m2] = np_[quel[sur & ~m2]]
    if c == 'barnabe':                                                    # murets de pierre seche ecroules : une trainee de cailloux
        mu = np.zeros((n2, n2), np.uint8)
        for f in topo(c)['construction_lineaire']:
            if f['properties']['nature'] != 'Pont':
                dessiner(None, [local(c, q) for q in lignes(f['geometry'])], 2.0, 0.0, 1, epais=2, fond=mu)
        nat[(mu > 0) & np.isin(nat, (HERBE, TERRE)) & ~sur] = PIERRIER
    bat = masque(c, ['batiment'], pas=2.0, n=n2)
    nat[bat & ~(sur & route[quel])] = PIERRE
    nat[lire(c, 'bassin')[::2, ::2]] = PIERRE
    garder(c, 'nature', nat)
    # ------------------------------------------------ humidite, a 4 m
    n4 = COTE // 4 + 1
    z4 = flou(fond, 2.5)[::4, ::4]
    dr = ruissellement(flou(z4, 1.2) + np.arange(n4) * 1e-5)
    gz, gx = np.gradient(flou(z4, 1.0), 4.0)
    p4 = np.hypot(gx, gz)
    creux = L(4.6, 8.4, flou(np.log(dr / (p4 + .06)), 1.0))
    pr = np.isfinite(lire(c, 'eau'))
    di, (jj, ii) = ndimage.distance_transform_edt(~mou, return_indices=True) if mou.any() else (np.full((N, N), 99.0), (np.zeros((N, N), int),) * 2)
    au_dessus = fond - np.nan_to_num(lire(c, 'eau'))[jj, ii]
    berge = np.exp(-np.maximum(au_dessus, 0) / .45) * (1 - L(14, 45, di)) if mou.any() else np.zeros((N, N))
    berge = flou(np.where(mou, 1, berge), 1.5)[::4, ::4]
    ombre = L(.05, .60, flou(t['nord'], 3))[::4, ::4]
    couvert = flou(arbre, 4)[::4, ::4]
    hu = {'barnabe': .10, 'esterel': .08, 'esteron': .16}[c] + .42 * creux + .14 * ombre * p4.clip(0, 1) + .16 * couvert
    b4 = flou(nat == BOUE, 1.0)[::2, ::2]
    mouillere = flou((bas & pl2).astype(np.float32), 1.0)[::2, ::2]
    hu = np.maximum(np.maximum(hu, berge), np.maximum(.92 * L(.15, .6, b4), .80 * L(.2, .7, mouillere)))
    roc4 = flou(np.isin(nat, (CALC, RHYO, PIERRIER, GOUDRON, GALETS)), 1.0)[::2, ::2]
    hu = np.where(berge > .4, hu, hu * (1 - .45 * roc4))
    hu = np.clip(flou(hu, 1.6), 0, 1)
    if os.environ.get('GARDER'):
        np.save(f_travail('essais', '%s-hu.npy' % c), hu)
    q = np.array([.06, .20, .35, .51, .68, .85, 1.0], np.float32)                                       # sept degres
    hu = q[ranger(-((hu[None] - q[:, None, None]) * 7) ** 2, np.where(dehors(c, n4, 4.0), 2.0, .6).astype(np.float32))]
    garder(c, 'humide', np.round(hu * 255).astype(np.uint8))
    print(c, 'natures', {i: round(float(q), 3) for i, q in enumerate(np.bincount(nat.ravel(), minlength=14) / nat.size) if q > 0}, 'humidite', np.round(np.quantile(hu, [.05, .5, .95]), 2), flush=True)


def miettes(nat, mini):
    """les taches de moins de « mini » cases prennent la nature qui les entoure le plus"""
    for _ in range(3):
        petit = np.zeros(nat.shape, bool)
        for k in np.unique(nat):
            e, n = ndimage.label(nat == k)
            q = np.bincount(e.ravel(), minlength=n + 1)
            q[0] = 1 << 30
            petit |= q[e] < mini
        if not petit.any():
            break
        cles = np.unique(nat)
        A = np.stack([flou((nat == k) & ~petit, 1.6) for k in cles])
        nat = np.where(petit, cles[A.argmax(0)], nat).astype(np.uint8)
    return nat


# ================================================================== vegetation
"""
Hauteur : le modele laser des hauteurs, au 85e centile de chaque case de 4 m. Essence : les grandes plantes se separent dans l'infrarouge (un resineux y est sombre,
un chene clair), aide par la foret de la BD TOPO ; les petites par la hauteur, l'exposition et l'eau. Les hauteurs sont rangees en une douzaine de paliers.
"""
PALIERS = np.array([0, .5, 1, 1.75, 2.75, 4, 5.5, 7.5, 10, 13, 17, 22], np.float32)
# hauteurs (m) admises pour chaque essence
TAILLES = {1: (1.5, 99), 2: (2.5, 99), 3: (1.5, 99), 4: (1.5, 99), 5: (1.5, 8), 6: (2, 99), 7: (1.5, 99), 8: (.9, 6), 9: (.3, 1.8), 10: (.3, 3), 11: (.3, 4.2), 12: (.3, 1.8), 13: (.9, 5)}


def bruit(n, onde, graine):
    """bruit lisse, moyenne nulle, ecart type 1 ; onde en cases"""
    a = ndimage.gaussian_filter(np.random.default_rng(graine).standard_normal((n, n)), onde, mode='wrap')
    return (a / a.std()).astype(np.float32)


def vegetation(c):
    n4 = COTE // 4 + 1
    mnh = np.clip(hauteurs(c), 0, 34).astype(np.float32)
    if c in ROCHERS:
        ici = slice(2 * MARGE, 2 * MARGE + 2 * COTE + 1)
        mnh[ici, ici][choses(c)] = 0
    k = 2 * MARGE - 4 + 8 * np.arange(n4)                               # cases de 8 x 8 pixels centrees sur le noeud
    v = np.lib.stride_tricks.sliding_window_view(mnh, (8, 8))[np.ix_(k, k)].reshape(n4, n4, 64)
    a = np.partition(v, 54, -1)[..., 54]
    couvert = (v > .3).mean(-1)
    a = np.where(((couvert < .12) & (a < 2)) | lire(c, 'pont')[::4, ::4], 0, a)
    f = lambda x: x[::4, ::4]                                                                          # noqa: E731
    irc = noeuds(cv2.GaussianBlur(np.asarray(image(c, 'irc')), (0, 0), 1.0)).astype(np.float32)
    nir, vie = irc[..., 0] / 255, (irc[..., 0] - irc[..., 1]) / (irc[..., 0] + irc[..., 1] + 8)
    haut = noeuds(mnh) > 3
    q4 = f(flou_dans(vie + .8 * (nir - .4), haut, 3.0))                  # feuillu ou resineux ?
    n_ = f(flou_dans(nir, haut, 3.0))
    fond = lire(c, 'fond')
    gz, gx = np.gradient(flou(fond, 5))
    p4, nord, alt = f(np.hypot(gx, gz)), f(gz), f(fond)
    mou = lire(c, 'mouille')
    dw = f(ndimage.distance_transform_edt(~mou)) if mou.any() else np.full((n4, n4), 999.0)
    hw = alt - (np.nan_to_num(lire(c, 'eau'))[tuple(ndimage.distance_transform_edt(~mou, return_distances=False, return_indices=True))][::4, ::4] if mou.any() else 0)
    hu = lire(c, 'humide') / 255.0
    T = lambda *noms: masque(c, ['zone_de_vegetation'], lambda p: p['nature'] in noms, pas=4.0, n=n4)       # noqa: E731
    resineux, feuillu = T('Forêt fermée de conifères'), T('Forêt fermée de feuillus')
    b1, b2, b3 = bruit(n4, 5, 11), bruit(n4, 9, 12), bruit(n4, 2.2, 13)
    fam = np.zeros((n4, n4), np.uint8)
    grand, moyen, petit = a >= 3.2, (a >= 1.45) & (a < 3.2), (a > 0) & (a < 1.45)
    nat = lire(c, 'nature')[::2, ::2]
    if c == 'barnabe':                                                    # plateau calcaire, 900 a 1 200 m : pins sylvestres, chenes blancs, buis, genets
        pin = q4 + .05 * feuillu - .06 * resineux + .02 * b1 < .315
        fam[grand] = np.where(pin, 1, 4)[grand]
        fam[moyen] = np.where(q4 + .03 * b3 < .30, 1, np.where(b1 > -.1, 11, 4))[moyen]
        fam[petit] = np.where(b2 + .5 * b3 > .55, 10, 11)[petit]
        fam[petit & (nat == HERBE) & (hu > .42)] = 12
        fam[(dw < 14) & (a > 2)] = 7
    elif c == 'esterel':                                                  # porphyre rouge : pins maritimes, chenes verts, grand maquis, cistes
        pin = q4 + .05 * feuillu - .06 * resineux + .02 * b1 < .235
        fam[grand] = np.where(pin, 2, 3)[grand]
        fam[grand & ~pin & (a < 5.2) & (b1 > -.5)] = 8
        fam[grand & (hu > .60) & ~pin & (p4 < .4)] = 7
        fam[moyen] = 8
        fam[petit] = np.where(b2 + .6 * b3 > .8, 10, 9)[petit]
        fam[petit & (nat == HERBE)] = 12
    else:                                                                 # vallee : chenes verts et pins d'Alep, chenes blancs en haut, oliviers, saules et peupliers au bord de l'eau
        pin = q4 + .04 * feuillu - .07 * resineux + .02 * b1 < .235
        blanc = (n_ + .06 * lisse(150, 420, alt) + .05 * lisse(0, .5, nord) + .02 * b1) > .565
        fam[grand] = np.where(pin, 1, np.where(blanc, 4, 3))[grand]
        fam[moyen] = np.where(hu + .06 * b1 > .52, 11, np.where(b1 > .2, 8, 3))[moyen]
        plaine = (alt < 135) & (p4 < .2)                                  # friches du fond de vallee
        fam[petit] = np.where(p4 > .35, np.where(b2 > .3, 10, 9), np.where(nat == HERBE, 12, 10))[petit]
        fam[plaine & moyen] = np.where(b1 > .3, 7, 10)[plaine & moyen]
        fam[plaine & petit] = np.where(b2 > .8, 10, 12)[plaine & petit]
        verger = T('Verger') & (p4 < .5)
        fam[verger & (a >= 1.45) & (a < 7)] = 5
        rive = (dw < 75) & (hw < 4.5) & (alt < 135)
        fam[rive & (a >= 2.2) & ~(pin & (hw > 2.5))] = 7
        fam[rive & (a > 0) & (a < 2.2)] = np.where(b3 > .2, 10, 7)[rive & (a > 0) & (a < 2.2)]
        a = np.where(rive & (fam == 7) & (a < 2.2), np.maximum(a, 1.6), a)
        roseau = (dw < 16) & (hw < 1.3) & (a > .8) & (a < 4.5) & (b1 > -.2)
        fam[roseau] = 13
    # rien sur les pistes, l'eau, les batiments, les champs
    d, _ = bande_pistes(c, 0.0, forme=n4, pas=4.0)
    bat = f(ndimage.distance_transform_edt(~masque(c, ['batiment'])))
    libre = (d > 1.3) & (dw > 1.5) & (bat > 2.5) & (nat != LABOUR) & (nat != GOUDRON)
    a = np.where(libre, a, 0).astype(np.float32)
    # une plante basse isolee ne se verrait pas : on ne garde que les groupes
    a[(a > 0) & (a < 1) & (flou(a > 0, 1.0) < .22)] = 0
    loin = dehors(c, n4, 4.0)
    m = PALIERS[ranger(-np.log((a[None] + .6) / (PALIERS[:, None, None] + .6)) ** 2, np.where(loin, 1.6, .7).astype(np.float32))]
    m[~libre] = 0
    # essences : des peuplements plutot que du poivre et sel, et jamais une plante plus haute que nature
    cles = [k for k in np.unique(fam) if k]
    B = [np.where(m == 0, 9, -9)]
    for k in cles:
        b, h_ = TAILLES[k]
        B.append(np.where((m >= b) & (m <= h_), flou_dans(fam == k, fam > 0, .8), -5))
    fam = np.array([0] + cles, np.uint8)[ranger(np.stack(B).astype(np.float32), np.where(loin, 3.0, 1.2).astype(np.float32))]
    fam[m == 0] = 0
    garder(c, 'arbres', np.round(m / .125).astype(np.uint8))
    garder(c, 'famille', fam)
    q = np.bincount(fam.ravel(), minlength=14) / fam.size
    k = a > 2
    print(c, 'vegetation', {i: round(float(x), 3) for i, x in enumerate(q) if x > 0}, 'hauteur', np.quantile(m[m > 0], [.1, .5, .9]), 'ecart au releve (arbres)',
          round(float(np.median(np.abs(m[k] / a[k] - 1))), 2), flush=True)


# ================================================================== relief
"""
Le long des routes et des pistes, le sol nu garde ce que le laser a vu sans le comprendre : la saignee d'un ponceau, dont le tablier etait trop etroit pour lui, et quelques
marches la ou l'axe mord un talus. On ne touche qu'a ces endroits-la, et l'on dit combien : un creux court et raide est comble jusqu'a la corde, avec un talus de trois
metres ; ailleurs le profil est ramene, au plus pres du releve, a une pente que l'on monte. Rien sous l'eau, rien sur les sentiers, qui se franchissent tels qu'ils sont.
"""
PENTE_VOIE = {GOUDRON: (.30, .26), GRAVIER: (.38, .32), TERRE: (.41, .40)}           # au plus : pente en long, devers


def sur_noeuds(h, p, pas=1.0):
    """h (noeuds tous les « pas » metres) aux points p (..., x z)"""
    q = np.asarray(p, np.float32).reshape(len(p), -1, 2) / np.float32(pas)
    return cv2.remap(h, q[..., 0], q[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).reshape(np.shape(p)[:-1])


def verser(h, q, n, w, F, e, plus, talus, pris, pas):
    """ajoute au relief la surface F (une ligne tous les 50 cm le long de la voie, une colonne par ecart e) : entiere jusqu'a « plus » metres du bord, puis fondue sur « talus » metres ;
    jamais sur une voie plus importante, deja reglee (« pris »)"""
    g, _ = ndimage.label(ndimage.binary_dilation(np.abs(F).max(1) > .003, iterations=6))
    for z, in ndimage.find_objects(g):
        z = slice(max(0, z.start - 2), min(len(q), z.stop + 2))
        Q, M, L, G = q[z], n[z], w[z] / 2 + plus, F[z]
        r = L.max() + talus + 1.5
        a, b = np.clip(np.floor((Q.min(0) - r) / pas), 0, COTE / pas).astype(int), np.clip(np.ceil((Q.max(0) + r) / pas), 0, COTE / pas).astype(int) + 1
        Z, X = np.mgrid[a[1]:b[1], a[0]:b[0]]
        v = np.stack([X.ravel(), Z.ravel()], 1) * float(pas)
        d, i = cKDTree(Q).query(v, distance_upper_bound=r)
        k = np.where(np.isfinite(d))[0]
        i, d = i[k], v[k] - Q[i[k]]
        t, s = (d * M[i]).sum(1), d[:, 0] * M[i, 1] - d[:, 1] * M[i, 0]
        f = ndimage.map_coordinates(G, [i + s / .5, (np.clip(t, -L[i], L[i]) - e[0]) / .5], order=1, mode='nearest')
        f = np.where(np.abs(s) < .8, f * (1 - lisse(0, talus, np.abs(t) - L[i])), 0)
        f *= 1 - np.clip(1.6 * flou(pris[a[1]:b[1], a[0]:b[0]].astype(np.float32), .8 / pas), 0, 1).ravel()[k]
        h[Z.ravel()[k], X.ravel()[k]] += f.astype(np.float32)


def borner_pente(z, pas, tenu):
    """le profil le plus proche de z dont la pente ne depasse pas « pas » par echantillon ; les points tenus ne bougent pas"""
    def enveloppe(v, sens):
        v = v.copy()
        for i in range(1, len(v)):
            v[i] = sens(v[i], v[i - 1] + (pas if sens is min else -pas))
        for i in range(len(v) - 2, -1, -1):
            v[i] = sens(v[i], v[i + 1] + (pas if sens is min else -pas))
        return v
    r = (enveloppe(z, min) + enveloppe(z, max)) / 2
    if tenu.any():
        r = np.minimum(np.maximum(r, enveloppe(np.where(tenu, z, -1e9), max)), enveloppe(np.where(tenu, z, 1e9), min))
    return r


def trou(z, a, b, n=6):
    """de combien une roue doit remonter, entre les points a et b du profil z, pour ressortir du creux (au plus facile des deux cotes) : une marche, un talus que l'on descend, le bas
    d'une cote donnent zero ; seul un vrai trou, avec deux bords, compte"""
    m = a + int(z[a:b].argmin())
    return float(min(z[max(0, a - n):m + 1].max(), z[m:b + n].max()) - z[m])


def passages(c, h, pas=1.0):
    """ponceaux combles et marches adoucies le long des voies (voir plus haut) ; h : noeuds tous les « pas » metres"""
    h, mou, pris = h.copy(), lire(c, 'mouille').astype(np.float32), np.zeros(h.shape, np.uint8)
    dans = dessiner((N, N), [contour(c)], 1.0, plein=True) > 0
    total = np.zeros(4)
    for num, p in enumerate(lire_pistes(c)):
        P, W = np.array(p['pts']), np.array(p['larg'])
        if p['genre'] == 'Sentier' or len(P) < 3:
            continue
        q = reechantillonner(P, .5)
        w = np.interp(np.linspace(0, 1, len(q)), abscisses(P) / abscisses(P)[-1], W)
        n = normales(q, 4.0)
        E = int(math.ceil(w.max() + 2))
        e = np.arange(-E, E + 1) * .5
        grille = q[:, None] + n[:, None] * e[None, :, None]
        roue = np.abs(e)[None] <= w[:, None] / 2
        sec = sur_noeuds(mou, q) < .05
        along, travers = PENTE_VOIE[GOUDRON if p['nature'] == GOUDRON else GRAVIER if p['genre'] == 'Route empierrée' else TERRE]
        # ponceaux : la corde tendue au-dessus des creux de moins de douze metres
        z = sur_noeuds(h, grille, pas)
        K = 24
        bord = np.pad(z, ((K, K), (0, 0)), mode='edge')
        corde = z.copy()
        for a in range(1, K):
            for b in range(1, K - a + 1):
                np.maximum(corde, (bord[K - a:K - a + len(z)] * b + bord[K + b:K + b + len(z)] * a) / (a + b), out=corde)
        creux = corde - z
        coeur = np.abs(e)[None] <= w[:, None] / 2 - .4
        prof = np.where(coeur, creux, 0).max(1)
        raide = np.where(coeur, np.pad(np.abs(creux[4:] - creux[:-4]) / 2, ((2, 2), (0, 0))) if len(z) > 4 else 0, 0).max(1)      # par rapport a la corde : le creux d'une cote reguliere n'en est pas un
        F = np.zeros_like(z)
        for o, in ndimage.find_objects(ndimage.label(prof > .12)[0]):
            if prof[o].max() > .30 and raide[o].max() > (.17 if p['nature'] == GOUDRON else .28) and sec[o].all() \
                    and max(trou(z[:, k], o.start, o.stop) for k in np.where(np.abs(e) <= w[o].min() / 2 - .4)[0]) > max(.25, .3 * prof[o].max()):
                s = np.arange(max(0, o.start - 6), min(len(z), o.stop + 6))
                f = np.clip(1 - np.maximum(o.start - s, s - o.stop + 1) / 6, 0, 1)                      # et trois metres de raccord a chaque bout
                F[s] = np.maximum(F[s], creux[s] * f[:, None])
                i = o.start + int(prof[o].argmax())
                if dans[int(q[i, 1]), int(q[i, 0])]:
                    print(c, '   ponceau comble : %s (%d, %d), %.1f m sur %d m' % (p['nom'] or '#%d' % num, *q[i], prof[o].max(), (o.stop - o.start) / 2), flush=True)
                total[0] += 1
        if F.any():
            verser(h, q, n, w, F, e, 1.0, 3.0, pris, pas)
        tenu = (sur_noeuds(pris.astype(np.float32), q, pas) > .5) | ~sec

        def tailler(dire=False):
            """la chaussee a vraiment sa largeur : le pied du talus qui la mord est taille, le bord qui s'ecroule est remblaye, a un quart de metre pres au bord ; l'assise se regle sur
            le milieu, que le laser voit bien, et sur le moins penche de deux avis"""
            x, z = np.abs(e)[None] * 2 / w[:, None], sur_noeuds(h, grille, pas)
            z0 = ndimage.gaussian_filter1d(np.where(np.abs(e) < .8, z, 0).sum(1) / (np.abs(e) < .8).sum(), 1.0, mode='nearest')
            avis = [ndimage.gaussian_filter1d(np.where(m, (z - z0[:, None]) * e[None], 0).sum(1) / np.where(m, e[None] ** 2, 0).sum(1), 2.0, mode='nearest')
                    for m in (np.broadcast_to(np.abs(e)[None] < .8, z.shape), (x <= .6) | (np.abs(e)[None] < .8))]
            q0 = np.where(np.abs(avis[0]) < np.abs(avis[1]), *avis)
            plan = z0[:, None] + np.clip(q0, -travers, travers)[:, None] * e[None]
            jeu = (.03 if p['nature'] == GOUDRON else .08) + .17 * x ** 2
            F = np.where(x <= 1.15, np.clip(z, plan - jeu, plan + jeu) - z, 0)
            k = np.clip(np.arange(len(e))[None], *(np.round(v[:, None]).astype(int) for v in (E - w, E + w)))             # au-dela du bord : la valeur du bord
            F = ndimage.gaussian_filter1d(np.clip(np.take_along_axis(F, k, 1), -2, 2), 1.5, axis=0, mode='nearest') * ~tenu[:, None]
            D = np.abs(np.where(roue, F, 0)).max(1)
            if dire:
                total[3] += (D > .05).sum() / 2
                if dans[q[:, 1].astype(int), q[:, 0].astype(int)].any() and D.max() > .6:
                    i = int(D.argmax())
                    print(c, '   talus taille : %s (%d, %d), %.1f m' % (p['nom'] or '#%d' % num, *q[i], D[i]), flush=True)
            if (D > .02).any():
                verser(h, q, n, w, F, e, 0.0, 1.5, pris, pas)
        tailler(True)
        tailler()
        # marches : pente en long, puis devers ; deux fois, car l'un derange un peu l'autre
        for tour in (0, 1, 2, 3):
            z = sur_noeuds(h, grille, pas)
            if tour % 2 == 0:
                F = np.stack([borner_pente(v, along * .5, tenu) - v for v in z.T], 1)                     # chaque ligne de roue pour elle-meme
                k = np.clip(np.arange(len(e))[None], *(np.round(x[:, None]).astype(int) for x in (E - np.maximum(w - .8, .6), E + np.maximum(w - .8, .6))))
                F = ndimage.gaussian_filter(np.take_along_axis(F, k, 1), (1.0, .7), mode='nearest') * ~tenu[:, None]
                D = F[np.arange(len(F)), np.abs(np.where(roue, F, 0)).argmax(1)]
            else:
                R = np.where(roue, e[None] ** 2, 0).sum(1)
                k = ndimage.gaussian_filter1d(np.where(roue, z * e[None], 0).sum(1) / np.maximum(R, .5), 1.5)
                D = (np.clip(k, -travers, travers) - k) * ~tenu
                F = np.clip(D[:, None] * np.clip(e[None], -w[:, None] / 2, w[:, None] / 2), -.45, .45)
                D = np.abs(F).max(1)
            F = np.where(np.abs(F) > .01, F, 0)
            g, nb = ndimage.label(np.abs(D) > .05)
            for o, in ndimage.find_objects(g):
                i = o.start + int(np.abs(D[o]).argmax())
                if np.abs(D[o]).max() > .25 and dans[int(q[i, 1]), int(q[i, 0])]:
                    print(c, '   %s : %s (%d, %d), %+.2f m sur %d m' % (('marche adoucie', 'devers redresse')[tour % 2], p['nom'] or '#%d' % num, *q[i], D[i], (o.stop - o.start) / 2), flush=True)
            total[1 + tour % 2] += (np.abs(D) > .05).sum() / 2 * (tour < 2)
            if F.any():
                verser(h, q, n, w, F, e, .5, 2.5, pris, pas)
        tailler()
        for a, b, u in zip(P[:-1], P[1:], W):
            dessiner(None, [np.array([a, b])], pas, 0.0, 1, epais=u + 1, fond=pris)
    # la rive reste au-dessus de l'eau : les noeuds du metre d'abord ; ceux d'entre deux suivent leurs voisins, sans marche au bord du lit
    e, u = np.where(mou == 0, lire(c, 'eau'), np.nan), int(round(1 / pas))
    b = np.nan_to_num(np.maximum(e + .05 - h[::u, ::u], 0))
    if u == 2:
        e, b = doubler(e), doubler(b)
    h += b
    k = np.isfinite(e)
    h[k] = np.maximum(h[k], e[k] + .05)
    print(c, 'passages :', int(total[0]), 'ponceaux ; adouci sur', int(total[1]), 'm, devers redresse sur', int(total[2]), 'm, bords tailles sur', int(total[3]), 'm', flush=True)
    return h


def base_du_metre(h, voie):
    """la base, tiree du relief a 50 cm et adoucie a son pas (elle doit tenir seule). La haute finesse ne corrige pas plus de 1,27 m : au pied et au bord des falaises, la base se rapproche
    du relief jusqu'a ce que sa prevision n'en soit plus qu'a un metre ; jamais sur une voie, ou elle doit rester plate"""
    b = cv2.sepFilter2D(h, -1, TIERS, TIERS, borderType=cv2.BORDER_REPLICATE)[::2, ::2].copy()
    k = np.float32([-1, 0, 9, 16, 9, 0, -1]) / 16                                   # la transposee de « monter »
    loin = cv2.dilate((np.abs(h - monter(b)) > 1).astype(np.uint8), np.ones((9, 9), np.uint8))
    for s in ndimage.find_objects(ndimage.label(loin)[0]):
        s = tuple(slice(max(0, q.start // 2 - 8), min(N, q.stop // 2 + 9)) for q in s)
        g, avant = h[s[0].start * 2:s[0].stop * 2 - 1, s[1].start * 2:s[1].stop * 2 - 1], b[s].copy()
        w, libre = avant.copy(), ~voie[s][4:-4, 4:-4]
        for _ in range(600):
            e = g - monter(w)
            e -= np.clip(e, -1, 1)
            e[:3] = e[-3:] = e[:, :3] = e[:, -3:] = 0
            if not e.any():
                break
            p = w.copy()
            p[4:-4, 4:-4] += .25 * cv2.sepFilter2D(e, -1, k, k)[::2, ::2][4:-4, 4:-4] * libre
            w, avant = p + .8 * (p - avant), p
        b[s] = avant
    return b


def relief(c):
    """le releve et le lit creuse sous l'eau (etape « eau »), les passages des voies, les rochers rendus, a 50 cm (relief50) ; la base au metre (relief), dont la haute finesse corrige chaque
    noeud ; classes de finesse par cases de 16 m : 0 la ou l'on roule surement, 3 la ou l'on ne va pas"""
    h = sol_50(c) + monter(lire(c, 'fond') - sol_nu(c))
    h = garder(c, 'relief50', passages(c, h, .5) + rendus(c))
    h = garder(c, 'relief', base_du_metre(h, bande_pistes(c, 0.0)[0] < .5))
    nc = COTE // 16 + 1
    with open(f_travail('%s-lieux.json' % c), encoding='utf8') as f:
        L = json.load(f)
    x0, z0 = CARTES[c]['x0'], CARTES[c]['z0']
    dans = dessiner((N, N), [np.array(L['limite']) - [x0, z0]], 1.0, plein=True) > 0
    d, _ = bande_pistes(c, 0.0)
    mou = lire(c, 'mouille')
    gz, gx = np.gradient(flou(h, 3))
    pente = np.hypot(gx, gz)
    arbres = np.kron(lire(c, 'arbres'), np.ones((4, 4), np.uint8))[:N, :N] * .125
    case = lambda a, f: np.stack([[f(a[j * 16:j * 16 + 16, i * 16:i * 16 + 16]) for i in range(nc)] for j in range(nc)])     # noqa: E731
    piste = case(d, np.min) < 2.0
    eau_ = case(ndimage.binary_dilation(mou, iterations=5) if mou.any() else mou, np.max) > 0
    raide, foret, dd = case(pente, np.mean), case(arbres > 2.4, np.mean), case(dans, np.mean)
    cl = np.where(raide < .55, 1, 2)
    cl = np.where((foret > .55) & (raide > .20), 2, cl)
    cl = np.where((foret > .55) & (raide > .55), 3, cl)
    cl = np.where(piste | eau_, 0, cl)
    for k in L['departs']:
        i, j = int((k['x'] - x0) // 16), int((k['z'] - z0) // 16)
        cl[max(0, j - 2):j + 3, max(0, i - 2):i + 3] = 0
    cl = np.where(dd < .02, 3, cl).astype(np.uint8)
    # pas de confettis : une case isolee suit ses voisines quand elles sont plus fines
    fin = cv2.erode(cl, np.ones((3, 3), np.uint8))
    cl = np.where((cl == 1) & (cv2.blur((cl == 0).astype(np.float32), (3, 3)) > .6), fin, cl).astype(np.uint8)
    garder(c, 'classes', cl)
    print(c, 'classes', np.round(np.bincount(cl.ravel(), minlength=4) / cl.size, 3), flush=True)


# ================================================================== photo
def etalonner(a):
    """la meme mise en couleurs que les tuiles du socle (outils/cote-azur/fabriquer.py)"""
    f = a.astype('f4') / 255
    f = np.clip((f - np.array([.035, .045, .070], 'f4')) / np.array([.93, .93, .90], 'f4'), 0, 1) ** .76
    g = f @ np.array([.30, .59, .11], 'f4')
    return np.clip(g[..., None] + (f - g[..., None]) * 1.34, 0, 1)


def socle(c, n):
    """la photo du socle commun sur le carre, n x n : tuiles de 8 192 m, 4 pixels de marge (outils/cote-azur)"""
    from PIL import Image
    x0, z0 = CARTES[c]['x0'], CARTES[c]['z0']
    p = (np.arange(n) + .5) * COTE / n
    out = np.zeros((n, n, 3), np.float32)
    d = os.path.join(RACINE, 'data', 'cote-azur', 'sol', 'hd')
    X, Z = x0 + p + 28672, z0 + p + 20480
    for r in np.unique(Z // 8192).astype(int):
        for k in np.unique(X // 8192).astype(int):
            t = np.asarray(Image.open(os.path.join(d, '%d_%d.webp' % (k, r))).convert('RGB')).astype(np.float32) / 255
            j, i = np.where(Z // 8192 == r)[0], np.where(X // 8192 == k)[0]
            m = 4
            u = m + (X[i] - k * 8192) / 8192 * (t.shape[1] - 2 * m) - .5
            v = m + (Z[j] - r * 8192) / 8192 * (t.shape[0] - 2 * m) - .5
            U, V = np.meshgrid(u.astype(np.float32), v.astype(np.float32))
            out[np.ix_(j, i)] = cv2.remap(t, U, V, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return out


# coutures droites de la mosaique de l'IGN, encore visibles : axe, position, debut, fin (metres depuis le coin)
COUTURES = {'esterel': [('x', 367.5, 0, 560), ('z', 1583.5, 0, 1366), ('x', 1366, 1583.5, 2560)]}


def fondre(f, c):
    """le saut de ton de part et d'autre d'une couture, etale sur une centaine de metres"""
    n = f.shape[0]
    p = n / COTE
    for axe, u, a, b in COUTURES.get(c, []):
        g = f if axe == 'x' else f.transpose(1, 0, 2)                      # la couture devient une colonne
        k, i, j, w = int(round(u * p)), int(a * p), int(b * p), int(12 * p)
        s = np.median(g[i:j, k + 2:k + 2 + w], 1) - np.median(g[i:j, k - 2 - w:k - 2], 1)
        s = ndimage.gaussian_filter1d(s, 24 * p, axis=0, mode='nearest')
        t = np.arange(j - i) / p
        s *= ((1 if a == 0 else lisse(0, 50, t)) * (1 if b == COTE else lisse(0, 50, t[::-1])))[:, None]
        d = (np.arange(n) + .5 - k) / p
        g[i:j] += s[:, None] * (np.where(d < 0, .5, -.5) * np.exp(-np.abs(d) / 70))[None, :, None]
    return f


def sans_ponts(a, c):
    """le jeu n'a pas de tablier : la ou la photo montre un pont, on remet le lit de la riviere (teinte des bords, grain pris 40 m en amont)"""
    n = a.shape[0]
    m = lire(c, 'pont') & (np.kron(lire(c, 'nature') == GALETS, np.ones((2, 2), bool))[:N, :N] | lire(c, 'mouille'))
    if not m.any():
        return a
    m = cv2.resize(ndimage.binary_dilation(m, iterations=3)[:COTE, :COTE].astype(np.uint8), (n, n), interpolation=cv2.INTER_NEAREST)
    b = cv2.inpaint(a, m, 6, cv2.INPAINT_TELEA).astype(np.float32)
    g = a.astype(np.float32) - flou(a.astype(np.float32), 3)
    g = np.roll(g, (int(31 * n / COTE), int(25 * n / COTE)), (0, 1)) * (1 - np.roll(m, (int(31 * n / COTE), int(25 * n / COTE)), (0, 1)))[..., None]
    w = flou(m.astype(np.float32), 1.0)[..., None]
    return np.clip(a * (1 - w) + (flou(b, 1.0) + g) * w, 0, 255).astype(np.uint8)


def photo(c):
    """au bord du carre : la teinte exacte du socle ; vers l'interieur, des ombres un peu relevees"""
    n = 2048
    a = np.asarray(image(c, 'ortho'))[2 * MARGE:2 * (MARGE + COTE), 2 * MARGE:2 * (MARGE + COTE)]
    f = fondre(etalonner(sans_ponts(cv2.resize(a, (n, n), interpolation=cv2.INTER_AREA), c)), c)
    T = socle(c, n)
    p = np.arange(n) + .5
    b = np.minimum(np.minimum(p, n - p)[:, None], np.minimum(p, n - p)[None]) * COTE / n
    s = 26.0
    ecart = flou(T, s) - flou(f, s)
    print(c, 'photo : ecart moyen au socle, au bord', np.round(np.abs(ecart[b < 20]).mean(0), 3), flush=True)
    f = f + ecart * (1 - lisse(20, 260, b))[..., None]
    g = np.clip(f @ np.array([.30, .59, .11], 'f4'), .004, 1)
    bas = flou(g, 5.0)
    gain = (np.clip(bas, .05, 1) / .40) ** -.20
    gain = np.where(bas < .40, gain, 1 + (gain - 1) * .35)
    f = f * (1 + (gain - 1) * lisse(0, 200, b))[..., None]
    garder(c, 'photo', (np.clip(f, 0, 1) * 255 + .5).astype(np.uint8))


# ================================================================== roche a nu
ROCHE = {'barnabe': (72, 128), 'esterel': (48, 84), 'esteron': (80, 140)}      # clarte de la photo ou la roche commence et finit de se voir : calcaire blanc, rhyolite sombre


def affleure(c):
    """autour des natures 0, 1 et 2, un noeud tous les 8 m : part de roche nue (photo claire la ou l'infrarouge ne montre pas de vert) et part de verdure (infrarouge), en neuf paliers ;
    zero et zero a l'ombre et ailleurs : pas de mesure. Le sol du jeu en tire la densite des dalles et ce qui pousse entre elles"""
    lum = np.asarray(image(c, 'ortho'))[..., :3].astype(np.float32).mean(2)
    q = cv2.GaussianBlur(np.asarray(image(c, 'irc')).astype(np.float32), (0, 0), 1.0)
    vie = (q[..., 0] - q[..., 1]) / (q[..., 0] + q[..., 1] + 8)
    a, b = ROCHE[c]
    if c == 'esterel':                                                          # la rhyolite est sombre : son ombre compte pour un quart
        nue = (1 - lisse(.02, .16, vie)) * np.clip((lum - a) / (b - a), .25, 1)
    else:
        nue = np.clip((lum - a) / (b - a), 0, 1) * (1 - lisse(.08, .22, vie))
    utile = cv2.dilate(np.isin(lire(c, 'nature'), (CALC, RHYO, PIERRIER)).astype(np.uint8), np.ones((5, 5), np.uint8))[::2, ::2] > 0
    o, P = 2 * MARGE, []
    for x in (nue, lisse(.06, .24, vie)):
        x = cv2.GaussianBlur(cv2.boxFilter(x.astype(np.float32), -1, (9, 9)), (0, 0), 2.0)[o:o + 2 * COTE + 1:8, o:o + 2 * COTE + 1:8]
        P.append(np.where(utile, cv2.GaussianBlur(x, (0, 0), 1.0), 0)[::2, ::2])
    P = np.round(np.round(np.stack(P) * 8) / 8 * 255).astype(np.uint8)
    garder(c, 'affleure', P)
    print(c, 'roche a nu', '%.0f %% du carre mesure, roche %.0f %%, verdure %.0f %% en moyenne' % (100 * P.any(0).mean(), *(100 * p[P.any(0)].mean() / 255 for p in P)), flush=True)


# ================================================================== murs
def murs(c):
    """les boites, posees sur le relief : d'abord celles que le decor commun dessine, avec sa propre assise (« pose » de js/sim/decor.js), puis les autres"""
    B, caches = boites(c)
    h = lire(c, 'relief')
    out = []
    for b in B:
        p = np.clip(np.round(np.concatenate([b[None, :2], coins(b)])), 0, COTE).astype(int)
        y, ht = h[p[:, 1], p[:, 0]], b[5]
        if b[7] == 0:
            H = min(255, max(5, round(max(ht, y.max() - y[0] + 2.6) * 2)))
            haut = max(0, y[0] - min(4, (y[0] - y.min()) * .5)) + H / 2
        else:
            haut = max(y[0] + ht, y.max() + 1.6)
        out.append((*b[:5], max(0, y.min() - .5), haut))
    garder(c, 'murs', np.array(out, float).reshape(-1, 7))
    print(c, 'murs', len(out), 'dont', int((B[:, 7] == 0).sum()), 'du decor commun ;', len(caches), 'boites du decor a cacher', flush=True)


# ================================================================== haute finesse : natures a 1 m
"""
A un metre, chaque dalle blanche du lapiaz est de la roche, et l'herbe ou la terre sont entre elles : c'est la photo a 20 cm qui le dit, pixel par pixel. Le reste vient des memes notes que la
carte a 2 m, moins lissees, et tenues par elle ; les voies, les murs, l'eau sont redessines exactement.
"""
# le sol nu clair : clarte (0 a 255) ou il commence et ou il s'affirme, indice de vegetation ou il s'efface. A Saint-Barnabe c'est le calcaire (l'ocre d'une piste n'en est pas) ; dans
# l'Esterel, tout ce qui perce entre les buissons : barres, eboulis, sentes
DALLES = {'barnabe': (105, 135, .12, .03), 'esterel': (72, 98, .15, .05)}


def dalles(c):
    """dans le metre carre qui entoure chaque noeud, compte sur la photo a 20 cm : part de sol nu clair, puis, de ce qui n'en est pas, l'indice de vegetation, la clarte et la teinte (log rouge / bleu)"""
    vraie, infra = Photo20(c, 'rvb', 5, True), Photo20(c, 'irc', 5, True)
    k = np.float32([.5, 1, 1, 1, 1, .5]) / 5                                                            # un metre, centre sur le noeud, qui tombe entre deux pixels
    out = np.zeros((4, N, N), np.float32)
    for a in range(0, COTE, 256):
        u, v = max(0, 5 * a - 3), min(5 * COTE, 5 * a + 1283)
        o, i = (p.fenetre(0, 5 * COTE, u, v).astype(np.float32) for p in (vraie, infra))
        l, g, r = o.mean(-1), (i[..., 0] - i[..., 1]) / (i[..., 0] + i[..., 1] + 8), np.log((o[..., 0] + 12) / (o[..., 2] + 12))
        f = lisse(*DALLES[c][:2], l) * lisse(*DALLES[c][2:], g)
        if c == 'barnabe':
            f = f * (1 - lisse(.2, .32, r))
        h, n0, b = 5 * a - u, 3 if u == 0 else 0, min(a + 256, COTE) + (a + 256 >= COTE)
        for q, w in enumerate((f, g * (1 - f), l * (1 - f), r * (1 - f))):
            w = cv2.sepFilter2D(np.pad(w.astype(np.float32), ((n0, 3), (3, 3)), mode='edge'), -1, k, k, anchor=(3, 3))
            out[q, a:b] = w[h + n0:h + n0 + 5 * (b - a):5, 3:3 + 5 * N:5][:b - a]
    out[1:] /= np.maximum(1 - out[0], .05)
    return out


def doubler(a):
    """grille de n noeuds -> 2 n - 1 (interpolation droite)"""
    a = np.asarray(a, np.float32)
    b = np.empty((2 * a.shape[0] - 1, 2 * a.shape[1] - 1), np.float32)
    b[::2, ::2] = a
    b[1::2, ::2] = (a[1:] + a[:-1]) / 2
    b[:, 1::2] = (b[:, :-2:2] + b[:, 2::2]) / 2
    return b


def natures_fines(c):
    """natures a 1 m, gardees dans <carte>-nature1.npy (voir plus haut)"""
    t = traits(c)
    S = notes(c, t)
    gros = lire(c, 'nature-nue')
    mou, bat = lire(c, 'mouille'), masque(c, ['batiment'])
    grands = [k for k in (LABOUR, SABLE, BOUE) if (gros == k).any()]                                       # ceux-la n'existent qu'en grand : la carte a 2 m les connait
    cles = np.array([k for k in sorted(set(S) | set(np.unique(gros).tolist())) if k not in grands and k != PIERRE], np.uint8)
    tenue = np.stack([flou(doubler(gros == k), .7) for k in cles])
    A = np.stack([flou(np.clip(S[k], 0, 2), .55) if k in S else np.zeros((N, N), np.float32) for k in cles]) + .35 * tenue
    R = rendus(c)[::2, ::2] > .15
    rang = lambda n: int(np.where(cles == n)[0][0])                                                         # noqa: E731
    if c == 'barnabe':
        i = rang(CALC)
        f, v, l, r = dalles(c)
        f = np.maximum(f, .95 * R)
        garder(c, 'dalles', np.round(f * 255).astype(np.uint8))
        # entre les dalles : de la terre la ou rien ne verdit et ou le sol est brun, sans prendre l'ombre d'un arbre pour de la terre
        w = (1 - f) ** 2 + 1e-3
        v, l, r = (flou(a * w, 1.0) / flou(w, 1.0) for a in (v, l, r))
        terre = np.minimum(lisse(.06, -.01, v) + lisse(.1, .2, r) * lisse(.12, .05, v), 1) * lisse(56, 68, l)
        h, g = rang(HERBE), rang(TERRE)
        A[g] = np.where(A[h] > .15, np.maximum(A[g], A[h] + .9 * (terre - .55)), A[g])
        autre = np.delete(A, i, 0).max(0)
        A[i] = autre + 1.7 * (f - .55) + .27 * tenue[i]                    # dans le lapiaz, une dalle qui tient deux cinquiemes du metre carre ; ailleurs, plus de la moitie
    elif c == 'esterel':
        # ce qui se voit nu et clair n'est pas de la litiere : de la roche sur les barres et les pentes raides, de l'eboulis sur les autres, de la terre a plat
        f = dalles(c)[0]
        garder(c, 'dalles', np.round(f * 255).astype(np.uint8))
        clair, p = lisse(.35, .65, f), t['pente']
        A[rang(RHYO)] = np.maximum(A[rang(RHYO)], clair * (.75 * lisse(.42, .62, p) + .5 * lisse(.07, .13, t['rude']) + .6 * tenue[rang(RHYO)])) + 1.5 * R
        A[rang(PIERRIER)] = np.maximum(A[rang(PIERRIER)], clair * (.25 + .5 * lisse(.16, .30, p) + .2 * tenue[rang(PIERRIER)]))
        A[rang(TERRE)] = np.maximum(A[rang(TERRE)], clair * (.75 * lisse(.26, .14, p) + .2 * tenue[rang(TERRE)]))
        A[rang(LITIERE)] *= 1 - .75 * lisse(.42, .68, f)
    loin = dehors(c, N, 1.0)
    nat = cles[ranger(A, np.where(loin, 2.0, .42).astype(np.float32))]
    for k in grands:
        nat[(flou(doubler(gros == k), .8) > .5) & ~R] = k
    nat = miettes(nat, 3 if c == 'barnabe' else 5)
    nat = np.where(loin, miettes(nat, 12), nat)
    # l'eau, les murets, les batiments, les voies : au metre pres
    sous = np.kron(gros, np.ones((2, 2), np.uint8))[:N, :N]
    fonds = (GALETS, SABLE, BOUE) if c == 'esteron' else (TERRE, BOUE)
    nat[mou] = np.where(np.isin(sous, fonds), sous, fonds[0])[mou]
    d, quel = bande_pistes(c, 0.0, mini=.75)
    P = lire_pistes(c)
    np_ = np.array([p['nature'] for p in P] + [0], np.uint8)
    sur = (d <= 0) & (quel >= 0)
    if c == 'barnabe':
        mu = np.zeros((N, N), np.uint8)
        for q in topo(c)['construction_lineaire']:
            if q['properties']['nature'] != 'Pont':
                dessiner(None, [local(c, g) for g in lignes(q['geometry'])], 1.0, 0.0, 1, epais=1.6, fond=mu)
        nat[(mu > 0) & np.isin(nat, (HERBE, TERRE)) & ~sur] = PIERRIER
    nat[(bat | lire(c, 'bassin')) & ~(sur & (np_[quel] == GOUDRON))] = PIERRE
    nat[sur & ~mou] = np_[quel[sur & ~mou]]
    garder(c, 'nature1', nat)
    ici = ~loin
    print(c, 'natures a 1 m', {i: round(float(q), 3) for i, q in enumerate(np.bincount(nat[ici], minlength=14) / ici.sum()) if q > 0},
          'comme la carte a 2 m sur', round(float((nat[::2, ::2] == lire(c, 'nature'))[ici[::2, ::2]].mean()), 3), flush=True)


# ================================================================== lieux, departs, limite
"""
Noms de la BD TOPO, choisis a la main parce qu'on y passe ou qu'on les voit ; positions en metres depuis le coin nord-ouest. Les quatre premiers departs de chaque
carte sont ceux du cahier (par. 8.2) : ils sont poses sur l'axe recale de la piste, le cap dans son sens. La limite suit le terrain : hameaux denses et villas dehors.
"""
LIEUX = {
    'barnabe': [('Saint-Barnabé', 1852, 1286), ('Les Crotes', 1389, 1511), ('L’Adrech d’Eynesi', 575, 584), ('Serre de la Lune', 768, 1582), ('Colle Martine', 2069, 659),
                ('Pra de Paoulo', 2363, 540), ('Point d’Areno', 2249, 143), ('Collet de Pary', 423, 1060), ('Pousseires', 385, 1921), ('Clos Ibaud', 1703, 1865),
                ('La Baisse', 349, 2212), ('Nougueiret', 2498, 1078)],
    'esterel': [('Col des Monges', 1594, 2118), ('Rocher des Monges', 1791, 1946), ('Col du Trayas', 1233, 2347), ('Col de Théoule', 2057, 2484), ('Mont de Théoule', 2041, 697),
                ('La Californie', 1967, 810), ('Maure Vieil', 427, 547), ('Mont Saint-Martin', 171, 1410), ('Pont Sarrazin', 583, 1050), ('Vallon de la Rague', 1012, 1060)],
    'esteron': [('Le Plan', 715, 622), ('Le Petit Plan', 400, 92), ('Château de Fougassière', 335, 686), ('Sainte-Marguerite', 351, 924), ('La Pauparelle', 1040, 376),
                ('Le Pharaon', 635, 1827), ('Pont Charles-Albert', 1458, 384), ('Moulin Noù', 1771, 750), ('Les iscles de l’Estéron', 1872, 1071), ('Pont Louis Nucéra', 2241, 1511),
                ('Lac du Broc', 2205, 2010)]}
# id, nom, x, z (depuis le coin), cap voulu. Le nom est celui du lieu quand on part a moins de cent cinquante metres de lui ; sinon celui de la piste ou l'on est, ou ce que l'on voit
DEPARTS = {
    'barnabe': [('hameau', 'Saint-Barnabé', 1762, 1256, 300), ('lune', 'Vers le Serre de la Lune', 702, 1208, 206), ('martine', 'Chemin de Colle Martine', 1774, 572, 136), ('eynesi', 'L’Adrech d’Eynesi', 524, 626, 248),
                ('pousseires', 'Pousseires', 318, 1944, 199), ('ibaud', 'Clos Ibaud', 1802, 1966, 335), ('nougueiret', 'Nougueiret', 2432, 1153, 268), ('paoulo', 'Pra de Paoulo', 2318, 409, 265)],
    'esterel': [('monges', 'Col des Monges', 1579, 2142, 61), ('trayas', 'Col du Trayas', 1184, 2344, 100), ('californie', 'Piste de la Californie', 1523, 1047, 2), ('maure-vieil', 'Maure Vieil', 414, 640, 172),
                ('cadiere', 'Piste de la Cadière', 1749, 1456, 39), ('sarrazin', 'Pont Sarrazin', 609, 1062, 171), ('roc-rouge', 'Chemin du Roc Rouge', 717, 165, 200), ('rague', 'Piste de la Rague', 878, 1271, 114)],
    'esteron': [('iscles', 'Berges de l’Estéron', 1761, 1003, 143), ('gravieres', 'Les gravières', 1983, 1887, 39), ('plan', 'Le Plan', 740, 519, 153), ('germaine', 'Chemin de la Germaine', 878, 1325, 120),
                ('lac', 'Lac du Broc', 2255, 1969, 157), ('confluent', 'Le confluent', 2480, 1904, 5), ('boucle', 'Boucle des Iscles', 1934, 1561, 139), ('petit-plan', 'Le Petit Plan', 363, 139, 223)]}
LIMITE = {
    'barnabe': [(45, 45), (2515, 45), (2515, 2515), (45, 2515)],
    'esterel': [(45, 45), (1880, 45), (1965, 180), (1985, 420), (2060, 600), (2190, 655), (2250, 760), (2300, 930), (2380, 1085), (2515, 1190), (2515, 2515), (45, 2515)],
    # la riviere et ses deux rives, la plaine des Iscles, le lac, et tout le versant ouest ; les villas des Iscles, les hameaux et l'usine restent dehors. La route des
    # Iscles, entre les villas et la riviere, est dedans : c'est elle qui relie le versant a la vallee
    'esteron': [(45, 45), (1165, 45), (1235, 92), (1318, 165), (1405, 238), (1452, 258), (1500, 315), (1562, 368), (1578, 430), (1612, 500), (1660, 562), (1712, 608), (1768, 628), (1800, 672),
                (1870, 735), (1930, 820), (1958, 915), (2000, 1000), (2040, 1062), (2052, 1150), (2072, 1190), (2135, 1250), (2205, 1338), (2262, 1418), (2305, 1462), (2318, 1530), (2378, 1642),
                (2412, 1700), (2450, 1750), (2515, 1768), (2515, 2515), (2005, 2515), (1922, 2400), (1862, 2210), (1880, 2050), (1922, 1930), (1968, 1830), (2010, 1745), (1985, 1665), (1900, 1605),
                (1862, 1500), (1850, 1400), (1745, 1290), (1688, 1120), (1688, 1000), (1677, 890), (1655, 835), (1630, 799), (1603, 764), (1577, 728), (1552, 691), (1530, 654), (1508, 615), (1488, 575),
                (1471, 534), (1455, 493), (1437, 456), (1423, 441), (1408, 435), (1393, 442), (1378, 458), (1364, 478), (1340, 486), (1318, 560), (1262, 760), (1190, 960), (1250, 1180), (1240, 1315), (1060, 1365), (985, 1480), (905, 1700), (840, 1960),
                (752, 2140), (740, 2380), (765, 2515), (45, 2515)]}


# tabliers des ponts de la riviere, mesures au laser : le relief, lui, passe dessous et les pistes s'arretent aux culees. Axe d'une culee a l'autre (metres depuis
# le coin), altitude du dessus aux deux bouts, largeur
PONTS = {'esteron': [('Pont Charles-Albert', 1418.8, 407.1, 124.9, 1497.9, 362.2, 124.9, 5.5), ('Pont Louis Nucéra', 2192.2, 1560.6, 115.4, 2288.6, 1476.1, 115.9, 18.5)]}


def contour(c):
    """le contour, arrondi, puis allege : moins de deux cents points, a un metre et demi pres"""
    p = reechantillonner(np.array(LIMITE[c] + LIMITE[c][:1], float), 4.0)[:-1]
    s = {'barnabe': 60, 'esterel': 34, 'esteron': 11}[c] / 4.0
    p = np.stack([ndimage.gaussian_filter1d(p[:, k], s, mode='wrap') for k in (0, 1)], 1)
    p = np.clip(p, 45, COTE - 45)
    return cv2.approxPolyDP(p.astype(np.float32).reshape(-1, 1, 2), 1.5, True).reshape(-1, 2).astype(float)


def lieux(c):
    x0, z0 = CARTES[c]['x0'], CARTES[c]['z0']
    lim = contour(c)
    dans = dessiner((N, N), [lim], 1.0, plein=True) > 0
    bord = ndimage.distance_transform_edt(dans)
    h = lire(c, 'fond')
    P = [q for q in lire_pistes(c) if len(q['pts']) > 3]

    def assiette(a, t):
        """pente (degres) du plan qui passe sous une machine posee en a, dans la direction t"""
        t = t / max(np.hypot(*t), 1e-6)
        g = np.stack(np.meshgrid(np.linspace(-1.5, 1.5, 7), np.linspace(-.8, .8, 5)), -1).reshape(-1, 2)
        z = sur_noeuds(h, a + g[:, :1] * t + g[:, 1:] * [-t[1], t[0]])
        k = np.linalg.lstsq(np.c_[g, np.ones(len(g))], z, rcond=None)[0]
        return math.degrees(math.atan(math.hypot(k[0], k[1])))
    couvert = cv2.blur((noeuds(np.clip(np.asarray(lire(c, 'MNH', 'r')), 0, 30)) > 1).astype(np.float32), (11, 11))
    D = []
    for i, nom, x, z, cap in DEPARTS[c]:         # sur l'axe de la piste, a trente metres au plus du point voulu : la ou c'est le plus plat et le plus degage
        mieux = None
        for q in P:
            a = reechantillonner(np.array(q['pts']), 1.0)
            d = np.hypot(a[:, 0] - x, a[:, 1] - z)
            for k in np.where(d < max(d.min(), 30) + .01)[0]:
                t = a[min(k + 6, len(a) - 1)] - a[max(k - 6, 0)]
                g = math.degrees(math.atan2(t[0], -t[1])) % 360
                e = abs((g - cap + 180) % 360 - 180)
                if e > 90:
                    g, e = (g + 180) % 360, 180 - e
                u, w = np.clip(a[k].round().astype(int), 0, COTE)
                p = assiette(a[k], t)
                note = d[k] * .08 + max(0, e - 15) * .1 + 4 * (q['genre'] == 'Sentier') + .5 * p + 5 * couvert[w, u] + 3 * (min(k, len(a) - 1 - k) < 6)
                if mieux is None or note < mieux[0]:
                    mieux = (note, a[k], g, q, d[k], p)
        _, (x, z), g, q, dist, p = mieux
        j, k = int(round(z)), int(round(x))
        D.append({'id': i, 'nom': nom, 'x': round(float(x) + x0, 1), 'z': round(float(z) + z0, 1), 'cap': round(g) % 360})
        print(c, 'depart %-12s (%4d, %4d) a %.1f m du point voulu, cap %d (voulu %d), pente %.1f deg, couvert %.2f, limite a %d m, %s %s' % (
            i, k, j, dist, g, cap, p, couvert[j, k], bord[j, k], q['genre'], q['nom']), flush=True)
    L = [{'nom': n, 'x': round(x + x0, 1), 'z': round(z + z0, 1)} for n, x, z in LIEUX[c]]
    for n, x, z in LIEUX[c]:
        if not dans[int(z), int(x)]:
            print(c, 'lieu hors limite :', n, flush=True)
    # le reseau : quelle part des pistes de la zone est reliee aux departs ?
    A = [reechantillonner(np.array(q['pts']), 2.0) for q in P]
    m = np.zeros((N, N), np.uint8)
    for a in A:
        dessiner(None, [a], 1.0, 0.0, 1, epais=4, fond=m)
    e, _ = ndimage.label((m > 0) & dans, np.ones((3, 3)))
    t = np.bincount(e.ravel())
    t[0] = 0
    v = np.where(e > 0, e, 0)
    v = ndimage.maximum_filter(v, 5)
    print(c, 'reseau : part de chaque depart', [round(float(t[v[int(q['z'] - z0), int(q['x'] - x0)]] / t.sum()), 2) for q in D], 'limite', round(float(dans.mean()), 3), len(lim), 'points', flush=True)
    with open(f_travail('%s-lieux.json' % c), 'w', encoding='utf8') as f:
        json.dump({'lieux': L, 'departs': D, 'limite': [[round(float(x) + x0, 1), round(float(z) + z0, 1)] for x, z in lim]}, f, ensure_ascii=False)


# ================================================================== ecriture
CLASSES = {'Route empierrée': 'piste', 'Chemin': 'chemin', 'Sentier': 'sentier'}


def difficulte(p, h):
    """de 1 (une voiture y passe) a 5 (franchissement) : pentes en long et en travers sous les roues, largeur, rudesse ; et une voie vaut au moins son pire endroit"""
    q = reechantillonner(np.array(p['pts']), .5)
    if len(q) < 12:
        return 1, (0, 0, 0, 0)
    n = normales(q, 4.0)
    g, d = (sur_noeuds(h, q + a * n) for a in (.55, -.55))
    m = (g + d) / 2
    lon, dev = np.abs(m[4:] - m[:-4]) / 2, np.abs(g - d) / 1.1
    rude = np.sqrt(np.mean([(a - ndimage.gaussian_filter1d(a, 3.0)) ** 2 for a in (g, d)], 0))
    v = [float(np.quantile(lon, .95)), float(np.quantile(dev, .95)), float(np.quantile(rude, .9)), float(np.quantile(p['larg'], .1))]
    note = max(np.interp(v[0], [.14, .22, .31, .42], [1, 2, 3, 4]), np.interp(v[1], [.12, .20, .30, .42], [1, 2, 3, 4])) + max(0, v[2] - .035) / .03 + .5 * (v[3] < 1.7)
    pire = max(float(lon.max()), float(np.abs(ndimage.uniform_filter1d(g - d, 6, mode='nearest')).max()) / 1.1)          # une rampe de deux metres, un devers de trois
    return int(np.clip(round(note), 5 if pire > .75 else 4 if pire > .50 else 3 if p['genre'] == 'Sentier' else 1, 5)), v


FINESSE = {'barnabe': [.085, .125, .21, .25], 'esterel': [.075, .105, .2, .24], 'esteron': [.075, .105, .2, .26]}
POIDS_PHOTO = 425000


def ecrire(c):
    os.makedirs(DST, exist_ok=True)
    h = lire(c, 'relief')
    assert h.shape == (N, N)
    f1, f2 = f_travail('%s-relief.f32' % c), f_travail('%s-classes.u8' % c)
    h.astype('<f4').tofile(f1)
    lire(c, 'classes').astype(np.uint8).tofile(f2)
    etendue = float(h.max() - h.min())
    o = {'pas': FINESSE[c], 'unite': math.ceil(etendue / 64000 * 1000) / 1000, 'lambda': .1}
    r = subprocess.run(['node', os.path.join(ICI, 'ondelettes.js'), 'coder', f1, str(N), f2, os.path.join(DST, c + '-relief.bin'), json.dumps(o)], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-2000:])
    print(c, 'relief', r.stdout.strip(), flush=True)
    e = lire(c, 'eau')[::4, ::4]
    eau4 = np.where(np.isfinite(e), np.round(np.nan_to_num(e) / .05), -32768).astype(np.int16)
    co = lire(c, 'courant')[::4, ::4]
    co4 = np.clip(np.round(co * 10) + 128, 0, 255).astype(np.uint8)
    pts, meta, loin = [], [], dehors(c, N, 1.0)
    for p in lire_pistes(c):
        q = np.array(p['pts'])
        if loin[q[:, 1].astype(int), q[:, 0].astype(int)].all():                   # routes que l'on n'atteint jamais : la carte des natures suffit
            continue
        meta.append({'nom': p['nom'].replace("'", '’'), 'nature': int(p['nature']), 'classe': CLASSES.get(p['genre'], 'route'), 'difficulte': difficulte(p, h)[0], 'debut': len(pts), 'n': len(q)})
        for (x, z), w in zip(q, p['larg']):
            pts.append((round(x * 20), round(z * 20), round(w * 20)))
    P = np.clip(np.array(pts), 0, 65535).astype(np.uint16)
    m, (B, caches) = lire(c, 'murs'), boites(c)
    Mu = np.round(m * np.array([20, 20, 100, 20, 20, 20, 20])).clip(0, 65535).astype(np.uint16) if len(m) else np.zeros((0, 7), np.uint16)
    with open(f_travail('%s-lieux.json' % c), encoding='utf8') as f:
        L = json.load(f)
    n2, n4 = COTE // 2 + 1, COTE // 4 + 1
    x0, z0 = CARTES[c]['x0'], CARTES[c]['z0']
    ponts = [{'nom': n, 'x1': round(a + x0, 1), 'z1': round(b + z0, 1), 'y1': y1, 'x2': round(d + x0, 1), 'z2': round(e_ + z0, 1), 'y2': y2, 'largeur': w} for n, a, b, y1, d, e_, y2, w in PONTS.get(c, [])]
    t = paquet(os.path.join(DST, c + '-sol.bin'),
               {'id': c, 'cote': COTE, 'n2': n2, 'n4': n4, 'pistes': meta, 'nMurs': int(len(Mu)), 'nMaisons': int((B[:, 7] == 0).sum()), 'caches': caches, 'lieux': L['lieux'], 'departs': L['departs'], 'limite': L['limite'], 'ponts': ponts},
               [('nature', lire(c, 'nature'), n2), ('humide', lire(c, 'humide'), n4), ('arbres', lire(c, 'arbres'), n4), ('famille', lire(c, 'famille'), n4),
                ('eau', eau4, n4), ('courant', np.moveaxis(co4, -1, 0), n4),
                ('pistes', P.T.ravel(), len(P)), ('murs', Mu.T.ravel(), max(1, len(Mu))),
                ('toits', B[B[:, 7] > 0, 6].astype(np.uint16), 0), ('affleure', lire(c, 'affleure'), COTE // 8 + 1)])
    print(c, 'sol', os.path.getsize(os.path.join(DST, c + '-sol.bin')), t, flush=True)
    table()


# ================================================================== haute finesse : relief a 50 cm et natures a 1 m, <carte>-fin.bin
"""
Ce que l'on code (outils/quad/relief-fin.js) est l'ecart entre le relief voulu, refait a 50 cm par l'etape « relief », et la prevision tiree de la base DECODEE. Une classe par
carre de 8 m dit avec quelle finesse : les octets vont la ou l'on roule et la ou le terrain est rude ; sous la foret fermee, ou le laser n'a presque rien vu du sol, on ne corrige
que les grandes bosses de la base ; loin hors de la limite, seulement ses plus grosses fautes.
"""
# pas (en centimetres) des noeuds pairs, des noeuds intercales, des centres ; 0 : la prevision suffit
PAS_FIN = [[0, 0, 0], [2, 2, 3], [2, 3, 4], [3, 4, 5], [4, 6, 8], [6, 0, 0], [8, 12, 16], [12, 0, 0]]


def par_carre(a, f):
    """une valeur par carre de 16 x 16 noeuds du demi-metre (8 m)"""
    nb = COTE // 8 + 1
    return f(np.pad(a, ((0, 16 * nb - len(a)),) * 2, mode='edge').reshape(nb, 16, nb, 16), axis=(1, 3))


def base_decodee(c):
    """les hauteurs que le telephone tire de <carte>-relief.bin, a 1 m"""
    o = f_travail('%s-base.f32' % c)
    r = subprocess.run(['node', os.path.join(ICI, 'ondelettes.js'), 'decoder', os.path.join(DST, c + '-relief.bin'), o], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-2000:])
    return np.fromfile(o, '<f4').reshape(N, N)


def carres(c, h, e):
    """classe de chaque carre de 8 m ; h : relief voulu, e : son ecart a la prevision (noeuds du demi-metre)"""
    nb, un = COTE // 8 + 1, lambda a: np.repeat(np.repeat(a, 2, 0), 2, 1)[:2 * COTE + 1, :2 * COTE + 1]
    bord = -ndimage.distance_transform_edt(dessiner((nb, nb), [contour(c)], 8.0, plein=True) == 0) * 8            # metres hors de la limite
    arbres = np.kron(lire(c, 'arbres'), np.ones((4, 4), np.uint8))[:N, :N] * .125
    foret = par_carre(un((arbres > 2.4).astype(np.float32)), np.mean)
    d, _ = bande_pistes(c, 0.0)
    voie = par_carre(un(d.astype(np.float32)), np.min)
    roche = par_carre(un(np.isin(lire(c, 'nature1'), (CALC, RHYO, PIERRIER, GALETS, PIERRE)).astype(np.float32)), np.mean)
    detail = np.sqrt(par_carre((h - monter(h[::2, ::2])) ** 2, np.mean))                                           # ce que le metre ne peut pas dire : marches, murets, ravines
    fautes = par_carre(np.abs(e), np.max)
    rude = (detail > .022) | (fautes > .22)
    cl = np.where(foret > .6, 5, np.where(foret > .25, 4, np.where(roche > .2, 2, 3)))
    cl = np.where(rude, np.where((foret > .6) & (detail < .045) & (fautes < .35), 4, 2), cl)
    cl = np.where(voie < 2.5, 1, cl)
    loin = np.where(fautes > .30, 6, np.where(fautes > .18, 7, 0))
    cl = np.where(bord < -40, loin, np.where(bord < 0, np.maximum(cl, 4), cl))
    return cl.astype(np.uint8)


def fin(c):
    """<carte>-fin.bin : relief a 50 cm et natures a 1 m, au-dessus de la base que l'etape « ecrire » vient de poser"""
    h, nat = lire(c, 'relief50'), lire(c, 'nature1')
    e = h - monter(base_decodee(c))
    cl = carres(c, h, e)
    print(c, 'classes des carres de 8 m', np.round(np.bincount(cl.ravel(), minlength=8) / cl.size, 3), 'ecarts de plus de 1,27 m (bornes)', int((np.abs(e) > 1.27).sum()), flush=True)
    f1, f2, f3 = (f_travail(c + q) for q in ('-relief50.f32', '-carres.u8', '-nature1.u8'))
    h.astype('<f4').tofile(f1)
    cl.tofile(f2)
    nat.astype(np.uint8).tofile(f3)
    del h, e
    sortie = os.path.join(DST, c + '-fin.bin')
    r = subprocess.run(['node', os.path.join(ICI, 'relief-fin.js'), 'coder', f1, os.path.join(DST, c + '-relief.bin'), f2, f3, sortie + '.tmp',
                        json.dumps({'pas': PAS_FIN, 'unite': .01, 'lambda': .12})], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-2000:])
    os.replace(sortie + '.tmp', sortie)
    os.remove(f1)
    print(c, 'fin', r.stdout.strip(), flush=True)
    table()


def ecrire_photo(c):
    from PIL import Image
    bas, haut, photo_ = 15, 90, None
    while bas <= haut or photo_ is None:                                                                    # la meilleure qualite qui tient dans le poids
        q = max(1, (bas + haut) // 2)
        b = io.BytesIO()
        Image.fromarray(lire(c, 'photo')).save(b, 'WEBP', quality=q, method=6)
        if len(b.getvalue()) <= POIDS_PHOTO or q == 1:
            photo_, bas = (q, b.getvalue()), q + 1
        else:
            haut = q - 1
    with open(os.path.join(DST, c + '-photo.webp'), 'wb') as f:
        f.write(photo_[1])
    print(c, 'photo', len(photo_[1]), 'qualite', photo_[0], flush=True)
    table()


ETAPES = [telecharger, pistes, largeurs, echos, rochers, eau, lieux, natures, vegetation, relief, affleure, photo, murs, natures_fines, ecrire, fin, ecrire_photo]
if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    for c in (list(CARTES) if sys.argv[1] == 'toutes' else sys.argv[1].split(',')):
        for e in ETAPES:
            if 'tout' in sys.argv[2:] or e.__name__ in sys.argv[2:]:
                t0 = time.time()
                e(c)
                print('   %s %s %.1f s' % (c, e.__name__, time.time() - t0), flush=True)
