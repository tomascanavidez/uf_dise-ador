<?php
/**
 * Planos: validación del JSON y guardado con control de versión.
 *
 * Formato, versión 2 (todo en centímetros, x hacia la derecha, y hacia abajo):
 * { "version": 2, "unidad": "cm", "pisos": [ piso, ... ] }
 * piso = {
 *   "id", "nombre",
 *   "salon":     { "puntos": [[x,y],...], "espesor": 15, "alto": 300 },
 *   "aberturas": [{ "id", "tipo": "puerta"|"ventana"|"espejo", "pared": i, "desde": cm, "ancho": cm, "abre": 1|-1 }],
 *   "columnas":  [{ "id", "x", "y", "ancho", "largo" }],                   // x,y = centro
 *   "maquinas":  [{ "id", "maquinaId": erp_product_id, "x", "y", "rot" }], // x,y = centro, rot en grados
 *   "elementos": [{ "id", "tipo", "x", "y", "rot", "ancho", "largo" }]    // escaleras, baños, seguridad
 * }
 * La pared i va de puntos[i] a puntos[i+1] (la última cierra con el primero).
 * El espejo no corta la pared: va sobre su cara interior; "ancho" es su largo (se cotiza por metro).
 * La versión 1 (un solo salón, sin "pisos") se acepta y se convierte en "Planta baja".
 */

const PLANO_COORD_MAX = 10000;   // 100 m
const PLANO_MAX_PUNTOS = 60;
const PLANO_MAX_MAQUINAS = 400;
const PLANO_MAX_ABERTURAS = 120;
const PLANO_MAX_COLUMNAS = 120;
const PLANO_MAX_ELEMENTOS = 200;
const PLANO_MAX_PISOS = 10;
const PLANO_ELEMENTOS = ['escalera_recta', 'escalera_caracol', 'bano', 'vestuario', 'matafuegos', 'boca_incendio',
    'botiquin', 'dea', 'luz_emergencia', 'salida_emergencia'];

function plano_num($v, string $campo, float $min, float $max): float {
    if (!is_int($v) && !is_float($v) && !(is_string($v) && is_numeric($v))) throw new ErrorCliente("Plano inválido: $campo no es un número.");
    $n = (float)$v;
    if (!is_finite($n) || $n < $min || $n > $max) throw new ErrorCliente("Plano inválido: $campo fuera de rango.");
    return round($n, 1);
}

function plano_id($v): string {
    $v = (string)$v;
    if (!preg_match('/^[A-Za-z0-9_-]{1,32}$/', $v)) throw new ErrorCliente('Plano inválido: identificador de elemento.');
    return $v;
}

function plano_lista($v, string $campo, int $max): array {
    if ($v === null) return [];
    if (!is_array($v) || ($v && array_keys($v) !== range(0, count($v) - 1))) throw new ErrorCliente("Plano inválido: $campo.");
    if (count($v) > $max) throw new ErrorCliente("El plano tiene demasiados elementos en $campo (máximo $max).");
    return $v;
}

/** Valida y devuelve el documento (versión 2) con solo los campos conocidos. */
function plano_normalizar($d): array {
    if (!is_array($d)) throw new ErrorCliente('Plano inválido.');
    if (!isset($d['pisos'])) $d = ['pisos' => [array_merge($d, ['id' => 'p0', 'nombre' => 'Planta baja'])]];
    $pisos = plano_lista($d['pisos'], 'pisos', PLANO_MAX_PISOS);
    if (!$pisos) throw new ErrorCliente('El plano necesita al menos un piso.');
    $ids = [];
    $out = ['version' => 2, 'unidad' => 'cm', 'pisos' => []];
    foreach ($pisos as $i => $p) $out['pisos'][] = plano_normalizar_piso($p, $ids, $i);
    return $out;
}

