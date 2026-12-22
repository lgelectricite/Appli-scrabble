"""Corniche : lieux nommes et belvederes, poses sur la route.
   python3 -I outils/corniche/lieux.py <travail>              ecrit <travail>/corniche/lieux.json
   python3 -I outils/corniche/lieux.py <travail> chercher     propose des belvederes : la ou l'on voit le plus de mer, avec la place de s'arreter
Un lieu : x, y, z au milieu de la voie de droite ; cap = sens de marche (deg, 0 nord, 90 est) ; t, u = troncon et abscisse ;
vue = cap ou regarder (belvederes) ; l, h = largeur et longueur (m) d'une place, dans le repere du cap."""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
from commun import DST, X0, Z0, lire_json, sources
from habillage import Terrain
from planches import Reseau

# id, nom, genre, x, z, options : cap (sens voulu), vue, cible (ce qu'on regarde), l, h, hors (a cote de la route : x, z, cap restent tels quels)
PHARE = (10172, -2318)
LIEUX = [
    ('port-nice', 'Port Lympia', 'port', 6688, -4733, {}),
    ('riquier', 'Riquier', 'gare', 7128, -5738, {}),
    ('observatoire', 'Route de l’Observatoire', 'depart', 7916, -8090, {'cap': 60}),
    ('quatre-chemins', 'Col des Quatre Chemins', 'depart', 8776, -6871, {'cap': 60}),
    ('col-eze', 'Col d’Èze', 'depart', 11390, -8960, {'cap': 60}),
    ('eze-village', 'Èze village', 'village', 12640, -8530, {}),
    ('eze-gare', 'Gare d’Èze', 'gare', 12313, -7690, {}),
    ('turbie', 'La Turbie', 'place', 15639, -10445, {}),
    ('col-villefranche', 'Col de Villefranche', 'depart', 7932, -5660, {'cap': 60}),
    ('villefranche-darse', 'La Darse de Villefranche', 'port', 8600, -4930, {}),
    ('marinieres', 'Plage des Marinières', 'parking', 8960, -5757, {}),
    ('beaulieu-gare', 'Gare de Beaulieu', 'gare', 10340, -5880, {}),
    ('beaulieu-fourmis', 'Baie des Fourmis', 'place', 10420, -5500, {}),
    ('saint-jean-port', 'Port de Saint-Jean', 'port', 10659, -3866, {}),
    ('phare-ferrat', 'Phare du cap Ferrat', 'belvedere', 10230, -2420, {'cible': PHARE}),
    ('capdail-gare', 'Gare de Cap-d’Ail', 'gare', 15324, -7900, {}),
    ('mala', 'Plage Mala', 'parking', 14976, -7998, {}),
    ('fontvieille', 'Fontvieille', 'place', 16950, -8700, {}),
    ('port-hercule', 'Port Hercule', 'port', 17414, -9318, {}),
    ('place-casino', 'Place du Casino', 'place', 17840, -9899, {}),
    ('jardin-exotique', 'Jardin exotique', 'place', 16733, -9020, {}),
    ('quai-nice', 'Quai du bassin de commerce', 'quai', 6906.1, -4212.8, {'hors': 1, 'cap': 103, 'l': 32, 'h': 108}),
    # belvederes : proposes par « chercher », puis choisis pour couvrir chaque route
    ('bv-cap-nice', 'Cap de Nice', 'belvedere', 7560, -3801, {}),
    ('bv-falaises', 'Falaises du mont Boron', 'belvedere', 7463, -4022, {}),
    ('bv-gaton', 'Pointe du Gaton', 'belvedere', 8356, -3480, {}),
    ('bv-madame', 'Au-dessus de la pointe Madame', 'belvedere', 8431, -4283, {}),
    ('bv-darse', 'Au-dessus de la Darse', 'belvedere', 8303, -4955, {}),
    ('bv-marinieres', 'Au-dessus des Marinières', 'belvedere', 9194, -5824, {}),
    ('bv-cap-roux', 'Cap Roux', 'belvedere', 11833, -6873, {}),
    ('bv-calanca', 'La Calanca', 'belvedere', 12544, -7770, {}),
    ('bv-estel', 'Au-dessus du cap Estel', 'belvedere', 13953, -7596, {}),
    ('bv-pissarelles', 'Barre de Pissarelles', 'belvedere', 14484, -7920, {}),
    ('bv-beaulieu', 'Au-dessus de Beaulieu', 'belvedere', 10329, -6733, {}),
    ('bv-fourche-bas', 'Sous le mont Fourche', 'belvedere', 11278, -7558, {}),
    ('bv-duc', 'Vallon du Duc', 'belvedere', 13474, -8450, {}),
    ('bv-fleuri', 'Au-dessus du cap Fleuri', 'belvedere', 15792, -8208, {}),
    ('bv-leuze', 'Mont Leuze', 'belvedere', 10036, -7220, {}),
    ('bv-justice', 'Plateau de la Justice', 'belvedere', 10478, -7476, {}),
    ('bv-fourche', 'Mont Fourche', 'belvedere', 11065, -8060, {}),
    ('bv-simboula', 'Le Simboula', 'belvedere', 13570, -9047, {}),
    ('bv-forna', 'Sous la cime de la Forna', 'belvedere', 14330, -9346, {}),
    ('bv-lacets', 'Lacets de Beaulieu', 'belvedere', 10522, -6586, {}),
    ('bv-loubiere', 'Barre de Loubière', 'belvedere', 15452, -8350, {}),
    ('bv-mules', 'Mont des Mules', 'belvedere', 17358, -10542, {}),
    ('bv-crau', 'Crau de Nao', 'belvedere', 10073, -3091, {}),
    ('bv-condamine', 'Au-dessus de la Condamine', 'belvedere', 17279, -9621, {}),
]


