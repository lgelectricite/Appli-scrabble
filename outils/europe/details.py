#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : le plan de chaque aeroport (voies, aires, batiments, postes), etape 2.

  python3 details.py <travail>

Lit <travail>/aeroports.pkl, brut/osm.pkl et brut/bati.pkl (OpenStreetMap et bases ouvertes, par Overture Maps, licence ODbL).
Ecrit <travail>/details.pkl : {id: dict(voies, aires, batis, postes)}, en metres par rapport au centre de l'aeroport.
"""
import collections, math, pickle, sys, time
import numpy as np
import shapely
import shapely.geometry as G
from shapely.ops import linemerge, unary_union, nearest_points
from shapely.strtree import STRtree
from scipy.spatial import cKDTree
import sources as S
from aeroports import nombre, surface
from fabriquer import classe

LARGEUR = {'G': 23, 'A': 18, 'B': 12, 'C': 8}
MAXI = 8100


def monde(g):
    return shapely.transform(g, lambda c: np.stack(S.vers_monde(c[:, 0], c[:, 1]), 1))


def main(W):
    t0 = time.time()
    A = pickle.load(open(W + '/aeroports.pkl', 'rb'))
    pts, qui = [], []
    for k, a in enumerate(A):
        for p in a['pistes']:
            for s in np.linspace(0, 1, 9):
                pts.append(p['bouts'][0] * (1 - s) + p['bouts'][1] * s)
                qui.append(k)
    arbre, qui = cKDTree(np.array(pts)), np.array(qui)

    def pour(g, loin):
        """l'aeroport dont une piste est la plus proche"""
        c = g.centroid
        d, k = arbre.query((c.x, c.y))
        return int(qui[k]) if d < loin else None

    O = pickle.load(open(W + '/brut/osm.pkl', 'rb'))
    voies, aires, portes, contours = (collections.defaultdict(list) for _ in range(4))
    for k, g, t, nom, surf, h, lev in O:
        if any(t.get(q) in ('yes', 'true', '1') for q in ('disused', 'abandoned', 'demolished', 'razed', 'construction', 'proposed')) or 'disused:aeroway' in t:
            continue
        if k in ('taxiway', 'taxilane') and g.geom_type == 'LineString':
            s = surface(t.get('surface') or surf)
            if s not in (None, 0) or t.get('tunnel') == 'yes':
                continue
            g = monde(g)
            i = pour(g, 2600)
            if i is not None and g.length > 8:
                w = nombre(t.get('width'))
                voies[i].append((g, w if w and 4 <= w <= 60 else None, (t.get('ref') or '').strip()[:4], k == 'taxilane'))
        elif k == 'apron' and 'olygon' in g.geom_type:
            s = surface(t.get('surface') or surf)
            if s in (1, 2, 3):
                continue
            g = monde(g)
            i = pour(g, 2600)
            if i is not None:
                for q in getattr(g, 'geoms', [g]):
                    aires[i].append((q, 1 if 'asph' in (t.get('surface') or surf or '').lower() else 0))
        elif k == 'airport_gate':
            g = monde(g)
            i = pour(g, 3500)
            if i is not None:
                portes[i].append((g, (t.get('ref') or '').strip()[:5]))
        elif ('airport' in k or k == 'airstrip') and 'olygon' in g.geom_type:
            g = monde(g)
            i = pour(g, 4000)
            if i is not None:
                contours[i].append(g)
    print('objets ranges %.0f s' % (time.time() - t0), {n: sum(map(len, d.values())) for n, d in (('voies', voies), ('aires', aires), ('portes', portes), ('contours', contours))}, flush=True)

    B = pickle.load(open(W + '/brut/bati.pkl', 'rb'))
    bx, bz = S.vers_monde(B['lon'], B['lat'])
    d, k = arbre.query(np.stack([bx, bz], 1), distance_upper_bound=2200)
    ok = np.isfinite(d)
    parb = collections.defaultdict(list)
    for j in np.where(ok)[0]:
        parb[int(qui[k[j]])].append(j)
    print('batiments ranges %.0f s' % (time.time() - t0), int(ok.sum()), flush=True)

    sortie, compte = {}, collections.Counter()
    for i, a in enumerate(A):
        cl = classe(a)
        ctr = np.array([a['x'], a['z']])
        bandes = [G.LineString([p['bouts'][0], p['bouts'][1]]).buffer(p['largeur'] / 2 + 12, cap_style='flat') for p in a['pistes']]
        dur = [G.LineString([p['bouts'][0], p['bouts'][1]]) for p in a['pistes'] if p['surface'] == 0]
        piste = unary_union(bandes) if bandes else None
        r = dict(voies=[], aires=[], batis=[], postes=[], tour=None)

        # voies : troncons de meme nom et de meme largeur mis bout a bout
        gr = collections.defaultdict(list)
        for g, w, ref, lane in voies.get(i, []):
            gr[(w or (LARGEUR[cl] if not lane else max(8, LARGEUR[cl] - 5)), ref)].append(g)
        for (w, ref), l in gr.items():
            m = linemerge(l) if len(l) > 1 else l[0]
            for g in getattr(m, 'geoms', [m]):
                g = g.simplify(.6)
                if g.length > 12:
                    r['voies'].append((np.array(g.coords) - ctr, float(w), ref))
        toutes = unary_union([v[0] for v in voies.get(i, [])]) if voies.get(i) else None

        # aires de trafic
        for g, s in aires.get(i, []):
            g = G.Polygon(g.exterior).simplify(1.0) if g.is_valid else g.buffer(0)
            for q in getattr(g, 'geoms', [g]):
                if q.geom_type == 'Polygon' and q.area > 250 and len(q.exterior.coords) < 400:
                    r['aires'].append((np.array(q.exterior.coords)[:-1] - ctr, s, q))
        parc = unary_union([q for *_, q in r['aires']]).buffer(0) if r['aires'] else None

        # batiments : dans l'enceinte, ou au bord d'une aire ou d'une voie
        L = parb.get(i, [])
        if L:
            g = monde(B['g'][L])
            enc = unary_union([c.buffer(0) for c in contours.get(i, [])]) if contours.get(i) else None
            if enc is not None and enc.area > 6e7:       # contour trop vaste : base ou ville entiere
                enc = None
            garde = np.zeros(len(L), bool)
            if enc is not None:
                shapely.prepare(enc)
                garde |= shapely.intersects(enc, g)
            if parc is not None:
                garde |= shapely.dwithin(parc, g, 90)
            if toutes is not None:
                garde |= shapely.dwithin(toutes, g, 60)
            if piste is not None:
                garde &= ~shapely.intersects(piste, g)
            l = []
            for j in np.where(garde)[0]:
                q = g[j]
                q = max(q.geoms, key=lambda x: x.area) if q.geom_type == 'MultiPolygon' else q
                if q.geom_type != 'Polygon':
                    continue
                q = G.Polygon(q.exterior).simplify(.9)
                if q.geom_type != 'Polygon' or not q.is_valid or q.area < 150:
                    continue
                n, c, st = B['n'][L[j]] or '', B['c'][L[j]] or '', B['st'][L[j]] or ''
                nl = n.lower()
                bord = parc is not None and parc.distance(q) < 40
                genre = 0
                if c == 'hangar' or 'hangar' in nl:
                    genre = 2
                elif 'tower' in nl and 'control' in nl or nl.startswith('tour de contr'):
                    genre = 3
                elif 'erminal' in nl or 'aérogare' in nl or 'aerogare' in nl or c in ('transportation', 'train_station') and bord:
                    genre = 1
                h = float(B['h'][L[j]])
                if not 2.5 <= h <= 70:
                    h = 0
                l.append([q, h, genre, bord])
            # aucune aerogare nommee : le plus grand batiment long au bord de l'aire principale, sur un terrain desservi
            if (a['ligne'] or a['genre'] >= 1) and not any(x[2] == 1 for x in l):
                c = [x for x in l if x[3] and x[2] == 0]
                if c:
                    max(c, key=lambda x: x[0].area)[2] = 1
            if cl in 'BC':
                for x in l:
                    if x[2] == 0 and x[3] and 250 < x[0].area < 6000:
                        x[2] = 2
            for q, h, genre, bord in sorted(l, key=lambda x: (-(x[2] > 0), -x[0].area))[:260 if cl == 'G' else 120 if cl == 'A' else 60]:
                if not h:
                    s = q.area
                    h = (12 + min(10, s / 3000)) if genre == 1 else (6 + min(12, s ** .5 / 6)) if genre == 2 else 30 if genre == 3 else 5 + min(7, s ** .5 / 9)
                r['batis'].append((np.array(q.exterior.coords)[:-1] - ctr, float(h), genre, q))

        # postes : le nez contre l'aerogare, au droit de chaque porte ; sinon ranges le long de l'aire principale
        gares = [q for _, _, k, q in r['batis'] if k == 1]
        P = []

        def libre(x, z, e):
            return all(math.hypot(x - p[0], z - p[1]) > e for p in P)
        gros = 2 if cl == 'G' else 1 if cl == 'A' else 0
        if gares and portes.get(i):
            bord = unary_union([q.exterior for q in gares])
            dedans = unary_union(gares)
            for g, ref in portes[i]:
                q = nearest_points(bord, g)[0]
                if q.distance(g) > 60:
                    continue
                # la normale vers le dehors
                best = None
                for t in range(0, 360, 10):
                    ux, uz = math.sin(math.radians(t)), -math.cos(math.radians(t))
                    c = G.Point(q.x + ux * 34, q.y + uz * 34)
                    e = dedans.distance(c)
                    if parc is not None and not parc.contains(c):
                        e -= 30
                    if best is None or e > best[0]:
                        best = (e, t, c)
                e, t, c = best
                if e > 20 and libre(c.x, c.y, 40) and (piste is None or piste.distance(c) > 60):
                    P.append((c.x, c.y, (t + 180) % 360, 2 if cl == 'G' and len(P) % 4 == 0 else 1, ref))
        if len(P) < 6 and r['aires']:
            pas = (46, 30, 16)[2 - gros] if gros else 16
            for *_, q in sorted(r['aires'], key=lambda x: -x[2].area)[:4]:
                m = q.minimum_rotated_rectangle
                if m.geom_type != 'Polygon':
                    continue
                c = np.array(m.exterior.coords)
                e = [(np.hypot(*(c[k + 1] - c[k])), k) for k in range(4)]
                lg, k = max(e)
                u = (c[k + 1] - c[k]) / lg
                larg = np.hypot(*(c[(k + 2) % 4] - c[(k + 1) % 4]))
                n = (c[(k + 2) % 4] - c[(k + 1) % 4]) / max(larg, 1e-6)
                # le cote le plus loin des pistes : on tourne le dos au hangar, le nez vers la piste
                if piste is not None and piste.distance(G.Point(*(c[k] + u * lg / 2))) < piste.distance(G.Point(*(c[k] + u * lg / 2 + n * larg))):
                    base, sens = c[k] + n * larg, -n
                else:
                    base, sens = c[k], n
                recul = min(larg / 2, pas * .7)
                for s in np.arange(pas * .6, lg - pas * .5, pas):
                    p = base + u * s + sens * recul
                    if q.buffer(1).contains(G.Point(*p)) and libre(*p, pas * .9) and len(P) < (24 if cl == 'G' else 16 if cl == 'A' else 10) and not any(b.distance(G.Point(*p)) < pas * .35 for _, _, _, b in r['batis']):
                        P.append((p[0], p[1], math.degrees(math.atan2(sens[0], -sens[1])) % 360, gros, ''))
        r['postes'] = [(x - ctr[0], z - ctr[1], c, t, ref) for x, z, c, t, ref in P[:90]]

        # tour de controle : pres de l'aire principale, loin des pistes, hors des batiments
        if cl in 'GAB' and (r['aires'] or r['batis']) and not any(k == 3 for _, _, k, _ in r['batis']):
            ref = max([q for *_, q in r['aires']] or [q for *_, q in r['batis']], key=lambda q: q.area)
            c0 = max(gares, key=lambda q: q.area).centroid if gares else ref.centroid
            occ = unary_union([q for *_, q in r['batis']] + [q for *_, q in r['aires']]) if r['batis'] or r['aires'] else None
            best = None
            for ray in range(40, 420, 30):
                for t in range(0, 360, 20):
                    p = G.Point(c0.x + ray * math.cos(math.radians(t)), c0.y + ray * math.sin(math.radians(t)))
                    if occ.distance(p) < 14 or (piste is not None and piste.distance(p) < 150) or (toutes is not None and toutes.distance(p) < 45):
                        continue
                    s = ray + (0 if piste is None else -.05 * min(900, piste.distance(p)))
                    if best is None or s < best[0]:
                        best = (s, p)
                if best:
                    break
            if best:
                r['tour'] = (best[1].x - ctr[0], best[1].y - ctr[1], {'G': 52, 'A': 30, 'B': 14}[cl])
        r['aires'] = [(c, s) for c, s, _ in r['aires']]
        r['batis'] = [(c, h, k) for c, h, k, _ in r['batis']]
        hors = lambda c: np.abs(c).max() > MAXI
        r['voies'] = [v for v in r['voies'] if not hors(v[0])]
        r['aires'] = [v for v in r['aires'] if not hors(v[0])]
        r['batis'] = [v for v in r['batis'] if not hors(v[0])]
        if any(r[q] for q in ('voies', 'aires', 'batis', 'postes')):
            sortie[a['id']] = r
            compte[cl] += 1
            for q in ('voies', 'aires', 'batis', 'postes'):
                compte[cl + ' ' + q] += len(r[q])
        if i % 1000 == 0:
            print(i, len(A), '%.0f s' % (time.time() - t0), flush=True)
    pickle.dump(sortie, open(W + '/details.pkl', 'wb'))
    for k, v in sorted(compte.items()):
        print(k, v)
    print('FINI', len(sortie), '%.0f s' % (time.time() - t0))


if __name__ == '__main__':
    main(sys.argv[1])
