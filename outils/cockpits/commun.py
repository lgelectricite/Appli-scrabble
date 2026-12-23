"""
Ciel d’Azur — chaîne de fabrication des cockpits : géométrie, matières, lumière cuite, paquet.

    POSTE=<dossier de travail> MATIERES=<photos CC0> python ligne.py <etape> [options]

python : celui de l’environnement où « import bpy » marche ; numpy, scipy et Pillow suffisent pour « geo », « atlas » et « paquet ».
MATIERES : un dossier par matière d’ambientCG (Leather026/Leather026_1K-JPG_Color.jpg…), liste dans data/cockpits/CREDITS.md.

Étapes
------
    geo                          triangles, instances, densités ; TOP=40 pour voir les moules les plus lourds
    sens                         moules vus à l’envers depuis les yeux : À LANCER APRÈS CHAQUE MOULE NEUF. Blender montre les deux côtés d’une
                                 face, le jeu un seul : une nappe retournée est un trou à l’écran. Remède : inverse=True, ou Maille.retourner().
                                 Signale aussi les rayons qui sortent sans passer par une vitre et les étiquettes enfouies sous une pièce
    atlas                        couleur et matière (quelques secondes) → POSTE/<nom>-couleur.png, -matiere.png
    rendre pilote pylone ech=20  contrôle Cycles des vues déclarées dans VUES → POSTE/vue-*.png (option soleil=cap,hauteur ou soleil=non)
    cuire jour nuit ech=48 sommets=96 taille=768     brouillon : quatre minutes. Livraison, taille pleine : jour ech=160 sommets=320
                                 (13 min sur trois fils), nuit ech=224 sommets=384 (16 min)
    cuire jour nuit ech=0 sommets=320     garde les cartes et ne refait que les petites pièces et les étiquettes (deux minutes) : suffit tant que
                                 les grandes surfaces n’ont pas bougé
    cuire sonde ech=64           panoramas de reflets
    paquet                       fichiers livrés dans data/cockpits (l’atlas et les cuissons doivent venir de la même géométrie), et poids.json,
                                 la taille de chacun, à recopier dans la table des fichiers du chargeur
Effacer POSTE/<nom>-couleur.png après tout changement de géométrie ou de matière : l’atlas est alors refait avant la cuisson suivante.

Construire
----------
Repère d’un poste : mètres, x à droite, y en haut, z vers l’arrière (nez vers −z), origine dans l’axe de l’avion à hauteur d’œil. Tout se bâtit dans
un repère local dont z sort de la surface, donné par repere(origine, x, y). Un poste = des moules (Maille) posés par instances (Poste.pose).

    matieres_communes(); P = Poste('leger', dens=800, larg_lum=1024, haut_lum=1024); pieces_communes(P)
    M = Maille(); M.plaque(contour(0.30, 0.12, 0.006), 0.004, 'panneau', ch=0.001)        # panneau à coins ronds et bords chanfreinés
    pan = P.fixe('radio', M, repere((0, -0.4, -0.6), (1, 0, 0), (0, 1, 0)), peinture=f)      # posé une fois, lumière en carte ; f(d) peint dessus
    face = pan @ T(0, 0, 0.004)                                                          # repère de sa face avant
    rangee(P, face, -0.12, 0.0, 0.03, ['BATT', 'POMPE|GAUCHE'], cles=['batterie', 'pompe.gauche'])       # interrupteurs étiquetés
    selecteur(P, face, 'mag', 0.05, 0, ['0', 'G', 'D', 'G+D'], 'magnetos') ; molette(…) ; poussoir(…) ; bascule(…, garde='rouge')
    cadran(P, face, 'cadran_vitesse', 0.1, 0.02, titre='VITESSE')                         # rond : dessins de GG.sim.modeles.INSTRUMENTS
    P.ecran('pfd', face @ T(0, 0.1), 0.18, 0.14)                                           # rectangulaire : dessins ECRANS de cockpit.js
    q = face @ T(0.1, 0); P.pose('levier', q, P.piece('gaz1.1', 'rot', q, (1, 0, 0), (0, 0, -0.03), de=-30, a=30, cle='moteur1.gaz'))  # pièce mobile
    P.texte(face, 'BATT', 0, 0.02, 0.0030) ; P.trait(face, [(0, 0), (0.05, 0)]) ; P.texte(face, '§vis', …, lum=0)    # gravures nettes
    joint(P, 'paroi', (0, 0, 1), -0.3, vis=0.13)                                           # joint de garniture et ses vis, sur une paroi courbe
    P.vitre('G1', [p0, p1, p2, p3], 'F')                                                 # vitre : groupe de lumière G gauche, F face, D droite
    if __name__ == '__main__': etapes(P, VUES, meta={'oeil': {…}, 'toiles': {…}})

Écrans d’un nouveau poste : meta['toiles'] = {'vive': {'l': 1024, 'h': 512, 'zones': {nom: [x, y, l, h]}}, 'lente': {…}} dit où chaque écran est
dessiné (cadran rond : 256 × 256) ; vive : redessinée jusqu’à 20 fois par seconde ; lente : 5 fois. Noms de pièces compris sans rien déclarer :
gaz<n>.<k>, inv<n>.<k>, volets, train, aerofreins, mancheG/D, volantG/D, pedale…, plus toute pièce qui porte une cle.

Réglages qui marchent
---------------------
- Lumière de jour : une seule cuisson, trois canaux. Les vitres de gauche, de face et de droite brillent en rouge, vert et bleu dans un poste
  gris ; le jeu multiplie chaque canal par la clarté réellement vue de ce côté. La nuit, même astuce : écrans, tableau, plafonnier.
- Jamais de soleil dans la cuisson : le jeu le calcule (vitres + carte d’ombre), il doit pouvoir tourner avec l’avion.
- Petites pièces répétées : lumière par sommet (aucune place perdue dans la carte) ; grandes surfaces : carte à 3 mm par point.
- Atlas 2048² à 1,7 mm par point en moyenne ; P.facteur = {'fac_*': 1.75, 'cloison': 0.6} concentre la finesse devant le pilote. Ce qui est plus
  fin que 2 mm n’est pas peint dans l’atlas : étiquettes, vis et joints sont des quadrilatères (texte), le grain vient de grain.webp.
- Gris de garniture entre 80 et 160 (sRGB), jamais de noir sous 30 : au-dessous, l’ombre se bouche sur un téléphone.
- Cuir et plastique : motif photo faible (force ≤ 0,3, contraste de rugosité ≤ 0,15), sinon la matière marbre en lumière rasante.
- Un chanfrein d’un seul pan suffit : les normales sont pondérées par la surface des faces. Triangles : 45 000 au plus, étiquettes comprises ;
  une touche en vaut 10, un interrupteur 65, un siège 1 500.
- Capture dans le vrai monde : cockpit.js, puis harnais ck-poste.html (?poste=…&x=…&cap=…&heure=…&regard=…&fov=…). Zoomer avec fov=22 montre ce
  que verra un écran d’iPhone ; comparer plein jour, contre-jour, dos au soleil, couchant et nuit avant de juger une matière.
"""
import fnmatch, json, math, os, struct, sys, zlib
import numpy as np

RACINE = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
SORTIE = os.path.join(RACINE, 'data', 'cockpits')
TRAVAIL = os.environ.get('POSTE', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'travail'))
MATIERES = os.environ.get('MATIERES', '')
FILS = int(os.environ.get('FILS', '3'))
rad = math.radians
MARGE = 3                    # points perdus autour de chaque carte de l’atlas : sans eux, les mipmaps mêlent les couleurs voisines


# ===================================================================== repères
def _n(v):
    v = np.asarray(v, float); return v / (np.linalg.norm(v) or 1)


def repere(o, x, y):
    """matrice 4×4 : origine o, axe x, axe y (redressé), z = x × y"""
    x = _n(x); z = _n(np.cross(x, y)); y = np.cross(z, x)
    m = np.eye(4); m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = x, y, z, o
    return m


def T(x=0, y=0, z=0):
    m = np.eye(4); m[:3, 3] = (x, y, z); return m


def R(axe, deg):
    a = _n(axe); c, s = math.cos(rad(deg)), math.sin(rad(deg)); x, y, z = a
    m = np.eye(4)
    m[:3, :3] = [[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                 [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                 [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]]
    return m


def E(x, y=None, z=None):
    m = np.eye(4); m[0, 0] = x; m[1, 1] = x if y is None else y; m[2, 2] = x if z is None else z; return m


MIROIR = E(-1, 1, 1)


def app(m, p):
    p = np.asarray(p, float); return p @ m[:3, :3].T + m[:3, 3]


# ===================================================================== contours (listes de points 2D, sens direct)
def contour(l, h, r=0, n=2, cx=0, cy=0):
    """rectangle à coins arrondis (n pans par coin)"""
    a, b = l / 2, h / 2
    if r <= 0:
        return np.array([[cx - a, cy - b], [cx + a, cy - b], [cx + a, cy + b], [cx - a, cy + b]], float)
    r = min(r, a, b); p = []
    for (x, y, t0) in ((-a + r, -b + r, 180), (a - r, -b + r, 270), (a - r, b - r, 0), (-a + r, b - r, 90)):
        for i in range(n + 1):
            t = rad(t0 + 90 * i / n); p.append((cx + x + r * math.cos(t), cy + y + r * math.sin(t)))
    return np.array(p)


def cercle(r, n=16, cx=0, cy=0, a0=0):
    t = np.arange(n) / n * 2 * np.pi + rad(a0)
    return np.stack([cx + r * np.cos(t), cy + r * np.sin(t)], 1)


def decale(c, d):
    """contour rentré de d (convexe ou presque)"""
    c = np.asarray(c, float); e = np.roll(c, -1, 0) - c; e /= np.maximum(np.linalg.norm(e, axis=1), 1e-9)[:, None]
    n = np.stack([-e[:, 1], e[:, 0]], 1); n0 = np.roll(n, 1, 0); b = n + n0; k = np.maximum(1 + (n * n0).sum(1), 0.35)
    return c + d * b / k[:, None]


def arrondir(pts, r, n=3):
    """polygone quelconque dont chaque coin est arrondi ; r : rayon ou liste"""
    pts = np.asarray(pts, float); N = len(pts); out = []
    for i in range(N):
        p, a, b = pts[i], pts[i - 1], pts[(i + 1) % N]; u, v = _n(a - p), _n(b - p)
        ri = r[i] if hasattr(r, '__len__') else r
        t = math.acos(np.clip(u @ v, -1, 1)); d = min(ri / max(math.tan(t / 2), 1e-6), np.linalg.norm(a - p) * 0.48, np.linalg.norm(b - p) * 0.48)
        p0, p1 = p + u * d, p + v * d
        for k in range(n + 1):
            s = k / n; out.append((1 - s) ** 2 * p0 + 2 * s * (1 - s) * p + s * s * p1)
    return np.array(out)


def trianguler(p):
    """oreilles ; p : points 2D ; rend des triplets d’indices (même sens que p)"""
    p = np.asarray(p, float); ix = list(range(len(p))); out = []
    aire = 0.5 * np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1]); s = 1 if aire > 0 else -1

    def cr(a, b, c): return s * ((p[b, 0] - p[a, 0]) * (p[c, 1] - p[a, 1]) - (p[b, 1] - p[a, 1]) * (p[c, 0] - p[a, 0]))
    while len(ix) > 3:
        best, bq = None, -1
        for k in range(len(ix)):
            a, b, c = ix[k - 1], ix[k], ix[(k + 1) % len(ix)]; ar = cr(a, b, c)
            if ar <= 1e-14: continue
            if any(cr(a, b, q) > -1e-15 and cr(b, c, q) > -1e-15 and cr(c, a, q) > -1e-15 for q in ix if q not in (a, b, c)): continue
            q = ar / (np.sum((p[a] - p[b]) ** 2) + np.sum((p[b] - p[c]) ** 2) + np.sum((p[c] - p[a]) ** 2))
            if q > bq: best, bq = k, q
        if best is None: best = 0
        out.append((ix[best - 1], ix[best], ix[(best + 1) % len(ix)])); ix.pop(best)
    out.append(tuple(ix)); return out


