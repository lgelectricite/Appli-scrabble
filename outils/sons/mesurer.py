"""usage : python3 -I outils/sons/mesurer.py <id | paquet.bin> [--prises <dossier>] [--planches <dossier>] [--json <fichier>] [--recette <recette.json>]
                                          [--voiture <id>] [--sans-jeu]

Juge un paquet de sons de Corniche sur les neuf criteres de la fabrication, un verdict par critere. Rien n'est ecoute : tout est mesure, avec des
mesures refaites ici (elles ne reprennent pas les chiffres de fabriquer.py).

  1 justesse     le regime entendu est celui qu'on demande, a 0,5 % pres (chaque boucle, puis le melange du jeu, du ralenti a la zone rouge)
  2 couture      ni saut au bouclage, ni claquement dans la boucle ; pas de motif qui revient (chaque instant compare a la suite, cycle par cycle),
                 pas de morceau rejoue a l'identique avant une demi-seconde
  3 passages     montee lente : niveau (dB A, 100 ms) sans creux ni bosse de plus de 1,5 dB la ou deux boucles se croisent, timbre sans marche
  4 fidelite     tiers d'octave a moins de 4 dB de la prise corrigee (200 Hz a 5 kHz), desordre d'un cycle a l'autre garde    [--prises]
  5 charge       pied au plancher : 6 a 9 dB de plus que pied leve, et plus clair                                             [dans le jeu]
  6 telephone    passe-haut du 2e ordre a 450 Hz, passe-bas a 12 kHz : pas plus de 3 dB sous la version 69                    [dans le jeu]
  7 niveaux      a 2 dB de la version 69 a tous les regimes, dehors et dedans ; le clignotant s'entend par-dessus le moteur    [dans le jeu]
  8 proprete     pas de souffle constant qui viendrait avec le moteur, pas de gazouillis ; aucune plage dans les secondes « a_eviter » de la recette
  9 demarreur    finit dans la boucle du ralenti : hauteur a 3 %, niveau a 2 dB ; les bruits partent et finissent proprement  [dans le jeu]
Le paquet « circulation » n'a ni pedale ni demarreur : 6 et 7 se jugent sur la voiture d'a cote, vue de dehors, a huit metres, de 0 a 30 m/s.

--prises    le dossier des enregistrements : les criteres 2, 4 et 8 se comparent alors a la prise d'origine, selon la recette
--planches  ecrit les images (une par sujet) ; --json : tous les chiffres
--voiture   la voiture du jeu dont on parle, si le nom du paquet ne le dit pas (essais) ; --sans-jeu : sans navigateur, criteres 5 a 7 non mesures
« Dans le jeu » : le paquet est joue par js/sim/sons.js de l'arbre ou se trouve ce script (rendre.js) ; il faut NODE_PATH (playwright) et CHROMIUM_PATH.
Niveaux en dB A sous la pleine echelle ; version 69 : reference-v69.json (moteur seul, volume 1). Code de sortie 1 si un critere n'est pas tenu.
"""
import json
import math
import os
import subprocess
import sys
import tempfile

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [ICI, os.path.join(ICI, '..', 'corniche')]
import numpy as np
from scipy import ndimage, signal

import atelier as at
import commun

ARBRE = os.path.normpath(os.path.join(ICI, '..', '..'))
VOITURES = os.path.join(ARBRE, 'data', 'corniche', 'voitures')
# la voiture dans le jeu : moteur de la version 69, cylindres, regime a 50 km/h
JEU = dict(pitchoun=('auto4', 4, 2200), farandole=('auto4', 4, 2200), girelle=('auto6', 6, 2000), nacre=('electrique', 0, 3900), bastidon=('auto4', 4, 1800), circulation=(None, 4, 0))
B, HAUT = 200.0, 5000.0


# ------------------------------------------------------------------ les mesures

def telephone(f):
    s, a, b = 1j * np.maximum(f, 1e-3), 450.0, 12000.0
    return np.abs(s ** 2 / (s ** 2 + math.sqrt(2) * a * s + a * a) * (b * b / (s ** 2 + math.sqrt(2) * b * s + b * b)))


def niveau(x, fe, tel=False):
    """dB A d'un passage quelconque (fenetre douce)"""
    w = np.hanning(len(x)) * math.sqrt(8 / 3)
    f = np.fft.rfftfreq(len(x), 1 / fe)
    P = (np.abs(np.fft.rfft(x * w)) * at.poids_a(f) * (telephone(f) if tel else 1)) ** 2
    return 10 * math.log10(max(2 * P[1:].sum() / len(x) ** 2, 1e-24))


def suite_niveaux(x, fe, fen=0.1, pas=0.05, tel=False):
    """niveau A par fenetres glissantes : (secondes, dB)"""
    f = np.fft.rfftfreq(len(x), 1 / fe)
    z = np.fft.irfft(np.fft.rfft(x) * at.poids_a(f) * (telephone(f) if tel else 1), len(x)) ** 2
    c = np.concatenate([[0], np.cumsum(z)])
    n, h = int(fen * fe), int(pas * fe)
    i = np.arange(0, len(x) - n + 1, h)
    return (i + n / 2) / fe, 10 * np.log10((c[i + n] - c[i]) / n + 1e-24)


