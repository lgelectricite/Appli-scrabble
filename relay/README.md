# Le relais des parties en ligne 🌍

Ce dossier contient le **petit serveur** qui permet de jouer à GGgames **à
distance** (chacun chez soi, en 4G comme en Wi-Fi), avec un simple **code de
partie à 6 caractères**.

Le reste de l'application n'en a pas besoin : **tout le jeu hors ligne**
(sur un téléphone, ou à plusieurs sur le même Wi-Fi par QR code) **continue
de fonctionner sans lui**.

## Ce qu'il fait — et surtout ce qu'il ne fait pas

Il **transmet des messages, point**. Il ne connaît pas les règles, ne calcule
aucun score, ne voit pas vos cartes : c'est toujours le **téléphone qui crée
la partie** qui arbitre, exactement comme aujourd'hui. Le relais ne fait que
mettre les téléphones en relation et faire suivre des paquets scellés.

- Seule exception, **facultative** : l'arbitre Claude du Petit Bac (voir
  plus bas), qui juge les mots que le dictionnaire du jeu ne connaît pas.
- Il **ne stocke rien** de durable : aucune base de données, aucun
  historique, aucun compte, aucun journal. Quand la partie se termine, il ne
  reste rien.
- Un salon **se met en veille** dès que personne ne parle : une partie en
  attente ne consomme rien.
- Un invité ne peut parler qu'à l'hôte : personne ne peut se faire passer
  pour l'arbitre ni écrire dans le dos des autres.

## L'installer (3 clics, gratuit, sans carte bancaire)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/lgelectricite/Appli-scrabble/tree/main/relay)

1. Cliquez sur le bouton ci-dessus.
2. Créez un compte Cloudflare gratuit si vous n'en avez pas (une adresse
   e-mail suffit, **aucune carte bancaire n'est demandée**).
3. Laissez les noms proposés et validez : le relais se déploie tout seul.
4. Cloudflare vous donne une adresse du type
   `https://gggames-relais.<votre-compte>.workers.dev` — **c'est elle qu'il
   faut coller dans l'application**, dans l'écran « 🌍 En ligne → Réglages du
   serveur ».

Pour vérifier que tout va bien, ouvrez cette adresse dans un navigateur :
elle doit répondre « Relais GGgames — en service. »

### Est-ce que ça restera gratuit ?

Le plan gratuit de Cloudflare offre **100 000 échanges par jour**, et rien
n'est décompté pendant qu'une partie attend (mise en veille). Un coup joué
pèse entre 60 octets et 4 Ko selon le jeu : une famille qui joue tous les
jours utilise de l'ordre de **1 % du quota**. En cas de dépassement, le
service s'arrête jusqu'au lendemain — il n'y a **jamais de facture
surprise**.

## Mettre à jour le relais (version 2 : les parties survivent aux coupures)

Depuis la V2 de GGgames, le relais **attend l'hôte trois minutes** quand il
perd le réseau (ascenseur, passage Wi-Fi → 4G, appli rechargée) au lieu
d'arrêter la partie de tout le monde, et un téléphone qui change de réseau
retrouve sa place. Pour en profiter, redéployez-le :

- installé avec le bouton ci-dessus : dans le tableau de bord Cloudflare,
  ouvrez le Worker `gggames-relais`, puis **Deployments → Redeploy** depuis
  le dépôt (ou recliquez sur le bouton : Cloudflare propose de remplacer) ;
- installé à la main : `cd relay && npx wrangler deploy`.

L'application reste compatible avec l'ancien relais (les coupures y sont
seulement moins bien tolérées).

> Le relais a été installé avec le bouton ? Cloudflare a alors créé **un
> dépôt GitHub à lui** (`gggames-relais`) et redéploie à chaque changement
> de ce dépôt. Pour mettre à jour, on y recopie le contenu de ce dossier
> `relay/` (fichiers `src/`, `package.json`, `package-lock.json`,
> `wrangler.jsonc`) : Cloudflare redéploie tout seul en une minute.

## L'arbitre Claude du Petit Bac (facultatif) 🤖

Au Petit Bac, le dictionnaire du jeu ne connaît pas tous les prénoms rares,
toutes les races de chiens ni tous les personnages de fiction. Pour ces mots
inconnus, le téléphone qui arbitre peut **demander l'avis de Claude
Sonnet**, par ce relais :

- seuls **la lettre, la catégorie et les mots inconnus** partent (jamais
  les noms des joueurs, jamais les mots que le dictionnaire connaît déjà) ;
