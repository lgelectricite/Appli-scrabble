**Livré et contrôlé : les plantes et l’affichage de la nature sont dans le dépôt.** `test_syntaxe.js` et `test_quad.js` passent, et `quad.json` annonce déjà mes poids. Si un fichier de `data/quad` change encore, relancer `python3 outils/quad/table.py`. Rien n’a été mesuré sur un vrai iPhone : tout vient de Chromium en rendu logiciel, sur une machine chargée.

## Fichiers (dans /home/user/appli-scrabble)
- `js/sim/quad-nature.js` : 187 166 octets.
- `js/sim/quad-fenetre.js` : 6 431 octets, inchangé dans cette passe.
- `outils/quad/plantes.py`.
- `data/quad/nature/` : `plantes.bin` 386 281, `plantes.webp` 314 012, `plantes-relief.webp` 98 412, soit 798 705 octets pour 0,8 Mo permis.
- `docs/JEU-QUAD.md`, § 6.4 mis à jour. Mes lignes de `data/quad/CREDITS.md` sont en place.

## Mesures par qualité (ombres exclues ; budget 28 appels, 95 000 triangles, 14 Mo)

| Qualité | Carte essayée | Appels | Triangles | Textures |
|---|---|---|---|---|
| éco | Barnabé | 4 à 9 | 9 000 à 41 400 | 12,2 Mo |
| normale | Estérel | 8 à 9 | 45 600 à 92 300 | 13,2 Mo |
| haute | Estéron | 8 | 71 300 à 92 600 | 13,6 Mo |

- `omis` et `perdues` sont à 0 partout. Aucune erreur de console ni de nuanceur. Seize textures au plus par matière.
- **Risque :** si le téléphone refuse la compression ETC2, les textures passent à 28,1 Mo, au-dessus du budget.
- `n.maj` : médiane 0,2 ms ; 95 % des images sous 0,8 à 4,7 ms selon les essais. `W.maj` : 95 % sous 0,1 ms.
- `detruire()`, deux fois de suite : géométries, textures et programmes reviennent à leur compte de départ.

## Ce qui a changé
- 13 essences, 44 variantes. Pins et genêts refaits, espèces choisies par massif (table `PAYS`), touffes d’herbe refaites.
- Le passage d’un niveau à l’autre se fond en 0,3 s, sans points. Le feuillage s’ouvre près de l’œil et entre l’œil et le véhicule.
- La clarté est corrigée plante par plante (table `CLARTES`). L’écart au niveau moyen passe de 0,144 à 0,039 pour la maille lointaine, de 0,111 à 0,031 pour le portrait de côté et de 0,15 à 0,10 pour celui d’en haut. La table a été affinée ensuite, sans nouvelle mesure.
- L’ombre des six machines tombe maintenant sur l’herbe, les plantes et les roches. Essayé avec quatre boîtes, pas avec de vrais adversaires.
- **Interface commune à surveiller :** à 06:15, le décor a changé `uCorps` et `uCorpsD` en tableaux de six, ce qui cassait ma version éco. C’est corrigé et vérifié dans les trois qualités avec le décor de 06:23. Le sens de `w` est noté au § 6.4.
- `quad-nature-rebond.patch` (atelier des roches) est déjà intégré : ne pas l’appliquer une seconde fois.

## Interfaces réelles
- `GG.sim.quadFenetre.creer({THREE, renderer, sol})` rend `W` :
  - `tH`, `tN`, `tT`, `uniformes {uFenH, uFenN, uFenT, uFenO, uFenC}`, `plafond`, `envoyes`, `attente`, `ms`, `octets` ;
  - `maj(ms)` rend le nombre de blocs envoyés (1 ms au plus ; 50 ou plus : tout d’un coup) ; `detruire()`.
- `GG.sim.quadNature.creer({THREE, renderer, scene, monde, sol, paquets, habiller, qualite, fenetre, x, z, progres})` rend `Promise<n>` :
  - `n.maj(dt, camera, sujet)`, `n.pousser(x, z, r, force)`, `n.preparer(x, z)` (promesse), `n.ombres(x, z, demi)`, `n.groupe`, `n.detruire()` ;
  - `n.stats()` rend `{appels, triangles, detail, plantes, imposteurs, hauts, omis, caches, roches, herbe, ombres, attente, pagesLibres, perdues, echelle, ms, mo, detailMo, portrait}`.
