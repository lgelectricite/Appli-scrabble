#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : la liste des aeroports et de leurs pistes (etape 1), avant les tuiles.

  python3 aeroports.py <dossier de travail>

Lit dans <travail>/brut : airports.csv, runways.csv (OurAirports, domaine public), osm.pkl (pistes, voies, aires, postes et
terrains d'OpenStreetMap, extraits d'Overture, licence ODbL), ne/ (Natural Earth, domaine public).
Ecrit <travail>/aeroports.pkl : la liste, dans le repere du jeu (metres, x vers l'est, z vers le sud), triee du plus grand au plus petit.

Une piste : a = seuil d'atterrissage du cote du premier nom, b = l'autre seuil ; `avant` = chaussee avant chaque seuil (seuil decale).
Le trace d'OpenStreetMap l'emporte (juste a quelques metres) ; OurAirports complete les noms, les largeurs et les seuils decales.
"""
import collections, csv, math, os, pickle, re, sys, unicodedata
import numpy as np
from concurrent.futures import ThreadPoolExecutor
import sources as S
from latin import latin

LON, LAT = (-32.0, 46.0), (27.0, 72.0)
TYPES = {'large_airport': 2, 'medium_airport': 1, 'small_airport': 0}
PIED = .3048


# ---------------------------------------------------------------- outils

def cap(ax, az, bx, bz):
    """cap du quadrillage de a vers b, en degres (0 = nord, 90 = est)"""
    return math.degrees(math.atan2(bx - ax, -(bz - az))) % 360


def ecart(a, b):
    return abs((a - b + 180) % 360 - 180)


def gamma(x, z):
    lon, _ = S.vers_geo(x, z)
    return .7256077650532670 * (float(lon) - 3)


def declinaison(lon, lat):
    """declinaison magnetique approchee (a 6 degres pres dans les coins de l'Europe), pour nommer une piste sans nom : est positif.
    Elle place aussi les pistes dont on n'a que le numero : la changer les deplace, et leurs tuiles sont a refaire"""
    return float(np.interp(lon, [-30, -20, -10, 0, 10, 20, 30, 45], [-8, -6, -1.5, 1, 4, 6.5, 8.5, 9]) + (lat - 48) * .03 * (lon + 10) / 20)


def surface(*textes):
    """0 dur, 1 herbe, 2 terre ou gravier, 3 neige ou glace, None inconnue, 9 eau"""
    for t in textes:
        t = (t or '').strip().lower()
        if not t:
            continue
        if re.search(r'water|^wat', t):
            return 9
        if re.search(r'snow|ice\b|glacier|neige', t):
            return 3
        if re.search(r'asp|con|bit|tar|pem|paved|pave|cement|mac|metal|sett|beton|hard|^c$|^b$|^a$|psp|composite', t) and 'unpaved' not in t:
            return 0
        if re.search(r'gras|grs|turf|gre$|grass|herbe|sod|lawn|green', t):
            return 1
        if re.search(r'grav|grv|gvl|dirt|sand|earth|clay|soil|ground|unpaved|cor|lat|mud|mur|san|stone|compact|sable|terre|fine|pebble|gre', t):
            return 2
    return None


def nombre(t):
    m = re.search(r'\d+(?:[.,]\d+)?', str(t or ''))
    return float(m.group().replace(',', '.')) if m else None


def paire(noms, m):
    """les deux numeros d'une piste vont ensemble : a l'oppose l'un de l'autre (« 12/29 » : le cap magnetique m, du premier vers le second, tranche), avec des lettres qui se repondent (« 16R/34 », « 03/21C »)"""
    (a, la), (b, lb) = ((int(n[:2]), n[2:]) for n in noms)
    oppose = lambda n: (n + 17) % 36 + 1
    if b != oppose(a):
        a = min((a, oppose(b)), key=lambda n: ecart(n * 10, m))
    autre = {'L': 'R', 'R': 'L', 'C': 'C', '': ''}
    la = la or autre[lb]
    return ['%02d%s' % (a, la), '%02d%s' % (oppose(a), autre[la])]


def noms_de(ref):
    """'04L/22R', '04L-22R', '4;22' -> ['04L', '22R']"""
    r = re.findall(r'(?<!\d)(\d{1,2})\s?([LRCG]?)(?![\dA-Za-z])', (ref or '').upper().replace('RWY', ''))
    r = ['%02d%s' % (int(n), '' if c == 'G' else c) for n, c in r if 1 <= int(n) <= 36]
    return r[:2]


# ---------------------------------------------------------------- pistes OpenStreetMap : on recolle les troncons

def pistes_osm(objets):
    brut, decales = [], []
    for k, g, t, nom, surf, h, lev in objets:
        if k != 'runway' or g.geom_type != 'LineString':
            continue
        if any(t.get(q) in ('yes', '1', 'true') for q in ('disused', 'abandoned', 'demolished', 'razed', 'historic', 'closed')):
            continue
        if any(q.split(':')[0] in ('disused', 'abandoned', 'razed', 'demolished') for q in t):
            continue
        c = np.array(g.coords)[:, :2]
        x, z = S.vers_monde(c[:, 0], c[:, 1])
        if t.get('runway') == 'displaced_threshold':
            decales.append((np.array([x[0], z[0]]), np.array([x[-1], z[-1]])))
            continue
        if t.get('runway') in ('blast_pad', 'stopway') or 'model' in (t.get('sport') or '') + (nom or '').lower():
            continue
        s = surface(t.get('surface') or surf)
        if s == 9:
            continue
        brut.append(dict(p=np.stack([x, z], 1), ref=t.get('ref') or '', surf=s, larg=nombre(t.get('width')), lit=t.get('lit') == 'yes', nom=nom))
    # deux troncons bout a bout, dans le meme axe, sont la meme piste
    noeuds = collections.defaultdict(list)
    for i, r in enumerate(brut):
        for bout in (0, -1):
            noeuds[tuple(np.rint(r['p'][bout] / 2).astype(int))].append((i, bout))
    pere = list(range(len(brut)))

    def tete(i):
        while pere[i] != i:
            pere[i] = pere[pere[i]]
            i = pere[i]
        return i
    for l in noeuds.values():
        for a in range(len(l)):
            for b in range(a + 1, len(l)):
                (i, bi), (j, bj) = l[a], l[b]
                if i == j:
                    continue
                pi, pj = brut[i]['p'], brut[j]['p']
                ci = cap(*(pi[0] if bi else pi[-1]), *pi[bi])          # vers le noeud commun
                cj = cap(*pj[bj], *(pj[0] if bj else pj[-1]))          # au depart du noeud
                ri, rj = noms_de(brut[i]['ref']), noms_de(brut[j]['ref'])
                if ecart(ci, cj) < 4 and not (ri and rj and set(ri) != set(rj)):
                    pere[tete(i)] = tete(j)
    gr = collections.defaultdict(list)
    for i in range(len(brut)):
        gr[tete(i)].append(brut[i])
    out = []
    for l in gr.values():
        pts = np.concatenate([r['p'] for r in l])
        # les deux points les plus eloignes : les extremites
        d = np.hypot(pts[:, None, 0] - pts[None, :, 0], pts[:, None, 1] - pts[None, :, 1]) if len(pts) < 400 else None
        i, j = np.unravel_index(d.argmax(), d.shape) if d is not None else (0, len(pts) - 1)
        a, b = pts[i], pts[j]
        lg = math.hypot(*(b - a))
        if lg < 280 or lg > 6500:
            continue
        # une piste est droite : sinon, ce n'en est pas une
        u = (b - a) / lg
        dev = np.abs((pts - a) @ np.array([-u[1], u[0]])).max()
        if dev > max(12, .02 * lg):
            continue
        m = max(l, key=lambda r: math.hypot(*(r['p'][-1] - r['p'][0])))
        larg = [r['larg'] for r in l if r['larg'] and 5 <= r['larg'] <= 120]
        ref = next((r['ref'] for r in l if len(noms_de(r['ref'])) == 2), m['ref'])
        out.append(dict(a=a, b=b, lg=lg, ref=ref, surf=m['surf'], larg=max(larg) if larg else None, lit=any(r['lit'] for r in l), nom=m['nom']))
    # doublons (deux lignes sur la meme piste) : on garde la plus longue
    out.sort(key=lambda r: -r['lg'])
    dq = np.array([np.concatenate(q) for q in decales]) if decales else np.zeros((0, 4))
    garde, case = [], collections.defaultdict(list)
    for r in out:
        # la chaussee avant un seuil decale, quand elle est dessinee a part
        r['plus'] = [0.0, 0.0]
        for k, (p, sens) in enumerate(((r['a'], r['a'] - r['b']), (r['b'], r['b'] - r['a']))):
            v = sens / r['lg']
            for q in np.where((np.abs(dq[:, 0] - p[0]) + np.abs(dq[:, 1] - p[1]) < 60) | (np.abs(dq[:, 2] - p[0]) + np.abs(dq[:, 3] - p[1]) < 60))[0]:
                loin = max((dq[q, :2] - p) @ v, (dq[q, 2:] - p) @ v)
                if 20 < loin < 1500 and max(abs((dq[q, e:e + 2] - p) @ np.array([-v[1], v[0]])) for e in (0, 2)) < 25:
                    r['plus'][k] = max(r['plus'][k], float(loin))
        m = (r['a'] + r['b']) / 2
        k = tuple((m // 3000).astype(int))
        c = cap(*r['a'], *r['b'])
        u = (r['b'] - r['a']) / r['lg']
        double = False
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for q in case[(k[0] + dx, k[1] + dz)]:
                    e = ecart(c, cap(*q['a'], *q['b']))
                    if min(e, 180 - e) > 3:
                        continue
                    v = (q['b'] - q['a']) / q['lg']
                    w = m - q['a']
                    if abs(w @ np.array([-v[1], v[0]])) < 14 and -20 < w @ v < q['lg'] + 20:
                        double = True
        if not double:
            garde.append(r)
            case[k].append(r)
    return garde


# ---------------------------------------------------------------- noms

def sans_accent(t):
    return ''.join(c for c in unicodedata.normalize('NFD', t) if not unicodedata.combining(c)).lower()


def lire_villes(f):
    """[(nom francais, nom local, nom anglais, pays, genre, population, lon, lat)] (Overture, theme divisions) -> {nom sans accent: [villes]}"""
    par = collections.defaultdict(list)
    for v in pickle.load(open(f, 'rb')):
        for n in {sans_accent(q) for q in v[:3] if q}:
            par[n].append(v)
    return par


def nom_ville(v):
    """le nom francais ; a defaut l'anglais plutot qu'un autre alphabet"""
    return v[0] if latin(v[0]) == v[0] or not v[2] else latin(v[2], v[3])


def lire_pays(dossier):
    import shapefile
    r = shapefile.Reader(dossier + '/ne_10m_admin_0_countries/ne_10m_admin_0_countries', encoding='utf-8')
    d = {}
    for s in r.iterRecords():
        for k in ('ISO_A2_EH', 'ISO_A2'):
            if s[k] and s[k] != '-99':
                d.setdefault(s[k], s['NAME_FR'])
    d.update({'XK': 'Kosovo', 'GB': 'Royaume-Uni', 'CZ': 'Tchéquie', 'NL': 'Pays-Bas', 'BY': 'Biélorussie', 'MD': 'Moldavie', 'MK': 'Macédoine du Nord', 'EH': 'Sahara occidental', 'PS': 'Palestine', 'SJ': 'Svalbard', 'GI': 'Gibraltar', 'IE': 'Irlande', 'TR': 'Turquie'})
    return d


MOTS = (r'\b(International|Regional|Municipal|Domestic|Intl\.?)\b', r'\b(Airport|Airfield|Aerodrome|Air ?base|Air ?strip|Airpark|Landing (Ground|Site|Field)|Flying Club|Gliding (Club|Site|Center|Centre)|Glider(port|field)?|Ultralight( Field| Airfield)?|Military)\b',
        r'\b(A[ée]rodrome|A[ée]roport|Aeroporto|Aeropuerto|Aer[oó]dromo|Aviosuperficie|Campo di volo|Flugplatz|Flughafen|Segelfluggel[äa]nde|Sonderlandeplatz|Verkehrslandeplatz|Vliegveld|Zweefvliegveld|Lotnisko|L[ąa]dowisko|Leti[sš]t[eě]|Flyplass|Flygplats|Flyveplads|Lufthavn|Altiport|Base a[ée]rienne|Plateforme ULM|ULM|UL|Aer[oó]dromo de)\b')


# les fiches sont en anglais : hors des iles Britanniques, ce qui n'est pas un nom s'en va, le reste se traduit
ILES = {'GB', 'IE', 'IM', 'JE', 'GG', 'GI', 'MT'}
ANGLAIS = ((r"\b((Hellenic )?Air Force( Base)?|AFB|Joint Base|Army( Air ?field| Heliport)?|Naval( Air)?( Station)?|Navy|(Aerial |Forest )?Fire(fighting)? Base|(Emergency |Flying |Gas |Air )?Field|(Cropduster |Highway )?Strip|Cropduster|Highway|Farm|"
            r"[Pp]rivate|National|Agricultural( Aviation)?|Agro|Glidersite|Air Park|Airpark|Island|City|New|Aerodrom(as)?|Aerodrómo)\b", ' '),
           (r'\bSouth Brittany\b', 'Bretagne Sud'), (r'\bSouth Lapland\b', 'Laponie du Sud'), (r'\bSouth Bohemian\b', 'Bohême du Sud'), (r'\bAlexander the Great\b', 'Alexandre le Grand'), (r'\bConstantine the Great\b', 'Constantin le Grand'),
           (r'\bNorth-?west\b', 'Nord-Ouest'), (r'\bNorth-?east\b', 'Nord-Est'), (r'\bSouth-?west\b', 'Sud-Ouest'), (r'\bSouth-?east\b', 'Sud-Est'), (r'\bNorth\b', 'Nord'), (r'\bSouth\b', 'Sud'), (r'\bEast\b', 'Est'), (r'\bWest\b', 'Ouest'),
           (r'\bKing (?=[A-Z])', 'Roi '), (r'\bQueen (?=[A-Z])', 'Reine '), (r'\bRegion of\b', 'Région de'))


# une bande dessinee dans le desert d'Irak, que rien ne confirme
FAUX = {'X3167E4245'}


def propre(nom, ville_en, ville_fr, pays=''):
    """'London Heathrow Airport' -> 'Londres Heathrow'"""
    nom = (nom or '').strip()
    if nom and nom == nom.upper() and len(nom) > 5:
        nom = nom.title()
    n = re.sub(r'\s*[\(\[].*?[\)\]]', ' ', nom or '')
    n = re.sub(r'\s*["“”].*?["“”]', ' ', n)
    for m in MOTS:
        n = re.sub(m, ' ', n, flags=re.I)
    if pays not in ILES:
        for m, par in ANGLAIS:
            n = re.sub(m, par, n)
    if pays == 'FR':                                 # « LECROS », « BELLEME St Germain »
        n = re.sub(r'[^\W\d_]{5,}', lambda m: m.group().title() if m.group().isupper() else m.group(), n)
    if ville_en and ville_fr and ville_en != ville_fr:
        n = re.sub(r'\b' + re.escape(ville_en) + r'\b', ville_fr.replace('\\', ''), n)
        if ' ' in ville_en and ville_fr.split('-')[0] not in n:          # Frankfurt am Main -> Francfort
            n = re.sub(r'\b' + re.escape(ville_en.split(' ')[0]) + r'\b', ville_fr.split('-')[0], n) if len(ville_en.split(' ')[0]) > 5 else n
    n = n.replace("'", '’').replace('`', '’').replace('–', '-').replace('—', '-')
    n = re.sub(r'\s+,', ',', re.sub(r'\s*/\s*', ' / ', n))
    n = re.sub(r'^(de|du|di|da|do|of|des|d’|del|la|le)\s+(?=[A-ZÀ-Þ])', '', re.sub(r'\s+', ' ', n).strip(' -–,/.&'), flags=re.I) if len(n) > 12 else re.sub(r'\s+', ' ', n).strip(' -–,/.&')
    return n.strip()


# ---------------------------------------------------------------- altitude des seuils

_vus = {}


def profil(p):
    k = tuple(int(round(v)) for v in (*p['a'], *p['b']))
    if k not in _vus:
        _vus[k] = _profil(p)
    return _vus[k]


def _profil(p):
    """altitudes des deux bouts : droite robuste a travers le terrain (radar de surface, 30 m)"""
    n = max(8, min(60, int(p['lg'] / 45)))
    s = np.linspace(.01, .99, n)
    x = p['a'][0] + (p['b'][0] - p['a'][0]) * s
    z = p['a'][1] + (p['b'][1] - p['a'][1]) * s
    lon, lat = S.vers_geo(x, z)
    h = S.relief(lon, lat, 30)
    if h.size == 0:
        return 0.0, 0.0, 0.0
    w = np.ones(n)
    for _ in range(6):
        A = np.stack([np.ones(n), s], 1) * w[:, None]
        c, *_ = np.linalg.lstsq(A, h * w, rcond=None)
        r = h - c[0] - c[1] * s
        e = max(.7, 1.48 * np.median(np.abs(r)))
        w = 1 / np.sqrt(1 + (r / (1.5 * e)) ** 2)
    return float(c[0]), float(c[0] + c[1]), float(np.sqrt((r * r).mean()))


# ---------------------------------------------------------------- assemblage

def main(travail):
    objets = pickle.load(open(travail + '/brut/osm.pkl', 'rb'))
    pistes = pistes_osm(objets)
    print(len(pistes), 'pistes OpenStreetMap', flush=True)
    AP = [a for a in csv.DictReader(open(travail + '/brut/airports.csv', encoding='utf-8')) if LAT[0] <= float(a['latitude_deg']) <= LAT[1] and LON[0] <= float(a['longitude_deg']) <= LON[1]]
    fermes = np.array([S.vers_monde(float(a['longitude_deg']), float(a['latitude_deg'])) for a in AP if a['type'] == 'closed'])
    AP = [a for a in AP if a['type'] in TYPES]
    RW = collections.defaultdict(list)
    for r in csv.DictReader(open(travail + '/brut/runways.csv', encoding='utf-8')):
        if r['closed'] != '1':
            RW[r['airport_ref']].append(r)
    villes, pays = lire_villes(travail + '/brut/villes.pkl'), lire_pays(travail + '/brut/ne')

    # terrains d'OpenStreetMap : le contour, avec le code du terrain, dit a qui est une piste
    import shapely
    from shapely.strtree import STRtree
    from shapely.ops import transform
    from shapely.geometry import Point
    terr = []
    for k, g, t, nom, *_ in objets:
        if ('airport' in k or k == 'airstrip') and k not in ('airport_gate', 'seaplane_airport'):
            terr.append((g, (t.get('icao') or t.get('ref:icao') or '').strip().upper(), nom or t.get('name'), k))
    arbre = STRtree([g for g, *_ in terr])
    par_code = {a['ident'].upper(): a for a in AP}
    for a in AP:
        for q in ('icao_code', 'gps_code'):
            if a.get(q):
                par_code.setdefault(a[q].upper(), a)
    pos = np.array([S.vers_monde(float(a['longitude_deg']), float(a['latitude_deg'])) for a in AP])
    for i, a in enumerate(AP):
        a['_i'], a['_p'] = i, []
    orphelines = []
    for p in pistes:
        m = (p['a'] + p['b']) / 2
        lon, lat = S.vers_geo(*m)
        if not (LON[0] <= lon <= LON[1] and LAT[0] <= lat <= LAT[1]):
            continue
        qui, contour = None, None
        for k in arbre.query(Point(lon, lat)):
            g, code, nom, genre = terr[k]
            if g.geom_type != 'Point' and g.contains(Point(lon, lat)):
                contour = contour or (nom, genre)
                if code in par_code and math.hypot(*(pos[par_code[code]['_i']] - m)) < 8000:
                    qui = par_code[code]
        if qui is None:
            # l'aeroport le plus proche de la PISTE (pas de son milieu), les grands portent plus loin
            u = (p['b'] - p['a']) / p['lg']
            w = pos - p['a']
            s = np.clip(w @ u, 0, p['lg'])
            d = np.hypot(*(w - s[:, None] * u).T)
            r = np.array([{2: 3200, 1: 2600, 0: 1300}[TYPES[a['type']]] for a in AP]) if not hasattr(main, 'r') else main.r
            main.r = r
            k = int(np.argmin(d / r))
            if d[k] < r[k]:
                qui = AP[k]
        if qui is not None:
            qui['_p'].append(p)
        else:
            p['contour'] = contour
            orphelines.append(p)
    print(len(orphelines), 'pistes sans aeroport connu', flush=True)

    # terrains nommes par OpenStreetMap seulement
    pts = [(g if g.geom_type == 'Point' else g.representative_point(), nom, k) for g, code, nom, k in terr if nom]
    arbre2 = STRtree([p for p, *_ in pts])
    ajout = []
    gr = []
    for p in sorted(orphelines, key=lambda q: -q['lg']):
        m = (p['a'] + p['b']) / 2
        for g in gr:
            if math.hypot(*(g['m'] - m)) < 2500:
                g['l'].append(p)
                break
        else:
            gr.append(dict(m=m, l=[p]))
    def ferme(l):
        """OurAirports connait ce terrain, et le dit ferme, abandonne ou pas encore ouvert : la piste qui reste dessinee n'en refait pas un aeroport"""
        for p in l:
            u = (p['b'] - p['a']) / p['lg']
            w = fermes - p['a']
            s = np.clip(w @ u, 0, p['lg'])
            if np.hypot(*(w - s[:, None] * u).T).min() < 900:
                return True
        return False
    print(sum(ferme(g['l']) for g in gr), 'terrains fermes, laisses de cote')
    for g in (g for g in gr if not ferme(g['l'])):
        lon, lat = S.vers_geo(*g['m'])
        nom = next((p['contour'][0] for p in g['l'] if p.get('contour') and p['contour'][0]), None)
        if not nom:
            k = arbre2.nearest(Point(lon, lat))
            if pts[k][0].distance(Point(lon, lat)) < .018:
                nom = pts[k][1]
        lg = max(p['lg'] for p in g['l'])
        dur = any(p['surf'] == 0 for p in g['l'])
        if (nom and lg >= 350) or (dur and lg >= 900):
            ajout.append(dict(ident='', type='small_airport', name=nom or '', latitude_deg=str(float(lat)), longitude_deg=str(float(lon)), iso_country='', municipality='', iata_code='', icao_code='', gps_code='', local_code='', id='', scheduled_service='no', _p=g['l'], _osm=1))
    print(len(ajout), 'terrains ajoutes par OpenStreetMap', flush=True)

    toutes = [v for v in pickle.load(open(travail + '/brut/villes.pkl', 'rb')) if v[0]]
    vlon, vlat, vpop = np.array([v[6] for v in toutes]), np.array([v[7] for v in toutes]), np.array([v[5] for v in toutes], 'f8')
    ptab = np.load(travail + '/brut/pays.npz')['pays'] if os.path.exists(travail + '/brut/pays.npz') else None
    pnoms = pickle.load(open(travail + '/brut/pays_noms.pkl', 'rb')) if ptab is not None else {}
    mas = np.load(travail + '/brut/masque.npz') if ptab is not None else None
    X0, Z0, P = (int(mas[k]) for k in ('X0', 'Z0', 'P')) if mas is not None else (0, 0, 1)
    grandes = [v for v in toutes if v[5] >= 60000 and v[2] and v[2] != v[0] and len(v[2]) > 3]
    sortie, compte, vus = [], collections.Counter(), set()
    for a in AP + ajout:
        lon, lat = float(a['longitude_deg']), float(a['latitude_deg'])
        ax, az = (float(v) for v in S.vers_monde(lon, lat))
        g = gamma(ax, az)
        decl = declinaison(lon, lat)
        oa = list(RW[a['id']]) if a['id'] else []
        L = []
        pris = set()
        for p in sorted(a['_p'], key=lambda q: -q['lg']):
            c = cap(*p['a'], *p['b'])
            refs = noms_de(p['ref'])
            # la ligne d'OurAirports qui decrit cette piste : par le nom, sinon par la position
            mieux, qui = 1e9, None
            for k, r in enumerate(oa):
                if k in pris:
                    continue
                n2 = noms_de((r['le_ident'] or '') + '/' + (r['he_ident'] or ''))
                sc = None
                if refs and n2 and (set(refs) & set(n2)):
                    sc = 0
                elif all(r[q] for q in ('le_latitude_deg', 'he_latitude_deg', 'le_longitude_deg', 'he_longitude_deg')):
                    q1 = np.array(S.vers_monde(float(r['le_longitude_deg']), float(r['le_latitude_deg'])))
                    q2 = np.array(S.vers_monde(float(r['he_longitude_deg']), float(r['he_latitude_deg'])))
                    if math.hypot(*(q2 - q1)) > 100:
                        e = ecart(c, cap(*q1, *q2))
                        u = (p['b'] - p['a']) / p['lg']
                        lat_ = abs(((q1 + q2) / 2 - p['a']) @ np.array([-u[1], u[0]]))
                        if min(e, 180 - e) < 6 and lat_ < 120:
                            sc = 10 + lat_
                if sc is None and n2:
                    e = ecart(c + g, float(n2[0][:2]) * 10 + decl)
                    if min(e, 180 - e) < 13 and len(n2[0]) == 2:
                        sc = 200 + min(e, 180 - e)
                if sc is not None:
                    lgo = (nombre(r['length_ft']) or 0) * PIED
                    if lgo:
                        sc += abs(lgo - p['lg']) / 20
                    if sc < mieux:
                        mieux, qui = sc, k
            r = oa[qui] if qui is not None else None
            if r is not None:
                pris.add(qui)
            L.append((p, r))
        for k, r in enumerate(oa):                    # pistes connues d'OurAirports seulement
            if k in pris:
                continue
            s = surface(r['surface'])
            lgo = (nombre(r['length_ft']) or 0) * PIED
            if s == 9 or re.match(r'^H\d*$', r['le_ident'] or '') or 'H' in (r['le_ident'] or '')[:1]:
                continue
            if all(r[q] for q in ('le_latitude_deg', 'he_latitude_deg', 'le_longitude_deg', 'he_longitude_deg')):
                q1 = np.array(S.vers_monde(float(r['le_longitude_deg']), float(r['le_latitude_deg'])))
                q2 = np.array(S.vers_monde(float(r['he_longitude_deg']), float(r['he_latitude_deg'])))
                lg = math.hypot(*(q2 - q1))
                if not (280 <= lg <= 6000) or (lgo and not .6 < lg / lgo < 1.7) or min(math.hypot(q[0] - ax, q[1] - az) for q in (q1, q2)) > 7000:
                    continue
            elif not L and lgo >= 280 and lgo < 5000:      # rien d'autre ici : au point de reference, dans l'axe donne par le nom
                n2 = noms_de((r['le_ident'] or '') + '/' + (r['he_ident'] or ''))
                h = nombre(r['le_heading_degT'])
                if h is None and n2:
                    h = float(n2[0][:2]) * 10 + decl
                if h is None:
                    continue
                th = math.radians(h - g)
                u = np.array([math.sin(th), -math.cos(th)])
                c0 = np.array([ax, az])
                if any(abs(math.hypot(*(q['a'] + q['b'] - 2 * c0))) < 30 for q, _ in L):
                    continue
                q1, q2, lg = c0 - u * lgo / 2, c0 + u * lgo / 2, lgo
            else:
                continue
            # une piste d'OurAirports qui recouvre une piste deja la : doublon
            m = (q1 + q2) / 2
            c = cap(*q1, *q2)
            dbl = False
            for q, _ in L:
                e = ecart(c, cap(*q['a'], *q['b']))
                u = (q['b'] - q['a']) / q['lg']
                w = m - q['a']
                if min(e, 180 - e) < 8 and abs(w @ np.array([-u[1], u[0]])) < 160 and -200 < w @ u < q['lg'] + 200:
                    dbl = True
            if dbl:
                continue
            L.append((dict(a=q1, b=q2, lg=lg, ref='', surf=None, larg=None, lit=False, nom=None, oa=1), r))
        if not L:
            compte['sans piste', a['type']] += 1
            continue
        out = []
        for p, r in L:
            s = p['surf'] if p['surf'] is not None else surface(r['surface'] if r else '')
            if s == 9:
                continue
            if s is None:
                s = 0 if (TYPES[a['type']] or p['lg'] > 1100) else 1
            pa, pb = np.array(p['a'], 'f8'), np.array(p['b'], 'f8')
            plus = list(p.get('plus') or (0.0, 0.0))
            c = cap(*pa, *pb)
            noms = noms_de(p['ref'])
            n2 = noms_de((r['le_ident'] or '') + '/' + (r['he_ident'] or '')) if r else []
            if len(n2) == 2 and len(noms) < 2:
                noms = n2
            if len(noms) == 2 and ecart(c + g, float(noms[0][:2]) * 10 + decl) > 90:
                noms = noms[::-1]
            if len(noms) < 2 or ecart(c + g, float(noms[0][:2]) * 10 + decl) > 32:
                q = int(round(((c + g - decl) % 360) / 10)) or 36
                noms = ['%02d' % q, '%02d' % ((q + 17) % 36 + 1)]
            noms = paire(noms, c + g - decl)
            # toujours du plus petit nom vers le plus grand
            if int(noms[0][:2]) > int(noms[1][:2]):
                noms, pa, pb, plus = noms[::-1], pb, pa, plus[::-1]
            av, lg, u = [0.0, 0.0], p['lg'], (pb - pa) / p['lg']
            if plus[0] or plus[1]:                   # dessinee a part : la ligne va de seuil a seuil
                av = plus
                pa, pb, lg = pa - u * av[0], pb + u * av[1], lg + av[0] + av[1]
            elif r:
                le, he = (nombre(r['le_displaced_threshold_ft']) or 0) * PIED, (nombre(r['he_displaced_threshold_ft']) or 0) * PIED
                n1 = noms_de(r['le_ident'])
                if n1 and n1[0] == noms[1]:
                    le, he = he, le
                av = [v if 20 < v < .4 * lg else 0.0 for v in (le, he)]
                lo = (nombre(r['length_ft']) or 0) * PIED
                if (av[0] or av[1]) and lo and not p.get('oa'):      # la ligne comprend-elle les seuils decales ? la longueur publiee le dit
                    essais = [(abs(lg + e * av[0] + f * av[1] - lo), e, f) for e in (0, 1) for f in (0, 1)]
                    _, e, f = min(essais)
                    pa, pb, lg = pa - u * av[0] * e, pb + u * av[1] * f, lg + av[0] * e + av[1] * f
            larg = p['larg'] or (nombre(r['width_ft']) or 0) * PIED if r else p['larg']
            if not larg or not 6 <= larg <= 100:
                larg = (45 if lg > 2300 else 30 if lg > 1500 else 23 if lg > 1000 else 18) if s == 0 else (40 if lg > 800 else 30)
            out.append(dict(noms=noms, fiche=n2, a=pa + u * av[0], b=pb - u * av[1], avant=av, bouts=(pa, pb), largeur=float(min(80, larg)), lg=lg, surface=s,
                            balisee=bool(p['lit'] or (r and r['lighted'] == '1') or TYPES[a['type']] and s == 0), oa=bool(p.get('oa')), alt=(lambda l: l[::-1] if (noms_de(r['le_ident']) or [''])[0] == noms[1] else l)([nombre(r['le_elevation_ft']), nombre(r['he_elevation_ft'])]) if r else None))
        if not out:
            compte['eau', a['type']] += 1
            continue
        seules = []
        for p in sorted(out, key=lambda p: (p['surface'], p['alt'] is None, -p['lg'])):
            for q in seules:
                u = (q['b'] - q['a']) / math.hypot(*(q['b'] - q['a']))
                w = (p['a'] + p['b']) / 2 - q['a']
                e = ecart(cap(*p['a'], *p['b']), cap(*q['a'], *q['b']))
                e, cote = min(e, 180 - e), abs(w @ np.array([-u[1], u[0]]))
                jumelle = p['surface'] == q['surface'] == 0 and cote < .65 * (p['largeur'] + q['largeur']) and abs(p['lg'] - q['lg']) < .06 * q['lg']
                if (e < 5 and (cote < (p['largeur'] + q['largeur']) * .4 or jumelle) or e < 9 and cote < 12) and -.1 * q['lg'] < w @ u < 1.1 * q['lg']:
                    compte['piste en double', ''] += 1
                    break
            else:
                seules.append(p)
        out = [p for p in out if any(p is q for q in seules)]
        # noms uniques : L et R d'apres la position, sinon une lettre
        for k, p in enumerate(out):
            for q in out[:k]:
                if p['noms'] == q['noms']:
                    u = (q['b'] - q['a']) / math.hypot(*(q['b'] - q['a']))
                    cote = float((p['a'] - q['a']) @ np.array([-u[1], u[0]]))     # positif : a droite de q
                    base = [n[:2] for n in q['noms']]
                    lib = [n for z in out for n in z['noms']]
                    d, gch = ([base[0] + 'R', base[1] + 'L'], [base[0] + 'L', base[1] + 'R'])
                    nq, np_ = (gch, d) if cote > 0 else (d, gch)
                    if len(q['noms'][0]) == 2 and nq[0] not in lib and np_[0] not in lib:
                        q['noms'], p['noms'] = nq, np_
                    else:
                        p['noms'] = [base[0] + 'C', base[1] + 'C'] if base[0] + 'C' not in lib else [base[0] + 'W', base[1] + 'W']
        code = (a.get('icao_code') or a.get('gps_code') or '').strip().upper()
        if not re.match(r'^[A-Z]{4}$', code):
            code = a['ident'].upper() if re.match(r'^[A-Z]{4}$', a['ident'].upper()) else ''
        ident = code or re.sub(r'[^A-Z0-9-]', '', a['ident'].upper()) or 'X%04d%s%04d' % (round(lat * 100), 'E' if lon >= 0 else 'W', round(abs(lon) * 100))
        if ident in FAUX:
            continue
        while ident in vus:
            ident += 'B'
        vus.add(ident)
        cp = a['iso_country']
        if not cp and ptab is not None:
            k = ptab[min(ptab.shape[0] - 1, max(0, int((az - Z0) // P))), min(ptab.shape[1] - 1, max(0, int((ax - X0) // P)))]
            cp = pnoms.get(int(k), ('', '', ''))[0]
        mun = re.sub(r'\s*[\(\[/,].*$', '', a['municipality'] or '').strip()
        ville = ville_en = mun
        km = lambda v: math.hypot((v[6] - lon) * math.cos(math.radians(lat)), v[7] - lat) * 111.2
        proches = [v for v in villes.get(sans_accent(mun), []) if km(v) < 60] if mun else []
        if proches:
            v = max(proches, key=lambda v: v[5])
            ville, ville_en = nom_ville(v), mun
        elif not mun:                                # pas de commune connue : la ville la plus marquante des environs
            d = np.hypot((vlon - lon) * math.cos(math.radians(lat)), vlat - lat) * 111.2
            q = np.where(d < 25)[0]
            if q.size:
                k = q[np.argmax(vpop[q] ** .5 / (d[q] + 3) ** 1.5)]
                ville = nom_ville(toutes[k])
                ville_en = next((q for q in toutes[k][1:3] if q and q in a['name']), '')      # « Sevilla Tablada » -> Séville Tablada
        pistes_ = sorted(out, key=lambda p: (p['surface'] != 0, -p['lg']))
        ext = np.array([q for p in pistes_ for q in p['bouts']])
        ctr = np.rint((ext.min(0) + ext.max(0)) / 2 / 4) * 4
        if np.abs(ext - ctr).max() > 8150:
            pistes_ = [p for p in pistes_ if max(np.abs(np.array(p['bouts']) - ctr).max(), 0) < 8150] or pistes_[:1]
        genre = TYPES[a['type']]
        ville = latin(ville, cp)
        ville = re.sub(r' (Islands?|town)$', '', ville)
        nom = propre(latin(a['name'], cp), ville_en, ville, cp) or ville or 'Terrain'
        for v in grandes:                            # « Athens » reste anglais si la commune est Spata : les grandes villes voisines aussi
            if v[2] in nom and v[0] not in nom and km(v) < 90:
                nom = re.sub(r'\b' + re.escape(v[2]) + r'\b', nom_ville(v), nom)
        nom = nom[0].upper() + nom[1:]
        if len(nom) > 40:                            # couper a un endroit qui se lit
            nom = re.split(r' / | - |, ', nom)[0]
            nom = nom if len(nom) <= 40 else nom[:41].rsplit(' ', 1)[0].rstrip(' ,-/&(')
        sortie.append(dict(id=ident, icao=code, iata=(a['iata_code'] or '').upper()[:3], nom=nom, ville=ville.replace("'", '’')[:32], pays=pays.get(cp, ''), cp=cp, genre=genre, ligne=a['scheduled_service'] == 'yes',
                           x=float(ctr[0]), z=float(ctr[1]), lon=lon, lat=lat, pistes=pistes_, osm=bool(a.get('_osm'))))
        compte['garde', a['type'] if not a.get('_osm') else 'osm'] += 1
    for k, v in sorted(compte.items()):
        print(k, v)

    # le meme terrain sous deux codes : on garde le plus grand
    sortie.sort(key=lambda a: (-a['genre'], not a['icao'], -max(p['lg'] for p in a['pistes'])))
    from scipy.spatial import cKDTree
    M = np.array([(p['a'] + p['b']) / 2 for a in sortie for p in a['pistes']])
    Q = [(k, p) for k, a in enumerate(sortie) for p in a['pistes']]
    enlever = set()
    for i, j in cKDTree(M).query_pairs(500):
        (k, p), (l, q) = Q[min(i, j)], Q[max(i, j)]
        if k == l or id(p) in enlever:
            continue
        u = (p['b'] - p['a']) / math.hypot(*(p['b'] - p['a']))
        e = ecart(cap(*p['a'], *p['b']), cap(*q['a'], *q['b']))
        if min(e, 180 - e) < 5 and abs((M[max(i, j)] - M[min(i, j)]) @ np.array([-u[1], u[0]])) < 45:
            enlever.add(id(q))
    for a in sortie:
        a['pistes'] = [p for p in a['pistes'] if id(p) not in enlever]
    print(len(enlever), 'pistes deja la sous un autre code')
    # au milieu d'un grand aeroport, une bande d'herbe courte que seul OpenStreetMap connait : modele reduit ou piste d'autrefois
    for a in sortie:
        if a['genre'] == 2:
            a['pistes'] = [p for p in a['pistes'] if p['surface'] == 0 or p['oa'] or p['lg'] >= 700] or a['pistes']
    sortie = [a for a in sortie if a['pistes']]
    # une lettre distingue deux pistes paralleles : sans jumelle elle s'en va, sauf si la fiche la donne (la jumelle est fermee)
    for a in sortie:
        for p in a['pistes']:
            n = [m[:2] for m in p['noms']]
            if p['noms'][0] not in p.pop('fiche') and p['noms'] != n and not any(q is not p and n[0] in [m[:2] for m in q['noms']] for q in a['pistes']):
                p['noms'] = n

    # altitude des seuils
    tout = [(a, p) for a in sortie for p in a['pistes']]
    print(len(sortie), 'terrains,', len(tout), 'pistes : altitudes…', flush=True)

    def haut(q):
        a, p = q
        ha, hb, e = profil(dict(a=p['bouts'][0], b=p['bouts'][1], lg=p['lg']))
        # les bouts de la chaussee -> les seuils
        f = lambda s: ha + (hb - ha) * s
        ya, yb = f(p['avant'][0] / p['lg']), f(1 - p['avant'][1] / p['lg'])
        o = p['alt']
        if o and o[0] is not None and o[1] is not None:
            oa, ob = o[0] * PIED, o[1] * PIED
            pente = lambda u, v: abs(v - u) / p['lg'] * 100
            vieux = p['surface'] == 0 and p['lg'] > 1200 and (e > 6 or pente(ya, yb) > 1.6) and pente(oa, ob) < min(2.2, pente(ya, yb) + .3)
            if abs(oa - ya) < 14 and abs(ob - yb) < 14 or vieux:
                ya, yb = oa, ob
        p['ya'], p['yb'], p['bruit'] = max(2.0, ya), max(2.0, yb), e
    memo = travail + '/brut/altitudes.pkl'
    if os.path.exists(memo):
        # un profil tout a zero : la dalle de relief manquait, on relit
        _vus.update({k: v for k, v in pickle.load(open(memo, 'rb')).items() if abs(v[0]) > .02 or abs(v[1]) > .02})
    with ThreadPoolExecutor(10) as ex:
        for k, _ in enumerate(ex.map(haut, tout)):
            if k % 1000 == 0:
                print(k, flush=True)
    pickle.dump(_vus, open(memo, 'wb'))
    sortie.sort(key=lambda a: (-a['genre'], -max(p['lg'] for p in a['pistes'])))
    pickle.dump(sortie, open(travail + '/aeroports.pkl', 'wb'))
    print('FINI', len(sortie), len(tout))


if __name__ == '__main__':
    main(sys.argv[1])
