#!/usr/bin/env python3
"""
GGgames - decor 3D « Côte d’Azur » : telechargement des donnees ouvertes.

    python3 -I outils/cote-azur/telecharger.py <dossier_de_travail> [photos traces routes batiments corniche lointain]

Sources (toutes ouvertes, voir CREDITS.md dans data/cote-azur) :
  - IGN BD ORTHO, RGE ALTI, BD TOPO (Licence Ouverte / Etalab 2.0)
  - Copernicus DEM GLO-90 (ESA) pour le relief lointain, cote italien
  - Sentinel-2 cloudless 2016 par EOX (CC BY 4.0) pour l'image lointaine
Reprise automatique : un fichier deja la n'est pas retelecharge.
"""
import json, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

DST = os.path.abspath(sys.argv[1])
# zone detaillee, en Lambert 93 (EPSG:2154) : 7 x 5 tuiles de 8 192 m
X0, Y0, X1, Y1 = 1010000, 6273000, 1010000 + 7 * 8192, 6273000 + 5 * 8192
WMS = 'https://data.geopf.fr/wms-r/wms'
WFS = 'https://data.geopf.fr/wfs/ows'


def prendre(url, chemin, essais=5):
    if os.path.exists(chemin) and os.path.getsize(chemin) > 0:
        return False
    for k in range(essais):
        try:
            with urllib.request.urlopen(url, timeout=180) as r:
                data = r.read()
                if r.status != 200 or not data or data[:5] == b'<?xml' or b'ExceptionReport' in data[:400]:
                    raise IOError('reponse inattendue ' + repr(data[:200]))
            tmp = chemin + '.part'
            with open(tmp, 'wb') as f:
                f.write(data)
            os.replace(tmp, chemin)
            return True
        except Exception as e:
            if k == essais - 1:
                print('ECHEC', chemin, e, flush=True)
                raise
            time.sleep(2 ** (k + 1))


def url_wms(couche, bbox, w, h, fmt, style=''):
    return WMS + '?' + urllib.parse.urlencode({
        'SERVICE': 'WMS', 'VERSION': '1.3.0', 'REQUEST': 'GetMap', 'LAYERS': couche, 'STYLES': style,
        'CRS': 'EPSG:2154', 'BBOX': ','.join(str(v) for v in bbox), 'WIDTH': w, 'HEIGHT': h, 'FORMAT': fmt},
        safe=':;/=,')


def carreaux(nom, couche, x0, y0, x1, y1, cote, px, fmt, ext, style=''):
    d = os.path.join(DST, nom)
    os.makedirs(d, exist_ok=True)
    taches = []
    y = y0
    while y < y1:
        x = x0
        while x < x1:
            b = (x, y, x + cote, y + cote)
            taches.append((url_wms(couche, b, px, px, fmt, style), os.path.join(d, '%d_%d.%s' % (x, y, ext))))
            x += cote
        y += cote
    with ThreadPoolExecutor(5) as ex:
        n = sum(1 for r in ex.map(lambda t: prendre(*t), taches) if r)
    print(nom, len(taches), 'carreaux,', n, 'nouveaux', flush=True)


def entites(nom, couche, champs, bbox=None, page=5000):
    d = os.path.join(DST, 'topo', nom)
    os.makedirs(d, exist_ok=True)
    b = bbox or (X0, Y0, X1, Y1)
    base = {'SERVICE': 'WFS', 'VERSION': '2.0.0', 'TYPENAMES': 'BDTOPO_V3:' + couche,
            'BBOX': ','.join(str(v) for v in b) + ',EPSG:2154'}
    u = WFS + '?' + urllib.parse.urlencode(dict(base, REQUEST='GetFeature', RESULTTYPE='hits'), safe=':,')
    with urllib.request.urlopen(u, timeout=120) as r:
        import re
        total = int(re.search(rb'numberMatched="(\d+)"', r.read()).group(1))
    taches = []
    for i in range(0, total, page):
        q = dict(base, REQUEST='GetFeature', OUTPUTFORMAT='application/json', SRSNAME='EPSG:2154', COUNT=page,
                 STARTINDEX=i, SORTBY='cleabs', PROPERTYNAME=','.join(['cleabs'] + champs + ['geometrie']))
        taches.append((WFS + '?' + urllib.parse.urlencode(q, safe=':,/'), os.path.join(d, '%06d.json' % i)))
    with ThreadPoolExecutor(4) as ex:
        n = sum(1 for r in ex.map(lambda t: prendre(*t), taches) if r)
    print(nom, total, 'entites,', n, 'pages nouvelles', flush=True)


