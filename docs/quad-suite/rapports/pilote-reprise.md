# Pilote, deuxième passe : livré dans le dépôt

Les 19 défauts de la critique sont traités, plus sept que j’ai trouvés moi-même. À mon œil, à 640 px et de 2 à 8 m, il passe pour une photo. À moins de 1,5 m, on voit encore un modèle de jeu. Aucune nouvelle critique indépendante n’a été faite.

## À faire par d’autres (je n’y ai pas touché)

1. **Relancer `python3 outils/quad/table.py` : sans cela, le pilote ne se chargera pas.** `data/quad/quad.json` date de 01:52 et 11 tailles y sont fausses, dont les 3 du pilote. Or le chargeur refuse tout fichier qui n’a pas la taille annoncée. `tests/test_quad.js` et `tests/test_quad_relief.js` échouent chacun sur ce point.
2. **Caméra du pilote.** Dans `js/sim/quad-jeu.js` et `/home/user/atelier/jeu/src/05-cameras.js` (l. 21), remplacer pour les quads `K.oeil` `[0.10, 0.27, 0.43, 80, 0.33]` par `[0.02, 0.05, 0.56, 80, 0.10]`. Le réglage actuel montre les manches orange et le blouson en bas de l’image.
3. **Point de contact du casque.** `js/sim/quad-physique.js` l. 1017 le place à 5–43 cm du casque affiché, selon la posture. Valeurs mesurées sur le Sanglier : `x += 0.24*S.lc`, `y += 0.13*S.ld`, `z -= 0.16*S.ld`, puis `z -= 0.30*S.la` vers l’avant ou `0.17*S.la` vers l’arrière.
4. **Hors ligne.** `tests/test_quad.js` signale aussi que `sw.js` n’annonce pas `quad-missions.js`, `quad-modeles.js` et `quad-ponts.js`.
5. **Haute finesse, facultative.** `/home/user/atelier/pilote/pilote-hd.bin` (3 896 416 octets) s’affiche bien dans le vrai code. Il reste à le copier en `data/quad/vehicules/pilote-hd.bin`.

## Fichiers

| Fichier | Octets | Première passe | Limite |
|---|---|---|---|
| `outils/quad/pilote.py` | 269 027 | – | – |
| `data/quad/vehicules/pilote.bin` | 163 057 | 166 649 | 220 Ko |
| `data/quad/vehicules/pilote-couleur.webp` (1 024²) | 109 728 | 114 216 | 120 Ko |
| `data/quad/vehicules/pilote-relief.webp` (2 048², grise) | 167 274 | 168 488 | 170 Ko |

- J’ai mis à jour `docs/JEU-QUAD.md` : § 3.3 (poids) et fin du § 6.5.
- Ma ligne de `data/quad/CREDITS.md` est en place.
- La première passe est gardée dans `/home/user/atelier/pilote/avant/`.

## Ce qui a changé

- **Défauts de la critique :**
  - corps et posture : bras et coudes, posture debout, hanches, fond de pantalon ;
  - tenue : casque, sac et sangles, veste et manches, bottes ;
  - pouce droit sur la gâchette ;
  - matières, relief fin et modèle de loin.
- **Trouvés en plus :**
  - le dessous de la visière perçait le dessus ;
  - il y avait une fente en haut de la mentonnière ;
  - le cadre du masque mordait dans l’écran ;
  - la veste coupait les sangles de taille ;
  - la poignée du sac manquait ;
  - les bouts de bretelles étaient pointus ;
  - des triangles confondus auraient scintillé sur la visière de loin.

## Mesures

- **Maillage :** 8 997 triangles et 10 002 sommets ; de loin, 1 185 et 1 521.
- **Cotes :** stature 1,777 m ; coque du casque 257 × 371 × 296 mm ; largeur aux coudes, assis, 0,872 m (0,99 m avant).
- **Sur le Sanglier livré, huit postures :**
  - mains et pieds à 0,0 mm de leurs appuis ;
  - coudes de 63 à 154°, genoux de 76 à 144° ;
  - bassin déplacé de 80 mm au plus ;
  - 0,5 % au plus des points du pilote enfoncés de plus de 15 mm dans la machine.
- **Balayage de 1 125 postures**, fait avant les dernières retouches du casque et des sangles (os et prises inchangés depuis) : mains et pieds à 0,00 mm, coudes de 48 à 154°, genoux de 67 à 154°. Le pouce est à 0,4 mm du levier des gaz.
- **JavaScript contre Python :** 260 poses, écart maximal 5,1e-6.
- **Reproductibilité :** le maillage de jeu, recalculé à partir des pièces fines, est identique au micromètre.

## Images à regarder (toutes sur le paquet livré)

