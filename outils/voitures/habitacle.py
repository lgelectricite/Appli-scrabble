"""
Corniche — habitacles des cinq voitures : tout ce qu’ils ont en commun (coquille, portes, volant, sièges, pédales, rétroviseur, commodos, levier…).
La chaîne est celle des postes de l’avion (outils/cockpits/commun.py) : moules, atlas de matières, lumière cuite de jour et de nuit, sonde, paquet GGP1.
Chaque voiture a son fichier interieur_<voiture>.py : ses courbes, sa planche, ses matières.

    POSTE=<travail> MATIERES=<photos ambientCG> FILS=2 <python de Blender> outils/voitures/interieur_pitchoun.py <étape>
        geo | sens | atlas | rendre [vue…] | cuire [jour nuit sonde] [ech= sommets= taille=] | paquet         comme commun.py
    Le paquet va dans data/corniche/voitures/<voiture>-poste.bin et -poste-*.webp ; grain.webp (matière de près) y est commun aux cinq.

Repère du poste : celui de la voiture (x à droite, y en haut, nez vers −z), ramené à la hauteur et à l’avancée de l’œil : œil = (oeil.x, 0, 0).
"""
import math, os, sys
sys.dont_write_bytecode = True
ICI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, ICI); sys.path.insert(0, os.path.join(ICI, '..', 'cockpits'))
import numpy as np
import commun
from commun import *
from legers import X, Y, Z, nn, lisse, reechantillonner, boudin, sangle, RUBAN
from coque import Coque

commun.SORTIE = os.path.join(commun.RACINE, 'data', 'corniche', 'voitures')
_et = commun.etiquettes; commun.etiquettes = lambda P, W=512, H=512, cap=17: _et(P, W, H, cap)              # peu de textes dans une voiture : un quart de l’image des avions suffit


# ===================================================================== outils
def oriente(M, vers):
    """chaque carte du moule regarde le point « vers » : le jeu ne dessine que l’endroit d’une face"""
    V = np.array(M.v); d = {}
    for f, c in zip(M.f, M.c): p = V[list(f)]; n = np.cross(p[1] - p[0], p[2] - p[0]); n = n if len(f) == 3 else np.cross(p[2] - p[0], p[3] - p[1]); d[c] = d.get(c, 0) + n @ (np.asarray(vers) - p.mean(0))
    for i, c in enumerate(M.c):
        if d[c] < 0: M.f[i] = M.f[i][::-1]; M.uv[i] = M.uv[i][::-1]
    return M


def lampe(M, code):
    for c in M.cartes: c['lampe'] = code
    return M


def interp(t, x, y): return float(np.interp(t, x, y))


def courbe(pts, n):
    """courbe lisse, n points à pas régulier"""
    return reechantillonner(lisse(pts, 8 * n), n, False)


def bande(M, A, B, mat, prof, dens=1.0, lum=1.0, vers=(0, 0, 0), n=None):
    """ruban tendu entre deux lignes A et B (mêmes longueurs) : prof = [(part de A vers B, relief vers l’intérieur)…]"""
    A, B = np.asarray(A, float), np.asarray(B, float); G = []
    for t, h in prof:
        P = A + (B - A) * t; l = np.gradient(P, axis=0); w = np.cross(l, B - A); w /= np.maximum(np.linalg.norm(w, axis=1), 1e-9)[:, None]; w *= np.sign((w * (np.asarray(vers) - P)).sum(1))[:, None]; G.append(P + w * h)
    M.nappe(G, mat, dens=dens, lum=lum); return M


def points(P, m, pts, fil, pas=0.0065, l=0.0042, e=0.0010, piece=-1, z=0.0006, biais=0.0, lum=0.0):
    """couture en relief : de vrais points de fil, posés le long d’une ligne de l’espace. m : fonction (point, tangente) → normale"""
    p = np.asarray(pts, float); d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]); q = pas / 2; n0 = len(P.textes)
    while q < d[-1]:
        c = np.array([np.interp(q, d, p[:, k]) for k in range(3)]); a = np.array([np.interp(max(q - 0.002, 0), d, p[:, k]) for k in range(3)]); b = np.array([np.interp(min(q + 0.002, d[-1]), d, p[:, k]) for k in range(3)]); t = nn(b - a); w = nn(m(c, t)); r = repere(c, t, np.cross(w, t)) @ R(Z, biais)
        P.trait(r, [(-l / 2, 0), (l / 2, 0)], e, fil, z, lum); P.textes[-1]['piece'] = piece; q += pas
    return len(P.textes) - n0