# ===================================================================== maillage
class Maille:
    """moule : sommets partagés, faces avec coordonnées de patron (mètres) par coin ; une « carte » = un morceau de patron d’une matière"""

    def __init__(s):
        s.v, s.f, s.uv, s.c, s.us, s.cartes = [], [], [], [], [], []

    # ---------------- bas niveau
    def carte(s, mat, dens=1.0, lum=1.0, nom=None, lampe=0, plan=False):
        s.cartes.append({'mat': mat, 'dens': dens, 'lum': lum, 'nom': nom, 'lampe': lampe, 'plan': plan}); return len(s.cartes) - 1

    def som(s, p):
        s.v.append((float(p[0]), float(p[1]), float(p[2]))); return len(s.v) - 1

    def face(s, idx, uv, c, use=0.0):
        s.f.append(tuple(idx)); s.uv.append([(float(a), float(b)) for a, b in uv]); s.c.append(c); s.us.append(use)

    def ajoute(s, o, m=None, mats=None):
        """fond un autre moule dans celui-ci"""
        m = np.eye(4) if m is None else m; b, k = len(s.v), len(s.cartes); inv = np.linalg.det(m[:3, :3]) < 0
        s.v += [tuple(q) for q in app(m, np.array(o.v))]
        for ca in o.cartes:
            ca = dict(ca); ca['mat'] = (mats or {}).get(ca['mat'], ca['mat']); s.cartes.append(ca)
        for f, uv, c, u in zip(o.f, o.uv, o.c, o.us):
            s.f.append(tuple(b + i for i in (f[::-1] if inv else f))); s.uv.append(uv[::-1] if inv else list(uv)); s.c.append(c + k); s.us.append(u)
        return s

    # ---------------- formes
    def anneaux(s, boucles, mat, genres=None, fond=None, tete=None, dens=1.0, lum=1.0, use=None, repere_plan=None, ouvert=False, lampe=0, mats=None):
        """boucles : liste de boucles (N points 3D) reliées de proche en proche. genres[k] : 'p' bande à plat (patron = x, y), 'b' bande déroulée.
        tete : ferme la dernière boucle (True ou matière) ; fond : ferme la première."""
        B = [np.asarray(b, float) for b in boucles]; N = len(B[0]); K = len(B) - 1
        rp = repere_plan if repere_plan is not None else np.eye(4); inv = np.linalg.inv(rp)
        if genres is None:
            genres = ''
            for k in range(K):
                a, b = app(inv, B[k]), app(inv, B[k + 1]); d = b - a; genres += 'p' if np.abs(d[:, :2]).mean() >= np.abs(d[:, 2]).mean() * 0.8 else 'b'
        ids = [[s.som(p) for p in b] for b in B]; av = None; cc = None; vv = 0.0
        M = N if not ouvert else N - 1
        for k in range(K):
            mk = mats[k] if mats else mat
            if genres[k] != av or (mats and k and mats[k] != mats[k - 1]):
                cc = s.carte(mk, dens, lum, plan=genres[k] == 'p'); vv = 0.0; av = genres[k]
            a, b = B[k], B[k + 1]; dv = float(np.linalg.norm(b - a, axis=1).mean())
            if av == 'p':
                ua, ub = app(inv, a)[:, :2], app(inv, b)[:, :2]
            else:
                m = (a + b) / 2; pas = np.linalg.norm(np.roll(m, -1, 0) - m, axis=1); u = np.concatenate([[0], np.cumsum(pas)])
            for i in range(M):
                j = (i + 1) % N
                uv = [ua[i], ua[j], ub[j], ub[i]] if av == 'p' else [(u[i], vv), (u[i + 1], vv), (u[i + 1], vv + dv), (u[i], vv + dv)]
                s.face((ids[k][i], ids[k][j], ids[k + 1][j], ids[k + 1][i]), uv, cc, use[k] if use else 0.0)
            vv += dv
        for w, bo, quoi in ((-1, B[-1], tete), (0, B[0], fond)):
            if not quoi: continue
            q = app(inv, bo); c = s.carte(quoi if isinstance(quoi, str) else mat, dens, lum, lampe=lampe, plan=True) if (w == 0 or genres[-1] != 'p' or isinstance(quoi, str) or lampe) else cc
            for t in trianguler(q[:, :2]):
                t = t if w == -1 else t[::-1]
                s.face([ids[w][i] for i in t], [q[i, :2] for i in t], c)
        return ids

    def plaque(s, c, ep, mat, ch=0.001, z0=0.0, flanc=True, dens=1.0, lum=1.0, face=None, lampe=0, use=0.6):
        """contour extrudé vers +z avec chanfrein ; face : autre matière pour le dessus"""
        c = np.asarray(c, float); f = lambda q, z: np.column_stack([q, np.full(len(q), z)])
        bo = ([f(c, z0)] if flanc else []) + [f(c, z0 + ep - ch), f(decale(c, ch), z0 + ep)]
        return s.anneaux(bo, mat, ('b' if flanc else '') + 'p', tete=face or True, dens=dens, lum=lum, lampe=lampe, use=([0.0] if flanc else []) + [use])

    def cadre(s, ext, inte, ep, creux, mat, ch=0.0015, z0=0.0, biseau=None, dens=1.0, lum=1.0, mat2=None):
        """cadre : contour extérieur, contour intérieur (même nombre de points), épaisseur, profondeur du bord intérieur"""
        f = lambda q, z: np.column_stack([q, np.full(len(q), z)]); bi = ch if biseau is None else biseau
        return s.anneaux([f(ext, z0), f(ext, z0 + ep - ch), f(decale(ext, ch), z0 + ep), f(decale(inte, -bi), z0 + ep), f(inte, z0 + ep - (bi if bi < creux else creux)), f(inte, z0 + ep - creux)],
                         mat, 'bpppb', dens=dens, lum=lum, use=[0, 0.7, 0, 0.4, 0], mats=[mat, mat, mat, mat2 or mat, mat2 or mat])

    def tour(s, prof, n, mat, dens=1.0, lum=1.0, creneaux=0, k=0.0, de=None, a0=0.0, lampe=0, use=None, mats=None, tete=True, fond=False):
        """tournage autour de z : prof = [(rayon, z)…] du pied vers la tête ; creneaux : cannelures de profondeur k sur les anneaux de[0]..de[1]"""
        bo = []
        for i, (r, z) in enumerate(prof):
            t = np.arange(n) / n * 2 * np.pi + rad(a0); rr = np.full(n, max(r, 1e-5))
            if creneaux and de[0] <= i <= de[1]: rr = r * (1 - k * (0.5 + 0.5 * np.sign(np.cos(t * creneaux))))
            bo.append(np.column_stack([rr * np.cos(t), rr * np.sin(t), np.full(n, z)]))
        return s.anneaux(bo, mat, tete=tete, fond=fond, dens=dens, lum=lum, lampe=lampe, use=use, mats=mats)

    def tube(s, pts, a, b, n, mat, ref=(0, 1, 0), bouts=True, dens=1.0, lum=1.0, sec=None, ferme=False):
        """tube de section elliptique (demi-axes a, b, constants ou par point) le long de pts ; sec : section propre (N×2, unité)"""
        P = np.asarray(pts, float); K = len(P)
        a = np.full(K, a, float) if np.isscalar(a) else np.asarray(a, float); b = np.full(K, b, float) if np.isscalar(b) else np.asarray(b, float)
        S = cercle(1, n, a0=180 / n) if sec is None else np.asarray(sec, float); bo = []; x = _n(ref)
        for i in range(K):
            t = _n((P[(i + 1) % K] - P[i - 1]) if ferme else P[min(i + 1, K - 1)] - P[max(i - 1, 0)])
            y = _n(np.cross(t, x)); x = np.cross(y, t)
            bo.append(P[i] + np.outer(S[:, 0] * a[i], x) + np.outer(S[:, 1] * b[i], y))
        if ferme: bo.append(bo[0].copy())
        t0, t1 = _n(P[1] - P[0]), _n(P[-1] - P[-2]); ids = s.anneaux(bo, mat, 'b' * (len(bo) - 1), dens=dens, lum=lum)
        if bouts and not ferme:
            for w, bb, t in ((-1, bo[-1], t1), (0, bo[0], t0)):
                r = repere((0, 0, 0), np.cross((0.3, 1, 0.2), t), np.cross(t, np.cross((0.3, 1, 0.2), t))); q = app(np.linalg.inv(r), bb)[:, :2]; c = s.carte(mat, dens, lum)
                for tr in trianguler(q):
                    tr = tr if w == -1 else tr[::-1]; s.face([ids[w][i] for i in tr], [q[i] for i in tr], c)
        return ids

    def nappe(s, G, mat, dens=1.0, lum=1.0, inverse=False, boucle=False, nom=None, use=0.0, coupe=None):
        """grille R × C de points ; patron = longueurs moyennes ; coupe : colonnes où commencer une nouvelle carte"""
        G = np.asarray(G, float); Rn, C = G.shape[:2]; du = np.linalg.norm(np.diff(G, axis=1), axis=2).mean(0); dv = np.linalg.norm(np.diff(G, axis=0), axis=2).mean(1)
        u, v = np.concatenate([[0], np.cumsum(du)]), np.concatenate([[0], np.cumsum(dv)])
        ids = [[s.som(G[r, c]) for c in range(C)] for r in range(Rn)]
        if boucle:
            for r in range(Rn): ids[r][C - 1] = ids[r][0]
        co = sorted(set([0] + list(coupe or [])))
        for q, c0 in enumerate(co):
            cc = s.carte(mat, dens, lum, nom)
            for r in range(Rn - 1):
                for c in range(c0, co[q + 1] if q + 1 < len(co) else C - 1):
                    f = [ids[r][c], ids[r][c + 1], ids[r + 1][c + 1], ids[r + 1][c]]; w = [(u[c], v[r]), (u[c + 1], v[r]), (u[c + 1], v[r + 1]), (u[c], v[r + 1])]
                    if inverse: f, w = f[::-1], w[::-1]
                    s.face(f, w, cc, use)
        return ids

    def boite(s, c, l, mat, ch=0.004, sans='', dens=1.0, lum=1.0, rayon=None, n=1):
        """parallélépipède chanfreiné, centre c, dimensions l ; sans : faces ôtées (« -z »)"""
        r = rayon if rayon is not None else ch; k = contour(l[0], l[1], r, n, c[0], c[1]) if r else contour(l[0], l[1], 0, 1, c[0], c[1])
        f = lambda q, z: np.column_stack([q, np.full(len(q), z)]); a, b = c[2] - l[2] / 2, c[2] + l[2] / 2
        if '-z' in sans: bo, g = [f(k, a), f(k, b - ch), f(decale(k, ch), b)], 'bp'
        else: bo, g = [f(decale(k, ch), a), f(k, a + ch), f(k, b - ch), f(decale(k, ch), b)], 'pbp'
        return s.anneaux(bo, mat, g, tete=True, fond='-z' not in sans, dens=dens, lum=lum, use=[0.5] * (len(bo) - 1) if len(bo) == 4 else [0, 0.5])

    def coussin(s, l, h, e, mat, bombe=0.02, r=0.03, nx=6, ny=6, dens=1.0, lum=1.0, creuse=0.0, plis=0.0, doux=False):
        """coussin rembourré posé en z = 0 : bords ronds, dessus bombé, creusé au milieu (creuse) """
        def f(u, v):
            a, b = abs(u), abs(v); q = 2.6 if doux else 4; k = (max(0, 1 - a ** q) * max(0, 1 - b ** q)) ** 0.5
            return (u * l / 2 * (1 - 0.0), v * h / 2, e * 0.35 + (e * 0.65 + bombe) * k ** 0.55 - creuse * math.cos(u * 1.57) ** 2 * math.cos(v * 1.4) + plis * math.sin(v * 9) * k)
        w = lambda n: np.sin(np.linspace(-1, 1, n + 1) * math.pi / 2)
        G = [[f(u, v) for u in w(nx)] for v in w(ny)]; ids = s.nappe(G, mat, dens=dens, lum=lum); bord = ids[0][:-1] + [q[-1] for q in ids[:-1]] + ids[-1][:0:-1] + [q[0] for q in ids[:0:-1]]
        bas = [(s.v[i][0] * 0.985, s.v[i][1] * 0.985, 0.0) for i in bord]; d = [s.som(p) for p in bas]; c = s.carte(mat, dens * 0.8, lum * 0.8); u = 0.0
        for k in range(len(bord)):
            j = (k + 1) % len(bord); a, b = np.array(s.v[bord[k]]), np.array(s.v[bord[j]]); q = float(np.linalg.norm(b - a)); s.face((d[k], d[j], bord[j], bord[k]), [(u, 0), (u + q, 0), (u + q, a[2]), (u, a[2])], c); u += q
        return ids

    # ---------------- sortie
    def tableaux(s):
        """triangles : sommets, indices par coin, uv, carte, usure, normales par coin (pondérées par la surface, arêtes > 62° vives)"""
        V = np.array(s.v, float); tri, uv, ca, us, fa = [], [], [], [], []
        for k, (f, w, c, u) in enumerate(zip(s.f, s.uv, s.c, s.us)):
            q = [(0, 1, 2)] if len(f) == 3 else [(0, 1, 2), (0, 2, 3)]
            if len(f) == 4:   # coupe par la plus courte diagonale
                p = V[list(f)]
                if np.sum((p[0] - p[2]) ** 2) > np.sum((p[1] - p[3]) ** 2) * 1.0001: q = [(0, 1, 3), (1, 2, 3)]
            for t in q:
                p = V[[f[i] for i in t]]; ar = np.linalg.norm(np.cross(p[1] - p[0], p[2] - p[0]))
                if ar < 1e-10: continue
                tri.append([f[i] for i in t]); uv.append([w[i] for i in t]); ca.append(c); us.append(u); fa.append(k)
        tri = np.array(tri, int); uv = np.array(uv, float); ca = np.array(ca, int); us = np.array(us, float); fa = np.array(fa)
        e = np.cross(V[tri[:, 1]] - V[tri[:, 0]], V[tri[:, 2]] - V[tri[:, 0]]); ar = np.linalg.norm(e, axis=1); fn = e / ar[:, None]
        # normale et surface de la face entière (les deux triangles d’un quadrilatère comptent ensemble)
        nf = fa.max() + 1; Sn = np.zeros((nf, 3)); np.add.at(Sn, fa, e); Sa = np.linalg.norm(Sn, axis=1); Sn /= np.maximum(Sa, 1e-15)[:, None]
        fn2 = Sn[fa]; wa = Sa[fa]
        cle = np.unique(np.round(V / 2e-5).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1)     # sommets confondus = même point
        inc = {}
        for t in range(len(tri)):
            for k in range(3): inc.setdefault(cle[tri[t, k]], []).append((t, k))
        N = np.zeros((len(tri), 3, 3)); lim = math.cos(rad(62))
        for lst in inc.values():
            ts = np.array([t for t, _ in lst]); n = fn2[ts]; d = n @ n.T
            ang = []
            for t, k in lst:
                p = V[tri[t]]; a, b = p[(k + 1) % 3] - p[k], p[(k + 2) % 3] - p[k]; ang.append(math.acos(np.clip(a @ b / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-15), -1, 1)))
            w = wa[ts] * np.array(ang); m = (d > lim) * w[None, :]; q = m @ n; q /= np.maximum(np.linalg.norm(q, axis=1), 1e-12)[:, None]
            for (t, k), v in zip(lst, q): N[t, k] = v
        return {'v': V, 'tri': tri, 'uv': uv, 'carte': ca, 'use': us, 'n': N, 'fn': fn, 'aire': ar / 2}

    def retourner(s):
        """met l’endroit à l’envers (le jeu n’affiche que l’endroit des faces : voir l’étape « sens »)"""
        s.f = [tuple(f[::-1]) for f in s.f]; s.uv = [w[::-1] for w in s.uv]; s._fini = None; return s

    def fini(s):
        """sommets uniques (position, normale, patron, carte) prêts pour la carte graphique"""
        if getattr(s, '_fini', None): return s._fini
        t = s.tableaux(); P = t['v'][t['tri']].reshape(-1, 3); N = t['n'].reshape(-1, 3); U = t['uv'].reshape(-1, 2); C = np.repeat(t['carte'], 3)
        k = np.column_stack([np.round(P / 1e-5), np.round(N * 90), np.round(U / 1e-5), C]).astype(np.int64)
        _, i, inv = np.unique(k, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1)
        # ordre de première rencontre : les indices se compressent mieux
        prem = np.full(len(i), 1 << 60); np.minimum.at(prem, inv, np.arange(len(inv))); o = np.argsort(prem); rang = np.empty_like(o); rang[o] = np.arange(len(o)); i = i[o]
        s._fini = {'p': P[i], 'n': N[i], 'uv': U[i], 'c': C[i], 'ix': rang[inv].reshape(-1, 3), 'use': t['use'], 'ctri': t['carte']}
        return s._fini



