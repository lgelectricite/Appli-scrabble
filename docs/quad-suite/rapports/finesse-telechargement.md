# Finesse : téléchargement. Compte rendu

La haute finesse se prend carte par carte, en fond. Les six points de la mission sont faits, avec une réserve : **le premier départ pèse 19 Mo, pas moins de 10**. Les essais Node et les dix parties navigateur passent. Rien n’a été essayé sur un vrai iPhone.

## Limites franches

1. **Premier départ.** La base de Saint-Barnabé avec le Sanglier pèse 9,7 Mo. S’y ajoute le décor commun de l’appli (horizon, three.js), environ 9,5 Mo. La touche annonce bien 19 Mo. Descendre sous 10 Mo demande d’alléger ce décor commun, qui n’est pas à moi.
2. **iPhone.** Tout vient de Chromium. Restent à voir sur l’appareil : la mémoire de Safari pendant un rangement, `storage.persist`, la vraie place disponible.
3. **Mesure en sortie.** Elle est faite avec une charge simulée de 5 ms par image et un serveur local, pas avec le vrai rendu 3D.
4. **ASTC.** Le menu ne sait pas si le téléphone lit ces textures. Il peut donc faire prendre des fichiers que l’image n’utilisera pas.
5. **Table à refaire.** `python3 outils/quad/table.py` doit être relancé après le dernier fichier de données, sinon le terrain est refusé.
   - `barnabe-photo-hd.bin` a été refait à 18 h 14, avec sa table, pendant un essai : seul ce fichier a été repris.
   - À ma dernière vérification (18 h 17), les 47 poids et empreintes de la table étaient justes.
6. **Reprise après rechargement.** Elle a lieu quand on rouvre Crampons, pas depuis l’accueil de l’appli.

## Ce qui a changé

| Fichier | Changement |
| --- | --- |
| `js/sim/quad-charge.js` | gros fichiers par morceaux, empreinte vérifiée, `hd`, `guette`, `a()` tenu à jour |
| `js/sim/quad-finesse.js` (nouveau, 30 Ko) | la file de téléchargement, et ce que le menu en montre |
| `js/games/quad.js` | branchements ; **216 351 octets**, limite 220 000 |
| `css/games/quad.css` | présentation, touches de 48 px |
| `outils/quad/table.py`, `data/quad/quad.json` | empreinte `v` de chaque fichier |
| `sw.js`, `js/sim/charge.js` | le nouveau script est déclaré ; `CACHE` n’est pas relevé |
| `tests/test_quad.js`, `tests/browser/test_quad.js` | essais nouveaux, poids mis à jour ; nouvelle partie `finesse` |
| `docs/JEU-QUAD.md` (§ 3.2, 8.1, 9, 9.1, 10), `tests/README.md` | mis à jour |

## Ce que voit le joueur

- **Une seule question**, après la première sortie. « Oui » vaut aussi pour les terrains suivants. Un refus est retenu.
- **Après un oui**, la grande touche annonce la suite : « 14 Mo à télécharger, puis 13 Mo en fond ». « Sans » la refuse pour ce terrain.
- **Dans Libre** : la touche « Haute finesse · 34 Mo », puis l’avancement et « Arrêter ». Un petit signe marque les vignettes en haute finesse.
- **Dans Réglages** : « Finesse », Essentielle ou Haute. « Hors ligne » donne une ligne par carte, avec Prendre, Arrêter, Reprendre, Compléter ou retirer. « Tout garder » compte la haute finesse si « Haute » est choisi.
- **« Essentielle »** arrête la file et laisse de côté ce qui est là, sans l’effacer.
- **L’appli fermée**, ou plus d’une demi-heure d’absence : le menu propose « Reprendre » et ne repart pas seul. Si la carte était voulue, le reste revient après le prochain départ, annoncé sur la touche.

**Poids actuels** : haute finesse 68,2 Mo en tout, base 22,4 Mo.
- Première carte : 31 Mo avec une machine déjà là, 34 Mo avec deux.
- Carte suivante : 13 Mo.

**Textes nouveaux**
- « Saint-Barnabé en haute finesse ? Sol, roche et machines plus nets : 34 Mo à télécharger, une seule fois, pendant que vous jouez. Les autres terrains suivront, leur poids toujours dit d’avance. » / « Oui, 34 Mo » / « Non merci »
- « Elle arrive : encore 29 Mo », « Ensuite : 13 Mo », « Le réseau se fait attendre : encore… », « Pas finie : il reste… »
- « Plus assez de place : il faut 13 Mo », « Pas arrivée entière : il reste… », « Prenez d’abord le terrain », « Encore 3,9 Mo pour les machines »
- « Puis 13 Mo de haute finesse, pendant que vous roulez. »
- « Retirer la haute finesse ? 34 Mo rendus. Le terrain reste jouable. »
- « Dont 34 Mo de haute finesse, ensuite et en fond. »
- « Légère à télécharger. « Haute » rend le sol, la roche et les machines plus nets. »

## Comment les fichiers arrivent

