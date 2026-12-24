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

    python sanglier.py geo                         # triangles par moule, bornes, faces retournées, heurts des pneus dans onze positions extrêmes
    python sanglier.py esq [vues]                  # aperçu logiciel des formes, matières unies (quelques secondes par vue) → <dossier>/esq.jpg
    python sanglier.py tout voile=1                # voile, atlas, cuire, peindre, loin, paquet, hd : tout, dans l’ordre (une petite heure sur deux fils ; RES=1024 pour un essai, quatre fois moins)
    python sanglier.py moteur [vues]               # le PAQUET LIVRÉ vu comme dans le jeu, par l’aperçu logiciel
    python sanglier.py photo [vues] ech=24         # le PAQUET LIVRÉ rendu par Cycles sous une HDRI, posé sur un sol photographié
    python sanglier.py planche [huit joueur courses loin]     # les planches de contrôle, tirées du PAQUET LIVRÉ
Étapes seules : voile (faces que personne ne voit, trains à fond de course et roues tournées), atlas, cuire (occlusion, arêtes arrondies), peindre, loin, paquet, hd (cartes fines), grain (carte commune, à ne refaire que si elle change).
Chacune garde son travail dans ATELIER/vehicules/<id>/ et ne se refait que si la forme a changé. « paquet » refuse un modèle dont une face visible est retournée. Options, en « nom=valeur » : l= h= (taille), ech= (échantillons), expo= (diaphragmes),
etat= (enfonce, pendu, gauche, droite, croise, croise2, enfonceG, enfonceD, penduG, penduD), hd=1 (avec les cartes fines), ciel= et tourne= (HDRI et son cap ; d’office, soleil à l’avant droit), prefixe= (nom des images), loin=1 (modèle de loin),
argile=1 (tout en gris), voile=1 (recompter les faces cachées, à faire avant de livrer ; sinon le dernier compte sert et tout ce qui a bougé est gardé), recuire=1 (recuire la même forme), peindre=0 (reprendre la dernière peinture).
Détails peints et matières ne changent pas la forme : « tout » sans voile=1 ne refait alors que la peinture, le modèle de loin, le paquet et les cartes fines (dix minutes).
Variables d’environnement : ATELIER (dossier de travail), FILS (deux), RES (finesse de cuisson et de peinture, 2048 : la carte de base en est la réduction, la carte fine l’original).
Vues : voir VUES et HUIT, mises à l’échelle de chaque fiche ; aperçus et rendus s’éclairent avec ATELIER/vehicules/src/ (HDRI et sols de Poly Haven, CC0).

Repère : celui du jeu (§ 2) : mètres, x à droite, y en haut, z vers l’arrière (nez vers −z), origine au sol à mi-empattement. Rien d’autre à
retenir : Blender ne sert qu’à cuire et à rendre, la conversion est faite ici. On modèle le côté DROIT, le gauche est son reflet.

Moules et atlas
---------------
Un moule (Maille) a sa place unique dans l’atlas ; posé dix fois, il ne la paie qu’une fois. Tout ce qui se répète (moitié gauche, quatre roues,
crampons, branches de jante, spires) doit donc être posé, ou répété par M.repete(…) et M.symetrie(), jamais redessiné ; M.calque(N) met M à la place
de N quand les faces se correspondent (pneu arrière, plus large, sur pneu avant). L’occlusion se cuit pour la première pose et pour la deuxième (l’autre côté) ; là où
elles diffèrent, la plus claire l’emporte : ce qui n’est posé que d’un côté (silencieux, sélecteur) n’assombrit pas l’autre.
Faces cachées : « voile » ôte celles que personne ne voit ; celles qu’on n’aperçoit que de tout près reviennent dans le paquet, dans la limite du budget, mais empruntent un point de la
carte à leur voisine : elles ferment les soufflets et les bras sans rien coûter à la finesse des autres.
« dens » règle la finesse : 1 = moyenne, 2 = deux fois plus de points par mètre (tableau de bord), 0,4 = dessous.
Les coordonnées de texture sont calculées : mise à plat presque sans étirement (ARAP) des morceaux libres, déroulés exacts des tubes et des tours. Les îles se rangent toutes
seules, jusque dans les creux des grandes (carte pleine aux quatre cinquièmes) ; le jour entre deux îles est MARGE. « M.ao_min » : plancher de l’ombre cuite (0,2 à 0,3 là où
l’on doit voir la mécanique, 0,5 pour ce qui sort d’un étui en bougeant).

Formes
------
    Nappe(G, plis_r, plis_k)       surface tendue passant par un filet de points G[r][k] : r en travers, k en long ; un « pli » est une ligne de caractère
    Galbe(plan, points)            tôle galbée vue de dessus ('xz'), de côté ('zy') ou de face ('xy') : la hauteur passe par des points semés (plaque mince)
    M.nappe(S, er, ek, mat, bords) la Nappe en maillage, bords roulés (rayon r, retour prof), dos facultatif
    M.decoupe(G, contour, trous…)  un contour quelconque, percé ou non, taillé dans un Galbe
    M.tube(pts, r)                 pts = coude(points, rayon) pour un tube cintré, lisse(points) pour un câble ou une durite
    M.jonc(pts, l, h, vers)        demi-rond posé sur une surface (jonc lumineux, passepoil) ; M.anneaux(B) : peau tendue entre des contours successifs (boîtier, coque)
    M.tour(profil)                 pièce tournée autour de z ; M.boite, M.extrude (contour tiré), M.boulon, M.ressort, M.soufflet
    pneu(…), jante(…), disque(…), amortisseur(…), triangle(…), cardan(…), biellette(…)      ensembles tout faits, réglés par la fiche ; E.paire_pneu pose le pneu
                                   sans miroir à gauche (son lettrage resterait à l’envers)
    M.pastille(tôle, repere, l, h, etiquette(…))     étiquette collée sur une tôle, pour un texte qui ne doit pas être retourné par le miroir
Un chanfrein d’un pan suffit : la cuisson « biseau » arrondit en plus toutes les arêtes vives dans la carte de normales, sans un triangle.
L’endroit d’une tôle (normale vers l’extérieur) doit être le côté qui se voit : le jeu dessine les deux faces, mais l’ombre et l’occlusion se calculent
d’après l’endroit. « voile » nomme les moules vus surtout de dos.

De loin
-------
Chaque pose est simplifiée selon la place qu’elle tient à l’écran. « loin= » d’une pose : 0, absente ; un nombre, son poids ; un Maille, un remplaçant. Les rivaux n’ont que ce modèle,
et c’est lui qui projette l’ombre du modèle de près : il doit tenir à cinq mètres. Or tubes, tôles ajourées, doublures, coques minces et petits mécanismes sortent en lambeaux d’une
réduction automatique. Leur donner loin=de_loin(K, M) : K, quelques facettes bâties avec les outils ordinaires (tubes à trois pans, K.facette(contour, normale, matière), nappes à gros
pas, tours à cinq côtés), prend matière par matière la teinte moyenne de M, la pièce de près. Tout faits : pneu_loin, jante_loin, tube_loin, plaques_loin (optique, feu).
« M.menu = True » : les cartes ouvertes ensuite (pieds, pattes, vis) manquent à la réduction ; mieux vaut ôter un détail que le fondre.

Détails (en mètres, dans le repère du moule ; ils se posent sur la surface la plus proche, tout seuls)
------
    M.vis(p, n, r, 'six' | 'btr' | 'croix' | 'agrafe')   M.rainure(pts, larg, prof)   M.nervure(pts, larg, haut)   M.cordon(pts) soudure
    M.couture(pts)   M.motif(repere, larg, haut, f)   M.autocollant(repere, larg, haut, ecrire('700'))   M.peinture = f(Z) pour tout le reste
    lentille(r) : motif d’un projecteur vu de face ; chauffe(Z, d) : inox bleui près de la culasse. Matières : voir matieres_communes() ; « grain » leur donne une
    colonne de la carte commune grain.webp (plastique, cuir, fonte, gomme), répétée tous les 80 mm et ajoutée de près par le jeu : on ne peint donc aucun grain fin

Images livrées (§ 6.5) : u vers la droite, v vers le BAS de l’image ; relief = planche grise de quatre quarts : normale x (sens des u) en haut à
gauche, normale y (sens des v) en haut à droite, occlusion en bas à gauche, rugosité en bas à droite. (valeur − 128) / 127 = composante. <id>-hd.bin : les deux
mêmes cartes, deux fois plus fines, en ASTC (images.py) ; mêmes uv, mêmes canaux (nx, ny, occlusion, rugosité en RVBA). Section « mat » : quel grain porte chaque sommet,
et combien de fois il se répète (coder_grain, lire_grain).
"""
import json, math, os, struct, sys, time, zlib
import numpy as np

RACINE = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
SORTIE = os.path.join(RACINE, 'data', 'quad', 'vehicules')
ATELIER = os.environ.get('ATELIER') or os.path.normpath(os.path.join(RACINE, '..', 'atelier'))          # à côté du dépôt, faute de mieux
FILS = int(os.environ.get('FILS', '2'))
rad = math.radians

# ===================================================================== les fiches (§ 5.2 du cahier, mètres)
# ess : z des essieux ; vx : x des roues ; r, l : rayon et largeur des pneus ; axe : hauteur d’axe au repos ; deb : (compression, détente) ;
# braquage : la butée, en degrés, celle de js/sim/quad-physique.js ; budget : triangles de près et de loin, puis Ko du paquet, de la couleur, du relief
FICHES = {
    'sanglier': dict(nom='Sanglier 700', ess=(-0.650, 0.650), vx=(0.475, 0.465), r=(0.330, 0.330), l=(0.205, 0.255), jante=0.305, axe=(0.318, 0.318),
                     cotes=(2.12, 1.20, 1.22), garde=0.29, deb=((0.14, 0.10), (0.15, 0.10)), assise=(0.0, 0.90, 0.20), mains=(0.36, 1.16, -0.22),
                     pieds=(0.38, 0.40, 0.02), treuil=(0.0, 0.46, -0.98), braquage=36, budget=(29000, 3000, 330, 170, 260)),
    'grillon': dict(nom='Grillon 300', ess=(-0.570, 0.570), vx=(0.400, 0.390), r=(0.280, 0.278), l=(0.180, 0.250), jante=0.254, axe=(0.270, 0.270),
                    cotes=(1.78, 1.02, 1.10), garde=0.21, deb=((0.09, 0.06), (0.10, 0.06)), assise=(0.0, 0.80, 0.18), mains=(0.34, 1.03, -0.20),
                    pieds=(0.34, 0.33, 0.02), treuil=None, braquage=38, budget=(22000, 2600, 290, 150, 230)),
    'sauterelle': dict(nom='Sauterelle 450', ess=(-0.635, 0.635), vx=(0.510, 0.470), r=(0.267, 0.254), l=(0.180, 0.260), jante=0.254, axe=(0.258, 0.245),
                       cotes=(1.85, 1.24, 1.10), garde=0.25, deb=((0.16, 0.09), (0.17, 0.10)), assise=(0.0, 0.81, 0.20), mains=(0.37, 1.05, -0.24),
                       pieds=(0.36, 0.32, 0.04), treuil=None, braquage=36, budget=(22000, 2600, 290, 150, 230)),
    'tarasque': dict(nom='Tarasque 1000', ess=(-1.145, 1.145), vx=(0.695, 0.690), r=(0.381, 0.381), l=(0.250, 0.275), jante=0.356, axe=(0.368, 0.368),
                     cotes=(3.10, 1.66, 1.83), garde=0.36, deb=((0.26, 0.18), (0.28, 0.18)), assise=(0.34, 0.62, 0.22), mains=(-0.34, 0.95, -0.24),
                     pieds=(-0.34, 0.42, -0.68), treuil=(0.0, 0.60, -1.42), braquage=35, budget=(30000, 3000, 380, 190, 280)),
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
        s._fini = s.modele = None; s.menu = False; s.ao_min = 0.0                       # menu = True : les cartes ouvertes ensuite manquent au modèle de loin ; ao_min : plancher de l’ombre cuite

    # ---------------- bas niveau
    def carte(s, mat, dens=1.0, libre=False):
        """libre : mise à plat calculée ; sinon les faces apportent leur patron en mètres"""
        s.cartes.append({'mat': mat, 'dens': dens, 'libre': libre, 'menu': s.menu}); return len(s.cartes) - 1

    def som(s, p):
        s.v.append((float(p[0]), float(p[1]), float(p[2]))); return len(s.v) - 1

    def face(s, idx, c, uv=None, nn=None, use=0.0):
        s.f.append(tuple(int(i) for i in idx)); s.c.append(c); s.uv.append(None if uv is None else [tuple(map(float, q)) for q in uv])
        s.nn.append(None if nn is None else [tuple(map(float, q)) for q in nn]); s.us.append(use); s.src.append(None); s._fini = None

    def facette(s, P, n, mat='acier_noir'):
        """une plaque unie, sans patron : contour convexe de trois ou quatre points, normale. Pour les pièces de loin (voir de_loin)"""
        P = np.asarray(P, float); n = _n(np.asarray(n, float)); P = P if np.cross(P[1] - P[0], P[2] - P[0]) @ n > 0 else P[::-1]; s.face([s.som(p) for p in P], s.carte(mat), [(0, 0), (1e-3, 0), (1e-3, 1e-3), (0, 1e-3)][:len(P)], [n] * len(P)); return s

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
        b = len(s.cartes); s.cartes += [dict(c, menu=s.menu or c.get('menu', False)) for c in o.cartes]; k = s._copie(o, m, b, None); m = np.eye(4) if m is None else m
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
        bords : lettres des bords roulés : a première ligne, z dernière, d première station, f dernière. r : arrondi du bord, ou un dictionnaire par lettre
        ('' : les autres ; 0 : retour franc, pour un joint qui ne se voit pas de face). dos : matière du dessous (referme la coque),
        lache : une ligne sur combien au dos, ou (le long de r, le long de k). inverse : l’endroit de l’autre côté."""
        r0, r1, k0, k1 = fen or (0, S.nr - 1, 0, S.nk - 1); sg = -1.0 if inverse else 1.0; ra = (lambda b: r.get(b, r.get('', 0.0))) if isinstance(r, dict) else (lambda b: r)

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
            if b in 'az': In[i] -= e * ra(b)
            else: In[:, i] -= e * ra(b)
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
            l1, l2, l3 = u(a_, p - n * ra(b), p - n * prof); o2 = o[::-1] if sens else o
            s._ruban(c, l2, l1, o2, sw(NN), 1.0) if ra(b) else None; s._ruban(c, l3, l2 if ra(b) else l1, o2, o2)
            if dos:
                l4, = u(d); s._ruban(c, l4, l3, -o2, -o2)
        if dos:
            cd = s.carte(dos, dens * 0.55, True)
            ir, ik = (np.unique(np.concatenate([np.arange(0, n, l), [n - 1]])) for n, l in zip((nr, nk), lache if isinstance(lache, tuple) else (lache, lache)))
            ids = [[s.som(D[a, b]) for b in ik] for a in ir]
            for a in range(len(ir) - 1):
                for b in range(len(ik) - 1):
                    q = [(a, b), (a + 1, b), (a + 1, b + 1), (a, b + 1)]; q = q[::-1] if inverse else q
                    s.face([ids[u_][v] for u_, v in q], cd, None, [-N[ir[u_], ik[v]] for u_, v in q])
        return s

    def decoupe(s, G, contour, mat, trous=(), pas=0.06, lignes=(), r=0.003, prof=0.010, dos=None, ep=0.004, dens=1.0, bords=True, points=(), axe=False, nus=None, flanc=None):
        """taille un contour (direct, dans le plan du Galbe), percé ou non, dans une tôle galbée. lignes : polylignes que les arêtes doivent suivre
        (plis, bords de creux). r, prof : arrondi du bord et profondeur du retour (prof 0 : bord franc). bords : False, ou True. axe : moitié d’une pièce
        symétrique, sans bord le long de a = 0 (M.symetrie() fait l’autre moitié). nus : f(contour) → points entre lesquels il n’y a pas de bord (un secteur
        qui se répète). flanc : autre matière pour le retour du bord"""
        import bpy                                                                              # mathutils vient avec lui
        from mathutils.geometry import delaunay_2d_cdt
        from mathutils import Vector
        C = [np.asarray(contour, float)] + [np.asarray(t, float) for t in trous]
        if _aire(C[0]) < 0: C[0] = C[0][::-1]
        C[1:] = [t[::-1] if _aire(t) > 0 else t for t in C[1:]]; r_ = r if bords else 0.0; Bi, Od = [], []; nu = lambda c: (np.abs(c[:, 0]) < 1e-5) & axe | (np.asarray(nus(c), bool) if nus else False)
        for c in C:                                                                            # bord rentré de r, mesuré sur la tôle ; un point nu ne glisse que le long de son côté nu
            o = _dehors(c); e = 1e-3; v = nu(c); en = _nn(np.roll(c, -1, 0) - c)
            for i in np.where(v)[0]:
                a, b = v[i - 1], v[(i + 1) % len(c)]; d = en[i] if b else en[i - 1]; f = en[i - 1] if b else en[i]; g = d @ np.array((f[1], -f[0])); o[i] = 0 if a and b or not (a or b) else d / (g if abs(g) > 0.4 else math.copysign(0.4, g or 1))
            k = np.linalg.norm(G.p(c + o * e) - G.p(c), axis=1) / e / np.maximum(np.linalg.norm(o, axis=1), 1e-9); Od.append(o); Bi.append(c - o * (r_ / np.maximum(k, 0.3))[:, None])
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
                OO = np.stack([g0, g1], 1); NN = np.stack([n, np.roll(n, -1, 0)], 1); l1, l2, l3 = G.p(bi), p - n * r, p - n * prof; av = len(s.f); vus = nu(c); sauf = np.where(vus & np.roll(vus, -1))[0]
                cf = car if flanc is None else s.carte(flanc, dens, True)
                if repere_direct: s._ruban(car, l1[::-1], l2[::-1], np.roll(NN[::-1, ::-1], -1, 0), np.roll(OO[::-1, ::-1], -1, 0), 1.0, True) if r_ else None; s._ruban(cf, l2[::-1], l3[::-1], np.roll(OO[::-1, ::-1], -1, 0), np.roll(OO[::-1, ::-1], -1, 0), 0.0, True)
                else: s._ruban(car, l1, l2, NN, OO, 1.0, True) if r_ else None; s._ruban(cf, l2, l3, OO, OO, 0.0, True)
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
        """ressort hélicoïdal autour de z, de 0 à h : rayon moyen r, fil d. Seul le côté du fil qu’on voit existe, en trois facettes à normales rondes ;
        toutes les spires partagent un même patron. plein : spires jointives à chaque bout"""
        m = np.eye(4) if m is None else m; K = int(round(tours * n)); t = np.arange(K + 1) / n; q = np.clip(t, 0, tours); z = np.interp(q, [0, plein, tours - plein, tours], [d * 0.4, d * (0.4 + plein), h - d * (0.4 + plein), h - d * 0.4])
        w = q * 2 * np.pi; ce = np.column_stack([r * np.cos(w), r * np.sin(w), z]); ra = np.column_stack([np.cos(w), np.sin(w), 0 * w]); an = np.array([-126, -42, 42, 126]) * np.pi / 180; ca = s.carte(mat, dens); nm = np.linalg.inv(m[:3, :3]); inv = np.linalg.det(m[:3, :3]) < 0
        up = np.array((0, 0, 1.0)); A = ce[:, None] + (ra[:, None] * np.cos(an)[None, :, None] + up * np.sin(an)[None, :, None]) * d / 2; N = ra[:, None] * np.cos(an)[None, :, None] + up * np.sin(an)[None, :, None]; ids = [[s.som(p) for p in app(m, a)] for a in A]; pas = 2 * math.pi * r / n; per = d / 2 * rad(252) / 3
        for i in range(K):
            for j in range(3):
                f = [ids[i][j], ids[i + 1][j], ids[i + 1][j + 1], ids[i][j + 1]]; uv = [(0, j * per), (pas, j * per), (pas, (j + 1) * per), (0, (j + 1) * per)]; nn = [_n(v @ nm) for v in (N[i, j], N[i + 1, j], N[i + 1, j + 1], N[i, j + 1])]
                s.face(f[::-1] if inv else f, ca, uv[::-1] if inv else uv, nn[::-1] if inv else nn)
        return s

    def jonc(s, pts, l, h, vers, n=3, mat='led', bouts=True, dens=1.0):
        """jonc demi-rond posé sur une surface (guide de lumière, liseré, moulure) : l large, h haut (nombre, ou un par point), le dos ouvert.
        vers : direction du dessus (3), ou une par point ; n : pans en travers. Deux triangles par pan et par segment"""
        P = np.asarray(pts, float); K = len(P); up = np.broadcast_to(np.asarray(vers, float), P.shape); t = _nn(np.vstack([P[1] - P[0], _nn(P[1:-1] - P[:-2]) + _nn(P[2:] - P[1:-1]), P[-1] - P[-2]])); up = _nn(up - t * (up * t).sum(1)[:, None]); x = np.cross(t, up); a = np.linspace(0, np.pi, n + 1); l, h = (np.broadcast_to(np.asarray(q, float), (K,)) for q in (l, h))
        A = P[:, None] + x[:, None] * (np.cos(a)[None] * l[:, None] / 2)[..., None] + up[:, None] * (np.sin(a)[None] * h[:, None])[..., None]; N = _nn(x[:, None] * np.cos(a)[None, :, None] * 0.8 + up[:, None] * (0.25 + np.sin(a))[None, :, None]); c = s.carte(mat, dens); ids = [[s.som(q) for q in r] for r in A]; L = _long(P); w = np.concatenate([[0], np.cumsum(np.hypot(np.diff(np.cos(a)) * l.mean() / 2, np.diff(np.sin(a)) * h.mean()))])
        for i in range(K - 1):
            for j in range(n): s.face((ids[i][j], ids[i + 1][j], ids[i + 1][j + 1], ids[i][j + 1]), c, ((w[j], L[i]), (w[j], L[i + 1]), (w[j + 1], L[i + 1]), (w[j + 1], L[i])), (N[i, j], N[i + 1, j], N[i + 1, j + 1], N[i, j + 1]))
        if bouts:
            for i, sg in ((0, -1), (K - 1, 1)):
                cc = s.carte(mat, dens); o = [(math.cos(q) * l[i] / 2, math.sin(q) * h[i]) for q in a]; r = list(range(n + 1))[::-sg]
                for k in range(1, n): s.face([ids[i][r[0]], ids[i][r[k]], ids[i][r[k + 1]]], cc, [o[r[0]], o[r[k]], o[r[k + 1]]], [t[i] * sg] * 3)
        return s

    def anneaux(s, B, mat='caoutchouc', vif=40, dens=1.0, dedans=False, bouts='', mats=None):
        """peau tendue entre des anneaux fermés de n points, donnés de proche en proche : soufflet biais, gaine, visière. L’endroit regarde dehors, ou dedans.
        vif : angle au-delà duquel un anneau reste en arête ; mats : matière de chaque bande ; bouts : 'd' ou 'f', extrémités fermées"""
        B = np.asarray(B, float); m, n = B.shape[:2]; tg = _nn(np.roll(B, -1, 1) - np.roll(B, 1, 1)); d = _nn(B[1:] - B[:-1]); N = _nn(np.stack([np.cross(tg[i], d[i]) for i in range(m - 1)])); M_ = _nn(np.stack([np.cross(tg[i + 1], d[i]) for i in range(m - 1)])); ax = B.mean(1); sg = np.sign(sum(((B[i] - ax[i]) * (N[i])).sum() for i in range(m - 1))) or 1.0; ec = sum(((B[i] - ax[i]) * N[i]).sum() for i in range(m - 1))
        sg = (1.0 if ec > 0 else -1.0) * (-1 if dedans else 1); N, M_ = N * sg, M_ * sg; c0 = math.cos(rad(vif))
        for i in range(m - 2): k = (M_[i] * N[i + 1]).sum(1) > c0; q = _nn(M_[i] + N[i + 1]); M_[i][k], N[i + 1][k] = q[k], q[k]
        ids = [[s.som(q) for q in r] for r in B]; e = np.linalg.norm(np.roll(B, -1, 1) - B, axis=2).mean(0); u = np.concatenate([[0], np.cumsum(e)]); v = np.concatenate([[0], np.cumsum(np.linalg.norm(B[1:] - B[:-1], axis=2).mean(1))]); av = None
        for i in range(m - 1):
            mk = mats[i] if mats else mat
            if mk != av: c = s.carte(mk, dens); av = mk
            for j in range(n):
                k = (j + 1) % n; f = [ids[i][j], ids[i][k], ids[i + 1][k], ids[i + 1][j]]; w = [(u[j], v[i]), (u[j + 1], v[i]), (u[j + 1], v[i + 1]), (u[j], v[i + 1])]; nn = [N[i, j], N[i, k], M_[i, k], M_[i, j]]; p = np.array([s.v[q] for q in f]); o = np.cross(p[2] - p[0], p[3] - p[1]) @ (nn[0] + nn[1] + nn[2] + nn[3]) > 0; q_ = slice(None, None, 1 if o else -1); s.face(f[q_], c, w[q_], nn[q_])
        for b, i in (('d', 0), ('f', m - 1)):
            if b in bouts:                                                                     # le fond regarde du même côté que la peau qui s’y referme, même au bout d’un creux
                a = _n((np.cross(tg[i], (ax[i] - B[i]) * (1 if b == 'f' else -1)) * sg).sum(0)); x = _n(B[i, 0] - ax[i]); y = np.cross(a, x); c = s.carte((mats[0] if b == 'd' else mats[-1]) if mats else mat, dens); o = [((q - ax[i]) @ x, (q - ax[i]) @ y) for q in B[i]]; r = list(range(n)); r = r if _aire(o) > 0 else r[::-1]
                for k in range(1, n - 1): s.face([ids[i][r[0]], ids[i][r[k]], ids[i][r[k + 1]]], c, [o[r[0]], o[r[k]], o[r[k + 1]]], [a] * 3)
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


