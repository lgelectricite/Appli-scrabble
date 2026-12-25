"""usage : python3 -I outils/sons/inscrire.py <arbre> [--verifier]

Met dans <arbre>/data/corniche/corniche.json (« fichiers ») le nom et la taille des paquets de sons voitures/*-sons.bin presents sur le
disque, et en ote ceux qui n'y sont plus. Rien d'autre ne change : ni « version » (les fichiers deja sur les telephones ne se
retelechargent pas), ni l'ordre, ni la mise en forme. Si le fichier ne se reecrit pas a l'octet pres, le programme s'arrete sans rien ecrire.
--verifier : ne touche a rien, dit seulement si tout est a jour (code de sortie 1 sinon).
"""
import glob
import json
import os
import sys


def ecrire(j):
    return json.dumps(j, ensure_ascii=False, separators=(',', ':'))


def main():
    a = [v for v in sys.argv[1:] if not v.startswith('--')]
    if len(a) != 1:
        sys.exit(__doc__)
    base = os.path.join(a[0], 'data', 'corniche')
    chemin = os.path.join(base, 'corniche.json')
    with open(chemin, encoding='utf8', newline='') as f:
        avant = f.read()
    fin = avant[len(avant.rstrip('\r\n')):]
    j = json.loads(avant)
    if ecrire(j) + fin != avant:
        sys.exit(chemin + ' : mise en forme inattendue, rien n’est change')
    F = j['fichiers']
    est = lambda k: k.startswith('voitures/') and k.endswith('-sons.bin')
    neuf = {'voitures/' + os.path.basename(p): os.path.getsize(p) for p in glob.glob(os.path.join(base, 'voitures', '*-sons.bin'))}
    vieux = {k: v for k, v in F.items() if est(k)}
    G = {k: neuf[k] if est(k) else v for k, v in F.items() if not est(k) or k in neuf}
    for k in sorted(neuf):                     # a sa place dans l'ordre alphabetique, comme les autres
        if k not in G:
            cles = list(G)
            i = next((i for i, c in enumerate(cles) if c.startswith('voitures/') and c > k), None)
            if i is None:
                i = max((i + 1 for i, c in enumerate(cles) if c.startswith('voitures/')), default=len(cles))
            G = dict(list(G.items())[:i] + [(k, neuf[k])] + list(G.items())[i:])
    j['fichiers'] = G
    for k in sorted(set(neuf) | set(vieux)):
        print('  %-42s %s' % (k, '%d octets' % neuf[k] + ('' if vieux.get(k) == neuf[k] else ' (avant : %s)' % vieux.get(k, 'absent')) if k in neuf else 'ote'))
    print('  total : %d octets (%.2f Mo)' % (sum(neuf.values()), sum(neuf.values()) / 1048576))
    if neuf == vieux:
        print(chemin + ' : deja a jour')
        return
    if '--verifier' in sys.argv:
        sys.exit(chemin + ' : pas a jour')
    with open(chemin, 'w', encoding='utf8', newline='') as f:
        f.write(ecrire(j) + fin)
    print(chemin + ' : mis a jour (version %s, inchangee)' % j['version'])


if __name__ == '__main__':
    main()
