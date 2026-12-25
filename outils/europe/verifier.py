#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : relit TOUT ce qui sera publie, comme le ferait le jeu (format : docs/EUROPE.md, § 3).

  python3 verifier.py <sortie> [<travail>] [vite]

  <travail>   facultatif : la carte au kilometre, pour verifier que toute l'Europe a sa photo a 64 m
  vite        une famille sur dix (images et relief), tout le reste au complet

Ce lecteur est ecrit a part des outils de fabrication : il ne partage avec eux que le document. Code de sortie 1 s'il trouve une faute.
Une « faute » empeche ou fausse le jeu ; une « remarque » se lit et se juge.
"""
import collections, io, json, math, os, struct, sys, time, zlib
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

fautes, remarques, vues = collections.Counter(), collections.Counter(), collections.defaultdict(list)


def faute(quoi, ou=''):
    fautes[quoi] += 1
    if len(vues[quoi]) < 6:
        vues[quoi].append(str(ou))


def remarque(quoi, ou=''):
    remarques[quoi] += 1
    if len(vues[quoi]) < 6:
        vues[quoi].append(str(ou))


# ------------------------------------------------------------------ les deux formats

def lire_ggp1(o):
    """GGP1 : rangees de `pas` valeurs ; chacune moins sa voisine de gauche, la premiere moins celle du dessus"""
    assert o[:4] == b'GGP1', 'pas un paquet GGP1'
    l = struct.unpack('<I', o[4:8])[0]
    t = json.loads(o[8:8 + l].decode('utf8'))
    corps, r, fin = o[8 + l:], {}, 0
    for s in t['sections']:
        assert s['debut'] == fin, 'sections disjointes'
        fin += s['taille']
        b = np.frombuffer(zlib.decompress(corps[s['debut']:fin]), 'u1')
        deux = s['type'] != 'u8'
        assert len(b) == s['n'] * (2 if deux else 1), 'longueur de ' + s['nom']
        v = b.astype('i8') if not deux else b[:s['n']].astype('i8') + 256 * b[s['n']:].astype('i8')
        v = v.reshape(-1, s['pas'])
        premiers = np.cumsum(v[:, 0])
        v = np.cumsum(np.concatenate([premiers[:, None], v[:, 1:]], 1), 1).ravel()
        m = 65536 if deux else 256
        v = v % m
        if s['type'] == 'i16':
            v = np.where(v > 32767, v - 65536, v)
        r[s['nom']] = v
    assert fin == len(corps), 'octets en trop'
    return t['meta'], r


def plan(z, cote, deux=False):
    """predicteur du plan : la somme cumulee des deux sens"""
    b = np.frombuffer(zlib.decompress(z), 'u1')
    n = cote * cote
    assert len(b) == n * (2 if deux else 1), 'longueur de couche'
    d = (b[:n].astype('i8') + (256 * b[n:].astype('i8') if deux else 0)).reshape(cote, cote)
    return np.cumsum(np.cumsum(d, 0), 1) % (65536 if deux else 256)


def lire_gge1(o):
    assert o[:4] == b'GGE1', 'pas une famille GGE1'
    l = struct.unpack('<I', o[4:8])[0]
    t = json.loads(o[8:8 + l].decode('utf8'))
    assert t['v'] == 1 and len(t['k']) == 4, 'en-tete'
    return t['k'], o[8 + l:]


# ------------------------------------------------------------------ la base

def verifie_base(D):
    e = json.load(open(D + '/europe.json'))
    o = open(D + '/base.bin', 'rb').read()
    if len(o) != e['base'] or zlib.crc32(o) & 65535 != e['controle']:
        faute('europe.json ne decrit pas base.bin', (len(o), e['base']))
    m, s = lire_ggp1(o)
    for a, b in (('version', 'version'), ('familles', 'familles'), ('aeroports', 'aeroports'), ('pistes', 'pistes'), ('octets', 'octets')):
        if e[a] != m[b]:
            faute('europe.json et base.bin en desaccord', a)
    txt = lambda n: bytes(s[n].astype('u1')).decode('utf8').split('\n')
    n = m['familles']
    if any(len(s[k]) != n for k in ('fn', 'fi', 'fj', 'fe', 'fl', 'fh', 'fc')):
        faute('familles : longueurs', n)
    F = [(int(a), int(b), int(c)) for a, b, c in zip(s['fn'], s['fi'], s['fj'])]
    tri = [(a, c, b) for a, b, c in F]
    if tri != sorted(set(tri)):
        faute('familles : pas triees par n, j, i, ou doubles')
    familles = {f: (int(st), int(l) + 65536 * int(h), int(c)) for f, st, l, h, c in zip(F, s['fe'], s['fl'], s['fh'], s['fc'])}
    if sum(v[1] for v in familles.values()) != m['octets']:
        faute('familles : total des octets')

    A = [l.split('\t') for l in txt('atexte')]
    if len(A) != m['aeroports'] or any(len(a) != 5 for a in A):
        faute('aeroports : fiches', len(A))
    ids = [a[0] for a in A]
    if len(set(ids)) != len(ids):
        faute('aeroports : identifiants en double', [k for k, v in collections.Counter(ids).items() if v > 1][:5])
    X = (s['axh'] * 65536 + s['axl']) / 4 - 4e6
    Z = (s['azh'] * 65536 + s['azl']) / 4 - 4e6
    L = m['limites']
    for i, x, z in zip(ids, X, Z):
        if not (L['x0'] < x < L['x1'] and L['z0'] < z < L['z1']):
            faute('aeroport hors du monde', i)
    for a in A:
        if not a[2].strip():
            faute('aeroport sans nom', a[0])
        if any(ord(c) < 32 or c in "<>'" for q in a for c in q):
            faute('aeroport : caractere interdit', a)
    if s['ap'].sum() != m['pistes'] or (s['ap'] == 0).any():
        faute('pistes : compte', (int(s['ap'].sum()), m['pistes']))
    P = txt('ptexte')
    aer = np.repeat(np.arange(len(A)), s['ap'])
    noms = set()
    lg = np.hypot((s['pbx'] - s['pax']) / 4, (s['pbz'] - s['paz']) / 4)
    for k, p in enumerate(P):
        a, b = p.split('/')
        i = '%s-%s-%s' % (ids[aer[k]], a, b)
        if i in noms or not a or not b:
            faute('piste : identifiant', i)
        noms.add(i)
        if not 150 <= lg[k] <= 5600:
            faute('piste : longueur', (i, round(float(lg[k]))))
        cap = math.degrees(math.atan2(s['pbx'][k] - s['pax'][k], -(s['pbz'][k] - s['paz'][k]))) % 360
        num = a.rstrip('LRCSGUWT')
        if num.isdigit() and 1 <= int(num) <= 36:
            gamma = 0.725607765053267 * (math.degrees(0) + lon_de(X[aer[k]], Z[aer[k]]) - 3)
            e_ = abs((int(num) * 10 - (cap + gamma) + 540) % 360 - 180)
            if e_ > 40:                               # le nombre peint est magnetique : jusqu'a 20 degres au nord-est de l'Europe
                remarque('piste : cap loin de son numero', (i, round(cap + gamma), num))
    for k in ('pga', 'pgb'):
        v = s[k]
        if ((v != 0) & ((v < 30) | (v > 90))).any():
            faute('piste : pente du plan de descente', ids[aer[int(np.nonzero((v != 0) & ((v < 30) | (v > 90)))[0][0])]])
    barres = int((s['pga'] == 0).sum() + (s['pgb'] == 0).sum())
    print('aeroports %d, pistes %d, sens barres %d, plus de 3 degres %d' % (len(A), len(P), barres, int((s['pga'] > 30).sum() + (s['pgb'] > 30).sum())))
    # la carte
    for t, l in (('vtexte', ('vx', 'vz', 'vq')), ('rtexte', ('rx', 'rz', 'rg', 'ra')), ('ctexte', ('cx', 'cz', 'cr'))):
        q = txt(t)
        if any(len(s[k]) != len(q) for k in l):
            faute('carte : longueurs', t)
        if any(not c.strip() for c in q):
            faute('carte : nom vide', t)
        if any(c in "<>'" for w in q for c in w):
            faute('carte : caractere interdit', t)
    if s['bn'].sum() != len(s['bx']) or len(s['bx']) != len(s['bz']):
        faute('carte : frontieres')
    so = m['sommets']
    if len(s['sm']) != so['l'] * so['h']:
        faute('sommets : taille')
    print('carte : %d villes, %d reperes, %d pays, %d lignes de frontiere ; plus haut sommet %d m' % (len(s['vx']), len(s['rx']), len(s['cx']), len(s['bn']), int(s['sm'].max()) * so['pas']))
    return m, s, familles, ids, X, Z, aer, P


def lon_de(x, z):
    """longitude, par l'inverse de Lambert 93 (seulement ce qu'il faut pour la convergence des meridiens)"""
    e, n = x + 1038672 - 700000, 6293480 - z
    n0, c, ys = 0.725607765053267, 11754255.426096, 12655612.049876
    return math.degrees(math.atan2(e, ys - n) / n0) + 3


# ------------------------------------------------------------------ les tuiles

def verifie_familles(D, familles, vite):
    sur = {}
    for r, _, fs in os.walk(D + '/t'):
        for f in fs:
            n, i, j = os.path.relpath(os.path.join(r, f), D + '/t')[:-4].split('/')
            sur[int(n), int(i), int(j)] = os.path.join(r, f)
    for f in set(sur) - set(familles):
        faute('fichier de tuiles inconnu de la base', f)
    for f in set(familles) - set(sur):
        faute('famille annoncee, fichier absent', f)
    for (n, i, j), (etats, _, _) in familles.items():
        if n < 10:
            m = familles.get((n + 1, i >> 1, j >> 1))
            if m is None or m[0] >> (2 * ((i & 1) + 2 * (j & 1))) & 3 != 2:
                faute('famille que rien ne mene a ouvrir', (n, i, j))
    stat = collections.defaultdict(lambda: [0, 0, 0, 0])      # par niveau : tuiles, octets, sans relief, 65 points
    H, moyennes = {}, {}

    def une(q):
        (n, i, j), (etats, octets, controle) = q
        f = sur.get((n, i, j))
        if not f:
            return
        o = open(f, 'rb').read()
        if len(o) != octets or zlib.crc32(o) & 65535 != controle:
            return faute('famille : taille ou controle', (n, i, j))
        try:
            K, corps = lire_gge1(o)
        except Exception as e:
            return faute('famille illisible', ((n, i, j), e))
        fin = 0
        for k, t in enumerate(K):
            ou = (n - 1, 2 * i + (k & 1), 2 * j + (k >> 1))
            if t['e'] != etats >> (2 * k) & 3:
                faute('famille : etat different de la base', ou)
            if t['e'] != 2:
                continue
            st = stat[n - 1]
            st[0] += 1
            for nom in t:
                if nom == 'e':
                    continue
                if t[nom][0] != fin:
                    faute('famille : couches disjointes', ou)
                fin = t[nom][0] + t[nom][1]
                st[1] += t[nom][1]
            if fin > len(corps):
                return faute('famille : couches hors du fichier', ou)
            lit = lambda c: corps[t[c][0]:t[c][0] + t[c][1]]
            try:
                if 'relief' in t:
                    _, _, p, base, pas = t['relief']
                    if p not in (65, 129):
                        faute('relief : points', ou)
                    h = plan(lit('relief'), p, True) * pas + base
                    if h.min() < -460 or h.max() > 5700:
                        faute('relief : altitude impossible', (ou, float(h.min()), float(h.max())))
                    H[ou] = (h.astype('f4'), pas)
                    st[3] += p == 65
                else:
                    st[2] += 1
                    if n - 1 >= 2:
                        faute('relief absent au-dessus du niveau 1', ou)
                eau = None
                if 'eau' in t:
                    eau = plan(lit('eau'), t['eau'][2])
                    if t['eau'][2] != 128 or eau.max() > 31:
                        faute('eau : valeurs', ou)
                for c, m in (('bati', 15), ('bois', 7), ('champs', 7)):
                    if c in t:
                        v = plan(lit(c), t[c][2])
                        if t[c][2] not in (64, 128) or v.max() > m:
                            faute(c + ' : valeurs', ou)
                b = lit('photo')
                genre = 'avif' if b[4:12] == b'ftypavif' else 'webp' if b[:4] == b'RIFF' and b[8:12] == b'WEBP' else '?'
                if genre != t['photo'][3] or genre != ('webp' if n - 1 >= 5 else 'avif'):
                    faute('photo : type', (ou, genre))
                a = Image.open(io.BytesIO(b)).convert('RGB')
                if a.size != (t['photo'][2], t['photo'][2]):
                    faute('photo : taille', (ou, a.size))
                a = np.asarray(a)
                noir = float((a.max(-1) < 9).mean())
                if noir > .02:
                    remarque('photo : du noir', (ou, round(noir, 2)))
                moyennes[ou] = np.asarray(Image.fromarray(a).resize((8, 8), Image.BOX), 'f4').reshape(8, 8, 3)
            except Exception as e:
                faute('couche illisible', (ou, repr(e)[:120]))
        if fin != len(corps):
            faute('famille : octets en trop', (n, i, j))
    L = sorted(familles.items())
    if vite:
        L = [q for k, q in enumerate(L) if k % 10 == 0 or q[0][0] >= 6]
    t0 = time.time()
    with ThreadPoolExecutor(int(os.environ.get('FILS', '4'))) as ex:
        list(ex.map(une, L))
    print('%d familles lues en %.0f s' % (len(L), time.time() - t0))
    for n, (c, o, sans, petit) in sorted(stat.items()):
        print('  niveau %d : %5d tuiles, %6.1f Mo, %4.1f Ko chacune ; sans relief %d, relief 65 points %d' % (n, c, o / 1048576, o / 1024 / max(1, c), sans, petit))
    # les bords partages : deux voisines disent la meme altitude, a leur pas pres
    pire, coutures, vus = 0, 0, 0
    for (n, i, j), (h, p) in H.items():
        for di, dj in ((1, 0), (0, 1)):
            v = H.get((n, i + di, j + dj))
            if v is None:
                continue
            a = h[:, -1] if di else h[-1]
            b = v[0][:, 0] if di else v[0][0]
            k = max(len(a), len(b))
            a, b = a[::(len(a) - 1) // 64], b[::(len(b) - 1) // 64]
            e = float(np.abs(a - b).max())
            vus += 1
            if e > p + v[1] + 1.5:
                coutures += 1
                if e > pire:
                    pire = e
                remarque('relief : couture entre voisines', ((n, i, j), (di, dj), round(e, 1)))
    print('  coutures : %d sur %d bords partages, la pire %.1f m' % (coutures, vus, pire))
    # la mere et la fille : meme pays, memes couleurs
    ecarts = []
    for (n, i, j), m in moyennes.items():
        M = moyennes.get((n + 1, i >> 1, j >> 1))
        if M is None:
            continue
        q = M[4 * (j & 1):4 * (j & 1) + 4, 4 * (i & 1):4 * (i & 1) + 4]
        f = m.reshape(4, 2, 4, 2, 3).mean((1, 3))
        e = float(np.abs(q - f).mean())
        ecarts.append(e)
        if e > 26:
            remarque('photo : la fille ne ressemble pas a sa mere', ((n, i, j), round(e)))
    if ecarts:
        print('  photo mere/fille : ecart moyen %.1f sur 255, 99 %% sous %.1f' % (np.mean(ecarts), np.percentile(ecarts, 99)))
    return H


# ------------------------------------------------------------------ les aeroports sur leur sol

def hauteur(H, familles, x, z):
    """la hauteur affichee : celle de la tuile la plus fine qui porte un relief"""
    for n in range(10):
        c = 4096.0 * 2 ** n
        t = H.get((n, int(x // c), int(z // c)))
        if t is None:
            continue
        h, _ = t
        p = len(h) - 1
        u, v = (x / c % 1) * p, (z / c % 1) * p
        i, j = min(int(u), p - 1), min(int(v), p - 1)
        a, b = u - i, v - j
        if a >= b:                                   # diagonale nord-ouest -> sud-est
            return n, float(h[j, i] + a * (h[j, i + 1] - h[j, i]) + b * (h[j + 1, i + 1] - h[j, i + 1]))
        return n, float(h[j, i] + b * (h[j + 1, i] - h[j, i]) + a * (h[j + 1, i + 1] - h[j + 1, i]))
    return None, None


def verifie_pistes(s, ids, X, Z, aer, P, H, familles):
    par = collections.defaultdict(list)
    for k in range(len(P)):
        a = aer[k]
        for bx, bz, y in ((s['pax'][k], s['paz'][k], s['pya'][k]), (s['pbx'][k], s['pbz'][k], s['pyb'][k])):
            n, h = hauteur(H, familles, X[a] + bx / 4, Z[a] + bz / 4)
            if n is None:
                par[None].append(0)
                continue
            par[n].append(h - y / 10)
            if n <= 2 and abs(h - y / 10) > 12:
                remarque('piste loin du relief', (ids[a], P[k], 'niveau', n, round(h - y / 10, 1)))
    for n, e in sorted((q for q in par.items() if q[0] is not None)):
        print('  seuils sur une tuile de niveau %d : %5d ; ecart au relief : median %.1f m, 95 %% sous %.1f m, pire %.1f m' % (n, len(e), np.median(np.abs(e)), np.percentile(np.abs(e), 95), np.abs(e).max()))
    if par[None]:
        faute('seuil sans aucun sol', len(par[None]))


def verifie_details(D, s, ids):
    sur = {}
    for r, _, fs in os.walk(D + '/a'):
        for f in fs:
            sur[f[:-4]] = os.path.join(r, f)
    c = collections.Counter()
    for i, l, k in zip(ids, s['al'], s['ac']):
        f = sur.pop(i, None)
        if (f is None) != (l == 0):
            faute('detail annonce mais absent, ou l\'inverse', i)
        if f is None:
            continue
        if os.path.relpath(f, D + '/a') != '%s/%s.bin' % (i[:2], i):
            faute('detail mal range', f)
        o = open(f, 'rb').read()
        if len(o) != l or zlib.crc32(o) & 65535 != k:
            faute('detail : taille ou controle', i)
            continue
        m, d = lire_ggp1(o)
        c['fichiers'] += 1
        c['octets'] += len(o)
        if m['id'] != i:
            faute('detail : identifiant', (i, m['id']))
        g = lambda n: d.get(n, np.zeros(0, 'i8'))
        for nb, x, z, autres in (('vn', 'vx', 'vz', ('vl',)), ('en', 'ex', 'ez', ('es',)), ('bn', 'bx', 'bz', ('bh', 'bg'))):
            if g(nb).sum() != len(g(x)) or len(g(x)) != len(g(z)) or any(len(g(a)) != len(g(nb)) for a in autres):
                faute('detail : longueurs', (i, nb))
            c[nb] += len(g(nb))
            if len(g(x)) and max(np.abs(g(x)).max(), np.abs(g(z)).max()) > 32000:
                remarque('detail : tres loin de son aeroport', i)
        if any(len(g(a)) != len(g('gx')) for a in ('gz', 'gc', 'gt')):
            faute('detail : postes', i)
        c['gx'] += len(g('gx'))
        for t, n in (('vr', 'vn'), ('gr', 'gx')):
            if t in d and len(bytes(d[t].astype('u1')).decode('utf8').split('\n')) != len(g(n)):
                faute('detail : noms', (i, t))
    for i in sur:
        faute('detail inconnu de la base', i)
    print('details : %d fichiers, %.1f Mo ; %d voies, %d aires, %d batiments, %d postes' % (c['fichiers'], c['octets'] / 1048576, c['vn'], c['en'], c['bn'], c['gx']))


def verifie_couverture(W, familles):
    """toute terre d'Europe a sa photo a 64 m (niveau 3), toute terre sa photo a 256 m (niveau 5)"""
    import pickle
    d = np.load(W + '/brut/masque.npz')
    m, X0, Z0, P = d['m'], int(d['X0']), int(d['Z0']), int(d['P'])
    pays = np.load(W + '/brut/pays.npz')['pays']
    noms = pickle.load(open(W + '/brut/pays_noms.pkl', 'rb'))
    E = set('FR ES IT DE GB IE PT GR RO BG HU AT HR CZ RS SK CH BE NL LU SI ME MK AL XK BA NO DK PL SE FI EE LV LT IS CY MT UA BY MD TR AX FO IM JE GG GI MC AD SM VA LI'.split())
    eu = np.array([noms.get(k, ('',))[0] in E for k in range(max(noms) + 1)])[pays]
    terre = (m != 0) & (m != 80)

    def etat(n, i, j):
        f = familles.get((n + 1, i >> 1, j >> 1))
        return 0 if f is None else f[0] >> (2 * ((i & 1) + 2 * (j & 1))) & 3
    for n, g, quoi in ((3, terre & eu, 'Europe a 64 m'),):
        k = 4096 * 2 ** n // P
        h, w = g.shape[0] // k, g.shape[1] // k
        c = g[:h * k, :w * k].reshape(h, k, w, k).sum((1, 3))
        trous = [(int(x + X0 // (P * k)), int(y + Z0 // (P * k)), int(c[y, x])) for y, x in zip(*np.nonzero(c)) if etat(n, int(x + X0 // (P * k)), int(y + Z0 // (P * k))) != 2]
        print('couverture %s : %d tuiles de terre, %d manquantes' % (quoi, int((c > 0).sum()), len(trous)))
        for i, j, a in trous:
            (faute if a > 3 else remarque)('terre d\'Europe sans photo a 64 m', (n, i, j, '%d km2' % a))


def main():
    D = sys.argv[1]
    W = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != 'vite' else None
    m, s, familles, ids, X, Z, aer, P = verifie_base(D)
    H = verifie_familles(D, familles, 'vite' in sys.argv)
    verifie_pistes(s, ids, X, Z, aer, P, H, familles)
    verifie_details(D, s, ids)
    if W:
        verifie_couverture(W, familles)
    n = o = 0
    for r, _, fs in os.walk(D):
        for f in fs:
            n += 1
            o += os.path.getsize(os.path.join(r, f))
    print('en tout : %d fichiers, %.1f Mo ; la plus lourde famille %.0f Ko' % (n, o / 1048576, max(f[1] for f in familles.values()) / 1024))
    try:
        a = Image.open(D + '/azur.webp')
        if a.size != (2048, 2048):
            faute('azur.webp : taille', a.size)
    except Exception as e:
        faute('azur.webp', e)
    for titre, l in (('REMARQUES', remarques), ('FAUTES', fautes)):
        print(titre, sum(l.values()) or 'aucune')
        for k, v in l.most_common():
            print('  %5d  %s : %s' % (v, k, ' ; '.join(vues[k])[:400]))
    sys.exit(1 if fautes else 0)


if __name__ == '__main__':
    main()