def _crampon(D, c, rangs, pt, L, bouts=(True, True)):
    """un crampon : une bande de dessus (rangs) et ses flancs en dépouille. rangs : [(x, rayon, a0, a1, (nx, nr), (xb, rb0, rb1, e))…] : le dessus va de a0 à a1
    (en parts de motif), son pied est en xb, aux rayons rb0 et rb1, élargi de e. L : mètres par motif. bouts : quelles extrémités ont une face.
    Dessus bombé et pied en congé par les normales : pas un triangle de plus."""
    top = [[D.som(pt(x, rr, a)) for a in (a0, a1)] for x, rr, a0, a1, _, _ in rangs]; bas = [[D.som(pt(q[0], q[1 + i], a + (e if i else -e))) for i, a in enumerate((a0, a1))] for _, _, a0, a1, _, q in rangs for e in (q[3],)]
    V = lambda i: np.array(D.v[i]); t = _long(np.array([(x, rr) for x, rr, *_ in rangs])); ray = lambda p: _n(np.array((0, p[1], p[2]))); K = len(rangs)
    def tang(p, sg): q = ray(p); return np.array((0, -q[2], q[1])) * sg                          # sens des angles croissants
    def dessus(k, i): p = V(top[k][i]); nx, nr = rangs[k][4]; return _n(np.array((nx, 0, 0)) + ray(p) * nr + tang(p, 1 if i else -1) * 0.20)
    N = [[dessus(k, i) for i in (0, 1)] for k in range(K)]; U = [[(a * L, t[k]) for a in rangs[k][2:4]] for k in range(K)]
    for k in range(K - 1): D.face([top[k][0], top[k + 1][0], top[k + 1][1], top[k][1]][::-1], c, [U[k][0], U[k + 1][0], U[k + 1][1], U[k][1]][::-1], [N[k][0], N[k + 1][0], N[k + 1][1], N[k][1]][::-1], 0.3)
    def flanc(h, b, ph, pb, uh, ub, sort):                                                      # face de côté : normale franche en haut, couchée vers la carcasse au pied
        if np.linalg.norm(ph[1] - pb[1]) < 1e-6: h, b, ph, pb, uh, ub = h[::-1], b[::-1], ph[::-1], pb[::-1], uh[::-1], ub[::-1]
        seul = np.linalg.norm(ph[0] - pb[0]) < 1e-6; n = np.cross(ph[1] - ph[0], pb[1] - ph[1]); n = _n(n if n @ sort > 0 else -n); nh = [_n(n * 0.96 + ray(p) * 0.10) for p in ph]; nb = [_n(n * 0.55 + ray(p) * 0.80) for p in pb]
        q = [(h[0], uh[0], nh[0]), (h[1], uh[1], nh[1]), (b[1], ub[1], nb[1])] + ([] if seul else [(b[0], ub[0], nb[0])]); p = [V(i) for i, _, _ in q]
        if np.cross(p[1] - p[0], p[2] - p[0]) @ n < 0: q = q[::-1]
        D.face([i for i, _, _ in q], c, [u for _, u, _ in q], [m for _, _, m in q])
    for i, sg in ((0, -1), (1, 1)):
        for k in range(K - 1):
            h, b = [top[k][i], top[k + 1][i]], [bas[k][i], bas[k + 1][i]]; ph, pb = [V(q) for q in h], [V(q) for q in b]; uh = [U[k][i], U[k + 1][i]]; flanc(h, b, ph, pb, uh, [(u[0] + sg * np.linalg.norm(p - q), u[1]) for u, p, q in zip(uh, ph, pb)], tang(ph[0], sg))
    for k, sg, oui in ((0, -1, bouts[0]), (K - 1, 1, bouts[1])):
        if oui: h, b = top[k], bas[k]; ph, pb = [V(q) for q in h], [V(q) for q in b]; flanc(h, b, ph, pb, U[k], [(u[0], u[1] + sg * np.linalg.norm(p - q)) for u, p, q in zip(U[k], ph, pb)], np.array((sg, 0, 0.0)))


SCULPTURE = [('barre', [(-0.15, 0.05, 0.32), (0.42, 0.15, 0.42), (0.86, 0.39, 0.66)]), ('epaule', 0.52, (0.76, 1.02), (0.90, 1.17))]       # tout-terrain à longues barres : celle du Sanglier


