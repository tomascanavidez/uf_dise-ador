<?php
/**
 * Presupuestos (etapa 3).
 *
 * - Los precios se calculan SIEMPRE acá, con el catálogo del sistema principal en vivo: el navegador
 *   solo manda el plano. Se cotizan únicamente las máquinas (de todos los pisos);
 *   espejos, escaleras, baños y elementos de seguridad son solo para el dibujo.
 * - El pedido se guarda con una clave de idempotencia que genera el navegador:
 *   si el mismo envío llega dos veces (doble toque, reintento por mala señal),
 *   se devuelve el mismo pedido.
 * - Se arma el PDF (Dompdf) y se manda al sistema principal, que lo deja PENDIENTE
 *   en su bandeja. Si el sistema principal no responde, queda para reintentar
 *   (scripts/reenviar_pedidos.php por cron): al cliente no le afecta.
 */

const PEDIDO_MAX_IMAGENES = 4;
const PEDIDO_MAX_BYTES_IMAGEN = 900 * 1024;

/** URL pública de la app (con barra final). config('app.url') o la de esta request. */
function url_publica(string $ruta = ''): string {
    $base = (string)config('app.url');
    if ($base === '') {
        $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
        $dir = preg_replace('~/api$~', '', $dir);
        $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
        $base = (es_https() ? 'https' : 'http') . '://' . $host . $dir . '/';
    }
    return rtrim($base, '/') . '/' . ltrim($ruta, '/');
}

/** Importe en centavos enteros → evita errores de redondeo al sumar. */
function centavos($n): int { return (int)round(((float)$n) * 100); }

/**
 * Cotiza las máquinas de un plano.
 * @return array{items: array, neto: float, iva: float, total: float, iva_pct: float, factura: bool, moneda: string, faltantes: int[]}
 */
function presupuesto_cotizar(array $datos, bool $factura): array {
    $doc = plano_normalizar($datos);
    $cant = [];
    foreach ($doc['pisos'] as $p) foreach ($p['maquinas'] as $m) $cant[$m['maquinaId']] = ($cant[$m['maquinaId']] ?? 0) + 1;

    // Precios del sistema principal en este momento (si no responde, la última respuesta).
    $filas = $cant ? catalogo_erp(0)['maquinas'] : [];
    $items = [];
    $faltantes = [];
    $neto = 0;
    $moneda = 'ARS';
    foreach ($cant as $id => $n) {
        if (!isset($filas[$id])) { $faltantes[] = (int)$id; continue; }
        $r = $filas[$id];
        $sub = centavos($r['precio_neto']) * $n;
        $neto += $sub;
        $moneda = $r['moneda'];
        $items[] = [
            'product_id'  => (int)$id,
            'codigo'      => $r['codigo'],
            'nombre'      => $r['nombre'],
            'cant'        => $n,
            'precio_unit' => centavos($r['precio_neto']) / 100,
            'subtotal'    => $sub / 100,
        ];
    }
    usort($items, function ($a, $b) { return strcasecmp($a['nombre'], $b['nombre']); });
    $pct = (float)config('presupuesto.iva_pct');
    $iva = $factura ? (int)round($neto * $pct / 100) : 0;
    return [
        'items'     => $items,
        'neto'      => $neto / 100,
        'iva'       => $iva / 100,
        'total'     => ($neto + $iva) / 100,
        'iva_pct'   => $pct,
        'factura'   => $factura,
        'moneda'    => $moneda,
        'faltantes' => $faltantes,
        'vigencia_dias' => (int)config('presupuesto.vigencia_dias'),
    ];
}

function pedido_texto($v, string $campo, int $min, int $max): string {
    $v = trim(preg_replace('/\s+/u', ' ', (string)$v));
    if (mb_strlen($v) < $min) throw new ErrorCliente("Completá $campo.");
    return mb_substr($v, 0, $max);
}

