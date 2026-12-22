#!/usr/bin/env python3
"""GGgames - Corniche : matieres CC0 (Poly Haven) ramenees a 512 x 512, raccordees, legeres.

    python3 -I outils/corniche/matieres.py <matieres> [planche]     ecrit data/corniche/mat/<nom>.webp et <nom>-r.webp

<nom>.webp    couleur (sRVB), a moitie assombrie dans les creux ; ramenee a une teinte moyenne connue (mat.json : teinte)
<nom>-r.webp  R, V = normale (x a droite, y vers le haut de l'image, 128 = plat) ; B = rugosite
Telechargement avec reprise dans <matieres>/<identifiant>/. Licence CC0 : voir data/corniche/CREDITS.md."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
from commun import DST
from telecharger import lire, poser

N = 512
# nom : identifiant Poly Haven, part gardee (1 = toute la photo), cote en metres une fois posee, qualites, teinte moyenne voulue (ou None), saturation
MATIERES = {
    'enrobe': ('asphalt_04', 1, 4.0, 74, 74, None),
    'enrobe-use': ('asphalt_02', 1, 3.0, 74, 74, None),
    'gravier': ('gravel_floor_02', 1, 2.0, 60, 64, (150, 143, 131)),
    'pierre': ('rustic_stone_wall_02', 1, 2.0, 66, 68, (156, 144, 124)),
    'moellon': ('coral_stone_wall', 1, 2.5, 66, 68, (164, 154, 137)),
    'roche': ('rock_face_03', 1, 4.0, 66, 68, (160, 152, 138), .7),
    'crepi': ('painted_plaster_wall', 1, 2.5, 74, 74, None),
    'terre': ('dry_ground_rocks', 1, 2.5, 66, 70, (146, 127, 103), .7),
    'garrigue': ('forrest_ground_01', 1, 2.5, 66, 70, (120, 114, 82), .7),
    'beton': ('concrete_wall_008', 1, 3.0, 74, 74, None),
    'tuile': ('clay_roof_tiles_02', 1, 2.0, 70, 74, (176, 124, 96), .55),
    'pave': ('cobblestone_square', 1, 1.5, 62, 66, (138, 132, 123)),
}


def prendre(dossier, ident):
    d = os.path.join(dossier, ident)
    os.makedirs(d, exist_ok=True)
    f = os.path.join(d, 'fichiers.json')
    if not os.path.exists(f):
        poser(f, lire('https://api.polyhaven.com/files/' + ident))
    j = json.load(open(f, encoding='utf8'))
    out = {}
    for cle, noms in (('couleur', ('Diffuse', 'diffuse', 'Color', 'col_01', 'diff')), ('normale', ('nor_gl',)), ('rugosite', ('Rough', 'rough')), ('creux', ('AO', 'ao'))):
        n = next((k for k in noms if k in j), None)
        if n is None:
            continue
        a = j[n]['1k']
        e = 'png' if 'png' in a and cle == 'normale' else 'jpg'
        u = a[e]['url']
        if not u.startswith('https://dl.polyhaven.org/'):
            raise SystemExit('adresse inattendue ' + u)
        c = os.path.join(d, cle + '.' + e)
        if not os.path.exists(c):
            poser(c, lire(u))
        out[cle] = c
    return out


def image(chemin, canaux=3):
    im = Image.open(chemin)
    a = np.asarray(im).astype(float)
    if a.max() > 255:
        a = a / 257
    if a.ndim == 2:
        a = np.repeat(a[..., None], 3, 2)
    return a[..., :canaux] / 255


def reduire(a, n=N):
    """moyenne exacte par blocs : une image raccordee le reste"""
    k = a.shape[0] // n
    return a[:k * n, :k * n].reshape(n, k, n, k, -1).mean((1, 3))


lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
srvb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 0, 1) ** (1 / 2.4) - .055)


def fabriquer(dossier):
    os.makedirs(os.path.join(DST, 'mat'), exist_ok=True)
    meta, total = {}, 0
    for nom, v in MATIERES.items():
        ident, part, cote, q1, q2, teinte = v[:6]
        f = prendre(dossier, ident)
        c = reduire(lin(image(f['couleur'])))
        if 'creux' in f:
            c = c * (.5 + .5 * reduire(image(f['creux'])[..., :1]))
        if len(v) > 6:
            g = c @ np.array([.2126, .7152, .0722])
            c = np.clip(g[..., None] + (c - g[..., None]) * v[6], 0, 1)
        if teinte:
            c = c * (lin(np.array(teinte) / 255.) / c.mean((0, 1)))
        nn = image(f['normale']) * 2 - 1
        nn = reduire(nn)
        nn /= np.linalg.norm(nn, axis=2, keepdims=True)
        r = reduire(image(f['rugosite'])[..., :1])
        a = np.round(np.clip(srvb(np.clip(c, 0, 1)), 0, 1) * 255).astype(np.uint8)
        b = np.round(np.concatenate([nn[..., :2] * .5 + .5, r], 2) * 255).astype(np.uint8)
        o = []
        for suf, im, q in (('', a, q1), ('-r', b, q2)):
            p = os.path.join(DST, 'mat', nom + suf + '.webp')
            Image.fromarray(im).save(p, quality=q, method=6)
            o.append(os.path.getsize(p))
        total += sum(o)
        meta[nom] = {'cote': cote, 'teinte': [round(float(v), 4) for v in lin(np.asarray(Image.open(os.path.join(DST, 'mat', nom + '.webp')).convert('RGB')) / 255.).mean((0, 1))]}
        print('%-12s %-22s %4d + %4d Ko  teinte %s' % (nom, ident, o[0] // 1024, o[1] // 1024, meta[nom]['teinte']))
    print('matieres : %.2f Mo' % (total / 1e6))
    return meta


def planche(chemin):
    """chaque matiere repetee 2 x 2 : un raccord visible saute aux yeux"""
    k = 6
    im = Image.new('RGB', (k * 330, (len(MATIERES) + k - 1) // k * 660))
    for i, n in enumerate(MATIERES):
        for s, suf in enumerate(('', '-r')):
            t = Image.open(os.path.join(DST, 'mat', n + suf + '.webp')).convert('RGB').resize((163, 163))
            for a in range(4):
                im.paste(t, (i % k * 330 + a % 2 * 163, i // k * 660 + s * 330 + a // 2 * 163))
    im.save(chemin)


if __name__ == '__main__':
    m = fabriquer(sys.argv[1])
    p = os.path.join(DST, 'mat', 'mat.json')
    j = json.load(open(p, encoding='utf8')) if os.path.exists(p) else {}
    j['matieres'] = m
    with open(p, 'w', encoding='utf8') as f:
        json.dump(j, f, ensure_ascii=False, separators=(',', ':'))
    if len(sys.argv) > 2:
        planche(sys.argv[2])
