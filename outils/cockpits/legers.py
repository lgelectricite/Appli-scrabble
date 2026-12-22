"""
Ciel d’Azur — pièces partagées par les deux postes d’avion léger (leger.py : la Cigale ; voltige.py : le Mistral).

Instruments ronds profonds, boutons poussoirs de moteur, palonniers, harnais, sièges, bouches d’air, voyants.
Même convention que commun.py : base en z = 0, z sort de la surface, y vers le haut.
"""
from commun import *

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)


def nn(v): v = np.asarray(v, float); return v / np.linalg.norm(v)


def lisse(P0, n):
    """courbe de Catmull-Rom passant par les points, n points"""
    P0 = np.asarray(P0, float); k = len(P0) - 1; out = []
    for t in np.linspace(0, k, n):
        i = min(int(t), k - 1); f = t - i; a, b, c, d = P0[max(i - 1, 0)], P0[i], P0[i + 1], P0[min(i + 2, k)]
        out.append(0.5 * ((2 * b) + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3))
    return np.array(out)


def reechantillonner(pts, n, ferme=True):
    """n points à pas régulier le long d’une ligne (fermée ou non)"""
    p = np.asarray(pts, float); p = np.concatenate([p, p[:1]]) if ferme else p; d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    t = np.linspace(0, d[-1], n + 1)[:-1] if ferme else np.linspace(0, d[-1], n); return np.stack([np.interp(t, d, p[:, k]) for k in range(p.shape[1])], 1)


def cadran_creux(P, m, nom, x, y, d=0.079, h=0.0085, n=28, titre=None, vis=True, ecran=True, bride=False):
    """instrument rond à l’ancienne : lunette haute, verre en retrait, cadran au fond ; bride : platine carrée à coins coupés"""
    k = 'cad_%d%s' % (round(d * 1e4), 'b' if bride else ''); r = d / 2; q = m @ T(x, y, 0)
    if k not in P.moules:
        M = Maille(); f = lambda a, z: np.column_stack([cercle(a, n), np.full(n, z)])
        if bride: M.plaque(arrondir([(-r * 1.20, -r * 0.62), (-r * 0.62, -r * 1.20), (r * 0.62, -r * 1.20), (r * 1.20, -r * 0.62), (r * 1.20, r * 0.62), (r * 0.62, r * 1.20), (-r * 0.62, r * 1.20), (-r * 1.20, r * 0.62)], 0.002, 1), 0.0020, 'noir', 0.0006, dens=0.9)
        M.anneaux([f(r * 1.150, 0.0), f(r * 1.140, h * 0.62), f(r * 1.085, h), f(r * 1.035, h), f(r * 1.005, h * 0.72), f(r * 0.985, 0.0012)], 'lunette', use=[0.2, 0.7, 0.5, 0.2, 0], dens=1.0); P.moule(k, M)
    P.pose(k, q)
    if ecran: P.ecran(nom, q, d, d, z=0.0014, rond=True, passif=True)
    if vis:
        for a in (45, 135, 225, 315): P.texte(q, '§vis', math.cos(rad(a)) * r * 1.37, math.sin(rad(a)) * r * 1.37, max(0.0044, d * 0.07), (30, 31, 32), lum=0, angle=a * 1.7, z=0.0022 if bride else 0.0004)
    if titre: P.texte(q, titre, 0, r * 1.15 + 0.0042, 0.0026)
    return q


