# Réseau de « Crampons » à plusieurs : 2e passe, compte rendu final

Le module et son essai sont dans le dépôt. Les défauts bloquants et importants de la liste sont corrigés et remesurés. Pousser un ami entre deux invités reste imparfait quand le réseau est lent (voir les limites).

**Fichiers écrits**
- `/home/user/appli-scrabble/js/sim/quad-ensemble.js` : 122 ko, ES5.
- `/home/user/appli-scrabble/tests/test_quad_ensemble.js`
- `/home/user/appli-scrabble/docs/JEU-QUAD.md` : § 7.3 et § 8.3, par petits remplacements.

`relay/` et `js/online.js` n'ont aucune différence avec le dépôt. Aucune commande git n'a rien modifié.

## Essais, sur la version finale
| Essai | Résultat |
|---|---|
| `test_quad_ensemble.js` | **195 bons, 0 raté, 37 s** sous une charge d'environ 40 sur 4 cœurs (11 s de calcul). Sans le module `ws`, la partie « vraies connexions » est sautée : 190 vérifications |
| `test_quad.js` (Node) | bon, 200 |
| `test_quad_physique.js` | bon, 207 |
| `test_relais`, `_v2`, `_arbitre` | bons ; ils demandent `ws` dans `NODE_PATH` |
| `test_syntaxe` | bon |
| Navigateur, `test_quad.js ensemble` (3D remplacée par son témoin) | **166 bons, 0 raté**. Le piège posé sur l'adresse du vrai relais a compté **0 connexion** |

Ce que j'ai changé dans l'essai lui-même :
- **Deux fils.** Il tourne en deux programmes pour tenir sous 40 s. À 40 de charge, il a pris 37 s, et 40,7 s à un passage précédent : c'est juste.
- **Tirages du réseau.** Chaque partie repart du même tirage, seule ou avec les autres. J'ai essayé huit tirages. Sept sont entièrement bons ; au 4e, l'un des deux programmes n'a pas démarré (deux lancements sur le même port, corrigé), et ses trois parties, relancées seules, sont bonnes. J'ai ensuite écourté quelques scènes : cette dernière version n'a tourné qu'avec le tirage habituel.
- **Seuils élargis.** « On se touche là où l'on se voit » passe de 12 à 25 cm (mesuré 18 à 19 cm) et de 20 à 25 cm entre deux machines qui se poussent (mesuré 17 à 20 cm). Le seuil de face reste à 35 cm (mesuré 26 à 32 cm).
- **Scènes rapprochées.** Dans les deux scènes de poussée, les machines partent plus près l'une de l'autre. Celle de la côte ne compte les coups qu'après la mise en route.

## Interface réelle, en entier
```
E = GG.sim.quadEnsemble.creer({role:'h'|'g', code, nom, vehicule, couleur, souvenir, de, jeton, reseau})
    de : prénom de l'hôte (celui du lien) ; jeton : 8 à 64 lettres propres au téléphone ; reseau : doublure de GG.Online, pour les essais
Lire    E.role  E.code  E.moi ('h','j1'…)  E.etat 'ouvre'|'salon'|'sortie'|'fini'  E.mot  E.sortie  E.depart (ms)|null  E.tour {id,rang,sur}|null
        E.joueurs [{id,nom,vehicule,couleur,casque 0..5,hote,moi,pret,charge 0..1,la,ou:'salon'|'sortie',attendu,nouvelles 0..1,retard (ms),distance (m)}]
        E.reglages {carte,heure,meteo,jeu:'balade'|'course'|'zone',parcours,depart}
        E.classement [{id,nom,temps,penalites,portes,etat:'roule'|'arrive'|'abandon'}]
Salon   E.regler(r) (hôte)  E.presenter({nom,vehicule,couleur})  E.pret(oui,charge)  E.partir() (hôte)
3D      E.terrain(S|null)  E.place(portes,sortie) → bool  E.heure()  E.suivant()  E.revenir()
        à chaque image, dans cet ordre : w = E.lire(id,w) pour chaque autre · E.toucher(v) → nombre · quadPhysique.pas(v,…) · E.envoyer(v)
        E.accrocher(v,id) → bool   E.decrocher(v)
        E.dire('geste'|'klaxon',d)   E.dire('porte',{portes,temps})   E.dire('arrivee',{temps,penalites})
        w : comme v (§ 5), plus present 0..1, feux, klaxon, treuil.a ('' : à un arbre)
Toujours E.sur(f) → retirer, f(genre,id,d) : 'pret' 'entre' 'sort' 'joueurs' 'reglages' 'partez' 'feu' 'tour' 'classement' 'porte' 'arrivee' 'cable' ({a: id|''|null}) 'geste' 'klaxon' 'etat' 'fin'
        E.souvenir()   E.quitter()
```
Nouveaux dans cette passe : `de` et `jeton`. `distance` donne maintenant la vraie place de l'instant, pas celle de l'image en retard. Un état pèse 53 octets, 63 avec un câble.

## Défauts et mesures
« 40+20 » veut dire 40 ms de latence et 20 ms de gigue par trajet. Entre deux invités, il y a quatre trajets.

