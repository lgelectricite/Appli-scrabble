"""usage : python3 -I outils/sons/regler.py <id | recette.json> <paquet.bin> [--voiture <id>] [--tel-quel]

Regle les niveaux d'un paquet dans le vrai jeu, puis les ecrit dans la recette (champ « reglage », rien d'autre n'y change) : la fabrication suivante
les reprend, sans navigateur. Le paquet lu n'est pas modifie. Une vingtaine de secondes. A refaire quand une boucle ou js/sim/sons.js changent.

  boucles du moteur   a seize regimes, pied au plancher et pied leve, dehors et dedans : au plus pres de la version 69 (criteres 6 et 7), avec 7 a
                      8,5 dB entre les deux pedales (critere 5). « dedans » rend dans la cabine ce qu'elle retire a chaque boucle
  demarrage, arret    au niveau du ralenti, la ou le jeu passe de l'un a l'autre (critere 9)
  clignotant, levier  sous les clics de la version 69, au casque comme au telephone : 3 dB pour le tic, 1 pour le tac, 5 pour le levier (CLICS)
  circulation         le moteur puis le roulement de la voiture d'a cote, au niveau de la version 69
Le « souffle » et le « repos » d'une electrique, et les autres bruits, gardent le niveau de leur recette.

--voiture    la voiture du jeu dont on parle, si le nom du paquet ne le dit pas (essais)
--tel-quel   ne joue rien : recopie dans la recette les niveaux que le paquet porte deja (regle autrement)
Le jeu est celui de l'arbre ou se trouve ce script. Il faut NODE_PATH (playwright) et CHROMIUM_PATH.
"""
import json
import math
import os
import re
import sys
import tempfile

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [ICI, os.path.join(ICI, '..', 'corniche')]
import numpy as np
from scipy.optimize import minimize

import atelier as at
import commun
import fabriquer as F
import mesurer as M

CLICS = {'clignotant': -3.0, 'clignotant-fin': -1.0, 'comodo': -5.0, 'comodo-fin': -5.0}      # dB par rapport aux clics de la version 69 : un vrai declic, plus
# sec, perce davantage qu'un clic calcule du meme niveau ; a l'arret, il couvrait le ralenti
PEDALE = (7.0, 8.5)                            # dB entre pied au plancher et pied leve (de 5 a 7 dans la version 69)
REF = commun.lire_json(os.path.join(ICI, 'reference-v69.json'))


class Essai:
    """un paquet dont on change les niveaux sans toucher aux sons"""
    def __init__(self, chemin, voiture, dossier):
        with open(chemin, 'rb') as f:
            b = f.read()
        n = int.from_bytes(b[4:8], 'little')
        self.tete, self.corps, self.voiture = json.loads(b[8:8 + n]), b[8 + n:], voiture
        self.meta, self.chemin = self.tete['meta'], os.path.join(dossier, 'essai-sons.bin')

    def jouer(self, sc, meta=None):
        """le scenario joue par le jeu avec ce paquet (meta : une variante de ses reglages) ; le son en mono et sa cadence"""
        h = json.dumps(dict(self.tete, meta=meta or self.meta), ensure_ascii=False, separators=(',', ':')).encode('utf8')
        with open(self.chemin, 'wb') as f:
            f.write(b'GGP1' + len(h).to_bytes(4, 'little') + h + self.corps)
        x, fe = M.rendre(M.Paquet(self.chemin, self.voiture), sc)
        if x is None:
            sys.exit('rien n’a pu etre joue : NODE_PATH, CHROMIUM_PATH ? sinon le jeu refuse le paquet (raison ci-dessus)')
        return x, fe


def monter(q, dehors, dedans=None):
    """change le niveau d'une entree, en dB"""
    a = q.get('dedans', 1)
    q['gain'] = round(min(32.0, q.get('gain', 1) * 10 ** (dehors / 20)), 4)
    if dedans is not None:
        q['dedans'] = round(min(5.0, max(0.2, a * 10 ** ((dedans - dehors) / 20))), 3)


