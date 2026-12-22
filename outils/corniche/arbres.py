#!/usr/bin/env python3
"""GGgames - Corniche : les arbres de la cote, modeles a la main dans Blender puis photographies sous plusieurs angles.

    <python de Blender> outils/corniche/arbres.py <travail>       (bpy ; pas de -I si bpy vit dans un environnement a part)

Rend <travail>/arbres/<nom>-<vue>-c.png (couleur, alpha) et -n.png (normales dans le repere de l'image).
atlas.py les assemble ensuite dans data/corniche/mat/arbres.webp et arbres-n.webp. Aucune donnee exterieure : tout est calcule ici."""
import math, os, sys
import numpy as np
import bpy

ECH = 256                                                     # pixels de la plus grande hauteur d'une vue (atlas.py reduit)


# ------------------------------------------------------------------ geometrie
class Plante:
    def __init__(self, graine):
        self.r = np.random.default_rng(graine)
        self.V, self.T, self.C, self.N, self.k = [], [], [], [], 0

    def maille(self, v, t, c, n):
        self.V.append(v); self.T.append(np.asarray(t) + self.k); self.C.append(np.broadcast_to(c, v.shape)); self.N.append(n); self.k += len(v)

    def tube(self, p, ray, coul, cotes=7):
        """tronc ou branche le long de la polyligne p"""
        p, ray = np.asarray(p, float), np.asarray(ray, float)
        t = np.gradient(p, axis=0)
        t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9
        a = np.cross(t, [.31, .95, .05]); a /= np.linalg.norm(a, axis=1, keepdims=True) + 1e-9
        b = np.cross(t, a)
        w = np.arange(cotes) * 2 * np.pi / cotes
        d = a[:, None] * np.cos(w)[None, :, None] + b[:, None] * np.sin(w)[None, :, None]
        v = p[:, None] + d * ray[:, None, None]
        i, j = np.meshgrid(np.arange(len(p) - 1), np.arange(cotes), indexing='ij')
        q = lambda m, n: m * cotes + n % cotes
        t1 = np.stack([q(i, j), q(i + 1, j), q(i + 1, j + 1)], -1).reshape(-1, 3)
        t2 = np.stack([q(i, j), q(i + 1, j + 1), q(i, j + 1)], -1).reshape(-1, 3)
        n = len(p) * cotes
        c = np.asarray(coul) * (.8 + .4 * self.r.random((n, 1)))
        self.maille(v.reshape(-1, 3), np.concatenate([t1, t2]), c, d.reshape(-1, 3))

    def feuilles(self, c, d, taille, forme, coul, norm=None, var=.35, plat=0.):
        """c centres, d directions (unitaires), forme = polygone (long, large) dans le plan de la feuille ; coul (n, 3) ou (3,)"""
        n = len(c)
        if not n:
            return
        h = self.r.normal(size=(n, 3)); h[:, 2] += plat
        g = np.cross(d, h); g /= np.linalg.norm(g, axis=1, keepdims=True) + 1e-9
        f = np.asarray(forme, float)
        m = len(f)
        taille = np.broadcast_to(np.asarray(taille, float), (n,))[:, None, None]
        nf = np.cross(g, d)
        v = c[:, None] + (d[:, None] * f[None, :, :1] + g[:, None] * f[None, :, 1:2]) * taille
        if f.shape[1] > 2:
            v = v + nf[:, None] * f[None, :, 2:3] * taille
        base = np.arange(n)[:, None, None] * m
        t = np.stack([np.zeros(m - 2, int), np.arange(1, m - 1), np.arange(2, m)], 1)[None] + base
        k = np.broadcast_to(np.asarray(coul, float), (n, 3)) * (1 - var / 2 + var * self.r.random((n, 1)))
        nn = nf if norm is None else norm
        self.maille(v.reshape(-1, 3), t.reshape(-1, 3), np.repeat(k, m, 0), np.repeat(nn, m, 0))

    def fini(self):
        return np.concatenate(self.V), np.concatenate(self.T), np.concatenate(self.C), np.concatenate(self.N)


def boule(r, n, creux=.55):
    """n points dans une boule, plutot vers la surface"""
    v = r.normal(size=(n, 3)); v /= np.linalg.norm(v, axis=1, keepdims=True)
    return v * (creux + (1 - creux) * r.random((n, 1)) ** .5)


