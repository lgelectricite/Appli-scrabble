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
- « Rouler ensemble » : sur un réseau très lent, deux machines peuvent se recouvrir de 14 à 62 cm avant de s’écarter ; si l’hôte a disparu plus de trois minutes, le podium n’offre pas « Reprendre la sortie ».
  Quand un téléphone s’est figé un instant : un câble tendu entre les deux donne une petite secousse à la reprise ; son image, si elle devait nous traverser, s’efface trois dixièmes de seconde ; en plein tête-à-queue, elle s’efface aussi.
  Si tous les téléphones ne font que 5 à 10 images par seconde, les chocs secouent un peu plus.
  Poussé par le flanc, freins serrés, par une machine plus lourde gaz à fond, un petit quad se couche deux fois sur cent ; sorti de l’ombre d’un ami garé, il peut rester penché contre lui, jamais couché.
  En « Réaliste », sans frein, si l’on s’est arrêté contre l’ombre d’un ami, son retour écarte notre machine en douceur (2 km/h d’ordinaire, 4 au pire). Dans la caillasse, un ami qui revient au milieu de notre machine peut rester accroché à elle, et osciller, tant que personne ne redonne des gaz.
- Missions : dans « Ponts croisés » en réaliste, 5 essais sur 15 passent encore sans le blocage ; en course, 5 arrivées sur 9 valent trois étoiles en normal et en réaliste (conducteur simulé).
- L’encodeur d’images au chargement (ETC2) n’a pas d’essai dans Node, seulement dans le navigateur.

## 3. Défauts des pièces communes
Relevés en relisant pour un vrai iPhone. Les versions 77 et 79 ont réparé les trois gênants (l’image gardée en mémoire après l’avion ou la voiture, l’écran allumé pendant une pause oubliée, les panneaux qui ne défilaient pas, verrou de rotation mis)
et la plupart des petits. Restent :
- `js/sfx.js:1166-1192` et `1476` : la musique d’une autre appli s’arrête au premier toucher. Ne préparer nos lecteurs que si notre musique est voulue.
- `js/sim/charge.js:137-155` : dans l’avion et la voiture, un cache refusé (`ouvreCache()` rend `null`) n’est pas signalé : `memoire.plein` à mettre à vrai dans ce cas aussi.
- `css/games/avion.css:410` : « Annuler », dans la barre de chargement, à 44 px au lieu de 48 ; `css/style.css` : boutons ronds à 42 px, pastille « 1–6 » à 10,5 px sur toutes les tuiles.
- iPhone d’avant iOS 18.4, appli posée sur l’écran d’accueil : le verrou de veille y est accordé mais ne tient rien. L’écran 3D a son petit film (`js/sim/ecran.js`) ; le salon (`js/sim/quad-salon.js`) et le téléchargement d’un terrain (`js/games/quad.js`) n’ont que le verrou :
  l’hôte rentré au salon pendant que les autres roulent doit toucher son écran de temps en temps.
- Sans effet visible : reflets recalculés d’un bloc (`js/sim/monde.js:2242-2248`, relancés ligne 2559) ; petits objets créés à chaque image (`js/sim/commandes.js:406`, `js/sim/decor.js:764`) ; des `smoothstep` à bornes inversées dans les deux autres jeux, qui marchent : ne pas y toucher.
- `tests/test_avion_systemes.js` mesure la mémoire au ramasse-miettes près (« moins de 600 octets » : 1092 pour la Cigale, une fois sur GitHub, sans que rien ait changé). Relancer suffit ; mais il peut retenir une publication.

