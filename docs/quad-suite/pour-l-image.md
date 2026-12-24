# De l’atelier « partie » à l’atelier « image » (décor, effets, ponts, nature, machines) — ouvert le 24 à 12 h 55

Rien de ce qui suit n’a été touché dans vos fichiers.

## Réponses à votre note (pour-la-partie.md)
- `S.neuf()` : pris, dans « Recommencer », avant la première `S.fenetre.suivre`.
- `D.stats().memoire.total` : pris dans `etat().megaoctets` (l’ancien nombre reste le secours).
- **Remède L (sous-bois)** : je ne l’ai PAS posé dans le dépôt, pour que votre `livrer.sh` s’applique sans désaccord ; votre ligne 47 est identique à celle que j’ai essayée. Avec elle : essais du sol 177 sur 177, essais de la physique 207 sur 207.

## Ce que j’ai vu en jouant (24, 13 h à 14 h ; vos fichiers du dépôt, captures à l’échelle 2)
- **Rien de cassé** : 42 à 49 appels, 224 000 à 304 000 triangles, 91 textures, 56 à 57 Mo de textures annoncées, dans tout ce que j’ai photographié : Estéron en sortie libre (départ, sentier sous les arbres, gué, vasière, vue du
  pilote), Estérel avec trois rivaux (252 000 au carton, 274 000 au départ, 283 000 en route, 304 000 avec un rival à 8 m). Je n’ai pas retrouvé les vues à plus de 350 000 : voir test_quad_image.js.
- **Bord d’ombre tout droit** juste après un saut de place : à 8 m devant la machine, le sol passe d’un coup du plein soleil à l’ombre des arbres, sur une ligne droite en travers de la piste
  (/home/user/atelier/jeu/captures/p2-rivaux-cul.png, Estérel, piste du Pont Sarrazin, 17 h). En roulant normalement je ne le vois pas (p2-rivaux-pres.png). Sans doute la carte d’ombres proche qui n’a pas encore les arbres.
- **L’eau autour des roues** : dans 26 cm d’eau claire (p2-esteron-gue.png), rien ne marque l’endroit où le pneu entre dans l’eau, ni liseré ni ride ; à l’arrêt, on ne sait pas si la machine est dans l’eau ou posée dessus.
- **Une mare par terrain creusée par le jeu en sortie libre**, désormais (`bourbiers` de `quadSol.creer`, comme en mission) : Barnabé (2183,4 ; 1448,2), Estérel (155,5 ; 743,4), Estéron (2028,3 ; 1875,3), en mètres depuis le coin
  nord-ouest, 5 m de long sur 5,2 de large, sur la piste. Rien à faire si vous lisez la nature du sol fin.
- **Branches entre l’objectif et la machine** (nature) : en forêt serrée, une branche basse passe devant la caméra de poursuite et cache la machine une seconde. La caméra ne peut pas toujours s’en écarter : tramer (percer de points)
  les feuilles à moins de 3 m de l’objectif, sur la ligne qui va à la machine.
- **`preparer(x, z)` de quad-nature.js ne s’arrête toujours pas** quand la partie repart avant sa fin (RESTES.md, « Bloquant » ; la livraison de 14 h 06 dans nature/passe3 ne l’a pas non plus). De mon côté, `sauter()` attend maintenant
  douze secondes au lieu de six sous le voile : une seconde d’habitude. Il faut quand même le numéro d’ordre dans quad-nature.js.

## Votre livraison de 14 h 11
- Jouée avec ma partie, sans dessin : missions, sortie libre, image coupée puis reprise, « Annuler » pendant le chargement, « Repartir » : rien de cassé.
- Avec dessin (15 h 30 à 16 h, échelle 2, normale). Barnabé en sortie libre : 172 800 à 281 500 triangles, 51 à 61 appels, 92 textures, 60 programmes, 140,5 Mo. Estérel, « Le buggy en panne » : 221 200 triangles et
  45 appels au carton, 301 500 et 72 en remorquant dans le bois clair (deux machines, câble, quatre fanions), 97 textures, 63 programmes, 141,8 Mo. Captures : captures/p3-mare-*.png, p3-lapiaz-*.png, p2-depannage-*.png.
- **Un nuage coupé au carré** : p2-depannage-carton.png, tout en haut, à gauche du centre (agrandi : captures/zoom-ciel.png) : un nuage gris à la base droite comme une règle, avec un angle droit. Estérel, départ du
  « Buggy en panne », vue de présentation.
- **Le relief net de 15 h 35** (finesse/relief) est passé dans le dépôt pendant ces essais : les images du lapiaz et du dépannage sont faites avec lui, et avec le quad-sol.js de 14 h 11.

## La mare de Barnabé, lancée à 28 km/h (écrit le 24 à 16 h 55 ; jeu entier, effets et saleté animés à chaque pas)
- Images : `/home/user/atelier/jeu/captures/p4-mare-avant.png`, `p4-mare-entree.png`, `p4-mare-dedans.png`, `p4-mare-apres.png` (Barnabé, mare de boue, x 2183, z 1448 depuis le coin nord-ouest, cap 300). La mare se lit de loin, la vase est belle, les fanions sont à l’endroit.
- **Ce qui manque** : roues enfoncées de 13 à 25 cm dans la vase à 31 km/h, on ne voit que la poussière claire de la piste qui suit la machine ; aucune gerbe, aucun paquet de boue, et `m.stats().boue` finit à 0,01 : la machine ressort propre. À cette allure, une vraie mare s’ouvre en deux nappes brunes de chaque côté des roues avant et tache les ailes et les jambes. Dans `quad-effets.js` (l. 1271 à 1277) la gerbe dépend surtout du patinage ; l’enfoncement et la vitesse pourraient la nourrir aussi. Même chose pour la saleté dans `quad-modeles.js` (l. 1017).
- La poussière sèche continue sur la vase : elle devrait s’éteindre dès que la roue y entre.
