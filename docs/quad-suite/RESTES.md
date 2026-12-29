# Crampons : ce qui reste (27 décembre 2026, en ligne depuis la version 78)

La longue liste d’atelier du 24 décembre est finie ; elle est dans l’histoire du dépôt (`git log -- docs/quad-suite/RESTES.md`). Ici, seulement ce qui est encore vrai.
Endroits : repère du jeu, « x ; z », cap en degrés (0 : nord, 90 : est), heure du réglage « Sortie libre ».

## 1. À essayer sur un vrai iPhone (commencé le 27 décembre 2026 par le propriétaire : `REPRISE.md`, § 3)
Réglage « Compteur d’images » mis, haute finesse prise. À chaque fois : le sol n’est ni noir ni en damier, l’image reste fluide, le téléphone ne brûle pas, la page ne se recharge pas.
- **Dix minutes de suite, d’abord** : « Trois devant vous » (Estérel, −22535 ; 17666, 16 h). Batterie en jaune (économie d’énergie) ou téléphone chaud, Safari n’affiche que 30 images par seconde : le compteur le dit, et l’image doit rester nette.
- La mare de boue de chaque sortie libre, avec chaque machine : elle se voit de loin, elle ralentit, elle rend la machine gaz ouverts ; en repartant, les roues marquent la route. Puis « treuil » : on y reste pris, et le câble sort la machine.
- Les lieux les plus chargés : Estéron −2875 ; −19089, cap 20, 17 h (premier gué) ; Estérel −21363 ; 18436, cap 48, 13 h ; Barnabé −14572 ; −10721, cap 240, 8 h 30 (pierres, vue du pilote).
- L’ombre au pied des buissons, cinq couches l’une sur l’autre : « Sentier de la Californie » (Estérel, −20901 ; 17600, cap 185), au départ et en roulant. Si l’image peine là et pas ailleurs : `ETAGES`, 5 → 3, dans `js/sim/quad-nature.js`.
- iPhone SE : trois parties de suite sur trois terrains, puis l’avion.
- Dans l’œil du pilote, dix minutes : le cœur tient-il ? Au pas, le regard va dans l’épingle (29° au plus) ; en vitesse, 9°.
- Au doigt et à l’inclinaison : la douceur du guidon sur la traversée du plateau, à 30 puis 50 km/h ; les portes serrées de « trial-5 » (Barnabé −13317 ; −11606) ; un sentier étroit gaz à fond.
- Deux ou trois téléphones, en wifi puis en 4G : dix minutes de balade, se pousser, suivre un ami à cinq mètres, l’invitation touchée depuis Messages.
  En roulant : recevoir un message, verrouiller un téléphone puis le rouvrir. Chez les autres, sa machine doit ralentir ou s’arrêter là où elle est, jamais disparaître d’un coup ni rouler seule ;
  verrouillé, elle n’est plus qu’une ombre que l’on traverse ; à son retour, elle est à l’arrêt au même endroit (`docs/JEU-QUAD.md`, « Un téléphone se fige »). « Pause » sur une forte pente : elle ne doit pas glisser.
- Le son : haut-parleur, écouteurs branchés en route, sonnerie coupée, appel reçu. Les gestes d’iOS : barre du bas, centre de contrôle ouvert en roulant, secouer pour annuler. Une vraie manette.

