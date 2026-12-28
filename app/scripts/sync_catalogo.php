<?php
/**
 * Vuelve a leer ya el catálogo del sistema principal (sin esperar los segundos de
 * erp.cache_segundos). No hace falta programarlo: el diseñador lee el catálogo en vivo.
 * Sirve para comprobar la conexión con el sistema principal.
 *
 * Consola:  php app/scripts/sync_catalogo.php
 * Sale con código 1 si falla.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

require __DIR__ . '/../src/bootstrap.php';

$r = sincronizar_catalogo('consola');
if (empty($r['ok'])) {
    fwrite(STDERR, 'ERROR: ' . ($r['error'] ?? 'desconocido') . PHP_EOL);
    exit(1);
}
printf("OK: %d máquinas leídas del sistema principal\n", $r['total']);
