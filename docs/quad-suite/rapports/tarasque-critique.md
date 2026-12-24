{
 "note": 6.5,
 "avis": "Bonne première passe. La silhouette, l'assiette, la face et l'arrière sont ceux d'un vrai buggy côte à côte, sans copie. En vue de poursuite, elle tient : environ 7,5. La note tombe à 5,5-6 dès qu'on s'approche, pour cinq raisons :\n- la peinture est neuve, unie et peu fine ;\n- les jambes arrière de la cage sont boulonnées sur une aile en plastique ;\n- l'avant est creux entre l'aile, l'élargisseur et l'optique ;\n- les crampons sont des blocs neufs à arêtes vives ;\n- les ressorts ont des spires en étoile.\nÀ côté du Sanglier, à peinture égale, elle paraît plus nue et plus « jouet » : 249 points de texture par mètre sur la livrée contre 414, et un contraste de peinture trois fois plus faible.\n\nÀ GARDER : proportions, jantes à couronne boulonnée, doubles triangles et bras tirés lisibles, platine arrière, console H L R N P, surpiqûres, roue de secours sanglée, treuil, pose du pilote, tenue de la poussière sur les plastiques noirs.\n\nCONTRÔLES CONFORMES\n- Cotes § 5.2 : 1,663 × 3,102 × 1,829 m pour 1,66 × 3,10 × 1,83 ; rayon de roue 0,381 ; pneus 0,250 et 0,274 ; garde au sol 0,3605.\n- Pivots des roues et du volant, repères du treuil et de l'assise : exacts. Repères des pieds : 1 à 2 cm trop haut et 4 à 6 cm trop en arrière.\n- Noms § 6.5 : 45 pièces, tous les noms attendus, aucun triangle à cheval sur deux pièces.\n- Maille proche : aucune face retournée, aucune face nulle.\n- Atlas rempli à 76,4 %, recouvrement 0,02 %.\n- Fichiers sous les plafonds (relief 273 556 octets pour 280 Ko), tailles conformes à quad.json.\n- Pneus contre caisse : aucun contact sur 72 poses.\n\nCONTRÔLES NON CONFORMES OU À SURVEILLER\n- « Aucun heurt » n'est vrai que pour pneus et caisse : le longeron bas traverse le bras tiré dès le repos, et quatre autres croisements apparaissent dans les trains.\n- Modèle de loin : 10 faces à normale opposée et des jours dans le capot.\n- 30 000 triangles pour 30 000 : aucune marge. Mes remèdes sont surtout à coût nul (textures, tracés). Pour arrondir cage, ailes et volant, il faut porter le plafond du véhicule vers 33 000 (véhicule et pilote : 42 000 au § 6.1) ou reprendre des triangles sur les parties cachées de la caisse (14 026).\n\nLIMITES : rendus faits avec le vrai module, mais en rendu logiciel et exposition 1. Le jeu est plus sombre, les verts y seront moins pâles. La finesse de base (sans fichier -hd) n'a pas été regardée à part, ni la pénétration du pilote dans le siège mesurée.\n\nORDRE CONSEILLÉ : 1) livrée et répartition de l'atlas ; 2) pieds de cage ; 3) raccord aile, élargisseur, optique ; 4) crampons ; 5) ressorts ; 6) longeron. Avec ces six points, je la vois autour de 7,5.",
 "defauts": [
  {
   "ou": "Livrée : portes, capot, ailes, toit, hayon",
   "quoi": "Peinture neuve, mate et unie partout : aucun voile, aucune rayure, aucun frottement au passage des genoux, aucune poussière dans les joints. Les grands panneaux de porte et de toit paraissent sortis d'un logiciel. La texture y est aussi grossière : 249 points par mètre (4,0 mm par point) contre 414 sur le Sanglier (2,4 mm), alors que la caisse non livrée prend 26,7 m² d'atlas à 201 points par mètre. Contraste de luminance ±0,045 contre ±0,125. Quand on salit la machine, les plastiques noirs se couvrent mais le vert reste presque propre.",
   "remede": "1) Répartition : livrée à 350 points par mètre, payée en baissant la caisse non livrée d'environ 201 à 178 (d'abord dessous, passages, dessous de benne, longerons). 2) Peinture dans la couleur et la rugosité, sans géométrie : nuance large ±4 % à l'échelle de 20-40 cm ; rugosité 0,34 sur les bombés et 0,50 dans les creux ; dépôt ocre de 3 à 8 mm contre chaque joint et sous chaque vis ; griffes claires de 0,5 à 1 mm, horizontales, sur le bas de porte et le flanc d'aile ; zone lustrée de 15 × 8 cm au bord de porte ; éclats gris sur le nez du capot et le bord des ailes arrière. 3) Laisser le noir monter dans l'atlas, pas dans la teinte, pour que toutes les couleurs en profitent. 4) Donner aux panneaux verts, sous la ceinture, la même prise de poussière que les plastiques.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/a-av34D.png, s-av34D.png (Sanglier, même teinte), c-porteD.png, c-toit.png, g-boue.png ; mesure mat.py : livrée 249 pt/m contre 414"
  },
  {
   "ou": "Pieds arrière de la cage de sécurité",
   "quoi": "Les deux jambes arrière s'arrêtent sur une platine de 104 × 88 mm vissée sur le dessus de l'aile en plastique, sans rien dessous. Le premier tube du cadre est 25 cm plus bas et 17 cm plus vers l'intérieur. Aucune cage réelle ne s'appuie sur une aile, et c'est au centre de la vue de poursuite, en permanence.",
   "remede": "Prolonger la jambe à travers l'aile : ouverture ovale de 70 × 60 mm bordée d'un joint noir de 6 mm, puis tube jusqu'au longeron haut (0,330 ; 0,868 ; z 1,33), avec une platine et un gousset triangulaire de 5 mm soudés sur ce longeron. Autre solution, moins chère : rentrer le pied à x = 0,43 sur le rebord de la benne, au droit d'un montant de 35 mm descendant au longeron et visible dans le passage de roue. Garder les quatre vis sur la platine du bas.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/c-arceauPied.png, b-poursuite-x2.png, r-basse.png ; /home/user/appli-scrabble/outils/quad/tarasque.py:268 (MONT[5]) et l.287 (platine), longeron l.297"
  },
  {
   "ou": "Avant : raccord aile, élargisseur, optique, calandre",
   "quoi": "Le nez n'est pas fermé. Un vide sombre court entre le bord vert de l'aile et le boîtier d'optique ; l'élargisseur se termine en patte plate et pointue qui flotte devant le phare ; une languette verte à pointe vive descend contre la calandre. Du passage de roue et de profil, on voit l'arrière ouvert des phares et le dessous vert de l'aile.",
   "remede": "Descendre le bord de l'aile de 12 à 15 mm pour recouvrir le boîtier avec un jeu constant de 4 mm et un retour de tôle de 10 mm. Terminer l'élargisseur par un arrondi de 25 mm de rayon plaqué sur le boîtier, avec une dernière agrafe à 20 mm du bout. Arrondir la languette à 8 mm et l'arrêter sur le cadre de calandre. Ajouter derrière l'optique un bol noir mat fermé de 8 à 10 pans et prolonger la doublure du passage jusqu'à lui ; passer le dessous de l'aile en noir brut.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/g-optRaccord.png, c-optique.png, c-capotCote.png, c-aileAvDessous.png, a-profilG.png, e-enfG-av.png"
  },
  {
   "ou": "Pneus : crampons",
   "quoi": "Chaque crampon est un bloc à arêtes vives portant exactement la même lamelle en zigzag ou en pointillé, au bord en escalier. Gomme gris argile, uniforme au soleil. Rien n'est usé : ni bord d'attaque arrondi, ni dessus lustré, ni terre au fond.",
   "remede": "Sans triangle de plus : normales adoucies sur 4 à 5 mm au bord des crampons (relief et normales de sommet) et ombre plus dense au pied. Trois à quatre dessins de lamelle alternés, longueur variée de ±15 %, trait de 1,5 mm lissé. Couleur : dessus roulé plus sombre et plus lisse (rugosité 0,75) avec microrayures dans le sens de marche ; bords d'attaque râpés, plus clairs ; fond de sculpture ocre poudreux ; flanc plus noir et plus satiné (0,70). Varier d'un crampon à l'autre de ±6 % en luminance.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/c-bandeAv.png, c-bandeAr.png, e-enfD-av.png, e-pen-avFace.png"
  },
  {
   "ou": "Ressorts des quatre combinés",
   "quoi": "Spires à 8 segments par tour : le ressort dessine une étoile à pointes. Le fil est une gouttière de deux facettes, maigre et plate. Les deux ressorts en série ont la même couleur et presque le même fil. Les combinés sont bien visibles de trois quarts et au débattement détendu : c'est la pièce qui dit « jeu » le plus vite.",
   "remede": "À prix presque égal (432 triangles contre 400) : 12 segments par tour, 9 tours au lieu de 12,5 (petit ressort 2,5 tours, fil 10 mm, serré ; grand ressort 6,5 tours, fil 14 mm), toujours deux facettes à normales rondes. Première et dernière spire couchées sur leur coupelle. Petit ressort noir satiné, grand ressort ocre, pour lire les deux étages. Couleur : vernis usé et poussière sur le dessus des spires.",
   "poids": "décisif",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/c-ressortAr.png, c-ressortAv.png, e-pen-arDos.png, g-moteurAr.png ; /home/user/appli-scrabble/outils/quad/tarasque.py:144 et 165 (8 segments, 4 + 8,5 tours)"
  },
  {
   "ou": "Longeron bas et bras tirés arrière",
   "quoi": "Le longeron bas de la caisse traverse le bras tiré, repos compris, dans 6 positions sur 9 : intersection de x 0,412 à 0,461, y 0,374 à 0,398, z 0,604 à 0,660. Le rapport annonce « aucun heurt », ce qui n'est vrai que pour pneus et caisse. Visible sous la machine et quand elle se cabre.",
   "remede": "Rentrer le longeron avant le bras : remplacer les points (0,548 ; 0,386 ; 0,560) et (0,330 ; 0,386 ; 0,700) par (0,548 ; 0,386 ; 0,320), (0,330 ; 0,386 ; 0,410), (0,330 ; 0,386 ; 0,700). Porter l'axe avant du bras par une chape de deux tôles de 5 mm soudées au longeron. Refaire le contrôle de croisement sur toutes les paires de pièces, pas seulement pneus et caisse.",
   "poids": "visible",
   "preuve": "Mesure /home/user/atelier/vehicules/tarasque/critique/heurt.txt (bras_arD × caisse, 52 croisements au repos) ; /home/user/appli-scrabble/outils/quad/tarasque.py:293"
  },
  {
   "ou": "Phares avant",
   "quoi": "Le clignotant est une barre orange plate et opaque, posée sur une plaque noire lisse avec des tirets en relief autour. Les trois lentilles se lisent comme des billes de chrome dans des entonnoirs. La glace ne se voit pas : ni bord, ni épaisseur, ni reflet.",
   "remede": "Clignotant : barre translucide enfoncée de 6 mm sous la glace, ambre pâle éteint (la couleur vive seulement allumé), stries verticales tous les 4 mm. Lentilles : verre sombre bombé, gros reflet doux en haut et liseré bleuté, bague noire de 3 mm, plus de métal sur la bille. Fond : trois marches en gradins au lieu de la plaque lisse. Glace : bord replié de 4 mm visible, rugosité 0,05, légère teinte fumée et reflet du ciel ; microrayures en bas.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/c-optique.png, e-enf-avFace.png, c-capotCote.png"
  },
  {
   "ou": "Feux arrière",
   "quoi": "C'est ce que le joueur a sous les yeux en poursuite. Une barre orange opaque est posée dans le rouge ; le guide de lumière est en tronçons droits ; le reflet de la glace se casse en tache claire à bords nets.",
   "remede": "Clignotant en ambre éteint, mat et enfoncé derrière la glace. Guide redessiné en courbe : 3 segments de plus par coude, ou courbe peinte sur le fond. Lisser les normales de la glace bombée, d'un seul tenant, pour supprimer la tache. Ajouter un catadioptre en nid d'abeilles de 40 × 25 mm et un bord de boîtier noir de 5 mm.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/c-feu.png, e-enf-arDos.png, r-basse.png"
  },
  {
   "ou": "Cage de sécurité",
   "quoi": "Tubes à 7 pans, cintrages en 2 segments : les facettes se lisent dès qu'un tube passe devant le ciel. La cage paraît trop nue pour 1 000 cm³ : pas de barre latérale entre montant avant et arceau, soudures et goussets à peine lisibles, V arrière qui finit contre la jambe par un bouchon visible.",
   "remede": "Passer les grands tubes à 10 pans et les cintrages à 4 segments (quelques centaines de triangles). Ajouter de chaque côté un renfort de montant avant de 32 mm. Couper le V en gueule de loup sur la jambe, avec un cordon de soudure de 6 mm en écailles, un peu plus clair et bleui sur 10 mm. Goussets de 4 mm avec trou et arête claire. Usure : peinture râpée jusqu'à l'acier à la prise de main et sur l'arête extérieure du toit.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/a-dos.png, c-arceauNoeud.png, r-basse.png ; /home/user/appli-scrabble/outils/quad/tarasque.py:267 et 280"
  },
  {
   "ou": "Pilote et harnais",
   "quoi": "Le pilote conduit sans être attaché : les bretelles ocre restent collées au dossier derrière lui. Dans un buggy à cage, c'est la première chose qu'un connaisseur remarque, et cela se voit par la porte, dans les photos et au garage.",
   "remede": "Ajouter un harnais porté : deux bretelles de 50 mm et une ventrale, tendues à 4 mm au-dessus de la combinaison, de la fente du dossier à la boucle centrale, liées au torse. Compter 150 à 200 triangles. Masquer les bretelles vides du seul siège occupé.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/h-pil-gauche.png, h-pil-porte.png"
  },
  {
   "ou": "Sièges et bretelles",
   "quoi": "Les bretelles commencent coupées net à côté de leur fente au lieu d'en sortir, et plient en segments droits. Les fentes sont des taches floues. De profil, le dossier est une planche mince et haute. Un petit point noir isolé, au milieu du dossier, ressemble à un défaut.",
   "remede": "Centrer la fente sur la bretelle (54 mm pour 50 mm de sangle), avec un cadre en plastique de 6 mm en relief ; faire entrer la sangle de 15 mm sous le bord haut. Trois points de plus par bretelle dans la courbure des reins. Épaissir la coque à 60-70 mm en bas et 40 mm en haut, bourrelets latéraux plus gonflés. Ajouter des plis de tension aux coutures et une assise lustrée. Supprimer le point.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/g-sangle.png, c-siege.png, a-profilG.png"
  },
  {
   "ou": "Contours vus de près : élargisseurs, ailes, volant, manilles, échappement, écope",
   "quoi": "Le bord des élargisseurs et des ailes est une suite de cordes droites de 10 à 15 cm. Les manilles rouges sont des octogones, la sortie d'échappement aussi, le volant et son moyeu se lisent en polygones.",
   "remede": "Mettre les triangles là où le contour se découpe : doubler les points des seules lignes de bord des ailes et élargisseurs (rangées intérieures inchangées, triangles en éventail). Manilles : 12 segments par arc et 5 pans. Sortie d'échappement : 14 pans avec bord roulé. Volant : 36 segments au lieu de 26. Ordre de grandeur : 1 200 à 1 500 triangles, à reprendre dans les parties cachées de la caisse ou à demander au plafond.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/g-trainAv.png, g-moyeuAvInt.png, g-moteurAr.png, c-aileAr.png, c-poste.png"
  },
  {
   "ou": "Vis et rivets de toute la carrosserie",
   "quoi": "Sur la livrée, les vis sont des taches noires floues à bord crénelé : on croit voir des trous. Sur les élargisseurs, les agrafes sont des boutons fondus dans le plastique, cernés d'un halo brun.",
   "remede": "Porter ces petits motifs à 2 mm par point au plus : une pastille d'atlas commune à 1 mm par point, reprise par toutes les vis. Vis à six pans creux : tête grise de 14 mm, creux noir de 5 mm, rondelle, ombre de contact de 2 mm. Agrafe : disque net de 18 mm à bord franc et fente centrale, sans halo.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/g-optRaccord.png, g-capotFil.png, g-moteurSsBenne.png, c-aileAr.png"
  },
  {
   "ou": "Plastiques noirs, corps d'amortisseur, porte-moyeux",
   "quoi": "Le même grain de cuir couvre le plastique injecté, l'aluminium des combinés et la fonte des porte-moyeux. Les matières se confondent, surtout sur les élargisseurs en lumière rasante.",
   "remede": "Quatre finitions distinctes : plastique injecté à grain fin de 0,4 à 0,6 mm, amplitude divisée par deux, avec zones lisses au bord ; aluminium anodisé lisse, rugosité 0,35, fines traces de tournage ; fonte à grain irrégulier de 1 à 2 mm, rugosité 0,75 ; tube peint lisse à 0,45. Le grain de cuir reste aux sièges, au volant et à la planche.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/g-optRaccord.png, g-moyeuAvInt.png, c-ressortAv.png, c-roueAv.png"
  },
  {
   "ou": "Passages de roue et flanc de benne, de profil",
   "quoi": "De profil, les arches sont de grands trous noirs. À l'arrière, le côté de la benne pend en dalle rectangulaire à angles vifs au-dessus de la roue, sans suivre l'arche.",
   "remede": "Découper la joue selon l'arche : rayon de 0,43 m centré sur l'essieu, bord roulé de 8 mm, au lieu du coin droit qui descend à y = 0,70. Doublure avant : deux nervures verticales de 12 mm, bavette souple en bas, éclaboussures claires en éventail derrière la roue. Remonter un peu l'éclairement du fond : occlusion minimale à 0,45.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/a-profilG.png, a-profilD.png, e-pen-ar.png ; /home/user/appli-scrabble/outils/quad/tarasque.py:531 (joue découpée, points à y 0,700)"
  },
  {
   "ou": "Moteur, variateur et transmission vus de l'arrière et par le passage",
   "quoi": "Le bloc se lit comme des polygones sombres empilés : pas de durites, de colliers, de faisceau ni de différence de métal. Le silencieux est un cylindre à pans, sans trace de chaleur.",
   "remede": "Ne travailler que ce qui se voit derrière et par le passage arrière : une durite d'eau de 28 mm avec deux colliers, une gaine de variateur annelée, un faisceau annelé de 12 mm, trois brides. Carter en aluminium sablé clair (luminance 0,25 à 0,30) contre variateur en plastique noir. Silencieux à 14 pans, bleui et bruni sur les 6 premiers centimètres, suie dans la sortie.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/g-moteurAr.png, c-moteurHaut.png, c-trainAr.png"
  },
  {
   "ou": "Grandes surfaces intérieures : dessus de planche, contre-porte, tunnel, bas de hayon",
   "quoi": "Panneaux presque nus, sans joint ni jeu de fabrication. La poignée de porte n'est qu'un rectangle embouti dans la tôle : ni palette, ni gâche, ni serrure.",
   "remede": "Planche : ligne de joint à 6 cm du bord, deux grilles de 90 × 25 mm, bac antidérapant, vis visibles, poussière contre la baie. Contre-porte : filet, sangle de tirage, renfort tubulaire. Porte : cuvette de 110 × 45 mm creusée de 12 mm, palette noire séparée par 2 mm de jeu, gâche et loquet acier sur la tranche.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/c-poste.png, c-tableau.png, c-porteD.png, h-pil-porte.png"
  },
  {
   "ou": "Modèle de loin",
   "quoi": "Des jours s'ouvrent dans le capot, entre la bande noire et les panneaux verts, et près de l'écope : on voit au travers. Le bord de porte est en zigzag, 10 faces ont la normale opposée (8 sur les dossiers, environ 100 cm² chacune). Le jeu garde cette caisse, avec les vraies roues, pour les adversaires proches qui n'ont pas droit au modèle complet : le défaut n'est donc pas réservé au lointain.",
   "remede": "Souder capot, bande noire et écope sur les mêmes points de bord ; à défaut, glisser dessous un panneau noir unique de 2 triangles. Trois points de plus sur l'échancrure de porte. Retourner les 8 faces de dossier (±0,31 et ±0,37 ; 1,343 ; 0,466) et les 2 petites (±0,255 ; 0,853 ; −1,472). Le modèle fait 2 960 triangles pour 3 000 : reprendre la place sur l'arceau de benne et les sangles.",
   "poids": "visible",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/l-loin.png ; topo.py (10 faces) ; /home/user/appli-scrabble/js/sim/quad-modeles.js:1039 (caisse de loin et vraies roues)"
  },
  {
   "ou": "Trains avant, débattements extrêmes",
   "quoi": "Croisements réels : ressort dans le triangle haut, détendu à fond (environ 15 mm) ; soufflet de direction dans le triangle haut, dans 20 poses vers la détente ; pied de combiné contre l'arbre de roue, dans les 45 poses ; roue contre triangle haut, d'environ 10 mm, braquée à fond dans un sens (12 poses).",
   "remede": "Avancer le combiné avant de 15 mm (z −1,205 au lieu de −1,190) et ouvrir son pied en fourche autour de l'arbre : dégage l'arbre et la branche arrière. Écarter la branche avant du triangle haut de 15 mm au droit du ressort. Reculer la crémaillère de 20 mm ou couder le triangle au-dessus du soufflet. Rentrer la rotule haute de 12 mm ou creuser le voile intérieur de jante.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/heurt.txt ; image rendus/g-moyeuAvInt.png"
  },
  {
   "ou": "Bielles et moyeux arrière",
   "quoi": "Bielle basse dans le bout du bras tiré dès la mi-détente, environ 50 mm au maximum (x 0,41 à 0,46 ; y 0,14 à 0,20 ; z 1,21) ; bielle haute touchée à l'enfoncement. La cloche de cardan arrière est ouverte sur un côté et laisse voir le vide.",
   "remede": "Reculer les deux bielles de 25 mm sur des chapes soudées derrière le bras, ou entailler le bout du bras en chape sur 60 mm. Fermer la cloche par un soufflet à 10 pans et 3 plis, avec collier.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/g-moyeuArInt.png ; croise2.py (bras_arD × triBas_arD, 40 croisements)"
  },
  {
   "ou": "Roue de secours dans la benne",
   "quoi": "Vue de près par l'avant de la benne, elle est coupée : les crampons d'épaule flottent, séparés de la carcasse par un jour noir, et certains blocs sont ouverts. Le tri des faces cachées a retiré trop de flanc.",
   "remede": "Baisser le seuil de coupe de x > 0,012 à environ x > −0,030 pour la moitié tournée vers la cabine, ou fermer le flanc par une bande de gomme sombre de 24 pans (48 triangles).",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/c-moteurHaut.png ; /home/user/appli-scrabble/outils/quad/tarasque.py:579 (fonction partiel)"
  },
  {
   "ou": "Coutures d'atlas et de maille",
   "quoi": "Sur la crête des ailes avant, une ligne de points sombres et deux tirets isolés trahissent un joint mal fermé. L'occlusion saute aussi d'un îlot à l'autre : 84 niveaux sur 390 mm sous la caisse (±0,090 ; 0,398 ; 1,095), 70 en (0,322 ; 0,434 ; −0,698), 68 sur la roue de secours. Rugosité : saut de 81 au bord de façade (±0,498 ; 0,942 ; −1,463).",
   "remede": "Mêmes points des deux côtés de la crête, positions soudées avant l'arrondi du paquet ; prolonger la rainure sur toute la longueur ou la retirer. Occlusion et rugosité : moyenne des deux bords de couture sur 6 points, puis débord de 8 points à 2048.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/g-capotFil.png, c-arceauNoeud.png ; couture.py"
  },
  {
   "ou": "Taches noires sur l'épaule des pneus",
   "quoi": "Des taches d'ombre flottent entre les crampons. Elles viennent de la carte d'ombre du jeu, pas du modèle : même effet que sur la Sauterelle.",
   "remede": "À confier à l'atelier du module : passer uqRentre de 0,02 à 0,04 aux deux endroits. Cette valeur avait réglé le cas de la Sauterelle ; je ne l'ai pas réessayée sur la Tarasque.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/a-av34G.png, r-rival-av.png ; /home/user/appli-scrabble/js/sim/quad-modeles.js:880"
  },
  {
   "ou": "Compteur et dessous",
   "quoi": "Des traînées horizontales sombres salissent le fond de l'écran derrière la vitesse. Dessous, la plaque de protection montre un long biseau de facette et des zones vert-jaune apparaissent vers l'avant.",
   "remede": "Fond d'écran uni (luminance 0,01) sous l'affichage du jeu, sans motif cuit. Plaque : deux rangées de points de plus au pli, rayures longitudinales claires et trous de vidange de 30 mm ; passer en noir brut les faces intérieures des panneaux livrés.",
   "poids": "détail",
   "preuve": "/home/user/atelier/vehicules/tarasque/critique/rendus/c-poste.png, c-dessous.png, c-dessousHaut.png"
  }
 ]
}