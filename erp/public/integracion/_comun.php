<?php
/**
 * integracion/_comun.php — Base de la API que consume el diseñador de gimnasios.
 * Exige HTTPS y un token (Authorization: Bearer ... o X-Integracion-Token).
 * Responde siempre JSON. No usa sesión.
 */

require_once __DIR__ . '/../../app/disenador.php';

date_default_timezone_set('America/Argentina/Buenos_Aires');

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

function integ_responder(int $code, array $data): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function integ_es_local(): bool {
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    return $ip === '127.0.0.1' || $ip === '::1'
        || (bool)preg_match('/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/', $ip);
}

function integ_es_https(): bool {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || (($_SERVER['SERVER_PORT'] ?? '') == 443);
}

function integ_token_recibido(): string {
    $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($auth === '' && function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strcasecmp($k, 'Authorization') === 0) { $auth = $v; break; }
        }
    }
    if (stripos($auth, 'Bearer ') === 0) return trim(substr($auth, 7));
    return trim((string)($_SERVER['HTTP_X_INTEGRACION_TOKEN'] ?? ''));
}

/** Corta la request si no es HTTPS o el token no coincide. */
function integ_autorizar(): void {
    $cfg = disenador_config();
    if (empty($cfg['token']) || strlen($cfg['token']) < 32 || strpos($cfg['token'], 'CAMBIAR') !== false) {
        integ_responder(503, ['error' => 'Integración sin configurar.']);
    }
    if (!integ_es_https() && !(!empty($cfg['permitir_http_local']) && integ_es_local())) {
        integ_responder(403, ['error' => 'Se requiere HTTPS.']);
    }
    if (!hash_equals($cfg['token'], integ_token_recibido())) {
        usleep(300000); // frena intentos por fuerza bruta
        integ_responder(401, ['error' => 'Token inválido.']);
    }
}

set_exception_handler(function (Throwable $e) {
    error_log('[integracion] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    integ_responder(500, ['error' => 'Error interno.']);
});
