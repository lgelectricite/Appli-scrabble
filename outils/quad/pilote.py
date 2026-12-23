#!/usr/bin/env python3
"""Fabrique le pilote (et passager) des quads et buggys : data/quad/vehicules/pilote.bin, pilote-couleur.webp, pilote-relief.webp.

    ATELIER=/chemin/atelier python outils/quad/pilote.py <étape>…        étapes, dans l’ordre : voir ETAPES en bas du fichier, ou « tout »

Idées directrices
- Le corps est le « GEO-body_male_realistic » des Human Base Meshes (fondation Blender, CC0). Il ne se voit jamais : il sert de mannequin.
- La posture de référence est celle d’un pilote de quad assis, coudes sortis, mains fermées sur des poignées de 32 mm : les os n’ont ensuite que de petits
  angles à faire, et les plis simulés restent justes.
- Veste et pantalon : un patron taillé autour du mannequin debout, puis porté par une étoffe simulée pendant que le mannequin s’assied : mailles qui gardent leur
  longueur, raideur en flexion, frottement, contact avec le corps et avec elle-même (noyau en C, compilé au premier usage : il faut un compilateur, « cc » ou $CC).
  Les plis sont ceux d’une vraie étoffe épaisse tassée aux coudes, aux genoux, à la taille ; ceux que les mailles de 6 mm ne savent pas former se déduisent de
  l’endroit et du sens où l’étoffe s’est tassée (« plis_fins »).
- Casque, masque, bottes, gants, sac : formes pleines décrites par des champs de distance (raccords fondus, arêtes adoucies, jeux), maillées par « surface nets ».
- Le maillage de jeu est tiré du modèle fin par réduction d’erreur quadrique qui respecte les coutures ; normales, rugosité et couleur sont cuites dessus, et l’occlusion
  dans deux postures, assis et debout, pour que les plis qui s’ouvrent ne restent pas noirs. « hd » (facultatif) : les mêmes cartes en 2 048 points, paquet GGT1.

Il faut Python 3 avec numpy, scipy, pillow et bpy (Blender, qui lit le corps de départ et dégrossit les réductions). Tout refaire prend une heure sur deux cœurs ;
une étape se refait seule, et SEULES=a,b ne refait que ces pièces (étapes casque et maquette). Le corps de départ se télécharge à part (adresse dans data/quad/CREDITS.md)
et se décompresse dans $ATELIER/pilote/tele. PAS (mètres) règle la finesse des pièces pleines ; livrées avec 0.0016 (casque, sac), 0.0018 (bottes), 0.0012 (gants).

Repères : atelier (x à droite, y vers l’avant, z en haut) pendant la fabrication ; jeu (x à droite, y en haut, avant vers −z) dans le paquet et dans la cinématique.
"""
import json, math, os, struct, sys, time, zlib
import numpy as np

ICI = os.path.dirname(os.path.abspath(__file__))
DEPOT = os.path.dirname(os.path.dirname(ICI))
ATELIER = os.environ.get('ATELIER', os.path.join(os.path.dirname(DEPOT), 'atelier'))
BASE = os.path.join(ATELIER, 'pilote')
TRAVAIL = os.path.join(BASE, 'travail')
RENDUS = os.path.join(BASE, 'rendus')
SORTIE = os.path.join(DEPOT, 'data', 'quad', 'vehicules')
CORPS_BLEND = os.path.join(BASE, 'tele', 'human-base-meshes-bundle-v1.4.1', 'human_base_meshes_bundle.blend')
FILS = 2


def tra(n): return os.path.join(TRAVAIL, n)
def dire(*a): print(*a, flush=True)


# ============================================================================================================ 1. petites mathématiques
# Écrites avec des listes simples, sans numpy : le JavaScript du jeu les recopie telles quelles.
def plus(a, b, k=1.0): return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
def moins(a, b): return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
def fois(a, k): return [a[0] * k, a[1] * k, a[2] * k]
def scal(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def vect(a, b): return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
def norme(a): return math.sqrt(scal(a, a))
def unit(a):
    n = norme(a)
    return fois(a, 1 / n) if n > 1e-12 else [0.0, 1.0, 0.0]
def borne(x, a, b): return a if x < a else b if x > b else x
def mel(a, b, t): return a + (b - a) * t
def melv(a, b, t): return [mel(a[i], b[i], t) for i in range(3)]
def perp(a, u): return plus(a, u, -scal(a, u))                       # part de a perpendiculaire à u (unitaire)


def qaxe(axe, angle):                                                 # quaternion [x, y, z, w]
    a = unit(axe); s = math.sin(angle / 2)
    return [a[0] * s, a[1] * s, a[2] * s, math.cos(angle / 2)]


def qmul(a, b):                                                       # d’abord b, puis a
    return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
            a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]


def qinv(q): return [-q[0], -q[1], -q[2], q[3]]


def qrot(q, v):
    t = fois(vect(q, v), 2)
    return plus(plus(v, t, q[3]), vect(q, t))


def qnorme(q):
    n = math.sqrt(sum(x * x for x in q)); s = -1 if q[3] < 0 else 1
    return [s * x / n for x in q]


def qmel(a, b, t):                                                    # interpolation normalisée, par le plus court chemin
    s = -1 if sum(a[i] * b[i] for i in range(4)) < 0 else 1
    return qnorme([a[i] * (1 - t) + b[i] * t * s for i in range(4)])


def qrepere(x, y, z):                                                 # quaternion de la rotation dont les colonnes sont x, y, z
    t = x[0] + y[1] + z[2]
    if t > 0:
        s = math.sqrt(t + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]
    elif x[0] > y[1] and x[0] > z[2]:
        s = math.sqrt(1 + x[0] - y[1] - z[2]) * 2; q = [s / 4, (x[1] + y[0]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]
    elif y[1] > z[2]:
        s = math.sqrt(1 + y[1] - x[0] - z[2]) * 2; q = [(x[1] + y[0]) / s, s / 4, (y[2] + z[1]) / s, (z[0] - x[2]) / s]
    else:
        s = math.sqrt(1 + z[2] - x[0] - y[1]) * 2; q = [(z[0] + x[2]) / s, (y[2] + z[1]) / s, s / 4, (x[1] - y[0]) / s]
    return qnorme(q)


def qentre(a, b):                                                     # plus petite rotation qui amène a sur b
    a, b = unit(a), unit(b); d = scal(a, b)
    if d < -0.999999: return qaxe(vect(a, [1.0, 0, 0]) if abs(a[0]) < 0.9 else vect(a, [0, 1.0, 0]), math.pi)
    c = vect(a, b)
    return qnorme([c[0], c[1], c[2], 1 + d])


def qtorsion(q, axe):                                                 # part de q qui tourne autour de l’axe (unitaire) : angle, −π..π
    a = 2 * math.atan2(scal(q, axe), q[3])
    return a - 2 * math.pi if a > math.pi else a + 2 * math.pi if a < -math.pi else a


def repere_os(tete, bout, charniere):
    """repère propre d’un os : y de la tête vers le bout, x la charnière rendue perpendiculaire, z le reste"""
    y = unit(moins(bout, tete)); x = unit(perp(charniere, y))
    return qrepere(x, y, vect(x, y))


def vers_jeu(p): p = np.asarray(p, float); return np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)
def vers_atelier(p): p = np.asarray(p, float); return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


def qmat(q):                                                          # quaternions (n, 4) → matrices (n, 3, 3)
    q = np.asarray(q, float); x, y, z, w = q[..., 0], q[..., 1], q[..., 2], q[..., 3]
    return np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
                     2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1).reshape(q.shape[:-1] + (3, 3))


# ============================================================================================================ 2. squelette et cinématique inverse
# Modèle du JavaScript : mêmes noms, même ordre d’opérations. Tout est dans le repère du jeu (x à droite, y en haut, avant −z), mètres et radians.
#
# Squelette S = {os:[{nom, parent, tete, bout, repos}], prises:{mainG:{p, axe}, mainD, piedG:{p}, piedD, oeil:{p}, casque:{p}}}   (la meta du paquet)
#   repos : quaternion de l’os dans la pose du maillage ; y local va de la tête au bout, x local est la charnière (coude, genou) ou la droite du pilote.
# Pose P = {q:[quaternion…], t:[position…]} : un sommet x du maillage devient  q·(x − tete) + t  (à mélanger selon les quatre poids).
#
# Entrée e de « poser », dans le repère du véhicule :
#   assise [x,y,z]      point de la selle sous le bassin
#   decale [x,y,z]      déplacement du bassin par rapport à l’assise (se lever, reculer, se déhancher)
#   tangage, roulis, lacet     inclinaison du buste par rapport à la référence (+ : vers l’avant, vers la droite, vers la gauche)
#   mains {G:{p, axe}, D:…}    centre de la poignée et direction de la poignée, vers l’extérieur du guidon ; ou {poignet, dir} pour un bras libre ; « tour » impose l’angle
#                              de la main autour de la poignée
#   pieds {G:{p, q}, D:…}      point du repose-pied sous la semelle, rotation du pied (quaternion, absent : comme la référence)
#   regard quaternion          rotation de la tête par rapport à la référence (pour garder l’horizon : l’inverse d’une part de l’assiette du véhicule ; 65° au plus)
#   poles {brasG:[…], …}       facultatif : vers où pointent coudes et genoux
# Le bassin ne descend jamais sous l’assise ; il cède (et le buste se penche) quand une main ou un pied n’atteint pas son appui.
NOMS = ['bassin', 'lombes', 'thorax', 'cou', 'tete', 'epauleG', 'brasG', 'avantBrasG', 'mainG', 'epauleD', 'brasD', 'avantBrasD', 'mainD',
        'cuisseG', 'tibiaG', 'piedG', 'cuisseD', 'tibiaD', 'piedD', 'sac']
PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 0, 16, 17, 2]
RANG = {n: i for i, n in enumerate(NOMS)}
ALLONGE = 0.985                                                       # un membre n’est jamais tendu tout à fait
COU = math.radians(65)                                                # la tête ne s’écarte pas davantage du thorax, même si le véhicule se retourne
PART_TRONC = (0.42, 0.72, 1.0)                                        # part de l’inclinaison du buste prise par le bassin, les lombes, le thorax


def deux_os(a, c, l1, l2, pole):
    """membre à deux os : racine a, extrémité visée c, longueurs l1 et l2, côté où pointe l’articulation. Rend (articulation, extrémité atteinte, charnière)."""
    d = moins(c, a); L = norme(d); u = unit(d); m = borne(L, abs(l1 - l2) * 1.02 + 1e-4, (l1 + l2) * ALLONGE)
    x = (l1 * l1 - l2 * l2 + m * m) / (2 * m); h = math.sqrt(max(0.0, l1 * l1 - x * x)); n = unit(perp(pole, u))
    return plus(plus(a, u, x), n, h), plus(a, u, m), vect(n, u)


def cote_os(S, i):
    """longueur d’un os jusqu’à l’articulation suivante"""
    o = S['os'][i]
    return norme(moins(o['bout'], o['tete']))


def poser(S, e):
    O = S['os']; n = len(O); q = [[0.0, 0.0, 0.0, 1.0] for _ in range(n)]; t = [list(o['tete']) for o in O]
    def suit(i, qi=None):                                             # l’os i prend l’orientation qi et suit son parent
        p = O[i]['parent']; q[i] = qi or q[p]; t[i] = plus(t[p], qrot(q[p], moins(O[i]['tete'], O[p]['tete'])))
    tg, ro, la = e.get('tangage', 0.0), e.get('roulis', 0.0), e.get('lacet', 0.0); de = list(e.get('decale', [0, 0, 0])); poles = e.get('poles', {})
    membres = (('G', 5, 13), ('D', 9, 16)); jambes = {}; bras = {}

    # pieds : cheville voulue d’après le point d’appui de la semelle
    for k, ie, ic in membres:
        pr = S['prises']['pied' + k]; c = e['pieds'][k]; qp = c.get('q') or [0, 0, 0, 1.0]
        jambes[k] = (qp, plus(c['p'], qrot(qp, moins(O[ic + 2]['tete'], pr['p']))))

    bas = min(0.0, de[1])
    for tour in range(10):                                            # le bassin se rapproche tant que les mains ou les pieds n’atteignent pas leur appui
        for i, part in zip((0, 1, 2), PART_TRONC):
            qi = qmul(qaxe([0, 1, 0], la * part), qmul(qaxe([0, 0, -1], ro * part), qaxe([-1, 0, 0], tg * part)))
            if i == 0: q[0] = qi; t[0] = plus(plus(e['assise'], de), qrot(q[0], O[0]['tete']))
            else: suit(i, qi)
        manque = [0.0, 0.0, 0.0]; nm = 0
        for k, ie, ic in membres:
            m = e['mains'][k]; pr = S['prises']['main' + k]; suit(ie); suit(ie + 1); s0, s1 = O[ie + 1]['tete'], t[ie + 1]
            if 'poignet' in m: qm, w = None, m['poignet']
            else:                                                     # la main tourne autour de la poignée pour suivre l’épaule
                qa = qentre(pr['axe'], m['axe']); a = unit(m['axe']); r0 = perp(qrot(qa, moins(s0, pr['p'])), a); r1 = perp(moins(s1, m['p']), a)
                an = math.atan2(scal(vect(r0, r1), a), scal(r0, r1)); qm = qmul(qaxe(a, m['tour'] if 'tour' in m else borne(an * 0.85, -1.1, 1.1)), qa)
                w = plus(m['p'], qrot(qm, moins(O[ie + 3]['tete'], pr['p'])))
            # l’épaule accompagne : un quart de l’angle, 25° au plus
            d0 = qrot(q[2], moins(O[ie + 3]['tete'], s0)); qe = qentre(d0, moins(w, s1)); an = 2 * math.acos(borne(qe[3], -1, 1)); f = min(0.25, 0.44 / an) if an > 1e-6 else 0
            suit(ie, qmul(qmel([0, 0, 0, 1.0], qe, f), q[2])); suit(ie + 1); bras[k] = (qm, w)
            d = moins(w, t[ie + 1]); x = norme(d) - 0.975 * (cote_os(S, ie + 1) + cote_os(S, ie + 2))
            if x > 0: manque = plus(manque, unit(d), x); nm += 1
        if nm: de = plus(de, manque, 0.8 / nm); tg += 0.5 * norme(manque) / nm
        fini = nm == 0
        for k, ie, ic in membres:
            suit(ic); d = moins(jambes[k][1], t[ic]); x = norme(d) - 0.975 * (cote_os(S, ic) + cote_os(S, ic + 1))
            if x > 0: de = plus(de, unit(d), x * 0.7); fini = False
        de[1] = max(de[1], bas)
        if fini: break

    for k, ie, ic in membres:
        # bras
        qm, w = bras[k]; ib = ie + 1; a0, b0, c0 = O[ib]['tete'], O[ib + 1]['tete'], O[ib + 2]['tete']; l1, l2 = cote_os(S, ib), cote_os(S, ib + 1)
        pole = poles.get('bras' + k) or qrot(q[2], perp(moins(b0, a0), unit(moins(c0, a0))))
        c, w, ch = deux_os(t[ib], w, l1, l2, pole); y1, y2 = unit(moins(c, t[ib])), unit(moins(w, c))
        q[ib] = qmul(qrepere(ch, y1, vect(ch, y1)), qinv(O[ib]['repos'])); q[ib + 1] = qmul(qrepere(ch, y2, vect(ch, y2)), qinv(O[ib + 1]['repos']))
        t[ib + 1] = c; t[ib + 2] = w
        if qm is None: qm = qmul(q[ib + 1], e['mains'][k].get('dir', [0, 0, 0, 1.0]))
        q[ib + 2] = qm; y0 = unit(moins(c0, b0)); to = qtorsion(qmul(qinv(q[ib + 1]), qm), y0); q[ib + 1] = qmul(q[ib + 1], qaxe(y0, to * 0.5))   # la torsion se partage
        # jambe
        qp, w = jambes[k]; a0, b0, c0 = O[ic]['tete'], O[ic + 1]['tete'], O[ic + 2]['tete']; l1, l2 = cote_os(S, ic), cote_os(S, ic + 1); suit(ic)
        pole = poles.get('cuisse' + k) or qrot(qmel(q[0], qp, 0.5), perp(moins(b0, a0), unit(moins(c0, a0))))
        c, w, ch = deux_os(t[ic], w, l1, l2, pole); y1, y2 = unit(moins(c, t[ic])), unit(moins(w, c))
        q[ic] = qmul(qrepere(ch, y1, vect(ch, y1)), qinv(O[ic]['repos'])); q[ic + 1] = qmul(qrepere(ch, y2, vect(ch, y2)), qinv(O[ic + 1]['repos']))
        t[ic + 1] = c; t[ic + 2] = w; q[ic + 2] = qp
        y0 = unit(moins(c0, b0)); to = qtorsion(qmul(qinv(q[ic + 1]), qp), y0); q[ic + 1] = qmul(q[ic + 1], qaxe(y0, to * 0.5))
    # tête : elle garde le regard, sans dépasser ce qu’un cou permet ; le cou fait la moitié du chemin
    qt = e.get('regard') or [0, 0, 0, 1.0]; r = qmul(qinv(q[2]), qt); r = r if r[3] >= 0 else fois(r[:3], -1) + [-r[3]]
    if 2 * math.acos(borne(r[3], -1, 1)) > COU: qt = qmul(q[2], qaxe(unit(r[:3]), COU))
    suit(3, qmel(q[2], qt, 0.5)); suit(4, qt); suit(19)
    return {'q': q, 't': t, 'decale': de}


def posture(avant, cote, debout, appui=0.0):
    """de l’état de la physique (v.pilote : avant et cote −1..1, debout 0..1, appui en mètres) aux entrées « decale, tangage, roulis, lacet » de poser. Le buste se déplace d’un quart
    de mètre, comme dans js/sim/quad-physique.js ; vers l’avant il se soulève de la selle : aucun coude ne se ferme à moins de 48°, guidon braqué compris ; la selle cède de 3 cm au plus"""
    a, c, d = borne(avant, -1, 1), borne(cote, -1, 1), borne(debout, 0, 1); f, r = max(a, 0), max(-a, 0); m = abs(c)
    return {'decale': [0.15 * c * (1 - 0.2 * f), max(-0.03, 0.24 * d + (0.10 * f + 0.03 * m) * (1 - 0.6 * d) + appui), -0.15 * f + 0.20 * r - 0.03 * d],
            'tangage': math.radians(12 * d + 18 * f * (1 - 0.3 * d) + 2 * r + 2 * m * (1 - 0.5 * f)), 'roulis': math.radians(15 * c * (1 - 0.3 * f)), 'lacet': math.radians(-10 * c)}


def matrices(S, P):
    """matrices 3 × 4 des os (repère du jeu), pour déformer un maillage"""
    R = qmat(P['q']); h = np.array([o['tete'] for o in S['os']]); T = np.array(P['t']) - np.einsum('nij,nj->ni', R, h)
    return np.concatenate([R, T[:, :, None]], 2)


def deformer(p, n, os4, w4, M):
    """peau à quatre os par sommet ; p, n dans le repère du jeu"""
    A = (M[os4] * w4[:, :, None, None]).sum(1); q = np.einsum('nij,nj->ni', A[:, :, :3], p) + A[:, :, 3]
    if n is None: return q
    m = np.einsum('nij,nj->ni', A[:, :, :3], n)
    return q, m / np.maximum(np.linalg.norm(m, axis=1), 1e-9)[:, None]


# ============================================================================================================ 3. maillages (numpy) et Blender
def tris(q):
    """quadrilatères (−1 en quatrième pour un triangle) → triangles"""
    q = np.asarray(q); 
    if q.shape[1] == 3: return q
    a = q[:, [0, 1, 2]]; k = q[:, 3] >= 0
    return np.concatenate([a, q[k][:, [0, 2, 3]]])


def normales(v, f, faces=False):
    """normales de sommet pondérées par l’aire et l’angle"""
    t = tris(f); a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]; fn = np.cross(b - a, c - a); n = np.zeros_like(v, dtype=float)
    u = fn / np.maximum(np.linalg.norm(fn, axis=1), 1e-15)[:, None]
    if faces: return u
    for k, (p, q, r) in enumerate(((a, b, c), (b, c, a), (c, a, b))):
        e, g = q - p, r - p; an = np.arccos(np.clip((e * g).sum(1) / np.maximum(np.linalg.norm(e, axis=1) * np.linalg.norm(g, axis=1), 1e-15), -1, 1))
        for x in range(3): n[:, x] += np.bincount(t[:, k], u[:, x] * an, len(v))
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]


def aretes(f):
    """arêtes uniques d’un maillage de triangles ou de quadrilatères"""
    f = np.asarray(f); c = f.shape[1]; l = []
    for i in range(c):
        a, b = f[:, i], f[:, (i + 1) % c]
        if c == 4: b = np.where(b < 0, f[:, 0], b)
        k = (a >= 0) & (b >= 0) & (a != b); l.append(np.c_[a[k], b[k]])
    e = np.sort(np.concatenate(l), 1)
    return np.unique(e, axis=0)


def laplacien(nv, e, poids=None):
    """matrice creuse de moyenne des voisins"""
    from scipy import sparse
    w = np.ones(len(e)) if poids is None else poids
    A = sparse.coo_matrix((np.r_[w, w], (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(nv, nv)).tocsr(); s = np.asarray(A.sum(1)).ravel()
    return sparse.diags(1 / np.maximum(s, 1e-12)) @ A


def lisser(v, e, tours, k=0.5, fixe=None, mu=None):
    """lissage laplacien (ou de Taubin si mu) ; fixe : sommets immobiles"""
    L = laplacien(len(v), e); v = v.copy(); o = v.copy()
    for i in range(tours):
        v += k * (L @ v - v)
        if mu: v += mu * (L @ v - v)
        if fixe is not None: v[fixe] = o[fixe]
    return v


def compacter(v, f, *autres):
    """retire les sommets inutilisés"""
    f = np.asarray(f); g = np.zeros(len(v), bool); g[f[f >= 0]] = True; r = np.cumsum(g) - 1; h = np.where(f >= 0, r[np.maximum(f, 0)], -1)
    return (v[g], h) + tuple(a[g] for a in autres)


def blender():
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.threads_mode = 'FIXED'; s.render.threads = FILS
    return bpy


def vers_blender(nom, v, f, lisse=True):
    import bpy
    me = bpy.data.meshes.new(nom); f = np.asarray(f)
    if f.shape[1] == 3 or (f[:, 3] >= 0).all():
        c = f.shape[1]; me.vertices.add(len(v)); me.vertices.foreach_set('co', np.asarray(v, np.float32).ravel()); me.loops.add(f.size); me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel())
        me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(len(f), dtype=np.int32) * c); me.update(calc_edges=True)
    else: me.from_pydata([tuple(map(float, p)) for p in v], [], [tuple(int(i) for i in q if i >= 0) for q in f]); me.update()
    if lisse: me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    me.validate(); o = bpy.data.objects.new(nom, me); bpy.context.scene.collection.objects.link(o)
    return o


def de_blender(o, evalue=True):
    import bpy
    if evalue: dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg); me = e.to_mesh()
    else: me = o.data
    v = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', v); n = len(me.polygons)
    ls = np.empty(n, np.int32); lt = np.empty(n, np.int32); vi = np.empty(len(me.loops), np.int32); me.polygons.foreach_get('loop_start', ls); me.polygons.foreach_get('loop_total', lt); me.loops.foreach_get('vertex_index', vi)
    f = np.full((n, 4), -1, np.int64)
    if n and lt.max() > 4: raise RuntimeError('face à plus de quatre côtés')
    for k in range(4): m = lt > k; f[m, k] = vi[ls[m] + k]
    if evalue: e.to_mesh_clear()
    return v.reshape(-1, 3).astype(float), f


def filets(F, h, o):
    """« surface nets » : quadrilatères réguliers de la surface F = 0 (F < 0 dedans), pas h, origine o"""
    n = np.array(F.shape); s = F < 0; c = np.zeros(n - 1, np.uint8)
    for i in (0, 1):
        for j in (0, 1):
            for k in (0, 1): c += s[i:n[0] - 1 + i, j:n[1] - 1 + j, k:n[2] - 1 + k]
    act = np.flatnonzero((c > 0) & (c < 8)); rang = np.full(c.size, -1, np.int64); rang[act] = np.arange(len(act)); m = tuple(n - 1); P = np.zeros((len(act), 3)); nb = np.zeros(len(act)); Q = []
    for ax in range(3):
        a = [slice(None)] * 3; b = [slice(None)] * 3; a[ax] = slice(0, -1); b[ax] = slice(1, None); A, B = F[tuple(a)], F[tuple(b)]; e = np.argwhere((A < 0) != (B < 0)); fa, fb = A[tuple(e.T)].astype(float), B[tuple(e.T)].astype(float); t = fa / (fa - fb)
        p = e.astype(float); p[:, ax] += t; u, w = (ax + 1) % 3, (ax + 2) % 3; q = np.full((len(e), 4), -1, np.int64)
        for r, (du, dw) in enumerate(((-1, -1), (0, -1), (0, 0), (-1, 0))):
            g = e.copy(); g[:, u] += du; g[:, w] += dw; ok = (g[:, u] >= 0) & (g[:, w] >= 0) & (g[:, u] < m[u]) & (g[:, w] < m[w]); i = np.full(len(e), -1, np.int64); i[ok] = rang[np.ravel_multi_index(tuple(g[ok].T), m)]; q[:, r] = i
            k = i >= 0
            for d in range(3): P[:, d] += np.bincount(i[k], p[k, d], len(act))
            nb += np.bincount(i[k], minlength=len(act))
        q = np.where((fa < 0)[:, None], q, q[:, ::-1]); Q.append(q[(q >= 0).all(1)])
    return P / nb[:, None] * h + np.asarray(o, float), np.concatenate(Q)


def couper(v, t, val, attributs=()):
    """coupe des triangles le long de val = 0 : rend sommets, triangles, côté (True : val > 0) de chaque triangle, attributs interpolés"""
    t = np.asarray(t); val = np.where(np.abs(val) < 1e-9, 1e-9, val); s = val > 0; k = s[t].sum(1); entier = (k == 0) | (k == 3); T = [t[entier]]; C = [k[entier] == 3]; x = t[~entier]; kx = k[~entier]
    # le sommet seul de son côté passe en premier
    seul = np.where(kx == 1, True, False); r = np.argmax(s[x] == seul[:, None], 1); x = np.stack([x[np.arange(len(x)), (r + d) % 3] for d in range(3)], 1)
    ar = np.concatenate([x[:, [0, 1]], x[:, [0, 2]]]); cle = np.sort(ar, 1); u, inv = np.unique(cle, axis=0, return_inverse=True); inv = inv.ravel(); w = val[u[:, 0]] / (val[u[:, 0]] - val[u[:, 1]]); n0 = len(v); nv = np.concatenate([v, v[u[:, 0]] * (1 - w)[:, None] + v[u[:, 1]] * w[:, None]])
    m1, m2 = n0 + inv[:len(x)], n0 + inv[len(x):]; T += [np.c_[x[:, 0], m1, m2], np.c_[m1, x[:, 1], x[:, 2]], np.c_[m1, x[:, 2], m2]]; C += [seul, ~seul, ~seul]
    at = [np.concatenate([a, (a[u[:, 0]].T * (1 - w) + a[u[:, 1]].T * w).T]) for a in attributs]
    return (nv, np.concatenate(T), np.concatenate(C)) + tuple(at)


def souder_courts(v, t, z, long, *att):
    """confond les sommets que relie une arête plus courte que « long », et ôte les triangles devenus plats (éclats laissés par « couper »)"""
    from scipy import sparse
    e = aretes(t); k = np.linalg.norm(v[e[:, 0]] - v[e[:, 1]], axis=1) < long; n, g = sparse.csgraph.connected_components(sparse.coo_matrix((np.ones(k.sum()), (e[k, 0], e[k, 1])), shape=(len(v),) * 2), directed=False); r = np.zeros(n, int); r[g[::-1]] = np.arange(len(v))[::-1]; t = r[g[t]]; b = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2]); v, t, *att = compacter(v, t[b], *att); return (v, t, z[b]) + tuple(att)


# ============================================================================================================ 4. le mannequin : corps, os, mains fermées
ECHELLE = 1.055                                                       # 1,685 m → 1,777 m
# articulations du côté droit, mannequin debout, mesurées sur le corps (repère de l’atelier, m)
ARTIC = {'hanche': (0.092, 0.0, 0.915), 'genou': (0.145, -0.012, 0.487), 'cheville': (0.183, -0.056, 0.095), 'orteils': (0.232, 0.095, 0.022),
         'sterno': (0.028, 0.045, 1.432), 'epaule': (0.190, -0.010, 1.405), 'coude': (0.308, -0.004, 1.148), 'poignet': (0.394, 0.066, 0.928)}
AXE_DOS = {'bassin': (0, 0.0, 0.915), 'lombes': (0, -0.018, 1.020), 'thorax': (0, -0.022, 1.190), 'cou': (0, -0.016, 1.482), 'tete': (0, 0.022, 1.600), 'sommet': (0, 0.045, 1.777)}
CHARN = {'coude': (0.885, 0.205, 0.41), 'genou': (-0.945, 0.30, -0.12)}
# doigts de la main droite dans le repère de la main (x vers l’auriculaire, y du poignet vers les doigts), mm : base, deux articulations, bout
DOIGTS = {'index': ((-16, 88), (-19, 133), (-20, 161), (-20, 187)), 'majeur': ((5, 90), (13, 139), (14, 170), (13, 199)), 'annulaire': ((23, 86), (36, 131), (40, 160), (40, 187)),
          'auriculaire': ((40, 77), (56, 109), (66, 130), (79, 154)), 'pouce': ((-24, 26), (-50, 66), (-62, 95), (-74, 123))}


def repere_main():
    """repère de la main droite ouverte : poignet, axe vers les doigts, dos de la main, côté auriculaire"""
    z = np.load(tra('reperemain.npz'))
    return z['W'], z['ax'], z['dos'], z['lat']


def squelette_debout():
    """os du mannequin debout, repère du jeu"""
    A = {k: np.array(v, float) for k, v in ARTIC.items()}; D = {k: np.array(v, float) for k, v in AXE_DOS.items()}; W, ax, dos, lat = repere_main(); O = {}
    dr = [1, 0, 0]
    O['bassin'] = (D['bassin'], D['lombes'], dr); O['lombes'] = (D['lombes'], D['thorax'], dr); O['thorax'] = (D['thorax'], D['cou'], dr); O['cou'] = (D['cou'], D['tete'], dr); O['tete'] = (D['tete'], D['sommet'], dr)
    O['sac'] = (np.array([0, -0.10, 1.42]), np.array([0, -0.11, 1.10]), dr)
    for c, s in (('D', 1), ('G', -1)):
        P = lambda p: np.array(p) * [s, 1, 1]; H = lambda h: np.array(h) * [1, s, s]
        O['epaule' + c] = (P(A['sterno']), P(A['epaule']), H([0, 0, 1])); O['bras' + c] = (P(A['epaule']), P(A['coude']), H(CHARN['coude'])); O['avantBras' + c] = (P(A['coude']), P(A['poignet']), H(CHARN['coude']))
        O['main' + c] = (P(A['poignet']), P(A['poignet'] + ax * 0.09), H(lat)); O['cuisse' + c] = (P(A['hanche']), P(A['genou']), H(CHARN['genou'])); O['tibia' + c] = (P(A['genou']), P(A['cheville']), H(CHARN['genou']))
        O['pied' + c] = (P(A['cheville']), P(A['orteils']), [1, 0, 0])
    os_ = []
    for n, p in zip(NOMS, PARENT):
        t, b, x = (vers_jeu(np.array(a, float)).tolist() for a in O[n]); os_.append({'nom': n, 'parent': p, 'tete': t, 'bout': b, 'repos': repere_os(t, b, x)})
    return {'os': os_, 'prises': {}}


def etape_corps():
    """extrait le corps CC0, le met à l’échelle, calcule ses poids, ferme ses mains sur une poignée"""
    bpy = blender(); bpy.ops.wm.open_mainfile(filepath=CORPS_BLEND)
    def montrer(l):
        l.exclude = False; l.hide_viewport = False
        for c in l.children: montrer(c)
    montrer(bpy.context.view_layer.layer_collection); o = bpy.data.objects['GEO-body_male_realistic']; o.hide_viewport = False; x0 = o.matrix_world.translation.x
    mr = next(m for m in o.modifiers if m.type == 'MULTIRES'); M = np.array(o.matrix_world); prendre = lambda: (lambda a, b: (((a @ M[:3, :3].T + M[:3, 3]) - [x0, 0, 0]) * [-ECHELLE, -ECHELLE, ECHELLE], b))(*de_blender(o)); mr.levels = 2; v, f = prendre(); np.savez_compressed(tra('corps_fin.npz'), v=v, n=normales(v, f)); mr.levels = 1; v, f = prendre()
    dire('corps', v.shape, len(f), 'taille %.3f' % np.ptp(v[:, 2]))
    # repère de la main droite, par analyse en composantes principales du métacarpe
    W = np.array(ARTIC['poignet']); c = v[(v[:, 0] > 0.33) & (v[:, 2] < 0.92) & (np.linalg.norm(v - W, axis=1) < 0.10)]; m = c.mean(0); ax = (m - W) / np.linalg.norm(m - W)
    dos = np.linalg.svd(c - m)[2][2]; dos -= ax * (dos @ ax); dos /= np.linalg.norm(dos); dos *= 1 if dos[0] > 0 else -1; lat = np.cross(ax, dos); np.savez(tra('reperemain.npz'), W=W, ax=ax, dos=dos, lat=lat)
    S = squelette_debout(); L = {o['nom']: (vers_atelier(o['tete']), vers_atelier(o['bout']), None if o['parent'] < 0 else NOMS[o['parent']]) for o in S['os'] if o['nom'] != 'sac'}
    # articulations des doigts : milieu de la section du doigt
    X, Y, Z = (v - W) @ lat, (v - W) @ ax, (v - W) @ dos; main = (v[:, 0] > 0.33) & (v[:, 2] < 0.95); J = {}
    for d, pts in DOIGTS.items():
        pts = np.array(pts, float) / 1000; q = []
        for i, p in enumerate(pts):
            u = pts[min(i + 1, 3)] - pts[max(i - 1, 0)]; u /= np.linalg.norm(u); t = np.c_[X - p[0], Y - p[1]]; k = main & (np.abs(t @ u) < 0.004) & (np.abs(t @ [-u[1], u[0]]) < (0.006 if i else 0.004)); z = Z[k]; q.append(W + lat * p[0] + ax * p[1] + dos * (z.max() + z.min()) / 2)
        J[d] = np.array(q)
    J['pouce'][3] = J['pouce'][2] + (J['pouce'][3] - J['pouce'][2]) * 1.0
    for d, q in J.items():
        for i in range(3):
            for c, s in (('D', 1), ('G', -1)): L['%s%d%s' % (d, i + 1, c)] = (q[i] * [s, 1, 1], q[i + 1] * [s, 1, 1], 'main' + c if i == 0 else '%s%d%s' % (d, i, c))
    # poids : diffusion de chaleur de Blender
    bpy = blender(); co = vers_blender('corps', v, f); ar = bpy.data.armatures.new('os'); ao = bpy.data.objects.new('os', ar); bpy.context.scene.collection.objects.link(ao); bpy.context.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT')
    for n, (a, b, p) in L.items(): e = ar.edit_bones.new(n); e.head = a; e.tail = b
    for n, (a, b, p) in L.items():
        if p: ar.edit_bones[n].parent = ar.edit_bones[p]
    bpy.ops.object.mode_set(mode='OBJECT'); co.select_set(True); ao.select_set(True); bpy.context.view_layer.objects.active = ao; t = time.time(); bpy.ops.object.parent_set(type='ARMATURE_AUTO'); dire('poids par diffusion : %.0f s' % (time.time() - t))
    noms = [g.name for g in co.vertex_groups]; P = np.zeros((len(v), len(noms)), np.float32)
    for i, x in enumerate(co.data.vertices):
        for g in x.groups: P[i, g.group] = g.weight
    s = P.sum(1); dire('sans poids :', int((s < 1e-3).sum())); P /= np.maximum(s, 1e-6)[:, None]
    np.savez_compressed(tra('corps.npz'), v=v, f=f, poids=P, noms=np.array(noms), **{'doigt_' + d: q for d, q in J.items()})
    json.dump(S, open(tra('debout.json'), 'w'))


R_POIGNEE = 0.016                                                     # poignée de 32 mm
MARGE_GANT = 0.0014                                                   # épaisseur du gant côté paume
SOUS_PIED = -0.022                                                    # dessous de la semelle, mannequin debout pieds nus à z = 0
PRISE = {'oblique': 14.0, 'y': 0.080, 'x': 0.012}                     # la poignée barre la paume : angle (degrés), centre dans le repère de la main (m)
POUCE = {'opposition': 56.0, 'rappel': 0.0, 'plier': (44.0, 62.0)}    # degrés


def mat_axe(axe, a):
    return qmat(np.array(qaxe(list(axe), a)))


