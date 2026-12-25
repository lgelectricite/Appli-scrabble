#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : base.bin, les details d'aeroports a/<xx>/<id>.bin et europe.json (format : docs/EUROPE.md, § 2), etape 5.

  python3 base.py <travail> <sortie>

Lit <travail>/aeroports.pkl, details.pkl, approches.pkl, carte.pkl, familles.pkl. A lancer apres fabriquer.py … assembler.
"""
import json, os, pickle, re, shutil, struct, sys, zlib
import numpy as np

DECALE = 4000000                                     # les x et z absolus vont de -3,8 a 3,6 millions de metres
DEMI = 128                                           # finesse des positions de la carte (villes, sommets, frontieres), en metres


def paquet(chemin, meta, sections):
    """format « GGP1 » : le meme que outils/cote-azur/fabriquer.py, lu par GG.sim.outils.lirePaquet"""
    corps, tete = b'', []
    for n, a in sections:
        a, pas = a if isinstance(a, tuple) else (a, None)
        a = np.asarray(a)
        if a.size == 0:
            continue
        typ = {'uint8': 'u8', 'uint16': 'u16', 'int16': 'i16'}[a.dtype.name]
        m = a.reshape(-1, pas or a.size).astype(np.int64)
        d = m.copy()
        d[:, 1:] -= m[:, :-1]
        d[1:, 0] -= m[:-1, 0]
        if typ == 'u8':
            brut = (d & 255).astype(np.uint8).tobytes()
        else:
            d &= 65535
            brut = (d & 255).astype(np.uint8).tobytes() + (d >> 8).astype(np.uint8).tobytes()
        z = zlib.compress(brut, 9)
        tete.append({'nom': n, 'type': typ, 'n': int(a.size), 'pas': int(pas or a.size), 'debut': len(corps), 'taille': len(z)})
        corps += z
    h = json.dumps({'meta': meta, 'sections': tete}, ensure_ascii=False, separators=(',', ':')).encode('utf8')
    z = b'GGP1' + struct.pack('<I', len(h)) + h + corps
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    open(chemin, 'wb').write(z)
    return z, {t['nom']: t['taille'] for t in tete}


u8 = lambda v: np.array(v, 'i8').clip(0, 255).astype('u1')
def u16(v):
    v = np.array(v, 'i8')
    assert v.size == 0 or (v.min() >= 0 and v.max() <= 65535), (v.min(), v.max())
    return v.astype('u2')
def i16(v):
    v = np.array(v, 'i8')
    assert v.size == 0 or (v.min() >= -32768 and v.max() <= 32767), (v.min(), v.max())
    return v.astype('i2')
texte = lambda l: np.frombuffer('\n'.join(l).encode('utf8'), 'u1')
gros = lambda v: u16(np.rint((np.array(v, 'f8') + DECALE) / DEMI))
def fin(nom, v):
    """un x ou un z absolu au quart de metre, en deux sections"""
    q = np.rint((np.array(v, 'f8') + DECALE) * 4).astype('i8')
    assert q.min() >= 0 and q.max() < 2 ** 32
    return [(nom + 'h', (q >> 16).astype('u2')), (nom + 'l', (q & 65535).astype('u2'))]


def details(sortie, a, d):
    """le fichier d'un aeroport : coordonnees en quarts de metre autour de son centre"""
    q = lambda l: i16(np.rint(np.concatenate([np.asarray(p, 'f8') for p in l]) * 4)) if l else np.zeros((0, 2), 'i2')
    L = []
    if d['voies']:
        p = q([v[0] for v in d['voies']])
        L += [('vn', u8([len(v[0]) for v in d['voies']])), ('vl', u8([round(v[1]) for v in d['voies']])), ('vx', p[:, 0]), ('vz', p[:, 1])]
        if any(v[2] for v in d['voies']):
            L.append(('vr', texte([v[2] or '' for v in d['voies']])))
    if d['aires']:
        p = q([v[0] for v in d['aires']])
        L += [('en', u16([len(v[0]) for v in d['aires']])), ('es', u8([v[1] for v in d['aires']])), ('ex', p[:, 0]), ('ez', p[:, 1])]
    if d['batis']:
        p = q([v[0] for v in d['batis']])
        L += [('bn', u16([len(v[0]) for v in d['batis']])), ('bh', u8([max(3, round(v[1] * 2)) for v in d['batis']])), ('bg', u8([v[2] for v in d['batis']])), ('bx', p[:, 0]), ('bz', p[:, 1])]
    if d['postes']:
        p = i16(np.rint(np.array([(v[0], v[1]) for v in d['postes']], 'f8') * 4))
        L += [('gx', p[:, 0]), ('gz', p[:, 1]), ('gc', u8([round(v[2] % 360 / 360 * 256) % 256 for v in d['postes']])), ('gt', u8([v[3] for v in d['postes']]))]
        if any(v[4] for v in d['postes']):
            L.append(('gr', texte([str(v[4] or '') for v in d['postes']])))
    if not L:
        return 0, 0
    m = {'id': a['id']}
    if d['tour']:
        m['tour'] = [round(float(v), 1) for v in d['tour']]
    z, _ = paquet('%s/a/%s/%s.bin' % (sortie, a['id'][:2], a['id']), m, L)
    return len(z), zlib.crc32(z) & 65535


