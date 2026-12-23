"""
Poste « ligne » : Comète (2 moteurs) et Zénith (4 moteurs). Poste original, dessiné par programme.

    POSTE=…/ck-travail MATIERES=…/ck-matieres/src python ligne.py geo | atlas | cuire jour|nuit|sonde | rendre [vue…] | paquet

Zones : coque (vitrages, montants, plafond, cloison), casquette, planche de bord, bandeau du pilote automatique, pylône, plafonnier, consoles
latérales, sièges, volants, palonniers, accessoires.
"""
import sys
from commun import *

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
OEIL = (-0.53, 0.025, -0.02)
matieres_communes()
matiere('garniture', (158, 158, 153), 'Plastic012A', 0.26, 0.25, (0.70, 0.2), 0.00025, usure=((170, 170, 165), 0.3), sale=0.35)
matiere('sol', (52, 55, 60), 'Carpet012', 0.26, 1.0, (0.97, 0.1), 0.0020, sale=0.6)
matiere('siege', (50, 56, 66), 'Fabric030', 0.10, 1.1, (0.93, 0.12), 0.0006, sale=0.35)
matiere('coquesiege', (92, 95, 98), 'Plastic012A', 0.2, 0.25, (0.52, 0.2), 0.0001, usure=((150, 150, 150), 0.6))
P = Poste('ligne', dens=800, larg_lum=1536, haut_lum=1536)
pieces_communes(P)


# ===================================================================== 1. coque et vitrages
def plan3(a, b, c): n = _nn(np.cross(np.subtract(b, a), np.subtract(c, a))); return n, n @ np.asarray(a, float)
def _nn(v): v = np.asarray(v, float); return v / np.linalg.norm(v)


def coin(n, d, x=None, y=None, z=None):
    """point du plan n·p = d dont deux coordonnées sont données"""
    q = [x, y, z]; k = q.index(None); q[k] = 0; q[k] = (d - n @ np.array(q, float)) / n[k]; return np.array(q)


def vitrages():
    F = [(-0.048, -0.300, -1.260), (-0.048, 0.365, -0.715), (-0.866, -0.237, -0.920)]; n, d = plan3(*F); F1 = [F[2], F[0], F[1], coin(n, d, x=-0.704, y=0.352)]
    S = [(-0.945, -0.225, -0.835), (-1.112, -0.200, -0.200), (-0.790, 0.330, -0.440)]; n, d = plan3(*S); S1 = [S[1], S[0], S[2], coin(n, d, y=0.325, z=-0.085)]
    A = [(-1.128, -0.192, -0.060), (-1.150, -0.175, 0.420), (-0.915, 0.318, 0.045)]; n, d = plan3(*A); A1 = [A[1], A[0], A[2], coin(n, d, y=0.300, z=0.355)]
    return [np.array(q, float) for q in (F1, S1, A1)]


VIT = vitrages()          # gauche : face, côté, arrière ; coins : bas-loin de l’axe/arrière, bas-avant, haut-avant, haut-arrière
SEUIL = [np.array(q) for q in ((0, -0.352, -1.232), (-0.905, -0.275, -0.868), (-1.120, -0.243, -0.128), (-1.140, -0.225, 0.500))]      # points sous les vitres
LINTEAU = [np.array(q) for q in ((0, 0.412, -0.622), (-0.735, 0.392, -0.452), (-0.880, 0.372, -0.018), (-0.905, 0.350, 0.430))]     # points au-dessus


def coque():
    M = Maille(); M.sym = True; noms = 'FSA'; cp = 4
    for s in (1, -1):
        for k, W in enumerate(VIT):
            n = _nn(np.cross(W[1] - W[0], W[2] - W[0])); n = n if n @ W.mean(0) < 0 else -n                   # vers l’intérieur
            # repère du plan : x de l’arrière vers l’avant, y vers le haut
            x = _nn(W[1] - W[0]); r = repere(W.mean(0), x, np.cross(n, x)); inv = np.linalg.inv(r); q = app(inv, W)[:, :2]; aire = 0.5 * np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1])
            q = q if aire > 0 else q[::-1]; Wi = W if aire > 0 else W[::-1]
            ext = [SEUIL[k + 1], SEUIL[k], LINTEAU[k], LINTEAU[k + 1]]; ext = ext if aire > 0 else ext[::-1]
            c0 = arrondir(q, (0.055, 0.050, 0.050, 0.055) if k else (0.060, 0.050, 0.050, 0.060), cp); N = len(c0)
            out = []
            for i in range(4):
                a, o, b = ext[i - 1], ext[i], ext[(i + 1) % 4]
                for t in (-0.15, -0.055, 0, 0.055, 0.15): out.append(o + ((a - o) * -t if t < 0 else (b - o) * t))
            out = np.array(out); f = lambda dd, z: app(r, np.column_stack([decale(c0, -dd), np.full(N, z)]))
            bo = [f(0, 0.001), f(0.002, 0.0065), f(0.008, 0.0065), f(0.0105, 0.0025), f(0.0270, 0.0030), f(0.0275, 0.0125), f(0.0325, 0.0190)]
            u = bo[-1]; m1 = u + (out - u) * 0.45 + n * np.minimum(np.linalg.norm(out - u, axis=1), 0.06)[:, None] * 0.10; bo += [m1, out]
            if s < 0: bo = [b * (-1, 1, 1) for b in bo]
            bo = bo if s > 0 else [b[::-1] for b in bo]; rp = r if s > 0 else MIROIR @ r
            M.anneaux(bo, 'habillage2', 'bbbpbbpp', repere_plan=rp, mats=['joint', 'joint', 'joint', 'alu', 'habillage2', 'habillage2', 'habillage2', 'habillage2'], use=[0, 0.4, 0, 0.35, 0.5, 0.5, 0, 0], lum=0.75, dens=0.62)
    return M


def montants():
    """vis des cadres de vitre, poignées et consigne sur les montants avant"""
    for s in (1, -1):
        for k, W in enumerate(VIT):
            n = _nn(np.cross(W[1] - W[0], W[2] - W[0])); n = n if n @ W.mean(0) < 0 else -n; x = _nn(W[1] - W[0]); r = repere(W.mean(0), x, np.cross(n, x)); q = app(np.linalg.inv(r), W)[:, :2]
            q = q if np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]) > 0 else q[::-1]; z = 0.0032 if r[:3, 2] @ n > 0 else -0.0032
            c = decale(arrondir(q, 0.055, 6), -0.0190); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.roll(c, -1, 0) - c, axis=1))]); N = int(L[-1] / 0.082); cc = np.vstack([c, c[:1]])
            for i in range(N):
                t = (i + 0.5) / N * L[-1]; p = np.array([np.interp(t, L, cc[:, 0]), np.interp(t, L, cc[:, 1])]); o = app(r, np.array([[p[0], p[1], z]]))[0]
                P.texte(repere(o * (s, 1, 1), _nn(np.cross((0, 1, 0), n * (s, 1, 1))), np.cross(n * (s, 1, 1), _nn(np.cross((0, 1, 0), n * (s, 1, 1))))), '§vis', 0, 0, 0.0052, (26, 27, 28), lum=0, angle=(i * 67) % 90)
        a, b = VIT[0][0] * 0.5 + VIT[1][1] * 0.5, VIT[0][3] * 0.5 + VIT[1][2] * 0.5; y = _nn(b - a); n = -(a + b) / 2; n = _nn(n - y * (n @ y)); f = lambda t, h: (a + (b - a) * t + n * h) * (s, 1, 1)
        P.pose('poignee', repere(f(0.60, 0.030), np.cross(y, n) * (s, 1, 1) * s, y * (s, 1, 1)) @ E(1, 1.30, 0.9))




P.fixe('coque', coque())
for s, g in ((1, 'G'), (-1, 'D')):
    for k, W in enumerate(VIT): P.vitre(g + 'FSA'[k], W * (s, 1, 1), 'F' if k == 0 else g)


# ===================================================================== 2. casquette, pont, bandeau
def y_levre(x):
    a = abs(x); c = 1 - np.clip((a - 0.400) / 0.085, 0, 1); c = c * c * (3 - 2 * c); lat = -0.150 - 0.055 * np.clip((a - 0.55) / 0.5, 0, 1.2) ** 2
    return lat * (1 - c) + -0.104 * c


def z_levre(x): a = abs(x); return -0.600 - 0.022 * (1 - np.clip((a - 0.36) / 0.12, 0, 1)) - 0.030 * np.clip((a - 0.72) / 0.22, 0, 1) ** 2 - 0.105 * np.clip((a - 0.855) / 0.095, 0, 1) ** 2.2


def casquette():
    M = Maille(); M.sym = True; ex = np.array([0.950, 0.938, 0.915, 0.880, 0.82, 0.74, 0.65, 0.56]); xs = np.concatenate([-ex, [-0.50, -0.475, -0.45, -0.425, -0.40], np.linspace(-0.27, 0.27, 4), [0.40, 0.425, 0.45, 0.475, 0.50], ex[::-1]])
    G = []
    for x in xs:
        a = abs(x); y, z = y_levre(x), z_levre(x); t = np.clip(a / 0.905, 0, 1); zb = -1.232 + (1.232 - 0.868) * t ** 1.25; yb = -0.345 + 0.075 * t; c = 1 - np.clip((a - 0.405) / 0.05, 0, 1)
        if a > 0.905: zb = -0.868 + 0.62 * (a - 0.905); yb = -0.270
        ep = 0.034 - 0.016 * c; pr = 0.0
        G.append([(x, yb, zb), (x, y * 0.45 + yb * 0.55 + 0.010, z * 0.5 + zb * 0.5), (x, y - 0.004, z - 0.075), (x, y, z - 0.030), (x, y - 0.0005, z - 0.014), (x, y - 0.0045, z - 0.004), (x, y - 0.0115, z), (x, y - ep + 0.009, z), (x, y - ep + 0.003, z - 0.003), (x, y - ep, z - 0.010),
                  (x, y - ep - 0.001, z - (0.028 if c > 0.5 else 0.05)), (x, y - ep - 0.004 - 0.004 * (1 - c), z - (0.032 if c > 0.5 else 0.135))])
    G = np.array(G).transpose(1, 0, 2)
    M.nappe(G, 'cuir', inverse=True, dens=0.75, lum=0.9, use=0.0); return M


def peindre_casquette(d):
    # patron : u le long de x, v depuis le pare-brise ; surpiqûres le long de la lèvre
    H = d.b[1] - d.a[1]; L = d.b[0]; v = 0
    f = _ligne_v(d); a, b = f(3), f(9)
    d.couture([(0.01, a), (L - 0.01, a)], 0.0065, (104, 98, 88)); d.couture([(0.01, b + 0.002), (L - 0.01, b + 0.002)], 0.0065, (104, 98, 88))
    for x in (0.545, 1.105, 1.63 + 0.02): d.ligne([(x, d.a[1]), (x, f(9))], 0.0012, (8, 8, 9), creux=-0.0006)
    d.ligne([(0, f(2)), (L, f(2))], 0.0010, (10, 10, 11), creux=-0.0005)


def _ligne_v(d):
    G = GCAS; dv = np.linalg.norm(np.diff(G, axis=0), axis=2).mean(1); v = np.concatenate([[0], np.cumsum(dv)]); return lambda k: v[k]


MC = casquette(); GCAS = np.array(MC.v).reshape(12, -1, 3)
P.fixe('casquette', MC, peinture=peindre_casquette)

# bandeau : façade du pilote automatique et des réglages d’écrans
for s, g in ((1, 'D'), (-1, 'G')):          # joue entre le bandeau et la planche : ferme le jour sous la casquette
    M = Maille(); xs = np.linspace(0.405, 0.515, 7) * s; M.nappe([[(x, y_levre(x) - 0.012, -0.646) for x in xs], [(x, -0.206, -0.640) for x in xs], [(x, -0.206, -0.700) for x in xs]], 'noirmat', inverse=s > 0, dens=0.5, lum=0.6); P.fixe('joue_ban' + g, M)
BAN = repere((0, -0.1500, -0.6200), X, (0, 1, -0.10))
M = Maille(); M.boite((0, -0.002, -0.058), (0.826, 0.064, 0.112), 'panneau2', 0.003, dens=0.35, lum=0.5); P.fixe('bandeau_corps', M, BAN)


def facade(nom, l, h, x, y, rep, peint=None, mat='panneau', z=0.0, r=0.0018, ep=0.0032, fix=True, dens=1.0, lum=1.15):
    M = Maille(); M.plaque(contour(l, h, r, 2), ep, mat, 0.0007, dens=dens, lum=lum); m = rep @ T(x, y, z)

    def f(d):
        if fix:
            for a in ((-1, -1), (1, -1), (1, 1), (-1, 1)): d.quart(a[0] * (l / 2 - 0.0075), a[1] * (h / 2 - 0.0075), min(0.0040, h * 0.075))
        if peint: peint(d)
    P.fixe(nom, M, m, f); return m @ T(0, 0, ep)


def afficheur(P, m, nom, x, y, l, h, bord=0.0026):
    """petit écran encastré dans un cadre noir"""
    q = m @ T(x, y, 0); k = 'cadre_%s' % nom
    M = Maille(); M.cadre(contour(l + 2 * bord, h + 2 * bord, 0.0014, 1), contour(l, h, 0.0006, 1), 0.0022, 0.0020, 'noir', 0.0005, biseau=0.0009, dens=0.8); P.moule(k, M); P.pose(k, q); P.ecran(nom, q, l, h, z=0.0004)