def poser_doigts(v, P, noms, J, angles):
    """déforme la main droite : angles[doigt] = [écart, flexion 1, 2, 3] (rad) ; pouce : [opposition, rappel, flexion 2, 3]. Rend les sommets et les matrices."""
    W, ax, dos, lat = repere_main(); T = {}
    for d, q in J.items():
        A = np.eye(3); t = q[0].copy(); an = angles[d]
        for i in range(3):
            u = (q[i + 1] - q[i]) / np.linalg.norm(q[i + 1] - q[i])
            if d == 'pouce':
                fl = np.cross(u, dos + lat * 0.35); fl /= np.linalg.norm(fl)
                r = mat_axe(dos, -an[1]) @ mat_axe(ax, -an[0]) if i == 0 else mat_axe(fl, -an[1 + i])
            else:
                fl = np.cross(u, dos); fl /= np.linalg.norm(fl); r = mat_axe(fl, -an[1 + i])
                if i == 0: r = mat_axe(dos, an[0]) @ r
            A2 = A @ r; T['%s%dD' % (d, i + 1)] = (A2, t.copy(), q[i].copy()); t = t + A2 @ (q[i + 1] - q[i]); A = A2
    out = np.zeros_like(v); reste = np.ones(len(v))
    for n, (A, t, h) in T.items(): w = P[:, noms.index(n)]; out += w[:, None] * ((v - h) @ A.T + t); reste -= w
    return out + reste[:, None] * v, T


def fermer(v, P, noms, J):
    """ferme la main droite sur la poignée : chaque phalange plie jusqu’à toucher"""
    W, ax, dos, lat = repere_main(); o = math.radians(PRISE['oblique']); a = lat * math.cos(o) - ax * math.sin(o); r = R_POIGNEE + MARGE_GANT
    im = noms.index('mainD'); paume = P[:, im] > 0.8; paume &= ((v - W) @ ax) > 0.03; c = W + ax * PRISE['y'] + lat * PRISE['x']
    # la poignée descend du dos vers la paume jusqu’à affleurer la peau de la paume
    def dist(p, c): d = p - c; return np.linalg.norm(d - (d @ a)[:, None] * a, axis=1)
    bas = v[paume & (np.abs((v - c) @ a) < 0.036)]; z0 = 0.0
    while dist(bas, c - dos * z0).min() < r or (((bas - (c - dos * z0)) @ dos) < 0).any() and dist(bas, c - dos * z0).min() < r + 1e-4: z0 += 0.0005
    z0 -= 0.0015; c = c - dos * z0; dire('poignée à %.1f mm sous le repère de la main' % (z0 * 1000))
    an = {}
    for d, q in J.items():
        if d == 'pouce': an[d] = [math.radians(POUCE['opposition']), math.radians(POUCE['rappel']), math.radians(POUCE['plier'][0]), math.radians(POUCE['plier'][1])]; continue
        u = q[1] - q[0]; dv = math.atan2(u @ lat, u @ ax); an[d] = [dv - o * 0.7, 0.0, 0.0, 0.0]
    for d in ('index', 'majeur', 'annulaire', 'auriculaire'):
        for i, (bas_, haut) in enumerate(((58 if d == 'auriculaire' else 40, 95), (30, 112), (8, 70))):
            q = J[d]; l = np.linalg.norm(q[i + 1] - q[i]); k = (P[:, noms.index('%s%dD' % (d, i + 1))] > 0.6) & (((v - q[i]) @ (q[i + 1] - q[i])) / l > 0.5 * l)   # moitié lointaine de la phalange
            for g in np.arange(bas_, haut, 1.0):
                an[d][1 + i] = math.radians(g); p, _ = poser_doigts(v[k], P[k], noms, {d: J[d]}, an); m = dist(p, c).min()
                if m < r: break
            an[d][1 + i] = math.radians(g - 1)
        dire(d, [round(math.degrees(x)) for x in an[d]])
    p, T = poser_doigts(v, P, noms, J, an); D = dist(p, c); k = P[:, [noms.index(n) for n in noms if n[-1] == 'D' and n[:-2] in J]].sum(1) > 0.3
    dire('plus petite distance à l’axe : doigts %.1f mm, paume %.1f mm' % (D[k].min() * 1000, D[paume].min() * 1000))
    return p, c, a, T


def etape_mains():
    z = np.load(tra('corps.npz')); v, f, P, noms = z['v'], z['f'], z['poids'].astype(float), list(z['noms']); J = {d: z['doigt_' + d] for d in DOIGTS}
    p, c, a, T = fermer(v, P, noms, J)
    # l’autre main : la même, en miroir
    Pg = P.copy()
    for i, n in enumerate(noms):
        if n[-1] == 'D' and n[:-1] + 'G' in noms: j = noms.index(n[:-1] + 'G'); Pg[:, [i, j]] = P[:, [j, i]]
    m = v * [-1, 1, 1]; o = np.zeros_like(v); reste = np.ones(len(v))
    for n, (A, t, h) in T.items(): w = Pg[:, noms.index(n)]; o += w[:, None] * ((m - h) @ A.T + t); reste -= w
    gauche = (o + reste[:, None] * m) * [-1, 1, 1]; p = np.where((v[:, 0] < 0)[:, None], gauche, p)
    S = json.load(open(tra('debout.json'))); S['prises'] = {}
    for k, s in (('D', 1), ('G', -1)): S['prises']['main' + k] = {'p': vers_jeu(c * [s, 1, 1]).tolist(), 'axe': vers_jeu(a * [s, 1, 1]).tolist()}
    # semelle : la botte ajoute 22 mm sous le pied ; l’appui est sous la voûte, 45 mm en avant de la cheville
    for k, s in (('D', 1), ('G', -1)): S['prises']['pied' + k] = {'p': vers_jeu(np.array([0.197 * s, -0.013, SOUS_PIED])).tolist()}
    S['prises']['oeil'] = {'p': vers_jeu(np.array([0, 0.150, 1.657])).tolist()}; S['prises']['casque'] = {'p': vers_jeu(np.array([0, 0.040, 1.675])).tolist()}
    # poids ramenés aux os livrés : les doigts suivent la main
    Q = np.zeros((len(v), 20))
    for i, n in enumerate(noms): Q[:, RANG[n] if n in RANG else RANG['main' + n[-1]]] += P[:, i]
    np.savez_compressed(tra('mannequin.npz'), v=p, f=f, poids=Q.astype(np.float32), c=c, a=a); json.dump(S, open(tra('debout.json'), 'w'))


# ---------------------------------------------------------------------------------------------------------------- posture de référence
# moyenne des trois quads (§ 5.2 du cahier), par rapport à l’assise, repère du jeu
POIGNEE = (0.357, 0.243, -0.413); REPOSE = (0.360, -0.487, -0.167); RECUL_GUIDON = 9.0                             # recul des poignées, degrés
BUSTE = {'bassin': -9.0, 'lombes': 9.0, 'thorax': 22.0, 'cou': 15.0, 'tete': 2.0}                               # inclinaison vers l’avant par rapport au mannequin debout, degrés
OUVERTURE_PIED = 10.0; EXTENSION_POIGNET = 16.0


def pose_construite(S):
    """de debout à la posture de référence : même calcul que « poser », avec un buste arrondi et une poignée cherchée pour un poignet à peine cassé"""
    a = math.radians(RECUL_GUIDON); O = S['os']
    base = [qaxe([-1, 0, 0], math.radians(BUSTE[n])) for n in ('bassin', 'lombes', 'thorax', 'cou', 'tete')]
    q = [[0, 0, 0, 1.0]] * 20; t = [list(o['tete']) for o in O]; q[0] = base[0]; t[0] = [0, HANCHE_ASSISE, 0.012]
    for i in (1, 2, 3, 4): t[i] = plus(t[i - 1], qrot(q[i - 1], moins(O[i]['tete'], O[i - 1]['tete']))); q[i] = base[i]
    for k, s, ie, ic in (('G', -1, 5, 13), ('D', 1, 9, 16)):
        # épaule un peu avancée et haussée
        q[ie] = qmul(qmul(qaxe([0, s, 0], math.radians(10)), qaxe([0, 0, s], math.radians(5))), q[2]); t[ie] = plus(t[2], qrot(q[2], moins(O[ie]['tete'], O[2]['tete']))); ib = ie + 1
        t[ib] = plus(t[ie], qrot(q[ie], moins(O[ib]['tete'], O[ie]['tete']))); pr = S['prises']['main' + k]; g = [POIGNEE[0] * s, POIGNEE[1], POIGNEE[2]]; axe = [s * math.cos(a), 0, math.sin(a)]; qa = qentre(pr['axe'], axe); l1, l2 = cote_os(S, ib), cote_os(S, ib + 1)
        mieux = None
        for tour in range(-180, 180, 2):
            qm = qmul(qaxe(axe, math.radians(tour)), qa); w = plus(g, qrot(qm, moins(O[ib + 2]['tete'], pr['p']))); c, w2, ch = deux_os(t[ib], w, l1, l2, [s * 1.0, -0.25, 0.35])
            f = unit(perp(unit(moins(w, c)), axe)); m = unit(perp(qrot(qm, unit(moins(O[ib + 2]['bout'], O[ib + 2]['tete']))), axe)); ext = math.degrees(math.atan2(scal(vect(f, m), axe) * -s, scal(f, m)))
            if norme(moins(w, w2)) < 1e-6 and (mieux is None or abs(ext - EXTENSION_POIGNET) < mieux[0]): mieux = (abs(ext - EXTENSION_POIGNET), tour, qm, w, c, ch)
        _, tour, qm, w, c, ch = mieux; y1, y2 = unit(moins(c, t[ib])), unit(moins(w, c)); dire('main', k, 'tour', tour, 'coude', [round(x, 3) for x in c], 'poignet', [round(x, 3) for x in w], 'angle du coude %.0f°' % math.degrees(math.acos(-scal(y1, y2))))
        q[ib] = qmul(qrepere(ch, y1, vect(ch, y1)), qinv(O[ib]['repos'])); q[ib + 1] = qmul(qrepere(ch, y2, vect(ch, y2)), qinv(O[ib + 1]['repos'])); t[ib + 1] = c; t[ib + 2] = w; q[ib + 2] = qm
        y0 = unit(moins(O[ib + 2]['tete'], O[ib + 1]['tete'])); to = qtorsion(qmul(qinv(q[ib + 1]), qm), y0); q[ib + 1] = qmul(q[ib + 1], qaxe(y0, to * 0.5)); dire('  torsion de l’avant-bras %.0f°' % math.degrees(to))
        # jambe
        p = S['prises']['pied' + k]['p']; qp = qaxe([0, 1, 0], math.radians(OUVERTURE_PIED) * s); w = plus([REPOSE[0] * s, REPOSE[1], REPOSE[2]], qrot(qp, moins(O[ic + 2]['tete'], p))); q[ic] = q[0]; t[ic] = plus(t[0], qrot(q[0], moins(O[ic]['tete'], O[0]['tete'])))
        l1, l2 = cote_os(S, ic), cote_os(S, ic + 1); c, w2, ch = deux_os(t[ic], w, l1, l2, [s * 0.24, 0.35, -1.0]); y1, y2 = unit(moins(c, t[ic])), unit(moins(w, c)); dire('jambe', k, 'hanche', [round(x, 3) for x in t[ic]], 'genou', [round(x, 3) for x in c], 'cheville', [round(x, 3) for x in w], 'angle du genou %.0f°' % math.degrees(math.acos(-scal(y1, y2))))
        q[ic] = qmul(qrepere(ch, y1, vect(ch, y1)), qinv(O[ic]['repos'])); q[ic + 1] = qmul(qrepere(ch, y2, vect(ch, y2)), qinv(O[ic + 1]['repos'])); t[ic + 1] = c; t[ic + 2] = w; q[ic + 2] = qp
        y0 = unit(moins(O[ic + 2]['tete'], O[ic + 1]['tete'])); to = qtorsion(qmul(qinv(q[ic + 1]), qp), y0); q[ic + 1] = qmul(q[ic + 1], qaxe(y0, to * 0.5)); dire('  torsion du tibia %.0f°' % math.degrees(to))
    q[19] = q[2]; t[19] = plus(t[2], qrot(q[2], moins(O[19]['tete'], O[2]['tete'])))
    return {'q': q, 't': t}


HANCHE_ASSISE = 0.088                                                 # hauteur du centre des hanches au-dessus de l’assise


def squelette_pose(S, P):
    """le squelette dans une pose devient un nouveau squelette de référence"""
    r = {'os': [], 'prises': {}}
    for i, o in enumerate(S['os']):
        f = lambda x: plus(P['t'][i], qrot(P['q'][i], moins(x, o['tete']))); r['os'].append({'nom': o['nom'], 'parent': o['parent'], 'tete': list(P['t'][i]), 'bout': f(o['bout']), 'repos': qmul(P['q'][i], o['repos'])})
    for n, p in S['prises'].items():
        i = RANG[n if n in RANG else 'tete']; o = S['os'][i]; d = {'p': plus(P['t'][i], qrot(P['q'][i], moins(p['p'], o['tete'])))}
        if 'axe' in p: d['axe'] = qrot(P['q'][i], p['axe'])
        r['prises'][n] = d
    return r


def etape_pose():
    S = json.load(open(tra('debout.json'))); P = pose_construite(S); R = squelette_pose(S, P); O = R['os']
    for i in (RANG[n] for n in ('brasG', 'brasD', 'cuisseG', 'cuisseD')):     # charnières exactes : « poser » rend alors l’identité sur la référence
        a, b, c = (O[i + j]['tete'] for j in range(3)); u = unit(moins(c, a)); ch = vect(unit(perp(moins(b, a), u)), u); y1, y2 = unit(moins(b, a)), unit(moins(c, b)); O[i]['repos'] = qrepere(ch, y1, vect(ch, y1)); O[i + 1]['repos'] = qrepere(ch, y2, vect(ch, y2))
    json.dump({'pose': P, 'S': R}, open(tra('reference.json'), 'w'))
    for o in R['os']: dire('%-11s' % o['nom'], [round(x, 3) for x in o['tete']], [round(x, 3) for x in o['bout']])
    z = np.load(tra('mannequin.npz')); w = z['poids']; i4 = np.argsort(-w, 1)[:, :4]; w4 = np.take_along_axis(w, i4, 1); w4 = w4 / w4.sum(1)[:, None]
    v = vers_atelier(deformer_dq(vers_jeu(z['v']), w, S, P)); np.savez_compressed(tra('mannequin_pose.npz'), v=v, f=z['f'])


# ============================================================================================================ 5. étoffe : patrons, puis simulation
def intermediaire(S, P, k):
    """pose à la fraction k du chemin entre le mannequin debout et la pose P (rotations locales interpolées)"""
    O = S['os']; q = [None] * 20; t = [None] * 20
    for i, o in enumerate(O):
        p = o['parent']
        if p < 0: q[i] = qmel([0, 0, 0, 1.0], P['q'][0], k); t[i] = melv(o['tete'], P['t'][0], k); continue
        lo = qmul(qinv(P['q'][p]), P['q'][i]); an = 2 * math.acos(borne(abs(lo[3]), -1, 1)); s = -1 if lo[3] < 0 else 1; ax = [s * lo[0], s * lo[1], s * lo[2]]
        q[i] = qmul(q[p], qaxe(ax, an * k) if an > 1e-6 else [0, 0, 0, 1.0]); t[i] = plus(t[p], qrot(q[p], moins(o['tete'], O[p]['tete'])))
    return {'q': q, 't': t}


def deformer_dq(p, w, S, P):
    """peau à quaternions duaux (garde les volumes aux articulations) ; p dans le repère du jeu, w (n, 20)"""
    q = np.array(P['q']); h = np.array([o['tete'] for o in S['os']]); R = qmat(q); T = np.array(P['t']) - np.einsum('nij,nj->ni', R, h); s = np.where(q @ q[2] < 0, -1.0, 1.0); q = q * s[:, None]
    x, y, z, c = q.T; tx, ty, tz = T.T; d = 0.5 * np.stack([tx * c + ty * z - tz * y, -tx * z + ty * c + tz * x, tx * y - ty * x + tz * c, -tx * x - ty * y - tz * z], 1)
    a, b = w @ q, w @ d; n = np.linalg.norm(a, axis=1)[:, None]; a = a / n; b = b / n; v, r = a[:, :3], a[:, 3:]; b3, br = b[:, :3], b[:, 3:]
    return p + 2 * np.cross(v, np.cross(v, p) + r * p) + 2 * (r * b3 - br * v + np.cross(v, b3))


class Champ:
    """distance signée approchée d’un nuage de points orientés, plus lisse que le maillage"""
    def __init__(self, v, n):
        from scipy.spatial import cKDTree
        self.v, self.n, self.a = v, n, cKDTree(v)
    def __call__(self, p, k=1):
        d, i = self.a.query(p, k=6, workers=FILS); r = p[:, None] - self.v[i]; h = (r * self.n[i]).sum(2); w = 1 / (d + 0.002) ** 2; w /= w.sum(1)[:, None]; pl = (h * w).sum(1); s = np.where(pl < 0, -1, 1)
        return np.where(d[:, 0] < 0.02, np.where(np.abs(pl) < d[:, 0], s * np.maximum(np.abs(pl), 0.0) * 0.5 + s * d[:, 0] * 0.5, s * d[:, 0]), s * d[:, 0])


def rampe(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def interp(x, *pts):
    """courbe lisse par points (abscisse, valeur)"""
    from scipy.interpolate import PchipInterpolator
    p = np.array(pts, float)
    return PchipInterpolator(p[:, 0], p[:, 1], extrapolate=False)(np.clip(x, p[0, 0], p[-1, 0]))


def long_membre(p, *noeuds):
    """abscisse le long d’une ligne brisée et distance à cette ligne, pour le côté droit (x > 0) ; les deux bouts sont prolongés"""
    A = np.array(noeuds, float); d2 = np.full(len(p), 9e9); s = np.zeros(len(p)); l0 = 0.0
    for i in range(len(A) - 1):
        u = A[i + 1] - A[i]; L = np.linalg.norm(u); u = u / L; t = (p - A[i]) @ u; t = np.clip(t, -9 if i == 0 else 0, 9 if i == len(A) - 2 else L); e = ((p - A[i] - t[:, None] * u) ** 2).sum(1); k = e < d2; d2[k] = e[k]; s[k] = l0 + t[k]; l0 += L
    return s, np.sqrt(d2)


def droite(p): return np.c_[np.abs(p[:, 0]), p[:, 1:]]                # ramène tout au côté droit
def sur_bras(p): return long_membre(droite(p), ARTIC['epaule'], ARTIC['coude'], ARTIC['poignet'])
def sur_jambe(p): return long_membre(droite(p), ARTIC['hanche'], ARTIC['genou'], ARTIC['cheville'])
L_BRAS = (0.2829, 0.5296)                                             # abscisses du coude et du poignet
HAUT_BOTTE = 0.272                                                    # hauteur de la tige des bottes au-dessus de la cheville
L_JAMBE = (0.4314, 0.8276)                                            # abscisses du genou et de la cheville


def part_bras(p):
    """0 dans le buste, 1 dans la manche"""
    q = droite(p); A = np.array(ARTIC['epaule']); u = np.array(ARTIC['coude']) - A; u /= np.linalg.norm(u)
    return rampe(-0.015, 0.045, (q - A) @ u) * rampe(0.150, 0.215, q[:, 0] + 0.30 * np.maximum(q[:, 2] - 1.30, 0) + 0.22 * np.maximum(1.30 - q[:, 2], 0) * 0)


def equiper(v, n):
    """le mannequin porte ses protections sous l’étoffe : genouillères, coudières, épaules"""
    v = v.copy(); q = droite(v); m = np.c_[n[:, 0] * np.sign(v[:, 0]), n[:, 1:]]; h = np.zeros(len(v))
    def bosse(c, r, e, d):                                            # centre, demi-axes, épaisseur, direction protégée
        x = (q - np.array(c)) / np.array(r); r2 = (x ** 2).sum(1); return e * rampe(1.0, 0.35, r2) * rampe(-0.1, 0.55, m @ (np.array(d) / np.linalg.norm(d)))
    G = np.array(ARTIC['genou']); C = np.array(ARTIC['coude']); E = np.array(ARTIC['epaule'])
    h += bosse(G + [0.0, 0.055, -0.005], (0.075, 0.09, 0.125), 0.016, (0.15, 1, 0)); h += bosse(C + [0.0, -0.045, -0.01], (0.07, 0.08, 0.11), 0.010, (0.35, -1, 0)); h += bosse(E + [0.03, -0.005, 0.02], (0.085, 0.09, 0.075), 0.007, (0.8, 0, 0.8))
    return v + n * h[:, None]


def etape_equipe():
    z = np.load(tra('mannequin.npz')); v = z['v']; n = normales(v, z['f']); np.savez_compressed(tra('equipe.npz'), v=equiper(v, n), f=z['f'], poids=z['poids'])
    z = np.load(tra('corps_fin.npz')); w = equiper(z['v'], z['n']); np.savez_compressed(tra('equipe_fin.npz'), v=w, n=z['n'])


def champ_vetement(h, bas, haut, sigma):
    """distance au mannequin équipé sur une grille, lissée (l’étoffe ne suit pas les creux)"""
    from scipy.ndimage import gaussian_filter
    z = np.load(tra('equipe_fin.npz')); C = Champ(z['v'], z['n']); bas = np.array(bas, float); m = np.ceil((np.array(haut) - bas) / h).astype(int) + 1; ax = [bas[i] + h * np.arange(m[i]) for i in range(3)]; g = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3)
    d, _ = C.a.query(g[:, :], k=1, distance_upper_bound=0.09, workers=FILS); F = np.full(len(g), 0.09, np.float32); k = np.isfinite(d); F[k] = C(g[k])
    # loin de la peau, le signe : intérieur si le point est plus profond que 9 cm, ce qui n’arrive que dans le tronc
    t = (np.abs(g[:, 0]) < 0.10) & (np.abs(g[:, 1] - 0.03) < 0.09) & (g[:, 2] > 0.95) & (g[:, 2] < 1.42) & ~k; F[t] = -0.09
    F = F.reshape(m); return [gaussian_filter(F, x / h) for x in sigma], g, m, bas


def patron_veste(h=0.006):
    (F, F2), g, m, o = champ_vetement(h, (-0.50, -0.24, 0.76), (0.50, 0.24, 1.58), (0.011, 0.026)); s, d = sur_bras(g); a = part_bras(g); b = rampe(1.42, 1.34, g[:, 2]) * (1 - a); F = F.ravel() * (1 - b) + F2.ravel() * b
    e_b = interp(s, (0, 0.012), (0.10, 0.017), (L_BRAS[0], 0.018), (0.40, 0.017), (0.47, 0.012), (0.55, 0.0075)); e_t = interp(g[:, 2], (0.78, 0.026), (0.90, 0.028), (1.00, 0.032), (1.10, 0.030), (1.24, 0.020), (1.36, 0.011), (1.44, 0.008), (1.50, 0.013), (1.58, 0.018))
    G = F - (e_t * (1 - a) + e_b * a); v, q = filets(G.reshape(m).astype(np.float32), h, o); return v, q


def patron_pantalon(h=0.006):
    (F,), g, m, o = champ_vetement(h, (-0.34, -0.24, 0.28), (0.34, 0.24, 1.12), (0.013,)); s, d = sur_jambe(g); q = droite(g)
    e_j = interp(s, (0, 0.016), (0.12, 0.019), (0.30, 0.018), (L_JAMBE[0], 0.014), (0.52, 0.012), (0.58, 0.008), (0.66, 0.005)); e_t = interp(g[:, 2], (0.78, 0.018), (0.90, 0.015), (1.0, 0.010), (1.1, 0.008)); a = rampe(0.90, 0.80, g[:, 2])
    # entrejambe un peu bas : une étoffe tendue entre les cuisses
    r = np.sqrt((g[:, 0] / 1.0) ** 2 + ((g[:, 2] - 0.835) / 0.9) ** 2 + ((g[:, 1] - 0.005) / 1.25) ** 2); G = F.ravel() - (e_t * (1 - a) + e_j * a); k = 0.03; b = r - 0.062; w = np.clip(0.5 + 0.5 * (b - G) / k, 0, 1); G = b * (1 - w) + G * w - k * w * (1 - w)
    v, q = filets(G.reshape(m).astype(np.float32), h, o); return v, q


def trancher(v, q, plans):
    """coupe un maillage par des plans (point, normale : côté enlevé), garde le plus gros morceau"""
    import bpy, bmesh
    from scipy import sparse
    o = vers_blender('coupe', v, q); bm = bmesh.new(); bm.from_mesh(o.data)
    for p, n, zone in plans:
        ge = [x for x in bm.verts[:] + bm.edges[:] + bm.faces[:] if all(zone(w.co) for w in (x.verts if hasattr(x, 'verts') else [x]))]; bmesh.ops.bisect_plane(bm, geom=ge, plane_co=p, plane_no=n, clear_outer=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4]); bm.to_mesh(o.data); bm.free(); v, f = de_blender(o, False); bpy.data.objects.remove(o)
    e = aretes(f); n, l = sparse.csgraph.connected_components(sparse.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(v), len(v))), directed=False); c = np.bincount(l).argmax(); f = f[l[f[:, 0]] == c]; return compacter(v, f)


OURLET, OURLET_FINI = 0.845, 0.868                                    # bas de la veste, mannequin debout : tel que simulé, puis une fois coupé net (l’étoffe se chiffonne contre la selle)


def etape_patrons(h=0.006, suf=''):
    blender(); W = np.array(ARTIC['poignet']); E = np.array(ARTIC['coude']); u = (W - E) / np.linalg.norm(W - E); v, q = patron_veste(h); dire('veste brute', len(v)); pl = []
    for s in (1, -1):
        c = (W - u * 0.010) * [s, 1, 1]; pl.append((c, u * [s, 1, 1], (lambda s: lambda p: p.x * s > 0.25)(s)))
    pl.append(((0, 0.02, 1.505), (0, 0.18, 1), lambda p: p.z > 1.40)); pl.append(((0, 0, OURLET), (0, -0.12, -1), lambda p: abs(p.x) < 0.27 and p.z < 0.98)); v, q = trancher(v, q, pl); np.savez_compressed(tra('patron_veste%s.npz' % suf), v=v, f=q); dire('veste', len(v), len(q), v.min(0).round(3), v.max(0).round(3))
    G = np.array(ARTIC['genou']); A = np.array(ARTIC['cheville']); u = (A - G) / np.linalg.norm(A - G); v, q = patron_pantalon(h); pl = [((0, 0, 1.035), (0, 0, 1), lambda p: p.z > 0.9)]
    for s in (1, -1): pl.append(((G + u * 0.20) * [s, 1, 1], u * [s, 1, 1], (lambda s: lambda p: p.x * s > 0 and p.z < 0.6)(s)))
    v, q = trancher(v, q, pl); np.savez_compressed(tra('patron_pantalon%s.npz' % suf), v=v, f=q); dire('pantalon', len(v), len(q), v.min(0).round(3), v.max(0).round(3))


def poids_proches(v):
    """poids du mannequin transportés à un vêtement debout, puis adoucis"""
    from scipy.spatial import cKDTree
    z = np.load(tra('equipe.npz')); a = cKDTree(z['v']); d, i = a.query(v, k=8, workers=FILS); w = 1 / (d + 0.004) ** 2; w /= w.sum(1)[:, None]
    return (z['poids'][i] * w[:, :, None]).sum(1)


def mannequin_anime(images, montee, extra=None, pres=None):
    """suite des positions du mannequin équipé, du debout à la référence ; seules les parties utiles à l’étoffe sont gardées"""
    S = json.load(open(tra('debout.json'))); P = json.load(open(tra('reference.json')))['pose']; z = np.load(tra('equipe.npz')); v, f, w = z['v'], z['f'], z['poids'].astype(float)
    if extra is not None: v = v + normales(v, f) * extra(v)[:, None]
    g = (w[:, RANG['tete']] < 0.6) & (w[:, RANG['mainG']] + w[:, RANG['mainD']] < 0.7) & (w[:, RANG['piedG']] + w[:, RANG['piedD']] < 0.5); v2, f2, w2 = compacter(v, f[g[f].all(1)], w)
    poses = [intermediaire(S, P, k) if k > 0 else None for k in montee]
    if pres is not None: from scipy.spatial import cKDTree; d, _ = cKDTree(pres).query(v2, k=1, distance_upper_bound=0.09, workers=FILS); v2, f2, w2 = compacter(v2, f2[np.isfinite(d)[f2].all(1)], w2)
    def suite(x, wx): return np.array([x if p is None else vers_atelier(deformer_dq(vers_jeu(x), wx, S, p)) for p in poses])
    return v2, f2, suite(v2, w2), suite


NOYAU_C = r"""
#include <math.h>
#include <stdlib.h>
/* Noyau du tissu : contraintes résolues une à une, contacts trouvés par une table de cases. Sommets : 3 réels chacun ; w = 0 pour un sommet tenu. */
void liens(long n, const int *i, const int *j, const double *l0, const double *ct, const double *cc, const double *w, double *p) {
  for (long k = 0; k < n; k++) { double *a = p + 3 * i[k], *b = p + 3 * j[k], wa = w[i[k]], wb = w[j[k]]; if (wa + wb == 0) continue;
    double x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2], l = sqrt(x * x + y * y + z * z) + 1e-12, C = l - l0[k], al = C > 0 ? ct[k] : cc[k]; if (al > 1e8) continue;
    double s = -C / (wa + wb + al) / l; a[0] += s * wa * x; a[1] += s * wa * y; a[2] += s * wa * z; b[0] -= s * wb * x; b[1] -= s * wb * y; b[2] -= s * wb * z; } }
/* flexion : le sommet b reste près du milieu de a et c (écart au repos d0) */
void flexions(long n, const int *t, const double *d0, const double *al, const double *w, double *p) {
  for (long k = 0; k < n; k++) { double *a = p + 3 * t[3 * k], *b = p + 3 * t[3 * k + 1], *c = p + 3 * t[3 * k + 2], wa = w[t[3 * k]], wb = w[t[3 * k + 1]], wc = w[t[3 * k + 2]], e[3], l = 0;
    for (int q = 0; q < 3; q++) { e[q] = b[q] - 0.5 * (a[q] + c[q]); l += e[q] * e[q]; } l = sqrt(l) + 1e-12; double C = l - d0[k], s; if (C <= 0) continue;
    s = -C / (wb + 0.25 * (wa + wc) + al[k]) / l; for (int q = 0; q < 3; q++) { b[q] += s * wb * e[q]; a[q] -= 0.5 * s * wa * e[q]; c[q] -= 0.5 * s * wc * e[q]; } } }
#define T 131072
static int deb[T + 1];
static unsigned cle(long x, long y, long z) { return ((unsigned long)(x * 73856093L ^ y * 19349663L ^ z * 83492791L)) & (T - 1); }
static int *ranger(long n, const double *p, double m) { int *o = malloc(n * sizeof(int)), *k = malloc(n * sizeof(int)); for (long i = 0; i <= T; i++) deb[i] = 0;
  for (long i = 0; i < n; i++) { k[i] = cle(floor(p[3 * i] / m), floor(p[3 * i + 1] / m), floor(p[3 * i + 2] / m)); deb[k[i] + 1]++; } for (long i = 0; i < T; i++) deb[i + 1] += deb[i];
  int *c = malloc(T * sizeof(int)); for (long i = 0; i < T; i++) c[i] = deb[i]; for (long i = 0; i < n; i++) o[c[k[i]]++] = i; free(c); free(k); return o; }
/* l’étoffe ne se traverse pas : deux sommets éloignés au repos restent à la distance e */
void soi(long n, double *p, const double *r, const double *w, double e) { int *o = ranger(n, p, e);
  for (long i = 0; i < n; i++) { long X = floor(p[3 * i] / e), Y = floor(p[3 * i + 1] / e), Z = floor(p[3 * i + 2] / e);
    for (long a = X - 1; a <= X + 1; a++) for (long b = Y - 1; b <= Y + 1; b++) for (long c = Z - 1; c <= Z + 1; c++) { unsigned h = cle(a, b, c);
      for (int q = deb[h]; q < deb[h + 1]; q++) { long j = o[q]; if (j <= i || w[i] + w[j] == 0) continue; double x = p[3 * i] - p[3 * j], y = p[3 * i + 1] - p[3 * j + 1], z = p[3 * i + 2] - p[3 * j + 2], d = x * x + y * y + z * z; if (d >= e * e) continue;
        double u = r[3 * i] - r[3 * j], v = r[3 * i + 1] - r[3 * j + 1], t = r[3 * i + 2] - r[3 * j + 2]; if (u * u + v * v + t * t < 4.84 * e * e) continue;
        d = sqrt(d) + 1e-9; double s = 0.8 * (e - d) / d / (w[i] + w[j]); p[3 * i] += s * w[i] * x; p[3 * i + 1] += s * w[i] * y; p[3 * i + 2] += s * w[i] * z; p[3 * j] -= s * w[j] * x; p[3 * j + 1] -= s * w[j] * y; p[3 * j + 2] -= s * w[j] * z; } } } free(o); }
/* contact avec le corps : plan du sommet le plus proche ; avant et b0 donnent le glissement, freiné par le frottement f */
void corps(long n, double *p, const double *avant, const double *w, long nb, const double *b, const double *b0, const double *nn, double e, double m, double f) { int *o = ranger(nb, b, m);
  for (long i = 0; i < n; i++) { if (w[i] < 0) continue; double *q = p + 3 * i; long X = floor(q[0] / m), Y = floor(q[1] / m), Z = floor(q[2] / m), k = -1; double dm = m * m;
    for (long a = X - 1; a <= X + 1; a++) for (long y = Y - 1; y <= Y + 1; y++) for (long c = Z - 1; c <= Z + 1; c++) { unsigned h = cle(a, y, c); for (int g = deb[h]; g < deb[h + 1]; g++) { const double *v = b + 3 * o[g]; double d = (v[0] - q[0]) * (v[0] - q[0]) + (v[1] - q[1]) * (v[1] - q[1]) + (v[2] - q[2]) * (v[2] - q[2]); if (d < dm) { dm = d; k = o[g]; } } }
    if (k < 0) continue; const double *v = b + 3 * k, *u = nn + 3 * k, *v0 = b0 + 3 * k; double s = (q[0] - v[0]) * u[0] + (q[1] - v[1]) * u[1] + (q[2] - v[2]) * u[2]; if (s >= e) continue; double t[3], z = 0; for (int c = 0; c < 3; c++) q[c] += (e - s) * u[c];
    for (int c = 0; c < 3; c++) { t[c] = q[c] - avant[3 * i + c] - (v[c] - v0[c]); z += t[c] * u[c]; } for (int c = 0; c < 3; c++) q[c] -= f * (t[c] - z * u[c]); } free(o); }
"""


def compiler(code, nom):
    """compile (une fois) un petit noyau en C et le charge"""
    import ctypes, hashlib, subprocess
    f = tra('%s_%s.so' % (nom, hashlib.sha1(code.encode()).hexdigest()[:10]))
    if not os.path.exists(f): open(tra(nom + '.c'), 'w').write(code); subprocess.check_call([os.environ.get('CC', 'cc'), '-O3', '-ffast-math', '-shared', '-fPIC', '-o', f, tra(nom + '.c'), '-lm', '-lpthread'])
    return ctypes.CDLL(f)


def noyau():
    """le noyau du tissu, prêt à servir"""
    import ctypes; L = compiler(NOYAU_C, 'etoffe'); R = np.ctypeslib.ndpointer(np.float64, flags='C'); I = np.ctypeslib.ndpointer(np.int32, flags='C'); n, d = ctypes.c_long, ctypes.c_double
    L.liens.argtypes = [n, I, I, R, R, R, R, R]; L.flexions.argtypes = [n, I, R, R, R, R]; L.soi.argtypes = [n, R, R, R, d]; L.corps.argtypes = [n, R, R, R, n, R, R, R, d, d, d]
    for q in (L.liens, L.flexions, L.soi, L.corps): q.restype = None
    return L


def triplets(x, e, saut=1):
    """pour chaque sommet, les voisins opposés (droite passant par lui) : la flexion de l’étoffe se lit sur ces trois points. saut : 2 pour des bras deux fois plus longs"""
    nv = len(x); v = [[] for _ in range(nv)]
    for a, b in e: v[a].append(b); v[b].append(a)
    if saut == 2:
        # le prolongement de chaque arête
        w = [[] for _ in range(nv)]
        for a in range(nv):
            for b in v[a]:
                q = [c for c in v[b] if c != a]
                if q: d = x[b] - x[a]; u = x[q] - x[b]; c = u @ d / (np.linalg.norm(u, axis=1) * np.linalg.norm(d) + 1e-12); k = int(np.argmax(c)); w[a].append(q[k]) if c[k] > 0.8 else None
        v = w
    T = set()
    for b in range(nv):
        q = v[b]
        if len(q) < 2: continue
        d = x[q] - x[b]; d = d / (np.linalg.norm(d, axis=1)[:, None] + 1e-12); c = d @ d.T
        for i in range(len(q)):
            j = int(np.argmin(c[i]))
            if c[i, j] < -0.8: T.add((min(q[i], q[j]), b, max(q[i], q[j])))
    return np.array(sorted(T), np.int32)