Vus en répétant la mise en ligne, le 27 décembre 2026 ; tous étaient déjà dans la version 77, et aucun ne touche un seul jeu :
- `js/app.js`, `quitToHome` : la partie gardée est effacée, sans question, par « Mon profil » puis « Retour », par une invitation à laquelle on renonce, et en ouvrant la tuile d’un simulateur ou un lien d’invitation à Crampons (`ouvreJeu`).
- `js/app.js`, `rechargerPropre` (« Recharger l’application ») : sans réseau, l’appli s’efface et ne se rouvre plus ; avec du réseau, les décors sont à reprendre. Refuser sans réseau, et garder les réserves de décors.
- `js/app.js`, `openReglages` : la version affichée est la dernière par ordre alphabétique (« v99 » après « v100 »), même quand son installation a échoué.
- `sw.js`, `install` : interrompue (téléphone plein, réseau lent), elle repart de zéro ; et un fichier que le serveur rendrait encore dans sa version d’avant est gardé jusqu’à la version suivante. Vérifier le vrai site dix minutes après chaque publication.
- Une page qui met plus de 2,5 s à venir est servie dans la version gardée : juste après une publication, une invitation à un jeu tout neuf s’y montre à l’ancienne, et il faut retoucher le lien.

Vus par la dernière relecture, le même jour ; aucun n’a retenu la mise en ligne. « Essayé » : sur une copie, dans Node ou un navigateur, sans repasser toute la suite d’essais.
- `js/sim/charge.js`, `requis()` : quand le premier téléchargement de l’avion s’arrête en route (réseau coupé, ou « Annuler »), la voiture refuse ensuite de partir sans réseau, pour des images d’aérodrome qu’elle ne montre pas ; Crampons aussi, mais il faut tomber sur une seconde précise.
  Déjà là en 77 pour la voiture. Essayé : ne réclamer ces images qu’avec du réseau, `if (!re || !loin && !horsLigne() && …`.
- `js/sim/charge.js`, `avec()` : sans réseau, un paquet du décor commun qui refuse deux fois de se déplier fait effacer les six, et aucun des trois jeux ne part plus avant le retour du réseau. Essayé : ne rien effacer sans réseau.
- `js/sim/charge.js`, `reprend()` : la photo neuve est rangée sans que sa taille soit vérifiée, et si la place manque pour la ranger, le téléphone est dit « plein » alors qu’il ne manque rien. Essayé : ne ranger que si `b.size === f.octets`, et sans toucher à `memoire.plein`.
- `js/sim/voiture-charge.js`, `lu()` : une photo de Corniche illisible est effacée avant d’être redemandée, même sans réseau (lu dans le code, pas joué). Suivre plutôt `charge.js` : garder l’ancienne tant que la neuve n’est pas là.
- Bas de `js/app.js` : une place en ligne datée du futur (horloge avancée, puis remise à l’heure) empêche la sortie de Crampons de se rouvrir seule après un rechargement ; la tuile y ramène. Essayé : compter pour zéro une date à venir, dans cette comparaison seulement.
  Ne pas toucher à `siegeRecent()` : un invité y perdrait sa place.
- `sw.js`, dernière règle : un fichier absent de la réserve est attendu sans limite. Une version qui ajouterait une feuille de style ou un script resterait blanche sur un réseau connecté mais muet ; `index.html` ne s’en garde que pour les fichiers de Crampons. En faire autant pour tout nouveau fichier.

## 4. Idées, sans urgence
Relevées par quatre relecteurs neufs ; rien n’est commencé.
- **Un souvenir à montrer** : revoir son passage au ralenti, en garder une photo (demandé par deux relecteurs sur quatre).
- **Changer de téléphone sans tout perdre** : étoiles, temps et franchissements ne vivent que dans la mémoire de Safari ; un code ou un fichier à transmettre suffirait.
- Une voix pour le moniteur de l’école : le site sait déjà parler (`js/sim/sons.js`) ; et une courte démonstration au début des leçons, avec le conducteur simulé.
- À plusieurs : passer la sortie à un autre téléphone quand l’hôte s’en va ; dire qui mène au nombre de victoires ; compléter la grille avec des pilotes du jeu.
- Tracer son propre parcours sur la carte et le donner aux autres ; une machine qui garde la trace des fautes (pneu crevé, direction faussée).
