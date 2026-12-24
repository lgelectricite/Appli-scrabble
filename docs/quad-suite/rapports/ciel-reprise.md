**Ciel du quad, 2e passe : livrée dans le dépôt, sans commit.** Les trois défauts décisifs sont corrigés, et les visibles aussi, revus en images sur les trois cartes. Deux points restent ouverts : l'essai navigateur `test_quad_image.js` n'est pas allé au bout, et rien n'a été vu sur un vrai iPhone.

## Fichiers changés
- `/home/user/appli-scrabble/js/sim/quad-ciel.js`
- `/home/user/appli-scrabble/data/quad/ciel/nuages.webp` : 124 662 octets, soit 186 Ko avec `hauts.webp` (limite 300)
- `/home/user/appli-scrabble/outils/quad/ciel.py` et `ciel.c`
- `/home/user/appli-scrabble/docs/JEU-QUAD.md`, § 6.3
- **Hors de ma liste** : `/home/user/appli-scrabble/data/quad/quad.json`, seulement le poids et l'empreinte de `ciel/nuages.webp`. Sans cela, le téléphone refuserait l'image.

`quad-decor.js` n'est pas touché. `monde.js` et `decor.js` sont inchangés (md5 8c5b0ef0… et bea99f51…). Les versions d'avant sont dans `/home/user/atelier/ciel/passe2/avant-livraison/` et `/home/user/atelier/ciel/passe2/quad-ciel.depart.js`.

## Défauts de la critique
**Décisifs**
1. **Cumulus** : douze silhouettes, un à cinq panneaux par nuage sur une même base, bords rongés. Le programme évite la même forme à moins de 6 km. Une couronne de petits nuages va de 20 à 41 km.
2. **Couchant** : doré puis orangé, sans blanc brûlé ni mauve ; le jaune citron est presque parti.
3. **Maisons** : façades et toits découpés, buissons au pied des murs, planches et oliviers autour des villages, sol plus sombre au pied.

**Visibles**
- **Pluie** : le sol fonce, les creux tiennent l'eau, la poussière ne vole plus, les couronnes font 5 à 8 cm.
- **Soir** : cirrus rosés.
- **Soleil et versants** : éblouissement réduit ; voile des versants sans coupure horizontale ; plans lointains mieux étagés.
- **Nuages** : ventres moins verts, plus de trait droit sous les nuages.
- **Nuit** : plus grise et plus sombre.
- **Disposition** : elle change avec la carte, l'heure de départ et le jour.

**Pas fait**
- Étoiles plus fines.
- Azimut de la lune : il appartient au monde commun.
- Nouveau semis si l'heure change en cours de partie. Je n'ai trouvé aucun appel à `.heure(` dans `quad-jeu.js`, `quad-missions.js` ni `quad.js`.

## Interface
`GG.sim.quadCiel.creer({THREE, renderer, scene, monde, sol, paquets, qualite, graine}) → C`
- `C.prete`, `C.maj(dt, camera, sujet)`, `C.meteo(o|null)`, `C.stats()` et `C.detruire()` ne changent pas.
- Seule nouveauté : `graine`, un entier facultatif. Sans elle, deux téléphones qui partent sur la même carte, à la même heure et le même jour universel ont le même ciel.

## Mesures

| | éco | normale | haute |
|---|---|---|---|
| Triangles, temps sec | 225 | 137 à 529 | 137 à 705 |
| Triangles, pluie (limite 9 000) | 2 577 | 6 719 | 8 233 |
| Textures (limite 5 Mo) | 1,29 Mo | 4,96 Mo | 4,96 Mo |

- **Appels** : 2 par construction (nuages, pluie) ; je ne les ai pas recomptés à part.
- **`C.maj` en normale** : 0,02 ms en moyenne sur 7 000 images. C'est le meilleur de quatre passages, sans pointe au-dessus de 0,35 ms. Les relevés isolés montent à 1 à 3 ms sur cette machine surchargée.
- **Mémoire** : le tas grossit de 130 à 390 octets par image. Je n'ai pas cherché d'où ils viennent : « aucune allocation » n'est donc pas prouvé.
- **Fermeture** : `D.detruire()` passe sans erreur, 0 texture restante, courbe de couleur rendue.

