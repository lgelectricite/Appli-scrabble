"""Corniche, les vrais bruits : la bibliotheque qui change une prise de son en boucles de moteur.

Elle ne se lance pas : fabriquer.py et mesurer.py s'en servent. Le chemin d'un son, dans l'ordre :

  lire()            un passage d'une prise, en mono, a 48 000 Hz
  reparer()         les corrections propres a la prise : passe-haut, ronflement du secteur, courbe de timbre [[Hz, dB], ...]
  suivre_regime()   le regime a peu pres (peigne sur l'ordre d'allumage, meilleur chemin) : il sert a ecrire la recette
  suivre_raie()     le meme pour un moteur electrique : la raie la plus nette d'une bande
  phase_moteur()    le regime au plus juste : la phase du moteur, en cycles, echantillon par echantillon
  en_angle()        le meme son lu a angle constant : chaque cycle a le meme nombre d'echantillons, le regime ne bouge plus
  Reserve           les cycles d'une ou de plusieurs plages, prets a etre assembles (aplanir() en ote les lentes variations de niveau)
  etirer()          facultatif : change l'ecart entre les explosions sans changer leur timbre
  choisir_suite()   la mosaique : quels cycles, dans quel ordre, pour remplir la boucle sans motif qui revienne
  assembler()       les blocs mis bout a bout, en fondu la ou la couture s'entend le moins, retour au debut compris
  caler()           toutes les boucles d'une voiture commencent a la meme phase de l'ordre d'allumage
  tiers(), egaliser(), niveau_a()   le timbre par tiers d'octave, sa correction, le niveau tel que l'oreille le pese (dB A)
  effacer_fond()    un clic tire du bruit de la route : ce qui reste du fond apres (ou sans) la moyenne des battements

lire_recette() lit une recette et y ajoute les recettes communes (recettes/communs/) qui nomment cette voiture : les clignotants.

Un « cycle » : deux tours de vilebrequin (720 degres), toutes les explosions une fois. Pour un moteur electrique, un cycle est un
nombre choisi de periodes de la raie que l'on suit ; pour un fond sans moteur (roulement, air), un grain d'un dixieme de seconde. Tout le
reste est pareil.
Aucun tirage au sort n'echappe a la graine de la recette : deux fabrications donnent les memes octets.
"""
import json
import math
import os
import subprocess

import numpy as np
from scipy import fft, interpolate, ndimage, signal

FE = 48000                                     # cadence de travail


# ------------------------------------------------------------------ recettes

def lire_recette(chemin):
    """une recette, completee par les recettes communes (recettes/communs/*.json) dont « pour » nomme son id : leurs bruits (sauf ceux que la voiture
    decrit elle-meme), les prises d'ou ils viennent et leurs niveaux. Rien dans « communs » pour elle : la recette telle quelle"""
    with open(chemin, encoding='utf8') as f:
        rc = json.load(f)
    d = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'recettes', 'communs')
    for n in sorted(os.listdir(d)) if os.path.isdir(d) else []:
        if not n.endswith('.json'):
            continue
        with open(os.path.join(d, n), encoding='utf8') as f:
            c = json.load(f)
        if rc.get('id') not in c.get('pour', []):
            continue
        B, P, R = rc.setdefault('bruits', {}), rc.setdefault('prises', {}), rc.setdefault('reglage', {}).setdefault('bruits', {})
        pris = {q.get('s') for l in [rc.get('charge', []), rc.get('leve', []), rc.get('souffle', [])] + list(B.values()) for q in l}
        for nom in [k for k in c['bruits'] if k not in B]:
            B[nom] = c['bruits'][nom]
            for b in B[nom]:
                for p in [b['prise']] + ([b['corps']['prise']] if 'corps' in b else []):
                    if b['s'] in pris or P.get(p, c['prises'][p]) != c['prises'][p]:
                        raise ValueError('%s : « %s » ou sa prise porte deja ce nom dans la recette de %s' % (n, b['s'], rc['id']))
                    P[p] = c['prises'][p]
                R.pop(b['s'], None)            # un bruit commun se regle dans sa recette commune
                if b['s'] in c.get('reglage', {}).get('bruits', {}):
                    R[b['s']] = c['reglage']['bruits'][b['s']]
    return rc


def battements(b):
    """les secondes, dans la prise, des battements d'un bruit « moyenne »"""
    return b['instants'] if 'instants' in b else [b['premier'] + k * b['periode'] for k in b.get('choix', range(b.get('nombre', 1)))]


# ------------------------------------------------------------------ lecture

def sonde(chemin):
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channels:format=duration', '-of', 'json', chemin],
                       capture_output=True, text=True)
    j = json.loads(r.stdout)
    return int(j['streams'][0]['sample_rate']), int(j['streams'][0]['channels']), float(j['format']['duration'])


