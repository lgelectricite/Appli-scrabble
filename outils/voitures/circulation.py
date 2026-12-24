"""
Corniche — la circulation et les passants (cahier : docs/JEU-VOITURE.md, § 4.1 et 6.1) : six formes anonymes, un vélo, une personne articulée.

    VOITURES=<dossier de travail> python3 outils/voitures/circulation.py apercu        image de contrôle
    VOITURES=<dossier de travail> python3 outils/voitures/circulation.py ecrire        data/corniche/voitures/circulation.bin et circulation-peau.webp

Paquet GGP1 : meta.formes[i] = { nom, v0, nv, i0, ni, long, large, haut, ceinture, toit, vitre (demi-largeur), conduc (z), rayon, zAv, zAr, voie, phare [x, y, z], feu [x, y, z] } ; origine : milieu de la longueur, au sol, nez vers −z.
Peau 1024² : R ombre propre, V joints de tôle, B peinture posée sur le vitrage (montants) ; plaques et girouette en bas à droite.
"""
import sys
from exterieur import *
from pieces import *
import pieces

W = 1024; CASES = {'petite': (4, 4, 504), 'compacte': (516, 4, 504), 'break': (4, 216, 504), 'vieille': (516, 216, 504), 'camionnette': (4, 412, 504), 'bus': (4, 650, 1016)}; PLAQUE, GIROUETTE = (524, 420, 330, 70), (524, 500, 400, 74)
ORDRE = ('petite', 'compacte', 'break', 'camionnette', 'vieille', 'bus')