- `/home/user/atelier/pilote/passe2/rendus/fin/avant-apres.jpg` : première passe en haut, maintenant en bas
- `/home/user/atelier/pilote/passe2/rendus/fin/pilote-huit-angles.png` : huit angles, Cycles et HDRI
- `/home/user/atelier/pilote/passe2/rendus/fin/pilote-gros-plans.png` : poursuite à 4 m, dos, buste, roue avant, main, botte, vue du pilote
- `/home/user/atelier/pilote/passe2/rendus/fin/jeu-dehors.jpg` : vrai code d’affichage, huit scènes
- `/home/user/atelier/pilote/passe2/rendus/fin/jeu-vue-du-pilote.jpg` : caméra actuelle et caméra conseillée
- `/home/user/atelier/pilote/passe2/nav/f3.png` : seize poses, dont volant, bras levé et couché
- `/home/user/atelier/pilote/rendus/essai-sanglier.jpg` : les huit postures mesurées
- `/home/user/atelier/pilote/passe2/nav/h5.png` : base à gauche, haute finesse à droite

## Interface réelle

- **Format :** celui du § 6.5, sans écart : 20 os, quatre poids par sommet, lots `corps`, `casque` et `sac`, de près et de loin.
- **Matériau :** un seul, opaque, à deux faces. `met` ne sert qu’à quelques pièces, `lum` vaut toujours 0.
- **Prises (m), côté gauche en miroir :**
  - `mainD` (0,357 ; 0,243 ; −0,413), axe (0,988 ; 0 ; 0,156)
  - `piedD` (0,36 ; −0,487 ; −0,167)
  - `oeil` (0 ; 0,783 ; −0,289)
  - `casque` (0 ; 0,804 ; −0,179)
- **Ajouts notés au cahier :** `meta.gris` = 0,611 ; `posture()` donne aussi `coudes` ; le pouce droit est posé derrière la gâchette.

## Conseils au code d’affichage

- Dessiner sur deux faces. Ombres : `bias` −0,0003, `normalBias` 0,02.
- Teinte = couleur voulue / `meta.gris`.
- Vue du pilote : cacher le lot `casque` et redresser le buste de 20°.
- Dans un baquet : cacher le lot `sac`. Pose du passager : `/home/user/atelier/pilote/passager.py`.
- Couché : poser les membres, puis basculer le groupe entier.
- Pour saluer, lever le bras **gauche** : la main droite libre reste fermée en anneau.

## Ce qui manque ou déçoit

- Les plis restent doux à 640 px et les contours un peu anguleux à moins de 1,5 m.
- Le Grillon, la Sauterelle et la Tarasque n’existent pas encore. Je n’ai essayé que des gabarits aux cotes du § 5.2 et un faux buggy à volant.
- À l’extrême (Sauterelle, arrière, gauche, braqué 35°), le bassin se déplace de 244 mm pour que les mains tiennent.
- Le dessous du corps est simplifié : cela ne se voit que d’en dessous, et la machine le cache.
- Les images Cycles sont à 18 échantillons par pixel.

## Mode d’emploi pour les véhicules suivants

1. Garder les cotes du § 5.2 ; le coude s’ouvre à 154° au plus.
2. Repères obligatoires : `assise`, `mainG`, `mainD`, `piedG`, `piedD`.
3. Pièce `guidon` (ou `volant`) avec son `pivot` et son `axe`.
4. Poignées : cylindres de 32 mm de diamètre.
5. `mainG` et `mainD` au centre de la poignée, axe vers l’extérieur et 9° vers l’arrière.
6. Laisser la place du poing entre levier, commodo et pare-mains.
7. Bout de la gâchette à (−0,061 ; −0,023 ; +0,039) m du centre de la poignée droite, libre côté pouce.
8. `piedG` et `piedD` sous la semelle, au contact du repose-pieds.
9. Repose-pieds dégagé pour une botte de 322 mm de long.
10. `assise` sous le bassin, la selle affleurant à cette cote.
11. Volant : pouces vers le haut, bassin incliné de −24°, pieds de 32°, lot `sac` caché.
12. Teinte de la machine = couleur / 0,61.
13. Essayer : `/home/user/atelier/venv/bin/python /home/user/atelier/pilote/essayer.py <id>`.
14. Il passe huit postures : assis, debout, gauche, droite, avant, arrière, braqué des deux côtés.
15. Exiger 0,0 mm aux appuis, des coudes à 154° au plus et 1 % au plus de points enfoncés.
16. Ajouter `photo=1` pour des images Cycles.
17. Dessiner à la main les pièces minces (sangles, visière, tôles) au lieu de les réduire.
18. Tirer le dessous d’une coque de son dessus (`doubler`) ; relever une sangle au-dessus du tissu réduit (`relever`).
19. Contrôler par rayons, avec `t_perce.py` (faces à l’envers) et `t_pieces.py` (pièce vue, modèle fin contre jeu), dans `/home/user/atelier/pilote/passe2/`.
20. Fixer l’ordre des pièces dans l’atlas (`ORDRE`) pour retrouver le même paquet.

Pour tout refaire depuis le dépôt (environ 35 min sur deux fils ; étape `hd` facultative) : `ATELIER=/home/user/atelier /home/user/atelier/venv/bin/python outils/quad/pilote.py tout`.