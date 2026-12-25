"""usage : python3 -I outils/sons/fabriquer.py <dossier des prises> [id...] [--vers <dossier>] [--rapport <dossier>]
        python3 -I outils/sons/fabriquer.py --regime <prise> <de> <a> <cylindres> <tr mini> <tr maxi> [image.png]
        python3 -I outils/sons/fabriquer.py --raie <prise> <de> <a> <Hz mini> <Hz maxi> [image.png]

Fabrique les sons d'une voiture de Corniche a partir de vrais enregistrements : lit outils/sons/recettes/<id>.json, ecrit
data/corniche/voitures/<id>-sons.bin (format GGP1). Sans id : toutes les recettes. Les memes prises et la meme recette donnent les memes octets.
  --vers     ailleurs que dans le depot (essais) ; --rapport : un <id>-rapport.json par voiture (d'ou vient chaque cycle, coutures, corrections)
  --regime   suit le regime d'un passage et imprime la ligne « regime » a coller dans la recette (a verifier a l'image : l'octave !)
  --raie     le meme pour un moteur electrique : suit la raie la plus nette entre deux frequences

La marche a suivre :  1. --regime, puis la recette ;  2. fabriquer.py --vers essai --rapport essai ;  3. mesurer.py essai/<id>-sons.bin --prises ... ;
4. regler.py : les niveaux, mesures dans le vrai jeu, puis ecrits dans la recette ;  5. fabriquer.py (dans le depot), mesurer.py, inscrire.py (les
tailles dans corniche.json), node tests/test_sim_sons.js.

LA RECETTE (JSON ; un nom de champ inconnu est ignore : « note » sert de commentaire)
  id, genre ('explosion' | 'electrique'), cylindres, ralenti, maxi (ceux de js/sim/voiture-conduite.js), fe (24000)
  prises : { nom: { fichier, voie ('moyenne' | 'gauche' | 'droite')
                    regime [[seconde, tr/min], ...]      a 5 % pres, lu entre les points en ligne droite ; la phase exacte est retrouvee ensuite
                    passe_haut (Hz), passe_bas (Hz), ronflement [Hz, ...], timbre [[Hz, dB], ...]    ce qui repare la prise, une fois pour toutes
                    a_eviter [[de, a], ...]              voix, chocs, clics : mesurer.py refuse une plage qui y touche
                    electrique : periodes (de la raie suivie, par cycle : 32), raies [1, 2, 3] ; regime est alors [[seconde, Hz de la raie], ...] ;
                                 isoler [0.03, -15] : hors de 3 % autour de ces raies, tout baisse de 15 dB (le bruit de la route, de la cabine) } }
  charge, leve : les boucles du moteur, pied au plancher et pied leve (huit sections au plus en tout). Chacune :
    { s: 'c1600', prise, plages [[de, a], ...] (secondes de la prise)
      tr       regime de la boucle (electrique : regime du jeu ou la raie a la hauteur « hz ») ; cycles ou secondes : sa longueur
      garder   [bas, haut] : dans les plages, seulement les cycles de cette tranche de regime (une chute ou une montee fait ainsi une boucle)
      etirer   true : change l'ecart des explosions sans changer leur timbre (gros ecart de regime entre la prise et la boucle)
               350 : pareil, mais au-dessus de 350 Hz le bruit du moteur continue entre deux explosions ecartees (sans cela, des coups sur du silence)
      blocs    [3, 8] : longueur en cycles des morceaux de la mosaique ; ecart (4 s, ou les trois quarts de la reserve) avant de reprendre un
               cycle : mieux vaut une grande reserve ; graine (1) : une autre donne une autre mosaique
      chaines  3 : reserve trop courte pour la longueur voulue : trois mosaiques differentes melees au-dessus de « meler_de » (1500 Hz ; plus bas, les
               raies du moteur battraient d'une mosaique a l'autre), et l'on ne reconnait plus un morceau qui revient
      aplanir  0.25 : duree (s) au-dela de laquelle une variation de niveau est effacee, harmonique par harmonique
      souffle  { prise, plages, garder, au_dessus (Hz), niveau (dB) } : les aigus d'une autre prise, cales sur les explosions de celle-ci ;
               caler: true : chaque plage pour son compte (la bouffee de bruit n'y tombe pas au meme endroit du cycle : on l'entend deriver) ;
               chaines 3 : reserve plus courte que la boucle, donc rejouee : on mele trois mosaiques differentes, et rien ne revient ; blocs : les leurs
               et : { ... } une seconde source, melee a la premiere a parts egales. Pleins gaz, une acceleration seule ne fait que souffler ; un regime
               tenu seul, trop regulier, sonne comme un clavier : au-dessus de 1 kHz, une vraie prise a ses raies 1 a 6 dB au-dessus de son bruit
      decale   0.4 : retarde la boucle de 0,4 explosion. Les boucles se calent sur leurs graves ; si l'aigu (le claquement d'un diesel) tombe alors
               a un autre moment que chez la voisine, on entendrait deux coups par explosion entre les deux
      timbre   [[Hz, dB], ...] : la couleur voulue (en charge : 600 a 2 500 Hz releves...) ; libre: true : pas de correction vers la cible commune
      coups    1 : dans chaque bande, aucune explosion a plus de 1 dB de ce que fait d'habitude son cylindre (une seule ratee reviendrait a chaque tour)
      fixer    [[24, 0.7], ...] : la note que l'on suit a l'oreille (ce multiple du cycle) ne faiblit plus une fois par tour de boucle : son tremblement
               est reduit de 70 %
      ordres   [[3, -6], ...] : change la force de quelques raies (multiples du cycle) ; tourner [0.625, 8.5] : avance de 0,625 cycle le grave seul,
               sous le multiple 8,5 (deux boucles calees sur leurs explosions, mais dont le grave s'annule entre les deux)
      tenir    [0.6, 0.08] (electrique) : reduit de 60 % le tremblement des raies, en force et en hauteur, jusqu'a 8 % de « hz » de part et d'autre }
    ou { meme: 'c0820' }        dans leve : reprend une boucle de charge, a un autre niveau, sans la ranger deux fois
    ou { meme: 's6200', tr }    electrique : la meme boucle, jouee a cet autre regime : un point de plus sur sa courbe de niveau. Une seule boucle
                                peut ainsi tout faire, sans battement entre deux sifflements ; sans ces points, son niveau ne bouge pas
  souffle (electrique) : le fond de l'habitacle, qui suit la vitesse : [ { s, prise, plages, secondes, v (m/s de la prise), niveau (dB A),
                         grain (0.12 s : la longueur d'un « cycle » quand il n'y a rien a suivre), blocs, aplanir, timbre } ]
  repos (electrique)   : ce que l'on entend contact mis, meme a l'arret (pompes, ventilateurs) : [ { s, prise, plages, secondes, niveau, grain, ... } ]
  autre (circulation)  : { moteur: [ comme charge, une a trois boucles ], roulement: [ comme souffle ] }
  cible  : { limite: 4, degre: 1 }    chaque bande suit une droite en logarithme du regime a travers toutes les boucles d'une liste ; chaque
                                      boucle en est rapprochee, de « limite » dB au plus (0 : jamais ; au-dela de 4, on s'eloigne trop de la prise)
  niveau : { charge [[tr, dB], ...], leve [[tr, dB], ...], autre [...] }   premiere idee du niveau, en dB A sous la pleine echelle, echantillon x
                                      gain ; prendre la courbe de la version 69, dehors (reference-v69.json). « reglage » l'emporte
  bruits : { nom: [ { s, type, ... }, ... ] }   un tableau = des variantes (le jeu ne joue jamais deux fois de suite la meme). Pour tous :
             prise, fe (cadence, si elle differe : 48000 pour un clic), timbre, fondus [debut, fin] (s), vitesse (1.09 : 9 % plus vite et plus haut),
             niveau (dB A des 50 ms les plus fortes ; avec « repere » [de, a] : dB A que vaut ce passage de la prise). type :
     extrait    de, a (s) ; gains [[s, dB], ...] ; avant (s) : recale le debut, ce temps avant le premier coup ; seuil (0.12) : le premier
               coup est le premier son qui depasse cette part du maximum (a relever si un bruit le precede ; vaut aussi pour « moyenne »)
               nettoyer: true : ote le fond de la prise, mesure dans les 0,3 s qui precedent « de » (un clic sur du bruit de route)
     moyenne    battements recales puis moyennes, le fond s'efface : premier (s), periode (s), nombre ou choix [rangs] (deux variantes = deux
                choix), avant (0.002), apres (0.08), bande [Hz, Hz] et calage (0.03 s) pour les recaler ; ou, au lieu de la periode,
                instants [s, ...], un par battement. poids: true : chaque battement pese, bande par bande, selon le bruit qui l'entoure ;
                nettoyer: true : ote ce qui reste du fond ; seul: rang, au_dessus (Hz) : plus haut que cette frequence, on garde ce
                battement-la seul (un vrai contact rebondit chaque fois autrement : la moyenne l'emousserait) ; corps : { prise, instants, apres,
                fondus, bande_corps [Hz, Hz], repere [Hz, Hz] } : la bande grave que la route cachait, moyenne de bien plus de battements
     demarrage  de, a : le demarreur et le moteur qui prend ; lance : la seconde de la prise ou les cylindres prennent (quand la voiture a cale,
                le jeu ne joue que la demi-seconde de demarreur qui la precede) ; descente [[s, tr/min], ...] jouee ensuite par les boucles
                « leve » de la voiture ; fondu (de la prise aux boucles), niveau (dB, relatif aux boucles, au croisement), gains,
                tenue (s au ralenti), sortie (s)
  Bruits communs a plusieurs voitures (les clignotants) : recettes/communs/<nom>.json, avec « pour » [id, ...] ; chaque voiture nommee les prend en
  plus des siens, sauf ceux dont elle a deja le nom (« clignotant », ...) dans « bruits ». Ce fichier se fabrique, se mesure et se regle comme une recette.
  reglage : ecrit par regler.py : { liste: { boucle: [dB A dehors, rapport dedans / dehors] } } (« s6200@3000 » : un point de niveau a 3 000 tr/min) ;
            se retouche a la main d'un demi-decibel si besoin
"""
import json
import math
import os
import sys
import zlib
from fractions import Fraction

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [ICI, os.path.join(ICI, '..', 'corniche')]
import numpy as np
from scipy import ndimage