class Trafic(Voiture):
    """caisse simple : profil bas S, profil haut H, largeur par hauteur ; vitrages opaques et sombres, traversés par le calcul dans le nuanceur"""
    fond_roue = 0.5; zones_doublure = (); kc = 0.09; kg = 0.07; plat = 1.0; rapport = 0.0; cible = 640; dfeu = 0.16; boite_feu = (0, 0, 1, 1)

    def __init__(s): s.porteAr = s.l - s.emp - s.porteAv; s.yArche = s.rayon + 0.01; s.Rarche = (s.rayon + 0.045, s.rayon + 0.045); super().__init__()

    def dessiner(s):
        s.S = grille_dist(s.silhouette(s.bas, s.z0, s.z1)); s.H = grille_dist(s.silhouette(s.haut, None, None, s.h, s.belt)); L = s.L / 2; b = s.belt; s.Wy = courbe([(0.08, L * 0.90), (0.22, L * 0.960), (0.40, L * 0.99), (b * 0.72, L), (b * 0.90, L * 0.99), (b + 0.02, L * 0.968), (b + 0.12, L * 0.93), (s.h, L * 0.9)]); g0, g1 = s.vit; s.Gy = courbe([(b - 0.15, L - g0 + 0.01), (b, L - g0), ((b + s.h) / 2, L - g0 * 0.45 - g1 * 0.55), (s.h - 0.10, L - g1), (s.h + 0.05, L - g1 - 0.08)])
        for axe, pts in s.lignes: s.joint(axe, pts)

    def F(s, P):
        x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; x2 = x * x * s.plat; av, ar = marche(s.ZA + 0.3, s.z0 + 0.1, z), marche(s.ZR - 0.3, s.z1 - 0.1, z); z1 = z - av * (0.16 * x2 + 0.35 * x2 * x2) + ar * (0.08 * x2 + 0.20 * x2 * x2); y1 = y + 0.05 * x2; w = s.Wy(y) - 0.07 * marche(s.z0 + 0.6, s.z0, z) * s.plat - 0.05 * marche(s.z1 - 0.6, s.z1, z) * s.plat; ep = y - s.belt + 0.10; w = w - 0.10 * (absr(ep, 0.02) + ep) * (1 if s.plat > 0.5 else 0)
        for r, R in zip(s.rayon_arche(y, z), s.Rarche): w = w + 0.012 * marche(R + 0.10, R + 0.03, r)
        f = smax(s.S(z1, y1), x - w, s.kc); z2 = z - 0.36 * x2 * marche(0.3, -0.5, z - s.zc) + 0.10 * x2 * marche(-0.2, 0.5, z - s.zc); f = smin(f, smax(s.H(z2, y + 0.07 * x2), x - s.Gy(y), s.kg), 0.02); return s.creuser_roues(f, x, y, z, 0.006)

    def zones(s):
        roue = lambda P: np.minimum(np.hypot(Z(P) - s.ZA, Y(P) - s.yArche) - s.Rarche[0], np.hypot(Z(P) - s.ZR, Y(P) - s.yArche) - s.Rarche[1]) - 0.004; av, ar = (lambda P: Z(P) - s.ZA + 0.05), (lambda P: s.ZR + 0.05 - Z(P)); flanc = lambda P: s.L * 0.24 - X(P); q = [('bas', s.matbas, lambda P: Y(P) - np.interp(Z(P), [s.z0, s.z0 + 0.35, s.z0 + 0.5, s.z1 - 0.5, s.z1 - 0.35, s.z1], [s.jupe[0], s.jupe[0], s.jupe[1], s.jupe[1], s.jupe[2], s.jupe[2]])), ('liner', 'dessous', roue), ('sous', 'dessous', lambda P: Y(P) - 0.19)]
        q.append(('pare', 'fumee', et(dans(arrondi(s.pare, 0.05), (0, 1)), lambda P: Z(P) - s.zc))); q.append(('lunette', 'fumee', et(dans(arrondi(s.lune, 0.05), (0, 1)), lambda P: s.zc - Z(P))))
        for i, v in enumerate(s.fen): q.append(('vit%d' % i, 'fumee', et(dans(arrondi(v, 0.04), (2, 1)), flanc)))
        q.append(('phare', 'reflecteur', et(s.f_phare, av))); q.append(('feu', 'feu', et(s.f_feu, ar, lambda P: s.z1 - s.dfeu - Z(P))))
        for i, (p, m, c) in enumerate(s.plus): q.append(('plus%d' % i, m, et(dans(arrondi(p, 0.02), (0, 1)), av if c == 'av' else ar)))
        return q

    def poids(s, V):
        w = np.ones(len(V)); a = V[:, 2] < s.ZA; w[a & (np.abs(s.f_phare(V)) < 0.03)] = 6; b = V[:, 2] > s.ZR; w[b & (np.abs(s.f_feu(V)) < 0.03)] = 6; m = (V[:, 0] < 0.03) & (a | b); w[m] = np.maximum(w[m], 4); m = (V[:, 1] < 0.32) & ((V[:, 2] < s.ZA - s.Rarche[0]) | (V[:, 2] > s.ZR + s.Rarche[1])); w[m] = np.maximum(w[m], 3)
        for p, _, c in s.plus: m = (a if c == 'av' else b) & (np.abs(dist_poly(arrondi(p, 0.02), V[:, [0, 1]])) < 0.02); w[m] = np.maximum(w[m], 3)
        return w

    def f_phare(s, P): return galet(P, s.ph, s.nph)

    def f_feu(s, P): return galet(P, s.fe, 5)

    def lots_(s):
        q = s.reduire(s.cible // 2, poids_n=0.10, poids=s.poids, accord=-0.2); lots = list(q.values()); n = 11
        for i, (z, pc) in enumerate(((s.ZA, 1), (s.ZR, 3))):
            r = s.rayon; j = r * 0.64; x = s.voie / 2; e = 0.09 * r / 0.3; w = [tour([(j, e * 0.80), (r * 0.99, e * 0.85), (r, -e)], n, 'pneu', nom='pneu', inverse=True), tour([(0.001, e * 0.70), (j, e * 0.62)], n, 'jante', nom='jante', inverse=True)]
            for k in w: k.bouge(T3(x, s.rayon, z)); k.piece = pc; lots.append(k)
        lots += s.acc(); z = Image.new('L', (4, 4)); pl = lambda r_, m, l, mat, nom: s.pose(r_, m, l, mat, nom); lots.append(pl(PLAQUE, s.repere('avant', 0, s.yp[0], avance=0.012), 0.46, 'plaque', 'plaque')); lots.append(pl(PLAQUE, s.repere('arriere', 0, s.yp[1], avance=0.012), 0.46, 'plaque', 'plaque')); return lots

    def acc(s):
        r = plein(lambda P: pave(P, (0, 0, 0), (0.085, 0.055, 0.035), 0.03), (-0.1, -0.07, -0.05), (0.1, 0.07, 0.05), 0.012, 26, 'laque', 'retro', zones=[('miroir', lambda P: 0.026 - P[:, 2])]); return [r.bouge(T3(s.L / 2 + 0.06, s.belt + 0.06, s.zr))]

    def deplier(s, q):
        n = q.N; u0, v0, l = CASES[s.id]; e = s.ech; m = (np.abs(n[:, 0]) > 0.55); uv = np.full((len(q.V), 2), 0.0); uv[m, 0] = (u0 + np.clip((q.V[m, 2] - s.z0 + 0.01) * e, 0.5, l - 0.5)) / W; uv[m, 1] = (v0 + np.clip((s.h - q.V[m, 1]) * e, 0.5, s.hpx - 0.5)) / W; q.uv = uv; q.cote = m; return q

    def peau(s, im, scene):
        u0, v0, l = CASES[s.id]; s.ech = l / (s.l + 0.02); s.hpx = h = int((s.h - 0.08) * s.ech); e = s.ech; A, B = np.meshgrid(s.z0 - 0.01 + (np.arange(l) + 0.5) / e, s.h - (np.arange(h) + 0.5) / e); P, N = s.sur('cote', np.stack([A.ravel(), B.ravel()], 1)); ok = (np.abs(s.F(P)) < 0.01) & (P[:, 0] > 0.3); ao = np.ones(len(P)); ao[ok] = occulter(scene, P[ok] + N[ok] * 0.002, N[ok], 48, 1.6, 0.0, 0.006); ao = ndimage.gaussian_filter(ao.reshape(h, l), 0.8); jo = np.zeros(len(P))
        if s.joints: t = cKDTree(np.concatenate([s.sur(a, p)[0] for a, p, _, _ in s.joints if a == 'cote'])); d, _ = t.query(P); jo = np.exp(-(d / max(0.75 / e, 0.006)) ** 2)
        z = im[v0:v0 + h, u0:u0 + l]; z[..., 0] = ao * 255; z[..., 1] = jo.reshape(h, l) * 255; mo = np.zeros(len(P))
        for a, b in s.montants: mo = np.maximum(mo, marche(b / 2 + 0.006, b / 2 - 0.004, np.abs(P[:, 2] - a)))
        z[..., 2] = mo.reshape(h, l) * 255


def rect(x0, y0, x1, y1): return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


class Petite(Trafic):
    id, l, L, h, emp, porteAv, rayon, voie = 'petite', 3.60, 1.62, 1.48, 2.35, 0.68, 0.29, 1.42; belt, zc, zr, vit, matbas, jupe, yp = 0.95, 0.15, -0.60, (0.075, 0.235), 'plastique', (0.30, 0.27, 0.34), (0.42, 0.50); voies = (1.42, 1.42)
    bas = [(1.3, .19), (0, .17), (-1.3, .18), (-1.72, .22), (-1.84, .33), (-1.85, .52), (-1.82, .68), (-1.72, .80), (-1.40, .885), (-1.0, .95), (0, .97), (1.3, .97), (1.60, .95), (1.70, .88), (1.72, .66), (1.75, .50), (1.74, .34), (1.60, .22)]; haut = [(1.4, .7), (0, .65), (-.9, .75), (-1.10, .86), (-.86, 1.02), (-.55, 1.24), (-.28, 1.40), (.05, 1.47), (.6, 1.48), (1.15, 1.45), (1.42, 1.38), (1.55, 1.18), (1.66, .95), (1.68, .8)]
    pare = [(-.7, .985), (.60, .985), (.50, 1.36), (-.7, 1.39)]; lune = [(-.7, 1.03), (.55, 1.03), (.47, 1.33), (-.7, 1.35)]; fen = [[(-.72, .99), (.40, .99), (.37, 1.36), (-.18, 1.36)], [(.48, .99), (1.10, 1.02), (1.32, 1.18), (1.20, 1.33), (.45, 1.36)]]; ph, nph, fe = (.58, .70, .150, .075), 3.0, (.66, .80, .060, .125); montants = []
    plus = [([(-.5, .24), (.46, .24), (.50, .36), (-.5, .36)], 'grille', 'av'), ([(-.5, .59), (.36, .59), (.36, .66), (-.5, .66)], 'laque', 'av')]; lignes = [('cote', [(-.62, .29), (-.68, .60), (-.70, .98)]), ('cote', [(.44, .29), (.45, .60), (.44, 1.0)]), ('cote', [(-.62, .29), (.44, .29)])]


class Compacte(Trafic):
    id, l, L, h, emp, porteAv, rayon, voie = 'compacte', 4.10, 1.76, 1.46, 2.60, 0.82, 0.315, 1.54; belt, zc, zr, vit, matbas, jupe, yp = 0.97, 0.20, -0.62, (0.085, 0.265), 'peinture', (0.05, 0.05, 0.05), (0.40, 0.66); voies = (1.54, 1.54)
    bas = [(1.5, .18), (0, .16), (-1.5, .17), (-1.98, .21), (-2.10, .32), (-2.12, .50), (-2.09, .66), (-1.98, .775), (-1.62, .865), (-1.15, .94), (0, .985), (1.5, 1.0), (1.86, .99), (1.93, .92), (1.92, .74), (1.98, .56), (1.98, .36), (1.82, .22)]; haut = [(1.6, .7), (0, .65), (-1.0, .75), (-1.22, .87), (-.92, 1.04), (-.55, 1.26), (-.22, 1.40), (.15, 1.455), (.7, 1.46), (1.3, 1.41), (1.62, 1.33), (1.78, 1.12), (1.88, .95), (1.9, .8)]
    pare = [(-.7, .99), (.64, .99), (.53, 1.34), (-.7, 1.375)]; lune = [(-.7, 1.05), (.58, 1.05), (.49, 1.31), (-.7, 1.33)]; fen = [[(-.80, 1.0), (.28, 1.01), (.25, 1.35), (-.20, 1.34)], [(.36, 1.01), (1.25, 1.04), (1.50, 1.16), (1.25, 1.29), (.33, 1.35)]]; ph, nph, fe = (.62, .68, .175, .055), 4.0, (.70, .87, .110, .062); montants = []
    plus = [([(-.5, .23), (.56, .23), (.60, .38), (-.5, .40)], 'grille', 'av'), ([(-.5, .62), (.42, .62), (.42, .70), (-.5, .70)], 'laque', 'av'), ([(-.7, .24), (.62, .24), (.62, .37), (-.7, .37)], 'plastique', 'ar')]; lignes = [('cote', [(-.70, .27), (-.77, .60), (-.79, .99)]), ('cote', [(.30, .27), (.31, .60), (.30, 1.0)]), ('cote', [(-.70, .27), (.72, .27)]), ('cote', [(.72, .27), (.92, .52), (1.12, .74), (1.22, 1.0)])]


class Break(Trafic):
    id, l, L, h, emp, porteAv, rayon, voie = 'break', 4.50, 1.80, 1.48, 2.75, 0.85, 0.325, 1.56; belt, zc, zr, vit, matbas, jupe, yp = 0.98, 0.40, -0.66, (0.085, 0.255), 'plastique', (0.28, 0.29, 0.34), (0.42, 0.60); voies = (1.56, 1.56)
    bas = [(1.7, .20), (0, .18), (-1.6, .19), (-2.08, .23), (-2.20, .34), (-2.22, .54), (-2.18, .70), (-2.05, .80), (-1.70, .88), (-1.25, .95), (0, .99), (1.8, 1.0), (2.16, .99), (2.23, .92), (2.23, .70), (2.27, .52), (2.26, .36), (2.10, .24)]; haut = [(1.9, .7), (0, .65), (-1.1, .75), (-1.32, .88), (-1.0, 1.05), (-.62, 1.27), (-.28, 1.41), (.10, 1.47), (.9, 1.48), (1.75, 1.46), (2.0, 1.41), (2.10, 1.18), (2.20, .95), (2.21, .8)]
    pare = [(-.7, 1.0), (.65, 1.0), (.54, 1.36), (-.7, 1.39)]; lune = [(-.7, 1.05), (.62, 1.05), (.54, 1.35), (-.7, 1.37)]; fen = [[(-.88, 1.01), (.22, 1.02), (.19, 1.37), (-.28, 1.36)], [(.30, 1.02), (1.18, 1.03), (1.15, 1.37), (.27, 1.37)], [(1.26, 1.03), (1.98, 1.05), (1.86, 1.34), (1.23, 1.36)]]; ph, nph, fe = (.62, .71, .170, .062), 3.4, (.745, .95, .055, .200); montants = []
    plus = [([(-.5, .25), (.56, .25), (.60, .38), (-.5, .40)], 'grille', 'av'), ([(-.5, .60), (.40, .60), (.43, .74), (-.5, .74)], 'grille', 'av')]; lignes = [('cote', [(-.76, .30), (-.84, .60), (-.86, 1.0)]), ('cote', [(.25, .30), (.26, .60), (.25, 1.0)]), ('cote', [(-.76, .30), (.82, .30)]), ('cote', [(.82, .30), (.98, .52), (1.12, .74), (1.20, 1.0)])]


class Camionnette(Trafic):
    id, l, L, h, emp, porteAv, rayon, voie = 'camionnette', 4.90, 1.95, 2.20, 3.10, 0.90, 0.345, 1.66; belt, zc, zr, vit, matbas, jupe, yp = 1.20, 0.0, -1.38, (0.045, 0.175), 'plastique', (0.58, 0.36, 0.50), (0.50, 0.92); kg = 0.08; voies = (1.66, 1.66)
    bas = [(1.9, .24), (0, .22), (-1.8, .23), (-2.25, .27), (-2.40, .40), (-2.42, .62), (-2.38, .82), (-2.26, .96), (-1.95, 1.08), (-1.60, 1.16), (0, 1.20), (2.2, 1.20), (2.42, 1.15), (2.44, .7), (2.45, .5), (2.38, .30)]; haut = [(2.2, .5), (0, .5), (-1.2, .7), (-1.75, 1.05), (-1.50, 1.32), (-1.20, 1.66), (-.94, 1.95), (-.66, 2.12), (-.2, 2.19), (1.2, 2.20), (2.1, 2.18), (2.36, 2.12), (2.42, 1.9), (2.44, 1.3), (2.44, .7)]
    pare = [(-.8, 1.25), (.76, 1.25), (.68, 1.88), (-.8, 1.94)]; lune = [(.06, 1.30), (.70, 1.30), (.68, 1.85), (.06, 1.87)]; fen = [[(-1.32, 1.27), (-.20, 1.27), (-.20, 1.86), (-.72, 1.86)]]; ph, nph, fe = (.72, .84, .135, .100), 3.4, (.90, 1.12, .045, .200); montants = []; cible = 660
    plus = [([(-.7, .70), (.52, .70), (.55, .88), (-.7, .88)], 'grille', 'av'), ([(-.6, .30), (.60, .30), (.64, .42), (-.6, .42)], 'grille', 'av')]; lignes = [('cote', [(-1.18, .38), (-1.28, .90), (-1.34, 1.24)]), ('cote', [(-.14, .38), (-.13, 1.2), (-.14, 1.98)]), ('cote', [(-1.18, .38), (1.05, .38), (1.06, 1.2), (1.05, 1.98), (-.14, 1.98)]), ('arriere', [(0, .6), (0, 2.0)])]


class Vieille(Trafic):
    cible = 430
    id, l, L, h, emp, porteAv, rayon, voie = 'vieille', 3.90, 1.55, 1.38, 2.35, 0.70, 0.290, 1.30; belt, zc, zr, vit, matbas, jupe, yp = 0.86, 0.05, -0.62, (0.050, 0.150), 'peinture', (0.05, 0.05, 0.05), (0.36, 0.58); kc = 0.055; kg = 0.055; voies = (1.30, 1.30); plat = 0.6
    bas = [(1.5, .22), (0, .20), (-1.4, .21), (-1.78, .26), (-1.87, .40), (-1.90, .62), (-1.885, .76), (-1.80, .82), (-1.2, .855), (0, .87), (1.0, .87), (1.7, .84), (1.98, .80), (2.03, .72), (2.01, .50), (1.97, .36), (1.80, .24)]; haut = [(1.0, .6), (0, .6), (-.7, .7), (-.86, .84), (-.66, 1.05), (-.46, 1.24), (-.26, 1.34), (.1, 1.38), (.6, 1.375), (.86, 1.32), (1.02, 1.12), (1.22, .86), (1.24, .7)]
    pare = [(-.7, .90), (.58, .90), (.53, 1.24), (-.7, 1.27)]; lune = [(-.7, .92), (.54, .92), (.48, 1.23), (-.7, 1.25)]; fen = [[(-.64, .90), (.18, .90), (.16, 1.27), (-.34, 1.26)], [(.26, .90), (.98, .90), (.80, 1.23), (.24, 1.27)]]; ph, nph, fe = (.55, .635, .092, .092), 2.0, (.60, .645, .10, .062); montants = []
    plus = [([(-.5, .56), (.40, .56), (.40, .72), (-.5, .72)], 'grille', 'av')]; lignes = [('cote', [(-.62, .28), (-.66, .60), (-.66, .88)]), ('cote', [(.22, .28), (.22, .60), (.21, .9)]), ('cote', [(-.62, .28), (.80, .28)]), ('cote', [(.80, .28), (.86, .56), (1.0, .88)])]

    def f_phare(s, P): return np.full(len(P), 1.0)

    def acc(s):
        q = super().acc(); a = np.linspace(0, 1, 5); p = s.sur('avant', [s.ph[:2]])[0][0]; m = T3(*(p + (0, 0, -.004))) @ R3((0, 1, 0), 90); q += [tour([(.0008, .020), (.055, .014), (.082, .002)], 10, 'reflecteur', nom='phare', inverse=True).bouge(m), tour([(.082, .002), (.092, .012), (.102, -.02)], 10, 'chrome', nom='cercle', inverse=True).bouge(m)]
        for sg, z, y in ((-1, s.z0, .43), (1, s.z1, .43)): q.append(tube(np.stack([.70 * a, np.full(5, y), z + sg * .015 - sg * (.06 * a ** 2 + .22 * a ** 6)], 1), .035, 5, 'chrome', 'pare-chocs', plat=.7, bouts=False))
        return q


class Bus(Trafic):
    id, l, L, h, emp, porteAv, rayon, voie = 'bus', 10.5, 2.50, 3.05, 5.80, 2.60, 0.48, 2.10; belt, zc, zr, vit, matbas, jupe, yp = 1.30, 0.0, -5.15, (0.03, 0.12), 'plastique', (0.42, 0.34, 0.42), (0.62, 0.95); kc = 0.12; kg = 0.14; plat = 0.18; voies = (2.10, 2.10); cible = 620
    bas = [(4.6, .28), (0, .26), (-4.6, .27), (-5.2, .34), (-5.33, .55), (-5.35, .9), (-5.33, 1.25), (-5.0, 1.32), (0, 1.32), (5.0, 1.32), (5.14, 1.2), (5.15, .6), (5.05, .36)]; haut = [(4.7, .5), (0, .5), (-4.8, .5), (-5.33, .85), (-5.34, 1.3), (-5.28, 2.2), (-5.14, 2.80), (-4.9, 2.98), (-4.4, 3.04), (0, 3.05), (4.6, 3.03), (4.98, 2.95), (5.12, 2.7), (5.15, 1.3), (5.15, .7)]
    pare = [(-1.4, 1.12), (1.10, 1.12), (1.06, 2.52), (-1.4, 2.56)]; lune = [(-1, 1.7), (.98, 1.7), (.94, 2.55), (-1, 2.55)]; fen = [[(-5.02, 1.22), (4.95, 1.22), (4.95, 2.48), (-4.95, 2.48)]]; ph, nph, fe = (.93, .74, .15, .10), 3.0, (1.00, 1.05, .09, .22); dfeu = .30; montants = [(-4.10, .09), (-2.75, .10), (-1.40, .10), (-.05, .10), (1.30, .10), (2.65, .10), (3.95, .10)]
    plus = [([(-1.2, 2.60), (.95, 2.60), (.92, 2.90), (-1.2, 2.90)], 'laque', 'av'), ([(-1, .42), (.70, .42), (.72, .56), (-1, .56)], 'grille', 'av')]; lignes = [('cote', [(-4.95, .36), (-4.96, 2.56), (-4.14, 2.56), (-4.12, .36)]), ('cote', [(.05, .36), (.05, 2.56), (1.26, 2.56), (1.26, .36)]), ('cote', [(.655, .36), (.655, 2.56)]), ('cote', [(-4.1, .92), (.05, .92)]), ('cote', [(1.26, .92), (5.1, .92)])]

    def acc(s): q = super().acc(); [k.bouge(T3(.06, 1.02, 0)) for k in q]; m = s.repere('avant', 0, 2.75, avance=0.02); q.append(s.pose(GIROUETTE, m, 1.75, 'veilleuse', 'girouette')); return q


# ===================================================================== une personne, un vélo
def tete_(P):
    """crâne, mâchoire, nez, oreilles"""
    S = np.stack([np.abs(P[:, 0]), P[:, 1], P[:, 2]], 1); t = smin(boule(S, (0, 1.640, .012), (.076, .088, .098)), boule(S, (0, 1.572, -.036), (.052, .050, .056)), .035); t = smin(t, boule(S, (0, 1.545, -.066), (.024, .022, .020)), .02); t = smin(t, capsule(S, (0, 1.632, -.082), (0, 1.602, -.108), .0085, .0125), .014); return smin(t, boule(S, (.078, 1.622, .016), (.010, .030, .018)), .010)


def tete(nl=14, nr=8):
    """tête régulière : un sommet sur l’arête du nez, des rangs serrés au visage ; la chevelure est peinte et gonflée au jeu"""
    c = np.array([0, 1.612, -.004]); lat = np.radians([-62, -38, -20, -5, 9, 26, 46, 68]); a = np.arange(nl) / nl * 2 * np.pi; D = np.concatenate([[[0, -1, 0.]], np.concatenate([np.stack([np.cos(l) * np.sin(a), np.full(nl, np.sin(l)), -np.cos(l) * np.cos(a)], 1) for l in lat]), [[0, 1, 0.]]]); lo, hi = np.zeros(len(D)), np.full(len(D), .20)
    for _ in range(24): m = (lo + hi) / 2; d = tete_(c + D * m[:, None]) < 0; lo, hi = np.where(d, m, lo), np.where(d, hi, m)
    V = c + D * lo[:, None]; T = []; b = lambda r, k: 1 + r * nl + k % nl
    for k in range(nl):
        T.append((0, b(0, k + 1), b(0, k))); T.append((len(V) - 1, b(len(lat) - 1, k), b(len(lat) - 1, k + 1)))
        for r in range(len(lat) - 1): T += [(b(r, k), b(r, k + 1), b(r + 1, k + 1)), (b(r, k), b(r + 1, k + 1), b(r + 1, k))]
    T = np.array(T); g = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); T[(g * (V[T].mean(1) - c)).sum(1) < 0] = T[(g * (V[T].mean(1) - c)).sum(1) < 0][:, ::-1]; q = Lot('tete', V, unitaire(gradient(tete_, V, .006)), T, 'peau', 'personne', False); q.os = np.zeros(len(q.V), int); return q