def pneu(r, l, jante, lj=None, pas=13, creux=0.019, sculpture=None, texte=('CRAMPON', '26-12  6 PLIS'), dens=1.35, nom='pneu', descente=0.040, talon=True):
    """Pneu tout-terrain à crampons vraiment modelés. r : rayon hors tout, l : largeur hors tout, jante : diamètre, lj : largeur de jante,
    pas : motifs par tour, creux : hauteur des crampons. sculpture : liste de crampons d’un demi-motif ; x : 0 au milieu, 1 au bord, négatif s’il déborde de l’autre
    côté ; a : position dans le motif, 0 à 1 (les a croissants fuient vers l’arrière, vus sur le dessus du pneu), chacun
        ('barre', [(x, a0, a1), …2 à 4 rangs])     longue barre qui suit la couronne
        ('bloc', [(x, a), …4 à 6 points])          pavé
        ('epaule', x0, (a0, a1), (b0, b1))         crampon d’épaule, qui descend de « descente » sur le flanc en s’amincissant ; angles au départ puis au bord
    talon : False, le pneu s’arrête à son cordon, 20 mm au-dessus du siège et 15 mm hors de la jante : le rebord de celle-ci doit monter jusque-là (400 triangles de moins par train).
    L’autre moitié est le reflet, décalé d’un demi-motif : le reflet du pneu entier est donc ce même pneu tourné, et il se pose SANS miroir à gauche (A.paire_pneu),
    pour que son texte se lise. Un demi-motif et un demi-tour de bandeau suffisent dans l’atlas : 1 500 triangles environ pour treize motifs."""
    w, rj, lj = l / 2, jante / 2, lj or l * 0.74; rc = r - creux; H = rc - rj; pa = 2 * math.pi / pas; wc = w * 0.965; kf = min(1.0, H / 0.158); L = r * pa          # kf : flancs bas, épaules ramassées
    prof = np.array([(0, rc), (0.70 * w, rc - 0.006), (0.93 * wc, rc - 0.030 * kf), (wc, rj + 0.62 * H), (0.950 * wc, rj + 0.33 * H), (lj / 2 + 0.0150, rj + 0.0255 * max(kf, 0.8)), (lj / 2 + 0.0055, rj + 0.0120)])
    cou = lambda x: r - 0.011 * (np.abs(x) / w) ** 2.2; dem = pa / 2                               # dessus des crampons : couronne à peine bombée ; carcasse : deux pans par motif
    plat_ = lambda a: math.cos(dem / 2) / math.cos((((a * 2) % 1) - 0.5) * dem)                    # à facettes : le pied des crampons suit ses plats
    fond = lambda x, a: float(np.interp(abs(x), prof[:4, 0], prof[:4, 1])) * plat_(a) - 0.0012; pt = lambda x, rr, a: (x, rr * math.cos(a * pa), rr * math.sin(a * pa))
    sn = lambda a, b: _n((a[1] - b[1], b[0] - a[0])); ns = [sn(p, q) for p, q in zip(prof[:-1], prof[1:])]                                                              # normale (x, rayon) de chaque bande
    no = [np.array((0, 1.0))] + [_n(ns[k] + ns[k + 1]) for k in range(4)] + [_n(ns[4] + (0.25, 0.4))]; tour_n = lambda n, a: _n((n[0], n[1] * math.cos(a * pa), n[1] * math.sin(a * pa)))
    D = Maille(); s_ = _long(prof); ec = 0.0034 / L

    def bande(M, ks, js, dens=1.0):
        c = M.carte('gomme', dens); ids = {}; som_ = lambda j, k: ids.setdefault((j, k), None) or ids.__setitem__((j, k), M.som(pt(*prof[k], j / 2))) or ids[(j, k)]
        rm = prof[ks[0]:ks[-1] + 2, 1].mean() * dem
        for j in js:
            for k in ks:
                f = [(j, k), (j, k + 1), (j + 1, k + 1), (j + 1, k)]; nk = lambda b, a: tour_n((no[b] if b < 6 and not (b == 5 and k == 5) else ns[5]), a / 2); M.face([som_(u, v) for u, v in f][::-1], c, [(u * rm, s_[v]) for u, v in f][::-1], [nk(v, u) for u, v in f][::-1])
        return c
    bande(D, (0, 1, 2), (0, 1)); bande(D, (4, 5) if talon else (4,), (0, 1), 0.85)
    for g in sculpture or SCULPTURE:
        c = D.carte('gomme')
        if g[0] == 'barre':
            R_ = []
            for i, (x, a0, a1) in enumerate(g[1]):
                X = x * w; xb = X + (-0.0036 if i == 0 else 0.0062 if i == len(g[1]) - 1 else 0); R_.append((X, cou(X), a0, a1, (0.55 * (x * abs(x)) + (-0.18 if i == 0 else 0.22 if i == len(g[1]) - 1 else 0), 1.0), (xb, fond(xb, a0 - ec), fond(xb, a1 + ec), ec)))
            _crampon(D, c, R_, pt, L)
        elif g[0] == 'epaule':
            _, x0, (a0, a1), (b0, b1) = g; rb = r - 0.030 - 0.004 * kf; re_ = rb - descente * kf; xe = float(np.interp(re_, prof[[3, 2], 1], prof[[3, 2], 0])) + 0.0006; ra = [(x0 * w, cou(x0 * w)), (0.90 * w, cou(0.90 * w)), (0.998 * w, rb), (xe, re_)]; t = _long(np.array(ra))
            A0, A1 = np.interp(t, [t[0], t[2], t[3]], [a0, b0, b0 + 0.035]), np.interp(t, [t[0], t[2], t[3]], [a1, b1, b1 - 0.035]); pied = [x0 * w - 0.0036, 0.90 * w, 0.955 * wc, xe]; nr = [(0.10, 1.0), (0.42, 0.90), (0.93, 0.36), (0.99, 0.02)]; R_ = []
            for k in range(4): e = ec if k < 3 else 0.0; xb = pied[k]; R_.append((*ra[k], A0[k], A1[k], nr[k], (xb, fond(xb, A0[k] - e), fond(xb, A1[k] + e), e) if k < 3 else (xe, re_, re_, 0.0)))
            _crampon(D, c, R_, pt, L, (True, False))
        else:
            P = [(x * w, a) for x, a in g[1]]; m = np.mean(P, 0); n = len(P); plat = [(a * L, x) for x, a in P]; sens = _aire(plat) > 0; o = _dehors(np.array(plat if sens else plat[::-1])); o = o if sens else o[::-1]; haut = [pt(x, cou(x), a) for x, a in P]; bas = [(x + 0.0034 * o[i][1], a + 0.0034 * o[i][0] / L) for i, (x, a) in enumerate(P)]
            h, b = [D.som(p) for p in haut], [D.som(pt(x, fond(x, a), a)) for x, a in bas]; nn = [_n(np.array(tour_n((0.55 * x / w * abs(x / w), 1), a)) + np.array((o[i][1], -math.sin(a * pa) * o[i][0], math.cos(a * pa) * o[i][0])) * 0.20) for i, (x, a) in enumerate(P)]
            for i in range(1, n - 1): t = [0, i, i + 1]; t = t if sens else t[::-1]; D.face([h[k] for k in t], c, [plat[k] for k in t], [nn[k] for k in t], 0.3)
            for i in range(n):
                j = (i + 1) % n; p = [np.array(D.v[q]) for q in (h[i], h[j], b[j], b[i])]; q = _n(np.cross(p[1] - p[0], p[2] - p[1])); q = q if sens else -q; q = -q if q @ (p[0] - np.array(pt(m[0], cou(m[0]), m[1]))) < 0 else q; ra_ = lambda v: _n((0, v[1], v[2])); nv = [_n(q * 0.96 + ra_(p[0]) * 0.1), _n(q * 0.96 + ra_(p[1]) * 0.1), _n(q * 0.55 + ra_(p[2]) * 0.8), _n(q * 0.55 + ra_(p[3]) * 0.8)]
                f, uv = [h[i], h[j], b[j], b[i]], [plat[i], plat[j], tuple(np.array(plat[j]) + o[j] * creux * 0.9), tuple(np.array(plat[i]) + o[i] * creux * 0.9)]; f, uv, nv = (f[::-1], uv[::-1], nv[::-1]) if sens else (f, uv, nv); D.face(f, c, uv, nv)
    # détails : lamelles des crampons, stries de l’épaule, filets du talon
    for g in sculpture or SCULPTURE:
        if g[0] == 'barre':
            G_ = np.array(g[1]); mi = lambda x, u: float(np.interp(x, G_[:, 0], G_[:, 1] * (1 - u) + G_[:, 2] * u)); x0, x1 = G_[0, 0], G_[-1, 0]; X = np.linspace(x0 + 0.13, x1 - 0.16, 9); D.rainure([pt(x * w, cou(x * w), mi(x, 0.5) + 0.03 * math.sin(k * math.pi / 2)) for k, x in enumerate(X)], 0.0036, 0.0036, 0.6)
        elif g[0] == 'epaule': D.rainure([pt(x * w, cou(x * w), (g[2][0] + g[2][1]) / 2 + (x - g[1]) * (g[3][0] - g[2][0]) / (1 - g[1])) for x in np.linspace(g[1] + 0.07, 0.86, 5)], 0.0036, 0.0036, 0.6)
        else: m = np.mean(g[1], 0); D.rainure([pt(x * w, cou(x * w), m[1] + (x - m[0]) * 0.35) for x in np.linspace(m[0] - 0.15, m[0] + 0.15, 4)], 0.0036, 0.0036, 0.55)
    xs = lambda rr: float(np.interp(rr, prof[::-1, 1], prof[::-1, 0])); ar = np.linspace(-0.2, 1.2, 9)
    D.rainure([pt(xs(q), q, a) for q in (prof[5, 1] + 0.0065,) for a in ar], 0.0035, 0.0014, 0.4)
    for a in np.arange(0.02, 1.0, 1 / 9): D.nervure([pt(xs(q), q, a) for q in np.linspace(prof[3, 1] + 0.003, prof[3, 1] + 0.019, 4)], 0.0040, 0.0012)
    # bandeau du flanc : un demi-tour, son texte ; tourné, jamais retourné
    B = Maille(); bande(B, (3,), range(pas), 1.25); re0, re1 = prof[4, 1], prof[3, 1]; rm = (re0 + re1) / 2; h_ = re1 - re0; T1, T2 = (ecrire(q, 96, 1.25, 0.10, (255, 255, 255), 0.9) for q in texte)
    def flanc(Z):
        rr, an = np.hypot(Z.P[:, 1], Z.P[:, 2]), np.arctan2(Z.P[:, 2], Z.P[:, 1]) % math.pi; Z.h += 0.0012 * (np.exp(-((rr - re0 - 0.0035) / 0.0016) ** 2) + np.exp(-((rr - re1 + 0.0030) / 0.0014) ** 2)); f = 0.0
        for im, ce, hh, dr in ((T1, 0.30, 0.52, 0.0), (T2, 0.72, 0.34, 0.0)):
            H_, L_ = im.shape[:2]; k = h_ * hh / H_; x = ((ce * math.pi - an) * rm / k + L_ / 2 - 0.5).astype(int); y = ((rm + dr + h_ * hh / 2 - rr) / k - 0.5).astype(int); ok = (x >= 0) & (y >= 0) & (x < L_) & (y < H_); f = np.maximum(f, np.where(ok, im[np.clip(y, 0, H_ - 1), np.clip(x, 0, L_ - 1), 3] / 255.0, 0))
        stri = (np.abs((an * rm / 0.0052) % 1 - 0.5) < 0.28) * marche(re0 + 0.008, re0 + 0.010, rr) * marche(re1 - 0.008, re1 - 0.010, rr) * np.minimum(marche(0.545, 0.550, an / math.pi) + marche(0.055, 0.050, an / math.pi), 1) * marche(0.985, 0.980, an / math.pi) * marche(0.005, 0.010, an / math.pi) * (np.abs(an / math.pi - 0.72) > 0.155)
        Z.h += 0.0011 * f + 0.0006 * stri; Z.col += (Z.col * 1.45 - Z.col) * f[:, None]; Z.sale += 0.10 * f
    B.peinture = flanc
    M = Maille(nom, dens); M.repete(D, [R((1, 0, 0), math.degrees(pa) * k) for k in range(pas)] + [R((1, 0, 0), math.degrees(pa) * (k + 0.5)) @ MIROIR for k in range(pas)]); q = R((0, 1, 0), 180); h2 = R((1, 0, 0), 180); M.repete(B, [np.eye(4), h2, q, q @ h2]); return M


def jante(d, l, branches=6, face=0.040, creux=0.014, moyeu=0.050, entraxe=0.0525, ecrous=4, n=36, mats=('alu_usine', 'noir_jante', 'alu_usine'), dens=1.25, nom='jante', large=0.031):
    """Jante coulée à fenêtres : un voile galbé qui remonte jusqu’à la lèvre, percé entre les branches, congés compris. d : diamètre au siège du pneu, l : largeur,
    face : x du voile au bord des fenêtres, creux : retrait au moyeu, moyeu : rayon de la portée, large : largeur d’une branche ; n : pans de la lèvre
    (multiple du nombre de branches) ; mats : (face usinée, flancs et fût, lèvre). Repère local de la roue. 800 triangles environ."""
    r, b = d / 2, l / 2; M = Maille(nom, dens); dessus, noir, levre = mats; th = math.pi / branches; q1, qf = r - 0.0058, r - 0.0215; q0 = moyeu - 0.006; k = n // branches; z1 = b + 0.0022
    M.tour([(r + 0.0155, b - 0.0008), (r + 0.0085, b + 0.0084), (q1, z1)], n, levre, VERS_X, vif=70, rep=branches, bande=True, a0=180 / branches)     # lèvre : son bord passe sous le talon, son dedans a les sommets du voile
    M.tour([(q1 - 0.0008, b * 0.62), (r - 0.0125, -b + 0.016), (r + 0.0115, -b - 0.0070)], 24, noir, VERS_X, vif=50, rep=6, bande=True)                                       # fût
    from scipy.interpolate import PchipInterpolator
    h_ = PchipInterpolator([0, q0, moyeu + 0.022, (moyeu + qf) / 2 + 0.012, qf, (qf + q1) / 2, q1], [face - creux] * 2 + [face - creux * 0.86, face - creux * 0.30, face + 0.003, face + 0.003 + (z1 - face) * 0.40, z1]); G = Galbe('xy', lambda x, y: h_(np.minimum(np.hypot(x, y), q1)))
    pol = lambda q, a: (q * math.cos(a), q * math.sin(a)); qm = moyeu + 0.014; al, am = th - large * 0.46 / qf, th - large * 0.55 / qm                                          # fenêtre centrée sur le secteur ; la branche est à cheval sur deux
    F_ = trace([(*pol(qm + 0.002, -am), 0.0095), (*pol(qf - 0.0015, -al), 0.0145), pol(qf + 0.0016, -al * 0.36), pol(qf + 0.0016, al * 0.36), (*pol(qf - 0.0015, al), 0.0145), (*pol(qm + 0.002, am), 0.0095)], 2)
    ex = [pol(q1, a) for a in np.linspace(-th, th, k + 1)] + [pol(q, th) for q in (qf - 0.010, (qm + qf) / 2 - 0.004)] + [pol(q0, a) for a in np.linspace(th, -th, 3)] + [pol(q, -th) for q in ((qm + qf) / 2 - 0.004, qf - 0.010)]
    B = Maille(); B.decoupe(G, np.array(ex), dessus, trous=[F_], pas=0, r=0.0, prof=0.022, nus=lambda c: np.full(len(c), np.hypot(c[:, 0], c[:, 1]).max() > (qf + q1) / 2), flanc=noir)
    for sg in (-1, 1): B.rainure(G.p(np.array([pol(q, sg * th) for q in np.linspace(qm + 0.004, qf - 0.004, 10)])), 0.0140, 0.0026, 0.62)                                    # gorge peinte au milieu des branches
    M.repete(B, [VERS_X @ R((0, 0, 1), 360 / branches * i) for i in range(branches)])
    f0 = face - creux; M.tour([(moyeu + 0.004, f0 + 0.0002), (0.0300, f0 + 0.0024), (0.0285, f0 + 0.0125), (0.0245, f0 + 0.0150), (0, f0 + 0.0162)], 14, noir, VERS_X, vif=35, mats=[dessus, noir, noir, noir], dens=1.0)
    M.nervure([app(VERS_X, (0.0205 * math.cos(a), 0.0205 * math.sin(a), f0 + 0.0153)) for a in np.linspace(0, 2 * np.pi, 25)[:-1]], 0.0030, 0.0010, True)
    if ecrous:
        e = Maille(); e.tour([(0.0100, 0), (0.0100, 0.0140), (0, 0.0172)], 6, 'zingue', None, vif=15)
        M.repete(e, [VERS_X @ R((0, 0, 1), 360 / ecrous * i + 45) @ T(entraxe, 0, f0 + 0.0005) for i in range(ecrous)])
        for i in range(ecrous): a = rad(360 / ecrous * i + 45); M.details.append(dict(genre='motif', m=VERS_X @ T(entraxe * math.cos(a), entraxe * math.sin(a), f0), larg=0.036, haut=0.036, epais=0.004, f=lambda x, y: dict(h=-0.0016 * (np.hypot(x, y) < 0.0148), col=(26, 26, 28), op=marche(0.0158, 0.0140, np.hypot(x, y)) * 0.9, occ=np.where(np.hypot(x, y) < 0.0150, 0.55, 1.0))))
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


def amortisseur(L, rr=0.0288, fil=0.0112, tours=6.2, corps=0.0192, haut=0.050, bas=0.100, reserve=True, mats=('acier_noir', 'alu', 'ressort', 'chrome'), n=8, zc=0.555, pans=8):
    """Combiné ressort-amortisseur le long de z, de l’attache haute (0) à l’attache basse (L). Rend trois moules : corps, tige, ressort (de 0 à h, à poser
    en z = haut) et h. haut, bas : distance des portées du ressort aux attaches ; rr, fil : rayon moyen et fil du ressort ; zc : fin du corps, en part de L (à fond de compression, il doit rester au-dessus de la butée) ;
    pans : segments par spire. Le corps est fileté sous l’écrou crénelé : le réglage de précharge se voit."""
    noir, alu, coul, chrome = mats; H, B, S_ = Maille('amorto_corps', 0.95), Maille('amorto_tige', 0.9), Maille('ressort', 1.0); oeil = lambda M, z: M.tour([(0.0145, -0.0165), (0.0145, 0.0165)], 8, noir, T(0, 0, z) @ R((1, 0, 0), -90))
    rc = rr + fil * 0.5 + 0.0012; oeil(H, 0); H.tour([(corps * 0.70, 0.010), (corps, 0.022), (corps, haut - 0.0165), (rc, haut - 0.0155), (rc, haut - 0.0010), (corps, haut), (corps, L * zc)], n, alu, None, vif=35, mats=[alu, alu, noir, noir, noir, alu], bande=True)
    yb = rr + 0.0215                                                                            # bonbonne de gaz, sa durite et ses deux colliers
    if reserve: H.tour([(0, haut + 0.004), (0.0155, haut + 0.006), (0.0155, haut + 0.104), (0, haut + 0.108)], 7, alu, T(0, -yb, -0.004), vif=35); H.tube(lisse([(0, -corps * 0.7, 0.020), (0, -(yb - 0.008), haut - 0.030), (0, -yb, haut + 0.002)], 3), 0.0048, 4, 'caoutchouc')
    cer = lambda r, z, n=24: [(r * math.cos(a), r * math.sin(a), z) for a in np.linspace(0, 2 * np.pi, n + 1)[:-1]]
    for k in range(17): H.rainure(cer(corps, haut + 0.004 + k * 0.0050), 0.0024, 0.0010, 0.45, True)                         # filetage
    for k in range(12): a = 2 * math.pi * k / 12; H.rainure([(rc * math.cos(a), rc * math.sin(a), haut - 0.0140), (rc * math.cos(a), rc * math.sin(a), haut - 0.0060)], 0.0050, 0.0024, 0.7)      # crans de l’écrou
    H.rainure(cer(rc, haut - 0.0052), 0.0016, 0.0010, 0.7, True)
    if reserve: m_ = T(0, -yb, -0.004); [H.rainure(app(m_, np.array(cer(0.0155, haut + q))), 0.0026, 0.0012, 0.5, True) for q in (0.016, 0.094)]
    oeil(B, L); B.tour([(0.0062, L * 0.38), (0.0062, L - bas - 0.012), (0.0125, L - bas - 0.010), (rc - 0.001, L - bas), (rc - 0.001, L - bas + 0.0060), (0.0125, L - bas + 0.013), (0.0115, L - 0.010)], n, noir, None, vif=35, mats=[chrome, 'caoutchouc', noir, noir, noir, noir], bande=True)
    B.ao_min = 0.55; h = L - bas - haut; S_.ressort(rr, fil, h, tours, pans, coul, plein=0.85); return H, B, S_, h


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


def matiere(nom, coul, rug=0.5, metal=0.0, livree=0, lueur=0, verre=False, alea=0.05, var=0.05, sale=0.3, usure=None, grain='', f=None):
    """coul : sRGB 0-255. rug, var : rugosité et son amplitude. livree : 1 si la teinte du véhicule multiplie. lueur : 1 phare, 2 feu arrière, 3 écran.
    verre : lot transparent. alea : nuances. sale : prise de poussière. usure : (couleur mise à nu, force) sur les arêtes. grain : l’une des GRAINS, la carte
    commune qui se répète de près (plastique, cuir, fonte, gomme). f(Z) : retouche libre (Z.P, Z.N en repère du moule ; Z.col, Z.rug, Z.h à modifier)."""
    MAT[nom] = dict(coul=lin(np.array(coul, float) / 255), rug=rug, var=var, metal=metal, livree=livree, lueur=lueur, verre=verre, alea=alea, sale=sale, usure=usure, grain=GRAINS.index(grain), f=f)


