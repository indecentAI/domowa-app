# Domowa dans Home Assistant

## Premier démarrage

1. Onglet **Info** : « Installer » (quelques minutes : l'image est construite sur cette machine), puis « Lancer au démarrage » et « Chien de garde » sur ON, et « Démarrer ».
2. Onglet **Journal** : après une minute au plus, il affiche l'adresse à ouvrir (`https://…:8443`), l'empreinte du certificat et un **code à 8 chiffres**, valable 5 minutes. Code expiré : redémarrer Domowa, un nouveau s'affiche.
3. Sur le téléphone ou la tablette :
   - application Android Domowa : « Se connecter à un serveur » (déjà utilisée : Plus › Réglages › « Changer de serveur »), choisir l'adresse du journal, comparer l'empreinte, taper le code ;
   - navigateur : ouvrir l'adresse. Il avertit que le certificat n'est pas reconnu, c'est normal (il est créé ici) : comparer l'empreinte, continuer, taper le code.
4. Ce premier appareil est **Admin**. Les suivants s'autorisent depuis lui : Plus › Réglages › Clients autorisés.

Réserver l'adresse de cette machine dans la box (bail DHCP fixe) : si elle change, il faut autoriser de nouveau chaque appareil.

## Connecter Home Assistant à Domowa

Domowa ne voit vos appareils qu'une fois connecté. Dans Domowa : Plus › Hubs › Home Assistant, l'adresse de cette machine et un jeton d'accès longue durée (Home Assistant : votre profil › Sécurité). Un hub IKEA DIRIGERA se connecte au même endroit.

## Venir d'une tablette

- Arrêter d'abord le serveur de la tablette (`./stop.sh` dans Termux, démarrage automatique sur OFF) : deux serveurs joueraient deux fois les automatisations.
- Les réglages ne suivent pas : cette installation commence vide.

## Options

- **Adresse** : vide, elle est trouvée seule.
- **Port** : 8443 (Domowa essai : 8444).
- **Code Admin au démarrage** : secours, si plus aucun appareil Admin n'ouvre Domowa. Le remettre sur OFF ensuite.

## Mises à jour

Chaque version de Domowa sort en même temps pour la tablette, l'application Android et Home Assistant. Elle s'installe, au choix :

- depuis Domowa, sur un appareil Admin (application Android ou navigateur) : Plus › Réglages › Mises à jour. Home Assistant sauvegarde Domowa, puis construit la nouvelle version : quelques minutes, pendant lesquelles Domowa répond encore ;
- depuis Home Assistant : Paramètres ; « Mise à jour automatique » (onglet Info) l'installe sans demander.

Le code est téléchargé à cette version, sa signature vérifiée puis contrôlé : en cas d'échec, la version en place reste. Revenir en arrière : restaurer la sauvegarde de Domowa (Paramètres › Système › Sauvegardes).

Le droit « API de Home Assistant » de Domowa ne sert qu'à cela : chercher sa propre mise à jour et la demander.

3.0.10 ici = V3.0 révision 10 dans Domowa.

## Données et sauvegardes

Tout est dans le dossier privé de l'application, compris dans les sauvegardes de Home Assistant (jetons des hubs et mots de passe des caméras aussi : garder ces sauvegardes chiffrées). Une mise à jour n'y touche pas. Désinstaller Domowa l'efface.

## En cas de problème

- « Le port choisi est déjà pris » : changer l'option Port, puis redémarrer.
- Le journal affiche une adresse en 172.… ou une mauvaise adresse : remplir l'option Adresse.
- L'application Android ne trouve pas le serveur : taper l'adresse du journal.
- Zigbee et Matter : les associer dans Home Assistant, ils apparaissent dans Domowa. Les modules Zigbee2MQTT local et Matter de Domowa ne sont pas fournis ici.

## Domowa essai

Seconde application du même dépôt : les versions d'essai, avec ses propres données et son port 8444. Ne démarrer qu'une des deux à la fois.
