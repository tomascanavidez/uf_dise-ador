#!/usr/bin/env bash
# =============================================================================
# armar_paquete.sh — Arma en dist/ lo que hay que subir por FTPS (ver DEPLOY.md).
#
#   dist/disenador/app/          → carpeta app/ del diseñador (FUERA de la web)
#   dist/disenador/public_html/  → contenido de la carpeta web del diseñador
#   dist/erp/                    → archivos NUEVOS del sistema principal, con su ruta
#
# No incluye config.php, integracion.config.php, logs, PDFs, caché ni pruebas.
# Uso:  bash tools/armar_paquete.sh
# =============================================================================
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
D="$RAIZ/dist"
rm -rf "$D"; mkdir -p "$D/disenador" "$D/erp"

rsync -a --exclude 'config.php' --exclude 'storage/***' "$RAIZ/app/" "$D/disenador/app/"
for s in logs cache media presupuestos dompdf; do mkdir -p "$D/disenador/app/storage/$s"; done
rsync -a "$RAIZ/public_html/" "$D/disenador/public_html/"

mkdir -p "$D/erp/app" "$D/erp/public/integracion" "$D/erp/sql"
cp "$RAIZ/erp/app/disenador.php" "$D/erp/app/"
cp "$RAIZ/erp/public/disenador_maquinas.php" "$RAIZ/erp/public/disenador_pedidos.php" "$D/erp/public/"
cp "$RAIZ"/erp/public/integracion/*.php "$D/erp/public/integracion/"
cp "$RAIZ/erp/sql/disenador_erp.sql" "$D/erp/sql/"
cp "$RAIZ/erp/integracion.config.example.php" "$D/erp/"
cp -r "$RAIZ/erp/parches" "$D/erp/parches"

# Controles: nada de configuración real ni datos de prueba.
if find "$D" -name 'config.php' -o -name 'integracion.config.php' -o -name '*.log' -o -name '*.pdf' | grep -q .; then
  echo "ERROR: el paquete tiene archivos que no se deben subir"; exit 1
fi
PHP="${PHP:-/opt/lampp/bin/php}"
find "$D" -name '*.php' -not -path '*/vendor/*' -print0 | xargs -0 -n1 "$PHP" -l | grep -v '^No syntax errors' || true

echo "Paquete listo en $D"
du -sh "$D/disenador/app" "$D/disenador/public_html" "$D/erp"
