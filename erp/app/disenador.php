<?php
/**
 * app/disenador.php — Funciones del diseñador de gimnasios dentro del sistema
 * principal: medidas de las máquinas terminadas, fotos y aviso al diseñador.
 *
 * Archivo NUEVO. Lo usan:
 *   - public/disenador_maquinas.php (listado y guardado)
 *   - public/producto_ver.php       (bloque "Medidas para el diseñador")
 *   - public/integracion/*.php      (API que consume el diseñador)
 */

require_once __DIR__ . '/db.php';

const DISENADOR_CATEGORIAS = [
    'Tren inferior', 'Tren superior', 'Poleas', 'Multiestación',
    'Bancos', 'Racks y soportes', 'Accesorios',
];
const DISENADOR_ESPACIO_DEFECTO = 60;
const DISENADOR_MEDIDA_MAX = 2000;   // cm
const DISENADOR_FOTO_MAX_BYTES = 10 * 1024 * 1024;
const DISENADOR_FOTO_LADO = 1200;    // px, lado mayor
const DISENADOR_MINI_LADO = 320;     // px
const DISENADOR_MODELO_MAX_BYTES = 15 * 1024 * 1024;
// Extensiones glTF que el diseñador no puede leer (necesitan decodificadores extra).
const DISENADOR_GLB_NO_SOPORTADAS = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu', 'KHR_mesh_quantization'];

function disenador_config(): array {
    static $cfg = null;
    if ($cfg === null) {
        $file = __DIR__ . '/../integracion.config.php';
        $cfg = is_readable($file) ? (array)require $file : [];
    }
    return $cfg;
}

function disenador_storage_dir(): string {
    $dir = __DIR__ . '/../storage/disenador';
    if (!is_dir($dir)) @mkdir($dir, 0775, true);
    // Por si el DocumentRoot fuera la raíz del proyecto.
    if (!is_file($dir . '/.htaccess')) @file_put_contents($dir . '/.htaccess', "Require all denied\n");
    return $dir;
}

