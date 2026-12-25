#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : l'ILS de chaque bout de piste et l'altitude de securite, etape 3.

  python3 approches.py <travail> [ancien aeroports.pkl]      avec l'ancienne liste : ne recalcule que ce qui a change depuis

Pour chaque sens d'atterrissage : la pente du plan de descente (3 degres, davantage quand une colline l'exige) et la distance
jusqu'ou l'axe est degage. Pour chaque terrain : l'altitude sure a 25 km a la ronde. Ecrit <travail>/approches.pkl :
{id: dict(sur=metres, sens=[[(pente en degres ou 0, portee en metres), (…)] par piste])}
"""
import math, pickle, sys, time
import numpy as np
from concurrent.futures import ThreadPoolExecutor
import sources as S

D = np.arange(500, 24001, 250.0)
MARGE = np.interp(D, [500, 1500, 4000, 9000], [16, 40, 90, 110])


def sens(sx, sz, y, ux, uz):
    """approche vers le seuil (sx, sz, y) ; (ux, uz) : direction du vol a l'atterrissage"""
    L = []
    for l in (-1, 0, 1):
        e = l * (90 + .035 * D)
        L.append((sx - ux * D - uz * e, sz - uz * D + ux * e))
    x, z = np.stack([a for a, _ in L]), np.stack([b for _, b in L])
    lon, lat = S.vers_geo(x, z)
    h = np.maximum(S.relief(lon, lat, 200), 0)
    h = np.maximum(h[1], np.maximum(h[0], h[2]) - 25)
    a = np.degrees(np.arctan((h + MARGE - y) / (D + 300)))
    cum = np.maximum.accumulate(np.maximum(a, 0))

    def portee(p, mini):
        k = np.where(cum <= p + 1e-6)[0]
        return D[k[-1]] if k.size and D[k[-1]] >= mini else 0
    for p, mini in ((3.0, 9000), (3.5, 9000), (4.0, 8000), (4.5, 8000), (5.0, 7000), (5.5, 6000), (6.0, 4500), (6.5, 3000), (6.5, 1500)):
        d = portee(p, mini)
        if d:
            # la pente juste necessaire, arrondie au dixieme superieur
            q = max(3.0, math.ceil(float(cum[D <= d].max()) * 10 - 1e-6) / 10)
            return round(min(p, q), 1), float(d)
    return 0.0, 0.0


def main(W, ancien=None):
    A = pickle.load(open(W + '/aeroports.pkl', 'rb'))
    t = time.time()
    G = [(math.cos(a), math.sin(a)) for a in np.linspace(0, 2 * math.pi, 24, endpoint=False)]

    def un(a):
        for essai in range(4):
            try:
                r = []
                for p in a['pistes']:
                    u = (p['b'] - p['a']) / math.hypot(*(p['b'] - p['a']))
                    r.append([sens(*p['a'], p['ya'], *u), sens(*p['b'], p['yb'], *(-u))])
                R = np.arange(1000, 25001, 1500.0)
                x = np.array([a['x'] + c * R for c, s in G])
                z = np.array([a['z'] + s * R for c, s in G])
                lon, lat = S.vers_geo(x, z)
                m = float(S.relief(lon, lat, 200).max())
                return dict(sur=math.ceil((m + 330) / 50) * 50, sens=r)
            except Exception as e:
                err = e
                time.sleep(4 * (essai + 1))
        print('ECHEC', a['id'], repr(err)[:160], flush=True)
        return None
    out = {}
    if ancien:
        cle = lambda a: [tuple(np.round([*p['a'], p['ya'], *p['b'], p['yb']], 1)) for p in a['pistes']]
        vieux, faits = {a['id']: cle(a) for a in pickle.load(open(W + '/' + ancien, 'rb'))}, pickle.load(open(W + '/approches.pkl', 'rb'))
        out = {a['id']: faits[a['id']] for a in A if faits.get(a['id']) and vieux.get(a['id']) == cle(a)}
        print(len(out), 'terrains deja faits', flush=True)
    # voisins ensemble : les memes fichiers de relief servent plusieurs fois
    o = sorted((k for k in range(len(A)) if A[k]['id'] not in out), key=lambda k: (int(A[k]['lat'] // 1), int(A[k]['lon'] // 1)))
    with ThreadPoolExecutor(8) as ex:
        for k, r in enumerate(ex.map(lambda i: un(A[i]), o)):
            out[A[o[k]]['id']] = r
            if k % 500 == 0:
                print(k, len(o), '%.0f s' % (time.time() - t), flush=True)
    pickle.dump(out, open(W + '/approches.pkl', 'wb'))
    v = [s for r in out.values() if r for p in r['sens'] for s in p]
    print('FINI', len(v), 'sens ;', 'a 3 degres', sum(p == 3 for p, _ in v), 'plus raides', sum(p > 3 for p, _ in v), 'barres par le relief', sum(p == 0 for p, _ in v), '%.0f s' % (time.time() - t))


if __name__ == '__main__':
    main(*sys.argv[1:3])
