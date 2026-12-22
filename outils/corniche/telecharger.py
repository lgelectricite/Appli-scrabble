#!/usr/bin/env python3
"""
GGgames - Corniche (jeu de voiture) : telechargement des donnees ouvertes de l'IGN.

    python3 -I outils/corniche/telecharger.py <travail> [topo] [carres] [fin]

  topo    objets de la BD TOPO (WFS) : routes en 3D, batiments, ouvrages, voies ferrees, reperes
  carres  la rangee nord qui manque au decor commun : photo a 1 m (ortho1) et relief a 2 m (alti2)
  fin     le long des routes seulement (tuiles.json, ecrit par « routes.py <travail> choix ») :
          LiDAR HD a 0,5 m (terrain nu « mnt », surface « mns ») et photo a 0,25 m (« photo »)

<travail> est le dossier deja rempli par outils/cote-azur/telecharger.py. Tout va dans <travail>/corniche/,
sauf les carres du nord qui completent <travail>/ortho1 et <travail>/alti2.
Sources : IGN, BD TOPO, BD ORTHO, RGE ALTI et LiDAR HD, Licence Ouverte 2.0 (voir data/corniche/CREDITS.md).
Reprise automatique : un fichier deja la n'est pas retelecharge. Une reponse n'est gardee que si elle est entiere.
"""
import json, os, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

WMS = 'https://data.geopf.fr/wms-r/wms'
WFS = 'https://data.geopf.fr/wfs/ows'
AGENT = {'User-Agent': 'decor-carte/1.0'}
CX, CY = 1038672, 6293480                                   # origine du monde (Lambert 93)
# la zone du jeu : 6 x 5 carres de 2 048 m, plus la rangee de mer que rien n'utilise
ZONE = (1044816, 6293480, 1057104, 6305768)
NORD = (1044816, 6303720, 1057104, 6305768)

COUCHES = {
    'troncon_de_route': 'nature,nom_collaboratif_gauche,importance,fictif,position_par_rapport_au_sol,etat_de_l_objet,'
                        'nombre_de_voies,largeur_de_chaussee,prive,sens_de_circulation,urbain,vitesse_moyenne_vl,'
                        'acces_vehicule_leger,cpx_numero,cpx_toponyme_route_nommee,precision_altimetrique',
    'construction_lineaire': 'nature,nature_detaillee,toponyme,importance',
    'construction_surfacique': 'nature,nature_detaillee,toponyme',
    'construction_ponctuelle': 'nature,nature_detaillee,hauteur,toponyme',
    'troncon_de_voie_ferree': 'nature,position_par_rapport_au_sol,nombre_de_voies,electrifie',
    'equipement_de_transport': 'nature,nature_detaillee,toponyme',
    'detail_orographique': 'nature,toponyme',
    'terrain_de_sport': 'nature',
    'cimetiere': 'nature',
    'batiment': 'nature,usage_1,usage_2,hauteur,nombre_d_etages,construction_legere,altitude_minimale_sol,'
                'altitude_minimale_toit,altitude_maximale_toit,date_d_apparition,nombre_de_logements,'
                'materiaux_de_la_toiture',
}


def lire(url, essais=5):
    for k in range(essais):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=180) as r:
                d = r.read()
                if r.status != 200 or not d or b'ExceptionReport' in d[:400] or b'ServiceException' in d[:600]:
                    raise IOError('reponse inattendue ' + repr(d[:200]))
                return d
        except Exception as e:
            if k == essais - 1:
                raise
            time.sleep(2 ** (k + 1))


def poser(chemin, d):
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    with open(chemin + '.part', 'wb') as f:
        f.write(d)
    os.replace(chemin + '.part', chemin)


def image(tache):
    chemin, couche, bbox, px, sorte = tache
    if os.path.exists(chemin) and os.path.getsize(chemin) > 0:
        return 0
    fmt = 'image/jpeg' if sorte == 'jpg' else 'image/x-bil;bits=32'
    q = {'SERVICE': 'WMS', 'VERSION': '1.3.0', 'REQUEST': 'GetMap', 'LAYERS': couche,
         'STYLES': 'normal' if couche.startswith('ELEVATION') else '', 'CRS': 'EPSG:2154',
         'BBOX': ','.join(str(v) for v in bbox), 'WIDTH': px, 'HEIGHT': px, 'FORMAT': fmt}
    for k in range(4):
        d = lire(WMS + '?' + urllib.parse.urlencode(q, safe=':;/=,'))
        if (sorte == 'bil' and len(d) == px * px * 4) or (sorte == 'jpg' and d[:2] == b'\xff\xd8' and d[-2:] == b'\xff\xd9'):
            poser(chemin, d)
            return 1
        time.sleep(3)
    raise IOError('image incomplete ' + chemin)


