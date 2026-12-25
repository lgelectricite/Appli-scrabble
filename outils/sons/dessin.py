"""Corniche, les vrais bruits : les planches (spectrogrammes et courbes en PNG). Ne se lance pas : fabriquer.py et mesurer.py s'en servent."""
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFont

_P = np.array([[8, 8, 20], [32, 12, 74], [87, 16, 110], [137, 34, 106], [188, 55, 84], [228, 90, 49], [249, 142, 9], [249, 201, 50], [252, 255, 180]], float)
TEINTES = np.stack([np.interp(np.linspace(0, 8, 256), np.arange(9), _P[:, c]) for c in range(3)], 1).astype(np.uint8)
ENCRE, GRIS, TRAIT = (28, 30, 36), (120, 124, 134), (226, 228, 233)
COULEURS = [(20, 92, 190), (214, 84, 20), (22, 130, 86), (150, 60, 170), (176, 134, 0), (90, 96, 110), (200, 40, 80), (0, 140, 160)]


def police(t, gras=False):
    p = '/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf' % ('-Bold' if gras else '')
    return ImageFont.truetype(p, t) if os.path.exists(p) else ImageFont.load_default()


def _pas(a, b, n):
    """de beaux chiffres pour graduer de a a b"""
    e = (b - a) / max(n, 1)
    d = 10 ** math.floor(math.log10(e)) if e > 0 else 1
    e = next((k * d for k in (1, 2, 5, 10) if k * d >= e), 10 * d)
    return [k * e for k in range(math.ceil(a / e - 1e-9), math.floor(b / e + 1e-9) + 1)]


def _texte(v):
    return ('%.0f' % v if abs(v) >= 100 or v == int(v) else '%.2f' % v if abs(v) < 1 else '%.1f' % v).replace('.', ',')