/** Medidas de un producto PT, o valores vacíos si todavía no se cargaron. */
function disenador_medidas(int $product_id): array {
    $st = db()->prepare("SELECT * FROM product_medidas WHERE product_id = ?");
    $st->execute([$product_id]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    return $row ?: [
        'product_id' => $product_id, 'ancho_cm' => null, 'largo_cm' => null, 'alto_cm' => null,
        'espacio_uso_cm' => DISENADOR_ESPACIO_DEFECTO, 'categoria' => null,
        'foto_archivo' => null, 'modelo_archivo' => null, 'updated_at' => null,
    ];
}

function disenador_medidas_pendientes(array $m): bool {
    return empty($m['ancho_cm']) || empty($m['largo_cm']);
}

/** Entero en cm o null si viene vacío. Lanza excepción si está fuera de rango. */
function disenador_cm($raw, string $campo, int $min, int $max): ?int {
    $raw = trim(str_replace(',', '.', (string)$raw));
    if ($raw === '') return null;
    if (!is_numeric($raw)) throw new InvalidArgumentException("$campo: ingresá un número.");
    $v = (int)round((float)$raw);
    if ($v < $min || $v > $max) throw new InvalidArgumentException("$campo: debe estar entre $min y $max cm.");
    return $v;
}

/**
 * Guarda medidas, categoría y foto de un PT a partir de un POST.
 * @return string mensaje para mostrar
 */
function disenador_guardar_desde_post(int $product_id, array $post, array $files, int $user_id): string {
    $st = db()->prepare("SELECT id FROM products WHERE id = ? AND tipo = 'PT'");
    $st->execute([$product_id]);
    if (!$st->fetchColumn()) throw new InvalidArgumentException('La máquina no existe o no es un producto terminado.');

    $ancho   = disenador_cm($post['ancho_cm'] ?? '', 'Ancho', 1, DISENADOR_MEDIDA_MAX);
    $largo   = disenador_cm($post['largo_cm'] ?? '', 'Largo', 1, DISENADOR_MEDIDA_MAX);
    $alto    = disenador_cm($post['alto_cm'] ?? '', 'Alto', 1, DISENADOR_MEDIDA_MAX);
    $espacio = disenador_cm($post['espacio_uso_cm'] ?? '', 'Espacio de uso', 0, 300);
    if ($espacio === null) $espacio = DISENADOR_ESPACIO_DEFECTO;
    $categoria = trim((string)($post['categoria'] ?? ''));
    if ($categoria !== '' && !in_array($categoria, DISENADOR_CATEGORIAS, true)) {
        throw new InvalidArgumentException('Categoría inválida.');
    }

    $actual = disenador_medidas($product_id);
    $foto = $actual['foto_archivo'];
    $fotoVieja = null;

    if (!empty($post['quitar_foto']) && $foto) {
        $fotoVieja = $foto;
        $foto = null;
    }
    if (isset($files['foto']) && ($files['foto']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
        $nueva = disenador_procesar_foto($product_id, $files['foto']);
        if ($foto) $fotoVieja = $foto;
        $foto = $nueva;
    }

    $modelo = $actual['modelo_archivo'];
    $modeloViejo = null;
    if (!empty($post['quitar_modelo']) && $modelo) {
        $modeloViejo = $modelo;
        $modelo = null;
    }
    if (isset($files['modelo']) && ($files['modelo']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
        $nuevo = disenador_procesar_modelo($product_id, $files['modelo']);
        if ($modelo) $modeloViejo = $modelo;
        $modelo = $nuevo;
    }

    $sql = "INSERT INTO product_medidas
              (product_id, ancho_cm, largo_cm, alto_cm, espacio_uso_cm, categoria, foto_archivo, modelo_archivo, updated_by)
            VALUES (?,?,?,?,?,?,?,?,?)
            ON DUPLICATE KEY UPDATE ancho_cm=VALUES(ancho_cm), largo_cm=VALUES(largo_cm), alto_cm=VALUES(alto_cm),
              espacio_uso_cm=VALUES(espacio_uso_cm), categoria=VALUES(categoria),
              foto_archivo=VALUES(foto_archivo), modelo_archivo=VALUES(modelo_archivo), updated_by=VALUES(updated_by)";
    db()->prepare($sql)->execute([$product_id, $ancho, $largo, $alto, $espacio, $categoria ?: null, $foto, $modelo, $user_id ?: null]);

    if ($fotoVieja && $fotoVieja !== $foto) disenador_borrar_foto($fotoVieja);
    if ($modeloViejo && $modeloViejo !== $modelo) disenador_borrar_modelo($modeloViejo);
    return 'Medidas guardadas.';
}

/** Valida la imagen subida y genera foto (1200 px) y miniatura (320 px) en JPEG. */
function disenador_procesar_foto(int $product_id, array $f): string {
    if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        throw new InvalidArgumentException('No se pudo subir la foto (código ' . (int)$f['error'] . ').');
    }
    if ($f['size'] > DISENADOR_FOTO_MAX_BYTES) throw new InvalidArgumentException('La foto supera los 10 MB.');
    if (!function_exists('imagecreatetruecolor')) throw new RuntimeException('El servidor no tiene la extensión GD.');

    $info = @getimagesize($f['tmp_name']);
    if (!$info) throw new InvalidArgumentException('El archivo no es una imagen válida.');
    switch ($info[2]) {
        case IMAGETYPE_JPEG: $src = @imagecreatefromjpeg($f['tmp_name']); break;
        case IMAGETYPE_PNG:  $src = @imagecreatefrompng($f['tmp_name']); break;
        case IMAGETYPE_WEBP: $src = function_exists('imagecreatefromwebp') ? @imagecreatefromwebp($f['tmp_name']) : false; break;
        default: $src = false;
    }
    if (!$src) throw new InvalidArgumentException('Formato no soportado. Usá JPG o PNG.');

    // Las fotos de celular vienen rotadas por EXIF.
    if ($info[2] === IMAGETYPE_JPEG && function_exists('exif_read_data')) {
        $exif = @exif_read_data($f['tmp_name']);
        $rot = ['3' => 180, '6' => -90, '8' => 90][(string)($exif['Orientation'] ?? '')] ?? 0;
        if ($rot) { $r = imagerotate($src, $rot, 0); if ($r) { imagedestroy($src); $src = $r; } }
    }

    $hash = substr(sha1_file($f['tmp_name']) . bin2hex(random_bytes(2)), 0, 12);
    $nombre = "foto-{$product_id}-{$hash}.jpg";
    $dir = disenador_storage_dir();
    disenador_guardar_jpeg($src, $dir . '/' . $nombre, DISENADOR_FOTO_LADO, 80);
    disenador_guardar_jpeg($src, $dir . '/mini-' . substr($nombre, 5), DISENADOR_MINI_LADO, 72);
    imagedestroy($src);
    return $nombre;
}

/** Límite de subida del servidor, en bytes (upload_max_filesize / post_max_size). */
function disenador_limite_subida(): int {
    $b = function ($v) { $v = trim((string)$v); $n = (int)$v; $u = strtolower(substr($v, -1));
        return $u === 'g' ? $n << 30 : ($u === 'm' ? $n << 20 : ($u === 'k' ? $n << 10 : $n)); };
    $l = array_filter([$b(ini_get('upload_max_filesize')), $b(ini_get('post_max_size'))]);
    return $l ? min($l) : DISENADOR_MODELO_MAX_BYTES;
}

/**
 * Revisa que el archivo sea un modelo glTF 2.0 binario (.glb) autocontenido que el
 * diseñador pueda mostrar. Devuelve un resumen o lanza InvalidArgumentException.
 */
function disenador_validar_glb(string $ruta): array {
    $fh = fopen($ruta, 'rb');
    if (!$fh) throw new RuntimeException('No se pudo leer el modelo subido.');
    $cab = fread($fh, 20);
    if (strlen($cab) < 20) { fclose($fh); throw new InvalidArgumentException('El archivo no es un modelo .glb válido.'); }
    $h = unpack('Vmagia/Vversion/Vlargo/Vlargo_json/Vtipo_json', $cab);
    if ($h['magia'] !== 0x46546C67) { fclose($fh); throw new InvalidArgumentException('El archivo no es un modelo .glb (glTF binario). Si tenés un .gltf, exportalo como .glb.'); }
    if ($h['version'] !== 2) { fclose($fh); throw new InvalidArgumentException('El modelo tiene que ser glTF 2.0.'); }
    if ($h['largo'] !== filesize($ruta)) { fclose($fh); throw new InvalidArgumentException('El modelo está incompleto o dañado.'); }
    if ($h['tipo_json'] !== 0x4E4F534A || $h['largo_json'] < 2 || $h['largo_json'] > 8 * 1024 * 1024) {
        fclose($fh); throw new InvalidArgumentException('El modelo está dañado (falta la descripción).');
    }
    $json = json_decode((string)fread($fh, $h['largo_json']), true);
    fclose($fh);
    if (!is_array($json) || strpos((string)($json['asset']['version'] ?? ''), '2') !== 0) {
        throw new InvalidArgumentException('El modelo está dañado o no es glTF 2.0.');
    }
    $faltan = array_values(array_intersect($json['extensionsRequired'] ?? [], DISENADOR_GLB_NO_SOPORTADAS));
    if ($faltan) {
        throw new InvalidArgumentException('El modelo usa compresión que el diseñador no puede leer (' . implode(', ', $faltan) . '). Exportalo sin compresión Draco/Meshopt.');
    }
    foreach (['buffers', 'images'] as $k) {
        foreach ($json[$k] ?? [] as $b) {
            if (isset($b['uri']) && strpos((string)$b['uri'], 'data:') !== 0) {
                throw new InvalidArgumentException('El modelo usa archivos aparte (' . basename((string)$b['uri']) . '). Exportalo como .glb con las texturas incluidas.');
            }
        }
    }
    if (empty($json['meshes'])) throw new InvalidArgumentException('El modelo no tiene ninguna pieza (malla).');
    return ['mallas' => count($json['meshes']), 'texturas' => count($json['images'] ?? [])];
}

/** Valida y guarda el .glb subido. Devuelve el nombre del archivo. */
function disenador_procesar_modelo(int $product_id, array $f): string {
    $err = $f['error'] ?? UPLOAD_ERR_NO_FILE;
    if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
        throw new InvalidArgumentException('El modelo supera el máximo que acepta el servidor (' . round(disenador_limite_subida() / 1048576, 1) . ' MB).');
    }
    if ($err !== UPLOAD_ERR_OK) throw new InvalidArgumentException('No se pudo subir el modelo (código ' . (int)$err . ').');
    if ($f['size'] > DISENADOR_MODELO_MAX_BYTES) {
        throw new InvalidArgumentException('El modelo supera los ' . (DISENADOR_MODELO_MAX_BYTES >> 20) . ' MB. Simplificalo o achicá las texturas.');
    }
    disenador_validar_glb($f['tmp_name']);
    $hash = substr(sha1_file($f['tmp_name']) . bin2hex(random_bytes(2)), 0, 12);
    $nombre = "modelo-{$product_id}-{$hash}.glb";
    $destino = disenador_storage_dir() . '/' . $nombre;
    $ok = is_uploaded_file($f['tmp_name']) ? move_uploaded_file($f['tmp_name'], $destino) : copy($f['tmp_name'], $destino);
    if (!$ok) throw new RuntimeException('No se pudo guardar el modelo.');
    @chmod($destino, 0644);
    return $nombre;
}

function disenador_borrar_modelo(string $modelo): void {
    if (!preg_match('/^modelo-\d+-[a-f0-9]{12}\.glb$/', $modelo)) return;
    @unlink(disenador_storage_dir() . '/' . $modelo);
}

function disenador_guardar_jpeg($src, string $destino, int $lado, int $calidad): void {
    $w = imagesx($src); $h = imagesy($src);
    $k = min(1, $lado / max($w, $h));
    $nw = max(1, (int)round($w * $k)); $nh = max(1, (int)round($h * $k));
    $dst = imagecreatetruecolor($nw, $nh);
    imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255)); // fondo blanco para PNG transparentes
    imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
    imageinterlace($dst, true);
    if (!imagejpeg($dst, $destino, $calidad)) throw new RuntimeException('No se pudo guardar la foto.');
    imagedestroy($dst);
}

