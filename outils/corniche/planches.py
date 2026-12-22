"""Corniche : planches de controle, tirees du fichier livre (reseau.bin), sur la photo aerienne.
   python3 -I outils/corniche/planches.py <travail> <dossier> lieu x,z[,rayon] ...        vues d'un endroit
   python3 -I outils/corniche/planches.py <travail> <dossier> itineraire <id> [pas]       une planche tous les `pas` metres (1000), six vues par planche
   python3 -I outils/corniche/planches.py <travail> <dossier> profils                      profils en long, pentes, rayons, devers de chaque itineraire"""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageDraw
from commun import DST, X0, Z0, lire_paquet, sources

COUL = {0: None, 1: (150, 110, 60), 2: (235, 235, 235), 3: (255, 160, 40), 4: (230, 90, 0), 5: (0, 230, 230), 6: (60, 120, 255), 7: (255, 40, 40), 8: (230, 40, 200), 9: (255, 240, 0), 10: (0, 0, 160), 11: (0, 0, 0)}


class Reseau:
    def __init__(self, chemin=None):
        R = self.R = lire_paquet(chemin or os.path.join(DST, 'reseau.bin'))
        f = lambda c: R[c].astype(float)
        self.p = np.stack([X0 + f('xm') + f('xf') / 256, Z0 + f('zm') + f('zf') / 256], 1)
        self.y, self.dv = f('y') / 100 - 10, (f('dv') - 128) / 1000
        self.lg, self.ld, self.ag, self.ad = (f(c) / 20 for c in ('lg', 'ld', 'ag', 'ad'))
        self.hg, self.hd = (f('hg') - 128) / 4, (f('hd') - 128) / 4
        self.deb = np.concatenate([[0], np.cumsum(R['nb'].astype(int))])
        self.lo = f('lo') / 20
        self.nt = len(R['nb'])
        self.np = np.stack([X0 + f('nxm') + f('nxf') / 256, Z0 + f('nzm') + f('nzf') / 256], 1)
        self.ny = f('ny') / 100 - 10
        self.n = np.zeros_like(self.p)
        for t in range(self.nt):
            q = self.p[self.deb[t]:self.deb[t + 1]]
            g = np.gradient(q, axis=0)
            if len(q) > 2:                             # bouts : tangente qui prolonge la courbe
                g[0], g[-1] = 2 * g[0] - (q[2] - q[0]) / 2, 2 * g[-1] - (q[-1] - q[-3]) / 2
            g /= np.hypot(g[:, 0], g[:, 1])[:, None]
            self.n[self.deb[t]:self.deb[t + 1]] = np.stack([-g[:, 1], g[:, 0]], 1)
        a, z, k = 0, 0, 0
        self.mail = {}
        px, pz, py = f('px') / 20, f('pz') / 20, f('py') / 100
        for i in range(len(self.np)):
            c, d = int(R['np'][i]), int(R['nt'][i])
            if c:
                S = np.stack([px[a:a + c] + self.np[i, 0], pz[a:a + c] + self.np[i, 1], py[a:a + c] + self.ny[i]], 1)
                self.mail[i] = (S, R['pb'][a:a + c].astype(int), R['pi'][k:k + 3 * d].reshape(-1, 3).astype(int))
            a += c
            k += 3 * d

    def points(self, codes):
        """indices des points d'une suite de codes, sens de marche"""
        r = []
        for c in codes:
            i = np.arange(self.deb[c >> 1], self.deb[(c >> 1) + 1])
            r.append(i[::-1] if c & 1 else i)
        return r


def vue(N, photo, x, z, rayon, cote=960, fond=True, epais=2):
    x, z = round(x * 4) / 4, round(z * 4) / 4
    k = cote / (2 * rayon)
    im = Image.fromarray(photo.fenetre(x - rayon, z - rayon, x + rayon, z + rayon)).resize((cote, cote), Image.LANCZOS)
    d = ImageDraw.Draw(im)
    f = lambda q: ((q[0] - x + rayon) * k, (q[1] - z + rayon) * k)
    for i, (S, b, T) in N.mail.items():
        if abs(N.np[i, 0] - x) > rayon + 30 or abs(N.np[i, 1] - z) > rayon + 30:
            continue
        for t in T:
            d.line([f(S[a]) for a in (*t, t[0])], fill=(120, 255, 120))
        tete = 0
        for j in range(len(S)):
            o = tete if b[j] & 128 else j + 1
            if b[j] & 128:
                tete = j + 1
            c = COUL[b[j] & 127]
            if c:
                d.line([f(S[j]), f(S[o])], fill=c, width=epais + 1)
    pres = (np.abs(N.p[:, 0] - x) < rayon + 8) & (np.abs(N.p[:, 1] - z) < rayon + 8)
    for t in np.unique(np.searchsorted(N.deb, np.where(pres)[0], side='right') - 1):
        i = np.arange(N.deb[t], N.deb[t + 1])
        P, n = N.p[i], N.n[i]
        G, D = P - n * N.lg[i, None], P + n * N.ld[i, None]
        G2, D2 = P - n * (N.lg + N.ag)[i, None], P + n * (N.ld + N.ad)[i, None]
        d.line([f(q) for q in P], fill=(255, 255, 255))
        d.line([f(q) for q in G], fill=(255, 120, 120))
        d.line([f(q) for q in D], fill=(120, 200, 255))
        for E, b in ((G2, N.R['bg']), (D2, N.R['bd'])):
            for j in range(len(i) - 1):
                c = COUL[int(b[i[j]])]
                if c:
                    d.line([f(E[j]), f(E[j + 1])], fill=c, width=epais)
        for q in (P[0], P[-1]):
            a, b = f(q)
            d.ellipse([a - 3, b - 3, a + 3, b + 3], outline=(255, 255, 255))
    return im


