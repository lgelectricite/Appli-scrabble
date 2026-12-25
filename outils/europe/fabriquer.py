#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : toutes les tuiles (format : docs/EUROPE.md).

  python3 fabriquer.py <travail> plan                 ce qu'il faut fabriquer, et combien
  python3 fabriquer.py <travail> calculer [k n]       fabrique ce qui manque dans <travail>/tuiles (k-ieme partie sur n) ; se reprend
  python3 fabriquer.py <travail> hauts                les etages 6 a 9, par reduction de l'etage 5
  python3 fabriquer.py <travail> assembler <sortie>   range tout en familles : <sortie>/t/<n>/<i>/<j>.bin, et <travail>/familles.pkl
  python3 fabriquer.py <travail> perimees <ancien.pkl>   efface les tuiles dont les pistes ont change depuis cet ancien aeroports.pkl
  python3 fabriquer.py <travail> azur <sortie>        <sortie>/azur.webp : le carre de data/cote-azur/loin.webp, aux couleurs de l'Europe

Couverture : l'Europe entiere a 64 m par pixel, la France a 32 m, les abords des aeroports de 32 a 8 m, le reste
(Afrique du Nord, Russie, Proche-Orient) a 128 ou 256 m.
"""
import collections, math, os, pickle, shutil, sys, time, zlib
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from scipy import ndimage
import sources as S
import tuile as T

EUROPE = set('FR ES IT DE GB IE PT GR RO BG HU AT HR CZ RS SK CH BE NL LU SI ME MK AL XK BA NO DK PL SE FI EE LV LT IS CY MT UA BY MD TR AX FO IM JE GG GI MC AD SM VA LI'.split())
PROCHE = set('FR MC CH BE LU'.split())
CENTRE = (-150000.0, -250000.0)                      # le coeur de la France : on fabrique du plus proche au plus lointain
#          (cote, bout) en metres autour de la piste, aux niveaux 0, 1 et 2
ZONES = {
    'loin': {'G': [(350, 300), (2000, 2500), (6000, 8000)], 'A': [None, (1200, 1500), (3000, 4000)], 'B': [None, (200, 100), None], 'C': [None] * 3},
    'pres': {'G': [(700, 900), (3500, 3500), (9000, 11000)], 'A': [(400, 400), (2500, 3000), (6000, 8000)], 'B': [None, (900, 900), (2500, 2500)], 'C': [None, (150, 100), None]},
}


def classe(a):
    dur = [p['lg'] for p in a['pistes'] if p['surface'] == 0]
    m = max(dur or [0])
    return 'G' if a['genre'] == 2 else 'A' if (a['genre'] == 1 and m >= 1500) or (a['ligne'] and m >= 1000) else 'B' if m >= 700 else 'C'


def couvre(n, p, cote, bout):
    """tuiles de niveau n sous le rectangle elargi de la piste"""
    c = 4096.0 * 2 ** n
    (ax, az), (bx, bz) = p['bouts']
    l = math.hypot(bx - ax, bz - az)
    ux, uz = (bx - ax) / l, (bz - az) / l
    s = set()
    for a in np.unique(np.append(np.arange(-bout, l + bout, c / 4), l + bout)):
        for b in np.unique(np.append(np.arange(-cote, cote, c / 4), cote)):
            s.add((int((ax + ux * a - uz * b) // c), int((az + uz * a + ux * b) // c)))
    return s


def plan(W, base='aeroports.pkl'):
    A = pickle.load(open(W + '/' + base, 'rb'))
    d = np.load(W + '/brut/masque.npz')
    m, X0, Z0, P = d['m'], int(d['X0']), int(d['Z0']), int(d['P'])
    pays = np.load(W + '/brut/pays.npz')['pays']
    noms = pickle.load(open(W + '/brut/pays_noms.pkl', 'rb'))
    lut = lambda s: np.array([noms.get(k, ('',))[0] in s for k in range(max(noms) + 1)])[pays]
    terre = (m != 0) & (m != 80)
    eu = lut(EUROPE) & terre
    fr = lut({'FR', 'MC'}) & terre
    loin = ndimage.distance_transform_edt(~eu) * P     # distance a l'Europe, en metres
    aero = np.ones(m.shape, bool)
    for a in A:
        if a['cp'] not in EUROPE and a['genre'] >= 1:
            y, x = int((a['z'] - Z0) // P), int((a['x'] - X0) // P)
            if 0 <= y < m.shape[0] and 0 <= x < m.shape[1]:
                aero[y, x] = False
    pres = ndimage.distance_transform_edt(aero) * P

    def tuiles(n, g):
        k = 4096 * 2 ** n // P
        h, w = g.shape[0] // k, g.shape[1] // k
        ys, xs = np.nonzero(g[:h * k, :w * k].reshape(h, k, w, k).any((1, 3)))
        return {(int(x + X0 // (P * k)), int(y + Z0 // (P * k))) for y, x in zip(ys, xs)}
    N = {5: tuiles(5, terre), 4: tuiles(4, terre & ((loin < 100000) | (pres < 40000))), 3: tuiles(3, eu), 2: tuiles(2, fr), 1: set(), 0: set()}
    utile5 = tuiles(5, terre & ((loin < 350000) | (pres < 120000)))
    pistes = collections.defaultdict(list)
    for a in A:
        for p in a['pistes']:
            q = dict(a=(p['a'][0], p['a'][1], p['ya']), b=(p['b'][0], p['b'][1], p['yb']), largeur=p['largeur'])
            for n in range(5):
                c = 4096 * 2 ** n
                marge = max(400, 5 * c / 128)
                x0, x1 = sorted((p['a'][0], p['b'][0]))
                z0, z1 = sorted((p['a'][1], p['b'][1]))
                for i in range(int((x0 - marge) // c), int((x1 + marge) // c) + 1):
                    for j in range(int((z0 - marge) // c), int((z1 + marge) // c) + 1):
                        pistes[n, i, j].append(q)
        if a['cp'] not in EUROPE and not (a['ligne'] and a['genre'] >= 1):
            continue
        cl = classe(a)
        R = ZONES['pres' if a['cp'] in PROCHE else 'loin'][cl]
        for p in a['pistes']:
            if p['surface'] == 0 or cl == 'C' or p['lg'] > 900:
                for n in (0, 1, 2):
                    if R[n]:
                        N[n] |= couvre(n, p, *R[n])
    # une fille n'existe que si sa mere existe
    for n in range(0, 5):
        N[n + 1] |= {(i >> 1, j >> 1) for i, j in N[n]}
    return dict(N=N, pistes=dict(pistes), utile5=utile5 | {(i >> 1, j >> 1) for i, j in N[4]}, terre3=tuiles(3, terre), grille=(X0, Z0, P))


def chemin(W, n, i, j):
    return '%s/tuiles/%d/%d_%d.pkl' % (W, n, i, j)


def une(W, n, i, j, pistes):
    f = chemin(W, n, i, j)
    if os.path.exists(f):
        return 0
    sol = T.eau_et_sol(n, i, j)
    if sol['d'].max() < 0 and sol['d'].max() < -14:
        r = 'mer'
    else:
        h = T.poser(T.altitudes(n, i, j), sol['d'])
        eau = T.noeuds(sol['d']) < 0
        L = pistes.get((n, i, j))
        if L:
            h = T.aplanir(h, n, i, j, L, eau)
        p = T.photo(n, i, j, sol, h)
        garde = h
        if n <= 1:
            k = 2 - n
            I, J = i >> k, j >> k
            s2 = T.eau_et_sol(2, I, J)
            g = T.poser(T.altitudes(2, I, J), s2['d'])
            if pistes.get((2, I, J)):
                g = T.aplanir(g, 2, I, J, pistes[2, I, J], T.noeuds(s2['d']) < 0)
            if T.pareil(h, T.agrandir(g, i, j, k), n):
                garde = None
        r = T.coder(n, p, garde, sol)
        if n == 5:                                   # de quoi faire les etages au-dessus et la carte
            r['reduit'] = (T._bloc(p.astype('f4'), 2).round().astype('u1'), h[::2, ::2].astype('f4'), T._bloc((sol['d'] > 0).astype('f4'), 2).astype('f2'), T._bloc(sol['bati'].astype('f4'), 1).astype('u1'))
    os.makedirs(os.path.dirname(f), exist_ok=True)
    with open(f + '.t%d' % os.getpid(), 'wb') as o:
        pickle.dump(r, o)
    os.replace(f + '.t%d' % os.getpid(), f)
    return 1


def ordre(N):
    L = []
    for n in N:
        c = 4096.0 * 2 ** n
        for i, j in N[n]:
            d = math.hypot((i + .5) * c - CENTRE[0], (j + .5) * c - CENTRE[1])
            L.append(((0, 0, d) if n == 5 else (1 + int(d // 450000), -n, d), n, i, j))
    L.sort()
    return [q[1:] for q in L]


def calculer(W, partie, sur, fils):
    p = plan(W)
    L = [q for q in ordre(p['N'])]
    L = [q for k, q in enumerate(L) if k % sur == partie and not os.path.exists(chemin(W, *q))]
    print(len(L), 'tuiles a faire', flush=True)
    t, fait, rate = time.time(), 0, 0

    def un(q):
        for essai in range(3):
            try:
                return une(W, *q, p['pistes'])
            except Exception as e:                   # le reseau : on y reviendra
                err = e
                time.sleep(5 * (essai + 1))
        print('ECHEC', q, repr(err)[:200], flush=True)
        return -1
    with ThreadPoolExecutor(fils) as ex:
        for k, r in enumerate(ex.map(un, L)):
            fait += r > 0
            rate += r < 0
            if k % 100 == 99:
                print(k + 1, '/', len(L), 'niveau', L[k][0], '%.2f par s' % ((k + 1) / (time.time() - t)), 'rates', rate, flush=True)
    print('FINI', fait, rate, '%.0f s' % (time.time() - t), flush=True)


def hauts(W):
    """etages 6 a 9 : quatre tuiles reduites de moitie font la tuile du dessus"""
    p = plan(W)
    mer = (np.broadcast_to(np.rint(T.MER * 255).astype('u1'), (256, 256, 3)), np.zeros((65, 65), 'f4'), np.zeros((256, 256), 'f4'), np.zeros((128, 128), 'u1'))
    bas = {}
    for i, j in p['N'][5]:
        r = pickle.load(open(chemin(W, 5, i, j), 'rb'))
        bas[i, j] = r['reduit'] if isinstance(r, dict) else None
    for n in range(6, 10):
        ici = {}
        for I, J in sorted({(i >> 1, j >> 1) for (i, j), q in bas.items() if q is not None}):
            ph, h, te, ba = np.empty((512, 512, 3), 'u1'), np.zeros((129, 129), 'f4'), np.empty((512, 512), 'f4'), np.empty((256, 256), 'f4')
            for k in range(4):
                a, b = k & 1, k >> 1
                q = bas.get((2 * I + a, 2 * J + b)) or mer
                ph[b * 256:b * 256 + 256, a * 256:a * 256 + 256] = q[0]
                h[b * 64:b * 64 + 65, a * 64:a * 64 + 65] = np.maximum(q[1], h[b * 64:b * 64 + 65, a * 64:a * 64 + 65])
                te[b * 256:b * 256 + 256, a * 256:a * 256 + 256] = q[2]
                ba[b * 128:b * 128 + 128, a * 128:a * 128 + 128] = q[3]
            sec = te > .5
            d = np.where(sec, ndimage.distance_transform_edt(sec) - .5, .5 - ndimage.distance_transform_edt(~sec)) if sec.any() and not sec.all() else np.full(sec.shape, 99.0 if sec.all() else -99.0)
            sol = dict(eau=np.clip(np.rint(128 + 8 * T._bloc(ndimage.gaussian_filter(d, .7), 2)), 0, 255).astype('u1'), bati=np.rint(T._bloc(ba, 2)).astype('u1'))
            r = T.coder(n, ph, h, sol)
            f = chemin(W, n, I, J)
            os.makedirs(os.path.dirname(f), exist_ok=True)
            pickle.dump(r, open(f, 'wb'))
            ici[I, J] = (np.rint(T._bloc(ph.astype('f4'), 2)).astype('u1'), h[::2, ::2], T._bloc(te, 2), np.rint(T._bloc(ba, 2)).astype('u1'))
        print('niveau', n, len(ici), 'tuiles', flush=True)
        bas = ici


def assembler(W, sortie, partiel=False):
    """les familles : le fichier de la mere (n, i, j) porte ses quatre filles de niveau n - 1"""
    p = plan(W)
    N = dict(p['N'])
    N[5] = N[5] & p['utile5'] if not partiel else N[5]
    for n in range(6, 10):
        d = W + '/tuiles/%d' % n
        N[n] = {tuple(int(q) for q in f[:-4].split('_')) for f in os.listdir(d) if f.endswith('.pkl')}
    X0, Z0, P = p['grille']
    m = np.load(W + '/brut/masque.npz')['m']
    terre = np.pad(((m != 0) & (m != 80)).astype('i4').cumsum(0).cumsum(1), ((1, 0), (1, 0)))

    def seche(n, i, j):
        """y a-t-il de la terre dans cette tuile ? (carte au kilometre)"""
        k = 4096 * 2 ** n // P
        x0, z0 = (i * 4096 * 2 ** n - X0) // P, (j * 4096 * 2 ** n - Z0) // P
        a, b, c, e = (int(np.clip(v, 0, l)) for v, l in ((x0, m.shape[1]), (z0, m.shape[0]), (x0 + k, m.shape[1]), (z0 + k, m.shape[0])))
        return terre[e, c] - terre[b, c] - terre[e, a] + terre[b, a] > 0
    if os.path.isdir(sortie + '/t'):
        shutil.rmtree(sortie + '/t')
    L, total, manque, detail = [], 0, 0, collections.Counter()
    for n in range(1, 11):
        for i, j in sorted({(a >> 1, b >> 1) for a, b in N[n - 1]}):
            E = []
            for k in range(4):
                a, b = 2 * i + (k & 1), 2 * j + (k >> 1)
                f = chemin(W, n - 1, a, b)
                r = None
                if (a, b) in N[n - 1]:
                    if os.path.exists(f):
                        r = pickle.load(open(f, 'rb'))
                        if isinstance(r, dict):
                            r.pop('reduit', None)
                    else:
                        manque += 1
                if r is None and not seche(n - 1, a, b):
                    r = 'mer'
                E.append(r)
            if not any(isinstance(e, dict) for e in E):
                continue
            z = T.famille(E)
            f = '%s/t/%d/%d/%d.bin' % (sortie, n, i, j)
            os.makedirs(os.path.dirname(f), exist_ok=True)
            open(f, 'wb').write(z)
            etats = sum((0 if e is None else 1 if isinstance(e, str) else 2) << (2 * k) for k, e in enumerate(E))
            L.append((n, i, j, etats, len(z), zlib.crc32(z) & 65535))
            total += len(z)
            detail[n - 1] += len(z)
    pickle.dump(L, open(W + '/familles.pkl', 'wb'))
    print(len(L), 'familles, %.1f Mo' % (total / 1048576), 'tuiles manquantes', manque, {n: round(v / 1048576, 1) for n, v in sorted(detail.items())})


def perimees(W, ancien):
    """les pistes ont bouge (altitude, place) : les tuiles qui les portent sont a refaire"""
    a, b = plan(W, ancien)['pistes'], plan(W)['pistes']
    cle = lambda l: sorted(tuple(np.round([*q['a'], *q['b'], q['largeur']], 1)) for q in l or [])
    k = [q for q in set(a) | set(b) if cle(a.get(q)) != cle(b.get(q))]
    # une tuile de niveau 0 ou 1 se compare a son ancetre de niveau 2
    anc = {(q[1], q[2]) for q in k if q[0] == 2}
    n = 0
    for l in (0, 1):
        d = W + '/tuiles/%d' % l
        for f in os.listdir(d) if os.path.isdir(d) else ():
            i, j = (int(v) for v in f[:-4].split('_'))
            if (i >> (2 - l), j >> (2 - l)) in anc:
                k.append((l, i, j))
    for q in set(k):
        f = chemin(W, *q)
        if os.path.exists(f):
            os.remove(f)
            n += 1
    print(len(k), 'tuiles concernees,', n, 'effacees')


def azur(sortie, x0=-102400.0, z0=-102400.0, cote=204800.0, k=2048):
    """la vue lointaine de la Cote d'Azur, 100 m par pixel : memes couleurs, meme mer que les tuiles"""
    from PIL import Image
    p, m = cote / k, 16
    l = k + 2 * m                                    # un debord, pour la distance au rivage et le contraste local
    g = (np.arange(l) - m + .5) * p
    lon, lat = S.grille_geo(x0 + g, z0 + g)
    cl = S.classes(lon, lat, p)
    mer = (cl == 80) | (cl == 0)
    d = ndimage.gaussian_filter(np.where(mer, .5 - ndimage.distance_transform_edt(mer), ndimage.distance_transform_edt(~mer) - .5), .7)
    g2 = (np.arange(2 * l) - 2 * m + .5) * p / 2
    lon, lat = S.grille_geo(x0 + g2, z0 + g2)
    a = np.moveaxis(S.photo(lon, lat, p / 2), 0, -1)
    pleins = (a.max(-1) > 0).astype('f4')[..., None]
    q = T._bloc(pleins, 2)
    rvb = T._bloc(a * pleins, 2) / np.maximum(q, 1e-6)
    v = T.couleurs(rvb, *np.meshgrid(x0 + g, z0 + g))
    trou = (q[..., 0] < .5) & (d >= 0)               # sommets eblouissants : de la neige
    f = np.maximum(ndimage.gaussian_filter(trou.astype('f4'), 1.2), trou)[..., None]
    v = T.relever(v * (1 - f) + np.array([.86, .90, .955], 'f4') * f, d)
    f = np.where((d < 0) & (q[..., 0] < .5), 1.0, np.clip((-d - 1.0) / 5.0, 0, 1))[..., None]
    v = (v * (1 - f) + T.MER * f)[m:-m, m:-m]
    Image.fromarray(np.clip(np.rint(v * 255), 0, 255).astype('u1')).save(sortie + '/azur.webp', quality=62, method=6)
    print('azur.webp', os.path.getsize(sortie + '/azur.webp') // 1024, 'Ko')


if __name__ == '__main__':
    W, quoi = sys.argv[1], sys.argv[2]
    if quoi == 'plan':
        p = plan(W)
        ko = {0: 20, 1: 21, 2: 27, 3: 27, 4: 27, 5: 41}
        for n, s in sorted(p['N'].items()):
            print('niveau', n, len(s), 'tuiles', len({(i >> 1, j >> 1) for i, j in s}), 'familles', '%.0f Mo' % (len(s if n != 5 else p['utile5']) * ko[n] / 1024))
        print('niveau 5 utiles', len(p['utile5']), 'total %.0f Mo' % (sum(len(s if n != 5 else p['utile5']) * ko[n] for n, s in p['N'].items()) / 1024))
    elif quoi == 'calculer':
        calculer(W, int(sys.argv[3]) if len(sys.argv) > 3 else 0, int(sys.argv[4]) if len(sys.argv) > 4 else 1, int(os.environ.get('FILS', '6')))
    elif quoi == 'hauts':
        hauts(W)
    elif quoi == 'assembler':
        assembler(W, sys.argv[3], 'partiel' in sys.argv)
    elif quoi == 'perimees':
        perimees(W, sys.argv[3])
    elif quoi == 'azur':
        azur(sys.argv[3])
