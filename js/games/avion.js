/*
 * GGgames — Ciel d’Azur : simulation de vol au-dessus de la vraie Côte d’Azur.
 *
 * Ce fichier est chargé au démarrage de l’appli : il ne contient que le menu, la
 * progression et la table des missions. Le simulateur lui-même (js/sim/*, décor,
 * Three.js) se charge au premier « Décoller » : voir docs/JEUX-3D.md.
 *
 * Les missions 1 à 15 sont ici ; les 16 à 33, les chapitres « Imprévus », « Urgences » et « Maîtrise », les grades, le carnet de vol
 * et les urgences tirées au sort viennent de js/sim/avion-urgences.js (GG.sim.urgences), chargé juste avant dans index.html.
 * Une urgence tirée au sort (tirage:true) se vole comme une mission mais n’a pas d’étoiles : elle compte dans le carnet.
 *
 * UNE MISSION (GG.byId.avion.MISSIONS) :
 *   { id, n, nom, chapitre, avion, lieu, duree (min), niveau 1..5, heure 0..24, meteo, depart, brief, etapes, objectifs, carte }
 *   depart : { piste:'cannes-17', sens:'17' }                      au seuil de ce côté-là, moteur tournant, prêt à décoller
 *         ou { x, y, z, cap, vitesse (m/s), pente (deg), gaz 0..1, train, volets 0..1 }      en vol
 *   meteo  : { nom, nuages 0..1, base (m), visibilite (m), vent:{de (deg), force (m/s), rafales (m/s)}, pluie 0..1, houle 0..1 }
 *   etapes : [{ type, txt (consigne), radio? (tour ou moniteur), passage? (true : point de reprise), … }]
 *     {type:'decoller'}                      les roues ont quitté le sol et l’avion est à plus de 15 m
 *     {type:'altitude', min, max?}           {type:'vitesse', min}        m et m/s
 *     {type:'anneaux', liste:[{x,y,z,cap,r}]}  dans l’ordre ; en manquer un ne fait pas échouer (il n’est pas compté)
 *     {type:'pylones', liste:[{x,z,cap,cote}]} cote : le côté où passe L’AVION par rapport au pylône, vu dans le sens
 *                                            du parcours (cap) ; 'porte' : entre deux pylônes écartés de 70 m
 *     {type:'cap', cap, tol}                 tenir ce cap 4 s
 *     {type:'larguer', cibles:[{x,z,r}], hmax?}   colis en parachute
 *     {type:'ecoper'}                        remplir les soutes en mer
 *     {type:'feux', liste:[{x,z,r,force}]}   force : nombre de largages bien placés nécessaires ; on retourne écoper autant qu’il faut
 *     {type:'radeaux', liste:[{x,z}]}        trouver chacun, puis larguer le matériel de survie tout près
 *     {type:'figure', nom, duree?}           'boucle' | 'tonneau' | 'dos' | 'vol-tranche' | 'renversement'
 *     {type:'panne'}                         le moteur s’arrête dès que l’étape commence
 *     {type:'atterrir', pistes:[…], sens?, ils?}   ils : aiguilles d’approche affichées
 *     {type:'arreter'}                       immobile sur la piste
 *   objectifs : trois { txt, test:{type, valeur} }, un par étoile
 *     'fini' ; 'temps' ≤ s ; 'touche' ≤ m/s (vitesse verticale au poser) ; 'axe' ≤ m (écart à l’axe au poser) ;
 *     'zone' ≤ m (distance du seuil au point de poser) ; 'score' ≥ ; 'precision' ≤ m (écart moyen des largages) ;
 *     'sans-choc' ; 'anneaux' ≥ nombre franchis ; 'altmax' ≤ m et 'altmin' ≥ m (sur toute la mission, hors sol) ;
 *     'pylones' ≥ nombre passés du bon côté ; 'largages' ≤ nombre de largages d’eau
 *
 * EN EUROPE (docs/EUROPE.md, § 5.10), le vol libre remet { libre:true, europe:true, id:'libre', nom, lieu, avion, heure, meteo, vrai?, froid?,
 *   plan (celui du joueur : { de, deP, vers, versP, par:[{aero, nom} | {x, z, nom}], debut:'piste'|'vol'|'approche', noms:{de, vers}, km }),
 *   navigation (ce que GG.sim.navigation.preparer en a tiré) }.
 *
 * Coordonnées : mètres, repère du § 2 du cahier (x est, z sud). Elles ont été posées puis vérifiées sur
 * relief.bin, rivage.bin et vegetation.bin ; tests/test_avion.js les recontrôle.
 *
 * Progression : localStorage « gg-avion » { v, m:{id:{e:[0|1,0|1,0|1], s, t, r, n}}, reglages, libre, tirage:{niveau, avion}, carnet, vols,
 *   honneur (grade de l’avant-première), salue (le mot qui l’explique a été lu) } ; libre.ou dit où l’on vole, libre.plan garde le plan de vol.
 *   « gg-avion-vol » : un vol d’Europe laissé en route, écrit par js/sim/avion-jeu.js, proposé ici pendant deux jours.
 * Images : img/avion-*.webp, photos prises dans le jeu lui-même (voir IMAGES).
 */
