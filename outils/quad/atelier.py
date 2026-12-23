"""
Crampons — l’atelier commun des quads et du buggy : cotes, courbes, tôles, tubes, pneus, matières, cuisson, paquet, contrôles.

    import atelier as A            (dans outils/quad/<véhicule>.py ; python : ATELIER/venv/bin/python, où « import bpy » marche)

Ce qu’un véhicule doit écrire
-----------------------------
    F = A.FICHES['sanglier']                       # cotes du § 5.2 de docs/JEU-QUAD.md : la seule source
    E = A.Engin('sanglier', F)                     # le véhicule : pièces (os), poses, repères
    E.piece('guidon', pivot=(0, 1.08, -0.26), axe=(0, 0.93, 0.37))            # une pièce mobile
    E.paire_piece('triBas_av*', pivot=…, axe=(0, 0, 1), bout=…, sur='moyeu_av*')   # « * » : D à droite, puis G en miroir
    M = A.Maille('capot'); M.nappe(A.Nappe(G), 4, 6, 'livree', bords='azdf')       # un moule
    M.rainure(…) ; M.vis(…) ; M.couture(…)         # détails peints en hauteur, donnés en 3D dans le repère du moule
    E.pose(M, piece='caisse') ; E.paire(M, 'moyeu_av*', m)                    # posé une fois, ou à droite et en miroir à gauche
    A.etapes(E)                                    # la ligne de commande

    python sanglier.py geo                         # triangles par moule, bornes, faces retournées, heurts des pneus dans sept positions extrêmes
    python sanglier.py esq [vues]                  # aperçu logiciel des formes, matières unies (quelques secondes par vue) → <dossier>/esq.jpg
    python sanglier.py tout                        # voile, atlas, cuire, peindre, loin, paquet : tout, dans l’ordre (dix à vingt minutes)
    python sanglier.py moteur [vues]               # le PAQUET LIVRÉ vu comme dans le jeu, par l’aperçu logiciel
    python sanglier.py photo [vues] ech=24         # le PAQUET LIVRÉ rendu par Cycles sous une HDRI, posé sur un sol photographié
    python sanglier.py planche [huit joueur courses loin]     # les planches de contrôle, tirées du PAQUET LIVRÉ
Étapes seules : voile (faces que personne ne voit, trains à fond de course et roues tournées), atlas, cuire (occlusion, arêtes arrondies), peindre, loin, paquet. Chacune garde son travail dans
ATELIER/vehicules/<id>/ et ne se refait que si la forme a changé. Options, en « nom=valeur » : l= h= (taille), ech= (échantillons), expo= (diaphragmes),
etat= (enfonce, pendu, gauche, droite, croise, croise2), ciel= et tourne= (HDRI et son cap ; d’office, soleil à l’avant droit), prefixe= (nom des images), loin=1 (modèle de loin),
argile=1 (tout en gris), voile=1 (recompter les faces cachées, à faire avant de livrer), recuire=1.
Vues : voir VUES et HUIT, mises à l’échelle de chaque fiche ; aperçus et rendus s’éclairent avec ATELIER/vehicules/src/ (HDRI et sols de Poly Haven, CC0).

Repère : celui du jeu (§ 2) : mètres, x à droite, y en haut, z vers l’arrière (nez vers −z), origine au sol à mi-empattement. Rien d’autre à
retenir : Blender ne sert qu’à cuire et à rendre, la conversion est faite ici. On modèle le côté DROIT, le gauche est son reflet.

Moules et atlas
---------------
Un moule (Maille) a sa place unique dans l’atlas ; posé dix fois, il ne la paie qu’une fois. Tout ce qui se répète (moitié gauche, quatre roues,
crampons, branches de jante, spires) doit donc être posé, ou répété par M.repete(…) et M.symetrie(), jamais redessiné ; M.calque(N) met M à la place
de N quand les faces se correspondent (pneu arrière, plus large, sur pneu avant). La PREMIÈRE pose est celle dont on cuit l’occlusion.
« dens » règle la finesse : 1 = moyenne, 2 = deux fois plus de points par mètre (tableau de bord), 0,4 = dessous.
Les coordonnées de texture sont calculées : mise à plat presque sans étirement (ARAP) des morceaux libres, déroulés exacts des tubes et des tours.

Formes
------
    Nappe(G, plis_r, plis_k)       surface tendue passant par un filet de points G[r][k] : r en travers, k en long ; un « pli » est une ligne de caractère
    Galbe(plan, points)            tôle galbée vue de dessus ('xz'), de côté ('zy') ou de face ('xy') : la hauteur passe par des points semés (plaque mince)
    M.nappe(S, er, ek, mat, bords) la Nappe en maillage, bords roulés (rayon r, retour prof), dos facultatif
    M.decoupe(G, contour, trous…)  un contour quelconque, percé ou non, taillé dans un Galbe
    M.tube(pts, r)                 pts = coude(points, rayon) pour un tube cintré, lisse(points) pour un câble ou une durite
    M.tour(profil)                 pièce tournée autour de z ; M.boite, M.extrude (contour tiré), M.boulon, M.ressort, M.soufflet
    pneu(…), jante(…), disque(…), amortisseur(…), triangle(…), cardan(…), biellette(…)      ensembles tout faits, réglés par la fiche
    M.pastille(tôle, repere, l, h, etiquette(…))     étiquette collée sur une tôle, pour un texte qui ne doit pas être retourné par le miroir
Un chanfrein d’un pan suffit : la cuisson « biseau » arrondit en plus toutes les arêtes vives dans la carte de normales, sans un triangle.
L’endroit d’une tôle (normale vers l’extérieur) doit être le côté qui se voit : le jeu dessine les deux faces, mais l’ombre et l’occlusion se calculent
d’après l’endroit. « voile » nomme les moules vus surtout de dos.

Détails (en mètres, dans le repère du moule ; ils se posent sur la surface la plus proche, tout seuls)
------
    M.vis(p, n, r, 'six' | 'btr' | 'croix' | 'agrafe')   M.rainure(pts, larg, prof)   M.nervure(pts, larg, haut)   M.cordon(pts) soudure
    M.couture(pts)   M.motif(repere, larg, haut, f)   M.autocollant(repere, larg, haut, ecrire('700'))   M.peinture = f(Z) pour tout le reste
    lentille(r) : motif d’un projecteur vu de face ; chauffe(Z, d) : inox bleui près de la culasse. Matières : voir matieres_communes()

Images livrées (§ 6.5) : u vers la droite, v vers le BAS de l’image ; relief = planche grise de quatre quarts : normale x (sens des u) en haut à
gauche, normale y (sens des v) en haut à droite, occlusion en bas à gauche, rugosité en bas à droite. (valeur − 128) / 127 = composante.
"""
import json, math, os, struct, sys, time, zlib
import numpy as np

RACINE = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
SORTIE = os.path.join(RACINE, 'data', 'quad', 'vehicules')
ATELIER = os.environ.get('ATELIER', '/home/user/atelier')
FILS = int(os.environ.get('FILS', '2'))
rad = math.radians

# ===================================================================== les fiches (§ 5.2 du cahier, mètres)
# ess : z des essieux ; vx : x des roues ; r, l : rayon et largeur des pneus ; axe : hauteur d’axe au repos ; deb : (compression, détente) ;
# braquage : la butée, en degrés, celle de js/sim/quad-physique.js
FICHES = {
    'sanglier': dict(nom='Sanglier 700', ess=(-0.650, 0.650), vx=(0.475, 0.465), r=(0.330, 0.330), l=(0.205, 0.255), jante=0.305, axe=(0.318, 0.318),
                     cotes=(2.12, 1.20, 1.22), garde=0.29, deb=((0.14, 0.10), (0.15, 0.10)), assise=(0.0, 0.90, 0.20), mains=(0.36, 1.16, -0.22),
                     pieds=(0.38, 0.40, 0.02), treuil=(0.0, 0.46, -0.98), braquage=36),
    'grillon': dict(nom='Grillon 300', ess=(-0.570, 0.570), vx=(0.400, 0.390), r=(0.280, 0.278), l=(0.180, 0.250), jante=0.254, axe=(0.270, 0.270),
                    cotes=(1.78, 1.02, 1.10), garde=0.21, deb=((0.09, 0.06), (0.10, 0.06)), assise=(0.0, 0.80, 0.18), mains=(0.34, 1.03, -0.20),
                    pieds=(0.34, 0.33, 0.02), treuil=None, braquage=38),
    'sauterelle': dict(nom='Sauterelle 450', ess=(-0.635, 0.635), vx=(0.510, 0.470), r=(0.267, 0.254), l=(0.180, 0.260), jante=0.254, axe=(0.258, 0.245),
                       cotes=(1.85, 1.24, 1.10), garde=0.25, deb=((0.16, 0.09), (0.17, 0.10)), assise=(0.0, 0.81, 0.20), mains=(0.37, 1.05, -0.24),
                       pieds=(0.36, 0.32, 0.04), treuil=None, braquage=36),
    'tarasque': dict(nom='Tarasque 1000', ess=(-1.145, 1.145), vx=(0.695, 0.690), r=(0.381, 0.381), l=(0.250, 0.275), jante=0.356, axe=(0.368, 0.368),
                     cotes=(3.10, 1.66, 1.83), garde=0.36, deb=((0.26, 0.18), (0.28, 0.18)), assise=(0.34, 0.62, 0.22), mains=(-0.34, 0.95, -0.24),
                     pieds=(-0.34, 0.42, -0.68), treuil=(0.0, 0.60, -1.42), braquage=35),
}


# ===================================================================== repères
def _n(v):
    v = np.asarray(v, float)
    return v / (np.linalg.norm(v) or 1)


def _x2(a, b):
    """produit en croix de vecteurs du plan"""
    return a[..., 0] * b[..., 1] - a[..., 1] * b[..., 0]


def _nn(a):
    """lignes normées"""
    a = np.asarray(a, float)
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)


def T(x=0, y=0, z=0):
    m = np.eye(4); m[:3, 3] = (x, y, z); return m


def R(axe, deg):
    """rotation autour d’un axe passant par l’origine (sens direct)"""
    x, y, z = _n(axe); c, s = math.cos(rad(deg)), math.sin(rad(deg)); m = np.eye(4)
    m[:3, :3] = [[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                 [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                 [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]]
    return m


def Ech(x, y=None, z=None):
    m = np.eye(4); m[0, 0] = x; m[1, 1] = x if y is None else y; m[2, 2] = x if z is None else z; return m


MIROIR = Ech(-1, 1, 1)


def app(m, p):
    """points transformés par une matrice 4×4"""
    p = np.asarray(p, float); return p @ m[:3, :3].T + m[:3, 3]


def appn(m, n):
    """normales transformées"""
    return _nn(np.asarray(n, float) @ np.linalg.inv(m[:3, :3]))


def repere(o, x, y):
    """origine o, axe x, axe y (redressé), z = x × y"""
    x = _n(x); z = _n(np.cross(x, y)); y = np.cross(z, x); m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = x, y, z, o
    return m


def viser(a, b, haut=(0, 1, 0)):
    """origine a, axe z vers b, axe y au plus près de « haut »"""
    a = np.asarray(a, float); z = _n(np.asarray(b, float) - a); x = np.cross(haut, z)
    if np.linalg.norm(x) < 1e-6: x = np.cross((1, 0, 0.01), z)
    x = _n(x); m = np.eye(4); m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = x, np.cross(z, x), z, a
    return m


def tourne_vers(a, b):
    """plus petite rotation (3×3) qui mène la direction a sur la direction b"""
    a, b = _n(a), _n(b); v = np.cross(a, b); c = float(a @ b)
    if c < -0.99999: return R(np.cross(a, (0.3, 0.9, 0.2)), 180)[:3, :3]
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


# ===================================================================== courbes
def _param(P):
    """paramètre centripète : ni boucle ni bosse quand les points sont mal espacés"""
    return np.concatenate([[0], np.cumsum(np.maximum(np.linalg.norm(np.diff(P, axis=0), axis=1) ** 0.5, 1e-6))])


def _long(P):
    return np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])


def lisse(pts, n=None, pas=None, tol=None, ferme=False, vifs=()):
    """courbe à courbure continue passant par les points (2D ou 3D). vifs : indices des points où elle garde un angle.
    n : nombre de segments ; ou pas : longueur d’un segment ; ou tol : le moins de points possible à cette flèche près"""
    from scipy.interpolate import CubicSpline
    P = np.asarray(pts, float); m = 24
    if ferme and not len(vifs):
        Q = np.vstack([P, P[:1]]); t = _param(Q); f = CubicSpline(t, Q, bc_type='periodic')
        D = f(np.concatenate([np.linspace(a, b, m, endpoint=False) for a, b in zip(t[:-1], t[1:])] + [[t[-1]]])); bornes = [0, len(D) - 1]
    else:
        if ferme: k = sorted(vifs)[0]; P = np.vstack([np.roll(P, -k, 0), P[k:k + 1]]); vifs = [(v - k) % (len(P) - 1) for v in vifs]
        co = sorted(set([0, len(P) - 1] + [v for v in vifs if 0 < v < len(P) - 1])); D, bornes = [P[:1]], [0]
        for a, b in zip(co[:-1], co[1:]):
            Q = P[a:b + 1]
            if len(Q) == 2: d = Q[:1] + (Q[1:] - Q[:1]) * np.linspace(0, 1, m + 1)[:, None]
            else: t = _param(Q); d = CubicSpline(t, Q)(np.concatenate([np.linspace(u, v, m, endpoint=False) for u, v in zip(t[:-1], t[1:])] + [[t[-1]]]))
            D.append(d[1:]); bornes.append(bornes[-1] + len(d) - 1)
        D = np.vstack(D)
    if tol: r = np.vstack([economie(D[a:b + 1], tol)[:-1] for a, b in zip(bornes[:-1], bornes[1:])] + [D[-1:]])
    else:
        L = _long(D); n = n or max(1, int(round(L[-1] / (pas or 0.05)))); r = []
        for a, b in zip(bornes[:-1], bornes[1:]):
            k = max(1, int(round(n * (L[b] - L[a]) / L[-1]))); q = np.linspace(L[a], L[b], k + 1)[:-1]
            r.append(np.stack([np.interp(q, L, D[:, c]) for c in range(D.shape[1])], 1))
        r = np.vstack(r + [D[-1:]])
    return r[:-1] if ferme else r


def economie(P, tol):
    """Douglas-Peucker : le moins de points possible à « tol » près"""
    P = np.asarray(P, float); g = np.zeros(len(P), bool); g[0] = g[-1] = True; pile = [(0, len(P) - 1)]
    while pile:
        a, b = pile.pop()
        if b - a < 2: continue
        u = P[b] - P[a]; L = np.linalg.norm(u); q = P[a + 1:b] - P[a]
        d = np.linalg.norm(q, axis=1) if L < 1e-9 else np.linalg.norm(q - np.outer(q @ (u / L), u / L), axis=1)
        k = int(d.argmax())
        if d[k] > tol: k += a + 1; g[k] = True; pile += [(a, k), (k, b)]
    return P[g]


def coude(pts, r, n=3, ferme=False):
    """polyligne dont chaque coin devient un arc de rayon r (nombre, ou un par point) en n pans : l’axe d’un tube cintré"""
    P = np.asarray(pts, float); N = len(P); out = []
    for i in range(N):
        if not ferme and i in (0, N - 1): out.append(P[i]); continue
        p, a, b = P[i], P[i - 1], P[(i + 1) % N]; u, v = _n(a - p), _n(b - p); ri = r[i] if hasattr(r, '__len__') else r
        t = math.acos(np.clip(u @ v, -1, 1))                                             # angle intérieur
        if ri <= 0 or t > math.pi - 0.02: out.append(p); continue
        d = min(ri / math.tan(t / 2), np.linalg.norm(a - p) * 0.48, np.linalg.norm(b - p) * 0.48); ri = d * math.tan(t / 2)
        c = p + _n(u + v) * ri / math.sin(t / 2); e = _n(p + u * d - c); f = _n(np.cross(np.cross(u, v), e) if len(p) == 3 else (-e[1], e[0]))
        if f @ (p + v * d - c) < 0: f = -f
        for k in range(n + 1): w = (math.pi - t) * k / n; out.append(c + ri * (e * math.cos(w) + f * math.sin(w)))
    return np.array(out)


def cercle(r, n=16, cx=0, cy=0, a0=0):
    t = np.arange(n) / n * 2 * np.pi + rad(a0); return np.stack([cx + r * np.cos(t), cy + r * np.sin(t)], 1)


def rectangle(l, h, r=0, n=2, cx=0, cy=0):
    """contour direct, coins ronds"""
    a, b = l / 2, h / 2; return trace([(cx - a, cy - b, r), (cx + a, cy - b, r), (cx + a, cy + b, r), (cx - a, cy + b, r)], n)


def trace(pts, n=3):
    """contour plan fermé : chaque élément est un coin (a, b), un coin rond (a, b, rayon) ou un tableau de points déjà lissés"""
    P, ry = [], []
    for q in pts:
        if isinstance(q, np.ndarray) and q.ndim == 2: P += [tuple(z) for z in q]; ry += [0] * len(q)
        else: P.append((q[0], q[1])); ry.append(q[2] if len(q) > 2 else 0)
    c = coude(P, ry, n, True); d = np.linalg.norm(c - np.roll(c, 1, 0), axis=1); c = c[d > 1e-5]
    return c if _aire(c) > 0 else c[::-1]


def _aire(c):
    c = np.asarray(c, float); return 0.5 * float(np.sum(c[:, 0] * np.roll(c[:, 1], -1) - np.roll(c[:, 0], -1) * c[:, 1]))


def _dehors(c):
    """vers l’extérieur d’un contour direct, en chaque point (onglet limité)"""
    e = _nn(np.roll(c, -1, 0) - c); n = np.stack([e[:, 1], -e[:, 0]], 1); a = np.roll(n, 1, 0); b = n + a
    return b / np.maximum(1 + (n * a).sum(1), 0.4)[:, None]


def dedans(p, c):
    """points p dans le contour c (parité des croisements)"""
    x, y = p[:, 0], p[:, 1]; r = np.zeros(len(p), bool); a = np.asarray(c); b = np.roll(a, -1, 0)
    for (x0, y0), (x1, y1) in zip(a, b):
        if y0 == y1: continue
        r ^= ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    return r


def dist_ligne(P, L, ferme=False):
    """distance de chaque point à une polyligne (2D ou 3D) ; rend (distance, abscisse le long, vecteur vers la ligne)"""
    L = np.asarray(L, float); L = np.vstack([L, L[:1]]) if ferme else L
    best = np.full(len(P), 1e9); s = np.zeros(len(P)); vec = np.zeros_like(P); l0 = 0.0
    for a, b in zip(L[:-1], L[1:]):
        u = b - a; l = float(np.linalg.norm(u))
        if l < 1e-9: continue
        t = np.clip((P - a) @ u / l ** 2, 0, 1); d = a + t[:, None] * u - P; q = np.einsum('ij,ij->i', d, d); m = q < best
        best[m] = q[m]; s[m] = l0 + t[m] * l; vec[m] = d[m]; l0 += l
    return np.sqrt(best), s, vec


# ===================================================================== surfaces
class Nappe:
    """Surface tendue passant par un filet G[r][k] de points 3D. plis_r, plis_k : lignes du filet gardées en arête (lignes de caractère).
    L’endroit est du côté de d/dk × d/dr. Coordonnées (r, k) comptées en lignes du filet : S.en(1.5, 2) est à mi-chemin des lignes 1 et 2."""

    def __init__(s, G, plis_r=(), plis_k=()):
        s.G = np.asarray(G, float); s.nr, s.nk = s.G.shape[:2]
        s.pr, s.pk = [0] + sorted(plis_r) + [s.nr - 1], [0] + sorted(plis_k) + [s.nk - 1]
        s.tr = np.mean([_param(s.G[:, k]) for k in range(s.nk)], 0); s.tk = np.mean([_param(s.G[r]) for r in range(s.nr)], 0)

    @staticmethod
    def _le_long(X, t, plis, q):
        """interpole X (N, …) en q (compté en lignes), morceau par morceau entre les plis"""
        from scipy.interpolate import CubicSpline
        q = np.clip(np.asarray(q, float), 0, len(X) - 1); w = np.interp(q, np.arange(len(X)), t); out = np.zeros((len(q),) + X.shape[1:])
        for a, b in zip(plis[:-1], plis[1:]):
            m = (q >= a) & (q <= b)
            if not m.any(): continue
            if b - a == 1: f = ((w[m] - t[a]) / (t[b] - t[a])).reshape((-1,) + (1,) * (X.ndim - 1)); out[m] = X[a] + (X[b] - X[a]) * f
            else: out[m] = CubicSpline(t[a:b + 1], X[a:b + 1], axis=0)(w[m])
        return out

    def points(s, qr, qk):
        a = s._le_long(np.swapaxes(s.G, 0, 1), s.tk, s.pk, qk)                               # (nk, R, 3)
        return s._le_long(np.swapaxes(a, 0, 1), s.tr, s.pr, qr)

    def normales(s, qr, qk, br=None, bk=None):
        """normales au croisement des paramètres ; br, bk : bornes du morceau (de quel côté d’un pli on se place)"""
        e = 2e-3; br = br or (0, s.nr - 1); bk = bk or (0, s.nk - 1); qr, qk = np.asarray(qr, float), np.asarray(qk, float)
        r0, r1 = np.clip(qr - e, br[0] + 1e-6, br[1]), np.clip(qr + e, br[0], br[1] - 1e-6); k0, k1 = np.clip(qk - e, bk[0] + 1e-6, bk[1]), np.clip(qk + e, bk[0], bk[1] - 1e-6)
        rm, km = np.clip(qr, br[0] + 1e-6, br[1] - 1e-6), np.clip(qk, bk[0] + 1e-6, bk[1] - 1e-6)
        dr = s.points(r1, km) - s.points(r0, km); dk = s.points(rm, k1) - s.points(rm, k0); return _nn(np.cross(dk, dr))

    def en(s, r, k):
        """point et normale"""
        return s.points([r], [k])[0, 0], s.normales([r], [k])[0, 0]

    def repere(s, r, k, tourne=0.0, h=0.0):
        """repère posé sur la surface : z sort, x suit les k croissants"""
        p, n = s.en(r, k); x = s.points([r], [min(k + 0.02, s.nk - 1)])[0, 0] - s.points([r], [max(k - 0.02, 0)])[0, 0]
        return repere(p + n * h, x, np.cross(n, x)) @ R((0, 0, 1), tourne)

    def ligne(s, r, k0, k1, n=24):
        """n + 1 points le long de la ligne r"""
        return s.points([r], np.linspace(k0, k1, n + 1))[0]

    def travers(s, k, r0, r1, n=12):
        return s.points(np.linspace(r0, r1, n + 1), [k])[:, 0]


PLANS = {'xz': ((0, 2, 1), (0, 1, 0)), 'zy': ((2, 1, 0), (1, 0, 0)), 'xy': ((0, 1, 2), (0, 0, 1))}          # (axes a, b, hauteur), normale de base


class Galbe:
    """Tôle galbée : hauteur h(a, b) au-dessus d’un plan, lissée comme une plaque mince à travers des points semés [(a, b, h), …].
    plan : 'xz' vue de dessus (h = y), 'zy' vue du côté droit (h = x), 'xy' vue de face ou d’arrière (h = z).
    sens = −1 : l’endroit regarde les h décroissants (une façade avant : plan 'xy', sens −1). sym : les points sont aussi posés en −a.
    pts peut être une fonction h(a, b). plus(a, b) : hauteur ajoutée (nervures, creux). lisser : raideur adoucie (0 : passe par tous les points)."""

    def __init__(s, plan, pts, sens=1, sym=False, plus=None, lisser=0.0):
        from scipy.interpolate import RBFInterpolator
        s.ax, s.base = PLANS[plan]; s.sens, s.plus, s.plan = sens, plus, plan
        if callable(pts): s.f = lambda ab: np.asarray(pts(ab[:, 0], ab[:, 1]), float) * np.ones(len(ab)); return
        P = np.asarray(pts, float)
        if sym: P = np.vstack([P, P[np.abs(P[:, 0]) > 1e-6] * (-1, 1, 1)])
        s.f = RBFInterpolator(P[:, :2], P[:, 2], kernel='thin_plate_spline', smoothing=lisser)

    def h(s, ab):
        ab = np.asarray(ab, float).reshape(-1, 2); h = s.f(ab); return h + s.plus(ab[:, 0], ab[:, 1]) if s.plus else h

    def p(s, ab):
        ab = np.asarray(ab, float).reshape(-1, 2); r = np.zeros((len(ab), 3)); r[:, s.ax[0]], r[:, s.ax[1]], r[:, s.ax[2]] = ab[:, 0], ab[:, 1], s.h(ab); return r

    def n(s, ab, e=6e-4):
        ab = np.asarray(ab, float).reshape(-1, 2); r = np.zeros((len(ab), 3))
        r[:, s.ax[0]] = -(s.h(ab + (e, 0)) - s.h(ab - (e, 0))) / (2 * e); r[:, s.ax[1]] = -(s.h(ab + (0, e)) - s.h(ab - (0, e))) / (2 * e); r[:, s.ax[2]] = 1
        return _nn(r) * s.sens

    def repere(s, a, b, tourne=0.0, h=0.0, vers=None):
        """repère posé sur la tôle : z sort, x suit « vers » (d’office : l’axe a)"""
        p, n = s.p((a, b))[0], s.n((a, b))[0]; x = vers if vers is not None else np.eye(3)[s.ax[0]] * (1 if s.sens > 0 or s.plan != 'xy' else -1)
        x = np.asarray(x, float) - n * (n @ np.asarray(x, float)); return repere(p + n * h, x, np.cross(n, x)) @ R((0, 0, 1), tourne)


