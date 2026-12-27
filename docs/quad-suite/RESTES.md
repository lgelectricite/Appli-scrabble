# Crampons : ce qui reste (26 décembre 2026)

La longue liste d’atelier du 24 décembre est finie ; elle est dans l’histoire du dépôt (`git log -- docs/quad-suite/RESTES.md`). Ici, seulement ce qui est encore vrai.
Endroits : repère du jeu, « x ; z », cap en degrés (0 : nord, 90 : est), heure du réglage « Sortie libre ».

## 1. À essayer sur un vrai iPhone (jamais fait)
Réglage « Compteur d’images » mis, haute finesse prise. À chaque fois : le sol n’est ni noir ni en damier, l’image reste fluide, le téléphone ne brûle pas, la page ne se recharge pas.
- **Dix minutes de suite, d’abord** : « Trois devant vous » (Estérel, −22535 ; 17666, 16 h).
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
- Missions : dans « Ponts croisés » en réaliste, 5 essais sur 15 passent encore sans le blocage ; en course, 5 arrivées sur 9 valent trois étoiles en normal et en réaliste (conducteur simulé).
- L’encodeur d’images au chargement (ETC2) n’a pas d’essai dans Node, seulement dans le navigateur.

## 3. Pour la session qui publie : défauts des pièces communes
Vus en relisant pour un vrai iPhone, revus sur la version 76 ; rien n’y a été touché (règle du chantier).
- **Gênant** · `js/sim/ecran.js:650-654` : en quittant l’avion ou la voiture, 58 à 71 Mo d’image restent pris. Réduire la toile à un pixel **avant** `dispose()` et `forceContextLoss()`. Crampons le contourne déjà (`quad-jeu.js`).
- **Gênant** · `js/sim/ecran.js:372-383` et `600-607` : l’écran reste allumé pendant une pause oubliée. Rendre le verrou de veille dans `pause(true)`, comme le petit film l’est déjà ; la reprise le redemande.
- **Gênant** · `css/games/avion.css:623, 634` et `css/games/voiture.css:480` : verrou de rotation mis, ces panneaux ne défilent pas au doigt (`touch-action: pan-y`). Mettre `pan-x pan-y`.
- `js/sim/ecran.js:477-487` : `panne()` ne prévient pas le jeu ; dans l’avion et la voiture, le moteur sonne sous « Petite avarie ».
- `css/style.css:182, 228-231, 724-726` : marge du haut comptée deux fois, la page défile pour rien.
- `css/games/avion.css:402` : « Annuler » à 44 px ; `css/style.css:301` : boutons ronds à 42 px ; `css/style.css:575` : pastille « 1–6 » à 10,5 px sur toutes les tuiles.
- `js/sim/monde.js:1494, 1932, 2342` et `js/sim/decor.js:752, 2940` : `setTimeout(…, 0)` ralentis par Safari pendant le chargement ; `ceder()` de `quad-decor.js` y remédie.
- `js/sim/inclinaison.js:242-252` : téléphone très penché, la position de départ n’est jamais prise et rien ne le dit partout.
- `js/sfx.js:1166-1192` et `1476` : la musique d’une autre appli s’arrête au premier toucher. Ne préparer nos lecteurs que si notre musique est voulue.
- `js/sim/charge.js:135-153` : dans l’avion et la voiture, un cache refusé n’est pas signalé (`memoire.plein` à mettre à vrai quand `ouvreCache()` rend `null`).
- `js/sim/avion-jeu.js:3177` et `js/sim/voiture-jeu.js:1291` (écrite par `js/sim/ecran.js:517`) : « Image allégée pour ce téléphone » redite à chaque relance, même quand rien n’a baissé.
- Sans effet visible : reflets recalculés d’un bloc (`js/sim/monde.js:2240-2246`, relancés ligne 2557) ; petits objets créés à chaque image (`js/sim/commandes.js:406`, `js/sim/decor.js:764, 1062`) ; des `smoothstep` à bornes inversées dans les deux autres jeux, qui marchent : ne pas y toucher.

- Deux essais mesurent la mémoire au ramasse-miettes près et ont échoué une fois chacun sur GitHub, puis passé, sans que rien ait changé : `tests/test_voiture_modeles.js` (« aucun objet créé pour eux » : 1953 octets par image pour 1700)
  et `tests/test_avion_systemes.js` (« mémoire : moins de 600 octets » : 1092 pour la Cigale). Relancer suffit ; mais ils peuvent retenir une publication : à prendre un jour sur plusieurs séries, en gardant la plus basse.

## 4. Idées, sans urgence
Relevées par quatre relecteurs neufs ; rien n’est commencé.
- **Un souvenir à montrer** : revoir son passage au ralenti, en garder une photo (demandé par deux relecteurs sur quatre).
- **Changer de téléphone sans tout perdre** : étoiles, temps et franchissements ne vivent que dans la mémoire de Safari ; un code ou un fichier à transmettre suffirait.
- Une voix pour le moniteur de l’école : le site sait déjà parler (`js/sim/sons.js`) ; et une courte démonstration au début des leçons, avec le conducteur simulé.
- À plusieurs : passer la sortie à un autre téléphone quand l’hôte s’en va ; dire qui mène au nombre de victoires ; compléter la grille avec des pilotes du jeu.
- Tracer son propre parcours sur la carte et le donner aux autres ; une machine qui garde la trace des fautes (pneu crevé, direction faussée).
