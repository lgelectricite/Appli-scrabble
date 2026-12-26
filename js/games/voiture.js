/*
 * GGgames — Corniche : au volant sur les vraies routes de la Riviera, de Nice à Monaco.
 *
 * Ce fichier est chargé au démarrage de l’appli : il ne contient que le menu, la progression et la table des missions.
 * La route, la conduite, le décor (js/sim/*, data/corniche/, Three.js) se chargent au premier « Démarrer ». Cahier : docs/JEU-VOITURE.md.
 *
 * UNE MISSION (GG.byId.voiture.MISSIONS)
 *   { id, n, nom, chapitre, voiture, lieu, duree (min), niveau 1..5, heure 0..24, meteo, ferme (route réservée), trafic 0..1, brief, fin, qui,
 *     trajet | zone, depart, etapes, objectifs, montre, …}
 *   trajet : { it:'grande', de: ref, a: ref, sens: 1|-1, apres: m }  un morceau d’itinéraire nommé (data/corniche/corniche.json)
 *         ou { par:[ref…], apres: m }  de lieu en lieu, par le plus court chemin permis
 *   ref    : un lieu de corniche.json, ou { lieu, plus: m }, { q: m }, { f: 0..1 }, { fin: m avant le bout }, { it, q }
 *   zone   : { lieu | x, y, z, cap, long, large, u, w, type }  un terrain sans route ; tout s’y place en {u: devant, w: à droite, cap}
 *   depart : { q } sur le trajet (6 m par défaut) ou { u, w, cap } dans la zone
 *   etapes : [{ type, txt (consigne), passage? (point de reprise), qui?, dit? (parole au début), apres? (parole à la fin), … }]
 *     {type:'rouler', a}  {type:'arreter', a, long, ligne?}  ligne : on mesure l’écart au pare-chocs
 *     {type:'embarquer', a, qui, dit}  {type:'livrer', lieux:[{a, nom, dit}]}  portes dans l’ordre que l’on veut
 *     {type:'portes', liste:[{a, d?, large} | {u, w, cap, large}], penalite?}  {type:'garer', place:{u, w, cap, long, large, forme}, voisines}
 *     {type:'photo', a, vers? (lieu ou {x, y, z}), sujet, tol}  sans « vers » : la vue du belvédère
 *     {type:'suivre', a, min, max, …}  {type:'convoi', a, nombre, ecartMax}  {type:'tenir', plans:[{a, dq, tol, vitesse, txt}]}
 *     {type:'chrono', a, controles, moyenne?} moyenne (km/h) : rallye de régularité  {type:'derapage', duree}
 *     {type:'panne', de, jusque, lit, long}  {type:'plots', liste}  {type:'reculer', m}  {type:'voir', vues:[{a, dit}], vmax}
 *     {type:'questions', liste:[{txt, choix, bonne}]}  {type:'attendre', s, compte?}
 *   objectifs : trois { txt, test:{type, valeur} }, un par étoile ; la première est toujours « Mission accomplie ».
 *     fini, temps ≤ s, chrono ≤ s, avance ≥ s, intact ≥ %, confort ≥ %, soin, respect ≥ %, precision ≤ m, manoeuvres ≤ n, conso ≥ l restants, energie ≥ kWh rendus,
 *     photos ≥ note, regularite ≤ s, derive ≥ points, huit, ecart ≥ %, jamais (ni touché, ni perdu), propres ≥ n, cones ≤ n, vitesse ≤ km/h, gravier ≤ m, eblouis,
 *     reponses ≥ n, porte ≤ m, plots ≤ m, tous (liste de tests)
 *
 * Aucune étoile de vitesse sur route ouverte : les chronomètres ont lieu route fermée (ferme: true). Les seuils de temps sortent du
 * conducteur automatique (missionsVoiture.seuils) : son temps × 1,15 pour la deuxième étoile, qu’un débutant décroche, × 0,98 pour la troisième.
 *
 * Progression : localStorage « gg-voiture » { m:{id:{e:[0|1 × 3], s, t, r, n}}, reglages, libre, vus, cartes, km, jour, reprises:{id: passage + voiture} }.
 */