def paires(x, n, longueur_, par_sommet=2, graine=3):
    """paires de sommets distants d’à peu près « longueur_ » sur la même face de l’étoffe ; elles ne font que borner l’allongement"""
    from scipy.spatial import cKDTree
    r = np.random.default_rng(graine); a = cKDTree(x); P = []
    for t in range(par_sommet):
        d = r.normal(size=x.shape); d -= (d * n).sum(1)[:, None] * n; d /= np.linalg.norm(d, axis=1)[:, None]; _, j = a.query(x + d * longueur_, k=1, workers=FILS); l = np.linalg.norm(x[j] - x, axis=1); g = (l > 0.75 * longueur_) & (l < 1.25 * longueur_) & ((n * n[j]).sum(1) > 0.55); P.append(np.c_[np.flatnonzero(g), j[g]])
    P = np.unique(np.sort(np.concatenate(P), 1), axis=0); m = (x[P[:, 0]] + x[P[:, 1]]) / 2; d, _ = a.query(m, k=1, workers=FILS); return P[d < 0.25 * longueur_]


def etoffe(nom, x, f, repos, tenue, cible, corps, images, pas=24, flexion=1.4e-4, epais=0.0045, soi=0.0060, gravite=9.81, frein=2.0, frot=(0.06, 0.30), calme=20, obstacle=None, pousser=None, retrait=None, raide=None, temoin=None):
    """Tissu simulé (dynamique par positions, petits pas) : presque inextensible, libre de flamber, posé sur un corps animé, sans se traverser.
    x : départ ; repos : forme sans tension (coupe du vêtement) ; tenue : 0 libre, 1 conduit par cible(t), entre les deux : rappelé vers elle ; corps(t) → (points, normales) ; t va de 0 à 1 sur « images ».
    flexion : raideur en flexion par masse surfacique (m⁴/s² ; nylon épais : 1 à 4 · 10⁻⁴) ; calme : images de repos à la fin ; obstacle(p) → (distance, normale) pour la selle ;
    pousser(p, w, i) : ce qui appuie sur l’étoffe (sac, bretelles), i images après la fin du mouvement ; retrait, raide : rétrécissement et raideur par sommet (ourlets, fermeture)"""
    t0 = time.time(); N = noyau(); x = np.array(x, float); repos = np.ascontiguousarray(repos, float); nv = len(x); f = np.asarray(f); e = aretes(f); n0 = normales(repos, f); k4 = f[f[:, 3] >= 0] if f.shape[1] == 4 else np.zeros((0, 4), int); dg = np.unique(np.sort(np.concatenate([k4[:, [0, 2]], k4[:, [1, 3]]]), 1), axis=0)
    L = lambda c: np.linalg.norm(repos[c[:, 0]] - repos[c[:, 1]], axis=1); le = L(e); h = 1 / 30 / pas; pasm = float(np.median(le)); rng = np.random.default_rng(1)
    if retrait is not None: le = le * (1 - (retrait[e[:, 0]] + retrait[e[:, 1]]) / 2)
    l3, l4 = paires(repos, n0, 0.05, 1, 7), paires(repos, n0, 0.12, 1, 9); C = [(l4, L(l4) * 1.04, 0.0, 1e9), (l3, L(l3) * 1.02, 0.0, 1e9), (dg, L(dg), 3.0, 6.0), (e, le, 0.0, 0.02)]; m = [rng.permutation(len(c[0])) for c in C]
    ci = np.concatenate([c[0][o, 0] for c, o in zip(C, m)]).astype(np.int32); cj = np.concatenate([c[0][o, 1] for c, o in zip(C, m)]).astype(np.int32); l0 = np.concatenate([c[1][o] for c, o in zip(C, m)]); ct = np.concatenate([np.full(len(o), c[2]) for c, o in zip(C, m)]); cc = np.concatenate([np.full(len(o), c[3]) for c, o in zip(C, m)])
    t1, t2 = triplets(repos, e), triplets(repos, e, 2); t1, t2 = (np.ascontiguousarray(rng.permutation(t)) for t in (t1, t2)); d0 = lambda t: np.linalg.norm(repos[t[:, 1]] - (repos[t[:, 0]] + repos[t[:, 2]]) / 2, axis=1); d1, d2 = d0(t1), d0(t2); a1, a2 = (1 / (4 * flexion * 0.5 / (pasm * k) ** 4 * k * k * h * h) for k in (1, 2))
    ra = np.ones(nv) if raide is None else raide; al1, al2 = a1 / ra[t1[:, 1]], a2 / ra[t2[:, 1]]; w = np.where(tenue >= 1, 0.0, 1.0); wc = np.where(tenue >= 1, -1.0, 1.0); fixe = tenue >= 1; mi = (tenue > 0) & ~fixe; tm = tenue[mi][:, None]; v = np.zeros_like(x); total = (images + calme) * pas
    dire('  %s : %d sommets (%.1f mm), %d liens, %d + %d flexions, souplesses %.2f et %.2f' % (nom, nv, pasm * 1e3, len(ci), len(t1), len(t2), a1, a2)); b0, _ = corps(0.0)
    for k in range(total):
        t = min(1.0, (k + 1) / (images * pas)); p = x + v * h; p[:, 2] -= gravite * h * h * w; q = cible(t); p[fixe] = q[fixe]; p[mi] += (q[mi] - p[mi]) * tm
        N.flexions(len(t2), t2, d2, al2, w, p); N.flexions(len(t1), t1, d1, al1, w, p); N.liens(len(ci), ci, cj, l0, ct, cc, w, p)
        if soi: N.soi(nv, p, repos, w, soi)
        b, bn = corps(t); b, bn = np.ascontiguousarray(b), np.ascontiguousarray(bn); N.corps(nv, p, x, wc, len(b), b, b0, bn, epais, 0.022, frot[k > (images + 4) * pas]); b0 = b
        if obstacle is not None:
            sd, on = obstacle(p); g = (sd < epais * 0.5) & (w > 0); p[g] += (epais * 0.5 - sd[g])[:, None] * on[g]; gl = p[g] - x[g]; gl -= (gl * on[g]).sum(1)[:, None] * on[g]; p[g] -= 0.3 * gl
        if pousser is not None: pousser(p, w, k / pas - images)
        v = (p - x) / h * math.exp(-frein * (3 if k > (images + calme * 0.5) * pas else 1) * h); vm = np.linalg.norm(v, axis=1); v *= np.minimum(1, 2.5 / np.maximum(vm, 1e-9))[:, None]; x = p
        if (k + 1) % (pas * 10) == 0:
            if temoin is not None: temoin[(k + 1) // pas] = x.copy()
            dire('    image %d : %.0f s, tension %.3f (98 %%), compression %.3f (2 %%), vitesse %.3f m/s' % ((k + 1) // pas, time.time() - t0, *np.percentile(np.linalg.norm(x[e[:, 0]] - x[e[:, 1]], axis=1) / le, (98, 2)), np.median(vm)))
    return x


def etirer(v, le_long=1.05, haut=1.04, tour=1.02, taille=0.0):
    """patron au repos : manches et corps plus longs que le mannequin, pour que l’étoffe fasse des plis"""
    q = droite(v); s, _ = sur_bras(v); a = part_bras(v); A, E, W = (np.array(ARTIC[k]) for k in ('epaule', 'coude', 'poignet')); u1 = (E - A) / np.linalg.norm(E - A); u2 = (W - E) / np.linalg.norm(W - E)
    dep = (le_long - 1) * (np.clip(s, 0, L_BRAS[0])[:, None] * u1 + np.clip(s - L_BRAS[0], 0, 1)[:, None] * u2); r = q + dep * a[:, None]; r[:, 2] -= (haut - 1) * np.clip(1.40 - q[:, 2], 0, 1) * (1 - a); r[:, 0] = np.where(a < 0.5, r[:, 0], r[:, 0]); m = 1 + (tour - 1 + taille * rampe(0.88, 1.00, q[:, 2]) * rampe(1.27, 1.12, q[:, 2])) * (1 - a)  # coupe droite : du mou à la taille
    r[:, 0] = r[:, 0] * m; r[:, 1] = (r[:, 1] - 0.02) * m + 0.02; r[:, 0] *= np.where(v[:, 0] < 0, -1, 1); return r


def corps_continu(k0, extra=None, pres=None, n=24):
    """mannequin équipé entre la fraction k0 et la référence : t ∈ [0, 1] → points et normales ; et la fonction qui fait suivre des points liés au corps"""
    v, f, vs, suite = mannequin_anime(0, [k0 + (1 - k0) * i / (n - 1) for i in range(n)], extra, pres); N = [normales(x, f) for x in vs]
    def a(t): s = rampe(0, 1, t) * (n - 1); i = min(int(s), n - 2); u = s - i; return vs[i] * (1 - u) + vs[i + 1] * u, N[i] * (1 - u) + N[i + 1] * u
    def suivi(x, w):
        S = suite(x, w)
        def b(t): s = rampe(0, 1, t) * (n - 1); i = min(int(s), n - 2); u = s - i; return S[i] * (1 - u) + S[i + 1] * u
        return b
    return a, suivi, f


def coupe(v, w, k):
    """la forme du vêtement cousu : patron debout, allongé, puis courbé à la fraction k de la posture (manches et genoux préformés)"""
    S = json.load(open(tra('debout.json'))); P = json.load(open(tra('reference.json')))['pose']; return vers_atelier(deformer_dq(vers_jeu(v), w, S, intermediaire(S, P, k)))


VESTE = dict(k0=0.35, le_long=1.12, haut=1.055, tour=1.03, taille=0.09, images=45, calme=30, remonte=0.020, flexion=7e-4)


def selle(p):
    """selle d’essai : un coussin arrondi de 32 cm de large dont le dessus passe par l’assise"""
    a = np.abs(p[:, 0]) - 0.105; r = 0.055; b = p[:, 2] + r; u = np.maximum(a, 0); w = np.maximum(b, 0); l = np.sqrt(u * u + w * w) + 1e-9; d = np.where((a > 0) | (b > 0), l, np.maximum(a, b)) - r; n = np.c_[np.sign(p[:, 0]) * u / l, np.zeros(len(p)), w / l]; k = (a <= 0) & (b <= 0); n[k] = [0, 0, 1]
    return np.where((p[:, 1] > -0.55) & (p[:, 1] < 0.30), d, 1.0), n


def etape_veste(h=None):
    ess = os.environ.get('ESSAI'); r = dict(VESTE); r.update(json.loads(os.environ.get('VESTE', '{}')))
    if ess and not os.path.exists(tra('patron_veste_%s.npz' % ess)): etape_patrons(float(ess), '_' + ess)
    z = np.load(tra('patron_veste%s.npz' % ('_' + ess if ess else ''))); v, f = z['v'], z['f']; w = poids_proches(v); k0 = r.pop('k0'); corps, suivi, _ = corps_continu(k0, lambda p: 0.010 * rampe(0.99, 0.93, p[:, 2]), v); re = coupe(etirer(v, *(r.pop(c) for c in ('le_long', 'haut', 'tour', 'taille'))), w, k0)
    # poignets et col tenus ; l’ourlet, serré par son cordon, reste accroché aux hanches un peu plus haut : l’étoffe blouse au-dessus
    s, _ = sur_bras(v); a = part_bras(v); bas = (v[:, 2] < OURLET + 0.016 - 0.12 * v[:, 1]) & (a < 0.5); ep = np.where(((s > L_BRAS[1] - 0.020) & (a > 0.5)) | (v[:, 2] > 1.488), 1.0, 0.03 * bas); ra = 1 + 14 * rampe(OURLET + 0.045, OURLET + 0.022, v[:, 2] + 0.12 * v[:, 1]) * (1 - a) + 5 * rampe(0.016, 0.006, np.abs(v[:, 0])) * (v[:, 1] > 0.02) + 6 * a * rampe(L_BRAS[1] - 0.055, L_BRAS[1] - 0.035, s); ret = 0.03 * rampe(OURLET + 0.060, OURLET + 0.020, v[:, 2]) * (1 - a); T = {}
    vc = v.copy(); vc[:, 2] += r.pop('remonte') * bas; x0 = coupe(vc, w, k0); d = re - x0; T_ = suivi(vc, w); cib = lambda t: T_(t) + d * (1 - rampe(0, 0.35, t)); x = re + np.random.default_rng(1).normal(size=re.shape) * 3e-4
    p = etoffe('veste', x, f, re, ep, cib, corps, retrait=ret, raide=ra, temoin=T, obstacle=selle, pousser=Sac().pousser, **r); np.savez_compressed(tra('veste_simu%s.npz' % ('_essai' if ess else '')), v=p, f=f, debout=v, poids=w)


PANTALON = dict(k0=0.40, long=1.07, images=45, calme=30, flexion=7e-4)


def etape_pantalon():
    ess = os.environ.get('ESSAI'); r = dict(PANTALON); r.update(json.loads(os.environ.get('PANTALON', '{}'))); z = np.load(tra('patron_pantalon%s.npz' % ('_' + ess if ess else ''))); v, f = z['v'], z['f']; w = poids_proches(v); k0 = r.pop('k0'); G, C = np.array(ARTIC['genou']), np.array(ARTIC['cheville'])
    # la botte sous l’étoffe : la jambe est plus épaisse à partir du haut de tige
    haut = np.linalg.norm(G - C) - HAUT_BOTTE; bo = lambda p: 0.009 * rampe(haut - 0.012, haut + 0.006, ((droite(p) - G) @ ((C - G) / np.linalg.norm(C - G)))) * (p[:, 2] < 0.6); corps, suivi, _ = corps_continu(k0, bo, v)
    # allongé le long de la jambe, et large à la fesse
    q = droite(v); s, _ = sur_jambe(v); a = rampe(0.93, 0.84, v[:, 2]); u = (G - np.array(ARTIC['hanche'])); u /= np.linalg.norm(u); e = q + (r.pop('long') - 1) * np.clip(s, 0, 0.62)[:, None] * u * a[:, None]; e[:, 0] *= np.where(v[:, 0] < 0, -1, 1); re = coupe(e, w, k0); x0 = coupe(v, w, k0)
    ep = np.where((v[:, 2] > 1.022) | ((s > L_JAMBE[0] + 0.182) & (v[:, 2] < 0.6)), 1.0, 0.0); T_ = suivi(v, w); d = re - x0; cib = lambda t: T_(t) + d * (1 - rampe(0, 0.35, t)); T = {}
    p = etoffe('pantalon', re + np.random.default_rng(2).normal(size=re.shape) * 3e-4, f, re, ep, cib, corps, obstacle=selle, temoin=T, **r); np.savez_compressed(tra('pantalon_simu%s.npz' % ('_essai' if ess else '')), v=p, f=f, debout=v, poids=w)


# ============================================================================================================ 6. formes pleines : champs de distance
def smin(a, b, k):
    """réunion à raccord fondu de rayon k"""
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k): return -smin(-a, -b, k)
def longueur(*c): return np.sqrt(sum(x * x for x in c))


def grille(h, bas, haut):
    bas = np.array(bas, float); n = np.ceil((np.array(haut) - bas) / h).astype(int) + 1; ax = [(bas[i] + h * np.arange(n[i])).astype(np.float32) for i in range(3)]
    return np.meshgrid(*ax, indexing='ij', sparse=True), n, bas


def norme_super(u, v, n): return (np.abs(u) ** n + np.abs(v) ** n) ** (1 / n)


def rect_rond(u, v, a, b, r):
    qu, qv = np.abs(u) - a + r, np.abs(v) - b + r
    return longueur(np.maximum(qu, 0), np.maximum(qv, 0)) + np.minimum(np.maximum(qu, qv), 0) - r


def pentes(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def mailler(champ, h, bas, haut, miroir=False, precis=2):
    """maille champ(x, y, z) < 0 ; miroir : seule la moitié x ≥ 0 est calculée. Les sommets sont ramenés sur la surface."""
    b2 = [-1.5 * h if miroir else bas[0], bas[1], bas[2]]; (x, y, z), n, o = grille(h, b2, haut); F = np.broadcast_to(champ(x, y, z), n).astype(np.float32)
    if miroir: x2 = np.arange(-haut[0], haut[0] + h, h); F2 = np.empty((len(x2),) + F.shape[1:], np.float32); g = (np.abs(x2) - o[0]) / h; i = np.clip(g.astype(int), 0, n[0] - 2); w = (g - i).astype(np.float32)[:, None, None]; F2[:] = F[i] * (1 - w) + F[i + 1] * w; F = F2; o = np.array([x2[0], o[1], o[2]])
    v, q = filets(F, h, o); e = h * 0.35; f = lambda p: champ(*(p.T.astype(np.float64)))
    for _ in range(precis):
        d = f(v); g = np.stack([(f(v + e * u) - f(v - e * u)) / (2 * e) for u in np.eye(3)], 1); v = v - np.clip(d / np.maximum((g * g).sum(1), 0.05), -h * 0.6, h * 0.6)[:, None] * g
    return v, q


# ---------------------------------------------------------------------------------------------------------------- casque
# Repère du casque : origine au milieu du crâne, x à droite, y vers l’avant, z en haut (mètres). Tête : demi-largeur 0,083, front +0,113, nuque −0,100, sommet +0,105, menton −0,140.
CASQUE_O = (0.0, 0.040, 1.672)                                        # cette origine, sur le mannequin debout


def courbe(x, *pts):
    """courbe lisse par points, en simple précision, pour les champs de distance"""
    from scipy.interpolate import PchipInterpolator
    p = np.array(pts, float); g = np.linspace(p[0, 0], p[-1, 0], 1500)
    return np.interp(x, g, PchipInterpolator(p[:, 0], p[:, 1])(g)).astype(np.float32)


def cas_profil(x, y, z):
    """volume lisse du casque : calotte, arête centrale, ceinture en retrait. Rend la distance approchée."""
    ax = np.abs(x); yc = y - 0.003; R = longueur(x, yc, z)
    def norme_(a, b1, b2, c1, c2, nh, nv):                               # demi-axes : x ; y avant, arrière ; z haut, bas
        b = np.where(yc > 0, b1, b2); c = np.where(z > 0, c1, mel(c2, 0.235, pentes(yc, -0.075, 0.045))); nz = np.where(z > 0, nv, 2.6); r = norme_super(ax / a, yc / b, nh); return (r ** nz + np.abs(z / c) ** nz) ** (1 / nz)
    f = lambda g: R * (1 - 1 / np.maximum(g, 1e-3)); d = f(norme_(0.1255, 0.150, 0.1490, 0.1440, 0.166, 2.16, 2.16))
    # crête centrale : bande plus haute de 6 mm, qui se resserre vers la nuque
    d = smin(d, f(norme_(0.060, 0.146, 0.1560, 0.1505, 0.166, 3.8, 2.10)), 0.005)
    # ceinture : sous une ligne qui file des joues vers la nuque, la coque rentre de 5 mm par une marche adoucie
    zs = -0.036 + 0.05 * np.clip(-y - 0.02, 0, 0.09) - 0.42 * np.clip(-y - 0.085, 0, 0.1); d = d + 0.0050 * pentes(zs - z, -0.0020, 0.0020) * pentes(y, 0.095, 0.03)
    return d


def cas_menton(x, y, z):
    """mentonnière : un U tendu vers l’avant, plus haut sur les côtés"""
    ax = np.abs(x); av = courbe(z, (-0.19, 0.166), (-0.168, 0.181), (-0.135, 0.200), (-0.105, 0.206), (-0.080, 0.200), (-0.055, 0.183), (-0.02, 0.150)); la = courbe(z, (-0.19, 0.093), (-0.15, 0.107), (-0.11, 0.115), (-0.06, 0.120), (0.0, 0.122))
    yy = np.maximum(y, 0); r = norme_super(ax / la, yy / av, 2.16); dehors = (r - 1) * np.minimum(la, av) * 0.92; r2 = norme_super(ax / (la - 0.030), yy / (av - 0.034), 2.3); dedans = (1 - r2) * (np.minimum(la, av) - 0.03) * 0.92
    # étrave : deux plans qui se rejoignent au centre ; joue creusée derrière les ouïes
    dehors = smax(dehors, (y * 0.93 + ax * 0.367 - 0.2065 + 1.1 * np.clip(np.abs(z + 0.104) - 0.012, 0, 1) ** 1.3), 0.010); dehors = dehors + 0.0030 * pentes(longueur((y - 0.080) / 1.8, z + 0.098), 0.032, 0.008) + 0.006 * pentes(y, 0.070, 0.0) + 0.026 * pentes(y, 0.02, -0.06)
    haut = z - (-0.061 + 0.030 * pentes(ax, 0.045, 0.098)); bas = cas_bas(x, y, z); d = smax(dehors, dedans, 0.004); d = smax(d, haut, 0.012); d = smax(d, bas, 0.012); return smax(d, -y - 0.060, 0.02)


def cas_baie(x, y, z):
    """ouverture du regard (négatif : dans l’ouverture)"""
    ax = np.abs(x); an = np.arctan2(ax, y - 0.005); s = an * 0.128; haut = 0.050 - 0.010 * pentes(s, 0.06, 0.15); bas = -0.060 + 0.022 * pentes(s, 0.05, 0.14); m = (haut + bas) / 2; b = (haut - bas) / 2
    return smax(rect_rond(s, z - m, 0.158 - 0.18 * (z - 0.0) * 0, b, 0.030), -(longueur(x, y, z) - 0.05), 0.01)


def cas_bas(x, y, z):
    """bord inférieur : remonte légèrement sous les oreilles, redescend à la nuque"""
    return courbe(y, (-0.20, -0.096), (-0.14, -0.099), (-0.09, -0.113), (-0.03, -0.126), (0.03, -0.133), (0.09, -0.146), (0.15, -0.159), (0.20, -0.165), (0.24, -0.166)) - z


def cas_fentes(x, y, z):
    """prises et sorties d’air : (distance, profondeur)"""
    ax = np.abs(x); D = []
    def fente(cx, cy, cz, l, h, an, r=0.004):                             # dans le plan tangent approché : u le long du tour, w en hauteur
        th = np.arctan2(ax, y); t0 = math.atan2(cx, cy); R = math.hypot(cx, cy); u = (th - t0) * R; w = z - cz; c, s = math.cos(an), math.sin(an); return rect_rond(u * c + w * s, -u * s + w * c, l / 2, h / 2, r)
    D.append(fente(0.052, -0.135, 0.058, 0.044, 0.010, math.radians(24))); D.append(fente(0.050, -0.138, 0.036, 0.036, 0.009, math.radians(24)))     # sorties hautes, à l’arrière
    D.append(np.where(y < 0, rect_rond(ax, z + 0.076, 0.030, 0.0060, 0.004), 1.0))                                                                 # sortie basse, nuque
    D.append(fente(0.092, 0.150, -0.118, 0.040, 0.010, math.radians(-16))); D.append(fente(0.080, 0.165, -0.100, 0.034, 0.008, math.radians(-16)))    # ouïes de la mentonnière
    D.append(np.where(y > 0, rect_rond(ax, z + 0.103, 0.026, 0.0165, 0.006), 1.0))                                                                 # grille centrale
    D.append(np.where(y > 0.03, rect_rond(ax - 0.030, z - 0.092, 0.014, 0.006, 0.004), 1.0))                                                       # entrées du front, sous la casquette
    return np.minimum.reduce([np.broadcast_to(d, np.broadcast(x, y, z).shape) for d in D])


def champ_coque(x, y, z, simple=False):
    """simple, ici et plus bas : le volume seul, sans les détails que la cuisson rendra (pour le maillage de jeu)"""
    c = cas_profil(x, y, z); c = smax(c, cas_bas(x, y, z), 0.007); m = cas_menton(x, y, z); b = cas_baie(x, y, z); c = smax(c, -b, 0.006); d = smin(c, m, 0.030)
    d = smax(d, -b, 0.005); f = 1.0 if simple else cas_fentes(x, y, z); prof = cas_profil(x, y, z); creux = np.where(y > 0.09, smin(prof, m, 0.030), prof); d = smax(d, -np.maximum(f, -(creux + 0.009)), 0.0025)   # fentes profondes de 9 mm
    # ouverture du cou
    r = norme_super(x / 0.092, (y + 0.004) / np.where(y > 0, 0.150, 0.104), 2.3); cou = np.maximum((r - 1) * 0.09, z + 0.045); return smax(d, -cou, 0.006)


def champ_doublure(x, y, z):
    """garniture noire : bourrelet du cou, mousse autour du visage"""
    d = cas_profil(x, y, z) + 0.011; d = smax(d, cas_bas(x, y, z) - 0.009, 0.012); r = norme_super(x / 0.076, (y + 0.006) / np.where(y > 0, 0.120, 0.086), 2.2); d = smax(d, -np.maximum((r - 1) * 0.08, z + 0.100), 0.012)
    return smax(d, y - 0.112, 0.01)


# casquette : nappe z(x, y) sur un contour en plan
def cq_hauteur(x, y):
    ax = np.abs(x); zc = courbe(y, (-0.02, 0.146), (0.03, 0.1525), (0.09, 0.1595), (0.15, 0.1650), (0.21, 0.1655), (0.262, 0.1600), (0.29, 0.155)); D = courbe(y, (-0.02, 0.105), (0.02, 0.095), (0.05, 0.082), (0.09, 0.058), (0.14, 0.041), (0.20, 0.030), (0.27, 0.024))
    t = np.clip((ax - 0.040) / 0.080, 0, 1.3); return zc - D * t ** 1.75 + 0.0022 * pentes(ax, 0.0125, 0.0085)


def champ_casquette(x, y, z, simple=False):
    ax = np.abs(x); e = 0.002; zs = cq_hauteur(x, y); gx = (cq_hauteur(ax + e, y) - cq_hauteur(ax - e, y)) / (2 * e); gy = (cq_hauteur(x, y + e) - cq_hauteur(x, y - e)) / (2 * e); d = (z - zs) / np.sqrt(1 + gx * gx + gy * gy)
    yr = 0.060 - 0.062 * np.clip(ax / 0.118, 0, 1.2) ** 2.0; w = courbe(y, (-0.02, 0.119), (0.03, 0.1265), (0.08, 0.1225), (0.14, 0.1165), (0.20, 0.1065), (0.245, 0.092), (0.28, 0.075)); yf = 0.266 - 0.034 * np.clip(ax / 0.092, 0, 1.3) ** 2.6
    p = smax(smax(yr - y, ax - w, 0.020), y - yf, 0.030); bord = pentes(-p, 0.010, 0.004); ep = 0.0017 + 0.0010 * bord; d = smax(np.abs(d) - ep, p, 0.0022)
    # deux passages d’air allongés de chaque côté, et le plot central qui tient la casquette au casque
    for cy, l in () if simple else ((0.118, 0.019), (0.172, 0.016)): f = rect_rond((ax - 0.0815) * 0.97 + (y - cy) * 0.22, (y - cy) * 0.97 - (ax - 0.0815) * 0.22, 0.0055, l, 0.005); d = smax(d, -f, 0.002)
    plot = smax(smax(longueur(x / 1.35, y - 0.0745) - 0.0105, z - zs, 0.002), 0.118 - z, 0.002); return smin(d, plot, 0.006)


def cas_env(x, y, z):
    """enveloppe tendue du casque, sur laquelle passe la sangle du masque : elle franchit les creux sans les suivre"""
    yc = y - 0.003; R = longueur(x, yc, z); f = lambda a, b1, b2, h, v: R * (1 - 1 / np.maximum((norme_super(x / a, yc / np.where(yc > 0, b1, b2), h) ** v + np.abs(z / 0.20) ** v) ** (1 / v), 1e-3)); return smin(f(0.1262, 0.150, 0.1500, 2.16, 2.4), f(0.074, 0.146, 0.1568, 3.0, 2.4), 0.030) + 0.0012


def sangle_z(y): return courbe(y, (-0.18, -0.006), (-0.10, -0.005), (0.0, -0.003), (0.05, -0.004), (0.12, -0.006))


def champ_sangle(x, y, z):
    m = smin(cas_env(x, y, z), champ_coque(x, y, z, True) - 0.0006, 0.010); c = np.abs(z - sangle_z(y)) - 0.0215; d = smax(smax(m - 0.0024, -(m + 0.0022), 0.001), c, 0.0018); d = smax(d, y - 0.050, 0.002)
    # la sangle quitte la coque et rejoint le masque, tendue
    A, B = (0.1262, 0.036), (0.1015, 0.0905); l = math.hypot(B[0] - A[0], B[1] - A[1]); u, w = (B[0] - A[0]) / l, (B[1] - A[1]) / l; ax = np.abs(x); t = (ax - A[0]) * u + (y - A[1]) * w; e = np.abs(-(ax - A[0]) * w + (y - A[1]) * u) - 0.0012; d = smin(d, smax(smax(e, np.abs(t - l / 2) - l / 2, 0.001), np.abs(z - sangle_z(y)) - 0.0212, 0.0015), 0.002)
    # boucle de réglage, à gauche en arrière
    th = np.arctan2(x, -y); u = (th + 0.62) * 0.15; b = smax(rect_rond(u, z - sangle_z(y), 0.017, 0.0255, 0.004), np.abs(m - 0.0032) - 0.0032, 0.002); return np.minimum(d, b)


def mq_arc(x, y):
    """abscisse le long du masque et distance à sa face, vues de dessus"""
    ax = np.abs(x); yy = np.maximum(y - 0.030, 0); r = norme_super(ax / 0.1060, yy / 0.1290, 2.35); an = np.arctan2(ax / 0.1060, yy / 0.1290 + 1e-9); return an * 0.1195, (r - 1) * 0.112


def mq_ecran(s, z, marge=0.0):
    """contour de l’écran, dans le plan déroulé"""
    nez = 0.017 * pentes(np.abs(s), 0.040, 0.006); h, b = 0.0375, -0.0455 + nez; return rect_rond(s, z - (h + b) / 2, 0.0895 + marge, (h - b) / 2 + marge, 0.026 + marge)


def champ_masque(x, y, z):
    s, d = mq_arc(x, y); c = mq_ecran(s, z + 0.002, 0.0115); k = smax(smax(d - 0.0010, -(d + 0.027), 0.004), c, 0.004); e = mq_ecran(s, z + 0.002, 0.0005); k = smax(k, -np.maximum(e, -(d + 0.0090)), 0.0012)
    # attaches de la sangle
    a = smax(smax(np.abs(d + 0.011) - 0.0042, np.abs(z - sangle_z(y)) - 0.0225 + 0.10 * np.clip(0.128 - s, 0, 1), 0.004), np.abs(s - 0.118) - 0.021, 0.004); k = smin(k, a, 0.006)
    return k


def champ_ecran(x, y, z):
    s, d = mq_arc(x, y); c = mq_ecran(s, z + 0.002, 0.0002); return smax(np.abs(d + 0.0030) - 0.0010, c, 0.0008)


def champ_vis(x, y, z):
    ax = np.abs(x); d = 1.0
    for c, n, r in (((0.1168, 0.022, 0.0615), (0.90, 0.02, 0.43), 0.0085), ((0.0, 0.0745, 0.1615), (0, -0.08, 1.0), 0.0085)):
        c, n = np.array(c), np.array(n) / np.linalg.norm(n); a = (ax - c[0]) * n[0] + (y - c[1]) * n[1] + (z - c[2]) * n[2]; q = np.sqrt(np.maximum((ax - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2 - a * a, 0)); t = smax(q - r, np.abs(a) - 0.0030, 0.0016); t = smax(t, -np.maximum(q - 0.0036, 0.0006 - a), 0.0006); d = np.minimum(d, t)
    return d


BORNES = ((-0.14, -0.175, -0.185), (0.14, 0.225, 0.17))
PIECES_CASQUE = {'coque': (champ_coque, BORNES, 1.0, True), 'doublure': (champ_doublure, BORNES, 1.6, True), 'casquette': (champ_casquette, ((-0.135, -0.03, 0.04), (0.135, 0.275, 0.175)), 0.62, True),
                 'sangle': (champ_sangle, ((-0.14, -0.175, -0.045), (0.14, 0.10, 0.04)), 0.62, False), 'masque': (champ_masque, ((-0.125, 0.02, -0.065), (0.125, 0.165, 0.055)), 0.7, True),
                 'ecran': (champ_ecran, ((-0.115, 0.03, -0.055), (0.115, 0.165, 0.045)), 0.55, True), 'vis': (champ_vis, ((-0.13, 0.0, 0.045), (0.13, 0.09, 0.175)), 0.6, True)}


def etape_casque(h=None):
    h = h or float(os.environ.get('PAS', 0.0012)); seules = [x for x in os.environ.get('SEULES', '').split(',') if x]; d = dict(np.load(tra('casque.npz'))) if seules else {}
    for n, (c, (a, b), k, mi) in PIECES_CASQUE.items():
        if seules and n not in seules: continue
        v, q = mailler(c, h * k, a, b, mi); d[n + '_v'] = v; d[n + '_f'] = tris(q); dire('  %-10s %7d sommets' % (n, len(v)))
    np.savez_compressed(tra('casque.npz'), **d)


# ---------------------------------------------------------------------------------------------------------------- bottes
# Repère de la botte droite : origine sur le sol, sous la cheville ; x vers l’extérieur, y vers la pointe, z en haut. Construite dans la posture de référence.
CHEVILLE_H = ARTIC['cheville'][2] - SOUS_PIED                         # hauteur de la cheville au-dessus de la semelle


class Botte:
    def __init__(self):
        S = json.load(open(tra('reference.json')))['S']; O = S['os']; A, G, B = (vers_atelier(O[RANG[n]]['tete']) for n in ('tibiaD', 'tibiaD', 'piedD')); A = vers_atelier(O[RANG['piedD']]['tete']); K = vers_atelier(O[RANG['tibiaD']]['tete']); d = vers_atelier(O[RANG['piedD']]['bout']) - A
        y = np.array([d[0], d[1], 0]); y /= np.linalg.norm(y); z = np.array([0, 0, 1.0]); x = np.cross(y, z); self.M = np.stack([x, y, z], 1); self.o = A - z * CHEVILLE_H   # monde = o + M·local
        self.u = self.M.T @ ((K - A) / np.linalg.norm(K - A)); e1 = np.array([1.0, 0, 0]) - self.u * self.u[0]; self.e1 = e1 / np.linalg.norm(e1); self.e2 = np.cross(self.u, self.e1); self.A = np.array([0, 0, CHEVILLE_H])
        if self.e2[1] < 0: self.e2 = -self.e2
    def tige(self, x, y, z):
        """coordonnées de la tige : hauteur au-dessus de la cheville, écart vers l’extérieur, écart vers l’avant"""
        p = (x - self.A[0], y - self.A[1], z - self.A[2]); f = lambda e: p[0] * np.float32(e[0]) + p[1] * np.float32(e[1]) + p[2] * np.float32(e[2]); return f(self.u), f(self.e1), f(self.e2)
    def forme(self, x, y, z):
        """volume lisse ; rend distance, hauteur, angle (0 devant, + dehors), abscisse le long du tour"""
        h, a, b = self.tige(x, y, z); cb = courbe(h, (-0.06, 0.004), (0.0, 0.000), (0.08, -0.015), (0.16, -0.022), (0.245, -0.026), (0.32, -0.024)); ca = courbe(h, (-0.06, 0.0), (0.1, 0.004), (0.25, 0.006), (0.32, 0.006))
        ra = courbe(h, (-0.06, 0.036), (-0.02, 0.0415), (0.04, 0.0455), (0.09, 0.0520), (0.15, 0.0610), (0.21, 0.0670), (0.27, 0.0690), (0.32, 0.069)); rb = courbe(h, (-0.06, 0.050), (-0.02, 0.0560), (0.04, 0.0580), (0.09, 0.0600), (0.15, 0.0650), (0.21, 0.0700), (0.27, 0.0710), (0.32, 0.071))
        r = norme_super((a - ca) / ra, (b - cb) / rb, 2.25); t = (r - 1) * np.minimum(ra, rb); t = smax(t, -h - 0.045, 0.03); an = np.arctan2(a - ca, b - cb)
        # le pied
        w = courbe(y, (-0.090, 0.020), (-0.070, 0.0325), (-0.040, 0.0385), (0.010, 0.0395), (0.060, 0.0425), (0.110, 0.0510), (0.150, 0.0520), (0.185, 0.0455), (0.215, 0.028), (0.24, 0.015)); cx = courbe(y, (-0.09, 0.0), (0.02, 0.0), (0.12, 0.004), (0.18, 0.001), (0.24, -0.006))
        ht = courbe(y, (-0.09, 0.120), (0.0, 0.135), (0.050, 0.128), (0.085, 0.110), (0.120, 0.0935), (0.155, 0.0815), (0.190, 0.0700), (0.215, 0.0560), (0.24, 0.045)); r = norme_super((x - cx) / w, (z - 0.012) / (ht - 0.012), 2.5); p = (r - 1) * np.minimum(w, ht - 0.012) * 0.95
        p = smax(p, longueur(np.maximum(np.abs(y - 0.070) - 0.120, 0) / 1.0, (x - cx) * 0.75, np.maximum(z - 0.04, 0) * 0.7) - 0.0365, 0.02); p = smax(p, 0.010 - z, 0.004)
        return smin(t, p, 0.045), h, an, y


def bt_plaques(B, x, y, z):
    """pièces rapportées : (masque signé en mètres au bord, épaisseur) ; négatif : dans la pièce"""
    d, h, an, _ = B.forme(x, y, z); s = an * 0.064; L = {}; pied = B.tige(x, y, z)[2] - 0.072                                                       # > 0 : sur le pied, plus sur la tige
    L['tibia'] = (smax(rect_rond(s, h - 0.158, 0.060 - 0.10 * np.clip(0.10 - h, 0, 0.1), 0.108, 0.022), pied, 0.004), 0.0045)
    L['mollet'] = (rect_rond(np.abs(s) - 0.200, h - 0.095, 0.058, 0.062, 0.020), 0.0032)
    L['talon'] = (smax(smax(y + 0.018 + 0.35 * (z - 0.05), z - 0.092, 0.012), 0.022 - z, 0.004), 0.0034)
    L['pointe'] = (smax(0.128 - y + 1.1 * (z - 0.030), z - 0.120, 0.01), 0.0028)
    L['pivot'] = (np.where(x > 0, longueur(y - 0.004, z - CHEVILLE_H - 0.002) - 0.0215, 1.0), 0.0048); L['pivotI'] = (np.where(x < 0, longueur(y - 0.004, z - CHEVILLE_H - 0.002) - 0.0190, 1.0), 0.0030)
    return d, h, s, L


BORNES_BOTTE = ((-0.145, -0.150, -0.004), (0.125, 0.33, 0.41))
SANGLES = ((0.060, 0.10), (0.128, 0.06), (0.196, 0.04))              # hauteur sur la tige, pente


def champ_botte(B, x, y, z, simple=False):
    d, h, s, L = bt_plaques(B, x, y, z); k = d
    for n, (m, e) in L.items(): k = np.minimum(k, smax(d - e, m, 0.0032)) if not simple else smin(k, smax(d - e, m, 0.010), 0.006) if n == 'tibia' else k
    # plaque de tibia : lisse, à peine relevée au milieu, deux traits en creux vers le haut
    if not simple: m = L['tibia'][0]; k = k - 0.0010 * pentes(-m, 0.010, 0.030) * pentes(np.abs(s), 0.030, 0.004); g = np.abs(np.abs(s) - 0.020 - 0.25 * (h - 0.215)); k = k + 0.0009 * pentes(g, 0.0022, 0.0008) * pentes(np.abs(h - 0.225), 0.022, 0.018)
    # soufflet du cou-de-pied : plis qui rayonnent de la cheville
    if not simple: fi = np.arctan2(z - 0.082, y + 0.004); r = longueur(z - 0.082, y + 0.004); zone = pentes(np.abs(fi - 0.72), 0.62, 0.40) * pentes(r, 0.046, 0.060) * pentes(r, 0.110, 0.078) * pentes(np.abs(x), 0.052, 0.034); k = k + 0.0021 * zone * np.cos((fi + 0.10 * np.sin(x * 60)) * 2 * math.pi / 0.150)
    # brides et boucles
    for hs, pe in () if simple else SANGLES: c = h - hs - pe * (s - 0.02); b = smax(d - 0.0072, smax(smax(np.abs(c) - 0.0095, np.abs(s - 0.030) - 0.078, 0.003), B.tige(x, y, z)[2] - 0.072, 0.003), 0.0016); k = np.minimum(k, b)
    if not simple: yb = y - 0.074 - 0.55 * (z - 0.100); c = np.abs(yb) - 0.0105; k = np.minimum(k, smax(smax(d - 0.0050, np.maximum(c, h - 0.045), 0.0016), 0.036 - z, 0.003))
    # semelle : débord, crampons
    w = courbe(y, (-0.095, 0.020), (-0.075, 0.0345), (-0.040, 0.0405), (0.010, 0.0400), (0.060, 0.0440), (0.110, 0.0535), (0.150, 0.0550), (0.185, 0.0490), (0.215, 0.034), (0.24, 0.015)); cx = courbe(y, (-0.09, 0.0), (0.02, 0.0), (0.12, 0.004), (0.18, 0.001), (0.24, -0.006))
    q = smax(np.abs(x - cx) - w, longueur(np.maximum(np.abs(y - 0.068) - 0.122, 0), (x - cx) * 0.72) - 0.0385, 0.006); haut = 0.0165 + 0.012 * pentes(y, 0.010, -0.012) + 0.010 * pentes(y, 0.185, 0.222); vo = 0.005 * pentes(np.abs(y - 0.022), 0.034, 0.018); se = smax(smax(q, z - haut, 0.003), vo - z, 0.0015)
    ra = 1.0 if simple else np.abs((y / 0.0145) % 1 - 0.5) * 0.0145 - 0.0052; se = smax(se, -smax(ra, z - vo - 0.0045, 0.001), 0.0012); se = se + 0.0012 * pentes(np.abs(z - 0.0125), 0.0016, 0.0006); k = smin(k, se, 0.002)
    # col de tige, ouverture
    k = smax(k, h - HAUT_BOTTE - 0.010 * np.cos(np.clip(s / 0.064, -3.14, 3.14)), 0.005); cr = np.maximum(d + (0.0085 if simple else 0.0055), (0.250 if simple else 0.215) - h); return smax(k, -cr, 0.0025)


def champ_boucles(B, x, y, z):
    """leviers d’aluminium sur le côté extérieur"""
    d, h, an, _ = B.forme(x, y, z); s = an * 0.064; k = 1.0
    for hs, pe in SANGLES:
        c = h - hs - pe * (s - 0.02); u = s - 0.098; q = smax(rect_rond(u, c, 0.024, 0.0100 - 0.0024 * pentes(u, -0.004, 0.024), 0.004), np.abs(d - 0.0092 - 0.0016 * pentes(u, 0.0, 0.026)) - 0.0024, 0.0012); q = smax(q, -smax(rect_rond(u - 0.004, c, 0.0105, 0.0036, 0.002), 0.0095 - d, 0.001), 0.0008); q = np.minimum(q, smax(rect_rond(u + 0.023, c, 0.0045, 0.0112, 0.002), np.abs(d - 0.0085) - 0.0040, 0.0012)); k = np.minimum(k, q)
    yb = y - 0.074 - 0.55 * (z - 0.100); u = z - 0.052; q = smax(np.where(x > 0, rect_rond(u, yb, 0.022, 0.0110, 0.004), 1.0), np.abs(d - 0.0075) - 0.0024, 0.0012); return np.minimum(k, q)


def etape_bottes(h=None):
    h = h or float(os.environ.get('PAS', 0.0014)); B = Botte(); (lo, hi), d = BORNES_BOTTE, {}
    for n, c, k in (('botte', champ_botte, 1.0), ('boucles', champ_boucles, 0.7)): v, q = mailler(lambda x, y, z: c(B, x, y, z), h * k, lo, hi); d[n + '_v'] = v; d[n + '_f'] = tris(q); dire('  %-10s %7d sommets' % (n, len(v)))
    np.savez_compressed(tra('bottes.npz'), M=B.M, o=B.o, **d)


# ---------------------------------------------------------------------------------------------------------------- gants
# Le gant droit est modelé sur la main fermée du mannequin, dans le repère de la main (X vers l’auriculaire, Y vers les doigts, Z vers le dos), puis suit la main.
def etape_gants(h=None):
    from scipy.ndimage import gaussian_filter
    h = h or float(os.environ.get('PAS', 0.0011)); W, ax, dos, lat = repere_main(); B = np.stack([lat, ax, dos]); z = np.load(tra('mannequin.npz')); v, f, P, c, a = z['v'], z['f'], z['poids'], B @ (z['c'] - W), B @ z['a']
    m = (v[:, 0] > 0.28) & (v[:, 2] < 1.12); vm, fm = compacter(v, f[m[f].all(1)]); p = (vm - W) @ B.T
    # deux raffinements pour un nuage serré
    t = tris(fm)
    for _ in range(1): e = aretes(t); r = {}; k = e[:, 0] * len(p) + e[:, 1]; o = np.argsort(k); k = k[o]; g = lambda i, j: len(p) + o[np.searchsorted(k, np.minimum(i, j) * len(p) + np.maximum(i, j))]; ab, bc, ca = g(t[:, 0], t[:, 1]), g(t[:, 1], t[:, 2]), g(t[:, 2], t[:, 0]); p = np.concatenate([p, (p[e[:, 0]] + p[e[:, 1]]) / 2]); t = np.concatenate([np.c_[t[:, 0], ab, ca], np.c_[t[:, 1], bc, ab], np.c_[t[:, 2], ca, bc], np.c_[ab, bc, ca]])
    n = normales(p, t); C = Champ(p, n); lo, hi = np.array([-0.075, -0.075, -0.080]), np.array([0.078, 0.150, 0.050]); (x, y, zz), nn, o = grille(h, lo, hi); g = np.stack(np.broadcast_arrays(x, y, zz), -1).reshape(-1, 3).astype(float); d, _ = C.a.query(g, k=1, distance_upper_bound=0.013, workers=FILS); F = np.full(len(g), 0.013, np.float32); k = np.isfinite(d); F[k] = C(g[k])
    # le signe loin de la peau : plein à l’intérieur de la main
    from scipy.ndimage import label
    L, nl = label((F.reshape(nn) > 0.0125)); de = L[0, -1, -1]; F = F.reshape(nn); F[(L > 0) & (L != de) & (L != L[-1, -1, 0]) & (L != L[0, -1, 0])] = -0.013
    F = gaussian_filter(F, 0.0011 / h) - 0.0019; X, Y, Z = np.broadcast_arrays(x, y, zz)
    # cuir : renfort moulé des articulations, pavés des phalanges, manchette
    d0 = F.copy()
    dorsal = pentes(gaussian_filter(np.gradient(F, h, axis=2), 1), 0.10, 0.45); k0 = np.full_like(F, 1.0)
    for i, (cx, cy) in enumerate(((-0.0165, 0.090), (0.0045, 0.092), (0.0225, 0.087), (0.0385, 0.078))): k0 = np.minimum(k0, rect_rond(X - cx, Y - cy, 0.0086, 0.0145, 0.005))
    k0 = np.maximum(k0, rect_rond(X - 0.011, Y - 0.086 + 0.0 * X, 0.040, 0.022, 0.008)); F = np.minimum(F, np.where(dorsal > 0.35, smax(F - 0.0036, k0, 0.0022), 1.0))
    pl = rect_rond(X - 0.010, Y - 0.050 - 0.10 * X, 0.030, 0.0125, 0.006); F = np.minimum(F, np.where(dorsal > 0.35, smax(F - 0.0016, pl, 0.0016), 1.0))
    man = np.abs(Y + 0.006) - 0.0165; F = np.minimum(F, smax(d0 - 0.0022, man, 0.0018)); F = smax(F, -(Y + 0.062), 0.003)
    # la poignée : le gant s’y pose exactement
    r = np.sqrt(np.maximum((X - c[0]) ** 2 + (Y - c[1]) ** 2 + (Z - c[2]) ** 2 - ((X - c[0]) * a[0] + (Y - c[1]) * a[1] + (Z - c[2]) * a[2]) ** 2, 0)); F = smax(F, R_POIGNEE + 0.0002 - r, 0.0012)
    v2, q = filets(F.astype(np.float32), h, o); t = tris(q)
    # ne garder que la main
    from scipy import sparse
    e = aretes(t); _, l = sparse.csgraph.connected_components(sparse.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(v2),) * 2), directed=False); v2, t = compacter(v2, t[l[t[:, 0]] == np.bincount(l).argmax()]); v2 = lisser(v2, aretes(t), 2, 0.4); dire('  gant %d sommets' % len(v2))
    np.savez_compressed(tra('gants.npz'), gant_v=v2 @ B + W, gant_f=t, local=v2)


# ---------------------------------------------------------------------------------------------------------------- sac à eau
# Tracé des bretelles sur le mannequin debout (côté droit) ; la partie matelassée s’arrête sur la poitrine, une sangle étroite la ramène au bas du sac
BRETELLE = ((0.056, -0.100, 1.395), (0.068, -0.090, 1.445), (0.082, -0.050, 1.500), (0.097, 0.005, 1.500), (0.108, 0.055, 1.462), (0.112, 0.095, 1.410), (0.113, 0.125, 1.350), (0.114, 0.140, 1.285), (0.120, 0.137, 1.222))
SANGLON = ((0.120, 0.137, 1.222), (0.136, 0.112, 1.172), (0.160, 0.055, 1.130), (0.158, -0.015, 1.100), (0.128, -0.078, 1.085))
SAC = dict(bas=-0.105, haut=0.262, l_bas=0.118, l_haut=0.098, ep=0.074)


def lisse_ligne(p, n):
    from scipy.interpolate import splprep, splev
    t, _ = splprep(np.array(p).T, s=0, k=3); return np.array(splev(np.linspace(0, 1, n), t)).T


def tangentes(p): t = np.gradient(p, axis=0); return t / np.linalg.norm(t, axis=1)[:, None]


class Sac:
    """repère du sac dans la posture de référence : u le long du dos, n vers l’arrière ; bretelles tendues sur le mannequin équipé"""
    def __init__(self):
        R = json.load(open(tra('reference.json'))); O = R['S']['os']; S = json.load(open(tra('debout.json'))); a, b = vers_atelier(O[RANG['thorax']]['tete']), vers_atelier(O[RANG['thorax']]['bout']); u = (b - a) / np.linalg.norm(b - a); x = np.array([1.0, 0, 0]); n = np.cross(u, x); n *= 1 if n[1] < 0 else -1
        z = np.load(tra('equipe.npz')); v = vers_atelier(deformer_dq(vers_jeu(z['v']), z['poids'].astype(float), S, R['pose'])); nv = normales(v, z['f']); self.corps = Champ(v, nv); self.u, self.n, self.x = u, n, x
        # fond du sac : au contact du dos, veste comprise
        q = v - a; k = (np.abs(q[:, 0]) < 0.10) & (q @ u > SAC['bas'] + 0.02) & (q @ u < SAC['haut'] - 0.02) & (nv @ n > 0.3); self.o = a + n * (np.percentile((q @ n)[k], 97) + 0.004); self.bretelles = {}
        for c, s in (('D', 1), ('G', -1)):
            for nom, pts, m in (('matelas', BRETELLE, 60), ('sanglon', SANGLON, 40)):
                p = np.array(pts) * [s, 1, 1]; p = lisse_ligne(p, m); w = poids_proches(p); p = vers_atelier(deformer_dq(vers_jeu(p), w, S, R['pose']))
                if nom == 'matelas': p[0] = self.monde(np.array([[0.052 * s, 0.215, 0.004]]))[0]
                else: p[0] = self.bretelles['matelas' + c][0][-1]; p[-1] = self.monde(np.array([[0.112 * s, -0.075, 0.008]]))[0]
                e = 0.0085 if nom == 'matelas' else 0.0078
                for _ in range(400):
                    q = p.copy(); q[1:-1] = 0.5 * p[1:-1] + 0.25 * (p[:-2] + p[2:]); d, i = self.corps.a.query(q, k=1); sd = ((q - self.corps.v[i]) * self.corps.n[i]).sum(1); g = sd < e; g[[0, -1]] = False; q[g] += (e - sd[g])[:, None] * self.corps.n[i[g]]; p = q
                d, i = self.corps.a.query(p, k=12); no = self.corps.n[i].mean(1); t = tangentes(p); no -= (no * t).sum(1)[:, None] * t; no = no / np.linalg.norm(no, axis=1)[:, None]
                for _ in range(12): no[1:-1] = no[1:-1] * 0.5 + 0.25 * (no[:-2] + no[2:])
                no -= (no * t).sum(1)[:, None] * t; no /= np.linalg.norm(no, axis=1)[:, None]; self.bretelles[nom + c] = (p, t, no)
    def creux(self, u): return 0.70 * (np.clip(u, -0.13, 0.28) - 0.15) ** 2                      # le sac, souple, épouse le dos voûté
    def monde(self, q): return self.o + q[:, 0:1] * self.x + q[:, 1:2] * self.u + (q[:, 2:3] - self.creux(q[:, 1:2])) * self.n
    def local(self, p): q = p - self.o; u = q @ self.u; return np.stack([q @ self.x, u, q @ self.n + self.creux(u)], 1)
    def largeur(self, u): t = np.clip((u - SAC['bas']) / (SAC['haut'] - SAC['bas']), 0, 1); return SAC['l_bas'] + (SAC['l_haut'] - SAC['l_bas']) * t - 0.012 * (1 - np.sin(np.pi * np.clip(t * 0.9 + 0.08, 0, 1)))
    def pousser(self, p, w, i):
        """le sac et les bretelles appuient peu à peu sur la veste, une fois le pilote assis"""
        if i < -4: return
        r = 0.045 * (1 - rampe(-4, 14, i)); q = self.local(p); k = (w > 0) & (np.abs(q[:, 0]) < self.largeur(q[:, 1]) - 0.004) & (q[:, 1] > SAC['bas'] + 0.006) & (q[:, 1] < SAC['haut'] - 0.012) & (q[:, 2] > r - 0.001) & (q[:, 2] < 0.10 + r)
        p[k] -= ((q[k, 2] - r + 0.001) * 0.6)[:, None] * self.n
        for nom, (c, t, no) in self.bretelles.items():
            from scipy.spatial import cKDTree
            l = 0.031 if nom[0] == 'm' else 0.0110; d, j = cKDTree(c).query(p, k=1, distance_upper_bound=0.075, workers=FILS); g = np.flatnonzero(np.isfinite(d) & (w > 0)); j = j[g]; e = p[g] - c[j]; al = np.abs((e * np.cross(t[j], no[j])).sum(1)); h = (e * no[j]).sum(1); lim = r + np.maximum(al - l, 0) * 1.4; m = (h > lim) & (h < lim + 0.05) & (al < l + 0.018)
            p[g[m]] -= ((h[m] - lim[m]) * 0.6)[:, None] * no[j[m]]


# Volume du sac, dans son repère : x vers la droite, u le long du dos, n vers l’arrière (n = 0 contre la veste)
def sac_plan(x, u):
    """contour vu de dos : distance signée au bord (négative dedans)"""
    b, h = SAC['bas'], SAC['haut']; t = np.clip((u - b) / (h - b), 0, 1); w = SAC['l_bas'] + (SAC['l_haut'] - SAC['l_bas']) * t - 0.012 * (1 - np.sin(np.pi * np.clip(t * 0.9 + 0.08, 0, 1))); return rect_rond(x / w * 0.112, u - (b + h) / 2, 0.112, (h - b) / 2, 0.052)


def sac_dessus(x, u):
    """épaisseur du sac plein : la poche à eau le bombe en bas, il s’affine vers la nuque"""
    e = courbe(u, (-0.12, 0.052), (-0.06, 0.070), (0.0, 0.077), (0.07, 0.072), (0.15, 0.059), (0.22, 0.045), (0.27, 0.036)); return e * (1 - 0.16 * np.abs(x / 0.112) ** 2.4) + 0.0016 * np.sin(x * 47 + u * 23) * np.sin(u * 41 - x * 13 + 1) + 0.0010 * np.sin(x * 90 - u * 60 + 2)


CORDE = tuple((s * x, u) for u, x in ((0.176, 0.052), (0.136, 0.058), (0.096, 0.062)) for s in (1, -1))


def champ_sac(x, u, n, simple=False):
    p = sac_plan(x, u); H = sac_dessus(x, u); a, b = p + 0.0, n - H
    # couture du soufflet : le devant s’arrondit vers les flancs
    d = smax(smax(a - 0.004 * pentes(n, 0.055, 0.0), b, 0.034), -n, 0.012)
    if simple: return np.where(n > 0.4 * H, np.minimum(d, smax(d - 0.0052, rect_rond(x, u + 0.028, 0.080 + 0.018 * np.clip(-u, 0, 0.1), 0.058, 0.022), 0.0060)), d)
    pl = 0.0005 * np.sin((x * 1.0 + u * 1.3) * 380 + 2.2 * np.sin(x * 60 + u * 37)) * pentes(np.sin(x * 71 - u * 53), -0.6, 0.7) * pentes(np.abs(p + 0.020), 0.016, 0.004) * pentes(n, 0.03, 0.05); d = d + pl
    # fermeture principale, en arche sur la tranche ; passepoil au bord du panneau
    z = np.abs(n - 0.62 * H); arche = pentes(u, -0.02, 0.01); d = d - 0.0016 * arche * pentes(z, 0.0125, 0.0105) * pentes(p, -0.03, -0.012) + 0.0030 * arche * pentes(z, 0.0034, 0.0020) * pentes(p, -0.03, -0.012)
    q = longueur(p + 0.0135, np.minimum(d + 0.0004, 0.02)) - 0.0021; d = np.where(n > 0.5 * H, smin(d, q, 0.0012), d)
    # poche avant, à rabat
    k = rect_rond(x, u + 0.028, 0.080 + 0.03 * np.clip(-u, 0, 0.1) * 0.6, 0.058, 0.022); d = np.where(n > 0.4 * H, np.minimum(d, smax(d - 0.0052, k, 0.0060)), d); zf = np.abs(u - 0.016 - 0.10 * x * x / 0.08); d = d + 0.0022 * pentes(zf, 0.0030, 0.0018) * pentes(np.abs(x), 0.070, 0.064) * (n > 0.4 * H); d = d - 0.0012 * pentes(np.abs(zf - 0.0075), 0.0040, 0.0025) * pentes(np.abs(x), 0.074, 0.068) * (n > 0.4 * H)
    # sangles de compression, sur les flancs
    for us in (0.060, -0.070): d = np.where(np.abs(x) > 0.055, np.minimum(d, smax(d - 0.0020, np.abs(u - us + 0.10 * (np.abs(x) - 0.08)) - 0.0100, 0.0008)), d)
    # poignée
    g = longueur(np.sqrt((x / 1.0) ** 2 * 0.0 + (np.sqrt((x * 0.62) ** 2 + np.maximum(u - 0.250, 0) ** 2) - 0.026) ** 2), (n - 0.012) * 0.35) - 0.0032; return smin(d, np.where(u > 0.245, g, 1.0), 0.002)


def champ_corde(x, u, n):
    """élastique croisé sur le haut du sac, dans ses passants"""
    H = sac_dessus(x, u); k = 1.0; C = CORDE; P = [(C[0], C[3]), (C[1], C[2]), (C[2], C[5]), (C[3], C[4]), (C[0], C[1])]
    for i, (a, b) in enumerate(P):
        ax, au = a; bx, bu = b; t = np.clip(((x - ax) * (bx - ax) + (u - au) * (bu - au)) / ((bx - ax) ** 2 + (bu - au) ** 2), 0, 1); e = longueur(x - ax - t * (bx - ax), u - au - t * (bu - au)); k = np.minimum(k, longueur(e, n - H - 0.0014 - 0.0022 * (i % 2) * np.exp(-((t - 0.5) / 0.12) ** 2)) - 0.0019)
    for c, v in C: r = longueur(x - c, u - v); k = np.minimum(k, smax(r - 0.0062, np.abs(n - H - 0.0004) - 0.0030, 0.0012))
    return k


def balayage(ligne, demi, ep, ovale=3.0, tour=24, bout=0.010):
    """bande matelassée balayée le long d’une ligne (points, tangentes, normales) : quadrillage, et ses coordonnées (long, tour)"""
    p, t, no = ligne; b = np.cross(t, no); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; a = np.linspace(0, 2 * np.pi, tour, endpoint=False); c, d = np.cos(a), np.sin(a); c, d = np.sign(c) * np.abs(c) ** (2 / ovale), np.sign(d) * np.abs(d) ** (2 / ovale); V = []
    for i in range(len(p)): k = min(1.0, max(0.05, math.sqrt(max(0.0, 1 - max(0, 1 - min(s[i], s[-1] - s[i]) / bout) ** 2)))) if bout else 1.0; w, e = demi(s[i] / s[-1]) if callable(demi) else demi, ep(s[i] / s[-1]) if callable(ep) else ep; V.append(p[i] + np.outer(c * w * (0.5 + 0.5 * k), b[i]) + np.outer((d * k + 1) * e / 2, no[i]))
    n = len(p); V = np.concatenate(V); i, j = np.meshgrid(np.arange(n - 1), np.arange(tour), indexing='ij'); i, j = i.ravel(), j.ravel(); k = (j + 1) % tour; f = np.c_[i * tour + j, (i + 1) * tour + j, (i + 1) * tour + k, i * tour + k]; F = [f]
    for r, o in ((0, 1), (n - 1, -1)): c0 = len(V); V = np.concatenate([V, V[r * tour:(r + 1) * tour].mean(0)[None]]); q = r * tour + np.arange(tour); m = r * tour + (np.arange(tour) + 1) % tour; F.append(np.c_[q, m, np.full(tour, c0), np.full(tour, -1)][:, [0, 1, 2, 3] if o > 0 else [1, 0, 2, 3]])
    f = np.concatenate(F); t3 = tris(f)
    if (np.einsum('ij,ij->i', np.cross(V[t3[:, 1]] - V[t3[:, 0]], V[t3[:, 2]] - V[t3[:, 0]]), V[t3[:, 0]] - V.mean(0))).sum() < 0: f = np.where((f[:, 3] < 0)[:, None], f[:, [1, 0, 2, 3]], f[:, ::-1])
    return V, f, s


def etape_sac(h=None):
    h = h or float(os.environ.get('PAS', 0.0014)); K = Sac(); d = {}; lo, hi = (-0.145, -0.125, -0.014), (0.145, 0.30, 0.105)
    for n, c, k in (('sac', champ_sac, 1.0), ('corde', champ_corde, 0.75)): v, q = mailler(c, h * k, lo, hi); d[n + '_v'] = K.monde(v); d[n + '_f'] = tris(q); d[n + '_l'] = v; dire('  %-8s %7d sommets' % (n, len(v)))
    np.savez_compressed(tra('sac.npz'), **d)


# ============================================================================================================ 7. réduction d’erreur quadrique
def reduire(v, t, cible, zone=None, poids=None, forme=2e-4, bord=30.0, angle=0.25, muet=False, att=None, libre=False):
    """réduit un maillage de triangles à « cible » triangles (Garland et Heckbert). zone : numéro par triangle ; les limites de zones et les bords restent des lignes nettes,
    dont les sommets ne glissent que le long d’elles. poids : importance par sommet ; att : grandeurs portées par les sommets ; libre : les lignes ne sont plus que conseillées. Rend sommets, triangles, zones (et att)."""
    import heapq
    from math import sqrt
    v = np.asarray(v, float); t = np.asarray(t, np.int64); zone = np.zeros(len(t), int) if zone is None else np.asarray(zone); t0 = time.time(); att = None if att is None else np.array(att, float); w = np.ones(len(v)) if poids is None else np.asarray(poids, float)
    a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]; n = np.cross(b - a, c - a); ar = np.linalg.norm(n, axis=1) / 2; ok = ar > 1e-14; t, zone, a, b, c, n, ar = (x[ok] for x in (t, zone, a, b, c, n, ar)); n = n / (2 * ar)[:, None]; d = -(n * a).sum(1)
    p4 = np.c_[n, d]; K = np.stack([p4[:, i] * p4[:, j] for i in range(4) for j in range(i, 4)], 1) * (ar / 3)[:, None]; Q = np.zeros((len(v), 10))
    for k in range(3):
        for j in range(10): Q[:, j] += np.bincount(t[:, k], K[:, j], len(v))
    # lignes à garder : bords et limites de zones
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); fi = np.tile(np.arange(len(t)), 3); s = np.sort(e, 1); cle = s[:, 0] * len(v) + s[:, 1]; o = np.argsort(cle, kind='stable'); cle = cle[o]; deb = np.r_[0, np.flatnonzero(np.diff(cle)) + 1]; nb = np.diff(np.r_[deb, len(cle)])
    f1 = fi[o[deb]]; f2 = np.where(nb > 1, fi[o[np.minimum(deb + 1, len(o) - 1)]], -1); trait = (nb == 1) | ((nb > 1) & (zone[f1] != zone[f2])) | (nb > 2); lignes = s[o[deb]]; L = lignes[trait]; el = v[L[:, 1]] - v[L[:, 0]]; ln = np.linalg.norm(el, axis=1)
    for f in (f1[trait], np.where(f2[trait] >= 0, f2[trait], f1[trait])):
        m = np.cross(el, n[f]); m /= np.maximum(np.linalg.norm(m, axis=1), 1e-15)[:, None]; p4 = np.c_[m, -(m * v[L[:, 0]]).sum(1)]; K = np.stack([p4[:, i] * p4[:, j] for i in range(4) for j in range(i, 4)], 1) * (ln * ln * bord / 2)[:, None]
        for k in range(2):
            for j in range(10): Q[:, j] += np.bincount(L[:, k], K[:, j], len(v))
    Q *= w[:, None]; vois = [set() for _ in range(len(v))]
    for x, y in ([] if libre else L.tolist()): vois[x].add(y); vois[y].add(x)                  # voisins le long des lignes
    P = [tuple(x) for x in v.tolist()]; Q = [tuple(x) for x in Q.tolist()]; F = [tuple(x) for x in t.tolist()]; VF = [set() for _ in range(len(v))]; W = w.tolist()
    for i, (x, y, z) in enumerate(F): VF[x].add(i); VF[y].add(i); VF[z].add(i)
    ver = [0] * len(v); tas = []; carre = forme * float(np.median(ar)) ** 0.5

    def cout(i, j):
        li, lj = vois[i], vois[j]; pi, pj = P[i], P[j]
        if li and lj:
            if j not in li or (len(li) != 2 and len(lj) != 2): return None  # deux lignes différentes : jamais
        q = [x + y for x, y in zip(Q[i], Q[j])]; a00, a01, a02, b0, a11, a12, b1, a22, b2, cc = q; fixe = None
        if li and not lj: fixe = pi
        elif lj and not li: fixe = pj
        elif li and lj:
            if len(li) != 2: fixe = pi
            elif len(lj) != 2: fixe = pj
        def err(p): x, y, z = p; return a00 * x * x + a11 * y * y + a22 * z * z + 2 * (a01 * x * y + a02 * x * z + a12 * y * z + b0 * x + b1 * y + b2 * z) + cc
        dx, dy, dz = pi[0] - pj[0], pi[1] - pj[1], pi[2] - pj[2]; l2 = dx * dx + dy * dy + dz * dz
        if fixe is None:
            c00 = a11 * a22 - a12 * a12; c01 = a02 * a12 - a01 * a22; c02 = a01 * a12 - a02 * a11; det = a00 * c00 + a01 * c01 + a02 * c02; tr = (a00 + a11 + a22) / 3; cand = [((pi[0] + pj[0]) / 2, (pi[1] + pj[1]) / 2, (pi[2] + pj[2]) / 2), pi, pj]
            if det > 1e-4 * tr * tr * tr:
                c11 = a00 * a22 - a02 * a02; c12 = a01 * a02 - a00 * a12; c22 = a00 * a11 - a01 * a01; x = -(c00 * b0 + c01 * b1 + c02 * b2) / det; y = -(c01 * b0 + c11 * b1 + c12 * b2) / det; z = -(c02 * b0 + c12 * b1 + c22 * b2) / det; m = cand[0]
                if (x - m[0]) ** 2 + (y - m[1]) ** 2 + (z - m[2]) ** 2 < l2 * 1.0: cand = [(x, y, z)]
            e_, p = min((err(p), p) for p in cand)
        else: p = fixe; e_ = err(p)
        return max(e_, 0.0) + carre * l2 * l2 ** 0.5 * (W[i] + W[j]), p

    def pousser(i, j):
        c = cout(i, j)
        if c: heapq.heappush(tas, (c[0], i, j, ver[i], ver[j], c[1]))
    for x, y in lignes.tolist(): pousser(x, y)
    reste = len(F)
    while reste > cible and tas:
        _, i, j, vi, vj, p = heapq.heappop(tas)
        if ver[i] != vi or ver[j] != vj or VF[i] is None or VF[j] is None: continue
        com = VF[i] & VF[j]
        if not com: continue
        ni = {x for f in VF[i] for x in F[f]}; nj = {x for f in VF[j] for x in F[f]}
        if not libre and len((ni & nj) - {i, j}) != len(com): continue
        bon = True
        for g, h in ((i, com), (j, com)):
            for f in VF[g]:
                if f in h: continue
                a_, b_, c_ = F[f]; A, B, C = P[a_], P[b_], P[c_]; ux, uy, uz = B[0] - A[0], B[1] - A[1], B[2] - A[2]; wx, wy, wz = C[0] - A[0], C[1] - A[1], C[2] - A[2]; n0x, n0y, n0z = uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx
                if a_ == g: A = p
                elif b_ == g: B = p
                else: C = p
                ux, uy, uz = B[0] - A[0], B[1] - A[1], B[2] - A[2]; wx, wy, wz = C[0] - A[0], C[1] - A[1], C[2] - A[2]; n1x, n1y, n1z = uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx; l0 = n0x * n0x + n0y * n0y + n0z * n0z; l1 = n1x * n1x + n1y * n1y + n1z * n1z; s_ = n0x * n1x + n0y * n1y + n0z * n1z
                if s_ <= 0 or s_ * s_ < angle * l0 * l1: bon = False; break
                vx, vy, vz = C[0] - B[0], C[1] - B[1], C[2] - B[2]; m2 = max(ux * ux + uy * uy + uz * uz, wx * wx + wy * wy + wz * wz, vx * vx + vy * vy + vz * vz)
                if l1 < 0.0025 * m2 * m2:                             # une aiguille : seulement si le triangle en était déjà une, et pire
                    A, B, C = P[a_], P[b_], P[c_]; m0 = max((B[0] - A[0]) ** 2 + (B[1] - A[1]) ** 2 + (B[2] - A[2]) ** 2, (C[0] - A[0]) ** 2 + (C[1] - A[1]) ** 2 + (C[2] - A[2]) ** 2, (C[0] - B[0]) ** 2 + (C[1] - B[1]) ** 2 + (C[2] - B[2]) ** 2)
                    if l1 * m0 * m0 < l0 * m2 * m2: bon = False; break
            if not bon: break
        if not bon: continue
        # la fusion : j disparaît dans i
        if att is not None: d = [y - x for x, y in zip(P[i], P[j])]; l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]; k_ = min(1.0, max(0.0, ((p[0] - P[i][0]) * d[0] + (p[1] - P[i][1]) * d[1] + (p[2] - P[i][2]) * d[2]) / (l2 or 1.0))); att[i] = att[i] * (1 - k_) + att[j] * k_
        P[i] = p; Q[i] = tuple(x + y for x, y in zip(Q[i], Q[j])); W[i] = max(W[i], W[j])
        for f in com: VF[F[f][0]].discard(f); VF[F[f][1]].discard(f); VF[F[f][2]].discard(f); F[f] = None; reste -= 1
        for f in VF[j]: F[f] = tuple(i if x == j else x for x in F[f]); VF[i].add(f)
        VF[j] = None; lj = vois[j]
        if lj:
            for x in lj: vois[x].discard(j)
            lj.discard(i); vois[i].discard(j)
            for x in lj:
                if x != i: vois[i].add(x); vois[x].add(i)
            vois[j] = set()
        ver[i] += 1; ver[j] += 1
        for x in {x for f in VF[i] for x in F[f]} - {i}: pousser(i, x)
    g = [k for k, f in enumerate(F) if f]; f = np.array([F[k] for k in g]); z = zone[g]; v2, f2, *at = compacter(np.array(P), f, *([] if att is None else [att]))
    if not muet: dire('  réduction %d → %d triangles, %.0f s' % (len(t), len(f2), time.time() - t0))
    return (v2, f2, z) + tuple(at)


