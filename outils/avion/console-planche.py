"""Range les pièces rendues sur une planche et l'écrit dans js/sim/avion-console.js, entre les deux repères.
   python3 console-planche.py dossier-des-rendus avion-console.js [qualite]"""
import sys, json, base64, io, re
from PIL import Image
import numpy as np
D, JS, Q = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 82
inv = json.load(open(D + '/inventaire.json'))
P = []
for n, i in inv.items():
    if n.startswith('tirette') or n == 'cache3l': continue
    a = np.asarray(Image.open('%s/%s.png' % (D, n)).convert('RGBA')).astype(np.float32)
    if i['lueur']:                       # lumière seule : on en fait une image à transparence, à ajouter
        rgb = np.clip(a[..., :3] - 7, 0, 255) * 255 / 248
        al = rgb.max(axis=2); k = np.where(al > 0, 255 / np.maximum(al, 1), 0)[..., None]
        a = np.dstack([rgb * k, al])
    else:                                # l'ombre lointaine finit à zéro, sinon le bord de la case se voit
        al = a[..., 3]; a[..., 3] = np.where(al > 150, al, np.clip(al - 10, 0, 255) * 150 / 140)
        h, w = al.shape; bx = np.minimum(np.arange(w), np.arange(w)[::-1]); by = np.minimum(np.arange(h), np.arange(h)[::-1])
        bord = np.clip(np.minimum.outer(by, bx) / 14.0, 0, 1); a[..., 3] = np.where(al > 200, a[..., 3], a[..., 3] * bord)
    # couleur propre sous le transparent : la compression n'y dessine pas de halo
    a[..., :3] = np.where(a[..., 3:] < 1, 0, a[..., :3])
    ys, xs = np.where(a[..., 3] >= (10 if i['lueur'] else 3))
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    P.append((n, Image.fromarray(np.clip(a[y0:y1, x0:x1] + .5, 0, 255).astype(np.uint8), 'RGBA'), i['ox'] * 3 - x0, i['oy'] * 3 - y0, i['lueur']))
P.sort(key=lambda p: (-p[1].height, p[0]))
W = 2048; x = y = hl = 0; T = {}; pos = []
for n, im, ox, oy, lu in P:
    if x + im.width + 2 > W: x = 0; y += hl + 2; hl = 0
    pos.append((im, x, y)); T[n] = [x, y, im.width, im.height, round(float(ox), 1), round(float(oy), 1)]
    x += im.width + 2; hl = max(hl, im.height)
H = y + hl
pl = Image.new('RGBA', (W, H)); [pl.paste(im, (a, b)) for im, a, b in pos]
b = io.BytesIO(); pl.save(b, 'WEBP', quality=Q, alpha_quality=80, method=6, exact=False)
pl.save(D + '/planche.png')
s = open(JS, encoding='utf8').read()
d, f = '/* PLANCHE : écrite par l’outil, ne pas retoucher */', '/* FIN DE LA PLANCHE */'
i, j = s.index(d), s.index(f)
bloc = d + "\n  PLANCHE = { l: %d, h: %d, cases: %s,\n    image: 'data:image/webp;base64,%s' };\n  " % (W, H, json.dumps(T, separators=(',', ':')), base64.b64encode(b.getvalue()).decode())
open(JS, 'w', encoding='utf8').write(s[:i] + bloc + s[j:])
print(W, H, len(P), 'pièces', len(b.getvalue()) // 1024, 'Ko')
