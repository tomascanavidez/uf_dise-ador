<?php
/** Cliente HTTP de la API /integracion del sistema principal. */

function erp_curl(string $url, array $opts = []) {
    $ch = curl_init($url);
    $verificar = config('erp.verificar_ssl') !== false;
    curl_setopt_array($ch, $opts + [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => (int)(config('erp.timeout') ?: 25),
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_SSL_VERIFYPEER => $verificar,
        CURLOPT_SSL_VERIFYHOST => $verificar ? 2 : 0,
        // Las dos cabeceras: algunos hostings compartidos descartan Authorization.
        CURLOPT_HTTPHEADER     => ['Authorization: Bearer ' . config('erp.token'), 'X-Integracion-Token: ' . config('erp.token'), 'Accept: application/json'],
        CURLOPT_USERAGENT      => 'ufg-disenador/1.0',
    ]);
    return $ch;
}

/** GET a un endpoint JSON. Lanza RuntimeException con un mensaje claro si falla. */
function erp_get_json(string $endpoint): array {
    $ch = erp_curl(rtrim(config('erp.url'), '/') . '/' . ltrim($endpoint, '/'));
    $body = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($body === false) throw new RuntimeException("No se pudo conectar con el sistema principal: $err");
    $json = json_decode($body, true);
    if ($code !== 200 || !is_array($json)) {
        $det = is_array($json) && isset($json['error']) ? $json['error'] : substr(trim(strip_tags((string)$body)), 0, 200);
        throw new RuntimeException("El sistema principal respondió $code: $det");
    }
    return $json;
}

/** Descarga un archivo de integracion/archivo.php a $destino (escritura atómica). */
function erp_descargar(string $nombre, string $destino): void {
    $tmp = $destino . '.part';
    $fh = fopen($tmp, 'wb');
    if (!$fh) throw new RuntimeException("No se puede escribir $tmp");
    $ch = erp_curl(rtrim(config('erp.url'), '/') . '/archivo.php?nombre=' . rawurlencode($nombre), [
        CURLOPT_RETURNTRANSFER => false, CURLOPT_FILE => $fh, CURLOPT_TIMEOUT => 120,
    ]);
    $ok = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    fclose($fh);
    if (!$ok || $code !== 200 || filesize($tmp) === 0) {
        @unlink($tmp);
        throw new RuntimeException("No se pudo descargar $nombre (HTTP $code)");
    }
    rename($tmp, $destino);
}

/**
 * POST JSON a un endpoint. Devuelve [código HTTP, cuerpo decodificado].
 * Lanza RuntimeException solo si no hubo respuesta (red caída, timeout).
 */
function erp_post_json(string $endpoint, array $datos): array {
    $ch = erp_curl(rtrim(config('erp.url'), '/') . '/' . ltrim($endpoint, '/'), [
        CURLOPT_POST       => true,
        CURLOPT_POSTFIELDS => json_encode($datos, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . config('erp.token'), 'X-Integracion-Token: ' . config('erp.token'), 'Accept: application/json', 'Content-Type: application/json'],
    ]);
    $body = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($body === false || $code === 0) throw new RuntimeException("No se pudo conectar con el sistema principal: $err");
    $json = json_decode((string)$body, true);
    if (!is_array($json)) $json = ['error' => substr(trim(strip_tags((string)$body)), 0, 200)];
    return [$code, $json];
}