# ============================================================================================================ 8. lancer de rayons
RAYONS_C = r"""
#include <math.h>
#include <stdlib.h>
#include <pthread.h>
/* Arbre de boîtes sur des triangles, et rayons : projection des détails, occlusion, exposition. */
typedef struct { float b[6]; int g, n; } Noeud;                        /* feuille : n > 0 triangles à partir de g ; sinon fils g et g + 1 */
typedef struct { Noeud *a; int *o; const float *t; int nn; } Arbre;
static void boite(const float *t, int i, float *b) { for (int k = 0; k < 3; k++) for (int c = 0; c < 3; c++) { float v = t[9 * i + 3 * k + c]; if (v < b[c]) b[c] = v; if (v > b[3 + c]) b[3 + c] = v; } }
static float centre(const float *t, int i, int c) { return t[9 * i + c] + t[9 * i + 3 + c] + t[9 * i + 6 + c]; }
static void batir(Arbre *A, int k, int g, int d) { Noeud *q = A->a + k; for (int c = 0; c < 3; c++) { q->b[c] = 1e30f; q->b[3 + c] = -1e30f; } float m[6] = {1e30f, 1e30f, 1e30f, -1e30f, -1e30f, -1e30f};
  for (int i = g; i < d; i++) { boite(A->t, A->o[i], q->b); for (int c = 0; c < 3; c++) { float v = centre(A->t, A->o[i], c); if (v < m[c]) m[c] = v; if (v > m[3 + c]) m[3 + c] = v; } }
  if (d - g <= 4) { q->g = g; q->n = d - g; return; } int c = 0; for (int j = 1; j < 3; j++) if (m[3 + j] - m[j] > m[3 + c] - m[c]) c = j;
  int l = g, r = d - 1, w = (g + d) / 2; while (l < r) { float p = centre(A->t, A->o[(l + r) / 2], c); int i = l, j = r; while (i <= j) { while (centre(A->t, A->o[i], c) < p) i++; while (centre(A->t, A->o[j], c) > p) j--; if (i <= j) { int s = A->o[i]; A->o[i] = A->o[j]; A->o[j] = s; i++; j--; } } if (w <= j) r = j; else if (w >= i) l = i; else break; }
  int f = A->nn; A->nn += 2; q->g = f; q->n = 0; batir(A, f, g, w); batir(A, f + 1, w, d); }
void *arbre(long n, const float *t) { Arbre *A = malloc(sizeof(Arbre)); A->a = malloc(sizeof(Noeud) * (2 * n + 2)); A->o = malloc(sizeof(int) * n); A->t = t; A->nn = 1; for (long i = 0; i < n; i++) A->o[i] = i; batir(A, 0, 0, n); return A; }
void abattre(void *a) { Arbre *A = a; free(A->a); free(A->o); free(A); }
/* face : 0 toutes, 1 seulement vues de face, -1 seulement vues de dos */
static int tir(const Arbre *A, const float *o, const float *d, float *tm, int face, int premier, float *u, float *v) { int pile[96], np = 0, r = -1; float iv[3] = {1 / d[0], 1 / d[1], 1 / d[2]}; pile[np++] = 0;
  while (np) { const Noeud *q = A->a + pile[--np]; float a = 0, b = *tm; for (int c = 0; c < 3; c++) { float x = (q->b[c] - o[c]) * iv[c], y = (q->b[3 + c] - o[c]) * iv[c]; if (x > y) { float s = x; x = y; y = s; } if (x > a) a = x; if (y < b) b = y; } if (!(a <= b)) continue;
    if (!q->n) { pile[np++] = q->g; pile[np++] = q->g + 1; continue; }
    for (int i = 0; i < q->n; i++) { int k = A->o[q->g + i]; const float *p = A->t + 9 * k; float e[3], f[3], h[3], s[3], w[3]; for (int c = 0; c < 3; c++) { e[c] = p[3 + c] - p[c]; f[c] = p[6 + c] - p[c]; s[c] = o[c] - p[c]; }
      h[0] = d[1] * f[2] - d[2] * f[1]; h[1] = d[2] * f[0] - d[0] * f[2]; h[2] = d[0] * f[1] - d[1] * f[0]; float D = e[0] * h[0] + e[1] * h[1] + e[2] * h[2]; if (fabsf(D) < 1e-20f || (face == 1 && D < 0) || (face == -1 && D > 0)) continue; float I = 1 / D, x = I * (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]); if (x < -1e-5f || x > 1.00001f) continue;
      w[0] = s[1] * e[2] - s[2] * e[1]; w[1] = s[2] * e[0] - s[0] * e[2]; w[2] = s[0] * e[1] - s[1] * e[0]; float y = I * (d[0] * w[0] + d[1] * w[1] + d[2] * w[2]); if (y < -1e-5f || x + y > 1.00001f) continue; float t = I * (f[0] * w[0] + f[1] * w[1] + f[2] * w[2]); if (t <= 0 || t >= *tm) continue; *tm = t; r = k; if (u) { *u = x; *v = y; } if (premier) return r; } }
  return r; }
typedef struct { const Arbre *A; long a, b; const float *o, *d; float *t, *uv; int *q; int face, nr; float dist; float *out; } Part;
static void *part_tir(void *z) { Part *p = z; for (long i = p->a; i < p->b; i++) p->q[i] = tir(p->A, p->o + 3 * i, p->d + 3 * i, p->t + i, p->face, 0, p->uv + 2 * i, p->uv + 2 * i + 1); return 0; }
/* part de ciel vue d’un point, pondérée par le cosinus ; les obstacles proches comptent plus que ceux qui sont à « dist » */
static void *part_occ(void *z) { Part *p = z; for (long i = p->a; i < p->b; i++) { const float *n = p->d + 3 * i, *o = p->o + 3 * i; float a[3] = {fabsf(n[0]) > 0.7f ? 0 : 1, fabsf(n[0]) > 0.7f ? 1 : 0, 0}, x[3], y[3], l; x[0] = n[1] * a[2] - n[2] * a[1]; x[1] = n[2] * a[0] - n[0] * a[2]; x[2] = n[0] * a[1] - n[1] * a[0]; l = 1 / sqrtf(x[0] * x[0] + x[1] * x[1] + x[2] * x[2]); for (int c = 0; c < 3; c++) x[c] *= l; y[0] = n[1] * x[2] - n[2] * x[1]; y[1] = n[2] * x[0] - n[0] * x[2]; y[2] = n[0] * x[1] - n[1] * x[0];
    unsigned g = (unsigned)i * 2654435761u; float d0 = (g >> 8) / 16777216.f, d1 = ((g * 747796405u + 2891336453u) >> 8) / 16777216.f, s = 0; for (int k = 0; k < p->nr; k++) { float u = (k + d0) / p->nr, f = 6.2831853f * fmodf(k * 0.61803399f + d1, 1.f), r = sqrtf(u), h = sqrtf(1 - u), d[3], tm = p->dist; for (int c = 0; c < 3; c++) d[c] = r * cosf(f) * x[c] + r * sinf(f) * y[c] + h * n[c] + 1e-7f; if (tir(p->A, o, d, &tm, 0, 0, 0, 0) < 0) s += 1; else s += powf(tm / p->dist, 1.5f) * 0.9f; } p->out[i] = s / p->nr; } return 0; }
static void lancer(void *(*f)(void *), Part p, long n, int fils) { pthread_t h[16]; Part q[16]; for (int k = 0; k < fils; k++) { q[k] = p; q[k].a = n * k / fils; q[k].b = n * (k + 1) / fils; pthread_create(h + k, 0, f, q + k); } for (int k = 0; k < fils; k++) pthread_join(h[k], 0); }
void tirs(void *A, long n, const float *o, const float *d, float *t, int face, int *q, float *uv, int fils) { Part p = {A, 0, 0, o, d, t, uv, q, face, 0, 0, 0}; lancer(part_tir, p, n, fils); }
void occlusion(void *A, long n, const float *o, const float *nn, int nr, float dist, float *out, int fils) { Part p = {A, 0, 0, o, nn, 0, 0, 0, 0, nr, dist, out}; lancer(part_occ, p, n, fils); }
"""