# ===================================================================== un habitacle
class Habitacle:
    """K : réglages de la voiture. Courbes de la coquille (repère du poste), relevées sur la carrosserie :
    base, entete : bords bas et haut du pare-brise, demi-courbes [(x, y, z)…] du milieu au montant ; ceinture, haut : bas et haut des vitres de côté [(z, x, y)…] ;
    montant : [(y, z avant, z arrière)…] ; piedB : (z avant, z arrière) du montant milieu ; fond : z de la cloison ou du hayon"""

    def __init__(s, nom, oeil, K, larg=1536, haut=1024, dens=760, lum=(1024, 512), dl=260):
        s.nom, s.K = nom, K; s.oeil = np.array(oeil, float); r = np.array(K.get('ref', oeil[1:])) - s.oeil[1:]          # ref : hauteur et avancée de l’œil quand les courbes ont été relevées
        for q in ('base', 'entete'): K[q] = [(a, b + r[0], c + r[1]) for a, b, c in K[q]] if q in K else None
        for q in ('ceinture', 'haut'):
            if q in K: K[q] = [(a + r[1], b, c + r[0]) for a, b, c in K[q]]
        if 'montant' in K: K['montant'] = [(a + r[0], b + r[1], c + r[1]) for a, b, c in K['montant']]
        s.C = Coque(nom, oeil); s.P = Poste(nom + '-poste', larg, haut, dens, lum[0], lum[1], dl); s.P.ll, s.P.hl = lum; s.P.matiere_moitie = True; s.xo = oeil[0]; s.V = (oeil[0] * 0.35, -0.10, 0.05)
        s.sol = K.get('sol', 0.17) - oeil[1]; matieres(); pieces_communes(s.P); s.P.meta['force_lampe'] = K.get('force_lampe', {1: 9.0, 2: 7.0})
        sym = lambda q: (lambda e: np.concatenate([e[:0:-1] * (-1, 1, 1), e]))(np.array(K[q], float)); s.base = sym('base') if 'base' in K else None; s.entete = sym('entete') if 'entete' in K else None
        z, x, y = np.array(K['ceinture']).T; s.xc, s.yc = (lambda t: np.interp(t, z, x)), (lambda t: np.interp(t, z, y))
        if 'haut' in K: a, b, c = np.array(K['haut']).T; s.xh, s.yh = (lambda t: np.interp(t, a, b)), (lambda t: np.interp(t, a, c))

    def fixe(s, nom, M, m=None, vers=None, **k):
        if vers is not None: oriente(M, vers)
        return s.P.fixe(nom, M, m, **k)

    def symetrique(s, f):
        for c, g in ((-1, 'G'), (1, 'D')): f(c, g)

    # ----------------------------------------------------------------- coquille
    def cadre_pare(s, mat='montant', joint_='joint'):
        """montants de pare-brise, joint de glace, baguette haute"""
        P, K = s.P, s.K; y, za, zb = np.array(K['montant'], float).T; lim = K.get('limite', 0.80); ep = K.get('ep_montant', 0.030); n = K.get('n_montant', 10); ys = np.linspace(y[0], y[-1], n); s.lig_av, s.lig_ar = [], []
        for v in ys:
            a, b = np.interp(v, y, za), np.interp(v, y, zb); m, h = (a + b) / 2, max((b - a) / 2, K.get('min_montant', 0.034)); a, b = m - h, m + h; zs = np.linspace(a, b, 7); xs = lim - s.C.rayon(np.array([(lim, max(v, float(s.yc(z)) + 0.014), z) for z in zs]), (-1, 0, 0), s.C._peau())
            bon = np.isfinite(xs) & (xs > 0.3) & (xs < s.xc(zs) + 0.004); xs = np.interp(zs, zs[bon], xs[bon]) if bon.any() else s.xc(zs); k = np.polyfit(zs, xs, 1); s.lig_ar.append((np.polyval(k, b) - 0.006, v, b))
        B = np.array(s.lig_ar); t = np.linspace(0, 1, n); f = np.polyfit(t, B[:, 0], 2); B[:, 0] = np.polyval(f, t); f = np.polyfit(t, B[:, 2], 3); B[:, 2] = np.polyval(f, t); d = nn(K.get('dir_montant', (-0.60, 0, -0.80))); w = K.get('l_montant', (0.050, 0.072)); A = B + d * (w[0] + (w[1] - w[0]) * t ** 1.5)[:, None]; s.lig_ar, s.lig_av = B, A
        if K.get('monte'):          # montant prolongé sous la garniture de toit, le long de sa courbe
            q = K['monte']; B = np.vstack([B, B[-1] + (B[-1] - B[-2]) * q]); A = np.vstack([A, A[-1] + (A[-1] - A[-2]) * q])
        def un(c, g):
            M = Maille(); a, b = A * (c, 1, 1), B * (c, 1, 1); bande(M, a, b, mat, [(0.0, -0.004), (0.0, 0.010), (0.12, ep * 0.72), (0.34, ep * 0.98), (0.62, ep), (0.86, ep * 0.76), (1.0, 0.012), (1.0, -0.004)], dens=0.9, lum=1.2, vers=(c * 0.1, 0, 0.2)); s.fixe('montant' + g, M, vers=(c * 0.1, -0.02, 0.1))
            M = Maille()
            for l in (a, b): M.tube(l, 0.0055, 0.0065, 6, joint_, X, False, dens=0.5, lum=0.6)
            P.fixe('joint_montant' + g, M)
        s.symetrique(un); h = courbe(s.entete, 21); h = h[np.abs(h[:, 0]) < K.get('joint_haut', 9)]; M = Maille(); M.tube(h + (0, -0.004, 0.002), 0.007, 0.006, 6, joint_, Y, False, dens=0.5, lum=0.6)
        M.tube(courbe(s.base, 25) + (0, 0.000, 0.004), 0.007, 0.006, 6, joint_, Y, False, dens=0.5, lum=0.6); P.fixe('joints_pare', M)

    def ciel(s, mat='plafond', z1=None, ep=0.030, trou=None, rangs=7, brin='montant'):
        """garniture de toit, bord de vitre à bord de vitre ; trou : (demi-largeur, z avant, z arrière) d’un toit vitré"""
        K = s.K; z1 = z1 or K['haut'][-1][0]; e = np.array(K['entete'], float); U = np.array([-1, -0.965, -0.90, -0.78, -0.58, -0.32, 0, 0.32, 0.58, 0.78, 0.90, 0.965, 1]); G = []
        zmax = lambda x: np.interp(abs(x), e[:, 0], e[:, 2]); ymax = lambda x: np.interp(abs(x), e[:, 0], e[:, 1])
        for k, t in enumerate(np.linspace(0, 1, rangs) ** 0.9):
            l = []
            for u in U:
                zz = K['haut'][0][0]; x0 = np.interp(zz, [q[0] for q in K['haut']], [q[1] for q in K['haut']]) * u; z = (zmax(x0) + 0.004) * (1 - t) + z1 * t; x = s.xh(z) * u; a = abs(u); yb = s.yh(z); lb = s.xh(z)
                if a > 0.95: y = yb + (0.004 if a == 1 else 0.010); x = np.sign(u) * (lb - (0.004 if a == 1 else 0.026))
                else: y = float(s.C.toit(x, z)[0]) - ep; y = min(y, yb + 0.10) if np.isfinite(y) else yb + 0.05
                if a == 0.90: y = yb + 0.030 if y > yb + 0.030 else y; x = np.sign(u) * (lb - 0.052)
                if k == 0 and a <= 0.95: y = min(y, float(ymax(x)) - 0.004); z = float(zmax(x)) + 0.004
                l.append((x, y, z))
            G.append(l)
        G = np.array(G); s.G_ciel = G
        if trou is None: M = Maille(); M.nappe(G, mat, dens=0.55, lum=0.9); s.fixe('ciel', M, vers=(0, -0.2, 0.2)); return
        return G

    def flanc(s, z0, z1, nom, prof, n=7, mats=None, dens=0.8, lum=0.9, extra=None):
        """bas de paroi d’une porte à l’autre : prof = [(hauteur sous la ceinture, retrait, matière de la bande qui suit)…]"""
        def un(c, g):
            zs = np.linspace(z0, z1, n); M = Maille(); L = []
            for h, r, m in prof: L.append([(c * (float(s.xc(z)) - r - (extra(z, h) if extra else 0)), float(s.yc(z)) - h, z) for z in zs])
            i = 0
            while i < len(prof) - 1:
                j = i + 1
                while j < len(prof) - 1 and prof[j][2] == prof[i][2]: j += 1
                M.nappe(L[i:j + 1], prof[i][2], dens=dens, lum=lum); i = j
            s.fixe(nom + g, M, vers=(0, -0.3, (z0 + z1) / 2))
        s.symetrique(un)

    def mur(s, c, z, h, r): return np.array((c * (float(s.xc(z)) - r), float(s.yc(z)) - h, z))

    def pied(s, nom, za, zb, y0=None, mat='montant', ep=0.030, n=5, lh=None):
        """montant vertical entre deux vitres (za, zb : à la ceinture ; lh : décalage en haut)"""
        lh = lh or (0, 0)
        def un(c, g):
            A, B = [], []
            for t in np.linspace(0, 1, n):
                for L, z, d in ((A, za, lh[0]), (B, zb, lh[1])): w = z + d * t; yb = float(s.yc(w)) - 0.004; yh = float(s.yh(w)) + 0.012; y = yb + (yh - yb) * t; xb = float(s.xc(w)); xh = float(s.xh(w)); x = float(s.C.paroi(w, min(max(y, yb + 0.01), yh - 0.02))[0]); x = x if 0.3 < x < xb + 0.02 else xb + (xh - xb) * t; L.append((c * (x - 0.004), y, w))
            M = Maille(); bande(M, A, B, mat, [(0, -0.004), (0, 0.012), (0.14, ep), (0.86, ep), (1, 0.012), (1, -0.004)], dens=0.7, lum=0.8, vers=(0, -0.1, (za + zb) / 2)); s.fixe(nom + g, M, vers=(0, -0.1, (za + zb) / 2))
        s.symetrique(un)

    def fond(s, lun, z, ybas, mat='bas', mat2='montant', ez=0.0, n=36, w=None):
        """paroi du fond percée de la lunette : lun = boucle de la vitre (repère du poste) ; z : profondeur de la paroi au bord"""
        c = lun.mean(0); a = np.arctan2(lun[:, 1] - c[1], lun[:, 0] - c[0]); lun = lun[np.argsort(a)]; h = reechantillonner(lun, n); d = lambda k, dz: [(c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k, p[2] + dz) for p in h]; zf = s.K['haut'][-1][0] if 'haut' in s.K else z; L, Hh = w or float(s.xh(zf)), float(s.yh(zf)) + 0.07; o = []
        for p in h:
            v = np.array((p[0] - c[0], p[1] - c[1])); v /= np.linalg.norm(v); k = min((abs((np.sign(v[0]) * (L + 0.06) - c[0]) / v[0]) if abs(v[0]) > 1e-6 else 9), ((Hh if v[1] > 0 else ybas) - c[1]) / v[1] if abs(v[1]) > 1e-6 else 9); o.append((c[0] + v[0] * k, c[1] + v[1] * k, z + ez * (v[1] > 0)))
        M = Maille(); M.anneaux([o, d(1.10, -0.030), d(1.05, -0.034), d(1.0, -0.022), d(0.985, -0.004)], mat, 'pbbb', dens=0.35, lum=0.6, mats=[mat, mat2, mat2, 'joint'], repere_plan=repere((0, 0, 0), X, Y)); s.fixe('fond', M, vers=(0, -0.1, 0))

    # ----------------------------------------------------------------- petites pièces
    def aerateur_rond(s, m, r=0.036, mat='noir', bague='satin', lames=5, tour_=8, nom='aer_rond'):
        P = s.P
        if nom not in P.moules:
            n = 28; M = Maille(); M.tour([(r * 1.22, 0.0), (r * 1.22, 0.004), (r * 1.13, 0.0085), (r * 1.03, 0.0075)], n, bague, tete=False, use=[0.1, 0.4, 0.3], dens=0.9); M.tour([(r * 1.03, 0.0075), (r * 0.99, 0.002), (r * 0.94, -0.030)], n, mat, tete='noirmat', dens=0.8)
            Q = Maille()
            for k in range(lames):
                y = (k - (lames - 1) / 2) * r * 1.72 / lames; w = math.sqrt(max(r * r * 0.90 - y * y, 1e-6)); Q.boite((0, 0, 0), (2 * w, 0.0022, 0.013), mat, 0.0006, dens=0.7); nb = len(Q.v)
                Q.v = [tuple(app(T(0, y, 0.0005) @ R(X, -22), q)) if i >= getattr(Q, 'deb', 0) else q for i, q in enumerate(Q.v)]; Q.deb = nb
            M.ajoute(Q); M.tube([(0, -r * 0.86, 0.006), (0, r * 0.86, 0.006)], 0.0024, 0.0020, 6, mat, X, False, dens=0.6); M.tour([(0.0052, 0.004), (0.0056, 0.0115), (0.0040, 0.0135)], 12, bague, dens=0.8, use=[0.2, 0.5]); P.moule(nom, M)
        P.pose(nom, m @ R(Z, tour_))

    def aerateur(s, nom, m, l, h, lames=5, mat='noir', bague=None, r=0.006, vert=3, prof=0.032, incl=-24):
        """bouche d’air rectangulaire : cadre, lames inclinées, ailettes derrière, curseur"""
        n = 3; e, i = contour(l, h, r, n), contour(l - 0.007, h - 0.007, max(r - 0.002, 0.001), n); f = lambda q, z: np.column_stack([q, np.full(len(q), z)]); M = Maille()
        M.anneaux([f(e, 0.0), f(decale(e, 0.0006), 0.0028), f(decale(i, -0.0006), 0.0028), f(i, 0.0012)], bague or mat, 'bpb', dens=0.9, use=[0.2, 0.5, 0.2]); M.anneaux([f(i, 0.0012), f(i, -prof)], mat, 'b', tete='noirmat', dens=0.4, lum=0.5)
        H, L = h - 0.0075, l - 0.0085
        for k in range(vert): x = (k + 0.5) / vert * L - L / 2; Q = Maille(); Q.boite((x, 0, -0.022), (0.0014, H, 0.014), 'noirmat', 0.0004, dens=0.3, lum=0.4); M.ajoute(Q)
        for k in range(lames): y = (k + 0.5) / lames * H - H / 2; Q = Maille(); Q.boite((0, 0, 0), (L, 0.0021, 0.0145), mat, 0.0007, dens=0.8, lum=0.8); M.ajoute(Q, T(0, y, -0.006) @ R(X, incl))
        M.boite((0, 0, 0.0012), (0.013, 0.0090, 0.0085), mat, 0.0016, rayon=0.0022, n=2, dens=0.9); s.P.fixe(nom, M, m, petit=False)

    def bouton(s, m, x, y, l, h, t=None, ic=None, coul=(228, 230, 232), mat='noir', e=0.0030, taille=0.0030, r=0.0018, lum=1.0, piece=-1):
        P = s.P; k = 'btn_%d_%d_%s' % (round(l * 1e4), round(h * 1e4), mat)
        if k not in P.moules: M = Maille(); M.plaque(contour(l, h, r, 2), e, mat, 0.0007, dens=0.9, use=0.5); P.moule(k, M)
        q = m @ T(x, y, 0); P.pose(k, q, piece)
        if t: P.texte(q, t, 0, 0, taille, coul, z=e + 0.0003, lum=lum, piece=piece)

    def molette(s, m, x, y, r=0.021, h=0.018, mat='noir', bague='satin', index=0.0, textes=(), t=0.0030, nom=None):
        """gros bouton tournant à couronne striée, repère lumineux"""
        P = s.P; k = nom or 'mol_%d_%s' % (round(r * 1e4), mat)
        if k not in P.moules:
            M = Maille(); M.tour([(r * 1.10, 0), (r * 1.10, 0.0020), (r * 1.02, 0.0032)], 28, bague, tete=False, use=[0.1, 0.4], dens=0.8); M.tour([(r, 0.0022), (r * 0.985, h * 0.86), (r * 0.93, h * 0.97), (r * 0.80, h), (r * 0.74, h * 0.93)], 40, mat, creneaux=20, k=0.035, de=(0, 1), use=[0.1, 0.5, 0.5, 0.2], dens=0.9); P.moule(k, M)
        q = m @ T(x, y, 0); a = R(Z, index); P.pose(k, q @ a); P.trait(q @ a, [(0, r * 0.80), (0, r * 0.92)], 0.0016, (240, 240, 238), h * 0.985 + 0.0004, 1.0)
        for ang, tx in textes: w = rad(90 - ang); P.texte(q, tx, math.cos(w) * r * 1.38, math.sin(w) * r * 1.34, t, z=0.0005)

    # ----------------------------------------------------------------- volant
    def volant(s, c, incl, r=0.180, a=0.0140, b=0.0160, mats=('cuir', 'cuirperf'), coutures=(150, 146, 138), branches='trois', plat=0.0, moyeu='rond', habille='satin', coussin='noir', G=True, n=56, k=10, boutons=True, creux=0.034, pouces=0.14):
        """c : centre ; incl : degrés d’inclinaison ; plat : méplat du bas (m) ; rend le repère du volant (z vers le conducteur)"""
        P = s.P; c = np.asarray(c, float); az = np.array((0, math.sin(rad(incl)), math.cos(rad(incl)))); m = repere(c, X, np.cross(az, X)); s.mv, s.rv = m, r; pv = s.pv = P.piece('volant', 'rot', m, Z, (0, 0, 0), 450, -450, 'volant', None, pos=0.5)
        def ray(f): rr = r; q = -math.sin(f) * r - (r - plat); return rr if q <= 0 or not plat else (r - plat) / max(-math.sin(f), 1e-3)
        def ep(f): d = min(abs((math.degrees(f) - v + 180) % 360 - 180) for v in (22, 158)); return 1 + pouces * math.exp(-(d / 13) ** 2)
        def sec(f, w=1.0):
            R0 = ray(f); e = ep(f) * w; u = np.array((math.cos(f), math.sin(f), 0)); t = np.linspace(0, 2 * np.pi, k + 1); return [u * (R0 - a + a * e * math.cos(q) * (1 if math.cos(q) > 0 else 1.0)) + np.array((0, 0, b * e * math.sin(q))) for q in t]
        bor = s.K.get('secteurs', [(-38, 38, 1), (38, 142, 0), (142, 218, 1), (218, 322, 0)])
        for i, (d0, d1, w) in enumerate(bor):
            nn_ = max(4, int(round(n * (d1 - d0) / 360))); M = Maille(); M.nappe([sec(rad(d0 + (d1 - d0) * j / nn_)) for j in range(nn_ + 1)], mats[w], dens=1.5, lum=1.0, boucle=True, use=0.35 if w else 0.25); s._dehors(M, lambda p: np.array((p[0], p[1], 0)) * (1 - a / max(math.hypot(p[0], p[1]), 1e-6))); P.moule('jante%d' % i, M); P.pose('jante%d' % i, m, pv)
        if len(bor) > 1:
            M = Maille(); f = rad(0); L = [np.array(q) for q in sec(0, 1.035)]
            for d0, _, _ in bor: g = [sec(rad(d0) + e, 1.03) for e in (-0.0045, 0.0045)]; Q = Maille(); Q.nappe(g, 'joint', dens=0.6, boucle=True); s._dehors(Q, lambda p: np.array((p[0], p[1], 0)) * (1 - a / max(math.hypot(p[0], p[1]), 1e-6))); M.ajoute(Q)
            P.moule('jante_joints', M); P.pose('jante_joints', m, pv)
        if coutures:          # laçage : points obliques tout autour, à l’intérieur de la jante
            N = int(2 * math.pi * (r - 2 * a) / 0.0088)
            for j in range(N):
                f = 2 * math.pi * j / N; R0 = ray(f); e = ep(f); q = rad(180 - 18); u = np.array((math.cos(f), math.sin(f), 0)); p = u * (R0 - a + a * e * math.cos(q)) + np.array((0, 0, b * e * math.sin(q))); w = nn(u * math.cos(q) * b + np.array((0, 0, math.sin(q) * a))); t = np.array((-math.sin(f), math.cos(f), 0)); g = m @ repere(p, t, np.cross(w, t))
                P.trait(g @ R(Z, 62), [(-0.0030, 0), (0.0030, 0)], 0.0012, coutures, 0.0004, 0); P.textes[-1]['piece'] = pv
        zc = -creux; s.zc = zc
        # branches : lames creusées, du moyeu à la jante
        def branche(ang, l0, l1, e0, e1, mat, r0=0.040, ep_=0.010, z0=0.0, r1=None, dec=0.0):
            u = np.array((math.cos(rad(ang)), math.sin(rad(ang)), 0)); v = np.array((-u[1], u[0], 0)); R1 = (r1 or ray(rad(ang)) - a * 1.7); M = Maille(); L = []
            for t in np.linspace(0, 1, 7):
                w = l0 + (l1 - l0) * t + (0.012 * (t - 0.72) ** 2 / 0.08 if t > 0.72 else 0); z = zc * (1 - t ** 1.6) + z0; o = u * (r0 + (R1 - r0) * t) + v * dec * (1 - t); L.append([tuple(o + v * x * w / 2 + np.array((0, 0, z + zz * ep_))) for x, zz in ((-1, -0.5), (1, -0.5), (1, 0.18), (0.86, 0.5), (-0.86, 0.5), (-1, 0.18))])
            M.anneaux([np.array(q) for q in L], mat, 'b' * 6, dens=0.9, lum=0.9, use=[0.2] * 6); n_ = 'branche%d' % round(ang); n_ += '_%d' % len(P.moules); s._dehors(M, lambda p: np.array(p) * 0 + u * float(np.dot(p, u)) + np.array((0, 0, zc * 0.5))); P.moule(n_, M); P.pose(n_, m, pv); return u, v
        s.branche = branche; s.ray = ray
        return m

    @staticmethod
    def _dehors(M, axe):
        """tourne les faces d’un solide vers l’extérieur de son axe"""
        V = np.array(M.v); d = 0
        for f in M.f: p = V[list(f)]; q = p.mean(0); n = np.cross(p[2] - p[0], p[-1] - p[1]); d += n @ (q - axe(q))
        if d < 0: M.f = [f[::-1] for f in M.f]; M.uv = [u[::-1] for u in M.uv]
        return M

    def coussin(s, l, h, e, mat, r=0.03, bombe=0.010, dy=0.0, sigle='chrome', d=0.030, forme=None):
        """moyeu : coussin de l’airbag, son joint et la petite lettre G"""
        P, m, pv = s.P, s.mv, s.pv; f = lambda q, z: np.column_stack([q, z if hasattr(z, '__len__') else np.full(len(q), z)]); c0 = forme if forme is not None else contour(l, h, r, 5); c0 = np.asarray(c0) + (0, dy); o = c0.mean(0); g = lambda k: o + (c0 - o) * k; b = lambda k: s.zc + e + bombe * (1 - k ** 2.2)
        ce = np.array((0.0, dy)); dd = c0 - ce; ra = np.hypot(dd[:, 0], dd[:, 1])          # deux cercles serrés autour de l’écusson : son ombre reste à son pied
        def rond(j, k): R_ = min(d / 2 + j, k * ra.min()); return f(ce + dd / ra[:, None] * R_, s.zc + e + bombe * (1 - (R_ / ra) ** 2.2))
        M = Maille(); M.anneaux([f(g(0.985), s.zc - 0.020), f(g(1.0), s.zc + e * 0.45), f(g(0.985), s.zc + e * 0.82), f(g(0.945), b(0.945)), f(g(0.80), b(0.80)), f(g(0.55), b(0.55)), rond(0.0060, 0.52), rond(0.0012, 0.46)], mat, 'bbppppp', tete=True, dens=1.2, lum=1.1, use=[0, 0.4, 0.4, 0.1, 0.1, 0.1, 0.1]); P.moule('moyeu', M); P.pose('moyeu', m, pv); q = m @ T(0, dy, s.zc + e + bombe * 0.93)
        if sigle:
            M = Maille(); M.tour([(d * 0.60, 0.0), (d * 0.58, 0.0022), (d * 0.50, 0.0028), (d * 0.47, 0.0010)], 28, sigle, tete='noir', use=[0.3, 0.4, 0.1]); P.moule('sigle', M); P.pose('sigle', q, pv); P.texte(q, 'G', 0, 0, d * 0.52, (226, 228, 230), z=0.0022, lum=0.0, piece=pv, gras=700)
        return q

    def colonne(s, mat='noir', commodos=True, l=0.030):
        """carénage de colonne, commodos (clignotants et phares à gauche, essuie-glaces à droite)"""
        P, m = s.P, s.mv; f = lambda k, z, dy=0.0: [(x, y + dy, z) for x, y in contour(0.090 * k, 0.078 * k, 0.022 * k, 4)]; M = Maille(); M.anneaux([f(1.05, -0.23, -0.004), f(1.03, -0.13, -0.002), f(1.0, s.zc - 0.050), f(0.94, s.zc - 0.040), f(0.60, s.zc - 0.036)], mat, 'bbbp', dens=0.7, lum=0.8, use=[0.1, 0.2, 0.4, 0.2]); P.fixe('colonne', M, m)
        if not commodos: return
        z = s.zc - 0.072; L = s.K.get('commodo', 0.165)
        for c, nom, cle, deg in ((-1, 'commodo_g', 'clignotant', 7), (1, 'commodo_d', 'essuie-glace', 6)):
            M = Maille(); pts = [(0.036 * c, 0.006, 0), (0.062 * c, 0.010, 0.001), (0.100 * c, 0.016, 0.004), ((L - 0.030) * c, 0.022, 0.009), ((L - 0.014) * c, 0.024, 0.011), (L * c, 0.0245, 0.0118)]; M.tube(pts, [0.0072, 0.0062, 0.0064, 0.0082, 0.0086, 0.0066], [0.0056, 0.0050, 0.0052, 0.0064, 0.0066, 0.0050], 10, 'noir', Y, dens=1.0); M.tube([((L - 0.036) * c, 0.0216, 0.0084), ((L - 0.032) * c, 0.0222, 0.0088)], 0.0092, 0.0074, 10, 'satin', Y, True, dens=0.6); P.moule(nom, M); q = m @ T(0, 0, z)
            if c < 0: p1 = P.piece('commodo_g', 'rot', q, Z, (-0.03, 0, 0), -deg, deg, 'commodo.g', None, pos=0.5); P.pose(nom, q, p1); pc = p1
            else: pc = P.piece('commodo_d', 'rot', q, Z, (0.03, 0, 0), 0, deg, 'essuie-glace', None, pos=0); P.pose(nom, q, pc)
            w = q @ repere((c * (L - 0.050), 0.0205, 0.0060 + 0.0052), (1, 0.15 * c, 0.09 * c), Y)
            for i, t in enumerate(('§feux', '§brume') if c < 0 else ('§balai', '§lave')):
                if t in SYMB: P.texte(w, t, (i - 0.5) * 0.013, 0, 0.0058, (230, 232, 234), z=0.0014, lum=0.8, piece=pc)

    # ----------------------------------------------------------------- levier, frein, pédales
    def levier(s, c, h=0.100, pommeau='boule', mat='cuir', grille=True, soufflet='cuir', rapports=5, anneau='satin', incl=10):
        """levier au plancher ; clés levier.x (gauche → droite) et levier.y (arrière → avant), déduites du rapport par voiture-modeles.js"""
        P = s.P; m = T(*c) @ R(X, incl); px = P.piece('levier.x', 'rot', m, Z, (0, -0.06, 0), 9, -9, 'levier.x', None, pos=0.5); py = P.piece('levier.y', 'rot', m, X, (0, -0.06, 0), 11, -11, 'levier.y', None, pos=0.5, parent=px)
        M = Maille(); t = np.arange(17) / 16 * 2 * np.pi; B = []
        for k, (r, y) in enumerate(((0.052, 0.0), (0.050, 0.010), (0.041, 0.016), (0.040, 0.024), (0.031, 0.030), (0.030, 0.038), (0.021, 0.045), (0.018, 0.056), (0.0105, 0.066))):
            w = 1 + 0.05 * (k % 2); B.append(np.column_stack([np.cos(t[:-1]) * r * w, np.full(16, y), -np.sin(t[:-1]) * r * w * (1.15 if k < 3 else 1)]))
        M.anneaux(B, soufflet, 'b' * 8, dens=0.8, lum=0.8); s._dehors(M, lambda p: np.array((0, p[1], 0))); P.moule('soufflet', M); P.pose('soufflet', m, -1)
        M = Maille(); M.tube([(0, 0.05, 0), (0, h, 0)], 0.0052, 0.0052, 8, 'chrome', X, False, dens=0.6); P.moule('tige', M); P.pose('tige', m, py)
        M = Maille(); q = repere((0, h, 0), X, (0, 0, -1))
        if pommeau == 'boule': M.tour([(0.0085, -0.012), (0.0125, -0.006), (0.0190, 0.004), (0.0236, 0.017), (0.0240, 0.027), (0.0210, 0.037), (0.0150, 0.0435), (0.0135, 0.0440)], 22, mat, tete='noir', use=[0.1, 0.2, 0.5, 0.6, 0.6, 0.6, 0.3], dens=1.2)
        else: M.anneaux([np.array([(x * k, y * j + d, z) for x, y in contour(0.044, 0.058, 0.018, 4)]) for k, j, z, d in ((0.42, 0.34, -0.012, 0), (0.62, 0.52, 0.004, 0), (0.92, 0.88, 0.022, 0.002), (1.0, 1.0, 0.040, 0.004), (0.95, 0.96, 0.052, 0.005), (0.78, 0.82, 0.059, 0.005))], mat, 'bbbbp', tete='satin' if pommeau == 'poire' else True, dens=1.2, use=[0.1, 0.3, 0.5, 0.6, 0.4])
        P.moule('pommeau', M); P.pose('pommeau', m @ q, py); zt = 0.0444 if pommeau == 'boule' else 0.0594
        if grille:
            w = m @ q; g = 0.0036
            for i, x in enumerate((-1, 0, 1)): P.trait(w, [(x * 0.0062, -0.0062), (x * 0.0062, 0.0062)], 0.0008, (236, 236, 234), zt, 0.5); P.textes[-1]['piece'] = py
            P.trait(w, [(-0.0062, 0), (0.0062, 0)], 0.0008, (236, 236, 234), zt, 0.5); P.textes[-1]['piece'] = py
            for tx, x, y in (('1', -1, 1), ('2', -1, -1), ('3', 0, 1), ('4', 0, -1)) + ((('5', 1, 1), ('R', 1, -1)) if rapports >= 5 else (('R', 1, -1),)): P.texte(w, tx, x * 0.0062, y * 0.0093, g, (236, 236, 234), z=zt, lum=0.5, piece=py)
        M = Maille(); M.anneaux([np.array([(x, 0, -y) for x, y in contour(0.128 + d, 0.150 + d, 0.030, 5)]) + (0, z, 0) for d, z in ((0.012, -0.006), (0.010, 0.002), (0.0, 0.004), (-0.012, 0.003), (-0.016, -0.004))], anneau, 'bppb', dens=0.8, use=[0.2, 0.4, 0.3, 0]); s._dehors(M, lambda p: np.array((p[0], -0.05, p[2]))); P.moule('tour_levier', M); P.pose('tour_levier', m)

    def frein_main(s, c, L=0.24, mat='cuir'):
        P = s.P; m = T(*c); p = P.piece('frein-main', 'rot', m, X, (0, -0.01, 0.10), 0, 26, 'frein-main', None, pos=0); M = Maille(); M.tube([(0, 0.0, 0.09), (0, 0.022, 0.0), (0, 0.034, -L * 0.45), (0, 0.040, -L * 0.8), (0, 0.040, -L)], [0.012, 0.0125, 0.0145, 0.0145, 0.0105], [0.012, 0.013, 0.0160, 0.0160, 0.0110], 10, mat, X, dens=0.8); M.tube([(0, 0.0405, -L), (0, 0.0405, -L - 0.014)], 0.0062, 0.0062, 8, 'chrome', X, dens=0.6); P.moule('frein_main', M); P.pose('frein_main', m, p)

    def pedales(s, z, y, xs=(-0.115, 0.0, 0.105), trois=True, mat='caoutchouc'):
        P = s.P; x0 = s.xo
        def une(nom, x, l, h, cle, course, dy=0.0):
            k = 'pd_%d' % round(l * 1000); m = repere((x0 + x, y + dy, z), X, (0, 0.80, -0.60))
            if k not in P.moules: M = Maille(); M.plaque(contour(l, h, 0.010, 3), 0.010, mat, 0.003, z0=-0.004, dens=0.9, use=0.9); [M.boite((0, v, 0.0068), (l * 0.82, 0.0044, 0.0030), mat, 0.0008, '-z', dens=0.5) for v in np.linspace(-h * 0.36, h * 0.36, 6)]; M.tube([(0, h * 0.30, -0.004), (0, h * 0.62, -0.050), (0, h * 0.9 + 0.09, -0.075)], 0.0080, 0.0055, 6, 'metal', X, False, dens=0.3); P.moule(k, M)
            P.pose(k, m, P.piece(nom, 'trans', m, (0, -0.35, -1), (0, 0, 0), 0.0, course, cle, None, pos=0))
        une('pedale.gaz', xs[2], 0.052, 0.120, 'pedale.gaz', 0.034, 0.005); une('pedale.frein', xs[1], 0.080 if trois else 0.115, 0.066, 'pedale.frein', 0.030, 0.015)
        if trois: une('pedale.embrayage', xs[0], 0.080, 0.066, 'pedale.embrayage', 0.075, 0.015)

    # ----------------------------------------------------------------- sièges, ceintures
    def siege(s, nom, c, mats=('siege', 'siege2'), l=0.50, hd=0.60, recul=14, tete=True, bas=0.20, dens=0.55, lum=0.55, lod=2, passe='passepoil', cotes=0.115, m=None):
        """siège : assise et dossier à bourrelets latéraux, appuie-tête ; c : milieu de l’assise, à sa hauteur de tissu"""
        P = s.P; M = Maille()
        if nom not in P.moules:
            def bloc(L, H, e, rep, joue, cr):
                w, n_ = L - 2 * cotes * 0.86, lod; Q = Maille(); boudin(Q, w, H, e * 0.86, mats[0], 0.030, 0.012, cr, n_, dens, lum); M.ajoute(Q, rep)
                for k in (-1, 1): Q = Maille(); boudin(Q, cotes, H * 0.985, e * joue, mats[1], 0.036, 0.016, 0, n_, dens * 0.8, lum); M.ajoute(Q, rep @ T(k * (L / 2 - cotes / 2), 0, 0) @ R(Y, -k * 9))
            bloc(l, 0.50, 0.150, repere((0, -0.130, 0.0), X, (0, 0.13, -1)), 1.10, 0.014); do = repere((0, hd / 2 - 0.02, 0.265 + 0.10), (-1, 0, 0), (0, math.cos(rad(recul)), math.sin(rad(recul)))); bloc(l * 0.98, hd, 0.120, do, 1.25, 0.010); s.dossier = do
            Q = Maille(); Q.plaque(contour(l * 0.94, hd * 0.96, 0.05, 3), 0.045, 'noir', 0.012, dens=0.3, lum=0.35); M.ajoute(Q, do @ T(0, 0, 0.002) @ R(Y, 180)); Q = Maille(); Q.boite((0, -0.145 - bas / 2, 0.02), (l * 0.86, bas, 0.46), 'noir', 0.012, '-z', dens=0.25, lum=0.35); M.ajoute(Q)
            if tete:
                Q = Maille(); boudin(Q, 0.265, 0.165, 0.095, mats[1], 0.050, 0.014, 0.0, lod + 1, dens, lum); M.ajoute(Q, do @ T(0, hd / 2 + 0.115, 0.006)); Q = Maille(); boudin(Q, 0.255, 0.155, 0.030, mats[1], 0.050, 0.010, 0, 2, dens * 0.6, lum); M.ajoute(Q, do @ T(0, hd / 2 + 0.115, 0.012) @ R(Y, 180))
                for k in (-0.06, 0.06): M.tube([app(do, (k, hd / 2 - 0.02, 0.045)), app(do, (k, hd / 2 + 0.06, 0.050))], 0.0055, 0.0055, 6, 'chrome', X, False, dens=0.3, lum=0.4)
            P.moule(nom, M)
        P.fixe(nom, M, T(*c) if m is None else T(*c) @ m)

    def ceinture(s, c, zp, yh, siege_, g):
        """baudrier du montant à la boucle, enrouleur"""
        M = Maille(); w = lambda h, r, dz=0.0: s.mur(c, zp + dz, h, r); a = np.array((c * (float(s.xh(zp)) - 0.045), yh, zp)); sangle(M, [a, a + (-c * 0.01, -0.12, 0.0), w(0.02, 0.040), w(0.22, 0.045), w(0.50, 0.050)], 0.0235, Z, n=8, dens=0.5); M.boite(tuple(a + (-c * 0.004, 0.006, 0)), (0.016, 0.040, 0.058), 'noir', 0.004, rayon=0.006, n=2, dens=0.7); s.P.fixe('baudrier' + g, M)

    # ----------------------------------------------------------------- haut : rétroviseur, pare-soleil, plafonnier
    def retroviseur(s, c, l=0.235, h=0.068, mat='noir', vers=None, pied_=None, r=0.026):
        """rétroviseur intérieur ; la glace (meta.miroir) est dessinée par voiture-modeles.js : image vraie en « haute », reflet calculé ailleurs"""
        P = s.P; c = np.asarray(c, float); o = np.array((s.xo, 0.0, 0.0)) if vers is None else np.asarray(vers, float); ar = np.array((0.0, 0.03, s.K.get('lunette_z', 1.45))); n = nn(nn(o - c) + nn(ar - c)); x_ = nn(np.cross(Y, n)); m = repere(c, x_, np.cross(n, x_))
        f = lambda k, z: [(x, y, z) for x, y in contour(l + 2 * k, h + 2 * k, max(r + k, 0.0015), 5)]; M = Maille(); M.anneaux([f(-0.020, -0.030), f(-0.003, -0.022), f(0.004, -0.006), f(0.0042, 0.002), f(0.0022, 0.0034), f(-0.0010, 0.0026), f(-0.0022, 0.0004)], mat, 'pbbppb', fond=True, dens=0.9, use=[0.1, 0.1, 0.3, 0.6, 0.3, 0]); P.fixe('retro', M, m)
        s.miroir = {'m': [round(float(v), 5) for v in m[:3].ravel()], 'l': round(l - 0.003, 4), 'h': round(h - 0.003, 4), 'r': r}
        p = np.asarray(pied_ if pied_ is not None else c + (0, 0.075, -0.05), float); M = Maille(); M.tube(lisse([app(m, (0, 0.006, -0.026)), (app(m, (0, 0.006, -0.026)) + p) / 2 + (0, 0.006, 0), p], 6), [0.0085, 0.0070, 0.0070, 0.0075, 0.0095, 0.0140], [0.0085, 0.0070, 0.0070, 0.0075, 0.0095, 0.0140], 8, mat, X, dens=0.6); P.fixe('pied_retro', M); return m

    def pare_soleil(s, c, l=0.30, h=0.135, mat='plafond', incl=8, tour_=0.0, e=0.013):
        P = s.P; m = T(*c) @ R(Y, tour_) @ repere((0, 0, 0), (-1, 0, 0), (0, math.sin(rad(incl)), -math.cos(rad(incl))))
        if 'pare_soleil' not in P.moules: M = Maille(); M.boite((0, 0, 0), (l, h, e), mat, 0.004, rayon=0.022, n=3, dens=0.6); M.tube([(-l / 2 + 0.02, h / 2 - 0.004, 0.0), (l / 2 - 0.02, h / 2 - 0.004, 0.0)], 0.0050, 0.0050, 8, 'noir', Y, dens=0.4); P.moule('pare_soleil', M)
        P.pose('pare_soleil', m); return m

    def plafonnier(s, c, mat='montant'):
        P = s.P; m = T(*c) @ repere((0, 0, 0), X, (0, 0, 1)); m = m if m[1, 2] < 0 else T(*c) @ repere((0, 0, 0), (-1, 0, 0), (0, 0, 1)); M = Maille(); M.boite((0, 0, 0.006), (0.150, 0.085, 0.016), mat, 0.005, '-z', rayon=0.020, n=4, dens=0.9); P.fixe('plafonnier', M, m); M = lampe(Maille(), 2); M.plaque(contour(0.060, 0.034, 0.008, 3), 0.003, 'lampe', 0.001, z0=0.0135, lampe=2, dens=0.5); lampe(M, 2); P.moule('globe', M); P.pose('globe', m)
        for x in (-0.052, 0.052): s.bouton(m @ T(0, 0, 0.0138), x, 0, 0.020, 0.016, mat='noir', e=0.002)
        P.meta.setdefault('plafonds', []).append([round(float(v), 4) for v in c])

    # ----------------------------------------------------------------- objets de vie
    def croissants(s, m):
        """sachet de papier de la boulangerie, un peu ouvert, taché de beurre"""
        P = s.P; M = Maille(); n = 20; B = []
        for k, (l, h, z, d) in enumerate(((0.150, 0.075, 0.0, 0), (0.158, 0.084, 0.03, 0.002), (0.150, 0.080, 0.09, 0.004), (0.146, 0.060, 0.14, 0.006), (0.150, 0.040, 0.175, 0.010), (0.156, 0.046, 0.190, 0.012))):
            c = contour(l, h, 0.018, 4)[:n]; g = np.random.default_rng(k); B.append([(x * (1 + 0.05 * math.sin(i * 2.1 + k)), y + 0.004 * math.sin(i * 1.7 + 2 * k), z + 0.004 * math.sin(i * 2.6 + k)) for i, (x, y) in enumerate(c)])
        M.anneaux([np.array(b) for b in B], 'kraft', 'b' * 5, dens=0.8, lum=0.7); D = [np.array(b) * (0.975, 0.955, 1) + (0, 0, -0.001) for b in B[2:]][::-1]; M.anneaux(D, 'kraft', 'b' * 3, dens=0.4, lum=0.5); Q = Maille(); boudin(Q, 0.10, 0.03, 0.02, 'croute', 0.012, 0.008, 0, 2, 0.6, 0.5); M.ajoute(Q, T(0.0, 0.0, 0.165)); P.moule('croissants', M); P.pose('croissants', m)
        for t, y, h in (('AU FOUR', 0.0300, 0.0085), ('DE LA CORNICHE', 0.0185, 0.0048), ('Boulangerie · depuis toujours', 0.0095, 0.0028)): P.texte(m @ repere((0, -0.0415, 0.085), X, (0, 0.04, 1)), t, 0, y, h, (138, 62, 34), z=0.0022, lum=0, gras=700 if h > 0.006 else 600)

    def plan_cote(s, m, l=0.105, h=0.190):
        """plan plié de la côte"""
        P = s.P; M = Maille(); M.boite((0, 0, 0.004), (l, h, 0.008), 'papier', 0.0012, dens=0.7); P.moule('plan', M); P.pose('plan', m); q = m @ T(0, 0, 0.0084); w = l / 0.105
        P.trait(q, [(-l * 0.46, h * 0.40), (l * 0.46, h * 0.40)], h * 0.16, (28, 92, 140), 0.0, 0); P.texte(q, 'LA CÔTE', 0, h * 0.415, 0.0085 * w, (250, 250, 246), z=0.0003, lum=0, gras=700); P.texte(q, 'de Nice à Menton', 0, h * 0.365, 0.0042 * w, (250, 250, 246), z=0.0003, lum=0)
        g = np.random.default_rng(3); y0 = -h * 0.05; xs = np.linspace(-0.46, 0.46, 9) * l; c = [(x, y0 + h * 0.10 * math.sin(i * 1.3) + h * 0.05 * g.random()) for i, x in enumerate(xs)]
        for a, b in zip(c[:-1], c[1:]): P.trait(q, [((a[0] + b[0]) / 2, -h * 0.46), ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)], abs(b[0] - a[0]) * 1.02, (128, 186, 208), 0.0001, 0)
        P.trait(q, c, 0.0016, (206, 74, 40), 0.0003, 0); P.trait(q, [(x, y + h * 0.10 + 0.012 * math.sin(k * 2)) for k, (x, y) in enumerate(c)], 0.0011, (214, 150, 30), 0.0003, 0)

    # ----------------------------------------------------------------- vitres et sortie
    def vitres(s, quads):
        for nom, g, pts in quads: s.P.vitre(nom, pts, g)

    def verre_pare(s, rangs=7, cols=13, e=0.004):
        """grille courbe du pare-brise, d’un montant à l’autre, sur la vraie surface de la carrosserie"""
        b, h = courbe(s.base, 61), courbe(s.entete, 61); p = []
        for i in range(rangs):
            t = i / (rangs - 1); L = b + (h - b) * t; L = reechantillonner(L, cols, False)
            for q in L:
                r = s.C.rayon([(q[0], q[1], -4.0)], (0, 0, 1), s.C._peau())[0] - 4; z = r if np.isfinite(r) and abs(r - q[2]) < 0.16 and 0 < i < rangs - 1 else q[2]; p += [round(float(q[0]), 4), round(float(q[1]), 4), round(float(z) + e, 4)]
        v = {'rangs': rangs, 'cols': cols, 'p': p, 'pare': 1}; es = s.C.meta.get('essuies')
        if es:          # pivots des balais (posés par la carrosserie) ramenés sur le verre : x, et longueur le long du verre depuis le bas
            q = np.array(p).reshape(rangs, cols, 3)[:, cols // 2]; d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]); v['balais'] = [[round(float(es[k][0][0]), 4), round(float(np.interp(es[k][0][1] - s.oeil[1], q[:, 1], d)) - 0.02, 4)] for k in ('essuieG', 'essuieD')]; v['course'] = s.C.meta.get('balayage', 1.45); v['portee'] = s.K.get('portee', 0.56)
        return v

    def glaces_portes(s, bombe=1.25):
        """glaces des rétroviseurs de porte : contour relevé sur la carrosserie (matière 24), lissé, réglé pour l’œil du conducteur ; dessinées par voiture-modeles.js avec celle du dedans"""
        T, M = s.C.T, s.C.M; V = T[M == 24]; V = V[(V.mean(1)[:, 0] < -0.40) & (V.mean(1)[:, 1] < 0.05)].reshape(-1, 3)
        if not len(V): return []
        lo, hi = V.min(0), V.max(0); c = (lo + hi) / 2; a = np.arange(28) / 28 * 2 * np.pi; q = V[:, :2] - c[:2]; d = np.column_stack([np.cos(a), np.sin(a)]); r = (q @ d.T).max(0); r = (np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4          # fonction d’appui, lissée : contour convexe et rond
        dr = (np.roll(r, -1) - np.roll(r, 1)) / (4 * np.pi / 28); p = d * r[:, None] + np.column_stack([-np.sin(a), np.cos(a)]) * dr[:, None]
        k = np.linalg.lstsq(np.column_stack([q, np.ones(len(q))]), V[:, 2], rcond=None)[0]; z = p @ k[:2] + k[2] + 0.0022; F = s.C.T[s.C.M == 0].reshape(-1, 3); g = (F[:, 2] > 0.0) & (F[:, 2] < 0.9) & (F[:, 1] > -0.75) & (F[:, 1] < -0.30); fl = float(np.percentile(np.abs(F[g][:, 0]), 85)); fin = float(F[:, 2].max()); ce = float(np.interp(0.3, *np.array(s.K['ceinture']).T[[0, 2]])); out = []
        for e in (-1, 1):
            m = np.array((-c[0] * e, c[1], float(k[2]))); o = np.array((s.xo, 0.0, 0.0)); n = nn(nn(o - m) + nn(np.array((e * 0.055, -0.035, 1.0)))); P_ = [[round(float(-x * e), 4), round(float(y), 4), round(float(z_ - k[2]), 4)] for (x, y), z_ in zip(p, z)]
            out.append({'c': [round(float(v), 4) for v in m], 'n': [round(float(v), 4) for v in n], 'p': P_ if e < 0 else P_[::-1], 'r': bombe, 'flanc': [round(e * fl, 3), round(ce, 3), round(fin, 3)]})
        return out

    def lancer(s, VUES, meta, yeux=None, pos_sonde=None, qualite=None):
        commun.Q_POS = float(s.K.get('qpos', commun.Q_POS))          # voitures longues : le fond dépasse 1,82 m, on range les positions un peu plus gros (0,08 mm)
        P = s.P; m = {'gain': s.K.get('gain', 6.0), 'soleil': s.K.get('soleil', 1.8), 'oeil': {'x': float(s.xo), 'y': 0, 'z': 0, 'fov': 62, 'tangage': s.K.get('tangage', -5), 'place': {'x': float(s.oeil[0]), 'y': float(s.oeil[1]), 'z': float(s.oeil[2])}}, 'miroir': {**s.miroir, 'portes': s.glaces_portes(), **s.K.get('miroir', {})} if hasattr(s, 'miroir') else None}; m.update(P.meta); m.pop('force_lampe', None); m.update(meta); yeux = yeux or ((s.xo, 0, 0), (-s.xo, 0, 0.0), (0, 0.02, 0.25))
        if sys.argv[1:2] == ['sens']: P.stats(); P.ranger(); sens(P, yeux, int(dict(q.split('=') for q in sys.argv[2:] if '=' in q).get('n', 5000))); return
        q = {'couleur': 88, 'matiere': 84, 'jour': 90, 'nuit': 88, 'reflets': 80}; q.update(qualite or {}); etapes(P, VUES, meta=m, qualite=q, pos_sonde=pos_sonde or (0, -0.05, -0.25))
        f = os.path.join(commun.SORTIE, 'poids.json')
        if sys.argv[1:2] == ['paquet'] and os.path.exists(f): os.remove(f)          # liste propre aux avions : ici, c’est outils/corniche/index.py qui recense


def _symboles(n=44):
    """pictogrammes dessinés ici (traits simples, formes d’usage courant) : phares, essuie-glace, dégivrage…"""
    from PIL import Image, ImageDraw
    k = 6; N = n * k; S = commun.SYMBOLES; e = int(N * 0.075)
    def faire(nom, f): im = Image.new('L', (N, N), 0); f(ImageDraw.Draw(im), lambda *p: [(x * N, y * N) for x, y in zip(p[::2], p[1::2])]); S[nom] = im.resize((n, n), Image.LANCZOS)
    li = lambda d, q, w=1.0: d.line(q, fill=255, width=max(1, int(e * w)), joint='curve')
    arc = lambda d, x, y, r, a, b, w=1.0: d.arc([(x - r) * N, (y - r) * N, (x + r) * N, (y + r) * N], a, b, fill=255, width=max(1, int(e * w)))
    def feux(d, p, pente=0.06): d.chord([0.44 * N, 0.20 * N, 1.04 * N, 0.80 * N], -90, 90, fill=0, outline=255, width=e); li(d, p(0.74, 0.20, 0.74, 0.80)); [li(d, p(0.62, 0.26 + 0.16 * i, 0.10, 0.26 + 0.16 * i + pente)) for i in range(4)]
    faire('§feux', feux); faire('§brume', lambda d, p: (feux(d, p, 0.10), li(d, p(0.34, 0.20, 0.28, 0.40, 0.38, 0.60, 0.30, 0.86), 0.9)))
    faire('§balai', lambda d, p: (arc(d, 0.5, 0.86, 0.62, 205, 335), arc(d, 0.5, 0.86, 0.26, 205, 335), li(d, p(0.5, 0.90, 0.80, 0.34)), li(d, p(-0.04 + 0.0, 0.62, 0.26, 0.76), 0.9), li(d, p(1.04, 0.62, 0.74, 0.76), 0.9)))
    faire('§lave', lambda d, p: (arc(d, 0.5, 1.0, 0.56, 205, 335), li(d, p(0.5, 0.94, 0.5, 0.40)), arc(d, 0.30, 0.42, 0.18, 200, 350, 0.8), arc(d, 0.70, 0.42, 0.18, 190, 340, 0.8)))
    faire('§detresse', lambda d, p: (d.polygon(p(0.5, 0.08, 0.96, 0.88, 0.04, 0.88), outline=255, width=e), d.polygon(p(0.5, 0.36, 0.72, 0.74, 0.28, 0.74), outline=255, width=e)))
    faire('§degivre', lambda d, p: (d.polygon(p(0.06, 0.22, 0.94, 0.22, 0.80, 0.74, 0.20, 0.74), outline=255, width=int(e * 0.9)), [li(d, p(0.32 + 0.18 * i, 0.96, 0.27 + 0.18 * i, 0.80, 0.37 + 0.18 * i, 0.62, 0.32 + 0.18 * i, 0.42), 0.8) for i in range(3)]))
    faire('§vent', lambda d, p: ([d.ellipse([(0.5 + 0.24 * math.cos(a) - 0.17) * N, (0.5 + 0.24 * math.sin(a) - 0.17) * N, (0.5 + 0.24 * math.cos(a) + 0.17) * N, (0.5 + 0.24 * math.sin(a) + 0.17) * N], fill=255) for a in (0.3, 0.3 + 2.094, 0.3 + 4.189)], d.ellipse([0.42 * N, 0.42 * N, 0.58 * N, 0.58 * N], fill=0)))
    faire('§froid', lambda d, p: [li(d, p(0.5 - 0.42 * math.cos(a), 0.5 - 0.42 * math.sin(a), 0.5 + 0.42 * math.cos(a), 0.5 + 0.42 * math.sin(a)), 0.9) for a in (math.pi / 2, math.pi / 6, -math.pi / 6)])
    faire('§visage', lambda d, p: (d.ellipse([0.10 * N, 0.08 * N, 0.36 * N, 0.34 * N], fill=255), li(d, p(0.24, 0.40, 0.30, 0.68, 0.62, 0.70, 0.66, 0.92), 1.4), li(d, p(0.92, 0.24, 0.52, 0.24), 0.9), li(d, p(0.62, 0.14, 0.50, 0.24, 0.62, 0.34), 0.9)))
    faire('§serrure', lambda d, p: (d.rounded_rectangle([0.18 * N, 0.44 * N, 0.82 * N, 0.90 * N], 0.06 * N, fill=255), arc(d, 0.5, 0.42, 0.24, 180, 360, 1.1), d.ellipse([0.43 * N, 0.58 * N, 0.57 * N, 0.72 * N], fill=0)))
    faire('§son', lambda d, p: (d.polygon(p(0.08, 0.36, 0.26, 0.36, 0.50, 0.14, 0.50, 0.86, 0.26, 0.64, 0.08, 0.64), fill=255), arc(d, 0.50, 0.5, 0.22, -45, 45), arc(d, 0.50, 0.5, 0.40, -45, 45)))
    faire('§tel', lambda d, p: (arc(d, 0.86, 0.14, 0.66, 95, 175, 2.2), d.ellipse([0.08 * N, 0.10 * N, 0.36 * N, 0.36 * N], fill=255), d.ellipse([0.64 * N, 0.64 * N, 0.92 * N, 0.90 * N], fill=255)))
    faire('§voix', lambda d, p: (d.rounded_rectangle([0.36 * N, 0.06 * N, 0.64 * N, 0.56 * N], 0.14 * N, fill=255), arc(d, 0.5, 0.42, 0.28, 0, 180), li(d, p(0.5, 0.70, 0.5, 0.92)), li(d, p(0.30, 0.92, 0.70, 0.92))))
    faire('§marche', lambda d, p: (arc(d, 0.5, 0.54, 0.38, -60, 240, 1.3), li(d, p(0.5, 0.06, 0.5, 0.50), 1.3)))
    faire('§maison', lambda d, p: (d.polygon(p(0.5, 0.10, 0.94, 0.50, 0.80, 0.50, 0.80, 0.88, 0.20, 0.88, 0.20, 0.50, 0.06, 0.50), fill=255), d.rectangle([0.42 * N, 0.62 * N, 0.58 * N, 0.88 * N], fill=0)))
    faire('§note', lambda d, p: (d.ellipse([0.12 * N, 0.62 * N, 0.42 * N, 0.88 * N], fill=255), d.ellipse([0.58 * N, 0.54 * N, 0.88 * N, 0.80 * N], fill=255), li(d, p(0.38, 0.74, 0.38, 0.16, 0.84, 0.08, 0.84, 0.66), 1.2)))
    faire('§cligne', lambda d, p: d.polygon(p(0.04, 0.5, 0.44, 0.12, 0.44, 0.34, 0.96, 0.34, 0.96, 0.66, 0.44, 0.66, 0.44, 0.88), fill=255))
    faire('§essence', lambda d, p: (d.rounded_rectangle([0.14 * N, 0.10 * N, 0.60 * N, 0.90 * N], 0.05 * N, fill=255), d.rectangle([0.23 * N, 0.20 * N, 0.51 * N, 0.44 * N], fill=0), li(d, p(0.62, 0.52, 0.76, 0.56, 0.76, 0.78, 0.88, 0.78, 0.88, 0.34, 0.72, 0.18), 0.9)))
    faire('§eau', lambda d, p: (d.ellipse([0.36 * N, 0.50 * N, 0.62 * N, 0.76 * N], fill=255), li(d, p(0.49, 0.10, 0.49, 0.60), 1.5), li(d, p(0.56, 0.20, 0.74, 0.20), 0.9), li(d, p(0.56, 0.34, 0.74, 0.34), 0.9), li(d, p(0.06, 0.86, 0.22, 0.78, 0.36, 0.88, 0.50, 0.80, 0.64, 0.88, 0.78, 0.80, 0.94, 0.86), 0.8)))
    return set(S)


SYMB = _symboles()


def matieres():
    """matières partagées ; chaque voiture ajoute ou remplace les siennes"""
    matieres_communes(); m = matiere
    m('noir', (46, 47, 49), 'Plastic012A', 0.12, 0.30, (0.54, 0.18), 0.00009, usure=((96, 96, 95), 0.35), sale=0.3)
    m('noirmat', (24, 25, 27), 'Rubber004', 0.25, 0.4, (0.86, 0.2), 0.0001)
    m('piano', (15, 16, 18), None, 0.1, 0, (0.14, 0), 0.0, sale=0.12)                                                                       # laque noire
    m('satin', (158, 160, 162), 'Metal009', 0.25, 0.35, (0.36, 0.15), 0.00002, metal=0.9, usure=((190, 191, 193), 0.3))                       # garniture satinée
    m('haut', (62, 63, 66), 'Leather026', 0.16, 0.12, (0.80, 0.08), 0.00012, sale=0.35, alea=0.03)                                              # dessus de planche, souple et mat : pas de reflet dans le pare-brise
    m('bas', (74, 75, 77), 'Plastic012A', 0.15, 0.25, (0.66, 0.15), 0.00014, usure=((112, 112, 111), 0.3), sale=0.4)
    m('cuir', (47, 47, 49), 'Leather026', 0.16, 0.14, (0.56, 0.10), 0.00008, usure=((78, 76, 74), 0.25), alea=0.03, sale=0.35)
    m('cuirperf', (43, 43, 45), 'Leather037', 0.12, 0.20, (0.62, 0.10), 0.00012, usure=((76, 74, 72), 0.25), alea=0.03, sale=0.35)
    m('montant', (152, 150, 144), 'Plastic012A', 0.16, 0.16, (0.80, 0.10), 0.00010, sale=0.35, alea=0.02)
    m('plafond', (176, 173, 165), 'Fabric034', 0.14, 0.26, (0.95, 0.06), 0.00025, sale=0.25, alea=0.02)
    m('moquette', (52, 53, 57), 'Carpet012', 0.20, 1.0, (0.97, 0.08), 0.0018, sale=0.5)
    m('caoutchouc', (38, 38, 40), 'Rubber004', 0.18, 0.4, (0.78, 0.2), 0.00015, usure=((92, 92, 90), 0.5), sale=0.4)
    m('sangle', (44, 46, 50), 'Fabric061', 0.05, 0.9, (0.85, 0.15), 0.0004)
    m('kraft', (188, 156, 112), 'Plastic018B', 0.20, 0.35, (0.82, 0.1), 0.0002, sale=0.5, alea=0.05)
    m('croute', (176, 104, 44), 'Leather037', 0.06, 0.6, (0.6, 0.2), 0.0005, alea=0.12)
    m('cadran', (24, 25, 28), None, 0.1, 0, (0.55, 0), 0.0)
    m('aiguille', (232, 92, 40), None, 0.1, 0, (0.45, 0), 0.0)
    m('voyant', (26, 26, 28), None, 0.1, 0, (0.22, 0), 0.0)
