#!/bin/bash
# @zone distribution outils | Application Home Assistant : construit l'image d'un dossier prepare (outils/publier-ha.mjs), comme le Superviseur (dossier de l'application pour contexte, BUILD_ARCH et BUILD_VERSION), la demarre sur le reseau de la machine avec un /data vide, puis verifie : adresse et code dans le journal, acces HTTPS ferme sans code, appairage Admin, version, arret propre, second demarrage avec l'appareil garde, code Admin de secours. Docker necessaire, jamais sur la tablette ; lance par publier.yml avant l'envoi a Home Assistant et par banc/essais-ha-app.sh (IMAGE=1).
# Usage : bash outils/essai-image-ha.sh <dossier prepare> [depot du code, si ce n'est pas le depot public] ; HA_ADRESSE=<IPv4 privee> : machine dont l'adresse n'est pas privee (option « adresse » au lieu de la recherche)
set -u
A=${1:?dossier prepare}; DEPOT=${2:-}
T=$(mktemp -d); N=domowa-essai-image-$$; IMG=domowa-essai-image:$$
fin() { docker rm -f "$N" > /dev/null 2>&1; docker image rm "$IMG" > /dev/null 2>&1; docker run --rm -v "$T:/t" --entrypoint sh node:22-alpine -c 'rm -rf /t/data' > /dev/null 2>&1; rm -rf "$T"; }
trap fin EXIT
stop() { echo "ECHEC image Home Assistant : $*"; docker logs "$N" 2>&1 | sed -E 's/[0-9]{4} [0-9]{4}   /**** ****   /' | tail -25; exit 1; }
V=$(sed -n 's/^version: "\(.*\)"$/\1/p' "$A/config.yaml"); PORT=$(sed -n 's/^  port: \([0-9]*\)$/\1/p' "$A/config.yaml")
[ -n "$V" ] && [ -n "$PORT" ] || stop "config.yaml sans version ou sans port"
case "$(uname -m)" in aarch64|arm64) AR=aarch64 ;; *) AR=amd64 ;; esac
docker build -q --network host --build-arg BUILD_ARCH=$AR --build-arg BUILD_VERSION="$V" ${DEPOT:+--build-arg DOMOWA_DEPOT="$DEPOT"} -t "$IMG" "$A" > "$T/construction.txt" 2>&1 || { tail -30 "$T/construction.txt"; stop "construction"; }
mkdir -p "$T/data"
lancer() { # lancer <port> <code_admin> <ligne attendue> : /data/options.json comme le Superviseur, puis attente du code ou de la ligne des appareils autorises
  docker rm -f "$N" > /dev/null 2>&1; echo "{${HA_ADRESSE:+\"adresse\": \"$HA_ADRESSE\", }\"port\": $1, \"code_admin\": $2}" > "$T/data/options.json"
  docker run -d --init --network host --name "$N" -v "$T/data:/data" "$IMG" > /dev/null || stop "demarrage"
  for i in $(seq 1 60); do sleep 2; docker logs "$N" > "$T/journal.txt" 2>&1; grep -qE "$3" "$T/journal.txt" && return 0; [ "$(docker inspect -f '{{.State.Running}}' "$N")" = true ] || break; done
  stop "journal sans « $3 »"
}
code() { sed -n "s/^Code d'appairage : \([0-9]*\) \([0-9]*\) .*/\1\2/p" "$T/journal.txt" | tail -1; }
lancer $PORT false "Appareils déjà autorisés : 0"
URL=$(sed -n "s/^Sur l'appareil à autoriser, ouvrir : //p" "$T/journal.txt" | tail -1); C=$(code)
echo "$URL" | grep -qE "^https://[0-9.]+:$PORT$" && [ ${#C} = 8 ] || stop "adresse ou code absent du journal"
q() { curl -s -k --max-time 15 -b "$T/cookies" -c "$T/cookies" "$@"; }
admin() { q "$URL/api/clients" | grep -q '"moi":{"role":"admin"}'; } # role de cet appareil (GET /api/status : 409 sans hub)
[ "$(q -o /dev/null -w '%{http_code}' "$URL/api/devices")" = 401 ] || stop "donnees servies sans appairage"
q -H "Origin: $URL" -H 'X-Requested-With: tablette' -H 'Content-Type: application/json' -d "{\"code\": \"$C\", \"nom\": \"Essai\"}" "$URL/api/appairage" | grep -q '"ok":true' || stop "appairage refuse"
admin || stop "le premier appareil n'est pas Admin"
M=$(q "$URL/api/maj"); echo "$M" | grep -q '"gere_par":"home_assistant"' && echo "$M" | grep -q '"revision":[0-9]' || stop "version installee inconnue"
q "$URL/api/serveur/etat" | grep -q '"par":"service"' || stop "redemarrage depuis Domowa impossible"
docker exec "$N" sh -c 'which ffmpeg ffprobe openssl tar > /dev/null && [ "$(stat -c %a /data/donnees)" = 700 ] && ! grep -q "Code d.appairage" server.log' || stop "outils, droits de /data/donnees ou code dans server.log"
q -H "Origin: $URL" -H 'X-Requested-With: tablette' -H 'Content-Type: application/json' -d '{"confirm": true}' "$URL/api/serveur/redemarrer" | grep -q '"ok":true' || stop "redemarrage demande refuse"
for i in $(seq 1 30); do sleep 2; docker logs "$N" 2>&1 | grep -q 'serveur relancé' && admin && break; [ $i = 30 ] && stop "serveur non relance apres un redemarrage demande"; done
D0=$(date +%s); docker stop -t 20 "$N" > /dev/null; [ $(($(date +%s) - D0)) -lt 15 ] && [ "$(docker inspect -f '{{.State.ExitCode}}' "$N")" = 0 ] || stop "arret lent ou en erreur"
lancer $PORT false "1 appareil\(s\) autorisé"
admin || stop "appareil autorise perdu apres un nouveau conteneur"
lancer $PORT true "Rôle de l'appareil : Admin"
lancer 80 false "Option « port » refusée"
echo "Image Home Assistant $V ($AR) : construction, démarrage, appairage, redémarrage et arrêt OK."
# FIN
