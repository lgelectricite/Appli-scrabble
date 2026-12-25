"""
Crampons — la « Sauterelle 450 », quad sport à deux roues motrices : dessin original, cotes du § 5.2 de docs/JEU-QUAD.md.

    python sauterelle.py geo | esq … | tout | moteur … | photo … | planche        (voir l’en-tête d’atelier.py)

Tout l’inverse du Sanglier : un cadre de tubes qui se voit, un gros monocylindre au milieu, quatre lames de plastique tendues au-dessus des roues, une tête
d’insecte à deux yeux étroits. Derrière, un pont rigide : bras oscillant coulé (brasAr), axe, couronne et disque ; la chaîne est une pièce à elle, tendue du
pignon à la couronne. Le côté droit est modelé, le gauche est son reflet, sauf le moteur, la transmission (à gauche), le frein arrière et l’échappement (à droite).
"""
import math, os, sys, time, zlib
import numpy as np
from shapely.geometry import Polygon
import atelier as A
A.SORTIE = os.environ.get('LIVRAISON') or A.SORTIE
from atelier import Maille, Nappe, Galbe, T, R, Ech, MIROIR, app, viser, repere, lisse, coude, trace, rectangle, cercle, VERS_X, rad

F = A.FICHES['sauterelle']                                                                       # 25 000 triangles, plus que les 22 000 d’un petit quad à coques : ici toute la mécanique se voit ; avec le pilote, 34 000 sur les 42 000 du § 6.1
E = A.Engin('sauterelle', F); E.teinte = tuple(A.lin(np.array((169, 58, 42)) / 255.0))          # la couleur d’office du menu
ZAV, ZAR = F['ess']; YAV, YAR = F['axe']; XAV, XAR = F['vx']
V = lambda *a: np.array(a, float)
HAUT = V(0, 1, 0)

A.matiere('livree', (157, 157, 157), 0.30, livree=1.0, alea=0.018, var=0.05, sale=0.08, usure=((206, 206, 206), 0.34))              # plastique teinté dans la masse : un gris neutre, la teinte du menu en fait tout (quatre pour cent de blanc laissés par une teinte partielle doublaient le bleu du rouge d’office : il tournait au corail), plus sombre que la base commune, brillant ; l’usage s’y peint en clair, en sombre et en mat (vecu) ; sous 0,25 de terre, l’atelier n’y sème plus d’éclaboussures
A.POUSSIERE = A.lin(np.array((118, 110, 98)) / 255.0)                                           # terre plus grise que celle de l’atelier : dans les creux noirs, l’autre tournait à l’orangé
A.matiere('feu_cata', (84, 10, 9), 0.20, alea=0.0, var=0.0, sale=0.1)
A.matiere('reflecteur', (212, 214, 217), 0.15, 0.9, alea=0.0, var=0.0, sale=0.02); A.matiere('lentille', (34, 39, 45), 0.05, lueur=1, alea=0.0, var=0.0, sale=0.0)          # paraboles aluminées, dont les facettes sont peintes ; verre de projecteur éteint : sombre, un seul reflet
A.matiere('cadre', (42, 43, 46), 0.34, alea=0.05, var=0.08, sale=0.34, usure=((122, 120, 115), 0.42))                 # tubes d’acier, poudre noire satinée : le cadre, l’aluminium clair des protections et la fonte du moteur se séparent même à l’ombre
A.matiere('alu_tube', (187, 186, 182), 0.36, 0.85, alea=0.030, var=0.09, sale=0.26, usure=((208, 207, 203), 0.30))             # tube d’aluminium brossé, nu : pare-chocs, marchepieds, poignée
A.matiere('alu_bras', (177, 176, 172), 0.42, 0.80, alea=0.030, var=0.09, sale=0.34, usure=((198, 197, 193), 0.30))            # bras arrière, corroyé et poli à la bande : lisse
A.matiere('corps_amorto', (92, 93, 97), 0.31, 0.80, alea=0.03, var=0.07, sale=0.20, usure=((170, 169, 166), 0.30))          # corps d’amortisseur, anodisation dure gris sombre : le ressort clair s’y détache
A.matiere('bonbonne', (150, 110, 62), 0.29, 0.85, alea=0.03, var=0.07, sale=0.18, usure=((186, 176, 158), 0.30))            # bonbonne de gaz, anodisée bronze
A.matiere('ressort_clair', (188, 187, 181), 0.40, alea=0.04, var=0.06, sale=0.34, usure=((120, 116, 110), 0.35))               # ressorts laqués blanc cassé
A.matiere('carter_brut', (130, 129, 125), 0.42, 0.55, alea=0.07, var=0.12, sale=0.46, usure=((178, 177, 172), 0.42))          # demi-carters et culasse, aluminium coulé nu ; son grain, plus fin que la carte commune, est peint
A.matiere('magnesium', (88, 89, 92), 0.46, 0.45, alea=0.05, var=0.08, sale=0.36, usure=((158, 157, 154), 0.45), grain='fonte')      # couvercles, graphite satiné
A.matiere('noir_moteur', (36, 37, 39), 0.48, 0.20, alea=0.06, var=0.08, sale=0.42, usure=((128, 126, 122), 0.45), grain='fonte')       # fût peint
A.matiere('noir_satin', (36, 37, 39), 0.45, alea=0.05, var=0.09, sale=0.40, usure=((74, 74, 76), 0.40))                        # plastique lisse, satiné : sans grain
A.matiere('alu_brosse', (176, 177, 178), 0.40, 0.80, alea=0.03, var=0.07, sale=0.18, usure=((190, 190, 190), 0.3))              # enveloppe du silencieux
A.matiere('zingue', (146, 144, 138), 0.42, 0.95, alea=0.07, var=0.12, sale=0.32)                                                 # visserie : moins claire que dans l’atelier, elle faisait des points blancs
A.matiere('envers', (104, 104, 104), 0.62, livree=0.72, alea=0.05, var=0.08, sale=0.20)                                          # dessous des ailes : la teinte n’en fait que 72 %, le reste laisse à la boue séchée (crotte) sa couleur de terre
A.matiere('led_bord', (128, 136, 144), 0.16, alea=0.0, var=0.0, sale=0.02); A.matiere('feu_bord', (66, 7, 7), 0.18, alea=0.0, var=0.0, sale=0.02)          # les flancs des guides de lumière, qui n’éclairent pas : le trait a un cœur et deux bords
A.matiere('fil_rouge', (104, 27, 23), 0.58, alea=0.06, var=0.06, sale=0.50)                                                       # la gaine du câble de batterie, passée et poussiéreuse
A.matiere('sangle', (34, 34, 35), 0.86, alea=0.10, var=0.05, sale=0.55, usure=((66, 66, 66), 0.4))                            # nylon tressé
A.matiere('chaine', (78, 74, 68), 0.38, 0.85, alea=0.12, var=0.14, sale=0.40)                                                 # acier gras
A.matiere('alu_usine', (196, 195, 191), 0.32, 0.85, alea=0.015, var=0.05, sale=0.50, usure=((214, 213, 209), 0.35))              # jantes, aluminium tourné : ses traits, sa lèvre polie et sa terre sont peints (usinage)
A.matiere('alu_mat', (132, 131, 128), 0.58, 0.75, alea=0.05, var=0.10, sale=0.50, usure=((180, 179, 175), 0.4))
A.matiere('plaque', (98, 95, 89), 0.70, 0.35, alea=0.09, var=0.10, sale=0.95, usure=((172, 169, 163), 0.5), f=lambda Z: Z.sale.__iadd__(0.60))          # sabots : ils gardent la terre ; lisses, ils renvoyaient le ciel dans l’ombre de la machine
A.matiere('plaque_noire', (42, 42, 43), 0.74, alea=0.08, var=0.08, sale=0.80, usure=((112, 110, 106), 0.5), f=lambda Z: Z.sale.__iadd__(0.45))
A.matiere('alu_anodise', (52, 53, 56), 0.36, 0.7, alea=0.04, var=0.08, sale=0.25, usure=((170, 170, 170), 0.6))               # aluminium anodisé noir


# Les « rayures de branches » que l’atelier ajoute à toute livrée faisaient, sur les bandes noires de cette machine, des écailles rouges (la teinte du joueur y transparaît) : ce modèle peint les siennes (rayures, vecu), l’autre semis est éteint
_bruit = A.bruit
def _sans_branches(p, f=1.0, graine=0): return np.zeros(len(p), np.float32) if graine == 71 and f == 1.0 else _bruit(p, f, graine)
A.bruit = _sans_branches
_coder = A.coder_grain
A.coder_grain = lambda rang, tours: _coder(rang, np.where(rang == A.GRAINS.index('fonte'), 2.5 * tours, tours))          # à l’échelle commune, le grain de fonte se lisait sur les couvercles comme du cuir : ici deux fois et demie plus fin


def coutures(G):
    """bords que le patron sépare alors que la pièce y est lisse (moins de trente degrés) et d’une seule matière : de part et d’autre, les deux bouts sur la carte (pixels sur W), la direction de l’intérieur et l’île ;
    et la longueur du bord en mètres, son milieu, son moule"""
    ic = np.where(G['cuit'])[0]; n = len(ic); p = np.column_stack([np.repeat(G['moule'][ic], 3), np.round(G['p'][ic].reshape(-1, 3) * 1e5)]).astype(np.int64); w = np.unique(p, axis=0, return_inverse=True)[1].reshape(n, 3)
    t, s = np.repeat(np.arange(n), 3), np.tile(np.arange(3), n); a, b = w[t, s], w[t, (s + 1) % 3]; inv = a > b; lo, hi = np.minimum(a, b), np.maximum(a, b); o = np.lexsort((hi, lo)); k = (lo[o][1:] == lo[o][:-1]) & (hi[o][1:] == hi[o][:-1]); ij = o[:-1][k], o[1:][k]
    lit = lambda c, e, q: G[c][ic[t[e]], np.where(inv[e], s[e] + 1 - q, s[e] + q) % 3]; X, N, P = ([np.stack([lit(c, e, q) for q in (0, 1)], 1) for e in ij] for c in ('px', 'n', 'p'))
    ok = (np.linalg.norm(X[0] - X[1], axis=2).max(1) > 0.5) & ((N[0] * N[1]).sum(2).min(1) > 0.86) & (G['mat'][ic[t[ij[0]]]] == G['mat'][ic[t[ij[1]]]]) & (np.linalg.norm(X[0][:, 1] - X[0][:, 0], axis=1) > 0.7) & (np.linalg.norm(X[1][:, 1] - X[1][:, 0], axis=1) > 0.7); r = []
    for c, e in enumerate(ij): x = X[c][ok]; e = e[ok]; d = x[:, 1] - x[:, 0]; v = np.column_stack([-d[:, 1], d[:, 0]]); v /= np.linalg.norm(v, axis=1)[:, None]; v *= np.sign(((G['px'][ic[t[e]], (s[e] + 2) % 3] - x[:, 0]) * v).sum(1))[:, None]; r.append((x, v, G['ile'][ic[t[e]]]))
    q = P[0][ok]; return r, np.linalg.norm(q[:, 1] - q[:, 0], axis=1), q.mean(1), G['moule'][ic[t[ij[0][ok]]]]


def iles(G, res):
    ic = np.where(G['cuit'])[0]; T_ = A._tampon(G['px'][ic] * (res / A.W), np.ones((len(ic), 3)), res, res, False)[0].reshape(res, res); return np.where(T_ >= 0, G['ile'][ic][T_], -1)


def lire_bords(C, im, ile, pas=0.6):
    """valeurs de la carte juste en deçà de chaque bord, tous les pas points : (rang de la couture, abscisse, [valeur d’un côté, de l’autre], vrai si les deux se lisent)"""
    import cv2
    from scipy.ndimage import map_coordinates
    res = len(im); r = res / A.W; L = np.maximum(*(np.linalg.norm(x[:, 1] - x[:, 0], axis=1) for x, _, _ in C)) * r; K = np.ceil(L / pas).astype(int) + 1; e = np.repeat(np.arange(len(K)), K); u = (np.arange(len(e)) - np.repeat(np.cumsum(K) - K, K) + 0.5) / K[e]
    m = (ile >= 0).astype(np.float32); f = im.astype(np.float32).reshape(res, res, -1); g = lambda q: cv2.GaussianBlur(q, (0, 0), 1.3).reshape(res, res, -1); f = g(f * m[..., None]) / np.maximum(g(m), 1e-3); val, bon = [], np.ones(len(e), bool)
    for x, v, il in C:
        s_, w = np.zeros((len(e), f.shape[2])), np.zeros(len(e))
        for h in (1.2, 2.2, 3.2):
            q = (x[e, 0] + (x[e, 1] - x[e, 0]) * u[:, None]) * r + v[e] * h; i = np.clip(q.astype(int), 0, res - 1); k = ile[i[:, 1], i[:, 0]] == il[e]; s_ += k[:, None] * np.stack([map_coordinates(f[..., c], (q[:, 1] - 0.5, q[:, 0] - 0.5), order=1, mode='nearest') for c in range(f.shape[2])], 1); w += k
        val.append(s_ / np.maximum(w, 1)[:, None]); bon &= w > 0
    return e, u, val, bon


def coudre(G, ao, fond=0.018):
    """l’ombre cuite se rejoint d’un bord à l’autre des coutures de la carte : l’écart se partage entre les deux côtés et s’éteint en deux centimètres. La terre suit l’ombre : sans cela, elle y laissait un trait"""
    import cv2
    res = len(ao); r = res / A.W; C, _, _, _ = coutures(G); ile = iles(G, res); e, u, (a, b), bon = lire_bords(C, ao, ile); d = np.clip((b - a)[:, 0], -0.4, 0.4); S, N = np.zeros(res * res), np.zeros(res * res)
    for (x, v, il), sg in zip(C, (0.5, -0.5)):
        R = np.clip(G['ech'][il] * r * fond, 5, 24)[e]; p = (x[e, 0] + (x[e, 1] - x[e, 0]) * u[:, None]) * r
        for h in np.arange(0.3, 24, 0.6):
            k = bon & (h < R); q = (p[k] + v[e][k] * h).astype(int); q = np.clip(q, 0, res - 1); g = ile[q[:, 1], q[:, 0]] == il[e][k]; j = q[g, 1] * res + q[g, 0]; S += np.bincount(j, (sg * d[k] * (1 - (h / R[k]) ** 2) ** 2)[g], res * res); N += np.bincount(j, None, res * res)
    m = (N > 0).reshape(res, res).astype(np.float32); c = (S / np.maximum(N, 1)).reshape(res, res).astype(np.float32); g = lambda q: cv2.GaussianBlur(q, (0, 0), 1.0); return np.where(ile >= 0, np.clip(ao + np.where(m > 0, g(c * m) / np.maximum(g(m), 1e-3), 0), 0.01, 1), ao)


# La cuisson du biseau brouille les tôles dont le bord est déjà roulé dans la maille (3 mm, deux ou trois points de carte) : le bord ondulait. Ces pièces gardent les normales de leur forme (une normale de cuisson opposée est écartée par la peinture)
NETS = ('capotAv', 'aileAr', 'flanc')
_cuire = A.cuire
def _cuire_net(E, G, *a, **k):
    z = dict(_cuire(E, G, *a, **k)); res = len(z['ao']); ic = np.where(G['cuit'])[0]; ici = np.isin(G['moule'], [i for i, m in enumerate(E.moules()) if m.nom in NETS])
    T_, _, _ = A._tampon(G['px'][ic] * (res / A.W), np.ones((len(ic), 3)), res, res, False); T_ = T_.reshape(res, res); q = np.where(T_ >= 0, ic[T_], 0); m = (T_ >= 0) & ici[q]
    z['biseau'] = z['biseau'].copy(); z['biseau'][m] = -A._nn(G['n'][q[m]].mean(1)); z['ao'] = coudre(G, z['ao'].astype(np.float32)); return z
A.cuire = _cuire_net


# Le tri des faces. Il y a plus de triangles modelés que n’en permet le budget, et celui de l’atelier compte des points vus de toute la sphère, le dessous autant que le dessus : ici l’on regarde la machine entière dans deux
# cents vues de joueur, jusqu’à la cinquième surface sous chaque point, et l’on retire ce dont l’absence se voit le moins : rien où une autre surface affleure derrière, beaucoup où un trou s’ouvre, plus encore si c’est sur le
# paysage. Toutes les faces gardées ont leur place sur la carte : aucun remplissage. Certaines pèsent plus que leur surface : la carrosserie (dessous des ailes compris : par ses trous paraît le revers de la tôle, rouge vif), les projecteurs, le feu ; les deux triangles d’une facette restent ou partent ensemble
# (un anneau dont il manque un triangle sur deux finit en dents de scie), et une vis de même (à demi retirée, elle ne montre plus que des éclats)
REGARDE = {**dict.fromkeys('capotAv aileAr flanc lame'.split(), 2.6), **dict.fromkeys('optique masque feu_ar tableau'.split(), 4.0), **dict.fromkeys('selle reservoir croupe queue'.split(), 2.6), **dict.fromkeys('carter bavette ecope_D ecope_G echappement sortie jante_av jante_ar'.split(), 1.5),
           **dict.fromkeys('cylindre bouchon cintre levier commodo gachette poignee poignee_ar nerf pare_chocs durites soufflet'.split(), 1.2), **dict.fromkeys('selecteur colonne repose_pied amorto_corps_av* amorto_corps_ar amorto_tige_av* amorto_tige_ar'.split(), 1.6), **dict.fromkeys('amorto_ressort_av* amorto_ressort_ar'.split(), 2.4), **dict.fromkeys('pneu_av pneu_ar'.split(), 1.8)}

FENTE, PLAN = 0.6, 0.95          # ce que vaut une face d’après ses voisines du même plan, à dix-huit degrés près (un tube cintré en est ; les pneus, non : le poids de leurs pavés suffit)