class Rayons:
    """triangles rangés dans un arbre ; tirer(o, d) → distance, triangle, coordonnées ; ciel(p, n) → part de ciel vue"""
    _L = None
    def __init__(self, v, t):
        import ctypes
        if Rayons._L is None:
            L = compiler(RAYONS_C, 'rayons'); R = np.ctypeslib.ndpointer(np.float32, flags='C'); I = np.ctypeslib.ndpointer(np.int32, flags='C'); n, d, p, i = ctypes.c_long, ctypes.c_float, ctypes.c_void_p, ctypes.c_int; L.arbre.restype = p; L.arbre.argtypes = [n, R]; L.abattre.argtypes = [p]; L.tirs.argtypes = [p, n, R, R, R, i, I, R, i]; L.occlusion.argtypes = [p, n, R, R, i, d, R, i]; Rayons._L = L
        self.t = np.ascontiguousarray(np.asarray(v, np.float32)[np.asarray(t)].reshape(-1, 9)); self.a = Rayons._L.arbre(len(self.t), self.t)
    def __del__(self):
        if getattr(self, 'a', None): Rayons._L.abattre(self.a); self.a = None
    def tirer(self, o, d, loin=1e9, face=0):
        o, d = (np.ascontiguousarray(np.asarray(q, np.float32)) for q in (o, d)); n = len(o); t = np.empty(n, np.float32); t[:] = loin; q = np.empty(n, np.int32); uv = np.zeros((n, 2), np.float32); Rayons._L.tirs(self.a, n, o, d, t, face, q, uv, FILS); return t, q, uv
    def ciel(self, p, n, rayons=48, dist=0.35):
        p, n = (np.ascontiguousarray(np.asarray(q, np.float32)) for q in (p, n)); r = np.empty(len(p), np.float32); Rayons._L.occlusion(self.a, len(p), p, n, rayons, dist, r, FILS); return r


# ============================================================================================================ 9. habillage : toutes les pièces fines dans la posture de référence
# Une pièce : v (repère de l’atelier, posture de référence), f (triangles), l (coordonnées propres à la pièce, pour la peinture), w (poids des 20 os).
def un_os(n, nom): w = np.zeros((n, 20)); w[:, RANG[nom]] = 1; return w


def miroir_os(w):
    """poids du côté gauche à partir du droit"""
    r = w.copy()
    for i, n in enumerate(NOMS):
        if n[-1] == 'D' and n[:-1] + 'G' in RANG: j = RANG[n[:-1] + 'G']; r[:, [i, j]] = w[:, [j, i]]
    return r


def bord(f):
    """boucles du bord d’un maillage, sommets dans l’ordre (l’étoffe à gauche quand on avance)"""
    t = tris(f); e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); k = set(map(tuple, e.tolist())); s = {a: b for a, b in k if (b, a) not in k}; B = []
    while s:
        a, b = s.popitem(); r = [a]
        while b != a and b in s: r.append(b); b = s.pop(b)
        B.append(np.array(r))
    return [b for b in B if len(b) > 6]


def rebord(v, l, n, pb, lb, arbre, lisses=8):
    """au bord d’une étoffe (points pb, coordonnées propres lb, dans l’ordre) : direction « dehors » et normale, lissées le long du bord, et l’étoffe à une distance donnée du bord"""
    def tour(q, k):
        for _ in range(k): q = 0.5 * q + 0.25 * (np.roll(q, 1, 0) + np.roll(q, -1, 0))
        return q
    unite = lambda q: q / np.maximum(np.linalg.norm(q, axis=1), 1e-9)[:, None]; h = arbre.query_ball_point(lb, 0.018); r = []
    for x, y in ((v, pb), (l, lb)):
        d = tour(np.array([y[i] - x[k].mean(0) for i, k in enumerate(h)]), lisses); t = unite(tour(np.roll(y, -1, 0) - np.roll(y, 1, 0), lisses // 2)); r.append(unite(d - (d * t).sum(1)[:, None] * t))
    def envers(dist):
        d, i = arbre.query(lb - r[1] * dist, k=6); q = 1 / (d + 2e-4); q /= q.sum(1)[:, None]; return tour(np.einsum('nk,nkc->nc', q, v[i]), lisses // 4), unite(tour(np.einsum('nk,nkc->nc', q, n[i]), lisses // 3))
    nn = unite(tour(np.array([n[k].mean(0) for k in h]), lisses // 2)); return r[0], nn, envers


def ourler(v, f, l, w, n, retour=0.030, ep=0.0035, choix=None):
    """bords d’étoffe : un ourlet roulé, puis un retour qui suit l’envers de l’étoffe, plis compris"""
    from scipy.spatial import cKDTree
    V, F, L, W = [v], [tris(f)], [l], [w]; m = len(v); a = cKDTree(l)
    for b in bord(f):
        if choix is not None and not choix(l[b].mean(0)): continue
        d, nn, envers = rebord(v, l, n, v[b], l[b], a); rangs = [v[b] + d * x + nn * y for x, y in ((0.0010, 0.0004), (0.0014, -0.0011), (0.0007, -0.0026))]
        for r, e in ((0.006, ep), (0.5 * retour, ep + 0.0010), (retour, ep + 0.0020)): p, q = envers(r); rangs.append(p - q * e)
        pr = b
        for q in rangs: k = np.arange(m, m + len(b)); V.append(q); L.append(l[b]); W.append(w[b]); m += len(b); a0, a1, c0, c1 = pr, np.roll(pr, -1), k, np.roll(k, -1); F.append(np.concatenate([np.c_[a1, a0, c0], np.c_[a1, c0, c1]])); pr = k
    return np.concatenate(V), np.concatenate(F), np.concatenate(L), np.concatenate(W)


def tour_de_cou():
    """étoffe souple entre le col et le casque, froncée ; mannequin debout"""
    z = np.load(tra('corps.npz')); R = Rayons(z['v'], tris(z['f'])); A, B = np.array([0, 0.004, 1.455]), np.array([0, 0.050, 1.625]); ax = (B - A) / np.linalg.norm(B - A); X = np.array([1.0, 0, 0]); Y = np.cross(ax, X); n, m = 34, 84; a = np.linspace(0, 2 * np.pi, m, endpoint=False); V = np.zeros((n, m, 3)); RR = np.zeros((n, m))
    for i in range(n): c = A + (B - A) * i / (n - 1); d = np.outer(np.cos(a), X) + np.outer(np.sin(a), Y); t, _, _ = R.tirer(np.repeat(c[None], m, 0), d); RR[i] = np.clip(t, 0.045, 0.076)
    from scipy.ndimage import gaussian_filter
    RR = gaussian_filter(RR, (3, 2), mode=('nearest', 'wrap')) + 0.0065; h = np.linspace(0, 1, n)[:, None] * np.linalg.norm(B - A); pl = np.sin(2 * np.pi * h / 0.019 + 1.3 * np.sin(2 * a + 40 * h) + 0.9 * np.sin(3 * a - 25 * h)); RR = RR + 0.0026 * pl * (0.65 + 0.35 * np.sin(a * 2 + 1 + 30 * h))
    for i in range(n): c = A + (B - A) * i / (n - 1); V[i] = c + RR[i][:, None] * (np.outer(np.cos(a), X) + np.outer(np.sin(a), Y))
    i, j = np.meshgrid(np.arange(n - 1), np.arange(m), indexing='ij'); i, j = i.ravel(), j.ravel(); k = (j + 1) % m; f = np.c_[i * m + j, i * m + k, (i + 1) * m + k, (i + 1) * m + j]; return V.reshape(-1, 3), tris(f), np.stack([np.repeat(a[None], n, 0).ravel(), np.repeat(h, m, 1).ravel(), np.zeros(n * m)], 1)


COL = ((0.0000, -0.0050), (0.0012, 0.0000), (0.0020, 0.0080), (0.0030, 0.0180), (0.0032, 0.0270), (0.0020, 0.0325), (-0.0004, 0.0342), (-0.0026, 0.0325), (-0.0036, 0.0250), (-0.0042, 0.0140), (-0.0050, 0.0020), (-0.0058, -0.0080))


def col_veste(v, f):
    """col droit monté sur l’encolure (mannequin debout) : balayage du profil COL le long du bord"""
    b = max((b for b in bord(f) if v[b][:, 2].mean() > 1.4), key=len); p = v[b]; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[p, p[:1]], axis=0), axis=1))]; m = 132; u = np.linspace(0, s[-1], m, endpoint=False); p = np.stack([np.interp(u, s, np.r_[p, p[:1]][:, k]) for k in range(3)], 1)
    for _ in range(10): p = 0.5 * p + 0.25 * (np.roll(p, 1, 0) + np.roll(p, -1, 0))
    c = p.mean(0); up = np.array([0, 0.16, 1.0]); up /= np.linalg.norm(up); d = p - c; d -= (d @ up)[:, None] * up; d /= np.linalg.norm(d, axis=1)[:, None]; h = 1.0 - 0.18 * rampe(0.02, 0.09, p[:, 1]); V, L = [], []
    fe = np.exp(-((p[:, 0] / 0.0035) ** 2)) * (p[:, 1] > 0)                 # fente de la fermeture, devant
    for e, t in COL: V.append(p + d * (e + 0.0012 * np.sin(u * 95 + t * 60) * (t > 0.004) - 0.0030 * fe * (e > 0) + 0.10 * max(t, 0) * 0.4)[:, None] + up * (t * h)[:, None]); L.append(np.c_[p[:, 0], p[:, 1], np.full(m, t)])
    n = len(COL); i, j = np.meshgrid(np.arange(n - 1), np.arange(m), indexing='ij'); i, j = i.ravel(), j.ravel(); k = (j + 1) % m; f = tris(np.c_[i * m + j, i * m + k, (i + 1) * m + k, (i + 1) * m + j]); V = np.concatenate(V); t = f[:m * 4]; q = np.cross(V[t[:, 1]] - V[t[:, 0]], V[t[:, 2]] - V[t[:, 0]]); f = f[:, ::-1] if (q * (V[t[:, 0]] - c)).sum() < 0 else f; return V, f, np.concatenate(L)


def compression(p, nus):
    """là où l’étoffe simulée s’est tassée plus finement que ses mailles : tenseur 3 × 3 par sommet (part perdue, dans la direction où elle s’est perdue), adouci"""
    v, l, f = p['v'].astype(float), p['l'].astype(float), p['f']; f = f[(f < nus).all(1)]; e1, e2 = l[f[:, 1]] - l[f[:, 0]], l[f[:, 2]] - l[f[:, 0]]; nn = np.cross(e1, e2); ar = np.linalg.norm(nn, axis=1); k = ar > 1e-8; f, e1, e2, nn, ar = f[k], e1[k], e2[k], nn[k], ar[k]
    nn /= ar[:, None]; a = e1 / np.linalg.norm(e1, axis=1)[:, None]; b = np.cross(nn, a); M = np.stack([np.stack([(e1 * a).sum(1), (e2 * a).sum(1)], 1), np.stack([(e1 * b).sum(1), (e2 * b).sum(1)], 1)], 1); F = np.stack([v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]], 2) @ np.linalg.inv(M); w, U = np.linalg.eigh(np.einsum('nki,nkj->nij', F, F))
    c = np.clip(1.01 - np.sqrt(np.maximum(w[:, 0], 0)), 0, 0.35); d = a * U[:, 0, :1] + b * U[:, 1, :1]; T = (c * ar)[:, None, None] * d[:, :, None] * d[:, None, :]; S = np.zeros((nus, 9)); A = np.zeros(nus)
    for j in range(3): np.add.at(S, f[:, j], T.reshape(-1, 9)); np.add.at(A, f[:, j], ar)
    e = aretes(f); S = lisser(np.c_[S, A], e, 14, 0.5); return (S[:, :9] / np.maximum(S[:, 9:], 1e-15)).reshape(-1, 3, 3), normales(l[:nus], f)


FAISCEAUX = ((520, (0.026, 0.052), (0.035, 0.095), (0.42, 0.62), 0.85, 0.0), (1500, (0.010, 0.019), (0.009, 0.026), (0.6, 1.2), 0.60, 0.52))      # par m² : nombre, longueur d’onde, demi-longueur, demi-largeur (en ondes), force, seuil du semis


def plis_fins(p, nus, l, graine, quels=(0, 1), force=1.0):
    """hauteur des petits plis (mètres) aux points l : de courts faisceaux semés sur l’étoffe, en travers de la direction où elle s’est tassée ; leur creux suit la part perdue (c = (πA/λ)²)"""
    from scipy.spatial import cKDTree
    S, no = compression(p, nus); g = np.random.default_rng(graine); f = p['f']; f = f[(f < nus).all(1)]; L = p['l'][:nus].astype(float); ar = np.linalg.norm(np.cross(L[f[:, 1]] - L[f[:, 0]], L[f[:, 2]] - L[f[:, 0]]), axis=1) / 2; H = np.zeros(len(l), np.float32); a = cKDTree(l)
    for par, onde, long, larg, fo, seuil in [FAISCEAUX[q] for q in quels]:
        n = int(ar.sum() * par); i = g.choice(len(f), n, p=ar / ar.sum()); r = g.random((n, 2)); r = np.where(r.sum(1)[:, None] > 1, 1 - r, r); c0 = L[f[i, 0]] * (1 - r.sum(1))[:, None] + L[f[i, 1]] * r[:, :1] + L[f[i, 2]] * r[:, 1:]
        w, U = np.linalg.eigh(S[f[i, 0]]); c, d, m = np.maximum(w[:, 2], 0.010), U[:, :, 2], no[f[i, 0]]; t = g.normal(0, 0.24, n)[:, None]; d = d * np.cos(t) + np.cross(m, d) * np.sin(t); d /= np.linalg.norm(d, axis=1)[:, None]; k = (c > 0.015) & (fbm(c0, 9, 2, graine + 40) > seuil) if seuil else c > 0.004
        c0, c, d, m = c0[k], c[k], d[k], m[k]; n = len(c); la = g.uniform(*onde, n); A = la / np.pi * np.sqrt(np.clip(c, 0, 0.20)) * g.uniform(0.25, 1.0, n) * fo * force; sw, su = g.uniform(*long, n), la * g.uniform(*larg, n); ph = g.uniform(-0.9, 0.9, n) if not seuil else g.uniform(0, 6.3, n); co = g.normal(0, 0.16, n) / sw
        for j, k in enumerate(a.query_ball_point(c0, 2.1 * np.maximum(sw, su), workers=FILS)):
            if not k: continue
            k = np.array(k); q = l[k] - c0[j]; e = np.cross(m[j], d[j]); y = q @ e; x = q @ d[j] + co[j] * y * y; z = q @ m[j]; b = np.exp(-(x / su[j]) ** 2 - (y / sw[j]) ** 2 - (z / 0.014) ** 2); t = np.cos(2 * np.pi * x / la[j] + ph[j]); H[k] += A[j] * b * (t + 0.35 * np.abs(t))                    # crêtes un peu plus vives que les creux
    return H


def etape_assembler():
    S = json.load(open(tra('debout.json'))); P = json.load(open(tra('reference.json')))['pose']; D = {}; pose = lambda p, w: vers_atelier(deformer_dq(vers_jeu(p), w, S, P))
    def mettre(n, v, f, l, w): D[n + '_v'] = np.asarray(v, np.float32); D[n + '_f'] = tris(np.asarray(f)).astype(np.int32); D[n + '_l'] = np.asarray(l, np.float32); D[n + '_w'] = np.asarray(w, np.float32); dire('  %-10s %7d triangles' % (n, len(D[n + '_f'])))
    z = np.load(tra('casque.npz'))
    for n in PIECES_CASQUE: l = z[n + '_v']; w = un_os(len(l), 'tete'); mettre(n, pose(l + np.array(CASQUE_O), w), z[n + '_f'], l, w)
    v, f, l = tour_de_cou(); w = poids_proches(v); mettre('cou', pose(v, w), f, l, w)
    p = np.load(tra('patron_veste.npz')); v, f, l = col_veste(p['v'], p['f']); w = poids_proches(v); mettre('col', pose(v, w), f, l, w); NU = {}
    for n, r in (('veste', 0.035), ('pantalon', 0.02)):
        z = np.load(tra(n + '_simu.npz')); v, f = lisser(z['v'], aretes(z['f']), 3, 0.45, mu=-0.47), z['f']; w = z['poids']; e = aretes(f)
        for _ in range(12): w = lisser(w, e, 1, 0.5)
        l = z['debout']
        if n == 'veste': v, f, c, l, w = couper(v, tris(f), l[:, 2] + 0.12 * l[:, 1] - OURLET_FINI, (l, w)); v, f, l, w = compacter(v, f[c], l, w)
        if n == 'pantalon':                                           # le haut disparaît sous la veste, le reste se tient dessous
            f = tris(f); from scipy.spatial import cKDTree; from scipy import sparse; m = NU['veste']; a, an, al = D['veste_v'][:m].astype(float), normales(D['veste_v'].astype(float), D['veste_f'])[:m], D['veste_l'][:m]; ar = cKDTree(a)
            d, i = ar.query(v); s = ((v - a[i]) * an[i]).sum(1); trop = ((d < 0.06) & (s > -0.05) & (al[i, 2] + 0.12 * al[i, 1] - OURLET_FINI > 0.040) & (l[:, 2] > 0.80)) | (l[:, 2] > 0.945); k = np.flatnonzero(trop[f].all(1)); g = f[k]; _, g = sparse.csgraph.connected_components(sparse.coo_matrix((np.ones(3 * len(g)), (g.ravel(), np.roll(g, 1, 1).ravel())), shape=(len(v),) * 2), directed=False)
            haut = np.zeros(len(v), bool); haut[g[l[:, 2] > 0.945]] = True; f = np.delete(f, k[haut[g[f[k, 0]]]], 0); v, f, l, w = compacter(v, f, l, w)          # la ceinture, sous la veste, ne se voit jamais : ôtée à 4 cm de l’ourlet, mais sans trou au pli de l’aine, qui s’ouvre debout
            e = aretes(f); _, g = sparse.csgraph.connected_components(sparse.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(v),) * 2), directed=False); f = f[g[f[:, 0]] == np.bincount(g).argmax()]; v, f, l, w = compacter(v, f, l, w); e = aretes(f)
            def sous_la_veste(v, creux):
                d, i = ar.query(v); s = ((v - a[i]) * an[i]).sum(1); q = np.where((d < 0.035) & (s > -creux) & (l[:, 2] > 0.78), s + creux, 0); di = lisser(an[i], e, 10, 0.5); di /= np.maximum(np.linalg.norm(di, axis=1), 1e-9)[:, None]
                for _ in range(26): q = np.maximum(q, lisser(q[:, None], e, 1, 0.5)[:, 0])                                                                           # une pente douce, pas une marche
                return v - di * q[:, None], (d < 0.035) & (s > -0.030) & (l[:, 2] > 0.84)
            for _ in range(3): v, cache = sous_la_veste(v, 0.0055)
            c = lisser(cache.astype(float)[:, None], e, 6, 0.5); c = np.clip((c - 0.5) * 2, 0, 1) * 0.6
            for _ in range(40): v = v + c * (lisser(v, e, 1, 1.0) - v)                                                                                                 # ce qui ne se voit pas : tendu
            v, _ = sous_la_veste(v, 0.0045); v = lisser(v, e, 2, 0.45, mu=-0.47)
        # plis que les mailles de 6 mm n’ont pas pu former : de vrais creux, aplatis sous le sac, sous la veste et près des ourlets ; jamais vers la botte
        H = plis_fins(dict(v=v, l=l, f=tris(f)), len(v), l, 3 if n == 'veste' else 4, (0,)); H *= 0.35 + 0.65 * rampe(0.004, 0.030, (l[:, 2] + 0.12 * l[:, 1] - OURLET_FINI) if n == 'veste' else np.abs(l[:, 2] - l[:, 2].min()))
        from scipy.spatial import cKDTree
        d, _ = cKDTree(np.load(tra('sac.npz'))['sac_v'][::5] if n == 'veste' else D['veste_v']).query(v, workers=FILS); k = rampe(0.012, 0.045, d); H = np.minimum(H * (0.4 + 0.6 * k), 0.012 * k + (0.0008 if n == 'veste' else 0.0)); H = np.where((n == 'pantalon') & (l[:, 2] < 0.36), np.maximum(H, 0), H); v = v + normales(v, f) * H[:, None]; dire('  %s : plis de %.1f à %.1f mm' % (n, 1000 * np.percentile(H, 2), 1000 * np.percentile(H, 98)))
        NU[n] = len(v); mettre(n, *ourler(v, f, l, w, normales(v, f), r, choix=lambda x: x[2] < (1.40 if n == 'veste' else 0.60)))
    # le corps, sous l’étoffe : du sombre derrière chaque ouverture, jamais le paysage
    z = np.load(tra('mannequin.npz')); l, w, f = z['v'], z['poids'], tris(z['f']); g = (l[:, 2] > 0.885 - 0.105 * rampe(0.0, 0.05, l[:, 1])) & (l[:, 2] < 1.47) & (w[:, [i for i, n in enumerate(NOMS) if n[:4] in ('avan', 'main', 'cou', 'tete')]].sum(1) < 0.4); f = f[g[f].all(1)]; v = np.load(tra('mannequin_pose.npz'))['v']; v, f, l, w = compacter(v, f, l, w); v = v - 0.014 * normales(v, f)
    for n, m in (('pantalon', 0.012), ('veste', 0.006)): v = enfouir(v, f, (D[n + '_v'], D[n + '_f']), m, entre=False)                         # la selle a tassé l’étoffe, pas le mannequin
    mettre('dessous', v, f, l, w)
    z = np.load(tra('gants.npz')); l = z['local']; k = rampe(-0.032, 0.008, l[:, 1])[:, None]; w = k * un_os(len(l), 'mainD') + (1 - k) * un_os(len(l), 'avantBrasD'); v = pose(z['gant_v'], w); m = np.array([-1, 1, 1]); mettre('gantD', v, z['gant_f'], l, w); mettre('gantG', v * m, z['gant_f'][:, ::-1], l, miroir_os(w))
    z = np.load(tra('bottes.npz')); B = Botte()
    for n in ('botte', 'boucles'):
        l = z[n + '_v']; v = z['o'] + l @ z['M'].T; h, _, _ = B.tige(l[:, 0], l[:, 1], l[:, 2]); k = rampe(-0.020, 0.055, h)[:, None]; w = k * un_os(len(l), 'tibiaD') + (1 - k) * un_os(len(l), 'piedD'); mettre(n + 'D', v, z[n + '_f'], l, w); mettre(n + 'G', v * m, z[n + '_f'][:, ::-1], l, miroir_os(w))
    z = np.load(tra('sac.npz'))
    for n in ('sac', 'corde'): mettre(n, z[n + '_v'], z[n + '_f'], z[n + '_l'], un_os(len(z[n + '_v']), 'sac'))
    # bretelles, sangle de poitrine, tuyau : ils suivent la veste
    from scipy.spatial import cKDTree
    K = Sac(); a = cKDTree(D['veste_v']); jw = D['veste_w']; tige = lambda v: jw[a.query(v, k=6)[1]].mean(1)
    LG = {}
    def bande(n, li, demi, ep, **k): LG[n] = np.stack(li); v, f, s = balayage(li, demi, ep, **k); t = k.get('tour', 24); m = len(li[0]); l = np.zeros((len(v), 3)); i = np.arange(m * t); q = v[:m * t] - li[0][i // t]; l[:m * t, 0] = s[i // t]; l[:m * t, 1] = (q * np.cross(li[1], li[2])[i // t]).sum(1); l[:m * t, 2] = (q * li[2][i // t]).sum(1); l[m * t:, 0] = (0, s[-1]); c = np.r_[np.repeat(np.arange(m), t), 0, m - 1]; mettre(n, v, f, l, tige(li[0])[c])
    def serrer(li, h):                                                    # la bande repose sur l’étoffe simulée
        p, t, no = li; d, i = a.query(p, k=12); nv = normales(D['veste_v'], D['veste_f']); g = (d.min(1) < 0.05); e = np.zeros(len(p)); e[g] = ((D['veste_v'][i[g]] - p[g][:, None]) * no[g][:, None]).sum(2).max(1) + h
        for _ in range(6): e[1:-1] = np.maximum(e[1:-1], 0.5 * e[1:-1] + 0.25 * (e[:-2] + e[2:]))
        return p + no * e[:, None], t, no
    L = {}
    for c in 'DG':
        L[c] = serrer(K.bretelles['matelas' + c], -0.001); bande('matelas' + c, L[c], 0.031, 0.0095, tour=28); q = K.bretelles['sanglon' + c]; q = serrer(q, 0.0); q[0][0] = L[c][0][-2]; bande('sanglon' + c, q, 0.0105, 0.0022, ovale=6.0, tour=16, bout=0)
    i = int(0.62 * len(L['D'][0])); a0, b0 = L['G'][0][i] + L['G'][2][i] * 0.0085, L['D'][0][i] + L['D'][2][i] * 0.0085; u = np.linspace(0, 1, 44)[:, None]; p = a0 * (1 - u) + b0 * u + np.array([0, 0.012, 0]) * np.sin(np.pi * u); t = tangentes(p); no = np.repeat(((L['G'][2][i] + L['D'][2][i]) / 2)[None], 44, 0); no -= (no * t).sum(1)[:, None] * t; no /= np.linalg.norm(no, axis=1)[:, None]; bande('poitrine', (p, t, no), lambda x: 0.0100 + 0.0065 * (abs(x - 0.5) < 0.09), lambda x: 0.0024 + 0.0075 * (abs(x - 0.5) < 0.09), ovale=6.0, tour=16, bout=0)
    p, t, no = L['D']; j = np.arange(4, int(0.86 * len(p))); b = np.cross(t, no); q = p[j] + no[j] * 0.0142 + b[j] * 0.006; q = np.concatenate([K.monde(np.array([[0.045, 0.205, 0.040], [0.052, 0.232, 0.036], [0.060, 0.252, 0.026]])), q]); q = np.concatenate([q, [q[-1] + t[j[-1]] * 0.02 + no[j[-1]] * 0.004 - b[j[-1]] * 0.004]]); q = lisse_ligne(q[::3], 110); t = tangentes(q); no = np.array([no[np.argmin(((p - x) ** 2).sum(1))] for x in q]); no -= (no * t).sum(1)[:, None] * t; no /= np.linalg.norm(no, axis=1)[:, None]; bande('tuyau', (q - no * 0.0050, t, no), lambda x: 0.0050 + 0.0022 * (x > 0.93), lambda x: 0.0100 + 0.0044 * (x > 0.93), ovale=2.0, tour=16)
    np.savez(tra('fin.npz'), **D); np.savez(tra('lignes.npz'), nus=np.array([NU['veste'], NU['pantalon']]), **LG); dire('  en tout %d triangles' % sum(len(D[k]) for k in D if k.endswith('_f')))


def pieces_fines(): z = np.load(tra('fin.npz')); return {k[:-2]: {c: z[k[:-1] + c] for c in 'vflw'} for k in z.files if k.endswith('_v')}


# ============================================================================================================ 10. maillage de jeu, mise à plat, rangement
def angle_membre(p, a, b, dehors):
    """angle autour d’un membre d’axe a → b : 0 vers « dehors », + vers l’avant"""
    u = np.array(b, float) - np.array(a, float); u /= np.linalg.norm(u); d = np.array(dehors, float); d -= d @ u * u; d /= np.linalg.norm(d); f = np.cross(u, d); f = f if f[1] > 0 else -f; q = p - np.array(a, float); q = q - (q @ u)[:, None] * u; return np.arctan2(q @ f, q @ d), np.linalg.norm(q, axis=1)


# Zones de couleur choisie : distance signée (positive dedans), dans les coordonnées propres à chaque pièce
def livree_veste(l):
    q = droite(l); s, _ = sur_bras(l); a = part_bras(l); t, r = angle_membre(q, ARTIC['epaule'], ARTIC['coude'], (0.91, 0, 0.41)); dos = rampe(0.02, -0.03, q[:, 1]); z0 = 1.392 - 0.42 * q[:, 0] * dos - 0.36 * q[:, 0] * (1 - dos) + 0.010 * (1 - dos)
    w = np.radians(interp(s, (0.0, 92.0), (0.12, 66.0), (0.24, 42.0), (0.33, 14.0), (0.36, -20.0), (0.60, -60.0))); return (1 - a) * (q[:, 2] - z0) + a * 0.062 * (w - np.abs(t + 0.22))


def livree_pantalon(l):
    q = droite(l); s, _ = sur_jambe(l); t, r = angle_membre(q, ARTIC['hanche'], ARTIC['genou'], (1, 0, 0.1)); w = np.radians(interp(s, (-0.12, 10.0), (-0.05, 24.0), (0.08, 30.0), (0.24, 20.0), (0.33, 8.0), (0.36, -12.0), (0.9, -60.0))); return 0.085 * (w - np.abs(t - 0.06))


def livree_coque(l):
    x, y, z = l.T; b = interp(y, (-0.175, 0.050), (-0.12, 0.046), (-0.05, 0.036), (0.05, 0.026), (0.10, 0.026), (0.13, 0.030)); h = interp(y, (-0.175, 0.092), (-0.13, 0.095), (-0.07, 0.093), (0.0, 0.080), (0.06, 0.056), (0.105, 0.030), (0.13, 0.010)); v = 0.030 * rampe(0.060, 0.0, np.abs(x)) * (y < 0); return np.minimum(z - b + v, h - v - z)


def livree_casquette(l): x, y, z = l.T; return np.abs(x) - interp(y, (0.0, 0.052), (0.08, 0.036), (0.16, 0.030), (0.26, 0.052))
def livree_gant(l):
    """dos de la main : un panneau qui s’élargit du poignet vers les jointures"""
    x, y = l[:, 0] - 0.008, l[:, 1]; return -smax(np.abs(x) - 0.0105 - 0.30 * np.clip(y - 0.012, 0, 0.06), np.abs(y - 0.0385 + 3.0 * x * x) - 0.0265, 0.006) - 0.05 * (l[:, 2] < 0)


def etiquettes(v, t, directions, mini, tours=4):
    """morceaux à mettre à plat : chaque triangle va à la direction la plus proche de sa normale ; les miettes rejoignent leur voisin"""
    from scipy import sparse
    n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); D = np.array(directions, float); D /= np.linalg.norm(D, axis=1)[:, None]; e, a, b = voisins(t); m = len(t); A = sparse.coo_matrix((np.ones(len(a) * 2), (np.r_[a, b], np.r_[b, a])), shape=(m, m)).tocsr()
    for _ in range(tours): n = n + 0.6 * (A @ n)
    return fondre((n @ D.T).argmax(1), a, b, m, mini)


def voisins(t):
    """arêtes partagées par deux triangles : (arêtes, triangle, triangle)"""
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); f = np.tile(np.arange(len(t)), 3); s = np.sort(e, 1); o = np.lexsort((s[:, 1], s[:, 0])); s, f = s[o], f[o]; k = np.flatnonzero((s[1:] == s[:-1]).all(1)); return s[k], f[k], f[k + 1]


def morceaux(q, a, b, m):
    """numéros des morceaux d’un seul tenant de même étiquette"""
    from scipy import sparse
    k = q[a] == q[b]; return sparse.csgraph.connected_components(sparse.coo_matrix((np.ones(k.sum()), (a[k], b[k])), shape=(m, m)), directed=False)[1]


