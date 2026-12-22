"""Corniche : choix du reseau jouable dans la BD TOPO (itineraires, classes A, B, C) et liste des tuiles a telecharger."""
import collections, heapq, json, math, os
from commun import CX, CY, X0, Z0, NI, NJ, TUI, lire_json, monde

NATURES = ('Route à 1 chaussée', 'Route à 2 chaussées', 'Rond-point', 'Bretelle')
B, M, G = ('M6098',), ('M6007', 'D6007'), ('M2564', 'D2564')
# points de passage : x, z du monde, numero de route facultatif
POINTS = {
    'port': (6688, -4733, None), 'portouest': (6560, -4800, None), 'risso': (6858, -4961, None), 'riquier': (7128, -5738, None), 'roch': (7228, -5846, G),
    'colvil': (7932, -5660, M), 'villefranche': (8480, -5150, None), 'beaulieu': (10330, -5800, B), 'fourmis': (10420, -5500, None),
    'ezemer': (12100, -7650, B), 'estel': (13884, -7577, B), 'capdail': (15851, -7859, B), 'monacoO': (16700, -8560, B),
    'hercule': (17414, -9318, None), 'casino': (17840, -9899, None), 'larvotto': (18200, -10350, None), 'fontvieille': (16950, -8700, None),
    'ezevil': (12600, -8560, M), 'jardin': (16733, -9020, M), 'observ': (7916, -8090, G), '4ch': (8776, -6871, G), 'coleze': (11411, -8940, G),
    'turbie': (15639, -10445, G), 'stjean': (10659, -3866, None), 'ferratsud': (10250, -2600, None), 'boron': (7983, -4317, None),
    'm133': (10441, -6309, None), 'citadelle': (8700, -5250, None), 'darse': (8660, -4960, None), 'marinieres': (8960, -5757, None),
    'quai': (6960, -4230, None), 'gareb': (10330, -5960, None), 'mala': (14950, -8000, None), 'phare': (10400, -2450, None),
}
ITIN = [  # id, nom, classe, points de passage, routes preferees
    ('basse', 'Basse Corniche', 'A', ('port', 'villefranche', 'beaulieu', 'ezemer', 'capdail', 'hercule'), B),
    ('moyenne', 'Moyenne Corniche', 'A', ('riquier', 'colvil', 'ezevil', 'jardin'), M),
    ('grande', 'Grande Corniche', 'A', ('roch', 'observ', '4ch', 'coleze', 'turbie'), G),
    ('m33', 'Montée des Quatre Chemins', 'B', ('beaulieu', 'm133', '4ch'), ('M33', 'M133')),
    ('m46', 'Route du col d’Èze', 'B', ('coleze', 'ezevil'), ('M46',)),
    ('m45', 'Route d’Èze-bord-de-mer', 'B', ('ezemer', 'ezevil'), ('M45',)),
    ('m37', 'Route de la Tête de Chien', 'B', ('turbie', 'capdail'), ('D37', 'M37')),
    ('d53', 'Route de Beausoleil', 'B', ('turbie', 'casino'), ('D53',)),
    ('ferrat', 'Tour du cap Ferrat', 'B', ('fourmis', 'stjean', 'ferratsud', 'fourmis'), ('M25', 'M125')),
    ('boron', 'Route du mont Boron', 'B', ('port', 'colvil', 'boron'), ()),
    ('rade', 'Descente vers la rade', 'B', ('colvil', 'villefranche', 'citadelle', 'darse'), ()),
    ('monaco', 'Les quartiers de Monaco', 'B', ('fontvieille', 'hercule', 'casino', 'larvotto', 'casino', 'jardin'), ()),
]
RACCORDS = [('port', 'risso', ()), ('risso', 'riquier', ()), ('riquier', 'roch', ()), ('colvil', 'villefranche', ()), ('hercule', 'casino', ()),
            ('casino', 'jardin', ()), ('jardin', 'hercule', ()), ('casino', 'larvotto', ()), ('hercule', 'larvotto', ()), ('port', 'quai', ()),
            ('villefranche', 'marinieres', ()), ('fourmis', 'beaulieu', ()), ('fourmis', 'gareb', ()), ('stjean', 'villefranche', ())]