def bandeau():
    pa = facade('fac_pa', 0.420, 0.056, 0, 0, BAN, lambda d: [d.rainure([(x, -0.026), (x, 0.026)]) for x in (-0.105, 0.0, 0.105)], 'panneau2')
    yf, ym = 0.0125, -0.0120
    for nom, x, l, t in (('pa_vit', -0.157, 0.046, 'VITESSE'), ('pa_cap', -0.052, 0.040, 'CAP'), ('pa_vz', 0.052, 0.050, 'V. VERT.'), ('pa_alt', 0.157, 0.054, 'ALTITUDE')):
        afficheur(P, pa, nom, x, yf, l, 0.0165); P.texte(pa, t, x, yf + 0.0131, 0.0033, gras=700)
    for nom, x, cle in (('pa_vit', -0.170, 'pa.vitesse'), ('pa_cap', -0.065, 'pa.cap'), ('pa_vz', 0.039, 'pa.vz'), ('pa_alt', 0.144, 'pa.altitude')): molette(P, pa, 'mol.' + nom, x, ym, 'molette', cle, 3)
    for nom, x, l, cle in (('pa.man', -0.138, 'A/MAN', 'pa.manette'), ('pa.route', -0.033, 'ROUTE', 'pa.route'), ('pa.app', 0.071, 'APP', 'pa.approche'), ('pa.tenue', 0.176, 'TENIR', 'pa.tenue')):
        poussoir(P, pa, nom, x, ym - 0.001, l, '— —', cle, ch=(130, 255, 150), t=0.0030)
    for s, g in ((-1, 'G'), (1, 'D')):
        e = facade('fac_ecr' + g, 0.150, 0.056, s * 0.2865, 0, BAN, None, 'panneau2')
        molette(P, e, 'baro' + g, -s * 0.054, -0.006, 'molette', 'baro', 3); P.texte(e, 'BARO', -s * 0.054, 0.0168, 0.0032)
        selecteur(P, e, 'mode' + g, -s * 0.012, -0.007, ['ROSE', 'ARC', 'PLAN'], 'ecran.mode', True, 1, 38, 0.0140, 0.0023); selecteur(P, e, 'portee' + g, s * 0.036, -0.007, ['10', '20', '40', '80'], 'ecran.portee', True, 2, 36, 0.0140, 0.0023)
        for k, t in enumerate(('MÉTÉO', 'RELIEF')): P.pose('touche_plate', e @ T(s * (0.062), 0.017 - k * 0.030, 0), P.piece('ecr.%s%s' % (t[:3].lower(), g), 'trans', e, (0, 0, -1), a=0.0012, cle='ecran.' + ('meteo' if k == 0 else 'relief'), pos=0)); P.texte(e, t, s * 0.062, 0.017 - k * 0.030, 0.0021, z=0.0034)
        # alarme et alerte, face au pilote
        a = facade('fac_al' + g, 0.036, 0.056, s * 0.3835, 0, BAN, None, 'noir', fix=False)
        for k, (n, l, c) in enumerate((('alarme', 'ALARME', (255, 40, 25)), ('alerte', 'ALERTE', (255, 170, 30)))):
            q = a @ T(0, 0.0125 - 0.0250 * k, 0) @ E(1.42, 1.12, 1); P.pose('poussoir_cadre', q); pi = P.piece(n + g, 'trans', a, (0, 0, -1), a=0.0014, cle='alarme.acquit', pos=0); P.pose('poussoir', q, pi)
            P.pose('lentille', a @ T(0, 0.0125 - 0.0250 * k, 0.0050) @ E(1.42, 2.4, 0.3), P.piece(n + g + '.feu', 'voyant', coul=[round(v / 255, 3) for v in c])); P.texte(a, l, 0, 0.0125 - 0.0250 * k, 0.0034, (12, 8, 6), z=0.0056, gras=800, lum=0.0)


bandeau()

# ===================================================================== 3. planche de bord
PLA = repere((0, -0.345, -0.715), X, (0, math.cos(rad(16)), -math.sin(rad(16))))
LE, HE = 0.245, 0.196                                  # grands écrans
M = Maille(); M.boite((0, -0.012, -0.030), (1.70, 0.330, 0.060), 'panneau2', 0.004, dens=0.30, lum=0.45); P.fixe('planche_fond', M, PLA)


def grand_ecran(nom, m, l=LE, h=HE, b=0.0135):
    k = 'cadre_%dx%d' % (round(l * 1000), round(h * 1000))
    if k not in P.moules:
        M = Maille(); M.cadre(contour(l + 2 * b, h + 2 * b, 0.0085, 3), contour(l, h, 0.0030, 3), 0.0125, 0.0055, 'noir', 0.0016, biseau=0.0042, dens=0.95, lum=1.2, mat2='noirmat')

        def f(d):
            for x in (-0.5, 0.5):
                for y in (-0.5, 0.5): d.vis(x * (l + b * 1.05), y * (h + b * 1.05), 0.0019, 'fente')
            d.rond(l / 2 - 0.012, -h / 2 - b * 0.55, 0.0021, (44, 46, 50), rug=0.15); d.rond(-l / 2 + 0.010, -h / 2 - b * 0.55, 0.0013, (12, 12, 14), rug=0.1)
        P.moule(k, M, f)
    P.inst.append({'moule': k, 'm': m, 'piece': -1, 'teinte': 1.0, 'carte': True}); P.ecran(nom, m, l, h, z=0.0070)


def planche():
    for s, g in ((-1, 'G'), (1, 'D')):
        e = facade('fac_ec' + g, 0.578, 0.236, s * 0.530, 0.008, PLA, None, 'panneau', fix=False, dens=0.8)
        for nom, x in (('pfd', s * 0.135), ('nd', -s * 0.137)): grand_ecran(nom, e @ T(x, 0, 0)); 
        for x in (-0.2835, 0.2835):
            for y in (-0.108, 0.0, 0.108): P.pose('fixation', e @ T(x, y, 0))
        # bas de planche : éclairage et réglages
        b = facade('fac_bas' + g, 0.578, 0.044, s * 0.530, -0.136, PLA, lambda d: [d.rainure([(x, -0.021), (x, 0.021)]) for x in (-0.150, 0.150)], 'panneau')
        for k, (t, c) in enumerate((('TABLEAU', 'lum.tableau'), ('PLAFOND', 'lum.plafond'), ('ÉCRANS', 'lum.ecrans'))): molette(P, b, 'rh%d%s' % (k, g), -0.250 + k * 0.036, -0.003, 'rheostat', c, pos=0.6); P.texte(b, t, -0.250 + k * 0.036, 0.0145, 0.0024)
        for k, t in enumerate(('CHAUFFAGE|VITRE', 'DÉSEMBUAGE', 'PRISE|STATIQUE', 'SOUFFLAGE')): x = -0.112 + k * 0.034; bascule(P, b, 'bas%d%s' % (k, g), x, -0.006, etat=1 if k in (0, 3) else 0); P.texte(b, t.split('|')[0], x, 0.0160, 0.0021); (P.texte(b, t.split('|')[1], x, 0.0126, 0.0021) if '|' in t else None)
        selecteur(P, b, 'cmd_essuie' + g, 0.070, -0.004, ['ARRÊT', 'LENT', 'RAPIDE'], 'essuie-glace', False, 0, 40, 0.0165, 0.0021); selecteur(P, b, 'source' + g, 0.118, -0.004, ['1', 'AUTO', '2'], 'source', False, 1, 40, 0.0165, 0.0021); P.texte(b, 'ESSUIE-GLACE', 0.070, -0.0185, 0.0021); P.texte(b, 'SOURCE', 0.118, -0.0185, 0.0021)
        for k, t in enumerate(('PAS DE SORTIE', 'CONFIG', 'PORTES')): P.pose('voyant', b @ T(0.176 + k * 0.032, 0.004, 0) @ E(1.45, 1, 1), P.piece('voy%d%s' % (k, g), 'voyant', coul=(1, 0.65, 0.12))); P.texte(b, t, 0.176 + k * 0.032, -0.008, 0.0019)
    # colonne centrale
    c = facade('fac_centre', 0.236, 0.236, 0, 0.008, PLA, None, 'panneau', fix=False, dens=0.8); grand_ecran('moteurs', c, 0.205, HE)
    # entre l’écran de navigation gauche et le centre : instruments de secours
    g = facade('fac_sec', 0.1185, 0.236, -0.1785 + 0.0005, 0.008, PLA, lambda d: [d.rainure([(-0.058, y), (0.058, y)]) for y in (0.026, -0.060)], 'panneau', dens=1.0)
    afficheur(P, g, 'secours', 0, 0.071, 0.070, 0.070, 0.0085); P.texte(g, 'SECOURS', 0, 0.0218, 0.0024)
    afficheur(P, g, 'chrono', -0.018, -0.012, 0.052, 0.030, 0.005); P.texte(g, 'CHRONO', -0.018, 0.0120, 0.0024)
    for k, t in enumerate(('DÉP', 'ZÉRO')): P.pose('bouton_rond', g @ T(0.032, 0.000 - k * 0.026, 0), P.piece('chrono%d' % k, 'trans', g, (0, 0, -1), a=0.0015, cle='chrono', pos=0)); P.texte(g, t, 0.032, 0.0085 - k * 0.026, 0.0022)
    selecteur(P, g, 'cal', 0.0, -0.092, ['STD', 'hPa', 'pouces'], 'baro.unite', True, 1, 45, 0.0150, 0.0023)
    # à droite du centre : train, autofrein
    t = facade('fac_train', 0.1185, 0.236, 0.1785 - 0.0005, 0.008, PLA, lambda d: (d.rainure([(-0.058, -0.040), (0.058, -0.040)]), d.rect(0.0165, 0.010, 0.0365, 0.098, (7, 7, 8), 0.004, creux=-0.0006, rug=0.9)), 'panneau', dens=1.0)
    return g, t


SEC, TRA = planche()


def levier_train():
    M = Maille(); M.tube([(0, 0, -0.004), (0, 0, 0.030), (0, 0, 0.046)], 0.0042, 0.0042, 8, 'chrome', (1, 0, 0), False, dens=0.8)
    # petite roue au bout du levier : on sait au toucher ce que l’on tient
    W = Maille(); W.tour([(0.0065, -0.0075), (0.0125, -0.0085), (0.0165, -0.0060), (0.0178, 0), (0.0165, 0.0060), (0.0125, 0.0085), (0.0065, 0.0075)], 18, 'ivoire', fond=True, use=[0.2, 0.5, 0.7, 0.7, 0.5, 0.2]); M.ajoute(W, T(0, 0, 0.055) @ R(Y, 90)); P.moule('levier_train', M)
    q = TRA @ T(0.0265, 0.054, 0); P.pose('levier_train', q, P.piece('train', 'rot', q, (1, 0, 0), (0, 0, -0.030), -30, 30, 'train', ['RENTRÉ', 'SORTI'], pos=1))
    P.texte(TRA, 'TRAIN', 0.0265, 0.1085, 0.0034, gras=700); P.texte(TRA, 'RENTRÉ', 0.0265, 0.1025, 0.0021); P.texte(TRA, 'SORTI', 0.0265, 0.0040, 0.0021)
    for k, (x, y) in enumerate(((-0.022, 0.080), (-0.036, 0.062), (-0.008, 0.062))): P.pose('voyant', TRA @ T(x, y, 0) @ E(0.62, 1.25, 1), P.piece('train.feu%d' % k, 'voyant', coul=(0.15, 1, 0.3)))
    P.texte(TRA, 'AV', -0.022, 0.0905, 0.0021); P.texte(TRA, 'G', -0.036, 0.0515, 0.0021); P.texte(TRA, 'D', -0.008, 0.0515, 0.0021); P.pose('voyant', TRA @ T(-0.022, 0.034, 0) @ E(1.9, 1.05, 1), P.piece('train.mouvement', 'voyant', coul=(1, 0.2, 0.08))); P.texte(TRA, 'MOUVEMENT', -0.022, 0.034, 0.0024, (20, 10, 8), z=0.0040, lum=0)
    P.texte(TRA, 'VMAX TRAIN 470 KM/H', -0.022, 0.0165, 0.0021, coul=(200, 202, 204)); P.trait(TRA, [(-0.052, 0.012), (0.008, 0.012)], 0.0004)
    selecteur(P, TRA, 'autofrein', 0.0, -0.083, ['ARR', '1', '2', '3'], 'autofrein', False, 0, 40, 0.0165, 0.0024); P.texte(TRA, 'FREINAGE AUTO', 0.0, -0.1055, 0.0026)


levier_train()


# ===================================================================== 4. pylône central
def seg(a, b, x=X):
    """repère d’une surface tendue entre deux points (y, z) du plan de symétrie : origine au milieu, y local de a vers b"""
    a, b = np.array([0, *a], float), np.array([0, *b], float); return repere((a + b) / 2, x, b - a), float(np.linalg.norm(b - a))


P0, P1, P2, P3 = (-0.497, -0.655), (-0.650, -0.430), (-0.664, -0.075), (-0.676, 0.440)
PEN, LPEN = seg(P1, P0); PDE, LPDE = seg(P3, P2); PQU, LPQU = seg(P2, P1)


