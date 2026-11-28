#!/data/data/com.termux/files/usr/bin/bash
# @zone socle | Demarre le serveur (sauvegarde des donnees, nohup, attente) et ouvre Chrome. V2.3 etape relance : par surveillant.sh (relance apres un arret non demande ; pid dans surveillant.pid), sauf sous un service (DOMOWA_SERVICE=1 : node directement) ; surveillant deja en marche : rien de lance. V1.8 : se place dans son propre dossier (lien suivi), Termux detecte (verrou de veille, ouverture de Chrome) ; hors de Termux (Linux) : bash start.sh.
D=$(cd "$(dirname "$(readlink -f "$0")")" && pwd) && cd "$D" || exit 1
command -v termux-wake-lock > /dev/null 2>&1 && termux-wake-lock
# V2.3 etape relance : surveillant en marche (pid de surveillant.pid, ligne de commande verifiee quand /proc la donne) ; il relance le serveur lui-meme
surveille() { [ -f surveillant.pid ] || return 1; local p; p=$(cat surveillant.pid); kill -0 "$p" 2> /dev/null || return 1; [ -r "/proc/$p/cmdline" ] || return 0; grep -q surveillant "/proc/$p/cmdline"; }
if ! curl -s -o /dev/null --max-time 2 http://127.0.0.1:8080/ ; then
  if [ -n "${DOMOWA_SERVICE:-}" ]; then # service (systemd, conteneur) : pas de surveillant, le service relance
    bash "$D/sauvegarde.sh" > /dev/null 2>&1
    nohup node server.mjs >> server.log 2>&1 < /dev/null &
    echo $! > server.pid
  elif ! surveille; then
    bash "$D/sauvegarde.sh" > /dev/null 2>&1
    nohup bash "$D/surveillant.sh" >> server.log 2>&1 < /dev/null & # il lance Node et ecrit server.pid
    echo $! > surveillant.pid
  fi
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    sleep 1
    curl -s -o /dev/null --max-time 2 http://127.0.0.1:8080/ && break
  done
fi
# V1.8 : redemarrage par une mise a jour lancee depuis l'application (MAJ_DEPUIS_APPLICATION) : la page est deja ouverte, pas de nouvel onglet
# V1.9 : DOMOWA_SANS_NAVIGATEUR=1 (lance par l'APK ou par Termux:Boot) : pas d'onglet non plus
if [ -n "${MAJ_DEPUIS_APPLICATION:-}" ] || [ -n "${DOMOWA_SANS_NAVIGATEUR:-}" ]; then :; elif command -v termux-open-url > /dev/null 2>&1; then termux-open-url http://127.0.0.1:8080/; else echo "Serveur : http://127.0.0.1:8080/"; fi
