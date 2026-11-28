#!/data/data/com.termux/files/usr/bin/bash
# @zone socle | Arrete le serveur (surveillant.pid puis server.pid, V2.3 etape relance) et libere le verrou de veille. V1.8 : se place dans son propre dossier (lien suivi) ; hors de Termux (Linux) : bash stop.sh.
D=$(cd "$(dirname "$(readlink -f "$0")")" && pwd) && cd "$D" || exit 1
# V2.3 etape relance : le surveillant d'abord (il ne relance plus), puis Node ; server.pid seul (serveur lance par un ancien start.sh, ou un service) : Node seul
if [ -f surveillant.pid ]; then kill "$(cat surveillant.pid)" 2>/dev/null; rm -f surveillant.pid; fi
if [ -f server.pid ]; then
  P=$(cat server.pid); kill "$P" 2>/dev/null
  for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$P" 2>/dev/null || break; sleep 0.3; done # fin de Node attendue (3 s au plus) : start.sh qui suit trouve le port libre
  rm -f server.pid
fi
command -v termux-wake-unlock > /dev/null 2>&1 && termux-wake-unlock
echo "Serveur arrêté."