def personne(cible=390):
    """debout, bras le long du corps, nez vers −z, 1,72 m ; le nuanceur plie hanches, genoux, épaules et coudes. Pièces : 0 tronc et tête, 1 jambes, 2 bras, 3 cheveux longs, 4 jupe (ces deux-là repliées quand on ne les porte pas)"""
    def F(P):
        x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; S = np.stack([x, y, z], 1); tr = smin(boule(S, (0, 1.27, .005), (.158, .20, .100)), boule(S, (0, .98, .012), (.150, .14, .108)), .10); tr = smin(tr, capsule(S, (.04, 1.425, .01), (.152, 1.388, .012), .050, .050), .07); tr = smin(tr, capsule(S, (.0, 1.492, .022), (.125, 1.415, .016), .036, .030), .04); cou = capsule(S, (0, 1.42, .014), (0, 1.555, .002), .052, .047)
        ja = smin(capsule(S, (.085, .90, .0), (.092, .50, -.004), .082, .056), capsule(S, (.092, .50, -.004), (.096, .09, .012), .054, .037), .02); mo = smin(ja, boule(S, (.093, .36, .022), (.046, .11, .048)), .02); pi = smax(boule(S, (.100, .045, -.045), (.045, .052, .130)), -(y - .002), .01); br = smin(capsule(S, (.186, 1.366, .012), (.226, 1.12, .022), .053, .038), capsule(S, (.226, 1.12, .022), (.236, .885, -.012), .037, .026), .015); mn = boule(S, (.238, .825, -.022), (.022, .054, .036)); f = smin(tr, cou, .045); f = smin(f, mo, .035); f = smin(f, pi, .02); return smin(f, smin(br, mn, .012), .030)
    cuir = lambda P: P[:, 1] - .085; main = lambda P: np.maximum(P[:, 1] - .882, .180 - np.abs(P[:, 0])); peau = lambda P: 1.470 - P[:, 1] - .25 * P[:, 2]
    q = plein(F, (-.34, -.02, -.22), (.34, 1.66, .18), .0125, cible, 'tissu', 'personne', zones=[('toile', lambda P: P[:, 1] - .965), ('tissu', lambda P: np.maximum(.865 - P[:, 1], .17 - np.abs(P[:, 0]))), ('sellerie', cuir), ('peau', peau), ('peau', main)], poids_n=.07, miroir=False)
    b = np.abs(q.V[:, 0]); y = q.V[:, 1]; q.os = np.where((b > .168) & (y < 1.44) & (y > .74), 2, np.where(y < .97, 1, 0))
    a = np.radians(np.linspace(-78, 78, 5)); rg = [(1.690, .070, .095, .012), (1.60, .092, .104, .014), (1.50, .100, .092, .018), (1.385, .088, .098, .020)]; G = np.array([[(rx * np.sin(t), yy, zc + rz * np.cos(t)) for t in a] for yy, rx, rz, zc in rg]); ch = nappe(G, 'cheveux', 'cheveux', miroir=False); ch.piece = 'personne'; m = ch.V[ch.T].mean(1) - (0, 1.55, 0); g = np.cross(ch.V[ch.T[:, 1]] - ch.V[ch.T[:, 0]], ch.V[ch.T[:, 2]] - ch.V[ch.T[:, 0]]); k = (g * m * (1, 0, 1)).sum(1) < 0; ch.T[k] = ch.T[k][:, ::-1]; ch.N = unitaire((ch.V - (0, 1.55, 0)) * (1, .15, 1)); ch.os = np.full(len(ch.V), 3)
    n = 10; a = np.arange(n) / n * 2 * np.pi; G = np.array([[(rx * np.sin(t), yy, .010 + rz * np.cos(t)) for t in a] for yy, rx, rz in ((1.02, .150, .110), (.86, .186, .148), (.57, .232, .205))]); ju = nappe(G, 'toile', 'jupe', boucle=True, miroir=False); ju.piece = 'personne'; g = np.cross(ju.V[ju.T[:, 1]] - ju.V[ju.T[:, 0]], ju.V[ju.T[:, 2]] - ju.V[ju.T[:, 0]]); k = (g * (ju.V[ju.T].mean(1) * (1, 0, 1))).sum(1) < 0; ju.T[k] = ju.T[k][:, ::-1]; ju.N = unitaire(ju.V * (1, 0, 1) + (0, .05, 0)); ju.os = np.full(len(ju.V), 4)
    return [q, tete(), ch, ju]


