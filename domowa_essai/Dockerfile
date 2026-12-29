# Image de l'application Home Assistant « Domowa », construite sur l'appareil par le Superviseur (config.yaml sans « image »). Le code vient du dépôt public
# de distribution, à l'étiquette posée par outils/publier-ha.mjs ; signature et contrôle (ia.mjs check) par telecharger.sh : un échec arrête la construction
# et Home Assistant garde la version en place. Dépendances livrées avec le code : aucun npm.
FROM node:22-alpine
RUN apk add --no-cache bash ffmpeg openssl tar tzdata
COPY cle-publique.pem telecharger.sh lancer.sh /domowa/
ARG DOMOWA_ETIQUETTE=v3.0-10-essai1
ARG DOMOWA_DEPOT=https://github.com/indecentAI/domowa-app.git
RUN apk add --no-cache --virtual .telecharger git \
  && bash /domowa/telecharger.sh "$DOMOWA_ETIQUETTE" "$DOMOWA_DEPOT" /domowa/serveur \
  && apk del --no-cache .telecharger
# DOMOWA_PORT_LOCAL : l'écoute locale (127.0.0.1, sans appairage) quitte 8080, souvent pris par une autre application sur le réseau de la machine
ENV DOMOWA_ETIQUETTE=$DOMOWA_ETIQUETTE DOMOWA_GERE_PAR=home_assistant DOMOWA_SERVICE=1 DOMOWA_DONNEES=/data/donnees DOMOWA_PORT_LOCAL=18081
WORKDIR /domowa/serveur
HEALTHCHECK --interval=60s --timeout=10s --start-period=90s --retries=3 CMD wget -q -O /dev/null "http://127.0.0.1:$DOMOWA_PORT_LOCAL/version.js" || exit 1
CMD ["bash", "/domowa/lancer.sh"]