def main(W, sortie):
    lit = lambda n: pickle.load(open('%s/%s.pkl' % (W, n), 'rb'))
    A, D, P, C, F = lit('aeroports'), lit('details'), lit('approches'), lit('carte'), lit('familles')
    if os.path.isdir(sortie + '/a'):
        shutil.rmtree(sortie + '/a')
    S_ = []
    F.sort(key=lambda f: (f[0], f[2], f[1]))
    S_ += [('fn', u8([f[0] for f in F])), ('fi', i16([f[1] for f in F])), ('fj', i16([f[2] for f in F])), ('fe', u8([f[3] for f in F])), ('fl', u16([f[4] & 65535 for f in F])), ('fh', u8([f[4] >> 16 for f in F])), ('fc', u16([f[5] for f in F]))]
    zone = {'LFMN', 'LFMD', 'FR-0254'}               # le detail de la Cote d'Azur (data/cote-azur) a deja leurs pistes
    assert zone <= {a['id'] for a in A}
    tailles = [details(sortie, a, D[a['id']]) if a['id'] in D else (0, 0) for a in A]
    lignes = []
    for a in A:
        a['nom'], a['ville'] = (re.sub(r'\s+', ' ', a[k].replace("'", '’')).strip() for k in ('nom', 'ville'))
        lignes.append('\t'.join((a['id'], a['iata'], a['nom'], '' if a['ville'] == a['nom'] else a['ville'], a['cp'] if a['cp'] != '-99' else 'CY')))
    S_ += [('atexte', texte(lignes))] + fin('ax', [a['x'] for a in A]) + fin('az', [a['z'] for a in A])
    S_ += [('aq', u8([a['genre'] + (8 if a['id'] in zone else 0) + (16 if a['ligne'] else 0) for a in A])), ('ap', u8([len(a['pistes']) for a in A])),
           ('as', u8([round(P[a['id']]['sur'] / 50) for a in A])), ('al', u16([t for t, _ in tailles])), ('ac', u16([c for _, c in tailles]))]
    R, idp = [], set()
    for a in A:
        for p, s in zip(a['pistes'], P[a['id']]['sens']):
            i = '%s-%s-%s' % (a['id'], *p['noms'])
            assert '/' not in i and i not in idp, i
            idp.add(i)
            R.append((a, p, s))
    S_ += [('ptexte', texte(['%s/%s' % tuple(p['noms']) for _, p, _ in R]))]
    for n, k, c in (('pax', 'a', 0), ('paz', 'a', 1), ('pbx', 'b', 0), ('pbz', 'b', 1)):
        S_.append((n, i16([round((float(p[k][c]) - a['xz'[c]]) * 4) for a, p, _ in R])))
    S_ += [('pya', i16([round(p['ya'] * 10) for _, p, _ in R])), ('pyb', i16([round(p['yb'] * 10) for _, p, _ in R])), ('pl', u8([max(6, round(p['largeur'])) for _, p, _ in R])),
           ('ps', u8([p['surface'] + (8 if p['balisee'] else 0) for _, p, _ in R])), ('pva', u16([round(p['avant'][0]) for _, p, _ in R])), ('pvb', u16([round(p['avant'][1]) for _, p, _ in R])),
           ('pga', u8([round(s[0][0] * 10) for *_, s in R])), ('pgb', u8([round(s[1][0] * 10) for *_, s in R])), ('pta', u8([s[0][1] // 100 for *_, s in R])), ('ptb', u8([s[1][1] // 100 for *_, s in R]))]
    V = C['villes']
    S_ += [('vtexte', texte([v[0] for v in V])), ('vx', gros([v[1] for v in V])), ('vz', gros([v[2] for v in V])), ('vq', u8([v[3] + 8 * v[4] for v in V]))]
    Q = sorted(C['reperes'], key=lambda r: (r[5], r[3], -r[4]))
    S_ += [('rtexte', texte([r[0] for r in Q])), ('rx', gros([r[1] for r in Q])), ('rz', gros([r[2] for r in Q])), ('rg', u8([r[3] + 8 * r[5] for r in Q])), ('ra', u16([r[4] for r in Q]))]
    codes = sorted({a['cp'] if a['cp'] != '-99' else 'CY' for a in A} | {p[1] for p in C['pays']})
    place = {p[1]: p for p in C['pays']}
    S_ += [('ctexte', texte(['%s\t%s' % (c, (place[c][0] if c in place else C['noms'].get(c, c))) for c in codes])), ('cx', gros([place[c][2] if c in place else 0 for c in codes])), ('cz', gros([place[c][3] if c in place else 0 for c in codes])),
           ('cr', u8([place[c][4] if c in place else 255 for c in codes]))]
    B = C['frontieres']
    pts = np.concatenate(B)
    S_ += [('bn', u16([len(b) for b in B])), ('bx', gros(pts[:, 0])), ('bz', gros(pts[:, 1]))]
    M = C['sommets']
    S_.append(('sm', (M['v'].ravel(), M['l'])))
    octets = sum(f[4] for f in F)
    version = '%08x' % (zlib.crc32(repr(([f[1:] for f in F], tailles)).encode()) & 0xffffffff)
    meta = dict(version=version, familles=len(F), octets=octets, aeroports=len(A), pistes=len(R), details=sum(1 for t, _ in tailles if t), octetsDetails=sum(t for t, _ in tailles),
                sommets=dict(x0=M['x0'], z0=M['z0'], cote=8192, l=M['l'], h=M['h'], pas=25), limites=dict(x0=-3260000, z0=-3360000, x1=3880000, z1=1950000))
    z, t = paquet(sortie + '/base.bin', meta, S_)
    json.dump(dict(version=version, base=len(z), controle=zlib.crc32(z) & 65535, octets=octets, familles=len(F), aeroports=len(A), pistes=len(R)), open(sortie + '/europe.json', 'w'), separators=(',', ':'))
    print('base.bin %.0f Ko' % (len(z) / 1024), {k: round(v / 1024, 1) for k, v in t.items()})
    print('details', meta['details'], '%.0f Ko' % (meta['octetsDetails'] / 1024), 'plus gros', max(tailles)[0], 'familles', len(F), '%.1f Mo' % (octets / 1048576), 'version', version)


if __name__ == '__main__':
    main(*sys.argv[1:3])