def velo():
    """vélo de route : cadre en losange, roues, guidon, selle, pédalier ; pièce 1 roue avant, 3 roue arrière, 5 pédalier"""
    r = .335; q = []; za, zr = -.50, .50; S = lambda a, b, d, mat='peinture', n=5, nom='cadre': tube([a, b], d, n, mat, nom, miroir=False, bouts=False); pb = (0, .27, .08); tete = (0, .86, -.34); selle = (0, .92, .24); fo = (0, .62, -.385)
    q += [S(pb, (0, .80, .20), .016), S(tete, (0, .78, .19), .015), S(fo, pb, .019), S(tete, fo, .018), S((0, .80, .20), selle, .012, 'chrome')]
    for x in (.035,): q += [tube([(0.012, .62, -.385), (x, .50, -.42), (.045, r, za)], .010, 4, 'peinture', 'fourche', bouts=False), tube([(.012, .275, .10), (.055, r, zr)], .008, 4, 'peinture', 'base', bouts=False), tube([(.010, .76, .19), (.055, r, zr)], .007, 4, 'peinture', 'hauban', bouts=False), tube([(.0, .92, -.41), (.19, .93, -.42), (.21, .92, -.50), (.21, .82, -.52)], .012, 5, 'laque', 'guidon')]
    q.append(S(tete, (0, .92, -.41), .013, 'laque')); q.append(plein(lambda P: smax(boule(P, (0, .945, .27), (.075 - .0, .030, .14)), P[:, 2] * 0 + np.abs(P[:, 0]) - (.030 + .14 * np.maximum(P[:, 2] - .16, 0) * 1.6), .01), (-.1, .9, .1), (.1, .99, .43), .010, 40, 'laque', 'selle', miroir=False))
    for z, pc in ((za, 1), (zr, 3)):
        a = np.arange(20) / 20 * 2 * np.pi; c = np.stack([np.zeros(20), r + (r - .012) * np.cos(a), z + (r - .012) * np.sin(a)], 1); w = [tube(c, .013, 4, 'pneu', 'pneu', ferme=True, miroir=False, haut=(1, 0, 0)), tube(c * 1.0 - (c - np.array([0, r, z])) * .045, .008, 3, 'jante', 'jante', ferme=True, miroir=False, haut=(1, 0, 0))]
        for k in range(5): t = k / 5 * np.pi; d = np.array([0, np.cos(t), np.sin(t)]) * (r - .02); o = np.array([0, r, z]); w.append(tube([o - d + (.004, 0, 0), o + d + (.004, 0, 0)], .0022, 3, 'chrome', 'rayon', miroir=False, bouts=False))
        for k in w: k.piece = pc; q.append(k)
    p = [tour([(.095, .0), (.095, .004), (.05, .004)], 14, 'chrome', nom='plateau', miroir=False, inverse=True).bouge(T3(.045, *pb[1:])), tube([(.055, pb[1], pb[2]), (.062, pb[1] - .17, pb[2])], .010, 4, 'chrome', 'manivelle', miroir=False), tube([(-.055, pb[1], pb[2]), (-.062, pb[1] + .17, pb[2])], .010, 4, 'chrome', 'manivelle', miroir=False)]
    for k in p: k.piece = 5; q.append(k)
    return q


