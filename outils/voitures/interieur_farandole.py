"""
Corniche — habitacle de la Farandole, cabriolet des années soixante : planche de noyer verni, cinq cadrans à aiguille, volant de bois à trois branches
d’aluminium, cuir havane, capote ouverte. Voir habitacle.py pour les étapes ; la tôle peinte (capot, haut des portes, planche) et le cadre du pare-brise sont ceux de la
carrosserie : ils suivent la teinte choisie. Ses cadrans, sa colonne et son petit rétroviseur s’effacent (FICHES.farandole.efface) au profit de ceux d’ici.
"""
from habitacle import *

OEIL = (-0.33, 1.06, 0.42)
K = dict(gain=4.2, sol=0.315, tangage=-7, lunette_z=1.45, portee=0.40, secteurs=[(0, 360, 0)], commodo=0.150,
    miroir={'lunette': [0, 0, 0.01, 0.01, 1.4, 0.005], 'cotes': [0, 0, 0, 0, 0], 'tetes': [[0.33, -0.16, 0.36, 0.22, 0.07, 0.05, 0.6], [-0.33, -0.16, 0.36, 0.22, 0.07, 0.05, 0.6], [0.0, -0.32, 0.60, 0.70, 0.19, 0.05, 0.35]], 'ouvert': -0.14},
    base=[(0, -0.243, -0.938), (0.2, -0.246, -0.925), (0.4, -0.253, -0.882), (0.5, -0.260, -0.848), (0.58, -0.265, -0.812)], entete=[(0, 0.172, -0.718), (0.2, 0.170, -0.706), (0.4, 0.160, -0.668), (0.5, 0.152, -0.640), (0.55, 0.146, -0.622)],
    ceinture=[(-0.72, 0.560, -0.262), (-0.62, 0.588, -0.280), (-0.56, 0.597, -0.284), (0.0, 0.597, -0.284), (0.32, 0.590, -0.274), (0.42, 0.565, -0.264), (0.48, 0.515, -0.262)])
H = Habitacle('farandole', OEIL, K); P = H.P
matiere('noyer', (88, 45, 21), 'Wood066', 0.42, 0.95, (0.20, 0.10), 0.00002, usure=((136, 86, 48), 0.25), sale=0.30, alea=0.02)                # placage verni
matiere('noyer2', (84, 43, 20), 'Wood066', 0.30, 0.85, (0.24, 0.10), 0.00002, usure=((122, 74, 40), 0.4), sale=0.25, alea=0.02)               # jante, polie par les mains
matiere('havane', (104, 60, 36), 'Leather026', 0.20, 0.35, (0.48, 0.14), 0.00016, usure=((140, 94, 62), 0.45), sale=0.50, alea=0.05)
matiere('havane2', (92, 52, 31), 'Leather037', 0.16, 0.35, (0.52, 0.14), 0.00016, usure=((126, 84, 54), 0.4), sale=0.50, alea=0.05)
matiere('ivoire', (196, 184, 156), 'PaintedMetal006', 0.30, 0.10, (0.30, 0.12), 0.00001, usure=((150, 142, 124), 0.4), sale=0.40, alea=0.02)
matiere('moquette', (70, 46, 32), 'Carpet012', 0.20, 1.0, (0.97, 0.08), 0.0018, sale=0.5)
matiere('bakelite', (18, 17, 17), None, 0.1, 0, (0.22, 0.0), 0.0, sale=0.2)
matiere('alu', (176, 178, 180), 'Metal009', 0.22, 0.45, (0.30, 0.15), 0.00001, metal=1.0, usure=((205, 206, 208), 0.3))
matiere('email', (26, 25, 24), None, 0.1, 0, (0.40, 0), 0.0)
matiere('bas', (58, 40, 30), 'Leather037', 0.20, 0.25, (0.72, 0.1), 0.00014, sale=0.4)
PENCHE = np.eye(4); PENCHE[0, 1] = 0.30                      # lettres penchées, comme un monogramme
xo = H.xo; IV = (240, 230, 206)


