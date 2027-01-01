# CLAUDE.md - dirigera-tablette V3.2

Interface domotique locale (Domowa) : un serveur Node sans framework et un client web sans bibliothèque, servis depuis une tablette Android par Termux. Ce fichier ne contient que les règles communes, chargées à chaque conversation ; celles d'une zone sont dans .claude/rules/.

## Trouver l'information
1. INDEX.md (généré) est la carte des zones ; index/<zone>.md donne le détail d'une zone (fichiers : taille, rôle, routes, exposés, imports ; repères nom@ligne des fichiers de plus de 20 Ko, à lire avec offset et limit). Lire seulement l'index de la zone touchée, puis les fichiers utiles : INDEX.md et index/ en entier, ou leur diff de régénération, coûtent cher et n'apprennent rien de plus.
2. Les règles de zone se chargent d'elles-mêmes quand un fichier visé est lu avec Read (ou cat, head). Elles ne se chargent pas quand un fichier est seulement modifié par sed ou un script : les lire alors avant.
3. Les renvois « contrat X » ou « règle X » du code se trouvent sous le même intitulé dans ces fichiers.

| Sujet | Fichier de .claude/rules/ |
|---|---|
| Architecture, nouvelle route, marque ou capacité, file d'écriture, contrats communs | coeur |
| Formats des fichiers de donnees/ | donnees |
| Capacités, rôle onoff, projection, vue Équipements ; historique | equipements ; historique |
| DIRIGERA, Home Assistant comme hubs (un à la fois), scènes du hub | hubs |
| Home Assistant : connexion, commandes, diagnostic | homeassistant |
| Ajout d'appareils, Shelly, Wi-Fi local, Tuya, Zigbee, Matter | ajout |
| SmartThings (cloud, lave-linge, familles) | smartthings |
| Caméras ; source simulée | cameras ; source-simulee |
| Pièces ; vue d'une pièce en volume, meubles, portes et fenêtres | pieces ; volume |
| Scènes ; animations ; automatisations | scenes ; animations ; automatisations |
| Météo ; transports en commun | meteo ; transports |
| Ergonomie, compatibilité, design, skills | interface |
| APP, crochets, ordre de chargement, icônes, écrans et fenêtres | ui-client |
| CSS, thèmes, formes et états | ui-style |
| Version téléphone, navigation, plan, encoche ; accueil | telephone ; accueil |
| Appareils masqués ; signaler un problème ; aide « ? » et guide | visibles ; signaler ; guide |
| Mode distant, rôles, mDNS, appairage ; écran « Serveur » | distant ; serveur |
| Installation, mise à jour, application Home Assistant | distribution |
| Scripts, version, fin de version ; publication | exploitation ; publication |
| APK | android/CLAUDE.md |
| Banc de test | banc/CLAUDE.md |

## Dépôt
- Le dépôt GitHub privé indecentAI/Domo-Wa est la source de vérité, jamais une copie jointe ou en mémoire. Les appareils installés suivent le dépôt public de distribution (règle « Distribution »), ou, installés avant la V1.8, un clone du dépôt privé sans banc/.
- IA sans accès au dépôt : node outils/ia.mjs pack <zone...> écrit ~/dirigera-ia-<zones>.tgz (hors du projet), règles de zone comprises.
- .claude/settings.json n'autorise d'office que la lecture des sites de documentation officielle (Home Assistant, SmartThings).

## Vocabulaire
- « Appareil » à l'écran = « équipement » dans le code quand il vient de /api/equipements (toutes ses capacités), « appareil » (device) quand il vient de /api/devices (ON / OFF : lampe light, prise outlet).
- « Élément » : partie d'un équipement qui porte une commande. « Hub » : service qui porte les appareils. « Adaptateur » : le code qui lui parle.
- « Scène » à l'écran = scenario dans le code, les routes et scenarios.json (noms figés). « Scénario » : l'onglet qui réunit Scènes, Animations, Automatisations.
- Lave-linge = washer (routes) = zone electromenager.
- Interface en français ; ON / OFF et « Tout OFF », jamais allumé / éteint.
- La machine qui fait tourner le serveur se nomme « cet appareil » ; depuis un autre appareil (mode distant), « le serveur » (APP.lieu, règle interface).

