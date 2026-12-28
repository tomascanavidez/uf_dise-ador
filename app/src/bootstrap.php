<?php
/**
 * Punto de arranque común (web y consola). Compatible con PHP 7.4+.
 */

define('APP_DIR', dirname(__DIR__));
// Fotos y modelos que se bajan del sistema principal (se sirven por api/media/).
define('MEDIA_DIR', APP_DIR . '/storage/media');

function config(?string $clave = null) {
    static $cfg = null;
    if ($cfg === null) {
        $file = APP_DIR . '/config.php';
        if (!is_readable($file)) {
            http_response_code(503);
            exit("Falta app/config.php (copiar config.example.php).\n");
        }
        $cfg = require $file;
    }
    if ($clave === null) return $cfg;
    $v = $cfg;
    foreach (explode('.', $clave) as $k) {
        if (!is_array($v) || !array_key_exists($k, $v)) return null;
        $v = $v[$k];
    }
    return $v;
}

// Carpetas de trabajo (por FTP es fácil que no se suban vacías).
foreach (['logs', 'cache', 'media', 'presupuestos', 'dompdf'] as $d) {
    if (!is_dir(APP_DIR . '/storage/' . $d)) @mkdir(APP_DIR . '/storage/' . $d, 0775, true);
}

date_default_timezone_set(config('app.zona_horaria') ?: 'America/Argentina/Buenos_Aires');
ini_set('display_errors', config('app.debug') ? '1' : '0');
ini_set('log_errors', '1');
ini_set('error_log', APP_DIR . '/storage/logs/php.log');
error_reporting(E_ALL);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/util.php';
require_once __DIR__ . '/erp.php';
require_once __DIR__ . '/catalogo.php';
require_once __DIR__ . '/limites.php';
require_once __DIR__ . '/planos.php';
require_once __DIR__ . '/presupuestos.php';
require_once __DIR__ . '/diagnostico.php';