| Défaut | Avant | Maintenant |
|---|---|---|
| Câble dans une pente de 35 %, 25 s | lâché 6 fois (60+20) à 21 fois (200+50) entre invités | **0 fois**, de 40+20 à 120+40 entre invités et jusqu'à 200+50 avec l'hôte ; 0,11 à 0,14 m de descente |
| Pousser en côte entre invités, 40+20, départ tout près | −0,1 à 13,2 km/h, 11 coups de plus de 1 g (8,7 g), 39 cm (départ lancé) | **5,0 à 5,6 km/h, 0 coup, 9 à 12 cm** (un seul téléphone : 5,4 à 6,3) |
| Même chose, 80+40 | non repris ici | 3,2 à 7,5 km/h, 0 ou 1 coup (3,4 g au pire), 14 à 40 cm |
| Choc de face 2×20 km/h, vitesse d'éloignement (un seul téléphone : 2,4) | non repris ici | 1,0 à 3,0 km/h, 18 à 26 cm d'enfoncement |
| Appui dans un dévers | non repris ici | 0,0 cm de va-et-vient |
| Assiette d'un ami à 3,4 m, erreur à 95 % | 8,7° (hôte), 13,1° (invité) | 6,3° et 9,1° |

- **Hôte dans sa messagerie** : l'invité patiente jusqu'à 3 min avec une phrase, et entre dès le réveil de l'hôte (essayé à 10, 20 et 60 s).
- **Liaison morte** : dite au bout de 7 s, rétablie en 11,4 s.
- **Téléphone endormi** : dit absent après 12 s. En zone, son tour passe après 35 s (25 s si la connexion est coupée). Les autres ne sont pas gênés.
- **Retour après 5 ou 15 min de veille** : même place. Après 5 min sans aucun réseau, en revanche, c'est fini (limite : 4 min).
- **Même prénom** : reprend sa place vide. Même place ouverte sur deux écrans : le dernier la garde.
- **Câble d'un disparu** : tombe tout de suite s'il lâche ou quitte, après 8,6 s s'il dort.
- **Messages absurdes et jetons piégés** : 15 cas sur 15 tiennent.
- **Mauvaise 4G entre invités** : aucun gel jusqu'à 250+80, avec 1,3 s de retard. À 300+100 : 3,3 s figées sur 40.
- **Relais** : au pire 152 messages par 10 s chez l'hôte. Une heure coûte 5 460 demandes à quatre, 7 450 à six.
- **Départ commun** : 1 à 4 ms d'écart en Wi-Fi et en bonne 4G, jusqu'à 129 ms si la montée d'un téléphone est très lente.

Corrigés aussi en fin de passe : l'image qui sautait d'un mètre après un choc, le message « quitte » envoyé deux fois, et la vibration flanc contre flanc à l'arrêt (0,01 mm).

## Captures à regarder
Aucune : ce module n'affiche rien, et je n'ai produit aucune image. Les journaux sont dans `/home/user/atelier/ensemble/reseau/passe2/journaux/` : `I/` et `J/` pour les mesures finales, `quotas-final.txt`, `depot-fin.txt` et `nav.txt`.

## Ce que l'atelier de la partie 3D doit savoir
1. **`E.toucher(v)` remplace `quadPhysique.toucher`** entre ma machine et celles des amis. `quad-jeu.js` l. 1691 saute déjà les `'ami'` : à garder. Avec les deux boucles, un choc 2×20 km/h fait rebondir à 20,5 km/h au lieu de 0,9.
2. Respecter l'ordre à chaque image : `lire`, `toucher`, `pas`, `envoyer`. En pause, `lire` seul.
3. Le treuil entre amis passe par `E.accrocher`, jamais par `quadPhysique.accrocher`.
4. `v.feux` n'est pas rempli par la physique : c'est à la partie de le poser pour que les feux stop se voient chez les autres.
5. Pour dire qui est devant, lire `E.classement` et `distance`, pas l'image : elle a jusqu'à 6 m de retard à 50 km/h.
6. Passer `E.sortie`, lu au lancement, à `E.place(portes, sortie)`.

**Pour le salon** (`quad-salon.js` l. 293) : `creer` ne reçoit encore ni `de` ni `jeton`. Sans `de`, la phrase d'attente dit « Votre guide ». La place de l'hôte doit être gardée dès `'feu'` : avec une place d'avant le départ, le rechargement de sa page a déplacé le départ de 16 s.

**Pour l'intégration** : `test_quad_ensemble.js` n'est cité ni dans `.github/workflows/`, ni dans `tests/README.md`. Je n'y ai pas touché.

## Limites franches
- **Arriver à 10 km/h sur un ami freiné, puis pousser, à 80+40** : quelques secondes de heurts avant de se caler. Le poussé va de 0,2 à 12,3 km/h, avec 3 à 5 g et jusqu'à 60 cm d'enfoncement.
- **Pousser entre invités à 120+40** : franchement secoué, jusqu'à 10 g et 90 cm.
- **Gaz tout ou rien** : la poussée reste saccadée (5 à 7 g), même sur un bon réseau.
- **Choc de face à 2×35 km/h** : 37 à 66 cm d'enfoncement bref.
- **Petit contre lourd** : bloqué à 0 sur un seul téléphone, il bouge de ±1 km/h à 40+20, avec 20 cm d'enfoncement.
- **Ami tenu par ses freins** : il ne cède qu'à une forte poussée. C'est voulu.
- **Radio muette 1,5 à 2,5 s** : l'image de l'ami s'écarte de 2 à 5 m (12,8 m au pire), puis se recale.
- **Assiette de près** : plus juste, mais plus nerveuse. Les pointes de rotation passent de 138 à 266 °/s avec l'hôte et de 212 à 289 °/s entre invités (0,1 % des images).
- **`E.lire`** jette environ 2,4 ko par appel sous Node (2,0 avant). Je ne l'ai pas mesuré sur iPhone.
- Tout est simulé ou sur relais local : **rien n'a été essayé sur de vrais iPhone en 4G**.

## À retenir
- Les bancs de mesure, le mien et celui des relecteurs, cherchent le texte exact `PORT = 8831` dans l'essai : ne pas le changer.
- Le port 8831 est occupé en ce moment par un serveur de `/home/user/atelier/missions`. L'essai prend alors un port libre.