(function (root) {
  'use strict';
  var GG = root.GG;

  /* ========================
   * 1. Les voitures, les heures, les ciels, les missions
   * ======================== */
  var VOITURES = {
    pitchoun: { nom: 'Pitchoun', genre: 'Petite citadine', a: '#ffd23f', b: '#e8541f', seuil: 0,
      txt: 'Courte, légère, bavarde du moteur. Elle se gare où les autres renoncent et pardonne presque tout.',
      fiche: [['0 à 100', '13,8\u00a0s'], ['Pointe', '158\u00a0km/h'], ['Puissance', '69\u00a0ch'], ['Masse', '965\u00a0kg'], ['Roues motrices', 'avant'], ['Boîte', '5\u00a0rapports']],
      notes: { 'Facilité': 5, 'Vitesse': 2, 'Confort': 3 }, teintes: [['#ffd23f', 'Citron'], ['#e8412c', 'Tomate'], ['#f4f1e8', 'Meringue'], ['#2f7fd6', 'Baie des Anges'], ['#3d9b63', 'Basilic']] },
    bastidon: { nom: 'Bastidon', genre: 'Fourgonnette', a: '#7fd6c2', b: '#17776d', seuil: 0,
      txt: 'Haute, carrée, un grand cœur derrière. Elle porte tout, elle penche un peu, elle ne se plaint jamais.',
      fiche: [['0 à 100', '15,3\u00a0s'], ['Pointe', '150\u00a0km/h'], ['Puissance', '86\u00a0ch'], ['Masse', '1\u00a0405\u00a0kg'], ['Roues motrices', 'avant'], ['Boîte', '5\u00a0rapports']],
      notes: { 'Facilité': 4, 'Vitesse': 1, 'Confort': 2 }, teintes: [['#f1efe6', 'Farine'], ['#17776d', 'Agave'], ['#f0a83a', 'Panisse'], ['#c94b3b', 'Brique'], ['#56707f', 'Ardoise']] },
    farandole: { nom: 'Farandole', genre: 'Cabriolet des années soixante', a: '#ff6b6b', b: '#8f1f3c', seuil: 5,
      txt: 'Ni toit, ni direction assistée, ni électronique\u00a0: quatre vitesses, le vent, et l’arrière qui danse si vous insistez.',
      fiche: [['0 à 100', '12,6\u00a0s'], ['Pointe', '168\u00a0km/h'], ['Puissance', '80\u00a0ch'], ['Masse', '935\u00a0kg'], ['Roues motrices', 'arrière'], ['Boîte', '4\u00a0rapports']],
      notes: { 'Facilité': 2, 'Vitesse': 3, 'Confort': 3 }, teintes: [['#b3123c', 'Cerise'], ['#f3ead2', 'Crème'], ['#1f5c4a', 'Pin parasol'], ['#7fb4d8', 'Ciel lavé'], ['#23262e', 'Réglisse']] },
    nacre: { nom: 'Nacre', genre: 'Berline électrique', a: '#a9d8ff', b: '#3f62b5', seuil: 9,
      txt: 'Le silence et l’élan. Levez le pied\u00a0: elle freine toute seule et range l’énergie pour la prochaine côte.',
      fiche: [['0 à 100', '4,9\u00a0s'], ['Pointe', '200\u00a0km/h'], ['Puissance', '340\u00a0ch'], ['Masse', '1\u00a0965\u00a0kg'], ['Roues motrices', 'les quatre'], ['Batterie', '72\u00a0kWh']],
      notes: { 'Facilité': 4, 'Vitesse': 4, 'Confort': 5 }, teintes: [['#e9eef2', 'Perle'], ['#3f62b5', 'Grand large'], ['#2c2f36', 'Nuit calme'], ['#9c2f45', 'Figue'], ['#8fa79a', 'Lavande sèche']] },
    girelle: { nom: 'Girelle', genre: 'Coupé sportif', a: '#ffb02e', b: '#d1341b', seuil: 14,
      txt: 'Basse, large, précise. Elle va où vous regardez, et beaucoup plus vite que vous ne le croyez. Respect.',
      fiche: [['0 à 100', '4,6\u00a0s'], ['Pointe', '272\u00a0km/h'], ['Puissance', '320\u00a0ch'], ['Masse', '1\u00a0395\u00a0kg'], ['Roues motrices', 'arrière'], ['Boîte', '6\u00a0rapports']],
      notes: { 'Facilité': 2, 'Vitesse': 5, 'Confort': 2 }, teintes: [['#e2541b', 'Oursin'], ['#f2c019', 'Mimosa'], ['#1e3a8a', 'Abysse'], ['#e8e9ec', 'Écume'], ['#2a2b30', 'Charbon']] }
  };
  var ORDRE = ['pitchoun', 'bastidon', 'farandole', 'nacre', 'girelle'];

  var CHAPITRES = [
    { id: 'volant', nom: 'En main', ic: '🔑', seuil: 0, txt: 'Tourner, freiner, se garer\u00a0: on fait connaissance.' },
    { id: 'services', nom: 'Petits services', ic: '📦', seuil: 2, txt: 'Des œufs, des croissants, des mariés\u00a0: tout doit arriver entier.' },
    { id: 'carte', nom: 'Carte postale', ic: '📸', seuil: 5, txt: 'Prendre son temps, s’arrêter, regarder. C’est un ordre.' },
    { id: 'sensations', nom: 'Sensations', ic: '🏁', seuil: 9, txt: 'Route fermée, chronomètre, pneus qui chantent.' },
    { id: 'sangfroid', nom: 'Sang-froid', ic: '🧊', seuil: 14, txt: 'Orage, panne, nuit noire\u00a0: respirez, ça passe.' },
    { id: 'voyage', nom: 'Grand voyage', ic: '🗺️', seuil: 20, txt: 'Les belles et longues, celles que l’on raconte.' }
  ];

  function vent(de, force, rafales) { return { de: de, force: force, rafales: rafales || 0 }; }
  function avec(m, nappe) { m.nappe = nappe; return m; }      // une nappe de brouillard, au-dessus d’une altitude
  function ciel(nom, nuages, base, visibilite, v, pluie, houle) { return { nom: nom, nuages: nuages, base: base, visibilite: visibilite, vent: v, pluie: pluie, houle: houle }; }
  function fini() { return { txt: 'Mission accomplie', test: { type: 'fini' } }; }
  function T(type, valeur, limite) { var t = { type: type, valeur: valeur }; if (limite) t.limite = limite; return t; }

  /* le slalom du quai : aller le long des façades, demi-tour, retour côté eau ; u devant, w à droite */
  function slalom() {
    var l = [], k;
    for (k = 0; k < 9; k++) l.push({ u: -45 + k * 11.4, w: -4.5 + (k ? k % 2 ? 1.25 : -1.25 : -0.8), cap: 0, large: k ? 3.8 : 5.4 });
    l.push({ u: 55, w: 5, cap: 90, large: 5 });
    for (k = 0; k < 9; k++) l.push({ u: 46 - k * 11.4, w: 14.5 + (k ? k % 2 ? 1.25 : -1.25 : 0), cap: 180, large: k ? 3.8 : 5 });
    l.push({ u: -57, w: 6, cap: 270, large: 5 });
    return l;
  }
  function voisine(u, w, cap, teinte) { return { u: u, w: w, cap: cap, teinte: teinte }; }

  var MISSIONS = [
    /* ---------- En main */
    { id: 'cles', n: 1, nom: 'Les clés', chapitre: 'volant', voiture: 'pitchoun', lieu: 'Grande Corniche', duree: 3, niveau: 1,
      heure: 17, meteo: ciel('Grand beau', 0.15, 1900, 40000, vent(180, 2, 0), 0, 0.15), ferme: false, trafic: 0, qui: 'Marcel',
      brief: 'Voici les clés. La route est à vous, la mer est à droite. Un rien de volant, et elle tourne.', fin: 'Elle est rentrée entière, et vous aussi. Gardez les clés.',
      trajet: { it: 'grande', de: { lieu: 'bv-fourche', plus: -2350 }, a: 'bv-fourche', apres: 90 },
      etapes: [
        { type: 'portes', txt: 'Passez entre les cônes, sans vous presser.', liste: [{ a: { q: 420 }, large: 3.9 }, { a: { q: 980 }, large: 3.9 }, { a: { q: 1560 }, large: 3.9 }], dit: 'Doucement sur la pédale, elle a du caractère pour sa taille.', apres: 'Trois sur trois, ou presque. Vous avez déjà conduit, vous.', passage: true },
        { type: 'arreter', a: 'bv-fourche', long: 14, ligne: true, txt: 'Arrêtez-vous au belvédère, le nez sur la ligne.', dit: 'Le belvédère est au bout. Visez la ligne blanche avec le pare-chocs.' }],
      objectifs: [fini(), { txt: 'Sans aucun choc', test: T('soin') }, { txt: 'Arrêt à moins d’un mètre et demi de la ligne', test: T('precision', 1.5) }], montre: [] },

    { id: 'marche', n: 2, nom: 'Le petit marché', chapitre: 'volant', voiture: 'pitchoun', lieu: 'Beaulieu et Saint-Jean', duree: 5, niveau: 1,
      heure: 9, meteo: ciel('Beau temps', 0.25, 1600, 35000, vent(90, 2, 0), 0, 0.15), ferme: false, trafic: 0.3, qui: 'Tante Lise',
      brief: 'Tante Lise attend ses citrons. En ville, on roule doucement et on laisse passer.', fin: 'Les citrons sont là, la tarte sera là à midi. Vous êtes invité.',
      trajet: { par: ['beaulieu-fourmis', 'saint-jean-port'], apres: 45 },
      decor: { velos: [{ a: { f: 0.27 }, jusque: { f: 0.62 }, vitesse: 17, attend: 120 }] },
      etapes: [
        { type: 'embarquer', colis: true, a: { q: 70 }, long: 16, txt: 'Chargez les cageots devant le primeur.', qui: 'Le primeur', dit: 'Six kilos de citrons, tous de Menton. Serrez à droite, laissez passer, et pas de coup de frein\u00a0: ça roule, un citron.', passage: true },
        { type: 'rouler', a: { f: 0.65 }, txt: 'En ville, un cycliste se double à un mètre au moins. Sinon, on reste derrière.', passage: true },
        { type: 'arreter', a: 'saint-jean-port', long: 22, attend: true, txt: 'Tante Lise vous attend devant l’étal, au port.', dit: 'L’étal, au bout du port\u00a0? Je suis celle qui fait de grands signes.' }],
      objectifs: [fini(), { txt: 'Rouler comme il faut, 95\u00a0% du trajet', test: T('respect', 95) }, { txt: 'Dépasser le cycliste à un mètre au moins', test: T('propres', 1) }], montre: ['respect'] },

    { id: 'creneau', n: 3, nom: 'Une place au soleil', chapitre: 'volant', voiture: 'pitchoun', lieu: 'Port de Saint-Jean', duree: 4, niveau: 2,
      heure: 11, meteo: ciel('Grand beau', 0.1, 2000, 40000, vent(120, 2, 0), 0, 0.1), ferme: false, trafic: 0, qui: 'Le garçon de café',
      brief: 'Trois places, trois tailles. La dernière impressionne toujours les terrasses.', fin: 'La terrasse a applaudi. Quelqu’un a offert une orangeade.',
      zone: { x: 10657.8, y: 1.1, z: -4140.8, cap: 150, long: 40, large: 34, type: 'chaussee', adherence: 1 }, depart: { u: -11, w: 0, cap: 0 },
      etapes: [
        { type: 'garer', txt: 'D’abord en bataille, entre les deux voitures\u00a0: le nez devant.', place: { u: 11, w: 9, cap: 90, long: 5.4, large: 2.9, forme: 'bataille' }, voisines: [voisine(8, 9, 90, 1), voisine(14, 9, 90, 2)], passage: true, apres: 'Propre. Le monsieur d’à côté peut même ouvrir sa portière.' },
        { type: 'garer', txt: 'Créneau tranquille\u00a0: dépassez la place, puis reculez dedans.', place: { u: 1, w: -10.5, cap: 180, long: 6.4, large: 2.3, forme: 'creneau' }, voisines: [voisine(6.15, -10.5, 180, 3), voisine(-4.15, -10.5, 180, 4)], passage: true, apres: 'Joli. La suivante est plus courte. Beaucoup plus courte.' },
        { type: 'garer', txt: 'Cinq mètres soixante-dix, pas un centimètre de plus. Doucement, braquez tôt.', place: { u: -8.95, w: -10.5, cap: 180, long: 5.7, large: 2.2, forme: 'creneau' }, voisines: [voisine(-4.15, -10.5, 180, 4), voisine(-13.75, -10.5, 180, 0)] }],
      objectifs: [fini(), { txt: 'Trois manœuvres au plus par place', test: T('manoeuvres', 3) }, { txt: 'Ne rien toucher du tout', test: T('soin') }], montre: [] },

    /* ---------- Petits services */
    { id: 'oeufs', n: 4, nom: 'Douze douzaines d’œufs', chapitre: 'services', voiture: 'bastidon', lieu: 'Du col à Èze village', duree: 4, niveau: 2,
      heure: 7, meteo: ciel('Brume du matin', 0.4, 900, 7000, vent(20, 1, 0), 0, 0.1), ferme: false, trafic: 0.1, qui: 'La fermière', charge: 60,
      brief: 'Cent quarante-quatre œufs et pas une boîte fermée. La route descend. Bonne chance.', fin: 'Le chef a compté deux fois. L’omelette attendra, et c’est tant mieux.',
      trajet: { par: ['col-eze', 'eze-village'], apres: 60 }, fragile: { objet: 'oeufs', nombre: 144 },
      etapes: [
        { type: 'embarquer', colis: true, a: { q: 45 }, long: 18, txt: 'Avancez jusqu’à la fermière pour charger.', qui: 'La fermière', dit: 'Ils sont du matin. Freinez avant le virage, jamais dedans, et ils ne sentiront rien.', passage: true },
        { type: 'rouler', a: { f: 0.8 }, txt: 'Descendez en douceur\u00a0: l’épingle d’abord, le village ensuite.', passage: true },
        { type: 'arreter', a: 'eze-village', long: 24, attend: true, txt: 'Arrêtez-vous devant les cuisines, au village.', qui: 'Le chef', dit: 'Je vous vois arriver\u00a0! Tout doux, les derniers mètres sont les pires.' }],
      objectifs: [fini(), { txt: 'Au moins 80\u00a0% des œufs intacts', test: T('intact', 80) }, { txt: 'Au moins 92\u00a0% des œufs intacts', test: T('intact', 92) }],
      limites: [{ type: 'fragile', valeur: 5, txt: 'Il ne reste qu’une grande omelette. La fermière en a d’autres\u00a0: on recommence\u00a0?' }], montre: ['fragile'] },

    { id: 'boulanger', n: 5, nom: 'Avant que ça refroidisse', chapitre: 'services', voiture: 'bastidon', lieu: 'De Villefranche à Beaulieu', duree: 6, niveau: 2,
      heure: 6.2, meteo: ciel('Aube claire', 0.2, 1700, 30000, vent(10, 1, 0), 0, 0.1), ferme: false, trafic: 0.15, qui: 'Le boulanger',
      brief: 'Cinq portes, cinq baguettes tièdes. Le quartier se réveille à l’odeur.', fin: 'Cinq portes, cinq sourires. Il vous reste un croissant\u00a0: il est pour vous.',
      depart: { q: 44 },
      trajet: { par: ['villefranche-darse', 'beaulieu-gare'], apres: 60 },
      etapes: [
        { type: 'livrer', txt: 'Cinq portes sur votre route\u00a0: arrêtez-vous juste devant.', dit: 'Elles sortent du four. Dans dix minutes, ce ne sera plus que du pain.', passage: true, tol: 9,
          lieux: [
            { a: { f: 0.17 }, nom: 'Madame Orsini', dit: 'Six heures et quart, et encore chaude\u00a0! Vous volez, ma parole.' },
            { a: { f: 0.36 }, nom: 'Le pêcheur', dit: 'Jetez-la, je rattrape. Bien visé.' },
            { a: { f: 0.55 }, nom: 'Les jumeaux', dit: 'C’est moi qui la prends\u00a0! Non, c’est moi\u00a0!' },
            { a: { f: 0.74 }, nom: 'La pianiste', dit: 'Je vous ai entendu arriver en si bémol.' },
            { a: { f: 0.93 }, nom: 'Le docteur Ferrié', dit: 'Du pain chaud à jeun\u00a0: je vous le prescris tous les matins.' }] }],
      objectifs: [fini(), { txt: 'Tout livré en moins de 8\u00a0min\u00a010', test: T('temps', 490) }, { txt: 'Jamais à plus de 2\u00a0m de la porte', test: T('porte', 2) }], montre: ['temps', 'respect'] },

    { id: 'taxi', n: 6, nom: 'Taxi pressé, client douillet', chapitre: 'services', voiture: 'nacre', lieu: 'De Cap-d’Ail à Monaco', duree: 8, niveau: 3,
      heure: 18, meteo: ciel('Lumière du soir', 0.25, 1700, 30000, vent(200, 2, 0), 0, 0.15), ferme: false, trafic: 0.4, qui: 'Le client',
      brief: 'Il a peu de temps, un smoking et l’estomac fragile. Sans secousse, sans excès, et à l’heure.', fin: 'Pas un pli au smoking. Il a laissé un pourboire et une carte de visite illisible.',
      trajet: { par: ['capdail-gare', 'place-casino'], apres: 25 },
      etapes: [
        { type: 'embarquer', a: { q: 55 }, long: 18, txt: 'Votre client vous attend à la gare.', qui: 'Le client', dit: 'Place du Casino, je vous prie. Vite, mais que je ne m’en aperçoive pas.', passage: true },
        { type: 'rouler', a: { f: 0.55 }, txt: 'Lisez loin, freinez tôt\u00a0: il ne doit rien sentir.', passage: true },
        { type: 'arreter', a: 'place-casino', long: 24, txt: 'Déposez-le sur la place, tout en douceur.', dit: 'Nous y sommes presque. Mon nœud papillon tient, le reste aussi.' }],
      objectifs: [fini(), { txt: 'Confort d’au moins 70\u00a0%', test: T('confort', 70) }, { txt: 'Arriver en moins de 10\u00a0min', test: T('temps', 600) }], montre: ['confort', 'temps'] },

    { id: 'glaces', n: 7, nom: 'Quarante parfums', chapitre: 'services', voiture: 'bastidon', lieu: 'Du port de Nice aux Marinières', duree: 9, niveau: 3,
      heure: 15, meteo: ciel('Canicule', 0.05, 2500, 22000, vent(300, 2, 0), 0, 0.1), ferme: false, trafic: 0.4, qui: 'Le glacier', charge: 120,
      brief: 'La glacière est en panne. Le citron tiendra, la pistache, rien n’est moins sûr.', fin: 'Trente mètres de queue sur la plage et pas une boule par terre. Bravo.',
      trajet: { par: ['port-nice', 'marinieres'], apres: 25 }, fragile: { objet: 'glaces', nombre: 40, gain: 3, fond: 0.02 },
      etapes: [
        { type: 'rouler', a: { f: 0.45 }, txt: 'La glace fond\u00a0: ni détour, ni secousse. L’ombre l’aide un peu.', dit: 'Quarante bacs, trente-cinq degrés dehors. Je ne vous regarde pas partir, ça me fait trop de peine.', passage: true },
        { type: 'rouler', a: { f: 0.8 }, txt: 'Encore un effort\u00a0: la plage est en bas.', dit: 'La fraise m’inquiète. La fraise m’a toujours inquiété.', passage: true },
        { type: 'arreter', a: 'marinieres', long: 26, txt: 'Arrêtez-vous à la plage des Marinières.' }],
      objectifs: [fini(), { txt: 'Au moins 55\u00a0% des glaces sauvées', test: T('intact', 55) }, { txt: 'Au moins 70\u00a0% des glaces sauvées', test: T('intact', 70) }],
      limites: [{ type: 'fragile', valeur: 3, txt: 'Il ne reste qu’un lac multicolore. Délicieux, mais invendable\u00a0: on recommence\u00a0?' }], montre: ['fragile'] },

    { id: 'noces', n: 8, nom: 'Le convoi des mariés', chapitre: 'services', voiture: 'farandole', lieu: 'D’Èze village à la mer', duree: 20, niveau: 3,
      heure: 16, meteo: ciel('Beau temps', 0.2, 1800, 35000, vent(150, 2, 0), 0, 0.15), ferme: false, trafic: 0.1, qui: 'La mariée',
      brief: 'Vous ouvrez la marche. Derrière, quatre voitures, un accordéon et la grand-mère.', fin: 'Tout le monde est arrivé, même l’accordéon. La grand-mère réclame le même chauffeur pour ses quatre-vingt-dix ans.',
      trajet: { par: ['eze-village', 'eze-gare'], apres: 60 },
      etapes: [
        { type: 'convoi', a: { fin: 130 }, nombre: 4, ecartMax: 110, genres: ['cabriolet', 'berline', 'citadine', 'fourgon'], txt: 'Emmenez le convoi jusqu’à la mer sans semer personne.', dit: 'Pas trop vite, le voile s’envole\u00a0! Et regardez derrière vous de temps en temps.', seme: ['On a perdu l’accordéon\u00a0! Attendez-nous un peu.', 'La grand-mère ne vous voit plus. Elle commence à donner son avis.'], passage: true },
        { type: 'arreter', a: { fin: 62 }, long: 30, txt: 'Arrêtez-vous devant la gare, au bord de la mer.' }],
      objectifs: [fini(), { txt: 'Convoi groupé 90\u00a0% du temps', test: T('ecart', 90) }, { txt: 'Confort d’au moins 85\u00a0%', test: T('confort', 85) }], montre: ['confort'] },

    /* ---------- Carte postale */
    { id: 'album', n: 9, nom: 'L’album photo', chapitre: 'carte', voiture: 'farandole', lieu: 'Du port de Nice à la rade', duree: 6, niveau: 2,
      heure: 18.5, meteo: ciel('Lumière du soir', 0.3, 1800, 38000, vent(220, 2, 0), 0, 0.15), ferme: false, trafic: 0.2, qui: 'Suzanne',
      brief: 'Une pellicule, cinq vues. Garez-vous, visez, respirez.', fin: 'Cinq vues dans la boîte, et le soleil juste en dessous. Il n’y a plus qu’à écrire les cartes.',
      trajet: { it: 'basse', de: { q: 75 }, a: 'bv-darse', apres: 90 },
      etapes: [
        { type: 'photo', a: 'bv-falaises', tol: 9, sujet: 'la baie des Anges', txt: 'Première vue\u00a0: la baie des Anges, plein sud-ouest.', dit: 'La lumière tombe vite. Cinq arrêts, et rien de flou, s’il vous plaît.', passage: true },
        { type: 'photo', a: 'bv-cap-nice', tol: 9, sujet: 'le large', txt: 'Deuxième vue\u00a0: le large, avec un peu d’horizon.', passage: true },
        { type: 'photo', a: 'bv-gaton', tol: 8, sujet: 'le phare du cap Ferrat', vers: { x: 10172, z: -2318, haut: 66 }, txt: 'Troisième vue\u00a0: le phare du cap Ferrat, tout là-bas.', passage: true },
        { type: 'photo', a: 'bv-madame', tol: 9, sujet: 'la rade de Villefranche', txt: 'Quatrième vue\u00a0: la rade, quand elle s’ouvre.', passage: true },
        { type: 'photo', a: 'bv-darse', tol: 9, sujet: 'le cap Ferrat, de l’autre côté de l’eau', txt: 'Dernière vue\u00a0: le cap Ferrat, de l’autre côté de l’eau.' }],
      objectifs: [fini(), { txt: 'Note moyenne d’au moins 3,5 sur 5', test: T('photos', 3.5) }, { txt: 'Les cinq vues avant le coucher du soleil', test: T('temps', 420) }], montre: ['temps'] },

    { id: 'cap', n: 10, nom: 'Le tour du cap', chapitre: 'carte', voiture: 'farandole', lieu: 'Cap Ferrat', duree: 16, niveau: 3,
      heure: 10, meteo: ciel('Grand beau', 0.1, 2000, 45000, vent(110, 2, 0), 0, 0.1), ferme: false, trafic: 0.1, qui: 'Le chronométreur',
      brief: 'Vingt-six à l’heure de moyenne, ni plus, ni moins. C’est une balade, pas une course.', fin: 'Le cap est bouclé et l’aiguille n’a pas bronché. Un vrai métronome.',
      trajet: { it: 'ferrat', de: 'saint-jean-port', a: { fin: 90 }, apres: 60 },
      etapes: [
        { type: 'attendre', s: 3, compte: true, txt: 'Prêt\u00a0? On part au signal, tranquillement.' },
        { type: 'chrono', a: { fin: 90 }, moyenne: 26, controles: [{ f: 0.2 }, { f: 0.4 }, { f: 0.6 }, { f: 0.8 }], txt: 'Tenez 26\u00a0km/h de moyenne\u00a0: ni avance, ni retard.', dit: 'Cinq contrôles. En avance ou en retard, une seconde est une seconde.', passages: true }],
      objectifs: [fini(), { txt: 'Moins de 30\u00a0s d’écart cumulé', test: T('regularite', 30) }, { txt: 'Moins de 12\u00a0s d’écart cumulé', test: T('regularite', 12) }], montre: ['ecart'] },

    { id: 'goutte', n: 11, nom: 'La montagne rend le courant', chapitre: 'carte', voiture: 'nacre', lieu: 'De La Turbie à Cap-d’Ail', duree: 10, niveau: 2,
      heure: 12, meteo: ciel('Beau temps', 0.25, 1700, 35000, vent(180, 2, 0), 0, 0.15), ferme: false, trafic: 0.25, qui: 'L’ingénieure',
      brief: 'Arrivez avec plus d’énergie qu’au départ. La pente fait le plein, si vous l’écoutez.', fin: 'La batterie est plus pleine qu’en haut. La montagne vous dit merci, le compteur aussi.',
      trajet: { it: 'm37' },
      etapes: [
        { type: 'rouler', a: { f: 0.5 }, txt: 'Levez le pied tôt\u00a0: le moteur freine et recharge.', dit: 'La pédale de frein est votre ennemie. Laissez la pente travailler.', passage: true },
        { type: 'rouler', a: { fin: 60 }, txt: 'Continuez en souplesse jusqu’à Cap-d’Ail.', passage: true },
        { type: 'arreter', a: { fin: 25 }, long: 30, txt: 'Arrêtez-vous\u00a0: on relève le compteur.' }],
      objectifs: [fini(), { txt: 'Au moins 0,6\u00a0kWh rendu', test: T('energie', 0.6) }, { txt: 'Au moins 0,9\u00a0kWh rendu', test: T('energie', 0.9) }], montre: ['energie'] },

    { id: 'cinema', n: 12, nom: 'Moteur… Action\u00a0!', chapitre: 'carte', voiture: 'girelle', lieu: 'Moyenne Corniche, à Èze', duree: 4, niveau: 3,
      heure: 19, meteo: ciel('Crépuscule doré', 0.3, 1900, 35000, vent(200, 1, 0), 0, 0.1), ferme: true, trafic: 0, qui: 'La réalisatrice',
      brief: 'Vous doublez la vedette. Restez à côté de la voiture-caméra, au centimètre.', fin: 'Coupez\u00a0! C’est dans la boîte. La vedette dira qu’elle conduisait elle-même.',
      trajet: { it: 'moyenne', de: { lieu: 'eze-village', plus: 260 }, a: { lieu: 'bv-duc', plus: 2300 }, apres: 100 },
      etapes: [
        { type: 'tenir', role: 'camera', d: -1.9, txt: 'Mettez-vous à côté de la voiture-caméra et n’en bougez plus.', qui: 'La réalisatrice', plans: [
          { a: { f: 0.3 }, dq: 0, tol: 4, vitesse: 45, txt: 'Premier plan\u00a0: portière contre portière.', dit: 'On tourne\u00a0! Portière contre portière, et souriez, vous êtes amoureux.' },
          { a: { f: 0.62 }, dq: -13, tol: 5, vitesse: 55, txt: 'Deuxième plan\u00a0: juste derrière elle.', dit: 'Laissez-la filer, restez dans son dos. Vous êtes jaloux.' },
          { a: { f: 0.93 }, dq: 12, tol: 5, vitesse: 45, txt: 'Dernier plan\u00a0: devant elle, sans la semer.', dit: 'Passez devant. Vous avez pardonné. Ne freinez pas, ce serait ambigu.' }] },
        { type: 'arreter', a: { fin: 60 }, long: 90, txt: 'Coupez\u00a0! Arrêtez-vous tranquillement.' }],
      objectifs: [fini(), { txt: 'À la bonne place 80\u00a0% du temps', test: T('ecart', 80) }, { txt: 'À la bonne place 95\u00a0% du temps', test: T('ecart', 95) }], montre: ['ecart'] },

    /* La visite de Mamie Rose. Les faits, et d’où ils viennent :
       – Nietzsche et la montée d’Èze : « Ecce Homo », « Ainsi parlait Zarathoustra », § 4 : la partie « Des vieilles et des nouvelles tables » fut composée
         « pendant la montée des plus pénibles de la gare au merveilleux village maure Èza, bâti au milieu des rochers ».
       – Le chemin de fer de Nice à Monaco : section ouverte à l’exploitation le 19 octobre 1868 (ligne de Marseille-Saint-Charles à Vintimille).
       – Nice, Èze et La Turbie au royaume de Sardaigne jusqu’en 1860 : traité de Turin du 24 mars 1860.
       – Cap-d’Ail commune depuis 1908 : détachée de La Turbie par la loi du 21 mars 1908.
       – Fontvieille gagné sur la mer : terre-plein voulu par le prince Rainier III, construit de la fin des années 1960 au début des années 1970.
       – Port Hercule : Strabon (Géographie, IV, 6, 3) place au port de Monoïkos un temple d’Héraclès Monoïkos. */
    { id: 'guide', n: 13, nom: 'La visite de Mamie Rose', chapitre: 'carte', voiture: 'pitchoun', lieu: 'D’Èze-bord-de-mer à Monaco', duree: 11, niveau: 2,
      heure: 14, meteo: ciel('Beau temps', 0.3, 1700, 35000, vent(180, 2, 0), 0, 0.15), ferme: false, trafic: 0.3, qui: 'Mamie Rose',
      brief: 'Elle connaît chaque virage et vous le dira. Ne la contrariez pas\u00a0: ralentissez pour la vue.', fin: 'Elle a tout raconté et vous avez tout retenu. Ou presque. Même heure la semaine prochaine\u00a0?',
      trajet: { par: ['eze-gare', 'fontvieille', 'port-hercule'], apres: 40 },
      etapes: [
        { type: 'voir', vmax: 25, vite: ['Houlà\u00a0! Je n’ai rien vu du tout, moi. Et je n’ai pas fini mon histoire.', 'Encore une vue qui file. Doucement, mon petit, la mer ne va pas s’en aller.', 'Bon. Je raconterai celle-là à quelqu’un de moins pressé.'],
          txt: 'Passez sous 25\u00a0km/h devant chaque vue\u00a0: Mamie Rose raconte.', qui: 'Mamie Rose', dit: 'La veste est prise\u00a0? Bon. Alors on roule, mais doucement\u00a0: j’ai des choses à raconter.', passage: true, vues: [
          { a: 'bv-calanca', dit: 'De la gare, un sentier grimpe jusqu’au village. Nietzsche y montait à pied, et il dit y avoir composé un morceau de son Zarathoustra. Moi, j’y perdais surtout mon souffle.' },
          { a: 'bv-estel', dit: 'Le train, en bas, il roule de Nice à Monaco depuis octobre 1868. Avant, c’était le bateau, ou les mollets.' },
          { a: 'bv-pissarelles', dit: 'Et dire que jusqu’en 1860, ici, ce n’était pas la France\u00a0: Nice, Èze et La Turbie étaient au royaume de Sardaigne.' },
          { a: { lieu: 'capdail-gare', plus: -120 }, dit: 'Cap-d’Ail n’est une commune que depuis 1908. Avant, on était de La Turbie, tout là-haut. Pour un papier, il fallait du jarret.' },
          { a: 'fontvieille', dit: 'Fontvieille, là, en bas\u00a0? Quand j’étais jeune, c’était la mer. Ils ont mis des rochers, puis de la terre, puis des immeubles.' }] },
        { type: 'arreter', a: 'port-hercule', long: 26, txt: 'Déposez Mamie Rose au port Hercule.', dit: 'Les Anciens avaient mis ici un temple d’Héraclès, Hercule, quoi. Le nom est resté au port, et c’est bien le plus costaud des deux.', passage: true },
        { type: 'questions', txt: 'Mamie Rose vérifie que vous écoutiez.', liste: [
          { txt: 'Alors, qui montait à pied de la gare au village d’Èze\u00a0?', choix: ['Voltaire', 'Nietzsche', 'Napoléon'], bonne: 1 },
          { txt: 'Avant 1860, Nice et Èze appartenaient à quel royaume\u00a0?', choix: ['Le royaume de Sardaigne', 'Le royaume de Naples', 'Le royaume d’Espagne'], bonne: 0 },
          { txt: 'Et qu’est-ce qui est arrivé de Nice à Monaco en 1868\u00a0?', choix: ['L’électricité', 'Le téléphone', 'Le train'], bonne: 2 }] }],
      objectifs: [fini(), { txt: 'Rouler comme il faut, 95\u00a0% du trajet', test: T('respect', 95) }, { txt: 'Trois bonnes réponses à la fin', test: T('reponses', 3) }], montre: ['respect'] },

    /* ---------- Sensations */
    { id: 'sprint', n: 14, nom: 'Le col en apnée', chapitre: 'sensations', voiture: 'girelle', lieu: 'Montée du col d’Èze', duree: 2, niveau: 3,
      heure: 8, meteo: ciel('Matin clair', 0.1, 2200, 45000, vent(0, 2, 0), 0, 0.1), ferme: true, trafic: 0, qui: 'La commissaire',
      brief: 'Cent cinquante-cinq mètres à grimper. Les commissaires ont fermé la route, elle est à vous.', fin: 'Le col est à vous. Vous pouvez respirer.',
      trajet: { it: 'm46', sens: -1 },
      etapes: [
        { type: 'attendre', s: 3, compte: true, txt: 'Au signal…' },
        { type: 'chrono', a: { fin: 40 }, controles: [{ f: 0.45 }], txt: 'Jusqu’au col, d’un seul souffle.', dit: 'Route fermée, personne jusqu’en haut. Freinez avant le virage, pas dedans.' }],
      objectifs: [fini(), { txt: 'Moins de 2\u00a0min', test: T('chrono', 120) }, { txt: 'Moins de 1\u00a0min\u00a040', test: T('chrono', 100) }], montre: ['temps'] },

    { id: 'dixsept', n: 15, nom: 'Dix-sept épingles', chapitre: 'sensations', voiture: 'pitchoun', lieu: 'De Monaco à La Turbie', duree: 11, niveau: 4,
      heure: 9, meteo: ciel('Matin clair', 0.15, 2000, 40000, vent(0, 2, 0), 0, 0.1), ferme: true, trafic: 0, qui: 'La commissaire',
      brief: 'Une petite voiture, dix-sept épingles. Ici, on gagne au freinage.', fin: 'Dix-sept, et pas une de trop. Les freins fument, vous non.',
      trajet: { it: 'd53', sens: -1 },
      etapes: [
        { type: 'attendre', s: 3, compte: true, txt: 'Au signal…' },
        { type: 'chrono', a: { fin: 45 }, controles: [{ f: 0.2 }, { f: 0.4 }, { f: 0.6 }, { f: 0.8 }], passages: true, txt: 'Quatre temps intermédiaires, puis La Turbie.', dit: 'On freine droit, on tourne, on accélère. Dix-sept fois.' }],
      objectifs: [fini(), { txt: 'Moins de 10\u00a0min\u00a040', test: T('chrono', 640) }, { txt: 'Moins de 9\u00a0min\u00a010', test: T('chrono', 550) }], montre: ['temps'] },

    { id: 'gomme', n: 16, nom: 'De travers', chapitre: 'sensations', voiture: 'farandole', lieu: 'Port de Nice, quai fermé', duree: 2, niveau: 4,
      heure: 16, meteo: ciel('Après l’averse', 0.6, 1300, 25000, vent(160, 3, 1), 0.05, 0.25), mouille: 0.8, ferme: true, trafic: 0, niveauMin: 'normal', qui: 'Le docker',
      brief: 'Un quai vide, de l’eau, une propulsion. Enfin.', fin: 'Le quai est tout zébré. Les mouettes n’ont rien compris, mais elles sont restées jusqu’au bout.',
      zone: { lieu: 'quai-nice', long: 116, large: 34, w: 6, type: 'beton' }, depart: { u: -45, w: 2, cap: 0 },
      decor: { pneus: [{ u: 0, w: 16.5, cap: 90, long: 1, large: 112 }, { u: 0, w: -15.5, cap: 90, long: 1, large: 112 }, { u: 57.5, w: 0.5, cap: 90, long: 33, large: 1 }, { u: -57.5, w: 0.5, cap: 90, long: 33, large: 1 }] },
      etapes: [{ type: 'derapage', duree: 90, txt: 'Quatre-vingt-dix secondes de glisse\u00a0: de l’angle, du temps, des enchaînements.', dit: 'Un coup de frein à main, un coup de gaz, et vous regardez où vous voulez aller. Le reste suit.' }],
      objectifs: [fini(), { txt: 'Au moins 1\u00a0000\u00a0points', test: T('derive', 1000) }, { txt: 'Un demi-tour en glisse de chaque côté, d’affilée', test: T('huit') }], montre: ['points'] },

    { id: 'cones', n: 17, nom: 'Le slalom du dimanche', chapitre: 'sensations', voiture: 'pitchoun', lieu: 'Port de Nice, quai fermé', duree: 3, niveau: 3,
      heure: 11, meteo: ciel('Grand beau', 0.15, 2000, 40000, vent(140, 2, 0), 0, 0.15), ferme: true, trafic: 0, qui: 'Le président du club',
      brief: 'Les cônes ont été comptés. Ils le seront aussi après.', fin: 'Quarante portes, un club ravi. On vous garde une place dimanche prochain.',
      zone: { lieu: 'quai-nice', long: 124, large: 36, w: 6, type: 'beton' }, depart: { u: -57, w: -5.5, cap: 0 },
      etapes: [
        { type: 'attendre', s: 3, compte: true, txt: 'Au signal…' },
        { type: 'portes', liste: slalom(), penalite: 4, txt: 'Première manche\u00a0: vingt portes, dans l’ordre.', dit: 'Une porte manquée, quatre secondes. Un cône couché, un cône couché.', apres: 'Et on recommence, plus vite. Vous connaissez le chemin.', passage: true },
        { type: 'portes', liste: slalom(), penalite: 4, txt: 'Seconde manche\u00a0: les mêmes, en mieux.' }],
      objectifs: [fini(), { txt: 'Les deux manches en moins de 1\u00a0min\u00a045', test: T('chrono', 105) }, { txt: 'Aucun cône couché, aucune porte manquée', test: T('cones', 0) }], montre: ['temps'] },

    { id: 'cousin', n: 18, nom: 'Le cousin devant', chapitre: 'sensations', voiture: 'girelle', lieu: 'Des Quatre Chemins au col d’Èze', duree: 5, niveau: 3,
      heure: 17, meteo: ciel('Beau temps', 0.2, 1900, 38000, vent(200, 2, 0), 0, 0.15), ferme: true, trafic: 0, qui: 'Le cousin',
      brief: 'Il dit qu’il connaît un raccourci. Il n’y en a pas. Gardez-le en vue.', fin: 'Il prétend qu’il vous attendait. Laissez-le dire, il a payé le café.',
      trajet: { it: 'grande', de: 'quatre-chemins', a: 'col-eze', apres: 80 },
      propos: [{ f: 0.35, dit: 'Pas mal. Ma grand-mère prend ce virage plus vite, mais pas mal.' }, { f: 0.72, dit: 'Le raccourci\u00a0? Il est là, sous vos roues. C’était la route.' }],
      etapes: [
        { type: 'suivre', a: 'col-eze', role: 'cousin', genre: 'coupe', teinte: 11, avance: 30, min: 15, max: 60, perdu: 130, allure: 0.42, vmax: 24, txt: 'Restez entre 15 et 60\u00a0mètres derrière lui.', dit: 'On me suit, hein\u00a0? Je passe par le raccourci\u00a0!', seme: 'Ça dort, derrière\u00a0? Je lève le pied, allez.', passage: true }],
      objectifs: [fini(), { txt: 'À bonne distance 75\u00a0% du temps', test: T('ecart', 75) }, { txt: 'Jamais touché, jamais perdu de vue', test: T('jamais') }], montre: ['ecart'] },

    /* ---------- Sang-froid */
    { id: 'orage', n: 19, nom: 'L’orage du col', chapitre: 'sangfroid', voiture: 'nacre', lieu: 'Du col d’Èze à La Turbie', duree: 7, niveau: 4,
      heure: 21, meteo: avec(ciel('Orage', 1, 600, 3500, vent(90, 11, 6), 1, 0.7), { visibilite: 110, dessus: 495, epaisseur: 30 }), mouille: 1, orage: true, ferme: false, trafic: 0.05, qui: 'Madame Vial',
      brief: 'Le ciel est tombé sur la Grande Corniche. On vous attend à La Turbie, entier.', fin: 'Trempé, entier, à l’heure de la soupe. Le ciel, lui, se demande encore ce qui s’est passé.',
      trajet: { it: 'grande', de: { lieu: 'col-eze', plus: 10 }, a: { fin: 40 }, apres: 30 },
      decor: { rochers: [{ a: { f: 0.21 }, d: 2.3, long: 1.6, large: 0.5, haut: 0.5, tourne: 70 }, { a: { f: 0.47 }, d: 2.4, long: 1.9, large: 0.5, haut: 0.5, tourne: 60 }, { a: { f: 0.72 }, d: 2.4, long: 1.6, large: 0.5, haut: 0.5, tourne: 80 }] },
      etapes: [
        { type: 'rouler', a: { f: 0.35 }, txt: 'Il pleut à verse\u00a0: ralentissez, freinez deux fois plus tôt.', dit: 'La soupe est au chaud, prenez votre temps. Et attention aux branches sur la droite.', passage: true },
        { type: 'rouler', a: { f: 0.7 }, txt: 'Le brouillard va et vient. Gardez une vue sur le bord de la route.', dit: 'On ne voit plus le clocher. Vous voyez le bord\u00a0? Alors tout va bien.', passage: true },
        { type: 'arreter', a: { fin: 45 }, long: 34, attend: true, txt: 'La Turbie, enfin. Arrêtez-vous sous les lampadaires.' }],
      objectifs: [fini(), { txt: 'Sans aucun choc', test: T('soin') }, { txt: 'Confort d’au moins 80\u00a0%', test: T('confort', 80) }], montre: ['confort'] },

    { id: 'freins', n: 20, nom: 'Plus de freins', chapitre: 'sangfroid', voiture: 'bastidon', lieu: 'Descente de la Tête de Chien', duree: 5, niveau: 5,
      heure: 15, meteo: ciel('Beau temps', 0.2, 1900, 35000, vent(180, 2, 0), 0, 0.15), ferme: true, trafic: 0, qui: 'Le mécano', charge: 150,
      brief: 'La pédale est molle\u00a0? Levez le pied, le moteur la retiendra. Le lit de gravier est au bout, et les gendarmes ont vidé la route.', fin: 'Arrêté pile. Le mécano a regardé dessous, puis il vous a regardé, puis il a enlevé sa casquette.',
      trajet: { it: 'm37', de: { q: 60 }, a: { q: 4300 }, apres: 20 },
      etapes: [
        { type: 'panne', quoi: 'freins', de: { q: 180 }, jusque: { q: 900 }, lit: { q: 4205 }, long: 40, reste: 0, txt: 'Pied levé, et le frein à main par petites touches.', dit: 'Descendez-la-moi au garage, j’écoute les freins par téléphone.',
          dit1: 'Je n’aime pas ce bruit. Levez le pied, tout de suite. Si c’est vous qui passez les vitesses\u00a0: en deuxième, et le moteur la retient.', dit2: 'Il n’y a plus de freins. On respire\u00a0: pied levé, frein à main par petites touches, et le gravier au bout.' }],
      objectifs: [fini(), { txt: 'Jamais au-dessus de 60\u00a0km/h', test: T('vitesse', 60) }, { txt: 'Arrêt au milieu du gravier', test: T('gravier', 9) }], montre: ['freins'] },

    { id: 'lune', n: 21, nom: 'Sans lune', chapitre: 'sangfroid', voiture: 'farandole', lieu: 'D’Èze au Jardin exotique', duree: 7, niveau: 3,
      heure: 23, meteo: ciel('Nuit noire', 0.35, 1600, 25000, vent(0, 1, 0), 0, 0.1), ferme: false, trafic: 0, nuit: true, phares: 2, qui: 'La radio',
      brief: 'Phares pour voir, codes pour croiser. La politesse, la nuit, c’est de la lumière.', fin: 'Personne n’a plissé les yeux. C’est à cela qu’on reconnaît les gens bien élevés.',
      trajet: { par: ['eze-village', 'jardin-exotique'], apres: 60 }, decor: { croise: [0.13, 0.24, 0.33, 0.45, 0.54, 0.66, 0.77, 0.88] },
      etapes: [
        { type: 'rouler', a: { f: 0.5 }, txt: 'Quelqu’un en face\u00a0? Passez en codes. Il est passé\u00a0? Rallumez.', dit: 'Vingt-trois heures, pas de lune, et la mer que l’on devine. Bonsoir à ceux qui roulent.', passage: true },
        { type: 'rouler', a: { fin: 110 }, txt: 'Continuez, un œil sur la route, un doigt sur les phares.', passage: true },
        { type: 'arreter', a: { fin: 62 }, long: 40, txt: 'Le Jardin exotique est là. Arrêtez-vous.' }],
      objectifs: [fini(), { txt: 'N’éblouir personne, et rallumer après', test: T('eblouis') }, { txt: 'Sans choc et en moins de 7\u00a0min\u00a030', test: { type: 'tous', liste: [T('soin'), T('temps', 450)] } }], montre: ['phares', 'temps'] },

    { id: 'reserve', n: 22, nom: 'Le voyant est allumé', chapitre: 'sangfroid', voiture: 'pitchoun', lieu: 'De La Turbie à Cap-d’Ail', duree: 10, niveau: 3,
      heure: 13, meteo: ciel('Beau temps', 0.15, 2000, 40000, vent(180, 2, 0), 0, 0.1), ferme: false, trafic: 0.15, qui: 'Le pompiste', reservoir: 0.0085, litres: 35,
      brief: 'Il reste un verre d’essence et sept kilomètres. Heureusement, ça descend.', fin: 'Le pompiste a secoué le bidon, puis la tête, puis votre main.',
      trajet: { it: 'm37' }, depart: { q: 14 },
      etapes: [
        { type: 'rouler', a: { f: 0.5 }, txt: 'Laissez descendre\u00a0: en roue libre, elle ne boit presque rien.', dit: 'Je suis ouvert jusqu’à treize heures trente. Enfin, si vous arrivez.', passage: true },
        { type: 'rouler', a: { fin: 60 }, txt: 'Presque plat\u00a0: gardez l’élan, sans gêner derrière.', passage: true },
        { type: 'arreter', a: { fin: 25 }, long: 34, attend: true, txt: 'Le pompiste vous fait signe. Laissez-la glisser.' }],
      objectifs: [fini(), { txt: 'Garder au moins 0,05\u00a0L au fond', test: T('conso', 0.05) }, { txt: 'Garder au moins 0,1\u00a0L au fond', test: T('conso', 0.1) }],
      limites: [{ type: 'panne', txt: 'Plus une goutte. On vous pousse jusqu’en haut, et vous retentez\u00a0?' }], montre: ['carburant'] },

    { id: 'rochers', n: 23, nom: 'La route a bougé', chapitre: 'sangfroid', voiture: 'bastidon', lieu: 'Basse Corniche, cap Estel', duree: 7, niveau: 4,
      heure: 7, meteo: ciel('Après la pluie', 0.7, 1100, 18000, vent(60, 3, 1), 0, 0.4), mouille: 0.5, ferme: true, trafic: 0, qui: 'Le chef de chantier',
      brief: 'Un éboulis cette nuit. Ouvrez la voie aux agents, au pas, et posez les plots.', fin: 'La route est rouverte. Les agents vous laissent le dernier café du thermos.',
      trajet: { it: 'basse', de: { lieu: 'bv-estel', plus: -60 }, a: { lieu: 'bv-estel', plus: 1150 }, apres: 30 },
      decor: { rochers: [{ a: { q: 230 }, d: 2.4, long: 2.4, large: 2.0 }, { a: { q: 252 }, d: -2.2, long: 2.2, large: 2.2 }, { a: { q: 275 }, d: 2.6, long: 2.6, large: 1.9 }, { a: { q: 520 }, d: -2.6, long: 2.4, large: 2.2 }, { a: { q: 545 }, d: 2.4, long: 2.2, large: 2.0 }, { a: { q: 800 }, d: 2.8, long: 2.0, large: 2.0 }] },
      etapes: [
        { type: 'rouler', a: { q: 320 }, txt: 'Première chicane\u00a0: au pas, entre les blocs.', dit: 'Allez-y au pas. Il y a la place, mais pas pour l’amour-propre.', passage: true },
        { type: 'plots', txt: 'Longez les repères et posez un plot sur chacun.', dit: 'Quatre plots, un par repère. Ils tombent du coin arrière droit\u00a0: visez bien.', liste: [{ a: { q: 370 }, d: 1.9 }, { a: { q: 395 }, d: 1.9 }, { a: { q: 420 }, d: 1.9 }, { a: { q: 445 }, d: 1.9 }], passage: true },
        { type: 'rouler', a: { q: 610 }, txt: 'Deuxième chicane, puis la ligne droite.', passage: true },
        { type: 'reculer', m: 40, txt: 'Le camion doit passer\u00a0: reculez de quarante mètres.', dit: 'Halte\u00a0! Le camion-benne arrive. Reculez de quarante mètres, bien droit.', passage: true },
        { type: 'rouler', a: { q: 1100 }, txt: 'La voie est libre\u00a0: ouvrez la route jusqu’aux agents.', dit: 'C’est bon, il est passé. Terminez, on vous suit.' },
        { type: 'arreter', a: { fin: 45 }, long: 40, txt: 'Arrêtez-vous près des agents.' }],
      objectifs: [fini(), { txt: 'Ne rien toucher', test: T('soin') }, { txt: 'Plots posés à moins de 70\u00a0cm', test: T('plots', 0.7) }], montre: [] },

    /* ---------- Grand voyage */
    { id: 'bateau', n: 24, nom: 'Le dernier bateau', chapitre: 'voyage', voiture: 'nacre', lieu: 'D’Èze village au port Hercule', duree: 18, niveau: 4,
      heure: 19.584, meteo: ciel('Crépuscule', 0.35, 1700, 30000, vent(120, 3, 1), 0, 0.2), ferme: false, trafic: 0.4, qui: 'Le capitaine',
      brief: 'La navette part à 19\u00a0h\u00a056. Elle n’attend personne, mais vous connaissez la route.', fin: 'La passerelle s’est levée juste derrière vous. Le capitaine a fait semblant de ne pas sourire.',
      trajet: { par: ['eze-village', 'port-hercule'], apres: 30 },
      propos: [{ f: 0.25, dit: 'Les derniers passagers montent. On a une dame, trois valises et un canari.' }, { f: 0.8, dit: 'Le café est tiède, les amarres sont encore mises. Prenez le temps de bien faire.' }],
      etapes: [
        { type: 'rouler', a: { f: 0.6 }, txt: 'Le port Hercule avant le départ. La route est à votre choix.', dit: 'Ici la navette. Dix-neuf heures cinquante-six, c’est dix-neuf heures cinquante-six.', passage: true },
        { type: 'rouler', a: { fin: 140 }, txt: 'Monaco. Laissez passer, le temps est de votre côté.', dit: 'Je vois des phares sur la corniche. Si c’est vous, continuez comme ça.', passage: true },
        { type: 'arreter', a: 'port-hercule', long: 30, attend: true, txt: 'Au port, quelqu’un vous fait signe\u00a0: arrêtez-vous.' }],
      objectifs: [fini(), { txt: 'Rouler comme il faut, 90\u00a0% du trajet', test: T('respect', 90) }, { txt: 'Embarquer avec 2\u00a0min d’avance', test: T('avance', 120, 1260) }],
      limites: [{ type: 'temps', valeur: 1260, txt: 'La navette s’éloigne, tous feux allumés. Il y en a une autre dans une minute, si vous repartez d’Èze.' }], montre: ['temps', 'respect'] },

    { id: 'regularite', n: 25, nom: 'La boucle d’argent', chapitre: 'voyage', voiture: 'farandole', lieu: 'La grande boucle, par Èze et Villefranche', duree: 45, niveau: 4,
      heure: 10, meteo: ciel('Grand beau', 0.2, 1900, 42000, vent(150, 2, 0), 0, 0.15), ferme: false, trafic: 0.2, qui: 'Le chronométreur',
      brief: 'Une carte, un chronomètre, une moyenne\u00a0: 32. L’élégance fera le reste.', fin: 'La boucle est bouclée. On vous remet une médaille en argent et un sandwich.',
      trajet: { par: ['quatre-chemins', 'col-eze', 'eze-village', 'bv-fourche-bas', 'col-villefranche', 'beaulieu-gare', { it: 'm33', q: 700 }, 'bv-lacets', { it: 'm33', q: 6228 }], apres: 4 },
      propos: [
        { f: 0.07, dit: 'Trente-deux, c’est une moyenne\u00a0: un peu plus vite en ligne droite, un peu moins dans les épingles.' },
        { f: 0.32, dit: 'On m’a demandé si c’était une course. J’ai répondu que non, c’était pire.' },
        { f: 0.56, dit: 'Moitié du chemin. La montre, elle, ne s’est pas arrêtée pour regarder la rade.' },
        { f: 0.82, dit: 'Il reste la montée. Gardez un œil sur l’écart, l’autre sur la route.' }],
      etapes: [
        { type: 'attendre', s: 3, compte: true, txt: 'Prêt\u00a0? On part au signal.' },
        { type: 'chrono', a: { fin: 12 }, moyenne: 32, controles: [{ f: 0.12 }, { f: 0.25 }, { f: 0.38 }, { f: 0.5 }, { f: 0.62 }, { f: 0.75 }, { f: 0.88 }], passages: true, txt: 'Huit contrôles à 32\u00a0km/h de moyenne.', dit: 'Huit contrôles, une moyenne. Le premier qui accélère a perdu, le premier qui flâne aussi.' }],
      objectifs: [fini(), { txt: 'Moins de 90\u00a0s d’écart cumulé', test: T('regularite', 90) }, { txt: 'Moins de 45\u00a0s d’écart cumulé', test: T('regularite', 45) }], montre: ['ecart'] },

    { id: 'tour', n: 26, nom: 'Le grand tour des corniches', chapitre: 'voyage', voiture: 'farandole', auChoix: true, lieu: 'Nice, Monaco, La Turbie, Nice', duree: 57, niveau: 5,
      heure: 7, soleil: true, meteo: ciel('Grand beau', 0.2, 1900, 42000, vent(150, 2, 0), 0, 0.15), ferme: false, trafic: 0.25, qui: 'Marcel',
      brief: 'Trois routes, une journée, toute la côte. Prenez de l’eau. On peut s’arrêter et reprendre un autre jour.', fin: 'Quarante-quatre kilomètres, trois corniches, une journée. Vous pouvez rendre les clés… ou les garder.',
      trajet: { par: ['port-nice', 'bv-falaises', 'bv-darse', 'beaulieu-gare', 'bv-calanca', 'bv-pissarelles', 'port-hercule', 'place-casino', 'bv-mules', 'turbie', 'bv-forna', 'col-eze', 'bv-justice', 'quatre-chemins', 'observatoire', 'port-nice'], apres: 40 },
      etapes: [
        { type: 'rouler', a: { lieu: 'bv-darse', plus: 0 }, txt: 'Par la Basse Corniche, jusqu’à la rade.', dit: 'Le plein est fait, les croissants sont derrière. Première étape\u00a0: la rade.', passage: true },
        { type: 'rouler', a: 'beaulieu-gare', txt: 'Beaulieu, en suivant la mer.', passage: true },
        { type: 'rouler', a: 'bv-pissarelles', txt: 'Sous les falaises, jusqu’à Cap-d’Ail.', dit: 'Regardez à gauche\u00a0: la montagne tombe dans la mer. Bon, regardez vite, et regardez la route.', passage: true },
        { type: 'rouler', a: 'port-hercule', txt: 'Monaco et son port.', passage: true },
        { type: 'rouler', a: 'bv-mules', txt: 'Montez vers Beausoleil\u00a0: ça tourne, ça grimpe.', dit: 'On quitte la mer. Elle nous rattrapera au prochain virage.', passage: true },
        { type: 'rouler', a: 'turbie', txt: 'La Turbie, tout en haut.', passage: true },
        { type: 'rouler', a: 'col-eze', txt: 'La Grande Corniche, jusqu’au col d’Èze.', dit: 'Voilà la plus belle. On ne dit rien, on regarde.', passage: true },
        { type: 'rouler', a: 'quatre-chemins', txt: 'Le col des Quatre Chemins, puis la descente.', passage: true },
        { type: 'rouler', a: { fin: 120 }, txt: 'Redescendez vers le port, en douceur.', dit: 'Nice, en bas. On dirait que quelqu’un a allumé la ville pour vous.', passage: true },
        { type: 'arreter', a: { fin: 42 }, long: 40, txt: 'Le port Lympia. Coupez le contact, vous avez fait le tour.' }],
      objectifs: [fini(), { txt: 'Rouler comme il faut, 90\u00a0% du trajet', test: T('respect', 90) }, { txt: 'Pas un choc du début à la fin', test: T('soin') }], montre: ['respect'] }
  ];

  /* ========================
   * 2. Les dessins : la carte, les voitures de profil, les ciels et la route
   * ======================== */
  /* La carte : 1 unité = 8 m, x_carte = (x − 5200) / 8, y_carte = (z + 12200) / 8. Rivage et relief du décor, axes des vraies routes
     (BD TOPO) et trajets des missions, simplifiés une fois pour toutes par tests/outils/carte-voiture.js. */
  var CW = 1712, CH = 1287;
  /* TRACÉS : début (tests/outils/carte-voiture.js) */
  var TERRE = [
    'M2 -1l-2 2 0 996 2 2 14-1 6 2 6-3 34-3 16-1 32 1 11 5 1 2 0 6 2 2 6 0 16 6 6-4 4-1 14 4 6 0 14 4 2-1-1 2 7 5 19 19 3 1 1-1-1-2-2 0-10-11-10-9-2 2 2-2-10-7-2-3-2 0-2-1-13-17-2-4 1-6 2-3 4-1 3-2-1-2-4 0-2-2 0-4 4-1 2-5 0-4-4-4 2-16 18 0 1 2-1 26-2 6-5 4-1 2 5 6 2 2-1 11 2 0 2-1 28 6 1 2-4 16 1 1 4-3 2-10 2-2 2 0 4 4 2 4-1 4 3 4 1-2 3-2 4 6 6 3 2 0 4 3 8 2 8 4 0 10 6 4 2 2 0 18-2 6-4 6 2 2 0 8 2 2 12 6 4 6 4-2 2 0 6-8 8-2 2 2 2 1 6-2 4 0 4 2 8-3 10 2 4 2 4-1 2 2 4-2 4 2 4-1 6 3 4 7 2 0 18-10 1-6 5-6 3-8 5-5 1-3-1-6 4-4 0-4-1-10 3-4-2-16 4-6 2-4 0-14-1-4-1-2-2 0-3-2-3-12-4-3-2-3 1-2-1-10-4-6 2-6-2-4 0-4 4-5 6-5-6-1-3 1-3 9-2 0 3-9-4-2-2-6 5-7 7-7 5-3 2-1 10-8 3 0 1-4 6-6 4-2 6-8 3-12 5-12 0-2-2 1-2 4-2 0-1-1 3-14 5-10-1-12 4-12 4-4 8-3 4 0 2-1 8 0 16 4 13 8 17 18 0 6-3 4-3 0-2 2 2 2 4 1 2 1-1 6-3 2 6 2 3 4 0 4 3 2-2 4 2 4-1 2 2 4 2 8 1 2 4-3 4 4 4-3 6-8 6 2 2-4 2 0 6 2 0 2 4 2 3 4-2 4-1 14 3 2 4 8 12 18 0 12-4 6-5 1-4-2-6 3-2-2-1 2 4 10-1 4 4 4 0 6-4 3-14 7-5 4-9 6-4 4-6 4-2 2-1 6-2 2-1 4 6 24 3 6-2 4 7 6 2 9 10-3 2 2 0 2 3 2 4 12 0 8 4 2 1 2 0 2-5 4-2 4 1 2 4 3 2 0 4 5 6 4-2 4 2 6 8 10-3 6-3 2-1 4-4 6 7 6-3 4 1 6-1 2 0 4 3 8 3 2-1 4 0 4-2 8 5 6 5 4 1 6 6 4 1 4 2 4 3 8 1 1 12-3 4-4 6-1 6-3 8-1 4 3 6 2 2 0 4-4 4 0 10-7 6-5 2-14 10-16 2-10 0-8-1-14-9-46 1-10 2-2-5-12-1-14 3-3 8-5 4 2 2-2 10 4 4 4-2 12 0 10 3 6 3 1 2-2 2-7 0-8 2-4-1-8 1-1 8-3 8 8 6 20 5 10 9 8 3-2-2-4 1-1 16-10 6-7 10-2 4-4 10-2 16-16 4-2 2 0 5-8-3-4-26-5-6 3-12 1-10 9-8 10-6 1-12-6-6-7-6-10-4 0-4-4-8 0-9-10-5-2-4-12-10-10-3-4-4-12-1-1-1 1 1 6-1 2 3 6 4 6 8 6 2 4 1 6-3 4-1 8-3 4-4 0-12-4 0-2 3-4-7-8-6-12 0-10 6-4-6-9-4-11 0-12 5-6-5-9-6-7-4-3-3-7 3-6 3-4-1-1-6 0-6-3-4 1-7-11-1-10-6-6-3-4 1-2-3-4 1-8 2-2 4-2-10-14 1-2-2-2-1-4 8-13 6-6 2 0 2 2 4 1 2 2 4 0 6-4 2 1 2 3 6 1 2-5 0-2 4-8 1-8 8-10 1-1 2 1 2-2-2-4 0-2 4-6 7-8-1-2-7-2 0-4-3-2 2-4-6-3-2 1-1 2 4 12-1 1-4-1-3-2-4-6 4-16 3-4-1-2 5-20 1-2 3-1 16 5 9 2 1 2-3 10-6 22-3 2 0 2 2 1 3-1 0-4 11-36-4-8-10-2-5-4 3-8 4-4 6-4 4 2 0 2 4 6-2 2 2 1 4-3 0-2-2-2-2-4 2-3 24-20 6-1 8 2 6 0 4-1 10-7 6 0 10-3 4 1 4-1 6-4 4-4 10-5 4 0 5-4 2-4-1-8 5-8 0-2-10-4 0-6 7-12 37-36 7-5 12-7 2 0 2 0 8-8 10-5 4-1 6 1 8 5 2-1 2 1 0 2 2 1 8-1 2-2 6-2 8 0 15 12 5 9 8 5 4-2 10 2 10 4 3 2 3 4 18 9 10 7 8 0 8 4 6 0 2-2-2-4-3-4 7-12 6-5 6-2 6-7 4 0 2-1 4-7 6 0 3-4 7-1 4-5 7-4-1-2 0-4 4-3 4-3 4 1 2-2 4-1 2-2 10-4 8 0 4 4 4 1 6-1 20-9 8-1 4 1 10 13 1 6-3 8-4 4-2 4 1 2-4 6-3 2-1 6 3 3 4-1 14-10 10-2 6 2 2-4 8-2 2 1 4 5 12 0 2 2 0 4 2 1 4-3 12 1 4-5 6 0 3 2-1 2 2 3 4 3 3-2 0-4 3-4 1-4-1-4 4-8 6-6 8 3 2-1 4 0 2-1 4 2 6 6 12 6 6 9 10 7 6-3 3-4-3-3-6-2-2-3 1-2 5-4 8-9 27-11 4-4 1-3 4-3 2-4-1-4 7-8 0-2-4 2-2-2 0-8 5-6 9-8 4 0 2 3 2 1 8-1 14 9 1 0 2-2-18-10-1-2 0-4 2-2 10-8 28 18-2 4-1 2 1 1 34-37 23-18-1-2 2 1 1-1-3 0-6 4-4 4-2 0-7-6-5-9-20 1-2-4-6-2-1-12-1-1-8 1-2-4 2-2 8-8 4 0 6 3 10 11 4-2 4-3 4 0 5 9 3-1 3 3 1 12 1-2-1-8 2-2 6 0 7-2 17-17 8 0 2-2 6-7 2-10 3-4-1-6 2-4 8-10 3-8 23-32-2-2-26 34-8 0-6-4-2 2 3 10-1 1-40 14-8-8-3-5-2-10 1-4 6 1 0-4-6 3-2-1-3-9-3-2 0-8 2-6 2-2 22-5 4 0 4 1 4-3 10-1 3 8 1 6-1 2 1 2 2 0 1-4-3-10-2 2 2-2 0-4 18-6 2 0 7 14 2 0 1-2-6-14 5-10-1-4 2-6 0-2 2-4 0-2 2-3 4 0 4-3 2 0 8-20 7-6 4-8 0-4-3-6-10-14 0-4 5-4-5-4 1-8 7-7 4 0 0-3 4-6 6-4 2 0 6 2 1 2-2 2 1 1 2-1 4-6-2-1-2 0-2-3 2-4 4-3 11 15 5 3 12-1 6-6-9-36 9-8 8-5 4-5 0-124-2-2-1710 0zM1646 193l-1 0 1 6 4-2 2-4-6 0zM992 588l-2 1 0 2 3 4 3 5 2 0 1-1-2-6-5-5zM722 773l-2 2-5 12-13 14 4 0 12-12 6-14-2-2zM436 908l-6 7 2 2 1-2 6-6-1-2-2 1z',
    'M2 -3l-4 4 0 432 12-2 12 28 12-9 13 3-14 8-4 32-31 24 0 36 32-13 12 2 2 3-22 12-9 12 9 24 8 0 15-16 7 0 3 4-6 16 33 24 16-7 5-9-15-28-14 1-3-5 19-15 16-4 13-13-11-24 6-20-8-3-4-10-12 2-10-9 22-15 12 4 12-4 11-17 1-13 21-19-7-32-9-16-16-8-5-24 16 12 8-4-20-24-20-9-2-11-10-8 44 13 2-21 10-12-8-16-9-4 0-8-23-35-16-1-17-8 13 0 12 8 11-4-3-9-28-7-3-4 3-4 16-4 4 5 8-2 20 11 1 18 13 20 6 4 12-7 37 51 15 36-16 12 3 24 17 1 4 11-8 8-4 36 4 2 24-18 1-12 30-28-5-16 6-13 30 13 9 24 21 6 3-2-7-16 16-5 1-15 19 3 10-7-18-17-11-31 11-2 4 8 24 14 8-20 16-12-4-16 20 11 33-23-11-28 3-20-8-8 19 1 13-9 1-32-20-52-21-16 10-8 9-28-6-16 34 13 14-13 1-12-3-4-488 0zM554 -3l-4 6-32 1-7 5-14 36 6 8-8 12 6 8 3 16 14 9 0 13 12 14 0 30 57-6-66 36-6 12 28 12-22 4 1 16-16 16 0 8 4 4 16-7 24 1 51-22 21 0-8 2-9 14-27 7-32 23-4 10-18 4 15 20-2 16-39-19-2 19-12 8 14 8-13 8-6 24-9-10-8 14 6 8-9 20 19 16-28 3-28-5-8 6-8 12 19 12 2 8-23 16-2 12 6 12-10 4-8 14-12-6 2-24-4-8-22-15-44 5-32-9-36 7-4 34-50 6 7 12-5 8 4 5 65 43 6 36 14 12-3 12 28 24-7 32 4 36-8 36 17 16-13 24 26 32-27 68 2 72 32 88 36 11 12 9 11-52-4-24-9-16-3-48-16-48 12-32-7-29 32 0 12-11 7-28 9-10 12 9 8-1 6-18 13-8 25 9 12 12 8-3 28 14 20 0 19-20-23-32 36 11 20-4 68-60 27-15 29-6 28 7 50-5 3-12-19-20-45-12 41-20 5-8-3-12 20-3 24-23 4-17 56-12 8-12 8 10 32 1 16 9 12 0 4-5 20 14 4 19 48 20 20-3 19-18 13-24-8-20 14-4-2-21 16-4 8-14 20 17 12-9 17 3-13 5-16 19 2 8 10 7 28-14 4 5 24-3 44 7 24-18 41 4 3 17 9-1 17-12 26-2 8-10 4-41 22-43 18-10 28-2-6-8-3-24 18-28-14-28 9-48 8 1 8 13 4-9 12 6 12-2 30-45 38-32 1-12-11-16 6-5 20 8 4-3 3-8-12-32 5-3 32 6 21-23 4-16-4-8 7-4 16 7 48-27 0-68-4-4-1156 0zM2 443l-4 2 0 36 15 0 2-8-13-30zM618 1116l-3 13 11 22 8-9 9-13-25-13z',
    'M2 -3l-4 4 0 140 4 3 4-11 4 1 24 23 16 3 21-15-7-12-8-12 3-8-13-36 6-8 10 2 4-3 18-27-4-12-18-32-60 0zM106 -3l-3 4 15 40-4 24-20 1-20 10-3 9 14 4 14 16 11 32 20 24 20 0 2 16 6 8 28 1 32 32 6-5 6-21 10 37-14 16 4 13 4 1 16-19 16 4 8-20 16 19 3-18-5-16 9-24 9-8-8-32 8-3 8 5 12-9 1 15 15 45 8-2 16 19 4-6-3-16 7-15 16 12 8-4 8 10 2-3-3-20-9-16 4-4 0-16 26 7 9-3-22-52-23-14-13-18 38-16-21-34-11-2-5-8-272 0zM902 -3l-16 9-39-1-41 21-5-1 0-8-15-2-12 26-48-16-6 12 16 16 2 10-16 7-32 2-12-4-16 14-36-12-9-17-35-28-32 6-5 6 7 12 6 36 16 7 8 16 24-8 8 13 24 7 24-7 4-22 14 6 26 48-8 5-16-6-24 3-15 10-1 25 48-4 44 9 12-7 20 13 72 10 36-1 72-14 8 7 15 2-11 5-32-2-24 19-24 9-28 1-36 9-8-3-16 9-20-3-8 14-16-7-16 14-19-5-1-12-20-5-40 5-13 8-4 4 11 4-23 12-4 8 30 16-57 26-20 18 37 16 29 4-20 20 3 12-7 20-14-20-32-5-32-18-4 3-1 12 9 12-13 16 40 24-31 16-40-2-20 11-23 27-2 32-7 16-11 8 1 20-22-1-12 13-8-9-4 5-5 24 13 12-4 13-8-2-5-11-19-12-11-48 3-20-12-40-24 8-20-11-17 3 3 56 25 44 18 16 4 16 13 12 10 20-2 12-8 8-6 48 3 16 13 5 20-5 16 12 36-20 4 14 24 6 48-8 12-6 4-14 0-16-9-12 4-4 25 5 16 19 20 3 36-11 60-33 4 6 20-11 28-6 0-6-60-2 48-32 8-21 24-2 20-8 3-25 21-5 24-16 4-3-5-12 13-12 53 8-5-20 28-11 2-17 6-6-1 10 13 26 16 3 8 7 16-4 3-20 9-7 1 11 15 1 12 19-3 12 21 12 5 12 37 17 8-25-16-28-3-24 19-8 0-20 9-12 3-4 16 10 8-2 12-21 23 1 5-14 20-9 28-25 45 8-10 28 11 28-12 32 2 6 16-1 60-25 44 12 20-8 12 4-5-32 21-36 15-12 4-12-4-16 3-20-20-44 7-16-1-24 8-12-16-31 44 1 24 15 12-12 20-2 36-17 14-14-22-5-11-19 19-4 12-9 8-23-4-32 28 6 32-9 5-9 3-26 20 3 28-24 16 1 4 15 16 9 24-14 0-48-4-4-808 0zM14 189l-16 4 0 28 60 5 16 20 28 11 16-16-12-12-24-14-8 6-16-1-14-15-30-16zM2 279l-4 2 0 68 4 3 20-7 7 28 9 8 7-4 10-16-8-48-9-16-16-3-20-15z',
    'M2 -3l-4 4 0 76 24 15 6-27 10-18 17-14-21-36-32 0zM174 -3l-6 12-14-3-12 3-1 12 8 12-8 56 5-4 8 2 24 24 16-18 8 23 8 7 33-2 2-20-19-36 49 16 11 19 4-9 20 7-4-42 27 13 18 28 17 0-44-60 3-12 21-8-10-20-164 0zM970 -3l-14 16 34 16-3 4-33-2-8 10-1 16-19 9-12 17-12-20-8 1-8 15-6-2-5-20 2-16-11-9-19 5-21 22-4 12-12 1-12 13-20-3 8 31 14 12-8 8 1 16-12 8 2 4 20 12 19 4 132-10 84-17 6-5 2-12 20-3 9-9-1-12 12-5 9-15 7-32 28-13-2 41 24-4 54-40 8-14 10 6-26 28-23 16-4 16-20 20 12 60 13 16-34 5-20 10-18 29-42 17-28-2-8-6-24 6-36-8-16 2-28 14-72 14-48 18-24 2-24 14-20 2-8 13-12-6-40 4-41 16 24 8 33 28 26 36-5 4 1 8-18 4-16-9-8-17-20-2-5 12 20 24-3 10-44 14-8 10-40 4-8 11-56-2-20 17-6 16 2 30-8 10-5 24 7 12-6 6-12 0-2 6 5 20 9 12-3 16 3 3 64 13 44-5 16-8 4-13 16-15 20 3 14-6 38-22 2-10 10-6 32-7 2-3-13-24 47-12 9-12-1-20 4-3 20 5 5-10 11-5 28 6 20-15 16-3 10-15-32-36 2-7 12 2 12-7 56 25 7-5 3-20 18-1 7 25 9-1 12 13 36 2 8-10-5-8 9-11 44-14 40-26 24-7 36-30 26 0 22-64 16-18 20 2 9 40-6 32 6 32-4 16 6 12-19 48 48-8 36 13 8-29 19-28 3-44-36-56 1-20 10-28-8-24 0-24 7-11 4-24 28 14 22-3-6 12 1 8 15 4 8-9 12-39 32-20 12-17 23 1 33-61 11 17 9 6 20-13 4-9-4-24 20-1 24 8 8-15 20-9 4 6 8-1 5-16-1-4-692 0zM1694 -3l-2 20 18 7 4-3 0-20-20-4zM1195 97l3-3 12 11 2 16-6 7-17-3 6-28z',
    'M210 -3l-6 12-2 16 4 6 56-4 3-10 5-10 15-2 1-8-76 0zM1074 -3l0 5 20 14 36-10 11-5-3-4-64 0zM1330 -3l-1 8 10 16-9 28-3 32-13 10 1 14-13 15-24-11-23 12-4 32-13-1-6 9 6 32 16 9 40-5 16-28 4-20 16-35 36-3 20 6 44-20 56-30 36-34 4-11 24 16 8-1 0-7-8-5 1-12 7-8 16 10 32 6 8-16 14-4-2-4-296 0zM982 97l-39 12-5 16 2 12 14 0 16-1 25-15 3-21-16-3zM1166 239l-11 26-15 12-9 20-41 27-16-11-16 5-20 0-4-18-60-21-12-10-32 10-16-2-36 12-20 0-76 22-20 12-3 6 24 20-5 8-18 4-5 16 19 16 20-2 6-6 5-16-8-8 5-3 60 10 28-15 16 3 12 10 16-2 28 10 20-2 13 9 7 16 8 5 44-18 28-3 36-25 24-8 24-28 30-15 6-44-16-19-20-3zM1338 356l-11 45 1 16 6 3 1-3 14-12-1-40-2-8-8-1zM790 444l1 9 10 8 25 5 7-5-3-3-40-14zM670 481l-15 8-17 19-36-2-40 13-8-8-9 2-15 20 2 8 32 36-30 7-11 9 4 12 9 8-4 4 2 5 16-5 33-24-8-20 11-11 8-2 20 6 12-15 20-4-8-14 8-7 12 0 32-20-9-17-11-8zM710 480l-8 5 2 4 34 18 5-10-13-18-20 1z'
  ];
  var ROUTES = [
    'M197 936.5l17.5 1 4 1 3 3.5 1 9 3 4.5 5 1.5 16 0 4 .5 5 2.5 9 10 4.5 9 3 8.5-.5 4-3.5 12 2.5 11 3 4 11.5 5 4 4.5 5.5 18 2.5 21 1 3 2 2.5 5.5 2.5 59 13.5 12.5 6 5.5 0 8-1.5 4.5-3.5 9.5-15.5 3-5.5 3-10.5 1-6-2-39-1.5-13.5-1.5-6-3-4.5-11.5-11.5-9-21-3-26.5 6-13 3.5-21.5 2.5-6.5 4-5.5 13-12 8.5-8.5 2.5-4 4-22.5 0-6.5 1.5-10 1.5-1.5 9 0 3-1.5 7.5-9 3-5 3.5-11 3.5-4.5 9.5-4.5 13.5 2.5 2.5 1 5.5 5 9 5 3 .5 5.5-1.5 3.5 1 8.5 5 5.5 4.5 9.5 11 9.5 8 6.5 10 7 6 18 10 16 13.5 4.5 1 5.5 0 2-2 1-3-.5-5-4.5-15.5 1.5-20.5 1.5-5 6-8.5 2-1.5 16.5-3 8.5-4.5 2.5 .5 6 2 5.5-25 3-5.5 11 6 3.5 3.5 6 1 1.5-1 2.5-8.5 .5-9.5 5-11 1-12 4-10.5 2.5-6 3-3.5 14-11.5 11.5-7 13-2.5 6.5-3.5 11.5-5 21.5-2.5 14-3.5 14-1.5 10.5-2 3.5-2 6.5-6 9-3 4-2.5 2-3-.5-4-2-3-13.5-13.5-2-5 .5-4 7-8 49-46.5 9.5-11.5 9.5-6.5 6.5-2.5 18.5-3.5 40 1 8 1.5 8.5 3.5 8.5 6 13.5 11.5 5.5 3 7 2.5 7 0 41-5 24.5 3 7-.5 4.5-1.5 5-4 12-18 9-2.5 2-2 1-5.5 1-15.5-.5-3.5-3-6 0-3.5 1-3 2-1.5 5.5-3.5 2.5-.5 3.5 .5 2.5 1.5 8.5 19 4 3.5 3.5 1.5 6.5 0 7-1.5 3-1.5 5-4 3-1 8.5 0 8.5 2 16.5-1.5 7-2.5 10.5-1 7.5 1.5 29 11.5 11.5-3 2 0 4.5-2 6.5-2 10 1 3 2 2.5 6 2.5 3.5 5.5 5 2.5 1 3.5-.5 8-5.5 15-2 9 1 5.5 2.5 14 1.5 7.5-7.5 8.5-4 7-1.5 12 .5 3.5-2 5.5-13-3-9 .5-5.5 7.5-9 2-7 7.5-3.5 2-3 9.5-24.5 1.5-1.5 2 0 0-1.5-1 1 1.5 2 1.5 6 4 3 2.5-.5 2-3-3.5-3.5 3-8 10.5-11-6-6.5-.5-2 28-25 6.5-4 .5-1-2-1-3-6 5.5-12.5 4.5-18.5 7 1 25-4.5M241.5 807.5l4.5 1.5 3.5 1.5 .5 1-11 25-1 2-2 1-12-4.5-1.5 .5-14 42-10 24.5 .5 1 5.5 1.5 1 2.5 4 1.5 4.5 1 4-1 3.5-2 7-7 3-2.5 8-2.5 10-1 4-1.5 14.5-16.5 3-.5 3.5 1 2 2 1 3.5-7 31.5 .5 11.5 2 19 2.5 3 4.5 .5 2.5-1.5 2-2.5 7-31 4.5-14 42.5-76.5 18-22.5 4-1 3 1.5 12 14.5 3.5 2.5 5.5 1.5 5.5-1 3.5-2.5 3-4 7.5-26 8-9 1.5-3.5 1.5-5.5 2-2.5 4-.5 7.5 5 3 0 3-1.5 3-4.5 2.5-2.5 10.5-.5 9.5-4 5.5-1 9 2 9 4 17.5-2 11.5-.5 4-2.5 5-9.5 2.5-8 0-6.5 1-5.5-.5-11 1-2.5 2.5-2 2.5-1 2 .5 7.5 6.5 6 3.5 17 3.5 5.5 .5 6.5-1.5 13.5-6 13.5-5 6-3.5 21.5-14.5 13.5-12 8.5-24.5 2.5-4.5 15-11 13.5-11.5 15-6.5 7.5-5 2.5-5 0-9.5 1-2.5 1.5-2 3-1.5 23.5-2 10-3 6.5-2.5 2.5-2 3-4.5 1.5-4.5-.5-5-3-8 1.5-6 4-2.5 11.5 0 4.5-1 4.5-2 4.5-3.5 7-10 1-4.5-.5-11 1.5-3.5 2.5-3 18-14.5 4.5-1 15 1.5 5.5-1 15-8 11-7.5 9.5-1.5 3.5-1.5 2.5-2.5 3-7 2-7.5 6-7.5 39-4 4-3 7-9 8-7 2.5-1.5 4 0 3.5 2 6 8 8.5 4.5 2.5 6.5 4.5 6 2.5 2 4 0 6.5-3 4.5-.5 36 6 3.5-1.5 4-9.5 8-8 1.5-4 2-8 2.5-3.5 8.5-2 8.5-.5 3.5 1.5 8.5 8 2.5 1 2.5 0 3.5-3 4-10 5-3.5 3-1.5 3.5 0 11.5 4 3.5-.5 2.5-2 4-9.5 3.5-3 6-2 9 1 3.5-1 6-3.5 7.5-6.5 10.5-7 3-1 3.5-.5 8.5 3 16.5 3.5 4.5 3 2.5 5 .5 3.5-1.5 12.5 .5 6.5 1.5 5 6 10 1 5 .5 6-2 6.5-4.5 9-4 6-6.5 6.5-3 6.5-.5 4 1.5 4.5 2.5 3.5 2 2 4.5 2 23 6.5 4.5 1 4.5-.5 7.5-2 4-2 13-12.5 5-3.5 6-2 6.5-.5 15.5 2.5 10 2.5 14.5 6 8.5 6 4 2.5 11.5 0 9 2.5 9 1 3.5-1.5 2.5-2 5-4.5 2-3 4.5-20.5 2-16 8-12 1-7.5 1.5-2-1.5-2.5 .5-3.5 9-22 3-3 14.5-8.5 11-2 2.5-2 .5-3M253.5 794.5l5.5-.5 3-1 6-12.5 3-14.5 6-11.5 4-15 1-11.5 8-23 5-35.5 1.5-2.5 6-5 1-2.5-2-3-20.5-22 0-5.5 4.5-7.5 .5-3-14-13-2-7 .5-10 7.5-8 1-3.5 0-4.5-3.5-7-14-15.5-2.5-4 9-49-.5-10 .5-2 2-1.5 8.5-2.5 17 2 3.5 2 12.5 10 3 2 2.5-.5 11.5-5.5 6-.5 2.5 1 2.5 22 5 12 1.5 5-.5 4.5-2.5 7 0 9.5 4 5.5 .5 11.5 2.5 5.5 4 14.5-1 8-5.5 12.5 0 2.5 1.5 1.5 12.5 0 1.5 1 9 11.5 15.5 12.5 6.5 .5 8-5 3-.5 12.5 6 2.5 3 6.5 19 2.5 2.5 7 0 17 3.5 33-6 24 1.5 10-1 15.5 3 33.5-11 17-13 6-12 13-6.5 6.5-11.5 2-.5 10.5 3.5 9.5-.5 9.5-7.5 7-7.5 11.5-9 2-2.5 0-3-5-7.5 .5-3 2-1.5 17-9 8-15.5 0-2.5-2-2.5-9.5-6.5-.5-2.5 2-2 7-5 7.5-3.5 15-4.5 1.5-2.5 1.5-5 2-1 3 0 27.5 11 3.5-.5 6-2.5 1-2-1-15-1-8-6.5-12.5-2-9.5-1.5-4-3-4-8-6-1-3 .5-3 2.5-3.5 13-12.5 15 .5 10.5-3 3-1.5 1-1.5-.5-2-5.5-10.5 1-3.5 2.5-2.5 28-14.5 4-7 7.5-7 2.5-13 2-3 3-.5 32.5 6 15.5 0 2.5-1 4-5 11-7 5-2 9-.5 5 1.5 3.5 2 5.5 8.5 4 2 4.5 .5 15.5-3 8.5 1.5 11 5.5 7 2.5 11-4 3.5 .5 5 1.5 8 4 4 5 3 5 1.5 10.5 2.5 4.5 6 3.5 7 0 17-7 7.5-2 18.5-9 7.5-1.5 15-.5 20-8 17-15 6-2 11.5-3 11-4 10-8 12.5-14.5 6-5 26.5-8 5-7 6.5-16 7.5-30.5 2.5-3 18-16.5 12.5-17.5 4-4.5 8.5-5 13-2.5 5 0 9.5 3.5 13.5-1.5',
    'M647.5 767.5l-10-5.5-2.5-2 11.5-15 6-6 2.5-1.5 0-1.5-1.5 0-25.5 15-5.5 7-1 0-.5-1 6.5-11 11.5-10.5 12-8 5.5-5.5 4-5.5 7.5-13.5 7-5 3-3-.5-1.5-4 4-5 2-12.5 9-19.5 20-14.5 6-18.5 13.5-11 .5-10 2.5-8-1-19.5-7.5-8.5-2.5-6-5-2.5-.5 0 3.5 1 3 7.5 7.5 7 5 6.5 13.5 .5 3-2.5 4-9.5 4.5-6 1.5-17 0-3-.5-2.5-2.5-4.5-14.5-2-2.5M521.5 737l-7.5 10.5-3.5 3-1.5 0 0-1.5 3.5-3 4.5-9.5 0-4-1-3.5 2-4 .5-13-1-8-3.5-4.5-5-4 0-2.5 2-2.5 4.5-.5 19 1.5 2 .5 6.5 8.5 1.5 .5 .5-1.5-4.5-5-2-5-13-5.5-13.5-3.5-8.5-1.5-13-4-8-3.5-6.5 0-8.5-2-11-.5M778.5 410l18 9.5 .5-1 0-5.5 8-5.5 15.5-8.5 2.5-3 1-4.5 1.5-.5 .5 6.5-2 5 1 2 8 3 4.5 .5 5.5 2 10.5 1 14 7.5 3-.5 5.5-4 5 0 3 1.5 5.5 5.5 4.5 2 3 3.5 3.5 2.5 4 2 9 1 1.5 1.5 2.5 5.5 5.5 6 4 9.5 0 2.5M1136 511l1-1 1 0 4 3 4.5-1 5.5-5 5.5-7.5 2-2 3-1 6.5 .5 4.5-2.5 .5-1-.5-.5-4.5 0-10.5-5-1-2-.5-5-1-1-1.5 .5-3 3-3 8-2.5 .5-1.5-2-5-13.5-4-3.5-5.5-2.5-6-5-1 .5-1.5 2-5 12.5-5.5 3.5-1.5 0-.5-1 5.5-4.5 4-17.5 1-1.5 5.5-.5 4.5 2 9 2 2-.5 2-2 6-10.5 3-9.5 5.5-2.5 1.5-6 3.5-2 0-1-4.5 1-2.5 5-7 1-5 11.5-3 3.5-1.5 .5-2.5-.5-6.5-3.5-.5-1 1.5-.5 4 1.5 3-1 2-5.5 1-13 4.5-3 3.5-5 8-3.5 6.5-6.5M1163 410l1-1.5M1169 405.5l.5-1.5M1305 222.5l-1 3 2 2.5 0 2-1.5 17.5-5.5 18-8 9.5-2 7-.5 4 2.5 16 0 6.5-7.5 15-6 15-1.5 34-.5 3-4.5 5.5-1 3.5 2.5 10 0 3.5-10.5 12-6 9-5.5 9.5-5 12 0 12.5-1.5 11 1 3 1.5 2 4 1.5 3.5 0 6-1.5 11.5-6.5 1.5 1-4 2-9 7.5-8 4-9 3-7 0-1 1 1 1 6.5 0 15-2.5 19-9.5 12.5-3 9-.5 5.5 .5 5.5 2 27 12 5 1 3.5-.5 .5 1.5-1 .5-8-.5-27.5-7-11 0-6.5 1-7 3-10.5 7-4.5 4.5-8.5 12-5.5 4.5M1255 508l-3.5 1.5M1250.5 510l-3.5 1M1242.5 511l-1.5-1M1318 499.5l-7.5 0-20 2.5-8 2.5-4 2.5-4.5 4-11 12.5-5.5 3.5-4.5-.5-1 .5 1 1 2.5 .5 5.5-1.5 6-2 8.5-5.5 6-2 8 0 4.5 2.5 0 2-1 1.5-8 0-6.5 2-3.5 3-1 3.5M1307 218l3-4.5 2.5-9.5 4.5-7 2-6.5 6-11 4.5-16.5 1.5-13.5 3-4 7-5 3-1.5 2.5 .5 6 5.5 6.5 1 9 4 4.5 5 2.5 2 11.5 .5 2.5 1.5 11.5-2 10.5-2.5 5.5-4.5 8-4 5-3.5 .5 1.5-5 5-.5 6-1 4.5 1.5 1 8-11.5 29.5-12.5 6-1.5 3.5-3 .5 .5 0 1.5-10 8-4.5 8-6 5.5-4.5 6 0 1 1 0 4.5-5.5 10-2.5 7-4 10 1.5 3.5-1 .5 1.5-4 1.5-6.5 .5-2 .5-6 7.5-6 2.5-2.5 5-5.5 8.5-2.5 7-2 11 2 9.5 3 7 0 5.5-1.5 3.5-2-.5-3.5-2-1 1.5 5 3.5 2.5 .5 2.5-2 7-8.5 2.5-1 3 .5 6 3.5 4.5 1 6.5 .5 5-1 13-5.5 13.5-3.5 7-3 12-8 4.5-4 1.5 0-.5 1.5-26.5 22.5 0 1 1 .5 10.5-7.5 26-13.5 4.5-3 1.5 0-.5 2-27 19.5-.5 1 1.5 .5 12.5-7.5 10.5-4 5-3 3-.5 6-6.5 1-3-.5-2.5 1.5-.5 .5 3.5-2.5 6.5-3 5-5 5-6.5 3.5 0 1.5 1 0 11.5-6 7.5-5.5 2-3 1-4.5 1.5 1-1.5 4 .5 1 1.5-.5 .5-2.5-.5-3-1.5-7.5-2-2 1.5-1 3.5 6 2 6-1 7-2 5.5-2 5.5-2 2 .5 1-1.5 3-22.5 28.5 2 4 6 5.5-3.5 6.5 1.5 3.5-4 8.5 1 0 4-7 2-.5 4.5 3 .5 3 14.5 9.5M652.5 829.5l-4.5 1.5-5.5 3-9.5 8.5-4 5-6 10.5-23.5 13-2 6 3 17.5-5 13 1 8.5 5.5 10.5 5.5 4.5 3.5 6 3.5 7 6.5 21 7.5 10-.5 6-4 7 0 3.5 4.5 7.5 1.5 .5 6 7.5 2.5 6 3 3 1.5 8 10 15 6.5 5 3.5 6.5 14.5-5 5-3 5 5 2 1.5 .5-.5-1-3-4-5.5 1-3.5-3-3.5-3 0-1-1-3.5-9.5-1 .5 1 3-.5 .5-1-1-1.5-10.5-5-15.5-3-1.5-17.5 1.5-3.5 3-1.5 6.5-2.5 1-1.5-1-8.5-11-1 0 .5 14 2 7-1.5 6 1 11.5 48.5 86.5 5.5 31.5 1 10-1.5 9.5-2 5.5-4.5 7.5-3.5 5-6 4.5-7 3.5-5 1.5-8 .5-14 10.5-7.5-7.5-2-3.5-.5-5.5 4-10-3-4.5-8-8.5-5-9-1.5-22-6-14.5-6-30-2.5-4.5-6.5-5.5-1-8-6-21 0-3.5 .5-4 2.5-5 2.5-4 2.5-1.5 8-1.5 16-.5 16-2.5-1-11 1.5-6-2-7 0-12.5 1-1.5-5-5-1.5-3.5 .5-2 4-7 .5-5-7-10.5-3.5-11.5-3.5-10-3.5-6.5-4-6-5.5-5-5.5-11-.5-8.5 5-12.5-3-18 2.5-5.5 22.5-12.5 6.5-10.5 4-4.5 10-9.5 9-4M318.5 863l-5 15.5-4 22 2.5 31-.5 8.5 .5 6.5-2 7 1 2 5 2 9 10.5-1 4.5-2.5 5.5 1 2 2.5 1 6 0 5 7 6-2 8 2M342.5 820.5l1.5-.5 4 .5 10.5 6.5 4 1 7 9.5 7 6.5 3 2 10.5 3 6-1 3.5-2.5 7-8.5-.5-3.5 11.5-14 2.5-19.5 1.5-1.5 1 1.5-1 6.5 2.5 10.5M422 860l9.5-6 1.5 0 8.5 11 1 3.5-1 1-1 .5-4.5-2.5-1.5 0-1.5 11.5-9 7 1.5 1.5 5 2 2.5 0 .5 1-4.5 5-1 3-8 6M1471.5 440.5l11-12.5 4-2 2-4 11.5-13 3.5-3 9.5-5.5 16.5-5 7-5 1.5-2-.5-2.5-4.5-7.5-5.5-16M1526.5 358l-2-11.5 0-7.5 1-7.5 2-4 1.5-1.5 3-1.5 28.5-8 9-4.5 9-4 1.5-1.5 0-3-6.5-6 5.5-9M1581.5 288.5l2.5 2.5 3 1.5-.5-1.5-3-2.5-.5-5 10.5-16.5 2.5-3 2.5 .5 2 6 3.5 4.5 1.5 1 .5-.5 .5-1.5-4.5-5-.5-1.5 1.5-2 7.5-2.5 2-2.5 1-21.5-1.5 .5-1 14-5 2.5-.5 7.5-1 1.5-3 2.5 .5 2 4.5 4.5-.5 1.5-.5 .5-1.5-1-3.5-4.5-2-6-2.5-.5-2 2-8 11.5-4.5 8.5M1566 272.5l3-5.5 7-8.5 .5-1-12 .5-2 2-4.5 8M1550.5 281l-4 3-32.5 16.5-3 1-4.5-1-3.5 1.5-2.5 6.5 0 4 2 2 6.5 4 1.5 1.5-.5 2-3 3-2 .5-2-.5-7-6-2.5-.5-5.5 4-7.5 3-4.5 4-1 2.5-1 14.5-6 8-7.5 15-8.5 8.5-2.5 1.5 0 18.5 3 5.5-3 5-2 2-2.5 .5-13 0-5-1-9 4.5M1417.5 414.5l-4 3M1413.5 417.5l-1.5 2'
  ];
  var TRAJETS = {
    cles: 'M547.5 660.5l21-6.5 14.5-11.5 4.5-4.5 4.5-9.5 13-6.5 6.5-11.5 2-.5 10.5 3.5 9.5-.5 9.5-7.5 7-7.5 12-9.5 1.5-2 0-3-5-7.5 .5-2.5 2-2 17-8.5 8-16.5-.5-2-1.5-2-9.5-7-.5-2.5 1.5-2 7.5-5 7.5-3.5 15-4.5 1.5-2.5 1.5-4.5 2-1.5 3 0 19.5 8',
    marche: 'M650.5 830l-8 4-12 11-7.5 13-23.5 13-2 6 3 17-5 12.5 .5 7.5 5.5 12 6 5 3.5 6 7 17 3 11 7.5 9.5 0 5.5-4.5 7.5 0 4 4.5 7.5 1.5 .5 6 7.5 2.5 6 3 3 1.5 8 10 15 6.5 5 4 6.5 14-5 4-2.5',
    oeufs: 'M776 408.5l20.5 11 .5-6.5 23.5-14 2.5-3 1-4 1-1 1 6-2 6 1.5 2 17.5 5 11 1 14 7.5 3-.5 5-4 4.5 0 3.5 1.5 5.5 5 4.5 2.5 6.5 6 4 1.5 9 1 1.5 2 2.5 5.5 5.5 6 4 9.5 0 3.5 3 0',
    boulanger: 'M421.5 905l-1.5 .5-.5-.5 8.5-6.5 .5-2.5 5-5.5-1-1-2 0-5.5-2-.5-2 8.5-6.5 2-11.5 .5-.5 5 3 2-2-3-9-4.5-8.5-4-4.5-2-5.5-1 1 1.5 9.5-11 12.5-2 .5 3.5-5 1-3.5 3-19 0-6.5 1-9.5 2.5-2 9 0 3-1.5 7.5-9.5 7-18 4.5-3.5 8-3 13 2.5 2.5 1 6 5.5 8 4.5 3.5 .5 5.5-1.5 3.5 1 8 5 5.5 4.5 10 11 9.5 8 6.5 10 7 6 18.5 10 15.5 13.5 6.5 1 4-.5 2.5-3-.5-5.5-4.5-14.5-.5-4.5 2.5-20.5 4.5-8 3.5-4 17-3.5 8.5-4.5 3 .5 5.5 2 2.5-9',
    taxi: 'M1265.5 537l20-6 9.5 1 3.5 2 3 6.5 4 5 4 3.5 2.5 .5 3-.5 8-5.5 15-2 9 1 5 2.5 14.5 1.5 8-7.5 8.5-4 5.5-1.5 15-.5 2.5-3 4.5-11-3-9 .5-5.5 7.5-9 2-7 7.5-3.5 2-3 9.5-24.5 1.5-1.5 2 0 0-1.5-1 1 1.5 2 1.5 6 4 3 2.5-.5 2-3-3.5-3.5 3-8 10.5-11-6-6.5-.5-2 28-25 6.5-4-4.5-8 5.5-12.5 4.5-18.5 7 1 25.5-4.5-2-21 1-7.5 2-4 4.5-3.5 28.5-8 18-8.5 1.5-2-.5-2.5-6-5.5 5.5-9',
    glaces: 'M186 933.5l-13.5-1.5-1 1.5 1 1 32 2 1-17.5 2-10.5 6 1 4.5-1 3.5-2 10-9.5 8.5-2.5 12.5-2 14-16 2-1.5 3.5 0 4 2 1.5 4-7 34 2 26.5 1 3 2 2 3 1 3.5-1 2.5-3.5 11-44 42.5-76.5 6-2.5 4.5 .5 10 6.5 4.5 1 7.5 10.5 7.5 6.5 10.5 3.5 7-.5 5-3.5 6-7-.5-4 11-13.5 3-20 1-1.5 1.5 1.5-1 8 3.5 12-1 10 0 6-3.5 22.5-5 6.5 2 0 3-4 12.5-7 9.5 11.5 3.5 6.5 1 .5 .5-1-3-7.5 4.5-8.5 2.5-3.5 2.5-8 3.5-6 1.5-22.5 4-6 6-4.5',
    noces: 'M930 458l3-.5 3-2 8-10 8.5-7.5 2-1 4 0 3.5 2 6 8 8.5 4.5 2.5 6.5 4.5 6 2.5 2 4 0 6.5-3 4.5-.5 36 6 3.5-1.5 4-9.5 8-8 3.5-12 2.5-3.5 8.5-2 8.5-.5 3.5 1.5 8.5 8 2.5 1 2.5 0 3.5-3 4-10 5-4 7-1 10.5 3.5 3.5 .5 3-2.5 4-9 2.5-3 7-1 8.5 1 4-1 7.5-4 6-5 1 1.5-4 2-6.5 7.5-4 3-6.5 2.5-3.5 5-5 3.5-.5 12-2 6-3 1-5.5-1.5 .5 1.5 6.5 3.5 4 0 2.5-3.5 5.5-11 6.5-1.5 3.5-5.5 4-.5 0 1.5-3.5 1.5-1.5 5.5-5.5 3-3 10-6.5 10-2 2.5-2 0-8.5-1.5-4-2.5-5.5 0-1.5 2-4 17.5-5 3.5-.5 1.5 1.5 .5 5.5-3 5.5-13 1.5-2 1.5-.5 5.5 5 5.5 2.5 4 3 6.5 15.5 2.5 0 3-8 4.5-3.5 1 1 0 4.5 1.5 2.5 10.5 5 4 0 1 1-5.5 3-6-.5-3 .5-7.5 10.5-6 5-4 .5-4-3-2 .5 0 4 4.5 12-1.5-1-5.5-13-2.5-2-6-.5-7.5 5-1.5 3-.5 3 3.5 7.5 .5 3.5-2 20-2 2.5-9 2.5-12 18-9 5.5-7.5 .5-24.5-3-41 5-7 0-12.5-5.5-13.5-11.5-8.5-6-8.5-3.5-8-1.5-40-1-18.5 3.5-8.5 3.5',
    album: 'M202 936.5l16.5 2 3 3.5 1 9 3 4.5 5 1.5 20 .5 5 2.5 9 10.5 5 9 2.5 8-.5 4-3.5 12 2.5 11 3 4 11.5 5 4 4.5 5.5 18 2.5 21 2.5 5 6 3 59 13.5 12 6 8.5 0 5-1 3.5-2.5 10-15 4-8 4-15.5-2-39.5-2-17-4-7-11.5-11.5-9.5-23.5-.5-10.5-2-13 6-13 2-11.5',
    cap: 'M677.5 1045.5l5-3 4.5 5 3 1-1-3-3.5-5.5 .5-3-3-4-3 0-1-.5-2.5-9-1-1-1 .5 1 3-1.5 0-1.5-11.5-4.5-15-3.5-1.5-17.5 1.5-3.5 3-1 6.5-3 1-1.5-1-8-11-1.5 0 .5 14 2 6.5-1.5 7 1 11 48.5 86 5.5 32 1 10-3.5 14.5-4 8-4 4.5-6 5-7 3.5-5 1.5-7.5 .5-14.5 10.5-8-7.5-2-3.5 0-5 4.5-10.5-12-13.5-4.5-8.5-1.5-22-6.5-15-5-29-3-5-6.5-6-1.5-8-5.5-23.5 2.5-8.5 3-4.5 2.5-2.5 24-1.5 14.5-1.5 1.5-1-1-10.5 1.5-6.5-2-7-.5-12 1.5-1.5-5-5.5-1.5-3 4.5-9.5 .5-5.5-7.5-10-6.5-21-3.5-7-3.5-6-5.5-4.5-4-7-2-5-.5-7 5-12.5-3-18 2-6.5 23.5-12.5 6.5-12 12.5-11.5',
    goutte: 'M1305 219.5l-1 5.5 2 5-1.5 17.5-5.5 18-8 10-2.5 7 2.5 19.5 0 6.5-7.5 15-6 15-1.5 34-.5 3-4.5 5.5-1 3.5 2.5 10 0 3-2.5 4-8.5 9-10 15.5-6 14.5 0 12.5-1.5 11 1 3 1.5 2 4 1.5 3.5 0 6-1.5 11.5-6.5 1.5 1-4 2-9 7.5-8 4-9 3-7 0-1 1 1 1 6.5 0 15-2.5 19-9.5 12.5-3 9-.5 11 2.5 27 12 5 1 3.5-.5 .5 1.5-1 .5-8-.5-27.5-7-10.5 0-6.5 1-7.5 3-10.5 7-13 16.5-4.5 4-9 3.5-3.5 0-4.5-1.5-1.5 2 8 2 11-2.5 4-3 13.5-12.5 9-4.5 12 0 18.5 4 15 5.5 .5 1.5-7.5-2-8-.5-27 3.5-5.5 2-4.5 3-13.5 16-5 2.5-5 0-1 1 4 1 5.5-1.5 19-9 9-.5 4 2 .5 2-.5 2-9 0-5.5 2-4.5 4-1 5 12.5-3.5 10 1 2.5 2 5 9 5.5 5.5 2.5 1 3.5-.5 7.5-5 8.5-1.5',
    cinema: 'M954 437.5l6.5 .5 7.5 9 8 4.5 4 8.5 3.5 4 2.5 2 4 0 6.5-3 4.5-.5 36 6 3.5-1.5 4-9.5 8-8 3.5-12 2.5-3.5 8.5-2 8.5-.5 3.5 1.5 8.5 8 2.5 1 2.5 0 3.5-3 4-10 5-3.5 6.5-1.5 11.5 4 3.5-.5 2.5-2 4-9.5 3.5-3 6-2 9 1 3.5-1 6-3.5 18-13.5 6.5-1.5 8.5 3 15.5 3 3.5 1.5 2.5 3 2.5 6.5-1.5 13.5 .5 7 2 5 5.5 9.5 1.5 9',
    guide: 'M887.5 561l8.5-3.5 18.5-3.5 40 1 7.5 1.5 9 3.5 8 5.5 14 12 12.5 5.5 7.5 0 40-5 25 3 7.5-.5 9-5.5 12-18 8.5-2.5 2.5-2 1-5.5 1-15.5-3.5-9.5 0-3.5 2.5-4.5 5.5-3.5 3.5-.5 3 .5 2.5 1.5 9 19.5 3 3 4 1.5 13.5-1.5 7.5-5.5 4-1.5 8.5 .5 8 2 16.5-1.5 8-2.5 9.5-.5 7 1 29 11.5 13.5-3 11.5-4 10 1 3 2 5 9.5 8 6 3-.5 8.5-5.5 15.5-2 8.5 1 5 2.5 14.5 1.5 8-7.5 8.5-4 7-1.5 12 .5 2.5-2 6-13.5-3-8 .5-5.5 7.5-9.5 1.5-6.5 7.5-4 2.5-2.5 8.5-23 2-3 2.5-.5 0-1-1 0 3 9 3.5 2.5 2.5 0 2.5-3.5-3-2.5-.5-1.5 3-7 10.5-11.5 1 0 5 4 3.5 .5 2-5 10-12 4.5-2 1-3 13.5-15.5 9-5.5 19-6 7.5-5 1.5-2.5-.5-2.5-4.5-8-6-17.5',
    sprint: 'M926 458.5l2.5-.5-.5-2-5.5-11-5-6-4-7-9-1.5-4-1.5-6.5-6-4.5-2.5-5.5-5-3-1.5-5 0-5.5 4-2.5 .5-14-7.5-11-1-17-6.5-1-1.5 1-6-1-5-1 1-1.5 4.5-2 2.5-23.5 13.5 0 6-.5 1-19-10-1.5-2',
    dixsept: 'M1579.5 287l-15.5-10 4-9.5 8.5-9 0-1-11 0-2 1.5-3 4.5-.5-.5 2.5-4.5 4.5-4 1.5-4-.5-2-5.5-4 0-1.5 16.5-19 2.5-7.5-2-1-2 1-1 1.5-1-.5 4.5-11 1-7.5-2-6-4.5-8-1 0-.5 1 3 3.5 2 10-1 3-.5 .5-1-1 1.5-4.5-1-.5-1.5 5-2 2-7.5 6-12 6-.5-1.5 6-3 6-7 4.5-7.5 0-6-1.5 .5-.5 5.5-5.5 5.5-2.5 .5-5.5 3.5-13.5 6-10.5 6.5-1.5-.5 .5-1.5 27.5-19.5 .5-2-2 0-3.5 3-26.5 13.5-10.5 7.5-1.5-.5 .5-1 26.5-22.5 .5-1.5-1.5 0-4 4-12.5 8.5-6.5 2.5-14 3.5-13 5.5-5.5 1-6-.5-13.5-5-2.5 1-9.5 10.5-2.5-.5-5-3 0-1 1.5-.5 4.5 2 2-4 0-5-3.5-7.5-1.5-8.5 1.5-11.5 3-7 8-13.5 5.5-2 7.5-8.5 8-.5 3.5-2-1-1-3 1-10-1.5-7.5 4-9 2.5-4.5 5.5-2 0 5.5-7 5-5 5-8.5 10-8 0-2-4 3-5.5 1-30 13-8.5 11.5-1-1.5 1.5-10 5-5-.5-1-13 7-5.5 4.5-22 4.5-2.5-1.5-12-1-6.5-7-9-3.5-6.5-1.5-6.5-5.5-5 1.5-7 5-3 4-1.5 13.5-4.5 17-6 11-2 6-4.5 7-3.5 11.5-4 4',
    cousin: 'M447.5 666l6.5 1 31.5-6 24.5 1.5 10-1 7 1 6 2 3-.5 33.5-10.5 16.5-13 6-12 13-6.5 5-10 1.5-2 2 0 11.5 3.5 7 0 4-2 7-6 7-7.5 6.5-4.5 6.5-6 .5-4.5-5-7 .5-3 18.5-10 7-13 1.5-3.5-.5-2.5-11-8.5-.5-2.5 1-1.5 7.5-5 8-4 15-4.5 1.5-2.5 1-4.5 2.5-1.5 3 0 27.5 11 7-1.5 3-2-.5-17-1.5-8.5-6-11.5-3.5-13.5-3-4-7.5-6-1.5-2.5 0-2.5 2.5-4 13.5-13 15 .5 13-4 1.5-2-.5-2-5-9.5-.5-3 2.5-3.5 5.5-2.5',
    orage: 'M776.5 407.5l22-11.5 4-7 7.5-7 2.5-13 2.5-3.5 2.5 0 32.5 6 15.5 0 3-1.5 3.5-4.5 9.5-6.5 5-2 7-1 6 1 5.5 2 2.5 2.5 4 6.5 3.5 2.5 4.5 0 15-3.5 9 2 11 6 7 2 11-4 3.5 .5 6 2 6.5 3.5 4 4 3.5 6.5 1.5 9.5 1 3.5 3 2.5 5.5 2.5 5 0 4.5-1.5 13.5-5.5 7.5-2.5 20-9 21.5-1.5 21-9 16-14 28-9 10-8 13-15 6-5 23-6 3.5-1.5 4.5-7.5 6.5-16 7.5-30 20.5-19.5 12.5-17.5 5.5-5.5 8-4.5 12.5-2 5 0 9 3.5 8.5-.5',
    freins: 'M1305 226.5l1 3-2 18.5-5 17-8 10.5-2 7 2 19.5 0 6.5-7.5 15-6 15-1.5 34-1 3-4 5-1 4.5 2.5 10 0 3-10.5 12.5-10.5 16-6 14 0 12-1.5 11.5 1 3.5 1.5 1.5 5 1.5 5-.5 15-7.5 1.5 .5-13 10-7.5 4-9 2.5-7.5 .5-1 1 1 1 6.5 0 15-2.5 19-9.5 12.5-3 8.5-.5 6 .5 8.5 3 24.5 11 8.5 1.5-1.5 1-7-.5-23-6.5-16-.5-6.5 1-6.5 2.5-12.5 9',
    lune: 'M930 458l3-.5 3-2 8-10 8.5-7.5 2-1 4 0 3.5 2 6 8 8.5 4.5 2.5 6.5 4.5 6 2.5 2 4 0 6.5-3 4.5-.5 23.5 3.5 10 2.5 3 0 3.5-2.5 4-9 7.5-7.5 3.5-12 2.5-3.5 8.5-2 8.5-.5 3.5 1.5 8.5 8 2.5 1 2.5 0 3.5-3 4-10 5-3.5 6.5-1.5 11.5 4 3.5-.5 2.5-2 4-9.5 3.5-3 6-2 9 1 3.5-1 6-3.5 18-13.5 7-1.5 8 3 17 3.5 4 3 2.5 5-1 16 .5 6.5 1.5 5 6 10 1.5 11-2 6.5-4.5 9-4 6-6.5 6.5-3 6.5-.5 4 1.5 4.5 4.5 5.5 4.5 2 23 6.5 5 1 4-.5 11.5-4 13-12.5 5-3.5 6-2 6.5-.5 15.5 2.5 10 2.5 14.5 6 12.5 8.5 11.5 0 9 2.5 9 1 6-3.5 5-4.5 2-3 4.5-20.5 2-16 8-12 1-7.5 1.5-2-1.5-2.5 .5-4 9-21.5 3-3 13-7.5 4.5-2 7.5-.5 3-3',
    reserve: 'M1305 219.5l-1 5.5 2 5-1.5 17.5-5.5 18-8 10-2.5 7 2.5 19.5 0 6.5-7.5 15-6 15-1.5 34-.5 3-4.5 5.5-1 3.5 2.5 10 0 3-2.5 4-8.5 9-10 15.5-6 14.5 0 12.5-1.5 11 1 3 1.5 2 4 1.5 3.5 0 6-1.5 11.5-6.5 1.5 1-4 2-9 7.5-8 4-9 3-7 0-1 1 1 1 6.5 0 15-2.5 19-9.5 12.5-3 9-.5 11 2.5 27 12 5 1 3.5-.5 .5 1.5-1 .5-8-.5-27.5-7-10.5 0-6.5 1-7.5 3-10.5 7-13 16.5-4.5 4-9 3.5-3.5 0-4.5-1.5-1.5 2 8 2 11-2.5 4-3 13.5-12.5 9-4.5 12 0 18.5 4 15 5.5 .5 1.5-7.5-2-8-.5-27 3.5-5.5 2-4.5 3-13.5 16-5 2.5-5 0-1 1 4 1 5.5-1.5 19-9 9-.5 4 2 .5 2-.5 2-9 0-5.5 2-4.5 4-1 5 12.5-3.5 10 1 2.5 2 5 9 5.5 5.5 2.5 1 3.5-.5 7.5-5 8.5-1.5',
    rochers: 'M1088 579.5l6.5-4.5 12-18 8.5-2.5 2.5-2 1-5.5 1-15.5-4-12 2-4.5 6-4 4.5-1 4.5 2 9 19.5 5.5 4 6 .5 9-1.5 3-1 4.5-4',
    bateau: 'M930 458l3-.5 3-2 8-10 8.5-7.5 2-1 4 0 3.5 2 6 8 8.5 4.5 2.5 6.5 4.5 6 2.5 2 4 0 6.5-3 4.5-.5 23.5 3.5 10 2.5 3 0 3.5-2.5 4-9 7.5-7.5 3.5-12 2.5-3.5 8.5-2 8.5-.5 3.5 1.5 8.5 8 2.5 1 2.5 0 3.5-3 4-10 5-3.5 6.5-1.5 11.5 4 3.5-.5 2.5-2 4-9.5 3.5-3 6-2 9 1 3.5-1 6-3.5 18-13.5 7-1.5 8 3 17 3.5 4 3 2.5 5-1 16 .5 6.5 1.5 5 6 10 1.5 11-2 6.5-4.5 9-4 6-6.5 6.5-3 6.5-.5 4 1.5 4.5 4.5 5.5 4.5 2 23 6.5 5 1 4-.5 11.5-4 13-12.5 5-3.5 6-2 6.5-.5 15.5 2.5 10 2.5 14.5 6 12.5 8.5 11.5 0 11.5 3 7 0 6-3 4.5-4.5 2-3 4.5-20.5 2-16 8-12 1-7.5 1.5-2-1.5-2.5 .5-4 9-21 3-3.5 13.5-8 4-1.5 7-.5 3-2 1-4 2.5-2 0-8.5-1.5-5.5 3.5-8 3-5 9-10.5 4-3 .5 2-12 19-.5 4 1.5 0 .5-2 9-8.5 7-15 6.5-9 .5-13.5 1.5-3 4.5-4 7-.5 3.5-5 2-1 5.5 3 2.5 3.5 3.5 .5 2.5-.5 2.5-3 .5-2-5-4.5-1.5-5-2-1-1 1.5 1.5 2.5 7.5 4 2 2.5-1 3-11.5 14-9 5.5-7 11 .5 10 3 2.5 2.5 8-1.5 8.5 1 1.5 5.5 2.5-1.5 5 6 3 7-5.5 23.5 4.5 4-.5 3.5-1.5 1.5-2.5 0-3.5-5-7.5-6.5-17.5',
    regularite: 'M447 666l7.5 .5 31.5-5.5 24.5 1.5 10-.5 7 .5 6 2 3-.5 33-11 16.5-13 6-11.5 13-6.5 6.5-12 2.5 0 10.5 3.5 7 0 4-2 7.5-6 6.5-7.5 7-4.5 6.5-6 .5-4.5-5-6.5 0-3 3-2.5 16.5-8 7-13.5 1-3-.5-2.5-2.5-3-8.5-5.5-.5-2 1-2 8-5 8-4 14-4.5 2-2.5 1.5-4.5 2-1.5 30.5 11 7-1.5 3-2-.5-16.5-1.5-8.5-6.5-12.5-3-13-3-4.5-8-5.5-1-2.5 0-2.5 3-4.5 13-12 14.5 0 14-4.5 .5-3.5-5-9-.5-3 2.5-4 5.5-3 21.5 11.5 .5-1 0-5.5 23.5-14 2.5-2.5 2-5.5 1 1 0 4.5-2 6 1 2 8 3 4.5 .5 5.5 2 10.5 1 14 7.5 3-.5 5.5-4 5 0 3 1.5 5.5 5.5 4.5 2 6.5 6 4 2 9 1 4.5 7 5 6 4 10 .5 3.5 6.5-1.5 3-2.5 7-9 11-8.5 5.5 1 7.5 9 8 4.5 2.5 4 1.5 0 0-1.5-3-5-5 0-4-2-7.5-9-6-1-10.5 8-7 9.5-4 3-39.5 4-5.5 7.5-1.5 6.5-2.5 6-5 4.5-12.5 2-10.5 8-15 7.5-5 1-15.5-1.5-6 2-20 17.5-1.5 4.5 .5 9.5-.5 4.5-2 4.5-5 5.5-8 5-14 1-3.5 1.5-2.5 2-1.5 6 3 7.5 .5 5-1 5-3 4-4 3-15.5 4.5-23.5 2.5-3.5 1.5-2 5 0 9.5-2.5 4.5-11 7-11.5 4.5-29 23-2.5 4-7.5 23.5-11 10.5-29 18.5-32.5 13-6.5 0-17.5-3.5-5.5-2.5-7-6-3-1-3 .5-3 2.5-1 2.5 .5 11-1 12-2 7.5-4.5 8-3 4-3 1-10.5 0-18 2-8.5-4-9-2-15 5-10.5 .5-2.5 2.5-3 4.5-3 1.5-3 0-7.5-5-3.5 0-2.5 2.5-3 9.5-8 9-7.5 25.5-4 5.5-7 2.5-6.5-1.5-3.5-2.5-11.5-14.5-5-1.5-4 2.5-16 20.5 .5 .5 4.5-1.5 4 0 10.5 7 4.5 1 7.5 11 8 6.5 10.5 3 6.5-.5 5-3.5 6-7-.5-4 11-13.5 3.5-21 1-.5 .5 1-.5 7 3 12.5 12.5-1 2.5-1 7-9 8.5-19 9-5 4-.5 13 2.5 6.5 5.5 9 5.5 9.5-1.5 10 5.5 7 5.5 9 10.5 9 7 7 11 7 6 18.5 10 15.5 13.5 5 1 5 0 2.5-2.5 .5-2.5-5.5-21.5 3-23.5 5-7.5 3-3 16-3.5 9.5-4.5 8.5 2.5 3-13-3.5-2.5 0-6-1.5-4 1.5-9.5-5.5-3.5-.5-1.5 11.5-14.5 8.5-8.5-1.5-.5-25.5 15-5.5 7-1 0 0-1.5 6-10.5 11.5-10.5 11.5-8 6-5.5 12-19.5 6-4.5 3.5-4-1.5 0-3 3.5-5 2-12.5 9-19.5 20-14 6-18.5 13.5-11 .5-11 2.5-7.5-1-19.5-7.5-8.5-2.5-6-5-2.5-.5 0 4 1.5 3.5 15 12.5 5 11.5 .5 4-3 4.5-12 5-20.5 .5-4.5-3-5.5-16.5-7.5-1.5 .5-.5 5 0 2-1 6-8.5 3-10.5 1.5-12.5 0-2-1-.5-3.5 15-6.5 9-4.5 3-.5-1.5 3.5-3 4.5-9 0-4-1-4 2-4 .5-12.5-1.5-9-3-4.5-4.5-3-.5-2 1-2.5 3-1 21.5 1 2 .5 6.5 8.5 1.5 .5 .5-1.5-4-5-2.5-5-13-5.5-13.5-3.5-8.5-1.5-13.5-4-7.5-3.5-15-2-10 0-9-2',
    tour: 'M186 933.5l-13.5-1.5-1 1.5 1 1 45 4 4 3 1 10 3.5 4.5 4.5 1 20 .5 5 2.5 7.5 8.5 5.5 8.5 3.5 10 0 4-4 12 2.5 12 3 3.5 11 4.5 5 5.5 5 17.5 2.5 21.5 3.5 5 5 2.5 59 13.5 13 6 6 0 8-2 3.5-3 11.5-18.5 4-14 .5-5.5-1.5-38.5-1.5-13-1.5-6.5-3.5-5-11-10.5-9-22-3-26 6-12.5 3.5-22.5 2.5-6.5 3.5-4.5 22-21 3-4.5 3.5-22 0-6.5 1-10 2.5-1.5 9 0 3-1.5 7-9 3-5.5 3.5-10.5 3-4.5 8-4 4 0 13 2.5 6.5 5.5 9 5.5 9-1.5 2.5 1 9 5 5 4.5 10 11 9.5 7.5 6.5 10.5 7 6 18 9.5 16 14 3 1 6 0 2.5-1.5 1.5-3-.5-5-4.5-16 1.5-21 1.5-4 5.5-9 2.5-1.5 17-3 7.5-4.5 2.5 0 6 2.5 6-24.5 2.5-6 11 6 4 3.5 7.5 .5 2.5-8.5 .5-10 5-11.5 1-11.5 4-10.5 5-9.5 14.5-11.5 11.5-7 12.5-2.5 18.5-8.5 21.5-2.5 14-3.5 24.5-3.5 3.5-1.5 6.5-6.5 9.5-3 3.5-2.5 2-3.5-.5-4-16-16-1.5-5 1-4.5 7-7.5 48.5-46 9.5-12.5 11-7 24.5-5 43 1.5 13 5 7.5 5 14 12 13 5.5 7 0 40-5 25 3 7.5-.5 9-5 12-18.5 8.5-2.5 2.5-2 1-5.5 1-15.5-3.5-9.5 0-3.5 2.5-4.5 5.5-3.5 3-.5 3.5 .5 2.5 1.5 9 19.5 3.5 3.5 4 1.5 13.5-2 7-5.5 4-1 8.5 0 8 2 16.5-1.5 7.5-2.5 10-.5 7 .5 29.5 12 13.5-3 11-4 10 1 2.5 1.5 3 6.5 4.5 5.5 4.5 3.5 2 .5 3-.5 8-5.5 15.5-2 9 1 4.5 2.5 14.5 1.5 8-7.5 9-4 5.5-1.5 14 0 2.5-3 5-11-3-9 .5-5.5 7.5-9.5 1.5-6.5 8-4.5 2-2 9.5-25 3.5-1.5 0-1-1-.5 0 1 1.5 2 1.5 6 3.5 3 3-.5 2-3-3.5-3.5 3-8 10.5-11.5-6-6-.5-2 28-25 7-4-5-7.5 5.5-13.5 4.5-18 1.5-.5 5.5 1.5 25.5-4.5-2-15.5 .5-10 .5-4.5 3.5-4.5 23-7.5 8-1.5 16.5-7.5 3-2.5 .5-2.5-.5-2-6-5 6-10-15.5-11 4.5-9.5 8-9.5-11 .5-2 1-3 4.5-.5-.5 2.5-4 4.5-4.5 1.5-4-.5-2-5-4-.5-1.5 16.5-19 2.5-7.5-.5-1-2 0-2.5 2.5-1-.5 4.5-11.5 1-7-4.5-11.5-2-2.5-1.5 .5 3 4.5 2 9.5-.5 3-1 .5-1-1 1.5-4-1.5-1-1 4.5-2 3-7.5 5-11.5 6.5-1-1 6.5-4 8-10 2.5-6.5-.5-3.5-1.5 0-.5 6-5.5 6-2.5 0-6 3.5-15.5 7-8.5 5.5-1-1 1-1 27-19.5 .5-2-1.5 0-4.5 3-26 13.5-11 7.5-.5-.5 0-1.5 26.5-22 0-1.5-1 0-4.5 4.5-12 7.5-6.5 3-14 3.5-13.5 5.5-11 .5-4.5-1.5-6-3-3.5-.5-2.5 1-7.5 9.5-3 1-6-4.5 1-.5 5 2 1-1 1-2.5-.5-5.5-2.5-7-2-9 1.5-11 2-5.5 9-15.5 5.5-2 7-8.5 8-.5 3.5-1 .5-1.5-1-.5-3 1-10-1.5-7.5 4-9 2.5-5 5.5-1.5 0 0-1 10.5-11 5-8.5 9.5-8 .5-1.5-4.5 2.5-5 1.5-30 12.5-7 10.5-1.5 1-1-1 1.5-10.5 5-5-.5-1.5-13 7.5-6 4.5-22 4.5-2-1.5-12-1-6.5-6.5-9-4-6.5-1-5.5-5.5-3 0-9.5 5.5-3.5 4.5-1.5 13-4.5 17-6 11.5-2 6-4.5 7-2.5 9.5-2.5 4-3.5 2-11 1.5-3.5 0-9.5-4-12.5 2-8.5 3.5-9.5 8.5-3.5 1-.5 5.5-6.5 9-19 17-2 3-7 28.5-6 16-5 8.5-4 2-23.5 6-5.5 5-13 14.5-9.5 8-29 9.5-15 13.5-3 2-19.5 8-14.5 0-7 1.5-19 9-8 2-13 6-7.5 1.5-4.5-1-5.5-4-1.5-4-2-10.5-5-8-3.5-2.5-11-5-6 1-8 3-7.5-2-11-6-6.5-1.5-4 0-13.5 3-4.5 0-3.5-2.5-6-8.5-10.5-3.5-8 1-5 2-10 6.5-3.5 4.5-2.5 1.5-15.5 0-33-6-2.5 0-2.5 3-2.5 13.5-7.5 7-4 7-28 14.5-2.5 2-1 4.5 6 10.5-1 3.5-14 4-14.5-.5-15.5 16-.5 3.5 1.5 2.5 7.5 5.5 3.5 5 3 12.5 6.5 13 1 8 1 15-1 2-9.5 3-27.5-11-3 0-2.5 1.5-1 4.5-1.5 2.5-14.5 4.5-8.5 4-6.5 4.5-2 2 .5 2.5 9.5 6.5 2 2.5 0 2.5-8 15.5-17 8.5-2.5 2.5 0 3 5 7 0 3-1.5 2-12 9.5-7.5 8-9.5 7-9.5 .5-9.5-3.5-2.5 .5-6.5 11.5-13 6.5-6 11.5-17 13.5-33 11-16-3-9.5 1-24-1.5-33 6-18-3.5-6 0-3-2.5-6.5-19-3-3-12.5-6-11 5.5-6-.5-15-12-9-12-2.5-1-12 .5-1.5-2 0-2.5 5.5-13 1-8-6.5-19-.5-11.5-4-6.5 0-9 2.5-7 .5-4-6.5-17.5-2.5-22-3-1-5.5 .5-14 6-15-12-3.5-2-17.5-2-8 2.5-3 3 1 10-9.5 49.5 3 4.5 13.5 14.5 3.5 7.5-1 7.5-7.5 9-.5 9 2 8 14 12-.5 3-4.5 8.5 0 5 20.5 21.5 2 4-1 2-7.5 7-5 36-8 23-1 11.5-4 15.5-6 11-4 17.5-5 9.5-8 1.5-1.5 11.5-14.5 32-2 1.5-12-4.5-1.5 .5-14 42-10 25-2 31-1.5 .5-9-.5'
  };
  var COINTRACES = {
    cap: 'M265.5 972l4 7.5 2.5 8-.5 4-3.5 12 2.5 11 3 4 10.5 4.5 5 4.5 5.5 18.5 3 22 2 3.5 3 2.5 61.5 14.5 13 6 5 .5 7.5-1.5 5.5-4 12.5-21 3.5-13.5-.5-15',
    rade: 'M410 1027l-1-20.5-2-11-3-6-12-12-9.5-24-.5-10-2-13 6-13.5 4-24 5-8.5 15-13.5 10-12 4-22 0-7 1.5-10.5 2-1 9 0 3-1.5 7.5-9.5 2.5-5 2-7.5 3.5-6.5 9-5 4 0 13 2.5 10.5 8',
    mer: 'M693 715l8.5-7 14.5-9 13-2.5 18.5-8.5 21-2.5 14-3.5 24-3.5 3.5-1.5 7-6.5 9-3 4-2.5 2-3-.5-4-15.5-16.5-2-5 .5-4 7-8 49-46.5 9.5-11.5 7-5.5 8.5-3.5 19-3.5 41.5 1',
    estel: 'M944 554.5l14 1 11.5 3.5 8 5.5 16 13.5 12.5 5 6.5 0 41-5 29 3 5-1 6.5-4.5 13-18.5 8-2.5 2.5-2 1-5.5 1-15.5-3.5-9-.5-3.5 2-4 7.5-4.5 4-.5 4 2 8.5 19 3.5 3.5 3.5 1.5 6.5 0 7.5-1.5 8-5.5 3.5-1.5 8.5 .5 8 2 18-2',
    beaulieu: 'M354 802l4-3.5 4.5 0 14.5 17 5.5 2.5 6-.5 4.5-2 3.5-4.5 7.5-26.5 8-9 3-9 2-2.5 4-.5 7.5 5 3 0 3-1.5 3-4.5 2.5-2.5 10.5-.5 9.5-4 5.5-1 9 2 9 4 30.5-3 3.5-4 4.5-8.5 3-19-.5-10.5 2.5-4.5 3-1.5 2.5 .5 7.5 6.5 6 3.5 22 4 6.5-1 14-6.5 13.5-5 27-17.5 13.5-12 10-28',
    fourche: 'M662.5 646l20.5-16 10.5-4.5 11-7 3.5-5.5-.5-10.5 3.5-4 25-2.5 10.5-3 8.5-4 3.5-4.5 1.5-5-.5-5-3-8 1.5-6 4-2.5 11 0 4.5-1 9-5 6-7.5 1.5-3.5 1-5-.5-8.5 1.5-5 18.5-16.5 5.5-2 17 1.5 7-1.5 13-7.5 10.5-7.5 10-1.5 4-2 5-9.5 1.5-7 5.5-7.5 18.5-2',
    duc: 'M944 445.5l9.5-8 5.5-.5 2.5 1.5 6.5 8.5 8.5 4.5 2.5 6.5 4.5 6 2 2 4 .5 7-3.5 4.5-.5 36 6 3.5-2 4-9 7.5-7.5 4-13 2.5-3 8.5-2 8.5-.5 3.5 1.5 8.5 8 2.5 1 3 0 3-3 4-10 5-4 7-1 10.5 4 4-.5 2.5-2 4-9.5 3-3 7-2 8 1 3.5-1 6.5-3.5 17.5-13 7-2 9 3.5 15 2.5 4 2 3 3.5 1.5 6-1.5 13 .5 7 2 5.5 5 8.5 1.5 5.5 0 6.5-2 7.5',
    fleuri: 'M1217 474.5l-8 9-2.5 5-1 5.5 2 5.5 2.5 3 4.5 3 25 7 7.5 1 9.5-2.5 4-3 15-14 6.5-2.5 6.5-1 15.5 2 11 3 15 6 9 6.5 4 2 11 0 12.5 3 7 0 6-4 5.5-6.5 4.5-20.5 2-16 8-12 1-7.5 1.5-2-1.5-2 .5-4 8.5-21 2.5-3 5-3.5 9.5-5.5 4.5-1.5',
    justice: 'M473 663l12.5-2 24.5 1.5 8-1 9 1 8 2 34-11 17-13 6-12 13-6.5 6.5-11.5 2-.5 10.5 3.5 9.5-.5 9.5-7.5 7-7.5 12.5-10 1-1.5 0-3-5-7.5 .5-3 19-10.5 8-16-.5-2.5-1.5-2-9.5-6.5-.5-2.5 1-1.5 8-5.5 7.5-3.5 15-4.5 1.5-2.5 1.5-5 2-1 3 0 27 11 7-1.5 3.5-2.5 0-10',
    col: 'M750.5 500l-1.5-9-6.5-12-2.5-11-3.5-5.5-8-6-1-2.5 .5-3.5 15.5-15.5 14.5 0 14-4.5 1-3-6-10.5 .5-4 3-2.5 27.5-14.5 4.5-7 7.5-7 2.5-13.5 2.5-3 2.5 0 33 6 15.5 0 2-1 4-5 10.5-7 5-2 8.5-.5 6 1.5 4 2 5.5 8.5 3 2 4.5 .5 15.5-3 9 1.5 11 6 7 2 11-4 3.5 0 4 1.5 8.5 4.5 4.5 4.5 3 6.5 1.5 9',
    forna: 'M981 375l8 4 4 5 3 5.5 1.5 10 2 4 5.5 3.5 4 1 4.5-.5 16.5-7 7-2 19.5-9 7-1.5 15-.5 20.5-8.5 16.5-14.5 28.5-9 10-8 12.5-14.5 6-5 27-8 4.5-7 5.5-12.5 3-9.5 4.5-21.5 2.5-5.5 19-17 13-18 7.5-6.5 6-3 13.5-2.5 4.5 1 6 3',
    epingles: 'M1529.5 201.5l-7 4.5-6 3-14 3.5-14.5 5.5-11 .5-13.5-5-2.5 1-9.5 10.5-2.5-.5-5-3 0-1 1.5-.5 4.5 2 2-4 0-5-3.5-7.5-1.5-8.5 1.5-11.5 3-7 8-13.5 5.5-2 7.5-8.5 8-.5 3.5-2-1-1-3 1-10-1.5-7.5 4-9 2.5-4.5 5.5-2 0 5.5-7 5-5 5-8.5 10-8 0-2-4 3-5.5 1-30 13-8.5 11.5-1-1.5 1.5-10 5-5-.5-1-13 7-5.5 4.5-22 4.5-2.5-1.5-12-1-6.5-7-9-3.5-6.5-1.5-6.5-5.5-4.5 1-4.5 3.5',
    tete: 'M1302 255.5l-3 10-6.5 7-2.5 4.5-1 4.5 2 26-7.5 16-6 14.5-1.5 34.5-.5 3-4.5 5.5-1 3.5 2.5 10 0 3.5-10.5 12-6 9-5.5 9.5-5 12 0 12.5-1.5 11 1 3 1.5 2 4 1.5 3.5 0 6-1.5 11.5-6.5 1.5 1-4 2-9 7.5-8 4-9 3-7 0-1 1 1 1 6.5 0 15-2.5 19-9.5 12.5-3 9-.5 11 2.5 27 12 5 1 3.5-.5 .5 1.5-1 .5-7.5-.5-22-6-8.5-1.5',
    phare: 'M688 1043.5l-3-3.5 1-3-2.5-3.5-1-1-2.5 .5-1.5-1.5-3-9-1 .5 1 3-.5 .5-1-1-1.5-11-5-15.5-3-1-17.5 1.5-3.5 3-1.5 6.5-2.5 1-10-12-1 0 .5 14 2 7-1.5 6 1 11.5 48.5 86.5 5.5 32 1 10.5-2 9-2.5 7.5-5.5 8.5-8.5 6.5-8.5 4-10.5 1-14 10.5-8-8-2-3.5'
  };
  /* le repère de chaque mission sur la carte, en mètres du décor */
  var REPERES = { cles: [10507, -7536], marche: [10121, -4634], creneau: [10713, -3881], oeufs: [12025, -8913], boulanger: [9096, -5871], taxi: [16782, -8513], glaces: [7803, -5444], noces: [14115, -8370], album: [8031, -3510], cap: [10171, -2778], goutte: [15959, -8344], cinema: [14018, -8785], guide: [15240, -7915], sprint: [11996, -8913], dixsept: [17076, -10451], gomme: [6906, -4213], cones: [6906, -4213], cousin: [10632, -7709], orage: [13608, -9065], freins: [15205, -8435], lune: [14972, -8685], reserve: [15959, -8344], rochers: [14128, -8057], bateau: [15788, -8210], regularite: [9375, -6234], tour: [17592, -10604] };
  /* longueur (km) et quarante hauteurs (m), du départ à l’arrivée */
  var PROFILS = {
    cles: [2.3, [396, 399, 402, 405, 409, 412, 416, 420, 423, 427, 430, 433, 437, 442, 447, 451, 455, 460, 464, 468, 473, 476, 480, 484, 488, 491, 492, 493, 495, 496, 496, 497, 498, 499, 500, 501, 502, 502, 503, 503]],
    marche: [2.3, [8, 8, 9, 9, 8, 8, 10, 14, 19, 24, 26, 29, 31, 31, 31, 30, 30, 30, 30, 30, 31, 34, 35, 37, 38, 39, 40, 41, 42, 38, 34, 31, 27, 25, 22, 19, 18, 15, 13, 9]],
    oeufs: [1.7, [506, 502, 496, 490, 484, 480, 476, 472, 469, 466, 463, 460, 457, 452, 445, 440, 435, 430, 424, 418, 413, 408, 404, 403, 401, 401, 398, 393, 387, 383, 379, 376, 372, 367, 364, 362, 359, 356, 354, 355]],
    boulanger: [4.1, [4, 9, 20, 26, 21, 19, 22, 29, 34, 41, 45, 48, 52, 57, 62, 67, 72, 72, 70, 67, 67, 65, 60, 55, 50, 44, 39, 35, 31, 29, 28, 27, 27, 27, 27, 27, 27, 24, 18, 20]],
    taxi: [4.4, [86, 84, 82, 80, 78, 75, 72, 68, 65, 62, 58, 55, 51, 47, 42, 38, 34, 29, 26, 12, 6, 5, 7, 9, 12, 21, 24, 22, 19, 14, 5, 4, 4, 5, 11, 21, 31, 39, 47, 44]],
    glaces: [5.6, [7, 7, 7, 9, 8, 14, 23, 33, 42, 52, 60, 70, 79, 88, 97, 104, 114, 124, 134, 143, 146, 150, 134, 113, 95, 91, 97, 89, 77, 64, 55, 49, 45, 37, 21, 10, 1, 2, 2, 3]],
    noces: [8.1, [355, 361, 367, 365, 359, 347, 335, 324, 312, 300, 287, 276, 263, 251, 238, 225, 212, 200, 187, 175, 161, 152, 141, 128, 114, 99, 86, 77, 68, 59, 57, 55, 46, 32, 22, 19, 20, 21, 21, 21]],
    album: [4, [8, 13, 18, 24, 28, 33, 38, 41, 43, 45, 48, 52, 56, 60, 64, 67, 68, 67, 67, 67, 67, 67, 67, 65, 63, 61, 61, 62, 62, 62, 62, 62, 63, 63, 61, 59, 57, 55, 53, 51]],
    cap: [6.9, [12, 1, 3, 12, 17, 29, 42, 53, 59, 58, 57, 56, 55, 55, 55, 56, 56, 58, 54, 64, 69, 74, 76, 74, 72, 74, 73, 66, 60, 55, 43, 39, 35, 30, 30, 31, 27, 14, 8, 8]],
    goutte: [7.3, [480, 473, 465, 454, 438, 420, 403, 386, 369, 353, 338, 321, 307, 295, 285, 276, 267, 257, 248, 238, 229, 220, 211, 202, 192, 190, 180, 171, 161, 152, 144, 134, 125, 117, 106, 96, 85, 82, 78, 73]],
    cinema: [3.1, [362, 365, 367, 366, 365, 364, 362, 360, 355, 351, 347, 342, 338, 333, 329, 324, 320, 316, 311, 306, 302, 297, 293, 288, 283, 280, 277, 274, 270, 266, 261, 260, 254, 248, 245, 241, 237, 233, 229, 225]],
    guide: [7.2, [21, 21, 21, 21, 20, 20, 24, 35, 46, 55, 56, 58, 64, 73, 79, 85, 86, 88, 92, 90, 87, 83, 80, 76, 70, 64, 59, 54, 47, 39, 33, 27, 6, 5, 5, 5, 4, 0, 4, 4]],
    sprint: [1.7, [353, 354, 356, 359, 362, 364, 368, 372, 376, 379, 383, 387, 393, 398, 401, 401, 403, 404, 408, 413, 418, 424, 429, 435, 441, 447, 454, 458, 461, 464, 467, 470, 473, 477, 481, 486, 491, 497, 504, 507]],
    dixsept: [8, [44, 54, 58, 67, 77, 95, 104, 114, 129, 142, 155, 169, 182, 190, 201, 215, 226, 236, 245, 259, 272, 284, 297, 310, 323, 336, 348, 360, 372, 385, 398, 411, 423, 437, 446, 453, 460, 467, 474, 480]],
    cousin: [4.6, [330, 338, 348, 359, 369, 379, 389, 396, 402, 409, 416, 423, 429, 436, 445, 453, 462, 470, 477, 485, 491, 494, 496, 497, 499, 501, 502, 503, 505, 506, 504, 501, 499, 497, 497, 499, 500, 503, 505, 507]],
    orage: [5.3, [507, 509, 512, 514, 516, 519, 521, 524, 527, 530, 529, 529, 528, 528, 527, 524, 520, 517, 513, 510, 507, 503, 500, 497, 494, 491, 489, 488, 487, 486, 485, 482, 479, 474, 469, 464, 464, 469, 475, 480]],
    freins: [4.2, [476, 473, 469, 465, 458, 450, 441, 432, 421, 410, 401, 392, 383, 372, 362, 353, 344, 336, 326, 316, 308, 301, 294, 289, 283, 278, 273, 267, 262, 257, 251, 246, 240, 235, 230, 224, 219, 214, 209, 203]],
    lune: [6.3, [355, 359, 365, 366, 364, 360, 351, 341, 332, 323, 314, 304, 295, 285, 278, 271, 262, 255, 245, 237, 229, 221, 214, 207, 198, 188, 180, 172, 164, 156, 147, 138, 128, 119, 111, 113, 121, 131, 143, 153]],
    reserve: [7.3, [480, 473, 465, 454, 438, 420, 403, 386, 369, 353, 338, 321, 307, 295, 285, 276, 267, 257, 248, 238, 229, 220, 211, 202, 192, 190, 180, 171, 161, 152, 144, 134, 125, 117, 106, 96, 85, 82, 78, 73]],
    rochers: [1.2, [55, 56, 56, 56, 56, 56, 57, 57, 57, 57, 58, 58, 58, 59, 60, 62, 63, 64, 66, 67, 69, 70, 72, 73, 74, 76, 77, 78, 79, 80, 81, 82, 83, 84, 84, 85, 85, 85, 86, 86]],
    bateau: [9.5, [355, 362, 366, 363, 351, 337, 323, 309, 295, 281, 272, 260, 246, 233, 221, 211, 198, 185, 173, 161, 147, 134, 120, 110, 120, 137, 152, 134, 123, 114, 102, 90, 78, 66, 56, 45, 27, 20, 5, 4]],
    regularite: [24.1, [330, 381, 419, 460, 494, 503, 500, 502, 468, 403, 358, 366, 353, 334, 304, 274, 269, 261, 237, 207, 180, 171, 153, 133, 95, 68, 66, 35, 27, 19, 39, 79, 109, 131, 147, 173, 209, 251, 289, 329]],
    tour: [44, [7, 42, 67, 62, 48, 69, 29, 20, 13, 26, 21, 37, 76, 88, 61, 9, 11, 46, 102, 171, 233, 299, 368, 439, 478, 481, 496, 523, 524, 504, 505, 478, 405, 324, 279, 245, 173, 84, 14, 7]]
  };
  /* une carte postale par belvédère */
  var BELVEDERES = [['bv-cap-nice', 'Cap de Nice'], ['bv-falaises', 'Falaises du mont Boron'], ['bv-gaton', 'Pointe du Gaton'], ['bv-madame', 'Au-dessus de la pointe Madame'], ['bv-darse', 'Au-dessus de la Darse'], ['bv-marinieres', 'Au-dessus des Marinières'], ['bv-cap-roux', 'Cap Roux'], ['bv-calanca', 'La Calanca'], ['bv-estel', 'Au-dessus du cap Estel'], ['bv-pissarelles', 'Barre de Pissarelles'], ['bv-beaulieu', 'Au-dessus de Beaulieu'], ['bv-fourche-bas', 'Sous le mont Fourche'], ['bv-duc', 'Vallon du Duc'], ['bv-fleuri', 'Au-dessus du cap Fleuri'], ['bv-leuze', 'Mont Leuze'], ['bv-justice', 'Plateau de la Justice'], ['bv-fourche', 'Mont Fourche'], ['bv-simboula', 'Le Simboula'], ['bv-forna', 'Sous la cime de la Forna'], ['bv-lacets', 'Lacets de Beaulieu'], ['bv-loubiere', 'Barre de Loubière'], ['bv-mules', 'Mont des Mules'], ['bv-crau', 'Crau de Nao'], ['bv-condamine', 'Au-dessus de la Condamine']];
  /* TRACÉS : fin */
  function cx(x) { return (x - 5200) / 8; }
  function cy(z) { return (z + 12200) / 8; }
  var VILLES = [['Nice', 6050, -5150, 1], ['Monaco', 17560, -9450, 1], ['Villefranche', 9750, -5950, 1], ['La Turbie', 15640, -10560, 1], ['Èze', 12590, -8330, 1],
    ['Beaulieu', 10500, -6350, 0], ['Cap Ferrat', 10560, -3560, 0], ['Cap-d’Ail', 16200, -7900, 0], ['Col d’Èze', 11600, -8980, 0]];
  /* les tracés sont en ligne brisée ; on les arrondit en passant par le milieu de chaque segment */
  var lisses = {};
  function lisse(d) {
    if (lisses[d]) return lisses[d];
    var s = d.split('M').slice(1).map(function (bout) {
      var n = bout.match(/-?\d*\.?\d+/g).map(Number), x = n[0], y = n[1], r = 'M' + x + ' ' + y, i, a, b;
      for (i = 2; i < n.length; i += 2) {
        a = x + n[i]; b = y + n[i + 1];
        r += i + 2 < n.length ? 'Q' + (i === 2 ? (x + a) / 2 + ' ' + (y + b) / 2 : x + ' ' + y) + ' ' + ((x + a) / 2).toFixed(1) + ' ' + ((y + b) / 2).toFixed(1) : 'Q' + x + ' ' + y + ' ' + a + ' ' + b;
        x = a; y = b;
      }
      return r;
    }).join('');
    return (lisses[d] = s);
  }
  /* les points d’un tracé, pour cadrer et poser les repères */
  function pointsDe(d) {
    var l = [], n = d.replace(/^M/, '').match(/-?\d*\.?\d+/g).map(Number), x = n[0], y = n[1], i;
    l.push([x, y]);
    for (i = 2; i < n.length; i += 2) { x += n[i]; y += n[i + 1]; l.push([x, y]); }
    return l;
  }
  /* les traits gardent leur épaisseur à l’écran : --u vaut une unité de dessin par pixel (cadreCarte et miniCarte la posent) */
  function carteSvg(dedans, vb, id, u) {
    id = id || 'coMer';
    return '<svg class="co-carte-svg" viewBox="' + (vb ? vb.join(' ') : '0 0 ' + CW + ' ' + CH) + '"' + (vb ? ' style="--u:' + u.toFixed(3) + '"' : ' width="' + CW + '" height="' + CH + '"') + ' aria-hidden="true">' +
      '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#1d4a63"/><stop offset=".55" stop-color="#123549"/><stop offset="1" stop-color="#0b2233"/></linearGradient></defs>' +
      '<rect x="-900" y="-900" width="' + (CW + 1800) + '" height="' + (CH + 1800) + '" fill="url(#' + id + ')"/>' +
      '<g fill="none" stroke-linejoin="round" stroke="#7cc3d0"><path d="' + TERRE[0] + '" stroke-opacity=".1" stroke-width="46"/><path d="' + TERRE[0] + '" stroke-opacity=".16" stroke-width="20"/></g>' +
      '<path d="' + TERRE[0] + '" class="terre"/><path d="' + TERRE[1] + '" fill="#445746"/><path d="' + TERRE[2] + '" fill="#50634a"/><path d="' + TERRE[3] + '" fill="#5f704f"/><path d="' + TERRE[4] + '" fill="#717d59"/>' +
      '<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="' + lisse(ROUTES[1]) + '" class="rb o"/><path d="' + lisse(ROUTES[0]) + '" class="ra o"/><path d="' + lisse(ROUTES[1]) + '" class="rb"/><path d="' + lisse(ROUTES[0]) + '" class="ra"/></g>' + (dedans || '') + '</svg>';
  }

  /* les autocollants : des couches « remplissage|tracé|trait|épaisseur » dans une boîte de 200 ; la première est la silhouette, qu’un bord crème déborde, et finit au besoin par l’angle dont le tout
     se penche. Un trait long de 1 fait un disque. La 3D peint les mêmes (a.collant, js/sim/voiture-modeles.js) */
  var DESSINS = {
    volant: ['#17355f|M12 100a88 88 0 1 1 176 0 88 88 0 1 1-176 0z|||-42', '|M21 100a79 79 0 1 1 158 0 79 79 0 1 1-158 0z|#f2b632|3', '|M68 61a32 32 0 1 1 64 0 32 32 0 1 1-64 0zm0 0h64m-32 0V179m0-26h22m-22 18h16|#0a1c38|14', '|M68 56a32 32 0 1 1 64 0 32 32 0 1 1-64 0zm0 0h64m-32 0V174m0-26h22m-22 18h16|#ffc531|12', '|M100 56h1|#fff3c4|14', '|M75 42a29 29 0 0 1 25-16M97 96v74|#fff3c4|3', '#fff|M169 95l-5 12 6 11-11-5-11 6 5-12-6-11 11 5z'],
    services: ['#d9a15c|M100 180 26 142V68l74-38 74 38v74z', '#efc88d|M100 106 26 68l74-38 74 38z', '#b67d40|M100 106l74-38v74l-74 38z', '|M63 161V87l74-38m0 112V87L63 49|#d5372c|10', '#fff6e6|M72 116l20 10v26L72 142z', '|M77 128l10 5m-10 4 10 5|#8a5a2c|3', '#ef5546|M100 68C80 28 40 28 48 50c6 18 36 20 52 18 16 2 46 0 52-18 8-22-32-22-52 18z|#a8231c|3', '|M100 68 76 94m24-26 26 24|#ef5546|10', '|M100 67h1|#a8231c|18'],
    carte: ['#fffaf0|M22 46H178V154H22z|||-8', '#9fdcf2|M30 54H170v92H30z', '|M66 86h1|#ffd249|32', '#2f6b47|M170 68c-22 4-30 22-50 26-20 4-32 6-42 14h92z', '#5c9a58|M170 92c-22 2-34 10-50 16h50z', '#1c7fb9|M30 106H170v40H30z', '|M40 118H58m54 2h30m-18 12h34M40 136H56|#7cc8e6|4', '#fff|M76 94v34h24z', '#e0452f|M62 131h42l-8 11H70z', '#fff|M134 58h30V92H134z', '#e0452f|M138 62h22V88H138z', '|M149 75h1|#ffd249|13', '|M114 82a12 12 0 1 1 24 0 12 12 0 1 1-24 0zM84 74q8-6 16 0 8 6 14 0M84 84q8-6 16 0 8 6 14 0|#2b3a55|3'],
    sensations: ['#fff|M36 34q15 7 30 10 15 1 30-4 15-6 30-12 15-5 30-4 15 3 30 10V138q-15-7-30-10-15-1-30 4-15 6-30 12-15 5-30 4-15-3-30-10zM26 20H36V186H26z', '#17181d|M36 34q15 7 30 10V70Q51 67 36 60zm0 52q15 7 30 10v26q-15-3-30-10zM66 70q15 1 30-4V92q-15 5-30 4zm0 52q15 1 30-4v26q-15 5-30 4zM96 40q15-6 30-12V54q-15 6-30 12zm0 52q15-6 30-12v26q-15 6-30 12zm30-38q15-5 30-4V76q-15-1-30 4zm0 52q15-5 30-4v26q-15-1-30 4zm30-82q15 3 30 10V60q-15-7-30-10zm0 52q15 3 30 10v26q-15-7-30-10z', '#d5372c|M26 24H36V186H26z', '|M31 22h1|#f2b632|18'],
    sangfroid: ['#a5dcf4|M24 68 54 26H172l4 118-30 36H30z|#a5dcf4|12', '#6fbbe4|M144 68l30-42 2 118-30 36z|#6fbbe4|10', '#e4f7ff|M24 66 54 26H172L144 66z|#e4f7ff|10', '|M38 84v40m0 14v6|#fff|9', '#14171f|M30 92H142l-8 28c-10 12-34 12-40-6l-4-12H84l-6 12c-6 18-30 18-38 6z', '|M52 102l-7 12m65-12-7 14|#7fb7d6|5', '|M68 148q24 14 46-6|#1d5a86|7', '#fff|M156 80l8-12v32l-8 12z', '#5cb0dd|M124 164c6 8 8 12 0 16-8-4-6-8 0-16z'],
    voyage: ['#b67a1e|M24 108a76 76 0 1 1 152 0 76 76 0 1 1-152 0zM84 26a16 16 0 1 1 32 0 16 16 0 1 1-32 0z', '|M100 24h1|#fff6e6|12', '|M100 108h1|#f7cf68|132', '|M100 108h1|#8a5a14|116', '|M100 108h1|#fff8e6|110', '#e9cf98|M100 62l10 36 36 10-36 10-10 36-10-36-36-10L90 98z', '|M94 74V59l12 15V59m40 49h10M44 108H54m46 46v10|#22324f|5', '#d9382c|M131 59l-21 55-20-12z', '#22324f|M69 157l21-55 20 12z', '|M100 108h1|#f7cf68|16', '|M48 76A62 62 0 0 1 80 50|#fff8dc|5']
  };
  function decalque(id, place) {
    var l = DESSINS[id], s = l[0].split('|');
    return '<g stroke-linejoin="round" stroke-linecap="round" transform="' + place + 'rotate(' + (s[4] || 0) + ' 100 100)">' + ['#fff6e6|' + s[1] + '|#fff6e6|20'].concat(l).map(function (c) { c = c.split('|'); return '<path d="' + c[1] + '" fill="' + (c[0] || 'none') + '"' + (c[2] ? ' stroke="' + c[2] + '" stroke-width="' + c[3] + '"' : '') + '/>'; }).join('') + '</g>';
  }

  /* les voitures, de profil, nez à droite : 48 unités par mètre, sol à y = 92 ; k : l’autocollant sur la portière (centre, côté) */
  var ROUES = { pitchoun: [63, 179, 14.5], bastidon: [58, 190, 15.5], farandole: [58, 165, 14.5], nacre: [50, 188, 17], girelle: [53, 179, 17] };
  function roue(x, r, genre) {
    var s = '<circle cx="' + x + '" cy="' + (92 - r) + '" r="' + r + '" fill="#14161c"/><circle cx="' + x + '" cy="' + (92 - r) + '" r="' + (r * 0.72).toFixed(1) + '" fill="#2b2f38"/>', i, a, c = 92 - r, k = r * 0.66;
    if (genre === 'rayons') {
      for (i = 0; i < 12; i++) { a = i * Math.PI / 6; s += '<path d="M' + x + ' ' + c + 'L' + (x + Math.cos(a) * k).toFixed(1) + ' ' + (c + Math.sin(a) * k).toFixed(1) + '" stroke="#d9dde2" stroke-width=".9"/>'; }
      s += '<circle cx="' + x + '" cy="' + c + '" r="' + k.toFixed(1) + '" fill="none" stroke="#eef1f4" stroke-width="1.6"/><circle cx="' + x + '" cy="' + c + '" r="2.6" fill="#f4f6f8"/>';
    } else if (genre === 'tole') {
      s += '<circle cx="' + x + '" cy="' + c + '" r="' + k.toFixed(1) + '" fill="#b9bfc7"/><circle cx="' + x + '" cy="' + c + '" r="' + (k * 0.62).toFixed(1) + '" fill="#8c939d"/><circle cx="' + x + '" cy="' + c + '" r="' + (k * 0.34).toFixed(1) + '" fill="#e2e5e9"/>';
    } else {
      for (i = 0; i < (genre === 'dix' ? 10 : 5); i++) { a = i * Math.PI * 2 / (genre === 'dix' ? 10 : 5) - Math.PI / 2; s += '<path d="M' + x + ' ' + c + 'L' + (x + Math.cos(a) * k).toFixed(1) + ' ' + (c + Math.sin(a) * k).toFixed(1) + '" stroke="#cfd5dc" stroke-width="' + (genre === 'dix' ? 1.7 : 4) + '"/>'; }
      s += '<circle cx="' + x + '" cy="' + c + '" r="' + k.toFixed(1) + '" fill="none" stroke="#dfe3e8" stroke-width="1.4"/><circle cx="' + x + '" cy="' + c + '" r="2.2" fill="#6d747f"/>';
    }
    return s;
  }
  var CAISSES = {
    pitchoun: { roue: 'tole', k: [127, 64, 20],
      c: 'M35 79c-2-9-2-17 0-26 3-12 7-22 14-28 3-3 7-4 12-4.5 18-1.5 38-1.5 54 1 6 1 11 4 15 8l17 18c14 1.5 32 3.5 44 8 9 3 13 9 14 16l0 6c0 3-1 5-4 5.500l-7 0a16.5 16.5 0 00-32 0l-83 1a16.5 16.5 0 00-32-1l-8-.5c-3 0-4-2-4-3.500z',
      v: 'M47 46c2-8 5-14 9-18 2-2 4-2.5 7-2.800l24-1.2 1 23zM93 24c8 0 16 .5 22 1.5 4 1 7 3 10 6l14 15.5-45 0z',
      d: '<path d="M90 24l1 57M35 55c30-3 74-4 116-3" class="t"/><path d="M96 57l11 0" class="p"/><path d="M36 50l7 0 0 13-8 0z" fill="#d8291f"/><path d="M196 58c5 2 8 5 9 9l-11-1c-2-3-1-6 2-8z" fill="#fdf6de"/><path d="M41 74c50 3 116 2 166-1l0 5c-1 3-2 3.5-4 3.500l-164 0c-3 0-4-2-4-3.500z" fill="#22252c" opacity=".55"/><path d="M137 45l7 0c2 1 2 5 0 6l-6 0z" class="m"/>' },
    bastidon: { roue: 'tole', k: [139, 64, 18],
      c: 'M25 80l0-54c0-6 3-9 9-9.5 34-2 74-2 98 0 6 .5 10 3 13 7l17 23c14 2 32 5 42 9 8 3 12 9 13 16l0 6c0 3-1 5-4 5.500l-6 0a17.5 17.5 0 00-34 0l-97 1a17.5 17.5 0 00-34-1l-12-.5c-3 0-5-1-5-3.500z',
      v: 'M112 23c8 0 14 .3 19 1 4 .6 6 2 8 5l13 18-40 0z',
      d: '<path d="M107 20l1 62M33 24l68-2 0 24-68 1z" class="t"/><path d="M160 47l0 34M25 57c50-3 100-3 138-1" class="t"/><path d="M113 57l11 0" class="p"/><path d="M25 44l5 0 0 18-5 0z" fill="#d8291f"/><path d="M206 60c6 2 9 6 10 10l-12-1c-2-3-1-7 2-9z" fill="#fdf6de"/><path d="M27 73c50 3 138 2 190-1l0 6c-1 3-2 4-4 4l-182 0c-3 0-4-2-4-4z" fill="#22252c" opacity=".5"/><path d="M150 44l8 0c2 2 2 8 0 9l-7 0z" class="m"/><path d="M38 14l66 0M44 14l0 4M96 14l0 4" stroke="#3a3f4a" stroke-width="2.2" fill="none"/>' },
    farandole: { roue: 'rayons', k: [125, 69, 18],
      c: 'M24 72c0-9 5-16 14-18 18-4 40-4 58-3l40-1c18 0 40 2 54 8 9 4 13 9 14 15l0 4c0 3-2 5-5 5l-15 0a16.5 16.5 0 00-32 0l-77 0a16.5 16.5 0 00-32 0l-13 0c-4 0-6-3-6-6z',
      v: 'M129 50l-13-20 3-1c9 5 17 12 22 21z',
      d: '<path d="M70 51c4-8 14-12 22-12 4 0 6 3 6 12zM104 51c1-6 4-9 9-9 5 0 7 4 8 9z" fill="#5a2b1c"/><path d="M60 52c4-7 12-10 20-10l-6 10z" fill="#1c1f27"/><path d="M28 62c50-6 120-6 170 2" class="ch"/><path d="M100 52l-1 29M136 51l1 29" class="t"/><path d="M106 60l10 0" class="p"/><path d="M116 30l13 20" stroke="#e9edf1" stroke-width="2.4" fill="none"/><circle cx="198" cy="66" r="5.2" fill="#fdf6de" stroke="#e9edf1" stroke-width="1.6"/><path d="M25 62l6-1 0 8-6 0z" fill="#d8291f"/><path d="M20 77l12 0M196 78l12 0" stroke="#e9edf1" stroke-width="3.6" stroke-linecap="round"/><path d="M120 50a7 7 0 016-9" stroke="#22252c" stroke-width="2.2" fill="none"/>' },
    nacre: { roue: 'dix', k: [134, 66, 20],
      c: 'M14 73c-1-9 1-17 6-21 12-8 26-20 44-27 20-6 52-6 70 1 14 6 26 14 38 22 18 1 38 5 48 12 6 4 8 9 8 15l0 3c0 3-2 5-5 5l-15 0a19.5 19.5 0 00-38 0l-100 0a19.5 19.5 0 00-38 0l-12 0c-4 0-6-3-6-7z',
      v: 'M46 47c10-8 20-14 32-17l16-1.5 1 19.500zM100 28.200c12-.2 22 .8 30 4 10 4 18 9 26 15.500l-55 .8z',
      d: '<path d="M97 28l2 54M150 49c3 10 3 22 1 33" class="t"/><path d="M16 60c60-8 140-8 206 3" class="r"/><path d="M106 58l10 0M58 58l10 0" class="p"/><path d="M15 57c6-2 12-3 20-3l-3 5-17 3z" fill="#e0302a"/><path d="M206 58c8 2 14 5 16 9l-9-1c-5-1-8-4-7-8z" fill="#f2f8ff"/><path d="M20 76c60 3 140 3 206-1l1 2c0 3-2 5-5 5l-196 0c-4 0-6-3-6-6z" fill="#22252c" opacity=".42"/><path d="M146 46l9 0c2 2 1 6-1 7l-8-1z" class="m"/>' },
    girelle: { roue: 'cinq', k: [137, 66, 18],
      c: 'M20 70c0-8 2-14 7-17 12-3 22-7 32-12 12-7 24-12 40-13 16-.5 28 3 40 9l18 11c20 1 42 5 54 12 6 4 8 8 8 13l0 4c0 4-2 5-5 5l-16 0a19.5 19.5 0 00-38 0l-88 0a19.5 19.5 0 00-38 0l-9 0c-4 0-5-5-5-12z',
      v: 'M66 46c10-7 20-12 32-13.500l8-.5 1 16.500zM112 32c10 0 18 2.5 26 7l14 9-39 .8z',
      d: '<path d="M109 32l1 50M156 49c2 12 1 24-3 33" class="t"/><path d="M22 58c30-9 70-11 130-8" class="r"/><path d="M74 64c12-5 24-7 34-6l-4 12c-10 1-20 2-28 3z" fill="#15171d" opacity=".55"/><path d="M114 57l10 0" class="p"/><path d="M20 55l14-3 0 6-14 4z" fill="#e0302a"/><path d="M204 57c8 2 13 5 14 9l-13-2c-4-1-5-5-1-7z" fill="#f6fbff"/><path d="M22 77c60 3 134 3 196-1l1 2c0 3-2 4-5 4l-186 0c-4 0-5-2-6-5z" fill="#15171d" opacity=".6"/><path d="M18 48l22-5 2 3-22 6z" fill="#15171d"/><path d="M144 45l9 0c2 2 1 6-1 7l-9-1z" class="m"/>' }
  };
  function silhouette(id, teinte, cls, collant) {
    var c = CAISSES[id], w = ROUES[id], t = teinte || (VOITURES[id].teintes[0][0]), k = c.k;
    return '<svg class="co-auto ' + (cls || '') + '" viewBox="0 0 240 100" aria-hidden="true"><defs>' +
      '<linearGradient id="coLustre" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".34" stop-color="#fff" stop-opacity=".07"/><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>' +
      '<linearGradient id="coVitre" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#8fb9c9"/><stop offset=".5" stop-color="#38566a"/><stop offset="1" stop-color="#16232f"/></linearGradient></defs>' +
      '<ellipse cx="120" cy="92.5" rx="104" ry="5" fill="#000" opacity=".34"/>' +
      '<path d="' + c.c + '" fill="' + t + '"/>' + (collant ? decalque(collant, 'translate(' + (k[0] - k[2] / 2) + ' ' + (k[1] - k[2] / 2) + ')scale(' + k[2] / 200 + ')') : '') + '<path d="' + c.c + '" fill="url(#coLustre)"/><path d="' + c.v + '" fill="url(#coVitre)"/>' + c.d.replace(/class="m"/g, 'fill="' + t + '" stroke="#0008" stroke-width=".8"') +
      roue(w[0], w[2], c.roue) + roue(w[1], w[2], c.roue) + '</svg>';
  }

  /* ---------- les ciels : l’heure et le temps donnent la couleur de la fiche ---------- */
  function cielCss(h, m) {
    var nuit = h >= 20.8 || h < 5.6, soir = !nuit && h >= 17.4, aube = !nuit && h < 8.4, gris = m && (m.pluie > 0.3 || m.nuages > 0.72);
    if (gris) return nuit ? 'linear-gradient(180deg,#0b1220 0%,#1c2738 60%,#33404d 100%)' : 'linear-gradient(180deg,#5b6874 0%,#8c979d 55%,#b9bdb8 100%)';
    if (nuit) return 'linear-gradient(180deg,#060b1d 0%,#122146 58%,#2c3a63 100%)';
    if (soir) return 'linear-gradient(180deg,#2a3f6d 0%,#8a5f7d 34%,#ea7f4f 64%,#ffc46f 100%)';
    if (aube) return 'linear-gradient(180deg,#4b7fb4 0%,#a9c4d6 46%,#ffd9ad 100%)';
    return 'linear-gradient(180deg,#2a78b8 0%,#74b4da 52%,#d3e8ec 100%)';
  }
  function alea(i) { var v = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); }
  /* le paysage d’une fiche : la mer, le cap, la corniche et son parapet. La voiture se pose sur la chaussée (bas de l’image). */
  function decor(h, m, genre) {
    var nuit = h >= 20.8 || h < 5.6, soir = !nuit && h >= 17.4, s = '', i, x, y, pluie = m && m.pluie > 0.05, n = m ? m.nuages : 0.2, brume = m && m.visibilite < 10000;
    var loin = nuit ? '#17233f' : soir ? '#6a5674' : '#6d93a8', pres = nuit ? '#0f1a2c' : soir ? '#4a3f53' : '#4b6a62', mer = nuit ? '#0c1930' : soir ? '#b5664f' : '#2f7da6', eclat = nuit ? '#8fa9d8' : soir ? '#ffd58a' : '#d8f0f4';
    if (nuit) { for (i = 0; i < 40; i++) s += '<circle cx="' + (alea(i) * 400).toFixed(0) + '" cy="' + (alea(i + 50) * 80).toFixed(0) + '" r="' + (0.5 + (i % 3) * 0.4) + '" fill="#fff" opacity="' + (0.35 + (i % 4) * 0.15) + '"/>'; } else if (!pluie && n < 0.7) {
      x = soir ? 292 : 318; y = soir ? 92 : 30; s += '<circle cx="' + x + '" cy="' + y + '" r="60" fill="#fff2c8" opacity=".16"/><circle cx="' + x + '" cy="' + y + '" r="30" fill="#fff2c8" opacity=".28"/><circle cx="' + x + '" cy="' + y + '" r="' + (soir ? 15 : 12) + '" fill="#fff8e2"/>';
    }
    for (i = 0; i < Math.round(n * 6); i++) { x = 20 + (i * 151) % 390; y = 16 + (i * 41) % 46; s += '<g fill="' + (soir ? '#ffd9c2' : '#fff') + '" opacity="' + (nuit ? 0.1 : soir ? 0.42 : 0.55) + '"><path d="M' + x + ' ' + y + 'c8-7 20-8 28-3 8-5 20-3 24 3 12-1 22 3 26 6l-92 2c2-4 7-7 14-8z"/></g>'; }
    s += '<rect x="0" y="106" width="400" height="40" fill="' + mer + '"/><path d="M' + (soir ? 262 : 300) + ' 108l60 0M' + (soir ? 250 : 290) + ' 113l86 0M' + (soir ? 270 : 312) + ' 119l50 0M150 111l26 0M190 117l22 0" stroke="' + eclat + '" stroke-width="1.5" opacity="' + (nuit ? 0.3 : 0.75) + '"/>';
    s += '<path d="M400 106c-20-3-34-14-54-18-24-4-30-14-52-10-16 3-20 14-38 18-16 4-30 5-44 10z" fill="' + loin + '"/><path d="M0 40c22 2 30 20 52 24 20 4 26 18 44 22 20 6 34 14 66 20l-162 0z" fill="' + pres + '"/><path d="M0 62c26 6 40 26 66 32 18 4 34 8 50 12l-116 0z" fill="#000" opacity=".16"/>';
    for (i = 0; i < 9; i++) { x = 6 + i * 13 + alea(i + 9) * 6; y = 70 + i * 3.6; s += '<rect x="' + x.toFixed(0) + '" y="' + y.toFixed(0) + '" width="' + (5 + (i % 3) * 2) + '" height="' + (5 + (i % 2) * 3) + '" fill="' + (nuit ? '#ffcf7a' : i % 3 ? '#f0d9b8' : '#e2b48f') + '" opacity="' + (nuit ? 0.8 : 0.9) + '"/>'; }
    if (brume) s += '<rect x="0" y="60" width="400" height="60" fill="#e9eceb" opacity=".5"/>';
    /* le parapet et la route */
    s += '<rect x="0" y="133" width="400" height="13" fill="' + (nuit ? '#2b303c' : soir ? '#a98b72' : '#cbbf9f') + '"/><path d="M0 134.500l400 0" stroke="#fff" stroke-width="2.2" opacity="' + (nuit ? 0.12 : 0.45) + '"/><path d="M0 139.500l400 0M22 134l0 5M58 134l0 5M94 134l0 5M130 134l0 5M166 134l0 5M202 134l0 5M238 134l0 5M274 134l0 5M310 134l0 5M346 134l0 5M382 134l0 5M40 140l0 6M76 140l0 6M112 140l0 6M148 140l0 6M184 140l0 6M220 140l0 6M256 140l0 6M292 140l0 6M328 140l0 6M364 140l0 6" stroke="#000" stroke-width=".8" opacity=".22"/>' +
      '<rect x="0" y="146" width="400" height="54" fill="' + (nuit ? '#1b1f28' : pluie ? '#3d434b' : soir ? '#5a5358' : '#63676c') + '"/><rect x="0" y="146" width="400" height="7" fill="#000" opacity=".2"/><path d="M-6 186l400 0" stroke="#f4efe2" stroke-width="2.6" stroke-dasharray="34 26" class="co-bande" opacity=".8"/>';
    if (genre !== 'nu') s += '<g fill="' + (nuit ? '#0b1420' : soir ? '#2c3336' : '#2f5144') + '"><path d="M372 134c-3-26-4-44-2-66l4 0c0 24 1 44 3 66z"/><path d="M330 62c8-14 24-20 40-18 16-3 30 4 38 14-4 8-16 8-24 6-8 6-20 6-28 2-10 4-22 3-26-4z"/></g>';
    return '<svg class="co-decor" viewBox="0 0 400 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' + s + '</svg>' + (m && m.pluie > 0.05 ? '<div class="co-pluie"></div>' : '');
  }
  function scene(id, teinte, h, m, plus, collant) {
    var nuit = h >= 20.8 || h < 5.6;
    return '<div class="co-scene' + (nuit ? ' nuit' : '') + '" style="background:' + cielCss(h, m) + '">' + decor(h, m) + '<div class="co-scene-auto">' + (nuit || (m && m.pluie > 0.3) ? '<i class="co-phare"></i>' : '') + silhouette(id, teinte, '', collant) + '</div>' + (plus || '') + '</div>';
  }
  function eto(n, sur, cls) { var s = '', i; for (i = 0; i < sur; i++) s += '<i class="' + (i < n ? 'ok' : '') + '">★</i>'; return '<span class="co-eto ' + (cls || '') + '" aria-label="' + n + ' étoile' + (n > 1 ? 's' : '') + ' sur ' + sur + '">' + s + '</span>'; }

  /* ========================
   * 3. La progression : gardée sur le téléphone, relue avec méfiance
   * ======================== */
  var CLE = 'gg-voiture';
  var REGLAGES = { niveau: 'assiste', commande: 'incliner', sensibilite: 1, autoGaz: false, boite: 'auto', gaucher: false, vue: 'conducteur', calme: false, carte: true, fleches: true, qualite: 'auto', compteur: false, cles: false, essaiFait: false, cote: false };
  var CHOIX = { niveau: ['assiste', 'normal', 'realiste'], commande: ['incliner', 'doigt'], sensibilite: [0.7, 1, 1.35], boite: ['auto', 'manuelle'], vue: ['conducteur', 'capot', 'proche', 'large'], qualite: ['auto', 'eco', 'normale', 'haute'] };
  var LIEUX = [
    { id: 'port-nice', nom: 'Port de Nice', sous: 'les barques, les quais' }, { id: 'villefranche-darse', nom: 'La Darse', sous: 'Villefranche, au ras de l’eau' },
    { id: 'saint-jean-port', nom: 'Saint-Jean', sous: 'le port, puis le cap Ferrat' }, { id: 'quatre-chemins', nom: 'Quatre Chemins', sous: 'Grande Corniche, côté Nice' },
    { id: 'eze-village', nom: 'Èze village', sous: 'Moyenne Corniche' }, { id: 'col-eze', nom: 'Col d’Èze', sous: 'à 507\u00a0mètres d’altitude' },
    { id: 'eze-gare', nom: 'Èze, au bord de l’eau', sous: 'Basse Corniche' }, { id: 'turbie', nom: 'La Turbie', sous: 'le départ des épingles' },
    { id: 'mala', nom: 'Cap-d’Ail', sous: 'au-dessus de la plage Mala' }, { id: 'place-casino', nom: 'Monaco', sous: 'les jardins, puis les rampes' }
  ];
  var HEURES = [{ id: 'maintenant', t: 'Maintenant', ic: '⌚' }, { id: '7.5', t: 'Matin', ic: '🌅' }, { id: '14', t: 'Après-midi', ic: '☀️' }, { id: '17.8', t: 'Couchant', ic: '🌇' }, { id: '22', t: 'Nuit', ic: '🌙' }];
  var CIELS = [
    { id: 'beau', t: 'Grand beau', ic: '☀️', m: ciel('Grand beau', 0.12, 2000, 45000, vent(140, 2, 0), 0, 0.12) },
    { id: 'nuages', t: 'Nuages', ic: '⛅', m: ciel('Quelques nuages', 0.5, 1400, 35000, vent(180, 4, 1), 0, 0.25) },
    { id: 'pluie', t: 'Pluie', ic: '🌧️', m: ciel('Pluie', 0.9, 800, 8000, vent(100, 5, 2), 0.6, 0.5) },
    { id: 'orage', t: 'Orage', ic: '⛈️', m: { nom: 'Orage', nuages: 1, base: 700, visibilite: 6000, vent: vent(90, 7, 4), pluie: 0.9, houle: 0.7, type: 'orage' } },
    { id: 'vrai', t: 'Le vrai', ic: '📡', m: ciel('Le vrai temps', 0.3, 1600, 35000, vent(140, 3, 0), 0, 0.2) }
  ];
  var TRAFICS = [{ id: '0', t: 'Personne', ic: '🍃' }, { id: '0.2', t: 'Tranquille', ic: '🚗' }, { id: '0.45', t: 'Normal', ic: '🚙' }, { id: '0.8', t: 'Un samedi', ic: '🚌' }];
  var AUTOCOLLANTS = { volant: 'La clé d’or', services: 'Le colis ficelé', carte: 'La carte postale', sensations: 'Le damier', sangfroid: 'Le glaçon', voyage: 'La boussole' };

  function parId(l, id) { for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return l[0]; }
  function existe(l, id) { return l.some(function (x) { return x.id === id; }); }
  function laMission(id) { for (var i = 0; i < MISSIONS.length; i++) if (MISSIONS[i].id === id) return MISSIONS[i]; return null; }
  function nombre(v, a, b) { v = +v; return isFinite(v) ? Math.max(a, Math.min(b, v)) : 0; }
  function objet(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function troisEtoiles(e) { e = Array.isArray(e) ? e : []; return [e[0] ? 1 : 0, e[1] ? 1 : 0, e[2] ? 1 : 0]; }
  function laDate(d) { d = d || new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function numero(date) { var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date || ''); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : 0; }

  function assainit(p) {
    var o = { m: {}, reglages: {}, libre: {}, garage: {}, cartes: [], km: 0, vus: { v: 0, l: [], km: 0 }, jour: { date: '', e: [0, 0, 0], s: 0, serie: 0, dernier: '' }, reprises: {}, tour: null }, k, x, r, l, c;
    p = objet(p);
    MISSIONS.forEach(function (m) {
      x = objet(p.m)[m.id];
      if (!x || typeof x !== 'object') return;
      o.m[m.id] = { e: troisEtoiles(x.e), s: Math.round(nombre(x.s, 0, 99999)), t: Math.round(nombre(x.t, 0, 36000) * 10) / 10, r: x.r ? 1 : 0, n: Math.round(nombre(x.n, 0, 99999)), f: Math.round(nombre(x.f, 0, 99)) };
    });
    r = objet(p.reglages);
    for (k in REGLAGES) {
      if (CHOIX[k]) o.reglages[k] = CHOIX[k].indexOf(r[k]) !== -1 ? r[k] : REGLAGES[k];
      else o.reglages[k] = typeof r[k] === 'boolean' ? r[k] : REGLAGES[k];
    }
    l = objet(p.libre);
    o.libre = { voiture: VOITURES[l.voiture] ? l.voiture : 'pitchoun', lieu: existe(LIEUX, l.lieu) ? l.lieu : 'eze-village', heure: existe(HEURES, l.heure) ? l.heure : '17.8', ciel: existe(CIELS, l.ciel) ? l.ciel : 'beau', trafic: existe(TRAFICS, l.trafic) ? l.trafic : '0.2' };
    ORDRE.forEach(function (id) {
      x = objet(objet(p.garage)[id]);
      o.garage[id] = { teinte: Math.floor(nombre(x.teinte, 0, VOITURES[id].teintes.length - 1)), collant: AUTOCOLLANTS[x.collant] ? x.collant : '' };
    });
    c = Array.isArray(p.cartes) ? p.cartes : [];
    BELVEDERES.forEach(function (b) { if (c.indexOf(b[0]) !== -1) o.cartes.push(b[0]); });
    o.km = Math.round(nombre(p.km, 0, 1e6) * 100) / 100;
    x = objet(p.vus);
    if (Array.isArray(x.l)) o.vus = { v: nombre(x.v, 0, 1e6), l: x.l.filter(function (t) { return typeof t === 'number' && t >= 0 && t < 5000 && t === Math.floor(t); }).slice(0, 3000), km: Math.round(nombre(x.km, 0, 200) * 100) / 100 };
    x = objet(p.jour);
    if (numero(x.date)) o.jour = { date: x.date, e: troisEtoiles(x.e), s: Math.round(nombre(x.s, 0, 99999)), serie: Math.round(nombre(x.serie, 0, 9999)), dernier: numero(x.dernier) ? x.dernier : '' };
    r = objet(p.reprises);
    if (p.reprise && typeof p.reprise === 'object' && !r[p.reprise.mission]) r[p.reprise.mission] = p.reprise;        // les premières versions n’en gardaient qu’une
    MISSIONS.forEach(function (m) {
      x = r[m.id];
      if (!x || typeof x !== 'object' || Array.isArray(x)) return;
      try { x = JSON.parse(JSON.stringify(x)); if (JSON.stringify(x).length > 6000) return; } catch (e) { return; }
      x.mission = m.id;
      if (!VOITURES[x.voiture]) delete x.voiture;
      o.reprises[m.id] = x;
    });
    x = objet(p.tour);
    if (laMission(x.m) && Array.isArray(x.n) && x.n.length > 1 && x.n.length < 7) {
      o.tour = { m: x.m, n: x.n.map(function (n) { return String(n == null ? '' : n).slice(0, 16) || 'Quelqu’un'; }), r: x.n.map(function (n, i) { var y = Array.isArray(x.r) ? x.r[i] : null; return y && typeof y === 'object' ? { e: troisEtoiles(y.e), s: Math.round(nombre(y.s, 0, 99999)), t: nombre(y.t, 0, 36000), ok: !!y.ok } : null; }) };
    }
    return o;
  }
  /* SEANCE : le téléphone refuse d’écrire ; la progression vit alors en mémoire, et le menu le dit */
  var SEANCE = '';
  function lisProgres() {
    var p = null;
    try { p = JSON.parse(SEANCE || root.localStorage.getItem(CLE)); } catch (e) {}
    return assainit(p);
  }
  function ecrisProgres(p) {
    var t = JSON.stringify(p);
    try { root.localStorage.setItem(CLE, t); SEANCE = ''; } catch (e) { SEANCE = t; }
  }

  function etoilesDe(p, id) { var x = p.m[id]; return x ? x.e[0] + x.e[1] + x.e[2] : 0; }
  function totalEtoiles(p) { return MISSIONS.reduce(function (s, m) { return s + etoilesDe(p, m.id); }, 0); }
  function chapitrePlein(p, id) { return MISSIONS.every(function (m) { return m.chapitre !== id || etoilesDe(p, m.id) === 3; }); }
  /* un chapitre s’ouvre au nombre d’étoiles, ou quand toutes les missions d’avant sont réussies : personne ne reste bloqué */
  function chapitresOuverts(p) {
    var o = {}, t = totalEtoiles(p), fini = true;
    CHAPITRES.forEach(function (c) {
      o[c.id] = p.reglages.cles || t >= c.seuil || fini;
      fini = fini && o[c.id] && MISSIONS.every(function (m) { return m.chapitre !== c.id || (p.m[m.id] && p.m[m.id].e[0]); });
    });
    return o;
  }
  function voitureOuverte(p, id) { return p.reglages.cles || totalEtoiles(p) >= VOITURES[id].seuil; }
  /* deux teintes d’origine, puis une de plus par chapitre terminé à trois étoiles partout */
  function teintesOuvertes(p) { return p.reglages.cles ? 5 : Math.min(5, 2 + CHAPITRES.filter(function (c) { return chapitrePlein(p, c.id); }).length); }
  function teinteDe(p, id) { return VOITURES[id].teintes[Math.min(p.garage[id].teinte, teintesOuvertes(p) - 1)][0]; }
  /* l’autocollant d’un chapitre : à qui a toutes ses étoiles */
  function collantGagne(p, c) { return p.reglages.cles || chapitrePlein(p, c); }
  function collantDe(p, id) { var c = p.garage[id].collant; return c && collantGagne(p, c) ? c : ''; }
  /* la suite : la première pas encore réussie, sinon la première à qui il manque une étoile */
  function suggestion(p, sauf) {
    var o = chapitresOuverts(p), l = MISSIONS.filter(function (m) { return o[m.chapitre]; }), i = -1;
    l.forEach(function (m, k) { if (m.id === sauf) i = k; });
    var apres = l.slice(i + 1).concat(l.slice(0, i + 1)), a = apres.filter(function (m) { return !(p.m[m.id] && p.m[m.id].e[0]) && m.id !== sauf; });
    if (a.length) return a[0];
    a = apres.filter(function (m) { return etoilesDe(p, m.id) < 3 && m.id !== sauf; });
    return a[0] || apres[0];
  }

  /* un résultat tel que l’envoie l’écran 3D, ramené à ce que l’on sait lire */
  function resultat(a) {
    if (!a || typeof a !== 'object') return null;
    var m = a.jour ? null : laMission(a.mission), i, d;
    if (!m && !a.jour && !a.libre) return null;
    if (['gagne', 'perdu', 'quitte'].indexOf(a.issue) === -1) return null;
    var r = { mission: m ? m.id : null, jour: a.jour && numero(a.jour) ? String(a.jour) : '', libre: !!a.libre && !m && !a.jour, issue: a.issue, etoiles: [false, false, false], score: Math.round(nombre(a.score, 0, 99999)), temps: Math.round(nombre(a.temps, 0, 36000) * 10) / 10,
      realiste: !!a.realiste, km: nombre(a.km, 0, 500), details: [], cause: typeof a.cause === 'string' ? a.cause.slice(0, 240) : typeof a.raison === 'string' ? a.raison.slice(0, 240) : '', cartes: [], vus: null };
    if (a.jour && !r.jour) return null;
    if (!r.libre) for (i = 0; i < 3; i++) r.etoiles[i] = a.issue === 'gagne' && !!(Array.isArray(a.etoiles) && a.etoiles[i]);
    if (a.issue === 'gagne' && !r.libre) r.etoiles[0] = true;
    (Array.isArray(a.details) ? a.details : []).slice(0, 9).forEach(function (x) { d = objet(x); r.details.push({ txt: String(d.txt == null ? '' : d.txt).slice(0, 90), valeur: String(d.valeur == null ? '' : d.valeur).slice(0, 60), ok: d.ok === null || d.ok === undefined ? null : !!d.ok }); });
    if (Array.isArray(a.cartes)) BELVEDERES.forEach(function (b) { if (a.cartes.indexOf(b[0]) !== -1) r.cartes.push(b[0]); });
    if (a.vus && Array.isArray(a.vus.l)) r.vus = assainit({ vus: a.vus }).vus;
    return r;
  }
  function fusionne(p, r) {
    var n = 0, record = false, i, x, neuves = 0;
    p.km = Math.round((p.km + r.km) * 100) / 100;
    r.cartes.forEach(function (c) { if (p.cartes.indexOf(c) === -1) { p.cartes.push(c); neuves++; } });
    if (r.vus && (r.vus.v !== p.vus.v || r.vus.l.length >= p.vus.l.length)) p.vus = r.vus;
    if (r.mission) {
      x = p.m[r.mission] || (p.m[r.mission] = { e: [0, 0, 0], s: 0, t: 0, r: 0, n: 0, f: 0 });
      if (r.issue !== 'quitte') x.n++;
      if (r.issue === 'perdu') x.f++;
      for (i = 0; i < 3; i++) if (r.etoiles[i] && !x.e[i]) { x.e[i] = 1; n++; }
      if (r.issue === 'gagne') {
        x.f = 0;
        if (r.score > x.s) { record = x.s > 0; x.s = r.score; }
        if (r.temps && (!x.t || r.temps < x.t)) x.t = r.temps;
        if (r.realiste) x.r = 1;
        delete p.reprises[r.mission];
      }
    } else if (r.jour && !(p.jour.date === laDate() && numero(r.jour) < numero(p.jour.date))) {  /* le défi d’hier, fini après celui d’aujourd’hui, n’efface rien */
      x = p.jour;
      if (x.date !== r.jour) { x.date = r.jour; x.e = [0, 0, 0]; x.s = 0; }
      for (i = 0; i < 3; i++) if (r.etoiles[i] && !x.e[i]) { x.e[i] = 1; n++; }
      if (r.issue === 'gagne') {
        if (x.dernier !== r.jour) { x.serie = numero(r.jour) - numero(x.dernier) === 1 ? x.serie + 1 : 1; x.dernier = r.jour; }
        if (r.score > x.s) { record = x.s > 0; x.s = r.score; }
      }
    }
    return { p: p, gagnees: n, record: record, cartes: neuves, plein: !!(n && r.mission && chapitrePlein(p, laMission(r.mission).chapitre)) };
  }
  function serieDuJour(p) { var j = p.jour, e = numero(laDate()) - numero(j.dernier); return j.dernier && e <= 1 && e >= 0 ? j.serie : 0; }

  var mod = {
    id: 'voiture', nom: 'Corniche', icone: '🚗', min: 1, max: 1, hotseat: true, hotseatMax: 1, hidden: false, netOnly: false, noBadges: true,
    desc: 'Simulateur de conduite sur les vraies routes de Nice à Monaco\u00a0: vingt-six missions, cinq voitures, et toutes les corniches en balade.',
    regles:
      '<div class="co-notice"><p>On joue à l’arrêt, à la maison ou côté passager. <strong>Jamais en conduisant une vraie voiture.</strong></p>' +
      '<h4>Conduire en une minute</h4><p>Le téléphone est votre <strong>volant</strong>\u00a0: inclinez-le, la voiture tourne. Pouce droit\u00a0: l’<strong>accélérateur</strong>, plus haut, plus fort. ' +
      'Pouce gauche\u00a0: le <strong>frein</strong>. Un doigt qui glisse sur l’image fait regarder autour de soi.</p>' +
      '<p>Pour <strong>reculer</strong>\u00a0: arrêtez-vous, lâchez le frein, puis appuyez de nouveau dessus et gardez-le. Un coup d’accélérateur, et elle repart en avant.</p>' +
      '<p>Vous préférez l’écran\u00a0? Réglages, «\u00a0Au doigt\u00a0»\u00a0: un volant naît sous votre pouce. Pour les plus jeunes\u00a0: «\u00a0Je ne fais que tourner\u00a0», la voiture s’occupe des pédales.</p>' +
      '<h4>Bien passer un virage</h4><p>Freinez avant, tournez ensuite, accélérez en sortant. Dans une épingle, levez le pied très tôt\u00a0: elle se referme toujours plus qu’on ne croit.</p>' +
      '<h4>Sur la vraie route, on respecte les limites</h4><p>Aucune étoile ne récompense la vitesse sur une route ouverte\u00a0: celle du temps se perd sous 85\u00a0% de trajet dans les limites. Les chronomètres ont lieu route fermée, sans personne en face.</p>' +
      '<h4>Les étoiles</h4><p>Chaque mission annonce trois objectifs, et une étoile pour chacun. Elles s’additionnent d’un essai à l’autre, ouvrent les chapitres et les voitures. Toutes celles d’un chapitre offrent une teinte et un autocollant. ' +
      'Un défi du jour, le même pour toute la famille, attend chaque matin.</p>' +
      '<h4>À plusieurs</h4><p>«\u00a0Chacun son tour\u00a0»\u00a0: deux à six conducteurs, la même mission, on se passe le téléphone, et le tableau départage tout le monde.</p></div>',
    create: function (noms) {
      return { type: 'voiture', players: (noms || ['Conducteur']).slice(0, 1).map(function (n) { return { name: n }; }), phase: 'menu', n: 0, dernier: null, finished: false };
    },
    turnOf: function () { return 0; },
    over: function () { return false; },        // le menu ne finit jamais : on en sort par la maison
    aReprendre: function () { return false; },  // tout est déjà dans la progression du téléphone
    bilan: function (state) {
      var d = state && state.dernier;
      return d && d.issue !== 'quitte' && (d.mission || d.jour) ? { id: d.id, issue: d.issue } : null;
    },
    scoreOf: function () { return totalEtoiles(lisProgres()); },
    gagnants: function (state) {
      var d = state && state.dernier;
      return !d || d.issue === 'quitte' ? undefined : d.issue === 'gagne' ? [0] : null;
    },
    summary: function (state) {
      return '<div class="final-line"><span>' + GG.esc((state.players && state.players[0] || {}).name || 'Conducteur') + '</span><strong>' + totalEtoiles(lisProgres()) + ' étoiles sur ' + MISSIONS.length * 3 + '</strong></div>';
    },
    redact: function (state) { return GG.clone(state); },
    apply: function (state, player, action) {
      if (!action || typeof action !== 'object') return { ok: false, error: 'Action inconnue.' };
      if (action.type === 'vu') { state.dernier = null; return { ok: true }; }
      if (action.type !== 'fin') return { ok: false, error: 'Action inconnue.' };
      var r = resultat(action), f;
      if (!r) return { ok: false, error: 'Résultat de conduite illisible.' };
      f = fusionne(lisProgres(), r);
      ecrisProgres(f.p);
      state.n = (state.n | 0) + 1;
      r.id = Date.now().toString(36) + '-' + state.n;
      r.gagnees = f.gagnees; r.record = f.record; r.neuves = f.cartes; r.vus = null;
      state.dernier = r;
      return { ok: true };
    }
  };
  mod.MISSIONS = MISSIONS; mod.VOITURES = VOITURES; mod.CHAPITRES = CHAPITRES; mod.LIEUX = LIEUX; mod.CIELS = CIELS; mod.BELVEDERES = BELVEDERES; mod.DESSINS = DESSINS;
  mod._chapitresOuverts = chapitresOuverts; mod._suggestion = suggestion; mod._resultat = resultat; mod._fusionne = fusionne; mod._assainit = assainit; mod._teintesOuvertes = teintesOuvertes; mod._voitureOuverte = voitureOuverte;
  mod._vide = function () { return assainit(null); };

  /* ========================
   * 4. Le menu
   * ======================== */
  var ASTUCES = [
    'Freinez avant le virage, tournez dedans, accélérez dehors.',
    'Regardez la sortie du virage\u00a0: les mains suivent les yeux.',
    'En descente, un rapport plus bas retient la voiture mieux que la pédale.',
    'Une épingle se prend large, presque au pas, et se referme toujours un peu plus.',
    'Sur la vraie route, on respecte les limites. Les chronos, c’est route fermée.',
    'Un cycliste se double à un mètre en ville, à un mètre et demi ailleurs. Ou avec un peu de patience.',
    'Le tunnel du cap Estel fait 617\u00a0mètres\u00a0: pensez aux feux.',
    'La Grande Corniche culmine à 530\u00a0mètres. La mer est tout en bas.',
    'Bouton Vue\u00a0: dans l’habitacle, les aiguilles sont de vraies aiguilles.',
    'Sous la pluie, tout prend plus de place\u00a0: le freinage d’abord.',
    'Le trophée d’Auguste veille sur La Turbie depuis plus de deux mille ans.'
  ];
  var GRADES = [[0, 'Permis tout neuf'], [4, 'Conducteur du dimanche'], [10, 'Habitué des lacets'], [20, 'Chauffeur de confiance'], [32, 'Fin conducteur'], [48, 'Maître des corniches'], [64, 'Légende de la Riviera'], [78, 'La route, c’est vous']];

  var V = { vue: 'accueil', onglet: 'missions', chapitre: '', mission: null, cible: null, auto: '', erreur: '', y: 0, bilan: '', repart: false, libere: false, racine: null, el: null, ctx: null, prog: null, defi: null };
  var D = { etat: null, poids: null, cle: '', demande: 0, loin: {}, occupe: false, part: 0, txt: '', recu: 0, total: 0, stop: null, tout: false, toutPart: 0, toutStop: null, prets: {}, lance: false, accord: null };
  var esc = function (s) { return GG.esc(s); };

  function son(n, o) { try { GG.sfx.play(n, o); } catch (e) {} }
  function vibre(n) { try { GG.haptic(n); } catch (e) {} }
  function mo(o) { return GG.sim.charge && GG.sim.charge.mo ? GG.sim.charge.mo(o) : Math.max(1, Math.round(o / 1e6)) + '\u00a0Mo'; }
  function pluriel(n, mot) { return n + '\u00a0' + mot + (n > 1 ? 's' : ''); }
  function heureTxt(h) { var m = Math.round((h % 1) * 60); return Math.floor(h) + '\u00a0h' + (m ? '\u00a0' + (m < 10 ? '0' : '') + m : ''); }
  function duree(s) { s = Math.round(s); var m = Math.floor(s / 60); return m ? m + '\u00a0min\u00a0' + (s % 60 < 10 ? '0' : '') + s % 60 : s + '\u00a0s'; }
  function points(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f'); }
  function virgule(x, n) { return x.toFixed(n).replace('.', ','); }
  function cielIc(m, h) { return m.pluie > 0.7 ? '⛈️' : m.pluie > 0.05 ? '🌧️' : m.visibilite < 10000 ? '🌫️' : h >= 20.8 || h < 5.6 ? '🌙' : m.nuages > 0.6 ? '☁️' : m.nuages > 0.32 ? '⛅' : h >= 17.4 ? '🌇' : '☀️'; }
  function auto(id, cls) { return silhouette(id, V.prog ? teinteDe(V.prog, id) : '', cls, V.prog && collantDe(V.prog, id)); }
  function maScene(id, h, m, plus) { return scene(id, V.prog ? teinteDe(V.prog, id) : '', h, m, plus, V.prog && collantDe(V.prog, id)); }
  function voitureDe(m) { return m.auChoix ? (V.auto && voitureOuverte(V.prog, V.auto) ? V.auto : voitureOuverte(V.prog, m.voiture) ? m.voiture : 'pitchoun') : m.voiture; }

  /* ---------- morceaux ---------- */
  function bandeau() {
    var p = V.prog, t = totalEtoiles(p), g = GRADES[0][1];
    GRADES.forEach(function (x) { if (t >= x[0]) g = x[1]; });
    return '<header class="co-hero">' + maScene('farandole', 18.4, { nuages: 0.4, visibilite: 3e4, pluie: 0 }) +
      '<div class="co-hero-tx"><h2>Corniche</h2><p>Les vraies routes, de Nice à Monaco</p></div>' +
      '<div class="co-hero-et" aria-label="' + t + ' étoiles sur ' + MISSIONS.length * 3 + '"><b>★ ' + t + '</b><small>\u00a0/\u00a0' + MISSIONS.length * 3 + '</small></div><div class="co-grade">' + g + '</div></header>';
  }
  function onglets() {
    return '<div class="co-onglets" role="tablist">' + [['missions', 'Missions'], ['libre', 'Balade'], ['garage', 'Garage'], ['reglages', 'Réglages']].map(function (o) {
      return '<button type="button" role="tab" aria-selected="' + (V.onglet === o[0]) + '" class="' + (V.onglet === o[0] ? 'on' : '') + '" data-a="onglet" data-v="' + o[0] + '">' + o[1] + '</button>';
    }).join('') + '</div>';
  }
  function segments(cle, choix, valeur, titre) {
    return '<div class="co-seg" role="radiogroup"' + (titre ? ' aria-label="' + titre + '"' : '') + '>' + choix.map(function (c) {
      return '<button type="button" role="radio" aria-checked="' + (c[0] === valeur) + '" class="' + (c[0] === valeur ? 'on' : '') + '" data-a="regle" data-c="' + cle + '" data-v="' + c[0] + '">' + c[1] + '</button>';
    }).join('') + '</div>';
  }
  function bascule(cle, titre, texte, v) {
    return '<button type="button" class="co-ligne co-bascule" role="switch" aria-checked="' + !!v + '" data-a="bascule" data-c="' + cle + '"><span><b>' + titre + '</b><small>' + texte + '</small></span><i></i></button>';
  }
  function objectifs(l, e) {
    return '<ul class="co-obj">' + l.map(function (o, i) {
      var ok = e && e[i];
      return '<li class="' + (ok ? 'ok' : '') + '"><i>★</i><span>' + o.txt + '</span>' + (ok ? '<small>gagnée</small>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  /* ---------- l’accueil : le défi du jour, la carte, les chapitres ---------- */
  function carteDefi() {
    var d = V.defi, p = V.prog, j, s;
    if (!d) return '';
    j = p.jour.date === d.date ? p.jour : null; s = serieDuJour(p);
    return '<button type="button" class="co-defi' + (j && j.e[0] ? ' fait' : '') + '" data-a="defi"><span class="co-defi-ic">' + +d.date.slice(8) + '</span><span class="co-m-tx"><small>Défi du jour' + (s > 1 ? ' · ' + s + ' jours de suite' : '') + '</small><b>' + d.nom + '</b><small>' + cielIc(d.meteo, d.heure) + ' ' + d.lieu + ' · ' + VOITURES[d.voiture].nom + '</small></span>' +
      (j ? eto(j.e[0] + j.e[1] + j.e[2], 3) : '<span class="co-fleche"></span>') + '</button>';
  }
  function vueMissions() {
    var p = V.prog, o = chapitresOuverts(p), prochaine = suggestion(p), ch, h = bandeau();
    if (!V.chapitre || !o[V.chapitre]) V.chapitre = prochaine.chapitre;
    ch = parId(CHAPITRES, V.chapitre);
    h += '<div class="co-boite-defi">' + carteDefi() + '</div>';
    h += '<div class="co-carte" role="group" aria-label="Carte des missions">' + carteSvg('<g class="co-trajets">' + trajetsDuChapitre(ch.id, prochaine) + '</g>') + '<div class="co-pins">' +
      VILLES.map(function (v) { return '<span class="co-ville' + (v[3] ? '' : ' menue') + '" data-x="' + cx(v[1]) + '" data-y="' + cy(v[2]) + '">' + v[0] + '</span>'; }).join('') +
      MISSIONS.map(function (m) {
        var ici = m.chapitre === ch.id, n = etoilesDe(p, m.id), c = REPERES[m.id];
        return '<button type="button" class="co-pin' + (ici ? ' ici' : '') + (o[m.chapitre] ? '' : ' clos') + (n === 3 ? ' plein' : '') + (m === prochaine ? ' suite' : '') + '"' + (ici ? '' : ' tabindex="-1"') +
          ' data-a="fiche" data-v="' + m.id + '" data-x="' + cx(c[0]) + '" data-y="' + cy(c[1]) + '" aria-label="Mission ' + m.n + '\u00a0: ' + esc(m.nom) + '"><b>' + m.n + '</b>' + (ici ? eto(n, 3) : '') + '</button>';
      }).join('') + '</div></div>';
    h += '<div class="co-chaps">' + CHAPITRES.map(function (c) {
      var ms = MISSIONS.filter(function (m) { return m.chapitre === c.id; }), n = ms.reduce(function (s, m) { return s + etoilesDe(p, m.id); }, 0);
      return '<button type="button" class="' + (c.id === ch.id ? 'on' : '') + (o[c.id] ? '' : ' clos') + '" data-a="chapitre" data-v="' + c.id + '"><span>' + (o[c.id] ? c.ic : '🔒') + '</span><b>' + c.nom + '</b><small>' + (o[c.id] ? n + '/' + ms.length * 3 + ' ★' : 'à ' + c.seuil + ' ★') + '</small></button>';
    }).join('') + '</div>';
    return h + '<p class="co-chap-tx">' + ch.txt + '</p>' + listeDuChapitre(ch.id, prochaine);
  }
  function trajetsDuChapitre(id, prochaine) {
    return MISSIONS.filter(function (m) { return m.chapitre === id && TRAJETS[m.id]; }).map(function (m) {
      var d = lisse(TRAJETS[m.id]);
      return '<path d="' + d + '" class="o"/><path d="' + d + '"' + (m === prochaine ? ' class="suite"' : '') + '/>';
    }).join('');
  }
  function listeDuChapitre(id, prochaine) {
    var p = V.prog;
    return '<div class="co-liste">' + MISSIONS.filter(function (m) { return m.chapitre === id; }).map(function (m) {
      var x = p.m[m.id];
      return '<button type="button" class="co-mission' + (m === prochaine ? ' suite' : '') + '" data-a="fiche" data-v="' + m.id + '"><span class="co-vignette">' + maScene(voitureDe(m), m.heure, m.meteo) + '<em>' + m.n + '</em></span>' +
        '<span class="co-m-tx"><b>' + m.nom + '</b><small>' + m.lieu + '</small><small>' + VOITURES[voitureDe(m)].nom + ' · ≈ ' + m.duree + '\u00a0min</small></span>' +
        '<span class="co-m-et">' + eto(etoilesDe(p, m.id), 3) + (x && x.r ? '<span class="co-insigne">Réaliste</span>' : m === prochaine ? '<span class="co-suite">À suivre</span>' : '') + '</span></button>';
    }).join('') + '</div>';
  }
  /* le cadrage suit le chapitre ; les repères qui se marchent dessus s’écartent */
  function cadreCarte(anime) {
    var c = V.racine && V.racine.querySelector('.co-carte'), W, H, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, k, ox, oy, pris = [], noms, cache, i, j, n, dx, dy, px, py;
    if (!c) return;
    W = c.clientWidth; H = c.clientHeight;
    if (!W) return;
    MISSIONS.forEach(function (m) {
      if (m.chapitre !== V.chapitre) return;
      var r = REPERES[m.id], x = cx(r[0]), y = cy(r[1]);
      pris.push({ id: m.id, x: x, y: y });
      (TRAJETS[m.id] ? pointsDe(TRAJETS[m.id]) : [[x - 60, y], [x + 60, y]]).forEach(function (q) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
    });
    k = Math.min((W - 46) / Math.max(300, x1 - x0), (H - 84) / Math.max(170, y1 - y0));
    k = Math.max(Math.min(k, 1.1), W / CW, H / CH);
    ox = Math.max(0, Math.min(CW - W / k, (x0 + x1) / 2 - W / k / 2)); oy = Math.max(0, Math.min(CH - H / k, (y0 + y1) / 2 - H / k / 2 + 10 / k));
    c.classList.toggle('fixe', !anime);
    c.style.setProperty('--u', (1 / k).toFixed(3));
    c.firstChild.style.transform = 'translate(' + (-ox * k).toFixed(1) + 'px,' + (-oy * k).toFixed(1) + 'px) scale(' + k.toFixed(4) + ')';
    pris.forEach(function (q) { q.x = (q.x - ox) * k; q.y = (q.y - oy) * k; });
    // un repère et ses étoiles tiennent dans 52 × 66 : deux voisins s’écartent, au plus court
    for (n = 0; n < 90; n++) {
      for (i = 0; i < pris.length; i++) for (j = i + 1; j < pris.length; j++) {
        dx = pris[j].x - pris[i].x || 0.1; dy = pris[j].y - pris[i].y || 0.1; px = 52 - Math.abs(dx); py = 66 - Math.abs(dy);
        if (px <= 0 || py <= 0) continue;
        if (px < py) { px *= dx < 0 ? -0.5 : 0.5; pris[i].x -= px; pris[j].x += px; } else { py *= dy < 0 ? -0.5 : 0.5; pris[i].y -= py; pris[j].y += py; }
      }
      pris.forEach(function (q) { q.x = Math.max(30, Math.min(W - 30, q.x)); q.y = Math.max(30, Math.min(H - 42, q.y)); });
    }
    noms = [];
    [].forEach.call(c.querySelectorAll('[data-x]'), function (e) {
      var x = (+e.getAttribute('data-x') - ox) * k, y = (+e.getAttribute('data-y') - oy) * k, id = e.getAttribute('data-v'), l;
      pris.forEach(function (q) { if (q.id === id) { x = q.x; y = q.y; } });
      e.style.transform = 'translate(' + (x - (id ? 0 : e.offsetWidth / 2)).toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      if (id) return;
      l = e.offsetWidth / 2; // un nom qui passerait sous un repère, sur un autre nom ou hors du cadre s’efface
      cache = x < l + 4 || x > W - l - 4 || y < 12 || y > H - 12 || pris.some(function (q) { return Math.abs(q.x - x) < l + 28 && y > q.y - 36 && y < q.y + 48; }) || noms.some(function (q) { return Math.abs(q[0] - x) < l + q[2] + 4 && Math.abs(q[1] - y) < 19; });
      e.style.visibility = cache ? 'hidden' : '';
      if (!cache) noms.push([x, y, l]);
    });
  }

  /* ---------- la fiche d’une mission ---------- */
  function miniCarte(d, repere, id) {
    var pts = d ? pointsDe(d) : [[cx(repere[0]) - 30, cy(repere[1])], [cx(repere[0]) + 30, cy(repere[1])]], x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, l, h, ox, oy, u, a, b, s = '', noms, lib;
    pts.forEach(function (q) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
    l = Math.max(210, (x1 - x0) * 1.24, (y1 - y0) * 1.3 * 1.9); h = l / 1.9; l = Math.min(l, CW); h = Math.min(h, CH); u = l / 340;
    ox = Math.max(0, Math.min(CW - l, (x0 + x1) / 2 - l / 2)); oy = Math.max(0, Math.min(CH - h, (y0 + y1) / 2 - h / 2)); a = pts[0]; b = pts[pts.length - 1];
    if (d) {
      lib = lisse(d);
      s = '<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="' + lib + '" stroke="#14202a" stroke-width="' + 7.5 * u + '"/><path d="' + lib + '" stroke="#ff8a3d" stroke-width="' + 4.6 * u + '"/>' +
        '<path class="co-route" d="' + lib + '" stroke="#fff" stroke-width="' + 1.7 * u + '" stroke-dasharray="' + 5 * u + ' ' + 12 * u + '" style="--pas:' + (-17 * u) + '"/></g>' +
        '<circle cx="' + b[0] + '" cy="' + b[1] + '" r="' + 7.5 * u + '" fill="#ff5a3c" stroke="#fff" stroke-width="' + 2.4 * u + '"/><circle cx="' + b[0] + '" cy="' + b[1] + '" r="' + 2.4 * u + '" fill="#fff"/>';
    }
    s += '<circle cx="' + (d ? a[0] : cx(repere[0])) + '" cy="' + (d ? a[1] : cy(repere[1])) + '" r="' + 6 * u + '" fill="#fff" stroke="#14202a" stroke-width="' + 2.2 * u + '"/>';
    noms = VILLES.filter(function (v) { var x = cx(v[1]), y = cy(v[2]); return x > ox + l * 0.1 && x < ox + l * 0.9 && y > oy + h * 0.1 && y < oy + h * 0.95 && pts.every(function (q) { return Math.abs(q[0] - x) > 30 * u || q[1] - y > 5 * u || q[1] - y < -17 * u; }); })
      .map(function (v) { return '<text x="' + cx(v[1]) + '" y="' + cy(v[2]) + '" font-size="' + 14 * u + '" class="co-nom" style="stroke-width:' + 3 * u + '">' + v[0] + '</text>'; }).join('');
    return '<div class="co-minicarte">' + carteSvg(s + noms, [ox, oy, l, h].map(Math.round), 'coMer2', u).replace('co-carte-svg', 'co-mini-svg') + (PROFILS[id] ? profil(PROFILS[id]) : '') + '</div>';
  }
  /* le profil de la route, comme sur un carnet : 40 hauteurs, du départ à l’arrivée */
  function profil(p) {
    var y = p[1], lo = Math.min.apply(null, y), hi = Math.max.apply(null, y), e = Math.max(40, hi - lo), n = y.length - 1, d = '', i;
    for (i = 0; i <= n; i++) d += (i ? 'L' : 'M') + (i / n * 340).toFixed(1) + ' ' + (44 - (y[i] - lo) / e * 34).toFixed(1);
    return '<div class="co-profil"><svg viewBox="0 0 340 48" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + 'L340 48L0 48z" fill="#ff8a3d" opacity=".26"/><path d="' + d + '" fill="none" stroke="#ffb27a" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>' +
      '<p><b>' + virgule(p[0], 1) + '\u00a0km</b><span>de ' + y[0] + ' à ' + y[n] + '\u00a0m</span><span>point haut\u00a0: ' + hi + '\u00a0m</span></p></div>';
  }
  function conduite(m) {
    var r = V.prog.reglages, n = niveauDe(m), force = m && n !== r.niveau;
    return '<div class="co-aide">' + segments('niveau', [['assiste', 'Assisté'], ['normal', 'Normal'], ['realiste', 'Réaliste']], n, 'Niveau d’aide') + '<p>' +
      (force ? 'Cette mission se joue au moins en «\u00a0Normal\u00a0»\u00a0: les aides empêcheraient la voiture de glisser.' :
        n === 'realiste' ? 'Rien que vous, la route et l’adhérence. Réussir ainsi donne l’insigne «\u00a0Réaliste\u00a0».' : n === 'normal' ? 'La voiture se défend, mais c’est vous qui dosez les virages et les freins.' : 'La voiture vous aide à tenir votre voie et ralentit avant les virages. Idéal pour commencer.') + '</p>' +
      (m && m.niveauMin ? '' : bascule('autoGaz', 'Je ne fais que tourner', 'La voiture s’occupe des pédales. Parfait pour les plus jeunes.', r.autoGaz)) + '</div>';
  }
  function niveauDe(m) { var n = V.prog.reglages.niveau; return m && m.niveauMin === 'normal' && n === 'assiste' ? 'normal' : n; }
  function etatReseau(cle) {
    var p = D.prets[cle], loin = D.loin[cle];                    // loin : ce qui manque encore pour aller au bout d’un long trajet
    return '<p class="co-reseau' + (p === 0 ? ' ok' : '') + '">' + (p === undefined ? '' : p > 0 ? mo(p) + ' à télécharger, une seule fois' :
      loin ? 'Prête à partir. La suite (' + mo(loin) + ') arrive en roulant.' : cle.indexOf('libre') === 0 ? 'Ce départ est prêt, même sans réseau' : 'Prête à rouler sans réseau') + '</p>';
  }
  function demarrage(txt, cle, plus, v) {
    return '<div class="co-bas">' + (V.erreur ? '<p class="error co-erreur" role="alert">' + esc(V.erreur) + '</p>' : '') + etatReseau(cle) +
      '<div class="co-bas-b">' + (plus || '') + '<button type="button" class="btn big jeu co-go" data-a="demarrer" data-v="' + (v || '') + '">' + txt + '</button></div></div>';
  }
  function puces(m, id) {
    return '<div class="co-puces"><span>📍 ' + m.lieu + '</span><span>' + cielIc(m.meteo, m.heure) + ' ' + m.meteo.nom + ', ' + heureTxt(m.heure) + '</span><span>🚗 ' + VOITURES[id].nom + '</span><span>⏱️ ≈ ' + m.duree + '\u00a0min</span>' + (m.ferme ? '<span class="vif">🚧 Route fermée pour vous</span>' : '') + '</div>';
  }
  function vueFiche() {
    var m = V.mission, x = V.prog.m[m.id], jour = m.quotidien, j = jour && V.prog.jour.date === m.date ? V.prog.jour : null, id = voitureDe(m), aRep = !jour && !!V.prog.reprises[m.id], plus = '';
    if (!jour) plus = '<button type="button" class="btn big co-tour-b" data-a="tour-ouvrir" aria-label="Chacun son tour">👥</button>';
    return '<button type="button" class="co-retour" data-a="retour">Carte</button>' +
      '<div class="co-fiche"><div><div class="co-tete">' + maScene(id, m.heure, m.meteo) + '<div class="co-tete-tx"><small>' + (jour ? 'Défi du jour' : parId(CHAPITRES, m.chapitre).nom + ' · mission ' + m.n) + '</small><h2>' + m.nom + '</h2></div></div>' + puces(m, id) +
      '</div><div><p class="co-brief">' + m.brief + '</p>' +
      (x && x.f >= 2 && V.prog.reglages.niveau !== 'assiste' && !m.niveauMin ? '<div class="co-conseil"><p>Voulez-vous rouler en assisté\u00a0? La voiture vous aidera à tenir la route.</p><button type="button" class="btn" data-a="regle" data-c="niveau" data-v="assiste">Oui, volontiers</button></div>' : '') +
      '<h3>Vos trois étoiles</h3>' + objectifs(m.objectifs, jour ? j && j.e : x && x.e) + '</div></div>' + miniCarte(jour ? COINTRACES[m.coin] : TRAJETS[m.id], jour && m.carte ? [m.carte.x, m.carte.z] : REPERES[m.id] || [10713, -3881], m.id) +
      (m.ferme || m.zone ? '' : '<p class="co-limites">Sur la vraie route, on respecte les limites. La vitesse ne rapporte rien ici.</p>') +
      (x && (x.s || x.t) ? '<p class="co-record">' + (x.s ? 'Meilleur score\u00a0:\u00a0<b>' + points(x.s) + '</b>' : '') + (x.s && x.t ? ' · ' : '') + (x.t ? 'temps\u00a0:\u00a0<b>' + duree(x.t) + '</b>' : '') + (x.r ? ' · <span class="co-insigne">Réaliste</span>' : '') + '</p>' : '') +
      (m.auChoix ? '<h3>Votre voiture</h3>' + choixVoitures(id, 'auto') : '') + '<h3>Conduite</h3>' + conduite(m) +
      (!aRep ? '' : !V.repart ? '<button type="button" class="btn big co-reprise" data-a="repart">Repartir du début</button>' :
        '<div class="co-conseil"><p>Repartir du tout début\u00a0? L’endroit où vous étiez reste gardé jusqu’au premier point de passage de ce nouveau départ.</p><button type="button" class="btn" data-a="demarrer">Oui, du tout début</button><button type="button" class="btn link" data-a="repart-non">Non, je garde ma place</button></div>') + demarrage(aRep ? 'Reprendre là où vous étiez' : 'Démarrer', cleDe(m), plus, aRep ? 'reprise' : '');
  }
  function choixVoitures(id, quoi) {
    var p = V.prog;
    return '<div class="co-autos">' + ORDRE.map(function (k) {
      var ok = voitureOuverte(p, k);
      return '<button type="button" class="' + (k === id ? 'on' : '') + (ok ? '' : ' clos') + '" aria-pressed="' + (k === id) + '" data-a="voiture" data-c="' + quoi + '" data-v="' + k + '">' + auto(k) + '<b>' + VOITURES[k].nom + '</b>' + (ok ? '' : '<small>🔒 ' + VOITURES[k].seuil + ' ★</small>') + '</button>';
    }).join('') + '</div>';
  }

  /* ---------- la balade ---------- */
  function vueLibre() {
    var p = V.prog, l = p.libre, h = heureDe(l.heure);
    if (l.ciel === 'vrai' && !TEMPS.o && !TEMPS.etat && GG.sim.charge) chercheTemps();
    if (!voitureOuverte(p, l.voiture)) l.voiture = 'pitchoun';
    function choix(cle, liste, v) {
      return '<div class="co-choix">' + liste.map(function (x) {
        return '<button type="button" class="' + (x.id === v ? 'on' : '') + '" aria-pressed="' + (x.id === v) + '" data-a="libre" data-c="' + cle + '" data-v="' + x.id + '"><span>' + x.ic + '</span>' + x.t + '</button>';
      }).join('') + '</div>';
    }
    return '<div class="co-tete">' + maScene(l.voiture, h, cielDe(l)) + '<div class="co-tete-tx"><small>' + parId(LIEUX, l.lieu).nom + ', ' + heureTxt(h) + '</small><h2>Toute la côte, sans but</h2></div></div>' +
      choixVoitures(l.voiture, 'libre') +
      '<div class="co-carnet"><div><b>' + p.cartes.length + '<small> / ' + BELVEDERES.length + '</small></b><span>cartes postales</span></div><div><b>' + Math.floor(p.vus.km) + '<small> / 95</small></b><span>km de routes vues</span></div><div><b>' + points(Math.round(p.km)) + '</b><span>km au volant</span></div></div>' +
      '<p class="co-chap-tx">' + (p.cartes.length >= BELVEDERES.length ? 'Toutes les cartes postales sont dans votre carnet. Bravo\u00a0!' : p.cartes.length ? 'Encore des belvédères à trouver\u00a0: arrêtez-vous là où la vue s’ouvre.' : 'Une carte postale est cachée à chaque belvédère. Arrêtez-vous là où la vue s’ouvre.') + '</p>' +
      '<h3>Départ</h3><div class="co-departs">' + LIEUX.map(function (d) { return '<button type="button" class="' + (d.id === l.lieu ? 'on' : '') + '" aria-pressed="' + (d.id === l.lieu) + '" data-a="libre" data-c="lieu" data-v="' + d.id + '"><b>' + d.nom + '</b><small>' + d.sous + '</small></button>'; }).join('') + '</div>' +
      '<h3>Heure</h3>' + choix('heure', HEURES, l.heure) + '<h3>Ciel</h3>' + choix('ciel', CIELS, l.ciel) + (l.ciel === 'vrai' ? '<p class="co-petit co-vrai" aria-live="polite">' + vraiTemps() + '</p>' : '') + '<h3>Circulation</h3>' + choix('trafic', TRAFICS, l.trafic) +
      '<h3>Conduite</h3>' + conduite(null) + demarrage('Démarrer', cleDe(balade()));
  }
  /* le vrai temps de Nice (js/sim/avion-meteo.js), demandé seulement quand on choisit ce ciel, pour les coordonnées fixes de l’aéroport */
  var TEMPS = { o: null, etat: '', promesse: null };
  function chercheTemps() {
    if (TEMPS.promesse) return TEMPS.promesse;
    TEMPS.etat = 'cherche';
    TEMPS.promesse = morceaux(['avion-meteo']).then(function (absents) {
      if (absents.length || !GG.sim.meteo) throw new Error('absent');
      return GG.sim.meteo.reelle();
    }).then(function (o) { TEMPS.o = o; TEMPS.etat = 'la'; }, function () { TEMPS.o = null; TEMPS.etat = 'non'; TEMPS.promesse = null; }).then(function () {
      if (V.racine && V.vue === 'accueil' && V.onglet === 'libre' && V.prog.libre.ciel === 'vrai' && visible()) montre(true);
      return TEMPS.o;
    });
    setTimeout(function () { TEMPS.promesse = null; }, 18e5);                                // une demi-heure plus tard, le ciel a changé
    return TEMPS.promesse;
  }
  function vraiTemps() {
    var o = TEMPS.o;
    if (!o) return TEMPS.etat === 'non' ? 'Impossible de lire le temps qu’il fait. Vous roulerez par beau temps.' : 'On regarde par la fenêtre…';
    return 'À Nice\u00a0: ' + esc(String(o.nom).toLowerCase()) + ', ' + Math.round(o.temperature) + '\u00a0°C' + (o.releve ? ', relevé de ' + esc(o.releve) : o.etat === 'defaut' ? '. Pas de réseau\u00a0: c’est un temps de saison' : '') + '.' + (o.source ? ' ' + esc(o.source) + '.' : '');
  }
  /* ce que la partie attend, d’après ce relevé */
  function cielDe(l) {
    var o = l.ciel === 'vrai' && TEMPS.o;
    return o ? { nom: o.nom, nuages: o.nuages, base: o.base, visibilite: o.visibilite, vent: o.vent, pluie: o.orage ? Math.max(0.6, o.pluie) : o.pluie, houle: o.houle, type: o.orage ? 'orage' : '' } : parId(CIELS, l.ciel).m;
  }
  function heureDe(id) { var d; if (id !== 'maintenant') return +id; d = new Date(); return Math.round((d.getHours() + d.getMinutes() / 60) * 100) / 100; }
  function balade() {
    var l = V.prog.libre, d = parId(LIEUX, l.lieu), m = cielDe(l);
    return { libre: true, id: 'libre', nom: 'Balade', lieu: d.nom, voiture: l.voiture, depart: { lieu: d.id }, heure: heureDe(l.heure), maintenant: l.heure === 'maintenant', meteo: m, vraiTemps: l.ciel === 'vrai', trafic: +l.trafic, mouille: m.pluie ? 1 : 0, duree: 0 };
  }

  /* ---------- le garage ---------- */
  function vueGarage() {
    var p = V.prog, id = V.auto && VOITURES[V.auto] ? V.auto : 'pitchoun', a = VOITURES[id], g = p.garage[id], ok = voitureOuverte(p, id), n = teintesOuvertes(p);
    return '<div class="co-garage"><div class="co-plateau' + (ok ? '' : ' clos') + '">' + auto(id) + '<div class="co-plateau-tx"><small>' + a.genre + '</small><h2>' + a.nom + '</h2></div>' + (ok ? '' : '<p class="co-cadenas">🔒 À vous dès ' + a.seuil + ' étoiles. Une mission peut vous la prêter avant.</p>') + '</div>' + choixVoitures(id, 'garage') +
      '<p class="co-brief">' + a.txt + '</p><h3>Teinte</h3><div class="co-teintes">' + a.teintes.map(function (t, i) { return '<button type="button" class="' + (i === Math.min(g.teinte, n - 1) ? 'on' : '') + '" data-a="teinte" data-v="' + i + '"' + (i < n ? '' : ' aria-disabled="true"') + '><i style="background:' + t[0] + '">' + (i < n ? '' : '🔒') + '</i>' + t[1] + '</button>'; }).join('') + '</div>' +
      '<h3>Autocollant</h3><div class="co-choix co-collants"><button type="button" class="' + (collantDe(p, id) ? '' : 'on') + '" data-a="collant" data-v=""><span>🚫</span>Aucun</button>' + CHAPITRES.map(function (c) {
        return '<button type="button" class="' + (collantDe(p, id) === c.id ? 'on' : '') + '" data-a="collant" data-v="' + c.id + '"' + (collantGagne(p, c.id) ? '' : ' aria-disabled="true"') + '><span><svg viewBox="0 0 200 200" aria-hidden="true">' + decalque(c.id, '') + '</svg></span>' + AUTOCOLLANTS[c.id] + '</button>';
      }).join('') + '</div><p class="co-petit">Un chapitre terminé à trois étoiles partout offre une teinte et son autocollant.</p><div class="co-fiche-t">' + a.fiche.map(function (f) { return '<div><small>' + f[0] + '</small><b>' + f[1] + '</b></div>'; }).join('') + '</div>' +
      '<div class="co-notes">' + Object.keys(a.notes).map(function (k) { var s = '', i; for (i = 0; i < 5; i++) s += '<i class="' + (i < a.notes[k] ? 'ok' : '') + '"></i>'; return '<div><small>' + k + '</small><span aria-label="' + a.notes[k] + ' sur 5">' + s + '</span></div>'; }).join('') + '</div></div>';
  }

  /* ---------- les réglages ---------- */
  /* sans compteur ? Safari ne le dit jamais : il faut l’accord du joueur */
  function libreAcces() { return !!(GG.sim.charge && GG.sim.charge.connexionLibre && GG.sim.charge.connexionLibre()); }
  function seul() { return libreAcces() || V.prog.reglages.cote; }
  function blocDecor() {
    var e = D.etat, h, la;
    if (D.tout) h = '<p>Toute la côte se télécharge…</p><div class="co-jauge"><i style="transform:scaleX(' + D.toutPart.toFixed(3) + ')"></i></div><button type="button" class="btn small" data-a="tout-stop">Interrompre</button>';
    else if (!e) h = '<p>Calcul de la place…</p>';
    else if (e.absent) h = '<p>Le décor se télécharge au premier départ, une seule fois. Ensuite, tout marche sans Internet.</p>';
    else {
      la = e.octets - e.manquants;
      h = '<p class="' + (e.complet ? 'co-ok' : '') + '">' + (la ? e.texte.replace(/([^.!])$/, '$1.') + (e.complet ? ' Vous pouvez rouler partout, même sans réseau.' : ' Le reste s’ajoute quand vous ' + (seul() ? 'roulez, petit à petit.' : /voitures$/.test(e.texte) ? 'prenez la voiture.' : 'roulez, là où vous passez.')) : 'Aucune route sur ce téléphone pour l’instant\u00a0: elle se télécharge au premier départ, une seule fois.') + '</p>' +
        (e.complet ? '' : '<button type="button" class="btn big" data-a="tout">Tout garder hors ligne (' + mo(e.manquants + e.socle.manquants) + ')</button>' + (libreAcces() ? '' : '<p class="co-forfait">Hors Wi-Fi, cela compte dans votre forfait.</p>' + bascule('cote', 'Compléter la côte en roulant', 'Le reste arrive tout seul pendant vos trajets, et compte dans votre forfait hors Wi-Fi.', V.prog.reglages.cote)));
      if (la) h += V.libere ? '<div class="co-conseil"><p>Retirer les routes de ce téléphone\u00a0? Vos étoiles restent, Ciel d’Azur aussi. Il faudra Internet pour repartir.</p><button type="button" class="btn" data-a="liberer-oui">Oui, libérer la place</button><button type="button" class="btn link" data-a="liberer-non">Non, je les garde</button></div>' :
        '<button type="button" class="btn" data-a="liberer">Libérer la place (' + mo(la) + ')</button>';
    }
    return h + (V.erreurTout ? '<p class="error">' + esc(V.erreurTout) + '</p>' : '');
  }
  function commande() {
    var peut = capteur(), oui = penche();
    return '<div class="co-regle"><b>Volant</b>' + segments('commande', [['incliner', 'En inclinant'], ['doigt', 'Au doigt']], oui ? 'incliner' : 'doigt') + '<p>' +
      (!peut ? 'Cet appareil n’a pas de capteur d’inclinaison\u00a0: le volant se tient au doigt.' : oui ? 'Le téléphone est votre volant. Tenez-le comme vous voulez\u00a0: seule l’inclinaison à gauche et à droite compte.' : 'Un volant naît sous votre pouce, du côté du frein.') + '</p>' +
      (oui && V.prog.reglages.essaiFait ? '<button type="button" class="btn" data-a="regle" data-c="essaiFait" data-v="non">Refaire la prise en main au prochain départ</button>' : '') + '</div>';
  }
  function vueReglages() {
    var r = V.prog.reglages, voix = true;
    try { voix = GG.reglages.get('voixTour') !== false; } catch (e) {}
    return '<h3>Conduite</h3>' + commande() + '<div class="co-regle"><b>Aides</b></div>' + conduite(null) +
      '<div class="co-regle"><b>Sensibilité du volant</b>' + segments('sensibilite', [[0.7, 'Douce'], [1, 'Normale'], [1.35, 'Vive']], r.sensibilite) + '</div>' +
      '<div class="co-regle"><b>Boîte de vitesses</b>' + segments('boite', [['auto', 'Automatique'], ['manuelle', 'Manuelle']], r.boite) + (r.boite === 'manuelle' ? '<p>' + ((r.niveau === 'normal' || r.niveau === 'realiste') && !r.autoGaz ? 'Deux palettes à côté de l’accélérateur\u00a0: plus, moins.' : 'Avec ces aides, la voiture passe les vitesses elle-même. Les palettes viennent en conduite Normale ou Réaliste, pédales en main.') + '</p>' : '') + '</div>' +
      '<div class="co-regle"><b>Accélérateur</b>' + segments('gaucher', [['non', 'À droite'], ['oui', 'À gauche']], r.gaucher ? 'oui' : 'non') + '<p>Le frein passe sous l’autre pouce.</p></div>' +
      '<h3>Affichage</h3><div class="co-regle"><b>Vue au départ</b>' + segments('vue', [['conducteur', 'Volant'], ['capot', 'Capot'], ['proche', 'Derrière'], ['large', 'De loin']], r.vue) + '</div>' +
      bascule('calme', 'Caméra calme', 'L’horizon reste posé, sans secousse. Pour ceux que la route rend malades.', r.calme) + bascule('carte', 'Petite carte', 'La route qui vient, dans un coin de l’écran.', r.carte) + bascule('fleches', 'Flèches et conseils', 'Prochain virage, direction à prendre, limite de vitesse.', r.fleches) +
      '<div class="co-regle"><b>Qualité de l’image</b>' + segments('qualite', [['auto', 'Auto'], ['eco', 'Économe'], ['normale', 'Normale'], ['haute', 'Haute']], r.qualite) + '<p>' + (r.qualite === 'haute' ? 'Haute demande un téléphone récent et beaucoup de mémoire. Si le jeu se ferme tout seul, revenez sur Auto.' : 'Auto choisit selon le téléphone, puis ajuste la finesse pour rester fluide.') + '</p></div>' +
      bascule('voix', 'Voix', 'Marcel et les autres vous parlent à voix haute, en plus du texte.', voix) + bascule('compteur', 'Compteur d’images', 'Affiche les images par seconde.', r.compteur) +
      '<h3>En famille</h3>' + bascule('cles', 'Toutes les clés', 'Ouvre d’un coup tous les chapitres et toutes les voitures. À vous de voir.', r.cles) +
      '<h3>Hors ligne</h3><div class="co-decor-b">' + blocDecor() + '</div>' +
      '<h3>Sources et crédits</h3><div class="co-credits"><p>Routes, relief, bâtiments et photographies aériennes\u00a0: <b>IGN</b>, BD TOPO, RGE ALTI, LiDAR HD et BD ORTHO (Géoplateforme), données téléchargées en décembre 2026, Licence Ouverte Etalab 2.0.</p>' +
      '<p>Relief lointain\u00a0: Copernicus DEM GLO-90, © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni par COPERNICUS (Union européenne et ESA).</p>' +
      '<p>Images satellite lointaines\u00a0: Sentinel-2 cloudless 2016, s2maps.eu, par <b>EOX</b> IT Services GmbH (contient des données Copernicus Sentinel modifiées 2016 et 2017), CC BY 4.0.</p>' +
      '<p>Ciel «\u00a0Le vrai\u00a0»\u00a0: données Open-Meteo.com, CC BY 4.0, demandées seulement quand vous choisissez ce ciel.</p>' +
      '<p>Matières\u00a0: ambientCG et Poly Haven, CC0. Affichage 3D\u00a0: Three.js r159, © 2010-2023 les auteurs de Three.js, licence MIT.</p>' +
      '<p>Voitures et missions inventées, vrais bruits de moteur (crédits dans les réglages de l’appli). Ce jeu n’apprend pas le code\u00a0: les vrais panneaux ont toujours raison. N’y jouez jamais en conduisant.</p></div>';
  }

  /* ---------- chacun son tour ---------- */
  function vueTour() {
    var t = V.prog.tour, m = laMission(t.m), fait = t.r.filter(Boolean).length, i = prochainTour(t), rang, h;
    h = '<button type="button" class="co-retour" data-a="retour">' + m.nom + '</button><div class="co-tour"><small>Chacun son tour</small><h2>' + (fait === t.n.length ? 'Le tableau final' : fait ? 'À ' + esc(t.n[i]) + ' de conduire' : m.nom) + '</h2>';
    if (!fait) {
      h += '<p>Même route, même voiture, même ciel. Chacun conduit une fois, puis on compare.</p><div class="co-noms">' + t.n.map(function (n, k) {
        return '<label><span>' + (k + 1) + '</span><input type="text" maxlength="16" autocomplete="off" enterkeyhint="done" data-nom="' + k + '" value="' + (/^Joueur \d$/.test(n) ? '' : esc(n)) + '" placeholder="Joueur ' + (k + 1) + '" aria-label="Prénom ' + (k + 1) + '">' + (t.n.length > 2 ? '<button type="button" data-a="tour-moins" data-v="' + k + '" aria-label="Retirer">✕</button>' : '') + '</label>';
      }).join('') + '</div>' + (t.n.length < 6 ? '<button type="button" class="btn" data-a="tour-plus">Ajouter quelqu’un</button>' : '');
    } else {
      rang = t.n.map(function (n, k) { return { n: n, r: t.r[k], k: k }; }).sort(function (a, b) { return !a.r || !b.r ? (a.r ? 0 : 1) - (b.r ? 0 : 1) || a.k - b.k : somme(b.r.e) - somme(a.r.e) || b.r.s - a.r.s || (m.ferme ? a.r.t - b.r.t : 0) || a.k - b.k; }); // le temps ne départage que sur route fermée
      h += '<ol class="co-rang">' + rang.map(function (x, k) {
        return '<li class="' + (x.r && k === 0 ? 'un' : '') + (x.k === i && fait < t.n.length ? ' ici' : '') + '"><em>' + (x.r ? k + 1 : '…') + '</em><b>' + esc(x.n) + '</b>' + (x.r ? eto(somme(x.r.e), 3) + '<small>' + (x.r.ok ? points(x.r.s) + '\u00a0points' : 'pas arrivé') + '</small>' : '<small>va conduire</small>') + '</li>';
      }).join('') + '</ol>';
      if (fait === t.n.length) h += '<p class="co-gain">' + (rang[0].r.ok ? esc(rang[0].n) + ' garde les clés.' : 'La route a gagné cette fois.') + '</p>';
    }
    return h + '</div>' + (fait === t.n.length ? '<div class="co-bilan-b"><button type="button" class="btn big jeu" data-a="tour-encore">On refait un tour</button><button type="button" class="btn big" data-a="tour-fin">C’est fini pour aujourd’hui</button></div>' :
      conduite(m) + (fait ? '<button type="button" class="btn link" data-a="tour-fin">Arrêter là</button>' : '') + demarrage(fait ? 'Au tour de ' + esc(t.n[i]) : 'Au premier\u00a0: ' + esc(t.n[0]), cleDe(m)));
  }
  function somme(e) { return e[0] + e[1] + e[2]; }
  function prochainTour(t) { for (var i = 0; i < t.r.length; i++) if (!t.r[i]) return i; return 0; }

  /* ---------- premier téléchargement ---------- */
  /* ce qui viendra après le départ : les alentours, toujours ; le reste de la côte, seul ou avec l’accord du joueur */
  function suiteTxt(p, libre) {
    if (!p || !p.suite) return ' Ensuite, tout marche sans Internet.';
    if (libreAcces()) return ' Le reste de la côte (' + mo(p.suite) + ') arrivera tout seul, plus tard.';
    return p.enRoute ? ' Les alentours ' + (libre ? 'du départ ' : '') + '(' + mo(p.enRoute) + ') suivent pendant que vous roulez' + (libre ? ', puis la route où vous irez.' : '.') : '';
  }
  function vuePrep() {
    var c = V.cible || {}, p = D.poids, oct = p ? p.manquants : 0, reste = p ? Math.max(0, p.suite - p.enRoute) : 0, loin = D.pret && D.loin[D.pret], h;
    h = '<button type="button" class="co-retour" data-a="retour">Retour</button><div class="co-prep"><div class="co-prep-im' + (D.occupe ? ' roule' : '') + '">' + maScene(c.voiture || 'pitchoun', 10, { nuages: 0.3, visibilite: 3e4, pluie: 0 }) + '</div>';
    if (D.pret) h += '<h2>La route est prête</h2><p>' + (D.plein ? 'Vous pouvez rouler maintenant, mais ce téléphone n’a plus la place de garder la route\u00a0: il faudra la reprendre la prochaine fois. Faites un peu de place pour rouler sans Internet.' : loin ? 'Le départ est sur votre téléphone. La suite du trajet (' + mo(loin) + ') arrive pendant que vous roulez\u00a0: gardez du réseau cette fois-ci.' : 'Elle est sur votre téléphone\u00a0: vous roulerez désormais ici sans attendre, même sans Internet.') + '</p><button type="button" class="btn big jeu co-go" data-a="demarrer">Démarrer</button>';
    else if (D.occupe) h += '<h2>On cherche les clés</h2><p class="co-etat" aria-live="polite">' + esc(D.txt) + '</p><div class="co-jauge grande" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i style="transform:scaleX(' + D.part.toFixed(3) + ')"></i></div><p class="co-octets"></p><p class="co-astuce"></p><button type="button" class="btn" data-a="annuler">Annuler</button>';
    else h += '<h2>Avant de partir</h2><p>La route\u00a0: <b>' + mo(oct) + '</b> à télécharger, une seule fois' + (p && p.musique ? ', et ' + mo(p.musique) + ' de musique' : '') + '.' + suiteTxt(p, c.libre) + '</p>' +
      (libreAcces() ? '' : '<p class="co-forfait">' + (GG.sim.charge.connexionLente && GG.sim.charge.connexionLente() ? 'Votre connexion semble lente ou limitée\u00a0: le Wi-Fi sera plus confortable. ' : '') + 'Hors Wi-Fi, cela compte dans votre forfait.</p>' + (reste ? bascule('cote', 'Garder aussi toute la côte', mo(reste) + ' de plus, qui arrivent tout seuls pendant que vous roulez. Ensuite, tout marche sans réseau.', V.prog.reglages.cote) : '')) +
      (V.erreur ? '<p class="error co-erreur" role="alert">' + esc(V.erreur) + '</p>' : '') +
      '<button type="button" class="btn big jeu" data-a="telecharger">' + (V.erreur ? 'Réessayer' : 'Télécharger') + ' (' + mo(oct + (p && p.musique || 0)) + ')</button><p class="co-petit">On joue à l’arrêt ou côté passager, jamais en conduisant.</p>';
    return h + '</div>';
  }

  /* ---------- le bilan ---------- */
  function vueBilan() {
    var r = V.ctx.state.dernier, m = r.jour ? V.defi && V.defi.date === r.jour ? V.defi : null : laMission(r.mission), ok = r.issue === 'gagne', s = suggestion(V.prog, r.mission), t = r.etoiles.filter(Boolean).length, plus = r.details.slice(3), titre, h;
    titre = r.libre ? 'Belle balade\u00a0!' : ok ? (t === 3 ? 'Sans une faute\u00a0!' : t === 2 ? 'Belle conduite\u00a0!' : 'Mission accomplie\u00a0!') : r.issue === 'perdu' ? 'La route est toujours là' : 'On s’arrête là';
    h = '<div class="co-bilan' + (ok ? ' ok' : '') + '"><small>' + (r.libre ? 'Balade' : r.jour ? 'Défi du jour' + (m ? ' · ' + m.nom : '') : m.nom) + '</small><h2>' + titre + '</h2>';
    if (!r.libre) h += '<div class="co-grandes">' + r.etoiles.map(function (e, i) { return '<i class="' + (e ? 'ok' : '') + '" style="--i:' + i + '">★</i>'; }).join('') + '</div>';
    if (r.cause) h += '<p>' + esc(r.cause) + '</p>'; else if (ok && m && m.fin) h += '<p class="co-fin">' + m.fin + '</p>';
    if (r.gagnees) h += '<p class="co-gain">' + (r.gagnees > 1 ? r.gagnees + ' nouvelles étoiles' : 'Une nouvelle étoile') + '\u00a0!</p>';
    if (r.jour && serieDuJour(V.prog) > 1) h += '<p class="co-gain">' + serieDuJour(V.prog) + ' jours de suite. Ne lâchez rien.</p>';
    if (r.neuves) h += '<p class="co-gain">' + (r.neuves > 1 ? r.neuves + ' nouvelles cartes postales' : 'Une nouvelle carte postale') + '\u00a0!</p>';
    if (m) h += '<ul class="co-obj">' + m.objectifs.map(function (o, i) { var d = r.details[i]; return '<li class="' + (r.etoiles[i] ? 'ok' : '') + '"><i>★</i><span>' + o.txt + '</span>' + (d && d.valeur && i ? '<small>' + esc(d.valeur) + '</small>' : '') + '</li>'; }).join('') + '</ul>';
    if (plus.length) h += '<dl class="co-detail">' + plus.map(function (d) { return '<div><dt>' + esc(d.txt) + '</dt><dd>' + esc(d.valeur) + '</dd></div>'; }).join('') + '</dl>';
    h += '<p class="co-record">' + (r.score && !r.libre ? 'Score\u00a0:\u00a0<b>' + points(r.score) + '</b>' + (r.record ? ', votre record' : '') + ' · ' : '') + (r.km ? '<b>' + virgule(r.km, 1) + '\u00a0km</b> · ' : '') + 'durée\u00a0:\u00a0<b>' + duree(r.temps) + '</b>' + (r.realiste && ok ? ' · <span class="co-insigne">Réaliste</span>' : '') + '</p>';
    return h + '<div class="co-bilan-b">' + (r.mission && ok ? '<button type="button" class="btn big jeu" data-a="fiche" data-v="' + s.id + '">Mission suivante\u00a0: ' + s.nom + '</button>' : '') +
      '<button type="button" class="btn big' + (r.mission && ok ? '' : ' jeu') + '" data-a="rejouer">' + (r.libre ? 'Repartir en balade' : 'Recommencer') + '</button><button type="button" class="btn link" data-a="accueil">Retour à la carte</button></div></div>';
  }

  /* ========================
   * 5. La vie du menu
   * ======================== */
  function montre(garde) {
    if (!V.el) return;
    var h, r = V.racine, y = root.pageYOffset, rails = ['.co-chaps', '.co-autos'], pos = [], on, z;
    if (r) rails.forEach(function (s, i) { var e = r.querySelector(s); pos[i] = e ? e.scrollLeft : 0; });
    if (V.vue === 'fiche') h = refus() + vueFiche();
    else if (V.vue === 'prep') h = vuePrep();
    else if (V.vue === 'bilan') h = refus() + vueBilan();
    else if (V.vue === 'tour') h = refus() + vueTour();
    else h = onglets() + refus() + (V.onglet === 'libre' ? vueLibre() : V.onglet === 'garage' ? vueGarage() : V.onglet === 'reglages' ? vueReglages() : vueMissions());
    if (!r || r.parentNode !== V.el) {
      V.el.innerHTML = '';
      r = V.racine = document.createElement('div');
      r.className = 'corniche';
      r.addEventListener('click', surClic);
      r.addEventListener('input', surSaisie);
      V.el.appendChild(r);
    }
    r.innerHTML = '<div class="co-vue' + (garde ? '' : ' entre') + '">' + h + '</div>';
    rails.forEach(function (s, i) {                               // le choix en vue ; la rangée ne bouge que s’il en sort
      z = r.querySelector(s); on = z && z.querySelector('.on');
      if (z && garde) z.scrollLeft = pos[i];
      if (on && (!garde || on.offsetLeft < pos[i] || on.offsetLeft + on.offsetWidth > pos[i] + z.clientWidth)) z.scrollLeft = on.offsetLeft - z.clientWidth / 2 + on.clientWidth / 2;
    });
    if (garde) root.scrollTo(0, y);
    if (V.vue === 'accueil' && V.onglet === 'missions') cadreCarte(false);
    if (V.vue === 'prep' && D.occupe) { majPrep(); astuce(); }
    prets();
  }
  /* ce qui vient d’apparaître se lit en entier, au-dessus de la barre du bas */
  function voir(sel) {
    var e = V.racine && V.racine.querySelector(sel), b = V.racine && V.racine.querySelector('.co-bas'), bas;
    if (!e) return;
    bas = e.getBoundingClientRect().bottom - (root.innerHeight - (b ? b.offsetHeight : 0) - 14);
    if (bas > 0) root.scrollBy(0, bas);
  }
  function visible() {
    var s = document.getElementById('screen-mini');
    return !!(V.racine && document.body.contains(V.racine) && s && s.classList.contains('active') && document.body.getAttribute('data-jeu') === 'voiture' &&
      !document.querySelector('.overlay:not(.hidden)') && !document.getElementById('sim-plein'));
  }
  function aller(vue, garde) {
    D.demande++;
    V.repart = V.libere = false;
    if (V.vue === 'accueil' && vue !== 'accueil') V.y = root.pageYOffset;
    V.vue = vue;
    if (vue !== 'prep') V.erreur = '';
    montre(garde);
    root.scrollTo(0, vue === 'accueil' ? V.y : 0);
  }
  function revient() {
    if (V.vue === 'prep') { if (D.stop) D.stop.abort(); V.erreur = ''; aller(V.enTour ? 'tour' : V.cible && V.cible.libre ? 'accueil' : 'fiche'); return; }
    if (V.vue === 'tour') { V.mission = laMission(V.prog.tour.m); aller('fiche'); return; }
    if (V.vue === 'bilan') V.bilan = V.ctx.state.dernier ? V.ctx.state.dernier.id : '';
    aller('accueil');
  }
  function enregistre() { ecrisProgres(V.prog); }

  /* --- ce qui est déjà sur le téléphone --- */
  function demande(cible) {
    var o = cible.libre ? { libre: cible.depart, voiture: cible.voiture } : { mission: cible, voiture: voitureDe(cible), trace: chemin(cible) };
    o.toute = V.prog.reglages.cote;
    return o;
  }
  /* par où passe une mission, d’après le trait de la carte (un point tous les 60 m au plus) : pour annoncer le bon poids avant d’avoir les routes */
  function chemin(cible) {
    var d = cible.quotidien ? COINTRACES[cible.coin] : TRAJETS[cible.id], l = [], a = null, q = 0;
    if (!d) return null;
    pointsDe(d).forEach(function (p) {
      var x = 5200 + p[0] * 8, z = p[1] * 8 - 12200, L = a ? Math.sqrt((x - a.x) * (x - a.x) + (z - a.z) * (z - a.z)) : 0, n = Math.max(1, Math.ceil(L / 60)), k;
      for (k = a ? 1 : n; k <= n; k++) l.push({ x: a ? a.x + (x - a.x) * k / n : x, z: a ? a.z + (z - a.z) * k / n : z, q: q + L * k / n });
      q += L; a = { x: x, z: z };
    });
    return l;
  }
  function cleDe(cible) { return cible.libre ? 'libre-' + cible.depart.lieu + '-' + cible.voiture : cible.auChoix ? cible.id + '-' + voitureDe(cible) : cible.id; }
  /* des morceaux du jeu. Appli changée de version : la page se recharge d’abord et y revient, sauf si le joueur est parti ailleurs */
  function morceaux(noms) { return GG.sim.charge.scripts(noms, 'voiture'); }
  function chargeur() {
    if (!GG.sim.charge) return Promise.reject(new Error('Le simulateur n’est pas encore sur ce téléphone.'));
    return morceaux(['voiture-charge', 'voiture-missions']).then(function (absents) {
      if (absents.indexOf('voiture-charge') !== -1 || !GG.sim.chargeVoiture) throw new Error('Le simulateur n’est pas encore sur ce téléphone. Ouvrez-le une première fois avec Internet.');
      return GG.sim.chargeVoiture;
    });
  }
  function poids(cible) {
    return chargeur().then(function (C) { return C.poids(demande(cible)); }).then(function (p) { D.prets[cleDe(cible)] = p.manquants && p.manquants + p.musique; D.loin[cleDe(cible)] = p.chemin; D.poids = p; return p; });
  }
  function prets() { // la ligne « prête sans réseau » se remplit après coup, sans redessiner
    var c = V.vue === 'fiche' ? V.mission : V.vue === 'tour' ? laMission(V.prog.tour.m) : V.vue === 'accueil' && V.onglet === 'libre' ? balade() : null, e = V.racine.querySelector('.co-reseau');
    if (!c || !e) return;
    poids(c).then(function (p) {
      if (!document.body.contains(e)) return;
      e.outerHTML = etatReseau(cleDe(c));
    }, function () { D.prets[cleDe(c)] = undefined; });
  }
  function etatDecor() {
    return chargeur().then(function (C) { return C.etat(); }).then(function (e) { D.etat = e; }, function () { D.etat = { absent: true }; }).then(majDecor);
  }
  function majDecor() {
    var b = V.racine && V.racine.querySelector('.co-decor-b');
    if (b) b.innerHTML = blocDecor();
  }

  /* --- démarrer --- */
  /* le téléphone n’enregistre plus rien : le joueur doit le savoir avant de fermer */
  function refus() {
    return SEANCE ? '<p class="co-conseil co-refus" role="alert">Ce téléphone refuse d’enregistrer\u00a0: vos étoiles seront perdues à la fermeture. Faites un peu de place dans sa mémoire, ou quittez la navigation privée.</p>' : '';
  }
  function penche() { return V.prog.reglages.commande !== 'doigt' && capteur(); }
  function demarrer(reprise) {
    if (D.lance) return;
    // une nouvelle version de l’appli attend : on la prend avant la question de l’iPhone, le plein écran et le téléchargement
    if (GG.versionNeuve && GG.recharger && !GG.sim.voitureJeu && GG.recharger('voiture')) return;
    D.accord = penche() ? GG.sim.inclinaison.demander() : null;      // en tout premier : l’iPhone n’accepte la question que pendant le geste, à chaque ouverture
    var cible = V.vue === 'prep' ? V.cible : V.vue === 'fiche' ? V.mission : V.vue === 'tour' ? laMission(V.prog.tour.m) : balade(), b;
    var tour = ++D.demande, vue = V.vue;
    if (V.vue !== 'prep') { V.enTour = V.vue === 'tour'; V.reprise = reprise && !cible.libre && V.prog.reprises[cible.id] || null; }
    V.cible = cible;
    V.erreur = '';
    if (D.pret === cleDe(cible) || D.prets[cleDe(cible)] === 0) { lance(cible); return; }
    b = V.racine.querySelector('.co-go');
    if (b) b.disabled = true;
    function encore() { return tour === D.demande && V.vue === vue; }                              // le joueur est resté là : sinon, on n’ouvre plus rien
    poids(cible).then(function (p) {
      if (!encore()) return;
      if (p.manquants > 0) { D.pret = false; aller('prep'); } else lance(cible);
    }, function (e) { if (encore()) { V.erreur = messageDe(e); montre(true); } });
  }
  function telecharger() {
    if (D.occupe) return;
    var cible = V.cible, o = demande(cible), k;
    D.occupe = true; D.part = 0; D.txt = 'On ouvre le garage…'; D.recu = 0; D.total = D.poids ? D.poids.manquants : 0;
    D.stop = typeof AbortController !== 'undefined' ? new AbortController() : null;
    V.erreur = '';
    montre(true);
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
    o.signal = D.stop && D.stop.signal;
    o.progres = function (part, txt, d) {
      D.part = part; D.txt = txt;
      if (d) { D.recu = d.octets; D.total = d.total; }
      majPrep();
    };
    k = cleDe(cible);
    chargeur().then(function (C) { return C.jeu(o).then(function () { D.plein = !!(C.plein && C.plein()); }); }).then(function () {
      D.occupe = false; D.pret = k; D.prets = {}; D.prets[k] = 0;
      if (V.vue === 'prep') { son('notify'); vibre('success'); montre(true); }
    }, function (e) {
      D.occupe = false;
      if (e.code !== 'annule') V.erreur = messageDe(e);
      poids(cible).catch(function () {}).then(function () { if (V.vue === 'prep') montre(true); });
    });
  }
  function majPrep() {
    var r = V.racine, j, e, o;
    if (V.vue !== 'prep' || !r) return;
    j = r.querySelector('.co-jauge'); e = r.querySelector('.co-etat'); o = r.querySelector('.co-octets');
    if (!j) return;
    j.firstChild.style.transform = 'scaleX(' + D.part.toFixed(3) + ')';
    j.setAttribute('aria-valuenow', String(Math.round(D.part * 100)));
    if (e && e.textContent !== D.txt) e.textContent = D.txt;
    if (o) o.textContent = D.total ? mo(D.recu) + ' sur ' + mo(D.total) : Math.round(D.part * 100) + ' %';
  }
  var iAstuce = 0, minuteurAstuce = 0;
  function astuce() {
    clearTimeout(minuteurAstuce);
    var a = V.racine && V.racine.querySelector('.co-astuce');
    if (!a) return;
    a.textContent = ASTUCES[iAstuce++ % ASTUCES.length];
    minuteurAstuce = setTimeout(astuce, 5000);
  }

  /* Ouvre l’écran 3D pendant le geste (plein écran, paysage), charge, puis passe la main à
       GG.sim.voitureJeu.lancer({ mission, voiture, garage, reglages, donnees, corniche, accord, reprise, gardee, tour, carnet, noter, garder, regler, surFin })
     mission   : un objet de MISSIONS, le défi du jour, ou { libre:true, id:'libre', nom, lieu, voiture, depart:{lieu}, heure, maintenant, meteo (le relevé de Nice si vraiTemps), vraiTemps, trafic, mouille }
     voiture   : l’identifiant de la voiture à conduire (celle de la mission, ou celle que l’on a choisie quand mission.auChoix)
     garage    : { teinte:'#rrggbb', collant:'' | id de chapitre, dessin: ses couches (DESSINS), ou undefined }
     reglages  : { niveau, commande, inclinaison (booléen : la commande de ce départ), sensibilite, autoGaz, boite, gaucher, vue, calme, carte, fleches, qualite, compteur, essaiFait } ;
                 niveau est déjà relevé si la mission l’exige (mission.niveauMin)
     donnees, corniche : ce que rend GG.sim.chargeVoiture.jeu
     accord    : la promesse de GG.sim.inclinaison.demander(), faite dans le geste « Démarrer » ('ok' | 'refuse' | 'absent') ; null au doigt
     reprise   : ce que garder() avait reçu, pour missionsVoiture.creer({ reprise }) ; null : du début. gardee : la place déjà gardée, reprise ou non
     tour      : null, ou { nom, rang, sur } en « Chacun son tour » : un seul essai, sans bouton « Recommencer »
     carnet    : { cartes:[belvédères déjà trouvés], vus:{ v, l:[tronçons], km } }
     surFin(res) : une fois, en quittant l’écran 3D. res = g.bilan() + { km, cartes:[ids], vus, cause?, affiche? (bilan déjà montré en 3D), suite? ('suivante', 'garage'), note? }
     noter(res)  : à chaque essai terminé sans quitter : garde les étoiles (et la ligne du tableau, en « Chacun son tour ») ; rend { etoiles:[cumulées], gagnees, record, suivante, prix }. Passer ensuite res.note = true à surFin
     garder(o)   : à chaque passage, à la pause et en quittant ; o = { mission:id, … } de g.passage() ou g.emporter() ; null : sans effet
     regler(cle, v) : garde un réglage changé depuis la pause */
  function reglagesDuJeu(cible) {
    var o = {}, r = V.prog.reglages, k;
    for (k in r) o[k] = r[k];
    o.niveau = cible.libre ? r.niveau : niveauDe(cible);
    if (cible.niveauMin) o.autoGaz = false;
    o.realiste = o.niveau === 'realiste';
    o.inclinaison = penche();
    return o;
  }
  function lance(cible) {
    if (D.lance) return;
    D.lance = true;
    var stop = typeof AbortController !== 'undefined' ? new AbortController() : null, e = null, fini = false, id = cible.libre ? cible.voiture : voitureDe(cible), t = V.enTour ? V.prog.tour : null, i = t ? prochainTour(t) : 0;
    function echec(txt) {
      D.lance = false;
      if (fini) return;
      fini = true;
      if (e) e.fermer();
      V.erreur = txt;
      if (V.vue === 'prep') V.vue = t ? 'tour' : cible.libre ? 'accueil' : 'fiche';
      montre(true);
      son('error');
    }
    morceaux(['ecran']).then(function (absents) {
      if (absents.length) { echec('Le simulateur n’est pas encore sur ce téléphone. Ouvrez-le une première fois avec Internet.'); return null; }
      var d = GG.sim.ecran.disponible(), r;
      if (!d.ok) { echec(d.texte); return null; }
      r = GG.sim.reglages = reglagesDuJeu(cible);
      e = GG.sim.ecran.preparer({ titre: t ? 'Au tour de ' + t.n[i] : cible.nom, sousTitre: VOITURES[id].nom + ' · ' + cible.lieu, astuces: melange(ASTUCES),
        fond: '<div class="corniche co-voile">' + maScene(id, cible.heure, cible.meteo) + (cible.objectifs ? '<ul class="co-voile-obj">' + cible.objectifs.map(function (o) { return '<li>★ ' + o.txt + '</li>'; }).join('') + '</ul>' : '') + '</div>',
        surAnnuler: function () {
          fini = true; D.lance = false;
          if (stop) stop.abort();
          montre(true);
        } });
      var o = demande(cible);
      o.signal = stop && stop.signal;
      o.progres = function (p, x) { if (!fini) e.chargement(p * 0.6, x); };
      return chargeur().then(function (C) { return C.jeu(o); }).then(function (x) {
        if (fini || !cible.vraiTemps || TEMPS.o && TEMPS.promesse) return x;
        e.chargement(0.6, 'On regarde par la fenêtre…');
        return chercheTemps().then(function () { var b = balade(); cible.meteo = b.meteo; cible.mouille = b.mouille; return x; });
      }).then(function (x) {
        var p;
        if (fini) return;
        D.pret = cleDe(cible); D.prets[D.pret] = 0;
        if (!GG.sim.voitureJeu || !GG.sim.voitureJeu.lancer) { echec('Le simulateur n’a pas pu démarrer\u00a0: il manque un morceau du jeu. Rechargez l’application avec Internet, puis réessayez.'); return; }
        e.chargement(0.6, 'On règle les rétroviseurs…');
        p = GG.sim.voitureJeu.lancer({ mission: cible, voiture: id, garage: { teinte: teinteDe(V.prog, id), collant: collantDe(V.prog, id), dessin: DESSINS[collantDe(V.prog, id)] }, reglages: r, donnees: x.donnees, corniche: x.corniche, accord: D.accord,
          reprise: V.reprise, gardee: V.prog.reprises[cible.id], tour: t ? { nom: t.n[i], rang: i + 1, sur: t.n.length } : null, carnet: { cartes: V.prog.cartes.slice(), vus: V.prog.vus }, noter: noter, garder: garder, regler: retient, surFin: function (res) {
            if (fini) return;
            fini = true; D.lance = false;
            termine(cible, res || {});
          } });
        // un échec de démarrage revient au menu avec son message
        if (p && p.then) p.then(null, function (y) { console.error(y); echec(messageDe(y)); });
      });
    }).catch(function (x) {
      if (x && x.code === 'annule') { D.lance = false; return; }
      if (!x || !x.code) console.error(x);
      echec(messageDe(x));
    });
    function noter(res) {
      var rr = resultat(copieRes(cible, res)), av = teintesOuvertes(V.prog), f;
      if (!rr) return null;
      f = fusionne(lisProgres(), rr);
      if (t) noteTour(f.p, i, rr);
      ecrisProgres(f.p);
      V.prog = f.p;
      return { etoiles: rr.mission ? f.p.m[rr.mission].e.map(Boolean) : rr.jour ? f.p.jour.e.map(Boolean) : [], gagnees: f.gagnees, record: f.record, suivante: rr.mission ? suggestion(f.p, rr.mission) : null,
        prix: f.plein && !f.p.reglages.cles ? { nom: AUTOCOLLANTS[cible.chapitre], dessin: decalque(cible.chapitre, ''), teinte: teintesOuvertes(f.p) > av } : null };
    }
    function garder(o) {
      if (cible.libre || cible.quotidien || t) return;
      if (!o || typeof o !== 'object') return; // « Recommencer » ne jette rien : la place gardée tient jusqu’au passage suivant, ou jusqu’à la réussite
      o.mission = cible.id; o.voiture = id;
      V.prog.reprises[cible.id] = o;
      enregistre();
    }
  }
  function messageDe(x) {
    if (x && x.message && (x.code || /[éèàê ]\S+ .*[.!]$/.test(x.message))) return x.message;
    return 'Le simulateur n’a pas pu démarrer sur ce téléphone. Fermez les autres applications et réessayez, ou choisissez la qualité «\u00a0Économe\u00a0» dans les réglages.';
  }
  function copieRes(cible, res) {
    var o = {}, k;
    for (k in res) o[k] = res[k];
    o.mission = cible.libre || cible.quotidien ? null : cible.id;
    o.jour = cible.quotidien ? cible.date : null;
    o.libre = !!cible.libre;
    return o;
  }
  function noteTour(p, i, rr) { if (p.tour && i < p.tour.r.length && rr.issue !== 'quitte') p.tour.r[i] = { e: rr.etoiles.map(Number), s: rr.score, t: rr.temps, ok: rr.issue === 'gagne' }; }
  function termine(cible, res) {
    var e = GG.sim.ecran && GG.sim.ecran.actuel(), o = copieRes(cible, res), quitte = res.issue === 'quitte' || !res.issue, rr, p;
    if (e) e.fermer();
    o.type = 'fin';
    o.issue = res.issue || 'quitte';
    V.vue = 'accueil';
    if (V.enTour) { // le tableau de famille passe avant le bilan
      p = lisProgres(); rr = resultat(o);
      if (p.tour && rr && !quitte) {
        if (!res.note) { noteTour(p, prochainTour(p.tour), rr); ecrisProgres(p); } // res.note : noter() l’a déjà écrit, dès la fin de l’essai
        if (p.tour.r.every(Boolean)) setTimeout(function () { son('win'); try { GG.fx.confetti({ count: 90 }); } catch (x) {} }, 250);
      }
      V.sauteBilan = true;
      V.vue = p.tour ? 'tour' : 'accueil';
    } else {
      if (quitte || res.note || res.affiche) V.sauteBilan = true;
      V.repart = false;
      if (!cible.libre) { V.onglet = 'missions'; if (cible.chapitre) V.chapitre = cible.chapitre; }
      if (res.suite === 'garage') V.onglet = 'garage'; else if (res.suite === 'suivante' && cible.chapitre) { V.mission = suggestion(lisProgres(), cible.id); V.vue = 'fiche'; } else if (quitte && !cible.libre) { V.mission = cible; V.vue = 'fiche'; }
    }
    if (res.note) { V.ctx.act({ type: 'vu' }); if (res.suite === 'garage') voir('.co-collants'); return; }
    V.ctx.act(o); // la coque redessine : render() montre le bilan
  }
  function melange(l) {
    var i, j, t;
    l = l.slice();
    for (i = l.length - 1; i > 0; i--) { j = Math.floor(Math.random() * (i + 1)); t = l[i]; l[i] = l[j]; l[j] = t; }
    return l;
  }

  /* --- réglages --- */
  function regle(cle, v) {
    var r = V.prog.reglages;
    if (cle === 'gaucher') r[cle] = v === 'oui';
    else if (cle === 'sensibilite') r[cle] = +v;
    else if (cle === 'essaiFait') r[cle] = false;
    else if (cle === 'qualite') { // un choix fait à la main l’emporte sur ce que l’écran 3D avait retenu de ce téléphone (comme pour l’avion)
      r[cle] = v;
      try { root.localStorage.removeItem('gg-sim-mesure-2'); } catch (e) { /* stockage fermé */ }
    }
    else if (cle === 'commande' && v === 'incliner') { choisitIncliner(); return; }
    else r[cle] = v;
    enregistre();
  }
  /* un réglage changé dans le jeu 3D. « inclinaison » (booléen) devient le choix du joueur */
  function retient(cle, v) {
    if (cle === 'inclinaison') { cle = 'commande'; v = v ? 'incliner' : 'doigt'; }
    if (!(cle in REGLAGES)) return;
    V.prog.reglages[cle] = v;
    enregistre();
  }
  function capteur() { return !!GG.sim.inclinaison && GG.sim.inclinaison.possible(); }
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
    if (D.tout) return;
    var vu = 0;
    D.tout = true; D.toutPart = 0; V.erreurTout = '';
    D.toutStop = typeof AbortController !== 'undefined' ? new AbortController() : null;
    majDecor();
    chargeur().then(function (C) {
      return C.toutGarder({ force: true, signal: D.toutStop && D.toutStop.signal, progres: function (p) { D.toutPart = p; if (Date.now() - vu > 200) { vu = Date.now(); majDecor(); } } });
    }).then(function () { son('notify'); D.prets = {}; }, function (e) { if (e.code !== 'annule') V.erreurTout = messageDe(e); }).then(function () { D.tout = false; return etatDecor(); });
  }

  function libereTout() {
    V.libere = false;
    chargeur().then(function (C) { return C.liberer(); }).then(function () { D.prets = {}; D.loin = {}; D.pret = false; info('La place est libérée. Vos étoiles sont toujours là.'); }, function () { info('Le téléphone n’a pas voulu. Réessayez dans un instant.'); }).then(etatDecor);
  }

  /* --- chacun son tour --- */
  function ouvreTour(m) {
    var t = V.prog.tour, moi = V.ctx.state.players && V.ctx.state.players[0] && V.ctx.state.players[0].name;
    if (!t || t.m !== m.id) V.prog.tour = { m: m.id, n: t ? t.n : [moi || 'Joueur 1', 'Joueur 2'], r: (t ? t.n : [0, 0]).map(function () { return null; }) };
    enregistre();
    aller('tour');
  }
  /* la fiche d’une mission : la voiture laissée au dernier passage est déjà choisie */
  function ouvreFiche(m) {
    var x = !m.quotidien && V.prog.reprises[m.id];
    if (x && x.voiture && m.auChoix && voitureOuverte(V.prog, x.voiture)) V.auto = x.voiture;
    V.mission = m; V.enTour = false;
    aller('fiche');
  }
  function surSaisie(ev) {
    var k = ev.target.getAttribute && ev.target.getAttribute('data-nom'), t = V.prog.tour, b;
    if (k === null || !t || t.n[k] === undefined) return;
    t.n[k] = ev.target.value.replace(/\s+/g, ' ').slice(0, 16).trim() || 'Joueur ' + (+k + 1);
    enregistre();
    if (k === '0' && (b = V.racine.querySelector('.co-go'))) b.textContent = 'Au premier\u00a0: ' + t.n[0];
  }

  function secoue(b, txt) {
    son('wrong', { volume: 0.5 });
    b.classList.remove('non'); void b.offsetWidth; b.classList.add('non');
    info(txt);
  }
  function surClic(ev) {
    var b = ev.target.closest && ev.target.closest('[data-a]'), a, v, c, m, p = V.prog, t = p.tour, il;
    if (!b || b.disabled) return;
    a = b.getAttribute('data-a'); v = b.getAttribute('data-v'); c = b.getAttribute('data-c');
    if (a === 'repart' || a === 'repart-non') { son('tap'); V.repart = a === 'repart'; montre(true); voir('[data-a="repart-non"]'); }
    else if (a === 'demarrer') { if (penche() && !D.lance) { demarrer(v === 'reprise'); son('whoosh'); } else { son('whoosh'); demarrer(v === 'reprise'); } vibre('medium'); }
    else if (a === 'onglet') { if (v === V.onglet) return; son('tap'); D.demande++; V.libere = false; V.onglet = v; V.erreur = ''; montre(true); if (v === 'reglages') etatDecor(); }
    else if (a === 'chapitre') {
      if (!chapitresOuverts(p)[v]) { c = parId(CHAPITRES, v); il = c.seuil - totalEtoiles(p); secoue(b, 'Encore ' + pluriel(il, 'étoile') + ' pour ouvrir «\u00a0' + c.nom + '\u00a0».'); return; }
      if (v === V.chapitre) return;
      son('select'); V.chapitre = v; glisseCarte();
    } else if (a === 'fiche') {
      m = laMission(v);
      if (!chapitresOuverts(p)[m.chapitre]) { secoue(b, 'Le chapitre «\u00a0' + parId(CHAPITRES, m.chapitre).nom + '\u00a0» n’est pas encore ouvert.'); return; }
      son('open');
      if (V.vue === 'bilan') { V.bilan = V.ctx.state.dernier.id; V.y = 0; V.vue = 'accueil'; }
      V.chapitre = m.chapitre;
      ouvreFiche(m);
    } else if (a === 'defi') { if (!V.defi) return; son('open'); ouvreFiche(V.defi); }
    else if (a === 'retour' || a === 'accueil') { son('back'); revient(); }
    else if (a === 'rejouer') { m = V.ctx.state.dernier; V.bilan = m.id; if (m.libre) { V.vue = 'accueil'; V.onglet = 'libre'; } else { V.mission = m.jour ? defiDu(m.jour) : laMission(m.mission); V.vue = 'fiche'; } demarrer(false); son('whoosh'); vibre('medium'); }
    else if (a === 'telecharger') { son('tap'); telecharger(); }
    else if (a === 'annuler') { son('back'); if (D.stop) D.stop.abort(); }
    else if (a === 'regle') { son('select'); regle(c, v); montre(true); }
    else if (a === 'bascule') { son('toggle'); basculeReglage(c); }
    else if (a === 'libre') { son('select'); p.libre[c] = v; enregistre(); if (c === 'ciel' && v === 'vrai') chercheTemps(); montre(true); }
    else if (a === 'voiture') {
      il = VOITURES[v].seuil - totalEtoiles(p);
      if (c !== 'garage' && !voitureOuverte(p, v)) { secoue(b, 'La ' + VOITURES[v].nom + ' attend encore ' + pluriel(il, 'étoile') + '.'); return; }
      son('select');
      if (c === 'libre') { p.libre.voiture = v; enregistre(); } else V.auto = v;
      montre(true);
    } else if (a === 'teinte') {
      if (+v >= teintesOuvertes(p)) { secoue(b, 'Terminez un chapitre à trois étoiles partout pour gagner une teinte.'); return; }
      son('select'); p.garage[V.auto || 'pitchoun'].teinte = +v; enregistre(); montre(true);
    } else if (a === 'collant') {
      if (v && !collantGagne(p, v)) { secoue(b, 'À gagner\u00a0: toutes les étoiles de «\u00a0' + parId(CHAPITRES, v).nom + '\u00a0».'); return; }
      son('select'); p.garage[V.auto || 'pitchoun'].collant = v; enregistre(); montre(true);
    } else if (a === 'tour-ouvrir') { son('open'); ouvreTour(V.mission); }
    else if (a === 'tour-plus') { son('tap'); t.n.push('Joueur ' + (t.n.length + 1)); t.r.push(null); enregistre(); montre(true); }
    else if (a === 'tour-moins') { son('tap'); t.n.splice(+v, 1); t.r.splice(+v, 1); enregistre(); montre(true); }
    else if (a === 'tour-encore') { son('open'); t.r = t.n.map(function () { return null; }); enregistre(); aller('tour'); }
    else if (a === 'tour-fin') { son('back'); t.r = t.n.map(function () { return null; }); enregistre(); V.enTour = false; aller('accueil'); }
    else if (a === 'tout') { son('tap'); toutGarder(); }
    else if (a === 'tout-stop') { if (D.toutStop) D.toutStop.abort(); }
    else if (a === 'liberer' || a === 'liberer-non') { son('tap'); V.libere = a === 'liberer'; majDecor(); voir('[data-a="liberer-non"]'); }
    else if (a === 'liberer-oui') { son('tap'); libereTout(); }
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
    var c = V.racine.querySelector('.co-carte'), t = document.createElement('div'), neuve;
    t.innerHTML = vueMissions();
    neuve = t.querySelector('.co-carte');
    // on garde les éléments en place (sinon rien ne s’anime) : seuls les classes, les étoiles et les trajets changent
    [].forEach.call(neuve.querySelectorAll('.co-pin'), function (n) {
      var x = c.querySelector('.co-pin[data-v="' + n.getAttribute('data-v') + '"]');
      x.className = n.className; x.innerHTML = n.innerHTML;
      if (n.hasAttribute('tabindex')) x.setAttribute('tabindex', '-1'); else x.removeAttribute('tabindex');
    });
    c.querySelector('.co-trajets').innerHTML = neuve.querySelector('.co-trajets').innerHTML;
    ['.co-chap-tx', '.co-liste'].forEach(function (s) { c.parentNode.replaceChild(t.querySelector(s), c.parentNode.querySelector(s)); });
    c.parentNode.querySelector('.co-liste').classList.add('entre');
    [].forEach.call(c.parentNode.querySelectorAll('.co-chaps button'), function (b) { b.classList.toggle('on', b.getAttribute('data-v') === V.chapitre); });
    cadreCarte(true);
  }
  /* le défi du jour vient de voiture-missions.js, chargé juste après le menu */
  function defiDu(date) {
    var f = GG.sim.missionsVoiture && GG.sim.missionsVoiture.duJour;
    return f ? f(date) : null;
  }
  function poseDefi() {
    var b;
    if (V.defi && V.defi.date === laDate()) return;
    morceaux(['voiture-missions']).then(function () {
      V.defi = defiDu(laDate());
      b = V.racine && V.racine.querySelector('.co-boite-defi');
      if (b) { b.innerHTML = carteDefi(); if (!V.defi) b.classList.add('vide'); }
    }, function () { /* parti ailleurs */ });
  }

  /* ---------- branchement sur la coque ---------- */
  var branche = false;
  /* l’appli se recharge pour changer de version (GG.recharger, js/app.js) : on note où l’on en est, et le premier affichage y revient */
  mod.avantRecharge = function () {
    var c = V.vue === 'prep' ? V.cible : V.vue === 'fiche' ? V.mission : null, t = V.vue === 'tour' || V.vue === 'prep' && V.enTour;
    sessionStorage.setItem('gg-voiture-ou', JSON.stringify({ m: c && !c.libre && !c.quotidien ? c.id : '', t: t ? 1 : 0, o: V.onglet }));
  };
  function retrouve() {
    var q = null, m;
    try { q = JSON.parse(sessionStorage.getItem('gg-voiture-ou')); sessionStorage.removeItem('gg-voiture-ou'); } catch (x) { /* rien à retrouver */ }
    if (!q) return;
    if (/^(missions|libre|garage|reglages)$/.test(q.o)) V.onglet = q.o;
    m = laMission(q.m);
    if (q.t && V.prog.tour) V.vue = 'tour'; else if (m) { V.mission = m; V.chapitre = m.chapitre; V.vue = 'fiche'; }
  }
  mod.render = function (el, ctx) {
    var d = ctx.state.dernier, autre = V.el !== el || !V.racine || V.racine.parentNode !== el;
    V.el = el; V.ctx = ctx; V.prog = lisProgres();
    if (autre && !D.occupe) { V.vue = 'accueil'; V.y = 0; V.erreur = ''; retrouve(); } // on revient d’ailleurs : le menu repart de la carte
    if (V.vue === 'tour' && !V.prog.tour) V.vue = 'accueil';
    if (d && d.id !== V.bilan) {
      if (V.sauteBilan) V.bilan = d.id; else {
        V.vue = 'bilan';
        if (d.issue === 'gagne') setTimeout(function () { son('win'); try { GG.fx.confetti({ count: 40 + 30 * d.gagnees }); } catch (e) {} }, 250); else if (d.issue === 'perdu') son('lose', { volume: 0.6 });
        root.scrollTo(0, 0);
      }
    }
    V.sauteBilan = false;
    if (!branche) {
      branche = true;
      GG.sim.surRetour(function () { if (!visible() || V.vue === 'accueil') return false; revient(); return true; });
      root.addEventListener('resize', function () { if (visible()) cadreCarte(false); });
      // prêts d’avance, l’écran 3D et ses commandes ouvrent le plein écran dès le geste « Démarrer »
      setTimeout(function () { if (GG.sim.charge) morceaux(['inclinaison', 'ecran', 'commandes', 'voiture-charge']).catch(function () { /* parti ailleurs */ }); }, 400);
    }
    if (GG.sim.missionsVoiture && (!V.defi || V.defi.date !== laDate())) V.defi = defiDu(laDate());
    montre(false);
    if (GG.sim.charge) poseDefi();
  };
  mod._vue = function () { return V; };
  mod._retrouve = retrouve;
  mod._chemin = chemin;
  mod._balade = function (p, releve) { V.prog = assainit(p); TEMPS.o = releve || null; TEMPS.etat = releve ? 'la' : ''; return balade(); };
  /* le HTML d’un écran, sans rien afficher : pour les essais */
  mod._html = function (o) {
    V.prog = assainit(o.progres); V.vue = o.vue || 'accueil'; V.onglet = o.onglet || 'missions'; V.mission = o.mission || null; V.chapitre = o.chapitre || ''; V.auto = o.auto || ''; V.defi = o.defi || null; V.ctx = { state: { dernier: o.dernier || null, players: [] } };
    V.repart = !!o.repart; V.libere = !!o.libere; V.cible = o.mission || null; D.etat = o.etat || null; D.poids = o.poids || null; D.pret = o.pret || false; D.prets = o.prets || {}; D.loin = o.loin || {};
    return refus() + (V.vue === 'prep' ? vuePrep() : V.vue === 'fiche' ? vueFiche() : V.vue === 'tour' ? vueTour() : V.vue === 'bilan' ? vueBilan() : V.onglet === 'libre' ? vueLibre() : V.onglet === 'garage' ? vueGarage() : V.onglet === 'reglages' ? vueReglages() : vueMissions());
  };

  /* le terrain d’une mission, pour savoir quoi télécharger (js/sim/voiture-charge.js) */
  MISSIONS.forEach(function (m) { if (REPERES[m.id]) m.carte = { x: REPERES[m.id][0], z: REPERES[m.id][1], r: m.trajet ? 400 : 60 }; });

  GG.register(mod);
  if (typeof module === 'object' && module.exports) module.exports = mod;
})(typeof self !== 'undefined' ? self : globalThis);
