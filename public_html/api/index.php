<?php
/**
 * API JSON del diseñador. Un solo punto de entrada: api/<ruta>.
 *
 *   GET  api/sesion     token CSRF y configuración pública
 *   GET  api/catalogo   máquinas activas (?q=, ?categoria=), leídas en vivo del sistema principal
 *   GET  api/media/{n}  foto o modelo de una máquina (se baja del sistema principal la primera vez)
 *   GET  api/diagnostico?token=  estado de la instalación (token = sync_token), texto plano
 *   GET  api/reenviar?token=     reintentar pedidos que no llegaron al ERP (para el cron; token = sync_token)
 *   POST api/sync     volver a leer el catálogo ya (cabecera X-Sync-Token, la usa el sistema principal)
 *   POST api/planos             crear plano → {token, version}
 *   GET  api/planos/{token}     leer plano
 *   PUT  api/planos/{token}     guardar plano (exige la versión actual; 409 si cambió)
 *   POST api/cotizar            {token, factura} → ítems y totales calculados acá
 *   POST api/pedidos            crear el pedido de presupuesto (idempotente por 'clave')
 *   GET  api/presupuesto/{tok}  PDF del presupuesto
 */
require (require __DIR__ . '/../_app.php') . '/src/bootstrap.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

$ruta = trim((string)($_GET['r'] ?? ''), '/');
$metodo = $_SERVER['REQUEST_METHOD'];

try {
    switch (true) {
        case $ruta === 'sesion' && $metodo === 'GET':
            header('Cache-Control: no-store');
            json_responder([
                'csrf'    => csrf_token(),
                'empresa' => config('empresa.nombre'),
                'iva_pct' => (float)config('presupuesto.iva_pct'),
            ]);

        case $ruta === 'catalogo' && $metodo === 'GET':
            $q = mb_substr(trim((string)($_GET['q'] ?? '')), 0, 80);
            $cat = mb_substr(trim((string)($_GET['categoria'] ?? '')), 0, 60);
            $etag = '"' . catalogo_version() . ($q . $cat !== '' ? '-' . substr(sha1($q . '|' . $cat), 0, 8) : '') . '"';
            header('ETag: ' . $etag);
            header('Cache-Control: no-cache');
            if (trim($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) { http_response_code(304); exit; }
            json_responder(['version' => trim($etag, '"'), 'maquinas' => catalogo_listar($q, $cat)]);

        case (bool)preg_match('~^media/([a-z0-9.-]{1,80})$~', $ruta, $m) && $metodo === 'GET':
            $f = catalogo_media($m[1]);
            if (!$f) throw new ErrorCliente('Archivo inexistente.', 404);
            header('Content-Type: ' . (substr($f, -4) === '.glb' ? 'model/gltf-binary' : 'image/jpeg'));
            header('Content-Length: ' . filesize($f));
            // El nombre cambia con cada archivo nuevo: se puede guardar para siempre.
            header('Cache-Control: public, max-age=31536000, immutable');
            readfile($f);
            exit;

        case $ruta === 'diagnostico' && $metodo === 'GET':
            // Para revisar la instalación sin SSH. Exige el token de sincronización.
            header('Cache-Control: no-store');
            header('X-Robots-Tag: noindex');
            $tok = (string)config('sync_token');
            if (strlen($tok) < 32 || !hash_equals($tok, (string)($_GET['token'] ?? ''))) {
                usleep(500000);
                throw new ErrorCliente('No autorizado.', 401);
            }
            header('Content-Type: text/plain; charset=utf-8');
            echo diagnostico_texto();
            exit;

        case $ruta === 'reenviar' && $metodo === 'GET':
            // Para el cron del hosting si solo admite direcciones web (igual que scripts/reenviar_pedidos.php).
            header('Cache-Control: no-store');
            header('X-Robots-Tag: noindex');
            $tok = (string)config('sync_token');
            if (strlen($tok) < 32 || !hash_equals($tok, (string)($_GET['token'] ?? ''))) {
                usleep(500000);
                throw new ErrorCliente('No autorizado.', 401);
            }
            $r = pedidos_reenviar_pendientes();
            header('Content-Type: text/plain; charset=utf-8');
            printf("Enviados: %d · fallidos: %d\n", $r['enviados'], $r['fallidos']);
            exit;

        case $ruta === 'sync' && $metodo === 'POST':
            header('Cache-Control: no-store');
            $tok = (string)config('sync_token');
            if (strlen($tok) < 32 || !hash_equals($tok, (string)($_SERVER['HTTP_X_SYNC_TOKEN'] ?? ''))) {
                usleep(300000);
                throw new ErrorCliente('No autorizado.', 401);
            }
            $r = sincronizar_catalogo('manual');
            json_responder($r, empty($r['ok']) ? 502 : 200);

        case $ruta === 'planos' && $metodo === 'POST':
            header('Cache-Control: no-store');
            csrf_verificar();
            json_responder(plano_crear(json_cuerpo()), 201);

        case (bool)preg_match('~^planos/([a-f0-9]{32})$~', $ruta, $m) && $metodo === 'GET':
            header('Cache-Control: no-store');
            json_responder(plano_obtener($m[1]));

        case (bool)preg_match('~^planos/([a-f0-9]{32})$~', $ruta, $m) && $metodo === 'PUT':
            header('Cache-Control: no-store');
            csrf_verificar();
            json_responder(plano_guardar($m[1], json_cuerpo()));

        case $ruta === 'cotizar' && $metodo === 'POST':
            header('Cache-Control: no-store');
            csrf_verificar();
            $b = json_cuerpo();
            $plano = plano_buscar((string)($b['token'] ?? ''));
            $cot = presupuesto_cotizar(json_decode($plano['datos'], true), !empty($b['factura']));
            json_responder($cot + ['version' => (int)$plano['version']]);

        case $ruta === 'pedidos' && $metodo === 'POST':
            header('Cache-Control: no-store');
            csrf_verificar();
            $r = pedido_crear(json_cuerpo());
            json_responder($r, $r['repetido'] ? 200 : 201);

        case (bool)preg_match('~^presupuesto/([a-f0-9]{32})$~', $ruta, $m) && $metodo === 'GET':
            $f = pedido_ruta_pdf($m[1]);
            if (!$f) throw new ErrorCliente('Presupuesto inexistente.', 404);
            $st = db()->prepare('SELECT numero FROM pedidos WHERE pdf_token = ?');
            $st->execute([$m[1]]);
            $num = preg_replace('/[^A-Z0-9-]/', '', (string)$st->fetchColumn());
            header('Content-Type: application/pdf');
            header('Content-Length: ' . filesize($f));
            header('Content-Disposition: inline; filename="Presupuesto-' . ($num ?: 'web') . '.pdf"');
            header('Cache-Control: private, max-age=3600');
            header('X-Robots-Tag: noindex');
            readfile($f);
            exit;

        default:
            throw new ErrorCliente('Ruta inexistente.', 404);
    }
} catch (ErrorCliente $e) {
    json_responder(['error' => $e->getMessage()], $e->http);
} catch (Throwable $e) {
    log_app('API ' . $ruta . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    json_responder(['error' => config('app.debug') ? $e->getMessage() : 'Error interno. Probá de nuevo en un rato.'], 500);
}
