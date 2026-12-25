#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : telechargement des donnees ouvertes (etape 0), dans <travail>/brut.

  python3 telecharger.py <dossier de travail> [listes ne osm bati villes sommets masque pays]

  listes    airports.csv, runways.csv      OurAirports, domaine public
  ne        ne/<couche>/                   Natural Earth au 1/10 000 000, domaine public
  osm       osm.pkl                        pistes, voies, aires, postes : Overture Maps, donc OpenStreetMap, ODbL
  bati      bati.pkl                       grands batiments pres des pistes (apres osm) : Overture Maps, ODbL
  villes    villes.pkl                     villes de plus de 1 500 habitants : Overture Maps, ODbL
  sommets   sommets.pkl                    sommets, iles, caps nommes : Overture Maps, ODbL
  masque    masque.npz                     occupation du sol, un point par kilometre : ESA WorldCover, CC BY 4.0
  pays      pays.npz, pays_noms.pkl        le pays de chaque kilometre carre (apres ne et masque)

Sans nom d'etape : toutes, dans cet ordre. Rien n'est repris de zero : un morceau deja la n'est pas relu.
Overture retire ses anciennes parutions au bout de quelques mois : OVERTURE=<date> choisit la parution (voir
https://docs.overturemaps.org/release/latest). Une parution plus recente deplace des pistes : voir « perimees » dans LISEZ-MOI.md.
"""
import concurrent.futures as cf
import glob, io, math, os, pickle, sys, threading, time, urllib.request, zipfile
import numpy as np

OVERTURE = os.environ.get('OVERTURE', '2026-12-16.0')
BOITE = (-32, 27, 46, 72)                                       # ouest, sud, est, nord
OURAIRPORTS = 'https://davidmegginson.github.io/ourairports-data/'
NATUREL = 'https://naciscdn.org/naturalearth/10m/'
COUCHES = ['cultural/ne_10m_admin_0_countries', 'cultural/ne_10m_admin_0_boundary_lines_land', 'cultural/ne_10m_populated_places',
           'physical/ne_10m_lakes', 'physical/ne_10m_geography_regions_polys', 'physical/ne_10m_geography_regions_points',
           'physical/ne_10m_geography_marine_polys']
MOUS = ('grass', 'dirt', 'earth', 'ground', 'sand', 'gravel', 'unpaved', 'fine_gravel', 'pebblestone', 'mud', 'grass_paver')


def ecrire(chemin, octets):
    with open(chemin + '.t', 'wb') as f:
        f.write(octets)
    os.replace(chemin + '.t', chemin)


def prendre(url, essais=5):
    for k in range(essais):
        try:
            with urllib.request.urlopen(url, timeout=120) as r:
                return r.read()
        except Exception:
            if k == essais - 1:
                raise
            time.sleep(2 + 3 * k)


def listes(B):
    for n in ('airports.csv', 'runways.csv'):
        if not os.path.exists(B + n):
            ecrire(B + n, prendre(OURAIRPORTS + n))


def ne(B):
    for c in COUCHES:
        n = c.split('/')[1]; d = B + 'ne/' + n
        if glob.glob(d + '/*.shp'):
            continue
        os.makedirs(d, exist_ok=True)
        z = zipfile.ZipFile(io.BytesIO(prendre(NATUREL + c + '.zip')))
        for i in z.infolist():
            nom = i.filename
            if nom.split('.')[-1] in ('shp', 'dbf', 'shx', 'prj', 'cpg') and '/' not in nom and '\\' not in nom and '..' not in nom:
                ecrire(d + '/' + nom, z.read(i))


# ---------------------------------------------------------------- Overture Maps : des fichiers Parquet, lus par morceaux a distance

_loc = threading.local()


def ouvrir(p):
    import pyarrow.fs as fs, pyarrow.parquet as pq
    if not hasattr(_loc, 's'):
        _loc.s = fs.S3FileSystem(anonymous=True, region='us-west-2')
    return pq.ParquetFile(_loc.s.open_input_file(p), pre_buffer=True)


def morceaux(theme, garde=None):
    """les morceaux (fichier, numero, boite) d'un theme qui touchent l'Europe ; garde(statistiques d'une colonne) en ecarte d'autres"""
    import pyarrow.fs as fs
    d = fs.S3FileSystem(anonymous=True, region='us-west-2').get_file_info(fs.FileSelector('overturemaps-us-west-2/release/%s/%s/' % (OVERTURE, theme)))

    def un(p):
        m = ouvrir(p).metadata; ix = {m.schema.column(k).path: k for k in range(m.num_columns)}; r = []
        for g in range(m.num_row_groups):
            G = m.row_group(g); st = lambda n: G.column(ix[n]).statistics
            b = (st('bbox.xmin').min, st('bbox.ymin').min, st('bbox.xmax').max, st('bbox.ymax').max)
            if b[0] > BOITE[2] or b[2] < BOITE[0] or b[1] > BOITE[3] or b[3] < BOITE[1] or (garde and not garde(st)):
                continue
            r.append((p, g, b))
        return r
    with cf.ThreadPoolExecutor(16) as ex:
        return sum(ex.map(un, [f.path for f in d if f.path.endswith('.parquet')]), [])


def lire(L, dossier, extrait, fils=8):
    """extrait(fichier Parquet, numero, boite) -> table ou None ; chaque morceau est garde dans son fichier"""
    import pyarrow as pa, pyarrow.parquet as pq
    os.makedirs(dossier, exist_ok=True); t = time.time(); rate = []

    def un(q):
        p, g, b = q; nom = '%s/%s_%05d.parquet' % (dossier, p.split('/')[-1][:10], g)
        if os.path.exists(nom):
            return
        for k in range(5):
            try:
                r = extrait(ouvrir(p), g, b)
                pq.write_table(r if r is not None and len(r) else pa.table({'vide': [1]}), nom + '.t'); os.replace(nom + '.t', nom); return
            except Exception as x:
                err = x; time.sleep(2 + 3 * k)
        rate.append(nom); print('ECHEC', nom, repr(err)[:200], flush=True)
    with cf.ThreadPoolExecutor(fils) as ex:
        for k, _ in enumerate(ex.map(un, L)):
            if k % 200 == 199:
                print('   %d / %d morceaux, %.0f s' % (k + 1, len(L), time.time() - t), flush=True)
    if rate:
        sys.exit('%d morceaux manquent : relancer la meme etape' % len(rate))
    for f in sorted(glob.glob(dossier + '/*.parquet')):
        q = pq.read_table(f)
        if 'vide' not in q.column_names:
            yield q


def osm(B):
    import pyarrow.compute as pc, shapely.wkb as W
    if os.path.exists(B + 'osm.pkl'):
        return
    L = morceaux('theme=base/type=infrastructure', lambda st: st('subtype').min <= 'airport' <= st('subtype').max)

    def extrait(f, g, b):
        m = pc.equal(f.read_row_group(g, columns=['subtype'])['subtype'], 'airport')
        return f.read_row_group(g, columns=['id', 'geometry', 'class', 'names', 'source_tags', 'surface', 'height', 'bbox', 'level']).filter(m) if pc.sum(m).as_py() else None
    R = [(r['class'], W.loads(r['geometry']), dict(r['source_tags'] or []), (r['names'] or {}).get('primary'), r['surface'], r['height'], r['level'])
         for q in lire(L, B + 'osm', extrait) for r in q.to_pylist()]
    ecrire(B + 'osm.pkl', pickle.dumps(R)); print('   %d objets' % len(R))


def pres_des_pistes(B, rayon=1600.):
    R = []
    for k, g, t, *_ in pickle.load(open(B + 'osm.pkl', 'rb')):
        if k != 'runway' or g.geom_type != 'LineString' or 'yes' in (t.get('disused'), t.get('abandoned')):
            continue
        c = np.array(g.coords); m = math.cos(math.radians(c[0, 1])); lg = math.hypot((c[-1, 0] - c[0, 0]) * m, c[-1, 1] - c[0, 1]) * 111320
        if lg < 700 or (lg < 1500 and (t.get('surface') or '').lower() in MOUS):
            continue
        d = rayon / 111320
        R.append((min(c[0, 0], c[-1, 0]) - d / m, max(c[0, 0], c[-1, 0]) + d / m, min(c[0, 1], c[-1, 1]) - d, max(c[0, 1], c[-1, 1]) + d))
    return np.array(R)


def bati(B):
    import pyarrow as pa, shapely
    if os.path.exists(B + 'bati.pkl'):
        return
    R = pres_des_pistes(B); touche = lambda b: (R[:, 0] <= b[2]) & (R[:, 1] >= b[0]) & (R[:, 2] <= b[3]) & (R[:, 3] >= b[1])
    L = [q for q in morceaux('theme=buildings/type=building') if touche(q[2]).any()]

    def extrait(f, g, b):
        q = f.read_row_group(g, columns=['bbox'])['bbox'].combine_chunks(); q = q.chunk(0) if hasattr(q, 'chunk') else q
        x0, x1, y0, y1 = (np.asarray(q.field(k)) for k in ('xmin', 'xmax', 'ymin', 'ymax')); pres = np.zeros(len(x0), bool)
        for r in R[touche(b)]:
            pres |= (x1 >= r[0]) & (x0 <= r[1]) & (y1 >= r[2]) & (y0 <= r[3])
        pres &= (x1 - x0) * np.cos(np.radians(y0)) * (y1 - y0) * 111320. ** 2 > 500          # les grands seulement
        return f.read_row_group(g, columns=['geometry', 'class', 'subtype', 'height', 'num_floors', 'names']).filter(pa.array(pres)) if pres.any() else None
    G, C, ST, H, N = [], [], [], [], []
    for q in lire(L, B + 'bati', extrait):
        G += q['geometry'].to_pylist(); C += q['class'].to_pylist(); ST += q['subtype'].to_pylist()
        H += [a if a else (b * 3.3 if b else 0) for a, b in zip(q['height'].to_pylist(), q['num_floors'].to_pylist())]
        N += [(n or {}).get('primary') for n in q['names'].to_pylist()]
    g = shapely.from_wkb(G); c = shapely.centroid(g)
    ecrire(B + 'bati.pkl', pickle.dumps(dict(g=g, c=C, st=ST, h=np.array(H, 'f4'), n=N, lon=shapely.get_x(c), lat=shapely.get_y(c)), protocol=4)); print('   %d batiments' % len(G))


def centre(b):
    lo, la = (b['xmin'] + b['xmax']) / 2, (b['ymin'] + b['ymax']) / 2
    return (lo, la) if BOITE[0] < lo < BOITE[2] and BOITE[1] < la < BOITE[3] else None


def villes(B):
    import pyarrow.compute as pc
    if os.path.exists(B + 'villes.pkl'):
        return

    def extrait(f, g, b):
        t = f.read_row_group(g, columns=['bbox', 'country', 'subtype', 'class', 'names', 'population'])
        return t.filter(pc.and_(pc.equal(t['subtype'], 'locality'), pc.greater(pc.fill_null(t['population'], 0), 1500)))
    V = []
    for q in lire(morceaux('theme=divisions/type=division'), B + 'villes', extrait, 6):
        for v in q.to_pylist():
            n = v['names'] or {}; c = dict(n.get('common') or []); o = centre(v['bbox'])
            if o:
                V.append((c.get('fr') or n.get('primary'), n.get('primary'), c.get('en'), v['country'], v['class'], int(v['population'])) + o)
    ecrire(B + 'villes.pkl', pickle.dumps(V)); print('   %d villes' % len(V))


def sommets(B):
    import pyarrow as pa, pyarrow.compute as pc
    if os.path.exists(B + 'sommets.pkl'):
        return
    genres = pa.array(['peak', 'volcano', 'cape', 'mountain_range', 'ridge', 'saddle', 'island', 'archipelago', 'glacier'])

    def garde(st):
        c = st('class'); return c is None or c.min is None or (c.min <= 'volcano' and c.max >= 'archipelago')

    def extrait(f, g, b):
        t = f.read_row_group(g, columns=['bbox', 'subtype', 'class', 'names', 'elevation', 'wikidata'])
        return t.filter(pc.and_(pc.is_in(t['class'], value_set=genres), pc.is_valid(t['wikidata'])))
    V = []
    for q in lire(morceaux('theme=base/type=land', garde), B + 'sommets', extrait):
        for v in q.to_pylist():
            n = v['names'] or {}; c = dict(n.get('common') or []); b = v['bbox']; o = centre(b)
            if o and n.get('primary'):
                V.append((c.get('fr'), n.get('primary'), c.get('en'), v['class'], v['elevation'], v['wikidata']) + o + (b['xmax'] - b['xmin'], b['ymax'] - b['ymin']))
    ecrire(B + 'sommets.pkl', pickle.dumps(V)); print('   %d lieux' % len(V))


# ---------------------------------------------------------------- l'Europe a un point par kilometre, dans le repere du jeu

P, X0, Z0, LARGE, HAUT = 1024, -3 * 1048576, -int(3.5 * 1048576), 6 * 1024 + 512, 5 * 1024 + 512


def masque(B):
    import sources as S
    if os.path.exists(B + 'masque.npz'):
        return
    m = np.zeros((HAUT, LARGE), 'u1'); t = time.time()

    def un(q):
        a, b = q; X, Z = np.meshgrid(X0 + (np.arange(b, min(LARGE, b + 256)) + .5) * P, Z0 + (np.arange(a, min(HAUT, a + 256)) + .5) * P); lo, la = S.vers_geo(X, Z)
        if la.max() >= BOITE[1] and lo.max() >= BOITE[0] and lo.min() <= BOITE[2] + 1 and la.min() <= BOITE[3]:
            m[a:a + 256, b:b + 256] = S.classes(lo, la, P * .6)
    with cf.ThreadPoolExecutor(6) as ex:
        list(ex.map(un, [(a, b) for a in range(0, HAUT, 256) for b in range(0, LARGE, 256)]))
    f = io.BytesIO(); np.savez_compressed(f, m=m, X0=X0, Z0=Z0, P=P); ecrire(B + 'masque.npz', f.getvalue()); print('   %.0f s' % (time.time() - t))


def pays(B):
    import shapefile, sources as S
    from PIL import Image, ImageDraw
    if os.path.exists(B + 'pays.npz') and os.path.exists(B + 'pays_noms.pkl'):
        return
    im = Image.new('I', (LARGE, HAUT), 0); dr = ImageDraw.Draw(im); noms = {}
    for k, s in enumerate(shapefile.Reader(glob.glob(B + 'ne/ne_10m_admin_0_countries/*.shp')[0], encoding='utf-8').iterShapeRecords()):
        b = s.shape.bbox
        if b[2] < BOITE[0] or b[0] > 62 or b[3] < 20:
            continue
        noms[k + 1] = (s.record['ISO_A2_EH'], s.record['NAME_FR'], s.record['CONTINENT']); p = np.array(s.shape.points); l = list(s.shape.parts) + [len(p)]
        for a, z in zip(l, l[1:]):
            q = p[a:z]
            if q[:, 1].max() < 24 or q[:, 0].max() < BOITE[0] or q[:, 0].min() > 62:
                continue
            q = q[(q[:, 0] > -60) & (q[:, 0] < 75) & (q[:, 1] > 15) & (q[:, 1] < 82)]          # loin du cone, la projection s'emballe
            if len(q) > 2:
                x, y = S.vers_monde(q[:, 0], q[:, 1]); dr.polygon(list(zip((x - X0) / P, (y - Z0) / P)), fill=k + 1)
    f = io.BytesIO(); np.savez_compressed(f, pays=np.array(im).astype('i4')); ecrire(B + 'pays_noms.pkl', pickle.dumps(noms)); ecrire(B + 'pays.npz', f.getvalue())


ETAPES = [listes, ne, osm, bati, villes, sommets, masque, pays]

if __name__ == '__main__':
    if len(sys.argv) < 2 or any(n not in [e.__name__ for e in ETAPES] for n in sys.argv[2:]):
        sys.exit(__doc__)
    B = os.path.join(os.path.abspath(sys.argv[1]), 'brut', ''); os.makedirs(B, exist_ok=True)
    for e in ETAPES:
        if len(sys.argv) == 2 or e.__name__ in sys.argv[2:]:
            print(e.__name__, flush=True); e(B)
    print('FINI')
