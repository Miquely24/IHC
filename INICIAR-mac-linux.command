#!/bin/sh
# Doble clic en macOS (o ejecutar en Linux) para iniciar la tienda
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "No se encontró Node.js. Instala la versión LTS desde https://nodejs.org y vuelve a intentarlo."
  open https://nodejs.org 2>/dev/null || xdg-open https://nodejs.org 2>/dev/null
  read -r _; exit 1
fi
echo "Otaku Gacha iniciando... no cierres esta ventana."
( sleep 2; open http://localhost:3000 2>/dev/null || xdg-open http://localhost:3000 2>/dev/null ) &
node --no-warnings server.js
