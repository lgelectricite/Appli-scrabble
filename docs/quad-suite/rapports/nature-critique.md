{
 "note": 5.5,
 "avis": "Version jugée : quad-nature.js ac1211c4, quad-decor.js 47d9de02, quad-sol.js 3dcd1daf (copie figée, dépôt non touché). J’ai fait mes propres captures en 1688×780, niveau « normale » (plus trois en éco) : 22 lieux des trois cartes, à 9, 10, 13, 15 et 17 h, à pied, en poursuite, d’en haut, à contre-jour, dans les bois et en marche.\n\nVERDICT : 5,5/10. L’écart est grand entre les lieux.\n- Vers 7 ou 8 : le petit plan de l’Estéron à 9 h (n04 : les oliviers sont excellents), le Plan à 9 h (n08), Barnabé le matin et le soir (b01, b05, b22, b26 : la pelouse sèche, paille et olive, est juste), le bloc de rhyolite e27, les versants boisés vus de loin.\n- Vers 4 : l’Estérel à midi (e06, e07, e15), gris-blanc au lieu de rouge ; les bois à 17 h (n14, n05), presque noirs.\n- Vers 2 : la caméra dans un buisson (e05, e23), une image noire de feuilles géantes.\n\nCE QUI TRAHIT LE JEU, dans l’ordre : la pierre grise de l’Estérel ; la trame de points quand une plante change de niveau ; les feuilles collées à l’œil ; les pins qui se lisent comme des feuillus ; les genêts en pleine fleur dans presque toutes les vues ; le lapiaz plat ; la litière en tapis chocolat ; le sol trop clair à 13 h. À conserver : la lumière dans les feuilles à contre-jour, les ombres sur les pistes, les genévriers, les oliviers, l’arbousier (mais dans l’Estérel seulement), le ciste cotonneux. Je n’ai vu aucun raccord ni carreau répété en situation.\n\nESSAYÉ, sur ma copie seulement :\n1. La teinte par carte plus une exposition de midi à 0,72 amènent la piste de l’Estérel de R/B 1,33 à 1,98 et de G/B 1,21 à 1,46 (photo : 2,06 et 1,52). C’est le meilleur gain pour le moindre effort (planches/teinte-esterel.jpg, captures x6, x7, x8).\n2. Une pente d’opacité plus douce affine les bords des pins mais ne suffit pas seule (planches/pente-avant-apres.png).\nLes autres remèdes sont des propositions non essayées.\n\nBUDGETS MESURÉS, niveau normale :\n- Appels : 5 à 8 pour 28. Tenu.\n- Triangles : 32 000 à 89 500 à l’arrêt, 93 700 au plus en marche, pour 95 000. Tenu, mais la finesse tombe jusqu’à 0,47 dans les bois.\n- Scène entière sans véhicule : 310 000 à 342 000 triangles pour 350 000. Il ne reste presque rien pour le véhicule.\n- Textures : 39,2 Mo pour 14 (éco : 29,5). Dépassé.\n- maj, sur une machine très chargée : médiane 0,1 ms, 95 % sous 2 ms, 99 % sous 6 ms, pire 11,7 ms.\n- Allocations : 2,8 Ko par image à l’arrêt, 1,9 à 5,0 Ko à 10 m/s ; le contrat dit zéro, l’atelier annonce 0,3.\n- detruire : retour exact après deux cycles (90 géométries, 69 textures, 15 programmes).\n\nCOUVERT comparé à la photo (carrés de 200 m) : Estérel 66 % pour 69, bon ; Estéron 58 pour 70 ; Barnabé 24 pour 49, chiffre à prendre avec réserve car des prés sombres comptent comme végétation.\n\nLIMITES : rendu logiciel, aucun essai sur téléphone. Mes captures figent la trame, que l’alternance d’une image sur deux adoucit à 60 images/s ; la moyenne de deux images garde pourtant des hachures.\n\nPlusieurs demandes de la liste « restes » de CONSIGNES.md ne sont pas faites dans cette version : neuvième portrait, fondu sans damier, touffes enterrées de 3 cm, saison unique, portraits réduits.",
 "defauts": [
  {
   "partie": "matieres",
   "poids": "décisif",
   "quoi": "L’Estérel est en gravier calcaire gris-blanc. Pistes, éboulis et bosses n’ont pas la couleur de la rhyolite, et les blocs rouges semblent posés sur un sol étranger. Mesuré hors des couronnes : pistes de la photo R/B 2,06 et G/B 1,52 ; matière gravier 1,39 et 1,27 ; affiché à 13 h 1,33 et 1,21. Cause : une seule couleur moyenne par nature pour les trois massifs.",
   "remede": "Dans data/quad/matieres/matieres.json, ajouter des moyennes par carte, lues à quad-decor.js ligne 948 (là où cl prend e.moyenne). Pour l’Estérel : gravier (0.36, 0.25, 0.165), pierrier (0.26, 0.165, 0.11). Essayé en direct : la piste de la Rague passe de R/B 1,47 à 1,99 et les monticules deviennent de vrais débris de rhyolite. Ne pas augmenter la confiance dans la photo (0,9 essayé : moins rouge). Ensuite seulement, dessiner pour cette carte un gravier et un pierrier en éclats anguleux au lieu de cailloux ronds.",
   "image": "Avant : /home/user/atelier/nature/critique/captures/e06-monges-poursuite-13.jpg (x 0-1400, y 380-780) et e26-roche-3m-10.jpg (x 640-920, y 310-420). Après : captures/x7-rague-teinte-15.jpg, captures/x8-cadiere-teinte-17.jpg, planches/teinte-esterel.jpg"
  },
  {
   "partie": "affichage",
   "poids": "décisif",
   "quoi": "Une trame de points couvre les plantes qui changent de niveau, surtout contre le ciel. La bande de fondu occupe 14 % de chaque seuil : pour un arbre de 9 m, 26 % de la profondeur jusqu’au passage en portrait est tramée en permanence, même à l’arrêt. L’alternance nInstant ne l’efface pas : la moyenne de deux images garde des hachures au quart et aux trois quarts du fondu, et le tout scintille à 30 Hz. Les troncs sont tramés aussi.",
   "remede": "Remplacer le fondu par la distance (quad-nature.js 53, 56, 106, 193, 246, 424) par un fondu dans le temps, déclenché au passage du seuil avec 5 % d’hystérésis : le nouveau niveau monte de 0 à 1 en 0,15 s pendant que l’ancien reste plein, puis l’ancien descend en 0,15 s. Jamais de ciel à travers, jamais de trame au repos. Garder niveau et phase par plante dans deux Uint8Array (73 728 cases chacun) et passer la phase dans les 6 bits libres de aBloc.x au-dessus du numéro de niveau. Appliquer la phase à nAlpha, que l’anticrénelage d’opacité rend sans damier. Troncs : bascule nette à mi-fondu. En attendant : BANDE à 0,04.",
   "image": "/home/user/atelier/nature/critique/planches/trames-esterel.png ; planches/trame-deux-images.png (en haut une image, en bas la moyenne de deux) ; captures/n01-iscles-pieton-9.jpg (x 560-670, y 130-260) ; captures/n14-bois-germaine-contre-17.jpg (x 900-1190, y 60-210)"
  },
  {
   "partie": "affichage",
   "poids": "décisif",
   "quoi": "Rien ne s’efface près de la caméra. Les buissons n’arrêtent pas le véhicule : l’œil les traverse et l’écran se remplit de feuilles géantes, floues et presque noires. Vu en marche comme à l’arrêt.",
   "remede": "Dans PLANTE_VM (quad-nature.js, après nSouffle), calculer smoothstep(0.35, 1.3, length(nO + nL)) et le passer au fragment en portant vNiv à trois composantes, puis multiplier nAlpha. En éco, comparer cette valeur au bruit. Pour la vue de poursuite, ajouter un uniforme œil → véhicule et effacer de la même façon les seuls buissons (genre 1) à moins de 0,5 à 1,1 m de ce segment. Ne pas effacer les troncs, qui arrêtent.",
   "image": "/home/user/atelier/nature/critique/captures/e05-bois-trayas-contre-17.jpg (toute l’image) ; e23-yeuse-10m-10.jpg ; e04-bois-trayas-10.jpg (x 0-510, y 490-780) ; n30-marche-plan-9.jpg (dernière vignette, x 1824-2432, y 484-900)"
  },
  {
   "partie": "plantes",
   "poids": "décisif",
   "quoi": "Entre 5 et 40 m, les pins se lisent comme des érables ou des thuyas. Le rameau dessiné est bon en pleine taille, mais ses pinceaux d’aiguilles, trop longs et trop pleins, se soudent dès les premières réductions, et la pente d’opacité 2,2 les découpe en plaques lobées : au deuxième niveau, 81 % des points du rameau de pin sont tout ou rien.",
   "remede": "1) Affichage, essayé : pente 1,15 au lieu de 2,2 dans reduire() (quad-nature.js 608) et à la ligne 197 pour pin, pinm, genevrier, bruyere, cypres et herbes ; garder 2,2 pour les feuilles larges. Les bords gagnent des pointes fines, mais cela ne suffit pas. 2) Dessin, à faire (outils/quad/plantes.py, r_pin et r_pinm) : aiguilles sur les 7 à 9 derniers centimètres (0,15 → 0,08 ; 0,18 → 0,11), larges de 1,2 à 1,4 mm au lieu de 2,0 à 2,4, 30 à 40 % plus nombreuses ; un pinceau sur trois vu de face, en rosette ; du bois nu et du ciel entre les pinceaux. Critère : à 10 m, plus aucun contour lobé dans un détourage de 450×350.",
   "image": "/home/user/atelier/nature/critique/captures/b21-pin-sylvestre-9m-9.jpg (x 735-980, y 165-545) ; e20-pinm-3m-10.jpg ; planches/niveaux-pin.png ; planches/pente-avant-apres.png (avant à gauche, après à droite) ; planches/rameaux-pin.png"
  },
  {
   "partie": "plantes",
   "poids": "décisif",
   "quoi": "Des genêts d’Espagne en pleine fleur jaune dans presque toutes les vues des trois cartes, à côté d’une herbe de paille : deux saisons à la fois. Ils poussent même sur les galets et à 1 000 m sur Barnabé. Ils forment 50 % des buissons tirés à découvert dans l’Estéron et 40 % à Barnabé, tous de la même et unique forme.",
   "remede": "quad-nature.js ligne 739 : fin d’été partout, fleurs = 0, sauf au plus 2 % des pieds avec moins de 30 % de fleurs. quad-sol.js ligne 2054, tirage à découvert : Estéron [10,10,11,12] → [11,11,9,12,10] ; Barnabé [11,10,12,11,10] → [11,11,9,12,11,9], où l’essence 9 devient lavande et thym, le genêt cendré gris-argent restant sous 10 %. Ajouter deux silhouettes de genêt : jeune balai dressé, vieux pied dégarni.",
   "image": "/home/user/atelier/nature/critique/captures/n06-lac-poursuite-13.jpg (x 90-770, y 150-320) ; n07-gravieres-pieton-17.jpg (x 550-745, y 280-370 et x 1060-1688, y 315-410) ; n04-petit-plan-pieton-9.jpg (x 115-370, y 365-500) ; b20-chene-blanc-9m-9.jpg (x 575-790, y 670-780)"
  },
  {
   "partie": "roches",
   "poids": "décisif",
   "quoi": "Le lapiaz de Barnabé est une dalle plate craquelée. Sur la photo aérienne à 20 cm, c’est un chaos de milliers de lames et de blocs clairs de 0,3 à 2 m. Le semis ne donne que 1,9 bloc par 100 m² de calcaire, un quart seulement dépassant 0,6 m, et des blocs aplatis (hauteur 0,42 à 0,72 fois la taille).",
   "remede": "quad-sol.js ligne 1961 : calcaire [0.30, 2.0, 3.2] → [1.6, 1.7, 3.2]. outils/quad/roches.py : trois formes « lames », chacune un faisceau de 4 à 7 lames dressées sur 2 à 4 m d’emprise, hautes de 0,5 à 1,4 m, à cannelures de 3 à 8 cm, avec leur empreinte 32×32 pour les roues. Une instance vaut cinq lames, le budget tient. Pour le calcaire, rapport hauteur/largeur de 0,8 à 1,6 et même orientation des fissures par affleurement.",
   "image": "/home/user/atelier/nature/critique/captures/b03-lune-pieton-13.jpg (x 620-840, y 415-780) ; b25-lapiaz-10.jpg (x 250-1000, y 330-780) ; référence : /home/user/atelier/matieres/planches/ign-zooms-1.jpg"
  },
  {
   "partie": "matieres",
   "poids": "décisif",
   "quoi": "La litière est un tapis chocolat lisse : ni aiguilles, ni feuilles, ni brindilles lisibles, aucun relief. Elle s’arrête sur des bords ovales nets, comme des disques peints au sol. Elle est aussi trop orangée : R/B 2,48 pour la matière, 1,1 à 1,4 sur la photo (mesure prise en lisière, à prendre avec réserve).",
   "remede": "outils/quad/matieres.py : redessiner avec des éléments à l’échelle, contrastés : aiguilles de 12 à 20 cm, feuilles de chêne de 5 à 8 cm, brindilles de 5 à 30 cm, cônes ; relief 0,0108 → 0,025 m. Moyennes proposées : Barnabé et Estéron (0.150, 0.118, 0.083), Estérel (0.175, 0.118, 0.070). Bords : dans quad-sol.js, faire varier le rayon de la litière de ±35 % par un bruit de 0,6 à 2 m, réunir les disques voisins, et ajouter 1,5 m de feuilles clairsemées mêlées par la hauteur au sol d’à côté. Poser dessus quelques branches mortes.",
   "image": "/home/user/atelier/nature/critique/captures/n06-lac-poursuite-13.jpg (x 0-240, y 200-420, disque net) ; e13-sarrazin-pieton-9.jpg (x 0-740, y 140-600) ; b07-nougueiret-pieton-9.jpg (x 1030-1688, y 350-470)"
  },
  {
   "partie": "matieres",
   "poids": "décisif",
   "quoi": "À 13 h, le sol est délavé et la piste ne se détache plus. Rendu d’aplomb de l’Estérel contre photo : terre 1,74 fois trop claire, herbe 1,62, litière 1,82, alors que le gravier est au même niveau. Le rapport terre/piste passe de 0,40 sur la photo à 0,70 à l’écran.",
   "remede": "quad-decor.js, regard() (lignes 1386-1397) : multiplier l’exposition par un facteur qui descend de 1 à 0,72 quand uLumDir.y monte de 0,55 à 0,85. Essayé aux Monges à 13 h avec la nouvelle teinte : médiane du bas de l’image 170 → 139 sur 255, R/B 1,98, et l’image devient celle d’une photo. Ensuite, si besoin, moyennes de la terre et de l’herbe × 0,85 (non essayé). À faire en même temps que l’éclaircissement des sous-bois.",
   "image": "/home/user/atelier/nature/critique/captures/x1-monges-avant.jpg contre captures/x6-monges-teinte-expo072.jpg ; e15-californie-pieton-13.jpg ; b06-ibaud-pieton-13.jpg"
  },
  {
   "partie": "matieres",
   "poids": "visible",
   "quoi": "Galets, gravier et pierrier s’étirent en écailles ou en flammes sur les petits dômes du relief fin et sur les talus. La matière est posée à plat jusqu’à environ 49° de pente, puis d’un coup contre un seul mur : l’allongement atteint 1,5, et près de 2 en biais.",
   "remede": "quad-decor.js ligne 380 : pour les natures minérales (uMatR.w = 1), passer le seuil de 0,66 à 0,80 et mêler les deux projections entre 0,74 et 0,86, en prenant la place de la seconde matière quand t < 0,06 : pas de lecture de plus. Dans quad-sol.js, galets() et pierrier() (vers 1194 et 1220) : réduire d’un tiers la hauteur des dômes plus courts que 0,5 m, que les cailloux en volume remplaceront.",
   "image": "/home/user/atelier/nature/critique/captures/n13-galets-sol-10.jpg (x 0-560, y 380-700) ; n11-roseau-4m-10.jpg (x 0-560, y 400-720) ; n10-peuplier-9m-10.jpg (x 1010-1688, y 300-410) ; e25-ciste-2m-10.jpg (x 340-390, y 350-490)"
  },
  {
   "partie": "roches",
   "poids": "visible",
   "quoi": "Aucun caillou n’a de volume : gravier, galets, éboulis et lapiaz sont des dessins à plat entre de rares gros blocs. Au ras du sol, là où se joue un tout-terrain, l’illusion tombe.",
   "remede": "Semer des pierres sur la carte graphique, comme l’herbe : une maille de 12 à 20 triangles, 3 à 6 par m² jusqu’à 10 ou 12 m, de 0,08 à 0,30 m, à demi enterrées, sur calcaire, pierrier, galets et bords de piste, dans la teinte de la nature du sol. La place existe : les lieux minéraux n’emploient que 41 000 à 43 000 triangles sur 95 000, et un seul appel de plus suffit. Attention, les programmes des roches et de l’herbe lisent déjà 16 textures : n’en ajouter aucune.",
   "image": "/home/user/atelier/nature/critique/captures/n13-galets-sol-10.jpg (premier plan) ; n03-confluent-contre-17.jpg (x 850-1688, y 400-780) ; planches/zoom-esteron.png"
  },
  {
   "partie": "plantes",
   "poids": "visible",
   "quoi": "Les essences ne sont pas toujours du pays. Arbousier à tiges rouges à 1 000 m à Barnabé (248 pieds comptés autour du hameau) ; bruyère arborescente et pin sylvestre à fût orangé au bord de l’Estéron, sur calcaire ; versants entiers de pins parasols identiques dans l’Estérel ; aucun chêne-liège dans l’Estérel. Cause : choisir() ne regarde que la hauteur.",
   "remede": "quad-nature.js ligne 729 : ajouter une table de poids par carte et retrancher log(poids) au score. Estérel : pin maritime 0,75, jeune 0,15, parasol 0,10 ; Estéron : pin d’Alep 0,8, sylvestre 0 dans la vallée, essence 8 en lentisque seul ; Barnabé : sylvestre et jeune, pas d’Alep. quad-sol.js 2054 : à Barnabé, remplacer 8 par 11 dans [11,11,8,11]. Nouvelles variantes à modeler : chêne-liège, saule, genêt cendré, lavande. La table nCase[84] est pleine (28 variantes) : la porter à 120 aux lignes 220, 294 et 662.",
   "image": "/home/user/atelier/nature/critique/captures/b27-bois-hameau-17.jpg (x 0-300, y 230-680) ; b07-nougueiret-pieton-9.jpg (x 1110-1430, y 130-390) ; n10-peuplier-9m-10.jpg (x 230-1000, y 380-780 et x 160-270, y 0-600) ; e21-pinm-12m-10.jpg (x 1010-1340, y 195-320)"
  },
  {
   "partie": "plantes",
   "poids": "visible",
   "quoi": "Les buissons sont des boules isolées, posées à intervalles réguliers comme dans une maquette. Le semis tire au plus un pied par case de 2 m avec une chance uniforme ; le buis est un dôme parfait ; bruyère et genêt n’ont qu’une forme.",
   "remede": "quad-sol.js 2064-2080 : multiplier p par un bruit de 4 à 10 m, 1,8 dans les plaques et 0,15 entre elles, et y laisser les couronnes se toucher. Autour d’un pied sur cinq, ajouter 3 à 5 petits à moins de 1,5 m. Doubler la densité en lisière, à 0,5-1,5 m des pistes. quad-nature.js 747 : élargir les bornes de largeur de 0,8-1,2 à 0,65-1,5. plantes.py : trois buis (coussin bas étalé, colonne de 2 à 3 m, touffe trouée à bois mort), deux bruyères de plus.",
   "image": "/home/user/atelier/nature/critique/captures/b05-martine-poursuite-17.jpg (x 330-1230, y 215-360) ; n13-galets-sol-10.jpg (x 60-1480, y 155-230) ; e10-roc-rouge-contre-17.jpg (x 190-1688, y 390-530) ; e32-dessus-cadiere-13.jpg (x 400-720 et 1030-1520, y 460-780)"
  },
  {
   "partie": "plantes",
   "poids": "visible",
   "quoi": "Barnabé et l’Estéron sont trop nus. Couvert mesuré en jeu contre photo : Barnabé 24 % pour 49 (Martine 2 pour 28, Ibaud 13 pour 45, Eynesi 35 pour 82) ; Estéron 58 pour 70 (lac 22 pour 39, Iscles 43 pour 60). L’Estérel est juste. Réserve : des prés sombres comptent sans doute comme végétation à Barnabé.",
   "remede": "quad-sol.js ligne 2074, sol sans arbre : calcaire, rhyolite et pierrier 0,015 + 0,03 t → 0,04 + 0,12 t ; herbe et terre 0,012 + 0,10 t³ → 0,02 + 0,25 t³, à grouper en plaques. Viser 35 à 40 % à Barnabé et 65 % à l’Estéron, puis remesurer avec /home/user/atelier/nature/critique/outils/couvert.js et couvert.py.",
   "image": "/home/user/atelier/nature/critique/captures/b26-herbe-10.jpg (x 130-1688, y 85-200) ; b03-lune-pieton-13.jpg ; n03-confluent-contre-17.jpg"
  },
  {
   "partie": "plantes",
   "poids": "visible",
   "quoi": "De loin, la pelouse sèche est réussie. De près, les touffes sont des étoiles ou des agaves toutes pareilles, à brins trop larges, et les vertes ressemblent à des laitues. Sur les talus, l’herbe disparaît et laisse un feutre lisse.",
   "remede": "quad-nature.js 364 : retrait dû à la pente de 0,55-1,15 à 1,0-1,7. Ligne 374 : enfoncer de 0,03 m au lieu de 0,012. Ligne 391 : borne 2,6 → 1,3 pour que les brins fins survivent. Dessins : 30 à 45 brins de 1,5 à 2,5 mm, redressés à moins de 35° ; pour les deux espèces vertes, largeur × 0,6 et couleur moins saturée. Faire varier la taille de 0,5 à 1,6 dans un même îlot pour casser l’alignement.",
   "image": "/home/user/atelier/nature/critique/planches/zoom-herbe-buis-pin.png ; captures/e06-monges-poursuite-13.jpg (x 0-600, y 380-780) ; e11-roc-rouge-poursuite-13.jpg (x 1080-1480, y 450-600) ; talus : e14-maure-poursuite-17.jpg (x 0-330, y 310-560) et n01-iscles-pieton-9.jpg (x 900-1688, y 130-480)"
  },
  {
   "partie": "plantes",
   "poids": "visible",
   "quoi": "Le bord de l’eau est faux. Les cannes poussent en touffes isolées sur un talus sec de galets et manquent le long du lac, où il en faudrait une ceinture continue. Les bancs de galets n’ont ni saules ni jeunes peupliers, seulement des boules de buis et des genêts.",
   "remede": "quad-sol.js : roseaux (essence 13) seulement à moins de 8 m de l’eau et à moins de 1,2 m au-dessus d’elle, densité 0,9 sur 2 à 4 m de large, hauteur 3 à 5 m. Ligne 2076, galets et sable : 55 % de jeunes peupliers et saules (essence 7, 0,8 à 3 m, en donnant à TAILLE[7] la valeur 1,8), 25 % d’herbes hautes, le reste nu, en traînées parallèles au courant. Ajouter une variante de saule drapé gris-vert et quelques bois flottés.",
   "image": "/home/user/atelier/nature/critique/captures/n11-roseau-4m-10.jpg (x 330-640, y 200-380 et x 760-920, y 250-560) ; n06-lac-poursuite-13.jpg (x 1330-1420, y 430-495) ; n03-confluent-contre-17.jpg (x 40-1688, y 310-400)"
  },
  {
   "partie": "affichage",
   "poids": "visible",
   "quoi": "Les bois et l’intérieur des houppiers sont presque noirs dès que le soleil baisse. À la Germaine à 17 h, la médiane de l’image est de 24 sur 255 et 60 % des points du bas sont sous 30. On ne lit ni les troncs ni le sol, alors qu’un œil ou un appareil photo s’adapterait.",
   "remede": "quad-nature.js, G_FEUILLE : ciel mix(0.25, 1, creux) → mix(0.42, 1, creux) ; soleil mix(0.45…) → mix(0.55…). quad-decor.js, regard() : exposant 0,26 → 0,38 et plafond d’ouverture 1,8 → 2,4 quand boisB indique un couvert. Ajouter des taches de soleil au sol sous les arbres au-delà de la carte d’ombres proche. Cible : médiane de 45 à 60 dans un bois à 17 h.",
   "image": "/home/user/atelier/nature/critique/captures/n14-bois-germaine-contre-17.jpg ; n05-germaine-poursuite-17.jpg ; b27-bois-hameau-17.jpg"
  },
  {
   "partie": "affichage",
   "poids": "visible",
   "quoi": "Les verts sont trop jaunes, au citron à contre-jour. Vu d’en haut, B/G vaut 0,42 à 0,46 en jeu contre 0,83 à 0,89 sur la photo, dont une part vient de la brume. Il manque le reflet bleuté du ciel sur les feuilles coriaces du maquis.",
   "remede": "quad-nature.js, G_FEUILLE : ajouter au-dessus des feuilles un reflet du ciel, 0,04 à 0,06 fois l’éclairement du ciel, pondéré par la normale vers le haut et par creux. Transmission vec3(1.00, 1.05, 0.60) → vec3(0.95, 1.00, 0.68). Viser B/G 0,55 à 0,65 sur le chêne vert, l’arbousier et les pins.",
   "image": "/home/user/atelier/nature/critique/captures/e01-trayas-poursuite-10.jpg ; planches/zenith-esterel.jpg (photo à gauche, rendu à droite)"
  },
  {
   "partie": "affichage",
   "poids": "visible",
   "quoi": "Portraits lointains. Vus de haut, les huit portraits de côté se montrent par la tranche, en plaques empilées et en cercles. La liste s’arrête à 9 000, plafond atteint dans environ la moitié des vues de l’Estérel, au petit plan et au Plan : les arbres les plus lointains disparaissent sans prévenir.",
   "remede": "Tirer un neuvième portrait vu du dessus et le mêler quand le regard plonge de plus de 25 à 45°. Au-delà de 300 m, remplacer les arbres isolés par des portraits de bouquets de 4 à 6 arbres : la liste (quad-nature.js 1383) reste sous 9 000 et rend des triangles aux plantes proches. Compter dans stats() ce qui a été laissé de côté.",
   "image": "/home/user/atelier/nature/critique/captures/e31-dessus-trayas-13.jpg (x 0-500, y 300-640) ; planches/zenith-esterel.jpg"
  },
  {
   "partie": "affichage",
   "poids": "visible",
   "quoi": "Mémoire de textures : 39,2 Mo en normale et 29,5 Mo en éco, pour un budget de 14 Mo. C’est le seul poste de la nature nettement hors contrat.",
   "remede": "Livrer l’atlas des rameaux et son relief en ASTC 4×4 avec leurs réductions déjà calculées, ce qui supprime aussi reduire() au chargement (environ 19 → 5 Mo d’après l’atelier performance). Portraits en demi-taille en normale (environ 11 → 3 Mo), moindres encore en éco. Vérifier ensuite que stats().mo descend sous 14.",
   "image": "Mesure stats() dans /home/user/atelier/nature/critique/tmp/n1.res et tmp/b6.res"
  },
  {
   "partie": "roches",
   "poids": "visible",
   "quoi": "Hors du bloc e27, les rhyolites sont des patates brunes et lisses, et douze formes seulement servent toutes les roches des trois cartes. La vraie rhyolite se casse en prismes à arêtes vives.",
   "remede": "outils/quad/roches.py : six formes de rhyolite taillées par trois familles de plans presque perpendiculaires, arêtes de 2 cm au plus, une face plus lisse et une face esquilleuse. Teintes par bloc du rouge violacé au rose ocré, patine grise sur le dessus. Pour les blocs de plus de 1 m, poser au pied 3 à 6 éclats de la même pierre.",
   "image": "/home/user/atelier/nature/critique/captures/x8-cadiere-teinte-17.jpg (x 468-502, y 418-440) ; e26-roche-3m-10.jpg (x 1520-1640, y 465-530) ; à suivre : e27-roche2-3m-17.jpg (x 735-960, y 300-450)"
  },
  {
   "partie": "roches",
   "poids": "visible",
   "quoi": "Une mousse vert sombre en taches de camouflage coiffe les blocs calcaires en plein soleil. Sur un plateau sec à 1 000 m, on voit des lichens, pas des coussins de mousse.",
   "remede": "quad-nature.js 448-451 : n’accorder la mousse que sous couvert fermé ou sur la face nord à l’ombre. Ailleurs, la remplacer par des lichens en croûtes de 2 à 6 cm, noirs (0.05, 0.05, 0.045), gris clair et quelques orangés (0.35, 0.20, 0.06), sans effacer le relief de la pierre.",
   "image": "/home/user/atelier/nature/critique/captures/b24-roche-3m-10.jpg (x 735-955, y 330-485 ; x 1145-1405, y 645-780 ; x 80-310, y 575-745)"
  },
  {
   "partie": "matieres",
   "poids": "visible",
   "quoi": "De petits affleurements isolés font tache : médaillons rouges ronds de 0,3 à 0,8 m sur les pistes de l’Estérel, plaques blanc-bleu comme des papiers sur la litière des bois calcaires.",
   "remede": "quad-sol.js : interdire un affleurement de moins de 1,5 m sur une piste, ou l’allonger en dalle de 3 m et plus dans le sens de la roche. Sous les arbres, recouvrir à moitié de litière les dalles de moins de 1 m et baisser leur clarté de 40 %. Contre une roche, faire monter la terre sur 10 à 20 cm au lieu d’un contour net.",
   "image": "/home/user/atelier/nature/critique/captures/e02-trayas-pieton-10.jpg (x 730-800, y 495-590) ; n14-bois-germaine-contre-17.jpg (x 1220-1280, y 545-560 et x 1375-1480, y 608-645) ; n05-germaine-poursuite-17.jpg (x 0-240, y 570-600)"
  },
  {
   "partie": "matieres",
   "poids": "visible",
   "quoi": "Le calcaire de Barnabé a une peau d’éléphant : un réseau régulier de craquelures sombres sur un fond gris lisse. Il est aussi trop froid : R/B 1,16 pour 1,40 sur la photo.",
   "remede": "Remplacer le dessin (source marble_rock_01 dans outils/quad/matieres.py) par un calcaire à cannelures de 2 à 8 cm, creux terreux et lichens noirs et orangés. Moyenne (0.345, 0.318, 0.247), à clarté presque égale. Creuser les fissures dans le relief fin au lieu de les peindre en noir.",
   "image": "/home/user/atelier/nature/critique/captures/b09-pousseires-pieton-13.jpg (x 0-440, y 530-780) ; b25-lapiaz-10.jpg (x 250-1000, y 330-780)"
  },
  {
   "partie": "plantes",
   "poids": "visible",
   "quoi": "Les écorces se répètent en miroir autour du tronc : un axe de symétrie vertical se voit à moins de 5 m. Pin d’Alep et pin maritime portent la même écorce.",
   "remede": "outils/quad/plantes.py, mailler_bois (1105-1126) : pour les troncs (t['pied']), dérouler l’image sur tout le tour avec un sommet doublé à la couture et une image sans raccord en largeur, lue par fract et textureGrad comme le rondin (quad-nature.js 491). Garder le miroir pour les branches. Ajouter une écorce de pin maritime : plaques épaisses violacées, sillons noirs, 6 à 12 cm par plaque.",
   "image": "/home/user/atelier/nature/critique/captures/e20-pinm-3m-10.jpg (x 800-880, y 240-780) ; planches/pin-aiguilles-ecorce.png"
  },
  {
   "partie": "affichage",
   "poids": "visible",
   "quoi": "Au niveau éco, les arbres n’ont aucune ombre au sol : stats() compte 0 dans mes trois vues, et les troncs flottent sur la litière. Les ombres douces au pied ne sont données qu’aux buissons.",
   "remede": "quad-nature.js, plante() (test g === 1 avant sS) : en éco, admettre aussi les arbres à moins de 60 m dans la liste « pieds », avec une ellipse à la taille du houppier, décalée selon le soleil et la pente, à 50 % d’opacité, plus une bande étroite pour le tronc. Aucun appel de plus.",
   "image": "/home/user/atelier/nature/critique/planches/eco-ombres.png (éco à gauche, normale à droite)"
  },
  {
   "partie": "affichage",
   "poids": "détail",
   "quoi": "Des rameaux vus presque par la tranche restent en éclats noirs et pointus au bord des chênes et des peupliers.",
   "remede": "quad-nature.js ligne 196 : smoothstep(0.16, 0.46) → smoothstep(0.25, 0.60). Vérifier que la densité du houppier ne baisse pas de plus de 5 %.",
   "image": "/home/user/atelier/nature/critique/captures/b20-chene-blanc-9m-9.jpg (x 1000-1055, y 300-365 et x 940-965, y 140-200)"
  },
  {
   "partie": "affichage",
   "poids": "détail",
   "quoi": "Deux pièges pour la haute finesse. La taille de l’atlas est écrite en dur dans le nuanceur (vec2(1024.0, 2048.0)) : avec un atlas plus fin, le choix de netteté sera faux. Les programmes des roches, de l’herbe proche et de l’herbe lointaine lisent exactement 16 textures, la limite d’un téléphone.",
   "remede": "quad-nature.js ligne 194 : remplacer la constante par vec2(textureSize(nImg, 0)), comme les portraits le font déjà. Interdire toute texture de plus dans ces trois programmes : ranger les nouvelles données dans un canal libre, ou les calculer.",
   "image": "Mesure Essai.lecteurs() dans /home/user/atelier/nature/critique/tmp/t1.res"
  },
  {
   "partie": "affichage",
   "poids": "détail",
   "quoi": "maj() demande encore de la mémoire à chaque image : 2,8 Ko à l’arrêt, 1,9 à 5,0 Ko à 10 m/s, après 1 500 images de mise en route. Le contrat dit aucun objet créé en boucle et l’atelier annonce 0,3 Ko au plus.",
   "remede": "Trouver la source avec le profil de mémoire par échantillons du navigateur. Piste probable, non vérifiée : des nombres à virgule récrits à chaque image dans des variables partagées par les fonctions (ex, ey, ez, uFinH, pied0…). Les ranger dans un Float64Array unique, puis remesurer appel par appel.",
   "image": "Mesure dans /home/user/atelier/nature/critique/tmp/m4.res"
  },
  {
   "partie": "matieres",
   "poids": "détail",
   "quoi": "Le goudron a une peau d’orange : des creux sombres réguliers, trop gros et bleutés à l’ombre. Il se lit comme un tissu, et le gravier à l’ombre lui ressemble trop.",
   "remede": "Goudron : grain de 6 à 10 mm, taches de réparation de 0,5 à 2 m, fissures rares, bords mangés par le gravier sur 20 à 40 cm. Retirer le dessin agrandi cinq fois (qMatiere, terme loin > 0) pour cette seule matière. Gravier à l’ombre : garder la teinte chaude de sa pierre.",
   "image": "/home/user/atelier/nature/critique/captures/n05-germaine-poursuite-17.jpg (x 770-1688, y 390-780) ; n07-gravieres-pieton-17.jpg (x 200-1500, y 400-780)"
  }
 ]
}