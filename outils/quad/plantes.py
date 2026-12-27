#!/usr/bin/env python3
"""Crampons (jeu quad) : la végétation. Treize essences d’ici, fabriquées de bout en bout.

    python outils/quad/plantes.py sources               télécharge les feuilles, les herbes et les écorces scannées (CC0)
    python outils/quad/plantes.py feuilles              redresse chaque feuille scannée et lui donne la couleur de son essence
    python outils/quad/plantes.py rameaux [noms...]     construit les rameaux, feuille par feuille, et les photographie (Cycles)
    python outils/quad/plantes.py atlas                 assemble plantes.webp et plantes-relief.webp
    python outils/quad/plantes.py arbres [essences...]  construit troncs, charpentes et houppiers, et écrit plantes.bin (cinq à dix minutes ;
                                                        avec un choix d’essences : un essai, rangé dans le dossier de travail)
    python outils/quad/plantes.py tout                  tout, dans l’ordre

Python de l’atelier (numpy, scipy, opencv, pillow, requests, bpy). ATELIER : dossier de travail (défaut : ../atelier à côté du dépôt).
Sorties : data/quad/nature/plantes.bin, plantes.webp, plantes-relief.webp. Format : docs/JEU-QUAD.md, § 6.4.

Idées directrices
 - Une feuille d’arbre fait la taille d’une vraie feuille, à toute distance : 1,5 à 2 mm par point d’image pour les rameaux ; 7 à 9 mm pour
   les « grappes » (g_…), des bouts de branche d’un mètre à un mètre et demi où dix à cent rameaux ou pinceaux d’aiguilles sont
   photographiés ensemble. Une grappe garde sa vraie part de ciel, et la couleur moyenne des rameaux qu’elle remplace.
 - Un rameau est couché sur la DIAGONALE de son carreau, tige du coin bas gauche au coin haut droit : le carreau est rempli, et la plaque
   (un cerf-volant plié le long de la tige, creux et arqué) n’est jamais plate. Toujours le carreau entier : un rameau recoupé
   montrerait des feuilles tranchées droit.
 - La lumière n’est jamais peinte : couleur nue, avec seulement le creux entre les feuilles du rameau ; le reste vient des normales, de
   l’ombre propre calculée dans le houppier et du soleil du jeu.
 - Trois niveaux tirés du même squelette. Pour les arbres et les buissons à rameaux, les niveaux moyen et lointain ne livrent que le bois : le jeu
   y pose, au chargement, des grappes tournées vers l’œil, là où sont les rameaux du niveau proche (« grouper », dans quad-nature.js). Moins
   de rameaux, mais agrandis, donnaient aux pins des feuilles d’érable ; de grandes plaques fixes se voyaient. Les plantes à touffes et le cyprès gardent leurs trois mailles entières.
 - Chaque morceau d’écorce est droit, jamais en miroir ; sa largeur vraie est dans meta.metres.
"""
import json, math, os, sys, struct, zlib, time

FILS = int(os.environ.get('FILS', '2'))
for _v in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS'):       # avant numpy. À fils comptés, le même outil redonne le même fichier, à l’octet ; le retoucher peut déplacer des détails partout (arrondis)
    os.environ.setdefault(_v, str(FILS))
import numpy as np

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.abspath(os.path.join(ICI, '..', '..'))
ATELIER = os.environ.get('ATELIER', os.path.abspath(os.path.join(RACINE, '..', 'atelier')))
TRAVAIL = os.path.join(ATELIER, 'nature')
SOURCES = os.path.join(TRAVAIL, 'sources')
FEUILLES = os.path.join(TRAVAIL, 'feuilles')
RAMEAUX = os.path.join(TRAVAIL, 'rameaux')
SORTIE = os.path.join(RACINE, 'data', 'quad', 'nature')


# ================================================================== 1. sources (CC0 : ambientCG et Poly Haven)
# feuilles scannées : côté où se trouve la base de la feuille
SCANS = {
    'LeafSet016': 'bas',      # chêne (feuilles lobées)
    'LeafSet022': 'bas',      # feuilles ovales, nervures nettes
    'LeafSet013': 'bas',      # feuilles étroites
    'LeafSet023': 'gauche',   # feuilles en cœur (peuplier)
    'LeafSet002': 'bas',      # brins de buis
    'LeafSet019': 'droite',   # palmes de cyprès
    'Foliage001': 'bas',      # lames d’herbe et de roseau
    'Foliage002': 'bas', 'Foliage004': 'bas',      # épis
}
ECORCES_ACG = ['Bark001', 'Bark004']
ECORCES_PH = ['pine_bark', 'japanese_camphor_bark']


def sources():
    import io, zipfile, requests
    h = {'User-Agent': 'jeu-familial/1.0'}
    for i in list(SCANS) + ECORCES_ACG:
        d = os.path.join(SOURCES, 'acg', i)
        if os.path.isdir(d) and any(n.endswith('.jpg') for n in os.listdir(d)):
            continue
        r = requests.get('https://ambientcg.com/get', params={'file': i + '_2K-JPG.zip'}, headers=h, timeout=300)
        r.raise_for_status(); os.makedirs(d, exist_ok=True)
        z = zipfile.ZipFile(io.BytesIO(r.content))
        for n in z.namelist():
            if n.lower().endswith(('.jpg', '.png')):
                open(os.path.join(d, os.path.basename(n)), 'wb').write(z.read(n))
        print('reçu', i)
    for i in ECORCES_PH:
        t = requests.get('https://api.polyhaven.com/files/' + i, headers=h, timeout=60).json()
        for k in ('Diffuse', 'nor_gl'):
            if k not in t:
                continue
            x = t[k]['2k']; x = x.get('jpg') or x['png']
            f = os.path.join(SOURCES, 'phtex', i, k + '.' + x['url'].rsplit('.', 1)[1])
            if not (os.path.exists(f) and os.path.getsize(f) == x['size']):
                os.makedirs(os.path.dirname(f), exist_ok=True)
                open(f, 'wb').write(requests.get(x['url'], headers=h, timeout=300).content); print('reçu', i, k)


# ================================================================== 2. feuilles : gabarits redressés, base en bas, pointe en haut
def srgb_lin(c):
    c = np.asarray(c, float); return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def lin_srgb(c):
    c = np.clip(np.asarray(c, float), 0, None); return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)


def etaler(rgb, plein):
    """étale les couleurs du plein sous le vide : plus proche point plein"""
    from scipy import ndimage
    if plein.all() or not plein.any():
        return rgb
    j = ndimage.distance_transform_edt(~plein, return_distances=False, return_indices=True)
    return rgb[tuple(j)]


def decouper(scan):
    """les feuilles d’une planche, chacune redressée : liste de (couleur sRGB 0..1, alpha 0..1, normale), base en bas"""
    import cv2
    d = os.path.join(SOURCES, 'acg', scan, scan + '_2K-JPG_')
    a = cv2.imread(d + 'Opacity.jpg', 0); c = cv2.imread(d + 'Color.jpg')[:, :, ::-1]; n = cv2.imread(d + 'NormalGL.jpg')[:, :, ::-1]
    m = (cv2.GaussianBlur(a, (0, 0), 1.2) > 127).astype(np.uint8)
    nb, lab, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    r = []
    for k in range(1, nb):
        x, y, w, h, s = st[k]
        if s < .0016 * a.size:
            continue
        g = 12
        x0, y0, x1, y1 = max(0, x - g), max(0, y - g), min(a.shape[1], x + w + g), min(a.shape[0], y + h + g)
        ak = np.where(cv2.dilate((lab[y0:y1, x0:x1] == k).astype(np.uint8), np.ones((3, 3))) > 0, a[y0:y1, x0:x1], 0).astype(np.float32) / 255
        ck = c[y0:y1, x0:x1].astype(np.float32) / 255; nk = n[y0:y1, x0:x1].astype(np.float32) / 127.5 - 1
        q = {'bas': 0, 'gauche': 1, 'droite': 3}[SCANS[scan]]     # quarts de tour vers la gauche (np.rot90) pour mettre la base en bas
        if q:
            ak, ck, nk = np.rot90(ak, q), np.rot90(ck, q), np.rot90(nk, q)
            nx, ny = nk[..., 0].copy(), nk[..., 1].copy()
            nk = np.stack([-ny, nx, nk[..., 2]], -1) if q == 1 else np.stack([ny, -nx, nk[..., 2]], -1)
        # les bords scannés portent un liséré blanc : on rogne de deux points et on réétale la couleur
        coeur = cv2.erode((ak > .5).astype(np.uint8), np.ones((7, 7))) > 0
        ck = etaler(ck, coeur); nk = etaler(nk, coeur)
        ak = cv2.GaussianBlur(cv2.erode(ak, np.ones((3, 3))), (0, 0), .8)
        r.append((np.ascontiguousarray(ck), np.ascontiguousarray(ak), np.ascontiguousarray(nk), (x, y)))
    r.sort(key=lambda t: (round(t[3][1] / 700), t[3][0]))
    return [t[:3] for t in r]


def teinter(rgb, poids, vise, force=1., contraste=1.):
    """donne à une feuille la couleur moyenne visée (sRGB 0..255), en gardant ses nervures et ses taches"""
    import cv2
    lab = cv2.cvtColor(rgb.astype(np.float32), cv2.COLOR_RGB2LAB)
    p = poids[..., None] > .5
    moy = np.array([lab[..., i][p[..., 0]].mean() for i in range(3)])
    v = cv2.cvtColor(np.asarray(vise, np.float32).reshape(1, 1, 3) / 255, cv2.COLOR_RGB2LAB).reshape(3)
    lab = (lab - moy) * np.array([contraste, contraste * .8, contraste * .8], np.float32) + (moy + (v - moy) * force)
    return np.clip(cv2.cvtColor(lab.astype(np.float32), cv2.COLOR_LAB2RGB), 0, 1)


# une planche par essence : une colonne par feuille, deux rangs (dessus, dessous). Couleurs sRGB relevées sur l’essence en plein jour.
#   scan, n° des feuilles, case (largeur, hauteur), dessus, dessous, contraste, étirement en largeur, variantes [(part, dr, dv, db)]
PLANCHES = {
    'yeuse': dict(scan='LeafSet022', no=[1, 2, 4, 5], case=(128, 256), dessus=(66, 78, 45), dessous=(128, 133, 110), contraste=.75, etire=1.05,
                  tons=[(0, 0, 0), (-9, -10, -7), (16, 18, 4), (40, 44, 14)]),
    'blanc': dict(scan='LeafSet016', no=[0, 1, 3, 4, 5], case=(192, 256), dessus=(84, 98, 53), dessous=(116, 127, 93), contraste=.85, etire=1.,
                  tons=[(0, 0, 0), (-10, -8, -6), (17, 17, 6)]),
    'olivier': dict(scan='LeafSet013', no=[1, 3, 4, 2], case=(80, 256), dessus=(93, 104, 73), dessous=(158, 165, 143), contraste=.42, etire=.95,
                    tons=[(0, 0, 0), (-9, -9, -7), (12, 13, 8)]),
    'peuplier': dict(scan='LeafSet023', no=[0, 1, 2, 3, 4, 5], case=(176, 256), dessus=(86, 104, 51), dessous=(116, 131, 88), contraste=.8, etire=1.05,
                     tons=[(0, 0, 0), (-10, -9, -6), (18, 16, 4)]),
    'arbousier': dict(scan='LeafSet022', no=[1, 2, 4, 5], case=(112, 256), dessus=(70, 91, 42), dessous=(110, 127, 80), contraste=1., etire=.88,
                      tons=[(0, 0, 0), (-10, -12, -6), (20, 22, 8), (52, 34, 6)]),
    'ciste': dict(scan='LeafSet013', no=[1, 3, 4], case=(72, 256), dessus=(78, 91, 48), dessous=(112, 120, 86), contraste=.5, etire=.85,
                  tons=[(0, 0, 0), (-10, -10, -6), (14, 14, 4), (44, 26, 2)]),
    'cotonneux': dict(scan='LeafSet022', no=[1, 2, 4, 5], case=(112, 256), dessus=(138, 147, 113), dessous=(160, 165, 138), contraste=.6, etire=.85,
                      tons=[(0, 0, 0), (-14, -13, -12), (12, 12, 10)]),
    'buis': dict(scan='LeafSet002', no=[0, 1, 2, 3, 4, 5], case=(144, 288), dessus=(70, 84, 42), dessous=(102, 114, 72), contraste=.95, etire=1.,
                 tons=[(0, 0, 0), (18, 17, 4)]),
    'cypres': dict(scan='LeafSet019', no=[1, 2], case=(224, 512), dessus=(58, 74, 44), dessous=(66, 82, 52), contraste=1., etire=1.,
                   tons=[(0, 0, 0), (13, 13, 5), (-8, -9, -5)]),
    'roseau': dict(scan='Foliage001', no=[0, 1, 3, 4, 7], case=(48, 512), dessus=(120, 139, 82), dessous=(134, 150, 100), contraste=.7, etire=1.,
                   tons=[(0, 0, 0), (22, 14, 4), (72, 40, 32)]),
    'lame': dict(scan='Foliage001', no=[1, 3, 5, 7], case=(40, 512), dessus=(190, 167, 117), dessous=(200, 180, 134), contraste=.55, etire=1.,
                 tons=[(0, 0, 0), (-32, -34, -30), (18, 20, 22), (-62, -34, -44)]),
    'epi': dict(scan='Foliage002', no=[0, 1, 2, 3], case=(112, 560), dessus=(188, 167, 124), dessous=(180, 160, 118), contraste=.9, etire=1.,
                tons=[(0, 0, 0), (-22, -24, -22)]),
    'barbe': dict(scan='Foliage004', no=[0, 1, 2, 4, 6, 7], case=(80, 400), dessus=(206, 184, 136), dessous=(200, 178, 132), contraste=1., etire=1.,
                  tons=[(0, 0, 0), (-18, -22, -22)]),
}


def feuilles():
    import cv2
    os.makedirs(FEUILLES, exist_ok=True); garde = {}
    infos = {}
    for nom, d in PLANCHES.items():
        if d['scan'] not in garde:
            garde[d['scan']] = decouper(d['scan'])
        F = garde[d['scan']]; cw, ch = d['case']; col = [(i, t) for t in d['tons'] for i in d['no']]
        im = np.zeros((2 * ch, cw * len(col), 4), np.float32); no = np.zeros((2 * ch, cw * len(col), 3), np.float32); no[..., 2] = 1
        for k, (i, ton) in enumerate(col):
            c, a, n = F[i]
            ys, xs = np.nonzero(a > .4); c, a, n = [z[ys.min():ys.max() + 1, xs.min():xs.max() + 1] for z in (c, a, n)]
            e = min((ch - 6) / a.shape[0], (cw - 4) / (a.shape[1] * d['etire']))
            w, h = max(2, round(a.shape[1] * e * d['etire'])), max(2, round(a.shape[0] * e))
            f = dict(interpolation=cv2.INTER_AREA)
            a2 = cv2.resize(a, (w, h), **f); n2 = cv2.resize(n, (w, h), **f)
            for rang, vise in enumerate((d['dessus'], d['dessous'])):
                kc = d['contraste'] * (1 if rang == 0 else .55); tn = np.array(ton) * (1 if rang == 0 else .25)
                c2 = cv2.resize(teinter(c, a, np.clip(np.array(vise) + tn, 4, 250), 1, kc), (w, h), **f)
                if rang:
                    c2 = c2[:, ::-1]; ar, nr = a2[:, ::-1], n2[:, ::-1] * [-1, 1, 1]
                else:
                    ar, nr = a2, n2
                y0 = (rang + 1) * ch - 3 - h; x0 = k * cw + (cw - w) // 2                 # base posée en bas de la case
                im[y0:y0 + h, x0:x0 + w, :3] = c2; im[y0:y0 + h, x0:x0 + w, 3] = ar; no[y0:y0 + h, x0:x0 + w] = nr
        for rang in range(2):                                                             # couleurs étalées case par case
            for k in range(len(col)):
                z = (slice(rang * ch, (rang + 1) * ch), slice(k * cw, (k + 1) * cw))
                im[z][..., :3] = etaler(im[z][..., :3], im[z][..., 3] > .5)
        cv2.imwrite(os.path.join(FEUILLES, nom + '.png'), (np.clip(im[..., [2, 1, 0, 3]], 0, 1) * 255 + .5).astype(np.uint8))
        no /= np.linalg.norm(no, axis=2, keepdims=True) + 1e-6
        cv2.imwrite(os.path.join(FEUILLES, nom + '-n.png'), (np.clip(no[..., ::-1] * .5 + .5, 0, 1) * 255 + .5).astype(np.uint8))
        infos[nom] = dict(n=len(col), par_ton=len(d['no']), tons=len(d['tons']), rapport=cw / ch)
        print(nom, im.shape, len(col), 'feuilles')
    json.dump(infos, open(os.path.join(FEUILLES, 'planches.json'), 'w'))



# ================================================================== 3. rameaux : construits brin par brin, photographies de face
def unite(v):
    v = np.asarray(v, float); return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


def tourner(v, axe, a):
    """rotation de v autour d’un axe unitaire (Rodrigues), vectorisée"""
    v, axe = np.asarray(v, float), np.asarray(axe, float); a = np.asarray(a, float)[..., None]
    return v * np.cos(a) + np.cross(axe, v) * np.sin(a) + axe * (v * axe).sum(-1, keepdims=True) * (1 - np.cos(a))


class Brin:
    """un rameau : y vers la pointe, x en travers, z vers l’œil (la lumière). Bois et aiguilles en couleur par sommet, feuilles en photo."""

    def __init__(s, graine):
        s.r = np.random.default_rng(graine)
        s.lots = {}; s.dedans = None                                     # matière → listes (V, F, UV, C, T) ; dedans(V) : reste dans le carreau

    def ajoute(s, mat, V, F, UV=None, C=(1, 1, 1), T=0., grain=0):
        """V (n,3), F (m,4) quadrilatères, C couleur sRGB 0..255 (n,3), T translucidité (n,) ; grain : sommets par feuille ou par aiguille"""
        V, F = np.asarray(V, float), np.asarray(F)
        if s.dedans is not None and grain:                               # ce qui sort du carreau tombe : jamais de feuille coupée
            ok = s.dedans(V).reshape(-1, grain).all(1)
            if not ok.all():
                garde = np.repeat(ok, grain); nu = np.cumsum(garde) - 1; F = nu[F[garde[F[:, 0]]]]; V = V[garde]
                C = np.broadcast_to(np.asarray(C, float), (len(garde), 3))[garde]; T = np.broadcast_to(np.asarray(T, float), (len(garde),))[garde]; UV = None if UV is None else np.asarray(UV)[garde]
        l = s.lots.setdefault(mat, dict(V=[], F=[], UV=[], C=[], T=[], n=0)); n = len(V)
        if not n:
            return
        l['V'].append(V); l['F'].append(F + l['n']); l['n'] += n
        l['UV'].append(np.zeros((n, 2)) if UV is None else UV)
        l['C'].append(np.broadcast_to(np.asarray(C, float), (n, 3))); l['T'].append(np.broadcast_to(np.asarray(T, float), (n,)))

    def axe(s, p, d, long, n=6, plie=.25, vers=None, force=0.):
        """ligne vivante : n segments, direction qui ondule et que l’on attire vers « vers »"""
        r = s.r; p = np.array(p, float); d = unite(d); P = [p]
        for _ in range(n):
            d = d + r.normal(size=3) * plie / math.sqrt(n)
            if vers is not None:
                d = d + np.asarray(vers, float) * force / n
            d = unite(d); p = p + d * long / n; P.append(p)
        P = np.array(P)
        if s.dedans is not None:                                         # une pousse s’arrête au bord du carreau
            k = np.nonzero(~s.dedans(P * [1.04, 1, 1]))[0]; P = P[:max(3, k[0])] if len(k) and k[0] > 0 else P
        return P

    def tige(s, Ls, part, n, plie):
        """la tige du rameau : elle ondule, mais finit sur la diagonale"""
        garde, s.dedans = s.dedans, None; A = s.axe((0, 0, 0), (0, 1, 0), Ls * part, n, plie); s.dedans = garde; u = np.linspace(0, 1, len(A))[:, None]
        A = A - A[-1] * [1, 0, 1] * u; A[:, 1] *= Ls * part / A[-1, 1]; return A

    def tube(s, P, r0, r1, coul, cotes=5, var=.12):
        P = np.asarray(P, float); n = len(P); t = unite(np.gradient(P, axis=0))
        a = unite(np.cross(t, [.13, .21, .97])); b = np.cross(t, a); w = np.arange(cotes) * 2 * math.pi / cotes
        ray = np.linspace(r0, r1, n) * (1 + .10 * s.r.normal(size=n)).clip(.75, 1.25)
        V = P[:, None] + (a[:, None] * np.cos(w)[None, :, None] + b[:, None] * np.sin(w)[None, :, None]) * ray[:, None, None]
        i, j = np.meshgrid(np.arange(n - 1), np.arange(cotes), indexing='ij'); j2 = (j + 1) % cotes
        F = np.stack([i * cotes + j, i * cotes + j2, (i + 1) * cotes + j2, (i + 1) * cotes + j], -1).reshape(-1, 4)
        C = np.asarray(coul, float) * (1 + var * s.r.normal(size=(n * cotes, 1)))
        s.ajoute('bois', V.reshape(-1, 3), F, None, C.clip(2, 250), 0.)

    def feuilles(s, planche, P, D, N, L, no, teinte=None, arc=.12, pli=.25, tr=.75, vrille=0.):
        """n feuilles photographiées : base P, vers D, dessus tourne vers N, longueur L (m), colonne no de la planche"""
        n = len(P)
        if not n:
            return
        d = INFOS[planche]; D = unite(D); X = unite(np.cross(D, N)); N = np.cross(X, D)
        L = np.broadcast_to(np.asarray(L, float), (n,)); la = L * d['rapport']
        S = np.linspace(0, 1, 6); Q = np.array([-.5, 0, .5]); arc = np.broadcast_to(arc, (n,)); pli = np.broadcast_to(pli, (n,))
        S_, Q_ = np.meshgrid(S, Q, indexing='ij'); S_, Q_ = S_.ravel(), Q_.ravel()
        h = -arc[:, None] * L[:, None] * S_ ** 2 * 1.6 + pli[:, None] * la[:, None] * np.abs(Q_) * 2 * .5 * np.sin(math.pi * np.clip(S_, .05, .95))
        Xt = X[:, None] * np.cos(vrille * S_)[None, :, None] + N[:, None] * np.sin(vrille * S_)[None, :, None]
        V = P[:, None] + D[:, None] * (L[:, None] * S_)[..., None] + Xt * (la[:, None] * Q_)[..., None] + N[:, None] * h[..., None]
        ns, nq = len(S), 3; i, j = np.meshgrid(np.arange(ns - 1), np.arange(nq - 1), indexing='ij')
        F = np.stack([i * nq + j, i * nq + j + 1, (i + 1) * nq + j + 1, (i + 1) * nq + j], -1).reshape(-1, 4)
        F = (F[None] + (np.arange(n) * ns * nq)[:, None, None]).reshape(-1, 4)
        u = (np.asarray(no)[:, None] + .5 + Q_ * .98) / d['n']; v = np.broadcast_to(.5 + .5 * (.004 + S_ * .992), u.shape)
        C = np.full((n, 3), 255.) if teinte is None else np.asarray(teinte, float)
        s.ajoute(planche, V.reshape(-1, 3), F, np.stack([u, v], -1).reshape(-1, 2), np.repeat(C, ns * nq, 0), tr, ns * nq)

    def aiguilles(s, P, D, L, larg, C0, C1, arc=0., vers=(0, 0, 1), tr=.35, face=.75):
        """n aiguilles : lames de trois segments, assez tournées vers l’œil pour garder leur largeur"""
        n = len(P)
        if not n:
            return
        D = unite(D); L = np.broadcast_to(np.asarray(L, float), (n,)); larg = np.broadcast_to(np.asarray(larg, float), (n,))
        S = np.array([0, .33, .68, 1.]); K = np.array([.85, 1, .92, .22]); vers = np.asarray(vers, float)
        X = unite(np.cross(D, unite(np.array([0, 0, 1.]) * face + s.r.normal(size=(n, 3)) * (1 - face))))
        A = P[:, None] + D[:, None] * (L[:, None] * S)[..., None] + vers * (L[:, None] * arc * S ** 2)[..., None]
        V = np.stack([A - X[:, None] * (larg[:, None] * K * .5)[..., None], A + X[:, None] * (larg[:, None] * K * .5)[..., None]], 2)
        i = np.arange(3)
        F = np.stack([i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], -1); F = (F[None] + (np.arange(n) * 8)[:, None, None]).reshape(-1, 4)
        C0, C1 = np.broadcast_to(C0, (n, 3)), np.broadcast_to(C1, (n, 3))
        C = C0[:, None] * (1 - S)[None, :, None] + C1[:, None] * S[None, :, None]
        s.ajoute('aiguille', V.reshape(-1, 3), F, None, np.repeat(C.reshape(-1, 3), 2, 0).clip(2, 250), tr, 8)


def le_long(P, s):
    """points et directions à l’abscisse s (0..1) d’une ligne brisée"""
    P = np.asarray(P, float); s = np.clip(np.asarray(s, float), 0, 1) * (len(P) - 1); i = np.minimum(s.astype(int), len(P) - 2); f = (s - i)[..., None]
    return P[i] * (1 - f) + P[i + 1] * f, unite(P[i + 1] - P[i])


def cone(r, D, angle, tour):
    """directions à « angle » (rad) de D, tournées de « tour » autour"""
    D = unite(D); u = unite(np.cross(D, np.where(np.abs(D[..., 2:3]) < .9, [[0, 0, 1.]], [[1., 0, 0]]))); w = np.cross(D, u)
    a, t = np.asarray(angle)[..., None], np.asarray(tour)[..., None]
    return D * np.cos(a) + (u * np.cos(t) + w * np.sin(t)) * np.sin(a)


OR = math.pi * (3 - math.sqrt(5))                                          # angle d’or