def lointain():
    d = os.path.join(DST, 'loin')
    os.makedirs(d, exist_ok=True)
    taches = []
    for lat in (42, 43, 44, 45):
        for lon in (5, 6, 7, 8, 9):
            n = 'Copernicus_DSM_COG_30_N%02d_00_E%03d_00_DEM' % (lat, lon)
            taches.append(('https://copernicus-dem-90m.s3.amazonaws.com/%s/%s.tif' % (n, n), os.path.join(d, n + '.tif')))
    # image Sentinel-2 sans nuages 2016 (la seule annee en CC BY 4.0)
    m = 20037508.342789244
    ax, ay, bx, by = 620000, 5180000, 1020000, 5660000
    pas = 80000
    y = ay
    while y < by:
        x = ax
        while x < bx:
            q = {'SERVICE': 'WMS', 'VERSION': '1.1.1', 'REQUEST': 'GetMap', 'LAYERS': 's2cloudless_3857', 'STYLES': '',
                 'SRS': 'EPSG:3857', 'BBOX': '%d,%d,%d,%d' % (x, y, x + pas, y + pas), 'WIDTH': 1000, 'HEIGHT': 1000,
                 'FORMAT': 'image/jpeg'}
            taches.append(('https://tiles.maps.eox.at/wms?' + urllib.parse.urlencode(q, safe=':,/'),
                           os.path.join(d, 's2_%d_%d.jpg' % (x, y))))
            x += pas
        y += pas

    # detail (10 m) du petit coin italien de la zone proche
    for x in (836000, 840000, 844000):
        for y in range(5422000, 5442000, 4000):
            q = {'SERVICE': 'WMS', 'VERSION': '1.1.1', 'REQUEST': 'GetMap', 'LAYERS': 's2cloudless_3857', 'STYLES': '',
                 'SRS': 'EPSG:3857', 'BBOX': '%d,%d,%d,%d' % (x, y, x + 4000, y + 4000), 'WIDTH': 400, 'HEIGHT': 400,
                 'FORMAT': 'image/jpeg'}
            taches.append(('https://tiles.maps.eox.at/wms?' + urllib.parse.urlencode(q, safe=':,/'),
                           os.path.join(d, 'it_%d_%d.jpg' % (x, y))))

    def une(t):
        try:
            return prendre(*t)
        except Exception:
            return None  # une tuile de mer n'existe pas chez Copernicus : normal
    with ThreadPoolExecutor(4) as ex:
        r = list(ex.map(une, taches))
    print('lointain', len(taches), 'fichiers,', r.count(None), 'absents', flush=True)


if __name__ == '__main__':
    os.makedirs(DST, exist_ok=True)
    lots = sys.argv[2:] or ['photos', 'traces', 'routes', 'batiments', 'corniche', 'lointain']
    O, E = 'HR.ORTHOIMAGERY.ORTHOPHOTOS', 'ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES'
    if 'photos' in lots:
        carreaux('alti', E, X0, Y0, X1, Y1, 8192, 1024, 'image/x-bil;bits=32', 'bil', 'normal')
        carreaux('ortho', O, X0, Y0, X1, Y1, 4096, 2048, 'image/jpeg', 'jpg')
        carreaux('aero_nice', O, 1036000, 6289800, 1042144, 6295944, 2048, 2048, 'image/jpeg', 'jpg')
        carreaux('aero_cannes', O, 1017500, 6277800, 1021596, 6281896, 2048, 2048, 'image/jpeg', 'jpg')
        carreaux('alti_nice', E, 1036000, 6289800, 1042144, 6295944, 6144, 1536, 'image/x-bil;bits=32', 'bil', 'normal')
        carreaux('alti_cannes', E, 1017500, 6277800, 1021596, 6281896, 4096, 1024, 'image/x-bil;bits=32', 'bil', 'normal')
    if 'traces' in lots:
        entites('cote', 'limite_terre_mer', [])
        entites('pistes', 'piste_d_aerodrome', ['nature', 'fonction'])
        entites('eau', 'surface_hydrographique', ['nature'])
        entites('vegetation', 'zone_de_vegetation', ['nature'])
    if 'routes' in lots:
        entites('routes', 'troncon_de_route', ['nature', 'importance', 'nombre_de_voies', 'largeur_de_chaussee',
                'position_par_rapport_au_sol', 'sens_de_circulation', 'urbain', 'fictif', 'nom_collaboratif_gauche'])
    if 'batiments' in lots:
        entites('batiments', 'batiment', ['nature', 'usage_1', 'hauteur', 'altitude_minimale_sol', 'construction_legere'])
    if 'corniche' in lots:
        # zone du jeu de voitures, de Nice a Monaco : photo a 1 m, relief a 2 m (6 x 5 carres de 2 048 m)
        a = (X0 + 17 * 2048, Y1 - 10 * 2048, X0 + 23 * 2048, Y1 - 5 * 2048)
        carreaux('ortho1', O, a[0], a[1], a[2], a[3], 2048, 2048, 'image/jpeg', 'jpg')
        carreaux('alti2', E, a[0], a[1], a[2], a[3], 2048, 1024, 'image/x-bil;bits=32', 'bil', 'normal')
    if 'lointain' in lots:
        lointain()
    print('FINI', flush=True)