## Conventions de code
- Chaque fichier de code commence par une ligne « @zone <zones> | rôle » ; .mjs et .js finissent par // FIN (ia.mjs s'en sert pour l'index).
- Aucune fonction non demandée : livrer ce qui est demandé, sans réusinage ni option en plus ; une idée utile se dit en une phrase dans le compte rendu. Exception voulue : le socle générique des familles SmartThings (capteurs, interrupteurs, audio, appareils à cycle, autre), créé d'office pour tout appareil ; une famille reste en lecture seule tant qu'un appareil réel ne l'a pas validée.
- Nouvelle commande d'écriture vers un service : lire d'abord sa documentation officielle, sans inventer de route ni de format, car une erreur agit sur du vrai matériel. Hub DIRIGERA : node_modules/dirigera/dist/api/*.js. SmartThings : developer.smartthings.com. Home Assistant : documentation REST de developers.home-assistant.io et actions des intégrations de home-assistant.io, lues en entier. Page inaccessible : la demander à l'utilisateur.

## Sécurité

### Secrets
- Fichiers concernés (dossiers 700, fichiers 600), dans donnees/ : dirigera-token.txt, homeassistant-token.txt, shelly-secrets/, wifi-secrets/, tuya-secrets/, matter/, camera-secrets/<id>.json, smartthings.json, prim-cle.txt (clé PRIM d'Île-de-France Mobilités) ; en mode distant tls/cle.pem et clients.json (empreintes des jetons des appareils autorisés). En mémoire seulement : SUPERVISOR_TOKEN (application Home Assistant).
- Un secret ne sort jamais : ni chat, ni navigateur, ni réponse, ni journal, ni URL, ni paquet. D'une caméra, seul le user peut s'afficher (titre de carte si aucun title). Code d'appairage d'un appareil et coordonnées GPS : règle « Données sensibles » de .claude/rules/equipements.md.
- Journal : jamais e.message d'une erreur qui peut contenir une adresse avec identifiants ou un jeton. Mode distant : jamais le code d'appairage, le jeton d'un appareil, son cookie, son empreinte ni l'adresse du serveur (seul l'identifiant du client).
- Exception de saisie (client_secret et code d'autorisation SmartThings, mot de passe d'une caméra, clé PRIM) : champ masqué, un seul POST protégé, jamais renvoyé par une réponse, stocké côté client ni journalisé. Le client_id figure dans l'adresse d'autorisation ouverte par le navigateur (public au sens OAuth). Retour OAuth : https://httpbin.org/get (localhost refusé), state aléatoire, 10 min, à usage unique.
- Exception d'écriture (appairage d'un hub) : le jeton obtenu auprès du hub est écrit par le serveur seul dans son fichier de donnees/ (600, atomique) ; jamais renvoyé, transmis au navigateur ni journalisé. Jeton d'accès longue durée de Home Assistant : saisi comme ci-dessus, écrit seulement après une réponse valide de Home Assistant.

### Connexions aux appareils
- TLS strict (rejectUnauthorized: true). Hub DIRIGERA, appairage compris : la bibliothèque vérifie la chaîne du hub contre la seule racine « IKEA Home smart Root CA » qu'elle embarque (nom d'hôte non contrôlé : hub joint par IP) ; jamais rejectUnauthorized: false ni --no-reject-unauthorized ; pas d'épinglage (certificat renouvelable).
- Adresses de hub : IPv4 privées seulement (privee de core/reseau.mjs).
- Exceptions choisies par l'utilisateur : Home Assistant, Shelly et Wi-Fi local en HTTP local (Shelly HTTPS : chaîne Shelly collée), Zigbee en MQTT sur 127.0.0.1 sans TLS, Tuya en TCP local chiffré par la clé de l'appareil (règles « Home Assistant », « Shelly », « Wi-Fi local », « Zigbee », « Tuya »).

### Écoutes du serveur (server.mjs)
- Locale : 127.0.0.1:8080 en HTTP, toujours présente, sans appairage (autre port dans l'application Home Assistant seulement : DOMOWA_PORT_LOCAL).
- Réseau : seulement en mode distant (donnees/serveur.json), sur l'adresse IPv4 privée choisie (jamais 0.0.0.0 ni une adresse publique), HTTPS (TLS 1.2 au moins, certificat créé par openssl), jeton d'appareil exigé (contrat « Mode distant »). Rien n'est ouvert vers Internet. Exception mDNS : .claude/rules/distant.md.
- Contrôle Host sur chaque écoute (locale : 127.0.0.1:8080 ou localhost:8080 ; réseau : adresse:port du serveur).
- Écritures : POST + en-tête X-Requested-With: tablette + contrôle Origin (locale : absente ou locale ; réseau : exigée, égale à l'origine HTTPS du serveur). Pas de route générique vers un hub ni vers le cloud.

### Cloud interdit
Tout reste dans la maison, sauf ces cinq exceptions, chacune avec sa règle. Une nouvelle exception se demande à l'utilisateur et s'écrit ici.
- adapters/smartthings/ : hôte unique api.smartthings.com (smartthings.md).
- Mise à jour : lecture du dépôt de distribution par git (distribution.md).
- APK : vérification de sa mise à jour (android/CLAUDE.md).
- Météo, GET seul (règle « Météo ») : api.open-meteo.com, prévisions, OFF par défaut, seule la position arrondie à 0,01° est envoyée ; geocoding-api.open-meteo.com, recherche d'une ville à l'appui sur « Chercher », seul le nom tapé est envoyé.
- Transports, HTTPS, GET seul (règle « Transports ») : catalogue national transport.data.gouv.fr, archive GTFS et flux GTFS-RT du réseau choisi par un Admin, prochains passages PRIM d'Île-de-France Mobilités avec la clé de l'utilisateur ; aucune donnée de la maison envoyée (PRIM : identifiant public de l'arrêt suivi).

## Installations et rôles
- Mode local (par défaut) : un appareil, son serveur et ses données, rien d'ouvert sur le réseau.
- Mode distant : un serveur (tablette, machine Linux, ou application Home Assistant, dossier domo-wa/) ouvert par l'écoute réseau aux seuls appareils du réseau local autorisés par un code (10 au plus) ; ni accès depuis Internet, ni comptes. Il se choisit à l'installation, dans l'écran « Clients autorisés » de la machine du serveur (écoute locale seulement, sans redémarrage) ou par node scripts/serveur.mjs distant, serveur arrêté ; jamais depuis un autre appareil.
- Rôles par appareil autorisé (contrat « Mode distant ») : Admin (tous les droits) ou Usage (usage courant, sans réglages, suppressions ni commandes sensibles ou de sécurité). Écoute locale : toujours Admin ; appareil sans rôle (autorisé avant les rôles) : Admin ; nouvel appareil : Usage par défaut.
- Le contrôle se fait sur le serveur à chaque requête (core/routeur.mjs, avant le gestionnaire et la lecture du corps : 403 « Réservé à un appareil Admin. »), jamais seulement en masquant un bouton. Route POST : Admin par défaut ; GET : Usage par défaut (option droit).

## Données (donnees/, droits 700)
- Dossier : DOMOWA_DONNEES (chemin absolu seulement), sinon donnees/ à côté du code (choisirDonnees de core/outils.mjs ; même règle dans outils/ia.mjs, scripts/*.mjs et sauvegarde.sh). Créé automatiquement, jamais dans un paquet.
- Aucune action sur donnees/ sans migration dans le code, automatique, sans perte et réversible : ce sont les seules données de l'utilisateur.
- Écriture : toujours ecrireAtomique de core/outils.mjs (temporaire, fsync du fichier, renommage, fsync du dossier ; ecrireJson, ecrireSecret), jamais une copie de ce schéma.
- Lecture d'un fichier que le serveur réécrit : lireStrict (absent | ok | illisible). Illisible (vide, tronqué, JSON invalide, mauvaise forme) = lecture vide pour l'affichage (GET lisible: false, motif), jamais réécrit, écritures refusées par 409 (message qui nomme le fichier : « … rien n'a été enregistré. »), journal une fois par démarrage (signalerIllisible). lireJson : seulement pour une lecture qui n'écrit jamais.
- Exception : pieces-creees.json (note non écrite, sans refus : elle suit une opération déjà faite sur le hub).

## Livrer une étape
1. Une étape = une branche etape-<nom>, commits « V<x.y> étape <n> (<nom>) : ... ».
2. Avant de coder, nommer la ou les chaînes fonctionnelles du banc touchées (banc/chaines.txt). Une fonction qu'aucune chaîne ne couvre : nouvelle chaîne avec ses essais, dans la même étape (banc/LISEZMOI.md, « Chaînes »).
3. Essais unitaires à compléter pour toute fonction du cœur modifiée. Un essai qui échoue se corrige dans le code ; il ne change que si le comportement voulu a changé, et le compte rendu le dit.
4. Documentation dans le même commit (ci-dessous), INDEX.md et index/ régénérés.
5. Vérifications, puis feature avancé et poussé. Interface : captures en paysage 1280x800 et 1024x600, à regarder soi-même avant de livrer.

### Vérifications
Jamais outils/ia.mjs à la racine du dépôt (banc/ fausserait INDEX.md) : sur une copie sans banc/.
```
C=$(mktemp -d) && git ls-files -z -co --exclude-standard -- . ':(exclude)banc' | xargs -0 cp --parents -t "$C"   # état de travail, sans banc/
(cd "$C" && node outils/ia.mjs)          # régénère INDEX.md et index/ : les recopier dans le dépôt
(cd "$C" && node outils/ia.mjs check)    # syntaxe, en-têtes, secrets, démarrage à blanc, index, budgets
node --test banc/unitaires/<fichier>.test.mjs
```
Le banc est optionnel : chaînes touchées seulement (CHAINES=auto), à la demande de l'utilisateur ou quand l'étape change un comportement que ces vérifications ne couvrent pas, interface comprise. Commandes, lecture courte et chaînes gelées (smartthings : jamais déroulée, échecs non traités) : banc/CLAUDE.md. Un essai qui échoue puis repasse est signalé, jamais masqué.

### Documentation à tenir à jour
- CLAUDE.md : règles communes seulement, 200 lignes et 30 Ko au plus (BUDGET_CLAUDE de outils/ia.mjs). Une règle propre à une zone va dans son fichier (40 Ko au plus chacun : au-delà, la fin n'est pas chargée).
- Écrire une règle : l'état actuel, avec sa raison quand elle n'est pas évidente ; une puce par règle, à un seul endroit ; une règle remplacée est réécrite. L'historique (version, étape, date) va dans HISTORIQUE.md et les commits.
- public/guide-textes.js : rubrique de tout changement visible (règle « Guide »).
- README.md : ce qui change pour l'utilisateur (utilisation, installation, dépannage).
- banc/chaines.txt et banc/LISEZMOI.md : nouvelles chaînes, faux appareils, essais, astuces.
- HISTORIQUE.md : entrée de la version en tête, en fin de version.
- Scripts (maj.sh, start.sh, stop.sh, sauvegarde.sh, scripts/*.mjs) : modifiés seulement si nécessaire, essayés comme le reste.

### Compte rendu
Ce qui change ; vérifications faites (banc : chaînes et résultat, ou « non lancé » et pourquoi) ; quoi vérifier chez l'utilisateur et à quoi reconnaître que c'est bon ; retour en arrière (./maj.sh retour). Pas de récit des étapes intermédiaires.

## Branches et publication
- Branches : etape-<nom> -> feature (versions d'essai : APK de test, canal d'essai de maj.sh ; avance seule, contient toujours main) -> main (release). Ni feature ni main ne sont jamais réécrits.
- Chaque envoi sur main publie : main n'avance qu'avec l'accord explicite de l'utilisateur, jusqu'à feature ou un de ses commits qu'il a essayé ; jamais de travail poussé directement dessus. Une publication est définitive (une erreur se corrige par la révision suivante).
- Une publication (versions d'essai comprises) met à jour les trois installations ensemble : serveur (./maj.sh), APK et application Home Assistant. Procédure : skill publier ; détail : règle « Publication ».
- Rien d'irréversible sans accord. Le reste (branche, commit, essai, poussée sur feature) se fait sans demander.
