<?php
/**
 * Configuración del diseñador de gimnasios.
 *
 * Copiar a `config.php` en esta misma carpeta (app/, FUERA de public_html)
 * y completar. config.php no se versiona.
 *
 * Generar tokens con:  php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
 */
return [
    'db' => [
        'host' => 'localhost',
        'name' => 'NOMBRE_BASE',
        'user' => 'USUARIO',
        'pass' => 'CLAVE',
    ],

    // API /integracion del sistema principal.
    'erp' => [
        'url'           => 'https://ERP.EJEMPLO.COM/integracion',  // sin barra final
        'token'         => 'CAMBIAR_TOKEN_INTEGRACION',              // = 'token' de integracion.config.php
        'verificar_ssl' => true,
        'timeout'       => 25,
        // El catálogo se lee en vivo del sistema principal; se retiene estos segundos
        // para no consultarlo en cada toque. Los presupuestos consultan los precios en el momento.
        'cache_segundos' => 60,
    ],

    // Token con el que el sistema principal pide "sincronizar ahora".
    // = 'app_sync_token' de integracion.config.php
    'sync_token' => 'CAMBIAR_TOKEN_SYNC',

    'empresa' => [
        'nombre'   => 'Universal Fitness Salta',
        'whatsapp' => '5493872515438',     // solo dígitos, formato internacional
    ],

    'presupuesto' => [
        'vigencia_dias' => 15,
        'iva_pct'       => 21.0,
    ],

    'app' => [
        // Dirección pública del diseñador, con barra final. Se usa en los enlaces
        // del PDF, de WhatsApp y del sistema principal. Vacío = se deduce de la request.
        'url'          => 'https://DISENADOR.EJEMPLO.COM/',
        'debug'        => false,   // true muestra el detalle de los errores. SIEMPRE false en el hosting.
        'zona_horaria' => 'America/Argentina/Buenos_Aires',
    ],
];