def zf(x): return -0.590 + 0.100 * np.asarray(x) ** 2                                # tôle peinte de la planche, plate de y −0,26 à −0,40


def planche():
    # tableau de noyer rapporté sur la tôle : coins arrondis, jonc chromé, chant sombre
    x0, x1, y0, y1, r = -0.548, 0.112, -0.2705, -0.3985, 0.034; t = np.linspace(0, 1, 6)[:-1]; a = r * (1 - np.cos(t * np.pi / 2)); X_ = np.concatenate([x0 + a, np.linspace(x0 + r, x1 - r, 11), (x1 - a)[::-1]]); d = np.minimum(X_ - x0, x1 - X_); h = np.where(d < r, r - np.sqrt(np.maximum(r * r - (r - d) ** 2, 0)), 0)
    M = Maille(); M.nappe([[(x, y0 - k - (y0 - y1 - 2 * k) * v, float(zf(x)) + 0.0045) for x, k in zip(X_, h)] for v in (0, 0.5, 1)], 'noyer', dens=1.5, lum=1.2); H.fixe('placage', M, vers=(0, -0.3, 0))
    o = [(x, y0 - k, float(zf(x))) for x, k in zip(X_, h)] + [(x, y1 + k, float(zf(x))) for x, k in list(zip(X_, h))[::-1]]; o = [p for i, p in enumerate(o) if np.linalg.norm(np.subtract(p, o[i - 1])) > 0.0012]; o.append(o[0]); M = Maille(); M.tube([(x, y, z + 0.0032) for x, y, z in o], 0.0030, 0.0038, 6, 'chrome', Z, False, dens=0.6, lum=0.7); P.fixe('jonc_placage', M)
    U = np.linspace(-0.55, 0.55, 7); M = Maille(); M.nappe([[(x, y, float(zf(x)) + dz) for x in U] for y, dz in ((-0.462, -0.030), (-0.470, -0.060), (-0.480, -0.36))], 'noirmat', dens=0.3, lum=0.5); H.fixe('dessous', M, vers=(0, -0.62, 0.3))


def pm(x, y, e=0.0048): return T(x, y, float(zf(x)) + e) @ R(Y, -math.degrees(math.atan(0.2 * x)))


