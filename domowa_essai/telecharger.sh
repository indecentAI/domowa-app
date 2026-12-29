#!/bin/bash
# @zone distribution | Application Home Assistant, construction de l'image (Dockerfile) : code du depot public a l'etiquette donnee, signature verifiee avec la cle livree a cote (meme signature que maj.sh et installer.sh : « signature: <base64> » du message de l'etiquette, texte « <etiquette> <commit> »), node outils/ia.mjs check, .git retire. Echec : code non nul, la construction s'arrete. Usage : telecharger.sh <etiquette> <depot> <dossier>
set -u
T=${1:?etiquette}; DEPOT=${2:?depot}; DEST=${3:?dossier}; ICI=$(cd "$(dirname "$0")" && pwd)
stop() { echo "ECHEC : $*"; exit 1; }
echo "$T" | grep -qE '^v[0-9]+\.[0-9]+-[0-9]+(-essai[0-9]+)?$' || stop "etiquette invalide : $T"
export GIT_TERMINAL_PROMPT=0
git -c advice.detachedHead=false clone -q --depth 1 --branch "$T" "$DEPOT" "$DEST" || stop "depot public injoignable, ou version $T absente"
C=$(git -C "$DEST" rev-parse "$T^{commit}") && [ "$C" = "$(git -C "$DEST" rev-parse HEAD)" ] || stop "version $T illisible"
D=$(mktemp -d) || stop "dossier temporaire"
git -C "$DEST" tag -l --format='%(contents)' "$T" | sed -n 's/^signature: //p' | head -1 | openssl base64 -d -A > "$D/sig" 2> /dev/null
printf '%s %s\n' "$T" "$C" > "$D/msg"
[ -s "$D/sig" ] && openssl dgst -sha256 -verify "$ICI/cle-publique.pem" -signature "$D/sig" "$D/msg" > /dev/null 2>&1 || stop "signature de la version $T invalide : version refusee"
(cd "$DEST" && node outils/ia.mjs check) || stop "la version $T ne passe pas le controle"
rm -rf "$D" "$DEST/.git" "$DEST/donnees"
echo "Domowa $T : signature et controle OK."
# FIN