def hauteur(x, fe, f0, large=0.06, plafond=25):
    """ou est vraiment l'ordre d'allumage (ou la raie) ? peigne d'harmoniques sur le spectre, autour de f0 (Hz) ; rend (Hz, nettete en dB).
    plafond : ce qui depasse du fond compte jusque-la (dB) ; un sifflement se juge au sommet de ses raies : 60"""
    n = int(2 ** math.ceil(math.log2(len(x) * 4)))
    P = 20 * np.log10(np.abs(np.fft.rfft(x * np.hanning(len(x)), n)) + 1e-9)
    df = fe / n
    k = np.arange(1, max(2, int(min(2200, 0.45 * fe) / f0)))
    larg = max(3, int(f0 / 2 / df)) | 1
    fin = min(len(P), int((k[-1] + 2) * f0 * 1.1 / df))
    P = P[:fin]
    fond = ndimage.uniform_filter1d(ndimage.percentile_filter(P[::4], 50, size=max(3, larg // 2 | 1)), 5)
    R = np.clip(P - np.interp(np.arange(fin), np.arange(len(fond)) * 4, fond), 0, plafond)
    e = np.linspace(-large, large, int(large * 2 / 0.0002) + 1)
    s = np.array([(np.interp(k * f0 * (1 + v) / df, np.arange(fin), R) ** 2).mean() for v in e])      # au carre : les raies nettes comptent, pas le souffle
    i = int(np.argmax(s))
    u = 0.0 if i in (0, len(s) - 1) else 0.5 * (s[i - 1] - s[i + 1]) / (s[i - 1] - 2 * s[i] + s[i + 1] - 1e-12)
    return f0 * (1 + e[i] + u * (e[1] - e[0])), float(math.sqrt(s[i]))


def tranches(x, fe, n):
    """niveau par tiers d'octave d'un passage quelconque : fenetres de n secondes, chacune ramenee au meme niveau (dB A) avant la moyenne"""
    m = min(len(x), int(n * fe))
    h = max(1, m // 3)
    i = np.arange(0, len(x) - m + 1, h)[:, None] + np.arange(m)[None]
    f = np.fft.rfftfreq(m, 1 / fe)
    Q = np.abs(np.fft.rfft(x[i] * np.hanning(m), axis=1)) ** 2
    P = np.mean(Q / ((Q * at.poids_a(f) ** 2).sum(1, keepdims=True) + 1e-30), 0)
    r = []
    for c in at.TIERS:
        w = (f >= c * 2 ** (-1 / 6)) & (f < c * 2 ** (1 / 6))
        r.append(10 * math.log10(P[w].sum() + 1e-24) if w.any() and c * 2 ** (1 / 6) < fe / 2 else np.nan)
    return np.array(r)


def couleur(x, fe, a=250.0, b=8000.0, sol=None):
    """le timbre a grands traits : bandes d'une octave et demie qui se recouvrent, tous les tiers d'octave (dB, moyenne nulle). Une raie qui
    glisse d'une bande a l'autre n'y fait pas de marche ; un vrai changement de timbre, si.
    sol : ce qui est a plus de sol dB sous la bande la plus forte ne s'entend pas, on l'arrete la (sifflements : 35)"""
    f = np.fft.rfftfreq(len(x), 1 / fe)
    P = np.abs(np.fft.rfft(x * np.hanning(len(x)))) ** 2 * at.poids_a(f) ** 2
    c = a * 2 ** (np.arange(int(3 * math.log2(b / a)) + 1) / 3)
    u = np.log2(np.maximum(f, 1)[None] / c[:, None]) / 0.75
    v = 10 * np.log10((P[None] * np.where(np.abs(u) < 1, 0.5 + 0.5 * np.cos(np.pi * u), 0)).sum(1) + 1e-24)
    if sol:
        v = np.maximum(v, v.max() - sol)
    return v - v.mean()


def par_cycle(y, cycles):
    """le son en tableau cycles x echantillons (meme nombre d'echantillons par cycle)"""
    n = len(y) / cycles
    m = int(round(n))
    if abs(n - m) > 1e-6:
        y = np.interp(np.arange(m * cycles) * n / m, np.arange(len(y) + 1), np.append(y, y[0]))
    return y[:m * cycles].reshape(cycles, m)


def desordre(y, cycles, k, cps, raies=0):
    """trois parts du son, par bande : ce qui revient a chaque explosion (k par cycle), ce qui revient a chaque cycle (les cylindres different),
    le reste (dB). raies : pour un sifflement, la premiere part est ce qui tient a raies pres (0.015 = 1,5 %) des multiples de la raie suivie"""
    Y = np.abs(np.fft.rfft(y)) ** 2
    i = np.arange(len(Y))
    f = i / cycles * cps
    ex, cy = i % (cycles * k) == 0, i % cycles == 0
    if raies:
        o = i / (cycles * k)
        ex = cy = np.abs(o - np.round(o)) <= raies * o
    r = {}
    for a, b in ((100, 400), (400, 1000), (1000, 2500), (2500, 6000)):
        m = (f >= a) & (f < b) & (i > 0)
        t = Y[m].sum() + 1e-30
        r['%d-%d' % (a, b)] = [round(float(10 * np.log10(Y[m & q].sum() / t + 1e-6)), 1) for q in (ex, cy & ~ex, ~cy)]
    return r


def motif(y, cycles, cps):
    """ressemblance de chaque instant avec ce qui vient L cycles plus tard, une fois ote ce que tous les cycles ont en commun.
    1 = exactement le meme morceau. Rend (retards en cycles, ressemblances)"""
    C = par_cycle(y, cycles)
    nc = C.shape[1]
    h = max(1, nc // 8)
    x = C.ravel()
    X, f = np.fft.rfft(x), np.fft.rfftfreq(len(x), 1 / (nc * cps))
    L = []
    for a in (300, 520, 900, 1560, 2700, 4680):
        z = np.fft.irfft(X * ((f >= a) & (f < a * 1.7333)), len(x)) ** 2
        z = ndimage.uniform_filter1d(z, h, mode='wrap')[h // 2::h]
        z = np.log(z[:len(z) // cycles * cycles] + 1e-12).reshape(cycles, -1)
        L.append(z - z.mean(0))
    R = np.stack(L, 2).reshape(cycles, -1)
    R = R - R.mean(0)
    e = (R ** 2).sum()
    lag = np.arange(1, cycles // 2 + 1)
    return lag, np.array([(R * np.roll(R, -l, axis=0)).sum() / e for l in lag])


def jumeaux(y, fe, cycles):
    """dans le medium puis dans l'aigu : (ecarts en cycles, combien trois cycles de suite ressemblent aux trois qui les suivent d'autant)"""
    Y, f = np.fft.rfft(y), np.fft.rfftfreq(len(y), 1 / fe)
    for a, b in ((400, 1500), (1500, 6000)):
        C = par_cycle(np.fft.irfft(Y * ((f >= a) & (f < b)), len(y)), cycles)
        C = C - C.mean(1, keepdims=True)
        C = C / (np.sqrt((C ** 2).sum(1, keepdims=True)) + 1e-12)
        G, k = C @ C.T, np.arange(cycles)
        L = np.arange(3, cycles // 2 + 1)
        yield L, np.array([np.min([G[(k + j) % cycles, (k + j + d) % cycles] for j in range(3)], 0) for d in L])


def sans_raies(y, cycles, k):
    """un sifflement, ses raies otees (a 2 % pres) : il reste le souffle, et c'est lui qui trahirait un morceau rejoue"""
    Y = np.fft.rfft(y)
    o = np.arange(len(Y)) / (cycles * k)
    return np.fft.irfft(np.where(np.abs(o - np.round(o)) <= 0.02 * o, 0, Y), len(y))


def reprise(y, fe, cycles, cps, prise=(0, 0)):
    """le meme morceau rejoue : trois cycles de suite qui reviennent a l'identique, dans le medium ou dans l'aigu (une vraie prise ne se repete jamais
    ainsi). prise : la plus forte ressemblance que la prise a d'elle-meme (un moteur tres regulier passe 0,9 sans que rien soit rejoue).
    Rend (secondes avant le retour le plus proche, ou None ; nombre de cycles repris a moins d'une seconde)"""
    pres, combien = None, 0
    for (L, m), seule in zip(jumeaux(y, fe, cycles), prise):
        if not len(L):
            continue
        commun_ = float(np.median(m))          # des cycles tous pareils (un sifflement) : rien a reconnaitre
        if commun_ > 0.85:
            continue
        ou = m > max(0.9, 1 - 0.25 * (1 - commun_), min(0.985, seule + 0.01))
        if ou.any():
            d = float(L[ou.any(1)][0] / cps)
            pres = d if pres is None else min(pres, d)
            combien = max(combien, int(ou[L / cps < 1].any(0).sum()))
    return pres, combien


def relief(y, fe, boucle=True, fen=0.05):
    """evenements qui depassent : ecart (dB) entre l'instant le plus fort (le plus faible) et le niveau courant, fenetres de 50 ms, au telephone"""
    z = np.concatenate([y, y[:int(fen * fe)]]) if boucle else y
    t, L = suite_niveaux(z, fe, fen, fen / 4, True)
    return float(L.max() - np.median(L)), float(np.median(L) - L.min())


def marche(y, fe, fen=0.15):
    """au retour de la boucle, le timbre saute-t-il ? ecart (dB) entre les 150 ms d'avant et d'apres, et sa place parmi tous les instants (1 = le pire)"""
    n = int(fen * fe)
    z = np.concatenate([y[-n:], y, y[:n]])
    d = []
    for i in np.arange(n, len(z) - n + 1, n // 3):
        d.append(math.sqrt(((couleur(z[i - n:i], fe) - couleur(z[i:i + n], fe)) ** 2).mean()))
    return d[0], float(np.mean(np.array(d) <= d[0]))


def claquements(y, fe, boucle=True):
    """coups secs : energie au-dessus de 4 kHz par millieme de seconde, comparee a ses voisines ; rend (le plus fort en dB, combien par seconde au-dela de 15 dB, instants)"""
    sos = signal.butter(4, min(4000, 0.35 * fe), 'highpass', fs=fe, output='sos')
    z = np.concatenate([y[-fe // 4:], y, y[:fe // 4]]) if boucle else y
    z = signal.sosfiltfilt(sos, z) ** 2
    n = max(1, int(0.001 * fe))
    e = 10 * np.log10(z[:len(z) // n * n].reshape(-1, n).mean(1) + 1e-14)
    r = e - ndimage.median_filter(e, 81, mode='nearest')
    if boucle:
        a = (fe // 4) // n
        r = r[a:a + len(y) // n]
    i = np.where(r > 15)[0]
    return float(r.max()), len(i) / (len(r) * 0.001), i * 0.001


def gazouillis(x, fe):
    """« notes » isolees et breves que laisse un debruitage : cases du spectrogramme (2 a 9 kHz) a plus de 14 dB au-dessus de toutes leurs voisines, par seconde et par kHz"""
    n = int(0.02 * fe)
    f, t, S = signal.stft(x, fe, nperseg=n, noverlap=n * 3 // 4, nfft=2 * n)
    m = (f >= 2000) & (f <= min(9000, fe * 0.42))
    G = 20 * np.log10(np.abs(S[m]) + 1e-9)
    v = np.ones((9, 13), bool)
    v[2:7, 3:10] = False
    i = (G > ndimage.percentile_filter(G, 90, footprint=v, mode='nearest') + 8) & (G == ndimage.maximum_filter(G, (5, 7), mode='nearest')) & (G > np.percentile(G, 50))
    return i.sum() / (len(x) / fe) / 7


def crete50(x, fe):
    """dB A des 50 ms les plus fortes"""
    n = int(0.05 * fe)
    z = np.pad(x, n)
    z = np.fft.irfft(np.fft.rfft(z) * at.poids_a(np.fft.rfftfreq(len(z), 1 / fe)), len(z)) ** 2
    return float(10 * np.log10(ndimage.uniform_filter1d(z, n).max() + 1e-24))


# ------------------------------------------------------------------ le paquet, le rapport

class Paquet:
    def __init__(self, chemin, voiture=None):
        self.chemin, p = chemin, commun.lire_paquet(chemin)
        self.meta = p['meta']
        self.sons = {k: np.asarray(v, float) / 32768 for k, v in p.items() if k != 'meta'}
        self.fe, self.taille = self.meta.get('fe', 24000), os.path.getsize(chemin)
        self.nom = os.path.basename(chemin).replace('-sons.bin', '').replace('.bin', '')
        self.voiture = voiture or next((v for v in JEU if self.nom.startswith(v)), 'pitchoun')
        self.type, self.cyl, self.n50 = JEU[self.voiture]


class Piste:
    """des boucles a juger ensemble : le moteur d'une voiture, ou celui de la voiture d'a cote"""
    def __init__(self, P, rc, M, listes, cyl):
        self.P, self.rc, self.fe, self.listes = P, rc, P.fe, {k: sorted(l, key=lambda q: q['tr']) for k, l in listes.items() if l}
        self.elec, self.bas, self.haut = M['genre'] == 'electrique', M['ralenti'], M['maxi']
        self.entrees = {q['s']: q for l in self.listes.values() for q in l if 'propre' not in q}     # « propre » : une boucle citee a un autre regime que le sien
        self.recettes = {}                     # la ligne de recette de chaque boucle
        if rc:
            for l in (rc.get('charge', []), rc.get('leve', []), rc.get('autre', {}).get('moteur', [])):
                self.recettes.update({e['s']: e for e in l if 'meme' not in e and e['s'] in self.entrees})
        self.cyl = (rc or {}).get('cylindres', cyl)

    def allures(self, q):
        """(explosions ou periodes par cycle, cycles par seconde, nombre de cycles de la boucle)"""
        n = len(self.P.sons[q['s']]) / self.fe
        if not self.elec:
            return self.cyl, q['cycles'] / n, q['cycles']
        e = self.recettes.get(q['s'])
        k = self.rc['prises'][e['prise']]['periodes'] if e else 32
        c = int(round(q.get('hz', 500) / k * n))
        return k, c / n, c

    def allumage(self, q, N):
        """la frequence que doit avoir l'ordre d'allumage (ou la raie suivie) au regime N"""
        return q['hz'] * N / q['tr'] if self.elec else N * self.cyl / 120

    def jouer(self, liste, regime):
        return at.jouer(self.listes[liste], self.P.sons, regime, self.fe)


class Rapport:
    def __init__(self):
        self.donnees, self.fautes, self.numeros = {}, 0, []

    def verdict(self, n, nom, ok, texte):
        self.fautes += ok is False
        self.donnees['critere_%s_%s' % (n, nom)] = dict(ok=ok, texte=texte)
        print('%-2s %-10s %-10s %s' % (n, nom, {True: 'OK', False: 'A REVOIR', None: 'non mesure'}[ok], texte), flush=True)

    def note(self, texte):
        print('              ' + texte, flush=True)


# ------------------------------------------------------------------ la prise d'origine, corrigee selon la recette

def passages(rc, dossier, e, cyl):
    """les plages d'une boucle : [(son corrige a 48 000 Hz, phase en cycles, cycles par seconde), ...]"""
    p = rc['prises'][e['prise']]
    par = p.get('periodes', 120.0)
    L = []
    for de, a in e['plages']:
        x, t0 = at.lire(os.path.join(dossier, p['fichier']), de - 0.5, a + 0.5, p.get('voie', 'moyenne'))
        if e.get('grain'):
            ph = np.arange(len(x)) / at.FE / e['grain']
        else:
            ph = at.phase_moteur(x, at.FE, [[t, v / par] for t, v in p['regime']], t0, at.multiples(p, cyl), fmax=p.get('fmax', 2600.0))
        x = at.reparer(x, at.FE, p)
        if p.get('isoler') and not e.get('grain'):
            x = at.isoler(x, ph, p)
        x = at.egaliser(x, at.FE, e.get('timbre'))
        i, j = int((de - t0) * at.FE), min(len(x) - 1, int((a - t0) * at.FE))
        r = np.gradient(ph) * at.FE
        if e.get('garder'):
            m = (r * par >= e['garder'][0]) & (r * par <= e['garder'][1])
            m[:i] = m[j:] = False
            w = np.where(m)[0]
            if len(w) < 1000:
                continue
            i, j = w[0], w[-1]
        L.append((x[i:j], ph[i:j] - ph[i], float(np.median(r[i:j]))))
    return L


def comparer(T, dossier, e, q):
    """la boucle, jouee exactement comme la prise a tourne, contre la prise corrigee"""
    fe, (k, cps, cyc) = T.fe, T.allures(q)
    L, y = passages(T.rc, dossier, e, T.cyl), T.P.sons[q['s']]
    nc = len(y) / cyc
    ty, tp = [], []
    for x, ph, r in L:
        if e.get('etirer'):                    # les explosions se sont rapprochees ou ecartees : seule l'enveloppe se compare
            z = signal.resample_poly(np.tile(y, 2), at.FE // 1000, fe // 1000)
            z = z[:len(x)] if len(z) > len(x) else z
        else:
            z = ndimage.map_coordinates(np.concatenate([y[-4:], y, y[:5]]), [(ph * nc) % len(y) + 4], order=3, mode='nearest')
        ty.append(10 ** (tranches(z, at.FE, 0.25) / 10) * len(x))
        tp.append(10 ** (tranches(x, at.FE, 0.25) / 10) * len(x))
    a, b = 10 * np.log10(np.sum(ty, 0)), 10 * np.log10(np.sum(tp, 0))
    f = np.array(at.TIERS)
    m = (f >= max(B, 1.3 * T.rc['prises'][e['prise']].get('passe_haut', 0))) & (f <= min(HAUT, e['souffle']['au_dessus'] / 1.2 if e.get('souffle') else HAUT, 0.8 * T.rc['prises'][e['prise']].get('passe_bas', 1e9)))
    if e.get('etirer'):
        a, b = [ndimage.uniform_filter1d(v, 3, mode='nearest') for v in (a, b)]
    b = b + np.mean((a - b)[m])
    des = []                                   # le desordre, sur le meme nombre de cycles ; les aigus viennent parfois d'une autre prise : ses passages comptent aussi
    for L in [L] + ([passages(T.rc, dossier, e['souffle'], T.cyl)] if isinstance(e.get('souffle'), dict) else []):
        x, ph, r = max(L, key=lambda v: v[1][-1])
        n = int(min(ph[-1] - 1, cyc))
        if n >= 8:
            z = at.en_angle(np.pad(x, 4000), at.FE, np.concatenate([ph[0] - np.arange(4000, 0, -1) * r / at.FE, ph, ph[-1] + np.arange(1, 4001) * r / at.FE]), int(round(fe / r)), 0, n)
            des.append(desordre(z, n, k, r, 0.015 if T.elec else 0))
    des = {b: sorted(d[b][2] for d in des) for b in des[0]} if des else None
    return a, b, m, des


def dans_la_prise(T, dossier):
    """ce que donnent, sur la prise elle-meme, les mesures de couture, de motif, de reprise et de gazouillis"""
    ref = {}
    for s, e in T.recettes.items():
        x, ph, r = max(passages(T.rc, dossier, e, T.cyl), key=lambda v: v[1][-1])
        x = signal.resample_poly(x, T.fe // 1000, at.FE // 1000)
        w = np.interp(np.arange(len(x)) / T.fe, np.arange(len(ph)) / at.FE, ph)
        n, nca = int(w[-1]), int(round(len(x) / w[-1]))
        v, ju = np.zeros(1), [0, 0]
        if n >= 8:
            C = np.interp(np.arange(n * nca) / nca, w, x)
            C = C / np.sqrt(ndimage.uniform_filter1d(C ** 2, 6 * nca, mode='nearest') + 1e-12)
            v, ju = motif(C, n, r)[1], [float(m.max()) for _, m in jumeaux(sans_raies(C, n, T.allures(T.entrees[s])[0]) if T.elec else C, nca * r, n)]
        cl, g = claquements(x, T.fe, False), gazouillis(x, T.fe)
        if isinstance(e.get('souffle'), dict):       # les aigus de la boucle viennent de cette autre prise : c'est a elle aussi qu'on les compare
            g = max([g] + [gazouillis(signal.resample_poly(z, T.fe // 1000, at.FE // 1000), T.fe) for z, _, _ in passages(T.rc, dossier, e['souffle'], T.cyl) if len(z) > 0.3 * at.FE])
        ref[s] = dict(claquement=cl[0], coups=cl[1], relief=relief(x, T.fe, False), motif=float(v[2:].max()) if len(v) > 2 else float('nan'), jumeaux=[round(q, 3) for q in ju], gazouillis=g)
    return ref


# ------------------------------------------------------------------ criteres 1 a 4 et 8 : les boucles

def justesse(T, R):
    det, ecarts, pire, dit = {}, {}, 0, 0
    for s, q in T.entrees.items():
        f0 = q['hz'] if T.elec else q['cycles'] * T.cyl * T.fe / len(T.P.sons[s])
        f, net = hauteur(T.P.sons[s], T.fe, f0, plafond=60 if T.elec else 25)
        det[s] = dict(tr=q['tr'], attendu_hz=round(f0, 2), mesure_hz=round(f, 2), ecart_pc=round((f / f0 - 1) * 100, 3), nettete=round(net, 1))
        pire = max(pire, abs(f / f0 - 1) * 100)
        dit = max(dit, 0 if T.elec else abs(q['tr'] / (f0 * 120 / T.cyl) - 1))
    for liste, L in T.listes.items():
        for N in np.exp(np.linspace(math.log(max(T.bas, 0.1 * T.haut) if T.elec else T.bas), math.log(T.haut), 24)):
            f0 = T.allumage(L[0], N)
            if f0 * 1.1 < 0.45 * T.fe:
                ecarts['%s %d' % (liste, N)] = (hauteur(T.jouer(liste, np.full(int(1.2 * T.fe), N)), T.fe, f0, plafond=60 if T.elec else 25)[0] / f0 - 1) * 100
    j = max(ecarts, key=lambda k: abs(ecarts[k]))
    R.donnees['justesse'] = dict(boucles=det, melange=ecarts)
    R.verdict(1, 'justesse', max(pire, abs(ecarts[j])) < 0.5 and dit < 0.0005,
              'boucles : %.2f %% au plus ; melange du jeu : %.2f %% au plus (%s tr/min)%s' % (pire, abs(ecarts[j]), j, '' if T.elec else ' ; tr ecrit a %.4f %% pres' % (dit * 100)))


def couture_de(y, fe, cyc, cps, o, k=0):
    """les mesures d'une boucle fermee, et ce qui ne va pas ; o : les memes mesures sur la prise ;
    k : pour un sifflement, ses periodes par cycle"""
    d = np.abs(np.diff(np.append(y, y[0])))
    saut, cl = float(d[-1] / np.percentile(d, 99.5)), claquements(y, fe)
    lag, v = motif(y, cyc, cps)
    i = int(np.argmax(v[2:])) + 2 if len(v) > 2 else 0
    re, ma, t, rp = relief(y, fe), marche(y, fe), lag[i] / cps, reprise(sans_raies(y, cyc, k) if k else y, fe, cyc, cps, o.get('jumeaux', (0, 0)))
    f = []
    if saut > 1.2 or [t for t in cl[2] if t < 0.004 or t > len(y) / fe - 0.004]:
        f.append('saut au bouclage')
    if ma[0] > 5:
        f.append('le timbre saute de %.1f dB au retour' % ma[0])
    if cl[0] > max(22, o.get('claquement', 0) + 4):
        f.append('coup sec de %.0f dB' % cl[0])
    if v[i] > max(0.35, np.nan_to_num(o.get('motif', 0)) + 0.2):
        f.append('motif a %.2f s (%.2f)' % (t, v[i]))
    if rp[0] and rp[0] < 0.5:
        f.append('le meme morceau revient au bout de %.2f s (%d cycles repris en moins d’une seconde)' % rp)
    if re[0] > max(4.0, (o.get('relief') or [0])[0] + 1.5):
        f.append('un instant depasse de %.1f dB' % re[0])
    return dict(saut=round(saut, 2), claquement=round(cl[0], 1), coups=round(cl[1], 2), motif=round(float(v[i]), 2), retard=round(float(t), 2), relief=round(re[0], 1), creux=round(re[1], 1),
                reprise=rp[0] and round(rp[0], 2), repris=rp[1], marche=round(ma[0], 1), rang=round(ma[1], 2), prise=o), f


def couture(T, R, ref):
    c, fautes = {}, []
    for s, q in T.entrees.items():
        k, cps, cyc = T.allures(q)
        c[s], f = couture_de(T.P.sons[s], T.fe, cyc, cps, ref.get(s, {}), k if T.elec else 0)
        fautes += [s + ' : ' + v for v in f]
    R.donnees['couture'] = c
    R.verdict(2, 'couture', not fautes, '; '.join(fautes) if fautes else 'sauts au bouclage %.2f fois au plus la pente courante ; motif le plus net %.2f ; relief %.1f dB au plus' % (
        max(v['saut'] for v in c.values()), max(v['motif'] for v in c.values()), max(v['relief'] for v in c.values())))
    for s, v in c.items():
        o = v['prise']
        R.note('%-8s saut %.2f | coup %4.1f dB%s | motif %.2f a %.2f s%s | %s | relief +%.1f / -%.1f dB%s | timbre au retour %.1f dB (plus fort que %.0f %% des instants)' % (
            s, v['saut'], v['claquement'], ' (prise %.1f)' % o['claquement'] if o else '', v['motif'], v['retard'], ' (prise %.2f)' % o['motif'] if o else '',
            'morceau repris au bout de %.2f s' % v['reprise'] if v['reprise'] else 'aucun morceau repris', v['relief'], v['creux'],
            ' (prise +%.1f / -%.1f)' % o['relief'] if o else '', v['marche'], 100 * v['rang']))


def croisements(T, R):
    """une montee lente, puis des paliers"""
    fe, duree, c, fautes, vues = T.fe, 26.0, {}, [], []
    bas = max(T.bas, 0.06 * T.haut)
    t = np.arange(int(duree * fe)) / fe
    reg = bas * (T.haut / bas) ** (t / duree)
    for liste, L in T.listes.items():
        x = T.jouer(liste, reg)
        ts, lv = suite_niveaux(x, fe)
        rs = np.interp(ts, t, reg)
        fin = np.poly1d(np.polyfit(np.log(rs), lv, 3))(np.log(rs))       # la courbe voulue : reguliere en logarithme du regime
        bosses = []
        for q0, q1 in zip(L[:-1], L[1:]):
            if q0['s'] == q1['s']:             # la meme boucle, a un autre niveau : rien ne se croise
                continue
            u = np.log(rs / q0['tr']) / math.log(q1['tr'] / q0['tr'])
            mi, bo = (u > 0.35) & (u < 0.65), ((u > -0.12) & (u < 0.12)) | ((u > 0.88) & (u < 1.12))
            if mi.sum() >= 4 and bo.sum() >= 4:
                b = float(np.mean(lv[mi] - np.polyval(np.polyfit(u[bo], lv[bo], 1), u[mi])))
                bosses.append((q0['s'] + '-' + q1['s'], round(b, 2)))
                if abs(b) > 1.5:
                    fautes.append('%s %s-%s : %+.1f dB au croisement' % (liste, q0['s'], q1['s'], b))
        pas = max(100, round(T.haut / 6400) * 100)
        pal = np.arange(math.ceil(bas / pas) * pas, T.haut + 1, pas)
        C = np.array([couleur(T.jouer(liste, np.full(int(2.5 * fe), float(N))), fe, sol=35 if T.elec else None) for N in pal])
        dist = np.sqrt(((C[1:] - C[:-1]) ** 2).mean(1)) * np.minimum(1, math.log(1 + pas / 2500) / np.log(pal[1:] / pal[:-1]))   # un pas de 100 tr/min
        # au ralenti, c'est 12 % de hauteur de plus : le meme son, joue plus vite, y change bien davantage qu'a 2 500 tr/min ; on ramene tout a ce pas-la
        j = int(np.argmax(dist))
        c[liste] = dict(croisements=bosses, timbre_max=round(float(dist.max()), 2), timbre_median=round(float(np.median(dist)), 2), ou=int(pal[j]))
        seule = len({q['s'] for q in L}) == 1      # une seule boucle ne change pas de timbre : la marche, c'est sa premiere raie qui entre dans les bandes mesurees
        if not seule and dist.max() > max(1.5, 4 * np.median(dist)):
            fautes.append('%s : marche de timbre vers %d tr/min (%.1f dB par pas, mediane %.1f)' % (liste, pal[j], dist.max(), np.median(dist)))
        vues.append((liste, x, rs, lv, fin, pal, dist, L, duree, bas))
    R.donnees['passages'] = c
    if not fautes and not any(v['croisements'] for v in c.values()):
        R.verdict(3, 'passages', True, 'une seule boucle a tous les regimes : rien ne se croise')
        return vues
    R.verdict(3, 'passages', not fautes, '; '.join(fautes) if fautes else 'creux ou bosse aux croisements : %.1f dB au plus ; timbre : %.1f dB au plus d’un palier au suivant' % (
        max([abs(b[1]) for v in c.values() for b in v['croisements']] or [0]), max(v['timbre_max'] for v in c.values())))
    for p, v in c.items():
        if v['croisements']:
            R.note('%-8s %s' % (p, ' ; '.join('%s %+.1f dB' % b for b in v['croisements'])))
    return vues


def fidelite(T, R, dossier):
    if not dossier or not T.recettes:
        return R.verdict(4, 'fidelite', None, 'donnez --prises <dossier>')
    c, fautes, courbes, f = {}, [], [], np.array(at.TIERS)
    for s, e in T.recettes.items():
        q = T.entrees[s]
        k, cps, cyc = T.allures(q)
        ya, yb, m, des = comparer(T, dossier, e, q)
        ec, moi = (ya - yb)[m], desordre(T.P.sons[s], cyc, k, cps, 0.015 if T.elec else 0)
        j = int(np.argmax(np.abs(ec)))
        c[s] = dict(ecart_max=round(float(np.abs(ec).max()), 1), a=round(float(f[m][j])), ecart_moyen=round(float(np.abs(ec).mean()), 1), desordre=moi, desordre_prise=des)
        courbes.append((s, ya, yb, m))
        if np.abs(ec).max() > 4.0:
            fautes.append('%s : %+.1f dB a %d Hz' % (s, ec[j], f[m][j]))
        for b in ('400-1000', '1000-2500') if des else ():                # ce qui change d'un cycle a l'autre ne doit ni disparaitre ni noyer
            d = moi[b][2] - min(max(moi[b][2], des[b][0]), des[b][-1])          # hors de ce que donnent la prise et celle des aigus
            if abs(d) > 4 and max(moi[b][2], des[b][-1]) > -10:
                fautes.append('%s : desordre %+.0f dB par rapport a la prise (%s Hz)' % (s, d, b))
    R.donnees['fidelite'] = c
    R.verdict(4, 'fidelite', not fautes, '; '.join(fautes) if fautes else 'tiers d’octave a %.1f dB au plus de la prise corrigee, %.1f dB en moyenne' % (
        max(v['ecart_max'] for v in c.values()), np.mean([v['ecart_moyen'] for v in c.values()])))
    for s, v in c.items():
        d, o = v['desordre'], v['desordre_prise']
        R.note('%-8s ecart %.1f dB a %d Hz, moyen %.1f | part %s (dB) : %s' % (s, v['ecart_max'], v['a'], v['ecart_moyen'], 'hors des raies' if T.elec else 'qui change d’un cycle a l’autre',
               ', '.join('%s Hz %.0f%s' % (b, d[b][2], ' (prise %s)' % ' et '.join('%.0f' % v for v in o[b]) if o else '') for b in d)))
    return courbes


def proprete(T, R, ref):
    c, fautes = {}, []
    for s, q in T.entrees.items():
        k, cps, cyc = T.allures(q)
        C = par_cycle(T.P.sons[s], cyc)
        nc = C.shape[1]
        X, f = np.fft.rfft(C.ravel()), np.fft.rfftfreq(C.size, 1 / (nc * cps))
        z = np.fft.irfft(X * ((f >= 4000) & (f < 10000)), C.size) ** 2
        e = ndimage.gaussian_filter1d(z.reshape(C.shape).mean(0), nc / k / 12, mode='wrap')
        c[s] = dict(constance=round(10 * math.log10(e.min() / e.mean() + 1e-9), 1), souffle=round(10 * math.log10(2 * e.min() + 1e-14) - niveau(T.P.sons[s], T.fe), 1),
                    gazouillis=round(gazouillis(T.P.sons[s], T.fe), 2))     # constance : 0 dB, un souffle constant ; tres negatif, le souffle vient par bouffees, avec les explosions
        if s in ref:
            c[s]['gazouillis_prise'] = round(ref[s]['gazouillis'], 2)
            if c[s]['gazouillis'] > c[s]['gazouillis_prise'] * 1.6 + 0.5:
                fautes.append('%s : gazouillis %.1f (prise %.1f)' % (s, c[s]['gazouillis'], c[s]['gazouillis_prise']))
    v = np.maximum(-30, [c[q['s']]['souffle'] for q in next(iter(T.listes.values()))])                   # plus bas, il ne s'entend pas
    if len(v) > 2 and np.abs(np.diff(v)).max() > 10:
        fautes.append('le souffle saute de %.0f dB d’une boucle a la suivante' % np.abs(np.diff(v)).max())
    fautes += interdits(T.rc)
    R.donnees['proprete'] = c
    R.verdict(8, 'proprete', not fautes, '; '.join(fautes) if fautes else 'souffle constant (4 a 10 kHz) : %.0f a %.0f dB sous le moteur ; gazouillis : %.1f au plus%s' % (
        -max(z['souffle'] for z in c.values()), -min(z['souffle'] for z in c.values()), max(z['gazouillis'] for z in c.values()), '' if ref else ' (sans la prise pour comparer)'))
    for s, z in c.items():
        R.note('%-8s souffle constant %.0f dB (creux du souffle entre deux explosions : %.0f dB sous sa moyenne) | gazouillis %.2f%s' % (
            s, z['souffle'], -z['constance'], z['gazouillis'], ' (prise %.2f)' % z['gazouillis_prise'] if 'gazouillis_prise' in z else ''))


def interdits(rc):
    """les plages de la recette qui touchent des secondes a eviter (voix, chocs)"""
    if not rc:
        return []
    L = [e for l in (rc.get('charge', []), rc.get('leve', []), rc.get('souffle', []), rc.get('repos', []), rc.get('autre', {}).get('moteur', []), rc.get('autre', {}).get('roulement', [])) for e in l if 'meme' not in e]
    L += [dict(b, plages=[[b['de'], b['a']]]) for l in rc.get('bruits', {}).values() for b in l if 'de' in b]
    L += [dict(b, plages=[[t, t + b.get('apres', 0.08)] for t in at.battements(b)]) for l in rc.get('bruits', {}).values() for q in l if q['type'] == 'moyenne' for b in [q] + ([dict(q['corps'], s=q['s'])] if 'corps' in q else [])]
    return ['%s : la plage touche %.1f-%.1f s, a eviter' % (e['s'], x0, x1) for e in L for z in [e] + ([e['souffle']] if isinstance(e.get('souffle'), dict) else [])
            for x0, x1 in rc['prises'][z['prise']].get('a_eviter', []) if any(p < x1 and q > x0 for p, q in z['plages'])]


def fonds(P, R, rc, L, nom, dossier):
    """roulement, air : la boucle se referme, rien n'y revient, et c'est bien la prise"""
    fautes, c = [], {}
    rec = {e['s']: dict(e, grain=e.get('grain', 0.12)) for e in ((rc or {}).get('souffle', []) + (rc or {}).get('repos', []) + (rc or {}).get('autre', {}).get('roulement', []))}
    for q in L:
        y, e = P.sons[q['s']], rec.get(q['s'])
        cps = 1 / (e['grain'] if e else 0.12)
        o = {}
        if e and dossier:
            x = max(passages(rc, dossier, e, 1), key=lambda v: len(v[0]))[0]
            tx, ty = tranches(x, at.FE, 0.25), tranches(np.tile(y, 2), P.fe, 0.25)
            m = (np.array(at.TIERS) >= max(B, 1.3 * rc['prises'][e['prise']].get('passe_haut', 0))) & (np.array(at.TIERS) <= HAUT)
            d = (ty - tx)[m]
            d = d - d.mean()
            if np.abs(d).max() > 4:
                fautes.append('%s : tiers d’octave a %.1f dB de la prise' % (q['s'], np.abs(d).max()))
            x = signal.resample_poly(x, P.fe // 1000, at.FE // 1000)
            o = dict(claquement=claquements(x, P.fe, False)[0], coups=claquements(x, P.fe, False)[1], relief=relief(x, P.fe, False), motif=float('nan'), ecart=round(float(np.abs(d).max()), 1))
        c[q['s']], f = couture_de(y, P.fe, max(4, int(round(len(y) / P.fe * cps))), cps, o)
        fautes += [q['s'] + ' : ' + v for v in f]
        R.donnees.setdefault('fonds', {}).update(c)
    R.verdict(2, nom, not fautes, '; '.join(fautes) if fautes else ' ; '.join('%s : saut %.2f, motif %.2f, relief +%.1f / -%.1f dB%s' % (
        s, v['saut'], v['motif'], v['relief'], v['creux'], ', %.1f dB au plus de la prise' % v['prise']['ecart'] if 'ecart' in v['prise'] else '') for s, v in c.items()))


# ------------------------------------------------------------------ criteres 5 a 7 et 9 : dans le jeu

def rendre(P, sc):
    """le scenario joue par le vrai jeu : le son, en mono"""
    if not os.environ.get('CHROMIUM_PATH'):
        return None, 0
    with tempfile.TemporaryDirectory() as d:
        a, b = os.path.join(d, 'scenario.json'), os.path.join(d, 'rendu.wav')
        with open(a, 'w') as f:
            json.dump(dict(sc, moteur=P.type or 'electrique', vrais=P.voiture, fe=48000), f)      # circulation : une electrique arretee, qui se tait
        r = subprocess.run(['node', os.path.join(ICI, 'rendre.js'), ARBRE, a, b, '--paquet', P.chemin], capture_output=True, text=True, timeout=600)
        if r.returncode or not os.path.exists(b):
            print('              rendu impossible : ' + (r.stderr or r.stdout).strip()[-300:])
            return None, 0
        if P.voiture + ' : true' not in r.stdout:
            print('              LE JEU REFUSE LE PAQUET : ' + r.stdout.strip()[-300:])
            return None, -1
        return at.lire(b, 0, 1e9)[0], at.FE


def dans_le_jeu(P, T, R):
    """tous les regimes, pedale au plancher ou levee, dehors et dedans : niveaux et presence au telephone, contre la version 69"""
    ref = commun.lire_json(os.path.join(ICI, 'reference-v69.json'))
    V, D = ref['moteurs'][P.type], 2.6 if T.elec else 1.3                  # la duree d'un etat, mesure sans ses 0,45 premieres secondes ; un sifflement bat lentement
    N = np.exp(np.linspace(math.log(max(T.bas, 0.06 * T.haut)), math.log(T.haut * 0.99), 10))
    etats = [(n, c, i) for i in (0, 1) for c in (1, 0) for n in N] + [(P.n50, 0.25, 1)]
    points = [[k * D, dict(tours=n, charge=c, interieur=i, distance=0 if i else 2, vitesse=13.9 if k == len(etats) - 1 else 0, vitesseSol=13.9 if k == len(etats) - 1 else 0, sol=1, surface='piste', marche=1)]
              for k, (n, c, i) in enumerate(etats)]
    x, fe = rendre(P, dict(secondes=len(etats) * D, paliers=True, points=points))
    if x is None:
        for n, nom in ((5, 'charge'), (6, 'telephone'), (7, 'niveaux')):
            R.verdict(n, nom, False if fe < 0 else None, 'le jeu refuse ce paquet' if fe < 0 else 'il faut NODE_PATH et CHROMIUM_PATH : le paquet se juge joue par le jeu')
        return None
    z = [x[int((k * D + 0.45) * fe):int((k + 1) * D * fe) - 800] for k in range(len(etats))]
    A, S = [np.array([niveau(v, fe, tel) for v in z[:-1]]).reshape(2, 2, len(N)) for tel in (False, True)]   # [dehors, dedans][charge, leve][regime]
    h = signal.butter(2, 1000, 'highpass', fs=fe, output='sos')
    H = np.array([niveau(signal.sosfilt(h, v), fe) for v in z[:-1]]).reshape(A.shape) - A
    lire = lambda m: np.array([[np.interp(np.log(N), np.log(np.maximum(V[i + '-' + c]['tr'], 1)), V[i + '-' + c][m]) for c in ('charge', 'leve')] for i in ('dehors', 'dedans')])
    va, vt = lire('a'), lire('tel')
    R.donnees['jeu'] = dict(tr=N, niveau=A, telephone=S, v69=va, v69_telephone=vt, clarte=H[:, 0] - H[:, 1])
    ou = lambda d: '%s, %s, %d tr/min' % (('dehors', 'dedans')[d[0]], ('charge', 'pied leve')[d[1]], N[d[2]])
    p, cl = A[:, 0] - A[:, 1], np.median((H[:, 0] - H[:, 1])[:, N > 1.5 * max(T.bas, 0.06 * T.haut)])
    R.verdict(5, 'charge', bool(p.min() > 5.5 and p.max() < 9.5 and cl > 0.5) if T.listes.get('leve') or not T.elec else None,
              'pied au plancher : %.1f a %.1f dB de plus que pied leve (6 a 9 voulus) ; part au-dessus de 1 kHz : %+.1f dB (mediane, hors ralenti)' % (p.min(), p.max(), cl))
    d = S - vt
    R.verdict(6, 'telephone', bool(d.min() >= -3), 'au haut-parleur du telephone : %+.1f a %+.1f dB par rapport a la version 69 (le plus bas : %s)' % (d.min(), d.max(), ou(np.unravel_index(np.argmin(d), d.shape))))
    d = A - va
    ok, tx = bool(np.abs(d).max() <= 2.05), 'moteur : %+.1f a %+.1f dB de la version 69 (le plus loin : %s)' % (d.min(), d.max(), ou(np.unravel_index(np.argmax(np.abs(d)), d.shape)))
    fond = {'au ralenti': z[:-1][3 * len(N)], 'a 50 km/h': z[-1]} if not T.elec else {'a 50 km/h': z[-1]}
    ok2, tx2 = clignotants(P, R, fond, ref)
    R.verdict(7, 'niveaux', ok and ok2, tx + ' ; ' + tx2)
    for i, a in enumerate(('dehors', 'dedans')):
        for j, b in enumerate(('charge', 'leve')):
            R.note('%s %-6s %s' % (a, b, '  '.join('%d %+.1f/%+.1f' % (n, v, w) for n, v, w in zip(N, (A - va)[i, j], (S - vt)[i, j]))) + ('   (ecart en dB A / au telephone)' if i + j == 0 else ''))
    return N, A, S, va, vt


def niveaux_voisine(jouer, V=None):
    """la voiture d'a cote, a huit metres, aux allures de la reference : (dB A de son moteur seul, dB A du tout, au telephone)"""
    V, D = V or commun.lire_json(os.path.join(ICI, 'reference-v69.json'))['autre'], 1.6
    etats = [(v, r) for r in (0, 1) for v in V['v']]
    x, fe = jouer(dict(secondes=len(etats) * D, paliers=True, points=[[k * D, dict(tours=0, charge=0, interieur=0, marche=0, vitesse=0, vitesseSol=0, auto=dict(route=0, autre=dict(
        tours=850 + 95 * v, charge=0.55 if v > 1 else 0.2, distance=8, pan=0, vitesse=v * r)))] for k, (v, r) in enumerate(etats)]))
    if x is None:
        return None, None, None
    z = [x[int((k * D + D - 1.0) * fe):int((k + 1) * D * fe) - 800] for k in range(len(etats))]
    A = np.array([niveau(q, fe) for q in z]).reshape(2, -1)
    return A[0], A[1], np.array([niveau(q, fe, True) for q in z[len(V['v']):]])


def a_cote(P, R):
    """criteres 6 et 7 de la voiture d'a cote : a toutes ses allures, au niveau de la version 69"""
    V = commun.lire_json(os.path.join(ICI, 'reference-v69.json'))['autre']
    mo, tout, tel = niveaux_voisine(lambda sc: rendre(P, sc))
    if mo is None:
        for n, nom in ((6, 'telephone'), (7, 'niveaux')):
            R.verdict(n, nom, None, 'il faut NODE_PATH et CHROMIUM_PATH : le paquet se juge joue par le jeu')
        return
    a, t = tout - np.array(V['tout']), tel - np.array(V['tel'])
    R.donnees['jeu'] = dict(v=V['v'], moteur=mo, tout=tout, telephone=tel)
    R.verdict(6, 'telephone', bool(t.min() >= -3), 'au haut-parleur du telephone : %+.1f a %+.1f dB par rapport a la version 69' % (t.min(), t.max()))
    R.verdict(7, 'niveaux', bool(np.abs(a).max() <= 2.05), 'voiture d’a cote : %+.1f a %+.1f dB de la version 69' % (a.min(), a.max()))
    R.note('  '.join('%d m/s %+.1f/%+.1f' % (v, p, q) for v, p, q in zip(V['v'], a, t)) + '   (ecart en dB A / au telephone)')


def bandes(x, fe, fen):
    """niveau par tiers d'octave de 500 Hz a 8 kHz : le plus fort des instants de fen secondes, et la moyenne"""
    n = int(fen * fe)
    q = np.pad(x, n)
    i = np.arange(0, len(q) - n + 1, n // 4)[:, None] + np.arange(n)[None]
    f = np.fft.rfftfreq(n, 1 / fe)
    P = np.abs(np.fft.rfft(q[i] * np.hanning(n), axis=1)) ** 2
    G = np.array([10 * np.log10(P[:, (f >= c * 2 ** (-1 / 6)) & (f < c * 2 ** (1 / 6))].sum(1) + 1e-12) for c in at.TIERS if 500 <= c <= 8200])
    return G.max(1), 10 * np.log10((10 ** (G / 10)).mean(1))


def clignotants(P, R, fond, ref):
    """les bruits du clignotant, joues par le jeu moteur coupe, contre le moteur au ralenti et a 50 km/h (dedans), au telephone comme au casque"""
    noms = [n for n in ('clignotant', 'clignotant-fin', 'comodo', 'comodo-fin') if n in (P.meta.get('bruits') or {})]
    if 'clignotant' not in noms:
        return True, 'pas de clignotant dans ce paquet'
    x, fe = rendre(P, dict(secondes=0.5 + 2.0 * len(noms), points=[[0, dict(tours=0, charge=0, interieur=1, distance=0, vitesse=0, marche=0)]],
                           sons=[dict(t=0.3 + 0.5 * k, nom=noms[k // 4], volume=0.42) for k in range(4 * len(noms))]))
    ok, dit = True, []
    if x is None:
        return True, 'clignotant non mesure'
    for i, n in enumerate(noms):
        z = [x[int((0.28 + 0.5 * k) * fe):int((0.75 + 0.5 * k) * fe)] for k in range(4 * i, 4 * i + 4)]
        c = [crete50(v, fe) for v in z]
        s = {k: min(float((bandes(v, fe, 0.02)[0] - bandes(m, fe, 0.02)[1]).max()) for v in z) for k, m in fond.items()}
        R.donnees.setdefault('clignotant', {})[n] = dict(niveau=c, sort_du_moteur=s)
        dit.append('%s %.1f a %.1f dB A, sort du moteur de %s' % (n, min(c), max(c), ', '.join('%.0f dB %s' % (v, k) for k, v in s.items())))
        if n.startswith('clignotant'):
            v = ref['bruits'][n]['a']
            ok = ok and min(s.values()) >= 6 and max(c) < v + 3 and min(c) > v - 5
            dit[-1] += ' (version 69 : %.1f dB A)' % v
    return ok, ' ; '.join(dit)


def au_demarrage(P, T, R, fautes):
    """le demarreur joue par le jeu : a l'arrivee dans la boucle du ralenti, ni saut de hauteur ni saut de niveau"""
    q = P.meta['bruits']['demarrage'][0]
    y, fe = P.sons[q['s']] * q.get('gain', 1), q.get('fe', P.fe)
    p, fo = q.get('prise', len(y) / fe - 0.35), q.get('fondu', 0.3)
    f0 = T.bas * T.cyl / 120
    i = int(p * fe)
    f, net = hauteur(y[i - min(i, int(0.45 * fe)):i + int(0.1 * fe)], fe, f0, 0.12)     # juste avant que la boucle n'entre : le son est encore entier
    e, dit, ok = f / f0 - 1, [], abs(f / f0 - 1) < 0.03 and not fautes
    x, fj = rendre(P, dict(secondes=p + fo + 4.5, demarrer=0, interieur=0, points=[[0, dict(tours=T.bas, charge=0, interieur=0, distance=2, vitesse=0, marche=1)], [p + fo + 3, dict(tours=T.bas, charge=0, interieur=0, distance=2, vitesse=0, marche=1)],
                                                                      [p + fo + 3.02, dict(tours=T.bas, charge=0, interieur=0, distance=2, vitesse=0, marche=0)]]))
    if x is not None:
        t, l = suite_niveaux(x, fj, 0.2, 0.05)
        cale = np.median(l[(t > p + fo + 0.6) & (t < p + fo + 2.8)])
        av, rel = np.median(l[(t > p - 0.35) & (t < p)]) - cale, l[(t > p - 0.1) & (t < p + fo + 0.3)] - cale
        dit.append('dans le jeu : %+.1f dB juste avant le relais, %+.1f a %+.1f dB pendant' % (av, rel.min(), rel.max()))
        dit.append('demarreur %.1f dB A (version 69 : %.1f)' % (crete50(x[:int(p * fj)], fj), commun.lire_json(os.path.join(ICI, 'reference-v69.json'))['bruits']['demarrage']['a']))
        ok = ok and abs(av) < 2 and np.abs(rel).max() < 3
        R.donnees['demarrage'] = dict(hauteur_pc=e * 100, avant=av, pendant=[rel.min(), rel.max()])
    R.verdict(9, 'demarreur', bool(ok), 'au relais (%.2f s) : hauteur %+.1f %% du ralenti (nettete %.0f dB) ; %s' % (p, e * 100, net, ' ; '.join(dit + fautes)))


def bruits(P, T, R):
    """les bruits ponctuels : un depart et une fin propres"""
    pan, dit, fautes = [], [], []
    for nom, L in (P.meta.get('bruits') or {}).items():
        for q in L:
            y, fe = P.sons[q['s']], q.get('fe', P.fe)
            y = y * q.get('gain', 1)
            c = np.abs(y).max()
            i, bord = int(np.argmax(np.abs(y) > 0.1 * c)), max(abs(y[0]), abs(y[-1])) / c
            dit.append('%s %s : %.2f s, %.1f dB A (50 ms), premier son a %.1f ms, bords %.0f dB' % (nom, q['s'], len(y) / fe, crete50(y, fe), i / fe * 1000, 20 * math.log10(bord + 1e-6)))
            if bord > 0.03:
                fautes.append('%s %s : ne part pas de zero ou n’y finit pas' % (nom, q['s']))
            if nom.startswith(('clignotant', 'comodo')) and i / fe > 0.004:
                fautes.append('%s %s : %.0f ms de silence devant' % (nom, q['s'], i / fe * 1000))
            pan.append(dict(genre='spectre', titre=nom + ' ' + q['s'], x=y, fe=fe, fmin=40, fmax=fe * 0.46, haut=260, fen=0.04 if len(y) > fe else 0.006, traits=[(q[k], k) for k in ('prise',) if k in q]))
    R.donnees['bruits'] = dit
    if T and not T.elec and 'demarrage' in (P.meta.get('bruits') or {}):
        au_demarrage(P, T, R, fautes)
    elif dit:
        R.verdict(9, 'bruits', not fautes, '; '.join(fautes) or 'departs et fins propres')
    elif T and not T.elec:
        R.verdict(9, 'demarreur', None, 'pas de demarreur dans ce paquet')
    for v in dit:
        R.note(v)
    return pan


# ------------------------------------------------------------------ les images

def planches(P, T, dossier, vues, courbes, jeu, pan_bruits):
    import dessin
    os.makedirs(dossier, exist_ok=True)
    la = lambda n: os.path.join(dossier, P.nom + n)
    if pan_bruits:
        dessin.planche(la('-9-bruits.png'), P.nom + ' : bruits ponctuels', pan_bruits)
    pan = []
    for s in list(T.entrees if T else []) + [q['s'] for q in (P.meta.get('moteur') or {}).get('souffle', []) + (P.meta.get('moteur') or {}).get('repos', []) + (P.meta.get('autre') or {}).get('roulement', [])]:
        y, q = P.sons[s], (T.entrees if T else {}).get(s)
        pan.append(dict(genre='spectre', titre='%s : %s%.2f s ; la boucle, puis son retour au debut' % (s, '%.0f tr/min, ' % q['tr'] if q else '', len(y) / P.fe), x=np.concatenate([y, y[:int(0.4 * len(y))]]),
                        fe=P.fe, fmin=60, fmax=11000, haut=190, fen=0.03, traits=[(len(y) / P.fe, 'retour')]))
    if pan:
        dessin.planche(la('-2-boucles.png'), P.nom + ' : les boucles', pan)
    if not T:
        return
    pan = []
    for s, q in T.entrees.items():
        k, cps, cyc = T.allures(q)
        lag, v = motif(P.sons[s], cyc, cps)
        pan.append(dict(genre='courbes', titre='%s : ressemblance avec la suite de la boucle (1 = le meme morceau revient)' % s, haut=90, ylim=(-0.4, 1), series=[dict(x=lag / cps, y=v)], xnom='secondes'))
    dessin.planche(la('-2-motif.png'), P.nom + ' : motif qui revient', pan)
    pan = []
    for liste, x, rs, lv, fin, pal, dist, L, duree, bas in vues:
        tr = [(q['tr'], q['s'] if 'propre' not in q else '') for q in L if bas <= q['tr'] <= T.haut]
        pan += [dict(genre='spectre', titre='%s : montee lente de %d a %d tr/min, comme dans le jeu' % (liste, bas, T.haut), x=x, fe=P.fe, fmin=60, fmax=11000, haut=300, fen=0.05,
                     traits=[(math.log(n / bas) / math.log(T.haut / bas) * duree, s) for n, s in tr]),
                dict(genre='courbes', titre='niveau (dB A, 100 ms)', haut=170, xlog=True, xlim=(bas, T.haut), traits=tr, xnom='tr/min', series=[dict(nom='mesure', x=rs, y=lv, trait=1), dict(nom='courbe reguliere', x=rs, y=fin)]),
                dict(genre='courbes', titre='timbre : ecart (dB) d’un palier au suivant', haut=110, xlog=True, xlim=(bas, T.haut), traits=tr, series=[dict(x=pal[1:], y=dist)], ylim=(0, max(4, dist.max())))]
    dessin.planche(la('-3-montee.png'), P.nom + ' : montee lente', pan)
    if courbes:
        pan = [dict(genre='courbes', haut=170, xlog=True, titre='%s : la boucle jouee comme la prise a tourne, et la prise corrigee (tiers d’octave)' % s, xlim=(60, 10000),
                    series=[dict(nom='boucle', x=np.array(at.TIERS), y=ya), dict(nom='prise corrigee', x=np.array(at.TIERS), y=yb)], traits=[(200, '200 Hz'), (5000, '5 kHz')], ynom='dB') for s, ya, yb, m in courbes]
        dessin.planche(la('-4-fidelite.png'), P.nom + ' : fidelite a la prise', pan)
    if jeu:
        N, A, S, va, vt = jeu
        pan = [dict(genre='courbes', titre='%s, %s' % (a, quoi), haut=200, xlog=True, xlim=(N[0], N[-1]), xnom='tr/min', series=[dict(nom='charge', x=N, y=M[i, 0]), dict(nom='pied leve', x=N, y=M[i, 1]),
                    dict(nom='v69 charge', x=N, y=V[i, 0], trait=1), dict(nom='v69 pied leve', x=N, y=V[i, 1], trait=1)])
               for i, a in enumerate(('dehors', 'dedans')) for quoi, M, V in (('dB A', A, va), ('au haut-parleur du telephone, dB A', S, vt))]
        dessin.planche(la('-7-niveaux.png'), P.nom + ' : niveaux dans le jeu', pan)


def juger(P, a):
    R, rc = Rapport(), None
    chemin = a.get('recette') or os.path.join(ICI, 'recettes', P.voiture + '.json')
    if os.path.exists(chemin):
        rc = at.lire_recette(chemin)
    print('%s : %d octets (%.2f Mo), %d sons' % (P.chemin, P.taille, P.taille / 1048576, len(P.sons)))
    cr = max(np.abs(v).max() for v in P.sons.values())
    R.donnees.update(paquet=P.nom, taille=P.taille, crete=round(float(cr), 3))
    if cr >= 0.95 or P.taille > (300000 if P.voiture == 'circulation' else 1000000):
        R.verdict(0, 'paquet', False, 'crete %.3f (0,95 au plus), %d octets' % (cr, P.taille))
    M, A, T, dossier = P.meta.get('moteur'), P.meta.get('autre') or {}, None, a.get('prises')
    if M:
        T = Piste(P, rc, M, dict(charge=M['charge'], leve=M.get('leve')), P.cyl)
    elif A.get('moteur'):
        T = Piste(P, rc, dict(genre='explosion', ralenti=850, maxi=3500), dict(autre=A['moteur']), 4)
    vues = courbes = jeu = None
    if T:
        ref = dans_la_prise(T, dossier) if dossier and T.recettes else {}
        justesse(T, R)
        couture(T, R, ref)
    for nom, L in (('souffle', (M or {}).get('souffle')), ('repos', (M or {}).get('repos')), ('roulement', A.get('roulement'))):
        if L:
            fonds(P, R, rc, L, nom, dossier)
    if T:
        vues = croisements(T, R)
        courbes = fidelite(T, R, dossier)
        if M and not a.get('sans-jeu'):
            jeu = dans_le_jeu(P, T, R)
        elif A and not a.get('sans-jeu'):
            a_cote(P, R)
        proprete(T, R, ref)
    pan = bruits(P, T if M else None, R)
    if a.get('planches'):
        planches(P, T, a['planches'], vues, courbes, jeu, pan)
    if a.get('json'):
        with open(a['json'], 'w', encoding='utf8') as f:
            json.dump(R.donnees, f, ensure_ascii=False, indent=1, default=lambda v: v.tolist() if hasattr(v, 'tolist') else str(v))
    print('%s : %s' % (P.nom, 'tout est tenu' if not R.fautes else '%d critere(s) a revoir' % R.fautes))
    return R


def main():
    v, a, L = sys.argv[1:], {}, []
    while v:
        q = v.pop(0)
        if q in ('--prises', '--recette', '--planches', '--json', '--voiture'):
            a[q[2:]] = v.pop(0)
        elif q == '--sans-jeu':
            a['sans-jeu'] = True
        else:
            L.append(q)
    if not L:
        sys.exit(__doc__)
    sys.exit(1 if sum(juger(Paquet(q if q.endswith('.bin') else os.path.join(VOITURES, q + '-sons.bin'), a.get('voiture')), a).fautes for q in L) else 0)


if __name__ == '__main__':
    main()