/** Imágenes del plano (JPEG o PNG en data URI) para el PDF. Se validan y se descartan las dudosas. */
function pedido_imagenes($lista): array {
    $out = [];
    if (!is_array($lista)) return $out;
    foreach (array_slice($lista, 0, PEDIDO_MAX_IMAGENES) as $im) {
        if (!is_array($im) || !is_string($im['data'] ?? null)) continue;
        if (!preg_match('~^data:image/(jpeg|png);base64,([A-Za-z0-9+/=]+)$~', $im['data'], $m)) continue;
        $bin = base64_decode($m[2], true);
        if ($bin === false || strlen($bin) > PEDIDO_MAX_BYTES_IMAGEN) continue;
        $info = @getimagesizefromstring($bin);
        if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG], true) || $info[0] > 3000 || $info[1] > 3000) continue;
        $out[] = ['titulo' => mb_substr(trim((string)($im['titulo'] ?? '')), 0, 60), 'mime' => $info['mime'], 'bin' => $bin];
    }
    return $out;
}

/** Datos públicos de un pedido ya creado (respuesta al navegador). */
function pedido_respuesta(array $p): array {
    $pdf = url_publica('api/presupuesto/' . $p['pdf_token']);
    $plata = '$ ' . number_format((float)$p['total'], 2, ',', '.');
    $texto = "Hola, soy {$p['nombre']} de {$p['gym']}. Te envío el pedido de presupuesto {$p['numero']} que armé en el diseñador web.\n"
           . "Total: $plata " . ($p['factura'] ? '(con factura, IVA incluido)' : '(sin factura)') . "\n"
           . "Presupuesto (PDF): $pdf\n"
           . "Plano: {$p['plano_url']}";
    return [
        'numero'   => $p['numero'],
        'total'    => (float)$p['total'],
        'vence'    => $p['vence'],
        'pdf_url'  => $pdf,
        'whatsapp' => 'https://wa.me/' . preg_replace('/\D/', '', (string)config('empresa.whatsapp')) . '?text=' . rawurlencode($texto),
    ];
}

function pedido_por_clave(string $clave): ?array {
    $st = db()->prepare('SELECT * FROM pedidos WHERE clave = ?');
    $st->execute([$clave]);
    return $st->fetch() ?: null;
}

/**
 * Crea el pedido (o devuelve el existente si la clave ya llegó).
 * Body: {clave, token, version, factura, nombre, telefono, gym, comentario, imagenes:[{titulo, data}]}
 */