def charger(travail):
    """troncons roulables, noeuds separes par altitude (deux routes superposees ne se touchent pas)"""
    E = []
    for f in lire_json(os.path.join(travail, 'corniche', 'topo', 'troncon_de_route.json')):
        p, g = f['properties'], f['geometry']
        if p['nature'] not in NATURES or p['etat_de_l_objet'] != 'En service' or p.get('fictif'):
            continue
        c = g['coordinates'] if g['type'] == 'LineString' else g['coordinates'][0]
        pts = [monde(q) + (q[2] if q[2] > -100 else None,) for q in c]
        long = sum(math.dist(pts[i][:2], pts[i + 1][:2]) for i in range(len(pts) - 1))
        if long < .05:
            continue
        E.append({'id': p['cleabs'], 'p': p, 'pts': pts, 'long': long, 'niv': int(p['position_par_rapport_au_sol'] or 0)})
    bouts = collections.defaultdict(list)
    for k, e in enumerate(E):
        for b in (0, -1):
            q = e['pts'][b]
            bouts[round(q[0], 1), round(q[1], 1)].append((k, b, q[2]))
    N = []
    for xz, l in bouts.items():
        connus = sorted((a for a in l if a[2] is not None), key=lambda a: a[2])
        gr = []
        for a in connus:
            if gr and a[2] - gr[-1][-1][2] <= 1.5:
                gr[-1].append(a)
            else:
                gr.append([a])
        # bouche de tunnel : la BD TOPO y laisse jusqu'a 6 m de marche. Un bout seul a son etage se rattache au plus proche.
        k = 0
        while len(gr) > 1 and k < len(gr):
            if len(gr[k]) == 1:
                v = min((g for g in gr if g is not gr[k]), key=lambda g: abs(g[0][2] - gr[k][0][2]))
                if abs(v[0][2] - gr[k][0][2]) < 8:
                    v += gr.pop(k)
                    k = 0
                    continue
            k += 1
        for a in l:
            if a[2] is None:                   # altitude inconnue : avec le troncon de meme niveau, sinon le plus bas
                if not gr:
                    gr.append([])
                m = [g for g in gr if any(E[b[0]]['niv'] == E[a[0]]['niv'] for b in g)]
                (m or gr)[0].append(a)
        for g in gr:
            n = len(N)
            ys = [a[2] for a in g if a[2] is not None]
            N.append({'x': xz[0], 'z': xz[1], 'y': sum(ys) / len(ys) if ys else None, 'b': [(a[0], a[1]) for a in g]})
            for a in g:
                E[a[0]]['nz' if a[1] else 'na'] = n
    for e in E:
        s = e['p']['sens_de_circulation']
        e['vd'], e['vi'] = s != 'Sens inverse', s != 'Sens direct'
    return E, N


def num(e):
    return (e['p']['cpx_numero'] or '').split('/')[0]


def libre(e):
    return e['p']['acces_vehicule_leger'] in ('Libre', None) and e['p']['importance'] in '2345' and e['niv'] >= -1


def pres(E, N, x, z, nums):
    m = None
    for i, n in enumerate(N):
        d = math.hypot(n['x'] - x, n['z'] - z)
        if d > 400 or (m and d >= m[0]) or not any(libre(E[k]) and E[k]['vd'] and E[k]['vi'] and (not nums or num(E[k]) in nums) for k, _ in n['b']):
            continue
        m = (d, i)
    return m[1]


def chemin(E, N, a, b, pref, interdit=(), avant=None):
    """plus court chemin ; un etat = (troncon, sens), pour que tourner serre coute : 90 degres = 30 m, demi-tour = 220 m"""
    D, pr, h = {}, {}, []

    def tourne(e0, s0, e, s):
        q = e0['pts'] if s0 > 0 else e0['pts'][::-1]
        t = _angle(_cap(q[::-1], True), _cap(e['pts'] if s > 0 else e['pts'][::-1], True))
        if e0['p']['nature'] == 'Rond-point' or e['p']['nature'] == 'Rond-point':
            return 0
        return .6 * max(0, t - 40) + 2.5 * max(0, t - 100) + 14 * max(0, t - 125)

    def ouvrir(u, v, prec):
        for k, bt in N[u]['b']:
            e = E[k]
            s = 1 if bt == 0 else -1
            if not (e['vd'] if s > 0 else e['vi']) or not libre(e) or k in interdit or (prec and prec[0] == k and prec != avant):
                continue
            f = 1 if num(e) in pref else 3 if pref else {'2': 1, '3': 1.05, '4': 1.2, '5': 1.8}[e['p']['importance']]
            w = v + e['long'] * f + (tourne(E[prec[0]], prec[1], e, s) if prec and prec[0] != k else 0)
            if w < D.get((k, s), 1e18):
                D[k, s] = w
                pr[k, s] = prec if prec and prec in D else None
                heapq.heappush(h, (w, k, s))
    ouvrir(a, 0, avant)
    while h:
        v, k, s = heapq.heappop(h)
        if v > D[k, s]:
            continue
        w = E[k]['nz'] if s > 0 else E[k]['na']
        if w == b:
            r = [(k, s)]
            while pr[r[-1]]:
                r.append(pr[r[-1]])
            return r[::-1]
        ouvrir(w, v, (k, s))
    return None