import atelier as at
import commun

DST = os.path.normpath(os.path.join(ICI, '..', '..', 'data', 'corniche', 'voitures'))
PLAFOND = 0.93                                 # crete des sons ranges
GRAIN = 4                                      # les 16 bits sont arrondis au multiple de 4 : bruit a -89 dB, paquet 15 % plus leger


lire_recette = at.lire_recette                 # la recette de la voiture et les recettes communes qui la nomment


def chemin_recette(i):
    return i if i.endswith('.json') else os.path.join(ICI, 'recettes', i + '.json')


# ------------------------------------------------------------------ une boucle

def cadence(rc, e):
    """(explosions ou periodes par cycle, cycles par seconde dans la boucle, cycles de la boucle)"""
    p = rc['prises'][e['prise']]
    if e.get('grain'):
        k, cps = 1, 1.0 / e['grain']
    elif p.get('periodes'):
        k, cps = int(p['periodes']), e['hz'] / p['periodes']
    else:
        k, cps = rc['cylindres'], e['tr'] / 120.0
    return k, cps, int(e['cycles']) if e.get('cycles') else max(4, int(round(e['secondes'] * cps)))


def tronc(rc, dossier, e, tourne=0.0):
    """la reserve de cycles d'une boucle, aplanie et mise au regime voulu"""
    fe, (k, cps, _) = rc['fe'], cadence(rc, e)
    nc, plat = int(round(fe / cps)), e.get('aplanir', 0.25)

    def reserve(n):
        r = at.reserver(rc['prises'], dossier, e['prise'], e['plages'], n, fe, k, tourne, cps if e.get('grain') else None, e.get('garder'))
        if not len(r.regime):
            raise ValueError('%s : aucun cycle dans ces plages (« garder » trop serre, ou « regime » faux ?)' % e.get('s', e['prise']))
        return r
    r = reserve(nc)
    if not e.get('etirer'):
        return at.aplanir(r, plat)
    grave = e['etirer'] if not isinstance(e['etirer'], bool) else None
    return at.etirer(at.aplanir(reserve(int(round(120 * fe / np.median(r.regime)))), plat), nc, k, grave)   # a son regime a elle, puis les explosions s'ecartent