function pedido_crear(array $b): array {
    $clave = strtolower((string)($b['clave'] ?? ''));
    if (!preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $clave)) throw new ErrorCliente('Pedido inválido.');
    if ($p = pedido_por_clave($clave)) return pedido_respuesta($p) + ['repetido' => true];

    limite_verificar('pedido', 12, 3600);
    $nombre = pedido_texto($b['nombre'] ?? '', 'tu nombre', 2, 120);
    $gym = pedido_texto($b['gym'] ?? '', 'el nombre del gimnasio', 2, 120);
    $telefono = pedido_texto($b['telefono'] ?? '', 'tu teléfono', 6, 30);
    if (!preg_match('/^\+?[\d\s\-().]{6,30}$/', $telefono) || strlen(preg_replace('/\D/', '', $telefono)) < 8) {
        throw new ErrorCliente('Revisá el teléfono: escribí el número con código de área (ej.: 387 4123456).');
    }
    $comentario = trim(mb_substr((string)($b['comentario'] ?? ''), 0, 500));
    $factura = !empty($b['factura']);

    $token = (string)($b['token'] ?? '');
    $plano = plano_buscar($token);
    if ((int)($b['version'] ?? 0) !== (int)$plano['version']) {
        throw new ErrorCliente('El plano cambió mientras enviabas el pedido. Probá de nuevo.', 409);
    }
    $cot = presupuesto_cotizar(json_decode($plano['datos'], true), $factura);
    if ($cot['faltantes']) throw new ErrorCliente('Hay máquinas que ya no están en el catálogo. Sacalas del plano y volvé a intentar.', 422);
    if (!$cot['items']) throw new ErrorCliente('Agregá al menos una máquina al plano para pedir el presupuesto.', 422);
    $imagenes = pedido_imagenes($b['imagenes'] ?? []);

    $pdfToken = bin2hex(random_bytes(16));
    $vence = (new DateTime('today'))->modify('+' . (int)config('presupuesto.vigencia_dias') . ' days')->format('Y-m-d');
    $pdo = db();
    try {
        $pdo->prepare('INSERT INTO pedidos (clave, plano_id, plano_version, plano_url, nombre, telefono, gym, comentario, factura, iva_pct, items, neto, iva, total, moneda, vence, pdf_token, ip_hash)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
            ->execute([$clave, $plano['id'], $plano['version'], url_publica('?p=' . $token), $nombre, $telefono, $gym, $comentario ?: null,
                       $factura ? 1 : 0, $cot['iva_pct'], json_encode($cot['items'], JSON_UNESCAPED_UNICODE), $cot['neto'], $cot['iva'],
                       $cot['total'], $cot['moneda'], $vence, $pdfToken, ip_hash()]);
    } catch (PDOException $e) {
        // Dos envíos simultáneos con la misma clave: devuelve el que ganó.
        if ($e->getCode() === '23000' && ($p = pedido_por_clave($clave))) return pedido_respuesta($p) + ['repetido' => true];
        throw $e;
    }
    $id = (int)$pdo->lastInsertId();
    $numero = 'W-' . str_pad((string)$id, 6, '0', STR_PAD_LEFT);
    $pdo->prepare('UPDATE pedidos SET numero = ? WHERE id = ?')->execute([$numero, $id]);
    $p = pedido_por_clave($clave);

    pedido_generar_pdf($p, $imagenes);
    try {
        pedido_enviar_erp($id);
    } catch (Throwable $e) {
        log_app("Pedido $numero: no se pudo enviar al sistema principal ahora: " . $e->getMessage());
    }
    return pedido_respuesta($p) + ['repetido' => false];
}

// --- PDF ------------------------------------------------------------------------------

function pedido_dir_pdf(): string {
    $d = APP_DIR . '/storage/presupuestos';
    if (!is_dir($d)) mkdir($d, 0775, true);
    return $d;
}

function pedido_ruta_pdf(string $token): ?string {
    if (!preg_match('/^[a-f0-9]{32}$/', $token)) return null;
    $f = pedido_dir_pdf() . '/' . $token . '.pdf';
    return is_file($f) ? $f : null;
}

