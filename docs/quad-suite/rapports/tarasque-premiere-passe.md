BUGGY « TARASQUE 1000 » : livré, relu en entier, plus rien en cours

À la reprise, les fichiers de 16 h 27 étaient complets et aucune cuisson n’était restée à mi-chemin. J’ai ensuite trouvé un vrai défaut et tout relivré à 16 h 56 : le moyeu du volant portait deux chevrons empilés, qui évoquaient l’emblème d’un constructeur. Il porte maintenant deux gorges rondes. J’ai aussi fermé les derniers jours : raccord du passage de roue avant, fenêtre entre moteur et benne vue de profil, fente entre hayon et feux.

## Fichiers et poids (/home/user/appli-scrabble/data/quad/vehicules/)
| Fichier | Octets | Budget |
|---|---|---|
| tarasque.bin | 246 455 | 380 Ko |
| tarasque-couleur.webp (1 024²) | 147 154 | 190 Ko |
| tarasque-relief.webp (2 048²) | 273 556 | 280 Ko |
| tarasque-hd.bin | 3 896 416 | 4,5 Mo |

- `data/quad/quad.json` est refait et à jour. `tarasque-hd.bin` est à ajouter à git avec le reste.
- **Source :** `outils/quad/tarasque.py`.
- **Fichiers communs touchés :** une ligne dans `data/quad/CREDITS.md`, deux lignes au § 6.5 de `docs/JEU-QUAD.md` (pièces et repères propres à la Tarasque).
- `atelier.py` et `images.py` : non modifiés.

## Mesures
- **Triangles :** 30 000, dont 101 de remplissage, et 35 266 sommets ; de loin 2 960 (4 017 sommets).
- **Cotes :** 3,103 × 1,663 × 1,829 m (fiche : 3,10 × 1,66 × 1,83).
- **Forme finale :** aucun heurt entre pneus et caisse dans aucune position, aucune pièce isolée sur 784 morceaux, aucune face retournée. Il ne reste aucun jour entre deux panneaux sous les huit angles.
- **Occupants** (mesurés avant les dernières fermetures, qui ne touchent pas l’habitacle) : le pilote s’enfonce de 9 mm, le passager de 10 mm, avec 0,5 % de points enfoncés au plus.
- **Vrai module d’affichage du jeu**, fichiers finaux : prêt en 12,2 s sur la machine chargée. Un seul avis, sans conséquence : KHR_parallel_shader_compile.
- **Temps, machine chargée à 30-60 :**
  - faces vues : 1 102 s, plus 405 s de trous
  - atlas : 637 s
  - cuisson 2 048² : 4 526 s
  - peinture : 731 s
  - haute finesse : 257 s

## Images (/home/user/atelier/vehicules/tarasque/)
- `planche-huit.jpg` : huit angles, photos en haute finesse. Profils et trois-quarts arrière sont de l’état final. Les quatre autres datent d’avant les fermetures.
- `planche-joueur.jpg` : poursuite, roue avant, pilote, calandre, flanc, roue arrière. Pilote, flanc et roue arrière sont de l’état final.
- `planche-courses.jpg` : fond de course haut et bas, braquée des deux côtés, ponts croisés. C’est un aperçu rapide, pas une photo ; forme finale, peinture d’avant la retouche du volant.
- `planche-loin.jpg` : modèle de loin (rendu de 15 h).
- `vues/r3.jpg` : vrai module, état final. `vues/r1.jpg` (occupants assis) et `vues/r2.jpg` (ponts croisés) datent d’avant les dernières fermetures.
- `vues/n10.jpg` : volant, écrans et sélecteur 2RM / 4RM / BLOC, état final.

## Interface réelle
- **Pièces :** 45 pièces à os, noms du § 6.5. S’y ajoutent `volant`, `rampe` (optique de toit) et `secours` (roue de secours et sangles, qu’on peut ôter).
- **Repères :** mainG, mainD, piedG, piedD, assise, oeil ; passager : `assiseP`, `mainDP`, `piedGP`, `piedDP`, et la main gauche de la même façon.
- **Charge :** `porteBagagesAr` (0 ; 1,165 ; 1,045), au-dessus de la roue de secours ; `plateau` (0 ; 0,905 ; 1,130), au fond de la benne.
- **Meta :** `ecran`, `cinematique {av, ar}`, `demultiplication` 4,1.
- **Teinte :** « Vert sauge » #7f9468.

## À faire côté jeu
- **Mission `citerne` :** `quad-jeu.js` (`creerCharge`) pose le bac d’eau sur la roue de secours, et les tubes arrière de la cage le traversent. Il faut ôter la pièce `secours` et poser le bac au repère `plateau`.

## Limites franches
- Rien n’est essayé sur un vrai iPhone.
- Le budget de triangles est entièrement consommé : tout ajout demandera d’en ôter ailleurs.
- Il reste de minuscules trous, surtout dans le moteur, le treuil, les fusées, l’échappement et les durites. Le remplissage en bouche environ deux tiers.
- Le calcul des faces vues n’a pas été refait en entier sur la forme finale. Les faces ajoutées reprennent la peinture de faces voisines, sans ombre cuite propre.
- Le harnais est posé sur le siège, pas bouclé sur le pilote.
- En finesse de base, les textes des petits basculeurs ne se lisent pas ; en haute finesse, si.
- De très près, la jante du volant et les spires des ressorts laissent voir leurs facettes.

## Pour les prochains modeleurs
Outils dans `/home/user/atelier/vehicules/tarasque/essai/outils/quad/` :
- `dos.py` : nappes posées à l’envers, que le contrôle ordinaire ne voit pas.
- `details.py` : détails peints hors surface, ignorés en silence.
- `fentes.py` et `jours.py` : jours entre panneaux, et d’un flanc à l’autre.
- `inserer.py` : ajoute des faces sur un patron déjà peint, sans recuire.

Mes réserves en double sont effacées (dossier passé de 148 à moins de 77 Mo). Mon serveur et mon navigateur d’essai sont fermés.