def moules_legers(P):
    """petites pièces communes aux deux avions"""
    # tirette de moteur : tige chromée et bouton ; le collier reste sur la planche
    M = Maille(); M.tour([(0.0135, 0), (0.0130, 0.0060), (0.0100, 0.0095), (0.0065, 0.0100)], 12, 'alu', use=[0.4, 0.6, 0.3], tete=False); P.moule('collier', M)
    M = Maille(); M.tour([(0.0048, -0.02), (0.0048, 0.030)], 8, 'chrome', tete=False, dens=0.6); M.tour([(0.0060, 0.028), (0.0165, 0.034), (0.0190, 0.041), (0.0186, 0.050), (0.0150, 0.0555), (0.0090, 0.0570)], 16, 'noir', use=[0, 0.3, 0.7, 0.8, 0.5]); P.moule('tirette_gaz', M)
    M = Maille(); M.tour([(0.0042, -0.02), (0.0042, 0.028)], 8, 'chrome', tete=False, dens=0.6); M.tour([(0.0060, 0.026), (0.0150, 0.029), (0.0158, 0.033), (0.0158, 0.045), (0.0125, 0.049)], 24, 'rouge', creneaux=6, k=0.13, de=(1, 3), use=[0, 0.4, 0.7, 0.9]); M.tour([(0.0046, 0.049), (0.0040, 0.052)], 8, 'chrome', dens=0.5); P.moule('tirette_melange', M)
    M = Maille(); M.tour([(0.0036, -0.02), (0.0036, 0.022)], 7, 'chrome', tete=False, dens=0.6); M.tour([(0.0050, 0.020), (0.0108, 0.023), (0.0112, 0.034), (0.0085, 0.038)], 12, 'noir', use=[0.2, 0.6, 0.9]); P.moule('tirette_noire', M)
    # interrupteur à bascule large, façon tableau d’avion école
    M = Maille(); M.cadre(contour(0.0170, 0.0300, 0.0015, 1), contour(0.0128, 0.0250, 0.0008, 1), 0.0026, 0.0024, 'noir', 0.0008, biseau=0.0006, dens=0.8); P.moule('bascule_cadre', M)
    for n, k in (('large_blanc', 'ivoire'), ('large_rouge', 'rouge')):
        M = Maille(); f = lambda y, z: [(-0.0060, y, z), (0.0060, y, z)]
        M.nappe([f(-0.0122, -0.0010), f(-0.0122, 0.0010), f(-0.0108, 0.0034), f(0.0, 0.0022), f(0.0108, 0.0070), f(0.0122, 0.0060), f(0.0122, -0.0010)], k, dens=0.9, use=0.45)
        for s in (-1, 1):
            c = M.carte(k, 0.6); b = [M.som((s * 0.0060, y, z)) for y, z in ((-0.0122, -0.001), (-0.0122, 0.0010), (-0.0108, 0.0034), (0.0, 0.0022), (0.0108, 0.0070), (0.0122, 0.0060), (0.0122, -0.001))]
            for i in range(1, 6): M.face((b[0], b[i], b[i + 1]) if s < 0 else (b[0], b[i + 1], b[i]), [M.v[j][1:] for j in ((b[0], b[i], b[i + 1]) if s < 0 else (b[0], b[i + 1], b[i]))], c)
        P.moule(n, M)
    # bouche d’air ronde orientable
    M = Maille(); M.tour([(0.034, 0), (0.034, 0.006), (0.028, 0.012), (0.025, 0.006)], 18, 'noir', use=[0.3, 0.6, 0.2], tete=False); M.tour([(0.0245, 0.002), (0.022, 0.012), (0.014, 0.018), (0.012, 0.013)], 16, 'noir', use=[0.2, 0.6, 0.5], mats=['noir', 'noir', 'noirmat'], tete='noirmat'); P.moule('bouche_air', M)
    # clé de contact
    M = Maille(); M.tour([(0.0135, 0), (0.0130, 0.0030), (0.0095, 0.0042)], 16, 'metal', use=[0.4, 0.4]); P.moule('barillet', M)
    M = Maille(); M.boite((0, 0, 0.010), (0.0022, 0.0080, 0.0140), 'metal', 0.0004, '-z', dens=0.7); M.tour([(0.0115, 0.0), (0.0105, 0.0035)], 12, 'metal'); M.v = [(x, y, z) for x, y, z in M.v]; P.moule('cle_tige', M)
    M = Maille(); M.boite((0, 0, 0.026), (0.0030, 0.0190, 0.0220), 'noir', 0.0008, rayon=0.006, n=2, dens=0.8); P.moule('cle_tete', M)
    # voyant rond et sa bague
    M = Maille(); M.tour([(0.0082, 0), (0.0080, 0.0030), (0.0062, 0.0040)], 12, 'chrome', use=[0.2, 0.3], tete=False); P.moule('bague_voyant', M)
    M = Maille(); M.tour([(0.0062, 0.0030), (0.0050, 0.0062), (0.0022, 0.0074)], 12, 'voyant', lampe=3, dens=0.7)
    for c in M.cartes: c['lampe'] = 3
    P.moule('verre_voyant', M)


def voyant_rond(P, m, nom, x, y, coul, titre=None, t=0.0024, dy=-0.0125):
    q = m @ T(x, y, 0); P.pose('bague_voyant', q); P.pose('verre_voyant', q, P.piece(nom, 'voyant', coul=[round(v / 255, 3) for v in coul]))
    for k, l in enumerate((titre or '').split('|')): P.texte(q, l, 0, dy - k * t * 1.5, t)


def large(P, m, nom, x, y, titre, cle=None, pos=1, rouge=False, t=0.0026):
    """interrupteur large à deux crans : y+ = marche"""
    q = m @ T(x, y, 0); P.pose('bascule_cadre', q); P.pose('large_rouge' if rouge else 'large_blanc', q @ T(0, 0, 0.0016), P.piece(nom, 'rot', q, X, (0, 0, -0.004), 0, 22, cle, None, pos=pos))
    for k, l in enumerate(titre.split('|')): P.texte(q, l, 0, -0.0190 - k * t * 1.45, t)