def fondre(q, a, b, m, mini):
    """les morceaux de moins de « mini » triangles prennent l’étiquette du voisin avec qui ils partagent le plus d’arêtes"""
    q = q.copy(); seuls = set()
    while True:
        c = morceaux(q, a, b, m); nb = np.bincount(c); p = [i for i in np.flatnonzero(nb < mini) if np.flatnonzero(c == i)[0] not in seuls]
        if not p: return c
        i = min(p, key=lambda x: nb[x]); k = (c[a] == i) != (c[b] == i)
        if not k.any(): seuls.add(np.flatnonzero(c == i)[0]); continue
        g = np.bincount(np.where(c[a[k]] == i, c[b[k]], c[a[k]])).argmax(); q[c == i] = q[np.flatnonzero(c == g)[0]]


def a_plat(P, T, tours=30):
    """met à plat un morceau sans l’étirer (LSCM puis ARAP) ; P sommets 3D, T triangles ; rend les coordonnées en mètres"""
    from scipy import sparse
    from scipy.sparse.linalg import splu, spsolve
    n = len(P); a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; e = b - a; l = np.linalg.norm(e, axis=1); l = np.maximum(l, 1e-9); x = e / l[:, None]; nn = np.cross(e, c - a); ar = np.linalg.norm(nn, axis=1); ar = np.maximum(ar, 1e-14); y = np.cross(nn / ar[:, None], x); q = np.zeros((len(T), 3, 2)); q[:, 1, 0] = l; q[:, 2, 0] = ((c - a) * x).sum(1); q[:, 2, 1] = np.maximum(((c - a) * y).sum(1), 1e-7)
    # conforme : deux sommets éloignés fixés
    W = np.zeros((len(T), 3), complex); W[:, 0] = (q[:, 2, 0] - q[:, 1, 0]) + 1j * (q[:, 2, 1] - q[:, 1, 1]); W[:, 1] = (q[:, 0, 0] - q[:, 2, 0]) + 1j * (q[:, 0, 1] - q[:, 2, 1]); W[:, 2] = (q[:, 1, 0] - q[:, 0, 0]) + 1j * (q[:, 1, 1] - q[:, 0, 1]); W /= np.sqrt(ar)[:, None]
    i = np.repeat(np.arange(len(T)), 3); j = T.ravel(); M = sparse.coo_matrix((W.ravel(), (i, j)), shape=(len(T), n)).tocsc(); d = P - P.mean(0); i0 = int((d ** 2).sum(1).argmax()); i1 = int(((P - P[i0]) ** 2).sum(1).argmax()); lib = np.setdiff1d(np.arange(n), [i0, i1]); fx = np.array([0, np.linalg.norm(P[i1] - P[i0])], complex); A = M[:, lib]; B = -(M[:, [i0, i1]] @ fx); H = (A.conj().T @ A).tocsc() + sparse.identity(len(lib)) * 1e-9; u = np.zeros(n, complex); u[[i0, i1]] = fx; u[lib] = spsolve(H, A.conj().T @ B); u = np.stack([u.real, u.imag], 1)
    au = ((u[T[:, 1]] - u[T[:, 0]])[:, 0] * (u[T[:, 2]] - u[T[:, 0]])[:, 1] - (u[T[:, 1]] - u[T[:, 0]])[:, 1] * (u[T[:, 2]] - u[T[:, 0]])[:, 0]).sum(); u *= math.sqrt(ar.sum() / max(abs(au), 1e-12)); u = u * [1, np.sign(au) or 1]
    # aussi rigide que possible
    cot = np.stack([(np.einsum('ij,ij->i', q[:, (k + 1) % 3] - q[:, k], q[:, (k + 2) % 3] - q[:, k])) / ar for k in range(3)], 1); cot = np.clip(cot, 0.08, 8); I, J, V = [], [], []
    for k in range(3): a_, b_ = T[:, (k + 1) % 3], T[:, (k + 2) % 3]; w = cot[:, k]; I += [a_, b_, a_, b_]; J += [b_, a_, a_, b_]; V += [-w, -w, w, w]
    L = sparse.coo_matrix((np.concatenate(V), (np.concatenate(I), np.concatenate(J))), shape=(n, n)).tocsc() + sparse.identity(n) * 1e-7; lu = splu(L.tocsc()); qi = np.linalg.inv(np.stack([q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]], 2))
    for _ in range(tours):
        J_ = np.einsum('nij,njk->nik', np.stack([u[T[:, 1]] - u[T[:, 0]], u[T[:, 2]] - u[T[:, 0]]], 2), qi); U, S, Vt = np.linalg.svd(J_); D = np.linalg.det(np.einsum('nij,njk->nik', U, Vt)); U[:, :, 1] *= np.sign(D)[:, None]; R = np.einsum('nij,njk->nik', U, Vt); r = u * 1e-7
        for k in range(3): a_, b_ = T[:, (k + 1) % 3], T[:, (k + 2) % 3]; d = np.einsum('nij,nj->ni', R, q[:, (k + 1) % 3] - q[:, (k + 2) % 3]) * cot[:, k][:, None]; np.add.at(r, a_, d); np.add.at(r, b_, -d)
        u = np.stack([lu.solve(r[:, 0]), lu.solve(r[:, 1])], 1)
    J_ = np.einsum('nij,njk->nik', np.stack([u[T[:, 1]] - u[T[:, 0]], u[T[:, 2]] - u[T[:, 0]]], 2), qi); S = np.linalg.svd(J_, compute_uv=False); return u, S, np.linalg.det(J_)


def aire2(u, T): a, b = u[T[:, 1]] - u[T[:, 0]], u[T[:, 2]] - u[T[:, 0]]; return (a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]) / 2


def deplier(u, T, aires, tours=200):
    """défait les triangles retournés d’une mise à plat : leurs sommets glissent vers la moyenne de leurs voisins"""
    from scipy import sparse
    n = len(u); e = aretes(T); A = sparse.coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n)).tocsr(); A = sparse.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A; u = u.copy()
    for _ in range(tours):
        f = aire2(u, T) < 0.12 * aires
        if not f.any(): break
        k = np.unique(T[f]); u[k] = 0.4 * u[k] + 0.6 * (A @ u)[k]
    return u


def aplatir(X, T, seuil=0.03, prof=0):
    """met à plat un morceau ; s’il se replie ou s’étire trop, il est coupé en deux selon ses normales, et ainsi de suite → [(numéros de triangles, coordonnées par coin)]"""
    P, t = compacter(X, T)
    if not prof: _, i, j = np.unique(np.round(P * 1e6).astype(np.int64), axis=0, return_index=True, return_inverse=True); P, t = P[i], j.ravel()[t]                  # les sommets confondus n’en font qu’un (retours d’ourlet)
    n = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]); ar = np.linalg.norm(n, axis=1) / 2; ar = np.maximum(ar, 1e-14)
    if len(t) > 1: u, _, _ = a_plat(P, t); u = deplier(u, t, ar)
    else: u = np.array([[0, 0], [np.linalg.norm(P[t[0, 1]] - P[t[0, 0]]), 0], [0, 0]]); d = P[t[0, 1]] - P[t[0, 0]]; e = P[t[0, 2]] - P[t[0, 0]]; x = e @ d / np.linalg.norm(d); q = np.zeros((3, 2)); q[t[0, 1]] = u[1]; q[t[0, 2]] = (x, math.sqrt(max(e @ e - x * x, 0))); u = q
    r = aire2(u, t) / ar; mal = ar[(r < 0.35) | (r > 2.8)].sum() / ar.sum(); pli = (r <= 0).any()
    if (mal < seuil and not pli) or prof > 7 or len(t) < 4: return [(np.arange(len(t)), u[t])]
    # deux familles de normales, d’un seul tenant
    n = n / (2 * ar)[:, None]; _, a, b = voisins(t); i = ((n * (n * ar[:, None]).sum(0)).sum(1)).argmin(); j = (n @ n[i]).argmin(); c = np.stack([n[i], n[j]])
    for _ in range(12):
        q = (n @ c.T).argmax(1)
        if q.min() == q.max(): q = ((P[t].mean(1) - P.mean(0)) @ np.linalg.svd(P - P.mean(0), full_matrices=False)[2][0] > 0).astype(int); break
        c = np.stack([(n * ar[:, None])[q == k].sum(0) for k in (0, 1)]); c /= np.maximum(np.linalg.norm(c, axis=1), 1e-12)[:, None]
    q = fondre(q, a, b, len(t), max(2, len(t) // 12)); R = []
    if len(np.unique(q)) < 2: return [(np.arange(len(t)), u[t])]
    for k in np.unique(q): g = np.flatnonzero(q == k); R += [(g[x], y) for x, y in aplatir(P, t[g], seuil, prof + 1)]
    return R


def tramer(uv, T, n):
    """triangles (coordonnées en pixels) → pour chaque pixel : triangle (−1 : aucun) et coordonnées ; bord compris à un demi-pixel"""
    q = np.full((n[1], n[0]), -1, np.int32); B = np.zeros((n[1], n[0], 3), np.float32); M = np.full((n[1], n[0]), -1e9, np.float32)
    for i, t in enumerate(T):
        p = uv[t]; x0, y0 = np.maximum(np.floor(p.min(0) - 1.0).astype(int), 0); x1, y1 = np.minimum(np.ceil(p.max(0) + 1.0).astype(int), [n[0] - 1, n[1] - 1])
        if x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5); a, b, c = p; D = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(D) < 1e-12: continue
        v = ((X - a[0]) * (c[1] - a[1]) - (Y - a[1]) * (c[0] - a[0])) / D; w = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / D; u = 1 - v - w; h = np.array([np.linalg.norm(c - b), np.linalg.norm(a - c), np.linalg.norm(b - a)]); m = np.minimum(np.minimum(u * abs(D) / h[0], v * abs(D) / h[1]), w * abs(D) / h[2]); g = (m > -0.75) & (m > M[y0:y1 + 1, x0:x1 + 1]) & ((M[y0:y1 + 1, x0:x1 + 1] < 0) | (m > M[y0:y1 + 1, x0:x1 + 1]))
        q[y0:y1 + 1, x0:x1 + 1][g] = i; B[y0:y1 + 1, x0:x1 + 1][g] = np.stack([u, v, w], -1)[g]; M[y0:y1 + 1, x0:x1 + 1][g] = m[g]
    return q, B


def ranger(M, n=512, marge=1.6, tours=7):
    """range des morceaux (uv en mètres pondérés, triangles) dans un carré : la plus grande échelle qui tienne. Rend l’échelle (cases par mètre) et, pour chacun, (angle, décalage)"""
    from scipy.ndimage import binary_dilation
    from scipy.signal import fftconvolve
    ordre = np.argsort([-np.ptp(u, axis=0).max() for u, _ in M]); base = []
    for u, t in M:                                                    # orientation de moindre encombrement
        best = min((np.prod(np.ptp(u @ np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]]), axis=0)), a) for a in np.radians(np.arange(0, 90, 3))); base.append(best[1])
    def essai(e):
        O = np.zeros((n, n), bool); r = [None] * len(M)
        for i in ordre:
            u, t = M[i]; meilleur = None
            for k in range(4):
                a = base[i] + k * math.pi / 2; R = np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]]); p = u @ R * e; lo = p.min(0); p = p - lo + marge; w, h = np.ceil(p.max(0) + marge).astype(int)
                if w > n or h > n: continue
                m = tramer(p, t, (w, h))[0] >= 0; m = binary_dilation(m, iterations=1, structure=np.ones((3, 3), bool)); c = fftconvolve(O.astype(np.float32), m[::-1, ::-1].astype(np.float32), 'valid') < 0.5 if O.any() else np.ones((n - h + 1, n - w + 1), bool)
                ys, xs = np.nonzero(c)
                if not len(ys): continue
                s = np.maximum(ys + h, xs + w) * 1.0 + 0.02 * (ys + xs); j = s.argmin()
                if meilleur is None or s[j] < meilleur[0]: meilleur = (s[j], a, xs[j], ys[j], m, lo)
            if meilleur is None: return None
            _, a, x, y, m, lo = meilleur; O[y:y + m.shape[0], x:x + m.shape[1]] |= m; r[i] = (a, np.array([x, y]) + marge - lo)
        return r, O.mean()
    aire = sum(abs(((u[t[:, 1]] - u[t[:, 0]])[:, 0] * (u[t[:, 2]] - u[t[:, 0]])[:, 1] - (u[t[:, 1]] - u[t[:, 0]])[:, 1] * (u[t[:, 2]] - u[t[:, 0]])[:, 0])).sum() / 2 for u, t in M); h = n / math.sqrt(aire); lo, hi = 0.70 * h, 0.90 * h; garde = None
    for _ in range(tours):
        e = (lo + hi) / 2 if garde else lo; r = essai(e)
        if r: garde = (e, r[0], r[1]); lo = e
        elif garde: hi = e
        else: hi, lo = lo, lo * 0.8
    return garde


SOURCES = {'coque': ('coque', 'vis'), 'casquette': ('casquette', 'vis'), 'sac': ('sac', 'corde')}                                # pièces fines qui se projettent sur chaque pièce du jeu
LOT = {'cou': 1, 'coque': 1, 'casquette': 1, 'sangle': 1, 'masque': 1, 'ecran': 1, 'doublure': 1, 'sac': 2, 'matelasD': 2, 'matelasG': 2, 'sanglonD': 2, 'sanglonG': 2, 'poitrine': 2, 'tuyau': 2}   # 0 corps, 1 casque (et le tour de cou : à 7 cm de l’œil, il barrerait la vue du pilote), 2 sac


class Jeu:
    """le modèle de jeu en construction : pièces, morceaux à plat, poids"""
    def __init__(self, D): self.D, self.P = D, []
    def ajouter(self, nom, v, t, l, z=None, morceau=None, plat=None, dens=1.0, w=None, src=None, dur=0.42, cache=None):
        """z : 0 ou 1 par triangle (couleur choisie) ; morceau : étiquette par triangle ; cache : triangles que le modèle de loin oublie ; plat : forme à mettre à plat (défaut : v) ; dur : cosinus au-delà duquel une arête reste vive"""
        t = np.asarray(t); src = src or SOURCES.get(nom, (nom,)); q = np.asarray(v, float)[t]; ok = np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) > 1e-8; i = np.unique(np.sort(t, 1), axis=0, return_index=True)[1]; ok &= np.isin(np.arange(len(t)), i); t = t[ok]; z, morceau, cache = (None if x is None else np.asarray(x)[ok] for x in (z, morceau, cache))      # ni triangle nul, ni doublon
        if w is None:
            from scipy.spatial import cKDTree
            a = [(self.D[n]['v'], self.D[n]['w']) for n in src]; av, aw = (np.concatenate(x) for x in zip(*a)); _, i = cKDTree(av).query(v, k=1); w = aw[i]
        self.P.append(dict(nom=nom, v=np.asarray(v, float), t=t, l=np.asarray(l, float), z=np.zeros(len(t), int) if z is None else np.asarray(z).astype(int), m=np.zeros(len(t), int) if morceau is None else np.asarray(morceau), plat=np.asarray(v if plat is None else plat, float), dens=dens, w=np.asarray(w, float), src=src, dur=dur, cache=np.zeros(len(t), bool) if cache is None else np.asarray(cache, bool))); dire('  %-10s %5d triangles' % (nom, len(t)))


def coins(v, t, dur):
    """normales par coin : lissées entre triangles voisins, sauf par-dessus une arête vive"""
    n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); u = n / np.maximum(np.linalg.norm(n, axis=1), 1e-15)[:, None]; r = np.zeros((len(t), 3, 3)); an = np.zeros((len(t), 3))
    for k in range(3): a, b = v[t[:, (k + 1) % 3]] - v[t[:, k]], v[t[:, (k + 2) % 3]] - v[t[:, k]]; an[:, k] = np.arccos(np.clip((a * b).sum(1) / np.maximum(np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1), 1e-15), -1, 1))
    c = [[] for _ in range(len(v))]
    for i, x in enumerate(t.tolist()):
        for k in range(3): c[x[k]].append((i, k))
    for q in c:
        if not q: continue
        i = np.array([x[0] for x in q]); k = np.array([x[1] for x in q]); g = (u[i] @ u[i].T) > dur; m = (g * an[i, k]) @ u[i]; r[i, k] = m / np.maximum(np.linalg.norm(m, axis=1), 1e-12)[:, None]
    return r


def ourlet_jeu(v, t, l, z, retour, fin, plat=0.45, choix=None):
    """retour d’étoffe à l’intérieur des ouvertures, un seul rang, qui suit l’envers de l’étoffe fine « fin » (v, f, l) : sommets, triangles, coordonnées, zones, forme à plat, triangles du retour"""
    from scipy.spatial import cKDTree
    fv, ff, fl = fin; fn = normales(fv, ff); ar = cKDTree(fl); V, T, L, Z, F = [v], [t], [l], [z], [l.copy()]; m = len(v); R = Rayons(v, t); ret = [np.zeros(len(t), int)]; par = {(x[k], x[(k + 1) % 3]): i for i, x in enumerate(t.tolist()) for k in range(3)}
    for b in bord(t):
        if choix is not None and not choix(l[b].mean(0)): continue
        c = l[b]; ta = np.roll(c, -1, 0) - np.roll(c, 1, 0); ta /= np.maximum(np.linalg.norm(ta, axis=1), 1e-9)[:, None]; g = np.array([par[(b[j], b[(j + 1) % len(b)])] for j in range(len(b))]); e = c - l[t[g]].mean(1); e = e + np.roll(e, 1, 0); e -= (e * ta).sum(1)[:, None] * ta; e /= np.maximum(np.linalg.norm(e, axis=1), 1e-9)[:, None]
        d, nn, envers = rebord(fv, fl, fn, v[b], l[b], ar, 4); q, qn = envers(retour); q = q - qn * 0.0060
        # il reste sous l’étoffe grossière du jeu, à ses sommets comme entre eux
        def manque(p, d): x, k, _ = R.tirer(p - d * 0.03, d, 0.07, -1); return np.where(k >= 0, np.maximum(0.036 - x, 0), 0)
        for _ in range(2): p2, d2 = (q + np.roll(q, -1, 0)) / 2, qn + np.roll(qn, -1, 0); d2 /= np.maximum(np.linalg.norm(d2, axis=1), 1e-9)[:, None]; e2 = manque(p2, d2); q = q - qn * np.minimum(np.maximum.reduce([manque(q, qn), e2, np.roll(e2, 1)]), 0.016)[:, None]
        nb = len(b); a, c = np.arange(nb), np.roll(np.arange(nb), -1); tb = np.concatenate([np.c_[c, a, a + nb], np.c_[c, a + nb, c + nb]]); w0 = np.concatenate([v[b] - nn * 0.0016, q]); dw = np.concatenate([nn, qn]); u = np.zeros(2 * nb); G = np.array([(i + 1 / 3, j + 1 / 3, 5 - i - j - 2 / 3) for i in range(5) for j in range(5 - i)]) / 5
        for _ in range(12):                                           # et aucun de ses points ne perce entre deux sommets
            w = w0 - dw * u[:, None]; x = np.einsum('gk,tkc->tgc', G, w[tb]).reshape(-1, 3); y = np.einsum('gk,tkc->tgc', G, dw[tb]).reshape(-1, 3); y /= np.maximum(np.linalg.norm(y, axis=1), 1e-9)[:, None]
            sort, k, _ = R.tirer(x - y * 0.0025, y, 0.012, -1); rentre, k2, _ = R.tirer(x, -y, 0.012, 1); trop = np.where((k2 >= 0) & ((k < 0) | (sort > rentre)), rentre + 0.003, np.where((k >= 0) & (sort < 0.005), 0.005 - sort, 0)).reshape(len(tb), -1)
            if not (trop > 0).any(): break
            p2 = np.zeros(2 * nb); np.maximum.at(p2, tb, np.stack([(trop * (G[:, i] > 0.2)).max(1) for i in range(3)], 1)); u = np.minimum(u + np.minimum(p2, 0.004), np.repeat([0.0035, 0.020], nb))
        k0 = np.arange(m, m + len(b)); V.append(w); L += [l[b], l[b]]; F += [l[b], l[b] + e * retour * plat]; m += 2 * len(b); T.append(tb + k0[0]); Z.append(np.zeros(2 * len(b), int)); ret.append(np.r_[g, g] + 1)
    return np.concatenate(V), np.concatenate(T), np.concatenate(L), np.concatenate(Z), np.concatenate(F), np.concatenate(ret)


def visibles(D, noms, contre=None, rayons=12, dist=0.6):
    """part de ciel vue par chaque sommet des pièces « noms », les pièces « contre » faisant écran"""
    contre = contre or noms; V, T, m = [], [], 0
    for n in contre: V.append(D[n]['v']); T.append(D[n]['f'] + m); m += len(D[n]['v'])
    R = Rayons(np.concatenate(V), np.concatenate(T)); r = {}
    for n in noms: v = D[n]['v'].astype(float); nn = normales(v, D[n]['f']); r[n] = R.ciel(v + nn * 3e-4, nn, rayons, dist)
    return r


def elargir(f, t, tours):
    """chaque sommet prend la plus grande valeur de ses voisins : ce qui touche une zone visible garde sa finesse"""
    e = aretes(t); f = np.array(f, float)
    for _ in range(tours): g = f.copy(); np.maximum.at(g, e[:, 0], f[e[:, 1]]); np.maximum.at(g, e[:, 1], f[e[:, 0]]); f = g
    return f


def enfouir(v, t, dessus, marge, portee=0.10, entre=True, tours=12):
    """recule une pièce cachée jusqu’à ce qu’aucun de ses points (sommets, et entre eux si « entre ») ne soit dehors, ni à moins de « marge » sous la pièce « dessus »"""
    R = Rayons(*dessus); v = np.array(v, float); t = np.asarray(t); G = np.array([(i + 1 / 3, j + 1 / 3, 4 - i - j - 2 / 3) for i in range(4) for j in range(4 - i)]) / 4 if entre else np.eye(3); g = np.einsum('gk,tk->tg', G, np.broadcast_to(marge, len(v))[t]).ravel()
    for _ in range(tours):
        n = normales(v, t); x, d = (np.einsum('gk,tkc->tgc', G, q[t]).reshape(-1, 3) for q in (v, n)); d /= np.maximum(np.linalg.norm(d, axis=1), 1e-9)[:, None]; s, k, _ = R.tirer(x, d, portee, -1); r, k2, _ = R.tirer(x, -d, portee, 1)
        trop = np.where((k2 >= 0) & ((k < 0) | (r < s)), r + g, np.where(k >= 0, np.maximum(g - s, 0), 0)).reshape(len(t), -1)
        if trop.max() < 5e-4: break
        p = np.zeros(len(v)); np.maximum.at(p, t, np.stack([(trop * (G[:, i] > 0.2)).max(1) for i in range(3)], 1)); v -= n * np.minimum(p, 0.03)[:, None]
    return v


def rentrer(v, t, dessus, recul, portee=0.04, marge=0.004):
    """ce que la pièce « dessus » (sommets, triangles) recouvre recule sous elle, pour ne pas la percer quand le maillage est grossier"""
    v = np.asarray(v, float); n = normales(v, t); _, q, _ = Rayons(*dessus).tirer(v - n * marge, n, portee + marge); c = (q >= 0).astype(float); e = aretes(t); c = np.minimum(c, lisser(c[:, None], e, 2, 0.5)[:, 0] * 1.6); return v - n * (recul * np.clip(c, 0, 1))[:, None]


def alleger(v, t, n, *att):
    """première réduction, rapide (Blender), des pièces très fines ; les grandeurs des sommets sont reprises aux trois plus proches"""
    if len(t) < 1.5 * n: return (v, t) + att
    from scipy.spatial import cKDTree
    o = vers_blender('fin', v, t); m = o.modifiers.new('r', 'DECIMATE'); m.ratio = n / len(t); m.use_collapse_triangulate = True; v2, t2 = de_blender(o); import bpy; bpy.data.objects.remove(o); t2 = tris(t2); d, i = cKDTree(v).query(v2, k=3, workers=FILS); w = 1 / (d + 1e-5); w /= w.sum(1)[:, None]; return (v2, t2) + tuple(np.einsum('nk,nk...->n...', w, a[i]) for a in att)


SONDES = np.array([(1 / 3, 1 / 3, 1 / 3), (0.8, 0.1, 0.1), (0.1, 0.8, 0.1), (0.1, 0.1, 0.8), (0.45, 0.45, 0.1), (0.1, 0.45, 0.45), (0.45, 0.1, 0.45)])


def tailler(G, nom, cible, ciel, ecran=(), livree=None, importance=None, **k):
    """pièce → pièce de jeu de « cible » triangles : limites de couleur découpées, réduction (les parties cachées comptent peu), puis triangles invisibles ôtés.
    ciel : part de ciel vue par sommet ; ecran : les autres pièces qui cachent celle-ci"""
    p = G[nom]; v, t, l, c = alleger(p['v'].astype(float), p['f'], 60000, p['l'].astype(float), ciel.astype(float)); z = np.zeros(len(t), int)
    if livree is not None: v, t, s, l, c = couper(v, t, livree(l), (l, c)); v, t, z, l, c = souder_courts(v, t, s.astype(int), 5e-4, l, c)
    w = np.clip(c * 1.6, 0.02, 1.0); w = w * importance(l) if importance is not None else w; n = int(cible * 1.25); o, u = [G[q]['v'] for q in ecran], [G[q]['f'] for q in ecran]
    for tour in range(4):
        a, f, y, x = reduire(v, t, n, zone=z, poids=w, att=l, muet=True, **k); V, T, m = [a], [f], len(a)
        for i, j in zip(o, u): V.append(i); T.append(j + m); m += len(i)
        R = Rayons(np.concatenate(V), np.concatenate(T)); nn = np.cross(a[f[:, 1]] - a[f[:, 0]], a[f[:, 2]] - a[f[:, 0]]); nn /= np.maximum(np.linalg.norm(nn, axis=1), 1e-15)[:, None]; g = np.max([R.ciel(np.einsum('k,nkc->nc', b, a[f]) + nn * 0.0010, nn, 24, 0.6) for b in SONDES], 0) > 0.03
        if abs(g.sum() - cible) < 0.06 * cible or len(f) > 1.2 * n: break
        n = int(np.clip(n * cible / max(g.sum(), 1), 0.5 * n, 2 * n))
    a, f, x = compacter(a, f[g], x); dire('  %s : %d triangles gardés sur %d' % (nom, g.sum(), len(g))); return a, f, y[g], x


SIX = ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))
CIBLES = dict(coque=820, casquette=300, masque=250, ecran=36, doublure=130, veste=2500, pantalon=1330, gant=500, botte=560, sac=460)


def morceaux_veste(l):
    """coupe de la veste : dos, devant, et deux moitiés par manche (les coutures suivent les vraies)"""
    q = droite(l); a = part_bras(l); t, _ = angle_membre(q, ARTIC['epaule'], ARTIC['coude'], (0.91, 0, 0.41)); s, _ = sur_bras(l); t2, _ = angle_membre(q, ARTIC['coude'], ARTIC['poignet'], (0.91, 0, 0.41)); k = rampe(L_BRAS[0] - 0.05, L_BRAS[0] + 0.05, s); t = t * (1 - k) + t2 * k; g = (l[:, 0] < 0).astype(int)
    return np.where(a > 0.5, 2 + 2 * g + (np.abs(t + 0.22) > 1.62), (q[:, 1] > -0.004 + 0.10 * np.clip(q[:, 2] - 1.36, 0, 1)).astype(int))


def morceaux_pantalon(l): q = droite(l); y = interp(q[:, 2], (0.28, -0.030), (0.487, -0.012), (0.70, 0.004), (0.915, 0.004), (1.1, 0.0)); return 2 * (l[:, 0] < 0).astype(int) + (q[:, 1] > y)


def ruban(ligne, demi, ep, i, biseau=0.86):
    """bande du jeu : trois faces (dessus et deux tranches) ; rend sommets, triangles, forme à plat"""
    p, t, no = (x[i] for x in ligne); b = np.cross(t, no); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; n = len(p); d = demi if callable(demi) else (lambda x: demi); w = np.array([d(x) for x in s / s[-1]])[:, None]; V = np.concatenate([p - b * w, p - b * w * biseau + no * ep, p + b * w * biseau + no * ep, p + b * w]); u = np.stack([np.concatenate([-w - ep * 0.7, -w * biseau, w * biseau, w + ep * 0.7]).ravel(), np.tile(s, 4), np.zeros(4 * n)], 1); T = []
    for k in range(3): a = np.arange(n - 1) + k * n; T += [np.c_[a, a + n, a + n + 1], np.c_[a, a + n + 1, a + 1]]
    T = np.concatenate(T); q = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); T = T[:, ::-1] if (q * no[T[:, 0] % n]).sum() < 0 else T; return V, T, u


def pas_courbure(ligne, n):
    """n rangs le long d’une ligne, plus serrés là où elle tourne"""
    p, t, no = ligne; c = np.linalg.norm(np.diff(t, axis=0), axis=1) + 0.6 * np.linalg.norm(np.diff(no, axis=0), axis=1) + 2.2 * np.linalg.norm(np.diff(p, axis=0), axis=1); s = np.r_[0, np.cumsum(c)]; return np.unique(np.round(np.interp(np.linspace(0, s[-1], n), s, np.arange(len(p)))).astype(int))


