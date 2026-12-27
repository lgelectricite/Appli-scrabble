**Sauterelle 450 : livrée (13e version), `quad.json` refait.** Aucune commande git, aucune donnée extérieure. Trois essais de `tests/test_quad.js` échouent en ce moment ; un seul touche aux véhicules, voir « À signaler ».

## Fichiers livrés
| Fichier | Mesure | Budget |
|---|---|---|
| `/home/user/appli-scrabble/outils/quad/sauterelle.py` | 627 lignes, sans chemin personnel ni marque | – |
| `/home/user/appli-scrabble/data/quad/vehicules/sauterelle.bin` | 178,7 Ko ; 22 000 triangles ; loin 2 556 | 290 Ko ; 22 000 ; 2 600 |
| `…/sauterelle-couleur.webp` | 139,8 Ko (1 024², sans alpha) | 150 Ko |
| `…/sauterelle-relief.webp` | 224,9 Ko (2 048², sans alpha) | 230 Ko |
| `…/sauterelle-hd.bin` | 3,90 Mo | 4,5 Mo |

J'ai aussi modifié deux fichiers communs :
- `outils/quad/atelier.py` : un paramètre facultatif `talon=True` à `pneu`. Le Sanglier se refait octet pour octet, contrôle fait.
- `data/quad/CREDITS.md` : une ligne, œuvre propre.

## Mesures
- **Cotes :** 1,848 × 1,239 × 1,098 m, pour 1,85 × 1,24 × 1,10 au cahier. Essieux, voies, rayons, assise, poignées et repose-pieds viennent de la fiche § 5.2.
- **Forme :** 23 408 triangles, dont 1 446 jamais vus ôtés et 38 remis contre les trous. Aucune face retournée.
- **Onze poses** (pendue, comprimée, croisée, braquée à fond des deux côtés) : aucun heurt des pneus. Seul croisement gênant : le guidon effleure la mise à l'air du bouchon (tuyau de 4 mm), braqué à fond à droite.
- **Pilote, huit postures :** mains et pieds à 0,0 mm, coudes de 66 à 154°, genoux de 73 à 136°, 0,5 % au plus de points enfoncés.
- **Temps, machine très chargée :** voile 24 min, atlas 9 min, cuisson 2 048² 75 min, peinture, paquet et haute finesse 14 min.

## Images (fichiers livrés)
**Vrai moteur du jeu, cartes de base**, dans `/home/user/atelier/vehicules/sauterelle/jeu/` :
- `planche-jeu.jpg` : huit angles et le dessus
- `d1.jpg` : avec pilote, poursuite, vue du pilote
- `d2.jpg`, `d3.jpg`, `d4.jpg` : gros plans (mécanique, joint de selle, radiateur, roue avant, guidon, silencieux)
- `d6.jpg` : bosses croisées et virage
- `d7.jpg` : phares, frein, modèle de loin
- `c6.jpg` : direction braquée ; même forme, mais cartes d'un brouillon à 512

**HDRI de Poly Haven, haute finesse**, dans `/home/user/atelier/vehicules/sauterelle/` :
- `huit-av34D.png` (640 px) et `fin-ar34G.png` (960 px)
- `fin-calandre.png`, `fin-roueAv.png`, `fin-flanc.png`
- `monte-fin.jpg` : à fond de course guidon braqué, puis roues pendantes pilote debout

Mon avis : les trois quarts passent pour des photos à 640 px. La silhouette n'a rien du Sanglier ni du Grillon.

## Interface réelle
- **27 pièces :** `caisse`, `guidon`, 4 `roue_*`, 4 `moyeu_*`, `triBas_av*`, `triHaut_av*`, `amortoHaut_av*`, `amortoBas_av*`, `ressort_av*`, `biellette_av*` (×2 chacune), `brasAr`, `chaine`, `amortoHaut_ar`, `amortoBas_ar`, `ressort_ar`.
- **Pont rigide :** `brasAr` suit `moyeu_arD` et porte l'axe, le disque et la couronne.
- **Repères :** `mainG/D`, `piedG/D`, `assise`, `oeil`, `phareG/D`, `feuG/D`, `echappement` (0,235 ; 0,708 ; 0,903), `porteBagagesAr` (0 ; 0,846 ; 0,590). Ni treuil ni attelage.

## À signaler
1. **Budget de base dépassé :** `tests/test_quad.js` trouve 9,53 Mo pour 9 Mo permis (sol fin et haute finesse exclus). La Sauterelle y compte pour 543 Ko sur les 670 qui lui sont permis, 8 Ko de moins que sa version précédente. L'arbitrage porte donc sur l'ensemble.
2. **Deux autres échecs du même essai, sans rapport avec les véhicules :** l'arrivée (le podium) et `quad-ciel.js`, présent mais pas chargé par `SCRIPTS.quad`.
3. **`docs/JEU-QUAD.md` § 6.5 :** la pièce `chaine` (genre « tendue ») n'est pas dans la liste des noms. Le moteur l'affiche bien ; il reste à l'y ajouter.
4. **`porteBagagesAr`** l'emporte sur `PLATEAUX` de `quad-jeu.js`.

## Limites franches
- Le budget est atteint au triangle près : tout ajout demande d'enlever ailleurs. Toucher à la forme oblige à refaire voile, atlas et cuisson (environ 2 h) ; un détail peint, 10 à 15 min.
- La chaîne se tend, mais ses maillons ne défilent pas.
- Le bras arrière s'étire de 7 % au plus roue pendante, les biellettes de 8 % environ à fond de braquage.
- La teinte choisie multiplie toute la livrée, boue comprise : seuls des décors sombres sont possibles.
- De tout près (moins d'un mètre), on lit les pans des tubes et des ressorts.
- Sur les fichiers livrés, je n'ai refait en HDRI que deux angles, trois gros plans et deux poses. Les huit angles, la poursuite et la vue du pilote sont vérifiés dans le moteur, avec les cartes de base.
- Le saut et la compression ont été regardés dans le moteur surtout sur le brouillon précédent.
- La haute finesse n'a été vue qu'en rendu hors du jeu, et rien n'a été essayé sur un vrai iPhone.

Mes programmes sont arrêtés (serveur, navigateurs, rendus). Rien de nouveau à mémoriser sur l'utilisateur ; sa mémoire n'a pas servi.