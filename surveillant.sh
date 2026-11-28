#!/data/data/com.termux/files/usr/bin/bash
# @zone socle | Surveillant du serveur (V2.3 etape relance) : lance node server.mjs, ecrit son pid dans server.pid (lu par stop.sh, maj.sh, modules/maj.mjs), attend sa fin et le relance 5 s apres s'il s'arrete sans que l'arret ait ete demande (Android, plantage, memoire). 5 relances au plus en 10 minutes, puis arret journalise. Lance par start.sh (nohup, pid dans surveillant.pid), arrete par stop.sh avant Node ; jamais sous un service (DOMOWA_SERVICE=1 : le service relance). Hors de Termux (Linux) : bash surveillant.sh. Journal : server.log (sortie de start.sh), sans adresse ni secret.
D=$(cd "$(dirname "$(readlink -f "$0")")" && pwd) && cd "$D" || exit 1
MAX=5 FENETRE=600 DELAI=${DOMOWA_RELANCE_DELAI:-5} # DOMOWA_RELANCE_DELAI : delai avant relance (s), pose par le banc seulement
NODE_PID= ARRET= RELANCES=()
journal() { echo "$(date -u +%Y-%m-%dT%H:%M:%S.000Z) surveillant : $*"; }
# Arret demande (stop.sh : TERM au surveillant d'abord) : Node arrete, aucune relance
arreter() { ARRET=1; [ -n "$NODE_PID" ] && kill "$NODE_PID" 2> /dev/null; }
trap arreter TERM INT HUP
while :; do
  node server.mjs &
  NODE_PID=$!
  echo "$NODE_PID" > server.pid
  wait "$NODE_PID"; CODE=$?
  # wait interrompu par le signal d'arret (trap) : attendre la vraie fin de Node
  while kill -0 "$NODE_PID" 2> /dev/null; do wait "$NODE_PID"; CODE=$?; done
  NODE_PID=
  [ -n "$ARRET" ] && exit 0
  # Retour a une version sans surveillant (./maj.sh retour) : ce script n'existe plus, l'ancien start.sh lance le serveur
  [ -f "$D/surveillant.sh" ] || { journal "arret du serveur (code de sortie $CODE) : version sans surveillant installee, pas de relance"; rm -f surveillant.pid; exit 0; }
  MAINTENANT=$(date +%s) GARDE=()
  for t in "${RELANCES[@]}"; do [ $((MAINTENANT - t)) -lt $FENETRE ] && GARDE+=("$t"); done
  RELANCES=("${GARDE[@]}")
  if [ ${#RELANCES[@]} -ge $MAX ]; then
    journal "relances arrêtées : $MAX arrêts en 10 min, voir plus haut (dernier code de sortie $CODE) ; relancer par ./start.sh"
    rm -f surveillant.pid server.pid
    exit 1
  fi
  sleep "$DELAI" & ATTENTE=$!; wait $ATTENTE # interrompu par stop.sh pendant l'attente
  [ -n "$ARRET" ] && { kill $ATTENTE 2> /dev/null; exit 0; }
  RELANCES+=("$(date +%s)")
  journal "serveur relancé (code de sortie $CODE, relance ${#RELANCES[@]}/$MAX)"
done
# FIN
