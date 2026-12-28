<?php
/**
 * Catálogo de máquinas, leído EN VIVO del sistema principal (integracion/catalogo.php).
 *
 * El diseñador no guarda una copia propia del catálogo: lo pide al sistema principal y
 * solo lo retiene unos segundos (config erp.cache_segundos, 60 por defecto) para no
 * consultarlo en cada toque. Un cambio de precio, medida o foto en el sistema principal
 * se ve en el diseñador en menos de ese tiempo; el presupuesto consulta los precios
 * en el momento, sin esa espera.
 *
 * Si el sistema principal no responde se usa la última respuesta recibida, para que el
 * diseñador siga funcionando (con aviso en el log).
 *
 * Fotos y modelos: se bajan del sistema principal la primera vez que alguien los pide
 * (api/media/{nombre}). El nombre del archivo cambia con cada foto nueva, así que el
 * archivo guardado nunca queda viejo.
 */

const CATALOGO_PATRONES = [
    'foto'      => '/^foto-\d+-[a-f0-9]{12}\.jpg$/',
    'miniatura' => '/^mini-\d+-[a-f0-9]{12}\.jpg$/',
    'modelo'    => '/^modelo-\d+-[a-f0-9]{12}\.glb$/',
];

function catalogo_archivo_cache(): string {
    $d = APP_DIR . '/storage/cache';
    if (!is_dir($d)) @mkdir($d, 0775, true);
    return $d . '/catalogo.json';
}

/**
 * Catálogo normalizado: ['t' => hora de la consulta, 'moneda', 'maquinas' => [id => máquina], 'desde_cache' => bool].
 * @param int $maxEdad segundos que puede tener la respuesta guardada; 0 = consultar ya.
 */