def souffle(rc, dossier, e, base, nc):
    """les aigus d'une autre prise, cales sur les explosions de celle-ci : rend (reserve des aigus, frequence de partage)"""
    fe, cyl, s = rc['fe'], rc['cylindres'], e['souffle']
    r = tronc(rc, dossier, dict(s=e['s'], prise=s['prise'], plages=s['plages'], tr=e['tr'], cycles=1, garder=s.get('garder'), etirer=s.get('etirer', e['etirer'] if e.get('etirer') else True)))
    fc = s['au_dessus']

    def profil(q, bas, haut, plage=None):      # ou, dans une explosion, le bruit de cette bande est-il le plus fort ?
        z = at.partager(q.y, fe, (bas, haut))[1]
        p = ndimage.gaussian_filter1d(np.mean([z[d:d + nc] ** 2 for d in q.debut[slice(None) if plage is None else q.plage == plage]], axis=0), nc / cyl / 14, mode='wrap')
        return np.interp((np.arange(cyl * 90) + .5) / (cyl * 90) * nc, np.arange(nc) + .5, p).reshape(cyl, 90).mean(0)

    def ecart(b):                              # de combien d'echantillons decaler ces aigus pour qu'ils tombent avec les explosions de la boucle
        k = int(np.argmax(np.fft.irfft(np.fft.rfft(a - a.mean()) * np.conj(np.fft.rfft(b - b.mean())), 90)))
        return int(round(((k + 45) % 90 - 45) / 90 * nc / cyl))
    a = profil(base, fc / 2.6, fc)
    if s.get('caler'):
        for i, k in [(np.where(r.plage == p)[0], ecart(profil(r, fc, 2.4 * fc, p))) for p in np.unique(r.plage)]:
            u, v = r.debut[i[0]] - nc, r.debut[i[-1]] + 2 * nc
            r.y[u:v] = np.roll(r.y[u:v], k)
    else:
        r.y = np.roll(r.y, ecart(profil(r, fc, 2.4 * fc)))
    # meme rapport entre les aigus et le medium que dans sa propre prise
    med = lambda y: at.db(np.sqrt(np.mean(at.partager(y, fe, (500, 1500))[1] ** 2)))
    r.y = r.y * 10 ** ((med(base.y) - med(r.y) + s.get('niveau', 0)) / 20)
    return r, fc


def boucle(rc, dossier, e, tourne, rap):
    """une boucle fermee, avant la mise au timbre et au niveau : rend (echantillons, reserve d'ou elle vient)"""
    fe, n = rc['fe'], cadence(rc, e)[2]
    r = tronc(rc, dossier, e, tourne)
    par = dict(blocs=tuple(e.get('blocs', (3, 8))), graine=e.get('graine', 1), ecart=e.get('ecart', 4.0))
    suite, info = at.choisir_suite(r, n, chaine=(0, e.get('chaines', 1)), **par)
    brut = r

    def tisser(q):                             # une mosaique, ou « chaines » mosaiques melees
        L = [at.assembler(q, suite, n, info['coupe'])]
        for k in range(1, e.get('chaines', 1)):
            s2, i2 = at.choisir_suite(q, n, chaine=(k, e['chaines']), **dict(par, graine=par['graine'] + 10 * k))
            L.append(at.assembler(q, s2, n, i2['coupe']))
        return at.meler(L, r.nc, fe, e.get('meler_de', 1500)) if len(L) > 1 else L[0]

    if e.get('souffle'):
        sources = at.sources_aigus(e)
        y, rap['souffle'] = tisser(r.pareil(at.partager(r.y, fe, (e['souffle']['au_dessus'],))[0])), []
        for s in sources:
            h, fc = souffle(rc, dossier, dict(e, souffle=s), r, r.nc)
            haut, z = h.pareil(at.partager(h.y, fe, (fc,))[1]), []
            for k in range(s.get('chaines', 1)):
                s2, i2 = at.choisir_suite(haut, n, blocs=tuple(s.get('blocs', par['blocs'])), graine=par['graine'] + 7 + 10 * k, ecart=par['ecart'], chaine=(k, s.get('chaines', 1)))
                z.append(at.assembler(haut, s2, n, i2['coupe'], coupures=(2 * fc,)))
            y = y + (at.meler(z, r.nc, fe, s.get('meler_de', 1500)) if len(z) > 1 else z[0]) / len(sources) ** 0.5
            rap['souffle'].append(dict(cycles=len(h.regime), coutures=[round(c, 3) for c in i2['coutures']], retour=round(i2.get('retour', 0), 2)))
    else:
        y = tisser(r)
    if len(suite) > 1 or e.get('aplanir'):     # des morceaux d'origines diverses : on egalise encore, d'un morceau a l'autre
        y = at.aplanir_boucle(y, r.nc, fe, e.get('aplanir', 0.25))
    if e.get('coups'):
        y = at.egaliser_coups(y, n, rc['cylindres'], fe, e['coups'])
    if e.get('ordres'):
        y = at.adoucir(y, n, e['ordres'])
    for o, part in e.get('fixer', []):
        y = at.tenir(y, fe, fe * n / len(y), [o], part, 0.45)
    if e.get('tourner'):
        y = at.tourner(y, n, *e['tourner'])
    if e.get('tenir'):
        y = at.tenir(y, fe, e['hz'], rc['prises'][e['prise']].get('raies', [1]), *(e['tenir'] if isinstance(e['tenir'], list) else [e['tenir']]))
    rap.update(reserve=len(r.regime), regimes=[float(r.regime.min()), float(np.median(r.regime)), float(r.regime.max())], suite=suite, seul=info['seul'],
               coutures=[round(c, 3) for c in info['coutures']], cout=round(info['cout'], 3), retour=round(info.get('retour', 0), 2),
               secondes=[[round(float(r.seconde[i]), 3), round(float(r.seconde[i + l - 1]), 3)] for i, l in suite])
    return at.egaliser(y, fe, e.get('timbre'), True), brut


