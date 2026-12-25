# Décor « Europe » : sources et licences

Fichiers fabriqués par `outils/europe/` à partir de données ouvertes, téléchargées en décembre 2026. Leur format est décrit dans `docs/EUROPE.md`.

| Donnée | Producteur | Licence |
|---|---|---|
| Photos du sol, réduites de 16 à 8 192 m par pixel (Sentinel-2, image composite de 2021) et occupation du sol (WorldCover 2021) : `t/`, `azur.webp` | © ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium | CC BY 4.0 |
| Relief : `t/`, altitudes de `base.bin` (Copernicus DEM GLO-30 et GLO-90) | © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni sous COPERNICUS par l’Union européenne et l’ESA ; tous droits réservés | licence Copernicus DEM, usage libre avec mention |
| Voies, aires, bâtiments, postes de stationnement, tracé des pistes, villes, sommets : `base.bin`, `a/` | © les contributeurs d’OpenStreetMap, https://www.openstreetmap.org/copyright, par Overture Maps, https://overturemaps.org | ODbL 1.0 |
| Aéroports, pistes, codes et noms : `base.bin` | OurAirports, https://ourairports.com/data/ | domaine public |
| Pays, frontières, mers, lacs : `base.bin` | Natural Earth, https://www.naturalearthdata.com | domaine public |

`base.bin` et les fichiers du dossier `a/` sont des bases dérivées d’OpenStreetMap : ils sont mis à disposition sous la même licence, l’Open Database License 1.0 (https://opendatacommons.org/licenses/odbl/1-0/).

Modifications : assemblage, étalonnage des couleurs, réduction, aplanissement des pistes, simplification, choix des pentes de descente, mise en paquets compacts.
Rien de tout cela ne sert à la navigation réelle : les fréquences, les guidages et les pentes sont ceux d’un jeu.