def parts(L, n):
    """ce que vaut, au regime n, un decibel de plus sur chaque boucle : la loi du jeu, en ligne droite d'une boucle a la suivante"""
    p, x = np.zeros(len(L)), [math.log(q['tr']) for q in L]
    if len(L) == 1 or math.log(n) <= x[0]:
        p[0] = 1
        return p
    i = min(len(L) - 2, max(0, int(np.searchsorted(x, math.log(n))) - 1))
    u = (math.log(n) - x[i]) / (x[i + 1] - x[i])
    u = u if u <= 1 else 1 + (u - 1) / 2       # apres la derniere boucle : la moitie de la pente
    p[i], p[i + 1] = 1 - u, u
    return p


def resoudre(W, ecart, pedale=None):
    """les corrections (dB) qui ramenent les ecarts au plus pres de zero : 2 dB est la tolerance, un grand ecart coute bien plus que plusieurs petits.
    pedale : (lignes, dB mesures) entre pied au plancher et pied leve, a garder entre les bornes de PEDALE, a 1 dB pres"""
    def cout(d):
        r = (ecart + W @ d) / 2
        c, g = (r ** 2 / 4 + r ** 4).sum() + 1e-3 * d @ d, W.T @ (r / 2 + 4 * r ** 3) / 2 + 2e-3 * d
        if pedale:
            p = pedale[1] + pedale[0] @ d
            p = p - np.clip(p, *PEDALE)
            c, g = c + (p ** 2 / 4 + p ** 4).sum(), g + pedale[0].T @ (p / 2 + 4 * p ** 3)
        return c, g
    return minimize(cout, np.zeros(W.shape[1]), jac=True, method='BFGS').x


def boucles(E):
    """les boucles du moteur de la voiture"""
    m, V = E.meta['moteur'], REF['moteurs'][M.JEU[E.voiture][0]]
    elec, C, L = m['genre'] == 'electrique', *[sorted(m.get(n) or [], key=lambda q: q['tr']) for n in ('charge', 'leve')]
    bas = max(m['ralenti'], 0.06 * m['maxi'])
    N, D = np.exp(np.linspace(math.log(bas), math.log(m['maxi'] * 0.99), 16)), 2.6 if elec else 1.3
    etats = [(n, c, i) for i in (0, 1) for c in (1, 0) for n in N]
    sc = dict(secondes=len(etats) * D, paliers=True, points=[[k * D, dict(tours=n, charge=c, interieur=i, distance=0 if i else 2, vitesse=0, marche=1)] for k, (n, c, i) in enumerate(etats)])
    v69 = np.array([[np.interp(np.log(N), np.log(np.maximum(V[i + '-' + c]['tr'], 1)), V[i + '-' + c]['a']) for c in ('charge', 'leve')] for i in ('dehors', 'dedans')])
    haut = np.ones(len(N), bool) if not L or C[-1]['tr'] <= 1.4 * L[-1]['tr'] else N <= L[-1]['tr']     # au-dela, pied leve, le jeu passe a la boucle en charge
    Pc, Pl = np.array([parts(C, n) for n in N]), np.array([parts(L or C, n) for n in N])
    zc, zl = np.zeros(Pc.shape), np.zeros(Pl.shape)
    for tour in range(7):
        x, fe = E.jouer(sc)
        A = np.array([M.niveau(x[int((k * D + 0.45) * fe):int((k + 1) * D * fe) - 800], fe) for k in range(len(etats))]).reshape(2, 2, len(N))
        e = A - v69
        if L:
            d = np.array([resoudre(np.vstack([np.hstack([Pc, zl]), np.hstack([zc, Pl])[haut]]), np.concatenate([e[i, 0], e[i, 1][haut]]), (np.hstack([Pc, -Pl])[haut], (A[i, 0] - A[i, 1])[haut])) for i in (0, 1)])
        else:
            d = np.array([resoudre(np.vstack([Pc, Pc]), e[i].ravel()) for i in (0, 1)])
        if tour == 6 or np.abs(d).max() < 0.1:
            break
        for k, q in enumerate(C + L):
            monter(q, d[0, k], d[1, k])
    p = A[:, 0] - A[:, 1]
    print('  boucles : %d tours ; %+.1f a %+.1f dB de la version 69 ; pedale %.1f a %.1f dB' % (tour, e.min(), e.max(), p.min(), p.max()))