def spectre(x, fe, larg, haut, fmin, fmax, fen=0.03, plage=70, log=True, ref=None):
    """image (haut x larg) d'un spectrogramme, du bleu nuit (faible) au jaune (fort) ; ref : le niveau du haut de l'echelle"""
    n = max(64, int(fen * fe))
    nf = max(2048, 1 << int(math.ceil(math.log2(n * 2))))
    w = np.hanning(n)
    z = np.concatenate([np.zeros(n // 2), x, np.zeros(n)])
    pos = (np.arange(larg) + 0.5) / larg * len(x)
    f = np.fft.rfftfreq(nf, 1 / fe)
    b = fmin * (fmax / fmin) ** (np.arange(haut + 1) / haut) if log else np.linspace(fmin, fmax, haut + 1)
    M = np.zeros((haut, larg))
    ib = np.searchsorted(f, b)
    for s in range(0, larg, 128):
        i = pos[s:s + 128].astype(int)[:, None] + np.arange(n)[None]
        A = np.abs(np.fft.rfft(z[np.minimum(i, len(z) - 1)] * w, nf, axis=1)) / (n / 4)
        for h in range(haut):
            a, c = ib[h], ib[h + 1]
            if c > a + 1:
                M[h, s:s + 128] = A[:, a:c].max(1)
            else:                              # case plus fine que l'analyse : entre deux raies
                u = min(max((b[h] + b[h + 1]) / 2 / f[1], 0), len(f) - 2)
                k = int(u)
                M[h, s:s + 128] = A[:, k] * (1 - (u - k)) + A[:, k + 1] * (u - k)
    G = 20 * np.log10(M + 1e-9)
    ref = np.percentile(G, 99.8) if ref is None else ref
    return TEINTES[np.clip((G - ref + plage) / plage * 255, 0, 255).astype(np.uint8)][::-1], ref


def planche(chemin, titre, panneaux, larg=1500, notes=''):
    """panneaux : une liste de dict empiles de haut en bas.
    { genre: 'spectre', titre, x, fe, fmin, fmax, haut, fen, log, t0, traits [[s, texte], ...], courbes [[s, Hz, couleur], ...], plage }
    { genre: 'courbes', titre, haut, series [{ nom, x, y, couleur, points }], xlog, xlim, ylim, xnom, ynom, traits [[x, texte]], bandes [[y0, y1]] }"""
    mg, md, F, P, B = 74, 18, police(13), police(12), police(14, True)
    H = 46 + sum(p.get('haut', 300) + 58 for p in panneaux) + (18 * (notes.count('\n') + 1) + 8 if notes else 0)
    im = Image.new('RGB', (larg, H), (255, 255, 255))
    d = ImageDraw.Draw(im)
    d.text((14, 12), titre, font=police(17, True), fill=ENCRE)
    y0, L = 46, larg - mg - md
    for p in panneaux:
        h = p.get('haut', 300)
        d.text((mg, y0), p.get('titre', ''), font=B, fill=ENCRE)
        y0 += 22
        if p['genre'] == 'spectre':
            x, fe, t0 = p['x'], p['fe'], p.get('t0', 0.0)
            fmin, fmax, log = p.get('fmin', 50), p.get('fmax', fe / 2), p.get('log', True)
            img, _ = spectre(x, fe, L, h, fmin, fmax, p.get('fen', 0.03), p.get('plage', 70), log, p.get('ref'))
            im.paste(Image.fromarray(img), (mg, y0))
            T = len(x) / fe
            X = lambda t: mg + (t - t0) / T * L
            Y = (lambda f: y0 + h - math.log(max(f, fmin) / fmin) / math.log(fmax / fmin) * h) if log else (lambda f: y0 + h - (f - fmin) / (fmax - fmin) * h)
            for f in ([50, 100, 200, 500, 1000, 2000, 5000, 10000] if log else _pas(fmin, fmax, 6)):
                if fmin <= f <= fmax:
                    d.line([(mg - 4, Y(f)), (mg, Y(f))], fill=GRIS)
                    d.text((mg - 8, Y(f)), _texte(f), font=P, fill=GRIS, anchor='rm')
            for t in _pas(t0, t0 + T, 12):
                d.line([(X(t), y0 + h), (X(t), y0 + h + 4)], fill=GRIS)
                d.text((X(t), y0 + h + 6), _texte(t) + ' s', font=P, fill=GRIS, anchor='ma')
            for c in p.get('courbes', []):
                pts = [(X(a), Y(b)) for a, b in zip(c[0], c[1]) if fmin <= b <= fmax]
                if len(pts) > 1:
                    d.line(pts, fill=c[2] if len(c) > 2 else (255, 255, 255), width=1)
            for t in p.get('traits', []):
                for q in range(y0, y0 + h, 8):
                    d.line([(X(t[0]), q), (X(t[0]), q + 3)], fill=(255, 255, 255))
                d.text((X(t[0]) + 4, y0 + 3), t[1], font=P, fill=(255, 255, 255))
        else:
            S = p['series']
            tous = np.concatenate([np.asarray(s['x'], float) for s in S])
            v = np.concatenate([np.asarray(s['y'], float) for s in S])
            v = v[np.isfinite(v)]
            x0, x1 = p.get('xlim') or (tous.min(), tous.max())
            a, b = p.get('ylim') or (v.min() - 0.06 * (np.ptp(v) + 1e-9), v.max() + 0.06 * (np.ptp(v) + 1e-9))
            lx = (lambda t: math.log(max(t, 1e-9))) if p.get('xlog') else (lambda t: t)
            X = lambda t: mg + (lx(t) - lx(x0)) / (lx(x1) - lx(x0)) * L
            Y = lambda q: y0 + h - (min(max(q, a), b) - a) / (b - a) * h
            for q in p.get('bandes', []):
                d.rectangle([mg, Y(q[1]), mg + L, Y(q[0])], fill=(238, 243, 250))
            for q in _pas(a, b, 6):
                d.line([(mg, Y(q)), (mg + L, Y(q))], fill=TRAIT)
                d.text((mg - 8, Y(q)), _texte(q), font=P, fill=GRIS, anchor='rm')
            gx = p.get('xgrad') or ([t for t in (20, 50, 100, 200, 400, 800, 1600, 3200, 6400, 12800) if x0 <= t <= x1] if p.get('xlog') and x1 / x0 > 8 else
                                    [t for t in (800, 1000, 1200, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 8000) if x0 <= t <= x1] if p.get('xlog') else _pas(x0, x1, 12))
            for t in gx:
                d.line([(X(t), y0 + h), (X(t), y0 + h + 4)], fill=GRIS)
                d.text((X(t), y0 + h + 6), _texte(t), font=P, fill=GRIS, anchor='ma')
            for t in p.get('traits', []):
                d.line([(X(t[0]), y0), (X(t[0]), y0 + h)], fill=(198, 202, 212))
                d.text((X(t[0]) + 3, y0 + 2), t[1], font=P, fill=GRIS)
            d.rectangle([mg, y0, mg + L, y0 + h], outline=(180, 184, 194))
            cx = mg + 10
            for k, s in enumerate(S):
                c = s.get('couleur') or COULEURS[k % len(COULEURS)]
                pts = [(X(t), Y(q)) for t, q in zip(s['x'], s['y']) if np.isfinite(q) and x0 <= t <= x1]
                if s.get('points'):
                    for q in pts:
                        d.ellipse([q[0] - 3, q[1] - 3, q[0] + 3, q[1] + 3], fill=c)
                elif len(pts) > 1:
                    d.line(pts, fill=c, width=s.get('trait', 2), joint='curve')
                if s.get('nom'):
                    d.rectangle([cx, y0 + h - 17, cx + 12, y0 + h - 8], fill=c)
                    d.text((cx + 17, y0 + h - 20), s['nom'], font=F, fill=ENCRE)
                    cx += 34 + d.textlength(s['nom'], font=F)
            if p.get('xnom'):
                d.text((mg + L, y0 + h + 20), p['xnom'], font=P, fill=GRIS, anchor='ra')
            if p.get('ynom'):
                d.text((mg, y0 + h + 20), p['ynom'], font=P, fill=GRIS)
        y0 += h + 36
    if notes:
        d.multiline_text((mg, y0), notes, font=F, fill=ENCRE, spacing=4)
    os.makedirs(os.path.dirname(os.path.abspath(chemin)), exist_ok=True)
    im.save(chemin)
    return chemin


def regime(x, fe, t0, t, r, cylindres, chemin, nom):
    """controle d'un suivi de regime : l'ordre d'allumage (trait blanc) doit tomber sur une raie, et ses voisines ne pas etre plus fortes"""
    f = r * cylindres / 120
    c = [[t, f, (255, 255, 255)], [t, 2 * f, (120, 220, 255)], [t, 4 * f, (120, 220, 255)]]
    planche(chemin, nom + ' : regime suivi', [
        dict(genre='spectre', titre='grave (allumage en blanc, double et quadruple en bleu)', x=x, fe=fe, t0=t0, fmin=20, fmax=700, fen=0.12, haut=520, log=False, courbes=c),
        dict(genre='courbes', titre='tr/min', haut=200, series=[dict(x=t, y=r)])])
