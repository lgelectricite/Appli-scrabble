{
 "note": 6.8,
 "avis": "EN BREF. À la distance du jeu (poursuite, 844×390, champ 60°), on croit à un vrai petit quad utilitaire : environ 8/10. À un ou deux mètres (menu, garage, photo, arrêt), on tombe à 5,5-6. Ce ne sont pas les proportions qui trahissent le faux, ce sont des contours faits de cordes droites, des taches cuites sur les jantes, un moteur en boîtes et des ressorts en crochets. Rien n'est à recommencer.\n\nÀ GARDER. La silhouette et les proportions, bien distinctes du Sanglier. La selle (skaï, coutures, liseré). Le porte-bagages. Le grain des plastiques. Les décalques nets. La glace de phare qui reflète le ciel. Le pont arrière. La salissure. La vue aux yeux du pilote (h-pilote.png). Le pilote bien posé. Sous la même lumière, la finition générale vaut celle du Sanglier (s-av34D.png), les roues exceptées.\n\nCONTRÔLES (paquet livré relu avec mon propre lecteur, rendu dans le vrai module avec la vraie fiche physique).\n- Cotes du § 5.2 : conformes. Longueur 1,781 m ; hauteur 1,099 ; garde 0,2125 ; assise 0,800 ; repose-pieds 0,330 ; rayons de roue 0,280 et 0,278. La largeur est de 1,030 pour 1,02 au contrat (voie et pneus) : sans gravité. Mon contrôle de la poignée n'est pas concluant, mais les repères des mains sont justes.\n- Pièces et pivots du § 6.5 : 26 pièces, noms et pivots justes, aucun triangle à cheval sur deux pièces.\n- Faces : aucune retournée de près ; 9 triangles à normale douteuse sur le modèle de loin.\n- Trous : aucun dans les voiles de jante ; un petit jour turquoise près de l'amortisseur arrière.\n- Traversées : 165 poses essayées (enfoncé, pendu, croisé, braqué à fond). Aucun pneu ne touche autre chose que son propre moyeu. Les poses extrêmes avec pilote en selle passent à l'œil ; les bottes n'ont pas été contrôlées par calcul.\n- Atlas : rempli à 78 %, recouvrement 0,01 %. Pneu 547 points par mètre, livrée 480, moteur 263 seulement. Marges minces, coutures d'occlusion par endroits.\n- Budgets tenus : 22 000 triangles de près, 2 596 de loin ; 184, 85 et 224 Ko ; haute finesse 3,9 Mo.\n\nORDRE CONSEILLÉ. 1) Voile de jante : une correction de motif, le meilleur gain pour l'effort. 2) Arrondir les contours du premier plan. 3) Ressorts. 4) Moteur. 5) Pneus. Il ne reste aucune marge sous 22 000 triangles : reprendre sur les faces cachées, ou demander un plafond de 24 000 à 25 000. Avec les défauts décisifs corrigés, j'estime le modèle à 7,8-8.\n\nÀ SAVOIR. La traînée noire hachurée au pied des crampons n'est PAS un défaut du modèle : elle disparaît sans soleil et existe aussi sur le Sanglier. C'est l'ombre calculée en direct ; je la classe à part, en détail, pour l'atelier du module d'affichage. Mes rendus viennent d'un navigateur sans carte graphique, pas d'un iPhone. Mes premiers lancements ont manqué de mémoire et ont pu gêner d'autres ateliers à ce moment-là. Rien n'a été modifié dans le dépôt.",
 "defauts": [
  {
   "ou": "Contours du premier plan : casquette et cercle de phare, lèvre de jante, talon de pneu, bord des ailes, arceau avant, bol du compteur",
   "quoi": "Les silhouettes sont des polygones. La lèvre de la casquette est faite d'une dizaine de cordes et finit en lame sans épaisseur ; le cercle de phare et surtout l'ampoule ont des pans visibles ; la jante et le talon sont à 24 pans ; les tubes coudés tournent en deux segments. C'est ce que l'œil lit en premier de trois quarts avant.",
   "remede": "Casquette : 20 à 24 points sur la lèvre, avec un bord roulé de 4 à 5 mm d'épaisseur réelle. Lèvre de jante, talon de pneu et cercle de phare : 32 à 40 pans, seulement sur les anneaux de silhouette, le reste gardant 24. Ampoule : 20 pans. Coudes de l'arceau : 4 segments, rayon 45 mm. Bord avant de l'aile : 3 à 4 points de plus à la pointe. Reprendre les triangles sur les faces cachées, ou demander un plafond de 24 000 à 25 000.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/c-phare.png ; g-pointeCapot.png, a-face.png, c-roueAv.png et e-roueD-penG.png (même dossier) ; outils/quad/grillon.py:86 (n=24)"
  },
  {
   "ou": "Voile des quatre jantes, autour du moyeu",
   "quoi": "Quatre taches noires triangulaires, coupées net, entre les vrais écrous : 16 sur la machine. Ce sont des empreintes d'écrous fantômes. Le voile est un secteur de 45° répété 8 fois, alors que les 4 écrous sont posés à 22,5° + 90° : leur ombre cuite s'imprime aussi aux quatre places vides. Elles restent visibles soleil éteint et avec ou sans haute finesse.",
   "remede": "Faire du voile un secteur de 90° (deux lumières, un écrou centré) répété 4 fois. Autre solution : cuire le voile sans les écrous, puis poser l'ombre par un motif rond lié à chaque écrou (rayon 16 mm, fondu 6 mm). Faire de même pour le motif de crasse. Vérifier ensuite un voile déroulé : 4 taches rondes, pas 8.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/fantome.png ; voile-avD.png, c-roueAvProfil.png, g-traineePneu-sansSoleil.png (même dossier) ; outils/quad/grillon.py:86-102"
  },
  {
   "ou": "Moteur, vu des deux côtés entre réservoir et marchepied",
   "quoi": "C'est l'argument de cette machine (refroidie par air, moteur à découvert) et c'est la zone la moins fine. Côté droit, un carter en parallélépipède gris, un carburateur et un cache-culbuteurs en cubes, sans cuve, collier ni vis. L'échappement est coudé en deux segments. Presque tout est du même noir. Du côté gauche les ailettes se lisent mieux, mais leurs coins restent taillés à la serpe. Densité 263 points par mètre, contre 480 à 550 ailleurs.",
   "remede": "Carter en deux demi-coques à congés de 8 à 12 mm, plan de joint, 8 vis, un couvercle rond de chaque côté. Cylindre en alu brut sablé (sRVB 140 à 150, rugosité 0,6), 9 ou 10 ailettes de 2,5 mm à coins arrondis, détachées du fût. Culasse à 4 goujons, bougie et capuchon noir. Carburateur avec cuve cylindrique, pipe et collier. Échappement à 5 segments par coude, bleui près de la culasse. Porter la densité du moteur à 400 points par mètre, en la prenant sur le dessous.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/c-moteurD.png ; c-moteurDhaut.png, c-moteurG.png, g-moteurAvG.png (même dossier) ; densité mesurée 263 points/m ; outils/quad/grillon.py:442 et 466"
  },
  {
   "ou": "Ressorts avant et arrière",
   "quoi": "6,2 spires de 8 pans, avec un fil en gouttière ouverte dont on voit l'intérieur : le ressort se lit comme une suite de crochets pointus. Roue pendante c'est pire, car les spires s'écartent. Visible de face, dans le passage de roue et de dos en caméra basse. Le maillage n'est pas troué (251 triangles, un seul morceau) : c'est la forme qui est trop pauvre.",
   "remede": "8 à 9 spires à 12 pans, fil de 9 mm fermé à 4 pans avec normales lissées, première et dernière spires plates posées dans leur coupelle. Coût : environ 800 triangles par ressort. Si c'est trop, 7 spires à 10 pans et fil fermé à 3 pans, arête cachée vers l'axe. Correction dans l'atelier commun : le Sanglier en profite.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/g-ressortAv.png ; g-ressortAr.png, e-pondu-pont.png, g-cata.png (même dossier) ; outils/quad/atelier.py:682 et 1010"
  },
  {
   "ou": "Bande de roulement des quatre pneus",
   "quoi": "Les crampons sont des boîtes à arêtes vives posées sur une carcasse lisse : ni congé au pied, ni dépouille. Chaque crampon central porte la même gravure en W, qui lit comme un logo répété 20 fois, et les incisions ont un halo brun. Le pneu paraît moulé en jouet, moins crédible que celui du Sanglier. Le taux de plein est correct (40 % contre 46 % au Sanglier) : le problème est la forme, pas le nombre.",
   "remede": "Dépouille de 8 à 10° sur les flancs des crampons, congé de pied de 4 mm (dans la carte de normales si le budget manque), arêtes du dessus cassées à 1,5 mm. Supprimer le W : deux incisions droites de 2 mm, sans halo, décalées d'un crampon à l'autre. Ajouter une nervure de liaison basse (3 mm) entre crampons centraux. Émousser 2 ou 3 crampons différemment et ternir le dessus, usé par le sol.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/c-bande.png ; e-roueD-enfD.png, e-pondu-pont.png, g-traineePneu-sansSoleil.png, deroule-grillon-arD.png (même dossier)"
  },
  {
   "ou": "Soufflet de colonne de direction, au milieu de la console",
   "quoi": "Motte difforme à facettes, un lambeau de base relevé, et le câble de frein qui y plonge sans passe-fil. Il est au centre de l'image dans la vue du pilote et sur les gros plans. Défaut déjà signalé sur le Sanglier.",
   "remede": "Collerette ronde de 90 mm couchée dans le plan de la console, 3 vis, puis 4 plis réguliers à 12 pans qui se resserrent autour du tube. Faire passer les câbles par deux œillets de caoutchouc de 14 mm à côté.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/g-soufflet.png ; c-capotCote.png (même dossier) ; outils/quad/grillon.py:319 (console)"
  },
  {
   "ou": "Protège-mains",
   "quoi": "Contour d'une douzaine de points, arête inférieure pliée et crénelée, ouïes seulement peintes et floues, vis floue. Comme ils se découpent sur le ciel, leur polygone se voit de loin.",
   "remede": "18 à 20 points sur le contour, bord roulé de 4 mm, ouïes en vrai creux de 3 mm ou supprimées, vis en relief modelé. Les passer en noir grainé comme sur beaucoup de vrais utilitaires : cela calme aussi la quantité de bleu.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/g-garde.png ; c-gardePilote.png, h-face-pilote.png (même dossier)"
  },
  {
   "ou": "Livrée bleue (ailes, capot, réservoir, protège-mains)",
   "quoi": "Au soleil, la teinte part vers un bleu layette uni et brillant, sans variation : du plastique de jouet. À l'ombre, la même teinte est très juste. Les pièces peintes sont par ailleurs toutes au même état de neuf.",
   "remede": "Assombrir et désaturer la teinte d'environ 15 à 20 % (de #2f7f93 vers #2a6675) et la juger au soleil, pas à l'ombre. Varier la rugosité de 0,45 à 0,65 par larges plages. Éclaircir les arêtes sur 2 à 3 mm, micro-rayures sur le haut des ailes et au passage des bottes, léger voile mat sur les faces horizontales.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/a-av34D.png, à comparer à g-couvert-av34.png (même dossier) ; livrée : sRVB moyen 198, rugosité moyenne 0,52"
  },
  {
   "ou": "Façade noire sous le phare et sous les ailes avant",
   "quoi": "Les ouïes sont peintes : bords bruns baveux, aucune profondeur, elles s'écrasent en vue rasante. Deux petites taches noires parasites traînent à côté des vis, de chaque côté. La pointe d'aile s'arrête au-dessus de la façade en laissant un jour noir irrégulier.",
   "remede": "Creuser trois fentes réelles de 6 mm (24 triangles par côté) ou les supprimer. Effacer les deux taches et refaire la cuisson à cet endroit. Tirer le jour entre aile et façade à une largeur constante de 5 à 6 mm.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/g-facade.png ; g-pointeCapot.png, g-cata.png (même dossier) ; taches vers x ±0,2, y 0,58 à 0,65 ; outils/quad/grillon.py:292"
  },
  {
   "ou": "Feux et catadioptres arrière",
   "quoi": "Le cerclage chromé a environ 14 pans et un relief froissé, comme du papier d'aluminium. Les catadioptres sont des disques à 12 pans, rouge vif uni, posés sur la tôle. Le joueur a cet endroit sous les yeux toute la partie.",
   "remede": "Cerclage à 24 pans, normales lisses analytiques (exclure cette pièce de la cuisson de normales). Glace bombée d'un seul tenant, rouge sombre éteinte. Catadioptre à 20 pans, encastré de 3 à 4 mm dans un cadre noir, rouge ramené à environ 90/8/8, trame de prismes plus fine (1,5 mm).",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/c-feu.png ; e-enfonce-pont.png (même dossier) ; outils/quad/grillon.py:374 (cercle à 12 points)"
  },
  {
   "ou": "Sabot avant et bas du berceau",
   "quoi": "Un grand V d'un ton différent barre la tôle : elle est pliée en deux plans, mais les normales sont moyennées à travers le pli sur deux grands triangles de 75 cm². Les trous noirs sont décalés des têtes de vis, et les tubes du berceau finissent ouverts, à bord déchiqueté.",
   "remede": "Garder l'arête vive au pli (deux normales) ou y poser un vrai pli arrondi de 6 mm à deux boucles. Recaler les motifs de vis sur les têtes. Fermer les tubes par un bouchon ou les écraser en patte soudée. Ajouter des rayures dans le sens de la marche.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/g-sabot.png ; c-calandre.png, g-moyeuAv.png (même dossier) ; mesure : faces centrales de 73 à 76 cm², normales (0 ; -0,49 ; -0,87) et (0 ; -0,83 ; -0,56) mélangées"
  },
  {
   "ou": "Frein et transmission sur le pont arrière",
   "quoi": "Le tambour cannelé se lit comme une poulie ou un soufflet. Le levier est une barre claire verticale, sans attache ni câble. L'arbre est un tube lisse. La pièce est en pleine vue de dos, surtout suspension pendante.",
   "remede": "Soit un disque de 180 mm × 4 mm avec un étrier à deux vis et sa durite, soit un tambour lisse à une seule nervure, avec levier noir, axe, câble et ressort de rappel. Mettre le levier au ton du pont.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/c-pontAr.png ; e-pondu-pont.png, a-dos.png (même dossier) ; outils/quad/grillon.py:166"
  },
  {
   "ou": "Vide entre réservoir, aile avant et moteur, de profil",
   "quoi": "On voit le sol au travers de la machine : cadre nu, pas de boîte à air, de batterie ni de faisceau. Un vrai petit quad est bouché à cet endroit. Un petit jour turquoise se voit aussi de dos, près de l'amortisseur arrière.",
   "remede": "Une boîte à air noire (environ 220 × 160 × 140 mm, congés 20 mm) derrière le cylindre, un bac à batterie sous la selle, une gaine de faisceau le long du tube supérieur. Moins de 200 triangles, tout en noir mat. Prolonger la bavette arrière de 40 mm pour fermer le jour.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/a-profilD.png ; a-profilG.png, g-moteurAvG.png, c-pontAr.png (même dossier)"
  },
  {
   "ou": "Étiquettes d'avertissement (plage arrière et ailes avant)",
   "quoi": "Rectangles blancs trop purs, à coins vifs. En poursuite, « CHARGE MAXI 30 KG » devient un pixel blanc qui attire l'œil au milieu de la plage noire.",
   "remede": "Fond gris alu (sRVB 150) au lieu de blanc, coins ronds de 3 mm, un coin usé, taille réduite de 25 %. Déplacer celle de la plage arrière vers un bord.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/b-poursuiteVirage-x2.png ; c-porteB.png (même dossier) ; outils/quad/grillon.py:377 (collants)"
  },
  {
   "ou": "Fonds de creux : tambours de jante, ouïes, incisions",
   "quoi": "L'ombre des creux tourne au brun orangé, comme une rouille ou une brûlure, jusque dans l'intérieur ivoire des jantes. Cela donne un halo peint autour de chaque détail.",
   "remede": "Désaturer la crasse des creux de moitié (vers sRVB 70/64/58) et la limiter aux points bas. Laisser l'ombre à la seule occlusion, sans la doubler dans la couleur.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/g-facade.png ; g-traineePneu-sansSoleil.png, e-croise-face.png (même dossier)"
  },
  {
   "ou": "Coutures et marges de l'atlas",
   "quoi": "Marges minces : les 493 îles se rejoignent à 422 dès qu'on les élargit d'un point (sur 2048), et presque toutes à 4 points. Sur les surfaces lisses, l'occlusion saute au bas du réservoir et du cache latéral (écart de 114 à 181 sur 255). Un léger changement de ton est visible au milieu de la bande de roulement.",
   "remede": "Marge de 6 points minimum à 2048 entre îles, dilatation des couleurs sur 8 points. Moyenner l'occlusion des deux bords sur les coutures dont l'angle est inférieur à 20°, en commençant par le réservoir. Raccorder le motif du pneu de part et d'autre de l'axe.",
   "poids": "détail",
   "preuve": "Mesures : couture.py et recouvre.py dans /home/user/atelier/vehicules/grillon/critique/ ; point (±0,127 ; 0,708 ; 0,047) ; sur surfaces lisses, écart d'occlusion médian 5, 95e centile 60,6"
  },
  {
   "ou": "Petites pièces : câbles, compteur, répétiteur orange, marchepied, pédale",
   "quoi": "Câbles et durites en deux segments anguleux. Bol du compteur posé sur une tige nue. Répétiteur orange en hexagone plat qui déborde du bord de l'aile. Plages de tons polygonales sur le marchepied. Pédale de frein minuscule, sur un bras sans axe.",
   "remede": "Câbles à 6 segments en courbe douce. Platine sous le compteur, prise sur le pontet. Répétiteur remonté de 8 mm, bords arrondis, cadre noir de 2 mm. Lisser les tons du marchepied. Pédale de 70 × 45 mm, avec axe et butée visibles.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/g-cata.png ; g-pedale.png, c-marche.png, c-colonne.png (même dossier) ; outils/quad/grillon.py:271"
  },
  {
   "ou": "Modèle de loin et propreté du maillage",
   "quoi": "9 triangles à normale opposée et 1 317 coordonnées d'image nulles (couleurs empruntées) sur le modèle de loin. 28 arêtes douteuses de près, sur les bouche-trous. Sans effet visible aux tailles où ce modèle s'affiche normalement (moins d'environ 60 points de haut).",
   "remede": "Recalculer les normales de ces 9 triangles avant export. Rien d'autre à faire tant que le module ne l'affiche pas plus près.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/l-loin.png (affiché volontairement de trop près) ; comptage par topo.py (dossier critique)"
  },
  {
   "ou": "Hors modèle : module d'affichage, ombre portée sur les pneus",
   "quoi": "Une traînée noire hachurée apparaît au pied de certains crampons au soleil rasant. Elle n'est pas cuite dans les cartes : elle disparaît soleil éteint et se retrouve sur le Sanglier. C'est l'ombre calculée en direct. Je n'ai pas départagé l'ombre propre du module et la carte d'ombre de mon banc.",
   "remede": "À vérifier par l'atelier de quad-modeles.js : même vue avec l'ombre propre coupée. Si elle est en cause, augmenter le décalage selon la normale sur les pièces de roue ou adoucir le filtrage. Rien à corriger dans le Grillon.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/grillon/critique/rendus/g-traineePneu.png (soleil), à comparer à g-traineePneu-sansSoleil.png et s-trainee.png (Sanglier), même dossier ; js/sim/quad-modeles.js:873-888"
  }
 ]
}