## Essais
- **Réussis** : `tests/test_syntaxe.js`, `tests/test_quad.js`, `tests/test_avion.js`. `cles-iphone.js` ne signale rien sur `quad-ciel.js`.
- **`tests/browser/test_quad_image.js`, en normale** :
  - **Barnabé** : un échec. Au hameau, **399 972 triangles pour 350 000**. Le ciel n'en apporte que quelques centaines par temps sec : le dépassement de 50 000 vient d'ailleurs. Je n'ai pas fait de comparaison avec l'ancien ciel. À voir par les ateliers nature et image.
  - **Estérel** : le jeu se charge, puis le système a tué le navigateur faute de mémoire. Pas de verdict.
  - **Estéron** : non lancé.
- **À relancer sur machine calme** : `test_quad_image.js esterel esteron`.
- Sur mon banc, avec une copie du dépôt de 17 h 35, Estéron et Estérel s'ouvrent sans erreur ni « repère absent ».

## Captures à regarder
Dossier `/home/user/atelier/ciel/passe2/captures/apres/`, 38 images en échelle 2 :
- `/home/user/atelier/ciel/passe2/captures/apres/esterel-mer-184-beau-ouest.jpg` (couchant)
- `/home/user/atelier/ciel/passe2/captures/apres/esterel-mer-110-beau-nord.jpg`
- `/home/user/atelier/ciel/passe2/captures/apres/esterel-mer-140-pluie.jpg`
- `/home/user/atelier/ciel/passe2/captures/apres/barnabe-lapiaz-095-humide-haut.jpg`
- `/home/user/atelier/ciel/passe2/captures/apres/esteron-versant-110-beau-nord.jpg`
- `/home/user/atelier/ciel/passe2/captures/apres/barnabe-lapiaz-220-beau-route.jpg` (nuit)

Ailleurs :
- Maisons à la longue-vue : `/home/user/atelier/ciel/passe2/captures/maisons2.jpg`
- Rafale en roulant, dix images à 0,1 s : `/home/user/atelier/ciel/passe2/captures/rafales/r-0.jpg` à `r-9.jpg`
- Éco : `/home/user/atelier/ciel/passe2/captures/eco/`

Les vues de l'Estérel montrent le code livré, en qualité haute. Celles de l'Estéron et une partie de celles de Barnabé précèdent les dernières retouches (planches des versants, teinte du soir, bords des nuages).

## Ce que les autres doivent savoir
- **Partie (`quad-jeu.js`)** : rien à changer. Changer l'heure ou le temps refait tout le ciel : à faire sous le rideau.
- **Menu et salon** : « Soir » gagnerait à passer de 18.9 à **18.6**, car à 18 h 54 l'or est déjà parti. C'est dans `js/games/quad.js:64` et `js/sim/quad-salon.js:164` et `177`.
- **Image** : `quad-ciel.js` change en mémoire quelques phrases des matières `sol` (`quad-decor.js`) et `poussière, boue et gouttes` (`quad-effets.js`). Si l'une est réécrite là-bas, la console affiche « repère absent » et l'effet de pluie correspondant disparaît, sans panne.
- **Téléchargement** : relancer `outils/quad/table.py` après tout changement d'image.

## Limites franches
- Tout a été vu en rendu logiciel. Le coût du ciel sur la carte graphique d'un iPhone n'est pas mesuré.
- Au couchant humide, un léger reflet citron reste sur la crête lointaine de Barnabé.
- Sous la pluie, les galets clairs de l'Estéron foncent peu.
- À la longue-vue, les oliviers des berges font des taches un peu régulières.

Mes programmes sont arrêtés, serveur 8821 compris.