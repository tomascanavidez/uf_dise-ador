<?php
/**
 * GET integracion/archivo.php?nombre=foto-125-abcdef123456.jpg
 * Devuelve una foto, miniatura o modelo .glb para que el diseñador la copie.
 */
require_once __DIR__ . '/_comun.php';
integ_autorizar();

$ruta = disenador_ruta_archivo((string)($_GET['nombre'] ?? ''));
if (!$ruta) integ_responder(404, ['error' => 'Archivo inexistente.']);

header_remove('Content-Type');
header('Content-Type: ' . (substr($ruta, -4) === '.glb' ? 'model/gltf-binary' : 'image/jpeg'));
header('Content-Length: ' . filesize($ruta));
readfile($ruta);
