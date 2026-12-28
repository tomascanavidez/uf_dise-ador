<?php
/** Conexión PDO única por request. Consultas preparadas reales (sin emulación). */
function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $c = config('db');
    $pdo = new PDO(
        "mysql:host={$c['host']};dbname={$c['name']};charset=utf8mb4",
        $c['user'], $c['pass'],
        [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]
    );
    $pdo->exec("SET time_zone = '" . date('P') . "'");
    return $pdo;
}