def reseau(travail, retouches):
    E, N = charger(travail)
    P = {n: pres(E, N, *v) for n, v in dict(POINTS, **{k: tuple(v) for k, v in retouches.get('points', {}).items()}).items()}
    interdit = {k for k, e in enumerate(E) if e['id'] in retouches.get('interdits', [])}
    classe, itin = {}, []

    def suite(via, pref):
        r = []
        for a, b in zip(via, via[1:]):
            c = chemin(E, N, P[a], P[b], pref, interdit, r[-1] if r else None)
            if c is None:
                raise SystemExit('pas de chemin de %s a %s' % (a, b))
            r += c
        # un aller-retour au point de passage n'a pas de sens : on l'efface
        i = 1
        while i < len(r):
            if i and r[i][0] == r[i - 1][0] and r[i][1] == -r[i - 1][1]:
                del r[i - 1:i + 1]
                i = max(1, i - 1)
            else:
                i += 1
        return r
    for i, nom, cl, via, pref in ITIN:
        al, re = suite(via, pref), suite(via[::-1], pref)
        for k, _ in al + re:
            classe[k] = min(classe.get(k, 'B'), cl)
        itin.append({'id': i, 'nom': nom, 'aller': al, 'retour': re})
    for a, b, pref in RACCORDS:
        for k, _ in suite((a, b), pref) + suite((b, a), pref):
            classe.setdefault(k, 'B')
    return E, N, P, classe, itin


