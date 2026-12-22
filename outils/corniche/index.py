#!/usr/bin/env python3
"""GGgames - Corniche, D6 : data/corniche/corniche.json, l'index de tout.
    python3 -I outils/corniche/index.py <travail>
Lit <travail>/corniche/reseau.pkl, itineraires.json, lieux.json et ce qui est dans data/corniche/. Erreur si le total passe 25 Mo."""
import datetime, json, os, pickle, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import DST, lire_json, lire_paquet
from noms import reprendre

PLAFOND = 25e6


def fichiers():
    f = {}
    for d, _, l in os.walk(DST):
        for n in l:
            c = os.path.relpath(os.path.join(d, n), DST).replace(os.sep, '/')
            if c in ('corniche.json', 'CREDITS.md') or n.startswith('.'):
                continue
            f[c] = os.path.getsize(os.path.join(d, n))
    return dict(sorted(f.items()))


if __name__ == '__main__':
    t = os.path.join(sys.argv[1], 'corniche')
    with open(os.path.join(t, 'reseau.pkl'), 'rb') as fp:                 # ecrit par routes.py, sur cette machine
        D = pickle.load(fp)
    sect = {}
    for n in sorted(os.listdir(os.path.join(DST, 's'))):
        sect[n[:-4]] = lire_paquet(os.path.join(DST, 's', n))['meta']['tuiles']
    tunnels = [{'nom': reprendre(a['nom']), 'long': round(a['long']), 'lampes': 'led' if a['long'] > 250 else 'sodium', 'gabarit': 4.6} for a in D['tunnels']]
    it = lire_json(os.path.join(t, 'itineraires.json'))
    lieux = lire_json(os.path.join(t, 'lieux.json'))
    noms = [a['id'] for a in lieux]
    assert len(set(noms)) == len(noms), 'lieu en double'
    j = {'version': int(datetime.date.today().strftime('%y%m%d')), 'zone': {'x0': 6144, 'z0': -12288, 'l': 12288, 'h': 10240}, 'secteur': 2048, 'tuile': 512, 'marge': 4,
         'secteurs': sect, 'rues': [reprendre(n) for n in D['noms']], 'numeros': D['nums'], 'tunnels': tunnels, 'itineraires': it, 'lieux': lieux, 'fichiers': fichiers()}
    s = json.dumps(j, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(DST, 'corniche.json'), 'w', encoding='utf8') as f:
        f.write(s)
    g = {}
    for c, o in j['fichiers'].items():
        k = c.split('/')[0]
        g[k] = g.get(k, 0) + o
    total = sum(g.values()) + len(s.encode())
    print('corniche.json %d Ko,' % (len(s.encode()) // 1024), len(D['noms']), 'rues,', len(tunnels), 'tunnels,', len(lieux), 'lieux,', sum(len(v) for v in sect.values()), 'tuiles')
    print('poids (Mo) :', {k: round(v / 1e6, 2) for k, v in g.items()}, 'total %.2f' % (total / 1e6))
    if total > PLAFOND:
        raise SystemExit('trop lourd : %.2f Mo, plafond %.0f' % (total / 1e6, PLAFOND / 1e6))