def portee(s, a, Ls, marge=1.):
    """longueur d’une pousse née à l’abscisse s, à l’angle a de la tige, avant de sortir du cerf-volant"""
    l = Ls * (1 - s) / (math.sin(a) + math.cos(a)); q = math.sin(a) - math.cos(a)
    if q > .02:
        l = min(l, Ls * s / q)
    return l * marge


# ------------------------------------------------------------------ résineux
def brosse(B, P, long, n, L, larg, vert, bout, ouvre=(58, 16), vieux=.04, arc=.10, meche=1, ecarte=6., pied=.92):
    """une pousse couverte d’aiguilles sur ses « long » derniers mètres. meche : les aiguilles vont par petits paquets (écartés de quelques degrés) :
    de loin, ce sont les paquets et les jours entre eux que l’on voit, pas les aiguilles"""
    r = B.r; lt = np.linalg.norm(np.diff(P, axis=0), axis=1).sum(); f = min(1, long / lt); g = max(1, int(round(n / meche))); n = g * meche
    k = np.arange(g); u = ((k + r.random(g)) / g) ** .85; p, d = le_long(P, 1 - f + f * u); v = np.repeat(1 + .12 * r.normal(size=(g, 1)), meche, 0)
    a = np.radians(ouvre[0] + (ouvre[1] - ouvre[0]) * u + r.normal(size=g) * 9); tour = k * OR + r.normal(size=g) * .3
    a, tour, u, p, d = [np.repeat(x, meche, 0) for x in (a, tour, u, p, d)]; a = (a + np.radians(ecarte) * r.normal(size=n)).clip(.05, 1.5); tour = tour + np.radians(ecarte * 1.6) * r.normal(size=n)
    q = cone(r, d, a, tour); q[:, 2] = q[:, 2] * .8 + .10; q = unite(q)
    c = np.asarray(vert, float) * (1 + .08 * r.normal(size=(n, 1))) * v * (.80 + .28 * u[:, None]); c = c + r.normal(size=(n, 1)) * [5, 2, 3]
    h = np.repeat(r.random(g) < vieux * (1.6 - u[::meche]), meche); c[h] = np.array([150, 104, 58]) * (.7 + .5 * r.random((h.sum(), 1)))
    b = c * 1.04 + np.asarray(bout, float)
    B.aiguilles(p, q, L * (.78 + .30 * r.random(n)) * (1 - .25 * u ** 4), larg * (.85 + .3 * r.random(n)), c * pied, b, arc)


def etoile(B, p, d, n, L, larg, vert, bout, epi=.030, vieux=.03):
    """un pinceau vu par le bout : les aiguilles rayonnent en étoile autour du bourgeon"""
    z = unite(np.asarray(d, float) * .45 + B.r.normal(size=3) * .22 + [0, 0, 1.]); brosse(B, np.asarray(p) + z * np.linspace(0, epi, 4)[:, None], epi, n, L, larg, vert, bout, (88, 40), vieux, .08, meche=2, ecarte=5.)


def rameau_de_pin(B, Ls, bois, clair, vert, bout, r0, pas, court, angle, long, L, larg, n, etoiles, sous, ouvre, tertiaires=True):
    """pousses en désordre, bois nu, et des aiguilles sur les seuls « long » derniers mètres de chacune : de loin, on voit des pinceaux et le ciel entre eux, jamais une plaque.
    etoiles : part des pinceaux qui se présentent par le bout"""
    r = B.r; A = B.tige(Ls, .91, 18, .24); B.tube(A, r0, r0 * .36, bois, 6); T = [(A[-6:], 1.)]; cote = r.choice([-1, 1]); s = .10
    while s < .94:
        a = math.radians(r.uniform(*angle)); l = min(portee(s, a, Ls, r.uniform(.80, .97)), Ls * (.24 + .34 * min(1, s / .30))) * r.uniform(*court); p, d = le_long(A, [s])
        if l > long * .6:
            C = B.axe(p[0], tourner(d[0], [0, 0, 1], -cote * a) + [0, 0, r.normal() * .30], l, 8, .34, d[0] * .25 + [0, 0, .5], .32); l = min(l, np.linalg.norm(np.diff(C, axis=0), axis=1).sum()); B.tube(C, r0 * (.36 + .55 * l), r0 * .32, bois, 5); T.append((C, 1.))
            q = sous[0] + .12 * r.random(); c2 = r.choice([-1, 1])
            while q < .88 and l > long * 1.5:
                m = max(long * .75, min(l * (1 - q) + long * .5, Ls * .22) * r.uniform(.55, 1.1)); p2, d2 = le_long(C, [q])
                E = B.axe(p2[0], tourner(d2[0], [0, 0, 1], -c2 * math.radians(r.uniform(*angle))) + [0, 0, r.normal() * .40], m, 6, .32, d2[0] * .4 + [0, 0, .5], .35); B.tube(E, r0 * .42, r0 * .26, clair, 4); T.append((E, .90))
                if tertiaires and m > long * 1.7:
                    p3, d3 = le_long(E, [r.uniform(.30, .50)]); K = B.axe(p3[0], tourner(d3[0], [0, 0, 1], c2 * math.radians(r.uniform(*angle))) + [0, 0, r.normal() * .4], m * r.uniform(.42, .62), 5, .3, d3[0] * .4 + [0, 0, .5], .35); B.tube(K, r0 * .32, r0 * .22, clair, 4); T.append((K, .80))
                c2 = -c2 if r.random() < .85 else c2; q += sous[1] * r.uniform(.7, 1.35) * min(1.2, .30 / l)
        cote = -cote if r.random() < .84 else cote; s += pas * r.uniform(.55, 1.45)
    for P, g in T:
        k = g * r.uniform(.78, 1.10); v = np.asarray(vert) * r.uniform(.90, 1.10); lt = np.linalg.norm(np.diff(P, axis=0), axis=1).sum()
        if r.random() < etoiles:
            etoile(B, P[-1], P[-1] - P[-2], int(n * .62 * k), L * .95, larg, v, bout); brosse(B, P, min(lt, long * .45), int(n * .30), L * .85, larg, v, bout, ouvre, .05, .08, meche=2, ecarte=4.)
        else:
            brosse(B, P, min(lt, long * r.uniform(.85, 1.2)), int(n * k), L, larg, v, bout, ouvre, .04, .10, meche=2, ecarte=4.)
        if r.random() < .30:                                                         # un reste de vieilles aiguilles, plus bas sur la pousse
            q = r.uniform(.25, .55); p, d = le_long(P, np.full(7, q) + r.normal(size=7) * .03); B.aiguilles(p, cone(r, d, r.uniform(.7, 1.2, 7), r.random(7) * 6.28), L * .8, larg, np.array(vert) * .86, np.array(vert) * .95, .06)


def r_pin(B, Ls):
    """pin sylvestre et pin d’Alep : pousses fines et nombreuses, petits pinceaux de huit centimètres, bois clair visible"""
    rameau_de_pin(B, Ls, (116, 97, 78), (142, 118, 88), (95, 112, 62), (12, 11, 1), .0050, .054, (.42, 1.04), (34, 62), .075, .060, .0013, 128, .34, (.24, .21), (74, 26))


def r_pinm(B, Ls):
    """pin maritime et pin parasol : longues aiguilles raides en gros pinceaux clairsemés, pousses épaisses"""
    rameau_de_pin(B, Ls, (124, 98, 72), (134, 108, 78), (90, 110, 54), (12, 10, 0), .0076, .080, (.46, 1.04), (38, 60), .105, .120, .0015, 122, .34, (.32, .32), (74, 22), False)


def r_genevrier(B, Ls):
    """genévrier oxycèdre : aiguilles courtes, piquantes, par trois, bande claire"""
    r = B.r; bois = (128, 92, 66); vert, bout = (104, 121, 88), (14, 12, 8)
    A = B.tige(Ls, .94, 14, .35); B.tube(A, .0040, .0014, bois, 5); pousses = [(A, Ls * .80)]; cote = 1; s = .10
    while s < .95:
        a = math.radians(r.uniform(34, 52)); l = min(portee(s, a, Ls, .97), Ls * .50) * r.uniform(.72, 1.0); p, d = le_long(A, [s])
        if l > .03:
            C = B.axe(p[0], tourner(d[0], [0, 0, 1], -cote * a) + [0, 0, r.normal() * .3], l, 7, .30, d[0] + [0, 0, .3], .4); B.tube(C, .0028, .0012, bois, 4); pousses.append((C, l * .95))
            q = .22; c2 = cote
            while q < .9 and l > .08:
                m = l * (1 - q) * .8 * r.uniform(.6, 1.1) + .015; p2, d2 = le_long(C, [q])
                E = B.axe(p2[0], tourner(d2[0], [0, 0, 1], -c2 * math.radians(r.uniform(35, 55))) + [0, 0, r.normal() * .4], m, 4, .25, d2[0], .4)
                B.tube(E, .0016, .0009, bois, 3); pousses.append((E, m)); c2 = -c2; q += .15 * min(1, .2 / l) + .02
        cote = -cote; s += r.uniform(.035, .055)
    for P, l in pousses:
        brosse(B, P, l, max(12, int(l * 1050)), .0165, .0019, vert, bout, (66, 30), .03, .0)


# ------------------------------------------------------------------ feuillus
def feuiller(B, planche, P, q0, q1, pas, L, angle, poids, plat=.62, spirale=OR, paires=1, arc=(.10, .10), pli=(.30, .15), tr=.75, envers=0., serre=1., eclat=.10, aplat=.55):
    """habille une pousse P de feuilles entre les abscisses q0 et q1 : une (ou deux, opposées) tous les « pas » mètres"""
    r = B.r; lt = np.linalg.norm(np.diff(P, axis=0), axis=1).sum(); m = max(1, int(lt * (q1 - q0) / pas))
    k = np.repeat(np.arange(m), paires); j = np.tile(np.arange(paires), m); n = len(k)
    q = q0 + (q1 - q0) * ((k + .5 + r.normal(size=n) * .18) / m).clip(0, 1) ** serre; p, d = le_long(P, q)
    tour = r.random() * 6.28 + k * spirale + j * math.pi + r.normal(size=n) * .35
    a = np.radians(angle[0] + (angle[1] - angle[0]) * q + r.normal(size=n) * 9)
    D = cone(r, d, a, tour); D[:, 2] *= aplat; D = unite(D)
    N = unite(np.array([0, 0, 1.]) * plat + d * (.25 * plat) + r.normal(size=(n, 3)) * (1 - plat) * .75)
    N = np.where(r.random(n)[:, None] < envers, -N, N)
    inf = INFOS[planche]; pt = inf['par_ton']; ton = r.choice(inf['tons'], size=n, p=np.asarray(poids) / np.sum(poids)); no = ton * pt + r.integers(0, pt, n)
    LL = L * (.72 + .42 * r.random(n)) * (1 - .30 * np.clip((q - .86) / .14, 0, 1))
    te = 255 * (1 + eclat * r.normal(size=(n, 1))) * (1 + .03 * r.normal(size=(n, 3)))
    B.feuilles(planche, p, D, N, LL, no, te.clip(120, 340), np.abs(arc[0] + arc[1] * r.normal(size=n)), np.abs(pli[0] + pli[1] * r.normal(size=n)), tr)
    return n


def ramure(B, Ls, bois, r0, s0, ds, angle, court, sous, plie=.30, leve=.30, long=.44, debut=.17, zz=.25):
    """tige, pousses alternes et sous-pousses qui remplissent le cerf-volant ; rend [(ligne, longueur, ordre)]"""
    r = B.r; A = B.tige(Ls, .92, 16, plie); B.tube(A, r0 * .75, r0 * .26, bois, 6); T = [(A, Ls * .92, 0)]; cote = r.choice([-1, 1]); s = s0
    while s < .95:
        a = math.radians(r.uniform(*angle)); l = min(portee(s, a, Ls, .97), Ls * long * min(1, debut + s / .42)) * r.uniform(*court); p, d = le_long(A, [s])
        if l > .03:
            C = B.axe(p[0], tourner(d[0], [0, 0, 1], -cote * a) + [0, 0, r.normal() * zz], l, 7, plie, d[0] * .4 + [0, 0, .5], leve)
            B.tube(C, r0 * (.30 + .5 * l / Ls), r0 * .16, bois, 5); T.append((C, l, 1)); q = sous[0]; c2 = -cote
            while q < .93 and l > sous[2]:
                m = max(.03, l * (1 - q) * .95) * r.uniform(.65, 1.1); p2, d2 = le_long(C, [q])
                E = B.axe(p2[0], tourner(d2[0], [0, 0, 1], -c2 * math.radians(r.uniform(*angle))) + [0, 0, r.normal() * zz * 1.4], m, 5, plie, d2[0] * .6 + [0, 0, .4], leve)
                B.tube(E, r0 * .22, r0 * .12, bois, 4); T.append((E, m, 2)); c2 = -c2; q += sous[1] * r.uniform(.75, 1.25) / max(l, .05)
        cote = -cote if r.random() < .9 else cote; s += ds * r.uniform(.7, 1.3) / Ls
    return T


def r_yeuse(B, Ls):
    """chêne vert : petites feuilles coriaces, serrées, sombres dessus, grises dessous"""
    T = ramure(B, Ls, (112, 104, 92), .0080, .11, .052, (34, 60), (.58, 1.04), (.22, .066, .08))
    for P, l, o in T:
        feuiller(B, 'yeuse', P, .35 if o == 0 else .22 if o == 1 else .04, 1., .0092, .052, (68, 34), (.50, .30, .16, .04), .60, envers=.13, arc=(.10, .10), pli=(.35, .2), tr=.45)


def r_blanc(B, Ls):
    """chêne pubescent : feuilles lobées, en bouquets au bout des pousses ; du jour entre les bouquets, et chaque feuille à son inclinaison"""
    T = ramure(B, Ls, (122, 112, 98), .0085, .12, .064, (34, 62), (.50, 1.03), (.28, .088, .11), plie=.42)
    for P, l, o in T:
        feuiller(B, 'blanc', P, .50 if o == 0 else .34 if o == 1 else .14, 1., .0162, .066, (74, 30), (.46, .28, .26), .42, serre=.75, envers=.20, arc=(.10, .10), pli=(.25, .15), tr=.8, eclat=.20)


def r_olivier(B, Ls):
    """olivier : longues pousses souples, feuilles opposées, dessous d’argent"""
    T = ramure(B, Ls, (138, 130, 112), .0065, .09, .056, (26, 50), (.55, 1.04), (.25, .10, .14), plie=.34, long=.50)
    for P, l, o in T:
        feuiller(B, 'olivier', P, .16 if o == 0 else .06, 1., .0128, .066, (56, 28), (.5, .3, .2), .45, spirale=math.pi / 2, paires=2, envers=.26, arc=(.06, .10), pli=(.18, .1), tr=.4, aplat=.75)


def r_peuplier(B, Ls):
    """peuplier noir : feuilles en cœur, longues queues, qui pendent et tremblent. Petites, détachées, chacune son inclinaison : serrées, elles se soudent de loin en grandes feuilles d’érable"""
    T = ramure(B, Ls, (140, 128, 104), .0070, .11, .060, (34, 60), (.52, 1.03), (.26, .085, .11), plie=.30)
    for P, l, o in T:
        feuiller(B, 'peuplier', P, .34 if o == 0 else .10, 1., .0175, .062, (84, 40), (.46, .28, .26), .30, envers=.24, arc=(.05, .08), pli=(.2, .12), tr=.9, eclat=.22)


def r_arbousier(B, Ls):
    """arbousier : feuilles luisantes en rosettes serrées, jeunes rameaux rouges"""
    T = ramure(B, Ls, (138, 82, 62), .0068, .13, .066, (32, 56), (.52, 1.03), (.32, .10, .13), plie=.32)
    for P, l, o in T:
        feuiller(B, 'arbousier', P, .42 if o == 0 else .28 if o == 1 else .12, 1., .0098, .084, (72, 24), (.50, .30, .16, .04), .56, serre=.72, envers=.10, arc=(.08, .08), pli=(.40, .2), tr=.6)


def capsules(B, P, n, R, coul):
    """à la fin de l’été, les cistes n’ont plus de fleurs : au bout des pousses, une grappe de capsules brunes, ouvertes en cinq pointes"""
    r = B.r; bout = P[-1]; d = unite(P[-1] - P[-2])
    for k in range(n):
        e = unite(d + r.normal(size=3) * .55 + [0, 0, .5]); q = bout + e * r.uniform(.010, .024); B.tube(np.stack([bout, (bout + q) / 2 + r.normal(size=3) * .001, q]), .0007, .0006, np.asarray(coul) * .8, 3)
        a = np.arange(5) * 1.2566 + r.random() * 6.28; u = unite(np.cross(e, [.3, .9, .2])); w = np.cross(e, u); D = e * .8 + u * np.cos(a)[:, None] * .62 + w * np.sin(a)[:, None] * .62; C = np.asarray(coul, float) * r.uniform(.8, 1.2, (5, 1)); B.aiguilles(np.repeat(q[None], 5, 0), D, R, R * .55, C * .8, C, .2, tr=.15)


def r_ciste1(B, Ls):
    """ciste de Montpellier : feuilles étroites, sombres, poisseuses ; des capsules brunes"""
    T = ramure(B, Ls, (122, 92, 70), .0036, .09, .030, (26, 46), (.80, 1.02), (.25, .050, .07), plie=.22, leve=.45)
    for P, l, o in T:
        feuiller(B, 'ciste', P, .16 if o == 0 else .06, 1., .0078, .043, (62, 28), (.50, .27, .19, .04), .50, spirale=math.pi / 2, paires=2, envers=.10, arc=(.12, .12), pli=(.35, .2), tr=.45, aplat=.7)
    for k in B.r.choice(np.arange(1, len(T)), min(5, len(T) - 1), replace=False):
        capsules(B, T[k][0], 4, .0062, (112, 78, 50))


def r_ciste2(B, Ls):
    """ciste cotonneux : feuilles grises et feutrées ; des capsules brunes"""
    T = ramure(B, Ls, (142, 124, 100), .0036, .12, .040, (28, 48), (.80, 1.02), (.30, .060, .08), plie=.22, leve=.45)
    for P, l, o in T:
        feuiller(B, 'cotonneux', P, .25 if o == 0 else .12, 1., .0125, .042, (64, 28), (.5, .3, .2), .55, spirale=math.pi / 2, paires=2, envers=.12, arc=(.10, .10), pli=(.35, .15), tr=.4, aplat=.7)
    for k in (2, 4, 7):
        capsules(B, T[k % len(T)][0], 3, .0085, (128, 98, 72))


def r_buis(B, Ls):
    """buis : vrais brins scannés, dressés sur leur branche"""
    r = B.r; T = ramure(B, Ls, (150, 138, 104), .0040, .10, .028, (30, 52), (.80, 1.0), (.22, .046, .07), plie=.22, leve=.35)
    for P, l, o in T:
        feuiller(B, 'buis', P, .16 if o == 0 else .10, .80, .024, .072, (52, 26), (.62, .38), .60, envers=.06, arc=(.10, .10), pli=(.28, .15), tr=.45)
        L = min(.10, .055 + l * .30); d = unite(P[-1] - P[-2]); k = int(r.integers(0, 12)); B.dedans, garde = None, B.dedans                      # chaque pousse finit en brin, jamais en bois nu
        B.feuilles('buis', (P[-1] - d * L * .80)[None], d[None], unite(np.array([[0, 0, 1.]]) + r.normal(size=(1, 3)) * .3), L, [k], None, .10, .25, .45); B.dedans = garde


def r_cypres(B, Ls):
    """cyprès : palmes d’écailles, serrées, dressées vers la pointe"""
    r = B.r; T = ramure(B, Ls, (112, 88, 68), .0052, .07, .032, (22, 40), (.80, 1.0), (.18, .055, .09), plie=.20, leve=.35, long=.52)
    for P, l, o in T:
        feuiller(B, 'cypres', P, .08 if o == 0 else .02, .82, .022, .120, (40, 20), (.5, .22, .28), .56, envers=.12, arc=(.08, .12), pli=(.30, .15), tr=.25, aplat=.7)
        d = unite(P[-1] - P[-2]); L = r.uniform(.09, .13)
        B.feuilles('cypres', (P[-1] - d * L * .8)[None], d[None], unite(np.array([[0, 0, 1.]]) + r.normal(size=(1, 3)) * .35), L, [int(r.integers(0, 6))], None, .08, .25, .25)


# ------------------------------------------------------------------ plantes dressées (carreau droit : base en bas au milieu, largeur la, hauteur ha)
def r_bruyere(B, la, ha):
    """bruyère arborescente : plumeaux de feuilles minuscules, pointes claires"""
    r = B.r; bois = (116, 84, 66)
    for k in range(15):
        x = r.normal() * la * .07; cote = (k - 7) / 7.; D = np.array([cote * .42 + r.normal() * .06, 1., r.normal() * .12]); L = ha * r.uniform(.72, .97) * (1 - .22 * abs(cote))
        A = B.axe((x, 0, r.normal() * .03), D, L, 12, .22, (0, 1, .1), .3); B.tube(A, .0036, .0012, bois, 4); q = .22
        brosse(B, A, L * .42, 330, .0072, .0019, (80, 98, 56), (24, 28, 14), (62, 24), .01, .02)
        while q < .96:
            m = ha * .20 * (1.12 - q) * r.uniform(.6, 1.15) + .02; p, d = le_long(A, [q]); c = r.choice([-1, 1])
            E = B.axe(p[0], tourner(d[0], [0, 0, 1], -c * math.radians(r.uniform(20, 42))) + [0, 0, r.normal() * .4], m, 5, .16, (0, 1, 0), .5); B.tube(E, .0016, .0008, bois, 3)
            brosse(B, E, m * .9, int(m * 2300), .0066, .0019, (80, 98, 55), (28, 30, 16), (62, 24), .01, .02); q += r.uniform(.045, .085)