function disenador_mini_de(string $foto): string { return 'mini-' . substr($foto, 5); }

function disenador_borrar_foto(string $foto): void {
    if (!preg_match('/^foto-\d+-[a-f0-9]{12}\.jpg$/', $foto)) return;
    $dir = disenador_storage_dir();
    @unlink($dir . '/' . $foto);
    @unlink($dir . '/' . disenador_mini_de($foto));
}

/** Ruta absoluta de un archivo del diseñador, validando el nombre. */
function disenador_ruta_archivo(string $nombre): ?string {
    if (!preg_match('/^(foto|mini)-\d+-[a-f0-9]{12}\.jpg$|^modelo-\d+-[a-f0-9]{12}\.glb$/', $nombre)) return null;
    $p = disenador_storage_dir() . '/' . $nombre;
    return is_file($p) ? $p : null;
}

/** Pide al diseñador que sincronice el catálogo ahora. */
function disenador_disparar_sync(): array {
    $cfg = disenador_config();
    if (empty($cfg['app_sync_url']) || empty($cfg['app_sync_token'])) {
        return ['ok' => false, 'error' => 'Falta configurar app_sync_url y app_sync_token en integracion.config.php.'];
    }
    $ch = curl_init($cfg['app_sync_url']);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => '',
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 120,
        CURLOPT_HTTPHEADER => ['X-Sync-Token: ' . $cfg['app_sync_token'], 'Accept: application/json'],
    ]);
    $body = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($body === false) return ['ok' => false, 'error' => 'No se pudo contactar al diseñador: ' . $err];
    $json = json_decode($body, true);
    if ($code !== 200 || !is_array($json)) {
        return ['ok' => false, 'error' => 'El diseñador respondió ' . $code . ': ' . ($json['error'] ?? substr(strip_tags($body), 0, 200))];
    }
    return $json;
}