def tuiles(E, classe, marge):
    t = set()
    for k in classe:
        q = E[k]['pts']
        for a, b in zip(q, q[1:]):
            n = max(1, int(math.dist(a[:2], b[:2]) / 8))
            for i in range(n + 1):
                x, z = a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n
                for dx in (-marge, 0, marge):
                    for dz in (-marge, 0, marge):
                        t.add((int((x + dx - X0) // TUI), int((z + dz - Z0) // TUI)))
    return sorted((i, j) for i, j in t if 0 <= i < NI and 0 <= j < NJ)


# ------------------------------------------------------------------ amorces et fils (suites de troncons qui se prolongent)
AMORCE = 36


def _cap(pts, debut):
    """direction de depart, mesuree sur 12 m"""
    q = pts if debut else pts[::-1]
    a, l = q[0], 0
    for i in range(1, len(q)):
        l += math.dist(q[i - 1][:2], q[i][:2])
        b = q[i]
        if l >= 12:
            break
    m = math.dist(a[:2], b[:2]) or 1
    return (b[0] - a[0]) / m, (b[1] - a[1]) / m


def _angle(u, v):
    """0 = tout droit, 180 = demi-tour (deux caps de depart)"""
    return math.degrees(math.acos(max(-1, min(1, -(u[0] * v[0] + u[1] * v[1])))))


def rue_ouverte(e):
    p = e['p']
    return (p['acces_vehicule_leger'] in ('Libre', None) and not p.get('prive') and p['importance'] in '2345' and e['niv'] >= 0
            and (p['largeur_de_chaussee'] or 4) >= 3)


def amorces(E, N, classe, exclus=()):
    """classe C : le debut des rues laterales, ou la rue entiere si elle relie deux noeuds proches du reseau"""
    ronds = [k for k, e in enumerate(E) if e['p']['nature'] == 'Rond-point']
    plus = True
    while plus:                                        # un giratoire entame se prend en entier
        plus = False
        pris = {E[k][b]: classe[k] for k in ronds if k in classe for b in ('na', 'nz')}
        for k in ronds:
            c = pris.get(E[k]['na'], pris.get(E[k]['nz'])) if k not in classe else None
            if c:
                classe[k], plus = c, True
    pris = {E[k][b] for k in classe for b in ('na', 'nz')}
    deja = set(classe)
    for n in sorted(pris):
        for k, b in list(N[n]['b']):
            if k in classe or k in deja or E[k]['id'] in exclus or not rue_ouverte(E[k]):
                continue
            pts, sens, k1, b1, l, m = [], (E[k]['vd'], E[k]['vi']), k, b, 0, n
            vus = []
            while True:
                e = E[k1]
                q = e['pts'] if b1 == 0 else e['pts'][::-1]
                vus.append(k1)
                pts += q if not pts else q[1:]
                l += e['long']
                m = e['nz'] if b1 == 0 else e['na']
                if m in pris or l >= AMORCE:
                    break
                d0 = _cap(q, False)
                s = [(_angle(d0, _cap(E[a]['pts'], c == 0)), a, c) for a, c in N[m]['b'] if a != k1 and a not in vus and a not in classe and rue_ouverte(E[a])]
                if not s or min(s)[0] > 70:
                    break
                _, k1, b1 = min(s)
            if m in pris:
                if m == n or l > 2 * AMORCE:
                    if m == n and l < 2 * AMORCE:
                        continue
                    pass
                else:
                    for a in vus:                 # petit lien entre deux routes : garde entier
                        classe[a] = 'C'
                        deja.add(a)
                    continue
            if l < 9:
                continue
            # coupe a AMORCE metres
            r, s = [pts[0]], 0
            for a, c in zip(pts, pts[1:]):
                d = math.dist(a[:2], c[:2])
                if s + d >= AMORCE:
                    f = (AMORCE - s) / d
                    y = None if a[2] is None or c[2] is None else a[2] + (c[2] - a[2]) * f
                    r.append((a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f, y))
                    s = AMORCE
                    break
                r.append(c)
                s += d
            fin = len(N)
            N.append({'x': r[-1][0], 'z': r[-1][1], 'y': r[-1][2], 'b': [(len(E), -1)], 'ferme': True})
            v = sens if b == 0 else sens[::-1]
            E.append({'id': E[k]['id'], 'p': E[k]['p'], 'pts': r, 'long': s, 'niv': E[k]['niv'], 'na': n, 'nz': fin, 'vd': v[0], 'vi': v[1], 'amorce': True})
            N[n]['b'].append((len(E) - 1, 0))
            classe[len(E) - 1] = 'C'


def fils(E, N, classe, mini=4.0, contracter=()):
    """contracte les troncons minuscules, choisit a chaque noeud la route qui passe, rend les fils :
       {'k': [(troncon, sens)], 'ferme': bool} ; suivant[(troncon, bout)] = (troncon, bout) ou absent"""
    pere = list(range(len(N)))

    def racine(n):
        while pere[n] != n:
            pere[n] = pere[pere[n]]
            n = pere[n]
        return n
    vivants = set(classe)
    for k in sorted(classe, key=lambda k: E[k]['long']):
        e = E[k]
        if e['long'] >= mini and e['id'] not in contracter:
            continue
        a, b = racine(e['na']), racine(e['nz'])
        if a == b or e.get('amorce'):
            continue
        pere[b] = a
        vivants.discard(k)
    G = collections.defaultdict(list)
    for k in vivants:
        G[racine(E[k]['na'])].append((k, 0))
        G[racine(E[k]['nz'])].append((k, -1))
    suivant = {}
    for n, l in G.items():
        if len(l) < 2:
            continue
        m = None
        for i, (a, ba) in enumerate(l):
            for c, bc in l[i + 1:]:
                if a == c:
                    continue
                e, f = E[a], E[c]
                # passe-t-on de l'un a l'autre, dans un sens au moins ?
                ea, ed = (e['vi'], e['vd']) if ba == 0 else (e['vd'], e['vi'])      # arrive au noeud, en part
                fa, fd = (f['vi'], f['vd']) if bc == 0 else (f['vd'], f['vi'])
                if not ((ea and fd) or (fa and ed)):
                    continue
                t = _angle(_cap(e['pts'], ba == 0), _cap(f['pts'], bc == 0))
                re, rf = e['p']['nature'] == 'Rond-point', f['p']['nature'] == 'Rond-point'
                if len(l) > 2 and t > 105 and not (re and rf):
                    continue
                s = t + 15 * (int(e['p']['importance']) + int(f['p']['importance'])) + 40 * ('ABC'.index(classe[a]) + 'ABC'.index(classe[c]))
                s += 0 if num(e) and num(e) == num(f) else 25
                s += 0 if e['p']['nom_collaboratif_gauche'] == f['p']['nom_collaboratif_gauche'] else 12
                s += -1000 if re and rf else 300 if re or rf else 0
                if m is None or s < m[0]:
                    m = (s, (a, ba), (c, bc))
        if m:
            suivant[m[1]] = m[2]
            suivant[m[2]] = m[1]
    F, vus = [], set()

    def deroule(k, b):
        r = []
        while True:
            r.append((k, 1 if b == 0 else -1))
            vus.add(k)
            s = suivant.get((k, -1 if b == 0 else 0))
            if s is None:
                return r, False
            if s[0] in vus:
                return r, s[0] == r[0][0]
            k, b = s
    for k in sorted(vivants):                      # d'abord ceux qui ont un bout libre
        if k in vus:
            continue
        for b in (0, -1):
            if (k, b) not in suivant:
                F.append(dict(zip(('k', 'ferme'), deroule(k, b))))
                break
    for k in sorted(vivants):
        if k not in vus:
            F.append(dict(zip(('k', 'ferme'), deroule(k, 0))))
    return F, G, suivant, racine, vivants