def pylone():
    # corps : flancs et contremarches
    M = Maille(); M.sym = True
    for s in (-1, 1):
        G = [[(s * a, y, z), (s * (a + 0.010), y - 0.012, z), (s * (a + 0.010), y - 0.20, z), (s * (a - 0.004), -1.10, z), (s * (a + 0.012), -1.22, z)] for a, y, z in ((0.288, -0.520, -0.690), (0.288, P0[0] - 0.012, P0[1]), (0.288, P1[0] - 0.012, P1[1] - 0.02), (0.236, P1[0] - 0.012, P1[1] + 0.03), (0.236, P2[0] - 0.012, P2[1]), (0.236, P3[0] - 0.012, P3[1]))]
        M.nappe(np.array(G).transpose(1, 0, 2), 'habillage2', inverse=s < 0, dens=0.42, lum=0.55)
    z, y = P3[1], P3[0]; M.nappe([[(x, yy, z) for x in (-0.236, 0, 0.236)] for yy in (y - 0.004, y - 0.25, -1.22)], 'habillage2', inverse=True, dens=0.42, lum=0.5)
    P.fixe('pylone_corps', M, peinture=None)
    # pan incliné : écran des systèmes entre deux claviers de gestion du vol
    e = facade('pyl_pan', 0.572, LPEN, 0, 0, PEN, None, 'panneau2', fix=False, ep=0.010, dens=0.55); grand_ecran('systemes', e @ T(0, 0.012, 0), 0.216, 0.176, 0.012)
    for s, g in ((-1, 'G'), (1, 'D')): clavier(e @ T(s * 0.2035, 0.0, 0), g)
    # tablette des manettes
    q = facade('pyl_qua', 0.472, LPQU, 0, 0, PQU, lambda d: [d.rainure([(x, -LPQU / 2), (x, LPQU / 2)]) for x in (-0.118, 0.118)], 'panneau', fix=False, dens=0.7)
    manettes(q)
    # arrière : équipements radio, façades quart de tour
    f = facade('pyl_rad', 0.472, LPDE, 0, 0, PDE, None, 'noirmat', fix=False, ep=0.002, dens=0.25, lum=0.5); h = LPDE / 2
    r1 = [(0.082, radio), (0.082, audio), (0.082, None), (0.082, None), (0.100, None), (0.080, None)]; y = h - 0.004
    for k, (hh, fn) in enumerate(r1):
        for s, g in ((-1, 'G'), (1, 'D')):
            nom = 'rad%d%s' % (k, g); m = facade(nom, 0.2325, hh - 0.0015, s * 0.1178, y - hh / 2, f, PEINT.get(nom) or PEINT.get('rad%d' % k), 'panneau'); (fn or {'rad2G': transpondeur, 'rad2D': radar, 'rad3G': portes, 'rad3D': compens, 'rad4G': imprimante, 'rad4D': combine, 'rad5G': vide_poche, 'rad5D': vide_poche}[nom])(m, g)
        y -= hh


PEINT = {'rad1': lambda d: [d.rainure([(-0.112, 0.006), (0.112, 0.006)])], 'rad4': lambda d: None}


def touches(m, x0, y0, dx, dy, lignes, genre='touche', t=0.0034, ex=1.0, ey=1.0, cle=None):
    for j, li in enumerate(lignes):
        for i, l in enumerate(li):
            if l is None: continue
            q = m @ T(x0 + i * dx, y0 - j * dy, 0); P.pose(genre, q @ E(ex, ey, 1), teinte=0.94 + 0.1 * ((i * 7 + j * 5) % 5) / 4)
            if l: P.texte(q, l, 0, 0, min(t, 0.0098 * ex / max(1.6, len(l) * 0.72)), z=0.0036, gras=700)


def clavier(m, g):
    M = Maille(); M.plaque(contour(0.148, 0.232, 0.004, 2), 0.006, 'panneau', 0.0012, dens=1.0, lum=1.1)
    P.fixe('clavier' + g, M, m, lambda d: [d.quart(a * 0.068, b * 0.110, 0.0034) for a in (-1, 1) for b in (-1, 1)] + [d.rect(-0.0465, 0.022, 0.0465, 0.106, (10, 10, 11), 0.003, rug=0.4)]); m = m @ T(0, 0, 0.006)
    afficheur(P, m, 'fms' + g, 0, 0.066, 0.082, 0.070, 0.0055)
    for s in (-1, 1):
        for k in range(6): P.pose('touche', m @ T(s * 0.0565, 0.093 - k * 0.0112, 0) @ E(0.95, 0.72, 1)); P.trait(m, [(s * 0.0555 - 0.0025, 0.093 - k * 0.0112), (s * 0.0555 + 0.0025, 0.093 - k * 0.0112)], 0.0007, z=0.0036)
    touches(m, -0.052, 0.0135, 0.0208, 0.0112, [['INIT', 'VOL', 'ROUTE', 'DÉP', 'ARR', 'EXÉC'], ['PERF', 'NAV', 'RADIO', 'PROG', 'PAGE', 'SUIV']], ex=1.55, ey=0.98, t=0.0027)
    touches(m, -0.0555, -0.0115, 0.0136, 0.0122, [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['.', '0', '+/−']], ex=0.98)
    for j, li in enumerate(('ABCDEF', 'GHIJKL', 'MNOPQR', 'STUVWX', 'YZ/')):
        touches(m, -0.0135, -0.0115 - j * 0.0122, 0.0136, 0.0122, [list(li) if j < 4 else ['Y', 'Z', '/', 'ESP', 'EFF', 'OK']], ex=0.98)
    touches(m, -0.0555, -0.0115 - 4 * 0.0122, 0.0204, 0.0122, [['CLR', 'AIDE']], ex=1.45, t=0.0027)
    P.texte(m, 'GESTION DU VOL ' + ('1' if g == 'G' else '2'), 0, -0.1060, 0.0024)


def manettes(q):
    """bloc bombé, leviers et leurs repères"""
    zc, yp, rr = -0.262, -0.800, 0.196                                       # axe des leviers (y, z), rayon du dessus bombé
    th = np.linspace(-47, 47, 11); M = Maille(); L = 0.222
    prof = [(yp + rr * math.cos(rad(t)), zc + rr * math.sin(rad(t))) for t in th]
    G = [[(x, y, z) for x in (-L, -0.107, 0.107, L)] for y, z in prof]; M.nappe(G, 'panneau2', inverse=False, coupe=[1, 2], dens=1.0, lum=1.1)
    for s in (-1, 1): 
        ids = [M.som((s * L, y, z)) for y, z in prof]; b = [M.som((s * L, yp + 0.125, z)) for _, z in (prof[0], prof[-1])]; c = M.carte('panneau2', 0.8, 0.8); poly = ids + [b[1], b[0]]; V2 = [(M.v[i][2], M.v[i][1]) for i in poly]
        for t in trianguler(V2): M.face([poly[i] for i in (t if s < 0 else t[::-1])], [V2[i] for i in (t if s < 0 else t[::-1])], c)
    P.fixe('bloc_manettes', M)
    # rainures noires à lèvres de caoutchouc
    S = lambda x, t, dr=0.0: repere((x, yp + (rr + dr) * math.cos(rad(t)), zc + (rr + dr) * math.sin(rad(t))), X, (0, math.sin(rad(t)), -math.cos(rad(t))))
    for nom, xs, l, d0, d1 in (('fente_gaz', (0,), 0.176, -33, 32), ('fente_cote', (-0.158, 0.158), 0.020, -36, 36)):
        M = Maille(); tt = np.linspace(d0, d1, 9); G = [[(x, yp + (rr + e) * math.cos(rad(t)), zc + (rr + e) * math.sin(rad(t))) for x, e in ((-l / 2, 0), (-l / 2 + 0.002, 0.0022), (-0.0009, 0.0012), (0.0009, 0.0012), (l / 2 - 0.002, 0.0022), (l / 2, 0))] for t in tt]; M.nappe(G, 'noirmat', dens=0.8, lum=0.8)
        P.fixe(nom, M, T(xs[0], 0, 0), (lambda d: [d.ligne([(0, y), (d.b[0], y)], 0.0009, (4, 4, 5), creux=-0.0004) for y in np.arange(0.006, d.b[1], 0.0065)]) if nom == 'fente_gaz' else None)
        for x in xs[1:]: P.fixe(nom, M, T(x, 0, 0))

    def levier(nom, x, tige, tete, de, a, cle, etats, pos, var=None, parent=None, dx=0.0):
        k = repere((x, yp, zc), X, Y); pi = P.piece(nom, 'rot', k, X, (0, 0, 0), de, a, cle, etats, pos=pos, **({'var': var} if var else {})); P.pose(tige, k, pi); P.pose(tete, k @ T(dx, 0, 0), pi)
        if var:
            for i in P.inst[-2:]: i["var"] = var
        return pi
    # manettes de poussée
    M = Maille(); M.boite((0, 0.205, 0), (0.0055, 0.150, 0.026), 'alu', 0.0018, dens=0.6); P.moule('tige_gaz', M)
    for nom, l in (('tete_gaz2', 0.062), ('tete_gaz4', 0.037)):
        M = Maille(); sec = arrondir([(-0.024, -0.017), (0.020, -0.019), (0.029, 0.002), (0.018, 0.017), (-0.018, 0.018), (-0.028, 0.004)], 0.012, 3); f = lambda x, d: np.array([(x, 0.288 + v, u) for u, v in decale(sec, d)])
        M.anneaux([f(-l / 2, 0.003), f(-l / 2 + 0.003, 0), f(l / 2 - 0.003, 0), f(l / 2, 0.003)], 'ivoire', 'bbb', fond=True, tete=True, dens=0.9, use=[0.6, 0.15, 0.6], repere_plan=repere((0, 0, 0), Z, Y) @ E(1, 1, -1)); P.moule(nom, M)
    M = Maille(); M.tube([(0, 0.262, -0.030), (0, 0.300, -0.047), (0, 0.322, -0.050)], (0.007, 0.007, 0.006), (0.004, 0.004, 0.0045), 6, 'panneau2', X, dens=0.8); M.tube([(-0.014, 0.324, -0.050), (0.014, 0.324, -0.050)], 0.0062, 0.0062, 8, 'panneau2', Y, dens=0.8); P.moule('levier_inverseur', M)
    for var, xs in ((2, (-0.036, 0.036)), (4, (-0.0645, -0.0215, 0.0215, 0.0645))):
        for k, x in enumerate(xs):
            pi = levier('gaz%d.%d' % (var, k + 1), x, 'tige_gaz', 'tete_gaz%d' % var, 24, -32, 'moteur%d.gaz' % (k + 1), None, 0.6, var)
            r = repere((x, yp, zc), X, Y); iv = P.piece('inv%d.%d' % (var, k + 1), 'rot', r, X, (0, 0.262, -0.030), 0, 62, 'inverseur%d' % (k + 1), None, pos=0, var=var, parent=pi); P.pose('levier_inverseur', r, iv); P.inst[-1]['var'] = var
            P.texte(S(x, 27, 0.0028), str(k + 1), 0, 0, 0.0046, z=0.0006, gras=700)
            t = r @ repere((0, 0.288, 0), X, (0, 1, 0)) @ repere((0, 0.0186, -0.003), X, (0, 0.05, -1)); P.texte(t, str(k + 1), 0, 0, 0.0105, (52, 54, 56), z=0.0004, piece=pi, gras=700, lum=0.15); P.textes[-1]['var'] = var
    # aérofreins (à gauche) et volets (à droite)
    M = Maille(); M.boite((0, 0.200, 0), (0.0040, 0.130, 0.016), 'chrome', 0.0012, dens=0.6); P.moule('tige_cote', M)
    M = Maille(); M.boite((0, 0.277, 0), (0.026, 0.030, 0.030), 'panneau2', 0.0075, rayon=0.006, n=2); M.boite((0, 0.277, 0.0153), (0.012, 0.004, 0.001), 'ivoire', 0, '-z', dens=0.6); P.moule('tete_aero', M)
    # tête de levier de volets : petite aile, pour la reconnaître au toucher
    M = Maille(); s2 = arrondir([(-0.030, -0.004), (0.022, -0.012), (0.031, 0.0), (0.022, 0.011), (-0.026, 0.003)], 0.006, 2); f = lambda x, d: np.array([(x, 0.277 + v, u) for u, v in decale(s2, d)]); M.anneaux([f(-0.021, 0.002), f(-0.019, 0), f(0.019, 0), f(0.021, 0.002)], 'ivoire', 'bbb', fond=True, tete=True, use=[0.6, 0.15, 0.6], repere_plan=repere((0, 0, 0), Z, Y) @ E(1, 1, -1)); P.moule('tete_volets', M)
    levier('aerofreins', -0.158, 'tige_cote', 'tete_aero', -26, 28, 'aerofreins', None, 0); levier('volets', 0.158, 'tige_cote', 'tete_volets', -26, 28, 'volets', ['0', '1', '2', '3', 'PLEINS'], 0)
    for t, l in ((-26, 'RENTRÉS'), (-14, 'ARMÉS'), (6, 'VOL'), (28, 'SORTIS')): P.texte(S(-0.176, t), l, -0.0195, 0, 0.0031, al='c', larg=0.032); P.trait(S(-0.158, t), [(0.013, 0), (0.021, 0)], 0.0008)
    for k, l in enumerate(('0', '1', '2', '3', 'PLEINS')): P.texte(S(0.176, -26 + k * 13.5), l, 0.0165 if len(l) < 3 else 0.0205, 0, 0.0042 if len(l) < 3 else 0.0030); P.trait(S(0.158, -26 + k * 13.5), [(-0.021, 0), (-0.013, 0)], 0.0008)
    P.texte(S(-0.158, -42), 'AÉROFREINS', 0, 0, 0.0033, gras=700); P.texte(S(0.158, -42), 'VOLETS', 0, 0, 0.0033, gras=700); P.texte(S(0, -37.5), 'POUSSÉE', 0, 0, 0.0033, gras=700)
    # derrière : frein de parc, robinets de carburant, compensateur
    yq = -LPQU / 2 + 0.030
    M = Maille(); M.tour([(0.0095, 0), (0.0095, 0.0030), (0.0070, 0.0040)], 12, 'alu'); M.tour([(0.0050, 0.002), (0.0050, 0.026)], 8, 'chrome', tete=False); M.boite((0, 0, 0.034), (0.046, 0.015, 0.016), 'rouge', 0.0045, rayon=0.004, n=2); P.moule('frein_parc', M)
    k = q @ T(-0.158, yq, 0); P.pose('frein_parc', k, P.piece('frein.parc', 'rot', k, Z, (0, 0, 0), 0, -90, 'frein.parc', ['LIBRE', 'SERRÉ'], pos=0)); P.texte(q, 'FREIN DE PARC', -0.158, yq + 0.030, 0.0032, gras=700); P.texte(q, 'SERRÉ', -0.196, yq + 0.018, 0.0024)
    M = Maille(); M.tour([(0.0085, 0), (0.0085, 0.0020), (0.0060, 0.0028)], 10, 'alu', dens=0.8); P.moule('robinet_pied', M)
    M = Maille(); M.tube([(0, 0, 0), (0, 0, 0.028)], 0.0032, 0.0032, 7, 'chrome', X, False, dens=0.7); M.boite((0, 0, 0.0335), (0.0190, 0.0095, 0.0150), 'noir', 0.0030, rayon=0.003); M.boite((0, 0, 0.0413), (0.0110, 0.0018, 0.0006), 'ivoire', 0, '-z', dens=0.6); P.moule('robinet', M)
    for var, xs in ((2, (-0.028, 0.028)), (4, (-0.072, -0.024, 0.024, 0.072))):
        for i, x in enumerate(xs):
            k = q @ T(x, yq + 0.002, 0); P.pose('robinet_pied', k); P.inst[-1]['var'] = var; P.pose('robinet', k, P.piece('robinet%d.%d' % (var, i + 1), 'rot', k, X, (0, 0, 0), -22, 22, 'moteur%d.robinet' % (i + 1), ['COUPÉ', 'OUVERT'], pos=0, var=var)); P.inst[-1]['var'] = var
    P.texte(q, 'ROBINETS CARBURANT', 0, yq + 0.030, 0.0030, gras=700); P.texte(q, 'OUVERT', -0.100, yq + 0.014, 0.0022); P.texte(q, 'COUPÉ', -0.100, yq - 0.014, 0.0022)
    k = q @ T(0.158, yq, 0); selecteur(P, k, 'compensation', 0, 0, ['G', '0', 'D'], 'compensateur', False, 1, 45, 0.0170, 0.0032); P.texte(k, 'DIRECTION', 0, 0.030, 0.0030, gras=700)