class Vue:
    """combien de mer voit-on d'ici ?"""

    def __init__(self, travail):
        self.mnt, self.mns, _ = sources(travail)
        self.loin = np.load(os.path.join(travail, 'alti8.npy'), mmap_mode='r')
        self.mer = np.load(os.path.join(travail, 'mer8.npy'), mmap_mode='r')

    def ouverture(self, x, z, oeil):
        r = np.concatenate([np.arange(5, 160, 2.5), np.arange(160, 700, 12), np.arange(700, 5000, 50)])
        vu = np.zeros(36, bool)
        a = np.radians(np.arange(36) * 10)
        X, Z = x + np.outer(np.sin(a), r), z - np.outer(np.cos(a), r)
        pres = r < 160
        h = np.empty(X.shape)
        h[:, pres] = self.mns.en(X[:, pres], Z[:, pres])
        i, j = np.clip(((Z + 20480) / 8).astype(int), 0, self.loin.shape[0] - 1), np.clip(((X + 28672) / 8).astype(int), 0, self.loin.shape[1] - 1)
        g = np.asarray(self.loin[i, j])
        g = np.where((g < -50) | np.isnan(g), 0, g)
        h = np.where(pres[None] & ~np.isnan(h), h, g)
        m = np.asarray(self.mer[i, j])
        t = (h - oeil) / r
        haut = np.maximum.accumulate(t, 1)
        prec = np.concatenate([np.full((36, 1), -9.), haut[:, :-1]], 1)
        n = (m & (t >= prec - 1e-6) & (r > 60)).sum(1)
        return n                                       # par cap de 10 degres : nombre d'echantillons de mer vus


def cap(t, s=1):
    return math.degrees(math.atan2(t[0] * s, -t[1] * s)) % 360


def ecart(a, b):
    return abs((a - b + 180) % 360 - 180)


def poser(N, T, x, z, veut=None, classes=(0, 1), y=None):
    """milieu de la voie de droite, dans le sens voulu si la rue le permet"""
    R = N.R
    ok = np.isin(R['cl'][T['tr']], classes) & ((R['dr'].astype(int) & 1) == 0)
    d = np.hypot(N.p[:, 0] - x, N.p[:, 1] - z) + np.where(ok, 0, 1e6)
    i = int(d.argmin())
    t = int(T['tr'][i])
    sens = []
    if R['vd'][t]:
        sens.append(1)
    if R['vi'][t]:
        sens.append(-1)
    s = min(sens, key=lambda v: ecart(cap(T['t'][i], v), veut)) if veut is not None else sens[0]
    demi = N.ld[i] if s > 0 else N.lg[i]
    if R['vd'][t] and R['vi'][t]:
        d = s * min(demi / 2 + .1, max(demi - 1.35, demi / 2))
    else:
        d = (N.ld[i] - N.lg[i]) / 2
    p = N.p[i] + N.n[i] * d
    u = (i - N.deb[t]) * N.lo[t] / max(1, N.deb[t + 1] - N.deb[t] - 1)
    return i, {'x': round(float(p[0]), 2), 'y': round(float(N.y[i] + d * N.dv[i]), 2), 'z': round(float(p[1]), 2), 'cap': round(cap(T['t'][i], s), 1), 't': t, 'u': round(float(u), 2)}


