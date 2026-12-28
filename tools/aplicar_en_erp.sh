#!/usr/bin/env bash
# =============================================================================
# aplicar_en_erp.sh — Lleva los cambios del diseñador al repositorio del sistema
# principal (ERP), para revisarlos y commitearlos ahí en una rama.
#
#   Archivos NUEVOS:  app/disenador.php, public/disenador_maquinas.php,
#                     public/disenador_pedidos.php, public/integracion/*.php,
#                     sql/disenador_erp.sql, integracion.config.example.php,
#                     .github/workflows/deploy.yml (deploy manual del ERP)
#   Ediciones (aprobadas): views/partials/navbar.php, public/producto_ver.php
#
# Primero prueba que las ediciones encajen; si alguna no encaja no cambia NADA.
# No hace commit ni push.
#
# Uso:  bash tools/aplicar_en_erp.sh /ruta/al/repo-del-erp
# =============================================================================
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
ERP="${1:?Indicá la carpeta del repositorio del ERP}"
ERP="$(cd "$ERP" && pwd)"

[[ -f "$ERP/app/db.php" && -f "$ERP/views/partials/navbar.php" && -f "$ERP/public/producto_ver.php" ]] \
  || { echo "ERROR: $ERP no parece el sistema principal (faltan app/db.php, navbar.php o producto_ver.php)"; exit 1; }
if git -C "$ERP" rev-parse --git-dir >/dev/null 2>&1 && [[ -n "$(git -C "$ERP" status --porcelain)" ]]; then
  echo "ERROR: el repositorio del ERP tiene cambios sin commitear. Commitealos o guardalos antes."; exit 1
fi

echo "== Probando las ediciones"
for p in "$RAIZ"/erp/parches/*.patch; do
  if grep -q "disenador_ficha_render\|disenador_pedidos.php" "$ERP/$(sed -n 's|^+++ b/||p' "$p" | head -1 | cut -f1)" 2>/dev/null; then
    echo "   $(basename "$p"): ya estaba aplicado"; continue
  fi
  patch --dry-run -s -p1 -d "$ERP" < "$p" || { echo "ERROR: $(basename "$p") no encaja con la versión del ERP. Ver DEPLOY.md (ediciones a mano)."; exit 1; }
  echo "   $(basename "$p"): encaja"
done

echo "== Aplicando"
for p in "$RAIZ"/erp/parches/*.patch; do
  f="$ERP/$(sed -n 's|^+++ b/||p' "$p" | head -1 | cut -f1)"
  grep -q "disenador_ficha_render\|disenador_pedidos.php" "$f" 2>/dev/null || patch -s -p1 --no-backup-if-mismatch -d "$ERP" < "$p"
done
mkdir -p "$ERP/public/integracion" "$ERP/sql" "$ERP/.github/workflows"
cp "$RAIZ/erp/app/disenador.php" "$ERP/app/"
cp "$RAIZ/erp/public/disenador_maquinas.php" "$RAIZ/erp/public/disenador_pedidos.php" "$ERP/public/"
cp "$RAIZ"/erp/public/integracion/*.php "$ERP/public/integracion/"
cp "$RAIZ/erp/sql/disenador_erp.sql" "$ERP/sql/"
cp "$RAIZ/erp/integracion.config.example.php" "$ERP/"
cp "$RAIZ/erp/github/deploy-erp.yml" "$ERP/.github/workflows/deploy.yml"

# Que nunca se versionen la configuración ni los archivos subidos.
touch "$ERP/.gitignore"
for l in 'integracion.config.php' 'storage/disenador/'; do
  grep -qxF "$l" "$ERP/.gitignore" || echo "$l" >> "$ERP/.gitignore"
done

PHP="${PHP:-/opt/lampp/bin/php}"
( cd "$ERP" && for f in app/disenador.php public/disenador_maquinas.php public/disenador_pedidos.php public/integracion/*.php views/partials/navbar.php public/producto_ver.php; do
  "$PHP" -l "$f" | grep -v '^No syntax errors' || true
done )
echo
echo "Listo. Revisá los cambios en $ERP (git status / git diff) y commitealos en una rama."
