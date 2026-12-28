<?php
/** Utilidades: escape HTML, respuestas JSON, sesión anónima y CSRF. */

function e($v): string { return htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8'); }

class ErrorCliente extends RuntimeException {
    /** @var int */
    public $http;
    public function __construct(string $msg, int $http = 400) { parent::__construct($msg); $this->http = $http; }
}

function json_responder($data, int $code = 200): void {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function json_cuerpo(): array {
    $raw = file_get_contents('php://input');
    if ($raw === '' || $raw === false) return [];
    if (strlen($raw) > 2 * 1024 * 1024) throw new ErrorCliente('Datos demasiado grandes.', 413);
    $data = json_decode($raw, true);
    if (!is_array($data)) throw new ErrorCliente('JSON inválido.');
    return $data;
}

function es_https(): bool {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

/** Sesión anónima: solo guarda el token CSRF. */
function sesion_iniciar(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    session_name('ufg_disenador');
    session_set_cookie_params([
        'lifetime' => 0, 'path' => '/', 'secure' => es_https(), 'httponly' => true, 'samesite' => 'Lax',
    ]);
    session_start();
}

function csrf_token(): string {
    sesion_iniciar();
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
    return $_SESSION['csrf'];
}

function csrf_verificar(): void {
    $enviado = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($enviado) || $enviado === '' || !hash_equals(csrf_token(), $enviado)) {
        throw new ErrorCliente('La sesión expiró. Volvé a intentar.', 403);
    }
}

function ip_cliente(): string { return (string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'); }

function log_app(string $msg): void {
    @file_put_contents(APP_DIR . '/storage/logs/app.log', '[' . date('Y-m-d H:i:s') . '] ' . $msg . "\n", FILE_APPEND);
}