def grille(l, w, marge=8):
    h = math.ceil(len(l) / w)
    a, b = l[0].size
    A = Image.new('RGB', ((a + marge) * w - marge, (b + marge) * h - marge))
    for i, im in enumerate(l):
        A.paste(im, ((a + marge) * (i % w), (b + marge) * (i // w)))
    return A


def abscisse(P):
    return np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])


def profil(N, codes, nom, L=1800, H=760):
    """altitude, terrain a 6 m de part et d'autre, pente, courbure, devers"""
    X, Y, HG, HD, K, D, S = [], [], [], [], [], [], 0
    fin = None
    for i, c in zip(N.points(codes), codes):
        P = N.p[i]
        s = abscisse(P)
        if fin is not None:
            S += float(np.hypot(*(P[0] - fin)))
        g = np.gradient(P, axis=0)
        cap = np.unwrap(np.arctan2(g[:, 1], g[:, 0]))
        X.append(S + s)
        Y.append(N.y[i])
        HG.append((N.hd if c & 1 else N.hg)[i])
        HD.append((N.hg if c & 1 else N.hd)[i])
        K.append(np.gradient(cap) / max(.5, s[-1] / max(1, len(s) - 1)))
        D.append(N.dv[i] * (-1 if c & 1 else 1))
        S += s[-1]
        fin = P[-1]
    X, Y, HG, HD, K, D = map(np.concatenate, (X, Y, HG, HD, K, D))
    im = Image.new('RGB', (L, H), (252, 252, 248))
    d = ImageDraw.Draw(im)
    fx = lambda s: 50 + s / S * (L - 70)

    def bande(y0, h, v, lo, hi, coul, titre, reperes):
        for r in reperes:
            y = y0 + h - (r - lo) / (hi - lo) * h
            d.line([(50, y), (L - 20, y)], fill=(215, 215, 210))
            d.text((6, y - 6), '%g' % r, fill=(90, 90, 90))
        d.line([(fx(a), y0 + h - (min(max(b, lo), hi) - lo) / (hi - lo) * h) for a, b in zip(X, v)], fill=coul, width=2)
        d.text((56, y0 + 2), titre, fill=(20, 20, 20))
    top = max(60, math.ceil(Y.max() / 50) * 50)
    bande(20, 330, Y + np.clip(HG, -12, 12), 0, top, (120, 190, 120), '', [])
    bande(20, 330, Y + np.clip(HD, -12, 12), 0, top, (120, 160, 220), '', [])
    p = np.gradient(Y) / np.maximum(1e-3, np.gradient(X)) * 100
    bande(20, 330, Y, 0, top, (190, 30, 30), '%s — altitude (m) sur %.1f km ; vert et bleu : sol 6 m a gauche, a droite' % (nom, S / 1000), range(0, top + 1, 50))
    bande(370, 120, p, -20, 20, (30, 30, 30), 'pente (%%), extremes %.1f et %.1f' % (p.min(), p.max()), (-15, -10, -5, 0, 5, 10, 15))
    bande(500, 120, K, -.15, .15, (150, 60, 180), 'courbure (1/m), rayon mini %.1f m' % (1 / np.abs(K).max()), (-1 / 7, -1 / 15, 0, 1 / 15, 1 / 7))
    bande(630, 110, D * 100, -7, 7, (200, 110, 0), 'devers (%)', (-6, -3, 0, 3, 6))
    return im


if __name__ == '__main__':
    travail, dossier, quoi = sys.argv[1:4]
    os.makedirs(dossier, exist_ok=True)
    N = Reseau()
    photo = sources(travail)[2]
    itins = {o['id']: o for o in json.load(open(os.path.join(travail, 'corniche', 'itineraires.json')))}
    if quoi == 'lieu':
        l = []
        for a in sys.argv[4:]:
            v = [float(q) for q in a.split(',')]
            l.append(vue(N, photo, v[0], v[1], v[2] if len(v) > 2 else 30))
        grille(l, 1 if len(l) == 1 else 2).save(os.path.join(dossier, 'lieu.png'))
    if quoi == 'itineraire':
        o = itins[sys.argv[4]]
        pas = float(sys.argv[5]) if len(sys.argv) > 5 else 1000
        I = np.concatenate(N.points(o['troncons']))
        P = N.p[I]
        s = abscisse(P)
        n = int(math.ceil(s[-1] / pas))
        for a in range(n):
            l = []
            for b in range(6):
                j = int(np.searchsorted(s, min(s[-1], (a + (b + .5) / 6) * pas)))
                l.append(vue(N, photo, *P[min(j, len(P) - 1)], pas / 12 + 6, 620))
            grille(l, 3).save(os.path.join(dossier, '%s-%02d.jpg' % (o['id'], a)), quality=88)
    if quoi == 'profils':
        l = [profil(N, o['troncons'], o['id']) for o in itins.values()]
        for a in range(0, len(l), 2):
            grille(l[a:a + 2], 1).save(os.path.join(dossier, 'profils-%d.png' % (a // 2)))