def cadran(nom, x, y, r, a0, a1, cle, n, sous, val, unite, rouge=None, tu=None, rt=0.70, pos=0.0, tv=None):
    """cadran d’époque : jonc chromé bombé, émail noir, chiffres ivoire, aiguille à contrepoids ; n divisions, sous-divisions, val(i) → texte"""
    m = pm(x, y); M = Maille(); M.tour([(r * 1.17, 0), (r * 1.17, 0.0030), (r * 1.13, 0.0068), (r * 1.06, 0.0080), (r * 1.01, 0.0062), (r * 0.99, 0.0014)], 36 if r > 0.04 else 24, 'chrome', tete=False, use=[0.1, 0.3, 0.4, 0.2, 0], dens=0.9); M.tour([(r, 0.0014), (r * 0.5, 0.0014)], 36 if r > 0.04 else 24, 'email', tete=True, dens=0.7); P.fixe('cad_' + nom, M, m)
    an = lambda t: rad(a0 + (a1 - a0) * t); N = n * sous; g = r / 0.052
    if rouge:
        k = 10
        for i in range(k): q0, q1 = an(rouge + (1 - rouge) * i / k), an(rouge + (1 - rouge) * (i + 1) / k); P.trait(m, [(math.cos(q0) * r * 0.955, math.sin(q0) * r * 0.955), (math.cos(q1) * r * 0.955, math.sin(q1) * r * 0.955)], r * 0.055, (196, 34, 24), 0.0018, 0.7)
    for i in range(N + 1):
        q = an(i / N); gr = i % sous == 0; P.trait(m, [(math.cos(q) * r * (0.84 if gr else 0.90), math.sin(q) * r * (0.84 if gr else 0.90)), (math.cos(q) * r * 0.965, math.sin(q) * r * 0.965)], (0.00145 if gr else 0.0007) * max(g, 0.62), IV, 0.0021, 1.0)
        if gr and val(i // sous): P.texte(m, val(i // sous), math.cos(q) * r * rt, math.sin(q) * r * rt, tv or 0.0062 * g, IV, z=0.0021, lum=1.0)
    if unite: P.texte(m, unite, 0, (-0.34 if r < 0.04 else 0.33) * r, tu or 0.0034 * g, (206, 196, 172), z=0.0021, lum=0.9)
    p = P.piece(nom, 'rot', m, Z, (0, 0, 0), a0 - 90, a1 - 90, cle, None, pos=pos); L = r * 0.86; M = Maille(); w = 0.0013 * max(g, 0.6)
    M.anneaux([[(-w, -r * 0.20, 0.0036), (w, -r * 0.20, 0.0036), (w * 0.35, L, 0.0036), (-w * 0.35, L, 0.0036)], [(-w * 0.6, -r * 0.19, 0.0046), (w * 0.6, -r * 0.19, 0.0046), (w * 0.2, L * 0.99, 0.0043), (-w * 0.2, L * 0.99, 0.0043)]], 'aiguille', 'p', tete=True, dens=0.8); lampe(M, 1); P.moule('aig_' + nom, M); P.pose('aig_' + nom, m, p)
    M = Maille(); M.tour([(r * 0.105, 0.0030), (r * 0.10, 0.0056), (r * 0.06, 0.0064)], 14, 'bakelite', dens=0.7, use=[0.2, 0.2]); P.moule('moy_' + nom, M); P.pose('moy_' + nom, m)
    return m


def bascule(x, y, tx, bas=False, cle=None):
    m = pm(x, y); M = Maille()
    if 'basc_f' not in P.moules: M.tour([(0.0092, 0), (0.0092, 0.0022), (0.0072, 0.0042), (0.0050, 0.0046)], 16, 'chrome', tete=True, dens=0.8, use=[0.2, 0.4, 0.2]); P.moule('basc_f', M); M = Maille(); M.tube([(0, 0, 0.002), (0, 0.004, 0.012), (0, 0.0075, 0.0215), (0, 0.0080, 0.0235)], [0.0021, 0.0026, 0.0040, 0.0028], [0.0021, 0.0026, 0.0040, 0.0028], 10, 'chrome', X, dens=0.8); P.moule('basc_fl', M)
    P.pose('basc_f', m); P.pose('basc_fl', m @ R(X, 34 if bas else 0)); P.trait(m, [(-0.0125, -0.0165), (0.0125, -0.0165)], 0.0062, (22, 21, 20), 0.0006, 0); P.texte(m, tx, 0, -0.0165, 0.0032, IV, z=0.0009, lum=0.5)


def tableau():
    m = cadran('compteur', xo - 0.068, -0.3345, 0.0500, 225, -45, 'compteur', 9, 4, lambda i: str(i * 20), 'km/h'); P.ecran('combine', m @ T(0, -0.0235, 0), 0.0300, 0.0075, z=0.0024)
    m = cadran('regime', xo + 0.068, -0.3345, 0.0500, 225, -45, 'compte-tours', 7, 5, lambda i: str(i * 10), 'tr/min', rouge=6 / 7); P.texte(m, '× 100', 0, 0.0115, 0.0028, (206, 196, 172), z=0.0021, lum=0.9)
    for nom, x, cle, tx, val, u, pos in (('essence', -0.143, 'carburant', '§essence', ('0', '', '½', '', '1'), '', 0.6), ('eau', -0.066, 'temperature', '§eau', ('40', '', '80', '', '120'), '', 0.5), ('huile', 0.011, 'huile', None, ('0', '2', '4', '6', '8'), 'huile', 0.5)):
        m = cadran(nom, x, -0.3115, 0.0258, 205, -25, cle, 4, 2, lambda i, v=val: v[i], None, rt=0.60, pos=pos, tv=0.0044)
        if tx: P.texte(m, tx, 0, -0.0130, 0.0058, (206, 196, 172), z=0.0021, lum=0.9)
        else: P.texte(m, 'HUILE', 0, -0.0110, 0.0030, (206, 196, 172), z=0.0021, lum=0.9); P.texte(m, 'bars', 0, -0.0165, 0.0026, (206, 196, 172), z=0.0021, lum=0.9)
    for x, t, b in ((-0.155, 'FEUX', True), (-0.117, 'CODES', True), (-0.079, 'BALAIS', False), (-0.041, 'AIR', False)): bascule(x, -0.3665, t, b)
    # clé de contact et son porte-clés, voyants
    m = pm(0.012, -0.3680); M = Maille(); M.tour([(0.0110, 0), (0.0110, 0.0025), (0.0085, 0.0045), (0.0060, 0.0045)], 18, 'chrome', tete=True, dens=0.8, use=[0.2, 0.4, 0.1]); M.boite((0, 0, 0.012), (0.0022, 0.009, 0.016), 'chrome', 0.0004, dens=0.6); M.boite((0, 0, 0.0245), (0.0030, 0.020, 0.013), 'chrome', 0.0008, rayon=0.004, n=2, dens=0.8); M.tube([(0.0016, -0.006, 0.026), (0.002, -0.022, 0.024), (0.001, -0.034, 0.018)], 0.0009, 0.0009, 5, 'chrome', X, dens=0.4); M.boite((0.001, -0.046, 0.0125), (0.017, 0.026, 0.0045), 'havane2', 0.0012, rayon=0.004, n=2, dens=0.8); P.fixe('contact', M, m)
    for x, c, cle in ((xo - 0.0115, (10, 170, 48), 'clignotant.g'), (xo + 0.0115, (10, 170, 48), 'clignotant.d')):
        q = pm(x, -0.2905); M = Maille(); M.tour([(0.0066, 0), (0.0066, 0.0022), (0.0050, 0.0036)], 14, 'chrome', tete=False, dens=0.8, use=[0.2, 0.3]); P.fixe('voy_' + cle[-1], M, q); p = P.piece('voyant.' + cle[-1], 'voyant', cle=cle, coul=[v / 255 for v in c]); M = Maille(); M.tour([(0.0050, 0.0030), (0.0040, 0.0050), (0.0018, 0.0060)], 12, 'voyant', tete=True, dens=0.7); lampe(M, 3); P.moule('voyant_rond', M) if 'voyant_rond' not in P.moules else None; P.pose('voyant_rond', q, p)
    # radio à touches
    m = pm(0.232, -0.3345, 0.0); M = Maille(); M.plaque(contour(0.190, 0.056, 0.007, 4), 0.0055, 'chrome', 0.0016, dens=0.9, use=0.3); P.fixe('radio', M, m); M = Maille(); M.plaque(contour(0.100, 0.021, 0.003, 3), 0.0010, 'email', 0.0003, z0=0.0052, dens=0.8); lampe(M, 0); P.fixe('radio_cadran', M, m @ T(0, 0.0105, 0)); q = m @ T(0, 0.0105, 0.0064)
    P.texte(q, 'RADIO  MIMOSA', 0, 0.0062, 0.0026, (230, 176, 86), z=0.0, lum=1.0)
    for i, t in enumerate(('55', '65', '80', '100', '120', '160')): P.texte(q, t, -0.040 + i * 0.016, -0.0052, 0.0036, (236, 206, 140), z=0.0, lum=1.0); P.trait(q, [(-0.040 + i * 0.016, -0.0010), (-0.040 + i * 0.016, 0.0022)], 0.0007, (236, 206, 140), 0.0, 1.0)
    P.trait(q, [(0.0165, -0.0095), (0.0165, 0.0095)], 0.0010, (214, 52, 30), 0.0004, 1.0)
    for i in range(5): H.bouton(m @ T(0, -0.0145, 0.0052), (i - 2) * 0.0195, 0, 0.0170, 0.0130, mat='ivoire', e=0.0065)
    for c in (-1, 1): H.molette(m, c * 0.0745, 0.002, 0.0110, 0.0170, 'bakelite', 'chrome', nom='mol_radio')
    # boîte à gants, poignée de maintien, nom de la voiture
    x0, x1, y0, y1 = 0.352, 0.545, -0.276, -0.396; z = lambda x, y: np.array((x, y, float(zf(x)) + 0.0004))
    for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
        for t in range(5): A, B = [z(*(np.array(a) + (np.array(b) - a) * (t + e) / 5)) for e in (0, 1)]; k = repere((A + B) / 2, B - A, np.cross((0, 0.07, 1), B - A)); w = np.linalg.norm(B - A) / 2; P.trait(k, [(-w, 0), (w, 0)], 0.0020, (26, 14, 8), 0.0004, 0)
    m = pm(0.4485, -0.296, 0.0); M = Maille(); M.tour([(0.0100, 0), (0.0100, 0.0030), (0.0080, 0.0060), (0.0045, 0.0062)], 18, 'chrome', tete='noir', dens=0.8, use=[0.2, 0.4, 0.2]); P.fixe('serrure_gants', M, m); P.texte(pm(0.4485, -0.350, 0.0) @ PENCHE, 'Farandole', 0, 0, 0.0170, (226, 222, 208), z=0.0022, lum=0.0, gras=700)
    P.texte(pm(0.066, -0.3860), 'LA CORNICHE · 1964', 0, 0, 0.0034, (206, 176, 120), z=0.0009, lum=0.0)
    # sous la planche : tirette d’air et frein de stationnement
    for x in (-0.20, 0.10): M = Maille(); M.tour([(0.0062, 0), (0.0062, 0.014), (0.0125, 0.0165), (0.0125, 0.0225), (0.0090, 0.0245)], 16, 'bakelite', tete=True, dens=0.7, use=[0.1, 0.1, 0.4, 0.3]); P.fixe('tirette%d' % (x > 0), M, T(x, -0.4300, float(zf(x)) - 0.008) @ R(X, 28))


def caisse():
    HA, HB = 'havane', 'havane2'
    H.flanc(-0.660, 0.42, 'porte', [(-0.004, 0.006, 'joint'), (0.004, 0.012, HA), (0.012, 0.024, HA), (0.026, 0.026, HA), (0.040, 0.020, HB), (0.044, 0.012, HB), (0.150, 0.012, HB), (0.270, 0.014, HB), (0.274, 0.020, HB), (0.300, 0.020, 'moquette'), (0.470, 0.016, 'moquette')], n=12, dens=0.85)
    def un(c, g):
        w = lambda z, h, r: H.mur(c, z, h, r); M = Maille()
        for h in (0.043, 0.271): M.tube([w(z, h, 0.0165 if h < 0.1 else 0.021) for z in np.linspace(-0.60, 0.40, 9)], 0.0026, 0.0026, 6, 'chrome', Y, False, dens=0.4, lum=0.6)
        P.fixe('filet_porte' + g, M)
        for h in (0.050, 0.262): points(P, lambda p, t: np.array((-c, 0.1, 0)), [w(z, h, 0.013) for z in np.linspace(-0.58, 0.38, 20)], (206, 160, 110), pas=0.0105, l=0.0070, e=0.0012) if c < 0 or h < 0.1 else None
        # manivelle, poignée, tirant de porte, vide-poche à soufflet
        m = repere(w(-0.300, 0.165, 0.014), (0, 0, c), Y); M = Maille(); M.tour([(0.021, 0), (0.020, 0.005), (0.012, 0.010), (0.010, 0.018)], 20, 'chrome', tete=True, dens=0.8, use=[0.1, 0.4, 0.3]); P.fixe('rosace' + g, M, m); M = Maille(); M.tube([(0, 0, 0.014), (-0.030 * c, 0.022, 0.019), (-0.070 * c, 0.050, 0.020)], [0.0070, 0.0060, 0.0048], [0.0045, 0.0040, 0.0035], 10, 'chrome', Z, dens=0.8); P.fixe('manivelle' + g, M, m)
        M = Maille(); M.tour([(0.0070, 0.0), (0.0108, 0.006), (0.0112, 0.018), (0.0070, 0.025)], 14, 'bakelite', dens=0.8, use=[0.2, 0.4, 0.3]); P.fixe('olive' + g, M, m @ T(-0.070 * c, 0.050, 0.021))
        m = repere(w(-0.455, 0.105, 0.014), (0, 0, c), Y); M = Maille(); M.tour([(0.019, 0), (0.018, 0.005), (0.010, 0.009)], 18, 'chrome', tete=True, dens=0.8, use=[0.1, 0.4]); M.tube([(0, 0, 0.008), (0.022 * c, 0.002, 0.015), (0.066 * c, 0.004, 0.013)], [0.0062, 0.0062, 0.0040], [0.0042, 0.0040, 0.0030], 10, 'chrome', Y, dens=0.8); P.fixe('ouvre' + g, M, m)
        M = Maille(); M.tube(lisse([w(-0.18, 0.115, 0.012), w(-0.165, 0.112, 0.034), w(-0.08, 0.110, 0.044), w(0.02, 0.112, 0.036), w(0.04, 0.115, 0.012)], 9), 0.0060, 0.0130, 10, HA, X, dens=0.8); P.fixe('tirant' + g, M)
        M = Maille(); zs = np.linspace(-0.52, 0.10, 7); M.nappe([[w(z, 0.30, 0.020) for z in zs], [w(z, 0.296, 0.050) for z in zs], [w(z, 0.302, 0.056) for z in zs], [w(z, 0.450, 0.046) for z in zs]], HB, dens=0.45, lum=0.6); H.fixe('poche' + g, M, vers=(0, -0.2, -0.1))
    H.symetrique(un)
    yb = H.sol; M = Maille(); xs = (-0.585, -0.36, -0.13, 0.13, 0.36, 0.585); M.nappe([[(x, yb, z) for x in xs] for z in (-0.86, -0.4, 0.1, 0.55)], 'moquette', dens=0.4, lum=0.6); H.fixe('plancher', M, vers=(0, 0, 0))
    M = Maille(); M.nappe([[(x, y, z) for x in xs] for y, z in ((yb, -0.84), (-0.62, -0.95), (-0.45, -0.95))], 'moquette', dens=0.35, lum=0.5); H.fixe('tablier', M, vers=(0, -0.5, 0)); M = Maille(); [M.nappe([[(c * 0.584, y, z) for z in (-0.96, -0.80, -0.62)] for y in (-0.44, yb)], 'moquette', dens=0.3, lum=0.4) for c in (-1, 1)]; H.fixe('joues', M, vers=(0, -0.55, -0.7))
    # tunnel de transmission gainé, cloison arrière et sa tablette
    M = Maille(); z = (-0.95, -0.70, -0.45, -0.1, 0.25, 0.55); hh = (0.24, 0.21, 0.165, 0.145, 0.140, 0.140); M.nappe([[(x, yb + h * k, q) for x, k in ((-0.128, 0), (-0.118, 0.72), (-0.100, 0.955), (-0.074, 1.0), (0.074, 1.0), (0.100, 0.955), (0.118, 0.72), (0.128, 0))] for q, h in zip(z, hh)], 'moquette', dens=0.5, lum=0.7); H._dehors(M, lambda p: np.array((0, yb - 0.1, p[2]))); P.fixe('tunnel', M)
    c = [(-0.597, 0.34), (-0.575, 0.43), (-0.50, 0.498), (-0.38, 0.532), (-0.16, 0.548), (0.16, 0.548), (0.38, 0.532), (0.50, 0.498), (0.575, 0.43), (0.597, 0.34)]; M = Maille(); M.nappe([[(x * (1 - e), y, q - e * 0.6) for x, q in c] for y, e in ((-0.246, 0.0), (-0.262, 0.018), (-0.45, 0.016), (yb, 0.016))], 'moquette', dens=0.4, lum=0.6); H.fixe('cloison', M, vers=(0, -0.4, 0.1))


def sieges():
    def baquet(nom, c):
        if nom not in P.moules:
            M = Maille(); do = repere((0, 0.235, 0.300), (-1, 0, 0), (0, math.cos(rad(17)), math.sin(rad(17))))
            def bloc(L, Hh, e, rep, n, joue):
                w = L * 0.72 / n
                for i in range(n): Q = Maille(); boudin(Q, w * 1.02, Hh, e * 0.80, 'havane', 0.016, 0.012, 0.008, 1, 0.75, 0.7); M.ajoute(Q, rep @ T((i - (n - 1) / 2) * w, 0, 0))
                for k in (-1, 1): Q = Maille(); boudin(Q, L * 0.16, Hh * 1.02, e * joue, 'havane2', 0.030, 0.020, 0, 2, 0.6, 0.6); M.ajoute(Q, rep @ T(k * L * 0.43, 0, 0.002) @ R(Y, -k * 12))
            bloc(0.47, 0.47, 0.135, repere((0, -0.110, 0.02), X, (0, 0.13, -1)), 6, 1.10); bloc(0.46, 0.52, 0.105, do, 6, 1.18); Q = Maille(); boudin(Q, 0.40, 0.075, 0.095, 'havane2', 0.030, 0.020, 0, 2, 0.6, 0.6); M.ajoute(Q, do @ T(0, 0.262, -0.002))
            Q = Maille(); Q.plaque(contour(0.45, 0.54, 0.07, 4), 0.050, 'havane2', 0.014, dens=0.35, lum=0.4); M.ajoute(Q, do @ T(0, 0, 0.002) @ R(Y, 180)); M.boite((0, -0.150, 0.02), (0.40, 0.09, 0.44), 'noir', 0.01, '-z', dens=0.25, lum=0.4); P.moule(nom, M)
        P.fixe(nom, M if nom not in P.moules or c[0] < 0 else None, T(*c))
    baquet('baquet', (xo + 0.01, -0.560, 0.045)); P.fixe('baquet', None, T(-xo - 0.01, -0.560, 0.045))
    H.croissants(T(0.300, -0.523, -0.100) @ R(Y, -28) @ R(X, -90 + 6)); q = T(0.420, -0.530, 0.080) @ R(Y, 24) @ R(X, -83); H.plan_cote(q, 0.105, 0.180)


def divers():
    H.levier((0.0, -0.5835, -0.300), h=0.190, mat='bakelite', soufflet='bas', rapports=4, anneau='chrome', incl=3.5); H.frein_main((0.050, -0.590, 0.060), L=0.17, mat='chrome'); H.pedales(-0.775, -0.605)
    m = H.retroviseur((0.0, 0.092, -0.640), l=0.200, h=0.050, mat='chrome', r=0.018, pied_=(0.0, 0.158, -0.702), vers=(xo, 0, 0))


def volant():
    m = H.volant((xo, -0.372, -0.420), 21, r=0.190, a=0.0105, b=0.0112, mats=('noyer2', 'noyer2'), coutures=None, pouces=0.0, creux=0.040)
    # cercle d’aluminium noyé dans le bois, rivets
    pv = H.pv; M = Maille(); f = lambda r, z: [(r * math.cos(t), r * math.sin(t), z) for t in np.arange(56) / 56 * 2 * np.pi]; M.anneaux([f(0.1702, -0.0022), f(0.1690, -0.0010), f(0.1690, 0.0010), f(0.1702, 0.0022)], 'alu', 'bbb', dens=0.5); H._dehors(M, lambda p: np.array((p[0], p[1], 0)) / max(math.hypot(p[0], p[1]), 1e-6) * 0.175); P.moule('cercle', M); P.pose('cercle', m, pv)
    for i in range(24): a = 2 * math.pi * (i + 0.5) / 24; P.trait(m @ T(math.cos(a) * 0.1790, math.sin(a) * 0.1790, 0.0112), [(-0.0014, 0), (0.0014, 0)], 0.0028, (206, 202, 190), 0.0002, 0); P.textes[-1]['piece'] = pv
    for a in (180, 0, 270):
        u, v = H.branche(a, 0.036, 0.034, 1, 1, 'alu', r0=0.036, ep_=0.0042, r1=0.1700)
        for t, d in ((0.24, 0.0072), (0.44, 0.0082), (0.64, 0.0088), (0.82, 0.0080)):          # trous percés
            z = H.zc * (1 - t ** 1.6) + 0.0024; o = u * (0.036 + (0.170 - 0.036) * t); s_ = H.zc * -1.6 * t ** 0.6 / 0.134; n = nn(np.array((-u[0] * s_, -u[1] * s_, 1.0))); k = m @ repere(o + (0, 0, z), v, np.cross(n, v)); M = Maille()
            if 'trou%d' % round(d * 1e4) not in P.moules: M.tour([(d, 0.0), (d * 0.93, 0.0006)], 16, 'alu', tete='noirmat', dens=0.8, use=[0.6]); P.moule('trou%d' % round(d * 1e4), M)
            P.pose('trou%d' % round(d * 1e4), k, pv)
    c = [(0.0455 * math.cos(t), 0.0455 * math.sin(t)) for t in np.arange(32) / 32 * 2 * np.pi]; H.coussin(0, 0, 0.020, 'bakelite', bombe=0.008, d=0.030, forme=c); M = Maille(); M.tour([(0.0530, H.zc - 0.004), (0.0530, H.zc + 0.0070), (0.0500, H.zc + 0.0105), (0.0452, H.zc + 0.0090)], 32, 'chrome', tete=False, dens=0.8, use=[0.1, 0.4, 0.2]); P.moule('jonc', M); P.pose('jonc', m, pv)
    H.colonne(mat='bakelite')


planche(); tableau(); caisse(); sieges(); divers(); volant()
y1, za, zb, w = 0.168, -0.690, 0.50, 0.60; B, E_ = np.array(K['base']), np.array(K['entete'])
H.vitres([('F', 'F', [B[4] * (-1, 1, 1), B[4], E_[4], E_[4] * (-1, 1, 1)]), ('G', 'G', [(-w, -0.27, zb), (-w, -0.27, -0.76), (-w, y1, -0.66), (-w, y1, zb)]), ('D', 'D', [(w, -0.27, -0.76), (w, -0.27, zb), (w, y1, zb), (w, y1, -0.66)]), ('HG', 'G', [(-w, y1, za), (0, y1, za), (0, y1, zb), (-w, y1, zb)]), ('HD', 'D', [(0, y1, za), (w, y1, za), (w, y1, zb), (0, y1, zb)]), ('A', 'F', [(w, -0.24, zb), (-w, -0.24, zb), (-w, y1, zb), (w, y1, zb)])])
P.facteur = {'tablier': 0.5, 'plancher': 0.7, 'joues': 0.4}
def efface(X): c = X.mean(1); return (np.abs(c[:, 0]) < 0.42) & (((c[:, 1] < -0.24) & (c[:, 2] > -0.60) & (c[:, 2] < 0.2)) | ((c[:, 1] > 0.05) & (c[:, 1] < 0.16) & (c[:, 2] > -0.72))) & np.isin(H.C.M[~(np.isin(H.C.M, (11, 12, 20, 21, 25, 32, 33, 34)) | (H.C.W == 9))], (2, 4, 24))


VUES = {'pilote': ((xo, 0, 0), 0, K['tangage'], 62), 'large': ((0.0, 0.05, 0.45), 0, -20, 80), 'bas': ((xo, 0, 0), 14, -38, 62), 'gauche': ((xo, 0, 0), -65, -20, 62), 'droite': ((xo, 0, 0), 60, -20, 62), 'compteur': ((xo, -0.10, -0.30), 0, -30, 44), 'centre': ((-0.05, -0.14, -0.28), 6, -26, 50), 'arriere': ((0, 0.05, -0.45), 180, -20, 72)}
if __name__ == '__main__':
    v = H.verre_pare() if sys.argv[1:2] == ['paquet'] else None
    if v: v['ouvert'] = 1
    H.lancer(VUES, {'boite': [0.59, 0.17, 0.74, -0.95, 0.52], 'verre': v, 'toiles': {'vive': {'l': 160, 'h': 40, 'zones': {'combine': [0, 0, 160, 40]}}, 'lente': {'l': 16, 'h': 16, 'zones': {}}}})