# ===================================================================== maillage
class Maille:
    """Un moule : sommets, faces (3 ou 4 coins), et pour chaque face sa carte (morceau de patron d’une matière), son patron et ses normales, ou None
    quand ils sont à calculer. use : 1 sur les chanfreins, où la matière s’use."""

    def __init__(s, nom='piece', dens=1.0):
        s.nom, s.dens, s.v, s.f, s.uv, s.nn, s.c, s.us, s.src, s.cartes, s.details, s.peinture = nom, dens, [], [], [], [], [], [], [], [], [], None
        s._fini = s.modele = None

    # ---------------- bas niveau
    def carte(s, mat, dens=1.0, libre=False):
        """libre : mise à plat calculée ; sinon les faces apportent leur patron en mètres"""
        s.cartes.append({'mat': mat, 'dens': dens, 'libre': libre}); return len(s.cartes) - 1

    def som(s, p):
        s.v.append((float(p[0]), float(p[1]), float(p[2]))); return len(s.v) - 1

    def face(s, idx, c, uv=None, nn=None, use=0.0):
        s.f.append(tuple(int(i) for i in idx)); s.c.append(c); s.uv.append(None if uv is None else [tuple(map(float, q)) for q in uv])
        s.nn.append(None if nn is None else [tuple(map(float, q)) for q in nn]); s.us.append(use); s.src.append(None); s._fini = None

    def _copie(s, o, m, cartes, k0):
        """faces de o ajoutées, transformées par m. cartes : décalage ou table des cartes ; k0 : première face de l’original dont on partage le patron"""
        m = np.eye(4) if m is None else m; inv = np.linalg.det(m[:3, :3]) < 0; b, k1 = len(s.v), len(s.f); nm = np.linalg.inv(m[:3, :3])
        if o.v: s.v += [tuple(q) for q in app(m, np.array(o.v))]
        for i, (f, uv, nn, c, u, sr) in enumerate(zip(o.f, o.uv, o.nn, o.c, o.us, o.src)):
            w = None if nn is None else [tuple(q) for q in _nn(np.array(nn) @ nm)]; pas = -1 if inv else 1
            s.f.append(tuple(b + j for j in f[::pas])); s.uv.append(None if uv is None else uv[::pas]); s.nn.append(None if w is None else w[::pas]); s.c.append(c + cartes); s.us.append(u)
            if k0 is None: s.src.append(None if sr is None else (sr[0] + k1, sr[1]))
            else: s.src.append((k0 + i, inv) if sr is None else (k0 + sr[0], sr[1] != inv))
        s._fini = None
        return k1

    def ajoute(s, o, m=None):
        """fond un autre moule dans celui-ci (il y garde ses cartes et ses détails)"""
        b = len(s.cartes); s.cartes += [dict(c) for c in o.cartes]; k = s._copie(o, m, b, None); m = np.eye(4) if m is None else m
        for d in o.details: s.details.append(dict(d, inv=np.linalg.inv(m) @ np.eye(4) if 'inv' not in d else d['inv'] @ np.linalg.inv(m), cartes=[c + b for c in d.get('cartes') or range(len(o.cartes))]))
        if o.peinture: s.details.append({'genre': 'peinture', 'f': o.peinture, 'inv': np.linalg.inv(m), 'cartes': list(range(b, b + len(o.cartes)))})
        return k

    def repete(s, o, mats):
        """le même morceau posé plusieurs fois, avec une seule place dans l’atlas"""
        b = len(s.cartes); k0 = s.ajoute(o, mats[0])
        if len(mats) > 1 and np.linalg.det(mats[0][:3, :3]) < 0: raise ValueError('repete : la première matrice ne doit pas être un reflet')
        for m in mats[1:]: s._copie(o, m, b, k0)
        return s

    def symetrie(s):
        """ajoute le reflet x → −x en partageant la place ; la couture est ramenée exactement sur l’axe (sinon, un fil de jour), ses normales sont redressées"""
        V = np.array(s.v, float); z = np.abs(V[:, 0]) < 6e-4; V[z, 0] = 0
        for i in np.where(z)[0]: s.v[i] = type(s.v[i])(V[i]) if isinstance(s.v[i], (tuple, list)) else V[i]
        for f, nn in zip(s.f, s.nn):
            if nn is None: continue
            for j, i in enumerate(f):
                if V[i, 0] == 0: nn[j] = tuple(_n((0.0, nn[j][1], nn[j][2])))
        o = Maille(); o.v, o.f, o.uv, o.nn, o.c, o.us, o.src, o.cartes = list(s.v), list(s.f), list(s.uv), list(s.nn), list(s.c), list(s.us), list(s.src), s.cartes
        s._copie(o, MIROIR, 0, 0); return s

    def retourne(s):
        """met l’endroit à l’envers"""
        s.f = [f[::-1] for f in s.f]; s.uv = [None if u is None else u[::-1] for u in s.uv]; s.nn = [None if n is None else [tuple(-np.array(q)) for q in n[::-1]] for n in s.nn]; s._fini = None; return s

    def calque(s, modele):
        """même patron et même place que « modele », qui a exactement les mêmes faces (pneu arrière sur pneu avant)"""
        s.modele = modele; return s

    # ---------------- tôles
    def _ruban(s, c, A, B, NA, NB, use=0.0, ferme=False):
        """bande de quadrilatères entre deux lignes de points, normales par bout de segment (N×2×3) ou par point (N×3)"""
        A, B = np.asarray(A, float), np.asarray(B, float); n = len(A); a, b = [s.som(p) for p in A], [s.som(p) for p in B]; m = n if ferme else n - 1
        g = lambda N, i, j: N[i][j] if N.ndim == 3 else N[(i + j) % n]
        NA, NB = np.asarray(NA, float), np.asarray(NB, float)
        for i in range(m):
            j = (i + 1) % n; s.face((a[i], a[j], b[j], b[i]), c, None, (g(NA, i, 0), g(NA, i, 1), g(NB, i, 1), g(NB, i, 0)), use)

    def nappe(s, S, er=2, ek=2, mat='noir', bords='', r=0.003, prof=0.012, dos=None, ep=0.004, fen=None, dens=1.0, inverse=False, lache=1):
        """maille une Nappe. er, ek : pans par intervalle du filet (nombre, liste, ou tableau de paramètres). fen : (r0, r1, k0, k1), une partie seulement.
        bords : lettres des bords roulés : a première ligne, z dernière, d première station, f dernière. dos : matière du dessous (referme la coque),
        lache : une ligne sur combien au dos. inverse : l’endroit de l’autre côté."""
        r0, r1, k0, k1 = fen or (0, S.nr - 1, 0, S.nk - 1); sg = -1.0 if inverse else 1.0

        def grad(e, a, b, plis):
            if isinstance(e, np.ndarray): return np.unique(np.concatenate([e[(e >= a) & (e <= b)], [a, b], [p for p in plis if a < p < b]]))
            q = [a]
            for i in range(int(math.floor(a)), int(math.ceil(b))):
                u, v = max(a, i), min(b, i + 1)
                if v - u > 1e-6: q += list(np.linspace(u, v, max(1, (e[i] if hasattr(e, '__len__') else e)) + 1)[1:])
            return np.array(q)
        qr, qk = grad(er, r0, r1, S.pr), grad(ek, k0, k1, S.pk); P = S.points(qr, qk); N = np.zeros_like(P); mr, mk = [], []
        for plis, q, l in ((S.pr, qr, mr), (S.pk, qk, mk)):
            for a, b in zip(plis[:-1], plis[1:]):
                i = np.where((q >= a - 1e-9) & (q <= b + 1e-9))[0]
                if len(i) > 1: l.append((i, (a, b)))
        mo = []
        for i, br in mr:
            for k, bk in mk: n = S.normales(qr[i], qk[k], br, bk) * sg; mo.append((i, k, n)); N[np.ix_(i, k)] += n
        N = _nn(N); nr, nk = len(qr), len(qk); c = s.carte(mat, dens, True); In = P.copy(); O = {}
        for b in bords:
            if b in 'az': i, i2, tg = (0, 1, 1) if b == 'a' else (nr - 1, nr - 2, 1); e, t, n = P[i] - P[i2], np.gradient(P[i], axis=0), N[i]
            else: i, i2 = (0, 1) if b == 'd' else (nk - 1, nk - 2); e, t, n = P[:, i] - P[:, i2], np.gradient(P[:, i], axis=0), N[:, i]
            t = _nn(t); e = e - n * (e * n).sum(1)[:, None]; e = _nn(e - t * (e * t).sum(1)[:, None]); O[b] = e
            if b in 'az': In[i] -= e * r
            else: In[:, i] -= e * r
        for i, k, n in mo:                                                                     # la surface, morceau par morceau entre les plis
            ids = [[s.som(In[a, b]) for b in k] for a in i]
            for a in range(len(i) - 1):
                for b in range(len(k) - 1):
                    q = [(a, b), (a, b + 1), (a + 1, b + 1), (a + 1, b)]; q = q[::-1] if inverse else q
                    s.face([ids[u][v] for u, v in q], c, None, [n[u, v] for u, v in q])
        D = In - N * ep
        for b in bords:                                                                        # bord roulé : arrondi puis retour
            if b in 'az': i = 0 if b == 'a' else nr - 1; a_, p, n, d = In[i], P[i], N[i], D[i]; morceaux = [(k, [q for j, k2, q in mo if k2 is k and i in j][0][0 if b == 'a' else -1]) for k, _ in mk]
            else: i = 0 if b == 'd' else nk - 1; a_, p, n, d = In[:, i], P[:, i], N[:, i], D[:, i]; morceaux = [(j, [q for j2, k, q in mo if j2 is j and i in k][0][:, 0 if b == 'd' else -1]) for j, _ in mr]
            o = O[b]; sens = (b in 'zd') != inverse                                             # sens de parcours pour que l’endroit regarde dehors
            NN = np.concatenate([np.stack([q[:-1], q[1:]], 1) for _, q in morceaux])
            u = lambda *x: [w[::-1] for w in x] if sens else list(x)
            sw = (lambda w: w[::-1, ::-1]) if sens else (lambda w: w)
            l1, l2, l3 = u(a_, p - n * r, p - n * prof); o2 = o[::-1] if sens else o
            s._ruban(c, l2, l1, o2, sw(NN), 1.0) if r else None; s._ruban(c, l3, l2 if r else l1, o2, o2)
            if dos:
                l4, = u(d); s._ruban(c, l4, l3, -o2, -o2)
        if dos:
            cd = s.carte(dos, dens * 0.55, True)
            ir, ik = (np.unique(np.concatenate([np.arange(0, n, lache), [n - 1]])) for n in (nr, nk))
            ids = [[s.som(D[a, b]) for b in ik] for a in ir]
            for a in range(len(ir) - 1):
                for b in range(len(ik) - 1):
                    q = [(a, b), (a + 1, b), (a + 1, b + 1), (a, b + 1)]; q = q[::-1] if inverse else q
                    s.face([ids[u_][v] for u_, v in q], cd, None, [-N[ir[u_], ik[v]] for u_, v in q])
        return s

    def decoupe(s, G, contour, mat, trous=(), pas=0.06, lignes=(), r=0.003, prof=0.010, dos=None, ep=0.004, dens=1.0, bords=True, points=(), axe=False):
        """taille un contour (direct, dans le plan du Galbe), percé ou non, dans une tôle galbée. lignes : polylignes que les arêtes doivent suivre
        (plis, bords de creux). r, prof : arrondi du bord et profondeur du retour (prof 0 : bord franc). bords : False, ou True. axe : moitié d’une pièce
        symétrique, sans bord le long de a = 0 (M.symetrie() fait l’autre moitié)"""
        import bpy                                                                              # mathutils vient avec lui
        from mathutils.geometry import delaunay_2d_cdt
        from mathutils import Vector
        C = [np.asarray(contour, float)] + [np.asarray(t, float) for t in trous]
        if _aire(C[0]) < 0: C[0] = C[0][::-1]
        C[1:] = [t[::-1] if _aire(t) > 0 else t for t in C[1:]]; r_ = r if bords else 0.0; Bi, Od = [], []
        for c in C:                                                                            # bord rentré de r, mesuré sur la tôle
            o = _dehors(c); e = 1e-3; o = np.where((np.abs(c[:, :1]) < 1e-5) & axe, o * (0, 1), o); k = np.linalg.norm(G.p(c + o * e) - G.p(c), axis=1) / e / np.maximum(np.linalg.norm(o, axis=1), 1e-9); Od.append(o); Bi.append(c - o * (r_ / np.maximum(k, 0.3))[:, None])
        a, b = Bi[0].min(0), Bi[0].max(0); g = []
        if pas:
            j = 0; y = a[1] + pas * 0.5
            while y < b[1]:
                x = a[0] + pas * (0.25 if j % 2 else 0.75)
                while x < b[0]: g.append((x, y)); x += pas
                y += pas * 0.866; j += 1
        g = np.array(list(g) + [tuple(q) for q in points], float).reshape(-1, 2)
        def bon(g, marge):
            if not len(g): return np.zeros(0, bool)
            m = dedans(g, Bi[0]) & (dist_ligne(g, Bi[0], True)[0] > marge)
            for t in Bi[1:]: m &= ~dedans(g, t) & (dist_ligne(g, t, True)[0] > marge)
            for l in lignes: m &= dist_ligne(g, l)[0] > marge * 0.9
            return m
        g = g[bon(g, (pas or 0.02) * 0.42)]; fixes, ar = [], []; q0 = 0
        for c in Bi: fixes.append(c); ar += [(q0 + i, q0 + (i + 1) % len(c)) for i in range(len(c))]; q0 += len(c)
        for l in lignes: l = np.asarray(l, float); fixes.append(l); ar += [(q0 + i, q0 + i + 1) for i in range(len(l) - 1)]; q0 += len(l)
        fixes = np.vstack(fixes)
        for tour_ in range(4):
            X = np.vstack([fixes, g]); v, _, f, _, _, _ = delaunay_2d_cdt([Vector(q) for q in X], ar, [], 0, 1e-7); v = np.array([tuple(q) for q in v]); f = np.array(f, int)
            ce = v[f].mean(1); k = dedans(ce, Bi[0])
            for t in Bi[1:]: k &= ~dedans(ce, t)
            f = f[k]; p = v[f]; ai = _x2(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); f = f[np.abs(ai) > 1e-10]; ai = ai[np.abs(ai) > 1e-10]
            if tour_ == 3 or not len(g): break
            som_, nb = np.zeros_like(v), np.zeros(len(v))                                       # points intérieurs ramenés au milieu de leurs voisins
            for i, j in ((0, 1), (1, 2), (2, 0), (1, 0), (2, 1), (0, 2)): np.add.at(som_, f[:, i], v[f[:, j]]); np.add.at(nb, f[:, i], 1)
            mo = som_ / np.maximum(nb, 1)[:, None]; g2 = mo[len(fixes):len(fixes) + len(g)] if len(v) == len(X) else g; ok = bon(g2, (pas or 0.02) * 0.36); g = np.where(ok[:, None], g2, g)
        f = np.where((ai > 0)[:, None], f, f[:, ::-1]); repere_direct = np.linalg.det([np.eye(3)[G.ax[0]], np.eye(3)[G.ax[1]], np.array(G.base) * G.sens]) > 0
        f = f if repere_direct else f[:, ::-1]; P, N = G.p(v), G.n(v); car = s.carte(mat, dens, True); ids = [s.som(p) for p in P]
        ce = v[f].mean(1); co = v[f] + (ce[:, None] - v[f]) * 0.05; No = G.n(co.reshape(-1, 2)).reshape(-1, 3, 3)          # un côté du pli ou l’autre, vu du milieu de la face
        for t, q in zip(f, No): n = N[t]; vif = (n * q).sum(1) < 0.985; s.face([ids[i] for i in t], car, None, np.where(vif[:, None], q, n))
        if bords and prof:
            for c, bi, o in zip(C, Bi, Od):
                n = G.n(c); p = G.p(c); o3 = G.p(c + o * 1e-3) - p; t = _nn(np.roll(p, -1, 0) - np.roll(p, 1, 0)); o3 = o3 - n * (o3 * n).sum(1)[:, None]
                e = _nn(np.roll(p, -1, 0) - p); os_ = np.cross(e, n) ; os_ = _nn(os_ * np.sign((os_ * o3).sum(1))[:, None])     # sortie de chaque segment
                pv = np.roll(os_, 1, 0); doux = (os_ * pv).sum(1) > 0.75; m = _nn(os_ + pv); g0 = np.where(doux[:, None], m, os_); g1 = np.where(np.roll(doux, -1)[:, None], np.roll(m, -1, 0), os_)
                OO = np.stack([g0, g1], 1); NN = np.stack([n, np.roll(n, -1, 0)], 1); l1, l2, l3 = G.p(bi), p - n * r, p - n * prof; av = len(s.f); vus = (np.abs(c[:, 0]) < 1e-5) & axe; sauf = np.where(vus & np.roll(vus, -1))[0]
                if repere_direct: s._ruban(car, l1[::-1], l2[::-1], np.roll(NN[::-1, ::-1], -1, 0), np.roll(OO[::-1, ::-1], -1, 0), 1.0, True); s._ruban(car, l2[::-1], l3[::-1], np.roll(OO[::-1, ::-1], -1, 0), np.roll(OO[::-1, ::-1], -1, 0), 0.0, True)
                else: s._ruban(car, l1, l2, NN, OO, 1.0, True); s._ruban(car, l2, l3, OO, OO, 0.0, True)
                if dos:
                    l4 = G.p(bi) - n * ep
                    if repere_direct: s._ruban(car, l3[::-1], l4[::-1], -np.roll(OO[::-1, ::-1], -1, 0), -np.roll(OO[::-1, ::-1], -1, 0), 0.0, True)
                    else: s._ruban(car, l3, l4, -OO, -OO, 0.0, True)
                if len(sauf):                                                                  # rien sur la couture
                    nb = len(c); g = [k for k in range(av, len(s.f)) if ((nb - 2 - (k - av) % nb) % nb if repere_direct else (k - av) % nb) not in sauf]; g = list(range(av)) + g
                    for q in ('f', 'uv', 'nn', 'c', 'us', 'src'): setattr(s, q, [getattr(s, q)[k] for k in g])
        if dos:
            cd = s.carte(dos, dens * 0.55, True); ids = [s.som(p) for p in P - N * ep]
            for t in f: s.face([ids[i] for i in t[::-1]], cd, None, -N[t[::-1]])
        return s

    # ---------------- tubes et pièces tournées
    def tube(s, pts, r, n=8, mat='acier_noir', bouts='', dens=1.0, plat=1.0, haut=(0, 1, 0), rep=0.0, a0=0.0):
        """tube le long de pts (r : rayon, ou un par point). bouts : 'd' et 'f' ferment le début et la fin. plat : écrasement de la section selon « haut ».
        rep : longueur au bout de laquelle le patron se répète (économie d’atlas pour les longues barres ; 0 : jamais)"""
        P = np.asarray(pts, float); K = len(P); r = np.full(K, float(r)) if np.isscalar(r) else np.asarray(r, float); t = _nn(np.gradient(P, axis=0) if K == 2 else np.vstack([P[1] - P[0], _nn(P[1:-1] - P[:-2]) + _nn(P[2:] - P[1:-1]), P[-1] - P[-2]]))
        x = np.cross(haut, t[0]); x = _n(x if np.linalg.norm(x) > 0.05 else np.cross((0.31, 0.1, 0.95), t[0])); w = np.arange(n + 1) / n * 2 * np.pi + rad(a0); X, Y = [], []
        for i in range(K):
            if i: x = tourne_vers(t[i - 1], t[i]) @ x
            x = _n(x - t[i] * (x @ t[i])); X.append(x); Y.append(np.cross(t[i], x))
        X, Y = np.array(X), np.array(Y); c_, s_ = np.cos(w), np.sin(w)
        A = P[:, None] + (X[:, None] * c_[None, :, None] + Y[:, None] * s_[None, :, None] * plat) * r[:, None, None]; dr = np.gradient(r, np.maximum(_long(P), 1e-9) + np.arange(K) * 1e-9) if K > 1 else r * 0
        N = _nn(X[:, None] * c_[None, :, None] * plat + Y[:, None] * s_[None, :, None] - t[:, None] * dr[:, None, None]); L = _long(P); c = s.carte(mat, dens); ids = [[s.som(q) for q in a[:n]] for a in A]; per = 2 * math.pi * float(r.mean()) * (1 + plat) / 2
        for i in range(K - 1):
            v0, v1 = L[i], L[i + 1]
            if rep: k = math.floor(v0 / rep + 1e-6) * rep; v0, v1 = v0 - k, v1 - k
            for j in range(n):
                j2 = (j + 1) % n; s.face((ids[i][j], ids[i][j2], ids[i + 1][j2], ids[i + 1][j]), c, ((j / n * per, v0), ((j + 1) / n * per, v0), ((j + 1) / n * per, v1), (j / n * per, v1)), (N[i, j], N[i, j + 1], N[i + 1, j + 1], N[i + 1, j]))
        for q, i, sg in (('d', 0, -1), ('f', K - 1, 1)):
            if q in bouts:
                cc = s.carte(mat, dens); o = [(math.cos(a) * r[i], math.sin(a) * r[i] * plat) for a in w[:n]]; ce = range(n) if sg > 0 else range(n - 1, -1, -1); ce = list(ce); nn = t[i] * sg
                for k in range(1, n - 1): s.face([ids[i][ce[0]], ids[i][ce[k]], ids[i][ce[k + 1]]], cc, [o[ce[0]], o[ce[k]], o[ce[k + 1]]], [nn] * 3)
        return s

    def tour(s, prof, n=16, mat='acier_noir', m=None, vif=40, dens=1.0, rep=1, mats=None, a0=0.0, use=None, oval=1.0, bande=False):
        """pièce tournée autour de z. prof : [(rayon, z), …] parcouru du dessous vers le dessus, l’endroit à droite du trajet (dehors quand z monte).
        vif : angle au-delà duquel une arête reste vive. rep : secteurs qui partagent le même patron. mats : matière de chaque segment. m : pose.
        bande : tout le profil en un seul déroulé (soufflets, pièces allongées)"""
        P = np.asarray(prof, float); K = len(P) - 1; d = np.diff(P, axis=0); l = np.linalg.norm(d, axis=1); sn = np.stack([d[:, 1], -d[:, 0]], 1) / np.maximum(l, 1e-12)[:, None]; cs = math.cos(rad(vif)); m = np.eye(4) if m is None else m
        Na, Nb = sn.copy(), sn.copy()
        for k in range(K - 1):
            if sn[k] @ sn[k + 1] > cs: q = _n(sn[k] * l[k] ** 0.5 + sn[k + 1] * l[k + 1] ** 0.5); Nb[k] = q; Na[k + 1] = q
        w = np.arange(n + 1) / n * 2 * np.pi + rad(a0); co, si = np.cos(w), np.sin(w); per = max(1, n // rep); av = None
        ids = [[s.som(app(m, (max(r, 0) * co[j], max(r, 0) * si[j] * oval, z))) for j in range(n if r > 1e-6 else 1)] for r, z in P]; g = lambda k, j: ids[k][j % n] if len(ids[k]) > 1 else ids[k][0]
        nm = np.linalg.inv(m[:3, :3]); inv = np.linalg.det(m[:3, :3]) < 0
        for k in range(K):
            genre = 'p' if abs(d[k, 0]) > abs(d[k, 1]) * 1.3 and not bande else 'b'; mk = mats[k] if mats else mat
            if (genre, mk) != av or genre == 'p' and np.sign(d[k, 0]) != np.sign(d[k - 1, 0]): c = s.carte(mk, dens); vv = 0.0; rr = P[k:k + 2, 0].mean() if genre == 'p' else max(P[k, 0], P[k + 1, 0]); av = (genre, mk)
            for j in range(n):
                q = [(k, j, Na[k]), (k, j + 1, Na[k]), (k + 1, j + 1, Nb[k]), (k + 1, j, Nb[k])]; uv = []
                for a, b, _ in q:
                    b0 = b - (j // per) * per
                    uv.append((P[a, 0] * math.cos(w[b0]), P[a, 0] * math.sin(w[b0])) if genre == 'p' else ((w[b0] - w[0]) * rr, vv + (l[k] if a > k else 0)))
                idx = [g(a, b) for a, b, _ in q]; nn = [_n(np.array((nv[0] * co[b], nv[0] * si[b] / oval, nv[1])) @ nm) for _, b, nv in q]; garde = [i for i in range(4) if idx[i] != idx[i - 1]]
                if len(set(idx)) < 3: continue
                idx, uv, nn = [idx[i] for i in garde], [uv[i] for i in garde], [nn[i] for i in garde]
                if inv: idx, uv, nn = idx[::-1], uv[::-1], nn[::-1]
                s.face(idx, c, uv, nn, (use[k] if use else 0.0))
            vv += l[k]
        return s

    def soufflet(s, r0, r1, l, plis=5, n=10, mat='caoutchouc', m=None, creux=0.22, dens=1.0):
        """soufflet autour de z, de rayon r0 (en 0) à r1 (en l)"""
        p = [(r0, 0.0)]
        for i in range(plis): t = (i + 0.5) / plis; r = r0 + (r1 - r0) * t; p += [(r * (1 - creux), l * (0.04 + 0.90 * (i + 0.10) / plis)), (r * 1.05, l * (0.04 + 0.90 * (i + 0.55) / plis))]
        p += [(r1 * 0.90, l * 0.95), (r1 * 0.86, l)]; return s.tour(p, n, mat, m, vif=100, dens=dens, bande=True)

    def boite(s, l, m=None, mat='acier_noir', dens=1.0, sans='', effile=(1, 1), ch=0.0):
        """pavé centré de dimensions l (x, y, z) ; effile : facteurs en x et y de la face +z ; sans : lettres des faces ôtées parmi 'xXyYzZ' (minuscule : côté −).
        Une seule carte en croix : rien n’est perdu. ch : chanfrein d’un pan sur les arêtes parallèles à z"""
        m = np.eye(4) if m is None else m; a, b, c = (q / 2 for q in l); ex, ey = effile; inv = np.linalg.det(m[:3, :3]) < 0
        if ch: k = trace([(-a, -b, ch), (a, -b, ch), (a, b, ch), (-a, b, ch)], 1); return s.extrude(k, l[2], m @ T(0, 0, -c), mat, dens, ''.join(q for q in 'zZ' if q not in sans), effile=effile)
        V = [app(m, (x * a * (ex if z > 0 else 1), y * b * (ey if z > 0 else 1), z * c)) for z in (-1, 1) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; i = [s.som(p) for p in V]; ca = s.carte(mat, dens); L = [2 * a, 2 * b, 2 * a, 2 * b]; u = 0.0
        for k, nom in enumerate('yXYx'):
            q, w = [i[k], i[(k + 1) % 4], i[4 + (k + 1) % 4], i[4 + k]], [(u, 0), (u + L[k], 0), (u + L[k], 2 * c), (u, 2 * c)]; u += L[k]
            if nom not in sans: s.face(q[::-1] if inv else q, ca, w[::-1] if inv else w)
        for nom, q, w in (('Z', [i[4], i[5], i[6], i[7]], [(0, 2 * c), (2 * a, 2 * c), (2 * a, 2 * c + 2 * b), (0, 2 * c + 2 * b)]), ('z', [i[3], i[2], i[1], i[0]], [(0, -2 * b), (2 * a, -2 * b), (2 * a, 0), (0, 0)])):
            if nom not in sans: s.face(q[::-1] if inv else q, ca, w[::-1] if inv else w)
        return s

    def extrude(s, c, h, m=None, mat='acier_noir', dens=1.0, faces='Z', ch=0.0, effile=(1, 1), fond=False, use=0.8, dessus=None, vif=40):
        """contour plan (x, y) tiré sur h le long de z : plaque, gousset, came. faces : 'Z' dessus, 'z' dessous. ch : chanfrein du bord de dessus.
        dessus : autre matière pour la face de dessus"""
        import bpy
        from mathutils.geometry import tessellate_polygon
        from mathutils import Vector
        m = np.eye(4) if m is None else m; c = np.asarray(c, float); c = c if _aire(c) > 0 else c[::-1]; n = len(c); inv = np.linalg.det(m[:3, :3]) < 0; nm = np.linalg.inv(m[:3, :3]); ca = s.carte(mat, dens); e = np.asarray(effile, float)
        o = _dehors(c); per = np.concatenate([[0], np.cumsum(np.linalg.norm(np.roll(c, -1, 0) - c, axis=1))]); en = _nn(np.roll(c, -1, 0) - c); en = np.stack([en[:, 1], -en[:, 0]], 1); pv = np.roll(en, 1, 0); doux = (en * pv).sum(1) > math.cos(rad(vif)); mo = _nn(en + pv)
        z3 = lambda q, z: np.column_stack([q, np.full(len(q), z)]); B = [z3(c, 0.0), z3(c * e, h - ch)] + ([z3((c - o * ch) * e, h)] if ch else []); ids = [[s.som(p) for p in app(m, b)] for b in B]
        def pose(q, uv, nn, u=0.0, car=ca): nn = [_n(np.asarray(k, float) @ nm) for k in nn]; s.face(q[::-1] if inv else q, car, uv[::-1] if inv else uv, nn[::-1] if inv else nn, u)
        for i in range(n):
            j = (i + 1) % n; n0 = np.append(mo[i] if doux[i] else en[i], 0); n1 = np.append(mo[j] if doux[j] else en[i], 0); u0, u1 = per[i], per[i + 1]
            pose([ids[0][i], ids[0][j], ids[1][j], ids[1][i]], [(u0, 0), (u1, 0), (u1, h - ch), (u0, h - ch)], [n0, n1, n1, n0])
            if ch: up = np.array((0, 0, 1.0)); pose([ids[1][i], ids[1][j], ids[2][j], ids[2][i]], [(u0, h - ch), (u1, h - ch), (u1, h + ch * 0.4), (u0, h + ch * 0.4)], [n0, n1, up, up], use)
        for q, bo, sg in (('Z', B[-1], 1), ('z', B[0], -1)):
            if q not in faces and not (q == 'z' and fond): continue
            cc = s.carte((dessus or mat) if q == 'Z' else mat, dens); X = bo[:, :2]; w = ids[-1] if q == 'Z' else ids[0]
            for t in tessellate_polygon([[Vector((a, b, 0)) for a, b in X]]):
                t = list(t); p = X[t]; ar = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[1, 1] - p[0, 1]) * (p[2, 0] - p[0, 0])
                if abs(ar) < 1e-12: continue
                t = t if ar * sg > 0 else t[::-1]; pose([w[i] for i in t], [X[i] for i in t], [(0, 0, sg)] * 3, 0.0, cc)
        return s

    def boulon(s, m, r=0.006, h=0.005, mat='zingue', rond=False, rondelle=True, dens=1.0):
        """tête de vis posée en z = 0 du repère m : six pans (ou ronde), rondelle comprise ; seize à vingt-huit triangles"""
        if rondelle: s.tour([(r * 1.55, 0), (r * 1.5, h * 0.22), (r * 0.9, h * 0.24)], 8, mat, m, dens=dens)
        if rond: return s.tour([(r, 0), (r * 0.94, h * 0.6), (r * 0.6, h), (0, h * 1.06)], 8, mat, m, vif=70, dens=dens)
        return s.tour([(r, 0), (r, h * 0.86), (r * 0.8, h), (0, h)], 6, mat, m, vif=30, dens=dens, use=[0, 1, 0])

    def ressort(s, r, d, h, tours, n=8, mat='ressort', m=None, dens=1.0, plein=0.6):
        """ressort hélicoïdal autour de z, de 0 à h : rayon moyen r, fil d. Seul le côté du fil qu’on voit existe, en deux facettes à normales rondes ;
        toutes les spires partagent un même patron. plein : spires jointives à chaque bout"""
        m = np.eye(4) if m is None else m; K = int(round(tours * n)); t = np.arange(K + 1) / n; q = np.clip(t, 0, tours); z = np.interp(q, [0, plein, tours - plein, tours], [d * 0.4, d * (0.4 + plein), h - d * (0.4 + plein), h - d * 0.4])
        w = q * 2 * np.pi; ce = np.column_stack([r * np.cos(w), r * np.sin(w), z]); ra = np.column_stack([np.cos(w), np.sin(w), 0 * w]); an = np.array([-108, 0, 108]) * np.pi / 180; ca = s.carte(mat, dens); nm = np.linalg.inv(m[:3, :3]); inv = np.linalg.det(m[:3, :3]) < 0
        up = np.array((0, 0, 1.0)); A = ce[:, None] + (ra[:, None] * np.cos(an)[None, :, None] + up * np.sin(an)[None, :, None]) * d / 2; N = ra[:, None] * np.cos(an)[None, :, None] + up * np.sin(an)[None, :, None]; ids = [[s.som(p) for p in app(m, a)] for a in A]; pas = 2 * math.pi * r / n; per = d / 2 * rad(216) / 2
        for i in range(K):
            for j in range(2):
                f = [ids[i][j], ids[i + 1][j], ids[i + 1][j + 1], ids[i][j + 1]]; uv = [(0, j * per), (pas, j * per), (pas, (j + 1) * per), (0, (j + 1) * per)]; nn = [_n(v @ nm) for v in (N[i, j], N[i + 1, j], N[i + 1, j + 1], N[i, j + 1])]
                s.face(f[::-1] if inv else f, ca, uv[::-1] if inv else uv, nn[::-1] if inv else nn)
        return s

    # ---------------- détails peints (hauteurs en mètres, couleurs sRGB 0-255)
    def _detail(s, genre, **o): s.details.append(dict(genre=genre, **o)); return s

    def vis(s, p, n=None, r=0.005, genre='btr', coul=None):
        """une ou plusieurs vis peintes : p (3) ou (N×3) ; n : direction de la tête (d’office, la normale de la surface). genre : 'six' six pans,
        'btr' six pans creux, 'croix', 'agrafe' (rivet plastique noir)"""
        for q in np.atleast_2d(np.asarray(p, float)): s._detail('vis', p=q, n=None if n is None else _n(n), r=r, tete=genre, coul=coul)
        return s

    def rainure(s, pts, larg=0.004, prof=0.002, noir=0.55, ferme=False):
        """sillon : joint entre deux pièces, ligne de moulage ; noir : part de noircissement du fond"""
        return s._detail('ligne', pts=np.asarray(pts, float), larg=larg, h=-prof, noir=noir, ferme=ferme, plat=0.35)

    def nervure(s, pts, larg=0.008, haut=0.002, ferme=False, plat=0.4):
        return s._detail('ligne', pts=np.asarray(pts, float), larg=larg, h=haut, noir=0.0, ferme=ferme, plat=plat)

    def cordon(s, pts, larg=0.006, ferme=True):
        """cordon de soudure : vagues régulières"""
        return s._detail('cordon', pts=np.asarray(pts, float), larg=larg, ferme=ferme)

    def couture(s, pts, pas=0.0075, fil=(150, 148, 142), larg=0.0016, ferme=False):
        """surpiqûre : points de fil dans un léger creux"""
        return s._detail('couture', pts=np.asarray(pts, float), pas=pas, fil=fil, larg=larg, ferme=ferme)

    def motif(s, m, larg, haut, f, epais=0.03):
        """f(a, b) → dict(h=, col=, rug=, op=) sur un rectangle posé en m (z sort) : crampons, quadrillage, perforations. a, b en mètres"""
        return s._detail('motif', m=m, larg=larg, haut=haut, f=f, epais=epais)

    def autocollant(s, m, larg, haut, image, epais=0.03, relief=0.00012, rug=0.32):
        """image RGBA (PIL ou tableau) collée en projection sur le rectangle"""
        return s._detail('image', m=m, larg=larg, haut=haut, im=np.asarray(image), epais=epais, relief=relief, rug=rug)

    def pastille(s, base, m, l, h, image, mat='etiquette', nx=3, ny=2, ecart=0.0007, dens=3.0):
        """étiquette souple collée sur la Maille « base » : grille projetée le long de −z du repère m, posée un peu au-dessus de la tôle. Pour un texte qui
        doit se lire à l’endroit sur une pièce en miroir"""
        from mathutils import Vector
        from mathutils.bvhtree import BVHTree
        P = base.fini()['p'].reshape(-1, 3); t = BVHTree.FromPolygons([Vector(q) for q in P], [(i, i + 1, i + 2) for i in range(0, len(P), 3)]); z = m[:3, 2]; c = s.carte(mat, dens); ids, uv = [], []
        for j in range(ny + 1):
            for i in range(nx + 1):
                a, b = (i / nx - 0.5) * l, (j / ny - 0.5) * h; o = app(m, (a, b, 0.05)); q = t.ray_cast(Vector(o), Vector(-z), 0.12)[0]; q = app(m, (a, b, 0)) if q is None else np.array(q); ids.append(s.som(q + z * ecart)); uv.append((a, b))
        for j in range(ny):
            for i in range(nx): k = [j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i]; s.face([ids[q] for q in k], c, [uv[q] for q in k])
        return s.autocollant(m, l, h, image, epais=0.02)

    # ---------------- mise au net
    def fini(s):
        """triangles prêts : p (T×3×3), n (T×3×3), uv (T×3×2, mètres), ile (T), use (T), maitre (T : vrai si ce triangle est l’original de son patron) ;
        et la liste des îles {mat, dens, carte}"""
        if s._fini: return s._fini
        V = np.array(s.v, float).reshape(-1, 3); tri, fa, coin = [], [], []; coupe = {}
        for k, f in enumerate(s.f):
            if s.src[k] is None:
                if len(f) == 3: q = [(0, 1, 2)]
                else: p = V[list(f)]; q = [(0, 1, 3), (1, 2, 3)] if np.sum((p[0] - p[2]) ** 2) > np.sum((p[1] - p[3]) ** 2) * 1.0001 else [(0, 1, 2), (0, 2, 3)]
                q = [t for t in q if np.linalg.norm(np.cross(V[f[t[1]]] - V[f[t[0]]], V[f[t[2]]] - V[f[t[0]]])) > 1e-10]; coupe[k] = (len(tri), q)
            else:
                k0, inv = s.src[k]; n = len(f); q = [tuple(n - 1 - i for i in t[::-1]) for t in coupe[k0][1]] if inv else coupe[k0][1]
            for t in q: tri.append([f[i] for i in t]); fa.append(k); coin.append(t)
        tri, fa, coin = np.array(tri, int), np.array(fa), np.array(coin, int); P = V[tri]; e = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); maitre = np.array([s.src[k] is None for k in fa]); carte = np.array(s.c)[fa]
        # patrons : donnés, ou mis à plat morceau par morceau
        uv = np.zeros((len(tri), 3, 2)); ile = np.full(len(tri), -1); iles = []; orig = np.arange(len(tri))
        for c, ca in enumerate(s.cartes):
            k = np.where((carte == c) & maitre)[0]
            if not len(k): continue
            if not ca['libre']:
                for t in k: uv[t] = [s.uv[fa[t]][i] for i in coin[t]]
                ile[k] = len(iles); iles.append({'mat': ca['mat'], 'dens': ca['dens'] * s.dens, 'carte': c}); continue
            _, w = np.unique(np.round(P[k].reshape(-1, 3) / 2e-5).astype(np.int64), axis=0, return_inverse=True); w = w.reshape(-1, 3); comp = _morceaux(w)
            for z in np.unique(comp):
                kk = k[comp == z]; u, f = np.unique(w[comp == z], return_inverse=True); f = f.reshape(-1, 3); X = np.zeros((len(u), 3)); X[f.ravel()] = P[kk].reshape(-1, 3); uv[kk] = deplier(X, f, s.nom)[f]
                ile[kk] = len(iles); iles.append({'mat': ca['mat'], 'dens': ca['dens'] * s.dens, 'carte': c})
        for t in np.where(~maitre)[0]:                                                          # copies : le patron de l’original
            k0, inv = s.src[fa[t]]; d, q = coupe[k0]; i = [j for j in range(len(q)) if sorted((len(s.f[fa[t]]) - 1 - a) if inv else a for a in q[j]) == sorted(coin[t])][0]; uv[t] = uv[d + i][::-1] if inv else uv[d + i]; ile[t] = ile[d + i]; orig[t] = d + i
        # normales : données, ou moyenne pondérée par la surface et l’angle entre faces à moins de 50°
        N = np.zeros((len(tri), 3, 3)); don = np.array([s.nn[k] is not None for k in fa])
        for t in np.where(don)[0]: N[t] = [s.nn[fa[t]][i] for i in coin[t]]
        if (~don).any():
            Sn = np.zeros((len(s.f), 3)); np.add.at(Sn, fa, e); Sa = np.linalg.norm(Sn, axis=1); Sn = _nn(Sn); cle = np.unique(np.round(P.reshape(-1, 3) / 2e-5).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1, 3); au = {}
            for t in np.where(~don)[0]:
                for i in range(3): au.setdefault(cle[t, i], []).append((t, i))
            lim = math.cos(rad(50))
            for l in au.values():
                ts = np.array([t for t, _ in l]); n = Sn[fa[ts]]; an = [math.acos(np.clip(_n(P[t, (i + 1) % 3] - P[t, i]) @ _n(P[t, (i + 2) % 3] - P[t, i]), -1, 1)) for t, i in l]; m = ((n @ n.T) > lim) * (Sa[fa[ts]] * np.array(an))[None]
                for (t, i), q in zip(l, _nn(m @ n)): N[t, i] = q
        s._fini = {'p': P, 'n': _nn(N), 'uv': uv, 'ile': ile, 'use': np.array(s.us)[fa], 'maitre': maitre, 'iles': iles, 'carte': carte, 'orig': orig}
        if s.modele is not None:
            o = s.modele.fini()
            if len(o['uv']) != len(uv): raise ValueError('calque : %s et %s n’ont pas les mêmes faces' % (s.nom, s.modele.nom))
            s._fini.update(uv=o['uv'], ile=o['ile'], iles=o['iles'])
        return s._fini

    def triangles(s): return len(s.fini()['p'])


def _morceaux(w):
    """composantes connexes d’une liste de triangles (sommets partagés)"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    n = w.max() + 1; a = np.concatenate([w[:, 0], w[:, 1]]); b = np.concatenate([w[:, 1], w[:, 2]]); return connected_components(coo_matrix((np.ones(len(a)), (a, b)), (n, n)), False)[1][w[:, 0]]


# ===================================================================== mise à plat
def deplier(P, F, nom='', tours=14):
    """Mise à plat presque isométrique (ARAP) d’un morceau de surface sans anse : départ conforme (moindres carrés), puis alternance rotations / sommets."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import splu, spsolve
    n, m = len(P), len(F); a, b, c = P[F[:, 0]], P[F[:, 1]], P[F[:, 2]]; e = b - a; L = np.linalg.norm(e, axis=1); x = e / L[:, None]; z = np.cross(e, c - a); A2 = np.linalg.norm(z, axis=1); y = np.cross(z / A2[:, None], x)
    X = np.zeros((m, 3, 2)); X[:, 1, 0] = L; X[:, 2, 0] = ((c - a) * x).sum(1); X[:, 2, 1] = ((c - a) * y).sum(1)
    if n == 3: r = np.zeros((3, 2)); r[F[0]] = X[0]; return r
    # départ conforme : deux points épinglés, les plus éloignés
    W = np.stack([X[:, 2] - X[:, 1], X[:, 0] - X[:, 2], X[:, 1] - X[:, 0]], 1) / np.sqrt(A2)[:, None, None]; i0 = int(np.linalg.norm(P - P.mean(0), axis=1).argmax()); i1 = int(np.linalg.norm(P - P[i0], axis=1).argmax()); d = np.linalg.norm(P[i1] - P[i0])
    li = np.repeat(np.arange(m), 3); co = F.ravel(); re, im = W[..., 0].ravel(), W[..., 1].ravel()
    M = coo_matrix((np.concatenate([re, -im, im, re]), (np.concatenate([li, li, li + m, li + m]), np.concatenate([co, co + n, co, co + n]))), (2 * m, 2 * n)).tocsc(); pin = [i0, i1, i0 + n, i1 + n]; val = np.array([0, d, 0, 0.0]); lib = np.setdiff1d(np.arange(2 * n), pin)
    Ml = M[:, lib]; sol = spsolve((Ml.T @ Ml).tocsc(), -(Ml.T @ (M[:, pin] @ val))); U = np.zeros(2 * n); U[lib] = sol; U[pin] = val; U = np.stack([U[:n], U[n:]], 1)
    p = U[F]; ai = _x2(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); U *= math.sqrt(A2.sum() / max(1e-12, np.abs(ai).sum()))
    if ai.sum() < 0: U[:, 1] *= -1
    U0 = U.copy(); cot = np.zeros((m, 3))
    for i in range(3): u, v = X[:, (i + 1) % 3] - X[:, i], X[:, (i + 2) % 3] - X[:, i]; cot[:, i] = np.maximum((u * v).sum(1) / np.maximum(np.abs(_x2(u, v)), 1e-12), 0.03)
    I, J, K = [], [], []
    for i in range(3): p_, q, w = F[:, (i + 1) % 3], F[:, (i + 2) % 3], cot[:, i]; I += [p_, q, p_, q]; J += [p_, q, q, p_]; K += [w, w, -w, -w]
    Lp = coo_matrix((np.concatenate(K), (np.concatenate(I), np.concatenate(J))), (n, n)).tocsc(); lu = splu(Lp[1:, 1:].tocsc())
    for _ in range(tours):
        S = np.zeros((m, 2, 2))
        for i in range(3): p_, q = (i + 1) % 3, (i + 2) % 3; S += cot[:, i, None, None] * (U[F[:, p_]] - U[F[:, q]])[:, :, None] * (X[:, p_] - X[:, q])[:, None, :]
        t = np.arctan2(S[:, 1, 0] - S[:, 0, 1], S[:, 0, 0] + S[:, 1, 1]); co_, si_ = np.cos(t), np.sin(t); B = np.zeros((n, 2))
        for i in range(3):
            p_, q = (i + 1) % 3, (i + 2) % 3; dx = (X[:, p_] - X[:, q]) * cot[:, i, None]; g = np.stack([co_ * dx[:, 0] - si_ * dx[:, 1], si_ * dx[:, 0] + co_ * dx[:, 1]], 1); np.add.at(B, F[:, p_], g); np.add.at(B, F[:, q], -g)
        U = np.vstack([[0, 0], lu.solve(B[1:])])
    p = U[F]; ai = _x2(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); r = (ai <= 0).sum(); p0 = U0[F]; r0 = (_x2(p0[:, 1] - p0[:, 0], p0[:, 2] - p0[:, 0]) <= 0).sum()
    if r > r0: U = U0; r = r0
    if r: print('  mise à plat : %d triangle(s) retourné(s) sur %d dans « %s »' % (r, m, nom))
    return U


# ===================================================================== roues (repère local : x = axe, vers l’extérieur du véhicule ; y en haut ; z vers l’arrière)
VERS_X = R((0, 1, 0), 90)                       # une pièce tournée autour de z devient une pièce tournée autour de x


def pneu(r, l, jante, lj=None, pas=16, creux=0.016, sculpture=None, seg=1, dens=1.35, nom='pneu'):
    """Pneu tout-terrain à crampons vraiment modelés. r : rayon hors tout, l : largeur hors tout, jante : diamètre, lj : largeur de jante,
    pas : motifs par tour, creux : hauteur des crampons. sculpture : liste de crampons d’un demi-motif, chacun
        ('bloc', [(x, a), …4 à 6 points])          pavé du centre ; x : 0 au milieu, 1 au bord ; a : position dans le motif, 0 à 1
        ('epaule', x0, (a0, a1), (b0, b1))         crampon d’épaule qui descend sur le flanc ; angles au départ puis au bord
    L’autre moitié est le reflet, décalé d’un demi-motif. Un demi-motif suffit dans l’atlas pour tout le pneu : 1 200 triangles environ."""
    w, rj, lj = l / 2, jante / 2, lj or l * 0.74; rc = r - creux; pa = 2 * math.pi / pas; wc = w * 0.962; kf = min(1.0, (rc - rj) / 0.161)          # kf : flancs bas, épaules ramassées
    prof = np.array([(0, rc), (0.42 * w, rc - 0.002), (0.78 * w, rc - 0.010), (0.955 * wc, rc - 0.034 * kf), (wc, rc - 0.075 * kf), (0.955 * wc, rj + (rc - rj) * 0.40), (lj / 2 + 0.010, rj + 0.026), (lj / 2 + 0.001, rj + 0.008)])
    fin = lisse(prof, 120); cou = lambda x: r - 0.011 * (np.abs(x) / w) ** 2.2                       # dessus des crampons : couronne à peine bombée
    plat_ = lambda a: math.cos(pa / 2 / seg) / math.cos((((a * seg) % 1) - 0.5) * pa / seg)                 # la carcasse est à facettes : le pied des crampons suit ses plats
    fond = lambda x, a: np.interp(x, prof[[0, 2, 3, 4], 0], prof[[0, 2, 3, 4], 1]) * plat_(a) - 0.0012
    sculpture = sculpture or [('bloc', [(0.045, 0.10), (0.50, 0.30), (0.50, 0.70), (0.045, 0.47)]), ('epaule', 0.60, (0.80, 1.17), (0.90, 1.32))]
    D = Maille(); pt = lambda x, rr, a: (x, rr * math.cos(a * pa), rr * math.sin(a * pa))
    # carcasse : bande d’un motif, du milieu au talon
    q = [0, 2, 3, 4, 5, 7]; X = prof[q]; T_ = _nn(np.gradient(fin, axis=0)); nx = np.array([(lambda t: (-t[1], t[0]) if t[0] > 0 or t[1] < 0 else (t[1], -t[0]))(T_[np.linalg.norm(fin - p, axis=1).argmin()]) for p in X]); s_ = _long(X); c = D.carte('gomme'); ids = []; nor = []
    for j in range(seg + 1): a = j / seg; ids.append([D.som(pt(x, rr, a)) for x, rr in X]); nor.append([_n((n[0], n[1] * math.cos(a * pa), n[1] * math.sin(a * pa))) for n in nx])
    for j in range(seg):
        for k in range(len(X) - 1):
            f = [(j, k), (j, k + 1), (j + 1, k + 1), (j + 1, k)]; L = r * pa / seg
            D.face([ids[u][v] for u, v in f][::-1], c, [(u * L, s_[v]) for u, v in f][::-1], [nor[u][v] for u, v in f][::-1])
    for g in sculpture:
        c = D.carte('gomme')
        if g[0] == 'bloc':
            P = [(x * w, a) for x, a in g[1]]; m = np.mean(P, 0); haut = [pt(x, cou(x), a) for x, a in P]; ec = 0.0030 / (r * pa); bas = [pt(max(0.0, x + np.sign(x - m[0]) * 0.0028), fond(max(0.0, x + np.sign(x - m[0]) * 0.0028), a + np.sign(a - m[1]) * ec), a + np.sign(a - m[1]) * ec) for x, a in P]; n = len(P); plat = [(a * r * pa, x) for x, a in P]
            h, b = [D.som(p) for p in haut], [D.som(p) for p in bas]; nn = [_n((0.16 * x / w, math.cos(a * pa), math.sin(a * pa))) for x, a in P]; sens = _aire([(p[0], p[1]) for p in plat]) > 0
            for i in range(1, n - 1): t = [0, i, i + 1]; t = t if sens else t[::-1]; D.face([h[k] for k in t], c, [plat[k] for k in t], [nn[k] for k in t], 0.3)
            o = _dehors(np.array(plat)) * (1 if sens else -1)
            for i in range(n):
                j = (i + 1) % n; f = [h[i], h[j], b[j], b[i]]; uv = [plat[i], plat[j], tuple(np.array(plat[j]) + o[j] * creux * 0.9), tuple(np.array(plat[i]) + o[i] * creux * 0.9)]; f, uv = (f[::-1], uv[::-1]) if sens else (f, uv); D.face(f, c, uv)
        else:
            _, x0, (a0, a1), (b0, b1) = g; ra = [(x0 * w, cou(x0 * w)), (0.90 * w, cou(0.90 * w)), (0.998 * w, r - creux - (0.034 - creux) * kf if kf < 1 else r - 0.034), (wc + 0.0005, rc - 0.062 * kf)]; t = _long(np.array(ra)); A0 = np.interp(t, [t[0], t[2], t[3]], [a0, b0, b0 + 0.01]); A1 = np.interp(t, [t[0], t[2], t[3]], [a1, b1, b1 - 0.01])
            g0, g1 = [D.som(pt(x, rr, a)) for (x, rr), a in zip(ra, A0)], [D.som(pt(x, rr, a)) for (x, rr), a in zip(ra, A1)]; nr = [(0.12, 0.99), (0.38, 0.92), (0.90, 0.43), (0.99, 0.10)]; no = lambda k, a: _n((nr[k][0], nr[k][1] * math.cos(a * pa), nr[k][1] * math.sin(a * pa)))
            for k in range(3): D.face([g0[k], g0[k + 1], g1[k + 1], g1[k]][::-1], c, [(A0[k] * r * pa, t[k]), (A0[k + 1] * r * pa, t[k + 1]), (A1[k + 1] * r * pa, t[k + 1]), (A1[k] * r * pa, t[k])][::-1], [no(k, A0[k]), no(k + 1, A0[k + 1]), no(k + 1, A1[k + 1]), no(k, A1[k])][::-1], 0.3)
            f0 = [x0 * w - 0.0025, 0.90 * w, wc * 0.962]; e = 0.0030 / (r * pa); b0_, b1_ = [D.som(pt(x, fond(x, a - e), a - e)) for x, a in zip(f0, A0)] + [g0[3]], [D.som(pt(x, fond(x, a + e), a + e)) for x, a in zip(f0, A1)] + [g1[3]]
            for k in range(3):
                h = creux * 0.9; u0 = [(A0[k] * r * pa, t[k]), (A0[k + 1] * r * pa, t[k + 1])]; v0 = [(u0[0][0] - h, t[k]), (u0[1][0] - (h if k < 2 else 0), t[k + 1])]; f, uv = [g0[k], g0[k + 1], b0_[k + 1], b0_[k]], [u0[0], u0[1], v0[1], v0[0]]
                if k == 2: f, uv = f[:2] + f[3:], uv[:2] + uv[3:]
                D.face(f, c, uv)
                u1 = [(A1[k] * r * pa, t[k]), (A1[k + 1] * r * pa, t[k + 1])]; v1 = [(u1[0][0] + h, t[k]), (u1[1][0] + (h if k < 2 else 0), t[k + 1])]; f, uv = [g1[k + 1], g1[k], b1_[k], b1_[k + 1]], [u1[1], u1[0], v1[0], v1[1]]
                if k == 2: f, uv = f[:3], uv[:3]
                D.face(f, c, uv)
            D.face([g0[0], b0_[0], b1_[0], g1[0]], c, [(A0[0] * r * pa, t[0]), (A0[0] * r * pa, t[0] - creux), (A1[0] * r * pa, t[0] - creux), (A1[0] * r * pa, t[0])])
    # flanc : cordon de talon, bandeaux, stries rayonnantes ; entailles des crampons
    xs = lambda rr: float(np.interp(-rr, -X[:, 1], X[:, 0])); ar = np.linspace(-0.2, 1.2, 9); h_ = rc - rj; tr = lambda rr: [pt(xs(rr), rr, a) for a in ar]
    for rr, g_, e in ((rj + 0.021, 0.0075, 0.0030), (rj + 0.42 * h_, 0.0040, 0.0014), (rj + 0.56 * h_, 0.0030, 0.0012)): D.nervure(tr(rr), g_, e)
    D.rainure(tr(rj + 0.034), 0.0032, 0.0012, 0.35)
    for a in (np.arange(7) + 0.5) / 7: D.nervure([pt(xs(rj + q * h_), rj + q * h_, a) for q in (0.435, 0.49, 0.545)], 0.0030, 0.0011)
    for g in sculpture:
        if g[0] == 'bloc': m = np.mean(g[1], 0); D.rainure([pt(x * w, cou(x * w), m[1] + (x - m[0]) * 0.35) for x in np.linspace(m[0] - 0.15, m[0] + 0.15, 4)], 0.0026, 0.0040, 0.55)
        else: D.rainure([pt(x * w, cou(x * w), (g[2][0] + g[2][1]) / 2 + (x - g[1]) * 0.36) for x in np.linspace(g[1] + 0.05, 0.88, 4)], 0.0026, 0.0040, 0.55)
    M = Maille(nom, dens); M.repete(D, [R((1, 0, 0), math.degrees(pa) * k) for k in range(pas)] + [R((1, 0, 0), math.degrees(pa) * (k + 0.5)) @ MIROIR for k in range(pas)]); return M


def jante(d, l, branches=6, face=0.034, creux=0.020, moyeu=0.070, entraxe=0.055, ecrous=4, n=24, mats=('alu_usine', 'noir_jante', 'alu_usine'), dens=1.2, nom='jante'):
    """Jante alliage à branches en V. d : diamètre au siège du pneu, l : largeur, face : x du bord des branches, creux : retrait au moyeu,
    mats : (dessus des branches, flancs et fût, lèvre). Repère local de la roue."""
    r = d / 2; M = Maille(nom, dens); b = l / 2; dessus, noir, levre = mats
    M.tour([(r + 0.012, b - 0.004), (r + 0.0105, b + 0.0065), (r - 0.002, b + 0.004), (r - 0.0115, b * 0.30), (r + 0.010, -b - 0.004)], n, noir, VERS_X, vif=30, mats=[levre, levre, noir, noir], rep=n // 2, dens=1.0)
    B = Maille(); r1 = r - 0.009; r0 = moyeu * 0.86; th = math.pi / branches; h = lambda x, y: (lambda q: face - creux * np.clip((r1 - q) / (r1 - r0), 0, 1) ** 1.7)(np.hypot(x, y))
    pol = lambda q, a: (q * math.cos(a), q * math.sin(a)); G = Galbe('xy', h)
    ex = [pol(r0, -th * 0.62), pol(r0 + (r1 - r0) * 0.45, -th * 0.50), pol(r1 + 0.003, -th * 0.86), pol(r1 + 0.003, -th * 0.42), pol(r0 + (r1 - r0) * 0.42, 0.0), pol(r1 + 0.003, th * 0.42), pol(r1 + 0.003, th * 0.86), pol(r0 + (r1 - r0) * 0.45, th * 0.50), pol(r0, th * 0.62)]
    C = np.array(ex); c0 = B.carte(dessus, 1.0, True); from_ = [(0, 1, 8), (1, 7, 8), (1, 4, 7), (1, 2, 3), (1, 3, 4), (7, 4, 5), (7, 5, 6)]; P, N = G.p(C), G.n(C); ids = [B.som(p) for p in P]
    for t in from_: B.face([ids[i] for i in t], c0, None, [N[i] for i in t], 0.4)
    c1 = B.carte(noir, 0.9, True); lo = P - (0, 0, 0.024); idb = [B.som(p) for p in lo]
    for i in (0, 1, 3, 4, 6, 7): j = i + 1; B.face([ids[j], ids[i], idb[i], idb[j]], c1)
    M.repete(B, [VERS_X @ R((0, 0, 1), 360 / branches * k) for k in range(branches)])
    f0 = face - creux; M.tour([(moyeu, f0 - 0.028), (moyeu, f0 + 0.001), (0.034, f0 + 0.0015), (0.030, f0 + 0.015), (0, f0 + 0.018)], 10, noir, VERS_X, vif=35, mats=[noir, dessus, noir, noir], dens=1.0)
    if ecrous:
        e = Maille(); e.tour([(0.0108, 0), (0.0098, 0.015), (0, 0.0190)], 5, 'chrome', None, vif=30)
        M.repete(e, [VERS_X @ R((0, 0, 1), 360 / ecrous * k + 45) @ T(entraxe, 0, f0) for k in range(ecrous)])
    return M


def disque(M, x, r=0.100, e=0.004, ri=0.055, n=14, mat='acier'):
    """disque de frein ajouté à une roue, dans le plan x (repère de la roue) ; perçages peints"""
    m = VERS_X @ T(0, 0, x); D = Maille(); D.tour([(ri, -e / 2), (r, -e / 2), (r + 0.0006, e / 2), (ri, e / 2)], n, mat, None, vif=30, rep=n // 2, bande=False); M.repete(D, [m])
    for sg in (-1, 1):
        for k in range(2):
            for q, a in ((0.30, 8), (0.55, 20), (0.80, 34)): rr = ri + (r - ri) * q; w = rad(a) * 1.0; M.details.append(dict(genre='vis', p=app(m, (rr * math.cos(w), rr * math.sin(w), sg * e / 2)), n=np.array((sg, 0, 0.0)), r=0.0032, tete='trou', coul=None))
    return M


# ===================================================================== trains roulants
def triangle(av, ar, rotule, r=0.0125, fleche=0.028, n=5, seg=3, mat='acier_noir', palier=0.044, nom='triangle', patte=None, larg=0.019):
    """Bras triangulé, en repère du véhicule. av, ar : milieux des deux paliers sur le cadre ; rotule : centre de la rotule ; fleche : hauteur de l’arc
    (triangles arqués, pour la garde au sol). patte : point où l’amortisseur s’attache (chape de deux joues écartées de 2 × larg)."""
    av, ar, ro = (np.asarray(q, float) for q in (av, ar, rotule)); M = Maille(nom, 0.9); axe = _n(ar - av); mil = (av + ar) / 2; hors = _n((ro - mil) * (1, 0, 1)); up = np.array((0, 1.0, 0)); ligne = []
    for p, sg in ((av, -1), (ar, 1)):
        fin = ro + axe * sg * 0.015 - hors * 0.020; c = [p + hors * palier * 0.2, p + (fin - p) * 0.33 + up * fleche, p + (fin - p) * 0.70 + up * fleche * 0.86, fin]; ligne.append(lisse(c, 40)); M.tube(lisse(c, seg), r, n, mat)
        M.tour([(r * 0.40, -palier / 2 - 0.003), (r * 1.42, -palier / 2), (r * 1.42, palier / 2), (r * 0.40, palier / 2 + 0.003)], 6, mat, viser(p, p + axe), vif=30, mats=['caoutchouc', mat, 'caoutchouc'])
        M.cordon(np.array([c[0] + (up * math.cos(a) + axe * math.sin(a)) * r for a in np.linspace(0, 2 * np.pi, 9)[:-1]]) + hors * 0.008, 0.006)
    g = [l[31] for l in ligne]; q = np.array([g[0], ro - hors * 0.010 - axe * 0.014, ro - hors * 0.010 + axe * 0.014, g[1]]); no = _n(np.cross(q[1] - q[0], q[3] - q[0])); no = no if no[1] > 0 else -no
    for sg in (1, -1):                                                                        # gousset du nez
        c = M.carte(mat, 1.0, True); i = [M.som(p + no * sg * 0.003) for p in q]; o = np.cross(q[1] - q[0], q[2] - q[0]) @ no * sg > 0; M.face(i if o else i[::-1], c)
    M.tour([(0, -0.021), (0.0185, -0.016), (0.0180, 0.014)], 6, mat, viser(ro, ro + up), vif=30)
    if patte is not None:
        p = np.asarray(patte, float); k = [int(np.abs(l[:, 0] - p[0]).argmin()) for l in ligne]; a, b = ligne[0][k[0]], ligne[1][k[1]]; M.tube([a, b], r * 0.85, 5, mat); t = np.clip((p[2] - a[2]) / (b[2] - a[2]), 0, 1); base = a + (b - a) * t - up * r * 0.5; h = float(np.linalg.norm(p - base))
        for sg in (-1, 1): M.boite((0.036, 0.004, h + 0.016), viser(base + (0, 0, sg * larg), p + (0, 0, sg * larg), (0, 0, 1)) @ T(0, 0, (h + 0.016) / 2), mat, effile=(0.7, 1), sans='z')
        M.tour([(0, -larg - 0.012), (0.0095, -larg - 0.011), (0.0095, larg + 0.011), (0, larg + 0.012)], 5, 'zingue', viser(p, p + (0, 0, 1)), vif=30)
    return M


def amortisseur(L, rr=0.034, fil=0.0105, tours=8.4, corps=0.0215, haut=0.048, bas=0.104, reserve=True, mats=('acier_noir', 'alu', 'ressort', 'chrome'), n=7, zc=0.62, pans=9):
    """Combiné ressort-amortisseur le long de z, de l’attache haute (0) à l’attache basse (L). Rend trois moules : corps, tige, ressort (de 0 à h, à poser
    en z = haut) et h. haut, bas : distance des coupelles aux attaches ; zc : fin du corps, en part de L ;
    pans : segments par spire. L’écrou de réglage se voit."""
    noir, alu, coul, chrome = mats; H, B, S_ = Maille('amorto_corps', 0.9), Maille('amorto_tige', 0.9), Maille('ressort', 1.0); oeil = lambda M, z: M.tour([(0.004, -0.015), (0.0145, -0.0145), (0.0145, 0.0145), (0.004, 0.015)], 6, noir, T(0, 0, z) @ VERS_X, vif=30)
    oeil(H, 0); H.tour([(corps * 0.60, 0.008), (rr + 0.0045, haut - 0.004), (rr + 0.0045, haut + 0.005), (corps, haut + 0.013), (corps, L * zc)], n, alu, None, vif=35, mats=[alu, noir, noir, alu], bande=True)
    if reserve: H.tour([(0, haut + 0.012), (0.0165, haut + 0.014), (0.0165, haut + 0.112), (0, haut + 0.117)], 6, alu, T(0, -(rr + 0.026), -0.006), vif=35); H.tube(lisse([(0, -corps * 0.6, 0.020), (0, -(rr + 0.018), haut - 0.016), (0, -(rr + 0.026), haut + 0.012)], 3), 0.0048, 4, 'caoutchouc')
    cer = lambda r, z, n=24: [(r * math.cos(a), r * math.sin(a), z) for a in np.linspace(0, 2 * np.pi, n + 1)[:-1]]
    for k in range(9): H.rainure(cer(corps, haut + 0.017 + k * 0.0042), 0.0020, 0.0009, 0.45, True)                          # filetage du réglage, bague crénelée
    for k in range(12): a = 2 * math.pi * k / 12; H.rainure([((rr + 0.0045) * math.cos(a), (rr + 0.0045) * math.sin(a), haut - 0.003), ((rr + 0.0045) * math.cos(a), (rr + 0.0045) * math.sin(a), haut + 0.004)], 0.0042, 0.0022, 0.6)
    if reserve: m_ = T(0, -(rr + 0.026), -0.006); [H.rainure(app(m_, np.array(cer(0.0165, haut + q))), 0.0026, 0.0012, 0.5, True) for q in (0.024, 0.102)]
    oeil(B, L); B.tour([(0.0062, L * 0.42), (0.0062, L - bas + 0.004), (rr + 0.0035, L - bas), (rr + 0.0035, L - bas + 0.007), (0.0125, L - bas + 0.012), (0.0110, L - 0.008)], 7, noir, None, vif=35, mats=[chrome, noir, noir, noir, noir], bande=True)
    h = L - bas - haut - 0.004; S_.ressort(rr, fil, h, tours, pans, coul, plein=0.8); return H, B, S_, h


def cardan(a, b, r=0.0115, r0=0.040, r1=0.036, l0=0.085, l1=0.075, plis=2, n=7, nom='cardan'):
    """demi-arbre de roue entre deux joints homocinétiques (a : côté pont, b : côté roue) et leurs soufflets"""
    a, b = np.asarray(a, float), np.asarray(b, float); L = float(np.linalg.norm(b - a)); m = viser(a, b); M = Maille(nom, 0.8); M.soufflet(r0, r * 1.45, l0, plis, n, 'caoutchouc', m @ T(0, 0, 0.004)); M.soufflet(r1, r * 1.45, l1, plis, n, 'caoutchouc', m @ T(0, 0, L - 0.004) @ R((1, 0, 0), 180))
    M.tube([app(m, (0, 0, l0 * 0.9)), app(m, (0, 0, L - l1 * 0.9))], r, 5, 'acier_noir'); return M


def biellette(a, b, r=0.0075, mat='acier_noir', nom='biellette'):
    """biellette de direction entre deux rotules"""
    a, b = np.asarray(a, float), np.asarray(b, float); L = float(np.linalg.norm(b - a)); m = viser(a, b); M = Maille(nom, 0.8)
    M.tour([(0.0062, 0.004), (0.0062, 0.036), (r, 0.040), (r, L - 0.040), (0.0062, L - 0.036), (0.0062, L - 0.004)], 5, mat, m, vif=50, bande=True, mats=['zingue', 'zingue', mat, 'zingue', 'zingue'])
    for p in (a, b): M.tour([(0.0095, -0.016), (0.0130, 0.000), (0.0055, 0.016)], 5, 'caoutchouc', viser(p, p + (0, 1, 0)), vif=70, bande=True)
    return M


# ===================================================================== matières
MAT = {}


def lin(c):
    """sRGB 0-1 → lumière linéaire"""
    c = np.asarray(c, float); return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(np.asarray(c, float), 0, 1); return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def matiere(nom, coul, rug=0.5, metal=0.0, livree=0, lueur=0, verre=False, alea=0.05, var=0.05, sale=0.3, usure=None, grain=0.0, f=None):
    """coul : sRGB 0-255. rug, var : rugosité et son amplitude. livree : 1 si la teinte du véhicule multiplie. lueur : 1 phare, 2 feu arrière, 3 écran.
    verre : lot transparent. alea : nuances. sale : prise de poussière. usure : (couleur mise à nu, force) sur les arêtes. grain : relief fin (m).
    f(Z) : retouche libre (Z.P, Z.N en repère du moule ; Z.col, Z.rug, Z.h à modifier)."""
    MAT[nom] = dict(coul=lin(np.array(coul, float) / 255), rug=rug, var=var, metal=metal, livree=livree, lueur=lueur, verre=verre, alea=alea, sale=sale, usure=usure, grain=grain, f=f)


def matieres_communes():
    m = matiere
    m('livree', (205, 205, 205), 0.42, livree=1, alea=0.035, var=0.09, sale=0.42, usure=((160, 160, 160), 0.30))          # plastique teinté dans la masse, satiné
    m('noir', (45, 45, 47), 0.62, alea=0.09, var=0.12, sale=0.55, usure=((92, 91, 91), 0.45), grain=0.00007)              # plastique noir grainé
    m('noir_lisse', (24, 24, 26), 0.28, alea=0.05, var=0.08, sale=0.30, usure=((62, 62, 64), 0.35))                        # plastique noir brillant
    m('dessous', (30, 30, 31), 0.78, alea=0.10, var=0.08, sale=0.9)                                                       # envers des coques, passages de roue
    m('gomme', (47, 46, 45), 0.82, alea=0.13, var=0.10, sale=0.55, usure=((84, 81, 77), 0.75), grain=0.00009)              # pneu
    m('caoutchouc', (33, 33, 34), 0.70, alea=0.08, var=0.10, sale=0.60)
    m('acier_noir', (31, 31, 33), 0.40, alea=0.07, var=0.12, sale=0.48, usure=((128, 122, 114), 0.60))                    # tube peint époxy
    m('acier', (150, 147, 142), 0.42, 1.0, alea=0.08, var=0.12, sale=0.30)
    m('zingue', (168, 164, 150), 0.38, 1.0, alea=0.06, var=0.10, sale=0.25)
    m('chrome', (205, 206, 208), 0.14, 1.0, alea=0.02, var=0.05, sale=0.10)
    m('alu', (158, 159, 162), 0.48, 1.0, alea=0.05, var=0.10, sale=0.35)                                                  # fonte d’aluminium
    m('alu_usine', (186, 187, 189), 0.30, 1.0, alea=0.03, var=0.08, sale=0.22, usure=((214, 214, 214), 0.4))
    m('noir_jante', (29, 29, 31), 0.38, alea=0.06, var=0.10, sale=0.40)
    m('inox', (176, 168, 156), 0.34, 1.0, alea=0.05, var=0.10, sale=0.20)
    m('moteur', (104, 105, 108), 0.50, 0.6, alea=0.10, var=0.10, sale=0.60, usure=((150, 150, 150), 0.4))                    # carters peints gris
    m('ressort', (196, 52, 24), 0.36, alea=0.04, var=0.06, sale=0.30, usure=((120, 110, 105), 0.3))
    m('skai', (37, 37, 39), 0.54, alea=0.07, var=0.09, sale=0.26, usure=((66, 66, 68), 0.40), grain=0.00006)
    m('mousse', (22, 22, 23), 0.92, alea=0.08, var=0.04, sale=0.3)
    m('noir_mat', (12, 12, 13), 0.90, alea=0.05, var=0.03, sale=0.2)                                                       # fonds de creux
    m('reflecteur', (212, 214, 217), 0.10, 1.0, alea=0.01, var=0.02, sale=0.02)
    m('led', (236, 240, 244), 0.25, lueur=1, alea=0.0, var=0.0, sale=0.0)
    m('lentille', (150, 155, 160), 0.10, lueur=1, alea=0.0, var=0.0, sale=0.0)                                            # verre d’un projecteur
    m('feu', (150, 14, 12), 0.18, lueur=2, alea=0.0, var=0.0, sale=0.05)
    m('ambre', (214, 96, 12), 0.18, alea=0.0, var=0.0, sale=0.1)                                                           # catadioptre
    m('feu_cata', (158, 18, 14), 0.20, alea=0.0, var=0.0, sale=0.1)                                                        # catadioptre rouge
    m('rouge_mat', (152, 24, 18), 0.55, alea=0.05, var=0.05, sale=0.3)
    m('ecran', (16, 24, 30), 0.36, lueur=3, alea=0.0, var=0.0, sale=0.02)
    m('etiquette', (222, 219, 208), 0.40, alea=0.03, var=0.05, sale=0.35)                                                  # papier plastifié
    m('verre', (210, 216, 220), 0.05, verre=True, alea=0.0, var=0.0, sale=0.04)
    m('verre_rouge', (150, 16, 12), 0.08, verre=True, alea=0.0, var=0.0, sale=0.04)


matieres_communes()
LIVREE = 0.61                     # le gris de livrée, en linéaire : teinte = couleur voulue / LIVREE


def lentille(r):
    """motif d’un projecteur vu de face : cœur clair, couronne sombre, liseré ; r : rayon du verre (à donner à M.motif)"""
    def f(a, b): q = np.hypot(a, b) / r; k = marche(0.62, 0.20, q); c = marche(0.70, 0.80, q) * marche(0.98, 0.90, q); return dict(col=np.array((58, 62, 68.0)) + k[:, None] * (182, 182, 180) + c[:, None] * (70, 72, 76), op=(q < 1.12) * 1.0)
    return f


def chauffe(Z, d, ou=1.0):
    """inox bleui par la chaleur ; d : 0 au plus chaud (la culasse), 1 au plus froid, un nombre par point ; ou : 0 ou 1, points concernés"""
    d = np.clip(d + (fbm(Z.P, 14.0, 3, 91) - 0.5) * 0.22, 0, 1); T_ = lin(np.array([(96, 84, 76), (92, 88, 112), (120, 104, 118), (168, 132, 86), (186, 164, 128), (176, 168, 156)]) / 255.0); x = np.array([0.0, 0.16, 0.28, 0.42, 0.62, 0.85]); c = np.stack([np.interp(d, x, T_[:, i]) for i in range(3)], 1)
    Z.col += (c - Z.col) * (0.85 * (ou * np.ones(len(d))))[:, None]; Z.rug += marche(0.45, 0.0, d) * 0.14 * ou


# ===================================================================== lettrage original (tracé au trait, aucune police empruntée)
def _glyphe(c):
    """traits d’un signe : listes de points sur une grille large de 4 et haute de 6"""
    o = [(1, 0), (3, 0), (4, 1), (4, 5), (3, 6), (1, 6), (0, 5), (0, 1), (1, 0)]
    g = {'0': [o], 'O': [o], '1': [[(0.5, 4.8), (1.9, 6), (1.9, 0)]], '2': [[(0, 5), (1, 6), (3, 6), (4, 5), (4, 3.9), (0, 0), (4, 0)]], '3': [[(0, 5.2), (0.9, 6), (3, 6), (4, 5.1), (4, 4), (3, 3.1), (1.4, 3.1)], [(3, 3.1), (4, 2.2), (4, 1), (3, 0), (0.9, 0), (0, 0.8)]],
         '4': [[(3, 0), (3, 6), (0, 1.7), (4, 1.7)]], '5': [[(4, 6), (0, 6), (0, 3.5), (3, 3.5), (4, 2.6), (4, 1), (3, 0), (0.9, 0), (0, 0.8)]], '6': [[(4, 5.2), (3.1, 6), (1, 6), (0, 5), (0, 1), (1, 0), (3, 0), (4, 1), (4, 2.5), (3, 3.4), (0, 3.4)]], '7': [[(0, 6), (4, 6), (1.4, 0)]],
         '8': [o, [(0, 3.1), (4, 3.1)]], '9': [[(0, 0.8), (0.9, 0), (3, 0), (4, 1), (4, 5), (3, 6), (1, 6), (0, 5), (0, 3.5), (1, 2.6), (4, 2.6)]], '×': [[(0.5, 1), (3.3, 4)], [(0.5, 4), (3.3, 1)]], '-': [[(0.6, 3), (3.2, 3)]], '.': [[(0, 0), (0.05, 0)]], ',': [[(0.35, 0.1), (0, -0.9)]], '°': [[(0.5, 4.5), (1.4, 4.5), (1.8, 4.9), (1.8, 5.6), (1.4, 6), (0.5, 6), (0.1, 5.6), (0.1, 4.9), (0.5, 4.5)]], '/': [[(0, 0), (3, 6)]], '%': [[(0, 0), (4, 6)], [(0.2, 5), (1, 5)], [(3, 1), (3.8, 1)]],
         'A': [[(0, 0), (0, 5), (1, 6), (3, 6), (4, 5), (4, 0)], [(0, 2.6), (4, 2.6)]], 'B': [[(0, 3.1), (3, 3.1), (4, 4), (4, 5.1), (3, 6), (0, 6), (0, 0), (3, 0), (4, 1), (4, 2.2), (3, 3.1)]], 'C': [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 1), (1, 0), (3, 0), (4, 1)]], 'D': [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 1), (3, 0), (0, 0)]],
         'E': [[(4, 6), (0, 6), (0, 0), (4, 0)], [(0, 3.1), (3.2, 3.1)]], 'F': [[(4, 6), (0, 6), (0, 0)], [(0, 3.1), (3.2, 3.1)]], 'G': [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 1), (1, 0), (3, 0), (4, 1), (4, 2.9), (2.3, 2.9)]], 'H': [[(0, 0), (0, 6)], [(4, 0), (4, 6)], [(0, 3), (4, 3)]], 'I': [[(0, 0), (0, 6)]],
         'J': [[(4, 6), (4, 1), (3, 0), (1, 0), (0, 1)]], 'K': [[(0, 0), (0, 6)], [(4, 6), (0.4, 2.7)], [(1.5, 3.7), (4, 0)]], 'L': [[(0, 6), (0, 0), (4, 0)]], 'M': [[(0, 0), (0, 6), (2.4, 2.6), (4.8, 6), (4.8, 0)]], 'N': [[(0, 0), (0, 6), (4, 0), (4, 6)]], 'P': [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 3.7), (3, 2.7), (0, 2.7)]],
         'Q': [o, [(2.4, 1.6), (4.2, -0.2)]], 'R': [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 3.7), (3, 2.7), (0, 2.7)], [(1.9, 2.7), (4, 0)]], 'S': [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 4), (1, 3.1), (3, 3.1), (4, 2.2), (4, 1), (3, 0), (1, 0), (0, 1)]], 'T': [[(0, 6), (4, 6)], [(2, 6), (2, 0)]], 'U': [[(0, 6), (0, 1), (1, 0), (3, 0), (4, 1), (4, 6)]],
         'V': [[(0, 6), (2, 0), (4, 6)]], 'W': [[(0, 6), (1.2, 0), (2.4, 4), (3.6, 0), (4.8, 6)]], 'X': [[(0, 0), (4, 6)], [(0, 6), (4, 0)]], 'Y': [[(0, 6), (2, 3), (4, 6)], [(2, 3), (2, 0)]], 'Z': [[(0, 6), (4, 6), (0, 0), (4, 0)]]}
    return g.get(c, [])


