<?php
/**
 * Configuración de la integración con el diseñador de gimnasios.
 *
 * Copiar a `integracion.config.php` en la RAÍZ del sistema principal
 * (junto a .env, fuera de public/) y completar. No versionar la copia.
 *
 * Generar tokens con:  php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
 */
return [
    // Token que envía el diseñador para leer el catálogo y registrar pedidos.
    // Debe ser IGUAL a 'erp' => 'token' en el config.php del diseñador.
    'token' => 'CAMBIAR_POR_UN_TOKEN_LARGO',

    // Solo para desarrollo: acepta HTTP desde localhost o la red local.
    // En el hosting SIEMPRE false.
    'permitir_http_local' => false,

    // Botón "Sincronizar ahora" de disenador_maquinas.php: URL de la API del
    // diseñador y token. Debe ser IGUAL a 'sync_token' en el config.php del diseñador.
    'app_sync_url'   => 'https://disenador.ejemplo.com/api/sync',
    'app_sync_token' => 'CAMBIAR_POR_OTRO_TOKEN_LARGO',

    // Dirección pública del diseñador, para el enlace "Abrir diseñador".
    'app_url' => 'https://disenador.ejemplo.com/',
];