# ===================================================================== le poste
class Poste:
    def __init__(s, nom, larg=2048, haut=2048, dens=900.0, larg_lum=2048, haut_lum=2048, dens_lum=330.0):
        s.nom, s.larg, s.haut, s.dens, s.ll, s.hl, s.dl = nom, larg, haut, dens, larg_lum, haut_lum, dens_lum
        s.moules, s.inst, s.pieces, s.vitres, s.ecrans, s.textes, s.peintures, s.lampes, s.meta = {}, [], [], [], [], [], {}, [], {}
        s.facteur = {}                        # densité de la peinture par moule (motif de nom → facteur) : fort devant le pilote, faible derrière
        s.variante = 2                        # pièces marquées var=n : seulement dans la variante n (deux ou quatre moteurs)

    def moule(s, nom, M, peinture=None):
        s.moules[nom] = M
        if peinture: s.peintures[nom] = peinture
        return nom

    def fixe(s, nom, M, m=None, peinture=None, miroir=False, teinte=1.0, piece=-1, petit=False):
        """pièce posée une fois (et son reflet) : lumière en carte, ou par sommet si petit"""
        m = np.eye(4) if m is None else m
        if nom not in s.moules: s.moule(nom, M, peinture)
        s.inst.append({'moule': nom, 'm': m, 'piece': piece, 'teinte': teinte, 'carte': not petit})
        if miroir: s.inst.append({'moule': nom, 'm': MIROIR @ m, 'piece': piece, 'teinte': teinte, 'carte': not petit})
        return m

    def pose(s, nom, m, piece=-1, teinte=1.0):
        if nom not in s.moules: raise KeyError(nom)
        s.inst.append({'moule': nom, 'm': m, 'piece': piece, 'teinte': teinte, 'carte': False}); return m

    def piece(s, nom, genre='rot', m=None, axe=(1, 0, 0), pivot=(0, 0, 0), de=0.0, a=1.0, cle=None, etats=None, **plus):
        """pièce mobile ou voyant. genre : rot (degrés), trans (mètres), voyant. m : repère où axe et pivot sont donnés"""
        m = np.eye(4) if m is None else m
        p = {'nom': nom, 'genre': genre, 'axe': [round(float(q), 5) for q in _n(m[:3, :3] @ np.asarray(axe, float))], 'pivot': [round(float(q), 5) for q in app(m, pivot)], 'de': de, 'a': a}
        if cle: p['cle'] = cle
        if etats: p['etats'] = etats
        p.update(plus); s.pieces.append(p); return len(s.pieces) - 1

    def vitre(s, nom, pts, groupe): s.vitres.append({'nom': nom, 'pts': np.asarray(pts, float), 'groupe': groupe})

    def ecran(s, nom, m, l, h, piece=-1, uv=(0, 0, 1, 1), z=0.0, rond=False, passif=False):
        """passif : instrument à aiguilles, imprimé et éclairé par la cabine, qui n’émet rien la nuit"""
        s.ecrans.append({'nom': nom, 'm': m @ T(0, 0, z), 'l': l, 'h': h, 'uv': uv, 'piece': piece, 'rond': int(rond), 'passif': int(passif)})
        if passif:                                                                                             # deux points témoins, invisibles : la lumière cuite du haut et du bas du cadran
            s.ecrans[-1]['temoins'] = len(s.textes)
            for k in (0.3, -0.3): s.trait(m @ T(0, 0, z), [(-0.0001, h * k), (0.0001, h * k)], 0.0002, (16, 16, 16), 0.0004, 0)

    def texte(s, m, t, x, y, h=0.003, coul=(235, 238, 240), al='c', z=0.0004, piece=-1, gras=600, lum=1.0, angle=0, larg=None):
        """étiquette : x, y centre (ou bord : al 'g'/'d') de la ligne, h hauteur des capitales, lum éclat du rétro-éclairage"""
        s.textes.append({'m': m @ T(x, y, z) @ R((0, 0, 1), angle), 't': t, 'h': h, 'coul': coul, 'al': al, 'piece': piece, 'gras': gras, 'lum': lum, 'larg': larg})

    def trait(s, m, pts, e=0.0005, coul=(200, 204, 206), z=0.0004, lum=0.8):
        """trait fin sérigraphié (accolades, cadres) : un quadrilatère par segment"""
        for a, b in zip(pts[:-1], pts[1:]): s.textes.append({'m': m, 'trait': (a, b), 'e': e, 'coul': coul, 'z': z, 'lum': lum, 'piece': -1})

    # ----------------------------------------------------------------- rangement des cartes
    def ranger(s):
        """donne à chaque carte sa place dans l’atlas de matière, et à chaque carte posée sa place dans la carte de lumière"""
        bo, ref = [], []
        for nom in s.moules:
            M = s.moules[nom]; f = M.fini(); M.pl = []
            for c, ca in enumerate(M.cartes):
                k = f['c'] == c
                if not k.any(): M.pl.append(None); continue
                u = f['uv'][k]; a, b = u.min(0), u.max(0); M.pl.append({'a': a, 'b': b})
        util = {i['moule'] for i in s.inst}
        for nom in s.moules:
            if nom not in util: print('  moule jamais posé :', nom); continue
            for c, p in enumerate(s.moules[nom].pl):
                if p is None: continue
                d = s.dens * s.moules[nom].cartes[c]['dens'] * next((v for q, v in s.facteur.items() if fnmatch.fnmatch(nom, q)), 1.0); w, h = (p['b'] - p['a']) * d; bo.append((w, h)); ref.append((nom, c, p, d))
        pos, k, plein = ranger_boites(bo, s.larg, s.haut, MARGE, tour=True); print('atlas : %d cartes, densité ×%.3f → %.2f mm/point, plein à %.0f %%' % (len(bo), k, 1000 / (s.dens * k), plein * 100))
        for (nom, c, p, d), (x, y, w, h, t) in zip(ref, pos): p['A'] = (x, y, w, h, t, d * k)
        bo, ref = [], []
        for i, it in enumerate(s.inst):
            if not it['carte']: continue
            it['pl'] = {}
            for c, p in enumerate(s.moules[it['moule']].pl):
                if p is None: continue
                d = s.dl * s.moules[it['moule']].cartes[c]['lum']; w, h = (p['b'] - p['a']) * d; bo.append((w, h)); ref.append((i, c, p, d))
        pos, k, plein = ranger_boites(bo, s.ll, s.hl, MARGE, tour=True); print('lumière : %d cartes, densité ×%.3f → %.2f mm/point, pleine à %.0f %%' % (len(bo), k, 1000 / (s.dl * k), plein * 100))
        for (i, c, p, d), (x, y, w, h, t) in zip(ref, pos): s.inst[i]['pl'][c] = (x, y, w, h, t, d * k)

    @staticmethod
    def vers(p, pl, uv):
        """patron (mètres) → pixels dans une carte rangée"""
        x, y, w, h, t, d = pl; q = (uv - p['a']) * d; mx, my = MARGE, MARGE
        if not t: return np.stack([x + mx + q[..., 0], y + my + (p['b'][1] - p['a'][1]) * d - q[..., 1]], -1)
        return np.stack([x + w - mx - (p['b'][1] - p['a'][1]) * d + q[..., 1], y + my + q[..., 0]], -1)

    def stats(s):
        tr = ve = 0; par = {}
        for i in s.inst:
            if i.get('var') not in (None, s.variante): continue
            f = s.moules[i['moule']].fini(); n = len(f['ix']); tr += n; ve += len(f['p']); a = par.setdefault(i['moule'], [0, 0]); a[0] += 1; a[1] += n
        print('triangles %d, sommets %d, instances %d, pièces %d, écrans %d, étiquettes %d' % (tr, ve, len(s.inst), len(s.pieces), len(s.ecrans), len(s.textes)))
        for k, (n, t) in sorted(par.items(), key=lambda q: -q[1][1])[:int(os.environ.get('TOP', '30'))]: print('   %-26s ×%-4d %6d' % (k, n, t))
        return tr, ve


def ranger_boites(bo, W, H, marge, tour=True):
    """range des rectangles (l, h en pixels) dans W × H par lignes d’horizon ; rend positions, facteur d’échelle, remplissage"""
    bo = np.maximum(np.asarray(bo, float), 0.5)

    def essai(k):
        q = [(max(3, int(math.ceil(w * k)) + 2 * marge + 1), max(3, int(math.ceil(h * k)) + 2 * marge + 1), i) for i, (w, h) in enumerate(bo)]
        q = [((h, w, i, True) if tour and h > w else (w, h, i, False)) for w, h, i in q]; q.sort(key=lambda r: (-r[1], -r[0]))
        hor = [(0, 0, W)]; out = [None] * len(q)                       # segments d’horizon : x, y, largeur
        for w, h, i, t in q:
            if w > W: return None
            best = None
            for a in range(len(hor)):
                x = hor[a][0]
                if x + w > W: break
                y, r, b = 0, w, a
                while r > 0: y = max(y, hor[b][1]); r -= hor[b][2]; b += 1
                if y + h > H: continue
                perdu = sum(max(0, y - hh[1]) * min(hh[2], w) for hh in hor[a:b])
                n = (y + h, perdu, x)
                if best is None or n < best[0]: best = (n, x, y)
            if best is None: return None
            _, x, y = best; out[i] = (x, y, w, h, t); nh = []
            for sx, sy, sl in hor:
                if sx + sl <= x or sx >= x + w: nh.append((sx, sy, sl)); continue
                if sx < x: nh.append((sx, sy, x - sx))
                if sx + sl > x + w: nh.append((x + w, sy, sx + sl - x - w))
            nh.append((x, y + h, w)); nh.sort(); hor = []
            for g in nh:
                if hor and hor[-1][1] == g[1]: hor[-1] = (hor[-1][0], g[1], hor[-1][2] + g[2])
                else: hor.append(g)
        return out
    a, b, res = 0.05, 1.6, None
    for _ in range(11):
        k = (a + b) / 2; r = essai(k)
        if r: a, res, kk = k, r, k
        else: b = k
    if res is None: raise RuntimeError('rien ne tient dans la carte')
    return res, kk, float(sum(w * h for _, _, w, h, _ in res)) / W / H


# ===================================================================== matières et peinture
def lin(c): c = np.asarray(c, float); return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def srgb(c): c = np.clip(np.asarray(c, float), 0, 1); return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


class Photos:
    """photos CC0 : lues une fois, réduites à la densité demandée, répétées"""
    def __init__(s): s.c = {}

    def lire(s, nom, quoi):
        from PIL import Image
        k = (nom, quoi)
        if k not in s.c:
            f = os.path.join(MATIERES, nom, '%s_1K-JPG_%s.jpg' % (nom, quoi))
            im = Image.open(f); im = im.convert('RGB') if quoi == 'Color' else im.convert('L') if im.mode != 'I;16' else im.point(lambda v: v / 256).convert('L')
            s.c[k] = im
        return s.c[k]

    def tuile(s, nom, quoi, n):
        from PIL import Image
        k = (nom, quoi, n)
        if k not in s.c:
            a = np.asarray(s.lire(nom, quoi).resize((n, n), Image.LANCZOS), float) / 255
            s.c[k] = a
        return s.c[k]


PH = Photos()
"""matière : coul (sRGB 0-255), photo, taille (m) de la photo, force du motif, rugosité (moyenne, contraste), relief (m), metal, usure : couleur mise à nu,
force ; sale : salissure des creux et grandes nuances ;
eclats : (photo, taille, couleur, force) peinture écaillée ; taches : (couleur, force) crasse des peintures anciennes"""
MAT = {}


def matiere(nom, coul, photo=None, taille=0.3, force=0.6, rug=(0.6, 0.3), relief=0.0002, metal=0.0, usure=None, sale=0.25, alea=0.04, eclats=None, taches=None):
    """eclats : (photo, taille, couleur mise à nu, force) — peinture écaillée d’après l’opacité d’une photo CC0, plus dense sur les arêtes marquées « use »"""
    MAT[nom] = dict(coul=lin(np.array(coul) / 255.0), photo=photo, taille=taille, force=force, rug=rug, relief=relief, metal=metal, usure=usure, sale=sale, alea=alea, eclats=eclats, taches=taches)


def bruit(h, w, pas, g, graine):
    """bruit doux de période « pas » pixels, moyenne 0, amplitude ≈ 1"""
    from PIL import Image
    r = np.random.default_rng(graine); a = r.random((max(2, int(h / pas) + 3), max(2, int(w / pas) + 3))).astype(np.float32)
    im = Image.fromarray(a).resize((int(a.shape[1] * pas) + 1, int(a.shape[0] * pas) + 1), Image.BICUBIC); q = np.asarray(im)[:h, :w]
    return (q - 0.5) * 2 * g