def ecrire(texte, h=160, gras=1.25, pente=0.18, coul=(40, 40, 42), espace=1.0, marge=0.4):
    """texte en capitales techniques à pans coupés → image RGBA (h points de haut). gras : épaisseur du trait en sixièmes de hauteur ; pente : italique"""
    import cv2
    from shapely.geometry import LineString
    from shapely.ops import unary_union
    x, F_ = 0.0, []
    for c in texte.upper():
        g = _glyphe(c)
        if not g: x += 3.0; continue
        g = [[(a, b * (6 - gras) / 6 + gras / 2) for a, b in l] for l in g]
        for l in g:                                                                            # les jambes droites descendent jusqu’à la ligne
            for i, j in ((0, 1), (-1, -2)):
                if abs(l[i][0] - l[j][0]) < 1e-6: l[i] = (l[i][0], l[i][1] + math.copysign(gras / 2, l[i][1] - l[j][1]))
        F_.append(unary_union([LineString([(a + x, b) for a, b in l]).buffer(gras / 2, cap_style='flat' if len(l) > 1 else 'square', join_style='mitre', mitre_limit=2.0) for l in g])); x += max(max(q[0] for q in l) for l in g) + gras + espace
    k = (h - 2) / (6 + 2 * marge); L = int(math.ceil((x - espace - gras / 2 + gras + 2 * marge + 6 * pente) * k)) + 2; im = np.zeros((h * 4, L * 4), np.uint8)
    for f in F_:
        for p in getattr(f, 'geoms', [f]):
            q = [((np.array(a.coords) @ np.array([[1, 0], [pente, 1]]) + (gras / 2 + marge, marge)) * (k * 4) * (1, -1) + (0, h * 4)).round().astype(np.int32) for a in [p.exterior, *p.interiors]]; cv2.fillPoly(im, q, 255)
    a = cv2.resize(im, (L, h), interpolation=cv2.INTER_AREA); r = np.zeros((h, L, 4), np.uint8); r[..., :3] = coul; r[..., 3] = a; return r