- `quadNature.NIVEAUX` et `quadNature.formes(tampon)`.

## Ce qui déçoit encore
- Feuilles et troncs flous à moins de 1 à 2 m.
- En éco, les aiguilles des pins font encore un peu « feuilles ».
- Le grand chêne vert a un sommet plat vers 20 m.
- Le dessous pâle des feuilles de chêne vert scintille dans l’ombre épaisse.
- Au chêne-liège, une branche rejoint le tronc trop net sous 2 m.
- Les bois à 17 h restent sombres, mais lisibles.

## Écarts à la consigne
- Environ 0,6 Ko alloué par image dans Chromium (nombres mis en boîte par le moteur, aucun objet créé).
- Aucun `plantes-hd.bin` n’est nécessaire, et `roches-hd.bin` n’est lu nulle part : la ligne 131 du § 3.4 peut tomber.

## Conseils à l’atelier du sol (`quad-sol.js` de 05:44, remesuré à 06:34)
- **Barnabé est trop nu :** 26 % de couvert contre 49 % sur la photo. Le manque est sur l’« herbe » : 3 à 22 % dans le jeu, 15 à 84 % sur la photo. Estéron : 60 % contre 70 %. Estérel : 74 % contre 69 %.
- **L. 2339 et 2361 :** monter la densité sur l’herbe à Barnabé et la multiplier par un bruit de 4 à 10 m (1,8 dans les taches, 0,15 entre). Ajouter 3 à 5 petits autour d’une plante sur cinq, et doubler entre 0,5 et 1,5 m des pistes.
- **L. 2336, à découvert :** Estéron `[11,11,9,12,10]`, Barnabé `[11,11,9,12,11,9]`.
- **L. 2336, `RIVE` :** environ 55 % d’essence 7 (jeunes peupliers et saules bas, désormais modelés) et 25 % d’herbes hautes, en traînées dans le sens du courant.
- **L. 2337 :** porter la taille des roseaux de 2,6 à environ 3,5 m.

## Conseils au décor
- Ses arbres lointains, au-delà de 560 à 670 m, font des boules vertes trop vives : les désaturer ou reprendre mes portraits.
- Sous les bois, à essayer dans `regard()` (l. 1867) : exposant 0,26 vers 0,38 et plafond 1,8 vers 2,4. Je ne l’ai pas testé.

## Conseils au jeu
- `n.pousser` et `n.preparer` sont déjà bien branchés. Les adversaires proches pourraient aussi coucher l’herbe.
- Poser les obstacles avant `quadDecor.creer`, sinon leur bois n’a pas de photo. Pour ceux posés plus tard, appeler `D.ombresFixes()`.
- Une carte de plus demande sa table `PAYS`.

## Images à regarder
Version livrée :
- Estérel : /home/user/atelier/nature/affichage/captures/i-n1.jpg (17 h), /home/user/atelier/nature/affichage/captures/i-n3.jpg, /home/user/atelier/nature/affichage/captures/i-n4.jpg (obstacles)
- Estéron : /home/user/atelier/nature/affichage/captures/g-h1.jpg (contre-jour), /home/user/atelier/nature/affichage/captures/g-h3.jpg (oliviers ; boîtes rouges d’essai)
- Barnabé en éco : /home/user/atelier/nature/affichage/captures/h-e1.jpg, /home/user/atelier/nature/affichage/captures/h-e5.jpg (ombres des machines)

Mêmes plantes, juste avant l’ajout de ces ombres :
- Rive : /home/user/atelier/nature/affichage/captures/s2-roseau.jpg, /home/user/atelier/nature/affichage/captures/s3-rive.jpg
- D’en haut : /home/user/atelier/nature/affichage/captures/s4-haut.jpg
- En roulant : /home/user/atelier/nature/affichage/captures/s1-suite.jpg
- Défauts : /home/user/atelier/nature/affichage/captures/s5-suite.jpg (chêne plat), /home/user/atelier/nature/affichage/captures/s4-boucle.jpg (feuilles pâles)

`test_quad_sol.js` et `test_quad_physique.js` ont été coupés à 100 s sans finir ; ils ne lisent aucun de mes fichiers. Mes serveurs et bancs d’essai sont arrêtés. Aucune commande git, aucune note de mémoire utilisée.