#!/usr/bin/env python3
"""Crampons : la table des matieres data/quad/quad.json. Pese tout ce qui est dans data/quad ; a relancer des qu'un fichier change.

    python3 outils/quad/table.py

quad.json = {version, cartes: {id: {nom, x0, z0, cote}}, fichiers: {chemin: octets}, v: {chemin: empreinte}} (docs/JEU-QUAD.md, par. 3.2).
v : les huit premiers chiffres du SHA-1 du fichier. Elle entre dans son adresse (js/sim/quad-charge.js) : un fichier refait au meme poids change
d'adresse et se reprend, un fichier inchange ne se reprend jamais, meme quand l'appli change de version ; et le telephone verifie, a l'arrivee,
qu'il a bien recu celui-la. A relancer apres le dernier fichier change, avant de publier : une empreinte en retard fait refuser le fichier.
"""
import hashlib, json, os

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.normpath(os.path.join(ICI, '..', '..'))
DST = os.path.join(RACINE, 'data', 'quad')

# les trois carres de 2 560 m, coin nord-ouest dans le repere du jeu
CARTES = {
    'barnabe': {'nom': 'Plateau de Saint-Barnabé', 'x0': -15360, 'z0': -12288, 'cote': 2560},
    'esterel': {'nom': 'Massif de l’Estérel', 'x0': -23040, 'z0': 16896, 'cote': 2560},
    'esteron': {'nom': 'Vallée de l’Estéron', 'x0': -4608, 'z0': -19968, 'cote': 2560},
}
SERVIS = ('.bin', '.webp', '.json')


def table():
    f, v = {}, {}
    for d, sous, noms in os.walk(DST):
        sous[:] = sorted(s for s in sous if not s.startswith('.'))
        for n in sorted(noms):
            p = os.path.relpath(os.path.join(d, n), DST).replace(os.sep, '/')
            if n.startswith('.') or not n.endswith(SERVIS) or p == 'quad.json':
                continue
            with open(os.path.join(d, n), 'rb') as s:                  # lu une seule fois : le poids et l'empreinte sont ceux du meme contenu
                o = s.read()
            f[p], v[p] = len(o), hashlib.sha1(o).hexdigest()[:8]
    t = {'version': 1, 'cartes': CARTES, 'fichiers': dict(sorted(f.items())), 'v': dict(sorted(v.items()))}
    os.makedirs(DST, exist_ok=True)
    p = os.path.join(DST, 'quad.json')
    with open(p + '.tmp', 'w', encoding='utf8') as s:
        json.dump(t, s, ensure_ascii=False, separators=(',', ':'))
    os.replace(p + '.tmp', p)
    return t


if __name__ == '__main__':
    t = table()
    par = {}
    for k, v in t['fichiers'].items():
        g = k.split('/')[0] if '/' in k else '.'
        par[g] = par.get(g, 0) + v
    print('quad.json :', len(t['fichiers']), 'fichiers,', round(sum(t['fichiers'].values()) / 1e6, 2), 'Mo', {k: round(v / 1e6, 2) for k, v in par.items()})
