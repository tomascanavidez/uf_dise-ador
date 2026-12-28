<?php
/**
 * Reintenta mandar al sistema principal los pedidos que no llegaron
 * (por ejemplo, si el sistema principal estaba caído cuando el cliente pidió el presupuesto).
 *
 * Consola:  php app/scripts/reenviar_pedidos.php
 * Cron de Ferozo (cada 15 minutos, por ejemplo):
 *           php /home/USUARIO/app/scripts/reenviar_pedidos.php
 * Sale con código 1 si alguno falló, para que el cron lo registre.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

require __DIR__ . '/../src/bootstrap.php';

$r = pedidos_reenviar_pendientes();
printf("Enviados: %d · fallidos: %d\n", $r['enviados'], $r['fallidos']);
$st = db()->query("SELECT numero, erp_error FROM pedidos WHERE erp_estado = 'error' AND created_at > NOW() - INTERVAL 30 DAY");
foreach ($st->fetchAll() as $e) echo "  rechazado por el sistema principal: {$e['numero']} — {$e['erp_error']}\n";
exit($r['fallidos'] ? 1 : 0);