function catalogo_erp(?int $maxEdad = null): array {
    static $mem = null;
    if ($maxEdad === null) $maxEdad = (int)(config('erp.cache_segundos') ?? 60);
    $vigente = function ($c) use ($maxEdad) { return is_array($c) && $maxEdad > 0 && time() - (int)$c['t'] <= $maxEdad; };
    if ($vigente($mem)) return $mem;

    $archivo = catalogo_archivo_cache();
    $previo = is_readable($archivo) ? json_decode((string)file_get_contents($archivo), true) : null;
    if ($vigente($previo)) return $mem = $previo + ['desde_cache' => false];

    // Una sola consulta a la vez: si otra request ya está preguntando, se usa lo último que hay.
    $lock = fopen($archivo . '.lock', 'c');
    $tengo = $lock ? flock($lock, LOCK_EX | ($previo ? LOCK_NB : 0)) : true;
    try {
        if (!$tengo) return $mem = $previo + ['desde_cache' => true];
        // Mientras esperaba el lock, otro proceso pudo actualizarlo.
        clearstatcache(true, $archivo);
        $reciente = is_readable($archivo) ? json_decode((string)file_get_contents($archivo), true) : null;
        if ($vigente($reciente) && $reciente['t'] !== ($previo['t'] ?? null)) {
            return $mem = $reciente + ['desde_cache' => false];
        }
        try {
            $data = erp_get_json('catalogo.php');
            $cat = catalogo_normalizar($data);
        } catch (Throwable $e) {
            if (is_array($previo)) {
                log_app('Catálogo: el sistema principal no respondió, se usa la última respuesta (' . date('d/m H:i', (int)$previo['t']) . '): ' . $e->getMessage());
                return $mem = $previo + ['desde_cache' => true];
            }
            throw new RuntimeException('No se pudo leer el catálogo del sistema principal: ' . $e->getMessage());
        }
        if (@file_put_contents($archivo . '.part', json_encode($cat, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) === false
            || !@rename($archivo . '.part', $archivo)) {
            log_app('Catálogo: no se puede escribir ' . $archivo . ' (permisos de app/storage/cache).');
        }
        if (random_int(1, 20) === 1) catalogo_limpiar_media($cat);
        return $mem = $cat + ['desde_cache' => false];
    } finally {
        if ($lock) { flock($lock, LOCK_UN); fclose($lock); }
    }
}

/** Valida la respuesta del sistema principal. Nada sin validar llega al navegador. */
function catalogo_normalizar($data): array {
    if (!is_array($data) || !isset($data['maquinas']) || !is_array($data['maquinas'])) {
        throw new RuntimeException('Respuesta del catálogo sin máquinas.');
    }
    $moneda = strtoupper(substr((string)($data['moneda'] ?? 'ARS'), 0, 3)) ?: 'ARS';
    $out = [];
    foreach ($data['maquinas'] as $m) {
        $id = (int)($m['id'] ?? 0);
        if ($id <= 0 || empty($m['codigo']) || empty($m['nombre'])) continue;
        $fila = [
            'id'             => $id,
            'codigo'         => mb_substr((string)$m['codigo'], 0, 50),
            'nombre'         => mb_substr((string)$m['nombre'], 0, 150),
            'categoria'      => isset($m['categoria']) && $m['categoria'] !== '' ? mb_substr((string)$m['categoria'], 0, 60) : null,
            'precio_neto'    => round(max(0, (float)($m['precio_neto'] ?? 0)), 2),
            'moneda'         => $moneda,
            'ancho_cm'       => catalogo_cm($m['ancho_cm'] ?? null),
            'largo_cm'       => catalogo_cm($m['largo_cm'] ?? null),
            'alto_cm'        => catalogo_cm($m['alto_cm'] ?? null),
            'espacio_uso_cm' => max(0, min(300, (int)($m['espacio_uso_cm'] ?? 60))),
            'video_url'      => catalogo_url($m['video_url'] ?? null),
        ];
        foreach (CATALOGO_PATRONES as $campo => $patron) {
            $n = $m[$campo] ?? null;
            $fila[$campo] = is_string($n) && preg_match($patron, $n) ? $n : null;
        }
        $out[$id] = $fila;
    }
    return ['t' => time(), 'moneda' => $moneda, 'maquinas' => $out];
}

/** Formato público de una máquina. */
function catalogo_publico(array $m): array {
    $media = function ($n) { return $n ? 'api/media/' . $n : null; };
    return [
        'id'                 => $m['id'],
        'codigo'             => $m['codigo'],
        'nombre'             => $m['nombre'],
        'categoria'          => $m['categoria'],
        'precio_neto'        => $m['precio_neto'],
        'moneda'             => $m['moneda'],
        'ancho_cm'           => $m['ancho_cm'],
        'largo_cm'           => $m['largo_cm'],
        'alto_cm'            => $m['alto_cm'],
        'espacio_uso_cm'     => $m['espacio_uso_cm'],
        'medidas_pendientes' => !$m['ancho_cm'] || !$m['largo_cm'],
        'foto'               => $media($m['foto']),
        'miniatura'          => $media($m['miniatura']),
        'modelo'             => $media($m['modelo']),
        'video_url'          => $m['video_url'],
    ];
}

/** Máquinas activas, con búsqueda y filtro de categoría opcionales. */
function catalogo_listar(string $q = '', string $categoria = ''): array {
    $sin = function ($s) { return mb_strtolower(strtr($s, ['á'=>'a','é'=>'e','í'=>'i','ó'=>'o','ú'=>'u','Á'=>'a','É'=>'e','Í'=>'i','Ó'=>'o','Ú'=>'u','ü'=>'u','Ü'=>'u'])); };
    $q = $sin($q);
    $lista = array_filter(catalogo_erp()['maquinas'], function ($m) use ($q, $categoria, $sin) {
        if ($categoria !== '' && $m['categoria'] !== $categoria) return false;
        return $q === '' || strpos($sin($m['nombre'] . ' ' . $m['codigo']), $q) !== false;
    });
    usort($lista, function ($a, $b) { return strcasecmp($a['nombre'], $b['nombre']); });
    return array_map('catalogo_publico', $lista);
}

/** Versión del catálogo: cambia con cualquier dato que venga del sistema principal. */
function catalogo_version(): string {
    return substr(sha1(json_encode(catalogo_erp()['maquinas'])), 0, 16);
}

/**
 * Archivo de foto o modelo. Si no está guardado todavía, se baja del sistema principal.
 * @return string|null ruta local, o null si el nombre no es válido o no existe
 */
function catalogo_media(string $nombre): ?string {
    $valido = false;
    foreach (CATALOGO_PATRONES as $p) if (preg_match($p, $nombre)) $valido = true;
    if (!$valido) return null;
    if (!is_dir(MEDIA_DIR)) @mkdir(MEDIA_DIR, 0775, true);
    $f = MEDIA_DIR . '/' . $nombre;
    if (is_file($f)) return $f;
    // Solo se bajan archivos que el catálogo actual nombra (no se usa el diseñador para leer otros).
    $usado = false;
    foreach (catalogo_erp()['maquinas'] as $m) {
        if (in_array($nombre, [$m['foto'], $m['miniatura'], $m['modelo']], true)) { $usado = true; break; }
    }
    if (!$usado) return null;
    erp_descargar($nombre, $f);
    return $f;
}

/** Fuerza la consulta al sistema principal (botón "Sincronizar ahora" del sistema principal). */
function sincronizar_catalogo(string $origen): array {
    try {
        $c = catalogo_erp(0);
    } catch (Throwable $e) {
        return ['ok' => false, 'error' => $e->getMessage()];
    }
    if ($c['desde_cache']) return ['ok' => false, 'error' => 'El sistema principal no respondió; se sigue usando la última respuesta.'];
    catalogo_limpiar_media($c);
    return ['ok' => true, 'origen' => $origen, 'total' => count($c['maquinas']), 'nuevas' => 0, 'actualizadas' => 0, 'desactivadas' => 0, 'avisos' => []];
}

function catalogo_cm($v): ?int {
    if ($v === null || $v === '') return null;
    $n = (int)$v;
    return ($n >= 1 && $n <= 2000) ? $n : null;
}

function catalogo_url($v): ?string {
    $v = trim((string)$v);
    if ($v === '' || !preg_match('~^https?://~i', $v) || !filter_var($v, FILTER_VALIDATE_URL)) return null;
    return mb_substr($v, 0, 255);
}

/** Borra fotos y modelos que el catálogo ya no usa (con un día de margen). */
function catalogo_limpiar_media(array $cat): void {
    $usados = [];
    foreach ($cat['maquinas'] as $m) foreach (['foto', 'miniatura', 'modelo'] as $k) if ($m[$k]) $usados[$m[$k]] = true;
    foreach (glob(MEDIA_DIR . '/*.{jpg,glb,part}', GLOB_BRACE) ?: [] as $f) {
        if (!isset($usados[basename($f)]) && filemtime($f) < time() - 86400) @unlink($f);
    }
}