def couches(xy, z, l, h, k=5):
    """les k premières surfaces sous chaque point touché, de la plus proche à la plus lointaine → triangles (points × k, −1 : plus rien) et profondeurs"""
    e1, e2 = xy[:, 1] - xy[:, 0], xy[:, 2] - xy[:, 0]; d = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]; a = np.maximum(np.floor(xy.min(1) - 0.5), 0).astype(int); b = np.minimum(np.ceil(xy.max(1) + 0.5), (l, h)).astype(int); t = (b - a).max(1); ok = ((b - a) > 0).all(1) & (np.abs(d) > 1e-9) & (z.min(1) > 0.03); w = 1 / z; I, J, Q = [], [], []; bornes = (0, 3, 6, 12, 24, 48, 96, 100000)
    for s0, s1 in zip(bornes[:-1], bornes[1:]):
        r = np.where(ok & (t > s0) & (t <= s1))[0]; c = s1 if s1 < 1000 else None
        for bl in (() if not len(r) else np.array_split(r, max(1, len(r) * c * c // 4000000 + 1)) if c else [r[i:i + 1] for i in range(len(r))]):
            g = np.arange(c or int(t[bl].max())); x = a[bl, 0][:, None, None] + g[None, None, :]; y = a[bl, 1][:, None, None] + g[None, :, None]; dx, dy = x + 0.5 - xy[bl, 0, 0][:, None, None], y + 0.5 - xy[bl, 0, 1][:, None, None]; f = lambda q: q[bl][:, None, None]; u = (dx * f(e2[:, 1]) - dy * f(e2[:, 0])) / f(d); v = (dy * f(e1[:, 0]) - dx * f(e1[:, 1])) / f(d)
            m = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1.000001) & (x < l) & (y < h); i, r_, c_ = np.nonzero(m); u, v = u[m], v[m]; j = bl[i]; I.append((y[i, r_, 0] * l + x[i, 0, c_]).astype(np.int64)); J.append(j.astype(np.int32)); Q.append((1 / (w[j, 0] * (1 - u - v) + w[j, 1] * u + w[j, 2] * v)).astype(np.float32))
    I, J, Q = (np.concatenate(q) for q in (I, J, Q)); o = np.lexsort((Q, I)); I, J, Q = I[o], J[o], Q[o]; de = np.concatenate([[0], np.flatnonzero(np.diff(I)) + 1]); nb = np.diff(np.append(de, len(I))); rg = np.arange(len(I)) - np.repeat(de, nb); m = rg < k; pi = np.repeat(np.arange(len(de)), nb)[m]; T_, Z = np.full((len(de), k), -1, np.int32), np.zeros((len(de), k), np.float32); T_[pi, rg[m]] = J[m]; Z[pi, rg[m]] = Q[m]; return T_, Z


# les vues rapprochées, celles d’un curieux au garage (nom, œil, cible, champ vertical) : moteur, optiques, feu, trains, roues, dessous de selle ; chacune et son reflet
PRES = [((0.95, 0.55, 0.10), (0.05, 0.42, 0.02), 38), ((-0.75, 0.62, 0.72), (-0.02, 0.42, 0.10), 34), ((0.45, 0.72, -1.55), (0.08, 0.66, -0.80), 28), ((-0.35, 0.92, 1.50), (0.02, 0.76, 0.80), 30), ((0, 1.45, 0.45), (0, 0.98, -0.25), 45), ((0.75, 0.55, -1.25), (0.24, 0.45, -0.60), 32), ((-0.62, 0.62, 1.35), (0, 0.28, 0.55), 38), ((0.95, 0.55, 0.10), (0.05, 0.60, 0.17), 14), ((0.95, 0.55, 0.10), (0.02, 0.60, 0.42), 12), ((0.95, 0.55, 0.10), (0.20, 0.27, 0.10), 14), ((0.95, 0.55, 0.10), (0.15, 0.34, -0.10), 14), ((0.75, 0.62, 0.72), (0.02, 0.36, 0.42), 14),
        ((0.45, 0.72, -1.55), (0.10, 0.62, -0.85), 12), ((0.45, 0.72, -1.55), (0.30, 0.68, -0.60), 12), ((1.45, 0.40, -0.85), (0.50, 0.26, -0.635), 34), ((1.45, 0.40, 0.95), (0.45, 0.245, 0.635), 34), ((0.35, 0.55, 1.70), (0.42, 0.28, 0.75), 30), ((1.70, 0.75, 0.05), (0.25, 0.74, 0.27), 11), ((1.30, 1.15, 0.35), (0.27, 0.76, 0.32), 16), ((0.75, 1.15, 1.75), (0.28, 0.80, 0.55), 24), ((0.55, 1.20, 1.10), (0.10, 0.82, 0.62), 24), ((1.70, 0.75, 0.05), (0, 0.45, 0.02), 45), ((1.10, 0.85, -1.45), (0.05, 0.50, -0.30), 50), ((1.10, 0.95, 1.40), (0.05, 0.50, 0.30), 50)]
COUCHES, CIEL, COIN = 5, 3.0, 0.30           # surfaces retenues sous chaque point ; ce que coûte un trou où paraît le paysage ; ce que vaut une face d’après ses voisines d’un autre plan : une facette qui manque au milieu d’une pièce est une ébréchure, une petite pièce entière qui manque ne se remarque pas


def regards(E, G, l=640, h=426):
    """ce que montre la machine entière, vue par vue : le tour, de 35 cm à 2 m, trains dans toutes leurs positions ; la poursuite ; le poste de pilotage ; les vues de contrôle ; au ras du sol et par-dessous, peu.
    → points que montre chaque triangle, et pour chaque point ses premières surfaces (couches), leur recul sur la première et le poids de la vue"""
    r, et = np.random.default_rng(11), A.etats(E); au = [k for k in et if k != 'repos']; q = G['p'].reshape(-1, 3); a, b = q.min(0), q.max(0); m, d = (a + b) / 2, (b - a) / 2; P = np.array(A.cadrage('pilote', E.fiche)[0], float); su = []
    autour = lambda i, e, y, f: ('repos' if i % 5 < 3 else au[i % len(au)], V(m[0] + math.sin(2.39996 * i) * (d[0] + e), y, m[2] + math.cos(2.39996 * i) * (d[2] + e)), m + d * r.uniform((-0.6, -0.6, -0.8), (0.6, 0.6, 0.8)), 50, f)
    su += [autour(i, (0.35, 0.7, 1.2, 2.0)[i % 4], (0.30, 0.55, 0.85, 1.25, 1.7, 2.2)[i // 4 % 6], 1.0) for i in range(104)] + [autour(i, (0.4, 1.0)[i % 2], (0.08, 0.16, -0.8)[i % 3], 0.4) for i in range(12)]
    su += [(au[i % len(au)], V(r.uniform(-1.3, 1.3), r.uniform(1.0, 2.3), r.uniform(3.0, 4.6)), V(0, 0.6, 0.1), 34, 1.5) for i in range(14)] + [(('repos', 'gauche', 'droite')[i % 3], P + r.uniform(-0.08, 0.08, 3), V(r.uniform(-0.5, 0.5), 0.75, r.uniform(-0.8, -0.1)), 60, 1.5) for i in range(9)]
    su += [('repos', *A.cadrage(v, E.fiche), 2.0) for v in A.VUES if v != 'dessous'] + [(e, *A.cadrage(v, E.fiche), 1.0) for e, v in A.COURSES] + [('repos', V(*o) * (s, 1, 1), V(*ci) * (s, 1, 1), math.degrees(2 * math.atan(math.tan(rad(f) / 2) * l / h)), 0.5) for o, ci, f in PRES for s in ((1, -1) if o[0] else (1,))]; j = np.where(np.array([not A.MAT[k]['verre'] for k in G['mat']]))[0]; c = np.zeros(len(G['p'])); T_, D_, W_ = [], [], []
    for nom, o, ci, fo, f in su:
        X = A.poser(E.pieces, dict(et[nom], angle=r.uniform(0, 360)), E.meta.get('cinematique')); p, _ = A.poser_points(G['p'][j], G['n'][j], G['os'][j], [X[q['nom']] for q in E.pieces]); o, ci = np.array(o, float), np.array(ci, float); w = A._n(ci - o); x = np.cross(w, (0, 1.0, 0)); x = A._n(x if np.linalg.norm(x) > 1e-3 else V(1, 0, 0)); y = np.cross(x, w)
        k = l / 2 / math.tan(rad(fo) / 2); q = p - o; z = q @ w; zz = np.where(np.abs(z) < 1e-4, 1e-4, z); t, z = couches(np.stack([l / 2 + k * (q @ x) / zz, h / 2 - k * (q @ y) / zz], -1), z, l, h, COUCHES); c += 2.25 * f * np.bincount(j[t[:, 0]], minlength=len(c)); T_.append(np.where(t >= 0, j[t], -1).astype(np.int32)); D_.append(np.where(t >= 0, z - z[:, :1], 0).astype(np.float16)); W_.append(np.full(len(t), 2.25 * f, np.float32))
    return c, np.concatenate(T_), np.concatenate(D_), np.concatenate(W_)


def facettes(M):
    """rang de la facette (triangle ou quadrangle) d’où vient chaque triangle du moule : même découpe que Maille.fini"""
    v = np.array(M.v, float).reshape(-1, 3); nb, l = {}, []
    for k, f in enumerate(M.f):
        if M.src[k] is None: p = v[list(f)]; q = [(0, 1, 2)] if len(f) == 3 else [(0, 1, 3), (1, 2, 3)] if np.sum((p[0] - p[2]) ** 2) > np.sum((p[1] - p[3]) ** 2) * 1.0001 else [(0, 1, 2), (0, 2, 3)]; nb[k] = sum(np.linalg.norm(np.cross(p[b] - p[a], p[c] - p[a])) > 1e-10 for a, b, c in q)
        l += [k] * nb[k if M.src[k] is None else M.src[k][0]]
    return np.array(l)


def groupes(G):
    """(groupe de chaque triangle, vrai pour ceux d’une petite pièce) : une facette ; ou toute une pièce d’un seul tenant de soixante triangles et quarante-cinq millimètres au plus ; ou tout un anneau, tout un disque, tout un dessus de pièce
    qui se montre d’un seul côté (un biseau tourné auquel il manque trois facettes a l’air cassé)"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    ms = E.moules(); fa = [facettes(M) for M in ms]; assert all(len(f) == len(M.fini()['p']) for f, M in zip(fa, ms)); n = len(G['p']); g = np.zeros(n, np.int64); un = lambda q: np.unique(q, return_inverse=True)[1].reshape(-1)
    for i, f in enumerate(fa): q = G['moule'] == i; g[q] = f[G['face'][q]]
    g = un(G['pose'] * 1000000 + g); k = np.column_stack([np.repeat(G['pose'], 3), np.round(G['p'].reshape(-1, 3) * 1e5)]).astype(np.int64); u, w = np.unique(k, axis=0, return_inverse=True)
    co = un(connected_components(coo_matrix((np.ones(3 * n), (np.repeat(np.arange(n), 3), w.reshape(-1) + n)), (n + len(u),) * 2), False)[1][:n]); lo, hi = np.full((2, co.max() + 1, 3), 9.0); hi -= 18; f = np.repeat(co, 3); np.minimum.at(lo, f, G['p'].reshape(-1, 3)); np.maximum.at(hi, f, G['p'].reshape(-1, 3))
    petit = ((np.bincount(co) <= 60) & (np.linalg.norm(hi - lo, axis=1) < 0.045))[co] & np.array([not A.MAT[k]['verre'] for k in G['mat']]); e = np.cross(G['p'][:, 1] - G['p'][:, 0], G['p'][:, 2] - G['p'][:, 0]); e /= np.maximum(np.linalg.norm(e, axis=1), 1e-12)[:, None]; a = un((G['pose'].astype(np.int64) * 1000000 + G['ile']) * (int(co.max()) + 1) + co); f = np.repeat(a, 3); lo, hi = np.full((2, a.max() + 1, 3), 9.0); hi -= 18; np.minimum.at(lo, f, G['p'].reshape(-1, 3)); np.maximum.at(hi, f, G['p'].reshape(-1, 3))
    m = A._nn(np.stack([np.bincount(a, e[:, q]) for q in range(3)], 1)); d = np.ones(a.max() + 1); np.minimum.at(d, a, (e * m[a]).sum(1)); plat = ((np.bincount(a) <= 44) & (d > 0.3) & (np.linalg.norm(hi - lo, axis=1) < 0.21))[a]; return un(np.where(petit, -1 - co, np.where(plat, 10 ** 12 + a, g))), petit


def voisines(G):
    """couples de triangles d’une même pose qui partagent un bord : rangs, longueur du bord, cosinus entre leurs plans ; et le tour de chaque triangle"""
    n = len(G['p']); p = G['p']; k = np.column_stack([np.repeat(G['pose'], 3), np.round(p.reshape(-1, 3) * 1e5)]).astype(np.int64); w = np.unique(k, axis=0, return_inverse=True)[1].reshape(n, 3); N = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); N /= np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]
    t, a, b = np.repeat(np.arange(n), 3), w.reshape(-1), np.roll(w, -1, 1).reshape(-1); L = np.linalg.norm(np.roll(p, -1, 1) - p, axis=2).reshape(-1); lo, hi = np.minimum(a, b), np.maximum(a, b); o = np.lexsort((hi, lo)); q = (lo[o][1:] == lo[o][:-1]) & (hi[o][1:] == hi[o][:-1]); i, j = t[o[:-1][q]], t[o[1:][q]]; return i, j, L[o[:-1][q]], np.abs((N[i] * N[j]).sum(1)), np.bincount(t, L, n)


def choisir(E, G, r):
    """dans quel ordre les faces peuvent partir → un rang par triangle (plus il est haut, plus on y tient). On retire peu à peu ce dont l’absence se voit le moins pour son nombre de triangles, et l’on recompte à chaque tour : une face
    ne vaut que par ce qui paraîtrait derrière elle. À moins d’un millimètre et demi, presque rien ne change ; à six, c’est un trou ; le paysage compte triple ; et du noir sur du noir se remarque moins que n’importe quel trou dans une pièce claire.
    Une face mince, prise entre des voisines gardées du même plan ou presque, montre peu de points mais son absence ouvre une fente : elle vaut autant que ses voisines. Sur une roue, qui tourne, un secteur vaut pour tous,
    le côté du dehors et celui du dedans à part"""
    c, T_, D_, W_ = r; ms = E.moules(); g, petit = groupes(G); pr = lambda x: (lambda q: (np.minimum.at(q, g, x), q[g])[1])(np.full(g.max() + 1, 10 ** 12)); roue = np.array([q['nom'].startswith('roue_') for q in E.pieces])[G['os']]; dehors = (G['p'][:, :, 0].mean(1) - np.array([q['pivot'][0] for q in E.pieces])[G['os']]) * np.sign(np.array([q['pivot'][0] for q in E.pieces])[G['os']]) > 0; _, k = np.unique(np.where(roue, pr(G['patron'] * 2 + dehors), -1 - G['moule'].astype(np.int64) * 1000000 - pr(G['face'])), return_inverse=True); n = int(k.max()) + 1; nb = np.bincount(k, minlength=n)
    po = np.array([REGARDE.get(M.nom, 1.0) for M in ms])[G['moule']] * np.where(np.isin(G['mat'], ('led', 'lentille', 'feu', 'reflecteur')), 1.8, np.where(G['mat'] == 'envers', 1.2, np.where(G['mat'] == 'livree', 1.7, 1.0))) * np.where(petit, 1.4, 1.0); po = np.bincount(k, po, n) / nb; cl = {q: 60.0 if q in ('livree', 'feu') else 116 * np.cbrt(max(float(A.MAT[q]['coul'] @ (0.2126, 0.7152, 0.0722)), 0.004)) - 16 for q in set(G['mat'])}; cl = np.bincount(k, np.array([cl[q] for q in G['mat']]), n) / nb; cl = np.append(cl, 78.0).astype(np.float32)          # clarté de chaque groupe ; la dernière case, celle du paysage
    J = np.where(T_ >= 0, k[T_], n).astype(np.int32); plein = T_[:, -1] >= 0; ver = np.zeros(n, bool); ver[k[np.array([A.MAT[q]['verre'] for q in G['mat']])]] = True; vus = np.bincount(k, c, n); B = F['budget'][0]; ok = np.append((vus > 0) | ver, False); ordre = np.zeros(n); tour_ = 1.0; ordre[ok[:n]] = 1e9
    i, j, L, co, to = voisines(G); q = k[i] != k[j]; to = np.bincount(k, to) - 2 * np.bincount(k[i[~q]], L[~q], n); q &= ~np.array([M.nom.startswith('pneu') for M in ms])[G['moule'][i]]; i, j, L = k[i[q]], k[j[q]], L[q] * np.where(co[q] > PLAN, 1.0, COIN / FENTE); gros = vus / nb > 20
    def perte():
        """ce que l’on perdrait à retirer chaque groupe encore là"""
        s = np.zeros(n)
        for a in range(0, len(J), 2000000):
            Q, D, w = J[a:a + 2000000], D_[a:a + 2000000].astype(np.float32), W_[a:a + 2000000]; m = ok[Q]; un = m.argmax(1); x = np.arange(len(Q)); a1 = m[x, un]; m[x, un] = False; de = m.argmax(1); a2 = m[x, de]; u, v = Q[x, un], np.where(a2, Q[x, de], n); e = D[x, de] - D[x, un]; f = np.where(a2, 0.10 + 0.90 * A.marche(0.0015, 0.0060, e), np.where(plein[a:a + 2000000], 1.0, CIEL)); f = f * (0.30 + np.minimum(np.maximum(np.abs(cl[u] - np.where(a2 | ~plein[a:a + 2000000], cl[v], 20.0)), 0.6 * cl[u]), 45.0) / 45.0); s += np.bincount(u[a1], (f * w)[a1], n)
        s = s * po / nb; v = (np.bincount(i, L * s[j] * ok[j], n) + np.bincount(j, L * s[i] * ok[i], n)) / np.maximum(to, 1e-9); s = np.where(gros, np.maximum(s, FENTE * v), s); s[ver] = np.inf; return s
    reste = int(nb[ok[:n]].sum()); bas = min(B, 24000) - 1500
    while reste > bas:                                                                           # par tranches : grosses d’abord, fines à l’approche du budget
        s = np.where(ok[:n], perte(), np.inf); o = np.argsort(s, kind='stable'); pas = max(150, min(1500, int((reste - bas) * 0.12))); m = max(1, int(np.searchsorted(np.cumsum(nb[o]), pas, 'right'))); ordre[o[:m]] = tour_ + np.arange(m) / m; ok[o[:m]] = False; reste -= int(nb[o[:m]].sum()); tour_ += 1
    s = perte(); o = np.argsort(np.where(ok[:n], s, -1), kind='stable'); f = ok[o]; o = o[f]; ordre[o] = tour_ + 1 + np.arange(len(o)) / len(o); ordre[ver] = 1e9; return ordre[k]


def garder_budget(G, ordre, B):
    """les faces de plus haut rang, jusqu’à B triangles (un groupe entier à la fois)"""
    u, k = np.unique(ordre, return_inverse=True); nb = np.bincount(k); q = np.cumsum(nb[::-1])[::-1]; t = q <= B; t &= u > 0; ok = t.copy(); reste = B - int(nb[t].sum())
    for i in np.flatnonzero(~t & (u > 0))[::-1][:400]:
        if nb[i] <= reste: ok[i] = True; reste -= nb[i]                                       # les derniers triangles du budget vont aux suivantes qui y tiennent encore
    return ok[k]


def voiler(E, G=None, **_):
    """le tri d’ici, à la place de celui de l’atelier ; il ressert tant que ni la forme ni ses poids ne changent. PLUS=n : la carte porte n triangles de plus que le budget (variante plus riche), le paquet courant n’en prend que le budget"""
    G = G or E.monter(); f = os.path.join(E.dossier, 'voile.npz'); sig = _signer(G) + '.%08x' % zlib.crc32(repr((sorted(REGARDE.items()), FENTE, PLAN, COUCHES, CIEL, COIN)).encode()); z = np.load(f) if os.path.exists(f) else {}; t0 = time.time()
    if 'ordre' in z and str(z['sig']) == sig: c, ordre = z['regards'], z['ordre']
    else: os.makedirs(E.dossier, exist_ok=True); r = regards(E, G); t1 = time.time(); c, ordre = r[0], choisir(E, G, r); np.savez_compressed(f, sig=sig, regards=c, ordre=ordre); print('regards : %.0f s ; tri : %.0f s' % (t1 - t0, time.time() - t1), flush=True)
    G['ordre'] = ordre; G['vu'] = garder_budget(G, ordre, F['budget'][0] + int(os.environ.get('PLUS', 0))); G['bouche'] = np.zeros(len(c), bool); G['compte'] = c; print('tri : %d triangles gardés sur %d' % (G['vu'].sum(), len(c)), flush=True); return G                     # le compte sert aussi au modèle de loin, qui partage ses triangles d’après lui
A.voiler = voiler
_signer = A.signature
A.signature = lambda G: _signer(G) + ('.%08x' % zlib.crc32(np.packbits(G['vu']).tobytes()) if 'vu' in G else '')          # l’atelier ne regarde que le nombre de faces gardées ; au budget, deux tris différents en gardent autant, et l’atlas de l’un resservait à l’autre


_souder = A.souder
def souder(d, bo, tol=6e-5):
    """à l’écriture du paquet, deux sommets d’une même pièce à moins de six centièmes de millimètre n’en font qu’un : l’arrondi des places sur seize bits les écartait parfois d’un cran, et le jour passait en pointillé"""
    from scipy.spatial import cKDTree
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    p = d['p'].reshape(-1, 3); q = np.column_stack([p, np.repeat(d['os'], 3)]); u, w = np.unique(q, axis=0, return_inverse=True); c = cKDTree(u).query_pairs(tol, output_type='ndarray'); g = connected_components(coo_matrix((np.ones(len(c)), (c[:, 0], c[:, 1])), (len(u),) * 2), False)[1]; m = np.zeros((g.max() + 1, 3)); np.add.at(m, g, u[:, :3]); m /= np.bincount(g)[:, None]; return _souder(dict(d, p=m[g[w.reshape(-1)]].reshape(-1, 3, 3)), bo)
A.souder = souder


# ===================================================================== aides
_coude = coude
def coude(pts, r, n=3, ferme=False, tol=0.0004):
    """celui de l’atelier, moins les points dont l’absence ne se voit pas : à peine plié, un tube n’a qu’un point au coude ; ses anneaux de trois millimètres partaient au tri, et le jour passait par la fente"""
    P = _coude(pts, r, n, ferme); ok = [0]
    for i in range(1, len(P) - 1):
        a, b = P[ok[-1]], P[i + 1]; u = b - a; l = max(float(u @ u), 1e-12); q = P[ok[-1] + 1:i + 1]; d = np.linalg.norm(q - a - np.clip((q - a) @ u / l, 0, 1)[:, None] * u, axis=1)
        if d.max() > tol: ok.append(i)
    return P if ferme else P[ok + [len(P) - 1]]


def fin(c, tol=0.0008):
    """contour débarrassé des points dont l’absence ne se voit pas : la corde reste à « tol » de l’arc ; toujours dans le sens direct"""
    k = np.array(Polygon(c).simplify(tol).exterior.coords)[:-1]; return k if A._aire(k) > 0 else k[::-1]


def conge(a, r, b, d):
    """une arête r d’un filet (rang de points) devient deux rangs, à la distance d de part et d’autre : un congé, sans pli vif"""
    a, r, b = (np.asarray(q, float) for q in (a, r, b)); m = lambda q: np.minimum(d, 0.45 * np.linalg.norm(q - r, axis=1))[:, None]; return r + A._nn(a - r) * m(a), r + A._nn(b - r) * m(b)


def lumieres(a, b):
    """couronne : huit lumières en haricot, une vis entre deux, le fond des dents"""
    q, pe = np.hypot(a, b), math.pi / 4; w = np.arctan2(b, a) % pe - pe / 2; f = lambda d: A.marche(0.0005, -0.0005, d); o = f(np.hypot(q - 0.0665, np.maximum(np.abs(w) - 0.24, 0) * 0.0665) - 0.0052); v = f(np.hypot(q - 0.0565, (pe / 2 - np.abs(w)) * 0.0565) - 0.0034)
    return dict(h=-0.0014 * o + 0.0010 * v, col=np.where((o > v)[..., None], 13.0, 118.0) * np.ones(3), op=np.maximum(o, 0.8 * v), rug=0.7, occ=1 - 0.6 * o)


def percages(M, m, r, ri, e, n):
    """trous d’allégement d’un disque de A.disque (n pans), peints tout autour sur ses deux faces : peu importe le secteur que garde la carte"""
    M.details = [d for d in M.details if d.get('tete') != 'trou']; pe = 2 * math.pi / (n // 2); t_ = [(ri + (r - ri) * q, pe * a) for q, a in ((0.26, 0.17), (0.54, 0.44), (0.82, 0.71))]
    def f(a, b): q, w = np.hypot(a, b), np.arctan2(b, a) % pe; o = A.marche(0.0044, 0.0033, np.min([np.hypot(q - rr, (np.abs(w - t) - pe * (np.abs(w - t) > pe / 2)) * rr) for rr, t in t_], 0)); return dict(h=-0.0012 * o, col=(13, 13, 14), op=o, rug=0.8, occ=1 - 0.6 * o)
    for sg in (-1, 1): M.motif(m @ T(0, 0, sg * e / 2) @ (np.eye(4) if sg > 0 else R((1, 0, 0), 180)), 2 * r, 2 * r, f, 0.0016)


def tourner(K, deg):
    """un moule de loin tourné sur l’axe de la roue"""
    m = R((1, 0, 0), deg); K.v = [tuple(q) for q in app(m, np.array(K.v))]; K.nn = [None if n is None else [tuple(q) for q in np.array(n) @ m[:3, :3].T] for n in K.nn]; return K


def fils(J, r, mat, *P, n=3):
    """pièce de loin en tubes à trois pans, aux couleurs de J : réduits par la machine, des tubes deviennent des lambeaux de tôle"""
    K = Maille(J.nom + '_loin'); [K.tube(p, r, n, mat) for p in P]; return A.de_loin(K, J)


def ajours(Z):
    """une fente qui traverse la tôle ne garde pas la terre : le noir y reste noir, seules ses lèvres sont poudrées"""
    w = A.marche(0.62, 0.40, Z.occ); Z.sale -= 1.4 * w; Z.col *= (1 - 0.45 * w)[:, None]


def patte(M, p, n, dx, l=0.040, h=0.025, e=0.004, vis=2, mat='acier_noir'):
    """platine de tôle vissée : centre p, normale n, long côté vers dx"""
    p, n, dx = V(*p), A._n(V(*n)), V(*dx); m = repere(p + n * 0.0006, dx - n * (n @ dx), np.cross(n, dx)); M.extrude(trace([(-l / 2, -h / 2, h * 0.3), (l / 2, -h / 2, h * 0.3), (l / 2, h / 2, h * 0.3), (-l / 2, h / 2, h * 0.3)], 1), e, m, mat, vif=70)
    if vis: M.vis([app(m, (q * l * 0.34, 0, e)) for q in ((-1, 1) if vis == 2 else (0,))], n, 0.0052, 'six')
    return m


def soudure(M, p, n, r, larg=0.0060):
    """cordon autour du pied d’un tube de rayon r, posé en p sur une surface de normale n"""
    p, n = V(*p), A._n(V(*n)); m = viser(p, p + n); M.cordon([app(m, (r * math.cos(a), r * math.sin(a), 0.001)) for a in np.linspace(0, 2 * np.pi, 13)[:-1]], larg)


def colliers(bouts, r, recul=0.0150, l=0.0092):
    """peinture : un collier de zinc à crans autour de chaque bout de durite ; bouts : (point du bout, sens de la durite), r : rayon où chercher"""
    def f(Z):
        for p, d in bouts:
            d = A._n(d); q = Z.P - p; t = q @ d; k = np.where((np.abs(t - recul) < l / 2) & (np.linalg.norm(q - np.outer(t, d), axis=1) < r))[0]; m = A.marche(l / 2, l / 2 - 0.0009, np.abs(t[k] - recul)); w = np.arctan2(*(q[k] @ np.column_stack(np.linalg.svd(d[None])[2][1:])).T); cr = (np.abs(t[k] - recul) < l * 0.24) & ((w / (2 * np.pi) * 26) % 1 < 0.45)
            Z.col[k] += (A.lin(np.array((150, 148, 142)) / 255.0) * np.where(cr, 0.25, 1.0)[:, None] - Z.col[k]) * m[:, None]; Z.rug[k] += (0.34 - Z.rug[k]) * m; Z.h[k] += 0.0010 * m - 0.0005 * cr * m; Z.sale[k] -= 0.2 * m
    return f


def gousset(M, P, e=0.004, mat='cadre'):
    """tôle soudée dans un angle de tubes : contour plan P (points de l’espace), épaisseur e"""
    P = np.asarray(P, float); n = A._n(np.cross(P[1] - P[0], P[2] - P[0])); x = A._n(P[1] - P[0]); m = repere(P[0] - n * e / 2, x, np.cross(n, x)); q = np.linalg.inv(m); M.extrude(app(q, P)[:, :2], e, m, mat, faces='Zz', vif=50); return M


def garder(M, g):
    """ne garde que les faces g (numéros)"""
    for q in ('f', 'uv', 'nn', 'c', 'us', 'src'): setattr(M, q, [getattr(M, q)[k] for k in g])
    neuf = {k: i for i, k in enumerate(g)}; M.src = [None if q is None else (neuf[q[0]], q[1]) for q in M.src]


def demi(M):
    """retire les faces à gauche de l’axe, puis ajoute le reflet"""
    Vv = np.array(M.v); garder(M, [k for k, f in enumerate(M.f) if Vv[list(f), 0].max() > 1e-5])
    for i, p in enumerate(M.v):
        if p[0] < 0: M.v[i] = (0.0, p[1], p[2])
    M.symetrie(); return M


# ===================================================================== roues
# Sculpture d’un demi-motif, en millimètres : x depuis le milieu de la bande, s le long de la couronne ; l’autre moitié est son reflet, décalé d’un demi-motif. Pavés : quatre coins. Épaules : (x du bord intérieur, s0, s1), (s0, s1) au bord de la
# couronne ; elles descendent sur le flanc en s’amincissant. LAMES : incisions (x0, s0, x1, s1…), ouvertes : elles entament les bords du pavé ; jamais deux voisines pareilles, et un pavé sans aucune
PAVES_AV = [((-7, 2), (25, 8.5), (24, 34.5), (-7, 28))]
EPAULES_AV = [((40, 27.5, 52.5), (29, 57)), ((47, 78, 102), (80, 105.5))]
LAMES_AV = [(-14, 13.8, 6, 17.4, 10.5, 21.8, 32, 25.8), (60, 41.5, 74, 43.2, 97, 43.4)]
PAVES_AR = [((-6, 2), (29, 8.5), (28, 34.5), (-6, 28)), ((41, 28), (72, 22), (73, 48), (42, 54)), ((43, 73.5), (74, 77.5), (74, 102.5), (42, 98.5))]
EPAULES_AR = [((86, 0.5, 25.5), (2, 30)), ((90, 51, 75), (53, 79))]
LAMES_AR = [(-14, 13.6, 8, 17.6, 13, 22.2, 37, 26.6), (55.5, 15, 57.0, 34.5, 60.0, 40.5, 61.5, 62), (34, 87.2, 58, 89.8), (103, 13.2, 118, 15.2, 135, 15.6)]
allonge = lambda k, pa, ep, la: dict(paves=[tuple((x, s * k) for x, s in q) for q in pa], epaules=[((x, a * k, b * k), (c * k, d * k)) for (x, a, b), (c, d) in ep], lames=[tuple(v * k if i % 2 else v for i, v in enumerate(q)) for q in la])          # la sculpture est dessinée pour dix-sept et seize pas au tour, étirée pour quinze
ROUE = {'av': dict(lj=0.138, face=0.030, pas=15, creux=0.0145, bombe=0.0135, desc=0.032, **allonge(17 / 15, PAVES_AV, EPAULES_AV, LAMES_AV), texte=('CRAMPON', '21-7-10  4 PLIS'), disque=-0.030),
        'ar': dict(lj=0.206, face=0.032, pas=15, creux=0.0165, bombe=0.0110, desc=0.034, **allonge(16 / 15, PAVES_AR, EPAULES_AR, LAMES_AR), texte=('CRAMPON', '20-10-10  4 PLIS'), disque=None)}


def pneu_sport(r, l, jante, q, nom):
    """Pneu de quad de sport : petits pavés serrés en quinconce, à dépouille (9°) et congé de pied (les normales du flanc s’y couchent sur la carcasse), épaules minces qui tournent sur un flanc bas. r : rayon hors tout, l : largeur, q : la ligne de
    ROUE. Les triangles sont dans les pavés, tous leurs flancs compris ; la carcasse n’a que trois rangs, le bombé, l’épaule et le flanc. Cartes : 0 le fond, puis les crampons, la dernière le flanc ; le reflet du pneu entier est ce même pneu tourné, il se pose sans miroir à gauche"""
    mm, pas, creux, lj = 0.001, q['pas'], q['creux'], q['lj']; w, rj = l / 2, jante / 2; rc = r - creux; H = rc - rj; pa = 2 * math.pi / pas; L = r * pa; dem = pa / 2; wc = w * 0.965; kf = min(1.0, H / 0.158); e = creux * math.tan(rad(9)) + 0.0030; ec = e / L
    prof = np.array([(0, rc), (0.82 * w, rc - 0.0150 * kf), (wc, rj + 0.62 * H), (lj / 2 + 0.0150, rj + 0.0255 * max(kf, 0.8))]); re0 = rj + 0.33 * H          # re0 : le bas du bandeau de texte
    cou = lambda x: r - q['bombe'] * np.clip(np.abs(x) / w, 0, 1) ** 2.2; plat_ = lambda a: math.cos(dem / 2) / math.cos((((a * 2) % 1) - 0.5) * dem); fond = lambda x, a: float(np.interp(abs(x), prof[:3, 0], prof[:3, 1])) * plat_(a) - 0.0012          # la carcasse est à facettes : le pied des crampons suit ses plats
    pt = lambda x, rr, a: (x, rr * math.cos(a * pa), rr * math.sin(a * pa)); tour_n = lambda n, a: A._n((n[0], n[1] * math.cos(a * pa), n[1] * math.sin(a * pa)))
    no = [np.array((0, 1.0)), A._n((0.42, 0.91)), A._n((0.94, 0.30)), A._n((0.985, -0.06))]; D, s_ = Maille(), A._long(prof)

    def bande(M, ks, js, dens=1.0):
        c = M.carte('gomme', dens); ids = {}; som_ = lambda j, k: ids[j, k] if (j, k) in ids else ids.setdefault((j, k), M.som(pt(*prof[k], j / 2))); rm = prof[ks[0]:ks[-1] + 2, 1].mean() * dem
        for j in js:
            for k in ks: f = [(j, k), (j + 1, k), (j + 1, k + 1), (j, k + 1)]; M.face([som_(u, v) for u, v in f], c, [(u * rm, s_[v]) for u, v in f], [tour_n(no[v], u / 2) for u, v in f])
        return c
    fo = bande(D, (0, 1), (0, 1), 1.5); hauts, des = [], []                          # hauts : le contour du dessus de chaque crampon, en mètres, sur la bande déroulée
    for P in q['paves']:
        P = np.array(P, float) * mm; plat = P[:, ::-1]; s = A._aire(plat) > 0; P = P if s else P[::-1]; plat = P[:, ::-1]; o = A._dehors(plat); c = D.carte('gomme', 1.5); m = P.mean(0); des.append(c); hauts.append(P)
        h = [D.som(pt(x, cou(x), a / L)) for x, a in P]; b = [D.som(pt(x + e * o[i][1], fond(x + e * o[i][1], (a + e * o[i][0]) / L), (a + e * o[i][0]) / L)) for i, (x, a) in enumerate(P)]; ray = lambda i: A._n((0, D.v[i][1], D.v[i][2]))
        nn = [A._n(np.array(tour_n((0.50 * x / w * abs(x / w), 1), a / L)) + np.array((o[i][1], -math.sin(a / L * pa) * o[i][0], math.cos(a / L * pa) * o[i][0])) * 0.20) for i, (x, a) in enumerate(P)]; D.face(h, c, plat, nn, 0.3)
        for i in range(4):
            j = (i + 1) % 4; p = [np.array(D.v[k]) for k in (h[i], h[j], b[j], b[i])]; n = A._n(np.cross(p[1] - p[0], p[2] - p[1])); n = -n if n @ (p[0] - np.array(pt(m[0], cou(m[0]), m[1] / L))) < 0 else n; f = [h[j], h[i], b[i], b[j]]; g = [A._n(n * u + ray(k) * v) for k, u, v in zip(f, (0.97, 0.97, 0.50, 0.50), (0.16, 0.16, 0.85, 0.85))]
            D.face(f, c, [plat[j], plat[i], plat[i] + o[i] * creux * 0.95, plat[j] + o[j] * creux * 0.95], g)
    x1 = 0.955 * w; r1 = float(cou(x1)) - 0.0030; re_ = r1 - q['desc']; xe = float(np.interp(re_, prof[[2, 1], 1], prof[[2, 1], 0])) + 0.0006; xb = 0.915 * wc
    for (x0, a0, a1), (b0, b1) in q['epaules']:
        x0 *= mm; a0, a1, b0, b1 = (v * mm / L for v in (a0, a1, b0, b1)); c = D.carte('gomme', 1.5); des.append(c); t0, t1 = b0 - 0.8 * ec, b1 + 0.8 * ec
        A._crampon(D, c, [(x0, float(cou(x0)), a0, a1, (0.02, 1.0), (x0 - e, fond(x0 - e, a0 - ec), fond(x0 - e, a1 + ec), ec)), (x1, r1, b0, b1, (0.52, 0.86), (xb, fond(xb, b0 - ec), fond(xb, b1 + ec), ec)), (xe, re_, t0, t1, (0.985, 0.10), (xe, re_, re_, 0.0))], pt, L, (True, False))
        hauts.append(np.array([(x0, a0 * L), (x1, b0 * L), (x1 + q['desc'], t0 * L), (x1 + q['desc'], t1 * L), (x1, b1 * L), (x0, a1 * L)]))
    n_ = len(hauts); lames = [np.array(f, float).reshape(-1, 2) * mm for f in q['lames']]
    def sculpter(Z):
        """au pied des crampons un congé et la terre tassée, entre eux les filets de la carcasse ; sur leurs dessus, arête rompue, gomme râpée, plus claire du côté que le sol attaque, incisions franches"""
        rr = np.hypot(Z.P[:, 1], Z.P[:, 2]); s = np.arctan2(Z.P[:, 2], Z.P[:, 1]) / pa * L; x = Z.P[:, 0]; ra = (Z.N[:, 1] * Z.P[:, 1] + Z.N[:, 2] * Z.P[:, 2]) / rr; n1, n2, n3 = A.fbm(Z.P, 60.0, 3, 171), A.bruit(Z.P, 420.0, 173), A.fbm(Z.P, 24.0, 3, 175); M_ = A.marche
        k = np.where((Z.carte == fo) & (np.abs(x) < 0.99 * wc))[0]
        if len(k):
            d = np.full(len(k), 1.0); Q = np.column_stack([x[k], s[k]])
            for sg, dec in ((1, -L), (1, 0), (1, L), (-1, -1.5 * L), (-1, -0.5 * L), (-1, 0.5 * L), (-1, 1.5 * L)):
                for h in hauts:
                    g = A._dehors(h[:, ::-1] if A._aire(h[:, ::-1]) > 0 else h[::-1, ::-1]); h_ = h if A._aire(h[:, ::-1]) > 0 else h[::-1]; c = (h_ + g[:, ::-1] * e) * (sg, 1) + (0, dec)
                    if c[:, 1].max() < Q[:, 1].min() - 0.03 or c[:, 1].min() > Q[:, 1].max() + 0.03: continue
                    d = np.minimum(d, np.where(A.dedans(Q, c), 0.0, A.dist_ligne(Q, c, True)[0]))
            c = np.clip(1 - d / 0.0065, 0, 1); Z.h[k] += 0.0030 * c * c + 0.0008 * (n1[k] - 0.5); Z.occ[k] *= 1 - 0.38 * M_(0.0150, 0.0, d); Z.sale[k] += 0.22 * M_(0.44, 0.66, n3[k]) + 0.16 * M_(0.010, 0.002, d); Z.col[k] *= (0.84 + 0.22 * n1[k])[:, None]
            Z.h[k] += 0.0006 * np.exp(-((np.abs((x[k] / 0.0110) % 1 - 0.5) * 0.0110) / 0.0010) ** 2) * M_(0.004, 0.008, d)                                    # filets de la carcasse, un par centimètre
        for c, h in zip(des, hauts):
            k = np.where(Z.carte == c)[0]
            if not len(k): continue
            bas = np.clip(cou(x[k]) - rr[k], 0, None); xe_ = x[k] + np.where(x[k] > x1 - 0.004, np.clip(bas - 0.003, 0, None), 0); Q = np.column_stack([xe_, s[k]]); i = A.dedans(Q, h) & (bas < np.where(x[k] > x1 - 0.004, 0.040, 0.0040)); d, _, v = A.dist_ligne(Q, h, True); j = k[i]; d = d[i]; av = np.clip(-v[i][:, 1] / np.maximum(d, 1e-6), 0, 1)
            m = M_(0.0032, 0.0, d); u = np.clip(0.25 + 0.80 * n1[j], 0, 1); a_ = M_(0.0085, 0.0010, d + 0.0060 * (n2[j] - 0.5)) * (0.12 + 0.88 * av) * M_(0.40, 0.60, n1[j]); Z.h[j] -= 0.0011 * m * (0.6 + 0.7 * n2[j]) + 0.0013 * a_; Z.col[j] += ((0.098, 0.094, 0.088) - Z.col[j]) * np.clip(0.46 * u + 0.36 * m * (0.35 + 0.65 * av) * M_(0.35, 0.65, n1[j] * 0.5 + n2[j] * 0.5) + 0.42 * a_, 0, 1)[:, None]; Z.rug[j] += (0.82 - Z.rug[j]) * 0.5 * u; Z.h[j] -= 0.0005 * M_(0.58, 0.72, n2[j]) * (0.4 + n1[j]); Z.sale[j] -= 0.12          # arête d’attaque arrachée, plus claire ; éclats
            o = np.setdiff1d(k, j); io = ~i & (bas < 0.0085)                                    # une lamelle ouverte se voit aussi sur le flanc, jusqu’à huit millimètres de fond
            for f in lames:
                for q_, w_ in ((i, 1.0), (io, 0.85)): j_ = k[q_]; g = w_ * M_(0.0010, 0.0004, A.dist_ligne(Q[q_], f)[0]); Z.h[j_] -= 0.0026 * g; Z.occ[j_] *= 1 - 0.74 * g; Z.col[j_] *= (1 - 0.52 * g)[:, None]; Z.sale[j_] -= 1.5 * g
            pied = M_(0.35, 1.0, np.clip(cou(x[o]) - rr[o], 0, None) / creux); Z.sale[o] += 0.14 * M_(0.40, 0.70, n3[o]) + 0.26 * pied * M_(0.30, 0.60, n1[o]); Z.col[o] *= (0.88 + 0.16 * n1[o])[:, None]          # la terre reste au pied
    D.peinture = sculpter; xs = lambda rr: float(np.interp(rr, prof[::-1, 1], prof[::-1, 0]))
    for a in np.arange(0.02, 1.0, 1 / 8): D.nervure([pt(xs(u), u, a) for u in np.linspace(prof[2, 1] + 0.002, prof[2, 1] + 0.013, 4)], 0.0036, 0.0011)
    B = Maille(); bande(B, (2,), range(pas), 1.20); re1 = prof[2, 1]; rm = (re0 + re1) / 2; h_ = re1 - re0; T1, T2 = (A.ecrire(t, 96, 1.25, 0.10, (255, 255, 255), 0.9) for t in q['texte'])                       # le flanc, du bourrelet au talon : un demi-tour et son texte, tourné, jamais retourné
    def flanc(Z):
        rr, an = np.hypot(Z.P[:, 1], Z.P[:, 2]), np.arctan2(Z.P[:, 2], Z.P[:, 1]) % math.pi; M_ = A.marche; Z.h += 0.0012 * (np.exp(-((rr - re0 - 0.0035) / 0.0016) ** 2) + np.exp(-((rr - re1 + 0.0030) / 0.0014) ** 2)); g = np.exp(-((rr - prof[3, 1] - 0.0065) / 0.0013) ** 2); Z.h -= 0.0014 * g; Z.occ *= 1 - 0.45 * g; Z.col *= (1 - 0.35 * g)[:, None]; f = 0.0          # deux filets, et la gorge du talon
        for im, ce, hh in ((T1, 0.30, 0.50), (T2, 0.72, 0.32)):
            H_, L_ = im.shape[:2]; k = h_ * hh / H_; x = ((ce * math.pi - an) * rm / k + L_ / 2 - 0.5).astype(int); y = ((rm + h_ * hh / 2 - rr) / k - 0.5).astype(int); ok = (x >= 0) & (y >= 0) & (x < L_) & (y < H_); f = np.maximum(f, np.where(ok, im[np.clip(y, 0, H_ - 1), np.clip(x, 0, L_ - 1), 3] / 255.0, 0))
        u = an / math.pi; stri = (np.abs((an * rm / 0.0052) % 1 - 0.5) < 0.28) * M_(re0 + 0.008, re0 + 0.010, rr) * M_(re1 - 0.008, re1 - 0.010, rr) * np.minimum(M_(0.545, 0.550, u) + M_(0.055, 0.050, u), 1) * M_(0.985, 0.980, u) * M_(0.005, 0.010, u) * (np.abs(u - 0.72) > 0.155)
        b = A.fbm(Z.P, 9.0, 4, 21); Z.h += 0.0011 * f + 0.0006 * stri; Z.col += (Z.col * 1.32 - Z.col) * f[:, None]; Z.sale += 0.08 * f + 0.30 * M_(0.46, 0.68, b); Z.rug -= 0.08 * M_(0.52, 0.40, b)
    B.peinture = flanc; M = Maille(nom, 1.35); M.biseau = 0.0030; M.repete(D, [R((1, 0, 0), math.degrees(pa) * k) for k in range(pas)] + [R((1, 0, 0), math.degrees(pa) * (k + 0.5)) @ MIROIR for k in range(pas)])
    # l’usure n’est jamais la même d’un crampon à l’autre : chaque dessus rentre d’un millimètre au plus, tourne à peine, s’allonge ou se raccourcit d’un dixième ; le contour ne se répète pas
    n = len(D.v); P = np.array(M.v); rr = np.hypot(P[:, 1], P[:, 2]); al = np.random.default_rng(45); lot, car = {}, {}
    for f, c in zip(D.f, D.c):
        for i in f: car[i] = c
    for i in np.where(rr > cou(P[:, 0]) - 0.0005)[0]: lot.setdefault((int(i) // n, car[int(i) % n]), []).append(int(i))
    for k in lot.values(): u = al.uniform(0, 1) ** 2 * 0.0012; w_ = np.arctan2(P[k][:, 2], P[k][:, 1]); w0 = np.angle(np.exp(1j * w_).mean()); v = al.normal(0, 0.0009) / r + (al.uniform(-0.09, 0.05) * np.angle(np.exp(1j * (w_ - w0)))); c, s = np.cos(v), np.sin(v); X = P[k] * np.array((1, 1 - u / r, 1 - u / r)); P[k] = np.column_stack([X[:, 0], X[:, 1] * c - X[:, 2] * s, X[:, 1] * s + X[:, 2] * c])
    M.v = [tuple(map(float, p)) for p in P]; t, h2 = R((0, 1, 0), 180), R((1, 0, 0), 180); M.repete(B, [np.eye(4), h2, t, t @ h2]); return M


def loin_pneu(P, r, l, q):
    """pneu de loin de l’atelier, tourné pour que ses crampons tombent au même angle que de près ; carcasse rentrée aux épaules et crampons d’épaule ramenés à la largeur des vrais : le jeu s’en sert, rentré de 20 mm, pour l’ombre
    propre de la machine, et noircissait l’épaule là où il dépassait encore le pneu de près"""
    K = A.pneu_loin(P, r, l, F['jante'], q['creux'], q['pas']); K.cartes[1]['source'] = len(P.cartes) - 1; pa = 2 * math.pi / q['pas']
    def v(x, y, z):
        h, a, s = math.hypot(y, z), math.atan2(z, y) / pa, 0.0 if x > 0 else 0.5
        if abs(h - r + 0.58 * q['creux']) < 1e-6: return x * 0.80, y * 0.992, z * 0.992
        if abs(x) > 0.42 * l: c = round(a - s) + s; a = (c + (a - c) * 0.72) * pa; return x, h * math.cos(a), h * math.sin(a)
        return x, y, z
    K.v = [v(*p) for p in K.v]; return tourner(K, math.degrees(sum(q['epaules'][0][1]) / 2000 / r))


def jante_sport(d, l, face, nom, arriere=False, n=0, fen=8):
    """jante d’aluminium repoussé : rebord qui monte jusqu’au cordon du pneu (boulonné derrière, roulé devant), cuvette profonde, voile bombé percé de huit lumières rayonnées, quatre écrous dans leur bossage. Derrière, l’écrou
    crénelé de l’axe et sa goupille ; devant, un cache-poussière"""
    from scipy.interpolate import PchipInterpolator
    n = n or 32; r, b = d / 2, l / 2; M = Maille(nom, 1.25); th = math.pi / fen; rv, q0 = r - 0.0205, 0.0665; a0 = -180 / fen
    M.tour([(r + 0.0205, b + 0.0160), (r - 0.0050, b + 0.0172), (rv, face + 0.0065)] if arriere else [(r + 0.0225, b + 0.0138), (r + 0.0035, b + 0.0168), (rv, face + 0.0065)], n, 'alu_usine', VERS_X, vif=30 if arriere else 75, rep=fen, bande=True, a0=a0)
    if arriere: M.vis([app(VERS_X, ((r + 0.0056) * math.cos(a), (r + 0.0056) * math.sin(a), b + 0.0172)) for a in np.arange(16) * math.pi / 8 + 0.2], None, 0.0046, 'btr', (120, 119, 115)); M.rainure([app(VERS_X, ((r - 0.0012) * math.cos(a), (r - 0.0012) * math.sin(a), b + 0.0172)) for a in np.linspace(0, 2 * np.pi, 49)[:-1]], 0.0018, 0.0012, 0.7, True)
    M.tour([(rv + 0.001, face - 0.002), (r - 0.0120, -b + 0.014), (r + 0.0225, -b - 0.0138)], 20, 'alu_mat', VERS_X, vif=50, rep=4, bande=True, dens=0.72)                                # fût, côté frein
    h_ = PchipInterpolator([0, q0, (q0 + rv) / 2, rv - 0.008, rv], [face - 0.0010, face - 0.0010, face + 0.0036, face + 0.0056, face + 0.0060]); G = Galbe('xy', lambda x, y: h_(np.minimum(np.hypot(x, y), rv)))
    pol = lambda q, a: (q * math.cos(a), q * math.sin(a)); ri, re_ = q0 + 0.0090, rv - 0.0065; ai, ae = th * 0.50, th * 0.60
    f = trace([(*pol(ri, -ai), 0.0080), (*pol(re_, -ae), 0.0090), (*pol(re_, ae), 0.0090), (*pol(ri, ai), 0.0080)], 1); k = n // fen
    ex = [pol(rv, a) for a in np.linspace(-th, th, k + 1)] + [pol(q0, a) for a in np.linspace(th, -th, 3)]
    B = Maille(); B.decoupe(G, np.array(ex), 'alu_usine', trous=[f], pas=0, r=0.0, prof=0.0065, nus=lambda c: np.ones(len(c), bool)); M.repete(B, [VERS_X @ R((0, 0, 1), 360 / fen * i) for i in range(fen)])
    b_ = f + A._dehors(f) * 0.0032; M.nervure([app(VERS_X, (*q, h_(np.hypot(*q)))) for q in b_], 0.0056, 0.0016, True)                    # bord embouti des lumières
    f0 = face - 0.0010; M.rainure([app(VERS_X, (0.0905 * math.cos(a), 0.0905 * math.sin(a), face + 0.005)) for a in np.linspace(0, 2 * np.pi, 49)[:-1]], 0.0020, 0.0008, 0.25, True)
    if arriere:
        M.tour([(q0, f0), (0.0370, f0 + 0.0010), (0.0212, f0 - 0.0050)], 16, 'alu_usine', VERS_X, vif=20, a0=a0, mats=['alu_usine', 'acier'], bande=True)
        M.tour([(0.0225, f0 - 0.0040), (0.0225, f0 + 0.0160), (0.0105, f0 + 0.0172), (0, f0 + 0.0225)], 6, 'zingue', VERS_X, vif=25, mats=['zingue', 'zingue', 'acier'])
        for k in range(6): a = rad(60 * k + 30); M.rainure([app(VERS_X, (q * math.cos(a), q * math.sin(a), f0 + z)) for q, z in ((0.0105, 0.0171), (0.0200, 0.0162))], 0.0052, 0.0040, 0.85); M.rainure([app(VERS_X, (0.0195 * math.cos(a), 0.0195 * math.sin(a), f0 + z)) for z in (0.0162, 0.0095)], 0.0052, 0.0034, 0.85)          # ses créneaux
    else: M.tour([(q0, f0), (0.0345, f0 + 0.0008), (0.0325, f0 + 0.0090), (0, f0 + 0.0135)], 16, 'noir_lisse', VERS_X, vif=32, a0=a0, mats=['alu_usine', 'noir_lisse', 'noir_lisse'], bande=True); M.rainure([app(VERS_X, (0.0205 * math.cos(a), 0.0205 * math.sin(a), f0 + 0.0128)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.0024, 0.0012, 0.5, True)
    e = Maille(); e.tour([(0.0100, 0), (0.0100, 0.0135), (0, 0.0168)], 6, 'zingue', None, vif=25)
    if arriere: M.vis([app(VERS_X @ R((0, 0, 1), 90 * i + 45), (0.0525, 0, f0 + 0.0006)) for i in range(4)], (1, 0, 0), 0.0112, 'six', (166, 164, 158))          # au fond de la cuvette, à quinze centimètres du bord : peints
    else: M.repete(e, [VERS_X @ R((0, 0, 1), 90 * i + 45) @ T(0.0525, 0, f0 + 0.0003) for i in range(4)])
    clair = [i for i, q in enumerate(M.cartes) if q['mat'] == 'alu_usine']; ec_ = [app(VERS_X, (0.0525 * math.cos(rad(90 * i + 45)), 0.0525 * math.sin(rad(90 * i + 45)), f0))[1:] for i in range(4)]
    def usinage(Z):
        """traits du tour, concentriques : d’un anneau à l’autre leur brillant et leur ton changent à peine ; lèvre polie ; la terre ne tient qu’au fond de la cuvette et autour des écrous"""
        j = np.where(np.isin(Z.carte, clair))[0]; P = Z.P[j]; q = np.hypot(P[:, 1], P[:, 2]); s = q - 0.6 * P[:, 0]; an = np.arctan2(P[:, 2], P[:, 1]); u = lambda f, g: A.bruit(np.column_stack([s, 0.0008 * np.cos(an), 0.0008 * np.sin(an)]), f, g) - 0.5; t, t2 = u(330.0, 211), u(760.0, 213); b = A.fbm(P, 22.0, 3, 215); M_ = A.marche
        Z.h[j] += 0.00016 * t + 0.00006 * t2; Z.rug[j] += 0.20 * t + 0.10 * t2 + 0.10 * (b - 0.5); Z.col[j] *= (1 + 0.20 * t + 0.10 * t2)[:, None]; l_ = M_(r - 0.0090, r - 0.0050, q) * M_(b_l - 0.0070, b_l - 0.0030, P[:, 0]); Z.rug[j] += (0.15 - Z.rug[j]) * 0.75 * l_; Z.col[j] += (0.62 - Z.col[j]) * (0.35 * l_)[:, None]
        fo = M_(0.0170, 0.0020, np.abs(q - rv + 0.0030)) * M_(face + 0.024, face + 0.009, P[:, 0]); no_ = M_(0.0190, 0.0110, np.min([np.hypot(P[:, 1] - y_, P[:, 2] - z_) for y_, z_ in ec_], 0)) * (P[:, 0] < face + 0.010); Z.sale[j] += -1.4 + 2.2 * np.clip(np.maximum(fo * (0.35 + 0.9 * b), 0.8 * no_ * (0.3 + b)), 0, 1)
    b_l = b + 0.0172; M.peinture = usinage
    for i in range(4): a = rad(90 * i + 45); M.details.append(dict(genre='motif', m=VERS_X @ T(0.0525 * math.cos(a), 0.0525 * math.sin(a), f0), larg=0.034, haut=0.034, epais=0.004, f=lambda x, y: dict(h=-0.0014 * (np.hypot(x, y) < 0.0142), occ=np.where(np.hypot(x, y) < 0.0146, 0.55, 1.0))))
    return M


def jante_loin(J, d, l, face, fen=8):
    """de loin : la lèvre, la cuvette, le voile plein et le noir des lumières"""
    r, b = d / 2, l / 2; K = Maille('jante_loin'); K.tour([(r + 0.0200, b + 0.0140), (r - 0.0050, b + 0.0150), (r - 0.0205, face + 0.006), (0.034, face), (0, face + 0.010)], 10, 'alu_usine', VERS_X, vif=60)
    for i in range(0, fen, 2): a, w = 2 * math.pi * i / fen, 0.36; q = [app(VERS_X, (rr * math.cos(a + s * w * k), rr * math.sin(a + s * w * k), face + 0.0085)) for rr, k, s in ((0.076, 0.6, -1), (0.100, 1, -1), (0.100, 1, 1), (0.076, 0.6, 1))]; K.facette(q, (1, 0, 0), 'alu_mat')
    return A.de_loin(K, J)


# ===================================================================== trains
COL = V(0, 1.018, -0.272); DIR = A._n(COL - V(0, 0.352, -0.506))                               # colonne de direction : tête, axe
BB, BR, HB, HR = V(0.104, 0.292, 0), V(0.4500, 0.1720, 0), V(0.114, 0.452, 0), V(0.4385, 0.3500, 0)          # triangles avant : ancrage et rotule, bas puis haut (x, y)
KP = 0.4445                                                                                     # pivot de fusée, à hauteur d’essieu
HAV, BAV = V(0.146, 0.692, ZAV + 0.004), V(0.336, 0.256, ZAV + 0.004); HT = 0.050              # amortisseur avant : attache haute, basse ; portée du ressort
PIV, AXE = V(0, 0.336, 0.206), V(0, YAR, ZAR); HAR, BAR = V(0, 0.676, 0.262), V(0, 0.3370, 0.412)         # bras arrière : pivot, essieu ; son amortisseur
PIGNON = V(-0.1360, 0.352, 0.128); RC0, RC1 = 0.0300, 0.0860                                     # pignon de sortie, rayons primitifs du pignon et de la couronne


def spires(r, d, h, tours, n, mat, serre=2.4, meule=0.55):
    """ressort hélicoïdal de 0 à h : fil fermé à trois pans, un plat vers le dehors (une arête y ferait des crochets pointus), normales rondes : à un mètre il paraît rond. À chaque bout le dernier demi-tour pose sur sa coupelle, meulé : le fil s’y couche et s’amincit
    jusqu’au tiers. « serre » spires serrées en haut puis le pas courant (double raideur). Un seul long ruban d’atlas : l’ombre cuite suit vraiment le fil"""
    k = 3; M = Maille('ressort', 0.75); K = int(round(tours * n)); q = np.arange(K + 1) / n; te = q[-1]; b = meule; pas_ = np.interp(q, [0, b, b + 0.35, serre, serre + 0.6, te - b - 0.35, te - b, te], [0, 0, 0.60, 0.60, 1, 1, 0, 0]); z = np.concatenate([[0], np.cumsum((pas_[1:] + pas_[:-1]) / 2)]); z = d / 2 + (h - d) * z / z[-1]
    z += 0.70 * d * (np.clip(1 - (te - q) / b, 0, 1) - np.clip(1 - q / b, 0, 1)); w = q * 2 * np.pi; ca = M.carte(mat); rf = 0.59 * d; r += 0.15 * d; l = 2 * math.pi * rf / k
    ce = np.column_stack([r * np.cos(w), r * np.sin(w), z]); t = A._nn(np.gradient(ce, axis=0)); ra = np.column_stack([np.cos(w), np.sin(w), 0 * w]); up = A._nn(np.cross(ra, t)); up = up * np.sign(up[:, 2:3]); an = (np.arange(k + 1) + 0.5) * 2 * np.pi / k; N = ra[:, None] * np.cos(an)[None, :, None] + up[:, None] * np.sin(an)[None, :, None]
    V_ = ce[:, None] + N[:, :k] * rf; V_[..., 2] = np.clip(V_[..., 2], 0.0003, h - 0.0003); ids = [[M.som(p) for p in a] for a in V_]; s_ = A._long(ce)
    for i in range(K):
        for j in range(k):
            j2 = (j + 1) % k; q = np.array([V_[i, j], V_[i + 1, j], V_[i + 1, j2], V_[i, j2]]); nn = [N[i, j], N[i + 1, j], N[i + 1, j + 1], N[i, j + 1]]; e = A._n(np.cross(q[2] - q[0], q[3] - q[1])); pose_ = np.ptp(q[:, 2]) < 1e-5
            if pose_ and min(abs(q[0, 2]), abs(h - q[0, 2])) < 0.0005: continue                 # le plat meulé, contre sa coupelle : personne ne le voit
            M.face((ids[i][j], ids[i + 1][j], ids[i + 1][j2], ids[i][j2]), ca, ((s_[i], j * l), (s_[i + 1], j * l), (s_[i + 1], (j + 1) * l), (s_[i], (j + 1) * l)), nn if min(np.cross(q[b_] - q[a_], q[c_] - q[a_]) @ v for a_, b_, c_ in ((0, 1, 2), (0, 2, 3), (0, 1, 3), (1, 2, 3)) for v in nn) > 0 else [e] * 4)
    for i, sg in ((0, -1), (K, 1)): c = M.carte(mat); f = ids[i] if sg < 0 else ids[i][::-1]; M.face(f, c, ((0, 0), (l, 0), (l, l), (0, l))[:k], [t[i] * sg] * k)
    M.peinture = lambda Z: Z.sale.__iadd__(0.45 * A.marche(0.45, 0.95, Z.P[:, 2] / h)); return M


def combine(e, hp, at, haut, bas, tours, sur_h, piece_b, n=14):
    """un combiné ressort-amortisseur entre hp (caisse) et at (bras) : trois pièces, trois moules. Bonbonne anodisée bronze entre ses deux bouchons noirs, reliée au corps par son pontet ; coupelle du bas à collerette, où le ressort est logé"""
    L = float(np.linalg.norm(at - hp)); d = 0.0114; h = L - bas - haut; H = Maille('amorto_corps', 0.95); rc, ro = 0.0371, 0.0184; H.tour([(0.0145, -0.0165), (0.0145, 0.0165)], 8, 'acier_noir', R((1, 0, 0), -90)); H.tour([(0.0130, 0.010), (ro, 0.022), (ro, L * 0.555)], 8, 'corps_amorto', None, vif=35, bande=True); H.tour([(0.0180, haut - 0.0160), (rc, haut - 0.0152), (rc, haut - 0.0004)], 11, 'acier_noir', None, vif=35, bande=True)
    cer = lambda r_, z, n_=24: [(r_ * math.cos(a), r_ * math.sin(a), z) for a in np.linspace(0, 2 * np.pi, n_ + 1)[:-1]]; [H.rainure(cer(ro, haut + 0.004 + k * 0.0050), 0.0024, 0.0010, 0.45, True) for k in range(17)]; [H.rainure([(rc * math.cos(a), rc * math.sin(a), haut - q) for q in (0.0140, 0.0060)], 0.0050, 0.0024, 0.7) for a in np.arange(12) * math.pi / 6]          # filetage du corps, crans de l’écrou de précharge
    S = spires(0.0298, d, h, tours, n, 'ressort_clair'); axe = (0, 0, 1) if abs((at - hp)[0]) > 0.01 else (1, 0, 0); m = viser(hp, at, (0, 0, 1)); u = A._n(at - hp); a0, a1 = hp + u * haut, hp + u * (haut + h)
    yb = 0.0540; bo = H.tour([(0, haut - 0.0020), (0.0160, haut - 0.0008), (0.0160, haut + 0.1040), (0, haut + 0.1050)], 10, 'bonbonne', T(0, -yb, -0.004), vif=32); [H.rainure([app(T(0, -yb, -0.004), (0.0160 * math.cos(a), 0.0160 * math.sin(a), haut + q)) for a in np.linspace(0, 2 * np.pi, 19)[:-1]], 0.0020, 0.0010, 0.6, True) for q in (0.0155, 0.0905)]
    H.tube(lisse([(0, -0.0120, 0.0200), (0, -yb + 0.0150, haut - 0.0290), (0, -yb, haut - 0.0040)], 3), [0.0100, 0.0088, 0.0080, 0.0078], 5, 'corps_amorto')
    def bouchons(Z):
        """les deux bouchons noirs de la bonbonne, et leur filet de lumière"""
        q = np.hypot(Z.P[:, 0], Z.P[:, 1] + yb) < 0.0175; z = Z.P[:, 2] + 0.004 - haut; k = q & ((z < 0.0155) | (z > 0.0905)) & (z > -0.003); Z.col[k] = 0.012; Z.rug[k] = 0.40
    H.peinture = bouchons
    B = Maille('amorto_tige', 0.9); B.ao_min = 0.55; zb = L - bas; B.tour([(0.0145, -0.0165), (0.0145, 0.0165)], 8, 'acier_noir', T(0, 0, L) @ R((1, 0, 0), -90))
    B.tour([(0.0062, L * 0.38), (0.0062, zb - 0.0120), (0.0132, zb + 0.0002)], 6, 'acier_noir', None, vif=35, mats=['chrome', 'caoutchouc'], bande=True); B.tour([(0.0110, zb + 0.0002), (0.0388, zb - 0.0012), (0.0394, zb + 0.0056), (0.0110, zb + 0.0135)], 11, 'acier_noir', None, vif=35, bande=True); B.tour([(0.0128, zb + 0.0125), (0.0118, L - 0.0100)], 7, 'acier_noir', None, vif=35, bande=True)
    for M, n_ in ((H, 'corps'), (B, 'tige'), (S, 'ressort')): M.nom = 'amorto_%s_%s' % (n_, e)
    K = Maille('amorto_loin'); K.tube([(0, 0, 0.010), (0, 0, L * 0.555)], 0.0195, 3, 'corps_amorto'); K = A.de_loin(K, H); Q = Maille('ressort_loin'); [Q.tube([(0, 0, h * q - 0.008), (0, 0, h * q + 0.008)], 0.030, 3, 'ressort_clair') for q in (0.17, 0.50, 0.83)]; Q = A.de_loin(Q, S)
    f, p = (E.paire_piece, E.paire) if '*' in e else (E.piece, E.pose)
    f('amortoHaut_' + e, pivot=hp, axe=axe, bout=at, sur=piece_b); f('amortoBas_' + e, piece_b, pivot=at, axe=axe, bout=hp, sur='caisse'); f('ressort_' + e, 'amortoHaut_' + e, pivot=a0, axe=axe, bout=a1, sur='amortoBas_' + e, etire=True)
    p(H, 'amortoHaut_' + e, m, K); p(B, 'amortoBas_' + e, m, 0); p(S, 'ressort_' + e, m @ T(0, 0, haut), Q)


def roues():
    for e, i, x, y, z in (('av', 0, XAV, YAV, ZAV), ('ar', 1, XAR, YAR, ZAR)):
        q = ROUE[e]; r, l = F['r'][i], F['l'][i]; c = V(x, y, z)
        E.paire_piece('moyeu_%s*' % e, pivot=(KP, y, z) if e == 'av' else c, axe=V(HR[0] - BR[0], HR[1] - BR[1], 0) if e == 'av' else (0, 1, 0)); E.paire_piece('roue_%s*' % e, 'moyeu_%s*' % e, pivot=c, axe=(1, 0, 0))
        P = pneu_sport(r, l, F['jante'], q, 'pneu_' + e); J = jante_sport(F['jante'], q['lj'], q['face'], 'jante_' + e, e == 'ar'); K = jante_loin(J, F['jante'], q['lj'], q['face'])
        if e == 'av': xd = q['disque']; A.disque(J, xd, 0.082, 0.0038, 0.046, 18); percages(J, VERS_X @ T(0, 0, xd), 0.082, 0.046, 0.0038, 18); J.tour([(0.049, xd + 0.0018), (0.034, q['face'] - 0.004)], 8, 'acier_noir', VERS_X, vif=30, bande=True)
        else: J.tour([(0.0163, -0.1760), (0.0270, -0.1745), (0.0300, -0.0500), (0.0600, 0.0080), (0.0600, 0.0270)], 10, 'alu_mat', VERS_X, vif=32, bande=True); J.tour([(0.0163, -0.1970), (0.0215, -0.1960), (0.0215, -0.1750)], 6, 'zingue', VERS_X, vif=25, bande=True)                                 # moyeu arrière, fermé sur l’axe, et son contre-écrou
        E.paire_pneu(P, 'roue_%s*' % e, T(*c), loin_pneu(P, r, l, q)); E.paire(J, 'roue_%s*' % e, T(*c), K)


def demi_etriers(M, m, sg, ep=0.0040, mat='noir_satin', l=1.0):
    """étrier flottant à cheval sur le disque (repère m : x l’axe de la roue, 0 dans le plan du disque, y vers le dehors du disque ; sg : côté du piston) : deux demi-corps écartés de 8 mm, leur pont au-dessus de la piste,
    le bossage du piston et les deux colonnettes ; ses plaquettes ne se voient de nulle part"""
    c = trace([(-0.034, -0.020, 0.006), (0.034, -0.020, 0.006), (0.0365, 0.0110), (0.0215, 0.0240), (-0.0215, 0.0240), (-0.0365, 0.0110)], 1) * (l, 1); w = lambda s: m @ repere(V(s * (ep / 2 + 0.0040), 0, 0), (0, 0, -s), (0, 1, 0))
    M.extrude(c * (-1, 1), 0.0230, w(sg), mat, ch=0.0040, vif=60); M.extrude(c, 0.0110, w(-sg), mat, vif=60); M.boite((0.016 + ep, 0.0080, 0.044 * l), m @ T(0, 0.0190, 0), mat, sans='xX')
    p = w(sg) @ T(0, -0.002, 0.0230); [f_([app(p, (q * math.cos(a), q * math.sin(a), 0)) for a in np.linspace(0, 2 * np.pi, 21)[:-1]], *l_, True) for f_, q, l_ in ((M.nervure, 0.0128, (0.0060, 0.0024)), (M.rainure, 0.0088, (0.0020, 0.0014, 0.6)))]; M.vis([app(w(sg), (s * 0.0268 * l, 0.004, 0.0230)) for s in (-1, 1)], None, 0.0050, 'btr'); return w(sg)


def fusee():
    """porte-moyeu forgé entre les deux rotules, face plate au dedans, soufflets et écrous crénelés ; étrier de frein, bras de direction droit"""
    M = Maille('fusee', 1.0); z = ZAV; xd = XAV + ROUE['av']['disque']; k = KP; S = []
    for y, x, lx, lz in ((0.1890, BR[0] + 0.001, 0.042, 0.038), (0.2360, k + 0.0170, 0.027, 0.055), (0.2960, k + 0.0165, 0.026, 0.053), (0.3340, HR[0] + 0.002, 0.042, 0.036)): a, b = lx / 2, lz / 2; S.append([(x + p, y, z + q) for p, q in ((-a, -b), (a * 0.35, -b), (a, -b * 0.55), (a, b * 0.55), (a * 0.35, b), (-a, b))])
    M.anneaux(S, 'alu_mat', vif=62, bouts='df')
    M.tour([(0.0240, 0.0060), (0.0240, xd - k - 0.0110)], 7, 'alu_mat', T(k + 0.004, YAV, z) @ VERS_X, bande=True); M.vis((k + 0.0034, YAV, z), (-1, 0, 0), 0.0135, 'six', TETE)
    m = T(xd, YAV, z) @ R((1, 0, 0), -34) @ T(0, 0.0665, 0); w = demi_etriers(M, m, -1); M.boite((0.014, 0.030, 0.052), m @ T(-0.018, -0.030, 0), 'alu_mat', effile=(1, 0.8), sans='z')
    M.tube(lisse([HR + V(-0.030, 0.021, z + 0.010), HR + V(-0.036, 0.030, z - 0.010), HR + V(-0.030, 0.026, z - 0.044), app(m, (-0.0270, 0.034, 0.004)), app(m, (-0.0180, 0.020, 0.004))], 4), 0.0046, 3, 'caoutchouc')                              # flexible de frein, de la rotule à l’étrier
    a, b = V(k + 0.0140, YAV - 0.002, z + 0.020), TIR[1] - V(0, 0.0170, 0); M.tube([a, a + (b - a) * 0.45, b], [0.0150, 0.0115, 0.0100], 5, 'alu_mat', plat=0.62); M.tour([(0, -0.0064), (0.0138, -0.0060), (0.0138, 0.0060)], 6, 'alu_mat', viser(b, b + V(0, 1, 0)), vif=30); M.vis(b - V(0, 0.0064, 0), (0, -1, 0), 0.0080, 'six', TETE); return M


TIR = (V(0.030, 0.404, -0.4120), V(0.3980, 0.2980, -0.5400))                                    # biellettes : derrière le pied de la colonne et les montants, au bras de fusée


def bras_tri(av, ar, ro, rt, fleche, palier, sg, patte=None, nom='triangle', larg=0.019):
    """bras triangulé de l’atelier, sans ses faces cachées : deux tubes cintrés, deux paliers, gousset du nez, chape de l’amortisseur ; coupelle de rotule fermée d’un côté (sg = −1 : dessous), d’où sort le pivot de l’autre"""
    mat = 'acier_noir'; av, ar, ro = (np.asarray(q, float) for q in (av, ar, ro)); M = Maille(nom, 0.9); axe = A._n(ar - av); hors = A._n((ro - (av + ar) / 2) * (1, 0, 1)); up = V(0, 1, 0); ligne = []
    for p, s in ((av, -1), (ar, 1)):
        fi = ro + axe * s * 0.015 - hors * 0.020; c = [p + hors * palier * 0.2, p + (fi - p) * 0.33 + up * fleche, p + (fi - p) * 0.70 + up * fleche * 0.86, fi]; ligne.append(lisse(c, 40)); M.tube(lisse(c, 3), rt, 6, mat); M.tour([(rt * 1.42, -palier / 2 - 0.0025), (rt * 1.42, palier / 2 + 0.0025)], 7, mat, viser(p, p + axe), vif=30, bande=True)
        M.cordon(np.array([c[0] + (up * math.cos(a) + axe * math.sin(a)) * rt for a in np.linspace(0, 2 * np.pi, 9)[:-1]]) + hors * 0.008, 0.006)
    g = [l[31] for l in ligne]; q = np.array([g[0], ro - hors * 0.010 - axe * 0.014, ro - hors * 0.010 + axe * 0.014, g[1]]); no = A._n(np.cross(q[1] - q[0], q[3] - q[0])); no = no if no[1] > 0 else -no
    for s in (1, -1): c = M.carte(mat, 1.0, True); i = [M.som(p + no * s * 0.003) for p in q]; M.face(i if np.cross(q[1] - q[0], q[2] - q[0]) @ no * s > 0 else i[::-1], c)
    c = [(0, -0.0218), (0.0194, -0.0202), (0.0198, 0.0112), (0.0106, 0.0205)]; M.tour(c if sg < 0 else [(a, -z) for a, z in c[::-1]], 8, mat, T(*ro) @ R((1, 0, 0), -90), vif=32, bande=True, mats=[mat] * 2 + ['caoutchouc'] if sg < 0 else ['caoutchouc'] + [mat] * 2)
    if patte is not None:
        p = np.asarray(patte, float); k = [int(np.abs(l[:, 0] - p[0]).argmin()) for l in ligne]; a, b = ligne[0][k[0]], ligne[1][k[1]]; M.tube([a, b], rt * 0.85, 5, mat); t = np.clip((p[2] - a[2]) / (b[2] - a[2]), 0, 1); base = a + (b - a) * t - up * rt * 0.5; h = float(np.linalg.norm(p - base))
        for s in (-1, 1): M.boite((0.036, 0.004, h + 0.016), viser(base + (0, 0, s * larg), p + (0, 0, s * larg), (0, 0, 1)) @ T(0, 0, (h + 0.016) / 2), mat, effile=(0.7, 1), sans='z'); M.vis(p + (0, 0, s * (larg + 0.0021)), (0, 0, s), 0.0088, 'six', (96, 95, 92))
    return M


def trains():
    z = ZAV; ro, rh = BR + (0, 0, z), HR + (0, 0, z)
    E.paire_piece('triBas_av*', pivot=BB + (0, 0, z), axe=(0, 0, 1), bout=ro, sur='moyeu_av*'); E.paire_piece('triHaut_av*', pivot=HB + (0, 0, z), axe=(0, 0, 1), bout=rh, sur='moyeu_av*')
    mb = M = bras_tri(BB + (0, 0, z - 0.128), BB + (0, 0, z + 0.120), ro, 0.0128, 0.022, 0.044, -1, BAV, 'triBas'); E.paire(M, 'triBas_av*', loin=fils(M, 0.0150, 'acier_noir', *[[BB + (0, 0, z + q), (BB + ro + (0, 0, z + q)) / 2 + (0, 0.020, 0), ro] for q in (-0.128, 0.120)]))
    mh = M = bras_tri(HB + (0, 0, z - 0.105), HB + (0, 0, z + 0.098), rh, 0.0105, 0.004, 0.036, 1, None, 'triHaut'); E.paire(M, 'triHaut_av*', loin=fils(M, 0.0125, 'acier_noir', *[[HB + (0, 0, z + q), rh] for q in (-0.105, 0.098)]))
    for M, p in ((mb, ro), (mh, rh)): M.rainure([p + (0.0198 * math.cos(a), (0.0050 if p is ro else -0.0050), 0.0198 * math.sin(a)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.0022, 0.0014, 0.6, True)          # coupelles de rotule
    M = Maille('durite_av', 0.8); M.tube([V(0.1070, 0.4690, z + 0.085), V(0.1200, 0.4850, z + 0.076), V(0.1560, 0.4845, z + 0.064), V(0.2220, 0.4480, z + 0.053), rh + V(-0.090, 0.026, 0.034), rh + V(-0.030, 0.021, 0.010)], 0.0042, 4, 'caoutchouc'); E.paire(M, 'triHaut_av*')
    combine('av*', HAV, BAV, HT, 0.098, 9.2, 'caisse', 'triBas_av*'); E.paire(fusee(), 'moyeu_av*')
    E.piece('guidon', pivot=COL, axe=DIR); a, b = TIR; E.paire_piece('biellette_av*', 'guidon', pivot=a, axe=(0, 1, 0), bout=b, sur='moyeu_av*', etire=True); M = A.biellette(a, b, 0.0070, 'alu_mat'); E.paire(M, 'biellette_av*', loin=fils(M, 0.0085, 'alu_mat', [a, b])); E.meta['cinematique'] = {'av': A.cinematique(E, 'av')}



# ===================================================================== pont arrière : bras oscillant, essieu, chaîne, disque
def bras_arriere():
    """bras d’aluminium corroyé : deux poutres galbées, un pontet pour l’amortisseur, le porte-roulements ; l’axe d’acier d’une roue à l’autre"""
    E.piece('brasAr', pivot=PIV, axe=(1, 0, 0), bout=AXE, sur='moyeu_arD', etire=True); M = Maille('bras', 0.9)
    st = [((0.084, 0.336, 0.206), 0.030, 0.056), ((0.087, 0.332, 0.262), 0.032, 0.080), ((0.085, 0.311, 0.395), 0.032, 0.086), ((0.074, 0.279, 0.520), 0.032, 0.068), ((0.062, 0.249, 0.612), 0.030, 0.088)]
    P = np.array([q[0] for q in st], float); t = A._nn(np.gradient(P, axis=0)); B = []
    for (p, w, h), d in zip(st, t): x = A._n(V(1, 0, 0) - d * d[0]); y = np.cross(d, x); y = y if y[1] > 0 else -y; B.append([V(*p) + x * a + y * b for a, b in trace([(-w / 2, -h / 2, 0.011), (w / 2, -h / 2, 0.011), (w / 2, h / 2, 0.011), (-w / 2, h / 2, 0.011)], 1)])
    Q = Maille(); Q.anneaux(B, 'alu_bras', vif=62); Q.tour([(0.0325, -0.0175), (0.0325, 0.0175), (0, 0.0188)], 9, 'alu_bras', T(0.084, *PIV[1:]) @ VERS_X, vif=30, bande=True); Q.rainure([app(T(0.084, *PIV[1:]) @ VERS_X, (0.0205 * math.cos(a), 0.0205 * math.sin(a), 0.0182)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.0064, 0.0020, 0.8, True)
    Q.rainure([V(0.1035, 0.334, 0.285), V(0.1015, 0.312, 0.395), V(0.0905, 0.284, 0.505)], 0.034, 0.0045, 0.30); M.ajoute(Q); M.symetrie()                                  # évidement de fonderie le long de la poutre
    M.boite((0.142, 0.046, 0.060), T(0, 0.316, 0.300) @ R((1, 0, 0), 9), 'alu_bras', sans='xX', effile=(1, 0.85)); M.boite((0.150, 0.036, 0.052), T(0, 0.302, 0.428) @ R((1, 0, 0), 12), 'alu_bras', sans='xX')
    for sg in (-1, 1): M.boite((0.007, 0.052, 0.046), T(sg * 0.0220, 0.328, 0.414) @ R((1, 0, 0), 12), 'alu_bras', effile=(1, 0.7), sans='y')
    M.tour([(0, -0.034), (0.0095, -0.033), (0.0095, 0.033), (0, 0.034)], 6, 'zingue', T(*BAR) @ VERS_X, vif=30)
    M.tour([(0.0500, -0.082), (0.0500, -0.046), (0.0430, -0.036), (0.0430, 0.036), (0.0500, 0.046), (0.0500, 0.082)], 12, 'alu_bras', T(*AXE) @ VERS_X, vif=30, bande=True)       # porte-roulements, excentrique de tension
    for x in (-0.063, 0.063): M.vis([(x, YAR + 0.050 * math.cos(rad(a)), ZAR + 0.050 * math.sin(rad(a))) for a in (28, 152, 208, 332)], None, 0.0055, 'btr'); M.rainure([(x * 1.0, YAR + 0.050 * math.cos(q), ZAR + 0.050 * math.sin(q)) for q in np.linspace(0, 2 * np.pi, 33)[:-1]], 0.0026, 0.0016, 0.7, True)
    A_ = Maille(); A_.tour([(0.0165, 0.078), (0.0165, 0.335)], 11, 'acier', VERS_X); M.repete(A_, [T(*AXE), T(*AXE) @ R((0, 1, 0), 180)])
    m = T(0.137, YAR, ZAR) @ R((1, 0, 0), -52) @ T(0, 0.0720, 0); demi_etriers(M, m, 1, 0.0042, l=1.08); bec = app(m, (0.012, 0.022, -0.012)), app(m, (0.010, 0.050, -0.020)); M.extrude(trace([(-0.030, 0.012, 0.008), (0.030, 0.012, 0.008), (0.024, -0.040, 0.012), (-0.024, -0.040, 0.012)], 1), 0.0070, m @ repere(V(-0.0070, 0, 0), (0, 0, 1), (0, 1, 0)), 'alu_mat', faces='Z', vif=50)
    M.boite((0.056, 0.022, 0.044), m @ T(-0.0420, -0.0320, 0), 'alu_bras', sans='xX')                                                                    # étrier, sa chape vissée, sa patte sur le porte-roulements
    G = Galbe('xz', lambda x, z: 0.1870 + 1.5 * np.clip(0.600 - z, 0, None) ** 1.5 + 1.5 * np.clip(z - 0.650, 0, None) ** 1.4, sens=-1); c = trace([(0, 0.548), (0.052, 0.548, 0.012), (0.116, 0.580, 0.014), (0.116, 0.664, 0.018), (0, 0.690)], 1); M_ = Maille(); M_.decoupe(G, c, 'plaque_noire', pas=0.0, r=0.0, prof=0.0045, axe=True)
    M_.symetrie(); M.ajoute(M_, T(0, -0.036, 0)); [M.boite((0.026, 0.0470, 0.0045), T(sg * 0.060, 0.1745, 0.622), 'acier_noir', sans='yY') for sg in (-1, 1)]; M.vis([(sg * 0.040, 0.1500, z) for sg in (-1, 1) for z in (0.62, 0.67)], (0, -1, 0), 0.006, 'btr'); K = Maille('bras_loin')
    for sg in (-1, 1): K.anneaux([[(sg * (x + a * 0.015), y + b * h / 2, z) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for (x, y, z), w, h in (st[0], st[2], st[4])], 'alu_bras', vif=62)
    K.boite((0.142, 0.046, 0.150), T(0, 0.309, 0.360) @ R((1, 0, 0), 11), 'alu_bras', sans='xXzZ'); K.tour([(0.0480, -0.082), (0.0480, 0.082)], 6, 'alu_bras', T(*AXE) @ VERS_X); K.tube([AXE - V(0.300, 0, 0), AXE + V(0.300, 0, 0)], 0.0180, 3, 'acier'); E.pose(M, 'brasAr', loin=A.de_loin(K, M))
    M = Maille('durite_ar', 0.8); M.tube(lisse([(0.074, 0.372, 0.215), (0.112, 0.366, 0.300), (0.118, 0.350, 0.420), bec[1], bec[0]], 10), 0.0042, 5, 'caoutchouc'); E.pose(M, 'brasAr')
    # couronne et disque : ils tournent avec les roues
    M = Maille('couronne', 1.1); m = T(PIGNON[0], YAR, ZAR) @ VERS_X; M.tour([(0.034, -0.0028), (RC1 - 0.0010, -0.0028), (RC1 + 0.0010, 0.0028), (0.034, 0.0028)], 20, 'acier', m, vif=30, rep=4, bande=False); [M.motif(m @ T(0, 0, sg * 0.0028) @ (np.eye(4) if sg > 0 else R((1, 0, 0), 180)), 2 * RC1, 2 * RC1, lumieres, 0.0016) for sg in (-1, 1)]; M.tour([(0.0165, -0.014), (0.050, -0.0125), (0.050, -0.003)], 9, 'alu_anodise', m, vif=30); M.tour([(0.050, 0.003), (0.030, 0.0120), (0.030, 0.044), (0.0480, -0.0812 - PIGNON[0])], 9, 'alu_anodise', m, vif=30, bande=True)                  # leurs moyeux coiffent le porte-roulements : joints à lèvre
    for sg in (-1, 1):
        M.motif(m @ T(0, 0, sg * 0.0028) @ (np.eye(4) if sg > 0 else R((1, 0, 0), 180)), 0.176, 0.176, lambda a, b: dict(h=-0.0026 * ((np.abs((np.arctan2(b, a) / (2 * np.pi) * 40) % 1 - 0.5) < 0.24) & (np.hypot(a, b) > RC1 - 0.0052)), col=(12, 12, 12), op=((np.abs((np.arctan2(b, a) / (2 * np.pi) * 40) % 1 - 0.5) < 0.24) & (np.hypot(a, b) > RC1 - 0.0052)) * 0.95 + ((np.abs((np.arctan2(b, a) / (2 * np.pi) * 8) % 1 - 0.5) < 0.30) & (np.abs(np.hypot(a, b) - 0.0655) < 0.0065)) * 0.92), 0.004)      # dents et ajours, peints
    E.pose(M, 'roue_arG')
    M = Maille('disque_ar', 1.0); A.disque(M, 0.1370, 0.0880, 0.0042, 0.046, 20); percages(M, VERS_X @ T(0, 0, 0.1370), 0.0880, 0.046, 0.0042, 20); M.tour([(0.0480, 0.0812), (0.034, 0.090), (0.052, 0.1335), (0.052, 0.1405), (0.030, 0.1425), (0.030, 0.170), (0.0165, 0.172)], 10, 'alu_anodise', VERS_X, vif=30, bande=True); E.pose(M, 'roue_arD', T(0, YAR, ZAR))
    # chaîne : tendue du pignon à la couronne, elle garde ses deux bouts dans toutes les poses
    E.piece('chaine', pivot=PIGNON, axe=(1, 0, 0), bout=(PIGNON[0], YAR, ZAR), sur='brasAr', etire=True); a, b = PIGNON[1:], V(YAR, ZAR); d = b - a; D = np.linalg.norm(d); u = d / D; w = V(u[1], -u[0]); w = w if w[0] > 0 else -w; s_ = math.asin((RC1 - RC0) / D); c = []
    for ce, r, a0, a1, n in ((a, RC0, math.pi / 2 + s_, 1.5 * math.pi - s_, 4), (b, RC1, -math.pi / 2 - s_, math.pi / 2 + s_, 8)):
        for q in np.linspace(a0, a1, n + 1): c.append(ce + (u * math.cos(q) + w * math.sin(q)) * r)
    c = np.array(c); ha, ba = (c[-1] + c[0]) / 2 + (-0.0035, 0), (c[4] + c[5]) / 2 + (-0.0050, 0); c = np.vstack([c[:5], ba, c[5:], ha, c[:1]]); P = np.column_stack([np.full(len(c), PIGNON[0]), c]); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); M = Maille('chaine', 1.3); M.tube(P, 0.0088, 4, 'chaine', haut=(1, 0, 0), a0=45)
    def maillons(Z):
        """de côté : une plaque claire au-dehors, une plaque sombre au-dedans, en huit, un axe rond et brillant à chaque bout, du noir autour ; de dessus : les rouleaux, le vide noir entre eux, la tranche des plaques sur les bords. Graisse et poussière"""
        d_, i, h_ = np.full(len(Z.P), 9.0), np.zeros(len(Z.P)), np.zeros(len(Z.P))
        for q in range(len(P) - 1): e = P[q + 1] - P[q]; l = e @ e; v = np.clip(((Z.P - P[q]) @ e) / l, 0, 1); w_ = Z.P - P[q] - v[:, None] * e; g = np.linalg.norm(w_, axis=1); o = g < d_; d_[o] = g[o]; i[o] = (L[q] + v[o] * math.sqrt(l)); h_[o] = np.linalg.norm(w_[o, 1:], axis=1)
        n = round(L[-1] / 0.01588 / 2) * 2; s = i / L[-1] * n; f = s % 1; ext = (np.floor(s) % 2) < 0.5; cote = np.abs(Z.N[:, 0]) > 0.6; e = np.minimum(f, 1 - f) * 0.01588; g_ = A.lin(np.array(((152, 147, 137), (60, 55, 49), (196, 192, 182), (9, 9, 9), (112, 106, 96))) / 255.0); M_ = A.marche; b = A.fbm(Z.P, 70.0, 3, 231)
        demi_ = 0.0038 + 0.0022 * np.abs(np.cos(np.pi * f)) ** 1.5; pl = M_(0.0006, -0.0002, h_ - demi_); ax = M_(0.0027, 0.0021, np.hypot(e, h_)); c = g_[3] + (np.where(ext[:, None], g_[0], g_[1]) - g_[3]) * pl[:, None]; c += (g_[2] - c) * ax[:, None]; ro_ = M_(0.0046, 0.0036, e) * M_(0.0046, 0.0040, np.abs(Z.P[:, 0] - PIGNON[0])); tr = M_(0.0044, 0.0050, np.abs(Z.P[:, 0] - PIGNON[0])); t_ = g_[3] + (g_[4] - g_[3]) * ro_[:, None]; t_ += (np.where(ext[:, None], g_[0], g_[1]) * 0.8 - t_) * tr[:, None]
        gr = (0.72 + 0.50 * b)[:, None]; Z.col[:] = np.where(cote[:, None], c, t_) * gr; Z.h += np.where(cote, (np.where(ext, 0.0012, 0.0) * pl - 0.0016 * (1 - pl) + 0.0009 * ax), np.where(tr > 0.5, 0.0, 0.0022 * ro_ * np.sqrt(np.clip(1 - (e / 0.0046) ** 2, 0, 1)) - 0.0022)); Z.rug += np.where(cote, -0.08 * ax, 0.0) + 0.20 * (b - 0.4); Z.occ *= np.where(cote, 0.55 + 0.45 * pl, 0.40 + 0.60 * np.maximum(ro_, tr)); Z.sale += -0.5 + 0.6 * b
    M.peinture = maillons; E.pose(M, 'chaine')
    combine('ar', HAR, BAR, 0.046, 0.086, 7.7, 'caisse', 'brasAr')


# ===================================================================== cadre
def cadre():
    """berceau double de tubes ronds, tours d’amortisseurs, boucle arrière ; platines de bras découpées, goussets, cordons"""
    M = Maille('berceau', 0.6); c = 'cadre'
    M.tube(coude([(0.068, 0.352, -0.848), (0.078, 0.2885, -0.775), (0.080, 0.2870, -0.500), (0.108, 0.2730, -0.300), (0.108, 0.2680, 0.070), (0.108, 0.3000, 0.168)], (0, 0.05, 0.08, 0.08, 0.06, 0), 1), 0.0140, 6, c, bouts='d')
    M.tube(np.vstack([coude([(0.120, 0.7180, -0.716), (0.119, 0.7180, -0.540), (0.103, 0.7560, -0.350), (0.099, 0.7690, -0.100), (0.100, 0.7370, 0.0175)], (0, 0.08, 0.10, 0.12, 0), 1)[:-1], coude([(0.100, 0.7370, 0.0175), (0.101, 0.7050, 0.135), (0.108, 0.5450, 0.222), (0.108, 0.3600, 0.206)], (0, 0.09, 0.08, 0), 2)[1:]]), 0.0140, 6, c, bouts='d'); M.boite((0.0052, 0.0250, 0.0560), T(0.1200, 0.7175, -0.7340), c, sans=''); M.vis(V(0.1227, 0.7175, -0.7500), (1, 0, 0), 0.0068, 'six', TETE)          # leur bout d’avant : une patte soudée, vissée au support des optiques
    M.tube([(0.1045, 0.7540, -0.3280), (0.1080, 0.5000, -0.3320), (0.1080, 0.2760, -0.2780)], 0.0135, 6, c); M.tube([(0.0790, 0.2890, -0.7560), (0.0900, 0.4520, -0.7440), (0.1180, 0.7120, -0.6900)], 0.0120, 6, c); M.tube([(0.0800, 0.2880, -0.5240), (0.0920, 0.4520, -0.5340), (0.1170, 0.7120, -0.5680)], 0.0120, 6, c)
    M.tube(coude([(0.0985, 0.7560, -0.020), (0.0970, 0.7480, 0.200), (0.0930, 0.7690, 0.6860), (0, 0.7690, 0.6960)], (0, 0.2, 0.03, 0), 1), 0.0110, 5, c); M.tube([(0.1080, 0.4900, 0.2170), (0.0960, 0.7560, 0.4560)], 0.0110, 6, c)
    for p, n, r in ((V(0.1048, 0.7400, -0.3283), (0, -1, 0), 0.0143), (V(0.1080, 0.2905, -0.2820), (0, 1, -0.24), 0.0143), (V(0.0795, 0.3040, -0.7550), (0, 1, 0.1), 0.0128), (V(0.0805, 0.3030, -0.5250), (0, 1, -0.05), 0.0128), (V(0.1078, 0.4960, 0.2220), (0, 0.72, 0.68), 0.0118), (V(0.0965, 0.7440, 0.4450), (0, -0.72, -0.68), 0.0118), (V(0.0985, 0.7535, -0.004), (0, 0, 1), 0.0118)): soudure(M, p, n, r)
    gousset(M, [(0.1050, 0.7480, -0.316), (0.1052, 0.7000, -0.318), (0.1005, 0.7580, -0.262)]); gousset(M, [(0.119, 0.7120, -0.5600), (0.1105, 0.6400, -0.5560), (0.1120, 0.7300, -0.4950)])
    E.paire(M, loin=fils(M, 0.0145, c, [(0.069, 0.346, -0.846), (0.080, 0.287, -0.745), (0.108, 0.271, -0.300), (0.108, 0.268, 0.080), (0.108, 0.302, 0.168)], [(0.118, 0.712, -0.690), (0.079, 0.292, -0.756)], [(0.117, 0.712, -0.568), (0.080, 0.290, -0.524)],
                         [(0.1045, 0.754, -0.328), (0.108, 0.276, -0.278)], [(0.101, 0.705, 0.135), (0.108, 0.545, 0.222), (0.108, 0.360, 0.206)], [(0.108, 0.490, 0.217), (0.096, 0.756, 0.456)]))
    M = Maille('platines', 0.8); p = trace([(0.150, 0.262, 0.012), (0.226, 0.276, 0.02), (0.250, 0.345, 0.02), (0.232, 0.425, 0.015), (0.196, 0.430, 0.015), (0.176, 0.345, 0.03), (0.146, 0.300, 0.012)], 1); m = repere(V(0.1035, 0, 0), (0, 0, -1), (0, 1, 0)); M.extrude(p * (-1, 1), 0.0090, m, 'alu_mat', faces='Z')     # platine de bras
    M.repete(tete_vis(0.0165, 0.0085), [T(0.1125, *PIV[1:]) @ VERS_X]); M.vis([(0.1125, 0.283, 0.190), (0.1125, 0.408, 0.214)], (1, 0, 0), 0.0055, 'btr')
    for y, x, zs in ((BB[1], 0.0925, (-0.128, 0.120)), (HB[1], 0.1025, (-0.105, 0.098))):                                                              # chapes des triangles
        for dz in zs:
            w = 0.0275 if y < 0.4 else 0.0235; h = 0.0205 if y < 0.4 else 0.0180; M.nappe(Nappe([[(x1, q, ZAV + dz + s_ * w) for x1, s_ in ((x + 0.034, -1), (x, -1), (x, 1), (x + 0.034, 1))] for q in (y - h, y + (h if y > 0.4 or dz < 0 else 0.010))], (), (1, 2)), 1, 1, 'acier_noir', bords='df', r=0, prof=0.0045)
            for s_ in (-1, 1):                                                                   # têtes de l’axe : modelées là où elles se montrent, devant ; peintes ailleurs
                p_ = V(BB[0] if y < 0.4 else HB[0], y, ZAV + dz + s_ * (w + 0.0004))
                if s_ < 0 and dz < 0: M.repete(tete_vis(0.0085, 0.0065), [viser(p_, p_ + V(0, 0, s_))])
                else: M.vis(p_, (0, 0, s_), 0.0085, 'six', (96, 95, 92))
    y = HAV[1]; ch = trace([(0.108, y - 0.026), (0.112, y + 0.030), (0.140, y + 0.026), (HAV[0] + 0.017, y + 0.006), (HAV[0] + 0.013, y - 0.016), (HAV[0] - 0.012, y - 0.020)], 1)
    for zz in (-1, 1): M.extrude(ch, 0.0040, T(0, 0, HAV[2] + zz * 0.0200 - 0.002), 'acier_noir', faces='Zz'); M.vis(HAV + V(0, 0, zz * 0.0221), (0, 0, zz), 0.0090, 'six', TETE)
    E.paire(M, loin=0.3)
    M = Maille('traverses', 0.6); tr = lambda x, y, z, r=0.0120, n=6: M.tube([(-x, y, z), (x, y, z)], r, n, c)
    tr(0.078, 0.2885, -0.775); tr(0.080, 0.2870, -0.500); tr(0.118, 0.7170, HAV[2]); tr(0.108, 0.2690, 0.050); tr(0.101, HAR[1] + 0.024, HAR[2] - 0.004, 0.0135); tr(0.103, *PIV[1:], 0.0150, 8); tr(0.102, 0.7560, -0.335)
    for sg in (-1, 1): M.boite((0.006, 0.050, 0.044), T(sg * 0.0220, HAR[1] + 0.004, HAR[2]), c, effile=(1, 0.8), sans='')
    M.tour([(0, -0.032), (0.0095, -0.031), (0.0095, 0.031), (0, 0.032)], 6, 'zingue', T(*HAR) @ VERS_X, vif=30)
    h = COL - DIR * 0.262; M.boite((0.058, 0.050, 0.030), viser(h - DIR * 0.015, h + DIR, (0, 0, -1)) @ T(0, 0, 0.015), 'alu', ch=0.008); h = COL - DIR * 0.694; M.boite((0.110, 0.060, 0.010), viser(h, h + DIR, (0, 0, -1)), 'acier_noir', ch=0.010); E.pose(M, loin=0)            # paliers de colonne
    # sabots d’aluminium sous le berceau et sous le nez
    G = Galbe('xz', lambda x, z: 0.2530 + 0.0165 * A.marche(-0.30, -0.50, z) + 0.62 * np.clip(-0.775 - z, 0, None) ** 1.12, sens=-1); M = Maille('sabot', 0.5)
    M.decoupe(G, trace([(0, -0.868), (0.070, -0.868, 0.02), (0.088, -0.770, 0.03), (0.092, -0.480, 0.05), (0.118, -0.290, 0.05), (0.118, 0.060, 0.02), (0.090, 0.120, 0.02), (0, 0.120)], 1), 'plaque', pas=0.0, r=0.0, prof=0.0060, axe=True, lignes=[np.array([(0, -0.775), (0.087, -0.775)]), np.array([(0, -0.480), (0.092, -0.480)]), np.array([(0, -0.300), (0.1165, -0.300)])])
    for z_ in (-0.68, -0.59, -0.20, -0.12, -0.04): M.rainure(G.p(np.array([(0.030, z_), (0.072, z_)])), 0.020, 0.004, 0.8)                                                # lumières de vidange
    M.vis(G.p(np.array([(0.075, -0.80), (0.080, -0.52), (0.102, -0.27), (0.102, 0.03)])), None, 0.0065, 'btr'); M.symetrie(); E.pose(M, loin=0.2)


# ===================================================================== moteur, échappement
CYL = T(0, 0.4580, -0.0920) @ R((1, 0, 0), -90 - 8)                                              # axe du cylindre : z vers le haut et l’avant, y vers l’avant


TETE = (150, 148, 142)                                                                          # tête de vis zinguée, un peu plus claire que la fonte : anneau clair, six pans creux noir, ombre au pied


def tete_vis(r=0.0050, h=0.0046, mat='zingue', pans=6):
    """vis à tête modelée, en creux d’un seul patron : dix-huit triangles ; son empreinte est peinte"""
    e = Maille(); e.tour([(r, 0), (r * 0.98, h), (0, h * 1.12)], pans, mat, None, vif=25, bande=True); e.vis(V(0, 0, h * 1.10), (0, 0, 1), r * 0.70, 'btr', TETE); return e


def couronne_vis(M, m, rayon, angles, r=0.0050, h=0.0046, mat='zingue'):
    """des vis en couronne autour de l’axe z du repère m"""
    M.repete(tete_vis(r, h, mat), [m @ T(rayon * math.cos(rad(a)), rayon * math.sin(rad(a)), 0) @ R((0, 0, 1), a * 1.7) for a in angles])


def moteur():
    """monocylindre à eau, double arbre : demi-carters d’aluminium brut, couvercles graphite vissés, fût lisse et sa chaîne de distribution, culasse nue, cache-arbres à deux bosses ; il tient au cadre par quatre pattes"""
    M = Maille('carter', 1.18); dr = lambda x: repere(V(x, 0, 0), (0, 0, -1), (0, 1, 0)); ga = lambda x: repere(V(-x, 0, 0), (0, 0, 1), (0, 1, 0))                     # repères de flanc : dehors = z ; à droite a = −z du quad, à gauche a = z
    g = lambda x, z, y: T(x, y, z) @ VERS_X; h = lambda x, z, y: T(-x, y, z) @ R((0, 1, 0), -90)
    c = trace([(-0.168, 0.284, 0.045), (0.100, 0.284, 0.040), (0.152, 0.316, 0.030), (0.157, 0.392, 0.034), (0.104, 0.443, 0.034), (-0.010, 0.456, 0.010), (-0.172, 0.472, 0.016), (-0.206, 0.420, 0.030), (-0.206, 0.322, 0.030)], 2); c = fin(c)
    for m, s_ in ((dr(0.0), -1), (ga(0.0), 1)): M.extrude(c * (s_, 1), 0.0700, m, 'carter_brut', faces='Z', ch=0.0100, dens=0.62, vif=60)
    def pied(k, m, h=0.0192): M.anneaux([app(m, np.column_stack([q, np.full(len(q), z)])) for q, z in ((k + A._dehors(k) * 0.0085, 0.0), (k + A._dehors(k) * 0.0003, h))], 'carter_brut', vif=60, dens=0.9)          # le bossage venu de fonderie sous un couvercle : son pied en dépouille
    for m, s_ in ((dr(0.0690), 1), (ga(0.0690), -1)): M.tour([(0.0250, 0), (0.0190, 0.0206)], 9, 'carter_brut', m @ T(s_ * 0.180, 0.383, 0), vif=50, bande=True)          # et celui de chaque patte avant
    f = c[c[:, 0] < -0.158]; f = f[np.argsort(f[:, 1])]; [M.nervure([(x, q[1], q[0]) for q in lisse(f, pas=0.008)], 0.0055, 0.0038) for x in (-0.056, -0.036, 0.036, 0.056)]                    # nervures debout, sur la face avant
    M.rainure([(0.0004, a[1], a[0]) for a in lisse(np.vstack([c, c[:1]]), pas=0.02)], 0.0026, 0.0018, 0.75); [M.nervure([(x, a[1], a[0]) for a in lisse(np.vstack([c, c[:1]]), pas=0.02)], 0.0050, 0.0014) for x in (-0.0050, 0.0058)]          # plan de joint des demi-carters, entre ses deux lèvres
    M.vis([V(sg * 0.0702, y, z) for sg in (-1, 1) for z, y in ((-0.186, 0.334), (-0.186, 0.428), (-0.150, 0.454), (0.050, 0.437 if sg < 0 else 0.0))], None, 0.0052, 'btr', TETE)
    # à droite : embrayage et pompe à eau
    b = trace([(-0.130, 0.300, 0.022), (-0.040, 0.292, 0.03), (0.072, 0.290, 0.05), (0.132, 0.330, 0.05), (0.128, 0.410, 0.05), (0.040, 0.446, 0.05), (-0.040, 0.420, 0.05), (-0.122, 0.394, 0.03)], 2) * (-1, 1); b = fin(b); pied(b, dr(0.0690))
    M.extrude(b, 0.0200, dr(0.0880), 'magnesium', faces='Z', ch=0.0060, vif=60); M.vis([app(dr(0.1082), (*q, 0)) for q in ((0.118, 0.312), (0.112, 0.388), (0.030, 0.302), (-0.112, 0.318), (-0.112, 0.384), (-0.040, 0.408), (0.036, 0.434))], None, 0.0050, 'btr', TETE); M.rainure([app(dr(0.0880), (*q, 0.0014)) for q in np.vstack([b, b[:1]])], 0.0026, 0.0014, 0.7)
    E_ = g(0.1080, 0.052, 0.368); M.tour([(0.0705, 0), (0.0700, 0.0100), (0.0668, 0.0124), (0.0520, 0.0128), (0, 0.0205)], 19, 'magnesium', E_, vif=28, mats=['magnesium', 'alu_usine', 'magnesium', 'magnesium']); M.nervure([app(E_, (0.0500 * math.cos(a), 0.0500 * math.sin(a), 0.0131)) for a in np.linspace(0, 2 * np.pi, 41)[:-1]], 0.0060, 0.0016, True); M.vis([app(E_, (0.0615 * math.cos(rad(a)), 0.0615 * math.sin(rad(a)), 0.0120)) for a in range(15, 375, 60)], None, 0.0050, 'btr', TETE)
    P_ = g(0.1080, -0.082, 0.346); M.tour([(0.0360, 0), (0.0350, 0.0110), (0.0260, 0.0180), (0, 0.0195)], 11, 'magnesium', P_, vif=34); M.vis([app(P_, (0.0300 * math.cos(rad(a)), 0.0300 * math.sin(rad(a)), 0.0145)) for a in (30, 150, 270)], None, 0.0044, 'btr', TETE)
    n = A.ecrire('450', 120, 1.35, 0.18, (196, 196, 192), 1.3); M.autocollant(dr(0.1262) @ T(-0.052, 0.368, 0), 0.080, 0.080 * 120 / n.shape[1], n, epais=0.010, relief=0.0009)
    # à gauche : volant magnétique, carter de pignon (il cache l’entrée de la chaîne)
    b = trace([(-0.150, 0.310, 0.03), (-0.050, 0.292, 0.03), (0.020, 0.312, 0.03), (0.020, 0.420, 0.03), (-0.050, 0.436, 0.04), (-0.150, 0.412, 0.04)], 2); b = fin(b); pied(b, ga(0.0690)); M.extrude(b, 0.0160, ga(0.0880), 'magnesium', faces='Z', ch=0.0055, vif=60); M.vis([app(ga(0.1042), (*q, 0)) for q in ((-0.140, 0.322), (-0.140, 0.398), (0.008, 0.322), (0.008, 0.410), (-0.054, 0.426))], None, 0.0048, 'btr', TETE)
    H_ = h(0.1040, -0.078, 0.362); M.tour([(0.0585, 0), (0.0575, 0.0200), (0.0543, 0.0224), (0.0420, 0.0232), (0, 0.0312)], 15, 'magnesium', H_, vif=28, mats=['magnesium', 'alu_usine', 'magnesium', 'magnesium']); M.nervure([app(H_, (0.0400 * math.cos(a), 0.0400 * math.sin(a), 0.0236)) for a in np.linspace(0, 2 * np.pi, 33)[:-1]], 0.0056, 0.0015, True); M.vis([app(H_, (0.0505 * math.cos(rad(a)), 0.0505 * math.sin(rad(a)), 0.0224)) for a in range(30, 390, 72)], None, 0.0050, 'six'); M.vis([app(H_, (0.012, -0.010, 0.0302))], None, 0.0095, 'btr', (30, 30, 32))
    b = trace([(0.072, 0.300, 0.02), (0.150, 0.292, 0.03), (0.184, 0.328, 0.024), (0.188, 0.380, 0.024), (0.150, 0.414, 0.03), (0.078, 0.412, 0.02)], 2); b = fin(b); pied(b, ga(0.0690)); M.extrude(b, 0.0660, ga(0.0880), 'noir', faces='Z', ch=0.0070, vif=60, dens=0.8); [M.rainure([app(ga(0.1540), (z, y0, 0)), app(ga(0.1540), (z + 0.018, y1, 0))], 0.0070, 0.0040, 0.90) for z, y0, y1 in ((0.090, 0.322, 0.388), (0.110, 0.318, 0.392), (0.130, 0.318, 0.390))]; M.vis([app(ga(0.1540), (*q, 0)) for q in ((0.084, 0.310), (0.164, 0.318), (0.166, 0.392), (0.086, 0.402))], None, 0.0052, 'btr')
    K = Maille('carter_loin'); K.boite((0.190, 0.180, 0.350), T(0, 0.372, -0.026), 'carter_brut'); K.tour([(0.066, 0.0), (0, 0.002)], 8, 'magnesium', g(0.120, 0.052, 0.368))
    def fonderie(Z):
        """grain fin du sable ; en bas, l’huile et la poussière ; un suintement le long du plan de joint"""
        ajours(Z); P = Z.P; M_ = A.marche; n1, n2 = A.fbm(P, 15.0, 3, 221), A.fbm(P, 62.0, 3, 223); Z.h += 0.00016 * (A.fbm(P, 520.0, 2, 225) - 0.5); m = np.clip(np.maximum(M_(0.395, 0.300, P[:, 1]), 0.7 * M_(0.016, 0.003, np.abs(P[:, 0]))) * (0.15 + 1.45 * n1), 0, 1); g_ = m * M_(0.44, 0.60, n2)
        Z.col *= (1 - 0.46 * m)[:, None]; Z.rug += -0.10 * m + 0.42 * g_ + 0.10 * (n2 - 0.5); Z.sale += 0.70 * g_ - 0.10; Z.col *= (0.94 + 0.12 * n1)[:, None]
    M.peinture = fonderie; E.pose(M, loin=A.de_loin(K, M))
    M = Maille('cylindre', 1.12); fl = lambda e, p: fin(trace([(-0.060 - e, -0.066 - e, 0.034), (0.064 + e, -0.066 - e, 0.034), (0.064 + e, 0.066 + e, 0.034), (-0.060 - e, 0.066 + e, 0.034), (-0.060 - e, 0.040, 0), (-0.086 - p, 0.032, 0.012), (-0.086 - p, -0.032, 0.012), (-0.060 - e, -0.040, 0)], 2), 0.0010)          # fût, et à gauche le puits de la chaîne de distribution
    M.extrude(fl(0.0090, 0.004), 0.0110, CYL @ T(0, 0, -0.002), 'noir_moteur', faces='Z', dens=0.8, vif=60); M.extrude(fl(0, 0), 0.0960, CYL @ T(0, 0, 0.009), 'noir_moteur', faces='', vif=60); q_ = fl(0.0002, 0.0002); [M.nervure([app(CYL, (*p, z)) for p in np.vstack([q_, q_[:1]])], 0.0050, 0.0030) for z in (0.034, 0.056, 0.078)]
    q = fl(0.0120, 0.005); M.extrude(q, 0.0760, CYL @ T(0, 0, 0.1050), 'carter_brut', faces='z', vif=60); M.rainure([app(CYL, (*p, 0.1072)) for p in np.vstack([q, q[:1]])], 0.0030, 0.0016, 0.75)                                                          # culasse, son joint
    M.extrude(q * (1, 1.05), 0.0420, CYL @ T(0, 0, 0.1810), 'carter_brut', faces='z', vif=60); M.rainure([app(CYL, (*p, 0.1812)) for p in np.vstack([q, q[:1]])], 0.0030, 0.0014, 0.6)                                                              # boîte des arbres à cames
    M.vis([app(CYL, (0.0762, y, z)) for y, z in ((-0.040, 0.128), (0.040, 0.128), (0.0, 0.166))] + [app(CYL, (-0.0912, y, z)) for y, z in ((-0.018, 0.128), (0.018, 0.200))], None, 0.0066, 'six', TETE)
    [M.nervure([app(CYL, (sx * (0.0762 if sx > 0 else 0.0725), y - 0.012, 0.112)), app(CYL, (sx * (0.0762 if sx > 0 else 0.0725), y, 0.150)), app(CYL, (sx * (0.0762 if sx > 0 else 0.0725), y, 0.176))], 0.0070, 0.0026) for sx in (-1, 1) for y in (-0.058, 0.058)]
    u = trace([(-0.0790, 0.2220), (0.0790, 0.2220), (0.0830, 0.2360, 0.008), (0.0720, 0.2680, 0.020), (0.0300, 0.2710, 0.016), (0.0140, 0.2540, 0.010), (-0.0140, 0.2540, 0.010), (-0.0300, 0.2710, 0.016), (-0.0720, 0.2680, 0.020), (-0.0830, 0.2360, 0.008)], 1); u = fin(u, 0.0026); m = CYL @ repere(V(0, 0, 0), (0, 1, 0), (0, 0, 1)); B = Maille(); B.extrude(u, 0.0760, m, 'magnesium', faces='Z', ch=0.0065, vif=60); B.rainure([app(m, (*p, 0.0762)) for p in ((-0.078, 0.2262), (0.078, 0.2262))], 0.0030, 0.0014, 0.7)
    [B.rainure([app(m, (y + 0.0150 * math.cos(a), 0.2480 + 0.0150 * math.sin(a), 0.0762)) for a in np.linspace(0, 2 * np.pi, 17)[:-1]], 0.0022, 0.0014, 0.6, True) for y in (-0.050, 0.050)]; B.symetrie(); M.ajoute(B)                      # cache-arbres à deux bosses, demi-lunes d’étanchéité
    # admission : pipe, corps de papillon, manchon vers la boîte à air
    a = app(CYL, (0, -0.0800, 0.156)); M.tube(lisse([a, a + V(0, 0.010, 0.030), V(0, 0.6560, 0.0260)], 3), [0.0330, 0.0305, 0.0300, 0.0300], 10, 'caoutchouc'); p, q_ = V(0, 0.6555, 0.0220), V(0, 0.6720, 0.0980); m = viser(p, q_); L = float(np.linalg.norm(q_ - p))
    M.tour([(0.0342, -0.0050), (0.0342, 0.0085), (0.0285, 0.0105), (0.0285, 0.0565), (0.0338, 0.0585), (0.0338, 0.0710)], 10, 'alu', m, vif=30, bande=True, mats=['zingue', 'alu', 'alu', 'alu', 'zingue']); M.tube([app(m, (0, 0, L - 0.010)), app(m, (0, 0, L + 0.009)), V(0, 0.6700, 0.1290)], [0.0318, 0.0332, 0.0330], 10, 'caoutchouc'); M.rainure([app(m, (0.0325 * math.cos(a), 0.0325 * math.sin(a), L - 0.003)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.0060, 0.0016, 0.5, True)
    M.boite((0.028, 0.034, 0.016), m @ T(0.0320, 0, 0.0330) @ VERS_X, 'noir', effile=(0.86, 0.86)); M.vis([app(m, (0.0402, s * 0.012, 0.0330)) for s in (-1, 1)], None, 0.0026, 'croix')                              # capteur de papillon
    po = m @ T(-0.0290, 0, 0.0330) @ R((0, 1, 0), -90); M.tour([(0.0220, 0.0010), (0.0220, 0.0092), (0, 0.0100)], 9, 'zingue', po, vif=30, bande=True); M.rainure([app(po, (0.0220 * math.cos(a), 0.0220 * math.sin(a), 0.0050)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.0040, 0.0024, 0.7, True); M.tube(lisse([app(m, (-0.0340, 0.0200, 0.0330)), app(m, (-0.0340, 0.0340, 0.004)), V(-0.066, 0.742, -0.060), V(-0.060, 0.800, -0.180)], 5), 0.0038, 3, 'caoutchouc')          # poulie des gaz et son câble
    K = Maille('cylindre_loin'); [K.boite((a, b, c), CYL @ T(0, 0, h_), k, sans=q) for a, b, c, h_, k, q in ((0.140, 0.140, 0.110, 0.055, 'noir_moteur', 'zZ'), (0.160, 0.160, 0.118, 0.164, 'carter_brut', 'zZ'), (0.150, 0.158, 0.046, 0.244, 'magnesium', 'z'))]; E.pose(M, loin=A.de_loin(K, M))
    M = Maille('annexes', 0.95); M.tour([(0, -0.0655), (0.0215, -0.0640), (0.0270, -0.0570), (0.0272, 0.0370), (0.0285, 0.0540), (0.0200, 0.0590), (0, 0.0648)], 10, 'noir_moteur', T(0.012, 0.4815, 0.0420) @ VERS_X, vif=35, bande=True, mats=['alu', 'alu', 'noir_moteur', 'alu', 'alu', 'alu'])
    M.tube(lisse([(-0.030, 0.506, 0.042), (-0.040, 0.560, 0.066), (-0.062, 0.640, 0.120), (-0.078, 0.708, 0.170)], 4), 0.0052, 3, 'caoutchouc')                  # démarreur, sa borne et son câble
    m = T(0, 0.4060, -0.3000) @ R((1, 0, 0), -6); co = lambda l, h, r_, y: [app(m, (x, y, z)) for x, z in rectangle(l, h, r_, 2)]; M.anneaux([co(0.130, 0.042, 0.018, -0.0750), co(0.150, 0.062, 0.025, -0.0650), co(0.150, 0.062, 0.025, 0.0650), co(0.130, 0.042, 0.018, 0.0750)], 'alu_tube', vif=80, bouts='df', dens=0.9); [M.cordon(np.array(co(0.1504, 0.0624, 0.025, y)), 0.0055) for y in (-0.0585, 0.0585)]
    M.anneaux([co(0.1536, 0.0656, 0.0265, y) for y in (0.0190, 0.0410)], 'caoutchouc', vif=30); M.tour([(0.0200, 0), (0.0195, 0.0140), (0, 0.0165)], 8, 'noir_lisse', m @ T(0.040, 0.0745, 0) @ R((1, 0, 0), -90), vif=35); M.boite((0.206, 0.024, 0.0060), m @ T(0, 0.030, -0.0355), 'acier_noir'); M.vis([app(m, (q, 0.030, -0.0385)) for q in (-0.066, 0.066)], None, 0.0055, 'six', TETE)
    for p_, d_ in ((app(m, (-0.050, -0.0745, 0.004)), app(m, (0, -1, 0)) - app(m, (0, 0, 0))), (app(m, (0.052, 0.050, 0.0300)), app(m, (0, 0.5, 1)) - app(m, (0, 0, 0)))): M.tour([(0.0128, 0), (0.0118, 0.0160)], 6, 'zingue', viser(p_, p_ + d_), vif=30, bande=True)          # ses deux raccords
    M.tube(lisse([app(m, (-0.050, -0.0800, 0.004)), app(m, (-0.053, -0.1000, 0.020)), V(-0.060, 0.337, -0.197)], 3), 0.0090, 5, 'caoutchouc'); M.tube(lisse([app(m, (0.052, 0.0545, 0.0390)), app(m, (0.066, 0.076, 0.068)), V(0.066, 0.450, -0.160)], 3), 0.0090, 5, 'caoutchouc')                     # réservoir d’huile du carter sec
    M.boite((0.030, 0.052, 0.040), T(-0.089, 0.7215, -0.205) @ R((1, 0, 0), 12), 'noir'); M.tube(lisse([(-0.080, 0.872, -0.300), (-0.081, 0.806, -0.288), (-0.0800, 0.7570, -0.232), (-0.0780, 0.7530, -0.110), (-0.0775, 0.7480, 0.020), (-0.0760, 0.7420, 0.124)], 5), 0.0070, 3, 'caoutchouc')                                                     # calculateur, faisceau au dedans du longeron
    E.pose(M, loin=0)
    # pattes du moteur : deux devant, du carter aux montants du cadre ; deux en haut, de la culasse aux longerons
    M = Maille('pattes_moteur', 1.0); q = Maille(); q.extrude(trace([(-0.160, 0.404, 0.012), (-0.160, 0.358, 0.014), (-0.215, 0.350, 0.02), (-0.318, 0.366, 0.014), (-0.330, 0.412, 0.014), (-0.215, 0.422, 0.03)], 1) * (-1, 1), 0.0042, dr(0.0898), 'acier_noir', faces='Zz', vif=50); q.vis([app(dr(0.0942), (x, y, 0)) for x, y in ((0.180, 0.383), (0.306, 0.390))], (1, 0, 0), 0.0090, 'six', TETE); q.vis(app(dr(0.0942), (0.245, 0.386, 0)), (1, 0, 0), 0.0105, 'trou'); M.repete(q, [np.eye(4), MIROIR])
    q = Maille(); q.extrude(trace([(-0.128, 0.6160, 0.012), (-0.090, 0.6160, 0.012), (-0.080, 0.650, 0.02), (-0.092, 0.752, 0.008), (-0.140, 0.752, 0.008), (-0.146, 0.650, 0.02)], 1) * (-1, 1), 0.0042, dr(0.0812), 'acier_noir', faces='Zz', vif=50); q.vis(app(dr(0.0856), (0.109, 0.634, 0)), (1, 0, 0), 0.0090, 'six', TETE); q.vis(app(dr(0.0856), (0.112, 0.692, 0)), (1, 0, 0), 0.0105, 'trou'); M.repete(q, [np.eye(4), T(-0.0110, 0, 0.012) @ MIROIR]); M.peinture = ajours; E.pose(M, loin=0)
    # radiateur, derrière la colonne et dans son plan ; ventilateur, durites
    ce = COL - DIR * ((COL[1] - 0.602) / DIR[1]); av = np.cross(V(1, 0, 0), DIR); av = av if av[2] < 0 else -av; m = repere(ce - av * 0.0325, (-1, 0, 0), DIR); M = Maille('radiateur', 0.7)                              # z du repère : vers l’avant
    M.boite((0.230, 0.200, 0.030), m, 'noir_mat', sans='xX', dens=0.6)
    for sx in (-1, 1): M.boite((0.032, 0.206, 0.036), m @ T(sx * 0.130, 0, 0), 'alu_mat', effile=(1, 1), ch=0.007)
    for sx in (-1, 1):                                                                           # bacs sertis sur le faisceau, nervurés
        for sz in (-1, 1): M.rainure([app(m, (sx * 0.1200, q, sz * 0.018)) for q in (-0.099, 0.099)], 0.0030, 0.0018, 0.6); M.vis([app(m, (sx * 0.1165, q, sz * 0.018)) for q in np.linspace(-0.090, 0.090, 10)], None, 0.0026, 'trou')
        for q in np.linspace(-0.080, 0.080, 6): M.nervure([app(m, (sx * 0.1262, q, -0.018)), app(m, (sx * 0.1460, q, -0.010)), app(m, (sx * 0.1460, q, 0.010)), app(m, (sx * 0.1262, q, 0.018))], 0.0060, 0.0020)
    ail = lambda a, b: dict(h=-0.004 * (np.abs((b / 0.010) % 1 - 0.5) < 0.36) * (0.6 + 0.4 * (np.abs((a / 0.0032) % 1 - 0.5) < 0.3)), col=(64, 64, 66)); M.motif(m @ T(0, 0, 0.015), 0.228, 0.196, ail); M.motif(m @ T(0, 0, -0.015) @ R((0, 1, 0), 180), 0.228, 0.196, ail); M.tour([(0.080, 0), (0.080, 0.027), (0.069, 0.014), (0, 0.021)], 11, 'noir', m @ T(0, 0, -0.015) @ R((0, 1, 0), 180), vif=35)
    M.tour([(0.0158, 0), (0.0195, 0.0140), (0.0195, 0.0256), (0, 0.027)], 9, 'zingue', m @ T(-0.131, 0.103, 0.004) @ R((1, 0, 0), -90), vif=35); K = Maille('radiateur_loin'); K.boite((0.292, 0.206, 0.034), m, 'noir_mat', sans='yY'); E.pose(M, loin=A.de_loin(K, M))
    M = Maille('durites', 0.8); a, b = app(m, (0.132, 0.072, -0.018)), app(m, (-0.132, -0.080, -0.018)); cu = app(CYL, (-0.0880, 0.026, 0.166)); po_ = app(g(0.1080, -0.082, 0.346), (0.0, 0.026, 0.010))
    M.tube(lisse([a, a + V(-0.002, 0.004, 0.030), V(-0.114, 0.664, -0.205), cu + V(-0.012, 0.004, -0.008), cu + V(0.006, 0, 0)], 6), 0.0125, 6, 'caoutchouc'); M.tube(lisse([b, b + V(0.004, -0.006, 0.032), V(0.130, 0.446, -0.240), V(0.129, 0.396, -0.150), po_ + V(0.004, 0.006, -0.014), po_], 6), 0.0125, 6, 'caoutchouc'); M.peinture = colliers([(a, V(-0.002, 0.004, 0.030)), (b, V(0.004, -0.006, 0.032)), (cu, V(-0.018, 0.004, -0.008)), (po_, V(0.004, 0.006, -0.014))], 0.0190); E.pose(M, loin=0)


SIL = (V(0.198, 0.6260, 0.428), V(0.2320, 0.7020, 0.868))


def echappement():
    """tube cintré devant la culasse, passé dehors le long du cadre ; silencieux ovale relevé, tenu à la boucle arrière"""
    p0 = app(CYL, (0.016, 0.0800, 0.156)); n0 = CYL[:3, 1]; P = lisse([p0, p0 + n0 * 0.034 + V(0.002, -0.004, 0), V(0.052, 0.560, -0.2660), V(0.106, 0.528, -0.2620), V(0.148, 0.508, -0.202), V(0.158, 0.502, -0.080), V(0.158, 0.508, 0.060), V(0.152, 0.538, 0.190), V(0.170, 0.594, 0.320), SIL[0]], tol=0.0018); M = Maille('echappement', 1.10); M.tube(P, 0.0197, 8, 'inox')
    def patine(Z): A.chauffe(Z, np.clip((Z.P[:, 2] + 0.26) / 0.80, 0, 1), Z.P[:, 2] < 0.40)
    M.peinture = patine; m = repere(p0, V(1, 0, 0), np.cross(n0, V(1, 0, 0))); M.tour([(0.0280, -0.010), (0.0280, 0.0036)], 9, 'acier', m, vif=35, bande=True); b = trace([(-0.0440, 0, 0.0105), (-0.012, -0.0275, 0.022), (0.012, -0.0275, 0.022), (0.0440, 0, 0.0105), (0.012, 0.0275, 0.022), (-0.012, 0.0275, 0.022)], 1); M.extrude(b, 0.0060, m @ T(0, 0, 0.0035), 'acier', faces='Zz', vif=45)          # bride à deux goujons
    M.vis([app(m, (sx * 0.0352, 0, 0.0095)) for sx in (-1, 1)], None, 0.0066, 'six')
    for q in (0.24, 0.985): L_ = A._long(P); i = int(np.searchsorted(L_, q * L_[-1])); i = min(max(i, 1), len(P) - 1); d = A._n(P[i] - P[i - 1]); soudure(M, P[i - 1] + d * (q * L_[-1] - L_[i - 1]), d, 0.0195, 0.0070)
    m = viser(*SIL); l = float(np.linalg.norm(SIL[1] - SIL[0])); ov = 1.14
    M.tour([(0.0200, -0.004), (0.0475, 0.037), (0.0520, 0.043), (0.0520, 0.060), (0.0516, l - 0.046), (0.0520, l - 0.023), (0.0440, l - 0.0065), (0.0203, l + 0.003)], 18, 'alu_mat', m, vif=34, mats=['inox', 'noir_satin', 'noir_satin', 'alu_brosse', 'noir_satin', 'noir_satin', 'noir_satin'], oval=ov)
    for q in (0.0600, l - 0.0460): M.rainure([app(m, (0.0518 * math.cos(a), 0.0518 * ov * math.sin(a), q)) for a in np.linspace(0, 2 * np.pi, 41)[:-1]], 0.0026, 0.0016, 0.75, True)          # le bord des deux coupelles, posé sur l’enveloppe
    B = Maille('sortie', 1.3); B.tour([(0.0235, l), (0.0232, l + 0.0260), (0.0186, l + 0.0268), (0.0180, l - 0.012), (0, l - 0.012)], 14, 'inox', m, vif=40, mats=['inox', 'inox', 'noir_mat', 'noir_mat']); E.pose(B, loin=0)
    M.vis([app(m, (0.0522 * math.cos(rad(a)), 0.0522 * ov * math.sin(rad(a)), q)) for a in range(0, 360, 45) for q in (0.0515, l - 0.034)], None, 0.0034, 'btr')
    b = A.ecrire('SAUTERELLE', 90, 1.35, 0.16, (30, 31, 33), 1.5); M.autocollant(repere(app(m, (0.0514, 0, 0.170)), A._n(SIL[0] - SIL[1]), A._n(np.cross(V(1, 0, 0), A._n(SIL[0] - SIL[1])))), 0.208, 0.208 * 90 / b.shape[1] * 1.10, b, epais=0.018, relief=0.0)
    q = app(m, (0, 0, 0.300)); w = np.linspace(0, 2 * np.pi, 19)[:-1]; M.anneaux([[app(m, (r_ * math.cos(a), r_ * ov * math.sin(a), z)) for a in w] for r_, z in ((0.0528, 0.2874), (0.0528, 0.3126))], 'acier_noir', vif=30); a, b = q + V(-0.020, 0.048, 0), V(0.0945, 0.7640, 0.6200); M.boite((0.0045, 0.030, float(np.linalg.norm(b - a))), viser(a, b, (0, 0, 1)) @ T(0, 0, float(np.linalg.norm(b - a)) / 2), 'acier_noir', sans='zZ')
    K = Maille('echappement_loin'); K.tube([p0, (0.075, 0.556, -0.268), (0.155, 0.506, -0.180), (0.158, 0.505, 0.060), SIL[0]], 0.022, 3, 'inox'); K.tour([(0.030, 0.010), (0.052, 0.045), (0.052, l - 0.010), (0.020, l), (0, l)], 7, 'alu_brosse', m, vif=35, mats=['noir_satin', 'alu_brosse', 'noir_satin', 'noir_mat'], oval=1.14); E.pose(M, loin=A.de_loin(K, M))



# ===================================================================== carrosserie : tôles tendues entre lignes de caractère
def peser(M, a, b):
    """normales des faces a … b pondérées par l’aire : les panneaux restent tendus, le virage tient dans le congé ; les bords roulés qui suivent s’y raccordent"""
    P = np.array(M.v); cle = lambda i: tuple(np.round(P[i], 6)); coin = {}; ng = []
    for f in M.f[a:b]:
        q = P[list(f)]; n = np.cross(q[2] - q[0], q[-1] - q[1]) / 2 if len(f) == 4 else np.cross(q[1] - q[0], q[2] - q[0]) / 2; ng.append(n)
        for i in f: coin.setdefault(cle(i), []).append(n)
    neuf = {k: A._n(sum(v)) for k, v in coin.items()}
    for j in range(a, b): M.nn[j] = [tuple(neuf[cle(i)]) for i in M.f[j]]
    for j in range(b, len(M.f)): M.nn[j] = [tuple(neuf[cle(i)]) if cle(i) in neuf and neuf[cle(i)] @ np.array(n) > 0.6 else n for i, n in zip(M.f[j], M.nn[j])]


def tendu(M, L, ek, mat, bords='azdf', r=0.0035, prof=0.012, inverse=True, dens=1.0, **k):
    """tôle tendue du bord vers l’axe. L : lignes de caractère (K points), ou (ligne, congé[, pans du congé]) ; entre deux lignes, un nombre donne le bombé du panneau.
    ek : pans par intervalle, le long des lignes"""
    li, bo = [], {}
    for q in L:
        if isinstance(q, float): bo[len(li)] = q
        else: q = q if isinstance(q, tuple) else (q, 0.0, 1); li.append((np.asarray(q[0], float), q[1], q[2] if len(q) > 2 else 1))
    rg = []
    for i, (l, d, n) in enumerate(li):
        if i in bo and i: rg.append(bo[i])
        if d: a, b = conge(li[i - 1][0], l, li[i + 1][0], d); rg += [a] + ([(a + 2 * l + b) / 4] if n > 1 else []) + [b]
        else: rg.append(l)
    for i, q in enumerate(rg):
        if isinstance(q, float): a, b = rg[i - 1], rg[i + 1]; n = A._nn(np.cross(np.gradient((a + b) / 2, axis=0), b - a)); rg[i] = (a + b) / 2 + n * q * (-1 if inverse else 1)
    S = Nappe(np.array(rg)); f0 = len(M.f); M.nappe(S, 1, ek, mat, bords=bords, r=r, prof=prof, inverse=inverse, dens=dens, **k); nk = int(np.sum(ek) if hasattr(ek, '__len__') else ek * (S.nk - 1)); f1 = f0 + (S.nr - 1) * nk; peser(M, f0, f1)
    if k.get('dos'):                                                                             # le retour du bord vers le dos ne se voit jamais : le bord pend, simplement
        o = f1; g = list(range(o))
        for b in bords: n = nk if b in 'az' else S.nr - 1; q = 2 if (r.get(b, r.get('', 0)) if isinstance(r, dict) else r) else 1; g += range(o, o + q * n); o += (q + 1) * n
        garder(M, g + list(range(o, len(M.f)))); M.cartes[-1]['menu'] = True                 # réduit de loin avec la tôle, il la percerait
    return S


def voilure(M, L, coins, mat='livree', pas=0.056, r=0.0030, prof=0.0110, ep=0.0040, axe=False, tol=0.0009, corde=0.060, virage=14.0):
    """tôle injectée, vue de dessus (plan xz) : la surface tendue entre les lignes de caractère L (comme « tendu »), taillée dans un contour aux coins ronds, bord roulé
    de 3 mm puis retombée ; dessous, sa vraie épaisseur (4 mm). virage : en degrés, ou une fonction du point (x, z), plus fine là où le bord se voit de près. coins : recul de part et d’autre des quatre coins (nez-bord, bord-arrière,
    arrière-dedans, dedans-nez), 0 : vif. Rend la nappe, qui sert de repère aux détails"""
    from scipy.interpolate import LinearNDInterpolator
    li, bo = [], {}; vg = virage if callable(virage) else (lambda p: virage)
    for q in L:
        if isinstance(q, float): bo[len(li)] = q
        else: q = q if isinstance(q, tuple) else (q, 0.0, 1); li.append((np.asarray(q[0], float), q[1], q[2] if len(q) > 2 else 1))
    rg = []; cle = []; mil = []
    for i, (l, d, n) in enumerate(li):
        if i in bo and i: rg.append(bo[i])
        if d: a, b = conge(li[i - 1][0], l, li[i + 1][0], d); cle += [len(rg), len(rg) + (2 if n > 1 else 1)]; mil += [len(rg) + (1 if n > 1 else 0)]; rg += [a] + ([(a + 2 * l + b) / 4] if n > 1 else []) + [b]
        else:
            if 0 < i < len(li) - 1: cle.append(len(rg)); mil.append(len(rg))
            rg.append(l)
    for i, q in enumerate(rg):
        if isinstance(q, float): a, b = rg[i - 1], rg[i + 1]; n = A._nn(np.cross(np.gradient((a + b) / 2, axis=0), b - a)); n = n * np.where(n[:, 1:2] < 0, -1, 1); rg[i] = (a + b) / 2 + n * q
    S = Nappe(np.array(rg)); nr, nk = S.nr, S.nk; qr, qk = np.linspace(0, nr - 1, 12 * (nr - 1) + 1), np.linspace(0, nk - 1, 12 * (nk - 1) + 1); D = S.points(qr, qk)
    e = 0.030; un = lambda a, b: a + A._nn(a - b) * e                                               # la surface file tout droit de 30 mm au-delà de ses bords : le contour s’y taille sans manquer de tôle
    D = np.concatenate([un(D[0], D[2])[None], D, un(D[-1], D[-3])[None]]) if not axe else np.concatenate([un(D[0], D[2])[None], D, (D[-3:-1] * (-1, 1, 1))[::-1]]); D = np.concatenate([un(D[:, 0], D[:, 2])[:, None], D, un(D[:, -1], D[:, -3])[:, None]], 1); X = D.reshape(-1, 3)
    f = LinearNDInterpolator(X[:, [0, 2]], X[:, 1]); G = Galbe('xz', lambda x, z: f(np.column_stack([x, z])))
    B = [S.ligne(0, 0, nk - 1, 160), S.travers(nk - 1, 0, nr - 1, 160), S.ligne(nr - 1, nk - 1, 0, 160), S.travers(0, nr - 1, 0, 160)]; B = [q[:, [0, 2]] for q in B]          # bord, arrière, dedans, nez
    C = []
    for i, q in enumerate(B):                                                                   # chaque côté perd ses bouts, remplacés par des arrondis
        s_ = A._long(q); d0, d1 = coins[i], coins[(i + 1) % 4]; u, v = d0, s_[-1] - d1; g = np.linspace(u, v, max(2, int((v - u) / 0.004))); c = np.stack([np.interp(g, s_, q[:, k]) for k in (0, 1)], 1); C.append(c)
    co = []
    for i, c in enumerate(C):
        p = C[i - 1][-1]; k = B[i][0]
        if coins[i]: t = np.linspace(0, 1, 30)[1:-1, None]; co.append((1 - t) ** 2 * p + 2 * t * (1 - t) * k + t ** 2 * c[0])
        co.append(c)
    ferme = np.vstack(co); ferme = ferme[np.linalg.norm(ferme - np.roll(ferme, 1, 0), axis=1) > 1e-5]; P3 = G.p(ferme)
    g = [0]                                                                                      # le moins de points possible : flèche, corde et virage bornés
    vif = [] if all(coins) else [int(np.argmin(np.linalg.norm(ferme - B[i][0], axis=1))) for i in range(4) if not coins[i]]; g[0] = vif[0] if vif else 0; ferme, P3 = np.roll(ferme, -g[0], 0), np.roll(P3, -g[0], 0); vif = [(v - g[0]) % len(ferme) for v in vif]; pts = [0]; i, N = 0, len(ferme); Q3 = np.vstack([P3, P3[:1]]); tg = A._nn(np.roll(P3, -1, 0) - P3)
    while i < N:
        j = i + 1
        while j < N and j not in vif:
            a, b = Q3[i], Q3[j + 1]; u = b - a; l = np.linalg.norm(u); w = Q3[i + 1:j + 1] - a; h = np.linalg.norm(w - np.outer(w @ u / l ** 2, u), axis=1).max()
            if (h > tol or l > corde or tg[i] @ tg[min(j, N - 1)] < math.cos(rad(vg(ferme[i % N])))) and np.linalg.norm(Q3[j] - a) > 0.006: break
            j += 1
        i = j; pts += [j] if j < N else []
    c = ferme[pts]; c = np.where(np.abs(c) < 1e-6, 0, c)
    def rangee(q, pas, marge, dec=0.0):                                                          # des points régulièrement espacés le long du rang q de la nappe, là où il est dans le contour
        l = S.ligne(q, 0, nk - 1, 90)[:, [0, 2]]; l = l[A.dedans(l, c) & (A.dist_ligne(l, c, True)[0] > marge)]
        if len(l) < 4: return None
        s_ = A._long(G.p(l)); n = max(2, int(round(s_[-1] / pas))); return np.stack([np.interp((np.arange(n + (dec == 0)) + dec) / n * s_[-1], s_, l[:, k]) for k in (0, 1)], 1)
    ln = [q for q in (rangee(k, pas, 0.012) for k in cle) if q is not None]; ln += [q[q[:, 0] > (0.012 if axe else -9)] for q in (rangee(k, pas, 0.022, 0.5) for k in range(nr) if k not in cle) if q is not None]          # le milieu des panneaux aussi est une ligne suivie : de simples points semés y faisaient des étoiles dans les reflets
    f0 = len(M.f); M.decoupe(G, c, mat, pas=0.0, lignes=[q for q in ln if len(q) > 1], r=r, prof=prof, axe=axe); nv = [k for k in range(f0, len(M.f)) if len(M.f[k]) == 3]; f1 = nv[-1] + 1; vn = {}
    for k in range(f0, f1):
        for i_ in M.f[k]: vn.setdefault(tuple(np.round(M.v[i_], 6)), None)
    X = np.array(list(vn)); a_ = np.arange(12) * np.pi / 6; ro = np.vstack([np.zeros((1, 2))] + [np.column_stack([np.cos(a_), np.sin(a_)]) * q for q in (0.004, 0.008)]); Y = (X[:, None, [0, 2]] + ro[None]).reshape(-1, 2); bon = A.dedans(Y, c); bon[::len(ro)] = True; N = np.zeros((len(Y), 3)); N[bon] = G.n(Y[bon]); vn = dict(zip(vn, A._nn(N.reshape(len(X), -1, 3).sum(1))))          # la normale vraie de la nappe, moyennée à huit millimètres à la ronde
    peser(M, f0, f1)
    for k in range(f0, len(M.f)):                                                                # normales : surtout celles de la nappe ; celles des facettes rayonnaient autour de chaque point semé au milieu d’un grand panneau
        for j_, (i_, n_) in enumerate(zip(M.f[k], M.nn[k])):
            q = vn.get(tuple(np.round(M.v[i_], 6)))
            if q is not None and (k < f1 or np.dot(n_, q) > 0.6): M.nn[k][j_] = tuple(A._n(np.array(n_) + q * 5.0))
    # le dessous : la même tôle, 4 mm plus bas ; par-dessous, le bord montre le dos de sa retombée
    o = A._dehors(c); nu = axe & (np.abs(c[:, 0]) < 1e-5); o[nu, 0] = 0; o[nu, 1] = np.sign(o[nu, 1]); ci = c - o * (r + 0.0010); su = [i for i in range(len(c)) if nu[i] or i % 2 == 0]; I = Maille(); I.decoupe(G, ci[su], 'envers', pas=0.0, lignes=[q for q in (rangee(k, pas * 2.0, 0.018) for k in mil) if q is not None], r=0.0, prof=0.0, bords=False, axe=axe); q = np.array(I.v)[np.array(I.f)]; garder(I, [k for k in np.where(np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) > 1e-7)[0]])
    V0 = np.array(I.v); V0 = V0 - G.n(V0[:, [0, 2]]) * ep; H = np.array(M.v)[np.array(M.f[f0:f1])]; t = np.array(I.f); poids = np.array([(a_, b_, 1 - a_ - b_) for a_ in np.linspace(0, 1, 7) for b_ in np.linspace(0, 1 - a_, 5)]); H = np.einsum('kj,tji->kti', poids, H).reshape(-1, 3)
    for _ in range(6):                                                                           # ses mailles sont plus larges que celles du dessus : on les abaisse là où elles le perceraient
        q = V0[t][:, :, [0, 2]]; d = A._x2(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]); pi = H[:, None, [0, 2]] - q[None, :, 0]; u = A._x2(pi, (q[:, 2] - q[:, 0])[None]) / d; v = A._x2((q[:, 1] - q[:, 0])[None], pi) / d; ok = (u >= 0) & (v >= 0) & (u + v <= 1); i, j = np.nonzero(ok); y = V0[t[j], 1]; y = y[:, 0] * (1 - u[i, j] - v[i, j]) + y[:, 1] * u[i, j] + y[:, 2] * v[i, j]; trop = y - (H[i, 1] - 0.0022)
        if trop.max() <= 1e-4: break
        bas_ = np.zeros(len(V0)); [np.maximum.at(bas_, t[j, k_], np.maximum(trop, 0)) for k_ in range(3)]; V0[:, 1] -= bas_
    I.v = [tuple(q) for q in V0]; I.retourne(); Y = (V0[:, None, [0, 2]] + 2.0 * ro[None]).reshape(-1, 2); bon = A.dedans(Y, c); bon[::len(ro)] = True; N = np.zeros((len(Y), 3)); N[bon] = G.n(Y[bon]); N = A._nn(N.reshape(len(V0), -1, 3).sum(1)); I.nn = [[tuple(A._n(np.array(n_) - N[i_] * 6.0)) for i_, n_ in zip(f_, l_)] for f_, l_ in zip(I.f, I.nn)]
    b = len(M.cartes); M.ajoute(I)
    for q in M.cartes[b:]: q['menu'] = True                                                      # réduit de loin avec la tôle, le dessous la percerait
    return S, G, c


# lignes du capot et de l’aile avant, du nez au poste (sept stations) : échine, arête du plateau, épaule, creux, crête, bord
AV_ = {k: np.array(v, float) for k, v in dict(
    echine=[(0, 0.742, -0.902), (0, 0.796, -0.815), (0, 0.844, -0.710), (0, 0.884, -0.600), (0, 0.914, -0.500), (0, 0.936, -0.415), (0, 0.949, -0.350)],
    arete=[(0.030, 0.7425, -0.898), (0.046, 0.791, -0.815), (0.058, 0.838, -0.710), (0.065, 0.877, -0.600), (0.069, 0.906, -0.500), (0.070, 0.928, -0.415), (0.069, 0.941, -0.350)],
    epaule=[(0.066, 0.7440, -0.888), (0.091, 0.783, -0.808), (0.109, 0.825, -0.706), (0.121, 0.861, -0.598), (0.126, 0.887, -0.499), (0.124, 0.902, -0.415), (0.117, 0.908, -0.350)],
    creux=[(0.124, 0.7545, -0.867), (0.151, 0.766, -0.796), (0.172, 0.783, -0.703), (0.185, 0.799, -0.598), (0.191, 0.802, -0.501), (0.187, 0.780, -0.418), (0.176, 0.736, -0.354)],
    crete=[(0.300, 0.796, -0.812), (0.345, 0.818, -0.762), (0.377, 0.835, -0.688), (0.391, 0.837, -0.598), (0.385, 0.812, -0.510), (0.363, 0.754, -0.436), (0.333, 0.676, -0.380)],
    bord=[(0.424, 0.796, -0.776), (0.487, 0.807, -0.724), (0.530, 0.811, -0.662), (0.541, 0.800, -0.594), (0.529, 0.764, -0.518), (0.499, 0.704, -0.454), (0.452, 0.632, -0.402)]).items()}
# aile arrière, du garde-jambe à la pointe (huit stations) : le long de la selle, dont elle s’écarte de quatre millimètres, creux, crête en diagonale, bord tombant
AR_ = {k: np.array(v, float) for k, v in dict(
    selle=[(0.128, 0.700, 0.140), (0.127, 0.742, 0.172), (0.129, 0.775, 0.230), (0.1372, 0.789, 0.320), (0.1432, 0.796, 0.430), (0.1405, 0.803, 0.560), (0.133, 0.812, 0.690), (0.118, 0.822, 0.800)],
    creux=[(0.186, 0.650, 0.190), (0.192, 0.694, 0.226), (0.198, 0.738, 0.286), (0.204, 0.764, 0.372), (0.210, 0.779, 0.480), (0.212, 0.792, 0.602), (0.205, 0.808, 0.728), (0.186, 0.826, 0.832)],
    crete=[(0.256, 0.637, 0.218), (0.282, 0.703, 0.256), (0.312, 0.763, 0.318), (0.344, 0.803, 0.408), (0.372, 0.829, 0.518), (0.392, 0.847, 0.640), (0.400, 0.861, 0.758), (0.386, 0.871, 0.848)],
    bord=[(0.394, 0.594, 0.264), (0.464, 0.636, 0.316), (0.506, 0.672, 0.374), (0.531, 0.700, 0.454), (0.541, 0.728, 0.552), (0.532, 0.753, 0.658), (0.504, 0.777, 0.762), (0.452, 0.804, 0.838)]).items()}


NOIR_ = (25, 26, 28)
# décor : la patte de la sauterelle, cuisse et tibia qui se rejoignent en un genou vif (vue de dessus : x, z)
def souple(P, vifs, arc=0.016):
    """contour d’un adhésif découpé : une courbe tendue entre ses pointes (rangs vifs), qui seules restent vives ; un côté droit prend une flèche (arc, en part de sa longueur)"""
    P = np.asarray(P, float); n = len(P); s_ = 1 if A._aire(P) > 0 else -1; r = []
    for a, b in zip(vifs, list(vifs[1:]) + [vifs[0] + n]):
        q = P[[i % n for i in range(a, b + 1)]]
        if len(q) == 2: u = q[1] - q[0]; q = np.array([q[0], (q[0] + q[1]) / 2 + np.array((u[1], -u[0])) * arc * s_, q[1]])
        r.append(lisse(q, 16)[:-1])
    return np.vstack(r)


PATTE_AV = [V((0.214, -0.566), (0.470, -0.736), (0.517, -0.684), (0.526, -0.600), (0.498, -0.462), (0.493, -0.588), (0.466, -0.652), (0.226, -0.520)), V((0.232, -0.496), (0.446, -0.620), (0.472, -0.566), (0.476, -0.492), (0.455, -0.560), (0.434, -0.584), (0.238, -0.480))]; PATTE_AV = [souple(PATTE_AV[0], (0, 1, 4, 6, 7)), souple(PATTE_AV[1], (0, 1, 3, 5, 6))]
PATTE_AR = [V((0.196, 0.800), (0.296, 0.604), (0.498, 0.418), (0.525, 0.468), (0.526, 0.566), (0.509, 0.506), (0.482, 0.474), (0.326, 0.632), (0.222, 0.806)), V((0.244, 0.806), (0.342, 0.650), (0.470, 0.512), (0.488, 0.540), (0.360, 0.672), (0.262, 0.808))]; PATTE_AR = [souple(PATTE_AR[0], (0, 2, 4, 6, 8)), souple(PATTE_AR[1], (0, 2, 3, 5))]
BANDE = V((-0.02, -0.812), (0.0, -0.812), (0.020, -0.758), (0.043, -0.665), (0.054, -0.560), (0.058, -0.450), (0.059, -0.320), (-0.02, -0.320)); BANDE = souple(BANDE, (0, 1, 6, 7), 0.0)


def aplat(Z, poly, axes=(0, 2), coul=NOIR_, rug=0.36, b=0.0010, use=()):
    """adhésif découpé, posé en projection : bord net, sa tranche d’un dixième accroche la lumière ; use : [(a, b, rayon)], les pointes où il a commencé à partir"""
    P = Z.P[:, axes].astype(float); k = np.where((np.abs(P - poly.mean(0)) < np.ptp(poly, axis=0)).all(1))[0]
    if not len(k): return
    d = A.dist_ligne(P[k], poly, True)[0]; d = np.where(A.dedans(P[k], poly), d, -d); m = A.marche(-b, b, d) * (Z.N[k, 3 - sum(axes)] > 0.15); q = A.fbm(Z.P[k], 130.0, 3, 241)
    for x, y, r_ in use: m *= 1 - A.marche(1.0, 0.35, np.hypot(P[k, 0] - x, P[k, 1] - y) / r_) * A.marche(0.47, 0.53, q)
    f = np.exp(-((d - 0.0008) / 0.0009) ** 2) * m; Z.col[k] += (A.lin(np.array(coul) / 255.0) - Z.col[k]) * m[:, None]; Z.col[k] += (0.075 * f)[:, None]; Z.rug[k] += (rug + 0.26 * (A.fbm(Z.P[k], 20.0, 3, 243) - 0.5) - Z.rug[k]) * m; Z.h[k] += 0.00018 * m


def rayures(Z, n, graine, sens=(0, 0, 1), long=(0.02, 0.08), larg=(0.0003, 0.0008), eclat=0.30, ou=None):
    """n rayures fines, tirées au hasard dans le sens de la marche à une vingtaine de degrés près : la matière y pâlit et y devient mate. ou(P) : où il en tombe (0 à 1)"""
    g = np.random.default_rng(graine); P = Z.P.astype(np.float32); p_ = None if ou is None else np.clip(ou(P), 0, 1); s_ = np.array(sens, float)
    if len(P) < 50: return
    for _ in range(n):
        for _ in range(12):
            i = int(g.integers(len(P)))
            if p_ is None or g.random() < p_[i]: break
        a, nn = P[i].astype(float), Z.N[i].astype(float); d = A._n(s_ + g.normal(0, 0.30, 3)); d = A._n(d - nn * (d @ nn)); l = g.uniform(*long); w = g.uniform(*larg); f = g.uniform(0.35, 1.0) * eclat; c = np.cross(nn, d) * g.uniform(-0.05, 0.05)
        k = np.where((np.abs(P - (a + d * l / 2)) < l * 0.6 + 0.004).all(1))[0]
        if not len(k): continue
        q = P[k] - a; t = np.clip(q @ d / l, 0, 1); e = np.linalg.norm(q - np.outer(t * l, d) - np.outer(np.sin(np.pi * t) * l, c), axis=1); m = A.marche(w + 0.0007, w * 0.4, e) * np.minimum(1, 0.35 + 3 * np.minimum(t, 1 - t)) * f; Z.col[k] += (0.80 - Z.col[k]) * m[:, None]; Z.rug[k] += (0.72 - Z.rug[k]) * np.minimum(m * 3, 1)


def vecu(Z, bord=None, frotte=None, n=30, graine=5, sens=(0, 0, 1), creux=None):
    """plastique teinté dans la masse qui a servi. Brillant inégal : lustré par plages, éteint là où la poussière a séché et où frottent bottes et genoux ; terre sombre dans les plis et le long des joints (creux), gouttes de boue
    séchées ; arêtes pâlies sur deux millimètres ; rayures franches. Rien n’y est éclairci par plages : la teinte du joueur multiplie, un voile clair tournait au corail"""
    a, b, c, M_ = A.fbm(Z.P, 5.5, 3, 151), A.fbm(Z.P, 27.0, 3, 157), A.bruit(Z.P, 175.0, 159), A.marche; v = M_(0.44, 0.64, a); Z.rug += 0.25 * v + 0.16 * (b - 0.5); Z.col *= (1 - 0.09 * v + 0.16 * (b - 0.5))[:, None]
    g = M_(0.74, 0.88, c) * M_(0.47, 0.60, A.fbm(Z.P, 8.0, 3, 161)); Z.rug += 0.26 * g; Z.col *= (1 - 0.24 * g)[:, None]
    if creux is not None: m = np.clip(np.clip(creux(Z.P), 0, 1) * (0.10 + 1.55 * b), 0, 1); Z.col *= (1 - 0.46 * m)[:, None]; Z.rug += 0.40 * m
    if bord is not None: e = A.dist_ligne(Z.P[:, [0, 2]].astype(float), bord, True)[0]; m = M_(0.0032, 0.0006, e) * (0.30 + 0.70 * M_(0.35, 0.60, b)); Z.col += (0.80 - Z.col) * (0.24 * m)[:, None]; Z.rug += 0.10 * m
    if frotte is not None: m = np.clip(frotte(Z.P), 0, 1) * M_(0.36, 0.62, b); Z.rug += 0.22 * m; Z.col *= (1 - 0.07 * m)[:, None]
    rayures(Z, n, graine, sens)


def crotte(Z, cartes, roue, bord, raides=(), ecrous=()):
    """dessous d’une aile : ses raidisseurs (lignes) et les écrous de ses vis (points), puis la boue séchée que jette la roue (x, demi-largeur, y et z de son axe), en éventail, épaisse en face du pneu, coulée en traînées, et un liseré
    plus propre au bord"""
    j = np.where(np.isin(Z.carte, cartes))[0]
    if not len(j): return
    P = Z.P[j].astype(float); x0, l, y0, z0 = roue; M_ = A.marche; an = np.arctan2(P[:, 2] - z0, P[:, 1] - y0); f = M_(l * 1.35, l * 0.35, np.abs(P[:, 0] - x0)); s_ = A.fbm(np.column_stack([P[:, 0], an * 0.055, 0 * an]), 85.0, 4, 251); g = A.fbm(P, 30.0, 4, 253); q = A.bruit(P, 210.0, 255); e = A.dist_ligne(P[:, [0, 2]], bord, True)[0]
    m = M_(0.36, 0.56, 0.40 * s_ + 0.28 * g + 0.34 * f) * (0.45 + 0.55 * f) * (0.25 + 0.75 * M_(0.006, 0.026, e)); m = np.clip(m + 0.35 * M_(0.66, 0.84, q) * (0.4 + f), 0, 1); t = A.lin(np.array((148, 145, 134)) / 255.0) * (0.70 + 0.62 * g)[:, None]
    Z.h[j] = 0.0          # les nervures du dessus n’y passent pas
    for L in raides: d_ = A.dist_ligne(P[:, [0, 2]], np.asarray(L)[:, [0, 2]])[0]; Z.h[j] += 0.0040 * M_(0.0075, 0.0045, d_); Z.occ[j] *= 1 - 0.35 * M_(0.0200, 0.0080, d_) * M_(0.0045, 0.0080, d_)
    for p in ecrous: d_ = np.hypot(P[:, 0] - p[0], P[:, 2] - p[2]); k_ = M_(0.0092, 0.0084, d_); Z.col[j] += (0.150 - Z.col[j]) * k_[:, None]; Z.rug[j] += (0.45 - Z.rug[j]) * k_; Z.h[j] += 0.0014 * k_ + 0.0030 * M_(0.0056, 0.0048, d_); Z.occ[j] *= 1 - 0.45 * M_(0.0135, 0.0092, d_) * (1 - k_)
    Z.col[j] += (t - Z.col[j]) * (0.90 * m)[:, None]; Z.h[j] += 0.0014 * m * (0.35 + g) + 0.0005 * m * q
    Z.rug[j] += (0.93 - Z.rug[j]) * m; Z.sale[j] -= 0.2


def moulure(M, G, c, ou, recul=0.0150, larg=0.0075, haut=0.0020):
    """moulure de moulage qui double le bord roulé d’une tôle, à quinze millimètres de lui, là où ou(contour) est vrai"""
    k = np.asarray(ou(c), bool); i = int(np.where(~k)[0][0]) if (~k).any() else 0; o = np.roll(c - A._dehors(c) * recul, -i, 0)[np.roll(k, -i)]; M.nervure(G.p(lisse(o, pas=0.014)), larg, haut, plat=0.25)


def avis(M, S, r, k, cote, l, h, titre, lignes=(), bande=(226, 176, 28)):
    """étiquette d’usine (l × h mm), posée d’un seul côté sur une tôle qui a son reflet : son texte se lit. La choisir là où la tôle est plate : à cheval sur un pli de la maille, elle serait percée"""
    p, n = S.en(r, k); p, n = p * V(cote, 1, 1), n * V(cote, 1, 1); n = n if n[1] > 0 else -n; m = repere(p, V(1, 0, 0) - n * n[0], np.cross(n, V(1, 0, 0) - n * n[0])); B = Maille(); B.ajoute(M, None if cote > 0 else MIROIR); Q = Maille('etiquette', 1.0); Q.pastille(B, m, l / 1000, h / 1000, A.etiquette(titre, lignes, l, h, bande), nx=3, ny=2, ecart=0.0010); E.pose(Q, loin=0)


def galbees(a, b, h=0.0026):
    """deux lignes de plus au travers d’un grand panneau, du bord a à la crête b, à peine bombées : avec une seule, les reflets s’y brisaient en étoile"""
    return [a + (b - a) * t + (0, h, 0) for t in (0.36, 0.72)]


def ailes():
    q = AV_; M = Maille('capotAv', 1.15)
    S, G, c = ailes.av = voilure(M, [q['bord'], *galbees(q['bord'], q['crete']), (q['crete'], 0.007), -0.0030, (q['creux'], 0.020, 2), 0.0015, (q['epaule'], 0.009), q['arete'], q['echine']], (0.050, 0.045, 0, 0), axe=True, virage=lambda p: 10.0 if p[0] > 0.38 else 14.0)
    for k in range(4): M.rainure([S.en(r_, 2.62 + 0.46 * k + 0.20 * (10.0 - r_))[0] for r_ in np.linspace(9.85, 8.35, 7)], 0.0170, 0.0070, 0.96)                                        # ouïes du radiateur au flanc du capot
    M.vis([S.en(*q_)[0] for q_ in ((6.9, 4.7), (6.9, 1.3), (1.7, 5.35), (12.55, 5.55))], None, 0.0062, 'btr'); M.vis([S.en(*q_)[0] for q_ in ((1.5, 5.76), (4.4, 5.78), (6.2, 5.80))], None, 0.0058, 'btr')
    haut = lambda P: A.marche(0.84, 0.90, P[:, 1]) * A.marche(-0.50, -0.38, P[:, 2]); bande = lambda P: A.marche(0.062, 0.052, np.abs(P[:, 0]))
    vallee, joint = S.ligne(7.0, 0, 6, 70), S.travers(5.86, 4.0, 10.6, 40); sale_ = lambda P: np.maximum(A.marche(0.034, 0.004, A.dist_ligne(P, vallee)[0]), 0.9 * A.marche(0.016, 0.002, A.dist_ligne(P, joint)[0])); moulure(M, G, c, lambda c: c[:, 0] > 0.225)
    envers = [i for i, q_ in enumerate(M.cartes) if q_['mat'] == 'envers']
    raides = S.ligne(3.6, 0.7, 5.3, 40), S.ligne(1.2, 0.9, 5.2, 40); vis_ = [S.en(*q_)[0] for q_ in ((6.9, 4.7), (6.9, 1.3), (1.7, 5.35))]
    def livree(Z): ajours(Z); vecu(Z, c, haut, 34, 5, creux=sale_); [aplat(Z, q_, use=u_) for q_, u_ in zip(PATTE_AV + [BANDE], (((0.498, -0.462, 0.016), (0.470, -0.736, 0.007)), ((0.455, -0.560, 0.012),), ()))]; rayures(Z, 18, 23, (0, 0, 1), (0.02, 0.08), (0.0003, 0.0007), 0.10, bande); crotte(Z, envers, (XAV, 0.090, YAV, ZAV), c, raides, vis_)
    M.peinture = livree; avis(M, S, 5.9, 4.6, -1, 62, 38, 'ATTENTION', ['CASQUE OBLIGATOIRE', 'UN SEUL PILOTE']); M.symetrie(); E.pose(M)
    q = AR_; M = Maille('aileAr', 1.15); Sr, Gr, cr = ailes.ar = voilure(M, [q['bord'], *galbees(q['bord'], q['crete']), (q['crete'], 0.0050), -0.0030, (q['creux'], 0.016, 2), 0.0010, q['selle']], (0.045, 0.060, 0.012, 0.012), virage=lambda p: 8.0 if p[1] < 0.42 and p[0] > 0.34 else 12.0)
    M.vis([Sr.en(*q_)[0] for q_ in ((7.6, 2.4), (7.6, 4.9), (1.4, 0.45), (7.2, 6.6))], None, 0.0062, 'btr'); M.nervure(Sr.ligne(5.0, 1.35, 4.05, 50), 0.0200, 0.0026); moulure(M, Gr, cr, lambda c: (c[:, 0] > 0.262) & (c[:, 1] < 0.86)); [M.nervure([Sr.en(r_, k_)[0] for r_ in np.linspace(0.60, 1.95, 9)], 0.0110, 0.0030) for k_ in (1.10, 1.60, 2.10)]          # moulée dans la tôle : une longue nervure entre creux et crête, trois autres au talon de la botte
    vallee_, joint_ = Sr.ligne(7.0, 0, 7, 70), Sr.ligne(10.0, 0, 7, 70); sale_r = lambda P: np.maximum(A.marche(0.034, 0.004, A.dist_ligne(P, vallee_)[0]), A.marche(0.022, 0.002, A.dist_ligne(P, joint_)[0])); envers_ = [i for i, q_ in enumerate(M.cartes) if q_['mat'] == 'envers']; botte = lambda P: A.marche(0.50, 0.26, P[:, 2]) * A.marche(0.80, 0.66, P[:, 1])
    raides_ = Sr.ligne(4.2, 1.2, 6.3, 40), Sr.ligne(1.6, 1.2, 6.2, 40), Sr.ligne(8.4, 1.0, 6.4, 40); vis_r = [Sr.en(*q_)[0] for q_ in ((7.6, 2.4), (7.6, 4.9), (1.4, 0.45), (7.2, 6.6))]
    M.peinture = lambda Z: [vecu(Z, cr, botte, 44, 11, (0.3, 0, 1), creux=sale_r)] + [aplat(Z, q_, use=u_) for q_, u_ in zip(PATTE_AR, (((0.526, 0.566, 0.013), (0.222, 0.806, 0.008)), ((0.488, 0.540, 0.012),)))] + [crotte(Z, envers_, (XAR, 0.125, YAR, ZAR), cr, raides_, vis_r)]; avis(M, Sr, 4.5, 6.1, 1, 52, 32, 'PRESSION PNEUS', ['AV 0,30 BAR', 'AR 0,28 BAR'], (196, 196, 192)); E.paire(M)
    # bavettes de plastique noir, derrière la roue avant : glissées de 16 mm sous l’aile, sous son bord roulé, elles suivent son bord sans le toucher
    M = Maille('bavette', 0.9); h = []
    for r_ in (0.76, 2.57, 3.97, 5.18, 6.39, 7.60):                                                         # le long du bord arrière de l’aile, à 15 mm de lui
        l = S.points([r_], np.linspace(4.6, 6, 60))[0]; d_ = np.linalg.norm(l - l[-1], axis=1); k = 4.6 + 1.4 * float(np.interp(-0.015, -d_, np.linspace(0, 1, 60))); p, n = S.en(r_, k); n = n if n[1] > 0 else -n; h.append(p - n * 0.0163)
    h = np.array(h); bas = V((0.404, 0.546, -0.352), (0.334, 0.550, -0.340), (0.262, 0.578, -0.346)); f = Galbe('xy', [(p[0], p[1], p[2]) for p in np.vstack([h, bas, (h[[0, 3, 5]] + bas) / 2 + V((0, 0, 0.012), (0, 0, 0.020), (0, 0, 0.012))])], sens=1, lisser=1e-6)          # creuse vers la roue, comme un vrai passage de roue
    M.decoupe(f, trace([h[:, :2], (0.2560, 0.5740, 0.040), (0.334, 0.5470, 0.060), (0.4100, 0.5410, 0.040)], 3), 'noir', pas=0.0, r=0.0020, prof=0.0055, points=[(0.262, 0.640), (0.300, 0.644), (0.300, 0.604), (0.344, 0.620), (0.344, 0.580), (0.388, 0.590)])
    for u in (0.24, 0.42, 0.60, 0.78): M.nervure(f.p(np.array([(0.222 + 0.200 * u, 0.664 - 0.052 * u), (0.268 + 0.130 * u, 0.580 - 0.022 * u)])), 0.015, 0.0048)
    M.vis(f.p(np.array([(0.276, 0.594), (0.392, 0.562)])), None, 0.0055, 'agrafe'); E.paire(M)
    # garde-talon : un arceau d’aluminium au bout du marchepied, son filet tendu dedans
    M = Maille('garde_talon', 0.9); P = lisse(coude(NERF, (0, 0.10, 0.055, 0.055, 0.055, 0.055, 0.10, 0), 1)[7:], 60); pied = lambda q: P[np.linalg.norm(P - q, axis=1).argmin()]; B_ = V(pied((0.276, 0.290, 0.275)), (0.286, 0.486, 0.252), (0.428, 0.476, 0.268), pied((0.494, 0.322, 0.311))); M.tube(coude(B_, (0, 0.045, 0.060, 0), 3), 0.0080, 6, 'alu_tube'); g = lambda u, v: B_[0] * (1 - u) * (1 - v) + B_[3] * u * (1 - v) + B_[1] * (1 - u) * v + B_[2] * u * v
    boucles = []
    for u, x_ in ((0.23, 0.310), (0.51, 0.385), (0.78, 0.460)): a, b = pied((x_, 0.300, 0.290)) + (0, 0.0115, -0.002), g(u, 1.0); x = A._n(B_[3] - B_[0]) * 0.0125; M.nappe(Nappe([[a - x, b - x], [a + x, b + x]]), 1, 1, 'sangle'); boucles.append(b)          # en bas, au droit des sangles du marchepied
    for v in (0.40, 0.70): a, b = g(0.0, v), g(1.0, v); x = V(0, 0.0125, -0.003); M.nappe(Nappe([[a - x, b - x], [a + x, b + x]]), 1, 1, 'sangle', inverse=True); boucles += [a, b]
    def bouclees(Z): k = np.max([A.marche(0.0172, 0.0156, np.linalg.norm(Z.P - q, axis=1)) for q in boucles], 0) * np.isin(Z.carte, alu); Z.col += (A.lin(np.array((36, 36, 37)) / 255.0) - Z.col) * k[:, None]; Z.h += 0.0014 * k; Z.rug += (0.85 - Z.rug) * k
    alu = [i for i, c in enumerate(M.cartes) if c['mat'] == 'alu_tube']; M.peinture = bouclees; E.paire(M)


def selle():
    """assise plate et longue : dessus tendu, flancs qui rentrent sous l’arête ; étroite aux genoux, relevée au bout"""
    z = np.array((-0.064, -0.030, 0.060, 0.170, 0.300, 0.430, 0.560, 0.668, 0.706, 0.722)); yc = np.array((0.886, 0.872, 0.832, 0.8105, 0.8120, 0.8240, 0.8400, 0.8520, 0.8440, 0.8240)); w = np.array((0.046, 0.060, 0.082, 0.106, 0.126, 0.134, 0.131, 0.119, 0.105, 0.094))
    yb = np.array((0.826, 0.806, 0.776, 0.762, 0.768, 0.778, 0.788, 0.796, 0.794, 0.782)); wb = np.array((0.084, 0.093, 0.106, 0.118, 0.131, 0.137, 0.134, 0.123, 0.112, 0.103)); p = lambda x, y: np.column_stack([x + 0 * z, y, z]); M = Maille('selle', 1.35)
    selle.S = tendu(M, [p(wb, yb), 0.0030, (p(w, yc - 0.004), 0.020, 2), 0.0030, p(0, yc)], [1, 1, 2, 2, 1, 1, 1, 1, 1], 'skai', bords='adf', r={'a': 0, 'd': 0, 'f': 0}, prof=0.010); S = selle.S
    M.couture(lisse([S.en(4.35, k)[0] for k in np.linspace(0.25, 6.55, 22)] + [S.en(4.62, 6.86)[0], S.en(5.15, 6.93)[0], S.en(5.998, 6.95)[0]], 70), 0.0060, (108, 107, 104), 0.0013); M.couture([S.en(1.55, k)[0] for k in np.linspace(0.25, 7.75, 60)], 0.0060, (108, 107, 104), 0.0013); M.rainure(lisse([S.en(4.15, k)[0] for k in np.linspace(0.05, 6.75, 22)] + [S.en(4.45, 7.04)[0], S.en(5.10, 7.11)[0], S.en(5.998, 7.13)[0]], 70), 0.0030, 0.0014, 0.35)
    for k in np.linspace(2.15, 5.9, 19): M.nervure([S.en(q, k)[0] for q in np.linspace(4.55, 6.0, 5)], 0.0085, 0.0016)
    M.symetrie(); i = [1, 2, 3, 5, 7, 8]; M.nappe(Nappe([np.column_stack([sg * (wb[i] - 0.0035), yb[i] + 0.0045, z[i]]) for sg in (1, -1)]), 1, 1, 'dessous', dens=0.45); E.pose(M)          # son fond de plastique noir


def reservoir():
    """couvercle de réservoir étroit, entre capot et selle ; bouchon et sa mise à l’air, soufflet de la colonne"""
    z = np.array((-0.358, -0.290, -0.210, -0.130, -0.066)); p = lambda x, y: np.column_stack([x, y, z]); M = Maille('reservoir', 1.3)
    reservoir.S = tendu(M, [p((0.1215, 0.1212, 0.1162, 0.1057, 0.0885), (0.854, 0.857, 0.850, 0.832, 0.808)), (p((0.1145, 0.1150, 0.1110, 0.1000, 0.0820), (0.9025, 0.911, 0.905, 0.880, 0.844)), 0.012, 2), 0.0015, (p((0.068, 0.068, 0.065, 0.058, 0.046), (0.9345, 0.945, 0.940, 0.914, 0.8745)), 0.008), p((0, 0, 0, 0, 0), (0.9420, 0.952, 0.948, 0.923, 0.882))], [1, 2, 2, 1], 'noir_satin', bords='adf', r=0, prof=0.012); S = reservoir.S
    M.nappe(Nappe([V((0.0885, 0.790, -0.092), (0.0875, 0.815, -0.092), (0.082, 0.851, -0.092), (0.046, 0.881, -0.092), (0, 0.889, -0.092)), V((0.084, 0.778, -0.034), (0.0805, 0.798, -0.034), (0.0700, 0.821, -0.034), (0.044, 0.857, -0.034), (0, 0.8620, -0.034))], plis_k=[1, 2, 3]), 1, 1, 'noir_mat')      # par le joint de la selle on voit du noir, pas le sol
    M.nervure(S.ligne(4.0, 0.30, 3.75, 40), 0.0110, 0.0022); M.rainure(S.ligne(4.45, 0.30, 3.75, 40), 0.0030, 0.0014, 0.35); M.vis([S.en(4.05, 0.13)[0], S.en(3.9, 3.88)[0]], None, 0.0060, 'btr')          # moulures le long du genou, vis de fixation
    M.rainure([(0.0530 * math.cos(a), S.en(6.5, 2.17)[0][1], -0.196 + 0.0530 * math.sin(a)) for a in np.linspace(-np.pi / 2, np.pi / 2, 25)], 0.0060, 0.0024, 0.55); M.symetrie(); E.pose(M)                     # collerette du bouchon
    M = Maille('bouchon', 1.6); m = viser(V(0, 0.9455, -0.196), V(0, 0.9455, -0.196) + A._n(V(0, 1, 0.16))); M.tour([(0.043, 0), (0.0415, 0.0045), (0.0365, 0.005), (0.0360, 0.020), (0.0325, 0.024), (0, 0.0255)], 14, 'noir', m, vif=40, mats=['noir_lisse'] * 2 + ['noir'] * 3)
    for k in range(14): a = 2 * math.pi * (k + 0.5) / 14; M.rainure([app(m, (0.0365 * math.cos(a), 0.0365 * math.sin(a), q)) for q in (0.006, 0.0215)], 0.0060, 0.0024, 0.45)
    M.tube(lisse([app(m, (0, 0, 0.024)), app(m, (0.002, 0.002, 0.048)), app(m, (0.020, 0.008, 0.055)), app(m, (0.050, 0.010, 0.040)), app(m, (0.070, 0.006, 0.004)), V(0.0930, 0.915, -0.190)], 9), 0.0040, 4, 'caoutchouc'); K = Maille('bouchon_loin'); K.tour([(0.0415, 0), (0.0365, 0.022), (0, 0.025)], 6, 'noir', m, vif=40); E.pose(M, loin=A.de_loin(K, M))
    M = Maille('soufflet', 1.0); c = COL - DIR * 0.083; M.tour([(0.040, -0.004), (0.0320, 0.0085), (0.0225, 0.0150), (0.0130, 0.024)], 8, 'caoutchouc', viser(c, COL, (0, 0, -1)), vif=60, bande=True); E.pose(M)


FLANC = {k: np.array(v, float) for k, v in dict(
    haut=[(0.1232, 0.8670, -0.3620), (0.1262, 0.8700, -0.2880), (0.1205, 0.8630, -0.2050), (0.1095, 0.8440, -0.1250), (0.0975, 0.8170, -0.0500), (0.0990, 0.8080, -0.0080)],
    pli=[(0.1490, 0.7960, -0.3630), (0.1810, 0.7850, -0.2900), (0.1850, 0.7850, -0.2080), (0.1640, 0.7950, -0.1200), (0.1330, 0.7970, -0.0440), (0.1175, 0.7940, 0.0050)],
    bas=[(0.1660, 0.6860, -0.3640), (0.1720, 0.6640, -0.2960), (0.1750, 0.6960, -0.2120), (0.1540, 0.7430, -0.1200), (0.1275, 0.7660, -0.0380), (0.1235, 0.7640, 0.0120)]).items()}


def ouies():
    """flancs entre capot et selle, en deux pièces : la tôle teintée affleure le réservoir et se replie sous sa ligne ; dessous, l’écope noire du radiateur, qui porte le nom"""
    q = FLANC; M = Maille('flanc', 1.4); ouies.S = tendu(M, [q['haut'], 0.0020, (q['pli'], 0.007), q['pli'] + (q['bas'] - q['pli']) * 0.20], [1, 2, 2, 1, 1], 'livree', bords='azd', r={'z': 0.0016, 'a': 0, 'd': 0}, prof=0.0030, inverse=False); S = ouies.S; h = q['haut'][:5]; M.nappe(Nappe([h + (-0.0110, -0.0125, 0), h - (0.0012, 0.0016, 0)]), 1, 1, 'noir_mat', inverse=False)          # le jeu entre flanc et réservoir a un fond ; le retour du bord est court : plus long, il repasse au travers de sa propre pointe
    M.vis([S.en(1.0, 0.25)[0], S.en(1.0, 4.2)[0]], None, 0.0062, 'btr'); M.peinture = lambda Z: vecu(Z, None, lambda P: A.marche(-0.26, -0.10, P[:, 2]), 14, 31, creux=lambda P: A.marche(0.012, 0.002, A.dist_ligne(P, S.ligne(0.0, 0, 5, 60))[0])); E.paire(M)
    d = q['bas'] - q['pli']; a = q['pli'] + d * 0.12 - (0.0055, 0, 0); b = q['bas'].copy()
    for sg in (1, -1):
        M = Maille('ecope_' + 'GD'[sg > 0], 1.4); o = Maille(); S = tendu(o, [a, -0.0030, b], [1, 2, 2, 1, 1], 'noir', bords='zdf', r=0.0025, prof=0.008, inverse=False, dos='dessous', lache=(2, 2), ep=0.0065)
        for k in range(3): o.rainure([S.en(r_, 0.26 + 0.24 * k + 0.10 * (1 - r_))[0] for r_ in (0.45, 1.0, 1.65)], 0.0150, 0.0060, 0.95)
        M.ajoute(o, None if sg > 0 else MIROIR); g = lambda r_, k: S.en(r_, k)[0] * (sg, 1, 1); p, n = g(0.92, 2.02), S.en(0.92, 2.02)[1] * (sg, 1, 1); av_ = A._n(g(0.92, 1.4) - g(0.92, 2.6)) * sg; av_ = A._n(av_ - n * (av_ @ n)); t = A.ecrire('SAUTERELLE', 110, 1.3, 0.20, (214, 213, 207), 1.0)
        M.autocollant(repere(p, av_, np.cross(n, av_)), 0.172, 0.172 * t.shape[0] / t.shape[1], t, epais=0.016, relief=0.0); M.peinture = ajours; E.pose(M)


# --------------------------------------------------------------------- la tête : lame, masque noir, deux yeux étroits
FACE = Galbe('xy', [(0, 0.740, -0.8720), (0, 0.670, -0.8860), (0, 0.600, -0.8780), (0.100, 0.765, -0.8520), (0.100, 0.700, -0.8660), (0.100, 0.620, -0.8580), (0.200, 0.785, -0.8230), (0.200, 0.730, -0.8370), (0.160, 0.660, -0.8420), (0.240, 0.775, -0.8080)], sens=-1, sym=True, lisser=1e-6)
OEIL = trace([(0.0540, 0.6745, 0.010), (0.1180, 0.6845, 0.030), (0.1820, 0.7160, 0.030), (0.2150, 0.7640, 0.006), (0.1240, 0.7420, 0.050), (0.0570, 0.7250, 0.010)], 2); OEIL = fin(OEIL, 0.0006)
CUV = ((0.0935, 0.7098, 0.0190), (0.1475, 0.7270, 0.0146))                                      # centre et rayon des deux projecteurs


def membrane(c, pas=0.0015):
    """hauteur (0 au bord, 1 au plus haut) d’une membrane tendue sur le contour c et gonflée : bombé sans une ligne de cassure, donc des reflets sans éclats → h(x, y)"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import spsolve
    from scipy.interpolate import RectBivariateSpline
    a = c.min(0) - 3 * pas; x, y = (np.arange(int((c[:, i].max() - a[i]) / pas) + 5) * pas + a[i] for i in (0, 1)); X, Y = np.meshgrid(x, y, indexing='ij'); P = np.column_stack([X.ravel(), Y.ravel()]); k = A.dedans(P, c).reshape(X.shape); n = int(k.sum()); r = np.full(X.shape, -1); r[k] = np.arange(n); i, j = np.nonzero(k); I, J, V_ = [np.arange(n)], [np.arange(n)], [np.full(n, 4.0)]
    for u, v in ((1, 0), (-1, 0), (0, 1), (0, -1)): q = r[i + u, j + v]; m = q >= 0; I.append(np.arange(n)[m]); J.append(q[m]); V_.append(np.full(m.sum(), -1.0))
    s = spsolve(coo_matrix((np.concatenate(V_), (np.concatenate(I), np.concatenate(J))), (n, n)).tocsr(), np.ones(n)); H = np.zeros(X.shape); H[k] = s / s.max(); d = A.dist_ligne(P, c, True)[0].reshape(X.shape); H = np.where(k, H, -d * 2 / 0.024)          # au-delà du bord, la même pente vers l’arrière : la dérivée y reste franche
    f = RectBivariateSpline(x, y, H, kx=3, ky=3, s=len(x) * len(y) * 2e-5); return lambda a, b: f.ev(a, b)


def trait(M, P, l, h, vers, coeur, bord, dens):
    """guide de lumière : un jonc à trois pans dont seul celui du milieu éclaire. Rend la carte du cœur"""
    f0, c0, k = len(M.f), len(M.cartes), len(P) - 1; M.jonc(P, l, h, vers, 3, coeur, dens=dens); b = [M.carte(bord, dens), None, M.carte(bord, dens)]; M.c[f0:f0 + 3 * k] = [c0 if j == 1 else b[j] for _ in range(k) for j in range(3)]
    for i in (c0 + 1, c0 + 2): M.cartes[i]['mat'] = bord
    return c0


def diodes(Z, carte, L, pas, axes=(0, 1)):
    """le cœur d’un trait de lumière : clair au milieu, des cellules régulières qu’une fine cloison sépare"""
    j = np.where(Z.carte == carte)[0]
    if not len(j): return
    e, s_, _ = A.dist_ligne(Z.P[j][:, list(axes)].astype(float), L); q = np.abs((s_ / pas) % 1 - 0.5) * pas; Z.col[j] *= ((0.42 + 0.58 * np.exp(-(e / 0.0019) ** 2)) * (1 - 0.55 * A.marche(pas / 2 - 0.0012, pas / 2 - 0.0003, q)))[:, None]


def tete():
    c = V((0, 0.7340, -0.9000), (0, 0.7080, -0.9120), (0, 0.6720, -0.9170), (0, 0.6360, -0.9120), (0, 0.6040, -0.8990)); s = V((0.0370, 0.7360, -0.8890), (0.0350, 0.7080, -0.8970), (0.0310, 0.6720, -0.9010), (0.0245, 0.6360, -0.8990), (0.0150, 0.6040, -0.8920)); m = V((0.0060, 0, 0.0010),) + c
    M = Maille('lame', 1.4); tendu(M, [s, 0.0015, (m, 0.0030), c], [2, 1, 1, 1], 'livree', bords='a', r=0.003, prof=0.009, inverse=False); M.peinture = lambda Z: vecu(Z, None, None, 9, 41); M.symetrie(); E.pose(M)
    M = Maille('masque', 1.2); ext = trace([(0, 0.5985), (0.060, 0.5985, 0.01), (0.128, 0.6240, 0.02), (0.178, 0.6700, 0.02), (0.2250, 0.7420, 0.015), (0.2340, 0.7780, 0.006), (0.110, 0.7560), (0.036, 0.7380), (0, 0.7355)], 1)
    ou = [np.array([(0.0545 + 0.026 * k, 0.6315 + 0.0060 * k), (0.0650 + 0.026 * k, 0.6315 + 0.0060 * k), (0.0835 + 0.026 * k, 0.6605 + 0.0070 * k), (0.0730 + 0.026 * k, 0.6605 + 0.0070 * k)]) for k in range(3)]; ou = [trace(q, 1) for q in ou]                   # trois ouïes percées, comme des mandibules
    M.decoupe(FACE, ext, 'noir', trous=[OEIL, *ou], pas=0.0, r=0.0028, prof=0.014, axe=True); q = lambda *l: FACE.p(np.array(l)); fd = lambda *l: q(*l) + V(0, 0, 0.0135); n_ = Nappe([fd((0.048, 0.624), (0.146, 0.640)), fd((0.066, 0.668), (0.158, 0.690))]); M.nappe(n_, 1, 1, 'noir_mat', inverse=n_.en(0.5, 0.5)[1][2] > 0)      # et leur fond
    M.vis([q(p)[0] for p in ((0.1720, 0.6880), (0.0400, 0.6120), (0.2215, 0.7610))], None, 0.0060, 'btr', (62, 62, 64))
    M.peinture = ajours; M.symetrie(); E.pose(M)
    # optique : platine brillante, deux paraboles à facettes et leur lentille, trait de jour sous la paupière ; glace bombée
    M = Maille('optique', 1.8); d = A._dehors(OEIL); n = FACE.n(OEIL); h = FACE.p(OEIL); K = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) + 0.018, sens=-1); bo = OEIL - d * 0.004; fo = K.p(bo); c = M.carte('noir_lisse', 1.0, True); a, b = [M.som(p - q_ * 0.012) for p, q_ in zip(h, n)], [M.som(p) for p in fo]; k = len(OEIL)
    for i in range(k): M.face((a[i], b[i], b[(i + 1) % k], a[(i + 1) % k]), c)
    G = lisse([(0.0618, 0.6804), (0.1165, 0.6890), (0.1790, 0.7203), (0.2050, 0.7565)], 8); M.decoupe(K, bo, 'noir_lisse', trous=[cercle(r * 1.03, 12, x, y, 18) for x, y, r in CUV], pas=0.0, r=0.0, prof=0.0, lignes=[G]); paraboles = []
    for x, y, r in CUV:
        p, nn = K.p((x, y))[0], K.n((x, y))[0]; m = viser(p, p + nn); paraboles.append((p, nn, r)); M.tour([(r * 1.05 + 0.0006, 0.0012), (r * 0.84, -0.0075), (r * 0.55, -0.0135)], 16, 'reflecteur', m, vif=32, bande=True); M.tour([(r * 0.57, -0.0140), (r * 0.42, -0.0052), (0, -0.0022)], 10, 'lentille', m, vif=85)                 # parabole, et une vraie lentille bombée
    P = K.p(G) + K.n(G) * 0.0018; led = trait(M, P, np.linspace(0.0068, 0.0050, len(G)), np.linspace(0.0032, 0.0026, len(G)), K.n(G), 'led', 'led_bord', 1.5); mi, ve = ([i for i, q_ in enumerate(M.cartes) if q_['mat'] == n_] for n_ in ('reflecteur', 'lentille'))               # le guide de jour suit le bord d’en bas, sous les cuvettes
    def coeur(Z):
        """trait de jour ; paraboles à facettes (deux couronnes décalées de seize coussins) : chacune renvoie un morceau de ciel ou de sol ; lentille sombre, un anneau clair là où le verre s’épaissit"""
        diodes(Z, led, G, 0.0070)
        for p, nn, r in paraboles:
            j = np.where(np.isin(Z.carte, mi + ve) & (np.linalg.norm(Z.P - p, axis=1) < r * 1.35))[0]; q = Z.P[j] - p; x = A._n(np.cross(nn, (0, 1.0, 0))); y = np.cross(x, nn); u, v = q @ x, q @ y; ra = np.hypot(u, v) / r; an = np.arctan2(v, u) / (2 * np.pi) * 16; co = ra > 0.80; f = np.abs((an + 0.5 * co) % 1 - 0.5) * 2; k = np.floor(an + 0.5 * co); al = A.bruit(np.column_stack([k * 7.31, 3.7 * co + r * 100, 0 * k]), 1.0, 271)
            me = np.isin(Z.carte[j], mi); Z.col[j] = np.where(me[:, None], np.clip(0.16 + 0.80 * A.marche(0.30, 0.62, al) * (0.55 + 0.45 * np.clip(v / r + 0.5, 0, 1)) - 0.40 * A.marche(0.90, 0.99, f), 0.05, 0.9)[:, None] * np.ones(3), Z.col[j] * (0.30 + 1.9 * np.exp(-((ra - 0.40) / 0.035) ** 2))[:, None]); Z.h[j] += np.where(me, 0.0006 * (1 - f * f), 0.0)
    M.peinture = coeur; nz = V(0.10, 0.05, -1); av = lambda P, e: K.p(np.atleast_2d(np.asarray(P, float)[:, :2])) + V(0, 0, -e); f = [('noir_lisse', av(OEIL + d * 0.002, 0.012)[::2], nz)] + [(q_, av(cercle(r * w, 6, x, y, 15), e), nz) for x, y, r in CUV for q_, w, e in (('reflecteur', 0.96, 0.0145), ('lentille', 0.62, 0.0160))]
    f += [('led', av(np.array([p + V(0, 0.005), q_ + V(0, 0.005), q_ - V(0, 0.004), p - V(0, 0.004)]), 0.017), nz) for p, q_ in zip(G[[0, 2, 5]], G[[2, 5, 7]])]; E.paire(M, loin=A.plaques_loin(M, f))
    M = Maille('glace', 0.9); g_ = OEIL - d * 0.0020; h_ = membrane(g_); D = Galbe('xy', lambda x, y: FACE.h(np.column_stack([x, y])) - 0.0006 - 0.0078 * h_(x, y), sens=-1); q = np.array(Polygon(OEIL).buffer(-0.0090, join_style=1, quad_segs=1).simplify(0.0010).exterior.coords); M.decoupe(D, g_, 'verre', pas=0.0170, lignes=[q], r=0.0, prof=0.0, bords=False); E.paire(M, loin=0)          # bombée de huit millimètres : elle prend le ciel en haut et le sol en bas, d’une seule ligne
    # conduit d’air : du masque au radiateur, derrière les tubes ; il ferme le jour
    M = Maille('conduit', 0.62); ST = np.array([(-0.8500, 0.0790, 0.0990, 0.4970, 0.7110), (-0.8360, 0.0790, 0.0990, 0.4970, 0.7110), (-0.8310, 0.0755, 0.0960, 0.5000, 0.7095), (-0.7000, 0.0690, 0.0930, 0.5270, 0.7015), (-0.5600, 0.0760, 0.0970, 0.5180, 0.7030), (-0.4700, 0.1010, 0.1080, 0.4900, 0.7150)])      # z, demi-largeurs et hauteurs, en bas puis en haut
    inc = lambda z, y: 0.351 * A.marche(-0.60, -0.47, z) * (y - 0.602) + 0.15 * A.marche(-0.79, -0.85, z) * (y - 0.486)          # la sortie est dans le plan du radiateur, l’entrée recule sous les optiques
    def coupe(q, c=0.017, e=0.0): z, xb, xh, yb, yh = q; return [(x, y, z + inc(z, y)) for x, y in ((-xb + c, yb + e), (xb - c, yb + e), (xb - e, yb + c), (xh - e, yh - c), (xh - c, yh - e), (-xh + c, yh - e), (-xh + e, yh - c), (-xb + e, yb + c))]
    M.anneaux([coupe(q) for q in ST], 'noir', vif=50); M.anneaux([coupe(q, 0.017, 0.004) for q in (ST[0], (-0.8000, *[np.interp(-0.8000, ST[:, 0], ST[:, i]) for i in range(1, 5)]))], 'noir_mat', vif=50, dedans=True, bouts='f')
    def flanc(z, y): q = [np.interp(z, ST[:, 0], ST[:, i]) for i in range(1, 5)]; t = np.clip((y - q[2] - 0.017) / (q[3] - q[2] - 0.034), 0, 1); return V(q[0] + (q[1] - q[0]) * t, y, z + inc(z, y))
    L = [flanc(z, 0.618 + 0.10 * (z + 0.83)) for z in np.linspace(-0.828, -0.476, 16)]
    for sg in (V(1, 1, 1), V(-1, 1, 1)):                                                          # joint des deux coquilles et ses agrafes, nervures du dessous, ouïes d’extraction à la sortie
        M.rainure([q * sg for q in L], 0.0034, 0.0020, 0.55); M.nervure([q * sg + (0, 0.0065, 0) for q in L], 0.0070, 0.0026); M.vis([flanc(z, 0.618 + 0.10 * (z + 0.83)) * sg for z in (-0.775, -0.640, -0.520)] + [flanc(-0.843, y) * sg for y in (0.535, 0.680)], sg * (1, 0, 0), 0.0075, 'agrafe')
        for z in (-0.795, -0.745, -0.695, -0.645): M.nervure([flanc(z, 0.548) * sg, flanc(z + 0.020, 0.598) * sg], 0.0130, 0.0038)
        for k in range(4): M.rainure([flanc(-0.590 + 0.027 * k, 0.548 - 0.006 * k) * sg, flanc(-0.570 + 0.027 * k, 0.608 - 0.004 * k) * sg], 0.0120, 0.0055, 0.95)
    for y in (0.523, 0.551, 0.579): M.boite((0.1504 + 0.222 * (y - 0.514), 0.0085, 0.018), T(0, y, -0.838 + 0.15 * (y - 0.486)) @ R((1, 0, 0), 16), 'noir', sans='xXZ')
    for sx in (-1, 1): M.boite((0.0190, 0.0200, 0.0130), T(sx * 0.1015, 0.6840, -0.5580), 'caoutchouc', sans='xX')          # ses plots, aux montants du cadre
    M.peinture = ajours; K = Maille('conduit_loin'); K.anneaux([[(x, y, z) for x, y in ((-xb, yb), (xb, yb), (xh, yh), (-xh, yh))] for z, xb, xh, yb, yh in ST[[0, 3, 5]]], 'noir', vif=20); E.pose(M, loin=A.de_loin(K, M))

def pare_chocs():
    """boucle légère d’aluminium, plaque ajourée"""
    M = Maille('pare_chocs', 1.0); r = 0.0125; M.tube(coude([(0.0697, 0.3410, -0.8355), (0.086, 0.410, -0.906), (0.116, 0.500, -0.9310), (0.1240, 0.5720, -0.9290), (0, 0.5740, -0.9325)], (0, 0.05, 0.05, 0.045, 0), 4), r, 7, 'alu_tube'); M.tube([(0.0980, 0.4450, -0.9165), (0, 0.4450, -0.9200)], 0.0105, 6, 'alu_tube'); soudure(M, V(0.0920, 0.4450, -0.9170), V(-1, 0, 0), 0.0105)
    G = Galbe('xy', lambda x, y: -0.9195 - 0.10 * (y - 0.447), sens=-1); M.decoupe(G, trace([(0, 0.452), (0.0880, 0.452, 0.010), (0.1100, 0.5640, 0.010), (0, 0.5640)], 1), 'alu_mat', trous=[trace([(0.018, 0.4660, 0.008), (0.0740, 0.4660, 0.012), (0.0880, 0.5400, 0.012), (0.018, 0.5400, 0.008)], 1)], pas=0.0, r=0.0018, prof=0.0040, axe=True); M.vis(G.p(np.array([(0.0090, 0.4600), (0.0090, 0.5560), (0.0800, 0.4600), (0.0985, 0.5530)])), None, 0.0040, 'btr')
    M.boite((0.0130, 0.052, 0.034), T(0.0720, 0.372, -0.852) @ R((1, 0, 0), 24), 'acier_noir', effile=(1, 0.8)); M.vis([(0.0790, 0.360, -0.850), (0.0790, 0.384, -0.862)], (1, 0, 0), 0.0055, 'six'); demi(M); g = V((0.0697, 0.341, -0.8355), (0.100, 0.455, -0.918), (0.124, 0.566, -0.930))
    K = Maille('pare_chocs_loin'); K.tube(np.vstack([g * (-1, 1, 1), g[::-1]]), 0.0145, 3, 'alu_tube'); K.tube([(-0.098, 0.446, -0.918), (0.098, 0.446, -0.918)], 0.0125, 3, 'alu_tube'); [K.facette([(a, 0.452, -0.920), (b, 0.452, -0.920), (d, 0.562, -0.931), (c, 0.562, -0.931)], (0, 0, -1), 'alu_mat') for a, b, c, d in ((-0.018, 0.018, -0.018, 0.018), (0.074, 0.092, 0.088, 0.112), (-0.092, -0.074, -0.112, -0.088))]; E.pose(M, loin=A.de_loin(K, M))


# ===================================================================== protections latérales : tube, filet, repose-pied à dents, pédales
NERF = [(0.1120, 0.2900, -0.2620), (0.300, 0.300, -0.304), (0.560, 0.330, -0.320), (0.6055, 0.338, -0.262), (0.6055, 0.338, 0.262), (0.560, 0.332, 0.320), (0.300, 0.292, 0.286), (0.1180, 0.2640, 0.150)]
YSOL = F['pieds'][1]                                                                             # le dessus des dents : la semelle y pose


def protections():
    M = Maille('nerf', 0.9); r = 0.0145; P = np.vstack([coude(NERF[:3], (0, 0.10, 0), 1)[:-1], coude(NERF[1:7], (0, 0.055, 0.055, 0.055, 0.055, 0), 2)[1:-1], coude(NERF[5:], (0, 0.10, 0), 1)[1:]]); M.tube(P, r, 7, 'alu_tube', bouts='df'); M.tube([(0.2350, 0.2965, -0.2900), (0.2350, 0.2900, 0.040), (0.2350, 0.2822, 0.2385)], 0.0100, 5, 'alu_tube'); M.tube([(0.1140, 0.2820, 0.040), (0.440, 0.2850, 0.040), (0.520, 0.3000, 0.040), (0.5980, 0.3360, 0.040)], 0.0125, 6, 'alu_tube')
    for p, n, q in ((V(0.2350, 0.2965, -0.2790), (0, 0, 1), 0.0105), (V(0.2350, 0.2828, 0.2260), (0, 0, -1), 0.0105), (V(0.5900, 0.3320, 0.040), (-1, -0.4, 0), 0.0130)): soudure(M, p, n, q)
    tx, tz = (0.310, 0.385, 0.460, 0.535), ((-0.232, -0.166, -0.100), (0.136, 0.200, 0.264))
    def attaches(Z):                                                                             # les sangles font le tour des tubes
        k = np.zeros(len(Z.P)); bord = np.abs(Z.P[:, 0] - 0.6055) < 0.017; dedans_ = np.abs(Z.P[:, 0] - 0.2350) < 0.0125
        for z in tz[0] + tz[1]: k = np.maximum(k, (bord | dedans_) * A.marche(0.0155, 0.0135, np.abs(Z.P[:, 2] - z)))
        for x in tx: k = np.maximum(k, ((Z.P[:, 2] < -0.27) | (Z.P[:, 2] > 0.27) | (np.abs(Z.P[:, 2] - 0.040) < 0.0145)) * (np.abs(Z.P[:, 0] - x) < 0.0150))
        Z.col += (A.lin(np.array((36, 36, 37)) / 255.0) - Z.col) * k[:, None]; Z.h += 0.0016 * k; Z.rug += (0.85 - Z.rug) * k
    M.peinture = attaches; patte(M, V(0.1225, 0.2860, -0.2660), V(1, 0.05, -0.1), V(0, 0.3, 1), 0.054, 0.040); patte(M, V(0.1225, 0.2660, 0.1300), V(1, 0, 0), V(0, 0.1, 1), 0.054, 0.034)
    K = Maille('nerf_loin'); K.tube([NERF[0], *NERF[2:]], 0.0165, 3, 'alu_tube'); K.tube([(0.2350, 0.2950, -0.2950), (0.2350, 0.2830, 0.2550)], 0.0115, 3, 'alu_tube'); E.paire(M, loin=A.de_loin(K, M))
    # le filet : sangles de 27 mm tissées une fois dessus, une fois dessous, détendues de 6 mm, cousues à 5 mm du tube
    M = Maille('filet', 1.25); w = 0.0135; y = lambda x: float(np.interp(x, [0.235, 0.6055], [0.3030, 0.3520])); Z0 = [*tz[0], *tz[1]]
    def sangle(a, b, dx, noeuds, axe_):
        """de a à b ; noeuds : [(cote le long de l’axe, ±1)], le côté où elle passe à chaque croisement"""
        q = [(0.0, 0.0)] + sorted(((c - a[axe_]) / (b[axe_] - a[axe_]), sg) for c, sg in noeuds) + [(1.0, 0.0)]; Pq = np.array([a + (b - a) * t + V(0, sg * 0.0024 - 0.0060 * 4 * t * (1 - t), 0) for t, sg in q]); M.nappe(Nappe([Pq + s * dx * w for s in (-1, 1)]), 1, 1, 'sangle', inverse=dx[0] < 0.5)
    for i, z in enumerate(Z0): a, b = V(0.2350, 0.2990 if z < 0 else 0.2940, z) if z < 0.25 else V(0.2720, 0.2995, z), V(0.6055, 0.3510, z); sangle(a, b, V(0, 0, 1), [(x, 1 if (i + j) % 2 else -1) for j, x in enumerate(tx)], 0)
    for j, x in enumerate(tx):                                                                   # au droit du repose-pied, elles s’accrochent à ses deux plaques ; au large, au tube du milieu
        a, b = (V(x, YSOL - 0.0165, -0.013), V(x, YSOL - 0.0165, 0.093)) if x < 0.47 else (V(x, 0.3185, 0.030), V(x, 0.3185, 0.050)); n_ = lambda k: [(Z0[i], -1 if (i + j) % 2 else 1) for i in k]
        sangle(V(x, y(x) - 0.0030, -0.300 - (x - 0.3) * 0.06), a, V(1, 0, 0), n_((0, 1, 2)), 2); sangle(b, V(x, y(x) - 0.0060, 0.290 + (x - 0.3) * 0.11), V(1, 0, 0), n_((3, 4, 5)), 2)
    def tresse(Z):                                                                               # trame en chevrons de 2 mm, lisières plus serrées, coutures claires près des tubes, ombre sous la sangle du dessus
        lz = Z.carte < len(Z0); u, v = np.where(lz, Z.P[:, 0], Z.P[:, 2]), np.where(lz, Z.P[:, 2], Z.P[:, 0]); ce = np.where(lz, np.array(Z0)[np.abs(Z.P[:, 2:3] - np.array(Z0)).argmin(1)], np.array(tx)[np.abs(Z.P[:, 0:1] - np.array(tx)).argmin(1)]); d = v - ce; e = w - np.abs(d); ch = np.abs(((u + np.abs(((d / 0.009) % 1) - 0.5) * 0.009) / 0.0020) % 1 - 0.5) * 2
        Z.h += 0.00045 * ch * (e > 0.0020) - 0.0005 * (np.abs(e - 0.0020) < 0.0005); Z.col *= (0.72 + 0.42 * ch * (e > 0.0020) + 0.20 * (e <= 0.0020))[:, None]
        bouts_ = np.minimum(np.abs(u - np.where(lz, 0.2520, -0.2790)), np.abs(u - np.where(lz, 0.5830, 0.2690))); co = (((np.abs(bouts_) < 0.0008) | (np.abs(bouts_ - 0.0070) < 0.0008)) & (((d / 0.0036) % 1) < 0.66) & (e > 0.0025)); Z.col += (0.16 - Z.col) * (0.8 * co)[:, None]; Z.h += 0.0004 * co
        tr = np.where(lz, np.array(tx)[np.abs(Z.P[:, 0:1] - np.array(tx)).argmin(1)], np.array(Z0)[np.abs(Z.P[:, 2:3] - np.array(Z0)).argmin(1)]); i = np.where(lz, Z.carte, np.abs(Z.P[:, 2:3] - np.array(Z0)).argmin(1)); j = np.abs(Z.P[:, 0:1] - np.array(tx)).argmin(1); des = np.where(lz, (i + j) % 2 == 0, (i + j) % 2 == 1); q = np.abs(np.abs(u - tr) - w); Z.occ *= 1 - 0.55 * des * np.exp(-q / 0.0030) * (np.abs(d) < w)
    M.peinture = tresse; E.paire(M)
    M = Maille('repose_pied', 1.3); x0, x1, z0, z1 = 0.268, 0.466, -0.014, 0.094; d = 6
    dents = [(x0, YSOL - 0.026)] + [(x1, YSOL - 0.026)] + [(x1 - (x1 - x0) * k / (2 * d), YSOL - (0.0 if k % 2 else 0.0125)) for k in range(2 * d + 1)]
    for z, m in ((z0, repere(V(0, 0, z0 + 0.0022), (-1, 0, 0), (0, 1, 0))), (z1, T(0, 0, z1 - 0.0022))): M.extrude([((-x if z == z0 else x), y) for x, y in dents], 0.0045, m, 'acier_noir', faces='Z', vif=20)
    M.decoupe(Galbe('xz', lambda x, z: 0 * x + YSOL - 0.0140), trace([(x0, z0, 0), (x1, z0, 0), (x1, z1, 0), (x0, z1, 0)], 0), 'acier_noir', trous=[rectangle(0.070, 0.066, 0.008, 1, x0 + 0.054, 0.040), rectangle(0.070, 0.066, 0.008, 1, x1 - 0.054, 0.040)], pas=0.0, r=0.0, prof=0.010, nus=lambda c: np.ones(len(c), bool))
    M.boite((0.060, 0.012, 0.030), T(0.300, 0.2960, 0.040), 'acier_noir', sans='yY'); M.boite((0.0045, 0.024, z1 - z0), T(x1 + 0.0022, YSOL - 0.0190, 0.040), 'acier_noir', effile=(1, 1)); E.paire(M)
    # pédale de frein à droite, sélecteur à gauche
    M = Maille('pedale', 1.4); c_ = V(0.292, 0.372, -0.122); n = A._n(V(0, 0.90, 0.44)); m = repere(c_, (1, 0, 0), np.cross(n, (1, 0, 0))); M.extrude(trace([(-0.026, -0.017, 0.005), (0.026, -0.017, 0.005), (0.026, 0.017, 0.005), (-0.026, 0.017, 0.005)], 1), 0.0065, m, 'alu_mat', ch=0.0012); M.motif(m @ T(0, 0, 0.0065), 0.050, 0.032, lambda a, b: dict(h=0.0022 * (np.abs(((b / 0.0080) % 1) - 0.5) < 0.24) * (np.abs(((a / 0.0100) % 1) - 0.5) < 0.38)), 0.004)
    M.tube([c_ - n * 0.001, c_ + V(-0.016, -0.012, 0.022), V(0.226, 0.330, -0.040), V(0.196, 0.306, 0.020), V(0.150, 0.300, 0.062)], [0.0080, 0.0080, 0.0085, 0.0090, 0.0100], 6, 'alu_mat', plat=0.7); M.tour([(0.0150, -0.032), (0.0150, 0.012), (0, 0.014)], 8, 'zingue', T(0.142, 0.300, 0.066) @ VERS_X, vif=30, bande=True); E.pose(M, loin=0)
    M = Maille('selecteur', 1.4); a = V(-0.150, 0.352, 0.026); b = V(-0.196, 0.372, -0.118); M.tour([(0.0085, -0.066), (0.0140, -0.010), (0.0140, 0.010), (0, 0.011)], 7, 'zingue', T(*a) @ R((0, 1, 0), -90), vif=30, bande=True); M.tube([a + V(-0.004, 0, 0), a + V(-0.020, 0.006, -0.050), b], [0.0085, 0.0070, 0.0075], 6, 'alu_mat', plat=0.65, haut=(1, 0, 0)); M.tour([(0.0060, 0), (0.0105, 0.004), (0.0105, 0.066), (0, 0.068)], 8, 'caoutchouc', T(*b) @ R((0, 1, 0), -90), vif=45, bande=True); E.pose(M, loin=0)


# ===================================================================== sous la selle, queue, poignée arrière
def dessous_selle():
    """boîte à air et son caisson à deux étages, qui reçoit le manchon d’admission ; dessous, la batterie sanglée ; doublures des ailes, tôle de la croupe, caches"""
    M = Maille('boite_air', 0.45); M.boite((0.176, 0.082, 0.330), T(0, 0.7360, 0.285), 'noir', ch=0.014); M.boite((0.176, 0.034, 0.260), T(0, 0.7700, 0.575), 'dessous', ch=0.008)
    for sg in (-1, 1):
        for q in range(5): M.nervure([(sg * 0.088, 0.708, 0.160 + 0.055 * q), (sg * 0.088, 0.760, 0.160 + 0.055 * q)], 0.010, 0.0035)
    M.vis([(sg * 0.088, 0.767, z) for sg in (-1, 1) for z in (0.150, 0.285, 0.420)], None, 0.0065, 'btr'); dr = repere(V(0, 0, 0), (0, 0, -1), (0, 1, 0)); C = Maille()
    C.extrude(trace([(0.1690, 0.6120, 0.012), (0.2120, 0.6120, 0.010), (0.2120, 0.7020), (0.1690, 0.7020)], 1) * (-1, 1), 0.0750, dr, 'noir', faces='Z', ch=0.0070, dens=1.5, vif=60); C.extrude(trace([(0.1060, 0.4840, 0.010), (0.2110, 0.4840, 0.014), (0.2110, 0.6030, 0.010), (0.1060, 0.6030, 0.010)], 1) * (-1, 1), 0.0740, dr, 'noir_satin', faces='Z', ch=0.0050, dens=1.6, vif=60)
    C.boite((0.0460, 0.0680, 0.0520), T(0.0230, 0.6700, 0.1510) @ R((0, 1, 0), 180), 'noir', sans='zX', effile=(1.0, 0.94), dens=1.5); [C.nervure([(0.0750, 0.6240, z), (0.0750, 0.6960, z)], 0.0085, 0.0032) for z in (0.1790, 0.1905, 0.2020)]; C.vis([(0.0750, 0.6300, 0.1745), (0.0750, 0.6300, 0.2070)], (1, 0, 0), 0.0052, 'agrafe')
    C.rainure([(0.0740, 0.5800, 0.1060), (0.0740, 0.5800, 0.2110)], 0.0022, 0.0014, 0.8); C.rainure([(0.0, 0.5800, 0.1060), (0.0740, 0.5800, 0.1060)], 0.0022, 0.0014, 0.8); C.nappe(Nappe([V((0.0752, 0.4900, z), (0.0752, 0.6042, z), (0.0, 0.6042, z)) for z in (0.1450, 0.1720)], plis_k=[1]), 1, 1, 'sangle', dens=1.4)          # la batterie, son couvercle, la sangle de caoutchouc qui la tient
    C.symetrie(); M.ajoute(C); t = A.etiquette('12 V  8 AH', ['ACIDE', 'NE PAS OUVRIR'], 40, 26, (196, 60, 40)); [M.autocollant(repere(V(sg * 0.0740, 0.5420, 0.1255), (0, 0, -sg), (0, 1, 0)), 0.034, 0.022, t, epais=0.006, relief=0.0) for sg in (-1, 1)]
    M.boite((0.0150, 0.0130, 0.0170), T(0.0400, 0.6095, 0.1220), 'fil_rouge', sans='y', effile=(0.8, 0.8))
    M.tube(lisse([(0.0400, 0.6140, 0.1180), (0.0440, 0.6300, 0.1010), (0.0640, 0.6380, 0.0820), (0.0800, 0.6700, 0.0560), (0.0830, 0.7200, 0.0300)], 8), 0.0042, 3, 'fil_rouge'); M.tube(lisse([(0.0560, 0.4440, 0.0760), (0.0800, 0.4760, 0.0880), (0.0870, 0.5600, 0.1010), (0.0840, 0.6320, 0.1360), (0.0680, 0.6600, 0.1660), (0.0600, 0.6600, 0.1800)], 9), 0.0066, 4, 'caoutchouc')
    M.tube(lisse([(-0.0340, 0.4880, 0.1980), (-0.0400, 0.4560, 0.2010), (-0.0520, 0.4180, 0.1920), (-0.0540, 0.3850, 0.1780)], 4), 0.0050, 4, 'caoutchouc'); E.pose(M)                          # fils de la batterie, reniflard du carter, purge de la boîte à air
    # doublures : une tôle noire de chaque côté, du dessous de l’aile au longeron ; elle garde la selle de la boue, et l’œil du jour
    M = Maille('doublure', 0.8); D = Galbe('zy', lambda z, y: 0.1190 + 0.60 * np.clip(y - 0.700, 0, None) ** 1.05 + 0.02 * (z - 0.40)); c = trace([(0.2320, 0.7450, 0.010), (0.2360, 0.6620, 0.030), (0.3000, 0.6360, 0.050), (0.4300, 0.6480, 0.060), (0.5700, 0.7060, 0.030), (0.5900, 0.7640, 0.010), (0.4000, 0.7600)], 2)
    M.decoupe(D, c, 'noir', pas=0.0, r=0.0, prof=0.0070); [M.nervure(D.p(np.array([(z, 0.740), (z + 0.012, 0.664 + 0.10 * abs(z - 0.36))])), 0.0110, 0.0036) for z in (0.275, 0.335, 0.395, 0.455, 0.515)]; M.vis(D.p(np.array([(0.2500, 0.7340), (0.4000, 0.7480), (0.5700, 0.7480), (0.2550, 0.6720)])), None, 0.0065, 'agrafe')
    zj, xs, ys = V(0.226, 0.320, 0.430, 0.560, 0.672), V(0.1235, 0.1323, 0.1370, 0.1340, 0.1225), V(0.7645, 0.7695, 0.7780, 0.7880, 0.7962); l_ = AR_['selle']; J_ = Nappe([np.column_stack([xs - 0.0080, ys + 0.0030, zj]), np.column_stack([np.interp(zj, l_[:, 2], l_[:, 0]) + 0.0140, np.interp(zj, l_[:, 2], l_[:, 1]) - 0.0165, zj])]); M.nappe(J_, 1, 1, 'noir_mat', inverse=J_.en(1.5, 0.5)[1][1] < 0); E.paire(M, loin=0)          # et le fond du jeu entre la selle et l’aile : noir, un centimètre plus bas
    M = Maille('bavolet', 0.8); b_ = [(0, 0.7600, 0.480), (0.060, 0.7600, 0.480), (0.094, 0.7520, 0.480)], [(0, 0.7640, 0.700), (0.060, 0.7640, 0.700), (0.092, 0.7560, 0.700)], [(0, 0.7480, 0.8180), (0.060, 0.7480, 0.8180), (0.088, 0.7420, 0.8180)]; M.nappe(Nappe([V(*q) for q in b_]), 1, 1, 'noir'); M.symetrie()
    [M.nervure([(x, 0.7605 if abs(x) < 0.05 else 0.7600, 0.500), (x, 0.7638, 0.690)], 0.0090, 0.0026) for x in (-0.045, 0.0, 0.045)]; M.vis([(sx * 0.066, 0.7630, 0.715) for sx in (-1, 1)], (0, -1, 0), 0.0070, 'btr'); E.pose(M, loin=0)                           # tôle intérieure sous la croupe, ses deux vis
    M = Maille('cache', 1.1); S = tendu(M, [V((0.083, 0.826, -0.060), (0.093, 0.803, -0.015), (0.101, 0.783, 0.045), (0.1065, 0.773, 0.100), (0.112, 0.7665, 0.150)), 0.0020, (V((0.108, 0.798, -0.060), (0.1155, 0.780, -0.015), (0.1215, 0.761, 0.045), (0.1230, 0.752, 0.100), (0.1225, 0.748, 0.150)), 0.009),
        V((0.1180, 0.768, -0.060), (0.1210, 0.736, -0.015), (0.1225, 0.707, 0.045), (0.1215, 0.694, 0.100), (0.1195, 0.696, 0.150))], 1, 'noir', bords='zf', r=0.0028, prof=0.006, inverse=False); M.vis([S.en(3.45, 1.35)[0], S.en(3.40, 3.55)[0]], None, 0.0065, 'btr'); M.rainure(S.ligne(3.12, 0.15, 3.85, 24), 0.0030, 0.0013, 0.35); E.paire(M)          # il sort de sous la selle, passe derrière la pointe du flanc et, au large de quatre millimètres, devant le longeron


FEU = trace([(-0.0780, 0.7620, 0.010), (0.0780, 0.7620, 0.010), (0.0900, 0.7935, 0.010), (-0.0900, 0.7935, 0.010)], 2)
QUEUE = Galbe('xy', lambda x, y: 0.8560 - 0.32 * (y - 0.775) - 1.1 * x ** 2)


def queue():
    """fin de coque : support noir, un seul feu en travers, catadioptres ; poignée d’aluminium"""
    M = Maille('queue', 1.2); dm = np.array([p for p in FEU + A._dehors(FEU) * 0.0012 if p[0] > 1e-6])
    fe = np.vstack([[(0, FEU[:, 1].min() - 0.0012)], dm[np.argsort(np.arctan2(dm[:, 1] - 0.7778, dm[:, 0]))], [(0, FEU[:, 1].max() + 0.0012)]]); ex = trace([(0, 0.7400), (0.0800, 0.7420, 0.012), (0.1120, 0.8040, 0.008), (0, 0.8080)], 1); ct = np.vstack([ex, fe[::-1]])
    M.decoupe(QUEUE, ct, 'noir', trous=[], pas=0.0, r=0.0026, prof=0.018, axe=True); M.symetrie(); E.pose(M)
    M = Maille('croupe', 0.9); S = tendu(M, [V((0.128, 0.7940, 0.622), (0.1225, 0.8050, 0.740), (0.104, 0.8110, 0.846)), (V((0.102, 0.8020, 0.622), (0.096, 0.8130, 0.740), (0.084, 0.8165, 0.846)), 0.008), 0.0010, V((0, 0.8030, 0.622), (0, 0.8170, 0.740), (0, 0.8200, 0.853))], [1, 2], 'noir', bords='af', r={'a': 0, 'f': 0.003}, prof=0.010)
    for z in (0.752, 0.776, 0.800, 0.824): M.nervure([(-0.060 * k, 0.8165, z) for k in (-1, 0, 1)], 0.0080, 0.0022)
    M.vis([(0.076, 0.8150, 0.738)], (0, 1, 0.06), 0.0080, 'agrafe'); M.symetrie(); E.pose(M)                                 # entre les ailes, derrière la selle
    M = Maille('feu_ar', 1.8); d = A._dehors(FEU); K = Galbe('xy', lambda x, y: QUEUE.h(np.column_stack([x, y])) - 0.0120); M.decoupe(K, FEU + d * 0.0010, 'feu_fond', pas=0.0, r=0.0, prof=0.0); pri = lambda u, v: dict(h=0.0014 * (np.abs(((u + v) / 0.0080) % 1 - 0.5) + np.abs(((u - v) / 0.0080) % 1 - 0.5)), op=(np.abs(u) > 0.052) * 1.0)
    M.motif(repere(K.p((0, 0.7778))[0], (1, 0, 0), (0, 1, 0)), 0.170, 0.028, pri, 0.02)
    G = K.p(lisse([(-0.0800, 0.7858), (-0.0520, 0.7852), (-0.0260, 0.7800), (0, 0.7705), (0.0260, 0.7800), (0.0520, 0.7852), (0.0800, 0.7858)], 13)); fe_ = trait(M, G, 0.0072, 0.0050, K.n(G[:, :2]), 'feu', 'feu_bord', 1.2); M.peinture = lambda Z: [Z.col.__setitem__(Z.carte == fe_, A.lin(np.array((190, 34, 24)) / 255.0)), diodes(Z, fe_, G[:, :2], 0.0082)]
    E.pose(M); M = Maille('glace_ar', 1.1); K2 = Galbe('xy', lambda x, y: QUEUE.h(np.column_stack([x, y])) - 0.0030 + 0.0052 * A.marche(0, 0.0110, A.dist_ligne(np.column_stack([x, y]), FEU, True)[0])); M.decoupe(K2, FEU + d * 0.0004, 'verre_rouge', pas=0.030, lignes=[FEU - d * 0.0060], r=0.0, prof=0.006); E.pose(M, loin=0)
    M = Maille('poignee_ar', 1.0); M.tube(coude([(0.0930, 0.7560, 0.600), (0.1080, 0.7300, 0.740), (0.1120, 0.7180, 0.8920), (0, 0.7180, 0.8920)], (0, 0.08, 0.055, 0), 4), 0.0110, 7, 'alu_tube', bouts='d'); demi(M); E.pose(M)


# ===================================================================== poste de pilotage
AXP = A._n(V(0.988, 0, 0.156)); MAIN = V(*F['mains']); po = lambda d: MAIN + AXP * (d + 0.066)       # le long de la poignée droite, depuis le bout du cintre


def poste():
    g = 'guidon'; ce = COL - DIR * 0.022 + V(0, 0, 0.004); yb = ce[1]; M = Maille('cintre', 1.35); P = coude([(0, yb, ce[2]), (0.062, yb, ce[2]), tuple(po(-0.285) - V(0, 0.002, 0)), tuple(po(0))], (0, 0.055, 0.060, 0), 2); M.tube(P, 0.0112, 8, 'alu_anodise', bouts='f'); demi(M)
    M.tube([(-0.128, yb + 0.036, ce[2] - 0.004), (0.128, yb + 0.036, ce[2] - 0.004)], 0.0070, 6, 'alu_anodise'); M.tour([(0.0070, -0.0975), (0.0212, -0.0955), (0.0215, 0.0955), (0.0070, 0.0975)], 12, 'mousse', T(0, yb + 0.036, ce[2] - 0.004) @ VERS_X, vif=50, bande=True); t = A.ecrire('SAUTERELLE', 90, 1.2, 0.16, (206, 206, 200), 1.0); n = A._n(V(0, 0.75, 0.66)); M.autocollant(repere(V(0, yb + 0.036, ce[2] - 0.004) + n * 0.0215, (1, 0, 0), np.cross(n, (1, 0, 0))), 0.170, 0.170 * 90 / t.shape[1] * 1.12, t, epais=0.014, relief=0.0); K = Maille('cintre_loin'); q_ = V((0.062, yb, ce[2]), po(-0.285), po(0)); K.tube(np.vstack([q_[::-1] * (-1, 1, 1), q_]), 0.0130, 3, 'alu_anodise'); K.tube([(-0.098, yb + 0.036, ce[2] - 0.004), (0.098, yb + 0.036, ce[2] - 0.004)], 0.0235, 4, 'mousse'); E.pose(M, g, loin=A.de_loin(K, M))
    M = Maille('poignee', 1.8); m = viser(po(-0.130), po(0)); M.tour([(0.0208, 0.0000), (0.0206, 0.0056), (0.0160, 0.0074), (0.0163, 0.1262), (0.0182, 0.1300), (0, 0.1345)], 10, 'caoutchouc', m, vif=55, bande=True)
    for k in range(16): zz = 0.0130 + k * 0.0070; M.rainure(np.array([app(m, (0.0162 * math.cos(a), 0.0162 * math.sin(a), zz)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]]), 0.0026, 0.0013, 0.5, True)
    E.paire(M, g, loin=fils(M, 0.0185, 'caoutchouc', [po(-0.130), po(0)], n=4))
    M = Maille('levier', 1.3); c = po(-0.166); a = c + V(0.004, 0.0, -0.032); M.tour([(0.0112, -0.0110), (0.0181, -0.0102), (0.0181, 0.0106)], 7, 'alu_anodise', viser(c, c + AXP), vif=50, bande=True); M.boite((0.026, 0.018, 0.034), repere(c + V(0.003, 0.002, -0.025), AXP, (0, 1, 0)), 'alu_anodise', effile=(0.86, 0.80))
    b = po(-0.012) + V(0, -0.004, -0.050); M.tube(lisse([a, a + V(0.026, 0.0, -0.022), po(-0.085) + V(0, -0.003, -0.060), b], 6), np.interp(np.linspace(0, 4, 7), range(5), (0.0066, 0.0064, 0.0060, 0.0060, 0.0070)), 5, 'alu_mat', bouts='f', haut=(0, 0, 1)); E.paire(M, g, loin=0)
    M = Maille('maitre_cylindre', 1.6); m = repere(c + V(0.004, 0.012, -0.036), AXP, (0, 0, -1)); M.boite((0.052, 0.020, 0.024), m @ T(-0.004, 0, -0.006), 'alu_anodise', effile=(0.92, 0.88)); M.extrude(trace([(-0.022, -0.017, 0.008), (0.024, -0.017, 0.008), (0.024, 0.016, 0.008), (-0.022, 0.016, 0.008)], 1), 0.036, m, 'noir_lisse', ch=0.0030, effile=(0.97, 0.95), vif=50); M.vis([app(m, (q, 0, 0.036)) for q in (-0.013, 0.015)], None, 0.0030, 'croix')
    M.tube(lisse([c + V(-0.026, 0.012, -0.040), c + V(-0.060, 0.012, -0.062), (0.110, yb + 0.030, -0.350), (0.050, yb - 0.040, -0.352), (0.030, 0.905, -0.340)], 10), 0.0044, 3, 'caoutchouc'); K = Maille('bocal_loin'); K.boite((0.046, 0.033, 0.036), m @ T(0.001, 0, 0.018), 'noir_lisse', sans='z'); E.pose(M, g, loin=A.de_loin(K, M))                        # durite de frein
    M = Maille('gachette', 1.9); c = po(-0.146); m = repere(c, AXP, (0, 1, 0)); corps = trace([(-0.024, -0.024, 0.014), (0.020, -0.026, 0.012), (0.021, 0.020, 0.011), (-0.023, 0.021, 0.015)], 2); w = viser(c - AXP * 0.014, c + AXP); M.extrude(corps, 0.028, w, 'noir', ch=0.0035, faces='Zz', effile=(0.94, 0.94), vif=50); M.vis([app(w, (x, y, 0.028)) for x, y in ((-0.014, 0.012), (0.012, -0.016))], None, 0.0026, 'croix')
    bo = MAIN + V(-0.061, -0.023, 0.039); M.tube([app(m, (0.004, -0.018, 0.010)), (app(m, (0.010, -0.022, 0.026)) + bo) / 2, bo], [0.0060, 0.0075, 0.0090], 6, 'alu_mat', bouts='f', plat=0.55, haut=AXP); M.tube(lisse([app(m, (-0.018, 0.004, -0.020)), app(m, (-0.070, 0.006, -0.066)), (0.120, yb + 0.050, -0.340), (0.040, yb - 0.030, -0.345), (0.022, 0.905, -0.335)], 9), 0.0040, 3, 'caoutchouc'); E.pose(M, g, loin=0)
    M = Maille('commodo', 1.7); c = po(-0.146) * V(-1, 1, 1); ax = AXP * V(-1, 1, 1); w = viser(c - ax * 0.014, c + ax); corps = trace([(-0.022, -0.024, 0.012), (0.022, -0.024, 0.014), (0.022, 0.021, 0.014), (-0.022, 0.021, 0.010)], 1); M.extrude(corps, 0.030, w, 'noir', ch=0.0030, faces='Zz', effile=(0.95, 0.95), vif=50); m = repere(c, -ax, (0, 1, 0))
    for u, v, l, h, k in ((-0.006, 0.010, 0.013, 0.010, 'rouge_mat'), (0.008, 0.010, 0.011, 0.010, 'noir_lisse'), (0.0, -0.008, 0.022, 0.009, 'noir_lisse')): M.boite((l, h, 0.008), m @ T(u, v, 0.0245), k, sans='z', effile=(0.85, 0.8))
    c = po(-0.166) * V(-1, 1, 1); M.tube(lisse([c + V(0.004, 0.002, -0.040), c + V(0.060, 0.010, -0.066), (-0.110, yb + 0.036, -0.345), (-0.048, yb - 0.030, -0.348), (-0.028, 0.905, -0.335)], 9), 0.0044, 3, 'caoutchouc'); E.pose(M, g, loin=0)
    # colonne : bride à deux pontets, tube, renvoi de direction
    M = Maille('colonne', 0.8); M.tube([COL - DIR * 0.694, COL - DIR * 0.055], 0.0125, 7, 'acier_noir'); M.extrude(rectangle(0.092, 0.050, 0.008, 1), 0.020, viser(COL - DIR * 0.058, COL + DIR, (0, 0, -1)), 'alu_mat', ch=0.002)
    for sx in (-1, 1): m = viser(V(sx * 0.031, yb, ce[2]), V(sx * 0.031, yb, ce[2]) + DIR, (0, 0, -1)); M.boite((0.024, 0.042, 0.038), m, 'alu_mat', ch=0.004); M.vis([app(m, (0, q, 0.019)) for q in (-0.014, 0.014)], DIR, 0.0040, 'btr'); M.rainure(app(m, np.array([(sx * 0.0121, -0.021, 0.0), (sx * 0.0121, 0.021, 0.0)])), 0.0018, 0.0014, 0.8)
    b = COL - DIR * 0.6500; M.extrude(trace([(-0.043, -0.086, 0.013), (0.043, -0.086, 0.013), (0.020, 0.020, 0.010), (-0.020, 0.020, 0.010)], 1), 0.010, viser(b, COL, (0, 0, -1)), 'acier_noir', faces='Zz'); K = Maille('colonne_loin'); K.tube([COL - DIR * 0.330, COL - DIR * 0.050], 0.0190, 4, 'acier_noir'); K.boite((0.092, 0.046, 0.072), viser(COL - DIR * 0.058, COL + DIR, (0, 0, -1)) @ T(0, 0, 0.026), 'alu_mat', sans='z'); E.pose(M, g, loin=A.de_loin(K, M))
    # afficheur, devant la mousse
    n = A._n(V(0, 0.80, 0.60)); c = V(0, yb + 0.034, ce[2] - 0.062); m = repere(c, (1, 0, 0), np.cross(n, (1, 0, 0))); M = Maille('tableau', 2.0); M.extrude(trace([(-0.052, -0.030, 0.012), (0.052, -0.030, 0.012), (0.044, 0.034, 0.014), (-0.044, 0.034, 0.014)], 2), 0.024, m @ T(0, 0, -0.024), 'noir', ch=0.004); M.extrude(trace([(-0.043, -0.0225, 0.004), (0.043, -0.0225, 0.004), (0.0365, 0.0265, 0.006), (-0.0365, 0.0265, 0.006)], 1), 0.0010, m, 'noir_lisse', dessus='ecran'); ecran(M, m @ T(0, 0, 0.0010)); a, b = COL - DIR * 0.050 + V(0, 0, 0.004), app(m, (0, 0.008, -0.0225)); M.boite((0.036, 0.0040, float(np.linalg.norm(b - a))), viser(a, b, (0, 1, 0)) @ T(0, 0, float(np.linalg.norm(b - a)) / 2), 'acier_noir', sans='zZ'); K = Maille('tableau_loin'); K.boite((0.098, 0.064, 0.024), m @ T(0, 0.002, -0.012), 'noir'); E.pose(M, g, loin=A.de_loin(K, M))


def ecran(M, m):
    """afficheur de course : compte-tours en arc, rapport engagé, vitesse"""
    import cv2
    im = np.zeros((240, 380, 4), np.uint8); im[..., 3] = 255; im[..., :3] = (9, 14, 17)
    def met(t, x, y, h, c, g=1.0): q = A.ecrire(t, h, g, 0.0, c); a = q[..., 3:] / 255.0; r = im[y:y + q.shape[0], x:x + q.shape[1], :3]; r[:] = r * (1 - a) + np.array(c) * a
    for k in range(24): c = (206, 226, 232) if k < 4 else (54, 70, 76) if k < 19 else (118, 38, 30); x = 22 + k * 14; cv2.rectangle(im, (x, 24 + int(12 * (1 - k / 23))), (x + 9, 54), (*c, 255), -1)
    met('N', 28, 84, 92, (96, 214, 130)); met('0', 160, 84, 92, (226, 240, 244), 0.9); met('KM/H', 240, 146, 26, (150, 172, 180), 0.9); met('0041.7', 240, 194, 24, (150, 172, 180), 0.9)
    M.autocollant(m @ T(0, 0.0015, 0), 0.076, 0.076 * 240 / 380, im, epais=0.004, relief=0.0, rug=0.36); c = app(m, (0, 0.0015, 0)); E.meta['ecran'] = {'piece': 'guidon', 'centre': A._l(c), 'droite': A._l(m[:3, 0] * 0.036), 'haut': A._l(m[:3, 1] * 0.0225)}


def reperes():
    E.repere('mainD', F['mains'], True); E.repere('piedD', F['pieds'], True); E.repere('assise', F['assise']); E.repere('porteBagagesAr', (0, 0.846, 0.590)); E.repere('oeil', (0, 1.56, 0.08)); E.repere('phareD', (0.115, 0.715, -0.880), True); E.repere('feuD', (0.050, 0.778, 0.866), True); E.repere('echappement', tuple(SIL[1] + (SIL[1] - SIL[0]) * 0.08))


roues(); trains(); bras_arriere(); cadre(); moteur(); echappement(); ailes(); selle(); reservoir(); ouies(); tete(); pare_chocs(); protections(); dessous_selle(); queue(); poste(); reperes()

for M in E.moules():                                                                             # la mécanique se voit partout à travers le cadre : l’ombre cuite n’y descend pas au noir
    M.ao_min = max(M.ao_min, dict(berceau=0.24, traverses=0.24, platines=0.24, sabot=0.22, carter=0.22, cylindre=0.22, annexes=0.22, radiateur=0.20, durites=0.22, echappement=0.24, boite_air=0.18, conduit=0.18, bras=0.26, chaine=0.26, colonne=0.24).get(M.nom, 0.0))

if __name__ == '__main__':
    A.etapes(E)