/** Valida un piso. $ids junta los identificadores de todo el documento (no se pueden repetir). */
function plano_normalizar_piso($p, array &$ids, int $n): array {
    if (!is_array($p)) throw new ErrorCliente('Plano inválido: piso.');
    $M = PLANO_COORD_MAX;
    $s = $p['salon'] ?? null;
    if (!is_array($s)) throw new ErrorCliente('Plano inválido: falta el salón.');

    $puntos = [];
    foreach (plano_lista($s['puntos'] ?? null, 'puntos', PLANO_MAX_PUNTOS) as $i => $pt) {
        if (!is_array($pt) || count($pt) !== 2) throw new ErrorCliente('Plano inválido: punto del salón.');
        $puntos[] = [plano_num($pt[0], "punto $i", -$M, $M), plano_num($pt[1], "punto $i", -$M, $M)];
    }
    if (count($puntos) < 3) throw new ErrorCliente('El salón necesita al menos 3 esquinas.');
    $nParedes = count($puntos);

    $nombre = trim(preg_replace('/\s+/u', ' ', (string)($p['nombre'] ?? '')));
    $out = [
        'id'      => plano_id($p['id'] ?? ('p' . $n)),
        'nombre'  => mb_substr($nombre, 0, 40) ?: ($n === 0 ? 'Planta baja' : "Piso $n"),
        'salon'   => [
            'puntos'  => $puntos,
            'espesor' => plano_num($s['espesor'] ?? 15, 'espesor', 5, 100),
            'alto'    => plano_num($s['alto'] ?? 300, 'alto', 150, 2000),
        ],
        'aberturas' => [],
        'columnas'  => [],
        'maquinas'  => [],
        'elementos' => [],
    ];

    $unico = function (string $id) use (&$ids) {
        if (isset($ids[$id])) throw new ErrorCliente('Plano inválido: identificador repetido.');
        $ids[$id] = true;
        return $id;
    };

    foreach (plano_lista($p['aberturas'] ?? [], 'aberturas', PLANO_MAX_ABERTURAS) as $a) {
        if (!is_array($a)) throw new ErrorCliente('Plano inválido: abertura.');
        $tipo = $a['tipo'] ?? '';
        if (!in_array($tipo, ['puerta', 'ventana', 'espejo'], true)) throw new ErrorCliente('Plano inválido: tipo de abertura.');
        $pared = (int)plano_num($a['pared'] ?? -1, 'pared', 0, $nParedes - 1);
        $out['aberturas'][] = [
            'id'    => $unico(plano_id($a['id'] ?? '')),
            'tipo'  => $tipo,
            'pared' => $pared,
            'desde' => plano_num($a['desde'] ?? 0, 'posición de abertura', 0, 2 * $M),
            'ancho' => plano_num($a['ancho'] ?? 90, 'ancho de abertura', 30, 2000),
            'abre'  => (($a['abre'] ?? 1) < 0) ? -1 : 1,
        ];
    }

    foreach (plano_lista($p['columnas'] ?? [], 'columnas', PLANO_MAX_COLUMNAS) as $c) {
        if (!is_array($c)) throw new ErrorCliente('Plano inválido: columna.');
        $out['columnas'][] = [
            'id'    => $unico(plano_id($c['id'] ?? '')),
            'x'     => plano_num($c['x'] ?? 0, 'columna x', -$M, $M),
            'y'     => plano_num($c['y'] ?? 0, 'columna y', -$M, $M),
            'ancho' => plano_num($c['ancho'] ?? 30, 'ancho de columna', 5, 500),
            'largo' => plano_num($c['largo'] ?? 30, 'largo de columna', 5, 500),
        ];
    }

    foreach (plano_lista($p['maquinas'] ?? [], 'maquinas', PLANO_MAX_MAQUINAS) as $m) {
        if (!is_array($m)) throw new ErrorCliente('Plano inválido: máquina.');
        $rot = fmod(plano_num($m['rot'] ?? 0, 'rotación', -3600, 3600), 360);
        if ($rot < 0) $rot += 360;
        $out['maquinas'][] = [
            'id'        => $unico(plano_id($m['id'] ?? '')),
            'maquinaId' => (int)plano_num($m['maquinaId'] ?? 0, 'máquina', 1, 2147483647),
            'x'         => plano_num($m['x'] ?? 0, 'máquina x', -$M, $M),
            'y'         => plano_num($m['y'] ?? 0, 'máquina y', -$M, $M),
            'rot'       => round($rot, 1),
        ];
    }

    foreach (plano_lista($p['elementos'] ?? [], 'elementos', PLANO_MAX_ELEMENTOS) as $e) {
        if (!is_array($e)) throw new ErrorCliente('Plano inválido: elemento.');
        $tipo = $e['tipo'] ?? '';
        if (!in_array($tipo, PLANO_ELEMENTOS, true)) throw new ErrorCliente('Plano inválido: tipo de elemento.');
        $rot = fmod(plano_num($e['rot'] ?? 0, 'rotación', -3600, 3600), 360);
        if ($rot < 0) $rot += 360;
        $out['elementos'][] = [
            'id'    => $unico(plano_id($e['id'] ?? '')),
            'tipo'  => $tipo,
            'x'     => plano_num($e['x'] ?? 0, 'elemento x', -$M, $M),
            'y'     => plano_num($e['y'] ?? 0, 'elemento y', -$M, $M),
            'rot'   => round($rot, 1),
            'ancho' => plano_num($e['ancho'] ?? 50, 'ancho de elemento', 10, 2000),
            'largo' => plano_num($e['largo'] ?? 50, 'largo de elemento', 10, 2000),
        ];
    }
    $unico($out['id']);
    return $out;
}

