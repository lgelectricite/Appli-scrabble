"""Corniche : ce que partagent les scripts de fabrication (repere, paquets GGP1, images decoupees en tuiles de 512 m)."""
import json, os, struct, zlib
import numpy as np

ICI = os.path.dirname(os.path.abspath(__file__))
DST = os.path.normpath(os.path.join(ICI, '..', '..', 'data', 'corniche'))
CX, CY = 1038672, 6293480                      # origine du monde, en Lambert 93
X0, Z0, L, H = 6144, -12288, 12288, 10240      # zone du jeu, dans le repere du monde (x est, z sud)
SEC, TUI = 2048, 512
NI, NJ = L // TUI, H // TUI


def monde(q):
    """Lambert 93 -> monde"""
    return q[0] - CX, CY - q[1]


def lire_json(chemin):
    with open(chemin, encoding='utf8') as f:
        return json.load(f)


def paquet(chemin, meta, sections):
    """format GGP1, le meme que outils/cote-azur/fabriquer.py (lu par GG.sim.outils.lirePaquet)"""
    corps, tete = b'', []
    for n, a, pas in sections:
        a = np.asarray(a)
        typ = {'uint8': 'u8', 'uint16': 'u16', 'int16': 'i16'}[a.dtype.name]
        if a.size == 0:                        # le lecteur n'aime pas une section vide : une valeur, longueur 1
            a = np.zeros(1, a.dtype)
            pas = 1
        pas = int(pas or a.size)
        reste = a.size % pas
        plat = np.concatenate([a.ravel(), np.zeros(pas - reste, a.dtype)]) if reste else a.ravel()
        m = plat.reshape(-1, pas).astype(np.int64)
        d = m.copy()
        d[:, 1:] -= m[:, :-1]
        d[1:, 0] -= m[:-1, 0]
        d = d.ravel()[:a.size]
        if typ == 'u8':
            brut = (d & 255).astype(np.uint8).tobytes()
        else:
            d &= 65535
            brut = (d & 255).astype(np.uint8).tobytes() + (d >> 8).astype(np.uint8).tobytes()
        z = zlib.compress(brut, 9)
        tete.append({'nom': n, 'type': typ, 'n': int(a.size), 'pas': pas, 'debut': len(corps), 'taille': len(z)})
        corps += z
    h = json.dumps({'meta': meta, 'sections': tete}, ensure_ascii=False, separators=(',', ':')).encode('utf8')
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    with open(chemin, 'wb') as f:
        f.write(b'GGP1' + struct.pack('<I', len(h)) + h + corps)
    return os.path.getsize(chemin)


def lire_paquet(chemin):
    with open(chemin, 'rb') as f:
        b = f.read()
    assert b[:4] == b'GGP1'
    n = struct.unpack('<I', b[4:8])[0]
    t = json.loads(b[8:8 + n].decode('utf8'))
    r = {'meta': t['meta']}
    for s in t['sections']:
        d = zlib.decompress(b[8 + n + s['debut']:8 + n + s['debut'] + s['taille']])
        if s['type'] == 'u8':
            v = np.frombuffer(d, np.uint8).astype(np.int64)
        else:
            k = s['n']
            v = np.frombuffer(d[:k], np.uint8).astype(np.int64) + (np.frombuffer(d[k:], np.uint8).astype(np.int64) << 8)
        pas, k = s['pas'], s['n']
        reste = k % pas
        m = np.concatenate([v, np.zeros(pas - reste, np.int64)]).reshape(-1, pas) if reste else v.reshape(-1, pas)
        m = m.copy()
        m[:, 0] = np.cumsum(m[:, 0])
        m = np.cumsum(m, 1).ravel()[:k]
        r[s['nom']] = m.astype({'u8': np.uint8, 'u16': np.uint16, 'i16': np.int16}[s['type']])
    return r


class Tuiles:
    """Une grande image rangee en tuiles de 512 m : lecture en un point, ou d'une fenetre. Vide la ou rien n'a ete telecharge."""

    def __init__(self, dossier, cote, sorte):
        self.d, self.n, self.sorte, self.cache, self.r = dossier, cote, sorte, {}, cote / TUI

    def tuile(self, i, j):
        if (i, j) in self.cache:
            return self.cache[i, j]
        p = os.path.join(self.d, '%d_%d.%s' % (i, j, 'jpg' if self.sorte == 'photo' else 'bil'))
        a = None
        if os.path.exists(p):
            if self.sorte == 'photo':
                from PIL import Image
                a = np.asarray(Image.open(p).convert('RGB'))
            else:
                a = np.fromfile(p, '<f4').reshape(self.n, self.n)
                a = np.where(a < -90, np.nan, a)
        if len(self.cache) > 220:
            self.cache.pop(next(iter(self.cache)))
        self.cache[i, j] = a
        return a

    def fenetre(self, x0, z0, x1, z1):
        """tableau couvrant [x0, x1[ x [z0, z1[ (bornes multiples du pixel)"""
        r = self.r
        w, h = int(round((x1 - x0) * r)), int(round((z1 - z0) * r))
        out = np.zeros((h, w, 3), np.uint8) if self.sorte == 'photo' else np.full((h, w), np.nan, np.float32)
        a0, b0 = int(round((x0 - X0) * r)), int(round((z0 - Z0) * r))
        for j in range(b0 // self.n, (b0 + h - 1) // self.n + 1):
            for i in range(a0 // self.n, (a0 + w - 1) // self.n + 1):
                t = self.tuile(i, j)
                if t is None:
                    continue
                u0, u1 = max(a0, i * self.n), min(a0 + w, (i + 1) * self.n)
                v0, v1 = max(b0, j * self.n), min(b0 + h, (j + 1) * self.n)
                out[v0 - b0:v1 - b0, u0 - a0:u1 - a0] = t[v0 - j * self.n:v1 - j * self.n, u0 - i * self.n:u1 - i * self.n]
        return out

    def en(self, x, z):
        """valeurs (bilineaires) aux points donnes ; NaN hors des tuiles (0 pour une photo)"""
        x, z = np.asarray(x, float), np.asarray(z, float)
        s = x.shape
        gx, gz = (x.ravel() - X0) * self.r, (z.ravel() - Z0) * self.r
        i, j = np.floor(gx / self.n).astype(int), np.floor(gz / self.n).astype(int)
        out = np.zeros((gx.size, 3), np.float32) if self.sorte == 'photo' else np.full(gx.size, np.nan, np.float32)
        cle = j * 4096 + i
        for c in np.unique(cle):
            m = np.where(cle == c)[0]
            a, b = int(i[m[0]]), int(j[m[0]])
            t = self.tuile(a, b)
            if t is None:
                continue
            u, v = np.clip(gx[m] - a * self.n - .5, 0, self.n - 1.001), np.clip(gz[m] - b * self.n - .5, 0, self.n - 1.001)
            iu, iv = u.astype(int), v.astype(int)
            fu, fv = u - iu, v - iv
            if self.sorte == 'photo':
                fu, fv = fu[:, None], fv[:, None]
            out[m] = (t[iv, iu] * (1 - fu) + t[iv, iu + 1] * fu) * (1 - fv) + (t[iv + 1, iu] * (1 - fu) + t[iv + 1, iu + 1] * fu) * fv
        return out.reshape(s + (3,)) if self.sorte == 'photo' else out.reshape(s)


def sources(travail):
    d = os.path.join(travail, 'corniche')
    return Tuiles(os.path.join(d, 'mnt'), 1024, 'mnt'), Tuiles(os.path.join(d, 'mns'), 1024, 'mns'), Tuiles(os.path.join(d, 'photo'), 2048, 'photo')