def fendre(mv, lo, a, larg, haut):
    """tube en quadrillage a (rangs × colonnes) coupé le long de sa colonne la plus en avant : triangles, forme à plat (larg × haut)"""
    n, m = a.shape; a = np.roll(a, -int(np.argmax(mv[a[n // 2], 1])), 1); g = np.c_[a, a[:, :1]]; V = mv[g.ravel()]; L = lo[g.ravel()]; q = np.arange(g.size).reshape(g.shape); f = np.concatenate([np.c_[q[:-1, :-1].ravel(), q[:-1, 1:].ravel(), q[1:, 1:].ravel()], np.c_[q[:-1, :-1].ravel(), q[1:, 1:].ravel(), q[1:, :-1].ravel()]])
    return V, L, f, np.stack([np.tile(np.linspace(0, larg, m + 1), n), np.repeat(haut, m + 1), np.zeros(g.size)], 1)


def vers_dehors(v, t, c):
    """retourne les triangles si, dans l’ensemble, ils regardent vers les points c (un par triangle)"""
    n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); return t if (n * (v[t].mean(1) - c)).sum() > 0 else t[:, ::-1]


def debout_vers_pose(p, w):
    S = json.load(open(tra('debout.json'))); P = json.load(open(tra('reference.json')))['pose']; return vers_atelier(deformer_dq(vers_jeu(p), w, S, P))


def volumes(D, *quoi):
    """copie des pièces, où celles de « quoi » (nom, champ simple, pas, bornes, pose) sont remaillées sans leurs détails"""
    G = dict(D)
    for n, c, h, (lo, hi), pose in quoi: v, q = mailler(lambda x, y, z: c(x, y, z, True), h, lo, hi, n in ('coque', 'casquette')); G[n] = dict(v=pose(v), f=tris(q), l=v); dire('  %s simple : %d triangles' % (n, len(G[n]['f'])))
    return G


def jeu_casque(D, J, P):
    casque = ('coque', 'doublure', 'casquette', 'masque', 'ecran'); M = qmat(np.array(P['q'][RANG['tete']])); loc = lambda ds: [vers_atelier(M @ vers_jeu(np.array(d, float))) for d in ds]; pose = lambda v: debout_vers_pose(v + np.array(CASQUE_O), un_os(len(v), 'tete'))
    G = volumes(D, ('coque', champ_coque, 0.0040, BORNES, pose), ('casquette', champ_casquette, 0.0016, PIECES_CASQUE['casquette'][1], pose)); tete = visibles(G, casque); jeu_l = None
    for n, li, di, de, mi in (('coque', livree_coque, ((1, 0.1, 0.2), (-1, 0.1, 0.2), (0, 0.4, 1), (0, -1, 0.35), (0, 1, -0.5), (0, 0, -1)), 1.25, 14), ('casquette', livree_casquette, ((0, -0.1, 1), (0, 0.1, -1)), 1.1, 14), ('masque', None, ((0, 1, 0), (1, 0, 0), (-1, 0, 0)), 1.1, 10), ('ecran', None, ((0, 1, 0),), 0.8, 1), ('doublure', None, ((0, 1, 0), (0, 0, -1), (1, 0, 0), (-1, 0, 0)), 0.45, 8)):
        v, t, z, l = tailler(G, n, CIBLES[n], tete[n], [q for q in casque if q != n], livree=li); jeu_l = (l, t) if n == 'coque' else jeu_l; J.ajouter(n, v, t, l, z, etiquettes(v, t, loc(di), mi), dens=de)
    # sangle : une bande de trois faces, relevée sur la pièce fine
    R = Rayons(D['sangle']['l'], D['sangle']['f']); g = []
    for th in np.radians(np.r_[np.linspace(-118, -60, 8), np.linspace(-50, 50, 11), np.linspace(60, 118, 8)]):
        d = np.array([math.sin(th), -math.cos(th), 0]); r = []
        for e in (0.0196, -0.0196):
            y = d[1] * 0.15
            for _ in range(3): o = d * 0.30 + [0, 0, float(sangle_z(np.array([y]))[0]) + e]; t, q, _ = R.tirer(o[None], -d[None], 0.30); y = (o - d * t[0])[1]
            r.append(o - d * t[0] if q[0] >= 0 else None)
        if r[0] is not None and r[1] is not None: g.append((r[0] - d * 0.004 + [0, 0, 0.0012], r[0], r[1], r[1] - d * 0.004 - [0, 0, 0.0012]))
    # … et par-dessus la coque du jeu, plus grossière : aux rangs et entre les rangs
    g = np.array(g); n = len(g); R = Rayons(jeu_l[0].astype(float), jeu_l[1]); m = np.concatenate([g, (g[1:] + g[:-1]) / 2]); de = np.zeros(len(m))
    for k in (0.0, 0.5, 1.0):
        p = m[:, 1] * (1 - k) + m[:, 2] * k; r = np.hypot(p[:, 0], p[:, 1]); d = np.c_[p[:, :2] / r[:, None], 0 * r]; o = p + d * 0.05; x, q, _ = R.tirer(o, -d, 0.08); de = np.maximum(de, np.where(q >= 0, 0.05 - x + 0.0016, 0))
    e = de[:n].copy(); e[1:] = np.maximum(e[1:], de[n:]); e[:-1] = np.maximum(e[:-1], de[n:]); e = np.maximum(e, np.r_[e[0], (e[:-2] + e[2:]) / 2, e[-1]]); a = np.array([[p[0], p[1], 0] for p in g[:, 1]]); a /= np.linalg.norm(a, axis=1)[:, None]; g = g + (a * e[:, None])[:, None] * np.array([0.3, 1, 1, 0.3])[None, :, None]; dire('  sangle : écartée de %.1f mm au plus' % (1000 * e.max())); lo = g.transpose(1, 0, 2).reshape(-1, 3); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(g[:, 1], axis=0), axis=1))]; T = []
    for k in range(3): a = np.arange(n - 1) + k * n; T += [np.c_[a, a + n, a + n + 1], np.c_[a, a + n + 1, a + 1]]
    v = debout_vers_pose(lo + np.array(CASQUE_O), un_os(len(lo), 'tete')); t = np.concatenate(T); t = vers_dehors(lo, t, lo[t].mean(1) * [0.5, 0.5, 1]); J.ajouter('sangle', v, t, lo, plat=np.stack([np.repeat([0, 0.0042, 0.0434, 0.0476], n), np.tile(s, 4), np.zeros(4 * n)], 1), dens=1.0)


def jeu_cou(D, J, P):
    n, m = 34, 84; g = np.arange(n * m).reshape(n, m)[np.ix_([4, 11, 18, 25, 32], np.arange(0, m, 6))]; d = D['cou']; v, l = d['v'].astype(float), d['l'].astype(float); V, L, f, pl = fendre(v, l, g, 0.42, l[g[:, 0], 1]); J.ajouter('cou', V, vers_dehors(V, f, v[g].mean((0, 1))), L, plat=pl, dens=0.6)
    r = np.array([0, 4, 6, 8, 11]); g = np.arange(len(COL) * 132).reshape(len(COL), 132)[np.ix_(r, np.arange(0, 132, 6))]; d = D['col']; v, l = d['v'].astype(float), d['l'].astype(float); h = np.cumsum([0, *(math.dist(COL[r[i]], COL[r[i + 1]]) for i in range(4))]); V, L, f, pl = fendre(v, l, g, 0.50, h); n0 = normales(v, d['f']); from scipy.spatial import cKDTree; i = cKDTree(v).query(V[f].mean(1))[1]; J.ajouter('col', V, vers_dehors(V, f, V[f].mean(1) - n0[i]), L, plat=pl, dens=0.8)


def jeu_etoffes(D, J, P):
    """veste et pantalon : ce que le sac cache compte peu"""
    LG = np.load(tra('lignes.npz')); tout = [n for n in D if n not in ('ecran', 'vis', 'corde')]; vu = visibles(D, ('veste', 'pantalon'), tout, 16, 0.5)
    for n, li, mo, re, im in (('veste', livree_veste, morceaux_veste, 0.035, lambda l: 1 + 0.5 * (part_bras(l) > 0.5)), ('pantalon', livree_pantalon, morceaux_pantalon, 0.02, lambda l: 1.0 + 0 * l[:, 0])):
        p = D[n]; f = p['f']; f = f[(f < LG['nus'][0 if n == 'veste' else 1]).all(1)]; v, f, l, c = compacter(p['v'].astype(float), f, p['l'].astype(float), vu[n]); nu = (v, f, l); v, t, s, l, c = couper(v, f, li(l), (l, c)); v, t, s, l, c = souder_courts(v, t, s.astype(int), 5e-4, l, c); v, t, z, l = reduire(v, t, CIBLES[n] - (170 if n == 'veste' else 40), zone=s, poids=np.clip(elargir(c, t, 5) * 1.8, 0.06, 1.0) * im(l), att=l)
        if n == 'pantalon': v = rentrer(v, t, (D['veste']['v'].astype(float), D['veste']['f']), 0.009)
        mt = mo(l[t].mean(1)); _, a, b = voisins(t); mt = fondre(mt, a, b, len(t), 25); nt = len(t); v, t, l, z, pl, ret = ourlet_jeu(v, t, l, z, re, nu, choix=(lambda x: x[2] < 1.4) if n == 'veste' else (lambda x: x[2] < 0.6)); J.ajouter(n, v, t, l, z, np.r_[mt, mt[ret[nt:] - 1]], plat=pl, dens=1.0 if n == 'veste' else 0.85, w=poids_etoffe(D[n], v, l), cache=ret > 0)


def jeu_gants(D, J, P):
    v, t, z, l = tailler(D, 'gantD', CIBLES['gant'], visibles(D, ('gantD',))['gantD'], livree=livree_gant); M = qmat(np.array(P['q'][RANG['mainD']])); _, ax, dos, lat = repere_main(); J.ajouter('gantD', v, t, l, z, etiquettes(v, t, [vers_atelier(M @ vers_jeu(np.array(x, float) @ np.stack([lat, ax, dos]))) for x in SIX], 12), dens=1.0)


def jeu_bottes(D, J, P):
    B = Botte(); M = B.M; G = volumes(D, ('botteD', lambda x, y, z, s: champ_botte(B, x, y, z, s), 0.0034, BORNES_BOTTE, lambda v: B.o + v @ M.T)); v, t, z, l = tailler(G, 'botteD', CIBLES['botte'], visibles(G, ('botteD',))['botteD'], importance=lambda l: np.where(l[:, 2] < 0.002, 0.5, 1.0)); v = rentrer(v, t, (D['pantalon']['v'].astype(float), D['pantalon']['f']), 0.011, marge=0.012); J.ajouter('botteD', v, t, l, z, etiquettes(v, t, [M @ np.array(x, float) for x in ((1, 0, 0.1), (-1, 0, 0.1), (0, 1, 0.5), (0, -1, 0), (0, 0, -1))], 14), dens=0.85)
    # boucles : une boîte sans fond par levier
    from scipy import sparse
    d = D['bouclesD']; e = aretes(d['f']); _, g = sparse.csgraph.connected_components(sparse.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(d['v']),) * 2), directed=False); V, T, L, M_, bo = [], [], [], [], D['botteD']['v'].astype(float)
    for i in np.flatnonzero(np.bincount(g) > 200):
        x = d['v'][g == i].astype(float); c = x.mean(0); _, _, U = np.linalg.svd(x - c, full_matrices=False); o = np.argsort(np.ptp((x - c) @ U.T, axis=0)); w = U[o[0]]; w = w if w @ (c - bo[((bo - c) ** 2).sum(1).argmin()]) > 0 else -w; u1 = U[o[2]]; u2 = np.cross(w, u1); a = [np.percentile((x - c) @ k, (1, 99)) for k in (u1, u2, w)]; m = 8 * len(V); p = np.array([[a[0][(j ^ (j >> 1)) & 1], a[1][j >> 1], h] for h in (a[2][0] - 0.003, a[2][1]) for j in range(4)]) @ np.stack([u1, u2, w]) + c; q = np.array([(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]); f = np.concatenate([q[:, :3], q[:, [0, 2, 3]]]); f = vers_dehors(p, f, np.repeat(p.mean(0)[None], 10, 0)); V.append(p); T.append(f + m); L.append(np.repeat(d['l'][g == i].mean(0)[None], 8, 0)); M_ += [len(V)] * 10
    J.ajouter('bouclesD', np.concatenate(V), np.concatenate(T), np.concatenate(L), None, np.array(M_), dens=0.8, dur=0.7)


def jeu_sac(D, J, P):
    K = Sac(); G = volumes(D, ('sac', champ_sac, 0.0040, ((-0.145, -0.125, -0.014), (0.145, 0.30, 0.105)), K.monde)); v, t, z, l = tailler(G, 'sac', CIBLES['sac'], visibles(G, ('sac',))['sac'], importance=lambda l: np.where(l[:, 2] < 0.004, 0.2, 1.0)); R = np.stack([K.x, K.u, K.n]); J.ajouter('sac', v, t, l, z, etiquettes(v, t, [np.array(x, float) @ R for x in ((0, 0, 1), (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, -1))], 14), dens=1.1)


def jeu_bretelles(D, J, P):
    LG = np.load(tra('lignes.npz'))
    for c in 'DG':
        li = LG['matelas' + c]; v, t, pl = ruban(li, lambda x: 0.031 * min(1, 0.55 + 6 * min(x, 1 - x)), 0.0095, pas_courbure(li, 12)); J.ajouter('matelas' + c, v, t, pl, plat=pl, dens=0.9); li = LG['sanglon' + c]; i = pas_courbure(li, 9); v, t, pl = ruban(li, 0.0105, 0.0022, i, 0.98); v, t, pl = compacter(v, t[2 * (len(i) - 1):4 * (len(i) - 1)], pl); J.ajouter('sanglon' + c, v, t, pl, plat=pl, dens=0.7)
    li = LG['poitrine']; i = np.array([0, 9, 17, 18, 25, 26, 34, 43]); v, t, pl = ruban(li, lambda x: 0.0100 + 0.0065 * (abs(x - 0.5) < 0.095), 0.0024, i, 0.94); k = np.tile(np.abs(i / 43 - 0.5) < 0.095, 4) & np.isin(np.arange(len(v)) // len(i), (1, 2)); v[k] += np.tile(li[2][i], (4, 1))[k] * 0.006; J.ajouter('poitrine', v, t, pl, plat=pl, dens=0.9)
    li = LG['tuyau']; i = pas_courbure(li, 12); p, t_, no = (x[i] for x in li); b = np.cross(t_, no); an = np.linspace(0, 2 * np.pi, 5, endpoint=False) + 0.3; r = np.where(i / 109 > 0.93, 0.0070, 0.0051)[:, None, None]; c = p + no * 0.0050; v = (c[:, None] + r * (np.cos(an)[None, :, None] * b[:, None] + np.sin(an)[None, :, None] * no[:, None])).reshape(-1, 3); n = len(i); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; lo = np.stack([np.repeat(s, 5), np.tile(np.arange(5), n) * 0.0064, np.repeat(np.arange(n), 5)], 1); V, L, f, pl = fendre(v, lo, np.arange(n * 5).reshape(n, 5), 0.032, s); J.ajouter('tuyau', V, vers_dehors(V, f, c[L[f[:, 0], 2].astype(int)]), L * [1, 1, 0], plat=pl, dens=0.6)


def jeu_dessous(D, J, P):
    d = D['dessous']; v, t, _, l = reduire(d['v'], d['f'], 150, att=d['l'], muet=True, angle=0.05, libre=True)
    for n, m in (('pantalon', 0.018), ('veste', np.maximum(0.012 + 0.034 * part_bras(l), 0.055 * rampe(1.14, 1.24, l[:, 2])))): v = enfouir(v, t, (D[n]['v'], D[n]['f']), m)               # une épaule qui se lève tasse la manche : plus de marge
    J.ajouter('dessous', v, t, l, None, etiquettes(v, t, ((0, 1, 0), (0, -1, 0)), 20), dens=0.08)


GROUPES = dict(dessous=jeu_dessous, casque=jeu_casque, cou=jeu_cou, etoffes=jeu_etoffes, gants=jeu_gants, bottes=jeu_bottes, sac=jeu_sac, bretelles=jeu_bretelles)


def etape_maquette():
    """toutes les pièces du jeu, ou seulement les groupes nommés dans SEULES (les autres sont gardées)"""
    import pickle
    D = pieces_fines(); P = json.load(open(tra('reference.json')))['pose']; seules = [x for x in os.environ.get('SEULES', '').split(',') if x]; vieux = pickle.load(open(tra('jeu.pkl'), 'rb')) if seules else []; J = Jeu(D)
    for n, f in GROUPES.items():
        if not seules or n in seules: f(D, J, P); neuf = {p['nom'] for p in J.P}; pickle.dump(J.P + [p for p in vieux if p['nom'] not in neuf], open(tra('jeu.pkl'), 'wb'))
    Q = pickle.load(open(tra('jeu.pkl'), 'rb')); dire('  modèle de jeu : %d triangles' % sum(len(p['t']) * (2 if p['nom'] in MIROIRS else 1) for p in Q))


def poids_etoffe(p, v, l):
    """poids d’un sommet d’étoffe : ceux de la pièce fine, au même endroit du patron et de la posture"""
    from scipy.spatial import cKDTree
    a = cKDTree(np.c_[p['v'], p['l'] * 0.7]); _, i = a.query(np.c_[v, l * 0.7], k=4); w = p['w'][i].mean(1); return w / w.sum(1)[:, None]


# ============================================================================================================ 11. atlas et cuisson
MIROIRS = ('gantD', 'botteD', 'bouclesD')                             # pièces posées deux fois, avec la même image
TAILLE = 1024                                                         # côté d’une carte ; on peint deux fois plus fin


def etape_atlas():
    """met chaque morceau à plat, les range tous dans un carré ; travail/atlas.pkl : sommets, triangles, coordonnées, normales par coin"""
    import pickle
    P = pickle.load(open(tra('jeu.pkl'), 'rb')); M, qui = [], []
    for i, p in enumerate(P):
        p['uv'] = np.zeros((len(p['t']), 3, 2)); p['coins'] = coins(p['v'], p['t'], p['dur']); m2 = np.zeros(len(p['t']), int); nm = 0; av = len(np.unique(p['m'])); ecart = []
        for m in np.unique(p['m']):
            k = np.flatnonzero(p['m'] == m)
            for g, u in aplatir(p['plat'], p['t'][k]):
                j = k[g]; m2[j] = nm; nm += 1; M.append((u.reshape(-1, 2) * p['dens'], np.arange(3 * len(j)).reshape(-1, 3))); qui.append((i, j)); x = p['plat'][p['t'][j]]; a3 = np.maximum(np.linalg.norm(np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0]), axis=1) / 2, 1e-14); ecart.append(np.c_[aire2(u.reshape(-1, 2), np.arange(3 * len(j)).reshape(-1, 3)) / a3, a3])
        p['m'] = m2; x = np.concatenate(ecart); dire('  %-10s %2d morceaux (%d), aires à %.0f %% près, %d triangles retournés' % (p['nom'], nm, av, 100 * math.sqrt(((np.clip(x[:, 0], 0, 5) - 1) ** 2 * x[:, 1]).sum() / x[:, 1].sum()), (x[:, 0] <= 0).sum()))
    t0 = time.time(); e, pl, plein = ranger(M); dire('  %d morceaux rangés, %.1f mm par point, %.0f %% du carré, %.0f s' % (len(M), 1000 / (e * TAILLE / 512), 100 * plein, time.time() - t0))
    for (u, T), (a, d), (i, k) in zip(M, pl, qui): P[i]['uv'][k] = ((u @ np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]]) * e + d) / 512)[T]
    pickle.dump(dict(P=P, echelle=e / 512), open(tra('atlas.pkl'), 'wb'))


PORTEE = dict(veste=(0.030, 0.030), pantalon=(0.030, 0.030), cou=(0.006, 0.006), col=(0.005, 0.005), sac=(0.010, 0.010), gantD=(0.007, 0.007), botteD=(0.012, 0.010), bouclesD=(0.006, 0.008), coque=(0.010, 0.014), casquette=(0.006, 0.005), ecran=(0.004, 0.004), matelasD=(0.006, 0.006), matelasG=(0.006, 0.006))


def cadre(P0, P1, P2, u0, u1, u2, N):
    """repère tangent du rendu (celui que three.js tire des dérivées) : T suit u, B suit v ; un point par ligne"""
    q0, q1 = P1 - P0, P2 - P0; s0, s1 = u1 - u0, u2 - u0; a, b = np.cross(q1, N), np.cross(N, q0); T = a * s0[:, :1] + b * s1[:, :1]; B = a * s0[:, 1:] + b * s1[:, 1:]; d = 1 / np.sqrt(np.maximum(np.maximum((T * T).sum(1), (B * B).sum(1)), 1e-30))[:, None]; return T * d, B * d


def etape_cuire(ech=None):
    """projette les pièces fines sur le modèle de jeu : normale, coordonnées de peinture, pièce, occlusion → travail/cuisson.npz"""
    import pickle
    from scipy.spatial import cKDTree
    ech = ech or int(os.environ.get('RAYONS', 40)); D = pieces_fines(); P = pickle.load(open(tra('atlas.pkl'), 'rb'))['P']; n = TAILLE * 2; noms = sorted(D); uv = np.concatenate([p['uv'] for p in P]).reshape(-1, 2) * n; T = np.arange(len(uv)).reshape(-1, 3); qui = np.concatenate([np.full(len(p['t']), i) for i, p in enumerate(P)]); t0 = time.time(); q, B = tramer(uv, T, (n, n)); ys, xs = np.nonzero(q >= 0); ti = q[ys, xs]; ba = B[ys, xs]; ba = np.clip(ba, 0, 1); ba /= ba.sum(1)[:, None]; dire('  %d points, %.0f s' % (len(ti), time.time() - t0))
    co = np.concatenate([p['v'][p['t']] for p in P]); no = np.concatenate([p['coins'] for p in P]); m = len(ti); pos = np.einsum('nk,nkc->nc', ba, co[ti]).astype(np.float32); nb = np.einsum('nk,nkc->nc', ba, no[ti]); nb /= np.maximum(np.linalg.norm(nb, axis=1), 1e-9)[:, None]; hp, hn, hl, hq, vide = pos.copy(), np.zeros((m, 3), np.float32), np.zeros((m, 3), np.float32), np.zeros(m, np.uint8), np.zeros(m, bool); hs, hb = np.zeros((m, 3), np.int32), np.zeros((m, 3), np.float32); rang = dict(zip(noms, np.cumsum([0] + [len(D[s]['v']) for s in noms]))); lo = np.concatenate([p['l'][p['t']] for p in P])
    for i, p in enumerate(P):
        k = np.flatnonzero(qui[ti] == i); V, F, L, N, Q, a = [], [], [], [], [], 0
        for s in p['src']: v = D[s]['v'].astype(float); V.append(v); F.append(D[s]['f'] + a); L.append(D[s]['l']); N.append(normales(v, D[s]['f'])); Q.append(np.full(len(D[s]['f']), noms.index(s))); a += len(v)
        V, F, L, N, Q = (np.concatenate(x) for x in (V, F, L, N, Q)); R = Rayons(V, F); ex, de = PORTEE.get(p['nom'], (0.006, 0.006)); x, nn = pos[k], nb[k].astype(np.float32); t1, q1, w1 = R.tirer(x + nn * 1e-5, nn, ex, -1); t2, q2, w2 = R.tirer(x + nn * 1e-5, -nn, de, 1); g = (q1 >= 0) & ((q2 < 0) | (t1 < t2))
        if len(p['src']) > 1: _, q2, w2 = R.tirer(x + nn * ex, -nn, ex + de, 1); g = (q1 >= 0) & (q2 < 0)                                                     # des pièces posées dessus (corde, vis) : la plus haute l’emporte
        f = np.where(g, q1, q2); w = np.where(g[:, None], w1, w2); rate = f < 0
        if rate.any(): _, j = cKDTree(V[F].mean(1)).query(x[rate], k=1, workers=FILS); f[rate] = j; w[rate] = 1 / 3
        b3 = np.c_[1 - w.sum(1), w][:, :, None]; hp[k] = (V[F[f]] * b3).sum(1); hn[k] = (N[F[f]] * b3).sum(1); hl[k] = (L[F[f]] * b3).sum(1); hq[k] = Q[f]; hs[k] = np.concatenate([np.arange(len(D[s]['v'])) + rang[s] for s in p['src']])[F[f]]; hb[k] = b3[:, :, 0]
        if p['nom'] == 'casquette': j = k[rate]; vide[j] = True; hp[j], hn[j], hl[j] = pos[j], nb[j], np.einsum('nk,nkc->nc', ba[j], lo[ti[j]])          # les passages d’air : du vide
        dire('  %-10s %8d points, %.2f %% sans vis-à-vis' % (p['nom'], len(k), 100 * rate.mean()))
    hn /= np.maximum(np.linalg.norm(hn, axis=1), 1e-9)[:, None]
    # occlusion : tout le pilote, un point sur quatre
    V, F, a = [], [], 0
    for s in noms: V.append(D[s]['v']); F.append(D[s]['f'] + a); a += len(D[s]['v'])
    R = Rayons(np.concatenate(V), np.concatenate(F)); k = np.flatnonzero((ys % 2 == 0) & (xs % 2 == 0)); t0 = time.time(); oc = np.zeros(len(k), np.float32)
    for j in range(0, len(k), 60000): c = k[j:j + 60000]; oc[j:j + 60000] = R.ciel(hp[c] + hn[c] * 4e-4, hn[c], ech, 0.40)
    # un pli fermé quand le pilote est assis (l’aine, le bas de la veste) s’ouvre debout : l’étoffe y reçoit une part de la lumière qu’elle a debout, sinon il resterait noir
    S = json.load(open(tra('reference.json')))['S']; pr = S['prises']; M = matrices(S, poser(S, {'assise': [0, 0, 0], 'mains': {c: pr['main' + c] for c in 'GD'}, 'pieds': {c: pr['pied' + c] for c in 'GD'}, **posture(0, 0, 1)})); V = []
    for s in noms: w = D[s]['w']; i4 = np.argsort(-w, 1)[:, :4]; w4 = np.take_along_axis(w, i4, 1); V.append(vers_atelier(deformer(vers_jeu(D[s]['v'].astype(float)), None, i4, w4 / w4.sum(1)[:, None], M)))
    V = np.concatenate(V); F = np.concatenate(F); N = normales(V, F); R = Rayons(V, F); g = np.flatnonzero(np.isin(qui[ti[k]], [i for i, p in enumerate(P) if p['nom'] in ('veste', 'pantalon')]))
    for j in range(0, len(g), 60000): c = g[j:j + 60000]; b, i = hb[k[c]][:, :, None], hs[k[c]]; n_ = (N[i] * b).sum(1); n_ /= np.maximum(np.linalg.norm(n_, axis=1), 1e-9)[:, None]; oc[c] += 0.6 * np.maximum(R.ciel((V[i] * b).sum(1) + n_ * 4e-4, n_, ech, 0.40) - oc[c], 0)
    dire('  occlusion : %d points, %.0f s' % (len(k), time.time() - t0)); np.savez(tra('cuisson.npz'), ys=ys.astype(np.int16), xs=xs.astype(np.int16), ti=ti.astype(np.int32), ba=ba.astype(np.float32), hp=hp, hn=hn, hl=hl, hq=hq, nb=nb.astype(np.float32), ko=k, oc=oc, vide=vide, noms=np.array(noms))


# ============================================================================================================ 12. peinture
def bruit(p, f, g=0):
    """bruit de valeur lissé, 0..1 ; p en mètres, f en tours par mètre"""
    q = np.asarray(p, np.float32) * np.float32(f) + np.float32(g * 17.31 + 1000); i = np.floor(q).astype(np.int64); u = q - i; u = u * u * (3 - 2 * u); r = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                h = ((i[:, 0] + a) * 374761393 + (i[:, 1] + b) * 668265263 + (i[:, 2] + c) * 1440662683 + g * 1274126177) & 0xffffffff; h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff; h = h ^ (h >> 16); r = r + (h.astype(np.float32) / 4294967296.0) * (u[:, 0] if a else 1 - u[:, 0]) * (u[:, 1] if b else 1 - u[:, 1]) * (u[:, 2] if c else 1 - u[:, 2])
    return r


def fbm(p, f, o=4, g=0): return sum((0.5 ** j) * bruit(p, f * 2.03 ** j, g + 7 * j) for j in range(o)) / sum(0.5 ** j for j in range(o))
def teinte(r, g, b): return np.array([r, g, b], np.float32) / 255
def trait(d, l, flou=0.0008): return pentes(np.abs(d), l / 2 + flou, l / 2 - flou * 0.5)                     # 1 sur la ligne d = 0, de largeur l
def dans(d, flou=0.0008): return pentes(d, -flou, flou)                                                      # 1 où d > 0


class Peau:
    """un morceau de peau à peindre : l, p, n (coordonnées propres, position, normale), l0 (coordonnées sur le maillage de jeu), q (pièce fine), z (couleur choisie), oc (ciel vu), cv (convexité) ;
    on y remplit col, rug, h (relief ajouté, mètres), sale (goût pour la poussière), plat (1 : oublier la normale cuite)"""
    def __init__(self, **k): self.__dict__.update(k); self.m = len(self.l); self.col = np.zeros((self.m, 3), np.float32); self.rug = np.full(self.m, 0.9, np.float32); self.h = np.zeros(self.m, np.float32); self.sale = np.ones(self.m, np.float32); self.plat = np.zeros(self.m, np.float32)
    def mettre(self, k, coul=None, rug=None, h=None, sale=None, plat=None):
        """k : part 0..1 par point"""
        k = np.asarray(k, np.float32)
        if coul is not None: self.col += k[:, None] * (np.asarray(coul, np.float32) - self.col)
        if rug is not None: self.rug += k * (rug - self.rug)
        if h is not None: self.h += k * h
        if sale is not None: self.sale += k * (sale - self.sale)
        if plat is not None: self.plat += k * (plat - self.plat)
    def couture(self, d, bord_=0.0035, creux=0.0011, ombre=0.45):
        """deux panneaux assemblés : un sillon sur la ligne d = 0, l’étoffe qui remonte de chaque côté, une piqûre"""
        self.h += -creux * trait(d, 0.0022, 0.0012) + 0.00055 * trait(np.abs(d) - bord_, 0.0040, 0.0020); self.col *= (1 - ombre * trait(d, 0.0020, 0.0011))[:, None]; f = trait(np.abs(d) - 0.0055, 0.0011, 0.0009) * (0.55 + 0.45 * np.sin(self.l.sum(1) * 2 * np.pi / 0.0062)); self.col += (0.10 * f)[:, None]


NOIR, ANTHRA, GRIS, CLAIR = teinte(31, 32, 34), teinte(50, 52, 55), teinte(92, 94, 96), teinte(207, 206, 202)


def etoffe_grain(P, k=0.06, g=0): t = fbm(P.l, 240, 2, g); P.col *= (1 + k * (t - 0.5) * 2 + 0.05 * (fbm(P.l, 9, 3, g + 3) - 0.5) * 2)[:, None]; P.h += 0.00022 * (t - 0.5)


def peindre_veste(P):
    l = P.l; q = droite(l); s, _ = sur_bras(l); a = part_bras(l); t1, _ = angle_membre(q, ARTIC['epaule'], ARTIC['coude'], (0.91, 0, 0.41)); t2, _ = angle_membre(q, ARTIC['coude'], ARTIC['poignet'], (0.91, 0, 0.41)); k = rampe(L_BRAS[0] - 0.05, L_BRAS[0] + 0.05, s); t = t1 * (1 - k) + t2 * k; val = livree_veste(l); av = l[:, 1] > 0.012; br = a > 0.5; to = ~br
    P.col[:] = ANTHRA; P.rug[:] = 0.90; P.mettre(P.z, CLAIR, 0.86)
    # panneaux : flancs et dessous de bras extensibles, avant-bras renforcé, coudières
    fl = np.where(br, (np.abs(t + 0.22) - 2.35) * 0.055, np.where(q[:, 2] < 1.32, 0.040 - np.abs(q[:, 1] + 0.002), -0.03)); k = dans(fl) * (1 - P.z); P.mettre(k, NOIR, 0.93); P.h += k * 0.0006 * np.sin(2 * np.pi * np.where(br, s, l[:, 2]) / 0.013)
    ab = np.where(br, np.minimum(s - 0.335, 0.050 * (1.05 - np.abs(t2 + 0.35))), -0.05); ab = np.minimum(ab, L_BRAS[1] - 0.046 - s); k = dans(ab) * (1 - P.z); P.mettre(k, teinte(63, 65, 68), 0.84)
    co = np.where(br, 1 - np.sqrt(((s - L_BRAS[0] - 0.004) / 0.078) ** 2 + ((t + 1.02) / 0.78) ** 2), -1) * 0.055; k = dans(co) * (1 - P.z); P.mettre(k, teinte(38, 39, 41), 0.72, 0.0012); P.h += k * dans(co - 0.007, 0.003) * 0.0013 * np.sqrt(np.abs(np.sin(np.pi * (s - L_BRAS[0]) / 0.0205)))
    P.couture(np.where(P.z > 0, 9, fl)); P.couture(np.where(P.z > 0, 9, np.where(co > -0.004, 9, ab))); P.couture(np.where(P.z > 0, 9, co)); P.couture(val, ombre=0.75, creux=0.0014)
    # empiècements du dos et du devant, emmanchure
    P.couture(np.where(to & ~av, l[:, 2] - 1.085 + 0.22 * np.abs(l[:, 0]), 9)); P.couture(np.where(q[:, 2] > 1.17, (a - 0.5) * 0.045, 9))
    # fermeture sous rabat, poches de poitrine
    x = np.where(av & to, l[:, 0], 9); P.mettre(trait(x, 0.019, 0.001), teinte(37, 38, 40), 0.8, 0.0012); P.couture(np.abs(x) - 0.0125, ombre=0.3); P.mettre(trait(x, 0.0034, 0.0006), teinte(18, 18, 19), 0.5, -0.0016)
    d = (q[:, 2] - 1.268) - 0.42 * (q[:, 0] - 0.095); u = np.where(av & to, np.abs(q[:, 0] - 0.095) - 0.036, 1); k = trait(d, 0.0050) * dans(-u); P.mettre(k, teinte(17, 17, 18), 0.55, -0.0010); P.couture(np.where(u < 0.004, np.abs(d) - 0.0065, 9), ombre=0.25)
    # passepoil réfléchissant sous l’empiècement, grande poche au bas du dos, pattes de réglage aux hanches
    P.mettre(trait(val + 0.0052, 0.0036, 0.0009), teinte(158, 160, 161), 0.45, 0.0008); do = to & ~av; r = rect_rond(l[:, 0], l[:, 2] - 0.972, 0.122, 0.056, 0.020); po = np.where(do, r, 9); P.mettre(dans(-po), teinte(58, 60, 63), 0.86, 0.0012); P.couture(np.where(np.abs(po) < 0.02, po + 0.002, 9), ombre=0.55); u = l[:, 2] - 1.001 - 0.006 * np.cos(l[:, 0] * 22); k = np.where(po < -0.004, 1.0, 0.0); P.mettre(k * trait(u + 0.0035, 0.0060, 0.0012), teinte(20, 20, 21), 0.6, -0.0012); P.h += k * 0.0010 * dans(u, 0.0010)
    pt = np.where(to, rect_rond(np.abs(l[:, 1] + 0.012), l[:, 2] - 0.945, 0.040, 0.0125, 0.004), 9); pt = np.where(np.abs(l[:, 0]) > 0.13, pt, 9); P.mettre(dans(-pt), teinte(31, 32, 33), 0.8, 0.0016); P.mettre(dans(-np.maximum(pt, np.abs(l[:, 1] + 0.030) - 0.007)), teinte(66, 67, 69), 0.45, 0.0012)
    # poignets et ourlet
    k = dans(s - L_BRAS[1] + 0.046) * br; P.mettre(k, NOIR, 0.94); P.h += k * 0.0006 * np.sin(t2 * 19); P.couture(np.where(br, s - L_BRAS[1] + 0.046, 9)); pa = np.where(br, np.minimum(0.013 - np.abs(s - L_BRAS[1] + 0.026), 0.045 * (0.75 - np.abs(t2 - 0.1))), -1); P.mettre(dans(pa), teinte(64, 65, 67), 0.8, 0.0014)
    o = l[:, 2] + 0.12 * l[:, 1] - OURLET_FINI; P.couture(np.where(to, o - 0.028, 9), ombre=0.35); P.mettre(dans(0.028 - o) * to, ANTHRA * 0.80, 0.9)
    etoffe_grain(P); P.sale *= 0.50 + 0.35 * rampe(1.15, 0.85, l[:, 2]) + 0.30 * br * rampe(0.25, 0.45, s)


def peindre_pantalon(P):
    l = P.l; q = droite(l); s, _ = sur_jambe(l); t, _ = angle_membre(q, ARTIC['hanche'], ARTIC['genou'], (1, 0, 0.1)); t2, _ = angle_membre(q, ARTIC['genou'], ARTIC['cheville'], (1, 0, 0.1)); k = rampe(L_JAMBE[0] - 0.05, L_JAMBE[0] + 0.05, s); t = t * (1 - k) + t2 * k; G = L_JAMBE[0]; val = livree_pantalon(l)
    P.col[:] = teinte(47, 48, 51); P.rug[:] = 0.90; P.mettre(P.z, CLAIR, 0.86)
    # genou renforcé, soufflet extensible au-dessus, cuir à l’intérieur du mollet
    ge = np.minimum(0.085 - np.abs(s - G - 0.012), 0.070 * (0.95 - np.abs(t - 1.45))); so = np.minimum(np.minimum(G - 0.076 - s, s - G + 0.150), 0.075 * (1.15 - np.abs(t - 1.45))); cu = np.minimum(s - G + 0.06, 0.062 * (0.95 - np.abs(np.abs(t) - np.pi + 0.15)))
    k = dans(cu) * (1 - P.z); P.mettre(k, teinte(43, 38, 34), 0.70); P.couture(np.where(P.z > 0, 9, cu))
    k = dans(so) * (1 - P.z); P.mettre(k, NOIR, 0.92); P.h += k * 0.0016 * np.sin(2 * np.pi * s / 0.0125); P.couture(np.where(P.z > 0, 9, so))
    k = dans(ge) * (1 - P.z); P.mettre(k, teinte(60, 62, 64), 0.80, 0.0010); g = np.abs(np.abs(t - 1.45) - 0.42) * 0.070; P.h += -0.0012 * k * trait(g, 0.0024); P.h += k * dans(0.030 - np.abs(t - 1.45) * 0.07) * 0.0006 * np.sin(2 * np.pi * (s + 0.05 * np.abs(t - 1.45)) / 0.011); P.couture(np.where(P.z > 0, 9, ge)); P.couture(val, ombre=0.75, creux=0.0014)
    # poche de cuisse, coutures d’entrejambe et de côté
    d = 0.06 * (t - 0.95) - 0.20 * (s - 0.17); u = np.abs(s - 0.17) - 0.060; P.mettre(trait(d, 0.0055) * dans(-u), teinte(17, 17, 18), 0.5, -0.0011); P.couture(np.where(u < 0.004, np.abs(d) - 0.0065, 9), ombre=0.25); P.couture(np.where(s < G - 0.05, (np.abs(t) - np.pi + 0.35) * 0.05, 9), ombre=0.3)
    etoffe_grain(P, g=5); P.sale *= 0.62 + 0.70 * rampe(0.20, 0.62, s)


def peindre_coque(P):
    x, y, z = P.l.T; ax = np.abs(x); val = livree_coque(P.l); vis = P.q == 'vis'; bas_ = courbe(y, (-0.20, -0.052), (-0.13, -0.052), (-0.05, -0.050), (0.04, -0.058), (0.10, -0.074), (0.16, -0.090), (0.22, -0.100))
    P.col[:] = teinte(219, 217, 211); P.rug[:] = 0.30; P.mettre(P.z, teinte(214, 213, 209), 0.30)
    # le bas et la mentonnière en gris sombre, un liseré ; la bande de couleur entre deux filets
    b = bas_ - z; P.mettre(dans(b), teinte(47, 49, 52), 0.42); P.mettre(trait(b + 0.0070, 0.0034, 0.0006), teinte(47, 49, 52), 0.35); d = np.where(P.z > 0, 9, -val); P.mettre(trait(d - 0.0062, 0.0040, 0.0006), teinte(47, 49, 52), 0.32); P.mettre(trait(val, 0.0022, 0.0006), teinte(47, 49, 52), 0.35)
    # joint de caoutchouc autour du regard, intérieur sombre, vis
    b = cas_baie(x, y, z); k = dans(0.0056 - b) * (y > 0.0); P.mettre(k, teinte(27, 27, 28), 0.74); P.h += 0.0007 * k * trait(b - 0.0028, 0.0044, 0.0014); de = -(P.n0 * P.l).sum(1) / np.maximum(np.linalg.norm(P.l, axis=1), 1e-6); P.mettre(pentes(de, 0.10, 0.35), teinte(25, 25, 26), 0.92); P.mettre(vis, teinte(118, 118, 117), 0.35)
    # laque : poussière fine, rayures, petits éclats
    r = fbm(P.l * [1, 1, 3], 30, 4, 11); P.rug += 0.10 * (r - 0.35); ec = pentes(bruit(P.l, 210, 21), 0.955, 0.985) * pentes(fbm(P.l, 9, 2, 22), 0.50, 0.62); P.mettre(ec * 0.75, teinte(120, 118, 114), 0.7); P.col *= (1 + 0.035 * (fbm(P.l, 14, 3, 12) - 0.5) * 2)[:, None]; P.sale *= 0.42
    # prises d’air : un fond noir mat, et la grille à lamelles de la mentonnière
    f = cas_fentes(x, y, z); P.mettre(dans(-f, 0.0004), teinte(16, 16, 17), 0.93, sale=0.1); x0, y0, z0 = P.l0.T; f = cas_fentes(x0, y0, z0); P.mettre(dans(-f - 0.0012, 0.0006), teinte(15, 15, 16), 0.93, sale=0.1, plat=1); g = np.where(y0 > 0.09, rect_rond(np.abs(x0), z0 + 0.103, 0.026, 0.0165, 0.006), 1.0); a = np.sin(2 * np.pi * (z0 + 0.103) / 0.0074); k = dans(-g - 0.0016, 0.0006) * np.maximum(pentes(a, -0.25, 0.25), trait(np.abs(x0) - 0.0095, 0.0030, 0.0008)); P.mettre(k, teinte(52, 53, 55), 0.55, 0.0011, 0.5)


def peindre_casquette(P):
    x, y, z = P.l.T; val = livree_casquette(P.l); P.col[:] = teinte(44, 45, 48); P.rug[:] = 0.46; P.mettre(P.z, teinte(212, 211, 207), 0.36); P.mettre(trait(val, 0.0024, 0.0006), teinte(36, 37, 39), 0.4); d = np.where(P.z > 0, 9, -val); P.mettre(trait(d - 0.0060, 0.0030, 0.0006), teinte(150, 151, 151), 0.4)
    des = pentes(-P.n0[:, 2], 0.25, 0.6); P.mettre(des, teinte(34, 35, 37), 0.62); P.mettre(P.vide, teinte(13, 13, 14), 0.95, sale=0.1, plat=1); P.mettre(P.q == 'vis', teinte(118, 118, 117), 0.35); P.col *= (1 + 0.05 * (fbm(P.l, 20, 3, 13) - 0.5) * 2)[:, None]; P.sale *= 0.55
    u = pentes(P.cv, 0.10, 0.35); P.mettre(u * 0.35 * pentes(fbm(P.l, 60, 3, 14), 0.40, 0.65), teinte(130, 129, 126), 0.6)


def peindre_sangle(P): x, y, z = P.l.T; d = z - sangle_z(y); P.col[:] = teinte(42, 43, 45); P.rug[:] = 0.88; P.mettre(np.maximum(trait(np.abs(d) - 0.0125, 0.0034, 0.0006), trait(d, 0.0016, 0.0006)), teinte(152, 153, 152), 0.85); P.h += 0.00035 * np.sin(2 * np.pi * d / 0.0044); P.mettre(P.h * 0 + (P.oc < 0.12) * 0.5, NOIR); etoffe_grain(P, 0.08, 31); P.sale *= 0.9
def peindre_masque(P): P.col[:] = teinte(35, 36, 38); P.rug[:] = 0.52; P.mettre(pentes(P.cv, 0.06, 0.22) * 0.30, teinte(92, 92, 92)); P.sale *= 0.6
def peindre_ecran(P): z = P.l[:, 2]; k = pentes(z, -0.034, 0.030)[:, None]; P.col[:] = teinte(88, 100, 124) * (1 - k) + teinte(150, 116, 78) * k; P.rug[:] = 0.13; P.sale *= 0.25      # fumé, traité miroir : du bleu au bronze
def peindre_doublure(P): P.col[:] = teinte(33, 33, 35); P.rug[:] = 0.95; etoffe_grain(P, 0.10, 51); P.sale *= 0.2
def peindre_dessous(P): P.col[:] = teinte(15, 15, 16); P.rug[:] = 1; P.sale *= 0; P.plat[:] = 1
def peindre_cou(P): P.col[:] = teinte(66, 67, 69); P.rug[:] = 0.94; P.mettre(0.5 * pentes(np.sin(P.l[:, 1] * 2 * np.pi / 0.021 + P.l[:, 0]), 0.55, 0.85), teinte(98, 99, 100)); etoffe_grain(P, 0.08, 61); P.sale *= 0.6
def peindre_col(P): P.col[:] = teinte(41, 42, 45); P.rug[:] = 0.88; P.couture(P.l[:, 2] - 0.0275, ombre=0.3); P.mettre((P.l[:, 2] < 0.001) * 0.5, NOIR); x = np.where(P.l[:, 1] > 0, P.l[:, 0], 9); P.mettre(trait(x, 0.004), teinte(18, 18, 19), 0.5); etoffe_grain(P, 0.06, 71); P.sale *= 0.7