def relais(E, nom):
    """demarrage, arret : le niveau du ralenti, la ou l'on passe du bruit a la boucle, ou de la boucle au bruit"""
    B, ral = E.meta['bruits'], E.meta['moteur']['ralenti']
    for q in B[nom]:
        n = next(s['n'] for s in E.tete['sections'] if s['nom'] == q['s']) / q.get('fe', E.meta.get('fe', 24000))
        p = 0 if nom == 'arret' else q.get('prise', max(0, n - 0.35))
        for tour in range(5):
            d = []
            for i in (0, 1):
                etat = dict(tours=ral, charge=0, interieur=i, distance=0 if i else 2, vitesse=0)
                sc = dict(secondes=4, paliers=True, points=[[0, dict(etat, marche=1)], [2, dict(etat, marche=0)]]) if nom == 'arret' else dict(secondes=p + 4, demarrer=0, interieur=i, points=[[0, dict(etat, marche=1)]])
                x, fe = E.jouer(sc, dict(E.meta, bruits=dict(B, **{nom: [q]})))
                niv = lambda a, b: M.niveau(x[int(max(0, a) * fe):int(b * fe)], fe)
                d.append(niv(2.03, 2.23) - niv(0.7, 1.95) if nom == 'arret' else niv(p - 0.22, p) - niv(p + 1.2, p + 3.9))
            if max(map(abs, d)) < 0.2 or tour == 4:
                break
            monter(q, -d[0], -d[1])
        print('  %-14s %-12s a %+.1f dB du ralenti dehors, %+.1f dedans' % (nom, q['s'], d[0], d[1]))


def clics(E):
    """le clignotant et son levier : chaque variante jouee seule, contre les clics de la version 69"""
    B, tous = E.meta['bruits'], [(n, q) for n in ('clignotant', 'clignotant-fin', 'comodo', 'comodo-fin') for q in E.meta['bruits'].get(n, [])]
    for tour in (0, 1):                        # le second tour verifie
        for nom, q in tous:
            v = REF['bruits']['clignotant-fin' if nom.endswith('-fin') else 'clignotant']
            x, fe = E.jouer(dict(secondes=1.2, points=[[0, dict(tours=0, charge=0, interieur=1, distance=0, vitesse=0, marche=0)]], sons=[dict(t=0.3, nom=nom, volume=v['volume'])]), dict(E.meta, bruits=dict(B, **{nom: [q]})))
            f = np.fft.rfftfreq(len(x), 1 / fe)
            a, t = M.crete50(x, fe), M.crete50(np.fft.irfft(np.fft.rfft(x) * M.telephone(f), len(x)), fe)
            d = (a - v['a'] + t - v['tel']) / 2 - CLICS[nom]
            if tour:
                print('  %-14s %-12s %.1f dB A, au telephone %.1f (version 69 : %.1f et %.1f)' % (nom, q['s'], a, t, v['a'], v['tel']))
            else:
                monter(q, -d)


def voisine(E):
    """la voiture d'a cote, a huit metres, a toutes les allures : son moteur d'abord, puis l'air qu'elle deplace"""
    a, V = E.meta['autre'], REF['autre']
    pw = lambda v: 10 ** (np.array(v) / 10)
    for tour in range(5):
        mo, tout, tel = M.niveaux_voisine(E.jouer)
        d = resoudre(np.array([parts(a['moteur'], 850 + 95 * v) for v in V['v']]), mo - np.array(V['moteur']))
        r = 0.0
        if a.get('roulement'):
            k = np.array(V['v']) >= 8
            r = float(np.median((10 * np.log10(np.maximum(pw(tout) - pw(mo), 1e-9)) - 10 * np.log10(np.maximum(pw(V['tout']) - pw(V['moteur']), 1e-9)))[k]))
        if max(np.abs(d).max(), abs(r)) < 0.1 or tour == 4:
            break
        for q, v in zip(a['moteur'], d):
            monter(q, v)
        for q in a.get('roulement', []):
            monter(q, -r)
    e, t = tout - np.array(V['tout']), tel - np.array(V['tel'])
    print('  voiture d’a cote : %+.1f a %+.1f dB de la version 69, de 0 a %d m/s ; au telephone %+.1f a %+.1f' % (e.min(), e.max(), V['v'][-1], t.min(), t.max()))


