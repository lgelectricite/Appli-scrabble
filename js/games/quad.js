/*
 * GGgames — Crampons : quads et buggys 4×4 dans la vraie Côte d’Azur (cahier du jeu : docs/JEU-QUAD.md).
 *
 * Ce fichier est chargé au démarrage de l’appli : le menu, la progression, la table des missions, et rien d’autre. Le jeu 3D (js/sim/quad-*.js)
 * et les terrains (js/sim/quad-charge.js) ne viennent qu’au premier « En route ».
 *
 * TABLES (GG.byId.quad.…)
 *   CHAPITRES [{ id, nom, etoiles (pour l’ouvrir), txt }]
 *   MISSIONS  [{ id, n, chapitre, nom, carte, vehicule, heure 0..24, ciel, meteo, lieu, ici:[x, z], minutes, texte, objectifs:[3 phrases], conseil,
 *               avec?:[autres véhicules présents, à télécharger aussi], chrono?:true, permis?:[véhicules admis dans l’onglet Chronos] }]
 *               ici : le départ, en mètres depuis le coin nord-ouest de la carte ; meteo : objet du décor commun, plus « humidite »
 *   MACHINES, CARTES, DEPARTS, CIELS, HEURES, PARCOURS (les missions à chrono)
 *   Les tracés, les obstacles et les règles de chaque mission sont dans js/sim/quad-missions.js, sous les mêmes identifiants.
 *
 * PROGRESSION : localStorage « gg-quad », toujours relue avec méfiance (assainit) :
 *   { v, m:{id:{e:[0|1,0|1,0|1] étoiles cumulées, s réussites, t meilleur temps (s), n essais, o : 1 si le temps d’or est battu}}, chronos:{parcours:{t, v véhicule, f fantôme, q qui, d:{véhicule: t}}},
 *     reglages, libre, couleurs:{véhicule: '#rrggbb'}, chrono:{parcours, vehicule, fantome}, tour:{noms, parcours, vehicule, manche}, ouverts:{chapitre:1},
 *     vus:{nom:1}, sorties, km }
 *
 * LE MENU est fait de vraies cartes : courbes de niveau tirées du relief laser de l’IGN, empilées comme du papier découpé, et vraies pistes. L’horizon de
 * l’affiche est celui que l’on voit de là-bas. Les machines sont dessinées en centimètres, aux cotes de leur fiche (docs/JEU-QUAD.md, § 5.2).
 * Les photos img/quad-*.webp, prises dans le jeu, remplacent un dessin dès qu’elles sont inscrites dans IMAGES (et dans LEGERS, sw.js).
 */