def images(nom, taches):
    t0, n = time.time(), 0
    with ThreadPoolExecutor(5) as ex:
        for k, r in enumerate(ex.map(image, taches)):
            n += r
            if k % 50 == 49:
                print('  ', nom, k + 1, '/', len(taches), round(time.time() - t0), 's', flush=True)
    print(nom, len(taches), 'images,', n, 'nouvelles', flush=True)


def entites(couche, champs, dst, page=5000):
    chemin = os.path.join(dst, 'topo', couche + '.json')
    if os.path.exists(chemin):
        print(couche, 'deja la', flush=True)
        return
    base = {'SERVICE': 'WFS', 'VERSION': '2.0.0', 'TYPENAMES': 'BDTOPO_V3:' + couche,
            'BBOX': ','.join(str(v) for v in ZONE) + ',EPSG:2154'}
    hits = lire(WFS + '?' + urllib.parse.urlencode(dict(base, REQUEST='GetFeature', RESULTTYPE='hits'), safe=':,'))
    total = int(re.search(rb'numberMatched="(\d+)"', hits).group(1))

    def une(i):
        q = dict(base, REQUEST='GetFeature', OUTPUTFORMAT='application/json', SRSNAME='EPSG:2154', COUNT=page,
                 STARTINDEX=i, SORTBY='cleabs', PROPERTYNAME='cleabs,' + champs + ',geometrie')
        return json.loads(lire(WFS + '?' + urllib.parse.urlencode(q, safe=':,/')))['features']
    with ThreadPoolExecutor(3) as ex:
        pages = list(ex.map(une, range(0, total, page)))
    vus, out = set(), []
    for p in pages:
        for f in p:
            c = f['properties'].get('cleabs') or f['id']
            if c not in vus and f['geometry']:
                vus.add(c)
                out.append({'properties': dict(f['properties'], cleabs=c), 'geometry': f['geometry']})
    if len(vus) < total * .995:
        raise IOError('%s : %d objets recus sur %d' % (couche, len(vus), total))
    poser(chemin, json.dumps(out, ensure_ascii=False, separators=(',', ':')).encode('utf8'))
    print(couche, total, 'objets', flush=True)


def main():
    travail = os.path.abspath(sys.argv[1])
    dst = os.path.join(travail, 'corniche')
    lots = sys.argv[2:] or ['topo', 'carres']
    O, E = 'HR.ORTHOIMAGERY.ORTHOPHOTOS', 'ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES'
    L = 'IGNF_LIDAR-HD_%s_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93'
    if 'topo' in lots:
        for c, champs in COUCHES.items():
            entites(c, champs, dst)
    if 'carres' in lots:
        t = []
        for x in range(NORD[0], NORD[2], 2048):
            b = (x, NORD[1], x + 2048, NORD[3])
            t.append((os.path.join(travail, 'ortho1', '%d_%d.jpg' % (x, NORD[1])), O, b, 2048, 'jpg'))
            t.append((os.path.join(travail, 'alti2', '%d_%d.bil' % (x, NORD[1])), E, b, 1024, 'bil'))
        images('carres du nord', t)
    if 'fin' in lots:
        l = json.load(open(os.path.join(dst, 'tuiles.json'), encoding='utf8'))
        t = []
        for i, j in l:
            x, y = ZONE[0] + 512 * i, ZONE[3] - 512 * (j + 1)
            b = (x, y, x + 512, y + 512)
            t.append((os.path.join(dst, 'mnt', '%d_%d.bil' % (i, j)), L % 'MNT', b, 1024, 'bil'))
            t.append((os.path.join(dst, 'mns', '%d_%d.bil' % (i, j)), L % 'MNS', b, 1024, 'bil'))
            t.append((os.path.join(dst, 'photo', '%d_%d.jpg' % (i, j)), O, b, 2048, 'jpg'))
        images('le long des routes', t)
    print('FINI', flush=True)


if __name__ == '__main__':
    main()