def radio(m, g):
    afficheur(P, m, 'radio' + g, 0.0, 0.0175, 0.136, 0.0250, 0.004); n = '1' if g == 'G' else '2'
    P.texte(m, 'RADIO ' + n, -0.0935, 0.0285, 0.0030, gras=700); P.texte(m, 'ACTIVE', -0.050, 0.0345, 0.0022); P.texte(m, 'ATTENTE', 0.050, 0.0345, 0.0022)
    P.pose('touche_claire', m @ T(0, -0.0185, 0), P.piece('radio.echange' + g, 'trans', m, (0, 0, -1), a=0.0015, cle='radio.echange', pos=0)); P.texte(m, '↔', 0, -0.0185, 0.0050, (20, 20, 22), z=0.0043, lum=0)
    for s in (-1, 1): molette(P, m, 'radio%s%d' % (g, s), s * 0.0890, -0.0100, 'molette_double', 'radio.frequence', 3)
    for k, t in enumerate(('VHF1', 'VHF2', 'VHF3')): poussoir_plat(m, t, -0.054 + k * 0.0178, -0.0185)
    for k, t in enumerate(('HF', 'NAV', 'ADF')): poussoir_plat(m, t, 0.0184 + k * 0.0178, -0.0185)


def poussoir_plat(m, t, x, y): P.pose('touche_plate', m @ T(x, y, 0)); P.texte(m, t, x, y, 0.0025, z=0.0034, gras=700)


def audio(m, g):
    for i, t in enumerate(('VHF1', 'VHF2', 'VHF3', 'HF', 'CAB', 'NAV', 'BAL')):
        x = -0.096 + i * 0.032; poussoir_plat(m, t, x, 0.0225); P.pose('rheostat', m @ T(x, -0.0125, 0) @ R(Z, (i * 47) % 140 - 70) @ E(0.86)); P.texte(m, t, x, -0.0285, 0.0020)


def transpondeur(m, g):
    afficheur(P, m, 'transpondeur', 0.030, 0.0150, 0.062, 0.0200, 0.004); P.texte(m, 'TRANSPONDEUR', 0.030, 0.0325, 0.0026, gras=700); selecteur(P, m, 'transp.mode', -0.075, 0.0, ['VEILLE', 'ALT', 'TRAFIC'], 'transpondeur', False, 2, 42, 0.0170, 0.0022)
    touches(m, -0.030, -0.0150, 0.0165, 0.0125, [['1', '2', '3', '4', '5', '6', '7', 'IDENT']], ex=1.02, ey=1.0)


def radar(m, g):
    selecteur(P, m, 'radar.mode', -0.070, -0.002, ['ARR', 'PLUIE', 'TURB', 'SOL'], 'radar', False, 1, 34, 0.0170, 0.0023); P.texte(m, 'RADAR MÉTÉO', -0.070, 0.0320, 0.0028, gras=700)
    molette(P, m, 'radar.gain', 0.0, -0.002, 'rheostat', 'radar.gain'); P.texte(m, 'GAIN', 0, 0.0165, 0.0024); selecteur(P, m, 'radar.site', 0.070, -0.002, ['−10', '−5', '0', '+5', '+10'], 'radar.site', False, 2, 32, 0.0170, 0.0023); P.texte(m, 'INCLINAISON', 0.070, 0.0320, 0.0026, gras=700)


def portes(m, g):
    P.texte(m, 'PORTE DU POSTE', -0.066, 0.0315, 0.0026, gras=700); selecteur(P, m, 'porte', -0.066, -0.004, ['FERMÉE', 'AUTO', 'OUVRIR'], 'porte', False, 1, 42, 0.0170, 0.0022); P.pose('voyant', m @ T(-0.018, 0.010, 0), P.piece('porte.feu', 'voyant', coul=(1, 0.65, 0.12))); P.texte(m, 'DEMANDE', -0.018, -0.002, 0.0021)
    P.texte(m, 'SOUTES', 0.056, 0.0315, 0.0026, gras=700)
    for k, t in enumerate(('AV', 'ARR')): poussoir(P, m, 'soute%d' % k, 0.036 + k * 0.040, 0.0040, 'FUMÉE', 'LIBÉRÉ', 'soute.feu%d' % (k + 1), (255, 60, 30), (255, 180, 60), 0.0025); P.texte(m, t, 0.036 + k * 0.040, -0.0125, 0.0026)


def compens(m, g):
    P.texte(m, 'ÉCLAIRAGE', -0.068, 0.0315, 0.0026, gras=700)
    for k, (t, c) in enumerate((('PYLÔNE', 'lum.pylone'), ('GÉNÉRAL', 'lum.plafond'))): molette(P, m, 'rhp%d' % k, -0.088 + k * 0.040, 0.0, 'rheostat', c, pos=0.4 + 0.2 * k); P.texte(m, t, -0.088 + k * 0.040, 0.0175, 0.0022)
    P.texte(m, 'APPEL CABINE', 0.050, 0.0315, 0.0026, gras=700)
    for k, t in enumerate(('AVANT', 'CABINE', 'ARRIÈRE', 'DÉTRESSE')): q = m @ T(0.014 + k * 0.026, 0.003, 0); P.pose('touche_claire', q, P.piece('appel%d' % k, 'trans', q, (0, 0, -1), a=0.0015, cle=(None, 'cabine', None, 'detresse')[k], pos=0)); P.texte(q, t, 0, -0.0115, 0.0020); (P.pose('capot_socle', q @ T(0, 0.0145, 0)), P.pose('capot_rouge', q @ T(0, 0.0145, 0))) if k == 3 else None


def imprimante(m, g):
    M = Maille(); M.boite((0, 0, 0.006), (0.205, 0.080, 0.014), 'noir', 0.003, '-z', rayon=0.004, n=2); P.fixe('imprimante', M, m, lambda d: [d.rect(-0.080, 0.004, 0.080, 0.010, (3, 3, 3), 0.001, creux=-0.0006), d.texte('IMPRIMANTE', 0.0, -0.030, 0.0035, (190, 192, 194))])
    # bande de papier qui sort, un peu enroulée
    M = Maille(); G = [[(x, 0.007 - 0.030 * t - 0.010 * t * t, 0.0130 + 0.030 * math.sin(t * 2.2)) for x in (-0.055, 0.055)] for t in np.linspace(0, 1, 6)]; M.nappe(G, 'papier', inverse=True, dens=0.8); M.nappe(np.array(G) - (0, 0, 0.0004), 'papier', dens=0.3)

    def f(d):
        r = np.random.default_rng(2)
        for j in range(9): y = d.b[1] - 0.006 - j * 0.0042; d.ligne([(0.008, y), (0.008 + 0.03 + r.random() * 0.06, y)], 0.0010, (70, 72, 80))
    P.fixe('papier', M, m, f, petit=True)


def combine(m, g):
    """combiné téléphonique dans son berceau, cordon en spirale"""
    M = Maille(); M.boite((0, 0, 0.004), (0.060, 0.090, 0.008), 'noir', 0.002, '-z', rayon=0.006, n=1, dens=0.7); M.boite((0, 0.030, 0.022), (0.046, 0.030, 0.030), 'noir', 0.007, rayon=0.007, n=1, dens=0.8); M.boite((0, -0.030, 0.022), (0.046, 0.030, 0.030), 'noir', 0.007, rayon=0.007, n=1, dens=0.8); M.boite((0, 0, 0.031), (0.036, 0.060, 0.018), 'noir', 0.006, rayon=0.006, n=1, dens=0.8); P.fixe('combine', M, m @ T(-0.052, 0, 0), petit=True)
    pts = [(0.000 + 0.0012 * k, 0.030 - 0.052 * abs(math.sin(k * 0.060)) + 0.0036 * math.sin(k * 2.094), 0.0075 + 0.0036 * math.cos(k * 2.094)) for k in range(66)]
    M = Maille(); M.tube(pts, 0.0011, 0.0011, 3, 'noirmat', Z, False, dens=0.3); P.fixe('cordon', M, m @ T(-0.006, 0, 0), petit=True); P.texte(m, 'SERVICE', 0.075, -0.034, 0.0030)


def vide_poche(m, g):
    M = Maille(); M.cadre(contour(0.150, 0.056, 0.006, 2), contour(0.140, 0.046, 0.003, 2), 0.004, 0.018, 'noir', 0.001, dens=0.7); c = M.carte('noirmat', 0.5, plan=True); q = contour(0.140, 0.046, 0.003, 2); i = [M.som((a, b, -0.014)) for a, b in q]
    for t in trianguler(q): M.face([i[k] for k in t], [q[k] for k in t], c)
    P.fixe('vide_poche', M, m @ T(0, 0, 0.0), None)
    if g == 'G':       # crayon
        M = Maille(); M.tour([(0.0004, 0), (0.0032, 0.010), (0.0032, 0.110), (0.0028, 0.112)], 6, 'jaune', dens=0.5, mats=['ivoire', 'jaune', 'rouge']); P.fixe('crayon', M, m @ T(-0.055, -0.006, 0.0062) @ R(Z, 6) @ R(Y, 90), petit=True)


pylone()

# ===================================================================== 5. plafonnier
A0, A1, A2 = (0.466, -0.520), (0.612, 0.000), (0.690, 0.470)
PLF, LPLF = seg(A0, A1); PLR, LPLR = seg(A1, A2)