def tout():
    formes = [c() for c in (Petite, Compacte, Break, Camionnette, Vieille, Bus)]; im = np.zeros((W, W, 3), np.uint8); im[..., 0] = 255; sortie = []
    for s in formes:
        s.r_plaque = PLAQUE; s.coque(0.012 if s.id != 'bus' else 0.022); lots = s.lots_(); s.peint = True; sc, lab = s.tous(lots); sol = np.array([[[-9., 0, -9], [9, 0, 9], [9, 0, -9]], [[-9., 0, -9], [-9, 0, 9], [9, 0, 9]]]); s.peau(im, np.concatenate([sc, sol]))
        for q in lots:
            if q.uv is None: s.deplier(q)
            g = q.copie(); q.ao = np.ones(len(q.V)) if q.nom in ('plaque', 'girouette') else occulter(np.concatenate([sc, sol]), q.V + q.N * .004, q.N, 96, 1.6, 0.0, 0.01); q.V[:, 2] -= (s.z0 + s.z1) / 2
        sortie.append((s, lots)); dit(s.id, sum(len(q.T) * (2 if q.miroir else 1) for q in lots), 'triangles')
    im = im.copy(); s = formes[0]; x, y, w, h = PLAQUE; k = 4; p = Image.new('RGB', (w * k, h * k), (236, 236, 232)); d = ImageDraw.Draw(p); b = int(w * k * .075); d.rectangle((0, 0, b, h * k), fill=(28, 62, 128)); d.rectangle((w * k - b, 0, w * k, h * k), fill=(28, 62, 128)); d.text((w * k / 2, h * k * .5), 'GG-204-GG', font=police(int(h * k * .70), 'Bold'), fill=(16, 16, 18), anchor='mm'); im[y:y + h, x:x + w] = np.asarray(p.resize((w, h), Image.LANCZOS)); x, y, w, h = GIROUETTE; p = Image.new('RGB', (w * k, h * k), (8, 7, 6)); d = ImageDraw.Draw(p); d.text((w * k / 2, h * k * .5), '7  LA CORNICHE', font=police(int(h * k * .62), 'Bold'), fill=(255, 150, 30), anchor='mm'); im[y:y + h, x:x + w] = np.asarray(p.resize((w, h), Image.LANCZOS)); return sortie, im