# ===================================================================== le véhicule
def etiquette(titre, lignes, l, h, bande=(226, 176, 28), fond=(222, 219, 208), encre=(26, 26, 28), k=8):
    """étiquette d’usine, dessin original : bandeau de titre et lignes de texte ; l, h en millimètres, k points par millimètre → image RGBA"""
    import cv2
    L, H = int(l * k), int(h * k); im = np.zeros((H, L, 4), np.uint8); r = int(2.2 * k); m = np.zeros((H, L), np.uint8); cv2.rectangle(m, (r, 0), (L - r - 1, H - 1), 255, -1); cv2.rectangle(m, (0, r), (L - 1, H - r - 1), 255, -1); [cv2.circle(m, c, r, 255, -1) for c in ((r, r), (L - r - 1, r), (r, H - r - 1), (L - r - 1, H - r - 1))]
    im[..., :3] = fond; im[..., 3] = m; hb = int(H * (0.34 if lignes else 1.0)); im[:hb, :, :3] = bande

    def met(t, y, hh, c):
        q = ecrire(t, 64, 1.0, 0.0, c, marge=0.05); g = min(hh / q.shape[0], (L - 3.0 * k) / q.shape[1]); q = cv2.resize(q, (max(1, int(q.shape[1] * g)), max(1, int(q.shape[0] * g))), interpolation=cv2.INTER_AREA); x = (L - q.shape[1]) // 2; y = int(y + (hh - q.shape[0]) / 2); z = im[y:y + q.shape[0], x:x + q.shape[1], :3]; a = q[:z.shape[0], :z.shape[1], 3:] / 255.0; z[:] = z * (1 - a) + np.array(c) * a
    met(titre, hb * 0.18, hb * 0.64, encre)
    for i, t in enumerate(lignes): d = (H - hb) / (len(lignes) + 0.3); met(t, hb + d * (0.30 + i), d * 0.62, encre)
    return im


