"""
Corniche — la carrosserie vue du dedans : lit data/corniche/voitures/<voiture>.bin (niveau 0) et en tire ce qu’il faut pour poser l’habitacle au
bon endroit : le bord exact de chaque vitre, et la paroi derrière une garniture. Un habitacle dessiné sur ces courbes s’aligne de lui-même.

    C = Coque('pitchoun', oeil)         oeil : œil du conducteur dans le repère de la voiture ; tout est rendu dans le repère du poste (hauteur d’œil)
    C.vitre('pare' | 'cote' | …)        bord d’une vitre, en boucle ordonnée
    C.paroi(z, y)                       demi-largeur de la caisse à cet endroit (m), C.toit(x, z) : hauteur du toit, C.avant(x, y)
"""
import json, os, struct, zlib
import numpy as np

RACINE = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))


def lire_paquet(chemin):
    """fichier GGP1 → (meta, sections) ; différences annulées comme dans js/sim/outils.js"""
    b = open(chemin, 'rb').read(); assert b[:4] == b'GGP1'; n = struct.unpack('<I', b[4:8])[0]; t = json.loads(b[8:8 + n].decode('utf8')); base = 8 + n; S = {}
    for s in t['sections']:
        c = b[base + s['debut']:base + s['debut'] + s['taille']]
        try: r = zlib.decompress(c)
        except zlib.error: r = zlib.decompress(c, -15)
        N, pas = s['n'], s.get('pas') or s['n']
        if s['type'] == 'u8': a = np.frombuffer(r, np.uint8)[:N].astype(np.int64); m = 256
        else: a = np.frombuffer(r[:N], np.uint8).astype(np.int64) + 256 * np.frombuffer(r[N:2 * N], np.uint8).astype(np.int64); m = 65536
        a = a.copy(); d = a[::pas].cumsum(); a[::pas] = d
        k = int(np.ceil(N / pas)); q = np.zeros(k * pas, np.int64); q[:N] = a; a = (q.reshape(k, pas).cumsum(1).ravel()[:N]) % m
        S[s['nom']] = np.where(a >= 32768, a - 65536, a) if s['type'] == 'i16' else a
    return t['meta'], S