GRAINS = ('', 'plastique', 'cuir', 'fonte', 'gomme')          # rang d’un grain dans la carte commune grain.webp ; 0 : lisse


def matieres_communes():
    """bases neutres et bien séparées, mesurées sur de vrais engins ; la terre vient après, dans les creux (peindre), puis en jeu (m.salir)"""
    m = matiere
    m('livree', (205, 205, 205), 0.40, livree=1, alea=0.030, var=0.08, sale=0.42, usure=((168, 168, 168), 0.28))          # plastique teinté dans la masse, satiné
    m('noir', (43, 44, 46), 0.64, alea=0.07, var=0.10, sale=0.55, usure=((78, 78, 79), 0.45), grain='plastique')          # plastique noir injecté, grainé
    m('noir_lisse', (22, 22, 24), 0.27, alea=0.05, var=0.08, sale=0.30, usure=((62, 62, 64), 0.35))                        # plastique noir brillant
    m('dessous', (42, 42, 43), 0.80, alea=0.10, var=0.08, sale=0.80, grain='plastique')                                   # envers des coques, passages de roue
    m('gomme', (55, 54, 53), 0.88, alea=0.12, var=0.07, sale=0.72, usure=((72, 71, 70), 0.60), grain='gomme')              # pneu
    m('caoutchouc', (38, 38, 39), 0.72, alea=0.08, var=0.10, sale=0.50)
    m('acier_noir', (35, 36, 38), 0.42, alea=0.06, var=0.10, sale=0.50, usure=((112, 110, 106), 0.55))                    # tube peint époxy
    m('acier', (152, 151, 148), 0.42, 1.0, alea=0.08, var=0.12, sale=0.30)
    m('zingue', (172, 170, 162), 0.40, 1.0, alea=0.06, var=0.10, sale=0.25)
    m('chrome', (205, 206, 208), 0.14, 1.0, alea=0.02, var=0.05, sale=0.10)
    m('alu', (156, 157, 158), 0.50, 0.9, alea=0.06, var=0.10, sale=0.38, grain='fonte')                                   # fonte d’aluminium
    m('alu_usine', (176, 177, 179), 0.37, 1.0, alea=0.04, var=0.09, sale=0.24, usure=((206, 206, 206), 0.3))
    m('noir_jante', (30, 30, 32), 0.42, alea=0.06, var=0.10, sale=0.45)
    m('inox', (176, 170, 160), 0.34, 1.0, alea=0.05, var=0.10, sale=0.20)
    m('moteur', (150, 148, 143), 0.52, 0.75, alea=0.10, var=0.10, sale=0.55, usure=((178, 177, 174), 0.4), grain='fonte')     # carters d’alu brut
    m('ressort', (176, 46, 28), 0.38, alea=0.05, var=0.06, sale=0.35, usure=((120, 112, 108), 0.35))
    m('skai', (30, 30, 32), 0.48, alea=0.06, var=0.08, sale=0.24, usure=((52, 52, 54), 0.40), grain='cuir')
    m('mousse', (22, 22, 23), 0.92, alea=0.08, var=0.04, sale=0.3)
    m('noir_mat', (12, 12, 13), 0.90, alea=0.05, var=0.03, sale=0.2)                                                       # fonds de creux
    m('reflecteur', (212, 214, 217), 0.10, 1.0, alea=0.01, var=0.02, sale=0.02)
    m('led', (236, 240, 244), 0.25, lueur=1, alea=0.0, var=0.0, sale=0.0)
    m('lentille', (150, 155, 160), 0.10, lueur=1, alea=0.0, var=0.0, sale=0.0)                                            # verre d’un projecteur
    m('alu_mat', (140, 140, 140), 0.40, 0.9, alea=0.04, var=0.08, sale=0.22, usure=((190, 190, 190), 0.4))                     # aluminium corroyé, satiné : leviers, pattes
    m('acier_gras', (115, 114, 112), 0.35, 1.0, alea=0.10, var=0.12, sale=0.35)                                          # boule d’attelage, sous sa graisse
    m('feu', (92, 9, 8), 0.16, lueur=2, alea=0.0, var=0.0, sale=0.05)
    m('feu_fond', (74, 10, 9), 0.24, 0.35, alea=0.0, var=0.03, sale=0.05)                                                  # réflecteur du feu
    m('ambre', (196, 88, 14), 0.18, alea=0.0, var=0.0, sale=0.1)                                                           # catadioptre
    m('feu_cata', (138, 16, 13), 0.20, alea=0.0, var=0.0, sale=0.1)                                                        # catadioptre rouge
    m('rouge_mat', (146, 26, 20), 0.55, alea=0.05, var=0.05, sale=0.3)
    m('ecran', (16, 24, 30), 0.36, lueur=3, alea=0.0, var=0.0, sale=0.02)
    m('etiquette', (222, 219, 208), 0.40, alea=0.03, var=0.05, sale=0.35)                                                  # papier plastifié
    m('verre', (210, 216, 220), 0.05, verre=True, alea=0.0, var=0.0, sale=0.04)
    m('verre_rouge', (132, 14, 11), 0.06, verre=True, alea=0.0, var=0.0, sale=0.04)


CARREAU = 0.080                   # côté du carreau de grain, en mètres


COTE_GRAIN = 256                  # points d’un carreau


def carte_grain(sortie=None, n=COTE_GRAIN):
    """la carte de détail commune à tous les engins, vue de près seulement : une ligne de carreaux par grandeur (normale x, normale y, rugosité), une colonne par grain
    (GRAINS, sauf le premier) ; planche grise sans raccord visible. Pentes de ±6 à 10°, rugosité 0,5 au repos → grain.webp"""
    from PIL import Image
    g = np.random.default_rng(23); fx = np.fft.fftfreq(n, CARREAU / n); K = np.hypot(*np.meshgrid(fx, fx)); mm = 1000.0
    def ondes(l0, l1):                                                                          # bruit dont les longueurs d’onde vont de l0 à l1 (mm), sans couture
        h = np.fft.ifft2(np.fft.fft2(g.normal(size=(n, n))) * np.exp(-(np.log(np.maximum(K, 1e-3) * (l0 * l1) ** 0.5 / mm) / math.log(max(l1 / l0, 1.2)) * 1.6) ** 2)).real; return h / h.std()
    def cellules(pas_, k=2):                                                                    # Worley périodique : distance aux deux graines les plus proches
        from scipy.spatial import cKDTree
        m = int(round(CARREAU * mm / pas_)); i, j = np.meshgrid(np.arange(m), np.arange(m)); p = np.stack([i + 0.5 * (j % 2), j], -1).reshape(-1, 2) + g.uniform(-0.38, 0.38, (m * m, 2)); p = (p % m) / m
        q = np.concatenate([p + (a, b) for a in (-1, 0, 1) for b in (-1, 0, 1)]); y, x = np.mgrid[0:n, 0:n]; d, _ = cKDTree(q).query(np.stack([(x + 0.5) / n, (y + 0.5) / n], -1).reshape(-1, 2), k); return (d * CARREAU * mm).reshape(n, n, k)
    c = cellules(2.6); plastique = np.tanh(ondes(1.1, 2.0) * 1.1 + 0.35 * ondes(0.7, 1.0)); cuir = marche(0.10, 0.85, c[..., 1] - c[..., 0]) * (1 + 0.15 * ondes(3, 8)) + 0.18 * ondes(0.7, 1.2); fonte = np.tanh(0.8 * ondes(1.2, 4.0)) + 0.5 * ondes(0.7, 1.2); gomme = 0.8 * ondes(0.7, 1.4) + 0.5 * ondes(3.0, 9.0) - 0.8 * marche(0.22, 0.05, np.abs(ondes(6, 14)))
    im = np.zeros((3 * n, 4 * n), np.uint8); p = CARREAU / n
    for k, (h, deg, r) in enumerate(((plastique, 7.5, 0.16), (cuir, 8.5, 0.20), (fonte, 7.0, 0.20), (gomme, 6.0, 0.14))):
        gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * p), (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * p); a = math.tan(rad(deg)) / math.sqrt((gx * gx + gy * gy).mean()); z = np.sqrt(1 + (gx * gx + gy * gy) * a * a); q = (h - h.mean()) / h.std()
        for j, v in enumerate((-gx * a / z * 127 + 128, -gy * a / z * 127 + 128, 127.5 - np.clip(q, -2, 2) * r * 64)): im[j * n:(j + 1) * n, k * n:(k + 1) * n] = np.clip(np.round(v), 1, 255)
    f = sortie or os.path.join(SORTIE, 'grain.webp'); os.makedirs(os.path.dirname(f), exist_ok=True); best = None
    for q in range(40, 97, 4):
        Image.fromarray(im, 'L').save(f, 'WEBP', quality=q, method=6)
        if os.path.getsize(f) <= 96000: best = q
    Image.fromarray(im, 'L').save(f, 'WEBP', quality=best, method=6); print('%s : %d × %d, qualité %d, %.1f Ko' % (f, im.shape[1], im.shape[0], best, os.path.getsize(f) / 1000)); return f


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

    def paire_pneu(s, M, piece, m=None, loin=None):
        """un pneu à droite, le même à gauche sans miroir (son reflet est lui-même, tourné d’un demi-motif) : le texte des flancs se lit partout"""
        m = np.eye(4) if m is None else m; g = np.array(m, float); g[0, 3] *= -1; s.pose(M, piece.replace('*', 'D'), m, loin); s.pose(M, piece.replace('*', 'G'), g, loin); return M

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
        if r.any(): print('   FACES RETOURNÉES (le paquet sera refusé si elles se voient) :', {ms[i].nom: int((G['moule'][r] == i).sum()) for i in np.unique(G['moule'][r])})
        x = {str(k): sorted({ms[i].nom for i in np.unique(G['moule'][G['mat'] == k])}) for k in np.unique(G['mat']) if k not in MAT}
        if x: print('   MATIÈRES INCONNUES :', x)
        return tot


def _l(v): return [round(float(q), 5) for q in np.asarray(v).ravel()]


# ===================================================================== rangement de l’atlas
W = 1024                          # côté de la carte de base, et unité des coordonnées d’atlas
RES = int(os.environ.get('RES', 2 * W))     # finesse à laquelle tout se cuit et se peint : la haute finesse ; la base en est la réduction. RES=1024 pour un essai rapide
MARGE = 3.0                       # points de la base entre deux îles


