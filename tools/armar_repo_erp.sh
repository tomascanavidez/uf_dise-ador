#!/usr/bin/env bash
# =============================================================================
# armar_repo_erp.sh — Arma el repositorio del ERP a partir de los archivos
# BAJADOS DEL SERVIDOR (copia exacta de producción).
#
#   main      = lo que hay hoy en producción (sin credenciales ni datos)
#   disenador = main + los cambios del diseñador (tools/aplicar_en_erp.sh)
#
# Deja afuera: .env, integracion.config.php, storage/ (comprobantes, fotos),
# volcados de la base, logs y backups. Si encuentra contraseñas escritas en el
# código, FRENA antes de commitear.
#
# No hace push. Uso:
#   bash tools/armar_repo_erp.sh /carpeta/bajada/del/servidor /carpeta/del/repo-nuevo
# =============================================================================
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
ORIGEN="$(cd "${1:?Indicá la carpeta bajada del servidor}" && pwd)"
DESTINO="${2:?Indicá la carpeta del repositorio nuevo}"
[[ -f "$ORIGEN/app/db.php" && -d "$ORIGEN/public" ]] || { echo "ERROR: $ORIGEN no parece el ERP (faltan app/db.php o public/)"; exit 1; }
[[ ! -e "$DESTINO/.git" ]] || { echo "ERROR: $DESTINO ya es un repositorio"; exit 1; }
mkdir -p "$DESTINO"; DESTINO="$(cd "$DESTINO" && pwd)"

FUERA=(
  '.git' '.env' '.env.*' 'integracion.config.php'
  'storage/***' 'error_log' '*.log' '.well-known'
  '*_fulldb.sql' '*.sql.gz' '*.sql.zip' '*dump*.sql' '*backup*.sql'
  '*.zip' '*.tar' '*.tar.gz' '*.rar' '.ftp-deploy-sync-state.json'
)
args=(); for p in "${FUERA[@]}"; do args+=(--exclude "$p"); done

echo "== Copiando producción → $DESTINO"
rsync -a "${args[@]}" "$ORIGEN/" "$DESTINO/"
# Las carpetas de storage se conservan vacías (con su .htaccess si lo tenían).
if [[ -d "$ORIGEN/storage" ]]; then
  while read -r d; do
    mkdir -p "$DESTINO/$d"
    if [[ -f "$ORIGEN/$d/.htaccess" ]]; then cp "$ORIGEN/$d/.htaccess" "$DESTINO/$d/"; fi
  done < <(cd "$ORIGEN" && find storage -type d)
fi

cat >> "$DESTINO/.gitignore" <<'EOF'

# --- Nunca versionar (credenciales, datos y archivos subidos) ---
.env
.env.*
!.env.example
integracion.config.php
storage/**
!storage/**/
!storage/**/.htaccess
error_log
*.log
*_fulldb.sql
*.sql.gz
*.zip
EOF

echo "== Buscando credenciales escritas en el código"
SOSPECHAS="$(grep -rnIE --include='*.php' \
  "(getenv\('DB_PASS'\)\s*\?:\s*'[^']+')|(\\\$(pass|password|clave)\s*=\s*'[^']{6,}')|(DB_PASS\s*=\s*[^[:space:]]+)" \
  "$DESTINO" | grep -v '/vendor/' || true)"
VOLCADOS="$(find "$DESTINO" -name '*.sql' -size +2M || true)"
if [[ -n "$SOSPECHAS" || -n "$VOLCADOS" ]]; then
  [[ -n "$SOSPECHAS" ]] && { echo "Posibles contraseñas en el código:"; echo "$SOSPECHAS" | sed -E "s/'[^']{6,}'/'***'/g"; }
  [[ -n "$VOLCADOS" ]] && { echo "Archivos .sql grandes (¿volcados con datos?):"; echo "$VOLCADOS"; }
  echo
  echo "FRENADO: no se commiteó nada. Resolvé esto antes de seguir (el repositorio es público)."
  exit 2
fi

echo "== Commit de producción en main"
cd "$DESTINO"
git init -q -b main
git add -A
git commit -q -m "ERP: copia de producción" -m "Archivos bajados del servidor, sin credenciales, storage ni volcados de la base."

echo "== Rama disenador con los cambios del diseñador"
git switch -q -c disenador
bash "$RAIZ/tools/aplicar_en_erp.sh" "$DESTINO"
git add -A
git commit -q -F - <<'EOF'
Integración con el diseñador de gimnasios

- Tablas nuevas (sql/disenador_erp.sql): medidas de máquinas y pedidos web.
- Diseñador web → Pedidos web (bandeja para aceptar presupuestos) y Medidas de máquinas.
- Bloque de medidas, foto y modelo 3D en la ficha del producto terminado.
- API /integracion para el diseñador (catálogo, archivos, pedidos) con token.
- Deploy manual por FTPS con GitHub Actions.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
git switch -q main
echo
git log --oneline --all
echo "Listo en $DESTINO (sin push)."
