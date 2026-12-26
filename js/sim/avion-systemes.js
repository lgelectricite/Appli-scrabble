/*
 * GGgames — Ciel d’Azur : les entrailles des avions (docs/JEUX-3D.md, § 11.1). Pur calcul : ni DOM, ni THREE, testé dans Node.
 *
 * Moteurs, incendie, carburant, électricité, hydraulique, pressurisation, givre, train, freins, volets : chaque circuit est
 * simulé pour lui-même et les pannes se propagent par les liens réels (réacteur gauche arrêté → plus de circuit A → train à
 * sortir par gravité). Le modèle de vol ne connaît de tout cela qu’un objet : a.effets.
 *
 *   var s = GG.sim.systemes.creer(id, {depart:'vol'|'pret'|'froid', carburant (kg), graine, demarrage (1 = durées réelles, 4 = quatre fois plus vite)})
 *   s.pas(a, milieu, dt)       avant GG.sim.vol.pas(a, …) à chaque image. a : état de vol, seulement lu ; s.pas y pose a.effets = s.effets.
 *                              milieu : {exterieur (°C), givrage 0..1, pluie 0..1, relief (m, le plus haut sommet des environs), amerrir
 *                              (vrai : on va se poser sur l’eau, le train n’y servirait à rien)}, tout est facultatif. Les altitudes conseillées restent 600 m au-dessus du relief (à défaut, du sol sous l’avion).
 *   s.commande(cle, valeur)    → true si acceptée ; sinon false et s.refus dit pourquoi en une phrase. Sans valeur : bascule.
 *   s.lire(cle)                → valeur d’une commande, ou d’un cadran : 'moteur1.n1', 'carburant.gauche', 'hydro.A.pression', 'cabine.altitude'…
 *   s.cles()                   → [{cle, type:'bascule'|'poussoir'|'garde'|'rotatif', nom, etats, groupe}] de CET avion. etats = [{valeur, nom}] ;
 *                              un rotatif continu donne aussi min et max. groupe : 'moteurs'|'feu'|'carburant'|'electricite'|'hydraulique'|'air'|'train'
 *   s.panne(id, {moteur 1.., cote:'gauche'|'droite'|'avant', circuit:'A'|'B'|'C', axe, gravite 1..5}) → true si l’avion est concerné
 *   s.pannes                   [{id, nom, systeme, moteur, cote, circuit, gravite, depuis}]
 *   s.alertes                  [{id, niveau:'alarme'|'alerte'|'info', texte, depuis, vu}]  les plus graves d’abord
 *   s.alarme                   null | 'alerte' | 'alarme' : voyant principal, éteint par la commande 'alarme.acquit' jusqu’à la prochaine nouveauté
 *   s.procedures               [{id, titre, urgence 0..5, cible, conseil, delai (s avant le pire, ou null), finie,
 *                                etapes:[{txt, cle, valeur, faite, prete, attente (s), aide}]}]   la plus urgente d’abord
 *   s.suivante()               → {cle, valeur, txt, aide, procedure} ou null : la touche unique du mode assisté (s.commande(n.cle, n.valeur)).
 *                              null : rien à faire, ou il faut attendre (s.attente dit quoi)
 *   s.evenements               file vidée par le jeu : {t:'feu', moteur} {t:'feu-eteint', moteur} (aussi {t:'eteint', moteur}) {t:'extincteur', moteur}
 *                              {t:'pompage', moteur} {t:'moteur-arrete', moteur} {t:'demarre', moteur} {t:'dommage', moteur} {t:'oiseaux', moteur}
 *                              {t:'pneu', cote} {t:'masques'} {t:'decompression'} {t:'vitre'} {t:'eolienne'} {t:'noir'} {t:'vidange', actif}
 *                              {t:'detresse'} {t:'cabine'} {t:'voix', texte} {t:'procedure', id, finie} {t:'perdu', cause} et :
 *                              {t:'ordre', cle, valeur} : geste de PILOTAGE demandé par une procédure, à exécuter par le jeu ou le pilote
 *                              automatique. cle : 'gaz' 0..1 | 'train' bool | 'volets' 0..1 | 'aerofreins' 0..1 | 'vol.altitude' m | 'vol.vitesse' m/s
 *   s.perte                    null, ou la cause (en français) : l’avion est perdu ; le jeu appelle alors GG.sim.vol.casser(a, s.perte)
 *   s.instantane() → texte ; s.reprendre(texte)    point de passage : tout l’état des systèmes, pannes et procédures comprises
 *   GG.sim.systemes.CATALOGUE  {id: {nom, systeme, avions, gravite 1..5, options, phases, texte, traitable}} ; .FICHES ; .cles(id)
 *
 * Commandes (N = 1 à 4, selon l’avion ; s.cles() fait foi)
 *   'moteurN.demarrage' 'moteurN.robinet' 'moteurN.gaz' (0..1 : plafond de sa manette) 'moteurN.feu' 'moteurN.extincteur1' 'moteurN.extincteur2'
 *   'moteurN.drapeau' (hélices) 'apu' 'generatriceN' 'batterie' 'eolienne' 'delestage' 'pompeA' 'pompeB' 'pompeC' 'pompe.gauche' 'pompe.droite'
 *   'pompe.centre' 'intercom' 'transfert' (−1 vers la gauche, 0, 1 vers la droite) 'vidange' 'degivrage.ailes' 'degivrage.moteurs' 'degivrage.sondes'
 *   'sonde.secours' 'pressurisation' ('auto'|'secours') 'masques' 'train.secours' 'volets.secours' 'autofrein' (0..3) 'antipatinage' 'cabine'
 *   'detresse' 'alarme.acquit' ; petits avions : 'reservoir' ('gauche'|'deux'|'droite') 'pompe.secours' 'rechauffe' 'magnetos' ('gauche'|'deux'|'droite')
 *
 * s.etat (objets créés une fois, mis à jour sur place)
 *   temps ; moteurs:[{n1 %, n2 %, egt °C, huile bar, huileTemp °C, vibration 0..10, debit kg/h, feu bool, force 0..1 (flammes), marche, phase:'arret'|
 *     'demarreur'|'allumage'|'marche'|'moulinet', robinet, demarreur, gaz, isole (poignée tirée), extincteurs:[plein, plein], drapeau 0..1, hs, pompage}]
 *   carburant:{gauche, droite, centre, total, utilisable (kg), debit kg/h, desequilibre (kg, + = droite lourde), autonomie s, fuite kg/s, vidange, transfert, intercom}
 *   elec:{alternatif V, essentiel V, continu V, batterie 0..1, courant A, generatrices:[bool], apu, eolienne 0..1, deleste, ecrans 1 | 0.5 | 0}
 *   hydro:{A:{pression bar, quantite 0..1}, B, C} ; apu:{phase:'arret'|'demarrage'|'marche', n %, egt}
 *   cabine:{altitude m, diff bar, vz m/s, tombes (masques passagers), masques (équipage), oxygene 0..1, lucidite 0..1, fumee 0..1, vitre 0..1 (1 = fêlée), securite}
 *   freins:{temperature:[g, d] °C, jante:[g, d] °C, accumulateur 0..1, autofrein, antipatinage} ; train:{jambes:[avant, g, d] 0..1, pneus:[avant, g, d] 0..1, secours, bloque}
 *   volets:{position, bloque, asymetrie} ; givre:{ailes, moteurs, sondes 0..1, masse kg, conditions 0..1}
 *   anemo:{vitesse m/s, altitude m, vz m/s, fiable}   ce que MONTRENT les instruments (faux si les sondes sont bouchées)
 *
 * s.effets : comment GG.sim.vol le lit. Entre parenthèses, la valeur neutre : sans panne, le vol est exactement celui d’avant.
 *   moteurs[i]:{marche (true) : false = éteint ; gaz (1) : plafond de la manette ; poussee (1, 0..1.05) : facteur de la poussée ;
 *               trainee (0) : 0..1 × ½ρV² × surface frontale × 0,35 (réacteur) ou × 0,2 × disque (hélice pas en drapeau) ;
 *               depart (0) : régime du réacteur pendant sa mise en route, 0..0,21}
 *   volets:{max (1), fige (false), asymetrie (0) : > 0 = l’aile droite porte moins, vitesse (1) : facteur du temps de sortie}
 *   train:{jambes:[1,1,1] avant, gauche, droite (0 = la jambe n’est pas là), bloque (false), secours (false : true = descend tout seul et ne remonte plus),
 *          roule:[0,0,0] frottement ajouté (pneu éclaté), freins:[1,1,1] part de freinage de chaque jambe}
 *   freins (1), freinAuto (0 : freinage mini demandé par l’autofrein), gouvernes:{tangage (1), roulis (1), lacet (1) : débattement, lenteur (0)}
 *   aerofreins (1), inverseurs:[true…], portance (1), trainee (0 : 1 = traînée parasite triplée), masse (0 kg), carburant (kg, seul maître du
 *   carburant), balourd (0 : × masse × g × 2 % de l’envergure ; > 0 = l’aile droite tire vers le bas)
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var G = 9.80665, RHO0 = 1.225, PAS = 1 / 30, ESP = '\u00a0', KG = '\u00a0kg';
  var exp = Math.exp, pow = Math.pow, sqrt = Math.sqrt, abs = Math.abs, max = Math.max, min = Math.min;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function vers(v, but, pas) { return v < but ? min(but, v + pas) : max(but, v - pas); }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function densite(y) { return RHO0 * pow(max(0.2, 1 - 2.25577e-5 * y), 4.2559); }
  function pression(y) { return 1.01325 * pow(max(0.05, 1 - 2.25577e-5 * y), 5.2559); }       /* bar */

  /* ================================================================== les avions */

  /*
   * Poussée, masse, vitesses et capacités viennent de la fiche du modèle de vol quand il est chargé ; les valeurs ci-dessous
   * servent sinon (et pour ce que le vol ignore).
   *   sources   côté d’alimentation de chaque moteur (0 gauche, 1 droite)
   *   bras      distance des réservoirs d’aile à l’axe (m) ; seuil : déséquilibre signalé (kg)
   *   disque, jante   capacité calorifique des freins d’un côté et de leurs roues (J/K)
   *   hydro     circuits présents ; ligne : avion de ligne (bus, délestage, pressurisation, inverseurs…)
   */
  var FICHES = {
    cigale: {
      n: 1, genre: 'piston', masse: 1100, masseAtt: 1160, envergure: 11, poussee0: 2400, puissance: 134000, conso: 0.30, diametre: 1.93, freinage: 0.42, tempsTrain: 0, tempsVolets: 6,
      vitesses: { vref: 33.4, vs1: 27.3, vplane: 35, vne: 82, vfe: 46 }, reservoirs: { gauche: 75, droite: 75, centre: 0 }, depart: 100, bras: 1.9, seuil: 28,
      disque: 1900, jante: 5200, fusible: 9999, volets: true, rentrant: false, aileDegivree: false, givre: 0.05, cote: [0]
    },
    mistral: {
      n: 1, genre: 'piston', masse: 800, masseAtt: 860, envergure: 7.8, poussee0: 5000, puissance: 224000, conso: 0.30, diametre: 2, freinage: 0.30, tempsTrain: 0, tempsVolets: 1,
      vitesses: { vref: 41.2, vs1: 29.8, vplane: 43.7, vne: 113, vfe: 103 }, reservoirs: { gauche: 0, droite: 0, centre: 120 }, depart: 60, bras: 0, seuil: 1e9,
      disque: 1900, jante: 5200, fusible: 9999, volets: false, rentrant: false, aileDegivree: false, givre: 0.05, cote: [0]
    },
    pelican: {
      n: 2, genre: 'turboprop', masse: 13000, masseAtt: 17000, envergure: 28.6, poussee0: 33000, puissance: 1780000, conso: 0.32, diametre: 3.97, freinage: 0.36, tempsTrain: 7, tempsVolets: 8,
      vitesses: { vref: 43.7, vs1: 36, vplane: 54, vne: 113, vfe: 69 }, reservoirs: { gauche: 2300, droite: 2300, centre: 0 }, depart: 1500, bras: 6, seuil: 350,
      disque: 21000, jante: 42000, fusible: 185, volets: true, rentrant: true, aileDegivree: true, givre: 0.025, cote: [0, 1],
      hydro: 'AB', transfert: 3, extincteurs: true, inverseurs: true
    },
    comete: {
      n: 2, genre: 'jet', masse: 62000, masseAtt: 65500, envergure: 34, poussee0: 110000, dosage: 0.74, conso: 0.0000105, diametre: 2, freinage: 0.38, tempsTrain: 9, tempsVolets: 14,
      vitesses: { vref: 69.5, vs1: 77, vplane: 105.5, vne: 180, vfe: 103 }, reservoirs: { gauche: 4500, droite: 4500, centre: 6000 }, depart: 6000, bras: 5.5, seuil: 700,
      disque: 140000, jante: 165000, fusible: 158, volets: true, rentrant: true, aileDegivree: true, givre: 0.012, cote: [0, 1],
      hydro: 'ABC', ligne: true, transfert: 6, vidange: 15, mini: 2500, extincteurs: true, inverseurs: true, apuConso: 0.031
    },
    zenith: {
      n: 4, genre: 'jet', masse: 270000, masseAtt: 285000, envergure: 64, poussee0: 240000, dosage: 0.89, conso: 0.0000098, diametre: 2.7, freinage: 0.36, tempsTrain: 13, tempsVolets: 20,
      vitesses: { vref: 74.6, vs1: 82.3, vplane: 117.3, vne: 185.2, vfe: 110.6 }, reservoirs: { gauche: 42000, droite: 42000, centre: 36000 }, depart: 40000, bras: 11, seuil: 2500,
      disque: 700000, jante: 830000, fusible: 158, volets: true, rentrant: true, aileDegivree: true, givre: 0.010, cote: [0, 0, 1, 1],
      hydro: 'ABC', ligne: true, transfert: 22, vidange: 45, mini: 12000, extincteurs: true, inverseurs: true, apuConso: 0.085
    }
  };

  /* la fiche de cet avion, complétée par celle du modèle de vol s’il est chargé */
  function fiche(id) {
    var B = FICHES[id], r = {}, k, V, t;
    if (!B) throw new Error('avion inconnu\u00a0: ' + id);
    for (k in B) r[k] = B[k];
    r.id = id; r.reservoirs = { gauche: B.reservoirs.gauche, droite: B.reservoirs.droite, centre: B.reservoirs.centre };
    V = GG.sim.vol && GG.sim.vol.AVIONS ? GG.sim.vol.AVIONS[id] : null;
    if (V) {
      r.masse = nb(V.masse, r.masse); r.envergure = nb(V.envergure, r.envergure); r.freinage = nb(V.freinage, r.freinage);
      r.tempsTrain = nb(V.tempsTrain, r.tempsTrain); r.tempsVolets = nb(V.tempsVolets, r.tempsVolets); r.vitesses = V.vitesses || r.vitesses;
      if (V.moteur) { r.poussee0 = nb(V.moteur.poussee0, r.poussee0); r.puissance = nb(V.moteur.puissance, r.puissance); r.conso = nb(V.moteur.conso, r.conso); r.dosage = nb(V.moteur.dosage, r.dosage); r.diametre = nb(V.moteur.diametre, r.diametre); }
      if (V.carburant) {
        r.depart = nb(V.carburant.depart, r.depart); t = r.reservoirs.gauche + r.reservoirs.droite + r.reservoirs.centre; k = nb(V.carburant.max, t) / t;
        r.reservoirs.gauche *= k; r.reservoirs.droite *= k; r.reservoirs.centre *= k;
      }
      r.roues = V.roues;
    }
    r.capacite = r.reservoirs.gauche + r.reservoirs.droite + r.reservoirs.centre;
    r.jet = r.genre === 'jet'; r.piston = r.genre === 'piston'; r.helice = !r.jet;
    return r;
  }

  /* ================================================================== le catalogue des pannes */

  var TOUS = ['cigale', 'mistral', 'pelican', 'comete', 'zenith'], GROS = ['pelican', 'comete', 'zenith'], LIGNE = ['comete', 'zenith'], PETITS = ['cigale', 'mistral'];
  var VOLETS = ['cigale', 'pelican', 'comete', 'zenith'];
  /*
   * gravite : 1 gêne, 3 sérieuse, 5 à traiter dans la minute. phases où elle a un sens : sol, decollage, vol, approche.
   * traitable : la procédure rétablit le système ; sinon elle met l’avion en sécurité et il faut se poser avec ce qui reste.
   */
  function P(nom, systeme, avions, gravite, options, phases, traitable, texte) {
    return { nom: nom, systeme: systeme, avions: avions, gravite: gravite, options: options, phases: phases, traitable: traitable, texte: texte };
  }
  var VOL = ['decollage', 'vol', 'approche'], PARTOUT = ['sol', 'decollage', 'vol', 'approche'];
  var CATALOGUE = {
    feu: P('Feu moteur', 'moteurs', TOUS, 5, ['moteur', 'gravite'], PARTOUT, false, 'Un moteur prend feu. Il faut l’isoler, puis percuter les extincteurs.'),
    extinction: P('Extinction d’un moteur', 'moteurs', TOUS, 3, ['moteur'], VOL, true, 'La flamme s’est éteinte. Le moteur est intact et peut repartir en vol.'),
    dommage: P('Moteur détruit', 'moteurs', TOUS, 4, ['moteur'], VOL, false, 'Des ailettes ont lâché\u00a0: fortes vibrations, plus de poussée. Il faut arrêter ce moteur.'),
    pompage: P('Pompage du compresseur', 'moteurs', LIGNE, 3, ['moteur', 'gravite'], VOL, true, 'L’air reflue dans le réacteur\u00a0: détonations et poussée qui saute. Réduire suffit souvent.'),
    huile: P('Fuite d’huile', 'moteurs', TOUS, 3, ['moteur', 'gravite'], VOL, false, 'L’huile s’échappe\u00a0: sans elle, le moteur se bloque en quelques minutes.'),
    vibrations: P('Vibrations moteur', 'moteurs', GROS, 2, ['moteur'], VOL, true, 'Une pale est abîmée. Moteur réduit, elle tiendra jusqu’à la piste.'),
    oiseaux: P('Collision avec des oiseaux', 'moteurs', TOUS, 4, ['moteur', 'gravite'], ['decollage', 'approche'], false, 'Un vol d’oiseaux traverse la trajectoire et les moteurs en font les frais.'),
    demarrageChaud: P('Démarrage trop chaud', 'moteurs', GROS, 2, ['moteur'], ['sol', 'vol'], true, 'Au prochain démarrage, la température s’emballera\u00a0: il faudra couper à temps.'),
    inverseur: P('Inverseur en panne', 'moteurs', GROS, 1, ['moteur'], ['vol', 'approche'], false, 'Un inverseur de poussée ne répondra pas à l’atterrissage.'),
    drapeau: P('Hélice qui ne se met pas en drapeau', 'moteurs', ['pelican'], 3, ['moteur'], VOL, true, 'Le moteur s’arrête et son hélice, restée à plat, freine l’avion comme un disque.'),
    magneto: P('Allumage défaillant', 'moteurs', PETITS, 2, ['cote'], VOL, true, 'Un des deux circuits d’allumage a des ratés\u00a0: le moteur tousse.'),
    carburateur: P('Givre au carburateur', 'moteurs', PETITS, 3, [], ['vol', 'approche'], true, 'De la glace se forme dans le carburateur et le moteur s’étouffe peu à peu.'),
    fuite: P('Fuite de carburant', 'carburant', VOLETS, 4, ['cote', 'gravite'], VOL, true, 'Un réservoir se vide bien plus vite que l’autre.'),
    pompeCarburant: P('Pompe à carburant en panne', 'carburant', TOUS, 2, ['cote'], VOL, true, 'Une pompe s’arrête\u00a0: le moteur de ce côté risque d’avoir soif.'),
    transfert: P('Réservoir central bloqué', 'carburant', LIGNE, 2, [], ['vol'], false, 'Le carburant du réservoir central ne peut plus être utilisé.'),
    generatrice: P('Alternateur en panne', 'electricite', TOUS, 2, ['moteur', 'gravite'], VOL, true, 'Un alternateur a disjoncté.'),
    electrique: P('Panne électrique totale', 'electricite', GROS, 4, ['gravite'], ['vol', 'approche'], false, 'Tous les alternateurs disjonctent. Il reste la batterie et l’éolienne de secours.'),
    apu: P('Groupe auxiliaire en panne', 'electricite', LIGNE, 1, [], PARTOUT, false, 'Le groupe auxiliaire de puissance ne démarre plus.'),
    fumee: P('Fumée dans l’avion', 'electricite', GROS, 4, ['gravite'], ['vol'], true, 'Une odeur de brûlé, puis de la fumée\u00a0: un équipement électrique surchauffe.'),
    hydraulique: P('Fuite hydraulique', 'hydraulique', GROS, 3, ['circuit'], VOL, false, 'Un des circuits hydrauliques se vide.'),
    hydrauliqueTotale: P('Plus de pression hydraulique', 'hydraulique', GROS, 5, [], ['vol'], false, 'Tous les circuits se vident\u00a0: les commandes deviennent lourdes et lentes.'),
    gouverne: P('Gouverne dure', 'commandes', TOUS, 3, ['axe', 'gravite'], ['vol', 'approche'], false, 'Une gouverne ne se braque plus qu’en partie.'),
    pressurisation: P('Régulateur de cabine en panne', 'air', LIGNE, 3, [], ['vol'], true, 'La cabine perd doucement sa pression.'),
    decompression: P('Décompression rapide', 'air', LIGNE, 5, ['gravite'], ['vol'], false, 'L’air de la cabine s’échappe d’un coup. Masques, puis descente.'),
    vitre: P('Pare-brise fêlé', 'air', TOUS, 3, [], ['vol'], false, 'Une fêlure traverse le pare-brise\u00a0: il faut soulager la vitre.'),
    degivrage: P('Dégivrage en panne', 'givre', GROS, 3, [], ['vol'], false, 'Les ailes ne sont plus réchauffées\u00a0: il faut quitter la zone givrante.'),
    sondes: P('Sondes de vitesse bouchées', 'givre', TOUS, 4, ['gravite'], ['vol'], true, 'Les sondes sont prises par la glace\u00a0: la vitesse affichée est fausse.'),
    trainBloque: P('Train bloqué', 'train', GROS, 3, [], ['approche'], true, 'Le train ne descend pas. Il reste la sortie de secours, par son propre poids.'),
    jambe: P('Une jambe de train ne sort pas', 'train', GROS, 4, ['cote'], ['approche'], false, 'Deux jambes sur trois sont verrouillées. Il faudra se poser ainsi.'),
    pneu: P('Pneu éclaté', 'train', TOUS, 2, ['cote'], ['sol', 'decollage'], false, 'Un pneu éclate au décollage\u00a0: l’atterrissage tirera d’un côté.'),
    freins: P('Freins affaiblis', 'train', TOUS, 3, ['gravite'], ['approche'], false, 'Les freins ne donnent plus qu’une partie de leur force.'),
    antipatinage: P('Antipatinage en panne', 'train', LIGNE, 2, [], ['approche'], false, 'Un freinage trop fort bloquerait les roues et ferait éclater les pneus.'),
    volets: P('Volets bloqués', 'volets', VOLETS, 3, ['gravite'], ['approche'], true, 'Les volets ne bougent plus.'),
    voletsDissym: P('Volets dissymétriques', 'volets', VOLETS, 4, ['cote'], ['approche'], false, 'Un volet s’est arrêté avant l’autre\u00a0: l’avion veut s’incliner.'),
    aerofreins: P('Aérofreins bloqués', 'volets', LIGNE, 2, [], ['vol', 'approche'], false, 'Les aérofreins ne sortiront plus\u00a0: descente et arrêt seront plus longs.')
  };

  /* ================================================================== un avion et ses circuits */

  var COTES = ['gauche', 'droite'], JAMBES = ['avant', 'gauche', 'droite'], CIRCUITS = ['A', 'B', 'C'], GENE = ['generatrice1', 'generatrice2', 'generatrice3', 'generatrice4'], RIEN = {};
  /* turbines et moteurs à pistons : démarreur (régime atteint, temps), seuil d’allumage, ralenti, montée en régime (%/s), températures */
  var GENRES = {
    jet: { demarreur: 28, tau: 8, seuil: 15, bon: 20, ralenti: 60, monte: 2.0, limiteDem: 725, limite: 925, froid: 430, chaud: 450, dem: 575, plafond: 8500 },
    turboprop: { demarreur: 20, tau: 5, seuil: 10, bon: 13, ralenti: 65, monte: 2.9, limiteDem: 800, limite: 840, froid: 540, chaud: 240, dem: 690, plafond: 7000 },
    piston: { demarreur: 12, tau: 0.5, seuil: 4, bon: 5, ralenti: 10, monte: 60, limiteDem: 9999, limite: 810, froid: 610, chaud: 130, dem: 500, plafond: 5000 }
  };

  function creer(id, o) {
    o = o || {};
    var F = fiche(id), N = F.n, Z = GENRES[F.genre], i, j;
    var depart = o.depart === 'froid' || o.depart === 'pret' ? o.depart : 'vol', froid = depart === 'froid';

    /* ---------- ce que l’on voit ---------- */
    var e = {
      temps: 0, moteurs: [],
      carburant: { gauche: 0, droite: 0, centre: 0, total: 0, utilisable: 0, debit: 0, desequilibre: 0, autonomie: 0, fuite: 0, vidange: false, transfert: 0, intercom: false },
      elec: { alternatif: 0, essentiel: 0, continu: 0, batterie: 1, courant: 0, generatrices: [], apu: false, eolienne: 0, deleste: false, ecrans: 1 },
      hydro: { A: { pression: 0, quantite: 1 }, B: { pression: 0, quantite: 1 }, C: { pression: 0, quantite: 1 } },
      apu: { phase: 'arret', marche: false, n: 0, egt: 15 },
      cabine: { altitude: 0, diff: 0, vz: 0, tombes: false, masques: false, oxygene: 1, lucidite: 1, fumee: 0, vitre: 0, securite: false },
      freins: { temperature: [15, 15], jante: [15, 15], accumulateur: 1, autofrein: 0, antipatinage: !!F.ligne },
      train: { jambes: [1, 1, 1], pneus: [1, 1, 1], secours: false, bloque: false },
      volets: { position: 0, bloque: false, asymetrie: 0 },
      givre: { ailes: 0, moteurs: 0, sondes: 0, masse: 0, conditions: 0 },
      anemo: { vitesse: 0, altitude: 0, vz: 0, fiable: true }
    };
    /* ---------- ce que le vol en lit ---------- */
    var E = {
      moteurs: [], volets: { max: 1, fige: false, asymetrie: 0, vitesse: 1 },
      train: { jambes: [1, 1, 1], bloque: false, secours: false, roule: [0, 0, 0], freins: [1, 1, 1] },
      freins: 1, freinAuto: 0, gouvernes: { tangage: 1, roulis: 1, lacet: 1, lenteur: 0 }, aerofreins: 1, inverseurs: [],
      portance: 1, trainee: 0, masse: 0, carburant: 0, balourd: 0
    };
    /* ---------- ce qui reste caché (données simples : tout se recopie en texte pour les points de passage) ---------- */
    var I = {
      t: 0, reste: 0, lent: 0, alea: (nb(o.graine, 7) >>> 0) || 1, depart: depart, dem: borne(nb(o.demarrage, 1), 0.2, 20), adopte: o.carburant === undefined, enVol: depart === 'vol', tVol: 0,
      m: [], genHS: [], genDur: [], busHS: false, apuHS: false, tEolienne: 0, eolienne: false, tNoir: 0,
      hyd: { A: { fuite: 0, pompe: true }, B: { fuite: 0, pompe: true }, C: { fuite: 0, pompe: true } },
      pompe: { gauche: !froid, droite: !froid, centre: !froid, secours: false }, pompeHS: { gauche: false, droite: false, centre: false }, centreBloque: false, reservoir: 'deux', dispo: [true, true], gravite: false,
      tSoif: [0, 0], fuite: null, brule: 0, repandu: 0, vidange: 0, debit: [0, 0], soif60: 0,
      c: { batterie: !froid, delestage: false, 'degivrage.ailes': false, 'degivrage.moteurs': false, 'degivrage.sondes': false, 'sonde.secours': false, pressurisation: 'auto', 'volets.secours': false, rechauffe: false, magnetos: 'deux', cabine: false, detresse: false },
      cabine: { regulateur: false, trou: 0, t: 0 }, tVitre: 0, vitreFinie: false,
      fumee: null, tFumee: 0, tOxygene: 900,
      ailesHS: false, sonde: { hs: false, glace2: 0, dur: false, v0: 0, a0: 0, pris: false, t: 0, chute: 1 },
      trainHS: false, jambeHS: [false, false, false], tTrain: 0, voletsHS: 0, asym: 0, aeroHS: false, freinsHS: 1, patinHS: false, tBloque: [0, 0], creve: [0, 0, 0],
      auto: 0, autoArme: false, vAvant: 0, decel: 0, carbu: false, glaceCarbu: 0, magneto: null, gouv: { tangage: 1, roulis: 1, lacet: 1 }, structure: 0,
      ordres: {}, tOrdre: {}, refus: {}, feuVu: false, procs: {}, energie: [0, 0]
    };
    for (i = 0; i < N; i++) {
      e.moteurs.push({
        n1: 0, n2: 0, egt: 15, huile: 0, huileTemp: 15, vibration: 0, debit: 0, feu: false, force: 0, marche: !froid, phase: froid ? 'arret' : 'marche',
        robinet: !froid, demarreur: false, gaz: 1, isole: false, extincteurs: [!!F.extincteurs, !!F.extincteurs], drapeau: 0, hs: false, pompage: false
      });
      I.m.push({
        allume: !froid, u: 0.03, soif: 0, tAllume: 0, chaud: false, panneChaud: false, tChaud: 0, sante: 1, cause: froid ? 'robinet' : null, reprise: 0, r: 0,
        feu: 0, tFeu: 0, besoin: 1, percute: 0, agent: 0, tPercute: -99, brule: 0, aBrule: false, nourri: true,
        huileQ: 1, fuiteHuile: 0, tSec: 0, vib: 0, tVib: 0, pompe: false, tPompe: 0, tBruit: 0, calme: 0, recule: 1, tRecule: 0, tOuvert: 0, bloque: false, tLimite: 0, drapeauVeut: 0, drapeauHS: false, invHS: false, tArret: 0, aPompe: false, poussee: 1
      });
      I.genHS.push(false); I.genDur.push(false); e.elec.generatrices.push(!froid);
      I.c['generatrice' + (i + 1)] = true;
      E.moteurs.push({ marche: !froid, gaz: 1, poussee: 1, trainee: 0, depart: 0 }); E.inverseurs.push(true);
    }
    var s = { id: id, etat: e, effets: E, pannes: [], alertes: [], alarme: null, procedures: [], evenements: [], refus: null, attente: null, perte: null };

    /* le vol, lu une fois par image */
    var L = { alt: 0, haut: 0, relief: 0, vv: 0, vi: 0, vz: 0, vsol: 0, gaz: 0, sol: false, eau: false, volets: 0, vCons: 0, train: 1, levier: true, freins: 0, aero: 0, inv: false, masse: F.masse, casse: false, ext: 15, givrage: 0, pluie: 0, r: [0, 0, 0, 0], appui: [0, 0, 0], sig: 1, delta: 1, theta: 1 };

    function alea() {
      var a = I.alea = (I.alea + 0x6D2B79F5) >>> 0, t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function ev(t, cle, val, cle2, val2) { if (s.evenements.length < 60) { var x = { t: t }; if (cle) x[cle] = val; if (cle2) x[cle2] = val2; s.evenements.push(x); } }
    function dire(txt) { ev('voix', 'texte', txt); }
    function num(k) { return N > 1 ? 'moteur' + ESP + (k + 1) : 'moteur'; }

    /* ailes d’abord, réservoir central ensuite ; le central se vide le premier */
    function remplir(kg) {
      var c = e.carburant, R = F.reservoirs, aile = min(kg, R.gauche + R.droite), p = R.gauche + R.droite ? R.gauche / (R.gauche + R.droite) : 0;
      c.gauche = aile * p; c.droite = aile * (1 - p); c.centre = min(R.centre, kg - aile);
      c.total = c.gauche + c.droite + c.centre; E.carburant = c.total;
    }
    remplir(borne(nb(o.carburant, F.depart), 0, F.capacite));

    function lireVol(a, m) {
      var c = a.commandes || (a._ && a._.c) || RIEN, k, q, t;
      L.alt = nb(a.altitude, nb(a.y, 0)); L.haut = max(0, nb(a.hauteur, L.alt)); L.vv = borne(nb(a.vv, nb(a.vi, 0)), 0, 400); L.vi = borne(nb(a.vi, L.vv), 0, 400);
      L.vz = borne(nb(a.vz, 0), -200, 200); L.vsol = borne(nb(a.vsol, L.vv), 0, 400); L.gaz = borne(nb(a.gaz, 0), 0, 1); L.sol = !!a.auSol; L.eau = !!a.flotte && !L.sol; L.volets = borne(nb(a.volets, 0), 0, 1); L.vCons = borne(nb(c.volets, L.volets), 0, 1);
      L.train = F.rentrant ? borne(nb(a.train, 1), 0, 1) : 1; L.levier = c.train === undefined || c.train === null ? L.train > 0.5 : !!c.train;
      L.freins = borne(nb(a.freins, nb(c.freins, 0)), 0, 1); L.aero = borne(nb(a.aerofreins, nb(c.aerofreins, 0)), 0, 1); L.inv = !!(c.inverse || c.inverseurs);
      L.masse = max(100, nb(a.masse, F.masse)); L.casse = !!a.casse;
      m = m || RIEN;
      L.relief = max(0, L.alt - L.haut, nb(m.relief, 0));
      L.ext = borne(nb(m.exterieur, 15 - 0.0065 * L.alt), -90, 60); L.givrage = borne(nb(m.givrage, 0), 0, 1); L.pluie = borne(nb(m.pluie, 0), 0, 1); L.amerrir = !!m.amerrir;
      L.delta = pression(L.alt) / 1.01325; L.sig = densite(L.alt) / RHO0; L.theta = max(0.6, 1 - 2.25577e-5 * L.alt);
      for (k = 0; k < N; k++) L.r[k] = borne(nb(a.regimes ? a.regimes[k] : undefined, nb(a.regime, 0)), 0, 1.3);
      /* part du poids portée par chaque côté du train principal (1 = à l’arrêt) */
      L.appui[1] = L.appui[2] = 0;
      if (L.sol) {
        if (a.roues && F.roues && a.roues.length === F.roues.length) {
          var n1 = 0, n2 = 0;
          for (k = 0; k < a.roues.length; k++) {
            q = F.roues[k]; if (!q.frein) continue;
            t = a.roues[k].contact ? borne(a.roues[k].tasse / q.ecrase, 0, 2) : 0;
            if (q.x < 0) { L.appui[1] += t; n1++; } else { L.appui[2] += t; n2++; }
          }
          L.appui[1] /= n1 || 1; L.appui[2] /= n2 || 1;
        } else L.appui[1] = L.appui[2] = 1;
      }
    }

    /* ================================================================ moteurs */

    function eteindre(k, cause) {
      var m = e.moteurs[k], q = I.m[k];
      q.allume = false; q.tAllume = 0; q.cause = cause; q.chaud = false; q.pompe = false; m.pompage = false; q.tArret = I.t;
      if (cause === 'soif') q.reprise = 12;                                  /* l’allumage automatique guette le retour du carburant */
      if (m.marche) { m.marche = false; ev('moteur-arrete', 'moteur', k + 1); }
    }
    function detruire(k, bloque) {
      var m = e.moteurs[k], q = I.m[k];
      if (m.hs) return;
      m.hs = true; q.sante = 0; q.bloque = !!bloque; eteindre(k, 'dommage'); q.tOuvert = 0; q.vib = 8;
      ev('dommage', 'moteur', k + 1);
    }
    function airDispo(k) {
      var j;
      if (!F.jet) return e.elec.continu > 20;
      if (e.elec.continu < 18) return false;
      if (e.apu.marche) return true;
      for (j = 0; j < N; j++) if (j !== k && e.moteurs[j].marche && e.moteurs[j].n2 > 55) return true;
      return false;
    }
    function moulinet(k) {
      var m = e.moteurs[k], q = I.m[k];
      if (q.bloque) return 0;
      return F.jet ? min(28, 0.13 * L.vv) : F.piston ? 100 * L.r[k] : min(8, 0.07 * L.vv) * (1 - m.drapeau);
    }
    function tourneAuVent(k) { return F.jet && moulinet(k) > Z.seuil + 0.6; }       /* assez vite pour s’allumer sans démarreur */
    /* un moteur qu’il vaut mieux ne pas relancer, et pourquoi */
    function interdit(k) {
      var m = e.moteurs[k], q = I.m[k];
      return m.hs ? 'dommage' : q.feu > 0 || q.aBrule ? 'feu' : q.fuiteHuile > 0 || q.huileQ < 0.55 ? 'huile' : I.fuite && I.fuite.moteur === k ? 'fuite' : q.vib > 3 ? 'vibrations' : null;
    }

    /* un moteur sans huile s’use d’autant plus vite qu’il force : il se bloque quand le total atteint 60 */
    function usure(u) { return 0.1 + 1.1 * u * u * u; }

    function moteur(k, h) {
      var m = e.moteurs[k], q = I.m[k], hd = h * I.dem, ouvert = m.robinet && !m.isole, gaz = min(L.gaz, m.gaz), but, tau, x, tegt, ch = 0, aide;

      /* ---------- la flamme ---------- */
      if (ouvert && !I.dispo[F.cote[k]]) q.soif += h; else q.soif = 0;
      if (q.allume && (!ouvert || q.soif > 1.5)) eteindre(k, ouvert ? 'soif' : 'robinet');
      if (m.demarreur && (m.hs || m.isole || (!airDispo(k) && !tourneAuVent(k)) || (F.piston && !ouvert && L.vv < 5))) m.demarreur = false;
      if (q.reprise > 0) q.reprise -= h;
      if (!q.allume && ouvert && !m.hs && I.dispo[F.cote[k]] && (m.demarreur || q.reprise > 0 || (F.piston && q.cause !== 'glace' && (q.cause !== 'panne' || I.pompe.secours))) && m.n2 > Z.seuil * 0.4 && (L.alt < Z.plafond || L.sol) && !(F.piston && I.glaceCarbu > 0.6)) {
        q.tAllume += hd;
        if (q.tAllume > 1.2) {
          q.allume = true; q.tAllume = 0; q.reprise = 0; q.tChaud = 0;
          q.chaud = !F.piston && (m.n2 < Z.seuil || q.panneChaud) && m.n2 < 45; q.panneChaud = false;
        }
      } else q.tAllume = 0;

      /* ---------- la rotation ---------- */
      if (m.marche) {
        if (F.jet) {
          x = borne((L.r[k] - 0.22) / 0.78, 0, 1.1); ch = pow(x, 1 / 0.62); q.u = ch;
          but = (22 + 74 * x) * (0.6 + 0.4 * q.sante); m.n1 += (max(20, but) - m.n1) * min(1, h / 0.25);
          m.n2 += (Z.ralenti + 38 * pow(borne((m.n1 - 22) / 74, 0, 1.1), 0.6) - m.n2) * min(1, h / 0.35);
        } else {
          q.u += (0.03 + 0.97 * gaz - q.u) * min(1, h / (F.piston ? 0.4 : 1.1)); ch = q.u;
          m.n1 += (100 * L.r[k] - m.n1) * min(1, h / 0.3);
          m.n2 += ((F.piston ? 100 * L.r[k] : Z.ralenti + 35 * sqrt(ch)) - m.n2) * min(1, h / 0.4);
        }
      } else if (q.allume) {
        aide = m.demarreur || m.n2 > 45 || tourneAuVent(k);
        if (!aide && !F.piston) q.chaud = true;                             /* démarreur lâché trop tôt : il traîne et il chauffe */
        m.n2 += hd * (q.chaud ? 0.8 : Z.monte);
        x = borne((m.n2 - Z.bon) / (Z.ralenti - Z.bon), 0, 1);
        m.n1 = max(m.n1, (F.jet ? 21 : 55) * pow(x, F.jet ? 1.2 : 2));
        if (F.jet && m.n2 > 50) m.demarreur = false;
        if (m.n2 >= Z.ralenti) {
          m.marche = true; m.demarreur = false; q.chaud = false; q.cause = null; q.u = 0.03; q.drapeauVeut = 0; q.calme = 0; ev('demarre', 'moteur', k + 1);
        }
      } else {
        but = moulinet(k); tau = q.bloque ? 1.2 : 9;
        if (m.demarreur && airDispo(k) && Z.demarreur > but) { but = Z.demarreur; tau = Z.tau; x = hd; } else x = h;
        m.n2 += (but - m.n2) * min(1, (but > m.n2 ? x : h) / tau);
        but = F.jet ? (q.bloque ? 0 : min(30, 0.15 * L.vv)) : F.piston ? 100 * L.r[k] : 100 * L.r[k] * (1 - m.drapeau);
        m.n1 += (but - m.n1) * min(1, h / (F.jet ? 7 : 1.5)); q.u = 0;
      }
      m.phase = m.marche ? 'marche' : q.allume ? 'allumage' : m.demarreur ? 'demarreur' : m.n2 > 4 && L.vv > 25 ? 'moulinet' : 'arret';

      /* ---------- température des gaz ---------- */
      if (m.marche) tegt = Z.froid + Z.chaud * pow(ch, 0.9) * (F.jet ? 0.55 + 0.45 * L.theta : 1) + (1 - q.sante) * 160 + (q.pompe ? min(320, 60 + 7 * q.tPompe) : 0) + min(60, max(0, L.ext - 15) * 2);
      else if (q.allume) tegt = q.chaud ? Z.limiteDem + 210 : m.n2 < Z.ralenti * 0.78 ? Z.dem : Z.froid + 40;
      else tegt = L.ext;
      m.egt += (tegt - m.egt) * min(1, h / (q.allume ? (m.marche ? 2.5 : q.chaud ? 5 : 3) : 18 + 60 * (1 - min(1, m.n2 / 20))));
      if (!m.marche && q.allume && m.egt > Z.limiteDem) {
        q.tChaud += h;
        if (q.tChaud > 10 && q.sante > 0.7) { q.sante = 0.7; ev('dommage', 'moteur', k + 1); }
        if (q.tChaud > 24) detruire(k, false);
      }
      if (m.marche && m.egt > Z.limite) { q.tLimite += h; if (q.tLimite > 25) q.sante = max(0.4, q.sante - h * 0.01); } else q.tLimite = max(0, q.tLimite - h);

      /* ---------- huile ---------- */
      if (q.fuiteHuile > 0 && m.n2 > 10) q.huileQ = max(0, q.huileQ - q.fuiteHuile * h * (0.35 + 0.65 * ch));
      x = (F.piston ? 4.4 * min(1, m.n1 / 28) : 0.7 + 3.1 * m.n2 / 100) * (m.n2 > 5 ? 1 : 0);
      m.huile += (x * borne((q.huileQ - 0.04) / 0.22, 0, 1) - m.huile) * min(1, h / 0.6);
      m.huileTemp += ((m.marche ? 82 + 34 * ch + 70 * (1 - q.huileQ) : L.ext) - m.huileTemp) * min(1, h / (m.marche ? 45 : 240));
      if (m.marche && m.huile < 0.4 * x) { q.tSec += h * usure(ch); if (q.tSec > 60) detruire(k, true); }

      /* ---------- pompage : l’air reflue, le réacteur tousse ---------- */
      if (q.pompe && m.marche) {
        q.tPompe += h; q.tBruit -= h;
        if (q.tBruit <= 0) { q.tBruit = 1.1 + 0.5 * alea(); ev('pompage', 'moteur', k + 1); }
        if (gaz < 0.12) { q.calme += h; if (q.calme > 4) { q.pompe = false; q.tPompe = 0; } } else q.calme = 0;
        if (q.tPompe > 55) detruire(k, false);
      } else if (m.marche && q.recule < 1 && gaz > q.recule + 0.05) { q.tRecule += h; if (q.tRecule > 2.5) { q.pompe = q.aPompe = true; q.tPompe = 0; q.tBruit = 0; q.calme = 0; q.tRecule = 0; } } else q.tRecule = 0;
      m.pompage = q.pompe; if (q.aPompe && !q.pompe && m.gaz > 0.25) q.aPompe = false;

      /* ---------- vibrations ---------- */
      x = m.marche ? 0.4 + 0.5 * ch + q.vib * (0.3 + 0.7 * m.n1 / 95) + 4 * e.givre.moteurs * e.givre.moteurs + (q.pompe ? 3 : 0) : m.hs && ouvert ? 7 : q.vib * m.n1 / 95;
      if (F.piston && I.magneto && m.marche) x += I.c.magnetos === 'deux' ? 4 : I.c.magnetos === I.magneto ? 6 : 0.3;
      m.vibration += (borne(x, 0, 10) - m.vibration) * min(1, h / 0.7);
      if (q.vib > 3 && m.marche && m.n1 > 62) { q.tVib += h; if (q.tVib > 170) detruire(k, false); }
      if (m.hs && ouvert && !q.aBrule && q.feu <= 0) { q.tOuvert += h; if (q.tOuvert > 70) allumerFeu(k, 1); }

      /* ---------- givre ---------- */
      if (m.marche && e.givre.moteurs > 0.9 + 0.02 * k) eteindre(k, 'givre');
      if (F.piston && m.marche && I.glaceCarbu > 0.97) eteindre(k, 'glace');

      feu(k, h);

      /* ---------- hélice en drapeau ---------- */
      if (F.genre === 'turboprop') {
        if (!m.marche && !q.allume && !m.demarreur && !q.drapeauHS) q.drapeauVeut = 1;      /* mise en drapeau automatique */
        m.drapeau = vers(m.drapeau, m.marche || q.allume ? 0 : q.drapeauVeut, h / 4);
      }

      /* ---------- carburant consommé : comme un vrai réacteur, moins en altitude ---------- */
      if (F.jet) { x = min(0.9, L.vv / 335); x = F.conso * F.poussee0 * (0.067 + ch * (F.dosage + (1 - F.dosage) * ch * ch * ch)) * L.delta * pow(1 + 0.2 * x * x, 3.5) * sqrt(L.theta); }
      else x = F.puissance * F.conso / 3.6e6 * max(0.04, q.u * (F.piston ? max(0.1, 1.13 * L.sig - 0.13) : min(1, pow(L.sig, 0.7) * 1.06)));
      m.debit = q.allume ? 3600 * (m.marche ? x : 0.25 * (F.jet ? F.conso * F.poussee0 * 0.067 : F.puissance * F.conso / 3.6e6 * 0.15)) : 0;

      /* ---------- ce que le vol en retient ---------- */
      x = 1;
      if (q.sante < 1) x *= q.sante;
      if (q.pompe) x *= 0.45 + 0.25 * Math.sin(I.t * 9 + k);
      if (e.givre.moteurs > 0.02) x *= 1 - 0.35 * e.givre.moteurs;
      if (F.ligne && I.c['degivrage.ailes'] && !I.ailesHS) x *= 0.97;
      if (F.piston) {
        if (I.glaceCarbu > 0.02) x *= 1 - 0.8 * I.glaceCarbu;
        if (I.c.rechauffe) x *= 0.93;
        if (I.magneto) x *= I.c.magnetos === 'deux' ? 0.80 : I.c.magnetos === I.magneto ? 0.35 : 0.95; else if (I.c.magnetos !== 'deux') x *= 0.96;
      }
      if (q.huileQ < 0.1) x *= 0.9;
      if (N > 1 && gaz > 0.95 && L.vv > 30 && autreArrete(k)) x *= 1.05;           /* réserve de poussée automatique quand un voisin s’arrête */
      if (!m.marche) x = 0;
      q.poussee = x < q.poussee ? max(x, q.poussee - h / 0.8) : min(x, q.poussee + h / 2);
      var M = E.moteurs[k];
      M.marche = m.marche; M.gaz = m.gaz; M.poussee = q.poussee; M.depart = F.jet && q.allume && !m.marche ? m.n1 / 100 : 0;
      x = m.marche ? 0 : F.jet ? (q.bloque ? 1 : 0.4) : F.piston ? (q.bloque ? 0.4 : 0) : 1 - m.drapeau;
      M.trainee = vers(M.trainee, x, h / 2);
    }
    function autreArrete(k) { for (var j = 0; j < N; j++) if (j !== k && !e.moteurs[j].marche) return true; return false; }

    /* ---------- incendie : il se nourrit du carburant ; isolé, il couve ; l’agent des extincteurs l’étouffe ---------- */
    function allumerFeu(k, besoin) {
      var q = I.m[k];
      if (q.feu > 0 || q.aBrule) return;
      q.feu = 0.25; q.tFeu = 0; q.besoin = besoin; q.percute = 0; q.agent = 0; q.aBrule = true;
    }
    function feu(k, h) {
      var m = e.moteurs[k], q = I.m[k];
      if (q.feu <= 0) { m.feu = false; m.force = 0; return; }
      q.tFeu += h; q.nourri = m.robinet && !m.isole; q.agent *= exp(-h / 9);
      if (!m.feu && q.tFeu > 2.5) { m.feu = true; ev('feu', 'moteur', k + 1); }
      if (q.nourri) q.feu = min(1, q.feu + h / 70);
      else if (F.piston) q.feu -= h / 14;                                      /* plus d’essence : le vent de la course le souffle */
      else if (q.agent > 0.15) q.feu = max(q.percute >= q.besoin ? 0 : 0.15, q.feu - h / 11);
      else if (q.percute < q.besoin && q.tPercute + 150 > I.t || q.percute === 0) q.feu += (0.45 - q.feu) * h / 20;
      else q.feu -= h / 90;                                                      /* bouteilles vides, moteur isolé : il finit par s’éteindre */
      q.brule += h * q.feu * (q.nourri ? 1 : 0.12);
      if (q.brule > 28 && !m.hs) detruire(k, false);
      if (q.brule > 95 && I.structure === 0) {                                  /* le feu sort de la nacelle : l’aile souffre, un circuit lâche */
        I.structure = 1; if (F.hydro) I.hyd[F.cote[k] ? 'B' : 'A'].fuite = 0.02;
      }
      if (q.brule > 165) perdre(N > 1 ? 'Le feu a gagné l’aile' : 'Le feu a gagné la cabine');
      if (q.feu <= 0) { q.feu = 0; m.feu = false; ev('feu-eteint', 'moteur', k + 1); ev('eteint', 'moteur', k + 1); dire('Feu éteint, ' + num(k)); }
      m.force = q.feu;
    }
    function perdre(cause) { if (s.perte) return; s.perte = cause; ev('perdu', 'cause', cause); }

    /* ================================================================ carburant */

    function tirer(t, q) { var c = e.carburant, x = min(q, c[t]); c[t] -= x; return x; }
    function pompeOK(t) {
      if (F.piston) return e.carburant[t] > 0;
      return I.pompe[t] && !I.pompeHS[t] && e.carburant[t] > 0 && (t === 'centre' ? e.elec.alternatif > 80 : e.elec.continu > 18);
    }
    function carburant(h) {
      var c = e.carburant, k, q, eu, r, avant, moi, autre;
      I.debit[0] = I.debit[1] = 0; q = 0;
      for (k = 0; k < N; k++) { I.debit[F.cote[k]] += e.moteurs[k].debit / 3600; q += e.moteurs[k].debit; }
      c.debit = q + (e.apu.phase !== 'arret' && F.apuConso ? F.apuConso * 3600 : 0);
      I.gravite = false;
      if (F.piston) {
        /* moteur à pistons : une pompe mécanique, une pompe électrique de secours, un sélecteur de réservoir */
        q = I.debit[0] * h; r = !I.pompeHS.gauche || (I.pompe.secours && e.elec.continu > 18); eu = 0;
        if (r && q >= 0) {
          if (!F.reservoirs.gauche) eu = tirer('centre', q);
          else {
            if (I.reservoir !== 'droite') eu += tirer('gauche', I.reservoir === 'gauche' ? q : q / 2);
            if (I.reservoir !== 'gauche') eu += tirer('droite', q - (I.reservoir === 'droite' ? 0 : eu));
            if (I.reservoir === 'deux' && eu < q) eu += tirer('gauche', q - eu);
          }
        }
        I.brule += eu;
        I.dispo[0] = I.dispo[1] = r && (!F.reservoirs.gauche ? c.centre > 0 : (I.reservoir !== 'droite' && c.gauche > 0) || (I.reservoir !== 'gauche' && c.droite > 0));
      } else {
        for (k = 0; k < 2; k++) {
          moi = COTES[k]; autre = COTES[1 - k]; q = I.debit[k] * h; eu = 0;
          r = F.ligne && pompeOK('centre') && !I.centreBloque;
          if (r) eu += tirer('centre', q);
          if (pompeOK(moi)) { r = true; if (eu < q) eu += tirer(moi, q - eu); }
          if (c.intercom && pompeOK(autre)) { r = true; if (eu < q) eu += tirer(autre, q - eu); }
          if (r) I.tSoif[k] = 0;
          else if (c[moi] > 0) {                                               /* par simple gravité : durablement seulement assez bas, une minute plus haut */
            I.gravite = true; I.tSoif[k] = L.alt < 4500 || L.sol ? 0 : I.tSoif[k] + h;
            if (I.tSoif[k] < 55) { r = true; eu += tirer(moi, q - eu); }
          }
          I.dispo[k] = r; I.brule += eu;
        }
        if (e.apu.phase !== 'arret' && F.apuConso) { q = F.apuConso * h; eu = tirer('gauche', q); if (eu < q) eu += tirer('centre', q - eu); if (eu < q) eu += tirer('droite', q - eu); I.brule += eu; }
      }
      /* fuite : sur la tuyauterie d’un moteur (le robinet l’arrête) ou au réservoir */
      c.fuite = 0;
      if (I.fuite) {
        k = I.fuite.moteur;
        if (k < 0 || (e.moteurs[k].robinet && !e.moteurs[k].isole)) {
          q = I.fuite.taux * h; avant = c.total;
          eu = tirer(I.fuite.cote, c.intercom && k >= 0 ? q / 2 : q);
          if (c.intercom && k >= 0) eu += tirer(I.fuite.cote === 'gauche' ? 'droite' : 'gauche', q / 2);
          I.repandu += eu; I.fuite.perdu += eu; c.fuite = eu / h;
        }
      }
      if (c.transfert) {
        moi = c.transfert > 0 ? 'gauche' : 'droite'; autre = c.transfert > 0 ? 'droite' : 'gauche';
        if (e.elec.alternatif < 80 && F.ligne || e.elec.continu < 18 || c[moi] <= 0 || c[autre] >= F.reservoirs[autre] || (c.droite - c.gauche) * c.transfert > -F.seuil * 0.04) c.transfert = 0;
        else c[autre] += tirer(moi, min(F.transfert * h, F.reservoirs[autre] - c[autre]));
      }
      if (c.vidange) {
        if (L.sol || e.elec.alternatif < 80 || c.total <= F.mini || L.haut < 150) { c.vidange = false; ev('vidange', 'actif', false); }
        else { q = F.vidange * h; eu = tirer('centre', q); if (eu < q) { r = (q - eu) / 2; eu += tirer('gauche', r); eu += tirer('droite', r); } I.vidange += eu; }
      }
      c.total = c.gauche + c.droite + c.centre;
      c.utilisable = c.total - (I.centreBloque || (F.ligne && !I.pompe.centre) ? c.centre : 0);
      c.desequilibre = F.reservoirs.gauche ? c.droite - c.gauche : 0;
      q = c.debit / 3600 + c.fuite; c.autonomie = q > 1e-6 ? min(359999, c.utilisable / q) : 359999;
      I.soif60 = I.soif60 > 0 ? I.soif60 + (q - I.soif60) * min(1, h / 60) : q;      // sur une minute : une remise de gaz n’allume pas l’alerte
    }

    /* ================================================================ électricité et groupe auxiliaire */

    function electricite(h) {
      var x = e.elec, k, n = 0, m, src, u, rat, t;
      for (k = 0; k < N; k++) {
        m = e.moteurs[k]; u = I.c[GENE[k]] && !I.genHS[k] && !I.busHS && !m.isole && m.marche && (F.piston ? m.n1 > 24 : m.n2 > 52);
        x.generatrices[k] = !!u; if (u) n++;
      }
      x.apu = !!F.ligne && e.apu.marche && !I.busHS;
      src = n + (x.apu ? 1 : 0);
      x.alternatif = src > 0 ? 115 : 0;
      /* éolienne de secours : elle sort seule si tout s’éteint en vol, ou à la main */
      if (F.ligne) {
        if (!src && !L.sol && L.vi > 50) { I.tEolienne += h; if (I.tEolienne > 14 && !I.eolienne) { I.eolienne = true; ev('eolienne'); } } else I.tEolienne = 0;
        x.eolienne = vers(x.eolienne, I.eolienne ? 1 : 0, h / 2.5);
      }
      rat = x.eolienne > 0.95 ? lisse(42, 62, L.vi) : 0;
      x.essentiel = src > 0 ? 115 : rat > 0.05 ? 96 + 16 * rat : 0;
      x.deleste = !!I.c.delestage || (F.ligne ? src < 2 : F.piston ? false : src < 1);
      /* batterie : vidée en 12 à 25 min sans délestage, trois fois plus lentement avec */
      if (x.essentiel > 80) { x.batterie = min(1, x.batterie + h / 900); x.courant = x.batterie < 0.99 ? 25 : 2; x.continu += (28 - x.continu) * min(1, h / 0.3); }
      else if (I.c.batterie && x.batterie > 0) {
        t = (F.piston ? 1500 : F.ligne ? 780 : 960) * (I.c.delestage ? 3.2 : 1); x.batterie = max(0, x.batterie - h / t); x.courant = -(I.c.delestage ? 18 : 60);
        x.continu += (21 + 4.2 * sqrt(x.batterie) - x.continu) * min(1, h / 0.3);
      } else { x.continu = vers(x.continu, 0, h * 60); x.courant = 0; }
      for (k = 0; k < N; k++) if (!F.jet && e.moteurs[k].demarreur && x.essentiel < 80) x.batterie = max(0, x.batterie - h * 0.0035);
      u = F.ligne ? (x.alternatif ? 1 : x.essentiel > 80 || x.continu > 19 ? 0.5 : 0) : x.continu > 19 ? 1 : 0;
      if (u === 0 && x.ecrans > 0 && I.enVol && !L.sol) ev('noir');
      x.ecrans = u;

      var a = e.apu;
      if (F.ligne) {
        if (a.phase === 'demarrage') {
          if (x.continu < 17 || I.apuHS || e.carburant.total <= 0) a.phase = 'arret';
          else { a.n = min(100, a.n + h * I.dem * 100 / 32); a.egt += ((a.n < 70 ? 640 : 420) - a.egt) * min(1, h * I.dem / 4); if (a.n >= 99.5) { a.phase = 'marche'; a.marche = true; } }
        } else if (a.phase === 'marche') { a.egt += (400 - a.egt) * min(1, h / 6); a.n = 100; if (I.apuHS || e.carburant.total <= 0) { a.phase = 'arret'; a.marche = false; } }
        if (a.phase === 'arret') { a.marche = false; a.n = max(0, a.n - h * 6); a.egt += (L.ext - a.egt) * min(1, h / 60); }
      }

      /* fumée : un équipement surchauffe tant qu’il est sous tension */
      if (I.fumee) {
        u = I.fumee === 'confort' ? !x.deleste || (!I.c.delestage && src > 0) : x.generatrices[I.fumee - 1];
        if (u) {
          I.tFumee += h; e.cabine.fumee = min(1, e.cabine.fumee + h / 80);
          if (I.tFumee > 190) { I.busHS = true; I.fumee = null; for (k = 0; k < N; k++) { I.genHS[k] = true; I.genDur[k] = true; } }
        } else if (I.tFumee > 0) { I.tFumee = max(0, I.tFumee - h); }
      }
      if (!I.fumee || !u) e.cabine.fumee = max(0, e.cabine.fumee - h / 70);
    }

    /* ================================================================ hydraulique */

    function sourceHydro(X) {
      var k;
      if (X === 'C') return e.elec.essentiel > 80;
      for (k = 0; k < N; k++) if (F.cote[k] === (X === 'A' ? 0 : 1) && e.moteurs[k].marche && !e.moteurs[k].isole) return true;
      return false;
    }
    function hydraulique(h) {
      var k, X, c, p, but, pa = e.hydro.A.pression, pb = e.hydro.B.pression;
      if (!F.hydro) return;
      for (k = 0; k < F.hydro.length; k++) {
        X = CIRCUITS[k]; c = e.hydro[X]; p = I.hyd[X];
        if (p.fuite > 0 && c.pression > 20) c.quantite = max(0, c.quantite - p.fuite * h * (0.3 + 0.7 * c.pression / 207));
        but = !p.pompe || c.quantite <= 0.06 ? 0 : sourceHydro(X) ? 207 : X === 'A' && pb > 150 && I.hyd.B.pompe || X === 'B' && pa > 150 && I.hyd.A.pompe ? 190 : 0;     /* moteur arrêté : l’autre circuit entraîne sa pompe */
        but *= borne((c.quantite - 0.04) / 0.2, 0, 1);
        c.pression += (but - c.pression) * min(1, h / (but > c.pression ? 1 : 3.5));
        if (c.pression < 0.05) c.pression = 0;
      }
    }
    function force(X) { return !F.hydro || F.hydro.indexOf(X) < 0 ? 0 : lisse(45, 135, e.hydro[X].pression); }

    /* ================================================================ cabine, givre, instruments */

    function cabine(h) {
      var c = e.cabine, C = I.cabine, air = false, but, av = c.altitude, k, x;
      if (F.ligne) {
        for (k = 0; k < N; k++) if (e.moteurs[k].marche && !e.moteurs[k].isole) air = true;
        if (e.apu.marche && L.alt < 5500) air = true;
        but = L.sol ? L.alt : L.alt * 0.22;                                      /* consigne : 2 400 m en croisière à 11 000 m */
        if (C.trou > 0) c.altitude += (L.alt - c.altitude) * min(1, h / C.trou);
        else if (C.regulateur && I.c.pressurisation === 'auto') c.altitude += (L.alt - c.altitude) * min(1, h / 260);
        else if (!air) c.altitude += (L.alt - c.altitude) * min(1, h / 520);
        else { x = but - c.altitude; c.altitude += borne(x * h / 6, (L.sol || x < -1500 ? -14 : -2.6) * h, (L.sol ? 12 : 3.2) * h); }
        if (c.altitude > L.alt) c.altitude = max(L.alt, c.altitude - 25 * h);
        c.vz += ((c.altitude - av) / h - c.vz) * min(1, h / 0.8);
        c.diff = max(0, pression(c.altitude) - pression(L.alt));
        if (c.altitude > 4250 && !c.tombes) { c.tombes = true; ev('masques'); dire('Les masques sont tombés'); }
        if (c.tombes && c.altitude > 3000) I.tOxygene = max(0, I.tOxygene - h);
        c.oxygene = I.tOxygene / 900;
        /* sans masque, l’équipage perd ses moyens d’autant plus vite que la cabine est haute */
        x = 0;
        if (c.altitude > 3900 && !(c.masques && c.oxygene > 0)) x = 1 / (45 + 330 * pow(borne((9500 - c.altitude) / 5600, 0, 1), 1.6));
        if (c.fumee > 0.5 && !c.masques) x = max(x, (c.fumee - 0.5) / 60);
        c.lucidite = x > 0 ? max(0, c.lucidite - x * h) : min(1, c.lucidite + h / 25);
        if (c.lucidite <= 0) perdre(c.altitude > 3900 ? 'L’équipage a manqué d’oxygène' : 'La fumée a envahi le poste de pilotage');
      } else { c.altitude = L.alt; c.vz = L.vz; c.diff = 0; if (c.fumee > 0.5 && !c.masques) c.lucidite = max(0.35, c.lucidite - h / 120); else c.lucidite = min(1, c.lucidite + h / 25); }
      /* pare-brise fêlé : vitesse et pression le fatiguent */
      if (c.vitre > 0 && !I.vitreFinie) {
        I.tVitre += h * fatigueVitre();
        if (I.tVitre > 300) { I.vitreFinie = true; ev('vitre'); if (F.ligne) { C.trou = 9; ev('decompression'); } }
      }
    }

    function fatigueVitre() { var x = L.vi / (0.55 * F.vitesses.vne); return max(0, 0.9 * x * x + e.cabine.diff / 0.9 - 0.85); }

    function givre(h) {
      var g = e.givre, a = I.c['degivrage.ailes'], m = I.c['degivrage.moteurs'], q = L.vv > 25 ? L.givrage : 0, chaud = L.ext > 2 ? (L.ext - 2) / 60 : 0, air, x, k, S = I.sonde, v;
      g.conditions = L.givrage;
      air = F.ligne ? e.moteurs.some(marche) || e.apu.marche : F.genre === 'turboprop' ? e.elec.continu > 20 : false;
      if (F.aileDegivree && a && !I.ailesHS && air) g.ailes = max(0, g.ailes - h / 22); else g.ailes = borne(g.ailes + h * (q / 210 - chaud - (q ? 0 : 1 / 1500)), 0, 1);
      if (F.piston) g.moteurs = 0;
      else if (m && air) g.moteurs = max(0, g.moteurs - h / 14); else g.moteurs = borne(g.moteurs + h * (q / 260 - chaud - (q ? 0 : 1 / 700)), 0, 1);
      g.masse = g.ailes * F.givre * F.masse;
      if (I.carbu) { if (I.c.rechauffe) { I.glaceCarbu = max(0, I.glaceCarbu - h / 16); if (I.glaceCarbu <= 0) I.carbu = false; } else I.glaceCarbu = min(1, I.glaceCarbu + h / 85); }
      else if (I.glaceCarbu > 0) I.glaceCarbu = max(0, I.glaceCarbu - h / 16);

      /* sondes de vitesse : chauffées, elles restent libres */
      x = I.c['degivrage.sondes'] && e.elec.continu > 18;
      g.sondes = x && !S.hs ? max(0, g.sondes - h / 30) : borne(g.sondes + h * (q / 60 - (S.hs && !q ? 0 : chaud)), 0, 1);
      S.glace2 = x ? max(0, S.glace2 - h / 38) : borne(S.glace2 + h * (q / 75 - (S.dur && !q ? 0 : chaud)), 0, 1);
      k = I.c['sonde.secours'] ? S.glace2 : g.sondes;
      var A = e.anemo;
      if (k > 0.7 && L.vv > 15) {
        if (!S.pris) { S.pris = true; S.v0 = L.vi; S.a0 = L.alt; S.t = 0; S.chute = 1; }
        S.t += h; S.chute = max(0, S.chute - h / 34);
        /* bouchée par l’avant : la vitesse s’effondre ; bouchée partout : elle suit l’altitude */
        v = S.dur ? sqrt(max(0, S.v0 * S.v0 + 2 * G * (L.alt - S.a0) * L.sig)) + 5 * Math.sin(S.t * 0.13) : S.v0 * sqrt(S.chute);
        A.fiable = false;
      } else { if (S.pris && k < 0.4) S.pris = false; v = S.pris ? A.vitesse : L.vi; A.fiable = !S.pris; }
      A.vitesse += (max(0, v) - A.vitesse) * (A.fiable && abs(v - A.vitesse) < 8 ? 1 : min(1, h / 1.2));
      A.altitude = L.alt; A.vz = L.vz;
    }
    function marche(m) { return m.marche; }

    /* ================================================================ train, pneus, freins, volets */

    function crever(j, cause) {
      if (I.creve[j]) return;
      I.creve[j] = cause === 'fusible' ? 2 : 1; ev('pneu', 'cote', JAMBES[j], 'cause', cause);
    }
    function train(h) {
      var T = e.train, X = E.train, j, k, p, dt, x, fr = e.freins, base;
      if (F.rentrant) {
        X.secours = T.secours;
        X.bloque = !T.secours && (I.trainHS || (!L.sol && force('A') < 0.5));
        T.bloque = X.bloque && (L.levier ? L.train < 0.97 : L.train > 0.03);
        /* pilote : levier baissé depuis assez longtemps, et toujours pas de trois vertes */
        if ((L.levier || T.secours) && (L.train < 0.97 || T.jambes[0] < 0.97 || T.jambes[1] < 0.97 || T.jambes[2] < 0.97) && !L.sol) I.tTrain += h; else I.tTrain = 0;
        for (j = 0; j < 3; j++) {
          T.jambes[j] = I.jambeHS[j] ? min(L.train, 0.18) : L.train;
          X.jambes[j] = I.jambeHS[j] ? 0 : 1;
        }
      }
      for (j = 0; j < 3; j++) {
        if (I.creve[j]) T.pneus[j] = max(0, T.pneus[j] - h / (I.creve[j] === 2 ? 7 : 0.4));
        X.roule[j] = 0.075 * (1 - T.pneus[j]); X.freins[j] = 0.3 + 0.7 * T.pneus[j];
      }

      /* freins : l’énergie du mouvement devient chaleur. Deux masses par côté, le disque et la roue. */
      if (!F.hydro) base = 1;
      else {
        base = F.ligne ? max(force('B'), 0.9 * force('A')) : max(force('B'), force('A'));
        if (base < 0.55 && fr.accumulateur > 0) { base = 0.55; if (L.sol) fr.accumulateur = max(0, fr.accumulateur - h * max(L.freins, I.auto) / 30); }
        else if (base > 0.8) fr.accumulateur = min(1, fr.accumulateur + h / 20);
        base = max(base, 0.06);
      }
      fr.antipatinage = !!F.ligne && I.c.antipatinage !== false && !I.patinHS && e.elec.continu > 18;
      if (F.ligne && !fr.antipatinage) base *= 0.75;
      autofrein(h);
      for (j = 1; j < 3; j++) {
        k = j - 1; x = fr.temperature[k];
        p = L.sol ? max(L.freins, I.auto) * base * I.freinsHS * X.freins[j] * (x > 750 ? 0.8 : 1) * F.freinage * G * L.masse * 0.5 * L.appui[j] * L.vsol : 0;
        I.energie[k] += p * h;
        var souffle = 1 + (L.sol ? 0.02 : L.train > 0.5 ? 0.05 : 0.004) * L.vv, d1 = F.disque / 1100 * (x - fr.jante[k]), d2 = F.disque / 1500 * souffle * (x - L.ext), d3 = F.jante / 2600 * souffle * (fr.jante[k] - L.ext);
        fr.temperature[k] = x + h * (p - d1 - d2) / F.disque; fr.jante[k] += h * (d1 - d3) / F.jante;
        if (fr.jante[k] > F.fusible) crever(j, 'fusible');
        /* roue bloquée sans antipatinage : le pneu s’use à plat et éclate */
        if (F.ligne && !fr.antipatinage && L.sol && L.freins > 0.55 && L.vsol > 22) { I.tBloque[k] += h * (1 + 0.15 * k); if (I.tBloque[k] > 3.2) crever(j, 'bloque'); } else I.tBloque[k] = max(0, I.tBloque[k] - h);
      }
      E.freins = base * I.freinsHS * (max(fr.temperature[0], fr.temperature[1]) > 750 ? 0.8 : 1);
      E.freinAuto = I.auto;
    }
    /* autofrein : tient un ralentissement constant ; il se débranche si le pilote freine fort ou remet les gaz */
    function autofrein(h) {
      var n = e.freins.autofrein, but;
      I.decel += ((I.vAvant - L.vsol) / h - I.decel) * min(1, h / 0.3); I.vAvant = L.vsol;
      if (!L.sol) { I.auto = 0; I.autoArme = true; return; }
      if (L.gaz > 0.5) I.autoArme = L.vsol > 32;                               /* au décollage aussi : gaz coupés à grande vitesse, il freine */
      if (L.freins > 0.75 || L.vsol < 2) I.autoArme = false;
      if (!n || !I.autoArme || (L.gaz > 0.12 && !L.inv)) { I.auto = vers(I.auto, 0, h * 2); return; }
      but = n === 1 ? 1.5 : n === 2 ? 2.2 : 3.2;
      I.auto = borne(I.auto + h * 0.35 * (but - I.decel), 0, 1);
    }

    function volets(h) {
      var V = e.volets, X = E.volets, hyd, sec = I.c['volets.secours'];
      V.position = L.volets;
      if (F.volets) {
        hyd = F.hydro ? force('B') > 0.5 : e.elec.continu > 19;
        sec = sec && F.hydro && (e.elec.essentiel > 80 || e.elec.continu > 19);
        X.fige = I.voletsHS > 1 || I.asym !== 0 || (I.voletsHS === 1 || !hyd) && !sec;
        X.vitesse = hyd && !I.voletsHS ? 1 : 0.35; X.max = sec && (!hyd || I.voletsHS) ? 0.7 : 1;
        X.asymetrie = vers(X.asymetrie, I.asym, h / 3);
      }
      V.bloque = X.fige; V.asymetrie = X.asymetrie;
      E.aerofreins = I.aeroHS ? 0 : F.ligne ? 0.5 * force('A') + 0.5 * force('B') : 1;
    }

    /* ================================================================ ce que le vol doit savoir */

    function effets() {
      var g = E.gouvernes, n, k, x, c = e.carburant;
      if (F.ligne) {
        /* trois circuits se partagent les gouvernes : un seul suffit à peu près, aucun = commandes à la main, lourdes et lentes */
        n = force('A') + force('B') + force('C'); x = n >= 2 ? 1 : n >= 1 ? 0.85 + 0.15 * (n - 1) : 0.5 + 0.35 * n;
        g.lenteur = n >= 2 ? 0 : n >= 1 ? 0.25 * (2 - n) : 0.25 + 0.55 * (1 - n);
      } else if (F.hydro) { n = force('A') + force('B'); x = n >= 1 ? 1 : 0.7 + 0.3 * n; g.lenteur = n >= 1 ? 0 : 0.35 * (1 - n); }
      else { x = 1; g.lenteur = 0; }
      g.tangage = x * I.gouv.tangage; g.roulis = x * I.gouv.roulis; g.lacet = x * I.gouv.lacet;
      for (k = 0; k < N; k++) E.inverseurs[k] = !!F.inverseurs && !I.m[k].invHS && (!F.ligne || force(F.cote[k] ? 'B' : 'A') > 0.5);
      x = e.givre.ailes;
      E.portance = 1 - 0.28 * x - 0.08 * I.structure; E.trainee = min(1, 0.75 * x * (0.4 + 0.6 * x) + 0.1 * I.structure + (I.vitreFinie ? 0.15 : 0));
      E.masse = e.givre.masse; E.carburant = c.total;
      E.balourd = F.bras ? borne((c.droite - c.gauche) * F.bras / (F.masse * 0.02 * F.envergure), -1, 1) : 0;
    }

    /* ================================================================ le pas */

    function tic(h) {
      var k;
      I.t += h; e.temps = I.t;
      if (L.sol) { I.tVol = 0; } else { I.tVol += h; if (I.tVol > 4) I.enVol = true; }
      carburant(h);
      for (k = 0; k < N; k++) moteur(k, h);
      electricite(h); hydraulique(h); cabine(h); givre(h); train(h); volets(h); effets();
    }
    s.pas = function (a, milieu, dt) {
      dt = nb(dt, 0);
      if (!a) return s;
      a.effets = E;
      if (dt <= 0) return s;
      if (dt > 2) dt = 2;
      lireVol(a, milieu);
      if (I.adopte) { I.adopte = false; if (typeof a.carburant === 'number' && a.carburant - a.carburant === 0) remplir(borne(a.carburant, 0, F.capacite)); }
      if (L.casse) return s;
      if (I.t === 0) { I.vAvant = L.vsol; e.freins.temperature[0] = e.freins.temperature[1] = e.freins.jante[0] = e.freins.jante[1] = L.ext; e.cabine.altitude = L.sol || !F.ligne ? L.alt : L.alt * 0.22; amorcer(); }
      I.reste += dt;
      while (I.reste >= PAS - 1e-9) { I.reste -= PAS; tic(PAS); I.lent -= PAS; if (I.lent <= 0) { I.lent += 0.2; guetter(); } }
      return s;
    };
    /* en route dès la première image : rien ne bouge aux cadrans ni aux commandes */
    function amorcer() {
      var k, m, X, x = e.elec;
      if (froid) { x.continu = 0; x.batterie = 1; for (k = 0; k < 3; k++) e.hydro[CIRCUITS[k]].pression = 0; return; }
      x.alternatif = x.essentiel = 115; x.continu = 28;
      for (k = 0; k < 3; k++) { X = CIRCUITS[k]; e.hydro[X].pression = F.hydro && F.hydro.indexOf(X) >= 0 ? 207 : 0; }
      for (k = 0; k < N; k++) {
        m = e.moteurs[k]; I.m[k].u = F.jet ? pow(borne((L.r[k] - 0.22) / 0.78, 0, 1), 1 / 0.62) : 0.03 + 0.97 * min(L.gaz, m.gaz);
        x = I.m[k].u; m.n1 = F.jet ? max(20, 22 + 74 * borne((L.r[k] - 0.22) / 0.78, 0, 1.1)) : 100 * L.r[k];
        m.n2 = F.jet ? Z.ralenti + 38 * pow(borne((m.n1 - 22) / 74, 0, 1.1), 0.6) : F.piston ? m.n1 : Z.ralenti + 35 * sqrt(x);
        m.egt = Z.froid + Z.chaud * pow(x, 0.9); m.huile = F.piston ? 4.4 * min(1, m.n1 / 28) : 0.7 + 3.1 * m.n2 / 100; m.huileTemp = 82 + 34 * x; m.vibration = 0.4 + 0.5 * x;
      }
      e.anemo.vitesse = L.vi;
    }

    /* ================================================================ les commandes */

    var CLES = {}, LISTE = [];
    var ONOFF = [{ valeur: false, nom: 'Arrêt' }, { valeur: true, nom: 'Marche' }], TIRE = [{ valeur: false, nom: 'Repoussée' }, { valeur: true, nom: 'Tirée' }];
    var OUVRE = [{ valeur: false, nom: 'Fermé' }, { valeur: true, nom: 'Ouvert' }], APPUI = [{ valeur: true, nom: 'Appuyer' }], PERCUTE = [{ valeur: true, nom: 'Percuter' }];
    /* ecrire rend true (accepté) ou une phrase (refusé, et pourquoi) */
    function cle(k, groupe, type, nom, etats, lire, ecrire, plus) {
      var q = { cle: k, type: type, nom: nom, etats: etats, groupe: groupe }, j;
      if (plus) for (j in plus) q[j] = plus[j];
      LISTE.push(q); CLES[k] = { type: type, etats: etats, lire: lire, ecrire: ecrire, min: q.min, max: q.max };
    }
    function simple(k, groupe, type, nom, etats) { cle(k, groupe, type, nom, etats, function () { return I.c[k]; }, function (v) { I.c[k] = v; return true; }); }
    function auCourant() { return e.elec.continu > 17 || e.elec.essentiel > 80; }

    function clesMoteur(k) {
      var m = e.moteurs[k], q = I.m[k], p = 'moteur' + (k + 1) + '.', qui = N > 1 ? ' du moteur' + ESP + (k + 1) : ' du moteur';
      cle(p + 'demarrage', 'moteurs', 'bascule', 'Démarreur' + qui, ONOFF, function () { return m.demarreur; }, function (v) {
        if (!v) { m.demarreur = false; return true; }
        if (m.hs) return 'Ce moteur est détruit' + ESP + ': il ne repartira pas';
        if (q.aBrule) return 'Un moteur qui a pris feu ne se rallume jamais';
        if (m.isole) return 'La poignée feu est tirée' + ESP + ': ce moteur est isolé';
        if (m.marche || q.allume) return 'Ce moteur tourne déjà';
        if (F.piston && !m.robinet) return 'Ouvrez d’abord le robinet de carburant';
        if (!F.piston && m.robinet) return 'Fermez d’abord le robinet de carburant';
        if (!airDispo(k) && !(tourneAuVent(k) && auCourant())) return F.jet ? (auCourant() ? 'Il manque de l’air comprimé' + ESP + ': démarrez le groupe auxiliaire' : 'Il n’y a pas de courant') : 'La batterie ne donne pas assez de courant';
        m.demarreur = true; q.tChaud = 0; return true;
      });
      cle(p + 'robinet', 'moteurs', 'bascule', 'Robinet de carburant' + qui, OUVRE, function () { return m.robinet; }, function (v) { m.robinet = v; return true; });
      cle(p + 'gaz', 'moteurs', 'rotatif', 'Manette' + qui, [{ valeur: 0, nom: 'Ralenti' }, { valeur: 1, nom: 'Suit la manette' }], function () { return m.gaz; }, function (v) { m.gaz = borne(nb(+v, 1), 0, 1); return true; }, { min: 0, max: 1 });
      if (F.genre === 'turboprop') cle(p + 'drapeau', 'moteurs', 'garde', 'Hélice en drapeau, moteur' + ESP + (k + 1), [{ valeur: false, nom: 'Normale' }, { valeur: true, nom: 'En drapeau' }], function () { return m.drapeau > 0.5 || q.drapeauVeut > 0; }, function (v) {
        if (v && m.marche) return 'Arrêtez d’abord ce moteur'; q.drapeauVeut = v ? 1 : 0; if (v) q.drapeauHS = false; return true;
      });
      if (F.extincteurs) {
        cle(p + 'feu', 'feu', 'garde', 'Poignée feu' + qui, TIRE, function () { return m.isole; }, function (v) {
          if (!v && q.feu > 0) return 'Le feu couve encore' + ESP + ': laissez la poignée tirée';
          m.isole = v; if (v) m.demarreur = false; return true;
        });
        [0, 1].forEach(function (b) {
          cle(p + 'extincteur' + (b + 1), 'feu', 'garde', 'Extincteur' + ESP + (b + 1) + qui, PERCUTE, function () { return !m.extincteurs[b]; }, function (v) {
            if (!v) return 'Une bouteille percutée ne se referme pas';
            if (!m.extincteurs[b]) return 'Cette bouteille est déjà vide';
            if (!m.isole) return 'Tirez d’abord la poignée feu' + ESP + ': elle arme les extincteurs';
            m.extincteurs[b] = false; q.percute++; q.agent = 1; q.tPercute = I.t; ev('extincteur', 'moteur', k + 1); return true;
          });
        });
      }
    }
    for (i = 0; i < N; i++) clesMoteur(i);

    if (F.ligne) {
      cle('apu', 'electricite', 'bascule', 'Groupe auxiliaire', ONOFF, function () { return e.apu.phase !== 'arret'; }, function (v) {
        if (!v) { e.apu.phase = 'arret'; e.apu.marche = false; return true; }
        if (e.apu.phase !== 'arret') return true;
        if (I.apuHS) return 'Le groupe auxiliaire ne répond pas';
        if (e.elec.continu < 18) return 'La batterie est coupée ou vide';
        if (e.carburant.total <= 0) return 'Il n’a plus de carburant';
        e.apu.phase = 'demarrage'; return true;
      });
    }
    for (i = 0; i < N; i++) (function (k) {
      cle('generatrice' + (k + 1), 'electricite', 'bascule', 'Alternateur' + (N > 1 ? ESP + (k + 1) : ''), ONOFF, function () { return I.c['generatrice' + (k + 1)]; }, function (v) {
        if (v && !I.c['generatrice' + (k + 1)] && I.genHS[k] && !I.genDur[k]) I.genHS[k] = false;         /* arrêt puis marche : il se réarme s’il n’est pas détruit */
        I.c['generatrice' + (k + 1)] = v; return true;
      });
    })(i);
    simple('batterie', 'electricite', 'bascule', 'Batterie', ONOFF);
    simple('delestage', 'electricite', 'bascule', 'Délestage', [{ valeur: false, nom: 'Normal' }, { valeur: true, nom: 'Délesté' }]);
    if (F.ligne) cle('eolienne', 'electricite', 'garde', 'Éolienne de secours', [{ valeur: false, nom: 'Rentrée' }, { valeur: true, nom: 'Sortie' }], function () { return I.eolienne; }, function (v) {
      if (!v) { if (!L.sol) return 'L’éolienne ne se rentre qu’au sol'; I.eolienne = false; return true; }
      if (!I.eolienne) { I.eolienne = true; ev('eolienne'); } return true;
    });
    if (F.hydro) F.hydro.split('').forEach(function (X) {
      cle('pompe' + X, 'hydraulique', 'bascule', 'Pompe hydraulique' + ESP + X, ONOFF, function () { return I.hyd[X].pompe; }, function (v) { I.hyd[X].pompe = v; return true; });
    });
    if (F.piston) {
      if (F.reservoirs.gauche) cle('reservoir', 'carburant', 'rotatif', 'Sélecteur de réservoir', [{ valeur: 'gauche', nom: 'Gauche' }, { valeur: 'deux', nom: 'Les deux' }, { valeur: 'droite', nom: 'Droite' }], function () { return I.reservoir; }, function (v) { I.reservoir = v; return true; });
      cle('pompe.secours', 'carburant', 'bascule', 'Pompe électrique de secours', ONOFF, function () { return I.pompe.secours; }, function (v) { I.pompe.secours = v; return true; });
      simple('rechauffe', 'moteurs', 'bascule', 'Réchauffage du carburateur', ONOFF);
      simple('magnetos', 'moteurs', 'rotatif', 'Circuits d’allumage', [{ valeur: 'gauche', nom: 'Gauche' }, { valeur: 'deux', nom: 'Les deux' }, { valeur: 'droite', nom: 'Droite' }]);
    } else {
      (F.ligne ? ['gauche', 'centre', 'droite'] : COTES).forEach(function (t) {
        cle('pompe.' + t, 'carburant', 'bascule', 'Pompe à carburant ' + (t === 'centre' ? 'centrale' : t), ONOFF, function () { return I.pompe[t]; }, function (v) { I.pompe[t] = v; return true; });
      });
      cle('intercom', 'carburant', 'bascule', 'Intercommunication', OUVRE, function () { return e.carburant.intercom; }, function (v) { e.carburant.intercom = v; return true; });
      cle('transfert', 'carburant', 'rotatif', 'Transfert de carburant', [{ valeur: -1, nom: 'Vers la gauche' }, { valeur: 0, nom: 'Arrêt' }, { valeur: 1, nom: 'Vers la droite' }], function () { return e.carburant.transfert; }, function (v) {
        if (v && (F.ligne ? e.elec.alternatif < 80 : e.elec.continu < 18)) return 'Pas de courant pour la pompe de transfert';
        if (v && -v * e.carburant.desequilibre < F.seuil * 0.04) return 'Ce côté est déjà le plus lourd';
        e.carburant.transfert = v; return true;
      });
      if (F.vidange) cle('vidange', 'carburant', 'garde', 'Vidange en vol', OUVRE, function () { return e.carburant.vidange; }, function (v) {
        if (v === e.carburant.vidange) return true;
        if (v) {
          if (L.sol) return 'La vidange ne s’ouvre qu’en vol';
          if (L.haut < 300) return 'Trop bas' + ESP + ': montez à 300' + ESP + 'm au moins pour vidanger';
          if (e.elec.alternatif < 80) return 'Pas de courant pour ouvrir la vidange';
          if (e.carburant.total <= F.mini) return 'Il ne reste que le minimum pour se poser';
        }
        e.carburant.vidange = v; ev('vidange', 'actif', v); return true;
      });
    }
    if (F.aileDegivree) simple('degivrage.ailes', 'air', 'bascule', 'Dégivrage des ailes', ONOFF);
    if (!F.piston) simple('degivrage.moteurs', 'air', 'bascule', 'Dégivrage des moteurs', ONOFF);
    simple('degivrage.sondes', 'air', 'bascule', 'Chauffage des sondes', ONOFF);
    if (!F.piston) simple('sonde.secours', 'air', 'bascule', 'Sonde de vitesse de secours', [{ valeur: false, nom: 'Sonde 1' }, { valeur: true, nom: 'Sonde 2' }]);
    if (F.ligne) simple('pressurisation', 'air', 'rotatif', 'Régulateur de cabine', [{ valeur: 'auto', nom: 'Automatique' }, { valeur: 'secours', nom: 'Secours' }]);
    if (!F.piston) cle('masques', 'air', 'garde', 'Masques de l’équipage', [{ valeur: false, nom: 'Rangés' }, { valeur: true, nom: 'En place' }], function () { return e.cabine.masques; }, function (v) { e.cabine.masques = v; return true; });
    if (F.rentrant) cle('train.secours', 'train', 'garde', 'Sortie de secours du train', TIRE, function () { return e.train.secours; }, function (v) {
      if (!v) { if (!L.sol) return 'Le train sorti en secours ne se rentre plus en vol'; e.train.secours = false; return true; }
      e.train.secours = true; return true;
    });
    if (F.volets && F.hydro) simple('volets.secours', 'train', 'garde', 'Volets par moteur électrique', [{ valeur: false, nom: 'Normal' }, { valeur: true, nom: 'Secours' }]);
    if (F.ligne) {
      cle('autofrein', 'train', 'rotatif', 'Freinage automatique', [{ valeur: 0, nom: 'Arrêt' }, { valeur: 1, nom: 'Doux' }, { valeur: 2, nom: 'Moyen' }, { valeur: 3, nom: 'Fort' }], function () { return e.freins.autofrein; }, function (v) { e.freins.autofrein = v; return true; });
      I.c.antipatinage = true; simple('antipatinage', 'train', 'bascule', 'Antipatinage', ONOFF);
    }
    if (F.hydro) cle('cabine', 'air', 'poussoir', 'Prévenir la cabine', APPUI, function () { return I.c.cabine; }, function (v) { if (!I.c.cabine) { ev('cabine'); dire('Cabine, préparez l’atterrissage d’urgence'); } I.c.cabine = true; e.cabine.securite = true; return true; });
    cle('detresse', 'air', 'poussoir', 'Appel de détresse', APPUI, function () { return I.c.detresse; }, function () { if (!I.c.detresse) ev('detresse'); I.c.detresse = true; return true; });
    cle('alarme.acquit', 'air', 'poussoir', 'Éteindre l’alarme', APPUI, function () { return !s.alarme; }, function () { for (var k = 0; k < s.alertes.length; k++) s.alertes[k].vu = true; s.alarme = null; return true; });

    /* gestes de pilotage : transmis au jeu, qui tient le manche, les manettes et le pilote automatique */
    var ORDRES = { gaz: 1, train: 1, volets: 1, aerofreins: 1, 'vol.altitude': 1, 'vol.vitesse': 1 };
    function lireOrdre(k) {
      return k === 'gaz' ? L.gaz : k === 'train' ? L.levier : k === 'volets' ? L.vCons : k === 'aerofreins' ? L.aero : k === 'vol.altitude' ? L.alt : L.vi;
    }

    s.commande = function (k, v) {
      var q = CLES[k], r, j;
      s.refus = null;
      if (ORDRES[k]) {
        if (k === 'train') v = v === undefined ? !L.levier : !!v; else { v = nb(+v, NaN); if (v !== v) { s.refus = 'Valeur incomprise'; return false; } }
        if (k === 'gaz' || k === 'volets' || k === 'aerofreins') v = borne(v, 0, 1);
        if (I.ordres[k] !== v || I.t - I.tOrdre[k] > 8) { I.ordres[k] = v; I.tOrdre[k] = I.t; ev('ordre', 'cle', k, 'valeur', v); }
        return true;
      }
      if (!q) { s.refus = 'Cet avion n’a pas cette commande'; return false; }
      if (q.type === 'poussoir') v = true;
      else if (q.min !== undefined) { v = nb(+v, NaN); if (v !== v) { s.refus = 'Valeur incomprise'; return false; } }
      else {
        if (v === undefined || v === null) {                                    /* sans valeur : état suivant */
          r = q.lire(); for (j = 0; j < q.etats.length - 1 && q.etats[j].valeur !== r; j++) {}
          v = q.etats[(j + 1) % q.etats.length].valeur;
        }
        for (j = 0; j < q.etats.length && q.etats[j].valeur !== v; j++) {}
        if (j === q.etats.length) {
          if (q.etats.length === 2 && typeof q.etats[0].valeur === 'boolean') v = !!v;
          else if (q.etats.length === 1) v = !!v;
          else { s.refus = 'Valeur incomprise'; return false; }
        }
      }
      r = q.ecrire(v);
      if (r === true) { I.refus[k] = undefined; I.lent = min(I.lent, 0.04); return true; }
      s.refus = r; I.refus[k] = I.t; return false;
    };
    s.cles = function () { return LISTE; };
    /* une commande, ou un chemin dans s.etat : 'moteur2.egt', 'hydro.A.pression', 'freins.temperature.0' */
    s.lire = function (k) {
      var q = CLES[k], p, o2, j;
      if (q) return q.lire();
      if (ORDRES[k]) return lireOrdre(k);
      p = String(k).split('.'); o2 = e; j = 0;
      if (/^moteur\d$/.test(p[0])) { o2 = e.moteurs[+p[0].charAt(6) - 1]; j = 1; }
      for (; j < p.length; j++) { if (o2 === null || o2 === undefined || typeof o2 !== 'object') return undefined; o2 = o2[p[j]]; }
      return o2;
    };

    /* ================================================================ les alertes : écrites une fois, allumées et éteintes ensuite */

    var AL = {}, AM = [], AH = {}, RANG = { alarme: 0, alerte: 1, info: 2 }, vives = [];
    function al(k, niveau, poids, texte, voix) { return (AL[k] = { id: k, niveau: niveau, texte: texte, depuis: 0, vu: false, _p: poids, _v: voix, _on: false, _t: 0 }); }
    function deN(k) { return N > 1 ? ' du moteur' + ESP + (k + 1) : ' du moteur'; }
    function nomN(k) { return N > 1 ? 'Moteur' + ESP + (k + 1) : 'Moteur'; }
    for (i = 0; i < N; i++) {
      al('feu' + i, 'alarme', 100, 'Feu ' + (N > 1 ? 'moteur' + ESP + (i + 1) : 'moteur'), 1);
      al('chaud' + i, 'alarme', 80, 'Démarrage trop chaud' + (N > 1 ? ', moteur' + ESP + (i + 1) : ''), 1);
      al('detruit' + i, 'alerte', 70, nomN(i) + ' détruit', 1);
      al('arret' + i, N > 1 ? 'alerte' : 'alarme', 72, nomN(i) + ' arrêté', 1);
      al('pompage' + i, 'alerte', 68, nomN(i) + ESP + ': le compresseur pompe', 1);
      al('huile' + i, 'alerte', 66, 'Pression d’huile basse' + (N > 1 ? ', moteur' + ESP + (i + 1) : ''), 1);
      al('huileBaisse' + i, 'alerte', 50, 'Le niveau d’huile' + deN(i) + ' baisse', 1);
      al('vib' + i, 'alerte', 52, 'Fortes vibrations' + (N > 1 ? ', moteur' + ESP + (i + 1) : ''), 1);
      al('egt' + i, 'alerte', 60, nomN(i) + ' trop chaud', 1);
      al('gen' + i, 'alerte', 45, 'Alternateur' + (N > 1 ? ESP + (i + 1) : '') + ' en panne', 1);
      al('inverseur' + i, 'info', 20, 'Inverseur ' + (i + 1) + ' en panne');
      al('drapeau' + i, 'alerte', 58, 'L’hélice ' + (i + 1) + ' freine l’avion', 1);
      AM.push({ feu: AL['feu' + i], chaud: AL['chaud' + i], detruit: AL['detruit' + i], arret: AL['arret' + i], pompage: AL['pompage' + i], huile: AL['huile' + i], huileBaisse: AL['huileBaisse' + i], vib: AL['vib' + i], egt: AL['egt' + i], gen: AL['gen' + i], inverseur: AL['inverseur' + i], drapeau: AL['drapeau' + i] });      /* celles d’un moteur, sans refaire leur nom à chaque fois */
    }
    al('tousArretes', 'alarme', 98, 'Tous les moteurs sont arrêtés', 1);
    al('lucidite', 'alarme', 97, 'L’équipage manque d’air' + ESP + ': mettez les masques', 1);
    al('cabine', 'alarme', 95, 'Altitude cabine trop haute', 1);
    al('hydroNulle', 'alarme', 92, 'Plus de pression hydraulique', 1);
    al('noir', 'alarme', 90, 'Alimentation électrique perdue', 1);
    al('batterie', 'alarme', 84, 'Batterie presque vide', 1);
    al('fuelMin', 'alarme', 88, 'Carburant presque épuisé', 1);
    al('train', 'alarme', 86, 'Train non verrouillé', 1);
    al('sondes', 'alarme', 82, 'Vitesse indiquée douteuse', 1);
    al('fumee', 'alarme', 91, 'Fumée dans l’avion', 1);
    al('structure', 'alerte', 78, 'L’aile a souffert' + ESP + ': pilotez en douceur', 1);
    al('fuelBas', 'alerte', 62, 'Il reste peu de carburant', 1);
    al('fuite', 'alerte', 64, 'Fuite de carburant', 1);
    al('soif', 'alerte', 63, 'Pression de carburant basse', 1);
    al('gravite', 'alerte', 46, F.piston ? 'Pompe à carburant en panne' : 'Le carburant ne coule plus que par gravité', 1);
    al('desequilibre', 'alerte', 40, 'Carburant déséquilibré', 1);
    al('centre', 'info', 24, 'Réservoir central bloqué');
    al('pompeG', 'alerte', 38, 'Pompe à carburant gauche en panne'); al('pompeD', 'alerte', 38, 'Pompe à carburant droite en panne');
    for (i = 0; i < 3; i++) AH[CIRCUITS[i]] = al('hydro' + CIRCUITS[i], 'alerte', 56 - i, 'Circuit hydraulique' + ESP + CIRCUITS[i] + ' en panne', 1);
    al('cabineLente', 'alerte', 65, 'La cabine perd sa pression', 1);
    al('vitre', 'alerte', 61, 'Pare-brise fêlé', 1);
    al('givre', 'alerte', 59, 'Glace sur les ailes', 1);
    al('givreMoteurs', 'alerte', 57, F.piston ? 'Le carburateur givre' : 'Glace dans les moteurs', 1);
    al('degivrage', 'alerte', 44, 'Dégivrage des ailes en panne', 1);
    al('chauffage', 'alerte', 43, 'Chauffage des sondes en panne', 1);
    al('jambe', 'alerte', 67, 'Une jambe de train n’est pas sortie', 1);
    al('trainPanne', 'alerte', 55, 'Le train ne répond plus', 1);
    al('pneu', 'alerte', 41, 'Pneu éclaté', 1);
    al('freins', 'alerte', 42, 'Freins affaiblis', 1);
    al('freinsChauds', 'alerte', 39, 'Freins très chauds', 1);
    al('patin', 'alerte', 37, 'Antipatinage en panne', 1);
    al('volets', 'alerte', 48, 'Volets bloqués', 1);
    al('dissym', 'alerte', 54, 'Volets dissymétriques', 1);
    al('aerofreins', 'alerte', 36, 'Aérofreins bloqués', 1);
    al('gouverne', 'alerte', 53, 'Une gouverne est dure', 1);
    al('magneto', 'alerte', 49, 'Le moteur a des ratés', 1);
    al('apu', 'info', 18, 'Groupe auxiliaire en panne');
    al('delestage', 'info', 12, 'Équipements de confort coupés');
    al('eolienne', 'info', 14, 'Éolienne de secours sortie');
    al('intercom', 'info', 11, 'Intercommunication ouverte');
    al('vidange', 'info', 16, 'Vidange de carburant en cours');
    al('conditions', 'info', 15, 'Zone givrante');
    al('lourd', 'info', 13, 'Avion lourd pour se poser');

    var change = false;
    /* un voyant s’allume tout de suite et ne s’éteint qu’après une seconde de calme */
    function voir(a, oui) {
      if (oui) {
        a._t = I.t;
        if (!a._on) { a._on = true; a.depuis = I.t; a.vu = a.niveau === 'info'; change = true; if (a._v && !(a._dit > I.t - 25)) { a._dit = I.t; dire(a.texte); } }
      } else if (a._on && I.t - a._t > 1) { a._on = false; change = true; }
    }
    function plusGrave(a, b) { return RANG[a.niveau] - RANG[b.niveau] || b._p - a._p || a.depuis - b.depuis; }

    function alerter() {
      var k, m, q, A, c = e.carburant, x = e.elec, vol = !L.sol && !L.eau, tous = true, seul, cab = e.cabine, T = e.train, sorti, court;
      for (k = 0; k < N; k++) if (e.moteurs[k].marche) tous = false;
      court = I.depart === 'froid' && !I.enVol;                                 /* au parking, tout est éteint : rien d’anormal */
      for (k = 0; k < N; k++) {
        m = e.moteurs[k]; q = I.m[k]; A = AM[k]; seul = N > 1 && tous && vol;
        voir(A.feu, m.feu);
        voir(A.chaud, !m.marche && q.allume && q.chaud && m.egt > Z.limiteDem - 20);
        voir(A.detruit, m.hs && !m.feu);
        voir(A.arret, !m.marche && !q.allume && !m.hs && !m.feu && !court && !seul && (vol || I.enVol && L.vsol > 5 || q.cause !== 'robinet'));
        voir(A.pompage, q.pompe);
        voir(A.huile, m.marche && I.t > 3 && m.huile < 0.45 * (F.piston ? 4.4 * min(1, m.n1 / 28) : 0.7 + 3.1 * m.n2 / 100));
        voir(A.huileBaisse, q.fuiteHuile > 0 && q.huileQ < 0.8 && m.marche && !A.huile._on);
        voir(A.vib, m.marche && m.vibration > 4 && !q.pompe && !(F.piston && I.magneto));
        voir(A.egt, m.marche && m.egt > Z.limite + 5);
        voir(A.gen, m.marche && I.genHS[k] && !(N > 1 && x.alternatif === 0));
        voir(A.inverseur, !!q.invHS);
        voir(A.drapeau, F.genre === 'turboprop' && vol && !m.marche && !q.allume && !m.demarreur && m.n2 < 40 && m.drapeau < 0.5 && I.t - q.tArret > 5);
      }
      voir(AL.tousArretes, N > 1 && tous && vol);
      voir(AL.lucidite, cab.lucidite < 0.8);
      voir(AL.cabine, F.ligne && vol && cab.altitude > 3050);
      voir(AL.cabineLente, F.ligne && vol && cab.altitude <= 3050 && cab.altitude > L.alt * 0.22 + 350 && cab.vz > 1);
      voir(AL.hydroNulle, !!F.hydro && !court && force('A') + force('B') + force('C') < 0.5);
      for (k = 0; k < 3; k++) voir(AH[CIRCUITS[k]], !!F.hydro && F.hydro.indexOf(CIRCUITS[k]) >= 0 && !court && vol && force(CIRCUITS[k]) < 0.5 && !AL.hydroNulle._on);
      voir(AL.noir, !F.piston && !court && x.alternatif === 0 && (vol || I.enVol && L.vsol > 15));
      voir(AL.batterie, !court && x.essentiel < 80 && x.batterie < 0.2);
      q = I.soif60 > 1e-6 ? c.utilisable / I.soif60 : 359999; voir(AL.fuelMin, vol && q < 420 && c.debit > 0); voir(AL.fuelBas, vol && q < (AL.fuelBas._on ? 1800 : 1500) && c.debit > 0 && !AL.fuelMin._on);
      voir(AL.fuite, !!I.fuite && c.fuite > 0 && I.fuite.perdu > F.capacite * 0.004);
      q = false; for (k = 0; k < N; k++) if (I.m[k].soif > 0.3 && !court) q = true;
      voir(AL.soif, (q || I.tSoif[0] + I.tSoif[1] > 3) && !AL.fuelMin._on && !court);
      voir(AL.gravite, F.piston ? I.pompeHS.gauche && !I.pompe.secours : I.gravite && !court && vol && !AL.soif._on);
      voir(AL.pompeG, !F.piston && I.pompeHS.gauche && !I.gravite); voir(AL.pompeD, !F.piston && I.pompeHS.droite && !I.gravite);
      voir(AL.desequilibre, abs(c.desequilibre) > F.seuil); voir(AL.centre, I.centreBloque);
      voir(AL.fumee, cab.fumee > 0.06); voir(AL.structure, I.structure > 0); voir(AL.vitre, cab.vitre > 0);
      voir(AL.givre, e.givre.ailes > 0.16); voir(AL.givreMoteurs, F.piston ? I.glaceCarbu > 0.15 : e.givre.moteurs > 0.16);
      voir(AL.degivrage, I.ailesHS && (L.givrage > 0.05 || e.givre.ailes > 0.05)); voir(AL.conditions, vol && L.givrage > 0.12);
      voir(AL.chauffage, I.sonde.hs && e.anemo.fiable); voir(AL.sondes, !e.anemo.fiable && (abs(e.anemo.vitesse - L.vi) > 6 || I.sonde.t > 8));      /* figée : les deux sondes ne s’accordent plus */
      sorti = T.jambes[0] > 0.97 && T.jambes[1] > 0.97 && T.jambes[2] > 0.97;
      voir(AL.train, F.rentrant && vol && !L.eau && !L.amerrir && !sorti && (I.tTrain > F.tempsTrain + 4 || T.bloque && L.levier && I.tTrain > 5) && L.haut < 260 && L.vz < 0);
      voir(AL.trainPanne, F.rentrant && vol && !sorti && T.bloque && I.tTrain > 5);
      voir(AL.jambe, F.rentrant && !sorti && L.train > 0.97 && L.levier);
      voir(AL.pneu, I.creve[0] + I.creve[1] + I.creve[2] > 0);
      voir(AL.freins, I.freinsHS < 1 || (!!F.hydro && !court && I.enVol && E.freins < 0.6 && !AL.hydroNulle._on));
      voir(AL.freinsChauds, max(e.freins.temperature[0], e.freins.temperature[1]) > 560 || max(e.freins.jante[0], e.freins.jante[1]) > 145);
      voir(AL.patin, I.patinHS);
      voir(AL.volets, F.volets && !court && E.volets.fige && I.asym === 0 && (I.voletsHS > 0 || vol)); voir(AL.dissym, abs(E.volets.asymetrie) > 0.03);
      voir(AL.aerofreins, I.aeroHS); voir(AL.gouverne, I.gouv.tangage < 1 || I.gouv.roulis < 1 || I.gouv.lacet < 1); voir(AL.magneto, !!I.magneto && I.c.magnetos === 'deux');
      voir(AL.apu, I.apuHS); voir(AL.delestage, x.deleste && !court && x.continu > 17); voir(AL.eolienne, I.eolienne); voir(AL.intercom, c.intercom); voir(AL.vidange, c.vidange);
      voir(AL.lourd, vol && L.masse > F.masseAtt && L.haut < 1500 && L.vz < 1);
      if (change) ranger();
    }
    function ranger() {
      var k;
      change = false; vives.length = 0;
      for (k in AL) if (AL[k]._on) vives.push(AL[k]);
      vives.sort(plusGrave);
      s.alertes.length = 0; for (k = 0; k < vives.length; k++) s.alertes.push(vives[k]);
      s.alarme = null; for (k = 0; k < vives.length; k++) if (!vives[k].vu && vives[k].niveau !== 'info') { s.alarme = vives[k].niveau; break; }
    }

    /* ================================================================ les procédures : que faire, dans quel ordre, et pourquoi */

    var DEF = [], actives = [], trier = false;
    /*
     * d = {id, cible, titre, urgence, quand() → la situation est là, etapes() → [et(…)], conseil, delai() → secondes avant le pire,
     *      repete : secondes avant de la proposer à nouveau si la situation dure, tient : reste affichée tant que la situation dure}
     * et(texte, clé, valeur, pourquoi, faite?, prête?)  sans « faite », l’étape est cochée quand la commande a la valeur voulue ;
     *   prête() : true, false, ou le nombre de secondes à attendre. Une étape cochée le reste (sauf vif).
     */
    function et(txt, k, valeur, aide, faite, prete, vif) {
      return {
        txt: txt, cle: k, valeur: valeur, aide: aide, faite: false, prete: true, attente: 0, impossible: false,
        _f: faite || function () { var v = s.lire(k); return typeof valeur === 'number' ? abs(v - valeur) < 0.06 : v === valeur; }, _p: prete || null, _v: !!vif
      };
    }
    function def(d) { DEF.push(d); actives.push(null); }
    function du(k) { return N > 1 ? 'du moteur' + ESP + (k + 1) : 'du moteur'; }
    function mot(k) { return 'moteur' + (k + 1) + '.'; }
    function arret(k) { return !e.moteurs[k].marche; }
    function tousArretes() { for (var k = 0; k < N; k++) if (e.moteurs[k].marche) return false; return true; }
    function meilleur() { for (var k = 0; k < N; k++) if (!interdit(k)) return k; return -1; }
    function kmh(v) { return Math.round(v * 3.6 / 5) * 5 + ESP + 'km/h'; }
    function metres(v) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ESP) + ESP + 'm'; }
    function auDessus(z) { return max(z, Math.ceil((L.relief + 600) / 100) * 100); }      /* jamais une descente dans la montagne */
    function eDescente(z, aide, txt) {
      z = auDessus(z);
      return et((txt || 'Descendez vers ') + metres(z), 'vol.altitude', z, aide, function () { return L.alt < z + 250; });
    }
    /* un geste dont on sait déjà qu’il sera refusé est barré d’avance */
    function sansEspoir(k) { return k === 'apu' ? I.apuHS && e.apu.phase === 'arret' : k === 'vidange' ? e.elec.alternatif < 80 && !e.carburant.vidange : false; }
    function gazReduits(k) { return function () { return min(L.gaz, e.moteurs[k].gaz) < 0.12 || arret(k); }; }

    /* étapes communes */
    function eRalenti(k) { return et('Réduisez la manette ' + du(k), mot(k) + 'gaz', 0, 'Moins de poussée, c’est moins de chaleur et une secousse plus douce quand il s’arrêtera.', gazReduits(k)); }
    function eCouper(k) { return et('Fermez le robinet de carburant ' + du(k), mot(k) + 'robinet', false, 'Sans carburant, le moteur s’arrête proprement et rien ne nourrit un feu.', function () { return !e.moteurs[k].robinet; }); }
    function eDrapeau(k) { return et('Mettez l’hélice ' + (k + 1) + ' en drapeau', mot(k) + 'drapeau', true, 'Les pales se mettent dans le vent' + ESP + ': arrêtée à plat, l’hélice freinerait autant qu’un grand disque.', function () { return e.moteurs[k].drapeau > 0.9; }, function () { return arret(k); }); }
    function eVitesse(v, aide, sens, vif) {
      v = Math.round(max(v, 1.22 * F.vitesses.vs1) * 2) / 2;                    /* jamais trop près du décrochage, volets rentrés */
      /* sans aucun moteur, la vitesse se paie en hauteur : près du sol, on ne la demande plus */
      return et('Prenez ' + kmh(v), 'vol.vitesse', v, aide, function () { return !(sens < 0) && L.haut < 500 && tousArretes() || (sens > 0 ? L.vi > v - 4 : sens < 0 ? L.vi < v + 4 : abs(L.vi - v) < 7); }, null, vif);
    }
    function eDetresse() { return et('Lancez l’appel de détresse', 'detresse', true, 'La tour écarte les autres avions, vous donne la priorité et envoie les secours au bord de la piste.'); }
    function eCabine() { return et('Prévenez la cabine', 'cabine', true, 'Ceintures serrées et objets rangés, tout le monde est prêt avant de toucher.'); }
    function eTrainSecours() { return et('Tirez la sortie de secours du train', 'train.secours', true, 'Elle libère les verrous' + ESP + ': le train tombe et se bloque par son propre poids, sans pression hydraulique.'); }
    function eVolets(aide) { return et('Sortez les volets au moteur électrique', 'volets.secours', true, aide || 'Plus lent, mais il se passe de pression hydraulique.'); }
    /* relance d’un moteur sain : couper, lancer, allumer, attendre */
    function eRelance(k, l) {
      var m = e.moteurs[k];
      l.push(et('Fermez le robinet de carburant ' + du(k), mot(k) + 'robinet', false, 'On vide d’abord le moteur du carburant qui n’a pas brûlé' + ESP + ': sinon il s’enflammerait d’un coup.', function () { return !m.robinet || m.marche || I.m[k].allume; }));
      l.push(et('Enclenchez le démarreur ' + du(k), mot(k) + 'demarrage', true, F.jet ? 'De l’air comprimé, pris au moteur voisin ou au groupe auxiliaire, fait tourner le réacteur et prépare l’allumage.' : 'Un moteur électrique lance la turbine et prépare l’allumage.', function () { return m.demarreur || m.marche || I.m[k].allume; }, function () { return m.marche ? true : m.robinet ? false : airDispo(k) || tourneAuVent(k) ? true : e.apu.phase === 'demarrage' ? Math.ceil((100 - e.apu.n) * 0.32 / I.dem) + 1 : !F.jet || !F.ligne; }));
      l.push(et('Ouvrez le robinet de carburant ' + du(k), mot(k) + 'robinet', true, 'Seulement quand il tourne assez vite' + ESP + ': avec trop peu d’air, le démarrage chaufferait dangereusement.', function () { return m.marche; }, function () { var b = airDispo(k) ? Z.bon : Z.seuil + 0.3; if (L.sol && !m.marche && !m.robinet && m.egt > 420) return Math.ceil(18 * Math.log((m.egt - L.ext) / (420 - L.ext))) || 1; return m.marche || m.robinet || m.n2 >= b ? true : m.demarreur || m.n2 > 5 ? max(1, Math.ceil((b - m.n2) / 2.2 / I.dem)) : false; }));
      return l;
    }

    /* ---------- mise en route au parking ---------- */
    def({
      id: 'miseEnRoute', titre: 'Mise en route', urgence: 0, conseil: 'Tout est vert' + ESP + ': réglez les volets et prenez la piste.',
      quand: function () { var k; if (!L.sol || I.enVol || I.depart !== 'froid' || L.vsol > 4) return false; for (k = 0; k < N; k++) if (arret(k) && !interdit(k)) return true; return !F.piston && (!I.c['degivrage.sondes'] || e.apu.phase !== 'arret'); },
      etapes: function () {
        var l = [et('Branchez la batterie', 'batterie', true, 'Elle réveille les instruments et donne le courant du démarrage.')], k;
        if (F.ligne) l.push(et('Lancez le groupe auxiliaire', 'apu', true, 'Cette petite turbine, dans la queue, fournit le courant et l’air qui lancera les réacteurs.', function () { return e.apu.marche; }));
        if (F.piston) { l.push(et('Ouvrez le robinet de carburant', 'moteur1.robinet', true, 'Il laisse l’essence aller des ailes au moteur.')); l.push(et('Lancez le démarreur', 'moteur1.demarrage', true, 'Un moteur électrique fait tourner l’hélice jusqu’aux premières explosions.', function () { return e.moteurs[0].marche; })); return l; }
        l.push(et('Mettez en marche la pompe gauche', 'pompe.gauche', true, 'Les pompes poussent le carburant des ailes vers les moteurs.')); l.push(et('Mettez en marche la pompe droite', 'pompe.droite', true, 'Une pompe par aile' + ESP + ': chaque côté nourrit ses moteurs.'));
        if (F.ligne && e.carburant.centre > 50) l.push(et('Mettez en marche la pompe centrale', 'pompe.centre', true, 'Le réservoir central se vide le premier' + ESP + ': le poids reste dans les ailes, qui fatiguent moins.'));
        for (k = 0; k < N; k++) eRelance(k, l);
        l.push(et('Chauffez les sondes de vitesse', 'degivrage.sondes', true, 'La glace ou l’eau dans ces petits tubes fausserait la vitesse affichée.'));
        if (F.ligne) l.push(et('Arrêtez le groupe auxiliaire', 'apu', false, 'Les réacteurs font maintenant tout le travail' + ESP + ': inutile de brûler du carburant en plus.', null, function () { return !tousArretes(); }));
        return l;
      }
    });

    /* ---------- moteurs ---------- */
    for (i = 0; i < N; i++) (function (k) {
      var m = e.moteurs[k], q = I.m[k];
      def({
        id: 'feu', cible: k + 1, titre: 'Feu ' + (N > 1 ? 'moteur' + ESP + (k + 1) : 'moteur'), urgence: 5, quand: function () { return m.feu; },
        conseil: N > 1 ? 'Ce moteur ne servira plus. L’avion vole bien sans lui' + ESP + ': posez-vous dès que possible.' : 'Moteur coupé, vous planez' + ESP + ': visez la piste ou le terrain dégagé le plus proche.',
        delai: function () { return (165 - q.brule) / max(0.05, q.feu * (q.nourri ? 1 : 0.12)); },
        etapes: function () {
          if (F.piston) return [
            et('Fermez le robinet de carburant', 'moteur1.robinet', false, 'Privé d’essence, le feu s’éteint presque toujours de lui-même.', function () { return !m.robinet; }),
            et('Arrêtez la pompe de secours', 'pompe.secours', false, 'Plus rien ne doit pousser d’essence vers le moteur.'),
            eVitesse(F.vitesses.vplane * 1.15, 'Un peu plus vite que le plané' + ESP + ': le vent aide à souffler les flammes.', 1)];
          return [
            eRalenti(k), eCouper(k),
            et('Tirez la poignée feu ' + du(k), mot(k) + 'feu', true, 'Elle isole le moteur' + ESP + ': plus de carburant, d’huile, d’air ni de courant. Et elle arme les extincteurs.', function () { return m.isole; }),
            et('Percutez l’extincteur' + ESP + '1', mot(k) + 'extincteur1', true, 'Le gaz étouffe le feu dans la nacelle en une dizaine de secondes.', function () { return !m.extincteurs[0] || q.feu <= 0; }, function () { return m.isole; }),
            et('Si le feu persiste, percutez l’extincteur' + ESP + '2', mot(k) + 'extincteur2', true, 'On attend trente secondes' + ESP + ': le premier a besoin de ce temps pour agir.', function () { return q.feu <= 0 || !m.extincteurs[1]; }, function () { return m.extincteurs[0] ? false : I.t - q.tPercute >= 30 ? true : Math.ceil(30 - I.t + q.tPercute); })];
        }
      });
      def({
        id: 'moteurPerdu', cible: k + 1, titre: (N > 1 ? 'Moteur' + ESP + (k + 1) : 'Moteur') + ' à arrêter', urgence: 3.5,
        quand: function () { return N > 1 && !m.feu && q.feu <= 0 && arret(k) && !!interdit(k) && !(m.isole && !m.robinet && (F.jet || m.drapeau > 0.9)) && !(tousArretes() && meilleur() < 0); },
        conseil: 'Ne cherchez pas à le relancer. Gardez de la vitesse et posez-vous dès que possible.',
        etapes: function () {
          var l = [eRalenti(k), eCouper(k)];
          if (F.extincteurs) l.push(et('Tirez la poignée feu ' + du(k), mot(k) + 'feu', true, 'Un moteur abîmé peut perdre de l’huile ou du carburant' + ESP + ': on l’isole avant que cela ne brûle.', function () { return m.isole; }));
          if (F.genre === 'turboprop') l.push(eDrapeau(k));
          return l;
        }
      });
      def({
        id: 'rallumage', cible: k + 1, titre: 'Relancer ' + (N > 1 ? 'le moteur' + ESP + (k + 1) : 'le moteur'), urgence: N > 1 ? 3.2 : 4.5,
        quand: function () { return vole() && arret(k) && !m.feu && !interdit(k) && e.carburant.utilisable > 0 && !(N > 1 && tousArretes()) && (I.t - q.tArret > 1 || q.cause === null); },
        conseil: N > 1 ? 'Relancé ou non, l’avion tient l’air sur les autres moteurs.' : 'S’il ne repart pas, gardez votre vitesse de plané et choisissez où vous poser.',
        delai: N > 1 ? null : function () { return max(0, L.haut - 40) / max(2.5, -L.vz); },
        etapes: function () {
          var l = [];
          if (F.piston) {
            l.push(eVitesse(F.vitesses.vplane, 'La vitesse de meilleur plané' + ESP + ': c’est elle qui vous emmène le plus loin.', 0));
            if (F.reservoirs.gauche) l.push(et('Changez de réservoir', 'reservoir', e.carburant.gauche > e.carburant.droite ? 'gauche' : 'droite', 'Celui que vous utilisiez est peut-être vide ou bouché' + ESP + ': prenez le plus plein.', function () { return I.reservoir === 'deux' ? min(e.carburant.gauche, e.carburant.droite) > 1 : e.carburant[I.reservoir] > 1; }));
            l.push(et('Mettez la pompe de secours', 'pompe.secours', true, 'Elle prend le relais si la pompe du moteur a lâché.'));
            l.push(et('Ouvrez le réchauffage du carburateur', 'rechauffe', true, 'De la glace s’y forme même par beau temps' + ESP + ': l’air chaud la fait fondre.'));
            l.push(et('Remettez les deux circuits d’allumage', 'magnetos', 'deux', 'L’un des deux suffit à faire tourner le moteur.', function () { return I.magneto ? I.c.magnetos !== I.magneto : I.c.magnetos === 'deux'; }));
            l.push(et('Ouvrez le robinet de carburant', 'moteur1.robinet', true, 'Sans essence, pas d’étincelle qui tienne.', function () { return m.robinet; }));
            l.push(et('Actionnez le démarreur', 'moteur1.demarrage', true, 'L’hélice tourne dans le vent' + ESP + ': souvent, il repart tout seul.', function () { return m.marche; }, function () { return m.robinet; }));
            return l;
          }
          if (L.alt > Z.plafond - 200 && L.alt > auDessus(Z.plafond - 500)) l.push(eDescente(Z.plafond - 500, 'Trop haut, l’air est trop rare pour que la flamme s’accroche.', 'Descendez sous '));
          l.push(et('Réduisez la manette ' + du(k), mot(k) + 'gaz', 0, 'Il doit repartir au ralenti, sans à-coup.', function () { return m.gaz < 0.12; }, null));
          eRelance(k, l);
          l.push(et('Rendez-lui sa manette', mot(k) + 'gaz', 1, 'Il tourne rond' + ESP + ': il peut de nouveau suivre les autres.', function () { return m.marche && m.gaz > 0.9; }, function () { return m.marche; }));
          return l;
        }
      });
      def({
        id: 'pompage', cible: k + 1, titre: 'Pompage ' + du(k), urgence: 4, quand: function () { return q.pompe || (q.aPompe && m.marche); },
        conseil: 'S’il recommence, laissez-le réduit' + ESP + ': il fournit encore le courant et la pression hydraulique.', delai: function () { return 55 - q.tPompe; },
        etapes: function () {
          return [
            et('Réduisez la manette ' + du(k), mot(k) + 'gaz', 0, 'L’air a décollé des ailettes et reflue' + ESP + ': en réduisant, il se recolle.', function () { return min(L.gaz, m.gaz) < 0.12; }),
            et('Remettez les gaz en douceur', mot(k) + 'gaz', q.vib > 3 ? 0.3 : q.recule < 1 ? 0.6 : 1, q.vib > 3 ? 'Un tiers seulement' + ESP + ': il vibre, une pale est sans doute abîmée.' : q.recule < 1 ? 'Pas au-delà de 60' + ESP + '%' + ESP + ': au-dessus, il recommencerait.' : 'Lentement, en écoutant' + ESP + ': plus de détonation, plus de souci.', function () { return !q.pompe && m.gaz > 0.25; }, function () { return q.pompe ? (q.calme > 0 ? max(1, Math.ceil(4 - q.calme)) : false) : true; })];
        }
      });
      def({
        id: 'huile', cible: k + 1, titre: 'Fuite d’huile ' + du(k), urgence: 3.3, quand: function () { return m.marche && (AM[k].huile._on || AM[k].huileBaisse._on); },
        conseil: N > 1 ? 'Mieux vaut un moteur arrêté qu’un moteur bloqué' + ESP + ': posez-vous dès que possible.' : 'Le moteur peut se bloquer d’une minute à l’autre' + ESP + ': restez à portée d’une piste.',
        delai: function () { return q.fuiteHuile > 0 || q.tSec > 0 ? max(0, (q.huileQ - 0.1) / max(1e-4, q.fuiteHuile * (0.35 + 0.65 * q.u))) + (60 - q.tSec) / usure(q.u) : 999; },
        etapes: function () {
          if (N === 1) return [et('Réduisez les gaz à moitié', 'gaz', 0.45, 'Un moteur qui force moins résiste bien plus longtemps au manque d’huile.', function () { return L.gaz < 0.52; }), eDetresse()];
          return F.genre === 'turboprop' ? [eRalenti(k), eCouper(k), eDrapeau(k)] : [eRalenti(k), eCouper(k)];
        }
      });
      def({
        id: 'vibrations', cible: k + 1, titre: 'Vibrations ' + du(k), urgence: 2.5, quand: function () { return m.marche && q.vib > 3 && !q.pompe; },
        conseil: 'Laissez-le réduit jusqu’à l’atterrissage. Si les secousses reviennent, coupez-le.', delai: function () { return 170 - q.tVib; },
        etapes: function () { return [et('Réduisez la manette ' + du(k) + ' à un tiers', mot(k) + 'gaz', 0.3, 'Une pale abîmée tourne moins vite' + ESP + ': elle secoue moins et ne lâchera pas.', function () { return m.marche && min(L.gaz, m.gaz) < 0.36; }, null, true)]; }
      });
      if (!F.piston) def({
        id: 'demarrageChaud', cible: k + 1, titre: 'Démarrage trop chaud', urgence: 4.2, quand: function () { return !m.marche && !m.hs && q.allume && m.egt > Z.limiteDem - 20 && q.chaud; },
        conseil: 'Laissez-le refroidir, puis recommencez le démarrage.', delai: function () { return 24 - q.tChaud; },
        etapes: function () { return [
          et('Fermez le robinet de carburant ' + du(k), mot(k) + 'robinet', false, 'Trop de carburant pour trop peu d’air' + ESP + ': on coupe avant d’abîmer la turbine.', function () { return !m.robinet; }),
          et('Gardez le démarreur enclenché', mot(k) + 'demarrage', true, 'Il souffle de l’air frais dans le moteur et le refroidit.', function () { return m.demarreur || m.egt < 350; }, function () { return !m.robinet; })]; }
      });
      if (N > 1) def({
        id: 'drapeau', cible: k + 1, titre: 'Hélice ' + (k + 1) + ' à plat', urgence: 3.8, quand: function () { return AM[k].drapeau._on && !m.feu; }, conseil: 'L’avion tire bien moins de ce côté une fois l’hélice en drapeau.',
        etapes: function () { return [eCouper(k), eDrapeau(k)]; }
      });
      def({
        id: 'generatrice', cible: k + 1, titre: 'Alternateur' + (N > 1 ? ESP + (k + 1) : '') + ' en panne', urgence: 2, quand: function () { return m.marche && I.genHS[k] && !(N > 1 && e.elec.alternatif === 0) && !m.isole; },
        conseil: N > 1 ? 'Les autres alternateurs suffisent, sans les équipements de confort.' : 'Le moteur tourne sans courant. Les volets et la radio, non' + ESP + ': posez-vous avant que la batterie soit vide.',
        etapes: function () {
          var c = 'generatrice' + (k + 1), l = [
            et('Coupez l’alternateur' + (N > 1 ? ESP + (k + 1) : ''), c, false, 'Un disjoncteur qui a sauté se réarme en deux gestes' + ESP + ': d’abord, arrêt.', function () { return !I.c[c] || !I.genHS[k]; }),
            et('Remettez-le en marche', c, true, 'S’il tient, tout est réglé. Sinon, n’insistez pas.', function () { return !I.genHS[k] || (l[0].faite && I.c[c]); }, function () { return !I.c[c]; })];
          if (F.ligne) l.push(et('Lancez le groupe auxiliaire', 'apu', true, 'Son alternateur remplace celui qui manque.', function () { return e.apu.phase !== 'arret' || !I.genHS[k]; }, null));
          if (F.piston) l.push(et('Coupez les équipements superflus', 'delestage', true, 'La batterie tiendra trois fois plus longtemps.', function () { return I.c.delestage || !I.genHS[k]; }));
          return l;
        }
      });
      if (F.inverseurs) def({
        id: 'inverseur', cible: k + 1, titre: 'Inverseur ' + (k + 1) + ' en panne', urgence: 1, quand: function () { return I.m[k].invHS && !(L.sol && L.vsol < 5); },
        conseil: 'À l’atterrissage, l’avion tirera vers l’autre côté' + ESP + ': tenez l’axe au palonnier.',
        etapes: function () { return F.ligne ? [et('Réglez le freinage automatique sur Moyen', 'autofrein', 2, 'Les freins feront une part du travail de l’inverseur.', function () { return e.freins.autofrein >= 2; })] : [eDetresse()]; }
      });
    })(i);
    function vole() { return !L.sol && !L.eau && I.enVol; }

    if (N > 1) def({
      id: 'tousArretes', titre: 'Tous les moteurs sont arrêtés', urgence: 5.2, quand: function () { return vole() && tousArretes() && meilleur() >= 0 && e.carburant.utilisable > 0; },
      conseil: 'Un avion plane' + ESP + ': depuis 3' + ESP + '000' + ESP + 'm, il vous reste plus de quarante kilomètres. Gardez la vitesse et tournez vers une piste.', delai: function () { return max(0, L.haut - 40) / max(4, -L.vz); },
      etapes: function () {
        var k = meilleur(), l = [];
        if (F.ligne) l.push(et('Sortez l’éolienne de secours', 'eolienne', true, 'Le vent de la course la fait tourner' + ESP + ': elle donne un peu de courant et de pression pour les gouvernes.', function () { return I.eolienne || !tousArretes(); }));
        l.push(eVitesse(F.vitesses.vplane, 'La vitesse de meilleur plané' + ESP + ': la plus longue distance pour chaque mètre perdu.', 1));
        if (F.ligne) l.push(et('Lancez le groupe auxiliaire', 'apu', true, 'Il donnera l’air comprimé qu’il faut pour relancer un réacteur.', function () { return e.apu.phase !== 'arret' || !tousArretes(); }));
        l.push(et('Ouvrez l’intercommunication', 'intercom', true, 'Le moteur que l’on relance pourra puiser dans tous les réservoirs.', function () { return e.carburant.intercom || !tousArretes(); }));
        eRelance(k, l); l.push(eDetresse());
        return l;
      }
    });
    def({
      id: 'planer', titre: 'Plus de moteur' + ESP + ': planez', urgence: 5.1, quand: function () { return vole() && tousArretes() && (meilleur() < 0 || e.carburant.utilisable <= 0) && !quelqueFeu(); },
      conseil: 'Visez une piste, ou un grand terrain plat face au vent. Mieux vaut arriver un peu haut que trop court.', delai: function () { return max(0, L.haut - 40) / max(2.5, -L.vz); },
      etapes: function () {
        var l = [eVitesse(F.vitesses.vplane, 'Ni plus vite, ni plus lentement' + ESP + ': c’est là que l’avion plane le plus loin.', 0)];
        if (F.piston && e.moteurs[0].hs) l.push(eCouper(0));
        if (F.ligne) l.push(et('Sortez l’éolienne de secours', 'eolienne', true, 'Elle garde vivants les gouvernes et les instruments essentiels.'));
        l.push(eDetresse());
        if (F.rentrant) l.push(et('Sortez le train en secours, piste assurée', 'train.secours', true, 'Le plus tard possible' + ESP + ': sorti, il raccourcit beaucoup le plané.', function () { return e.train.jambes[1] > 0.97; }, function () { return L.haut < 450; }));
        return l;
      }
    });
    function quelqueFeu() { for (var k = 0; k < N; k++) if (e.moteurs[k].feu) return true; return false; }

    /* ---------- carburant ---------- */
    if (F.piston) {
      def({ id: 'pompeCarburant', titre: 'Pompe à carburant en panne', urgence: 4, quand: function () { return I.pompeHS.gauche && e.moteurs[0].marche; }, conseil: 'La pompe électrique suffit pour tout le vol. Laissez-la en marche.',
        etapes: function () { return [et('Mettez la pompe de secours', 'pompe.secours', true, 'Électrique, elle remplace la pompe entraînée par le moteur.')]; } });
      if (F.reservoirs.gauche) def({ id: 'fuite', titre: 'Fuite de carburant', urgence: 3.4, quand: function () { return AL.fuite._on && !L.sol; }, conseil: 'Posez-vous avec le réservoir intact, sans attendre.', delai: function () { return e.carburant.autonomie; },
        etapes: function () { var bon = I.fuite.cote === 'gauche' ? 'droite' : 'gauche'; return [et('Passez sur le réservoir ' + (bon === 'gauche' ? 'gauche' : 'droit'), 'reservoir', bon, 'L’autre se vide' + ESP + ': le moteur finirait par y aspirer de l’air.'), eDetresse()]; } });
      if (F.reservoirs.gauche) def({ id: 'desequilibre', titre: 'Carburant déséquilibré', urgence: 1.2, quand: function () { return AL.desequilibre._on && !AL.fuite._on && !L.sol; }, conseil: 'Remettez le sélecteur sur Les deux quand les ailes seront égales.',
        etapes: function () { var lourd = e.carburant.desequilibre > 0 ? 'droite' : 'gauche'; return [et('Passez sur le réservoir ' + (lourd === 'gauche' ? 'gauche' : 'droit'), 'reservoir', lourd, 'En brûlant d’abord l’essence de l’aile lourde, l’avion se remet d’aplomb.')]; } });
    } else {
      def({
        id: 'fuite', titre: 'Fuite de carburant', urgence: 3.6, quand: function () { return !!I.fuite && AL.fuite._on && !L.sol && e.carburant.fuite > 0; }, delai: function () { return e.carburant.autonomie; },
        conseil: 'La fuite est arrêtée avec son moteur. Équilibrez les ailes, puis posez-vous.',
        etapes: function () {
          var k = I.fuite.moteur;
          return [
            et('Fermez l’intercommunication', 'intercom', false, 'Ouverte, elle viderait aussi le réservoir intact par la même fuite.'),
            eRalenti(k), et('Fermez le robinet de carburant ' + du(k), mot(k) + 'robinet', false, 'La fuite est sur la tuyauterie de ce moteur' + ESP + ': en fermant, on la coupe à la source.', function () { return !e.moteurs[k].robinet; })];
        }
      });
      def({
        id: 'pompeCarburant', titre: 'Pompe à carburant en panne', urgence: 2.2, quand: function () { return (I.pompeHS.gauche || I.pompeHS.droite) && !L.sol && !AL.fuite._on; },
        conseil: 'Surveillez l’équilibre des ailes' + ESP + ': un seul réservoir nourrit maintenant tous les moteurs.',
        etapes: function () { return [et('Ouvrez l’intercommunication', 'intercom', true, 'La pompe de l’autre aile nourrira les deux côtés. Sans elle, au-dessus de 4' + ESP + '500' + ESP + 'm, le moteur s’éteindrait.')]; }
      });
      def({
        id: 'desequilibre', titre: 'Carburant déséquilibré', urgence: 1.4, quand: function () { return AL.desequilibre._on && !L.sol && !(e.carburant.fuite > 0) && e.elec.alternatif > 80; },
        conseil: 'L’avion ne tirera plus d’un côté.',
        etapes: function () {
          var sens = e.carburant.desequilibre > 0 ? -1 : 1;
          return [et('Transférez vers l’aile ' + (sens < 0 ? 'gauche' : 'droite'), 'transfert', sens, 'Une pompe déplace le carburant de l’aile lourde vers l’aile légère, et s’arrête toute seule à l’équilibre.', function () { return abs(e.carburant.desequilibre) < F.seuil * 0.3; })];
        }
      });
      def({
        id: 'carburantBas', titre: 'Carburant presque épuisé', urgence: 3, quand: function () { return AL.fuelMin._on && !tousArretes(); }, delai: function () { return e.carburant.autonomie; }, conseil: 'Posez-vous tout de suite, sans remise de gaz possible.',
        etapes: function () { return [et('Ouvrez l’intercommunication', 'intercom', true, 'Le peu qui reste servira à tous les moteurs, jusqu’à la dernière goutte.', function () { return e.carburant.intercom || e.carburant.fuite > 0; }), eDetresse()]; }
      });
    }
    if (F.ligne) def({
      id: 'transfert', titre: 'Réservoir central bloqué', urgence: 1.1, quand: function () { return I.centreBloque && !L.sol; }, conseil: 'Comptez seulement sur le carburant des ailes, et raccourcissez le vol au besoin.',
      etapes: function () { return [et('Arrêtez la pompe centrale', 'pompe.centre', false, 'Elle tourne à vide et chauffe pour rien.')]; }
    });

    /* ---------- électricité ---------- */
    if (F.ligne || F.genre === 'turboprop') {
      def({
        id: 'electrique', titre: 'Panne électrique totale', urgence: 4.4, quand: function () { return vole() && e.elec.alternatif === 0 && !tousArretes(); }, delai: function () { return e.elec.essentiel > 80 ? null : e.elec.batterie * (F.ligne ? 780 : 960) * (I.c.delestage ? 3.2 : 1); },
        conseil: 'Les moteurs tournent sans courant. Posez-vous à la première piste, avec les instruments essentiels.',
        etapes: function () {
          var l = [et('Coupez tout ce qui est superflu', 'delestage', true, 'La batterie n’alimente plus que l’essentiel et tient trois fois plus longtemps.')], k;
          if (F.ligne) { l.push(et('Sortez l’éolienne de secours', 'eolienne', true, 'Une petite hélice dans le vent fait assez de courant pour l’essentiel.')); l.push(et('Lancez le groupe auxiliaire', 'apu', true, 'Son alternateur peut tout remplacer, si le réseau l’accepte.', function () { return e.apu.phase !== 'arret'; })); }
          for (k = 0; k < min(2, N); k++) rearmer(k, l);
          return l;
        }
      });
      def({
        id: 'fumee', titre: 'Fumée dans l’avion', urgence: 4.6, quand: function () { return AL.fumee._on; }, delai: function () { return I.fumee ? 190 - I.tFumee : null; }, conseil: 'Fumée dissipée ou non, posez-vous dès que possible.',
        etapes: function () {
          var l = [
            et('Mettez les masques', 'masques', true, 'D’abord respirer et y voir clair' + ESP + ': le reste vient après.'),
            et('Coupez les équipements de confort', 'delestage', true, 'C’est le plus souvent un four ou un ventilateur qui surchauffe' + ESP + ': sans courant, il refroidit.')], k = I.fumee, tc = -1;
          if (k > 0) l.push(et('La fumée continue' + ESP + ': coupez l’alternateur' + ESP + k, 'generatrice' + k, false, 'C’est lui qui chauffe. Les autres sources suffisent à l’avion.', function () { return !e.elec.generatrices[k - 1] && !I.c['generatrice' + k]; }, function () { if (!I.c.delestage) return false; if (tc < 0) tc = I.t; return I.t - tc > 10 ? true : Math.ceil(10 - I.t + tc); }));
          l.push(eDetresse());
          return l;
        }
      });
    }
    function rearmer(k, l) {
      var c = 'generatrice' + (k + 1), un = et('Coupez l’alternateur' + ESP + (k + 1), c, false, 'On tente de le réarmer' + ESP + ': arrêt, puis marche.', function () { return !I.c[c] || e.elec.alternatif > 0; });
      l.push(un); l.push(et('Remettez l’alternateur' + ESP + (k + 1) + ' en marche', c, true, 'S’il tient, le courant revient partout.', function () { return I.c[c] && un.faite; }, function () { return !I.c[c]; }));
    }

    /* ---------- hydraulique et commandes ---------- */
    if (F.hydro) {
      F.hydro.split('').forEach(function (X) {
        def({
          id: 'hydraulique', cible: X, titre: 'Circuit hydraulique' + ESP + X + ' en panne', urgence: 2.4, quand: function () { return AH[X]._on && e.hydro[X].quantite < 0.4; },
          conseil: X === 'A' ? 'Le train ne descendra que par la sortie de secours.' : X === 'B' ? 'Les freins passent sur l’autre circuit, un peu moins forts.' : 'Les deux autres circuits suffisent aux gouvernes.',
          etapes: function () {
            var l = [et('Arrêtez la pompe' + ESP + X, 'pompe' + X, false, 'Sans liquide, elle tournerait à vide et surchaufferait.')];
            if (X === 'B' && F.volets) l.push(eVolets('Le circuit' + ESP + 'B poussait les volets' + ESP + ': le moteur électrique prend le relais, plus lentement.'));
            return l;
          }
        });
      });
      def({
        id: 'hydrauliqueTotale', titre: 'Plus de pression hydraulique', urgence: 4.8, quand: function () { return AL.hydroNulle._on && vole() && !(tousArretes() && meilleur() >= 0); },
        conseil: 'Commandes lourdes et lentes' + ESP + ': petits gestes, longtemps à l’avance, et une longue finale bien droite.',
        etapes: function () {
          var l = [];
          if (F.ligne) l.push(et('Sortez l’éolienne de secours', 'eolienne', true, 'Si le circuit' + ESP + 'C a encore du liquide, elle lui rend sa pression.'));
          l.push(eVitesse(F.vitesses.vref * 1.3, 'Assez vite pour que les gouvernes répondent, assez lentement pour ne pas trop forcer.', 0));
          if (F.volets) l.push(eVolets()); l.push(eDetresse()); l.push(eCabine());
          l.push(et('Sortez le train en secours', 'train.secours', true, 'Assez tôt' + ESP + ': il met plus de temps à descendre et ne remontera plus.', function () { return e.train.jambes[1] > 0.97 || e.train.secours && L.train > 0.97; }, function () { return L.haut < 1000; }));
          return l;
        }
      });
    }
    def({
      id: 'gouverne', titre: 'Gouverne dure', urgence: 2.6, quand: function () { return AL.gouverne._on && !(L.sol && L.vsol < 5); }, conseil: 'Virages larges, gestes doux. Si une gouverne répond mal, aidez-vous des gaz et des autres commandes.',
      etapes: function () { return [eVitesse(F.vitesses.vref * 1.45, 'À vitesse moyenne, la gouverne garde de l’effet sans trop d’effort.', 0), eDetresse()]; }
    });

    /* ---------- air ---------- */
    if (F.ligne) {
      def({
        id: 'decompression', titre: 'Décompression', urgence: 5.1, quand: function () { return AL.cabine._on || (I.cabine.trou > 0 && I.cabine.trou < 60 && e.cabine.altitude > 2600 && !L.sol); }, delai: function () { return e.cabine.masques || e.cabine.altitude < 3900 ? null : e.cabine.lucidite * (45 + 330 * pow(borne((9500 - e.cabine.altitude) / 5600, 0, 1), 1.6)); },
        conseil: function () { return auDessus(3000) > 3000 ? 'Gardez les masques au-dessus des montagnes, puis descendez sous 3' + ESP + '000' + ESP + 'm dès que le relief s’abaisse.' : 'Sous 3' + ESP + '000' + ESP + 'm, on respire normalement. Gardez cette altitude et posez-vous.'; },
        etapes: function () {
          var z = auDessus(3000);
          return [
            et('Mettez les masques', 'masques', true, 'À haute altitude, il ne reste que quelques dizaines de secondes de lucidité.'),
            eDescente(z, 'Plus bas, l’air redevient assez dense pour respirer.'),
            et('Sortez les aérofreins', 'aerofreins', 1, 'Ils permettent de descendre vite sans prendre trop de vitesse.', function () { return L.aero > 0.5 || L.alt < z + 1200 || I.aeroHS; }),
            eDetresse(),
            et('Rentrez les aérofreins', 'aerofreins', 0, 'En palier, ils ne feraient que gaspiller du carburant.', function () { return L.aero < 0.1; }, function () { return L.alt < z + 300; })];
        }
      });
      def({
        id: 'pressurisation', titre: 'La cabine perd sa pression', urgence: 3.1, quand: function () { return (AL.cabineLente._on || AL.cabine._on) && !(I.cabine.trou > 0) && !L.sol; }, conseil: 'Si la cabine continue de monter, descendez vers 3' + ESP + '000' + ESP + 'm.',
        etapes: function () { return [et('Passez sur le régulateur de secours', 'pressurisation', 'secours', 'La vanne qui laisse sortir l’air est restée ouverte' + ESP + ': le second régulateur la referme.')]; }
      });
    }
    def({
      id: 'vitre', titre: 'Pare-brise fêlé', urgence: 2.8, quand: function () { return e.cabine.vitre > 0 && !I.vitreFinie && !L.sol; }, delai: function () { var x = fatigueVitre(); return x > 0.05 ? (300 - I.tVitre) / x : null; }, conseil: 'La vitre a plusieurs couches' + ESP + ': les autres tiennent, si on les ménage.',
      etapes: function () {
        var l = [eVitesse(F.vitesses.vne * 0.44, 'Deux fois moins vite, le vent pousse quatre fois moins fort sur la vitre.', -1)];
        if (F.ligne) l.push(eDescente(3000, 'Moins d’écart de pression entre la cabine et le dehors, c’est moins d’effort sur la vitre.'));
        return l;
      }
    });

    /* ---------- givre et sondes ---------- */
    def({
      id: 'givre', titre: 'Glace sur les ailes', urgence: 3, repete: 40, quand: function () { return AL.givre._on && !L.sol; }, conseil: 'La glace alourdit l’avion et lui vole de la portance' + ESP + ': gardez plus de vitesse que d’habitude.',
      etapes: function () {
        var l = [], z = auDessus(Math.round(max(600, L.alt - 1200) / 100) * 100), bas = L.alt - z > 250;
        if (F.aileDegivree) l.push(et('Dégivrez les ailes', 'degivrage.ailes', true, F.ligne ? 'De l’air chaud pris aux réacteurs passe dans le bord des ailes et décolle la glace.' : 'Des boudins se gonflent au bord des ailes et cassent la glace.'));
        if (!F.aileDegivree || I.ailesHS) {
          if (bas) l.push(et('Descendez vers ' + metres(z), 'vol.altitude', z, 'Plus bas, il fait plus doux' + ESP + ': la glace fond et ne revient pas.', function () { return L.alt < z + 120 || L.ext > 3; }));
          l.push(eVitesse(F.vitesses.vref * 1.5, 'Une aile glacée décroche plus tôt' + ESP + ': de la vitesse, c’est de la marge.', 1));
        }
        return l;
      }
    });
    def({
      id: 'givreMoteurs', titre: F.piston ? 'Le carburateur givre' : 'Glace dans les moteurs', urgence: 3.7, quand: function () { return AL.givreMoteurs._on && !L.sol && !tousArretes(); },
      conseil: F.piston ? 'Le moteur tousse quelques secondes pendant que la glace fond, puis repart franchement.' : 'Laissez le dégivrage tant que vous êtes dans les nuages.',
      etapes: function () { return [F.piston ? et('Ouvrez le réchauffage du carburateur', 'rechauffe', true, 'L’air chaud de l’échappement fait fondre la glace qui étouffe le moteur.') : et('Dégivrez les moteurs', 'degivrage.moteurs', true, 'Avalée d’un bloc, cette glace abîmerait les ailettes ou éteindrait la flamme.')]; }
    });
    def({
      id: 'sondes', titre: 'Vitesse indiquée douteuse', urgence: 4.3, quand: function () { return AL.sondes._on && !L.sol; }, conseil: 'Ne croyez plus ce cadran' + ESP + ': assiette et puissance habituelles donnent la vitesse habituelle.',
      etapes: function () {
        var l = [et('Réglez une puissance connue', 'gaz', 0.6, 'Nez à peine levé, gaz à 60' + ESP + '%' + ESP + ': l’avion garde de lui-même une vitesse sûre.', function () { return L.gaz > 0.4 && L.gaz < 0.8; }),
          et('Chauffez les sondes', 'degivrage.sondes', true, 'La glace qui bouche le petit tube fond en une minute à peine.')];
        if (!F.piston) l.push(et('Passez sur la sonde de secours', 'sonde.secours', true, 'Elle est de l’autre côté du nez, avec son propre chauffage.'));
        return l;
      }
    });

    /* ---------- train, freins, volets ---------- */
    if (F.rentrant) {
      def({
        id: 'train', titre: 'Le train ne sort pas', urgence: 3.45, quand: function () { return !L.sol && !L.eau && L.levier && (I.trainHS || force('A') < 0.5) && e.train.jambes[1] < 0.97 && I.tTrain > 4; }, conseil: 'Trois voyants verts' + ESP + ': le train est verrouillé, posez-vous normalement. Il ne se rentrera plus.',
        etapes: function () { return [eTrainSecours(), et('Attendez les trois voyants verts', null, null, 'Chaque jambe doit se verrouiller avant de porter l’avion.', function () { return e.train.jambes[0] > 0.97 && e.train.jambes[1] > 0.97 && e.train.jambes[2] > 0.97; })]; }
      });
      def({
        id: 'jambe', titre: 'Une jambe de train n’est pas sortie', urgence: 3.5, quand: function () { return AL.jambe._on && !(L.sol && L.vsol < 3); },
        conseil: function () { return I.jambeHS[0] ? 'Posez les deux jambes principales, gardez le nez en l’air tant que la vitesse le permet, puis laissez-le descendre en douceur.' : 'Posez-vous sur la jambe sortie, puis freinez franchement' + ESP + ': c’est ce qui garde l’avion dans l’axe quand l’autre côté racle la piste.'; },
        etapes: function () {
          var l = [eTrainSecours(), eCabine(), eDetresse()];
          if (F.vidange && e.carburant.total > F.mini * 1.6) l.push(et('Videz le carburant en trop', 'vidange', true, 'Un avion léger se pose plus lentement, et il restera moins de carburant à bord.', function () { return e.carburant.total <= F.mini * 1.1 || L.haut < 300 || L.haut < 340 && !e.carburant.vidange; }));
          return l;
        }
      });
    }
    def({
      id: 'pneu', titre: 'Pneu éclaté', urgence: 1.8, quand: function () { return AL.pneu._on && !(L.sol && L.vsol < 5) && !L.sol; }, conseil: 'Au toucher, l’avion tirera du côté du pneu crevé' + ESP + ': contrez au palonnier et freinez peu.',
      etapes: function () { return F.ligne ? [et('Réglez le freinage automatique sur Doux', 'autofrein', 1, 'Un freinage fort userait la jante et tirerait davantage de travers.'), eDetresse()] : [eDetresse()]; }
    });
    def({
      id: 'freins', titre: 'Freins affaiblis', urgence: 2.1, quand: function () { return (AL.freins._on || AL.patin._on) && !L.sol; }, conseil: 'Choisissez la piste la plus longue, touchez tôt, et servez-vous de tout ce qui freine l’avion dans l’air.',
      etapes: function () { return F.ligne ? [et('Arrêtez le freinage automatique', 'autofrein', 0, I.patinHS ? 'Sans antipatinage, une roue bloquée éclate' + ESP + ': freinez vous-même, par petites touches.' : 'Mieux vaut doser vous-même ce qu’il reste de freins.'), eDetresse()] : [eDetresse()]; }
    });
    def({
      id: 'freinsChauds', titre: 'Freins très chauds', urgence: 1.7, quand: function () { return AL.freinsChauds._on; }, conseil: 'Ne serrez pas le frein de parc et gardez vos distances' + ESP + ': les pneus peuvent se dégonfler tout seuls, exprès, pour ne pas éclater.',
      etapes: function () { return [et('Prévenez les secours', 'detresse', true, 'Ils viennent refroidir les roues avec des ventilateurs.', function () { return I.c.detresse || !L.sol; }), et('Laissez refroidir les freins', null, null, 'Dans l’air frais, comptez plusieurs minutes. En vol, le train sorti aide beaucoup.', function () { return max(e.freins.temperature[0], e.freins.temperature[1]) < 350; })]; }
    });
    if (F.volets) {
      def({
        id: 'volets', titre: 'Volets bloqués', urgence: 2.3, tient: true, quand: function () { return I.voletsHS > 0 && AL.volets._on && !L.sol; }, conseil: 'Sans tous les volets, l’avion se pose plus vite' + ESP + ': longue piste, longue finale, et freinez franchement.',
        etapes: function () {
          var l = [];
          if (F.hydro) l.push(et('Essayez le moteur électrique des volets', 'volets.secours', true, 'Il pousse les volets autrement, lentement. S’ils sont coincés, ils ne bougeront pas.'));
          l.push(eVitesse(F.vitesses.vref * 1.25, 'Un quart de plus que d’habitude' + ESP + ': l’aile lisse a besoin de vitesse pour porter.', 1, true));
          if (F.ligne) l.push(et('Réglez le freinage automatique sur Fort', 'autofrein', 3, 'Vous toucherez plus vite' + ESP + ': il faudra plus de freins pour s’arrêter.'));
          return l;
        }
      });
      def({
        id: 'voletsDissym', titre: 'Volets dissymétriques', urgence: 3.55, tient: true, quand: function () { return AL.dissym._on && !L.sol; }, conseil: 'Inclinez un peu du côté qui se relève, et gardez une approche rapide.',
        etapes: function () { return [et('Ne touchez plus aux volets', 'volets', Math.round(L.volets * 100) / 100, 'Les bouger encore pourrait augmenter l’écart entre les deux ailes.', function () { return abs(L.vCons - L.volets) < 0.08; }), eVitesse(F.vitesses.vref * 1.3, 'Plus vite, les ailerons ont plus de force pour tenir l’avion à plat.', 1, true), eDetresse()]; }
      });
    }
    if (F.ligne) def({
      id: 'aerofreins', titre: 'Aérofreins bloqués', urgence: 1.3, quand: function () { return I.aeroHS && !L.sol; }, conseil: 'Descendez plus tôt et plus doucement. À l’atterrissage, comptez sur les inverseurs et les freins.',
      etapes: function () { return [et('Rangez leur levier', 'aerofreins', 0, 'S’ils se débloquaient d’un coup, l’avion plongerait.', function () { return L.aero < 0.1; }), et('Réglez le freinage automatique sur Fort', 'autofrein', 3, 'Sans aérofreins, les roues portent moins et freinent moins bien.')]; }
    });
    if (F.piston) def({
      id: 'magneto', titre: 'Le moteur a des ratés', urgence: 2.7, quand: function () { return AL.magneto._on; }, conseil: 'Un seul circuit d’allumage suffit jusqu’à l’atterrissage.',
      etapes: function () { var bon = I.magneto === 'gauche' ? 'droite' : 'gauche'; return [et('Passez sur l’allumage ' + (bon === 'gauche' ? 'gauche' : 'droit'), 'magnetos', bon, 'On isole le circuit malade' + ESP + ': l’autre fait tourner le moteur tout seul.')]; }
    });

    /* ---------- suivi ---------- */
    function ordonner(a, b) { return (a.finie ? 1 : 0) - (b.finie ? 1 : 0) || b.urgence - a.urgence || a.depuis - b.depuis; }
    function creerProc(d, n) {
      var p = { id: d.id, titre: d.titre, urgence: d.urgence, cible: d.cible === undefined ? null : d.cible, conseil: typeof d.conseil === 'function' ? d.conseil() : d.conseil, delai: null, finie: false, depuis: I.t, etapes: d.etapes(), _n: n, _fin: 0, _vu: JSON.stringify([e, I, L]) };       /* ce qu’elle a vu en naissant : la reprise la rebâtit à l’identique */
      actives[n] = p; s.procedures.push(p); trier = true;
      return p;
    }
    function suivre() {
      var n, d, p, q, j, x, tout, r;
      for (n = 0; n < DEF.length; n++) {
        d = DEF[n]; p = actives[n]; q = d.quand();
        if (!p) {
          if (!q) { I.procs[n] = 0; continue; }
          if (I.procs[n] && !(d.repete && I.t - I.procs[n] > d.repete)) continue;     /* déjà menée à son terme, et la situation dure */
          p = creerProc(d, n); I.procs[n] = I.t || 1; ev('procedure', 'id', p.id, 'finie', false);
        }
        tout = true;
        for (j = 0; j < p.etapes.length; j++) {
          x = p.etapes[j];
          if (!x.faite || x._v) x.faite = !!x._f();
          if (x.cle) { r = I.refus[x.cle]; x.impossible = !x.faite && (r !== undefined && I.t - r < 30 || sansEspoir(x.cle)); }
          if (!x.faite) { r = x._p ? x._p() : true; x.prete = r === true; x.attente = typeof r === 'number' ? r : 0; if (!x.impossible) tout = false; } else { x.prete = true; x.attente = 0; }
        }
        r = d.delai ? d.delai() : null; p.delai = r === null || !(r < 3600) ? null : max(0, Math.round(r));
        if ((tout || !q) && !p.finie) { p._fin += 0.2; if (p._fin > 0.9) { p.finie = true; p._fin = I.t; trier = true; ev('procedure', 'id', p.id, 'finie', true); } } else if (!p.finie) p._fin = 0;
        else if (q && !tout) { p.finie = false; p._fin = 0; trier = true; }
        if (p.finie && I.t - p._fin > 7 && !(d.tient && q)) { actives[n] = null; for (j = 0; j < s.procedures.length; j++) if (s.procedures[j] === p) { s.procedures.splice(j, 1); break; } I.procs[n] = q ? I.t : 0; }
      }
      if (trier) { trier = false; s.procedures.sort(ordonner); }
    }
    function guetter() { alerter(); suivre(); }

    var SUITE = { cle: null, valeur: null, txt: '', aide: '', procedure: '' };
    s.suivante = function () {
      var n, j, p, x, r;
      s.attente = null;
      for (n = 0; n < s.procedures.length; n++) {
        p = s.procedures[n];
        if (p.finie) continue;
        for (j = 0; j < p.etapes.length; j++) {
          x = p.etapes[j];
          if (x.faite || x.impossible || !x.cle) continue;
          if (!x.prete) { if (!s.attente) s.attente = x.attente ? x.txt + ' (dans ' + x.attente + ESP + 's)' : null; break; }
          r = ORDRES[x.cle] ? I.ordres[x.cle] === x.valeur && I.t - I.tOrdre[x.cle] < 40 : s.lire(x.cle) === x.valeur;
          if (r) { if (!s.attente) s.attente = 'En cours' + ESP + ': ' + x.txt.charAt(0).toLowerCase() + x.txt.slice(1); if (ORDRES[x.cle]) continue; break; }
          SUITE.cle = x.cle; SUITE.valeur = x.valeur; SUITE.txt = x.txt; SUITE.aide = x.aide; SUITE.procedure = p.titre;
          return SUITE;
        }
      }
      return null;
    };

    /* ================================================================ les pannes */

    /*
     * gravite de 1 à 5 : jusqu’à 3, le cas simple (un extincteur suffit, le secours répond, ça se réarme) ; 4 et 5, le cas difficile.
     * Sans gravite, le hasard (reproductible : graine) choisit, deux fois sur trois le cas simple. Même chose pour le moteur et le côté.
     */
    s.panne = function (nom, op) {
      var C = CATALOGUE[nom], k, q, g, dur, cote, X, x, fait = true;
      s.refus = null;
      if (!C || C.avions.indexOf(id) < 0) { s.refus = 'Cette panne ne concerne pas cet avion'; return false; }
      op = op || {};
      g = nb(op.gravite, 0); if (!g) g = alea() < 0.66 ? 3 : 4; dur = g >= 4;
      k = nb(op.moteur, 0) ? borne(Math.round(op.moteur), 1, N) - 1 : Math.floor(alea() * N * 0.9999);
      cote = op.cote === 'gauche' || op.cote === 'droite' || (op.cote === 'avant' && (nom === 'jambe' || nom === 'pneu')) ? op.cote : (alea() < 0.5 ? 'gauche' : 'droite');
      if (!nb(op.moteur, 0) && (nom === 'fuite' || nom === 'pompeCarburant') && op.cote) for (k = 0; k < N - 1 && COTES[F.cote[k]] !== cote; k++) {}
      else if (nom === 'fuite' && !F.piston) cote = COTES[F.cote[k]];
      q = I.m[k]; X = null; x = null;
      switch (nom) {
        case 'feu': if (e.moteurs[k].isole || q.aBrule) fait = false; else allumerFeu(k, dur ? 2 : 1); break;
        case 'extinction': if (e.moteurs[k].marche) eteindre(k, 'panne'); else fait = false; break;
        case 'dommage': if (e.moteurs[k].hs) fait = false; else detruire(k, dur); break;
        case 'pompage': if (!e.moteurs[k].marche) fait = false; else { q.pompe = q.aPompe = true; q.tPompe = 0; q.tBruit = 0; q.calme = 0; q.recule = dur ? 0.65 : 1; } break;
        case 'huile': q.fuiteHuile = dur ? 1 / 75 : 1 / 140; break;
        case 'vibrations': q.vib = dur ? 9 : 7; break;
        case 'oiseaux':
          ev('oiseaux', 'moteur', k + 1);
          if (F.piston) { if (dur) { q.sante = 0.6; q.vib = 5; } else { e.cabine.vitre = 1; } }
          else if (g <= 2) q.vib = 5; else if (!dur) { if (F.jet && e.moteurs[k].marche) { q.pompe = q.aPompe = true; q.tPompe = 0; q.tBruit = 0; q.calme = 0; q.recule = 0.65; } q.sante = 0.75; q.vib = 5; }
          else { detruire(k, false); if (g === 5) for (x = 0; x < N; x++) if (x !== k) { if (F.jet && N === 2) { if (e.moteurs[x].marche) eteindre(x, 'panne'); } else I.m[x].sante = min(I.m[x].sante, 0.8); } }
          break;
        case 'demarrageChaud': q.panneChaud = true; break;
        case 'inverseur': q.invHS = true; break;
        case 'drapeau': if (!e.moteurs[k].marche) fait = false; else { q.drapeauHS = true; eteindre(k, 'panne'); } break;
        case 'magneto': I.magneto = cote; break;
        case 'carburateur': if (I.c.rechauffe) fait = false; else I.carbu = true; break;
        case 'fuite': I.fuite = { cote: cote, moteur: F.piston ? -1 : k, taux: (F.piston ? 0.045 : F.jet ? F.depart / 2600 : 0.55) * (dur ? 1.7 : 1), perdu: 0, vue: false }; break;
        case 'pompeCarburant': if (F.piston) I.pompeHS.gauche = true; else I.pompeHS[cote] = true; break;
        case 'transfert': I.centreBloque = true; break;
        case 'generatrice': I.genHS[k] = true; I.genDur[k] = dur; break;
        case 'electrique': for (x = 0; x < N; x++) { I.genHS[x] = true; I.genDur[x] = dur || x > 0; } I.busHS = dur; break;
        case 'apu': I.apuHS = true; break;
        case 'fumee': I.fumee = dur ? k + 1 : 'confort'; I.tFumee = 1; break;
        case 'hydraulique': X = op.circuit && F.hydro.indexOf(op.circuit) >= 0 ? op.circuit : F.hydro.charAt(Math.floor(alea() * F.hydro.length * 0.9999)); I.hyd[X].fuite = dur ? 0.08 : 0.035; break;
        case 'hydrauliqueTotale': for (x = 0; x < F.hydro.length; x++) I.hyd[F.hydro.charAt(x)].fuite = 0.05 + 0.02 * x; break;
        case 'gouverne': X = op.axe === 'tangage' || op.axe === 'roulis' || op.axe === 'lacet' ? op.axe : ['tangage', 'roulis', 'lacet'][Math.floor(alea() * 2.9999)]; I.gouv[X] = dur ? 0.45 : 0.65; break;
        case 'pressurisation': I.cabine.regulateur = true; break;
        case 'decompression': I.cabine.trou = dur ? 7 : 26; ev('decompression'); break;
        case 'vitre': e.cabine.vitre = 1; ev('vitre'); break;
        case 'degivrage': I.ailesHS = true; break;
        case 'sondes': I.sonde.hs = !F.piston; I.sonde.dur = dur; e.givre.sondes = 1; I.sonde.glace2 = dur ? 1 : 0; if (F.piston) I.c['degivrage.sondes'] = false; else if (dur) I.c['degivrage.sondes'] = false; break;
        case 'trainBloque': I.trainHS = true; break;
        case 'jambe': x = op.cote === 'avant' ? 0 : cote === 'gauche' ? 1 : 2; I.jambeHS[x] = true; break;
        case 'pneu': x = op.cote === 'avant' ? 0 : cote === 'gauche' ? 1 : 2; crever(x, 'panne'); break;
        case 'freins': I.freinsHS = dur ? 0.25 : 0.5; break;
        case 'antipatinage': I.patinHS = true; break;
        case 'volets': I.voletsHS = dur ? 2 : 1; break;
        case 'voletsDissym': I.asym = (cote === 'gauche' ? -1 : 1) * (dur ? 0.22 : 0.14); break;
        case 'aerofreins': I.aeroHS = true; break;
        default: fait = false;
      }
      if (!fait) { s.refus = 'Cette panne n’a pas de sens en ce moment'; return false; }
      s.pannes.push({ id: nom, nom: C.nom, systeme: C.systeme, moteur: C.options.indexOf('moteur') >= 0 ? k + 1 : null, cote: C.options.indexOf('cote') >= 0 ? (op.cote === 'avant' ? 'avant' : cote) : null, circuit: nom === 'hydraulique' ? X : null, axe: nom === 'gouverne' ? X : null, gravite: g, depuis: I.t });
      I.lent = min(I.lent, 0.04);
      return true;
    };

    /* ================================================================ points de passage */

    function verser(de, dans) {
      var k;
      for (k in de) if (de[k] !== null && typeof de[k] === 'object' && dans[k] !== null && typeof dans[k] === 'object' && !(de[k] instanceof Array && dans[k].length !== de[k].length)) verser(de[k], dans[k]); else dans[k] = de[k];
    }
    s.instantane = function () {
      var pr = [], al = [], n, k;
      for (n = 0; n < actives.length; n++) if (actives[n]) pr.push({ n: n, depuis: actives[n].depuis, finie: actives[n].finie, fin: actives[n]._fin, delai: actives[n].delai, vu: actives[n]._vu, etapes: actives[n].etapes.map(function (x) { return [x.faite, x.prete, x.attente, x.impossible]; }) });
      for (k in AL) if (AL[k]._on || AL[k]._dit) al.push([k, AL[k].depuis, AL[k].vu, AL[k]._t, AL[k]._on, AL[k]._dit]);
      return JSON.stringify({ v: 1, id: id, e: e, E: E, I: I, L: L, pannes: s.pannes, perte: s.perte, alarme: s.alarme, pr: pr, al: al });
    };
    s.reprendre = function (texte) {
      var o2, k, n, p, x;
      try { o2 = JSON.parse(texte); } catch (x) { return false; }
      if (!o2 || o2.id !== id) return false;
      reverser(o2.e, o2.I, o2.L); verser(o2.E, E);
      s.pannes.length = 0; for (k = 0; k < o2.pannes.length; k++) s.pannes.push(o2.pannes[k]);
      s.perte = o2.perte; s.refus = s.attente = null; s.evenements.length = 0; s.procedures.length = 0;
      for (k in AL) { AL[k]._on = false; AL[k]._dit = undefined; }
      for (k = 0; k < o2.al.length; k++) { p = AL[o2.al[k][0]]; p._on = o2.al[k][4]; p.depuis = o2.al[k][1]; p.vu = o2.al[k][2]; p._t = o2.al[k][3]; p._dit = o2.al[k][5]; }
      ranger();
      for (n = 0; n < actives.length; n++) actives[n] = null;
      for (k = 0; k < o2.pr.length; k++) {
        x = JSON.parse(o2.pr[k].vu); reverser(x[0], x[1], x[2]);
        p = creerProc(DEF[o2.pr[k].n], o2.pr[k].n); p._vu = o2.pr[k].vu; p.depuis = o2.pr[k].depuis; p.finie = o2.pr[k].finie; p._fin = o2.pr[k].fin; p.delai = o2.pr[k].delai;
        for (n = 0; n < p.etapes.length; n++) if ((x = o2.pr[k].etapes[n])) { p.etapes[n].faite = x[0]; p.etapes[n].prete = x[1]; p.etapes[n].attente = x[2]; p.etapes[n].impossible = x[3]; }
      }
      reverser(o2.e, o2.I, o2.L);
      s.procedures.sort(ordonner); trier = false;
      return true;
    };
    function reverser(a, b, c) { I.ordres = {}; I.tOrdre = {}; I.refus = {}; I.procs = {}; I.fuite = null; verser(a, e); verser(b, I); verser(c, L); }
    s.interne = I;                                                                /* bancs d’essai seulement */
    if (froid) amorcer(); else for (i = 0; i < N; i++) { e.moteurs[i].n1 = F.jet ? 22 : 40; e.moteurs[i].n2 = Z.ralenti; }
    return s;
  }

  GG.sim.systemes = {
    CATALOGUE: CATALOGUE, FICHES: FICHES, creer: creer,
    cles: function (id) { return creer(id, { depart: 'pret' }).cles(); },
    pannesDe: function (id) { var r = [], k; for (k in CATALOGUE) if (CATALOGUE[k].avions.indexOf(id) >= 0) r.push(k); return r; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.systemes;
})(typeof self !== 'undefined' ? self : globalThis);
