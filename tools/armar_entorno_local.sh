#!/usr/bin/env bash
# =============================================================================
# armar_entorno_local.sh — Arma el entorno de prueba en XAMPP sin tocar
# referencia/ ni ninguna base existente.
#
#   erp_local/        copia de referencia/ + archivos nuevos (erp/) + parches
#   ufg_erp_local     base del sistema principal (dump real + migraciones)
#   ufg_disenador     base propia del diseñador
#
# Uso:  bash tools/armar_entorno_local.sh            (conserva las bases si existen)
#       bash tools/armar_entorno_local.sh --reset-db (las vuelve a crear desde cero)
# =============================================================================
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
REF="$RAIZ/referencia"
ERP="$RAIZ/erp_local"
PHP="${PHP:-/opt/lampp/bin/php}"
MYSQL="${MYSQL:-/opt/lampp/bin/mysql} -u root"
DB_ERP=ufg_erp_local
DB_APP=ufg_disenador
# Usuario MySQL local con contraseña: el db.php del sistema principal usa la
# contraseña de producción si DB_PASS llega vacía.
DB_USER=ufg_local
DB_PASS=ufg_local_2026
# Ruta web de la carpeta del proyecto dentro de htdocs.
WEB_BASE="/dev/ufgest-3d"
RESET=0; [[ "${1:-}" == "--reset-db" ]] && RESET=1

token() { "$PHP" -r 'echo bin2hex(random_bytes(32));'; }
existe_db() { $MYSQL -N -e "SHOW DATABASES LIKE '$1'" | grep -q "$1"; }

echo "== 1. Copia del sistema principal en erp_local/"
mkdir -p "$ERP"
rsync -a --delete \
  --exclude '.git' --exclude '*_fulldb.sql' \
  --exclude 'storage/comprobantes/*' --exclude 'storage/comprobantes_pedidos/*' --exclude 'storage/vouchers/*' \
  --exclude 'storage/disenador' --exclude 'integracion.config.php' --exclude '.htaccess.local' \
  "$REF/" "$ERP/"
cp -r "$RAIZ/erp/app/." "$ERP/app/"
cp -r "$RAIZ/erp/public/." "$ERP/public/"
for p in "$RAIZ"/erp/parches/*.patch; do
  echo "   parche $(basename "$p")"
  patch -s -p1 -d "$ERP" < "$p"
done

echo "== 2a. Usuario MySQL local ($DB_USER)"
$MYSQL -e "CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASS';
  CREATE USER IF NOT EXISTS '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$DB_PASS';
  GRANT ALL ON \`$DB_ERP\`.* TO '$DB_USER'@'localhost'; GRANT ALL ON \`$DB_APP\`.* TO '$DB_USER'@'localhost';
  GRANT ALL ON \`$DB_ERP\`.* TO '$DB_USER'@'127.0.0.1'; GRANT ALL ON \`$DB_APP\`.* TO '$DB_USER'@'127.0.0.1';"

echo "== 2. Base del sistema principal ($DB_ERP)"
if [[ $RESET == 1 ]] || ! existe_db $DB_ERP; then
  $MYSQL -e "DROP DATABASE IF EXISTS $DB_ERP; CREATE DATABASE $DB_ERP CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
  # MariaDB local no conoce la intercalación de MySQL 8: se reemplaza al vuelo.
  sed 's/utf8mb4_0900_ai_ci/utf8mb4_unicode_ci/g' "$REF/a0011086_erp_mvp_fulldb.sql" | $MYSQL $DB_ERP
  $MYSQL $DB_ERP < "$REF/migracion_hosting_2026.sql" > /dev/null
  $MYSQL $DB_ERP -e "ALTER TABLE orders MODIFY COLUMN estado ENUM('PRESUPUESTO','BORRADOR','CONFIRMADO','EN_PRODUCCION','LISTO_ENTREGA','ENTREGADO','CERRADO') NOT NULL DEFAULT 'BORRADOR'"
  # Usuario de prueba SOLO en la base local.
  HASH=$("$PHP" -r 'echo password_hash("prueba123", PASSWORD_DEFAULT);')
  $MYSQL $DB_ERP -e "INSERT INTO users (nombre,email,pass_hash,rol_id,activo,role) VALUES ('Prueba local','prueba@local.test','$HASH',1,1,'ADMIN')"
fi
$MYSQL $DB_ERP < "$RAIZ/erp/sql/disenador_erp.sql"

echo "== 3. Base del diseñador ($DB_APP)"
if [[ $RESET == 1 ]] || ! existe_db $DB_APP; then
  $MYSQL -e "DROP DATABASE IF EXISTS $DB_APP; CREATE DATABASE $DB_APP CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
fi
$MYSQL $DB_APP < "$RAIZ/app/sql/schema.sql"

echo "== 4. Configuración local"
IP=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}')
IP=${IP:-127.0.0.1}
if [[ ! -f "$RAIZ/app/config.php" ]]; then
  T_INTEG=$(token); T_SYNC=$(token)
  sed -e "s|CAMBIAR_TOKEN_INTEGRACION|$T_INTEG|" -e "s|CAMBIAR_TOKEN_SYNC|$T_SYNC|" \
      -e "s|'name' => 'NOMBRE_BASE'|'name' => '$DB_APP'|" -e "s|'user' => 'USUARIO'|'user' => '$DB_USER'|" \
      -e "s|'pass' => 'CLAVE'|'pass' => '$DB_PASS'|" \
      -e "s|https://ERP.EJEMPLO.COM/integracion|http://127.0.0.1$WEB_BASE/erp_local/public/integracion|" \
      -e "s|'debug' => false|'debug' => true|" \
      "$RAIZ/app/config.example.php" > "$RAIZ/app/config.php"
  echo "   creado app/config.php"
fi
T_INTEG=$("$PHP" -r '$c=require $argv[1]; echo $c["erp"]["token"];' "$RAIZ/app/config.php")
T_SYNC=$("$PHP" -r '$c=require $argv[1]; echo $c["sync_token"];' "$RAIZ/app/config.php")
cat > "$ERP/integracion.config.php" <<PHPCFG
<?php
// Generado por tools/armar_entorno_local.sh — SOLO para desarrollo local.
return [
    'token' => '$T_INTEG',
    'permitir_http_local' => true,
    'app_sync_url'   => 'http://127.0.0.1$WEB_BASE/public_html/api/sync',
    'app_sync_token' => '$T_SYNC',
    'app_url' => 'http://$IP$WEB_BASE/public_html/',
];
PHPCFG
# El db.php del sistema principal lee getenv(): se le pasan las credenciales
# locales por Apache para que no use las de producción escritas en el código.
cat >> "$ERP/.htaccess" <<HTA

# --- Agregado por tools/armar_entorno_local.sh (solo local) ---
SetEnv DB_HOST localhost
SetEnv DB_NAME $DB_ERP
SetEnv DB_USER $DB_USER
SetEnv DB_PASS $DB_PASS
HTA
mkdir -p "$ERP/storage/disenador"
chmod -R a+rwX "$ERP/storage" "$RAIZ/app/storage" 2>/dev/null || true

echo
echo "Listo."
echo "  Diseñador:          http://$IP$WEB_BASE/public_html/"
echo "  Sistema principal:  http://localhost$WEB_BASE/erp_local/public/login.php  (prueba@local.test / prueba123)"
echo "  Probar conexión:    $PHP $RAIZ/app/scripts/sync_catalogo.php"