class Coque:
    def __init__(s, nom, oeil=(0, 0, 0)):
        s.meta, S = lire_paquet(os.path.join(RACINE, 'data', 'corniche', 'voitures', nom + '.bin')); m = s.meta; nv = m['sommets']; n = m['niveaux'][0]
        P = S['pos'].reshape(3, nv).T * m['echelle']; T, M, W = [], [], []; I = S['idx']; s.oeil = np.asarray(oeil, float) * (0, 1, 1); a = I[n['i0']:n['i0'] + n['im']].reshape(-1, 3) + n['v0']; b = I[n['i0'] + n['im']:n['i0'] + n['im'] + n['is']].reshape(-1, 3) + n['v0']
        for t, g in ((a, (1, 1, 1)), (a[:, ::-1], (-1, 1, 1)), (b, (1, 1, 1))): T.append(P[t] * g); M.append(S['mat'][t[:, 0]]); W.append(S['pie'][t[:, 0]])
        s.T = np.concatenate(T) - s.oeil; s.M = np.concatenate(M); s.W = np.concatenate(W); s.nom = nom; s._vitres()

    def _vitres(s):
        """boucles de bord des vitres (matières 32 et 33), côté droit et milieu"""
        k = ((s.M == 32) | (s.M == 33)) & (s.W == 0); Q = s.T[k]; u, i = np.unique(np.round(Q.reshape(-1, 3), 3), axis=0, return_inverse=True); f = i.reshape(-1, 3); f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])]
        p = np.arange(len(u))
        def racine(a):
            while p[a] != a: p[a] = p[p[a]]; a = p[a]
            return a
        for t in f:
            for a, b in ((t[0], t[1]), (t[1], t[2])): p[racine(a)] = racine(b)
        g = np.array([racine(a) for a in range(len(u))]); s.boucles = []
        for c in np.unique(g):
            t = f[g[f[:, 0]] == c]; e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); q = np.sort(e, 1); _, inv, nb = np.unique(q, axis=0, return_inverse=True, return_counts=True); b = q[nb[inv.ravel()] == 1]; v = {}
            for x, y in b: v.setdefault(x, []).append(y); v.setdefault(y, []).append(x)
            reste = set(v)
            while reste:
                d = min(reste); l = [d]; reste.discard(d)
                while True:
                    n = [y for y in v[l[-1]] if y in reste]
                    if not n: break
                    l.append(n[0]); reste.discard(n[0])
                if len(l) > 6: s.boucles.append(u[l])

    def rayon(s, o, d, garde=None, mat=False):
        """distance des premiers triangles touchés depuis o vers d (N × 3), inf si rien ; mat : rend aussi la matière (−1 si rien)"""
        g = np.arange(len(s.T)) if garde is None else np.where(garde)[0]; T = s.T[g]; o = np.atleast_2d(np.asarray(o, float)); d = np.broadcast_to(np.asarray(d, float), o.shape); a, e, f = T[:, 0], T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]; R, K = np.full(len(o), np.inf), np.full(len(o), -1)
        for i in range(len(o)):
            h = np.cross(d[i], f); q = (e * h).sum(1); ok = np.abs(q) > 1e-12; q = np.where(ok, q, 1); w = o[i] - a; u = (w * h).sum(1) / q; c = np.cross(w, e); v = (c * d[i]).sum(1) / q; t = (f * c).sum(1) / q; ok &= (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > 1e-6)
            if ok.any(): t = np.where(ok, t, np.inf); j = int(np.argmin(t)); R[i] = t[j]; K[i] = s.M[g[j]]
        return (R, K) if mat else R

    def jour_cote(s, zs, xlim, y0=-0.42, y1=0.45, pas=0.005):
        """vitres latérales : pour chaque z, (x bas, y bas, x haut, y haut) du verre vu de côté ; nan s’il n’y en a pas"""
        ys = np.arange(y0, y1, pas); zs = np.atleast_1d(zs); O = np.array([(xlim, y, z) for z in zs for y in ys]); R, K = s.rayon(O, (-1, 0, 0), s._peau(), True); R, K = R.reshape(len(zs), -1), K.reshape(len(zs), -1); r = np.full((len(zs), 4), np.nan)
        for i in range(len(zs)):
            v = np.where(((K[i] == 32) | (K[i] == 33)) & (xlim - R[i] > 0.30))[0]
            if len(v): r[i] = (xlim - R[i, v[0]], ys[v[0]] - pas / 2, xlim - R[i, v[-1]], ys[v[-1]] + pas / 2)
        return r

    def jour_avant(s, xs, y0=-0.42, y1=0.40, pas=0.005, zmax=0.0):
        """pare-brise : pour chaque x, (y bas, z bas, y haut, z haut) du verre vu de face"""
        ys = np.arange(y0, y1, pas); xs = np.atleast_1d(xs); O = np.array([(x, y, -4.0) for x in xs for y in ys]); R, K = s.rayon(O, (0, 0, 1), s._peau(), True); R, K = R.reshape(len(xs), -1), K.reshape(len(xs), -1); r = np.full((len(xs), 4), np.nan)
        for i in range(len(xs)):
            v = np.where(((K[i] == 32) | (K[i] == 33)) & (R[i] - 4 < zmax))[0]
            if len(v): r[i] = (ys[v[0]] - pas / 2, R[i, v[0]] - 4, ys[v[-1]] + pas / 2, R[i, v[-1]] - 4)
        return r

    def montant(s, ys, xlim, z0=-1.05, z1=0.10, pas=0.01):
        """montant de pare-brise : pour chaque y, (z avant, z arrière) de la bande opaque entre les deux vitres ; nan si le verre est continu"""
        zs = np.arange(z0, z1, pas); O = np.array([(xlim, y, z) for y in np.atleast_1d(ys) for z in zs]); _, K = s.rayon(O, (-1, 0, 0), s._peau(), True); K = K.reshape(-1, len(zs)); r = np.full((len(K), 2), np.nan)
        for i, k in enumerate(K):
            v = np.where((k == 32) | (k == 33))[0]
            if not len(v): continue
            c = [j for j in range(v[0], v[-1]) if k[j] not in (32, 33)]
            if c: r[i] = (zs[c[0]] - pas / 2, zs[c[-1]] + pas / 2)
        return r

    def _peau(s): return (s.W == 0) & np.isin(s.M, (0, 1, 2, 3, 32, 33))

    def paroi(s, z, y): z, y = np.broadcast_arrays(np.atleast_1d(np.asarray(z, float)), np.asarray(y, float)); return 2 - s.rayon(np.stack([np.full(z.shape, 2.0), y, z], -1), (-1, 0, 0), s._peau())

    def toit(s, x, z): x, z = np.broadcast_arrays(np.atleast_1d(np.asarray(x, float)), np.asarray(z, float)); return 2 - s.rayon(np.stack([x, np.full(x.shape, 2.0), z], -1), (0, -1, 0), s._peau())

    def avant(s, x, y): x, y = np.broadcast_arrays(np.atleast_1d(np.asarray(x, float)), np.asarray(y, float)); return -4 + s.rayon(np.stack([x, y, np.full(x.shape, -4.0)], -1), (0, 0, 1), s._peau())
