"""
Corniche — ce que les cinq voitures ont en commun : coque sculptée, peau (atlas), habitacle vu du dehors, niveaux de détail, écriture du paquet.

La peau : une image de 1 024², dont le sens dépend de la matière.
    caisse, bas de caisse, vitres     R creux et ombre propre · V salissure (où elle se pose) · B inscription ou filet chauffant · A joints (255 = aucun, 127 = plein joint)
    feux arrière                      R veilleuse · V stop · B clignotant et recul · (dessin des diodes, vu en profondeur)
    plaque, insigne                   couleur telle quelle
"""
import hashlib, inspect, json, math, os, pickle, struct, sys, time, zlib
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from forme import *
from pieces import *

T0 = time.time(); DST = os.path.normpath(os.path.join(ICI, '..', '..', 'data', 'corniche', 'voitures')); TAILLE = 1024
PIECES = ['caisse', 'roueAvG', 'roueAvD', 'roueArG', 'roueArD', 'moyeuAvG', 'moyeuAvD', 'moyeuArG', 'moyeuArD', 'volant', 'essuieG', 'essuieD']


def dit(*a): print('%6.1f s ' % (time.time() - T0), *a, flush=True)


def fenetre(z, a, b, c, d): return marche(a, b, z) * marche(d, c, z)


def police(t, gras='SemiBold'): return ImageFont.truetype('/usr/share/fonts/opentype/inter/InterDisplay-%s.otf' % gras, t)