def ranger(E, G):
    """donne sa place à chaque île → pl (I×2×3) : patron (m) → pixels de la carte (u à droite, v en bas). Les îles, des plus grandes aux plus petites, se posent chacune au plus bas où
    leur silhouette exacte tient, quatre sens essayés, y compris dans les trous et les creux des autres (corrélation par FFT) ; l’échelle est la plus grande qui loge tout.
    Le rangement de Blender laissait 45 % de la carte vide et deux fois la marge demandée ; ici un quart. Quelques minutes."""
    import cv2
    ma = G['maitre']; uv = G['uv'][ma]; il = G['ile'][ma]; de = np.array([i['dens'] for i in G['iles']]); o = np.argsort(il, kind='stable'); co = np.searchsorted(il[o], np.arange(len(de) + 1)); t0 = time.time(); Q, base = [], []
    for k in range(len(de)):
        if co[k] == co[k + 1]: raise RuntimeError('île sans triangle : %s' % G['iles'][k])
        q = uv[o[co[k]:co[k + 1]]] * (1.0, -1.0) * de[k]; p = q.reshape(-1, 2).astype(np.float32); c = p.mean(0); (_, (w, h), a) = cv2.minAreaRect((p - c) * 1000); a = rad(a + (90 if h > w else 0)); Q.append(q); base.append(a)          # le grand côté à plat
    rot = lambda a: np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]])                       # v ↦ v @ rot : tourne de −a
    aire = np.array([np.abs(_x2(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])).sum() / 2 for q in Q]); dim = np.array([np.ptp((q.reshape(-1, 2)) @ rot(a).T, axis=0) for q, a in zip(Q, base)]); ordre = np.argsort(-(dim.sum(1)))

    def masque(k, s, mg, a):
        q = (Q[k] @ rot(a).T) * s; lo = q.reshape(-1, 2).min(0); pad = int(math.ceil(mg)) + 1; q = q - lo + pad; w, h = np.ceil(q.reshape(-1, 2).max(0)).astype(int) + pad + 1; m = np.zeros((h, w), np.uint8)
        for t in np.round(q * 16).astype(np.int32): cv2.fillConvexPoly(m, t, 1, cv2.LINE_8, 4)
        return m, lo - pad

    def essai(s, n):
        """tout loge-t-il à l’échelle s (pixels de la grille n par mètre à densité 1) ? → [(angle, x, y)] ou None"""
        from scipy.fft import rfft2, irfft2, next_fast_len
        mg = MARGE * n / W; r = int(math.floor(mg)); y, x = np.mgrid[-r:r + 1, -r:r + 1]; ker = (x * x + y * y <= mg * mg + 1e-6).astype(np.uint8); N = n + 2 * r; Nf = next_fast_len(N, True); occ = np.zeros((N, N), np.uint8); F = None; pose = [None] * len(Q)
        for k in ordre:
            meilleur = None
            for i in range(4 if aire[k] * s * s > 40 else 2):
                a = base[k] + i * math.pi / 2; m, lo = masque(k, s, mg, a); d = cv2.dilate(m, ker); h, w = d.shape
                if h > N or w > N: continue
                if F is None: ok = np.ones((N - h + 1, N - w + 1), bool)
                else: ok = irfft2(F * np.conj(rfft2(d.astype(np.float32), (Nf, Nf), workers=FILS)), (Nf, Nf), workers=FILS)[:N - h + 1, :N - w + 1] < 0.5
                li = ok.any(1)
                if not li.any(): continue
                y = int(li.argmax()); x = int(ok[y].argmax()); c = (y + h) + 0.15 * h + x * 1e-4
                if meilleur is None or c < meilleur[0]: meilleur = (c, a, x, y, m, lo)
            if meilleur is None: return None
            _, a, x, y, m, lo = meilleur; occ[y:y + m.shape[0], x:x + m.shape[1]] |= m; F = rfft2(occ.astype(np.float32), (Nf, Nf), workers=FILS); pose[k] = (a, x - r - lo[0], y - r - lo[1])
        return pose
    g = 2; n = W // g; per = dim.sum(1) * 2; h = lambda s: (aire * s * s + per * s * (MARGE + 1.0) / 2).sum() / W / W; a, b = 1.0, 1e5                       # l’échelle où, marges comprises, tout serait plein
    for _ in range(60): c = math.sqrt(a * b); a, b = (c, b) if h(c) < 1 else (a, c)
    haut, bas, trop, q = a, None, 0.97, 0.90
    while trop - (bas or 0) > 0.012 and q > 0.3:                                               # à gros grains d’abord, par moitiés
        if essai(haut * q / g, n) is None: trop = q
        else: bas = q
        q = (bas + trop) / 2 if bas else q - 0.05
    q = (bas or 0.5) + 0.015; pose = None
    while pose is None:
        s = haut * q; pose = essai(s, W); q -= 0.0125
        if q < 0.3: raise RuntimeError('rangement impossible')
    pl = np.zeros((len(Q), 2, 3))
    for k, (a, x, y) in enumerate(pose): z = rot(a) @ np.diag([1.0, -1.0]) * de[k] * s; pl[k, :, :2] = z; pl[k, :, 2] = (x, y)
    px = (aire * s * s).sum(); print('atlas : %d îles, %.2f mm par point pour une densité 1, plein à %.0f %% (%.0f s)' % (len(pl), 1000 / s, px / W / W * 100, time.time() - t0), flush=True); return pl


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
    """positions d’essai : repos ; à fond en compression et en détente, roues droites puis braquées des deux côtés ; braqué au repos des deux côtés ; essieux croisés
    (pont rigide, pièce brasAr : une seule course à l’arrière). Onze en tout : rien ne doit s’y traverser."""
    d, b = E.fiche['deb'], E.fiche['braquage']; k = ('avD', 'avG', 'arD', 'arG'); pont = [0, 1, 2, 2 if 'brasAr' in E.rang else 3]
    f = lambda q, v: dict({c: (v[j] * d[i // 2][0 if v[j] > 0 else 1], (q * b if c[:2] == 'av' else 0)) for i, (c, j) in enumerate(zip(k, pont))}, guidon=q * E.meta.get('demultiplication', 1.0) * b)
    return {'repos': f(0, (0, 0, 0, 0)), 'enfonce': f(0, (1, 1, 1, 1)), 'pendu': f(0, (-1, -1, -1, -1)), 'gauche': f(1, (0.6, -0.4, 0, 0)), 'droite': f(-1, (-0.4, 0.6, 0, 0)), 'croise': f(1, (1, -1, -1, 1)), 'croise2': f(-1, (-1, 1, 1, -1)),
            'enfonceG': f(1, (1, 1, 1, 1)), 'enfonceD': f(-1, (1, 1, 1, 1)), 'penduG': f(1, (-1, -1, -1, -1)), 'penduD': f(-1, (-1, -1, -1, -1))}


def cles_poses(E):
    """(moule, rang de la pose parmi celles de ce moule) pour chaque pose"""
    n = {}; r = []
    for q in E.poses: k = id(q['moule']); r.append((q['moule'], n.get(k, 0))); n[k] = n.get(k, 0) + 1
    return r


def retournees(G, garde=None):
    """triangles dont l’endroit tourne le dos à leurs normales → {moule: nombre}, dans la numérotation des moules"""
    e = np.cross(G['p'][:, 1] - G['p'][:, 0], G['p'][:, 2] - G['p'][:, 0]); r = (e[:, None] * G['n']).sum(2).min(1) < 0; r = r if garde is None else r & garde; return {int(i): int((G['moule'][r] == i).sum()) for i in np.unique(G['moule'][r])}


SEUIL_VU = (30, 200, 0.05)     # points, au total de cent cinquante vues de 1 500 de côté : sous 30, personne ne le verra ; sous 200, la face ne reste que si l’on en voit au moins 5 % de ce qu’elle montrerait à découvert


def _assez_vu(G, c):
    p = G['p']; k = 1500 / np.ptp(p.reshape(-1, 3), 0).max(); a = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / 2 * k * k / 4 * 150; m, s, q = SEUIL_VU; return ((c > m) & ((c > s) | (c > q * a))) | np.array([MAT[t]['verre'] for t in G['mat']])


def _garder(E, G, vu):
    """une face de moule vue dans une seule de ses poses est gardée partout ; sur une roue, qui tourne, un secteur vu garde tous ses semblables"""
    cle = G['moule'].astype(np.int64) * 1000000 + G['face']; u, w = np.unique(cle, return_inverse=True); vu = (np.bincount(w, vu) > 0)[w]; ut = np.zeros(int(G['patron'].max()) + 1, bool); ut[G['patron'][vu]] = True
    return vu | (np.array([q['nom'].startswith('roue_') for q in E.pieces])[G['os']] & ut[G['patron']])


def _boucher_trous(E, G, vues=72, part=0.98, l=960, h=640):
    """de loin, une face à peine vue ne manque à personne ; de tout près (un demi-mètre à deux mètres de la machine, trains dans toutes leurs positions), elle laisse un trou
    aux bords déchirés dans un soufflet ou un bras. On compte donc, vues de près et dans les vues de contrôle (qui comptent triple), les points où une face retirée passe devant tout ce qui reste, six millimètres au moins (moins que
    cela, elle ne fait qu’affleurer), et l’on remet les plus gênantes, jusqu’à boucher « part » de ces trous ou jusqu’au budget. Remises, elles n’ont pas de place à elles sur la carte
    (_remplir) → (T, bool)"""
    t0 = time.time(); vu = G['vu']; T = len(vu); r = np.random.default_rng(3); et = etats(E); no = ['repos'] * 4 + [k for k in et if k != 'repos']; su = [(no[i % len(no)], None) for i in range(vues)] + [('repos', v) for v in VUES] + list(COURSES); j = np.where(np.array([not MAT[k]['verre'] for k in G['mat']]))[0]; c = np.zeros(T, np.int64); a, b = G['p'].reshape(-1, 3).min(0), G['p'].reshape(-1, 3).max(0); m, d_ = (a + b) / 2, (b - a) / 2
    for nom, v in su:
        X = poser(E.pieces, dict(et[nom], angle=r.uniform(0, 360) if v is None else 0), E.meta.get('cinematique')); p, _ = poser_points(G['p'][j], G['n'][j], G['os'][j], [X[q['nom']] for q in E.pieces])
        t, e = r.uniform(0, 2 * np.pi), r.choice((0.5, 0.75, 1.1, 1.8)); o = np.array([m[0] + math.sin(t) * (d_[0] + e), r.choice((0.25, 0.5, 0.8, 1.2, 1.8, 2.2)), m[2] + math.cos(t) * (d_[2] + e)]); ci = m + d_ * r.uniform((-0.5, -0.5, -0.7), (0.5, 0.2, 0.7)); fo = 50
        if v is not None: o, ci, fo = cadrage(v, E.fiche); o, ci = np.array(o, float), np.array(ci, float)
        f = _n(ci - o); x = _n(np.cross(f, (0, 1.0, 0))); y = np.cross(x, f); k = l / 2 / math.tan(rad(fo) / 2); q = p - o; z = q @ f; w = np.where(np.abs(z) < 1e-4, 1e-4, z)
        s = np.stack([l / 2 + k * (q @ x) / w, h / 2 - k * (q @ y) / w], -1); g = vu[j]; Ta, _, Da = _tampon(s[g], z[g], l, h); Tr, _, Dr = _tampon(s[~g], z[~g], l, h); u = (Tr >= 0) & (Dr < np.where(Ta >= 0, Da, 1e9) - 0.006); c += np.bincount(j[~g][Tr[u]], minlength=T) * (1 if v is None else 3)
    roue = np.array([q['nom'].startswith('roue_') for q in E.pieces])[G['os']]; u, w = np.unique(np.where(roue, G['patron'], -1 - G['moule'].astype(np.int64) * 1000000 - G['face']), return_inverse=True); s, nb = np.bincount(w, c), np.bincount(w, ~vu); o = np.argsort(-s); cs = np.cumsum(s[o]); place = E.fiche.get('budget', (28000,))[0] - int(vu.sum())
    n = min(int(np.searchsorted(cs, part * cs[-1])) + 1, int(np.searchsorted(np.cumsum(nb[o]), max(place, 0), 'right')), int((s > 0).sum())) if cs[-1] else 0; ok = np.zeros(len(u), bool); ok[o[:n]] = True; r = ok[w] & ~vu
    print('trous vus de tout près : %d triangles remis, qui en bouchent %.0f %% (%.0f s)' % (r.sum(), 100 * (cs[n - 1] / cs[-1] if n else 1), time.time() - t0)); return r


def _remplir(E, G):
    """les faces de remplissage, prêtes à être soudées : chaque groupe de voisines prend la teinte d’un point de la face gardée la plus proche (même pose, même matière si possible),
    sur un point et demi de large pour que l’affichage y trouve encore un sens"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    from scipy.spatial import cKDTree
    b = np.where(G['bouche'])[0]
    if not len(b): return None
    ms = E.moules(); il = np.zeros(len(b), np.int64)
    for k in np.unique(G['moule'][b]): q = G['moule'][b] == k; il[q] = ms[k].fini()['ile'][G['face'][b[q]]]
    k = np.column_stack([np.repeat(G['pose'][b], 3), np.repeat(il, 3), np.round(G['uv'][b].reshape(-1, 2) * 1e6)]).astype(np.int64); u, w = np.unique(k, axis=0, return_inverse=True); n = len(b); _, co = connected_components(coo_matrix((np.ones(3 * n), (np.repeat(np.arange(n), 3), w.reshape(-1) + n)), (n + len(u),) * 2), False); co = np.unique(co[:n], return_inverse=True)[1]
    px, ce, vu = np.zeros((n, 3, 2)), G['p'].mean(1), np.where(G['vu'])[0]; arbre = {}
    for c in range(co.max() + 1):
        t = np.where(co == c)[0]; f = b[t]; po, ma = G['pose'][f[0]], G['mat'][f[0]]
        for cle, q in (((po, ma), lambda: vu[(G['pose'][vu] == po) & (G['mat'][vu] == ma)]), ((-1, ma), lambda: vu[G['mat'][vu] == ma]), ((-1, ''), lambda: vu)):
            if cle not in arbre: i = q(); arbre[cle] = (i, cKDTree(ce[i]) if len(i) else None)
            if arbre[cle][1] is not None: break
        i, a = arbre[cle]; o = G['px'][i[a.query(ce[f].mean(0))[1]]].mean(0); q = G['uv'][f]; m = q.reshape(-1, 2); m0 = (m.min(0) + m.max(0)) / 2; px[t] = o + (q - m0) * 1.5 * (W / 1024) / max(np.ptp(m, 0).max(), 1e-6)
    return dict(p=G['p'][b], n=G['n'][b], px=px, os=G['os'][b], mat=G['mat'][b], grain=np.zeros(n, np.int64))


def voiler(E, G=None, dirs=36, n=1500, vite=False):
    """compte, sous une centaine d’angles et dans toutes les positions des trains, les points où chaque triangle se voit (de dos aussi, au repos) → G['vu'] (T, bool), les faces gardées, et
    G['bouche'] (T, bool), celles qu’on remet sans leur donner de place sur la carte (_boucher_trous) ;
    un triangle de moule est gardé dès qu’une seule de ses poses se voit. Mis en réserve dans ATELIER, refait si la forme a changé (cinq minutes) ;
    vite : on reprend le dernier compte pour les moules dont aucun triangle n’a bougé de deux centimètres, et tout le reste est gardé"""
    G = G or E.monter(); f = os.path.join(E.dossier, 'voile.npz'); sig = signature(G); ce = G['p'].mean(1).astype(np.float32); os.makedirs(E.dossier, exist_ok=True)
    if os.path.exists(f):
        z = np.load(f)
        if str(z['sig']) == sig:
            G['vu'] = z['vu']; G['bouche'] = z['bouche'] if 'bouche' in z.files else _boucher_trous(E, G)
            if 'bouche' not in z.files: np.savez_compressed(f, **{k: z[k] for k in z.files}, bouche=G['bouche'])
            return G
        if vite and 'ce' in z.files:
            an = {}; [an.setdefault(k, []).append(i) for i, k in enumerate(z['noms'])]; c = np.full(len(G['p']), 400, np.int64); no = np.array(['%s/%d/%d' % (M.nom, k, len(M.fini()['p'])) for M, k in cles_poses(E)]); de = np.concatenate([[0], np.cumsum(z['nb'])]); ici = np.concatenate([[0], np.cumsum([int(q.split('/')[2]) for q in no])])
            for i, k in enumerate(no):
                if k in an: a = slice(de[an[k][0]], de[an[k][0] + 1]); b = slice(ici[i], ici[i + 1]); c[b] = z['compte'][a] if np.abs(z['ce'][a] - ce[b]).max() < 0.02 else 400
            G['vu'] = _garder(E, G, _assez_vu(G, c)); G['bouche'] = ~G['vu'] & (c > 5); G['compte'] = c; print('faces cachées (compte précédent) : %d gardées sur %d' % (G['vu'].sum(), len(c))); return G
    t0 = time.time(); c = np.zeros(len(G['p']), np.int64); ve = np.array([MAT[k]['verre'] for k in G['mat']]); i = np.arange(dirs) + 0.5; h = 1 - 2 * i / dirs; a = np.pi * (1 + 5 ** 0.5) * i; D = np.stack([np.sqrt(1 - h * h) * np.cos(a), h, np.sqrt(1 - h * h) * np.sin(a)], 1); et = etats(E); dos, face = np.zeros((2, len(E.moules())), np.int64)
    for ne, (nom, e) in enumerate(et.items()):
        for nd, d in enumerate(D if nom == 'repos' else D[ne::3]):
            X = poser(E.pieces, dict(e, angle=(nd * 137.5) % 360), E.meta.get('cinematique')); p, _ = poser_points(G['p'], G['n'], G['os'], [X[q['nom']] for q in E.pieces]); g = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])            # les roues tournent d’une vue à l’autre
            x = _n(np.cross((0, 1.0, 0) if abs(d[1]) < 0.95 else (0, 0, 1.0), d)); y = np.cross(d, x); q = np.stack([p @ x, p @ y], -1); lo = q.reshape(-1, 2).min(0); k = n / (q.reshape(-1, 2).max(0) - lo).max(); j = np.where(((g @ d > 0) | (nom == 'repos')) & ~ve)[0]                       # au repos, l’envers compte aussi : le jeu dessine les deux faces
            T_, _, _ = _tampon((q[j] - lo) * k, 10 - (p[j] @ d), n, n, False); T_ = j[T_[T_ >= 0]]; c += np.bincount(T_, minlength=len(c))
            if nom == 'repos': s = g[T_] @ d > 0; face += np.bincount(G['moule'][T_[s]], minlength=len(face)); dos += np.bincount(G['moule'][T_[~s]], minlength=len(dos))
    vu = _garder(E, G, _assez_vu(G, c)); G['vu'] = vu; G['bouche'] = _boucher_trous(E, G); no = ['%s/%d/%d' % (M.nom, k, len(M.fini()['p'])) for M, k in cles_poses(E)]; np.savez_compressed(f, vu=vu, bouche=G['bouche'], sig=sig, compte=c, ce=ce, noms=np.array(no), nb=np.array([int(q.split('/')[2]) for q in no]))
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
def _deterrer(im, ile, faux):
    """les points « faux » prennent, de proche en proche, la moyenne de leurs voisins justes de la même île"""
    im, bon, H = im.copy(), ~faux & (ile >= 0), len(im); r = np.argwhere(faux); vo = [(a, b) for a in (-1, 0, 1) for b in (-1, 0, 1) if a or b]
    while len(r):
        s, n = np.zeros(len(r), np.float32), np.zeros(len(r), np.float32); i = ile[r[:, 0], r[:, 1]]
        for a, b in vo: y, x = np.clip(r[:, 0] + a, 0, H - 1), np.clip(r[:, 1] + b, 0, H - 1); q = bon[y, x] & (ile[y, x] == i); s += np.where(q, im[y, x], 0); n += q
        q = n > 0
        if not q.any(): break
        im[r[q, 0], r[q, 1]] = s[q] / n[q]; bon[r[q, 0], r[q, 1]] = True; r = r[~q]
    return im


def cuire(E, G, ech=None, res=None, force=False):
    """occlusion (caisse sans les roues, trains avec tout, chaque modèle de roue seul) et normales aux arêtes arrondies, en repère du véhicule, à la finesse RES → cuisson.npz.
    Une pièce symétrique ne garde que l’ombre commune à ses deux côtés (sinon le silencieux, à droite, noircirait aussi la gauche) ; un point enfoui dans une autre pièce
    prend la valeur de ses voisins : pas de tirets noirs au pied des raccords. Rayon des arêtes : M.biseau (m), sinon 2,2 mm ; jamais moins d’un point et demi, sans quoi la
    cuisson n’est que du bruit. ech : rayons par point, 48 d’office ; sans lui, la cuisson de la même forme ressert, quelle que soit sa finesse"""
    f = os.path.join(E.dossier, 'cuisson.npz'); res = res or RES; base = G['sig'] + '/%d/' % res
    if os.path.exists(f) and not force:
        z = np.load(f); a = str(z['sig'])
        if a.startswith(base) and a.endswith('/2') and (ech is None or a == '%s%d/2' % (base, ech)): return {k: z[k] for k in z.files}
    ech = ech or 48; sig = '%s%d/2' % (base, ech)
    noms = np.array([q['nom'] for q in E.pieces])[G['os']]; roue = np.char.startswith(noms, 'roue_'); fixe = np.isin(noms, ['caisse', 'guidon', 'volant', 'treuil']); ve = np.array([MAT[k]['verre'] for k in G['mat']]); col = G['mat'] == 'etiquette'; roues = [q for q in dict.fromkeys(noms[roue]) if (G['cuit'] & (noms == q)).any()]; une = np.isin(noms, roues); 
    ray = np.array([getattr(m, 'biseau', None) or (0.0032 if m.nom.startswith('pneu') else 0.0022) for m in E.moules()])[G['moule']]; ray = np.clip(1.6 / (G['ech'][G['ile']] * res / W + 1e-9), ray, 0.006); ao, bi, t0 = np.zeros((res, res), np.float32), np.zeros((res, res, 3), np.float32), time.time()
    pa, ex = G['patron'], np.full(int(G['patron'].max()) + 1, -1); mc = np.full(len(ex), -1); mc[pa[G['cuit']]] = G['moule'][G['cuit']]; j = np.where(~G['cuit'] & (~roue | (G['moule'] != mc[pa])))[0]; k, i = np.unique(pa[j], return_index=True); ut = np.zeros(len(ex), bool); ut[pa[G['cuit']]] = True; ex[k[ut[k]]] = j[i[ut[k]]]; autre = np.zeros(len(pa), bool); autre[ex[ex >= 0]] = True      # le deuxième exemplaire de chaque patron : l’autre côté, ou le pneu arrière (calque de l’avant)

    def un(lot, cible, dist, genre, n):
        bpy = blender(n); lot = lot & ~ve & ~col; u = np.where(cible[lot][:, None, None], G['px'][lot] / W, 3.0 + G['px'][lot] / W); m, N, L = noeuds(bpy, 'c'); out, b = N.new('ShaderNodeOutputMaterial'), N.new('ShaderNodeBsdfDiffuse'); L.new(b.outputs[0], out.inputs[0])
        if genre == 'NORMAL': bv, at = N.new('ShaderNodeBevel'), N.new('ShaderNodeAttribute'); bv.samples = 16; at.attribute_name = 'rayon'; L.new(at.outputs['Fac'], bv.inputs['Radius']); L.new(bv.outputs[0], b.inputs['Normal'])
        im = bpy.data.images.new('r', res, res, alpha=False, float_buffer=True, is_data=True); t = N.new('ShaderNodeTexImage'); t.image = im; N.active = t; o = maillage(bpy, 'o', G['p'][lot], G['n'][lot], u, [m], attr={'rayon': ray[lot]}); w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.light_settings.distance = dist
        bpy.context.view_layer.objects.active = o; o.select_set(True); s = bpy.context.scene; s.cycles.samples = n; s.cycles.use_adaptive_sampling = False; s.render.bake.margin = 0; s.render.bake.use_clear = True; k = dict(normal_space='OBJECT', normal_r='POS_X', normal_g='POS_Y', normal_b='POS_Z') if genre == 'NORMAL' else {}
        bpy.ops.object.bake(type=genre, margin=0, use_clear=True, **k); r = np.empty(res * res * 4, np.float32); im.pixels.foreach_get(r); return r.reshape(res, res, 4)[::-1, :, :3]
    T_, _, _ = _tampon(G['px'][np.where(G['cuit'])[0]] * (res / W), np.ones((int(G['cuit'].sum()), 3)), res, res, False); qui = np.where(T_ >= 0, np.where(G['cuit'])[0][T_], -1).reshape(res, res)
    for nom, lot, cible, dist in [('caisse', ~roue, fixe, 0.45), ('trains', np.ones(len(roue), bool), ~fixe & ~roue, 0.22)] + [(q, noms == q, noms == q, 0.13) for q in roues]:      # une roue par modèle de pneu ou de jante
        r = un(lot, cible & G['cuit'], dist, 'AO', ech)[..., 0]; m = (qui >= 0) & cible[qui]
        ici = np.zeros(len(ex), bool); ici[pa[cible & G['cuit']]] = True; au = autre & ici[pa]
        if au.any(): s = un(np.isin(noms, noms[au]) if roue[au].any() else lot, au, dist, 'AO', ech)[..., 0]; d = np.abs(s - r); r = np.where(ex[pa[qui]] >= 0, (r + s + d * marche(0.10, 0.30, d)) / 2, r)          # semblables : la moyenne ; différents : le plus clair
        ao[m] = r[m]; print('   occlusion %-8s %.0f s, moyenne %.2f' % (nom, time.time() - t0, r[m].mean()), flush=True)
    ao = _deterrer(ao, np.where(qui >= 0, G['ile'][qui], -1), (ao < 0.045) & (qui >= 0) & ~ve[qui]); r = un(~roue | une, G['cuit'], 1.0, 'NORMAL', max(16, ech * 3 // 4)) * 2 - 1; bi = np.stack([r[..., 0], r[..., 2], -r[..., 1]], -1); print('   arêtes %.0f s' % (time.time() - t0), flush=True); m = (qui >= 0) & col[qui]; ao[m] = 0.94; bi[m] = _nn(G['n'][qui[m]].mean(1))       # étiquettes : ni ombre portée, ni ombre reçue
    z = dict(ao=ao, biseau=bi.astype(np.float16), sig=sig); np.savez_compressed(f, **z); return z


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


POUSSIERE = lin(np.array((140, 126, 106)) / 255.0)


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
        ext = {'six': 1.45, 'btr': 1.0, 'croix': 1.0, 'agrafe': 1.0}[t] * r; f = 1 - lis(ext - b * 0.5, ext + b * 0.5, rho); an = np.exp(-np.clip(rho - ext, 0, None) / (0.30 * r)) * (1 - f); Z.occ[k] *= 1 - (0.40 if t == 'agrafe' else 0.55) * an; Z.sale[k] += 0.45 * an
        co = lin(np.array(co if co is not None else {'six': (146, 143, 134), 'btr': (58, 58, 60), 'croix': (44, 44, 46), 'agrafe': (50, 50, 52)}[t]) / 255.0); Z.col[k] += (co - Z.col[k]) * f[:, None]; Z.rug[k] += ({'six': 0.40, 'btr': 0.38, 'croix': 0.45, 'agrafe': 0.40}[t] - Z.rug[k]) * f
        if t == 'six': g_ = 1 - lis(r - b, r + b * 0.4, hx(x, y)); Z.h[k] += r * 0.13 * f + r * 0.62 * g_; Z.col[k] *= (1 - 0.35 * np.clip(f - g_, 0, 1) * (rho < 1.2 * r))[:, None]
        elif t == 'btr': g_ = 1 - lis(r * 0.44, r * 0.60, hx(x, y)); Z.h[k] += r * 0.42 * lis(0, 0.5, (ext - rho) / r) - r * 0.45 * g_; Z.col[k] *= (1 - 0.88 * g_)[:, None]; Z.occ[k] *= 1 - 0.6 * g_
        elif t == 'croix': g_ = np.maximum((np.abs(x) < 0.16 * r + pas * 0.3) & (np.abs(y) < 0.62 * r), (np.abs(y) < 0.16 * r + pas * 0.3) & (np.abs(x) < 0.62 * r)) * 1.0; Z.h[k] += r * 0.30 * np.sqrt(np.clip(1 - (rho / ext) ** 2, 0, 1)) - r * 0.25 * g_; Z.col[k] *= (1 - 0.8 * g_)[:, None]
        else: g_ = np.exp(-((rho - 0.52 * r) / (0.10 * r + pas * 0.25)) ** 2); Z.h[k] += r * 0.22 * lis(0, 0.30, (ext - rho) / r) + r * 0.09 * np.clip(1 - (rho / ext) ** 2, 0, 1) - r * 0.09 * g_; Z.col[k] *= (1 - 0.5 * g_)[:, None]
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


def repeindre(E):
    """la dernière peinture, telle qu’elle a été mise en réserve → (base, haute finesse)"""
    z = np.load(os.path.join(E.dossier, 'peinture.npz')); return tuple({k: z[k + s].astype(np.float32) / 255 if k in ('col', 'occ', 'rug') else (z[k + s].astype(np.float32) - 128) / 127 for k in ('col', 'nx', 'ny', 'occ', 'rug')} for s in ('', 'H'))


def peindre(E, G, cu, sur=2):
    """couleur, normales, occlusion et rugosité des patrons, peintes « sur » fois plus fin que RES, moule par moule → (base à la taille W, haute finesse à la taille RES),
    chacune dict(col sRGB, nx, ny, occ, rug, plein)"""
    import cv2
    t0 = time.time(); n = RES * sur; ic = np.where(G['cuit'])[0]; T_, B, _ = _tampon(G['px'][ic] * (n / W), np.ones((len(ic), 3)), n, n, False); idx = np.where(T_ >= 0)[0]; tr = ic[T_[idx]]; bc = B[idx].astype(np.float32); del T_, B; o = np.argsort(G['moule'][tr], kind='stable'); idx, tr, bc = idx[o].astype(np.int32), tr[o].astype(np.int32), bc[o]; mo = G['moule'][tr]
    ao = _boucher(cu['ao'].astype(np.float32), cu['ao'] > 0); q = RES // W; ao = cv2.bilateralFilter(cv2.bilateralFilter(ao, 3 + 2 * q, 0.12, 1.1 * q), 3 + 2 * q, 0.07, 1.1 * q); bi = cu['biseau'].astype(np.float32); bi = _boucher(bi, np.abs(np.linalg.norm(bi, axis=2) - 1) < 0.25); bi = _nn(cv2.bilateralFilter(bi, 5, 0.22, 1.2)).astype(np.float32)
    A = {k: np.zeros((RES, RES) + f, np.float32) for k, f in (('p', ()), ('col', (3,)), ('no', (3,)), ('rug', ()), ('occ', ()))}; print('   %d points, %.0f %% de la carte, préparés en %.0f s' % (len(idx), 100 * len(idx) / n / n, time.time() - t0), flush=True)
    co = np.searchsorted(mo, np.arange(len(E.moules()) + 1)); a = 0
    while a < len(co) - 1:                                                                     # par paquets de moules, pour tenir en mémoire
        b = a + 1
        while b < len(co) - 1 and co[b + 1] - co[a] < 2400000: b += 1
        if co[b] > co[a]: _peindre_lot(E, G, range(a, b), idx[co[a]:co[b]], tr[co[a]:co[b]], bc[co[a]:co[b]], ao, bi, n, A)
        a = b
    r = [_carte(A, W), _carte(A, RES)]
    np.savez_compressed(os.path.join(E.dossier, 'peinture.npz'), **{k + s: (v * 255 + 0.5).astype(np.uint8) if k in ('col', 'occ', 'rug') else np.round(v * 127 + 128).astype(np.uint8) if k in ('nx', 'ny') else v for q, s in zip(r, ('', 'H')) for k, v in q.items()}, sig=G['sig'])
    cv2.imwrite(os.path.join(E.dossier, 'couleur.png'), (r[0]['col'][..., ::-1] * 255 + 0.5).astype(np.uint8)); cv2.imwrite(os.path.join(E.dossier, 'relief.png'), planche_relief(r[0])); print('   peint en %.0f s' % (time.time() - t0), flush=True); return r


def _peindre_lot(E, G, moules, idx, tr, bc, ao, bi, n, A):
    """les points de quelques moules (idx : place sur la grille n × n, tr : triangle, bc : coordonnées barycentriques) : matière, détails, usure, terre, relief → sommes A"""
    import cv2
    u, v = bc[:, :1], bc[:, 1:]; bar = lambda X: X[tr, 0].astype(np.float32) * (1 - u - v) + X[tr, 1].astype(np.float32) * u + X[tr, 2].astype(np.float32) * v; Pv, Nv = bar(G['p']), _nn(bar(G['n'])).astype(np.float32); ms = E.moules(); mo = G['moule'][tr]; mats = sorted(set(G['mat'][tr])); qm = np.zeros(len(G['mat']), np.int32)
    for k, q in enumerate(mats): qm[G['mat'] == q] = k
    qm = qm[tr]; yy, xx = idx // n, idx % n; Z = Zone(); N_ = len(idx); Z.occ = np.ones(N_, np.float32); Z.ao = _lire(ao, xx, yy, n).astype(np.float32); bn = _nn(_lire(bi, xx, yy, n)).astype(np.float32); arete = 1 - np.clip((bn * Nv).sum(1), 0, 1); w = (marche(0.0006, 0.0030, arete) * (arete < 0.5))[:, None].astype(np.float32); bn = _nn(Nv + (bn - Nv) * w).astype(np.float32); arete = np.where(arete > 0.5, 0, arete)          # pas de biseau là où la forme est déjà lisse : ce ne serait que du bruit
    libre = np.array([q['nom'] != 'caisse' and not q['nom'].startswith('roue_') and q['nom'] != 'guidon' for q in E.pieces])[G['os']][tr]; Z.ao = 0.07 + 0.93 * Z.ao; Z.ao[libre] = 0.32 + 0.68 * Z.ao[libre]          # le jour renvoyé par le sol et les tôles ; les trains bougent : leur ombre du repos ne vaut qu’en partie ailleurs
    for k in moules:
        m_ = ms[k].ao_min
        if m_: q = mo == k; Z.ao[q] = m_ + (1 - m_) * Z.ao[q]                                  # M.ao_min : pièces qui sortent d’une autre en bougeant, creux où l’on doit voir la mécanique
    C = np.array([MAT[k]['coul'] for k in mats], np.float32); get = lambda c: np.array([MAT[k][c] for k in mats], np.float32)[qm]; b1, b2 = fbm(Pv, 5.0, 3, 3), fbm(Pv, 38.0, 3, 11); Z.col = C[qm] * (1 + get('alea') * ((b1 - 0.5) * 2.6 + (b2 - 0.5) * 1.8))[:, None].astype(np.float32); Z.rug = (get('rug') + get('var') * ((b1 - 0.5) * 1.2 + (b2 - 0.5) * 1.6)).astype(np.float32); Z.h, Z.sale = np.zeros((2, N_), np.float32); ec = (G['ech'][G['ile'][tr]] * (n / W)).astype(np.float32)
    for k in moules:                                                                           # détails, moule par moule
        a, b = np.searchsorted(mo, [k, k + 1]); M = ms[k]
        if a == b: continue
        f = M.fini(); fa = G['face'][tr[a:b]]; z = Zone(); s_ = slice(a, b); im = np.linalg.inv(E.poses[int(G['pose'][tr[a]])]['m']); z.Pv, z.Nv, z.P, z.N = Pv[s_], Nv[s_], app(im, Pv[s_]), appn(im, Nv[s_]); z.col, z.rug, z.h, z.occ, z.sale, z.ao = Z.col[s_], Z.rug[s_], Z.h[s_], Z.occ[s_], Z.sale[s_], Z.ao[s_]; z.carte = f['carte'][fa]; pas = 1 / float(np.median(ec[s_]))
        for i, q in enumerate(mats):
            if MAT[q]['f'] is not None:
                w = np.where(qm[s_] == i)[0]
                if len(w): y = Zone(); [setattr(y, c, getattr(z, c)[w]) for c in ('P', 'N', 'Pv', 'Nv', 'col', 'rug', 'h', 'occ', 'sale', 'carte', 'ao')]; MAT[q]['f'](y); [getattr(z, c).__setitem__(w, getattr(y, c)) for c in ('col', 'rug', 'h', 'occ', 'sale')]
        for d in M.details: _detail(z, d, pas)
        if M.peinture: M.peinture(z)
    # usure des arêtes, puis terre sèche : dans les creux d’abord, un voile sur les dessus et les bas de caisse, quelques éclaboussures
    us = np.array([(*lin(np.array(MAT[q]['usure'][0], float) / 255), MAT[q]['usure'][1]) if MAT[q]['usure'] else (0, 0, 0, 0) for q in mats], np.float32); b3 = fbm(Pv, 90.0, 2, 29); w = marche(0.012, 0.09, arete) * marche(0.55, 0.85, Z.ao) * marche(0.42, 0.66, b1 * 0.4 + b3 * 0.6) * us[qm, 3]; Z.col += (us[qm, :3] - Z.col) * w[:, None]; Z.rug += (0.42 - Z.rug) * w * 0.5
    oc = Z.ao * Z.occ; oc = np.where(libre, oc * 0.8, oc); tourne = np.array([q['nom'].startswith('roue_') for q in E.pieces])[G['os']][tr]; bas = np.where(tourne, 0.8, marche(0.85, 0.28, Pv[:, 1])); ha = np.where(tourne, 0.0, np.clip(Nv[:, 1], 0, 1)); liv = get('livree') > 0; sale = get('sale')
    po = sale * np.clip((0.02 + 0.62 * marche(0.55, 0.12, oc) + (0.06 + 0.30 * libre) * ha + 0.15 * bas + 0.75 * Z.sale) * (0.20 + 1.6 * fbm(Pv, 16.0, 4, 41)), 0, 1); ecl = marche(0.750, 0.83, bruit(Pv, 170.0, 61) * 0.5 + bruit(Pv, 57.0, 67) * 0.5) * bas * marche(0.50, 0.66, fbm(Pv, 7.0, 3, 83)) * (sale > 0.25) * ~tourne; po = np.clip(po + 0.35 * ecl, 0, 1)
    w = np.where(liv)[0]; q = Pv[w] @ np.array([[0.93, 0.22, 0.30], [-0.31, 0.90, 0.28], [-0.21, -0.36, 0.91]]).T; ra = marche(0.80, 0.90, bruit(q * (4.0, 210.0, 210.0), 1.0, 71)) * marche(0.52, 0.75, bruit(q, 9.0, 73)); Z.col[w] += (0.80 - Z.col[w]) * (0.14 * ra)[:, None]; Z.rug[w] += 0.12 * ra                         # rayures de branches
    te = POUSSIERE.astype(np.float32) * (0.85 + 0.3 * b2)[:, None]; te[w] = (0.86, 0.80, 0.72); Z.col += (te - Z.col) * (po * np.where(liv, 0.34, 0.62))[:, None]; Z.rug += (0.90 - Z.rug) * np.clip(po * 1.15, 0, 1)                                 # sur la livrée, la teinte viendra multiplier : la terre n’y est qu’un éclaircissement
    # relief → normales, dans le repère (u, v) de la carte ; pentes en m/m
    H = np.zeros((n, n), np.float32); H[yy, xx] = Z.h; I = np.full((n, n), -1, np.int32); I[yy, xx] = G['ile'][tr]; fl = lambda im: cv2.GaussianBlur(im, (0, 0), 0.8); H = fl(H) / np.maximum(fl((I >= 0).astype(np.float32)), 1e-3); pe = []
    for dy, dx in ((0, 1), (1, 0)): y1, x1, y0, x0 = np.minimum(yy + dy, n - 1), np.minimum(xx + dx, n - 1), np.maximum(yy - dy, 0), np.maximum(xx - dx, 0); i = I[yy, xx]; a, b = I[y1, x1] == i, I[y0, x0] == i; c = H[yy, xx]; pe.append((np.where(a, H[y1, x1] - c, 0) + np.where(b, c - H[y0, x0], 0)) / np.maximum(a.astype(np.float32) + b, 1) * ec)
    del H, I; q0, q1, q2 = (G['px'][:, i] for i in range(3)); e1, e2 = G['p'][:, 1] - G['p'][:, 0], G['p'][:, 2] - G['p'][:, 0]; d1, d2 = q1 - q0, q2 - q0; de = _x2(d1, d2); de = np.where(np.abs(de) < 1e-9, 1e-9, de)[:, None]; tu, tv = _nn((e1 * d2[:, 1:] - e2 * d1[:, 1:]) / de)[tr], _nn((e2 * d1[:, :1] - e1 * d2[:, :1]) / de)[tr]
    tu = _nn(tu - Nv * (tu * Nv).sum(1)[:, None]); tv = _nn(tv - Nv * (tv * Nv).sum(1)[:, None]); no = _nn(np.stack([(bn * tu).sum(1) - np.clip(pe[0], -1.6, 1.6), (bn * tv).sum(1) - np.clip(pe[1], -1.6, 1.6), np.clip((bn * Nv).sum(1), 0.15, 1)], -1)); im = np.zeros((n, n), np.float32)
    def somme(v): im[:] = 0; im[yy, xx] = v; return cv2.resize(im, (RES, RES), interpolation=cv2.INTER_AREA)
    A['p'] += somme(1.0); A['rug'] += somme(np.clip(Z.rug, 0.04, 1)); A['occ'] += somme(np.clip(Z.ao * (0.25 + 0.75 * Z.occ), 0, 1))
    for i in range(3): A['col'][..., i] += somme(np.clip(Z.col[:, i], 0, 1)); A['no'][..., i] += somme(no[:, i])


def _carte(A, t):
    """sommes de la peinture → images de côté t ; la dispersion des normales passe en rugosité"""
    import cv2
    pn = A['p']
    if len(pn) != t:                                                                           # un léger flou du relief avant de réduire : sans lui, les rainures obliques perlent
        q = lambda v: cv2.resize(v, (t, t), interpolation=cv2.INTER_AREA); fl = lambda v: q(cv2.GaussianBlur(v, (0, 0), 0.42 * len(v) / t)); A = dict({k: q(v) for k, v in A.items() if k != 'no'}, no=fl(A['no'])); pn = fl(pn)
    pl = A['p'] > 0.01; d = np.maximum(A['p'], 1e-6); f = lambda a: _boucher(a.astype(np.float32), pl); nm = A['no'] / np.maximum(pn, 1e-6)[..., None]; lg = np.linalg.norm(nm, axis=2); ru = np.clip(A['rug'] / d, 0.04, 1); ru = np.clip(np.sqrt(ru ** 2 + np.clip(1 - lg, 0, 0.3) * 0.9), 0.04, 1); nm = nm / np.maximum(lg, 1e-6)[..., None]
    return dict(col=srgb(f(A['col'] / d[..., None])), nx=f(nm[..., 0]), ny=f(nm[..., 1]), occ=f(np.clip(A['occ'] / d, 0, 1)), rug=f(ru), plein=pl)


def haute_finesse(E, R, qualite=98):
    """les mêmes cartes à la finesse RES, en textures compressées ASTC (§ 3.4) → <id>-hd.bin : couleur, relief (normale x, normale y, occlusion, rugosité), mêmes uv"""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import images
    u = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8); o = lambda a: np.clip(np.round(a * 127 + 128), 1, 255).astype(np.uint8); t = time.time(); p = images.Paquet(vehicule=E.id); a = p.image('couleur', np.dstack([u(R['col']), np.full(R['nx'].shape, 255, np.uint8)]), bloc=8, srgb=True, qualite=qualite)
    b = p.image('relief', np.dstack([o(R['nx']), o(R['ny']), u(R['occ']), u(R['rug'])]), bloc=6, genre='normale', qualite=qualite); f = os.path.join(SORTIE, E.id + '-hd.bin'); print('   %s : %.2f Mo (couleur %.2f, relief %.2f ; budget 4,5), %.0f s' % (os.path.basename(f), p.ecrire(f) / 1e6, a / 1e6, b / 1e6, time.time() - t)); return f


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


def _emprunt(M, source, carte):
    """carte d’un moule de loin : une teinte unie, celle de la carte « carte » du moule « source » (le point est choisi par _teinter_loin, une fois l’image peinte)"""
    c = M.carte(source.cartes[carte]['mat']); M.cartes[c]['source'] = carte; M.emprunt = source; return c


# ===================================================================== modèle de loin
def de_loin(M, J):
    """pièce de loin bâtie avec les outils ordinaires, à l’économie : tubes à trois ou quatre pans, nappes à gros pas (er et ek : tableaux de paramètres), tôles à peu de points,
    sans bords. Elle prend, matière par matière, la couleur de J, la pièce de près. À donner en loin=…, là où la réduction automatique ferait des lambeaux : tubes, doublures, tôles
    ajourées, coques minces. Les rivaux n’ont que ce modèle : il se voit aussi de près"""
    for c in M.cartes: c['source'] = next((i for i, q in enumerate(J.cartes) if q['mat'] == c['mat']), 0)
    M.emprunt = J; return M


def pneu_loin(P, r, l, jante, creux=0.019, n=13):
    """pneu de loin : une carcasse à n pans dont les deux bords sont décalés d’un demi-pas, un sommet sous chaque crampon (elle se creuse donc entre eux, et le jour ne passe pas dessous),
    et n crampons de chaque côté, en quinconce, deux plaques chacun (le dessus, en chevron, puis l’épaule), qui dentellent le contour. Couleurs du fond de sculpture, du flanc et des
    crampons du pneu P (à donner en loin=…) ; 14 n triangles"""
    M = Maille(P.nom + '_loin'); w = l / 2; co, cf, cc = (_emprunt(M, P, q) for q in (0, 1, 2)); uv = [(0, 0), (1e-3, 0), (1e-3, 1e-3), (0, 1e-3)]; pt = lambda x, q, a: M.som((x, q * math.cos(a), q * math.sin(a))); no = lambda x, y, a: _n((x, y * math.cos(a), y * math.sin(a))); pas = 2 * math.pi / n; an = lambda sg, j: pas * (j + (0 if sg > 0 else 0.5))
    E, T_ = ({(sg, j): pt(sg * x * w, q, an(sg, j)) for sg in (1, -1) for j in range(n)} for x, q in ((0.87, r - 0.58 * creux), (0.785, jante / 2 + 0.008)))
    for j in range(n):
        k = (j + 1) % n; M.face((E[1, j], E[-1, j], E[1, k]), co, uv[:3], [no(0, 1, q) for q in (an(1, j), an(-1, j), an(1, j + 1))]); M.face((E[-1, j], E[-1, k], E[1, k]), co, uv[:3], [no(0, 1, q) for q in (an(-1, j), an(-1, j + 1), an(1, j + 1))])
        for sg in (1, -1): M.face((E[sg, j], E[sg, k], T_[sg, k], T_[sg, j])[::sg], cf, uv[::sg], [no(sg * x, y, an(sg, j + i)) for x, y, i in ((0.93, 0.36, 0), (0.93, 0.36, 1), (0.95, -0.31, 1), (0.95, -0.31, 0))][::sg])
    for sg in (1, -1):
        for j in range(n):
            c = an(sg, j); q = [(0.06, r - 0.0005, c - 0.36 * pas, 0.105), (0.89, r - 0.003, c, 0.165), (0.985, r - 0.040, c, 0.130)]; i = [[pt(sg * x * w, h, m + d * pas * e) for e in (-1, 1)] for x, h, m, d in q]
            for k, (x0, y0), (x1, y1) in ((0, (0.05, 1), (0.30, 0.95)), (1, (0.80, 0.60), (0.97, 0.25))):
                f = (i[k][0], i[k + 1][0], i[k + 1][1], i[k][1]); nn = [no(sg * x, y, q[e][2]) for x, y, e in ((x0, y0, k), (x1, y1, k + 1), (x1, y1, k + 1), (x0, y0, k))]; M.face(f[::-sg], cc, uv[::-sg], nn[::-sg])
    return M


def jante_loin(J, d, l, branches=6, face=0.040, n=16, cartes=(0, 1, 2)):
    """jante de loin : une lèvre claire, une cuvette sombre en retrait, les branches claires devant elle, au même angle que de près, un moyeu ; cartes : celles de J pour la lèvre, le fût
    et le voile. Moins de quatre-vingts triangles"""
    M = Maille(J.nom + '_loin'); r, b = d / 2, l / 2; bo = b * 0.55; cl, cf, cb = (_emprunt(M, J, q) for q in cartes); P = lambda q, a, x: M.som((x, q * math.cos(a), q * math.sin(a))); w = np.arange(n) / n * 2 * np.pi; uv = [(0, 0), (1e-3, 0), (1e-3, 1e-3), (0, 1e-3)]
    e, i, c = [P(r + 0.011, a, b + 0.004) for a in w], [P(r - 0.012, a, bo) for a in w], M.som((face * 0.30, 0, 0)); no = [_n((0.8, -0.6 * math.cos(a), -0.6 * math.sin(a))) for a in w]
    for j in range(n): k = (j + 1) % n; M.face((e[j], e[k], i[k], i[j]), cl, uv, [no[j], no[k], no[k], no[j]]); M.face((c, i[j], i[k]), cf, uv[:3], [(1, 0, 0), no[j], no[k]])
    q = [P(r, a, -b) for a in w[::2]]
    for j in range(1, len(q) - 1): M.face((q[0], q[j + 1], q[j]), cf, uv[:3], [(-1, 0, 0)] * 3)
    for j in range(branches):
        a = 2 * math.pi * j / branches; u, v = np.array((math.cos(a), math.sin(a))), np.array((-math.sin(a), math.cos(a))); M.face([M.som((x, *(u * s + v * t))) for x, s, t in ((face * 0.94, 0.020, -0.017), (bo + 0.004, r - 0.010, -0.0115), (bo + 0.004, r - 0.010, 0.0115), (face * 0.94, 0.020, 0.017))], cb, uv, [(1, 0, 0)] * 4)
    q = [P(0.036, a, face) for a in np.arange(6) / 6 * 2 * np.pi]
    for j in range(1, 5): M.face((q[0], q[j], q[j + 1]), cf, uv[:3], [(1, 0, 0)] * 3)
    return M


def tube_loin(J, pts, r, n=4, carte=0):
    """tronçon de loin : un fût à n pans aux couleurs de la carte « carte » de J (colonne de direction, montant), pour qu’aucune pièce ne flotte. À donner en loin=…"""
    M = Maille(J.nom + '_loin'); c = _emprunt(M, J, carte); pts = [np.asarray(p, float) for p in pts]; uv = [(0, 0), (1e-3, 0), (1e-3, 1e-3), (0, 1e-3)]; t = _n(pts[-1] - pts[0]); a = _n(np.cross(t, (0.0, 0.0, 1.0) if abs(t[2]) < 0.9 else (1.0, 0.0, 0.0))); b = np.cross(t, a)
    d = [math.cos(w) * a + math.sin(w) * b for w in np.arange(n) / n * 2 * np.pi]; A = [[M.som(p + q * r) for q in d] for p in pts]
    for i in range(len(pts) - 1):
        for j in range(n): k = (j + 1) % n; M.face((A[i][j], A[i][k], A[i + 1][k], A[i + 1][j]), c, uv, [d[j], d[k], d[k], d[j]])
    return M


def plaques_loin(J, faces):
    """optique, feu ou calandre de loin : quelques plaques franches au lieu d’une réduction qui les noircirait. faces = [(matière d’une carte de J, contour, normale), …],
    chaque contour convexe en éventail. À donner en loin=… (et loin=0 à la glace qui la couvre)"""
    M = Maille(J.nom + '_loin'); uv = [(0, 0), (1e-3, 0), (1e-3, 1e-3)]
    for mat, P, n in faces:
        c = _emprunt(M, J, next(i for i, q in enumerate(J.cartes) if q['mat'] == mat)); P = np.asarray(P, float); n = _n(np.asarray(n, float)); s = sum(np.cross(P[j] - P[0], P[j + 1] - P[0]) for j in range(1, len(P) - 1)); P = P if s @ n > 0 else P[::-1]; ids = [M.som(p) for p in P]
        for j in range(1, len(P) - 1): M.face((ids[0], ids[j], ids[j + 1]), c, uv, [n] * 3)
    return M


def alleger(E, G, but=3000):
    """modèle de loin : chaque moule visible est simplifié (Blender) selon la place qu’il tient à l’écran → dict p, n, px, os, mat (triangles)"""
    import bpy, bmesh
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    f = os.path.join(E.dossier, 'loin.npz'); sig = G['sig'] + '%d' % but + ' '.join('%d.%08x' % (len(q['loin'].fini()['p']), zlib.crc32(np.round(q['loin'].fini()['p'] * 1e5).astype(np.int32).tobytes())) if isinstance(q['loin'], Maille) else '%g' % (-1 if q['loin'] is None else q['loin']) for q in E.poses) + 'f'
    if os.path.exists(f):
        z = np.load(f)
        if str(z['sig']) == sig: return {k: z[k] for k in z.files}
    cpt = (G['compte'] if 'compte' in G else np.load(os.path.join(E.dossier, 'voile.npz'))['compte']).astype(float); ms = E.moules(); ne = len(E.poses); par = np.bincount(G['pose'], cpt, ne); nb = np.bincount(G['pose'], G['vu'], ne); fixe, det = {}, {}; res = {k: [] for k in 'p n px os mat src'.split()}; reste = but
    for k, q in enumerate(E.poses):
        if isinstance(q['loin'], Maille): fixe[k] = len(q['loin'].fini()['p']); reste -= fixe[k]
    libres = [k for k in range(ne) if k not in fixe and q_ok(E.poses[k]['loin']) and par[k] > par.sum() * 0.0011]; po = np.array([par[k] ** 0.62 * float(E.poses[k]['loin'] or 1.0) for k in libres]); nb_ = np.array([nb[k] for k in libres]); c = 1.0
    for _ in range(40): c *= reste * 0.985 / np.maximum(np.minimum(po * c * reste / po.sum(), nb_), 6).sum()
    part = {k: max(6, min(nb[k], po[i] * c * reste / po.sum())) for i, k in enumerate(libres)}; bpy.ops.wm.read_factory_settings(use_empty=True)
    for k, q in enumerate(E.poses):
        if k in fixe:
            M = q['loin']; g = M.fini(); src = M.emprunt if M.emprunt.modele is None else M.emprunt.modele; P, N = g['p'], g['n']; px = np.zeros((len(P), 3, 2)); mat = np.array([i['mat'] for i in g['iles']], dtype=object)[g['ile']]; qui = np.array([ms.index(src) * 1000 + c['source'] for c in M.cartes])[g['carte']]
        elif k in part:
            t = np.where((G['pose'] == k) & G['vu'])[0]; mo_ = q['moule']; qui = None; me_ = np.array([bool(c.get('menu')) for c in mo_.cartes])[mo_.fini()['carte'][G['face'][t]]]; t = t[~me_] if not me_.all() else t; inv = np.linalg.inv(q['m']); P = app(inv, G['p'][t]); N = appn(inv, G['n'][t].reshape(-1, 3)).reshape(-1, 3, 3); X = G['px'][t]; mi = np.linalg.det(q['m'][:3, :3]) < 0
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
        for a, b in zip('p n px os mat src'.split(), (P, N, px, np.full(len(P), E.rang[q['piece']]), mat, np.full(len(P), -1) if qui is None else qui)): res[a].append(b)
    r = {k: np.concatenate(v) for k, v in res.items()}; r['mat'] = r['mat'].astype(str); r['sig'] = sig; np.savez_compressed(f, **r); print('modèle de loin : %d triangles, %d poses gardées sur %d' % (len(r['p']), len(part) + len(fixe), ne)); print('   ', ', '.join('%s %d' % (a, det[a]) for a in sorted(det, key=lambda a: -det[a])[:60])); return r


def _teinter_loin(E, G, L, r):
    """les pièces de loin bâties à la main (L['src'] : moule de près × 1000 + carte) prennent la teinte d’un point de la pièce de près : lisse, et le plus près de la moyenne en couleur,
    en ombre et en rugosité ; sur un point et demi de large, car des uv constantes laisseraient à l’affichage un repère de relief tiré au hasard, donc un tramé"""
    import cv2
    ms = E.moules(); px = L['px'].copy(); pente = cv2.dilate((r['nx'] ** 2 + r['ny'] ** 2).astype(np.float32), np.ones((5, 5), np.uint8))
    for s in np.unique(L['src'][L['src'] >= 0]):
        t = np.where(L['src'] == s)[0]; m, c = divmod(int(s), 1000); i = np.where((G['moule'] == m) & G['cuit'])[0]; k = i[ms[m].fini()['carte'][G['face'][i]] == c]; k = k if len(k) else i[G['mat'][i] == L['mat'][t[0]]]; k = k if len(k) else i
        x = G['px'][k]; a = np.tile(np.abs(_x2(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0])), 4); a = a / a.sum(); o = np.concatenate([(x * np.array(b)[None, :, None]).sum(1) for b in ((1 / 3, 1 / 3, 1 / 3), (0.6, 0.2, 0.2), (0.2, 0.6, 0.2), (0.2, 0.2, 0.6))])
        y, z = (np.clip(o[:, d].astype(int), 0, W - 1) for d in (1, 0)); C, oc, ru = lin(r['col'][y, z]), r['occ'][y, z], r['rug'][y, z]; co = (C * a[:, None]).sum(0); note = pente[y, z] / 0.02 + np.abs(C - co).sum(1) / (0.12 * co.sum() + 0.004) + np.abs(oc - (oc * a).sum()) / 0.12 + np.abs(ru - (ru * a).sum()) / 0.15
        p = L['p'][t].reshape(-1, 3); u = np.column_stack([p @ (0.83, 0.47, 0.30), p @ (-0.25, 0.55, 0.80)]); u -= (u.min(0) + u.max(0)) / 2; px[t] = (o[int(note.argmin())] + u * 1.5 / max(np.ptp(u, 0).max(), 1e-6)).reshape(-1, 3, 2)
    return dict(L, px=px)


def q_ok(l): return l is None or isinstance(l, Maille) or l > 0


# ===================================================================== le paquet livré (GGP1, § 6.5)
def coder_grain(rang, tours):
    """section « mat », un octet par sommet : 0, lisse ; sinon 1 + (rang − 1) + 4 k, où le grain de rang « rang » (GRAINS) se répète 8 · 2^(k/3) fois par unité d’uv"""
    return np.where(rang > 0, rang + 4 * np.clip(np.round(3 * np.log2(np.maximum(tours, 1e-6) / 8)), 0, 14), 0).astype(np.uint8)


def lire_grain(m):
    """l’inverse : (rang, répétitions par unité d’uv)"""
    m = np.asarray(m, int); return np.where(m > 0, (m - 1) % 4 + 1, 0), np.where(m > 0, 8 * 2.0 ** ((m - 1) // 4 / 3), 0.0)


def octa8(n):
    n = np.asarray(n, float); n = n / np.maximum(np.abs(n).sum(-1, keepdims=True), 1e-9); p = n[..., :2].copy(); k = n[..., 2] < 0; q = (1 - np.abs(p[..., ::-1])) * np.where(p >= 0, 1, -1); p[k] = q[k]; return np.clip(np.round(p * 127 + 128), 1, 255).astype(np.uint8)


def deocta8(o):
    p = (np.asarray(o, float) - 128) / 127; z = 1 - np.abs(p).sum(-1); k = np.maximum(-z, 0)[..., None]; q = p - np.sign(np.where(p == 0, 1, p)) * k; return _nn(np.concatenate([q, z[..., None]], -1))


def souder(d, bo):
    """triangles → sommets uniques (dans l’ordre où on les rencontre) et indices ; les verres à la fin → sections, lots"""
    ve = np.array([MAT[k]['verre'] for k in d['mat']]); o = np.argsort(ve, kind='stable'); p, n, px, os_, mat = (d[k][o] for k in ('p', 'n', 'px', 'os', 'mat')); a, b = np.array(bo[0]), np.array(bo[1]); g = lambda c, k: np.repeat(np.array([MAT[m][c] for m in mat], float), 3) * k
    q = np.column_stack([np.clip(np.round((p.reshape(-1, 3) - a) / (b - a) * 65535), 0, 65535), octa8(n.reshape(-1, 3)), np.clip(np.round(px.reshape(-1, 2) / W * 65535), 0, 65535), np.repeat(os_, 3), g('livree', 255), np.round(g('metal', 255)), g('lueur', 1)] + ([np.repeat(d['grain'][o], 3)] if 'grain' in d else [])).astype(np.int64); _, i, w = np.unique(q, axis=0, return_index=True, return_inverse=True); r = np.argsort(np.argsort(i)); ix = r[w.reshape(-1)].reshape(-1, 3); v = q[np.sort(i)]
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
    ret = retournees(G, G['vu'] | G['bouche'])
    if ret: raise SystemExit('paquet refusé, faces retournées : %s' % {E.moules()[k].nom: n for k, n in ret.items()})
    loin = _teinter_loin(E, G, loin, r); d = {k: G[k][G['vu']] for k in ('p', 'n', 'px', 'os', 'mat')}; d['grain'] = coder_grain(np.array([MAT[m]['grain'] for m in d['mat']]), W / G['ech'][G['ile'][G['vu']]] / CARREAU); e = _remplir(E, G); d = d if e is None else {k: np.concatenate([d[k], e[k]]) for k in d}; a = np.floor(G['p'].reshape(-1, 3).min(0) * 1000 - 1) / 1000; b = np.ceil(G['p'].reshape(-1, 3).max(0) * 1000 + 1) / 1000; bo = [_l(a), _l(b)]; se = []; meta = {'id': E.id, 'nom': E.fiche['nom'], 'boite': bo, 'pieces': E.pieces, 'reperes': E.reperes, 'lots': [], 'lotsL': []}; meta.update(E.meta)
    for suf, q in (('', d), ('L', loin)):
        v, ix, lots = souder(q, bo); meta['lots' + suf] = lots; pl = lambda c, t: (v[:, c].T.astype(t), len(v)); se += [('pos' + suf, *pl([0, 1, 2], np.uint16)), ('nor' + suf, *pl([3, 4], np.uint8)), ('uv' + suf, *pl([5, 6], np.uint16))] + [(n + suf, v[:, c].astype(np.uint8), 1) for n, c in (('os', 7), ('liv', 8), ('met', 9), ('lum', 10))] + ([] if suf else [('mat', v[:, 11].astype(np.uint8), 1)])
        se.append(('ix' + suf, ix.reshape(-1).astype(np.uint16), 1)); meta['triangles' + suf] = len(ix); meta['sommets' + suf] = len(v)
    f = os.path.join(SORTIE, E.id + '.bin'); t = ecrire_paquet(f, meta, se); bu_ = E.fiche.get('budget', (28000, 3000, 330, 170, 260)); print('paquet : %d triangles (budget %d), dont %d de remplissage, %d sommets ; de loin %d (budget %d), %d ; %.1f Ko (budget %d)' % (meta['triangles'], bu_[0], int(G['bouche'].sum()), meta['sommets'], meta['trianglesL'], bu_[1], meta['sommetsL'], os.path.getsize(f) / 1000, bu_[2])); print('   ' + ', '.join('%s %.1f' % (k, v / 1000) for k, v in t.items()))
    for nom, im, bu, mode in (('couleur', (r['col'] * 255 + 0.5).astype(np.uint8), bu_[3], 'RGB'), ('relief', planche_relief(r), bu_[4], 'L')):
        g = os.path.join(SORTIE, '%s-%s.webp' % (E.id, nom)); lo, hi = 30, 96; best = None
        while lo <= hi:
            q = (lo + hi) // 2; Image.fromarray(im, mode).save(g, 'WEBP', quality=q, method=6)
            if os.path.getsize(g) <= bu * 1000: best = q; lo = q + 1
            else: hi = q - 1
        Image.fromarray(im, mode).save(g, 'WEBP', quality=best or 30, method=6); v = np.asarray(Image.open(g).convert(mode)); print('   %s : qualité %s, %.1f Ko (budget %d), écart moyen %.2f niveaux' % (os.path.basename(g), best, os.path.getsize(g) / 1000, bu, np.abs(v.astype(int) - im).mean()))


# ===================================================================== relire et montrer le paquet livré
class Livre:
    """le véhicule tel que le jeu le reçoit : triangles, normales, cartes"""

    def __init__(s, id, loin=False, hd=False):
        from PIL import Image
        s.id = id; s.meta, q = lire_paquet(os.path.join(SORTIE, id + '.bin')); S = 'L' if loin else ''; a, b = np.array(s.meta['boite'][0]), np.array(s.meta['boite'][1]); f = lambda n, k: q[n + S].reshape(k, -1).T; ix = q['ix' + S].reshape(-1, 3); s.ix = ix; s.pos = a + (b - a) * f('pos', 3) / 65535; s.nor = deocta8(f('nor', 2)); s.uv = f('uv', 2) / 65535; s.p, s.n, s.t = s.pos[ix], s.nor[ix], s.uv[ix]; g = lambda n: q[n + S][:, 0][ix[:, 0]]; s.os, s.liv, s.met, s.lum = g('os'), g('liv') / 255, g('met') / 255, g('lum'); s.verre = np.zeros(len(ix), bool)
        for l in s.meta['lots' + S]: s.verre[l['debut'] // 3:(l['debut'] + l['n']) // 3] = l['materiau'] == 'verre'
        s.fc, s.fr = os.path.join(SORTIE, id + '-couleur.webp'), os.path.join(SORTIE, id + '-relief.webp'); s.col = np.asarray(Image.open(s.fc).convert('RGB')); s.rel = np.asarray(Image.open(s.fr).convert('L')); s.gra, s.rep = lire_grain(q['mat'][:, 0][ix[:, 0]]) if 'mat' in q and not loin else np.zeros((2, len(ix)))
        if hd: import images; f = os.path.join(SORTIE, id + '-hd.bin'); s.col = images.relire(f, 'couleur')[..., :3]; r = images.relire(f, 'relief'); s.rel = np.block([[r[..., 0], r[..., 1]], [r[..., 2], r[..., 3]]])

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


def photo(id, vues, teinte, l=640, h=427, ech=48, etat=None, dossier=None, prefixe='photo', ciel=None, expo=0.0, loin=False, flou=None, hd=False):
    """le paquet livré (hd : avec ses cartes fines) rendu par Cycles sous une HDRI, posé sur un sol photographié → fichiers"""
    import tempfile
    from PIL import Image
    V = Livre(id, loin, hd); p, n = V.pose(etat); bpy = blender(ech); tmp = tempfile.mkdtemp(); g_ = os.path.join(SORTIE, 'grain.webp'); g_ = np.asarray(Image.open(g_).convert('L')) if os.path.exists(g_) else None; ng = 0 if g_ is None else g_.shape[1] // (g_.shape[0] // 3); k_ = 0 if g_ is None else g_.shape[0] // 3
    for i in range(ng): Image.fromarray(np.dstack([g_[j * k_:(j + 1) * k_, i * k_:(i + 1) * k_] for j in range(3)])).save(os.path.join(tmp, 'g%d.png' % i))
    a, b = os.path.join(tmp, 'c.png'), os.path.join(tmp, 'r.png'); Image.fromarray(V.col).save(a); Image.fromarray(V.rel).save(b); mats = []
    for ve in (False, True):
        m, N, L = noeuds(bpy, 'verre' if ve else 'plein'); lk = L.new; out, bs = N.new('ShaderNodeOutputMaterial'), N.new('ShaderNodeBsdfPrincipled'); uv = N.new('ShaderNodeUVMap'); uv.uv_map = 'u'; at = lambda k: (lambda q: (setattr(q, 'attribute_name', k), q)[1])(N.new('ShaderNodeAttribute')).outputs['Fac']
        def image(f, brut, dx=0.0, dy=0.0, k=1.0):
            mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (k, k, 1); mp.inputs['Location'].default_value = (dx, dy, 0); lk(uv.outputs[0], mp.inputs[0]); t = N.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f, check_existing=True); t.image.colorspace_settings.name = 'Non-Color' if brut else 'sRGB'; lk(mp.outputs[0], t.inputs[0]); return t.outputs[0]
        def calc(op, x, y): q = N.new('ShaderNodeMath'); q.operation = op; [lk(v, q.inputs[i]) if not isinstance(v, (int, float)) else setattr(q.inputs[i], 'default_value', v) for i, v in enumerate((x, y))]; return q.outputs[0]
        def mele(fac, x, y, mode='MIX'): q = N.new('ShaderNodeMix'); q.data_type = 'RGBA'; q.blend_type = mode; [lk(v, q.inputs[i]) if hasattr(v, 'links') or hasattr(v, 'is_linked') else setattr(q.inputs[i], 'default_value', v) for i, v in ((0, fac), (6, x), (7, y))]; return q.outputs[2]
        gris = lambda s_: (lambda q: (lk(s_, q.inputs[0]), q.outputs[0])[1])(N.new('ShaderNodeRGBToBW')); te = tuple(float(q / LIVREE) for q in teinte) + (1,); c = image(a, False); c = mele(at('liv'), c, mele(1.0, c, te, 'MULTIPLY')); nx, ny, oc, ru = (gris(image(b, True, dx, dy, 0.5)) for dx, dy in ((0, 0.5), (0.5, 0.5), (0, 0), (0.5, 0)))
        co = N.new('ShaderNodeCombineColor'); fx, fy = (calc('SUBTRACT', calc('MULTIPLY', q, 2.00787), 1.00787) for q in (nx, ny))
        for i in range(ng):                                                                    # le grain commun, répété selon l’échelle de chaque île
            mu = N.new('ShaderNodeVectorMath'); mu.operation = 'SCALE'; lk(uv.outputs[0], mu.inputs[0]); lk(at('rep'), mu.inputs['Scale']); t = N.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(tmp, 'g%d.png' % i)); t.image.colorspace_settings.name = 'Non-Color'; lk(mu.outputs[0], t.inputs[0]); se = N.new('ShaderNodeSeparateColor'); lk(t.outputs[0], se.inputs[0]); oui = calc('COMPARE', at('gra'), i + 1.0)
            fx, fy = (calc('ADD', q, calc('MULTIPLY', oui, calc('SUBTRACT', calc('MULTIPLY', se.outputs[c], 2.00787), 1.00787))) for c, q in enumerate((fx, fy))); ru = calc('ADD', ru, calc('MULTIPLY', oui, calc('SUBTRACT', se.outputs[2], 0.5)))
        z = calc('SQRT', calc('MAXIMUM', calc('SUBTRACT', 1.0, calc('ADD', calc('MULTIPLY', fx, fx), calc('MULTIPLY', fy, fy))), 0.02), 0.0); lk(calc('ADD', calc('MULTIPLY', z, 0.5), 0.5), co.inputs[2]); lk(calc('ADD', calc('MULTIPLY', fx, 0.5), 0.5), co.inputs[0]); lk(calc('SUBTRACT', 0.5, calc('MULTIPLY', fy, 0.5)), co.inputs[1]); nm = N.new('ShaderNodeNormalMap'); nm.uv_map = 'u'; lk(co.outputs[0], nm.inputs[1]); lk(nm.outputs[0], bs.inputs['Normal'])
        oo = N.new('ShaderNodeCombineColor'); q = calc('ADD', calc('MULTIPLY', oc, 0.45), 0.55); [lk(q, oo.inputs[i]) for i in range(3)]; c = mele(1.0, c, oo.outputs[0], 'MULTIPLY'); lk(c, bs.inputs['Base Color']); lk(ru, bs.inputs['Roughness']); lk(at('met'), bs.inputs['Metallic']); lk(c, bs.inputs['Emission Color']); lk(at('lum'), bs.inputs['Emission Strength'])
        if ve: ge, mi, tr = N.new('ShaderNodeNewGeometry'), N.new('ShaderNodeMixShader'), N.new('ShaderNodeBsdfTransparent'); lk(ge.outputs['Backfacing'], mi.inputs[0]); lk(bs.outputs[0], mi.inputs[1]); lk(tr.outputs[0], mi.inputs[2]); lk(mi.outputs[0], out.inputs[0])
        else: lk(bs.outputs[0], out.inputs[0])                                                # deux faces, comme dans le jeu
        mats.append(m)
        if ve: bs.inputs['Alpha'].default_value = 0.16; bs.inputs['Roughness'].default_value = 0.04
    maillage(bpy, id, p, n, V.t, mats, V.verre.astype(int), attr={'liv': V.liv, 'met': V.met, 'lum': np.array((0, 6.0, 1.2, 1.6))[V.lum], 'gra': V.gra, 'rep': V.rep}); decor(bpy, **_ciel(ciel or {})); dossier = dossier or os.path.join(ATELIER, 'vehicules', id); f = []
    for v in vues: camera(bpy, *cadrage(v, FICHES.get(id)), l, h, flou); f.append(os.path.join(dossier, '%s-%s.png' % (prefixe, v if isinstance(v, str) else v[0]))); rendre(bpy, f[-1], ech, expo); print('   ' + f[-1], flush=True)
    return f


JOUEUR = ('poursuite', 'roueAv', 'pilote', 'calandre', 'flanc', 'roueAr')
COURSES = (('enfonce', 'roueAv'), ('pendu', 'roueAv'), ('gauche', 'roueAv'), ('droite', 'roueAv'), ('enfonce', 'roueAr'), ('pendu', 'roueAr'), ('croise', 'av34D'), ('croise2', 'ar34G'))


def planche(E, quoi=(), l=640, h=427, ech=32, ciel=None, expo=0.0, hd=False):
    """planches de contrôle, toutes tirées du PAQUET LIVRÉ relu sur le disque : huit (les huit angles), joueur (ce qu’on verra en jeu), courses (roues à fond
    de course haute et basse, braquées, essieux croisés), loin (modèle de loin, à sa distance) → fichiers planche-….jpg"""
    quoi = quoi or ('huit', 'joueur', 'courses', 'loin'); d = E.dossier; r = []; k = dict(l=l, h=h, ech=ech, ciel=ciel, expo=expo, hd=hd)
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
        c = cuire(E, G, int(o['ech']) if 'ech' in o else None, force='recuire' in o)
        if e == 'cuire': return
        if e != 'loin': r, fin = repeindre(E) if o.get('peindre') == '0' and e != 'peindre' else peindre(E, G, c)
        if e == 'peindre': return
        b = int(o.get('loin', E.fiche.get('budget', (0, 3000))[1] - 50)); L = alleger(E, G, b)
        if len(L['p']) > b + 50: L = alleger(E, G, 2 * b + 10 - len(L['p']))                          # les tout petits moules ont leur minimum : on rend l’excédent aux autres
        if e == 'loin': return
        paquet(E, G, L, r)
        if e == 'tout' and o.get('hd', '1') != '0': haute_finesse(E, fin, float(o.get('qualite', 98)))
    if e == 'hd': haute_finesse(E, repeindre(E)[1], float(o.get('qualite', 98)))
    if e == 'grain': carte_grain()
    if e in ('moteur',): print(moteur(E.id, noms or ['av34D', 'ar34G', 'poursuite', 'pilote'], E.teinte, l, h, et, os.path.join(E.dossier, o.get('prefixe', 'moteur') + '.jpg'), o, expo, 'loin' in o, int(o.get('colonnes', 2))))
    if e == 'planche': planche(E, noms, l, h, ech, o, expo, 'hd' in o)
    if e in ('photo',): photo(E.id, noms or ['av34D'], E.teinte, l, h, ech, et, None, o.get('prefixe', 'photo'), o, expo, 'loin' in o, float(o['flou']) if 'flou' in o else None, 'hd' in o)