- **Morceaux.** Un fichier de plus de 2 Mo vient par morceaux de 512 Kio, rangés aussitôt, au plus 2 Mio par demande. La reprise se fait au morceau suivant, par l’en-tête Range. Si le serveur ne sait pas le faire, seul ce fichier recommence.
- **Contrôle.** L’empreinte est vérifiée une fois, quand le fichier est entier. Une nouvelle version de l’appli ne retélécharge pas un fichier inchangé.
- **Priorité.** Un départ passe devant. La file attend ensuite 20 s, puis prend en jeu un morceau suivi d’un repos d’au moins 2 s. En pause, elle reprend sa vitesse.

Mesure sur 20 s, deux passages par cas :

| Cas | Images de plus de 34 ms | Pire image | Reçu |
| --- | --- | --- | --- |
| Sans téléchargement | 1 et 5 | 50 ms | 0 |
| Au pas (réglage retenu) | 3 et 5 | 50 et 83 ms | 4,7 Mo |
| Sans frein | 43 et 69 | 167 et 150 ms | 30,5 Mo |

Au pas, 31 Mo demandent un peu plus de deux minutes de conduite.

## Essais

- **Node** : `test_quad.js`, `test_syntaxe.js` et `test_games.js` passent.
- **Navigateur** : `menu`, `partie`, `tour`, `reseau`, `versions`, `finesse`, `avion`, `jeu`, `train`, `ensemble` et `test_offline.js` passent.
  - `jeu` et `train` ont d’abord échoué sur « Target crashed » (page tuée ; manque de mémoire de la machine probable). Relancés seuls, ils passent.
  - `ensemble` demande le module `ws` dans `NODE_PATH`.
- **Cas couverts, en Node ou en navigateur** :
  - coupures à plusieurs endroits, dernier octet compris ; serveur sans Range ; page d’hôtel ;
  - fichier trop court, mauvaise empreinte, fichier changé sur le site en cours de route ;
  - deux cartes demandées de suite, retrait et départ pendant l’arrivée, page rechargée, appli fermée puis rouverte ;
  - nouvelle version, place pleine, hors ligne avec et sans haute finesse.
- **Poids annoncé contre poids reçu** : égal à moins de 10 octets, mesuré sur la première carte.

**Vrai iPhone** : tous les points qui visaient mes fichiers sont posés ; `cles-iphone.js` donne 67 sur 72. Il reste, chez d’autres ateliers :
- `quad-missions.js` : carte-retenue-par-les-missions, rival-remis-en-place ;
- `quad-jeu.js` : bloc A ;
- `quad-ensemble.js` : point 25 ;
- `quad-physique.js` : point 26.

## Captures à regarder

Je les ai regardées ; chaque vue existe aussi seule dans le même dossier.
- `/home/user/atelier/finesse/menu/vues/planche-a.png`, `/home/user/atelier/finesse/menu/vues/planche-b.png`, `/home/user/atelier/finesse/menu/vues/planche-c.png` (412×780)
- `/home/user/atelier/finesse/menu/vues/planche-360a.png`, `/home/user/atelier/finesse/menu/vues/planche-360b.png` (360×640)
- `/home/user/atelier/finesse/menu/vues/planche-844a.png`, `/home/user/atelier/finesse/menu/vues/planche-844b.png` (844×390)

Deux réserves :
- pour la vue de la question, j’ai mis à zéro dans la page le poids du décor commun, qui n’y était pas téléchargé ;
- « Pas arrivée entière » a été reformulé après les captures. Il n’apparaît sur aucune.

## Pour l’atelier de l’image

- **Est-il là ?** `paquets.a('cartes/barnabe-photo-hd.bin')` répond pour maintenant : entier et vérifié. En « Essentielle », la réponse est non.
- **Le lire.** `paquets.blob(chemin)` ne copie rien ; lisez par `slice`. `paquets.tampon(chemin)` fait une copie en mémoire.
- **S’il arrive pendant une sortie.** `var arrete = paquets.guette(function (chemin) { … })` prévient une fois par fichier. Appelez `arrete()` en quittant.
- **S’il manque.** Ces fonctions ne le téléchargent jamais : erreur `.code === 'absent'`, gardez la base.
- **État à 18 h 12.** Seul `quad-modeles.js` demandait un `-hd.bin`, et personne n’appelait `guette`. `quad-decor.js` ne lisait encore ni la photo ni les matières fines.

## Contrat modifié

- Un manque de place pour la haute finesse ne met plus `plein()` à vrai : le reste continue de se garder.
- `hd` a trois valeurs dans `jeu()` : absent (se sert de ce qui est là), `true` (la prend avant de partir), `false` (la dit absente).
- La progression gagne `reglages.finesse`, `fin: {carte: 1 voulue, 2 arrêtée, 0 non}` et les marques `fin-oui`, `fin-non`, `fin-su` dans `vus`.

Mon serveur du port 8813 est arrêté. Aucune commande git n’a rien changé. Mes outils et journaux sont dans `/home/user/atelier/finesse/menu/`.