class Engin:
    """Pièces (os), moules posés, repères. Une pièce est donnée au repos, dans le repère du véhicule ; « * » dans un nom vaut D (à droite) puis G (reflet)."""

    def __init__(s, id, fiche=None):
        s.id, s.fiche, s.pieces, s.rang, s.poses, s.reperes, s.meta, s.teinte = id, fiche or FICHES[id], [], {}, [], {}, {}, (0.115, 0.135, 0.065); s.piece('caisse')
        s.dossier = os.path.join(ATELIER, 'vehicules', id)

    def piece(s, nom, parent='caisse', pivot=(0, 0, 0), axe=(0, 1, 0), bout=None, sur=None, etire=False):
        """pivot : attache ; axe : charnière ; bout : l’autre attache, portée par la pièce « sur » ; etire : s’allonge pour l’atteindre exactement"""
        s.rang[nom] = len(s.pieces); p = {'nom': nom, 'parent': parent, 'pivot': _l(pivot), 'axe': _l(_n(axe))}
        if bout is not None: p['bout'] = _l(bout); p['sur'] = sur or 'caisse'
        if etire: p['etire'] = 1
        s.pieces.append(p)

    def paire_piece(s, nom, parent='caisse', pivot=(0, 0, 0), axe=(0, 1, 0), bout=None, sur=None, etire=False):
        x = lambda v: None if v is None else np.array(v, float) * (-1, 1, 1); q = lambda t, c: t.replace('*', c) if t else t
        s.piece(q(nom, 'D'), q(parent, 'D'), pivot, axe, bout, q(sur, 'D'), etire)
        s.piece(q(nom, 'G'), q(parent, 'G'), x(pivot), axe if abs(_n(axe)[0]) > 0.99 else x(axe), x(bout), q(sur, 'G'), etire)

    def pose(s, M, piece='caisse', m=None, loin=None):
        """loin : part des triangles gardée dans le modèle de loin (0 : le moule n’y est pas) ; d’office selon la taille"""
        if piece not in s.rang: raise KeyError(piece)
        s.poses.append({'moule': M, 'm': np.eye(4) if m is None else np.asarray(m, float), 'piece': piece, 'loin': loin}); return M

    def paire(s, M, piece='caisse', m=None, loin=None):
        """posé à droite, puis en miroir à gauche"""
        m = np.eye(4) if m is None else m; s.pose(M, piece.replace('*', 'D'), m, loin); s.pose(M, piece.replace('*', 'G'), MIROIR @ m, loin); return M

    def repere(s, nom, p, paire=False):
        s.reperes[nom] = _l(p)
        if paire: s.reperes[nom] = _l(p); s.reperes[nom[:-1] + 'G'] = _l(np.array(p, float) * (-1, 1, 1))

    # ---------------- assemblage
    def moules(s):
        vus = []
        for p in s.poses:
            if not any(q is p['moule'] for q in vus): vus.append(p['moule'])
        return vus

    def monter(s):
        """tous les triangles, au repos : p, n (T×3×3), uv (patron, m), ile (numéro global), os, moule, use, maitre (à cuire) ; et la liste des îles"""
        o = {k: [] for k in 'p n uv ile os moule use maitre pose face patron'.split()}; iles, base, deja, pb, tot = [], {}, set(), {}, 0; ms = s.moules()
        for M in ms:
            if M.modele is not None and id(M.modele) in base: base[id(M)] = base[id(M.modele)]; pb[id(M)] = pb[id(M.modele)]; continue
            f = M.fini(); base[id(M)] = len(iles); pb[id(M)] = tot; tot += len(f['p']); iles += [dict(i, moule=ms.index(M)) for i in f['iles']]
        for k, q in enumerate(s.poses):
            M, m = q['moule'], q['m']; f = M.fini(); inv = np.linalg.det(m[:3, :3]) < 0; p = app(m, f['p']); n = appn(m, f['n'].reshape(-1, 3)).reshape(-1, 3, 3); uv = f['uv']
            if inv: p, n, uv = p[:, ::-1], n[:, ::-1], uv[:, ::-1]
            N = len(p); cle = id(M.modele) if M.modele is not None and id(M.modele) in base else id(M); ma = f['maitre'] & (cle not in deja); deja.add(cle)
            for c, v in zip('p n uv ile os moule use maitre pose face patron'.split(), (p, n, uv, f['ile'] + base[id(M)], np.full(N, s.rang[q['piece']]), np.full(N, ms.index(M)), f['use'], ma, np.full(N, k), np.arange(N), f['orig'] + pb[id(M)])): o[c].append(v)
        o = {k: np.concatenate(v) for k, v in o.items()}; o['iles'] = iles; o['mat'] = np.array([i['mat'] for i in iles])[o['ile']]; return o

    def bilan(s):
        """triangles par moule, bornes, faces retournées"""
        ms = s.moules(); tot = 0; l = []
        for M in ms:
            k = [q for q in s.poses if q['moule'] is M]; n = M.triangles(); tot += n * len(k); l.append((n * len(k), n, len(k), M.nom, k[0]['piece']))
        G = s.monter(); p = G['p']; e = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); r = (e[:, None] * G['n']).sum(2).min(1) < 0
        print('%s : %d triangles, %d moules, %d poses, %d îles' % (s.id, tot, len(ms), len(s.poses), len(G['iles'])))
        for t in sorted(l, key=lambda q: -q[0])[:int(os.environ.get('TOP', '60'))]: print('   %6d = %5d × %-2d  %-22s %s' % t)
        for g, d in (('roues', 'roue_'), ('trains', ('moyeu', 'tri', 'amorto', 'ressort', 'biellette', 'cardan', 'bras')), ('guidon', ('guidon', 'volant'))): print('   — %-8s %6d' % (g, sum(t[0] for t in l if t[4].startswith(d))))
        a, b = p.reshape(-1, 3).min(0), p.reshape(-1, 3).max(0); print('   bornes x %.3f %.3f  y %.3f %.3f  z %.3f %.3f  → %.3f × %.3f × %.3f' % (a[0], b[0], a[1], b[1], a[2], b[2], b[2] - a[2], b[0] - a[0], b[1])); c = s.fiche['cotes']; print('   fiche : %.2f × %.2f × %.2f' % c)
        if r.any(): print('   FACES RETOURNÉES :', {ms[i].nom: int((G['moule'][r] == i).sum()) for i in np.unique(G['moule'][r])})
        x = {str(k): sorted({ms[i].nom for i in np.unique(G['moule'][G['mat'] == k])}) for k in np.unique(G['mat']) if k not in MAT}
        if x: print('   MATIÈRES INCONNUES :', x)
        return tot


def _l(v): return [round(float(q), 5) for q in np.asarray(v).ravel()]


# ===================================================================== rangement de l’atlas
W = 1024                          # côté des cartes livrées
MARGE = 3.0                       # points entre deux îles


def ranger(E, G):
    """donne sa place à chaque île (rangement de Blender, îles concaves tournées) → pl (I×2×3) : patron (m) → pixels de la carte (u à droite, v en bas)"""
    import bpy
    ma = G['maitre']; uv = G['uv'][ma]; il = G['ile'][ma]; de = np.array([i['dens'] for i in G['iles']]); q = uv * de[il][:, None, None]; bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new('a'); dec = (il % 40)[:, None] * 10.0, (il // 40)[:, None] * 10.0; v = np.stack([q[..., 0] + dec[0], q[..., 1] + dec[1], q[..., 0] * 0], -1).reshape(-1, 3); _, i, w = np.unique(np.column_stack([np.repeat(il, 3), np.round(v[:, :2] * 1e6)]).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    f = w.reshape(-1, 3); me.from_pydata(v[i].tolist(), [], f.tolist()); la = me.uv_layers.new(name='u'); la.data.foreach_set('uv', v[i][me_boucles(me)][:, :2].astype(np.float32).ravel()); o = bpy.data.objects.new('a', me); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='ANY', scale=True, margin_method='FRACTION', margin=MARGE / W, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
    r = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['u'].data.foreach_get('uv', r); r = r.reshape(-1, 2).astype(float); li = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', li); V = np.zeros((len(i), 2)); V[li] = r
    pl = np.zeros((len(G['iles']), 2, 3)); src = uv.reshape(-1, 2); dst = V[f.ravel()]; ti = np.repeat(il, 3); ordre = np.argsort(ti, kind='stable'); co = np.searchsorted(ti[ordre], np.arange(len(pl) + 1))
    for k in range(len(pl)):
        j = ordre[co[k]:co[k + 1]]
        if not len(j): raise RuntimeError('île sans triangle : %s' % G['iles'][k])
        a, b = src[j] @ (1, 1j), dst[j] @ (1, 1j); ma_, mb = a.mean(), b.mean(); z = (np.conj(a - ma_) * (b - mb)).sum() / (np.abs(a - ma_) ** 2).sum(); t = mb - z * ma_       # similitude exacte, même pour une île très mince
        pl[k] = np.array([[z.real, -z.imag, t.real], [z.imag, z.real, t.imag]]) * W; pl[k][1] = (0, 0, W) - pl[k][1]; ec_ = np.abs(z * a + t - b).max() * W                      # v vers le bas
        if ec_ > 0.6: print('  rangement : île de « %s » décalée de %.1f points' % (E.moules()[G['iles'][k]['moule']].nom, ec_))
    d = np.sqrt(np.abs(np.linalg.det(pl[:, :, :2]))); ai = np.abs(_x2(uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0])) / 2; px = (ai * d[il] ** 2).sum(); k = float(np.median(d / de))
    print('atlas : %d îles, %.2f mm par point pour une densité 1, plein à %.0f %%' % (len(pl), 1000 / k, px / W / W * 100)); return pl


def me_boucles(me):
    li = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', li); return li


def placer(G, pl):
    """coordonnées de texture en pixels (T×3×2)"""
    m = pl[G['ile']]; return np.einsum('tij,tkj->tki', m[:, :, :2], G['uv']) + m[:, None, :, 2]


# ===================================================================== Blender
def vb(p):
    """repère du jeu → Blender (z en haut)"""
    p = np.asarray(p, float); return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


def blender(ech=32):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.render.engine = 'CYCLES'; c = s.cycles; c.device = 'CPU'; s.render.threads_mode = 'FIXED'; s.render.threads = FILS
    c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.transmission_bounces = 4; c.transparent_max_bounces = 12; c.caustics_reflective = False; c.caustics_refractive = False; c.samples = ech; c.use_adaptive_sampling = True; c.adaptive_threshold = 0.02
    return bpy


def maillage(bpy, nom, p, n=None, uv=None, mats=(), qui=None, attr=None):
    """triangles séparés (T×3×3) → objet ; uv en 0..1, v vers le bas ; attr : {nom: valeurs par triangle (T) ou (T×3)}"""
    T_ = len(p); v, i = np.unique(np.round(p.reshape(-1, 3) * 1e6).astype(np.int64), axis=0, return_inverse=True); X = np.zeros((len(v), 3)); X[i.reshape(-1)] = p.reshape(-1, 3); f = i.reshape(-1, 3)
    me = bpy.data.meshes.new(nom); me.vertices.add(len(X)); me.vertices.foreach_set('co', vb(X).astype(np.float32).ravel()); me.loops.add(T_ * 3); me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel()); me.polygons.add(T_); me.polygons.foreach_set('loop_start', np.arange(0, T_ * 3, 3, dtype=np.int32))
    for m in mats: me.materials.append(m)
    if qui is not None: me.polygons.foreach_set('material_index', np.asarray(qui, np.int32))
    if uv is not None: la = me.uv_layers.new(name='u'); q = uv.reshape(-1, 2).copy(); q[:, 1] = 1 - q[:, 1]; la.data.foreach_set('uv', q.astype(np.float32).ravel())
    me.update(calc_edges=True)
    for k, a in (attr or {}).items(): a = np.asarray(a, np.float32); b = me.attributes.new(k, 'FLOAT_COLOR' if a.ndim == 2 else 'FLOAT', 'FACE'); b.data.foreach_set('color' if a.ndim == 2 else 'value', (np.column_stack([a, np.ones(len(a))]) if a.ndim == 2 else a).astype(np.float32).ravel())
    if n is not None: me.polygons.foreach_set('use_smooth', np.ones(T_, bool)); me.normals_split_custom_set(vb(n).reshape(-1, 3).tolist())
    if len(me.polygons) != T_: raise RuntimeError('maillage : triangles perdus')
    o = bpy.data.objects.new(nom, me); bpy.context.scene.collection.objects.link(o); return o


def noeuds(bpy, nom):
    m = bpy.data.materials.new(nom); m.use_nodes = True; m.node_tree.nodes.clear(); return m, m.node_tree.nodes, m.node_tree.links


def decor(bpy, hdri=None, tourne=0.0, force=1.0, sol=None, sombre=0.55):
    """ciel (HDRI de Poly Haven) et sol photographié ; tourne : cap du ciel, degrés"""
    import mathutils
    s = bpy.context.scene; w = bpy.data.worlds.new('ciel'); s.world = w; w.use_nodes = True; N, L = w.node_tree.nodes, w.node_tree.links; N.clear(); out, bg = N.new('ShaderNodeOutputWorld'), N.new('ShaderNodeBackground'); L.new(bg.outputs[0], out.inputs[0]); bg.inputs[1].default_value = force
    if hdri: t, mp, co = N.new('ShaderNodeTexEnvironment'), N.new('ShaderNodeMapping'), N.new('ShaderNodeTexCoord'); t.image = bpy.data.images.load(hdri); mp.inputs['Rotation'].default_value = (0, 0, rad(tourne)); L.new(co.outputs['Generated'], mp.inputs[0]); L.new(mp.outputs[0], t.inputs[0]); L.new(t.outputs[0], bg.inputs[0])
    else: bg.inputs[0].default_value = (0.8, 0.85, 0.95, 1)
    m, N, L = noeuds(bpy, 'sol'); out, b = N.new('ShaderNodeOutputMaterial'), N.new('ShaderNodeBsdfPrincipled'); L.new(b.outputs[0], out.inputs[0]); b.inputs['Roughness'].default_value = 0.9; b.inputs['Base Color'].default_value = (0.20, 0.18, 0.15, 1); b.inputs['Specular IOR Level'].default_value = 0.2
    if sol:
        co, mp = N.new('ShaderNodeTexCoord'), N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.5, 0.5, 0.5); L.new(co.outputs['Object'], mp.inputs[0])
        for q, e, brut in (('diff', 'Base Color', 0), ('rough', 'Roughness', 1), ('nor_gl', 'Normal', 1)):
            t = N.new('ShaderNodeTexImage'); t.image = bpy.data.images.load('%s_%s_2k.jpg' % (sol, q)); L.new(mp.outputs[0], t.inputs[0])
            if brut: t.image.colorspace_settings.name = 'Non-Color'
            if q == 'nor_gl': nm = N.new('ShaderNodeNormalMap'); nm.inputs[0].default_value = 1.0; L.new(t.outputs[0], nm.inputs[1]); L.new(nm.outputs[0], b.inputs[e])
            elif q == 'diff': g = N.new('ShaderNodeMix'); g.data_type = 'RGBA'; g.blend_type = 'MULTIPLY'; g.inputs[0].default_value = 1.0; g.inputs[7].default_value = (sombre,) * 3 + (1,); L.new(t.outputs[0], g.inputs[6]); L.new(g.outputs[2], b.inputs[e])
            else: L.new(t.outputs[0], b.inputs[e])
    me = bpy.data.meshes.new('sol'); a = np.linspace(0, 2 * np.pi, 65)[:-1]; me.from_pydata([(math.cos(k) * 40, math.sin(k) * 40, 0) for k in a], [], [tuple(range(64))]); me.materials.append(m); o = bpy.data.objects.new('sol', me); s.collection.objects.link(o)
    return o


def camera(bpy, oeil, cible, fov=28, l=640, h=427, flou=None):
    """fov horizontal, degrés"""
    import mathutils
    s = bpy.context.scene
    if s.camera is None: c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); s.collection.objects.link(o); s.camera = o
    o = s.camera; o.location = vb(np.array(oeil, float)).tolist(); d = vb(np.array(cible, float)) - vb(np.array(oeil, float)); o.rotation_euler = mathutils.Vector(d.tolist()).to_track_quat('-Z', 'Y').to_euler(); o.data.sensor_fit = 'HORIZONTAL'; o.data.angle = rad(fov); o.data.clip_start = 0.02
    if flou: o.data.dof.use_dof = True; o.data.dof.focus_distance = float(np.linalg.norm(d)); o.data.dof.aperture_fstop = flou
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = l, h, 100


def rendre(bpy, f, ech=32, expo=0.0):
    s = bpy.context.scene; s.cycles.samples = ech; s.cycles.use_denoising = True; s.cycles.denoiser = 'OPENIMAGEDENOISE'; s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'; s.view_settings.exposure = expo; s.render.filepath = f; s.render.image_settings.file_format = 'PNG'; bpy.ops.render.render(write_still=True)


VUES = {          # œil, cible, champ horizontal ; les huit angles de contrôle, puis ce que verra le joueur. Écrites pour le Sanglier, mises à l’échelle des autres par cadrage()
    'av34D': ((3.35, 1.45, -4.35), (0.02, 0.56, -0.05), 27), 'profilD': ((6.4, 0.95, 0.0), (0, 0.60, 0), 25), 'ar34D': ((3.30, 1.55, 4.40), (0, 0.57, 0.02), 27), 'arriere': ((0.0, 1.15, 6.4), (0, 0.585, 0), 23),
    'ar34G': ((-3.30, 1.55, 4.40), (0, 0.57, 0.02), 27), 'profilG': ((-6.4, 0.95, 0.0), (0, 0.60, 0), 25), 'av34G': ((-3.35, 1.45, -4.35), (-0.02, 0.56, -0.05), 27), 'face': ((0.0, 1.10, -6.4), (0, 0.585, 0), 23),
    'dessus': ((0.0, 6.2, 0.35), (0, 0.6, 0.0), 25), 'dessous': ((1.6, -1.6, -1.8), (0, 0.45, 0), 60), 'poursuite': ((0.0, 2.35, 4.55), (0, 0.72, -0.4), 50), 'franchissement': ((1.55, 0.62, -2.05), (0.30, 0.48, -0.45), 46),
    'roueAv': ((1.42, 0.62, -1.62), (0.40, 0.42, -0.62), 40), 'roueAr': ((1.45, 0.62, 1.70), (0.38, 0.42, 0.62), 40), 'pilote': ((0.0, 1.62, 0.16), (0, 1.02, -0.42), 62), 'flanc': ((1.75, 0.78, 0.02), (0.1, 0.55, 0.02), 42), 'calandre': ((0.85, 0.95, -2.25), (0.05, 0.62, -0.85), 36),
}
HUIT = ('av34D', 'face', 'av34G', 'profilG', 'ar34G', 'arriere', 'ar34D', 'profilD')


def cadrage(v, F=None):
    """(œil, cible, champ) d’une vue : nommée, elle est portée aux cotes de la fiche F (roueAv et roueAr calées sur la roue, calandre sur le nez, pilote sur l’assise et les
    mains, le reste selon l’encombrement) ; donnée en clair, (nom, œil, cible, champ), elle est rendue telle quelle"""
    if not isinstance(v, str): return v[-3:]
    S = FICHES['sanglier']; F = F or S; a, c, fo = VUES[v]
    if F['cotes'] == S['cotes']: return a, c, fo
    a, c = np.array(a, float), np.array(c, float); u = np.array(F['cotes']) / S['cotes']; roue = lambda f, i: np.array((f['vx'][i], f['axe'][i], f['ess'][i]))
    if v in ('roueAv', 'roueAr'): i = int(v == 'roueAr'); a, c = (roue(F, i) + (q - roue(S, i)) * F['r'][i] / S['r'][i] for q in (a, c))
    elif v == 'pilote': a, c = a - S['assise'] + F['assise'], c - S['mains'] + F['mains']; a[0] = c[0] = min(F['mains'][0], 0)
    elif v == 'calandre': a, c = (q * (u[1], u[2], u[1]) + (0, 0, (S['cotes'][0] * u[1] - F['cotes'][0]) / 2) for q in (a, c))
    else: a, c = a * u.max(), c * u.max()
    return tuple(a), tuple(c), fo


def _ciel(o):
    d = os.path.join(ATELIER, 'vehicules', 'src'); return dict(hdri=os.path.join(d, '%s_2k.hdr' % o.get('ciel', 'kloofendal_48d_partly_cloudy')), tourne=float(o.get('tourne', 273)), force=float(o.get('force', 1.0)), sol=os.path.join(d, 'rocky_trail'))


def voir(E, vues, ech=16, l=640, h=427, prefixe='voir', argile=False, etat=None, ciel=None, expo=0.0):
    """rendu immédiat des moules, matières unies, sans atlas : pour régler les formes. argile : tout en gris"""
    bpy = blender(); G = E.monter(); p, n = G['p'], G['n']
    if etat: X = poser(E.pieces, etat, E.meta.get('cinematique')); p, n = poser_points(p, n, G['os'], [X[q['nom']] for q in E.pieces])
    noms = sorted(set(G['mat'])); mats = []; te = np.array(E.teinte)
    for k in noms:
        m, N, L = noeuds(bpy, k); d = MAT[k]; out, b = N.new('ShaderNodeOutputMaterial'), N.new('ShaderNodeBsdfPrincipled'); c = d['coul'] * (te / 0.62 if d['livree'] else 1); mats.append(m)
        if argile: c = np.array((0.36, 0.36, 0.36))
        b.inputs['Base Color'].default_value = tuple(float(q) for q in c) + (1,); b.inputs['Roughness'].default_value = 0.5 if argile else d['rug']; b.inputs['Metallic'].default_value = 0 if argile else d['metal']
        if d['verre'] and not argile: b.inputs['Alpha'].default_value = 0.22
        ge, mi, tr = N.new('ShaderNodeNewGeometry'), N.new('ShaderNodeMixShader'), N.new('ShaderNodeBsdfTransparent'); L.new(ge.outputs['Backfacing'], mi.inputs[0]); L.new(b.outputs[0], mi.inputs[1]); L.new(tr.outputs[0], mi.inputs[2]); L.new(mi.outputs[0], out.inputs[0])      # l’envers est invisible, comme dans le jeu
    maillage(bpy, 'engin', p, n, None, mats, [noms.index(q) for q in G['mat']]); decor(bpy, **(ciel or _ciel({}))); f = []; os.makedirs(E.dossier, exist_ok=True)
    for v in vues: camera(bpy, *cadrage(v, E.fiche), l, h); f.append(os.path.join(E.dossier, '%s-%s.png' % (prefixe, v if isinstance(v, str) else v[0]))); rendre(bpy, f[-1], ech, expo)
    return f


