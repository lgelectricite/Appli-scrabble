"""Corniche : noms de rues de la BD TOPO (majuscules, abreges, sans accents) -> noms affichables"""
ABREGES = {'AV': 'avenue', 'BD': 'boulevard', 'R': 'rue', 'CHE': 'chemin', 'RTE': 'route', 'PL': 'place', 'SQ': 'square', 'COR': 'corniche', 'PROM': 'promenade', 'ALL': 'allée',
           'IMP': 'impasse', 'QU': 'quai', 'QUAI': 'quai', 'ESC': 'escalier', 'TRA': 'traverse', 'PAS': 'passage', 'MTE': 'montée', 'RPT': 'rond-point', 'VOI': 'voie', 'LOT': 'lotissement',
           'RES': 'résidence', 'VLA': 'villa', 'HAM': 'hameau', 'CITE': 'cité', 'CRS': 'cours', 'DSC': 'descente', 'FOS': 'fossé', 'SEN': 'sentier', 'GAL': 'galerie', 'CLOS': 'clos', 'DOM': 'domaine',
           'ESP': 'esplanade', 'RUE': 'rue', 'MONTEE': 'montée', 'VC': 'voie', 'CTRE': 'centre', 'PASS': 'passage', 'RLE': 'ruelle', 'VTE': 'venelle', 'RAMPE': 'rampe'}
