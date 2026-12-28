<?php
/**
 * integracion/pedidos.php — Recibe un pedido de presupuesto del diseñador web.
 *
 *   POST (JSON) con: clave (UUID, idempotencia), numero_web, nombre, telefono, gym,
 *   comentario, factura, iva_pct, neto, vence, pdf_url, plano_url,
 *   items: [{product_id, cant, precio_unit}]
 *
 * Respuesta: 201 {id, estado} si es nuevo; 200 {id, estado, duplicado: true} si
 * esa clave ya había llegado (reintento). Nunca crea dos veces el mismo pedido.
 * El pedido queda PENDIENTE hasta que alguien lo acepta en disenador_pedidos.php.
 */
require __DIR__ . '/_comun.php';
integ_autorizar();

if ($_SERVER['REQUEST_METHOD'] !== 'POST') integ_responder(405, ['error' => 'Usar POST.']);
$raw = file_get_contents('php://input');
if ($raw === false || strlen($raw) > 512 * 1024) integ_responder(413, ['error' => 'Pedido demasiado grande.']);
$d = json_decode($raw, true);
if (!is_array($d)) integ_responder(400, ['error' => 'JSON inválido.']);

try {
    $r = disenador_pedido_recibir($d);
} catch (InvalidArgumentException $e) {
    integ_responder(422, ['error' => $e->getMessage()]);
} catch (PDOException $e) {
    error_log('[integracion/pedidos] ' . $e->getMessage());
    $falta = stripos($e->getMessage(), "doesn't exist") !== false;
    integ_responder(503, ['error' => $falta ? 'Falta crear las tablas de pedidos web (sql/disenador_erp.sql).' : 'Error de base de datos.']);
}
integ_responder($r['duplicado'] ? 200 : 201, $r);