(function (root) {
  'use strict';
  var GG = root.GG;
  var UR = GG.sim && GG.sim.urgences || null;

  /* ================================================================
   * 1. Les avions, les ciels, les missions
   * ================================================================ */
  /* la croisière d’un avion de ligne est celle des grands vols, à onze mille mètres (km/h) ; sa montée, manette à fond, de 300 à 1 300 m (m/s) */
  var AVIONS = {
    cigale: { nom: 'Cigale', genre: 'Avion école, 4 places', a: '#ffd23f', b: '#f08a24',
      txt: 'Aile haute, moteur de 180 ch, caractère en or. Elle pardonne tout, se pose court et montre bien le paysage.',
      fiche: [['Croisière', 222, 'v'], ['Approche', 120, 'v'], ['Décrochage', 89, 'v'], ['Masse', '1,1 t'], ['Moteur', '180 ch'], ['Plané', '9 pour 1']],
      notes: { 'Facilité': 5, 'Vitesse': 2, 'Agilité': 3 } },
    mistral: { nom: 'Mistral', genre: 'Voltige, 2 places', a: '#ff5a5f', b: '#b3123c',
      txt: '300 chevaux pour 800 kg et un tour complet en une seconde. Vif comme son nom\u00a0: à piloter du bout des doigts.',
      fiche: [['Croisière', 333, 'v'], ['Approche', 148, 'v'], ['Décrochage', 107, 'v'], ['Masse', '0,8 t'], ['Moteur', '300 ch'], ['Limites', '± 8 g']],
      notes: { 'Facilité': 2, 'Vitesse': 3, 'Agilité': 5 } },
    pelican: { nom: 'Pélican', genre: 'Bombardier d’eau amphibie', a: '#ffb52e', b: '#d8371c',
      txt: 'Deux turbopropulseurs et une coque de bateau. Il écope 6 000 litres en une douzaine de secondes, au ras des vagues.',
      fiche: [['Croisière', 333, 'v'], ['Approche', 157, 'v'], ['Écopage', 148, 'v'], ['Masse', '19 t'], ['Moteurs', '2 turbines'], ['Eau', '6 000 l']],
      notes: { 'Facilité': 3, 'Vitesse': 3, 'Agilité': 2 } },
    comete: { nom: 'Comète', genre: 'Biréacteur de ligne, 150 places', a: '#5ec8ff', b: '#2447c9',
      txt: 'Soixante tonnes qui se pilotent loin devant\u00a0: anticipez, soyez doux, et la Riviera défile en silence.',
      fiche: [['Croisière', 830, 'v'], ['Approche', 250, 'v'], ['Décrochage', 202, 'v'], ['Masse', '62 t'], ['Moteurs', '2 réacteurs'], ['Montée', 25, 'm']],
      notes: { 'Facilité': 2, 'Vitesse': 5, 'Agilité': 1 } },
    zenith: { nom: 'Zénith', genre: 'Quadriréacteur, 380 places', a: '#e2574c', b: '#1b1f4e',
      txt: 'Quatre réacteurs et 64 mètres d’envergure. Il ne fait rien vite, sauf avancer\u00a0: décidez tôt, touchez à peine, et laissez-le venir.',
      fiche: [['Croisière', 880, 'v'], ['Approche', 269, 'v'], ['Décrochage', 219, 'v'], ['Masse', '270 t'], ['Moteurs', '4 réacteurs'], ['Envergure', '64 m']],
      notes: { 'Facilité': 1, 'Vitesse': 5, 'Agilité': 1 } }
  };

  var CHAPITRES = [
    { id: 'ecole', nom: 'École', ic: '🎓', seuil: 0, txt: 'Décoller, viser juste, se poser\u00a0: les trois gestes du pilote.' },
    { id: 'utile', nom: 'Utile', ic: '🧯', seuil: 2, txt: 'Livrer, éteindre, secourir\u00a0: on compte sur vous.' },
    { id: 'sensations', nom: 'Sensations', ic: '🎢', seuil: 4, txt: 'Au ras de l’eau, la tête en bas, au fond des gorges.' },
    { id: 'sangfroid', nom: 'Sang-froid', ic: '🧊', seuil: 7, txt: 'Panne, montagne, vent de travers\u00a0: gardez la main légère.' },
    { id: 'ligne', nom: 'Ligne', ic: '👨‍✈️', seuil: 10, txt: 'Soixante tonnes, cent cinquante passagers, et la nuit qui tombe.' }
  ].concat(UR ? UR.CHAPITRES : []);

  function vent(de, force, rafales) { return { de: de, force: force, rafales: rafales || 0 }; }
  function A(l) { return l.map(function (p) { return { x: p[0], y: p[1], z: p[2], cap: p[3], r: p[4] }; }); }
  /* la fin de tous les circuits de la Comète à Nice : la sortie du demi-tour devant Antibes, puis la finale 04 droite. Le demi-tour est un seul arc de 2,8 km
     de rayon, avec une porte tous les 50 à 60° : un avion de ligne qu’on n’a pas assez ralenti y tient encore, et chaque mission y entre par la tangente */
  var CIRCUIT_NICE = [[-5256, 490, 9694, 342, 130], [-4674, 405, 6955, 42, 110], [-2879, 270, 4952, 42, 100], [-1410, 155, 3315, 42, 80]];

  var MISSIONS = [
    { id: 'envol', n: 1, nom: 'Premier envol', chapitre: 'ecole', avion: 'cigale', lieu: 'Cannes et sa baie', duree: 3, niveau: 1,
      heure: 10, meteo: { nom: 'Grand beau', nuages: 0.15, base: 1800, visibilite: 40000, vent: vent(170, 2, 0), pluie: 0, houle: 0.15 },
      depart: { piste: 'cannes-17', sens: '17' }, carte: { x: -17700, z: 17100 },
      brief: 'Votre moniteur est assis à côté de vous, la piste est à vous. Pleins gaz, levez le nez quand il vous le dit, puis suivez les anneaux au-dessus de la baie de Cannes, jusqu’à la Croisette.',
      etapes: [
        { type: 'decoller', txt: 'Pleins gaz, puis tirez doucement le manche', radio: 'Cannes tour à Cigale, vent calme, autorisée au décollage piste 17. Bon premier vol\u00a0!' },
        { type: 'altitude', min: 60, txt: 'Montez à 60 m', radio: 'Parfait. Gardez le nez juste au-dessus de l’horizon, on grimpe tranquillement.' },
        { type: 'anneaux', txt: 'Suivez les anneaux', radio: 'Vous voyez l’anneau devant vous\u00a0? Visez le centre, petits gestes, on regarde loin.',
          liste: A([[-19172, 85, 14705, 165, 55], [-18850, 120, 15550, 144, 55], [-18050, 150, 16150, 112, 55], [-17000, 175, 16250, 84, 50],
            [-15950, 200, 15900, 60, 50], [-15150, 210, 15200, 48, 50], [-14450, 215, 14550, 66, 45], [-13550, 220, 14450, 84, 45]]) }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Franchir les 8 anneaux', test: { type: 'anneaux', valeur: 8 } },
        { txt: 'Terminer en moins de 4 minutes', test: { type: 'temps', valeur: 240 } }] },

    { id: 'bercail', n: 2, nom: 'Retour au bercail', chapitre: 'ecole', avion: 'cigale', lieu: 'Baie de La Napoule', duree: 3, niveau: 2,
      heure: 11, meteo: { nom: 'Beau temps', nuages: 0.25, base: 1500, visibilite: 30000, vent: vent(340, 2.5, 0), pluie: 0, houle: 0.15 },
      depart: { x: -14600, y: 330, z: 17900, cap: 275, vitesse: 48, pente: 0, gaz: 0.5, train: true, volets: 0 }, carte: { x: -21300, z: 11300 },
      brief: 'Se poser, c’est tout un art\u00a0: un cap, une pente, une vitesse. Descendez d’anneau en anneau vers la piste 35, par la mer, et touchez le plus doucement possible.',
      etapes: [
        { type: 'anneaux', txt: 'Descendez d’anneau en anneau', radio: 'Cannes tour, piste 35 en service, vent du nord léger. Vous êtes numéro un.',
          liste: A([[-16000, 300, 17800, 280, 55], [-17300, 262, 17450, 291, 50], [-18826, 170, 16624, 332, 45], [-18995, 110, 15689, 350, 42], [-19137, 66, 14902, 350, 38]]) },
        { type: 'atterrir', pistes: ['cannes-17'], sens: '35', txt: 'Posez-vous sur la piste 35', radio: 'Autorisée à l’atterrissage. Réduisez les gaz au-dessus du seuil, et accompagnez-la jusqu’à la piste.' },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', radio: 'Joli\u00a0! Maintenant, freinez en gardant l’axe.' }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Toucher en douceur (moins de 2 m/s)', test: { type: 'touche', valeur: 2 } },
        { txt: 'Se poser à moins de 8 m de l’axe', test: { type: 'axe', valeur: 8 } }] },

    { id: 'iles', n: 3, nom: 'Le tour des îles', chapitre: 'ecole', avion: 'cigale', lieu: 'Îles de Lérins', duree: 10, niveau: 2,
      heure: 17.5, meteo: { nom: 'Lumière du soir', nuages: 0.2, base: 1600, visibilite: 35000, vent: vent(330, 3, 1), pluie: 0, houle: 0.2 },
      depart: { piste: 'cannes-17', sens: '17' }, carte: { x: -9900, z: 17900 },
      brief: 'Votre premier vol tout seul\u00a0! Longez la Croisette, contournez Sainte-Marguerite et Saint-Honorat, puis rentrez vous poser à Cannes. La lumière du soir est pour vous.',
      etapes: [
        { type: 'decoller', txt: 'Décollez piste 17', radio: 'Cannes tour, autorisée au décollage, virage à gauche vers la Croisette. Bon premier solo\u00a0!' },
        { type: 'anneaux', txt: 'Faites le tour des îles', radio: 'Gardez les îles sur votre droite. Le fort Royal, puis l’abbaye\u00a0: ouvrez l’œil.', passage: true,
          liste: A([[-18650, 125, 15350, 125, 80], [-17300, 190, 15550, 90, 80], [-15300, 230, 15100, 82, 80], [-13100, 250, 14950, 89, 75],
            [-11000, 250, 15050, 101, 75], [-9250, 250, 15650, 135, 75], [-8650, 250, 16850, 186, 75], [-9700, 245, 17950, 239, 75],
            [-11900, 235, 18250, 268, 75], [-14300, 225, 18100, 277, 75], [-16700, 205, 17650, 290, 70], [-18853, 165, 16477, 333, 60], [-19083, 83, 15197, 350, 45]]) },
        { type: 'atterrir', pistes: ['cannes-17'], sens: '35', txt: 'Posez-vous sur la piste 35', radio: 'Piste 35, vent de face, autorisée à l’atterrissage.', passage: true },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', radio: 'Bienvenue à Cannes. Vous voilà lâché\u00a0!' }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Franchir les 13 anneaux', test: { type: 'anneaux', valeur: 13 } },
        { txt: 'Toucher en douceur (moins de 1,8 m/s)', test: { type: 'touche', valeur: 1.8 } }] },

    { id: 'colis', n: 4, nom: 'Colis pour les îles', chapitre: 'utile', avion: 'cigale', lieu: 'Îles de Lérins', duree: 5, niveau: 2,
      heure: 9, meteo: { nom: 'Brise du matin', nuages: 0.3, base: 1400, visibilite: 28000, vent: vent(90, 3.5, 1), pluie: 0, houle: 0.3 },
      depart: { x: -8100, y: 220, z: 15450, cap: 268, vitesse: 50, pente: 0, gaz: 0.55, train: true, volets: 0 }, carte: { x: -11300, z: 15300 },
      brief: 'Plus de bateau ce matin, et l’on attend des médicaments sur les îles. Trois colis en parachute, trois cibles\u00a0: pensez au vent, il les pousse vers l’ouest.',
      etapes: [
        { type: 'larguer', cibles: [{ x: -11720, z: 15720, r: 60 }], hmax: 250, txt: 'Larguez sur l’esplanade du fort Royal', radio: 'Ici le fort. La cible est posée sur l’esplanade, on vous entend arriver\u00a0!' },
        { type: 'larguer', cibles: [{ x: -11850, z: 17460, r: 50 }], hmax: 250, txt: 'Larguez sur les vignes de Saint-Honorat', radio: 'Ici l’abbaye. Visez les vignes, entre les deux bois. Et pas les frères\u00a0!', passage: true },
        { type: 'larguer', cibles: [{ x: -11150, z: 16420, r: 40 }], hmax: 250, txt: 'Larguez dans la clairière de Sainte-Marguerite', radio: 'Dernier colis pour la maison forestière. La clairière est petite, prenez votre temps.', passage: true }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Précision moyenne de 25 m', test: { type: 'precision', valeur: 25 } },
        { txt: 'Terminer en moins de 5 minutes', test: { type: 'temps', valeur: 300 } }] },

    { id: 'feu', n: 5, nom: 'Feu dans l’Estérel', chapitre: 'utile', avion: 'pelican', lieu: 'Massif de l’Estérel', duree: 10, niveau: 3,
      heure: 16, meteo: { nom: 'Chaud et sec', nuages: 0.1, base: 2500, visibilite: 25000, vent: vent(300, 5, 2), pluie: 0, houle: 0.2 },
      /* bas, déjà à la vitesse d’écopage, avec sept kilomètres d’eau devant soi ; la route passe à 600 m au sud du paquebot au mouillage (decor.js) */
      depart: { x: -12800, y: 70, z: 17900, cap: 294, vitesse: 56, pente: 0, gaz: 0.28, train: false, volets: 0 }, carte: { x: -23200, z: 17500 },
      brief: 'Trois départs de feu au-dessus de Théoule. Effleurez la mer pour remplir les soutes, montez dans la fumée, larguez juste avant les flammes, et recommencez jusqu’à la dernière braise.',
      etapes: [
        { type: 'ecoper', txt: 'Écopez dans la baie, au ras de l’eau', radio: 'Pélican 21, plan d’eau dégagé. Touchez la mer à plat, l’écope fait le reste.' },
        { type: 'feux', txt: 'Éteignez les trois foyers', radio: 'Pélican 21, trois foyers en vue, le vent pousse vers le sud-est. Attention au relief en remontant.', passage: true,
          /* en pleine forêt, au bord de la vallée : on y arrive et on en repart bas. Le premier foyer décide du repère d’écopage (planEau) : ici, au
             nord des flammes, donc on rentre par la plaine et la plage. Quatre-vingt-dix mètres plus à l’est ou à l’ouest, il le mettrait plein est, et
             le demi-tour partirait dans la montagne */
          liste: [{ x: -21450, z: 16470, r: 70, force: 1 }, { x: -20940, z: 16610, r: 80, force: 1 }, { x: -22150, z: 16790, r: 85, force: 1 }] }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Un seul largage par foyer', test: { type: 'largages', valeur: 3 } },
        { txt: 'Terminer en moins de 9 min 40', test: { type: 'temps', valeur: 580 } }] },

    { id: 'naufrages', n: 6, nom: 'Naufragés', chapitre: 'utile', avion: 'pelican', lieu: 'Au large du cap d’Antibes', duree: 5, niveau: 3,
      heure: 18.1, meteo: { nom: 'Coup de vent', nuages: 0.75, base: 600, visibilite: 9000, vent: vent(110, 9, 4), pluie: 0.15, houle: 0.65 },
      depart: { x: -1500, y: 260, z: 12600, cap: 85, vitesse: 65, pente: 0, gaz: 0.55, train: false, volets: 0 }, carte: { x: 5600, z: 12300 },
      brief: 'Un voilier a coulé, trois radeaux dérivent dans la houle et le jour baisse. Cherchez les fusées rouges, passez bas au-dessus de chaque radeau et larguez le matériel de survie tout près.',
      etapes: [
        { type: 'radeaux', txt: 'Trouvez les radeaux et larguez le matériel', radio: 'CROSS à Pélican 21\u00a0: trois radeaux signalés à l’est de votre position. Ils ont des fusées, guettez l’horizon.',
          liste: [{ x: 3400, z: 11700 }, { x: 6900, z: 14300 }, { x: 9600, z: 10600 }] }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Matériel à moins de 40 m en moyenne', test: { type: 'precision', valeur: 40 } },
        { txt: 'Terminer en moins de 6 minutes', test: { type: 'temps', valeur: 360 } }] },

    { id: 'panne', n: 7, nom: 'Panne au-dessus de la baie', chapitre: 'sangfroid', avion: 'cigale', lieu: 'Baie de Cannes', duree: 4, niveau: 3,
      heure: 14, meteo: { nom: 'Beau temps', nuages: 0.35, base: 1700, visibilite: 30000, vent: vent(350, 3, 1), pluie: 0, houle: 0.2 },
      depart: { x: -13200, y: 1050, z: 17600, cap: 300, vitesse: 50, pente: 0, gaz: 0.6, train: true, volets: 0 }, carte: { x: -14600, z: 17300 },
      brief: 'Tout va bien. Jusqu’au moment où le moteur se tait. Avec 1 000 mètres sous les ailes, la Cigale plane près de neuf kilomètres\u00a0: choisissez votre piste, gardez de la vitesse, et respirez.',
      etapes: [
        { type: 'cap', cap: 300, tol: 12, txt: 'Tenez le cap 300', radio: 'Cannes tour, tout est calme, poursuivez au cap 300.' },
        { type: 'panne', txt: 'Panne moteur\u00a0!' },          /* une seconde : ce que dit la radio vient avec l’étape suivante, où l’on a le temps de le lire */
        { type: 'atterrir', pistes: ['cannes-17', 'cannes-04'], txt: 'Planez jusqu’à une piste de Cannes', radio: 'Vous fumez, Cigale\u00a0! Toutes les pistes sont à vous. Visez 130\u00a0km/h, et gardez de la hauteur\u00a0: les volets vous la feront perdre.' },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', radio: 'Quel sang-froid\u00a0! Les pompiers vous applaudissent.' }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Toucher à moins de 2,2 m/s', test: { type: 'touche', valeur: 2.2 } },
        { txt: 'Se poser à moins de 400 m du seuil', test: { type: 'zone', valeur: 400 } }] },

    { id: 'slalom', n: 8, nom: 'Slalom des Anges', chapitre: 'sensations', avion: 'mistral', lieu: 'Baie des Anges, Nice', duree: 3, niveau: 3,
      heure: 11.5, meteo: { nom: 'Grand beau', nuages: 0.1, base: 2000, visibilite: 40000, vent: vent(120, 2, 0), pluie: 0, houle: 0.1 },
      depart: { x: 2950, y: 70, z: 900, cap: 6, vitesse: 75, pente: -1, gaz: 0.75, train: true, volets: 0 }, carte: { x: 4200, z: -1900 },
      brief: 'Dix-huit pylônes gonflables entre l’aéroport et le château, et toute la Promenade pour public. Restez au ras de l’eau, basculez d’une aile sur l’autre, et surveillez le chrono.',
      etapes: [
        { type: 'pylones', txt: 'Enchaînez les pylônes, au ras de l’eau', radio: 'Mistral, fumigènes, chrono à la première porte. Trois, deux, un, partez\u00a0!',
          liste: [['porte', 3150, -700, 8], ['gauche', 3270, -1500, 16], ['droite', 3580, -2230, 31], ['gauche', 4060, -2830, 49], ['droite', 4720, -3230, 67],
            ['gauche', 5450, -3430, 84], ['gauche', 6200, -3400, 106], ['gauche', 6860, -3020, 143], ['gauche', 7060, -2350, 188], ['porte', 6700, -1760, 235],
            ['droite', 6200, -1600, 252], ['gauche', 5700, -1440, 252], ['droite', 5200, -1280, 252], ['gauche', 4700, -1120, 252], ['droite', 4200, -960, 252],
            ['gauche', 3700, -800, 252], ['droite', 3200, -640, 252], ['porte', 2700, -480, 252]].map(function (p) { return { x: p[1], z: p[2], cap: p[3], cote: p[0] }; }) }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Les 18 pylônes du bon côté', test: { type: 'pylones', valeur: 18 } },
        { txt: 'Terminer en moins de 2 min 45', test: { type: 'temps', valeur: 165 } }] },

    { id: 'voltige', n: 9, nom: 'Voltige', chapitre: 'sensations', avion: 'mistral', lieu: 'Au large de Nice', duree: 4, niveau: 4,
      heure: 15, meteo: { nom: 'Grand beau', nuages: 0.2, base: 2200, visibilite: 40000, vent: vent(100, 2, 0), pluie: 0, houle: 0.15 },
      depart: { x: 4200, y: 900, z: 3600, cap: 65, vitesse: 85, pente: 0, gaz: 0.8, train: true, volets: 0 }, carte: { x: 8900, z: 3300 },
      brief: 'Le ciel est réservé, les juges ont levé la tête. Enchaînez les six figures\u00a0: ils regardent la régularité, l’axe, et votre altitude.',
      etapes: [
        { type: 'figure', nom: 'tonneau', txt: 'Un tonneau\u00a0: le manche à fond d’un côté', radio: 'Zone de voltige active pour vous. Commencez en douceur, un tonneau.' },
        { type: 'figure', nom: 'boucle', txt: 'Une boucle\u00a0: pleins gaz et tirez jusqu’au bout', radio: 'Prenez de la vitesse, puis tirez franchement. Regardez l’horizon revenir.' },
        { type: 'figure', nom: 'dos', duree: 5, txt: 'Vol dos, 5 secondes', radio: 'Sur le dos\u00a0! La mer est au-dessus de votre tête, et tout va bien. Tenez cinq secondes.' },
        { type: 'figure', nom: 'vol-tranche', duree: 3, txt: 'Vol tranche, 3 secondes\u00a0: ailes à la verticale', radio: 'Une aile vers la mer, l’autre vers le ciel. Tenez.' },
        { type: 'figure', nom: 'renversement', txt: 'Un renversement\u00a0: montée verticale, pivotez, plongez', radio: 'Cabrez à la verticale, attendez que l’avion s’essouffle, et basculez.' },
        { type: 'figure', nom: 'boucle', txt: 'Une dernière boucle pour les juges', radio: 'Et pour finir, votre plus belle boucle\u00a0!' }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Atteindre 6 000 points', test: { type: 'score', valeur: 6000 } },
        { txt: 'Ne jamais passer sous 200 m', test: { type: 'altmin', valeur: 200 } }] },

    { id: 'loup', n: 10, nom: 'Les gorges du Loup', chapitre: 'sensations', avion: 'mistral', lieu: 'De Gréolières à Pont-du-Loup', duree: 3, niveau: 4,
      heure: 12.5, meteo: { nom: 'Beau temps', nuages: 0.3, base: 1900, visibilite: 35000, vent: vent(180, 2, 1), pluie: 0, houle: 0.1 },
      depart: { x: -23600, y: 930, z: -13500, cap: 88, vitesse: 75, pente: -4, gaz: 0.55, train: true, volets: 0 }, carte: { x: -17200, z: -9300 },
      brief: 'Le Loup a creusé sept kilomètres de gorges dans le calcaire. Descendez-les plus bas que les falaises, d’anneau en anneau, jusqu’aux toits de Pont-du-Loup.',
      etapes: [
        { type: 'anneaux', txt: 'Descendez la rivière d’anneau en anneau', radio: 'Vallée dégagée, aucun autre avion. À vous de jouer, et ne quittez pas la rivière des yeux.',
          liste: A([[-20989, 680, -13382, 87, 40], [-20211, 655, -13440, 91, 40], [-19438, 635, -13360, 113, 40], [-18880, 622, -12900, 139, 40],
            [-18470, 600, -12200, 147, 40], [-18030, 590, -11570, 152, 40], [-17740, 570, -10850, 154, 40], [-17360, 560, -10170, 155, 40],
            [-17090, 545, -9450, 153, 40], [-16665, 500, -8805, 159, 40], [-16540, 455, -8040, 179, 40], [-16650, 395, -7264, 192, 40],
            [-16850, 322, -6516, 196, 40], [-17070, 268, -5761, 185, 40], [-16990, 242, -5010, 159, 40], [-16540, 232, -4390, 144, 40]]) }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Franchir les 16 anneaux', test: { type: 'anneaux', valeur: 16 } },
        { txt: 'Terminer en moins de 3 min 10', test: { type: 'temps', valeur: 190 } }] },

    { id: 'altisurface', n: 11, nom: 'L’altisurface', chapitre: 'sangfroid', avion: 'cigale', lieu: 'Cipières, 1 111 m d’altitude', duree: 5, niveau: 4,
      heure: 8.5, meteo: { nom: 'Matin d’altitude', nuages: 0.2, base: 2600, visibilite: 45000, vent: vent(80, 2, 1), pluie: 0, houle: 0.1 },
      depart: { x: -21800, y: 1340, z: -13650, cap: 268, vitesse: 48, pente: 0, gaz: 0.6, train: true, volets: 0 }, carte: { x: -26900, z: -11700 },
      brief: 'Une bande d’herbe sur une crête, qui monte de 28 mètres en 600. On s’y pose toujours vers le haut, avec un filet de gaz, et on ne remet pas la montagne à plus tard\u00a0: visez l’entrée.',
      etapes: [
        { type: 'anneaux', txt: 'Contournez la crête par l’ouest', radio: 'Cipières, terrain libre. La manche à air est molle, bonne nouvelle.',
          liste: A([[-23500, 1330, -13600, 268, 60], [-25300, 1325, -13500, 266, 60], [-27100, 1310, -13350, 262, 60], [-28700, 1290, -13050, 247, 60],
            [-29750, 1245, -12400, 180, 60], [-29156, 1195, -11481, 62, 50], [-28495, 1152, -11678, 73, 40]]) },
        { type: 'atterrir', pistes: ['cipieres-07'], sens: '07', txt: 'Posez-vous vers le haut de la pente', radio: 'L’herbe est sèche. Méfiez-vous de la pente\u00a0: elle vient à vous plus vite qu’une piste plate.', passage: true },
        { type: 'arreter', txt: 'Arrêtez-vous sur la piste', radio: 'Bravo\u00a0! Le café est prêt, et la vue est gratuite.' }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Se poser dans les 200 premiers mètres', test: { type: 'zone', valeur: 200 } },
        { txt: 'Toucher à moins de 2,2 m/s', test: { type: 'touche', valeur: 2.2 } }] },

    { id: 'mistral', n: 12, nom: 'Coup de mistral', chapitre: 'sangfroid', avion: 'comete', lieu: 'Nice, piste 04 droite', duree: 3, niveau: 4,
      heure: 15.5, meteo: { nom: 'Mistral', nuages: 0.15, base: 2500, visibilite: 60000, vent: vent(315, 12, 5), pluie: 0, houle: 0.55 },
      depart: { x: -5250, y: 520, z: 9542, cap: 30, vitesse: 82, pente: -1, gaz: 0.5, train: false, volets: 0.3 }, carte: { x: 1500, z: 900 },
      brief: 'Ciel lavé, visibilité parfaite… et 45 km/h de vent en plein travers. Gardez l’axe en laissant le nez dans le vent, et redressez l’avion juste avant de toucher.',
      etapes: [
        { type: 'anneaux', txt: 'Alignez-vous sur la piste 04 droite', radio: 'Nice tour à Comète 512\u00a0: vent du 315, 24 nœuds, rafales 34. Rappelez si vous remettez les gaz.',
          liste: A([[-4214, 375, 6441, 32, 120], [-2745, 260, 4803, 42, 100], [-1343, 150, 3240, 42, 80]]) },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', txt: 'Posez-vous sur la 04 droite', radio: 'Comète 512, autorisée à l’atterrissage 04 droite. Bon courage.', passage: true },
        { type: 'arreter', txt: 'Freins et inverseurs, gardez l’axe', radio: 'Superbe. Vos passagers applaudissent, écoutez.' }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Toucher à moins de 10 m de l’axe', test: { type: 'axe', valeur: 10 } },
        { txt: 'Toucher à moins de 2,5 m/s', test: { type: 'touche', valeur: 2.5 } }] },

    { id: 'nuit', n: 13, nom: 'Nuit sur la baie', chapitre: 'ligne', avion: 'comete', lieu: 'De Monaco à Nice', duree: 6, niveau: 3,
      heure: 22, meteo: { nom: 'Nuit claire', nuages: 0.1, base: 2500, visibilite: 40000, vent: vent(20, 3, 0), pluie: 0, houle: 0.15 },
      depart: { x: 15600, y: 950, z: -5600, cap: 226, vitesse: 118, pente: -1, gaz: 0.45, train: false, volets: 0 }, carte: { x: 9900, z: -200 },
      brief: 'Dernier vol de la journée. Monaco scintille derrière vous\u00a0; devant, le cap Ferrat, puis Nice. Descendez le long de cette guirlande, faites demi-tour devant Antibes et posez-vous dans les lumières.',
      etapes: [
        { type: 'anneaux', txt: 'Descendez le long de la côte', radio: 'Bonsoir Comète 512, Nice approche. Le ciel est à vous\u00a0: vent arrière main droite pour la 04 droite.',
          liste: A([[12600, 880, -2700, 228, 130], [8923, 815, 224, 222, 130], [5778, 750, 3716, 222, 130], [2633, 685, 7209, 222, 130],
            [-512, 620, 10702, 222, 130], [-3175, 560, 11567, 282, 130]].concat(CIRCUIT_NICE)) },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, txt: 'Posez-vous sur la 04 droite', radio: 'Comète 512, autorisée à l’atterrissage. Les quatre feux près du seuil\u00a0: deux blancs, deux rouges, vous êtes bien.', passage: true },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', radio: 'Bienvenue à Nice, et bonne nuit à tous.' }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Franchir les 10 anneaux', test: { type: 'anneaux', valeur: 10 } },
        { txt: 'Toucher à moins de 2 m/s', test: { type: 'touche', valeur: 2 } }] },

    { id: 'brouillard', n: 14, nom: 'Dans le brouillard', chapitre: 'ligne', avion: 'comete', lieu: 'Nice, approche aux instruments', duree: 4, niveau: 5,
      heure: 7.5, meteo: { nom: 'Brouillard', nuages: 1, base: 90, visibilite: 1100, vent: vent(60, 2, 0), pluie: 0.1, houle: 0.1 },
      depart: { x: -7907, y: 700, z: 11457, cap: 36, vitesse: 82, pente: 0, gaz: 0.5, train: false, volets: 0.3 }, carte: { x: -4700, z: 7600 },
      brief: 'On ne voit plus le nez de l’avion. Deux aiguilles vous guident\u00a0: une pour l’axe, une pour la pente. Gardez-les au centre, croyez-les, et la piste surgira au dernier moment.',
      etapes: [
        { type: 'cap', cap: 40, tol: 6, txt: 'Prenez le cap 040 et centrez l’aiguille verticale', radio: 'Comète 512, cap 040, autorisée approche aux instruments 04 droite. Visibilité 1 100 mètres.' },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, txt: 'Suivez les deux aiguilles jusqu’à la piste', radio: 'Comète 512, autorisée à l’atterrissage. Nous ne vous voyons pas, mais nous vous entendons.', passage: true },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', radio: 'Impeccable. Suivez la voiture jaune… si vous la trouvez.' }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Toucher à moins de 8 m de l’axe', test: { type: 'axe', valeur: 8 } },
        { txt: 'Se poser à moins de 600 m du seuil', test: { type: 'zone', valeur: 600 } }] },

    { id: 'grandvol', n: 15, nom: 'Le grand vol', chapitre: 'ligne', avion: 'comete', lieu: 'Nice, Monaco et retour', duree: 11, niveau: 4,
      heure: 18.25, meteo: { nom: 'Soir doré', nuages: 0.4, base: 1900, visibilite: 35000, vent: vent(40, 4, 1), pluie: 0, houle: 0.2 },
      depart: { piste: 'nice-04r', sens: '04R' }, carte: { x: 17900, z: -4800 },
      brief: 'Cent cinquante passagers, un coucher de soleil, et vous aux commandes du début à la fin. Décollez de Nice, saluez Monaco, et ramenez tout le monde avec le sourire.',
      etapes: [
        { type: 'decoller', txt: 'Pleins gaz, puis tirez doucement à 260 km/h', radio: 'Comète 512, Nice tour, autorisée au décollage 04 droite. Bon vol\u00a0!' },
        { type: 'altitude', min: 120, txt: 'Rentrez le train et montez', radio: 'Virage à droite dès que possible, laissez dormir le vieux Nice.' },
        { type: 'anneaux', txt: 'Cap sur Monaco, puis retour par le large', radio: 'Nice approche, montez vers 1 000 mètres. Monaco dans vos dix heures.', passage: true,
          /* le retour descend d’abord, puis file presque à plat : c’est là que l’avion perd la vitesse qu’il a prise, avant le demi-tour */
          liste: A([[4000, 230, -2000, 67, 130], [8200, 520, -1900, 90, 130], [12500, 780, -2500, 68, 140], [16800, 940, -5100, 68, 140],
            [20413, 1000, -4624, 127, 150], [21866, 1000, -1282, 186, 150], [19750, 960, 1684, 245, 150], [15509, 830, 3625, 245, 150], [11268, 720, 5565, 245, 150],
            [7028, 660, 7506, 245, 150], [2787, 640, 9446, 245, 140], [-1454, 620, 11387, 246, 130], [-3732, 560, 11387, 294, 130]].concat(CIRCUIT_NICE)) },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, txt: 'Posez-vous sur la 04 droite', radio: 'Comète 512, autorisée à l’atterrissage 04 droite, vent 040, 8 nœuds.', passage: true },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', radio: 'Quel vol\u00a0! La compagnie vous offre le champagne.' }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Franchir les 17 anneaux', test: { type: 'anneaux', valeur: 17 } },
        { txt: 'Toucher à moins de 1,8 m/s', test: { type: 'touche', valeur: 1.8 } }] }
  ].concat(UR ? UR.MISSIONS : []);
  /* un nombre ne quitte jamais son unité en fin de ligne. Consignes et messages radio exceptés : js/sim/avion-jeu.js les reconnaît mot pour mot */
  function insec(t) {
    return t.replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u202f').replace(/(\d) (?=(?:m|km|kg|g|t|l|s|min|ch|kt|km\/h|m\/s|m\/min|litres|minutes|secondes|mètres|kilomètres|nœuds|points|chevaux|places|tonnes|anneaux|pylônes|largages)(?![a-zà-ÿœ]))/g, '$1\u00a0').replace(/(\d\u00a0min) (?=\d)/g, '$1\u00a0');
  }
  MISSIONS.forEach(function (m) { m.brief = insec(m.brief); m.objectifs.forEach(function (o) { o.txt = insec(o.txt); }); });
  Object.keys(AVIONS).forEach(function (k) {
    var a = AVIONS[k];
    a.txt = insec(a.txt); a.genre = insec(a.genre);
    a.fiche.forEach(function (f) { if (typeof f[1] === 'string') f[1] = insec(f[1]); });
  });

  /* ---------- vol libre ---------- */
  var TOUS = ['cigale', 'mistral', 'pelican', 'comete', 'zenith'], PETITS = ['cigale', 'mistral', 'pelican'];
  var DEPARTS = [
    { id: 'cannes', nom: 'Cannes, piste 17', sous: 'face à la mer', avions: PETITS, depart: { piste: 'cannes-17', sens: '17' } },
    { id: 'cannes35', nom: 'Cannes, piste 35', sous: 'vers les collines', avions: PETITS, depart: { piste: 'cannes-17', sens: '35' } },
    { id: 'cannes04', nom: 'Cannes, petite piste', sous: '648 m, pour les petits', avions: ['cigale', 'mistral'], depart: { piste: 'cannes-04', sens: '04' } },
    { id: 'nice', nom: 'Nice, piste 04 droite', sous: 'vers la Promenade', avions: TOUS, depart: { piste: 'nice-04r', sens: '04R' } },
    { id: 'nice22', nom: 'Nice, piste 22 gauche', sous: 'vers Antibes', avions: TOUS, depart: { piste: 'nice-04r', sens: '22L' } },
    { id: 'nice04g', nom: 'Nice, piste 04 gauche', sous: 'côté ville', avions: TOUS, depart: { piste: 'nice-04l', sens: '04L' } },
    { id: 'cipieres', nom: 'Altisurface de Cipières', sous: '1 139 m, dans la pente', avions: ['cigale', 'mistral'], depart: { piste: 'cipieres-07', sens: '25' } },
    { id: 'promenade', nom: 'En vol, baie des Anges', sous: 'devant la Promenade', avions: TOUS, depart: { x: 3600, y: 450, z: 600, cap: 35 } },
    { id: 'monaco', nom: 'En vol, Monaco', sous: 'au large du rocher', avions: TOUS, depart: { x: 19300, y: 600, z: -5600, cap: 285 } },
    { id: 'esterel', nom: 'En vol, Estérel', sous: 'face aux roches rouges', avions: TOUS, depart: { x: -16200, y: 550, z: 19300, cap: 280 } },
    { id: 'montagne', nom: 'En vol, arrière-pays', sous: 'au-dessus de Gréolières', avions: TOUS, depart: { x: -14500, y: 1900, z: -16300, cap: 235 } }
  ];
  DEPARTS.forEach(function (d) { d.sous = insec(d.sous); });
  var VITESSE_VOL = { cigale: 55, mistral: 80, pelican: 68, comete: 110, zenith: 126 };
  /* la manette d’un départ en vol : la croisière. À 60 % des gaz, un avion de ligne dépasse sa vitesse limite en deux minutes */
  var GAZ_VOL = { comete: 0.45, zenith: 0.35 };
  /* MAINTENANT : l’heure du téléphone, lue au décollage */
  var MAINTENANT = -1;
  var HEURES = [{ id: MAINTENANT, ic: '🕐', t: 'Maintenant' }, { id: 7.25, ic: '🌅', t: 'Aube' }, { id: 10, ic: '🌤️', t: 'Matin' }, { id: 14, ic: '☀️', t: 'Après-midi' }, { id: 18.75, ic: '🌇', t: 'Soir' }, { id: 22.5, ic: '🌙', t: 'Nuit' }];
  var CIELS = [
    { id: 'beau', ic: '☀️', t: 'Grand beau', m: { nuages: 0.12, base: 2000, visibilite: 45000, pluie: 0, houle: 0.15 } },
    { id: 'nuages', ic: '⛅', t: 'Nuageux', m: { nuages: 0.5, base: 1300, visibilite: 28000, pluie: 0, houle: 0.25 } },
    { id: 'couvert', ic: '☁️', t: 'Couvert', m: { nuages: 0.9, base: 700, visibilite: 14000, pluie: 0, houle: 0.35 } },
    { id: 'pluie', ic: '🌧️', t: 'Pluie', m: { nuages: 1, base: 500, visibilite: 7000, pluie: 0.7, houle: 0.5 } },
    { id: 'orage', ic: '⛈️', t: 'Orage', m: { type: 'orage', nuages: 0.76, base: 1000, visibilite: 13000, pluie: 0, houle: 0.45 } },
    { id: 'givre', ic: '❄️', t: 'Neige et givre', m: { type: 'givre', nuages: 0.95, base: 900, visibilite: 8000, pluie: 0.2, houle: 0.35 } },
    { id: 'brume', ic: '🌫️', t: 'Brouillard', m: { nuages: 1, base: 90, visibilite: 1200, pluie: 0, houle: 0.1 } },
    { id: 'reelle', ic: '🛰️', t: 'Le vrai temps', m: { nuages: 0.3, base: 1500, visibilite: 30000, pluie: 0, houle: 0.2 } }
  ];
  var VENTS = [{ id: 'calme', t: 'Calme', v: vent(120, 1, 0) }, { id: 'brise', t: 'Brise', v: vent(110, 4, 1) }, { id: 'soutenu', t: 'Soutenu', v: vent(300, 8, 3) }, { id: 'mistral', t: 'Mistral', v: vent(315, 13, 5) }];
  /* les pannes au choix du vol libre : une par sensation du générateur (GG.sim.urgences.SENSATIONS), dites simplement */
  var PANNES = [['toux', '💨', 'Moteur qui tousse'], ['planeur', '🔇', 'Plus de moteur'], ['dissymetrie', '⚙️', 'Un moteur en panne'], ['feu', '🔥', 'Feu au moteur'], ['surprise', '🕊️', 'Des oiseaux'],
    ['vitesse', '🪶', 'Volets bloqués'], ['bascule', '🎭', 'Un volet sur deux'], ['train', '🛞', 'Train coincé'], ['funambule', '🦩', 'Une roue manque'], ['derapage', '💥', 'Pneu éclaté'], ['glissade', '🧊', 'Presque plus de freins'],
    ['noir', '🔦', 'Plus de courant'], ['aveugle', '🧭', 'Vitesse inconnue'], ['chrono', '⛽', 'Réservoir vide'], ['course', '🚑', 'Un malade à bord'], ['lourdeur', '🏋️', 'Commandes lourdes'], ['mains', '🙌', 'Plus de commandes'],
    ['fumee', '💭', 'Fumée à bord'], ['vitre', '🪟', 'Pare-brise fêlé'], ['givre', '❄️', 'Ailes givrées'], ['mer', '🌊', 'Se poser sur l’eau'], ['ciel', '⛈️', 'Très mauvais temps']];

  /* ================================================================
   * 2. La progression (localStorage) et le module du registre
   * ================================================================ */
  var CLE = 'gg-avion';
  /* commande : 'auto' = en inclinant dès que l'appareil a un capteur (le cas normal sur téléphone), 'incliner' et 'doigt' = le choix du joueur.
     Le jeu, lui, reçoit un booléen, reglages.inclinaison (voir penche). essaiFait : l'écran « Prenez votre avion en main » a été passé.
     fines : le joueur a demandé les photos fines, elles peuvent finir d'arriver toutes seules. */
  var REGLAGES = { assistance: 'assiste', unites: 'metrique', inverse: false, sensibilite: 1, commande: 'auto', essaiFait: false, gaucher: false, directeur: true, arrondi: true, qualite: 'auto', compteur: false, fines: false };
  /* panne : '' (aucune), 'surprise' ou une clé de PANNES ; froid : départ de piste moteurs éteints ; casse : trop de g, trop de vitesse (en réaliste) ou un toucher trop dur casse l’avion */
  /* ou : 'azur' ou 'europe' ; plan : le plan de vol en Europe (voir planValide), null tant qu’on n’en a pas fait */
  var LIBRE = { ou: 'azur', plan: null, avion: 'cigale', depart: 'promenade', heure: 18.75, ciel: 'beau', vent: 'brise', panne: '', froid: false, casse: true };
  var PERMIS = { assistance: ['assiste', 'realiste'], commande: ['auto', 'incliner', 'doigt'], unites: ['metrique', 'aviation'], sensibilite: [0.7, 1, 1.35], qualite: ['auto', 'eco', 'normale', 'haute'] };

  function laMission(id) {
    for (var i = 0; i < MISSIONS.length; i++) if (MISSIONS[i].id === id) return MISSIONS[i];
    return null;
  }
  function parId(l, id) {
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return l[0];
  }
  function panneDe(cle) { for (var i = 0; i < PANNES.length; i++) if (PANNES[i][0] === cle) return PANNES[i]; return null; }
  function nombre(v, a, b) { v = +v; return isFinite(v) ? Math.max(a, Math.min(b, v)) : 0; }

  /* Un plan de vol relu du téléphone : rien que la bonne forme, rien d’absurde ; null s’il ne mène nulle part. Que l’aéroport existe, seule la base
     le sait : c’est calcule() qui le vérifie. Relire deux fois donne deux fois la même chose. */
  var CODE = /^[A-Z0-9-]{2,12}$/, BOUT = /^\d\d[LRCW]?$/, ETAPES = 8;
  function planValide(q) {
    if (!q || typeof q !== 'object') return null;
    function forme(re, v) { return typeof v === 'string' && re.test(v) ? v : ''; }
    function mot(v) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 44).trim() : ''; }
    var r = { de: forme(CODE, q.de), deP: '', vers: forme(CODE, q.vers), versP: '', par: [], debut: 'piste', noms: { de: '', vers: '' }, km: Math.round(nombre(q.km, 0, 99999)) }, n = q.noms && typeof q.noms === 'object' ? q.noms : {};
    if (!r.de && !r.vers) return null;
    if (r.de) { r.deP = forme(BOUT, q.deP); r.noms.de = mot(n.de) || r.de; }
    if (r.vers) { r.versP = forme(BOUT, q.versP); r.noms.vers = mot(n.vers) || r.vers; }
    if (r.vers && q.debut === 'approche' || r.de && q.debut === 'vol') r.debut = q.debut;
    (Array.isArray(q.par) ? q.par : []).forEach(function (e) {
      if (!e || typeof e !== 'object' || r.par.length >= ETAPES) return;
      if (forme(CODE, e.aero)) r.par.push({ aero: e.aero, nom: mot(e.nom) || e.aero });
      else if (typeof e.x === 'number' && typeof e.z === 'number' && Math.abs(e.x) < 4e6 && Math.abs(e.z) < 4e6) r.par.push({ x: Math.round(e.x), z: Math.round(e.z), nom: mot(e.nom) });
    });
    return r;
  }

  /* les grades de l’avant-première, quand le jeu avait quarante-cinq étoiles : qui les avait gagnés les garde en titre d’honneur */
  var ANCIENS = [[45, 'Légende d’Azur'], [38, 'As de la Riviera'], [28, 'Commandant de bord']];
  function honneurDe(p) {
    var t = totalEtoiles(p), i;
    for (i = 0; i < ANCIENS.length; i++) if (t >= ANCIENS[i][0]) return ANCIENS[i][1];
    return '';
  }

  /* remet d'aplomb ce qui vient du téléphone : rien d'inconnu, rien d'absurde */
  function assainit(p) {
    var r = { v: 1, m: {}, reglages: {}, libre: {}, tirage: { niveau: 2, avion: '' }, carnet: null, vols: 0, honneur: '', salue: false }, k;
    p = p && typeof p === 'object' ? p : {};
    function garde(id) {
      var x = p.m && p.m[id];
      if (!x || !Array.isArray(x.e)) return;
      r.m[id] = { e: [x.e[0] ? 1 : 0, x.e[1] ? 1 : 0, x.e[2] ? 1 : 0], s: Math.round(nombre(x.s, 0, 1e6)), t: nombre(x.t, 0, 36000), r: x.r ? 1 : 0, n: Math.round(nombre(x.n, 0, 1e6)) };
    }
    MISSIONS.forEach(function (m) { garde(m.id); });
    // le fichier des missions 16 à 33 manque à l’appel (mise à jour à moitié arrivée) : leurs étoiles attendent, on ne les efface pas
    if (!UR && p.m && typeof p.m === 'object') Object.keys(p.m).slice(0, 60).forEach(function (id) { if (/^[a-z-]{2,20}$/.test(id) && !r.m[id]) garde(id); });
    for (k in REGLAGES) {
      var v = p.reglages ? p.reglages[k] : undefined;
      r.reglages[k] = PERMIS[k] ? (PERMIS[k].indexOf(v) !== -1 ? v : REGLAGES[k]) : (typeof v === 'boolean' ? v : REGLAGES[k]);
    }
    if (p.reglages && p.reglages.inclinaison === true && !p.reglages.commande) r.reglages.commande = 'incliner';      // l'ancien réglage, choisi exprès
    for (k in LIBRE) r.libre[k] = p.libre && p.libre[k] != null ? p.libre[k] : LIBRE[k];
    if (!AVIONS[r.libre.avion]) r.libre.avion = LIBRE.avion;
    if (r.libre.ou !== 'europe') r.libre.ou = 'azur';
    r.libre.plan = planValide(r.libre.plan);
    if (r.libre.panne !== 'surprise' && !panneDe(r.libre.panne)) r.libre.panne = '';
    r.libre.froid = r.libre.froid === true;
    r.libre.casse = r.libre.casse !== false;
    if (p.tirage) { r.tirage.niveau = Math.max(1, Math.round(nombre(p.tirage.niveau, 0, 5))) || 2; if (AVIONS[p.tirage.avion]) r.tirage.avion = p.tirage.avion; }
    r.carnet = UR ? UR.carnet.lire(p.carnet) : p.carnet && typeof p.carnet === 'object' ? p.carnet : null;
    r.vols = Math.round(nombre(p.vols, 0, 1e6));
    r.salue = p.salue === true;
    ANCIENS.forEach(function (a) { if (a[1] === p.honneur) r.honneur = a[1]; });
    if (UR && !p.carnet && r.vols) { // première ouverture après l’avant-première : ses vols entrent au carnet, son grade reste à l’honneur
      r.carnet.vols = r.vols;
      r.honneur = honneurDe(r);
    }
    return r;
  }
  /* SEANCE : le téléphone refuse d’écrire (plus de place, navigation privée). La progression vit alors en mémoire,
     jusqu’à la prochaine écriture réussie, et le menu prévient (voir refus). */
  var SEANCE = '';
  function lisProgres() {
    var d = null;
    try { d = JSON.parse(SEANCE || root.localStorage.getItem(CLE) || 'null'); } catch (e) {}
    return assainit(d);
  }
  function ecrisProgres(p) {
    var t = JSON.stringify(p);
    try { root.localStorage.setItem(CLE, t); SEANCE = ''; } catch (e) { SEANCE = t; }
  }

  function etoilesDe(p, id) { var x = p.m[id]; return x ? x.e[0] + x.e[1] + x.e[2] : 0; }
  function totalEtoiles(p) { return MISSIONS.reduce(function (s, m) { return s + etoilesDe(p, m.id); }, 0); }

  /* Les chapitres s'ouvrent avec les étoiles ; et l'on n'est jamais coincé : tant qu'il
     reste moins de deux missions ouvertes non réussies, le chapitre suivant s'ouvre aussi. */
  function chapitresOuverts(p) {
    var t = totalEtoiles(p), aFaire = 0, o = {};
    CHAPITRES.forEach(function (c) {
      if (t < c.seuil && aFaire >= 2) return;
      o[c.id] = true;
      MISSIONS.forEach(function (m) { if (m.chapitre === c.id && !(p.m[m.id] && p.m[m.id].e[0])) aFaire++; });
    });
    return o;
  }
  /* la prochaine mission à proposer : la première jamais réussie, sinon la première incomplète */
  function suggestion(p, sauf) {
    var o = chapitresOuverts(p), i, m, x;
    for (i = 0; i < MISSIONS.length; i++) { m = MISSIONS[i]; if (m.id !== sauf && o[m.chapitre] && !(p.m[m.id] && p.m[m.id].e[0])) return m; }
    for (i = 0; i < MISSIONS.length; i++) { m = MISSIONS[i]; x = etoilesDe(p, m.id); if (m.id !== sauf && o[m.chapitre] && x < 3) return m; }
    return MISSIONS[0];
  }

  function cleJour() { return UR ? UR.cleDuJour(new Date()) : ''; }
  /* les jours d’affilée, si la série tient encore. « Hier » se lit au calendrier : au changement d’heure, un jour n’a pas vingt-quatre heures */
  function serieDe(p) {
    var j = p.carnet && p.carnet.jour, h = new Date();
    if (!UR || !j || !j.cle) return 0;
    h.setDate(h.getDate() - 1);
    return j.cle === cleJour() || j.cle === UR.cleDuJour(h) ? j.serie : 0;
  }
  function deNuit(h) { return h >= 20.5 || h < 6; }

  /* Le résultat d'un vol, tel que le simulateur le donne → objet sûr, ou null.
     a.vol (posé par copieRes) dit de quel vol il s’agit : { avion, nom, nuit, urgence, jour } → le carnet */
  function resultat(a) {
    if (!a || ['gagne', 'perdu', 'quitte'].indexOf(a.issue) === -1) return null;
    var m = a.mission ? laMission(String(a.mission.id || a.mission)) : null;
    if (a.mission && !m && !a.libre) return null;
    var et = [false, false, false];
    // les étoiles ne comptent que si la mission est réussie ; la première vient avec la réussite
    if (m && a.issue === 'gagne') et = [true, !!(a.etoiles && a.etoiles[1]), !!(a.etoiles && a.etoiles[2])];
    return {
      mission: m ? m.id : null, issue: a.issue, etoiles: et,
      score: Math.round(nombre(a.score, 0, 1e6)), temps: Math.round(nombre(a.temps, 0, 36000) * 10) / 10, essais: Math.round(nombre(a.essais, -36000, 36000)), realiste: !!a.realiste,
      details: (Array.isArray(a.details) ? a.details : []).slice(0, 8).map(function (d) {
        d = d || {};
        return { txt: String(d.txt || '').slice(0, 90), valeur: String(d.valeur == null ? '' : d.valeur).slice(0, 40), ok: !!d.ok };
      }),
      cause: String(a.cause || '').slice(0, 160),
      vol: volDe(a.vol, m), atterrissage: noteDe(a.atterrissage), auto: !!a.auto
    };
  }
  function volDe(v, m) {
    if (!v || !AVIONS[v.avion]) return m ? { avion: m.avion, nom: m.nom, nuit: deNuit(m.heure), urgence: false, jour: '' } : null;
    return { avion: v.avion, nom: String(v.nom || '').slice(0, 40), nuit: !!v.nuit, urgence: !!v.urgence, jour: /^\d{4}-\d\d-\d\d$/.test(v.jour) ? v.jour : '' };
  }
  function noteDe(q) { // la note de l’instructeur ; rien pour un avion qui s’est posé tout seul
    if (!q || typeof q !== 'object' || !isFinite(+q.total)) return null;
    return { total: Math.round(nombre(q.total, 0, 100)), lettre: String(q.lettre || '').slice(0, 3), mention: String(q.mention || '').slice(0, 40), beurre: !!q.beurre };
  }
  /* étoiles cumulées d'un essai à l'autre ; rend { p, gagnees, record } */
  function fusionne(p, r) {
    var n = 0, record = false;
    p.vols++;
    if (r.mission) {
      var x = p.m[r.mission] || (p.m[r.mission] = { e: [0, 0, 0], s: 0, t: 0, r: 0, n: 0 });
      x.n++;
      for (var i = 0; i < 3; i++) if (r.etoiles[i] && !x.e[i]) { x.e[i] = 1; n++; }
      if (r.issue === 'gagne') {
        if (r.score > x.s) { record = x.s > 0; x.s = r.score; }
        if (r.temps && (!x.t || r.temps < x.t)) x.t = r.temps;
        if (r.realiste) x.r = 1;
      }
    }
    if (UR && r.vol) { // un vol de plus au carnet ; posé par le pilote automatique, il donne des heures, pas de note
      var j = r.vol.jour, avant = p.carnet && p.carnet.jour || {}, deja = j && avant.cle === j ? avant.note : 0;
      p.carnet = UR.carnet.ajoute(p.carnet, { avion: r.vol.avion, nom: r.vol.nom, secondes: Math.max(0, r.temps + (r.essais || 0)), nuit: r.vol.nuit, notes: r.atterrissage && !r.auto ? [r.atterrissage] : [],
        gagne: r.issue === 'gagne', urgence: r.vol.urgence, jour: j, date: cleJour() });
      if (deja && p.carnet.jour.note > deja) record = true;
    }
    return { p: p, gagnees: n, record: record };
  }

  var mod = {
    id: 'avion', nom: 'Ciel d’Azur', icone: '✈️', min: 1, max: 1, hotseat: true, hotseatMax: 1, hidden: false, netOnly: false, noBadges: true,
    desc: 'Simulateur de vol au-dessus de la vraie Côte d’Azur\u00a0: trente-trois missions, cinq avions, une urgence nouvelle chaque jour, et tout le ciel en vol libre, jusqu’au bout de l’Europe.',
    regles:
      '<h4>Voler en une minute</h4><p>Le téléphone est votre <strong>manche</strong>\u00a0: penchez-le comme un volant pour virer, ramenez-le vers vous pour monter, ' +
      'repoussez-le pour descendre. Pouce droit\u00a0: la <strong>manette des gaz</strong>. Un doigt qui glisse sur l’image fait regarder autour de soi. ' +
      'En pilotage assisté, revenez au neutre\u00a0: l’avion se remet à plat. En réaliste, il a du poids\u00a0: donnez l’ordre, laissez venir le nez, puis revenez au neutre. L’avion de ligne le garde où vous l’avez mis, le petit avion le rend peu à peu.</p>' +
      '<p>Vous préférez l’écran\u00a0? Réglages, «\u00a0Au doigt\u00a0»\u00a0: un manche naît sous votre pouce gauche, tirez vers le bas pour monter.</p>' +
      '<h4>Décoller</h4><p>Gaz à fond, gardez la piste au centre, et levez doucement le nez quand on vous l’annonce.</p>' +
      '<h4>Se poser</h4><p>Volets sortis, gaz réduits, visez le début de la piste. En pilotage assisté, gaz au ralenti, l’avion se pose tout seul. En réaliste, relevez doucement le nez avant de toucher, vers vingt mètres en avion de ligne, vers cinq pour les petits\u00a0: c’est l’arrondi. ' +
      'Près de la piste, deux feux blancs et deux rouges\u00a0: vous êtes sur la bonne pente.</p>' +
      '<h4>Le pilote automatique</h4><p>La touche grise aux trois curseurs, près de la manette des gaz, ouvre le tableau. Onglet «\u00a0Pilote\u00a0», touchez <strong>PILOTE</strong>\u00a0: il tient l’avion. ' +
      'Un geste franc sur le manche, et les commandes sont de nouveau à vous.</p>' +
      '<p>Quatre molettes lui disent quoi faire\u00a0: <strong>CAP</strong>, la direction, comme sur une boussole (0 le nord, 90 l’est, 180 le sud, 270 l’ouest)\u00a0; <strong>ALTITUDE</strong>, la hauteur où s’arrêter\u00a0; ' +
      '<strong>MONTÉE</strong>, à quelle allure y aller (en négatif, il descend)\u00a0; <strong>VITESSE</strong>, que les moteurs tiennent tout seuls. ' +
      'Barre verte\u00a0: c’est tenu\u00a0; barre bleue\u00a0: c’est visé, pas encore atteint. Un texte orange prévient quand l’avion ne peut pas faire mieux.</p>' +
      '<p>Trois touches font le voyage\u00a0: <strong>ROUTE</strong> suit votre plan de vol, <strong>APPROCHE</strong> descend vers la piste et pose l’avion, presque partout, <strong>REMISE</strong> renonce à se poser et remonte.</p>' +
      '<h4>Toute l’Europe</h4><p>Vol libre, «\u00a0Toute l’Europe\u00a0»\u00a0: sur la carte, touchez un aéroport de départ, un aéroport d’arrivée, et décollez. Le trait qui les relie est votre <strong>plan de vol</strong>\u00a0: ' +
      'par où passer, quand monter, quand descendre. Avec ROUTE, l’avion le suit tout seul.</p>' +
      '<p>Un troisième aéroport touché peut devenir une étape\u00a0: «\u00a0Passer par ici\u00a0». Un rond gris n’a pas de piste assez longue pour l’avion choisi. ' +
      'En vol, la touche <strong>Carte</strong> montre l’avion sur sa route\u00a0; touchez un autre aéroport, puis «\u00a0Y aller\u00a0», et il change de destination.</p>' +
      '<p>Chaque piste a son <strong>ILS</strong>, deux rayons invisibles qui mènent l’avion jusqu’au sol, même dans les nuages\u00a0: l’un montre le milieu de la piste, l’autre la bonne pente. ' +
      'À l’écran, ce sont deux repères roses\u00a0: allez vers eux, gardez-les au centre, et la piste arrive droit devant. Ces guidages et leurs fréquences sont ceux du jeu, pas ceux de la réalité.</p>' +
      '<h4>Quand ça se gâte</h4><p>D’abord voler droit, ensuite chercher. Une liste s’affiche, et la touche «\u00a0Montrer\u00a0» désigne le bon bouton du tableau. ' +
      'Chaque jour, une nouvelle <strong>urgence du jour</strong> attend dans l’onglet Urgences.</p>' +
      '<h4>Les étoiles</h4><p>Chaque mission a trois objectifs, et une étoile pour chacun. Elles s’additionnent d’un essai à l’autre et ouvrent les chapitres suivants. ' +
      'Réussir en pilotage réaliste donne en plus l’insigne du pilote.</p>' +
      '<h4>Clavier et manette</h4><p>Flèches ou ZQSD, Page haut et Page bas pour les gaz, V volets, G train, B freins, C caméra, Espace pour l’action, Échap pour la pause. ' +
      'Les manettes de jeu sont reconnues.</p>',

    create: function (noms) {
      return { type: 'avion', players: (noms || ['Pilote']).slice(0, 1).map(function (n) { return { name: n }; }), phase: 'menu', n: 0, dernier: null, finished: false };
    },
    turnOf: function () { return 0; },
    over: function () { return false; },        // le menu ne finit jamais : on en sort par la maison
    aReprendre: function () { return false; },  // tout est déjà dans la progression du téléphone
    bilan: function (state) {
      var d = state && state.dernier;
      return d && d.issue !== 'quitte' && d.mission ? { id: d.id, issue: d.issue } : null;
    },
    scoreOf: function () { return totalEtoiles(lisProgres()); },
    gagnants: function (state) {
      var d = state && state.dernier;
      return !d || d.issue === 'quitte' ? undefined : d.issue === 'gagne' ? [0] : null;
    },
    summary: function (state) {
      return '<div class="final-line"><span>' + GG.esc((state.players && state.players[0] || {}).name || 'Pilote') + '</span><strong>' +
        totalEtoiles(lisProgres()) + ' étoiles sur ' + MISSIONS.length * 3 + '</strong></div>';
    },
    redact: function (state) { return GG.clone(state); },
    apply: function (state, player, action) {
      if (!action || typeof action !== 'object') return { ok: false, error: 'Action inconnue.' };
      if (action.type === 'vu') { state.dernier = null; return { ok: true }; }
      if (action.type !== 'fin') return { ok: false, error: 'Action inconnue.' };
      var r = resultat(action);
      if (!r) return { ok: false, error: 'Résultat de vol illisible.' };
      var f = fusionne(lisProgres(), r);
      ecrisProgres(f.p);
      state.n = (state.n | 0) + 1;
      r.id = Date.now().toString(36) + '-' + state.n;
      r.gagnees = f.gagnees;
      r.record = f.record;
      state.dernier = r;
      return { ok: true };
    }
  };
  mod.MISSIONS = MISSIONS;
  mod.AVIONS = AVIONS;
  mod.CHAPITRES = CHAPITRES;
  mod.DEPARTS = DEPARTS;
  mod._chapitresOuverts = chapitresOuverts;
  mod._suggestion = suggestion;
  mod._resultat = resultat;
  mod._fusionne = fusionne;
  mod._assainit = assainit;
  mod._vide = function () { return assainit(null); };
  mod._planValide = planValide;

  /* ================================================================
   * 3. Les dessins : carte en papier découpé, avions, ciels
   * ================================================================ */
  /* La carte : 1 unité = 25 m, x_carte = (x + 28672) / 25, y_carte = (z + 20480) / 25.
     Traits calculés sur le vrai rivage (rivage.bin) et le vrai relief (relief.bin),
     puis simplifiés (sources : IGN et Copernicus, voir les crédits). */
  var CW = 2294, CH = 1638, LARGE = 420;      // LARGE : au sud, la mer continue sous la carte
  var CHEMINS = {
    terre: 'M1 -1l-2 2 0 1637 2 1 370 0 0-3 3-1 0-2 3 1 1-3-3-5 0-2-1-4-7-5 4-2-4-3 0-4 2-2 4 2 0-3 5-1 1-5-3-5 5-5 1-4 6-1 2-2 4 2 6-2-3-1 1-1-3-8 1-3 4-1 1-2-8-8-1-12-4-5-8 2-4-1-11 2-7-2-5-3-4-8-3 2-4-4-3 2-3-4 1-9-2-2 1-3-2-5 2-3 1-7-4-3 2-1 4 2 6-2 1 4 2-4-3-1-1-2 1-2 1 1 1-1-2-3 3-2-2-3 0-6 3 0 0-4 5-5-1-3 2-1 1-5 4-4 4 0-6-1 9-3 6-4-1-6-3 0 0-1 1-3-7-1-8-11-6 1-9-6-5 5-8 3-1-3 2-4 13-5-7 0-7 4 0-9 6-2 4 5 7-3-2 8 6 6 5-1 0-5 7 8 1 4 3 2 7 0-1-2 2-6 4-2 0-4 2-3 3 1 1-2-2-2 15-17 17-14 14-7 2-3 4-1 4-4 24-9 24-5 2-2 7-2 15-2 21-1 3 2 2-2 6 2 2-1 12 1 9 3 2-1 3 3 7 4 1-1-1-2 1-3-6-5-2-8 1-1 9-2 4 0 2 12 4-3 3-3 2 0 2-2 7 0 12 3 19 10 1 2-1 2 1 11 2-5 5 1-2 4 0 2 2 1 0 6-3 4-1 1 0 2 5 3 0 1 2-1 6 5-3 6-3-3-1 1 2 4 3 0 4 3 4-1 1-2 0-8 3-8-1-6 2-4 5-1-1-5 1 0 3 5 4-10 7-6 5-8 6-1 6 0 9-3 15-24-1-2 11-13-1-4 5-6 1-5 8-9 3-7 10-8 3 0 1 1 5 0-3-5 7-5 6 0 1 3-1 3 2 0 1-8 10-7 6 8 2 0 2-2-2-1-2-9 4-4 35-7 14-1 5 1 1 3 2-2 4 2 2-1 5 2 1 3 4 0 2 2 3 0 12 5 5 4 5 13 5 7 0 2 3 3 0 2 4 0-3-2 1-4 4 2 2 3 2 0 3 4 0 9-1 7 4 6-2 3 1 4-4 6-3 0-3 2-3 7-2 2 11 14-3 4 1 8 3 1 3 3 4-1 0-2 2-3-8-5 5-6 4-2 6 0 6-3 6 1 0 10 2 1 7-3 3 2 11-4 5-5 2-5-4-5 1-3 5-3 3-1 4-3 0-4 4-3 5 0 2-2-3-4-4-1-1-3 1-3-8-1-2-3-9 7-5-1-4-5 2-3 0-8 11-21-2-6 3-3-4-1-2-3 0-5 3-6 5-3 0-3-3-3-11 1-5 1-5-2-4 3-2-1-4 2-6-6-2-8 1-1-1-2-4 3-3-2-2-4 3-3-4 0-1-2 5-3 2-13 4-3 3-8-1-5 2-2 1 2 1-3-2-4-2 4-4-1-2-6 1-3-2-1-2 8-13-4-3-8 3-6 2-2 4 0 5 3 5-4 4 2 3-5-3-14-7 1-4-5-1-46 1-15 3-3-2-2 2-19 9-43 13-42 3-2 0-4 7-5-2-2-5 0-4-9 1-1 6 1 1 3 4 1 1-1 0-4 6-15 7-10-1-4-6-4 8 2 14-24 15-16 5 0-1-4 2-3 14-10 20-10 8 0 6 2-1 2-3-1 2 3 1-1 5-1 9 2 6-2 9 4 0-5 7-3 2 1 0 2 0-3 5-2 2 7 3 0-1-7 3-2 4 0 2 3 2-3 6-1 2 1 3-1 13 5 4 3 4-3 5 1-1 11 10 9 0 3-12 14 0 4 5 5 18-3 5-7 4-3 10 1 6-12 15-17 2-5 3-3-2-5 4-2-5-4 1-1 8-10 1 4-6 7 3 3 1-1 8-9 1-12 14-16 1-2-7-13 3-9-2-10 5-8 0-4-3-9 8-17 21-25 25-19 30-12 13-4 46-4 7 2 2 3 6 2 4-1 10 2-6-9 0-2 2-2-1-2 2-3-2-2 1-5 6 1 0 8-3 3 2 7 9 1 2 6 0-3 2-1 3 4 11 6 0 2 2 3-1 9 0 4 6 3 6-3 9 0 10 1 4 3 5-3 5-8 2-10-1-5 2-4 0-4-5-8-3-16 15-14 2-7-1-2 2-13 5-3 10 1 9 7 0 3-2 2 2 2 0 2 2 1 2 10 3 0 2-3 4-1 4 3-1 5 6 9 0 6-1 1-6 1 2 8-13 9-2 5 2 10 3 4 4 0 1 2 3 7-2 4 5 4 2 6-3 6 2 2 1 14 6 10 1 1 9-3 5 1 4-2 5-3 4-13-3-21 1-5-2-8 1-1 3-1 5 1 1 8 2 2 1-9 3-1 3 3 3 9 3 2 7-7 8-3 9-8-1-1-8-2-6 2-6 5-2 1-4-3-3-4-10-5-1-4-3 7-5 0 1-2-4-6 1-6-2-6 1-6-5-7 1-4-5-1-5-9-1-4 2-4-4-6 5-6 9 2 3-7 4-4-1-2 3-5-4-5-1 5-2-2 3-14 10 2-1-4-4-2 2-4 2-1 1 2 10-9 6 1 5-3 7-1 9-5 2-7-2-1 0-4 14-14 13-8 7 2 7-1 5 4 4 6 0-2 4 0 16 9 6 1-1-4 2-3 9-7 8-4 2-4 8-3 6 1 11-3 4 6-5 10 1 1 14-5 7 4 8-2 3 3 3-8 3-2 5 1 10 9 3-1 1-2-3-2 5-5 9-4 4-6-2-4 4-4 1-1 7 1-3-3 4-3 10 6 13-13-4-5-6 0-3-2-1-4-3-2 3-2 4 1 2 2 4-1 4 4 3 0 11-8 7-15-6-1-1 4-11 4-4-3 0-5-3-4 0-4 24-5 3-10 4-2 6-11-5-8 1-6 6-6 2 0 1 1 2-2-2-1 2-2 5 6 5-1-2-13 8-6 3-2 4 0 2 3 0 2 2 0 5-12 11-13 4-12 4-4 9-2 5-1 2-3 11-3 14 12 6 1 5 8 5 4 7 8 5 3 2 3 13 5 12 2 10-2 5 1 3-4-1-10-3-3-8-6-9-11 4-12 2-2 0-3 3-5 0-3 4-4 4 2 2-5-1-4 2-5 5-7 9-10 3 0 7-8 18-12 9-2 1 0 0 3 3 1 5-6 10-5-1-1-6 2-2-6 1-2-3-6 1-4 4-3 2-5 3-2 2 4 10-5-3-6 1-1 15-5 3 2 5-5 13-2 5 1 5 2 9-1 11 4 3 1 1-2 3-1 6 4 0-6 5-2 4 0 10 4 3 4 13 4 6-3 4 0 8 7 6-7-2-8 6-9-2-6 2-7 10-7 10-3 0-171-1-2zM1047 93l3 0 2 6 7 30-1 1 0 5-6 2-7-13-3-8 2-1-4-7 3-6-2-2zM103 1101l9 0 3 3 6-1 7 2-2 2-11-1-8-3-3 0-16 15-2 5 0-5zM684 1444l-14 4-8 7-6 2-4 0 0 8-1 3-2 0-1-4-5-5 4-4-8-5-2 9 11 11-2 5 1 2 8-3 20 7 16 1 6-2 14-1 14 2 7-1 3-3 4 2 5-1 3 3 6 2 2-6 6 0 3-6 0-1-16-4-8-7-8 1-2-1-10-1-4 1-2 0-17-7-4-6zM689 1510l-2 2-14 0-13 2-3 7 7 3 2-1 3 2 20 1 4 3 8-6 11-3 5-3-1-2-11-4zM771 1474l-1 4 3 2 0 3 2 0 1-1-1-4zM941 1157l-1 2-2-1-1 1 3 6 4-3zM312 975l-2 1-2 8 5-5zM728 1519l-5 4-1 1 3 0 3-1zM948 1139l0 6-3 1 2 2-1 2 1 1 1-3z',
    n200: 'M0 -5l-5 5 0 1055 20 4 21-20 5 30 26-3 20 22 21-16 35-5 16-17 15-6 2-10-28-33-39-3-19-10-12-15 2-10 22-5 26-21 11 0 20 14 36-19 6 15 0 41 16 16 13 3 7-9-1-25 15-31 10-11 48-20 3-11-15-14 0-10 41-26 20 8 23 28 12 41 27 28 25 40 21 55 36 29 45 1 11-21 29-9 5-31 22-10 9-11-3-10-31 8-8-8 6-15 21-10-27-26 10-26-13-20 26-61 46-34 57 53 11-35-5-26 6-40-7-12-21-7 0-33-10-9-46-9-20-12 86 0 21 18 20-11 21 27 41-6 41-47 36-2 4-15-4-32 20-3 26 13 10-5 3-14-17-26 14-15 21 15 15 40 20-10 16-28 15 24 5 3 5-6-3-28 16-46-3-26-15-25 0-41 30-36 0-46 21-62 21-4 5-11-5-31-17-35-34-30-15-27-24-107-43-36-26 1-26 19-10-18-20-2zM1106 -5l-17 82 13 15 0 21 14 30 16 1 25-11 4 5-1 46 12 25 23 11 15 92-2 13-20 6-12 12-23 61-33 52 6 19 21-8 6 4-5 41 10 41 14-2 16 16 5-4 4-118 6-6 6 6-3 21 15 56 8 14 15 10 21-19-2-41 7-15 20 5 46-4 16-13 30 0 3-8-8-26 11-15-12-16 3-10 10 0 45 37 15-2 36-20 10-25-4-36 49-46 7-31-39-87-27-31 4-9 33 25 23 47 10 5 16-3 25 12-1 31-11 25-21 21 3 10 71 1 36-11-11 10-86 37-31-8-13 7 3 19 33 37-79 101-10 0-21-14-16 11 19 41 4 30 14 10 76-18 35-22 31-31 21-10 26 1 26 10 14-22 16-9 31 13 41-6 17-28 6-41 23-12 19-29 20-16 37-15 26-40 31 1 21-14-5-24-37-30-4-11 37-5-7-21 20-20 15-36 14-10 8-40 10 9 25 54 69 23 65 10 41-3 13-7 7-15-24-46 10-21 0-25-21-52 4-20-5-5zM164 1131l-16 16-25-15-46 17-16-13-14 1-5 5 14 52-25-25-26-2-10 5 0 297 5 8 22-18 3-36 31-27 21 0 46-17 41-7 15-21 57 15 20-13 15-2 10-10 2-15 15-26-6-51-10-5-16 3-38-34-13-42-20-10-16 1-5-5 1-25zM26 1494l-31 11 0 133 5 5 41 0 0-20 31-3 15-8 12 6 14 25 10 0 41-50 7 4 3 46 15 0 21-28 20 3 11 25 35-3 1-27 10-29 13-12-2-5-16 10-45 5-16-31-26-14-21 3-10-26-56-3-21 10-30-21zM584 1116l-27 21 5 30 37 19 25 33 12 30 19 5-4-30 28-72-8-2-41 20-16 0-21-13 7-31-6-11zM988 -3l0 8 51 45 11 4 12-8 8-51z',
    n450: 'M0 -5l-5 5 0 154 0 783 5 15 72-51 30-3 26-11 36 2 4-8-17-21 3-11 35-10 47 22 18-21 43-22 36-53 25-10 52-4 10-29-13-41 32-15 5-11-21-46 58-85 14 65 22 34 26 9 66-5 41-16 17-27 24-21 31-7 41-41 31 4 25-9 21 6 15-7 41-43-20-63 15 3 31 27 15 2 46-19 35-47 0-41 14-31-2-26 27-41-5-30-39-31-25-87-10-10-62 18-36 28-1-16 15-46-21-25-13-36-153 0 4 25-15 4-22-4 2-25-113 0-3 25-7 4-7-4 2-25zM1633 0l21 15 11 21 20 5 3 20 21 26 5 21 22-24 19-2-7 20-27 31 4 22 23 19-24 26-17 36 14 20-2 31-32 30-13 29-30 15-16-1-7 9 12 8 31 1 15-5 31-27 41-13 8 10-27 51-27 22-51-3-70 27-2 27-64 30-5 25 13 13 41-18 51-37 13-19 48 5 27-10 32-21 13-22 21 2 15-32 123-64 6-17-2-41-25-46 1-26 10-7 35 11 40-34 3-16-12-25 26-21 10-76 26 9 35 37 5 22 38 44 50 28 15-3 2-35 36-21 6-10-3-17-24-24 5-20-12-36-532 0zM1198 -5l1 20 14 31 21-8 17 3 19 51-5 19-45 7-11 15 15 36 1 41 27 31 15 102 44 55 5-5 0-45 42-10 0-26-11-36-16-13-31-7-6-10 2-26 10-17 30 1 9-9-9-13-22-8 2-20 10-13 17 28 24 22 18 34 19 11 4 35 16 26-12 26 1 29 32-4 7-10-1-36 39-6 17-25-23-61-50-46-11-62-27-71 1-31-4-5zM1439 -4l3 14 33 49 30 7 16 18 20-16 26 12 8-3 1-36 12-21-6-11-20 1-11-15zM1603 34l-5 12 5 15 66 81 7-50-27-19-22-37z',
    n750: 'M0 -5l-5 5 0 676 82 72-4 30 14 19 26-4 25-22 103 30 46-21 12-17 8-35 38-32-2-36 39-15 9-31-11-30 40-10 25-26 15-31 0-20-22-41-7-41-16-25-51-31-29-47-33-15-76-10 11-11 142-28 31 6-9 28 19 35 24 26 32 63 42 29 12 57-23 25 0 41 15 33 21 12 42-4 38-26 32-48 58-13 8-15-1-26 12-16 36 17 10-6-9-46 18-21-13-35 23-31 9-26-12-6-52 4 11-18 66-8 36 6 11 63 25 10 31 37 20-37 21 32 25-29 6-85 27-51-3-20-14-7-26 11-5-32-31-28-36 9-41-6-66 12 37-46 18-46-14-54-103 30-169 4-87-18 5-39-76 0-11 15-5-14-107-1-20 20-42 25-56-3-31 18-36 4-30-9-31 16-3-5 25-25 63-26 7-14zM1751 -5l0 28 36-18 25 17 39-7 44 67-16 2-26-13-51 3-13 8 0 46-15 61 19 41-6 46 8 36 17 24 49-24 15-15 4-46-31-31 7-41 18-15 10-23 41 14 2-12-23-56 11-6 20 9 16-2 15-21 2-21-22-50zM2068 -5l0 20 16 22 8 40 43 37 18-47 3-47-21-25zM1326 -5l-3 20 29 77 6 46 9 12 21-2 5-40-33-77 2-31z',
    n1100: 'M292 29l-18 12-8 31-17 10-24 1-56-17-72 35-25-8-26 25-51 10 0 174 20 3 36-16 225-59 134-21 79 6 18 22 15 6 21-4 20-17 72 23 36-1 29-14 16-15 0-10-78-26-8-5 4-10 47-34 102-5 18-23-7-21-57 6-215-20-56 3-50-19zM169 317l-118 21-31 18-25 2 0 226 2 10 8-2 49-60-1-15-18-15-7-21 17-30 10 0 19 20 21 51-6 31-23 46 1 29 39 63 68 47 16-6 2-20-49-36 26-10 77-2 31-9 37-82-7-51 5-20 16-6 51 14 17-18-38-46-97-88-15-8-35-2 9-8 41-5 15-14z',
    eaux: 'M1079 3l4 5 0 34-9 16-3 15 0 51 5 23 43 45 0 5 27 32 2 30-2 74-14 14-31 61-26 32-2 27 3 62 12 24 9 64 0 37 11 36 7 38 13 20 4 21 8 11 3 79M285 279l0 5 79-5 5 5 11 1 19 30 4 14 25 23 1 18 10 26 13 10 0 18 5 5 0 7 8 11 9 1 10 28 4 21-5 9 0 19-8 28-9 15-4 45 8 15 24 24 0 20 12 0 10 9 40 0 17-4 13-10 21-5 29 5 22 10 6-4 4 7 8-5 13 2 7-4 3 9-5 7 14 1 2 17 17 5 1 7 26 26 10 3 9-9 9 0 6 10 16 15 15 9 10 13 21 2 98 98'
  };
  function cx(x) { return (x + 28672) / 25; }
  function cy(z) { return (z + 20480) / 25; }
  var VILLES = [['Cannes', -15300, 12500, 1], ['Antibes', -5600, 9700, 1], ['Nice', 4300, -5300, 1], ['Monaco', 17100, -9900, 1], ['Menton', 24600, -15900, 0],
    ['Grasse', -21200, 1200, 0], ['Vence', -7200, -5500, 0], ['Estérel', -26000, 15500, 0], ['Îles de Lérins', -10900, 18900, 0]];
  function carteSvg(dedans) {
    function couche(k, c, o) { // chaque feuille a son ombre portée, comme du papier posé
      return '<path d="' + CHEMINS[k] + '" fill="#0a2a33" opacity="' + o + '" transform="translate(5 9)"/><path d="' + CHEMINS[k] + '" fill="' + c + '" fill-rule="evenodd"/>';
    }
    return '<svg class="az-carte-svg" viewBox="0 0 ' + CW + ' ' + CH + '" width="' + CW + '" height="' + CH + '" aria-hidden="true">' +
      '<defs><radialGradient id="azMer" cx="46%" cy="88%" r="85%"><stop offset="0" stop-color="#2aa6cf"/><stop offset=".45" stop-color="#157bb0"/><stop offset="1" stop-color="#0c4f86"/></radialGradient></defs>' +
      '<rect x="-600" y="-600" width="' + (CW + 1200) + '" height="' + (CH + 1200) + '" fill="url(#azMer)"/>' +
      '<g fill="none" stroke-linejoin="round"><path d="' + CHEMINS.terre + '" stroke="#5fd0e6" stroke-opacity=".16" stroke-width="90"/>' +
      '<path d="' + CHEMINS.terre + '" stroke="#8fe6ee" stroke-opacity=".22" stroke-width="44"/>' +
      '<path d="' + CHEMINS.terre + '" stroke="#fff3cf" stroke-opacity=".85" stroke-width="9"/></g>' +
      '<path d="' + CHEMINS.terre + '" fill="#a9c77a" fill-rule="evenodd"/>' +
      couche('n200', '#86b06a', .22) + couche('n450', '#6b9a5f', .24) + couche('n750', '#c9b483', .26) + couche('n1100', '#efe4c6', .28) +
      '<path d="' + CHEMINS.eaux + '" fill="none" stroke="#4fb4dc" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<g stroke="#ffffff" stroke-width="9" stroke-linecap="round" opacity=".95"><path d="M1160 874L1239 786"/><path d="M366 1331L374 1376"/></g>' + (dedans || '') + '</svg>';
  }

  /* les avions, vus de côté, nez à droite (dessins originaux) : le repli quand une photo manque */
  function silhouette(id, cls) {
    var a = AVIONS[id], A1 = a.a, B1 = a.b, d = '';
    if (id === 'cigale') {
      d = '<path d="M14 23l10 0 14 15-22 1z" fill="' + B1 + '"/>' +
        '<path d="M16 38c22-3 44-10 62-12l34 0c12 1 18 9 34 11 10 1 18 3 20 8 0 6-8 9-24 11l-38 2c-34-2-62-8-88-16z" fill="#fdfbf4"/>' +
        '<path d="M16 38c40 9 88 12 150 6 0 7-8 10-24 12l-38 2c-34-2-62-8-88-16z" fill="' + A1 + '"/><path d="M20 40c44 9 90 11 146 5l0 3c-56 6-104 3-146-8z" fill="' + B1 + '"/>' +
        '<path d="M84 28l12 0 0 11-22-2c3-4 6-7 10-9zM99 28l13 0c6 2 9 6 13 10l-26 1z" fill="#24536f"/><path d="M99 28l13 0c3 1 5 3 7 5l-20 1z" fill="#7cc7e6"/>' +
        '<path d="M66 21c18-5 46-5 62 0 3 2 1 4-3 4l-56 1c-6 0-8-3-3-5z" fill="' + A1 + '"/><path d="M66 23l63 0c1 1-1 2-4 2l-56 1c-3 0-5-1-3-3z" fill="' + B1 + '"/>' +
        '<path d="M88 26l22 30M97 26l16 30" stroke="#e9e4d4" stroke-width="2.4"/>' +
        '<path d="M106 56l-6 10M146 53l2 12" stroke="#8a8f9c" stroke-width="3" stroke-linecap="round"/><circle cx="99" cy="67" r="6" fill="#23283a"/><circle cx="99" cy="67" r="2.300" fill="#cfd5e2"/><circle cx="148" cy="66" r="5" fill="#23283a"/><circle cx="148" cy="66" r="2" fill="#cfd5e2"/>' +
        '<path d="M8 36l26 0 2 3-24 1z" fill="' + A1 + '"/><path d="M165 42l7 2.500-7 4z" fill="#3b4256"/><ellipse cx="170" cy="45" rx="2.600" ry="23" fill="#fff" opacity=".5"/>';
    } else if (id === 'mistral') {
      d = '<path d="M14 20c7-2 12 0 15 4l14 17-25 2z" fill="' + B1 + '"/>' +
        '<path d="M14 41c26-6 50-12 72-13l34 1c22 2 40 6 48 14 1 5-6 9-16 11-44 5-96 1-138-9z" fill="#fff"/>' +
        '<path d="M14 42c48 6 104 9 154 1 0 6-7 9-16 11-44 5-96 1-138-9z" fill="' + A1 + '"/><path d="M40 47c40 3 86 4 127-1-3 4-8 6-15 8-36 4-76 2-112-5z" fill="' + B1 + '"/>' +
        '<path d="M70 32c9-11 22-16 34-15 12 0 20 6 27 14-20 3-42 3-61 1z" fill="#1d4a66"/><path d="M76 31c7-8 16-12 27-12-8 3-13 7-15 13zM106 19c8 1 14 5 19 11l-15 2z" fill="#8bd6f2"/>' +
        '<path d="M66 50c14-3 40-4 58 0 3 2 0 4-4 4l-46 1c-9 0-13-3-8-5z" fill="' + B1 + '"/><path d="M66 50c14-3 40-4 58 0l-57 2z" fill="' + A1 + '"/>' +
        '<path d="M126 52l6 11M22 45l-5 9" stroke="#8a8f9c" stroke-width="3" stroke-linecap="round"/><path d="M123 56c5-4 13-3 17 2l-3 4-13-1z" fill="' + A1 + '"/><circle cx="132" cy="65" r="6" fill="#23283a"/><circle cx="132" cy="65" r="2.200" fill="#cfd5e2"/><circle cx="17" cy="56" r="3" fill="#23283a"/>' +
        '<path d="M8 38l26-1 3 3-26 2z" fill="' + A1 + '"/><path d="M166 38c6 1 10 3 11 5-1 3-5 5-11 6z" fill="#3b4256"/><ellipse cx="171" cy="43" rx="2.600" ry="24" fill="#fff" opacity=".5"/>';
    } else if (id === 'pelican') {
      d = '<path d="M20 9l22 0 14 28-28 3z" fill="' + B1 + '"/><path d="M20 9l22 0 3 6-23 0z" fill="#ffd66b"/><path d="M8 20l40-2 6 4-42 3z" fill="' + A1 + '"/>' +
        '<path d="M16 36c30-2 60-6 92-8l46 0c16 2 28 10 32 18 1 4-2 7-8 9l-56 11c-26 1-34-2-44-8-24-3-46-10-62-22z" fill="' + A1 + '"/>' +
        '<path d="M22 41c50 9 108 11 163 4 2 5-1 8-7 10l-56 11c-26 1-34-2-44-8-22-3-42-9-56-17z" fill="#fdf6e8"/><path d="M40 47c46 9 100 9 146 0 0 4-3 6-8 8l-56 11c-26 1-34-2-44-8-14-2-27-6-38-11z" fill="' + B1 + '"/>' +
        '<path d="M146 30l10 0c9 2 16 6 20 11l-30 0z" fill="#1d4a66"/><path d="M149 31l7 0c6 2 11 4 14 8l-21 0z" fill="#8bd6f2"/>' +
        '<circle cx="120" cy="38" r="3.200" fill="#24536f"/><circle cx="106" cy="38" r="3.200" fill="#24536f"/><circle cx="92" cy="38.500" r="3.200" fill="#24536f"/>' +
        '<path d="M74 21l70-1c4 1 4 5 0 5l-70 2c-6-1-6-5 0-6z" fill="#fdf6e8"/><path d="M74 24l72-1c0 1-1 2-2 2l-70 2c-3 0-4-2 0-3z" fill="' + B1 + '"/>' +
        '<path d="M92 14c18-4 40-3 52 2 3 4-2 8-12 9l-38 0c-6-2-7-8-2-11z" fill="' + A1 + '"/><path d="M92 20l52 0c-2 3-6 5-12 5l-38 0c-2-1-3-3-2-5z" fill="' + B1 + '"/>' +
        '<path d="M144 15l7 4-7 4z" fill="#3b4256"/><ellipse cx="148" cy="19" rx="2.800" ry="18" fill="#fff" opacity=".55"/><path d="M96 27l0 18" stroke="#c9c2b2" stroke-width="3"/><path d="M80 46c10-3 28-3 36 0l-5 6-26 0z" fill="#fdf6e8"/>';
    } else if (id === 'zenith') {
      d = '<path d="M7 5l19 0 25 31-33 4z" fill="' + B1 + '"/><path d="M7 5l19 0 7 9-22 0z" fill="' + A1 + '"/>' +
        '<path d="M4 34c12-4 26-5 38-5l84 0c10-5 22-6 34-5 20 2 32 9 35 17 0 7-14 13-36 14l-102 0c-24-1-43-10-53-21z" fill="#ffffff"/>' +
        '<path d="M10 43c44 8 128 10 184 1-2 6-16 11-35 11l-102 0c-20-1-36-6-47-12z" fill="#dde4ee"/><path d="M4 35c52 9 130 13 190 6l0 3c-64 6-140 2-186-5z" fill="' + A1 + '"/>' +
        '<path d="M172 29c8 2 14 5 18 8l-20-2z" fill="#17384f"/><path d="M42 36l124 0M128 29l34 0" stroke="#2d5f82" stroke-width="2.600" stroke-dasharray="2.200 3.200"/>' +
        '<path d="M0 33l32-3 7 4-35 4z" fill="' + B1 + '"/><path d="M66 47l52 0c5 2 5 4 1 5l-82 9c-5 0-6-2-3-3z" fill="#b8c6da"/>' +
        '<path d="M100 54c10-2 23-2 29 1 2 4 2 8 0 11-8 2-19 2-29-1-2-3-2-8 0-11zM66 57c9-2 20-2 26 1 2 3 2 7 0 10-8 2-17 2-26-1-2-3-2-7 0-10z" fill="' + B1 + '"/><path d="M123 54c3 0 5 0 6 1 2 4 2 8 0 11l-6 0c2-4 2-8 0-12zM87 57c2 0 4 0 5 1 2 3 2 7 0 10l-5 0c2-4 2-7 0-11z" fill="#dfe8f5"/>';
    } else {
      d = '<path d="M9 11l16 0 24 27-30 3z" fill="' + B1 + '"/><path d="M9 11l16 0 6 7-19 0z" fill="' + A1 + '"/>' +
        '<path d="M6 36c10-3 24-4 34-4l118 0c18 1 30 6 34 12 0 6-12 10-32 11l-104 0c-22-1-40-8-50-15z" fill="#ffffff"/>' +
        '<path d="M12 43c40 6 122 8 180 1 0 6-12 11-32 11l-104 0c-18-1-34-6-44-12z" fill="#dfe8f5"/><path d="M6 37c50 8 126 11 186 6l0 3c-62 5-134 2-182-6z" fill="' + A1 + '"/>' +
        '<path d="M170 35c6 1 11 3 15 5l-15 0z" fill="#17384f"/><path d="M44 38l112 0" stroke="#2d5f82" stroke-width="3" stroke-dasharray="2.500 3.700"/><path d="M160 34l0 11M54 34l0 11" stroke="#b9c6d8" stroke-width="1.400"/>' +
        '<path d="M2 34l30-2 6 4-32 3z" fill="' + B1 + '"/><path d="M72 46l42 0c5 2 5 4 1 5l-68 8c-5 0-6-2-3-3z" fill="#b8c6da"/><path d="M44 57l-7-12 5 0 9 11z" fill="' + B1 + '"/>' +
        '<path d="M94 52c10-2 24-2 30 1 2 4 2 8 0 11-8 2-20 2-30-1-2-3-2-8 0-11z" fill="' + B1 + '"/><path d="M118 52c3 0 5 0 6 1 2 4 2 8 0 11l-6 0c2-4 2-8 0-12z" fill="#dfe8f5"/>';
    }
    return '<svg class="az-sil ' + (cls || '') + '" viewBox="0 0 200 80" aria-hidden="true">' + d + '</svg>';
  }

  /* un ciel selon l'heure et le temps : fond des fiches */
  function ciel(h, meteo) {
    var nuit = h >= 21 || h < 5.5, soir = !nuit && h >= 17, aube = !nuit && h < 9, n = meteo ? meteo.nuages : 0;
    var gris = meteo && (meteo.visibilite < 3000 || meteo.pluie > 0.3);
    if (gris) return nuit ? 'linear-gradient(180deg,#1b2236,#3a4560)' : 'linear-gradient(180deg,#7f8fa3 0%,#b9c3cc 60%,#d9dcdc 100%)';
    if (nuit) return 'linear-gradient(180deg,#050a24 0%,#13235a 55%,#3a3f86 85%,#7a5a96 100%)';
    if (soir) return n > 0.6 ? 'linear-gradient(180deg,#3b4668 0%,#8a6f86 55%,#e09a6c 100%)' : 'linear-gradient(180deg,#27478f 0%,#8a6bb0 40%,#f58f6b 74%,#ffd08a 100%)';
    if (aube) return 'linear-gradient(180deg,#3f86cf 0%,#8fc3ec 50%,#ffe0b8 100%)';
    return 'linear-gradient(180deg,#1465b8 0%,#3f9ce0 50%,#a9dcf5 100%)';
  }
  function alea(i) { var v = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); }
  function decorCiel(h, meteo, titre) { // titre : pas de nuage derrière le texte du bandeau
    var nuit = h >= 21 || h < 5.5, soir = h >= 17, s = '', i;
    if (nuit) {
      for (i = 0; i < 34; i++) s += '<circle cx="' + (alea(i) * 400).toFixed(0) + '" cy="' + (alea(i + 50) * 96).toFixed(0) + '" r="' + (0.7 + (i % 3) * 0.45) + '" fill="#fff" opacity="' + (0.45 + (i % 4) * 0.15) + '"/>';
      s += '<circle cx="336" cy="34" r="30" fill="#fdf3d2" opacity=".07"/><path d="M341 19a16 16 0 11-17 23 14 14 0 0017-23z" fill="#fdf3d2"/>';
    } else if (!(meteo && meteo.visibilite < 3000)) {
      var sy = soir ? 100 : 34;
      s += '<circle cx="330" cy="' + sy + '" r="52" fill="#fff4c8" opacity=".16"/><circle cx="330" cy="' + sy + '" r="32" fill="#fff4c8" opacity=".25"/><circle cx="330" cy="' + sy + '" r="17" fill="#fff6d8"/>';
    }
    var nb = Math.round((meteo ? meteo.nuages : 0.2) * 7);
    for (i = 0; i < nb; i++) {
      var x = (i * 149 + 30) % 400, y = 18 + (i * 47) % 62;
      if (titre) { x = 235 + (i * 71) % 150; y = 48 + (i * 31) % 50; }
      s += '<g fill="#fff" opacity="' + (nuit ? 0.14 : 0.62) + '" transform="translate(' + x + ' ' + y + ') scale(' + (0.7 + (i % 3) * 0.3) + ')"><ellipse cx="0" cy="0" rx="34" ry="8"/><ellipse cx="-8" cy="-7" rx="15" ry="10"/><ellipse cx="11" cy="-5" rx="13" ry="8"/></g>';
    }
    // trois plans de collines et la mer
    s += '<path d="M0 128l38-22 40 14 46-30 44 24 38-10 52 20 60-26 82 26 0 40-400 0z" fill="' + (nuit ? '#1a2457' : '#5f82b4') + '" opacity=".75"/>' +
      '<path d="M0 142l54-16 48 10 60-20 70 22 60-10 50 14 58-9 0 29-400 0z" fill="' + (nuit ? '#101a45' : '#3f6d78') + '" opacity=".9"/>' +
      '<rect x="0" y="146" width="400" height="24" fill="' + (nuit ? '#0c1a4a' : soir ? '#3a4f96' : '#1f7fb5') + '"/>' + (soir && !nuit ? '<path d="M262 146l136 0 2 24-170 0z" fill="#ffb27a" opacity=".55"/><path d="M0 146l400 0 0 5-400 0z" fill="#ffc79a" opacity=".3"/>' : '') +
      '<path d="M290 150l80 0M304 156l52 0M316 162l28 0" stroke="' + (nuit ? '#fdf3d2' : '#fff6d8') + '" stroke-width="2.500" stroke-linecap="round" opacity=".6"/>';
    if (nuit) for (i = 0; i < 34; i++) s += '<circle cx="' + (4 + i * 11.8).toFixed(0) + '" cy="' + (146 - alea(i) * 13).toFixed(1) + '" r="1.300" fill="' + (i % 3 ? '#ffc56b' : '#ffe9b8') + '"/>';
    return '<svg class="az-ciel-svg" viewBox="0 0 400 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' + s + '</svg>';
  }

  function eto(n, sur, cls) {
    var s = '<span class="az-eto ' + (cls || '') + '" role="img" aria-label="' + n + ' étoile' + (n > 1 ? 's' : '') + ' sur ' + sur + '">';
    for (var i = 0; i < sur; i++) s += '<i class="' + (i < n ? 'ok' : '') + '">★</i>';
    return s + '</span>';
  }
  /* la route d'une mission, en unités de carte : départ, puis tout ce que ses étapes placent */
  var SEUILS = { 'cannes-17': [[-19515.5, 12798.9], [-19313.9, 13917.8]], 'cannes-04': [[-19118.6, 13820], [-18682.6, 13340]], 'nice-04r': [[326, 1379], [2302.5, -825]], 'nice-04l': [[479.8, 743.8], [2137.5, -1102.8]], 'cipieres-07': [[-27958, -11838], [-27368, -12014]] };
  function trajet(m) {
    var P = [], B = [], d = m.depart, q;
    function p(x, z) { P.push([cx(x), cy(z)]); }
    function piste(id, sens) { // d’un bout à l’autre, dans le sens de l’avion ; sans sens donné, il arrive par le bout le plus proche
      var s = SEUILS[id], u = P[P.length - 1], i;
      if (!s) return;
      if (sens) i = /^(17|04R|04L|04|07)$/.test(sens) ? 0 : 1;
      else i = u && Math.pow(cx(s[1][0]) - u[0], 2) + Math.pow(cy(s[1][1]) - u[1], 2) < Math.pow(cx(s[0][0]) - u[0], 2) + Math.pow(cy(s[0][1]) - u[1], 2) ? 1 : 0;
      p(s[i][0], s[i][1]); p(s[1 - i][0], s[1 - i][1]);
    }
    if (d.piste) piste(d.piste, d.sens); else p(d.x, d.z);
    m.etapes.forEach(function (e) {
      if (e.type === 'anneaux' || e.type === 'pylones') e.liste.forEach(function (a) { p(a.x, a.z); });
      else if (e.type === 'larguer') { p(e.cibles[0].x, e.cibles[0].z); B.push(P[P.length - 1]); }
      else if (e.type === 'ecoper') { p(-15600, 16700); p(-17500, 16000); }
      else if (e.type === 'feux' || e.type === 'radeaux') e.liste.forEach(function (a) { p(a.x, a.z); B.push(P[P.length - 1]); });
      else if (e.type === 'figure' && P.length < 2) { p(d.x + 5500, d.z - 2600); p(d.x + 7600, d.z + 300); p(d.x + 3200, d.z + 1400); }
      else if (e.type === 'amerrir' && e.zone) { p(e.zone.x, e.zone.z); B.push(P[P.length - 1]); }
      else if (e.type === 'atterrir' && e.pistes) { piste(e.pistes[0], e.sens); B.push(P[P.length - 1]); }
    });
    if (P.length < 2 && !d.piste) { q = (d.cap || 0) * Math.PI / 180; p(d.x + Math.sin(q) * 6000, d.z - Math.cos(q) * 6000); }
    return { points: P, buts: B };
  }
  function courbeDe(P) { // Catmull-Rom → Bézier
    if (!P.length) return '';
    var s = 'M' + P[0][0].toFixed(0) + ' ' + P[0][1].toFixed(0);
    for (var i = 0; i < P.length - 1; i++) {
      var a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], e = P[Math.min(P.length - 1, i + 2)];
      s += 'C' + (b[0] + (c[0] - a[0]) / 6).toFixed(0) + ' ' + (b[1] + (c[1] - a[1]) / 6).toFixed(0) + ' ' + (c[0] - (e[0] - b[0]) / 6).toFixed(0) + ' ' + (c[1] - (e[1] - b[1]) / 6).toFixed(0) + ' ' + c[0].toFixed(0) + ' ' + c[1].toFixed(0);
    }
    return s;
  }

  /* ================================================================
   * 4. Le menu
   * ================================================================ */
  /* Photos du menu, toutes prises dans le jeu : img/avion-<nom>.webp (60 Ko au plus chacune, 1 Mo en tout, listées dans sw.js).
     'haut' (accueil debout), 'titre' (accueil couché), un par avion, 'ch-<chapitre>' ; 'tuile' ne sert qu’à avion.css.
     Un nom absent d’ici est remplacé par un dessin. N’inscrire que les fichiers qui existent. */
  var IMAGES = ['tuile', 'haut', 'titre', 'cigale', 'mistral', 'pelican', 'comete', 'zenith', 'ch-ecole', 'ch-utile', 'ch-sensations', 'ch-sangfroid', 'ch-ligne', 'ch-imprevus', 'ch-urgences', 'ch-maitrise'];
  mod.IMAGES = IMAGES;

  var ASTUCES = [
    'Vitesse d’abord\u00a0: si l’avion s’enfonce, baissez le nez avant de tirer.',
    'Regardez loin devant\u00a0: les mains suivent les yeux.',
    'En approche, deux feux blancs et deux rouges\u00a0: vous êtes sur la bonne pente.',
    'Les volets font voler plus lentement. Sortez-les avant de vous poser.',
    'Le relief est le vrai\u00a0: la plus haute crête au nord dépasse 1\u202f700 mètres.',
    'Au ras de l’eau, l’avion flotte un peu\u00a0: c’est l’effet de sol.',
    'Un virage serré coûte de la vitesse. Ajoutez des gaz.',
    'Le mistral souffle du nord-ouest\u00a0: à Nice, il prend la piste de travers.',
    'Touche Vue\u00a0: au poste de pilotage, les instruments fonctionnent vraiment.',
    'Une alarme sonne\u00a0? Volez droit d’abord. La liste attendra trois secondes.',
    'Moteur arrêté, l’avion plane\u00a0: votre hauteur est votre carburant.',
    'Pilote automatique\u00a0: réglez ALTITUDE, puis tournez MONTÉE. Il monte à cette allure et s’arrête tout seul.',
    'En vol libre, toute l’Europe est ouverte\u00a0: un départ, une arrivée, et vous voilà parti.'
  ];

  var V = { vue: 'accueil', onglet: 'missions', chapitre: '', mission: null, cible: null, erreur: '', y: 0, bilan: '', racine: null, el: null, ctx: null, prog: null, pannes: false };
  var D = { su: false, octets: 0, manquants: -1, postes: 0, vide: true, muet: false, hd: 0, hdManquants: 0, occupe: false, part: 0, txt: '', recu: 0, total: 0, stop: null, pret: false, pretLoin: false, hdOccupe: false, hdPart: 0, hdStop: null };
  var TEMPS = {};                                         // le vrai temps, aéroport par aéroport ('' : Nice), demandé seulement quand le joueur le choisit
  var J = { cle: '', m: null };                           // l’urgence du jour, tirée une fois par jour
  var esc = function (s) { return GG.esc(s); };

  function son(n, o) { try { GG.sfx.play(n, o); } catch (e) {} }
  function vibre(n) { try { GG.haptic(n); } catch (e) {} }
  function mo(o) { return GG.sim.charge.mo(o); }
  function heureTxt(h) { var m = Math.round((h % 1) * 60); return Math.floor(h) + '\u00a0h' + (m ? '\u00a0' + (m < 10 ? '0' : '') + m : ''); }
  function duree(s) { s = Math.round(s); var m = Math.floor(s / 60); return m > 59 ? environ(s) : m ? m + '\u00a0min\u00a0' + (s % 60 < 10 ? '0' : '') + s % 60 : s + '\u00a0s'; }
  function points(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f'); }
  function vitesse(kmh) { return V.prog.reglages.unites === 'aviation' ? Math.round(kmh / 1.852) + '\u00a0kt' : kmh + '\u00a0km/h'; }
  function montee(ms) { return V.prog.reglages.unites === 'aviation' ? points(Math.round(ms * 1.9685) * 100) + '\u00a0ft/min' : ms + '\u00a0m/s'; }
  function pluriel(n, un, des) { return n + '\u00a0' + (n > 1 ? des : un); }
  var ROSE = ['du nord', 'du nord-est', 'de l’est', 'du sud-est', 'du sud', 'du sud-ouest', 'de l’ouest', 'du nord-ouest'];
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'], JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  var FORCES = ['', 'Douce', 'Normale', 'Corsée', 'Rude', 'Extrême'];
  function dateTxt(cle, court) { // '2026-12-22' → mardi 22 décembre
    var t = String(cle).split('-'), d = new Date(+t[0], t[1] - 1, +t[2]);
    return isNaN(d) ? '' : (court ? '' : JOURS[d.getDay()] + ' ') + (d.getDate() === 1 ? '1er' : d.getDate()) + '\u00a0' + MOIS[d.getMonth()];
  }
  function ventTxt(v, nord) { return v.force < 1.5 ? 'Vent calme' : 'Vent ' + ROSE[Math.round((v.de + (nord || 0) + 360) / 45) % 8] + ', ' + vitesse(Math.round(v.force * 3.6)); }
  function cielIc(m, h) { return m.type === 'orage' ? '⛈️' : m.type === 'givre' ? '❄️' : m.visibilite < 3000 ? '🌫️' : m.pluie > 0.3 ? '🌧️' : deNuit(h) ? '🌙' : m.nuages > 0.6 ? '☁️' : m.nuages > 0.32 ? '⛅' : h >= 17 ? '🌇' : '☀️'; }
  function imageOu(nom, repli, cls) { // la photo si elle existe, le dessin sinon
    return IMAGES.indexOf(nom) === -1 ? repli : '<img class="az-photo ' + (cls || '') + '" src="img/avion-' + nom + '.webp" alt="" decoding="async">';
  }
  /* l’avion d’une mission, à la lumière de son heure */
  var PORTRAITS = { envol: 'ch-ecole', feu: 'ch-utile', voltige: 'ch-sensations', altisurface: 'ch-sangfroid', nuit: 'ch-ligne', noir: 'ch-imprevus', 'feu-moteur': 'ch-urgences', envers: 'ch-sensations', orage: 'ch-maitrise', grandvol: 'titre' }; // photographiées pendant ces missions-là
  function vueAvion(m, dessin) { var q = PORTRAITS[m.id]; return q ? imageOu(q, dessin, 'vraie') : imageOu(m.avion, dessin, lumiere(m.heure, m.meteo)); }
  function lumiere(h, me) { return deNuit(h) ? 'nuit' : me && (me.visibilite < 9000 || me.pluie > 0.3 || me.nuages > 0.85) ? 'gris' : h >= 17.3 ? 'soir' : ''; }
  function premierePhrase(t) { var x = /^[\s\S]*?[.!?…](?=\s|$)/.exec(t); x = x ? x[0] : t; return x.length < 30 && x.length < t.length ? x + (premierePhrase(t.slice(x.length + 1)) ? ' ' + premierePhrase(t.slice(x.length + 1)) : '') : x; }
  function gradeDe(p) { return UR ? UR.grade(totalEtoiles(p), p.carnet) : { rang: 0, nom: 'Pilote', txt: '', suivant: null }; }
  function laDuJour() {
    if (!UR) return null;
    var c = cleJour();
    if (J.cle !== c) { J.cle = c; J.m = UR.duJour(c); }
    return J.m;
  }

  /* ---------- morceaux ---------- */
  function onglets() {
    return '<nav class="az-onglets" role="tablist">' + [['missions', '🗺️', 'Missions'], ['urgences', '🚨', 'Urgences'], ['libre', '🌤️', 'Vol libre'], ['carnet', '📖', 'Carnet'], ['reglages', '⚙️', 'Réglages']].map(function (o) {
      return UR || o[0] !== 'urgences' && o[0] !== 'carnet' ? '<button type="button" role="tab" aria-selected="' + (V.onglet === o[0]) + '" class="' + (V.onglet === o[0] ? 'on' : '') + '" data-a="onglet" data-v="' + o[0] + '"><i aria-hidden="true">' + o[1] + '</i>' + o[2] + '</button>' : '';
    }).join('') + '</nav>';
  }
  /* ce que la lecture d’écran dit de chaque groupe de touches */
  var GROUPES = { ou: 'Où voler', assistance: 'Pilotage', niveau: 'Difficulté', heure: 'Heure', ciel: 'Temps', vent: 'Vent', sensibilite: 'Sensibilité', inverse: 'Sens du manche', gaucher: 'Manette des gaz', unites: 'Unités', qualite: 'Qualité de l’image',
    commande: 'Commande', debut: 'Où commence le vol', plafond: 'Place laissée aux paysages d’Europe' };
  function segments(cle, choix, valeur, action) {
    return '<div class="az-seg" role="radiogroup" aria-label="' + (GROUPES[cle] || '') + '">' + choix.map(function (c) {
      return '<button type="button" role="radio" aria-checked="' + (c[0] === valeur) + '" class="' + (c[0] === valeur ? 'on' : '') + '" data-a="' + (action || 'regle') + '" data-c="' + cle + '" data-v="' + c[0] + '">' + c[1] + '</button>';
    }).join('') + '</div>';
  }
  function bascule(cle, titre, texte, v, action) {
    return '<button type="button" class="az-ligne az-bascule" role="switch" aria-checked="' + !!v + '" data-a="' + (action || 'bascule') + '" data-c="' + cle + '" data-v="' + (v ? 'non' : 'oui') + '"><span><b>' + titre + '</b><small>' + texte + '</small></span><i></i></button>';
  }
  function choix(cle, liste, v, cls) {
    return '<div class="az-choix ' + (cls || '') + '" role="group" aria-label="' + (GROUPES[cle] || '') + '">' + liste.map(function (x) {
      return '<button type="button" class="' + (x.id === v ? 'on' : '') + '" aria-pressed="' + (x.id === v) + '" data-a="libre" data-c="' + cle + '" data-v="' + x.id + '">' + (x.ic ? '<span>' + x.ic + '</span>' : '') + x.t + '</button>';
    }).join('') + '</div>';
  }

  /* ---------- l’accueil : une photo, la prochaine mission, une seule grande touche ---------- */
  /* ce qui manque pour voler, vu de ce joueur-là : 'premier' (tout neuf), 'postes' (mise à jour : les postes de pilotage),
     'efface' (il a déjà volé, mais le téléphone a fait de la place), 'suite' (une partie est là) */
  function manque(p) { // p : le poids d’un vol en particulier (V.poids) ; sans lui, tout le décor de la Côte d’Azur
    p = p || D;
    if (!D.su || p.manquants <= 0) return '';
    return p.manquants === p.postes ? 'postes' : !p.vide ? 'suite' : V.prog.vols ? 'efface' : 'premier';
  }
  function poidsTxt() {
    var q = manque(), n = q && '<b>' + mo(D.manquants) + '</b>';
    return !q ? '' : '📶 ' + (q === 'postes' ? 'Nouveaux postes de pilotage\u00a0: ' + n + ' à télécharger, une seule fois.' : q === 'suite' ? 'Encore ' + n + ' à télécharger, une seule fois.' :
      q === 'efface' ? 'Le téléphone a effacé le décor pour gagner de la place\u00a0: ' + n + ' à reprendre.' :
        'Premier vol\u00a0: ' + n + ' à télécharger, une seule fois.' + (D.hdManquants ? ' Puis ' + mo(D.hdManquants) + ' de photos plus fines, au fil des vols.' : ''));
  }
  /* le téléphone n’enregistre plus rien : on le dit tant que cela dure */
  function refus() {
    return SEANCE ? '<p class="az-conseil az-refus" role="alert">⚠️ Ce téléphone refuse d’enregistrer\u00a0: vos étoiles seront perdues à la fermeture. Faites un peu de place dans sa mémoire, ou quittez la navigation privée.</p>' : '';
  }
  /* les photos fines d’avance, pour les téléphones qui ne disent pas s’ils sont en Wi-Fi (tous les iPhone) : jamais sans demander */
  function fines() {
    var p = V.prog;
    if (D.hdOccupe) return '<div class="az-ligne az-fines"><span><b>Photos fines\u00a0: ' + mo(D.recuHd || 0) + ' sur ' + mo(D.hd) + '</b><i class="az-jauge"><i style="transform:scaleX(' + D.hdPart.toFixed(3) + ')"></i></i></span></div>';
    if (!D.su || D.manquants !== 0 || !D.hdManquants || !p.vols || p.vols > 12 || p.reglages.fines || GG.sim.charge.connexionLibre()) return '';
    return '<button type="button" class="az-ligne az-fines" data-a="tout"><i aria-hidden="true">🛰️</i><span><b>Ajouter les photos fines (' + mo(D.hdManquants) + ')</b><small>Un sol plus net au ras des toits, tout de suite et sans réseau. Sinon, elles arrivent au fil des vols.</small></span></button>';
  }
  function bandeau(m) {
    var p = V.prog, t = totalEtoiles(p), x = p.m[m.id], a = AVIONS[m.avion], neuf = !t && !p.vols;
    return '<header class="az-hero">' + (IMAGES.indexOf('haut') === -1 ? '<div class="az-hero-ciel" style="background:' + ciel(18.5) + '">' + decorCiel(18.5, { nuages: 0.45, visibilite: 3e4 }, true) + '<div class="az-hero-avion">' + silhouette('comete') + '</div></div>' :
      '<picture><source media="(orientation: landscape)" srcset="img/avion-titre.webp"><img class="az-photo" src="img/avion-haut.webp" alt="" decoding="async"></picture>') +
      '<div class="az-hero-tx"><h2>Ciel d’Azur</h2><p>La vraie Côte d’Azur, vue d’en haut</p></div>' +
      '<div class="az-hero-et" aria-label="' + t + ' étoiles sur ' + MISSIONS.length * 3 + '"><b>★ ' + t + '</b><small>\u00a0/\u00a0' + MISSIONS.length * 3 + '</small></div>' +
      '<div class="az-hero-bas"><small>' + (neuf ? 'Votre premier vol' : x && x.e[0] ? 'Encore une étoile à prendre' : 'Votre prochaine mission') + '</small><b>' + m.nom + '</b><p>' + premierePhrase(m.brief) + '</p>' +
      '<button type="button" class="btn big jeu az-go" data-a="partir" data-v="' + m.id + '">Décoller</button>' +
      (V.erreur ? '<p class="error az-erreur" role="alert">' + esc(V.erreur) + '</p>' : '') +
      '<div class="az-hero-pied"><span>' + a.nom + ' · ≈\u00a0' + m.duree + '\u00a0min</span><button type="button" data-a="fiche" data-v="' + m.id + '">Lire la mission</button></div>' +
      '<p class="az-poids">' + poidsTxt() + '</p></div></header>';
  }
  function ligneGrade() {
    var g = gradeDe(V.prog), s = g.suivant;
    return '<button type="button" class="az-grade" data-a="onglet" data-v="carnet"><span><b>' + g.nom + '</b><small>' + (s ? s.txt.replace(/(\d) /g, '$1\u00a0') + ' pour devenir ' + s.nom.charAt(0).toLowerCase() + s.nom.slice(1) : 'Vous avez tout réussi. Chapeau.') + '</small></span>' +
      '<i class="az-jauge"><i style="transform:scaleX(' + (s ? Math.max(0.03, s.part) : 1).toFixed(3) + ')"></i></i></button>';
  }
  /* l’urgence du jour ; à l’accueil, elle attend que l’on ait déjà posé un avion */
  function carteJour(court) {
    var m = laDuJour(), j = V.prog.carnet && V.prog.carnet.jour || { cle: '', serie: 0 };
    if (!m) return '';
    var fait = j.cle === m.jour, suite = serieDe(V.prog);
    return '<button type="button" class="az-jour' + (court ? ' court' : '') + '" data-a="jour">' + imageOu(m.avion, '', lumiere(m.heure, m.meteo)) + '<span class="az-jour-tx"><small>Urgence du jour · ' + dateTxt(m.jour) + '</small><b>' + esc(m.nom) + '</b>' +
      (court ? '' : '<span>' + esc(premierePhrase(m.brief)) + '</span>') +
      '<em>' + (fait ? '✓ Réussie' + (j.note ? ', ' + j.note + '\u00a0sur\u00a0100' : '') + (suite > 1 ? ' · ' + suite + '\u00a0jours de suite' : '') : AVIONS[m.avion].nom + ' · ' + FORCES[m.niveau].toLowerCase() + (suite > 1 ? ' · ' + suite + '\u00a0jours de suite, continuez' : suite ? ' · hier réussie, continuez' : '')) + '</em></span></button>';
  }
  function vueMissions() {
    var p = V.prog, m = suggestion(p), pose = p.m.bercail && p.m.bercail.e[0] || p.vols >= 4;
    return bandeau(m) + refus() + salut() + ligneGrade() + (pose ? carteJour(true) : '') + '<div class="az-fines-z">' + fines() + '</div>' + vueCarte(m);
  }
  /* le titre gagné à l’avant-première, tant que le grade du jour ne l’a pas rattrapé */
  function honneur() {
    var p = V.prog, i;
    if (UR && p.honneur) for (i = gradeDe(p).rang + 1; i < UR.GRADES.length; i++) if (UR.GRADES[i][1] === p.honneur) return p.honneur;
    return '';
  }
  function salut() { // une seule fois : l’échelle des grades a grandi, rien n’est perdu
    var h = honneur();
    return !h || V.prog.salue ? '' : '<section class="az-conseil az-salut"><b>Dix-huit nouvelles missions vous attendent</b><p>Avec elles, l’échelle des grades s’allonge\u00a0: ' + MISSIONS.length * 3 + '\u00a0étoiles au lieu de 45. Les vôtres sont toutes là, et votre titre «\u00a0' + h +
      '\u00a0» reste écrit en or dans votre carnet.</p><button type="button" class="btn small" data-a="salue">C’est compris</button></section>';
  }

  /* ---------- les chapitres, leurs missions, la carte ---------- */
  function vueCarte(prochaine) {
    var p = V.prog, o = chapitresOuverts(p);
    prochaine = prochaine || suggestion(p);
    if (!V.chapitre || !o[V.chapitre]) V.chapitre = prochaine.chapitre;
    var ch = parId(CHAPITRES, V.chapitre), h = '<h3>Les missions</h3>';
    h += '<div class="az-chaps">' + CHAPITRES.map(function (c) {
      var ms = MISSIONS.filter(function (m) { return m.chapitre === c.id; }), n = ms.reduce(function (s, m) { return s + etoilesDe(p, m.id); }, 0);
      return '<button type="button" class="' + (c.id === ch.id ? 'on' : '') + (o[c.id] ? '' : ' clos') + '" data-a="chapitre" data-v="' + c.id + '">' + imageOu('ch-' + c.id, '<span class="az-chap-ic">' + c.ic + '</span>') + '<span class="az-chap-n"><b>' + c.nom + '</b><small>' +
        (o[c.id] ? n + '/' + ms.length * 3 + '\u00a0★' : '🔒 à ' + c.seuil + '\u00a0★') + '</small></span></button>';
    }).join('') + '</div>';
    h += '<p class="az-chap-tx">' + ch.txt + '</p><div class="az-liste">' + MISSIONS.filter(function (m) { return m.chapitre === ch.id; }).map(function (m) {
      var x = p.m[m.id];
      return '<button type="button" class="az-mission' + (m === prochaine ? ' suite' : '') + '" data-a="fiche" data-v="' + m.id + '">' +
        '<span class="az-vignette" style="background:' + ciel(m.heure, m.meteo) + '">' + vueAvion(m, decorCiel(m.heure, m.meteo) + silhouette(m.avion)) + '<em>' + m.n + '</em></span>' +
        '<span class="az-m-tx"><b>' + m.nom + '</b><small>' + m.lieu + '</small><small>' + AVIONS[m.avion].nom + ' · ≈\u00a0' + m.duree + '\u00a0min</small></span>' +
        '<span class="az-m-et">' + eto(etoilesDe(p, m.id), 3) + (x && x.r ? '<span class="az-insigne" title="Réussie en pilotage réaliste">Réaliste</span>' : m === prochaine ? '<span class="az-suite">À suivre</span>' : '') + '</span></button>';
    }).join('') + '</div>';
    h += '<h3 class="az-ou">Où ça se passe</h3><div class="az-carte" role="group" aria-label="Carte des missions">' + carteSvg() + '<div class="az-pins">' +
      VILLES.map(function (v) { return '<span class="az-ville' + (v[3] ? '' : ' menue') + '" data-x="' + cx(v[1]) + '" data-y="' + cy(v[2]) + '">' + v[0] + '</span>'; }).join('') +
      MISSIONS.map(function (m) {
        var ici = m.chapitre === ch.id, n = etoilesDe(p, m.id), ouvert = o[m.chapitre];
        return '<button type="button" class="az-pin' + (ici ? ' ici' : '') + (ouvert ? '' : ' clos') + (n === 3 ? ' plein' : '') + (m === prochaine ? ' suite' : '') + '"' + (ici ? '' : ' tabindex="-1"') +
          ' data-a="fiche" data-v="' + m.id + '" data-x="' + cx(m.carte.x) + '" data-y="' + cy(m.carte.z) + '" aria-label="Mission ' + m.n + '\u00a0: ' + esc(m.nom) + '"><b>' + m.n + '</b>' + (ici ? eto(n, 3) : '') + '</button>';
      }).join('') + '</div></div>';
    return h;
  }
  /* pose les repères et le cadrage (le zoom suit le chapitre) */
  function cadreCarte(anime) {
    var c = V.racine && V.racine.querySelector('.az-carte');
    if (!c) return;
    var W = c.clientWidth, H = c.clientHeight;
    if (!W) return;
    var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    MISSIONS.forEach(function (m) {
      if (m.chapitre !== V.chapitre) return;
      var x = cx(m.carte.x), y = cy(m.carte.z);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    });
    var k = Math.min((W - 84) / Math.max(520, x1 - x0), (H - 108) / Math.max(250, y1 - y0));
    k = Math.max(k, W / CW, H / CH);
    var ox = Math.max(0, Math.min(CW - W / k, (x0 + x1) / 2 - W / k / 2)), oy = Math.max(0, Math.min(CH + LARGE - H / k, (y0 + y1) / 2 - H / k / 2 + 6 / k));
    c.classList.toggle('fixe', !anime);
    c.firstChild.style.transform = 'translate(' + (-ox * k).toFixed(1) + 'px,' + (-oy * k).toFixed(1) + 'px) scale(' + k.toFixed(4) + ')';
    var pris = [];
    MISSIONS.forEach(function (m) { if (m.chapitre === V.chapitre) pris.push([(cx(m.carte.x) - ox) * k, (cy(m.carte.z) - oy) * k + 6]); });
    [].forEach.call(c.querySelectorAll('[data-x]'), function (e) {
      var x = (+e.getAttribute('data-x') - ox) * k, y = (+e.getAttribute('data-y') - oy) * k;
      if (e.classList.contains('ici')) { x = Math.max(32, Math.min(W - 32, x)); y = Math.max(30, Math.min(H - 42, y)); } // jamais à moitié hors du cadre
      e.style.transform = 'translate(' + (x - (e.classList.contains('az-ville') ? e.offsetWidth / 2 : 0)).toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      if (!e.classList.contains('az-ville')) return;
      // un nom qui passerait sous un repère, ou hors du cadre, s'efface
      var l = e.offsetWidth / 2;
      e.style.visibility = x < l + 4 || x > W - l - 4 || y < 10 || y > H - 10 || pris.some(function (q) { return Math.abs(q[0] - x) < l + 27 && Math.abs(q[1] - y) < 42; }) ? 'hidden' : '';
    });
  }

  /* ---------- la fiche d'une mission ---------- */
  function miniCarte(m) {
    var t = trajet(m), x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    t.points.forEach(function (q) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
    var l = Math.max(300, x1 - x0 + 130, (y1 - y0 + 130) * 2), h = l / 2, ox = (x0 + x1) / 2 - l / 2, oy = (y0 + y1) / 2 - h / 2, u = l / 340;
    ox = Math.max(0, Math.min(CW - l, ox)); oy = Math.max(0, Math.min(CH + LARGE - h, oy));
    var d = courbeDe(t.points), a = t.points[0];
    var s = '<path d="' + d + '" fill="none" stroke="#06223a" stroke-opacity=".45" stroke-width="' + 5.5 * u + '" stroke-linecap="round"/><path class="az-route" d="' + d + '" fill="none" stroke="#fff" stroke-width="' + 2.6 * u + '" stroke-linecap="round" stroke-dasharray="' + 7 * u + ' ' + 6 * u + '" style="--pas:' + (-13 * u) + '"/>' +
      '<circle cx="' + a[0] + '" cy="' + a[1] + '" r="' + 5 * u + '" fill="#ffd23f" stroke="#06223a" stroke-width="' + 1.6 * u + '"/>' +
      t.buts.map(function (b) { return '<circle cx="' + b[0] + '" cy="' + b[1] + '" r="' + 8 * u + '" fill="none" stroke="#ff5a5f" stroke-width="' + 2.4 * u + '"/><circle cx="' + b[0] + '" cy="' + b[1] + '" r="' + 3 * u + '" fill="#ff5a5f"/>'; }).join('');
    var noms = VILLES.filter(function (v) { var x = cx(v[1]), y = cy(v[2]); return x > ox + l * 0.08 && x < ox + l * 0.9 && y > oy + h * 0.1 && y < oy + h * 0.94; })
      .map(function (v) { return '<text x="' + cx(v[1]) + '" y="' + cy(v[2]) + '" font-size="' + 14 * u + '" class="az-nom" style="stroke-width:' + 3 * u + '">' + v[0] + '</text>'; }).join('');
    return '<div class="az-minicarte">' + carteSvg(s + noms).replace('viewBox="0 0 ' + CW + ' ' + CH + '"', 'viewBox="' + [ox, oy, l, h].map(Math.round).join(' ') + '"').replace('az-carte-svg', '').replace(/azMer/g, 'azMer2') + '</div>';
  }
  /* en réaliste, l’aide à l’atterrissage ; libre : les pages du vol libre ont en plus le réglage de la rupture */
  function aide(libre) {
    var r = V.prog.reglages.assistance === 'realiste', q = V.prog.libre.casse;
    return '<div class="az-aide">' + segments('assistance', [['assiste', 'Assisté'], ['realiste', 'Réaliste']], V.prog.reglages.assistance) +
      '<p>' + (r ? 'L’avion ne se remet plus à plat dès que vous lâchez. Palonnier, décrochage possible, et les conseils s’effacent. Réussir ainsi donne l’insigne du pilote.' : 'L’avion se remet à plat dès que vous revenez au neutre. Idéal pour commencer.') + '</p></div>' +
      (r ? bascule('arrondi', 'Aide à l’atterrissage', V.prog.reglages.arrondi ? 'Près de la piste, le copilote adoucit la descente avec vous.' : 'Coupée\u00a0: l’arrondi est à vous seul.', V.prog.reglages.arrondi) : '') +
      (libre && r ? bascule('casse', 'Rupture', q ? 'Trop de g, trop de vitesse ou un toucher trop dur, et l’avion casse.' : 'Coupée\u00a0: ni les g, ni la vitesse, ni un toucher dur ne cassent l’avion.', q, 'libre') : '');
  }
  function decollage(txt, action) {
    return '<div class="az-bas">' + (V.erreur ? '<p class="error az-erreur" role="alert">' + esc(V.erreur) + '</p>' : '') +
      '<button type="button" class="btn big jeu az-go" data-a="' + (action || 'decoller') + '">' + txt + '</button></div>';
  }
  function vueFiche() {
    var m = V.mission, x = V.prog.m[m.id], c = parId(CHAPITRES, m.chapitre), a = AVIONS[m.avion];
    return '<button type="button" class="az-retour" data-a="retour">Retour</button><div class="az-deux"><div>' +
      '<div class="az-tete" style="background:' + ciel(m.heure, m.meteo) + '">' + vueAvion(m, decorCiel(m.heure, m.meteo) + '<div class="az-tete-avion">' + silhouette(m.avion) + '</div>') +
      '<div class="az-tete-tx"><small>' + (m.jour ? 'Urgence du jour · ' + dateTxt(m.jour) : m.tirage ? 'Urgence surprise · ' + FORCES[m.niveau].toLowerCase() : c.nom + ' · mission\u00a0' + m.n) + '</small><h2>' + esc(m.nom) + '</h2></div></div>' +
      '<p class="az-brief">' + (m.tirage ? esc(m.brief) : m.brief) + '</p>' +
      '<div class="az-puces"><span>📍 ' + esc(m.lieu) + '</span><span>' + cielIc(m.meteo, m.heure) + ' ' + esc(m.meteo.nom) + ', ' + heureTxt(m.heure) + '</span><span>💨 ' + ventTxt(m.meteo.vent) + '</span>' +
      '<span>✈️ ' + a.nom + '</span><span>⏱️ ≈\u00a0' + m.duree + '\u00a0min</span></div></div><div>' +
      '<h3>Vos trois objectifs</h3><ul class="az-obj">' + m.objectifs.map(function (o, i) {
        var ok = x && x.e[i];
        return '<li class="' + (ok ? 'ok' : '') + '"><i>★</i><span>' + o.txt + '</span>' + (ok ? '<small>gagnée</small>' : '') + '</li>';
      }).join('') + '</ul>' +
      (x && (x.s || x.t) ? '<p class="az-record">' + (x.s ? 'Meilleur score\u00a0: <b>' + points(x.s) + '</b>' : '') + (x.s && x.t ? ' · ' : '') + (x.t ? 'meilleur temps\u00a0: <b>' + duree(x.t) + '</b>' : '') + (x.r ? ' · <span class="az-insigne">Réaliste</span>' : '') + '</p>' : '') +
      '<h3>Le trajet</h3>' + miniCarte(m) + '<h3>Pilotage</h3>' + aide() +
      (m.tirage && !m.jour ? '<button type="button" class="btn big az-autre" data-a="tirer">Une autre urgence</button>' : '') + '</div></div>' +
      decollage(m.depart.piste ? 'Décoller' : 'Prendre les commandes');
  }

  /* ---------- les urgences : celle du jour, et le tirage ---------- */
  function vueUrgences() {
    var t = V.prog.tirage, p = V.prog, pose = p.m.bercail && p.m.bercail.e[0] || p.vols >= 4, n = p.carnet ? p.carnet.urgences : 0;
    return '<div class="az-titre"><h2>Urgences</h2><p>Un souci en plein vol, et c’est à vous de jouer. Jamais deux fois le même.' + (n ? ' Déjà <b>' + pluriel(n, 'réussie', 'réussies') + '</b>.' : '') + '</p></div>' +
      (pose ? '' : '<p class="az-conseil">💡 Apprenez d’abord à vous poser\u00a0: la mission\u00a02, «\u00a0Retour au bercail\u00a0», est faite pour ça.</p>') +
      '<div class="az-deux"><div>' + carteJour(false) + '</div><div class="az-tirage"><h3>Urgence surprise</h3><p>Choisissez la difficulté et l’avion. Le reste, vous le découvrirez là-haut.</p>' +
      segments('niveau', [1, 2, 3, 4, 5].map(function (k) { return [k, FORCES[k]]; }), t.niveau, 'tirage') +
      '<div class="az-avions six" role="group" aria-label="Avion">' + [''].concat(TOUS).map(function (k) {
        return '<button type="button" class="' + (k === t.avion ? 'on' : '') + '" aria-pressed="' + (k === t.avion) + '" data-a="tirage" data-c="avion" data-v="' + k + '">' + (k ? '<span class="az-av">' + imageOu(k, silhouette(k)) + '</span><b>' + AVIONS[k].nom + '</b>' : '<span class="az-av de">🎲</span><b>Au hasard</b>') + '</button>';
      }).join('') + '</div><button type="button" class="btn big jeu az-go" data-a="tirer">Tirer une urgence</button></div></div>';
  }
  function tireUrgence() {
    var t = V.prog.tirage;
    return UR.tirage({ niveau: t.niveau, avion: t.avion || null, graine: 1 + Math.floor(Math.random() * 2e9) });
  }

  /* ---------- le vol libre ---------- */
  function heureLibre(h) { var d; if (h !== MAINTENANT) return h; d = new Date(); return d.getHours() + d.getMinutes() / 60; }
  function rangAvions() {
    var ici = V.prog.libre.avion;
    return '<div class="az-avions" role="group" aria-label="Avion">' + TOUS.map(function (k) {
      return '<button type="button" class="' + (k === ici ? 'on' : '') + '" aria-pressed="' + (k === ici) + '" data-a="libre" data-c="avion" data-v="' + k + '"><span class="az-av">' + imageOu(k, silhouette(k)) + '</span><b>' + AVIONS[k].nom + '</b></button>';
    }).join('') + '</div>';
  }
  function vueLibre() {
    var l = V.prog.libre, ou = segments('ou', [['azur', 'Côte d’Azur'], ['europe', 'Toute l’Europe']], l.ou, 'libre') + reprise();
    if (l.ou === 'europe') return '<div class="az-ou">' + ou + '</div>' + vueLibreEurope();
    var a = AVIONS[l.avion], c = parId(CIELS, l.ciel), me = l.ciel === 'reelle' && temps().o ? temps().o : c.m, h = heureLibre(l.heure), pan = l.panne, dispo = UR ? pannesDe(l.avion) : [];
    var pos = parId(DEPARTS, l.depart);
    if (pos.avions.indexOf(l.avion) === -1) { pos = parId(DEPARTS, 'nice'); l.depart = pos.id; }
    if (pan && pan !== 'surprise' && dispo.indexOf(pan) === -1) pan = l.panne = '';
    var ouvert = V.pannes || pan && pan !== 'surprise';
    return '<div class="az-ou">' + ou + '</div><div class="az-deux"><div><div class="az-tete az-apercu" style="background:' + ciel(h, me) + '">' + imageOu(l.avion, decorCiel(h, me) + '<div class="az-tete-avion">' + silhouette(l.avion) + '</div>', lumiere(h, me)) + (l.ciel === 'pluie' ? '<div class="az-pluie"></div>' : '') +
      '<div class="az-tete-tx"><small>' + a.genre + '</small><h2>' + a.nom + '</h2></div></div>' +
      rangAvions() + '<p class="az-brief">' + a.txt + '</p><div class="az-notes">' + Object.keys(a.notes).map(function (k) {
        var s = ''; for (var i = 0; i < 5; i++) s += '<i class="' + (i < a.notes[k] ? 'ok' : '') + '"></i>';
        return '<div><small>' + k + '</small><span role="img" aria-label="' + a.notes[k] + ' sur 5">' + s + '</span></div>';
      }).join('') + '</div><details class="az-plus"><summary>Sa fiche technique</summary><div class="az-fiche-t">' + a.fiche.map(function (f) {
        return '<div><small>' + f[0] + '</small><b>' + (f[2] === 'm' ? montee(f[1]) : f[2] ? vitesse(f[1]) : f[1]) + '</b></div>';
      }).join('') + '</div></details>' +
      '<button type="button" class="az-ligne az-demo" data-a="demo"><i aria-hidden="true">🍿</i><span><b>Regardez, il se pose tout seul</b><small>' + (l.avion === 'zenith' ? 'Le Zénith' : 'La Comète') + ' arrive à Nice sans vous. Deux minutes, les mains sur les genoux.</small></span></button></div><div>' +
      '<h3>Départ</h3>' + (pan ? '<p class="az-conseil">Avec une panne, c’est elle qui choisit l’endroit\u00a0: vous serez toujours à portée d’une piste.</p>' : '<div class="az-departs" role="group" aria-label="Départ">' + DEPARTS.filter(function (d) { return d.avions.indexOf(l.avion) !== -1; }).map(function (d) {
        return '<button type="button" class="' + (d.id === l.depart ? 'on' : '') + '" aria-pressed="' + (d.id === l.depart) + '" data-a="libre" data-c="depart" data-v="' + d.id + '"><b>' + d.nom + '</b><small>' + d.sous + '</small></button>';
      }).join('') + '</div>' + (pos.depart.piste ? bascule('froid', 'Moteurs éteints', 'Vous mettez tout en route vous-même, touche après touche.', l.froid, 'libre') : '')) +
      '<h3>Heure</h3>' + choix('heure', HEURES, l.heure) + '<h3>Temps</h3>' + choix('ciel', CIELS, l.ciel, 'quatre') +
      (l.ciel === 'reelle' ? '<div class="az-vrai" aria-live="polite">' + vraiTemps() + '</div>' : pan ? '' : '<h3>Vent</h3>' + choix('vent', VENTS, l.vent, 'quatre')) +
      (UR ? '<h3>Une panne\u00a0?</h3><div class="az-seg" role="radiogroup" aria-label="Panne">' + [['', 'Aucune'], ['surprise', 'Surprise'], ['?', 'Je choisis']].map(function (q) {
        var on = q[0] === '?' ? !!ouvert : q[0] === pan && !ouvert;
        return '<button type="button" role="radio" aria-checked="' + on + '" class="' + (on ? 'on' : '') + '" data-a="libre" data-c="panne" data-v="' + q[0] + '">' + q[1] + '</button>';
      }).join('') + '</div>' + (ouvert ? '<div class="az-choix pannes" role="group" aria-label="Laquelle">' + PANNES.filter(function (q) { return dispo.indexOf(q[0]) !== -1; }).map(function (q) {
        return '<button type="button" class="' + (q[0] === pan ? 'on' : '') + '" aria-pressed="' + (q[0] === pan) + '" data-a="libre" data-c="panne" data-v="' + q[0] + '"><span>' + q[1] + '</span>' + q[2] + '</button>';
      }).join('') + '</div>' : '') : '') +
      '<h3>Pilotage</h3>' + aide(true) + '</div></div>' + (pan ? decollage('Voir cette urgence', 'panne') : decollage('Décoller'));
  }
  /* le ciel du vol libre : celui que l’on a choisi, ou le vrai, s’il est arrivé */
  function meteoLibre() {
    var l = V.prog.libre, c = parId(CIELS, l.ciel), me = {}, k;
    if (l.ciel === 'reelle' && temps().o) return temps().o;
    for (k in c.m) me[k] = c.m[k];
    me.vent = parId(VENTS, l.vent).v;
    me.nom = c.t;
    return me;
  }
  function volLibre() {
    if (V.prog.libre.ou === 'europe') return volEurope();
    var l = V.prog.libre, d = parId(DEPARTS, l.depart), dep = {}, k;
    for (k in d.depart) dep[k] = d.depart[k];
    if (!dep.piste) { dep.vitesse = VITESSE_VOL[l.avion]; dep.pente = 0; dep.gaz = GAZ_VOL[l.avion] || 0.6; dep.volets = 0; dep.train = l.avion === 'cigale' || l.avion === 'mistral'; }
    var r = { libre: true, id: 'libre', nom: 'Vol libre', lieu: d.nom, avion: l.avion, depart: dep, heure: heureLibre(l.heure), meteo: meteoLibre() };
    if (l.ciel === 'reelle') r.vrai = true;      // pas encore arrivé ? lance() attend la réponse, ou s’en passe
    if (l.froid && dep.piste) r.froid = true;
    r.incassable = !l.casse;
    return r;
  }
  function demo() {
    var id = V.prog.libre.avion === 'zenith' ? 'zenith' : 'comete';
    return { libre: true, id: 'libre', nom: 'Il se pose tout seul', lieu: 'Arrivée à Nice', avion: id, heure: 18.2, demo: 'finale', incassable: !V.prog.libre.casse, meteo: { nom: 'Grand beau', nuages: 0.25, base: 1800, visibilite: 40000, vent: vent(60, 3, 0), pluie: 0, houle: 0.15 } };
  }
  /* les pannes possibles pour cet avion, tous niveaux confondus */
  function pannesDe(avion) {
    var o = {};
    [2, 3, 1, 4, 5].forEach(function (n) { UR.sensationsDe(n, avion).forEach(function (s) { o[s] = 1; }); });
    return PANNES.map(function (q) { return q[0]; }).filter(function (s) { return o[s]; });
  }
  /* une panne choisie en vol libre : le générateur garantit que l’on peut s’en sortir ; parmi cent tirages, le plus proche de l’heure et du temps voulus */
  var PROCHES = { beau: ['beau', 'voile'], nuages: ['voile', 'averses', 'beau'], couvert: ['couvert'], pluie: ['pluie', 'averses', 'levante'], orage: ['orage'], givre: ['givre'], brume: ['brouillard'] };
  function volEnPanne(autre) {
    var l = V.prog.libre, s = autre || l.panne === 'surprise' ? null : l.panne, n = 2, h = heureLibre(l.heure), g = Math.floor(Math.random() * 1e9), veut = l.ciel === 'reelle' ? [temps().o ? temps().o.fond : 'beau'] : PROCHES[l.ciel] || [], mieux = null, note = -1, i, m, k;
    if (s) [5, 4, 1, 3, 2].forEach(function (x) { if (UR.sensationsDe(x, l.avion).indexOf(s) !== -1) n = x; });
    for (i = 0; i < 100 && note < 9; i++) {
      m = UR.tirage({ niveau: n, avion: l.avion, sensation: s, graine: g + i * 7 });
      if (s && m.sensation !== s) { mieux = mieux || m; continue; }
      k = (deNuit(m.heure) === deNuit(h) ? 4 : 0) + (veut.indexOf(m.meteo.type) !== -1 ? 5 - 0.1 * veut.indexOf(m.meteo.type) : 0);
      if (veut.indexOf(m.meteo.type) > 0 && i > 40) k += 0.5;
      if (k > note) { note = k; mieux = m; }
    }
    if (deNuit(mieux.heure) === deNuit(h) && !(mieux.heure >= 20 && !deNuit(mieux.heure))) mieux.heure = Math.round(h * 100) / 100;
    mieux.incassable = !l.casse;
    return mieux;
  }

  /* ---------- le vrai temps (Open-Meteo), seulement si on le demande : à Nice, ou à l’aéroport d’où l’on part et à celui où l’on arrive ---------- */
  /* la demande ne porte que les coordonnées de ces aéroports, jamais celles du joueur */
  function lieuTemps() { var p = V.prog.libre.ou === 'europe' && V.prog.libre.plan; return !p ? '' : p.debut === 'approche' ? p.vers : p.de || p.vers; }
  function lieuLaBas() { var l = V.prog.libre, p = l.ou === 'europe' && l.plan; return p && p.debut !== 'approche' && p.vers !== lieuTemps() ? p.vers : ''; }      // celui de l’arrivée : son vent choisit la piste où l’on se pose
  function temps(id) { id = id || lieuTemps(); return TEMPS[id] || (TEMPS[id] = { etat: '', o: null, promesse: null, nom: '' }); }
  function chercheTemps(laBas) {
    var id = laBas || lieuTemps(), T = temps(id), A = id && laBase() && laBase().aeroport(id), g, o;
    if (!laBas && lieuLaBas()) chercheTemps(lieuLaBas());
    if (T.promesse) return T.promesse;
    if (id && !A) return Promise.resolve(null);
    if (A) {
      g = GG.sim.europe.versGeo(A.x, A.z); T.nom = court(A);
      o = { lieu: { id: id, nom: T.nom, lat: g.lat, lon: g.lon, alt: (laBase().pistes(A)[0] || { a: { y: 0 } }).a.y, gamma: GG.sim.europe.gamma(g.lon) } };
    }
    T.etat = 'cherche';
    T.promesse = GG.sim.charge.scripts(['avion-meteo']).then(function (absents) {
      if (absents.length || !GG.sim.meteo) throw new Error('absent');
      return GG.sim.meteo.reelle(o);
    }).then(function (o) { T.o = o; T.etat = 'la'; }, function () { T.o = null; T.etat = 'non'; }).then(function () {
      var b = V.racine && V.racine.querySelector('.az-vrai');
      if (T.etat === 'non') T.promesse = null;
      if (b && (id === lieuTemps() || id === lieuLaBas())) { if (id && V.vue === 'plan') majPlan(); else b.innerHTML = vraiTemps(); }      // le vent a tourné : en Europe, la piste choisie peut changer
      return T.o;
    });
    setTimeout(function () { T.promesse = null; }, 18e5); // une demi-heure plus tard, le ciel a changé
    return T.promesse;
  }
  function vraiTemps() {
    var T = temps(), o = T.o, L = lieuLaBas() && temps(lieuLaBas());
    function ciel(T) { return cielIc(T.o, heureLibre(V.prog.libre.heure)) + ' ' + (T.nom ? esc(majuscule(aVille(T.nom))) : 'À Nice') + '\u00a0: ' + esc(String(T.o.nom).toLowerCase()) + ', ' + Math.round(T.o.temperature) + '\u00a0°C'; }
    if (T.etat === 'la' && o) {
      return '<p><b>' + ciel(T) + '</b><br>' + ventTxt(o.vent, nordIci()) + (o.releve ? ' · relevé de ' + esc(o.releve) : o.etat === 'defaut' ? ' · pas de réseau\u00a0: un temps de saison' : '') + (L && L.o && L.o.etat !== 'defaut' ? '<br>' + ciel(L) : '') + '</p>' +
        (o.source ? '<small>' + esc(o.source) + '</small>' : '');
    }
    return T.etat === 'non' ? '<p>Impossible de lire le temps qu’il fait. Vous volerez par beau temps.</p>' : '<p>On regarde par la fenêtre…</p>';
  }

  /* ---------- le carnet de vol ---------- */
  function vueCarnet() {
    var p = V.prog, c = p.carnet, g = gradeDe(p), s = g.suivant, l = UR.carnet.resume(aJour(p)), t = totalEtoiles(p), rang = 1, h = honneur(); // cases par deux ; une case seule sur sa ligne prend toute la largeur
    l.forEach(function (q, i) { q.large = q.valeur.length > 14 || rang % 2 === 0 && (!l[i + 1] || l[i + 1].valeur.length > 14); rang += q.large ? 2 : 1; if (q.large && rang % 2) rang++; });
    return '<div class="az-titre"><h2>Carnet de vol</h2></div><div class="az-deux"><div><section class="az-rang"><span class="az-galons" aria-hidden="true">' + galons(g.rang) + '</span><b>' + g.nom + '</b><p>' + g.txt + '</p>' +
      (s ? '<i class="az-jauge"><i style="transform:scaleX(' + Math.max(0.03, s.part).toFixed(3) + ')"></i></i><small>' + s.txt.replace(/(\d) /g, '$1\u00a0') + ' pour devenir <b>' + s.nom.charAt(0).toLowerCase() + s.nom.slice(1) + '</b></small>' : '') +
      (h ? '<small class="az-honneur">★ ' + h + ', titre d’honneur des quinze premières missions</small>' : '') + '</section>' +
      '<div class="az-cases"><div><small>Étoiles</small><b>' + t + '\u00a0sur\u00a0' + MISSIONS.length * 3 + '</b></div>' + l.map(function (q) { return '<div' + (q.large ? ' class="large"' : '') + '><small>' + q.txt + '</small><b>' + q.valeur.replace(/(\d) /g, '$1\u00a0') + '</b></div>'; }).join('') + '</div></div><div>' +
      '<h3>Vos derniers vols</h3>' + (c.derniers.length ? '<ul class="az-vols">' + c.derniers.map(function (d) {
        return '<li><span class="az-av">' + imageOu(d.a, silhouette(d.a)) + '</span><span><b>' + esc(d.nom || 'Vol libre') + '</b><small>' + (d.j ? dateTxt(d.j, true) + ' · ' : '') + duree(d.s) + '</small></span>' + (d.n === null ? '' : '<em class="' + (d.n >= 80 ? 'ok' : '') + '">' + d.n + '<small>/100</small></em>') + '</li>';
      }).join('') + '</ul>' : '<p class="az-conseil">' + (p.vols ? 'Vos prochains vols s’écriront ici, avec leur durée et la note de l’atterrissage. Les heures se comptent à partir d’aujourd’hui.' : 'Votre premier vol s’écrira ici, avec la note de votre atterrissage.') + '</p>') +
      '<details class="az-plus"><summary>Tous les grades</summary><ol class="az-grades">' + UR.GRADES.map(function (q, i) {
        return '<li class="' + (i <= g.rang ? 'ok' : '') + '"><b>' + q[1] + '</b><small>' + (i <= g.rang ? 'obtenu' : q[0] + '\u00a0★' + (q[2].notes ? ' et ' + q[2].notes[0] + '\u00a0atterrissages à ' + q[2].notes[1] : '')) + '</small></li>';
      }).join('') + '</ol></details></div></div>';
  }
  function aJour(p) { // le carnet à montrer : une série interrompue vaut zéro
    var o = {}, j = p.carnet.jour, k;
    for (k in p.carnet) o[k] = p.carnet[k];
    o.jour = { cle: j.cle, serie: serieDe(p), record: j.record, note: j.note };
    return o;
  }
  function galons(n) { // un trait d’or par grade, jusqu’à quatre, puis des étoiles
    var s = '', i;
    for (i = 0; i < Math.min(4, Math.max(1, Math.ceil(n * 0.8))); i++) s += '<i></i>';
    return s + (n > 5 ? '<u>' + '★★★★★'.slice(0, n - 5) + '</u>' : '');
  }

  /* ---------- les réglages ---------- */
  function blocDecor() {
    var h;
    if (!D.su) h = D.muet ? '<p>Il faut Internet pour connaître la place nécessaire.</p><button type="button" class="btn small" data-a="peser">Réessayer</button>' : '<p>Calcul de la place…</p>';
    else if (D.hdOccupe) {
      h = '<p>Décor en haute définition\u00a0: <b>' + mo(D.recuHd || 0) + '</b> sur ' + mo(D.hd) + '</p><div class="az-jauge"><i style="transform:scaleX(' + D.hdPart.toFixed(3) + ')"></i></div>' +
        '<button type="button" class="btn small" data-a="hd-stop">Interrompre</button>';
    } else {
      var reste = Math.max(0, D.manquants) + D.hdManquants;
      h = reste ? '<p>' + (D.manquants ? manque() === 'postes' ? 'Le décor est là. Il manque les nouveaux postes de pilotage.' : 'Le décor se télécharge avant le vol, une seule fois.' : 'Le décor de base est là\u00a0: vous pouvez voler sans Internet. Les photos fines s’ajoutent petit à petit.') + '</p>' +
        '<button type="button" class="btn big" data-a="tout">Tout garder hors ligne (' + mo(reste) + ')</button>'
        : '<p class="az-ok">Toute la Côte d’Azur est sur ce téléphone\u00a0: vous pouvez y voler même sans réseau.</p>';
    }
    return h + (V.erreurHd ? '<p class="error">' + esc(V.erreurHd) + '</p>' : '');
  }
  function vueReglages() {
    var r = V.prog.reglages;
    var voix = true;
    try { voix = GG.reglages.get('voixTour') !== false; } catch (e) {}
    return '<div class="az-titre"><h2>Réglages</h2></div><div class="az-deux"><div><h3>Pilotage</h3>' + commande() +
      '<div class="az-regle"><b>Sensibilité</b>' + segments('sensibilite', [[0.7, 'Douce'], [1, 'Normale'], [1.35, 'Vive']], r.sensibilite) + '</div>' +
      '<div class="az-regle"><b>Sens du manche</b>' + segments('inverse', [['non', 'Tirer fait monter'], ['oui', 'Pousser fait monter']], r.inverse ? 'oui' : 'non') + '</div>' +
      '<div class="az-regle"><b>Aide au pilotage</b>' + aide() + '</div>' +
      '<div class="az-regle"><b>Manette des gaz</b>' + segments('gaucher', [['non', 'À droite'], ['oui', 'À gauche']], r.gaucher ? 'oui' : 'non') + '<p>Le reste des commandes se place sous l’autre pouce.</p></div>' +
      bascule('directeur', 'Barres de guidage', 'Une croix sur l’horizon montre où mettre le nez de l’avion.', r.directeur) + '</div><div>' +
      '<h3>Affichage et son</h3><div class="az-regle"><b>Unités</b>' + segments('unites', [['metrique', 'km/h et mètres'], ['aviation', 'Nœuds et pieds']], r.unites) + '</div>' +
      '<div class="az-regle"><b>Qualité de l’image</b>' + segments('qualite', [['auto', 'Auto'], ['eco', 'Économe'], ['normale', 'Normale'], ['haute', 'Haute']], r.qualite) + '<p>Auto choisit selon le téléphone, puis ajuste la finesse pour rester fluide.</p></div>' +
      bascule('voix', 'Voix de la tour', 'Les messages radio sont dits à voix haute, en plus du texte.', voix) +
      bascule('compteur', 'Compteur d’images', 'Affiche les images par seconde pendant le vol.', r.compteur) +
      '<h3>Hors ligne</h3><div class="az-regle"><b>La Côte d’Azur</b><div class="az-decor">' + blocDecor() + '</div></div>' +
      '<div class="az-regle"><b>Toute l’Europe</b><div class="az-eu">' + blocEurope() + '</div></div>' +
      '<details class="az-plus"><summary>Sources et crédits</summary><div class="az-credits"><p>Photographies aériennes, relief, bâtiments et routes\u00a0: <b>IGN</b>, BD ORTHO, RGE ALTI et BD TOPO (Géoplateforme), Licence Ouverte Etalab 2.0. Données téléchargées en décembre 2026, puis assemblées, réduites et retouchées.</p>' +
      '<p>Relief lointain, et relief de l’Europe\u00a0: Copernicus DEM GLO-90 et GLO-30, © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni par COPERNICUS (Union européenne et ESA).</p>' +
      '<p>Europe, photos et nature du sol\u00a0: © ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium, CC BY 4.0. Images assemblées, réduites et recolorées.</p>' +
      '<p>Europe, voies et bâtiments des aéroports, tracé des pistes, villes et sommets\u00a0: © les contributeurs d’<b>OpenStreetMap</b>, par Overture Maps, licence ODbL. Les fichiers qui en sont tirés (data/europe/base.bin et data/europe/a) sont sous la même licence.</p>' +
      '<p>Liste des aéroports et des pistes\u00a0: OurAirports, domaine public. Pays, frontières et mers\u00a0: Natural Earth, domaine public.</p>' +
      '<p>Guidages ILS\u00a0: chaque piste a le sien, même là où il n’y en a pas. Leurs fréquences, leurs pentes et leurs portées sont celles du jeu, pas celles de la réalité.</p>' +
      '<p>Images satellite lointaines\u00a0: Sentinel-2 cloudless 2016, s2maps.eu, par <b>EOX</b> IT Services GmbH (contient des données Copernicus Sentinel modifiées 2016 et 2017), CC BY 4.0. Couleurs et taille modifiées.</p>' +
      '<p>«\u00a0Le vrai temps\u00a0»\u00a0: données Open-Meteo.com, CC BY 4.0, demandées seulement quand vous choisissez ce ciel, pour l’aéroport du vol et jamais pour l’endroit où vous êtes.</p>' +
      '<p>Affichage 3D\u00a0: Three.js r159, © 2010-2023 les auteurs de Three.js, licence MIT.</p><p>Avions, missions, photos du menu et sons sont des créations originales. Ce jeu n’est pas un outil de formation ni de navigation.</p></div></details></div></div>';
  }

  /* incliner ou glisser le doigt : le premier des réglages */
  function commande() {
    var peut = capteur(), oui = penche();
    return '<div class="az-regle"><b>Commande</b>' + segments('commande', [['incliner', 'En inclinant'], ['doigt', 'Au doigt']], oui ? 'incliner' : 'doigt') + '<p>' +
      (!peut ? 'Cet appareil n’a pas de capteur d’inclinaison\u00a0: le manche se pilote au doigt.' :
        oui ? 'Le téléphone est votre manche\u00a0: penchez-le comme un volant, ramenez-le vers vous pour monter. Un doigt qui glisse sur l’image fait regarder autour de soi.' :
          'Un manche naît sous votre pouce, dans la moitié de l’écran opposée aux gaz.') + '</p>' +
      (oui && V.prog.reglages.essaiFait ? '<button type="button" class="btn" data-a="regle" data-c="essaiFait" data-v="non">Refaire la prise en main au prochain vol</button>' : '') + '</div>';
  }

  /* ---------- premier téléchargement ---------- */
  function vuePrep() {
    var eu = !!(V.cible && V.cible.europe), poids = V.poids || D, h = '<button type="button" class="az-retour" data-a="retour">Retour</button><div class="az-prep"><div class="az-prep-im' + (D.occupe ? ' roule' : '') + '" style="background:' + ciel(10) + '">' +
      imageOu((V.cible || {}).avion || 'cigale', decorCiel(10, { nuages: 0.4, visibilite: 3e4 }) + '<div class="az-prep-avion">' + silhouette((V.cible || {}).avion || 'cigale') + '</div>') + '</div>';
    if (pret()) {
      h += '<h2>L’avion est prêt</h2><p>' + (D.plein ? 'Vous pouvez décoller maintenant, mais ce téléphone n’a plus la place de garder le décor\u00a0: il faudra le reprendre la prochaine fois. Faites un peu de place pour voler sans Internet.' : eu ? 'Le simulateur est sur votre téléphone. Le paysage de la route arrivera pendant le vol.' : 'La Côte d’Azur est sur votre téléphone\u00a0: vous volerez désormais sans attendre, même sans Internet.') + '</p>' +
        '<button type="button" class="btn big jeu az-go" data-a="decoller">Décoller</button>';
    } else if (D.occupe) {
      h += '<h2>On prépare l’avion</h2><p class="az-etat" aria-live="polite">' + esc(D.txt) + '</p><div class="az-jauge grande" role="progressbar" aria-label="Téléchargement" aria-valuemin="0" aria-valuemax="100"><i style="transform:scaleX(' + D.part.toFixed(3) + ')"></i></div>' +
        '<p class="az-octets"></p><p class="az-astuce"></p><button type="button" class="btn" data-a="annuler">Annuler</button>';
    } else {
      var q = manque(poids), octets = mo(poids.manquants > 0 ? poids.manquants : poids.octets), n = '<b>' + octets + '</b>';
      h += (q === 'postes' ? '<h2>Du nouveau dans le hangar</h2><p>De vrais postes de pilotage, avec leurs cadrans, leurs écrans et leurs leviers\u00a0: ' + n + ' à télécharger, une seule fois. Vos étoiles et vos réglages ne bougent pas.</p>' :
        q === 'efface' ? '<h2>Le décor est à reprendre</h2><p>Votre téléphone l’a effacé pour gagner de la place. Vos étoiles, elles, sont toujours là. ' + n + ' à télécharger, et ' + (eu ? 'vous partez' : 'tout remarche sans Internet') + '.</p>' :
          q === 'suite' ? '<h2>Encore un petit effort</h2><p>Une partie ' + (V.loin ? 'du simulateur' : 'du décor') + ' est déjà sur ce téléphone. Il reste ' + n + ' à télécharger, une seule fois. ' + (eu ? 'Vous partirez aussitôt après' : 'Ensuite, tout marche sans Internet') + '.</p>' :
            eu ? '<h2>Avant le premier vol</h2><p>' + (V.loin ? 'Les avions et leurs postes de pilotage' : 'Les avions, leurs postes de pilotage et la Côte d’Azur en détail') + '\u00a0: ' + n + ' à télécharger, une seule fois. Vous partirez aussitôt après.</p>' :
            '<h2>Avant le premier vol</h2><p>Relief, villes, forêts et photos aériennes\u00a0: toute la Côte d’Azur, de l’Estérel à Menton. ' + n + ' à télécharger, une seule fois. Ensuite, tout marche sans Internet.</p>') +
        (D.hdManquants && q !== 'postes' && !eu ? '<p class="hint">Des photos plus fines s’ajoutent ensuite, au fil des vols et quand il y a du réseau\u00a0: ' + mo(D.hdManquants) + ' au plus.</p>' : '') +
        (GG.sim.charge.connexionLente() ? '<p class="hint">Votre connexion semble lente ou limitée\u00a0: le Wi-Fi sera plus confortable.</p>' : '') +
        (V.erreur ? '<p class="error az-erreur" role="alert">' + esc(V.erreur) + '</p>' : '') +
        '<button type="button" class="btn big jeu az-go" data-a="telecharger">' + (V.erreur ? 'Réessayer' : 'Télécharger') + ' (' + octets + ')</button>';
    }
    return h + '</div>';
  }

  /* ---------- le bilan d'un vol ---------- */
  function vueBilan() {
    var r = V.ctx.state.dernier, m = laMission(r.mission), ok = r.issue === 'gagne', s = suggestion(V.prog, r.mission);
    var vol = r.vol || {}, titre = !m ? 'Beau vol\u00a0!' : ok ? (r.etoiles[1] && r.etoiles[2] ? 'Vol parfait\u00a0!' : 'Mission accomplie\u00a0!') : r.issue === 'perdu' ? 'Ce n’est que partie remise' : 'Vol interrompu';
    var h = '<div class="az-bilan' + (ok ? ' ok' : '') + '"><small>' + (m ? m.nom : esc(vol.nom || 'Vol libre')) + '</small><h2>' + titre + '</h2>';
    if (m) {
      h += '<div class="az-grandes">' + r.etoiles.map(function (e, i) { return '<i class="' + (e ? 'ok' : '') + '" style="--i:' + i + '">★</i>'; }).join('') + '</div>';
      if (r.cause) h += '<p>' + esc(r.cause) + '</p>';
      if (r.gagnees) h += '<p class="az-gain">' + (r.gagnees > 1 ? r.gagnees + ' nouvelles étoiles' : 'Une nouvelle étoile') + '\u00a0!</p>';
      h += '<ul class="az-obj">' + m.objectifs.map(function (o, i) {
        var d = r.details[i];
        return '<li class="' + (r.etoiles[i] ? 'ok' : '') + '"><i>★</i><span>' + o.txt + '</span>' + (d && d.valeur ? '<small>' + esc(d.valeur) + '</small>' : '') + '</li>';
      }).join('') + '</ul>';
    }
    if (r.atterrissage) h += '<p class="az-gain">Atterrissage\u00a0: ' + r.atterrissage.total + '\u00a0sur\u00a0100' + (r.atterrissage.mention ? ', ' + esc(r.atterrissage.mention) : '') + '</p>';
    h += '<p class="az-record">' + (r.score ? 'Score\u00a0: <b>' + points(r.score) + '</b>' + (r.record ? ', votre record' : '') + ' · ' : '') + 'durée\u00a0: <b>' + duree(r.temps) + '</b>' + (r.realiste && ok ? ' · <span class="az-insigne">Réaliste</span>' : '') + '</p>';
    h += '<div class="az-bilan-b">' + (m && ok ? '<button type="button" class="btn big jeu" data-a="fiche" data-v="' + s.id + '">Mission suivante\u00a0: ' + s.nom + '</button>' : '') +
      '<button type="button" class="btn big' + (m && ok ? '' : ' jeu') + '" data-a="rejouer">' + (m ? ok ? 'Refaire ce vol' : 'Recommencer' : 'Revoler') + '</button><button type="button" class="btn link" data-a="accueil">Retour à la carte</button></div></div>';
    return h;
  }

  /* ================================================================
   * 5. L’Europe : le plan de vol (docs/EUROPE.md, § 5.10)
   * ================================================================ */
  /* Rien d’ici ne s’éveille tant que le joueur n’a pas touché « Toute l’Europe » dans Vol libre. Les noms d’aéroports et de villes viennent de
     tiers : esc(), toujours.
     X : ce que le téléphone a de l’Europe. etat : '' | 'cherche' (on déplie ce qu’il a) | 'manque' (à télécharger) | 'charge' | 'la' | 'non' (voir erreur) ;
     flou : ce téléphone ne lit pas les photos les plus fines ; route, routeManque : octets du paysage le long du plan (-1 : pas encore su) ; tient : la route qui se télécharge ; tout : l’Europe entière, idem.
     E : la page « Plan de vol ». actif : le rôle que prendra le prochain aéroport touché ('de', 'vers', ou '' : on regarde) ; fiche : l’aéroport ouvert ;
     bout : le sens de piste regardé ('id/nom') ; lieu : un endroit de la carte sans aéroport ; saute : la carte s’ouvre dès que la base est là ;
     recadre : le plan a changé d’un bloc, la carte doit montrer toute la route ; cadree : quand elle est partie la montrer. */
  var X = { etat: '', base: 0, manque: 0, part: 0, txt: '', recu: 0, total: 0, stop: null, erreur: '', cle: '', route: -1, routeManque: 0, tient: null, tout: null, place: null, vide: false, avis: '', flou: false };
  var E = { actif: 'de', fiche: '', bout: '', autres: [], lieu: null, saisie: false, cherche: '', boite: null, carte: null, voiles: '', vue: null, recadre: false, cadree: 0, saute: false };
  /* ce que le menu demande au simulateur : des fichiers légers, déjà rangés avec l’appli (sw.js) */
  var PIECES = ['outils', 'europe', 'avion-vol', 'avion-pilote', 'navigation', 'carte'];
  var RAYON = 40000;                       // le paysage compté et gardé de part et d’autre de la route
  var SURFACES = { dur: 'en dur', herbe: 'en herbe', terre: 'en terre', neige: 'sur la neige' };

  /* Les voyages tout prêts. km et min : ce que dit la navigation, à peu de chose près (tests/test_avion_plan.js) */
  var VOYAGES = [
    { id: 'annecy', avion: 'cigale', de: 'LFLP', vers: 'LFLB', noms: ['Annecy', 'Chambéry'], km: 44, min: 16, heure: 10, ciel: 'beau', txt: 'Deux lacs entre les montagnes, et une piste qui commence au bord de l’eau.' },
    { id: 'lofoten', avion: 'cigale', de: 'ENEV', vers: 'ENLK', noms: ['Narvik', 'Lofoten'], km: 153, min: 47, heure: 14, ciel: 'beau', txt: 'Des montagnes qui sortent de la mer, au-delà du cercle polaire.' },
    { id: 'gibraltar', avion: 'mistral', de: 'LEMG', vers: 'GMTT', noms: ['Malaga', 'Tanger'], km: 196, min: 46, heure: 18.75, ciel: 'beau', txt: 'Le rocher de Gibraltar, et d’un continent à l’autre en moins d’une heure.' },
    { id: 'bonifacio', avion: 'mistral', de: 'LFKJ', vers: 'LIEO', noms: ['Ajaccio', 'Olbia'], km: 143, min: 39, heure: 14, ciel: 'beau', txt: 'La Corse du sud, les falaises de Bonifacio, la Sardaigne en face.' },
    { id: 'barra', avion: 'pelican', de: 'EGPF', vers: 'EGPR', noms: ['Glasgow', 'Barra'], km: 251, min: 53, heure: 14, ciel: 'nuages', txt: 'La seule piste d’Europe que la mer recouvre deux fois par jour\u00a0: une plage.' },
    { id: 'dolomites', avion: 'pelican', de: 'LIPZ', vers: 'LOWI', noms: ['Venise', 'Innsbruck'], km: 239, min: 51, heure: 7.25, ciel: 'beau', txt: 'La lagune au lever du jour, les Dolomites, et une vallée pour se poser.' },
    { id: 'santorin', avion: 'comete', de: 'LGAV', vers: 'LGSR', noms: ['Athènes', 'Santorin'], km: 240, min: 30, heure: 18.75, ciel: 'beau', txt: 'La mer Égée au soleil couchant, d’île en île jusqu’au volcan.' },
    { id: 'montblanc', avion: 'comete', de: 'LFMN', vers: 'LSGG', noms: ['Nice', 'Genève'], km: 314, min: 34, heure: 10, ciel: 'beau', txt: 'Toutes les Alpes d’un coup, le mont Blanc à portée d’aile, et le Léman.' },
    { id: 'manche', avion: 'zenith', de: 'LFPO', vers: 'EGLL', noms: ['Paris', 'Londres'], km: 410, min: 40, heure: 22.5, ciel: 'nuages', txt: 'La Manche de nuit, puis Londres illuminée.' },
    { id: 'rome', avion: 'zenith', de: 'LFPG', vers: 'LIRF', noms: ['Paris', 'Rome'], km: 1110, min: 91, heure: 10, ciel: 'beau', txt: 'La France, les Alpes, la Méditerranée\u00a0: un vrai vol de ligne.' }
  ];
  mod.VOYAGES = VOYAGES;
  /* « Au hasard » reste là où l’on se promène volontiers */
  var CALMES = ' AT BE BG CH CY CZ DE DK EE ES FI FR GB GG GR HR HU IE IM IS IT JE LT LU LV ME MT NL NO PL PT RO SE SI SK ';

  /* le mistral ne souffle qu’en Provence */
  var VENTS_EUROPE = VENTS.map(function (v) { return v.id === 'mistral' ? { id: v.id, t: 'Fort', v: v.v } : v; });

  function sim(n) { return GG.sim && GG.sim[n] || null; }
  function laBase() { var e = sim('europe'); return e && e.charge && e.charge.prete ? e.charge.prete() : null; }
  function enEurope() { return V.prog.libre.ou === 'europe'; }
  function complet(p) { return !!(p && (p.de || p.debut === 'approche' && p.vers)); }
  function ecart(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z)); }

  /* ---------- les mots ---------- */
  function distance(m) { return V.prog.reglages.unites === 'aviation' ? points(Math.round(m / 1852)) + '\u00a0NM' : points(Math.round(m / 1000)) + '\u00a0km'; }
  function hauteur(m) { return V.prog.reglages.unites === 'aviation' ? points(Math.round(m / 0.3048)) + '\u00a0ft' : points(Math.round(m)) + '\u00a0m'; }
  function environ(s) { var m = Math.max(1, Math.round(s / 60)), h = Math.floor(m / 60); return h ? h + '\u00a0h' + (m % 60 ? '\u00a0' + (m % 60 < 10 ? '0' : '') + m % 60 : '') : m + '\u00a0min'; }
  function poidsKg(k) { return k < 1000 ? Math.round(k) + '\u00a0kg' : (k / 1000).toFixed(1).replace('.', ',') + '\u00a0t'; }
  function aVille(n) { return /^Le /.test(n) ? 'au ' + n.slice(3) : /^Les /.test(n) ? 'aux ' + n.slice(4) : 'à ' + n; }
  function majuscule(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function deVille(n) { return /^Le /.test(n) ? 'du ' + n.slice(3) : /^Les /.test(n) ? 'des ' + n.slice(4) : /^[aeiouàâéèêëîïôöùûüœæ]/i.test(n) ? 'd’' + n : 'de ' + n; }
  function coupe(t, n) { // au dernier mot entier, et sans petit mot en suspens ; un premier mot trop long reste entier
    if (t.length <= n) return t;
    var i = Math.max(t.lastIndexOf(' ', n), t.lastIndexOf('-', n));
    if (i < 4) { i = t.slice(n).search(/[ -]/); i = i < 0 ? t.length : n + i; }
    return t.slice(0, i).replace(/([ -](de|du|des|la|le|les|lès|sur|sous|en|et|à|au|aux|saint|sainte|am|an|der|ech|el|al))+$/i, '').replace(/[\s\/,.–-]+$/, '');
  }
  function court(A) { return coupe(laBase().lieu(A), 24); }           // « Paris », « Lyon » : le lieu que tout le monde connaît
  function nomDe(id) { var B = id && laBase(), A = B && B.aeroport(id); return A ? court(A) : id; }
  function nomVol(p) {
    var B = laBase(), a, b, x, y;
    if (!p) return 'Vol libre';
    a = p.noms.de; b = p.noms.vers;
    if (p.debut === 'approche') return coupe('Arrivée ' + aVille(b), 40);
    if (!p.vers || p.vers === p.de) return coupe(!p.vers ? 'Autour ' + deVille(a) : p.par.length ? 'Boucle depuis ' + a : 'Tour de piste ' + aVille(a), 40);
    if (a === b && B && (x = B.aeroport(p.de)) && (y = B.aeroport(p.vers))) { a = B.titre(x); b = B.titre(y); }      // de Londres à Londres : les aéroports se nomment
    return coupe(a, Math.max(18, 36 - b.length)) + ' → ' + coupe(b, Math.max(18, 36 - a.length));
  }

  /* ---------- le plan ---------- */
  function planDuJour() { return V.prog.libre.plan; }
  /* change le plan : les noms, la distance et la mémoire du téléphone suivent */
  function modifie(q) {
    var l = V.prog.libre, p = l.plan || { noms: {} }, n = planAvec(p, q), r;
    if (!q.noms) n.noms = { de: n.de === p.de && p.noms.de || nomDe(n.de), vers: n.vers === p.vers && p.noms.vers || nomDe(n.vers) };
    l.plan = planValide(n);
    if (l.plan) { r = calcule(); l.plan.km = Math.round((r && r.vol ? r.vol.longueur : droite(l.plan)) / 1000); }
    V.erreur = ''; X.avis = '';
    enregistre();
    if (l.ciel === 'reelle') chercheTemps();
  }
  /* du départ à l’arrivée, en mètres absolus ; sans la base, il ne reste que les étapes posées à la main */
  function pointsDe(p) {
    var B = laBase();
    function aero(id) { var A = id && B && B.aeroport(id); return A ? { x: A.x, z: A.z, nom: A.nom } : null; }
    return [aero(p.de)].concat(p.par.map(function (e) { return e.aero ? aero(e.aero) : e; }), [aero(p.vers)]).filter(Boolean);
  }
  function droite(p) { return pointsDe(p).reduce(function (s, b, i, L) { return i ? s + ecart(L[i - 1], b) : 0; }, 0); }

  /* Du plan au vol (GG.sim.navigation.preparer) : pistes choisies, distances, heures, carburant, alertes. Gardé tant que rien n’a bougé.
     Rend { vol (null : on se promène), depart, destination, piste, alertes }, { refus }, ou null quand il manque la base, la navigation ou un bout du plan. */
  var CALCUL = { cle: '', r: null, autres: null, issue: undefined };      // autres : ce que feraient les autres avions, et issue : ce que propose un refus ; calculés seulement s’il faut les proposer
  /* le vent de l’arrivée, quand on vole par le vrai temps et qu’on le connaît déjà ; sinon, celui du départ souffle partout */
  function ventLaBas(p) { var T = V.prog.libre.ciel === 'reelle' && p.debut !== 'approche' && TEMPS[p.vers], o = p.vers && T && T.o; return o && o.etat !== 'defaut' ? { de: o.vent.de, force: o.vent.force } : undefined; }
  function preparer(avion, p) {
    var v = meteoLibre().vent;
    try { return sim('navigation').preparer({ plan: p, avion: avion, vent: { de: v.de, force: v.force }, ventArrivee: ventLaBas(p), base: laBase(), realiste: V.prog.reglages.assistance === 'realiste' }); } catch (x) {
      console.error(x);
      return { refus: 'Ce vol ne se calcule pas. Choisissez d’autres aéroports.' };
    }
  }
  function calcule() {
    var l = V.prog.libre, p = l.plan, B = laBase(), v, cle, perdu;
    if (!complet(p) || !B || !sim('navigation')) return null;
    v = meteoLibre().vent; perdu = p.de && !B.aeroport(p.de) || p.vers && !B.aeroport(p.vers);
    cle = JSON.stringify([p.de, p.deP, p.vers, p.versP, p.par, p.debut, l.avion, v.de, v.force, ventLaBas(p), V.prog.reglages.assistance]);
    if (CALCUL.cle !== cle) CALCUL = { cle: cle, r: perdu ? { refus: 'Cet aéroport n’est plus sur la carte. Choisissez-en un autre.' } : preparer(l.avion, p), autres: null, issue: undefined };
    return CALCUL.r;
  }
  /* cet avion a-t-il ici une piste à sa taille, pour s’y poser, ou pour en partir ? Des milliers de petits terrains laissent partir un avion qu’ils n’arrêteraient pas */
  function seposeSur(avion, A, part) { return sim('navigation').meilleurePiste(avion, A, meteoLibre().vent, laBase(), { decollage: part, realiste: V.prog.reglages.assistance === 'realiste' }); }
  function partDe(avion, A) { return seposeSur(avion, A, true); }
  /* les autres avions qui feraient ce plan, du plus petit au plus grand : { k, loin (tailles d’écart avec celui du joueur), net (sans alerte), duree, r (leur vol) } */
  function faitPar(p) {
    var B = laBase(), moi = TOUS.indexOf(V.prog.libre.avion);
    return TOUS.map(function (k, i) {
      var r = i === moi || p.debut === 'piste' && !partDe(k, B.aeroport(p.de)) || p.vers && !seposeSur(k, B.aeroport(p.vers)) ? null : preparer(k, p);
      return r && !r.refus ? { k: k, loin: Math.abs(i - moi), net: !r.alertes.length, duree: r.vol ? r.vol.duree : 0, r: r } : null;
    }).filter(Boolean);
  }
  function autresAvions(p) { return CALCUL.autres || (CALCUL.autres = faitPar(p)); }
  /* celui qui convient quand celui du joueur ne va pas, ou null : sans alerte d’abord, puis le plus proche en taille du sien, une heure de vol comptant autant qu’une taille */
  function leMieux(L) {
    function cout(q) { return (q.net ? 0 : 1000) + q.loin + q.duree / 3600; }
    return L.reduce(function (a, q) { return a && cout(a) <= cout(q) ? a : q; }, null);
  }
  function bonAvion(p) { return leMieux(autresAvions(p)); }
  /* sous une alerte, seulement un avion qui n’en a pas, et qui ne met pas deux fois et demie plus longtemps : un avion de ligne ne se remplace pas par un avion école */
  function conseil(p, r) {
    var b = r && r.alertes && r.alertes.length ? bonAvion(p) : null;
    return b && b.net && !(r.vol && b.duree > 2.5 * r.vol.duree) ? b : null;
  }
  /* plus d’une heure et demie de vol : l’avion de ligne qui irait bien plus vite, sans alerte s’il se peut, ou null */
  function plusVite(p, r) {
    var L = r.vol && r.vol.duree > 5400 ? autresAvions(p).filter(function (q) { return (q.k === 'comete' || q.k === 'zenith') && q.duree < 0.6 * r.vol.duree; }) : [];
    return L.filter(function (q) { return q.net; })[0] || L[0] || null;
  }

  /* Ce que propose un refus : le plus petit changement avec lequel on part, car cette touche est tout ce que le joueur a sous le doigt. Dans l’ordre : une autre piste que celle choisie
     à la main ; un autre avion ; sans étape ; un autre terrain à un bout ou aux deux, le plus proche qui convienne, même loin ; une promenade autour, au pire déjà en l’air.
     Rend { k (avion), q (ce qui change au plan ; rien : l’avion seul), dit (la touche) }, ou null quand la carte ne connaît plus ces aéroports : il reste un vol au hasard */
  function issue(p) {
    if (CALCUL.issue !== undefined) return CALCUL.issue;
    var B = laBase(), moi = V.prog.libre.avion, A = B.aeroport(p.de), Z = B.aeroport(p.vers), rond = p.de === p.vers, piste = p.debut === 'piste', b;
    var finale = !!Z && (p.debut === 'approche' || !!p.de && !A);          // d’un départ que la carte ne connaît plus, il reste l’arrivée
    function rend(k, q, dit) { return { k: k, q: q, dit: dit + (k === moi ? '' : ' en ' + AVIONS[k].nom) }; }
    /* le plan ainsi changé, par l’avion du joueur, sinon (autres) par celui qui s’en approche le plus */
    function tente(q, dit, autres) {
      var n = planAvec(p, q), r = preparer(moi, n), b = r.refus && autres ? leMieux(faitPar(n)) : null;
      return r.refus && !b ? null : rend(b ? b.k : moi, q, typeof dit === 'string' ? dit : dit(b ? b.r : r));
    }
    function autrePiste(autres) {
      function de(r) { return 'Partir piste\u00a0' + r.depart.sens; }
      function vers(r) { return 'Se poser piste\u00a0' + r.destination.sens; }
      return piste && p.deP && tente({ deP: '' }, de, autres) || p.versP && tente({ versP: '' }, vers, autres) ||
        piste && p.deP && p.versP && tente({ deP: '', versP: '' }, function (r) { return 'Prendre les pistes ' + r.depart.sens + ' et ' + r.destination.sens; }, autres) || null;
    }
    /* deux terrains de la même ville se nomment en entier */
    function nom(a, b, c) { return coupe([b, c].some(function (q) { return q && q !== a && court(q) === court(a); }) ? B.titre(a) : court(a), 28); }
    /* là où va cet avion, du plus proche au plus loin, à commencer par ce terrain-ci s’il lui convient ; un avion de ligne va là où vont les lignes */
    function places(k, T, va) {
      var gros = k === 'comete' || k === 'zenith', L = [], R, n;
      function bon(v) { return n < 4 && (v.a === T || v.a.ligne || !gros) && va(k, v.a) && ++n; }
      for (R = gros ? 2e5 : 5e4; L.length < 2 && R < 6e6; R *= 4) { n = 0; L = B.pres(T.x, T.z, R).filter(bon); }
      return L;
    }
    /* une taille d’avion, une heure de vol, une alerte, un terrain changé ou cent kilomètres de détour se valent ; un avion qui échoue six fois (trop loin, d’ordinaire) laisse la place aux autres */
    function ailleurs() {
      var L = [], rate = {}, rep = null, i, e;
      if (p.vers && !Z || !finale && !A) return null;
      TOUS.forEach(function (k, j) {
        var D = finale || !piste ? [{ a: A, d: 0 }] : places(k, A, rond ? function (k, a) { return partDe(k, a) && seposeSur(k, a); } : partDe), F = !Z || rond && !finale ? null : places(k, Z, seposeSur);
        D.forEach(function (u) {
          (F || [{ a: Z && u.a, d: 0 }]).forEach(function (v) {
            if (u.a !== A || v.a !== Z || p.de && !A) L.push({ k: k, u: u.a, v: v.a, note: (u.a !== A) + (v.a !== Z && !rond) + (u.d + v.d) / 1e5 + Math.abs(j - TOUS.indexOf(moi)) + (finale || !Z ? 0 : ecart(u.a, v.a) / 1000 / AVIONS[k].fiche[0][1]) });
          });
        });
      });
      L.sort(function (a, b) { return a.note - b.note; });
      for (i = 0; i < L.length && !(rep && rep.note <= L[i].note); i++) if (!(rate[L[i].k] > 5)) {
        e = essaie(L[i]);
        if (!e) rate[L[i].k] = (rate[L[i].k] || 0) + 1; else if (!rep || e.note < rep.note) rep = e;
      }
      return rep;
    }
    function essaie(o) {
      var q = finale ? { de: A ? p.de : '', debut: 'approche', par: [] } : {}, u = o.u !== A, v = o.v !== Z, a = !finale && nom(o.u, A, o.v), b = o.v && nom(o.v, Z, o.u), r;
      if (u && !finale) { q.de = o.u.id; q.deP = ''; }
      if (v) { q.vers = o.v.id; q.versP = ''; }
      r = preparer(o.k, planAvec(p, q));
      if (r.refus) return null;
      o.note += r.alertes.length ? 1 : 0;
      r = rend(o.k, q, finale ? 'Se poser ' + aVille(b) : rond ? (p.par.length ? 'Boucle depuis ' + a : 'Tour de piste ' + aVille(a)) : u && v ? a + ' → ' + b : u ? 'Partir ' + deVille(a) : 'Arriver ' + aVille(b));
      r.note = o.note;
      return r;
    }
    function autour() {
      var T = A || Z, q = { de: T && T.id, deP: '', vers: '', versP: '', par: [], debut: p.debut === 'vol' ? 'vol' : 'piste' };
      return T && (tente(q, 'Autour ' + deVille(court(T)), true) || tente(planAvec(q, { debut: 'vol' }), 'Voler au-dessus ' + deVille(court(T)))) || null;
    }
    return (CALCUL.issue = autrePiste() || (b = bonAvion(p)) && { k: b.k } || autrePiste(true) || p.par.length && Z && !finale && tente({ par: [] }, rond ? 'Tour de piste ' + aVille(court(A)) : 'Y aller sans étape', true) || ailleurs() || autour());
  }
  function planAvec(p, q) { var n = {}, k; for (k in p) n[k] = p[k]; for (k in q) n[k] = q[k]; return n; }
  /* ce que l’on remet au simulateur ; null : ce plan ne se vole pas (la page dit pourquoi) */
  function volEurope() {
    var l = V.prog.libre, p = l.plan, r = calcule(), d, o;
    if (!r || r.refus) return null;
    d = r.depart;
    o = { libre: true, europe: true, id: 'libre', nom: nomVol(p), avion: l.avion, heure: heureLibre(l.heure), meteo: meteoLibre(), plan: JSON.parse(JSON.stringify(p)), navigation: r,
      lieu: d.piste ? p.noms.de + ', piste\u00a0' + d.sens : r.destination ? (p.debut === 'approche' ? 'En approche, piste\u00a0' + r.destination.sens : 'En route vers ' + p.noms.vers) : 'En vol' };
    if (l.ciel === 'reelle') o.vrai = true;
    if (l.froid && d.piste) o.froid = true;
    o.incassable = !l.casse;
    return o;
  }

  /* --- ce que l’on fait au plan --- */
  function prend(role, id, bout) {
    var p = planDuJour() || {}, q = {};
    q[role] = id; q[role + 'P'] = bout || '';
    if (role === 'de' && p.debut === 'approche') q.debut = 'piste';
    modifie(q);
    p = planDuJour();
    E.actif = !p ? 'de' : role === 'de' && !p.vers ? 'vers' : role === 'vers' && !p.de && p.debut !== 'approche' ? 'de' : '';
  }
  function inverse() {
    var p = planDuJour();
    if (!p || !p.de || !p.vers) return;
    modifie({ de: p.vers, deP: '', vers: p.de, versP: '', par: p.par.slice().reverse(), noms: { de: p.noms.vers, vers: p.noms.de } });
  }
  /* une étape de plus, là où elle allonge le moins la route */
  function passePar(e, ici) {
    var p = planDuJour(), L = pointsDe(p), par = p.par.slice(), i, d, mieux = par.length, moins = Infinity;
    if (par.length >= ETAPES) { info('Huit étapes au plus.'); return; }
    if (p.de && p.vers) for (i = 1; i < L.length; i++) { d = ecart(L[i - 1], ici) + ecart(ici, L[i]) - ecart(L[i - 1], L[i]); if (d < moins) { moins = d; mieux = i - 1; } }
    par.splice(mieux, 0, e);
    modifie({ par: par });
  }
  function voyage(id) { return VOYAGES.filter(function (v) { return v.id === id; })[0] || null; }
  function planVoyage(v) { return planValide({ de: v.de, deP: v.deP, vers: v.vers, versP: v.versP, par: v.par, debut: 'piste', noms: { de: v.noms[0], vers: v.noms[1] }, km: v.km }); }
  function voyageDuPlan(p) { return p && VOYAGES.filter(function (v) { return v.de === p.de && v.vers === p.vers && p.debut !== 'approche'; })[0] || null; }
  function choisitVoyage(v) {
    var l = V.prog.libre;
    l.avion = v.avion; l.heure = v.heure; if (l.ciel !== 'reelle') l.ciel = v.ciel;
    l.plan = null; E.actif = E.fiche = E.bout = ''; E.lieu = null; E.recadre = true;
    modifie(planVoyage(v));
  }
  /* un vol au hasard pour l’avion choisi : un quart d’heure à trois quarts d’heure, deux terrains à sa taille */
  function auHasard() {
    var l = V.prog.libre, B = laBase(), k = l.avion, gros = k === 'comete' || k === 'zenith', R = AVIONS[k].fiche[0][1] / 3.6 * (gros ? 1600 : 2600), L, a, c, r, p, i, garde = null;
    if (!B || !sim('navigation')) return false;
    function va(A) { return CALMES.indexOf(' ' + A.pays + ' ') !== -1 && (A.ligne || !gros && A.genre > 0) && !!seposeSur(k, A); }      // un avion de ligne va là où vont les lignes
    L = B.aeroports.slice(0, gros ? 900 : 2600);
    for (i = 0; i < 200; i++) {
      a = L[Math.floor(Math.random() * L.length)];
      if (!va(a)) continue;
      c = B.pres(a.x, a.z, R, 500).filter(function (q) { return q.d > R * 0.3 && q.a.id !== a.id && CALMES.indexOf(' ' + q.a.pays + ' ') !== -1; });
      c = c[Math.floor(Math.random() * c.length)];
      if (!c || !va(c.a)) continue;
      p = planValide({ de: a.id, vers: c.a.id, debut: 'piste', noms: { de: court(a), vers: court(c.a) } });
      r = preparer(k, p);
      if (r.refus) continue;
      garde = p;
      if (!r.alertes.length) break;
    }
    if (!garde) return false;
    l.plan = null; E.actif = E.fiche = E.bout = ''; E.lieu = null; E.recadre = true;
    modifie(garde);
    return true;
  }

  /* ---------- ce qu’il faut avoir sur le téléphone ---------- */
  /* Ouvre l’Europe : ses pièces, puis la base. Déjà là, on la déplie ; sinon on propose de la télécharger (oui : le joueur a touché le bouton) */
  function ouvreEurope(oui) {
    if (X.etat === 'cherche' || X.etat === 'charge') return;
    X.etat = oui ? 'charge' : 'cherche'; X.erreur = ''; X.part = 0; X.recu = 0; X.total = X.manque; X.txt = 'On déplie la carte…';
    X.stop = typeof AbortController !== 'undefined' ? new AbortController() : null;
    GG.sim.charge.scripts(PIECES, 'avion').then(function () {
      var c = sim('europe') && GG.sim.europe.charge;
      if (!c) throw new Error('absent');
      veilleFlou(c);
      if (c.prete()) return c.prete();
      return (oui || !c.poids ? Promise.resolve(null) : c.poids({ route: [], rayon: 0 })).then(function (p) {
        if (p) { X.base = p.base; X.manque = p.baseManquants; if (p.baseManquants > 0) return null; }
        return c.base({ signal: X.stop && X.stop.signal, progres: function (part, txt, o) { X.part = part; X.txt = txt || X.txt; if (o) { X.recu = o.octets; X.total = o.total; } majInvitation(); } });
      });
    }).then(function (B) { X.etat = B ? 'la' : 'manque'; if (B) X.manque = 0; }, function (e) {
      var c = oui && sim('europe') && GG.sim.europe.charge;
      X.etat = e && e.code === 'annule' ? 'manque' : 'non';
      X.erreur = e && e.code && e.code !== 'annule' ? e.message : 'L’Europe n’a pas pu s’ouvrir. Vérifiez votre connexion, puis réessayez.';
      if (e && !e.code && e.message !== 'absent') console.error(e);
      return c && c.poids ? c.poids({ route: [], rayon: 0 }).then(function (p) { X.manque = p.baseManquants; }, function () {}) : null;      // ce qui est déjà arrivé est gardé : il en reste moins
    }).then(function () {
      var la = X.etat === 'la', p = planDuJour();
      if (la && V.prog.libre.ciel === 'reelle') chercheTemps();
      if (!V.racine || !document.body.contains(V.racine) || !enEurope()) return;
      if (V.vue === 'plan') montre(true);
      else if (V.vue === 'accueil' && V.onglet === 'libre') { if (la && E.saute && !complet(p)) { E.saute = false; ouvrePlan(); } else montre(true); }
      else if (V.vue === 'accueil' && V.onglet === 'reglages') majEurope();
      if (la && oui) { son('notify'); vibre('success'); }
    });
  }
  function veilleFlou(c) { if (c.avif) c.avif().then(function (oui) { X.flou = !oui; }); }
  function motFlou() { return X.flou ? '<p class="hint">Ce téléphone ne lit pas les photos les plus fines\u00a0: vu de près, le sol y sera moins net.</p>' : ''; }
  function majInvitation() {
    var r = V.racine, j = r && r.querySelector('.az-invite .az-jauge'), t = r && r.querySelector('.az-invite .az-etat'), o = r && r.querySelector('.az-invite .az-octets');
    if (!j) return;
    j.firstChild.style.transform = 'scaleX(' + X.part.toFixed(3) + ')';
    j.setAttribute('aria-valuenow', String(Math.round(X.part * 100)));
    if (t && t.textContent !== X.txt) t.textContent = X.txt;
    if (o) o.textContent = X.total ? mo(X.recu) + ' sur ' + mo(X.total) : Math.round(X.part * 100) + '\u00a0%';
  }
  /* le paysage le long de la route (en balade : autour du départ) : demandé au calme, une fois par route */
  var attente = 0;
  function routeDe(r) { return r.vol ? [r.vol.depart].concat(r.vol.points) : pointsDe(planDuJour()); }
  function pese() {
    var r = calcule(), c = laBase() && GG.sim.europe.charge, cle = CALCUL.cle, route;
    if (!r || r.refus || !c.poids || X.cle === cle) return;
    X.cle = cle; X.route = -1; route = routeDe(r);
    clearTimeout(attente);
    attente = setTimeout(function () {
      c.poids({ route: route, rayon: RAYON }).then(function (q) {
        if (X.cle !== cle) return;
        X.route = q.route; X.routeManque = q.routeManquants;
        majRoute();
        if (GG.sim.charge.sourd()) poids().catch(function () {});          // le réseau est peut-être revenu sans que le téléphone le dise
      }, function () { if (X.cle === cle) X.cle = ''; });
    }, 300);
  }
  function majRoute() { if (V.racine) [].forEach.call(V.racine.querySelectorAll('.az-eu-poids'), function (b) { b.innerHTML = poidsRoute(); }); }
  /* garde d’avance : la route du plan, ou l’Europe entière (cle : 'tient' ou 'tout') */
  function gardeEurope(cle) {
    var c = sim('europe') && GG.sim.europe.charge, r = calcule(), t, vu = 0, maj = cle === 'tout' ? majEurope : majRoute, o;
    if (!c || X[cle] || cle === 'tient' && (!r || r.refus)) return;
    t = X[cle] = { nom: nomVol(planDuJour()), part: 0, recu: 0, total: 0, stop: typeof AbortController !== 'undefined' ? new AbortController() : null };
    X.avis = '';
    o = { signal: t.stop && t.stop.signal, progres: function (p, txt, q) { t.part = p; if (q) { t.recu = q.octets; t.total = q.total; } if (Date.now() - vu > 200) { vu = Date.now(); maj(); } } };
    if (cle === 'tout') o.force = true; else { o.route = routeDe(r); o.rayon = RAYON; }
    maj();
    (cle === 'tout' ? c.toutGarder(o) : c.garderRoute(o)).then(function () { son('notify'); }, function (e) { if (!e || e.code !== 'annule') X.avis = e && e.code ? e.message : 'Le téléchargement s’est interrompu. Réessayez dans un moment.'; }).then(function () {
      X[cle] = null; X.cle = '';
      maj(); pese(); if (cle === 'tout') placeEurope();
    });
  }

  /* ---------- morceaux ---------- */
  /* le code que l’on lit sur les billets, sinon celui des pilotes ; un petit terrain sans vrai code n’en a pas */
  function codeDe(A) { return !A ? '' : A.iata || (/^[A-Z][A-Z0-9]{3}$/.test(A.id) ? A.id : ''); }
  /* un vol laissé en route : js/sim/avion-jeu.js le note toutes les vingt secondes ; il se reprend pendant deux jours */
  function aReprendre() {
    var s = null, c;
    try { s = JSON.parse(root.localStorage.getItem('gg-avion-vol') || 'null'); } catch (e) {}
    c = s && s.v === 1 && s.cible;
    return c && c.europe && AVIONS[c.avion] && s.quand <= Date.now() + 6e4 && Date.now() - s.quand < 1728e5 ? s : null;
  }
  /* un vol sans destination n’a pas de « il restait » : on dit où il s’est arrêté */
  function ouEstIl(s) {
    var q = (s.passages || []).slice(-1)[0], B = laBase(), n = q && isFinite(q.x) && isFinite(q.z) && B && sim('navigation') ? GG.sim.navigation.survol(B, q.x, q.z) : '';
    return n ? n.replace(/^Près/, 'près') : 'un vol vous attend';
  }
  function reprise() {
    var s = aReprendre();
    return !s ? '' : '<section class="az-conseil az-reprise"><b>' + esc(coupe(String(s.cible.nom || 'Votre vol'), 40)) + '</b><p>' + AVIONS[s.cible.avion].nom + ' · ' + (isFinite(s.reste) && s.reste > 0 ? 'il restait ' + distance(+s.reste) : esc(ouEstIl(s))) + '</p>' + (enEurope() && !laBase() ? raison(V.erreur) : '') +
      '<div><button type="button" class="btn primary" data-a="reprend">Reprendre ce vol</button><button type="button" class="btn link" data-a="oublie">L’oublier</button></div></section>';
  }

  /* l’Europe en papier découpé, le temps de l’avoir pour de vrai. 1 unité = 10 km, coin nord-ouest (-2 620, -3 020) km ; Natural Earth, domaine public */
  var CONTOUR = 'M91 456l59 8 60 4 60-1 59-5 59-10 59-14 75-26-5-5 1-4 9 8 14-6 0-5 2 4 17-8 0-196-2-2 1-3-1-9 2-3 0-27-106-156-46 0-5 13 6 7-2 4-15 0 0 5 5 2 4 0 2 3-2 3-6 0-9-2-6-9-1-6-15-8 11 1 19-2 6-6 2-5-108 1-2 9-10 14 1 3-6 12-3 18-4 3-8 16-5 1-2 6-6 2-1 4-8 6-1 4 2 19 0 10 4 0 0 3-2 0 1 5 7 5 6 0 16-16 3 3 1 8 6 10 7 9-2 3 3 6 0 4 9-1 0-7 9-3 2-11-1-18 7-7 2-3-1-1 2-4-8-8-4-1-2-9 1-2 0-6-1-2 2-3 2-7 9-10 3-8-3-4 1-7 4-6 8-2 5 2 2 5-4 4-6 20-4 2-1 6 6 12 2 12 6 1 1 4 3-2 1 3 26-17 6 3 3-1 2 2-4 1-1 3-4 1 0 5-14 1-10 8 4 9 4 0 3 11-4 5-8-7-5 3-2 9 4 16-2 5-4 2-2 6-4 1-2-2 1-1-5-1-22 14-12-4-7 6-3 0 0-4-6 0-5-7 0-5 4-8 4-2-1-2-4-1 1-13-6 7-5 1-3 6 1 12 3 2 3 10-2 1 2 2 0 3-2 1-1 3-7 0-2 3-8 0-7 5-5 13 1 2-4 1-1 2-12 5-2 9-9 4-2 4-8-1-1-3-4 0 1 12-8 0-4-3-11 2 2 4-2 1 2 3 14 5 4 11 5 3 1 8-5 22-6 2-11-3-8 1-10-4-10 0-5-3-13 5 1 6 1 3-2 7 1 8-3 10-6 8-2 5 2 5 3 0 0 2-3 14 10 1 8-1 4 4 3 9 3 2 5-4 7-3 21 1 5-6 8-3 2-7 7-5-4-3-1-6 11-13 0-2 10-4 10-7-2-10 2-4 6-4 18 5 8-7 6-3 6-6 12 4 3 11 6 6 4 0 10 8 4 2 5 0 3 4 3 0 0 2 4-1 2 4 7 2 6 11-3 11 3 0 4-6 0-4 4-3-1-4-6-4 2-8 8 1 5 4 1-5-6-4-18-6 1-5-8 1-6-2-5-5-5-9-10-6-2-5 2-3-3-5 10-5 2 1-2 2 4 7 2-6 2 0 7 9 0 3 8 6 7 0 4 2-2 2 7 1 16 8 1 16 6 3 14 15 6 0-4 6 6 4 2 6 1 1 2-3 4 5 1-5 5 3-6-10 1-1 3 2 2-2-4-5 3-2 5 3 0-1-2-6-11-3 3-5-9-8 0-4 6 1 1 2 3 0-3-1 1-2 4 2-2-4 5 1-5-2-2-2 10-6 13 1-1 3 1 9 6-2 0 3 3 4-1 2 2 3-5-1 1 4 9 1-1 3 6 4-2 3 7-2-4 4 5 0 2-3 6-1 4 4 4 0 6-4 0-6 5-2 16 3 7-4 6-10 7 0 5-6 1 2-2 5 10 17-2 5 3 28-2 8-14 8-4-1 0 3-4-1 1-2 2 0-3-1-3 2-5 0-16 15-23 0-9 1-6 3-5-4-15 1-3-4-15 0-12 11-1 5 4 7-1 4-3 6-6 2-12-5-22-2-7-10-18-3-10 2-10-3-3-4-2 1-1-2-4 0-2-5 8-13-1-4-6-6 5-8-1-2-5 4-2-5-5-1-15 6-5-2-4 2-5-1-10 5-5-3-9 0-11 4-12 0-30 15-8-1-1-3-4 2-11-1-5-3-2-6-5 1-11 20-16 6-8 6-2 5-6 7-2 8 2 4-1 3zM428 275l3-4-2-13 5-3-3-10 4-3 2-8 4-3 4 3 6 0 8-3-5 10 8 0 2 6 2 1 3-2 8-11 5-2 2-2 20 2 12 4 15 1 7 8 0 5-7 10-7 1-7 5-14 2-2 2-5-3-6 2-4-2-13 6-6 6-6 9-3 2-14 3-9-1-8-8 2-4zM469 229l3-10 6-4 4-7 10-6 2 0-4 8-4 2 6 3-2 3 0 8-2 2-3-1-1 3-3-1-6 4zM166 228l4 1 7-3 3 2 3-4 3-1 6 2 6-3 10 2 9-5 0-2-5-1 6-7 1-7-4-3-6 1 1-3-2-11-7-7-3-10-2-4-7-1 3-3 0-2 7-12-2-2-11 0 0-4 5-4 1-3-12 0-2 7-3 2 0 7-4 4 5 3-4 13 3-6 3 0 1 4-4 6 1 3 10-1-1 5 5 4-3 8-7 1-4 4 4 0-1 6-8 4 2 4 4-1 5 4 5 0-2 2-7 0zM95 40l0 2 7 2 1 7-3 1-2-1-1 3 8 1 4 6 7 4 21-6 9-7 1-5-6-9 3-2-4 0-3-4-3 4-2-1-3 2-5-4-5 3-2-4-2 5-4 1 0-7-5-7-1 3-3-1-7 6 3 2 6 1 2 2-3 4zM136 204l3 5 4 0 13-5 8 0 3-8 0-11 6-6-4-8-4-1-3-2-6 2-4 4 2 2-2 3-9-1 0 5-2 4 5 4-5 6-1 3-3 0 1 2zM312 363l2 2 14 4 4 3 5 0 1-4-2-4 3-10-16 6-4-2-3 2-2-1zM272 332l3 7 0 12 2 2 2 1 2-3 4 0 1-15-2-6-4-2-5 4zM494 349l3 3 5 0 7-8-2-3 4-6-7 7-6 2 0 2zM274 316l3 8 3 2 2-9-2-9 0 3zM416 369l1 3 8-1 3 2 12-5 1-3-4 2-2-1-12 3-2-2-4 0zM279 166l2 5 3 0 2 5 1-1 1-14-2 0zM279 19l7-3 2-3-4-4 1-4-2 3 0 6zM223 348l6 3 3-5-3-2zM400 335l3-1 14 6-6-6-8-2zM320 139l2 5-1 2 4-6-1-3 1-2-3 0zM272 169l1 4 5 0-1-6zM340 124l2 6 1-4 5-4-3-1z';
  var SEMIS = 'M105 443h0m16-12h0m1-82h0m6 62h0m2-89h0m0 118h0m5-135h0m5 144h0m6-62h0m1-191h0m2 172h0m4 40h0m7-30h0m6-187h0m6 145h0m1-89h0m7-78h0m2 232h0m11-207h0m1 130h0m1 68h0m2-30h0m1-13h0m1-60h0m5-73h0m11 87h0m5 26h0m5-86h0m1 106h0m1-130h0m2 60h0m1 102h0m9-159h0m1-16h0m1-90h0m3 164h0m2 25h0m5-69h0m3 166h0m3-180h0m4 163h0m1-127h0m5-91h0m1 64h0m2-153h0m2 300h0m1-99h0m1-76h0m0-88h0m0 130h0m1-55h0m9-47h0m4 157h0m1-134h0m1 115h0m2-68h0m1 34h0m0 129h0m7-175h0m1 77h0m1 131h0m3-90h0m3-93h0m6-110h0m2 152h0m1 90h0m5-100h0m5 159h0m2-172h0m0 26h0m4 112h0m4-158h0m4-60h0m2 181h0m0-25h0m7-73h0m1-54h0m1-95h0m1 204h0m1 21h0m2-186h0m7 21h0m0 56h0m1 60h0m3 38h0m2-50h0m6 35h0m8-203h0m7 163h0m1-95h0m3 129h0m1 122h0m1-98h0m13 87h0m0-137h0m0 43h0m3 33h0m9 26h0m1-134h0m4 50h0m2-21h0m5 54h0m5 13h0m3-36h0m4-173h0m2-26h0m5 253h0m8-43h0m2 100h0m12-70h0m0-237h0m1 308h0m4-112h0m5 24h0m3 84h0m10-99h0m7 41h0m2 61h0m4-85h0m5 120h0m3-272h0';
  function dessinEurope() {
    return '<svg class="az-eu-svg" viewBox="92 128 384 230" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path class="az-eu-terre" d="' + CONTOUR + '" fill="#d5e6ad" stroke="#fbf7e6" stroke-width="1.6" stroke-linejoin="round"/>' +
      '<path d="' + SEMIS + '" fill="none" stroke="#2c6fc4" stroke-width="3.2" stroke-linecap="round" opacity=".55"/>' +
      [[204, 216, 225, 243, 305, 319], [262, 302, 0, 0, 291, 260], [160, 378, 0, 0, 146, 387], [412, 342, 0, 0, 430, 355], [225, 243, 0, 0, 289, 166]].map(function (a) {
        var x = a[4], y = a[5], mx = a[2] || (a[0] + x) / 2 - (y - a[1]) * 0.16, my = a[3] || (a[1] + y) / 2 + (x - a[0]) * 0.16;
        return '<path class="az-route" style="--pas:-12" d="M' + a[0] + ' ' + a[1] + 'Q' + mx.toFixed(0) + ' ' + my.toFixed(0) + ' ' + x + ' ' + y + '" fill="none" stroke="#ff7a2f" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="6 6"/><circle cx="' + a[0] + '" cy="' + a[1] + '" r="4" fill="#fff" stroke="#ff7a2f" stroke-width="2.2"/><circle cx="' + x + '" cy="' + y + '" r="4" fill="#ff7a2f" stroke="#fff" stroke-width="1.8"/>';
      }).join('') + '</svg>';
  }
  function invitation() {
    var p = planDuJour(), h = '<section class="az-invite"><div class="az-invite-im">' + dessinEurope() + '</div><h2>Toute l’Europe sous vos ailes</h2>';
    if (X.etat === 'charge') {
      h += '<p class="az-etat" aria-live="polite">' + esc(X.txt) + '</p><div class="az-jauge grande" role="progressbar" aria-label="Téléchargement" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(X.part * 100) + '"><i style="transform:scaleX(' + X.part.toFixed(3) + ')"></i></div><p class="az-octets">' + (X.total ? mo(X.recu) + ' sur ' + mo(X.total) : '') + '</p>' +
        '<button type="button" class="btn" data-a="eu-stop">Annuler</button>';
    } else if (X.etat === 'manque' || X.etat === 'non') {
      h += '<p>Des milliers d’aéroports, les vrais reliefs, des photos prises du ciel, du cap Nord au Sahara. Touchez un départ, une arrivée, et décollez.</p>' +
        (p ? '<p>Votre plan «\u00a0' + esc(nomVol(p)) + '\u00a0» vous attend.</p>' : '') + '<p class="hint">Chaque vol ajoute ensuite le paysage de sa route.</p>' + motFlou() + '<div class="az-bas">' + raison(X.etat === 'non' && X.erreur || !aReprendre() && V.erreur) + '<button type="button" class="btn big jeu az-go" data-a="eu-prend">' + (X.etat === 'non' ? 'Réessayer' : 'Télécharger l’Europe') + (X.manque > 0 ? '<small>' + mo(X.manque) + ', une seule fois</small>' : '') + '</button></div>';
    } else h += '<p class="az-etat" aria-live="polite">On déplie la carte…</p>';
    return h + '</section>';
  }

  function etiquette(icone, txt) { return '<span>' + icone + '\u00a0' + txt + '</span>'; }
  function chiffres(p, r) {
    var v = r && r.vol, m = v ? v.longueur : p.km * 1000, s = v ? v.duree : m / (AVIONS[V.prog.libre.avion].fiche[0][1] / 3.6) + 300;
    return '<div class="az-puces az-chiffres">' + (m > 0 && p.vers ? etiquette('📏', distance(m)) + etiquette('⏱️', '≈\u00a0' + environ(s)) : '') + (v && v.consomme > 0 && p.vers ? etiquette('⛽', poidsKg(v.consomme)) : '') + '</div>';
  }
  /* ce que le vol téléchargera, et « Garder cette route hors ligne » */
  function poidsRoute() {
    var t = X.tient;
    if (t) return '<p>On garde «\u00a0' + esc(t.nom) + '\u00a0»\u00a0: <b>' + mo(t.recu) + '</b>' + (t.total ? ' sur ' + mo(t.total) : '') + '</p><i class="az-jauge"><i style="transform:scaleX(' + t.part.toFixed(3) + ')"></i></i><button type="button" class="btn small" data-a="eu-tient-stop">Interrompre</button>';
    var h = X.avis ? '<p class="error">' + esc(X.avis) + '</p>' : '';
    if (X.route < 0) return h;
    if (X.routeManque <= 0) return h + '<p class="az-ok">Le paysage de cette route est sur ce téléphone.</p>';
    if (GG.sim.charge.sourd()) return h + '<p>📶 Pas de réseau\u00a0: il manque ≈\u00a0' + mo(X.routeManque) + ' à cette route, le sol y sera moins net.</p>';
    return h + '<p>📶 ≈\u00a0' + mo(X.routeManque) + ' de paysage à télécharger pendant le vol.</p>' + (GG.sim.europe.charge.garderRoute ? '<button type="button" class="btn small" data-a="eu-tient">Garder cette route hors ligne</button>' : '');
  }
  /* ce vol se fait, mais… Un refus, lui, se lit au-dessus de la grande touche (basPlan) */
  function alertes(p, r) {
    var l = r && r.alertes || [], b = conseil(p, r);
    return l.length ? '<div class="az-alertes" role="alert">' + l.slice(0, 4).map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') +
      (b ? '<button type="button" class="btn small" data-a="libre" data-c="avion" data-v="' + b.k + '">Prendre ' + article(b.k) + (b.duree ? '\u00a0: ≈\u00a0' + environ(b.duree) : '') + '</button>' : '') + '</div>' : '';
  }
  function article(k) { return (k === 'cigale' || k === 'comete' ? 'la ' : 'le ') + AVIONS[k].nom; }

  /* la carte résumé, dans Vol libre */
  function cartePlan() {
    var p = planDuJour(), r = calcule(), v = voyageDuPlan(p);
    if (!complet(p)) {
      return '<section class="az-planc"><button type="button" class="az-planc-im" data-a="plan" aria-label="Ouvrir la carte">' + dessinEurope() + '<span class="az-tete-tx"><b>Où allons-nous\u00a0?</b></span></button>' +
        '<p>Touchez un aéroport de départ, un aéroport d’arrivée, et décollez.</p><div class="az-planc-b"><button type="button" class="btn" data-a="plan-hasard">🎲 Au hasard</button></div></section>';
    }
    return '<section class="az-planc"><button type="button" class="az-planc-im" data-a="plan" aria-label="Votre plan de vol\u00a0: ' + esc(nomVol(p)) + '. Voir la carte"><span class="az-vig" data-vig=""></span><span class="az-tete-tx"><small>Votre plan de vol</small><b>' + esc(nomVol(p)) + '</b></span></button>' +
      chiffres(p, r) + (v ? '<p>' + v.txt + '</p>' : '') + alertes(p, r) + '<div class="az-planc-b"><button type="button" class="btn" data-a="plan">Changer le plan</button><button type="button" class="btn" data-a="plan-hasard">🎲 Au hasard</button></div></section>';
  }
  function voyages() {
    var ici = voyageDuPlan(planDuJour());
    return '<h3>Voyages tout prêts</h3><div class="az-chaps az-voyages">' + VOYAGES.map(function (v) {
      return '<button type="button" class="' + (v === ici ? 'on' : '') + '" aria-pressed="' + (v === ici) + '" data-a="voyage" data-v="' + v.id + '"><span class="az-vig" data-vig="' + v.id + '"></span><span class="az-voy"><b>' + v.noms.join('\u00a0→ ') + '</b><small>' + AVIONS[v.avion].nom + ' · ' + environ(v.min * 60) + '</small></span></button>';
    }).join('') + '</div>';
  }

  /* Vol libre, quand on a choisi l’Europe : le plan, les voyages, puis l’avion et le ciel */
  function vueLibreEurope() {
    if (!laBase()) return invitation();
    var l = V.prog.libre, a = AVIONS[l.avion], r = calcule();
    return '<div class="az-deux"><div>' + cartePlan() + voyages() + '</div><div><h3>Votre avion</h3>' + rangAvions() + '<p class="az-genre">' + a.genre + ', ' + vitesse(a.fiche[0][1]) + ' en croisière.</p>' +
      (r && r.depart && r.depart.piste ? bascule('froid', 'Moteurs éteints', 'Vous mettez tout en route vous-même, touche après touche.', l.froid, 'libre') : '') +
      '<h3 class="az-heure">Heure</h3>' + choix('heure', HEURES, l.heure) + '<h3>Temps</h3>' + choix('ciel', CIELS, l.ciel, 'quatre') +
      (l.ciel === 'reelle' ? '<div class="az-vrai" aria-live="polite">' + vraiTemps() + '</div>' : '<h3>Vent</h3>' + choix('vent', VENTS_EUROPE, l.vent, 'quatre')) +
      '<h3>Pilotage</h3>' + aide(true) + '</div></div><div class="az-bas">' + basPlan() + '</div>';
  }

  /* ---------- la page « Plan de vol » ---------- */
  function vuePlan() {
    return '<div class="az-plan' + (E.saisie ? ' cherche' : '') + '"><div class="az-plan-tete"><button type="button" class="az-retour" data-a="retour">Retour</button><div class="az-champ">' +
      '<input type="search" class="az-cherche" placeholder="Chercher une ville" aria-label="Chercher un aéroport par ville, par nom ou par code" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" maxlength="40" value="' + esc(E.cherche) + '">' +
      '<button type="button" data-a="plan-efface" aria-label="Fermer la recherche">✕</button></div></div>' +
      '<div class="az-trouve">' + (E.saisie ? trouve() : '') + '</div>' +
      '<div class="az-plan-carte"><div class="az-toile-z"></div><p class="az-consigne" aria-live="polite">' + consigne() + '</p><div class="az-zoom"><button type="button" data-a="plan-zoom" data-v="1.8" aria-label="Rapprocher">+</button><button type="button" data-a="plan-zoom" data-v="0.5556" aria-label="Éloigner">−</button>' +
      '<button type="button" data-a="plan-cadre" aria-label="Tout voir">⤢</button></div></div>' +
      '<div class="az-plan-corps">' + corpsPlan() + '</div><div class="az-bas">' + basPlan() + '</div></div>';
  }
  function consigne() {
    var p = planDuJour();
    return E.actif === 'de' ? p && p.de ? 'Touchez votre nouveau départ' : 'Touchez votre aéroport de départ' : E.actif === 'vers' ? p && p.vers ? 'Touchez votre nouvelle arrivée' : 'Et maintenant, votre arrivée' : '';
  }
  function corpsPlan() {
    var p = planDuJour(), r = calcule(), B = laBase(), A = E.fiche && B && B.aeroport(E.fiche);
    return boutsPlan(p, r) + (A ? ficheAeroport(A, p, r) : E.lieu ? ficheLieu() : '') + (p ? '' : voyages()) +
      '<h3>Votre avion</h3>' + rangAvions() + (complet(p) ? resumePlan(p, r) : '');
  }
  function boutsPlan(p, r) {
    var sens = { de: r && r.depart && r.depart.piste ? r.depart.sens : '', vers: r && r.destination ? r.destination.sens : '' };
    function un(role, titre) {
      var id = p && p[role];
      return '<button type="button" class="az-bout ' + role + (E.actif === role ? ' actif' : '') + (id ? '' : ' vide') + (id && role === 'de' && p.debut === 'approche' ? ' hors' : '') + '" aria-pressed="' + (E.actif === role) + '" data-a="plan-role" data-v="' + role + '"><small>' + titre + '</small><b>' + (id ? esc(p.noms[role] || id) : 'À choisir') + '</b>' +
        (id ? '<em>' + [codeDe(laBase() && laBase().aeroport(id)), sens[role] && 'piste\u00a0' + sens[role]].filter(Boolean).map(function (t, i, l) { return i < l.length - 1 ? '<span>' + esc(t) + ' · </span>' : esc(t); }).join('') + '</em>' : '') + '</button>';
    }
    return '<div class="az-bouts">' + un('de', 'Départ') + '<button type="button" class="az-inv" data-a="plan-inverse" aria-label="Inverser le départ et l’arrivée"' + (p && p.de && p.vers ? '' : ' disabled') + '>⇄</button>' + un('vers', 'Arrivée') + '</div>' +
      (p && p.par.length ? '<div class="az-etapes"><small>Par</small>' + p.par.map(function (e, i) { return '<button type="button" data-a="plan-ote" data-v="' + i + '" aria-label="Retirer l’étape ' + esc(e.nom || e.aero || i + 1) + '">' + esc(e.nom || e.aero || 'Étape ' + (i + 1)) + '<i>✕</i></button>'; }).join('') + '</div>' : '');
  }
  /* un aéroport : son nom, ce que l’on peut y faire, et toutes ses pistes */
  function ficheAeroport(A, p, r) {
    var B = laBase(), Q = B.pistes(A).slice().sort(function (a, b) { return b.longueur - a.longueur; }), dep = p && p.de === A.id, arr = p && p.vers === A.id, ville = A.ville && A.ville !== A.nom ? A.ville + ', ' : '', pays = B.nomPays(A.pays),
      etape = p ? p.par.map(function (e) { return e.aero; }).indexOf(A.id) : -1, pris = { de: dep && r && r.depart && r.depart.piste ? r.depart.piste + '/' + r.depart.sens : '', vers: arr && r && r.destination ? r.destination.piste + '/' + r.destination.sens : '' }, regarde = E.bout || pris.vers || pris.de;
    function role(k, on, txt) { return '<button type="button" class="' + k + (on ? ' on' : '') + '" aria-pressed="' + !!on + '" data-a="plan-prend" data-c="' + k + '" data-v="' + A.id + '">' + txt + '</button>'; }
    return '<section class="az-aero"><div class="az-aero-t"><div><h3>' + esc(B.titre(A)) + '</h3><p>' + esc(ville + pays) + (Q.length ? ' · ' + hauteur(Q[0].a.y) + ' d’altitude' : '') + '</p></div>' + (codeDe(A) ? '<em>' + esc(codeDe(A)) + (A.iata && /^[A-Z][A-Z0-9]{3}$/.test(A.id) ? '<small>' + esc(A.id) + '</small>' : '') + '</em>' : '') +
      '<button type="button" class="az-x" data-a="plan-ferme" aria-label="Fermer cette fiche">✕</button></div>' +
      '<div class="az-aero-b">' + role('de', dep, dep ? '✓ Départ' : 'Partir d’ici') + role('vers', arr && p.debut !== 'approche', arr && p.debut !== 'approche' ? '✓ Arrivée' : 'Arriver ici') +
      '<button type="button" class="ils' + (arr && p.debut === 'approche' ? ' on' : '') + '" aria-pressed="' + !!(arr && p.debut === 'approche') + '" data-a="plan-ils" data-v="' + A.id + '">M’y poser à l’ILS</button>' +
      (etape >= 0 ? boutonOte(etape) : p && p.de && !dep && !arr ? '<button type="button" data-a="plan-par" data-v="' + A.id + '">Passer par ici</button>' : '') + '</div>' +
      '<ul class="az-pistes">' + Q.map(function (q) { return lignePiste(q, regarde, pris); }).join('') + '</ul>' +
      voisins('Juste à côté', E.autres) + '</section>';
  }
  function voisins(txt, ids) {
    var B = laBase();
    return ids.length ? '<p class="az-autres">' + txt + '\u00a0: ' + ids.map(function (id) { return '<button type="button" data-a="aero" data-v="' + esc(id) + '">' + esc(coupe(B.titre(B.aeroport(id)), 28)) + '</button>'; }).join('') + '</p>' : '';
  }
  function penteDe(q, s) { return q.pentes ? q.pentes[s] : q.longueur < 800 ? 4 : 3; }
  function lignePiste(q, regarde, pris) {
    var N = sim('navigation'), av = V.prog.libre.avion, o = { vent: meteoLibre().vent, realiste: V.prog.reglages.assistance === 'realiste' }, u = N ? [N.utilisable(av, q, 0, o), N.utilisable(av, q, 1, o)] : null, i;
    function bout(s) {
      var id = q.id + '/' + q.noms[s], pente = penteDe(q, s), on = id === regarde;
      return '<button type="button" class="az-bt' + (on ? ' on' : '') + (id === pris.de ? ' de' : '') + (id === pris.vers ? ' vers' : '') + (pente ? '' : ' barre') + '" aria-pressed="' + on + '" data-a="plan-bout" data-v="' + esc(id) + '"><b>' + esc(q.noms[s]) + '</b><small>' + (pente ? 'ILS' + (pente > 3.05 ? ' ' + String(Math.round(pente * 10) / 10).replace('.', ',') + '°' : '') : 'barré par le relief') + '</small></button>';
    }
    i = regarde === q.id + '/' + q.noms[0] ? 0 : regarde === q.id + '/' + q.noms[1] ? 1 : -1;
    return '<li' + (u && !u[0].ok && !u[1].ok ? ' class="courte"' : '') + '>' + bout(0) + '<span class="az-ruban ' + q.surface + '"><b>' + points(Math.round(q.longueur)) + '\u00a0m</b><small>' + (SURFACES[q.surface] || '') + '</small></span>' + bout(1) +
      (u && !u[0].ok && !u[1].ok && u[0].raison ? '<p>' + esc(u[0].raison) + '</p>' : '') +
      (i >= 0 && penteDe(q, i) && N ? '<p class="az-freq">Guidage ILS ' + esc(q.noms[i]) + '\u00a0: ' + N.frequence(q.id, q.noms[i]) + '\u00a0MHz, pente de ' + String(Math.round(penteDe(q, i) * 10) / 10).replace('.', ',') + '°</p>' : '') + '</li>';
  }
  /* un endroit de la carte sans aéroport : les trois plus proches, et la route peut y passer, ou n’y plus passer (q.etape : son rang dans le plan, ou -1) */
  function ficheLieu() {
    var q = E.lieu, la = q.etape >= 0, p = planDuJour();
    return '<section class="az-aero lieu"><div class="az-aero-t"><div><h3>' + esc(q.nom || (la ? 'Étape ' + (q.etape + 1) : 'Ce coin de carte')) + '</h3><p>' + (la ? 'Votre route passe ici.' : 'Pas d’aéroport juste ici.') + '</p></div><button type="button" class="az-x" data-a="plan-ferme" aria-label="Fermer cette fiche">✕</button></div>' +
      (la ? '' : voisins('Les plus proches', laBase().pres(q.x, q.z, 15e4, 200).filter(function (v) { return v.a.ligne || v.a.genre; }).slice(0, 3).map(function (v) { return v.a.id; }))) +
      (la || p && p.de ? '<div class="az-aero-b">' + (la ? boutonOte(q.etape) : '<button type="button" data-a="plan-par" data-v="">Faire passer la route par ici</button>') + '</div>' : '') + '</section>';
  }
  function boutonOte(k) { return '<button type="button" data-a="plan-ote" data-v="' + k + '">Ne plus y passer</button>'; }
  /* ce que le nord du quadrillage doit au vrai nord, là où l’on commence le vol : le vent s’annonce comme au poste de pilotage */
  function nordIci() { var B = laBase(), id = lieuTemps(), A = id && B && B.aeroport(id); return A ? GG.sim.europe.nord(A.x, A.z) : 0; }
  /* l’entrée de piste où l’on se pose */
  function seuil(a) { var q = laBase().piste(a.piste); return q.noms.indexOf(a.sens) ? q.b : q.a; }
  function resumePlan(p, r) {
    var debuts = [['piste', 'Sur la piste'], ['vol', 'En vol'], ['approche', 'En approche']].filter(function (d) { return p.de ? p.vers || d[0] !== 'approche' : d[0] === 'approche'; }), m = meteoLibre(), v = voyageDuPlan(p), d = r && r.depart || {}, a = r && r.destination, q = r && !r.refus && plusVite(p, r), b = conseil(p, r);
    return '<section class="az-resume">' + alertes(p, r) + chiffres(p, r) + (q && !(b && b.k === q.k) ? '<button type="button" class="btn small az-vite" data-a="libre" data-c="avion" data-v="' + q.k + '">' + majuscule(article(q.k)) + ' le fait en ' + environ(q.duree) + '</button>' : '') + (v ? '<p>' + v.txt + '</p>' : p.vers ? '' : '<p>Sans arrivée, vous vous promenez où bon vous semble.</p>') +
      '<h3>Où commence le vol\u00a0?</h3>' + (debuts.length > 1 ? segments('debut', debuts, p.debut, 'plan-debut') : '') +
      (r && r.refus ? '' : '<p class="az-debut">' + (p.debut === 'approche' ? (a ? 'En finale, à ' + distance(ecart(d, seuil(a))) + ' de la piste\u00a0' + esc(a.sens) : 'En finale') + ', guidé par son ILS.' : p.debut === 'vol' ? p.vers && p.vers !== p.de ? 'Déjà en l’air, juste après ' + esc(p.noms.de) + ', cap sur ' + esc(p.noms.vers) + '.' : 'Déjà en l’air, au-dessus ' + esc(deVille(p.noms.de)) + '.' :
        'Aligné sur la piste' + (d.sens ? '\u00a0' + esc(d.sens) : '') + (V.prog.libre.froid && d.piste ? ', moteurs éteints\u00a0: à vous de tout mettre en route.' : ', moteurs en marche\u00a0: gaz à fond, et c’est parti.')) + '</p>') +
      '<div class="az-quand">' + (V.prog.libre.ciel === 'reelle' ? '<div class="az-vrai" aria-live="polite">' + vraiTemps() + '</div>' : '<p>' + cielIc(m, heureLibre(V.prog.libre.heure)) + ' ' + esc(m.nom) + ', ' + heureTxt(heureLibre(V.prog.libre.heure)) + '<br>' + ventTxt(m.vent, nordIci()) + '</p>') +
      '<button type="button" class="btn small" data-a="plan-ciel" aria-label="Changer l’heure ou le temps">Changer</button></div>' +
      '<div class="az-eu-poids" aria-live="polite">' + poidsRoute() + '</div></section>';
  }
  /* pourquoi l’on ne part pas : juste au-dessus de la touche que l’on vient d’essayer, sur un fond plein, car la page défile dessous */
  function raison(t) { return t ? '<p class="az-bas-tx non" role="alert">' + esc(t) + '</p>' : ''; }
  /* la grande touche : décoller ; sinon la carte, ou l’avion qu’il faut. Un vol qui n’a pas pu partir dit sa raison avant celle du plan */
  function basPlan() {
    var p = planDuJour(), r = calcule(), ici = V.vue === 'plan', non = r && r.refus || '', q = non ? issue(p) : null, dit = raison(V.erreur || non);
    function touche(action, txt, avion) { return '<button type="button" class="btn big jeu az-go' + (txt.length > 24 ? ' long' : '') + '" data-a="' + action + '"' + (avion ? ' data-c="avion" data-v="' + avion + '"' : '') + '>' + txt + '</button>'; }
    if (!complet(p)) return dit + (ici ? '' : touche('plan', 'Choisir sur la carte'));      // sur la page du plan, la carte dit déjà quoi toucher
    if (non) return dit + (!q ? touche('plan-hasard', 'Un vol au hasard') : q.q ? touche('plan-issue', esc(q.dit)) : touche('libre', 'Prendre ' + article(q.k), q.k));
    if (ici && !dit) dit = '<p class="az-bas-tx"><b>' + esc(nomVol(p)) + '</b>' + (r && r.vol && p.debut !== 'approche' ? '<span>' + distance(r.vol.longueur) + ' · ≈\u00a0' + environ(r.vol.duree) + '</span>' : '') + '</p>';
    return dit + touche('decoller', p.debut === 'approche' ? 'Commencer l’approche' : p.debut === 'vol' ? 'Prendre les commandes' : 'Décoller');
  }

  /* --- la recherche : par ville, par nom, par code. Un pays, une ville sans aéroport, une île, un sommet : les aéroports qui vont avec --- */
  var MOTS = null, CONNUES = ['Paris', 'Londres', 'Rome', 'Barcelone', 'Athènes', 'Berlin', 'Lisbonne', 'Genève', 'Stockholm', 'Marrakech', 'Istanbul', 'Islande'];
  /* ce que la base ne connaît pas sous ce nom : une région mène aux aéroports de ligne qui entourent cette ville, un autre nom de pays à ce pays */
  var AILLEURS = 'Angleterre:Londres|Écosse:Édimbourg|Pays de Galles:Cardiff|Grande-Bretagne:Royaume-Uni|Hollande:Pays-Bas|République tchèque:Tchéquie|Bretagne:Lorient|Normandie:Caen|Alsace:Strasbourg|Bourgogne:Dijon|Savoie:Chambéry|' +
    'Haute-Savoie:Annecy|Flandre:Bruges|Limousin:Limoges|Toscane:Florence|Sicile:Palerme|Sardaigne:Nuoro|Andalousie:Séville|Catalogne:Barcelone|Algarve:Faro|Bavière:Munich|Tyrol:Innsbruck|Cornouailles:Newquay|Laponie:Rovaniemi|' +
    'Île-de-France:Paris|Vatican:Rome|Monte-Carlo:Monaco|Disneyland:Paris|Legoland:Billund';
  function region(t) { return AILLEURS.split('|').map(function (r) { return r.split(':'); }).filter(function (r) { var n = simplifie(r[0]); return n === t || n + 's' === t; })[0] || null; }
  function lesMots() {
    var B = laBase(), v = B.villes, q = B.reperes, k;
    if (!MOTS) { for (MOTS = [], k = 0; k < v.n; k++) MOTS.push(simplifie(v.nom(k))); for (k = 0; k < q.n; k++) MOTS.push(q.genre[k] === 3 ? '' : simplifie(q.nom(k))); }
    return MOTS;
  }
  /* l’endroit le plus connu de ce nom : { nom, x, z, exact }, ou null. MOTS : les villes, puis les repères de la carte (sauf les mers), sans accents */
  function endroit(t) {
    var B = laBase(), v = B.villes, q = B.reperes, k, n, m, note, mieux = -1, haut = 0;
    lesMots();
    for (k = 0; k < MOTS.length; k++) {
      m = MOTS[k]; if (m.indexOf(t) === -1) continue;
      n = k - v.n;                                                    // à nom égal, le plus grand d’abord, un massif avant une île
      note = (m === t ? 40 : n >= 0 && (' ' + m + ' ').indexOf(' ' + t + ' ') !== -1 ? 20 : m.indexOf(t) === 0 ? 10 : -9) - (n < 0 ? v.rang[k] : (q.genre[n] === 4 ? 0 : 2) + q.rang[n]) / 10;
      if (note > haut) { haut = note; mieux = k; }
    }
    if (mieux < 0) return null;
    n = mieux - v.n;
    return n < 0 ? { nom: v.nom(mieux), x: v.x[mieux], z: v.z[mieux], exact: haut > 30 } : { nom: q.nom(n), x: q.x[n], z: q.z[n], exact: haut > 12 };
  }
  function lePays(t) { var P = laBase().pays, k; for (k = 0; k < P.n; k++) if (t.length > 3 && simplifie(P.nom(k)).indexOf(t) === 0) return P.code(k); return ''; }
  function simplifie(t) { return GG.sim.europe.simple(t); }
  /* une lettre de trop, de moins, changée, ou deux inversées : l’endroit connu le plus proche de ce mot, à une lettre près, à deux s’il est long ; une lettre
     doublée à tort, ou l’inverse, ne compte que pour moitié. '' : rien d’assez proche, ou le mot n’est que le début d’un nom */
  function presque(t) {
    var v = laBase().villes, q = laBase().reperes, nu = simples(t), m = nu.length > 6 ? 2 : nu.length > 3 ? 1 : 0, note = 9, rep = '', k, d, n, rang;
    for (lesMots(), k = 0; m && k < MOTS.length; k++) {
      n = MOTS[k]; rang = k < v.n ? v.rang[k] : q.genre[k - v.n] === 1 ? q.rang[k - v.n] : 9;        // les villes et les îles
      if (rang > 4 || n.charAt(0) !== t.charAt(0) && n.charAt(1) !== t.charAt(1)) continue;
      if (n.indexOf(t) === 0) d = 0;
      else { if (t.indexOf(' ') < 0) n = n.split(' ')[0]; d = lettres(nu, simples(n), m) || (n === t ? 0 : 0.5); }
      if (d <= m && d + rang / 4 < note) { note = d + rang / 4; rep = !d ? '' : k < v.n ? v.nom(k) : q.nom(k - v.n); }
    }
    return rep;
  }
  function simples(t) { return t.replace(/(.)\1+/g, '$1'); }
  /* combien de lettres séparent ces deux mots ; plus de m : m + 1 */
  function lettres(a, b, m) {
    var avant = null, p = [], c, i, j, x, moins;
    if (Math.abs(a.length - b.length) > m) return m + 1;
    for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) {
      c = [i]; moins = i;
      for (j = 1; j <= b.length; j++) {
        x = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
        if (avant && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) x = Math.min(x, avant[j - 2] + 1);
        c[j] = x; if (x < moins) moins = x;
      }
      if (moins > m) return m + 1;
      avant = p; p = c;
    }
    return p[b.length];
  }
  /* tout ce qui nomme un aéroport, sans accents, entre deux espaces */
  function nomsDe(A) { var B = laBase(); return ' ' + simplifie([B.titre(A), A.ville, B.nomPays(A.pays), A.iata, A.id].join(' ')) + ' '; }
  /* plusieurs mots (« Moscou Domodedovo », « aéroport de Nice », « Genève Suisse ») : les aéroports qui les portent tous */
  function parMots(t) {
    var A = laBase().aeroports, m = t.split(' ').filter(function (w) { return !/^(aeroport|aerodrome|airport|de|du|des|d|la|le|les|l)$/.test(w); });
    if (!lesMots().titres) MOTS.titres = A.map(nomsDe);
    return A.filter(function (a, i) { return m.length && m.every(function (w) { return MOTS.titres[i].indexOf(' ' + w) !== -1; }); }).slice(0, 12);
  }
  /* mot : ce que l’on cherche (sans lui, ce que le joueur a écrit). liste : ce qui porte ce nom ; autour : { titre, liste: [{ a, d }], avant (il passe devant) } */
  function resultats(mot) {
    var B = laBase(), t = simplifie(mot || E.cherche).replace(/(^| )st(e?) /g, '$1saint$2 '), L, q, p, r, o = { liste: [], autour: null }, plusieurs = t.indexOf(' ') > 0;
    if (!B || !t) return o;
    o.liste = L = B.chercher(t, 12);
    if (t.length < 3) return o;
    function groupe(titre, avant, l, n) { // le même aéroport n’est jamais dit deux fois
      if (!avant) l = l.filter(function (u) { return L.indexOf(u.a) === -1; });
      o.autour = { titre: titre, avant: avant, liste: l = l.slice(0, n) };
      if (avant) o.liste = L.filter(function (a) { return !l.some(function (u) { return u.a === a; }); });
      return o;
    }
    r = region(t); if (r) t = simplifie(r[1]);
    p = lePays(t); q = !p ? [] : B.aeroports.filter(function (a) { return a.pays === p; }).map(function (a) { return { a: a }; });
    if (q.length) return groupe(B.nomPays(p), !!r || simplifie(B.nomPays(p)) === t, q, 8);
    if (!r && !L.length && plusieurs && (q = parMots(t)).length) { o.liste = q; return o; }
    q = endroit(t);
    if (r && q) return groupe(r[0], true, B.pres(q.x, q.z, 200000).filter(function (u) { return u.a.ligne; }), 6);
    p = q && q.exact && !L.some(function (a) { return ecart(a, q) < 6e4; });                       // Monaco : on y pense avant Munich
    if (q && (p || L.length < 4)) groupe(q.nom + ', aux alentours', p, B.pres(q.x, q.z, 150000).filter(function (u) { return u.a.genre > 0 || u.a.ligne || u.d < 25000; }), 5);
    /* un nom juste, ou le début d’un nom (« Berlin B… », « EuroA… ») : rien à redire */
    if (mot || q && q.exact || L.some(function (A) { var n = nomsDe(A), i = n.indexOf(' ' + t); return n.indexOf(' ' + t + ' ') !== -1 || A.ligne && (i === 0 || i > 0 && plusieurs); })) return o;
    r = presque(t);
    if (r) { q = resultats(r); groupe('Vouliez-vous dire ' + r + '\u00a0?', true, q.liste.map(function (a) { return { a: a }; }).concat(q.autour ? q.autour.liste : []), 5); }
    return o;
  }
  function trouve() {
    var B = laBase(), o = resultats(), h, d;
    function un(A, d) {
      var Q = B.pistes(A), l = Math.round(Math.max.apply(null, Q.map(function (q) { return q.longueur; }).concat(0)));
      return '<button type="button" class="az-ligne az-res" data-a="aero" data-v="' + A.id + '"><em>' + (esc(codeDe(A)) || '🛩️') + '</em><span><b>' + esc(B.titre(A)) + '</b><small>' + esc((A.ville && A.ville !== A.nom ? A.ville + ', ' : '') + B.nomPays(A.pays)) + (d == null ? '' : ' · à ' + distance(d)) + ' · ' + (Q.length > 1 ? Q.length + '\u00a0pistes, ' : '') + points(l) + '\u00a0m</small></span></button>';
    }
    if (!B) return '';
    if (!simplifie(E.cherche)) return '<p class="az-conseil">Écrivez une ville, un aéroport, ou son code. Par exemple\u00a0:</p><div class="az-mots">' + CONNUES.map(function (t) { return '<button type="button" data-a="plan-mot" data-v="' + t + '">' + t + '</button>'; }).join('') + '</div>';
    h = o.liste.map(function (A) { return un(A); }).join('');
    if (o.autour && o.autour.liste.length) { d = '<h3>' + esc(o.autour.titre) + '</h3>' + o.autour.liste.map(function (q) { return un(q.a, q.d); }).join(''); h = o.autour.avant ? d + (h && '<h3>Et aussi</h3>') + h : h + d; }
    return h || '<p class="az-conseil">Aucun aéroport à ce nom en Europe. Essayez la grande ville d’à côté.</p>';
  }
  function saisie(oui) { // le champ s’ouvre : la carte s’efface, les réponses viennent juste dessous, au-dessus du clavier
    var c = V.racine && V.racine.querySelector('.az-plan'), i = c && c.querySelector('.az-cherche');
    if (!c) return;
    E.saisie = oui;
    c.classList.toggle('cherche', oui);
    document.body.classList.toggle('az-saisie', oui);
    if (oui) { c.querySelector('.az-trouve').innerHTML = trouve(); root.scrollTo(0, 0); } else { E.cherche = i.value = ''; c.querySelector('.az-trouve').innerHTML = ''; i.blur(); if (E.carte) E.carte.taille(); }
  }

  /* --- la carte : une seule toile, gardée d’une visite à l’autre --- */
  function poseCarte() {
    var z = V.racine.querySelector('.az-toile-z'), B = laBase(), C = sim('carte'), neuve = !E.carte, t;
    if (!z) return;
    if (!B || !C) { z.innerHTML = '<p>' + (X.etat === 'cherche' ? 'On déplie la carte…' : 'La carte manque à l’appel. Cherchez une ville par son nom, ou choisissez un voyage.') + '</p>'; return; }
    if (neuve) {
      E.boite = document.createElement('div'); E.boite.className = 'az-toile';
      t = document.createElement('canvas');
      t.setAttribute('role', 'img'); t.setAttribute('aria-label', 'Carte de l’Europe. La recherche par ville donne les mêmes aéroports.');
      E.boite.appendChild(t);
    }
    z.appendChild(E.boite);
    if (neuve) {
      try { E.carte = C.creer({ toile: t, base: B, charge: GG.sim.europe.charge, choisir: touche, marges: { h: 54, d: 60, b: 8, g: 8 } }); } catch (x) { console.error(x); E.boite = null; z.innerHTML = '<p>La carte ne s’ouvre pas sur ce téléphone. Cherchez une ville par son nom.</p>'; return; }
      E.carte.geler(true);
    } else E.carte.taille();
    majCarte();
    /* gelée, elle se pose d’un coup au bon endroit : tant qu’elle glisse, un doigt l’arrête, et le premier aéroport touché ne compterait pas */
    if (neuve && E.vue && !E.recadre) E.carte.vue(E.vue); else if (neuve || E.recadre) cadre();
    E.carte.geler(false);
  }
  function rangeCarte() { if (E.boite && E.boite.parentNode) { enChemin(); E.carte.geler(true); E.boite.parentNode.removeChild(E.boite); } }
  /* la page se quitte avant que la carte soit arrivée sur la route, ou sans que personne l’ait bougée : au retour, toute la route se verra, même si le téléphone a tourné */
  function enChemin() { if (Date.now() - E.cadree < 2000 || E.carte.cadree && E.carte.cadree()) E.recadre = true; }
  function majCarte() {
    var p = planDuJour(), r = calcule(), d = r && r.destination;
    if (!E.carte) return;
    E.carte.maj({ plan: r && r.vol || p, choisi: E.fiche || null, depart: p && p.de || null, arrivee: p && p.vers || null, sens: E.bout || (d ? d.piste + '/' + d.sens : null), avion: V.prog.libre.avion });
    voile();
  }
  /* la consigne et les boutons posés sur la carte : les noms les évitent. À ne redire que s’ils ont bougé */
  function voile() {
    var z = E.boite.getBoundingClientRect(), L = [].map.call(V.racine.querySelectorAll('.az-consigne, .az-zoom'), function (e) { var q = e.getBoundingClientRect(); return { x: Math.round(q.left - z.left), y: Math.round(q.top - z.top), l: Math.round(q.width), h: Math.round(q.height) }; }).filter(function (q) { return q.h > 0; }), cle = JSON.stringify(L);
    if (z.width && cle !== E.voiles) { E.voiles = cle; E.carte.maj({ voiles: L }); }
  }
  /* toute la route, ou toute l’approche ; un seul aéroport : ce qui l’entoure ; sans plan, ce que cet avion a envie de voir : la France et ses voisins, ou l’Europe de l’Ouest */
  function cadre() {
    var p = planDuJour(), r = p && calcule(), loin = V.prog.libre.avion === 'comete' || V.prog.libre.avion === 'zenith', M = { h: consigne() ? 54 : 8, d: 60, b: 8, g: 8 }, bord = 0,
      L = !p ? [] : p.debut === 'approche' && r && r.destination ? [r.depart, seuil(r.destination), laBase().aeroport(p.vers)] : pointsDe(p).concat(r && r.vol ? r.vol.points : []);      // la route, détours compris
    E.recadre = false;
    if (!E.carte) return;
    if (L.length > 1) L = aere(L, M);
    else if (L.length) { L = autour(L[0], p.debut === 'approche' ? 4e4 : loin ? 6e5 : 25e4); bord = 20; }
    else L = loin ? [{ x: -1.25e6, z: -1.35e6 }, { x: 9e5, z: 6e5 }] : [{ x: -9e5, z: -8.5e5 }, { x: 2.6e5, z: 2e5 }];
    E.carte.maj({ marges: M });
    E.carte.cadrer(L, bord); E.cadree = Date.now();
  }
  /* de l’air autour de la route : 48 pixels en haut (une épingle en fait 42), 16 en bas, 30 de chaque côté. M : ce que la page couvre de la carte */
  function aere(L, M) {
    function bout(cle, f) { return f.apply(null, L.map(function (q) { return q[cle]; })); }
    var x0 = bout('x', Math.min), x1 = bout('x', Math.max), z0 = bout('z', Math.min), z1 = bout('z', Math.max),
      m = Math.max((x1 - x0) / Math.max(40, E.boite.clientWidth - M.g - M.d - 60), (z1 - z0) / Math.max(40, E.boite.clientHeight - M.h - M.b - 64));      // mètres par pixel
    return [{ x: x0 - 30 * m, z: z0 - 48 * m }, { x: x1 + 30 * m, z: z1 + 16 * m }];
  }
  /* le téléphone a tourné : tant que le joueur n’a pas bougé la carte, elle se recadre toute seule, et l’on refait la place des épingles */
  function retaille() {
    if (!E.carte) return;
    var m = E.carte.vue().mpp;
    E.carte.taille(); voile();
    if (E.carte.vue().mpp !== m) cadre();
  }
  /* avant un vol, la mémoire va au simulateur */
  function fermeCarte() {
    if (E.carte) { enChemin(); try { E.vue = E.carte.vue(); E.carte.detruire(); } catch (x) { console.error(x); } }
    if (E.boite && E.boite.parentNode) E.boite.parentNode.removeChild(E.boite);
    E.carte = E.boite = null; E.voiles = '';
    Object.keys(VIG).forEach(function (k) { VIG[k].width = 0; }); VIG = {};
  }
  function ouvrePlan() {
    var p = planDuJour();
    E.actif = !p || !p.de && p.debut !== 'approche' ? 'de' : p.vers ? '' : 'vers'; E.fiche = E.bout = ''; E.lieu = null; E.autres = []; E.saisie = false; E.cherche = '';
    aller('plan');
  }
  /* un aéroport touché, sur la carte ou dans la recherche (q.piste : le bout de piste sous le doigt). Le premier est le départ, le deuxième l’arrivée ;
     ensuite, on regarde, et ce sont les boutons de la fiche qui changent le plan */
  function touche(A, q) {
    var p = planDuJour(), role = E.actif, bout = q && q.piste || '', e;
    if (D.lance) return;
    E.bout = bout; E.autres = (q && q.autres || []).filter(function (a) { return A && a.id !== A.id; }).slice(0, 4).map(function (a) { return a.id; });
    if (!A) {
      e = q && p && p.par[q.etape];                                    // une étape posée à la main
      E.fiche = ''; E.lieu = e ? { x: e.x, z: e.z, nom: e.nom, etape: q.etape } : q ? { x: q.x, z: q.z, nom: q.nom || '', etape: -1 } : null;
      majPlan(); montreFiche(); return;
    }
    son('select'); vibre('light');
    E.lieu = null; E.fiche = A.id;
    if (role && !(p && p[role === 'de' ? 'vers' : 'de'] === A.id)) {
      prend(role, A.id, bout.split('/')[1]);
      p = planDuJour();
      if (p && p.de && p.vers) cadre();
    }
    majPlan();
    if (!role) montreFiche();
  }
  /* la page glisse juste assez pour que les touches de la fiche sortent de dessous la barre du bas ; la carte reste au-dessus */
  function montreFiche() {
    var f = V.racine && V.racine.querySelector('.az-aero-b'), b = f && V.racine.querySelector('.az-bas'), d = b ? f.getBoundingClientRect().bottom + 14 - b.getBoundingClientRect().top : 0;
    if (d > 0) glisse(root.pageYOffset + d);
  }
  /* un bout de piste touché : c’est lui que l’on prendra (au départ ou à l’arrivée) ; retouché, le choix redevient automatique. Ailleurs, on regarde son guidage */
  function choisitBout(id) {
    var p = planDuJour(), nom = id.split('/')[1], q = laBase().piste(id.split('/')[0]), role = !p ? '' : p.vers === E.fiche ? 'vers' : p.de === E.fiche ? 'de' : '', x = {}, meme;
    if (!q || q.noms.indexOf(nom) < 0) return;
    if (role === 'vers' && !penteDe(q, q.noms.indexOf(nom))) { info('Le relief barre cette approche\u00a0: prenez l’autre sens.'); return; }
    meme = role ? p[role + 'P'] === nom : E.bout === id;
    if (role) { x[role + 'P'] = meme ? '' : nom; modifie(x); }
    E.bout = meme ? '' : id;
    majPlan();
  }
  /* la page suit, sans toucher à la carte ni à la recherche */
  function majPlan() {
    var c = V.racine && V.racine.querySelector('.az-plan'), q;
    if (V.vue !== 'plan' || !c) { montre(true); return; }
    q = c.querySelector('.az-consigne'); if (q.textContent !== consigne()) q.textContent = consigne();
    c.querySelector('.az-plan-corps').innerHTML = corpsPlan();
    c.querySelector('.az-bas').innerHTML = basPlan();
    majCarte(); poseVignettes(); pese();
  }

  /* le bouton retour d’Android : il ferme la recherche, puis la fiche, et la page enfin */
  function refermePlan() {
    if (E.saisie) saisie(false); else if (E.fiche || E.lieu) { E.fiche = E.bout = ''; E.lieu = null; majPlan(); } else return false;
    return true;
  }
  function autour(A, R) { return [{ x: A.x - R, z: A.z - R }, { x: A.x + R, z: A.z + R }]; }

  /* les touches du plan de vol (data-a) */
  function touchePlan(a, v, c) {
    var p = planDuJour(), l = V.prog.libre, B = laBase(), A = null, q, s;
    if (a === 'plan') { son('open'); ouvrePlan(); }
    else if (a === 'plan-role') { son('select'); E.actif = E.actif === v && p && p[v] ? '' : v; E.fiche = p && p[v] || ''; E.bout = ''; E.autres = []; E.lieu = null; majPlan(); if (E.actif) enHaut(); }
    else if (a === 'plan-prend') { // retouché, le bouton rend l’aéroport
      son('select');
      s = boutOuvert(c === 'vers');
      if (p && p[c] === v && !(c === 'vers' && p.debut === 'approche')) { q = {}; q[c] = ''; modifie(q); E.actif = c; } else { if (c === 'vers' && p && p.de && p.debut === 'approche') modifie({ debut: 'piste' }); prend(c, v, s); if ((p = planDuJour()) && p.de && p.vers) cadre(); }
      majPlan();
    } else if (a === 'plan-ils') {
      son('select');
      if (p && p.vers === v && p.debut === 'approche') modifie(p.de ? { debut: 'piste' } : { vers: '' }); else { modifie({ vers: v, versP: boutOuvert(true) || (p && p.vers === v ? p.versP : ''), debut: 'approche' }); E.actif = ''; }
      cadre(); majPlan();
    } else if (a === 'plan-bout') { son('select'); choisitBout(v); }
    else if (a === 'plan-par') {
      A = v ? B.aeroport(v) : E.lieu;
      if (!A) return;
      son('select'); passePar(v ? { aero: v, nom: court(A) } : { x: A.x, z: A.z, nom: A.nom }, A);
      E.fiche = ''; E.lieu = null; majPlan();
    } else if (a === 'plan-ote') { son('back'); q = p.par.slice(); q.splice(+v, 1); E.lieu = null; modifie({ par: q }); majPlan(); }
    else if (a === 'plan-issue') { q = issue(p); if (!q || !q.q) return; son('select'); l.avion = q.k; modifie(q.q); E.actif = E.fiche = E.bout = ''; E.lieu = null; suitePlan(); }
    else if (a === 'plan-inverse') { son('select'); inverse(); E.bout = ''; majPlan(); }
    else if (a === 'plan-hasard') { son('dice'); vibre('medium'); if (auHasard()) suitePlan(); else info('Aucun vol ne sort du chapeau. Réessayez.'); }
    else if (a === 'voyage') { son('select'); vibre('light'); choisitVoyage(voyage(v)); suitePlan(); }
    else if (a === 'plan-debut') { son('select'); modifie({ debut: v }); cadre(); majPlan(); }
    else if (a === 'plan-ciel') { // l’heure, le ciel et le vent se choisissent dans Vol libre
      son('open'); V.vue = 'accueil'; V.onglet = 'libre'; montre(true);
      q = V.racine.querySelector('.az-heure'); if (q) root.scrollTo(0, Math.max(0, q.getBoundingClientRect().top + root.pageYOffset - 84));
    } else if (a === 'plan-zoom') { if (E.carte) E.carte.zoom(+v); }
    else if (a === 'plan-cadre') { son('tap'); cadre(); }
    else if (a === 'plan-ferme') { son('back'); E.fiche = E.bout = ''; E.lieu = null; majPlan(); }
    else if (a === 'plan-efface') { son('back'); saisie(false); }
    else if (a === 'plan-mot') { son('tap'); E.cherche = V.racine.querySelector('.az-cherche').value = v; V.racine.querySelector('.az-trouve').innerHTML = trouve(); }
    else if (a === 'aero') { choisitAeroport(v); }
    else if (a === 'eu-prend') { son('tap'); V.erreur = ''; E.saute = true; ouvreEurope(true); montre(true); }
    else if (a === 'eu-stop') { son('back'); if (X.stop) X.stop.abort(); }
    else if (a === 'eu-tient' || a === 'eu-tout') { son('tap'); gardeEurope(a === 'eu-tout' ? 'tout' : 'tient'); }
    else if (a === 'eu-tient-stop' || a === 'eu-tout-stop') { s = X[a === 'eu-tout-stop' ? 'tout' : 'tient']; if (s && s.stop) s.stop.abort(); }
    else if (a === 'eu-vide' || a === 'eu-vide-non') { son('tap'); X.vide = a === 'eu-vide'; majEurope(); }
    else if (a === 'eu-vide-oui') { // la base s’en va aussi : la carte et les vignettes sont à refaire
      son('back'); fermeCarte(); [X.tient, X.tout].forEach(function (t) { if (t && t.stop) t.stop.abort(); });
      X.vide = false; X.cle = X.etat = ''; MOTS = null;
      GG.sim.europe.charge.vider().then(placeEurope, placeEurope);
    } else if (a === 'eu-plafond') { son('select'); X.place.plafond = +v * 1e6; majEurope(); GG.sim.europe.charge.plafond(+v * 1e6).then(placeEurope, placeEurope); }
    else if (a === 'reprend' && (s = aReprendre())) { // le menu montre désormais ce vol-là : « Revoler » le refera
      son('whoosh'); vibre('medium'); q = {};
      for (c in s.cible) q[c] = s.cible[c];
      q.reprise = s; l.ou = 'europe'; l.avion = q.avion; l.plan = planValide(q.plan) || p; enregistre();
      decoller(q);
    }
    else if (a === 'reprend' || a === 'oublie') { son('back'); V.erreur = ''; try { root.localStorage.removeItem('gg-avion-vol'); } catch (x) { /* rien */ } montre(true); }
  }
  /* le sens de piste que l’on regardait quand on a touché un bouton de la fiche ; pour se poser, un sens barré ne compte pas */
  function boutOuvert(pose) {
    var t = E.bout.split('/'), q = t[1] && laBase().piste(t[0]);
    return q && !(pose && !penteDe(q, q.noms.indexOf(t[1]))) ? t[1] : '';
  }
  function choisitAeroport(id) {
    var A = laBase().aeroport(id), p;
    if (!A) return;
    if (E.saisie) saisie(false);
    root.scrollTo(0, 0);
    touche(A);
    p = planDuJour();
    if (!E.carte || p && p.de && p.vers && (p.de === id || p.vers === id)) return;      // toute la route se voit déjà
    if (E.actif && p && (p.de === id || p.vers === id)) cadre(); else E.carte.cadrer(autour(A, 5e4), 20);
  }
  function suitePlan() { if (V.vue === 'plan') { cadre(); majPlan(); enHaut(); } else montre(true); }
  function surChamp(ev) { // la recherche : on ouvre, on tape, « Entrée » prend la première réponse
    var i = ev.target, z;
    if (!i.classList || !i.classList.contains('az-cherche') || V.vue !== 'plan') return;
    if (ev.type === 'focusin') { if (!E.saisie) saisie(true); return; }
    if (ev.type === 'input') { E.cherche = i.value.slice(0, 40); if (!E.saisie) saisie(true); else V.racine.querySelector('.az-trouve').innerHTML = trouve(); return; }
    if (ev.key === 'Escape') { ev.stopPropagation(); saisie(false); }
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    z = V.racine.querySelector('.az-trouve .az-res');
    if (z) choisitAeroport(z.getAttribute('data-v'));
  }

  /* ---------- les vignettes : une route sur les photos satellite ---------- */
  /* Dessinées une fois, l’une après l’autre, et gardées d’une page à l’autre ; refaites quand le téléphone tourne et change leur taille. Les photos des niveaux 7 à 9 sont dans la base, donc déjà là ; seul le plan du
     joueur va chercher plus fin : ce sont celles que son vol montrera. Une photo qui manque laisse la couleur de la mer. */
  var VIG = {}, file = Promise.resolve();
  function poseVignettes() {
    if (!V.racine || !laBase() || !GG.sim.europe.charge.images) return;
    [].forEach.call(V.racine.querySelectorAll('.az-vig'), function (z) {
      var v = z.getAttribute('data-vig'), p = v ? planVoyage(voyage(v)) : planDuJour(), l = z.clientWidth, h = z.clientHeight, P = p && pointsDe(p), t = !v && z.parentNode.querySelector('.az-tete-tx'), libre = t ? Math.max(52, t.offsetTop) : 0, cle, c;
      if (!P || !P.length || !l || !h) return;
      cle = (v || 'plan ' + JSON.stringify(P)) + ' ' + l + ' ' + h + ' ' + libre; c = VIG[cle];
      if (c && c === z.firstChild) return;
      Object.keys(VIG).forEach(function (k) { if (k !== cle && k.indexOf((v || 'plan') + ' ') === 0) { VIG[k].width = 0; delete VIG[k]; } });      // l’ancien plan, l’ancienne taille : leur mémoire est rendue
      if (!c) { c = VIG[cle] = document.createElement('canvas'); file = file.then(function () { return VIG[cle] === c ? peint(c, P, l, h, libre) : null; }).then(null, function (x) { console.error(x); }); }
      z.textContent = ''; z.appendChild(c);
    });
  }
  /* libre : la hauteur que laisse le titre du plan du joueur, en pixels ; 0 pour un voyage tout prêt */
  function peint(c, P, l, h, libre) {
    var fin = libre > 0, d = Math.min(2, root.devicePixelRatio || 1), x = c.getContext('2d'), xs = P.map(function (q) { return q.x; }), zs = P.map(function (q) { return q.z; }), X0 = Math.min.apply(null, xs), X1 = Math.max.apply(null, xs), Z0 = Math.min.apply(null, zs), Z1 = Math.max.apply(null, zs), mpp, gx, gz, n;
    c.width = Math.round(l * d); c.height = Math.round(h * d);
    mpp = Math.max((X1 - X0) / (l * 0.62), (Z1 - Z0) / (fin ? Math.min(libre - 26, h * 0.5) : h * 0.42), fin ? 320 : 1000) / d;       // mètres par pixel de la toile ; la route se tient au-dessus du titre
    gx = (X0 + X1) / 2 - mpp * c.width / 2; gz = (Z0 + Z1) / 2 - mpp * (fin ? (libre / 2 + 2) * d : c.height * 0.35);
    n = Math.max(fin ? 4 : 7, Math.min(9, Math.round(Math.log(mpp / 8) / Math.LN2)));                          // une photo du niveau n : 8 × 2^n mètres par pixel
    function px(q) { return [(q.x - gx) / mpp, (q.z - gz) / mpp]; }
    function trait() {
      x.lineJoin = x.lineCap = 'round';
      [['rgba(4,16,40,.6)', 6], ['#fff', 3]].forEach(function (s) { x.strokeStyle = s[0]; x.lineWidth = s[1] * d; x.beginPath(); P.forEach(function (q, i) { q = px(q); if (i) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); }); x.stroke(); });
      [P[0], P[P.length - 1]].forEach(function (q, i) { q = px(q); x.beginPath(); x.arc(q[0], q[1], 5.5 * d, 0, 7); x.fillStyle = i ? '#ff7a2f' : '#2fd67b'; x.fill(); x.lineWidth = 2.2 * d; x.strokeStyle = '#fff'; x.stroke(); });
    }
    function couche(m) {
      var C = 4096 * Math.pow(2, m), L = [], i, j;
      for (i = Math.floor(gx / C / 2); i <= Math.floor((gx + mpp * c.width) / C / 2); i++) for (j = Math.floor(gz / C / 2); j <= Math.floor((gz + mpp * c.height) / C / 2); j++) L.push([i, j]);
      return Promise.all(L.map(function (f) {
        return GG.sim.europe.charge.images(m + 1, f[0], f[1], {}).then(function (r) {
          r.forEach(function (im, k) {
            var a, b;
            if (!im || im === 'mer') return;
            a = px({ x: (2 * f[0] + (k & 1)) * C, z: (2 * f[1] + (k >> 1)) * C }); b = [Math.round(a[0] + C / mpp), Math.round(a[1] + C / mpp)]; a = [Math.round(a[0]), Math.round(a[1])];
            x.drawImage(im, a[0], a[1], b[0] - a[0], b[1] - a[1]);
            if (im.close) im.close();
          });
        }, function () {});
      }));
    }
    x.fillStyle = '#0e2b40'; x.fillRect(0, 0, c.width, c.height); trait();
    return couche(Math.max(7, n)).then(function () { trait(); return n < 7 ? couche(n).then(trait) : null; });
  }

  /* ---------- l’Europe dans les réglages ---------- */
  function placeEurope() {
    GG.sim.charge.scripts(['outils', 'europe']).then(function () {
      var c = sim('europe') && GG.sim.europe.charge;
      if (c) veilleFlou(c);
      return c && c.place ? c.place() : null;
    }).then(function (p) { X.place = p || { octets: 0, fichiers: 0, plafond: 0 }; }, function () { X.place = { octets: 0, fichiers: 0, plafond: 0 }; }).then(majEurope);
  }
  function majEurope() { var b = V.racine && V.racine.querySelector('.az-eu'); if (b) b.innerHTML = blocEurope(); }
  function blocEurope() {
    var p = X.place, c = sim('europe') && GG.sim.europe.charge, t = X.tout, la, h = X.avis ? '<p class="error">' + esc(X.avis) + '</p>' : '';
    if (!p) return '<p>Calcul de la place…</p>';
    if (t) return '<p>Toute l’Europe\u00a0: <b>' + mo(t.recu) + '</b>' + (t.total ? ' sur ' + mo(t.total) : '') + '</p><div class="az-jauge"><i style="transform:scaleX(' + t.part.toFixed(3) + ')"></i></div><button type="button" class="btn small" data-a="eu-tout-stop">Interrompre</button>';
    if (!p.octets) return h + '<p>Pas encore sur ce téléphone. Elle s’ouvre dans Vol libre, avec «\u00a0Toute l’Europe\u00a0».</p>' + motFlou();
    h += motFlou();
    la = p.tout > 0 && p.toutManquants <= 0;
    h += (la ? '<p class="az-ok">Toute l’Europe est sur ce téléphone (' + mo(p.octets) + ')\u00a0: vous pouvez y voler même sans réseau.</p>' :
      '<p><b>' + mo(p.octets) + '</b> sur ce téléphone. Les paysages déjà vus se gardent, jusqu’à la place que vous leur laissez\u00a0; les plus anciens s’effacent d’abord.</p>') +
      (c.plafond && !la ? segments('plafond', [80, 150, 300, 600].map(function (q) { return [q, q + '\u00a0Mo']; }), Math.round(p.plafond / 1e6), 'eu-plafond') : '');
    if (X.vide) return h + '<p>Effacer toute l’Europe de ce téléphone\u00a0? Vos plans et vos étoiles restent.</p><div class="az-eu-b"><button type="button" class="btn small danger" data-a="eu-vide-oui">Effacer</button><button type="button" class="btn small" data-a="eu-vide-non">Non</button></div>';
    return h + '<div class="az-eu-b">' + (c.toutGarder && !la ? '<button type="button" class="btn" data-a="eu-tout">Garder toute l’Europe' + (p.toutManquants > 0 ? ' (' + mo(p.toutManquants) + ')' : '') + '</button>' : '') + (c.vider ? '<button type="button" class="btn" data-a="eu-vide">Vider</button>' : '') + '</div>';
  }

  /* ================================================================
   * 6. La vie du menu
   * ================================================================ */
  function montre(garde) {
    if (!V.el) return;
    var h, nav = '', r = V.racine, neuf = !garde, y = root.pageYOffset, dt = r && [].map.call(r.querySelectorAll('.az-plus'), function (e) { return e.open; }), sc = r && r.querySelector('.az-chaps'), scx = sc ? sc.scrollLeft : 0;
    if (V.vue === 'fiche') h = refus() + vueFiche();
    else if (V.vue === 'prep') h = vuePrep();
    else if (V.vue === 'bilan') h = refus() + vueBilan();
    else if (V.vue === 'plan') h = refus() + vuePlan();
    else {
      if (!UR && (V.onglet === 'urgences' || V.onglet === 'carnet')) V.onglet = 'missions';
      h = V.onglet === 'libre' ? vueLibre() : V.onglet === 'urgences' ? vueUrgences() : V.onglet === 'carnet' ? vueCarnet() : V.onglet === 'reglages' ? vueReglages() : vueMissions();
      nav = onglets();
      if (V.onglet !== 'missions') h = '<div class="az-page">' + refus() + h + '</div>';
    }
    if (!r || r.parentNode !== V.el) {
      V.el.innerHTML = '';
      r = V.racine = document.createElement('div');
      r.className = 'azur';
      r.addEventListener('click', surClic);
      ['input', 'focusin', 'keydown'].forEach(function (t) { r.addEventListener(t, surChamp); });
      r.addEventListener('error', function (e) { if (e.target.className) e.target.style.visibility = 'hidden'; }, true); // une photo qui manque laisse la couleur du ciel
      V.el.appendChild(r);
    }
    rangeCarte();
    r.innerHTML = '<div class="az-vue' + (neuf ? ' entre' : '') + '">' + h + '</div>' + nav;
    r.className = 'azur' + (nav ? ' a-nav' : '');
    if (garde) {
      if (dt) [].forEach.call(r.querySelectorAll('.az-plus'), function (e, i) { e.open = !!dt[i]; });
      if ((sc = r.querySelector('.az-chaps'))) sc.scrollLeft = scx;
      root.scrollTo(0, y);
    }
    if (V.vue === 'accueil' && V.onglet === 'missions') {
      cadreCarte(false);
      var on = r.querySelector('.az-chaps .on'), z = r.querySelector('.az-chaps');
      if (on && z && !garde) z.scrollLeft = on.offsetLeft - z.clientWidth / 2 + on.clientWidth / 2;
    }
    if (V.vue === 'prep' && D.occupe) { majPrep(); astuce(); }
    if (V.vue === 'plan') poseCarte();
    if (V.vue === 'plan' || V.vue === 'accueil' && V.onglet === 'libre' && enEurope()) { poseVignettes(); pese(); }
    document.body.classList.toggle('az-saisie', V.vue === 'plan' && E.saisie);
  }
  function visible() {
    var s = document.getElementById('screen-mini');
    return !!(V.racine && document.body.contains(V.racine) && s && s.classList.contains('active') && document.body.getAttribute('data-jeu') === 'avion' &&
      !document.querySelector('.overlay:not(.hidden)') && !document.getElementById('sim-plein'));
  }
  function aller(vue, garde) {
    if (V.vue === 'accueil' && vue !== 'accueil') V.y = root.pageYOffset;
    V.vue = vue;
    if (vue !== 'prep') V.erreur = '';
    montre(garde);
    root.scrollTo(0, vue === 'accueil' ? V.y : 0);
  }
  function revient() {
    if (V.vue === 'prep') { if (D.stop) D.stop.abort(); V.erreur = ''; aller(V.duPlan ? 'plan' : V.cible && (V.cible.libre || V.partir) ? 'accueil' : 'fiche'); return; }
    if (V.vue === 'bilan') { V.bilan = V.ctx.state.dernier ? V.ctx.state.dernier.id : ''; }
    aller('accueil');
  }
  function glisse(y) { try { root.scrollTo({ top: y, behavior: 'smooth' }); } catch (e) { root.scrollTo(0, y); } }
  function enHaut() { glisse(0); }
  function change(onglet) { // d’un onglet à l’autre : on repart du haut
    if (V.vue === 'accueil' && onglet === V.onglet) { enHaut(); return; }
    V.onglet = onglet; V.erreur = ''; V.vue = 'accueil'; V.y = 0; V.pannes = false;
    montre(false);
    root.scrollTo(0, 0);
    if (onglet === 'reglages') { poids().catch(function () {}); X.vide = false; X.avis = ''; placeEurope(); }
    if (onglet === 'libre') veilleLibre();
  }
  /* Vol libre s’ouvre : le vrai temps, et l’Europe si c’est là que l’on vole */
  function veilleLibre() {
    if (enEurope() && !laBase()) ouvreEurope(); else if (V.prog.libre.ciel === 'reelle') chercheTemps();
  }

  function enregistre() { ecrisProgres(V.prog); }
  function poids() {
    return GG.sim.charge.poids('avion').then(function (p) {
      D.su = true; D.muet = false; D.octets = p.octets; D.manquants = p.manquants; D.postes = p.postes; D.vide = p.vide; D.hd = p.hd; D.hdManquants = p.hdManquants;
      majDecor(); majRoute();
      var b = V.racine && V.racine.querySelector('.az-poids');
      if (b) b.innerHTML = poidsTxt();
      return p;
    }, function (e) { D.muet = true; majDecor(); throw e; });
  }
  /* Un vol d’Europe qui reste loin de la Côte d’Azur en détail (57 km sur 41) se passe de ses photos : l’option « loin » de GG.sim.charge. Le jeu
     l’éveille à 30 km ; on en compte 60, et si le joueur y va quand même, ses photos arrivent en route */
  function loinDici(cible) {
    var n = cible && cible.europe && cible.navigation, d = n && n.depart, B = laBase(), L;
    if (d && d.x === undefined) d = B && cible.plan && B.aeroport(cible.plan.de);
    L = n && n.vol ? [n.vol.depart].concat(n.vol.points) : d ? [d] : [];
    return L.length > 0 && !L.some(function (b, i) {
      var a = L[i - 1] || b, pas = Math.ceil(ecart(a, b) / 1e4) || 1, k;
      for (k = 0; k <= pas; k++) if (Math.abs(a.x + (b.x - a.x) * k / pas) < 88672 && Math.abs(a.z + (b.z - a.z) * k / pas) < 80480) return true;
      return false;
    });
  }
  /* ce qui manque pour ce vol-là (V.cible) : D garde celui du décor entier */
  function poidsDuVol() {
    return poids().then(function (p) { return V.loin ? GG.sim.charge.poids('avion', { loin: true }) : p; }).then(function (p) { return (V.poids = p); });
  }
  function pret() { return D.pret || V.loin && D.pretLoin; }
  function chargee(loin) { // tout est là, ou de quoi voler loin d’ici
    D.pretLoin = true;
    if (loin) poids().catch(function () {}); else { D.pret = true; D.manquants = D.postes = 0; }
  }
  function majDecor() {
    var b = V.racine && V.racine.querySelector('.az-decor'), f = V.racine && V.racine.querySelector('.az-fines-z');
    if (b) b.innerHTML = blocDecor();
    if (f) f.innerHTML = fines();
  }

  /* --- décoller --- */
  function decoller(direct) { // direct : la mission de l’accueil ou la démonstration, sans passer par une fiche
    if (D.lance) return;
    D.accord = penche() ? GG.sim.inclinaison.demander() : null;      // en tout premier : l’iPhone n’accepte la question que pendant le geste, à chaque ouverture
    var cible = direct || (V.vue === 'prep' ? V.cible : V.vue === 'fiche' ? V.mission : volLibre());
    if (!cible) { V.erreur = (calcule() || {}).refus || 'Ce vol ne peut pas partir\u00a0: il manque un morceau du jeu. Rechargez l’application avec Internet.'; montre(true); return; }
    if (V.vue !== 'prep') { V.partir = !!direct; V.duPlan = V.vue === 'plan'; }
    V.cible = cible; V.loin = loinDici(cible); V.poids = null;
    V.erreur = '';
    if (pret()) { lance(cible); return; }
    var b = V.racine.querySelector('.az-go');
    if (b) b.disabled = true;
    poidsDuVol().then(function (p) {
      if (p.manquants > 0) { D.pret = D.pretLoin = false; aller('prep'); } else lance(cible);
    }, function (e) { // rien n’a encore été téléchargé : ne pas parler d’un téléchargement interrompu
      V.erreur = e.code === 'reseau' ? 'Internet ne répond pas. Vérifiez votre connexion, puis touchez de nouveau «\u00a0Décoller\u00a0».' : e.message;
      montre(true);
    });
  }
  function telecharger() {
    if (D.occupe) return;
    var loin = V.loin;
    D.occupe = true; D.part = 0; D.txt = 'Ouverture du hangar…'; D.recu = 0; D.total = Math.max(0, (V.poids || D).manquants);
    D.stop = typeof AbortController !== 'undefined' ? new AbortController() : null;
    V.erreur = '';
    montre(true);
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
    GG.sim.charge.jeu('avion', { loin: loin, signal: D.stop && D.stop.signal, progres: function (part, txt, o) {
      D.part = part; D.txt = txt;
      if (o) { D.recu = o.octets; D.total = o.total; }
      majPrep();
    } }).then(function () {
      D.occupe = false; chargee(loin); D.plein = !!(GG.sim.charge.plein && GG.sim.charge.plein());
      if (!(V.cible && V.cible.europe)) GG.sim.charge.hdAuto(20000, V.prog.reglages.fines);
      if (V.vue === 'prep') { son('notify'); vibre('success'); montre(true); }
    }, function (e) {
      D.occupe = false;
      if (e.code === 'annule') { if (V.vue === 'prep') montre(true); } else V.erreur = e.message;
      poidsDuVol().catch(function () {}).then(function () { if (V.vue === 'prep') montre(true); });
    });
  }
  function majPrep() {
    var r = V.racine;
    if (V.vue !== 'prep' || !r) return;
    var j = r.querySelector('.az-jauge'), e = r.querySelector('.az-etat'), o = r.querySelector('.az-octets');
    if (!j) return;
    j.firstChild.style.transform = 'scaleX(' + D.part.toFixed(3) + ')';
    j.setAttribute('aria-valuenow', String(Math.round(D.part * 100)));
    if (e && e.textContent !== D.txt) e.textContent = D.txt;
    if (o) o.textContent = D.total ? mo(D.recu) + ' sur ' + mo(D.total) : Math.round(D.part * 100) + '\u00a0%';
  }
  var iAstuce = 0, minuteurAstuce = 0;
  function astuce() {
    clearTimeout(minuteurAstuce);
    var a = V.racine && V.racine.querySelector('.az-astuce');
    if (!a) return;
    a.textContent = ASTUCES[iAstuce++ % ASTUCES.length];
    minuteurAstuce = setTimeout(astuce, 5000);
  }

  /* le fond de l’écran de chargement : la photo de l’avion, et ce qu’il faudra réussir */
  function fondVoile(cible) {
    return '<div style="position:absolute;inset:0;background:' + ciel(cible.heure, cible.meteo) + '">' + vueAvion(cible, decorCiel(cible.heure, cible.meteo, true) + '<div class="az-voile-avion">' + silhouette(cible.avion) + '</div>') +
      '<i class="az-voile-ombre"></i>' + (cible.objectifs ? '<ul class="az-voile-obj">' + cible.objectifs.map(function (o) { return '<li>★ ' + GG.esc(o.txt) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
  }

  /* Ouvre l'écran 3D pendant le geste (plein écran, paysage), charge, puis passe la main à
       GG.sim.avionJeu.lancer({ mission, reglages, donnees, surFin, noter, regler, reprise })
     mission  : un objet de MISSIONS, une urgence de GG.sim.urgences.tirage() ou duJour(), { libre:true, id:'libre', nom, lieu, avion, depart, heure, meteo, froid?, incassable?, demo? }, ou un vol d'Europe (en-tête)
     reprise  : ce que js/sim/avion-jeu.js a noté dans « gg-avion-vol », quand on reprend un vol laissé en route
     reglages : { assistance, realiste, unites, inverse, sensibilite, commande, inclinaison (booléen : la commande de ce vol), essaiFait, gaucher, directeur, qualite, compteur, arrondi (en réaliste, l’aide à l’atterrissage) }
     accord   : la promesse de GG.sim.inclinaison.demander(), faite dans le geste « Décoller » ('ok' | 'refuse' | 'absent') ; null au doigt
     surFin(res) : une fois, quand on quitte l'écran 3D. res : voir le cahier § 4.9, plus, au choix :
                   cause (phrase), affiche:true (bilan déjà montré en 3D), suite:'suivante' (ouvrir la mission suivante)
     noter(res)  : au choix, à chaque essai terminé sans quitter (« Recommencer ») : les étoiles sont gardées tout
                   de suite ; rend { etoiles:[cumulées], gagnees, record, suivante }. Passer ensuite res.note = true à surFin.
     regler(cle, v) : un réglage changé depuis la pause (aide, unités, qualité, inclinaison) est gardé */
  function reglagesDuJeu() {
    var o = {}, r = V.prog.reglages;
    for (var k in r) o[k] = r[k];
    o.realiste = r.assistance === 'realiste';
    o.inclinaison = penche();
    return o;
  }
  function lance(cible) {
    if (D.lance) return;
    var loin = loinDici(cible);
    D.lance = true;
    if (D.hdOccupe && D.hdStop) D.hdStop.abort();      // pendant le vol, les photos fines finissent d’arriver une par une (hdAuto)
    var stop = typeof AbortController !== 'undefined' ? new AbortController() : null, e = null, fini = false;
    function echec(txt) {
      D.lance = false;
      if (fini) return;
      fini = true;
      if (e) e.fermer();
      V.erreur = txt;
      if (V.vue === 'prep') V.vue = V.duPlan ? 'plan' : cible.libre || V.partir ? 'accueil' : 'fiche';
      montre(true);
      try { GG.sfx.play('error'); } catch (x) {}
    }
    GG.sim.charge.scripts(['ecran']).then(function (absents) {
      if (absents.length) { echec('Le simulateur n’est pas encore sur ce téléphone. Ouvrez-le une première fois avec Internet.'); return null; }
      var d = GG.sim.ecran.disponible();
      if (!d.ok) { echec(d.texte); return null; }
      var r = GG.sim.reglages = reglagesDuJeu();
      e = GG.sim.ecran.preparer({ titre: cible.nom, sousTitre: AVIONS[cible.avion].nom + ' · ' + cible.lieu, astuces: melange(ASTUCES),
        fond: fondVoile(cible), surAnnuler: function () {
        fini = true; D.lance = false;
        if (stop) stop.abort();
        montre(true);
      } });
      return GG.sim.charge.jeu('avion', { loin: loin, signal: stop && stop.signal, progres: function (p, t) { if (!fini) e.chargement(p * 0.6, t); } }).then(function (donnees) {
        if (fini) return;
        chargee(loin);
        if (cible.europe) return GG.sim.europe.charge.base({ signal: stop && stop.signal }).then(function () { return donnees; });      // le réseau reste au paysage de la route : pas de photos fines de chez nous
        GG.sim.charge.hdAuto(20000, r.fines);
        return donnees;
      }).then(function (donnees) {
        if (!donnees || !cible.vrai || cible.reprise || temps().o) return donnees;
        return chercheTemps().then(function (o) {
          var q;
          if (o) cible.meteo = o;
          if (o && cible.europe && (q = calcule()) && q.vol) cible.navigation = q;       // le vent est connu : la piste face au vent aussi
          return donnees;
        });
      }).then(function (donnees) {
        if (fini || !donnees) return;
        if (!GG.sim.avionJeu || !GG.sim.avionJeu.lancer) { echec('Le simulateur n’a pas pu démarrer\u00a0: il manque un morceau du jeu. Rechargez l’application avec Internet, puis réessayez.'); return; }
        e.chargement(0.6, 'Installation du décor…');
        fermeCarte();
        var p = GG.sim.avionJeu.lancer({ mission: cible, reglages: r, donnees: donnees, accord: D.accord, noter: noter, regler: retient, reprise: cible.reprise || null, surFin: function (res) {
          if (fini) return;
          fini = true; D.lance = false;
          termine(cible, res || {});
        } });
        // lancer() peut rendre une promesse : un échec de démarrage revient alors au menu avec son message
        if (p && p.then) p.then(null, function (x) { console.error(x); echec(messageDe(x)); });
      });
    }).catch(function (x) {
      if (x && x.code === 'annule') { D.lance = false; return; }
      if (!x || !x.code) console.error(x);
      echec(messageDe(x));
    });
    function noter(res) {
      var o = copieRes(cible, res), rr = resultat(o), p = lisProgres(), f;
      if (!rr) return null;
      f = fusionne(p, rr);
      ecrisProgres(f.p);
      V.prog = f.p;
      return { etoiles: rr.mission ? f.p.m[rr.mission].e.map(Boolean) : [], gagnees: f.gagnees, record: f.record, suivante: rr.mission ? suggestion(f.p, rr.mission) : null };
    }
  }
  function messageDe(x) { return GG.sim.charge.messageDe(x); }
  function copieRes(cible, res) {
    var o = {};
    for (var k in res) o[k] = res[k];
    o.libre = !!(cible.libre || cible.tirage);
    o.mission = o.libre ? null : cible.id;
    if (cible.demo) o.auto = true;
    o.vol = { avion: cible.avion, nom: cible.nom, nuit: deNuit(cible.heure), urgence: !!cible.tirage, jour: cible.jour || '' };
    return o;
  }
  function termine(cible, res) {
    var e = GG.sim.ecran && GG.sim.ecran.actuel();
    if (e) e.fermer();
    var o = copieRes(cible, res), quitte = res.issue === 'quitte' || !res.issue;
    o.type = 'fin';
    o.issue = res.issue || 'quitte';
    if (quitte || res.note || res.affiche) V.sauteBilan = true;
    V.vue = 'accueil';
    if (cible.tirage) { V.onglet = V.onglet === 'libre' ? 'libre' : 'urgences'; } else if (!cible.libre) { V.chapitre = cible.chapitre; V.onglet = 'missions'; } else V.onglet = 'libre';
    if (res.suite === 'suivante' && !o.libre) { V.mission = suggestion(lisProgres(), cible.id); V.vue = 'fiche'; } else if (quitte && !cible.libre && !V.partir) { V.mission = cible; V.vue = 'fiche'; }
    if (res.note) { V.ctx.act({ type: 'vu' }); return; }
    V.ctx.act(o); // la coque redessine : render() montre le bilan
  }
  function melange(l) {
    l = l.slice();
    for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = l[i]; l[i] = l[j]; l[j] = t; }
    return l;
  }

  /* --- réglages --- */
  function regle(cle, v) {
    var r = V.prog.reglages;
    if (cle === 'inverse' || cle === 'gaucher' || cle === 'directeur') r[cle] = v === 'oui';
    else if (cle === 'sensibilite') r[cle] = +v;
    else if (cle === 'essaiFait') r[cle] = false;
    else if (cle === 'qualite') { // un choix fait à la main l’emporte sur ce que l’écran 3D avait retenu de ce téléphone
      r[cle] = v;
      try { root.localStorage.removeItem('gg-sim-mesure-2'); } catch (e) {}
    }
    else if (cle === 'commande' && v === 'incliner') { choisitIncliner(); return; }
    else r[cle] = v;
    enregistre();
  }
  /* un réglage changé dans le jeu 3D. « inclinaison » (booléen) devient le choix du joueur */
  function retient(cle, v) {
    if (cle === 'inclinaison') { cle = 'commande'; v = v ? 'incliner' : 'doigt'; }
    if (cle === 'casse') V.prog.libre.casse = v; else V.prog.reglages[cle] = v;      // celui-là ne vaut que pour le vol libre
    enregistre();
  }
  function capteur() { return !!GG.sim.inclinaison && GG.sim.inclinaison.possible(); }
  function penche() { return V.prog.reglages.commande !== 'doigt' && capteur(); }
  function choisitIncliner() { // la question de l’iPhone part de ce geste ; s’il refuse, on reste au doigt et on dit comment faire
    if (!capteur()) { info('Cet appareil n’a pas de capteur d’inclinaison.'); return; }
    GG.sim.inclinaison.demander().then(function (x) {
      if (x === 'ok') { V.prog.reglages.commande = 'incliner'; enregistre(); } else info('Accès refusé. Fermez complètement ' + (root.navigator.standalone === false ? 'Safari, rouvrez la page' : 'GGgames, rouvrez-le') + ', puis touchez «\u00a0Autoriser\u00a0».');
      if (V.vue === 'accueil') montre(true);
    });
  }
  function basculeReglage(cle) {
    var r = V.prog.reglages;
    if (cle === 'voix') { try { GG.reglages.set('voixTour', GG.reglages.get('voixTour') === false); } catch (e) {} montre(true); return; }
    r[cle] = !r[cle];
    enregistre();
    montre(true);
  }
  function toutGarder() {
    if (D.hdOccupe) return;
    if (!V.prog.reglages.fines) { V.prog.reglages.fines = true; enregistre(); }
    D.hdOccupe = true; D.hdPart = 0; V.erreurHd = '';
    D.hdStop = typeof AbortController !== 'undefined' ? new AbortController() : null;
    D.recuHd = D.hd - D.hdManquants;
    majDecor();
    var s = D.hdStop && D.hdStop.signal;
    (D.manquants > 0 ? GG.sim.charge.jeu('avion', { signal: s }) : Promise.resolve()).then(function () {
      if (D.manquants > 0) { D.pret = true; D.manquants = D.postes = 0; }
      var vu = 0;
      return GG.sim.charge.hd({ force: true, signal: s, progres: function (p, t, o) {
        D.hdPart = p; D.recuHd = o.octets;
        if (Date.now() - vu > 200) { vu = Date.now(); majDecor(); }
      } });
    }).then(function () { son('notify'); }, function (e) { if (e.code !== 'annule') V.erreurHd = e.message; }).then(function () {
      D.hdOccupe = false;
      return poids().catch(function () {});
    }).then(majDecor);
  }

  function surClic(ev) {
    var b = ev.target.closest && ev.target.closest('[data-a]');
    if (!b || b.disabled) return;
    var a = b.getAttribute('data-a'), v = b.getAttribute('data-v'), c = b.getAttribute('data-c'), m;
    if (a === 'onglet') { son('tap'); change(v); }
    else if (a === 'chapitre') {
      if (!chapitresOuverts(V.prog)[v]) {
        var ch = parId(CHAPITRES, v), il = ch.seuil - totalEtoiles(V.prog);
        son('wrong', { volume: 0.5 });
        b.classList.remove('non'); void b.offsetWidth; b.classList.add('non');
        info('Encore ' + il + ' étoile' + (il > 1 ? 's' : '') + ' pour ouvrir «\u00a0' + ch.nom + '\u00a0».');
        return;
      }
      if (v === V.chapitre) return;
      son('select');
      V.chapitre = v;
      glisseCarte();
    } else if (a === 'fiche') {
      m = laMission(v);
      if (!chapitresOuverts(V.prog)[m.chapitre]) return;
      son('open');
      if (V.vue === 'bilan') { V.bilan = V.ctx.state.dernier.id; V.y = 0; V.vue = 'accueil'; V.onglet = 'missions'; }
      V.mission = m; V.chapitre = m.chapitre;
      aller('fiche');
    } else if (a === 'partir') { son('whoosh'); vibre('medium'); decoller(laMission(v)); }
    else if (a === 'demo') { son('whoosh'); vibre('medium'); decoller(demo()); }
    else if (a === 'jour') { son('open'); V.mission = laDuJour(); aller('fiche'); }
    else if (a === 'tirer') {                  /* depuis une panne choisie en vol libre, on y reste : même avion, même ciel, mêmes réglages */
      son('dice'); vibre('medium'); V.mission = V.vue === 'fiche' && V.mission && V.mission.incassable !== undefined ? volEnPanne(true) : tireUrgence(); aller('fiche');
    }
    else if (a === 'panne') { son('open'); V.mission = volEnPanne(); aller('fiche'); }
    else if (a === 'tirage') { son('select'); V.prog.tirage[c] = c === 'niveau' ? +v : v; enregistre(); montre(true); }
    else if (a === 'retour') { son('back'); revient(); }
    else if (a === 'accueil') { son('back'); revient(); }
    else if (a === 'rejouer') { m = V.ctx.state.dernier; V.bilan = m.id; if (m.mission) { V.mission = laMission(m.mission); V.vue = 'fiche'; } else if (V.cible && V.cible.tirage) { V.mission = V.cible; V.vue = 'fiche'; } else { V.vue = 'accueil'; V.onglet = 'libre'; } vibre('medium'); decoller(); } // la même urgence, au même endroit
    else if (a === 'decoller') { son('whoosh'); vibre('medium'); decoller(); }
    else if (a === 'telecharger') { son('tap'); telecharger(); }
    else if (a === 'annuler') { son('back'); if (D.stop) D.stop.abort(); }
    else if (a === 'regle') { son('select'); regle(c, v); montre(true); }
    else if (a === 'bascule') { son('toggle'); basculeReglage(c); }
    else if (a === 'libre') {
      var l = V.prog.libre;
      son('select');
      if (c === 'panne') { V.pannes = v === '?'; if (v !== '?') l.panne = v; else if (l.panne === 'surprise') l.panne = ''; }
      else l[c] = c === 'heure' ? +v : c === 'froid' || c === 'casse' ? v === 'oui' : v;
      if (parId(DEPARTS, l.depart).avions.indexOf(l.avion) === -1) l.depart = 'nice';
      V.erreur = '';
      if (l.ciel === 'reelle') chercheTemps();
      if (l.plan && l.ou === 'europe') modifie({});
      enregistre();
      if (c === 'ou' && v === 'europe') { // pas encore de plan : la carte s’ouvre d’elle-même
        E.saute = !complet(l.plan);
        if (E.saute && laBase()) { ouvrePlan(); return; }
        ouvreEurope();
      }
      if (V.vue === 'plan') majPlan(); else montre(true);
    } else if (a === 'tout') { son('tap'); toutGarder(); }
    else if (a === 'salue') { son('tap'); V.prog.salue = true; enregistre(); montre(true); }
    else if (a === 'peser') { son('tap'); D.muet = false; majDecor(); poids().catch(function () {}); }
    else if (a === 'hd-stop') { if (D.hdStop) D.hdStop.abort(); }
    else touchePlan(a, v, c);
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
  /* changer de chapitre : la carte glisse, la liste suit */
  function glisseCarte() {
    var c = V.racine.querySelector('.az-carte'), t = document.createElement('div');
    t.innerHTML = vueCarte();
    var neuve = t.querySelector('.az-carte');
    // on garde les éléments en place (sinon rien ne s'anime) : seules les classes et les étoiles changent
    [].forEach.call(neuve.querySelectorAll('.az-pin'), function (n) {
      var x = c.querySelector('.az-pin[data-v="' + n.getAttribute('data-v') + '"]');
      x.className = n.className; x.innerHTML = n.innerHTML;
      if (n.hasAttribute('tabindex')) x.setAttribute('tabindex', '-1'); else x.removeAttribute('tabindex');
    });
    ['.az-chap-tx', '.az-liste'].forEach(function (s) { c.parentNode.replaceChild(t.querySelector(s), c.parentNode.querySelector(s)); });
    c.parentNode.querySelector('.az-liste').classList.add('entre');
    [].forEach.call(c.parentNode.querySelectorAll('.az-chaps button'), function (b) { b.classList.toggle('on', b.getAttribute('data-v') === V.chapitre); });
    cadreCarte(true);
  }

  /* ---------- branchement sur la coque ---------- */
  var branche = false;
  mod.quitte = fermeCarte;                              // retour à l’accueil de l’appli (js/app.js) : la carte et les vignettes rendent leur mémoire
  /* l’appli se recharge pour changer de version (js/app.js) : on note où l’on en est, et on y revient */
  mod.avantRecharge = function () {
    var c = V.cible && V.vue === 'prep' ? V.cible : V.vue === 'fiche' ? V.mission : null;
    sessionStorage.setItem('gg-avion-ou', JSON.stringify({ m: c && !c.libre && !c.tirage ? c.id : '', o: V.onglet, p: V.vue === 'plan' ? 1 : 0 }));
  };
  function retrouve() {
    var q = null, m; try { q = JSON.parse(sessionStorage.getItem('gg-avion-ou')); sessionStorage.removeItem('gg-avion-ou'); } catch (x) { /* rien */ }
    if (!q) return;
    if (/^(missions|urgences|libre|carnet|reglages)$/.test(q.o)) V.onglet = q.o;
    m = q.m && laMission(q.m); if (m) { V.mission = m; V.chapitre = m.chapitre; V.vue = 'fiche'; }
    if (q.p && q.o === 'libre' && enEurope()) V.vue = 'plan';
    return true;
  }
  mod.render = function (el, ctx) {
    var d = ctx.state.dernier, autre = V.el !== el || !V.racine || V.racine.parentNode !== el;
    V.el = el; V.ctx = ctx; V.prog = lisProgres();
    if (autre && !D.occupe) { // on revient d'ailleurs : le menu repart de la carte ; un vol d'Europe laissé en route se propose de lui-même, une fois
      V.vue = 'accueil'; V.onglet = 'missions'; V.y = 0; V.erreur = ''; E.saisie = false;
      if (!retrouve() && !V.rappele && aReprendre()) V.onglet = 'libre';
      V.rappele = true;
    }
    if (d && d.id !== V.bilan) {
      if (V.sauteBilan) { V.bilan = d.id; } else {
        V.vue = 'bilan';
        if (d.issue === 'gagne') setTimeout(function () { son('win'); try { GG.fx.confetti({ count: 40 + 30 * d.gagnees }); } catch (e) {} }, 250); else if (d.issue === 'perdu') son('lose', { volume: 0.6 });
        root.scrollTo(0, 0);
      }
    }
    V.sauteBilan = false;
    if (!branche) {
      branche = true;
      GG.sim.surRetour(function () { if (!visible() || V.vue === 'accueil' && V.onglet === 'missions') return false; if (V.vue === 'accueil') change('missions'); else if (V.vue !== 'plan' || !refermePlan()) revient(); return true; });
      root.addEventListener('resize', function () { if (!visible()) return; if (V.vue === 'plan') retaille(); else if (V.vue === 'accueil' && V.onglet === 'libre') poseVignettes(); else cadreCarte(false); });
      root.addEventListener('online', function () {
        if (!visible()) return;
        majRoute();
        if (!D.pret && !D.occupe) poids().catch(function () {});
        if (X.etat === 'non' && (V.vue === 'plan' || V.vue === 'accueil' && V.onglet === 'libre')) veilleLibre();
      });
      root.addEventListener('offline', function () { if (visible()) majRoute(); });
      // l'écran 3D et ses commandes sont légers : prêts d'avance, le geste « Décoller » ouvre aussitôt le plein écran
      setTimeout(function () { if (GG.sim.charge) GG.sim.charge.scripts(['inclinaison', 'ecran', 'commandes']); }, 400);
    }
    montre(false);
    if (V.vue === 'plan' || V.vue === 'accueil' && V.onglet === 'libre') veilleLibre();
    if (!D.su) poids().then(function (p) { D.pret = false; if (p.manquants === 0) GG.sim.charge.hdAuto(30000, V.prog.reglages.fines); }, function () {});
  };
  mod._vue = function () { return V; };
  /* accroches des tests Node : les pages en texte, et ce que le menu remet au simulateur */
  mod._html = function (prog, onglet, mission, etat) { // etat : ce que le téléphone a déjà (D), ou un morceau du menu (V) ; europe et page : l’état X et la page E de l’Europe
    V.prog = prog; V.onglet = onglet; V.mission = mission || null; V.chapitre = ''; V.erreur = ''; V.vue = onglet === 'plan' ? 'plan' : 'accueil';
    function pose(o, q) { for (var k in q) o[k] = q[k]; }
    if (etat) for (var k in etat) if (k === 'europe') pose(X, etat[k]); else if (k === 'page') pose(E, etat[k]); else if (k in D) D[k] = etat[k]; else V[k] = etat[k];
    return mission ? vueFiche() : onglet === 'plan' ? vuePlan() : onglet === 'prep' ? vuePrep() : onglet === 'libre' ? vueLibre() : onglet === 'urgences' ? vueUrgences() : onglet === 'carnet' ? vueCarnet() : onglet === 'reglages' ? vueReglages() : vueMissions();
  };
  mod._libre = function (prog) { V.prog = prog; return prog.libre.panne && prog.libre.ou !== 'europe' ? volEnPanne() : volLibre(); };
  mod._plan = { touche: touche, prend: prend, inverse: inverse, voyage: choisitVoyage, hasard: auHasard, passePar: passePar, bout: choisitBout, calcule: calcule, court: court, trouve: trouve, action: touchePlan, loin: loinDici, nom: nomVol, X: X, E: E };
  mod._demo = function (prog) { V.prog = prog; return demo(); };
  mod._copieRes = copieRes;
  mod._trajet = trajet;
  mod._pannesDe = pannesDe;

  GG.register(mod);
  if (typeof module === 'object' && module.exports) module.exports = mod;
})(typeof self !== 'undefined' ? self : globalThis);