def ranger(q):
    """lot → (V, N, T, matière, ao, pièce, uv), avec sa moitié gauche"""
    V, N, T, L = q.V, q.N, q.T, q.L; cle = T.ravel() * 64 + np.repeat(L, 3); u, i = np.unique(cle, return_inverse=True); V, N, mat = V[u // 64], N[u // 64], u % 64; ao = getattr(q, 'ao', np.ones(len(q.V)))[u // 64]; uv = (q.uv if q.uv is not None else np.zeros((len(q.V), 2)))[u // 64]; T = i.reshape(-1, 3); pc = np.full(len(u), q.piece if isinstance(q.piece, int) else 0); os_ = getattr(q, 'os', None)
    if os_ is not None: pc = os_[u // 64]
    r = [(V, N, T, mat, ao, pc, uv)]
    if q.miroir: r.append((V * (-1, 1, 1), N * (-1, 1, 1), T[:, ::-1], mat, ao, np.where(pc > 0, pc + 1, 0), uv))
    return r


def ecrire(sortie, im):
    gens, bi = personne(), velo(); sol = np.array([[[-9., 0, -9], [9, 0, 9], [9, 0, -9]], [[-9., 0, -9], [-9, 0, 9], [9, 0, 9]]]); a = np.concatenate([k.coins()[0] for k in gens[:2]] + [sol])
    for k in gens: k.ao = occulter(a, k.V + k.N * .004, k.N, 96, .8, 0.0, .01) if k.nom not in ('cheveux', 'jupe') else np.full(len(k.V), .92)
    blocs = [(s.id, l, s) for s, l in sortie] + [('velo', bi, None), ('personne', gens, None)]; C = [[] for _ in range(6)]; I = []; formes = []; nv = ni = 0
    for nom, lots, s in blocs:
        v0, i0 = nv, ni; bV, bN, bT, bM, bA, bP, bU, b = [], [], [], [], [], [], [], 0
        for q in lots:
            for V, N, T, mat, ao, pc, uv in ranger(q): bV.append(V); bN.append(N); bT.append(T + b); bM.append(mat); bA.append(ao); bP.append(pc); bU.append(uv); b += len(V)
        V, N, T, m, ao, pc, uv = [np.concatenate(k) for k in (bV, bN, bT, bM, bA, bP, bU)]; T, ordre = ordre_cache(T, len(V)); V, N, m, ao, pc, uv = V[ordre], N[ordre], m[ordre], ao[ordre], pc[ordre], uv[ordre]
        n = N / np.abs(N).sum(1, keepdims=True); e = n[:, :2].copy(); k = n[:, 2] < 0; e[k] = (1 - np.abs(n[k][:, [1, 0]])) * np.where(n[k][:, :2] >= 0, 1, -1); C[0].append(np.round(V * 4096).astype('<i2')); C[1].append(np.round(e * 4095).astype('<i2')); C[2].append(np.round(np.clip(uv, 0, 1) * 8191).astype('<u2')); C[3].append(m.astype('u1')); C[4].append(np.round(np.clip(ao, 0, 1) * 255).astype('u1')); C[5].append(pc.astype('u1')); I.append(T.ravel().astype('<u2')); f = dict(nom=nom, v0=nv, nv=len(V), i0=ni, ni=T.size); nv += len(V); ni += T.size
        if s:
            c = (s.z0 + s.z1) / 2; A = s.sur('avant', [s.ph[:2]])[0][0]; R = s.sur('arriere', [s.fe[:2]])[0][0]; f.update(long=s.l, large=s.L, haut=s.h, ceinture=s.belt, toit=s.h - .10, vitre=round(s.L / 2 - s.vit[0], 3), conduc=round(s.zr + (.62 if s.id != 'bus' else .55) - c, 3), rayon=s.rayon, zAv=round(s.ZA - c, 4), zAr=round(s.ZR - c, 4), voie=s.voie, phare=[round(float(A[0]), 3), round(float(A[1]), 3), round(float(A[2] - c), 3)], feu=[round(float(R[0]), 3), round(float(R[1]), 3), round(float(R[2] - c), 3)])
        formes.append(f); dit(nom, f['ni'] // 3, 'triangles', f['nv'], 'sommets')
    P = [np.concatenate(c) for c in C]; sec = [('pos', 'i16', P[0].T.ravel(), nv), ('nor', 'i16', P[1].T.ravel(), nv), ('uv', 'u16', P[2].T.ravel(), nv), ('mat', 'u8', P[3], nv), ('ao', 'u8', P[4], nv), ('pie', 'u8', P[5], nv), ('idx', 'u16', np.concatenate(I), ni)]; f = os.path.join(DST, 'circulation.bin'); ecrire_ggp1(f, dict(id='circulation', echelle=1 / 4096, sommets=nv, formes=formes), sec); g = os.path.join(DST, 'circulation-peau.webp'); Image.fromarray(im).save(g, 'WEBP', quality=84, method=6); dit('circulation.bin', os.path.getsize(f) // 1024, 'Ko, peau', os.path.getsize(g) // 1024, 'Ko')


if __name__ == '__main__':
    import pickle; reserve = os.path.join(TRAVAIL, 'circulation-sortie.pkl')
    if 'gens' in sys.argv and os.path.exists(reserve): sortie, im = pickle.load(open(reserve, 'rb'))          # voitures déjà calculées : seuls les gens et le vélo changent
    else:
        sortie, im = tout()
        try: pickle.dump((sortie, im), open(reserve, 'wb'))
        except Exception as e: dit('réserve impossible', e)
    if 'apercu' in sys.argv:
        ims = [];
        for s, lots in sortie:
            f = os.path.join(TRAVAIL, 'c-%s.png' % s.id); s.apercu(f, ['34av', '34ar'], 640, 360, 2, lots=lots); ims.append(Image.open(f))
        o = Image.new('RGB', (ims[0].width, sum(i.height for i in ims))); y = 0
        for i in ims: o.paste(i, (0, y)); y += i.height
        o.save(os.path.join(TRAVAIL, 'circulation.png')); Image.fromarray(im).save(os.path.join(TRAVAIL, 'circulation-peau.png'))
    if 'ecrire' in sys.argv: ecrire(sortie, im)
