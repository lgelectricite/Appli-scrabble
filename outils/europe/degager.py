#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : reporte dans approches.pkl les pentes et les portees relues sur le sol definitif par degager.js.

  python3 degager.py <travail> <degage.json> [autre.json...]        puis base.py, qui refait l'index (les details et les tuiles ne changent pas)
"""
import json, pickle, sys


def main(W, *fichiers):
    A, P = (pickle.load(open('%s/%s.pkl' % (W, n), 'rb')) for n in ('aeroports', 'approches'))
    N = {}
    for f in fichiers:
        N.update(json.load(open(f)))
    change, vus = 0, 0
    for a in A:
        for k, p in enumerate(a['pistes']):
            neuf = N.get('%s-%s-%s' % (a['id'], *p['noms']))
            if not neuf:
                continue
            vus += 1
            for s in (0, 1):
                x = tuple(float(v) for v in neuf[s])
                if x != tuple(P[a['id']]['sens'][k][s]):
                    P[a['id']]['sens'][k][s] = x
                    change += 1
    assert vus == len(N), 'des pistes inconnues : la base et approches.pkl ne vont pas ensemble'
    pickle.dump(P, open(W + '/approches.pkl', 'wb'))
    print(vus, 'pistes,', change, 'sens changes')


if __name__ == '__main__':
    main(*sys.argv[1:])