def recopier(recette, meta, sons):
    """les niveaux, ecrits dans la recette : seul « reglage » change, le reste du fichier garde sa forme"""
    fe, m, a = meta.get('fe', 24000), meta.get('moteur', {}), meta.get('autre', {})
    niv = lambda q, n: [round(n + float(at.db(q.get('gain', 1))), 2), q.get('dedans', 1)]
    r = {n: {F.nom_reglage(q): niv(q, at.niveau_a(sons[q['s']], fe)) for q in l} for n, l in (('charge', m.get('charge')), ('leve', m.get('leve')), ('souffle', m.get('souffle')), ('repos', m.get('repos')), ('autre', a.get('moteur')), ('roulement', a.get('roulement'))) if l}
    with open(recette, encoding='utf8') as f:
        texte = f.read()
    avant = json.loads(texte)
    siens = {q['s'] for l in avant.get('bruits', {}).values() for q in l}  # un bruit commun se regle dans sa propre recette (recettes/communs)
    b = {q['s']: niv(q, F.niveau_bruit(sons[q['s']], q.get('fe', fe), q.get('prise'))) for l in meta.get('bruits', {}).values() for q in l if q['s'] in siens}
    if b:
        r['bruits'] = b
    texte = re.sub(r',\s*"reglage"\s*:\s*\{.*\}\s*\}\s*$', '\n}\n', texte, flags=re.S).rstrip()
    assert texte.endswith('}')
    texte = texte[:-1].rstrip() + ',\n "reglage": {\n' + ',\n'.join('  "%s": { %s }' % (n, ', '.join('"%s": %s' % (s, json.dumps(v)) for s, v in q.items())) for n, q in r.items()) + '\n }\n}\n'
    apres = json.loads(texte)
    assert {k: v for k, v in avant.items() if k != 'reglage'} == {k: v for k, v in apres.items() if k != 'reglage'}, 'la recette aurait change ailleurs'
    with open(recette, 'w', encoding='utf8') as f:
        f.write(texte)
    print('%s : niveaux de %d sons ecrits' % (recette, sum(len(q) for q in r.values())))


def main():
    a = sys.argv[1:]
    voiture = a.pop(a.index('--voiture') + 1) if '--voiture' in a else None
    tel = '--tel-quel' in a
    a = [v for v in a if not v.startswith('--')]
    if len(a) != 2:
        sys.exit(__doc__)
    recette = F.chemin_recette(a[0])
    P = M.Paquet(a[1], voiture)
    with tempfile.TemporaryDirectory() as d:
        E = Essai(a[1], P.voiture, d)
        manque = [s for n in ('charge', 'leve') for s in {q['s'] for q in (E.meta.get('moteur') or {}).get(n, [])} ^ {e.get('meme', e.get('s')) for e in F.lire_recette(recette).get(n, [])}]
        if manque:
            sys.exit('la recette et le paquet ne parlent pas des memes boucles : ' + ', '.join(manque))
        if not tel:
            print('%s, joue par le jeu (%s)' % (a[1], P.voiture))
            if E.meta.get('moteur'):
                boucles(E)
                for n in ('demarrage', 'arret'):
                    if (E.meta.get('bruits') or {}).get(n) and E.meta['moteur']['genre'] != 'electrique':
                        relais(E, n)
            if E.meta.get('autre'):
                voisine(E)
            if E.meta.get('bruits'):
                clics(E)
        recopier(recette, E.meta, P.sons)


if __name__ == '__main__':
    main()