/**
 * Bloque "Medidas para el diseñador" en la ficha del producto (producto_ver.php).
 * Se agrega con UNA línea en esa página.
 */
function disenador_ficha_render(int $product_id): void {
    try {
        $m = disenador_medidas($product_id);
    } catch (Throwable $e) {
        echo '<div class="alert alert-warning mt-4">Medidas para el diseñador: falta crear la tabla <code>product_medidas</code> (ver sql/disenador_erp.sql).</div>';
        return;
    }
    $volver = 'producto_ver.php?id=' . $product_id;
    $h = function ($v) { return htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8'); };
    $pend = disenador_medidas_pendientes($m);
    ?>
  <div class="card shadow-sm mt-4" id="disenador">
    <div class="card-body">
      <div class="d-flex justify-content-between align-items-center mb-3">
        <h6 class="mb-0">Medidas para el diseñador de gimnasios</h6>
        <?php if ($pend): ?><span class="badge text-bg-warning">Medidas pendientes</span>
        <?php else: ?><span class="badge text-bg-success">Completo</span><?php endif; ?>
      </div>
      <?php disenador_form_medidas($m, $volver, $h); ?>
      <p class="small text-muted mt-2 mb-0">
        En centímetros. <strong>Ancho</strong> es el frente de la máquina y <strong>largo</strong> la profundidad.
        El diseñador lee estos datos en vivo: los cambios se ven en menos de un minuto
        (<a href="<?= $h(url('disenador_maquinas.php')) ?>">actualizar ya</a>).
      </p>
    </div>
  </div>
    <?php
}

/** Formulario de medidas reutilizado por la ficha y por el listado. */
function disenador_form_medidas(array $m, string $volver, callable $h): void {
    $pid = (int)$m['product_id'];
    ?>
      <form class="row g-2 align-items-end" method="post" enctype="multipart/form-data"
            action="<?= $h(url('disenador_maquinas.php')) ?>">
        <?= csrf_field() ?>
        <input type="hidden" name="action" value="guardar">
        <input type="hidden" name="product_id" value="<?= $pid ?>">
        <input type="hidden" name="volver" value="<?= $h($volver) ?>">
        <div class="col-4 col-md-2">
          <label class="form-label small mb-1">Ancho</label>
          <input name="ancho_cm" type="number" inputmode="numeric" min="1" max="<?= DISENADOR_MEDIDA_MAX ?>" class="form-control" value="<?= $h($m['ancho_cm']) ?>">
        </div>
        <div class="col-4 col-md-2">
          <label class="form-label small mb-1">Largo</label>
          <input name="largo_cm" type="number" inputmode="numeric" min="1" max="<?= DISENADOR_MEDIDA_MAX ?>" class="form-control" value="<?= $h($m['largo_cm']) ?>">
        </div>
        <div class="col-4 col-md-2">
          <label class="form-label small mb-1">Alto</label>
          <input name="alto_cm" type="number" inputmode="numeric" min="1" max="<?= DISENADOR_MEDIDA_MAX ?>" class="form-control" value="<?= $h($m['alto_cm']) ?>">
        </div>
        <div class="col-6 col-md-2">
          <label class="form-label small mb-1">Espacio de uso</label>
          <input name="espacio_uso_cm" type="number" inputmode="numeric" min="0" max="300" class="form-control" value="<?= $h($m['espacio_uso_cm']) ?>">
        </div>
        <div class="col-6 col-md-4">
          <label class="form-label small mb-1">Categoría</label>
          <select name="categoria" class="form-select">
            <option value="">(sin categoría)</option>
            <?php foreach (DISENADOR_CATEGORIAS as $c): ?>
              <option <?= $m['categoria'] === $c ? 'selected' : '' ?>><?= $h($c) ?></option>
            <?php endforeach; ?>
          </select>
        </div>
        <div class="col-12 col-md-8">
          <label class="form-label small mb-1">Foto (JPG o PNG, se achica sola)</label>
          <div class="d-flex gap-2 align-items-center">
            <?php if ($m['foto_archivo']): ?>
              <img src="<?= $h(url('disenador_maquinas.php?ver=' . rawurlencode(disenador_mini_de($m['foto_archivo'])))) ?>"
                   alt="" width="56" height="56" style="object-fit:cover" class="rounded border">
            <?php endif; ?>
            <input name="foto" type="file" accept="image/jpeg,image/png" class="form-control">
          </div>
          <?php if ($m['foto_archivo']): ?>
            <div class="form-check mt-1">
              <input class="form-check-input" type="checkbox" name="quitar_foto" value="1" id="qf<?= $pid ?>">
              <label class="form-check-label small" for="qf<?= $pid ?>">Quitar la foto actual</label>
            </div>
          <?php endif; ?>
        </div>
        <div class="col-12 col-md-8">
          <label class="form-label small mb-1">Modelo 3D (opcional, .glb hasta <?= round(min(DISENADOR_MODELO_MAX_BYTES, disenador_limite_subida()) / 1048576) ?> MB)</label>
          <div class="d-flex gap-2 align-items-center">
            <?php if ($m['modelo_archivo']): ?>
              <a class="btn btn-sm btn-outline-secondary text-nowrap" href="<?= $h(url('disenador_maquinas.php?ver=' . rawurlencode($m['modelo_archivo']))) ?>"><i class="bi bi-box"></i> Bajar el actual</a>
            <?php endif; ?>
            <input name="modelo" type="file" accept=".glb,model/gltf-binary" class="form-control">
          </div>
          <?php if ($m['modelo_archivo']): ?>
            <div class="form-check mt-1">
              <input class="form-check-input" type="checkbox" name="quitar_modelo" value="1" id="qm<?= $pid ?>">
              <label class="form-check-label small" for="qm<?= $pid ?>">Quitar el modelo (vuelve a verse como caja con la foto)</label>
            </div>
          <?php else: ?>
            <div class="form-text">Sin modelo, el diseñador muestra una caja con las medidas y la foto.</div>
          <?php endif; ?>
        </div>
        <div class="col-12 col-md-4 d-grid">
          <button class="btn btn-primary">Guardar medidas</button>
        </div>
      </form>
    <?php
}

// =============================================================================
// Pedidos web (etapa 3): llegan por integracion/pedidos.php, se aceptan o rechazan
// en public/disenador_pedidos.php.
// =============================================================================

const DISENADOR_ROLES_PEDIDOS = ['ADMIN', 'VENTAS'];
const DISENADOR_MARCA_OBS = '[Diseñador web]';

/** Texto limpio de largo máximo $max (sin saltos raros). */
function disenador_texto($v, int $max): string {
    $v = trim(preg_replace('/[\x00-\x09\x0B-\x1F\x7F]+/u', ' ', (string)$v));
    return mb_substr($v, 0, $max);
}

/**
 * Guarda un pedido que manda el diseñador. Idempotente por `clave`:
 * si ya existe, devuelve el mismo id sin tocar nada.
 * @return array{id:int, duplicado:bool, estado:string}
 */
function disenador_pedido_recibir(array $d): array {
    $clave = (string)($d['clave'] ?? '');
    if (!preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $clave)) {
        throw new InvalidArgumentException('Clave de pedido inválida.');
    }
    $existe = db()->prepare('SELECT id, estado FROM disenador_pedidos WHERE clave = ?');
    $existe->execute([$clave]);
    if ($r = $existe->fetch(PDO::FETCH_ASSOC)) return ['id' => (int)$r['id'], 'duplicado' => true, 'estado' => $r['estado']];

    $nombre = disenador_texto($d['nombre'] ?? '', 120);
    $telefono = disenador_texto($d['telefono'] ?? '', 30);
    $gym = disenador_texto($d['gym'] ?? '', 120);
    $numero = disenador_texto($d['numero_web'] ?? '', 20);
    if ($nombre === '' || $telefono === '' || $gym === '' || !preg_match('/^W-\d{1,12}$/', $numero)) {
        throw new InvalidArgumentException('Faltan datos del cliente o del pedido.');
    }
    $vence = (string)($d['vence'] ?? '');
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $vence)) throw new InvalidArgumentException('Fecha de vencimiento inválida.');
    $url = function ($u) { $u = (string)$u; return preg_match('~^https?://[^\s<>"]{1,250}$~', $u) ? $u : null; };

    $items = $d['items'] ?? null;
    if (!is_array($items) || !$items || count($items) > 200) throw new InvalidArgumentException('El pedido no tiene máquinas.');
    $prod = db()->prepare("SELECT id, codigo, nombre FROM products WHERE id = ? AND tipo = 'PT'");
    $limpios = [];
    $suma = 0;
    foreach ($items as $it) {
        $pid = (int)($it['product_id'] ?? 0);
        $cant = (float)($it['cant'] ?? 0);
        $precio = round((float)($it['precio_unit'] ?? -1), 2);
        if ($cant <= 0 || $cant > 1000 || $precio < 0) throw new InvalidArgumentException('Ítem inválido.');
        $prod->execute([$pid]);
        $p = $prod->fetch(PDO::FETCH_ASSOC);
        if (!$p) throw new InvalidArgumentException("La máquina $pid no existe como producto terminado.");
        $sub = round($cant * $precio, 2);
        $suma += (int)round($sub * 100);
        $limpios[] = [$pid, $p['codigo'], $p['nombre'], $cant, $precio, $sub];
    }
    $neto = round((float)($d['neto'] ?? -1), 2);
    if (abs($neto - $suma / 100) > 0.011) throw new InvalidArgumentException('El total no coincide con los ítems.');
    $factura = !empty($d['factura']) ? 1 : 0;
    $ivaPct = round((float)($d['iva_pct'] ?? 21), 2);
    $iva = $factura ? round($neto * $ivaPct / 100, 2) : 0.0;
    $total = round($neto + $iva, 2);

    $pdo = db();
    $pdo->beginTransaction();
    try {
        $pdo->prepare('INSERT INTO disenador_pedidos (clave, numero_web, nombre, telefono, gym, comentario, factura, iva_pct, neto, iva, total, vence, pdf_url, plano_url)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
            ->execute([$clave, $numero, $nombre, $telefono, $gym, disenador_texto($d['comentario'] ?? '', 500) ?: null,
                       $factura, $ivaPct, $neto, $iva, $total, $vence, $url($d['pdf_url'] ?? ''), $url($d['plano_url'] ?? '')]);
        $id = (int)$pdo->lastInsertId();
        $ins = $pdo->prepare('INSERT INTO disenador_pedido_items (pedido_id, product_id, codigo, nombre, cant, precio_unit, subtotal) VALUES (?,?,?,?,?,?,?)');
        foreach ($limpios as $l) $ins->execute(array_merge([$id], $l));
        $pdo->commit();
    } catch (PDOException $e) {
        $pdo->rollBack();
        // Dos envíos simultáneos con la misma clave: gana uno, el otro devuelve ese.
        if ($e->getCode() === '23000') {
            $existe->execute([$clave]);
            if ($r = $existe->fetch(PDO::FETCH_ASSOC)) return ['id' => (int)$r['id'], 'duplicado' => true, 'estado' => $r['estado']];
        }
        throw $e;
    }
    return ['id' => $id, 'duplicado' => false, 'estado' => 'PENDIENTE'];
}