def assembler_images(fichiers, sortie, colonnes=2, titre=None):
    from PIL import Image, ImageDraw
    im = [Image.open(f).convert('RGB') for f in fichiers]; w, h = im[0].size; n = int(math.ceil(len(im) / colonnes)); r = Image.new('RGB', (w * colonnes, h * n), (18, 18, 18))
    for k, i in enumerate(im): r.paste(i.resize((w, h)) if i.size != (w, h) else i, (k % colonnes * w, k // colonnes * h))
    r.save(sortie, quality=90); return sortie


# ===================================================================== aperçu logiciel (quelques secondes par vue), à la façon du jeu
def _tampon(xy, z, l, h, persp=True):
    """tampon de profondeur : triangle le plus proche de chaque point (−1 : aucun), coordonnées barycentriques justes en perspective, profondeur"""
    e1, e2 = xy[:, 1] - xy[:, 0], xy[:, 2] - xy[:, 0]; d = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]; a = np.maximum(np.floor(xy.min(1) - 0.5), 0).astype(int); b = np.minimum(np.ceil(xy.max(1) + 0.5), (l, h)).astype(int); t = (b - a).max(1)
    ok = ((b - a) > 0).all(1) & (np.abs(d) > 1e-9) & (z.min(1) > 0.03); w = 1 / z if persp else -z; I, J, U, V_, Q = [], [], [], [], []; bornes = (0, 3, 6, 12, 24, 48, 96, 100000)
    for s0, s1 in zip(bornes[:-1], bornes[1:]):
        k = np.where(ok & (t > s0) & (t <= s1))[0]
        if not len(k): continue
        c = s1 if s1 < 1000 else None
        for bl in (np.array_split(k, max(1, len(k) * c * c // 4000000 + 1)) if c else [k[i:i + 1] for i in range(len(k))]):
            n = c or int(t[bl].max()); g = np.arange(n); x = a[bl, 0][:, None, None] + g[None, None, :]; y = a[bl, 1][:, None, None] + g[None, :, None]; dx, dy = x + 0.5 - xy[bl, 0, 0][:, None, None], y + 0.5 - xy[bl, 0, 1][:, None, None]
            f = lambda q: q[bl][:, None, None]; u = (dx * f(e2[:, 1]) - dy * f(e2[:, 0])) / f(d); v = (dy * f(e1[:, 0]) - dx * f(e1[:, 1])) / f(d); m = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1.000001) & (x < l) & (y < h); i, r, c_ = np.nonzero(m)
            u, v = u[m], v[m]; j = bl[i]; q = w[j, 0] * (1 - u - v) + w[j, 1] * u + w[j, 2] * v; I.append((y[i, r, 0] * l + x[i, 0, c_]).astype(np.int64)); J.append(j); U.append(u * w[j, 1] / q if persp else u); V_.append(v * w[j, 2] / q if persp else v); Q.append(q)
    T_, B, D = np.full(l * h, -1, np.int64), np.zeros((l * h, 2)), np.full(l * h, -np.inf)
    if I: I, J, U, V_, Q = (np.concatenate(q) for q in (I, J, U, V_, Q)); o = np.argsort(Q, kind='stable'); I = I[o]; T_[I] = J[o]; B[I, 0] = U[o]; B[I, 1] = V_[o]; D[I] = Q[o]
    return T_, B, (1 / np.where(T_ >= 0, D, 1) if persp else -D)


class Jour:
    """éclairage tiré d’une HDRI : soleil (direction, éclairement), lumière du ciel (harmoniques sphériques), reflets plus ou moins flous"""

    def __init__(s, hdri, tourne=0.0, force=1.0):
        os.environ.setdefault('OPENCV_IO_ENABLE_OPENEXR', '1'); import cv2
        im = cv2.resize(cv2.imread(hdri, cv2.IMREAD_UNCHANGED)[..., ::-1].astype(np.float64), (512, 256), interpolation=cv2.INTER_AREA) * force; H, L = im.shape[:2]; th = (np.arange(H) + 0.5) / H * np.pi; ph = (np.arange(L) + 0.5) / L * 2 * np.pi
        s.tourne = tourne; d = s.dir_(np.broadcast_to(ph, (H, L)), np.broadcast_to(th[:, None], (H, L))); om = np.broadcast_to((np.sin(th) * np.pi / H * 2 * np.pi / L)[:, None], (H, L)); lu = im.mean(2); k = np.unravel_index(lu.argmax(), lu.shape); s.soleil = d[k]; p = (d @ s.soleil) > math.cos(rad(4)); amb = np.median(im[((d @ s.soleil) > math.cos(rad(9))) & ~p], 0)
        s.eclat = ((im - amb) * om[..., None])[p].sum(0).clip(0); im = np.where(p[..., None], amb, im); im = np.minimum(im, np.quantile(im, 0.999)); B = s.base(d); s.sh = np.einsum('hwk,hwc,hw->kc', B, im, om) * np.array([math.pi] + [2 * math.pi / 3] * 3 + [math.pi / 4] * 5)[:, None]
        g = np.concatenate([im, im, im], 1).astype(np.float32); s.flou = [cv2.GaussianBlur(g, (0, 0), q)[:, L:2 * L] for q in (1.0, 9, 22, 45)]

    def dir_(s, ph, th):
        a = ph + rad(s.tourne); return np.stack([-np.sin(th) * np.cos(a), np.cos(th), -np.sin(th) * np.sin(a)], -1)         # le même cap que dans Blender (decor)

    @staticmethod
    def base(d):
        x, y, z = d[..., 0], d[..., 1], d[..., 2]; return np.stack([0.282095 + 0 * x, 0.488603 * x, 0.488603 * y, 0.488603 * z, 1.092548 * x * y, 1.092548 * y * z, 1.092548 * x * z, 0.546274 * (x * x - z * z), 0.315392 * (3 * y * y - 1)], -1)

    def ciel(s, n): return np.maximum(s.base(n) @ s.sh, 0)

    def reflet(s, r, rug):
        th = np.arccos(np.clip(r[..., 1], -1, 1)); ph = (np.arctan2(-r[..., 2], -r[..., 0]) - rad(s.tourne)) % (2 * np.pi); H, L = s.flou[0].shape[:2]; i, j = np.minimum((th / np.pi * H).astype(int), H - 1), np.minimum((ph / 2 / np.pi * L).astype(int), L - 1); f = np.clip(rug, 0, 1) * 3.3; a = np.minimum(f.astype(int), 2); f = np.clip(f - a, 0, 1)[..., None]
        P = np.stack([q[i, j] for q in s.flou]); g = np.arange(len(i)); return P[a, g] * (1 - f) + P[a + 1, g] * f


def filmique(c, expo=0.0):
    c = np.maximum(c, 0) * 2 ** expo * 0.62; return srgb(np.clip(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), 0, 1))


def apercu(p, n, mat, oeil, cible, fov, jour, l=960, h=640, expo=0.0, sur=2, ombre=None, sol=True):
    """p, n : T×3×3 ; mat(t, u, v) → dict(coul linéaire, rug, metal[, nor, occ, lueur]) pour les points touchés ; matières « verre » : mat.verre (T, bool)"""
    import cv2
    L, H = l * sur, h * sur; oeil, cible = np.array(oeil, float), np.array(cible, float); f = _n(cible - oeil); d = _n(np.cross(f, (0, 1.0, 0) if abs(f[1]) < 0.99 else (0, 0, -1.0))); up = np.cross(d, f); k = L / 2 / math.tan(rad(fov) / 2)
    def proj(q): q = q - oeil; z = q @ f; w = np.where(np.abs(z) < 1e-4, 1e-4, z); return np.stack([L / 2 + k * (q @ d) / w, H / 2 - k * (q @ up) / w], -1), z
    g = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); face = (g * (p[:, 0] - oeil)).sum(1) < 0; verre = getattr(mat, 'verre', np.zeros(len(p), bool)); om = ombre or Ombre(p, jour.soleil)
    y, x = np.mgrid[0:H, 0:L]; ray = _nn(((x.ravel() + 0.5 - L / 2) / k)[:, None] * d + ((H / 2 - y.ravel() - 0.5) / k)[:, None] * up + f); im = jour.reflet(ray, np.full(L * H, 0.02)); prof = np.full(L * H, 60.0); fond = prof.copy()
    if sol: b = ray[:, 1] < -0.004; t = np.where(b, -oeil[1] / np.where(b, ray[:, 1], -1), 1e9); b &= t < 60; q = oeil + ray[b] * t[b][:, None]; prof[b] = (ray[b] * t[b][:, None]) @ f; fond = prof.copy(); c = jour.ciel(np.array([[0, 1.0, 0]])) * om.voile(q) + jour.eclat * jour.soleil[1] * om(q)[:, None]; im[b] = c * np.array((0.17, 0.145, 0.115)) / math.pi * (0.85 + 0.3 * (np.sin(q[:, 0] * 31) * np.sin(q[:, 2] * 27 + q[:, 0] * 9))[:, None] * 0.4)
    for lot in (~verre, face & verre):                                                       # les coques n’ont pas d’envers : on dessine leurs deux côtés, comme le jeu
        i = np.where(lot)[0]
        if not len(i): continue
        xy, z = proj(p[i]); T_, B, D = _tampon(xy, z, L, H); m = (T_ >= 0) & (D < prof + 1e-3); j = i[T_[m]]
        if not len(j): continue
        u, v = B[m, 0][:, None], B[m, 1][:, None]; w = 1 - u - v; P = p[j, 0] * w + p[j, 1] * u + p[j, 2] * v; N = _nn(n[j, 0] * w + n[j, 1] * u + n[j, 2] * v); M = mat(j, u[:, 0], v[:, 0]); N = M.get('nor', N); cote = np.where(face[j], 1.0, -1.0); N = N * cote[:, None]
        V_ = _nn(oeil - P); nv = np.clip((N * V_).sum(1), 0.02, 1); C, r, me = M['coul'], M['rug'], M['metal'][:, None]; F0 = 0.04 * (1 - me) + C * me; Fr = F0 + (np.maximum(1 - r[:, None], F0) - F0) * ((1 - nv) ** 5)[:, None]; occ = M.get('occ', np.ones(len(j)))
        R_ = 2 * nv[:, None] * N - V_; nl = np.clip(N @ jour.soleil, 0, 1); so = om(P + N * 0.004) * np.clip((_nn(g[j]) @ jour.soleil) * cote * 7 + 0.5, 0, 1); Hh = _nn(V_ + jour.soleil); nh, vh = np.clip((N * Hh).sum(1), 0, 1), np.clip((V_ * Hh).sum(1), 0, 1); a2 = np.maximum(r, 0.06) ** 4; Ds = a2 / (math.pi * (nh * nh * (a2 - 1) + 1) ** 2); kk = (r + 1) ** 2 / 8; G_ = 1 / (4 * (nl * (1 - kk) + kk) * (nv * (1 - kk) + kk))
        bas = np.clip(-R_[:, 1], 0, 1)[:, None]; re = jour.reflet(R_, r); solr = (jour.ciel(np.array([[0, 1.0, 0]])) + jour.eclat * jour.soleil[1]) * 0.045; re = re * (1 - np.minimum(bas * 4, 1)) + solr * np.minimum(bas * 4, 1); occ_s = np.clip(occ * 1.2 - 0.1, 0, 1)
        e = C * (1 - me) / math.pi * (jour.ciel(N) * occ[:, None] + jour.eclat * (nl * so)[:, None]) + re * Fr * occ_s[:, None] + jour.eclat * (nl * so * Ds * G_)[:, None] * (F0 + (1 - F0) * ((1 - vh) ** 5)[:, None])
        if 'lueur' in M: e += C * M['lueur'][:, None]
        t = np.where(m)[0]
        if verre[i[0]]: im[t] = im[t] * 0.9 * (C / C.max(1, keepdims=True)) ** 1.5 + re * Fr + jour.eclat * (nl * so * Ds * G_)[:, None] * 0.04
        else: im[t] = e; prof[t] = D[m]
    z = prof.reshape(H, L).astype(np.float32); z = np.minimum(z, 30); g_ = [cv2.GaussianBlur(z, (0, 0), k * q / float(np.linalg.norm(cible - oeil))) for q in (0.012, 0.05)]; cr = sum(np.clip((z - q) / np.maximum(z, 0.1) * w, 0, 0.35) for q, w in zip(g_, (9, 4))); cr = np.where((prof < fond - 1e-6).reshape(H, L), cr, 0); im = im.reshape(H, L, 3) * (1 - np.clip(cr, 0, 0.6))[..., None]
    r = filmique(im, expo).astype(np.float32); return (cv2.resize(r, (l, h), interpolation=cv2.INTER_AREA) * 255 + 0.5).astype(np.uint8)


class Ombre:
    """carte d’ombre du soleil, et voile de contact au sol"""

    def __init__(s, p, sol, n=1400):
        import cv2
        s.d = _n(sol); s.a = _n(np.cross(s.d, (0, 1.0, 0))); s.b = np.cross(s.a, s.d); q = p.reshape(-1, 3); xy = np.stack([q @ s.a, q @ s.b], -1); s.o = xy.min(0) - 0.05; s.k = n / (xy.max(0) - s.o + 0.05).max(); s.n = n; s.h = 20.0
        T_, B, D = _tampon(((xy - s.o) * s.k).reshape(-1, 3, 2), (s.h - q @ s.d).reshape(-1, 3), n, n, False); s.z = np.where(T_ >= 0, D, 1e9).reshape(n, n)
        w = q[q[:, 1] < 0.45]; g = np.zeros((440, 300), np.float32); i = np.clip(((w[:, [2, 0]] + (2.2, 1.5)) * 100).astype(int), 0, (439, 299)); g[i[:, 0], i[:, 1]] = 1; s.v = np.clip(cv2.GaussianBlur(g, (0, 0), 9) * 2.6, 0, 0.75)

    def __call__(s, p):
        x, y, z = ((p @ s.a) - s.o[0]) * s.k, ((p @ s.b) - s.o[1]) * s.k, s.h - p @ s.d; r = 0
        for dx, dy in ((-0.7, -0.4), (0.4, -0.7), (0.7, 0.4), (-0.4, 0.7), (0, 0)): i, j = (x + dx).astype(int), (y + dy).astype(int); ok = (i >= 0) & (j >= 0) & (i < s.n) & (j < s.n); r = r + np.where(ok, z < s.z[np.clip(j, 0, s.n - 1), np.clip(i, 0, s.n - 1)] + 0.006, True)
        return r / 5.0

    def voile(s, p): i = np.clip(((p[:, [2, 0]] + (2.2, 1.5)) * 100).astype(int), 0, (439, 299)); return 1 - s.v[i[:, 0], i[:, 1]][:, None]


def esquisse(E, vues, l=960, h=640, etat=None, prefixe='esq', argile=False, ciel=None, expo=0.0, G=None):
    """aperçu immédiat des moules, matières unies ; tout sur une planche → chemin"""
    import cv2
    c = _ciel(ciel or {}); G = G or E.monter(); p, n = G['p'], G['n']
    if etat: X = poser(E.pieces, etat, E.meta.get('cinematique')); p, n = poser_points(p, n, G['os'], [X[q['nom']] for q in E.pieces])
    no = sorted(set(G['mat'])); q = np.array([no.index(k) for k in G['mat']]); te = np.array(E.teinte) / LIVREE; C = np.array([(0.33, 0.33, 0.33) if argile else MAT[k]['coul'] * (te if MAT[k]['livree'] else 1) for k in no]); r = np.array([0.5 if argile else MAT[k]['rug'] for k in no]); me = np.array([0 if argile else MAT[k]['metal'] for k in no]); lu = np.array([0 if argile else (0, 0.4, 0.3, 1)[MAT[k]['lueur']] for k in no])
    f = lambda t, u, v: dict(coul=C[q[t]], rug=r[q[t]], metal=me[q[t]], lueur=lu[q[t]]); f.verre = np.array([MAT[k]['verre'] for k in no])[q]; j = Jour(c['hdri'], c['tourne'], c['force']); om = Ombre(p, j.soleil); im = [apercu(p, n, f, *cadrage(v, E.fiche), j, l, h, expo, ombre=om) for v in vues]
    k = 1 if len(im) == 1 else 2; im += [im[0] * 0] * (-len(im) % k); r = np.concatenate([np.concatenate(im[i:i + k], 1) for i in range(0, len(im), k)], 0); os.makedirs(E.dossier, exist_ok=True); s = os.path.join(E.dossier, prefixe + '.jpg'); cv2.imwrite(s, r[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 90]); return s


def heurts(E, marge=0.0):
    """dans chaque position d’essai, les sommets de la caisse, du guidon et des trains qui entrent dans un pneu : profondeur (mm) par moule"""
    G = E.monter(); ms = E.moules(); noms = np.array([q['nom'] for q in E.pieces])[G['os']]; P = {q['nom']: q for q in E.pieces}; pts = np.concatenate([G['p'], G['p'].mean(1, keepdims=True), (G['p'] + np.roll(G['p'], 1, 1)) / 2], 1); r = {}
    for nom, e in etats(E).items():
        X = poser(E.pieces, e, E.meta.get('cinematique'))
        for k, a in ((k, 0 if k[:2] == 'av' else 1) for k in ('avD', 'avG', 'arD', 'arG')):
            X0 = np.linalg.inv(X['roue_' + k]); c = np.array(P['roue_' + k]['pivot']); R_, l = E.fiche['r'][a], E.fiche['l'][a]
            for q in np.unique(noms):
                if q.startswith('roue_'): continue
                i = np.where(noms == q)[0]; w = app(X0 @ X[q], pts[i]) - c; rr = np.hypot(w[..., 1], w[..., 2]); rj = E.fiche['jante'] / 2; la = np.interp(rr, [rj, rj + 0.026, rj + 0.4 * (R_ - rj), R_ - 0.065, R_ - 0.03, R_], np.array([0.37, 0.41, 0.46, 0.50, 0.49, 0.45]) * l); d = np.minimum.reduce([R_ + marge - rr, la + marge - np.abs(w[..., 0]), rr - rj - 0.004]); j = d.max(1) > 0.0005
                for m in np.unique(G['moule'][i[j]]): t = d[j][G['moule'][i[j]] == m].max() * 1000; u = r.setdefault(ms[m].nom, {}); u[nom + ' ' + k] = max(u.get(nom + ' ' + k, 0), round(float(t), 1))
    for m, u in r.items(): print('   heurt %-16s %s' % (m, ', '.join('%s %.0f mm' % t for t in u.items())))
    if not r: print('   aucun heurt entre les pneus et le reste, dans aucune position')
    return r


# ===================================================================== ce qui ne se voit jamais n’est ni livré ni peint
def signature(G):
    import hashlib
    h = hashlib.sha1(); [h.update(np.round(a, 5).astype(np.float32).tobytes()) for a in (G['p'], G['uv'])]; h.update('|'.join(G['mat']).encode()); h.update(G['os'].astype(np.int32).tobytes()); return h.hexdigest()


def etats(E):
    """positions d’essai : repos, à fond en compression et en détente, braqué des deux côtés, essieux croisés (pont rigide, pièce brasAr : une seule course à l’arrière)"""
    d, b = E.fiche['deb'], E.fiche['braquage']; k = ('avD', 'avG', 'arD', 'arG'); pont = [0, 1, 2, 2 if 'brasAr' in E.rang else 3]
    f = lambda q, v: dict({c: (v[j] * d[i // 2][0 if v[j] > 0 else 1], (q * b if c[:2] == 'av' else 0)) for i, (c, j) in enumerate(zip(k, pont))}, guidon=q * E.meta.get('demultiplication', 1.0) * b)
    return {'repos': f(0, (0, 0, 0, 0)), 'enfonce': f(0, (1, 1, 1, 1)), 'pendu': f(0, (-1, -1, -1, -1)), 'gauche': f(1, (0.6, -0.4, 0, 0)), 'droite': f(-1, (-0.4, 0.6, 0, 0)), 'croise': f(1, (1, -1, -1, 1)), 'croise2': f(-1, (-1, 1, 1, -1))}


def cles_poses(E):
    """(moule, rang de la pose parmi celles de ce moule) pour chaque pose"""
    n = {}; r = []
    for q in E.poses: k = id(q['moule']); r.append((q['moule'], n.get(k, 0))); n[k] = n.get(k, 0) + 1
    return r


SEUIL_VU = 30          # points, au total d’une centaine de vues de 1 500 de côté : moins que cela, personne ne le verra


def _garder(E, G, vu):
    """une face de moule vue dans une seule de ses poses est gardée partout ; sur une roue, qui tourne, un secteur vu garde tous ses semblables"""
    cle = G['moule'].astype(np.int64) * 1000000 + G['face']; u, w = np.unique(cle, return_inverse=True); vu = (np.bincount(w, vu) > 0)[w]; ut = np.zeros(int(G['patron'].max()) + 1, bool); ut[G['patron'][vu]] = True
    return vu | (np.array([q['nom'].startswith('roue_') for q in E.pieces])[G['os']] & ut[G['patron']])


def voiler(E, G=None, dirs=36, n=1500, vite=False):
    """compte, sous une centaine d’angles et dans toutes les positions des trains, les points où chaque triangle se voit (de dos aussi, au repos) → G['vu'] (T, bool) ;
    un triangle de moule est gardé dès qu’une seule de ses poses se voit. Mis en réserve dans ATELIER, refait si la forme a changé (cinq minutes) ;
    vite : on reprend le dernier compte pour les moules dont aucun triangle n’a bougé de deux centimètres, et tout le reste est gardé"""
    G = G or E.monter(); f = os.path.join(E.dossier, 'voile.npz'); sig = signature(G); ce = G['p'].mean(1).astype(np.float32); os.makedirs(E.dossier, exist_ok=True)
    if os.path.exists(f):
        z = np.load(f)
        if str(z['sig']) == sig: G['vu'] = z['vu']; return G
        if vite and 'ce' in z.files:
            an = {}; [an.setdefault(k, []).append(i) for i, k in enumerate(z['noms'])]; c = np.full(len(G['p']), 400, np.int64); no = np.array(['%s/%d/%d' % (M.nom, k, len(M.fini()['p'])) for M, k in cles_poses(E)]); de = np.concatenate([[0], np.cumsum(z['nb'])]); ici = np.concatenate([[0], np.cumsum([int(q.split('/')[2]) for q in no])])
            for i, k in enumerate(no):
                if k in an: a = slice(de[an[k][0]], de[an[k][0] + 1]); b = slice(ici[i], ici[i + 1]); c[b] = z['compte'][a] if np.abs(z['ce'][a] - ce[b]).max() < 0.02 else 400
            G['vu'] = _garder(E, G, (c > SEUIL_VU) | np.array([MAT[k]['verre'] for k in G['mat']])); G['compte'] = c; print('faces cachées (compte précédent) : %d gardées sur %d' % (G['vu'].sum(), len(c))); return G
    t0 = time.time(); c = np.zeros(len(G['p']), np.int64); ve = np.array([MAT[k]['verre'] for k in G['mat']]); i = np.arange(dirs) + 0.5; h = 1 - 2 * i / dirs; a = np.pi * (1 + 5 ** 0.5) * i; D = np.stack([np.sqrt(1 - h * h) * np.cos(a), h, np.sqrt(1 - h * h) * np.sin(a)], 1); et = etats(E); dos, face = np.zeros((2, len(E.moules())), np.int64)
    for ne, (nom, e) in enumerate(et.items()):
        for nd, d in enumerate(D if nom == 'repos' else D[ne::3]):
            X = poser(E.pieces, dict(e, angle=(nd * 137.5) % 360), E.meta.get('cinematique')); p, _ = poser_points(G['p'], G['n'], G['os'], [X[q['nom']] for q in E.pieces]); g = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])            # les roues tournent d’une vue à l’autre
            x = _n(np.cross((0, 1.0, 0) if abs(d[1]) < 0.95 else (0, 0, 1.0), d)); y = np.cross(d, x); q = np.stack([p @ x, p @ y], -1); lo = q.reshape(-1, 2).min(0); k = n / (q.reshape(-1, 2).max(0) - lo).max(); j = np.where(((g @ d > 0) | (nom == 'repos')) & ~ve)[0]                       # au repos, l’envers compte aussi : le jeu dessine les deux faces
            T_, _, _ = _tampon((q[j] - lo) * k, 10 - (p[j] @ d), n, n, False); T_ = j[T_[T_ >= 0]]; c += np.bincount(T_, minlength=len(c))
            if nom == 'repos': s = g[T_] @ d > 0; face += np.bincount(G['moule'][T_[s]], minlength=len(face)); dos += np.bincount(G['moule'][T_[~s]], minlength=len(dos))
    vu = _garder(E, G, (c > SEUIL_VU) | ve); G['vu'] = vu; no = ['%s/%d/%d' % (M.nom, k, len(M.fini()['p'])) for M, k in cles_poses(E)]; np.savez_compressed(f, vu=vu, sig=sig, compte=c, ce=ce, noms=np.array(no), nb=np.array([int(q.split('/')[2]) for q in no]))
    print('faces cachées : %d triangles sur %d ne se voient jamais (%.0f s) → %d' % ((~vu).sum(), len(vu), time.time() - t0, vu.sum())); m = E.moules(); l = sorted(((int((~vu & (G['moule'] == k)).sum()), M.nom) for k, M in enumerate(m)), reverse=True)[:14]; print('   ', ', '.join('%s %d' % (b, a) for a, b in l))
    e = ['%s (%d %%)' % (m[k].nom, 100 * dos[k] / (dos[k] + face[k])) for k in np.argsort(-dos) if dos[k] > 3000 and dos[k] > face[k] * 1.5]
    if e: print('    VUS SURTOUT DE DOS, à retourner (nappe : inverse=True ; sinon M.retourne()) :', ', '.join(e))
    return G


# ===================================================================== atlas : quels patrons, à quelle place
def _eclater(G):
    """une île dont on a ôté des triangles cachés peut être en plusieurs morceaux : chacun devient une île. Deux triangles se tiennent par une arête,
    jamais par un seul point (c’est la règle du rangement de Blender)"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    c = np.where(G['cuit'])[0]; k = np.column_stack([np.repeat(G['ile'][c], 3), np.round(G['uv'][c].reshape(-1, 2) * 1e6)]).astype(np.int64); u, w = np.unique(k, axis=0, return_inverse=True); w = w.reshape(-1, 3); n = len(c)
    ar = np.sort(np.concatenate([w[:, [0, 1]], w[:, [1, 2]], w[:, [2, 0]]]), 1); _, a = np.unique(ar[:, 0] * len(u) + ar[:, 1], return_inverse=True); t = np.tile(np.arange(n), 3); _, co = connected_components(coo_matrix((np.ones(3 * n), (t, a.reshape(-1) + n)), (n + a.max() + 1,) * 2), False); _, prem, m = np.unique(co[:n], return_index=True, return_inverse=True)
    G['iles'] = [G['iles'][G['ile'][c[i]]] for i in prem]; q = np.zeros(int(G['patron'].max()) + 1, int); q[G['patron'][c]] = m; G['ile'] = q[G['patron']]


def atlas(E, G):
    """range les patrons utiles (mis en réserve) → G['px'] (T×3×2, pixels sur W), G['cuit'] (triangles dont on peint le patron), G['ech'] (pixels par mètre, par île)"""
    f = os.path.join(E.dossier, 'atlas.npz'); sig = signature(G) + str(int(G['vu'].sum())) + '%d-%g' % (W, MARGE); ut = np.zeros(int(G['patron'].max()) + 1, bool); ut[G['patron'][G['vu']]] = True; G['cuit'] = G['maitre'] & ut[G['patron']]; _eclater(G); pl = None
    if os.path.exists(f):
        z = np.load(f)
        if str(z['sig']) == sig: pl = z['pl']
    if pl is None:
        g = dict(G); ga = np.unique(G['ile'][G['cuit']]); ma = G['cuit']; re_ = np.full(len(G['iles']), -1); re_[ga] = np.arange(len(ga)); g.update(maitre=ma, iles=[G['iles'][k] for k in ga], ile=re_[G['ile']]); q = ranger(E, g); pl = np.zeros((len(G['iles']), 2, 3)); pl[ga] = q; np.savez_compressed(f, pl=pl, sig=sig)
    G['pl'] = pl; G['px'] = placer(G, pl); G['ech'] = np.sqrt(np.abs(np.linalg.det(pl[:, :, :2]))); G['sig'] = sig; return G


# ===================================================================== cuisson (Cycles) : occlusion, arêtes arrondies
def cuire(E, G, ech=64, res=W, force=False):
    """occlusion (caisse sans les roues, trains avec tout, chaque modèle de roue seul) et normales aux arêtes arrondies, en repère du véhicule → cuisson.npz"""
    f = os.path.join(E.dossier, 'cuisson.npz')
    if os.path.exists(f) and not force:
        z = np.load(f)
        if str(z['sig']) == G['sig']: return {k: z[k] for k in z.files}
    noms = np.array([q['nom'] for q in E.pieces])[G['os']]; roue = np.char.startswith(noms, 'roue_'); fixe = np.isin(noms, ['caisse', 'guidon', 'volant', 'treuil']); ve = np.array([MAT[k]['verre'] for k in G['mat']]); col = G['mat'] == 'etiquette'; roues = [q for q in dict.fromkeys(noms[roue]) if (G['cuit'] & (noms == q)).any()]; une = np.isin(noms, roues); uv = G['px'] / W; uv = np.where(G['cuit'][:, None, None], uv, uv + 3.0)
    ray = np.array([getattr(m, 'biseau', None) or (0.0030 if m.nom.startswith('pneu') else 0.0022) for m in E.moules()])[G['moule']]; ao, bi, t0 = np.zeros((res, res), np.float32), np.zeros((res, res, 3), np.float32), time.time()
    def un(lot, cible, dist, genre, n):
        bpy = blender(n); lot = lot & ~ve & ~col; u = np.where((cible & G['cuit'])[lot][:, None, None], uv[lot], uv[lot] % 1 + 3.0); m, N, L = noeuds(bpy, 'c'); out, b = N.new('ShaderNodeOutputMaterial'), N.new('ShaderNodeBsdfDiffuse'); L.new(b.outputs[0], out.inputs[0])
        if genre == 'NORMAL': bv, at = N.new('ShaderNodeBevel'), N.new('ShaderNodeAttribute'); bv.samples = 12; at.attribute_name = 'rayon'; L.new(at.outputs['Fac'], bv.inputs['Radius']); L.new(bv.outputs[0], b.inputs['Normal'])
        im = bpy.data.images.new('r', res, res, alpha=False, float_buffer=True, is_data=True); t = N.new('ShaderNodeTexImage'); t.image = im; N.active = t; o = maillage(bpy, 'o', G['p'][lot], G['n'][lot], u, [m], attr={'rayon': ray[lot]}); w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.light_settings.distance = dist
        bpy.context.view_layer.objects.active = o; o.select_set(True); s = bpy.context.scene; s.cycles.samples = n; s.cycles.use_adaptive_sampling = False; s.render.bake.margin = 0; s.render.bake.use_clear = True; k = dict(normal_space='OBJECT', normal_r='POS_X', normal_g='POS_Y', normal_b='POS_Z') if genre == 'NORMAL' else {}
        bpy.ops.object.bake(type=genre, margin=0, use_clear=True, **k); r = np.empty(res * res * 4, np.float32); im.pixels.foreach_get(r); return r.reshape(res, res, 4)[::-1, :, :3]
    T_, _, _ = _tampon(G['px'][np.where(G['cuit'])[0]] * (res / W), np.ones((int(G['cuit'].sum()), 3)), res, res, False); qui = np.where(T_ >= 0, np.where(G['cuit'])[0][T_], -1).reshape(res, res)
    for nom, lot, cible, dist in [('caisse', ~roue, fixe, 0.45), ('trains', np.ones(len(roue), bool), ~fixe & ~roue, 0.22)] + [(q, noms == q, noms == q, 0.13) for q in roues]:      # une roue par modèle de pneu ou de jante
        r = un(lot, cible, dist, 'AO', ech)[..., 0]; m = (qui >= 0) & cible[qui]; ao[m] = r[m]; print('   occlusion %-8s %.0f s, moyenne %.2f' % (nom, time.time() - t0, r[m].mean()), flush=True)
    r = un(~roue | une, np.ones(len(roue), bool), 1.0, 'NORMAL', max(12, ech // 4)) * 2 - 1; bi = np.stack([r[..., 0], r[..., 2], -r[..., 1]], -1); print('   arêtes %.0f s' % (time.time() - t0), flush=True); m = (qui >= 0) & col[qui]; ao[m] = 0.94; bi[m] = _nn(G['n'][qui[m]].mean(1))       # étiquettes : ni ombre portée, ni ombre reçue
    z = dict(ao=ao, biseau=bi.astype(np.float16), sig=G['sig']); np.savez_compressed(f, **z); return z


# ===================================================================== peinture (deux fois plus fine que la carte livrée)
_TAB = np.random.default_rng(7).random(65536).astype(np.float32)


def bruit(p, f=1.0, graine=0):
    """bruit de valeur en 3D, 0 à 1 ; p en mètres, f : cellules par mètre"""
    q = np.asarray(p, np.float32) * f + 1000.0 + graine * 17.31; i = np.floor(q).astype(np.int64); r = q - i; r = r * r * (3 - 2 * r); h = lambda a, b, c: _TAB[((i[:, 0] + a) * 73856093 ^ (i[:, 1] + b) * 19349663 ^ (i[:, 2] + c) * 83492791 ^ graine * 2654435) & 65535]; o = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1): o = o + h(a, b, c) * (r[:, 0] if a else 1 - r[:, 0]) * (r[:, 1] if b else 1 - r[:, 1]) * (r[:, 2] if c else 1 - r[:, 2])
    return o


def fbm(p, f=1.0, oct=4, graine=0, lac=2.03):
    o, a, t = 0, 1.0, 0
    for k in range(oct): o = o + a * bruit(p, f * lac ** k, graine + k); t += a; a *= 0.5
    return o / t


def marche(a, b, x): x = np.clip((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x)


POUSSIERE = lin(np.array((158, 138, 113)) / 255.0)


class Zone:
    """les points d’un moule pendant la peinture : P, N (repère du moule), Pv, Nv (repère du véhicule), col (linéaire), rug, h (m), occ, sale, carte"""


def _detail(Z, d, pas):
    """un détail (vis, rainure, couture…) sur les points d’un moule ; pas : taille d’un point, m"""
    g = d['genre']; inv = d.get('inv'); m = None if inv is None else np.linalg.inv(inv)
    if g == 'peinture':
        k = np.arange(len(Z.P)) if d.get('cartes') is None else np.where(np.isin(Z.carte, d['cartes']))[0]; z = Zone(); [setattr(z, c, getattr(Z, c)[k]) for c in ('P', 'N', 'Pv', 'Nv', 'col', 'rug', 'h', 'occ', 'sale', 'carte')]
        if inv is not None: z.P, z.N = app(inv, z.P), appn(inv, z.N)
        d['f'](z)
        for c in ('col', 'rug', 'h', 'occ', 'sale'): getattr(Z, c)[k] = getattr(z, c)
        return
    if g in ('vis',): c, r = np.asarray(d['p'], float), d['r'] * 1.9
    elif g in ('ligne', 'cordon', 'couture'): a, b = d['pts'].min(0), d['pts'].max(0); c, r = (a + b) / 2, (b - a) / 2 + d['larg'] * 1.6 + pas * 4 + (0.003 if g == 'cordon' else 0.011)
    else: c, r = d['m'][:3, 3], math.hypot(d['larg'], d['haut']) / 2 + d['epais']
    if m is not None: r = float(np.linalg.norm(r)) if np.ndim(r) else r * 1.0; c = app(m, c)
    k = np.where((np.abs(Z.P - c) <= r).all(1))[0]
    if d.get('cartes') is not None: k = k[np.isin(Z.carte[k], d['cartes'])]
    if not len(k): return
    P, N = Z.P[k], Z.N[k]
    if inv is not None: P, N = app(inv, P), appn(inv, N)
    lis = lambda e0, e1, x: marche(e0, e1, x)
    if g == 'vis':
        r = d['r']; q = P - d['p']; n = d['n']
        if n is None: w = np.linalg.norm(q, axis=1); n = _n(N[w <= max(w.min() * 1.5, r * 0.4)].mean(0))
        n = np.asarray(n, float); z = q @ n; j = (np.abs(z) < r * 1.3) & (N @ n > 0.45); k, q, z = k[j], q[j], z[j]
        if not len(k): return
        e = _n(np.cross(n, (0.13, 1, 0.21) if abs(n[1]) < 0.9 else (1, 0.1, 0.13))); f = np.cross(n, e); x, y = q @ e, q @ f; rho = np.hypot(x, y); hx = lambda x, y: np.maximum.reduce([np.abs(x), np.abs(x * 0.5 + y * 0.8660), np.abs(x * 0.5 - y * 0.8660)]); t = d['tete']; b = max(0.12 * r, pas * 0.7); co = d['coul']
        if t == 'trou': f = 1 - lis(r - pas * 0.5, r + pas * 0.5, rho); Z.col[k] *= (1 - 0.94 * f)[:, None]; Z.occ[k] *= 1 - 0.85 * f; Z.h[k] -= f * r * 0.9; return
        ext = {'six': 1.45, 'btr': 1.0, 'croix': 1.0, 'agrafe': 1.0}[t] * r; f = 1 - lis(ext - b * 0.5, ext + b * 0.5, rho); an = np.exp(-np.clip(rho - ext, 0, None) / (0.30 * r)) * (1 - f); Z.occ[k] *= 1 - 0.55 * an; Z.sale[k] += 0.45 * an
        co = lin(np.array(co if co is not None else {'six': (146, 143, 134), 'btr': (58, 58, 60), 'croix': (44, 44, 46), 'agrafe': (26, 26, 27)}[t]) / 255.0); Z.col[k] += (co - Z.col[k]) * f[:, None]; Z.rug[k] += ({'six': 0.40, 'btr': 0.38, 'croix': 0.45, 'agrafe': 0.52}[t] - Z.rug[k]) * f
        if t == 'six': g_ = 1 - lis(r - b, r + b * 0.4, hx(x, y)); Z.h[k] += r * 0.13 * f + r * 0.62 * g_; Z.col[k] *= (1 - 0.35 * np.clip(f - g_, 0, 1) * (rho < 1.2 * r))[:, None]
        elif t == 'btr': g_ = 1 - lis(r * 0.44, r * 0.60, hx(x, y)); Z.h[k] += r * 0.42 * lis(0, 0.5, (ext - rho) / r) - r * 0.45 * g_; Z.col[k] *= (1 - 0.88 * g_)[:, None]; Z.occ[k] *= 1 - 0.6 * g_
        elif t == 'croix': g_ = np.maximum((np.abs(x) < 0.16 * r + pas * 0.3) & (np.abs(y) < 0.62 * r), (np.abs(y) < 0.16 * r + pas * 0.3) & (np.abs(x) < 0.62 * r)) * 1.0; Z.h[k] += r * 0.30 * np.sqrt(np.clip(1 - (rho / ext) ** 2, 0, 1)) - r * 0.25 * g_; Z.col[k] *= (1 - 0.8 * g_)[:, None]
        else: g_ = np.exp(-((rho - 0.52 * r) / (0.10 * r + pas * 0.25)) ** 2); Z.h[k] += r * 0.26 * lis(0, 0.35, (ext - rho) / r) - r * 0.10 * g_; Z.col[k] *= (1 - 0.6 * g_)[:, None]
        return
    if g in ('ligne', 'cordon', 'couture'):
        e, s, q = dist_ligne(P, d['pts'], d['ferme']); ho = (q * N).sum(1); e = np.sqrt(np.clip(e * e - ho * ho, 0, None))                       # l’écart se mesure le long de la surface : les facettes passent à quelques millimètres de la courbe
        w = max(d['larg'] / 2, pas * 1.4); j = (e < max(w * (2.6 if g == 'couture' else 1.25), pas * 2.8)) & (np.abs(ho) < (0.003 if g == 'cordon' else 0.011)); k, e, s = k[j], e[j], s[j]
        if not len(k): return
        if g == 'ligne':
            pr = lambda w: lis(0, 1, (w * 1.1 - e) / (w * 1.1 * max(1 - d['plat'], 0.15))); f, kh = pr(w), min(1.0, d['larg'] / (2 * w)); wh = max(w, pas * 2.5); Z.h[k] += d['h'] * pr(wh) * (d['larg'] / 2 / wh if wh > d['larg'] / 2 else 1) ** 0.6          # un trait plus fin que la carte s’élargit et s’adoucit : pas de crénelage
            if d['h'] < 0: Z.col[k] *= (1 - d['noir'] * 0.85 * f * kh)[:, None]; Z.occ[k] *= 1 - 0.75 * d['noir'] * f * kh; Z.sale[k] += 0.30 * f
            else: a = np.exp(-np.clip(e - w, 0, None) / (0.4 * w)) * (1 - f); Z.sale[k] += 0.25 * a
        elif g == 'cordon': f = np.clip(1 - (e / w) ** 2, 0, 1); Z.h[k] += 0.0012 * f * (0.72 + 0.28 * np.abs(np.cos(np.pi * s / 0.0036))); Z.occ[k] *= 1 - 0.18 * (e > w * 0.8)
        else:
            u = np.abs((s / d['pas']) % 1 - 0.5) * d['pas']; lf = max(d['larg'] / 2, pas * 0.9); f = lis(-0.7, 0.7, (lf - e) / pas) * lis(-0.7, 0.7, (0.34 * d['pas'] - u) / pas); v = np.exp(-(e / max(d['larg'] * 1.1, pas * 1.5)) ** 2); Z.h[k] += 0.00060 * f - 0.00095 * v; Z.occ[k] *= 1 - 0.40 * v * (1 - f); Z.col[k] += (lin(np.array(d['fil']) / 255.0) - Z.col[k]) * (0.80 * f)[:, None]; Z.rug[k] += (0.75 - Z.rug[k]) * f
        return
    q = P - d['m'][:3, 3]; a, b, c = (q @ d['m'][:3, i] for i in range(3)); j = (np.abs(a) <= d['larg'] / 2) & (np.abs(b) <= d['haut'] / 2) & (np.abs(c) < d['epais']) & (N @ d['m'][:3, 2] > 0.35); k, a, b = k[j], a[j], b[j]
    if not len(k): return
    if g == 'motif':
        r = d['f'](a, b); op = np.broadcast_to(np.asarray(r.get('op', 1.0), float), a.shape)
        if 'h' in r: Z.h[k] += np.broadcast_to(r['h'], a.shape) * op
        if 'col' in r: Z.col[k] += (lin(np.asarray(r['col'], float) / 255.0) - Z.col[k]) * op[:, None]
        if 'rug' in r: Z.rug[k] += (r['rug'] - Z.rug[k]) * op
        if 'occ' in r: Z.occ[k] *= r['occ']
    else:
        import cv2
        im = d['im'].astype(np.float32) / 255; H, L = im.shape[:2]; e = max(1.0, L / d['larg'] * pas); im = np.dstack([lin(im[..., :3]) * im[..., 3:], im[..., 3]]).astype(np.float32); im = cv2.GaussianBlur(im, (0, 0), e * 0.42) if e > 1.2 else im
        x, y = (a / d['larg'] + 0.5) * L - 0.5, (0.5 - b / d['haut']) * H - 0.5; v = cv2.remap(im, x.astype(np.float32).reshape(-1, 1)[:, :, ], y.astype(np.float32).reshape(-1, 1), cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT) if len(x) < 32000 else np.concatenate([cv2.remap(im, u.astype(np.float32).reshape(-1, 1), w_.astype(np.float32).reshape(-1, 1), cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT) for u, w_ in zip(np.array_split(x, len(x) // 30000 + 1), np.array_split(y, len(y) // 30000 + 1))]); v = v.reshape(-1, 4)
        Z.col[k] = Z.col[k] * (1 - v[:, 3:]) + v[:, :3]; Z.rug[k] += (d['rug'] - Z.rug[k]) * v[:, 3]; Z.h[k] += d['relief'] * v[:, 3]


def peindre(E, G, cu, sur=2):
    """couleur, normales, occlusion et rugosité des patrons → images de travail à la taille livrée (W) : dict(col sRGB, nx, ny, occ, rug, plein)"""
    import cv2
    t0 = time.time(); n = W * sur; ic = np.where(G['cuit'])[0]; T_, B, _ = _tampon(G['px'][ic] * sur, np.ones((len(ic), 3)), n, n, False); idx = np.where(T_ >= 0)[0]; o = np.argsort(G['moule'][ic][T_[idx]], kind='stable'); idx = idx[o]; tr = ic[T_[idx]]; u, v = B[idx, 0].astype(np.float32)[:, None], B[idx, 1].astype(np.float32)[:, None]
    bar = lambda A: (A[tr, 0].astype(np.float32) * (1 - u - v) + A[tr, 1].astype(np.float32) * u + A[tr, 2].astype(np.float32) * v); Pv, Nv = bar(G['p']), _nn(bar(G['n'])); ms = E.moules(); mo = G['moule'][tr]; mats = sorted(set(G['mat'])); qm = np.array([mats.index(k) for k in G['mat']])[tr]
    yy, xx = idx // n, idx % n
    pl = np.zeros((W, W), np.uint8); pl[(yy // sur), (xx // sur)] = 1; ao = _boucher(cu['ao'].astype(np.float32), cu['ao'] > 0); ao = cv2.bilateralFilter(ao, 5, 0.10, 1.6); bi = cu['biseau'].astype(np.float32); bi = _boucher(bi, np.abs(np.linalg.norm(bi, axis=2) - 1) < 0.25)
    lisse_ = lambda im: _lire(im, xx, yy, n)
    Z = Zone(); Z.occ = np.ones(len(idx), np.float32); Z.ao = lisse_(ao); bn = _nn(lisse_(bi)); arete = 1 - np.clip((bn * Nv).sum(1), 0, 1); bn = np.where((arete > 0.5)[:, None], Nv, bn); arete = np.where(arete > 0.5, 0, arete)
    C = np.array([MAT[k]['coul'] for k in mats], np.float32); get = lambda c: np.array([MAT[k][c] for k in mats], np.float32)[qm]; b1, b2 = fbm(Pv, 5.0, 3, 3), fbm(Pv, 38.0, 3, 11); Z.col = C[qm] * (1 + get('alea') * ((b1 - 0.5) * 2.6 + (b2 - 0.5) * 1.8))[:, None].astype(np.float32); Z.rug = get('rug') + get('var') * ((b1 - 0.5) * 1.2 + (b2 - 0.5) * 1.6); Z.h = np.zeros(len(idx), np.float32); Z.sale = np.zeros(len(idx), np.float32); ec = G['ech'][G['ile'][tr]].astype(np.float32) * sur; car = np.zeros(len(tr), int)
    print('   %d points, %.0f %% de la carte, préparés en %.0f s' % (len(idx), 100 * len(idx) / n / n, time.time() - t0), flush=True)
    for k, M in enumerate(ms):                                                                 # détails, moule par moule
        a, b = np.searchsorted(mo, [k, k + 1])
        if a == b: continue
        f = M.fini(); fa = G['face'][tr[a:b]]; z = Zone(); s_ = slice(a, b); m = E.poses[int(G['pose'][tr[a]])]['m']; im = np.linalg.inv(m); z.Pv, z.Nv, z.P, z.N = Pv[s_], Nv[s_], app(im, Pv[s_]), appn(im, Nv[s_]); z.col, z.rug, z.h, z.occ, z.sale, z.ao = Z.col[s_], Z.rug[s_], Z.h[s_], Z.occ[s_], Z.sale[s_], Z.ao[s_]; z.carte = f['carte'][fa]; pas = 1 / float(np.median(ec[s_]))
        for q in mats:
            if MAT[q]['f'] is not None:
                w = np.where(qm[s_] == mats.index(q))[0]
                if len(w): y = Zone(); [setattr(y, c, getattr(z, c)[w]) for c in ('P', 'N', 'Pv', 'Nv', 'col', 'rug', 'h', 'occ', 'sale', 'carte', 'ao')]; MAT[q]['f'](y); [getattr(z, c).__setitem__(w, getattr(y, c)) for c in ('col', 'rug', 'h', 'occ', 'sale')]
        for d in M.details: _detail(z, d, pas)
        if M.peinture: M.peinture(z)
    # usure des arêtes, puis poussière : creux, dessus, bas de caisse
    us = np.zeros((len(mats), 4), np.float32)
    for i, q in enumerate(mats):
        if MAT[q]['usure']: us[i] = (*lin(np.array(MAT[q]['usure'][0], float) / 255), MAT[q]['usure'][1])
    b3 = fbm(Pv, 90.0, 2, 29); w = marche(0.012, 0.09, arete) * marche(0.55, 0.85, Z.ao) * marche(0.42, 0.66, b1 * 0.4 + b3 * 0.6) * us[qm, 3]; Z.col += (us[qm, :3] - Z.col) * w[:, None]; Z.rug += (0.42 - Z.rug) * w * 0.5
    cr = 1 - Z.ao * Z.occ; tourne = np.array([q['nom'].startswith('roue_') for q in E.pieces])[G['os']][tr]; bas = np.where(tourne, 0.9, marche(0.95, 0.25, Pv[:, 1])); ha = np.where(tourne, 0.0, np.clip(Nv[:, 1], 0, 1)); liv = get('livree') > 0
    po = get('sale') * np.clip((0.03 + 0.34 * marche(0.45, 1.0, cr) + 0.13 * ha + 0.24 * bas + 0.8 * Z.sale) * (0.15 + 1.7 * fbm(Pv, 16.0, 4, 41)), 0, 1); po = np.where(liv, po * 0.55, po); ecl = marche(0.745, 0.83, bruit(Pv, 170.0, 61) * 0.5 + bruit(Pv, 57.0, 67) * 0.5) * bas * marche(0.47, 0.64, fbm(Pv, 7.0, 3, 83)) * (get('sale') > 0.25) * ~tourne; po = np.clip(po + 0.45 * ecl, 0, 1)           # éclaboussures sèches
    w = np.where(liv)[0]; q = Pv[w] @ np.array([[0.93, 0.22, 0.30], [-0.31, 0.90, 0.28], [-0.21, -0.36, 0.91]]).T; ra = marche(0.80, 0.90, bruit(q * (4.0, 210.0, 210.0), 1.0, 71)) * marche(0.52, 0.75, bruit(q, 9.0, 73)); Z.col[w] += (0.80 - Z.col[w]) * (0.16 * ra)[:, None]; Z.rug[w] += 0.12 * ra                         # rayures de branches
    Z.col += (POUSSIERE.astype(np.float32) * (0.85 + 0.3 * b2)[:, None] - Z.col) * (po * 0.62)[:, None]; Z.rug += (0.88 - Z.rug) * np.clip(po * 1.15, 0, 1)
    gr = get('grain'); Z.h += gr * (bruit(Pv, 420.0, 5) - 0.5)
    # relief → normales, dans le repère (u, v) de la carte ; pentes en m/m
    H = np.zeros((n, n), np.float32); H[yy, xx] = Z.h; I = np.full((n, n), -1, np.int32); I[yy, xx] = G['ile'][tr]; pe = []; fl = lambda im: cv2.GaussianBlur(im, (0, 0), 0.8); H = fl(H) / np.maximum(fl((I >= 0).astype(np.float32)), 1e-3)
    for ax, (dy, dx) in ((0, (0, 1)), (1, (1, 0))):
        y1, x1, y0, x0 = np.clip(yy + dy, 0, n - 1), np.clip(xx + dx, 0, n - 1), np.clip(yy - dy, 0, n - 1), np.clip(xx - dx, 0, n - 1); a, b = I[y1, x1] == I[yy, xx], I[y0, x0] == I[yy, xx]; c = H[yy, xx]; d1, d0 = np.where(a, H[y1, x1] - c, 0), np.where(b, c - H[y0, x0], 0); pe.append((d1 + d0) / np.maximum(a.astype(np.float32) + b, 1) * ec)
    q0, q1, q2 = G['px'][:, 0], G['px'][:, 1], G['px'][:, 2]; e1, e2 = G['p'][:, 1] - G['p'][:, 0], G['p'][:, 2] - G['p'][:, 0]; d1, d2 = q1 - q0, q2 - q0; de = _x2(d1, d2); de = np.where(np.abs(de) < 1e-9, 1e-9, de)[:, None]; Tu = _nn((e1 * d2[:, 1:] - e2 * d1[:, 1:]) / de); Tv = _nn((e2 * d1[:, :1] - e1 * d2[:, :1]) / de)
    tu, tv = Tu[tr], Tv[tr]; tu = _nn(tu - Nv * (tu * Nv).sum(1)[:, None]); tv = _nn(tv - Nv * (tv * Nv).sum(1)[:, None]); no = np.stack([(bn * tu).sum(1) - np.clip(pe[0], -1.6, 1.6), (bn * tv).sum(1) - np.clip(pe[1], -1.6, 1.6), np.clip((bn * Nv).sum(1), 0.15, 1)], -1); no = _nn(no)
    # réduction à la taille livrée ; la dispersion des normales passe en rugosité
    po_ = np.zeros((n, n), np.float32); po_[yy, xx] = 1
    def reduire(A): im = np.zeros((n, n) + A.shape[1:], np.float32); im[yy, xx] = A; k = cv2.resize(po_, (W, W), interpolation=cv2.INTER_AREA); r = cv2.resize(im, (W, W), interpolation=cv2.INTER_AREA); return r / np.maximum(k, 1e-6)[..., None] if A.ndim > 1 else r / np.maximum(k, 1e-6)
    pl = cv2.resize(po_, (W, W), interpolation=cv2.INTER_AREA) > 0.01; nm = reduire(no); lg = np.linalg.norm(nm, axis=2); ru = np.clip(reduire(np.clip(Z.rug, 0.04, 1)), 0.04, 1); ru = np.clip(np.sqrt(ru ** 2 + np.clip(1 - lg, 0, 0.3) * 0.9), 0.04, 1); nm = nm / np.maximum(lg, 1e-6)[..., None]; f = lambda a: _boucher(a.astype(np.float32), pl)
    r = dict(col=srgb(f(reduire(np.clip(Z.col, 0, 1)))), nx=f(nm[..., 0]), ny=f(nm[..., 1]), occ=f(np.clip(reduire(Z.ao * (0.25 + 0.75 * Z.occ)), 0, 1)), rug=f(ru), plein=pl)
    for P in {id(q['loin'].emprunt): q['loin'].emprunt for q in E.poses if isinstance(q['loin'], Maille)}.values():     # sous les crampons, que personne ne voit, la carcasse porte leur image : c’est ce que montre le pneu de loin
        k = G['moule'] == ms.index(P if P.modele is None else P.modele); il = G['ile'][np.where(k)[0][0]]; red = lambda m: cv2.resize(m.astype(np.float32), (W, W), interpolation=cv2.INTER_AREA) > 0.99; so = cv2.erode((red(I == il) & (r['occ'] < 0.10)).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0; au = red(np.isin(I, np.setdiff1d(np.unique(G['ile'][k]), [il]))) & (r['occ'] > 0.8)
        if so.any() and au.any(): r['col'][so] = np.median(r['col'][au], 0); r['rug'][so] = np.median(r['rug'][au]); r['occ'][so] = 0.92
    np.savez_compressed(os.path.join(E.dossier, 'peinture.npz'), **{k: (v * 255 + 0.5).astype(np.uint8) if k in ('col', 'occ', 'rug') else np.round(v * 127 + 128).astype(np.uint8) if k in ('nx', 'ny') else v for k, v in r.items()}, sig=G['sig'])
    cv2.imwrite(os.path.join(E.dossier, 'couleur.png'), (r['col'][..., ::-1] * 255 + 0.5).astype(np.uint8)); cv2.imwrite(os.path.join(E.dossier, 'relief.png'), planche_relief(r)); print('   peint en %.0f s' % (time.time() - t0), flush=True); return r


def _lire(im, x, y, n):
    """lecture bilinéaire d’une image carrée aux points (x, y) d’une grille n×n"""
    H = im.shape[0]; u, v = np.clip((x + 0.5) * H / n - 0.5, 0, H - 1.001), np.clip((y + 0.5) * H / n - 0.5, 0, H - 1.001); i, j = u.astype(int), v.astype(int); a, b = (u - i).astype(np.float32), (v - j).astype(np.float32)
    if im.ndim == 3: a, b = a[:, None], b[:, None]
    return im[j, i] * (1 - a) * (1 - b) + im[j, i + 1] * a * (1 - b) + im[j + 1, i] * (1 - a) * b + im[j + 1, i + 1] * a * b


def _boucher(im, plein):
    """prolonge les îles dans le fond : la valeur du point plein le plus proche"""
    from scipy.ndimage import distance_transform_edt
    if plein.all(): return im
    i = distance_transform_edt(~plein, return_distances=False, return_indices=True); return im[i[0], i[1]]


def planche_relief(r):
    o = lambda a: np.clip(np.round(a * 127 + 128), 1, 255).astype(np.uint8); u = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
    return np.block([[o(r['nx']), o(r['ny'])], [u(r['occ']), u(r['rug'])]])


# ===================================================================== pose des pièces (la règle que suit le jeu)
def cinematique(E, essieu, n=13):
    """Double triangulation : pour chaque enfoncement de la roue, de combien elle rentre et se couche, longueurs des bras gardées exactement.
    essieu : 'av' ou 'ar' ; lit les pièces triBas_, triHaut_ et moyeu_ de droite. Rend [[course (m), déplacement en x (m, + = dehors), carrossage (rad)], …]"""
    p = {q['nom']: q for q in E.pieces}; b, h, m = (p[k + essieu + 'D'] for k in ('triBas_', 'triHaut_', 'moyeu_')); xy = lambda v: np.array(v)[:2]; C, B0, H0, pb, ph = xy(m['pivot']), xy(b['bout']), xy(h['bout']), xy(b['pivot']), xy(h['pivot']); d, dh = B0 - H0, np.linalg.norm(H0 - ph); l = np.linalg.norm(d); co, de = E.fiche['deb'][0 if essieu == 'av' else 1]; L = []
    for t in np.linspace(-1.1, 1.1, 1601):                                                     # on fait tourner le bras bas ; la rotule haute est au croisement de deux cercles
        c, s = math.cos(t), math.sin(t); B = pb + np.array([[c, -s], [s, c]]) @ (B0 - pb); w = ph - B; D = np.linalg.norm(w); a = (l * l - dh * dh + D * D) / (2 * D); q = l * l - a * a
        if q < 0: continue
        k = w / D; H = min((B + k * a + sg * math.sqrt(q) * np.array((-k[1], k[0])) for sg in (1, -1)), key=lambda e: abs(math.atan2(*(e - B)) - math.atan2(*(H0 - B0)))); ca = math.atan2(*(H0 - B0)) - math.atan2(*(H - B)); r = np.array([[math.cos(ca), -math.sin(ca)], [math.sin(ca), math.cos(ca)]]); N = B + r @ (C - B0); L.append((N[1] - C[1], N[0] - C[0], ca))
    L = np.array(sorted(L)); return [[round(float(c), 4), round(float(np.interp(c, L[:, 0], L[:, 1])), 5), round(float(np.interp(c, L[:, 0], L[:, 2])), 5)] for c in np.unique(np.concatenate([np.linspace(-de, 0, n // 2 + 1), np.linspace(0, co, n // 2 + 1)]))]


def poser(pieces, etat, cine=None):
    """Matrice (repos → posé) de chaque pièce, dans le repère du véhicule. etat : {'avD': (course, braquage°), …, 'guidon': °, 'angle': ° des roues}.
    C’est la règle du jeu : moyeu = translation (dx, course) + carrossage + braquage autour de son axe ; roue = moyeu + rotation ; pièces à « bout » :
    tournées de leur pivot vers leur bout (étirées si « etire ») ; les autres suivent leur parent."""
    P = {q['nom']: q for q in pieces}; X = {}

    def moyeu(k):
        c, br = etat.get(k, (0, 0)); p = P['moyeu_' + k]; s = 1 if k[2] == 'D' else -1; t = (cine or {}).get(k[:2]); dx, ca = (np.interp(c, [q[0] for q in t], [q[1] for q in t]), np.interp(c, [q[0] for q in t], [q[2] for q in t])) if t else (0, 0); o = np.array(p['pivot'])
        return T(*(o + (dx * s, c, 0))) @ R((0, 0, 1), math.degrees(ca) * s) @ R(p['axe'], br) @ T(*-o)

    def de(nom):
        if nom in X: return X[nom]
        p = P[nom]; o = np.array(p['pivot'], float)
        if nom.startswith('moyeu_'): m = moyeu(nom[6:])
        elif nom.startswith('roue_') and 'moyeu_' + nom[5:] in P: m = de('moyeu_' + nom[5:]) @ T(*o) @ R(p['axe'], etat.get('angle', 0)) @ T(*-o)
        elif nom in ('guidon', 'volant'): m = T(*o) @ R(p['axe'], etat.get('guidon', 0)) @ T(*-o)
        elif 'bout' in p:
            pa = de(p['parent']) if p['parent'] in P else np.eye(4); a = app(pa, o); b = app(de(p['sur']), p['bout']); d0 = np.array(p['bout']) - o; d1 = b - a; q0 = pa[:3, :3] @ d0; r = np.eye(4); r[:3, :3] = tourne_vers(q0, d1) @ pa[:3, :3]
            if p.get('etire'): u = _n(d0); k = np.linalg.norm(d1) / np.linalg.norm(d0); r[:3, :3] = r[:3, :3] @ (np.eye(3) + (k - 1) * np.outer(u, u))
            m = T(*a) @ r @ T(*-o)
        else: m = de(p['parent']) if p['parent'] in P and nom != 'caisse' else np.eye(4)
        X[nom] = m; return m
    for q in pieces: de(q['nom'])
    return X


def poser_points(p, n, os_, X):
    p, n = p.copy(), n.copy()
    for k, m in enumerate(X):
        i = os_ == k
        if i.any(): p[i] = app(m, p[i]); n[i] = appn(m, n[i].reshape(-1, 3)).reshape(n[i].shape)
    return p, n


# ===================================================================== modèle de loin
def pneu_loin(P, r, l, jante, creux=0.016, pas=16, n=12):
    """pneu simplifié : quatre bandes tournées qui reprennent le patron de la carcasse du pneu P (à donner en loin=…)"""
    M = Maille(P.nom + '_loin'); M.emprunt = P; w, rj = l / 2, jante / 2; rc = r - creux * 0.35; q = [0, 3, 5, 7]; fin = np.array([(0, rc), (0.80 * w, rc - 0.010), (0.955 * w, rj + (r - creux - rj) * 0.40), (l * 0.37, rj + 0.008)]); src = P.fini(); c0 = src['carte'][0]; uv = src['uv'][(src['carte'] == c0) & src['maitre']].reshape(-1, 2); u0, u1 = uv[:, 0].min(), uv[:, 0].max(); v = np.linspace(uv[:, 1].min(), uv[:, 1].max(), 4); c = M.carte('gomme')
    for sg in (1, -1):
        ids = [[M.som((x * sg, rr * math.cos(a), rr * math.sin(a))) for a in np.linspace(0, 2 * np.pi, n + 1)[:-1]] for x, rr in fin]; nx = [0.0, 0.55, 0.95, 0.80]
        for k in range(3):
            for j in range(n):
                a = [2 * math.pi * j / n, 2 * math.pi * (j + 1) / n]; f = [ids[k][j], ids[k][(j + 1) % n], ids[k + 1][(j + 1) % n], ids[k + 1][j]]; t = [(u0, v[k]), (u1, v[k]), (u1, v[k + 1]), (u0, v[k + 1])]; no = [_n((nx[k + e] * sg, math.sqrt(1 - nx[k + e] ** 2) * math.cos(a[g]), math.sqrt(1 - nx[k + e] ** 2) * math.sin(a[g]))) for g, e in ((0, 0), (1, 0), (1, 1), (0, 1))]; q_ = slice(None, None, 1 if sg > 0 else -1); M.face(f[q_], c, t[q_], no[q_])
    return M


def alleger(E, G, but=3000):
    """modèle de loin : chaque moule visible est simplifié (Blender) selon la place qu’il tient à l’écran → dict p, n, px, os, mat (triangles)"""
    import bpy, bmesh
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    f = os.path.join(E.dossier, 'loin.npz'); sig = G['sig'] + '%d' % but + ' '.join('%g' % (len(q['loin'].fini()['p']) if isinstance(q['loin'], Maille) else -1 if q['loin'] is None else q['loin']) for q in E.poses) + 'c'
    if os.path.exists(f):
        z = np.load(f)
        if str(z['sig']) == sig: return {k: z[k] for k in z.files}
    cpt = (G['compte'] if 'compte' in G else np.load(os.path.join(E.dossier, 'voile.npz'))['compte']).astype(float); ms = E.moules(); ne = len(E.poses); par = np.bincount(G['pose'], cpt, ne); nb = np.bincount(G['pose'], G['vu'], ne); fixe, det = {}, {}; res = {k: [] for k in 'p n px os mat'.split()}; reste = but
    for k, q in enumerate(E.poses):
        if isinstance(q['loin'], Maille): fixe[k] = len(q['loin'].fini()['p']); reste -= fixe[k]
    libres = [k for k in range(ne) if k not in fixe and q_ok(E.poses[k]['loin']) and par[k] > par.sum() * 0.0011]; po = np.array([par[k] ** 0.62 * float(E.poses[k]['loin'] or 1.0) for k in libres]); nb_ = np.array([nb[k] for k in libres]); c = 1.0
    for _ in range(40): c *= reste * 0.985 / np.maximum(np.minimum(po * c * reste / po.sum(), nb_), 6).sum()
    part = {k: max(6, min(nb[k], po[i] * c * reste / po.sum())) for i, k in enumerate(libres)}; bpy.ops.wm.read_factory_settings(use_empty=True)
    for k, q in enumerate(E.poses):
        if k in fixe:
            M = q['loin']; g = M.fini(); src = M.emprunt; il = G['ile'][np.where(G['moule'] == ms.index(src if src.modele is None else src.modele))[0][0]]; pl = G['pl'][il]; px = np.einsum('ij,tkj->tki', pl[:, :2], g['uv']) + pl[:, 2]; P, N = g['p'], g['n']; mat = np.full(len(P), 'gomme')
        elif k in part:
            t = np.where((G['pose'] == k) & G['vu'])[0]; inv = np.linalg.inv(q['m']); P = app(inv, G['p'][t]); N = appn(inv, G['n'][t].reshape(-1, 3)).reshape(-1, 3, 3); X = G['px'][t]; mi = np.linalg.det(q['m'][:3, :3]) < 0
            if mi: P, N, X = P[:, ::-1], N[:, ::-1], X[:, ::-1]
            mats = sorted(set(G['mat'][t])); v, w = np.unique(np.round(P.reshape(-1, 3) * 2e4).astype(np.int64), axis=0, return_inverse=True); w = w.reshape(-1, 3); vs = np.zeros((len(v), 3)); vs[w.ravel()] = P.reshape(-1, 3); ok = (w[:, 0] != w[:, 1]) & (w[:, 1] != w[:, 2]) & (w[:, 0] != w[:, 2]); bm = bmesh.new(); V_ = [bm.verts.new(a) for a in vs]; u = bm.loops.layers.uv.new('u'); mm = [mats.index(a) for a in G['mat'][t]]
            for i in np.where(ok)[0]:
                try: fa = bm.faces.new([V_[a] for a in w[i]])
                except ValueError: continue
                fa.material_index = mm[i]
                for l, x in zip(fa.loops, X[i]): l[u].uv = (x[0] / W, x[1] / W)
            me = bpy.data.meshes.new('m'); bm.to_mesh(me); bm.free(); [me.materials.append(bpy.data.materials.get(a) or bpy.data.materials.new(a)) for a in mats]; o = bpy.data.objects.new('m', me); bpy.context.scene.collection.objects.link(o); mo = o.modifiers.new('d', 'DECIMATE'); mo.ratio = min(1.0, part[k] / max(1, len(me.polygons))); mo.use_collapse_triangulate = True
            ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m2 = ev.to_mesh(); m2.calc_loop_triangles(); co = np.array([a.co[:] for a in m2.vertices]).reshape(-1, 3); lt = np.array([a.vertices[:] for a in m2.loop_triangles], int).reshape(-1, 3); ll = np.array([a.loops[:] for a in m2.loop_triangles], int).reshape(-1, 3); mi_ = np.array([a.material_index for a in m2.loop_triangles], int); ua = np.array([a.uv[:] for a in m2.uv_layers[0].data]).reshape(-1, 2)
            arbre = BVHTree.FromPolygons([Vector(a) for a in vs], [tuple(int(b) for b in a) for a in w[ok]]); io = np.where(ok)[0]
            for i, a in enumerate(co):
                b, _, _, e_ = arbre.find_nearest(Vector(a))
                if e_ > 0.008: co[i] = b                                                     # la réduction jette parfois un sommet au loin : on le ramène sur la tôle
            P2 = co[lt]; ce = P2.mean(1, keepdims=True); N2 = np.zeros_like(P2); fn = _nn(np.cross(P2[:, 1] - P2[:, 0], P2[:, 2] - P2[:, 0]))
            for i in range(len(P2)):
                for j in range(3):
                    _, _, h, _ = arbre.find_nearest(Vector(P2[i, j] * 0.85 + ce[i, 0] * 0.15)); h = io[h]; a = P[h]; b = np.linalg.lstsq(np.vstack([a.T, np.ones(3)]), np.append(P2[i, j] * 0.85 + ce[i, 0] * 0.15, 1), rcond=None)[0]; nn = _n(np.clip(b, 0, 1) @ N[h]); N2[i, j] = nn if nn @ fn[i] > 0.2 else fn[i]
            cl = lt.reshape(-1); no_ = N2.reshape(-1, 3); ordre = np.argsort(cl, kind='stable'); bo_ = np.searchsorted(cl[ordre], np.arange(len(co) + 1))
            for a, b in zip(bo_[:-1], bo_[1:]):                                              # une seule normale par sommet, sauf arête franche
                g_ = list(ordre[a:b])
                while g_: r_ = no_[g_[0]]; pr = [i for i in g_ if no_[i] @ r_ > 0.72]; no_[pr] = _n(no_[pr].mean(0)); g_ = [i for i in g_ if i not in pr]
            P, N, px, mat = P2, no_.reshape(-1, 3, 3), ua[ll] * W, np.array(mats)[mi_]; ev.to_mesh_clear(); bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
        else: continue
        mi = np.linalg.det(q['m'][:3, :3]) < 0; P, N = app(q['m'], P), appn(q['m'], N.reshape(-1, 3)).reshape(-1, 3, 3)
        if mi: P, N, px = P[:, ::-1], N[:, ::-1], px[:, ::-1]
        det[q['moule'].nom] = det.get(q['moule'].nom, 0) + len(P)
        for a, b in zip('p n px os mat'.split(), (P, N, px, np.full(len(P), E.rang[q['piece']]), mat)): res[a].append(b)
    r = {k: np.concatenate(v) for k, v in res.items()}; r['sig'] = sig; np.savez_compressed(f, **r); print('modèle de loin : %d triangles, %d poses gardées sur %d' % (len(r['p']), len(part) + len(fixe), ne)); print('   ', ', '.join('%s %d' % (a, det[a]) for a in sorted(det, key=lambda a: -det[a])[:16])); return r


def q_ok(l): return l is None or isinstance(l, Maille) or l > 0


# ===================================================================== le paquet livré (GGP1, § 6.5)
def octa8(n):
    n = np.asarray(n, float); n = n / np.maximum(np.abs(n).sum(-1, keepdims=True), 1e-9); p = n[..., :2].copy(); k = n[..., 2] < 0; q = (1 - np.abs(p[..., ::-1])) * np.where(p >= 0, 1, -1); p[k] = q[k]; return np.clip(np.round(p * 127 + 128), 1, 255).astype(np.uint8)


def deocta8(o):
    p = (np.asarray(o, float) - 128) / 127; z = 1 - np.abs(p).sum(-1); k = np.maximum(-z, 0)[..., None]; q = p - np.sign(np.where(p == 0, 1, p)) * k; return _nn(np.concatenate([q, z[..., None]], -1))


def souder(d, bo):
    """triangles → sommets uniques (dans l’ordre où on les rencontre) et indices ; les verres à la fin → sections, lots"""
    ve = np.array([MAT[k]['verre'] for k in d['mat']]); o = np.argsort(ve, kind='stable'); p, n, px, os_, mat = (d[k][o] for k in ('p', 'n', 'px', 'os', 'mat')); a, b = np.array(bo[0]), np.array(bo[1]); g = lambda c, k: np.repeat(np.array([MAT[m][c] for m in mat], float), 3) * k
    q = np.column_stack([np.clip(np.round((p.reshape(-1, 3) - a) / (b - a) * 65535), 0, 65535), octa8(n.reshape(-1, 3)), np.clip(np.round(px.reshape(-1, 2) / W * 65535), 0, 65535), np.repeat(os_, 3), g('livree', 255), np.round(g('metal', 255)), g('lueur', 1)]).astype(np.int64); _, i, w = np.unique(q, axis=0, return_index=True, return_inverse=True); r = np.argsort(np.argsort(i)); ix = r[w.reshape(-1)].reshape(-1, 3); v = q[np.sort(i)]
    ok = (ix[:, 0] != ix[:, 1]) & (ix[:, 1] != ix[:, 2]) & (ix[:, 0] != ix[:, 2]); nv = int((ok & ~ve[o]).sum()); ix = ix[ok]; lots = [{'materiau': 'plein', 'debut': 0, 'n': nv * 3}] + ([{'materiau': 'verre', 'debut': nv * 3, 'n': (len(ix) - nv) * 3}] if len(ix) > nv else [])
    if len(v) > 65535: raise ValueError('trop de sommets pour des indices de 16 bits : %d' % len(v))
    return v, ix, lots


def ecrire_paquet(f, meta, sections):
    liste, corps = [], b''
    for nom, a, pas in sections:
        a = np.asarray(a); ty = {'uint8': 'u8', 'uint16': 'u16', 'int16': 'i16'}[a.dtype.name]; m = a.astype(np.int64).reshape(-1, pas); d = m.copy(); d[:, 1:] -= m[:, :-1]; d[1:, 0] -= m[:-1, 0]; o = (d & 255).astype(np.uint8).tobytes()
        if ty != 'u8': q = (d & 65535).ravel(); o = (q & 255).astype(np.uint8).tobytes() + (q >> 8).astype(np.uint8).tobytes()
        z = zlib.compress(o, 9); liste.append({'nom': nom, 'type': ty, 'n': int(m.size), 'pas': pas, 'debut': len(corps), 'taille': len(z)}); corps += z
    t = json.dumps({'meta': meta, 'sections': liste}, ensure_ascii=False, separators=(',', ':')).encode(); os.makedirs(os.path.dirname(f), exist_ok=True)
    with open(f, 'wb') as h: h.write(b'GGP1' + struct.pack('<I', len(t)) + t + corps)
    return {q['nom']: q['taille'] for q in liste}


def lire_paquet(f):
    b = open(f, 'rb').read()
    if b[:4] != b'GGP1': raise ValueError('pas un paquet GGP1')
    l = struct.unpack('<I', b[4:8])[0]; t = json.loads(b[8:8 + l]); r = {}
    for q in t['sections']:
        z = np.frombuffer(zlib.decompress(b[8 + l + q['debut']:8 + l + q['debut'] + q['taille']]), np.uint8).astype(np.int64); d = z if q['type'] == 'u8' else z[:q['n']] + (z[q['n']:] << 8); m = d.reshape(-1, q['pas']).copy(); m[:, 0] = np.cumsum(m[:, 0]); m = np.cumsum(m, 1); m = m & 255 if q['type'] == 'u8' else m & 65535
        r[q['nom']] = m - (m > 32767) * 65536 if q['type'] == 'i16' else m
    return t['meta'], r


def paquet(E, G, loin, r):
    """écrit le .bin et les deux cartes, mesure, compare au budget"""
    import cv2
    from PIL import Image
    d = {k: G[k][G['vu']] for k in ('p', 'n', 'px', 'os', 'mat')}; a = np.floor(G['p'].reshape(-1, 3).min(0) * 1000 - 1) / 1000; b = np.ceil(G['p'].reshape(-1, 3).max(0) * 1000 + 1) / 1000; bo = [_l(a), _l(b)]; se = []; meta = {'id': E.id, 'nom': E.fiche['nom'], 'boite': bo, 'pieces': E.pieces, 'reperes': E.reperes, 'lots': [], 'lotsL': []}; meta.update(E.meta)
    for suf, q in (('', d), ('L', loin)):
        v, ix, lots = souder(q, bo); meta['lots' + suf] = lots; pl = lambda c, t: (v[:, c].T.astype(t), len(v)); se += [('pos' + suf, *pl([0, 1, 2], np.uint16)), ('nor' + suf, *pl([3, 4], np.uint8)), ('uv' + suf, *pl([5, 6], np.uint16))] + [(n + suf, v[:, c].astype(np.uint8), 1) for n, c in (('os', 7), ('liv', 8), ('met', 9), ('lum', 10))]
        se.append(('ix' + suf, ix.reshape(-1).astype(np.uint16), 1)); meta['triangles' + suf] = len(ix); meta['sommets' + suf] = len(v)
    f = os.path.join(SORTIE, E.id + '.bin'); t = ecrire_paquet(f, meta, se); print('paquet : %d triangles, %d sommets ; de loin %d, %d ; %.1f Ko (budget 330)' % (meta['triangles'], meta['sommets'], meta['trianglesL'], meta['sommetsL'], os.path.getsize(f) / 1000)); print('   ' + ', '.join('%s %.1f' % (k, v / 1000) for k, v in t.items()))
    for nom, im, bu, mode in (('couleur', (r['col'] * 255 + 0.5).astype(np.uint8), 170, 'RGB'), ('relief', planche_relief(r), 260, 'L')):
        g = os.path.join(SORTIE, '%s-%s.webp' % (E.id, nom)); lo, hi = 30, 96; best = None
        while lo <= hi:
            q = (lo + hi) // 2; Image.fromarray(im, mode).save(g, 'WEBP', quality=q, method=6)
            if os.path.getsize(g) <= bu * 1000: best = q; lo = q + 1
            else: hi = q - 1
        Image.fromarray(im, mode).save(g, 'WEBP', quality=best or 30, method=6); v = np.asarray(Image.open(g).convert(mode)); print('   %s : qualité %s, %.1f Ko (budget %d), écart moyen %.2f niveaux' % (os.path.basename(g), best, os.path.getsize(g) / 1000, bu, np.abs(v.astype(int) - im).mean()))


# ===================================================================== relire et montrer le paquet livré
class Livre:
    """le véhicule tel que le jeu le reçoit : triangles, normales, cartes"""

    def __init__(s, id, loin=False):
        from PIL import Image
        s.id = id; s.meta, q = lire_paquet(os.path.join(SORTIE, id + '.bin')); S = 'L' if loin else ''; a, b = np.array(s.meta['boite'][0]), np.array(s.meta['boite'][1]); f = lambda n, k: q[n + S].reshape(k, -1).T; ix = q['ix' + S].reshape(-1, 3); s.ix = ix; s.pos = a + (b - a) * f('pos', 3) / 65535; s.nor = deocta8(f('nor', 2)); s.uv = f('uv', 2) / 65535; s.p, s.n, s.t = s.pos[ix], s.nor[ix], s.uv[ix]; g = lambda n: q[n + S][:, 0][ix[:, 0]]; s.os, s.liv, s.met, s.lum = g('os'), g('liv') / 255, g('met') / 255, g('lum'); s.verre = np.zeros(len(ix), bool)
        for l in s.meta['lots' + S]: s.verre[l['debut'] // 3:(l['debut'] + l['n']) // 3] = l['materiau'] == 'verre'
        s.fc, s.fr = os.path.join(SORTIE, id + '-couleur.webp'), os.path.join(SORTIE, id + '-relief.webp'); s.col = np.asarray(Image.open(s.fc).convert('RGB')); s.rel = np.asarray(Image.open(s.fr).convert('L'))

    def pose(s, etat):
        if not etat: return s.p, s.n
        X = poser(s.meta['pieces'], etat, s.meta.get('cinematique')); return poser_points(s.p, s.n, s.os, [X[q['nom']] for q in s.meta['pieces']])

    def matiere(s, teinte):
        """la même lecture que le jeu, pour l’aperçu logiciel"""
        te = np.array(teinte) / LIVREE; H = s.rel.shape[0] // 2; q = [s.rel[a:a + H, b:b + H].astype(np.float32) / 255 for a in (0, H) for b in (0, H)]; C = lin(s.col / 255.0).astype(np.float32); e1, e2 = s.p[:, 1] - s.p[:, 0], s.p[:, 2] - s.p[:, 0]; d1, d2 = s.t[:, 1] - s.t[:, 0], s.t[:, 2] - s.t[:, 0]; de = _x2(d1, d2); de = np.where(np.abs(de) < 1e-12, 1e-12, de)[:, None]; Tu, Tv = _nn((e1 * d2[:, 1:] - e2 * d1[:, 1:]) / de), _nn((e2 * d1[:, :1] - e1 * d2[:, :1]) / de)
        def f(t, u, v):
            w = s.t[t, 0] * (1 - u - v)[:, None] + s.t[t, 1] * u[:, None] + s.t[t, 2] * v[:, None]; x, y = w[:, 0] * H - 0.5, w[:, 1] * H - 0.5; g = lambda im: _lire(im, x, y, H); c = _lire(C, x * C.shape[0] / H, y * C.shape[0] / H, C.shape[0]) * (1 + (te - 1) * s.liv[t][:, None]); nx, ny = (g(q[0]) * 255 - 128) / 127, (g(q[1]) * 255 - 128) / 127; N = s._n[t, 0] * (1 - u - v)[:, None] + s._n[t, 1] * u[:, None] + s._n[t, 2] * v[:, None]; N = _nn(N); a = s._r[s.os[t]]; tu, tv = np.einsum('kij,kj->ki', a, Tu[t]), np.einsum('kij,kj->ki', a, Tv[t]); tu = _nn(tu - N * (tu * N).sum(1)[:, None]); tv = _nn(tv - N * (tv * N).sum(1)[:, None])
            return dict(coul=c, rug=g(q[3]), metal=s.met[t], occ=g(q[2]), lueur=np.array((0, 2.5, 0.9, 1.4))[s.lum[t]], nor=_nn(tu * nx[:, None] + tv * ny[:, None] + N * np.sqrt(np.clip(1 - nx * nx - ny * ny, 0.02, 1))[:, None]))
        f.verre = s.verre; return f


def moteur(id, vues, teinte, l=640, h=427, etat=None, sortie=None, ciel=None, expo=0.0, loin=False, colonnes=2):
    """le paquet livré vu comme dans le jeu (soleil, ciel, occlusion de la carte ; aucun rebond de lumière) : quelques secondes par vue"""
    import cv2
    V = Livre(id, loin); c = _ciel(ciel or {}); j = Jour(c['hdri'], c['tourne'], c['force']); p, n = V.pose(etat); V._n = n; V._r = np.stack([m[:3, :3] for m in poser(V.meta['pieces'], etat, V.meta.get('cinematique')).values()]) if etat else np.stack([np.eye(3)] * len(V.meta['pieces'])); f = V.matiere(teinte); om = Ombre(p, j.soleil); im = [apercu(p, n, f, *cadrage(v, FICHES.get(id)), j, l, h, expo, ombre=om) for v in vues]
    im += [im[0] * 0] * (-len(im) % colonnes); r = np.concatenate([np.concatenate(im[i:i + colonnes], 1) for i in range(0, len(im), colonnes)], 0); cv2.imwrite(sortie, r[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 90]); return sortie


def photo(id, vues, teinte, l=640, h=427, ech=48, etat=None, dossier=None, prefixe='photo', ciel=None, expo=0.0, loin=False, flou=None):
    """le paquet livré rendu par Cycles sous une HDRI, posé sur un sol photographié → fichiers"""
    import tempfile
    from PIL import Image
    V = Livre(id, loin); p, n = V.pose(etat); bpy = blender(ech); tmp = tempfile.mkdtemp(); a, b = os.path.join(tmp, 'c.png'), os.path.join(tmp, 'r.png'); Image.fromarray(V.col).save(a); Image.fromarray(V.rel).save(b); mats = []
    for ve in (False, True):
        m, N, L = noeuds(bpy, 'verre' if ve else 'plein'); lk = L.new; out, bs = N.new('ShaderNodeOutputMaterial'), N.new('ShaderNodeBsdfPrincipled'); uv = N.new('ShaderNodeUVMap'); uv.uv_map = 'u'; at = lambda k: (lambda q: (setattr(q, 'attribute_name', k), q)[1])(N.new('ShaderNodeAttribute')).outputs['Fac']
        def image(f, brut, dx=0.0, dy=0.0, k=1.0):
            mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (k, k, 1); mp.inputs['Location'].default_value = (dx, dy, 0); lk(uv.outputs[0], mp.inputs[0]); t = N.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f, check_existing=True); t.image.colorspace_settings.name = 'Non-Color' if brut else 'sRGB'; lk(mp.outputs[0], t.inputs[0]); return t.outputs[0]
        def calc(op, x, y): q = N.new('ShaderNodeMath'); q.operation = op; [lk(v, q.inputs[i]) if not isinstance(v, (int, float)) else setattr(q.inputs[i], 'default_value', v) for i, v in enumerate((x, y))]; return q.outputs[0]
        def mele(fac, x, y, mode='MIX'): q = N.new('ShaderNodeMix'); q.data_type = 'RGBA'; q.blend_type = mode; [lk(v, q.inputs[i]) if hasattr(v, 'links') or hasattr(v, 'is_linked') else setattr(q.inputs[i], 'default_value', v) for i, v in ((0, fac), (6, x), (7, y))]; return q.outputs[2]
        gris = lambda s_: (lambda q: (lk(s_, q.inputs[0]), q.outputs[0])[1])(N.new('ShaderNodeRGBToBW')); te = tuple(float(q / LIVREE) for q in teinte) + (1,); c = image(a, False); c = mele(at('liv'), c, mele(1.0, c, te, 'MULTIPLY')); nx, ny, oc, ru = (gris(image(b, True, dx, dy, 0.5)) for dx, dy in ((0, 0.5), (0.5, 0.5), (0, 0), (0.5, 0)))
        co = N.new('ShaderNodeCombineColor'); lk(nx, co.inputs[0]); lk(calc('SUBTRACT', 1.00392, ny), co.inputs[1]); fx, fy = (calc('SUBTRACT', calc('MULTIPLY', q, 2.00787), 1.00787) for q in (nx, ny)); z = calc('SQRT', calc('MAXIMUM', calc('SUBTRACT', 1.0, calc('ADD', calc('MULTIPLY', fx, fx), calc('MULTIPLY', fy, fy))), 0.02), 0.0); lk(calc('ADD', calc('MULTIPLY', z, 0.5), 0.5), co.inputs[2]); nm = N.new('ShaderNodeNormalMap'); nm.uv_map = 'u'; lk(co.outputs[0], nm.inputs[1]); lk(nm.outputs[0], bs.inputs['Normal'])
        oo = N.new('ShaderNodeCombineColor'); q = calc('ADD', calc('MULTIPLY', oc, 0.45), 0.55); [lk(q, oo.inputs[i]) for i in range(3)]; c = mele(1.0, c, oo.outputs[0], 'MULTIPLY'); lk(c, bs.inputs['Base Color']); lk(ru, bs.inputs['Roughness']); lk(at('met'), bs.inputs['Metallic']); lk(c, bs.inputs['Emission Color']); lk(at('lum'), bs.inputs['Emission Strength'])
        if ve: ge, mi, tr = N.new('ShaderNodeNewGeometry'), N.new('ShaderNodeMixShader'), N.new('ShaderNodeBsdfTransparent'); lk(ge.outputs['Backfacing'], mi.inputs[0]); lk(bs.outputs[0], mi.inputs[1]); lk(tr.outputs[0], mi.inputs[2]); lk(mi.outputs[0], out.inputs[0])
        else: lk(bs.outputs[0], out.inputs[0])                                                # deux faces, comme dans le jeu
        mats.append(m)
        if ve: bs.inputs['Alpha'].default_value = 0.16; bs.inputs['Roughness'].default_value = 0.04
    maillage(bpy, id, p, n, V.t, mats, V.verre.astype(int), attr={'liv': V.liv, 'met': V.met, 'lum': np.array((0, 6.0, 1.2, 1.6))[V.lum]}); decor(bpy, **_ciel(ciel or {})); dossier = dossier or os.path.join(ATELIER, 'vehicules', id); f = []
    for v in vues: camera(bpy, *cadrage(v, FICHES.get(id)), l, h, flou); f.append(os.path.join(dossier, '%s-%s.png' % (prefixe, v if isinstance(v, str) else v[0]))); rendre(bpy, f[-1], ech, expo); print('   ' + f[-1], flush=True)
    return f


JOUEUR = ('poursuite', 'roueAv', 'pilote', 'calandre', 'flanc', 'roueAr')
COURSES = (('enfonce', 'roueAv'), ('pendu', 'roueAv'), ('gauche', 'roueAv'), ('droite', 'roueAv'), ('enfonce', 'roueAr'), ('pendu', 'roueAr'), ('croise', 'av34D'), ('croise2', 'ar34G'))


def planche(E, quoi=(), l=640, h=427, ech=32, ciel=None, expo=0.0):
    """planches de contrôle, toutes tirées du PAQUET LIVRÉ relu sur le disque : huit (les huit angles), joueur (ce qu’on verra en jeu), courses (roues à fond
    de course haute et basse, braquées, essieux croisés), loin (modèle de loin, à sa distance) → fichiers planche-….jpg"""
    quoi = quoi or ('huit', 'joueur', 'courses', 'loin'); d = E.dossier; r = []; k = dict(l=l, h=h, ech=ech, ciel=ciel, expo=expo)
    if 'huit' in quoi: r.append(assembler_images(photo(E.id, HUIT, E.teinte, prefixe='huit', **k), os.path.join(d, 'planche-huit.jpg'), 2)); print(r[-1], flush=True)
    if 'joueur' in quoi: r.append(assembler_images(photo(E.id, JOUEUR, E.teinte, prefixe='joueur', **k), os.path.join(d, 'planche-joueur.jpg'), 2)); print(r[-1], flush=True)
    if 'courses' in quoi: r.append(assembler_images([photo(E.id, [v], E.teinte, prefixe='course-' + e, etat=etats(E)[e], **k)[0] for e, v in COURSES], os.path.join(d, 'planche-courses.jpg'), 2)); print(r[-1], flush=True)
    if 'loin' in quoi: r.append(moteur(E.id, ['av34D', 'ar34G', 'profilD', 'arriere'], E.teinte, l, h, None, os.path.join(d, 'planche-loin.jpg'), ciel, expo, True, 2)); print(r[-1], flush=True)
    return r


# ===================================================================== étapes
def etapes(E):
    a = sys.argv[1:] or ['geo']; e, o = a[0], {k: v for k, v in (q.split('=', 1) for q in a[1:] if '=' in q)}; noms = [q for q in a[1:] if '=' not in q]; os.makedirs(E.dossier, exist_ok=True); l, h, ech, expo = int(o.get('l', 640)), int(o.get('h', 427)), int(o.get('ech', 32)), float(o.get('expo', 0)); et = etats(E).get(o.get('etat', 'repos'))
    if o.get('etat', 'repos') == 'repos': et = None
    if e == 'geo': E.bilan(); heurts(E)
    if e == 'esq': print(esquisse(E, noms or list(HUIT), int(o.get('l', 960)), int(o.get('h', 640)), et, o.get('prefixe', 'esq'), 'argile' in o, o, expo))
    if e == 'voir': print('\n'.join(voir(E, noms or list(HUIT), ech, l, h, o.get('prefixe', 'voir'), 'argile' in o, et, _ciel(o), expo)))
    if e in ('voile', 'atlas', 'cuire', 'peindre', 'loin', 'paquet', 'tout'):
        G = voiler(E, vite=e != 'voile' and 'voile' not in o)
        if e == 'voile': return
        atlas(E, G)
        if e == 'atlas': return
        c = cuire(E, G, int(o.get('ech', 64)), force='recuire' in o)
        if e == 'cuire': return
        if e != 'loin': r = peindre(E, G, c)
        if e == 'peindre': return
        b = int(o.get('loin', 2950)); L = alleger(E, G, b)
        if len(L['p']) > b + 50: L = alleger(E, G, 2 * b + 10 - len(L['p']))                          # les tout petits moules ont leur minimum : on rend l’excédent aux autres
        if e == 'loin': return
        paquet(E, G, L, r)
    if e in ('moteur',): print(moteur(E.id, noms or ['av34D', 'ar34G', 'poursuite', 'pilote'], E.teinte, l, h, et, os.path.join(E.dossier, o.get('prefixe', 'moteur') + '.jpg'), o, expo, 'loin' in o, int(o.get('colonnes', 2))))
    if e == 'planche': planche(E, noms, l, h, ech, o, expo)
    if e in ('photo',): photo(E.id, noms or ['av34D'], E.teinte, l, h, ech, et, None, o.get('prefixe', 'photo'), o, expo, 'loin' in o, float(o['flou']) if 'flou' in o else None)