def mettre_au_timbre(rc, L):
    """rapproche toutes les boucles d'une cible commune : par tiers d'octave, une droite en logarithme du regime ; rend les corrections (dB).
    L : [(echantillons, regime), ...]"""
    c = dict(limite=4.0, degre=1, part=0.85)
    c.update(rc.get('cible', {}))
    T = np.array([at.tiers(y, rc['fe']) - at.niveau_a(y, rc['fe']) for y, _ in L])
    corr = np.zeros(T.shape)
    if len(L) < 3 or c['limite'] <= 0:
        return corr
    x = np.log(np.array([tr for _, tr in L]) / 2500.0)
    for b in range(T.shape[1]):
        if at.TIERS[b] >= 110:                 # en dessous, ce sont les raies elles-memes qui passent d'une bande a l'autre
            v = T[:, max(0, b - 1):b + 2].mean(1)                         # on compare des spectres un peu adoucis
            corr[:, b] = np.polyval(np.polyfit(x, v, min(c['degre'], len(x) - 2)), x) - v
    return np.clip(corr * c['part'], -c['limite'], c['limite'])


def nom_reglage(q):
    """le nom d'une entree de « meta » dans « reglage »"""
    return '%s@%d' % (q['s'], round(q['tr'])) if 'propre' in q else q['s']


def niveau_voulu(rc, liste, s, tr, defaut=-24.0):
    """(dB A, rapport dedans / dehors) d'une boucle : le reglage fait dans le jeu s'il existe, sinon la courbe de la recette"""
    r = rc.get('reglage', {}).get(liste, {}).get(s)
    if r:
        return r[0], r[1]
    c = rc.get('niveau', {}).get(liste)
    return (float(np.interp(math.log(max(tr, 1)), [math.log(max(q[0], 1)) for q in c], [q[1] for q in c])) if c else defaut), None


# ------------------------------------------------------------------ les bruits ponctuels

def enveloppe_max(y, fe, fen=0.05):
    """niveau A de la fenetre la plus forte"""
    z = np.pad(y, int(fen * fe))
    z = np.fft.irfft(np.fft.rfft(z) * at.poids_a(np.fft.rfftfreq(len(z), 1 / fe)), len(z))
    return float(at.db(np.sqrt(ndimage.uniform_filter1d(z ** 2, int(fen * fe)).max())))


def niveau_bruit(y, fe, prise=None):
    """la mesure qui regle un bruit : ses 50 ms les plus fortes ; pour un demarrage, son dernier tiers de seconde avant le relais"""
    if prise is None:
        return enveloppe_max(y, fe)
    z = y[max(0, int((prise - 0.35) * fe)):int(prise * fe)]
    return at.niveau_a(z * np.hanning(len(z)), fe) + 10 * math.log10(8 / 3)


def fondre(y, fe, debut, fin):
    a, b = max(1, int(debut * fe)), max(1, int(fin * fe))
    y = y.copy()
    y[:a] *= 0.5 - 0.5 * np.cos(np.pi * (np.arange(a) + .5) / a)
    y[-b:] *= 0.5 + 0.5 * np.cos(np.pi * (np.arange(b) + .5) / b)
    return y


def ramener(x, fe, vitesse=1.0):
    """de la cadence de travail a celle du paquet ; vitesse : 1.09 joue la prise 9 % plus vite, donc plus haut"""
    q = Fraction(fe / (at.FE * vitesse)).limit_denominator(4000)
    return x if q == 1 else at.signal.resample_poly(x, q.numerator, q.denominator, window=('kaiser', 9.0))


def prendre(rc, dossier, b, de, a, fe, net=False):
    """un passage d'une prise, repare, a la cadence voulue ; net : sans le fond que l'on entend avant lui"""
    p, v = rc['prises'][b['prise']], b.get('vitesse', 1.0)
    x, t0 = at.lire(os.path.join(dossier, p['fichier']), de - 0.3, a + 0.3, p.get('voie', 'moyenne'))
    x = at.reparer(x, at.FE, p)
    y = ramener(at.effacer_fond(x, at.FE, int((de - t0) * at.FE)) if net else x, fe, v)
    i = int(round((de - t0) / v * fe))
    return at.egaliser(y, fe, b.get('timbre'))[i:i + int(round((a - de) / v * fe))]