function disenador_pedido(int $id): ?array {
    $st = db()->prepare('SELECT * FROM disenador_pedidos WHERE id = ?');
    $st->execute([$id]);
    $p = $st->fetch(PDO::FETCH_ASSOC);
    if (!$p) return null;
    // Precio actual de lista para avisar si cambió desde que se cotizó.
    $it = db()->prepare('SELECT i.*, pr.precio_std AS precio_actual, pr.activo AS producto_activo
                         FROM disenador_pedido_items i LEFT JOIN products pr ON pr.id = i.product_id
                         WHERE i.pedido_id = ? ORDER BY i.id');
    $it->execute([$id]);
    $p['items'] = $it->fetchAll(PDO::FETCH_ASSOC);
    return $p;
}

/** Clientes que podrían ser el mismo (por teléfono, nombre o gimnasio). */
function disenador_clientes_parecidos(array $p, int $max = 8): array {
    $dig = preg_replace('/\D/', '', (string)$p['telefono']);
    $cola = strlen($dig) >= 6 ? substr($dig, -7) : '';
    $st = db()->prepare("SELECT id, nombre, gym, telefono, cuit_dni FROM customers
                         WHERE COALESCE(activo,1) = 1 AND (
                           (? <> '' AND REPLACE(REPLACE(REPLACE(REPLACE(telefono,' ',''),'-',''),'+',''),'(','') LIKE ?)
                           OR (? <> '' AND nombre LIKE ?) OR (? <> '' AND gym LIKE ?))
                         ORDER BY nombre LIMIT " . (int)$max);
    // Nombres muy cortos coincidirían con medio padrón: se ignoran. Se escapan % y _.
    $like = function ($v) { $v = trim((string)$v); return mb_strlen($v) >= 3 ? $v : ''; };
    $n = $like($p['nombre']); $g = $like($p['gym']);
    $esc = function ($v) { return '%' . addcslashes($v, '%_\\') . '%'; };
    $st->execute([$cola, '%' . $cola . '%', $n, $esc($n), $g, $esc($g)]);
    return $st->fetchAll(PDO::FETCH_ASSOC);
}

function disenador_buscar_clientes(string $q, int $max = 20): array {
    $q = trim($q);
    if (mb_strlen($q) < 2) return [];
    $st = db()->prepare("SELECT id, nombre, gym, telefono, cuit_dni FROM customers
                         WHERE COALESCE(activo,1) = 1 AND (nombre LIKE ? OR gym LIKE ? OR telefono LIKE ? OR cuit_dni LIKE ?)
                         ORDER BY nombre LIMIT " . (int)$max);
    $like = '%' . $q . '%';
    $st->execute([$like, $like, $like, $like]);
    return $st->fetchAll(PDO::FETCH_ASSOC);
}

/** Corta si la columna orders.estado todavía no tiene el valor PRESUPUESTO. */
function disenador_verificar_enum_presupuesto(): void {
    $c = db()->query("SHOW COLUMNS FROM orders LIKE 'estado'")->fetch(PDO::FETCH_ASSOC);
    if (!$c || stripos((string)$c['Type'], "'PRESUPUESTO'") === false) {
        throw new RuntimeException("La base no admite presupuestos: falta el valor PRESUPUESTO en orders.estado (ver update_orders_enum.php).");
    }
}

/**
 * Acepta un pedido web: usa el cliente elegido o crea uno nuevo, y genera un
 * presupuesto (orders.estado = 'PRESUPUESTO') con los precios cotizados.
 * @param array|null $nuevo datos del cliente nuevo si $customer_id es 0
 * @return int orders.id
 */
function disenador_pedido_aceptar(int $pedido_id, int $customer_id, ?array $nuevo, int $user_id): int {
    require_once __DIR__ . '/money.php';
    disenador_verificar_enum_presupuesto();
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $st = $pdo->prepare('SELECT * FROM disenador_pedidos WHERE id = ? FOR UPDATE');
        $st->execute([$pedido_id]);
        $p = $st->fetch(PDO::FETCH_ASSOC);
        if (!$p) throw new InvalidArgumentException('El pedido no existe.');
        if ($p['estado'] !== 'PENDIENTE') throw new InvalidArgumentException('Ese pedido ya fue ' . strtolower($p['estado']) . '.');

        if ($customer_id > 0) {
            $c = $pdo->prepare('SELECT id FROM customers WHERE id = ?');
            $c->execute([$customer_id]);
            if (!$c->fetchColumn()) throw new InvalidArgumentException('El cliente elegido no existe.');
        } else {
            $n = $nuevo ?? [];
            $nombre = disenador_texto($n['nombre'] ?? '', 150);
            if ($nombre === '') throw new InvalidArgumentException('Escribí el nombre del cliente nuevo.');
            $pdo->prepare('INSERT INTO customers (nombre, gym, cuit_dni, telefono, email, condicion_iva, notas) VALUES (?,?,?,?,?,?,?)')
                ->execute([
                    $nombre,
                    disenador_texto($n['gym'] ?? '', 150) ?: null,
                    disenador_texto($n['cuit_dni'] ?? '', 20) ?: null,
                    disenador_texto($n['telefono'] ?? '', 30) ?: null,
                    disenador_texto($n['email'] ?? '', 120) ?: null,
                    disenador_texto($n['condicion_iva'] ?? '', 50) ?: null,
                    'Alta desde el diseñador web, pedido ' . $p['numero_web'] . '.',
                ]);
            $customer_id = (int)$pdo->lastInsertId();
        }

        $it = $pdo->prepare('SELECT product_id, cant, precio_unit, subtotal FROM disenador_pedido_items WHERE pedido_id = ? ORDER BY id');
        $it->execute([$pedido_id]);
        $items = $it->fetchAll(PDO::FETCH_ASSOC);
        if (!$items) throw new InvalidArgumentException('El pedido no tiene ítems.');

        // Mismos cálculos que un presupuesto cargado a mano (pedido_nuevo.php, sin descuento ni seña).
        $total_bruto = money_sum(array_column($items, 'subtotal'));
        $incluye_iva = (int)$p['factura'];
        $b = iva_breakdown($total_bruto, (bool)$incluye_iva);
        $saldo = max(0, money_round($b['total']));
        $obs = DISENADOR_MARCA_OBS . ' Pedido ' . $p['numero_web'] . ' · ' . $p['gym'] . ' · ' . $p['nombre'] . ' · Tel. ' . $p['telefono']
             . ($p['comentario'] ? "\nComentario del cliente: " . $p['comentario'] : '')
             . ($p['plano_url'] ? "\nPlano: " . $p['plano_url'] : '')
             . ($p['pdf_url'] ? "\nPresupuesto enviado (PDF): " . $p['pdf_url'] : '');

        $pdo->prepare("INSERT INTO orders (customer_id, machine_id, cliente_manual, cliente_manual_contacto, fecha, fecha_entrega, estado, total_bruto, descuento, total_neto, senia, saldo, observaciones, transporte_bonificado, empresa_transporte, created_by, incluye_iva, financing_enabled, financing_installments, financing_base_amount, financing_surcharge_amount, financing_total, financing_installment_amount)
                       VALUES (?,?,NULL,NULL,?,NULL,'PRESUPUESTO',?,0,?,0,?,?,0,NULL,?,?,0,NULL,?,0,?,0)")
            ->execute([$customer_id, (int)$items[0]['product_id'], date('Y-m-d H:i:s'), $total_bruto, $total_bruto, $saldo, $obs,
                       $user_id, $incluye_iva, $saldo, $saldo]);
        $order_id = (int)$pdo->lastInsertId();
        $ins = $pdo->prepare('INSERT INTO order_items (order_id, product_id, cant, precio_unit, subtotal) VALUES (?,?,?,?,?)');
        foreach ($items as $i) $ins->execute([$order_id, $i['product_id'], $i['cant'], $i['precio_unit'], $i['subtotal']]);

        $pdo->prepare("UPDATE disenador_pedidos SET estado = 'ACEPTADO', order_id = ?, customer_id = ?, resuelto_por = ?, resuelto_at = NOW() WHERE id = ?")
            ->execute([$order_id, $customer_id, $user_id, $pedido_id]);
        $pdo->commit();
        return $order_id;
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
}

function disenador_pedido_rechazar(int $pedido_id, string $motivo, int $user_id): void {
    $st = db()->prepare("UPDATE disenador_pedidos SET estado = 'RECHAZADO', motivo = ?, resuelto_por = ?, resuelto_at = NOW()
                         WHERE id = ? AND estado = 'PENDIENTE'");
    $st->execute([disenador_texto($motivo, 255) ?: null, $user_id, $pedido_id]);
    if ($st->rowCount() === 0) throw new InvalidArgumentException('El pedido no existe o ya fue resuelto.');
}

function disenador_pedidos_pendientes(): int {
    try { return (int)db()->query("SELECT COUNT(*) FROM disenador_pedidos WHERE estado = 'PENDIENTE'")->fetchColumn(); }
    catch (Throwable $e) { return 0; }
}