function plano_nombre($v): string {
    $n = trim(preg_replace('/\s+/u', ' ', (string)$v));
    $n = mb_substr($n, 0, 80);
    return $n === '' ? 'Mi gimnasio' : $n;
}

function plano_token_valido(string $t): bool { return (bool)preg_match('/^[a-f0-9]{32}$/', $t); }

function plano_buscar(string $token): array {
    if (!plano_token_valido($token)) throw new ErrorCliente('Plano inexistente.', 404);
    $st = db()->prepare('SELECT id, nombre, datos, version, updated_at FROM planos WHERE token_hash = ?');
    $st->execute([hash('sha256', $token)]);
    $r = $st->fetch();
    if (!$r) throw new ErrorCliente('Plano inexistente.', 404);
    return $r;
}

function plano_crear(array $body): array {
    limite_verificar('plano_crear', 40, 3600);
    $datos = plano_normalizar($body['datos'] ?? null);
    $token = bin2hex(random_bytes(16));
    db()->prepare('INSERT INTO planos (token_hash, nombre, datos, version, ip_hash) VALUES (?,?,?,1,?)')
        ->execute([hash('sha256', $token), plano_nombre($body['nombre'] ?? ''), json_encode($datos), ip_hash()]);
    return ['token' => $token, 'version' => 1];
}

function plano_obtener(string $token): array {
    $r = plano_buscar($token);
    return [
        'token'   => $token,
        'nombre'  => $r['nombre'],
        'version' => (int)$r['version'],
        'datos'   => json_decode($r['datos'], true),
        'actualizado' => $r['updated_at'],
    ];
}

/** Guarda si la versión coincide; si no, 409 con la versión del servidor. */
function plano_guardar(string $token, array $body): array {
    $r = plano_buscar($token);
    $datos = plano_normalizar($body['datos'] ?? null);
    $version = (int)($body['version'] ?? 0);
    $st = db()->prepare('UPDATE planos SET nombre = ?, datos = ?, version = version + 1 WHERE id = ? AND version = ?');
    $st->execute([plano_nombre($body['nombre'] ?? $r['nombre']), json_encode($datos), $r['id'], $version]);
    if ($st->rowCount() === 0) {
        $actual = plano_buscar($token);
        json_responder(['error' => 'El plano se modificó en otro dispositivo.', 'version_servidor' => (int)$actual['version']], 409);
    }
    return ['version' => $version + 1];
}
