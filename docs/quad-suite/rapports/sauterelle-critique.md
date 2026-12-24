{
 "note": 7,
 "avis": "VERDICT : 7/10. En vue de poursuite, à 4 m, la machine tient à peu près 8 : on lit tout de suite un quad de sport de piste, très différent du Sanglier. À 1 ou 2 m, dans le menu, les photos ou les gros plans, elle tombe à 5,5 ou 6. Quatre choses la trahissent : un moteur en savonnette peinte, des ailes découpées dans du carton de 12 mm, des ressorts en crochets anguleux et des pavés de pneu trop gros. Ces quatre points corrigés, je l'estime autour de 8.\n\nÀ GARDER TEL QUEL : silhouette et proportions ; selle (skaï, coutures, nervures) ; corps d'amortisseurs avant avec bonbonne et filetage ; repose-pieds tubulaires et filets ; bras oscillant, essieu et chaîne ; flancs de pneus marqués ; coude d'échappement bleui ; nom net sur les flancs ; vue du pilote ; version boueuse (g-boue.png, la plus crédible de toutes) ; modèle de loin, qui garde la silhouette. Sans la haute finesse, l'ensemble tient aussi : seuls les textes et le moteur se dégradent.\n\nCONTRÔLES PASSÉS :\n- Budgets : bin 178 698 octets, couleur 139 784, relief 224 874 (limite 230 Ko), hd 3,90 Mo, 2 556 triangles de loin. Près : 22 000 triangles pour 22 000, donc aucune marge.\n- Cotes du § 5.2 : boîte 1,239 × 1,107 × 1,848 m, rayons 0,267 et 0,254, garde de caisse 0,247 pour 0,25, selle à 0,810. Repères des mains, des pieds et de l'assise exacts. Le dessus du repose-pied sort à 0,306 pour 0,32, mais sur un seul point de sonde entre les dents : non concluant.\n- § 6.5 : les 27 pièces ont le bon nom et le bon pivot, aucun triangle à cheval sur deux pièces. Seule « chaine » n'est pas dans la liste du cahier.\n- Maillage : 0 face retournée de près comme de loin.\n- Atlas : rempli à 72,1 %, 0,00 % de recouvrement, îlots écartés de 6 à 8 points, coutures lisibles seulement de près.\n- Traversées : 165 poses de débattement et de braquage calculées, avec croisements comptés entre pièces. Aucune roue ne touche une aile, un triangle ou le châssis. Les croisements trouvés sont surtout des articulations ou des emmanchements normaux ; deux restent à reprendre (étrier arrière, durite du bouchon), listés en détail.\n\nCONTRÔLE NON PASSÉ : un trou, le manchon de moyeu arrière, tube ouvert sans fond.\n\nHORS MODÈLE, CAUSE PROUVÉE : les taches noires sur l'épaule des pneus viennent de la carte d'ombre propre de js/sim/quad-modeles.js (uqRentre à 0,02 m). À 0,04 m, elles disparaissent dans mon banc.\n\nLE BUDGET DE TRIANGLES EST LE NŒUD. Le moteur n'a qu'environ 1 180 triangles sur 22 000 (carter 772, cylindre et culasse 410), alors qu'il est entièrement à nu sur ce type de machine. Les remèdes décisifs demandent, à mon estimation, 3 000 à 4 000 triangles de plus : soit le plafond passe à 25 000 ou 26 000, soit on les reprend sur les faces cachées et les ailettes.\n\nLIMITES : rendus logiciels avec le vrai module, jamais vus sur un iPhone ; banc à l'exposition 1, contre environ 0,6 dans le jeu, donc les teintes au soleil sont à rejuger en jeu ; la comparaison avec les vraies machines vient de ma connaissance du métier, sans photo de référence sous les yeux ; le pilote n'est pas dans le calcul des traversées, je ne l'ai contrôlé qu'à l'œil. Rien n'a été modifié dans le dépôt. Mes rendus et mes scripts sont dans /home/user/atelier/vehicules/sauterelle/critique/.",
 "defauts": [
  {
   "ou": "Moteur (carter, cylindre, culasse, démarreur, coude d'échappement)",
   "quoi": "Le moteur est nu sur un quad de sport, et c'est la partie la moins crue. Le carter est une extrusion droite de 176 mm de large, aux coins coupés d'un seul pan et au chanfrein de 7 mm. Les vis sont des points noirs peints et le « 450 » est flou. La culasse est une boîte lisse de 163 × 178 × 76 mm. Le cylindre porte 6 ailettes de 7,4 mm au pas de 20,8 mm, alors que la machine a un radiateur, une pompe à eau et des durites : c'est contradictoire. Il manque le tunnel de chaîne de distribution, les pattes de fixation au cadre et les écrous d'embase. Le démarreur est une boîte à 7 pans, le coude d'échappement plie en 4 ou 5 cassures. En tout, environ 1 180 triangles et 250 à 260 points/m, la densité la plus basse de la machine.",
   "remede": "Dans moteur() : cylindre à eau lisse (chemise coulée, 2 ou 3 nervures basses de 3 mm, 4 goujons à écrous, tunnel de chaîne de 45 mm de large sur le côté gauche). Supprimer les 6 ailettes. Deux demi-carters avec plan de joint visible (gorge de 1,5 mm), coins en 3 segments de 10 à 12 mm de rayon. Couvercles d'embrayage et d'allumage ronds à 24 pans, bombés de 6 mm, avec 6 à 8 vis à tête six pans modelées (Ø 10, hauteur 5). Culasse en deux étages avec cache-arbres à deux bossages et puits de bougie. Deux pattes de fixation boulonnées au berceau. Coude d'échappement en 8 segments et bride à 2 écrous. Carters en aluminium brut (sRGB 145 à 150, rugosité 0,45) contre cylindre noir. Densité portée de 0,7-0,9 à environ 1,5 (400 points/m). Compter 1 200 à 1 500 triangles de plus.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/c-moteurD.png ; c-moteurG.png, g-carter.png, g-cylindre.png (même dossier) ; mesure : carter 772 triangles à 252 points/m, cylindre et culasse 410 triangles à 262 points/m ; source : /home/user/appli-scrabble/outils/quad/sauterelle.py, moteur()"
  },
  {
   "ou": "Contours et tranches des ailes, du capot et des bavettes",
   "quoi": "Les ailes ont l'air découpées dans du carton plume : tranche constante de 11,5 à 12 mm partout, contour fait de cordes droites et de pointes vives. Mesuré : cordes jusqu'à 106 mm à l'avant et 167 mm à l'arrière, virages de 45° sur un seul sommet à l'angle avant de l'aile arrière (0,393 ; 0,600 ; 0,264), de 40° et 84° à sa pointe (0,45 ; 0,84 ; 0,83), de 73° au bas du capot (0,450 ; 0,634 ; -0,401). Un vrai plastique injecté fait 3 à 4 mm, avec un bord roulé.",
   "remede": "Dans ailes() : ep de 0,0115 et 0,012 ramené à 0,004. Ajouter en rive un retour roulé vers le dessous de 8 à 10 mm (2 segments, rayon 3 mm), qui accroche la lumière et donne l'épaisseur vraie. Rééchantillonner le contour à 18-24 points par aile : corde maximale de 45 mm, jamais plus de 15° par sommet, coins arrondis à 25-40 mm. Les points se concentrent sur la rive, pas au milieu du panneau. Compter 500 à 700 triangles.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/g-pointeAr.png ; a-couvert-ar34.png, a-face.png, a-dos.png, c-aileArG.png, g-passageAv.png (même dossier) ; mesure par contour.py ; source : /home/user/appli-scrabble/outils/quad/sauterelle.py, ailes()"
  },
  {
   "ou": "Ressorts d'amortisseurs avant et arrière",
   "quoi": "Les ressorts sont blancs sur fond noir, au point le plus regardé d'un quad de sport, et on voit des crochets anguleux au lieu d'hélices. La spire n'a que 8 segments par tour et son fil est une gouttière ouverte de 3 facettes. Les spires d'extrémité ne sont pas aplaties sur les coupelles. Les ressorts du Sanglier ont le même défaut, mais ils y sont cachés.",
   "remede": "Dans ressort() d'atelier.py, avec une option pour cette machine : 12 segments par tour, fil fermé à 4 pans avec normales rondes calculées depuis l'axe du fil, fil de 10 mm, une demi-spire plate à chaque bout, pas resserré en haut (double taux). Environ 700 triangles par ressort avant au lieu de 305, et 550 à l'arrière au lieu de 232. Garder le blanc, un peu sali en bas.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/g-ressortAv.png ; g-ressortAr.png, c-calandre.png, planche-e.png (même dossier) ; source : /home/user/appli-scrabble/outils/quad/atelier.py:682"
  },
  {
   "ou": "Bande de roulement des quatre pneus",
   "quoi": "Les pavés sont trop gros et trop rares pour un pneu de sport : à l'arrière 49 × 38 mm, un demi-motif tous les 73 mm, trois pavés par rangée ; à l'avant 50 × 41 mm. Boîtes à arêtes vives, sans congé au pied, toutes avec la même lamelle rayée au même endroit et bordée de brun, posées sur une carcasse lisse. On lit un pneu de boue agrandi. La hauteur des pavés (14,5 et 16,5 mm) est bonne, le plein (35 %) aussi.",
   "remede": "Dans ROUE et SCULPT_AV/SCULPT_AR : pas de 11 à 16 à l'arrière et de 12 à 17 à l'avant ; pavés de 32-35 × 24-28 mm, 5 à 6 par rangée à l'arrière en quinconce ; plein inchangé. Dépouille des flancs de 10°, congé de 3 à 4 mm au pied et arête haute cassée de 1,5 mm, ces deux derniers par la carte de normales pour ne rien coûter. Une lamelle sur deux, d'angle varié de ±15°, sans bord brun. Dessus râpé et plus clair, arête d'attaque usée. Fines nervures de 1 mm sur la carcasse. Compter 400 à 450 triangles par roue.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/rentre40/c-bandeAr.png et rentre40/c-bande.png (sans les taches d'ombre) ; c-pontBas.png ; source : /home/user/appli-scrabble/outils/quad/sauterelle.py:92-94"
  },
  {
   "ou": "Épaules des pneus au soleil (hors modèle : carte d'ombre propre du jeu)",
   "quoi": "Des taches noires floues flottent entre les pavés, sur l'épaule des quatre pneus, au soleil. Elles se voient dès la vue trois quarts et passent pour des trous ou de la graisse. Ce n'est pas la carte peinte : elles disparaissent sans soleil. La carte d'ombre propre dessine le pneu de loin, rentré de 20 mm seulement, et sa carcasse à gros pans dépasse encore celle du pneu proche. Le Sanglier montre les mêmes taches, plus faibles.",
   "remede": "Dans quad-modeles.js, passer uqRentre de 0,02 à 0,04 m, aux deux endroits (l. 860 et l. 880). Essayé dans mon banc, sans rien toucher au dépôt : plus aucune tache sur les trois vues refaites, et les ombres de contact restent. Vérifier ensuite les six autres machines, ou donner à chacune sa valeur, calculée comme l'écart maximal entre la carcasse de loin et la carcasse proche, plus 5 mm.",
   "poids": "visible",
   "preuve": "Avant : /home/user/atelier/vehicules/sauterelle/critique/rendus/c-bandeAr.png ; après : /home/user/atelier/vehicules/sauterelle/critique/rendus/rentre40/c-bandeAr.png ; source : /home/user/appli-scrabble/js/sim/quad-modeles.js:860 et :880"
  },
  {
   "ou": "Moyeux arrière, côté intérieur",
   "quoi": "Un trou : le manchon de moyeu est un tube d'environ 10 pans ouvert au bout, sans fond ni épaisseur. L'arbre plus fin y flotte et l'on voit l'intérieur du tube, avec un bord en ligne brisée. C'est visible de derrière, donc du côté du joueur.",
   "remede": "Fermer le manchon par une couronne d'épaulement (du rayon du manchon à celui de l'arbre) avec un chanfrein de 3 mm, passer à 14 pans, ajouter un écrou d'essieu à 6 pans de 46 mm avec contre-écrou. Environ 60 triangles par côté.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/zoom-manchon.png ; c-pontBas.png, e-enfonce-pont.png (même dossier)"
  },
  {
   "ou": "Optiques avant",
   "quoi": "Les cerclages ont 10 pans et la lentille est un cône à facettes. Un éclat blanc du guide de lumière perce le cerclage. Le logement est polygonal, les ouïes et les rivets sont peints flous. En plein visage de la machine, on lit une pièce de jouet.",
   "remede": "Cerclages et lentilles à 20-24 pans ; lentille bombée en 3 anneaux avec normales calculées sur la sphère ; guide reculé de 4 mm derrière le cerclage ; trois ouïes réellement creusées de 6 mm ; deux vis modelées par bloc. Prendre les triangles sur les faces arrière du logement.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/c-optique.png ; c-phare.png (même dossier)"
  },
  {
   "ou": "Feu arrière et dessous de selle",
   "quoi": "La vitre dépasse du boîtier et se lit comme un rectangle rose plat collé dessus. Le guide lumineux est brisé en 4 droites, les catadioptres sont coupés au carré. Sous la selle, un vide noir ne montre rien. C'est pourtant ce que le joueur a sous les yeux en permanence.",
   "remede": "Loger la vitre 3 mm en retrait dans une feuillure, d'une seule pièce fumée et bombée de 5 mm, au contour du boîtier. Guide en courbe de 10 à 12 segments. Catadioptres arrondis à 6 mm. Sous la selle, une tôle de garde-boue intérieure avec 2 vis et un faisceau de fils, en 40 triangles.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/c-feu.png ; c-arriere.png, planche-e.png (même dossier)"
  },
  {
   "ou": "Porte-moyeux et rotules avant",
   "quoi": "Les tubes des triangles finissent en bâtons coupés contre un bloc hexagonal : ni rotule, ni soufflet, ni écrou. Le bras de direction est plié en V renversé et le porte-moyeu a un grain de cuir. Sur un quad de sport, sans carénage, cette zone est à nu. Le porte-moyeu n'a que 130 triangles.",
   "remede": "Aux quatre points : coupelle de rotule Ø 30 mm, soufflet à 2 plis, écrou crénelé, bout de tube aplati en chape. Porte-moyeu forgé en 3 sections avec congés, bras de direction droit et conique. Disque à 24 pans. Environ 200 triangles par côté.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/g-moyeuAv.png ; c-trainAv.png (même dossier) ; mesure : moyeu_avD 130 triangles"
  },
  {
   "ou": "Livrée rouge : éclaboussures peintes",
   "quoi": "Les projections de boue peintes dans la carte sont multipliées par la teinte. Sur le rouge, elles deviennent des taches rouge sombre à bord net, qu'on prend pour du sang ou de la rouille. Elles restent aussi au même endroit sur une machine propre. Au soleil, le rouge tourne par ailleurs au vermillon uni, mais le Sanglier fait pareil dans mon banc, à l'exposition 1 : ce second point est à rejuger dans le jeu.",
   "remede": "Retirer les éclaboussures de la carte de livrée et laisser la boue au salissement du jeu (m.salir), qui la rend très bien. À la place : variation douce de rugosité entre 0,45 et 0,65, fines rayures claires de frottement aux genoux et aux bottes, arêtes un peu éclaircies sur 2 mm.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/c-aileArG.png ; c-moteurD.png, a-av34D.png ; à comparer à g-boue.png et s-av34D.png (même dossier)"
  },
  {
   "ou": "Bande noire du capot",
   "quoi": "Les éclats d'usure sont alignés en rangées régulières, comme des écailles de poisson. Le motif se répète et se voit de près comme en vue du pilote.",
   "remede": "Supprimer ce semis. Le remplacer par 15 à 25 rayures fines (0,3 à 0,8 mm, 20 à 80 mm de long), tirées au hasard dans le sens de la marche, plus un léger lustrage par la rugosité.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/g-ecailles.png ; c-capotCote.png (même dossier)"
  },
  {
   "ou": "Grain de matière : réservoir, carters, flancs, porte-moyeux, étriers, bouchon",
   "quoi": "Le même grain de cuir couvre le plastique, la fonte et la selle. Le cache-réservoir et la selle se confondent en une seule peau, et le métal du moteur a l'air gainé de skaï.",
   "remede": "Cache-réservoir : grain presque nul, satiné, rugosité 0,45. Fonte d'aluminium : grain deux fois plus fin et moitié moins fort. Pièces forgées ou usinées : sans grain. Garder le grain de cuir à la seule selle. Cela se règle par matière (« noir_moteur » et « magnesium » prennent aujourd'hui le grain « fonte »), sans octet de plus.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/c-colonne.png ; c-commandeD.png, g-moyeuAv.png, g-carter.png (même dossier)"
  },
  {
   "ou": "Tubes, câbles, poignées, pare-chocs, barre arrière, embout de silencieux",
   "quoi": "Tout ce qui devrait être rond se brise : coudes en 2 ou 3 segments, câbles en 3 ou 4 bouts droits, poignées et embouts à 10 pans, sortie de silencieux à 8 pans, face au joueur.",
   "remede": "Coudes de tubes en 5 ou 6 segments, câbles et durites en 8 segments lissés (le nombre de pans peut rester à 5), poignées et sortie de silencieux à 16 pans, embout de poignée arrondi en 2 anneaux. Commencer par le silencieux, la barre arrière et les câbles du guidon, visibles en poursuite. Environ 500 triangles.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/c-commandeD.png ; c-colonne.png, c-pot.png, c-feu.png, planche-e.png (même dossier)"
  },
  {
   "ou": "Plaque du pare-chocs avant",
   "quoi": "Le bord des trous est en marches d'escalier, même sans soleil : le dessin est trop fin pour la carte, qui n'a là que 370 points/m. La plaque est au centre de la vue de face.",
   "remede": "Doubler la densité de cette plaque (environ 740 points/m en base), ou découper vraiment les 3 ou 4 grands trous. Lisser l'occlusion d'un point, chanfrein de 1,5 mm au contour.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/g-parechocs-sansSoleil.png ; mesure par contour.py"
  },
  {
   "ou": "Jonction de l'aile avant rouge et de la bavette noire",
   "quoi": "Les deux tôles se croisent au lieu de se recouvrir : la ligne fait une marche et aucune vis ne tient l'ensemble.",
   "remede": "Recouvrement constant de 15 mm, bavette derrière l'aile avec un jour de 4 mm, ligne parallèle à la rive, 3 vis à rondelle.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/g-bavette.png ; a-face.png, c-calandre.png (même dossier)"
  },
  {
   "ou": "Textes du boudin de guidon et du silencieux",
   "quoi": "Lettres floues et baveuses, sur le boudin de guidon que le pilote regarde sans cesse, alors que le nom des flancs est net.",
   "remede": "Densité de ces deux zones portée à 700 points/m en base, ou lettres plus hautes de 30 % et en moins de caractères. Contour franc, sans lissage avant la réduction.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/c-colonne.png ; c-pot.png (même dossier) ; mesure : silencieux 319 points/m"
  },
  {
   "ou": "Filets des repose-pieds",
   "quoi": "Sangles plates, sans trame, sans entrelacement ni couture autour du tube. Les bagues noires et blanches du tube paraissent peintes.",
   "remede": "Dans les cartes seulement : trame tissée diagonale, dessus-dessous alterné aux croisements (occlusion et normales), surpiqûre à 5 mm du tube, sangle un peu détendue (flèche de 6 mm au milieu).",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/c-marche.png ; g-pedale.png (même dossier)"
  },
  {
   "ou": "Étrier de frein arrière",
   "quoi": "Le disque passe à travers un étrier en bloc plein : 118 croisements au repos entre roue_arD et brasAr, autour de x 0,135 à 0,172. Un vrai étrier enjambe le disque avec une fente et deux plaquettes.",
   "remede": "Couper l'étrier en deux demi-corps séparés de 8 mm autour du disque (épais de 4 mm), avec deux plaquettes de 5 mm et le pontet au-dessus. Coût : environ 20 triangles.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/heurt.txt ; source : /home/user/appli-scrabble/outils/quad/sauterelle.py:206"
  },
  {
   "ou": "Durite du bouchon de réservoir, guidon braqué",
   "quoi": "Entre x -0,011 et 0,024, y 0,949 et 0,994, z -0,309 et -0,238, le guidon traverse une pièce fixe de la caisse : 66 croisements au repos, 186 en butée d'un côté. D'après l'image, c'est la durite de mise à l'air du bouchon, qui entre dans la bride du guidon.",
   "remede": "Faire descendre la durite dans l'axe de la colonne, 25 mm derrière la bride, ou l'arrêter en crosse libre. Contrôler ensuite aux deux butées de 36°.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/c-colonne.png ; mesure par guidon.py"
  },
  {
   "ou": "Tubes supérieurs du cadre, derrière la face avant",
   "quoi": "Les tubes sont coupés net derrière la calandre, sans platine ni soudure ; on le voit par le passage de roue.",
   "remede": "Bouts aplatis et percés, ou platine de 4 mm avec une vis. À défaut, prolonger de 40 mm derrière la face.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/rendus/g-passageAv.png"
  },
  {
   "ou": "Coutures de l'atlas",
   "quoi": "Quelques coutures se lisent de près sur des surfaces lisses. La plus longue fait 342 mm, vers (0,267 ; 0,665 ; 0,651), avec un écart de couleur de 22 sur 255. Un écart d'occlusion de 35 se voit en façade, à (0 ; 0,583 ; -0,823).",
   "remede": "Moyenner couleur, occlusion et rugosité de part et d'autre de chaque couture sur 3 points avant la dilatation, seulement là où l'angle entre faces est inférieur à 30°.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/sauterelle/critique/couture.txt"
  },
  {
   "ou": "Pièce « chaine » et cahier du jeu",
   "quoi": "La pièce « chaine » existe dans le modèle mais pas dans la liste du § 6.5. Je n'ai pas vu défiler les maillons quand la roue tourne.",
   "remede": "Ajouter « chaine » au § 6.5 de docs/JEU-QUAD.md, avec son pivot. Si l'atelier du module l'accepte, décaler la carte le long de la chaîne selon l'angle de la roue arrière ; sinon, laisser ainsi, cela ne se voit pas en roulant.",
   "poids": "détail",
   "preuve": "/home/user/appli-scrabble/docs/JEU-QUAD.md, § 6.5"
  }
 ]
}