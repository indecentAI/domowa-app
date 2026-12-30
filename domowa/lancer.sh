#!/bin/bash
# @zone distribution | Application Home Assistant, demarrage du conteneur : options (/data/options.json), mode distant sur l'adresse du reseau local (scripts/serveur.mjs auto), sauvegarde des reglages, premier code d'appairage dans le journal de l'application, puis surveillant.sh (relance apres un redemarrage demande dans Domowa ou un arret imprevu). Tout ce qui dure est dans /data : donnees/ et sauvegardes/.
# Le code d'appairage va dans le seul journal de l'application Home Assistant (sortie du conteneur, lu par un administrateur de Home Assistant), jamais dans server.log.
set -u
OPTIONS=${DOMOWA_OPTIONS:-/data/options.json}; SAUV=$(dirname "$DOMOWA_DONNEES")/sauvegardes
cd "${DOMOWA_CODE:-/domowa/serveur}" || exit 1
option() { node -e 'let o = {}; try { o = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); } catch { /* options absentes */ } const v = o[process.argv[2]]; console.log(v === undefined || v === null ? "" : String(v).trim());' "$OPTIONS" "$1"; }
ADRESSE=$(option adresse); PORT=$(option port); CODE=$(option code_admin)
umask 077
mkdir -p "$DOMOWA_DONNEES" "$SAUV" && chmod 700 "$DOMOWA_DONNEES" "$SAUV" || exit 1
[ -L sauvegardes ] || { rm -rf sauvegardes; ln -s "$SAUV" sauvegardes; }
rm -f server.pid surveillant.pid
echo "Domowa ${DOMOWA_ETIQUETTE:-} : démarrage."
# Reseau pas encore pret au demarrage de la machine : 10 essais en 1 min ; ensuite la derniere adresse connue (le serveur reessaie toutes les 30 s), sinon arret.
for i in 1 2 3 4 5 6 7 8 9 10; do
  node scripts/serveur.mjs auto "$ADRESSE" "$PORT"; R=$?
  [ $R = 0 ] && break
  [ $R = 2 ] && exit 1 # option refusee : le message dit laquelle
  sleep "${DOMOWA_ATTENTE_RESEAU:-6}"
done
[ $R = 0 ] || [ -f "$DOMOWA_DONNEES/serveur.json" ] || { echo "Aucune adresse du réseau local : renseigner l'option « adresse », puis redémarrer l'application."; exit 1; }
bash sauvegarde.sh > /dev/null 2>&1
exec 3>&1
(
  if [ "$CODE" = true ]; then A=admin; else A=seul; fi
  for i in $(seq 1 45); do
    sleep 2
    T=$(node scripts/appairage.mjs $A 2>&1) && { printf '\n%s\n\n' "$T" >&3; exit; }
  done
  printf 'Code d'"'"'appairage impossible : %s\n' "$T" >&3
) &
exec > >(tee -a server.log) 2>&1
exec bash surveillant.sh
# FIN