def gagner(y, fe, points):
    """[[seconde du son, dB], ...] : retouche du niveau au fil du son"""
    return y * 10 ** (np.interp(np.arange(len(y)) / fe, *np.array(points, float).T) / 20) if points else y


def mettre_au_niveau(rc, dossier, b, y, fe):
    """niveau : dB A des 50 ms les plus fortes ; ou, avec « repere », dB A que vaut ce passage de la prise"""
    n = b.get('niveau', -24)
    if b.get('repere'):
        z = prendre(rc, dossier, b, b['repere'][0], b['repere'][1], fe)
        return y * 10 ** ((n - at.niveau_a(z * np.hanning(len(z)), fe) - 10 * math.log10(8 / 3)) / 20)
    return y * 10 ** ((n - enveloppe_max(y, fe)) / 20)


def attaque(y, fe, seuil=0.12):
    """l'echantillon du premier coup (au-dessus de 900 Hz) : le premier qui depasse cette part du maximum"""
    e = np.abs(at.signal.sosfiltfilt(at.signal.butter(3, 900, 'highpass', fs=fe, output='sos'), y))
    return int(np.argmax(e > seuil * e.max()))


def extrait(rc, dossier, b, fe):
    y, av = prendre(rc, dossier, b, b['de'], b['a'], fe, b.get('nettoyer')), b.get('avant')
    if av is not None:
        y = y[max(0, attaque(y, fe, b.get('seuil', 0.12)) - int(av * fe)):]
    y = gagner(fondre(y, fe, *b.get('fondus', [0.003 if av is None else av * 0.8, 0.03])), fe, b.get('gains'))
    return mettre_au_niveau(rc, dossier, b, y, fe), {}