def caisson():
    """encadrement du plafonnier"""
    M = Maille(); M.sym = True; f = lambda hw, dy, dz: [(-hw, A0[0] + dy, A0[1] - dz), (hw, A0[0] + dy, A0[1] - dz), (hw + 0.01, A1[0] + dy, A1[1]), (hw + 0.02, A2[0] + dy, A2[1] + dz), (-hw - 0.02, A2[0] + dy, A2[1] + dz), (-hw - 0.01, A1[0] + dy, A1[1])]
    M.anneaux([f(0.468, 0.040, 0.055), f(0.462, -0.004, 0.050), f(0.452, -0.013, 0.040), f(0.424, -0.013, 0.014), f(0.418, -0.006, 0.008), f(0.418, 0.020, 0.008)], 'habillage2', 'bbpbb', repere_plan=repere((0, 0, 0), X, Z), dens=0.6, lum=0.8, use=[0.3, 0.6, 0.2, 0.5, 0]); P.fixe('caisson', M)
    M = Maille(); M.plaque(contour(0.84, LPLF, 0, 1), 0.004, 'noirmat', 0.001, flanc=False, z0=-0.010, dens=0.2, lum=0.4); P.fixe('fond_plaf', M, PLF)
    M = Maille(); M.plaque(contour(0.85, LPLR, 0, 1), 0.004, 'noirmat', 0.001, flanc=False, z0=-0.010, dens=0.2, lum=0.4); P.fixe('fond_plafr', M, PLR)


def module(nom, x, y, l, h, titre=None, rep=None, dens=0.95):
    m = facade('plf_' + nom, l - 0.0016, h - 0.0016, x, y, PLF if rep is None else rep, None, 'panneau2', z=-0.0034, dens=dens)
    if titre: w = len(titre) * 0.0026 / 2 + 0.003; yy = h / 2 - 0.0060; P.texte(m, titre, 0, yy, 0.0032, gras=700); P.trait(m, [(-l / 2 + 0.016, yy - 0.003), (-l / 2 + 0.016, yy), (-w, yy)], 0.0004); P.trait(m, [(w, yy), (l / 2 - 0.016, yy), (l / 2 - 0.016, yy - 0.003)], 0.0004)
    return m