PETITS = {'de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'au', 'aux', 'a', 'sur', 'sous', 'd', 'l', 'un', 'une'}
ACCENTS = {'marechal': 'maréchal', 'general': 'général', 'imperatrice': 'impératrice', 'republique': 'république', 'liberation': 'libération', 'liberte': 'liberté', 'poincare': 'Poincaré',
           'andre': 'André', 'jose': 'José', 'francois': 'François', 'leopold': 'Léopold', 'semeria': 'Séméria', 'deroulede': 'Déroulède', 'theodore': 'Théodore', 'edouard': 'Édouard',
           'eugene': 'Eugène', 'jerome': 'Jérôme', 'turini': 'Turini', 'eze': 'Èze', 'medecin': 'Médecin', 'mediterranee': 'Méditerranée', 'armee': 'Armée', 'alpes': 'Alpes', 'arene': 'Arène', 'arenes': 'arènes',
           'chateau': 'château', 'tete': 'tête', 'eglise': 'église', 'ecole': 'école', 'ecoles': 'écoles', 'foret': 'forêt', 'forestiere': 'forestière', 'strategique': 'stratégique', 'aurelienne': 'aurélienne',
           'speluges': 'Spélugues', 'spelugues': 'Spélugues', 'crovetto': 'Crovetto', 'freres': 'frères', 'beatrix': 'Béatrix', 'helene': 'Hélène', 'rene': 'René', 'honore': 'Honoré', 'etienne': 'Étienne',
           'leon': 'Léon', 'felix': 'Félix', 'emile': 'Émile', 'elisabeth': 'Élisabeth', 'jaures': 'Jaurès', 'verite': 'vérité', 'cote': 'côte', 'marinieres': 'Marinières', 'hermitage': 'Hermitage',
           'beausejour': 'Beauséjour', 'deveze': 'Devèze', 'geraniums': 'géraniums', 'orangers': 'orangers', 'aloes': 'aloès', 'palais': 'palais', 'pres': 'prés', 'pre': 'pré', 'genets': 'genêts', 'trophee': 'Trophée',
           'debarcadere': 'débarcadère', 'resistance': 'Résistance', 'deportes': 'déportés', 'heros': 'héros', 'europe': 'Europe', 'premiere': 'première', 'evangelique': 'évangélique', 'cypres': 'cyprès',
           'mimosas': 'mimosas', 'carre': 'carré', 'metropole': 'Métropole', 'pecheurs': 'pêcheurs', 'gare': 'gare', 'port': 'port', 'moyenne': 'Moyenne', 'basse': 'Basse', 'grande': 'Grande', 'corniche': 'Corniche',
           'jardin': 'Jardin', 'exotique': 'exotique', 'septembre': 'Septembre', 'mai': 'Mai', 'juillet': 'Juillet', 'novembre': 'Novembre', 'aout': 'Août', 'monte': 'Monte', 'lechwalesa': 'Lech Walesa',
           'citadelle': 'citadelle', 'corderie': 'Corderie', 'tunnel': 'tunnel', 'cap-estel': 'cap Estel', 'phare': 'phare', 'ancienne': 'ancienne', 'voie': 'voie', 'romaine': 'romaine', 'forestiere ': 'forestière',
           'pere': 'père', 'mere': 'mère', 'evenements': 'événements', 'revere': 'Révère', 'theatre': 'théâtre', 'hopital': 'hôpital', 'princesse': 'Princesse', 'prince': 'Prince', 'grace': 'Grace',
           'legion': 'Légion', 'etrangere': 'étrangère', 'col': 'col', 'mont': 'mont', 'barriere': 'barrière', 'fossiles': 'fossiles', 'cedres': 'cèdres', 'eveche': 'évêché', 'chene': 'chêne', 'chenes': 'chênes',
           'carriere': 'carrière', 'carrieres': 'carrières', 'riviere': 'rivière', 'belvedere': 'belvédère', 'jean-jacques': 'Jean-Jacques', 'nicoise': 'niçoise', 'francais': 'français', 'francaise': 'française'}
COMMUNS = {'marechal', 'general', 'commandant', 'capitaine', 'colonel', 'docteur', 'professeur', 'president', 'abbe', 'saint', 'sainte'}


def joli(n):
    if not n:
        return ''
    m = n.replace('’', "'").split()
    out = []
    for i, w in enumerate(m):
        if i == 0 and w in ABREGES:
            out.append(ABREGES[w])
            continue
        p = w.lower()
        debut = ''
        if len(p) > 2 and p[1] == "'" and p[0] in 'dl':
            debut, p = p[:2].replace("'", '’'), p[2:]
        p = p.replace("'", '’')
        if p in ACCENTS:
            q = ACCENTS[p]
        elif p in PETITS and i:
            q = 'à' if p == 'a' else p
        elif p in ('1er', '1ere'):
            q = 'Iᵉʳ' if False else '1er'
        elif p in ('ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'xi', 'xii', 'xiii', 'xxiii'):
            q = p.upper()
        elif p in COMMUNS and p not in ('saint', 'sainte'):
            q = p
        else:
            q = '-'.join(ACCENTS.get(a, a if a in PETITS and k else a[:1].upper() + a[1:]) for k, a in enumerate(p.split('-')))
        out.append(debut + q)
    s = ' '.join(out)
    return reprendre(s[:1].upper() + s[1:])


# derniere main, sur le nom deja mis en forme (sans effet si on la repasse)
MAJUSCULES = 'république liberté libération général maréchal président docteur professeur commandant capitaine colonel port citadelle phare orangers carrières impératrice Résistance géraniums'.split()
ACCENTS2 = {'Superieur': 'Supérieur', 'Inferieur': 'Inférieur', 'Credit': 'Crédit', 'Cecile': 'Cécile', 'Beaute': 'Beauté', 'Napoleon': 'Napoléon', 'Reve': 'Rêve', 'Edith': 'Édith', 'Celestin': 'Célestin',
            'Cretes': 'Crêtes', 'Semaphore': 'Sémaphore', 'Hesperides': 'Hespérides', 'Regiments': 'Régiments', 'Nicois': 'Niçois', 'Esteve': 'Estève', 'Galeres': 'Galères', 'Beal': 'Béal', 'Vallee': 'Vallée',
            'Hellenes': 'Hellènes', 'Prive': 'Privé', 'Chretien': 'Chrétien', 'Valliere': 'Vallière', 'Fodere': 'Fodéré', 'Ile': 'Île', 'Afn': 'AFN', 'Rpe': 'Rampe', 'Speluges': 'Spélugues', 'Oeillets': 'Œillets'}
PHRASES = [(' d Afrique', ' d’Afrique'), (' d Austerlitz', ' d’Austerlitz'), (' Afrique du Nord Boul', ' Afrique du Nord'), ('’Afrique du Nord Boul', '’Afrique du Nord'), ('tunnel l’Deloy', 'tunnel Deloy'), ('Tunnel l’Deloy', 'Tunnel Deloy'), (' N 13', ''),
           ('mont-', 'mont '), ('Cap-D’ail', 'Cap-d’Ail'), ('Cap-de-Nice', 'Cap de Nice'), ('Cal-du', 'Cal du'), ('Beaux Arts', 'Beaux-Arts'), ('tête de Chien', 'Tête de Chien'), ('forestière du mont', 'forestière du mont'),
           ('carrières Romaines', 'Carrières romaines'), ('voie romaine', 'voie romaine'), ('Mont ', 'mont '), ('Sadi Carnot', 'Sadi-Carnot')]


def reprendre(n):
    if not n or 'Lyonnais' in n:                             # une place porte le nom d'une banque : le jeu ne l'ecrit pas
        return ''
    for a, b in PHRASES:
        n = n.replace(a, b)
    l = []
    for k, w in enumerate(n.split(' ')):
        deb = ''
        if '’' in w:
            deb, w = w[:w.index('’') + 1], w[w.index('’') + 1:]
        q = '-'.join(ACCENTS2.get(p, p) for p in w.split('-'))
        if k and q in MAJUSCULES:
            q = q[:1].upper() + q[1:]
        l.append(deb + q)
    n = ' '.join(l)
    for s in ('Saint ', 'Sainte '):
        n = n.replace(s, s.strip() + '-')
    return n[:1].upper() + n[1:]
