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
 * Coordonnées : mètres, repère du § 2 du cahier (x est, z sud). Elles ont été posées puis vérifiées sur
 * relief.bin, rivage.bin et vegetation.bin ; tests/test_avion.js les recontrôle.
 *
 * Progression : localStorage « gg-avion » { v, m:{id:{e:[0|1,0|1,0|1], s, t, r, n}}, reglages, libre, tirage:{niveau, avion}, carnet, vols,
 *   honneur (grade de l’avant-première), salue (le mot qui l’explique a été lu) }.
 * Images : img/avion-*.webp, photos prises dans le jeu lui-même (voir IMAGES).
 */
(function (root) {
  'use strict';
  var GG = root.GG;
  var UR = GG.sim && GG.sim.urgences || null;

  /* ================================================================
   * 1. Les avions, les ciels, les missions
   * ================================================================ */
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
      fiche: [['Croisière', 519, 'v'], ['Approche', 250, 'v'], ['Décrochage', 202, 'v'], ['Masse', '62 t'], ['Moteurs', '2 réacteurs'], ['Montée', '900 m/min']],
      notes: { 'Facilité': 2, 'Vitesse': 5, 'Agilité': 1 } },
    zenith: { nom: 'Zénith', genre: 'Quadriréacteur, 380 places', a: '#e2574c', b: '#1b1f4e',
      txt: 'Quatre réacteurs et 64 mètres d’envergure. Il ne fait rien vite, sauf avancer\u00a0: décidez tôt, touchez à peine, et laissez-le venir.',
      fiche: [['Croisière', 555, 'v'], ['Approche', 269, 'v'], ['Décrochage', 219, 'v'], ['Masse', '270 t'], ['Moteurs', '4 réacteurs'], ['Envergure', '64 m']],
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
  /* la fin de tous les circuits de la Comète à Nice : vent arrière, demi-tour au large d’Antibes, finale 04 droite */
  var CIRCUIT_NICE = [[958, 600, 6649, 222, 130], [-1379, 520, 9255, 222, 130], [-4204, 460, 9399, 312, 130],
    [-4348, 386, 6590, 42, 110], [-2879, 270, 4952, 42, 100], [-1410, 155, 3315, 42, 80]];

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
      brief: 'Se poser, c’est tout un art\u00a0: un cap, une pente, une vitesse. Descendez d’anneau en anneau vers la piste 35, par la mer, et arrondissez au dernier moment.',
      etapes: [
        { type: 'anneaux', txt: 'Descendez d’anneau en anneau', radio: 'Cannes tour, piste 35 en service, vent du nord léger. Vous êtes numéro un.',
          liste: A([[-16000, 300, 17800, 280, 55], [-17300, 262, 17450, 291, 50], [-18826, 170, 16624, 332, 45], [-18995, 110, 15689, 350, 42], [-19137, 66, 14902, 350, 38]]) },
        { type: 'atterrir', pistes: ['cannes-17'], sens: '35', txt: 'Posez-vous sur la piste 35', radio: 'Autorisée à l’atterrissage. Réduisez les gaz au-dessus du seuil, et laissez-la se poser toute seule.' },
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
      depart: { x: -14000, y: 220, z: 18480, cap: 285, vitesse: 65, pente: 0, gaz: 0.55, train: false, volets: 0 }, carte: { x: -23200, z: 17500 },
      brief: 'Trois départs de feu au-dessus de Théoule. Effleurez la mer pour remplir les soutes, montez dans la fumée, larguez juste avant les flammes, et recommencez jusqu’à la dernière braise.',
      etapes: [
        { type: 'ecoper', txt: 'Écopez dans la baie, au ras de l’eau', radio: 'Pélican 21, plan d’eau dégagé. Touchez la mer à plat, l’écope fait le reste.' },
        { type: 'feux', txt: 'Éteignez les trois foyers', radio: 'Pélican 21, trois foyers en vue, le vent pousse vers le sud-est. Attention au relief à la ressource.', passage: true,
          liste: [{ x: -21800, z: 17200, r: 70, force: 1 }, { x: -22450, z: 16600, r: 80, force: 1 }, { x: -22950, z: 17500, r: 85, force: 1 }] }],
      objectifs: [{ txt: 'Mission accomplie', test: { type: 'fini' } }, { txt: 'Tout éteindre en 4 largages au plus', test: { type: 'largages', valeur: 4 } },
        { txt: 'Terminer en moins de 12 minutes', test: { type: 'temps', valeur: 720 } }] },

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
        { type: 'panne', txt: 'Panne moteur\u00a0!', radio: 'Vous fumez, Cigale\u00a0! Toutes les pistes sont à vous, vent du nord 6 nœuds.' },
        { type: 'atterrir', pistes: ['cannes-17', 'cannes-04'], txt: 'Planez jusqu’à une piste de Cannes', radio: 'Visez 130 km/h, gardez de la hauteur, vous la perdrez en finale avec les volets.' },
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
        { type: 'atterrir', pistes: ['cipieres-07'], sens: '07', txt: 'Posez-vous vers le haut de la pente', radio: 'L’herbe est sèche. Arrondissez davantage que d’habitude\u00a0: la pente vient à vous.', passage: true },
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
      depart: { x: 15600, y: 950, z: -5600, cap: 236, vitesse: 118, pente: -1, gaz: 0.45, train: false, volets: 0 }, carte: { x: 9900, z: -200 },
      brief: 'Dernier vol de la journée. Monaco scintille à droite, puis le cap Ferrat, puis Nice. Descendez le long de cette guirlande, faites demi-tour devant Antibes et posez-vous dans les lumières.',
      etapes: [
        { type: 'anneaux', txt: 'Descendez le long de la côte', radio: 'Bonsoir Comète 512, Nice approche. Le ciel est à vous\u00a0: vent arrière main droite pour la 04 droite.',
          liste: A([[12600, 880, -2700, 228, 130], [9400, 800, 0, 232, 130], [6300, 720, 2200, 238, 130], [3300, 650, 3900, 230, 130]].concat(CIRCUIT_NICE)) },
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
          liste: A([[4000, 230, -2000, 67, 130], [6900, 470, -2350, 92, 130], [10300, 680, -1700, 85, 140], [13700, 850, -3000, 62, 140],
            [16900, 950, -5200, 71, 140], [19900, 1000, -5400, 123, 150], [21000, 1000, -2500, 198, 150], [17900, 950, -300, 245, 150],
            [12900, 880, 1100, 255, 150], [8300, 790, 2200, 253, 150], [4400, 690, 3700, 239, 140]].concat(CIRCUIT_NICE)) },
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
    { id: 'cannes04', nom: 'Cannes, petite piste', sous: '650 m, pour les petits', avions: ['cigale', 'mistral'], depart: { piste: 'cannes-04', sens: '04' } },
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
  var REGLAGES = { assistance: 'assiste', unites: 'metrique', inverse: false, sensibilite: 1, commande: 'auto', essaiFait: false, gaucher: false, directeur: true, qualite: 'auto', compteur: false, fines: false };
  /* panne : '' (aucune), 'surprise' ou une clé de PANNES ; froid : départ de piste moteurs éteints ; casse : en réaliste, trop de g ou trop de vitesse casse l’avion en vol */
  var LIBRE = { avion: 'cigale', depart: 'promenade', heure: 18.75, ciel: 'beau', vent: 'brise', panne: '', froid: false, casse: true };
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
      r.m[id] = { e: [x.e[0] ? 1 : 0, x.e[1] ? 1 : 0, x.e[2] ? 1 : 0], s: Math.round(nombre(x.s, 0, 1e6)), t: nombre(x.t, 0, 7200), r: x.r ? 1 : 0, n: Math.round(nombre(x.n, 0, 1e6)) };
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
      score: Math.round(nombre(a.score, 0, 1e6)), temps: Math.round(nombre(a.temps, 0, 7200) * 10) / 10, essais: Math.round(nombre(a.essais, -7200, 7200)), realiste: !!a.realiste,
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
    desc: 'Simulateur de vol au-dessus de la vraie Côte d’Azur\u00a0: trente-trois missions, cinq avions, une urgence nouvelle chaque jour, et tout le ciel en vol libre.',
    regles:
      '<h4>Voler en une minute</h4><p>Le téléphone est votre <strong>manche</strong>\u00a0: penchez-le comme un volant pour virer, ramenez-le vers vous pour monter, ' +
      'repoussez-le pour descendre. Pouce droit\u00a0: la <strong>manette des gaz</strong>. Un doigt qui glisse sur l’image fait regarder autour de soi. ' +
      'En pilotage assisté, revenez au neutre\u00a0: l’avion se remet à plat.</p>' +
      '<p>Vous préférez l’écran\u00a0? Réglages, «\u00a0Au doigt\u00a0»\u00a0: un manche naît sous votre pouce gauche, tirez vers le bas pour monter.</p>' +
      '<h4>Décoller</h4><p>Gaz à fond, gardez la piste au centre, et levez doucement le nez quand on vous l’annonce.</p>' +
      '<h4>Se poser</h4><p>Volets sortis, gaz réduits, visez le début de la piste. Juste avant le sol, relevez le nez d’un rien\u00a0: c’est l’arrondi. ' +
      'Près de la piste, deux feux blancs et deux rouges\u00a0: vous êtes sur la bonne pente.</p>' +
      '<h4>Le pilote automatique</h4><p>La touche grise aux trois curseurs, près de la manette des gaz, ouvre le tableau. Onglet «\u00a0Pilote\u00a0», touchez <strong>PILOTE</strong>\u00a0: il tient l’avion. ' +
      'Tournez ensuite les molettes\u00a0: <strong>ALTITUDE</strong> dit où s’arrêter, <strong>MONTÉE</strong> à quelle allure y aller (en négatif, il descend), et les moteurs tiennent la <strong>VITESSE</strong>. ' +
      'Barre verte\u00a0: c’est tenu\u00a0; barre bleue\u00a0: c’est visé, pas encore atteint. Un texte orange prévient quand l’avion ne peut pas faire mieux.</p>' +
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
    'Pilote automatique\u00a0: réglez ALTITUDE, puis tournez MONTÉE. Il monte à cette allure et s’arrête tout seul.'
  ];

  var V = { vue: 'accueil', onglet: 'missions', chapitre: '', mission: null, cible: null, erreur: '', y: 0, bilan: '', racine: null, el: null, ctx: null, prog: null, pannes: false };
  var D = { su: false, octets: 0, manquants: -1, postes: 0, vide: true, muet: false, hd: 0, hdManquants: 0, occupe: false, part: 0, txt: '', recu: 0, total: 0, stop: null, pret: false, hdOccupe: false, hdPart: 0, hdStop: null };
  var T = { etat: '', o: null, promesse: null };          // le vrai temps de Nice, demandé seulement quand le joueur le choisit
  var J = { cle: '', m: null };                           // l’urgence du jour, tirée une fois par jour
  var esc = function (s) { return GG.esc(s); };

  function son(n, o) { try { GG.sfx.play(n, o); } catch (e) {} }
  function vibre(n) { try { GG.haptic(n); } catch (e) {} }
  function mo(o) { return GG.sim.charge.mo(o); }
  function heureTxt(h) { var m = Math.round((h % 1) * 60); return Math.floor(h) + '\u00a0h' + (m ? '\u00a0' + (m < 10 ? '0' : '') + m : ''); }
  function duree(s) { s = Math.round(s); var m = Math.floor(s / 60); return m ? m + '\u00a0min\u00a0' + (s % 60 < 10 ? '0' : '') + s % 60 : s + '\u00a0s'; }
  function points(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f'); }
  function vitesse(kmh) { return V.prog.reglages.unites === 'aviation' ? Math.round(kmh / 1.852) + '\u00a0kt' : kmh + '\u00a0km/h'; }
  function pluriel(n, un, des) { return n + '\u00a0' + (n > 1 ? des : un); }
  var ROSE = ['du nord', 'du nord-est', 'de l’est', 'du sud-est', 'du sud', 'du sud-ouest', 'de l’ouest', 'du nord-ouest'];
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'], JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  var FORCES = ['', 'Douce', 'Normale', 'Corsée', 'Rude', 'Extrême'];
  function dateTxt(cle, court) { // '2026-12-22' → mardi 22 décembre
    var t = String(cle).split('-'), d = new Date(+t[0], t[1] - 1, +t[2]);
    return isNaN(d) ? '' : (court ? '' : JOURS[d.getDay()] + ' ') + (d.getDate() === 1 ? '1er' : d.getDate()) + '\u00a0' + MOIS[d.getMonth()];
  }
  function ventTxt(v) { return v.force < 1.5 ? 'Vent calme' : 'Vent ' + ROSE[Math.round(v.de / 45) % 8] + ', ' + vitesse(Math.round(v.force * 3.6)); }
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
  function segments(cle, choix, valeur, action) {
    return '<div class="az-seg" role="radiogroup">' + choix.map(function (c) {
      return '<button type="button" role="radio" aria-checked="' + (c[0] === valeur) + '" class="' + (c[0] === valeur ? 'on' : '') + '" data-a="' + (action || 'regle') + '" data-c="' + cle + '" data-v="' + c[0] + '">' + c[1] + '</button>';
    }).join('') + '</div>';
  }
  function bascule(cle, titre, texte, v, action) {
    return '<button type="button" class="az-ligne az-bascule" role="switch" aria-checked="' + !!v + '" data-a="' + (action || 'bascule') + '" data-c="' + cle + '" data-v="' + (v ? 'non' : 'oui') + '"><span><b>' + titre + '</b><small>' + texte + '</small></span><i></i></button>';
  }
  function choix(cle, liste, v, cls) {
    return '<div class="az-choix ' + (cls || '') + '">' + liste.map(function (x) {
      return '<button type="button" class="' + (x.id === v ? 'on' : '') + '" aria-pressed="' + (x.id === v) + '" data-a="libre" data-c="' + cle + '" data-v="' + x.id + '">' + (x.ic ? '<span>' + x.ic + '</span>' : '') + x.t + '</button>';
    }).join('') + '</div>';
  }

  /* ---------- l’accueil : une photo, la prochaine mission, une seule grande touche ---------- */
  /* ce qui manque pour voler, vu de ce joueur-là : 'premier' (tout neuf), 'postes' (mise à jour : les postes de pilotage),
     'efface' (il a déjà volé, mais le téléphone a fait de la place), 'suite' (une partie est là) */
  function manque() {
    if (!D.su || D.manquants <= 0) return '';
    return D.manquants === D.postes ? 'postes' : !D.vide ? 'suite' : V.prog.vols ? 'efface' : 'premier';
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
  /* libre : les pages du vol libre ont en plus, en réaliste, le réglage de la rupture en vol */
  function aide(libre) {
    var r = V.prog.reglages.assistance === 'realiste', q = V.prog.libre.casse;
    return '<div class="az-aide">' + segments('assistance', [['assiste', 'Assisté'], ['realiste', 'Réaliste']], V.prog.reglages.assistance) +
      '<p>' + (r ? 'Commandes directes, palonnier, décrochage possible, et les conseils s’effacent. Réussir ainsi donne l’insigne du pilote.' : 'L’avion se remet à plat dès que vous revenez au neutre. Idéal pour commencer.') + '</p></div>' +
      (libre && r ? bascule('casse', 'Rupture en\u00a0vol', q ? 'Trop de g ou trop de vitesse, et l’avion casse.' : 'Coupée\u00a0: ni les g ni la vitesse ne cassent l’avion.', q, 'libre') : '');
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
      '<div class="az-avions six">' + [''].concat(TOUS).map(function (k) {
        return '<button type="button" class="' + (k === t.avion ? 'on' : '') + '" aria-pressed="' + (k === t.avion) + '" data-a="tirage" data-c="avion" data-v="' + k + '">' + (k ? '<span class="az-av">' + imageOu(k, silhouette(k)) + '</span><b>' + AVIONS[k].nom + '</b>' : '<span class="az-av de">🎲</span><b>Au hasard</b>') + '</button>';
      }).join('') + '</div><button type="button" class="btn big jeu az-go" data-a="tirer">Tirer une urgence</button></div></div>';
  }
  function tireUrgence() {
    var t = V.prog.tirage;
    return UR.tirage({ niveau: t.niveau, avion: t.avion || null, graine: 1 + Math.floor(Math.random() * 2e9) });
  }

  /* ---------- le vol libre ---------- */
  function heureLibre(h) { var d; if (h !== MAINTENANT) return h; d = new Date(); return d.getHours() + d.getMinutes() / 60; }
  function vueLibre() {
    var l = V.prog.libre, a = AVIONS[l.avion], c = parId(CIELS, l.ciel), me = l.ciel === 'reelle' && T.o ? T.o : c.m, h = heureLibre(l.heure), pan = l.panne, dispo = UR ? pannesDe(l.avion) : [];
    var pos = parId(DEPARTS, l.depart);
    if (pos.avions.indexOf(l.avion) === -1) { pos = parId(DEPARTS, 'nice'); l.depart = pos.id; }
    if (pan && pan !== 'surprise' && dispo.indexOf(pan) === -1) pan = l.panne = '';
    var ouvert = V.pannes || pan && pan !== 'surprise';
    return '<div class="az-deux"><div><div class="az-tete az-apercu" style="background:' + ciel(h, me) + '">' + imageOu(l.avion, decorCiel(h, me) + '<div class="az-tete-avion">' + silhouette(l.avion) + '</div>', lumiere(h, me)) + (l.ciel === 'pluie' ? '<div class="az-pluie"></div>' : '') +
      '<div class="az-tete-tx"><small>' + a.genre + '</small><h2>' + a.nom + '</h2></div></div>' +
      '<div class="az-avions">' + TOUS.map(function (k) {
        return '<button type="button" class="' + (k === l.avion ? 'on' : '') + '" aria-pressed="' + (k === l.avion) + '" data-a="libre" data-c="avion" data-v="' + k + '"><span class="az-av">' + imageOu(k, silhouette(k)) + '</span><b>' + AVIONS[k].nom + '</b></button>';
      }).join('') + '</div>' +
      '<p class="az-brief">' + a.txt + '</p><div class="az-notes">' + Object.keys(a.notes).map(function (k) {
        var s = ''; for (var i = 0; i < 5; i++) s += '<i class="' + (i < a.notes[k] ? 'ok' : '') + '"></i>';
        return '<div><small>' + k + '</small><span role="img" aria-label="' + a.notes[k] + ' sur 5">' + s + '</span></div>';
      }).join('') + '</div><details class="az-plus"><summary>Sa fiche technique</summary><div class="az-fiche-t">' + a.fiche.map(function (f) {
        return '<div><small>' + f[0] + '</small><b>' + (f[2] ? vitesse(f[1]) : f[1]) + '</b></div>';
      }).join('') + '</div></details>' +
      '<button type="button" class="az-ligne az-demo" data-a="demo"><i aria-hidden="true">🍿</i><span><b>Regardez, il se pose tout seul</b><small>' + (l.avion === 'zenith' ? 'Le Zénith' : 'La Comète') + ' arrive à Nice sans vous. Deux minutes, les mains sur les genoux.</small></span></button></div><div>' +
      '<h3>Départ</h3>' + (pan ? '<p class="az-conseil">Avec une panne, c’est elle qui choisit l’endroit\u00a0: vous serez toujours à portée d’une piste.</p>' : '<div class="az-departs">' + DEPARTS.filter(function (d) { return d.avions.indexOf(l.avion) !== -1; }).map(function (d) {
        return '<button type="button" class="' + (d.id === l.depart ? 'on' : '') + '" aria-pressed="' + (d.id === l.depart) + '" data-a="libre" data-c="depart" data-v="' + d.id + '"><b>' + d.nom + '</b><small>' + d.sous + '</small></button>';
      }).join('') + '</div>' + (pos.depart.piste ? bascule('froid', 'Moteurs éteints', 'Vous mettez tout en route vous-même, touche après touche.', l.froid, 'libre') : '')) +
      '<h3>Heure</h3>' + choix('heure', HEURES, l.heure) + '<h3>Temps</h3>' + choix('ciel', CIELS, l.ciel, 'quatre') +
      (l.ciel === 'reelle' ? '<div class="az-vrai" aria-live="polite">' + vraiTemps() + '</div>' : pan ? '' : '<h3>Vent</h3>' + choix('vent', VENTS, l.vent, 'quatre')) +
      (UR ? '<h3>Une panne\u00a0?</h3><div class="az-seg" role="radiogroup">' + [['', 'Aucune'], ['surprise', 'Surprise'], ['?', 'Je choisis']].map(function (q) {
        var on = q[0] === '?' ? !!ouvert : q[0] === pan && !ouvert;
        return '<button type="button" role="radio" aria-checked="' + on + '" class="' + (on ? 'on' : '') + '" data-a="libre" data-c="panne" data-v="' + q[0] + '">' + q[1] + '</button>';
      }).join('') + '</div>' + (ouvert ? '<div class="az-choix pannes">' + PANNES.filter(function (q) { return dispo.indexOf(q[0]) !== -1; }).map(function (q) {
        return '<button type="button" class="' + (q[0] === pan ? 'on' : '') + '" aria-pressed="' + (q[0] === pan) + '" data-a="libre" data-c="panne" data-v="' + q[0] + '"><span>' + q[1] + '</span>' + q[2] + '</button>';
      }).join('') + '</div>' : '') : '') +
      '<h3>Pilotage</h3>' + aide(true) + '</div></div>' + (pan ? decollage('Voir cette urgence', 'panne') : decollage('Décoller'));
  }
  function volLibre() {
    var l = V.prog.libre, d = parId(DEPARTS, l.depart), m = parId(CIELS, l.ciel).m, dep = {}, k, me = {};
    for (k in d.depart) dep[k] = d.depart[k];
    if (!dep.piste) { dep.vitesse = VITESSE_VOL[l.avion]; dep.pente = 0; dep.gaz = GAZ_VOL[l.avion] || 0.6; dep.volets = 0; dep.train = l.avion === 'cigale' || l.avion === 'mistral'; }
    for (k in m) me[k] = m[k];
    me.vent = parId(VENTS, l.vent).v;
    me.nom = parId(CIELS, l.ciel).t;
    var r = { libre: true, id: 'libre', nom: 'Vol libre', lieu: d.nom, avion: l.avion, depart: dep, heure: heureLibre(l.heure), meteo: me };
    if (l.ciel === 'reelle') { r.vrai = true; if (T.o) r.meteo = T.o; }      // sinon lance() attend la réponse, ou s’en passe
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
    var l = V.prog.libre, s = autre || l.panne === 'surprise' ? null : l.panne, n = 2, h = heureLibre(l.heure), g = Math.floor(Math.random() * 1e9), veut = l.ciel === 'reelle' ? [T.o ? T.o.fond : 'beau'] : PROCHES[l.ciel] || [], mieux = null, note = -1, i, m, k;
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

  /* ---------- le vrai temps de Nice (Open-Meteo), seulement si on le demande ---------- */
  function chercheTemps() {
    if (T.promesse) return T.promesse;
    T.etat = 'cherche';
    T.promesse = GG.sim.charge.scripts(['avion-meteo']).then(function (absents) {
      if (absents.length || !GG.sim.meteo) throw new Error('absent');
      return GG.sim.meteo.reelle();
    }).then(function (o) { T.o = o; T.etat = 'la'; }, function () { T.o = null; T.etat = 'non'; }).then(function () {
      var b = V.racine && V.racine.querySelector('.az-vrai');
      if (T.etat === 'non') T.promesse = null;
      if (b) b.innerHTML = vraiTemps();
      return T.o;
    });
    setTimeout(function () { T.promesse = null; }, 18e5); // une demi-heure plus tard, le ciel a changé
    return T.promesse;
  }
  function vraiTemps() {
    var o = T.o;
    if (T.etat === 'la' && o) {
      return '<p><b>' + cielIc(o, heureLibre(V.prog.libre.heure)) + ' À Nice\u00a0: ' + esc(String(o.nom).toLowerCase()) + ', ' + Math.round(o.temperature) + '\u00a0°C</b><br>' + ventTxt(o.vent) + (o.releve ? ' · relevé de ' + esc(o.releve) : o.etat === 'defaut' ? ' · pas de réseau\u00a0: un temps de saison' : '') + '</p>' +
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
        : '<p class="az-ok">Tout est sur ce téléphone\u00a0: vous pouvez voler partout, même sans réseau.</p>';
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
      '<h3>Hors ligne</h3><div class="az-decor">' + blocDecor() + '</div>' +
      '<details class="az-plus"><summary>Sources et crédits</summary><div class="az-credits"><p>Photographies aériennes, relief, bâtiments et routes\u00a0: <b>IGN</b>, BD ORTHO, RGE ALTI et BD TOPO (Géoplateforme), Licence Ouverte Etalab 2.0. Données téléchargées en décembre 2026, puis assemblées, réduites et retouchées.</p>' +
      '<p>Relief lointain\u00a0: Copernicus DEM GLO-90, © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni par COPERNICUS (Union européenne et ESA).</p>' +
      '<p>Images satellite lointaines\u00a0: Sentinel-2 cloudless 2016, s2maps.eu, par <b>EOX</b> IT Services GmbH (contient des données Copernicus Sentinel modifiées 2016 et 2017), CC BY 4.0. Couleurs et taille modifiées.</p>' +
      '<p>«\u00a0Le vrai temps\u00a0»\u00a0: données Open-Meteo.com, CC BY 4.0, demandées seulement quand vous choisissez ce ciel.</p>' +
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
    var h = '<button type="button" class="az-retour" data-a="retour">Retour</button><div class="az-prep"><div class="az-prep-im' + (D.occupe ? ' roule' : '') + '" style="background:' + ciel(10) + '">' +
      imageOu((V.cible || {}).avion || 'cigale', decorCiel(10, { nuages: 0.4, visibilite: 3e4 }) + '<div class="az-prep-avion">' + silhouette((V.cible || {}).avion || 'cigale') + '</div>') + '</div>';
    if (D.pret) {
      h += '<h2>L’avion est prêt</h2><p>' + (D.plein ? 'Vous pouvez décoller maintenant, mais ce téléphone n’a plus la place de garder le décor\u00a0: il faudra le reprendre la prochaine fois. Faites un peu de place pour voler sans Internet.' : 'La Côte d’Azur est sur votre téléphone\u00a0: vous volerez désormais sans attendre, même sans Internet.') + '</p>' +
        '<button type="button" class="btn big jeu az-go" data-a="decoller">Décoller</button>';
    } else if (D.occupe) {
      h += '<h2>On prépare l’avion</h2><p class="az-etat" aria-live="polite">' + esc(D.txt) + '</p><div class="az-jauge grande" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i style="transform:scaleX(' + D.part.toFixed(3) + ')"></i></div>' +
        '<p class="az-octets"></p><p class="az-astuce"></p><button type="button" class="btn" data-a="annuler">Annuler</button>';
    } else {
      var q = manque(), n = '<b>' + mo(D.manquants > 0 ? D.manquants : D.octets) + '</b>';
      h += (q === 'postes' ? '<h2>Du nouveau dans le hangar</h2><p>De vrais postes de pilotage, avec leurs cadrans, leurs écrans et leurs leviers\u00a0: ' + n + ' à télécharger, une seule fois. Vos étoiles et vos réglages ne bougent pas.</p>' :
        q === 'efface' ? '<h2>Le décor est à reprendre</h2><p>Votre téléphone l’a effacé pour gagner de la place. Vos étoiles, elles, sont toujours là. ' + n + ' à télécharger, et tout remarche sans Internet.</p>' :
          q === 'suite' ? '<h2>Encore un petit effort</h2><p>Une partie du décor est déjà sur ce téléphone. Il reste ' + n + ' à télécharger, une seule fois. Ensuite, tout marche sans Internet.</p>' :
            '<h2>Avant le premier vol</h2><p>Relief, villes, forêts et photos aériennes\u00a0: toute la Côte d’Azur, de l’Estérel à Menton. ' + n + ' à télécharger, une seule fois. Ensuite, tout marche sans Internet.</p>') +
        (D.hdManquants && q !== 'postes' ? '<p class="hint">Des photos plus fines s’ajoutent ensuite, au fil des vols et quand il y a du réseau\u00a0: ' + mo(D.hdManquants) + ' au plus.</p>' : '') +
        (GG.sim.charge.connexionLente() ? '<p class="hint">Votre connexion semble lente ou limitée\u00a0: le Wi-Fi sera plus confortable.</p>' : '') +
        (V.erreur ? '<p class="error az-erreur" role="alert">' + esc(V.erreur) + '</p>' : '') +
        '<button type="button" class="btn big jeu az-go" data-a="telecharger">' + (V.erreur ? 'Réessayer' : 'Télécharger') + ' (' + mo(D.manquants > 0 ? D.manquants : D.octets) + ')</button>';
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
   * 5. La vie du menu
   * ================================================================ */
  function montre(garde) {
    if (!V.el) return;
    var h, nav = '', r = V.racine, neuf = !garde, y = root.pageYOffset, dt = r && [].map.call(r.querySelectorAll('.az-plus'), function (e) { return e.open; }), sc = r && r.querySelector('.az-chaps'), scx = sc ? sc.scrollLeft : 0;
    if (V.vue === 'fiche') h = refus() + vueFiche();
    else if (V.vue === 'prep') h = vuePrep();
    else if (V.vue === 'bilan') h = refus() + vueBilan();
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
      r.addEventListener('error', function (e) { if (e.target.className) e.target.style.visibility = 'hidden'; }, true); // une photo qui manque laisse la couleur du ciel
      V.el.appendChild(r);
    }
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
    if (V.vue === 'prep') { if (D.stop) D.stop.abort(); V.erreur = ''; aller(V.cible && (V.cible.libre || V.partir) ? 'accueil' : 'fiche'); return; }
    if (V.vue === 'bilan') { V.bilan = V.ctx.state.dernier ? V.ctx.state.dernier.id : ''; }
    aller('accueil');
  }
  function change(onglet) { // d’un onglet à l’autre : on repart du haut
    if (V.vue === 'accueil' && onglet === V.onglet) { try { root.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { root.scrollTo(0, 0); } return; }
    V.onglet = onglet; V.erreur = ''; V.vue = 'accueil'; V.y = 0; V.pannes = false;
    montre(false);
    root.scrollTo(0, 0);
    if (onglet === 'reglages') poids().catch(function () {});
    if (onglet === 'libre' && V.prog.libre.ciel === 'reelle') chercheTemps();
  }

  function enregistre() { ecrisProgres(V.prog); }
  function poids() {
    return GG.sim.charge.poids('avion').then(function (p) {
      D.su = true; D.muet = false; D.octets = p.octets; D.manquants = p.manquants; D.postes = p.postes; D.vide = p.vide; D.hd = p.hd; D.hdManquants = p.hdManquants;
      majDecor();
      var b = V.racine && V.racine.querySelector('.az-poids');
      if (b) b.innerHTML = poidsTxt();
      return p;
    }, function (e) { D.muet = true; majDecor(); throw e; });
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
    if (V.vue !== 'prep') V.partir = !!direct;
    V.cible = cible;
    V.erreur = '';
    if (D.pret) { lance(cible); return; }
    var b = V.racine.querySelector('.az-go');
    if (b) b.disabled = true;
    poids().then(function (p) {
      if (p.manquants > 0) { D.pret = false; aller('prep'); } else lance(cible);
    }, function (e) { // rien n’a encore été téléchargé : ne pas parler d’un téléchargement interrompu
      V.erreur = e.code === 'reseau' ? 'Internet ne répond pas. Vérifiez votre connexion, puis touchez de nouveau «\u00a0Décoller\u00a0».' : e.message;
      montre(true);
    });
  }
  function telecharger() {
    if (D.occupe) return;
    D.occupe = true; D.part = 0; D.txt = 'Ouverture du hangar…'; D.recu = 0; D.total = Math.max(0, D.manquants);
    D.stop = typeof AbortController !== 'undefined' ? new AbortController() : null;
    V.erreur = '';
    montre(true);
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
    GG.sim.charge.jeu('avion', { signal: D.stop && D.stop.signal, progres: function (part, txt, o) {
      D.part = part; D.txt = txt;
      if (o) { D.recu = o.octets; D.total = o.total; }
      majPrep();
    } }).then(function () {
      D.occupe = false; D.pret = true; D.manquants = D.postes = 0; D.plein = !!(GG.sim.charge.plein && GG.sim.charge.plein());
      GG.sim.charge.hdAuto(20000, V.prog.reglages.fines);
      if (V.vue === 'prep') { son('notify'); vibre('success'); montre(true); }
    }, function (e) {
      D.occupe = false;
      if (e.code === 'annule') { poids().catch(function () {}); if (V.vue === 'prep') montre(true); return; }
      V.erreur = e.message;
      poids().catch(function () {}).then(function () { if (V.vue === 'prep') montre(true); });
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
       GG.sim.avionJeu.lancer({ mission, reglages, donnees, surFin, noter, regler })
     mission  : un objet de MISSIONS, une urgence de GG.sim.urgences.tirage() ou duJour(), ou { libre:true, id:'libre', nom, lieu, avion, depart, heure, meteo, froid?, incassable?, demo? }
     reglages : { assistance, realiste, unites, inverse, sensibilite, commande, inclinaison (booléen : la commande de ce vol), essaiFait, gaucher, directeur, qualite, compteur }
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
    D.lance = true;
    if (D.hdOccupe && D.hdStop) D.hdStop.abort();      // pendant le vol, les photos fines finissent d’arriver une par une (hdAuto)
    var stop = typeof AbortController !== 'undefined' ? new AbortController() : null, e = null, fini = false;
    function echec(txt) {
      D.lance = false;
      if (fini) return;
      fini = true;
      if (e) e.fermer();
      V.erreur = txt;
      if (V.vue === 'prep') V.vue = cible.libre || V.partir ? 'accueil' : 'fiche';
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
      return GG.sim.charge.jeu('avion', { signal: stop && stop.signal, progres: function (p, t) { if (!fini) e.chargement(p * 0.6, t); } }).then(function (donnees) {
        if (fini) return;
        D.pret = true; D.manquants = D.postes = 0;
        GG.sim.charge.hdAuto(20000, r.fines);
        return cible.vrai && !T.o ? chercheTemps().then(function (o) { if (o) cible.meteo = o; return donnees; }) : donnees;
      }).then(function (donnees) {
        if (fini || !donnees) return;
        if (!GG.sim.avionJeu || !GG.sim.avionJeu.lancer) { echec('Le simulateur n’a pas pu démarrer\u00a0: il manque un morceau du jeu. Rechargez l’application avec Internet, puis réessayez.'); return; }
        e.chargement(0.6, 'Installation du décor…');
        var p = GG.sim.avionJeu.lancer({ mission: cible, reglages: r, donnees: donnees, accord: D.accord, noter: noter, regler: retient, surFin: function (res) {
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
  function messageDe(x) {
    if (x && x.message && (x.code || /[éèàê ]\S+ .*[.!]$/.test(x.message))) return x.message;
    return 'Le simulateur n’a pas pu démarrer sur ce téléphone. Fermez les autres applications et réessayez, ou choisissez la qualité «\u00a0Économe\u00a0» dans les réglages.';
  }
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
      if (l.ciel === 'reelle') chercheTemps();
      enregistre();
      montre(true);
    } else if (a === 'tout') { son('tap'); toutGarder(); }
    else if (a === 'salue') { son('tap'); V.prog.salue = true; enregistre(); montre(true); }
    else if (a === 'peser') { son('tap'); D.muet = false; majDecor(); poids().catch(function () {}); }
    else if (a === 'hd-stop') { if (D.hdStop) D.hdStop.abort(); }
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
  /* l’appli se recharge pour changer de version (js/app.js) : on note où l’on en est, et on y revient */
  mod.avantRecharge = function () { var c = V.cible && V.vue === 'prep' ? V.cible : V.vue === 'fiche' ? V.mission : null; sessionStorage.setItem('gg-avion-ou', JSON.stringify({ m: c && !c.libre && !c.tirage ? c.id : '', o: V.onglet })); };
  function retrouve() {
    var q = null, m; try { q = JSON.parse(sessionStorage.getItem('gg-avion-ou')); sessionStorage.removeItem('gg-avion-ou'); } catch (x) { /* rien */ }
    if (!q) return;
    if (/^(missions|urgences|libre|carnet|reglages)$/.test(q.o)) V.onglet = q.o;
    m = q.m && laMission(q.m); if (m) { V.mission = m; V.chapitre = m.chapitre; V.vue = 'fiche'; }
  }
  mod.render = function (el, ctx) {
    var d = ctx.state.dernier, autre = V.el !== el || !V.racine || V.racine.parentNode !== el;
    V.el = el; V.ctx = ctx; V.prog = lisProgres();
    if (autre && !D.occupe) { V.vue = 'accueil'; V.onglet = 'missions'; V.y = 0; V.erreur = ''; retrouve(); } // on revient d'ailleurs : le menu repart de la carte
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
      GG.sim.surRetour(function () { if (!visible() || V.vue === 'accueil' && V.onglet === 'missions') return false; if (V.vue === 'accueil') change('missions'); else revient(); return true; });
      root.addEventListener('resize', function () { if (visible()) cadreCarte(false); });
      root.addEventListener('online', function () { if (visible() && !D.pret && !D.occupe) poids().catch(function () {}); });
      // l'écran 3D et ses commandes sont légers : prêts d'avance, le geste « Décoller » ouvre aussitôt le plein écran
      setTimeout(function () { if (GG.sim.charge) GG.sim.charge.scripts(['inclinaison', 'ecran', 'commandes']); }, 400);
    }
    montre(false);
    if (!D.su) poids().then(function (p) { D.pret = false; if (p.manquants === 0) GG.sim.charge.hdAuto(30000, V.prog.reglages.fines); }, function () {});
  };
  mod._vue = function () { return V; };
  /* accroches des tests Node : les pages en texte, et ce que le menu remet au simulateur */
  mod._html = function (prog, onglet, mission, etat) { // etat : ce que le téléphone a déjà (D), ou un morceau du menu (V)
    V.prog = prog; V.onglet = onglet; V.mission = mission || null; V.chapitre = ''; V.erreur = '';
    if (etat) for (var k in etat) if (k in D) D[k] = etat[k]; else V[k] = etat[k];
    return mission ? vueFiche() : onglet === 'prep' ? vuePrep() : onglet === 'libre' ? vueLibre() : onglet === 'urgences' ? vueUrgences() : onglet === 'carnet' ? vueCarnet() : onglet === 'reglages' ? vueReglages() : vueMissions();
  };
  mod._libre = function (prog) { V.prog = prog; return prog.libre.panne ? volEnPanne() : volLibre(); };
  mod._demo = function (prog) { V.prog = prog; return demo(); };
  mod._copieRes = copieRes;
  mod._trajet = trajet;
  mod._pannesDe = pannesDe;

  GG.register(mod);
  if (typeof module === 'object' && module.exports) module.exports = mod;
})(typeof self !== 'undefined' ? self : globalThis);