## 2. Limites connues, acceptées
- Tout a été mesuré sur un navigateur d’essai et une carte graphique logicielle, avec des conducteurs simulés, puis rejoué dans le Safari d’un Mac virtuel (54 à 60 images par seconde) : aucun chiffre ne vient d’un téléphone.
- Mémoire d’image (limite 160 Mo), haute finesse comprise : 125 Mo au plus en « Normale », 132 en « Haute » ; à six machines ensemble, 136 et 145. Un téléphone qui refuserait les photos du lointain en deux morceaux (version 75) reviendrait à 159,5 Mo au pire : garder cette marge.
- Triangles (limite 350 000) : au pire 296 700 triangles et 84 appels de dessin, 229 000 à 252 000 triangles en moyenne, sur les 132 km de pistes des trois terrains, en « Normale » comme en « Haute » (`[navigateur: quad_pistes quad_pistes_haute]`, à refaire après tout changement du décor) ; à six machines groupées, 334 000 à 345 000.
- La photo du sol est un peu douce vue de très haut ; à l’Estérel, en qualité haute, les buissons lointains sont flous ; les cailloux de moins de 18 cm n’ont pas d’ombre portée.
- Au-delà de 100 m, les talus raides perdent un peu de leur grain. Tenir la matière du sol plus loin a été essayé, et regardé en onze endroits des trois terrains : à la finesse d’un téléphone, on ne voit presque pas la différence. Laissé.
- Au-delà du bord de la carte, le pays est inventé : celui d’en face, plié en miroir sur 512 m, puis le relief commun. On ne le voit d’aucune piste ; de très haut, un cran de clarté se devine à 512 m, à midi, vers l’ouest.
  En éco, les collines sont nues au-delà de 900 m. Ce que ces lointains coûtent à la puce d’un vrai téléphone n’est pas mesuré.
- Maisons : bâties en vrai volume à moins de 58 m d’une piste ou de 110 m d’un départ ; plus loin, des boîtes peintes (surtout visibles à l’Estéron). En éco, leur ombre sur le chemin est faible. Contre un mur à demi couvert par la maison voisine,
  un bout de toit peut entrer dans le voisin. Quand une maison s’écrit en roulant, Safari peut recopier jusqu’à 4,6 Mo d’un coup : à regarder dans les hameaux.
- Vue du pilote : sur les bosses, une main sort par moments de l’image (10 % du temps sur le Sanglier, 7 % sur la Sauterelle, 23 % sur le Grillon) ; en regardant tout en bas, une fente se voit au col ; la colonne de direction est un peu anguleuse.
  Une marche arrière et un tonneau se voient de dehors, exprès. Les amis ne paraissent pas dans le rétroviseur du buggy : regard droit, il n’entre dans l’image sur aucun mètre des pistes.
- Pilote vu de dehors : dans un grand slalom, les mains se reprennent sur le volant environ une fois par seconde ; au podium, ses gants sont ceux de la poursuite.
- Petites choses d’image connues : bord en escalier d’une ombre au loin (Estéron, −2320 ; −18290) ; vu d’en bas et de trente mètres, le goudron d’une route monte en pointe au pied d’une paroi (Estéron, −3400 ; −19800, cap 130), mais jamais vu de la route ; les traces de pneus ne reçoivent pas l’ombre fine des machines.
- Un paquet de haute finesse arrivé pendant une sortie sert au départ suivant.
- « Rouler ensemble » : deux machines qui se heurtent de face se recouvrent un instant : 25 à 60 cm à 36 km/h chacune, 70 à 90 à 54, quel que soit le réseau (trente tirages) ; si l’hôte a disparu plus de trois minutes, le podium n’offre pas « Reprendre la sortie ».
  Quand un téléphone s’est figé un instant : un câble tendu entre les deux donne une petite secousse à la reprise ; son image, si elle devait nous traverser, s’efface trois dixièmes de seconde ; en plein tête-à-queue, elle s’efface aussi.
  Si tous les téléphones ne font que 5 à 10 images par seconde, les chocs secouent un peu plus.
  Poussé par le flanc, freins serrés, gaz à fond, le petit quad se couche une fois sur dix devant le buggy, une fois sur cent devant un autre quad ; sorti de l’ombre d’un ami garé, il peut rester penché contre lui, jamais couché.
  En « Réaliste », sans frein, si l’on s’est arrêté contre l’ombre d’un ami, son retour écarte notre machine en douceur (2 km/h d’ordinaire, 4 au pire). Dans la caillasse, un ami qui revient au milieu de notre machine peut rester accroché à elle, et osciller, tant que personne ne redonne des gaz.
