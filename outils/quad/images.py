"""Crampons : fabrique et relit les paquets d'images GGT1 de la haute finesse (format décrit en tête de js/sim/quad-images.js, § 3.4 de docs/JEU-QUAD.md).

    from images import Paquet, astc, decoder, reductions
    p = Paquet(auteur='IGN…')                                         # champs libres de la fiche
    p.image('couleur', [im1, im2, …], bloc=6, srgb=True)              # une liste : tableau de textures ; un seul tableau (h, l, 4) u8 : image simple
    p.image('relief', im, bloc=6, genre='normale')                    # genre : 'couleur' (réduite en lumière linéaire), 'normale' (n.xy dans R et V), 'donnees'
    p.mosaique('photo20', carreaux, pas=.2, cote=256, nx=50, ny=50, x0=…, z0=…, qualite=60)       # carreaux(i, j) → (cote, cote, 3) u8 ou None
    octets = p.ecrire('data/quad/matieres/matieres-hd.bin')

Encodeur ASTC : paquet Python « astc-encoder-py » (celui d'Arm). Les images arrivent première ligne en haut et repartent ainsi : le jeu les lit avec flipY = false,
v vers le bas. « qualite » : 60 pour essayer, 98 pour livrer (dix fois plus long). FILS (variable d'environnement) : fils de calcul, 2 par défaut."""
import io, json, os, struct
import numpy as np

FILS = int(os.environ.get('FILS', '2'))


def lineaire(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def srvb(c): return np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - .055)
def octet(a): return np.clip(np.rint(a), 0, 255).astype(np.uint8)


def moitie(a):
    """réduit de moitié par moyenne ; un côté d'un point reste tel quel"""
    for ax in (0, 1):
        n = a.shape[ax]
        if n > 1:
            a = (np.take(a, range(0, n - n % 2, 2), ax) + np.take(a, range(1, n, 2), ax)) / 2
    return a


def reductions(im, genre='couleur'):
    """toutes les tailles, de l'image à 1 × 1, en (h, l, 4) u8"""
    im = np.ascontiguousarray(im)
    assert im.dtype == np.uint8 and im.ndim == 3 and im.shape[2] == 4, 'il faut un tableau (h, l, 4) en octets'
    a, sortie = im.astype(np.float64) / 255, [im]
    if genre == 'couleur': a[..., :3] = lineaire(a[..., :3])
    if genre == 'normale': a[..., :2] = a[..., :2] * 2 - 1
    while max(a.shape[:2]) > 1:
        a = moitie(a)
        b = a.copy()
        if genre == 'couleur': b[..., :3] = srvb(b[..., :3])
        if genre == 'normale': b[..., :2] = b[..., :2] * .5 + .5              # la moyenne raccourcit la normale : au loin, le relief s'adoucit, comme en vrai
        sortie.append(np.ascontiguousarray(octet(b * 255)))
    return sortie


def _config(bloc, srgb, qualite):
    import astc_encoder as A
    return A, A.ASTCConfig(A.ASTCProfile.LDR_SRGB if srgb else A.ASTCProfile.LDR, bloc, bloc, 1, float(qualite))


def astc(im, bloc=6, srgb=False, qualite=60):
    A, c = _config(bloc, srgb, qualite)
    im = np.ascontiguousarray(im); h, l = im.shape[:2]
    return A.ASTCContext(c, FILS).compress(A.ASTCImage(A.ASTCType.U8, l, h, 1, im.tobytes()), A.ASTCSwizzle())


def decoder(octets, l, h, bloc=6, srgb=False):
    """relit ce que la carte graphique verra : (h, l, 4) u8"""
    A, c = _config(bloc, srgb, 10)
    d = A.ASTCImage(A.ASTCType.U8, l, h, 1)
    A.ASTCContext(c, 1).decompress(bytes(octets), d, A.ASTCSwizzle())
    return np.frombuffer(bytes(d.data), np.uint8).reshape(h, l, 4)


class Paquet:
    def __init__(s, **fiche): s.fiche, s.corps, s.taille = dict(fiche, images={}, mosaiques={}), [], 0

    def _ajoute(s, b, aligne=True):
        d = s.taille; s.corps.append(b); s.taille += len(b)
        if aligne and s.taille % 16: s.corps.append(bytes(-s.taille % 16)); s.taille += -s.taille % 16
        return d

    def image(s, nom, im, bloc=6, srgb=None, genre='couleur', qualite=60, niveaux=None):
        """srgb : par défaut, oui pour une couleur. niveaux : tailles déjà réduites par l'appelant (liste, ou liste de listes)"""
        tableau = isinstance(im, (list, tuple))
        couches = im if tableau else [im]
        srgb = genre == 'couleur' if srgb is None else srgb
        N = (niveaux if tableau else [niveaux]) if niveaux is not None else [reductions(c, genre) for c in couches]
        h, l = N[0][0].shape[:2]
        f = {'bloc': bloc, 'srgb': bool(srgb), 'l': l, 'h': h, 'couches': len(couches) if tableau else 0, 'niveaux': []}
        for k in range(len(N[0])):
            b = b''.join(astc(n[k], bloc, srgb, qualite) for n in N)
            f['niveaux'].append([s._ajoute(b), len(b)])
        s.fiche['images'][nom] = f
        return sum(n[1] for n in f['niveaux'])

    def mosaique(s, nom, carreaux, pas, cote, nx, ny, x0, z0, qualite=60, methode=6):
        """carreaux(i, j) → image (cote, cote, 3) u8, octets WebP déjà faits, ou None"""
        from PIL import Image
        s._ajoute(b''); poids, debut = [], s.taille
        for j in range(ny):
            for i in range(nx):
                c = carreaux(i, j)
                if c is None: poids.append(0); continue
                if not isinstance(c, bytes):
                    t = io.BytesIO(); Image.fromarray(c).save(t, 'WEBP', quality=qualite, method=methode); c = t.getvalue()
                s._ajoute(c, False); poids.append(len(c))
        s._ajoute(b'')
        s.fiche['mosaiques'][nom] = {'type': 'image/webp', 'pas': pas, 'cote': cote, 'nx': nx, 'ny': ny, 'x0': x0, 'z0': z0, 'debut': debut, 'poids': poids}
        return sum(poids)

    def ecrire(s, chemin):
        j = json.dumps(s.fiche, ensure_ascii=False, separators=(',', ':')).encode('utf8')
        tete = b'GGT1' + struct.pack('<I', len(j)) + j
        tete += bytes(-len(tete) % 16)
        os.makedirs(os.path.dirname(os.path.abspath(chemin)), exist_ok=True)
        with open(chemin + '.neuf', 'wb') as f: f.write(tete); f.writelines(s.corps)
        os.replace(chemin + '.neuf', chemin)                                  # d'un coup : un autre atelier peut être en train de le lire
        return os.path.getsize(chemin)


def lire(chemin):
    """(fiche, données)"""
    o = open(chemin, 'rb').read()
    assert o[:4] == b'GGT1', 'ce n’est pas un paquet GGT1'
    n, = struct.unpack('<I', o[4:8])
    return json.loads(o[8:8 + n]), memoryview(o)[(8 + n + 15) & ~15:]


def relire(chemin, nom, couche=0, niveau=0):
    """une image d'un paquet, telle que le jeu la verra"""
    fiche, corps = lire(chemin)
    f = fiche['images'][nom]; d, n = f['niveaux'][niveau]; n //= f['couches'] or 1
    return decoder(corps[d + couche * n:d + (couche + 1) * n], max(1, f['l'] >> niveau), max(1, f['h'] >> niveau), f['bloc'], f['srgb'])
