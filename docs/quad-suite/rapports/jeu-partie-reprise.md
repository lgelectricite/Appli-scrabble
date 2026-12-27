# Crampons, deuxième passe sur la partie : compte rendu final

La partie est livrée dans le dépôt : `js/sim/quad-jeu.js`, 217 521 octets, identique à l'assemblage de mes sources. Les défauts des testeurs, tes quatre pièces et tes trois précisions sont traités. Je n'ai rien enregistré dans git.

Restent ouverts :
- la reprise d'une mission après une image perdue : elle attend le nouveau `quad-missions.js` ;
- un essai rouge dans la partie `versions` de `test_quad.js`, dû à la haute finesse arrivée dans la table à 17 h 35 ;
- la sortie à plusieurs en 3D, laissée à l'atelier suivant comme tu l'as dit.

**À savoir avant de lire les essais :** mon serveur donnait au navigateur le **futur** `quad-missions.js` (copie de l'atelier des missions), pas celui du dépôt, qui date de 7 h 25. Avec celui du dépôt, « image perdue en mission » échoue.

## Tes trois précisions de 17 h 28
1. **Citerne : fait.**
   - La roue de secours est ôtée, ombres comprises, et rendue aux autres Tarasques en sortant.
   - Le bac est au repère `plateau`.
   - Le bac de la mission (1,05 × 0,95 m) traversait les flancs. Celui que je dessine fait 0,64 × 0,60 × 0,39 m : il tient entre les nervures et sous les tubes.
   - Il contiendrait 150 l pour de vrai, alors que la mission en annonce 330. L'écart ne se voit pas ; c'est à l'atelier des missions d'en juger.
2. **`v.feux` : fait.** Posé à chaque pas (`v.freins > 0,04`) et noté au § 8.3 du cahier. Je l'ai vérifié sur ma machine, pas sur un second téléphone.
3. **Essai « versions » et seuil : faits.**
   - Le bloc « L'appli change de version » suit le nouvel ordre : recharger d'abord, télécharger au second toucher. Joué seul, il passe 5 sur 5.
   - `PEU` est à 8 Mo ; rien ne s'y opposait.

## Tes quatre pièces de 16 h 32
- **Sons et carte : posés.** On choisit un franchissement en touchant la carte. Les neuf losanges de chaque terrain sont aussi sur la carte du menu. La table est unique : `GG.byId.quad.FRANCHIS`.
- **Machines `role === 'ami'` : sautées** dans les contacts.
- **Notes de l'image : prises.** Une préparation abandonnée n'écrit plus d'erreur dans la console.
- **`js/games/quad.js` : 216 351 octets.** L'atelier de la haute finesse y écrit aussi.

## Autres changements
- **Avis des testeurs :**
  - conduite : tonneaux à petite vitesse, conseils automatiques, « Repartir » ;
  - image : caméras, bloc des chiffres, carton coupé ;
  - jeu : sorties libres et carte, « Dernier passage », victoire quittée pendant le ralenti, image perdue, « Chacun son tour ».
- **Bogue trouvé et corrigé :** le chronomètre et « 2 sur 9 » clignotaient (affichés 19 images sur 120).
- **Petit iPhone :** la machine sortait de sa propre carte ; corrigé.
- **Pièce commune de la version 66 :** `messages.js` est branché.

## RESTES.md
| Point | État |
|---|---|
| Attendre `D.preparer` | fait, 12 s au plus |
| Caméra au-dessus de l'eau | fait, 30 cm plus haut qu'au-dessus de la terre |
| Rivaux en modèle lointain | réglage gardé : `quad-modeles.js` donne de vraies roues aux deux plus grands ; vu à l'écran |
| `messages.js` | fait |
| Objets créés en roulant | très réduit : 177 Ko par image avant, 3 à 6 Ko en calcul seul, 40 Ko avec three.js ; pas zéro |
| Pilote debout | fait, le regard baisse |
| « À quatre roues », machine arrêtée en côte | conseils revus ; « Doser les gaz » non ajouté, par choix |
| « Pousser » dans la boue de Barnabé (2208 ; 400) | aucune machine n'en sort en poussant ; le jeu conseille le treuil, puis « Repartir » |
| Douceur du guidon, manette, fichiers `-hd.bin` | non essayés |

**Clés iPhone dans mes fichiers :**
- « bloc A : reprise d'une mission après une image coupée » : **non**, attend `M.emporter` et `M.retrouver` dans `quad-missions.js` ;
- `26 toucher-prepare` (mineur) : fait autrement, la clé reste affichée.

## Chiffres
Mesures avec dessin, qualité normale, écran 844 × 390 à l'échelle 2. Seule la citerne est mesurée **après** la livraison d'image de 17 h 22.

| Scène | Triangles | Appels | Textures (nombre) | Mémoire |
|---|---|---|---|---|
| Citerne, au carton | 255 169 | 45 | 97 | 144,5 Mo |
| Barnabé, sortie libre | 155 900 à 281 500 | 41 à 61 | 92 | 134,5 à 140,5 Mo |
| Buggy en panne, en remorquant | 301 500 | 72 | 97 | 141,8 Mo |
| Estérel, rival à 8 m | 303 512 | 49 | – | – |
| Estéron, sortie libre | 224 070 à 261 660 | 42 à 47 | – | – |

- **Temps de calcul, Estérel à 4 machines, sans dessin :**
  - médiane 5,4 ms, 9 images sur 10 sous 6,9 ms : la médiane tient les 6 ms, pas toutes les images ;
  - pire image 24,9 ms, la première ;
  - physique 0,3, mission 0,3, machines 0,4, nature 0,3, décor 0,4 ms ; commandes, caméra et sons 0,1 chacun.
- **Saccades (ta tâche 16), côté calcul seulement :** après « Repartir », médiane 4,6 et pire 8,1 ms ; après « Dernière porte », pire 11,5 ms. L'effet sur une vraie carte graphique n'est pas mesuré.
- **Trois parties de suite :** aucun tampon ni canevas ne reste ; mémoire du script 118, 119, 120 Mo.
- **Chargement sur cette machine saturée :** 338 à 457 s avec dessin, 88 à 144 s sans. Cela ne dit rien d'un iPhone.

## Essais
- **Navigateur, sur la version livrée :**

| Essai | Résultat |
|---|---|
| `test_quad.js` `partie` | 41, aucun raté |
| `menu` | 11, aucun raté |
| `reseau` | 43, aucun raté |
| `train` (vrai jeu sans Internet) | 5, aucun raté |
| `test_quad_partie.js` `citerne` (nouvelle) | 5, aucun raté |
| `test_quad_partie.js` `repartir` | 4, aucun raté |
| `test_quad_carte.js` | 16, aucun raté |
| `test_quad.js` `versions` | **1 raté, puis arrêt** |

- **`versions` :** l'affiche propose maintenant « Saint-Barnabé en haute finesse ? » avant « Garder aussi l'Estérel et l'Estéron ? ». C'est à l'atelier de la haute finesse d'accorder cet essai. La suite de cette partie (mise à jour du terrain, téléphone plein) n'a donc pas été rejouée.
- **Bons, mais pas rejoués après les trois dernières retouches :** `jeu` (du menu au bilan, pause), `sortie`, `tour`, `victoire`, `textes`, `chargement`, `test_quad_messages.js`. Dans `victoire`, un contrôle à moi était mal placé ; déplacé dans `repartir`, il y passe.
- **Node, rejoués à la fin :** `test_quad_jeu.js` 39 sans raté, `test_quad.js` et `test_syntaxe.js` bons.
- **Node, joués plus tôt :** physique 207 sur 207, sol 196 sur 196, missions **79 sur 80** (« ni bond ni coup de pouce », chez les missions).

## Captures à regarder
Dans `/home/user/atelier/jeu/captures/` :
- **Citerne :** `/home/user/atelier/jeu/captures/ci-arriere.png`, `/home/user/atelier/jeu/captures/ci-dessus.png`, `/home/user/atelier/jeu/captures/ci-cote.png`
- **Carte en jeu :** `/home/user/atelier/jeu/captures/ct-844-choisi.png`, `/home/user/atelier/jeu/captures/ct-667-ouverte.png`
- **Carte du menu :** `/home/user/atelier/jeu/captures/cm-barnabe.png`, `/home/user/atelier/jeu/captures/cm-667.png`
- **Conduite :** `/home/user/atelier/jeu/captures/p4-mare-dedans.png`, `/home/user/atelier/jeu/captures/p3-lapiaz-roues.png`, `/home/user/atelier/jeu/captures/p2-depannage-pris.png`, `/home/user/atelier/jeu/captures/p2-pilote-844.png`, `/home/user/atelier/jeu/captures/p2-route-667.png`
- **Pause :** `/home/user/atelier/jeu/captures/p3-pause-667.png`

## À signaler aux autres
- **Missions :**
  - livrer `quad-missions.js` ;
  - ne reprendre que le bloc `MISSIONS` de leur `quad.js` : le fichier entier effacerait `FRANCHIS` et les cartes serrées ;
  - avec la nouvelle physique, `rivaux` perd « Ne toucher personne », `depannage` perd « Sans à-coup sur le câble », la leçon des ponts croisés passe en 4RM différentiel ouvert, et les temps d'or sont à remesurer.
- **Image :** pas de gerbe ni de boue sur la machine à l'entrée de la mare, à 28 km/h (écrit dans `/home/user/atelier/jeu/pour-l-image.md`).
- **Carte :** le cadrage de `quad-carte.js` ignore `vue.marges` ; je le compense chez moi.
- **Clés encore ouvertes ailleurs :** `quad-decor.js`, `quad-images.js`, `quad-ensemble.js`.
- **GitHub :** `test_quad_jeu.js` est dans `tests.yml`, pas dans `pages.yml`. Il est à rejouer après chaque changement de relief ou de sol.
- **Place à récupérer, pas à moi :** `/home/user/atelier/jeu/joueur` (957 Mo) et `/home/user/atelier/jeu/qualite` (224 Mo).

## Limites franches
- Aucun essai sur un vrai iPhone : ni fluidité, ni inclinaison, ni son.
- L'option `ensemble` de `lancer` n'est pas faite.
- Mes programmes (serveur 8801 et mes deux bancs) sont arrêtés. Le banc 28285 n'est pas à moi, je l'ai laissé.
- La mémoire de l'utilisateur est vide ; rien dans ce rapport n'en vient.