def peindre_gant(P):
    X, Y, Z = P.l.T; do = pentes(P.nl[:, 2], 0.05, 0.45); P.col[:] = teinte(38, 39, 41); P.rug[:] = 0.84; pa = pentes(-P.nl[:, 2], 0.10, 0.45) * (Y > 0.01); P.mettre(pa, teinte(60, 55, 50), 0.72); P.mettre(P.z, CLAIR, 0.8); P.couture(np.where(do > 0.5, livree_gant(P.l), 9), ombre=0.6)
    k0 = np.minimum.reduce([rect_rond(X - cx, Y - cy, 0.0086, 0.0145, 0.005) for cx, cy in ((-0.0165, 0.090), (0.0045, 0.092), (0.0225, 0.087), (0.0385, 0.078))]); P.mettre(dans(-k0) * do * (1 - P.z), teinte(66, 68, 71), 0.48); m = np.abs(Y + 0.006) - 0.0165; k = dans(-m); P.mettre(k, teinte(47, 48, 51), 0.85); P.mettre(k * do * dans(0.017 - np.abs(X - 0.006)), teinte(78, 79, 81), 0.7)
    P.h += dans(-0.018 - Y) * 0.0005 * np.sin(2 * np.pi * Y / 0.006); P.mettre(pentes(P.cv, 0.10, 0.40) * 0.25, teinte(96, 94, 90)); etoffe_grain(P, 0.08, 81); P.sale *= 0.8


def peindre_botte(P):
    x, y, z = P.l.T.astype(np.float64); B = Botte(); d, h, s, L = bt_plaques(B, x, y, z); P.col[:] = teinte(43, 44, 46); P.rug[:] = 0.70; hors = d
    for n, c, r in (('tibia', teinte(104, 105, 105), 0.60), ('mollet', teinte(98, 99, 98), 0.60), ('talon', teinte(74, 75, 76), 0.60), ('pointe', teinte(74, 75, 76), 0.60), ('pivot', teinte(80, 81, 82), 0.50), ('pivotI', teinte(74, 75, 76), 0.55)): m, e = L[n]; P.mettre(dans(-m, 0.0005) * (hors > e * 0.12), c, r)
    fi = np.arctan2(z - 0.082, y + 0.004); r = longueur(z - 0.082, y + 0.004); zone = pentes(np.abs(fi - 0.72), 0.62, 0.40) * pentes(r, 0.046, 0.060) * pentes(r, 0.110, 0.078) * pentes(np.abs(x), 0.052, 0.034); P.mettre(zone * (hors < 0.004), teinte(34, 35, 36), 0.75)
    for hs, pe in SANGLES: c = h - hs - pe * (s - 0.02); P.mettre(dans(0.0098 - np.abs(c), 0.0004) * dans(0.080 - np.abs(s - 0.030)) * (hors > 0.0056) * (B.tige(x, y, z)[2] < 0.074), teinte(31, 32, 33), 0.62)
    yb = y - 0.074 - 0.55 * (z - 0.100); P.mettre(dans(0.0108 - np.abs(yb), 0.0004) * (hors > 0.0035) * (z > 0.036) * (h < 0.04), teinte(31, 32, 33), 0.62)
    gu = h - HAUT_BOTTE + 0.030; P.mettre(dans(gu), teinte(38, 39, 41), 0.85); se = 0.0185 + 0.012 * pentes(y, 0.010, -0.012) + 0.010 * pentes(y, 0.185, 0.222) - z; P.mettre(dans(se), teinte(58, 55, 51), 0.88); P.mettre((d < -0.003) * 1.0, NOIR, 0.95)
    u = pentes(P.cv, 0.08, 0.35); P.mettre(u * 0.40 * pentes(fbm(P.l, 55, 3, 91), 0.35, 0.65), teinte(150, 147, 141), 0.7); P.col *= (1 + 0.07 * (fbm(P.l, 25, 3, 92) - 0.5) * 2)[:, None]; P.sale *= 0.65 + 1.15 * pentes(z, 0.17, 0.02)


def peindre_boucles(P): P.col[:] = teinte(128, 129, 131); P.rug[:] = 0.44; P.mettre(pentes(P.oc, 0.40, 0.15) * 0.6, teinte(70, 70, 70), 0.6); P.sale *= 0.7


def peindre_sac(P):
    x, u, n = P.l.T.astype(np.float64); H = sac_dessus(x, u); p = sac_plan(x, u); corde = P.q == 'corde'; P.col[:] = teinte(45, 47, 50); P.rug[:] = 0.88; av = n > 0.40 * H
    g = np.maximum(trait((x + 0.0) % 0.0085 - 0.00425, 0.0010, 0.0007), trait(u % 0.0085 - 0.00425, 0.0010, 0.0007)); P.h += 0.00022 * g; P.col *= (1 + 0.10 * g)[:, None]                                              # toile à carreaux
    k = rect_rond(x, u + 0.028, 0.080 + 0.03 * np.clip(-u, 0, 0.1) * 0.6, 0.058, 0.022); P.mettre(dans(-k) * av, teinte(63, 65, 68), 0.86); P.couture(np.where(av, k + 0.004, 9), ombre=0.3); zf = u - 0.016 - 0.10 * x * x / 0.08; P.mettre(trait(zf, 0.0052) * dans(0.070 - np.abs(x)) * av, teinte(18, 18, 19), 0.5)
    P.mettre(trait(u + 0.058, 0.0125, 0.0006) * dans(0.068 - np.abs(x)) * av, teinte(186, 188, 189), 0.42); arche = pentes(u, -0.02, 0.01); za = n - 0.62 * H; P.mettre(arche * trait(za, 0.0060) * (~av | (p > -0.02)), teinte(19, 19, 20), 0.5); pp = longueur(p + 0.0135, np.minimum(n - H, 0.02)); P.mettre(pentes(pp, 0.0050, 0.0030) * (n > 0.5 * H), teinte(104, 106, 108), 0.7)
    for us in (0.060, -0.070): P.mettre(dans(0.0100 - np.abs(u - us + 0.10 * (np.abs(x) - 0.08)), 0.0005) * (np.abs(x) > 0.055), teinte(33, 34, 35), 0.8)
    P.mettre(corde, teinte(158, 158, 153), 0.8); P.mettre(dans(0.006 - n), teinte(34, 35, 37), 0.93); etoffe_grain(P, 0.06, 101); P.sale *= 0.75


def peindre_matelas(P): a, b, c = P.l.T; P.col[:] = teinte(38, 39, 41); P.rug[:] = 0.92; t = np.abs(b) - 0.0245; P.mettre(dans(t), teinte(70, 71, 73), 0.85); P.couture(t, ombre=0.3); P.h += dans(-t - 0.002) * 0.0004 * np.sin(2 * np.pi * a / 0.0065) * np.sin(2 * np.pi * b / 0.0065); P.mettre(trait(b, 0.020, 0.0006) * dans(-t), teinte(30, 31, 32), 0.8); etoffe_grain(P, 0.06, 111); P.sale *= 0.6
def peindre_sanglon(P): P.col[:] = teinte(33, 34, 35); P.rug[:] = 0.82; P.h += 0.0004 * np.sin(2 * np.pi * P.l[:, 1] / 0.0048); P.col *= (1 + 0.10 * np.sin(2 * np.pi * P.l[:, 0] / 0.0042))[:, None]; P.sale *= 0.8
def peindre_poitrine(P): peindre_sanglon(P); a = P.l[:, 0]; k = dans(P.l[:, 2] - 0.0034); P.mettre(k, teinte(47, 48, 50), 0.38); P.mettre(k * trait(a - np.median(a), 0.003), teinte(20, 20, 20))
def peindre_tuyau(P): a = P.l[:, 0]; P.col[:] = teinte(36, 40, 47); P.rug[:] = 0.34; P.mettre(dans(a - a.max() * 0.93), teinte(120, 121, 120), 0.45); P.sale *= 0.5


PEINTRES = dict(dessous=peindre_dessous, veste=peindre_veste, pantalon=peindre_pantalon, coque=peindre_coque, casquette=peindre_casquette, sangle=peindre_sangle, masque=peindre_masque, ecran=peindre_ecran, doublure=peindre_doublure, cou=peindre_cou, col=peindre_col, gantD=peindre_gant, botteD=peindre_botte, bouclesD=peindre_boucles, sac=peindre_sac, matelasD=peindre_matelas, matelasG=peindre_matelas, sanglonD=peindre_sanglon, sanglonG=peindre_sanglon, poitrine=peindre_poitrine, tuyau=peindre_tuyau)
SALETE = teinte(146, 128, 104)                                        # terre sèche, claire


def combler(im, plein):
    """remplit le vide entre les morceaux avec les couleurs voisines (pyramide), pour que rien ne bave et que l’image se compresse bien"""
    a, w = [im * plein[:, :, None]], [plein.astype(np.float32)]
    while min(a[-1].shape[:2]) > 1:
        x, y = a[-1], w[-1]; h, l = (x.shape[0] + 1) // 2, (x.shape[1] + 1) // 2; x = np.pad(x, ((0, h * 2 - x.shape[0]), (0, l * 2 - x.shape[1]), (0, 0))); y = np.pad(y, ((0, h * 2 - y.shape[0]), (0, l * 2 - y.shape[1]))); x, y = x.reshape(h, 2, l, 2, -1).sum((1, 3)), y.reshape(h, 2, l, 2).sum((1, 3)); k = np.minimum(y, 1) / np.maximum(y, 1e-9); a.append(x * k[:, :, None]); w.append(np.minimum(y, 1))
    r = a[-1] / np.maximum(w[-1], 1e-9)[:, :, None]
    for x, y in zip(a[-2::-1], w[-2::-1]): r = np.repeat(np.repeat(r, 2, 0), 2, 1)[:x.shape[0], :x.shape[1]]; r = x + r * (1 - y)[:, :, None]
    return r


def etape_peindre():
    """couleur, normale, rugosité et occlusion → travail/cartes.npz (1 024 points de côté)"""
    import pickle
    A = pickle.load(open(tra('atlas.pkl'), 'rb')); PP = A['P']; C = np.load(tra('cuisson.npz')); ys, xs, ti = C['ys'].astype(np.int64), C['xs'].astype(np.int64), C['ti']; n = 2 * TAILLE; noms = C['noms']; qui = np.concatenate([np.full(len(p['t']), i) for i, p in enumerate(PP)]); zz = np.concatenate([p['z'] for p in PP]); mm = np.concatenate([p['m'] + 1000 * i for i, p in enumerate(PP)]); uv = np.concatenate([p['uv'] for p in PP]) * n; co = np.concatenate([p['v'][p['t']] for p in PP]); lo = np.concatenate([p['l'][p['t']] for p in PP]); m = len(ti); D = pieces_fines(); NU = np.load(tra('lignes.npz'))['nus']; ici = qui[ti]
    G = lambda x, vide=0.0: (lambda g: (g.__setitem__((ys, xs), x), g)[1])(np.full((n, n) + x.shape[1:], vide, x.dtype))
    # occlusion : un point sur quatre, étendu puis un peu adouci
    from scipy.ndimage import distance_transform_edt, uniform_filter
    k = C['ko']; o = np.full((TAILLE, TAILLE), -1, np.float32); o[ys[k] // 2, xs[k] // 2] = C['oc']; v = o < 0; i = distance_transform_edt(v, return_distances=False, return_indices=True); o = o[tuple(i)]; mo = np.full((TAILLE, TAILLE), -1); mo[ys[k] // 2, xs[k] // 2] = mm[ti[k]]; q = np.zeros_like(o); p = np.zeros_like(o)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1): g = np.roll(np.roll(mo, dy, 0), dx, 1) == mo; q += np.roll(np.roll(o, dy, 0), dx, 1) * g; p += g
    o = q / p; oc = o[ys // 2, xs // 2]
    # normale fine dans le repère du rendu
    hn, nb = C['hn'], C['nb']; mn = np.zeros((m, 3), np.float32)
    for a in range(0, m, 400000):
        s = slice(a, a + 400000); t = ti[s]; N = nb[s].astype(float); T, B = cadre(co[t, 0], co[t, 1], co[t, 2], uv[t, 0], uv[t, 1], uv[t, 2], N); d = np.einsum('ij,ij->i', T, np.cross(B, N)); d = np.where(np.abs(d) < 1e-9, 1e-9, d); h = hn[s]; mn[s] = np.stack([np.einsum('ij,ij->i', h, np.cross(B, N)) / d, np.einsum('ij,ij->i', T, np.cross(h, N)) / d, np.einsum('ij,ij->i', T, np.cross(B, h)) / d], 1)
    mn[:, 2] = np.maximum(mn[:, 2], 0.12); mn /= np.linalg.norm(mn, axis=1)[:, None]; gm = G(mm[ti].astype(np.int32), -1); lx = np.array([1 / (p['dens'] * A['echelle'] * n) for p in PP], np.float32)[ici]
    vx = lambda g, dy, dx: g[(ys + dy).clip(0, n - 1), (xs + dx).clip(0, n - 1)]
    ok = lambda dy, dx: vx(gm, dy, dx) == gm[ys, xs]
    def pencher(H):
        """ajoute aux normales la pente d’un relief peint (mètres)"""
        g = G(H); dx = np.where(ok(0, 1) & ok(0, -1), (vx(g, 0, 1) - vx(g, 0, -1)) / 2, 0) / lx; dy = np.where(ok(1, 0) & ok(-1, 0), (vx(g, 1, 0) - vx(g, -1, 0)) / 2, 0) / lx; mn[:, 0] -= np.clip(dx, -0.9, 0.9) * mn[:, 2]; mn[:, 1] -= np.clip(dy, -0.9, 0.9) * mn[:, 2]; mn[:] /= np.linalg.norm(mn, axis=1)[:, None]
    # plis trop fins pour l’étoffe simulée
    H = np.zeros(m, np.float32)
    for j, nom in enumerate(('veste', 'pantalon')): k = np.flatnonzero(ici == [p['nom'] for p in PP].index(nom)); H[k] = plis_fins(D[nom], int(NU[j]), C['hl'][k].astype(float), 13 + j, (1,))
    pencher(H); gx, gy = G(mn[:, 0]), G(mn[:, 1]); cv = np.zeros(m, np.float32)
    for r in (1, 2, 4): cv += (np.where(ok(0, r) & ok(0, -r), vx(gx, 0, r) - vx(gx, 0, -r), 0) + np.where(ok(r, 0) & ok(-r, 0), vx(gy, r, 0) - vx(gy, -r, 0), 0)) / 3
    col, rug, plat = np.zeros((m, 3), np.float32), np.zeros(m, np.float32), np.zeros(m, np.float32); H[:] = 0; Po = json.load(open(tra('reference.json')))['pose']
    for i, p in enumerate(PP):
        k = np.flatnonzero(qui[ti] == i); nom = p['nom']; nd = hn[k]; dur = LOT.get(nom) == 1 and nom != 'cou'; os_ = 'tete' if dur else 'mainD' if nom == 'gantD' else None; n0 = nd
        if os_: n0 = vers_atelier(vers_jeu(nd) @ qmat(np.array(Po['q'][RANG[os_]])))                                                                           # normale dans le repère debout
        W, ax, dos, lat = repere_main(); nl = n0 @ np.stack([lat, ax, dos]).T if nom == 'gantD' else n0
        Q = Peau(vide=C['vide'][k], l0=np.einsum('nk,nkc->nc', C['ba'][k], lo[ti[k]]).astype(np.float32), l=C['hl'][k], p=C['hp'][k], n=nd, n0=n0, nl=nl, q=noms[C['hq'][k]], z=zz[ti[k]].astype(np.float32), oc=oc[k], cv=cv[k]); PEINTRES[nom](Q); et = not dur and nom[:5] not in ('botte', 'boucl', 'tuyau')
        if et: Q.col *= (1 + np.where(Q.cv > 0, 0.16, 0.42) * np.clip(Q.cv, -0.40, 0.40))[:, None]                                                              # étoffe : un peu plus claire sur les plis, plus sombre au creux
        # poussière : creux, dessus, nappes irrégulières
        f = fbm(Q.p, 7, 4, 201); g = fbm(Q.p, 45, 3, 202); su = np.clip(Q.n[:, 2], 0, 1); cr = pentes(Q.oc, 0.75, 0.25) * 0.7 + pentes(-Q.cv, 0.02, 0.25) * 0.6; d = Q.sale * (0.09 + 0.30 * pentes(f, 0.42, 0.72) * (0.5 + 0.5 * g) + 0.10 * su + 0.22 * cr * g); d = np.clip(d, 0, 0.75) * (1 - 0.6 * Q.z); Q.col += d[:, None] * (SALETE * (0.80 + 0.35 * g[:, None]) - Q.col); Q.rug += d * (0.95 - Q.rug) * 0.9
        col[k], rug[k], H[k], plat[k] = Q.col, Q.rug, Q.h, Q.plat
    # reliefs peints : pente dans l’image
    mn *= (1 - plat)[:, None]; mn[:, 2] += plat; mn /= np.linalg.norm(mn, axis=1)[:, None]; pencher(H)
    k = pentes(oc, 0.05, 0.20)[:, None]; mn *= k; mn[:, 2:] += 1 - k; mn /= np.linalg.norm(mn, axis=1)[:, None]                       # ce que rien n’éclaire n’a pas besoin de relief : l’image se compresse mieux
    # les mêmes cartes sans réduction, pour la haute finesse
    J = combler(np.concatenate([G(np.concatenate([np.clip(col, 0, 1), np.clip(rug, 0.04, 1)[:, None], mn], 1).astype(np.float32)), np.repeat(np.repeat(o, 2, 0), 2, 1)[:, :, None]], 2), gm >= 0); J[:, :, 7] = uniform_filter(J[:, :, 7], 3); J[:, :, 4:7] /= np.maximum(np.linalg.norm(J[:, :, 4:7], axis=2), 1e-6)[:, :, None]
    u8 = lambda a: np.clip(np.round(a), 0, 255).astype(np.uint8); np.savez(tra('cartes_hd.npz'), couleur=u8(J[:, :, :3] * 255), relief=np.dstack([u8(J[:, :, 4] * 127 + 128), u8(J[:, :, 5] * 127 + 128), u8(J[:, :, 7] * 255), u8(J[:, :, 3] * 255)])); del J
    # réduction de moitié, comblement
    cle = (ys // 2) * TAILLE + xs // 2; nb_ = np.bincount(cle, minlength=TAILLE * TAILLE); moy = lambda x: np.stack([np.bincount(cle, x[:, j], TAILLE * TAILLE) for j in range(x.shape[1])], 1) / np.maximum(nb_, 1)[:, None]; E = np.concatenate([np.clip(col, 0, 1) ** 2.2, rug[:, None], mn], 1); I = moy(E).reshape(TAILLE, TAILLE, 7).astype(np.float32); plein = (nb_ >= 1).reshape(TAILLE, TAILLE); I = combler(np.concatenate([I, o[:, :, None]], 2), plein); N = I[:, :, 4:7]; N /= np.maximum(np.linalg.norm(N, axis=2), 1e-6)[:, :, None]
    np.savez(tra('cartes.npz'), couleur=np.clip(I[:, :, :3], 0, 1) ** (1 / 2.2), rug=np.clip(I[:, :, 3], 0.04, 1), nx=N[:, :, 0], ny=N[:, :, 1], occ=np.clip(I[:, :, 7], 0, 1), plein=plein); dire('  cartes peintes, %.0f %% de points utiles' % (100 * plein.mean()))


# ============================================================================================================ 13. modèle de loin, paquet
LOIN = dict(coque=220, casquette=62, masque=60, ecran=12, doublure=22, cou=16, veste=326, pantalon=190, gantD=36, botteD=60, sac=66, matelasD=8, matelasG=8)


def plus_proche(x, V, T):
    """point le plus proche sur des triangles : (numéro, coordonnées) pour chaque point de x"""
    a, b, c = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]; r = np.zeros(len(x), int); w = np.zeros((len(x), 3))
    for i, p in enumerate(x):
        ab, ac, ap = b - a, c - a, p - a; d1, d2 = (ab * ap).sum(1), (ac * ap).sum(1); bp = p - b; d3, d4 = (ab * bp).sum(1), (ac * bp).sum(1); cp = p - c; d5, d6 = (ab * cp).sum(1), (ac * cp).sum(1); va, vb, vc = d3 * d6 - d5 * d4, d5 * d2 - d1 * d6, d1 * d4 - d3 * d2; de = np.maximum(va + vb + vc, 1e-20); v, u = vb / de, vc / de; q = np.stack([1 - v - u, v, u], 1); k = (va < 0) | (vb < 0) | (vc < 0)
        for s, t, m in ((d1 / np.where(d1 - d3 == 0, 1, d1 - d3), None, 0), (d2 / np.where(d2 - d6 == 0, 1, d2 - d6), None, 1), ((d4 - d3) / np.where((d4 - d3) + (d5 - d6) == 0, 1, (d4 - d3) + (d5 - d6)), None, 2)):
            s = np.clip(s, 0, 1); e = np.zeros_like(q); e[:, 0], e[:, 1], e[:, 2] = (1 - s, s, 0 * s) if m == 0 else (1 - s, 0 * s, s) if m == 1 else (0 * s, 1 - s, s); pe = e[:, :1] * a + e[:, 1:2] * b + e[:, 2:] * c; pq = q[:, :1] * a + q[:, 1:2] * b + q[:, 2:] * c; g = k & ((((pe - p) ** 2).sum(1) < ((pq - p) ** 2).sum(1)) | (q < 0).any(1)); q[g] = e[g]
        d = ((q[:, :1] * a + q[:, 1:2] * b + q[:, 2:] * c - p) ** 2).sum(1); j = d.argmin(); r[i], w[i] = j, q[j]
    return r, w


def etape_loin():
    """modèle de loin : mêmes images, coordonnées reprises au modèle de près"""
    import pickle
    from PIL import Image, ImageDraw
    P = {p['nom']: p for p in pickle.load(open(tra('atlas.pkl'), 'rb'))['P']}; R = []; livree = Image.new('L', (TAILLE, TAILLE)); D = ImageDraw.Draw(livree)
    for p in P.values():
        for q in p['uv'][p['z'] == 1]: D.polygon([tuple(x * TAILLE) for x in q], fill=1)
    livree = np.asarray(livree); GRAINS = np.array([(i + 1 / 3, j + 1 / 3, 8 - i - j - 2 / 3) for i in range(8) for j in range(8 - i)]) / 8
    for n, c in LOIN.items():
        p = P[n]; _, u, i = np.unique(np.round(p['v'] * 5e4).astype(np.int64), axis=0, return_index=True, return_inverse=True); t = i.reshape(-1)[p['t']]; g = ~p.get('cache', np.zeros(len(t), bool)) & (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2]); v, t, x = compacter(p['v'][u], t[g], p['w'][u]); z = p['z'][g]      # sommets jumeaux soudés
        if len(t) > c: v, t, z, x = reduire(v, t, c, zone=z, att=x, muet=True, bord=2.0, angle=0.0, libre=True)
        m = np.zeros(len(t), int); uv = np.zeros((len(t), 3, 2)); nn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); nn /= np.maximum(np.linalg.norm(nn, axis=1), 1e-15)[:, None]; n0 = np.cross(p['v'][p['t'][:, 1]] - p['v'][p['t'][:, 0]], p['v'][p['t'][:, 2]] - p['v'][p['t'][:, 0]]); n0 /= np.maximum(np.linalg.norm(n0, axis=1), 1e-15)[:, None]; B = np.array([(1 / 3,) * 3, (0.7, 0.15, 0.15), (0.15, 0.7, 0.15), (0.15, 0.15, 0.7)]); vote = [{} for _ in t]
        for z_ in (0, 1):
            g = np.flatnonzero(p['z'] == z_); h = np.flatnonzero(z == z_)
            if not len(h): continue
            if not len(g): g = np.arange(len(p['t']))
            for b in B:
                x_ = np.einsum('k,nkc->nc', b, v[t[h]]); d = ((x_[:, None] - p['v'][p['t'][g]].mean(1)[None]) ** 2).sum(2) * (1 + 3 * (1 - nn[h] @ n0[g].T)); j = g[d.argmin(1)]
                for a, e in zip(h, p['m'][j]): vote[a][e] = vote[a].get(e, 0) + 1
        m = np.array([max(q, key=q.get) for q in vote])
        for e in np.unique(m): g = np.flatnonzero(p['m'] == e); h = np.flatnonzero(m == e); i, w3 = plus_proche(v[t[h]].reshape(-1, 3), p['v'], p['t'][g]); uv[h] = np.einsum('nk,nkc->nc', w3, p['uv'][g][i]).reshape(-1, 3, 2)
        g = np.clip((np.einsum('bk,tkc->tbc', GRAINS, uv) * TAILLE).astype(int), 0, TAILLE - 1); z = np.where(livree[g[..., 1], g[..., 0]].mean(1) > (0.5 if n == 'coque' else 0.15), 1, z)      # l’image décide : du gris de livrée sans teinte ferait une tache blanche
        R.append(dict(nom=n, v=v, t=t, z=z, m=m, uv=uv, w=x, coins=coins(v, t, -0.2), l=None, dens=1)); dire('  %-10s %4d triangles' % (n, len(t)))
    pickle.dump(R, open(tra('loin.pkl'), 'wb')); dire('  modèle de loin : %d triangles' % sum(len(r['t']) * (2 if r['nom'] in MIROIRS else 1) for r in R))


def octa8(n):
    n = np.asarray(n, float); n = n / np.maximum(np.abs(n).sum(-1, keepdims=True), 1e-9); p = n[..., :2].copy(); k = n[..., 2] < 0; q = (1 - np.abs(p[..., ::-1])) * np.where(p >= 0, 1, -1); p[k] = q[k]; return np.clip(np.round(p * 127 + 128), 1, 255).astype(np.int64)
def deocta8(o): p = (np.asarray(o, float) - 128) / 127; z = 1 - np.abs(p).sum(-1); k = np.maximum(-z, 0)[..., None]; q = p - np.sign(np.where(p == 0, 1, p)) * k; n = np.concatenate([q, z[..., None]], -1); return n / np.linalg.norm(n, axis=-1, keepdims=True)


def ecrire_paquet(f, meta, sections):
    """format GGP1 (docs/JEU-QUAD.md § 6.5) : en-tête JSON, puis sections compressées, rangées par plans (tous les x, tous les y…) ; chaque valeur est l’écart avec la précédente"""
    import struct, zlib
    liste, corps = [], b''
    for nom, a, pas in sections:
        a = np.asarray(a); ty = {'uint8': 'u8', 'uint16': 'u16', 'int16': 'i16'}[a.dtype.name]; m = a.astype(np.int64).reshape(-1, pas); d = m.copy(); d[:, 1:] -= m[:, :-1]; d[1:, 0] -= m[:-1, 0]; o = (d & 255).astype(np.uint8).tobytes()
        if ty != 'u8': q = (d & 65535).ravel(); o = (q & 255).astype(np.uint8).tobytes() + (q >> 8).astype(np.uint8).tobytes()
        z = zlib.compress(o, 9); liste.append({'nom': nom, 'type': ty, 'n': int(m.size), 'pas': pas, 'debut': len(corps), 'taille': len(z)}); corps += z
    t = json.dumps({'meta': meta, 'sections': liste}, ensure_ascii=False, separators=(',', ':')).encode(); os.makedirs(os.path.dirname(f), exist_ok=True)
    with open(f, 'wb') as h: h.write(b'GGP1' + struct.pack('<I', len(t)) + t + corps)
    return {q['nom']: q['taille'] for q in liste}


def lire_paquet(f):
    import struct, zlib
    b = open(f, 'rb').read(); assert b[:4] == b'GGP1'; l = struct.unpack('<I', b[4:8])[0]; t = json.loads(b[8:8 + l]); r = {}
    for q in t['sections']:
        z = np.frombuffer(zlib.decompress(b[8 + l + q['debut']:8 + l + q['debut'] + q['taille']]), np.uint8).astype(np.int64); d = z if q['type'] == 'u8' else z[:q['n']] + (z[q['n']:] << 8); m = d.reshape(-1, q['pas']).copy(); m[:, 0] = np.cumsum(m[:, 0]); m = np.cumsum(m, 1) & (255 if q['type'] == 'u8' else 65535); r[q['nom']] = np.where(m > 32767, m - 65536, m) if q['type'] == 'i16' else m
    return t['meta'], r


def en_file(t):
    """triangles rangés de proche en proche : des numéros voisins, donc des écarts petits et un cache heureux"""
    _, a, b = voisins(t); v = [[] for _ in t]
    for x, y in zip(a.tolist(), b.tolist()): v[x].append(y); v[y].append(x)
    vu = np.zeros(len(t), bool); o = []
    for d in range(len(t)):
        if vu[d]: continue
        p = [d]; vu[d] = True
        while p:
            i = p.pop(); o.append(i)
            for j in v[i]:
                if not vu[j]: vu[j] = True; p.append(j)
    return np.array(o)


def sommets(P, bo):
    """pièces (et leur miroir) → tableau de sommets uniques, triangles, lots"""
    L, I, lots, m = [], [], [], 0; a, b = np.array(bo[0]), np.array(bo[1]); mi = np.array([-1.0, 1, 1])
    for lot, nl in enumerate(('corps', 'casque', 'sac')):
        d0 = sum(len(x) for x in I)
        for p in P:
            if LOT.get(p['nom'], 0) != lot: continue
            for c in ((0, 1) if p['nom'] in MIROIRS else (0,)):
                o = en_file(p['t']); t = p['t'][o]; v, n, w = p['v'], p['coins'][o], p['w']; uv = p['uv'][o]; z = p['z'][o]
                if c: v, n, w = v * mi, n[:, ::-1] * mi, miroir_os(w); t, uv = t[:, ::-1], uv[:, ::-1]
                v = vers_jeu(v); n = vers_jeu(n); i4 = np.argsort(-w, 1, kind='stable')[:, :4]; w4 = np.take_along_axis(w, i4, 1); w4 = w4 / w4.sum(1)[:, None]; e = np.floor(w4 * 255 + 1e-6).astype(int); r = 255 - e.sum(1); fr = np.argsort(-(w4 * 255 - e), 1)
                for k in range(3): e[np.arange(len(e)), fr[:, k]] += (r > k)
                i4 = np.where(e > 0, i4, 0); q = np.zeros((len(t) * 3, 18), np.int64); f = t.ravel(); q[:, 0:3] = np.clip(np.round((v[f] - a) / (b - a) * 65535), 0, 65535); q[:, 3:5] = octa8(n.reshape(-1, 3)); q[:, 5:7] = np.clip(np.round(uv.reshape(-1, 2) * 65535), 0, 65535); q[:, 7:11] = i4[f]; q[:, 11:15] = e[f]; q[:, 15] = np.repeat(z, 3) * 255; q[:, 16] = {'bouclesD': 235, 'ecran': 175}.get(p['nom'], 0)
                u, pr, inv = np.unique(q, axis=0, return_index=True, return_inverse=True); rg = np.empty(len(u), int); od = np.argsort(pr); rg[od] = np.arange(len(u)); L.append(u[od]); x = rg[inv.ravel()].reshape(-1, 3); x = x[(x[:, 0] != x[:, 1]) & (x[:, 1] != x[:, 2]) & (x[:, 0] != x[:, 2])]; I.append(x + m); m += len(u)
        n = sum(len(x) for x in I); lots.append({'nom': nl, 'debut': d0 * 3, 'n': (n - d0) * 3})
    return np.concatenate(L), np.concatenate(I), lots


def etape_paquet():
    import pickle
    from PIL import Image
    P = pickle.load(open(tra('atlas.pkl'), 'rb'))['P']; F = pickle.load(open(tra('loin.pkl'), 'rb')); S = json.load(open(tra('reference.json')))['S']; x = np.concatenate([p['v'] for p in P] + [p['v'] * [-1, 1, 1] for p in P if p['nom'] in MIROIRS] + [p['v'] for p in F] + [p['v'] * [-1, 1, 1] for p in F if p['nom'] in MIROIRS]); x = vers_jeu(x); r5 = lambda v: [round(float(q), 5) for q in v]; bo = [r5(np.floor(x.min(0) * 1000 - 1) / 1000), r5(np.ceil(x.max(0) * 1000 + 1) / 1000)]
    meta = {'id': 'pilote', 'boite': bo, 'os': [{'nom': o['nom'], 'parent': o['parent'], 'tete': r5(o['tete']), 'bout': r5(o['bout']), 'repos': [round(float(q), 6) for q in o['repos']]} for o in S['os']], 'prises': {k: {c: r5(v) for c, v in p.items()} for k, p in S['prises'].items()}}; se = []
    for suf, q in (('', P), ('L', F)):
        v, ix, lots = sommets(q, bo); assert len(v) < 65536; meta['lots' + suf] = lots; meta['triangles' + suf] = len(ix); meta['sommets' + suf] = len(v)
        for nom, a, b, ty in (('pos', 0, 3, np.uint16), ('nor', 3, 5, np.uint8), ('uv', 5, 7, np.uint16), ('os', 7, 11, np.uint8), ('poids', 11, 15, np.uint8), ('liv', 15, 16, np.uint8), ('met', 16, 17, np.uint8), ('lum', 17, 18, np.uint8)): se.append((nom + suf, v[:, a:b].T.astype(ty), len(v) if b - a > 1 else 1))      # par plans
        se.append(('ix' + suf, ix.reshape(-1).astype(np.uint16), 1))
    f = os.path.join(SORTIE, 'pilote.bin'); t = ecrire_paquet(f, meta, se); dire('  %d triangles, %d sommets ; de loin %d, %d ; %.1f Ko (220)' % (meta['triangles'], meta['sommets'], meta['trianglesL'], meta['sommetsL'], os.path.getsize(f) / 1000)); dire('  ', {k: round(v / 1000, 1) for k, v in t.items()})
    C = np.load(tra('cartes.npz')); o = lambda a: np.clip(np.round(a * 127 + 128), 1, 255).astype(np.uint8); u = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8); R = np.block([[o(C['nx']), o(C['ny'])], [u(C['occ']), u(C['rug'])]])
    for nom, im, bu, mode in (('couleur', u(C['couleur']), 119, 'RGB'), ('relief', R, 169, 'L')):
        g = os.path.join(SORTIE, 'pilote-%s.webp' % nom); lo, hi, bon = 20, 96, 20
        while lo <= hi:
            q = (lo + hi) // 2; Image.fromarray(im, mode).save(g, 'WEBP', quality=q, method=6)
            if os.path.getsize(g) <= bu * 1000: bon = q; lo = q + 1
            else: hi = q - 1
        Image.fromarray(im, mode).save(g, 'WEBP', quality=bon, method=6); d = np.asarray(Image.open(g).convert(mode)).astype(int); dire('  pilote-%s.webp : qualité %d, %.1f Ko (%d), écart moyen %.2f niveaux' % (nom, bon, os.path.getsize(g) / 1000, bu + 1, np.abs(d - im).mean()))


def etape_hd():
    """facultatif, hors de « tout » : les cartes de 2 048 points en paquet GGT1 (haute finesse, § 3.4 du cahier) → pilote-hd.bin dans le dossier de travail, ou à l’adresse donnée par la variable HD"""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from images import Paquet, relire
    C = np.load(tra('cartes_hd.npz')); q = float(os.environ.get('QUALITE', 60)); p = Paquet(id='pilote'); co = np.dstack([C['couleur'], np.full(C['couleur'].shape[:2], 255, np.uint8)]); re = C['relief']; p.image('couleur', co, bloc=8, genre='couleur', qualite=q); p.image('relief', re, bloc=6, genre='normale', qualite=q); f = os.environ.get('HD') or tra('pilote-hd.bin'); o = p.ecrire(f)
    for nom, im in (('couleur', co), ('relief', re)): d = np.abs(relire(f, nom).astype(int) - im); dire('  %s : écart moyen %s niveaux' % (nom, np.round(d.mean((0, 1)), 2).tolist()))
    dire('  pilote-hd.bin : %.2f Mo (4,5)' % (o / 1e6))


# ============================================================================================================ étapes
ETAPES = {'corps': etape_corps, 'mains': etape_mains, 'pose': etape_pose, 'equipe': etape_equipe, 'patrons': etape_patrons, 'veste': etape_veste, 'pantalon': etape_pantalon, 'casque': etape_casque, 'bottes': etape_bottes, 'gants': etape_gants, 'sac': etape_sac, 'assembler': etape_assembler, 'maquette': etape_maquette, 'atlas': etape_atlas, 'cuire': etape_cuire, 'peindre': etape_peindre, 'loin': etape_loin, 'paquet': etape_paquet, 'hd': etape_hd}
if __name__ == '__main__':
    os.makedirs(TRAVAIL, exist_ok=True); os.makedirs(RENDUS, exist_ok=True)
    for a in sys.argv[1:]:
        for n in ([e for e in ETAPES if e != 'hd'] if a == 'tout' else [a]): t0 = time.time(); ETAPES[n](); dire('— %s : %.0f s' % (n, time.time() - t0))