def plafonnier():
    caisson(); W = 0.836; y0 = -LPLF / 2; L3 = 0.2787
    # rangée 1 (la plus près du pare-brise) : feux extérieurs, consignes
    h = 0.082; y = y0 + h / 2
    m = module('feux', -L3, y, L3, h, 'FEUX EXTÉRIEURS')
    for k, (t, c) in enumerate((('PHARES', 'phares'), ('ROULAGE', 'feux.roulage'), ('NAV', 'feux.nav'), ('BALISE', 'feux.balise'), ('ÉCLATS', 'feux.eclat'), ('AILES', 'feux.ailes'))): x = -0.105 + k * 0.042; bascule(P, m, 'feu%d' % k, x, -0.012, c, etat=0 if k == 5 else 1, plate=k == 0); P.texte(m, t, x, 0.0125, 0.0027)
    m = module('consignes', 0, y, L3, h, 'CONSIGNES')
    for k, (t, c) in enumerate((('CEINTURES', 'ceintures'), ('SANS FUMER', 'sansfumer'), ('ISSUES', 'issues'))): x = -0.086 + k * 0.086; selecteur(P, m, 'cons%d' % k, x, -0.015, ['ARR', 'AUTO', 'MAR'], c, False, 1, 40, 0.0160, 0.0024); P.texte(m, t, x, 0.0175, 0.0027)
    m = module('cabine', L3, y, L3, h, 'ÉCLAIRAGE DU POSTE')
    for k, (t, c) in enumerate((('PLAFONNIER', 'lum.plafond'), ('DÔME', 'lum.dome'), ('COMPAS', 'lum.compas'), ('ORAGE', None))): x = -0.090 + k * 0.060; (molette(P, m, 'rhc%d' % k, x, -0.012, 'rheostat', c, pos=0.3 + 0.15 * k) if c else bascule(P, m, 'orage', x, -0.012, 'lum.orage', etat=0)); P.texte(m, t, x, 0.0105, 0.0026)
    # rangée 2 : dégivrage, démarrage des moteurs, pressurisation
    y += h / 2; h = 0.098; y += h / 2
    m = module('degivrage', -L3, y, L3, h, 'DÉGIVRAGE')
    for k, (t, c) in enumerate((('AILES', 'degivrage.ailes'), ('MOTEURS', 'degivrage.moteurs'), ('SONDES', 'degivrage.sondes'), ('SONDE SEC.', 'sonde.secours'), ('VITRES', None))): x = -0.100 + k * 0.050; poussoir(P, m, 'degiv%d' % k, x, -0.008, 'DÉFAUT', 'MARCHE', c); P.texte(m, t, x, 0.0140, 0.0027)
    m = module('demarrage', 0, y, L3, h, 'DÉMARRAGE DES MOTEURS')
    for var, xs in ((2, (-0.070, 0.070)), (4, (-0.105, -0.035, 0.035, 0.105))):
        for k, x in enumerate(xs):
            d0, d1 = len(P.inst), len(P.textes); q = m @ T(x, -0.010, 0); selecteur(P, q, 'dem%d.%d' % (var, k + 1), 0, 0, ['ARR', 'AUTO', 'DÉM'], 'moteur%d.demarrage' % (k + 1), False, 1, 42, 0.0160, 0.0025); P.texte(q, str(k + 1), 0, 0.0290, 0.0048, gras=700)
            for i in P.inst[d0:] + P.textes[d1:]: i["var"] = var
            P.pieces[-1]['var'] = var
    m = module('pression', L3, y, L3, h, 'PRESSURISATION')
    afficheur(P, m, 'cabine', -0.070, -0.002, 0.058, 0.026, 0.004); P.texte(m, 'ALTITUDE CABINE', -0.070, 0.0190, 0.0025); selecteur(P, m, 'press', 0.020, -0.010, ['AUTO', 'SECOURS'], 'pressurisation', False, 0, 70, 0.0160, 0.0024); poussoir(P, m, 'abandon', 0.068, -0.006, 'DÉFAUT', 'VIDANGE', None, t=0.0026); P.texte(m, 'VANNE', 0.068, 0.0150, 0.0026)
    bascule(P, m, 'masques', 0.110, -0.012, 'masques', etat=0, garde='rouge'); P.texte(m, 'MASQUES', 0.110, 0.0240, 0.0026)
    # rangée 3 : électricité, APU, air
    y += h / 2; h = 0.120; y += h / 2
    m = module('electricite', -0.209, y, 0.418, h, 'ÉLECTRICITÉ')
    lg = [('BATTERIE', 'batterie', 'DÉFAUT', 'ARRÊT', 0, None), ('GÉN 1', 'generatrice1', 'PANNE', 'ARRÊT', 1, None), ('GÉN 2', 'generatrice2', 'PANNE', 'ARRÊT', 2, None), ('GÉN APU', None, 'PANNE', 'ARRÊT', 3, 2), ('PARC', None, 'DISPO', 'MARCHE', 4, 2), ('GÉN 3', 'generatrice3', 'PANNE', 'ARRÊT', 3, 4), ('GÉN 4', 'generatrice4', 'PANNE', 'ARRÊT', 4, 4), ('ÉOLIENNE', 'eolienne', 'PANNE', 'SORTIE', 5, None), ('DÉLESTAGE', 'delestage', '', 'DÉLESTÉ', 6, None)]
    for t, c, a, b, k, var in lg:
        x = -0.165 + k * 0.055; d0, d1, d2 = len(P.inst), len(P.textes), len(P.pieces); poussoir(P, m, 'elec%d' % k, x, 0.0100, a, b, c, cb=(235, 240, 245) if b == 'ARRÊT' else (120, 255, 140)); P.texte(m, t, x, 0.0290, 0.0027); P.trait(m, [(x, -0.0010), (x, -0.0180)], 0.0009, (90, 210, 120))
        if var:
            for i in P.inst[d0:] + P.textes[d1:] + P.pieces[d2:]: i['var'] = var
    P.trait(m, [(-0.165, -0.0180), (0.165, -0.0180)], 0.0009, (90, 210, 120)); afficheur(P, m, 'elec', 0.0, -0.0370, 0.070, 0.0180, 0.004); P.texte(m, 'BARRE 1', -0.110, -0.0245, 0.0026); P.texte(m, 'BARRE 2', 0.110, -0.0245, 0.0026)
    for s in (-1, 1): bascule(P, m, 'coupl%d' % s, s * 0.150, -0.0400, 'couplage', etat=1); P.texte(m, 'COUPLAGE', s * 0.122, -0.0400, 0.0025)
    m = module('apu', 0.1045, y, 0.209, h, 'APU'); afficheur(P, m, 'apu', 0, 0.0220, 0.052, 0.0190, 0.004); poussoir(P, m, 'apu.maitre', -0.045, -0.0200, 'DÉFAUT', 'MARCHE', 'apu'); poussoir(P, m, 'apu.dem', 0.045, -0.0200, 'DISPO', 'DÉM', 'apu', (120, 255, 140), (120, 200, 255)); P.texte(m, 'CONTACT', -0.045, -0.0035, 0.0027); P.texte(m, 'DÉMARRER', 0.045, -0.0035, 0.0027)
    m = module('air', 0.3135, y, 0.209, h, 'AIR'); selecteur(P, m, 'temp', 0.0, 0.0100, ['FROID', '', '', '', 'CHAUD'], 'temperature', False, 2, 40, 0.0165, 0.0024)
    for k, t in enumerate(('PACK 1', 'PACK 2', 'RECYCL.')): poussoir(P, m, 'pack%d' % k, -0.056 + k * 0.056, -0.0330, 'DÉFAUT', 'ARRÊT', None, cb=(235, 240, 245)); P.texte(m, t, -0.056 + k * 0.056, -0.0170, 0.0025)
    # rangée 4 : hydraulique, carburant
    y += h / 2; h = 0.120; y += h / 2
    m = module('hydraulique', -0.2440, y, 0.348, h, 'HYDRAULIQUE')
    for k, (t, c) in enumerate((('POMPE A', 'pompeA'), ('POMPE B', 'pompeB'), ('POMPE C', 'pompeC'), ('ANTIPATIN.', 'antipatinage'), ('FREINS SEC.', None))): x = -0.132 + k * 0.066; poussoir(P, m, 'hyd%d' % k, x, 0.0060, 'BASSE P', 'ARRÊT', c, cb=(235, 240, 245), t=0.0028); P.texte(m, t, x, 0.0250, 0.0028)
    for k, t in enumerate(('GOUVERNES', 'VOLETS SECOURS', 'TRAIN SECOURS')): x = -0.110 + k * 0.110; bascule(P, m, 'hs%d' % k, x, -0.0350, (None, 'volets.secours', 'train.secours')[k], etat=1 if k < 1 else 0, garde='noir' if k < 1 else 'rouge'); P.texte(m, t, x, -0.0520, 0.0025)
    m = module('carburant', 0.1748, y, 0.4875, h, 'CARBURANT')
    for k, (t, c) in enumerate((('GAUCHE 1', 'pompe.gauche'), ('GAUCHE 2', 'pompe.gauche'), ('CENTRE 1', 'pompe.centre'), ('CENTRE 2', 'pompe.centre'), ('DROITE 1', 'pompe.droite'), ('DROITE 2', 'pompe.droite'))): x = -0.190 + k * 0.058 + (k // 2) * 0.022; poussoir(P, m, 'carb%d' % k, x, 0.0100, 'BASSE P', 'ARRÊT', c, cb=(235, 240, 245), t=0.0028); P.texte(m, t, x, 0.0290, 0.0027); P.trait(m, [(x, -0.0010), (x, -0.0140)], 0.0009, (90, 210, 120))
    P.trait(m, [(-0.190, -0.0140), (0.144, -0.0140)], 0.0009, (90, 210, 120)); selecteur(P, m, 'intercom', -0.190, -0.0370, ['FERMÉ', 'OUVERT'], 'intercom', False, 0, 90, 0.0160, 0.0025, 45); P.texte(m, 'INTERCOM.', -0.158, -0.0420, 0.0026); selecteur(P, m, 'transfert', -0.112, -0.0400, ['G', '0', 'D'], 'transfert', False, 1, 45, 0.0160, 0.0027); P.texte(m, 'TRANSFERT', -0.082, -0.0480, 0.0026); afficheur(P, m, 'essence', -0.020, -0.0360, 0.080, 0.0220, 0.004)
    bascule(P, m, 'vidange', 0.078, -0.0390, 'vidange', etat=0, garde='rouge'); P.texte(m, 'VIDANGE EN VOL', 0.112, -0.0400, 0.0025)
    # rangée 5 : incendie
    y += h / 2; h = LPLF / 2 - y - 0.0005; y += h / 2; m = module('incendie', 0, y, W, h, 'INCENDIE')
    M = Maille(); M.boite((0, 0, 0.010), (0.034, 0.018, 0.020), 'noir', 0.002, '-z', dens=0.6); M.boite((0, 0, 0.032), (0.058, 0.024, 0.026), 'rouge', 0.006, rayon=0.006, n=2); P.moule('poignee_feu', M)
    for var, xs in ((2, (-0.200, 0.0667)), (4, (-0.270, -0.120, 0.030, 0.180))):
        for k, x in enumerate(xs):
            d0, d1, d2 = len(P.inst), len(P.textes), len(P.pieces); q = m @ T(x, -0.004, 0); pi = P.piece('feu%d.%d' % (var, k + 1), 'trans', q, (0, 0, 1), a=0.014, cle='moteur%d.feu' % (k + 1), pos=0); P.pose('poignee_feu', q, pi); P.texte(q, 'MOTEUR %d' % (k + 1), 0, 0.0005, 0.0050, (255, 235, 225), z=0.0455, piece=-1, gras=800); vo = P.piece('feu%d.%d.voyant' % (var, k + 1), 'voyant', coul=(1, 0.12, 0.05)); P.pose('voyant', q @ T(0, 0.0205, 0) @ E(2.4, 0.8, 1), vo)
            for e in (0, 1): poussoir(P, q, 'ext%d.%d.%d' % (var, k + 1, e + 1), 0.045 + e * 0.022, -0.001, 'PERCUTÉ', 'VIDE', 'moteur%d.extincteur%d' % (k + 1, e + 1), t=0.0022); P.texte(q, 'EXT %d' % (e + 1), 0.045 + e * 0.022, 0.0150, 0.0022)
            for i in P.inst[d0:] + P.textes[d1:] + P.pieces[d2:]: i["var"] = var
    q = m @ T(0.315, -0.004, 0); P.pose('poignee_feu', q, P.piece('feu.apu', 'trans', q, (0, 0, 1), a=0.014, cle='apu.feu', pos=0)); P.texte(q, 'APU', 0, 0.0005, 0.0060, (255, 235, 225), z=0.0455, gras=800); P.pose('voyant', q @ T(0, 0.0205, 0) @ E(2.4, 0.8, 1), P.piece('feu.apu.voyant', 'voyant', coul=(1, 0.12, 0.05))); poussoir(P, q, 'ext.apu', 0.045, -0.001, 'PERCUTÉ', 'VIDE', 'apu.extincteur', t=0.0022)
    P.pose('touche_claire', m @ T(0.392, -0.004, 0), P.piece('essai.feu', 'trans', m, (0, 0, -1), a=0.0015, cle='essai.feu', pos=0)); P.texte(m, 'ESSAI', 0.392, 0.0100, 0.0024)
    # partie arrière : disjoncteurs
    r = np.random.default_rng(12)
    for s in (-1, 1):
        l, hh = 0.415, 0.300; m = module('disj%d' % s, s * 0.2085, -LPLR / 2 + hh / 2 + 0.002, l, hh, 'DISJONCTEURS ' + ('A' if s < 0 else 'B'), PLR, 0.75)
        for j in range(8):
            P.texte(m, 'ABCDEFGH'[j], -l / 2 + 0.013, 0.108 - j * 0.0320, 0.0038)
            for i in range(11):
                if (i * 5 + j * 3 + (s > 0)) % 13 == 0: continue
                x, yy = -0.166 + i * 0.0330, 0.108 - j * 0.0320; P.pose('disjoncteur', m @ T(x, yy, 0) @ R(Z, 60 * r.random()) @ E(1.15, 1.15, 1.7 if r.random() < 0.02 else 1.0)); P.texte(m, str([1, 2, 3, 5, 5, 7, 10, 15][int(r.random() * 8)]), x, yy, 0.0042, z=0.0082, lum=0.25); P.texte(m, MOTS[int(r.random() * len(MOTS))], x, yy - 0.0125, 0.0023)
        # commandes de vol, enregistreurs, divers
        m = module('div%d' % s, s * 0.2085, LPLR / 2 - (LPLR - hh) / 2 + 0.0, l, LPLR - hh - 0.006, 'COMMANDES DE VOL' if s < 0 else 'SERVITUDES', PLR, 0.75)
        for k in range(6):
            x = -0.150 + k * 0.060; t = (('GOUV. 1', 'GOUV. 2', 'BECS', 'AÉROFR.', 'LACET', 'STAB.') if s < 0 else ('ENREG.', 'AVION. 1', 'AVION. 2', 'OFFICE', 'VENTIL.', 'BALISE'))[k]; poussoir(P, m, 'div%d.%d' % (s, k), x, 0.018, 'DÉFAUT', 'ARRÊT', None, cb=(235, 240, 245)); P.texte(m, t, x, 0.0370, 0.0027)
            bascule(P, m, 'divb%d.%d' % (s, k), x, -0.042, None, etat=k % 3 != 1); P.texte(m, ('NORMAL', 'ESSAI')[k % 2], x, -0.0200, 0.0024)


MOTS = ('RADIO 1', 'RADIO 2', 'PHARE G', 'PHARE D', 'POMPE 1', 'POMPE 2', 'VOLETS', 'TRAIN', 'SONDE 1', 'SONDE 2', 'APU', 'ÉCRAN 1', 'ÉCRAN 2', 'NAV 1', 'NAV 2', 'CALC. 1', 'CALC. 2', 'FEUX', 'PORTES', 'OXYGÈNE', 'AIR', 'FREINS', 'HUILE 1', 'HUILE 2', 'VANNE', 'GIVRE', 'VITRE G', 'VITRE D')
plafonnier()


# ===================================================================== 6. ciel de poste, parois, plancher, cloison
def lisse(P0, n):
    """courbe de Catmull-Rom passant par les points, n points"""
    P0 = np.asarray(P0, float); k = len(P0) - 1; out = []
    for t in np.linspace(0, k, n):
        i = min(int(t), k - 1); f = t - i; a, b, c, d = P0[max(i - 1, 0)], P0[i], P0[i + 1], P0[min(i + 2, k)]
        out.append(0.5 * ((2 * b) + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3))
    return np.array(out)


ZR = 1.22                                              # cloison arrière


def ciel_poste():
    """garniture entre le haut des vitres et le plafonnier, puis plafond jusqu’à la cloison"""
    for s, g in ((1, 'G'), (-1, 'D')):
        ext = [LINTEAU[0], LINTEAU[0] * 0.5 + LINTEAU[1] * 0.5, LINTEAU[1], LINTEAU[1] * 0.5 + LINTEAU[2] * 0.5, LINTEAU[2], LINTEAU[2] * 0.5 + LINTEAU[3] * 0.5, LINTEAU[3], np.array((-0.935, 0.345, 0.80)), np.array((-0.95, 0.34, ZR))]
        inte = [(0, 0.506, -0.575), (-0.25, 0.506, -0.575), (-0.462, 0.508, -0.572), (-0.473, 0.575, -0.29), (-0.478, 0.652, 0), (-0.482, 0.69, 0.26), (-0.488, 0.728, 0.525), (-0.49, 0.745, 0.80), (-0.49, 0.745, ZR)]
        G = []
        for t in np.linspace(0, 1, 6):
            q = []
            for a, b in zip(ext, inte):
                a, b = np.array(a, float), np.array(b, float); L = np.linalg.norm(b - a); q.append((a + (b - a) * t + np.array((0, 1, 0)) * math.sin(math.pi * t) * (0.022 + 0.16 * max(0, L - 0.12))) * (s, 1, 1))
            G.append(q)
        M = Maille(); M.sym = True; M.nappe(G, 'garniture', inverse=s < 0, dens=0.42, lum=0.7); P.fixe('ciel' + g, M, None, lambda d: [d.ligne([(x, d.a[1]), (x, d.b[1])], 0.0022, (20, 20, 21), creux=-0.0006) for x in (0.40, 0.86, 1.55)])
    M = Maille(); M.nappe([[(x, 0.728 + (0.017 if z > 0.6 else 0), z) for x in (0.49, 0.25, -0.25, -0.49)] for z in (0.525, 0.80, ZR)], 'garniture', inverse=False, dens=0.35, lum=0.5); P.fixe('plafond_ar', M)
    M = Maille(); M.nappe([[(x, y + 0.035, z) for x in (-0.56, 0.56)] for y, z in ((0.506, -0.61), (0.575, -0.29), (0.652, 0.0), (0.735, 0.56))], 'noirmat', dens=0.1, lum=0.2); P.fixe('fond_plafond', M)


def feu_plafond():
    """plafonniers ronds, liseuses orientables, haut-parleurs, poignées"""
    M = Maille(); M.tour([(0.050, 0), (0.050, 0.006), (0.044, 0.010), (0.038, 0.007)], 16, 'alu', use=[0, 0.4, 0]); P.moule('hublot_lampe', M)
    M = Maille(); M.tour([(0.038, 0.006), (0.026, 0.011)], 14, 'lampe', lampe=2, dens=0.4)
    for c in M.cartes: c['lampe'] = 2
    P.moule('globe_lampe', M)
    M = Maille(); M.tour([(0.021, 0), (0.021, 0.004), (0.016, 0.007)], 12, 'noir'); M.tube([(0, 0, 0.005), (0, 0.004, 0.030), (0, 0.016, 0.052)], (0.006, 0.013, 0.015), (0.006, 0.013, 0.015), 9, 'noir', X); P.moule('liseuse', M)
    for s in (-1, 1):
        for x, y, z, n in ((-0.70, 0.520, -0.20, (0.50, -0.86, 0.10)), (-0.735, 0.595, 0.62, (0.40, -0.9, 0))):
            m = repere((s * x * -1, y, z), Z, np.cross((s * n[0] * -1, n[1], n[2]), Z)); P.pose('hublot_lampe', m); P.pose('globe_lampe', m)
        m = repere((s * 0.655, 0.487, -0.42), X, (0, 0.35, -0.9)); P.pose('liseuse', m if m[1, 2] < 0 else m @ R(X, 180))


def parois():
    for s, g in ((1, 'G'), (-1, 'D')):
        S = [q * (s, 1, 1) for q in SEUIL]; f = lambda *a: np.array(a) * (s, 1, 1); inv = s < 0
        # paroi sous les vitres latérales, console, flanc, plancher
        pts = [f(-0.900, -0.300, -1.13), S[1], S[1] * 0.5 + S[2] * 0.5, S[2], S[3], f(-1.150, -0.220, 0.86), f(-1.150, -0.220, ZR)]; G = []
        for q in pts:
            x, y, z = q[0] * s, q[1], q[2]; xi = min(-0.852, x + 0.10)
            G.append([(x, y, z), (x - 0.012, y - 0.05, z), (x - 0.016, -0.385, z), (x + 0.004, -0.420, z), (xi - 0.022, -0.426, z), (xi - 0.004, -0.434, z), (xi, -0.455, z), (xi, -0.60, z), (xi - 0.035, -0.72, z), (xi - 0.035, -1.23, z)])
        G = np.array(G).transpose(1, 0, 2) * (s, 1, 1); M = Maille(); M.sym = True; M.nappe(G[:4], 'garniture', inverse=not inv, dens=0.42, lum=0.7); M.nappe(G[3:7], 'habillage2', inverse=not inv, dens=0.55, lum=0.85, use=0.4); M.nappe(G[6:], 'habillage2', inverse=not inv, dens=0.25, lum=0.4); P.fixe('paroi' + g, M)
        # haut de la paroi, derrière la dernière vitre
        L3, S3 = LINTEAU[3] * (s, 1, 1), S[3]; M = Maille(); M.sym = True; M.nappe([[L3, f(-0.935, 0.345, 0.80), f(-0.95, 0.34, ZR)], [L3 * 0.5 + S3 * 0.5 + f(-0.03, 0, 0), f(-1.075, 0.06, 0.82), f(-1.08, 0.06, ZR)], [S3, f(-1.150, -0.220, 0.86), f(-1.150, -0.220, ZR)]], 'garniture', inverse=not inv, dens=0.35, lum=0.6); P.fixe('flanc_ar' + g, M)
        # joue entre la planche et la paroi, sous la casquette
        M = Maille(); M.nappe([[f(-0.850, -0.200, -0.80), f(-0.905, -0.215, -0.868)], [f(-0.850, -0.33, -0.730), f(-0.900, -0.33, -0.860)], [f(-0.850, -0.500, -0.660), f(-0.86, -0.500, -0.850)], [f(-0.850, -0.62, -0.66), f(-0.86, -0.62, -0.85)]], 'habillage2', inverse=inv, dens=0.5, lum=0.6); P.fixe('joue' + g, M)
        M = Maille(); M.nappe([[f(-0.850, -0.205, -0.66), f(-0.850, -0.205, -0.80)], [f(-0.850, -0.505, -0.625), f(-0.850, -0.505, -0.72)]], 'panneau2', inverse=not inv, dens=0.5, lum=0.6); P.fixe('bout' + g, M)
    # dessous de planche, tablier, plancher
    M = Maille(); M.sym = True; M.nappe([[(x, -0.502, -0.640) for x in (-0.86, -0.29, 0.29, 0.86)], [(x, -0.520, -0.72) for x in (-0.86, -0.29, 0.29, 0.86)], [(x, -0.60, -1.08) for x in (-0.90, -0.29, 0.29, 0.90)], [(x, -1.10, -1.14) for x in (-0.90, -0.29, 0.29, 0.90)], [(x, -1.22, -1.04) for x in (-0.90, -0.29, 0.29, 0.90)]], 'noirmat', dens=0.22, lum=0.45); P.fixe('tablier', M)
    M = Maille(); M.nappe([[(x, -1.220, z) for x in (-1.14, -0.30, 0.30, 1.14)] for z in (ZR, 0.5, -0.3, -1.06)], 'sol', dens=0.32, lum=0.45); P.fixe('plancher', M)


def cloison():
    # panneau arrière : porte, disjoncteurs peints, extincteur
    def f(d):
        ox, oy = (d.a[0] + d.b[0]) / 2, d.a[1]; q = lambda x0, y0, x1, y1, **o: d.rect(x0, y0, x1, y1, **o)
        q(-0.335, -1.21, 0.335, 0.62, coul=(150, 150, 146), r=0.03, creux=0.0003); q(-0.335, -1.21, 0.335, 0.62, coul=(12, 12, 13), r=0.03, bord=0.006, creux=-0.0006)
        d.rond(0.0, 0.26, 0.012, (20, 20, 22), rug=0.2, metal=0.6); q(-0.18, -1.16, 0.18, -0.92, coul=(120, 122, 122), r=0.01); 
        for s in (-1, 1):
            x0 = s * 0.62; q(x0 - 0.21, -0.45, x0 + 0.21, 0.42, coul=(62, 65, 68), r=0.008)
            for j in range(17):
                for i in range(9): x, y = x0 - 0.176 + i * 0.044, 0.375 - j * 0.049; d.rond(x, y, 0.0075, (12, 12, 13), creux=0.0005); d.rond(x, y, 0.0040, (190, 190, 186)); d.rect(x - 0.013, y - 0.018, x + 0.013, y - 0.014, (190, 192, 194, 190))
            q(x0 - 0.21, -1.0, x0 + 0.21, -0.50, coul=(96, 99, 101), r=0.01); d.rainure([(x0 - 0.21, -0.75), (x0 + 0.21, -0.75)])
    M = Maille(); q = [(-1.19, -1.23), (1.19, -1.23), (1.19, -0.10), (1.05, 0.46), (0.72, 0.80), (-0.72, 0.80), (-1.05, 0.46), (-1.19, -0.10)]; c = M.carte('garniture', 0.35, 0.55, plan=True); i = [M.som((a, b, 0)) for a, b in q]
    for t in trianguler(q): M.face([i[k] for k in t], [q[k] for k in t], c)
    P.fixe('cloison', M, repere((0, 0, ZR), (-1, 0, 0), Y), f)
    M = Maille(); M.tube([(0, 0, 0), (0, 0, 0.045), (0.02, 0, 0.055), (0.12, 0, 0.055)], 0.010, 0.010, 8, 'chrome', Y); P.fixe('poignee_porte', M, repere((0.27, -0.28, ZR), (-1, 0, 0), Y), petit=True)
    M = Maille(); M.tour([(0.045, 0), (0.052, 0.02), (0.052, 0.30), (0.040, 0.335), (0.016, 0.345), (0.016, 0.375)], 14, 'rouge', use=[0.4, 0, 0.3, 0.3, 0]); M.boite((0, 0.02, 0.385), (0.03, 0.09, 0.022), 'noir', 0.004); P.fixe('extincteur', M, repere((-0.72, -1.21, ZR - 0.10), X, (0, 0, -1)), petit=True)


ciel_poste(); feu_plafond(); parois(); cloison()


# ===================================================================== 7. consoles latérales et accessoires
def consoles():
    M = Maille(); M.tour([(0.030, 0), (0.030, 0.010), (0.016, 0.020), (0.014, 0.045)], 9, 'alu', use=[0, 0.5, 0.3]); M.tour([(0.056, 0.047), (0.062, 0.050), (0.065, 0.058), (0.062, 0.066), (0.054, 0.069), (0.012, 0.064)], 14, 'noir', fond=True, creneaux=7, k=0.04, de=(1, 3), use=[0, 0.5, 0.5, 0.4, 0]); M.tour([(0.007, 0.066), (0.008, 0.075), (0.013, 0.095), (0.012, 0.106), (0.006, 0.111)], 7, 'noir', tete=True); P.moule('tiller', M)
    for i in range(0): pass
    M = Maille(); M.cadre(contour(0.124, 0.176, 0.010, 2), contour(0.108, 0.160, 0.006, 2), 0.005, 0.004, 'noir', 0.0012); M.plaque(contour(0.052, 0.156, 0.004, 1, -0.0270), 0.006, 'panneau', 0.0015); M.plaque(contour(0.052, 0.156, 0.004, 1, 0.0270), 0.006, 'panneau', 0.0015); M.boite((-0.0085, 0, 0.0085), (0.010, 0.030, 0.006), 'rouge', 0.0015, '-z'); M.boite((0.0085, 0, 0.0085), (0.010, 0.030, 0.006), 'rouge', 0.0015, '-z'); P.moule('masque', M)
    M = Maille(); M.tour([(0.047, 0), (0.047, 0.004), (0.043, 0.006), (0.0385, 0.005), (0.0365, -0.055)], 16, 'noir', use=[0, 0.5, 0.3, 0]); c = M.carte('noirmat', plan=True); q = cercle(0.0365, 16); i = [M.som((a, b, -0.055)) for a, b in q]
    for t in trianguler(q): M.face([i[k] for k in t], [q[k] for k in t], c)
    P.moule('porte_gobelet', M)
    M = Maille(); M.tour([(0.028, -0.052), (0.0355, 0.040), (0.0372, 0.0415), (0.0372, 0.0440), (0.0345, 0.0440), (0.0330, 0.030)], 16, 'papier', use=None, dens=0.7); q = cercle(0.0330, 16); c = M.carte('cafe', plan=True, dens=0.5); i = [M.som((a, b, 0.030)) for a, b in q]
    for t in trianguler(q): M.face([i[k] for k in t], [q[k] for k in t], c)
    P.moule('gobelet', M)
    M = Maille(); M.plaque(contour(0.216, 0.158, 0.012, 3), 0.009, 'noir', 0.0022, dens=0.7); P.moule('tablette', M)
    M = Maille(); M.boite((0, 0, -0.008), (0.090, 0.060, 0.016), 'noir', 0.003, dens=0.6); M.tube([(0, -0.01, -0.012), (0, -0.035, -0.045), (0, -0.095, -0.060)], 0.009, 0.009, 7, 'alu', X); M.tour([(0.016, -0.004), (0.016, 0.004)], 9, 'noir', fond=True); P.moule('bras_tablette', M)
    M = Maille(); M.plaque(contour(0.120, 0.120, 0.012, 2), 0.004, 'noir', 0.0014, dens=0.9); P.moules['hp'] = M; P.peintures['hp'] = lambda d: d.trous(-0.05, -0.05, 0.05, 0.05, 0.0062, 0.0020, (0, 0, 0.050))
    M = Maille(); M.tour([(0.026, 0), (0.026, 0.005), (0.021, 0.008), (0.018, 0.002)], 14, 'noir', use=[0, 0.5, 0.2]); M.tour([(0.017, 0.001), (0.012, 0.009), (0.004, 0.011)], 10, 'noirmat'); P.moule('aerateur', M)
    M = Maille(); M.tube([(0, 0, -0.030), (0, 0.004, 0.034), (0, 0.030, 0.044), (0, 0.090, 0.045), (0, 0.116, 0.034), (0, 0.120, -0.030)], (0.010, 0.010, 0.0115, 0.0115, 0.010, 0.010), (0.010, 0.010, 0.0115, 0.0115, 0.010, 0.010), 8, 'noir', X, False); P.moule('poignee', M)
    # pochette à cartes : filet et feuilles qui dépassent
    M = Maille(); M.plaque(contour(0.30, 0.150, 0.006, 1), 0.004, 'noir', 0.0015, dens=0.5); G = [[(x, y, 0.004 + 0.032 * math.sin(math.pi * (0.5 + 0.5 * (x / 0.15) * 0)) * (1 - (abs(x) / 0.15) ** 4) * k) for x in np.linspace(-0.145, 0.145, 7)] for y, k in ((-0.070, 0.5), (-0.02, 1.0), (0.045, 1.0))]; M.nappe(G, 'sangle', dens=0.8); P.moules['pochette'] = M
    M = Maille(); M.plaque(contour(0.205, 0.140, 0, 1), 0.007, 'papier', 0.0006, dens=0.8); P.moules['feuilles'] = M; P.peintures['feuilles'] = lambda d: [d.rect(-0.09, 0.050, 0.02, 0.058, (60, 62, 70))] + [d.rect(-0.09, 0.040 - k * 0.011, -0.09 + 0.05 + 0.12 * ((k * 37) % 10) / 10, 0.043 - k * 0.011, (120, 122, 130)) for k in range(9)]
    for s, g in ((-1, 'G'), (1, 'D')):
        h = repere((s * 0.955, -0.4235, -0.400), X, (0, 0.03, -1)); P.pose('tiller', h, P.piece('tiller' + g, 'rot', h, Z, (0, 0, 0), 75, -75, None, None, pos=0.5)); P.texte(h, 'TRAIN AVANT', 0, 0.082, 0.0040, gras=700)
        h = repere((s * 0.985, -0.4245, -0.205), X, (0, 0, -1)); P.pose('masque', h); P.texte(h, 'OXYGÈNE', 0, 0.060, 0.0060, gras=700, z=0.0066); P.texte(h, 'PRESSER ET TIRER', 0, -0.062, 0.0032, z=0.0066)
        h = repere((s * 0.965, -0.4225, -0.045), X, (0, 0, -1)); P.pose('porte_gobelet', h)
        if s < 0: P.pose('gobelet', h @ T(0.003, 0.002, 0.004) @ R(Z, 30))
        h = repere((s * 0.990, -0.4225, 0.200), X, (0, 0, -1)); P.pose('hp', h); P.pose('aerateur', repere((s * 0.915, -0.4235, -0.690), X, (0, 0.05, -1)))
        # tablette de navigation, tournée vers le pilote
        o = np.array((s * 0.905, -0.300, -0.575)); v = np.array((-s * 0.70, 0.42, 0.62)); x = np.cross((0, 1, 0), v); tb = repere(o, x, np.cross(v, x)); P.pose('tablette', tb); P.pose('bras_tablette', tb); P.ecran('tablette', tb, 0.196, 0.138, z=0.0094)
        # poignées de maintien au-dessus des vitres latérales, manivelle de la vitre
        P.pose('poignee', repere((s * 0.812, 0.376, -0.205), _nn((-s * 0.40, 0.92, 0)), (s * 0.30, 0.05, 1)) @ R(X, 0))
        w = repere((s * 1.166, -0.62, 0.55), (0, 0, s), Y)
        w = repere((s * 0.850, -0.545, 0.12), (0, 0, s), (0, 1, 0)); w = w if w[0, 2] * s < 0 else w @ R(Y, 180); P.pose('pochette', w); P.pose('feuilles', w @ T(0.02, 0.040, 0.010) @ R(Z, 4 * s)); P.pose('feuilles', w @ T(-0.03, 0.028, 0.018) @ R(Z, -3 * s))


matiere('cafe', (38, 22, 14), None, 0.1, 0, (0.12, 0), 0.0)
consoles()


def divers():
    # compas de secours au sommet du montant central
    M = Maille(); M.boite((0, 0, 0.026), (0.074, 0.058, 0.052), 'noir', 0.005, rayon=0.012, n=2, dens=0.9); M.boite((0, 0.040, 0.010), (0.018, 0.040, 0.012), 'alu', 0.002, dens=0.6); P.moule('compas', M); h = repere((0, 0.352, -0.700), X, (0, 1, -0.05)); P.pose('compas', h); P.ecran('compas', h, 0.054, 0.032, z=0.0525)
    for x in (-0.024, 0.024): P.pose('fixation', h @ T(x, -0.0215, 0.052) @ E(0.55, 0.55, 1))
    P.texte(h, 'COMPAS', 0, 0.0205, 0.0030, z=0.0525)
    # essuie-glaces, dehors, couchés au bas des pare-brise
    for s, g in ((1, 'G'), (-1, 'D')):
        W = VIT[0]; n = _nn(np.cross(W[1] - W[0], W[2] - W[0])); n = n if n @ W.mean(0) > 0 else -n; x = _nn(W[0] - W[1]); y = np.cross(n, x); y = y if y[1] > 0 else -y; o = W[1] * 0.93 + W[0] * 0.07 - y * 0.030 + n * 0.030
        m = repere(o * (s, 1, 1), x * (s, 1, 1), y * (s, 1, 1)); sg = 1 if m[2, 2] < 0 else -1
        M = Maille(); M.tube([(0, 0, 0), (0.10, 0.010, 0.014 * sg), (0.34, 0.030, 0.008 * sg)], (0.010, 0.008, 0.005), (0.006, 0.005, 0.004), 5, 'noirmat', Y, dens=0.4); M.boite((0.36, 0.030, 0.000), (0.52, 0.012, 0.012), 'noirmat', 0.002, dens=0.3); M.boite((0, 0, 0.004 * sg), (0.040, 0.034, 0.020), 'noirmat', 0.004, dens=0.4); P.fixe('essuie' + g, M, m, None, petit=True, piece=P.piece('essuie' + g, 'rot', m, Z, (0, 0, 0), 0, 62, pos=0))
    # rampe lumineuse sous la casquette (éclairage du tableau)
    M = Maille(); M.boite((0, 0, 0), (0.56, 0.006, 0.010), 'lampe', 0.001, dens=0.2)
    for c in M.cartes: c['lampe'] = 1
    P.moule('rampe', M)
    for x in (-0.62, 0.62): P.pose('rampe', T(x, -0.203, -0.680) @ E(0.68, 1, 1))
    M = Maille(); M.boite((0, 0, 0), (0.78, 0.004, 0.008), 'lampe', 0.001, dens=0.2)
    for c in M.cartes: c['lampe'] = 1
    P.moule('rampe2', M); P.pose('rampe2', T(0, -0.186, -0.640))


divers()


# ===================================================================== 8. volants, palonniers, sièges
def volants():
    M = Maille(); M.sym = True
    M.boite((0, 0, 0), (0.112, 0.084, 0.058), 'noir', 0.009, rayon=0.016, n=2, dens=0.9)
    M.plaque(contour(0.074, 0.050, 0.004, 1), 0.003, 'panneau', 0.0008, z0=0.0290)
    for s in (-1, 1):
        L = [(s * 0.040, -0.010, 0.0), (s * 0.090, -0.020, 0.004), (s * 0.135, -0.012, 0.008), (s * 0.160, 0.022, 0.012), (s * 0.168, 0.066, 0.014), (s * 0.160, 0.106, 0.008), (s * 0.150, 0.128, 0.000)]
        L = lisse(L, 10); M.tube(L, [0.0130, 0.0130, 0.0135, 0.0150, 0.0165, 0.0172, 0.0172, 0.0168, 0.0165, 0.0140], [0.0170, 0.0165, 0.0165, 0.0175, 0.0195, 0.0205, 0.0205, 0.0205, 0.0190, 0.0160], 9, 'cuir', Z, dens=0.9)
        M.boite((s * 0.151, 0.123, 0.010), (0.030, 0.026, 0.026), 'noir', 0.006, rayon=0.007, n=2); M.boite((s * 0.151, 0.127, 0.026), (0.012, 0.014, 0.006), 'ivoire' if s < 0 else 'rouge', 0.0015, '-z'); M.boite((s * 0.136, 0.110, 0.021), (0.010, 0.010, 0.010), 'rouge' if s < 0 else 'ivoire', 0.002, '-z')
    P.moule('volant', M)
    M = Maille(); M.tube([(0, 0, -0.026), (0, -0.030, -0.062), (0, -0.10, -0.092), (0, -0.80, -0.150)], (0.030, 0.034, 0.030, 0.030), (0.030, 0.034, 0.030, 0.030), 12, 'noir', X, False, dens=0.5); P.moule('manche', M)
    M = Maille(); n = 6; M.tour([(0.090 - 0.045 * k / n + (0.008 if k % 2 else -0.004), 0.115 * k / n) for k in range(n + 1)], 14, 'noirmat', dens=0.4, tete=False); P.moule('soufflet', M)
    for s, g in ((-1, 'G'), (1, 'D')):
        h = repere((s * 0.53, -0.462, -0.500), X, (0, 0.96, -0.28)); a = P.piece('manche' + g, 'rot', T(s * 0.53, -1.18, -0.60), X, (0, 0, 0), -6.5, 6.5, None, None, pos=0.5, etat='profondeur'); b = P.piece('volant' + g, 'rot', h, Z, (0, 0, 0), 62, -62, None, None, pos=0.5, parent=a, etat='ailerons')
        P.pose('volant', h, b); P.pose('manche', T(s * 0.53, -0.462, -0.500), a); P.pose('soufflet', repere((s * 0.53, -1.22, -0.655), X, (0, 0, -1)))
        for k, t in enumerate(('LISTE DE VÉRIFICATIONS', 'TRAIN — VOLETS — FREINS', 'CEINTURES — PHARES')): P.texte(h, t, 0, 0.013 - k * 0.012, 0.0036 if k == 0 else 0.0031, z=0.0324, gras=700, piece=b, larg=0.066)


def palonniers():
    M = Maille(); M.boite((0, 0, 0), (0.108, 0.150, 0.016), 'alu', 0.004, rayon=0.012, n=2, dens=0.7); M.boite((0, -0.080, 0.014), (0.108, 0.020, 0.030), 'alu', 0.004, dens=0.5); M.tube([(0, 0.02, -0.008), (0, -0.10, -0.10), (0, -0.20, -0.12)], 0.014, 0.014, 6, 'noirmat', X, False, dens=0.3)
    P.moule('pedale', M); P.peintures['pedale'] = lambda d: [d.ligne([(-0.043, y), (0.043, y)], 0.0060, (30, 30, 32), creux=0.0006, rug=0.9, metal=0) for y in np.linspace(-0.058, 0.058, 9)]
    for s, g in ((-1, 'G'), (1, 'D')):
        for t, c in ((-1, 'g'), (1, 'd')): h = repere((s * 0.53 + t * 0.105, -0.975, -0.905), X, (0, 0.86, -0.50)); P.pose('pedale', h, P.piece('pedale' + g + c, 'trans', h, (0, 0.25 * 0, 1), (0, 0, 0), -0.045 * t, 0.045 * t, None, None, pos=0.5, etat='palonnier'))


def sieges():
    A = Maille(); A.sym = True                        # tout le siège, origine au milieu de l’assise, z vers l’arrière du dossier
    # assise
    Q = Maille(); Q.coussin(0.47, 0.46, 0.105, 'siege', 0.012, nx=5, ny=5, creuse=0.030, dens=0.55, lum=0.5); A.ajoute(Q, repere((0, -0.105, 0.0), X, (0, 0.06, -1)))
    for s in (-1, 1): Q = Maille(); Q.coussin(0.075, 0.45, 0.060, 'coussin_cote', 0.012, nx=2, ny=3, dens=0.5, lum=0.5, doux=True); A.ajoute(Q, repere((s * 0.232, -0.050, 0.0), X, (0, 0.06, -1)))
    # dossier : panneau central en peau de mouton, bourrelets latéraux, appui-tête
    do = repere((0, 0.315, 0.245), (-1, 0, 0), (0, 1, 0.16))          # z vers l’avant : le dossier regarde la planche
    Q = Maille(); Q.coussin(0.37, 0.64, 0.060, 'mouton', 0.022, nx=5, ny=7, doux=True, creuse=0.022, dens=0.6, lum=0.6, plis=0.002); A.ajoute(Q, do @ T(0, 0, 0.020))
    for s in (-1, 1): Q = Maille(); Q.coussin(0.095, 0.62, 0.085, 'coussin_cote', 0.022, nx=3, ny=5, dens=0.5, lum=0.5, doux=True); A.ajoute(Q, do @ T(s * 0.205, 0, 0.012))
    Q = Maille(); Q.coussin(0.29, 0.180, 0.050, 'coussin_cote', 0.026, nx=6, ny=5, creuse=0.008, dens=0.6, lum=0.6, doux=True); A.ajoute(Q, do @ T(0, 0.425, 0.012)); Q = Maille(); Q.boite((0, 0.425, 0.0), (0.284, 0.174, 0.030), 'coussin_cote', 0.012, rayon=0.05, n=2, dens=0.5, lum=0.5); A.ajoute(Q, do); Q = Maille(); Q.boite((0, 0.330, 0.0), (0.10, 0.09, 0.016), 'chrome', 0.004, dens=0.4); A.ajoute(Q, do)
    # coque arrière et piètement
    Q = Maille(); f = lambda l, h, z, c=0: np.column_stack([contour(l, h, 0.06, 3, 0, c), np.full(16, z)]); Q.anneaux([f(0.36, 0.60, -0.085), f(0.46, 0.68, -0.070), f(0.50, 0.70, -0.020), f(0.49, 0.69, 0.020)], 'coquesiege', 'pbb', fond=True, dens=0.45, lum=0.5, use=[0.4, 0.5, 0.2]); A.ajoute(Q, do)
    Q = Maille(); Q.boite((0, -0.150, 0.01), (0.46, 0.075, 0.44), 'coquesiege', 0.012, dens=0.4, lum=0.4); Q.boite((0, -0.310, 0.02), (0.20, 0.28, 0.26), 'coquesiege', 0.012, dens=0.3, lum=0.4); Q.boite((0, -0.436, 0.02), (0.40, 0.016, 0.60), 'alu', 0.003, dens=0.25, lum=0.4); A.ajoute(Q)
    # accoudoirs
    for s in (-1, 1): Q = Maille(); Q.boite((s * 0.292, 0.150, 0.02), (0.058, 0.040, 0.300), 'cuir', 0.012, rayon=0.012, n=2, dens=0.6, lum=0.6); Q.tube([(s * 0.292, 0.135, 0.13), (s * 0.280, 0.14, 0.24), (s * 0.255, 0.15, 0.27)], 0.016, 0.016, 6, 'alu', Y, dens=0.4, lum=0.4); A.ajoute(Q)
    # harnais : deux bretelles, ceinture, boucle ronde
    for s in (-1, 1):
        ch = lisse([app(do, (s * 0.075, 0.345, 0.030)), app(do, (s * 0.085, 0.26, 0.098)), app(do, (s * 0.090, 0.05, 0.082)), app(do, (s * 0.075, -0.18, 0.094)), app(do, (s * 0.030, -0.265, 0.135))], 9); Q = Maille(); Q.tube(ch, 0.0235, 0.0022, 4, 'sangle', X, False, dens=0.8, lum=0.5, sec=[(-1, -1), (1, -1), (1, 1), (-1, 1)]); A.ajoute(Q)
        ch = lisse([(s * 0.262, -0.055, 0.12), (s * 0.215, 0.012, 0.07), (s * 0.13, 0.012, 0.055), (s * 0.03, 0.010, 0.062)], 6); Q = Maille(); Q.tube(ch, 0.0025, 0.0235, 4, 'sangle', Y, False, dens=0.8, lum=0.5, sec=[(-1, -1), (1, -1), (1, 1), (-1, 1)]); A.ajoute(Q)
    Q = Maille(); Q.tour([(0.026, 0), (0.030, 0.006), (0.028, 0.014), (0.016, 0.018)], 12, 'metal', use=[0, 0.5, 0.5]); A.ajoute(Q, repere((0, 0.018, 0.060), X, (0, 0.35, -0.9)))
    for s in (-1, 1): P.fixe('siege', A, T(s * 0.53, -0.775, -0.02 + (0.10 if s < 0 else 0.0)), None)


matiere('coussin_cote', (44, 46, 50), 'Leather037', 0.2, 0.6, (0.55, 0.3), 0.0006, usure=((90, 88, 84), 0.3), sale=0.3)
volants(); palonniers(); sieges(); montants()
# étiquettes du plafonnier : lues à plus d’un mètre, elles sont gravées plus grand
for t in P.textes:
    if 't' in t and t['m'][1, 3] > 0.45 and t['t'][0] != '§' and t['h'] < 0.0042: t['h'] *= 1.32 if t['h'] < 0.0034 else 1.15
P.facteur = {'coque': 0.62, 'casquette': 1.0, 'cloison': 0.62, 'caisson': 0.75, 'plancher': 0.75, 'extincteur': 0.5, 'planche_fond': 0.8, 'tiller': 0.6, 'masque': 0.7, 'porte_gobelet': 0.6, 'siege': 0.85, 'bandeau_corps': 0.7, 'pylone_corps': 0.85,
             'fac_*': 1.75, 'cadre_*': 1.45, 'clavier*': 1.5, 'plf_*': 1.15, 'volant': 1.3, 'bloc_manettes': 1.0, 'tete_*': 1.3, 'selecteur*': 1.5, 'molette*': 1.5, 'rheostat': 1.5, 'bascule*': 1.5, 'levier_*': 1.4}
# parois bâties vers l’extérieur : on les retourne vers la cabine (étape « sens » pour vérifier)
for k in 'coque cielG cielD paroiG paroiD plafond_ar flanc_arG flanc_arD bloc_manettes tablier fente_gaz tete_gaz2 tete_gaz4 fente_cote tete_volets joueG joueD'.split(): P.moules[k].retourner()
# joints de garniture : ce qui manque le plus à une paroi nue
for g, s in (('G', -1), ('D', 1)):
    for z in (-0.62, -0.10, 0.36): joint(P, 'paroi' + g, Z, z, lambda p: p[1] > -0.44, 0.0016, 0.0)
    for z in (-0.42, 0.10, 0.62): joint(P, 'paroi' + g, Z, z, lambda p: p[1] < -0.44, 0.0020, 0.15)
    joint(P, 'paroi' + g, Y, -0.70, None, 0.0020)
    joint(P, 'flanc_ar' + g, Z, 0.56, None, 0.0020, 0.13); joint(P, 'flanc_ar' + g, Z, 0.86, None, 0.0020, 0.13); joint(P, 'flanc_ar' + g, Y, 0.075, None, 0.0020)
    joint(P, 'ciel' + g, Z, -0.335, lambda p: abs(p[0]) > 0.40, 0.0018, 0.11); joint(P, 'ciel' + g, Z, 0.24, None, 0.0018, 0.13); joint(P, 'ciel' + g, Z, 0.70, None, 0.0018, 0.13)


# ===================================================================== étapes
VUES = {   # position, cap, tangage, fov vertical
    'pilote': (OEIL, 0, -9.5, 48), 'plafond': (OEIL, 26, 40, 62), 'pylone': (OEIL, 42, -44, 60), 'droite': (OEIL, 72, -12, 62), 'gauche': (OEIL, -62, -14, 62), 'arriere': ((-0.35, 0.05, -0.35), 160, -8, 70),
    'large': ((0, 0.10, 0.75), 0, -10, 72), 'planche': ((-0.42, -0.20, -0.18), 0, -12, 42), 'train': ((0.08, -0.22, -0.40), 10, -14, 45), 'bas': (OEIL, 0, -52, 62)}


if __name__ == '__main__': etapes(P, VUES, meta={'oeil': {'x': -0.53, 'y': 0.025, 'z': -0.02, 'fov': 50, 'tangage': -7.5}})
