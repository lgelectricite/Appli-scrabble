#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : lecture des sources publiques, a distance et par fenetres.

  photo    ESA WorldCover, composite Sentinel-2 2021 (rouge, vert, bleu, proche infrarouge ; 10 m)   CC BY 4.0
  sol      ESA WorldCover, carte d'occupation du sol 2021 v200 (10 m)                                CC BY 4.0
  relief   Copernicus DEM GLO-90 et GLO-30                                                           licence Copernicus, libre

Repere du jeu : plan Lambert 93 prolonge a toute l'Europe, x vers l'est, z vers le SUD, en metres,
origine E 1 038 672, N 6 293 480 (le centre de la Cote d'Azur detaillee). Rien n'est garde sur le disque
en dehors du dossier de travail ; chaque lecture est reessayee.
"""
import math, os, threading, time
os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif')
os.environ.setdefault('GDAL_HTTP_MULTIRANGE', 'YES')
os.environ.setdefault('GDAL_HTTP_MERGE_CONSECUTIVE_RANGES', 'YES')
os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '4')
os.environ.setdefault('GDAL_HTTP_RETRY_DELAY', '1')
os.environ.setdefault('GDAL_HTTP_TIMEOUT', '60')
os.environ.setdefault('GDAL_CACHEMAX', '256')
os.environ.setdefault('VSI_CACHE', 'FALSE')
os.environ.setdefault('CPL_VSIL_CURL_CACHE_SIZE', '268435456')
os.environ.setdefault('CPL_VSIL_CURL_CHUNK_SIZE', '262144')
import numpy as np
import rasterio
from rasterio.windows import Window

OX, OZ = 1038672.0, 6293480.0            # origine du monde, en Lambert 93
_A = 6378137.0
_F = 1 / 298.257222101
_E = (2 * _F - _F * _F) ** .5
_N, _C, _XS, _YS = 0.7256077650532670, 11754255.4260960, 700000.0, 12655612.0498760
_L0 = 3 * math.pi / 180


def vers_monde(lon, lat):
    """longitude, latitude (degres) -> x, z du jeu (metres)"""
    l, p = np.radians(lon), np.radians(lat)
    s = _E * np.sin(p)
    iso = np.log(np.tan(math.pi / 4 + p / 2) * ((1 - s) / (1 + s)) ** (_E / 2))
    r = _C * np.exp(-_N * iso)
    g = _N * (l - _L0)
    return _XS + r * np.sin(g) - OX, OZ - (_YS - r * np.cos(g))


def vers_geo(x, z):
    """x, z du jeu -> longitude, latitude (degres)"""
    dx = np.asarray(x, 'f8') + OX - _XS
    dy = _YS - (OZ - np.asarray(z, 'f8'))
    r = np.hypot(dx, dy)
    g = np.arctan2(dx, dy)
    iso = -np.log(r / _C) / _N
    p = 2 * np.arctan(np.exp(iso)) - math.pi / 2
    for _ in range(7):
        s = _E * np.sin(p)
        p = 2 * np.arctan(((1 + s) / (1 - s)) ** (_E / 2) * np.exp(iso)) - math.pi / 2
    return np.degrees(_L0 + g / _N), np.degrees(p)


def grille_geo(xs, zs):
    """longitudes et latitudes d'une grille reguliere (xs, zs croissants) : exactes tous les 16 points, droites entre deux (ecart < 1/500 de pixel)"""
    def noeuds(v):
        k = np.unique(np.append(np.arange(0, len(v), 16), len(v) - 1))
        f = np.interp(np.arange(len(v)), k, np.arange(len(k)))
        i = np.minimum(f.astype('i4'), len(k) - 2) if len(k) > 1 else np.zeros(len(v), 'i4')
        return v[k], i, (f - i)
    if len(xs) < 34 or len(zs) < 34:
        return vers_geo(*np.meshgrid(xs, zs))
    (x, i, fx), (z, j, fz) = noeuds(xs), noeuds(zs)
    out = []
    for g in vers_geo(*np.meshgrid(x, z)):
        a = g[:, i] * (1 - fx) + g[:, i + 1] * fx
        out.append(a[j] * (1 - fz)[:, None] + a[j + 1] * fz[:, None])
    return out[0], out[1]


def nom_geo(lon, lat, long3=True):
    return '%s%02d%s%03d' % ('N' if lat >= 0 else 'S', abs(lat), 'E' if lon >= 0 else 'W', abs(lon))


_local = threading.local()
_absents = set()


def _ouvrir(url, niveau):
    """un fichier distant (garde ouvert par fil d'execution), au niveau d'apercu voulu ; None s'il n'existe pas"""
    if url in _absents:
        return None
    c = getattr(_local, 'ouverts', None)
    if c is None:
        c = _local.ouverts = {}
    k = (url, niveau)
    if k in c:
        return c[k]
    if len(c) > 24:
        for q in list(c)[:12]:
            c.pop(q).close()
    for essai in range(6):
        try:
            d = rasterio.open(url, OVERVIEW_LEVEL=niveau) if niveau is not None else rasterio.open(url)
            c[k] = d
            return d
        except rasterio.errors.RasterioIOError as e:
            t = str(e)
            if '404' in t or 'not recognized' in t or 'does not exist' in t or 'No such file' in t:
                _absents.add(url)
                return None
            if essai == 5:
                raise
            time.sleep(1.5 * (essai + 1))


def _lire(d, bandes, x0, y0, w, h):
    for essai in range(6):
        try:
            return d.read(bandes, window=Window(x0, y0, w, h))
        except rasterio.errors.RasterioIOError:
            if essai == 5:
                raise
            time.sleep(1.5 * (essai + 1))


def _echantillon(url_de, cote, lon, lat, bandes, niveau, ordre, defaut):
    """lit les cellules de `cote` degres qui couvrent les points, et rend un tableau (bandes, *forme) en float32"""
    lon, lat = np.asarray(lon), np.asarray(lat)
    out = np.full((len(bandes),) + lon.shape, defaut, 'f4')
    vu = np.zeros(lon.shape, bool)
    for la in range(int(math.floor(lat.min() / cote)) * cote, int(math.floor(lat.max() / cote)) * cote + 1, cote):
        for lo in range(int(math.floor(lon.min() / cote)) * cote, int(math.floor(lon.max() / cote)) * cote + 1, cote):
            m = (lon >= lo) & (lon < lo + cote) & (lat >= la) & (lat < la + cote)
            if not m.any():
                continue
            u = url_de(lo, la)
            d = _ouvrir(u, niveau)
            if d is None:
                continue
            b = d.bounds
            gx = (lon[m] - b.left) / (b.right - b.left) * d.width - .5
            gy = (b.top - lat[m]) / (b.top - b.bottom) * d.height - .5
            x0, y0 = max(0, int(gx.min()) - 1), max(0, int(gy.min()) - 1)
            x1, y1 = min(d.width, int(gx.max()) + 3), min(d.height, int(gy.max()) + 3)
            a = _lire(d, bandes, x0, y0, x1 - x0, y1 - y0)
            gx, gy = np.clip(gx - x0, 0, x1 - x0 - 1), np.clip(gy - y0, 0, y1 - y0 - 1)
            for k in range(len(bandes)):
                s = a[k]
                if ordre == 0:
                    v = s[np.rint(gy).astype('i4'), np.rint(gx).astype('i4')].astype('f4')
                else:
                    ix, iy = np.minimum(gx.astype('i4'), s.shape[1] - 2), np.minimum(gy.astype('i4'), s.shape[0] - 2)
                    ix, iy = np.maximum(ix, 0), np.maximum(iy, 0)
                    fx, fy = (gx - ix).astype('f4'), (gy - iy).astype('f4')
                    s = s.astype('f4')
                    v = (s[iy, ix] * (1 - fx) + s[iy, ix + 1] * fx) * (1 - fy) + (s[iy + 1, ix] * (1 - fx) + s[iy + 1, ix + 1] * fx) * fy
                out[k][m] = v
            vu |= m
    return out, vu


def photo(lon, lat, metres, bandes=(1, 2, 3)):
    """reflectances rouge, vert, bleu (et proche infrarouge : bande 4), 0..1 environ, 0 = pas d'image ; `metres` : finesse utile"""
    niveau = None if metres < 15 else 0 if metres < 30 else 1 if metres < 60 else 2 if metres < 130 else 3
    f = lambda lo, la: ('/vsicurl/https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/%s/ESA_WorldCover_10m_2021_v200_%s_S2RGBNIR.tif' % (nom_geo(lo, la)[:3], nom_geo(lo, la)))
    a, _ = _echantillon(f, 1, lon, lat, list(bandes), niveau, 1, 0)
    return a / 10000


def classes(lon, lat, metres):
    """code WorldCover au plus proche (0 = hors carte, donc pleine mer) ; `metres` : finesse utile"""
    niveau = None if metres < 15 else 0 if metres < 30 else 1 if metres < 60 else 2 if metres < 120 else 3 if metres < 240 else 4
    f = lambda lo, la: '/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_%s_Map.tif' % nom_geo(lo, la)
    a, _ = _echantillon(f, 3, lon, lat, [1], niveau, 0, 0)
    return a[0].astype('u1')


def relief(lon, lat, metres):
    """altitude (m) ; 0 en mer ; GLO-30 sous 60 m de finesse, GLO-90 au-dela, et la ou GLO-30 manque"""
    fin = metres < 60
    r = '30' if fin else '90'
    c = '10' if fin else '30'
    niveau = None if metres < (60 if fin else 180) else 0 if metres < 360 else 1
    def f(lo, la):
        n = 'Copernicus_DSM_COG_%s_%s%02d_00_%s%03d_00_DEM' % (c, 'N' if la >= 0 else 'S', abs(la), 'E' if lo >= 0 else 'W', abs(lo))
        return '/vsicurl/https://copernicus-dem-%sm.s3.amazonaws.com/%s/%s.tif' % (r, n, n)
    a, vu = _echantillon(f, 1, lon, lat, [1], niveau, 1, 0)
    if fin and not vu.all():                         # GLO-30 n'est pas publie partout (Armenie, Azerbaidjan, un bout de Turquie et de Georgie) ; en mer, GLO-90 rend 0 aussi
        g = relief(np.asarray(lon)[~vu], np.asarray(lat)[~vu], 90)
        a[0][~vu] = g
    return a[0]
