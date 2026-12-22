#!/usr/bin/env python3
"""GGgames - Corniche : elements de facade de la Riviera, modeles dans Blender et photographies de face.

    <python de Blender> outils/corniche/facades.py <travail> [noms]

Rend <travail>/facades/<nom>-c.png (couleur, alpha), -n.png (normale), -m.png (rouge = vitre, vert = a teinter).
Le mur n'est pas dessine (alpha 0) : le jeu pose son enduit derriere. Lumiere sans direction : les ombres portees restent au jeu.
Tout est calcule ici, aucune donnee exterieure ; aucune enseigne, aucune marque (le jeu ecrit les siennes)."""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bpy
from arbres import matiere, scene

PX = 96                                                       # pixels par metre
BLANC, PIERRE, BOIS, ALU, FER, NOIR = (.82, .80, .75), (.66, .60, .50), (.30, .17, .085), (.62, .63, .64), (.030, .032, .035), (.012, .012, .014)
VITRE, TEINTE, ENDUIT, RIDEAU = (.050, .066, .078), (.74, .74, .73), (.78, .73, .65), (.62, .59, .53)


class Scene:
    """soupe de triangles : x a droite, z en haut, y vers le fond (le devant du mur est y = 0, ce qui depasse a y < 0)"""

    def __init__(self, graine=1):
        self.T, self.C, self.M, self.r = [], [], [], np.random.default_rng(graine)

    def tri(self, t, coul, code=0):
        t = np.asarray(t, float)
        self.T.append(t); self.C.append(np.tile(np.asarray(coul) * (.95 + .1 * self.r.random()), (len(t), 1))); self.M.append(np.full(len(t), code))

    def pousser(self, poly, a0, a1, coul, code=0, axe='x', dec=0.):
        """polygone convexe extrude ; axe x : poly en (y, z) ; axe y : poly en (x, z) ; axe z : poly en (x, y)"""
        p = np.asarray(poly, float); n = len(p)
        f = {'x': lambda q, a: np.stack([np.full(len(q), a), q[:, 0], q[:, 1]], 1), 'y': lambda q, a: np.stack([q[:, 0], np.full(len(q), a), q[:, 1]], 1), 'z': lambda q, a: np.stack([q[:, 0], q[:, 1], np.full(len(q), a)], 1)}[axe]
        A, B = f(p, a0), f(p + dec, a1)
        m = (A.mean(0) + B.mean(0)) / 2; t = []
        for i in range(1, n - 1):
            t += [[A[0], A[i], A[i + 1]], [B[0], B[i], B[i + 1]]]
        for i in range(n):
            j = (i + 1) % n
            t += [[A[i], A[j], B[j]], [A[i], B[j], B[i]]]
        t = np.array(t); nn = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        k = ((t.mean(1) - m) * nn).sum(1) < 0
        t[k] = t[k][:, ::-1]
        t[..., 1] -= (len(self.T) * 7 % 11) * 2.5e-4            # deux faces jamais confondues : sinon le rendu les noircit
        self.tri(t, coul, code)

    def boite(self, x0, x1, y0, y1, z0, z1, coul, code=0):
        self.pousser([(y0, z0), (y1, z0), (y1, z1), (y0, z1)], x0, x1, coul, code)

    def plan(self, x0, x1, z0, z1, y, coul, code=0):
        self.tri([[[x0, y, z0], [x1, y, z0], [x1, y, z1]], [[x0, y, z0], [x1, y, z1], [x0, y, z1]]], coul, code)

    def arc(self, cx, cz, r0, r1, a0, a1, y0, y1, coul, code=0, n=20, joints=0):
        w = np.linspace(a0, a1, n + 1)
        for k in range(n):
            a, b = w[k], w[k + 1]
            if joints and k % (n // joints) == 0:
                a += .02
            self.pousser([(cx + r0 * math.cos(a), cz + r0 * math.sin(a)), (cx + r1 * math.cos(a), cz + r1 * math.sin(a)), (cx + r1 * math.cos(b), cz + r1 * math.sin(b)), (cx + r0 * math.cos(b), cz + r0 * math.sin(b))] if r0 > 0 else
                         [(cx, cz), (cx + r1 * math.cos(a), cz + r1 * math.sin(a)), (cx + r1 * math.cos(b), cz + r1 * math.sin(b))], y0, y1, coul, code, 'y')

    def tour(self, prof, cx, cy, coul, n=14):
        p = np.asarray(prof, float); w = np.arange(n + 1) * 2 * math.pi / n; t = []
        P = np.stack([cx + p[:, :1] * np.cos(w), cy + p[:, :1] * np.sin(w), np.repeat(p[:, 1:], n + 1, 1)], 2)
        for i in range(len(p) - 1):
            for k in range(n):
                t += [[P[i, k], P[i, k + 1], P[i + 1, k + 1]], [P[i, k], P[i + 1, k + 1], P[i + 1, k]]]
        self.tri(t, coul)

    def fini(self):
        T = np.concatenate(self.T); n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
        return T, np.concatenate(self.C), np.concatenate(self.M), n


# ------------------------------------------------------------------ morceaux
def embrasure(S, x0, x1, z0, z1, prof=.20, coul=ENDUIT):
    for a, b, c, d in ((x0 - .001, x0, z0, z1), (x1, x1 + .001, z0, z1), (x0, x1, z1, z1 + .001), (x0, x1, z0 - .001, z0)):
        S.boite(a, b, 0, prof, c, d, coul)


def croisee(S, x0, x1, z0, z1, y, coul=BLANC, bat=2, trav=3, rideau=True, cadre=.055):
    """fenetre a petits bois ; un voilage derriere"""
    S.plan(x0, x1, z0, z1, y + .03, VITRE, 1)
    if rideau:
        for s in range(bat):
            l = (x1 - x0) / bat; a = x0 + s * l
            w = np.linspace(a + .02, a + l * (.42 if s == 0 else 1) - .02, 10) if s == 0 else np.linspace(a + l * .55, a + l - .02, 10)
            for k in range(9):
                S.plan(w[k], w[k + 1], z0 + .03, z1 - .03, y + .028, np.array(RIDEAU) * (.34 + .10 * (k % 2)), 1)
    S.boite(x0, x1, y - .03, y + .03, z0, z0 + cadre * 1.4, coul); S.boite(x0, x1, y - .03, y + .03, z1 - cadre, z1, coul)
    for s in range(bat + 1):
        c = x0 + (x1 - x0) * s / bat; e = cadre if 0 < s < bat else cadre * .9
        S.boite(max(x0, c - e), min(x1, c + e), y - .035, y + .03, z0, z1, coul)
    for k in range(1, trav):
        c = z0 + (z1 - z0) * k / trav
        S.boite(x0, x1, y - .02, y + .02, c - .014, c + .014, coul)


def persienne(S, x0, x1, z0, z1, y, tourne=0., clapet=False):
    """volet a lames ; tourne = angle d'ouverture autour du bord exterieur (rad), clapet = partie basse relevee a la nicoise"""
    k0 = len(S.T); e, m = .038, .055; h = z1 - z0; mil = z0 + h * .42
    S.boite(x0, x0 + m, y - e, y, z0, z1, TEINTE, 2); S.boite(x1 - m, x1, y - e, y, z0, z1, TEINTE, 2)
    for z in (z0, z1 - .07, mil - .035):
        S.boite(x0, x1, y - e, y, z, z + .07, TEINTE, 2)
    n = int(h / .052)
    for k in range(n):
        z = z0 + .075 + (h - .15) * (k + .5) / n
        if abs(z - mil) < .05 or clapet and z < mil:
            continue
        S.pousser([(y - e + .004, z - .022), (y - e + .012, z - .026), (y - .004, z + .020), (y - .012, z + .025)], x0 + m, x1 - m, np.array(TEINTE) * .97, 2)
    if clapet:
        S.plan(x0 + m, x1 - m, z0 + .07, mil - .035, y - .005, np.array(NOIR) * 1.5)
        for k in range(8):
            u = (k + .5) / 8; yy, zz = y - .04 - .34 * (1 - u), z0 + .10 + (mil - z0 - .16) * u * .55 + .16
            S.pousser([(yy - .02, zz - .022), (yy - .012, zz - .028), (yy + .02, zz + .020), (yy + .012, zz + .026)], x0 + m, x1 - m, TEINTE, 2)
        for x in (x0 + .02, x1 - .055):
            S.pousser([(y - .40, z0 + .22), (y - .40, z0 + .28), (y - .02, mil - .03), (y - .02, mil - .09)], x, x + .035, TEINTE, 2)
    if tourne:
        g = x0 if tourne > 0 else x1; c, s = math.cos(tourne), math.sin(tourne)
        for T in S.T[k0:]:
            a, b = T[..., 0] - g, T[..., 1] - y
            T[..., 0], T[..., 1] = g + a * c + b * s, y - a * s + b * c


def appui(S, x0, x1, z, sail=.09, h=.075, coul=PIERRE):
    S.pousser([(-sail, z - h), (0, z - h), (0, z + .012), (-sail, z - .008)], x0, x1, coul)
    S.boite(x0 + .03, x1 - .03, -sail + .02, 0, z - h - .012, z - h, np.array(coul) * .7)


def balcon(S, x0, x1, z, prof=.42, h=.98, serre=.105):
    S.pousser([(-prof, z - .07), (-prof - .03, z - .04), (-prof - .03, z), (0, z), (0, z - .14), (-prof + .1, z - .12)], x0, x1, PIERRE)
    for x in (x0 + .16, x1 - .30):
        S.pousser([(0, z - .14), (-prof * .8, z - .12), (-prof * .7, z - .20), (-.1, z - .38), (0, z - .42)], x, x + .13, PIERRE)
    y = -prof + .02
    S.boite(x0, x1, y - .022, y + .022, z + h - .03, z + h, FER); S.boite(x0, x1, y - .011, y + .011, z + .08, z + .10, FER); S.boite(x0, x1, y - .011, y + .011, z + h - .17, z + h - .155, FER)
    n = int((x1 - x0) / serre)
    for k in range(n + 1):
        x = x0 + (x1 - x0) * k / n; S.boite(x - .008, x + .008, y - .008, y + .008, z + .0, z + h - .02, FER)
        if k < n:
            c = x + (x1 - x0) / n / 2
            S.arc(c, z + h - .093, .034, .046, 0, 2 * math.pi, y - .006, y + .006, FER, 0, 12)
            for s, zz in ((1, z + .30), (-1, z + .30)):
                S.arc(c + s * .02, zz, .022, .032, s * .3, s * 2.9, y - .005, y + .005, FER, 0, 8)
    for x in (x0 + .01, x1 - .01):
        S.boite(x - .015, x + .015, y, 0, z + h - .03, z + h, FER)


def encadrement(S, x0, x1, z0, z1, l=.13, s=.03, coul=BLANC, bas=False):
    S.boite(x0 - l, x0, -s, 0, z0, z1 + l, coul); S.boite(x1, x1 + l, -s, 0, z0, z1 + l, coul); S.boite(x0, x1, -s, 0, z1, z1 + l, coul)
    if bas:
        S.boite(x0 - l, x1 + l, -s, 0, z0 - l * .7, z0, coul)


# ------------------------------------------------------------------ elements : nom -> (dessin, largeur, hauteur) en metres
def fenetre(ouvert, clapet=False, tirage=0.):
    def f(S):
        x0, x1, z0, z1 = .62, 1.62, .14, 1.78
        if ouvert is False:
            x0, x1 = .10, 1.10
        if ouvert is not False:
            embrasure(S, x0, x1, z0, z1); croisee(S, x0 + .02, x1 - .02, z0, z1, .16)
        if ouvert is True:
            persienne(S, x0 - .52, x0 - .02, z0 + .01, z1, -.012); persienne(S, x1 + .02, x1 + .52, z0 + .01, z1, -.012)
        elif ouvert is None:
            persienne(S, x0, x0 + .50, z0 + .01, z1, -.012, tirage); persienne(S, x1 - .50, x1, z0 + .01, z1, -.012, -tirage)
        else:
            S.plan(x0, x1, z0, z1, .05, NOIR); persienne(S, x0, x0 + .497, z0 + .01, z1, .015, 0, clapet); persienne(S, x0 + .503, x1, z0 + .01, z1, .015, 0, clapet)
        appui(S, x0 - .08, x1 + .08, z0)
    return f


def porte_fenetre(S):
    x0, x1, z0, z1 = .66, 1.74, .46, 2.72
    embrasure(S, x0, x1, z0, z1); croisee(S, x0 + .02, x1 - .02, z0, z1, .16, trav=4)
    persienne(S, x0 - .56, x0 - .02, z0 + .01, z1, -.012); persienne(S, x1 + .02, x1 + .56, z0 + .01, z1, -.012)
    balcon(S, .12, 2.28, z0)


def petite(S):
    embrasure(S, .12, .68, .14, .84); croisee(S, .13, .67, .14, .84, .15, bat=1, trav=2, rideau=False); appui(S, .07, .73, .14, .06, .06)
    for k in range(4):
        S.boite(.18 + k * .14, .20 + k * .14, .02, .04, .14, .84, FER)


def oeil(S):
    S.arc(.45, .45, .29, .42, 0, 2 * math.pi, -.035, .02, BLANC, 0, 32, 8); S.arc(.45, .45, .285, .30, 0, 2 * math.pi, 0, .18, ENDUIT, 0, 32); S.arc(.45, .45, 0, .29, 0, 2 * math.pi, .17, .18, VITRE, 1, 32)
    S.boite(.16, .74, .13, .16, .43, .47, BLANC); S.boite(.43, .47, .13, .16, .16, .74, BLANC)


def baie(S):
    x0, x1, z0, z1 = .06, 2.54, .04, 2.26
    embrasure(S, x0, x1, z0, z1, .22, BLANC); y = .17
    S.plan(x0, x1, z0, z1, y + .03, VITRE, 1)
    for a, b, f in ((x0 + .04, x0 + .62, .40), (x1 - .72, x1 - .04, .52)):
        w = np.linspace(a, b, 13)
        for k in range(12):
            S.plan(w[k], w[k + 1], z0 + .05, z1 - .05, y + .028, np.array(RIDEAU) * (f - .11 * (k % 2)), 1)
    for a, b in ((x0, x0 + .05), (x1 - .05, x1), (1.26, 1.34)):
        S.boite(a, b, y - .04, y + .02, z0, z1, ALU)
    S.boite(x0, x1, y - .04, y + .02, z0, z0 + .06, ALU); S.boite(x0, x1, y - .04, y + .02, z1 - .05, z1, ALU)
    n = 13
    for k in range(n):
        z = z1 - .05 * (k + 1); S.pousser([(.06, z), (.052, z + .025), (.06, z + .048), (.07, z + .048), (.07, z)], x0 + .02, x1 - .02, (.80, .80, .78), 2)
    S.boite(1.10, 1.14, y - .06, y - .04, 1.0, 1.16, (.2, .2, .2))


def loggia(S):
    """un etage de balcon moderne, repetable a gauche et a droite (3 m)"""
    S.plan(0, 3, .24, 2.7, 1.10, np.array(BLANC) * .92); S.boite(0, 3, 0, 1.1, .20, .24, (.55, .50, .44)); S.boite(0, 3, 0, 1.1, 2.68, 2.70, BLANC)
    S.plan(.35, 2.65, .26, 2.40, 1.07, VITRE, 1)
    for a, b in ((.35, .40), (2.60, 2.65), (1.46, 1.54)):
        S.boite(a, b, 1.02, 1.08, .26, 2.40, ALU)
    S.boite(.35, 2.65, 1.02, 1.08, 2.35, 2.42, ALU)
    w = np.linspace(.45, 1.05, 11)
    for k in range(10):
        S.plan(w[k], w[k + 1], .30, 2.34, 1.066, np.array(RIDEAU) * (.42 - .1 * (k % 2)), 1)
    S.boite(0, .04, 0, 1.1, .24, 2.70, BLANC); S.boite(2.96, 3, 0, 1.1, .24, 2.70, BLANC)
    S.boite(0, 3, -.06, .02, 0, .24, BLANC); S.boite(0, 3, -.05, -.02, 1.24, 1.29, ALU)
    S.boite(.02, 2.98, -.036, -.030, .30, 1.20, (.20, .25, .26), 1)
    for x in (0.02, 1.0, 2.0, 2.94):
        S.boite(x, x + .04, -.05, -.02, .22, 1.24, ALU)


def panneau_bois(S, x0, x1, z0, z1, y, coul=TEINTE, code=2):
    S.boite(x0, x1, y, y + .05, z0, z1, coul, code)
    d = .05
    S.boite(x0 + d, x1 - d, y - .012, y, z0 + d, z1 - d, np.array(coul) * .97, code); S.boite(x0 + d * 2, x1 - d * 2, y - .024, y - .012, z0 + d * 2, z1 - d * 2, coul, code)


def immeuble(S):
    x0, x1, zc, r, c = .38, 1.72, 2.02, .67, 1.05
    for s, x in ((-1, x0), (1, x1)):
        for k in range(7):
            l = .30 if k % 2 else .22; a, b = (x - l, x) if s < 0 else (x, x + l)
            S.boite(a, b, -.045, .02, k * .288 + .006, (k + 1) * .288 - .006, PIERRE)
    S.arc(c, zc, r, r + .24, 0, math.pi, -.05, .02, PIERRE, 0, 27, 9); S.pousser([(c - .09, zc + r - .03), (c + .09, zc + r - .03), (c + .14, zc + r + .30), (c - .14, zc + r + .30)], -.10, .02, PIERRE, 0, 'y')
    S.arc(c, zc, r - .01, r, 0, math.pi, 0, .25, PIERRE, 0, 27); S.boite(x0 - .002, x0, 0, .25, 0, zc, PIERRE); S.boite(x1, x1 + .002, 0, .25, 0, zc, PIERRE)
    S.arc(c, zc, 0, r, 0, math.pi, .235, .25, VITRE, 1, 27); S.boite(x0, x1, .19, .24, zc - .05, zc + .06, TEINTE, 2)
    for k in range(1, 8):
        a = math.pi * k / 8; S.pousser([(c + .10 * math.cos(a - .1), zc + .10 * math.sin(a - .1)), (c + r * math.cos(a - .016), zc + r * math.sin(a - .016)), (c + r * math.cos(a + .016), zc + r * math.sin(a + .016)), (c + .10 * math.cos(a + .1), zc + .10 * math.sin(a + .1))], .20, .225, FER, 0, 'y')
    S.arc(c, zc, .08, .12, 0, math.pi, .20, .225, FER, 0, 12)
    for a, b in ((x0, c - .005), (c + .005, x1)):
        S.boite(a, b, .20, .25, .05, zc - .05, TEINTE, 2)
        for z, t in ((.12, .72), (.80, 1.40), (1.48, 1.92)):
            panneau_bois(S, a + .08, b - .08, z, t, .188)
    S.boite(x0, x1, .0, .25, 0, .05, PIERRE); S.arc(c + .10, 1.10, .03, .05, 0, 2 * math.pi, .13, .15, (.45, .33, .12), 0, 14)


def villa(S):
    x0, x1, z1 = .20, 1.16, 2.16
    encadrement(S, x0, x1, .04, z1, .11, .03, PIERRE); embrasure(S, x0, x1, .04, z1, .18); S.boite(x0, x1, .14, .19, .04, z1, TEINTE, 2)
    for z, t in ((.14, .70), (.78, 1.30)):
        panneau_bois(S, x0 + .10, x1 - .10, z, t, .128)
    S.plan(x0 + .14, x1 - .14, 1.42, 2.02, .135, VITRE, 1)
    for k in range(5):
        S.boite(x0 + .20 + k * .14, x0 + .215 + k * .14, .11, .13, 1.42, 2.02, FER)
    S.pousser([(-.36, 2.32), (-.36, 2.35), (0, 2.52), (0, 2.42)], .04, 1.32, (.52, .24, .14)); S.boite(.04, 1.32, -.30, 0, 0, .04, PIERRE); S.boite(x1 - .12, x1 - .07, .08, .12, 1.0, 1.05, (.5, .38, .15))


def garage(S):
    x0, x1, z1 = .10, 2.60, 2.16
    embrasure(S, x0, x1, 0, z1, .16); n = 18
    for k in range(n):
        a, b = z1 * k / n, z1 * (k + 1) / n; S.pousser([(.13, a), (.118, a + .012), (.118, b - .012), (.13, b), (.16, b), (.16, a)], x0, x1, TEINTE, 2)
    S.boite(x0, x1, .10, .13, 0, .05, (.10, .10, .10)); S.boite(1.26, 1.44, .08, .12, .92, .97, (.3, .3, .3)); S.boite(x0 - .04, x1 + .04, -.02, 0, z1, z1 + .12, BLANC)


def vitrine(S):
    S.boite(0, 3.2, -.05, .06, 2.32, 2.86, TEINTE, 2); S.boite(0, 3.2, -.09, .06, 2.86, 2.92, TEINTE, 2); S.boite(0, 3.2, -.07, .06, 2.27, 2.32, TEINTE, 2)
    S.boite(0, .14, -.04, .20, 0, 2.27, TEINTE, 2); S.boite(3.06, 3.2, -.04, .20, 0, 2.27, TEINTE, 2)
    for x in (.02, 3.08):
        panneau_bois(S, x, x + .10, .5, 2.2, -.05)
    S.plan(.14, 3.06, 0, 2.27, .62, (.10, .085, .07)); S.boite(.14, 2.05, .10, .60, .46, .50, (.42, .33, .24)); S.boite(.14, 3.06, .10, .62, 2.24, 2.27, (.5, .48, .44)); S.boite(.14, 3.06, .1, .62, 0, .01, (.35, .31, .26))
    r = S.r
    for k in range(13):                                       # l'etalage : volumes de couleur, jamais d'ecriture
        x = .22 + k * .138; h = .10 + .26 * r.random(); S.boite(x, x + .10, .22 + .12 * (k % 2), .34 + .12 * (k % 2), .50, .50 + h, np.array([(.62, .30, .14), (.70, .58, .30), (.25, .38, .30), (.68, .64, .56), (.45, .14, .12)][k % 5]) * .8)
    for z in (1.15, 1.62):
        S.boite(.20, 1.98, .50, .60, z, z + .025, (.42, .33, .24))
        for k in range(10):
            S.boite(.26 + k * .17, .37 + k * .17, .50, .58, z + .025, z + .10 + .16 * r.random(), np.array([(.66, .42, .20), (.35, .20, .12), (.62, .60, .50), (.20, .30, .34)][k % 4]) * .75)
    S.boite(.14, 2.05, .02, .10, .06, .44, TEINTE, 2); S.boite(0, 3.2, 0, .2, 0, .06, PIERRE)
    for a, b in ((.14, .19), (1.06, 1.11), (2.0, 2.08), (3.01, 3.06)):
        S.boite(a, b, .02, .09, .44 if a < 2 else .06, 2.27, TEINTE, 2)
    S.boite(2.08, 3.01, .03, .08, .06, .40, TEINTE, 2); S.boite(2.16, 2.18, -.02, .02, .95, 1.35, (.6, .5, .3)); S.boite(.14, 3.06, .02, .09, 1.95, 2.0, TEINTE, 2)


def cafe(S):
    vitrine_haut = 2.32
    S.boite(0, 3.2, -.05, .06, vitrine_haut, 2.86, TEINTE, 2); S.boite(0, 3.2, -.09, .06, 2.86, 2.92, TEINTE, 2)
    S.plan(0, 3.2, 0, vitrine_haut, 1.6, (.16, .11, .07)); S.boite(0, 3.2, .06, 1.6, 0, .02, (.42, .34, .26)); S.boite(0, 3.2, .06, 1.6, 2.30, 2.32, (.42, .36, .28))
    S.boite(.4, 2.8, 1.0, 1.3, 0, 1.08, (.24, .13, .07)); S.boite(.36, 2.84, .96, 1.34, 1.08, 1.13, (.50, .46, .40))
    for k in range(17):
        S.boite(.5 + k * .135, .56 + k * .135, 1.5, 1.56, 1.40, 1.62 + .10 * S.r.random(), np.array([(.12, .22, .10), (.45, .30, .10), (.35, .08, .06), (.45, .45, .42)][k % 4]))
    S.boite(.4, 2.8, 1.46, 1.6, 1.36, 1.40, (.3, .2, .12))
    for x in (.8, 1.6, 2.4):
        S.tour([(0, 2.02), (.10, 1.92), (.09, 1.90), (0, 1.9)], x, .9, (.75, .55, .28)); S.boite(x - .005, x + .005, .895, .905, 2.0, 2.3, FER)
    for x in (0, 3.06):
        S.boite(x, x + .14, -.04, .2, 0, vitrine_haut, TEINTE, 2)
    for x in (.14, .26, 2.82, 2.94):                          # battants replies
        S.boite(x, x + .035, .0, .5, .02, vitrine_haut, TEINTE, 2)
    for x in (.75, 1.6, 2.45):                                # tabourets
        S.tour([(.14, 0), (.13, .02), (.02, .03), (.02, .70), (.16, .72), (.16, .76), (0, .77)], x, .70, (.10, .10, .10))


def porche(S):
    x0, x1, zc, r, c = .28, 2.12, 1.80, .92, 1.20
    for s, x in ((-1, x0), (1, x1)):
        for k in range(6):
            l = .27 if k % 2 else .19; a, b = (x - l, x) if s < 0 else (x, x + l); S.boite(a, b, -.03, .02, k * .30 + .006, (k + 1) * .30 - .006, PIERRE)
    S.arc(c, zc, r, r + .20, 0, math.pi, -.035, .02, PIERRE, 0, 33, 11); S.arc(c, zc, r - .01, r, 0, math.pi, 0, 1.4, ENDUIT, 0, 33)
    S.boite(x0 - .01, x0, 0, 1.4, 0, zc, ENDUIT); S.boite(x1, x1 + .01, 0, 1.4, 0, zc, ENDUIT); S.boite(x0, x1, 0, 1.4, 0, .01, (.4, .36, .31)); S.plan(x0, x1, 0, zc, 1.42, (.09, .075, .06)); S.arc(c, zc, 0, r, 0, math.pi, 1.41, 1.42, (.09, .075, .06), 0, 33)
    S.plan(.95, 1.45, 0, 2.0, 1.40, (.16, .10, .06))


def grille(S):
    y = .0
    for x in (.02, 1.47, 2.96):
        S.boite(x - .02, x + .04, y - .03, y + .03, 0, 1.98, FER)
    for z in (.10, .72, 1.50):
        S.boite(0, 3, y - .02, y + .02, z, z + .035, FER)
    for k in range(29):
        x = .05 + k * .1; h = 1.74 + .20 * math.sin(math.pi * (x % 1.5) / 1.5)
        S.boite(x - .009, x + .009, y - .009, y + .009, .06, h, FER); S.pousser([(x - .022, h), (x, h - .03), (x + .022, h), (x, h + .085)], y - .006, y + .006, FER, 0, 'y')
        if k % 2 == 0:
            S.arc(x + .05, .42, .032, .045, 0, 2 * math.pi, y - .006, y + .006, FER, 0, 12)
    S.boite(.02, 2.98, y - .006, y + .006, .10, .40, FER)


def store(S):
    """toile a l'italienne, vue de face, repetable"""
    n = 16
    for k in range(n):
        a, b = 3.2 * k / n, 3.2 * (k + 1) / n; c = (.86, .85, .81) if k % 2 else TEINTE; m = 0 if k % 2 else 2
        S.tri([[[a, -.95, .26], [b, -.95, .26], [b, 0, .88]], [[a, -.95, .26], [b, 0, .88], [a, 0, .88]]], c, m)
        S.tri([[[a, -.955, .07], [b, -.955, .07], [b, -.95, .26]], [[a, -.955, .07], [b, -.95, .26], [a, -.95, .26]]], np.array(c) * .94, m)
        S.arc((a + b) / 2, .075, 0, .099, math.pi, 2 * math.pi, -.957, -.953, np.array(c) * .94, m, 8)


def genoise(S):
    """trois rangs de tuiles sous le toit (repetable, 2,56 m)"""
    n = 16; p = 2.56 / n
    for rang, (y, z) in enumerate(((-.07, .0), (-.17, .13), (-.27, .26))):
        S.boite(0, 2.56, y - .0, .02, z + .085, z + .13, ENDUIT)
        for k in range(-1, n + 1):
            c = (k + .5 + .5 * (rang % 2)) * p; tu = np.array([(.56, .28, .17), (.62, .34, .21), (.50, .24, .15)][(k + rang) % 3])
            S.arc(c, z + .005, .055, .072, 0, math.pi, y - .05, .02, tu, 0, 10); S.arc(c, z + .005, 0, .055, 0, math.pi, y + .0, y + .01, ENDUIT, 0, 10)
    S.boite(0, 2.56, -.36, .02, .39, .42, (.55, .28, .17))


def corniche(S):
    S.pousser([(0, 0), (-.05, .0), (-.05, .06), (-.09, .10), (-.10, .16), (-.17, .20), (-.24, .22), (-.26, .30), (0, .34)], 0, 2.56, BLANC)
    for k in range(16):
        x = .04 + k * .16; S.boite(x, x + .08, -.16, 0, .10, .19, BLANC)


def bandeau(S):
    S.pousser([(0, 0), (-.03, .02), (-.05, .07), (-.05, .13), (-.03, .16), (0, .18)], 0, 2.56, BLANC)


def balustrade(S):
    S.boite(0, 2.56, -.13, .13, 0, .13, BLANC); S.pousser([(-.13, .80), (-.16, .83), (-.16, .90), (-.14, .92), (.14, .92), (.16, .90), (.16, .83), (.13, .80)], 0, 2.56, BLANC)
    for k in range(13):
        x = 2.56 * (k + .5) / 13
        S.tour([(.070, .13), (.070, .17), (.040, .19), (.034, .22), (.062, .30), (.072, .38), (.058, .48), (.034, .62), (.030, .68), (.046, .71), (.046, .74), (.066, .76), (.066, .80)], x, 0, BLANC)


def garde_corps(S):
    for z, e in ((.95, .03), (.12, .018), (.80, .014)):
        S.boite(0, 2.56, -.02, .02, z, z + e, FER)
    for k in range(20):
        x = 2.56 * (k + .5) / 20; S.boite(x - .008, x + .008, -.008, .008, .12, .95, FER)
        S.arc(x + .064, .875, .030, .042, 0, 2 * math.pi, -.005, .005, FER, 0, 12)
    for x in (.0, 1.28, 2.54):
        S.boite(x, x + .03, -.02, .02, 0, .98, FER)


ELEMENTS = {'fenetre-ouverte': (fenetre(True), 2.24, 1.90), 'fenetre-tiree': (fenetre(None, tirage=1.05), 2.24, 1.90), 'fenetre-fermee': (fenetre(False), 1.20, 1.90), 'fenetre-nicoise': (fenetre(False, True), 1.20, 1.90),
            'porte-fenetre': (porte_fenetre, 2.40, 2.84), 'petite': (petite, .80, .98), 'oeil': (oeil, .90, .90), 'baie': (baie, 2.60, 2.32), 'loggia': (loggia, 3.0, 2.70), 'immeuble': (immeuble, 2.10, 3.02), 'villa': (villa, 1.36, 2.56),
            'garage': (garage, 2.70, 2.32), 'vitrine': (vitrine, 3.20, 2.94), 'cafe': (cafe, 3.20, 2.94), 'porche': (porche, 2.40, 2.96), 'grille': (grille, 3.0, 2.08), 'store': (store, 3.20, .92),
            'genoise': (genoise, 2.56, .43), 'corniche': (corniche, 2.56, .35), 'bandeau': (bandeau, 2.56, .19), 'balustrade': (balustrade, 2.56, .94), 'garde-corps': (garde_corps, 2.56, .99)}


def photographier(travail, choix=None):
    d = os.path.join(travail, 'facades'); os.makedirs(d, exist_ok=True)
    s = scene(); s.world.node_tree.nodes['Background'].inputs[1].default_value = .85
    l = bpy.data.objects['zenith']; l.data.energy = .75; l.rotation_euler = (.9, 0, 0)
    mats = [('c', matiere('couleur', 'col', False), 'Standard', 64), ('n', matiere('normale', 'nrm', True), 'Raw', 8), ('m', matiere('masque', 'msk', True), 'Raw', 8)]
    cam = s.camera; cam.data.clip_end = 20
    for nom, (f, w, h) in ELEMENTS.items():
        if choix and nom not in choix:
            continue
        S = Scene(len(nom)); f(S); T, C, M, N = S.fini(); n = len(T)
        s.render.resolution_x, s.render.resolution_y = int(round(w * PX)), int(round(h * PX))
        cam.data.ortho_scale = max(w, h); cam.location = (w / 2, -6, h / 2)
        m = bpy.data.meshes.new(nom); m.vertices.add(n * 3); m.vertices.foreach_set('co', T.astype('f4').ravel())
        m.loops.add(n * 3); m.loops.foreach_set('vertex_index', np.arange(n * 3, dtype='i4')); m.polygons.add(n); m.polygons.foreach_set('loop_start', np.arange(0, n * 3, 3, 'i4')); m.polygons.foreach_set('loop_total', np.full(n, 3, 'i4')); m.update(calc_edges=True)
        N = np.where((N[:, 1] > .001)[:, None], -N, N)
        for k, v in (('col', C), ('nrm', np.stack([N[:, 0], N[:, 2], -N[:, 1]], 1) * .5 + .5), ('msk', np.stack([M == 1, M == 2, M * 0], 1).astype(float))):
            a = m.attributes.new(k, 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.repeat(np.concatenate([np.clip(v, 0, 1), np.ones((n, 1))], 1), 3, 0).astype('f4').ravel())
        o = bpy.data.objects.new(nom, m); s.collection.objects.link(o)
        for suf, mat, vt, ech in mats:
            m.materials.clear(); m.materials.append(mat); s.view_settings.view_transform = vt; s.cycles.samples = ech
            s.render.filepath = os.path.join(d, '%s-%s.png' % (nom, suf)); bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(o); bpy.data.meshes.remove(m)
        print('FACADE', nom, n, 'triangles', s.render.resolution_x, 'x', s.render.resolution_y, flush=True)


if __name__ == '__main__':
    photographier(sys.argv[1], sys.argv[2:])