class Voiture:
    plaque = 'GG-001-GG'; fusion2 = {}; fond_roue = 0.50; nb_cotes = 1

    def __init__(s):
        s.ZA, s.ZR = -s.emp / 2, s.emp / 2; s.z0, s.z1 = s.ZA - s.porteAv, s.ZR + s.porteAr; s.lots = []; s.joints = []; s.dessiner()

    # ---------------- outils de dessin
    def silhouette(s, pts, z0=None, z1=None, y1=None, base=1.0):
        """trace le profil puis l'ajuste exactement aux cotes : avant z0, arrière z1, sommet y1"""
        c = trace(pts)
        for but, m in ((z0, c[:, 0] < 0), (z1, c[:, 0] > 0)):
            if but is not None: k = c[m, 0]; e = k.min() if but < 0 else k.max(); c[m, 0] = np.where(np.abs(k) > 0.5, k + (but - e) * marche(0.5, abs(e), np.abs(k)), k)
        if y1 is not None: m = c[:, 1] > base; c[m, 1] = base + (c[m, 1] - base) * (y1 - base) / (c[:, 1].max() - base)
        return c

    def roues_xyz(s): return [(s.voies[0] / 2, s.rayon, s.ZA), (s.voies[1] / 2, s.rayon, s.ZR)]

    def rayon_arche(s, y, z): return np.hypot(z - s.ZA, y - s.yArche), np.hypot(z - s.ZR, y - s.yArche)

    def creuser_roues(s, f, x, y, z, k=0.010):
        for r, R in zip(s.rayon_arche(y, z), s.Rarche): f = smax(f, -np.maximum(r - R, s.fond_roue - x), k)
        return f

    def sur(s, axe, pts, sens=None):
        """points de la surface : axe 'cote' (z, y), 'dessus' (x, z), 'avant' ou 'arriere' (x, y) → (points, normales)"""
        p = np.asarray(pts, float).reshape(-1, 2); P = np.zeros((len(p), 3)); k, sg, i = {'cote': (0, -1, (2, 1)), 'dessus': (1, -1, (0, 2)), 'avant': (2, 1, (0, 1)), 'arriere': (2, -1, (0, 1))}[axe]
        P[:, i[0]], P[:, i[1]] = p[:, 0], p[:, 1]; P = percer(s.F, P, k, sg, 2.6 if k == 2 else 1.9 if k == 1 else 1.2); return P, unitaire(gradient(s.F, P))

    def repere(s, axe, u, v, haut=(0, 1, 0), avance=0.0):
        """repère posé sur la carrosserie : x le long, y vers le haut, z = normale sortante"""
        P, N = s.sur(axe, [(u, v)]); n = N[0]; h = np.asarray(haut, float); a = np.cross(h, n); a /= np.linalg.norm(a); m = np.eye(4); m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = a, np.cross(n, a), n, P[0] + n * avance; return m

    def joint(s, axe, pts, ferme=False, force=1.0, r=0.03, garde=None):
        """ligne de tôle : portière, capot, trappe"""
        l = dense(trace(pts, 16, ferme) if len(pts) > 2 else np.asarray(pts, float), 0.0012, ferme); s.joints.append((axe, l, force, garde))

    def contour(s, axe, f, c, r=0.35, force=0.8, n=64):
        """joint autour d'une optique : contour de f = 0, cherché depuis le centre c"""
        a = np.linspace(0, 2 * np.pi, n, endpoint=False); d = np.stack([np.cos(a), np.sin(a)], 1); lo, hi = np.zeros(n), np.full(n, r)
        for _ in range(30): m = (lo + hi) / 2; k = f(np.asarray(c) + d * m[:, None]) < 0; lo, hi = np.where(k, m, lo), np.where(k, hi, m)
        s.joints.append((axe, dense(np.asarray(c) + d * (lo[:, None] + 0.0015), 0.0012, True), force, None))

    # ---------------- coque
    def coque(s, h):
        """maille F, découpe les zones [(nom, matière, g)] dans l'ordre (la dernière l'emporte)"""
        cle = hashlib.md5((repr(h) + inspect.getsource(type(s).dessiner) + inspect.getsource(type(s).F) + inspect.getsource(type(s).zones) + ''.join(inspect.getsource(getattr(type(s), k)) for k in ('ceinture',) if hasattr(type(s), k)) + repr([(k, v) for k, v in sorted(vars(type(s)).items()) if isinstance(v, (int, float, tuple))])).encode()).hexdigest()[:12]; f = os.path.join(TRAVAIL, 'coque-%s-%s.pkl' % (s.id, cle))
        if os.path.exists(f):
            with open(f, 'rb') as q: s.brut = pickle.load(q)
            return dit('coque en réserve', len(s.brut[1]))
        F = s.F; V, T = mailler(F, (-3 * h, 0.08, s.z0 - 0.06), (s.L / 2 + 0.12, s.h + 0.06, s.z1 + 0.06), h); V = poser(F, V); L = np.zeros(len(T), int)
        V, T, L = etiqueter(V, T, L, lambda P: P[:, 0], 98); k = L != 98; T, L = T[k], L[k]; V, T = compacter(V, T); V[np.abs(V[:, 0]) < 1.5e-3, 0] = 0; dit('coque brute', len(T)); code = {0: ('caisse', 'peinture')}
        for i, (nom, mat, g) in enumerate(s.zones()): V, T, L = etiqueter(V, T, L, g, 100 + i, F); code[100 + i] = (nom, mat); V[np.abs(V[:, 0]) < 4e-4, 0] = 0
        N = unitaire(gradient(F, V)); N[V[:, 0] == 0, 0] = 0; N = unitaire(N); dit('zones', len(T)); s.brut = (V, T, L, N, code)
        with open(f, 'wb') as q: pickle.dump(s.brut, q)

    @staticmethod
    def ebarber(T, L, tours=8):
        """efface les miettes et les dentelures d'une zone (un triangle cerné par une autre zone la rejoint) : sans quoi un maillage léger reste accroché à leurs coins"""
        a = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1); c = a[:, 0].astype(np.int64) * (T.max() + 1) + a[:, 1]; o = np.argsort(c, kind='stable'); m = np.nonzero(c[o][1:] == c[o][:-1])[0]; n = len(T); v = -np.ones(3 * n, int); v[o[m]] = o[m + 1] % n; v[o[m + 1]] = o[m] % n; v = v.reshape(3, n); L = L.copy()
        for _ in range(tours):
            q = np.where(v >= 0, L[v], -1); d = [(q[i] == q[j]) & (q[i] >= 0) & (q[i] != L) for i, j in ((0, 1), (1, 2), (0, 2))]; L = np.where(d[0], q[0], np.where(d[1], q[1], np.where(d[2], q[2], L)))
        return L

    def reduire(s, cible, poids_n=0.10, garder=None, poids=None, fusion=None, accord=0.0):
        V, T, L, N, code = s.brut
        if fusion: inv = {v[0]: c for c, v in code.items()}; L = L.copy(); [L.__setitem__(L == inv[a], inv[b]) for a, b in fusion.items() if a in inv]
        if garder is not None: k = np.isin(L, [c for c in code if code[c][0] in garder]); T, L = T[k], L[k]
        if cible < 2000: L = s.ebarber(T, L)
        w = np.ones(len(V)) if poids is None else poids(V); fa = np.array([{'liner': 0.02, 'dessous': 0.02, 'arches': 0.10, 'prise': 0.10, 'bas': 0.3}.get(code[int(c)][0], 1.0) for c in L]); m = np.zeros(len(V)); [np.maximum.at(m, T[:, k], fa) for k in range(3)]
        T, L = simplifier(V, T, L, N, cible, poids_n, bord=12, poids=w * m, accord=accord)
        for _ in range(3 if cible < 2000 else 0):                       # les coins disparus libèrent d'autres arêtes
            if len(T) <= cible: break
            L = s.ebarber(T, L, 2); T, L = simplifier(V, T, L, N, cible, poids_n, bord=12, poids=w * m, accord=accord)
        # normale par (sommet, zone), prise 2 mm à l'intérieur de la zone : l'arête d'un passage de roue reste vive
        c = V[T].mean(1); cle = np.stack([T.ravel(), np.repeat(L, 3)], 1); u, i = np.unique(cle, axis=0, return_inverse=True); i = i.reshape(-1); P = V[u[:, 0]]; d = np.zeros_like(P); np.add.at(d, i, unitaire(np.repeat(c, 3, 0) - V[T.ravel()])); l = np.linalg.norm(d, axis=1)
        nz = np.bincount(u[:, 0], minlength=len(V))[u[:, 0]] > 1; Q = P + np.where(nz & (l > 1e-6), 0.002 / np.maximum(l, 1e-6), 0)[:, None] * d; n = unitaire(gradient(s.F, Q)); m = P[:, 0] == 0; n[m, 0] = 0; n = unitaire(n); T = i.reshape(-1, 3); q = {}
        for k in np.unique(L): nom, mat = code[int(k)]; q[nom] = Lot(nom, P, n, T[L == k], mat); q[nom].peau = True
        return q

    def doublure(s, zones, cible, mat='cabine', e=0.020):
        """envers des montants et du toit : sans elle, on verrait le ciel à travers la voiture"""
        q = fondre('doublure', list(s.reduire(cible, 0.03, zones).values())); q.L[:] = M[mat]; q.V = q.V - q.N * e; q.N = -q.N; q.T = q.T[:, ::-1]; return q

    # ---------------- habitacle
    def habitacle(s, ceinture, z_planche, z_av, z_tablette, sieges, conduc, vol, mat='cabine', sell='sellerie', plancher=0.30, marge=0.028, dessus=None):
        """baignoire sombre sous les vitres, planche, tablette, sièges, volant et conducteur. ceinture(z) : bas des vitres"""
        zs = np.linspace(z_av, z_tablette, 9); w = s.sur('cote', np.stack([zs, ceinture(zs) + 0.012], 1))[0][:, 0]; bon = w > 0.25; w = np.interp(zs, zs[bon], w[bon]) - marge; y = ceinture(zs); lots = []
        G = np.stack([np.stack([w, y + 0.004, zs], 1), np.stack([w - 0.035, y + 0.006, zs], 1), np.stack([w - 0.055, y - 0.05, zs], 1), np.stack([w - 0.06, y * 0 + plancher, zs], 1), np.stack([w * 0, y * 0 + plancher, zs], 1)], 1); lots.append(nappe(G, mat, 'baignoire', inverse=True))
        zp = np.array([z_av, z_av + 0.25 * (z_planche - z_av), z_planche - 0.10, z_planche - 0.02, z_planche, z_planche - 0.01, z_planche - 0.10]); yp = np.array([0.0, 0.012, 0.045, 0.040, 0.012, -0.12, -0.42]); wp = np.interp(zp, zs, w); xs = np.linspace(0, 1, 6); yb = ceinture(np.full(len(zp), z_planche)); yb[:3] = ceinture(zp[:3])
        lots.append(nappe(np.stack([np.stack([wp * x, yb + yp - 0.02 * x ** 4, zp], 1) for x in xs], 1), mat, 'planche', inverse=True))
        zt = np.array([z_tablette - 0.34, z_tablette - 0.33, z_tablette]); wt = np.interp(zt, zs, w); yt = ceinture(zt) + np.array([-0.30, -0.015, -0.005]); lots.append(nappe(np.stack([np.stack([wt * x, yt, zt], 1) for x in (0, 0.5, 1)], 1), mat, 'tablette', inverse=True))
        for q in lots:
            q.sombre = True
            for _ in range(40):                                                    # rien ne dépasse de la carrosserie
                m = s.F(q.V) > -0.012
                if not m.any(): break
                h = m & (q.V[:, 1] > plancher + 0.12); b = m & ~h; q.V[m, 0] *= 0.985; q.V[h, 1] -= 0.010; q.V[b, 2] += ((z_av + z_tablette) / 2 - q.V[b, 2]) * 0.03; q.V[b, 1] += (plancher + 0.05 - q.V[b, 1]) * 0.05
            q.N = normales(q.V, q.T)
        for (x, yy, z, banc) in sieges:
            if banc: a = siege(150, sell, l=min(0.30, x + 0.02), dossier=0.56); a.miroir = True; lots.append(a.bouge(T3(x, yy, z)))
            else: a = siege(170, sell); a.miroir = True; lots.append(a.bouge(T3(x, yy, z)))
        if conduc: x, yy, z, k = conduc; c = conducteur(560, volant=((0, vol[1] - yy, vol[2] - z)), r_volant=vol[3], **k).bouge(T3(-x, yy, z)); c.piece = 'caisse'; lots.append(c)
        v = volant(vol[3]).bouge(T3(*vol[:3]) @ R3((1, 0, 0), -vol[4])); v.piece = 'volant'; lots.append(v); s.axeVolant = (list(vol[:3]), [0, math.sin(rad(vol[4])), math.cos(rad(vol[4]))]); return lots

    # ---------------- peau
    def cartes(s):
        """rectangles de l'atlas : nom → (u0, v0, px/m, origine a, origine b, largeur, hauteur) ; a et b : les deux coordonnées projetées"""
        e = (TAILLE - 8) / (s.l + 0.04); h1 = int(e * (s.h - 0.10)) + 2; et = min(e, 300.0); h2 = int(et * (s.L / 2 + 0.02)) + 2; r = {}
        r['cote'] = (4, 4, e, s.z0 - 0.02, 0.10, TAILLE - 8, h1); r['dessus'] = (4, h1 + 10, et, s.z0 - 0.02, 0.0, TAILLE - 8, h2); y = h1 + h2 + 16; reste = TAILLE - y - 4; f = min(260.0, reste / (s.h - 0.10)); la = int(f * (s.L / 2 + 0.02)) + 1
        r['avant'] = (4, y, f, 0.0, 0.10, la, reste); r['arriere'] = (la + 10, y, f, 0.0, 0.10, la, reste); s.libre = (2 * la + 18, y, TAILLE - 4, TAILLE - 4); return r

    def projeter(s, P, carte):
        u0, v0, e, a0, b0, w, h = s.atlas[carte]; a, b = {'cote': (P[:, 2], P[:, 1]), 'dessus': (P[:, 2], P[:, 0]), 'avant': (P[:, 0], P[:, 1]), 'arriere': (P[:, 0], P[:, 1]), 'feu': (P[:, 0], P[:, 1])}[carte]
        return np.stack([(u0 + np.clip((a - a0) * e, 0.5, w - 0.5)) / TAILLE, (v0 + np.clip(h - (b - b0) * e, 0.5, h - 0.5)) / TAILLE], 1)

    def deplier(s, q):
        """choisit la carte de chaque triangle d'après son orientation, dédouble les sommets aux frontières"""
        n = unitaire(np.cross(q.V[q.T[:, 1]] - q.V[q.T[:, 0]], q.V[q.T[:, 2]] - q.V[q.T[:, 0]]) + 1e-12); a = np.abs(n) * np.array([1.15, 1.0, 1.0]); k = a.argmax(1); k = np.where(k == 2, np.where(n[:, 2] < 0, 2, 3), k); cle = q.T.ravel() * 4 + np.repeat(k, 3); u, i = np.unique(cle, return_inverse=True); V, N, c = q.V[u // 4], q.N[u // 4], u % 4; uv = np.zeros((len(u), 2))
        for j, nom in enumerate(('cote', 'dessus', 'avant', 'arriere')): m = c == j; uv[m] = s.projeter(V[m], nom)
        if q.nom == 'feu': uv = s.projeter(V, 'feu')
        q.V, q.N, q.T, q.uv = V, N, i.reshape(-1, 3), uv; return q

    def cuire_peau(s, scene, chemin):
        """scene : triangles de toute la voiture (pour l'ombre propre)"""
        im = np.zeros((TAILLE, TAILLE, 4), np.float32); im[..., 0] = 1; im[..., 1] = 0.3; im[..., 3] = 0
        P3 = []; F3 = []
        for axe, l, force, garde in s.joints:
            P, _ = s.sur(axe, l); g = np.linalg.norm(np.diff(P, axis=0), axis=1); bouts = [P[:1]] + [P[i] + (P[i + 1] - P[i]) * (np.arange(1, n + 1) / n)[:, None] for i, n in enumerate(np.maximum(1, np.ceil(g / 0.0015)).astype(int)) if g[i] < 0.06]; P = np.concatenate(bouts)
            if garde is not None: P = P[garde(P)]
            P3.append(P); F3.append(np.full(len(P), force))
        jt = cKDTree(np.concatenate(P3)) if P3 else None; jf = np.concatenate(F3) if P3 else None; rng = np.random.default_rng(3); s.pts = {}
        for nom in ('cote', 'dessus', 'avant', 'arriere'):
            u0, v0, e, a0, b0, w, h = s.atlas[nom]; X, Y = np.meshgrid(np.arange(w), np.arange(h)); a = a0 + (X + 0.5) / e; b = b0 + (h - Y - 0.5) / e; q4 = 4; gx, gy = np.arange(0, w + q4, q4), np.arange(0, h + q4, q4); A, B = np.meshgrid(a0 + (gx + 0.5) / e, b0 + (h - gy - 0.5) / e); ki = {'cote': 0, 'dessus': 1, 'avant': 2, 'arriere': 2}[nom]
            pts = np.stack([A.ravel(), B.ravel()], 1); pts = pts[:, ::-1] if nom == 'dessus' else pts; G, _ = s.sur(nom, pts); d0 = G[:, ki].reshape(A.shape); d = ndimage.map_coordinates(d0, [Y / q4, X / q4], order=1); P = np.zeros((w * h, 3)); P[:, {'cote': 2, 'dessus': 2, 'avant': 0, 'arriere': 0}[nom]] = a.ravel(); P[:, {'cote': 1, 'dessus': 0, 'avant': 1, 'arriere': 1}[nom]] = b.ravel(); P[:, ki] = d.ravel()
            for _ in range(4): f = s.F(P); D = np.zeros(3); D[ki] = 0.002; g = (s.F(P + D) - s.F(P - D)) / 0.004; P[:, ki] -= np.clip(f / np.where(np.abs(g) < 0.15, 0.15 * np.sign(g + 1e-9), g), -0.02, 0.02)
            ok = np.abs(s.F(P)) < 0.004; N = unitaire(gradient(s.F, P)); demi = np.zeros((h, w), bool); demi[::2, ::2] = True; dm = ok & demi.ravel(); ao = np.full(len(P), np.nan); ao[dm] = occulter(scene, P[dm] + N[dm] * 0.001, N[dm], 64, 1.6, 0.0, 0.006); ao = ao.reshape(h, w); trou = np.isnan(ao); idx = ndimage.distance_transform_edt(trou, return_distances=False, return_indices=True) if trou.any() and not trou.all() else None; ao = ao[tuple(idx)] if idx is not None else np.nan_to_num(ao, nan=1.0); ao = ndimage.gaussian_filter(ao, 1.0)
            jo = np.zeros(len(P))
            if jt is not None: dj, i = jt.query(P, distance_upper_bound=0.05); m = np.isfinite(dj); lar = 1.25 / e; jo[m] = np.exp(-(dj[m] / lar) ** 2) * jf[i[m]]; creux = np.zeros(len(P)); creux[m] = np.exp(-(dj[m] / 0.012) ** 2) * jf[i[m]] * 0.30; ao = ao * (1 - creux.reshape(h, w))
            dit('carte', nom); sal = s.salissure(P, N).reshape(h, w); br = ndimage.gaussian_filter(rng.standard_normal((h, w)), 14) * 26 + ndimage.gaussian_filter(rng.standard_normal((h, w)), 2.0) * 1.2; sal = np.clip(sal * (1 + 0.16 * br) + 0.35 * jo.reshape(h, w) * sal, 0, 1)
            z = im[v0:v0 + h, u0:u0 + w]; z[..., 0] = ao; z[..., 1] = sal; z[..., 3] = np.clip(jo, 0, 1).reshape(h, w); z[..., 2] = np.clip(s.inscription(nom, P, N), 0, 1).reshape(h, w); s.pts[nom] = P.reshape(h, w, 3)
        u0, v0, e, a0, b0, w, h = s.atlas['feu']; A, B = np.meshgrid(a0 + (np.arange(w * 3) + 0.5) / 3 / e, b0 + (h - (np.arange(h * 3) + 0.5) / 3) / e); im[v0:v0 + h, u0:u0 + w, :3] = np.asarray(s.motif_feu(A.ravel(), B.ravel())).reshape(h * 3, w * 3, 3).reshape(h, 3, w, 3, 3).mean((1, 3)); im[v0:v0 + h, u0:u0 + w, 3] = 0
        dit('peau : projections'); rgb = (np.clip(im[..., :3], 0, 1) * 255 + 0.5).astype(np.uint8); s.details(rgb); al = (255 - 128 * np.clip(im[..., 3], 0, 1) + 0.5).astype(np.uint8); out = Image.fromarray(np.dstack([rgb, al]), 'RGBA'); out.save(chemin, 'WEBP', quality=88, alpha_quality=100, method=6, exact=True); dit('peau', os.path.getsize(chemin) // 1024, 'Ko'); s.image = np.asarray(out)

    def salissure(s, P, N):
        """la poussière se pose en bas, derrière les roues, sur le hayon et dans les creux"""
        y, z = P[:, 1], P[:, 2]; r = marche(0.95, 0.12, y) * 0.75; ra, rr = s.rayon_arche(y, z)
        for r0, R, zc in ((ra, s.Rarche[0], s.ZA), (rr, s.Rarche[1], s.ZR)): d = np.maximum(r0 - R, 0); r = np.maximum(r, np.exp(-d / 0.10) * 0.8 * marche(-0.15, 0.10, z - zc) * marche(0.95, 0.45, y) + np.exp(-d / 0.035) * 0.45)
        r = np.maximum(r, marche(s.z1 - 0.45, s.z1 - 0.05, z) * marche(1.25, 0.35, y) * 0.80); return np.clip(r + 0.16 * np.clip(N[:, 1], 0, 1), 0.05, 1)

    def inscription(s, carte, P, N): return np.zeros(len(P))

    def details(s, rgb):
        """plaque et insigne, dans la place libre de l'atlas"""
        x, y, x1, y1 = s.libre; w = min(x1 - x, 330); w -= w % 2; h = int(w * 110 / 520); k = 4; p = Image.new('RGB', (w * k, h * k), (236, 236, 232)); d = ImageDraw.Draw(p); b = int(w * k * 0.075); d.rounded_rectangle((2, 2, w * k - 3, h * k - 3), h * k * 0.10, outline=(30, 30, 32), width=k * 2); d.rectangle((k * 3, k * 3, b, h * k - k * 3), fill=(28, 62, 128)); d.rectangle((w * k - b, k * 3, w * k - k * 3, h * k - k * 3), fill=(28, 62, 128)); f = police(int(h * k * 0.70), 'Bold'); d.text((w * k / 2, h * k * 0.50), s.plaque, font=f, fill=(16, 16, 18), anchor='mm')
        rgb[y:y + h, x:x + w] = np.asarray(p.resize((w, h), Image.LANCZOS)); s.r_plaque = (x, y, w, h); c = min(96, y1 - y - h - 8); ins = Image.new('RGB', (c * k, c * k), (200, 200, 204)); d = ImageDraw.Draw(ins); d.ellipse((0, 0, c * k - 1, c * k - 1), fill=(214, 215, 218)); d.ellipse((c * k * 0.09, c * k * 0.09, c * k * 0.91, c * k * 0.91), fill=(14, 26, 44)); d.text((c * k / 2, c * k * 0.49), 'G', font=police(int(c * k * 0.66), 'Bold'), fill=(222, 223, 226), anchor='mm'); rgb[y + h + 6:y + h + 6 + c, x:x + c] = np.asarray(ins.resize((c, c), Image.LANCZOS)); s.r_insigne = (x, y + h + 6, c, c); s.libre2 = (x + c + 6, y + h + 6, x1, y1); a, b, a1, b1 = s.boite_feu; e = min((x1 - x - c - 6) / (a1 - a), (y1 - y - h - 6) / (b1 - b), 900.0); s.atlas['feu'] = (x + c + 6, y + h + 6, e, a, b, int((a1 - a) * e), int((b1 - b) * e))

    def pose(s, rect, m, l, mat, nom, bombe=0.0, rond=False):
        """rectangle (ou disque) plaqué sur la carrosserie, dessiné par une zone de l'atlas"""
        x, y, w, h = rect; H = l * h / w; f = lambda u, v: ((x + 0.5 + (w - 1) * u) / TAILLE, (y + 0.5 + (h - 1) * (1 - v)) / TAILLE)
        if rond:
            t = np.linspace(0, 2 * np.pi, 20, endpoint=False); R = np.array([(0, 0.0)] + [(0.90, a) for a in t] + [(1.0, a) for a in t]); u, v = R[:, 0] * np.cos(R[:, 1]), R[:, 0] * np.sin(R[:, 1]); V = np.stack([u * l / 2, v * l / 2, np.where(R[:, 0] > 0.95, -0.004, 0.003)], 1); n = 20; T = [[0, 1 + i, 1 + (i + 1) % n] for i in range(n)] + [q for i in range(n) for q in ([1 + i, 1 + n + i, 1 + n + (i + 1) % n], [1 + i, 1 + n + (i + 1) % n, 1 + (i + 1) % n])]; q = Lot(nom, V, normales(V, np.array(T)), T, mat, uv=np.array([f(0.5 + a / 2, 0.5 + b / 2) for a, b in zip(u, v)]), miroir=False); return q.bouge(m)
        u = np.linspace(0, 1, 5 if bombe else 2); G = np.stack([np.stack([(u - 0.5) * l, np.full(len(u), (v - 0.5) * H), -bombe * (2 * u - 1) ** 2], 1) for v in (0, 1)]); q = nappe(G, mat, nom, miroir=False); q.uv = np.array([f(a, b) for b in (0, 1) for a in u]); 
        if q.N[:, 2].mean() < 0: q.T = q.T[:, ::-1]; q.N = -q.N
        return q.bouge(m)

    # ---------------- sortie
    def tous(s, lots):
        t, l = [], []
        for q in lots: a, b, c = q.coins(); t.append(a); l.append(c)
        return np.concatenate(t), np.concatenate(l)

    def ecrire(s, niveaux, meta, dossier=DST, nom=None):
        """niveaux : [lots du plus fin au plus simple] ; la moitié gauche est recopiée au chargement"""
        neutre = None; tab = {k: [] for k in ('pos', 'nor', 'uv', 'mat', 'ao', 'pie')}; idx = []; info = []; vb = 0; ib = 0; tri = 0; x, y, w, h = 0, 0, 0, 0
        for lots in niveaux:
            sc, lab = s.tous(lots); sc = sc[(lab < 32)]; niv = {'v0': vb, 'i0': ib}; compte = 0; parties = ([q for q in lots if q.miroir], [q for q in lots if not q.miroir]); nbv = []; nbi = []; base = 0
            for groupe in parties:
                ps = {k: [] for k in tab}; ii = []
                for q in groupe:
                    if not len(q.T): continue
                    # un sommet par matière
                    cle = q.T.ravel() * 64 + np.repeat(q.L, 3); u, i = np.unique(cle, return_inverse=True); vi, mt = u // 64, u % 64; P, N = q.V[vi], q.N[vi]; ao = occulter(sc, P + N * 0.002, N, 128, 1.6, 0.0, 0.008); T = i.reshape(-1, 3)
                    ps['pos'].append(P); ps['nor'].append(N); ps['uv'].append(np.zeros((len(P), 2)) if q.uv is None else q.uv[vi]); ps['mat'].append(mt); ps['ao'].append(ao); pc = q.piece + 'D' if q.piece[:4] in ('roue', 'moye') else q.piece; ps['pie'].append(np.full(len(P), PIECES.index(pc))); ii.append(T + base); base += len(P); compte += len(T) * (2 if q.miroir else 1)
                n = sum(len(a) for a in ps['pos']); nbv.append(n)
                if n:
                    o = ordre_cache(np.concatenate(ii) - (base - n), n); T, perm = o
                    for k in tab: tab[k].append(np.concatenate(ps[k])[perm])
                    idx.append((T + base - n).ravel()); nbi.append(len(T) * 3)
                else: nbi.append(0)
            niv.update(vm=nbv[0], vs=nbv[1], im=nbi[0], is_=nbi[1], triangles=compte); niv['is'] = niv.pop('is_'); info.append(niv); vb += sum(nbv); ib += sum(nbi); assert base < 65536 // 2, base
        t = {k: np.concatenate(v) for k, v in tab.items() if v}; n = unitaire(t['nor']); a = np.abs(n).sum(1)[:, None]; o = n[:, :2] / a; o = np.where(n[:, 2:3] < 0, (1 - np.abs(o[:, ::-1])) * np.where(o >= 0, 1, -1), o); nom = nom or s.id; os.makedirs(dossier, exist_ok=True); f = os.path.join(dossier, nom + '.bin')
        # composantes rangées à plat : tous les x, puis tous les y…
        nv = len(o); sec = [('pos', 'i16', np.clip(np.round(t['pos'] * 8192), -32767, 32767).astype(int).T, nv), ('nor', 'i16', np.round(o * 4095).astype(int).T, nv), ('uv', 'u16', np.clip(np.round(t['uv'] * 8191), 0, 8191).astype(int).T, nv), ('mat', 'u8', t['mat'].astype(int), nv), ('ao', 'u8', np.clip(np.round(t['ao'] * 255), 0, 255).astype(int), nv), ('pie', 'u8', t['pie'].astype(int), nv), ('idx', 'u16', np.concatenate(idx).astype(int), ib)]
        meta = dict(meta, id=nom, echelle=1 / 8192, sommets=nv, pieces=PIECES, niveaux=info); ecrire_ggp1(f, meta, sec); dit(nom + '.bin', os.path.getsize(f) // 1024, 'Ko', [k['triangles'] for k in info]); return f

    # ---------------- aperçu
    def apercu(s, fichier, vues=None, L=960, H=540, spp=3, lots=None, couleurs=None):
        t, n, l = [], [], []
        for q in (lots or s.lots): a, b, c = q.coins(); t.append(a); n.append(b); l.append(c)
        v = Vue(np.concatenate(t), np.concatenate(n), np.concatenate(l), dict(APERCU, **(couleurs or {}))); k = s.l / 3.6; ims = []
        for w in (vues or ['34av', '34ar', 'profil', 'face', 'arriere', 'bandes']):
            o = {'34av': ((-3.5 * k, 1.25, -4.9 * k), (0.02, 0.58, -0.12), 28, 0), '34ar': ((3.6 * k, 1.55, 4.8 * k), (0, 0.60, 0.05), 28, 0), 'profil': ((-14 * k, 1.05, 0), (0, 0.70, 0), 16.5, 0), 'face': ((0.01, 0.95, -11 * k), (0.01, 0.68, 0), 13, 0), 'arriere': ((0.01, 1.05, 11 * k), (0.01, 0.68, 0), 13, 0),
                 'bandes': ((-3.5 * k, 1.25, -4.9 * k), (0.02, 0.58, -0.12), 28, 1), 'bandes2': ((3.6 * k, 1.55, 4.8 * k), (0, 0.60, 0.05), 28, 1), 'dessus': ((-2.0 * k, 5.2, -4.2 * k), (0, 0.6, 0), 28, 0), 'phare': ((-1.7 * k, 0.95, -3.0 * k), (-0.42, 0.62, s.z0 + 0.15), 20, 0), 'feu': ((1.7 * k, 1.05, 3.0 * k), (0.42, 0.72, s.z1 - 0.15), 20, 0), 'roue': ((-2.6, 0.55, s.ZA - 0.9), (-0.7, 0.32, s.ZA), 20, 0), 'rase': ((-2.4 * k, 0.55, -4.6 * k), (0, 0.58, 0), 30, 0), 'poursuite': ((0.6, 1.9, 6.2 * k), (0, 0.8, 0), 34, 0)}[w] if isinstance(w, str) else w
            S = (-0.55, 0.52, -0.65) if o[0][2] <= 0 else (-0.15, 0.60, 0.75); ims.append(v.rendre(o[0], o[1], o[2], L, H, spp, soleil=S if len(o) < 5 else o[4], decor=o[3]))
        c = 2 if len(ims) > 1 else 1; ims += [np.zeros_like(ims[0])] * (-len(ims) % c); im = np.concatenate([np.concatenate(ims[i:i + c], 1) for i in range(0, len(ims), c)]); Image.fromarray(im).save(fichier); dit('aperçu', fichier)


def ordre_cache(T, n, cache=24):
    """range les triangles pour le cache de sommets (tri glouton de Forsyth simplifié : voisins d'abord), puis les sommets dans l'ordre d'usage"""
    T = np.asarray(T); vt = [[] for _ in range(n)]
    for i, t in enumerate(T.tolist()):
        for v in t: vt[v].append(i)
    fait = np.zeros(len(T), bool); out = []; pile = []; k = 0; Tl = T.tolist()
    while len(out) < len(T):
        while k < len(T) and fait[k]: k += 1
        if k >= len(T): break
        pile = [k]
        while pile:
            i = pile.pop(0) if len(pile) > 64 else pile.pop()
            if fait[i]: continue
            fait[i] = True; out.append(i)
            for v in Tl[i]:
                for j in vt[v]:
                    if not fait[j]: pile.append(j)
    T = T[out]; vu = np.full(n, -1); perm = []
    for v in T.ravel().tolist():
        if vu[v] < 0: vu[v] = len(perm); perm.append(v)
    return vu[T], np.array(perm)


def ecrire_ggp1(f, meta, sections):
    """paquet GGP1 : en-tête, puis sections en différences, octets séparés, compressées"""
    corps, tete = b'', []
    for nom, typ, a, pas in sections:
        a = np.asarray(a, np.int64).reshape(-1, pas); d = a.copy(); d[:, 1:] -= a[:, :-1]; d[1:, 0] -= a[:-1, 0]; d = d.ravel()
        brut = (d & 255).astype(np.uint8).tobytes() if typ == 'u8' else (d & 255).astype(np.uint8).tobytes() + ((d >> 8) & 255).astype(np.uint8).tobytes(); z = zlib.compress(brut, 9); tete.append({'nom': nom, 'type': typ, 'n': int(a.size), 'pas': pas, 'debut': len(corps), 'taille': len(z)}); corps += z
    h = json.dumps({'meta': meta, 'sections': tete}, ensure_ascii=False, separators=(',', ':')).encode('utf8')
    with open(f, 'wb') as q: q.write(b'GGP1' + struct.pack('<I', len(h)) + h + corps)