- Claude répond pour chaque mot « valable / pas valable » avec une raison
  très courte (« singe d'Afrique », « mot inventé », « pas un métier ») ;
- un mot refusé par Claude **ne se conteste pas** ; un mot accepté par
  Claude reste soumis au vote de la table ;
- sans réseau, sans clé ou si Claude est injoignable, **la partie continue
  comme avant** (vote de la table, une contestation par manche).

La **clé de l'API Claude ne quitte jamais le relais** : elle n'est ni dans
l'application ni dans ce dépôt. Sans clé, l'arbitre est simplement absent.

### L'activer (5 minutes)

1. **Créer une clé** : sur la Console Claude (`platform.claude.com`),
   menu **API Keys → Create Key**. Copiez-la (elle ne s'affiche qu'une fois).
2. **Fixer un plafond de dépense** dans la Console (**Settings → Limits**)
   et ajouter quelques euros de crédit (**Billing**). Avec 5 € par mois, il
   est impossible d'avoir une mauvaise surprise.
3. **Donner la clé au relais** : tableau de bord Cloudflare → **Workers &
   Pages → gggames-relais → Settings → Variables and Secrets → Add** :
   type **Secret**, nom `ANTHROPIC_API_KEY`, valeur : la clé. Enregistrez
   (**Deploy**).
4. **Vérifier** : ouvrez `https://<votre-relais>/sante` dans un navigateur.
   La dernière ligne doit dire « Arbitre Claude du Petit Bac : prêt. »

Ne collez jamais la clé ailleurs (ni dans l'application, ni dans un
message, ni dans un fichier du dépôt).

### Combien ça coûte ?

Une manche envoie en général de 0 à 15 mots : environ **un demi-centime
par manche**, soit deux centimes pour une partie de quatre manches. Un mot
déjà jugé pour la même lettre et la même catégorie **ne repart pas** chez
Claude (il est gardé sur le téléphone, et un moment sur le relais).

### Les garde-fous

- La consigne donnée à Claude est **fixe** : le relais ne peut servir qu'à
  juger des mots de Petit Bac, au plus 60 mots de 40 caractères, dans les
  catégories du jeu. Les réponses sont transmises comme des données : un
  « mot » qui contiendrait des instructions est jugé comme un mot.
- Seule la page de GGgames peut appeler l'arbitre (origine vérifiée).
- **Débit limité** : 12 demandes par minute et par adresse, 240 par minute
  au total (liaisons `LIMITE_ARBITRE_IP` et `LIMITE_ARBITRE_TOTAL` de
  `wrangler.jsonc`).
- Rien n'est enregistré ni journalisé par le relais.

Réglages facultatifs (variables du Worker) : `ARBITRE_MODELE` pour changer
de modèle, `ORIGINES_ARBITRE` pour autoriser une autre adresse de
l'application (séparées par des virgules).

| Route | Réponse |
|---|---|
| `GET /arbitre` | `{"pret":true}` si la clé est posée |
| `POST /arbitre` `{"lettre":"B","items":[{"c":"animal","m":"Babouin"}]}` | `{"ok":true,"v":[{"ok":true,"r":"singe d’Afrique"}]}` (même ordre) |
| erreurs | `{"ok":false,"erreur":…}` : 400 demande, 403 origine, 413 trop long, 429 débit, 502 arbitre indisponible, 503 pas de clé |

## Pour les curieux : le protocole

Une seule adresse : `wss://<votre-relais>/salon/<CODE>?r=h&k=<clé>` pour
l'hôte, `…?r=g&k=<clé>` pour un invité. La clé est un secret tiré par chaque
téléphone : seul l'hôte qui a ouvert un code peut le reprendre après une
coupure, et la vieille connexion d'un téléphone qui revient lui cède la place.

| Message | Sens | Contenu |
|---|---|---|
| `{sys:'bienvenue', id, hote}` | relais → téléphone | connexion acceptée |
| `{sys:'refus', pourquoi}` | relais → téléphone | `pris`, `inconnu` ou `plein` |
| `{sys:'presents', ids}` | relais → hôte | qui est là (à chaque connexion de l'hôte) |
| `{sys:'entre', id}` / `{sys:'sort', id}` | relais → hôte | un invité arrive ou part |
| `{sys:'hote-absent'}` / `{sys:'hote-revenu'}` | relais → invités | l'hôte a décroché / est revenu |
| `{sys:'hote-parti'}` | relais → invités | l'hôte a quitté (ou n'est pas revenu à temps) |
| `{sys:'fin'}` | hôte → relais | l'hôte arrête la partie : code libéré tout de suite |
| `{a:'<id>'\|'*', d:…}` | hôte → relais | à transmettre à un invité, ou à tous |
| `{d:…}` | invité → relais | à transmettre à l'hôte |
| `{de:'<id>', d:…}` | relais → téléphone | message reçu, avec son expéditeur |
| `ping` → `pong` | téléphone ↔ relais | signal de vie (répondu sans réveiller le salon) |

Le champ `d` n'est **jamais lu par le relais**. Le relais ne garde qu'une
petite fiche par salon le temps de la partie (la clé de l'hôte et l'heure de
son éventuelle absence) ; elle est effacée dès que la partie s'arrête.

Codes de fermeture : `4001` code déjà pris · `4002` code inconnu ·
`4003` salon complet · `4004` message trop gros ou débit excessif ·
`4005` connexion remplacée par une plus récente du même téléphone.

## Le lancer chez soi (facultatif)

```sh
cd relay
npm install
npm run dev      # relais local sur ws://127.0.0.1:8787
```
