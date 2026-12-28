<?php
/** Límite de acciones por IP (sin login). Guarda solo un hash de la IP. */

function limite_verificar(string $accion, int $maximo, int $segundos): void {
    $clave = substr($accion, 0, 20) . ':' . substr(hash('sha256', ip_cliente() . '|' . config('sync_token')), 0, 40);
    $pdo = db();
    // Limpieza ocasional de registros viejos.
    if (random_int(1, 50) === 1) $pdo->exec('DELETE FROM limites WHERE fecha < NOW() - INTERVAL 1 DAY');
    $st = $pdo->prepare('SELECT COUNT(*) FROM limites WHERE clave = ? AND fecha > NOW() - INTERVAL ? SECOND');
    $st->execute([$clave, $segundos]);
    if ((int)$st->fetchColumn() >= $maximo) {
        throw new ErrorCliente('Hiciste demasiados pedidos seguidos. Esperá un rato y volvé a intentar.', 429);
    }
    $pdo->prepare('INSERT INTO limites (clave, fecha) VALUES (?, NOW())')->execute([$clave]);
}

function ip_hash(): string { return hash('sha256', ip_cliente() . '|' . config('sync_token')); }