def rassembler(rc, dossier, b):
    """les battements d'une prise, cales l'un sur l'autre au centieme d'echantillon : (les battements, un par ligne ; ceux que l'on garde ; leurs
    ressemblances ; leurs decalages ; l'echantillon ou l'attaque est attendue)"""
    p, F = rc['prises'][b['prise']], at.FE
    ap = b.get('apres', 0.08)
    m, n, d = int(0.05 * F), int((ap + 0.03) * F), int(0.012 * F)         # marge devant, longueur utile, decalage cherche
    seg = []
    for t in at.battements(b):
        x, t0 = at.lire(os.path.join(dossier, p['fichier']), t - 0.3, t + ap + 0.3, p.get('voie', 'moyenne'))
        i = int(round((t - t0) * F))
        seg.append(at.reparer(x, F, p)[i - m:i + n])
    seg = np.array(seg)
    z = at.signal.sosfiltfilt(at.signal.butter(3, b.get('bande', [900, 12000]), 'bandpass', fs=F, output='sos'), seg)
    l = int(b.get('calage', 0.03) * F)         # on recale sur les premiers centiemes de seconde, la ou est l'attaque
    dec, notes = np.zeros(len(seg)), np.zeros(len(seg))
    ref = z[int(np.argmax(np.abs(z[:, m:m + l]).max(1)))]
    for tour in range(4):
        R = ref[m - d:m + l]
        for i in range(len(seg)):
            c = at.signal.correlate(z[i, m - 2 * d:m + l + d], R, 'valid')
            e = np.convolve(z[i, m - 2 * d:m + l + d] ** 2, np.ones(len(R)), 'valid')
            c = c / np.sqrt(e * (R ** 2).sum() + 1e-20)
            k = int(np.argmax(c))
            u = 0.0 if k in (0, len(c) - 1) else 0.5 * (c[k - 1] - c[k + 1]) / (c[k - 1] - 2 * c[k] + c[k + 1])
            dec[i], notes[i] = k + u - d, c[k]
        bons = notes >= max(0.5 * notes.max(), np.sort(notes)[len(notes) // 5])     # le cinquieme le moins ressemblant reste dehors
        ref = np.mean([ndimage.shift(z[i], -dec[i], order=3, mode='nearest') for i in np.where(bons)[0]], axis=0)
    if 'seul' in b:
        bons[b['seul']] = True
    return np.array([ndimage.shift(seg[i], -dec[i], order=3, mode='nearest') for i in np.where(bons)[0]]), bons, notes, dec, m


def corps(rc, dossier, b, y, m):
    """b['corps'] : ce que le bruit de la route cachait sous le declic. La moyenne de tous les battements de la prise (bien plus que n'en garde
    l'attaque) laisse voir une bande plus grave ; on la glisse a sa place et a son niveau, lus tous deux dans une bande que les deux moyennes ont en
    commun (« repere »). Le fond de la route, lui, ne se moyenne jamais tout a fait : « fondus » ferme la bande des que le bruit s'est tu"""
    c, F, d, l = dict(b, **b['corps']), at.FE, int(0.012 * at.FE), int(0.02 * at.FE)
    c.pop('seul', None)
    A, _, _, _, k = rassembler(rc, dossier, c)
    bande = lambda v, q: at.signal.sosfiltfilt(at.signal.butter(3, q, 'bandpass', fs=F, output='sos'), v)
    z = np.pad(at.peser(A, F, k, int(c['apres'] * F)), 2 * d)
    a, g = bande(y, c['repere'])[m:m + l], bande(z, c['repere'])
    t = int(np.argmax([(a * g[k + d + t:k + d + t + l]).sum() for t in range(2 * d + 1)]))       # la ou les deux attaques se recouvrent
    return bande(z, c['bande_corps'])[k + d + t - m:] * math.sqrt((a ** 2).sum() / (g[k + d + t:k + d + t + l] ** 2).sum())


def moyenne(rc, dossier, b, fe):
    """des battements recales l'un sur l'autre puis moyennes : le declic reste, le fond s'efface"""
    F, av, ap, d = at.FE, b.get('avant', 0.002), b.get('apres', 0.08), int(0.012 * at.FE)
    cale, bons, notes, dec, m = rassembler(rc, dossier, b)
    net, sous = b.get('nettoyer'), None
    y = at.peser(cale, F, m, int(ap * F)) if b.get('poids') else np.mean(cale, axis=0)
    if net:
        y = at.effacer_fond(y, F, m)
    if 'seul' in b:                            # le grave et le medium de la moyenne, les aigus d'un seul battement
        u = cale[int(bons[:b['seul']].sum())]
        y = at.partager(y, F, (b['au_dessus'],))[0] + at.partager(at.effacer_fond(u, F, m, cale) if net else u, F, (b['au_dessus'],))[1]
    if b.get('corps'):
        sous = ramener(corps(rc, dossier, b, y, m), fe, b.get('vitesse', 1.0))
    y = ramener(y, fe, b.get('vitesse', 1.0))
    j = int((m - d) / F / b.get('vitesse', 1.0) * fe) if 'instants' in b else 0    # chaque instant dit l'attaque a quelques millisecondes pres
    i = max(0, j + attaque(y[j:], fe, b.get('seuil', 0.12)) - int(av * fe))
    y = at.egaliser(y, fe, b.get('timbre'))[i:i + int((av + ap) * fe)]
    y = gagner(fondre(y, fe, *b.get('fondus', [av * 0.8, ap * 0.4])), fe, b.get('gains'))
    if sous is not None:
        sous = fondre(sous[i:i + int((av + b['corps']['apres']) * fe)], fe, *b['corps']['fondus'])
        sous[:len(y)] += y
        y = sous
    return mettre_au_niveau(rc, dossier, b, y, fe), dict(ressemblances=[round(float(v), 2) for v in notes], gardes=int(bons.sum()), decalages_ms=[round(float(v) / F * 1000, 2) for v in dec])


def demarrage(rc, dossier, b, L, sons, fe):
    """le demarreur et le moteur qui prend (la prise), puis la descente au ralenti jouee par les boucles memes de la voiture, pied leve : le son
    finit dans la boucle du ralenti, a sa hauteur et a son niveau. Il s'eteint en « sortie » secondes ; le jeu fait entrer la boucle pendant ce temps"""
    y = prendre(rc, dossier, b, b['de'], b['a'], fe)
    d, so, nf = b['descente'], b.get('sortie', 0.3), int(b.get('fondu', 0.15) * fe)
    T = d[-1][0] + b.get('tenue', 0.25) + so
    t = np.arange(int(T * fe)) / fe
    reg = np.exp(at.interpolate.PchipInterpolator([q[0] for q in d], np.log([q[1] for q in d]))(np.minimum(t, d[-1][0])))
    m = gagner(at.jouer(L, sons, reg, fe), fe, b.get('force'))
    na = lambda z: at.niveau_a(z * np.hanning(len(z)), fe)
    k = max(nf, int(0.15 * fe))                # la prise prend le niveau des boucles, la ou les deux se croisent
    y = gagner(y * 10 ** ((na(m[:k]) - na(y[-k:]) + b.get('niveau', 0)) / 20), fe, b.get('gains'))
    u = (np.arange(nf) + .5) / nf * np.pi / 2
    y[-nf:] *= np.cos(u)
    m[:nf] *= np.sin(u)
    out = np.zeros(len(y) + len(m) - nf)
    out[:len(y)] += y
    out[len(y) - nf:] += m
    a, z = int(b.get('entree', 0.004) * fe), int(so * fe)
    out[:a] *= 0.5 - 0.5 * np.cos(np.pi * (np.arange(a) + .5) / a)
    out[-z:] *= np.cos((np.arange(z) + .5) / z * np.pi / 2)
    info = dict(prise=round((len(out) - z) / fe, 3), fondu=so)
    if 'lance' in b:
        info['lance'] = round((b['lance'] - b['de']) / b.get('vitesse', 1.0), 3)
    return out, info


# ------------------------------------------------------------------ une voiture

def fabriquer(rc, dossier, vers, rapports=None):
    fe = rc.setdefault('fe', 24000)
    elec, autre = rc.get('genre') == 'electrique', rc.get('autre', {})
    listes = [(n, l) for n, l in (('charge', rc.get('charge', [])), ('leve', rc.get('leve', [])), ('autre', autre.get('moteur', []))) if l]
    fonds = [(n, l) for n, l in (('souffle', rc.get('souffle', [])), ('repos', rc.get('repos', [])), ('roulement', autre.get('roulement', []))) if l]
    rap = dict(id=rc['id'], boucles={}, bruits={})
    sons, faites = {}, []                      # faites : (liste, recette de la boucle, echantillons, regime)

    # 1. la phase commune : une premiere lecture donne le cycle moyen de chaque boucle, puis on relit chacune au bon endroit
    propres = [(n, e) for n, l in listes for e in l if 'meme' not in e]
    tours = {}
    if propres:
        q = sorted((e for _, e in propres), key=lambda e: e['tr'])
        res = [tronc(rc, dossier, e) for e in q]
        net = [np.mean([np.corrcoef(a, b)[0, 1] for a, b in zip(r.cycles()[:-1], r.cycles()[1:])]) if len(r.regime) > 1 else 0 for r in res]
        t, notes = at.caler([r.moyen() for r in res], [120 * cadence(rc, e)[1] for e in q], cadence(rc, q[0])[0], depart=int(np.argmax(net)))
        for k, e in enumerate(q):
            tours[e['s']] = t[k] - e.get('decale', 0) / cadence(rc, e)[0]
            rap['boucles'][e['s']] = dict(tourne=round(tours[e['s']], 4), accord_voisine=round(notes[k], 3), nettete=round(float(net[k]), 3))

    # 2. les boucles, puis le timbre commun a chaque liste
    for n, e in propres:
        y, r = boucle(rc, dossier, e, tours[e['s']], rap['boucles'][e['s']])
        rap['boucles'][e['s']]['avant'] = [None if np.isnan(v) else round(float(v), 1) for v in at.tiers(np.concatenate([r.y[d:d + r.nc] for d in r.debut]), fe) - at.niveau_a(r.y, fe)]
        k, cps, cyc = cadence(rc, e)
        faites.append([n, e, y, e['tr'] if elec else 120.0 * fe * cyc / len(y)])
    for n, _ in listes:
        groupe = [f for f in faites if f[0] == n]
        for f, c in zip(groupe, mettre_au_timbre(rc, [(f[2], f[3]) for f in groupe])):
            if not f[1].get('libre'):
                f[2] = at.egaliser(f[2], fe, list(zip(at.TIERS, c)), True)
                rap['boucles'][f[1]['s']]['correction'] = [round(float(v), 1) for v in c]
    for n, l in fonds:                         # roulement, air : rien a suivre
        for e in l:
            e.setdefault('grain', 0.12)
            faites.append([n, e, boucle(rc, dossier, e, 0.0, rap['boucles'].setdefault(e['s'], {}))[0], 0.0])

    # 3. toutes les boucles au meme niveau pondere A dans le paquet ; leur gain fait la courbe
    for f in faites:
        f[2] = f[2] - f[2].mean()
    A0 = max(-26.0, min([-16.0] + [at.niveau_a(f[2], fe) - at.db(np.abs(f[2]).max()) + at.db(PLAFOND) for f in faites]))
    L = {n: [] for n, _ in listes + fonds}

    def ligne(n, e, tr):
        """une entree de « meta » : le gain rend le niveau voulu, sur la section telle qu'elle est rangee"""
        s = e.get('meme') or e['s']
        q = dict(s=s, gain=1)
        if n in ('souffle', 'roulement'):
            q['v'] = e['v']
        elif n == 'repos':
            pass                               # toujours le meme, tant que le contact est mis
        else:
            q['tr'] = round(tr, 3)
            o = next(x for _, x in propres if x['s'] == s)
            if elec:
                q['hz'] = round(o['hz'] * tr / o['tr'], 2)
                if tr != o['tr']:              # un point de niveau : le jeu mene la boucle selon sa premiere citation, a son propre regime
                    q['propre'] = o['tr']
            else:
                q['cycles'] = cadence(rc, o)[2]
        v, d = niveau_voulu(rc, n, nom_reglage(q), tr, e.get('niveau', -24.0))
        q['gain'] = round(10 ** ((v - at.niveau_a(sons[s], fe)) / 20), 4)
        if d is not None and d != 1:
            q['dedans'] = d
        return q
    for n, e, y, tr in faites:
        y = y * 10 ** ((A0 - at.niveau_a(y, fe)) / 20)
        sons[e['s']] = np.round(y / max(1.0, np.abs(y).max() / PLAFOND) * 32767 / GRAIN) * GRAIN / 32767   # tres percussif : un peu moins fort, son gain le rattrape
        L[n].append(ligne(n, e, tr))
    for n in ('charge', 'leve'):
        for e in rc.get(n, []):
            if 'meme' in e:
                L[n].append(ligne(n, e, e['tr'] if elec and 'tr' in e else next(f[3] for f in faites if f[1]['s'] == e['meme'])))
    for n, _ in listes:
        L[n].sort(key=lambda q: q['tr'])
        for a, b in zip(L[n][:-1], L[n][1:]):
            if a['s'] != b['s'] and elec and abs(a['hz'] / a['tr'] * b['tr'] / b['hz'] - 1) > 0.01:
                a['accord'] = 0                # deux sifflements d'ordres differents (l'un a l'octave de l'autre) : leurs cycles ne se comparent pas
            elif a['s'] != b['s']:
                ca, cb = [cadence(rc, next(x for _, x in propres if x['s'] == q['s']))[2] for q in (a, b)]
                a['accord'] = round(max(-0.5, at.ressemblance(sons[a['s']], ca, sons[b['s']], cb, a['tr'], b['tr'], fe, 120 if not elec else cadence(rc, propres[0][1])[0] * a['tr'] / a['hz'])), 3)
        L[n].sort(key=lambda q: 'propre' in q)  # la premiere citation d'une boucle doit porter son propre regime

    # 4. les bruits ponctuels
    bruits = {}
    for nom, variantes in rc.get('bruits', {}).items():
        for b in variantes:
            f = b.get('fe', fe)
            if b['type'] == 'demarrage':
                y, info = demarrage(rc, dossier, b, L.get('leve') or L['charge'], sons, fe)
            elif b['type'] in ('extrait', 'moyenne'):
                y, info = dict(extrait=extrait, moyenne=moyenne)[b['type']](rc, dossier, b, f)
            else:
                raise ValueError('type inconnu : ' + b['type'])
            c = np.abs(y).max() / PLAFOND      # range pres de la pleine echelle ; le gain rend le niveau voulu
            sons[b['s']] = y / c
            r = rc.get('reglage', {}).get('bruits', {}).get(b['s'])
            if r:
                c = 10 ** ((r[0] - niveau_bruit(sons[b['s']], f, info.get('prise'))) / 20)
            q = dict(s=b['s'], gain=round(float(c), 4))
            if f != fe:
                q['fe'] = f
            q.update({k: info[k] for k in ('lance', 'prise', 'fondu') if k in info})
            if r and r[1] != 1:
                q['dedans'] = r[1]
            rap['bruits'][b['s']] = dict(info, secondes=round(len(y) / f, 3))
            bruits.setdefault(nom, []).append(q)

    # 5. le paquet
    meta = dict(v=1, fe=fe)
    if 'charge' in L:
        meta['moteur'] = dict(genre=rc['genre'], ralenti=rc['ralenti'], maxi=rc['maxi'], **{n: L[n] for n in ('charge', 'leve', 'souffle', 'repos') if n in L})
    if autre:
        meta['autre'] = {k: L[n] for k, n in (('moteur', 'autre'), ('roulement', 'roulement')) if n in L}
    if bruits:
        meta['bruits'] = bruits
    sections = [(s, (np.round(np.clip(y, -1, 1) * 32767 / GRAIN) * GRAIN).astype(np.int16), 0) for s, y in sons.items()]
    # un telephone reconnait un fichier qu'il garde deja a sa taille (js/sim/voiture-charge.js, adresse) : elle doit changer avec le contenu, meme pour
    # un seul gain retouche. La cale, 996 octets au plus, sort du contenu lui-meme : deux fabrications egales restent egales
    meta['cale'] = '.' * (zlib.crc32(json.dumps(meta, sort_keys=True).encode('utf8') + b''.join(y.tobytes() for _, y, _ in sections)) % 997)
    os.makedirs(vers, exist_ok=True)
    chemin = os.path.join(vers, rc['id'] + '-sons.bin')
    taille = commun.paquet(chemin, meta, sections)
    rap.update(taille=taille, A0=round(A0, 2), meta=meta)
    if rapports:
        os.makedirs(rapports, exist_ok=True)
        with open(os.path.join(rapports, rc['id'] + '-rapport.json'), 'w', encoding='utf8') as f:
            json.dump(rap, f, ensure_ascii=False, indent=1)
    dire(chemin, taille, sons, A0, L, bruits, rap, fe)
    return rap


def dire(chemin, taille, sons, A0, L, bruits, rap, fe):
    print('%s : %d octets (%.2f Mo), %d sons, niveau de rangement %.1f dB A' % (chemin, taille, taille / 1048576, len(sons), A0))
    for nom in L:
        for e in L[nom]:
            r = rap['boucles'].get(e['s'], {})
            print('  %-10s%-8s %s  %.2f s  gain %.3f  accord %.2f | reserve %s cycles, %s | %s blocs, coutures %s%s | correction maxi %.1f dB' % (
                nom, e['s'], '%7.1f tr/min' % e['tr'] if 'tr' in e else '%7.1f m/s   ' % e['v'] if 'v' in e else 'a l’arret    ', len(sons[e['s']]) / fe, e['gain'], e.get('accord', 0), r.get('reserve', '-'),
                ' a '.join('%.0f' % v for v in r.get('regimes', [0, 0, 0])[::2]), len(r.get('suite', [])),
                '%.2f a %.2f' % (min(r.get('coutures', [0])), max(r.get('coutures', [0]))),
                ', repris au bout de %.2f s' % r['retour'] if r.get('retour') else '', max(np.abs(r.get('correction', [0])))))
    for nom, v in bruits.items():
        for q in v:
            r = rap['bruits'][q['s']]
            print('  %-15s %-12s %.2f s  gain %.3f%s' % (nom, q['s'], len(sons[q['s']]) / q.get('fe', fe), q['gain'],
                  '  %d battements gardes sur %d, ressemblances %.2f a %.2f' % (r['gardes'], len(r['ressemblances']), min(r['ressemblances']), max(r['ressemblances'])) if 'gardes' in r else ''))


def guide(argv, raie):
    """--regime, --raie : suit un passage, imprime les points de la recette"""
    chemin, de, a, v = argv[0], float(argv[1]), float(argv[2]), [float(q) for q in argv[3:5 if raie else 6]]
    x, t0 = at.lire(chemin, de, a)
    x = at.signal.sosfiltfilt(at.signal.butter(2, 20, 'highpass', fs=at.FE, output='sos'), x)
    t, r, c = at.suivre_raie(x, at.FE, v[0], v[1], t0) if raie else at.suivre_regime(x, at.FE, int(v[0]), v[1], v[2], t0)
    g, i = [0], 0                              # on ne garde que les points utiles : 2 % d'ecart au plus
    while i < len(t) - 1:
        j = min(len(t) - 1, i + 25)
        while j > i + 1 and np.abs(np.interp(t[i:j + 1], [t[i], t[j]], [r[i], r[j]]) / r[i:j + 1] - 1).max() > 0.02:
            j -= 1
        g.append(j)
        i = j
    print('"regime": ' + json.dumps([[round(float(t[k]), 2), int(round(r[k]))] for k in g]))
    print('%s : mediane %.0f, de %.0f a %.0f ; nettete (dB) : mediane %.1f, plus faible %.1f a %.2f s' % ('Hz' if raie else 'tr/min', np.median(r), r.min(), r.max(), np.median(c), c.min(), t[int(c.argmin())]))
    if len(argv) > (5 if raie else 6):
        import dessin
        dessin.regime(x, at.FE, t0, t, r, 120 if raie else int(v[0]), argv[-1], os.path.basename(chemin))


def main():
    a = sys.argv[1:]
    if a and (a[0] == '--regime' and len(a) >= 7 or a[0] == '--raie' and len(a) >= 6):
        return guide(a[1:], a[0] == '--raie')
    vers, rapports, reste = DST, None, []
    while a:
        v = a.pop(0)
        if v == '--vers':
            vers = a.pop(0)
        elif v == '--rapport':
            rapports = a.pop(0)
        else:
            reste.append(v)
    if not reste:
        sys.exit(__doc__)
    for i in reste[1:] or sorted(f[:-5] for f in os.listdir(os.path.join(ICI, 'recettes')) if f.endswith('.json')):
        fabriquer(lire_recette(chemin_recette(i)), reste[0], vers, rapports)


if __name__ == '__main__':
    main()