def r_romarin(B, la, ha):
    """romarin : tiges dressées, feuilles en aiguilles larges, vert gris"""
    r = B.r; bois = (136, 118, 92)
    for k in range(13):
        cote = (k - 6) / 6.; D = np.array([cote * .40 + r.normal() * .05, 1., r.normal() * .12]); L = ha * r.uniform(.74, .97) * (1 - .22 * abs(cote))
        A = B.axe((cote * la * .10, 0, r.normal() * .02), D, L, 10, .16, (0, 1, 0), .35); B.tube(A, .0030, .0012, bois, 4); T = [(A, L * .80)]; q = .18
        while q < .82:
            m = ha * .30 * (1.05 - q) * r.uniform(.6, 1.1); p, d = le_long(A, [q]); c = r.choice([-1, 1])
            E = B.axe(p[0], tourner(d[0], [0, 0, 1], -c * math.radians(r.uniform(16, 32))) + [0, 0, r.normal() * .3], m, 5, .12, (0, 1, 0), .5); B.tube(E, .0016, .0009, bois, 3); T.append((E, m * .95)); q += r.uniform(.11, .20)
        for P, l in T:
            n = int(l * 620); brosse(B, P, l, n, .0215, .0027, (89, 103, 73), (10, 12, 8), (58, 20), .01, .02)
            brosse(B, P, l, n // 4, .0180, .0026, (158, 166, 148), (0, 0, 0), (62, 30), 0., .02)
            if r.random() < .40:
                p, d = le_long(P, r.uniform(.6, .92, 5)); B.aiguilles(p, cone(r, d, np.full(5, 1.1), r.random(5) * 6.28), .0085, .0062, (150, 160, 205), (176, 186, 226), 0., tr=.6)


def r_genet(B, la, ha):
    """genêt d’Espagne à la fin de l’été : joncs verts dressés en éventail, sans fleurs ; quelques gousses brunes"""
    r = B.r
    for k in range(34):
        cote = (k - 16.5) / 16.5; D = np.array([cote * .46 + r.normal() * .07, 1., r.normal() * .14]); L = ha * r.uniform(.56, .97) * (1 - .24 * abs(cote)); v = np.array([92, 110, 62]) * r.uniform(.84, 1.14)
        A = B.axe((cote * la * .07 + r.normal() * .01, 0, r.normal() * .03), D, L, 10, .16, (0, 1, 0), .22); B.tube(A, .0034, .0015, v * .92, 5, .05); T = [(A, L)]; q = r.uniform(.22, .4)
        while q < .88:
            m = L * (1 - q) * r.uniform(.55, .95) + .02; p, d = le_long(A, [q]); c = r.choice([-1, 1])
            E = B.axe(p[0], tourner(d[0], [0, 0, 1], -c * math.radians(r.uniform(9, 26))) + [0, 0, r.normal() * .16], m, 6, .12, (0, 1, 0), .3); B.tube(E, .0022, .0011, v * 1.04, 4, .05); T.append((E, m)); q += r.uniform(.10, .19)
        for P, m in T:
            n = max(1, int(m * 26)); p, d = le_long(P, r.uniform(.2, .95, n)); B.aiguilles(p, cone(r, d, np.full(n, .5), r.random(n) * 6.28), .017, .0030, v, v * 1.1, .05, tr=.5)
            if r.random() < .20:
                n = int(r.integers(2, 5)); q = r.uniform(.66, .95, n); p, d = le_long(P, q); C = np.array([104, 80, 54]) * r.uniform(.75, 1.2, (n, 1)); B.aiguilles(p, cone(r, d, r.uniform(.5, 1.1, n), r.random(n) * 6.28), r.uniform(.034, .052), .0052, C * .9, C, -.12, tr=.2)


def r_lavande(B, la, ha):
    """lavande et thym à la fin de l’été : un coussin de feuilles étroites gris vert, des hampes sèches, des épis passés"""
    r = B.r
    for k in range(30):
        cote = (k - 14.5) / 14.5; D = np.array([cote * .62 + r.normal() * .10, 1., r.normal() * .16]); L = ha * r.uniform(.30, .56) * (1 - .30 * abs(cote)); A = B.axe((cote * la * .10, 0, r.normal() * .02), D, L, 7, .18, (0, 1, 0), .30); B.tube(A, .0018, .0009, (138, 122, 98), 4)
        v = np.array([126, 134, 108]) * r.uniform(.88, 1.10); brosse(B, A, L * .86, int(L * 520), .027, .0026, v, (16, 14, 12), (52, 16), .02, .04)
    for k in range(20):
        cote = r.uniform(-1, 1); L = ha * r.uniform(.66, .97) * (1 - .20 * abs(cote)); A = B.axe((cote * la * .08, 0, r.normal() * .03), (cote * .40 + r.normal() * .05, 1., r.normal() * .1), L, 9, .09, (0, 1, 0), .25); B.tube(A, .0010, .0007, (170, 160, 118), 3, .05); f = r.uniform(.030, .050) / L
        for q in np.arange(1 - f, 1.001, .0075 / L):                                     # verticilles fanés : gris mauve, un peu de brun
            p, d = le_long(A, np.full(8, q)); C = np.array([142, 126, 138]) * r.uniform(.82, 1.12, (8, 1)); B.aiguilles(p, cone(r, d, r.uniform(.6, 1.2, 8), r.random(8) * 6.28), .0075, .0046, C * .86, C, 0., tr=.35)


def brins(B, n, la, ha, larg, courbure, tons, base=.10, planche=None, poids=None, ouvre=.45, mini=.45):
    """une touffe : n lames d’herbe qui partent du pied et retombent"""
    r = B.r; x = r.normal(size=n) * la * base; q = r.normal(size=n) * ouvre; L = ha * (mini + (1 - mini) * r.random(n) ** .7)
    D = unite(np.stack([q + x / la * 1.6, np.ones(n), r.normal(size=n) * .30], 1)); p = np.stack([x, np.zeros(n), r.normal(size=n) * la * base], 1)
    T = np.asarray(tons, float)[r.integers(0, len(tons), n)] * (1 + .10 * r.normal(size=(n, 1)))
    S = np.linspace(0, 1, 9); c = np.abs(courbure * (1 + .7 * r.normal(size=n))); s = np.sign(D[:, 0] + r.normal(size=n) * .25)
    ang = c[:, None] * S ** 1.6                                                  # la lame se courbe dans son plan de chute
    h = unite(np.stack([s, np.zeros(n), r.normal(size=n) * .5], 1))
    d = D[:, None] * np.cos(ang)[..., None] + (h[:, None] * np.sin(ang)[..., None]) - np.array([0, 1., 0]) * (.55 * np.sin(ang) ** 2)[..., None]
    A = p[:, None] + np.concatenate([np.zeros((n, 1, 3)), np.cumsum(unite(d[:, :-1]) * (L[:, None, None] / 8), 1)], 1)
    X = unite(np.cross(unite(d), np.array([0, 0, 1.]) + r.normal(size=(n, 1, 3)) * .22)); K = np.array([.7, .95, 1, .98, .9, .78, .60, .38, .10])
    V = np.stack([A - X * (larg * K * .5)[None, :, None], A + X * (larg * K * .5)[None, :, None]], 2); i = np.arange(8)
    F = np.stack([i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], -1); F = (F[None] + (np.arange(n) * 18)[:, None, None]).reshape(-1, 4)
    C = T[:, None] * (.86 + .20 * S)[None, :, None]
    B.ajoute('aiguille', V.reshape(-1, 3), F, None, np.repeat(C.reshape(-1, 3), 2, 0).clip(2, 250), .55, 18)
    return A


def r_herbe1(B, la, ha):
    """touffe fine et sèche (brachypode, fétuque), un peu de vert au pied"""
    paille = [(196, 175, 124), (208, 189, 142), (178, 154, 104), (186, 168, 112), (160, 140, 96)]
    brins(B, 190, la, ha * 1.05, .0021, .95, paille, .11, ouvre=.42); brins(B, 70, la, ha * .72, .0024, .8, [(136, 138, 78), (152, 148, 88), (122, 128, 70)], .10, ouvre=.40)


def r_herbe2(B, la, ha):
    """graminées hautes : lames au pied, chaumes et épis dorés"""
    r = B.r; paille = [(194, 172, 120), (206, 186, 138), (176, 152, 102), (168, 148, 100)]
    brins(B, 120, la, ha * .62, .0030, 1.05, paille, .12, ouvre=.42); brins(B, 40, la, ha * .45, .0032, .9, [(140, 140, 80), (124, 128, 70)], .11, ouvre=.42)
    n = 17; x = r.normal(size=n) * la * .10; cote = np.linspace(-1, 1, n) + r.normal(size=n) * .1
    for k in range(n):
        L = ha * r.uniform(.70, .93); A = B.axe((x[k], 0, r.normal() * .03), (cote[k] * .27, 1, r.normal() * .1), L, 9, .10, (cote[k] * .6, -.1, 0), .30); B.tube(A, .0014, .0009, (196, 176, 126), 3, .05)
        d = unite(A[-1] - A[-2]); no = int(r.integers(0, 8)); e = 'epi' if r.random() < .62 else 'barbe'; l = r.uniform(.24, .32) if e == 'epi' else r.uniform(.15, .20)
        B.feuilles(e, (A[-1] - d * l * (.55 if e == 'epi' else .40))[None], d[None], np.array([[r.normal() * .3, 0, 1.]]), l, [no], None, .06 * r.random(), .05, .5)


def r_herbe3(B, la, ha):
    """touffe basse : moitié verte, moitié sèche"""
    brins(B, 170, la, ha * 1.12, .0026, 1.25, [(134, 132, 80), (120, 120, 70), (156, 148, 96), (188, 170, 118), (202, 184, 134)], .15, ouvre=.62, mini=.35)


def r_roseau(B, la, ha):
    """canne de Provence : trois cannes, longues feuilles en ruban, alternes, qui retombent ; les plus basses sont sèches"""
    r = B.r; inf = INFOS['roseau']; S = np.linspace(0, 1, 11)
    for x0, z0, h0 in ((-.20, -.12, .93), (.21, -.05, .98), (.0, .06, .90)):
        A = B.axe((x0 * la, z0, 0), (x0 * .10, 1, 0), ha * h0, 14, .07); B.tube(A, .011, .005, (150, 156, 100), 6, .04); n = 24; cote = r.choice([-1, 1]); s0 = r.random() * .03
        for k in range(n):
            q = .02 + s0 + .95 * (k + r.normal() * .28) / (n - 1); q = min(max(q, .01), 1); p, d = le_long(A, [q]); L = r.uniform(.34, .70) * (1 - .30 * q ** 3)
            ton = 2 if q < .15 and r.random() < .7 else (0 if r.random() < .7 else 1); no = ton * inf['par_ton'] + int(r.integers(0, inf['par_ton']))
            D = unite([cote * r.uniform(.30, 1.0), 1., r.normal() * .45]); N = unite([-cote * .6, .5, .75 + r.normal() * .35])
            a = r.choice([r.uniform(.7, 1.6), r.uniform(1.5, 2.5)]) * S ** r.uniform(1.1, 2.0); h = unite([cote, 0, D[2]]); dd = D * np.cos(a)[:, None] + h * (np.sin(a) * .8)[:, None] - np.array([0, 1., 0]) * (np.sin(a) ** 2 * .9)[:, None]
            P = p[0] + np.concatenate([[[0, 0, 0]], np.cumsum(unite(dd[:-1]) * (L / 10), 0)]); w = .058 * np.interp(S, [0, .12, .4, .8, 1], [.55, .95, 1, .55, .05]) * r.uniform(.70, 1.15)
            ex = np.abs(P[:, 0]).max() / (la / 2 - .01)                                    # une feuille qui sortirait du carreau se replie
            if ex > 1:
                P[:, 0] = np.where(np.abs(P[:, 0]) > la * .30, np.sign(P[:, 0]) * (la * .30 + (np.abs(P[:, 0]) - la * .30) * (la * .19) / (np.abs(P[:, 0]).max() - la * .30)), P[:, 0])
            P[:, 1] = np.minimum(P[:, 1], ha - .02); X = unite(np.cross(unite(dd), N + r.normal(size=3) * .15)); V = np.stack([P - X * w[:, None] * .5, P + N * (-.12 * w)[:, None], P + X * w[:, None] * .5], 1).reshape(-1, 3)
            i, j = np.meshgrid(np.arange(10), np.arange(2), indexing='ij'); F = np.stack([i * 3 + j, i * 3 + j + 1, i * 3 + j + 4, i * 3 + j + 3], -1).reshape(-1, 4)
            u = (no + .5 + np.tile([-.36, 0, .36], 11)) / inf['n']; v = .5 + .5 * (.02 + .93 * np.repeat(S, 3)); te = np.full((33, 3), 255.) * r.uniform(.86, 1.12)
            B.ajoute('roseau', V, F, np.stack([u, v], -1), te, .75); cote = -cote if r.random() < .85 else cote


def r_plumeau(B, la, ha):
    """le plumeau du roseau, beige argenté"""
    r = B.r; A = B.axe((0, 0, 0), (0, 1, 0), ha * .92, 10, .06, (.25, 0, 0), .5); B.tube(A, .0045, .0012, (188, 176, 136), 4)
    for k in range(64):
        q = .16 + .82 * k / 63; p, d = le_long(A, [q]); c = r.choice([-1, 1]); m = la * .62 * math.sin(math.pi * min(1, .22 + q * .86)) ** .8 * r.uniform(.6, 1.05)
        E = B.axe(p[0], tourner(d[0], [0, 0, 1], -c * math.radians(r.uniform(14, 40))) + [0, 0, r.normal() * .4], m, 5, .16, (0, 1, 0), .2); n = int(m * 520)
        brosse(B, E, m, n, .0135, .0021, (192, 178, 146), (18, 17, 16), (46, 18), 0., .02)


# ------------------------------------------------------------------ grappes
def grappe(B, W, H, brin, n, tige, longs, pied=(.07, .46), ouvre=(6, 108), etale=(.475, .47, .40), r0=.009, vers=.40, fou=.62, roux=0.):
    """un bout de branche entier : « n » vrais rameaux, à leur vraie taille, sur un brin qui monte du bas du carreau. C’est ce qu’un arbre montre au-delà de quinze mètres : la feuille y garde
    la taille d’une feuille, et l’ombre entre les rameaux est la vraie. longs : bornes d’un rameau (m) ; pied : d’où ils partent (parts de H) ; ouvre : angle avec la verticale, du haut vers le bas
    (degrés) ; etale : l’œuf où ils tiennent (parts de W, H, W) ; vers, fou : combien leur face se tourne vers l’œil, et au hasard ; roux : part des vieilles aiguilles au cœur"""
    r = B.r; c = np.array([0, H * .50, 0]); E = np.array([W * etale[0], H * etale[1], W * etale[2]]); o = lambda f, y: np.array([r.normal() * f * W, H * y, r.normal() * f * W])
    A = lisser(np.array([[0, H * .035, 0], o(.02, .16), o(.04, .32), o(.05, pied[1])])); B.tube(A, r0, r0 * .5, tige, 6); w = r.random() * 6.28; B.bosses = []
    for k in range(n):
        u = (k + .5) / n; w += OR + r.normal() * .35; a = math.radians(ouvre[0] + (ouvre[1] - ouvre[0]) * u + r.normal() * 9); d = unite([math.sin(a) * math.cos(w), math.cos(a), math.sin(a) * math.sin(w)])
        b = le_long(A, [1 - u * (1 - pied[0] / pied[1]) * .92])[0][0]; q, e = (b - c) / E, d / E; x, y = (e * e).sum(), (q * e).sum(); l = (math.sqrt(max(0., y * y - x * ((q * q).sum() - 1))) - y) / x; l = float(np.clip(l * r.uniform(.86, 1.), *longs))
        N = unite(np.array([0, .30, vers]) + r.normal(size=3) * fou); N = unite(N - d * (N @ d)); R = np.stack([np.cross(d, N), d, N], 1); S = Brin(int(r.integers(1 << 30))); L = l / .92
        B.bosses.append((*(b + d * l * .62), l * .42)); S.dedans = lambda V, L=L: np.abs(V[:, 0]) <= np.minimum(V[:, 1], L * 1.02 - V[:, 1]) * 1.05 + .02
        brin(S, L)
        for mat, s in S.lots.items():
            V, C, g = np.concatenate(s['V']) @ R.T + b, np.concatenate(s['C']), {'bois': 0, 'aiguille': 8}.get(mat, 18)
            if roux and mat == 'aiguille':                               # plus on va vers le cœur, plus les aiguilles sont vieilles
                m = V.reshape(-1, g, 3).mean(1); f = np.clip(1 - np.linalg.norm((m - c) / E, axis=1), 0, 1); h = np.repeat(r.random(len(m)) < roux * f * 1.8, g); C = np.where(h[:, None], np.array([152., 106, 60]) * r.uniform(.75, 1.08, (len(h), 1)), C)
            B.ajoute(mat, V, np.concatenate(s['F']), np.concatenate(s['UV']), C, np.concatenate(s['T']), g)


def touffes(B, W, H, n, bois, vert, bout, L, larg, aig, long, ouvre=(88, 18), r0=.011, vieux=.10, pied=.46, etale=(.42, .42), haut=.52, face=.22):
    """une grappe de pin : au bout d’une branche, « n » pinceaux d’aiguilles à leur vraie taille. La grappe fait toujours face à l’œil : c’est donc dans l’image qu’ils se répartissent, écartés les uns
    des autres, avec du jour entre eux ; chacun est clair au bout, sombre au cœur, et part de la branche la plus proche. Leurs « bosses » (centre, rayon) vont au relief : un pinceau s’ombre lui-même
    comme une boule. L : longueur des aiguilles (m) ; aig : combien par pinceau ; long : ce que chaque pousse en porte ; pied : clarté de leur base ; vieux : part des rousses ; face : part des pinceaux
    qui se présentent par le bout"""
    r = B.r; a0, a1, a2 = r.random(3) * 6.28; bord = lambda t: .84 + .12 * np.cos(2 * t + a0) + .10 * np.cos(3 * t + a1) + .07 * np.cos(5 * t + a2); Q = np.zeros((0, 2)); cy = H * haut; E = np.array([W * etale[0], H * etale[1]])
    for k in range(n):                                                   # chacun le plus loin possible des précédents
        w = r.random(48) * 6.28; q = np.sqrt(r.random(48))[:, None] * bord(w)[:, None] * np.stack([np.cos(w), np.sin(w)], 1) * E
        Q = np.concatenate([Q, q[[np.argmax(np.min(np.linalg.norm(q[:, None] - Q[None], axis=2), 1) / (.55 + .75 * np.linalg.norm(q / E, axis=1) ** 2) * r.uniform(.60, 1., 48)) if k else 0]]])      # serrés au cœur, isolés au bord
    f = np.linalg.norm(Q / E, axis=1).clip(0, 1); z = W * .30 * np.sqrt(1 - f * f) * r.uniform(-.5, 1., n); P3 = np.stack([Q[:, 0], Q[:, 1] + cy, z], 1)
    o = lambda s, y: [r.normal() * s * W, H * y, -.02]; T = lisser(np.array([[0, H * .03, -.02], o(.02, .14), o(.04, .26), o(.05, .38), o(.06, .50)]), 2); B.tube(T, r0, r0 * .55, bois, 6); B.bosses = []; os_ = T.copy(); ray = np.linspace(r0, r0 * .55, len(T))
    for k in np.argsort(np.linalg.norm(P3 - T[0], axis=1)):              # du pied vers les pointes : chaque pousse part du bois déjà là
        p = P3[k]; v = p - os_; l = np.linalg.norm(v, axis=1); c = l * (1 + .9 * np.clip(.55 - v[:, 1] / (l + 1e-6), 0, 2)) + .05 * W * (np.arange(len(os_)) < 1); q = int(c.argmin()); b = os_[q]; e = r.uniform(.78, 1.12)
        d = unite(unite(p - b) * .8 + np.array([0, .60, 0]) + r.normal(size=3) * .25); d = unite(d * [1, 1, .4] + [0, 0, 1.5]) if r.random() < face else d; m = p - d * long * e; x = np.linspace(0, 1, 8)[:, None]; g = (b + m) / 2 + [0, -.12 * np.linalg.norm(m - b), 0] + r.normal(size=3) * .06 * np.linalg.norm(m - b)
        C = b * (1 - x) ** 2 + 2 * g * x * (1 - x) + m * x * x; r1 = max(r0 * .30, ray[q] * .72); B.tube(np.concatenate([C, m + d * long * e * np.linspace(.2, 1, 5)[:, None]]), r1, r0 * .26, bois, 5)
        os_ = np.concatenate([os_, C[2:]]); ray = np.concatenate([ray, np.linspace(r1, r0 * .28, 6)]); ton = r.uniform(.80, 1.10) * (.80 + .20 * np.clip(z[k] / (W * .30), -1, 1))
        brosse(B, np.concatenate([C[-2:], m + d * long * e * np.linspace(.2, 1, 5)[:, None]]), long * e, int(aig * e * e), L * e, larg, np.asarray(vert, float) * ton, np.asarray(bout, float) * ton, ouvre, vieux, .10, 2, 7., pied); B.bosses.append((*(p + d * L * e * .25), L * e * .95 + long * .3))


FEUILLU = dict(vers=1., fou=.46, pied=(.09, .52))                         # un bout de branche feuillu se tient en dôme, le dessus des feuilles dehors


def g_(brin, n, tige, longs, port={}, **k):
    return lambda B, W, H: grappe(B, W, H, brin, n, tige, longs, **port, **k)


TOUFFE_PIN = dict(bois=(104, 86, 70), vert=(95, 112, 62), bout=(18, 18, 5), L=.075, larg=.0014, aig=140, long=.080, r0=.007, pied=.74, etale=(.455, .41), haut=.53)
TOUFFE_PINM = dict(bois=(106, 84, 64), vert=(90, 110, 54), bout=(18, 18, 4), L=.160, larg=.0018, aig=190, long=.120, r0=.009, pied=.74, etale=(.43, .37), haut=.53)


def t_(quoi, n, **k):
    return lambda B, W, H: touffes(B, W, H, n, **quoi, **k)


# ------------------------------------------------------------------ les carreaux de l’atlas : (largeur, hauteur) en points, mètres par point, diagonale ?, atelier, graine
GOUTTIERE = 6
CARREAUX = {
    'pin':       (384, 384, .00190, True, r_pin, 15),
    'pinm':      (384, 384, .00215, True, r_pinm, 21),
    'yeuse':     (384, 384, .00170, True, r_yeuse, 13),
    'blanc':     (320, 320, .00246, True, r_blanc, 14),
    'olivier':   (320, 320, .00195, True, r_olivier, 15),
    'peuplier':  (256, 256, .00256, True, r_peuplier, 17),
    'arbousier': (320, 320, .00190, True, r_arbousier, 18),
    'cypres':    (256, 256, .00180, True, r_cypres, 16),
    'ciste':     (256, 256, .00145, True, r_ciste1, 19),
    'cotonneux': (192, 192, .00165, True, r_ciste2, 20),
    'buis':      (256, 256, .00145, True, r_buis, 21),
    'genevrier': (256, 256, .00150, True, r_genevrier, 22),
    'bruyere':   (192, 384, .00180, False, r_bruyere, 23),
    'romarin':   (192, 320, .00150, False, r_romarin, 24),
    'genet':     (256, 384, .00245, False, r_genet, 25),
    'lavande':   (192, 256, .00185, False, r_lavande, 31),
    'herbe1':    (256, 256, .00170, False, r_herbe1, 26),
    'herbe2':    (256, 448, .00185, False, r_herbe2, 27),
    'herbe3':    (256, 192, .00170, False, r_herbe3, 28),
    'roseau':    (192, 512, .00390, False, r_roseau, 29),
    'plumeau':   (128, 192, .00230, False, r_plumeau, 30),
    # grappes : ce que montrent les niveaux moyen et lointain
    'g_pin1':    (192, 128, .00700, False, t_(TOUFFE_PIN, 96), 41),
    'g_pin2':    (192, 128, .00700, False, t_(TOUFFE_PIN, 78), 42),
    'g_pinm1':   (192, 128, .00800, False, t_(TOUFFE_PINM, 36), 43),
    'g_pinm2':   (192, 128, .00800, False, t_(TOUFFE_PINM, 29), 44),
    'g_blanc':   (192, 128, .00730, False, g_(r_blanc, 15, (122, 112, 98), (.40, .80), FEUILLU), 45),
    'g_yeuse1':  (128, 128, .00860, False, g_(r_yeuse, 17, (112, 104, 92), (.34, .66), FEUILLU), 46),
    'g_yeuse2':  (128, 128, .00860, False, g_(r_yeuse, 15, (112, 104, 92), (.34, .70), FEUILLU, ouvre=(14, 96)), 47),
    'g_olivier': (128, 128, .00860, False, g_(r_olivier, 16, (138, 130, 112), (.36, .70), FEUILLU), 48),
    'g_peuplier': (128, 128, .00860, False, g_(r_peuplier, 16, (140, 128, 104), (.34, .66), FEUILLU), 49),
    'g_arbousier': (128, 128, .00780, False, g_(r_arbousier, 23, (138, 82, 62), (.26, .52), FEUILLU), 50),
    'g_ciste':   (128, 128, .00440, False, g_(r_ciste1, 15, (112, 88, 66), (.18, .34), FEUILLU, r0=.004), 51),
    'g_cotonneux': (128, 128, .00360, False, g_(r_ciste2, 15, (112, 92, 72), (.15, .28), FEUILLU, r0=.004), 52),
    'g_buis':    (128, 128, .00440, False, g_(r_buis, 16, (128, 116, 92), (.18, .34), FEUILLU, r0=.004), 53),
}
GRAPPES = {'pin': ('g_pin1', 'g_pin2'), 'pinm': ('g_pinm1', 'g_pinm2'), 'yeuse': ('g_yeuse1', 'g_yeuse2'), 'blanc': ('g_blanc',), 'olivier': ('g_olivier',), 'peuplier': ('g_peuplier',), 'arbousier': ('g_arbousier',),
           'ciste': ('g_ciste',), 'cotonneux': ('g_cotonneux',), 'buis': ('g_buis',)}      # rameau → grappes qui en sont faites
NOMS = list(CARREAUX)
INFOS = {}


def infos():
    if not INFOS:
        INFOS.update(json.load(open(os.path.join(FEUILLES, 'planches.json'))))


def taille_rameau(nom):
    """mètres : longueur de la tige pour un carreau en diagonale, sinon (largeur, hauteur)"""
    w, h, e, diag = CARREAUX[nom][:4]
    return (w - 2 * GOUTTIERE) * e * math.sqrt(2) if diag else ((w - 2 * GOUTTIERE) * e, (h - 2 * GOUTTIERE) * e)


def photographier(noms, sur=3, rayons=4, rayons_creux=32):
    """rend chaque rameau : <nom>-couleur, -normale, -creux, -matiere (translucidité, rugosité) en PNG 16 bits, linéaires, fond transparent"""
    import bpy
    infos(); os.makedirs(RAMEAUX, exist_ok=True)
    for nom in noms:
        t0 = time.time(); W, H, e, diag, atelier, graine = CARREAUX[nom]; B = Brin(graine); t = taille_rameau(nom)
        if diag:
            B.dedans = lambda V, t=t: np.abs(V[:, 0]) <= np.minimum(V[:, 1], t - V[:, 1]) + GOUTTIERE * e * .5
        else:
            B.dedans = lambda V, t=t: (np.abs(V[:, 0]) <= t[0] / 2 + e) & (V[:, 1] <= t[1] + e) & (V[:, 1] >= -e * 2)
        atelier(B, t) if diag else atelier(B, *t)
        if getattr(B, 'bosses', None):
            json.dump([[float(v) for v in q] for q in B.bosses], open(os.path.join(RAMEAUX, nom + '-bosses.json'), 'w'))
        bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; nb = 0; mats = []
        for mat, l in B.lots.items():
            V = np.concatenate(l['V']); F = np.concatenate(l['F']); UV = np.concatenate(l['UV']); C = srgb_lin(np.concatenate(l['C']) / 255); T = np.concatenate(l['T'])
            if diag:                                                     # tige sur la diagonale montante, base dans le coin bas gauche
                k = math.sqrt(.5); V = np.stack([V[:, 0] * k + V[:, 1] * k, -V[:, 0] * k + V[:, 1] * k, V[:, 2]], 1) + [GOUTTIERE * e, GOUTTIERE * e, 0]
            else:
                V = V + [W * e / 2, GOUTTIERE * e, 0]
            m = bpy.data.meshes.new(mat); m.vertices.add(len(V)); m.vertices.foreach_set('co', V.astype(np.float32).ravel())
            m.loops.add(F.size); m.loops.foreach_set('vertex_index', F.astype(np.int32).ravel()); m.polygons.add(len(F))
            m.polygons.foreach_set('loop_start', np.arange(0, F.size, 4, dtype=np.int32))
            uv = m.uv_layers.new(name='uv'); uv.data.foreach_set('uv', UV[F.ravel()].astype(np.float32).ravel())
            a = m.attributes.new('teinte', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.concatenate([C, np.ones((len(C), 1))], 1).astype(np.float32).ravel())
            a = m.attributes.new('tr', 'FLOAT', 'POINT'); a.data.foreach_set('value', T.astype(np.float32))
            m.update(); m.validate(); m.polygons.foreach_set('use_smooth', np.ones(len(F), bool)); nb += len(F)
            o = bpy.data.objects.new(mat, m); s.collection.objects.link(o); M = bpy.data.materials.new(mat); m.materials.append(M); M.use_nodes = True
            N = M.node_tree; n = N.nodes; L = N.links; n.clear(); sortie = n.new('ShaderNodeOutputMaterial'); at = n.new('ShaderNodeAttribute'); at.attribute_name = 'teinte'
            tr = n.new('ShaderNodeAttribute'); tr.attribute_name = 'tr'; geo = n.new('ShaderNodeNewGeometry'); em = n.new('ShaderNodeEmission'); P = {}
            normale = geo.outputs['Normal']; couleur = at.outputs['Color']; alpha = None
            if mat not in ('bois', 'aiguille'):
                u = n.new('ShaderNodeUVMap'); u.uv_map = 'uv'; dec = n.new('ShaderNodeVectorMath'); dec.operation = 'MULTIPLY_ADD'      # l’envers lit le rang du bas
                L.new(geo.outputs['Backfacing'], dec.inputs[0]); dec.inputs[1].default_value = (0, -.5, 0); L.new(u.outputs[0], dec.inputs[2])
                im = n.new('ShaderNodeTexImage'); im.image = bpy.data.images.load(os.path.join(FEUILLES, mat + '.png'), check_existing=True); im.image.alpha_mode = 'CHANNEL_PACKED'; im.extension = 'EXTEND'
                nm = n.new('ShaderNodeTexImage'); nm.image = bpy.data.images.load(os.path.join(FEUILLES, mat + '-n.png'), check_existing=True); nm.image.colorspace_settings.name = 'Non-Color'
                L.new(dec.outputs[0], im.inputs[0]); L.new(dec.outputs[0], nm.inputs[0])
                mu = n.new('ShaderNodeVectorMath'); mu.operation = 'MULTIPLY'; L.new(im.outputs[0], mu.inputs[0]); L.new(at.outputs['Color'], mu.inputs[1]); couleur = mu.outputs[0]
                no = n.new('ShaderNodeNormalMap'); no.uv_map = 'uv'; no.inputs[0].default_value = .8; L.new(nm.outputs[0], no.inputs[1]); normale = no.outputs[0]
                gt = n.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = .5; L.new(im.outputs[1], gt.inputs[0]); alpha = gt.outputs[0]
            code = n.new('ShaderNodeVectorMath'); code.operation = 'MULTIPLY_ADD'; code.inputs[1].default_value = (.5, .5, .5); code.inputs[2].default_value = (.5, .5, .5); L.new(normale, code.inputs[0])
            mt = n.new('ShaderNodeCombineXYZ'); L.new(tr.outputs['Fac'], mt.inputs[0]); mt.inputs[1].default_value = .92 if mat == 'bois' else .62
            P = dict(couleur=couleur, normale=code.outputs[0], matiere=mt.outputs[0]); di = n.new('ShaderNodeBsdfDiffuse'); di.inputs[0].default_value = (.5, .5, .5, 1)
            tl = n.new('ShaderNodeBsdfTranslucent'); tl.inputs[0].default_value = (.32, .32, .32, 1); ad = n.new('ShaderNodeAddShader'); L.new(di.outputs[0], ad.inputs[0]); L.new(tl.outputs[0], ad.inputs[1])
            mats.append((L, P, em, ad, alpha, sortie, n))
        for (L, P, em, ad, alpha, sortie, n) in mats:
            if alpha is None:
                continue
            mx = n.new('ShaderNodeMixShader'); mx.name = 'melange'; tp = n.new('ShaderNodeBsdfTransparent'); L.new(alpha, mx.inputs[0]); L.new(tp.outputs[0], mx.inputs[1]); L.new(mx.outputs[0], sortie.inputs[0])
        s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.render.threads_mode = 'FIXED'; s.render.threads = FILS; s.cycles.transparent_max_bounces = 64
        s.cycles.max_bounces = 3; s.cycles.diffuse_bounces = 3; s.cycles.transmission_bounces = 3; s.cycles.use_adaptive_sampling = False; s.cycles.filter_width = 1.2
        s.render.resolution_x = W * sur; s.render.resolution_y = H * sur; s.render.film_transparent = True; s.view_settings.view_transform = 'Raw'
        s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'; s.render.image_settings.color_depth = '16'; s.render.image_settings.compression = 20
        c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = max(W, H) * e; o = bpy.data.objects.new('c', c); s.collection.objects.link(o); s.camera = o; o.location = (W * e / 2, H * e / 2, 5); c.clip_end = 20
        w = bpy.data.worlds.new('m'); s.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; g = w.node_tree.nodes.new('ShaderNodeNewGeometry'); sp = w.node_tree.nodes.new('ShaderNodeSeparateXYZ')
        ma = w.node_tree.nodes.new('ShaderNodeMapRange'); ma.inputs[1].default_value = .6; ma.inputs[2].default_value = -.9; ma.inputs[3].default_value = .22; ma.inputs[4].default_value = 1.25     # jour venu de l’avant
        w.node_tree.links.new(g.outputs['Incoming'], sp.inputs[0]); w.node_tree.links.new(sp.outputs[2], ma.inputs[0]); w.node_tree.links.new(ma.outputs[0], bg.inputs[1]); bg.inputs[0].default_value = (1, 1, 1, 1)
        for passe in ('couleur', 'normale', 'matiere', 'creux'):
            for (L, P, em, ad, alpha, sortie, n) in mats:
                if passe != 'creux':
                    L.new(P[passe], em.inputs[0])
                src = ad.outputs[0] if passe == 'creux' else em.outputs[0]
                L.new(src, sortie.inputs[0] if alpha is None else n['melange'].inputs[2])
            k = 1 if passe == 'creux' else sur; s.render.resolution_x = W * k; s.render.resolution_y = H * k                    # le creux est doux : une fois la finesse suffit
            s.cycles.samples = rayons_creux if passe == 'creux' else rayons; s.cycles.use_denoising = passe == 'creux'
            s.render.filepath = os.path.join(RAMEAUX, f'{nom}-{passe}.png'); bpy.ops.render.render(write_still=True)
        print(f'rameau {nom} : {nb} faces, {time.time() - t0:.0f} s', flush=True)


# ================================================================== 4. atlas
CELLULE = 64
LARG, HAUT = 1024, 2304
# écorces : fichier de couleur, de normale, mètres couverts par l’image, fenêtre (x, y, largeur en part de l’image), taille du carreau, couleur visée, contraste
ECORCES = {
    'e_pin':    ('acg/Bark004/Bark004_2K-JPG_Color.jpg', 'acg/Bark004/Bark004_2K-JPG_NormalGL.jpg', (.02, .05, .50), (256, 384), (113, 93, 80), 1.08),
    'e_chene':  ('acg/Bark001/Bark001_2K-JPG_Color.jpg', 'acg/Bark001/Bark001_2K-JPG_NormalGL.jpg', (.02, .10, .96), (256, 320), (112, 105, 94), 1.0),
    'e_yeuse':  ('phtex/japanese_camphor_bark/Diffuse.jpg', 'phtex/japanese_camphor_bark/nor_gl.jpg', (.52, .30, .22), (192, 256), (104, 95, 83), 1.25),
    'e_orange': ('phtex/pine_bark/Diffuse.jpg', 'phtex/pine_bark/nor_gl.jpg', (.02, .02, .15), (128, 256), (170, 122, 88), 1.1),
    'e_pinm':   ('phtex/pine_bark/Diffuse.jpg', 'phtex/pine_bark/nor_gl.jpg', (.03, .06, .44), (192, 384), (104, 80, 72), 1.35),
}
METRE_ECORCE = {'e_pin': .50, 'e_chene': .46, 'e_yeuse': .38, 'e_orange': .28, 'e_pinm': .72}           # largeur vraie du carreau d’écorce (m)
GOUTTIERE_ECORCE = 5


# coin de chaque carreau dans l’atlas, en cellules de 64 points : 509 sur 512, trouvé une fois pour toutes par une recherche en profondeur (première case libre, le plus grand carreau d’abord) ; les grappes sont rangées dessous
RANGEMENT = {'herbe2': (0, 0), 'yeuse': (4, 0), 'e_pin': (10, 0), 'e_orange': (14, 0), 'plumeau': (14, 4), 'pin': (4, 6), 'roseau': (10, 6), 'genet': (0, 7), 'bruyere': (13, 7), 'pinm': (4, 12),
             'herbe3': (0, 13), 'cotonneux': (13, 13), 'e_yeuse': (10, 14), 'ciste': (0, 16), 'e_pinm': (13, 16), 'olivier': (4, 18), 'herbe1': (9, 18), 'buis': (0, 20), 'e_chene': (9, 22), 'romarin':
             (13, 22), 'blanc': (4, 23), 'genevrier': (0, 24), 'arbousier': (11, 27), 'cypres': (0, 28), 'lavande': (4, 28), 'peuplier': (7, 28),
             'g_pin1': (0, 32), 'g_pin2': (3, 32), 'g_pinm1': (6, 32), 'g_pinm2': (9, 32), 'g_blanc': (12, 32), 'g_yeuse1': (0, 34), 'g_yeuse2': (2, 34), 'g_olivier': (4, 34), 'g_peuplier': (6, 34),
             'g_arbousier': (8, 34), 'g_ciste': (10, 34), 'g_cotonneux': (12, 34), 'g_buis': (14, 34)}


def ranger():
    """{carreau: [x, y, largeur, hauteur]} en cellules ; vérifie que rien ne déborde ni ne se recouvre"""
    T = {n: (c[0] // CELLULE, c[1] // CELLULE) for n, c in CARREAUX.items()}; T.update({n: (c[3][0] // CELLULE, c[3][1] // CELLULE) for n, c in ECORCES.items()}); G = np.zeros((HAUT // CELLULE, LARG // CELLULE), int)
    assert set(T) == set(RANGEMENT), 'rangement à refaire'
    P = {n: [*RANGEMENT[n], *T[n]] for n in T}
    for x, y, w, h in P.values():
        assert x + w <= G.shape[1] and y + h <= G.shape[0]; G[y:y + h, x:x + w] += 1
    assert G.max() == 1, 'deux carreaux se recouvrent'
    return P


def lire_rameau(nom):
    """couleur sRGB, alpha, normale xy, translucidité, rugosité à la taille du carreau"""
    import cv2
    W, H = CARREAUX[nom][:2]; L = lambda p: cv2.imread(os.path.join(RAMEAUX, f'{nom}-{p}.png'), -1).astype(np.float32) / 65535
    def reduire(im):
        a = im[..., 3:]; p = np.concatenate([im[..., 2::-1] * a, a], -1); p = cv2.resize(p, (W, H), interpolation=cv2.INTER_AREA); return p[..., :3] / np.maximum(p[..., 3:], 1e-3), p[..., 3]
    c, a = reduire(L('couleur')); n, _ = reduire(L('normale')); m, _ = reduire(L('matiere')); cr = L('creux'); cr = cr if cr.shape[:2] == (H, W) else cv2.resize(cr, (W, H), interpolation=cv2.INTER_AREA); o, oa = cr[..., 1], cr[..., 3]
    o = np.where(oa > .02, o, np.nan); o = np.nan_to_num(o, nan=float(np.nanmedian(o))) / .5
    k = np.clip((o / np.percentile(o[a > .5], 88)) ** CREUX.get(nom, 1.7), .16, 1.14)                       # creux entre les feuilles : un peu plus marqué que nature, l’iPhone n’en calcule pas
    c = c * (.18 + .82 * k)[..., None]
    return c, a, n[..., :2], m[..., 0], m[..., 1]


def bosseler(nom, c, n):
    """les pinceaux ou les rameaux d’une grappe s’ombrent chacun comme une boule : une plaque qui fait toujours face à l’œil n’a que son relief pour dire où est le soleil"""
    W, H, e = CARREAUX[nom][:3]; f = os.path.join(RAMEAUX, nom + '-bosses.json')
    if not os.path.exists(f):
        return c, n
    y, x = np.mgrid[0:H, 0:W]; x = (x + .5) * e - W * e / 2; y = (H - y - .5) * e - GOUTTIERE * e; mieux = np.full((H, W), -9.); N = np.zeros((H, W, 3))
    for bx, by, bz, R in json.load(open(f)):
        dx, dy = (x - bx) / R, (y - by) / R; q = dx * dx + dy * dy; h = bz + R * (np.sqrt(np.clip(1 - q, 0, 1)) - 2.5 * np.clip(q - 1, 0, 9)); k = h > mieux; mieux = np.where(k, h, mieux); l = np.sqrt(np.maximum(q, 1)); N = np.where(k[..., None], np.stack([dx / l, dy / l, np.sqrt(np.clip(1 - q, .02, 1))], -1), N)
    f = np.concatenate([n * 2 - 1, np.zeros((H, W, 1))], -1); f[..., 2] = np.sqrt(np.clip(1 - f[..., 0] ** 2 - f[..., 1] ** 2, .01, 1)); f = unite(f * .55 + unite(N) * .80); return c, (f[..., :2] * .5 + .5).astype(np.float32)


def net(a):
    """détourage léger à ranger : ni confettis ni trous d’épingle, cinq degrés d’opacité"""
    import cv2
    n, l, s, _ = cv2.connectedComponentsWithStats((a > .4).astype(np.uint8), connectivity=8); a = np.where((s[:, 4] < 14)[l] & (l > 0), 0, a)
    n, l, s, _ = cv2.connectedComponentsWithStats((a < .5).astype(np.uint8), connectivity=4); a = np.where((s[:, 4] < 6)[l] & (l > 0), 1, a)
    return np.round(a * 4) / 4


def sans_couture(I, w):
    """I : (h, w + o, c). Rend (h, w, c) qui se referme sur elle-même en largeur : le débord de droite passe sur le bord gauche le long du chemin où les deux se ressemblent le plus, jamais en fondu large"""
    import cv2
    h, o = I.shape[0], I.shape[1] - w; A, B = I[:, w:], I[:, :o]; e = cv2.GaussianBlur(((A[..., :3] - B[..., :3]) ** 2).sum(-1), (0, 0), 1.) + 1e-4; e[:, :3] += 9; e[:, -3:] += 9; c = e.copy()
    for y in range(1, h):
        q = np.pad(c[y - 1], 1, constant_values=1e9); c[y] += np.minimum(np.minimum(q[:-2], q[1:-1]), q[2:])
    x = int(c[-1].argmin()); m = np.zeros((h, o), np.float32)
    for y in range(h - 1, -1, -1):
        m[y, :x] = 1
        if y:
            a, b = max(0, x - 1), min(o, x + 2); x = a + int(c[y - 1, a:b].argmin())
    m = cv2.GaussianBlur(m, (0, 0), 1.1)[..., None]; R = I[:, :w].copy(); R[:, :o] = A * m + B * (1 - m); return R


def ecorce(nom, P):
    """couleur sRGB et normale d’un carreau d’écorce : l’image fait le tour du tronc sans couture ; ses gouttières répètent l’autre bord"""
    import cv2
    w, h = [v * CELLULE for v in P[nom][2:]]; fc, fn, (u, v, l), _, vise, ct = ECORCES[nom]; g = GOUTTIERE_ECORCE; w1 = w - 2 * g; o = int(w1 * .22); lit = lambda f: cv2.imread(os.path.join(SOURCES, f))[:, :, ::-1].astype(np.float32) / 255
    im, no = lit(fc), lit(fn); lw = int(l * im.shape[1]); lt = int(lw * (w1 + o) / w1); lh = min(int(lw * h / w1), im.shape[0]); x0 = min(int(u * im.shape[1]), im.shape[1] - lt); y0 = min(int(v * im.shape[0]), im.shape[0] - lh); q = lambda t: cv2.resize(t[y0:y0 + lh, max(0, x0):max(0, x0) + lt], (w1 + o, h), interpolation=cv2.INTER_AREA)
    c = teinter(q(im), np.ones((h, w1 + o), np.float32), vise, 1, ct); n = q(no)
    if nom == 'e_orange':                                                    # moitié basse : l’écorce grise du pied s’y défait par plaques
        fc, fn, (u, v, l), _, vise, ct = ECORCES['e_pin']; i2, n2 = lit(fc), lit(fn); lw = int(l * i2.shape[1] * (w1 + o) / (P['e_pin'][2] * CELLULE)); lh = lw * (h // 2) // (w1 + o); z = (slice(int(v * i2.shape[0]), int(v * i2.shape[0]) + lh), slice(int(u * i2.shape[1]), int(u * i2.shape[1]) + lw)); c1, n1 = [cv2.resize(t[z], (w1 + o, h // 2), interpolation=cv2.INTER_AREA) for t in (i2, n2)]; c1 = teinter(c1, np.ones(c1.shape[:2], np.float32), vise, 1, ct)
        r = np.random.default_rng(8); br = cv2.GaussianBlur(r.normal(size=(h // 2, w1 + o)).astype(np.float32), (0, 0), 5); br = br / br.std()
        m = np.clip((np.linspace(-2.2, 2.2, h // 2)[:, None] + br * .9) * 1.6 + .5, 0, 1)[..., None]; m = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.2)[..., None]; c[h // 2:] = c[h // 2:] * (1 - m) + c1 * m; n[h // 2:] = n[h // 2:] * (1 - m) + n1 * m
    if nom == 'e_pinm':                                                      # pin maritime : de grosses plaques brun violacé, presque noires dans les sillons
        f = q(lit(fc.replace('Diffuse', 'Displacement')))[..., 0]; f = f - cv2.GaussianBlur(f, (0, 0), 16); k = np.clip((f - np.percentile(f, 6)) / (np.percentile(f, 42) - np.percentile(f, 6)), 0, 1)[..., None]; c = c * (.26 + .74 * k); gr = c.mean(-1, keepdims=True); c = np.clip(gr + (c - gr) * .72, 0, 1) * [1.0, .97, 1.02]
    J = sans_couture(np.concatenate([c, n], -1).astype(np.float32), w1); J = np.concatenate([J[:, -g:], J, J[:, :g]], 1); return J[..., :3], J[..., 3:]


def atlas():
    import cv2
    from PIL import Image
    P = ranger(); infos(); C = np.zeros((HAUT, LARG, 3), np.float32); A = np.zeros((HAUT, LARG), np.float32); R = np.zeros((HAUT, LARG, 4), np.float32); R[..., :2] = .5; vu = np.zeros((HAUT, LARG), bool); moy = {}
    for nom, (x, y, w, h) in sorted(P.items(), key=lambda q: q[0].startswith('g_')):
        x, y, w, h = x * CELLULE, y * CELLULE, w * CELLULE, h * CELLULE; z = (slice(y, y + h), slice(x, x + w)); vu[z] = True
        if nom in ECORCES:
            c, n = ecorce(nom, P); C[z] = srgb_lin(c); A[z] = 1; R[z] = np.stack([n[..., 0], n[..., 1], np.zeros((h, w)), np.zeros((h, w))], -1)
            continue
        if not os.path.exists(os.path.join(RAMEAUX, nom + '-creux.png')):
            print('manque', nom); continue
        c, a, n, t, _ = lire_rameau(nom); fines = nom.startswith('g_'); ep = EPAISSIR.get(nom, 1. if fines else 1.35); a2 = 1 - (1 - np.clip(a, 0, 1)) ** ep; a2 = np.clip((a2 - .5) * NETTETE.get(nom, 1. if fines else 2.2) + .5, 0, 1)
        g = 3; a2[:g] = 0; a2[-g:] = 0; a2[:, :g] = 0; a2[:, -g:] = 0; a2 = np.round(a2 * 6) / 6 if fines else net(a2)          # une grappe garde sa vraie part de ciel
        feuille = np.clip((t - .10) * 12, 0, 1); poids = (a2 * feuille)[..., None]; moy[nom] = (c * poids).sum((0, 1)) / poids.sum()
        if nom.startswith('g_'):                                         # une grappe a la couleur de ses rameaux
            c, n = bosseler(nom, c, n); c = c * (1 + (moy[next(k for k, v in GRAPPES.items() if nom in v)] / moy[nom] - 1) * feuille[..., None])
        plein = a > .30; c, n, t = [etaler(v, plein) for v in (c, n, t)]; t = cv2.GaussianBlur(t, (0, 0), 5, borderType=cv2.BORDER_REPLICATE)            # matière douce : elle ne pèse rien
        loin = cv2.distanceTransform((~plein).astype(np.uint8), cv2.DIST_L2, 5); f = np.clip((loin - 2) / 10, 0, 1)[..., None]            # loin des feuilles : couleur lissée, qui ne pèse rien
        c = c * (1 - f) + cv2.GaussianBlur(c, (0, 0), 9) * f; n = n * (1 - f) + cv2.GaussianBlur(n, (0, 0), 9) * f; t = t * (1 - f[..., 0]) + cv2.GaussianBlur(t, (0, 0), 9) * f[..., 0]
        C[z] = c; A[z] = a2; R[z] = np.concatenate([n, t[..., None], np.full((h, w, 1), float(nom in DOUX), np.float32)], -1); print(f'{nom} : couvert {np.mean(a2 > .5):.2f}, couleur', (lin_srgb(np.average(c.reshape(-1, 3), axis=0, weights=a2.ravel())) * 255).round())
    C = etaler(C, vu); os.makedirs(SORTIE, exist_ok=True)
    rgba = np.concatenate([lin_srgb(C), (PLANCHER + (1 - PLANCHER) * A)[..., None]], -1); im = Image.fromarray((np.clip(rgba, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA')
    im.save(os.path.join(TRAVAIL, 'plantes.png')); f = os.path.join(SORTIE, 'plantes.webp'); im.save(f + '.neuf', 'WEBP', quality=QUALITE[0], alpha_quality=100, method=6, exact=True); os.replace(f + '.neuf', f)
    d = [cv2.resize(R[..., k], (LARG // 2, HAUT // 2), interpolation=cv2.INTER_AREA) for k in range(4)]
    g = np.concatenate([np.concatenate(d[:2], 1), np.concatenate(d[2:], 1)], 0); im = Image.fromarray((np.clip(g, 0, 1) * 255 + .5).astype(np.uint8), 'L'); im.save(os.path.join(TRAVAIL, 'plantes-relief.png'))
    f2 = os.path.join(SORTIE, 'plantes-relief.webp'); im.save(f2 + '.neuf', 'WEBP', quality=QUALITE[1], method=6); os.replace(f2 + '.neuf', f2); print('plantes.webp', os.path.getsize(f), 'plantes-relief.webp', os.path.getsize(f2))


PLANCHER = .25                                                             # l’alpha ne descend jamais à 0 : l’iPhone garde la couleur étalée sous les bords
QUALITE = (63, 26)                                                         # couleur, relief
CREUX = {'pin': 2.4, 'pinm': 2.4, 'genevrier': 2.2, 'cypres': 2.2, 'bruyere': 2.0, 'romarin': 2.0, 'lavande': 2.0}      # force du creux entre les brins
NETTETE = {'pin': 1.6, 'pinm': 1.6, 'genevrier': 1.6, 'lavande': 1.8}
DOUX = ('pin', 'pinm', 'g_pin1', 'g_pin2', 'g_pinm1', 'g_pinm2', 'genevrier', 'bruyere', 'romarin', 'lavande', 'genet', 'cypres', 'herbe1', 'herbe2', 'herbe3', 'plumeau')          # brins fins : de loin, ils se fondent au lieu de se souder en plaques (dernier quart du relief : 1)
EPAISSIR = {'pin': 1.15, 'pinm': 1.15, 'genevrier': 1.6, 'bruyere': 1.8, 'romarin': 1.5, 'genet': 1.5, 'herbe1': 1.7, 'herbe2': 1.7, 'herbe3': 1.6, 'plumeau': 1.7, 'cypres': 1.5, 'lavande': 1.5}


# ================================================================== 5. arbres : repère du jeu (x est, y haut, z sud), mètres, pied en (0, 0, 0)
HAUTY = np.array([0., 1., 0.])


class Lobes:
    """le houppier : des boules aplaties. c centres (n,3), a demi-largeur, b demi-hauteur"""

    def __init__(s, c, a, b):
        s.c = np.asarray(c, float).reshape(-1, 3); n = len(s.c); s.a = np.broadcast_to(np.asarray(a, float), (n,)).copy(); s.b = np.broadcast_to(np.asarray(b, float), (n,)).copy()

    def ech(s):
        return np.stack([s.a, s.b, s.a], 1)

    def dedans(s, p, sauf=None, marge=.78):
        """le point p (m,3) est-il dans un autre lobe que « sauf » ?"""
        q = np.linalg.norm((p[:, None] - s.c[None]) / s.ech()[None], axis=2) < marge
        if sauf is not None:
            q[np.arange(len(p)), sauf] = False
        return q.any(1)


class Rameaux:
    """les rameaux posés : base, direction, face, longueur, carreau, miroir ?, lobe d’attache"""
    CH = ('p', 'd', 'n', 'L', 'car', 'mir', 'c', 'rl')

    def __init__(s):
        s.x = {k: [] for k in s.CH}

    def ajoute(s, p, d, n, L, car, mir, c, rl):
        m = len(p)
        if not m:
            return
        d = unite(d); n = unite(n - d * (n * d).sum(1, keepdims=True))
        for k, v in zip(s.CH, (p, d, n, np.broadcast_to(L, (m,)), np.broadcast_to(car, (m,)), np.broadcast_to(mir, (m,)), np.broadcast_to(c, (m, 3)), np.broadcast_to(rl, (m,)))):
            s.x[k].append(np.array(v))

    def fini(s):
        for k in s.CH:
            s.x[k] = np.concatenate(s.x[k]); setattr(s, k, s.x[k])
        s.m = len(s.p); return s

    def trie(s, i):
        for k in s.CH:
            setattr(s, k, getattr(s, k)[i])
        s.m = len(s.p); return s


def fibo(r, n):
    k = np.arange(n) + .5; y = 1 - 2 * k / n; t = k * OR + r.random() * 6.28; q = np.sqrt(1 - y * y); return np.stack([q * np.cos(t), y, q * np.sin(t)], 1)


def habiller(r, R, lobes, n, carreau, L, bas=-.45, monte=.55, sort=.45, tour=.8, face=.50, dedans=.18, petits=.30, creux=.86, tombe=0., var=.18, radie=.40, plat=0., coeur=0, couche=1.):
    """couvre les lobes de n rameaux. Les uns sont posés comme des tuiles (face vers dehors), les autres (part « radie ») sortent du houppier comme de vraies pousses :
    sans eux, le bord du houppier ne montrerait que des plaques vues par la tranche.
    bas : les faces tournées plus bas que cela restent nues ; monte, sort : attrait de la pointe vers le haut, vers dehors ; tour : hasard ;
    face : désordre des faces ; dedans : part posée à l’intérieur ; petits : part de rameaux plus courts ; tombe : pointes qui retombent ;
    radie : part des rameaux qui sortent ; coeur : nombre de grands rameaux posés au milieu des lobes ;
    couche : pente limite des plaques (|n.y|) : couchée au sommet du houppier, une plaque n’est plus, du sol, qu’un trait"""
    redresse = lambda N: np.where(np.abs(N[:, 1:2]) > couche, unite(N * [1, 0, 1] + [1e-6, 0, 0]) * math.sqrt(max(0., 1 - couche ** 2)) + HAUTY * np.sign(N[:, 1:2]) * couche, N)
    from scipy.spatial import cKDTree
    ech = lobes.ech(); aire = lobes.a * (lobes.a + lobes.b); part = aire / aire.sum(); i = r.choice(len(part), size=int(n * 3.2), p=part)
    k = np.concatenate([fibo(r, max(4, (i == j).sum()))[:(i == j).sum()] for j in range(len(part)) if (i == j).any()]); i = np.sort(i)
    k = unite(k + r.normal(size=k.shape) * .16); ok = k[:, 1] > bas - r.random(len(k)) * .25; i, k = i[ok], k[ok]
    prof = np.where(r.random(len(k)) < dedans, r.uniform(.25, .70, len(k)), r.normal(creux, .06, len(k))); q = lobes.c[i] + k * ech[i] * prof[:, None]
    ok = ~lobes.dedans(q, i, .74); i, k, q, prof = i[ok], k[ok], q[ok], prof[ok]
    if len(i) > n:                                                          # garde les plus espacés : chacun chasse ses voisins trop proches
        o = r.permutation(len(i)); arbre = cKDTree(q); ray = .62 * math.sqrt(aire.sum() * 6 / n) * .5
        for _ in range(14):
            garde = np.ones(len(i), bool); pris = []
            for j in o:
                if garde[j]:
                    pris.append(j); garde[arbre.query_ball_point(q[j], ray)] = False
            if len(pris) >= n:
                break
            ray *= .90
        pris = np.array(pris, int)[:n]; reste = np.setdiff1d(o, pris); pris = np.concatenate([pris, r.permutation(reste)[:n - len(pris)]]).astype(int); i, k, q, prof = i[pris], k[pris], q[pris], prof[pris]
    m = len(i); dehors = unite(k / ech[i] * ech[i].mean(1, keepdims=True)); centre = lobes.c.mean(0); radial = unite((q - centre) * [1, .55, 1] + HAUTY * .25 * np.linalg.norm(q - centre, axis=1, keepdims=True))
    petit = r.random(m) < petits; l = L * (1 + var * r.normal(size=m)).clip(.65, 1.4) * np.where(petit, .78, 1.); car = np.asarray(r.choice(np.atleast_1d(carreau), m)); sorti = (r.random(m) < radie) & (prof > .72)
    N = redresse(unite(dehors + r.normal(size=(m, 3)) * face + HAUTY * plat)); t = unite(np.cross(N, r.normal(size=(m, 3)))); d = HAUTY * monte + radial * sort + t * tour * r.random((m, 1)) - HAUTY * tombe * r.random((m, 1)); d = unite(d - N * (d * N).sum(1, keepdims=True) * .80)
    p = q - d * l[:, None] * .52
    d2 = unite(dehors * .9 + HAUTY * monte * .8 + radial * sort * .5 + r.normal(size=(m, 3)) * tour * .45 - HAUTY * tombe * r.random((m, 1))); N2 = redresse(unite(HAUTY * .55 + r.normal(size=(m, 3)) * .75)); p2 = q - d2 * l[:, None] * r.uniform(.62, .80, (m, 1))
    d = np.where(sorti[:, None], d2, d); N = np.where(sorti[:, None], N2, N); p = np.where(sorti[:, None], p2, p); R.ajoute(p, d, N, l, car, r.random(m) < .5, lobes.c[i], ech[i].mean(1))
    if coeur:                                                               # au cœur : quelques grands rameaux dans l’ombre, qui bouchent la vue à travers une boule dense
        i = np.concatenate([r.permutation(len(part)) for _ in range(coeur // len(part) + 1)])[:coeur]; a = r.random(coeur) * 6.28; d = unite(np.stack([np.cos(a) * .5, np.ones(coeur), np.sin(a) * .5], 1)); N = unite(np.stack([np.cos(a * 3 + 1), r.normal(size=coeur) * .4, np.sin(a * 3 + 1)], 1)); l = np.minimum(L * 1.7, ech[i].mean(1) * 1.7)
        R.ajoute(lobes.c[i] + (centre - lobes.c[i]) * .18 * r.random((coeur, 1)) - d * l[:, None] * .5, d, N, l, r.choice(np.atleast_1d(carreau), coeur), r.random(coeur) < .5, lobes.c[i], ech[i].mean(1))
    return m


# ------------------------------------------------------------------ le bois
class Bois:
    """tubes : ligne, rayons, côtés, écorce, raideur"""

    def __init__(s, r):
        s.r = r; s.t = []

    def ajoute(s, P, ray, cotes, ecorce, soup=(0., .2), lobes=0., pied=False):
        s.t.append(dict(P=np.asarray(P, float), R=np.asarray(ray, float), n=cotes, e=ecorce, s=soup, l=lobes, pied=pied))


def lisser(P, k=1):
    P = np.array(P, float)
    for _ in range(k):
        P[1:-1] = P[1:-1] * .5 + (P[:-2] + P[2:]) * .25
    return P


def reechantillonner(P, R, n):
    l = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); u = np.linspace(0, l[-1], n); return np.stack([np.interp(u, l, P[:, k]) for k in range(3)], 1), np.interp(u, l, R)


def fut(r, h, penche=.05, onde=.06, n=12, cap=None, tors=1.):
    """la ligne du tronc : penche un peu, serpente"""
    y = np.linspace(0, h, n); f = y / h; a = r.random() * 6.28 if cap is None else cap; p = r.random(4) * 6.28
    x = penche * h * f ** 1.5 * math.cos(a) + onde * h * .5 * (np.sin(f * 4.2 * tors + p[0]) - math.sin(p[0])) * f ** .5 * .5 + onde * h * .15 * (np.sin(f * 9 * tors + p[1]) - math.sin(p[1]))
    z = penche * h * f ** 1.5 * math.sin(a) + onde * h * .5 * (np.sin(f * 3.7 * tors + p[2]) - math.sin(p[2])) * f ** .5 * .5 + onde * h * .15 * (np.sin(f * 8 * tors + p[3]) - math.sin(p[3]))
    return np.stack([x, y, z], 1)


def coloniser(r, tronc, buts, pas=.28, voit=2.6, tue=.42, elan=.35, monte=.10, tours=90):
    """les branches poussent vers les rameaux à nourrir (colonisation de l’espace) ; rend nœuds et parents"""
    from scipy.spatial import cKDTree
    N = [np.array(p, float) for p in tronc]; par = [-1] + list(range(len(N) - 1)); D = [unite(np.array(N[min(k + 1, len(N) - 1)]) - N[max(0, min(k, len(N) - 2))]) for k in range(len(N))]; reste = np.array(buts, float); debut = 0
    for tour in range(tours):
        if not len(reste):
            break
        t = cKDTree(np.array(N)); d, i = t.query(reste); vus = d < (voit if tour > 3 else 1e9)
        if not vus.any():
            voit *= 1.5; continue
        neufs = 0; A = np.array(N)
        for j in np.unique(i[vus]):
            m = vus & (i == j); v = unite(reste[m] - A[j]).mean(0) + D[j] * elan + HAUTY * monte + r.normal(size=3) * .10; v = unite(v); q = A[j] + v * pas
            if t.query(q)[0] > pas * .45:
                N.append(q); par.append(int(j)); D.append(v); neufs += 1
        d2, _ = cKDTree(np.array(N)).query(reste); reste = reste[d2 > tue]
        if not neufs:
            tue *= 1.35
    return np.array(N), np.array(par)


def charpenter(r, B, N, par, nt, Rb, ecorce, ecorce2, budget, cotes=(8, 6, 4), fin=.008, expo=2.35, mini=.012, base_lobes=.16, soup_haut=.35, H=None, fleche=.13):
    """épaisseurs (règle de Vinci), branches lissées et simplifiées ; ne garde que les plus grosses dans le budget de triangles. nt : nombre de nœuds du tronc ;
    fleche : celle d’une branche couchée, en part de sa longueur (elle monte d’abord, puis ploie ; toute droite sous le houppier, elle ferait un bâton)"""
    n = len(N); enf = [[] for _ in range(n)]; w = np.zeros(n)
    for k in range(1, n):
        enf[par[k]].append(k)
    for k in range(n - 1, -1, -1):                                          # les parents ont toujours un numéro plus petit
        w[k] = fin ** expo if not enf[k] else sum(w[c] for c in enf[k]) + (fin * .35) ** expo
    ray = w ** (1 / expo); ray = fin + (ray - fin) * (Rb - fin) / max(1e-6, ray[0] - fin); ray = np.minimum(ray, Rb); H = H or N[:, 1].max()
    chaines, vu = [], np.zeros(n, bool); vu[0] = True; file = [[0]]
    while file:
        c = file.pop(0)
        while True:
            s = [k for k in enf[c[-1]] if not vu[k]]
            if not s:
                break
            k = max(s, key=lambda k: ray[k] * (1.6 if k < nt else 1)); vu[k] = True; c.append(k)
        if len(c) > 1:
            chaines.append(c)
        for a in c:
            for k in enf[a]:
                if not vu[k]:
                    vu[k] = True; file.append([a, k])
    fl = np.zeros((n, 3))
    for c in chaines[1:]:                                                   # du tronc vers les rameaux : chaque branche part de sa mère, déjà arquée, et finit où elle devait finir
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(N[c], axis=0), axis=1))]); lg = max(s[-1], 1e-6); v = N[c[-1]] - N[c[0]]
        fl[c[1:]] = (fl[c[0]] * (1 - s / lg)[:, None] + HAUTY * (fleche * math.hypot(v[0], v[2]) * np.sin(math.pi * s / lg))[:, None])[1:]
    N = N + fl; chaines.sort(key=lambda c: -(ray[c[min(1, len(c) - 1)]] ** 1.0 * len(c) ** .5)); tri = 0
    for j, c in enumerate(chaines):
        P = N[c]; R = ray[c].copy(); lg = np.linalg.norm(np.diff(P, axis=0), axis=1).sum()
        if j == 0:
            R[:nt] = np.maximum(R[:nt], np.linspace(Rb, Rb * .62, nt)[:len(R[:nt])]); m = max(6, int(lg / max(.42, Rb * 2.6))); co = cotes[0]
        else:
            pa = par[c[0]]; u = unite(N[c[0]] - N[pa]) if pa >= 0 else HAUTY; rp = max(ray[c[0]], Rb * .62) if c[0] < nt else ray[c[0]]; P[0] = P[0] - u * rp * 1.1; R[0] = min(R[1] * 1.10, rp * .72)          # la branche naît dans le bois du parent, un peu plus bas
            m = int(np.clip(round(lg / .45) + 1, 2, 7)); co = cotes[1] if R[1] > Rb * .34 else cotes[2]
        if j and (R[min(1, len(R) - 1)] < mini or tri + 2 * co * (m - 1) > budget):
            continue
        P, R = reechantillonner(lisser(P, 2 if j else 1), R, m); haut = int(np.searchsorted(P[:, 1], N[nt - 1][1])) + 1; so = lambda y: soup_haut * np.clip(y / H, 0, 1) ** 1.6
        B.ajoute(P, R, co, ecorce if R[0] > Rb * .30 or ecorce2 is None else ecorce2, (float(so(P[0, 1])), float(so(P[-1, 1])) + (.10 if j else 0)), base_lobes if j == 0 else 0., j == 0); tri += 2 * co * (m - 1)
        if j == 0:
            B.t[-1]['nt'] = max(2, min(haut, m)); B.t[-1]['H'] = H
    return tri


# ------------------------------------------------------------------ des rameaux aux triangles
class Maille:
    def __init__(s):
        s.P, s.N, s.U, s.V, s.I, s.k = [], [], [], [], [], 0

    def ajoute(s, P, N, U, V, I):
        s.P.append(P); s.N.append(N); s.U.append(U); s.V.append(V); s.I.append(np.asarray(I).reshape(-1, 3) + s.k); s.k += len(P)

    def fini(s):
        return dict(P=np.concatenate(s.P), N=unite(np.concatenate(s.N)), U=np.concatenate(s.U), V=np.concatenate(s.V), I=np.concatenate(s.I))


def carreau_uv(nom, P):
    x, y, w, h = P[nom]; return x * CELLULE, y * CELLULE, w * CELLULE, h * CELLULE


def onde(t):
    t = np.abs(np.asarray(t)) % 2; return np.where(t > 1, 2 - t, t)


def marche(d, r):
    """coordonnée v (0..1) des anneaux d’un tube dont les tronçons mesurent d hauteurs de carreau : une marche qui ne fait demi-tour que sur un anneau.
    Un demi-tour au milieu d’un tronçon écraserait l’écorce en longues traînées"""
    mieux = None
    for v0 in r.permutation(np.linspace(0, 1, 11)):
        v, sens, mal = [v0], 1, 0.
        for x in d:
            a = v[-1] + sens * x
            if not 0 <= a <= 1:
                sens = -sens; a = v[-1] + sens * x
            if not 0 <= a <= 1:                                                          # aucun sens ne suffit : on va au bout le plus éloigné, l’écorce s’étire un peu
                sens = 1 if v[-1] < .5 else -1; a = .5 + .5 * sens; mal += (x / max(abs(a - v[-1]), .01) - 1) ** 2
            v.append(a)
        if mieux is None or mal < mieux[0]:
            mieux = (mal, v)
    return np.array(mieux[1])


def mailler_bois(M, B, atlas_):
    """les fûts : l’écorce déroulée sur tout le tour, une ou plusieurs fois, un sommet double à chaque reprise ; les branches, à nombre pair de côtés : l’écorce repliée en miroir, sans sommet double"""
    for t in B.t:
        P, R, n = t['P'], t['R'], t['n']; m = len(P); T = unite(np.gradient(P, axis=0)); ref = np.array([.31, .05, .95]); X = np.zeros((m, 3)); X[0] = unite(np.cross(T[0], ref))
        for k in range(1, m):                                                            # repère transporté : le tube ne vrille pas
            X[k] = unite(X[k - 1] - T[k] * (X[k - 1] * T[k]).sum())
        Y = np.cross(T, X); w = np.arange(n) * 2 * math.pi / n; ro = R[:, None] * np.ones(n)
        if t['pied']:                                                                    # empattement et racines
            f = np.exp(-np.maximum(P[:, 1], 0) / (R[0] * 2.4))[:, None]; ph = B.r.random() * 6.28; ro = ro * (1 + f * (.42 + 1.4 * t['l'] * np.cos(3 * w + ph) + .8 * t['l'] * np.cos(5 * w + ph * 2)))
        e = X[:, None] * np.cos(w)[None, :, None] + Y[:, None] * np.sin(w)[None, :, None]; V = P[:, None] + e * ro[..., None]
        x, y, la, ha = carreau_uv(t['e'], atlas_); g = GOUTTIERE_ECORCE; larg = METRE_ECORCE[t['e']]; tour = 2 * math.pi * float(np.median(R)); fut_ = t['pied'] or t.get('passage', False)
        rep = min((k for k in range(1, n // 2 + 1) if n % k == 0), key=lambda k: abs(math.log(tour / (k * larg)))) if fut_ else 2 if n % 4 == 0 and tour > 3.1 * larg else 1           # tours de carreau, ou allers et retours, autour du bois
        haut = larg * ha / la * max(tour / ((1 if fut_ else 2) * rep * larg), .50); d = np.linalg.norm(np.diff(P, axis=0), axis=1) / haut
        if t['e'] == 'e_orange':                                                         # moitié basse du carreau : passage de l’écorce grise à l’orangée ; moitié haute : orangée
            vv = np.concatenate([[1.], .5 * marche(d[1:] * 2, B.r)]) if t.get('passage') and m > 2 else .5 * marche(d * 2, B.r)
            if t.get('passage'):
                vv[:2] = 1., .5
        else:
            vv = marche(d, B.r)
        if fut_:
            j = np.repeat(np.arange(n), np.where(np.arange(n) % (n // rep) == 0, 2, 1)); j = np.concatenate([j[1:], [0]]); u = np.concatenate([np.linspace(0, 1, n // rep + 1)] * rep); s = np.linspace(t['s'][0], t['s'][1], m); q = len(j)
            U = np.stack(np.broadcast_arrays(x + g + (la - 2 * g) * u[None], y + g + (ha - 2 * g) * vv[:, None]), -1).reshape(-1, 2) / [LARG, HAUT]; k = np.array([k for k in range(q - 1) if u[k + 1] > u[k]]); i, k = [v.ravel() for v in np.meshgrid(np.arange(m - 1), k, indexing='ij')]
            a, b, c, d = i * q + k, i * q + k + 1, (i + 1) * q + k + 1, (i + 1) * q + k; M.ajoute(V[:, j].reshape(-1, 3), e[:, j].reshape(-1, 3), U, np.stack([np.repeat(s, q), np.full(m * q, -1.)], 1), np.stack([a, b, c, a, c, d], -1).reshape(-1, 3)); continue
        u = onde(np.arange(n) * 2 * rep / n); U = np.stack(np.broadcast_arrays(x + g + (la - 2 * g) * u[None], y + g + (ha - 2 * g) * vv[:, None]), -1).reshape(-1, 2) / [LARG, HAUT]
        s = np.linspace(t['s'][0], t['s'][1], m); i, j = np.meshgrid(np.arange(m - 1), np.arange(n), indexing='ij'); j2 = (j + 1) % n; a, b, c, d = i * n + j, i * n + j2, (i + 1) * n + j2, (i + 1) * n + j
        I = np.stack([a, b, c, a, c, d], -1).reshape(-1, 3); M.ajoute(V.reshape(-1, 3), e.reshape(-1, 3), U, np.stack([np.repeat(s, n), np.full(m * n, -1.)], 1), I)


def mailler_rameaux(M, R, atlas_, quatre, centre, rayon, normale=.66, arque=(.06, .10, .10), releve=0., soup=(.35, 1.)):
    """chaque rameau : un cerf-volant plié le long de sa tige, creux, pointe qui retombe (ou se relève). quatre : masque des rameaux à quatre triangles"""
    r = np.random.default_rng(7); m = R.m; X = np.cross(R.d, R.n); L = R.L[:, None]; h1, h2, h3 = [k * (.55 + .9 * r.random((m, 1))) for k in arque]
    b = R.p; mi = b + R.d * L * .5 + R.n * L * h1; t = b + R.d * L * (1 - h3 * .5) - R.n * L * (h3 - releve * (1 + r.random((m, 1)))); g = b + R.d * L * .5 - X * L * .5 - R.n * L * h2; d = b + R.d * L * .5 + X * L * .5 - R.n * L * h2 * (.5 + r.random((m, 1)))
    uv = np.zeros((m, 5, 2))
    for k in np.unique(R.car):
        x, y, w, h = carreau_uv(NOMS[k], atlas_); G = GOUTTIERE; z = np.array([[G, h - G], [w / 2, h / 2], [w - G, G], [G, G], [w - G, h - G]], float)         # base, milieu, pointe, gauche, droite
        for mir in (False, True):
            uv[(R.car == k) & (R.mir == mir)] = (z[[0, 1, 2, 4, 3]] if mir else z) + [x, y]
    V = np.stack([b, mi, t, g, d], 1); vers = (V - R.c[:, None]) / R.rl[:, None, None] * .62 + (V - centre) / rayon * .50 + HAUTY * .16; N = R.n[:, None] * np.sign((R.n[:, None] * vers).sum(-1, keepdims=True) + .15); lat = np.stack([-R.d * .3, R.d * 0, R.d * .5, -X * .5, X * .5], 1)
    N = unite(unite(N + lat) * (1 - normale) + unite(vers) * normale); S = np.stack([np.full(m, soup[0]), np.full(m, (soup[0] + soup[1]) / 2), np.full(m, soup[1]), np.full(m, soup[1] * .85), np.full(m, soup[1] * .85)], 1)
    for q4 in (True, False):
        q = np.nonzero(quatre == q4)[0]
        if not len(q):
            continue
        s = [0, 1, 2, 3, 4] if q4 else [0, 2, 3, 4]; f = [[0, 4, 1], [4, 2, 1], [2, 3, 1], [3, 0, 1]] if q4 else [[0, 3, 1], [0, 1, 2]]; ns = len(s)
        I = (np.array(f)[None] + (np.arange(len(q)) * ns)[:, None, None]).reshape(-1, 3); M.ajoute(V[q][:, s].reshape(-1, 3), N[q][:, s].reshape(-1, 3), uv[q][:, s].reshape(-1, 2) / [LARG, HAUT], np.stack([S[q][:, s].ravel(), np.full(len(q) * ns, -1.)], 1), I)


# ------------------------------------------------------------------ l’ombre propre : combien de ciel voit-on à travers le feuillage ?
class Feuillage:
    """densité de feuillage (m² par m³) sur une grille, et transparence le long des rayons"""

    def __init__(s, R, surf=None):
        q = np.array([[.18, 0], [.38, .16], [.38, -.16], [.55, .32], [.55, -.32], [.55, 0], [.72, .14], [.72, -.14], [.88, 0]]); X = np.cross(R.d, R.n)
        P = (R.p[:, None] + R.d[:, None] * (R.L[:, None] * q[:, 0])[..., None] + X[:, None] * (R.L[:, None] * q[:, 1])[..., None]).reshape(-1, 3)
        A = np.repeat((.5 * R.L ** 2 * .60 if surf is None else surf) / len(q), len(q)); e = P.max(0) - P.min(0); s.pas = float(np.clip(e.max() / 34, .05, .34)); s.o = P.min(0) - 2 * s.pas
        n = np.ceil((P.max(0) - s.o) / s.pas).astype(int) + 3; H, _ = np.histogramdd(P, bins=n, range=[(s.o[k], s.o[k] + n[k] * s.pas) for k in range(3)], weights=A)
        from scipy.ndimage import gaussian_filter
        s.g = gaussian_filter(H, .8) / s.pas ** 3 * .55; s.n = n
        d = fibo(np.random.default_rng(3), 72); s.dirs = d; s.ciel = np.where(d[:, 1] > 0, .55 + .45 * d[:, 1], .22 + .08 * d[:, 1])           # ciel, et sol clair qui renvoie

    def lire(s, P):
        i = np.floor((P - s.o) / s.pas).astype(int); ok = ((i >= 0) & (i < s.n)).all(-1); i = np.clip(i, 0, s.n - 1); return np.where(ok, s.g[i[..., 0], i[..., 1], i[..., 2]], 0)

    def ombre(s, P, N, raide=1.):
        """part de ciel vue, 0..1, pondérée autour de la normale ; 1 : à découvert"""
        e = s.pas; t = np.array([.7, 1.5, 2.4, 3.4, 4.6, 6.2, 8.5, 12, 17]) * e; dt = np.gradient(t); tau = np.zeros((len(P), len(s.dirs)))
        for a, b in zip(t, dt):
            tau += s.lire(P[:, None] + s.dirs[None] * a) * b
        w = np.maximum(0, .45 + .55 * (N @ s.dirs.T)) * s.ciel; return (w * np.exp(-tau * raide)).sum(1) / w.sum(1)


# ------------------------------------------------------------------ niveaux moyen et lointain
def rattacher(R, B, mailler):
    """rien ne flotte : un paquet de rameaux dont aucune feuille visible ne touche le reste de l’arbre glisse jusqu’à lui. mailler(R) : deux triangles par rameau, dans l’ordre"""
    from scipy.ndimage import label
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    from scipy.spatial import cKDTree
    bois = np.concatenate([(t['P'][:-1, None] + np.diff(t['P'], axis=0)[:, None] * np.linspace(0, 1, 17)[None, :, None]).reshape(-1, 3) for t in B.t] + [np.zeros((0, 3))])
    for _ in range(8):
        p, _, t = semer(mailler(R)); X = np.concatenate([p, bois]); qui = np.concatenate([t // 2, np.full(len(bois), R.m)]); pas = .010 * float(np.ptp(X, 0).max())
        i = np.floor((X - X.min(0)) / pas).astype(int) + 1; v = np.zeros(i.max(0) + 2, bool); v[tuple(i.T)] = True; lab, n = label(v, np.ones((3, 3, 3))); lab = lab[tuple(i.T)]        # ce qui se touche, à une case près
        _, c = connected_components(coo_matrix((np.ones(len(X)), (qui, R.m + 1 + lab)), shape=(R.m + n + 2,) * 2), directed=False); c = c[:R.m + 1]; vus = np.unique(qui); gros = np.bincount(c[vus]).argmax()
        autres = [k for k in np.unique(c[vus[vus < R.m]]) if k != gros and k != c[R.m]]
        if not autres:
            break
        G = X[c[qui] == gros]; arbre = cKDTree(G)
        for k in autres:
            Q = X[c[qui] == k]; e, z = arbre.query(Q); w = e.argmin(); u = (G[z[w]] - Q[w]) * (1 + 2.5 * pas / max(e[w], 1e-9)); q = np.nonzero(c[:R.m] == k)[0]; R.p[q] += u; R.c[q] += u
    return R


def tenir(C, d, n, L, s0, s1, pres, large):
    """fait tenir une grande plaque dans la silhouette de près : étendue de son groupe (s0 à s1 le long de d), puis cime, bas et bord du houppier à cet endroit"""
    s = C @ d; C = C + d * (((s0 + s1) / 2 if L > s1 - s0 else min(max(s, s0 + L / 2), s1 - L / 2)) - s); w = abs(np.cross(n, d)[1]) * .28; mini = .85 * L
    for _ in range(3):
        t, p = C + d * L * .5, C - d * L * .5; k = math.hypot(t[0], t[2])
        if k > large:
            C = C - t * [1, 0, 1] / k * (k - large); t, p = C + d * L * .5, C - d * L * .5
        haut = np.percentile(pres(t if d[1] > 0 else p), 98); bas = np.percentile(pres(p if d[1] > 0 else t), 4); e = L * max(abs(d[1]) * .5, w)
        if 2 * e > haut - bas:
            L = max(mini, L * (haut - bas) / (2 * e)); e = L * max(abs(d[1]) * .5, w)
        C = C + HAUTY * (((haut + bas) / 2 if 2 * e > haut - bas else min(max(C[1], bas + e), haut - e)) - C[1])
    return C, L


def grouper(r, R, m, couvre=.62, rentre=.12, borne=None, fond=.28, couche=1., vers=0.):
    """m grands rameaux à la place de beaucoup de petits : même place, même face, même surface, même silhouette (rien au-dessus de la cime, rien qui pende sous le houppier)"""
    from scipy.cluster.vq import kmeans2
    from scipy.spatial import cKDTree
    c = R.p + R.d * R.L[:, None] * .5; e = float(np.median(R.L)); G = Rameaux(); out = []
    b = R.p + R.d * R.L[:, None]; large = float(np.percentile(np.hypot(b[:, 0], b[:, 2]), 99)); arbre = cKDTree(np.concatenate([b, R.p])[:, [0, 2]]); y = np.concatenate([b, R.p])[:, 1]
    taille = 1.25 * max(large, .5 * float(np.percentile(y, 98) - np.percentile(y, 2)))                 # une plaque ne dépasse pas le rayon du houppier : plus longue, elle en sort
    pres = lambda x: y[arbre.query_ball_point(x[[0, 2]], .24 * large) or [arbre.query(x[[0, 2]])[1]]]                       # hauteurs du feuillage de près, à l’aplomb de x
    y0, y1 = np.percentile(y, [2, 98]); coeur = np.array([np.median(c[:, 0]), y0 + fond * (y1 - y0), np.median(c[:, 2])]); dehors = lambda x: np.linalg.norm((x - coeur) / [large, (1 - fond) * (y1 - y0), large])       # 0 : au cœur du houppier, 1 : à sa surface. fond : hauteur du cœur (0 pour un buisson, tout part du pied)
    ou = c + HAUTY * (0 if borne is None else 2.2 * np.maximum(0, c[:, 1:2] - np.percentile(c[:, 1], 78)))                    # la flèche d’un cyprès, étroite, garde plus de plaques que son feuillage n’en vaut
    _, k = kmeans2(np.concatenate([ou, R.n * e * .55, R.d * e * .25], 1), m, seed=int(r.integers(1e9)), minit='++', iter=14)
    for j in np.unique(k):
        q = k == j; w = R.L[q] ** 2; w = w / w.sum(); C = (c[q] * w[:, None]).sum(0); n = (R.n[q] * w[:, None]).sum(0); d = (R.d[q] * w[:, None]).sum(0); n = R.n[q][0] if np.linalg.norm(n) < .1 else n; d = R.d[q][0] if np.linalg.norm(d) < .1 else d
        n = unite(n); o = unite((C - coeur) / [large, (1 - fond) * (y1 - y0), large]); n = unite(n + vers * o * (1 if n @ o >= 0 else -1) * dehors(C))         # vers : tourne la face vers le dehors. Une plaque rayonnante au bord du houppier, vue par la tranche, ferait une aile
        if abs(n[1]) > couche:                                                              # une plaque couchée disparaît vue du sol : on la redresse
            h = n * [1, 0, 1] if np.hypot(n[0], n[2]) > .05 else (C - coeur) * [1, 0, 1] + [1e-3, 0, 0]; n = unite(h) * math.sqrt(1 - couche ** 2) + HAUTY * math.copysign(couche, n[1])
        d = unite(d - n * (d @ n))
        L = math.sqrt((R.L[q] ** 2).sum() * couvre); L = float(np.clip(L, R.L[q].max(), R.L[q].max() * 3.4)); L = min(L, taille) if borne is None else min(L, float(borne(C[1]))); lc = (R.c[q] * w[:, None]).sum(0); v = np.bincount(R.car[q]).argmax()
        C = C + unite(lc - C) * L * rentre * (.5 if q.sum() > 1 else 0); C, L = tenir(C, d, n, L, (R.p[q] @ d).min(), (b[q] @ d).max(), pres, large)
        d = -d if dehors(C - d * L * .5) > dehors(C + d * L * .5) else d                                                        # le pied nu de la branche reste dans l’arbre
        out.append((C - d * L * .5, d, n, L, v, r.random() < .5, lc, (R.rl[q] * w).sum()))
    for o in out:
        G.ajoute(o[0][None], o[1][None], o[2][None], np.array([o[3]]), np.array([o[4]]), np.array([o[5]]), o[6], np.array([o[7]]))
    return G.fini()


def bois_reduit(B, budget, cotes, seg, mini):
    """les mêmes tubes, moins de côtés et moins d’anneaux, les plus gros d’abord"""
    C = Bois(np.random.default_rng(5)); tri = 0
    pieds = sum(bool(t['pied']) for t in B.t); deux = any(t.get('passage') for t in B.t); fourchu = any(t.get('nt') for t in B.t)
    for t in sorted(B.t, key=lambda t: (-(bool(t['pied']) or t.get('passage', False)), -t['R'][0] * len(t['P']) ** .3)):
        fut_ = t['pied'] or t.get('passage', False); n = (cotes[0] if pieds < 3 else cotes[1]) if fut_ else cotes[1]; m = max(2, int(round((len(t['P']) - 1) / seg)) + 1); q = 2 * n * (m - 1)
        while fut_ and m > 2 and tri + q > budget * .75:                                 # le tronc reste toujours, au besoin en deux anneaux
            m -= 1; q = 2 * n * (m - 1)
        if not fut_ and (t['R'].max() < mini or tri + q > budget):
            continue
        if not pieds or fourchu and not fut_:                                            # buisson, arbre à fourches : simplifié, le feuillage ne couvre plus la pointe des tiges, et une branche arquée redevient une corde
            P1, R1 = reechantillonner(t['P'], t['R'], 21); k = int(21 * (.90 if m > 2 else .80)); t = dict(t, P=P1[:k], R=R1[:k])
        c = t.get('coupe'); c = max(3, c // 3) if c and seg >= 5 else c; P0, R0 = t['P'][:c], t['R'][:c] * (.62 if c else 1.)
        P, R = reechantillonner(P0, R0, m)
        if t['pied'] and t.get('nt') and m <= 4:                                          # de loin : un anneau au pied, un à la première fourche, un dans le houppier ; jamais de tronc couché ni de houppier qui flotte
            k = t['nt'] - 1; y = P0[:, 1]; e = min(len(P0) - 1, max(k + 1, int(np.searchsorted(y, y[k] + .32 * t['H'])))); g = np.unique([0, k, e] if pieds < 3 else [0, e]); P, R = P0[g], R0[g].copy(); R[-1] *= .8; q = 2 * n * (len(g) - 1)
        if not (deux and t['pied']):                                                     # une pointe, jamais un tuyau coupé (sauf le bas d’un tronc à deux écorces, que le haut prolonge)
            R = R.copy(); R[-1] = min(R[-1], R[0] * .22)
        C.t.append(dict(P=P, R=R, n=n, e=t['e'], s=t['s'], l=0., pied=t['pied'], passage=t.get('passage', False))); tri += q
    if fourchu and len(C.t) == 1 and len(C.t[0]['P']) == 3:                              # plus une seule branche après la fourche : le tronc monte au milieu du houppier ; à suivre l’une d’elles, il ferait un coude
        P = C.t[0]['P']; P[2] = .35 * P[2] + .65 * (P[1] + (P[1] - P[0]) * (P[2, 1] - P[1, 1]) / (P[1, 1] - P[0, 1]))
    return C


# ================================================================== 6. écriture
def octaedre(n):
    """normale → deux octets (octaèdre)"""
    n = n / (np.abs(n).sum(1, keepdims=True) + 1e-9); x, y, z = n.T; s = lambda v: np.where(v >= 0, 1., -1.)
    q = np.where((z < 0)[:, None], np.stack([(1 - np.abs(y)) * s(x), (1 - np.abs(x)) * s(y)], 1), np.stack([x, y], 1)); return q


def paquet(fichier, meta, sections):
    """GGP1 : en-tête JSON, puis sections en différences, octets bas puis hauts, zlib (lu par GG.sim.outils.lirePaquet)"""
    corps, liste = b'', []
    for nom, a, pas in sections:
        a = np.ascontiguousarray(a); large = a.dtype.itemsize; u = a.astype(np.int64).ravel(); d = u.copy(); q = pas or len(u)
        d[1:] = u[1:] - u[:-1]; d[0] = u[0]
        if pas:
            deb = np.arange(0, len(u), q); d[deb] = u[deb] - np.concatenate([[0], u[deb[:-1]]])
        d = d & (255 if large == 1 else 65535); b = d.astype(np.uint8).tobytes() if large == 1 else (d & 255).astype(np.uint8).tobytes() + (d >> 8).astype(np.uint8).tobytes()
        z = zlib.compress(b, 9); s = dict(nom=nom, type={'uint8': 'u8', 'uint16': 'u16', 'int16': 'i16'}[a.dtype.name], n=len(u), debut=len(corps), taille=len(z))
        if pas:
            s['pas'] = q
        liste.append(s); corps += z
    t = json.dumps({'meta': meta, 'sections': liste}, ensure_ascii=False, separators=(',', ':')).encode(); os.makedirs(os.path.dirname(fichier), exist_ok=True)
    open(fichier + '.neuf', 'wb').write(b'GGP1' + struct.pack('<I', len(t)) + t + corps); os.replace(fichier + '.neuf', fichier); return 8 + len(t) + len(corps), {s['nom']: s['taille'] for s in liste}


# ================================================================== 7. les essences
class Dresses:
    """plaques dressées (herbes, romarin, bruyère, genêt, roseau) : pied, direction, face, largeur, hauteur, courbure"""

    def __init__(s):
        s.p, s.d, s.n, s.W, s.H, s.car, s.mir, s.arc, s.c = [], [], [], [], [], [], [], [], []

    def ajoute(s, p, d, n, W, H, car, mir, arc, c=(0, 0, 0)):
        s.p.append(p); s.d.append(unite(d)); s.n.append(n); s.W.append(W); s.H.append(H); s.car.append(car); s.mir.append(mir); s.arc.append(arc); s.c.append(c)

    def __len__(s):
        return len(s.p)


def mailler_dresses(M, D, atlas_, centre, rayon, normale=.6, rangs=2, soup=1., v0=0., v1=1.):
    """chaque plaque : rangs x 1 quadrilatères, qui se courbent vers l’avant (le long de la face)"""
    if not len(D):
        return
    p, d, n = np.array(D.p, float), np.array(D.d, float), np.array(D.n, float); m = len(p); n = unite(n - d * (n * d).sum(1, keepdims=True)); X = np.cross(d, n); W, H, arc = [np.array(v, float)[:, None] for v in (D.W, D.H, D.arc)]
    f = np.linspace(0, 1, rangs + 1); V, U, S = [], [], []; at = np.array([carreau_uv(NOMS[k], atlas_) for k in D.car], float); mir = np.array(D.mir)
    for t in f:
        a = arc * t; a = np.where(np.abs(a) < 1e-3, 1e-3, a); axe_ = p + H * t * (d * np.sin(a) / a + n * (1 - np.cos(a)) / a)
        for cote in (-1, 1):
            V.append(axe_ + X * W * .5 * cote); g = np.where(mir, -cote, cote); G = GOUTTIERE - 2
            U.append(np.stack([at[:, 0] + np.where(g < 0, G, at[:, 2] - G), at[:, 1] + at[:, 3] - G - (at[:, 3] - 2 * G) * (v0 + (v1 - v0) * t)], 1)); S.append(np.full(m, soup * t ** 1.3))
    V, U, S = np.stack(V, 1), np.stack(U, 1), np.stack(S, 1); q = V.shape[1]; vers = unite((V - centre) / rayon + HAUTY * .45); sg = np.sign((n * vers.mean(1)).sum(1) + 1e-3)[:, None]
    N = unite((n * sg)[:, None] * (1 - normale) + vers * normale); I = []
    for k in range(rangs):
        a = 2 * k; I += [[a, a + 1, a + 3], [a, a + 3, a + 2]]
    I = (np.array(I)[None] + (np.arange(m) * q)[:, None, None]).reshape(-1, 3); M.ajoute(V.reshape(-1, 3), N.reshape(-1, 3), U.reshape(-1, 2) / [LARG, HAUT], np.stack([S.ravel(), np.full(m * q, -1.)], 1), I)


def num(nom):
    return NOMS.index(nom)


def sur_ligne(P, y):
    """point de la ligne du tronc à la hauteur y"""
    return np.array([np.interp(y, P[:, 1], P[:, k]) if k != 1 else y for k in range(3)])


def tirer(r, a, b, courbe, n=5, hasard=.04):
    """branche de a vers b qui part à plat ou en montant (courbe : décalage du milieu)"""
    u = np.linspace(0, 1, n)[:, None]; L = np.linalg.norm(b - a); P = a * (1 - u) + b * u + np.asarray(courbe) * (4 * u * (1 - u)) * L; P[1:-1] += r.normal(size=(n - 2, 3)) * hasard * L; return P


def pin(graine, h, nu, portee, n_b, n_ram, car='pin', L=1., boule=(.60, .95), plat=.60, monte=(.05, .75), forme=((0, .60), (.35, 1.), (.70, .85), (1., .45)), cime=(3, .75, .60), penche=.06, onde=.08, vent=(0., 0.), second=.7, jour=.95, orange=0.,
        chicots=6, Rb=None, ecorce='e_pin', soup=.28, epais=.42, bois_max=820, radie=.66, inter=.08, bas=-.25, leve=.75, pente=.10, tete=None, epars=1.6):
    """pins : un fût nu, puis de vraies branches ; chacune part presque à plat, se relève, et finit en un bouquet d’aiguilles, souvent avec un second en chemin. Entre les bouquets, le ciel.
    nu : part nue du fût ; portee : longueur des branches (m) ; n_b : leur nombre ; boule : demi-largeur des bouquets (m) ; plat : leur épaisseur ; monte : pente des branches (du bas, du haut) ;
    forme : longueur des branches selon la hauteur dans le houppier ; cime : bouquets du sommet (combien, demi-largeur, écart) ; vent : (de combien, vers où) le houppier s’étire ;
    jour : écart gardé entre deux bouquets (1 : ils se touchent) ; bas : ce qui regarde plus bas reste nu ; tete : hauteur où le fût s’efface (part de h) ; epars : rameaux isolés le long des branches"""
    r = np.random.default_rng(graine); hf = h * (tete or .965); T = fut(r, hf, penche, onde, 14); Rb = Rb or h * .0165; ct = lambda y: Rb * (1 - .92 * np.clip(y / hf, 0, 1) ** 1.12); C, a, b, dep, but, via = [], [], [], [], [], []; az = r.random() * 6.28; X, Y = zip(*forme)
    def place(c, la):
        return min([np.linalg.norm((c - q) / [1, plat * 1.15, 1]) / (la + e) for q, e in zip(C, a)] or [9.])
    for k in range(cime[0]):                                                            # le sommet
        w = az + k * 2.2; e = cime[2] * (0 if k == 0 else r.uniform(.75, 1.25)); la = cime[1] * (1 if k == 0 else r.uniform(.72, .95)); o = sur_ligne(T, hf * (.985 - .055 * k)); C.append(o + [math.cos(w) * e, h * .965 - hf + la * plat * .20 - .30 * k * la, math.sin(w) * e]); a.append(la); b.append(la * plat); dep.append(sur_ligne(T, hf * (.95 - .05 * k))); but.append(1); via.append(-1)
    for k in range(n_b):
        u = float(np.clip((k + .5 + r.uniform(-.40, .40)) / n_b, 0, 1)); y = nu + (1 - nu) * (.02 + .84 * u); az += OR + r.normal() * .40; la = r.uniform(*boule) * (1 - .22 * u); mieux = None
        for _ in range(14):                                                             # chaque bouquet cherche sa place au soleil
            w = az + r.normal() * .45; q = portee * np.interp(u, X, Y) * r.uniform(.66, 1.12) * (1 + vent[0] * math.cos(w - vent[1])); mo = monte[0] + (monte[1] - monte[0]) * u + r.normal() * .13; o = sur_ligne(T, y * hf); c = o + np.array([math.cos(w), 0, math.sin(w)]) * q + HAUTY * q * mo; n = min(place(c, la), jour)
            if mieux is None or n > mieux[0]:
                mieux = (n, w, q, o, c)
        _, w, q, o, c = mieux; C.append(c); a.append(la); b.append(max(la * plat, .20)); dep.append(o); but.append(1); via.append(-1); m = len(C) - 1
        if q > 1.35 * la and r.random() < second:                                       # un second bouquet, en chemin et de côté
            for _ in range(6):
                f = r.uniform(.48, .80); l2 = la * r.uniform(.55, .82); cote = np.array([-math.sin(w), 0, math.cos(w)]) * r.choice([-1, 1]) * (la * .55 + l2 * r.uniform(.5, 1.)); c2 = o + (c - o) * f + cote + HAUTY * la * r.uniform(.0, .55)
                if place(c2, l2) > jour * .84:
                    C.append(c2); a.append(l2); b.append(max(l2 * plat, .18)); dep.append(o + (c - o) * f * .55); but.append(0); via.append(m); break
    lob = Lobes(C, a, b); R = Rameaux(); habiller(r, R, lob, n_ram, num(car), L, bas=bas, monte=leve, sort=.62, tour=.62, face=.55, dedans=inter, petits=.34, creux=.76, radie=radie)
    for k in range(len(C)):                                                             # et des rameaux isolés le long des branches : un bouquet n’est pas une boule posée au bout d’un fil
        v = C[k] - dep[k]; lon = np.linalg.norm(v); s = int(epars * lon / max(a[k], .3) * (1 if but[k] else .5) + r.random())
        if s:
            f = r.uniform(.50, 1.0, (s, 1)); d = unite(unite(v) * .55 + HAUTY * r.uniform(.2, 1., (s, 1)) + r.normal(size=(s, 3)) * .55); l = L * r.uniform(.62, .95, s); P = dep[k] + v * f - HAUTY * (pente * lon * 2.2 * f * (1 - f)); R.ajoute(P, d, r.normal(size=(s, 3)) + HAUTY * .6, l, num(car), r.random(s) < .5, np.tile(C[k], (s, 1)), a[k])
    R.fini(); B = Bois(r)
    if orange:
        k = np.searchsorted(T[:, 1], orange * h); k = int(np.clip(k, 2, len(T) - 3)); P1, P2 = T[:k + 1], T[k:]
        B.ajoute(np.concatenate([[T[0] - [0, .25, 0]], P1]), np.concatenate([[Rb], ct(P1[:, 1])]), 10, ecorce, (0, soup * orange ** 1.6), .10, True); B.ajoute(P2, ct(P2[:, 1]), 8, 'e_orange', (soup * orange ** 1.6, soup)); B.t[-1]['passage'] = True
    else:
        B.ajoute(np.concatenate([[T[0] - [0, .25, 0]], T]), np.concatenate([[Rb], ct(T[:, 1])]), 10, ecorce, (0, soup), .10, True)
    ec2 = 'e_orange' if orange else ecorce; tri = sum(2 * t['n'] * (len(t['P']) - 1) for t in B.t); base = R.p + R.d * R.L[:, None] * .12
    for k in sorted(range(len(but)), key=lambda k: (-but[k], -lob.a[k])):
        q = np.nonzero(np.linalg.norm(R.c - lob.c[k], axis=1) < 1e-6)[0]
        if not len(q) or tri > bois_max:
            continue
        fin = lob.c[k] - [0, lob.b[k] * .42, 0]; v = fin - dep[k]; lon = np.linalg.norm(v); P = tirer(r, dep[k], fin, [r.normal() * .06, -pente - .10 * max(0., v[1]) / max(lon, .1), r.normal() * .06], 6 if but[k] else 4, .030); r0 = min(ct(dep[k][1]) * .66, epais * Rb * (.30 + .45 * lon / portee + .35 * lob.a[k] / lob.a.max())) * (1 if but[k] else .60); s0 = float(np.interp(dep[k][1], [0, h], [0, soup])); co = 5 if r0 > .045 else 4 if r0 > .025 else 3
        B.ajoute(P, r0 * np.linspace(1, .30, len(P)) ** .9, co, ec2, (s0, s0 + .14)); tri += 2 * co * (len(P) - 1); g = min(3 if but[k] else 2, len(q) // 4)
        for j in range(g):                                                              # fourches sous le bouquet
            z = q[(np.argsort(np.argsort(np.arctan2(*(base[q] - lob.c[k])[:, [0, 2]].T))) * g // len(q)) == j]
            if len(z) and tri < bois_max:
                i = min(len(P) - 1, (3 if j else 4) if but[k] else 2); f = base[z].mean(0); f = fin + (f - fin) * 1.30; B.ajoute(tirer(r, P[i], f, [0, -.05, 0], 3, .05), [r0 * .46, r0 * .30, r0 * .10], 3, ec2, (s0 + .08, s0 + .22)); tri += 12
    for k in range(chicots):                                                            # branches mortes et chicots sous le houppier
        y = h * nu * (1 - .62 * r.random() ** 1.6); w = r.random() * 6.28; o = sur_ligne(T, y); l = r.uniform(.18, 1.) * min(1.5, portee * .42); B.ajoute(tirer(r, o, o + [math.cos(w) * l, l * r.uniform(-.30, .22), math.sin(w) * l], [0, .05, 0], 3, .05), [.020, .014, .005], 3, ecorce, (.02, .05))
    return dict(R=R, B=B, lob=lob)


def feuillu(graine, h, tronc, lob, n_ram, car, L, Rb, ecorce, ecorce2=None, troncs=1, budget=620, penche=.05, onde=.08, habit=None, col=None, char=None, soup=.30, ecart=.5):
    """arbre à fourches : le houppier est donné par ses lobes, les branches vont y nourrir chaque rameau"""
    r = np.random.default_rng(graine); R = Rameaux(); habiller(r, R, lob, n_ram, [num(c) for c in np.atleast_1d(car)], L, **dict(dict(couche=.80), **(habit or {}))); R.fini(); B = Bois(r); cc = lob.c.mean(0)
    for k in range(troncs):
        w = k * 6.28 / troncs + r.random(); T = fut(r, tronc, penche * (1 + (troncs > 1) * 2.2), onde, 8, w if troncs > 1 else None); ox = ecart * (troncs > 1); T = T + [math.cos(w) * ox, 0, math.sin(w) * ox]
        if troncs > 1:
            an = np.arctan2(R.p[:, 2], R.p[:, 0]); q = np.abs((an - w + math.pi) % (2 * math.pi) - math.pi) < math.pi / troncs * 1.1
        else:
            q = np.ones(R.m, bool)
        buts = R.p[q] if q.sum() > 5 else R.p; T = np.concatenate([[T[0] - [0, .22, 0]], T]); N, par = coloniser(r, T, buts, **(col or {}))
        c = dict(char or {}); c['cotes'] = c.get('cotes', (8, 6, 4)) if troncs == 1 else (6, 4, 4); charpenter(r, B, N, par, len(T), Rb / troncs ** .42, ecorce, ecorce2, budget // troncs, soup_haut=soup, H=h, **c)
    return dict(R=R, B=B, lob=lob)


def lobes_dome(r, h, y0, rayon, n, taille, plat=.8, creux=.9, desordre=.18, haut=1., fond=-.72, large=.42):
    """des lobes répartis sous un dôme (rayon, de y0 à h) : houppier de chêne, d’olivier… fond : jusqu’où descendent les lobes ; large : hauteur du plus grand rayon"""
    k = fibo(r, int(n * 2 / (1 - fond)) + 1); k = k[k[:, 1] > fond][:n]; ym = y0 + (h - y0) * large; a = taille * r.uniform(.78, 1.25, len(k)); b = a * plat; H = np.where(k[:, 1] > 0, (h - ym) * haut, ym - y0)
    c = np.stack([k[:, 0] * (rayon - a * .85) * creux, ym + k[:, 1] * (H - b * .8), k[:, 2] * (rayon - a * .85) * creux], 1) + r.normal(size=(len(k), 3)) * desordre * taille
    c = np.concatenate([c, [[0, ym + (h - ym) * .30, 0]]]); a = np.concatenate([a, [taille * 1.15]]); b = np.concatenate([b, [taille * plat]]); c[:, 1] = np.minimum(c[:, 1], h - b * .95); return Lobes(c, a, b)


def tiges(r, B, lob, n, r0, ecorce, soup=(.05, .45), pied=.12, base=0., cotes=4):
    """buisson : des tiges qui partent du pied vers les lobes"""
    for k in range(n):
        c = lob.c[k % len(lob.c)]; w = r.random() * 6.28; o = np.array([math.cos(w), 0, math.sin(w)]) * pied * r.random() ** .5 - [0, .05, 0]; f = c + r.normal(size=3) * lob.a.mean() * .25; B.ajoute(tirer(r, o, f, [0, -.06, 0], 4, .05 if cotes == 4 else .03), [r0, r0 * .8, r0 * .55, r0 * .20], cotes, ecorce, soup)


def buisson(graine, lob, n_ram, car, L, r0, ecorce, n_tiges=7, habit=None, pied=.15, cotes=4):
    r = np.random.default_rng(graine); R = Rameaux(); habiller(r, R, lob, n_ram, [num(c) for c in np.atleast_1d(car)], L, **dict(dict(couche=.80), **(habit or {}))); R.fini(); B = Bois(r); tiges(r, B, lob, n_tiges, r0, ecorce, pied=pied, cotes=cotes); return dict(R=R, B=B, lob=lob)


def touffe(graine, car, n, W, H, rayon, penche, arc, var=.15, etage=0., dome=0., haut_dome=.6, bas=None, croise=.36, nus=0, v1=1.):
    """plante dressée : n plaques qui partent du pied et s’ouvrent. etage : jusqu’à quelle hauteur (part de H) naissent les plaques du cœur ;
    dome : part de plaques couchées sur le dessus, pour être pleine vue d’en haut ; bas : carreaux de l’anneau du dehors ;
    croise : les tiges penchent aussi de côté et se croisent, sinon celles qui visent l’œil disparaissent par la tranche et la touffe s’ouvre ;
    nus : tiges nues qui montent du pied jusqu’à la naissance des plaques ; v1 : part du dessin employée, depuis son pied"""
    r = np.random.default_rng(graine); D = Dresses(); B = Bois(r); a = r.random() * 6.28; cs = np.atleast_1d(car)
    for k in range(n):
        a += OR; u = (k + .5) / n; q = rayon * math.sqrt(u) * r.uniform(.75, 1.2); w = np.array([math.cos(a), 0, math.sin(a)]); e = r.uniform(1 - var, 1 + var); y0 = H * etage * (1 - u) ** .8 * r.uniform(.45, 1.); h = H * e * (1 - .10 * u) - y0 * .35
        p = w * q * (1 - .4 * etage * (1 - u)) + HAUTY * (y0 - .03 * H); inc = penche * (.12 + 1.08 * u) * r.uniform(.7, 1.3); d = unite(HAUTY * math.cos(inc) + w * math.sin(inc) + np.cross(HAUTY, w) * float(np.clip(r.normal(), -1.7, 1.7)) * croise * (.4 + .6 * u)); fa = unite(w * (.25 + u) + r.normal(size=3) * .7)
        D.ajoute(p, d, fa, W * e, h, num((bas or cs)[k % len(bas or cs)] if u > .6 else cs[k % len(cs)]), r.random() < .5, arc * r.uniform(.4, 1.5), (0, H * .3, 0))
    b = r.random() * 6.28; nd = int(round(n * dome))
    for k in range(nd):                                                                 # le dessus : des plaques qui se couchent vers dehors, en rosace
        b += OR; q = math.sqrt((k + .5) / nd); w = np.array([math.cos(b), 0, math.sin(b)]); couche = r.uniform(.55, .95) + .35 * q; D.ajoute(HAUTY * H * haut_dome * (1 - .25 * q * q) * r.uniform(.88, 1.04) + w * rayon * (q * .75 - .35), unite(w * math.sin(couche) + HAUTY * math.cos(couche)), unite(HAUTY - w * .3 + r.normal(size=3) * .2), W * .9, H * .55, num(cs[k % len(cs)]), r.random() < .5, .30 * r.random(), (0, H * .3, 0))
    for k in range(nus):
        b += OR; w = np.array([math.cos(b), 0, math.sin(b)]); f = r.uniform(.5, 1.05); B.ajoute(tirer(r, w * rayon * .22 - HAUTY * .05, w * rayon * f + HAUTY * H * etage * r.uniform(.55, .95), w * .06 - HAUTY * .04, 4, .05), [.013, .011, .008, .004], 4, 'e_yeuse', (.02, .4))
    return dict(D=D, B=B, v1=v1)


def flamme(R, L):
    """la flèche d’un cyprès simplifié : deux paires de palmes croisées sur l’axe, la seconde plus grande, à mi-hauteur de la première. Tenue par des plaques isolées, elle ferait un chapelet"""
    t = R.p + R.d * R.L[:, None]; k = int(t[:, 1].argmax()); haut = t[k, 1]; axe = R.c[k] * [1, 0, 1]; q = (R.p + t)[:, 1] / 2 < haut - 1.1 * L; G = Rameaux()
    G.ajoute(R.p[q], R.d[q], R.n[q], R.L[q], R.car[q], R.mir[q], R.c[q], R.rl[q])
    for i in range(4):
        a = (i % 2) * math.pi / 2 + (i // 2) * math.pi / 4 + .3; l = L * (1., 1.4)[i // 2]; y = haut - l - .5 * L * (i // 2)
        G.ajoute((axe + HAUTY * y)[None], HAUTY[None], np.array([[math.cos(a), 0, math.sin(a)]]), l, R.car[k], i % 2 == 0, axe + HAUTY * y, R.rl[k])
    return G.fini()


def fuseau(r, R, m, taille):
    """le cyprès de loin : des paires de palmes croisées, de la cime au pied, qui se recouvrent. Avec si peu de plaques, rangées autrement, il y aurait toujours une hauteur où l’on ne verrait que des tranches"""
    haut, bas = float((R.p + R.d * R.L[:, None])[:, 1].max()), float(R.p[:, 1].min()); lo, hi = .1, 1.
    for _ in range(24):                                                                 # le pas qui mène juste au pied
        s = (lo + hi) / 2; y, P = haut, []
        for _ in range(m // 2):
            l = taille(y - .5 * taille(y)); P.append((y, l)); y -= s * l
        lo, hi = (s, hi) if P[-1][0] - P[-1][1] > bas else (lo, s)
    o = np.argsort(R.c[:, 1]); G = Rameaux()
    for i, (y, l) in enumerate(P):
        for k in range(2):
            a = i * math.pi / 4 + k * math.pi / 2 + r.normal() * .18; c = np.array([np.interp(y - l, R.c[o, 1], R.c[o, j]) for j in range(3)]); p = c * [1, 0, 1] + HAUTY * (y - l) + r.normal(size=3) * [.05, .03, .05] * l
            G.ajoute(p[None], unite(HAUTY + r.normal(size=3) * .05)[None], np.array([[math.cos(a), 0, math.sin(a)]]), l, R.car[0], r.random() < .5, c, R.rl[0])
    return G.fini()


def cypres(graine, h, ray, n_ram, L):
    """cyprès : un fuseau de palmes dressées, serrées contre le tronc"""
    r = np.random.default_rng(graine); T = fut(r, h * .97, .012, .010, 12); B = Bois(r); Rb = h * .0165; B.ajoute(np.concatenate([[T[0] - [0, .25, 0]], T]), np.concatenate([[Rb], Rb * (1 - .85 * T[:, 1] / h)]), 8, 'e_yeuse', (0, .5), .12, True); B.t[-1]['coupe'] = int((T[:, 1] < h * .74).sum()) + 1          # simplifié, le tronc maigrit et s’arrête avant la flèche : de plus grandes plaques le cachent moins bien
    prof = lambda t: ray * np.interp(t, [0., .04, .14, .34, .58, .80, .92, 1.0], [.30, .62, .92, 1., .88, .56, .30, .06]); t = np.linspace(0, 1, 400); w = np.cumsum(prof(t) + ray * .10); t = np.interp((np.arange(n_ram) + r.random(n_ram)) / n_ram * w[-1], w, t)
    a = np.arange(n_ram) * OR + r.normal(size=n_ram) * .4; e = np.stack([np.cos(a), a * 0, np.sin(a)], 1); bosse = 1 + .16 * np.sin(a * 2 + t * 17) * np.sin(t * 31 + a); f = np.where(r.random(n_ram) < .25, r.uniform(.2, .6, n_ram), r.normal(.86, .07, n_ram)); y = .15 + t * h * .985
    ax = np.stack([np.interp(y, T[:, 1], T[:, 0]), y, np.interp(y, T[:, 1], T[:, 2])], 1); q = ax + e * (prof(t) * f * bosse)[:, None]; l = L * r.normal(1, .16, n_ram).clip(.6, 1.35) * np.interp(t, [0, .75, 1], [1, 1, .72]); petit = r.random(n_ram) < .25; l = l * np.where(petit, .82, 1)
    d = unite(HAUTY + e * np.interp(t, [0, .1, .5, 1], [.55, .30, .16, .05])[:, None] + r.normal(size=(n_ram, 3)) * .15); n = unite(e + r.normal(size=(n_ram, 3)) * .62); p = q - d * l[:, None] * .55; p[:, 1] = np.maximum(p[:, 1], .02)
    haut = p[:, 1] + l * d[:, 1] > h; p[haut, 1] = h - l[haut] * d[haut, 1]; R = Rameaux(); R.ajoute(p, d, n, l, np.full(n_ram, num('cypres')), r.random(n_ram) < .5, ax, np.full(n_ram, ray)); return dict(R=R.fini(), B=B, borne=lambda y: .20 + 2.2 * prof(np.clip(y / h + .02, 0, 1)))


def roseliere(graine, h, n, rayon, plumes):
    """touffe de cannes de Provence : deux carreaux l’un sur l’autre, puis les plumeaux"""
    r = np.random.default_rng(graine); D = Dresses(); a = r.random() * 6.28; W, H1 = .92, h * .54; tops = []
    for k in range(n):
        a += OR; u = (k + .5) / n; q = rayon * math.sqrt(u) * r.uniform(.8, 1.15); w = np.array([math.cos(a), 0, math.sin(a)]); inc = .05 + .16 * u * r.uniform(.5, 1.4); d = HAUTY * math.cos(inc) + w * math.sin(inc); fa = unite(w * .6 + r.normal(size=3)); mir = r.random() < .5; e = r.uniform(.88, 1.08); p = w * q - HAUTY * .05
        D.ajoute(p - HAUTY * h * .10 * r.random(), d, fa, W, H1 * e, num('roseau'), mir, .06, (0, h * .4, 0)); d2 = unite(d + w * .12 * u + r.normal(size=3) * .05); p2 = p + d * H1 * e * r.uniform(.70, .90); D.ajoute(p2, d2, unite(fa + r.normal(size=3) * .5), W, H1 * e * r.uniform(.88, 1.06), num('roseau'), mir, .22 * r.random(), (0, h * .4, 0)); tops.append((p2 + d2 * H1 * e * .80, d2))
    for k in range(plumes):
        p, d = tops[(k * 3) % n]; D.ajoute(p, unite(d + r.normal(size=3) * .08), unite(r.normal(size=3) * [1, .1, 1]), .40, .66, num('plumeau'), r.random() < .5, .25 * r.random(), (0, h * .4, 0))
    return dict(D=D, B=Bois(r), etages=n)


# ================================================================== 8. les trois niveaux et le catalogue
def souplesse_haute(R, h):
    """les rameaux du haut et du dehors bougent plus que ceux du cœur"""
    return np.clip(.30 + .55 * np.clip(R.p[:, 1] / h, 0, 1) ** 1.2 + .15 * np.hypot(R.p[:, 0], R.p[:, 2]) / max(.3, np.hypot(R.p[:, 0], R.p[:, 2]).max()), .2, 1)


def fermer(M, F, h, force=.80, pied=.30, jour=1.):
    """ombre propre de tous les sommets ; le pied s’assombrit contre le sol. jour < 1 : les grandes plaques lointaines se font trop peu d’ombre entre elles"""
    m = M.fini(); o = jour * F.ombre(m['P'], m['N'], force) ** .78; m['V'][:, 1] = np.clip(o * (1 - pied * np.exp(-np.maximum(m['P'][:, 1], 0) / (.05 * h + .05))), 0, 1); return m


def faux_rameaux(D):
    """les plaques dressées, vues par la grille d’ombre"""
    R = Rameaux(); p, d, n = np.array(D.p, float), unite(np.array(D.d, float)), np.array(D.n, float); R.ajoute(p, d, n, np.array(D.H, float), 0, False, np.zeros(3), 1.); R.fini(); return R, np.array(D.W, float) * np.array(D.H, float) * .32


VERS = ((0., .6), (0., .6, 1.2))                                                       # niveaux moyen et lointain : combien les grandes plaques se tournent vers le dehors ; l’accord des silhouettes choisit


def niveaux(A, atlas_, buts, normale=.84, force=.80, arque=(.06, .10, .10), releve=0., couvre=(.84, .96), plaques_=False):
    """trois maillages à partir du même squelette. buts : triangles visés (proche, moyen, loin)"""
    B, R, D = A['B'], A.get('R'), A.get('D'); L = []
    if R is not None:
        c = (R.p + R.d * R.L[:, None] * .5); h = float((R.p + R.d * R.L[:, None]).max(0)[1]); centre = np.array([np.median(c[:, 0]), np.percentile(c[:, 1], 38), np.median(c[:, 2])]); ray = np.maximum(np.percentile(np.abs(c - centre), 92, axis=0), .1); F = Feuillage(R)
        o = np.lexsort((np.round(c[:, 0] / ray[0] * 2), np.round(c[:, 2] / ray[2] * 2), np.round(c[:, 1] / ray[1] * 3))); R.trie(o); c = c[o]
        def plaques(Q):
            M = Maille(); mailler_rameaux(M, Q, atlas_, np.zeros(Q.m, bool), centre, ray, normale, arque, releve, (.30, 1.)); return M.fini()
        R = rattacher(R, B, plaques); vise = silhouette(plaques(R))
        for niv, but in enumerate(buts):
            M = Maille()
            if niv == 0:
                Bn, Rn = B, R
            else:
                Bn = bois_reduit(B, but * (.34 if niv == 1 else .26), (6, 4) if niv == 1 else (4, 3), 2.2 if niv == 1 else 5., max(t['R'].max() for t in B.t) * (.16 if niv == 1 else .40)); tb = sum(2 * t['n'] * (len(t['P']) - 1) for t in Bn.t)
                if not plaques_:                                                         # le jeu y posera des grappes (grouper, dans quad-nature.js)
                    mailler_bois(M, Bn, atlas_)
                    if not M.k:                                                          # un buisson sans bois à cette distance : un triangle sans surface
                        M.ajoute(np.zeros((3, 3)), np.tile(HAUTY, (3, 1)), np.tile((np.array(atlas_['e_yeuse'][:2]) + .5) * CELLULE / [LARG, HAUT], (3, 1)), np.zeros((3, 2)), [0, 1, 2])
                    L.append(fermer(M, F, h, force)); continue
                borne = None if A.get('borne') is None else lambda y: max(.66, A['borne'](y))

                def valeur(Q):
                    E = Maille(); mailler_bois(E, Bn, atlas_); mailler_rameaux(E, Q, atlas_, np.zeros(Q.m, bool), centre, ray, normale, arque, releve, (.30, 1.)); return accord(profil(E.fini(), cadre), modele)
                essais = []
                for t in range((12, 27)[niv - 1]):                                         # plusieurs tirages : on garde celui dont la silhouette, vue de partout, ressemble le plus à celle de près
                    q = np.random.default_rng(100 * niv + t); m = max(6, int((but - tb) / 2))
                    if borne and niv == 2:
                        Q = fuseau(q, R, m, lambda y, k=(1.45, 1.6, 1.3)[t % 3]: .35 + k * float(A['borne'](y)))
                    else:
                        Q = grouper(q, R, m - 2 * (borne is not None), couvre[niv - 1] * (1., 1.14, .88)[t % 3], borne=borne, fond=0. if borne or not any(t_['pied'] for t_ in B.t) else .28, couche=(1., .75, .55)[t // 3 % 3], vers=VERS[niv - 1][(t // 9 if niv == 2 else t // 3) % len(VERS[niv - 1])]); Q = flamme(Q, .80) if borne else Q
                    for _ in range(2):
                        Q = caler(Q, vise, silhouette(plaques(Q), 40000))
                    essais.append((valeur(Q), -t, Q))
                finale = []
                for _, t, Q in sorted(essais, key=lambda e: e[:2])[-4:]:
                    Q = rattacher(Q, Bn, plaques); Q = rattacher(caler(Q, vise, silhouette(plaques(Q))), Bn, plaques); finale.append((valeur(Q), t, Q))
                Rn = max(finale, key=lambda e: e[:2])[2]
            mailler_bois(M, Bn, atlas_); tb = sum(len(i) for i in M.I); reste = int(but - tb - 2 * Rn.m); quatre = np.zeros(Rn.m, bool)
            if niv == 0 and reste > 1:                                                   # les rameaux du dehors, les plus grands, ont quatre triangles
                cc = Rn.p + Rn.d * Rn.L[:, None] * .5; note = np.linalg.norm((cc - centre) / ray, axis=1) + .5 * Rn.L / Rn.L.max(); quatre[np.argsort(-note)[:reste // 2]] = True
            s = souplesse_haute(Rn, h); mailler_rameaux(M, Rn, atlas_, quatre, centre, ray, normale, arque, releve, (.30, 1.)); L.append(fermer(M, F, h, force, jour=(1., .96, .84)[niv]))
            if niv == 0:
                cadre = (vise[2] * 1.3, vise[0] * 1.12); modele = profil(L[0], cadre)
    else:
        P, S = faux_rameaux(D); F = Feuillage(P, S); h = float((P.p + P.d * P.L[:, None]).max(0)[1]); n = len(D); H = np.array(D.H, float); W = np.array(D.W, float)
        centre = np.array([0, h * .25, 0]); ray = np.array([max(.1, np.percentile(np.hypot(P.p[:, 0], P.p[:, 2]), 90) + W.mean() * .3)] * 3); ray[1] = h * .6
        for niv, but in enumerate(buts):
            m = n if niv == 0 else max(3, min(n, int(but / 2))); e = A.get('etages'); choix = []
            for t in range(1 if m == n else (12, 40)[niv - 1]):                            # quelles plaques garder ? plusieurs tirages, le meilleur profil l’emporte
                q = np.random.default_rng(100 * niv + t); prendre = lambda n, m: np.unique(np.linspace(0, n - 1, m).round().astype(int)) if t == 0 else np.sort(q.choice(n, m, replace=False))
                if m < n and e:                                                            # roseau : on garde des cannes entières (les deux étages), et deux plumeaux
                    k = prendre(e, (m - 2) // 2); choix.append(np.concatenate([k * 2, k * 2 + 1, [2 * e, 2 * e + 3]]))
                else:
                    choix.append(np.arange(n) if m == n else prendre(n, m))
            g = 1. if m == n else min(2.2, math.sqrt(n / len(choix[0])) * (.98 if niv == 1 else 1.05))

            def dresser(ch, kr, ky):
                """les plaques gardées, élargies de g ; celles du bord rentrent leur pied pour que la touffe garde sa largeur"""
                Dn = Dresses(); M = Maille()
                for k in ch:
                    pied = D.p[k] * [1, 0, 1]; q = np.linalg.norm(pied); cote = np.cross(HAUTY, pied / max(q, 1e-6)); d = D.d[k] - cote * (D.d[k] @ cote) * (0, .35, .8)[niv]; rentre = min(q, (g - 1) * W[k] * .30) / max(q, 1e-6)
                    Dn.ajoute((D.p[k] - pied * rentre) * [kr, 1, kr], unite(d * [kr, ky, kr]), D.n[k], W[k] * g * kr, H[k] * ky, D.car[k], D.mir[k], D.arc[k], D.c[k])
                mailler_dresses(M, Dn, atlas_, centre, ray, max(normale, .92) if niv == 2 else normale, 2 if niv == 0 else 1, v1=A.get('v1', 1.)); return M
            bilan = []
            for t, ch in enumerate(choix):
                kr = ky = 1.; M = dresser(ch, kr, ky); m_ = M.fini(); a = silhouette(m_, 40000 if niv else 160000); vise = a if niv == 0 else vise
                for _ in range(3 * (niv > 0)):                                             # même cime et même largeur que de près
                    kr *= float(np.clip(vise[2] / a[2], .75, 1.3)); ky *= float(np.clip(vise[0] / a[0], .8, 1.25)); M = dresser(ch, kr, ky); m_ = M.fini(); a = silhouette(m_, 40000)
                if niv == 0:
                    cadre = (vise[2] * 1.3, vise[0] * 1.12); modele = profil(m_, cadre)
                bilan.append((accord(profil(m_, cadre), modele), -t, ch, kr, ky))
            _, _, ch, kr, ky = max(bilan, key=lambda e: e[:2]); M = dresser(ch, kr, ky)
            if niv == 0 and B.t:
                mailler_bois(M, B, atlas_)
            L.append(fermer(M, F, h, force, .45, (1., .98, .86)[niv]))
    return L


PLEIN = []


def semer(m, n=160000):
    """points semés sur un maillage là où l’image est pleine (les coins vides des plaques ne comptent pas) : place, aire portée, n° du triangle"""
    if not PLEIN:
        from PIL import Image
        PLEIN.append(np.asarray(Image.open(os.path.join(SORTIE, 'plantes.webp')).convert('RGBA'))[..., 3] / 255. > PLANCHER + (1 - PLANCHER) * .5)
    r = np.random.default_rng(1); T = m['I'].reshape(-1, 3); P, U = m['P'][T], m['U'][T]; k = max(12, n // len(T)); a, b = r.random((2, len(T), k)); s = a + b > 1; a[s], b[s] = 1 - a[s], 1 - b[s]
    p, u = [X[:, None, 0] + a[..., None] * (X[:, 1] - X[:, 0])[:, None] + b[..., None] * (X[:, 2] - X[:, 0])[:, None] for X in (P, U)]; H, W = PLEIN[0].shape
    g = PLEIN[0][np.clip((u[..., 1] * H).astype(int), 0, H - 1), np.clip((u[..., 0] * W).astype(int), 0, W - 1)]; w = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1) / k
    return p[g], np.broadcast_to(w[:, None], g.shape)[g], np.broadcast_to(np.arange(len(T))[:, None], g.shape)[g]


def silhouette(m, n=160000):
    """cime, bas et demi-largeur visibles d’un maillage"""
    p, w, _ = semer(m, n)
    def part(x, q):
        o = np.argsort(x); c = np.cumsum(w[o]); return float(x[o][np.searchsorted(c, q * c[-1])])
    return part(p[:, 1], .998), part(p[:, 1], .004), part(np.hypot(p[:, 0], p[:, 2]), .98)


def profil(m, cadre, vues=6):
    """ce que l’on voit d’un maillage, de côté sous six angles puis de dessus, les plaques de tranche estompées comme à l’écran : cartes de couverture (blocs de 3 %) et part des taches détachées"""
    from scipy.ndimage import label
    large, haut = cadre; pas = max(haut, 2 * large) / 96; p, _, t = semer(m, 90000); q = m['P'][m['I'].reshape(-1, 3)]; n = unite(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]))[t]; cartes, seul = [], 0.
    nx, ny = [3 * (int(v / pas) // 3 + 1) for v in (2 * large, haut)]
    for k in range(vues + 1):
        a = k * math.pi / vues; v = HAUTY if k == vues else unite(np.array([math.sin(a), .08, math.cos(a)])); g = np.abs(n @ v) > .33
        x, y = (p[g, 0], p[g, 2] + large) if k == vues else (p[g] @ np.array([math.cos(a), 0, -math.sin(a)]), p[g, 1]); z = np.zeros((nx if k == vues else ny, nx), bool)
        i, j = (y / pas).astype(int), ((x + large) / pas).astype(int); ok = (y >= 0) & (i < len(z)) & (j >= 0) & (j < nx); z[i[ok], j[ok]] = True
        l, nb = label(z, np.ones((3, 3))); c = np.bincount(l[z], minlength=nb + 1)[1:]; seul = max(seul, 1 - c.max() / c.sum()) if len(c) and k < vues else seul; cartes.append(z.reshape(len(z) // 3, 3, nx // 3, 3).mean((1, 3)))
    return cartes, seul


def accord(a, b):
    """ressemblance de deux profils, 1 : les mêmes ; ce qui flotte coûte cher"""
    return float(np.mean([np.minimum(x, y).sum() / np.maximum(x, y).sum() for x, y in zip(a[0], b[0]) if x.any() or y.any()])) - 2 * max(0., a[1] - b[1])       # un roseau, tout en plaques droites, ne se voit pas de dessus


def caler(R, vise, a):
    """étire un houppier simplifié pour que sa cime, son bas et sa largeur (a) tombent sur ceux du niveau proche (vise)"""
    ky = float(np.clip((vise[0] - vise[1]) / max(a[0] - a[1], 1e-3), .75, 1.3)); kr = float(np.clip(vise[2] / max(a[2], 1e-3), .75, 1.3)); K = np.array([kr, ky, kr]); O = np.array([0, vise[1] - a[1] * ky, 0])
    v = R.d * R.L[:, None] * K; n = np.cross(v, np.cross(R.n, R.d) * K); G = Rameaux(); G.ajoute(R.p * K + O, v, n, np.linalg.norm(v, axis=1), R.car, R.mir, R.c * K + O, R.rl); return G.fini()


# Les feuillages calés sur les photos aériennes brutes à 20 cm. On mesure les cimes de chaque essence, au soleil, et on les rapporte à la piste, dont la couleur
# vraie est connue ; de même dans le jeu, vu d’en haut à midi. Sans ce calage, les cimes du jeu étaient deux fois et demie trop claires et manquaient de bleu. On fait
# un peu plus de la moitié du chemin, jusqu’à la teinte des bois lointains du terrain : les arbres proches et les collines sont du même vert. Les chênes gardent plus de rouge :
# l’air et l’ombre bleuissent les photos, et à les suivre jusqu’au bout un chêne blanc virait à l’émeraude.
CALAGE = {'pin sylvestre': (.53, .62, .92), 'petit pin sylvestre': (.52, .60, .95), 'jeune pin': (.58, .65, 1.06), 'pin d’Alep': (.74, .77, 1.15), 'semis de pin': (.62, .65, 1.00),
          'pin maritime': (.58, .57, .90), 'pin maritime penché': (.62, .61, .95), 'pin maritime clair': (.56, .56, .92), 'perche de pin maritime': (.60, .58, .98),
          'jeune pin maritime': (.62, .62, 1.02), 'pin parasol': (.50, .51, .80), 'chêne vert': (.77, .80, .78), 'chêne vert en cépée': (.75, .77, .78), 'grand chêne vert': (.70, .71, .70),
          'chêne-liège': (.66, .67, .72), 'chêne blanc': (.90, .89, .94), 'grand chêne blanc': (.88, .86, .92), 'jeune chêne blanc': (.90, .88, .94),
          'rejet de chêne blanc': (.80, .78, .88), 'olivier': (.78, .76, .76), 'peuplier': (.72, .76, .95), 'saule': (.70, .70, .76), 'jeune peuplier': (.76, .75, .95),
          'saule drapé': (.74, .74, .80), 'arbousier': (.70, .67, .93), 'bruyère arborescente': (.86, .80, 1.00), 'bruyère élancée': (.95, .90, 1.00), 'bruyère basse': (.58, .57, .80),
          'lentisque': (.80, .80, .90), 'ciste de Montpellier': (.66, .66, .80), 'romarin': (.66, .66, .72), 'ciste cotonneux': (.50, .50, .62), 'lavande': (.85, .85, .90),
          'genêt d’Espagne': (.75, .78, 1.00), 'jeune genêt': (.78, .80, 1.00), 'vieux genêt': (.75, .78, 1.00), 'genêt cendré': (.75, .78, 1.10), 'buis': (.80, .78, .95),
          'genévrier': (.74, .75, .84)}


def teinte_de(nom, teinte):
    return [round(a * b, 3) for a, b in zip(teinte, CALAGE.get(nom, (1., 1., 1.)))]


def catalogue():
    """essence → variantes : (nom, constructeur, triangles visés, teinte du feuillage, options ; bois : teinte de l’écorce)"""
    g = lambda s: np.random.default_rng(s); N = dict; HAUT_ = dict(monte=.85, sort=.40, tour=.6)
    def parasol():
        """pin pignon : une ombrelle. Les rameaux couvrent une calotte bosselée, portée par des branches qui rayonnent"""
        r = g(212); h, R0 = 10.6, 4.1; k = np.arange(24); q = R0 * np.sqrt((k + .5) / 24) * .93 * r.uniform(.94, 1.06, 24); a = k * OR + r.normal(size=24) * .22; haut = lambda q: h - .30 - 1.25 * (q / R0) ** 2.4
        at = r.uniform(.80, 1.05, 24); C = np.stack([q * np.cos(a), haut(q) - .25 - r.random(24) * .28, q * np.sin(a)], 1); lob = Lobes(C, at, at * .60); n = 660; m = np.arange(n); e = np.sqrt((m + .5) / n) * R0 * r.uniform(.93, 1.05, n); w = m * OR * 1.0 + r.normal(size=n) * .15
        P = np.stack([e * np.cos(w), e * 0, e * np.sin(w)], 1); d2 = np.hypot(P[:, None, 0] - C[None, :, 0], P[:, None, 2] - C[None, :, 2]) / at[None]; i = d2.argmin(1); d2 = d2.min(1); bas = r.random(n) < .34
        P[:, 1] = C[i, 1] + .60 * at[i] * np.sqrt(np.clip(1 - (d2 * .85) ** 2, .06, 1)) - np.where(bas, r.uniform(.35, 1.0, n), .10 * r.random(n)); de = unite(P * [1, 0, 1]); bord = (e / R0)[:, None] ** 2
        d = unite(de * (.35 + .75 * bord) + HAUTY * r.uniform(.15, .75, (n, 1)) + r.normal(size=(n, 3)) * .38); N = unite(HAUTY * np.where(bas, .3, .9)[:, None] + (P - C[i]) / at[i][:, None] * .5 + r.normal(size=(n, 3)) * .50); L = 1.08 * r.normal(1, .16, n).clip(.65, 1.35); petit = r.random(n) < .25; L = L * np.where(petit, .80, 1)
        R = Rameaux(); R.ajoute(P - d * L[:, None] * .60, d, N, L, np.full(n, num('pinm')), r.random(n) < .5, C[i] - [0, .5, 0], at[i] * 1.1); R.fini(); B = Bois(r); T = fut(r, 5.7, .06, .05, 8); T = np.concatenate([[T[0] - [0, .22, 0]], T]); N_, par = coloniser(r, T, R.p - [0, .12, 0], pas=.45, voit=4.5, tue=.66, elan=.70, monte=.05)
        charpenter(r, B, N_, par, len(T), h * .0195, 'e_pinm', None, 760, cotes=(10, 6, 4), mini=.018, expo=2.15, soup_haut=.30, H=h, fleche=.05); return dict(R=R, B=B, lob=lob)
    def chene_vert(s, h, y0, ray, n, taille, tronc, n_ram, L, **k):
        return feuillu(s, h, tronc, lobes_dome(g(s), h, y0, ray, n, taille, .82, .92, .16), n_ram, 'yeuse', L, h * .0245, 'e_yeuse', None, habit=dict(bas=-.55, monte=.50, sort=.45, tour=.8, face=.55, dedans=.16, petits=.28, radie=.42, coeur=24), char=dict(cotes=(8, 6, 4), mini=.014), **k)
    def chene_blanc(s, h, y0, ray, n, taille, tronc, n_ram, L, **k):
        return feuillu(s, h, tronc, lobes_dome(g(s), h, y0, ray, n, taille, .74, .96, .30), n_ram, 'blanc', L, h * .0205, 'e_chene', None, onde=.10, habit=dict(bas=-.50, monte=.40, sort=.55, tour=.85, face=.60, dedans=.16, petits=.26, radie=.45, coeur=14), char=dict(cotes=(10, 6, 4), mini=.014), **k)
    def dome(s, h, ray, n, taille, n_ram, car, L, r0, ec, nt, bas=-.75, plat=.85, y0=.02, coeur=14, cotes=4, **k):
        return buisson(s, lobes_dome(g(s), h, y0 * h, ray, n, taille, plat, .95, .22, fond=-.92, large=.38), n_ram, car, L, r0, ec, nt, dict(bas=bas, monte=.80, sort=.42, tour=.7, face=.55, dedans=.14, petits=.28, radie=.52, coeur=coeur, **k), pied=ray * .18, cotes=cotes)
    def genevrier():
        r = g(1121); n = 9; t = (np.arange(n) + .5) / n; a = np.arange(n) * OR; at = .46 * np.interp(t, [0, .3, 1], [1., 1.05, .50]) * r.uniform(.92, 1.22, n); q = .38 * np.interp(t, [0, .3, 1], [1., .8, .12]) * r.uniform(.7, 1.2, n)
        return buisson(1122, Lobes(np.stack([q * np.cos(a), .28 + t * 1.62, q * np.sin(a)], 1), at, at * 1.0), 215, 'genevrier', .50, .020, 'e_yeuse', 6, dict(bas=-.75, monte=1.05, sort=.30, tour=.55, dedans=.12, petits=.28, radie=.60, coeur=16), pied=.08)
    def semis():
        """jeune pousse de pin : un petit cône garni jusqu’en bas, une flèche"""
        r = g(104); n = 9; t = (np.arange(n) + .5) / n; a = np.arange(n) * OR; at = .44 * np.interp(t, [0, .3, 1], [1., .95, .36]) * r.uniform(.85, 1.2, n); q = .46 * np.interp(t, [0, .3, 1], [1., .75, .04]) * r.uniform(.75, 1.2, n)
        return buisson(105, Lobes(np.stack([q * np.cos(a), .30 + t * 1.55, q * np.sin(a)], 1), at, at * .85), 150, 'pin', .60, .024, 'e_pin', 3, dict(bas=-.65, monte=.80, sort=.60, tour=.6, dedans=.12, petits=.30, radie=.70, coeur=3), pied=.02)
    def saule_drape():
        """saule des graviers : une gerbe de baguettes souples, feuilles étroites gris vert"""
        r = g(704); n = 13; a = np.arange(n) * OR; t = r.uniform(0, 1, n); q = .62 * np.sqrt((np.arange(n) + .5) / n); at = r.uniform(.34, .50, n); return buisson(705, Lobes(np.stack([q * np.cos(a), .50 + 1.25 * t * (1 - .4 * q), q * np.sin(a)], 1), at, at * 1.35), 190, 'olivier', .66, .014, 'e_yeuse', 11, dict(bas=-.85, monte=1.05, sort=.45, tour=.5, face=.6, dedans=.14, petits=.30, radie=.70, tombe=.25, coeur=6), pied=.22)
    A, H_, PIN = (2100, 420, 130), (560, 200, 48), {}
    CONE, VIEUX = ((0, 1.), (.30, .92), (.70, .55), (1., .22)), ((0, .66), (.30, 1.), (.70, .86), (1., .48))      # longueur des branches selon la hauteur : jeune pin en pointe, vieux pin
    MER = dict(ecorce='e_pinm'); PLAQUES = dict(plaques_=True)
    return {
        1: [('pin sylvestre', lambda: pin(101, 11., .48, 2.9, 9, 450, 'pin', .96, (.85, 1.30), .34, (-.05, .40), ((0, .70), (.35, 1.), (.7, .82), (1., .50)), (3, .95, .80), .05, .06, orange=.28, chicots=7), A, (.93, .98, 1.04), PIN),
            ('petit pin sylvestre', lambda: pin(106, 7., .38, 2.2, 8, 340, 'pin', .86, (.66, 1.05), .36, (-.05, .45), ((0, .75), (.35, 1.), (.7, .8), (1., .45)), (2, .78, .62), .10, .11, orange=.24, chicots=5), (1650, 360, 110), (.93, .98, 1.04), PIN),
            ('jeune pin', lambda: pin(102, 4.8, .08, 1.45, 18, 370, 'pin', .76, (.44, .70), .66, (.20, 1.0), CONE, (2, .44, .28), .03, .03, chicots=1, jour=.72, epars=2.2), (1700, 380, 110), (.98, 1.01, 1.0), PIN),
            ('pin d’Alep', lambda: pin(103, 9.2, .36, 3.0, 11, 470, 'pin', 1., (.62, 1.05), .60, (.15, .85), ((0, .75), (.4, 1.), (.75, .85), (1., .5)), (3, .85, .80), .13, .21, orange=.60, chicots=5), A, (1.10, 1.08, .92), dict(PIN, bois=(.90, .98, 1.12))),
            ('semis de pin', semis, (620, 210, 60), (1.02, 1.03, .98), {})],
        2: [('pin maritime', lambda: pin(201, 13.6, .56, 3.1, 9, 460, 'pinm', 1.12, (.85, 1.34), .58, (.05, .80), VIEUX, (3, 1.08, 1.0), .07, .14, chicots=9, jour=.84, **MER), A, (1., 1., 1.), PIN),
            ('pin maritime penché', lambda: pin(204, 9.6, .50, 2.7, 9, 400, 'pinm', 1.08, (.74, 1.16), .60, (.05, .80), VIEUX, (3, .92, .84), .20, .13, (.42, 0.), chicots=7, jour=.84, **MER), (1900, 400, 120), (1.02, 1.01, .97), PIN),
            ('pin maritime clair', lambda: pin(205, 7.6, .45, 2.1, 8, 330, 'pinm', 1.0, (.60, .98), .64, (.10, .85), VIEUX, (2, .80, .62), .09, .16, chicots=6, jour=.86, **MER), (1650, 360, 110), (.98, 1., 1.), PIN),
            ('perche de pin maritime', lambda: pin(206, 6.4, .32, 1.6, 12, 340, 'pinm', .92, (.50, .80), .70, (.35, 1.05), CONE, (2, .56, .38), .05, .09, chicots=4, jour=.80, epars=2., **MER), (1600, 350, 110), (1.02, 1.02, .97), PIN),
            ('jeune pin maritime', lambda: pin(203, 4., .08, 1.30, 16, 330, 'pinm', .78, (.40, .64), .74, (.25, 1.05), CONE, (2, .42, .24), .03, .04, chicots=1, jour=.72, epars=2.2, **MER), (1500, 340, 100), (1.04, 1.04, .96), PIN),
            ('pin parasol', parasol, (2300, 440, 140), (.93, .95, .95), dict(bois=(1.16, 1.10, 1.06)))],
        3: [('chêne vert', lambda: chene_vert(301, 6.6, 1.35, 3.0, 13, 1.22, 1.9, 470, .92), A, (1., 1., 1.), {}),
            ('chêne vert en cépée', lambda: chene_vert(302, 4.3, .55, 2.1, 10, .95, .75, 400, .78, troncs=4, ecart=.13), (2100, 360, 70), (1.03, 1.03, .98), {}),
            ('grand chêne vert', lambda: chene_vert(303, 9.2, 2.2, 4.1, 16, 1.55, 2.7, 520, 1.12), (2600, 440, 84), (.96, .97, 1.0), {}),
            ('chêne-liège', lambda: feuillu(304, 6.3, 2.0, lobes_dome(g(304), 6.3, 2.35, 2.75, 12, 1.12, .70, 1.0, .36), 360, 'yeuse', .95, .235, 'e_chene', None, onde=.17, penche=.09, habit=dict(bas=-.45, monte=.45, sort=.55, tour=.85, face=.6, dedans=.14, petits=.28, radie=.50, coeur=8), col=dict(pas=.26, elan=.28), char=dict(cotes=(10, 6, 4), mini=.014)), (2300, 400, 76), (1.06, 1.05, .92), dict(bois=(1.12, .95, .82)))],
        4: [('chêne blanc', lambda: chene_blanc(401, 7.2, 1.7, 3.0, 13, 1.15, 2.2, 430, 1.05), A, (.95, .96, 1.02), {}),
            ('grand chêne blanc', lambda: chene_blanc(402, 11.2, 2.8, 4.6, 17, 1.6, 3.3, 500, 1.36), (2600, 440, 84), (.92, .93, .99), {}),
            ('jeune chêne blanc', lambda: chene_blanc(403, 4.8, .8, 1.75, 9, .82, 1.4, 340, .86, troncs=2, ecart=.10), (1900, 340, 68), (1.00, 1.00, .98), {}),
            ('rejet de chêne blanc', lambda: dome(404, 1.7, .95, 9, .56, 128, 'blanc', .68, .014, 'e_yeuse', 5, -.70, .95, coeur=4), (480, 190, 56), (1.02, 1.02, .96), {})],
        5: [('olivier', lambda: feuillu(501, 5., 1.15, lobes_dome(g(501), 5., 1.55, 2.35, 12, .92, .80, .98, .26), 430, 'olivier', .92, .215, 'e_yeuse', None, onde=.16, penche=.06, habit=dict(bas=-.45, monte=.45, sort=.50, tour=.8, face=.6, dedans=.16, petits=.28, radie=.52, tombe=.35), col=dict(pas=.24, elan=.25), char=dict(cotes=(12, 6, 4), base_lobes=.24, mini=.012, expo=2.05)), A, (1., 1., 1.), {})],
        6: [('cyprès', lambda: cypres(601, 11., .82, 620, .92), (1900, 330, 64), (1., 1., 1.), dict(PLAQUES, normale=.72, couvre=(.92, 1.3)))],
        7: [('peuplier', lambda: feuillu(701, 13., 3.4, lobes_dome(g(701), 13., 2.3, 2.85, 18, 1.30, .95, .95, .20), 520, 'peuplier', 1.20, .195, 'e_chene', None, habit=dict(HAUT_, bas=-.55, dedans=.16, radie=.45, coeur=18), col=dict(pas=.40, voit=3.5, tue=.6, elan=.55, monte=.30), char=dict(cotes=(8, 6, 4), mini=.016)), (2550, 420, 80), (1., 1., 1.), {}),
            ('saule', lambda: feuillu(702, 7.4, 1.3, lobes_dome(g(702), 7.4, 1.5, 2.9, 15, 1.12, .98, .95, .26), 470, 'olivier', 1.06, .165, 'e_chene', None, troncs=3, ecart=.24, habit=dict(bas=-.72, monte=.22, sort=.55, tour=.7, face=.6, dedans=.16, petits=.25, radie=.62, tombe=.80, coeur=14), col=dict(pas=.28, elan=.35), char=dict(mini=.013)), (2400, 400, 76), (.98, 1.13, .84), {}),
            ('jeune peuplier', lambda: feuillu(703, 3.5, 1.15, lobes_dome(g(703), 3.5, .62, .66, 9, .42, 1.15, .92, .22), 150, 'peuplier', .66, .030, 'e_yeuse', None, habit=dict(HAUT_, bas=-.70, dedans=.10, radie=.62), col=dict(pas=.18, voit=1.5, tue=.24, elan=.5, monte=.35), char=dict(cotes=(6, 4, 4), mini=.006, fin=.004), budget=160), (640, 220, 60), (1.05, 1.04, .94), {}),
            ('saule drapé', saule_drape, (640, 220, 60), (1.02, 1.16, .92), {})],
        8: [('arbousier', lambda: dome(801, 3.3, 1.55, 11, .74, 236, 'arbousier', .84, .034, 'e_orange', 4, -.75, .90, .06, cotes=6), (620, 200, 48), (1., 1., 1.), dict(bois=(.46, .54, .74))),
            ('bruyère arborescente', lambda: touffe(802, ['bruyere'], 96, .66, 1.36, .36, .60, .22, etage=.74, dome=.24, haut_dome=1.02), (560, 150, 40), (1., 1., 1.), {'normale': .62}),
            ('bruyère élancée', lambda: touffe(804, ['bruyere'], 84, .56, 1.30, .24, .40, .16, etage=1.10, dome=.16, haut_dome=1.40, nus=4), (520, 150, 40), (.96, .97, 1.0), {'normale': .62}),
            ('bruyère basse', lambda: touffe(805, ['bruyere'], 78, .62, .92, .44, .84, .26, etage=.62, dome=.34, haut_dome=.94), (470, 140, 38), (1.05, 1.03, .96), {'normale': .62}),
            ('lentisque', lambda: dome(803, 1.75, 1.2, 12, .60, 262, 'yeuse', .64, .016, 'e_yeuse', 2, -.70, .82, coeur=22), (600, 210, 48), (1.12, 1.12, .92), {})],
        9: [('ciste de Montpellier', lambda: dome(901, .92, .55, 8, .31, 212, 'ciste', .40, .008, 'e_yeuse', 3, -.72, .88), (440, 150, 40), (1., 1., 1.), {}),
            ('romarin', lambda: touffe(902, ['romarin'], 82, .36, .66, .20, .66, .20, etage=.62, dome=.24, haut_dome=.96), (400, 130, 36), (1., 1., 1.), {'normale': .62}),
            ('ciste cotonneux', lambda: dome(903, .68, .46, 7, .27, 180, 'cotonneux', .32, .007, 'e_yeuse', 3, -.72, .88), (400, 140, 40), (1., 1., 1.), {}),
            ('lavande', lambda: touffe(904, ['lavande'], 34, .40, .50, .13, .72, .24, etage=.12, dome=.30, haut_dome=.30, croise=.30), (180, 60, 24), (1., 1., 1.), {'normale': .66}),
            ('thym', lambda: touffe(905, ['lavande'], 32, .34, .20, .15, .95, .25, etage=.35, dome=.45, haut_dome=.55, croise=.30, v1=.50), (184, 60, 24), (.90, .90, .84), {'normale': .70})],
        10: [('genêt d’Espagne', lambda: touffe(1001, ['genet'], 80, .86, 1.36, .24, .56, .14, etage=.50, dome=.20, haut_dome=.82), (440, 140, 36), (1., 1., 1.), {'normale': .60}),
             ('jeune genêt', lambda: touffe(1002, ['genet'], 46, .58, 1.42, .13, .30, .10, etage=.22, dome=.06, haut_dome=.60), (240, 90, 28), (1.06, 1.06, .94), {'normale': .60}),
             ('vieux genêt', lambda: touffe(1003, ['genet'], 62, .74, .98, .34, .74, .24, etage=.92, dome=.22, haut_dome=1.05, nus=9), (520, 130, 34), (.94, .92, .90), {'normale': .60}),
             ('genêt cendré', lambda: touffe(1004, ['genet'], 58, .50, .56, .17, .74, .20, etage=.42, dome=.30, haut_dome=.80), (330, 110, 30), (1.42, 1.30, 1.90), {'normale': .62})],
        11: [('buis', lambda: dome(1101, 1.55, .72, 12, .40, 226, 'buis', .44, .014, 'e_yeuse', 3, -.80, .95), H_, (1., 1., 1.), {}),
             ('buis en coussin', lambda: dome(1103, .95, .98, 13, .40, 214, 'buis', .44, .012, 'e_yeuse', 3, -.70, .78), (500, 190, 48), (1.05, 1.03, .92), {}),
             ('buis en colonne', lambda: dome(1104, 2.6, .66, 14, .44, 236, 'buis', .50, .022, 'e_yeuse', 4, -.85, 1.05, .04, 10), H_, (.95, .96, 1.0), {}),
             ('buis clair', lambda: dome(1106, 1.5, .92, 9, .33, 150, 'buis', .42, .015, 'e_yeuse', 11, -.60, .85, .16, 0), (480, 190, 48), (1.12, 1.04, .82), {}),
             ('genévrier', genevrier, H_, (1., 1., 1.), PLAQUES)],
        12: [('herbe fine', lambda: touffe(1201, ['herbe1'], 17, .52, .50, .14, .60, .35, etage=.10, dome=.30, haut_dome=.22, croise=.24), (88, 28, 14), (.70, .735, 1.02), {'normale': .75}),
             ('hautes graminées', lambda: touffe(1202, ['herbe2', 'herbe2', 'herbe1'], 19, .54, .96, .17, .38, .28, etage=.05, bas=['herbe1', 'herbe2'], dome=.20, haut_dome=.14, croise=.26), (92, 30, 14), (.70, .735, 1.02), {'normale': .75}),
             ('herbe basse', lambda: touffe(1203, ['herbe3'], 18, .52, .36, .15, .66, .40, etage=.10, dome=.32, haut_dome=.22, croise=.18), (84, 26, 14), (.76, .785, 1.02), {'normale': .75})],
        13: [('roseau', lambda: roseliere(1301, 4.1, 26, .85, 8), (480, 150, 48), (.66, .74, .80), {'normale': .60})],
    }


def moyennes(atlas_, noms=('herbe1', 'herbe2', 'herbe3')):
    """couleur moyenne (linéaire) de ces carreaux : le jeu donne aux touffes d’herbe la couleur du sol où elles poussent, le dessin n’y apporte que ses écarts à cette moyenne"""
    from PIL import Image
    im = np.asarray(Image.open(os.path.join(TRAVAIL, 'plantes.png')).convert('RGBA')).astype(np.float32) / 255; o = {}
    for n in noms:
        x, y, w, h = [int(v) * CELLULE for v in atlas_[n]]; q = im[y:y + h, x:x + w]; a = np.clip((q[..., 3:] - PLANCHER) / (1 - PLANCHER), 0, 1); o[n] = [round(float(v), 4) for v in (srgb_lin(q[..., :3]) * a).sum((0, 1)) / a.sum()]
    return o


def arbres(choix=None, sortie=None):
    """construit toutes les variantes et les range dans plantes.bin ; avec un choix d’essences, c’est un essai : il reste dans le dossier de travail"""
    atlas_ = ranger(); S = {k: [] for k in ('pos', 'nor', 'uv', 'ix', 'vie')}; plantes, nv, ni = [], 0, 0; t0 = time.time()
    for ess, L in catalogue().items():
        if choix and ess not in choix:
            continue
        E = dict(essence=ess, variantes=[])
        for nom, faire, buts, teinte, opt in L:
            opt = dict(opt); bois = opt.pop('bois', (1., 1., 1.)); A = faire(); N = niveaux(A, atlas_, buts, **opt); h, _, ray = silhouette(N[0]); pas = .0125 if h > 7.5 else .010 if h > 2.4 else .005 if h > 1.1 else .0025; bas = np.floor(np.min([m['P'].min(0) for m in N], 0) / pas) * pas
            V = dict(nom=nom, h=round(h, 2), r=round(ray, 2), teinte=teinte_de(nom, teinte), bois=list(bois), boite=[round(float(x), 5) for x in bas] + [round(float(x), 5) for x in bas + 65535 * pas], niveaux=[])       # boîte : ce que valent 0 et 65 535
            for m in N:
                n = len(m['P']); q = np.round((m['P'] - bas) / pas).astype(int); assert q.min() >= 0 and q.max() < 65536 and n < 65536
                S['pos'].append(q.astype(np.uint16)); S['nor'].append((np.round(np.round(octaedre(m['N']) * 9) / 9 * 127) + 128).astype(np.uint8)); S['uv'].append(np.round(np.clip(m['U'], 0, 1) * 65535).astype(np.uint16))
                S['vie'].append(np.stack([np.round(m['V'][:, 0].clip(0, 1) * 15) * 17, np.round(m['V'][:, 1].clip(0, 1) * 17) * 15], 1).clip(0, 255).astype(np.uint8)); S['ix'].append(m['I'].astype(np.uint16).ravel())
                V['niveaux'].append(dict(v=nv, nv=n, i=ni, ni=m['I'].size)); nv += n; ni += m['I'].size
            E['variantes'].append(V); print(f"{ess:2d} {nom:22s} h {V['h']:5.2f} r {V['r']:4.2f}  triangles", [x['ni'] // 3 for x in V['niveaux']], ' sommets', [x['nv'] for x in V['niveaux']], f'{time.time() - t0:.0f} s', flush=True)
        plantes.append(E)
    plan = lambda k: np.concatenate(S[k]).T.ravel(); f = sortie or os.path.join(TRAVAIL if choix else SORTIE, 'plantes.bin'); sec = [('pos', plan('pos'), nv), ('nor', plan('nor'), nv), ('uv', plan('uv'), nv), ('ix', np.concatenate(S['ix']), 0), ('vie', plan('vie'), nv)]
    print(paquet(f, dict(version=1, taille=[LARG, HAUT], plancher=PLANCHER, carreaux={n: [v * CELLULE for v in p] for n, p in atlas_.items()}, doux=[n for n in DOUX], moyennes=moyennes(atlas_), metres=METRE_ECORCE, grappes={n: [[g, round(CARREAUX[g][0] * CARREAUX[g][2] / 2, 3)] for g in L] for n, L in GRAPPES.items()}, plantes=plantes), sec), nv, 'sommets', ni // 3, 'triangles')


if __name__ == '__main__':
    quoi, reste = (sys.argv[1] if len(sys.argv) > 1 else ''), sys.argv[2:]
    if quoi == 'sources':
        sources()
    elif quoi == 'feuilles':
        feuilles()
    elif quoi == 'rameaux':
        photographier(reste or list(CARREAUX))
    elif quoi == 'atlas':
        atlas()
    elif quoi == 'arbres':
        arbres([int(k) for k in reste])
    elif quoi == 'tout':
        sources(); feuilles(); photographier(list(CARREAUX)); atlas(); arbres()
    else:
        print(__doc__)