class Dessin:
    """peinture d’un panneau, en mètres dans son plan : couches couleur, relief (µm), rugosité, métal ; suréchantillonnée ×3"""
    S = 3

    def __init__(s, p, k):
        from PIL import Image, ImageDraw
        s.a, s.b, s.k = p['a'], p['b'], k * s.S; s.w = max(1, int(math.ceil((s.b[0] - s.a[0]) * k)) + 1) * s.S; s.h = max(1, int(math.ceil((s.b[1] - s.a[1]) * k)) + 1) * s.S
        s.C = Image.new('RGBA', (s.w, s.h), (0, 0, 0, 0)); s.H = Image.new('L', (s.w, s.h), 128); s.Ru = Image.new('LA', (s.w, s.h), (0, 0)); s.M = Image.new('LA', (s.w, s.h), (0, 0))
        s.dc, s.dh, s.dr, s.dm = (ImageDraw.Draw(q) for q in (s.C, s.H, s.Ru, s.M)); s.r = np.random.default_rng(7)

    def x(s, x): return (x - s.a[0]) * s.k

    def y(s, y): return (s.b[1] - y) * s.k

    def _(s, f, coul=None, creux=None, rug=None, metal=None, op=255):
        if coul is not None: f(s.dc, tuple(int(q) for q in coul[:3]) + (int(op if len(coul) < 4 else coul[3]),))
        if creux is not None: f(s.dh, int(np.clip(128 + creux * 1e6 / 5, 0, 255)))      # 5 µm par cran, ±0,64 mm
        if rug is not None: f(s.dr, (int(rug * 255), 255))
        if metal is not None: f(s.dm, (int(metal * 255), 255))

    def rect(s, x0, y0, x1, y1, coul=None, r=0, bord=0, **o):
        q = [min(s.x(x0), s.x(x1)), min(s.y(y0), s.y(y1)), max(s.x(x0), s.x(x1)), max(s.y(y0), s.y(y1))]
        if bord: s._(lambda d, c: d.rounded_rectangle(q, r * s.k, outline=c, width=max(1, int(round(bord * s.k)))), coul, **o)
        else: s._(lambda d, c: d.rounded_rectangle(q, r * s.k, fill=c), coul, **o)

    def ligne(s, pts, e, coul=None, **o):
        q = [(s.x(a), s.y(b)) for a, b in pts]; s._(lambda d, c: d.line(q, fill=c, width=max(1, int(round(e * s.k))), joint='curve'), coul, **o)

    def rond(s, x, y, r, coul=None, bord=0, **o):
        q = [s.x(x) - r * s.k, s.y(y) - r * s.k, s.x(x) + r * s.k, s.y(y) + r * s.k]
        if bord: s._(lambda d, c: d.ellipse(q, outline=c, width=max(1, int(round(bord * s.k)))), coul, **o)
        else: s._(lambda d, c: d.ellipse(q, fill=c), coul, **o)

    def poly(s, pts, coul=None, **o):
        q = [(s.x(a), s.y(b)) for a, b in pts]; s._(lambda d, c: d.polygon(q, fill=c), coul, **o)

    def rainure(s, pts, e=0.0009, prof=0.0005):
        """joint entre deux tôles : creux sombre, lèvres claires"""
        s.ligne(pts, e * 2.0, (0, 0, 0, 55)); s.ligne(pts, e, (6, 6, 7), creux=-prof, rug=0.9)

    def vis(s, x, y, r=0.0024, tete='croix'):
        """vis à tête fraisée, un peu brillante, fente au hasard"""
        a = s.r.random() * math.pi; g = int(105 + 50 * s.r.random())
        s.rond(x, y, r * 1.35, (0, 0, 0, 120), creux=-0.0003); s.rond(x, y, r, (g, g, g + 3), creux=0.00005, rug=0.32, metal=0.9)
        for t in ((a, a + math.pi / 2) if tete == 'croix' else (a,)):
            c, q = math.cos(t) * r * 0.62, math.sin(t) * r * 0.62; s.ligne([(x - c, y - q), (x + c, y + q)], r * 0.32, (16, 16, 17), creux=-0.0004, rug=0.9, metal=0)

    def quart(s, x, y, r=0.0042):
        """fixation quart de tour des façades d’équipement"""
        s.rond(x, y, r * 1.2, (8, 8, 9), creux=-0.0004); s.rond(x, y, r, (58, 59, 61), creux=0.0001, rug=0.35, metal=0.75); a = s.r.random() * math.pi
        c, q = math.cos(a) * r * 0.8, math.sin(a) * r * 0.8; s.ligne([(x - c, y - q), (x + c, y + q)], r * 0.34, (10, 10, 11), creux=-0.0005, rug=0.9, metal=0)

    def trous(s, x0, y0, x1, y1, pas, r, rond=None):
        """grille perforée (haut-parleur, aération)"""
        j, y = 0, y0
        while y <= y1:
            x = x0 + (pas / 2 if j % 2 else 0)
            while x <= x1:
                if rond is None or (x - rond[0]) ** 2 + (y - rond[1]) ** 2 < rond[2] ** 2: s.rond(x, y, r, (3, 3, 4), creux=-0.0006, rug=1.0, metal=0)
                x += pas
            y += pas * 0.866; j += 1

    def couture(s, pts, pas=0.006, fil=(120, 112, 98), e=0.0011):
        """surpiqûre : points de fil dans un léger creux"""
        P = np.asarray(pts, float); s.ligne(P, e * 3.2, (0, 0, 0, 40), creux=-0.0004); d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); q = 0
        while q + pas * 0.62 < d[-1]:
            a = [np.interp(q, d, P[:, i]) for i in (0, 1)]; b = [np.interp(q + pas * 0.62, d, P[:, i]) for i in (0, 1)]; s.ligne([a, b], e, fil, creux=0.0002, rug=0.75); q += pas

    def texte(s, t, x, y, h, coul, al='c', gras=600, op=255):
        """texte peint (plaques, consignes) : pour les étiquettes nettes, préférer Poste.texte"""
        f = police(gras, h * s.k / 0.727); s.dc.text((s.x(x), s.y(y)), t, font=f, fill=tuple(coul) + (op,), anchor={'c': 'mm', 'g': 'lm', 'd': 'rm'}[al])

    def couches(s):
        from PIL import Image
        t = (s.w // s.S, s.h // s.S); f = lambda im: np.asarray(im.resize(t, Image.BOX), np.float32) / 255
        c = np.asarray(s.C, np.float32) / 255; c[..., :3] = lin(c[..., :3]) * c[..., 3:]; q = c.reshape(t[1], s.S, t[0], s.S, 4).mean((1, 3))      # moyenne linéaire, alpha prémultiplié
        h = (np.asarray(s.H, np.float32) - 128).reshape(t[1], s.S, t[0], s.S).mean((1, 3)) * 5e-6
        pm = lambda im: (lambda a: np.stack([a[..., 0] * a[..., 1], a[..., 1]], -1).reshape(t[1], s.S, t[0], s.S, 2).mean((1, 3)))(np.asarray(im, np.float32) / 255)
        return q, h, pm(s.Ru), pm(s.M)


_POL = {}


def police(gras, t):
    from PIL import ImageFont
    d = '/usr/share/fonts/opentype/inter/Inter-%s.otf' % ({500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold'}.get(gras, 'SemiBold')); t = max(4, int(round(t)))
    if (gras, t) not in _POL: _POL[gras, t] = ImageFont.truetype(d, t)
    return _POL[gras, t]


def peindre(P):
    """fabrique l’atlas : couleur (sRGB) et matière (rugosité, relief en points de texture, métal)"""
    from PIL import Image, ImageDraw, ImageFilter
    W, H = P.larg, P.haut; C = np.zeros((H, W, 3), np.float32); Ru = np.full((H, W), 0.7, np.float32); He = np.zeros((H, W), np.float32); Me = np.zeros((H, W), np.float32); pris = np.zeros((H, W), bool); gr = 0
    for nom, M in P.moules.items():
        if not getattr(M, 'pl', None): continue
        f = M.fini(); fp = P.peintures.get(nom); plus = None
        if fp:
            aire = {}
            for c, ca in enumerate(M.cartes):
                p = M.pl[c]
                if p and 'A' in p and ca.get('plan'): aire[c] = float(np.prod(p['b'] - p['a']))
            plus = max(aire, key=aire.get) if aire else max((c for c in range(len(M.cartes)) if M.pl[c]), key=lambda c: float(np.prod(M.pl[c]['b'] - M.pl[c]['a'])))
        for c, ca in enumerate(M.cartes):
            p = M.pl[c]
            if p is None or 'A' not in p: continue
            gr += 1; x, y, w, h, t, k = p['A']; m = MAT[ca['mat']]; cw, ch_ = (h, w) if t else (w, h)          # on peint droit, on tourne à la fin
            r = np.random.default_rng(gr * 7 + 3); n = max(2, int(round(m['taille'] * k))); iy, ix = np.mgrid[0:ch_, 0:cw]; oy, ox = r.integers(0, 4096, 2)
            col = np.ones((ch_, cw, 3), np.float32) * m['coul']; hh = np.zeros((ch_, cw), np.float32); ru = np.full((ch_, cw), m['rug'][0], np.float32); me = np.full((ch_, cw), m['metal'], np.float32)
            if m['photo']:
                a = lin(PH.tuile(m['photo'], 'Color', n)); mo = a.mean((0, 1)); q = a[(iy + oy) % n, (ix + ox) % n] / np.maximum(mo, 1e-3)
                g = q.mean(-1, keepdims=True); col = col * np.clip(1 + (q * 0.35 + g * 0.65 - 1) * m['force'], 0.15, 3)
                a = PH.tuile(m['photo'], 'Roughness', n); ru = ru + (a[(iy + oy) % n, (ix + ox) % n] - a.mean()) * m['rug'][1] * 2
                a = PH.tuile(m['photo'], 'Displacement', n); hh = hh + (a[(iy + oy) % n, (ix + ox) % n] - a.mean()) * m['relief'] * 2
            # grandes nuances : la main, le soleil, le chiffon
            g = bruit(ch_, cw, max(3, 0.055 * k), 1, gr) * 0.6 + bruit(ch_, cw, max(2, 0.013 * k), 1, gr + 9999) * 0.4
            col = col * (1 + g[..., None] * m['alea'] * 1.6); ru = ru + g * 0.05
            # taches : (couleur, force), crasse en nappes et mouchetures, pour les peintures anciennes
            if m.get('taches'):
                cl, fo = m['taches']; b = bruit(ch_, cw, max(3, 0.140 * k), 1, gr + 31) * 0.55 + bruit(ch_, cw, max(2, 0.030 * k), 1, gr + 32) * 0.22 + bruit(ch_, cw, max(1.5, 0.004 * k), 1, gr + 33) * 0.34
                ma = np.clip(b * 1.1 + 0.12, 0, 1) * fo; col = col * (1 - ma[..., None]) + lin(np.array(cl) / 255.0) * ma[..., None]; ru = ru + ma * 0.16
            e = 0
            # usure des arêtes : là où la matière est marquée « use »
            if m['usure'] is not None and f['use'].any():
                im = Image.new('L', (cw, ch_), 0); d = ImageDraw.Draw(im); any_ = False
                for tr, uu, cc in zip(f['ix'], f['use'], f['ctri']):
                    if cc == c and uu > 0:
                        q = P.vers(p, (0, 0, w, h, False, k), f['uv'][tr]); d.polygon([tuple(v) for v in q], fill=int(255 * uu), outline=int(255 * uu)); any_ = True
                if any_:
                    e = np.asarray(im.filter(ImageFilter.GaussianBlur(max(0.6, 0.0008 * k))), np.float32) / 255
                    b = bruit(ch_, cw, max(2, 0.018 * k), 1, gr + 77) * 0.55 + bruit(ch_, cw, max(1.5, 0.004 * k), 1, gr + 78) * 0.45
                    cl, fo = m['usure']; ma = np.clip((e * 1.15 + b * 0.8 - 1.12) * 4, 0, 1) * fo; col = col * (1 + e[..., None] * 0.10 * fo) * (1 - ma[..., None]) + lin(np.array(cl) / 255.0) * ma[..., None]
                    ru = ru * (1 - ma * 0.35) - e * 0.05; hh = hh - ma * 0.00004
            if m.get('eclats'):
                ph, ta, cl, fo = m['eclats']; ne = max(8, int(round(ta * k))); q = PH.tuile(ph, 'Opacity', ne); q = q[(iy + oy) % ne, (ix + ox) % ne]; b = bruit(ch_, cw, max(3, 0.10 * k), 1, gr + 55)
                ma = np.clip(q * np.clip(0.42 + b * 1.1 + e * 1.3, 0, 1.6) * fo, 0, 1); col = col * (1 - ma[..., None]) + lin(np.array(cl) / 255.0) * ma[..., None]; ru = ru * (1 - ma * 0.25); hh = hh - ma * 0.00006; me = me + (0.55 - me) * ma * (m['metal'] < 0.5)
            if fp and c == plus:
                D = Dessin(p, k); fp(D); qc, qh, qr, qm = D.couches(); a, b = min(ch_ - 2 * MARGE, qc.shape[0]), min(cw - 2 * MARGE, qc.shape[1])
                s_ = (slice(MARGE, MARGE + a), slice(MARGE, MARGE + b)); s2 = (slice(0, a), slice(0, b))
                col[s_] = col[s_] * (1 - qc[s2][..., 3:]) + qc[s2][..., :3]; hh[s_] += qh[s2]; ru[s_] = ru[s_] * (1 - qr[s2][..., 1]) + qr[s2][..., 0]; me[s_] = me[s_] * (1 - qm[s2][..., 1]) + qm[s2][..., 0]
            hh = hh * k                                                                                        # en points : la pente ne dépend plus de la densité
            if t: col, hh, ru, me = (np.swapaxes(q[::-1], 0, 1) for q in (col, hh, ru, me))
            C[y:y + h, x:x + w] = col[:h, :w]; He[y:y + h, x:x + w] = hh[:h, :w]; Ru[y:y + h, x:x + w] = ru[:h, :w]; Me[y:y + h, x:x + w] = me[:h, :w]; pris[y:y + h, x:x + w] = True
    C[~pris] = C[pris].mean(0)
    c8 = (srgb(C) * 255 + 0.5).astype(np.uint8); m8 = np.stack([np.clip(Ru, 0.05, 1) * 255, np.clip(128 + He * 80, 0, 255), np.clip(Me, 0, 1) * 255], -1).astype(np.uint8)
    os.makedirs(TRAVAIL, exist_ok=True); Image.fromarray(c8).save(os.path.join(TRAVAIL, P.nom + '-couleur.png')); Image.fromarray(m8).save(os.path.join(TRAVAIL, P.nom + '-matiere.png'))
    return c8, m8


# ===================================================================== montage (tableaux complets, comme le fera le jeu)
def monter(P, carte=None, toutes=False):
    """toutes les instances (carte : seulement les grandes surfaces / les petites pièces) → p, n, uvA, uvL, ix, inst, lampe"""
    o = {k: [] for k in 'p n a l ix i lampe'.split()}; b = 0
    for q, it in enumerate(P.inst):
        if carte is not None and it['carte'] != carte or it.get('var') not in (None, P.variante) and not toutes: continue
        M = P.moules[it['moule']]; f = M.fini(); m = it['m']; inv = np.linalg.det(m[:3, :3]) < 0; nm = np.linalg.inv(m[:3, :3]).T
        n = f['n'] @ nm.T; n /= np.linalg.norm(n, axis=1)[:, None]; a = np.zeros((len(f['p']), 2)); l = np.zeros((len(f['p']), 2)); la = np.zeros(len(f['p']))
        for c, p in enumerate(M.pl):
            if p is None: continue
            k = f['c'] == c; a[k] = P.vers(p, p['A'], f['uv'][k]) / (P.larg, P.haut); la[k] = M.cartes[c]['lampe']
            if it['carte']: l[k] = P.vers(p, it['pl'][c], f['uv'][k]) / (P.ll, P.hl)
        ix = f['ix'][:, ::-1] if inv else f['ix']
        for k, v in (('p', app(m, f['p'])), ('n', n), ('a', a), ('l', l), ('ix', ix + b), ('i', np.full(len(n), q)), ('lampe', la)): o[k].append(v)
        b += len(n)
    return {k: np.concatenate(v) if v else np.zeros((0, 3)) for k, v in o.items()}


# ===================================================================== Blender
def vb(p): p = np.asarray(p, float); return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)     # repère du poste → Blender (z en haut)


def blender():
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.render.engine = 'CYCLES'; c = s.cycles
    c.device = 'CPU'; s.render.threads_mode = 'FIXED'; s.render.threads = FILS; c.max_bounces = 5; c.diffuse_bounces = 4; c.glossy_bounces = 2; c.transmission_bounces = 2
    c.caustics_reflective = False; c.caustics_refractive = False; c.use_adaptive_sampling = False; s.view_settings.view_transform = 'Standard'
    return bpy


def objet(bpy, nom, p, ix, mat, n=None, uvs=None):
    me = bpy.data.meshes.new(nom); me.from_pydata(vb(p).tolist(), [], np.asarray(ix).tolist())
    for k, u in (uvs or {}).items():
        la = me.uv_layers.new(name=k); q = np.asarray(u)[np.asarray(ix).reshape(-1)].copy(); q[:, 1] = 1 - q[:, 1]; la.data.foreach_set('uv', q.astype(np.float32).ravel())
    me.materials.append(mat); me.update()
    if n is not None:
        me.shade_smooth(); me.normals_split_custom_set_from_vertices(vb(n).tolist())
    o = bpy.data.objects.new(nom, me); bpy.context.scene.collection.objects.link(o); return o


def noeuds(bpy, nom):
    m = bpy.data.materials.new(nom); m.use_nodes = True; m.node_tree.nodes.clear(); return m, m.node_tree.nodes, m.node_tree.links


def image(bpy, f, brut=False):
    im = bpy.data.images.load(f, check_existing=True)
    if brut: im.colorspace_settings.name = 'Non-Color'
    return im


def mat_poste(bpy, P, mode):
    """mode 'cuire' : gris diffus de la clarté de l’atlas ; 'voir' : matière complète"""
    m, N, L = noeuds(bpy, 'poste-' + mode); out = N.new('ShaderNodeOutputMaterial'); uv = N.new('ShaderNodeUVMap'); uv.uv_map = 'a'
    t = N.new('ShaderNodeTexImage'); t.image = image(bpy, os.path.join(TRAVAIL, P.nom + '-couleur.png')); L.new(uv.outputs[0], t.inputs[0])
    if mode == 'cuire':
        g = N.new('ShaderNodeRGBToBW'); L.new(t.outputs[0], g.inputs[0]); b = N.new('ShaderNodeBsdfDiffuse'); L.new(g.outputs[0], b.inputs[0]); L.new(b.outputs[0], out.inputs[0]); return m
    b = N.new('ShaderNodeBsdfPrincipled'); r = N.new('ShaderNodeTexImage'); r.image = image(bpy, os.path.join(TRAVAIL, P.nom + '-matiere.png'), True); L.new(uv.outputs[0], r.inputs[0]); s = N.new('ShaderNodeSeparateColor'); L.new(r.outputs[0], s.inputs[0])
    L.new(t.outputs[0], b.inputs['Base Color']); L.new(s.outputs[0], b.inputs['Roughness']); L.new(s.outputs[2], b.inputs['Metallic'])
    bu = N.new('ShaderNodeBump'); bu.inputs['Strength'].default_value = 0.6; bu.inputs['Distance'].default_value = 0.0012; L.new(s.outputs[1], bu.inputs['Height']); L.new(bu.outputs[0], b.inputs['Normal'])
    L.new(b.outputs[0], out.inputs[0]); return m


def mat_lueur(bpy, nom, coul, force, ciel=False):
    m, N, L = noeuds(bpy, nom); out = N.new('ShaderNodeOutputMaterial'); e = N.new('ShaderNodeEmission'); e.inputs[0].default_value = tuple(coul) + (1,); e.inputs[1].default_value = force; L.new(e.outputs[0], out.inputs[0])
    if ciel:      # clarté selon la direction : ciel au-dessus de l’horizon, sol trois fois plus sombre au-dessous
        g = N.new('ShaderNodeNewGeometry'); s = N.new('ShaderNodeSeparateXYZ'); L.new(g.outputs['Incoming'], s.inputs[0]); r = N.new('ShaderNodeMapRange')
        r.interpolation_type = 'SMOOTHSTEP'; r.inputs['From Min'].default_value = 0.16; r.inputs['From Max'].default_value = -0.10; r.inputs['To Min'].default_value = 0.32 * force; r.inputs['To Max'].default_value = force
        L.new(s.outputs[2], r.inputs['Value']); L.new(r.outputs['Result'], e.inputs[1])
    return m


def ensemble(bpy, P, mode, lum='jour'):
    """pose tout le poste ; lum : 'jour' (vitres en trois couleurs), 'nuit' (écrans, tableau, plafonnier en trois couleurs), 'vrai'"""
    mt = mat_poste(bpy, P, 'cuire' if mode == 'cuire' else 'voir'); obs = {}
    for k, c in (('grand', True), ('petit', False)):
        a = monter(P, c); la = a['lampe'][a['ix'][:, 0]].astype(int) if len(a['ix']) else np.zeros(0, int)
        if not len(a['ix']): continue
        obs[k] = objet(bpy, k, a['p'], a['ix'], mt, a['n'], {'a': a['a'], 'l': a['l']})
        if (la > 0).any():
            coul = {1: (0, 1, 0), 2: (0, 0, 1)}
            for z in (1, 2): obs[k].data.materials.append(mat_lueur(bpy, 'lampe%d' % z, coul[z] if mode == 'cuire' else (1, 0.8, 0.55), P.meta.get('force_lampe', {}).get(z, 6.0) if lum == 'nuit' else (0.0 if mode == 'cuire' else 0.6)))
            obs[k].data.polygons.foreach_set('material_index', np.where(la > 0, la, 0).astype(np.int32))
    # écrans
    p, ix = [], []
    for e in P.ecrans:
        if e.get('passif'): continue
        b = len(p); p += [app(e['m'], (x * e['l'] / 2, y * e['h'] / 2, 0)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; ix += [(b, b + 1, b + 2), (b, b + 2, b + 3)]
    if p:
        m = mat_lueur(bpy, 'ecrans', (1, 0, 0) if mode == 'cuire' else (0.05, 0.10, 0.16), 1.0 if lum == 'nuit' else (0.0 if mode == 'cuire' else 0.7)); obs['ecrans'] = objet(bpy, 'ecrans', np.array(p), ix, m)
    if lum == 'jour':
        for v in P.vitres:
            c = {'G': (1, 0, 0), 'F': (0, 1, 0), 'D': (0, 0, 1)}[v['groupe']]; q = v['pts']; q = q.mean(0) + (q - q.mean(0)) * 1.04; n = _n(np.cross(q[1] - q[0], q[2] - q[0])); n = n if n @ q.mean(0) > 0 else -n
            obs['v-' + v['nom']] = objet(bpy, 'v-' + v['nom'], q + n * 0.012, [(0, i, i + 1) for i in range(1, len(q) - 1)], mat_lueur(bpy, 'ciel-' + v['nom'], c, 1.0, True))
    return obs


def camera(bpy, pos, cap=0.0, tangage=0.0, fov=47, l=844, h=390, pano=False):
    """cap : degrés vers la droite ; fov vertical"""
    import mathutils
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); s = bpy.context.scene; s.collection.objects.link(o); s.camera = o; o.location = vb(np.array(pos)).tolist()
    d = np.array([math.sin(rad(cap)) * math.cos(rad(tangage)), math.sin(rad(tangage)), -math.cos(rad(cap)) * math.cos(rad(tangage))]); o.rotation_euler = mathutils.Vector(vb(d).tolist()).to_track_quat('-Z', 'Y').to_euler()
    c.sensor_fit = 'VERTICAL'; c.angle = rad(fov); c.clip_start = 0.01; s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = l, h, 100
    if pano: c.type = 'PANO'; (c if hasattr(c, 'panorama_type') else c.cycles).panorama_type = 'EQUIRECTANGULAR'
    return o


def ciel_vrai(bpy, soleil=(40, 35), force=1.0, f_sol=6.0):
    """monde de contrôle : dégradé de ciel et de sol, soleil (cap, hauteur)"""
    s = bpy.context.scene; w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; N, L = w.node_tree.nodes, w.node_tree.links; N.clear()
    out, bg = N.new('ShaderNodeOutputWorld'), N.new('ShaderNodeBackground'); g, sp, r = N.new('ShaderNodeNewGeometry'), N.new('ShaderNodeSeparateXYZ'), N.new('ShaderNodeValToRGB'); L.new(g.outputs['Incoming'], sp.inputs[0])
    mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 1; mr.inputs['From Max'].default_value = -1; L.new(sp.outputs[2], mr.inputs['Value']); L.new(mr.outputs[0], r.inputs[0]); e = r.color_ramp.elements
    e[0].position = 0.0; e[0].color = (0.03, 0.06, 0.09, 1); e[1].position = 1.0; e[1].color = (0.09, 0.20, 0.52, 1)
    for q, c in ((0.47, (0.09, 0.14, 0.17, 1)), (0.497, (0.30, 0.40, 0.48, 1)), (0.503, (0.62, 0.76, 0.92, 1)), (0.60, (0.27, 0.47, 0.85, 1))): e.new(q).color = c
    L.new(r.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = force; L.new(bg.outputs[0], out.inputs[0])
    if soleil:
        import mathutils
        l = bpy.data.lights.new('soleil', 'SUN'); l.energy = f_sol; l.angle = rad(0.53); l.color = (1, 0.93, 0.82); o = bpy.data.objects.new('soleil', l); s.collection.objects.link(o); a, b = rad(soleil[0]), rad(soleil[1])
        o.rotation_euler = mathutils.Vector(vb(np.array([math.sin(a) * math.cos(b), math.sin(b), -math.cos(a) * math.cos(b)])).tolist()).to_track_quat('Z', 'Y').to_euler()


def rendre(bpy, f, ech=48, expo=0.0):
    s = bpy.context.scene; s.cycles.samples = ech; s.cycles.use_denoising = True; s.cycles.denoiser = 'OPENIMAGEDENOISE'; s.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in s.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
    s.view_settings.exposure = expo; s.render.filepath = f; s.render.image_settings.file_format = 'PNG'; bpy.ops.render.render(write_still=True)


# ===================================================================== cuisson
def _perce(q, o, d):
    """le rayon traverse-t-il ce polygone convexe (élargi de 2 cm : le cadre) ?"""
    q = np.asarray(q, float); c = q.mean(0); q = c + (q - c) * (1 + 0.02 / np.linalg.norm(q - c, axis=1).min()); s = np.array([np.dot(np.cross(q[i] - o, q[(i + 1) % len(q)] - o), d) for i in range(len(q))])
    z = np.cross(q[1] - q[0], q[2] - q[0]); k = z @ d; return (np.all(s > 0) or np.all(s < 0)) and abs(k) > 1e-12 and z @ (c - o) / k > 0


def sens(P, yeux, n=6000):
    """moules vus à l’envers depuis les yeux : le jeu ne dessine que l’endroit, une paroi retournée y serait un trou"""
    blender(); from mathutils.bvhtree import BVHTree
    vs = sorted({i.get('var') for i in P.inst if i.get('var')})
    if vs and P.variante in vs and not getattr(P, '_sens', 0):
        P._sens = 1; g = P.variante
        for v in vs: print('variante', v); P.variante = v; sens(P, yeux, n)
        P.variante = g; P._sens = 0; return
    G = monter(P); p, ix = G['p'], G['ix']; b = BVHTree.FromPolygons([tuple(v) for v in p], [tuple(int(k) for k in t) for t in ix])
    f = np.cross(p[ix[:, 1]] - p[ix[:, 0]], p[ix[:, 2]] - p[ix[:, 0]]); f /= np.maximum(np.linalg.norm(f, axis=1), 1e-15)[:, None]
    i = np.arange(n) + 0.5; h = np.arccos(1 - 2 * i / n); t = np.pi * (1 + 5 ** 0.5) * i; D = np.stack([np.cos(t) * np.sin(h), np.cos(h), np.sin(t) * np.sin(h)], 1); vu = {}; trous = []
    for o in yeux:
        for d in D:
            r = b.ray_cast(tuple(o), tuple(d))
            if r[2] is None:
                if not any(_perce(v['pts'], o, d) for v in P.vitres): trous.append((o, d))
            else: q = vu.setdefault(P.inst[int(G['i'][ix[r[2]][0]])]['moule'], [0, 0]); q[int(f[r[2]] @ d > 0.02)] += 1
    for k, (e, v) in sorted(vu.items(), key=lambda q: -q[1][1]):
        if v: print('  %-18s à l’envers %5d, à l’endroit %5d' % (k, v, e))
    # étiquettes enfouies : cinq points de chaque étiquette, remontés de 6 mm ; la matière rencontrée avant l’étiquette la cache
    ent = []
    for t in P.textes:
        if t.get('var') not in (None, P.variante): continue
        m = t['m']; z = m[:3, 2] / np.linalg.norm(m[:3, 2]); e = t.get('h', 0.001) * 0.4; c = (np.add(*t['trait']) / 2) if 'trait' in t else (0, 0); w = e * len(t.get('t', 'x')) * 0.8 * (0 if t.get('al', 'c') != 'c' else 1)
        if sum((lambda q: b.ray_cast(tuple(q + z * 0.006), tuple(-z), 0.00585)[2] is not None)(app(m, [(c[0] + x, c[1] + y, t['z'] if 'trait' in t else 0)])[0]) for x, y in ((0, 0), (-w, -e), (w, -e), (-w, e), (w, e))) >= 3: ent.append((t.get('t', 'trait'), np.round(m[:3, 3], 3)))
    print('  étiquettes enfouies : %d' % len(ent), '; '.join('%s (%.2f %.2f %.2f)' % (k, *v) for k, v in ent if k != 'trait'))
    print('  trous (rayons qui sortent sans passer par une vitre) : %d' % len(trous))
    for o, d in trous[:: max(1, len(trous) // 12)]: print('     depuis', np.round(o, 2), 'cap %4.0f°, hauteur %4.0f°' % (math.degrees(math.atan2(d[0], -d[2])), math.degrees(math.asin(d[1]))))
    return vu


def points_lumiere(P, var):
    """un point d’échantillon par sommet des petites pièces (toutes variantes), rentré vers ses faces pour ne pas être avalé par le panneau"""
    p, n, qui = [], [], []; b = 0
    for it in P.inst:
        if it['carte']: continue
        f = P.moules[it['moule']].fini(); N = len(f['p'])
        if it.get('var') in (None, var):
            M = P.moules[it['moule']]
            if not hasattr(M, '_rentre'):
                c = f['p'][f['ix']].mean(1); s_, k = np.zeros((N, 3)), np.zeros(N)
                for j in range(3): np.add.at(s_, f['ix'][:, j], c); np.add.at(k, f['ix'][:, j], 1)
                M._rentre = f['p'] * 0.82 + 0.18 * s_ / k[:, None]
            m = it['m']; nm = f['n'] @ np.linalg.inv(m[:3, :3]); nm /= np.linalg.norm(nm, axis=1)[:, None]; p.append(app(m, M._rentre) + nm * 0.0004); n.append(nm); qui.append(np.arange(b, b + N))
        b += N
    k = [i for i, t in enumerate(P.textes) if t.get('var') in (None, var)]
    for i in k:
        t = P.textes[i]; m = t['m']; c = (np.add(*t['trait']) / 2) if 'trait' in t else (0, 0); p.append(app(m, [(c[0], c[1], 0.0006 + (t['z'] if 'trait' in t else 0))])); n.append(m[:3, 2][None])
    qui.append(b + np.array(k, int)); return np.concatenate(p), np.concatenate(n), np.concatenate(qui), b + len(P.textes)


def _cible(bpy, nom, w, h, mats):
    im = bpy.data.images.new(nom, w, h, alpha=True, float_buffer=True, is_data=True); im.generated_color = (0, 0, 0, 0)
    for m in mats: t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = im; m.node_tree.nodes.active = t
    return im


def _pixels(im):
    w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(h, w, 4)[::-1]


def _bake(bpy, o, ech, marge):
    s = bpy.context.scene; s.cycles.samples = ech
    bpy.context.view_layer.update()
    for q in bpy.context.view_layer.objects: q.select_set(q.name == o.name)
    bpy.context.view_layer.objects.active = o; bpy.context.view_layer.update()
    with bpy.context.temp_override(selected_objects=[o], selected_editable_objects=[o], active_object=o, object=o): bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=marge, use_clear=True, uv_layer='l')


def lisser_carte(a, idc, ok, passes=3, sig=0.10):
    """à-trous prudent : seulement entre points de la même carte et de clarté voisine (racine)"""
    from scipy import ndimage
    v = np.sqrt(np.maximum(a, 0)); K = np.array([1, 4, 6, 4, 1], float) / 16
    for q in range(passes):
        e = 1 << q; num = np.zeros_like(v); den = np.zeros(v.shape[:2]); g = v.mean(-1)
        for i in range(-2, 3):
            for j in range(-2, 3):
                r = np.roll(np.roll(v, i * e, 0), j * e, 1); m = (np.roll(np.roll(idc, i * e, 0), j * e, 1) == idc) & np.roll(np.roll(ok, i * e, 0), j * e, 1)
                w = K[i + 2] * K[j + 2] * m * np.exp(-((np.roll(np.roll(g, i * e, 0), j * e, 1) - g) / (sig / (1 + q))) ** 2); num += r * w[..., None]; den += w
        v = np.where(den[..., None] > 1e-6, num / np.maximum(den, 1e-6)[..., None], v)
    return v * v


def cuire(P, lum, ech=96, ech_s=256, taille=None):
    """lumière 'jour' ou 'nuit' : carte des grandes surfaces et clarté des sommets des petites pièces → POSTE/<nom>-<lum>.npz"""
    from scipy import ndimage
    import time
    t0 = time.time(); res = None; k = taille / P.ll if taille else 1.0; W, H = int(P.ll * k), int(P.hl * k)
    vs = sorted({i.get('var') for i in P.inst if i.get('var')}) or [None]; garde = P.variante
    for var in vs:
        P.variante = var; bpy = blender(); obs = ensemble(bpy, P, 'cuire', lum); p, n, qui, N = points_lumiere(P, var); c = int(math.ceil(math.sqrt(len(p))))
        if res is None and not ech:      # ech=0 : la carte déjà cuite reste, seules les petites pièces et les étiquettes sont refaites
            res = np.zeros((N, 3), np.float32); m = np.load(os.path.join(TRAVAIL, '%s-%s.npz' % (P.nom, lum)))['carte']
        if res is None:
            res = np.zeros((N, 3), np.float32); g = obs['grand']; im = _cible(bpy, 'carte', W, H, list(g.data.materials)); _bake(bpy, g, ech, 3); a = _pixels(im); print('carte cuite', round(time.time() - t0), 's', flush=True)
        # un minuscule carré par sommet, invisible aux rayons
        x = np.cross(n, np.where(np.abs(n[:, 1:2]) < 0.9, [[0, 1, 0]], [[1, 0, 0]])); x /= np.linalg.norm(x, axis=1)[:, None]; y = np.cross(n, x); e = 4e-5; q = np.stack([p - x * e - y * e, p + x * e - y * e, p + x * e + y * e, p - x * e + y * e], 1).reshape(-1, 3)
        i = np.arange(len(p)); cx, cy = i % c, i // c; u = np.stack([np.stack([cx + dx, cy + dy], -1) for dx, dy in ((0.02, 0.02), (0.98, 0.02), (0.98, 0.98), (0.02, 0.98))], 1).reshape(-1, 2) / c
        ma = noeuds(bpy, 'points')[0]; nn = ma.node_tree.nodes; b = nn.new('ShaderNodeBsdfDiffuse'); o_ = nn.new('ShaderNodeOutputMaterial'); ma.node_tree.links.new(b.outputs[0], o_.inputs[0])
        o = objet(bpy, 'points', q, i[:, None] * 4 + np.arange(4)[None], ma, np.repeat(n, 4, 0), {'l': np.column_stack([u[:, 0], u[:, 1]])})
        for at in ('visible_camera', 'visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_shadow', 'visible_volume_scatter'): setattr(o, at, False)
        i2 = _cible(bpy, 'points', c, c, [ma]); _bake(bpy, o, ech_s, 0); v = _pixels(i2)[..., :3].reshape(-1, 3)[:len(p)]; res[qui] = v; print('sommets cuits', len(p), round(time.time() - t0), 's', flush=True)
    P.variante = garde; idc = np.zeros((H, W), int); j = 0
    if not ech: np.savez_compressed(os.path.join(TRAVAIL, '%s-%s.npz' % (P.nom, lum)), carte=m, sommets=res.astype(np.float16)); print(lum, 'sommets refaits en', round(time.time() - t0), 's', flush=True); return
    for it in P.inst:
        for pl in it.get('pl', {}).values(): j += 1; x, y, w, h = (np.array(pl[:4]) * k).astype(int); idc[y:y + h, x:x + w] = j
    ok = a[..., 3] > 0.5; m = lisser_carte(a[..., :3], idc, ok); ix = ndimage.distance_transform_edt(~ok, return_distances=False, return_indices=True); m = m[tuple(ix)]
    np.savez_compressed(os.path.join(TRAVAIL, '%s-%s.npz' % (P.nom, lum)), carte=m.astype(np.float16), sommets=res.astype(np.float16)); print(lum, 'fini en', round(time.time() - t0), 's ; clarté moyenne', m[ok].mean(0), 'sommets', res.mean(0), flush=True)


def sonde(P, pos=(0, -0.02, -0.30), ech=128):
    """panoramas de reflets : mêmes trois canaux, de jour et de nuit → POSTE/<nom>-sonde.npz"""
    r = {}
    for lum in ('jour', 'nuit'):
        bpy = blender(); ensemble(bpy, P, 'cuire', lum); camera(bpy, pos, 0, 0, 60, 512, 256, True); s = bpy.context.scene; s.cycles.samples = ech; s.cycles.use_denoising = True; s.cycles.denoiser = 'OPENIMAGEDENOISE'
        f = os.path.join(TRAVAIL, 'sonde-%s.exr' % lum); s.render.filepath = f; s.render.image_settings.file_format = 'OPEN_EXR'; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(f); im.colorspace_settings.name = 'Non-Color'; r[lum] = _pixels(im)[..., :3].copy()
    np.savez_compressed(os.path.join(TRAVAIL, P.nom + '-sonde.npz'), pos=np.array(pos, float), **r)


# ===================================================================== étiquettes
SYMBOLES = {}                # dessins propres à un poste, en niveaux de gris (L) : '§nom' → image ; la hauteur h de l’étiquette est celle de l’image entière


def symbole(nom, n):
    """petits dessins posés comme des étiquettes : '§vis' tête fraisée cruciforme, '§fente', '§fleche' vers le haut"""
    from PIL import Image, ImageDraw
    k = 8; im = Image.new('L', (n * k, n * k), 0); d = ImageDraw.Draw(im); c = n * k / 2; R_ = c * 0.94
    if nom == '§fleche': d.polygon([(c, c - R_), (c + R_ * 0.75, c), (c + R_ * 0.28, c), (c + R_ * 0.28, c + R_), (c - R_ * 0.28, c + R_), (c - R_ * 0.28, c), (c - R_ * 0.75, c)], fill=255)
    else:
        d.ellipse((c - R_, c - R_, c + R_, c + R_), fill=255); d.ellipse((c - R_ * 0.80, c - R_ * 0.80, c + R_ * 0.80, c + R_ * 0.80), fill=92)
        for a in ((0.45, 2.02) if nom == '§vis' else (0.7,)): d.line([(c - math.cos(a) * R_ * 0.52, c - math.sin(a) * R_ * 0.52), (c + math.cos(a) * R_ * 0.52, c + math.sin(a) * R_ * 0.52)], fill=255, width=int(R_ * 0.24))
    return im.resize((n, n), Image.LANCZOS)


def etiquettes(P, W=1024, H=1024, cap=17):
    """image des textes (blanc sur noir, une seule fois chaque libellé) et quadrilatères posés"""
    from PIL import Image, ImageDraw
    vus = {}
    for t in P.textes:
        if 't' in t: vus[t['t'], t['gras']] = max(vus.get((t['t'], t['gras']), 0), t['h'])
    cles = sorted(vus); cap_ = {k: cap * min(1.6, max(0.85, (vus[k] / 0.0027) ** 0.5)) for k in cles}; bo = []
    for k in cles:
        if k[0] in SYMBOLES: g = SYMBOLES[k[0]]; cap_[k] = g.size[1]; bo.append((*g.size, 0, 0)); continue
        if k[0][0] == '§': cap_[k] = int(cap * 1.7); bo.append((cap_[k], cap_[k], 0, 0)); continue
        f = police(k[1], cap_[k] / 0.727); l, h_, r, b = f.getbbox(k[0], anchor='ls'); bo.append((r - l, b - h_, l, h_))
    pos, e, plein = ranger_boites([(1, 1)] + [q[:2] for q in bo], W, H, 2, tour=False)
    if e < 1:          # tout doit tenir : on réduit la police plutôt que l’image
        return etiquettes(P, W, H, cap * e * 0.985)
    try: pos, e, plein = _ranger_fixe([(8, 8)] + [q[:2] for q in bo], W, H)
    except RuntimeError: return etiquettes(P, W, H, cap * 0.985)              # les grands symboles gênent le rangement : un cran plus petit
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im); x, y = pos[0][:2]; d.rectangle((x, y, x + 12, y + 12), fill=255); blanc = ((x + 6) / W, (y + 6) / H); ou = {}
    for k, (l, h, ox, oy), (px, py, *_) in zip(cles, bo, pos[1:]): im.paste(SYMBOLES[k[0]] if k[0] in SYMBOLES else symbole(k[0], int(cap_[k])), (px + 2, py + 2)) if k[0][0] == '§' else d.text((px + 2 - ox, py + 2 - oy), k[0], font=police(k[1], cap_[k] / 0.727), fill=255, anchor='ls'); ou[k] = (px + 1, py + 1, px + l + 3, py + h + 3, ox - 1, oy - 1)
    print('étiquettes : %d libellés, capitales de %.0f points, plein à %.0f %%' % (len(cles), cap, plein * 100)); Q, U, C, I = [], [], [], []
    for t in P.textes:
        if 'trait' in t:
            a, b = (np.array(q, float) for q in t['trait']); v = b - a; L = np.linalg.norm(v); v /= L; n = np.array((-v[1], v[0])) * t['e'] / 2; a = a - v * t['e'] / 2; b = b + v * t['e'] / 2; q = [a - n, b - n, b + n, a + n]; z = t['z']; u = [blanc] * 4
        else:
            k = (t['t'], t['gras']); x0, y0, x1, y1, ox, oy = ou[k]; s = t['h'] / (cap_[k]); l, h = (x1 - x0) * s, (y1 - y0) * s
            if t.get('larg') and l > t['larg']: s *= t['larg'] / l; l, h = (x1 - x0) * s, (y1 - y0) * s
            gx = {'c': -l / 2, 'g': 0, 'd': -l}[t['al']]; hy = -(oy) * s - (cap_[k] / 2) * s; q = [(gx, hy - h), (gx + l, hy - h), (gx + l, hy), (gx, hy)]; z = 0; u = [(x0 / W, y1 / H), (x1 / W, y1 / H), (x1 / W, y0 / H), (x0 / W, y0 / H)]
        Q.append(app(t['m'], [(a[0], a[1], z) for a in q]).ravel()); U.append(np.array(u).ravel()); C.append(list(t['coul'][:3]) + [int(round(min(1, t['lum']) * 255))]); I.append((t.get('piece', -1), t.get('var') or 0))
    return im, np.array(Q), np.array(U), np.array(C), np.array(I)


def _ranger_fixe(bo, W, H):
    """même rangement, sans changer d’échelle"""
    r = None; y = x = h = 0; o = sorted(range(len(bo)), key=lambda i: -bo[i][1]); pos = [None] * len(bo); ai = 0
    for i in o:
        w, hh = int(math.ceil(bo[i][0])) + 5, int(math.ceil(bo[i][1])) + 5
        if x + w > W: x = 0; y += h; h = 0
        h = max(h, hh); pos[i] = (x, y, w, hh); x += w; ai += w * hh
    if y + h > H: raise RuntimeError('étiquettes : trop haut (%d)' % (y + h))
    return pos, 1, ai / W / H


# ===================================================================== paquet livré
def ecrire_paquet(f, meta, sections):
    """GGP1 : en-tête JSON et sections (différences, octets bas puis hauts, zlib) — lu par GG.sim.outils.lirePaquet"""
    corps, liste = b'', []
    for nom, a, pas in sections:
        ty = {'uint8': 'u8', 'uint16': 'u16', 'int16': 'i16'}[a.dtype.name]; m = np.asarray(a, np.int64).reshape(-1, pas); d = m.copy(); d[:, 1:] -= m[:, :-1]; d[1:, 0] -= m[:-1, 0]; n = int(m.size)
        if ty == 'u8': o = (d & 255).astype(np.uint8).tobytes()
        else: q = (d & 65535).astype(np.uint16).ravel(); o = (q & 255).astype(np.uint8).tobytes() + (q >> 8).astype(np.uint8).tobytes()
        z = zlib.compress(o, 9); liste.append({'nom': nom, 'type': ty, 'n': n, 'pas': pas, 'debut': len(corps), 'taille': len(z)}); corps += z
    t = json.dumps({'meta': meta, 'sections': liste}, ensure_ascii=False, separators=(',', ':')).encode(); open(f, 'wb').write(b'GGP1' + struct.pack('<I', len(t)) + t + corps); return 8 + len(t) + len(corps)


def octa(n):
    n = np.asarray(n, float); n = n / np.abs(n).sum(1)[:, None]; p = n[:, :2].copy(); k = n[:, 2] < 0; q = (1 - np.abs(p[:, ::-1])) * np.where(p >= 0, 1, -1); p[k] = q[k]; return np.round(p * 32767).astype(np.int16)


Q_POS, Q_MAT = 18000.0, 8192.0


def combler(P, J, N):
    """P.combler = {motif de moule: (portée en points, seuil)} : sous une pièce rapportée, les points de carte sont noirs et ce noir déborde tout autour ;
    ils prennent la clarté du bord le plus proche. seuil : part de la clarté courante de la carte posée. Rien ne change pour un poste qui ne le demande pas."""
    from fnmatch import fnmatch
    from scipy import ndimage
    J, N = ({'carte': z['carte'].astype(np.float32), 'sommets': z['sommets']} for z in (J, N)); k = J['carte'].shape[1] / P.ll; n = 0
    for it in P.inst:
        g = next((v for m, v in P.combler.items() if fnmatch(it['moule'], m)), None)
        for pl in (it.get('pl', {}).values() if g else ()):
            x, y, w, h = (np.array(pl[:4]) * k).astype(int); a = (slice(y, y + h), slice(x, x + w)); c = J['carte'][a].sum(-1); q = c < g[1] * np.percentile(c, 70)
            if not q.any() or q.all(): continue
            d, i = ndimage.distance_transform_edt(q, return_indices=True); c = q & (d <= g[0]); f = (1 - 0.5 * d[c] / g[0])[:, None]; n += int(c.sum())
            for z in (J, N): m = z['carte'][a]; m[c] = np.maximum(m[c], m[tuple(v[c] for v in i)] * f)
    print('carte de lumière : %d points enfermés comblés' % n); return J, N


def paquet(P, meta=None, qualite=None):
    """écrit data/cockpits/<nom>.bin et ses images ; rend le poids total"""
    from PIL import Image
    q = dict(couleur=92, matiere=88, jour=90, nuit=90, reflets=84); q.update(qualite or {}); os.makedirs(SORTIE, exist_ok=True); S = lambda n: os.path.join(SORTIE, '%s%s' % (P.nom, n))
    util = [n for n in P.moules if any(i['moule'] == n for i in P.inst)]; rang = {n: k for k, n in enumerate(util)}; mo = []; V = {k: [] for k in 'mp mn ma ml mi'.split()}
    for n in util:
        M = P.moules[n]; f = M.fini(); a = np.zeros((len(f['p']), 2)); la = np.zeros(len(f['p']), int)
        for c, p in enumerate(M.pl):
            if p: k = f['c'] == c; a[k] = P.vers(p, p['A'], f['uv'][k]) / (P.larg, P.haut); la[k] = M.cartes[c]['lampe'] or classe_grain(M.cartes[c]['mat'])
        V['mp'].append(np.round(f['p'] * Q_POS)); V['mn'].append(octa(f['n'])); V['ma'].append(np.round(np.clip(a, 0, 1) * 65535)); V['ml'].append(la[:, None]); V['mi'].append(f['ix']); mo.append([n, len(f['p']), len(f['ix'])])
    J, N = (np.load(os.path.join(TRAVAIL, '%s-%s.npz' % (P.nom, l))) for l in ('jour', 'nuit')); ech = {}
    if getattr(P, 'combler', None): J, N = combler(P, J, N)
    for l, z in (('jour', J), ('nuit', N)): t = np.concatenate([z['carte'].reshape(-1, 3)[::7], z['sommets']]).astype(float); ech[l] = [round(float(max(1e-4, np.percentile(t[:, c], 99.85))), 5) for c in range(3)]
    im, ii, lu, lj, ln = [], [], [], [], []; b = 0; code = lambda v, l: np.round(np.sqrt(np.clip(v.astype(float) / ech[l], 0, 1)) * 255).astype(np.uint8)
    for it in P.inst:
        M = P.moules[it['moule']]; f = M.fini(); m = it['m']; im.append(np.concatenate([np.round(m[:3, :3] * Q_MAT).ravel(), np.round(m[:3, 3] * Q_POS)])); ii.append((rang[it['moule']], it['piece'], round(it['teinte'] * 100), (it.get('var') or 0) * 2 + int(it['carte'])))
        if it['carte']:
            l = np.zeros((len(f['p']), 2))
            for c, p in enumerate(M.pl):
                if p: k = f['c'] == c; l[k] = P.vers(p, it['pl'][c], f['uv'][k]) / (P.ll, P.hl)
            lu.append(np.round(np.clip(l, 0, 1) * 65535))
        else: n = len(f['p']); lj.append(code(J['sommets'][b:b + n], 'jour')); ln.append(code(N['sommets'][b:b + n], 'nuit')); b += n
    tj, tn = code(J['sommets'][b:], 'jour'), code(N['sommets'][b:], 'nuit'); ti, tq, tu, tc, tp = etiquettes(P); c = lambda l, t: np.concatenate(l).astype(t)
    if np.abs(np.concatenate(V['mp'])).max() > 32767 or max(np.abs(i).max() for i in im) > 32767: raise RuntimeError('hors des bornes de quantification')
    r4 = lambda a: [round(float(x), 5) for x in np.asarray(a).ravel()]
    me = {'nom': P.nom, 'version': 1, 'qpos': Q_POS, 'qmat': Q_MAT, 'moules': mo, 'instances': len(P.inst), 'pieces': P.pieces, 'jour': ech['jour'], 'nuit': ech['nuit'], 'vitres': [{'nom': v['nom'], 'groupe': v['groupe'], 'pts': r4(v['pts'])} for v in P.vitres],
          'ecrans': [{'nom': e['nom'], 'l': e['l'], 'h': e['h'], 'm': r4(e['m'][:3, :4]), 'piece': e['piece'], **({'rond': 1} if e.get('rond') else {}), **({'passif': 1} if e.get('passif') else {})} for e in P.ecrans]}
    for e, d in zip(P.ecrans, me['ecrans']):
        if 'temoins' in e:
            for l, z in (('jour', J), ('nuit', N)): d[l] = [round(float(v) / 255, 3) for v in code(z['sommets'][b + e['temoins']:b + e['temoins'] + 2], l).ravel()]
    so = np.load(os.path.join(TRAVAIL, P.nom + '-sonde.npz')); me['sonde'] = r4(so['pos']); me.update(meta or {})
    sec = [('mp', c(V['mp'], np.int16), 3), ('mn', c(V['mn'], np.int16), 2), ('ma', c(V['ma'], np.uint16), 2), ('ml', c(V['ml'], np.uint8), 1), ('mi', c(V['mi'], np.uint16), 3), ('im', np.array(im).astype(np.int16), 12), ('ii', np.array(ii).astype(np.int16), 4), ('lu', c(lu, np.uint16), 2), ('lj', c(lj, np.uint8), 3), ('ln', c(ln, np.uint8), 3),
           ('tq', np.round(tq * Q_POS).astype(np.int16), 12), ('tu', np.round(tu * 65535).astype(np.uint16), 8), ('tc', tc.astype(np.uint8), 4), ('tj', tj, 3), ('tn', tn, 3), ('tp', tp.astype(np.int16), 2)]
    po = {'.bin': ecrire_paquet(S('.bin'), me, sec)}
    for n in ('couleur', 'matiere'):
        i_ = Image.open(os.path.join(TRAVAIL, '%s-%s.png' % (P.nom, n))).convert('RGB')
        if n == 'matiere' and getattr(P, 'matiere_moitie', False): i_ = i_.resize((i_.width // 2, i_.height // 2), Image.BOX)          # voitures : 6 Mo de moins en mémoire graphique, le grain fin vient de grain.webp
        i_.save(S('-%s.webp' % n), quality=q[n], method=6)
    for l, z in (('jour', J), ('nuit', N)): Image.fromarray(code(z['carte'], l)).save(S('-%s.webp' % l), quality=q[l], method=6)
    ti.save(S('-etiquettes.webp'), quality=60, method=6, lossless=False)
    # reflets : deux panoramas à gauche (jour, nuit), traces de doigts, poussière et rayures à droite (tuiles de 512)
    R_ = np.zeros((512, 1024, 3), np.uint8); R_[:256, :512] = code(so['jour'], 'jour'); R_[256:, :512] = code(so['nuit'], 'nuit'); R_[:, 512:] = traces(512); Image.fromarray(R_).save(S('-reflets.webp'), quality=q['reflets'], method=6)
    for n in ('couleur', 'matiere', 'jour', 'nuit', 'etiquettes', 'reflets'): po['-%s.webp' % n] = os.path.getsize(S('-%s.webp' % n))
    po['grain.webp (commun)'] = grains()
    import json; f = sorted(n for n in os.listdir(SORTIE) if n.endswith(('.bin', '.webp')))          # la liste que le chargeur du jeu recopie
    with open(os.path.join(SORTIE, 'poids.json'), 'w') as h: json.dump({n: os.path.getsize(os.path.join(SORTIE, n)) for n in f}, h, indent=1)
    print('poids :', ', '.join('%s %.0f ko' % (k, v / 1024) for k, v in po.items()), '; total %.2f Mo' % (sum(po.values()) / 1048576)); return po


GRAINS = ('plastique', 'cuir', 'tissu', 'moquette')          # classes 0, 4, 5, 7 du nuanceur ; 6 : lisse (verre, chrome, voyant)


def classe_grain(mat):
    p = MAT[mat]['photo'] or 'lisse'
    return 4 if p.startswith('Leather') else 5 if p.startswith('Fabric') else 7 if p.startswith('Carpet') else 6 if p.startswith(('lisse', 'Metal', 'Fingerprints')) else 0


def grains(f=None):
    """data/cockpits/grain.webp, commun à tous les postes : quatre tuiles de 256 (pentes x, y et creux). Le relief peint dans l’atlas s’arrête à
    1 ou 2 mm ; celui-ci descend au quart de millimètre et garde les matières nettes quand on s’approche."""
    from PIL import Image
    n = 256; r = np.random.default_rng(11); fx = np.fft.fftfreq(n)[None] * n; fy = np.fft.fftfreq(n)[:, None] * n; k = np.hypot(fx, fy)
    def bande(a, b): w = np.exp(-((np.log(np.maximum(k, 0.5) / a)) / b) ** 2); w[0, 0] = 0; q = np.fft.ifft2(np.fft.fft2(r.standard_normal((n, n))) * w).real; return q / q.std()
    def photo(nom, m): a = np.asarray(PH.lire(nom, 'Displacement').resize((n * m, n * m), Image.LANCZOS), float)[:, :]; a = a.reshape(m, n, m, n).mean((0, 2)) if m > 1 else a; a = a - a.mean(); return a / a.std()
    pl = np.tanh(bande(46, 0.28) * 1.4 + 0.3 * bande(20, 0.4)); cu = photo('Leather026', 1) + 0.25 * bande(60, 0.4); ti = photo('Fabric030', 1); mo = bande(34, 0.45) + 0.6 * bande(80, 0.3); T_ = []
    for h, fo in ((pl, 0.26), (cu, 0.30), (ti, 0.32), (mo, 0.36)):
        dx = np.roll(h, -1, 1) - np.roll(h, 1, 1); dy = np.roll(h, -1, 0) - np.roll(h, 1, 0); e = fo / np.sqrt((dx ** 2 + dy ** 2).mean() / 2); c = (h - h.mean()) / h.std()
        T_.append(np.stack([128 - 127 * dx * e, 128 - 127 * dy * e, 128 + 34 * c], -1))
    a = np.concatenate([np.concatenate(T_[:2], 1), np.concatenate(T_[2:], 1)], 0); f = f or os.path.join(SORTIE, 'grain.webp'); os.makedirs(SORTIE, exist_ok=True); Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(f, quality=84, method=6); return os.path.getsize(f)


def traces(n):
    """R : traces de doigts (photo CC0), G : poussière, B : micro-rayures et traînées d’essuie-glace"""
    from PIL import Image, ImageDraw, ImageFilter
    f = PH.lire('Fingerprints009', 'Roughness').resize((n, n), Image.LANCZOS); a = np.asarray(f, float); a = np.clip((a - np.percentile(a, 5)) / (np.percentile(a, 99) - np.percentile(a, 5) + 1e-3), 0, 1); r = np.random.default_rng(5)
    if a.mean() > 0.5: a = 1 - a
    g = Image.new('L', (n * 2, n * 2), 0); d = ImageDraw.Draw(g)
    for _ in range(1500): x, y = r.random(2) * n * 2; q = 0.6 + 1.6 * r.random() ** 4; d.ellipse((x - q, y - q, x + q, y + q), fill=int(70 + 185 * r.random()))
    for _ in range(26):          # petits poils et fibres
        x, y = r.random(2) * n * 2; t = r.random() * 6.28; p = [(x, y)]
        for _ in range(9): t += (r.random() - 0.5) * 0.9; x += math.cos(t) * 4; y += math.sin(t) * 4; p.append((x, y))
        d.line(p, fill=150, width=1)
    g = np.asarray(g.resize((n, n), Image.BOX), float); l = Image.new('L', (n * 2, n * 2), 0); d = ImageDraw.Draw(l)
    for _ in range(150): x, y = r.random(2) * n * 2; t = r.random() * 6.28; q = 10 + 90 * r.random() ** 2; d.line([(x, y), (x + math.cos(t) * q, y + math.sin(t) * q)], fill=int(40 + 150 * r.random() ** 2), width=1)
    for _ in range(40): q = 250 + r.random() * 900; d.arc((n - q, n * 2 - q, n + q, n * 2 + q), 180, 360, fill=int(30 + 60 * r.random()), width=1 + int(r.random() * 3))
    l = np.asarray(l.resize((n, n), Image.BOX), float); return np.stack([a * 255, np.clip(g * 1.6, 0, 255), np.clip(l * 1.6, 0, 255)], -1).astype(np.uint8)


# ===================================================================== étapes en ligne de commande
def etapes(P, VUES, meta=None, qualite=None, pos_sonde=(0, -0.02, -0.30)):
    a = sys.argv[1:] or ['geo']; e = a[0]; o = {k: v for k, v in (q.split('=') for q in a[1:] if '=' in q)}; noms = [q for q in a[1:] if '=' not in q]
    P.stats(); P.ranger()
    if e == 'atlas': peindre(P)
    if e in ('rendre', 'cuire') and not os.path.exists(os.path.join(TRAVAIL, P.nom + '-couleur.png')): peindre(P)
    if e == 'rendre':
        bpy = blender(); ensemble(bpy, P, 'voir', 'vrai'); s = o.get('soleil', '-40,38').split(','); ciel_vrai(bpy, None if s[0] == 'non' else (float(s[0]), float(s[1])), float(o.get('ciel', 1.6)), float(o.get('fsol', 6)))
        for v in noms or ['pilote']: p, c, t, f = VUES[v]; camera(bpy, p, c, t, f, int(o.get('l', 844)), int(o.get('h', 390))); rendre(bpy, os.path.join(TRAVAIL, 'vue-%s.png' % v), int(o.get('ech', 24)), float(o.get('expo', 1.2)))
    if e == 'cuire':
        for l in noms or ['jour', 'nuit', 'sonde']:
            if l == 'sonde': sonde(P, pos_sonde, int(o.get('ech', 128)))
            else: cuire(P, l, int(o.get('ech', 96)), int(o.get('sommets', 256)), int(o['taille']) if 'taille' in o else None)
    if e == 'sens': P.ranger(); sens(P, (tuple(np.array(list(VUES.values())[0][0], float)), (0.53, 0, 0), (0, 0.05, 0.5), (-0.35, -0.1, -0.3)))
    if e == 'paquet': paquet(P, meta, qualite)


# ===================================================================== matières et pièces communes à tous les postes
def matieres_communes():
    m = matiere
    m('panneau', (106, 110, 112), 'Plastic012A', 0.16, 0.30, (0.56, 0.22), 0.00012, usure=((150, 152, 152), 0.55))        # façades : gris ardoise, peinture grainée
    m('panneau2', (84, 87, 89), 'Plastic012A', 0.16, 0.30, (0.55, 0.22), 0.00012, usure=((140, 141, 141), 0.55))
    m('noir', (34, 35, 36), 'Plastic012A', 0.14, 0.35, (0.50, 0.25), 0.00010, usure=((92, 92, 92), 0.45))                 # plastique noir
    m('noirmat', (22, 23, 25), 'Rubber004', 0.25, 0.4, (0.82, 0.2), 0.0001)
    m('joint', (16, 16, 17), 'Rubber004', 0.20, 0.5, (0.62, 0.3), 0.00012, usure=((60, 60, 60), 0.3))
    m('cuir', (41, 41, 42), 'Leather026', 0.22, 0.12, (0.62, 0.08), 0.00005, usure=((62, 61, 60), 0.18), alea=0.03)
    m('habillage', (142, 143, 141), 'Plastic012A', 0.22, 0.25, (0.62, 0.2), 0.00022, usure=((160, 160, 156), 0.35), sale=0.3)        # garnitures claires
    m('habillage2', (100, 102, 103), 'Plastic012A', 0.22, 0.28, (0.64, 0.2), 0.00022, usure=((130, 130, 128), 0.35), sale=0.3)     # montants : gris moyen, peu de reflets
    m('metal', (150, 152, 155), 'Metal009', 0.20, 0.7, (0.34, 0.3), 0.00003, metal=1.0)
    m('chrome', (196, 198, 202), 'Metal009', 0.30, 0.25, (0.16, 0.15), 0.0, metal=1.0)
    m('alu', (128, 131, 134), 'Metal009', 0.25, 0.5, (0.42, 0.25), 0.00003, metal=0.85, usure=((185, 187, 190), 0.5))
    m('bouton', (166, 167, 163), 'Plastic013A', 0.10, 0.4, (0.42, 0.25), 0.00005, usure=((205, 205, 200), 0.3))                  # molettes gris clair
    m('ivoire', (186, 183, 173), 'Plastic013A', 0.10, 0.4, (0.40, 0.25), 0.00004)
    m('rouge', (170, 26, 20), 'Plastic013A', 0.10, 0.4, (0.36, 0.25), 0.00004, usure=((210, 90, 80), 0.4))
    m('jaune', (214, 160, 24), 'Plastic013A', 0.10, 0.4, (0.42, 0.25), 0.00004)
    m('voyant', (26, 26, 28), None, 0.1, 0, (0.22, 0), 0.0)                                                                      # lentille de voyant éteinte
    m('verre', (8, 9, 10), None, 0.1, 0, (0.10, 0), 0.0)
    m('tissu', (52, 62, 80), 'Fabric030', 0.09, 1.0, (0.92, 0.15), 0.0006, sale=0.3)
    m('mouton', (116, 112, 104), 'Carpet012', 0.16, 1.3, (0.96, 0.1), 0.0030)
    m('moquette', (44, 47, 54), 'Carpet012', 0.22, 1.1, (0.97, 0.1), 0.0020, sale=0.5)
    m('sangle', (48, 50, 54), 'Fabric061', 0.05, 0.9, (0.85, 0.15), 0.0004)
    m('mousse', (40, 41, 43), 'Rubber004', 0.2, 0.5, (0.88, 0.15), 0.0002)
    m('papier', (214, 210, 196), 'Plastic018B', 0.3, 0.3, (0.7, 0.2), 0.0)
    m('lampe', (120, 114, 104), None, 0.1, 0, (0.4, 0), 0.0)
    m('dehors', (150, 153, 156), 'Plastic018B', 0.6, 0.3, (0.45, 0.2), 0.0)


def pieces_communes(P):
    """moules répétés. Tous : base en z = 0, z sort du panneau, y vers le haut du panneau."""
    M = Maille(); M.tour([(0.0062, 0), (0.0060, 0.0020), (0.0040, 0.0024), (0.0036, 0.0046)], 5, 'alu', use=[0.5, 0.4, 0.9]); P.moule('bascule_pied', M)
    M = Maille(); M.tour([(0.0019, 0.001), (0.0030, 0.0160), (0.0028, 0.0186), (0.0014, 0.0198)], 6, 'chrome', dens=0.8); P.moule('bascule', M)
    M = Maille(); M.tour([(0.0019, 0.001), (0.0022, 0.008)], 6, 'chrome', tete=False, dens=0.7); M.boite((0, 0, 0.0140), (0.0072, 0.0052, 0.0130), 'ivoire', 0.0011, '', dens=0.8); P.moule('bascule_plate', M)
    # capot de sécurité (articulé en haut)
    for nom, mat in (('capot_rouge', 'rouge'), ('capot_noir', 'noir')):
        M = Maille(); M.plaque(contour(0.0135, 0.0290, 0.0020, 1, 0, -0.0145), 0.0165, mat, 0.0016, z0=0.003, dens=0.9); P.moule(nom, M)
    M = Maille(); M.cadre(contour(0.0185, 0.0345, 0.0016, 1, 0, -0.0145), contour(0.0145, 0.030, 0.0012, 1, 0, -0.0145), 0.0035, 0.003, 'noir', 0.0008, biseau=0.0006); P.moule('capot_socle', M)
    # poussoir carré à deux lentilles (haut : défaut, bas : position)
    M = Maille(); q = lambda c, z: np.column_stack([contour(c, c), np.full(4, z)]); M.anneaux([q(0.0190, 0.0), q(0.0184, 0.0030), q(0.0164, 0.0030), q(0.0160, 0.0008)], 'noir', 'bpb', use=[0.6, 0.3, 0], dens=0.8); P.moule('poussoir_cadre', M)
    M = Maille(); M.plaque(contour(0.0154, 0.0154), 0.0046, 'voyant', 0.0007, z0=0.0005, dens=0.8); P.moule('poussoir', M)
    # lentille de voyant seule (éclaire par la pièce)
    M = Maille(); M.plaque(contour(0.0142, 0.0062, 0.0006, 1), 0.0006, 'voyant', 0.0002, lampe=3, dens=0.7, flanc=False); P.moule('lentille', M)
    M = Maille(); M.plaque(contour(0.0180, 0.0100, 0.0010, 1), 0.0034, 'voyant', 0.0007, lampe=3, dens=0.7); P.moule('voyant', M)
    # sélecteur à barrette : jupe ronde, barrette moulée, trait blanc
    M = Maille(); M.tour([(0.0118, 0), (0.0116, 0.0026), (0.0084, 0.0044)], 10, 'bouton', use=[0.5, 0.2]); M.boite((0, 0.0004, 0.0100), (0.0066, 0.0212, 0.0120), 'bouton', 0.0014, '-z'); M.boite((0, 0.0085, 0.0162), (0.0013, 0.0048, 0.0006), 'noir', 0.0, '-z', dens=0.6); P.moule('selecteur', M)
    M = Maille(); M.tour([(0.0100, 0), (0.0098, 0.0024), (0.0074, 0.0038)], 12, 'noir', use=[0.5, 0.2]); M.boite((0, 0.0003, 0.0088), (0.0056, 0.0182, 0.0106), 'noir', 0.0012, '-z'); M.boite((0, 0.0073, 0.0143), (0.0012, 0.0042, 0.0006), 'ivoire', 0.0, '-z', dens=0.6); P.moule('selecteur_noir', M)
    # molettes cannelées : grande (pilote automatique), petite (rhéostat), double (radio)
    M = Maille(); M.tour([(0.0112, 0), (0.0112, 0.0024), (0.0098, 0.0030), (0.0098, 0.0150), (0.0088, 0.0164)], 26, 'bouton', creneaux=13, k=0.07, de=(2, 3), use=[0, 0.6, 0.5, 0.8]); P.moule('molette', M)
    M = Maille(); M.tour([(0.0085, 0), (0.0074, 0.0018), (0.0068, 0.0110), (0.0056, 0.0122)], 12, 'noir', creneaux=6, k=0.09, de=(1, 2), use=[0.6, 0.5, 0.8]); M.boite((0, 0.0040, 0.0123), (0.0011, 0.0040, 0.0006), 'ivoire', 0.0, '-z', dens=0.6); P.moule('rheostat', M)
    M = Maille(); M.tour([(0.0100, 0), (0.0100, 0.0068), (0.0092, 0.0078), (0.0062, 0.0078), (0.0060, 0.0165), (0.0052, 0.0176), (0.0010, 0.0175)], 20, 'noir', creneaux=10, k=0.07, de=(0, 1), use=[0.6, 0.7, 0.1, 0.5, 0.8, 0]); P.moule('molette_double', M)
    # poussoirs ronds et touches
    M = Maille(); M.tour([(0.0050, 0), (0.0050, 0.0012), (0.0040, 0.0014), (0.0038, 0.0050), (0.0031, 0.0056)], 10, 'bouton', dens=0.8, mats=['noir', 'noir', 'bouton', 'bouton'], use=[0, 0.5, 0, 0.6]); P.moule('bouton_rond', M)
    tronc = lambda a, b, h, k, mat, u=0.5: (lambda M: (M.anneaux([np.column_stack([contour(a, b), np.zeros(4)]), np.column_stack([contour(a - k, b - k), np.full(4, h)])], mat, 'b', tete=True, use=[u], dens=0.8), M)[1])(Maille())      # touche : dix triangles
    M = tronc(0.0122, 0.0092, 0.0030, 0.0026, 'panneau2'); P.moule('touche', M)
    M = Maille(); M.plaque(contour(0.0145, 0.0070), 0.0030, 'noir', 0.0010, dens=0.7); P.moule('touche_plate', M)
    M = Maille(); M.plaque(contour(0.0150, 0.0120, 0.0010, 1), 0.0040, 'bouton', 0.0009, dens=0.8); P.moule('touche_claire', M)
    # disjoncteur : collerette, bouton noir, bague blanche
    M = Maille(); M.tour([(0.0045, 0), (0.0033, 0.0066)], 5, 'noir', dens=0.6, use=[0.6]); P.moule('disjoncteur', M)
    # fixation quart de tour en relief
    M = Maille(); M.tour([(0.0042, 0), (0.0038, 0.0010)], 6, 'alu', dens=0.8); P.moule('fixation', M)


def joint(P, moule, n, d, garde=None, e=0.0017, vis=0.0, ecart=0.013):
    """joint creux là où le plan n·p = d coupe une paroi posée par « fixe » : trait sombre et son arête claire (deux triangles par facette, net à
    toute distance) ; vis : pas des vis posées le long du joint ; garde(p) : ne garder que ces points"""
    M = P.moules[moule]; f = M.fini(); m = next(i['m'] for i in P.inst if i['moule'] == moule); p = app(m, f['p']); n = _n(n); reste = vis / 2
    seg = []
    for t in f['ix']:
        q = p[t]; h = q @ n - d; co = []
        for a, b in ((0, 1), (1, 2), (2, 0)):
            if (h[a] > 0) != (h[b] > 0): co.append(q[a] + (q[b] - q[a]) * (h[a] / (h[a] - h[b])))
        if len(co) == 2 and np.linalg.norm(co[1] - co[0]) > 1e-4 and not (garde and not garde((co[0] + co[1]) / 2)): seg.append([co[0], co[1], _n(np.cross(q[1] - q[0], q[2] - q[0]))])
    # facettes voisines et alignées : un seul trait
    k = True
    while k:
        k = False
        for i in range(len(seg)):
            for j in range(i + 1, len(seg)):
                a, b, z = seg[i]; c, e_, y = seg[j]
                for u, v, w, x in ((a, b, c, e_), (a, b, e_, c), (b, a, c, e_), (b, a, e_, c)):       # v touche w
                    if np.linalg.norm(v - w) < 4e-4 and _n(v - u) @ _n(x - w) > 0.9985 and z @ y > 0.995: seg[i] = [u, x, _n(z + y)]; del seg[j]; k = True; break
                if k: break
            if k: break
    for a, b, z in seg:
        L = np.linalg.norm(b - a)
        if L < 2e-3: continue
        c = (a + b) / 2; k = repere(c, b - a, np.cross(z, b - a)); P.trait(k, [(-L / 2, 0), (L / 2, 0)], e, (17, 17, 18), 0.0005, 0); P.trait(k, [(-L / 2, -e * 0.85), (L / 2, -e * 0.85)], e * 0.45, (196, 196, 190), 0.0005, 0)
        t_ = reste
        while vis and t_ < L:
            for w in (-1, 1): P.texte(k, '§vis', -L / 2 + t_, w * ecart, 0.0062, (30, 31, 32), z=0.0006, lum=0, angle=(t_ * 9000) % 90)
            t_ += vis
        reste = t_ - L


def bascule(P, m, nom, x, y, cle=None, plate=False, etat=1, deg=24, garde=None, etats=None):
    """interrupteur à bascule ; y+ = marche. garde : 'rouge' ou 'noir' (capot relevable)"""
    q = m @ T(x, y, 0); pi = P.piece(nom, 'rot', q, (1, 0, 0), (0, 0, 0.002), deg, -deg, cle, etats, pos=etat); P.pose('bascule_pied', q); P.pose('bascule_plate' if plate else 'bascule', q, pi)
    if garde:
        g = m @ T(x, y + 0.016, 0); P.pose('capot_socle', g); P.pose('capot_' + garde, g, P.piece(nom + '.capot', 'rot', g, (1, 0, 0), (0, 0, 0.006), 0, -105, None, None, pos=0, garde=nom))
    return pi


def poussoir(P, m, nom, x, y, haut='', bas='', cle=None, ch=(255, 170, 40), cb=(120, 255, 140), t=0.0032):
    """poussoir lumineux : légende du haut (défaut) et du bas (position), chacune un voyant commandé par son nom"""
    q = m @ T(x, y, 0); P.pose('poussoir_cadre', q); pi = P.piece(nom, 'trans', q, (0, 0, -1), (0, 0, 0), 0, 0.0014, cle, None, pos=0); P.pose('poussoir', q, pi)
    for s, l, c, n in ((1, haut, ch, '.defaut'), (-1, bas, cb, '.marche')):
        if not l: continue
        vo = P.piece(nom + n, 'voyant', coul=[round(v / 255, 3) for v in c], suit=cle or nom, quand='defaut' if s > 0 else 'non' if l in ('ARRÊT', 'VIDE') else 'oui'); lg = l.split('|')
        for k, li in enumerate(lg): P.texte(q, li, 0, s * 0.0038 + (0.0016 * (1 if k == 0 else -1) if len(lg) > 1 else 0), min(t, 0.0215 / max(4.2, len(li))) * (0.8 if len(lg) > 1 else 1), c, z=0.0054, piece=vo, gras=700)
    return pi


def selecteur(P, m, nom, x, y, reperes=(), cle=None, noir=False, pos=0, pas=None, r=0.0165, t=0.0026, a0=None):
    """sélecteur rotatif et ses repères répartis autour"""
    n = max(2, len(reperes)); pas = pas or (30 if n < 7 else 24); a0 = a0 if a0 is not None else (n - 1) * pas / 2; q = m @ T(x, y, 0)
    P.pose('selecteur_noir' if noir else 'selecteur', q, P.piece(nom, 'rot', q, (0, 0, 1), (0, 0, 0), a0, a0 - (n - 1) * pas, cle, list(reperes), pos=pos / (n - 1)))
    for k, l in enumerate(reperes):
        a = rad(90 + a0 - k * pas); c, s = math.cos(a), math.sin(a); d = r + (0.0022 + len(l) * t * 0.33 * abs(c))
        P.trait(q, [(c * (r - 0.0032), s * (r - 0.0032)), (c * r, s * r)], 0.0006)
        if l: P.texte(q, l, c * d, s * (r + 0.0024), t)


def molette(P, m, nom, x, y, genre='molette', cle=None, tours=1, pos=0.5):
    q = m @ T(x, y, 0); P.pose(genre, q, P.piece(nom, 'rot', q, (0, 0, 1), (0, 0, 0), 150 * tours, -150 * tours, cle, None, pos=pos))


def rangee(P, m, x0, y, dx, noms, genre='bascule', prefixe='', cles=None, etats=None, h=0.0026, dy=0.0165):
    """une rangée d’interrupteurs étiquetés : noms = ['BATT', 'POMPE|GAUCHE', …] (« | » : deux lignes) ; genre : bascule ou poussoir"""
    for k, t in enumerate(noms):
        if not t: continue
        x = x0 + k * dx; cle = cles[k] if cles else None; l = t.split('|')
        if genre == 'poussoir': poussoir(P, m, '%sp%d' % (prefixe, k), x, y, '', '', cle)
        else: bascule(P, m, '%sb%d' % (prefixe, k), x, y, cle, etat=etats[k] if etats else 1)
        for j, q in enumerate(l): P.texte(m, q, x, y + dy + (len(l) - 1 - j) * h * 1.45, h)


def cadran(P, m, nom, x, y, d=0.079, titre=None, vis=True):
    """un instrument rond encastré : lunette, quatre vis, verre ; nom = nom de l’écran (les cadrans de avion-modeles.js : 'cadran_vitesse'…)"""
    k = 'lunette_%d' % round(d * 1e4); r = d / 2; q = m @ T(x, y, 0)
    if k not in P.moules:
        M = Maille(); M.anneaux([app(np.eye(4), np.column_stack([cercle(a, 28), np.full(28, z)])) for a, z in ((r * 1.16, 0.0), (r * 1.14, 0.0030), (r * 1.09, 0.0040), (r * 1.02, 0.0036), (r * 0.99, 0.0006))], 'noir', use=[0.2, 0.6, 0.3, 0], dens=1.0, lum=1.0); P.moule(k, M)
    P.pose(k, q); P.ecran(nom, q, d, d, z=0.0009, rond=True)
    if vis:
        for a in (45, 135, 225, 315): P.texte(q, '§vis', math.cos(rad(a)) * r * 1.33, math.sin(rad(a)) * r * 1.33, 0.0052, (24, 25, 26), lum=0, angle=a * 1.7)
    if titre: P.texte(q, titre, 0, r * 1.16 + 0.0030, 0.0024)