def outils(N):
    return {'tr': np.repeat(np.arange(N.nt), np.diff(N.deb)), 't': np.stack([N.n[:, 1], -N.n[:, 0]], 1)}


def chercher(travail):
    N = Reseau()
    T = outils(N)
    V = Vue(travail)
    its = lire_json(os.path.join(travail, 'corniche', 'itineraires.json'))
    parks = [q for q in lire_json(os.path.join(travail, 'corniche', 'topo', 'equipement_de_transport.json')) if q['properties']['nature'] in ('Parking', 'Aire de repos ou de service')]
    from commun import monde
    import shapely.geometry as sg
    pk = np.array([monde((sg.shape(q['geometry']).centroid.x, sg.shape(q['geometry']).centroid.y))[:2] for q in parks])
    out = []
    for o in its:
        I = np.concatenate(N.points(o['troncons']))
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(N.p[I], axis=0).T))])
        c = []
        for q in range(0, len(I), 12):
            i = I[q]
            if N.R['dr'][i] & 1 or not (N.R['vd'][T['tr'][i]] and N.R['vi'][T['tr'][i]]):
                continue
            place = []
            for sg_, w, a in ((1, N.ld, N.ad), (-1, N.lg, N.ag)):
                j = np.arange(max(N.deb[T['tr'][i]], i - 5), min(N.deb[T['tr'][i] + 1], i + 6))
                place.append(float(np.median(w[j] + a[j])))
            n = V.ouverture(*N.p[i], N.y[i] + 1.6)
            k = (n > 1).sum()
            dp = float(np.hypot(*(pk - N.p[i]).T).min())
            c.append((k + min(6, n.sum() / 60) + min(3, max(place) - 4) + (3 if dp < 45 else 0), q, k, int(n.sum()), max(place), dp, int(np.argmax(ndimage.uniform_filter1d(n.astype(float), 5, mode='wrap'))) * 10))
        c.sort(reverse=True)
        pris = []
        for a in c:
            if a[2] < 6 or any(abs(s[a[1]] - s[b[1]]) < 500 for b in pris):
                continue
            pris.append(a)
            if len(pris) > 7:
                break
        for a in sorted(pris, key=lambda a: a[1]):
            p = N.p[I[a[1]]]
            print('%-8s q %5d  xz %d,%d  y %.0f  caps de mer %d  force %d  place %.1f m  parking %.0f m  regard %d' % (o['id'], s[a[1]], p[0], p[1], N.y[I[a[1]]], a[2], a[3], a[4], a[5], a[6]))


def ecrire(travail):
    N = Reseau()
    T = outils(N)
    V = Vue(travail)
    S = Terrain()
    r = []
    for idl, nom, genre, x, z, o in LIEUX:
        i, l = poser(N, T, x, z, o.get('cap'))
        d = math.hypot(l['x'] - x, l['z'] - z)
        l = dict({'id': idl, 'nom': nom, 'genre': genre}, **l)
        if genre == 'belvedere' or 'vue' in o:
            n = V.ouverture(l['x'], l['z'], l['y'] + 1.6)
            v = int(np.argmax(ndimage.uniform_filter1d(n.astype(float), 7, mode='wrap'))) * 10
            if 'cap' not in o:                          # on s'arrete du cote de la mer : la vue a droite
                l.update(poser(N, T, x, z, v - 90)[1])
            l['vue'] = o.get('vue', v)
            if 'cible' in o:
                l['vue'] = round(cap((o['cible'][0] - l['x'], o['cible'][1] - l['z'])))
        if o.get('hors'):
            l.update(x=x, z=z, cap=o['cap'], y=round(float(S.en(x, z)), 2))
        for k in 'lh':
            if k in o:
                l[k] = o[k]
        r.append(l)
        print('%-20s %-10s ecart %5.1f m  %s' % (idl, genre, d, {k: v for k, v in l.items() if k not in ('id', 'nom', 'genre')}))
    with open(os.path.join(travail, 'corniche', 'lieux.json'), 'w', encoding='utf8') as f:
        json.dump(r, f, ensure_ascii=False)


if __name__ == '__main__':
    (chercher if len(sys.argv) > 2 else ecrire)(sys.argv[1])