(function (root) {
  'use strict';
  var GG = root.GG;

  /* ================================================================
   * 1. Les terrains, les machines, les ciels, les missions
   * ================================================================ */
  var CARTES = {
    barnabe: { nom: 'Plateau de Saint-Barnabé', court: 'Saint-Barnabé', alt: '870 à 1\u202f210\u00a0m', depart: 'hameau', txt: 'Calcaire blanc, terre rouge, herbe rase et silence. Le terrain du franchissement.' },
    esterel: { nom: 'Massif de l’Estérel', court: 'Estérel', alt: '10 à 410\u00a0m', depart: 'monges', txt: 'Roche rouge, pistes de crête, maquis et vue sur la mer. Le terrain des belles sorties.' },
    esteron: { nom: 'Vallée de l’Estéron', court: 'Estéron', alt: '95 à 730\u00a0m', depart: 'iscles', txt: 'Galets, vase, gués et forêt au fond de la vallée. Le terrain où le treuil sert.' }
  };
  /* id, nom, x et z en mètres depuis le coin nord-ouest, altitude : les mêmes que meta.departs (docs/JEU-QUAD.md, § 8.2 ; tests/test_quad.js compare).
     D’ouest en est : les deux flèches de la page vont d’un côté ou de l’autre. */
  var DEPARTS = {
    barnabe: [['pousseires', 'Pousseires', 324, 1931, 962], ['eynesi', 'L’Adrech d’Eynesi', 524, 621, 1024], ['lune', 'Vers le Serre de la Lune', 702, 1207, 1016], ['hameau', 'Saint-Barnabé', 1765, 1260, 967],
      ['martine', 'Chemin de Colle Martine', 1774, 573, 1140], ['ibaud', 'Clos Ibaud', 1806, 1972, 962], ['paoulo', 'Pra de Paoulo', 2317, 409, 1069], ['nougueiret', 'Nougueiret', 2433, 1153, 988]],
    esterel: [['maure-vieil', 'Maure Vieil', 414, 633, 49], ['sarrazin', 'Pont Sarrazin', 609, 1060, 62], ['roc-rouge', 'Chemin du Roc Rouge', 717, 169, 151], ['rague', 'Piste de la Rague', 879, 1272, 107],
      ['trayas', 'Col du Trayas', 1183, 2344, 248], ['californie', 'Piste de la Californie', 1524, 1051, 194], ['monges', 'Col des Monges', 1579, 2142, 234], ['cadiere', 'Piste de la Cadière', 1750, 1456, 193]],
    esteron: [['petit-plan', 'Le Petit Plan', 363, 139, 347], ['plan', 'Le Plan', 740, 519, 380], ['germaine', 'Chemin de la Germaine', 864, 1320, 371], ['iscles', 'Berges de l’Estéron', 1760, 1001, 118],
      ['boucle', 'Boucle des Iscles', 1934, 1560, 115], ['gravieres', 'Les gravières', 1982, 1886, 107], ['lac', 'Lac du Broc', 2256, 1970, 105], ['confluent', 'Le confluent', 2480, 1905, 103]]
  };

  /* chiffres : docs/JEU-QUAD.md § 5.2, la source unique. deb : débattement de roue (cm), garde (cm), v (km/h), kw */
  var MACHINES = {
    sanglier: { nom: 'Sanglier 700', court: 'Sanglier', genre: 'Quad utilitaire 4×4', couleur: '#d8662c', kg: 350, kw: 60, v: 120, courte: 45, deb: 25, garde: 29, long: 212, haut: 122,
      txt: 'Lourd, fort, jamais pressé. Quatre roues motrices, une gamme courte et un treuil\u00a0: quand ça ne passe pas, c’est lui qu’il faut.',
      roues: 'Deux à l’arrière, ou les quatre', gammes: 'Longue, et courte pour le franchissement', blocage: 'L’avant, d’une touche. L’arrière l’est d’origine.', treuil: 'Oui, à l’avant', modes: ['2rm', '4rm', 'bloque'] },
    grillon: { nom: 'Grillon 300', court: 'Grillon', genre: 'Petit quad facile', couleur: '#2f7f93', kg: 200, kw: 27, v: 80, courte: 0, deb: 16, garde: 21, long: 178, haut: 110,
      txt: 'Petit, léger, docile. Parfait pour apprendre et pour se faufiler entre les pins. Devant une grande marche, il préfère faire le tour.',
      roues: 'Deux, à l’arrière', gammes: 'Une seule, automatique', blocage: 'L’arrière, d’origine', treuil: 'Non', modes: ['2rm'] },
    sauterelle: { nom: 'Sauterelle 450', court: 'Sauterelle', genre: 'Quad sport', couleur: '#a93a2a', kg: 178, kw: 48, v: 130, courte: 0, deb: 27, garde: 25, long: 185, haut: 110,
      txt: 'La plus légère et la plus vive\u00a0: cinq rapports, de longs amortisseurs, le goût des sauts. Sur les cailloux, elle demande des mains sûres.',
      roues: 'Deux, à l’arrière', gammes: 'Cinq rapports, comme une moto', blocage: 'L’arrière, d’origine', treuil: 'Non', modes: ['2rm'] },
    tarasque: { nom: 'Tarasque 1000', court: 'Tarasque', genre: 'Buggy 4×4, deux places', couleur: '#7f9468', kg: 690, kw: 135, v: 140, courte: 48, deb: 46, garde: 36, long: 310, haut: 183,
      txt: 'Un arceau, deux sièges, un volant. Ses roues montent et descendent de presque un demi-mètre\u00a0: il grimpe à peu près partout, s’il passe en largeur.',
      roues: 'Deux à l’arrière, ou les quatre', gammes: 'Longue, et courte pour le franchissement', blocage: 'L’avant et l’arrière, d’une touche', treuil: 'Oui, à l’avant', modes: ['2rm', '4rm', 'bloque'] }
  };
  var COULEURS = [['#d8662c', 'Orange minéral'], ['#7f9468', 'Vert sauge'], ['#d9cdb0', 'Sable'], ['#a93a2a', 'Rouge Estérel'], ['#2f7f93', 'Bleu rivière'], ['#4a5157', 'Anthracite']];

  var HEURES = [[8.5, 'Matin'], [13, 'Midi'], [17.75, 'Soir'], [22, 'Nuit']];
  function vent(de, force, rafales) { return { de: de, force: force, rafales: rafales }; }
  /* meteo : l’objet du décor commun, plus humidite 0..1 (sol sec à détrempé). La base des nuages reste au-dessus du plateau. */
  var CIELS = {
    beau: { nom: 'Grand beau', court: 'Beau', m: { nuages: 0.18, base: 2600, visibilite: 45000, vent: vent(300, 2, 0), pluie: 0, houle: 0.15, humidite: 0.05 } },
    voile: { nom: 'Nuages', court: 'Nuages', m: { nuages: 0.55, base: 2100, visibilite: 30000, vent: vent(280, 4, 2), pluie: 0, houle: 0.25, humidite: 0.15 } },
    humide: { nom: 'Après la pluie', court: 'Mouillé', m: { nuages: 0.6, base: 1800, visibilite: 24000, vent: vent(250, 3, 1), pluie: 0, houle: 0.3, humidite: 0.6 } },
    pluie: { nom: 'Pluie', court: 'Pluie', m: { nuages: 0.95, base: 1600, visibilite: 7000, vent: vent(110, 6, 3), pluie: 0.6, houle: 0.5, humidite: 0.85 } },
    brume: { nom: 'Brume', court: 'Brume', m: { nuages: 0.45, base: 1700, visibilite: 1800, vent: vent(0, 1, 0), pluie: 0, houle: 0.1, humidite: 0.3 } }
  };

  var CHAPITRES = [
    { id: 'ecole', nom: 'École 4×4', etoiles: 0, txt: 'Cinq petites leçons. Chacune apprend un geste, et un seul.' },
    { id: 'franchir', nom: 'Franchissement', etoiles: 4, txt: 'Ici, on va au pas. C’est la trajectoire qui passe, pas la puissance.' },
    { id: 'randonnee', nom: 'Randonnée', etoiles: 8, txt: 'Prenez votre temps. Les pistes sont les vraies, les points de vue aussi.' },
    { id: 'chronos', nom: 'Chronos', etoiles: 13, txt: 'Trois spéciales et une course. Le fantôme de votre meilleur tour roule avec vous.' },
    { id: 'secours', nom: 'Coups de main', etoiles: 19, txt: 'On a besoin de vous. Tirer, porter, livrer, sans rien renverser.' },
    { id: 'trial', nom: 'Trial', etoiles: 27, txt: 'Des portes étroites, des pierres, aucune hâte. De facile à terrible.' }
  ];

  function mission(chapitre, id, nom, carte, vehicule, heure, ciel, lieu, x, z, minutes, texte, objectif2, objectif3, conseil, plus) {
    var m = { id: id, chapitre: chapitre, nom: nom, carte: carte, vehicule: vehicule, heure: heure, ciel: ciel, meteo: meteoDe(ciel), lieu: lieu, ici: [x, z], minutes: minutes, texte: texte,
      objectifs: ['Mission accomplie', objectif2, objectif3], conseil: conseil }, k;
    for (k in plus) m[k] = plus[k];
    return m;
  }
  function meteoDe(ciel) {
    var c = CIELS[ciel], m = { nom: c.nom }, k;
    for (k in c.m) m[k] = c.m[k];
    m.vent = vent(c.m.vent.de, c.m.vent.force, c.m.vent.rafales);
    return m;
  }
  var ZERO = 'Aucune faute', CINQ = 'Cinq fautes au plus', QUATRE = ['sanglier', 'grillon', 'sauterelle', 'tarasque'], GROS = ['sanglier', 'tarasque'];

  var MISSIONS = [
    mission('ecole', 'premiers-tours', 'Premiers tours', 'barnabe', 'grillon', 9.5, 'beau', 'Saint-Barnabé', 1401, 1224, 3,
      'Le Grillon est doux et léger\u00a0: idéal pour faire connaissance. Un tour dans le pré de porte en porte, un passage entre les pins, et l’on s’arrête devant la ferme des Crotes.',
      'Passer toutes les portes', 'Ne rien heurter', 'Dosez du bout du pouce, et regardez loin devant\u00a0: le quad va où vont vos yeux.'),
    mission('ecole', 'quatre-roues', 'À quatre roues', 'barnabe', 'sanglier', 10, 'humide', 'Clos Ibaud', 1698, 1862, 2,
      'La côte d’herbe de Clos Ibaud est encore trempée. Arrêtez-vous au milieu, puis essayez de repartir\u00a0: deux roues motrices patinent. Engagez les quatre, et tout change.',
      'Repartir du premier coup', 'Patiner moins de quinze secondes', 'Touchez 2RM\u00a0: la machine passe en 4RM. Les roues avant se mettent à tirer pendant que l’arrière pousse.'),
    mission('ecole', 'gamme-courte', 'Courte et doucement', 'barnabe', 'sanglier', 11, 'beau', 'Les Crotes', 1548, 1427, 2,
      'L’adrech, c’est le versant au soleil\u00a0; l’ubac, celui d’en face. On descend l’un, on remonte l’autre. En longue, la machine file. En courte, le moteur la retient, puis la hisse, sans frein et sans élan.',
      'Descendre sans toucher au frein', 'Rester sous 11\u00a0km/h dans la descente', 'Passez en L à l’arrêt, puis lâchez tout\u00a0: le moteur freine tout seul. Pour remonter, un filet de gaz suffit.'),
    mission('ecole', 'ponts-croises', 'Les ponts croisés', 'barnabe', 'tarasque', 15, 'beau', 'Collet de Pary', 421, 1284, 2,
      'Première sortie en buggy. Des bosses en quinconce lèvent une roue à chaque bout\u00a0; la roue en l’air tourne dans le vide, l’autre ne pousse plus, et l’on s’arrête. Bloquez\u00a0: il repart.',
      'Rester sous 12\u00a0km/h dans les bosses', 'Repartir sans reculer', 'BLOC oblige les deux roues d’un même essieu à tourner ensemble. La direction devient lourde\u00a0: débloquez dès que c’est passé.'),
    mission('ecole', 'treuil', 'Au bout du câble', 'esteron', 'sanglier', 10, 'humide', 'Les Iscles', 1883, 1171, 2,
      'Planté dans la vase jusqu’au châssis. Plus on patine, plus on s’enterre. Tirez le câble jusqu’à un arbre et laissez le treuil travailler.',
      'Sortir sans gaz à fond', 'En moins de 40\u00a0secondes', 'Un toucher tire le câble jusqu’à l’arbre. Ensuite, tenez le bouton\u00a0: le treuil enroule tant que votre pouce reste dessus.'),

    mission('franchir', 'lapiaz', 'Le lapiaz', 'barnabe', 'sanglier', 9, 'beau', 'Serre de la Lune', 747, 1592, 3,
      'Un champ de calcaire fendu par l’eau, tout en lames plus hautes que le châssis. Posez les roues sur leur tranche, jamais entre deux\u00a0: même ainsi, le ventre frotte un peu.',
      'Au pas\u00a0: jamais plus de 12\u00a0km/h', 'Reculer une fois au plus', 'Courte, tout bloqué, et choisissez votre ligne avant d’avancer. Une pierre après l’autre.'),
    mission('franchir', 'escalier', 'L’escalier de pierre', 'barnabe', 'tarasque', 16, 'beau', 'Point d’Areno', 2176, 374, 4,
      'Sous le Point d’Areno, des bancs de calcaire montent en escalier, par-dessus deux pistes. Le buggy a tout ce qu’il faut pour les gravir, à condition de ne pas se presser.',
      'Ne jamais dépasser 12\u00a0km/h', 'Reculer deux fois au plus', 'Abordez chaque marche bien en face, gardez un filet de gaz, et laissez les pneus s’accrocher.'),
    mission('franchir', 'pierrier-rouge', 'Le pierrier rouge', 'esterel', 'sanglier', 17.5, 'beau', 'La Cadière', 1609, 1194, 4,
      'Sous la crête de la Cadière, la pente est faite de cailloux qui roulent. Droit dedans, on glisse\u00a0; en travers, on penche\u00a0: le bon chemin zigzague entre les deux.',
      'Rester dans le couloir', 'Ne pas se retourner', 'Prenez-le en L, tout bloqué\u00a0: le moteur retient. En travers, visez un peu au-dessus\u00a0: la pente vous ramène. Si ça penche trop, braquez vers le bas.'),
    mission('franchir', 'gue', 'Le grand gué', 'esteron', 'sanglier', 11, 'beau', 'Le grand virage', 2326, 1745, 5,
      'L’eau arrive aux repose-pieds, et elle freine. Un petit gué pour comprendre, puis le grand\u00a0: d’une traite, sans changer d’allure, et ressortez entre les piquets.',
      'Passer les gués sans s’arrêter', 'Passer toutes les portes', 'Un gué se passe d’une traite, gaz réguliers. S’il faut s’arrêter pour regarder, c’est au sec, avant d’entrer.'),
    mission('franchir', 'bourbier', 'Les bourbiers du lac', 'esteron', 'tarasque', 14, 'pluie', 'Lac du Broc', 2085, 1797, 2,
      'La pluie a noyé la piste du lac\u00a0: trois bourbiers, chacun plus long que le précédent. Visez droit, gardez vos gaz, et ne vous arrêtez pas au milieu.',
      'Sans le treuil', 'Sans s’arrêter au milieu', 'C’est l’élan qui passe la vase\u00a0: entrez lancé, gaz constants jusqu’à l’autre bord. Tout bloquer aide un peu. Planté\u00a0? Le treuil va au bloc, devant vous.'),

    mission('randonnee', 'tour-plateau', 'La traversée du plateau', 'barnabe', 'sanglier', 9, 'beau', 'Saint-Barnabé', 1547, 1200, 10,
      'Du hameau aux bergeries de Pousseires, par le bord du plateau. Des prés, des pins, des dalles à prendre au pas, un arbre tombé, et trois points de vue jusqu’à la mer.',
      'S’arrêter aux trois points de vue', 'Arriver sans un choc', 'Sur la piste, deux roues motrices suffisent et la direction est plus légère. Repassez en 4RM dès que ça se creuse.'),
    mission('randonnee', 'balcon', 'Le balcon sur la mer', 'esterel', 'grillon', 18.2, 'beau', 'La Californie', 1750, 1456, 5,
      'La piste suit la crête rouge jusqu’au balcon, face à la baie. Le soleil est bas\u00a0: à vous d’arriver avant qu’il se couche.',
      'Avant le coucher du soleil, dans 3\u00a0min\u00a030', 'Ne pas quitter la piste', 'Freinez avant le virage, jamais dedans, et regardez la sortie.'),
    mission('randonnee', 'remontee', 'La remontée de l’Estéron', 'esteron', 'tarasque', 10, 'voile', 'Les gravières', 2470, 1885, 8,
      'Des gravières au Moulin Noù, la rivière sert de chemin. Quatre gués, des bancs de galets, un îlot, et un lit qui se resserre.',
      'Passer les gués sans s’arrêter', 'En moins de 5\u00a0min\u00a020', 'Sur les galets, une allure régulière fait flotter les pneus d’une pierre à l’autre.'),
    mission('randonnee', 'nuit-monges', 'Nuit au col des Monges', 'esterel', 'sanglier', 22, 'beau', 'Col des Monges', 1381, 2461, 5,
      'Rien que vos phares, la piste claire et les pins noirs, jusqu’au col et à la crête. Des pierres sont tombées cet après-midi\u00a0: roulez à la vitesse de ce que vous voyez.',
      'Ne pas sortir de la piste', 'Ne toucher aucun rocher', 'Les ombres longues sont des pierres ou des creux\u00a0: ralentissez avant, pas dessus.'),

    mission('chronos', 'speciale-barnabe', 'La spéciale du plateau', 'barnabe', 'sauterelle', 10, 'beau', 'Saint-Barnabé', 1547, 1200, 6,
      'Gravier blanc, herbe rase, deux bosses pour décoller et deux chicanes pour freiner. La Sauterelle adore. Restez propre\u00a0: une porte manquée coûte dix secondes, quinze dans une chicane.',
      'En moins de 3\u00a0min\u00a020', ZERO, 'Un saut se prépare avant la bosse\u00a0: gaz réguliers, et les roues droites à l’arrivée.', { chrono: true, permis: QUATRE }),
    mission('chronos', 'speciale-esterel', 'Les trois cols', 'esterel', 'tarasque', 17, 'beau', 'Col du Trayas', 1182, 2344, 6,
      'Le Trayas, les Monges, la Cadière\u00a0: d’un col à l’autre, la piste rouge serpente au-dessus de la mer. Large dans les bouts droits, traîtresse dans les épingles.',
      'En moins de 3\u00a0min\u00a020', ZERO, 'Le buggy est lourd\u00a0: freinez en ligne droite, tournez, puis remettez les gaz.', { chrono: true, permis: QUATRE }),
    mission('chronos', 'speciale-esteron', 'La spéciale des gravières', 'esteron', 'tarasque', 11, 'voile', 'Les gravières', 2264, 1646, 5,
      'Du sable, des galets, un bras d’eau à passer sans lever le pied. Ici, la bonne ligne vaut mieux que la vitesse.',
      'En moins de 2\u00a0min\u00a030', ZERO, 'Dans le sable, gardez les gaz et tournez large\u00a0: la machine flotte tant qu’elle avance.', { chrono: true, permis: ['sanglier', 'sauterelle', 'tarasque'] }),      /* pas le Grillon : vingt-sept chutes en vingt-sept parties simulées */
    mission('chronos', 'rivaux', 'Trois devant vous', 'esterel', 'sauterelle', 16, 'beau', 'Maure Vieil', 505, 766, 8,
      'Malo, Inès et Bastien sont partis devant vous. Rattrapez-les un par un avant la fin de la boucle\u00a0: la piste est étroite, mais ce sont des gens polis.',
      'Finir premier', 'Ne toucher personne', 'Restez une seconde dans leurs roues\u00a0: suivi de près, un pilote se range à droite et lève le pied. C’est là que l’on passe.'),

    mission('secours', 'depannage', 'Le buggy en panne', 'esteron', 'sanglier', 9.5, 'beau', 'Le Plan', 584, 404, 5,
      'La Tarasque des voisins est en panne au bord de la route, et elle pèse deux fois votre quad. Arrêtez-vous juste devant, laissez-la accrocher le câble, et ramenez-la sous la ferme du Plan.',
      'Sans à-coup sur le câble', 'En moins de 3\u00a0min\u00a030', 'Avancez au pas jusqu’à sentir le câble se tendre, et seulement ensuite, tirez. En descente, passez en courte\u00a0: le moteur vous retient, et le buggy freine derrière vous.', { avec: ['tarasque'] }),
    mission('secours', 'berger', 'Le foin du berger', 'barnabe', 'sanglier', 8, 'brume', 'Pousseires', 470, 2098, 3,
      'Trois bottes de foin à monter aux ruines de Pousseires, par un sentier qui penche. Chargée à l’arrière, la machine se lève facilement de l’avant.',
      'Sans perdre une botte', 'Garder l’avant au sol', 'Passez en courte avant la montée, puis des gaz réguliers\u00a0: votre pilote se penche tout seul vers l’avant, mais un à-coup lèverait les roues.'),
    mission('secours', 'citerne', 'La citerne des pompiers', 'esterel', 'tarasque', 13, 'voile', 'La citerne', 1003, 445, 8,
      'La citerne de la piste des crêtes est presque vide. Deux cents litres d’eau dans la benne, et chaque secousse en renverse un peu.',
      'Arriver avec plus de 180\u00a0litres', 'En moins de 5\u00a0min\u00a010', 'L’eau continue quand vous freinez\u00a0: tout en douceur, surtout au démarrage et en descente.'),
    mission('secours', 'colis', 'Le colis de Nougueiret', 'barnabe', 'sauterelle', 15, 'beau', 'Nougueiret', 2433, 1154, 6,
      'Un paquet fragile, de Nougueiret au hameau, et huit bosses en travers de la piste. La Sauterelle est la plus rapide, pas la plus douce\u00a0: à vous de les arrondir.',
      'Colis intact', 'En moins de 3\u00a0min\u00a040', 'Votre pilote se lève tout seul\u00a0: ses jambes amortissent. Levez le pied avant la bosse, laissez-la passer, puis remettez les gaz.'),

    mission('trial', 'trial-1', 'Les premières portes', 'barnabe', 'sanglier', 10, 'beau', 'Les Crotes', 1443, 1470, 3,
      'Six portes, deux rondins, tout l’espace qu’il faut. Un piquet touché, un recul, un arrêt\u00a0: cinq secondes. Une porte manquée\u00a0: dix.',
      CINQ, ZERO, 'Au ralenti, mais sans s’arrêter\u00a0: une machine qui avance garde sa ligne et son équilibre.', { chrono: true, permis: GROS }),
    mission('trial', 'trial-2', 'Entre les galets', 'esteron', 'sanglier', 11, 'beau', 'Les gravières', 2450, 1842, 3,
      'Des blocs roulés par la rivière, posés juste un peu trop près, et un fossé à prendre bien en face. Les portes tournent, la machine aussi.',
      CINQ, ZERO, 'L’arrière passe plus à l’intérieur que l’avant\u00a0: prenez vos virages plus larges qu’il ne semble.', { chrono: true, permis: GROS }),
    mission('trial', 'trial-3', 'Les dalles fendues', 'barnabe', 'sanglier', 16.5, 'voile', 'Serre de la Lune', 742, 1284, 3,
      'Des dalles en dévers, coupées de fentes\u00a0: une roue descend, l’autre reste en l’air. Les ponts se croisent\u00a0: ne perdez pas la ligne.',
      CINQ, ZERO, 'En courte, et au pas\u00a0: la première dalle se monte sans s’arrêter. Sur celle qui penche, braquez toujours un peu vers le haut.', { chrono: true, permis: GROS }),
    mission('trial', 'trial-4', 'Le couloir rouge', 'esterel', 'tarasque', 17.5, 'beau', 'Col des Monges', 1530, 2180, 3,
      'Un couloir de roches à peine plus large que le buggy, qui monte, tourne et penche. Les ailes sont prévenues.',
      CINQ, ZERO, 'Surveillez la roue arrière du côté serré\u00a0: c’est elle qui coupe au plus court. Si elle passe, tout passe.', { chrono: true, permis: GROS }),
    mission('trial', 'trial-5', 'Le chaos de Colle Martine', 'barnabe', 'tarasque', 18, 'beau', 'Colle Martine', 2043, 682, 4,
      'Des blocs à hauteur de genou, sur une pente qui ne pardonne pas l’élan. La dernière zone, et la plus belle.',
      CINQ, ZERO, 'Tout bloqué, en courte, une pierre après l’autre. Ça coince\u00a0? Reculez d’un mètre et changez de ligne.', { chrono: true, permis: GROS })
  ];
  MISSIONS.forEach(function (m, i) { m.n = i + 1; });
  /* les parcours à chrono, ouverts à tous dans l’onglet Chronos : les missions qui se jouent contre la montre */
  var PARCOURS = MISSIONS.filter(function (m) { return m.chrono; });

  /* ================================================================
   * 2. La progression
   * ================================================================ */
  var CLE = 'gg-quad', FANTOME = 24000;
  var REGLAGES = { commande: 'incliner', sensibilite: 1, aide: 'assiste', boite: 'auto', posture: 'auto', qualite: 'auto', finesse: 'essentielle', vue: 'poursuite', gaucher: false, son: 0.8, musique: true, vibre: true, unite: 'kmh', compteur: false };
  var PERMIS = { commande: ['incliner', 'doigt'], aide: ['assiste', 'normal', 'realiste'], boite: ['auto', 'manuelle'], posture: ['auto', 'incliner'], qualite: ['auto', 'eco', 'normale', 'haute'], finesse: ['essentielle', 'haute'],
    vue: ['poursuite', 'franchir', 'pilote'], unite: ['kmh'] };
  var BORNES = { sensibilite: [0.5, 1.6], son: [0, 1] };
  var LIBRE = { carte: 'barnabe', vehicule: 'sanglier', depart: 'hameau', heure: 8.5, ciel: 'beau' };

  /*
   * Les franchissements remarquables des sorties libres : nom, place (m depuis le coin nord-ouest), rayon de ce qu’il faut traverser, et la ligne qui passe : son cap, et 1 si elle ne se fait
   * que dans ce sens (le jeu la marque de fanions). Chacune a été roulée pour de bon, par un Sanglier qui va tout droit (tests/test_quad_jeu.js) : ne rien déplacer sans la refaire rouler.
   * Un dernier nombre : une mare de boue creusée par le jeu, sa longueur le long du cap. La progression les garde par leur rang (« 0100… ») : ne pas changer l’ordre, un nouveau se met à la fin.
   */
  var FRANCHIS = {
    barnabe: [['Le lapiaz de la Lune', 824, 1538, 7, 0, 0], ['Les bancs de Colle Martine', 1462, 276, 9, 90, 0], ['La petite carrière', 1290, 249, 7, 22.5, 0], ['Le ressaut du chemin', 1364, 467, 7, 157.5, 0], ['Le dévers de Paoulo', 2148, 574, 7, 135, 0], ['La mare de boue', 2182.5, 1447.7, 6, 300, 0, 5], ['La descente d’Areno', 2076, 68, 10, 301, 1], ['Le talus de l’Adrech', 516, 612, 7, 157.5, 0], ['La montée calcaire', 1389, 651, 12, 209, 0]],
    esterel: [['Le Rocher des Monges', 1813, 1927, 11, 67, 0], ['Le rocher de la Cadière', 1721, 1490, 7, 157.5, 0], ['Le pierrier rouge', 1658.7, 1248, 9, 139, 1], ['Le raccourci des lacets', 1135, 950, 14, 180, 1], ['La butte du col', 1595, 2146, 9, 112, 0], ['Les ressauts du pont', 615, 1041, 9, 135, 0], ['Le bourbier de Saint-Martin', 155.5, 743.4, 6, 194, 0, 5], ['La descente du Roc Rouge', 631, 153, 9, 247, 1], ['La crête de la Californie', 1710, 812, 7, 112, 1]],
    esteron: [['Le gué des Gravières', 2440, 1807, 12, 115, 0], ['Le grand gué', 2469, 2070, 15, 180, 0], ['Le gué rapide', 2006, 1233, 11, 180, 0], ['Le gué du pont', 1473, 357, 11, 180, 1], ['Le bourbier du lac', 2028.3, 1875.3, 6, 37, 0, 5], ['La butte des Iscles', 1761, 996, 11, 45, 0], ['La vieille terrasse', 1752, 843, 7, 22.5, 0], ['La digue de pierres', 2033, 1819, 7, 67.5, 0], ['Le ressaut de galets', 2471, 1865, 9, 45, 0]]
  };
  function possede(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function laMission(id) { for (var i = 0; i < MISSIONS.length; i++) if (MISSIONS[i].id === id) return MISSIONS[i]; return null; }
  function leParcours(id) { var m = laMission(id); return m && m.chrono ? m : null; }
  function leChapitre(id) { for (var i = 0; i < CHAPITRES.length; i++) if (CHAPITRES[i].id === id) return CHAPITRES[i]; return CHAPITRES[0]; }
  function leDepart(carte, id) { for (var i = 0, p, l = DEPARTS[carte]; i < l.length; i++) { if (l[i][0] === id) return l[i]; if (l[i][0] === CARTES[carte].depart) p = l[i]; } return p; }
  function nombre(v, a, b) { v = +v; return isFinite(v) ? Math.max(a, Math.min(b, v)) : a; }
  function centieme(v) { return Math.round(v * 100) / 100; }
  function objet(o) { return o && typeof o === 'object' ? o : {}; }
  function propre(t, n) { return String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n); }
  function estCouleur(c) { return COULEURS.some(function (x) { return x[0] === c; }); }

  /* remet d’aplomb ce qui vient du téléphone : rien d’inconnu, rien d’absurde */
  function assainit(p) {
    p = objet(p);
    var r = { v: 1, m: {}, chronos: {}, reglages: {}, libre: {}, couleurs: {}, chrono: null, tour: null, ouverts: {}, vus: {}, franchis: {}, fin: {}, sorties: Math.round(nombre(p.sorties, 0, 1e6)), km: centieme(nombre(p.km, 0, 1e6)) }, k, x, l;
    MISSIONS.forEach(function (m) {
      var x = objet(p.m)[m.id];
      if (!x || !Array.isArray(x.e)) return;
      r.m[m.id] = { e: [x.e[0] ? 1 : 0, x.e[0] && x.e[1] ? 1 : 0, x.e[0] && x.e[2] ? 1 : 0], s: Math.round(nombre(x.s, 0, 1e6)), t: centieme(nombre(x.t, 0, 7200)), n: Math.round(nombre(x.n, 0, 1e6)) };
      if (x.o && r.m[m.id].e[0]) r.m[m.id].o = 1;
    });
    PARCOURS.forEach(function (m) {
      var c = objet(p.chronos)[m.id], d = {};
      if (!c || typeof c !== 'object' || !(+c.t > 0) || m.permis.indexOf(c.v) === -1) return;
      m.permis.forEach(function (v) { var t = nombre(objet(c.d)[v], 0, 7200); if (t > 0) d[v] = centieme(t); });
      r.chronos[m.id] = { t: centieme(nombre(c.t, 0, 7200)), v: c.v, f: typeof c.f === 'string' && c.f.length <= FANTOME ? c.f : '', q: propre(c.q, 14), d: d };
      if (!d[c.v] || d[c.v] > r.chronos[m.id].t) d[c.v] = r.chronos[m.id].t;
    });
    r.reglages = reglagesSains(p.reglages);
    l = objet(p.libre);
    r.libre = { carte: possede(CARTES, l.carte) ? l.carte : LIBRE.carte, vehicule: possede(MACHINES, l.vehicule) ? l.vehicule : LIBRE.vehicule, depart: '', heure: LIBRE.heure, ciel: possede(CIELS, l.ciel) ? l.ciel : LIBRE.ciel };
    r.libre.depart = leDepart(r.libre.carte, l.depart)[0];
    HEURES.forEach(function (h) { if (Math.abs(h[0] - l.heure) < 1) r.libre.heure = h[0]; });
    for (k in MACHINES) r.couleurs[k] = estCouleur(objet(p.couleurs)[k]) ? p.couleurs[k] : MACHINES[k].couleur;
    x = objet(p.chrono);
    k = leParcours(x.parcours) || PARCOURS[0];
    r.chrono = { parcours: k.id, vehicule: k.permis.indexOf(x.vehicule) !== -1 ? x.vehicule : k.vehicule, fantome: x.fantome !== false };
    r.tour = tourSain(p.tour);
    CHAPITRES.forEach(function (c) { if (objet(p.ouverts)[c.id]) r.ouverts[c.id] = 1; });
    Object.keys(objet(p.vus)).slice(0, 40).forEach(function (k) { if (/^[a-z0-9-]{1,24}$/.test(k)) r.vus[k] = 1; });
    for (k in CARTES) if ([0, 1, 2].indexOf(objet(p.fin)[k]) !== -1) r.fin[k] = p.fin[k];                      // la haute finesse, terrain par terrain (js/sim/quad-finesse.js)
    for (k in CARTES) if (/^[01]{1,12}$/.test(objet(p.franchis)[k])) r.franchis[k] = p.franchis[k];             // les franchissements des sorties libres, dans l’ordre du jeu 3D : « 010… »
    return r;
  }
  function reglagesSains(q) {
    var r = {}, k, v;
    q = objet(q);
    for (k in REGLAGES) {
      v = q[k];
      if (PERMIS[k]) r[k] = PERMIS[k].indexOf(v) !== -1 ? v : REGLAGES[k];
      else if (BORNES[k]) r[k] = typeof v === 'number' && isFinite(v) ? centieme(nombre(v, BORNES[k][0], BORNES[k][1])) : REGLAGES[k];
      else r[k] = typeof v === 'boolean' ? v : REGLAGES[k];
    }
    return r;
  }

  /* SEANCE : le téléphone refuse d’écrire (plus de place, navigation privée). On retire d’abord les fantômes, les plus lourds ; sinon la progression
     vit en mémoire jusqu’à la prochaine écriture réussie, et le menu prévient (voir refus). */
  var SEANCE = '';
  function lisProgres() {
    var d = null;
    try { d = JSON.parse(SEANCE || root.localStorage.getItem(CLE) || 'null'); } catch (e) {}
    return assainit(d);
  }
  function ecrisProgres(p) {
    var t = JSON.stringify(p);
    try { root.localStorage.setItem(CLE, t); SEANCE = ''; return; } catch (e) {}
    try { root.localStorage.setItem(CLE, JSON.stringify(p, function (k, v) { return k === 'f' ? '' : v; })); SEANCE = ''; } catch (e) { SEANCE = t; }
  }

  function etoilesDe(p, id) { var x = p.m[id]; return x ? x.e[0] + x.e[1] + x.e[2] : 0; }
  function totalEtoiles(p) { return MISSIONS.reduce(function (s, m) { return s + etoilesDe(p, m.id); }, 0); }
  function etoilesDuChapitre(p, id) { return MISSIONS.reduce(function (s, m) { return s + (m.chapitre === id ? etoilesDe(p, m.id) : 0); }, 0); }

  /* Verrous doux : un chapitre s’ouvre avec les étoiles, ou dès qu’il reste moins de deux missions ouvertes à réussir (on n’est jamais coincé),
     ou parce que le joueur a choisi de l’ouvrir quand même. */
  function chapitresOuverts(p) {
    var t = totalEtoiles(p), aFaire = 0, o = {};
    CHAPITRES.forEach(function (c) {
      if (t < c.etoiles && aFaire >= 2 && !p.ouverts[c.id]) return;
      o[c.id] = true;
      if (t < c.etoiles && p.ouverts[c.id] && aFaire >= 2) return;                 /* ouvert à la main : il ne compte pas pour ouvrir le suivant */
      MISSIONS.forEach(function (m) { if (m.chapitre === c.id && !(p.m[m.id] && p.m[m.id].e[0])) aFaire++; });
    });
    return o;
  }
  /* la suite logique : la première mission jamais réussie d’un chapitre ouvert, sinon la première incomplète */
  function suggestion(p, sauf) {
    var o = chapitresOuverts(p), i, m;
    for (i = 0; i < MISSIONS.length; i++) { m = MISSIONS[i]; if (m.id !== sauf && o[m.chapitre] && !(p.m[m.id] && p.m[m.id].e[0])) return m; }
    for (i = 0; i < MISSIONS.length; i++) { m = MISSIONS[i]; if (m.id !== sauf && o[m.chapitre] && etoilesDe(p, m.id) < 3) return m; }
    return MISSIONS[0].id === sauf ? MISSIONS[1] : MISSIONS[0];
  }

  /* Le résultat tel que le jeu 3D le donne (docs/JEU-QUAD.md, § 8.1), plus « parcours », « vehicule » et « qui » posés par le menu → objet sûr, ou null */
  function resultat(a) {
    if (!a || typeof a !== 'object') return null;
    var m = a.mission ? laMission(String(a.mission)) : null, c = a.parcours ? leParcours(String(a.parcours)) : m && m.chrono ? m : null, e = Array.isArray(a.etoiles) ? a.etoiles : [], q = objet(a.stats);
    if (a.mission && !m || a.parcours && !c) return null;
    var fini = a.quitte !== true, ok = fini && a.reussi === true, v = possede(MACHINES, a.vehicule) ? a.vehicule : m ? m.vehicule : LIBRE.vehicule;
    return {
      mission: m ? m.id : null, parcours: c && c.permis.indexOf(v) !== -1 ? c.id : null, vehicule: v, qui: propre(a.qui, 14), quitte: !fini, reussi: ok, moniteur: ok && a.moniteur === true,
      etoiles: m && ok ? [1, e[1] ? 1 : 0, e[2] ? 1 : 0] : [0, 0, 0],
      temps: centieme(nombre(a.temps, 0, 7200)), penalites: centieme(nombre(a.penalites, 0, 7200)), distance: Math.round(nombre(a.distance, 0, 2e5)), cause: propre(a.cause, 160),
      stats: { vmax: Math.round(nombre(q.vmax, 0, 250)), air: centieme(nombre(q.air, 0, 600)), tonneaux: Math.round(nombre(q.tonneaux, 0, 999)), treuil: Math.round(nombre(q.treuil, 0, 999)), patine: Math.round(nombre(q.patine, 0, 7200)) },
      fantome: typeof a.fantome === 'string' && a.fantome.length <= FANTOME ? a.fantome : ''
    };
  }
  /* un essai de plus : étoiles cumulées, meilleurs temps, kilomètres. Rend { p, gagnees, record, avant (l’ancien meilleur temps) } */
  function fusionne(p, r) {
    var n = 0, record = false, avant = 0, x, i, c;
    p.sorties = nombre(p.sorties + 1, 0, 1e6);
    p.km = centieme(nombre(p.km + r.distance / 1000, 0, 1e6));
    if (r.mission) {
      x = p.m[r.mission] || (p.m[r.mission] = { e: [0, 0, 0], s: 0, t: 0, n: 0 });
      x.n++;
      for (i = 0; i < 3; i++) if (r.etoiles[i] && !x.e[i]) { x.e[i] = 1; n++; }
      if (r.reussi) {
        x.s++; if (r.moniteur) x.o = 1;
        if (r.temps && (!x.t || r.temps < x.t)) { avant = x.t; record = x.t > 0; x.t = r.temps; }
      }
    }
    if (r.parcours && r.reussi && r.temps) {
      c = p.chronos[r.parcours];
      if (!c) c = p.chronos[r.parcours] = { t: 0, v: r.vehicule, f: '', q: '', d: {} };
      if (!c.d[r.vehicule] || r.temps < c.d[r.vehicule]) c.d[r.vehicule] = r.temps;
      if (!c.t || r.temps < c.t) { avant = c.t; record = true; c.t = r.temps; c.v = r.vehicule; c.f = r.fantome; c.q = r.qui; }
      else if (!r.mission) record = false;
    }
    return { p: p, gagnees: n, record: record, avant: avant };
  }

  /* ---------- « Chacun son tour » : 2 à 6 prénoms, un parcours, un passage chacun ----------
     manche : { ordre:[indices des prénoms], res:[{ q (indice), t (s, 0 : pas arrivé), p (pénalités), s (1 : a passé son tour) }], f (fantôme du meilleur), n (numéro de la manche),
     c (son parcours), v (sa machine) } : on ne classe ensemble que des temps du même parcours, quoi que l’on choisisse ensuite dans le menu */
  function tourSain(t) {
    t = objet(t);
    var c = leParcours(t.parcours) || PARCOURS[0], r = { noms: nomsSains(t.noms), parcours: c.id, vehicule: c.permis.indexOf(t.vehicule) !== -1 ? t.vehicule : c.vehicule, manche: null }, m = t.manche, vus = {}, ok;
    if (!m || typeof m !== 'object' || !Array.isArray(m.ordre) || !Array.isArray(m.res) || r.noms.length < 2 || m.ordre.length !== r.noms.length || m.res.length > m.ordre.length) return r;
    ok = m.ordre.every(function (i) { if (i !== Math.floor(i) || i < 0 || i >= r.noms.length || vus[i]) return false; return (vus[i] = true); }) && m.res.every(function (x, i) { return x && x.q === m.ordre[i]; });
    if (!ok) return r;
    c = leParcours(m.c) || c;
    r.manche = { ordre: m.ordre.slice(), res: m.res.map(function (x) { var y = { q: x.q, t: centieme(nombre(x.t, 0, 7200)), p: centieme(nombre(x.p, 0, 7200)) }; if (x.s && !y.t) y.s = 1; return y; }), f: typeof m.f === 'string' && m.f.length <= FANTOME ? m.f : '', n: Math.round(nombre(m.n, 1, 999)),
      c: c.id, v: c.permis.indexOf(m.v) !== -1 ? m.v : c.permis.indexOf(r.vehicule) !== -1 ? r.vehicule : c.vehicule };
    return r;
  }
  function nomsSains(l) { // prénoms non vides, distincts, six au plus
    var o = [], vus = {};
    (Array.isArray(l) ? l : []).forEach(function (n) {
      n = typeof n === 'string' ? propre(n, 14) : '';
      var k = n.toLowerCase(), i = 2;
      if (!n || o.length >= 6) return;
      while (vus['_' + k]) { n = n.replace(/ \d$/, '').slice(0, 12) + ' ' + i++; k = n.toLowerCase(); }
      vus['_' + k] = 1;
      o.push(n);
    });
    return o;
  }
  /* le classement de la manche : les arrivés par temps, les autres ensuite ; deux temps égaux partagent leur place */
  function classement(m) {
    var l = m.res.map(function (x, i) { return { q: x.q, t: x.t, p: x.p, s: x.s, i: i, place: 0 }; });
    l.sort(function (a, b) { return (a.t ? 0 : 1) - (b.t ? 0 : 1) || a.t - b.t || a.i - b.i; });
    l.forEach(function (x, i) { x.place = i && x.t && l[i - 1].t === x.t ? l[i - 1].place : i + 1; });
    return l;
  }
  function suivant(m) { return m.res.length < m.ordre.length ? m.ordre[m.res.length] : -1; }
  function passage(m, t, p, f, s) { // un joueur vient de rouler, ou (s) de passer son tour
    var q = suivant(m), l;
    if (q < 0) return m;
    m.res.push({ q: q, t: centieme(nombre(t, 0, 7200)), p: centieme(nombre(p, 0, 7200)) });
    if (s) m.res[m.res.length - 1].s = 1;
    l = classement(m);
    if (t && l[0].i === m.res.length - 1) m.f = typeof f === 'string' && f.length <= FANTOME ? f : '';
    return m;
  }
  function nouvelleManche(noms, avant, c, v) { // la revanche : même parcours, même machine, et le dernier part en premier, il aura le plus à gagner
    return { ordre: avant ? classement(avant).map(function (x) { return x.q; }).reverse() : noms.map(function (n, i) { return i; }), res: [], f: '', n: avant ? avant.n + 1 : 1, c: avant ? avant.c : c, v: avant ? avant.v : v };
  }

  /* ================================================================
   * 3. Le module du registre
   * ================================================================ */
  var mod = {
    id: 'quad', nom: 'Crampons', icone: '🚙', min: 1, max: 1, ensemble: 6, hotseat: true, hotseatMax: 1, hidden: false, netOnly: false, noBadges: true,
    desc: 'Quads et buggys 4×4 sur le vrai relief de la Côte d’Azur\u00a0: franchissement, gués, boue et treuil, vingt-sept missions, sorties libres, et toute la famille sur le même terrain, chacun sur son téléphone.',
    regles:
      '<h4>Rouler en une minute</h4><p>Le téléphone est votre <strong>guidon</strong>\u00a0: penchez-le pour tourner. Sous le pouce droit, deux pédales\u00a0: les <strong>gaz</strong> et le <strong>frein</strong>. ' +
      'Plus le doigt est haut sur la pédale, plus vous appuyez. À l’arrêt, relâchez puis tenez le frein\u00a0: la machine recule.</p>' +
      '<p>Vous préférez l’écran\u00a0? Réglages, «\u00a0Au doigt\u00a0»\u00a0: le guidon passe sous votre pouce gauche.</p>' +
      '<h4>L’école du 4×4</h4><ul>' +
      '<li><strong>2RM ou 4RM\u00a0?</strong> Deux roues motrices sur la piste\u00a0: la direction est légère. Ça patine, ça monte, ça glisse\u00a0: passez en quatre, <em>avant</em> l’obstacle. Un toucher change de cran, un appui long ramène en deux. En conduite assistée, la machine y passe d’elle-même si vous l’oubliez\u00a0: le bouton s’entoure alors de pointillés, et le toucher garde ce qu’elle a choisi.</li>' +
      '<li><strong>La gamme courte (L)</strong> démultiplie\u00a0: plus de force, moins de vitesse. Pour les marches, les pierriers, et les descentes où le moteur retient la machine.</li>' +
      '<li><strong>Bloquer (BLOC)</strong> fait tourner ensemble les roues d’un même essieu. Une roue en l’air tourne dans le vide\u00a0? Bloquez, l’autre pousse. Débloquez ensuite\u00a0: la direction est lourde.</li>' +
      '<li><strong>Se pencher</strong>, toujours vers le haut de la pente. Le pilote le fait seul\u00a0; en réaliste, l’avant-arrière du téléphone peut le commander.</li>' +
      '<li><strong>Treuiller</strong>\u00a0: planté, n’insistez pas, vous creusez. Touchez «\u00a0Treuil\u00a0»\u00a0: le câble va à l’arbre. Tenez pour enrouler, touchez pour décrocher.</li>' +
      '<li><strong>Le plan des quatre roues</strong>, près de la vitesse\u00a0: hachures orange, la roue patine\u00a0; pointillé, elle est en l’air\u00a0; barre bleue, l’essieu est bloqué.</li></ul>' +
      '<h4>Les étoiles</h4><p>Trois objectifs par mission, une étoile pour chacun. Elles s’additionnent d’un essai à l’autre et ouvrent les chapitres suivants. Rater n’est pas grave\u00a0: on repart de la dernière porte. Le temps d’or est celui d’un bon pilote, deuxième étoile et toutes les portes comprises\u00a0: pour l’honneur, sans étoile de plus.</p>' +
      '<h4>À plusieurs</h4><p><strong>Rouler ensemble</strong>, jusqu’à six, chacun sur son téléphone\u00a0: l’un crée la sortie, les autres entrent avec son code. <strong>Chacun son tour</strong>, sur un seul\u00a0: un passage chacun, un classement, et le fantôme du meilleur roule avec vous.</p>' +
      '<h4>Clavier et manette</h4><p>Flèches ou ZQSD pour rouler, V pour les roues motrices, G pour la gamme, Espace pour le treuil ou pour pousser, R pour se remettre sur ses roues, ' +
      'A et E pour les rapports, C pour la vue, Échap pour la pause. Une manette de jeu convient aussi\u00a0: gâchettes pour les gaz et le frein, croix pour les roues motrices, X pour la gamme, A pour le treuil.</p>' +
      '<p><strong>Dans la vraie vie, on ne roule que sur les pistes autorisées, casqué, et jamais dans une rivière.</strong></p>',

    create: function (noms) {
      return { type: 'quad', players: (noms || ['Pilote']).slice(0, 1).map(function (n) { return { name: n }; }), phase: 'menu', n: 0, dernier: null, finished: false };
    },
    turnOf: function () { return 0; },
    over: function () { return false; },        // le menu ne finit jamais : on en sort par la maison
    aReprendre: function () { return false; },  // tout est déjà dans la progression du téléphone
    bilan: function (state) {
      var d = state && state.dernier;
      return d && !d.quitte && d.mission ? { id: d.id, issue: d.reussi ? 'gagne' : 'perdu' } : null;
    },
    scoreOf: function () { return totalEtoiles(lisProgres()); },
    gagnants: function (state) {
      var d = state && state.dernier;
      return !d || d.quitte || !d.mission ? undefined : d.reussi ? [0] : null;
    },
    summary: function (state) {
      return '<div class="final-line"><span>' + GG.esc((state && state.players && state.players[0] || {}).name || 'Pilote') + '</span><strong>' + totalEtoiles(lisProgres()) + ' étoiles sur ' + MISSIONS.length * 3 + '</strong></div>';
    },
    redact: function (state) { return GG.clone(state); },
    apply: function (state, player, action) {
      if (!action || typeof action !== 'object') return { ok: false, error: 'Action inconnue.' };
      if (action.type === 'vu') { state.dernier = null; return { ok: true }; }
      if (action.type !== 'fin') return { ok: false, error: 'Action inconnue.' };
      var r = resultat(action), f;
      if (!r) return { ok: false, error: 'Résultat illisible.' };
      f = fusionne(lisProgres(), r);
      ecrisProgres(f.p);
      state.n = (state.n | 0) + 1;
      r.id = Date.now().toString(36) + '-' + state.n;
      r.gagnees = f.gagnees; r.record = f.record; r.avant = f.avant;
      delete r.fantome;                           // déjà rangé avec le record ; inutile de le promener dans l’état de la partie
      state.dernier = r;
      return { ok: true };
    }
  };

  /* ================================================================
   * 4. Les dessins : cartes en papier découpé, horizons, machines
   * ================================================================ */
  /* Les cartes : 1 unité = 4 m, un carré de 640, nord en haut. Courbes de niveau, pistes, routes et rivière tirées du relief laser et de la BD TOPO de l’IGN
     (Licence Ouverte 2.0), puis simplifiées. « niveaux » va du plus bas au plus haut : chaque couche se pose sur la précédente et lui fait de l’ombre.
     Écrites serrées, un caractère par nombre : des tracés séparés par une espace, le premier point, puis les pas ; courbe() les relit. */
  var PLANS = {
    barnabe: {
      fond: '#5d6a51', teintes: ['#687659', '#758262', '#838d6b', '#929875', '#a3a480', '#b3b08c', '#c3bc9a', '#d1c8ab', '#ddd5bd', '#e8e2cf', '#f1ede0', '#f9f7f0'],
      niveaux: [
        'QQR!612!URjmSX!617!RR!-644!',
        'QQR!599!YU^adbVZRW!605!RR!-644!',
        '!118!!521!QdTSVJRM QQR!588!]W][Y^aZW[Va!594!RR!-644! !243!!598!SVNVGVNRVGWLUR !396!!407!V^O^LWRVUYUVYSWW_eSZLYORMOKTHYHbIUNYKOHSIZORPIBTKZFWMXKSO]OQPMH_ITHaIXNRPMRJXNMPDBKO>aK`IWMYFZMYRYLSTXNUR]H[LSLMHOTZNZHSOOTMMQNYNUFOLJRLWMPITGHDVPVWVPKJUGT=TOZSTD[LaPTNREVJYPSJTOeQTUPaUWWQUVXEZTUNQFMNTHZMXRS[PYUU]LWQYZ[VaQ^XWP[SUOWC[T^LcOYNXIYSYNg>ZDaQ`JWR',
        'QQR!355!UR^ISSMnSYPaN_MTR!167!UPU;VJWQg@_RlB^R]CRKUJZLWJSMZP_GYUaQVNZTYGXN[UWNURXVXNdQSSQ[Z`dY[RaLYQ[MfM^IXUWRYOZIXCa@TI_BYMXTYG_ISOQIUOYUVVRUAnP`TUZPZWKeWhR[WbY_[[YRTWMXRXMZN]J]SfYXYRYBZFTRVWWQUSLaSZPXCYRdYWQbTTYQTOTEYOXEdJVMUSDjHZPZNVArHYK_LVQU!210!RR!-122!MPRLNLSEZPR!-493! !485!!522!SXJeKTQNUJZF',
        '!636!!586!JXJUNVJc>aPXSZgRSJ`BUQTUUR]FVRRFNQ !576!!576!P[UVYLRNLQ !326!!401!RVYWWNRNLO !440!!389!PY[`UR[L[[ZR^Y^SUPPEHEJRONCSLNDS QQR!258!]Q]NUWS^XOZZUWVPTTQXBzT]Q[JcRfLjRYDdORR!74![RZO[E_NTKPG]D`QYKVRZMZSXUZR]LZTYLgU^IZRZLXSYKYPlY`PUXR]UW_XiQWQYLYRZOYKUJYMQJVLT=Q4UOeNVOPNHOQP_LUEXMgU^Pi_ZOaSbO`XZRVT]PWTY]`WTYQ`OWSUUT`KSX[]QWZSZZUWWUZPVDbFUSSWOYA`SWN^V`RYIfQXUSUOTRUVT[PUMQNTMYTW]SUVVRSMMJVORKTLZK]S^ISLUSOaSYOUUZQVOSFKEYVYZVU^QVOSFKLSQUT^WYOZJWPOSKMQLXNROUTVP^VWM[UXWTRT9`LYCRR]HcNgTSVOSKVRTWRUMYQZiRSKZKUSUYQXaRRGKTNNSBVPRXYXURVNWEPNMRRNVOVFRIUGUQVUVQWXUQUBWHOJUNQNVMRIUPZUWQXBPCbNULMMRNZRXIVQR!-455! !523!!601!VTSVF^VXQVOTMRPPRHVPTH !556!!549!S[OTMRPNSM !561!!532!WRTVRXNWKOPN !549!!522!VTRXPTNP',
        '!623!!326!RVWWWN]PRLAR !632!!309!SU]VRJIQ QQR!207!]NaCcN[KW_T_ZQXXSXWM[QULRMUOVYS^^UXZPWKTLYFWF_4!67!RnKhQkOcU^KYFWOUO^OVY`UUVNQHXJVE^TWOULiS[MWRUJ[JTK^J[]_VXQ[IXWZT]QYJ[XcLXXbX_MVZ]^oP`Od3T>OELFMRLVMQWBGLQOTO_NRLPMSN]RVNZPXFUPZU_Sla]U[Qg[`RXTZQ`L_RaNbUrQYN]QaTaRWPfScM^V[ZYRaKR!-288!',
        'QQR!186!TRZIUE]AXLQMTOWR[N[T_L]Wa`Y`[Raa]SiG`WTVRoO`MUG_O`>^ERAVIXK[EtJyS^KgRWW^XRWO[STD]NRIaBWPXTY]kY]QaIXTUMQMWOTNOGRLXM_Tf;THXIWQVTUOSFONROTM]KeQ]KWR[UZPf_h[[]uciVeX_RgJoQ`TgNcL|PcOjIaUYUWX[RR!-269!',
        '!98!!265!MUMYPYRc[cYYUR]HZPQLXPULSFNK8G QQR!99!xDYR[UZHVQY_`aZVW^miYUWRgBZPYVaof^Z`TYXYo^sW^Q[NiQ]gYZ^VddfZjV_XZRaKoToQ!47!CpQpH{UR!-243!',
        'QQR!51!WS^_[XZT^K[PbHVX[Waf]Vlk]UZR`L[R_^]cWXq`X[[YXT_Qf_fY_RqITUReW]YZ]V_`e[uYdO`RZUpQqInDfSsN|SR!-127!<ROPSLXKeDR!-71!!-147!RL_PcRxOT>SDKSEN!-48!',
        '!507!vZf[]!46!daTcLbIZEV<`>CJDNQP!-91!RO[Id !77!QajZYYRVs^aa]eZZR[NWRcd^fWW`RvdhWpf]Rx?W`WZTiZZXS[_aSicuR`VcSlK!43!>jT!50!PcTR!-97!4S!-54!_:HJIFIBI1H3NPOS!-54!P<',
        '!405!!131!XiX^]]Yc^b]VbU^Z[RcMuA[JbWdT!62!NR!-60!.U9Y?[LSKO!-46!28E;LATAcIX !528!uRWVWdVsa]RZHNDVMFLKLAKDQDY !137!QTZOeVWXRWTS_U[WZXTXMWH]RTUP]T]Y^YX]gZUbTe]kZ[RgV^QfT^HyAEHQOWOaRVPc:X=R!-47!',
        '!643!!157!CQ>UHVOUQUTTlRiN !499!!143!RYJ[RTWZ`aXSWOWIRJIG !223!!59!V[Z]]VbOVWe[`SbNhQ]HYP]GhM[NWMWDP7OF!-151!RT_>y'
      ],
      pistes: 'RdsHlK !214!!186!Os !211!!219!PZHm6!55!SgO_HkJ_0hT]5!56!HhLiKdG!54!N}UbUX R!125!Z_^VdQ^Y !351!!424!YjObNWQWUjWTeQeS !286!!570!JYJTM]Ga^U]]XS]]W` !479!RW`UkWcZa`[y^e[XTyJaH`L !369!!296!EUMUOXPcX_]bSZP[ !361!!368!TjObId !351!!424!;mFVH]JVMYH[HVI]D^FYI[ !163!!626!OYSY !640!!559!GG1+ !596!!509!KTKRIaLeL^KdTf>kPdN[ !632!!278!B^<PJVKOCRLUKM:L !578!!77!!-62!GWY]Z !269!!539!PCS3 !507!!471!XLXPULWOSE !485!!370!PWJXPXTT !213!!192!PQF;BIF<MJNPNSE[GdJU<OFTDLJTGLFSM]O`>lMeDh !391!!53!NVFTA^K]E_MjXVYQWOVHXQgZWVY^UYWRXVdV]RVPUS[^YiVUX]cW !165!!207!RJT?PFGDOQORKXHUOQQN !521!!459!RUOYUXSYVZa`SVJ_DXI_E_ k!189!^ZYP][[UTTRZVXc`YS`PeT]LXRVTS^VW_Lt/ !508!!350!ZRbXZPYZ`X]GYS]VZP`KUKWNWQ^T[O !640!!320!GNLL a!210!D[ !522!!83!bZX[eYdRiKUPSO !338!!60!@Q<]NXSVUUye !619!!287!S^WXO]GdPc !516!!329!NP>QLPPITNXPQMNQ !623!!300!P[EjQh !372!!569!MMSETGJKTK !449!!151!Y@UOeQUU !508!!399!VKSEVDVO !624!!258!JTQUdb !366!!524!SNXMXITJTP !263!!273!YLUMPA !484!!495!MWMYEL !297!!257!HXMc !108!!178!c> !449!!328!YQYJVR !47!!148!XU_S_aZS[PXS[`aWb]bV^ZqUsf_UZX`WiXndh[_Va^dZ^Sj_YP_VZRXSZYSWFVPU !286!!570!bDbQcM]HYNWL[OaGXKWIWOXR_W]RZOWI[NYWUYWVYM[O]SXNVMZNYCSJYN_DMRQOXLVR !510!!75!PXNT!-53!RHTHWDhIXKZHTCNJSBX7b9RENCPCOPSSUi_be][ZShNVS:_ET!-45!LDTFPDSUN^SPLSPcSKFTP^PSPB@DGIPNO=!-50!SGb>VIYGV; !123!!640!UPeRZNWM`I^ATJVLSIZDWFc<^KVSX_bPbTWcZ[TWVS',
      routes: '!449!!325!S[UXVV[UgkX`a_pved[oWZlj[T[OUMTDbH]C !520!!287!LeUgLgFcE^',
      eau: ''
    },
    esterel: {
      fond: '#41503a', teintes: ['#4d5a3f', '#5d6545', '#726c49', '#8a704c', '#a2714b', '#b4704a', '#c37551', '#cf8260', '#d99474', '#e2a98c', '#ebc0a8'],
      niveaux: [
        'QQR!644!!644!RR!-356!;SbCHHeMR!-259!!-115!RPVKS9QLPQPIRQTPP!-392!RQ]UUQTKPJIRN',
        '!92!QSWWSVXR]N^TYJWPXSWcddRaaZUSXXVQTFQDIDQOUT_GfSa]]aOJ[LU_q[VRhdWOWTYPjPQNJIOUKOKGJHPQINLLROVSVOTOQONPBJIGK;PJWSKUM]NXRUNR9VEJ@ORQ]OVNQLHL^:WR]IPR!515!!644!RR!-83!BXKQdFXQR!-250!MTJ_NiDA>M@YJZ9`o.^IiJ[HQPGN<SPPkHkAgIR!-57!HOWJWQR!-106!BL^FWQR47K8OIOQPGRG`KVNQPLLQHW>XF_MNOFKOBaU^P`IKMPB[BXM]KMJR3WNUR`LJ<WAS@WIWBS=]dDbNoEoLjA]RuIfEg>WQTM !66!Q!-67!RR!97!ZOWSYO!43!+b4FB',
        '!623!qEIIN<PC]>XLL?WNWKdKNDPIcG]LRPHLM?YOUMlNQAB?UMXR`VcQ^HD=>CRBULWW_UbRZNZPPQJJD;ECXG]@jLbS^XaT}XhZ^`ZcV]WcUW]fgV`IH3B2PE]OKSGAHMRD[NWR]NRM6XFQLVHOHMKODKIVDLIQIVMRNIHUJOMHMFST[IYTZMY`VUWEbQVUV^W_OVUT]NZQZUXIYQV[]ZUUZNWIUQ]I]NeY^HjW[MVCoRsLbGXQPYBIIZPTMKBRJUMQLWILFSMODIMT?JLOHTKQMMMIPHMQKTDONMRGYIHFSNGLQIb:XJJTEQLKRR!421!!644!RR!-64!MUL_LMOIKOHTK]HECKKKMQGZCbKUZCOH]LUIgJTOPJVP_QTX`]iS[LaOR!-67!LPQJSOXQR!-97!NSC_AYQOXBRFKHFR3aGYLZARGWMX@Rf5fFb>k;MLKQ5EBPNPeJ!49!QaLkAXRZLRELIQKUJELOMXFe<QGVBH>M;OO?JVFYP`C !113!!52!XW`TZ[cWXXXSVXRYV[_dcQeH]QZIUD]QmDZQ_L}D[NbDkRWNXTVNbNdFTI2RPVHXMYITBRLPYA!-46!RJ`GGGWLYGYNQHFCRMUJ^GKIUOQQMTFBRQVOQRO!-75!RT]QeYX !55!Q!-56!RR!73!`SWP[GkCYBYLPKLL',
        '!521!!621!W^P^!119!RR5JPLSJLLTMW4>NSJ[DQFUJXMY !578!{IRAYH^OPKDKQP_HdNRIMLTE]CbOXIUMPMHGjMVOQMGADNSPZVhReO[FMFSK<ADHQP^UiUXD_BdLONHP:MHHLLRKWI^GfQ^[jRrXiWX^WWR`LXW[T`Q^pdtPeUXcccYIYKSJ]LjNGQ7HNLTHpTbOYRZUZLbKZPQSDJIBTAWVKeFWJT@NF?KIRCYNKZKNKTNcUcNYSWOUMQJWLTIFKHQDWFZEWMWDOKNJRG_FQPTRYW[DZLZK`NeRd]ccdZTP^LVNMLPOUHSJXEILRAfTW]`;TI_=fSFXGU<YKSDLNXDHDWK[PTMGWHOKRKUKFLOUP^UbO^DbPWORJLGS5B@RFKFQINNCLIIHQINESEPHULNMRR!372!!478!RSL[KaQZMPJ@LFH;NMNYQaLZRXI^YWR`GRN?IQNWN[P^DfK_@gNfKd_[QYFSK[JPKIJTIPDjBRCOQF79WEYOQQD^:SLOOHT>^CfHMMR:^1UJUNQSHVIaCTGfD`Mg<YEKMFN/N:JBQNOcHpFkLvPbY]RWN^Pg?KHRJA;YGaIZASCH=RLNGALMJOBUD !45!eMOMREWJ_R[TTZRbKWL !132!YTWWTXRT]N[RY[^dZebXdZY]R`NVLRDVO_PdKZRqCiO_KVLLM=XDP>[@PJLMRHYJTIMITHQKJJOLJMO8LKMMR',
        '!567!!629!_a!64!RRHHO:T=GLRIY !287!!398!LODYOWVUZQ]L Q!288!R!102!aP`Yu[iGZEVDT>>07@;MKRKVLN !598!!103!MNITHPJFJNE[GFOQH`MRKOLJNPD`JbD`DSAcMRJMOVScGaKSHHKREXGLF[>iIUEMJKJDM?OSIbRVYiRkWfVVeQeXeSXZZdVc_oVfWZ]ZgT]VJaJZ@^L[PbXcEUNaSVPSLOLV?hLaQmVXGVJZN=IISGNENOKREW?JRFOHCFYDSGB3NPFWETKXK_Pe_ap]R_M`X[OYE^J^<CGWFQPU`iOeMSMMNSELGPH[OaEUD^LRNWITF[PFCNQPeFZP]ERIY>OJQ9TIGIFNEHKTRBGNBCINR!241!!435!RRI^ReKUJFOGSCG9O@ZNN_Fx<YC`PdHWJfM[Ft7]NiOdIdMXDS@^BRCOOLR=]LRLJLBNQEYJRMJMPIZ;[<T=WIPQJU8f;X@t?c@0P!-50!E>ILI`IoEaNfGhO^TYO`SYV]OZTWYZM^TYPVLJNK@SKKPHFZ?cH[EQ: !204!!57!YYYLPO',
        'Q!421!R!142!ZR_Nh<dIZ8I1GL1LQLYBKK !206!!398!L[UY[VXRUMRHJL !591!!437!LNCNHGMOIRGNDRA^<T?XARHGOGT8QHPQ7gJ]VqIURWNWQeOTFOHVH]M[RibdQTJUCT9cOVERMAULRIGBLNMS?HJR:aGe8HOSQgVcPXHUKPHXEIKOI`AU>`NXKTH^HYL]HPJ1AQ?MR!70!!356!RRLLJUHFGXHhAiMdJYL[>fOXI]PiGhBZGcGdLePjHVM Q!305!R!67!WRXVXPYZ[QeY]Of6RIC:KKCIGPCT !381!!269!P``|YXwX[YVZWQ[FTIaEROEL*F?I?C !594!!114!MOMWMS<LIVLMMQDWIQGUNUGUIXMSLYKSLOLUHeLOLTN^NTOZFWJRJN7T7lGU<OOURWXX!47!`][VZ`]UQZEgS^P!51!A`HnTVOXS`O[WVPXTVPXSZMRNMFHKQKTMYNWJRG[NYRZLUH',
        '!44!!483!4JCRR!72!eJo9VHRK !565!!447!ECFOFRBY;T@YBUDRCIFhHWGb@PITPUR[VZd`XaQWG]KQ<W6d;[GRHNLJX<N?AIEQGYKbMWKTANYiI_:WFXMQJKORIWCUFXIYHaD`QYKZKOLTKQFSGFS?PJLOAQR!53!!329!RP@GDRIaBt9fQ_NXLUGXH^M[Q!49!;`IXHfB^PVU[J[QaM Q!327!Rr`Sj_XSVWWRVO^>KCTMIK7MER !560!!139!POLS@N;UEXHQLYJQJYKTJ^DWMZD^AW.SLXOYXX_WfOdX]RtHmC`QdUnLY@b<',
        'T!607!ORRkTQUIRF !307!!632!KIH:8CEGSCZ<NNLQJYPYG_O[H[?Z9XCYOREJ>XIX<oPYMZ!226!R v!498!.LRy`Me@ !502!!457!KO5Z<UHYJ[HVF_QVYXbRdJiK[LWSZLUI[N !51!!337!PPISIUFSOUTV_X^_YLUIOJ !483!!178!qSUM=PLS',
        '!291!!639!C9?CDK@Q!-47!`@YLRBKHULVFbJd!189!R',
        '!273!!640!EA:E=S3Y>YCQBLHYN]SZ!153!R',
        '!252!!641!ADEQ1[+WQU!103!R'
      ],
      pistes: '{!640!YPdTYOUNXORJ^G[FYK]LmKVSXXVR`LoKXNXKVEaIa>WP^SZWUVRZJiT_b^]VbT^OjEgDnE_IZFJIJ?]LaBXOZ:H:JDQKVJdA`AVGQILLKN4LLOD1N@LHGJMIJLKP?SCN?UNPLFO6PO !341!!311!NLFH?E;HMR !92!!147!^WSYUZ]cYZWTSZW[aYQWTZRgTd[qW!48!X[OUHkQ!47!W[if^XSYOTIPNVHULXAOOTOVV[`aY[ViQULRLV;OKcKWKSA`H`JaI^SXO[<UGX !396!!534!VZPZNWHX=X9lKaSUcZQ][YVX !380!!640!UHaNMLQO^InR`ZhN]TSYK^MUDW !455!!640!`OaHXPaS]M !513!!621!`KaCcGZRUIUPbTa_UQYG]QUUW[UTTQVEVL !481!!640!SNXO]Q`JTN !513!!620!_J]@^HXAYIWOXR]UbZdPbVVM !234!!134!HeOf[rUeZf]a__bYXYSUBUDlCTLZHRHOEZNOOM !194!!317!NJRMZ=QKYCPHP?K=J5RFLFQ?SD !640!!369!-jB_MPMDPHPPJcE[HSIM/b=VCYDSNPMLNIS) !325!!640!MBHINAQJTN !539!!197!6YATEVIZLV(d.WL[Q_NU !74!RU^[XSX<!45!QYVd_iQmWb !239!!313!R^YTSXWVSUR]LiUnU_H^HYMcEiT_F_M[ORNKMORMPPHLKS !181!{`b_UZQ !513!!620!Z_OZ !513!!621!WS[XU_ !587!!640!OJXOXTa[ !83!!158!QXNXJPKUGSITOXPZLYN]ShPVORMF e!218!LFIW R!606!VRUTTbUY^YTU !195!!318!JXNXIcU]LVL[ !217!!149!Z:]I !619!!174!QVRU^VXV !601!!45!J[QZ m!231!RUOVST]T^OUW !390!!243!SZUV^ZYU !191!!203!JOHUBPKLO[SXMTKQ !625!!162!QOYFQJPSPYOWP@ !89!!132!RJWJUGRH !251!!110!QYCcMaR_YeZ^^|TQQDS<[!43!WYZWLKPLR!-45! !148!]i`]dQWXZZX[U',
      routes: '!524!R!-45!U@bDcA_7[/ZA^3XAZKWAS!-43!i !235!!116!0]7RCLJQIYCXDa>T !582!!83!KNL=ONORPVUXWlW[ZVSUMR@IDXFSGYCQPUcUbR`[bT]UUVPZTTVQUJ !179!!125!N5RDCDCHJFPLZ?OOFPMB !638!!135!R[@kQXYRaG !640!qB[BcNXTU^T^WUc[[ !608!!64!TWYTUWSlWfQTOQ !610!lBNGSGVB^USfLYSUTSZHaRgXZbRWUclTcLL !640!!239!LV7]PQkDWMX@PNJKWJRK',
      eau: ''
    },
    esteron: {
      fond: '#d9d2bd', teintes: ['#5b7048', '#55704b', '#5f7a52', '#6b855a', '#799064', '#889b70', '#98a67d', '#a9b18c', '#bbbd9d', '#cdcaaf', '#dedac4'],
      niveaux: [
        'QQR!644!!486!RRKVLQGLHQKH:HN[LRKMLJPKH[RUOSIONYMWHSFYBg5_FUJSCGELQLULRKOPOUPMJOD^fiU_ZXjcP]YYOOJZQ][SQC/!-136!!-188!=1uwVRXZ`ZtxZU^l!47!!55!SGVFWIWSOwJRdlf0Y?zYR!-334! !589!!310!ZVRVKgJ`RIMKQJYC',
        '!296!QO[_]WQaZWRWMc_`RUTQ_TZXW]m^ZQ[Z_[fimeRR^d`]d[]eyaa^bTXVVeQcLVJk;h!-51![FSJ];WNR!-152! QQR!644!!468!RRNLOOMWIPBANIGSKHN[DC9_IRLZNb:Z;[Am9XGNPAW=GMJSEOSM[EPKMQNMRLNNRIWBSg?XHNHELQO[KYHK@RMUKZ!-46!Q9PJLN7SGMGQJOUCBDM?Q!-45!OMRLMLREVKRJMHGSLHHRQNJLINH@>PKGGPJVGI?ROUOO',
        '!346!QP^XZYT]NWZ[XSVNZWZQYZVS_`^fyVVU[UW`YaSSY[bvzTZ^bR^fXX]VTZQiC_D[@`+ZIVHZ3_MR!-120! QQR!644!!441!RQJG@>BNCEDS>JIRO^Ie3l@b/[CKSKL>SFOBRHI,Gc<gCOIDHMRQOYJaIV=OHJIRHUL`PWNW9MJGMCXHM4NNOTEK@IINFR?W?RAH:S=JMRMFPNKSNNOHSHKESDICVJEJNFRBWNNN>',
        '!384!QWb^]WZD_QVUTWPXUSc_ZT^^_SZ[^WaVT^MXRdkgh!69!u[QW=_9[LWIQHX=fGRDNHK(YKM>SG QQR!644!!407!RPCA@K?@GB9i6c3d?iDTIOONRIV8SHFDGOIJNHSCXISZ>^@bH[PUN;3^H`PWMTIB?AIBBNJU=EIWDMKP@JDPGU7YBRLE3VH>ABSAI5WGFOIMOJQIWGPJGOCLLPJ',
        '!404!QTV`Vad[UVZkkKePaWZf^Zkon{eXSc=VG[MTJWNPFSFaDICW;G;SNaGTIOI QQR!644!!373!RVJQJIJEOJMSILMQJGIQHGKW?l;k+RNAIMECUKOKEKRIWIPAS@KYLiKbFQFVH[NVCKAHEXR^MWKYNUINH00OIQDIGUDOGRCK=V+]EKAIL>TIFJQKL,DEA=QB?RGJIK@',
        '!443!QSUaU`Z[a_^V[SbH_PZW[`ZRbW]]Y`daUaXXQ]KTKZLYGTEKLXEKBZ=RJKBGLRKXLaQVKRL !54!QRVaoOXLS!-60!GR!616!!333!RSFIHSHA<@@Z?SGVFaB[PTNEROPNHSFPJLKLTQ`OVGQCZKQCEKRPPX0a?gEUG]AUGLGTLQMDE^OZMZIUJNH53LDHHVGRB[@NARBVJRM>TIMF598FLEC;JDCFJRFA1RO',
        '!246!!194!KPDVNUPXWYZR_I !151!!103!OocgZU_PUAKJF:OQ !564!!97!ITMXGXSWYVY[[OWIQHTL Q!49!R!92!WU_bX^qyX_U`Q`H[9_8VR!372!!307!RTINJ4<G9RMXHVEPF>K>VEJNLKXNRTIPCU?a6TCWJTH`AbFVIQJJLQDHI@OELBO3FEHAK6??ARMWMjTl^tr[U^QXU]RWX^WXRYO^FUKQLDEA79;L:SHA:LQIKJP=?EL4<DDE7GF@J !494!QSU]ZVZ]]ZqZa`XVR[Md8JIFN@CP>',
        'Q!309!R!334!!273!RKBBCOCFDGYNPITIJOHISJOJXNRPOP0VJ`GGARF[MaBTENKRM]1RG^8RNKNHUCE.EGL/71A!-43!Q Q!70!RXXWOdW[rxZ`eb^febbTbfaUh[bdVRTJKJL;99>INNMDHIAG15D6QIKM',
        'j!323!JXGhMTR!291!!228!RTLOPDRLUHPLITMPM<OC[ETVGSAIHK?QHG9[;TA[GJ6ZJ^RRH[EPMELNMYDSJMMOH>E=?7BAKIQ',
        '|!342!HXL`Q]NYKVDUR!258!!111!RREXDTFLFQBE8N2KFR.NHDIQKE=RIUHiAbKSLHFBJNLAL',
        'k!522!IXEeOSR!96!!82!RY?TFD2MMRBNMINOKEQMOQNXIQPHN'
      ],
      pistes: '!612!!640!D!-101!J.L>I<G=E@RN !215!!328!SUXSfPZTdRdUZOcJ !89!iVZM[RV !560!!434!FVHLKRJUBgJ`AhOZTiKeP_YcSW R!288![FrHdG R!527!WFmD^H }!491!VIYKPB !446!v[X]fRWIeRZWa_`SW !468!!113!TP_SICPJX?XL !69!!505!9F !418!!640!OMSOVTWX !586!!337!JdIXKOFCQN !406!b`eL^R`YZ !517!h_RXX]W[`QZ !371!!440!^adUXUSU !404!!489!h>WF !377!!90!JFABSP !401!!323!SMONOHPCPM !214!!239!LHUMXSbZ !407!aHMNMQN !393!!540![UWWZTXY !423!!170!ID_Y !345!!195!LD^XVQ !550!!94!NVHVHY !442!!444!VRWP^E !562!!247!HRPQSP]P !249!!533!IQPPTMXQ !453!!454!RIWJQO !359!!250!UC !511!!640!O8OMHINML1LFRJ[;SJPFUKq(]NbT !602!!640!E+M=QCG!-55!?)H8GG !213!!194!TL^O]IRMLHSOTQYVWQ^GZFQNBIEDSMYKOO !437!!236!NURTu!47![`dhmz a!551!XHQPKTF] R!592!eXZRVV !78!!223!WZXU !346!!607!SJMNRILKUS][YTNMKEPFXXQIZZ !460!!50!U_?gNS !144!!564!]_UcTSY:Q@SH !621!!75!UGWaTQTIY] !177!!478!OUKQPSRZN]UY_aKY R!486!hVZO !437!Th]SZXYIO !527!!401!SV]XYXSWRZUZ !362!!435!fgWTWP !285!!640!LFIK !389!!455!WQSPHQLH !446!!258!LUMPPNRE u!489!LPOLNISJ !416!!580!YYUZZW !72!!249!]? !586!!589!^MZW !563!!502![_ !372!!315!TQQLWRSPQKML?CLIOL !88!!44!_lTYVZRY_eWSYJYQ[R[]W]ZU]PUUWZR[TXYYRUGNMR !248!!500!UVSZHMFTJZL[KWP[',
      routes: '!60!!250!OXhikbtpsgcX`^`S[YQYGhNWQZK`Q^K]QaTZPWK[HPKSJaNdL`O^U[Qe[iSpURcJcZYRT^ZUWXXT^Oj^ !343!!112![M[Xatam!146!!196!T[Ng !248!R]Y`U[e[^^XZTZZ]UZfO[RYWcXX !640!!122!LWEsEcGsK^;iJTEPNLUMhLeJY-XA_CU3UM_JTNQLKAO=G=TLYNUMP@ !209!!322!CK=L224BIOGRAICS !59!!250!:WHX<QOT !640!!178!?rLcNfR]OY4m2] !545!!297!KUMQLOHFIKJ@GAE-KHA?LOMICQBA<*PHILPS !572!!371!UQTZs!54!`Y[Q[N !620!!640!D!-105!F!-47!:!-61!I@?BPBON !124!!600!LIOBD6L5IAQ7MGKMIP2YFS>J !542!!399!T]cgakbw^!44!a!107! !566!RKZR_gdV^QWDfP^MWMTBHIGF!-45!LKJA !416!!580!SO`HUJWYSKXV`SRULWUUkLUfW_caTm !376!!379![GQOIMHQGNQTWYPU9>PTV_RXLRMGNPHlIKKFOUMOQ]IDNNOR !352!!405!l[ieeUdRWVVYDl8cDb6|H[ !377!!342!SP^LU8NGIHJ=HCMSBcQPUF R!231!aSUX`NR_iW !548!!228!XBPL!-49!.90MC;LG2 !287!!504![XY]I]E{NVQOW6RANMRNUQWX !640!!196!CrE!51!L[ !160!!454!DGNRU_P`TaK!53!Wg !349!!554!X^WVU[]XXZXd]cPb !572!!367!d>d!-45!VK !545!!84![UXRTPPHWCFXKRON]NRM !391!!578!IKWEQMEJd6 !313!!547!RN`=i=[A !437!!583!TSPWSU[RWONHHNbF !509!!279!QXUYu!43!VU !98!!258!mQILHOBD !402!!196!=0KDQK !343!!113!PUOfTpVb^]Qdo^lSVWUaLvNZRWLeSbNXN`ITMVUX]ZU_;aJ]H[ !273!!382!SDOHMK5B>QPKMM^SYMYDR?F0FBILNLQJTN^VWOROOAOKIJM? R!159!a`kx]kPg !332!!640!TIIFUH=!-43!X>bEh:_Ha>rBRUH^HdJl !290!!640!MDFGLIMEP@XIWBMG?KAVDJX[U`PUMV !431!RYbYYS`LM=K?BNK !404!!640!RBI@Q;JCXHTIQIWZ[U !551!!114!WV]PUBPMFOPOOXDTMOHF',
      eau: '!534!!449!MWKTOTOZFcL^PUNZTTYRUTPXJVQXIeSZWZVh]STUT[HTRTZZVXTXReUX!81!RPPPRVKQQQTOQSOTRRLNLMCOOP<NASEOLOAH9OBLJLNUPSPLDPP !525!!380!PaWRRD !589!!316!ORMaSTVOVG !571!!299!LWTUSR !254!RZVZVecX]mg]XbdX[WVW]SZWZSYYcdrZXT]s{]_^ev!44!VZ!47!!62!YaZ]TWY[`oTTau]yXqWuU_X!54!]ROORMX@UXR!-182!MTFTOUPSLIKK7!-48!(!-56!B>FFH<LMPMLNLHD@>@DAG?E6E<C2LNLHDFLJMQCB<@KKILLF !635!!596!RUOURTNTRPVK !610!!520!]`RiPZPQQDM>QL'
    }
  };

  var TOUT = {};                                                /* les dessins lourds, tracés une fois */
  /* d’un polygone à une courbe : on passe par le milieu de chaque côté, les sommets deviennent des points de contrôle */
  function courbe(d, ferme) {
    var s = '';
    d.split(' ').forEach(function (m) {                         /* un caractère par nombre, de −42 à 42 ; au-delà, « !−644! » */
      if (!m) return;
      var n = m.match(/!-?\d+!|./g).map(function (c) { var q = c.charCodeAt(0); return q === 33 ? parseInt(c.slice(1), 10) : q - (q > 92 ? 83 : 82); }), x = n[0], y = n[1], P = [[x, y]], i, k, a, b;
      for (i = 2; i < n.length; i += 2) { x += n[i]; y += n[i + 1]; P.push([x, y]); }
      k = P.length;
      if (!ferme) {
        s += 'M' + P[0].join(' ');
        for (i = 1; i < k - 1; i++) { a = P[i]; b = P[i + 1]; s += 'Q' + a[0] + ' ' + a[1] + ' ' + (a[0] + b[0]) / 2 + ' ' + (a[1] + b[1]) / 2; }
        s += 'L' + P[k - 1].join(' ');
        return;
      }
      a = P[k - 1]; b = P[0]; s += 'M' + (a[0] + b[0]) / 2 + ' ' + (a[1] + b[1]) / 2;
      for (i = 0; i < k; i++) {
        a = P[i]; b = P[(i + 1) % k];
        s += (a[0] <= 0 || a[1] <= 0 || a[0] >= 640 || a[1] >= 640 ? 'L' + a[0] + ' ' + a[1] + 'L' : 'Q' + a[0] + ' ' + a[1] + ' ') + (a[0] + b[0]) / 2 + ' ' + (a[1] + b[1]) / 2;   /* le bord du carré reste droit */
      }
      s += 'z';
    });
    return s;
  }
  function plan(id) {
    if (TOUT[id]) return TOUT[id];
    var c = PLANS[id], s = '<path d="M-9 -9h660v660h-660z" fill="' + c.fond + '"/>', p = courbe(c.pistes);
    c.niveaux.forEach(function (n, i) {
      var d = courbe(n, true);
      s += '<g class="qd-n" style="--n:' + i + '"><path d="' + d + '" transform="translate(2.4 3.4)" fill="#1c1a12" fill-opacity=".3" fill-rule="evenodd"/><path d="' + d + '" fill="' + c.teintes[i] + '" fill-rule="evenodd" stroke="#fff" stroke-opacity=".28"/></g>';
    });
    if (c.eau) s += '<path d="' + courbe(c.eau, true) + '" fill="#4f97b5"/>';
    s += '<g fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="' + courbe(c.routes) + '" stroke="#fff" stroke-opacity=".55" stroke-width="2.4"/><path d="' + p + '" stroke="#3a2415" stroke-opacity=".55" stroke-width="5"/><path d="' + p + '" stroke="#fff3d6" stroke-width="2.2"/></g>';
    return (TOUT[id] = s);
  }

  var NOIR = '#211f1b', PLASTIQUE = '#2d2a25';

  function plein(d, f, x) { return '<path d="' + d + '" fill="' + f + '"' + (x ? ' ' + x : '') + '/>'; }
  function trait(d, c, w, x) { return '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"' + (x ? ' ' + x : '') + '/>'; }
  function rond(x, y, r, f, z) { return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + f + '"' + (z ? ' ' + z : '') + '/>'; }
  /* tube : un trait sombre et son reflet */
  function tube(d, w, c) { return trait(d, c || '#2a2722', w) + trait(d, '#fff', w * 0.26, 'opacity=".28" transform="translate(0 ' + (w * 0.2).toFixed(1) + ')"'); }
  /* ressort d'amortisseur, d'un point à l'autre */
  function ressort(x0, y0, x1, y1, l, c) {
    var n = 6, dx = (x1 - x0), dy = (y1 - y0), L = Math.sqrt(dx * dx + dy * dy), ux = dx / L, uy = dy / L, s = '', i, k, a = 0.14, b = 0.80;
    for (i = 0; i <= n * 2; i++) {
      k = a + (b - a) * i / (n * 2);
      s += (i ? 'L' : 'M') + (x0 + dx * k - uy * l * (i % 2 ? 1 : -1)).toFixed(1) + ' ' + (y0 + dy * k + ux * l * (i % 2 ? 1 : -1)).toFixed(1);
    }
    return trait('M' + x0 + ' ' + y0 + 'L' + x1 + ' ' + y1, '#17150f', l * 1.05) + trait('M' + x0 + ' ' + y0 + 'L' + (x0 + dx * 0.45) + ' ' + (y0 + dy * 0.45), '#77726a', l * 0.7) + trait(s, '#120f0b', 3.4) + trait(s, c, 2.1);
  }
  /* la roue, centrée en 0,0 : pneu à crampons, flanc, jante */
  function roue(r, j, genre) {
    var p = 2 * Math.PI * (r - 2.2), n = Math.round(p / 9), pas = p / n, s = '', i, a;
    s += rond(0, 0, r - 2.6, '#1c1a17');
    s += '<circle r="' + (r - 2.2) + '" fill="none" stroke="#26231f" stroke-width="4.4" stroke-dasharray="' + (pas * 0.6).toFixed(2) + ' ' + (pas * 0.4).toFixed(2) + '"/>';
    s += '<circle r="' + (r * 0.845).toFixed(1) + '" fill="none" stroke="#35312b" stroke-width="' + (r * 0.11).toFixed(1) + '" stroke-dasharray="' + (pas * 0.42).toFixed(2) + ' ' + (pas * 0.424).toFixed(2) + '"/>';
    s += rond(0, 0, (r * 0.77).toFixed(1), '#2b2824') + '<circle r="' + (r * 0.7).toFixed(1) + '" fill="none" stroke="#3d3932" stroke-width="1.1"/>';
    s += '<path d="M' + (-r * 0.66).toFixed(1) + ' ' + (r * 0.36).toFixed(1) + 'A' + (r * 0.75).toFixed(1) + ' ' + (r * 0.75).toFixed(1) + ' 0 0 0 ' + (r * 0.36).toFixed(1) + ' ' + (r * 0.66).toFixed(1) + '" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="2.4" stroke-linecap="round"/>';
    /* jante */
    var R = j / 2 + 1.5;
    s += rond(0, 0, R + 1.6, '#12100d') + rond(0, 0, R, genre === 'sombre' ? '#4b473f' : '#b9b4a7') + rond(0, 0, R - 2, '#191713');
    for (i = 0; i < (genre === 'sport' ? 8 : 6); i++) {
      a = i * 360 / (genre === 'sport' ? 8 : 6);
      s += '<path transform="rotate(' + a + ')" d="M-2.3 2L-3.6 ' + (R - 1.4).toFixed(1) + 'L3.6 ' + (R - 1.4).toFixed(1) + 'L2.3 2z" fill="' + (genre === 'sombre' ? '#5d584e' : '#a8a396') + '"/>';
    }
    if (genre === 'collier') for (i = 0; i < 12; i++) { a = i * Math.PI / 6; s += rond((Math.cos(a) * (R - 0.4)).toFixed(1), (Math.sin(a) * (R - 0.4)).toFixed(1), 0.9, '#e9e4d6'); }
    s += rond(0, 0, 4.6, '#7d786c') + rond(0, 0, 2.6, '#2a2722');
    return s;
  }
  function membre(x0, y0, x1, y1, x2, y2, w0, w1, c, c2) { return trait('M' + x0 + ' ' + y0 + 'L' + x1 + ' ' + y1, c, w0) + trait('M' + x1 + ' ' + y1 + 'L' + x2 + ' ' + y2, c2 || c, w1); }
  /* genou ou coude : deux segments a et b entre deux points, pliés du côté s */
  function plie(x0, y0, x1, y1, a, b, s) {
    var dx = x1 - x0, dy = y1 - y0, d = Math.min(a + b - 0.5, Math.sqrt(dx * dx + dy * dy)), k = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - k * k));
    return [x0 + dx / d * k - dy / d * h * s, y0 + dy / d * k + dx / d * h * s];
  }
  /* la tête : casque, visière, écran. La coque prend la teinte --qd-casque quand la page en donne une (« Chacun son tour »), sinon elle est crème */
  function tete(t) {
    var s = plein('M' + (t[0] - 14) + ' ' + (t[1] - 5) + 'C' + (t[0] - 18) + ' ' + (t[1] + 9) + ' ' + (t[0] - 9) + ' ' + (t[1] + 17) + ' ' + (t[0] + 1) + ' ' + (t[1] + 16) + 'C' + (t[0] + 10) + ' ' + (t[1] + 15) + ' ' + (t[0] + 14) + ' ' + (t[1] + 8) + ' ' + (t[0] + 13) + ' ' + t[1] + 'L' + (t[0] + 19) + ' ' + (t[1] - 6) + 'L' + (t[0] + 15) + ' ' + (t[1] - 14) + 'L' + (t[0] + 4) + ' ' + (t[1] - 14) + 'Q' + (t[0] - 8) + ' ' + (t[1] - 15) + ' ' + (t[0] - 14) + ' ' + (t[1] - 5) + 'z', 'var(--qd-casque,#efe8d8)');
    s += plein('M' + (t[0] + 3) + ' ' + (t[1] + 6) + 'L' + (t[0] + 13) + ' ' + (t[1] + 5) + 'L' + (t[0] + 13.5) + ' ' + (t[1] - 5) + 'L' + (t[0] + 5) + ' ' + (t[1] - 5) + 'Q' + (t[0] + 1) + ' ' + t[1] + ' ' + (t[0] + 3) + ' ' + (t[1] + 6) + 'z', '#23282b') + plein('M' + (t[0] + 5) + ' ' + (t[1] + 4) + 'L' + (t[0] + 12) + ' ' + (t[1] + 3.5) + 'L' + (t[0] + 11) + ' ' + t[1] + 'L' + (t[0] + 5) + ' ' + (t[1] + 0.5) + 'z', '#f1a35f', 'opacity=".85"');
    s += plein('M' + (t[0] + 1) + ' ' + (t[1] + 13) + 'L' + (t[0] + 22) + ' ' + (t[1] + 12) + 'L' + (t[0] + 13) + ' ' + (t[1] + 8) + 'L' + (t[0] + 1) + ' ' + (t[1] + 8) + 'z', 'currentColor');
    s += plein('M' + (t[0] - 14) + ' ' + (t[1] + 1) + 'C' + (t[0] - 15) + ' ' + (t[1] + 9) + ' ' + (t[0] - 9) + ' ' + (t[1] + 15) + ' ' + (t[0] - 2) + ' ' + (t[1] + 15.5) + 'L' + (t[0] - 3) + ' ' + (t[1] + 11) + 'Q' + (t[0] - 9) + ' ' + (t[1] + 8) + ' ' + (t[0] - 9.5) + ' ' + t[1] + 'z', 'currentColor');
    return s;
  }
  /* le pilote : bassin, main, pied, épaule, en centimètres */
  function pilote(b, m, p, e, loin) {
    var g = plie(b[0], b[1], p[0], p[1] + 7, 44, 41, 1), L = Math.sqrt((m[0] - e[0]) * (m[0] - e[0]) + (m[1] - e[1]) * (m[1] - e[1])) * 0.56, c = plie(e[0], e[1], m[0], m[1], L, L * 0.96, -1), s = '';
    var tissu = '#4a4f44', tissu2 = '#3b4037', veste = '#c9beA2', veste2 = '#a89d82';
    if (loin) return '<g opacity=".55">' + membre(b[0], b[1], g[0], g[1], p[0], p[1] + 7, 14, 11, tissu2) + membre(e[0] - 2, e[1], c[0], c[1], m[0], m[1], 9, 8, veste2) + '</g>';
    var t = [e[0] + 9, e[1] + 24];
    s += plein('M' + (b[0] - 13) + ' ' + (b[1] - 4) + 'Q' + (b[0] - 17) + ' ' + (b[1] + 26) + ' ' + (e[0] - 14) + ' ' + (e[1] - 2) + 'Q' + (e[0] - 8) + ' ' + (e[1] + 11) + ' ' + (e[0] + 6) + ' ' + (e[1] + 8) + 'Q' + (e[0] + 14) + ' ' + (e[1] - 4) + ' ' + (e[0] + 10) + ' ' + (e[1] - 18) + 'L' + (b[0] + 12) + ' ' + (b[1] + 6) + 'z', veste);
    s += plein('M' + (b[0] - 13) + ' ' + (b[1] - 4) + 'Q' + (b[0] - 17) + ' ' + (b[1] + 26) + ' ' + (e[0] - 14) + ' ' + (e[1] - 2) + 'L' + (e[0] - 6) + ' ' + (e[1] - 4) + 'Q' + (b[0] - 6) + ' ' + (b[1] + 24) + ' ' + (b[0] - 2) + ' ' + b[1] + 'z', '#000', 'opacity=".16"');
    s += trait('M' + (e[0] + 1) + ' ' + (e[1] + 6) + 'L' + (t[0] - 3) + ' ' + (t[1] - 10), '#2b2824', 10);
    s += tete(t);
    /* jambe et bras de notre côté */
    s += membre(b[0], b[1], g[0], g[1], p[0], p[1] + 8, 16, 12.5, tissu) + trait('M' + b[0] + ' ' + (b[1] + 5) + 'L' + (g[0] - 2) + ' ' + (g[1] + 5), '#fff', 2, 'opacity=".12"');
    s += trait('M' + (g[0] + 1) + ' ' + (g[1] + 1) + 'l1 -1', '#2b2824', 15);
    s += plein('M' + (p[0] - 8) + ' ' + (p[1] + 18) + 'L' + (p[0] + 7) + ' ' + (p[1] + 18) + 'L' + (p[0] + 8) + ' ' + (p[1] + 8) + 'Q' + (p[0] + 21) + ' ' + (p[1] + 6) + ' ' + (p[0] + 21) + ' ' + p[1] + 'L' + (p[0] - 9) + ' ' + p[1] + 'z', '#25221d') + trait('M' + (p[0] - 8) + ' ' + (p[1] + 0.8) + 'L' + (p[0] + 20) + ' ' + (p[1] + 0.8), '#6d675b', 1.8);
    s += membre(e[0], e[1], c[0], c[1], m[0], m[1], 11.5, 10, veste, veste) + trait('M' + (e[0] + 1) + ' ' + (e[1] + 3) + 'L' + (c[0] + 1) + ' ' + (c[1] + 4), '#fff', 2.2, 'opacity=".28"') + trait('M' + c[0] + ' ' + c[1] + 'L' + m[0] + ' ' + m[1], '#000', 3, 'opacity=".12" transform="translate(0 -3)"');
    s += rond(m[0], m[1], 5.8, '#2b2824');
    return s;
  }

  var COTES = {
    sanglier: { l: [-114, 116], h: 128, av: [65, 32], ar: [-65, 32], r: [33, 33], j: 30.5, genre: 'alu', bassin: [-20, 99], main: [21, 117], pied: [0, 42], epaule: [-7, 148] },
    grillon: { l: [-98, 98], h: 112, av: [57, 27], ar: [-57, 27], r: [28, 27.8], j: 25.4, genre: 'sombre', bassin: [-19, 89], main: [19, 104], pied: [0, 35], epaule: [-7, 137] },
    sauterelle: { l: [-100, 102], h: 112, av: [63.5, 25.8], ar: [-63.5, 24.5], r: [26.7, 25.4], j: 25.4, genre: 'sport', bassin: [-24, 90], main: [24, 106], pied: [-4, 34], epaule: [-4, 136] },
    tarasque: { l: [-160, 160], h: 192, av: [114.5, 36.8], ar: [-114.5, 36.8], r: [38.1, 38.1], j: 35.6, genre: 'collier', bassin: [-24, 71], main: [21, 97], pied: [66, 44], epaule: [-33, 122] }
  };

  var CAISSES = {
    /* ------------------------------------------------ Sanglier 700 : utilitaire, porte-bagages, treuil */
    sanglier: function () {
      var s = '';
      s += plein('M-34 62C-38 78 -50 84 -66 83.5C-82 82.5 -96 74 -101 58L-92 42L-42 44z', '#17150f', 'opacity=".88"') + plein('M31 60C36 78 50 84.5 66 84.5C84 84.5 97 76 101 60L94 44L40 44z', '#17150f', 'opacity=".88"');
      /* pot, cadre, moteur */
      s += tube('M-60 57L-98 62', 11, '#4d4940');
      s += plein('M-56 36L-46 28L46 28L56 36L62 52L52 66L-54 66L-62 52z', NOIR) + trait('M-45 29.5L45 29.5', '#6d685c', 1.6);
      s += plein('M-34 34L24 34L30 52L22 74L-30 74L-38 54z', '#39352e');
      s += rond(-13, 47, 13.5, '#59544a') + rond(-13, 47, 10.5, '#47433b') + rond(-13, 47, 3.5, '#8d887c') + rond(12, 45, 9.5, '#59544a') + rond(12, 45, 6.8, '#3c3831');
      s += plein('M-2 56L20 56L22 73L-6 73z', '#4d493f') + trait('M-4 60L20 60M-4 64L21 64M-5 68L21 68', '#28251f', 1.3);
      /* amortisseurs */
      s += ressort(50, 84, 62, 40, 5, '#e8e1cf') + ressort(-48, 84, -62, 40, 5, '#e8e1cf');
      /* marchepied */
      s += plein('M-36 60L-30 44L-24 40L27 40L34 44L46 62L40 64L30 47L-26 47L-31 62z', PLASTIQUE) + trait('M-22 41.5L26 41.5', '#77726a', 1.4) + trait('M-14 44L18 44', '#5a554b', 3, 'stroke-dasharray="2.5 3.2"');
      /* flancs sous la selle */
      s += plein('M-46 74L-34 58L-24 62L20 62L30 70L22 90L-46 90z', PLASTIQUE) + plein('M-30 70L6 68L14 84L-26 86z', '#3a362f');
      /* aile arrière */
      s += plein('M-20 86L-34 64C-38 78 -50 84 -66 83C-82 82 -96 74 -101 60L-108 61L-109 84L-100 95L-44 96L-22 93z', 'currentColor');
      s += plein('M-34 64C-38 78 -50 84 -66 83C-82 82 -96 74 -101 60L-105 60.5C-100 78 -84 87.5 -66 88C-48 88 -36 82 -31 69z', PLASTIQUE);
      s += plein('M-109 80L-100 95L-44 96L-22 93L-21 90L-44 92L-98 91z', '#fff', 'opacity=".26"');
      /* aile avant, capot, réservoir */
      s += plein('M102 60C98 76 84 84 66 84C50 84 36 78 31 62L22 70L10 88L14 97L30 101L46 99L88 95L101 86L108 72L108 62z', 'currentColor');
      s += plein('M102 60C98 76 84 84 66 84C50 84 36 78 31 62L27 66C34 82 48 89 66 89C86 89 101 80 106.5 61z', PLASTIQUE);
      s += plein('M12 92L14 97L30 101L46 99L88 95L101 86L104 79L98 86L86 91L44 95L30 97z', '#fff', 'opacity=".3"');
      s += plein('M46 99L52 91L84 88L88 95z', '#000', 'opacity=".16"');
      s += plein('M32 100C34 107 30 110 24 109L10 101L6 92L20 90z', 'currentColor') + plein('M32 100C34 107 30 110 24 109L10 101L14 101L25 106Q31 106 32 100z', '#fff', 'opacity=".3"');
      /* phares */
      s += plein('M97 87L108 73L106 69L92 74L90 82z', '#1a1814') + plein('M97 84L105 73.5L94 77L93 82z', '#fff3c9') + plein('M99 81L104.5 74L98 76z', '#fff');
      /* selle */
      s += plein('M8 97C2 90 -10 89 -22 90L-52 93C-62 94 -66 98 -62 102C-54 107 -42 104 -32 100C-18 98 0 101 8 97z', '#1d1b17') + trait('M4 95.5C-4 92.5 -14 92.5 -24 93.5L-56 97', '#fff', 1.4, 'opacity=".2"');
      /* porte-bagages */
      s += tube('M-46 100L-104 102M-52 101L-56 95M-78 101.5L-80 94M-100 102L-101 93', 3.4) + tube('M-104 102L-106 107', 3.2);
      s += tube('M46 103L92 100M52 102.5L50 98M72 101.5L72 97M90 100L88 95', 3.2) + tube('M92 100L95 104', 3);
      /* guidon */
      s += tube('M36 100L27 114', 4.4) + plein('M22 112L36 110L40 116L34 124L24 122z', PLASTIQUE) + plein('M35 121L39 116L36.5 112L33 114z', '#9fd3d0', 'opacity=".9"');
      s += trait('M27 116L17 117', '#17150f', 6) + plein('M20 111C28 108 34 112 33 120L29 123C29 116 26 114 20 115z', 'currentColor');
      /* pare-buffle et treuil */
      s += tube('M88 44L104 46L111 54L112 76L105 84', 4.6) + tube('M111 62L96 62', 3.6);
      s += plein('M92 40L107 41L107 52L92 52z', '#3c3831') + trait('M95 42L95 51M98 42L98 51M101 42L101 51', '#a39d8f', 1.5) + trait('M107 46L112 45', '#c9c3b4', 1.4) + trait('M112 45q4 -1 3 -4t-4 -1', '#e2703a', 2.4);
      /* feu, attelage */
      s += plein('M-110 84L-104 86L-103 78L-109.5 77z', '#e0412f') + tube('M-84 40L-106 42L-109 52', 4);
      return s;
    },
    /* ------------------------------------------------ Grillon 300 : petit, rond, facile */
    grillon: function () {
      var s = '';
      s += plein('M-29 54C-33 66 -43 72.5 -57 71.5C-72 70.5 -83 63 -87 50L-80 36L-36 36z', '#17150f', 'opacity=".88"') + plein('M27 52C32 66 44 71.5 58 71.5C73 71.5 86 64 90 50L82 36L36 36z', '#17150f', 'opacity=".88"');
      s += tube('M-50 47L-82 52', 9, '#4d4940');
      s += plein('M-48 32L-38 23L38 23L48 32L52 44L42 56L-44 56L-54 44z', NOIR) + trait('M-37 24.5L37 24.5', '#6d685c', 1.4);
      s += plein('M-28 29L20 29L25 44L18 62L-26 62L-32 46z', '#39352e') + rond(-10, 40, 11.5, '#59544a') + rond(-10, 40, 8.6, '#47433b') + rond(-10, 40, 3, '#8d887c') + rond(11, 39, 7.6, '#59544a') + rond(11, 39, 5.2, '#3c3831');
      s += trait('M-4 50L16 50M-4 54L17 54', '#28251f', 1.3);
      s += ressort(42, 70, 54, 34, 4.4, '#e8e1cf') + ressort(-38, 70, -54, 34, 4.4, '#e8e1cf');
      s += plein('M-32 52L-27 38L-21 33L23 33L29 37L40 53L34 55L25 40L-22 40L-27 54z', PLASTIQUE) + trait('M-18 34.5L22 34.5', '#77726a', 1.3);
      s += plein('M-40 64L-28 50L16 50L26 60L18 78L-40 78z', PLASTIQUE);
      /* aile arrière */
      s += plein('M-16 76L-29 55C-33 66 -43 72 -57 71C-72 70 -83 63 -87 51L-93 53C-95 66 -92 78 -82 84L-38 85L-18 82z', 'currentColor');
      s += plein('M-29 55C-33 66 -43 72 -57 71C-72 70 -83 63 -87 51L-90.5 52C-86 67 -73 75.5 -57 76C-42 76 -31 70 -26 59z', PLASTIQUE);
      s += plein('M-91 74Q-89 80 -82 84L-38 85L-18 82L-18 79L-38 81L-80 80z', '#fff', 'opacity=".28"');
      /* aile avant, museau rond */
      s += plein('M90 51C86 64 73 71 58 71C44 71 32 66 27 53L18 60L8 77L12 86L28 90L56 88C76 86 90 78 95 62L95 53z', 'currentColor');
      s += plein('M90 51C86 64 73 71 58 71C44 71 32 66 27 53L23.5 56.5C30 71 43 76 58 76C75 76 89 68 93.5 52z', PLASTIQUE);
      s += plein('M10 81L12 86L28 90L56 88C74 86 86 80 92 69C84 78 72 82 56 84L28 86z', '#fff', 'opacity=".32"');
      s += plein('M34 89L40 80L66 79L60 87.5z', '#000', 'opacity=".14"') + plein('M44 84L62 83', 'none') + trait('M42 83.5L61 82.5', '#fff', 2, 'opacity=".5"');
      s += plein('M28 89C30 96 26 98 21 97L8 89L5 81L18 79z', 'currentColor') + plein('M28 89C30 96 26 98 21 97L8 89L12 89L22 94Q27 94 28 89z', '#fff', 'opacity=".32"');
      /* phare */
      s += plein('M80 79C88 76 94 70 95 63L88 65C86 70 82 73 77 75z', '#1a1814') + plein('M83 75.5C88 73 91.5 69 93 65.5L89 66.5C87 70 84.5 72 81 73.5z', '#fff3c9');
      /* selle */
      s += plein('M6 85C0 79 -10 78 -20 79L-46 82C-55 83 -58 87 -54 90C-46 94 -36 91 -27 89C-14 87 -1 89 6 85z', '#1d1b17') + trait('M2 84C-6 81.5 -12 81.5 -22 82.5L-49 85.5', '#fff', 1.3, 'opacity=".2"');
      s += tube('M-48 88L-86 90L-88 84M-60 89L-62 83', 3);
      /* guidon */
      s += tube('M32 89L24 101', 4) + plein('M20 99L32 97L36 102L31 110L22 108z', PLASTIQUE) + plein('M31 107L34.5 102.5L32 99L29 101z', '#9fd3d0', 'opacity=".9"') + trait('M24 103L15 104', '#17150f', 5.4);
      /* pare-chocs */
      s += tube('M76 34L90 36L96 43L96 58', 4) + plein('M-94 74L-89 76L-88 69L-93.5 68z', '#e0412f') + tube('M-74 33L-90 36', 3.6);
      return s;
    },
    /* ------------------------------------------------ Sauterelle 450 : sport, longs amortisseurs, pont arrière rigide */
    sauterelle: function () {
      var s = '';
      s += plein('M-34 82L-90 74L-84 52L-50 40L-26 60z', '#17150f', 'opacity=".88"') + plein('M40 74C58 78 80 72 95 54L84 40L46 34L36 56z', '#17150f', 'opacity=".88"');
      /* bras oscillant, cadre en aluminium */
      s += trait('M-14 36L-63 25', '#7f7a6e', 8.5) + trait('M-14 38L-62 27.5', '#fff', 1.6, 'opacity=".35"');
      s += plein('M-30 34L-22 24L32 24L42 32L40 50L26 70L-20 68L-34 48z', NOIR);
      s += plein('M-20 28L24 28L30 44L20 62L-16 62L-24 44z', '#4a463d') + rond(-6, 40, 12, '#767165') + rond(-6, 40, 9, '#5a554a') + rond(-6, 40, 3, '#b9b4a7') + rond(16, 38, 8.5, '#767165') + rond(16, 38, 6, '#4b473e');
      s += plein('M2 48L20 47L24 64L4 66z', '#6d685c') + trait('M3 52L21 51M4 56L22 55M4 60L23 59', '#2c2923', 1.4);
      /* échappement */
      s += trait('M22 58C34 54 30 40 18 34', '#8b6f55', 4.6) + trait('M-20 58L-44 60', '#77726a', 5.4) + trait('M-46 60L-84 68', '#b9b4a7', 12) + trait('M-46 62.5L-83 70.5', '#fff', 2, 'opacity=".5"') + trait('M-84 68L-87 68.6', '#2a2722', 9);
      /* amortisseurs : l'avant est long et se voit */
      s += tube('M30 34L60 28', 4.6, '#6d685c') + tube('M34 50L60 34', 4.2, '#6d685c');
      s += ressort(33, 78, 58, 32, 5, '#f3ead2') + ressort(-22, 66, -46, 32, 4.6, '#f3ead2');
      /* repose-pied */
      s += tube('M-42 31L-28 29L30 29L40 31', 4.2) + plein('M-16 31L8 31L6 35L-14 35z', '#8d887c');
      /* aile arrière et coque */
      s += plein('M-20 74L-40 66C-52 62 -76 62 -94 72L-97 80L-70 84L-34 84L-12 82z', 'currentColor') + plein('M-97 80L-70 84L-34 84L-12 82L-13 80L-36 81L-68 80.5L-95 77z', '#fff', 'opacity=".32"') + plein('M-40 66C-52 62 -76 62 -94 72L-95 75C-78 66 -54 66 -38 70z', PLASTIQUE);
      s += plein('M-26 72L4 58L24 66L20 82L-24 80z', PLASTIQUE);
      /* aile avant et nez pointu */
      s += plein('M10 84L22 66L36 58L44 70C58 74 78 70 94 54L99 58C98 70 92 78 80 82L44 92L18 92z', 'currentColor');
      s += plein('M44 70C58 74 78 70 94 54L96.5 56C82 74 58 80 40 75z', PLASTIQUE) + plein('M12 88L18 92L44 92L80 82C88 79 94 74 97 66C90 74 82 77 74 79L42 88L18 88z', '#fff', 'opacity=".34"');
      s += plein('M20 88L40 87L60 80L46 78L30 80z', '#fff', 'opacity=".86"') + plein('M24 86.5L38 86L52 81L44 80L32 82z', 'currentColor');
      s += plein('M76 81L92 74L95 66L84 70L74 76z', '#1a1814') + plein('M79 78.5L90 73.5L92.5 68L85 71z', '#fff3c9');
      /* selle fine */
      s += plein('M16 92C8 86 -8 84 -24 83L-66 84C-74 85 -74 89 -66 90C-46 92 -20 92 -2 93C8 94 14 95 16 92z', '#1d1b17') + trait('M8 90.5C-4 87.5 -18 87 -30 87L-64 87.5', '#fff', 1.3, 'opacity=".2"');
      s += tube('M-70 86L-92 90L-95 82', 3) + plein('M-98 80L-93 81.5L-93 76L-97.5 75z', '#e0412f');
      /* guidon, mousse, protège-mains */
      s += tube('M30 91L25 106', 4.2) + trait('M20 109L31 108', '#17150f', 8) + trait('M22 110.5L29 110', 'currentColor', 3) + trait('M27 106L16 107', '#17150f', 5.4) + plein('M14 102C24 98 32 102 31 109L28 111C27 105 22 104 15 106z', 'currentColor');
      s += tube('M78 36L92 40L98 50', 4);
      return s;
    },
    /* ------------------------------------------------ Tarasque 1000 : buggy, arceau, deux places */
    tarasque: function () {
      var s = '';
      s += plein('M-73 60C-80 82 -96 90.5 -114 90.5C-132 90.5 -146 82 -151 62L-144 44L-82 44z', '#17150f', 'opacity=".88"') + plein('M74 62C81 84 99 90.5 118 88.5C134 86.5 148 78 152 60L144 46L84 44z', '#17150f', 'opacity=".88"');
      /* arceau du fond */
      s += '<g opacity=".55">' + tube('M66 106L30 176L-46 180L-58 98', 5, '#1d1b17') + '</g>';
      /* bras tiré, amortisseurs */
      s += trait('M-34 40L-112 37', '#4d493f', 11) + trait('M-36 43L-110 40.5', '#fff', 1.8, 'opacity=".22"');
      s += plein('M-88 58L-78 34L90 34L104 48L112 74L84 92L-70 96L-96 86z', NOIR);
      s += plein('M-104 60L-70 48L-62 92L-108 96z', '#39352e') + rond(-84, 64, 12, '#59544a') + rond(-84, 64, 9, '#47433b') + trait('M-100 76L-68 76M-100 81L-68 81M-100 86L-68 86', '#5d584e', 1.8);
      s += tube('M88 44L114 38', 6, '#5d584e') + tube('M86 62L112 46', 5, '#5d584e');
      s += ressort(92, 100, 112, 44, 6, 'currentColor') + ressort(-82, 104, -102, 44, 6, 'currentColor');
      /* sièges */
      s += plein('M-10 58L-38 58C-46 60 -48 68 -50 78L-58 124C-59 132 -50 134 -47 127L-36 84L-6 74C0 70 -2 60 -10 58z', '#1d1b17') + trait('M-52 122L-42 78', 'currentColor', 2.4) + trait('M-34 80L-8 71', '#fff', 1.3, 'opacity=".2"');
      /* volant */
      s += tube('M46 84L27 95', 4) + trait('M22 86L31 105', '#17150f', 4.6);
      /* PILOTE */
      s += '@';
      /* porte, bas de caisse */
      s += plein('M66 98L58 48L48 42L-40 42L-52 54L-58 82L-46 88L-30 78L30 76L44 92z', 'currentColor') + plein('M66 98L44 92L30 76L-30 78L-46 88L-58 82L-57 86L-45 92L-29 82L28 80L42 96z', '#fff', 'opacity=".3"');
      s += plein('M50 48L-40 48L-48 58L-34 66L36 64z', '#000', 'opacity=".18"') + trait('M-34 57L30 56', '#fff', 2.4, 'opacity=".22"') + plein('M-60 42L-46 34L70 34L80 42L70 47L-52 47z', PLASTIQUE) + trait('M-44 36L68 36', '#77726a', 1.6);
      /* capot et aile avant */
      s += plein('M60 108L52 96L60 78L76 60C82 84 100 90 118 88C134 86 148 78 152 62L158 66C160 78 154 88 144 92L92 108z', 'currentColor');
      s += plein('M76 60C82 84 100 90 118 88C134 86 148 78 152 62L155.5 64C151 83 135 92 118 93.5C98 95 78 88 72 64.5z', PLASTIQUE) + plein('M60 108L92 108L144 92C152 88 157 82 158.5 73C152 84 144 86 138 88L90 103L58 104z', '#fff', 'opacity=".32"');
      s += plein('M84 106L98 98L130 91L120 99z', '#000', 'opacity=".18"');
      s += plein('M136 92L152 84L156 74L142 80L132 88z', '#1a1814') + plein('M139 89.5L150 83.5L153 77L143 82z', '#fff3c9') + plein('M145 85L150.5 82L152 78.5z', '#fff');
      /* benne et aile arrière */
      s += plein('M-58 100L-62 84L-74 60C-80 82 -96 90 -114 90C-132 90 -146 82 -151 64L-156 68L-157 92L-150 104L-64 106z', 'currentColor');
      s += plein('M-74 60C-80 82 -96 90 -114 90C-132 90 -146 82 -151 64L-154.5 66.5C-150 87 -134 95.5 -114 95.5C-94 95.5 -77 87 -70 66z', PLASTIQUE) + plein('M-157 88L-150 104L-64 106L-59 101L-62 101L-148 99.5z', '#fff', 'opacity=".3"');
      s += tube('M-66 110L-148 110M-88 110L-88 104M-118 110L-118 104M-146 110L-146 104', 3.6) + plein('M-158 92L-152 94L-152 84L-157.5 83z', '#e0412f');
      /* arceau : notre côté, toit, barre de phares */
      s += tube('M68 108L34 178', 6.4) + tube('M34 178L-50 182L-62 104', 6.4) + tube('M-50 181L-120 108', 5.4) + tube('M34 178L-8 108', 0.01);
      s += plein('M40 180L36 186L-54 190L-58 184z', 'currentColor') + plein('M36 186L-54 190L-56 187.5L37 183.5z', '#fff', 'opacity=".35"');
      s += plein('M42 186L50 184L49 177L40 178z', '#1a1814') + plein('M46 184L49.5 183L49 178L45.5 178.5z', '#fff3c9');
      /* rétroviseur, pare-chocs, treuil */
      s += tube('M56 126L63 128', 2.6) + plein('M60 124L67 125L67 134L61 133z', PLASTIQUE);
      s += tube('M130 48L152 50L162 58L163 74L154 84', 5.4) + plein('M138 52L155 52L155 65L138 65z', '#3c3831') + trait('M142 54L142 63M146 54L146 63M150 54L150 63', '#a39d8f', 1.7) + trait('M155 59L162 58', '#c9c3b4', 1.6) + trait('M162 58q5 -1 3.5 -5t-5 -1', '#f1a35f', 2.8);
      s += tube('M-134 48L-154 50L-160 62L-159 80', 5);
      return s;
    }
  };

  /* ================= les couleurs de l'heure ================= */
  function rvb(c) { var n = parseInt(c.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }
  function mele(a, b, k) { a = rvb(a); b = rvb(b); return '#' + a.map(function (v, i) { v = Math.round(v + (b[i] - v) * k); return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
  /* haut du ciel, bas du ciel, brume des lointains, ombre portée sur le sol 0..1, teinte de l'ombre */
  var LUMIERES = {
    matin: ['#7fa9b8', '#cfd9cc', '#f6e3bd', '#e9e2cd', 0.06, '#2c3a4a'],
    midi: ['#5e9ab6', '#a9cbd0', '#e6ebd6', '#d9e3da', 0, '#2c3a4a'],
    soir: ['#5a7a90', '#c9a78f', '#fbbd7a', '#f0b98a', 0.2, '#5a2a1e'],
    nuit: ['#0a1220', '#1b2a3d', '#3a4d61', '#3a4d61', 0.74, '#0c1522'],
    gris: ['#828f92', '#b3b9b2', '#d6d5c8', '#ccd0c6', 0.18, '#3a4448']
  };
  function moment(h) { return h >= 20.6 || h < 6 ? 'nuit' : h >= 17 ? 'soir' : h < 11 ? 'matin' : 'midi'; }
  function lumiereDe(h, me) { var k = moment(h); return k !== 'nuit' && me && (me.pluie > 0.25 || me.visibilite < 5000 || me.nuages > 0.8) ? 'gris' : k; }

  /* la terre de chaque carte : lointains (du proche au plus loin), couches du sol (du dessus vers le fond), plantes */
  var TERRES = {
    barnabe: { loin: ['#77865c', '#8b9771', '#a0a98a', '#b3baa2', '#c3c8b6'], sol: ['#f3ecdc', '#ddd0b5', '#bfad8d', '#97836a', '#6b5a49', '#443830'], fente: '#8c7a62', plante: ['#7c8a5a', '#93a06d', '#5f6d48'] },
    esterel: { loin: ['#6b6a41', '#a1573a', '#b8755a', '#c79c86', '#7fa9b4'], sol: ['#d98f68', '#c06a45', '#a04f31', '#7b3b28', '#562a20', '#371d18'], fente: '#6b3021', plante: ['#5f7044', '#7b8a52', '#46572f'] },
    esteron: { loin: ['#55703f', '#6a8358', '#869a76', '#a0b096', '#b8c3b0'], sol: ['#e3dcc8', '#c9bfa5', '#a59a7f', '#7d765f', '#57543f', '#38372a'], fente: '#8a8268', plante: ['#5d7a45', '#7f9a57', '#47603a'] }
  };
  function hasard(g) { return function () { g = (g * 16807) % 2147483647; return g / 2147483647; }; }

  /* l'horizon vrai de chaque terrain, relevé sur le relief : 64 hauteurs par plan, du plus proche au plus lointain */
  var HORIZONS = {
    barnabe: ['-101 -96 -91 -86 -82 -77 -71 -66 -62 -58 -54 -50 -45 -41 -37 -32 -28 -24 -21 -16 -12 -8 -4 0 4 8 12 16 20 23 26 29 31 34 37 40 44 45 46 46 46 47 46 44 42 39 34 29 26 23 18 15 13 9 3 -1 -5 -10 -15 -23 -30 -37 -45 -53', '-85 -83 -82 -82 -82 -77 -71 -64 -57 -50 -44 -39 -34 -29 -24 -20 -16 -12 -7 -2 3 6 9 11 14 17 19 22 24 24 25 28 30 33 36 39 41 42 41 43 46 48 47 48 50 49 48 45 41 37 33 29 25 19 13 7 2 -5 -11 -18 -25 -33 -40 -48', '-70 -68 -66 -64 -62 -61 -59 -57 -57 -56 -55 -50 -47 -46 -44 -42 -42 -41 -41 -40 -40 -40 -44 -47 -50 -48 -48 -49 -48 -47 -46 -40 -24 -21 -18 -15 -12 -8 -7 -4 -9 -9 -13 -17 -18 -22 -23 -20 -13 -6 2 4 7 13 20 27 34 39 46 53 61 73 83 91', '-13 -6 0 5 3 2 -6 -20 -34 -45 -55 -52 -46 -37 -33 -22 -11 -4 4 8 13 17 19 21 28 32 32 38 46 51 57 57 60 65 73 77 83 89 95 97 93 91 96 100 99 102 100 106 109 102 97 101 106 112 113 114 118 118 116 114 112 116 118 117', '11 10 10 6 7 9 11 10 11 11 14 20 21 23 24 26 27 29 30 27 26 22 29 36 33 33 31 32 33 30 31 33 36 37 38 36 37 37 35 34 37 41 36 38 40 41 41 44 44 41 30 22 11 6 6 6 6 6 6 6 6 6 6 4'],
    esterel: ['-282 -275 -269 -263 -258 -253 -249 -240 -230 -220 -212 -204 -196 -187 -179 -170 -162 -153 -144 -135 -126 -118 -111 -104 -97 -89 -81 -77 -71 -65 -61 -57 -58 -55 -55 -54 -51 -49 -46 -45 -51 -58 -65 -72 -79 -87 -92 -94 -96 -97 -96 -94 -92 -91 -89 -87 -86 -90 -93 -97 -101 -105 -108 -112', '-55 -50 -47 -47 -43 -35 -29 -22 -20 -13 -8 -7 -3 -2 0 2 4 8 12 18 24 31 38 44 51 56 63 66 67 64 57 45 34 8 -10 -22 -34 -43 -41 -43 -41 -42 -50 -58 -66 -75 -83 -91 -101 -113 -124 -135 -145 -157 -168 -179 -191 -200 -198 -194 -197 -201 -205 -211', '-20 -22 -26 -31 -36 -40 -45 -50 -56 -61 -65 -84 -97 -102 -97 -91 -84 -75 -67 -59 -49 -38 -27 -16 -6 4 14 23 30 32 25 16 0 -1 -14 -26 -34 -45 -54 -55 -57 -54 -50 -46 -40 -37 -33 -30 -27 -23 -19 -15 -11 -9 -10 -16 -24 -33 -36 -38 -42 -47 -51 -54', '-32 -36 -47 -61 -68 -67 -67 -67 -66 -66 -65 -65 -65 -64 -64 -64 -64 -63 -63 -63 -63 -62 -62 -62 -62 -62 -62 -62 -62 -62 -62 -62 -62 -62 -62 -62 -62 -62 -62 -58 -52 -47 -43 -40 -36 -33 -29 -23 -18 -14 -5 0 0 -2 -6 -14 -24 -34 -42 -52 -61 -68 -69 -70', '-3 -2 -2 -2 -1 -3 -4 -2 -1 -3 -1 -1 -1 1 3 1 1 -1 1 0 -1 -3 -5 -2 -1 -2 -4 -7 -10 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -12 -13 -13 -13 -13 -13 -13 -13 -13 -13 -13 -13'],
    esteron: ['-270 -265 -259 -253 -252 -255 -260 -258 -256 -258 -256 -254 -252 -251 -246 -242 -238 -233 -229 -226 -224 -222 -219 -217 -214 -215 -218 -221 -224 -227 -229 -227 -226 -224 -223 -221 -218 -214 -210 -205 -201 -197 -189 -181 -173 -164 -156 -148 -140 -132 -123 -115 -106 -98 -91 -92 -92 -91 -91 -91 -91 -91 -90 -90', '28 31 31 27 24 17 9 3 -2 -5 -6 -2 1 4 4 3 0 -3 -8 -17 -28 -39 -50 -58 -67 -80 -89 -98 -105 -109 -114 -118 -122 -123 -127 -134 -140 -145 -153 -155 -156 -156 -157 -158 -159 -159 -160 -161 -162 -162 -163 -164 -164 -164 -166 -167 -168 -169 -170 -171 -173 -173 -175 -176', '102 98 97 96 96 95 94 91 82 75 75 64 55 50 43 36 38 43 47 54 57 51 39 36 26 20 24 24 20 17 20 16 12 12 7 4 2 1 3 3 3 4 3 3 3 3 -1 -6 -8 -9 -15 -19 -18 -20 -21 -22 -24 -29 -33 -34 -36 -39 -39 -43', '89 89 89 89 88 88 88 88 88 87 87 87 87 86 82 77 79 80 78 72 71 74 75 73 71 69 67 66 65 64 65 64 63 60 61 63 61 55 50 50 56 64 71 76 80 81 81 75 69 61 60 64 70 71 62 64 61 54 39 33 40 44 43 47', '41 40 38 38 38 38 38 38 38 37 37 37 37 37 37 37 37 37 37 43 46 37 30 34 35 45 45 38 42 45 53 61 61 60 58 56 51 47 46 42 35 39 35 38 37 39 40 40 37 32 29 22 15 21 20 25 26 23 29 41 51 50 46 49']
  };
  function lointains(carte, h, me, base) {
    var k = lumiereDe(h, me), L = LUMIERES[k], t = TERRES[carte], s = '', n = HORIZONS[carte].length, i, y, d, brume = me && me.visibilite < 5000 ? 0.5 : 0;
    for (i = n - 1; i >= 0; i--) {
      y = HORIZONS[carte][i].split(' ');
      d = 'M-10 1000L' + y.map(function (v, j) { return (j * 1020 / 63 - 10).toFixed(0) + ' ' + (base - v); }).join('L') + 'L1010 1000z';
      s += '<path d="' + d + '" fill="' + mele(mele(t.loin[i], L[3], Math.min(0.94, 0.12 + 0.19 * i + brume)), L[5], L[4]) + '"/>';
    }
    return s;
  }
  function ciel(h, me) { var L = LUMIERES[lumiereDe(h, me)]; return 'linear-gradient(180deg,' + L[0] + ' 0%,' + L[1] + ' 30%,' + L[2] + ' 58%)'; }
  function astre(h, me) {
    var k = lumiereDe(h, me), s = '', r = hasard(7), i;
    if (k === 'nuit') {
      for (i = 0; i < 46; i++) s += '<circle cx="' + (r() * 1000).toFixed(0) + '" cy="' + (r() * 520).toFixed(0) + '" r="' + (0.8 + r() * 1.7).toFixed(1) + '" fill="#e9edf2" opacity="' + (0.25 + r() * 0.6).toFixed(2) + '"/>';
      return s + '<g class="qd-astre"><circle cx="730" cy="150" r="34" fill="#efe9d6"/><circle cx="744" cy="143" r="31" fill="#0f1a2a"/></g>';
    }
    if (k === 'gris') return '';
    return '<circle class="qd-astre" cx="' + (k === 'soir' ? 300 : 700) + '" cy="' + (k === 'soir' ? 400 : k === 'matin' ? 330 : 190) + '" r="' + (k === 'soir' ? 62 : 46) + '" fill="#fff4d8" opacity="' + (k === 'soir' ? 0.95 : 0.8) + '"/>';
  }

  /* le premier plan : la machine sur son sol, en centimètres. pose : tangage et courses des roues */
  function scene(o) {
    var m = COTES[o.vehicule], t = TERRES[o.carte], L = LUMIERES[lumiereDe(o.heure, o.meteo)], a = (o.pente == null ? 12 : o.pente) * Math.PI / 180, sa = Math.sin(a), ca = Math.cos(a), r = hasard(o.graine || 11), nuit = lumiereDe(o.heure, o.meteo) === 'nuit';
    var cAv = 7, cAr = -4, c0 = [m.ar[0] * ca - (m.ar[1] + cAr) * sa, m.ar[0] * sa + (m.ar[1] + cAr) * ca], c1 = [m.av[0] * ca - (m.av[1] + cAv) * sa, m.av[0] * sa + (m.av[1] + cAv) * ca];
    var x0 = c0[0], y0 = c0[1] - m.r[1] + 1.5, x1 = c1[0], y1 = c1[1] - m.r[0] + 1.5, P, i, k, s = '', d;
    function teinte(c, q) { return mele(c, L[5], Math.min(0.9, L[4] * (q || 1))); }
    if (o.carte === 'esteron') P = [[-420, y0 + 8], [-300, y0 + 3], [-200, y0 - 3], [x0 - 34, y0 - 1], [x0, y0], [x0 + 30, y0 + 1], [x0 + 52, y0 + 7], [x1 - 40, y1 - 12], [x1 - 20, y1 - 3], [x1, y1], [x1 + 24, y1 + 1], [x1 + 62, y1 + 8], [x1 + 120, y1 + 5], [x1 + 210, y1 + 14], [440, y1 + 10]];
    else P = [[-420, y0 + 20], [-330, y0 + 17], [-322, y0 + 3], [-214, y0 - 2], [-206, y0 - 12], [x0 - 44, y0 - 9], [x0 - 34, y0], [x0 + 27, y0 + 1], [x0 + 36, y0 - 7], [x0 + 47, y0 - 5], [x0 + 54, y0 + 9], [x1 - 40, y1 - 23], [x1 - 27, y1 - 3], [x1 - 14, y1], [x1 + 30, y1 + 1], [x1 + 41, y1 + 13], [x1 + 104, y1 + 16], [x1 + 112, y1 + 30], [x1 + 196, y1 + 33], [x1 + 203, y1 + 24], [440, y1 + 27]];
    /* le sol continue loin derrière et devant : un cadre large et bas (téléphone couché, tablette) n’en montre jamais le bout */
    var G = o.carte === 'esteron' ? [[-1100, y0 + 3], [-930, y0 + 9], [-760, y0 + 1], [-610, y0 + 10], [-500, y0 + 4]] :
      [[-1100, y0 + 4], [-905, y0 + 1], [-896, y0 + 14], [-742, y0 + 10], [-734, y0 - 2], [-588, y0 - 5], [-580, y0 + 9], [-470, y0 + 13]], loin = hasard(23), n = G.length, m1 = n + P.length;
    P = G.concat(P, o.carte === 'esteron' ? [[560, y1 + 15], [710, y1 + 8], [900, y1 + 14]] : [[526, y1 + 30], [534, y1 + 43], [688, y1 + 46], [900, y1 + 42]]);
    function haut(x) { for (var j = 1; j < P.length; j++) if (x <= P[j][0]) return P[j - 1][1] + (P[j][1] - P[j - 1][1]) * (x - P[j - 1][0]) / (P[j][0] - P[j - 1][0]); return P[P.length - 1][1]; }
    function fente(x, r) { var y = haut(x) * (1 - 0.13 * k) - [0, 15][k]; if (Math.abs(x - x0) < 24 || Math.abs(x - x1) < 24) return ''; return '<path d="M' + x.toFixed(0) + ' ' + (y + 0.5).toFixed(1) + 'l' + (r() * 5 - 1).toFixed(1) + ' ' + (-7 - r() * 7).toFixed(1) + 'l' + (r() * 7 - 4).toFixed(1) + ' ' + (-5 - r() * 6).toFixed(1) + '" stroke="' + teinte(t.fente) + '" stroke-width="' + (1.4 + r() * 1.6).toFixed(1) + '" fill="none" stroke-linejoin="round" stroke-linecap="round"/>'; }
    function galet(x, r) { var a = 5 + r() * 9, b = a * (0.55 + r() * 0.2), y = haut(x) * (1 - 0.13 * k) - [0, 15][k] - b * (0.5 + r()); return '<ellipse cx="' + x.toFixed(0) + '" cy="' + y.toFixed(1) + '" rx="' + a.toFixed(1) + '" ry="' + b.toFixed(1) + '" fill="' + teinte(['#f1ecdd', '#cfc8b4', '#aeb0a4', '#d9c9a9', '#9c9a8c'][i * 7 % 5]) + '"/>'; }
    function touffe(x, y, e) { // une plante basse : quelques brins, deux tons
      var q = '', j, b; for (j = 0; j < 7; j++) { b = (j - 3) * 0.3 + (r() - 0.5) * 0.2; q += '<path d="M' + x + ' ' + y + 'q' + (b * e * 0.4).toFixed(1) + ' ' + (e * 0.7).toFixed(1) + ' ' + (b * e).toFixed(1) + ' ' + (e * (1 - Math.abs(b) * 0.35)).toFixed(1) + '" stroke="' + teinte(t.plante[j % 3]) + '" stroke-width="' + (e * 0.16).toFixed(1) + '" fill="none" stroke-linecap="round"/>'; } return q;
    }
    /* plantes derrière la machine, puis les couches de roche, de la surface vers le fond */
    s += touffe(-196, haut(-196) - 2, 26) + touffe(-176, haut(-176) - 2, 17) + touffe(x1 + 128, haut(x1 + 128) - 2, 30) + touffe(x1 + 152, haut(x1 + 152) - 2, 19) + touffe(-300, haut(-300) - 2, 22) + touffe(258, haut(258) - 2, 24);
    s += '<g transform="rotate(' + (a * 180 / Math.PI) + ')">@</g>';
    for (k = 0; k < t.sol.length; k++) {
      d = P.map(function (p, j) { var q = j < n || j >= m1 ? loin : r; return [p[0] + (k ? (q() - 0.5) * 26 : 0), p[1] * (1 - 0.13 * k) - [0, 15, 38, 68, 104, 146][k] + (k ? (q() - 0.5) * 9 : 0)]; });
      var c = 'M' + d.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L');
      s += '<path' + (k ? '' : ' class="qd-terre"') + ' d="' + c + 'L900 -400L-1100 -400z" fill="' + teinte(t.sol[k], 1 + k * 0.06) + '"/><path d="' + c + '" fill="none" stroke="#fff" stroke-opacity="' + (nuit ? 0.1 : 0.42 - k * 0.05) + '" stroke-width="1.6"/>';
      if (k < 2 && o.carte !== 'esteron') { for (i = 0; i < 9; i++) s += fente(-300 + i * 72 + r() * 30, r); for (i = 0; i < 9; i++) s += fente((i < 6 ? -385 - i * 78 : 375 + (i - 6) * 74) - loin() * 30, loin); }
      if (k < 2 && o.carte === 'esteron') { for (i = 0; i < 34; i++) s += galet(-330 + i * 21 + r() * 14, r); for (i = 0; i < 25; i++) s += galet((i < 18 ? -350 - i * 27 : 410 + (i - 18) * 25) - loin() * 14, loin); }
    }
    s += touffe(-118, haut(-118) - 9, 15) + touffe(x1 + 70, haut(x1 + 70) - 7, 17) + touffe(x1 + 78, haut(x1 + 78) - 9, 11);
    var cadre = o.cadre || [-150, -115, 330, 330];
    return '<svg class="qd-scene" viewBox="' + cadre[0] + ' ' + (-cadre[1] - cadre[3]) + ' ' + cadre[2] + ' ' + cadre[3] + '" preserveAspectRatio="xMidYMax meet" style="color:' + (nuit ? mele(o.couleur, '#0c1522', 0.45) : o.couleur) + '" aria-hidden="true"><g transform="scale(1 -1)">' +
      s.replace('@', corps(o.vehicule, { pilote: true, av: cAv, ar: cAr, nuit: nuit })) + '</g></svg>';
  }

  /* une machine entière, en centimètres, y vers le haut. o : { pilote, av, ar (course des roues en cm, + : roue montée) } */
  function corps(id, o) {
    var m = COTES[id], av = o.av || 0, ar = o.ar || 0;
    function r(q, k, y, loin) { return '<g transform="translate(' + (q[0] + (loin ? -7 : 0)) + ' ' + (q[1] + y + (loin ? 4 : 0)) + ')"><g class="qd-roue">' + roue(m.r[k], m.j, m.genre) + '</g>' + (loin ? '<circle r="' + m.r[k] + '" fill="#0e0c09" opacity=".62"/>' : '') + '</g>'; }
    var c = CAISSES[id](), qui = '', q2 = '';
    if (o.pilote) { q2 = pilote(m.bassin, m.main, m.pied, m.epaule); if (id !== 'tarasque') qui = pilote(m.bassin, m.main, m.pied, m.epaule, true); }
    if (id === 'tarasque') c = c.replace('@', q2);
    return r(m.av, 0, av * 0.4, true) + r(m.ar, 1, ar * 0.4, true) + qui + c + (id === 'tarasque' ? '' : q2) + r(m.av, 0, av) + r(m.ar, 1, ar);
  }

  /* tout ce que le menu redessine souvent est posé une fois dans la page, puis repris par <use> ; la livrée suit currentColor */
  function reserve() {
    if (TOUT.reserve) return TOUT.reserve;
    var s = '', k;
    for (k in PLANS) s += '<g id="qd-c-' + k + '">' + plan(k) + '</g>';
    for (k in COTES) s += '<g id="qd-m-' + k + '" transform="scale(1 -1)">' + corps(k, {}) + '</g>';
    return (TOUT.reserve = '<svg class="qd-reserve" width="0" height="0" aria-hidden="true" focusable="false"><defs>' + s + '</defs></svg>');
  }
  /* un morceau de carte : v = [x, y, largeur, hauteur], en unités de 4 m */
  function morceau(id, v) { return '<svg class="qd-plan" viewBox="' + v.map(function (n) { return Math.round(n * 10) / 10; }).join(' ') + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><use href="#qd-c-' + id + '"/></svg>'; }
  /* le cadre de l × h unités le mieux centré sur un point (mètres depuis le coin), sans sortir du carré ; et la place d’un point dans un cadre, en pour cent */
  function cadreSur(x, z, l, h) { return [Math.max(0, Math.min(640 - l, x / 4 - l / 2)), Math.max(0, Math.min(640 - h, z / 4 - h / 2)), l, h]; }
  function dansCadre(v, x, z) { return 'left:' + ((x / 4 - v[0]) / v[2] * 100).toFixed(2) + '%;top:' + ((z / 4 - v[1]) / v[3] * 100).toFixed(2) + '%'; }
  function profil(id, couleur, large) { // la machine seule, de profil. large : le cadre du buggy pour toutes, afin de comparer les tailles
    var m = COTES[id], l = large ? COTES.tarasque.l : m.l, h = large ? COTES.tarasque.h : m.h;
    return '<svg class="qd-profil" viewBox="' + (l[0] - 4) + ' ' + (-h - 4) + ' ' + (l[1] - l[0] + 8) + ' ' + (h + 6) + '" style="color:' + couleur + '" aria-hidden="true"><use href="#qd-m-' + id + '"/></svg>';
  }

  /* la machine au mur du garage, à l’échelle : carreaux de 50 cm, et quelqu’un d’un mètre soixante-quinze debout derrière */
  function fosse(id, couleur) {
    var m = COTES[id], q = MACHINES[id], s = '', x, x0 = m.l[0], x1 = m.l[1], g = id === 'tarasque' ? 8 : -136, c;
    for (x = -150; x <= 150; x += 50) s += 'M' + x + ' 0V-212';
    for (x = 50; x <= 200; x += 50) s += 'M-186 ' + (-x) + 'H186';
    c = 'M' + (x0 + 2) + ' 24V31H' + (x1 - 2) + 'V24';
    return '<svg class="qd-fosse-dessin" viewBox="-180 -208 360 246" aria-hidden="true"><path fill="#ece3cf" d="M-200-240h400V0h-400z"/><path d="' + s + '" stroke="#6b4a33" stroke-opacity=".2" fill="none"/>' +
      '<g fill="#c9b995" transform="translate(' + g + ' 0)"><circle cx="-8" cy="-162" r="12.5"/><path d="M-8-146h16q15 2 16 17l2 42q0 6-5 6t-6-6l-3-32v30l-2 84q0 5-7 5t-8-5l-3-66-3 66q-1 5-8 5t-7-5l-2-84v-30l-3 32q-1 6-6 6t-5-6l2-42q1-15 16-17z"/></g><path d="M' + (g + (id === 'tarasque' ? -138 : 20)) + ' -174.5h' + (id === 'tarasque' ? 118 : 42) + '" stroke="#8a7350" stroke-width="1.6" stroke-dasharray="4 4"/><text x="' + (id === 'tarasque' ? -172 : g + 64) + '" y="' + (id === 'tarasque' ? -182 : -169) + '">1,75\u00a0m</text>' +
      '<path fill="#bca986" d="M-200 0h400v60h-400z"/><path fill="#d3c3a0" d="M-200 0h400v3h-400z"/><g style="color:' + couleur + '"><use href="#qd-m-' + id + '"/></g><path d="' + c + '" fill="none" stroke="#3a2413" stroke-width="2"/><text class="cote" x="' + (x0 + x1) / 2 + '" y="23" text-anchor="middle">' + (q.long / 100).toFixed(2).replace('.', ',') + '\u00a0m</text></svg>';
  }

  /* la transmission vue de dessus. Quelles roues poussent ? [avG, avD, arG, arD], selon le mode et une roue avant en l’air */
  function poussent(id, mode, leve) {
    var q = MACHINES[id], k = q.modes.indexOf(mode) === -1 ? '2rm' : mode;
    return k === '2rm' ? [false, false, true, true] : k === '4rm' ? [!leve, !leve, true, true] : [!leve, true, true, true];
  }
  function transmission(id, mode, leve) {
    var r = poussent(id, mode, leve), av = mode !== '2rm', bAv = mode === 'bloque', bAr = id !== 'tarasque' || mode === 'bloque', s = '';
    function arbre(d, on) { s += '<path class="qd-arbre' + (on ? ' on' : '') + '" d="' + d + '"/>'; }
    function pont(y, on, bloc, existe) {
      if (!existe) { arbre('M44 ' + y + 'H156', false); return; }
      arbre('M44 ' + y + 'H156', on);
      s += bloc ? '<rect class="qd-diff bloc' + (on ? ' on' : '') + '" x="76" y="' + (y - 11) + '" width="48" height="22" rx="7"/><path d="M88 ' + y + 'h24" stroke="#1d1a14" stroke-width="4" stroke-linecap="round"/>' :
        '<circle class="qd-diff' + (on ? ' on' : '') + '" cx="100" cy="' + y + '" r="14"/><path d="M93 ' + (y - 6) + 'l7 6 -7 6M107 ' + (y - 6) + 'l-7 6 7 6" fill="none" stroke="#1d1a14" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>';
    }
    function pneu(x, y, i) {
      var enLAir = leve && i === 0 && av;
      s += '<g class="qd-pneu' + (r[i] ? ' on' : '') + (enLAir ? ' air' : '') + '"><rect x="' + (x - 14) + '" y="' + (y - 27) + '" width="28" height="54" rx="9"/><path d="M' + (x - 14) + ' ' + (y - 14) + 'h28M' + (x - 14) + ' ' + y + 'h28M' + (x - 14) + ' ' + (y + 14) + 'h28"/></g>';
    }
    s += '<path d="M62 22Q100 4 138 22L146 74L140 214Q100 238 60 214L54 74z" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-opacity=".5" stroke-width="2"/>';
    arbre('M100 116V56', av); arbre('M100 150V196', true);
    pont(50, av, bAv, MACHINES[id].modes.length > 1);
    pont(202, true, bAr, true);
    s += '<rect x="78" y="108" width="44" height="46" rx="9" fill="#2b2822" stroke="#8d887c" stroke-width="2"/><path d="M86 120h28M86 131h28M86 142h28" stroke="#8d887c" stroke-width="2.4" stroke-linecap="round"/>';
    pneu(30, 50, 0); pneu(170, 50, 1); pneu(30, 202, 2); pneu(170, 202, 3);
    return '<svg class="qd-boite" viewBox="8 0 184 238" role="img" aria-label="Vue de dessus\u00a0: ' + r.filter(Boolean).length + ' roues poussent">' + s + '</svg>';
  }

  function ic(d) { return '<svg class="qd-ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; }
  var ICONES = {
    missions: ic('<path d="M5 21V4M5 5c4-2.5 7 2 13 0v8c-6 2-9-2.5-13 0"/>'),
    libre: ic('<circle cx="12" cy="12" r="9"/><path d="M15.8 8.2l-2.2 5.4-5.4 2.2 2.2-5.4z"/>'),
    chronos: ic('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M9.5 3h5M18 7l1.5-1.5"/>'),
    garage: ic('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.2"/><path d="M12 3v5.8M12 15.2V21M3 12h5.8M15.2 12H21"/>'),
    reglages: ic('<path d="M4 7h8M18 7h2M4 17h3M13 17h7"/><circle cx="15" cy="7" r="2.6"/><circle cx="10" cy="17" r="2.6"/>'),
    matin: ic('<path d="M3 18h18M7 18a5 5 0 0110 0M12 5v4M4.5 10.5l2 1.5M19.5 10.5l-2 1.5"/>'),
    midi: ic('<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5L7 7M17 17l1.5 1.5M18.5 5.5L17 7M7 17l-1.5 1.5"/>'),
    soir: ic('<path d="M3 18h18M7 18a5 5 0 0110 0M12 4v5M9.5 7l2.5 2.5L14.5 7"/>'),
    nuit: ic('<path d="M20 14.5A8.3 8.3 0 019.5 4a8.3 8.3 0 1010.5 10.5z"/>'),
    beau: ic('<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5L7 7M17 17l1.5 1.5M18.5 5.5L17 7M7 17l-1.5 1.5"/>'),
    voile: ic('<path d="M7 18h10a4 4 0 00.6-7.950A6 6 0 006.2 11.5 3.3 3.3 0 007 18z"/>'),
    humide: ic('<path d="M12 4c3 3.8 5 6.4 5 9a5 5 0 01-10 0c0-2.6 2-5.2 5-9z"/><path d="M3 21c3-1.5 5-1.5 9 0s6 1.5 9 0"/>'),
    pluie: ic('<path d="M7 14h10a3.8 3.8 0 00.5-7.560A6 6 0 006.2 7.7 3.2 3.2 0 007 14zM8 17.5l-1 3M12.5 17.5l-1 3M17 17.5l-1 3"/>'),
    brume: ic('<path d="M4 8h11M18 8h2M4 12h3M10 12h10M4 16h12M19 16h1M7 20h10M8 4h8"/>'),
    cadenas: ic('<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
    des: ic('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 8.5h.01M15.5 15.5h.01M12 12h.01M15.5 8.5h.01M8.5 15.5h.01" stroke-width="2.8"/>'),
    passer: ic('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M1.5 9.5L4 12l-2.5 2.5M22.5 9.5L20 12l2.5 2.5M11 18.5h2"/>'),
    coche: ic('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    croix: ic('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>'),
    plus: ic('<path d="M12 5v14M5 12h14"/>'),
    fleche: ic('<path d="M9 5l7 7-7 7"/>'),
    retour: ic('<path d="M15 5l-7 7 7 7"/>')
  };

  /* ================================================================
   * 5. Les écrans du menu
   * ================================================================ */
  /* Photos prises dans le jeu : img/quad-<nom>.webp (800 px de large, 60 Ko au plus chacune, 120 pour l’affiche ; inscrites aussi dans LEGERS de sw.js).
     « tuile » (360 × 360) ne sert qu’à l’accueil de l’appli (quad.css). N’inscrire ici que les fichiers qui existent : un nom absent est remplacé par son dessin.
     « affiche » se prend en hauteur, 800 × 1 200 : le titre et du ciel dans le quart du haut, la machine et son pilote aux deux
     tiers de la largeur, entre 30 et 56 % de la hauteur (téléphone couché, on ne voit que cette bande : object-position, quad.css), rien d’important plus bas : le texte et la grande touche y sont. Terrains et
     machines : 800 × 450, sujet au milieu ; le nom d’un terrain couvre le bas de son image. */
  var IMAGES = ['tuile', 'affiche', 'barnabe', 'esterel', 'esteron', 'sanglier', 'grillon', 'sauterelle', 'tarasque'];
  mod.IMAGES = IMAGES;

  var ASTUCES = [
    'Engagez les quatre roues avant l’obstacle, pas dedans.',
    'Une roue tourne dans le vide\u00a0? Bloquez, sa voisine se remet à pousser.',
    'Dans la boue, gardez les gaz\u00a0: une fois lancée, la machine en sort toujours.',
    'En descente raide, la gamme courte freine mieux que les freins.',
    'Posez les roues sur le haut des pierres, jamais entre.',
    'Dans un gué, une allure régulière garde l’eau devant la machine.',
    'Le relief est le vrai, mesuré au laser depuis un avion.',
    'Le câble du treuil travaille mieux avec un filet de gaz.',
    'Votre pilote se penche toujours vers le haut de la pente.',
    'De retour sur la piste, un appui long sur 4RM ramène en 2RM.'
  ];
  function astucesDe(v) { return v && MACHINES[v].modes.length < 2 ? ASTUCES.filter(function (t) { return !/4RM|quatre roues|Bloquez|courte|treuil/.test(t); }) : ASTUCES; }      // pas de bouton que la machine n’a pas
  var AIDES = [['assiste', 'Assistée', 'Le pilote se penche seul, la machine garde son calme, et l’on vous souffle le bon bouton au bon moment.'],
    ['normal', 'Normale', 'Le pilote se penche seul. La machine ne retient que le tête-à-queue et la culbute en arrière\u00a0: braquée trop fort, elle se couche.'],
    ['realiste', 'Réaliste', 'Gaz et freins bruts. C’est la vraie machine, avec ses colères.']];
  var MODES = [['2rm', '2RM', 'deux roues motrices'], ['4rm', '4RM', 'quatre roues motrices'], ['bloque', 'BLOC', 'différentiels bloqués']];
  var MOTS = { // ce que dit le schéma de transmission, selon la machine et le mode ; « air » : une roue avant décollée
    seul: 'Les deux roues arrière sont sur le même essieu\u00a0: elles poussent toujours ensemble. L’avant ne fait que diriger. Simple, léger, parfait sur la piste.',
    '2rm': 'L’arrière pousse, l’avant dirige. La direction est légère\u00a0: c’est le mode des pistes.',
    '4rm': 'L’avant tire pendant que l’arrière pousse. À engager avant la montée, la boue ou les cailloux.',
    bloque: 'Sur un même essieu, les deux roues sont obligées de tourner ensemble. La direction devient lourde\u00a0: débloquez dès que c’est passé.',
    '2rm-air': 'L’avant ne sert qu’à diriger\u00a0: une roue en l’air n’y change rien, mais l’arrière est seul pour pousser.',
    '4rm-air': 'La roue en l’air tourne dans le vide, et sa voisine ne tire plus. C’est là qu’on bloque.',
    'bloque-air': 'La roue en l’air tourne avec sa voisine\u00a0: celle qui touche tire encore, et la machine passe.'
  };

  /* V : où l’on est. sur : la question posée sur place ('arreter', 'passer', 'neuve'…) ; quand et touche : la dernière page ouverte et le dernier toucher suivi ;
     code, de, lien : une invitation à « Rouler ensemble », qui la fait, et si elle attend encore */
  var V = { vue: 'accueil', onglet: 'missions', mission: null, cible: null, chapitre: '', erreur: '', y: 0, bilan: '', racine: null, el: null, ctx: null, prog: null, machine: '', mode: '4rm', leve: false, qui: 'seul', noms: null, code: '', de: '', lien: false, efface: '', sur: '', quand: 0, touche: null };
  /* D : téléchargement et départ. w : la dernière pesée (voir peser) ; effort : ce qu’il y avait à prendre au premier essai, deja : ce qui en est arrivé avant celui-ci ;
     avant : le joueur a préféré la version d’avant, jusqu’à la fermeture de l’appli ; demande : le téléphone a déjà répondu pour ses capteurs */
  var D = { w: null, muet: false, pesee: 0, attend: null, fois: 0, refus: false, demande: false, avant: false, occupe: false, lance: false, pret: false, manque: null, part: 0, txt: '', effort: 0, deja: 0, recu: 0, total: 0, stop: null, accord: null, tout: false, toutRecu: 0, toutTotal: 0, toutStop: null, erreurTout: '' };
  var esc = function (s) { return GG.esc(s); };

  function son(n, o) { try { GG.sfx.play(n, o); } catch (e) {} }
  function vibre(n) { try { GG.haptic(n); } catch (e) {} }
  function mo(o) { return GG.sim.quadCharge.mo(o); }
  function pluriel(n, un, des) { return n + '\u00a0' + (n > 1 ? des : un); }
  function deuxChiffres(n) { return (n < 10 ? '0' : '') + n; }
  function duree(s) { s = Math.round(s); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? h + '\u00a0h\u00a0' + deuxChiffres(m) : m ? m + '\u00a0min\u00a0' + deuxChiffres(s % 60) : s + '\u00a0s'; }
  function chrono(t) { var c = Math.round(t * 100), m = Math.floor(c / 6000); c -= m * 6000; return (m ? m + '\u00a0min\u00a0' + deuxChiffres(Math.floor(c / 100)) : String(Math.floor(c / 100))) + ',' + deuxChiffres(c % 100) + (m ? '' : '\u00a0s'); }
  function secondes(t) { return t === Math.floor(t) && t < 60 ? t + '\u00a0s' : chrono(t); }
  function distance(m) { return m < 1000 ? Math.round(m) + '\u00a0m' : String((m / 1000).toFixed(m < 99500 ? 1 : 0)).replace('.', ',') + '\u00a0km'; }
  function metres(n) { return (n < 1000 ? String(n) : Math.floor(n / 1000) + '\u202f' + ('00' + n % 1000).slice(-3)) + '\u00a0m'; }
  function heureTxt(h) { var m = Math.round(h % 1 * 60); return Math.floor(h) + '\u00a0h' + (m ? '\u00a0' + deuxChiffres(m) : ''); }
  function de(nom) { return (/^[aeiouyhâàéèêëîïôöùûü]/i.test(nom) ? 'd’' : 'de ') + nom; }
  function teinteDe(v) { var c = V.prog.couleurs[v]; return V.livree && c === MACHINES[v].couleur ? V.livree : c; }      // V.livree : la couleur prêtée le temps d’une sortie ensemble, à qui n’a jamais choisi la sienne
  function imageOu(nom, repli, cls) { return IMAGES.indexOf(nom) === -1 ? repli : '<img class="qd-photo ' + (cls || '') + '" src="img/quad-' + nom + '.webp" alt="" decoding="async">'; }
  function premierePhrase(t) { var x = /^[\s\S]*?[.!?…](?=\s|$)/.exec(t); return x ? x[0] : t; }
  function etoiles(e, dit) { return '<span class="qd-eto" role="img" aria-label="' + (dit || pluriel(e.filter(Boolean).length, 'étoile', 'étoiles') + ' sur 3') + '">' + e.map(function (x) { return '<i class="' + (x ? 'ok' : '') + '">★</i>'; }).join('') + '</span>'; }
  function etoilesListe(id) { return V.prog.m[id] ? V.prog.m[id].e : [0, 0, 0]; }
  var RETOUR = '<button type="button" class="qd-retour" data-a="retour">' + ICONES.retour + 'Retour</button>';
  function option(on, geste, cle, v, h) { return '<button type="button" class="' + (on ? 'on' : '') + '" aria-pressed="' + on + '" data-a="' + geste + '" data-c="' + cle + '" data-v="' + v + '">' + h + '</button>'; }
  function segments(cle, l, v, geste, dessins) { // l : [valeur, mot], et l’icône de chaque choix dans « dessins »
    return '<div class="qd-seg' + (dessins ? ' dessin' : '') + '" role="group">' + l.map(function (x, i) {
      return option(x[0] === v, geste || 'regle', cle, x[0], (dessins ? dessins[i] : '') + '<span>' + x[1] + '</span>');
    }).join('') + '</div>';
  }
  function bascule(cle, titre, txt, v, geste) {
    return '<button type="button" class="qd-bascule" role="switch" aria-checked="' + !!v + '" data-a="' + (geste || 'bascule') + '" data-c="' + cle + '"><span><b>' + titre + '</b>' + (txt ? '<small>' + txt + '</small>' : '') + '</span><i class="' + (v ? 'on' : '') + '"></i></button>';
  }
  function go(txt, geste, valeur, sous) { return '<button type="button" class="qd-go" data-a="' + geste + '"' + (valeur ? ' data-v="' + valeur + '"' : '') + '><b>' + txt + '</b>' + (sous ? '<small>' + sous + '</small>' : '') + '</button>'; }
  function bas(h, large) { return '<div class="qd-bas' + (large ? ' large' : '') + '">' + (V.erreur ? '<p class="error qd-erreur" role="alert">' + esc(V.erreur) + '</p>' : '') + h + '</div>'; }
  function lien(txt, geste) { return '<button type="button" class="btn link" data-a="' + geste + '">' + txt + '</button>'; }
  function liens(h) { return '<div class="qd-liens">' + h + '</div>'; }
  /* une question posée sur place, sous le pouce ; la réponse qui efface est à gauche, loin du lien que l’on vient de toucher */
  function question(txt, oui, geste, non) { return '<div class="qd-sur" role="group" aria-label="Confirmer"><p role="alert">' + txt + '</p><div><button type="button" class="btn danger" data-a="' + geste + '">' + oui + '</button><button type="button" class="btn" data-a="non">' + non + '</button></div></div>'; }
  function refus() { return SEANCE ? '<p class="qd-mot alerte">Ce téléphone refuse d’enregistrer (plus de place, ou navigation privée). Vos étoiles comptent jusqu’à la fermeture de l’appli.</p>' : ''; }

  /* une punaise au bon endroit de la carte */
  function punaise(v, x, z, cls, txt) { return '<i class="qd-punaise ' + (cls || '') + '" style="' + dansCadre(v, x, z) + '">' + (txt || '') + '</i>'; }
  function vignette(m) { var v = cadreSur(m.ici[0], m.ici[1], 150, 150); return '<span class="qd-vignette">' + morceau(m.carte, v) + punaise(v, m.ici[0], m.ici[1]) + '</span>'; }
  function affiche(o) { // ciel de l’heure, horizon vrai du terrain, machine sur son sol ; casque : la couleur de celui qui conduit
    return '<div class="qd-decor" style="background:' + ciel(o.heure, o.meteo) + (o.casque ? ';--qd-casque:' + o.casque : '') + '"><svg class="qd-lointain" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + astre(o.heure, o.meteo) + lointains(o.carte, o.heure, o.meteo, 455) + '</svg>' +
      scene({ carte: o.carte, heure: o.heure, meteo: o.meteo, vehicule: o.vehicule, couleur: teinteDe(o.vehicule), cadre: o.vehicule === 'tarasque' ? [-190, -150, 380, 400] : [-150, -120, 300, 330] }) + (o.meteo && o.meteo.pluie > 0.25 ? '<i class="qd-pluie"></i>' : o.meteo && o.meteo.visibilite < 5000 ? '<i class="qd-brume"></i>' : '') + '</div>';
  }
  /* un casque par joueur, toujours de la même couleur : on se retrouve d’un coup d’œil, de la liste des prénoms au podium. Le prénom est toujours à côté */
  var CASQUES = ['#ea7a3f', '#8fae66', '#4f9ab1', '#e8bc52', '#c65341', '#9f95c9'];
  function casque(i) { return '<svg class="qd-casque" viewBox="-20 -19 44 36" style="--qd-casque:' + CASQUES[i % CASQUES.length] + '" aria-hidden="true"><g transform="scale(1 -1)">' + tete([0, 0]) + '</g></svg>'; }
  function leTerrain(c) { return (c === 'barnabe' ? '' : 'l’') + CARTES[c].court; }

  /* ce qu’il reste à télécharger pour un départ : n en octets (-1 : pas encore pesé) ; avant : ce n’est qu’une mise à jour, la version d’avant est entière */
  function reste(carte, machines) {
    var w = D.w, n = 0, avant = true;
    if (!w || !w.cartes[carte]) return { n: -1, avant: false };
    [{ manquants: w.base, avant: w.baseAvant }, w.communs, w.cartes[carte]].concat((machines || []).map(function (v) { return w.machines[v]; })).forEach(function (x) { if (x && x.manquants) { n += x.manquants; avant = avant && !!x.avant; } });
    return { n: n, avant: n > 0 && avant };
  }
  function manquePour(carte, machines) { return reste(carte, machines).n; }
  function horsLigne() { return root.navigator.onLine === false; }
  function sansPlace() { return GG.sim.charge.plein() || GG.sim.quadCharge.plein(); } // ce téléphone ne garde rien : on roule, mais il faudra tout reprendre la prochaine fois
  /* un téléphone qui garde les terrains ne les télécharge qu’une fois. Plein, il ne le promet nulle part */
  function uneFois() { return sansPlace() ? '' : ', une seule fois'; }
  function ensuite() { return sansPlace() ? 'Ce téléphone ne peut pas garder les terrains.' : 'Ensuite, tout marche sans Internet pour cette sortie.'; }
  /* « Chacun son tour » : une manche où quelqu’un a déjà roulé attend ses joueurs. Sans aucun passage, il n’y a rien à reprendre, ni à perdre */
  function enCours() { var m = V.prog.tour.manche; return m && m.res.length ? m : null; }
  /* Une mission coupée net (le téléphone a fermé la page) : à chaque porte, le jeu range où l’on en est (js/sim/quad-jeu.js), et l’efface à la fin. Une heure durant, l’affiche propose d’y revenir */
  function coupee() {
    try {
      var x = JSON.parse(root.localStorage.getItem('gg-quad-mission')), g = x.g, m = laMission(x.m), n = +g.passage;
      return m && Math.abs(Date.now() - x.t) < 36e5 && n > 0 && n < x.n && g.etats.length === x.n && g.reprise ? { m: m, g: g, a: PERMIS.aide.indexOf(x.a) < 0 ? V.prog.reglages.aide : x.a, dit: 'Porte ' + (n + 1) + ' sur ' + x.n } : null;
    } catch (e) { return null; }
  }
  function enjeu() { // la carte et les machines du départ que propose la page où l’on est
    var m = V.vue === 'fiche' ? V.mission : null, t = V.prog.tour, h = V.prog.chrono;
    if (!m && (V.vue === 'passe' || V.onglet === 'chronos' && V.qui === 'tour')) return (h = V.vue === 'passe' ? t.manche : enCours()) ? [leParcours(h.c).carte, [h.v]] : [leParcours(t.parcours).carte, [t.vehicule]];
    if (!m && V.onglet === 'chronos') return [leParcours(h.parcours).carte, [h.vehicule]];
    if (!m && V.onglet === 'libre') return [V.prog.libre.carte, [V.prog.libre.vehicule]];
    m = m || (coupee() || {}).m || suggestion(V.prog);
    return [m.carte, [m.vehicule].concat(m.avec || [])];
  }
  function poidsTxt() { // sous la grande touche de l’affiche : ce qu’elle ne dit pas elle-même
    var e = enjeu(), q = reste(e[0], e[1]);
    if (q.n < 0) return D.muet && horsLigne() ? 'Hors ligne\u00a0: les terrains se téléchargent avec Internet' + uneFois() + '.' : '';
    if (q.n) return horsLigne() ? 'Le terrain se télécharge avec Internet' + uneFois() + '.' : q.avant ? 'La version d’avant est toujours là, si vous préférez.' : ensuite();
    return sansPlace() ? 'Prêt pour aujourd’hui. Ce téléphone ne peut pas garder le terrain.' : 'Tout est sur ce téléphone' + (D.w.base + D.w.reste ? ' pour cette sortie' : '') + '\u00a0: jouable sans Internet.';
  }

  /* ---------- l’accueil : l’affiche, puis le carnet de route ---------- */
  function vueMissions() {
    var p = V.prog, g = coupee(), m = g ? g.m : suggestion(p), t = totalEtoiles(p), neuf = !p.sorties && !t, o = chapitresOuverts(p), deja = p.m[m.id], c = MACHINES[m.vehicule];
    if (!V.chapitre) V.chapitre = m.chapitre;
    return '<section class="qd-affiche' + (V.erreur ? ' panne' : '') + '">' + imageOu('affiche', affiche(m)) + '<i class="qd-voile"></i>' +
      '<div class="qd-titre"><h2>Crampons</h2><p>Quads et buggys 4×4, <br>sur le vrai relief</p></div><span class="qd-total" aria-label="' + pluriel(t, 'étoile', 'étoiles') + ' sur ' + MISSIONS.length * 3 + '"><b>' + t + '\u00a0★</b><small>sur\u00a0' + MISSIONS.length * 3 + '</small></span>' +
      '<div class="qd-affiche-bas"><small>' + (g ? 'Mission interrompue' : neuf ? 'Pour commencer' : !deja ? 'À suivre' : ['Pour le plaisir', 'Il reste une étoile à prendre', 'Il reste deux étoiles à prendre', 'On y retourne'][3 - deja.e[0] - deja.e[1] - deja.e[2]]) + '</small><b>' + m.nom + '</b>' +
      // après un ennui, la phrase qui l’explique prend la place de la présentation : la grande touche ne bouge pas
      (V.erreur ? '<p class="error qd-erreur" role="alert">' + esc(V.erreur) + '</p>' : '<p>' + (g ? 'Vous repartez de la dernière porte passée.' : premierePhrase(m.texte)) + '</p>') + (g ? go('Reprendre', 'reprise', '', sousGo(g.dit)) : go('En route', 'partir', m.id, sousGo())) +
      '<div class="qd-pied"><span>' + c.court + ' · ' + m.minutes + '\u00a0min</span><button type="button" data-a="' + (g ? 'oublier">Oublier' : 'fiche" data-v="' + m.id + '">Voir la mission') + '</button></div><p class="qd-poids">' + poidsTxt() + '</p></div></section>' +
      '<div class="qd-suite">' + refus() + '<div class="qd-garder">' + carteSuite() + '</div>' + (enCours() ? carteManche() : '') + '<button type="button" class="qd-ensemble" data-a="ensemble">' + ICONES.ensemble + '<span><b>À plusieurs</b><small>Chacun sur son téléphone, ou chacun son tour.</small></span>' + ICONES.fleche + '</button>' +
      '<h3>Le carnet de route</h3><div class="qd-route">' + CHAPITRES.map(function (q, i) { return chapitre(q, i, !!o[q.id], m); }).join('') + '</div>' +
      (p.sorties ? '<p class="qd-compteur">' + pluriel(p.sorties, 'sortie', 'sorties') + ' · ' + distance(p.km * 1000) + ' parcourus</p>' : '') + '</div>';
  }
  /* Après la première sortie, et une seule fois : garder le reste du jeu, son poids dit d’avance. Safari ne dit jamais si la connexion est comptée :
     sans un oui, rien ne part tout seul (docs/JEUX-3D.md, § 4.1). Le refus est retenu ; les réglages le proposent toujours. Tant que le jeu lui-même
     n’est pas là (un iPhone a fait le ménage), une seule demande à la fois : celle de la grande touche. */
  function carteSuite() {
    var p = V.prog, w = D.w, n = w ? w.base + w.reste : 0, l;
    if (D.tout) return '<div class="qd-mot">' + fin('jauge') + '</div>';
    if ((l = fin('question'))) return l;
    if (V.finDite) return '';                                  // une question à la fois : l’autre attendra le retour de la prochaine sortie
    if (n < 5e5 || w.base || !p.sorties || p.vus['suite-non'] || p.vus['suite-oui'] && !D.erreurTout || horsLigne() || sansPlace() || GG.sim.charge.connexionLibre()) return '';
    l = Object.keys(CARTES).filter(function (c) { return w.cartes[c] && w.cartes[c].manquants; }).map(leTerrain);
    return '<div class="qd-mot"><p><b>Garder aussi ' + (l.length ? enumere(l) : 'les autres machines') + '\u00a0?</b><br>' + mo(n) + ' à télécharger, une seule fois' + (l.length ? ', machines comprises' : '') + '. Ensuite, tout se joue sans Internet.</p>' + (D.erreurTout ? '<p class="error qd-erreur">' + esc(D.erreurTout) + '</p>' : '') +
      '<div><button type="button" class="btn" data-a="garder">' + (D.erreurTout ? 'Réessayer' : 'Oui, garder') + '</button><button type="button" class="btn link" data-a="garder-non">Non merci</button></div></div>';
  }
  function chapitre(q, i, ouvert, suite) {
    var l = MISSIONS.filter(function (m) { return m.chapitre === q.id; }), deplie = V.chapitre === q.id, e = etoilesDuChapitre(V.prog, q.id), il = q.etoiles - totalEtoiles(V.prog);
    return '<section class="qd-chap' + (deplie ? ' on' : '') + (ouvert ? '' : ' clos') + (e === l.length * 3 ? ' plein' : '') + '"><button type="button" class="qd-chap-t" data-a="chapitre" data-v="' + q.id + '" aria-expanded="' + deplie + '"><i>' + (ouvert ? i + 1 : ICONES.cadenas) + '</i><span><b>' + q.nom + '</b><small>' +
      (ouvert ? pluriel(l.length, 'mission', 'missions') : 'S’ouvre avec ' + q.etoiles + '\u00a0étoiles') + '</small></span><em>' + (ouvert ? e + '<small>/' + l.length * 3 + '\u00a0★</small>' : '') + '</em>' + ICONES.fleche + '</button>' +
      (!deplie ? '' : '<p class="qd-chap-tx">' + q.txt + '</p>' + (ouvert ? '<ol>' + l.map(function (m) { return etape(m, m === suite); }).join('') + '</ol>' :
        '<ul class="qd-apercu">' + l.map(function (m) { return '<li>' + m.nom + '</li>'; }).join('') + '</ul><div class="qd-verrou"><p>Il vous manque <b>' + pluriel(il, 'étoile', 'étoiles') + '</b>. Les étapes d’avant apprennent les gestes qui servent ici\u00a0: le plus simple est d’y passer d’abord.</p>' +
        '<button type="button" class="btn" data-a="ouvrir" data-v="' + q.id + '">L’ouvrir quand même</button></div>')) + '</section>';
  }
  function etape(m, suite) {
    var e = etoilesListe(m.id);
    return '<li class="' + (suite ? 'suite ' : '') + (e[0] ? 'faite' : '') + '"><button type="button" class="qd-etape" data-a="fiche" data-v="' + m.id + '">' + vignette(m) + '<span class="qd-etape-tx"><b>' + m.nom + '</b><small>' + MACHINES[m.vehicule].court + ' · ' + CARTES[m.carte].court + ' ·\u00a0' + m.minutes + '\u00a0min</small>' +
      etoiles(e) + '</span>' + ICONES.fleche + '</button></li>';
  }

  /* ---------- la fiche d’une mission ---------- */
  function vueFiche() {
    var m = V.mission, q = leChapitre(m.chapitre), l = MISSIONS.filter(function (x) { return x.chapitre === m.chapitre; }), v = cadreSur(m.ici[0], m.ici[1], 300, 190), e = etoilesListe(m.id), x = V.prog.m[m.id], c = MACHINES[m.vehicule], h = [];
    h.push(RETOUR + '<div class="qd-fiche"><div><div class="qd-carte" style="aspect-ratio:300/190">' + morceau(m.carte, v) + punaise(v, m.ici[0], m.ici[1], 'ici') +
      '<span class="qd-lieu">' + m.lieu + '<small>' + CARTES[m.carte].nom + '</small></span><span class="qd-echelle" style="width:' + (125 / 300 * 100).toFixed(1) + '%">500\u00a0m</span></div>');
    h.push('<div class="qd-entete"><small>' + q.nom + ', ' + (l.indexOf(m) + 1) + ' sur ' + l.length + '</small><h2>' + m.nom + '</h2><p>' + m.texte + '</p></div></div><div>');
    h.push('<ul class="qd-obj">' + m.objectifs.map(function (t, i) { return '<li class="' + (e[i] ? 'ok' : '') + '"><i aria-hidden="true">★</i><span>' + t + '</span>' + (e[i] ? '<small>gagnée</small>' : '') + '</li>'; }).join('') + '</ul>' +
      (x && x.t ? '<p class="qd-mieux">Votre meilleur temps\u00a0: <b>' + chrono(x.t) + '</b>' + (x.o ? ', temps d’or battu' : '') + '</p>' : ''));
    h.push('<div class="qd-monture">' + profil(m.vehicule, teinteDe(m.vehicule)) + '<span><b>' + c.nom + '</b><small>' + c.genre + '</small><small>' + heureTxt(m.heure) + ', ' + CIELS[m.ciel].nom.toLowerCase() + '</small></span></div>');
    h.push(blocAide() + '</div></div>');                        // le conseil du moniteur se lit pendant le chargement (fondVoile)
    return h.join('') + bas(go('En route', 'partir', m.id, sousGo()));
  }
  /* la petite ligne de la grande touche : le poids à télécharger s’il en manque, sinon ce que la page a à dire */
  function poidsGo() {
    var e = enjeu(), q = reste(e[0], e[1]), h = fin('apres', e[0], e[1]);      // h : la haute finesse qui suivra, si le joueur l’a voulue
    if (q.n <= 0 || q.avant && D.avant) return (V.sinon || '') + (h ? (V.sinon ? ' · ' : '') + 'puis ' + mo(h) + ' en fond' : '');
    return horsLigne() ? 'Hors ligne\u00a0: il manque ' + mo(q.n) : (q.avant ? 'Mise à jour\u00a0: ' + mo(q.n) : mo(q.n) + ' à télécharger') + (h ? ', puis ' + mo(h) + ' en fond' : q.avant ? '' : uneFois());
  }
  function sousGo(sinon) { V.sinon = sinon || ''; return '<span class="qd-poids-go">' + poidsGo() + '</span>'; }
  function blocAide() {
    var a = V.prog.reglages.aide, t = '';
    AIDES.forEach(function (x) { if (x[0] === a) t = x[2]; });
    return '<div class="qd-regle"><b>Aide à la conduite</b>' + segments('aide', AIDES, a) + '<p>' + t + '</p></div>';
  }

  /* ---------- la sortie libre ---------- */
  var ENTIER = [0, 0, 640, 640];                                /* tout le terrain, 2 560 m de côté */
  /* les franchissements du terrain, comme sur la carte du jeu : un losange creux s’il reste à faire, plein s’il est réussi ; dessous, le plus proche du départ */
  function estFranchi(carte, i) { return (V.prog.franchis[carte] || '').charAt(i) === '1'; }
  function losange(fait, ou) { return '<i class="qd-defi' + (fait ? ' ok' : '') + '"' + (ou ? ' style="' + ou + '"' : '') + ' aria-hidden="true"></i>'; }
  function losanges(carte, d) { // sur la carte entière ; trop près d’une punaise de départ, il se met à côté d’elle, du bon côté
    return FRANCHIS[carte].map(function (q, i) {
      var p = null, s = 0, m = 1e9;
      DEPARTS[carte].forEach(function (t) { var x = q[1] - t[2], z = q[2] - t[3], a = Math.sqrt(x * x + z * z), e = t === d ? 21 : 16; if (a < e * 7 && a < m) { m = a; p = t; s = e; } });
      return losange(estFranchi(carte, i), !p ? dansCadre(ENTIER, q[1], q[2]) : dansCadre(ENTIER, p[2], p[3]) + ';margin:' + ((m < 5 ? -0.6 : (q[2] - p[3]) / m) * s - 5.5).toFixed(1) + 'px 0 0 ' + ((m < 5 ? 0.8 : (q[1] - p[2]) / m) * s - 5.5).toFixed(1) + 'px');
    }).join('');
  }
  function leProche(carte, d) {
    var q = null, loin = 1e9;
    FRANCHIS[carte].forEach(function (f, i) { var x = f[1] - d[2], z = f[2] - d[3], a = Math.sqrt(x * x + z * z); if (a < loin && !estFranchi(carte, i)) { loin = a; q = f; } });
    return !q ? '' : '<p class="qd-defis">' + losange(false) + '<span>Le plus proche : <b>' + q[0].charAt(0).toLowerCase() + q[0].slice(1) + '</b>, ' + (loin < 60 ? 'juste à côté' : 'à\u00a0' + metres(Math.round(loin / 10) * 10)) + '</span></p>';
  }
  /* le départ : on touche la carte, le lieu le plus proche est choisi ; ou les flèches, d’ouest en est */
  function choixDepart(carte, d) {
    var l = DEPARTS[carte], i = l.indexOf(d);
    function fleche(pas, vers, icone) { return '<button type="button" data-a="pas" data-v="' + pas + '" aria-label="Départ\u00a0: ' + d[1] + '. Plus à l’' + vers + '\u00a0: ' + l[(i + pas + l.length) % l.length][1] + '">' + icone + '</button>'; }
    // le nom au-dessus de la carte : le pouce qui la touche ne le cache pas
    return '<div class="qd-ou"><div class="qd-pas">' + fleche(-1, 'ouest', ICONES.retour) + '<p><b>' + d[1] + '</b><small>' + metres(d[4]) + ' d’altitude</small></p>' + fleche(1, 'est', ICONES.fleche) + '</div>' +
      '<div class="qd-carte" data-a="lieu" aria-hidden="true">' + morceau(carte, ENTIER) + losanges(carte, d) + l.map(function (x) { return punaise(ENTIER, x[2], x[3], x === d ? 'ici' : 'la'); }).join('') + '</div>' + leProche(carte, d) + '</div>';
  }
  function choixMachine(v, permis, geste) {
    return '<div class="qd-machines n' + permis.length + '" role="group">' + permis.map(function (k) {
      return option(k === v, geste, 'vehicule', k, profil(k, teinteDe(k), true) + '<span>' + MACHINES[k].court + '</span>');
    }).join('') + '</div>';
  }
  function choixTerrain(v, geste) {
    return '<div class="qd-terrains" role="group">' + Object.keys(CARTES).map(function (k) {
      return option(k === v, geste, 'carte', k, imageOu(k, morceau(k, [90, 90, 460, 330])) + '<span>' + CARTES[k].court + '</span>' + fin('signe', k));
    }).join('') + '</div>';
  }
  function choixCouleur(v) {
    var t = teinteDe(v);
    return '<div class="qd-couleurs" role="group">' + COULEURS.map(function (c) {
      return '<button type="button" class="' + (c[0] === t ? 'on' : '') + '" aria-pressed="' + (c[0] === t) + '" aria-label="' + c[1] + '" data-a="couleur" data-c="' + v + '" data-v="' + c[0] + '"><i style="background:' + c[0] + '"></i></button>';
    }).join('') + '</div>';
  }
  function trouves(k) { // les franchissements remarqués d’un terrain : ce qu’il reste à y faire
    var n = (V.prog.franchis[k] || '').split('1').length - 1, t = FRANCHIS[k].length;
    return n >= t ? 'Ses ' + t + ' franchissements sont à vous.' : n ? pluriel(n, 'franchissement', 'franchissements') + ' sur ' + t + '.' : t + ' franchissements à trouver.';
  }
  function vueLibre() {
    var l = V.prog.libre, c = CARTES[l.carte], d = leDepart(l.carte, l.depart), me = meteoDe(l.ciel);
    return '<div class="qd-page"><div class="qd-tete"><h2>Sortie libre</h2><button type="button" class="btn small" data-a="hasard">' + ICONES.des + 'Au hasard</button></div><div class="qd-deux"><div>' +
      '<div class="qd-carton">' + affiche({ carte: l.carte, heure: l.heure, meteo: me, vehicule: l.vehicule }) + '<i class="qd-voile"></i></div>' +
      '<h3>Terrain</h3>' + choixTerrain(l.carte, 'libre') + '<p class="qd-note">' + c.txt + ' <b>' + trouves(l.carte) + '</b></p>' + fin('touche', l.carte) +
      '<h3>Départ</h3>' + choixDepart(l.carte, d) + '</div><div>' +
      '<h3>Véhicule</h3>' + choixMachine(l.vehicule, QUATRE, 'libre') + '<h3>Couleur</h3>' + choixCouleur(l.vehicule) +
      '<h3>Heure</h3>' + segments('heure', HEURES, l.heure, 'libre', HEURES.map(function (h) { return ICONES[h[1].toLowerCase()]; })) +
      '<h3>Temps</h3>' + segments('ciel', Object.keys(CIELS).map(function (k) { return [k, CIELS[k].court]; }), l.ciel, 'libre', Object.keys(CIELS).map(function (k) { return ICONES[k]; })) + '</div></div></div>' +
      bas(go('En route', 'balade', '', sousGo()));
  }

  /* ---------- les chronos, seul ou chacun son tour ---------- */
  function vueChronos() {
    return '<div class="qd-page"><div class="qd-tete"><h2>Chronos</h2></div><div class="qd-seg qd-qui" role="group">' + [['seul', 'Seul'], ['tour', 'Chacun son tour']].map(function (x) {
      return '<button type="button" class="' + (V.qui === x[0] ? 'on' : '') + '" aria-pressed="' + (V.qui === x[0]) + '" data-a="qui" data-v="' + x[0] + '"><span>' + x[1] + '</span></button>';
    }).join('') + '</div>' + (V.qui === 'tour' ? tourReglage() : chronoSeul());
  }
  function recordTxt(id, court) { var c = V.prog.chronos[id]; return c ? (court ? '' : MACHINES[c.v].court + (c.q ? ', ' + esc(c.q) : '') + ' · ') + chrono(c.t) : 'Aucun temps'; }
  function tempsDe(m, r, neuf) { // les temps d’un parcours, machine par machine ; neuf : celle qui vient de rouler
    return '<ul class="qd-temps">' + m.permis.filter(function (v) { return r.d[v]; }).sort(function (a, b) { return r.d[a] - r.d[b]; }).map(function (v) { return '<li class="' + (v === neuf ? 'on' : '') + '"><span>' + MACHINES[v].court + '</span><b>' + chrono(r.d[v]) + '</b></li>'; }).join('') + '</ul>';
  }
  function chronoSeul() {
    var h = V.prog.chrono, c = V.prog.chronos[h.parcours], m = leParcours(h.parcours);
    function liste(titre, filtre) {
      return '<h3>' + titre + '</h3><div class="qd-parcours">' + PARCOURS.filter(filtre).map(function (x) {
        var on = x.id === h.parcours, r = V.prog.chronos[x.id];
        return '<section class="' + (on ? 'on' : '') + '"><button type="button" class="qd-etape" data-a="chrono" data-c="parcours" data-v="' + x.id + '" aria-expanded="' + on + '">' + vignette(x) + '<span class="qd-etape-tx"><b>' + x.nom + '</b><small>' + CARTES[x.carte].court + (r ? ' · ' + MACHINES[r.v].court : '') + '</small><strong class="' + (r ? '' : 'rien') + '">' + (r ? chrono(r.t) : 'Aucun temps') + '</strong></span></button>' +
          (!on ? '' : '<div class="qd-parcours-plus">' + choixMachine(h.vehicule, x.permis, 'chrono') +
            (r ? tempsDe(x, r) +
              (r.f ? bascule('fantome', 'Rouler avec le fantôme', 'Le meilleur passage' + (r.q ? ', celui ' + de(esc(r.q)) + ',' : '') + ' roule avec vous.', h.fantome, 'fantome') : '') : '<p class="qd-note">Le premier passage fera le record. Revenez ensuite par cette page\u00a0: son fantôme roulera avec vous.</p>') + '</div>') + '</section>';
      }).join('') + '</div>';
    }
    return '<p class="qd-note">Ici, tout est ouvert. Une faute ajoute cinq secondes, une porte manquée dix, quinze dans une chicane.</p><div class="qd-deux"><div>' + liste('Spéciales', function (x) { return x.chapitre === 'chronos'; }) + '</div><div>' + liste('Zones de trial', function (x) { return x.chapitre === 'trial'; }) + '</div></div></div>' +
      bas(go('En route', 'chronometrer', '', sousGo(c ? 'À battre\u00a0: ' + chrono(c.t) : m.nom)));
  }
  function noms() {
    if (!V.noms) {
      V.noms = V.prog.tour.noms.slice();
      if (!V.noms.length) { try { V.noms = [propre((JSON.parse(root.localStorage.getItem('gg-profil') || '{}') || {}).nom, 14)]; } catch (e) { V.noms = ['']; } }
      while (V.noms.length < 2) V.noms.push('');
    }
    return V.noms;
  }
  function tourReglage() {
    var t = V.prog.tour, l = noms();
    if (enCours()) return tourAttend();
    return '<p class="qd-note">Un passage chacun, le même parcours, le téléphone passe de main en main. Le fantôme du meilleur roule avec le suivant.</p>' +
      '<div class="qd-deux"><div><h3>Qui roule\u00a0?</h3><div class="qd-noms">' + l.map(function (n, i) {
        return '<div>' + casque(i) + '<input type="text" maxlength="14" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="' + (i < l.length - 1 ? 'next' : 'done') + '" data-i="' + i + '" value="' + esc(n) + '" placeholder="Prénom" aria-label="Prénom ' + (i + 1) + '">' +
          (l.length > 2 ? '<button type="button" data-a="oter" data-v="' + i + '" aria-label="Retirer ' + (n ? esc(n) : 'le prénom ' + (i + 1)) + '">' + ICONES.croix + '</button>' : '') + '</div>';
      }).join('') + (l.length < 6 ? '<button type="button" class="qd-ajout" data-a="ajouter">' + ICONES.plus + 'Ajouter quelqu’un</button>' : '') + '</div></div><div>' +
      '<h3>Le parcours</h3><div class="qd-bande">' + PARCOURS.map(function (x) {
        return option(x.id === t.parcours, 'tour', 'parcours', x.id, vignette(x) + '<b>' + x.nom + '</b><small>' + CARTES[x.carte].court + ' · ' + x.minutes + '\u00a0min</small>');
      }).join('') + '</div><h3>La machine, la même pour tous</h3>' + choixMachine(t.vehicule, leParcours(t.parcours).permis, 'tour') + '</div></div></div>' +
      bas(go('C’est parti', 'manche', '', sousGo(V.prog.chronos[t.parcours] ? 'Record\u00a0: ' + recordTxt(t.parcours, true) : '')));
  }
  /* le tableau vivant de la manche : le terrain, la machine, et le casque de celui dont c’est le tour */
  function tableauVivant(m, q, petit, grand) {
    var c = leParcours(m.c);
    return '<div class="qd-carton qd-main">' + affiche({ carte: c.carte, heure: c.heure, meteo: c.meteo, vehicule: m.v, casque: CASQUES[q % CASQUES.length] }) + '<i class="qd-voile"></i><span class="qd-lieu">' + c.nom + '<small>' + MACHINES[m.v].court + ', ' + CARTES[c.carte].court + '</small></span>' +
      '<div class="qd-main-tx"><small>' + petit + '</small><h2>' + grand + '</h2></div></div>';
  }
  function perte(m) { // ce que l’on perdrait en abandonnant la manche
    var n = m.res.filter(function (x) { return x.t; }).length;
    return !n ? 'Le classement sera perdu.' : n < 2 ? 'Le temps déjà fait sera perdu.' : 'Les ' + n + ' temps déjà faits seront perdus.';
  }
  function tourAttend() { // une manche commencée passe avant tout le reste ; en ouvrir une autre se confirme
    var t = V.prog.tour, m = t.manche, q = suivant(m), l = classement(m), finie = q < 0;
    return '<div class="qd-deux"><div>' + tableauVivant(m, finie ? l[0].q : q, finie ? 'La manche est finie' : pluriel(m.res.length, 'passage', 'passages') + ' sur ' + m.ordre.length + ', au tour ' + (/^d’/.test(de(t.noms[q])) ? 'd’' : 'de'), finie ? 'Tout le monde est passé' : esc(t.noms[q])) + '</div><div>' + tableau(m, l, finie) + '</div></div></div>' +
      bas(V.sur === 'neuve' ? question('Commencer une autre manche\u00a0? ' + perte(m), 'L’abandonner', 'neuve-oui', 'La garder') : go(finie ? 'Voir le podium' : 'Reprendre la manche', 'reprendre', '', finie ? '' : sousGo()) + liens(lien('Nouvelle manche', 'neuve')), true);
  }
  function carteManche() { // sur l’affiche : la même ligne que « Chacun son tour », avec le casque de celui que l’on attend
    var t = V.prog.tour, m = t.manche, q = suivant(m);
    return '<button type="button" class="qd-ensemble qd-manche" data-a="reprendre">' + casque(q < 0 ? classement(m)[0].q : q) + '<span><b>' + (q < 0 ? 'La manche est finie' : 'Une manche vous attend') + '</b><small>' + leParcours(m.c).nom + '\u00a0: ' + (q < 0 ? 'le podium est prêt.' : 'au tour ' + de(esc(t.noms[q])) + ', ' + pluriel(m.res.length, 'passage', 'passages') + ' sur ' + m.ordre.length + '.') + '</small></span>' + ICONES.fleche + '</button>';
  }
  function tableau(m, l, tous) { // le classement qui se construit
    var t = V.prog.tour, mieux = l.length && l[0].t ? l[0].t : 0, der = m.res.length - 1;
    return '<ol class="qd-tableau">' + l.map(function (x) {
      return '<li class="' + (x.t && x.place === 1 ? 'un ' : '') + (x.i === der && !tous ? 'neuf' : '') + '"><i>' + (x.t ? x.place : '–') + '</i>' + casque(x.q) + '<b>' + esc(t.noms[x.q]) + '</b><span>' + (x.t ? chrono(x.t) + (x.p ? '<small>dont ' + secondes(x.p) + ' de pénalité</small>' : x.t > mieux ? '<small>+\u00a0' + chrono(x.t - mieux) + '</small>' : '') : x.s ? 'a passé son tour' : 'pas au bout') + '</span></li>';
    }).join('') + (tous ? '' : m.ordre.slice(m.res.length).map(function (q, i) { return '<li class="attend"><i></i>' + casque(q) + '<b>' + esc(t.noms[q]) + '</b><span>' + (i ? 'ensuite' : 'à son tour') + '</span></li>'; }).join('')) + '</ol>';
  }
  function vuePasse() {
    var t = V.prog.tour, m = t.manche, q = suivant(m), l = classement(m), nom = esc(t.noms[q]), der = m.res[m.res.length - 1], mieux = l.length && l[0].t ? l[0] : null, place = 0;
    l.forEach(function (x) { if (x.i === m.res.length - 1) place = x.place; });
    return RETOUR + '<div class="qd-passe">' + tableauVivant(m, q, der ? 'Passez le téléphone à' : 'La manche commence, en piste', nom) +
      '<div>' + (der ? '<p class="qd-annonce">' + esc(t.noms[der.q]) + (der.t ? '\u00a0: <b>' + chrono(der.t) + '</b>, ' + (place === 1 ? 'en tête' : place + 'e place') : der.s ? ' a passé son tour.' : ' n’est pas au bout. Ça arrive aux meilleurs.') + '</p>' : '') + tableau(m, l) + '</div></div>' +
      bas(V.sur === 'arreter' ? question('Arrêter la manche\u00a0? ' + perte(m), 'Arrêter', 'arreter-oui', 'Continuer') : V.sur === 'passer' ? question(nom + ' ne roulera pas dans cette manche.', 'Passer son tour', 'passer-oui', 'Non, ' + nom + ' roule') :
        go('C’est moi, en route', 'rouler', '', sousGo(mieux ? 'À battre\u00a0: ' + chrono(mieux.t) + ', ' + esc(t.noms[mieux.q]) : '')) + liens(lien('Passer son tour', 'passer') + lien('Arrêter la manche', 'arreter')), true);
  }
  function vuePodium() {
    var t = V.prog.tour, m = t.manche, l = classement(m), c = leParcours(m.c), arrives = l.filter(function (x) { return x.t; }), exaequo = arrives.length > 1 && arrives[1].place === 1;
    var marches = [arrives[1], arrives[0], arrives[2]];
    return '<div class="qd-podium"><p class="qd-surtitre">' + c.nom + (m.n > 1 ? ' · manche ' + m.n : '') + '</p><h2>' + (!arrives.length ? l.every(function (x) { return x.s; }) ? 'Personne n’a roulé' : 'Personne au bout\u00a0: le terrain gagne' : exaequo ? 'Égalité parfaite en tête' : esc(t.noms[arrives[0].q]) + ' gagne la manche') + '</h2>' +
      (arrives.length > 1 ? '<div class="qd-marches" aria-hidden="true">' + marches.map(function (x, i) { return x ? '<div class="m' + [2, 1, 3][i] + '">' + casque(x.q) + '<b>' + esc(t.noms[x.q]) + '</b><small>' + chrono(x.t) + '</small><i>' + x.place + '</i></div>' : '<div class="vide"></div>'; }).join('') + '</div>' : '') +
      tableau(m, l, true) + '</div>' + bas(go('La revanche', 'revanche', '', arrives.length ? esc(t.noms[l[l.length - 1].q]) + ' part en premier' : '') + liens(lien('Changer de parcours', 'changer') + lien('Terminer', 'terminer')), true);
  }

  /* ---------- le garage ---------- */
  function vueGarage() {
    var id = V.machine || V.prog.libre.vehicule, q = MACHINES[id], quatre = q.modes.length > 1, mode = quatre ? V.mode : '2rm', leve = quatre && V.leve;
    V.machine = id;
    function barre(nom, val, max, txt) { return '<li><span>' + nom + '</span><i><i style="transform:scaleX(' + (val / max).toFixed(3) + ')"></i></i><b>' + txt + '</b></li>'; }
    function trait1(nom, txt) { return '<div><dt>' + nom + '</dt><dd>' + txt + '</dd></div>'; }
    return '<div class="qd-page"><div class="qd-tete"><h2>Garage</h2></div>' + choixMachine(id, QUATRE, 'garage') + '<div class="qd-deux"><div>' +
      '<div class="qd-fosse">' + imageOu(id, '', 'large') + fosse(id, teinteDe(id)) + '</div>' + choixCouleur(id) +
      '<div class="qd-entete"><small>' + q.genre + '</small><h2>' + q.nom + '</h2><p>' + q.txt + '</p></div>' +
      '<ul class="qd-barres">' + barre('Poids', q.kg, 690, q.kg + '\u00a0kg') + barre('Puissance', q.kw, 135, Math.round(q.kw * 1.3596) + '\u00a0ch') + barre('Débattement', q.deb, 46, q.deb + '\u00a0cm') + barre('Garde au sol', q.garde, 36, q.garde + '\u00a0cm') + barre('Vitesse', q.v, 140, q.v + '\u00a0km/h') + '</ul>' +
      '<p class="qd-note">Débattement\u00a0: de combien une roue monte et descend pour suivre le terrain. Garde au sol\u00a0: la place libre sous le ventre.</p></div><div>' +
      '<h3>Qui pousse, et quand</h3><div class="qd-transmission">' + transmission(id, mode, leve) + '<div>' + (quatre ? segments('mode', MODES, mode, 'mode') + bascule('leve', 'Une roue avant en l’air', '', leve, 'leve') : '') +
      '<p aria-live="polite">' + MOTS[quatre ? mode + (leve ? '-air' : '') : 'seul'] + '</p></div></div>' +
      '<dl class="qd-traits">' + trait1('Roues motrices', q.roues) + trait1('Gammes', q.gammes) + trait1('Blocage', q.blocage) + trait1('Treuil', q.treuil) + '</dl></div></div></div>' + bas(go('L’essayer', 'essayer', id));
  }

  /* ---------- les réglages ---------- */
  function capteur() { return !!GG.sim.inclinaison && GG.sim.inclinaison.possible(); }
  function penche() { return V.prog.reglages.commande !== 'doigt' && capteur(); }
  function curseur(cle, a, b, pas, v, gauche, droite) {
    return '<div class="qd-curseur"><input type="range" min="' + a + '" max="' + b + '" step="' + pas + '" value="' + v + '" data-c="' + cle + '" aria-label="' + (cle === 'son' ? 'Volume du moteur et des bruits' : 'Sensibilité de la direction') + '" style="--p:' + ((v - a) / (b - a)).toFixed(3) + '"><span><small>' + gauche + '</small><small>' + droite + '</small></span></div>';
  }
  function vueReglages() {
    var r = V.prog.reglages, oui = penche(), vues = { poursuite: 'Derrière la machine, l’horizon bien dégagé.', franchir: 'Basse et près des roues, pour lire chaque pierre.', pilote: 'Par les yeux du pilote.' };
    return '<div class="qd-page"><div class="qd-tete"><h2>Réglages</h2></div><div class="qd-deux"><div><h3>Conduite</h3>' +
      '<div class="qd-regle"><b>Direction</b>' + segments('commande', [['incliner', 'En inclinant'], ['doigt', 'Au doigt']], oui ? 'incliner' : 'doigt') + '<p>' + (!capteur() ? 'Cet appareil n’a pas de capteur d’inclinaison\u00a0: on dirige au doigt, au clavier ou à la manette.' : oui && D.refus ? '<span class="qd-non">Votre téléphone a refusé l’accès à ses capteurs\u00a0: pour l’instant, on dirige au doigt.</span> Pour changer d’avis, fermez complètement ' + (root.navigator && root.navigator.standalone === false ? 'Safari, rouvrez la page' : 'GGgames, rouvrez-le') + ', puis touchez «\u00a0Autoriser\u00a0» au départ.' : oui ? 'Le téléphone est votre guidon\u00a0: penchez-le d’un côté ou de l’autre.' : 'Un guidon naît sous votre pouce, du côté opposé aux pédales.') + '</p></div>' +
      '<div class="qd-regle"><b>Sensibilité</b>' + curseur('sensibilite', 0.5, 1.6, 0.05, r.sensibilite, 'Douce', 'Vive') + '</div>' + blocAide() +
      '<div class="qd-regle"><b>Pédales</b>' + segments('gaucher', [['oui', 'À gauche'], ['non', 'À droite']], r.gaucher ? 'oui' : 'non') + '</div>' +
      '<div class="qd-regle"><b>Boîte de vitesses</b>' + segments('boite', [['auto', 'Automatique'], ['manuelle', 'Manuelle']], r.boite) + '<p>Elle compte pour la Sauterelle et ses cinq rapports. En conduite assistée, elle reste automatique, et la machine passe d’elle-même en 4RM ou en BLOC quand le sol le demande. La courte reste à vous.</p></div>' +
      (oui ? '<div class="qd-regle"><b>Se pencher</b>' + segments('posture', [['auto', 'Tout seul'], ['incliner', 'Avec le téléphone']], r.posture) + '<p>' + (r.posture === 'incliner' ? 'Basculez le téléphone vers l’avant ou vers vous\u00a0: le pilote fait de même. En conduite réaliste seulement.' : 'Le pilote se porte de lui-même vers le haut de la pente.') + '</p></div>' : '') + '</div><div>' +
      '<h3>Image et son</h3><div class="qd-regle"><b>Vue au départ</b>' + segments('vue', [['poursuite', 'Poursuite'], ['franchir', 'Près des roues'], ['pilote', 'Pilote']], r.vue) + '<p>' + vues[r.vue] + '</p></div>' +
      '<div class="qd-regle"><b>Qualité de l’image</b>' + segments('qualite', [['auto', 'Auto'], ['eco', 'Économe'], ['normale', 'Normale'], ['haute', 'Haute']], r.qualite) + '<p>' + (r.qualite === 'auto' ? 'Choisie selon le téléphone, puis ajustée pour rester fluide.' : r.qualite === 'eco' ? 'Moins d’herbe et de reflets, plus d’autonomie.' : r.qualite === 'normale' ? 'Le bon équilibre sur un téléphone récent.' : 'Pour les téléphones les plus rapides.') + '</p></div>' +
      '<div class="qd-finesse">' + fin('regle') + '</div><div class="qd-regle"><b>Moteur et bruits</b>' + curseur('son', 0, 1, 0.1, r.son, 'Coupé', 'Fort') + '</div>' + bascule('musique', 'Musique', 'Dans les menus du jeu et à l’arrivée.', r.musique) + (root.navigator && typeof root.navigator.vibrate === 'function' ? bascule('vibre', 'Vibrations', 'Les chocs et les pierres, dans la main.', r.vibre) : '') +
      bascule('compteur', 'Compteur d’images', 'Affiche les images par seconde, et la netteté du moment. En économie d’énergie, ou s’il a chaud, un téléphone s’arrête souvent à 30.', r.compteur) +
      '</div></div><h3>Hors ligne</h3><div class="qd-stock">' + blocStock() + '</div><details class="qd-plus"><summary>Sources et crédits</summary><div><p>Relief laser LiDAR HD et RGE ALTI, photographies BD ORTHO, pistes, rivières et bâtiments BD TOPO\u00a0: <b>IGN</b> (Géoplateforme), Licence Ouverte Etalab 2.0, décembre 2026, puis assemblés, réduits et retouchés.</p>' +
      '<p>Horizon et mer\u00a0: le décor de Ciel d’Azur, avec ses propres sources (IGN, Copernicus, EOX).</p><p>Affichage 3D\u00a0: Three.js r159, © 2010-2023 les auteurs de Three.js, licence MIT. Matières photographiées sous licence CC0.</p><p>Machines, missions, dessins et sons sont des créations originales\u00a0: aucun constructeur n’est représenté.</p>' +
      '<p><b>Dans la vraie vie, on ne roule que sur les pistes autorisées, casqué, et jamais dans une rivière.</b></p></div></details></div>';
  }
  /* ce que js/sim/quad-finesse.js écrit pour nous : l’écran « Hors ligne », la haute finesse. Il arrive juste après le menu ; d’ici là, rien ne manque pour jouer */
  var H = null;
  function fin(quoi, a, b) { return H ? H[quoi](a, b) : ''; }
  function brancheFin() { GG.sim.charge.scripts(['quad-finesse'], 'quad').then(function (absents) { if (!absents.length) poseFin(); }).catch(function (e) { console.error(e); }); }
  function poseFin() {
    var k;
    if (H) return;
    H = GG.sim.quadFinesse.menu({ V: V, D: D, CARTES: CARTES, QUATRE: QUATRE, ICONES: ICONES, esc: esc, mo: mo, ciel: ciel, lointains: lointains, morceau: morceau, profil: profil, teinteDe: teinteDe, segments: segments, enumere: enumere, leTerrain: leTerrain,
      son: son, info: info, enjeu: enjeu, majPoids: majPoids, enregistre: enregistre, sansPlace: sansPlace });
    for (k in H.gestes) GESTES[k] = H.gestes[k];
    PRUDENTS.push.apply(PRUDENTS, H.prudents);
    majPoids();
  }
  function blocStock() { return fin('stock') || (D.muet ? '<p>Il faut Internet pour connaître la place nécessaire.</p><button type="button" class="btn" data-a="peser">Réessayer</button>' : '<p>Calcul de la place…</p>'); }

  /* ---------- le téléchargement : la carte se dessine à mesure que le terrain arrive ---------- */
  /* Une seule mise en page pour tous les moments : la carte prend la hauteur libre, le texte est dessous, et la touche reste au même endroit, sous le pouce. */
  function vuePrep() {
    var c = V.cible, k = CARTES[c.carte], n = PLANS[c.carte].niveaux.length, w = D.manque, i = c.ici || [1280, 1280], v = cadreSur(i[0], i[1], 470, 470), px = (i[0] / 4 - v[0]) / 470, pz = (i[1] / 4 - v[1]) / 470;
    var machine = !w.base && !w.communs.manquants && !(w.cartes[c.carte] || {}).manquants, h, t, p, plus = '', lente = GG.sim.charge.connexionLente(), poids = '<b>' + mo(w.manquants) + '</b> à télécharger' + uneFois() + '. ', b;
    if (D.pret) {
      t = 'Le terrain est là';
      p = sansPlace() ? 'Il est prêt pour aujourd’hui. Ce téléphone ne peut pas le garder\u00a0: la prochaine fois, il faudra le télécharger de nouveau.' : 'Il est rangé sur votre téléphone, prêt à rouler même sans Internet.';
      if (penche() && aDemander()) plus = '<p class="qd-note">Au départ, touchez «\u00a0Autoriser\u00a0»\u00a0: le téléphone sera votre guidon.</p>';
      b = go('En route', 'partir-pret', '', c.nom);
    } else if (D.occupe) {
      t = 'On déplie la carte';
      p = '<span class="qd-etat" aria-live="polite">' + esc(D.txt) + '</span> <b class="qd-octets" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Téléchargement"></b>';
      plus = '<p class="qd-astuce"></p>';
      b = '<button type="button" class="btn big qd-annule" data-a="annuler">Annuler</button>';
    } else {
      t = V.erreur ? 'Téléchargement arrêté' : w.avant ? 'Le terrain a été amélioré' : w.commence ? 'On reprend où l’on en était' : w.vide ? 'Avant le premier départ' : machine ? 'Une nouvelle machine' : 'Un nouveau terrain';
      p = V.erreur ? '<span class="qd-non">' + esc(V.erreur.replace(/^Le téléchargement s’est interrompu\. (?=.)/, '')) + '</span>' : w.avant ? 'La mise à jour pèse <b>' + mo(w.manquants) + '</b>. Vos étoiles et vos chronos ne bougent pas.' :
        w.commence ? 'Une partie est déjà sur ce téléphone. Encore ' + poids + ensuite() : w.vide ? 'Le relief mesuré au laser, les pierres, les arbres, la machine et tout l’horizon\u00a0: ' + poids + ensuite() :
          (machine ? MACHINES[c.vehicule].nom + '\u00a0: ' : k.txt.split('. ')[0] + '. ') + poids + 'Vos étoiles et vos chronos ne bougent pas.';
      if (lente && !V.erreur) plus = '<p class="qd-note">Votre connexion semble lente ou limitée\u00a0: le Wi-Fi sera plus confortable.</p>';
      b = go(V.erreur ? 'Réessayer' : 'Télécharger', 'telecharger', '', (V.erreur || D.part ? 'Il reste ' : '') + mo(w.manquants)) + (w.avant ? liens(lien('Rouler avec la version d’avant', 'partir-avant')) : '');
    }
    if (!D.occupe && (lente = fin('apres', c.carte, c.vehicules))) plus += '<p class="qd-note">Puis ' + mo(lente) + ' de haute finesse, pendant que vous roulez.</p>';
    // ce qui est arrivé se dessine ; avant de commencer, on montre où l’on va
    h = RETOUR + '<div class="qd-prep' + (D.occupe ? ' roule' : '') + '"><div class="qd-carte qd-releve" style="--fait:' + (D.pret || !D.occupe && D.part < 0.04 ? n : (D.part * n).toFixed(2)) + '">' +
      '<svg class="qd-plan" viewBox="' + v.map(Math.round).join(' ') + '" preserveAspectRatio="' + (px < 0.34 ? 'xMin' : px > 0.66 ? 'xMax' : 'xMid') + (pz < 0.34 ? 'YMin' : pz > 0.66 ? 'YMax' : 'YMid') + ' slice" aria-hidden="true">' + plan(c.carte) +
      '<g class="qd-but" transform="translate(' + (i[0] / 4).toFixed(1) + ' ' + (i[1] / 4).toFixed(1) + ')"><circle r="17"/><circle r="8.5"/></g></svg><span class="qd-lieu">' + k.nom + '<small>' + k.alt + '</small></span></div>' +
      '<div class="qd-piste"><i style="transform:scaleX(' + D.part.toFixed(3) + ')"></i><span style="left:' + (D.part * 100).toFixed(2) + '%"><svg class="qd-profil" viewBox="-118 -132 238 134" style="color:' + teinteDe(c.vehicule) + '" aria-hidden="true"><g transform="scale(1 -1)">' + corps(c.vehicule, {}) + '</g></svg></span></div>';
    return h + '<div class="qd-prep-tx"' + (V.erreur && !D.pret && !D.occupe ? ' role="alert"' : '') + '><h2>' + t + '</h2><p>' + p + '</p>' + plus + '</div></div><div class="qd-bas">' + b + '</div>';
  }

  /* ---------- le bilan, quand le jeu ne l’a pas déjà montré ---------- */
  function vueBilan() {
    var r = V.ctx.state.dernier, m = r.mission ? laMission(r.mission) : null, c = r.parcours ? leParcours(r.parcours) : null, s = suggestion(V.prog, r.mission), ok = r.reussi, h, t = null;
    var q = m || c || { carte: V.prog.libre.carte, heure: V.prog.libre.heure, meteo: meteoDe(V.prog.libre.ciel) };
    h = '<div class="qd-bilan' + (ok ? ' ok' : '') + '"><div class="qd-carton">' + affiche({ carte: q.carte, heure: q.heure, meteo: q.meteo, vehicule: r.vehicule || V.prog.libre.vehicule }) + '<i class="qd-voile"></i><span class="qd-lieu">' + (m || c ? (m || c).nom : 'Sortie libre') +
      '<small>' + CARTES[q.carte].court + '</small></span></div><div class="qd-bilan-tx"><h2>' + (m ? ok ? r.etoiles[1] && r.etoiles[2] ? 'Trois étoiles, rien à redire' : 'Mission accomplie' : 'Pas cette fois' : c ? ok ? r.record && r.avant ? 'Nouveau record' : 'Arrivée' : 'Pas cette fois' : 'Belle sortie') + '</h2>';
    if (m) {
      h += '<div class="qd-grandes" aria-hidden="true">' + r.etoiles.map(function (e, i) { return '<i class="' + (e ? 'ok' : '') + '" style="--i:' + i + '">★</i>'; }).join('') + '</div>' + (r.cause ? '<p>' + esc(r.cause) + '</p>' : ok ? '' : '<p>Le terrain n’a pas bougé, et vous le connaissez mieux.</p>') +
        (ok && r.gagnees ? '<p class="qd-gain">' + (r.gagnees > 1 ? r.gagnees + ' nouvelles étoiles' : 'Une nouvelle étoile') + '</p>' : '') +
        '<ul class="qd-obj">' + m.objectifs.map(function (t, i) { return '<li class="' + (r.etoiles[i] ? 'ok' : '') + '"><i aria-hidden="true">★</i><span>' + t + '</span><small>' + (r.etoiles[i] ? 'oui' : 'pas encore') + '</small></li>'; }).join('') + '</ul>';
    } else if (c && ok) {
      t = V.prog.chronos[c.id];
      h += '<p class="qd-arrivee">' + chrono(r.temps) + '</p><p class="qd-gain">' + (!t || r.record && !r.avant ? 'Le premier temps de ce parcours' : r.record ? secondes(centieme(r.avant - r.temps)) + ' de mieux' : r.temps === t.t ? 'Le record, au centième près' : 'À ' + secondes(centieme(r.temps - t.t)) + ' du record') + '</p>';
    } else if (c) h += '<p>' + (r.cause ? esc(r.cause) : 'Seuls les passages terminés comptent.') + '</p>';
    else if (r.cause) h += '<p>' + esc(r.cause) + '</p>';
    var n = [r.temps && !(c && !m && ok) ? ['Temps', c || m ? chrono(r.temps) : duree(r.temps)] : null, r.penalites ? ['Pénalités', '+\u00a0' + secondes(r.penalites)] : null, m && r.record && r.avant ? ['Avant', chrono(r.avant)] : null, r.distance ? ['Distance', distance(r.distance)] : null, r.stats.vmax ? ['Pointe', r.stats.vmax + '\u00a0km/h'] : null, r.stats.tonneaux ? ['Tonneaux', r.stats.tonneaux] : null]
      .filter(Boolean).map(function (x) { return '<li><small>' + x[0] + '</small><b>' + x[1] + '</b></li>'; });
    h += (n.length ? '<ul class="qd-chiffres' + (n.length === 4 ? ' deux' : '') + '">' + n.join('') + '</ul>' : '') + (t ? '<h3>Vos temps ici</h3>' + tempsDe(c, t, r.vehicule) : '');
    return h + '</div></div><div class="qd-bas large">' + (m && ok ? go('Mission suivante', 'fiche', s.id, s.nom) : go(m || c ? 'Recommencer' : 'Repartir', 'rejouer')) +
      '<div class="qd-liens">' + (m && ok ? '<button type="button" class="btn link" data-a="rejouer">La refaire</button>' : '') + '<button type="button" class="btn link" data-a="retour">Retour au menu</button></div></div>';
  }

  function onglets() {
    return '<nav class="qd-onglets" aria-label="Crampons">' + [['missions', 'Missions'], ['libre', 'Libre'], ['chronos', 'Chronos'], ['garage', 'Garage'], ['reglages', 'Réglages']].map(function (x) {
      var on = V.onglet === x[0];
      return '<button type="button" class="' + (on ? 'on' : '') + '"' + (on ? ' aria-current="page"' : '') + ' data-a="onglet" data-v="' + x[0] + '">' + ICONES[x[0]] + '<span>' + x[1] + '</span></button>';
    }).join('') + '</nav>';
  }

  /* ================================================================
   * 6. La vie du menu
   * ================================================================ */
  /* La coque prête le même conteneur à tous ses jeux. Un téléchargement peut finir alors qu’un autre jeu y est installé :
     seul render(), que la coque appelle, a le droit de (re)prendre la place ; tout le reste ne redessine que notre page, si elle y est encore. */
  function montre(garde, rendu) {
    if (!V.el || !rendu && !(V.racine && V.racine.parentNode === V.el)) return;
    var h, r = V.racine, y = root.pageYOffset, nav = V.vue === 'accueil', plus = r && [].map.call(r.querySelectorAll('.qd-plus'), function (e) { return e.open; }), b = r && r.querySelector('.qd-bande'), bx = b ? b.scrollLeft : -1, f = document.activeElement;
    f = r && f && r.contains(f) && f.type !== 'text' ? ['data-a', 'data-v', 'data-c'].map(function (k) { return f.getAttribute(k); }).join('|') : '';      // la touche où l’on était, au clavier ou avec VoiceOver
    if (V.vue === 'fiche') h = refus() + vueFiche();
    else if (V.vue === 'prep') h = vuePrep();
    else if (V.vue === 'bilan') h = refus() + vueBilan();
    else if (V.vue === 'passe') h = refus() + vuePasse();
    else if (V.vue === 'podium') h = vuePodium();
    else if (SALLES.test(V.vue)) h = L ? L.page(V.vue) : vuePorte();
    else h = V.onglet === 'libre' ? vueLibre() : V.onglet === 'chronos' ? vueChronos() : V.onglet === 'garage' ? vueGarage() : V.onglet === 'reglages' ? vueReglages() : vueMissions();
    if (!r || r.parentNode !== V.el) {
      V.el.innerHTML = '';
      r = V.racine = document.createElement('div');
      r.innerHTML = reserve() + '<div class="qd-vue" tabindex="-1"></div>';
      r.addEventListener('click', surClic);
      r.addEventListener('input', surSaisie);
      r.addEventListener('change', surSaisie);
      r.addEventListener('keydown', surTouche);
      r.addEventListener('error', function (e) { if (e.target.className) e.target.style.visibility = 'hidden'; }, true); // une photo qui manque laisse le fond
      V.el.appendChild(r);
    }
    if (V.vue === 'prep' || V.sur) V.quand = Date.now();       // la touche change de sens sur place : un doigt qui rebondit n’annule pas ce qu’il vient de lancer
    if (!L || !L.pose(r, h, garde)) {
      r.className = 'qd' + (nav ? ' a-nav' : '') + ' o-' + (nav ? V.onglet : V.vue);
      r.lastChild.className = 'qd-vue' + (garde ? '' : ' entre');
      r.lastChild.innerHTML = h + (nav ? onglets() : '');
    }
    if (garde) {
      if (plus) [].forEach.call(r.querySelectorAll('.qd-plus'), function (e, i) { e.open = !!plus[i]; });
      if (root.pageYOffset !== y) root.scrollTo(0, y);
    }
    if (f) { // la même touche si elle est encore là, la réponse prudente d’une question, sinon le haut de la page
      b = [].filter.call(r.querySelectorAll('.qd-vue [data-a], .qd-vue [data-c]'), function (e) { return ['data-a', 'data-v', 'data-c'].map(function (k) { return e.getAttribute(k); }).join('|') === f; })[0];
      try { (b || V.sur && r.querySelector('[data-a=non]') || r.lastChild).focus({ preventScroll: true }); } catch (e) {}
    }
    if ((b = r.querySelector('.qd-bande'))) { // la bande des parcours revient où elle était, ou sur le parcours choisi
      if (garde && bx >= 0) b.scrollLeft = bx;
      else { y = b.querySelector('.on'); if (y) b.scrollLeft = y.offsetLeft - (b.clientWidth - y.offsetWidth) / 2; }
    }
    if (V.vue === 'prep' && D.occupe) { majPrep(); astuce(); }
  }
  function ici() { // le joueur est dans Crampons, même si une feuille de la coque (règles, menu) est ouverte par-dessus
    var s = document.getElementById('screen-mini');
    return !!(V.racine && document.body.contains(V.racine) && s && s.classList.contains('active') && document.body.getAttribute('data-jeu') === 'quad');
  }
  function visible() { return ici() && !document.querySelector('.overlay:not(.hidden)') && !document.getElementById('sim-plein'); }
  function aller(vue, garde) {
    if (V.vue === 'accueil' && vue !== 'accueil') V.y = root.pageYOffset;
    V.vue = vue; V.quand = Date.now(); V.sur = '';
    if (vue !== 'prep') V.erreur = '';
    montre(garde);
    root.scrollTo(0, vue === 'accueil' ? V.y : 0);
  }
  function revient() {
    var m = V.prog.tour.manche;
    renonce();
    if (V.sur) { V.sur = ''; montre(true); return; }           // une question est posée : « Retour » y répond non
    if (V.vue === 'prep') { abandonne(); D.pret = false; V.erreur = ''; aller(V.depuis || 'accueil'); pesons(); return; }
    if (L && L.recule()) return;
    if (V.vue === 'passe' && m && !m.res.length) { V.prog.tour.manche = null; enregistre(); }                 // personne n’a encore roulé : on revient au choix du parcours
    if (V.vue === 'bilan' && V.ctx.state.dernier) V.bilan = V.ctx.state.dernier.id;
    aller('accueil');
  }
  function enHaut(y) { try { root.scrollTo({ top: y || 0, behavior: GG.fx && GG.fx.reduced && GG.fx.reduced() ? 'auto' : 'smooth' }); } catch (e) { root.scrollTo(0, y || 0); } }
  function change(onglet) { // d’un onglet à l’autre : on repart du haut
    renonce();
    if (V.vue === 'accueil' && onglet === V.onglet) { enHaut(); return; }
    V.onglet = onglet; V.erreur = ''; V.vue = 'accueil'; V.y = 0; V.efface = ''; V.sur = ''; V.noms = null; V.quand = Date.now();
    if (onglet === 'garage') V.machine = V.prog.libre.vehicule;
    montre(false);
    root.scrollTo(0, 0);
    if (onglet === 'reglages') pesons();
  }
  function enregistre() { ecrisProgres(V.prog); }

  /* ---------- peser ---------- */
  var peseeBase = null;
  function peseBase() { // le décor commun, les scripts, l’affichage 3D ; deux questions en même temps n’en font qu’une
    if (!peseeBase) {
      var p = peseeBase = Promise.all([GG.sim.charge.poids('quad'), GG.sim.charge.pret('quad')]).then(function (x) {
        var n = x[0].manquants, avant = n > 0 && x[1];         // une version neuve est en ligne, celle d’avant est entière
        return { octets: x[0].octets, manquants: avant && horsLigne() ? 0 : n, avant: avant, vide: x[0].vide && !x[1] };
      }), fini = function () { if (peseeBase === p) peseeBase = null; };
      p.then(fini, fini);
    }
    return peseeBase;
  }
  /* Tout le jeu, ou ce qu’il faut pour un départ : { manquants (en octets), base, terrain (ses deux parts), baseAvant, communs, cartes, machines (le détail, rien n’y est
     compté deux fois), reste (ce qui manque des terrains du jeu entier), vide (rien n’est là), commence (un téléchargement à finir), avant (la version d’avant suffit) } */
  function peser(carte, vehicules) {
    var n = carte ? 0 : ++D.pesee;                             // deux pesées qui se chevauchent : la dernière demandée a raison
    return Promise.all([peseBase(), GG.sim.quadCharge.poids(carte, vehicules)]).then(function (x) {
      var b = x[0], t = x[1], w = { base: b.manquants, baseAvant: b.avant, terrain: t.manquants, manquants: b.manquants + t.manquants, communs: t.communs, cartes: t.cartes, machines: t.machines, reste: t.manquants + t.reste, vide: b.vide && t.vide };
      w.avant = w.manquants > 0 && (!b.manquants || b.avant) && (!t.manquants || t.avant);
      w.commence = !!carte && !w.vide && !w.avant && (t.cartes[carte].entame || w.base > 0 && w.base < b.octets * 0.98);
      if (n && n === D.pesee) { D.w = w; D.muet = false; if (H) GG.sim.quadFinesse.pese().then(function () { majPoids(); }, function () {}); majPoids(); }
      return w;
    }, function (e) { if (n && n === D.pesee) { D.muet = true; majPoids(); } throw e; });
  }
  function pesons() { peser().catch(function () {}); }         // majPoids dit le reste
  function majPoids(vite) { // les petites lignes changent en place : rien ne saute sous le doigt ; vite : seuls les chiffres de la haute finesse ont bougé
    var r = V.racine, e, t;
    if (!vite && L && L.pese()) return;
    if (!r || V.vue === 'prep') return;
    if (H) { H.maj(r); if ((e = r.querySelector('.qd-stock'))) H.pose(e, blocStock()); if ((e = r.querySelector('.qd-finesse'))) H.pose(e, fin('regle')); }
    if (vite) return;
    if ((e = r.querySelector('.qd-poids'))) e.innerHTML = poidsTxt();
    if ((e = r.querySelector('.qd-poids-go'))) e.innerHTML = poidsGo();
    if (!H && (e = r.querySelector('.qd-stock'))) e.innerHTML = blocStock();
    if ((e = r.querySelector('.qd-garder')) && (t = carteSuite()) !== e.innerHTML) if (H) H.pose(e, t); else e.innerHTML = t;
  }

  /* ---------- où l’on va ---------- */
  function cible(genre, carte, vehicule, heure, meteo, plus) {
    var c = { genre: genre, nom: '', lieu: CARTES[carte].nom, ici: null, carte: carte, vehicule: vehicule, vehicules: [vehicule], couleur: teinteDe(vehicule), heure: heure, meteo: meteo, depart: '', parcours: '', mission: null, tour: null, fantome: '', avant: false }, k;
    for (k in plus) c[k] = plus[k];
    return c;
  }
  function cibleMission(m, garde) {
    var r = m.chrono && V.prog.chronos[m.id];
    return cible('mission', m.carte, m.vehicule, m.heure, m.meteo, { nom: m.nom, ici: m.ici, mission: m, garde: garde, vehicules: [m.vehicule].concat(m.avec || []), fantome: r && V.prog.chrono.fantome ? r.f : '' });
  }
  function cibleLibre() {
    var l = V.prog.libre, d = leDepart(l.carte, l.depart);
    return cible('libre', l.carte, l.vehicule, l.heure, meteoDe(l.ciel), { nom: 'Sortie libre', lieu: d[1], ici: [d[2], d[3]], depart: l.depart });
  }
  function cibleChrono() {
    var h = V.prog.chrono, m = leParcours(h.parcours), r = V.prog.chronos[h.parcours];
    return cible('chrono', m.carte, h.vehicule, m.heure, m.meteo, { nom: m.nom, ici: m.ici, parcours: m.id, fantome: r && h.fantome ? r.f : '' });
  }
  function cibleTour() {
    var t = V.prog.tour, n = t.manche, m = leParcours(n.c), l = classement(n), q = suivant(n);   // le parcours et la machine de la manche, pas ceux du prochain choix
    return cible('tour', m.carte, n.v, m.heure, m.meteo, { nom: m.nom, ici: m.ici, lieu: 'Au tour ' + de(t.noms[q]), parcours: m.id, fantome: n.f,
      tour: { nom: t.noms[q], rang: n.res.length + 1, sur: n.ordre.length, meilleur: l.length && l[0].t ? { nom: t.noms[l[0].q], t: l[0].t } : null } });
  }
  /* ce que reçoit GG.sim.quadJeu.lancer (docs/JEU-QUAD.md, § 8.1), hors données et fonctions de retour */
  function demande(c) {
    var fiche = null, k, r = { mission: null, fiche: null, libre: null, tour: c.tour, fantome: c.fantome, reglages: {}, qualite: V.prog.reglages.qualite, ensemble: c.ensemble || null, sortie: c.sortie || 0, epreuve: c.epreuve || '', prochaine: c.prochaine || null };
    for (k in V.prog.reglages) r.reglages[k] = V.prog.reglages[k];
    if (c.garde) { r.garde = c.garde.g; r.reprise = r.garde.reprise; r.dejaEssaye = true; r.reglages.aide = c.garde.a; }      // une mission reprise l’est comme on la jouait
    r.reglages.inclinaison = penche();                         // la commande de cette partie, une fois le capteur connu : c’est ce que lisent les pièces communes
    r.reglages.realiste = r.reglages.aide === 'realiste';
    r.reglages.vus = {};
    for (k in V.prog.vus) r.reglages.vus[k] = 1;
    if (c.mission) {
      fiche = { couleur: c.couleur };
      for (k in c.mission) fiche[k] = c.mission[k];
      r.mission = c.mission.id; r.fiche = fiche;
    } else r.libre = { carte: c.carte, vehicule: c.vehicule, couleur: c.couleur, depart: c.depart, heure: c.heure, meteo: c.meteo, jeu: c.parcours ? 'chrono' : 'balade', parcours: c.parcours || null };
    r.franchis = V.prog.franchis[c.carte] || '';
    r.connue = !!(c.mission ? objet(V.prog.m[c.mission.id]).n : V.prog.chronos[c.parcours]);      // déjà jouée : on part sans le carton des commandes
    return r;
  }

  /* ---------- partir ---------- */
  var PEU = 8e6;                                               // un terrain ou une machine de plus : le poids est dit sur la touche, et cela vient pendant l’écran de chargement
  function pris() { return !!(D.attend || D.occupe || D.lance); }  // un départ se prépare déjà : le second toucher ne compte pas
  function renonce() { if (D.attend) { D.attend = null; fige(false); } }  // le joueur a touché autre chose entre-temps : on ne l’emmène plus
  function attendu(c) { var la = D.attend === c; if (la) { if (!visible()) { renonce(); la = false; } D.attend = null; } return la; }
  function prepare(c, w, pret) { // la page du téléchargement ; pret : il n’y a rien à prendre, il ne reste qu’à partir
    D.pret = pret; D.aReprendre = false; D.manque = w; D.effort = w.manquants; D.deja = 0; D.part = pret ? 1 : 0;
    aller('prep');
  }
  /* une version neuve attend : on la prend avant de poser la moindre question ou de télécharger quoi que ce soit (la page repart, le jeu se rouvre) */
  function neuve() { return !!(GG.versionNeuve && GG.recharger && !GG.sim.quadJeu && GG.recharger('quad')); }
  function partir(c) {
    if (pris() || neuve()) return;
    var dit = reste(c.carte, c.vehicules);                     // le poids que la touche annonçait
    /* L’iPhone n’accepte la question du capteur que pendant un geste, en tout premier. On ne la pose ici que si l’on va rouler aussitôt : s’il faut d’abord
       télécharger, elle viendra avec la touche « En route » de la page du téléchargement, au moment où elle a un sens. */
    D.accord = penche() && (dit.n < 0 ? V.prog.sorties > 0 : dit.n <= PEU) ? demandeCapteur() : null;
    son('whoosh'); vibre('medium');
    if (V.vue !== 'prep') V.depuis = V.vue;
    V.cible = c; V.erreur = '';
    D.attend = c;
    fige(true);
    peser(c.carte, c.vehicules).then(function (w) {
      var lente = GG.sim.charge.connexionLente();
      if (w.manquants > 0 && horsLigne()) { D.w = D.w || w; throw erreurDe('hors-ligne'); } // rien à proposer : autant le dire ici
      if (!attendu(c)) return;
      c.avant = w.avant && D.avant;
      if (!c.avant && (w.manquants > PEU || w.manquants > 5e5 && lente)) {
        prepare(c, w, false);
        // la touche annonçait déjà ce poids : c’est dit, c’est accepté. Sinon, et s’il y a un choix à faire, la page demande d’abord
        if (dit.n > 0 && w.manquants <= dit.n * 1.02 && !w.avant && !lente) telecharger();
        return;
      }
      if (!D.accord && penche()) { if (aDemander()) { prepare(c, w, true); return; } D.accord = demandeCapteur(); }
      lance(c);
    }).then(null, function (e) { // rien n’a encore été téléchargé : ne pas parler d’un téléchargement interrompu
      if (!e || !e.code) console.error(e);
      if (!D.lance && !attendu(c)) return;
      D.lance = false;
      V.erreur = messageDe(e, true);
      montre(true);
      son('error');
    });
  }
  function fige(oui) { var r = V.racine; if (r) [].forEach.call(r.querySelectorAll('.qd-go'), function (b) { b.disabled = oui; b.setAttribute('aria-busy', String(!!oui)); }); }

  /* Un téléchargement arrêté peut mettre un moment à répondre (un script ne se coupe pas en route). On n’attend pas : l’écran répond tout de suite,
     et chaque téléchargement a son numéro, pour que la réponse tardive de l’ancien ne touche pas au nouveau. */
  function abandonne() { if (D.stop) D.stop.abort(); D.stop = null; D.occupe = false; D.fois++; veille(false); }
  function repese(c) { // après un arrêt ou une panne : ce qui est déjà arrivé n’est plus à prendre
    peser(c.carte, c.vehicules).then(null, function () {}).then(function (w) {
      if (V.vue !== 'prep' || D.occupe || D.pret || V.cible !== c) return;
      if (w && !V.racine.querySelector('.qd-prep.roule') && w.manquants === D.manque.manquants) return;   // déjà dit
      if (w) { D.manque = w; D.pret = !w.manquants && !V.erreur; D.part = D.effort > 0 ? Math.max(0, 1 - w.manquants / D.effort) : 0; }
      montre(true);
    });
  }
  var eveil = null;
  function veille(oui) { // l’écran ne s’éteint pas pendant un téléchargement que l’on regarde
    try {
      if (eveil && eveil.released) eveil = null;                  // l’appli quittée un instant : le téléphone a repris la main
      if (oui && !eveil && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (w) { if (D.occupe && !eveil) eveil = w; else w.release(); }, function () {});
      else if (!oui && eveil) { eveil.release(); eveil = null; }
    } catch (e) {}
  }
  function apporte(c, w, s, avance) { // le terrain d’abord : c’est lui que l’on voit se dessiner ; puis l’horizon et le moteur du jeu, communs à tous les terrains
    return GG.sim.quadCharge.jeu({ carte: c.carte, vehicules: c.vehicules, signal: s, suite: false, progres: function (fait, tout, txt) { avance(fait, tout ? txt : ''); } }).then(function () {
      return GG.sim.charge.jeu('quad', { signal: s, progres: function (part, txt, o) { avance(w.terrain + (o ? Math.min(w.base, o.octets) : part > 0.8 ? w.base : 0), o || part <= 0.8 ? 'L’horizon, la mer et le ciel…' : 'On vérifie les outils…'); } });
    });
  }
  function telecharger() {
    var c = V.cible, w = D.manque, n;
    if (pris() || neuve()) return;
    n = ++D.fois; D.vu = Date.now();
    D.effort = Math.max(D.effort, w.manquants);
    D.occupe = true; D.pret = D.aReprendre = false; D.txt = 'C’est parti…'; D.total = D.effort;
    D.deja = D.recu = D.effort - w.manquants; D.part = D.recu / D.total;                                     // une reprise repart d’où la jauge s’était arrêtée
    D.stop = typeof AbortController !== 'undefined' ? new AbortController() : null;
    V.erreur = '';
    montre(true);
    arreteTout(); veille(true);
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
    var s = D.stop && D.stop.signal;
    function avance(recu, txt) { if (n !== D.fois) return; var r = Math.min(D.total, D.deja + recu); if (r > D.recu) D.vu = Date.now(); D.recu = r; D.part = D.total ? D.recu / D.total : 1; if (txt) D.txt = txt; majPrep(); }
    apporte(c, w, s, avance).then(function () {
      pesons();
      if (n !== D.fois) return;
      D.occupe = false; D.pret = true; D.part = 1; veille(false);
      if (V.vue !== 'prep') return;
      if (ici()) { son('notify'); vibre('success'); }
      montre(true);
    }, function (e) {
      pesons();
      if (n === D.fois) { // une vraie panne, pas un arrêt voulu
        D.occupe = false; veille(false);
        D.aReprendre = !!e && (e.code === 'reseau' || e.code === 'hors-ligne');                               // le réseau revenu, il repart tout seul
        V.erreur = messageDe(e);
        if (V.vue === 'prep' && ici()) son('error');
      }
      repese(c);
    });
  }
  function majPrep() {
    var r = V.racine, j, e;
    if (V.vue !== 'prep' || !r || !(j = r.querySelector('.qd-piste'))) return;
    j.firstChild.style.transform = 'scaleX(' + D.part.toFixed(3) + ')';
    j.lastChild.style.left = (D.part * 100).toFixed(2) + '%';
    r.querySelector('.qd-releve').style.setProperty('--fait', (D.part * PLANS[V.cible.carte].niveaux.length).toFixed(2));
    if ((e = r.querySelector('.qd-etat')) && e.textContent !== D.txt) e.textContent = D.txt;
    if ((e = r.querySelector('.qd-octets'))) { e.textContent = mo(D.recu) + ' sur ' + mo(D.total); e.setAttribute('aria-valuenow', String(Math.round(D.part * 100))); }
  }
  var iAstuce = 0, minuteurAstuce = 0;
  function astuce() {
    clearTimeout(minuteurAstuce);
    var a = V.racine && V.racine.querySelector('.qd-astuce');
    if (!a || !ici()) return;
    if (D.occupe && Date.now() - D.vu > 6000) { D.txt = 'Le réseau se fait attendre\u00a0: on insiste…'; majPrep(); }
    var l = astucesDe(V.cible && V.cible.vehicule); a.textContent = l[iAstuce++ % l.length];
    minuteurAstuce = setTimeout(astuce, 5000);
  }

  /* le fond de l’écran de chargement : la carte du terrain, et le conseil du moniteur */
  function fondVoile(c) {
    return '<div class="qd-fond">' + '<svg class="qd-plan" viewBox="0 130 640 380" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + plan(c.carte) + '</svg><i></i>' +
      (c.mission ? '<ul style="max-width:min(46vw,400px)"><li>' + c.mission.conseil + '</li></ul>' : c.tour && c.tour.meilleur ? '<ul><li>À battre\u00a0: ' + esc(c.tour.meilleur.nom) + ', ' + chrono(c.tour.meilleur.t) + '</li></ul>' : c.avec ? '<ul><li>Avec ' + c.avec + '</li></ul>' : '') + '</div>';
  }

  /* Ouvre l’écran 3D pendant le geste (plein écran, paysage), charge, puis passe la main à GG.sim.quadJeu.lancer (docs/JEU-QUAD.md, § 8.1) */
  function lance(c) {
    if (D.lance) return;
    D.lance = true;
    arreteTout();
    try { var f = document.createElement('iframe'); f.style.display = 'none'; document.body.appendChild(f); document.body.removeChild(f); } catch (x) { /* un prénom tapé puis un téléphone que l’on penche : l’iPhone proposerait « Annuler la saisie » en pleine descente ; ce cadre vide le lui fait oublier */ }
    var stop = typeof AbortController !== 'undefined' ? new AbortController() : null, s = stop && stop.signal, e = null, fini = false, d = demande(c);
    function echec(txt) { // sans texte : le joueur a renoncé, le menu revient sans un mot
      if (fini) return;                                        // déjà rendu : ce qui répond en retard ne touche pas au départ suivant
      fini = true; D.lance = false;
      if (stop) stop.abort();
      if (e) e.fermer();
      musique();
      V.erreur = txt;
      if (c.ensemble) L.revient(c);
      if (V.vue === 'prep') { V.vue = V.depuis || 'accueil'; D.pret = false; }
      montre(true);
      pesons();
      if (txt) son('error');
      arrive();
    }
    function rate(x) {
      if (fini) return;
      if (!x || typeof x.code !== 'string') console.error(x);
      // un fichier entier que le jeu n’a pas su lire : il s’en va, pour revenir neuf au prochain essai. Sans son nom, on ne jette rien : la faute est peut-être au décor commun, que charge.js garde
      if (x && x.code === 'abime' && x.chemin) GG.sim.quadCharge.jeter({ chemin: x.chemin });      // il reste si rien ne peut le rendre
      echec(x && x.code === 'annule' ? '' : messageDe(x));
    }
    GG.sim.charge.scripts(['ecran']).then(function (absents) {
      if (absents.length) throw erreurDe('script');
      if (!visible()) { fini = true; D.lance = false; fige(false); if (c.ensemble) L.revient(c); return null; }   // parti ailleurs pendant ce temps
      var peut = GG.sim.ecran.disponible();
      if (!peut.ok) { echec(peut.texte); return null; }
      GG.sim.reglages = d.reglages;
      e = GG.sim.ecran.preparer({ titre: c.nom, sousTitre: MACHINES[c.vehicule].nom + ' · ' + c.lieu, astuces: melange(astucesDe(c.vehicule)), fond: fondVoile(c), surAnnuler: function () { e = null; echec(''); } });
      return GG.sim.charge.jeu('quad', { signal: s, avant: c.avant, progres: function (p) { if (!fini) e.chargement(p * 0.4, 'L’horizon et le ciel…'); } });
    }).then(function (donnees) {
      if (fini || !donnees) return null;
      // un script qui n’était pas venu la première fois est redemandé : charge.jeu garde ses données d’un départ à l’autre
      return GG.sim.charge.scripts(donnees.absents && donnees.absents.length ? donnees.absents : [], 'quad').then(function (absents) {
        donnees.absents = absents;                             // quad-jeu y lit ce qui manque encore : sons, effets ou carte, on roule sans
        if (fini) return null;
        if (absents.some(function (n) { return !/^quad-(sons|effets|carte)$/.test(n) && (n !== 'quad-missions' || c.mission || c.parcours); }) || !GG.sim.quadJeu || !GG.sim.quadJeu.lancer) throw erreurDe('script', absents);
        return GG.sim.quadCharge.jeu({ carte: c.carte, vehicules: c.vehicules, signal: s, avant: c.avant, accord: !!V.prog.vus['suite-oui'], hd: d.reglages.finesse === 'haute' ? undefined : false, progres: function (fait, tout, txt) { if (!fini) e.chargement(0.4 + 0.15 * (tout ? fait / tout : 1), txt); } });
      }).then(function (paquets) {
        if (fini || !paquets) return;
        e.chargement(0.55, 'On prépare le terrain…');
        fin('depart', c); V.finDite = false;
        d.donnees = donnees; d.paquets = paquets; d.accord = D.accord;
        d.noter = noter; d.regler = retient;
        d.surFin = function (res) { if (fini) return; fini = true; D.lance = false; D.pret = false; termine(c, res || {}); arrive(); };
        var p = GG.sim.quadJeu.lancer(d);
        // lancer() peut rendre une promesse : un échec de démarrage revient alors au menu avec son message
        if (p && p.then) p.then(null, rate);
      });
    }).catch(rate);
    function noter(res) { // un essai fini sans quitter : gardé tout de suite
      var r = resultat(copieRes(c, res)), f;
      if (!r || c.tour) return null;
      f = fusionne(lisProgres(), r);
      ecrisProgres(f.p);
      V.prog = f.p;
      return { etoiles: r.mission ? f.p.m[r.mission].e.map(Boolean) : [], gagnees: f.gagnees, record: f.record, suivante: r.mission ? suggestion(f.p, r.mission) : null };
    }
  }
  function enumere(l) { return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' et ' + l[l.length - 1]; }
  /* hors ligne : ce qui manque pour ce départ, et ce qui se joue en attendant */
  function messageHorsLigne(c) {
    function garcon(v) { return v === 'sanglier' || v === 'grillon'; }
    var terrains = Object.keys(CARTES).filter(function (q) { return manquePour(q) === 0; }), machines = QUATRE.filter(function (v) { var x = D.w && D.w.machines[v]; return x && x.octets && !x.manquants; }),
      la = !!c && terrains.indexOf(c.carte) !== -1, h = 'Vous êtes hors ligne, et ' + (la ? 'cette machine' : 'ce terrain') + ' n’est pas encore sur ce téléphone. ',
      noms = enumere(machines.map(function (v) { return (garcon(v) ? 'le ' : 'la ') + MACHINES[v].court; }));
    if (!terrains.length || !machines.length) return h + (sansPlace() ? 'Reconnectez-vous un instant.' : 'Tout se télécharge une seule fois\u00a0: reconnectez-vous un instant.');
    if (la) return h + 'En attendant, ' + noms + (machines.length < 2 ? ' est là.' : machines.some(garcon) ? ' sont prêts.' : ' sont prêtes.');
    return h + 'En attendant, ' + enumere(terrains.map(leTerrain)) + (terrains.length > 1 ? ' sont prêts' : ' est prêt') + (machines.length < 4 ? ', avec ' + noms : '') + '.';
  }
  function erreurDe(code, quoi) { var e = new Error(code); e.code = code; if (quoi && quoi.length) e.quoi = quoi; return e; }
  /* une phrase simple pour chaque ennui ; avant : on n’avait encore rien commencé à télécharger */
  function messageDe(x, avant) {
    var k = x && x.code;
    if (k === 'hors-ligne') return messageHorsLigne(V.cible);
    if (k === 'reseau') return avant ? 'Internet ne répond pas. Vérifiez votre connexion, puis réessayez.' : 'Le téléchargement s’est interrompu. Vérifiez votre connexion et réessayez\u00a0: ce qui est déjà arrivé est gardé.';
    if (k === 'script') { if (x.quoi) console.warn('Crampons, scripts absents\u00a0: ' + x.quoi.join(', ')); return 'Il manque un morceau du jeu sur ce téléphone. Ouvrez l’appli avec Internet, puis réessayez.'; }
    if (k === 'abime' && x.chemin) return horsLigne() ? 'Un fichier du terrain ne se lit pas. Reconnectez-vous un instant, puis réessayez.' : 'Un fichier du terrain est abîmé. Réessayez\u00a0: il sera repris.';
    if (k && typeof k === 'string' && x.message) return x.message;         // nos erreurs portent un mot et une phrase ; celles du navigateur un nombre ou rien, et un texte en anglais qui n’aide personne
    return 'Le jeu n’a pas pu démarrer sur ce téléphone. Fermez les autres applications et réessayez, ou choisissez la qualité «\u00a0Économe\u00a0» dans les réglages.';
  }
  function copieRes(c, res) {
    var o = { mission: c.mission ? c.mission.id : null, parcours: !c.hors && c.parcours || null, vehicule: c.vehicule, qui: c.tour ? c.tour.nom : '' };
    ['reussi', 'quitte', 'etoiles', 'temps', 'penalites', 'distance', 'cause', 'stats', 'fantome'].forEach(function (k) { o[k] = res[k]; });
    if (res.quitte == null && res.reussi == null) o.quitte = true;
    return o;
  }
  function termine(c, res) {
    var e = GG.sim.ecran && GG.sim.ecran.actuel(), o = copieRes(c, res), r = resultat(o), p;
    if (e) e.fermer();
    musique();
    pesons();                             // ce qui est arrivé pendant la partie compte aussi
    o.type = 'fin';
    V.quand = Date.now();
    V.prog = p = lisProgres();
    if (c.ensemble) { L.rentre(c, res, o); return; }
    if (c.tour) { // le passage s’ajoute à la manche, puis le téléphone change de mains
      V.onglet = 'chronos'; V.qui = 'tour'; V.vue = 'accueil';
      if (p.tour.manche && suivant(p.tour.manche) >= 0) {
        if (!r.quitte) { passage(p.tour.manche, r.reussi ? r.temps : 0, r.penalites, r.fantome); ecrisProgres(p); }
        V.vue = suivant(p.tour.manche) < 0 ? 'podium' : 'passe';
      }
      V.sauteBilan = true;
      if (V.vue === 'podium') { son('win'); vibre('success'); }
      V.ctx.act(o);
      root.scrollTo(0, 0);                                     // l’écran de jeu, en se fermant, a remis la page à la hauteur du départ
      return;
    }
    if (r.quitte || res.note || res.affiche) V.sauteBilan = true;
    V.vue = 'accueil';
    if (c.mission) {
      V.chapitre = c.mission.chapitre; V.onglet = 'missions';
      if (res.suite === 'suivante') { if (!res.note) p = fusionne(p, r).p; V.mission = suggestion(p, c.mission.id); V.chapitre = V.mission.chapitre; V.vue = 'fiche'; }
      else if (r.quitte && V.depuis === 'fiche') { V.mission = c.mission; V.vue = 'fiche'; }
    } else { V.onglet = c.genre === 'chrono' ? 'chronos' : 'libre'; V.qui = 'seul'; if (c.genre === 'libre' && !res.cause) V.sauteBilan = true; }
    V.ctx.act(res.note ? { type: 'vu' } : o);                    // la coque redessine : render() montre le bilan s’il le faut
    if (V.vue !== 'accueil') root.scrollTo(0, 0);
  }
  function melange(l) {
    l = l.slice();
    for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = l[i]; l[i] = l[j]; l[j] = t; }
    return l;
  }
  function partDe(d) { if (d[0] === V.prog.libre.depart) return; son('select'); V.prog.libre.depart = d[0]; enregistre(); montre(true); }
  function auHasard(l) { return l[Math.floor(Math.random() * l.length)]; }

  /* ---------- réglages ---------- */
  function retient(cle, v) { // un réglage changé dans le jeu 3D ; « vu:nom » garde un conseil déjà lu (relu dans reglages.vus)
    var p = V.prog, x = {};
    if (cle === 'inclinaison') { cle = 'commande'; v = v ? 'incliner' : 'doigt'; }
    if (/^vu:[a-z0-9-]{1,24}$/.test(cle)) p.vus[cle.slice(3)] = 1;
    else if (possede(REGLAGES, cle)) { x[cle] = v; p.reglages[cle] = reglagesSains(x)[cle]; }
    else if (/^franchis:/.test(cle) && possede(CARTES, cle.slice(9)) && /^[01]{1,12}$/.test(v)) p.franchis[cle.slice(9)] = v;
    else return;
    enregistre();
  }
  function regle(cle, v) {
    if (cle === 'gaucher') v = v === 'oui';
    else if (cle === 'qualite') { try { root.localStorage.removeItem('gg-sim-mesure-2'); } catch (e) {} } // un choix fait à la main l’emporte sur ce que l’écran 3D avait retenu
    else if (cle === 'commande' && v === 'incliner') { choisitIncliner(); return; }
    retient(cle, v);
    if (cle === 'finesse') fin('choisit');
  }
  function choisitIncliner() { // la question de l’iPhone part de ce geste ; s’il refuse, le souhait est gardé pour la prochaine ouverture, et le réglage dit comment faire
    if (!capteur()) { info('Cet appareil n’a pas de capteur d’inclinaison.'); return; }
    demandeCapteur().then(function () {
      V.prog.reglages.commande = 'incliner';
      enregistre();
      if (V.vue === 'accueil') montre(true);
    });
  }
  function demandeCapteur() { // l’iPhone garde un refus jusqu’à ce que l’appli soit fermée : on le retient aussi longtemps
    var p = GG.sim.inclinaison.demander();
    p.then(function (x) { D.refus = x === 'refuse'; D.demande = true; });
    return p;
  }
  function aDemander() { var E = root.DeviceOrientationEvent; return !!E && typeof E.requestPermission === 'function' && !D.demande; } // l’iPhone posera la question
  function musique() { // la coque et l’écran 3D remettent la musique du jeu affiché ; l’interrupteur de Crampons a le dernier mot, sauf pendant qu’on roule
    if (!document.getElementById('sim-plein') && GG.musique) try { GG.musique.ambiance(V.prog.reglages.musique ? 'quad' : 'silence'); } catch (e) {}
  }
  function toutGarder() {
    if (D.tout) return;
    var w = D.w;
    if (!(w.base + w.reste)) { fin('tout'); return; }          // la base est là : il ne manquait que la haute finesse
    D.tout = true; D.erreurTout = ''; D.toutRecu = 0; D.toutTotal = w.base + w.reste;
    D.toutStop = typeof AbortController !== 'undefined' ? new AbortController() : null;
    majPoids();
    var s = D.toutStop && D.toutStop.signal, vu = 0, depart = -1;
    function dit(n) { D.toutRecu = Math.min(D.toutTotal, n); if (Date.now() - vu > 200) { vu = Date.now(); majTout(); } }
    (w.base ? GG.sim.charge.jeu('quad', { signal: s, progres: function (p, t, o) { if (o) dit(Math.min(w.base, o.octets)); } }) : Promise.resolve()).then(function () {
      return GG.sim.quadCharge.suite({ force: true, signal: s, progres: function (fait) { if (depart < 0) depart = fait; dit(w.base + fait - depart); } });
    }).then(function () { if (ici()) son('notify'); return GG.sim.quadFinesse && GG.sim.quadFinesse.pese().then(function () { fin('tout'); }); }).then(null, function (e) { if (e.code !== 'annule') D.erreurTout = messageDe(e); }).then(function () {
      D.tout = false; D.toutStop = null;
      return peser().catch(function () {});
    });
  }
  function majTout() { // la jauge avance en place : remplacer la page ferait perdre le toucher sur « Interrompre »
    [].forEach.call(V.racine ? V.racine.querySelectorAll('.qd-tout') : [], function (e) { e.querySelector('b').textContent = mo(D.toutRecu); e.querySelector('.qd-jauge i').style.transform = 'scaleX(' + (D.toutTotal ? D.toutRecu / D.toutTotal : 0).toFixed(3) + ')'; });
  }
  function arreteTout() { if (D.toutStop) D.toutStop.abort(); }

  /* ---------- les gestes ---------- */
  function lancerManche(revanche) {
    var t = V.prog.tour, avant = revanche ? t.manche : null, l;
    if (!revanche) {
      l = nomsSains(V.noms);
      if (l.length < 2) {
        V.erreur = 'Il faut au moins deux prénoms.';
        montre(true);
        var vide = [].filter.call(V.racine.querySelectorAll('.qd-noms input'), function (e) { return !e.value.trim(); })[0];
        if (vide) vide.focus();
        return;
      }
      t.noms = l; V.noms = null;
    }
    t.manche = nouvelleManche(t.noms, avant, t.parcours, t.vehicule);
    enregistre();
    son('open'); vibre('medium');
    aller('passe');
  }
  function ouvreManche() { V.onglet = 'chronos'; V.qui = 'tour'; aller(suivant(V.prog.tour.manche) < 0 ? 'podium' : 'passe'); }
  function demandeSur(quoi) { son('tap'); V.sur = quoi; montre(true); }                                       // on n’efface pas la manche d’une famille sur un toucher de travers
  function finManche() { son('back'); V.prog.tour.manche = null; V.noms = null; enregistre(); V.y = 0; V.qui = 'tour'; V.onglet = 'chronos'; aller('accueil'); }
  function partirPret() { // le terrain vient d’arriver, en mémoire s’il n’y a plus de place : on part sans repeser, et la question du capteur est dans ce geste
    if (pris() || neuve()) return;
    D.accord = penche() ? demandeCapteur() : null;
    son('whoosh'); vibre('medium');
    fige(true);
    lance(V.cible);
  }

  var GESTES = {
    onglet: function (v) { son('tap'); change(v); },
    chapitre: function (v) {
      var b; son('select'); V.chapitre = V.chapitre === v ? '-' : v; montre(true);
      if (V.chapitre === v && (b = V.racine.querySelector('.qd-chap.on')) && b.getBoundingClientRect().top < 70) root.scrollTo(0, root.pageYOffset + b.getBoundingClientRect().top - 78);
    },
    ouvrir: function (v) { son('open'); vibre('medium'); V.prog.ouverts[v] = 1; enregistre(); montre(true); },
    fiche: function (v) { var m = laMission(v); if (!m || !chapitresOuverts(V.prog)[m.chapitre]) return; son('open'); if (V.vue === 'bilan') { V.bilan = V.ctx.state.dernier.id; V.y = 0; V.vue = 'accueil'; } V.onglet = 'missions'; V.mission = m; V.chapitre = m.chapitre; aller('fiche'); },
    partir: function (v) { partir(cibleMission(laMission(v))); },
    reprise: function () { var g = coupee(); if (g) partir(cibleMission(g.m, g)); else montre(true); },
    oublier: function () { son('back'); try { root.localStorage.removeItem('gg-quad-mission'); } catch (e) {} V.chapitre = ''; montre(true); },
    balade: function () { partir(cibleLibre()); },
    chronometrer: function () { partir(cibleChrono()); },
    rouler: function () { partir(cibleTour()); },
    'partir-pret': partirPret,
    'partir-avant': function () { D.avant = V.cible.avant = true; partirPret(); },
    telecharger: function () { son('tap'); telecharger(); },
    annuler: function () { son('back'); abandonne(); repese(V.cible); },
    retour: function () { son('back'); revient(); },
    rejouer: function () { V.bilan = V.ctx.state.dernier.id; V.vue = V.cible && V.cible.mission ? 'fiche' : 'accueil'; if (V.cible && V.cible.mission) V.mission = V.cible.mission; partir(V.cible && V.cible.genre === 'mission' ? cibleMission(V.cible.mission) : V.cible && V.cible.genre === 'chrono' ? cibleChrono() : cibleLibre()); },
    libre: function (v, c) { var l = V.prog.libre; son('select'); l[c] = c === 'heure' ? +v : v; if (c === 'carte') l.depart = CARTES[v].depart; enregistre(); montre(true); },
    lieu: function (v, c, b, ev) {
      var r = b.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * 2560, z = (ev.clientY - r.top) / r.height * 2560;
      function loin(d) { return (d[2] - x) * (d[2] - x) + (d[3] - z) * (d[3] - z); }
      partDe(DEPARTS[V.prog.libre.carte].slice().sort(function (p, q) { return loin(p) - loin(q); })[0]);
    },
    pas: function (v) { var l = V.prog.libre, t = DEPARTS[l.carte]; partDe(t[(t.indexOf(leDepart(l.carte, l.depart)) + +v + t.length) % t.length]); },
    hasard: function () {
      var l = V.prog.libre, avant = l.carte + l.vehicule;
      son('dice'); vibre('medium');
      do { l.carte = auHasard(Object.keys(CARTES)); l.vehicule = auHasard(QUATRE); } while (l.carte + l.vehicule === avant);
      l.depart = auHasard(DEPARTS[l.carte])[0]; l.heure = auHasard(HEURES)[0]; l.ciel = auHasard(Object.keys(CIELS));
      enregistre(); montre(true);
      enHaut();
    },
    couleur: function (v, c) { son('select'); V.prog.couleurs[c] = v; enregistre(); montre(true); },
    ensemble: function () { son('open'); porte(V.vue === 'rejoindre' ? V.vue : 'plusieurs'); },
    chacun: function () { son('open'); V.qui = 'tour'; change('chronos'); },
    qui: function (v) { if (v === V.qui) return; son('select'); V.qui = v; V.erreur = ''; montre(true); },
    chrono: function (v, c) { var h = V.prog.chrono; son('select'); h[c] = v; if (leParcours(h.parcours).permis.indexOf(h.vehicule) === -1) h.vehicule = leParcours(h.parcours).vehicule; enregistre(); montre(true); },
    fantome: function () { son('toggle'); V.prog.chrono.fantome = !V.prog.chrono.fantome; enregistre(); montre(true); },
    tour: function (v, c) { var t = V.prog.tour; son('select'); t[c] = v; if (leParcours(t.parcours).permis.indexOf(t.vehicule) === -1) t.vehicule = leParcours(t.parcours).vehicule; enregistre(); montre(true); },
    ajouter: function () { son('tap'); noms(); if (V.noms.length < 6) V.noms.push(''); montre(true); var l = V.racine.querySelectorAll('.qd-noms input'); l[l.length - 1].focus(); },
    oter: function (v) { son('tap'); noms(); if (V.noms.length > 2) V.noms.splice(+v, 1); montre(true); },
    manche: function () { lancerManche(false); },
    revanche: function () { lancerManche(true); },
    reprendre: function () { son('open'); ouvreManche(); },
    passer: function () { demandeSur('passer'); },
    'passer-oui': function () { var m = V.prog.tour.manche; son('tap'); passage(m, 0, 0, '', 1); enregistre(); aller(suivant(m) < 0 ? 'podium' : 'passe'); },
    arreter: function () { if (enCours()) demandeSur('arreter'); else finManche(); },
    'arreter-oui': finManche,
    neuve: function () { if (suivant(V.prog.tour.manche) >= 0) demandeSur('neuve'); else finManche(); },
    'neuve-oui': finManche,
    terminer: finManche,
    changer: finManche,
    non: function () { son('back'); V.sur = ''; montre(true); },
    garage: function (v) { son('select'); V.machine = v; montre(true); },
    mode: function (v) { son('select'); V.mode = v; montre(true); },
    leve: function () { son('toggle'); V.leve = !V.leve; montre(true); },
    essayer: function (v) { V.prog.libre.vehicule = v; enregistre(); change('libre'); son('open'); },
    regle: function (v, c) { son('select'); regle(c, v); montre(true); },
    bascule: function (v, c) { son('toggle'); V.prog.reglages[c] = !V.prog.reglages[c]; enregistre(); if (c === 'musique') musique(); montre(true); },
    garder: function () { son('tap'); V.quand = Date.now(); V.prog.vus['suite-oui'] = 1; enregistre(); toutGarder(); },
    'garder-non': function () { son('back'); V.quand = Date.now(); V.prog.vus['suite-non'] = 1; enregistre(); majPoids(); info('Toujours possible dans Réglages, «\u00a0Hors ligne\u00a0».'); },
    tout: function () { son('tap'); V.quand = Date.now(); toutGarder(); },
    'tout-stop': function () { son('back'); arreteTout(); },
    peser: function () { son('tap'); D.muet = false; majPoids(); pesons(); if (!H) brancheFin(); },
    effacer: function () { son('tap'); V.quand = Date.now(); V.efface = '1'; majPoids(); },
    'effacer-non': function () { son('back'); V.efface = ''; majPoids(); },
    'effacer-oui': function () { son('tap'); V.efface = ''; arreteTout(); (fin('vide') || Promise.resolve()).then(GG.sim.quadCharge.effacer).then(function () { D.w = null; majPoids(); info('La place est rendue.'); return peser(); }).catch(function () {}); }
  };
  /* gestes qu’un second toucher, arrivé juste après un changement d’écran, ne doit pas déclencher à la place du joueur */
  var PRUDENTS = ['partir', 'reprise', 'oublier', 'partir-pret', 'partir-avant', 'balade', 'chronometrer', 'rouler', 'telecharger', 'manche', 'revanche', 'reprendre', 'passer', 'passer-oui', 'arreter', 'arreter-oui', 'neuve', 'neuve-oui', 'non', 'terminer', 'changer',
    'annuler', 'essayer', 'fiche', 'rejouer', 'retour', 'garder', 'garder-non', 'tout', 'tout-stop', 'effacer-oui', 'effacer-non'];
  /* le second coup d’un doigt qui rebondit : au même endroit, juste après, et la touche n’est déjà plus la même */
  function rebond(ev, a) {
    var t = Date.now(), x = V.touche, oui = !!x && ev.detail > 0 && a !== x.a && t - x.t < 650 && Math.abs(ev.clientX - x.x) < 24 && Math.abs(ev.clientY - x.y) < 24;
    if (!oui && ev.detail > 0) V.touche = { t: t, x: ev.clientX, y: ev.clientY, a: a };
    return oui;
  }
  /* page pincée : la 3D s’ouvrirait agrandie, les commandes hors de l’écran, et sans plus pouvoir la réduire. La touche le dit elle-même, et reprend son nom dès que la page est revenue */
  var OUVRENT = /^(partir|reprise|partir-pret|partir-avant|balade|chronometrer|rouler|rejouer|s-partir|s-partir-oui|s-pret|s-rejoint)$/;
  function agrandie(b) {
    var v = root.visualViewport;
    function trop() { return !!v && v.width < document.documentElement.clientWidth * 0.95; }
    if (!trop()) return false;
    b.textContent = 'Page agrandie\u00a0: pincez-la pour la réduire';
    son('error');
    v.addEventListener('resize', function f() { if (trop()) return; v.removeEventListener('resize', f); if (visible()) montre(true); });
    return true;
  }
  function surClic(ev) {
    var b = ev.target.closest && ev.target.closest('[data-a]'), a;
    if (!b || b.disabled) return;
    a = b.getAttribute('data-a');
    if (!possede(GESTES, a) || PRUDENTS.indexOf(a) !== -1 && (Date.now() - V.quand < 320 || rebond(ev, a))) return;
    if (OUVRENT.test(a) && agrandie(b)) return;
    if (!b.classList.contains('qd-go')) renonce();
    GESTES[a](b.getAttribute('data-v'), b.getAttribute('data-c'), b, ev);
  }
  function surSaisie(ev) {
    var e = ev.target, c = e.getAttribute && e.getAttribute('data-c'), i;
    if (e.type === 'range' && possede(BORNES, c)) {
      e.style.setProperty('--p', ((e.value - e.min) / (e.max - e.min)).toFixed(3));
      V.prog.reglages[c] = centieme(+e.value);
      if (ev.type === 'change') { enregistre(); son('select'); }
    } else if (e.type === 'text' && e.hasAttribute('data-i')) {
      i = +e.getAttribute('data-i');
      noms()[i] = e.value.slice(0, 14);
      if (ev.type === 'change') { // des prénoms neufs : la manche d’avant ne leur appartient pas
        var t = V.prog.tour, l = nomsSains(V.noms);
        if (!t.manche && l.length > 1) { t.noms = l; enregistre(); }
      }
    }
  }
  function surTouche(ev) { // Entrée passe au prénom suivant
    var e = ev.target, l, i;
    if (ev.key !== 'Enter' || e.type !== 'text') return;
    ev.preventDefault();
    l = V.racine.querySelectorAll('.qd-noms input'); i = +e.getAttribute('data-i') + 1;
    if (l[i]) l[i].focus(); else e.blur();
  }
  function rendPlein() { // l’écran 3D s’est refermé avant que le téléphone n’accorde le plein écran : on le rend dès qu’il arrive
    var d = document, f = d.exitFullscreen || d.webkitExitFullscreen, p;
    if (!f || !(d.fullscreenElement || d.webkitFullscreenElement) || d.getElementById('sim-plein') || d.body.getAttribute('data-jeu') !== 'quad') return;
    try { p = f.call(d); if (p && p.catch) p.catch(function () {}); } catch (e) {}
  }
  var minuteurInfo = 0;
  function info(t) { // la petite bulle de la coque
    var e = document.getElementById('toast');
    if (!e) return;
    e.textContent = t;
    e.classList.add('hidden'); void e.offsetWidth; e.classList.remove('hidden');
    clearTimeout(minuteurInfo);
    minuteurInfo = setTimeout(function () { e.classList.add('hidden'); }, 3200);
  }

  /* ================================================================
   * 7. « Rouler ensemble » (docs/JEU-QUAD.md, § 8.3) : ici, la porte. Le salon, js/sim/quad-salon.js, ne vient qu’en l’ouvrant
   * ================================================================ */
  var L = null, SALLES = /^(plusieurs|rejoindre|salon|arrivee)$/;   // L : le salon, une fois là
  ICONES.ensemble = ic('<circle cx="8.5" cy="8" r="3.2"/><circle cx="16.8" cy="9.4" r="2.5"/><path d="M2.5 19.5c.3-4.2 2.6-6.3 6-6.3s5.7 2.1 6 6.3M16 14.4c3-.6 5.2 1 5.5 4.6"/>');
  function porte(vue) {
    if (L) { L.entre(vue); return; }
    if (D.occupe) abandonne();
    aller(vue);
    GG.sim.charge.scripts(['quad-salon'], 'quad').then(function (absents) {
      if (absents.length) throw erreurDe('script', absents);
      return GG.sim.quadSalon.feuille();
    }).then(function () {
      installe();
      if (SALLES.test(V.vue)) L.entre(V.vue);                  // sauf si l’on est déjà reparti
    }).catch(function (x) {
      if (!x.code) console.error(x);
      if (L || !SALLES.test(V.vue)) return;
      V.erreur = messageDe(x); montre(true); son('error');
    });
  }
  function vuePorte() {
    return RETOUR + '<div class="qd-tete"><h2>' + (V.vue === 'rejoindre' && V.de ? esc(V.de) + ' vous invite' : 'Rouler ensemble') + '</h2></div>' + bas(V.erreur ? go('Réessayer', 'ensemble') + liens(lien('Chacun son tour', 'chacun')) :
      '<div class="qd-patience porte" role="status"><i></i><p>On vous ouvre…<small>Le réseau se fait attendre.</small></p></div>', true);
  }
  function installe() { // ce que le menu prête au salon : mêmes noms, même ordre là-bas
    return L = L || GG.sim.quadSalon(mod, CASQUES, GESTES, ICONES, LIBRE, LUMIERES, PRUDENTS, QUATRE, RETOUR, TERRES, abandonne, affiche, aller, apporte, arreteTout, astre, bas, cadreSur, casque, choixCouleur, choixMachine, choixTerrain, cible, ciel, corps, de,
      demandeCapteur, demandeSur, distance, enHaut, enregistre, enumere, erreurDe, esc, fige, go, hasard, horsLigne, ic, ici, info, lance, leDepart, leParcours, leTerrain, lien, liens, lointains, lumiereDe, mele, meteoDe, metres, mo, moment, montre,
      morceau, nombre, objet, option, penche, peser, possede, pris, propre, punaise, question, reste, segments, son, teinteDe, uneFois, veille, vibre, vignette, visible);
  }
  function arrive(vue) { // une invitation passe devant tout ; en roulant, elle attend le retour
    vue = V.lien ? 'rejoindre' : vue;
    if (D.lance || !SALLES.test(vue)) return;
    V.lien = false;
    porte(vue);
  }
  /* la place dans une sortie, gardée dix minutes. sessionStorage : la page s’est rechargée, on y revient tout seul. localStorage : le téléphone a fermé l’appli, on le propose */
  mod._gardee = function (ou) { try { var g = JSON.parse(root[ou].getItem('gg-quad-salon')); return Date.now() - g.t < 6e5 && /^[hg]$/.test(g.r) && String(g.c).length > 3 ? g : null; } catch (e) { return null; } };
  mod.sortieGardee = function () { var g = mod._gardee('sessionStorage'); return g ? g.t : 0; };     // sa date
  /* js/app.js, à l’accueil : [titre, code, date] d’une invitation reçue pendant un autre jeu (elle passe devant tout), ou d’une sortie perdue de vue ; oui : on y va, sinon on l’oublie */
  mod.rappel = function () { var g = mod._gardee('localStorage'); return V.lien ? [(V.de || 'On') + ' vous attend', V.code, Infinity] : g ? ['Reprendre la sortie', g.c, g.t] : null; };
  mod.rappelle = function (oui) { try { if (!oui) localStorage.removeItem('gg-quad-salon'); else if (!V.lien) sessionStorage.setItem('gg-quad-salon', localStorage.getItem('gg-quad-salon')); } catch (e) {} if (!oui) V.lien = false; else if (!ici()) V.el = null; };
  mod.enQuittant = function () { return L ? L.quitte() : ''; };                                   // js/app.js, menu ☰ : la question à poser, si l’on ferme la sortie à d’autres
  mod.invite = function (code, qui) { // js/app.js : un lien d’invitation vient d’être touché. Rend vrai si notre menu, ouvert, s’en occupe
    V.code = propre(code, 8); V.de = propre(qui, 14); V.lien = true;
    if (ici()) arrive(); else V.el = null;                     // render() la trouvera
    return D.lance || !V.lien;
  };
  mod.cashout = function () { if (GG.sim && GG.sim.quadJeu && GG.sim.quadJeu.oublier) GG.sim.quadJeu.oublier(); if (L) L.ferme(); if (SALLES.test(V.vue)) V.vue = 'accueil'; };      // la coque : on quitte le jeu

  /* ---------- branchement sur la coque ---------- */
  var branche = false;
  /* l’appli se recharge pour changer de version (GG.recharger, js/app.js) : on note où l’on en est, et l’on y revient. Une manche de « Chacun son tour », elle, est gardée avec la progression */
  mod.avantRecharge = function () {
    var m = V.vue === 'fiche' ? V.mission : V.vue === 'prep' && V.cible ? V.cible.mission : null;
    sessionStorage.setItem('gg-quad-ou', JSON.stringify({ m: m ? m.id : '', o: V.vue === 'passe' || V.vue === 'podium' ? 'chronos' : V.onglet, q: V.qui, e: SALLES.test(V.vue) && [V.vue, V.code, V.de] }));
  };
  function retrouve() {
    var q = null, m;
    try { q = JSON.parse(sessionStorage.getItem('gg-quad-ou')); sessionStorage.removeItem('gg-quad-ou'); } catch (x) { /* mémoire refusée : le menu repart de l’affiche */ }
    if (!q) return;
    if (/^(missions|libre|chronos|garage|reglages)$/.test(q.o)) V.onglet = q.o;
    if (q.q === 'tour') V.qui = 'tour';
    m = q.m ? laMission(q.m) : null;
    if (m && chapitresOuverts(V.prog)[m.chapitre]) { V.onglet = 'missions'; V.mission = m; V.chapitre = m.chapitre; V.vue = 'fiche'; }
    if (q.e && SALLES.test(q.e[0])) { V.vue = q.e[0]; V.code = propre(q.e[1], 8); V.de = propre(q.e[2], 14); }
  }
  mod.render = function (el, ctx) {
    var d = ctx.state.dernier, autre = V.el !== el || !V.racine || V.racine.parentNode !== el;
    V.el = el; V.ctx = ctx; V.prog = lisProgres();
    if (autre) D.attend = null;
    if (autre && !D.occupe) { V.vue = 'accueil'; V.onglet = 'missions'; V.y = 0; V.erreur = ''; V.chapitre = ''; V.noms = null; V.efface = ''; V.sur = ''; D.pret = false; retrouve(); } // on revient d’ailleurs : le menu repart de l’affiche
    if (d && d.id !== V.bilan) {
      if (V.sauteBilan) V.bilan = d.id;
      else { V.vue = 'bilan'; V.quand = Date.now(); root.scrollTo(0, 0); if (d.reussi) setTimeout(function () { son('win'); }, 250); else son('lose', { volume: 0.6 }); }
    }
    V.sauteBilan = false;
    if (!branche) {
      branche = true;
      GG.sim.surRetour(function () { if (!visible() || V.vue === 'accueil' && V.onglet === 'missions') return false; if (V.vue === 'accueil' && !V.sur) change('missions'); else revient(); return true; });
      var relit = function () { if (!document.hidden) V.prog = lisProgres(); };                        // des étoiles gagnées dans une autre fenêtre : ce menu-ci ne les efface pas avec sa vieille copie
      root.addEventListener('storage', relit); document.addEventListener('visibilitychange', relit);
      document.addEventListener('visibilitychange', function () { if (!document.hidden && D.occupe) veille(true); });
      root.addEventListener('online', function () { if (D.aReprendre && V.vue === 'prep' && visible() && !pris()) { telecharger(); return; } if (visible() && !D.occupe) pesons(); });
      root.addEventListener('offline', function () { if (visible()) majPoids(); });
      ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (n) { document.addEventListener(n, rendPlein); });
      // l’écran 3D et ses commandes sont légers : prêts d’avance, le geste « En route » ouvre aussitôt le plein écran
      setTimeout(function () { GG.sim.charge.scripts(['inclinaison', 'ecran', 'commandes']); brancheFin(); }, 400);
    }
    montre(false, true);
    musique();
    if (autre || !D.w) pesons();          // à chaque entrée : un autre jeu 3D a pu apporter ou effacer une partie du décor
    if (autre) arrive(mod.sortieGardee() ? 'plusieurs' : V.vue);
  };

  /* accroches des essais Node et navigateur */
  mod.MISSIONS = MISSIONS; mod.CHAPITRES = CHAPITRES; mod._ASTUCES = ASTUCES; mod.MACHINES = MACHINES; mod.CARTES = CARTES; mod.DEPARTS = DEPARTS; mod.FRANCHIS = FRANCHIS; mod.CIELS = CIELS; mod.HEURES = HEURES; mod.PARCOURS = PARCOURS; mod.COULEURS = COULEURS;
  mod._V = V; mod._D = D; mod._PEU = PEU; mod._horsLigne = messageHorsLigne; mod._messageDe = messageDe;
  mod._assainit = assainit; mod._chapitresOuverts = chapitresOuverts; mod._suggestion = suggestion; mod._resultat = resultat; mod._fusionne = fusionne; mod._reglages = reglagesSains;
  mod._tour = { nomsSains: nomsSains, nouvelleManche: nouvelleManche, passage: passage, classement: classement, suivant: suivant };
  mod._poussent = poussent; mod._chrono = chrono; mod._plan = plan; mod._PLANS = PLANS; mod._COTES = COTES;
  mod._html = function (prog, vue, etat) { // une page en texte ; etat : des morceaux de V ou de D
    var k;
    V.prog = prog; V.vue = 'accueil'; V.onglet = vue; V.chapitre = ''; V.erreur = ''; V.noms = null; V.sur = '';
    for (k in etat) if (possede(D, k)) D[k] = etat[k]; else V[k] = etat[k];
    return { fiche: vueFiche, libre: vueLibre, chronos: vueChronos, garage: vueGarage, reglages: vueReglages, prep: vuePrep, passe: vuePasse, podium: vuePodium, bilan: vueBilan, missions: vueMissions }[vue]();
  };
  mod._installe = installe; mod._poseFin = poseFin;
  mod._demande = function (prog, genre, quoi) { V.prog = prog; return demande(genre === 'mission' ? cibleMission(laMission(quoi)) : genre === 'reprise' ? cibleMission(coupee().m, coupee()) : genre === 'chrono' ? cibleChrono() : genre === 'tour' ? cibleTour() : cibleLibre()); };

  // sans ses deux chargeurs (une mise à jour coupée en route), rien ne pourrait partir : le jeu ne s’inscrit pas, et la coque propose de recharger l’appli
  if (!root.document || GG.sim && GG.sim.charge && GG.sim.quadCharge) GG.register(mod);
  if (typeof module === 'object' && module.exports) module.exports = mod;
})(typeof self !== 'undefined' ? self : globalThis);