def lire(chemin, de, a, voie='moyenne', fe=FE):
    """de, a : secondes dans la prise. voie : 'moyenne', 'gauche' ou 'droite'. Rend (echantillons, seconde du premier)."""
    fp, voies, duree = sonde(chemin)
    de, a = max(0.0, de), min(duree, a)
    saut = ['-ss', '%.6f' % de]
    c = ['ffmpeg', '-v', 'error', '-nostdin'] + (saut if chemin.endswith('.wav') else []) + ['-i', chemin, '-map', '0:a:0', '-vn']
    c += ([] if chemin.endswith('.wav') else saut) + ['-t', '%.6f' % (a - de), '-f', 'f32le', '-']
    x = np.frombuffer(subprocess.run(c, capture_output=True, check=True).stdout, np.float32).astype(np.float64)
    x = x[:len(x) // voies * voies].reshape(-1, voies)
    x = x[:, 0] if voie == 'gauche' else x[:, min(1, voies - 1)] if voie == 'droite' else x.mean(1)
    if fp != fe:
        g = math.gcd(fp, fe)
        x = signal.resample_poly(x, fe // g, fp // g, window=('kaiser', 9.0))
    return x, de


# ------------------------------------------------------------------ timbre

def courbe(points, f):
    """[[Hz, dB], ...] -> dB aux frequences f : courbe douce en logarithme de la frequence, plate au-dela des deux bouts"""
    p = sorted(points)
    lx = np.log2(np.maximum(np.asarray(f, float), 1.0))
    if len(p) == 1:
        return np.full(lx.shape, float(p[0][1]))
    u, v = np.log2([q[0] for q in p]), [q[1] for q in p]
    return interpolate.PchipInterpolator(u, v)(np.clip(lx, u[0], u[-1]))


def egaliser(x, fe, points, boucle=False):
    """applique une courbe [[Hz, dB], ...] sans deplacer les phases ; boucle : la fin se rejoint au debut, le calcul est circulaire"""
    if points is None or len(points) == 0:
        return x
    m = 0 if boucle else int(0.12 * fe)
    z = x if boucle else np.pad(x, m)
    n = len(z) if boucle else fft.next_fast_len(len(z))
    X = np.fft.rfft(z, n)
    y = np.fft.irfft(X * 10 ** (courbe(points, np.fft.rfftfreq(n, 1 / fe)) / 20), n)
    return y if boucle else y[m:m + len(x)]


def reparer(x, fe, p):
    """corrections d'une prise : passe_haut (Hz), passe_bas (Hz), ronflement [Hz, ...] (raies fixes retirees), timbre [[Hz, dB], ...]"""
    if p.get('passe_haut'):
        x = signal.sosfiltfilt(signal.butter(2, p['passe_haut'], 'highpass', fs=fe, output='sos'), x)
    for f in p.get('ronflement', []):
        b, a = signal.iirnotch(f, f / 3.0, fe)
        x = signal.filtfilt(b, a, x)
    if p.get('passe_bas'):
        x = signal.sosfiltfilt(signal.butter(3, p['passe_bas'], 'lowpass', fs=fe, output='sos'), x)
    return egaliser(x, fe, p.get('timbre'))


def isoler(x, ph, p):
    """d'un vehicule electrique, surtout les raies que l'on suit : « isoler » [largeur, reste] garde tel quel ce qui est a moins de « largeur » (0.03 :
    3 %) d'une des « raies », et baisse le reste de « reste » dB. Cela se fait a hauteur constante (ph : la phase, en cycles), ou les raies sont droites"""
    l, reste = p['isoler']
    n, c = len(x), np.linspace(ph[0], ph[-1], len(x))
    y = ndimage.map_coordinates(x, [np.interp(c, ph, np.arange(n))], order=3, mode='nearest')
    m = fft.next_fast_len(2 * n)
    rang = np.arange(m // 2 + 1) * (n - 1) / m / (ph[-1] - ph[0]) / p['periodes']      # en multiples de la raie suivie
    e = np.min([np.abs(rang / k - 1) for k in p.get('raies', [1])], 0) / l
    g = reste * (0.5 - 0.5 * np.cos(np.pi * np.clip(e - 1, 0, 1)))
    y = np.fft.irfft(np.fft.rfft(y, m) * 10 ** (g / 20), m)[:n]
    return ndimage.map_coordinates(y, [np.interp(ph, c, np.arange(n))], order=3, mode='nearest')


def tenir(y, fe, hz, raies, part, large=0.3):
    """d'une boucle electrique, le tremblement des raies (hz et ses multiples « raies ») reduit de « part » (0 : rien, 1 : des notes parfaitement fixes).
    La prise garde les secousses du vehicule : jouees cinq fois plus lentement, en ville, elles feraient battre le niveau de plusieurs decibels.
    large : jusqu'ou, de part et d'autre d'une raie, en parts de hz ; plus loin, c'est le bruit du vehicule, on n'y touche pas"""
    n, Y = len(y), np.fft.rfft(y)
    for k in raies:
        c, l = int(round(k * hz * n / fe)), int(large * hz * n / fe)                # la raie tombe juste : la boucle compte un nombre entier de periodes
        w = np.clip((l - np.abs(np.arange(-l, l + 1))) / (0.25 * l), 0, 1)
        Z = np.zeros(n, complex)
        Z[np.arange(-l, l + 1) % n] = Y[c - l:c + l + 1] * w                      # la raie ramenee a zero : ce qu'elle a de vivant, c'est sa lente derive
        z = np.fft.ifft(Z)
        a, m = np.abs(z), np.sqrt(np.mean(np.abs(z) ** 2))
        p = np.angle(np.mean(z))
        v = (m * (np.maximum(a, 1e-3 * m) / m) ** (1 - part)) * np.exp(1j * (p + (1 - part) * np.angle(z * np.exp(-1j * p))))
        v *= m / np.sqrt(np.mean(np.abs(v) ** 2))
        Y[c - l:c + l + 1] = Y[c - l:c + l + 1] * (1 - w) + np.fft.fft(v)[np.arange(-l, l + 1) % n] * w
    return np.fft.irfft(Y, n)


def adoucir(y, cycles, ordres):
    """change la force de quelques raies d'une boucle fermee ; ordres : [[multiple du cycle, dB], ...]. Sur un six-cylindres, 3, 9 et 15 sont ce qui
    distingue une rangee de cylindres de l'autre"""
    Y, h = np.fft.rfft(y), np.arange(len(y) // 2 + 1) / cycles
    for o, d in ordres:
        Y *= 1 + (10 ** (d / 20) - 1) * np.clip((0.4 - np.abs(h - o)) / 0.15, 0, 1)
    return np.fft.irfft(Y, len(y))


def sources_aigus(e):
    """d'ou viennent les aigus d'une boucle quand ce n'est pas de sa propre prise : une source (« souffle »), ou deux (« et »)"""
    s = e.get('souffle')
    return ([s] + ([s['et']] if s.get('et') else [])) if isinstance(s, dict) else []


def egaliser_coups(y, cycles, cylindres, fe, limite, coupures=(500, 1200, 2000, 3500)):
    """une explosion ratee, ou bien trop forte, passe inapercue dans une prise ; dans une boucle, elle revient a chaque tour et l'on n'entend plus qu'elle.
    Chacune est ramenee a « limite » dB, au plus, de ce que donne d'habitude son cylindre (l'inegalite des cylindres entre eux, elle, reste). Bande par
    bande : c'est dans l'aigu qu'elle depasse, et le niveau d'ensemble, que fait le grave, n'en dit rien"""
    n, q = len(y), cycles * cylindres
    z = np.fft.irfft(np.fft.rfft(y) * poids_a(np.fft.rfftfreq(n, 1 / fe)), n) ** 2
    z = ndimage.uniform_filter1d(z, int(0.005 * fe), mode='wrap')
    p0 = int(np.argmin(ndimage.uniform_filter1d(z[:n // q * q].reshape(q, -1).mean(0), 5, mode='wrap')))      # on coupe dans le creux entre deux explosions
    b = np.round(p0 + np.arange(q + 1) * n / q).astype(int)
    c = (b[:-1] + b[1:]) / 2
    x, r = np.concatenate([c - n, c, c + n]), np.zeros(n)
    for v in partager(np.tile(y, 3), fe, coupures):
        v = v[n:2 * n]                                      # la boucle est fermee : le tour du milieu
        for _ in range(4):                                  # le coup ne tombe pas au milieu de sa place : on s'en approche en quelques fois
            z = ndimage.uniform_filter1d(v ** 2, int(0.005 * fe), mode='wrap')
            e = np.array([10 * np.log10(np.take(z, np.arange(d, f), mode='wrap').max() + 1e-15) for d, f in zip(b[:-1], b[1:])])
            m = np.array([np.median(e[i::cylindres]) for i in range(cylindres)])[np.arange(q) % cylindres]
            v = v * 10 ** (interpolate.PchipInterpolator(x, np.tile(np.clip(e, m - limite, m + limite) - e, 3))(np.arange(n)) / 20)
        r += v
    return r


def tourner(y, cycles, de, jusqu_a):
    """avance de « de » cycle le grave d'une boucle fermee (ses raies sous « jusqu_a » fois la cadence des cycles), sans toucher au reste. Le grave de deux
    boucles peut etre a contretemps alors que leurs explosions tombent ensemble : entre les deux, il s'annule"""
    Y, k = np.fft.rfft(y), np.arange(len(y) // 2 + 1)
    return np.fft.irfft(Y * np.where(k < jusqu_a * cycles, np.exp(2j * np.pi * k * de / cycles), 1), len(y))


def meler(L, nc, fe, de):
    """plusieurs chaines tirees de la meme courte reserve, melees a force egale au-dessus de « de » Hz : ce que tous les cycles ont en commun reste entier,
    et le reste, le bruit, n'est plus jamais deux fois le meme (seule, chaque chaine rejouerait sa reserve a chaque tour). En dessous, la premiere chaine
    seule : les raies du moteur, d'une chaine a l'autre, ne tombent pas pareil, et battraient"""
    n = len(L[0])
    c = np.mean([y.reshape(-1, nc).mean(0) for y in L], 0)
    m = np.tile(c, n // nc) + sum(y - np.tile(c, n // nc) for y in L) / math.sqrt(len(L))
    x = np.clip(np.log2(np.maximum(np.fft.rfftfreq(n, 1 / fe), 1e-3) / de) * 1.5 + 0.5, 0, 1)
    return np.fft.irfft(np.fft.rfft(L[0]) * np.cos(np.pi / 2 * x) ** 2 + np.fft.rfft(m) * np.sin(np.pi / 2 * x) ** 2, n)


def poids_a(f):
    """courbe de ponderation A (gain en amplitude, 1 a 1 000 Hz) : comment l'oreille pese les frequences"""
    f2 = np.maximum(np.asarray(f, float), 1e-3) ** 2
    r = 12194.0 ** 2 * f2 ** 2 / ((f2 + 20.6 ** 2) * np.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194.0 ** 2))
    return r * 10 ** (2.0 / 20)


def db(v):
    return 20 * np.log10(np.maximum(np.abs(v), 1e-12))


def niveau_a(x, fe):
    """niveau efficace pondere A, en dB sous la pleine echelle (le son entier, vu comme une boucle)"""
    X = np.fft.rfft(x)
    P = (np.abs(X) * poids_a(np.fft.rfftfreq(len(x), 1 / fe))) ** 2
    return 10 * np.log10(max(2 * P[1:].sum() / len(x) ** 2, 1e-24))


TIERS = [50 * 2 ** (k / 3) for k in range(24)]  # 50 Hz a 10 160 Hz


def tiers(x, fe):
    """niveau de chaque tiers d'octave (dB), le son entier vu comme une boucle ; NaN la ou il n'y a pas de quoi mesurer"""
    f = np.fft.rfftfreq(len(x), 1 / fe)
    P = 2 * np.abs(np.fft.rfft(x)) ** 2 / len(x) ** 2
    r = []
    for c in TIERS:
        m = (f >= c * 2 ** (-1 / 6)) & (f < c * 2 ** (1 / 6))
        r.append(10 * np.log10(P[m].sum() + 1e-24) if m.sum() >= 1 and c * 2 ** (1 / 6) < fe / 2 else np.nan)
    return np.array(r)


def partager(y, fe, coupures):
    """le son coupe en bandes dont la somme redonne exactement le son (pentes douces d'une demi-octave)"""
    n = len(y)
    m = min(n, int(0.05 * fe))
    z = np.pad(y, m, mode='reflect')
    F, f = np.fft.rfft(z), np.maximum(np.fft.rfftfreq(len(z), 1 / fe), 1e-3)
    bas = [np.zeros(len(f))]
    for c in coupures:
        u = np.clip(np.log2(f / c) * 2 + 0.5, 0, 1)
        bas.append(0.5 + 0.5 * np.cos(np.pi * u))
    bas.append(np.ones(len(f)))
    return [np.fft.irfft(F * (bas[k + 1] - bas[k]), len(z))[m:m + n] for k in range(len(coupures) + 1)]


# ------------------------------------------------------------------ les clics

def peser(A, fe, m, n, coupures=(900, 1800, 3500, 7000, 12000)):
    """moyenne de battements cales (une ligne chacun) ou chacun pese, bande par bande, selon le bruit qui l'entoure : avant l'echantillon m, et n
    echantillons plus loin. Un camion qui passe sur un battement ne gate plus les autres"""
    B = [partager(y, fe, coupures) for y in A]
    out = np.zeros(len(A[0]))
    for k in range(len(coupures) + 1):
        z = np.array([q[k] for q in B])
        w = 1 / np.maximum(np.maximum((z[:, :m - int(0.004 * fe)] ** 2).mean(1), (z[:, m + n:] ** 2).mean(1)), 1e-16)
        out += (w[:, None] * z).sum(0) / w.sum()
    return out


def effacer_fond(y, fe, m, autres=None):
    """ote d'un bruit bref ce qui reste du fond (filtre de Wiener, cadres de 5 ms tous les tiers de milliseconde). Le fond : ce que chaque frequence
    porte avant l'echantillon m. Le bruit : l'energie qui depasse deux fois ce fond. autres : des battements cales sur celui-ci ; leur energie moyenne dit mieux
    ou est le bruit que l'energie d'un seul"""
    N = 2 * int(round(fe * 0.00267))
    H = N // 16
    w = np.sin(np.pi * (np.arange(N) + .5) / N)

    def cadres(v):
        return np.fft.rfft(np.lib.stride_tricks.sliding_window_view(np.pad(v, N), N)[::H] * w)
    Y = cadres(y)
    c = np.arange(len(Y)) * H - N / 2          # le milieu de chaque cadre, en echantillons de y
    calme = (c > 0.005 * fe) & (c < m - 0.007 * fe)
    fond = lambda P: np.median(P[calme], axis=0) / math.log(2) + 1e-20
    doux = lambda E: np.maximum(ndimage.gaussian_filter(E, (2.0, 1.0)), 0)
    P = np.abs(Y) ** 2
    b = fond(P)
    if autres is None:
        E = doux(P - 2 * b)
    else:
        Q = [np.abs(cadres(v)) ** 2 for v in autres]
        f = [fond(q) for q in Q]
        s = sum(1 / v for v in f)
        E = doux(sum((q - 2 * v) / v for q, v in zip(Q, f)) / s)
        k = (c > m - 0.001 * fe) & (c < m + 0.012 * fe)                   # ce battement-ci : plus fort ou plus faible que la moyenne
        E = E * max(0.0, ((P - b) * E / b ** 2)[k].sum() / ((E / b) ** 2)[k].sum())
    Z = np.fft.irfft(Y * (E / (E + b)), N) * w
    out, p = np.zeros(len(Y) * H + N), np.zeros(len(Y) * H + N)
    for i in range(len(Y)):
        out[i * H:i * H + N] += Z[i]
        p[i * H:i * H + N] += w ** 2
    return (out / np.maximum(p, 1e-6))[N:N + len(y)]


def _lisser(v, sig):
    return ndimage.gaussian_filter1d(v, sig, mode='nearest', truncate=4) if sig > 0.3 else v


# ------------------------------------------------------------------ regime et phase

def suivre_regime(x, fe, cylindres, rmin, rmax, t0=0.0, fen=0.28, pas=0.04, fmax=2000.0, peine=0.35):
    """regime par peigne : l'ordre d'allumage et ses multiples doivent sortir du fond, les creux entre eux rester vides.
    Rend (secondes, tr/min, nettete en dB). Sert a ecrire le guide d'une recette : a verifier a l'image (octave !)."""
    q = max(1, int(fe // 6000))
    y = signal.decimate(x, q, ftype='fir') if q > 1 else x
    fr = fe / q
    n, h, nf = int(fen * fr), int(pas * fr), 16384
    nt, w, df = 1 + (len(y) - n) // h, np.hanning(n), fr / nf
    lim = int(fmax * 1.06 / df)
    M = np.stack([np.abs(np.fft.rfft(y[i * h:i * h + n] * w, nf))[:lim] for i in range(nt)]) / (n / 4)
    G = 20 * np.log10(M + 1e-8)
    k = max(3, int(90 / df / 4)) | 1
    fond = np.repeat(ndimage.percentile_filter(G[:, ::4], 45, size=(1, k), mode='nearest'), 4, axis=1)[:, :lim]
    W = ndimage.maximum_filter1d(np.clip(G - fond, -3, 26), 3, axis=1)
    GL, mx = ndimage.maximum_filter1d(G, 5, axis=1), G[:, int(18 / df):int(450 / df)].max(1)
    R = np.exp(np.arange(math.log(rmin), math.log(rmax), 0.005))
    C = np.zeros((nt, len(R)))
    for j, r in enumerate(R):
        f = r / 120 * cylindres
        K = np.arange(1, 15)
        K = K[K * f < fmax]
        w = 1 / np.sqrt(K)
        i, im = np.round(K * f / df).astype(int), np.round((K - 0.5) * f / df).astype(int)
        c = (W[:, i] * w).sum(1) / w.sum() - 0.15 * (W[:, im] * w).sum(1) / w.sum()
        if len(K) >= 4:                        # deux fois trop lent : une raie sur deux manque
            c -= 0.6 * np.maximum(0, (W[:, i[1::2]] * w[1::2]).sum(1) / w[1::2].sum() - (W[:, i[0::2]] * w[0::2]).sum(1) / w[0::2].sum())
        c += 0.18 * np.clip(np.maximum(GL[:, i[0]], GL[:, min(lim - 1, int(round(2 * f / df)))] - 9) - mx, -30, 0)
        C[:, j] = c
    km = max(3, int(np.ceil(6000 * pas / 900 / 0.005)))
    V, B = C[0].copy(), np.zeros((nt, len(R)), np.int16)
    for t in range(1, nt):
        b, a = np.full(len(R), -1e9), np.zeros(len(R), np.int16)
        for d in range(-km, km + 1):
            s = np.full(len(R), -1e9)
            if d > 0:
                s[d:] = V[:-d]
            elif d < 0:
                s[:d] = V[-d:]
            else:
                s[:] = V
            s -= peine * abs(d)
            m = s > b
            b[m], a[m] = s[m], d
        V, B[t] = b + C[t], a
    j, ch = int(V.argmax()), np.zeros(nt, int)
    for t in range(nt - 1, -1, -1):
        ch[t] = j
        j -= B[t][j]
    return t0 + (np.arange(nt) * h + n / 2) / fr, R[ch], C[np.arange(nt), ch]


def suivre_raie(x, fe, fmin, fmax, t0=0.0, fen=0.12, pas=0.04, peine=0.5):
    """la hauteur (Hz) de la raie la plus nette entre fmin et fmax : le sifflement d'un moteur electrique. Rend (secondes, Hz, nettete en dB)"""
    n, h, nf = int(fen * fe), int(pas * fe), 1 << 17
    nt = 1 + (len(x) - n) // h
    f = np.exp(np.arange(math.log(fmin), math.log(fmax), 0.002))
    w, i = np.hanning(n), f * nf / fe
    G = np.stack([np.interp(i, np.arange(nf // 2 + 1), 20 * np.log10(np.abs(np.fft.rfft(x[k * h:k * h + n] * w, nf)) + 1e-9)) for k in range(nt)])
    C = np.clip(G - ndimage.median_filter(G, size=(1, min(len(f), int(0.25 / 0.002)) | 1), mode='nearest'), -3, 30)
    V, B, km = C[0].copy(), np.zeros((nt, len(f)), np.int16), 40          # 8 % par pas au plus
    for t in range(1, nt):
        b, a = V.copy(), np.zeros(len(f), np.int16)
        for d in range(-km, km + 1):
            s = np.full(len(f), -1e9)
            s[max(0, d):len(f) + min(0, d)] = V[max(0, -d):len(f) - max(0, d)] - peine * abs(d)
            m = s > b
            b[m], a[m] = s[m], d
        V, B[t] = b + C[t], a
    j, ch = int(V.argmax()), np.zeros(nt, int)
    for t in range(nt - 1, -1, -1):
        ch[t] = j
        j -= B[t][j]
    return t0 + (np.arange(nt) * h + n / 2) / fe, f[ch], C[np.arange(nt), ch]


def phase_moteur(x, fe, guide, t0, ordres, bandes=(0.45, 0.3, 0.2), lisse=(0.12, 0.08, 0.06), fmax=2600.0):
    """La phase, en cycles, de chaque echantillon de x (t0 : la seconde du premier).
    guide : [[seconde, cycles par seconde], ...], a 8 % pres. ordres : les multiples du cycle a suivre (4, 8, 12... pour un quatre-cylindres).
    Chaque raie, ramenee a zero par la phase du moment, dit de combien elle derive ; on fait la moyenne de ces derives en donnant
    plus de poids aux raies hautes (plus precises) et a celles qui sortent du bruit ; trois tours, de plus en plus serres."""
    q = max(1, int(fe // 6000))
    y = signal.decimate(x, q, ftype='fir') if q > 1 else x
    fr = fe / q
    y = y - y.mean()
    n = len(y)
    g = np.asarray(guide, float)
    f = np.interp(t0 + np.arange(n) / fr, g[:, 0], g[:, 1])
    phi = np.cumsum(f) / fr
    h = max(1, int(fr / 500))
    nb, fb = n // h, fr / h
    tb = (np.arange(nb) + 0.5) * h - 0.5

    def ramener(m):
        return (y * np.exp(-2j * np.pi * m * phi))[:nb * h].reshape(nb, h).mean(1)

    def doux(z, s):
        return _lisser(z.real, s) + 1j * _lisser(z.imag, s)

    for tour, (b, L) in enumerate(zip(bandes, lisse)):
        B = min(max(b * float(np.median(f)), 1.2), (8.0, 6.0, 4.0)[tour])
        sig = fb / (2 * np.pi * B)
        num, den = np.zeros(nb), np.zeros(nb)
        for m in [m for m in ordres if m * f.max() < fmax][:(4, 8, 99)[tour]]:
            z = doux(ramener(m), sig)
            bruit = sum(_lisser(np.abs(doux(ramener(m + e), sig)) ** 2, fb * 0.15) for e in (-0.5, 0.5)) / 2
            s = np.clip(np.abs(z) ** 2 / (bruit + 1e-20) - 1, 0, 200)
            w = m * m * s / (1 + s / 20.0)
            w = np.minimum(w[1:], w[:-1])
            num[1:] += w * np.angle(z[1:] * np.conj(z[:-1])) / (2 * np.pi * m)
            den[1:] += w
        num, den = _lisser(num, L * fb), _lisser(den, L * fb)
        lim = 0.1 * np.interp(tb, np.arange(n), f) / fb
        d = np.clip(np.where(den > 0, num / np.maximum(den, 1e-12), 0), -lim, lim)
        phi = phi + np.interp(np.arange(n), tb, np.cumsum(d))
        f = np.gradient(phi) * fr
    ph = np.interp(np.arange(len(x)) / q, np.arange(n), phi)
    m = (n - 1) * q
    if len(x) > m + 1:
        ph[m:] = phi[-1] + np.arange(len(x) - m) * f[-1] / fe
    return ph


def en_angle(x, fe, ph, nc, c0, c1, sur=3):
    """x relu a angle constant : nc echantillons par cycle, du cycle c0 au cycle c1. On lit d'abord « sur » fois plus fin, puis on ramene a nc :
    ainsi l'aigu ne se perd pas dans les passages ou le moteur tourne moins vite que les autres."""
    n, marge, m = int(round((c1 - c0) * nc)), 64, nc * sur
    i = np.interp(c0 + (np.arange((n + 2 * marge) * sur) - marge * sur) / m, ph, np.arange(len(ph)))
    a, b = int(max(0, i[0] - 2000)), int(min(len(x), i[-1] + 2000))
    z, f = x[a:b], np.diff(ph[a:b]) * fe
    fc = min(0.46 * m * np.percentile(f, 1), 0.47 * fe)
    if fc < 0.45 * fe:
        z = signal.fftconvolve(z, signal.firwin(255, fc, fs=fe, window=('kaiser', 8.0)), 'same')
    y = ndimage.map_coordinates(z, [i - a], order=5, mode='nearest')
    if sur > 1:
        y = signal.resample_poly(y, 1, sur, window=('kaiser', 9.0))
    return y[marge:marge + n]


# ------------------------------------------------------------------ la reserve de cycles

class Reserve:
    """Des cycles tous a la meme longueur (nc echantillons), pris dans une ou plusieurs plages d'une prise.
    y : les echantillons, plage apres plage, chacune avec un cycle de marge a chaque bout ; debut[i] : le premier echantillon du cycle i ;
    reste[i] : combien de cycles se suivent a partir de i ; regime[i] (tr/min) et seconde[i] : d'ou il vient"""

    def __init__(self, nc, fe):
        self.nc, self.fe, self.y = nc, fe, np.zeros(0)
        self.debut, self.reste, self.regime, self.seconde, self.plage = [], [], [], [], []

    def ajouter(self, y, regimes, secondes):
        n, base, k = len(regimes), len(self.y), len(set(self.plage))
        for i in range(n):
            self.debut.append(base + (i + 1) * self.nc)
            self.reste.append(n - i)
            self.regime.append(regimes[i])
            self.seconde.append(secondes[i])
            self.plage.append(k)
        self.y = np.concatenate([self.y, y])

    def finir(self):
        for c in ('debut', 'reste', 'regime', 'seconde', 'plage'):
            setattr(self, c, np.array(getattr(self, c)))
        return self

    def cycles(self):
        return np.stack([self.y[d:d + self.nc] for d in self.debut])

    def moyen(self):
        return self.cycles().mean(0)

    def pareil(self, y, nc=None):
        """la meme reserve, d'autres echantillons (meme decoupage en plages)"""
        r = Reserve(nc or self.nc, self.fe)
        r.y, r.reste, r.regime, r.seconde, r.plage = y, self.reste, self.regime, self.seconde, self.plage
        r.debut = self.debut if nc is None else np.round(self.debut * (nc / self.nc)).astype(int)
        return r


def decalage(ref, m, cylindres=None, fe=None, bande=None):
    """de combien d'echantillons faire tourner le cycle moyen m pour qu'il ressemble le plus a ref (memes longueurs)"""
    A, B = np.fft.rfft(ref), np.fft.rfft(m)
    if bande is not None:
        f = np.fft.rfftfreq(len(ref), 1 / fe)
        w = (f >= bande[0]) & (f <= bande[1])
        A, B = A * w, B * w
    c = np.fft.irfft(A * np.conj(B), len(ref))
    k = int(np.argmax(c))
    return k, float(c[k] / (np.sqrt((np.abs(A[1:]) ** 2).sum() * (np.abs(B[1:]) ** 2).sum()) * 2 / len(ref) + 1e-20))


def reserver(prises, dossier, nom, plages, nc, fe, cylindres, tourne=0.0, cps=None, garder=None):
    """La reserve des cycles des plages [[de, a], ...] (secondes) d'une prise. tourne : decalage commun, en cycles (voir caler()).
    cps : rien a suivre (roulement, air), un « cycle » n'est qu'un grain de 1/cps seconde.
    garder : [bas, haut], ne garde que les cycles de cette tranche de regime (une longue plage peut alors tout balayer).
    Le regime est en tr/min ; pour un moteur electrique (prise a « periodes »), en Hz de la raie suivie."""
    p = prises[nom]
    r = Reserve(nc, fe)
    par = p.get('periodes', 120.0)             # regime / par = cycles par seconde
    premier = None
    for de, a in plages:
        x, t0 = lire(dossier + '/' + p['fichier'], de - 0.6, a + 0.6, p.get('voie', 'moyenne'))
        if cps:
            ph = np.arange(len(x)) * cps / FE
        else:
            ph = phase_moteur(x, FE, [[t, v / par] for t, v in p['regime']], t0, multiples(p, cylindres), fmax=p.get('fmax', 2600.0))
        x = reparer(x, FE, p)
        if p.get('isoler') and not cps:
            x = isoler(x, ph, p)
        ca, cb = np.interp([de - t0, a - t0], np.arange(len(x)) / FE, ph)
        c0 = math.ceil(ca - tourne) + tourne
        n = int(cb - c0)
        if n < 1:
            continue
        if premier is not None and n >= 2 and not cps:                    # meme cylindre en tete que dans la premiere plage
            m = en_angle(x, FE, ph, nc, c0, c0 + n).reshape(n, nc).mean(0)
            k, _ = decalage(premier, m, bande=(60, 1500), fe=fe)
            k = (k + nc // 2) % nc - nc // 2
            c0 -= k / nc
            if c0 < ca - 0.02:
                c0 += 1
            n = int(cb - c0 + 0.02)
        if n < 1:
            continue
        y = en_angle(x, FE, ph, nc, c0 - 1, c0 + n + 1)
        reg = par / np.diff(np.interp(c0 + np.arange(n + 1), ph, np.arange(len(x)) / FE))
        t = np.interp(c0 + np.arange(n + 1), ph, t0 + np.arange(len(x)) / FE)
        if premier is None:
            premier = y[nc:-nc].reshape(n, nc).mean(0)
        bon = np.ones(n, bool) if garder is None else (reg >= garder[0]) & (reg <= garder[1])
        i = 0
        while i < n:                           # chaque suite de cycles gardes devient une plage
            if not bon[i]:
                i += 1
                continue
            j = i
            while j < n and bon[j]:
                j += 1
            r.ajouter(y[i * nc:(j + 2) * nc], reg[i:j], t[i:j])
            i = j
    return r.finir()


def multiples(p, cylindres):
    """les multiples du cycle que l'on suit : l'ordre d'allumage et ses harmoniques, ou les raies d'un moteur electrique"""
    if p.get('periodes'):
        return [int(p['periodes'] * k) for k in p.get('raies', [1])]
    return [cylindres * k for k in range(1, 30)]


def aplanir(r, secondes=0.25, limite=9.0, cible=None):
    """Ote les variations lentes, frequence par frequence (chaque harmonique de l'allumage pour son compte) : la montee en regime qui traverse
    les resonances, la voiture qui s'eloigne. Le niveau de chaque harmonique devient constant, et sa phase aussi : sans cela, le fondamental de la
    fin d'une montee arrive a contretemps de celui du debut, et le grave se creuse a chaque retour de boucle.
    Ce qui change d'un cycle a l'autre, plus rapide, reste : c'est la vie du moteur."""
    morceaux = [r.y[r.debut[i[0]] - r.nc:r.debut[i[-1]] + 2 * r.nc] for i in (np.where(r.plage == k)[0] for k in np.unique(r.plage))]
    y = np.zeros(len(r.y))
    for k, z in zip(np.unique(r.plage), _aplanir(morceaux, r.nc, r.fe, secondes, limite, cible)):
        a = r.debut[np.where(r.plage == k)[0][0]] - r.nc
        y[a:a + len(z)] = z
    return r.pareil(y)


def aplanir_boucle(y, nc, fe, secondes=0.25, limite=6.0):
    """le meme, sur une boucle fermee : elle est vue trois fois de suite, on garde celle du milieu. Sa fin rejoint en fondu celle de la premiere, qui
    coule dans le debut que l'on garde : une raie peu nette peut avoir tourne d'une copie a la suivante"""
    n, l = len(y), min(2 * nc, len(y) // 4)
    z, u = _aplanir([np.tile(y, 3)], nc, fe, secondes, limite, None)[0], 0.5 - 0.5 * np.cos(np.pi * (np.arange(l) + 0.5) / l)
    z[2 * n - l:2 * n] += (z[n - l:n] - z[2 * n - l:2 * n]) * u
    return z[n:2 * n]


def _aplanir(morceaux, nc, fe, secondes, limite, cible):
    n = int(round(max(4, math.ceil(0.12 * fe / nc)) * nc / 4)) * 4        # fenetre : quatre cycles au moins, on y separe les demi-ordres
    h, w = n // 4, np.sqrt(0.5 - 0.5 * np.cos(2 * np.pi * (np.arange(n) + 0.5) / n))
    f = np.fft.rfftfreq(n, 1 / fe)
    ordre = fe / nc / f[1]                     # un ordre du cycle, en cases du spectre
    S, P, C, sig = [], [], [], max(0.5, secondes * fe / h)
    # largeur du lissage : un ordre dans le grave (chaque raie a part), un huitieme de la frequence dans l'aigu (du souffle)
    larg = np.maximum(0.5 * ordre, np.arange(len(f)) / 16.0)
    lo, hi = np.maximum(0, np.round(np.arange(len(f)) - larg)).astype(int), np.minimum(len(f), np.round(np.arange(len(f)) + larg + 1)).astype(int)
    K = int(min(1500.0, 0.4 * fe) / (fe / nc))                            # les ordres dont la phase se suit : au-dela, c'est du bruit
    onde = np.exp(-2j * np.pi * np.arange(n)[:, None] * np.arange(1, K + 1)[None] / nc)
    for z in morceaux:
        m = min(math.ceil(n / nc), len(z) // nc) * nc                     # aux bords, ses propres cycles se repetent : un miroir renverserait les phases
        q = np.concatenate([np.tile(z[:m], -(-n // m))[-n:], z, np.tile(z[-m:], -(-n // m))[:n]])
        nt = 1 + (len(q) - n) // h
        T = q[np.arange(nt)[:, None] * h + np.arange(n)[None]] * w
        A = np.fft.rfft(T, axis=1)
        c = np.concatenate([np.zeros((nt, 1)), np.cumsum(np.abs(A) ** 2, 1)], 1)
        S.append(A)
        P.append(ndimage.gaussian_filter1d((c[:, hi] - c[:, lo]) / (hi - lo), sig, axis=0, mode='nearest'))
        C.append((T @ onde) * np.exp(-2j * np.pi * (np.arange(nt)[:, None] * h - n) * np.arange(1, K + 1)[None] / nc))      # chaque ordre, ramene a zero
    if cible is None:                          # le spectre moyen, chaque instant comptant autant (dB A), qu'il soit fort ou faible
        a = poids_a(f) ** 2
        cible = np.mean(np.concatenate([(p / ((p * a).sum(1, keepdims=True) + 1e-20))[3 if len(p) > 8 else 0:-3 if len(p) > 8 else None] for p in P]), 0)
        cible = cible * np.mean(np.concatenate([(p * a).sum(1) for p in P]))
    G = 10 ** (limite / 20)
    # la phase lente de chaque ordre, et sa nettete : part de l'ordre qui tient d'une fenetre a l'autre
    doux = [ndimage.gaussian_filter1d(c.real, sig, axis=0, mode='nearest') + 1j * ndimage.gaussian_filter1d(c.imag, sig, axis=0, mode='nearest') for c in C]
    nettete = [np.abs(d) ** 2 / (ndimage.gaussian_filter1d(np.abs(c) ** 2, sig, axis=0, mode='nearest') + 1e-30) for c, d in zip(C, doux)]
    ref = sum((d / (np.abs(d) + 1e-20) * t).sum(0) for d, t in zip(doux, nettete))
    rang = np.round(np.arange(len(f)) / ordre).astype(int)                # l'ordre dont chaque case du spectre depend
    sortie = []
    for z, A, p, d, t in zip(morceaux, S, P, doux, nettete):
        g = np.clip(np.sqrt(cible[None] / (p + 1e-20)), 1 / G, G)
        e = np.unwrap(np.angle(d * np.conj(ref)), axis=0)
        e = (e - 2 * np.pi * np.round(np.median(e, 0) / (2 * np.pi))) * np.clip((t - 0.5) / 0.3, 0, 1)
        e = np.concatenate([np.zeros((len(e), 1)), e, np.zeros((len(e), 1))], 1)[:, np.minimum(rang, K + 1)]
        q = np.zeros(len(z) + 2 * n + n)
        for i, v in enumerate(np.fft.irfft(A * g * np.exp(-1j * e), n, axis=1) * w):
            q[i * h:i * h + n] += v / 2
        sortie.append(q[n:n + len(z)])
    return sortie


def etirer(r, nc2, cylindres, grave=None):
    """change l'ecart entre les explosions (nc -> nc2 echantillons par cycle) sans changer leur timbre : chaque explosion est decoupee
    en fondu, puis reposee a sa nouvelle place. C'est ainsi qu'un vrai moteur change de regime : les resonances ne bougent pas.
    grave (Hz) : au-dessus, le bruit du moteur ne s'interrompt pas entre deux explosions : chacune garde en entier ce qui l'entoure dans la prise,
    et ce qui manque jusqu'a la suivante se prend entre deux explosions d'un autre cycle. Sinon l'on entend des coups detaches sur du silence"""
    nc, P, Q = r.nc, r.nc / cylindres, nc2 / cylindres
    m = r.moyen()
    e = ndimage.gaussian_filter1d((egaliser(m, r.fe, [[f, 20 * math.log10(poids_a(f))] for f in (60, 120, 250, 500, 1000, 2000, 4000, 8000)], True) ** 2), P / 10, mode='wrap')
    e = e.reshape(cylindres, -1).sum(0) if nc % cylindres == 0 else np.interp(np.arange(int(P)), np.arange(nc), e)
    centre = float(np.argmax(e))               # le plus fort de l'explosion tombe au milieu de sa fenetre
    plein = 0
    if grave and Q > P * 1.05:
        r, haut = [r.pareil(v) for v in partager(r.y, r.fe, (grave,))]
        plein = _combler(haut, nc2, cylindres, centre)
    out = np.zeros(int(round(len(r.y) / nc)) * nc2)
    demi, n = min(P, Q), int(round(len(r.y) / P))   # jamais plus large qu'une explosion : la voisine ne doit pas s'y entendre
    for k in range(n):
        s, d = k * P + centre, k * Q + centre * Q / P
        i = np.arange(int(np.ceil(d - demi)), int(np.floor(d + demi)) + 1)
        i = i[(i >= 0) & (i < len(out))]
        w = 0.5 + 0.5 * np.cos(np.pi * (i - d) / demi)
        out[i] += w * ndimage.map_coordinates(r.y, [s + (i - d)], order=3, mode='nearest')
    return r.pareil(out + plein, nc2)


def _combler(r, nc2, cylindres, centre):
    """les explosions ecartees (P -> Q echantillons), sans trou : une periode entiere autour de chacune, puis de courts morceaux de l'entre-deux, a puissance constante"""
    P, Q, alea = r.nc / cylindres, nc2 / cylindres, np.random.default_rng(7)
    e = ndimage.gaussian_filter1d(r.y ** 2, P / 10, mode='wrap')
    e = np.array([np.mean(ndimage.map_coordinates(e, [np.arange(int(len(e) / P)) * P + x], order=1, mode='wrap')) for x in np.arange(int(P))])
    creux = float(np.argmin(e))
    n, long = int(round(len(r.y) / P)), int(round(len(r.y) / r.nc)) * nc2
    vide = Q - P                                                       # ce qu'il faut remplir apres chaque explosion
    m = max(1, int(np.ceil(vide / (0.36 * P))))                        # en morceaux d'un tiers de periode au plus : le morceau ne va pas jusqu'aux explosions voisines
    pas, f = vide / m, min(0.12 * P, vide / m / 2)                       # f : demi-fondu
    out = np.zeros(long)

    def poser(d0, d1, s0):                                             # de d0 a d1 dans la boucle, pris a partir de s0 dans la prise
        i = np.arange(int(np.ceil(d0 - f)), int(np.floor(d1 + f)) + 1)
        w = np.minimum(np.clip((i - d0 + f) / (2 * f), 0, 1), np.clip((d1 + f - i) / (2 * f), 0, 1))
        out[i % long] += np.sin(np.pi / 2 * w) * ndimage.map_coordinates(r.y, [s0 + (i - d0)], order=3, mode='wrap')
    for k in range(n):
        d, s = k * Q + centre * Q / P, k * P + centre
        poser(d - P / 2, d + P / 2, s - P / 2)
        for j in range(m):
            q = (k + alea.integers(-6, 7) if m > 1 or alea.random() < 0.5 else k) * P + creux + (alea.random() - 0.5) * 0.12 * P
            poser(d + P / 2 + j * pas, d + P / 2 + (j + 1) * pas, q - pas / 2)
    return out


# ------------------------------------------------------------------ la mosaique

def _a_l_oreille(r):
    return egaliser(r.y, r.fe, [[f, 20 * math.log10(poids_a(f))] for f in (40, 60, 90, 130, 200, 300, 500, 1000, 2000, 4000, 8000)])


def choisir_coupe(r, L):
    """ou couper, a un quart de cycle pres autour du debut : la ou le moteur fait le moins de bruit (entre deux explosions)"""
    ya, q = _a_l_oreille(r), r.nc // 4
    e = ndimage.uniform_filter1d(np.mean([ya[d - r.nc // 2:d + r.nc // 2] ** 2 for d in r.debut], axis=0), max(3, L // 2), mode='wrap')
    return int(np.argmin(e[r.nc // 2 - q:r.nc // 2 + q])) - q


def choisir_suite(r, n, blocs=(3, 8), graine=1, ecart=4.0, essais=1000, fondu=0.5, chaine=(0, 1)):
    """La suite de blocs [[premier cycle, longueur], ...] qui remplit n cycles, boucle fermee.
    Chaque couture coute : manque de ressemblance, saut de niveau, saut de regime ; reprendre un cycle joue il y a moins de « ecart » seconde
    (ou, dans une reserve trop courte pour cela, des trois quarts de la reserve) coute aussi, retour au debut compris. On tire « essais » suites
    au hasard, en preferant les bonnes coutures, et l'on garde la meilleure. chaine (k, N) : la k-ieme de N mosaiques que l'on melera, prise ailleurs que
    les autres."""
    nc, K = r.nc, len(r.debut)
    L = int(fondu * nc)
    o = choisir_coupe(r, L)
    ya = _a_l_oreille(r)
    pos = np.append(r.debut, r.debut[-1] + nc)  # position K : la fin du dernier cycle
    V = np.stack([ya[p + o - L // 2:p + o - L // 2 + L] if p + o + L <= len(ya) else np.zeros(L) for p in pos])
    # la fin d'un bloc tombe au cycle « i » : meme plage que le cycle i-1 ; la marge d'un cycle existe toujours
    fin = np.stack([ya[p + nc + o - L // 2:p + nc + o - L // 2 + L] for p in r.debut])   # ce qui suit le cycle i
    nv, nf = np.sqrt((V[:K] ** 2).sum(1)) + 1e-12, np.sqrt((fin ** 2).sum(1)) + 1e-12
    S = (fin @ V[:K].T) / nf[:, None] / nv[None]                         # S[i, j] : finir par i, reprendre a j
    lr = np.log(r.regime)
    J = (1 - S) + 0.35 * np.abs(20 * np.log10(nf[:, None] / nv[None])) / 6 + 0.25 * np.abs(lr[:, None] - lr[None]) / 0.04
    par_s = r.fe / nc                          # cycles par seconde
    recul = max(1.0, min(ecart * par_s, 0.75 * K))                       # au-dela de la reserve, tout serait « trop recent », et une reprise immediate comme les autres
    # assez de cycles d'affilee ? un seul bloc, une seule couture
    meilleur, long = None, [s for s in range(K) if r.reste[s] >= n]
    if chaine[1] > 1 and long:                 # chacune son tiers, loin des autres ; trop serre, seule la premiere y a droit
        long = np.array_split(long, chaine[1])[chaine[0]].tolist() if len(long) >= n // 6 * chaine[1] else [] if chaine[0] else long
    for s in long:
        if r.reste[s] >= n:
            c = J[s + n - 1, s]
            if meilleur is None or c < meilleur[0]:
                meilleur = (c, [[s, n]])
    if meilleur is not None:
        s = meilleur[1][0][0]
        return meilleur[1], dict(coutures=[float(S[s + n - 1, s])], cout=float(meilleur[0]), coupe=o, seul=True)
    b0, b1 = blocs
    if K <= b1 + 1:
        b0, b1 = max(1, min(b0, K // 3)), max(2, min(b1, K // 2))
    alea = np.random.default_rng(graine)
    lon = np.arange(b0, b1 + 1)
    pas = np.arange(b1)
    ou = np.minimum(np.arange(K)[:, None] + pas, K - 1)                  # [premier cycle, rang dans le bloc] : le cycle joue
    tient = pas < np.asarray(r.reste)[:, None]
    for e in range(essais):
        T = 0.05 + 0.25 * alea.random()
        s = int(alea.integers(0, K))
        suite, vu, tot, t, prec, cout = [], np.full(K, -1e9), np.full(K, 1e9), 0, None, []
        while t < n:
            reste = n - t
            ll = [l for l in lon if l == reste or reste - l >= b0]
            if not ll:
                break
            # combien de temps depuis (ou, la boucle refermee, avant) la derniere fois : 1 tout de suite, 0 au-dela du recul ; le pire du bloc compte aussi
            frais = np.clip(1 - np.minimum(t + pas - vu[ou], n + tot[ou] - t - pas) / recul, 0, 1)
            somme, pire = np.cumsum(frais, 1), np.maximum.accumulate(frais, 1)
            c = np.stack([np.where(tient[:, l - 1], 1.6 * somme[:, l - 1] / l + pire[:, l - 1], 1e9) for l in ll], 1)
            if prec is not None:
                c += J[prec][:, None]
                c[prec + 1 if prec + 1 < K else prec, :] += 5            # continuer tout droit n'est pas couper
            elif not suite:
                c[np.arange(K) != s] += 5
            m = c - c.min()
            p = np.exp(-m / T).ravel()
            k = int(np.searchsorted(np.cumsum(p) / p.sum(), alea.random()))
            i, l = divmod(min(k, len(p) - 1), len(ll))
            l = int(ll[l])
            if r.reste[i] < l:
                break
            if prec is not None:
                cout.append(J[prec, i])
            suite.append([int(i), l])
            vu[i:i + l] = t + np.arange(l)
            tot[i:i + l] = np.minimum(tot[i:i + l], vu[i:i + l])
            t += l
            prec = i + l - 1
        if t != n or len(suite) < 2:
            continue
        cout.append(J[prec, suite[0][0]])
        # reprises trop proches, la boucle etant refermee
        rang = np.concatenate([np.arange(i, i + l) for i, l in suite])
        proche, retour = 0.0, n
        for i in np.unique(rang):
            w = np.where(rang == i)[0]
            if len(w) > 1:
                d = np.diff(np.append(w, w[0] + n))
                retour = min(retour, int(d.min()))
                proche += np.clip(1 - d / recul, 0, 1).sum()
        usage = np.bincount(rang, minlength=K)
        total = (np.mean(cout) + 0.6 * np.max(cout) + 2.5 * proche / n + 2 * max(0.0, 1 - retour / recul) + 0.15 * np.std(usage) / max(np.mean(usage), 1e-9))
        if meilleur is None or total < meilleur[0]:
            q = [float(S[a[0] + a[1] - 1, b[0]]) for a, b in zip(suite, suite[1:] + suite[:1])]
            meilleur = (total, suite, q, retour)
    if meilleur is None:
        raise ValueError('reserve trop petite : %d cycles pour en remplir %d' % (K, n))
    return meilleur[1], dict(coutures=meilleur[2], cout=float(meilleur[0]), coupe=o, seul=False, retour=meilleur[3] / par_s)


def assembler(r, suite, n, coupe, fondu=0.5, coupures=(700, 2200)):
    """les blocs bout a bout, en boucle fermee de n cycles. Le fondu se fait bande par bande : deux morceaux qui se ressemblent se
    croisent en ligne droite, deux bruits sans rapport a puissance egale ; le niveau ne creuse ni ne gonfle a la couture"""
    nc = r.nc
    L, N = int(fondu * nc), n * nc
    out, u = np.zeros(N), (np.arange(L) + 0.5) / L * np.pi / 2
    for z in partager(r.y, r.fe, coupures):
        t, k = 0, len(suite)
        rho = []
        for q in range(k):                     # ressemblance a la couture qui precede le bloc q
            i, l = suite[q - 1]
            a = r.debut[i] + l * nc + coupe - L // 2
            b = r.debut[suite[q][0]] + coupe - L // 2
            A, B = z[a:a + L], z[b:b + L]
            rho.append(float(np.clip((A * B).sum() / np.sqrt((A ** 2).sum() * (B ** 2).sum() + 1e-30), 0, 0.98)))
        for q, (i, l) in enumerate(suite):
            a = r.debut[i] + coupe - L // 2
            s = z[a:a + l * nc + L].copy()
            s[:L] *= np.sin(u) / np.sqrt(1 + rho[q] * np.sin(2 * u))
            s[-L:] *= np.cos(u) / np.sqrt(1 + rho[(q + 1) % k] * np.sin(2 * u))
            np.add.at(out, (t * nc + coupe - L // 2 + np.arange(len(s))) % N, s)
            t += l
    return out


# ------------------------------------------------------------------ mettre les boucles d'accord

def harmoniques(m, h):
    """amplitudes complexes des h premiers multiples du cycle, pour un cycle moyen m"""
    M = np.fft.rfft(m) / len(m) * 2
    return M[:h + 1] if len(M) > h else np.pad(M, (0, h + 1 - len(M)))


def caler(moyens, regimes, cylindres, depart=0, tolerance=20.0):
    """De combien tourner chaque boucle (en cycles) pour que l'echantillon 0 tombe, dans toutes, au sommet de l'ordre d'allumage,
    le meme cylindre en tete. La boucle « depart » (la plus nette) donne le ton ; de proche en proche, chaque autre prend, parmi les
    rotations d'une explosion (a « tolerance » degres pres), celle qui ressemble le plus a sa voisine au regime ou elles se croisent."""
    H = [harmoniques(m, 60 * cylindres) for m in moyens]
    tours, notes = [0.0] * len(H), [1.0] * len(H)

    def sommet(h):                             # rotation qui met l'ordre d'allumage a la phase zero
        p = 0.0
        for k in (1, 2):                       # la raie d'allumage, ou son double si elle est noyee
            if abs(h[k * cylindres]) > 0.03 * np.abs(h[1:]).max():
                p = -np.angle(h[k * cylindres]) / (2 * np.pi * k * cylindres)
                break
        return p
    ordre = [(depart, None)] + [(i, i - 1) for i in range(depart + 1, len(H))] + [(i, i + 1) for i in range(depart - 1, -1, -1)]
    for i, v in ordre:
        h = H[i]
        base = sommet(h)
        if v is None:
            tours[i] = base
            continue
        R = math.sqrt(regimes[i] * regimes[v])
        k = np.arange(len(h))
        w = poids_a(k * R / 120) ** 2 + 0.02
        A = H[v] * np.exp(2j * np.pi * k * tours[v])
        norme = np.sqrt((w[1:] * np.abs(A[1:]) ** 2).sum() * (w[1:] * np.abs(h[1:]) ** 2).sum()) + 1e-30
        mieux = None
        for c in range(cylindres):
            for d in np.linspace(-tolerance, tolerance, 17) / 360 / cylindres:
                t = base + c / cylindres + d
                s = (w[1:] * (A[1:] * np.conj(h[1:] * np.exp(2j * np.pi * k[1:] * t))).real).sum() / norme
                if mieux is None or s > mieux[0]:
                    mieux = (float(s), float(t))
        notes[i], tours[i] = mieux
    return tours, notes


# ------------------------------------------------------------------ jouer les boucles comme le jeu

def jouer(entrees, sons, regime, fe, phase0=0.0, force=None, dedans=False):
    """Le moteur, calcule hors ligne avec la loi du jeu (js/sim/sons.js, Attelage.peser). entrees : [{s, tr, cycles, gain, dedans, accord}, ...]
    sons : {s: echantillons} ; regime : celui de chaque echantillon de sortie ; force : gain a chaque echantillon.
    Toutes les boucles avancent du meme nombre de cycles : elles restent en phase. Entre deux boucles, le niveau va tout droit (en dB) du gain de
    l'une au gain de l'autre ; au-dela de la derniere, il monte encore, de 3 dB au plus. Deux boucles qui se ressemblent (accord proche de 1)
    s'ajoutent plus fort que deux bruits : on divise par la racine de 1 + 2 x accord x racine(a x b). Une boucle electrique citee a plusieurs
    regimes (« propre » : le sien) ne sonne qu'une fois : les autres citations sont des points de niveau."""
    regime, entrees = np.asarray(regime, float), sorted(entrees, key=lambda e: e['tr'])
    ph = phase0 + np.concatenate([[0], np.cumsum(regime[1:] + regime[:-1]) / 2]) / 120 / fe
    R = np.array([e['tr'] for e in entrees])
    q = np.array([(e['gain'] * (e.get('dedans', 1.0) if dedans else 1.0)) ** 2 for e in entrees])
    P = np.full((len(R), len(regime)), q[0])
    if len(R) > 1:
        x = np.maximum(regime, R[0])
        i = np.clip(np.searchsorted(R, x, side='right') - 1, 0, len(R) - 2)
        u = np.log(x / R[i]) / np.log(R[i + 1] / R[i])
        a = np.clip(u, 0, 1)
        a = a * a * (3 - 2 * a)
        rho = np.array([e.get('accord', 0.0) for e in entrees])[i]
        pente = q[i + 1] / q[i]
        w = np.where(u < 1, q[i] * pente ** np.minimum(u, 1) / (1 + 2 * rho * np.sqrt(a * (1 - a))),
                     q[i + 1] * np.where(pente > 1, np.minimum(2, np.maximum(pente, 1) ** (np.maximum(u - 1, 0) / 2)), 1))
        P = np.stack([w * ((1 - a) * (i == j) + a * (i + 1 == j)) for j in range(len(R))])
    out = np.zeros(len(regime))
    for s, e in {e['s']: e for e in entrees}.items():
        p = P[[j for j, q in enumerate(entrees) if q['s'] == s]].sum(0)
        m = p > 1e-10
        if not m.any():
            continue
        y = sons[s]
        nc = len(y) / e['cycles'] if e.get('cycles') else 120.0 * e.get('fe', fe) / e.get('propre', e['tr'])    # echantillons par cycle (electrique : par tour de jeu)
        z = np.concatenate([y[-4:], y, y[:5]])
        out[m] += np.sqrt(p[m]) * ndimage.map_coordinates(z, [(ph[m] * nc) % len(y) + 4], order=3, mode='nearest')
    return out if force is None else out * force


def ressemblance(ya, ca, yb, cb, tra, trb, fe, tour=120.0):
    """accord de deux boucles la ou elles se croisent (moyenne geometrique des regimes) : 1 = memes ondes, 0 = rien de commun, negatif : elles se
    creusent ; a l'oreille (dB A). ca, cb : leurs cycles ; tour : le regime ou l'on compte un cycle par seconde (120 tr/min pour deux tours)"""
    R = math.sqrt(tra * trb)
    n = 0
    s = np.zeros(3)
    A, B = harmoniques(ya, len(ya) // 2), harmoniques(yb, len(yb) // 2)
    k = np.arange(1, int(min(len(ya) / ca, len(yb) / cb) / 2))
    w = poids_a(k * R / tour) ** 2
    a, b = A[k * ca], B[k * cb]                # seules les raies multiples du cycle peuvent s'accorder
    s[0] = (w * (a * np.conj(b)).real).sum()
    fa, fb = np.arange(len(A)) / ca * R / tour, np.arange(len(B)) / cb * R / tour
    s[1] = (poids_a(fa) ** 2 * np.abs(A) ** 2)[1:].sum()
    s[2] = (poids_a(fb) ** 2 * np.abs(B) ** 2)[1:].sum()
    return float(s[0] / math.sqrt(s[1] * s[2] + 1e-30))