- Missions : dans « Ponts croisés », arrêté dans les bosses comme la leçon le demande, différentiels ouverts, on y reste pris, gaz à fond compris, en assisté et en normal ; en réaliste, à fond, on s’en arrache encore une fois sur deux ou trois.
  Sans s’y arrêter, gaz à fond en courte, on passe encore sans le blocage : 2 essais sur 15 en assisté, 1 en normal, 11 en réaliste. L’écran le dit, et fait comparer sur la seconde série.
  En course, 7 arrivées sur 9 valent trois étoiles en normal, 6 sur 9 en réaliste, et il faut « Repartir » au moins une fois dans plus d’une partie sur trois (conducteur simulé).
- L’encodeur d’images au chargement (ETC2) n’a pas d’essai dans Node, seulement dans le navigateur.

## 3. Défauts des pièces communes
Relevés en relisant pour un vrai iPhone, puis en répétant la mise en ligne du 27 décembre 2026. Les versions 77, 79 et 80 les ont réparés. Restent, sans gravité :
- Sans effet visible : reflets recalculés d’un bloc (`js/sim/monde.js:2242-2248`, relancés ligne 2559) ; petits objets créés à chaque image (`js/sim/commandes.js:406`, `js/sim/decor.js:764`) ; des `smoothstep` à bornes inversées dans les deux autres jeux, qui marchent : ne pas y toucher.
- `tests/test_avion_systemes.js` mesure la mémoire au ramasse-miettes près. Il remesure maintenant jusqu’à quatre cents fois avant de se plaindre ; s’il échoue quand même sans que rien ait changé, relancer suffit.
- `js/sfx.js`, `unlock()` : sur iPhone, la musique d’une autre appli s’arrête au premier toucher, même la nôtre coupée. Gardé exprès : sans un lecteur `<audio>` qui a joué, un iPhone en silencieux ne ferait plus entendre un seul bruit de jeu.
  On ne peut pas avoir les deux ; qui veut garder sa musique coupe aussi nos sons.
- Une page qui met plus de 2,5 s à venir est servie dans la version gardée : juste après une publication, une invitation à un jeu tout neuf s’y montre à l’ancienne, et il faut retoucher le lien.
- `sw.js`, `install` : interrompue, l’installation reprend où elle en était, avec ce qui est déjà rangé. Mesuré le 27 décembre 2026, demandes répétées toutes les dix secondes pendant une publication : GitHub vide son cache d’un coup, tous les fichiers changent
  dans la même seconde. Un fichier de la version d’avant rangé sous la neuve demanderait de tomber sur cette seconde-là, installation coupée juste après. Vérifier quand même le vrai site après chaque publication.
- Premier téléchargement de l’avion arrêté en route : la voiture et Crampons partent sans réseau. Avec du réseau, ils prennent d’abord les photos que lui seul montre et qui manquent (1,1 Mo pour Crampons, 2,7 pour la voiture), pour que le ménage de la mise à jour suivante ne les lui retire pas ;
  si le réseau ne répond pas, ils partent sans elles au bout de huit secondes, et la version du décor que l’avion a en entier reste à côté de la neuve jusqu’à ce qu’elles viennent.

## 4. Idées, sans urgence
Relevées par quatre relecteurs neufs ; rien n’est commencé.
- **Un souvenir à montrer** : revoir son passage au ralenti, en garder une photo (demandé par deux relecteurs sur quatre).
- **Changer de téléphone sans tout perdre** : étoiles, temps et franchissements ne vivent que dans la mémoire de Safari ; un code ou un fichier à transmettre suffirait.
- Une voix pour le moniteur de l’école : le site sait déjà parler (`js/sim/sons.js`) ; et une courte démonstration au début des leçons, avec le conducteur simulé.
- À plusieurs : passer la sortie à un autre téléphone quand l’hôte s’en va ; dire qui mène au nombre de victoires ; compléter la grille avec des pilotes du jeu.
- Tracer son propre parcours sur la carte et le donner aux autres ; une machine qui garde la trace des fautes (pneu crevé, direction faussée).