function pedido_html_pdf(array $p, array $imagenes): string {
    $plata = function ($n) { return '$ ' . number_format((float)$n, 2, ',', '.'); };
    $empresa = e(config('empresa.nombre'));
    $items = json_decode($p['items'], true) ?: [];
    $filas = '';
    foreach ($items as $it) {
        $filas .= '<tr><td>' . e($it['codigo']) . '</td><td>' . e($it['nombre']) . '</td><td class="n">' . (int)$it['cant']
                . '</td><td class="n">' . $plata($it['precio_unit']) . '</td><td class="n">' . $plata($it['subtotal']) . '</td></tr>';
    }
    $ivaTxt = rtrim(rtrim(number_format((float)$p['iva_pct'], 2, ',', ''), '0'), ',');
    $totales = '<tr><td>Subtotal (sin IVA)</td><td class="n">' . $plata($p['neto']) . '</td></tr>'
             . ($p['factura'] ? '<tr><td>IVA ' . $ivaTxt . '%</td><td class="n">' . $plata($p['iva']) . '</td></tr>' : '')
             . '<tr class="total"><td>Total ' . ($p['factura'] ? '(con factura)' : '(sin factura)') . '</td><td class="n">' . $plata($p['total']) . '</td></tr>';
    $planos = '';
    foreach ($imagenes as $im) {
        $planos .= '<div class="plano"><h3>Plano' . ($im['titulo'] !== '' ? ' · ' . e($im['titulo']) : '') . '</h3>'
                 . '<img src="data:' . $im['mime'] . ';base64,' . base64_encode($im['bin']) . '"></div>';
    }
    $fecha = date('d/m/Y', strtotime($p['created_at']));
    $vence = date('d/m/Y', strtotime($p['vence']));
    $nombre = e($p['nombre']); $gym = e($p['gym']); $tel = e($p['telefono']);
    $vig = (int)config('presupuesto.vigencia_dias');
    $ivaNota = $p['factura'] ? '' : ', sin IVA (sin factura)';
    $comentario = $p['comentario'] ? '<p class="coment"><b>Comentario:</b> ' . e($p['comentario']) . '</p>' : '';
    return <<<HTML
<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
  @page { margin: 26px 30px 40px; }
  body { font-family: DejaVu Sans, sans-serif; font-size: 10.5px; color: #111827; }
  .cab { border-bottom: 3px solid #111827; padding-bottom: 8px; margin-bottom: 14px; }
  .cab td { vertical-align: bottom; }
  .empresa { font-size: 20px; font-weight: bold; }
  .num { text-align: right; font-size: 13px; }
  .num b { font-size: 16px; }
  table { width: 100%; border-collapse: collapse; }
  .datos td { padding: 2px 0; }
  .items { margin-top: 14px; }
  .items th { background: #111827; color: #fff; text-align: left; padding: 6px; font-size: 10px; }
  .items td { padding: 6px; border-bottom: 1px solid #e5e7eb; }
  .n { text-align: right; white-space: nowrap; }
  .tot { width: 46%; margin: 12px 0 0 auto; }
  .tot td { padding: 4px 6px; }
  .tot .total td { font-size: 14px; font-weight: bold; border-top: 2px solid #111827; }
  .nota { margin-top: 16px; font-size: 9.5px; color: #4b5563; line-height: 1.45; }
  .coment { margin-top: 10px; }
  .plano { page-break-before: always; text-align: center; }
  .plano h3 { text-align: left; font-size: 13px; margin: 0 0 8px; }
  .plano img { max-width: 100%; max-height: 690px; }
  .pie { position: fixed; bottom: -24px; left: 0; right: 0; font-size: 8.5px; color: #6b7280; text-align: center; }
</style></head><body>
<div class="pie">{$empresa} · Presupuesto {$p['numero']} · válido hasta el {$vence}</div>
<table class="cab"><tr>
  <td><div class="empresa">{$empresa}</div><div>Equipamiento para gimnasios</div></td>
  <td class="num">Presupuesto <b>{$p['numero']}</b><br>Fecha: {$fecha}<br>Válido hasta: <b>{$vence}</b></td>
</tr></table>
<table class="datos">
  <tr><td style="width:18%">Cliente:</td><td><b>{$nombre}</b></td></tr>
  <tr><td>Gimnasio:</td><td>{$gym}</td></tr>
  <tr><td>Teléfono:</td><td>{$tel}</td></tr>
</table>
{$comentario}
<table class="items">
  <thead><tr><th style="width:14%">Código</th><th>Máquina</th><th class="n" style="width:8%">Cant.</th><th class="n" style="width:17%">Precio unit.</th><th class="n" style="width:17%">Subtotal</th></tr></thead>
  <tbody>{$filas}</tbody>
</table>
<table class="tot">{$totales}</table>
<div class="nota">
  Precios en pesos argentinos{$ivaNota}. Presupuesto válido por {$vig} días desde la fecha de emisión;
  pasado ese plazo los precios pueden cambiar. No incluye flete ni instalación salvo que se indique.
  Los elementos del plano que no son máquinas (espejos, escaleras, baños, elementos de seguridad) son solo de referencia y no se cotizan.
  Este presupuesto fue generado en el diseñador web y está sujeto a confirmación por parte de {$empresa}.
</div>
{$planos}
</body></html>
HTML;
}

function pedido_generar_pdf(array $p, array $imagenes): string {
    require_once APP_DIR . '/vendor/autoload.php';
    $html = pedido_html_pdf($p, $imagenes);
    $opt = new Dompdf\Options();
    $opt->set('isRemoteEnabled', false);   // nada externo: las imágenes vienen embebidas
    $opt->set('isPhpEnabled', false);
    $opt->set('defaultFont', 'DejaVu Sans');
    $opt->set('chroot', APP_DIR);
    $opt->set('tempDir', sys_get_temp_dir());
    $opt->set('fontCache', APP_DIR . '/storage/dompdf');
    if (!is_dir(APP_DIR . '/storage/dompdf')) mkdir(APP_DIR . '/storage/dompdf', 0775, true);
    $pdf = new Dompdf\Dompdf($opt);
    $pdf->loadHtml($html, 'UTF-8');
    $pdf->setPaper('A4');
    $pdf->render();
    $ruta = pedido_dir_pdf() . '/' . $p['pdf_token'] . '.pdf';
    file_put_contents($ruta . '.part', $pdf->output());
    rename($ruta . '.part', $ruta);
    return $ruta;
}

// --- Envío al sistema principal ----------------------------------------------------------

/**
 * Manda el pedido a integracion/pedidos.php. Idempotente del lado del sistema
 * principal (misma clave = mismo pedido). Actualiza erp_estado.
 * @return bool true si quedó enviado
 */
function pedido_enviar_erp(int $id): bool {
    $st = db()->prepare('SELECT * FROM pedidos WHERE id = ?');
    $st->execute([$id]);
    $p = $st->fetch();
    if (!$p || $p['erp_estado'] === 'enviado') return (bool)$p;
    $items = array_map(function ($i) {
        return ['product_id' => $i['product_id'], 'cant' => $i['cant'], 'precio_unit' => $i['precio_unit']];
    }, json_decode($p['items'], true) ?: []);
    $payload = [
        'clave' => $p['clave'], 'numero_web' => $p['numero'], 'nombre' => $p['nombre'], 'telefono' => $p['telefono'],
        'gym' => $p['gym'], 'comentario' => $p['comentario'], 'factura' => (bool)$p['factura'], 'iva_pct' => (float)$p['iva_pct'],
        'neto' => (float)$p['neto'], 'vence' => $p['vence'], 'pdf_url' => pedido_respuesta($p)['pdf_url'], 'plano_url' => $p['plano_url'],
        'items' => $items,
    ];
    $upd = db()->prepare('UPDATE pedidos SET erp_estado = ?, erp_id = COALESCE(?, erp_id), erp_intentos = erp_intentos + 1, erp_error = ?,
                          erp_enviado_at = IF(? = "enviado", NOW(), erp_enviado_at) WHERE id = ?');
    try {
        [$code, $json] = erp_post_json('pedidos.php', $payload);
    } catch (RuntimeException $e) {
        $upd->execute(['pendiente', null, mb_substr($e->getMessage(), 0, 255), 'pendiente', $id]);
        throw $e;
    }
    if ($code === 200 || $code === 201) {
        $upd->execute(['enviado', (int)($json['id'] ?? 0) ?: null, null, 'enviado', $id]);
        return true;
    }
    // 422 = el sistema principal rechazó los datos: reintentar no cambia nada.
    // Cualquier otra cosa (caído, mal configurado, 404 durante un deploy) se reintenta.
    $estado = $code === 422 ? 'error' : 'pendiente';
    $msg = "HTTP $code: " . ($json['error'] ?? 'sin detalle');
    $upd->execute([$estado, null, mb_substr($msg, 0, 255), $estado, $id]);
    throw new RuntimeException($msg);
}

/** Reintenta los pedidos que no llegaron al sistema principal. @return array{enviados:int, fallidos:int} */
function pedidos_reenviar_pendientes(int $max = 30): array {
    $st = db()->prepare("SELECT id FROM pedidos WHERE erp_estado = 'pendiente' AND erp_intentos < 60
                         AND created_at > (NOW() - INTERVAL 30 DAY) ORDER BY id LIMIT " . (int)$max);
    $st->execute();
    $r = ['enviados' => 0, 'fallidos' => 0];
    foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $id) {
        try { pedido_enviar_erp((int)$id); $r['enviados']++; }
        catch (Throwable $e) { $r['fallidos']++; log_app("Reenvío pedido $id: " . $e->getMessage()); }
    }
    return $r;
}
