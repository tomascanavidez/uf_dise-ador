<?php
/**
 * Diagnóstico de la instalación, para cuando algo falla en el hosting y no hay SSH.
 * Se abre en el navegador:  https://SUBDOMINIO/api/diagnostico?token=TOKEN_SYNC
 * Muestra texto plano. Nunca muestra contraseñas ni tokens.
 */
function diagnostico_texto(): string {
    $l = [];
    $ok = function ($c, $m) use (&$l) { $l[] = ($c ? '[OK]    ' : '[FALLA] ') . $m; };
    $l[] = 'Diagnóstico del diseñador · ' . date('d/m/Y H:i:s');
    $l[] = '';
    $l[] = '--- Servidor';
    $l[] = 'PHP ' . PHP_VERSION;
    $l[] = 'Carpeta app/ (para buscarla en el FTP): ' . APP_DIR;
    foreach (['pdo_mysql', 'mbstring', 'curl', 'dom', 'gd', 'json'] as $x) $ok(extension_loaded($x), "extensión $x");

    $l[] = '';
    $l[] = '--- Configuración (app/config.php)';
    $c = config('db') ?: [];
    $l[] = 'Base: host=' . ($c['host'] ?? '?') . ' · base=' . ($c['name'] ?? '?') . ' · usuario=' . ($c['user'] ?? '?') . ' · clave=' . (empty($c['pass']) ? 'VACÍA' : 'cargada');
    $ok(config('app.debug') === false, "app.debug = false");
    $l[] = 'app.url = ' . (config('app.url') ?: '(vacío: se deduce de la dirección)');
    $l[] = 'erp.url = ' . (config('erp.url') ?: '(vacío)');

    $l[] = '';
    $l[] = '--- Base de datos del diseñador';
    try {
        $pdo = db();
        $ok(true, 'conecta');
        $tablas = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        foreach (['limites', 'planos', 'pedidos'] as $t) $ok(in_array($t, $tablas, true), "tabla $t" . (in_array($t, $tablas, true) ? '' : ' (ejecutar app/sql/schema.sql en ESTA base)'));
        if (in_array('planos', $tablas, true)) $l[] = 'planos guardados: ' . (int)$pdo->query('SELECT COUNT(*) FROM planos')->fetchColumn();
    } catch (Throwable $e) {
        $ok(false, 'no conecta: ' . $e->getMessage());
    }

    $l[] = '';
    $l[] = '--- Carpetas de trabajo (tienen que poder escribirse)';
    foreach (['logs', 'cache', 'media', 'presupuestos', 'dompdf'] as $d) {
        $p = APP_DIR . '/storage/' . $d;
        $ok(is_dir($p) && is_writable($p), "storage/$d");
    }

    $l[] = '';
    $l[] = '--- Sistema principal (ERP)';
    try {
        $cat = catalogo_erp(0);
        $ok(!$cat['desde_cache'], 'responde: ' . count($cat['maquinas']) . ' máquinas' . ($cat['desde_cache'] ? ' (de la última respuesta guardada: el ERP no respondió ahora)' : ''));
    } catch (Throwable $e) {
        $ok(false, $e->getMessage());
    }
    $ok(is_file(APP_DIR . '/vendor/autoload.php'), 'librería del PDF (vendor/)');

    foreach (['app.log', 'php.log'] as $f) {
        $l[] = '';
        $l[] = "--- Últimas líneas de storage/logs/$f";
        $p = APP_DIR . '/storage/logs/' . $f;
        if (!is_readable($p)) { $l[] = '(no existe todavía)'; continue; }
        $lineas = array_slice(file($p, FILE_IGNORE_NEW_LINES) ?: [], -25);
        foreach ($lineas as $x) $l[] = mb_substr($x, 0, 600);
    }
    return implode("\n", $l) . "\n";
}
