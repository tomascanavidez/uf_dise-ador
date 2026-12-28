<?php
/**
 * GET integracion/catalogo.php
 * Máquinas terminadas activas (products.tipo='PT', activo=1) con sus medidas.
 * No expone costos, márgenes ni stock.
 */
require_once __DIR__ . '/_comun.php';
integ_autorizar();

if ($_SERVER['REQUEST_METHOD'] !== 'GET') integ_responder(405, ['error' => 'Método no permitido.']);

$sql = "SELECT p.id, p.codigo, p.nombre, p.unidad, p.precio_std, p.metros_cuadrados, p.video_url,
               m.ancho_cm, m.largo_cm, m.alto_cm, m.espacio_uso_cm, m.categoria, m.foto_archivo, m.modelo_archivo
        FROM products p
        LEFT JOIN product_medidas m ON m.product_id = p.id
        WHERE p.tipo = 'PT' AND p.activo = 1
        ORDER BY p.codigo";

$int = function ($v) { return $v === null ? null : (int)$v; };
$maquinas = [];
foreach (db()->query($sql)->fetchAll(PDO::FETCH_ASSOC) as $r) {
    $maquinas[] = [
        'id'               => (int)$r['id'],
        'codigo'           => $r['codigo'],
        'nombre'           => $r['nombre'],
        'unidad'           => $r['unidad'],
        'precio_neto'      => round((float)$r['precio_std'], 2),   // sin IVA
        'metros_cuadrados' => $r['metros_cuadrados'] === null ? null : (float)$r['metros_cuadrados'],
        'video_url'        => $r['video_url'] ?: null,
        'ancho_cm'         => $int($r['ancho_cm']),
        'largo_cm'         => $int($r['largo_cm']),
        'alto_cm'          => $int($r['alto_cm']),
        'espacio_uso_cm'   => $r['espacio_uso_cm'] === null ? DISENADOR_ESPACIO_DEFECTO : (int)$r['espacio_uso_cm'],
        'categoria'        => $r['categoria'] ?: null,
        // El nombre del archivo cambia con cada foto nueva: sirve de versión.
        'foto'             => $r['foto_archivo'] ?: null,
        'miniatura'        => $r['foto_archivo'] ? disenador_mini_de($r['foto_archivo']) : null,
        'modelo'           => $r['modelo_archivo'] ?: null,
    ];
}

integ_responder(200, [
    'generado' => date('c'),
    'moneda'   => 'ARS',
    'total'    => count($maquinas),
    'maquinas' => $maquinas,
]);