def charpente(P, tronc, rt, bouts, coul, gros=.012, plie=.18):
    """relie chaque touffe au bois deja la : les branches naissent toutes seules. Rayon selon ce que porte la branche."""
    N = [np.asarray(q, float) for q in tronc]
    par = list(range(-1, len(N) - 1))
    o = np.argsort([min(np.linalg.norm(b - q) for q in N) for b in bouts])
    fils = []
    for b in np.asarray(bouts)[o]:
        A = np.array(N)
        d = np.linalg.norm(A - b, axis=1) + np.maximum(0, A[:, 2] - b[2] + .1 * np.linalg.norm(A[:, :2] - b[:2], axis=1)) * 1.6
        d[:max(1, len(tronc) // 3)] += 1
        i = int(d.argmin())
        L = np.linalg.norm(b - N[i])
        m = (N[i] + b) / 2 + P.r.normal(size=3) * L * plie * .5 - np.array([0, 0, L * plie * .5])
        q = max(2, int(L / .05))
        for k in range(1, q + 1):
            u = k / q
            N.append((1 - u) ** 2 * N[i] + 2 * u * (1 - u) * m + u * u * b)
            par.append(i if k == 1 else len(N) - 2)
    charge = np.zeros(len(N)); enf = [[] for _ in N]
    for k in range(len(N) - 1, 0, -1):
        if not enf[k]:
            charge[k] = 1
        if par[k] >= 0:
            charge[par[k]] += charge[k]; enf[par[k]].append(k)
    ray = np.minimum(gros * .34 * np.maximum(charge, 1) ** .5, rt)
    ray[:len(tronc)] = np.maximum(ray[:len(tronc)], np.linspace(rt, rt * .55, len(tronc)))
    P.tube(np.array(tronc), ray[:len(tronc)], coul, 9)
    vu = set(range(len(tronc)))
    for k in range(len(tronc), len(N)):
        if k in vu:
            continue
        c = [par[k], k]
        while True:
            s = [w for w in enf[c[-1]] if w not in vu]
            if not s:
                break
            c.append(max(s, key=lambda w: charge[w]))
        vu.update(c)
        P.tube([N[w] for w in c], [min(ray[c[0]], ray[k] * 1.2)] + [ray[w] for w in c[1:]], coul, 5)


OVALE = [(0, 0), (.25, .5), (.6, .45), (1, 0), (.6, -.45), (.25, -.5)]
FINE = [(0, 0), (.4, .14), (1, 0), (.4, -.14)]
AIGUILLE = [(0, .03), (1, 0), (0, -.03)]
TOUFFE = [(0, .1), (.6, .42), (1, .05), (.75, -.35), (.2, -.3)]
ETOILE = [(0, 0), (.12, .5), (.38, .3), (.62, .62), (.66, .22), (1, 0), (.66, -.22), (.62, -.62), (.38, -.3), (.12, -.5)]


def houppier(P, centres, rayons, n, taille, forme, coul, plat=.75, dessous=None, haut=.45, creux=.55, centre=None):
    """des touffes : dans chaque boule aplatie, n feuilles ; normale adoucie vers l'exterieur du houppier (l'arbre s'ombre comme un volume)"""
    centres = np.asarray(centres, float)
    cg = centres.mean(0) if centre is None else np.asarray(centre, float)
    for c, r in zip(centres, np.broadcast_to(rayons, len(centres))):
        b = boule(P.r, n, creux)
        p = c + b * r * np.array([1, 1, plat])
        if dessous is not None:
            p[:, 2] = np.maximum(p[:, 2], c[2] - r * dessous)
        d = b + P.r.normal(size=b.shape) * .7; d /= np.linalg.norm(d, axis=1, keepdims=True)
        u = b * .7 + (p - cg) / (np.linalg.norm(p - cg, axis=1, keepdims=True) + 1e-9) * .6 + np.array([0, 0, haut])
        u /= np.linalg.norm(u, axis=1, keepdims=True)
        k = np.asarray(coul) * (1 + .25 * (b[:, 2:3])) * (.85 + .3 * P.r.random())
        P.feuilles(p, d, taille * (.7 + .6 * P.r.random(n)), forme, k, u)


# ------------------------------------------------------------------ essences (hauteur 1)
def courbe(P, h, penche, onde, n=14):
    z = np.linspace(0, h, n); a = P.r.random() * 6.28
    f = z / h
    return np.stack([penche * f ** 1.6 * math.cos(a) + onde * np.sin(f * 5 + a), penche * f ** 1.6 * math.sin(a) + onde * np.sin(f * 4 + a * 2) * .7, z], 1)


def parasol():
    P = Plante(3); t = courbe(P, .57, .05, .012); s = t[-1]
    a, r = P.r.random(74) * 6.28, np.sqrt(P.r.random(74)) * .40
    r[:26] = .33 + .08 * P.r.random(26); a[:26] = np.arange(26) * 6.28 / 26 + P.r.random(26) * .2
    z = .745 + .20 * np.sqrt(np.maximum(0, 1 - (r / .44) ** 2)) + .035 * P.r.normal(size=74)
    c = np.stack([s[0] + r * np.cos(a), s[1] + r * np.sin(a) * .94, z], 1)
    charpente(P, t, .026, c - [0, 0, .03], (.215, .135, .092), .024, .12)
    houppier(P, c, .046 + .040 * P.r.random(74), 760, .0155, TOUFFE, (.105, .150, .042), .70, .75, .7, centre=(s[0], s[1], .55))
    return P


def alep():
    P = Plante(11); t = courbe(P, .78, .13, .02)
    c = []
    for z, r, m in ((.42, .30, 7), (.55, .30, 9), (.68, .25, 9), (.80, .19, 8), (.91, .10, 6)):
        a0 = P.r.random() * 6.28
        for k in range(m):
            a = a0 + k * 6.28 / m + P.r.normal() * .35; q = r * (.45 + .6 * P.r.random())
            b = t[min(len(t) - 1, int(z / .78 * (len(t) - 1)))]
            c.append((b[0] + q * math.cos(a), b[1] + q * math.sin(a), z + P.r.normal() * .03))
    c = np.array(c)
    charpente(P, t, .022, c - [0, 0, .02], (.23, .165, .125), .016, .2)
    houppier(P, c, .055 + .035 * P.r.random(len(c)), 430, .023, TOUFFE, (.135, .175, .060), .7, .7, .5)
    return P


def cypres():
    P = Plante(5); t = np.stack([np.zeros(8), np.zeros(8), np.linspace(0, .5, 8)], 1)
    P.tube(t, np.linspace(.016, .01, 8), (.17, .12, .09))
    n = 26000
    z = .03 + .97 * P.r.random(n) ** 1.05
    prof = .088 * np.sin(np.pi * np.clip(z, 0, 1) ** .62) ** .6 * (1 - z ** 5 * .6) + .004
    a = P.r.random(n) * 6.28
    r = prof * (.62 + .38 * P.r.random(n) ** .4) * (1 + .16 * np.sin(a * 5 + z * 22) + .10 * np.sin(a * 3 - z * 41))
    p = np.stack([r * np.cos(a), r * np.sin(a), z], 1)
    d = np.stack([np.cos(a) * .28, np.sin(a) * .28, np.ones(n)], 1) + P.r.normal(size=(n, 3)) * .16; d /= np.linalg.norm(d, axis=1, keepdims=True)
    u = np.stack([np.cos(a), np.sin(a), np.full(n, .35)], 1); u /= np.linalg.norm(u, axis=1, keepdims=True)
    P.feuilles(p, d, .034 * (.6 + .8 * P.r.random(n)), FINE, np.array((.055, .088, .036)) * (.75 + .5 * (r / prof))[:, None], u)
    return P


def palme(P, base, a, elev, L, chute, coul, sec=0.):
    n = 22; u = np.linspace(0, 1, n)
    e = elev - chute * u ** 1.3
    d = np.stack([np.cos(e) * math.cos(a), np.cos(e) * math.sin(a), np.sin(e)], 1)
    p = base + np.concatenate([[[0, 0, 0]], np.cumsum((d[:-1] + d[1:]) / 2 * L / (n - 1), 0)])
    P.tube(p, .0075 * L / .33 * (1 - .85 * u), np.array(coul) * 1.15, 4)
    m = 66; w = np.linspace(.10, 1, m)
    c = np.stack([np.interp(w, u, p[:, k]) for k in range(3)], 1)
    t = np.stack([np.interp(w, u, d[:, k]) for k in range(3)], 1)
    lat = np.cross(t, [0, 0, 1.]); lat /= np.linalg.norm(lat, axis=1, keepdims=True) + 1e-9
    up = np.cross(lat, t)
    lo = L * .30 * np.sin(np.pi * np.clip(w * .93 + .07, 0, 1)) ** .6 * (1 - .25 * w)
    for s in (-1, 1):
        g = lat * s * .82 + t * .52 + up * (.26 - .5 * sec) + P.r.normal(size=c.shape) * .06; g[:, 2] -= .12
        g /= np.linalg.norm(g, axis=1, keepdims=True)
        un = up + np.array([0, 0, .3]); un /= np.linalg.norm(un, axis=1, keepdims=True)
        P.feuilles(c, g, lo, [(0, .035), (.5, .05), (1, 0), (.5, -.05), (0, -.035)], coul, un, .3)


def palmier():
    P = Plante(8); t = courbe(P, .69, .02, .003, 60)
    r = .031 + .005 * np.sin(np.arange(60) * 2.1) + .012 * np.exp(-np.arange(60) / 4.) + .010 * np.clip((np.arange(60) - 50) / 9., 0, 1)
    P.tube(t, r, (.21, .165, .125), 11)
    s = t[-1] + [0, 0, .01]
    for k in range(66):
        f = k / 66.; a = k * 2.39996
        e = 1.45 - 2.05 * f ** .9
        palme(P, s + [0, 0, .015 * (1 - f)], a, e, .33 * (.78 + .32 * P.r.random()), 1.15 - .25 * f, (.115, .155, .050) if f < .86 else (.24, .19, .11), 0 if f < .86 else 1.)
    return P


def olivier():
    P = Plante(21); t = courbe(P, .34, .06, .035, 9)
    P.tube(t + [.05, .02, 0], np.linspace(.05, .025, 9), (.25, .22, .18), 8)
    c = []
    for k in range(46):
        b = boule(P.r, 1, .7)[0]
        c.append((t[-1][0] + b[0] * .36, t[-1][1] + b[1] * .36, .62 + b[2] * .27))
    c = np.array(c)
    charpente(P, t, .055, c, (.25, .22, .18), .024, .3)
    houppier(P, c, .07 + .035 * P.r.random(len(c)), 520, .030, FINE, (.215, .245, .150), .85, None, .4)
    return P


def platane():
    P = Plante(33); t = courbe(P, .55, .03, .012, 12)
    c = []
    for z, r, m in ((.42, .27, 9), (.55, .34, 12), (.68, .34, 12), (.80, .27, 10), (.91, .14, 7)):
        a0 = P.r.random() * 6.28
        for k in range(m):
            a = a0 + k * 6.28 / m + P.r.normal() * .2; q = r * (.5 + .5 * P.r.random())
            c.append((q * math.cos(a) + t[-1][0], q * math.sin(a) + t[-1][1], z + P.r.normal() * .03))
    c = np.array(c)
    charpente(P, t, .034, c, (.42, .39, .30), .020, .12)
    P.tube(t, np.linspace(.036, .022, 12), (.44, .41, .31), 9)
    houppier(P, c, .085 + .03 * P.r.random(len(c)), 430, .030, ETOILE, (.150, .215, .055), .8, None, .5)
    return P


def buissonnant(graine, n, ray, plat, taille, forme, coul, feuilles=420, tiges=(.2, .15, .1), pied=0.):
    P = Plante(graine); b = boule(P.r, n, .5)
    c = np.stack([b[:, 0] * ray, b[:, 1] * ray, .47 + pied + b[:, 2] * plat], 1)
    r = .16 + .06 * P.r.random(n)
    c[:, 2] = np.maximum(c[:, 2], r * .62)
    for k in range(9):
        q = c[P.r.integers(n)]
        P.tube(np.array([[0, 0, 0], q * [.35, .35, .5], q]), [.018, .013, .006], tiges, 5)
    houppier(P, c, r, feuilles, taille, forme, coul, .85, None, .55, centre=(0, 0, .1))
    return P, c, r


def fleurs(P, c, r, n, taille, coul, forme=OVALE):
    for q, ra in zip(c, r):
        b = boule(P.r, n, .92); b[:, 2] = np.abs(b[:, 2]) * .9 - .1
        u = b + [0, 0, .5]; u /= np.linalg.norm(u, axis=1, keepdims=True)
        d = P.r.normal(size=b.shape); d /= np.linalg.norm(d, axis=1, keepdims=True)
        P.feuilles(q + b * ra * 1.02, d, taille, forme, coul, u, .3)


def laurier():
    P, c, r = buissonnant(41, 26, .40, .34, .085, FINE, (.120, .180, .070), 460)
    fleurs(P, c[::2], r[::2], 46, .032, (.78, .20, .34))
    return P


def bougain():
    P, c, r = buissonnant(43, 24, .50, .32, .05, OVALE, (.115, .165, .055), 260)
    fleurs(P, c, r, 330, .042, (.60, .045, .27))
    return P


def agave():
    P = Plante(47)
    for k in range(44):
        f = k / 44.; a = k * 2.39996; e = 1.5 - 1.45 * f ** .8
        n = 12; u = np.linspace(0, 1, n); L = .62 + .28 * f
        el = e - .25 * u ** 2 + (.35 * u ** 3 if f > .6 else 0)
        d = np.stack([np.cos(el) * math.cos(a), np.cos(el) * math.sin(a), np.sin(el)], 1)
        p = np.concatenate([[[0, 0, 0]], np.cumsum(d[:-1] * L / (n - 1), 0)]) + [0, 0, .05]
        lat = np.array([-math.sin(a), math.cos(a), 0.]); w = .085 * np.sin(np.pi * (.12 + .88 * (1 - u)) ** .8) ** .8 * (1 - u ** 6)
        up = np.cross(lat, -d); up *= np.sign(up[:, 2:3] + 1e-6)
        v = np.stack([p + lat * w[:, None] + up * w[:, None] * .4, p, p - lat * w[:, None] + up * w[:, None] * .4], 1)
        i = np.arange(n - 1)[:, None] * 3
        T = np.concatenate([i + [0, 3, 4], i + [0, 4, 1], i + [1, 4, 5], i + [1, 5, 2]])
        cc = np.array((.215, .275, .225)) * (.8 + .4 * P.r.random())
        C = np.repeat(np.array([cc * 1.25, cc, cc * 1.25])[None], n, 0).reshape(-1, 3)
        nn = np.stack([up - lat * .6, up, up + lat * .6], 1).reshape(-1, 3); nn /= np.linalg.norm(nn, axis=1, keepdims=True)
        P.maille(v.reshape(-1, 3), T, C, nn)
    return P


def agrume():
    P = Plante(53); t = courbe(P, .32, .02, .01, 8)
    b = boule(P.r, 34, .6)
    c = np.stack([b[:, 0] * .30, b[:, 1] * .30, .64 + b[:, 2] * .24], 1)
    charpente(P, t, .028, c, (.22, .18, .14), .018, .15)
    r = .11 + .03 * P.r.random(34)
    houppier(P, c, r, 520, .040, OVALE, (.075, .135, .034), .9, None, .45)
    for q, ra in zip(c[::1], r):
        d = boule(P.r, 5, .95)
        for w in d:
            m = q + w * ra * .98; e = boule(P.r, 60, 1.)
            P.feuilles(m + e * .017, np.cross(e, [.3, .2, .9]) / (np.linalg.norm(np.cross(e, [.3, .2, .9]), axis=1, keepdims=True) + 1e-9), .016, OVALE, (.80, .30, .03), e, .1)
    return P


def buisson():
    P, c, r = buissonnant(64, 34, .48, .30, .036, OVALE, (.150, .175, .070), 520)
    fleurs(P, c[::3], r[::3], 30, .020, (.60, .50, .08))
    return P


# ------------------------------------------------------------------ rameaux : ce que porte une carte de feuillage vue de pres (1 = 1 m)
def rameau(graine, forme, taille, coul, nb, port=.5, sous=12, fleur=None, ecart=.0, plat=0., long=1.):
    P = Plante(graine)
    n = 10; u = np.linspace(0, 1, n)
    ax = np.stack([.05 * np.sin(u * 3), u * 0, .02 + .94 * long * u], 1)
    P.tube(ax, .010 * (1.15 - u), (.20, .15, .10), 5)
    ram = [ax]
    for k in range(sous):
        f = .08 + .86 * k / sous; s = 1 if k % 2 else -1
        b = np.array([np.interp(f, u, ax[:, j]) for j in range(3)]); L = (.50 - .30 * f) * (.8 + .4 * P.r.random())
        e = np.array([s * math.cos(port), P.r.normal() * .5, math.sin(port)]); e /= np.linalg.norm(e)
        q = b + e * (np.linspace(0, L, 7)[:, None]) + np.array([0, 0, -.16]) * (np.linspace(0, 1, 7)[:, None] ** 2) * L
        P.tube(q, .005 * (1.2 - np.linspace(0, 1, 7)), (.20, .15, .10), 4); ram.append(q)
    for q in ram:
        L = np.linalg.norm(np.diff(q, axis=0), axis=1).sum(); m = int(nb * L)
        w = P.r.random(m) ** .8
        c = np.stack([np.interp(w, np.linspace(0, 1, len(q)), q[:, j]) for j in range(3)], 1)
        t = (q[-1] - q[0]) / (np.linalg.norm(q[-1] - q[0]) + 1e-9)
        d = P.r.normal(size=(m, 3)) + t * 1.1; d[:, 1] *= .6; d /= np.linalg.norm(d, axis=1, keepdims=True)
        un = P.r.normal(size=(m, 3)) * .35 + np.array([0, -.75, .5]); un /= np.linalg.norm(un, axis=1, keepdims=True)
        P.feuilles(c + d * ecart, d, taille * (.7 + .6 * P.r.random(m)), forme, coul, un, .5, plat)
        if fleur:
            mm = int(m * fleur[0]); i = P.r.integers(0, m, mm)
            P.feuilles(c[i] + d[i] * taille * .7, d[i], fleur[1], OVALE, fleur[2], un[i], .3)
    return P


def fronde():
    P = Plante(71); palme(P, np.array([0, 0, .02]), math.pi / 2, 1.5, .96, .0, (.13, .175, .055))
    return P


PLANTES = {  # nom : (modele, vues, demi-largeur de cadre, hauteur de cadre)
    'parasol': (parasol, 8, .55, 1.12), 'alep': (alep, 8, .44, 1.08), 'cypres': (cypres, 4, .128, 1.06), 'palmier': (palmier, 4, .37, 1.04), 'olivier': (olivier, 8, .54, 1.06),
    'platane': (platane, 8, .47, 1.14), 'laurier': (laurier, 4, .64, 1.04), 'bougain': (bougain, 4, .76, 1.02), 'agave': (agave, 4, .92, 1.02), 'agrume': (agrume, 4, .45, 1.04), 'buisson': (buisson, 4, .76, 1.02),
    'r-pin': (lambda: rameau(81, AIGUILLE, .11, (.115, .165, .048), 620, .75, 13), 1, .5, 1.04),
    'r-cypres': (lambda: rameau(82, FINE, .055, (.060, .095, .040), 900, 1.0, 16), 1, .5, 1.04),
    'r-palme': (fronde, 1, .34, 1.04),
    'r-olivier': (lambda: rameau(84, [(0, 0), (.3, .11), (.7, .10), (1, 0), (.7, -.10), (.3, -.11)], .062, (.230, .265, .165), 330, .7, 12), 1, .5, 1.04),
    'r-platane': (lambda: rameau(85, ETOILE, .15, (.155, .225, .058), 42, .5, 9, None, .03, 1.5), 1, .62, 1.16),
    'r-laurier': (lambda: rameau(86, [(0, 0), (.3, .10), (.7, .09), (1, 0), (.7, -.09), (.3, -.10)], .13, (.125, .190, .075), 95, .9, 10, (.35, .05, (.80, .22, .36))), 1, .56, 1.16),
    'r-bougain': (lambda: rameau(87, OVALE, .05, (.12, .175, .06), 90, .6, 12, (2.6, .040, (.62, .05, .29))), 1, .5, 1.04),
    'r-buisson': (lambda: rameau(88, OVALE, .040, (.155, .185, .075), 260, .8, 14), 1, .5, 1.04),
    'r-agrume': (lambda: rameau(89, OVALE, .085, (.080, .145, .036), 95, .6, 11), 1, .5, 1.04),
}


# ------------------------------------------------------------------ prise de vue
def scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = 48; s.cycles.use_denoising = False
    s.cycles.max_bounces = 3; s.cycles.diffuse_bounces = 2; s.cycles.transmission_bounces = 2
    s.render.threads_mode = 'FIXED'; s.render.threads = 2
    s.render.film_transparent = True; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    s.render.filter_size = 1.1; s.render.use_persistent_data = False
    w = bpy.data.worlds.new('ciel'); s.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .62
    l = bpy.data.lights.new('zenith', 'SUN'); l.energy = 1.75; l.angle = 1.9; o = bpy.data.objects.new('zenith', l); s.collection.objects.link(o); o.rotation_euler = (.55, 0, 0)
    c = bpy.data.cameras.new('cam'); c.type = 'ORTHO'; o = bpy.data.objects.new('cam', c); s.collection.objects.link(o); s.camera = o; o.rotation_euler = (math.pi / 2, 0, 0)
    return s


def matiere(nom, attribut, emission):
    m = bpy.data.materials.new(nom); m.use_nodes = True; N, L = m.node_tree.nodes, m.node_tree.links; N.clear()
    a = N.new('ShaderNodeAttribute'); a.attribute_name = attribut; o = N.new('ShaderNodeOutputMaterial')
    if emission:
        e = N.new('ShaderNodeEmission'); L.new(a.outputs['Color'], e.inputs[0]); L.new(e.outputs[0], o.inputs[0])
    else:
        d, t, x = N.new('ShaderNodeBsdfDiffuse'), N.new('ShaderNodeBsdfTranslucent'), N.new('ShaderNodeMixShader')
        x.inputs[0].default_value = .22
        L.new(a.outputs['Color'], d.inputs[0]); L.new(a.outputs['Color'], t.inputs[0]); L.new(d.outputs[0], x.inputs[1]); L.new(t.outputs[0], x.inputs[2]); L.new(x.outputs[0], o.inputs[0])
    return m


def photographier(travail, choix=None):
    d = os.path.join(travail, 'arbres'); os.makedirs(d, exist_ok=True)
    s = scene(); mc, mn = matiere('couleur', 'col', False), matiere('normale', 'nrm', True)
    cam = s.camera
    for nom, (f, vues, demi, haut) in PLANTES.items():
        if choix and nom not in choix:
            continue
        V, T, C, N = f().fini()
        N = N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9)
        petit = nom[:2] == 'r-' or vues == 4 and nom not in ('cypres', 'palmier')
        px = (ECH * 3 // 4 if nom[:2] == 'r-' else ECH * 5 // 8 if petit else ECH)
        s.render.resolution_y = px; s.render.resolution_x = int(round(px * 2 * demi / haut / 4)) * 4
        cam.data.ortho_scale = max(2 * demi, haut); cam.location = (0, -6, haut / 2 - .015); cam.data.clip_end = 20
        for v in range(vues):
            a = v * 2 * math.pi / vues; R = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
            W, n = V @ R.T, N @ R.T
            n = np.where((n[:, 1] > 0)[:, None] & (nom[:2] == 'r-'), -n, n)
            m = bpy.data.meshes.new(nom); m.vertices.add(len(W)); m.vertices.foreach_set('co', W.astype('f4').ravel())
            m.loops.add(T.size); m.loops.foreach_set('vertex_index', T.astype('i4').ravel())
            m.polygons.add(len(T)); m.polygons.foreach_set('loop_start', np.arange(0, T.size, 3, 'i4')); m.polygons.foreach_set('loop_total', np.full(len(T), 3, 'i4'))
            m.update(calc_edges=True)
            for k, val in (('col', np.clip(C, 0, 1)), ('nrm', np.stack([n[:, 0], n[:, 2], -n[:, 1]], 1) * .5 + .5)):
                at = m.attributes.new(k, 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', np.concatenate([val, np.ones((len(W), 1))], 1).astype('f4').ravel())
            o = bpy.data.objects.new(nom, m); s.collection.objects.link(o)
            for suf, mat, vt, ech in (('c', mc, 'Standard', 48), ('n', mn, 'Raw', 12)):
                m.materials.clear(); m.materials.append(mat); s.view_settings.view_transform = vt; s.cycles.samples = ech
                s.render.filepath = os.path.join(d, '%s-%d-%s.png' % (nom, v, suf)); bpy.ops.render.render(write_still=True)
            bpy.data.objects.remove(o); bpy.data.meshes.remove(m)
        print('ARBRE', nom, len(T), 'triangles', s.render.resolution_x, 'x', s.render.resolution_y, flush=True)


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    photographier(a[0], a[1:])