def cle_contact(P, m, x, y):
    """clé d’allumage à cinq crans"""
    q = m @ T(x, y, 0); P.pose('barillet', q); a0, pas = 60, 30
    p = P.piece('cle.contact', 'rot', q, Z, (0, 0, 0), a0, a0 - 4 * pas, 'magnetos', None, pos=0.75, valeurs={'gauche': 0.5, 'droite': 0.25, 'deux': 0.75}); P.pose('cle_tige', q, p); P.pose('cle_tete', q, p)
    for k, l in enumerate(('ARRÊT', 'D', 'G', 'G+D', 'DÉM')):
        a = rad(90 + a0 - k * pas); P.trait(q, [(math.cos(a) * 0.0148, math.sin(a) * 0.0148), (math.cos(a) * 0.0176, math.sin(a) * 0.0176)], 0.0007); P.texte(q, l, math.cos(a) * (0.0205 + 0.0011 * len(l)), math.sin(a) * 0.0215, 0.0024)


def boudin(M, l, h, e, mat, r=0.035, bombe=0.014, creuse=0.0, n=3, dens=0.8, lum=0.6, plis=0.0):
    """coussin aux coins ronds : flanc droit, bourrelet en quart de cercle, dessus bombé et marqué par l’usage (creuse), base ouverte en z = 0"""
    m = min(l, h) / 2; re = min(0.46 * e, 0.7 * m); B = []
    def rang(d, z): B.append([(x, y, z + (plis * math.sin(y * 34) if z > e * 0.9 else 0)) for x, y in contour(l - 2 * d, h - 2 * d, max(r - d * 0.6, 0.004, (m - d) * 0.35), n)])
    rang(0.006, 0.0); rang(0.0, e * 0.30)
    for a in (0, 35, 65, 90): rang(re * (1 - math.cos(rad(a))), e - re + re * math.sin(rad(a)))
    for q, p in ((0.35, 0.55), (0.62, 0.85), (0.86, 1.0)): rang(re + (m - re) * q, e + bombe * p - creuse * p ** 2)
    M.anneaux(B, mat, 'bbbbbppp', tete=True, dens=dens, lum=lum); return M


def pedales(P, x, y, z, ec=0.095, g='G', incl=(0, 0.88, -0.47)):
    if 'pedale' not in P.moules:
        M = Maille(); M.boite((0, 0, 0), (0.088, 0.118, 0.012), 'alu', 0.003, rayon=0.010, n=2, dens=0.8); M.tube([(0, 0.01, -0.006), (0, -0.07, -0.05), (0, -0.16, -0.06)], 0.010, 0.010, 7, 'metal', X, False, dens=0.4); M.tube([(-0.05, -0.052, 0.004), (0.05, -0.052, 0.004)], 0.009, 0.009, 8, 'metal', Y, dens=0.4); P.moule('pedale', M)
        P.peintures['pedale'] = lambda d: [d.ligne([(-0.036, v), (0.036, v)], 0.0050, (28, 28, 30), creux=0.0006, rug=0.9, metal=0) for v in np.linspace(-0.046, 0.046, 8)]
    for t, c in ((-1, 'g'), (1, 'd')): h = repere((x + t * ec, y, z), X, incl); P.pose('pedale', h, P.piece('pedale' + g + c, 'trans', h, Z, (0, 0, 0), -0.045 * t, 0.045 * t, None, None, pos=0.5, etat='palonnier'))


RUBAN = [(-1, -1), (1, -1), (1, 1), (-1, 1)]


def sangle(M, pts, l=0.0235, ref=X, mat='sangle', n=0, ep=0.0016, dens=0.9):
    """ruban plat le long des points ; ref : direction de la largeur"""
    M.tube(lisse(pts, n) if n else pts, l, ep, 4, mat, ref, True, dens=dens, lum=0.5, sec=RUBAN)


def ruban_marge(P, moule, *a, **k): joint(P, moule, *a, **k)


def lampe_rampe(P, nom, l, h=0.006, e=0.010, code=1):
    M = Maille(); M.boite((0, 0, 0), (l, h, e), 'lampe', 0.001, dens=0.2)
    for c in M.cartes: c['lampe'] = code
    P.moule(nom, M)


def lancer(P, VUES, YEUX, meta, pos_sonde):
    """étapes de commun.py, avec les yeux de ce poste pour « sens »"""
    if sys.argv[1:2] == ['sens']: P.stats(); P.ranger(); sens(P, YEUX, int(dict(q.split('=') for q in sys.argv[2:] if '=' in q).get('n', 6000)))
    else: etapes(P, VUES, meta=meta, qualite={'couleur': 96, 'matiere': 94, 'jour': 95, 'nuit': 95, 'reflets': 90}, pos_sonde=pos_sonde)          # peu d’images par poste : la place est là, autant la donner aux matières
