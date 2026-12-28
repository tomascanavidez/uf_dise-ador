-- =============================================================================
-- schema.sql — Base propia del diseñador de gimnasios.
-- Idempotente: CREATE TABLE IF NOT EXISTS. Compatible con MySQL 5.7/8 y MariaDB 10.3+.
-- Todas las medidas en centímetros.
-- =============================================================================

-- Límite de pedidos por IP (sin login, para frenar abusos).
CREATE TABLE IF NOT EXISTS `limites` (
  `id`     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `clave`  VARCHAR(80) NOT NULL COMMENT 'acción + hash de la IP',
  `fecha`  DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_lim_clave_fecha` (`clave`, `fecha`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Planos. Sin login: se identifican por un código secreto (token) que solo
-- conoce quien lo creó. En la base se guarda el hash del token, no el token.
CREATE TABLE IF NOT EXISTS `planos` (
  `id`          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `token_hash`  CHAR(64) NOT NULL COMMENT 'sha256 del token',
  `nombre`      VARCHAR(80) NOT NULL,
  `datos`       MEDIUMTEXT NOT NULL COMMENT 'JSON del plano (validado y normalizado)',
  `version`     INT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Se incrementa en cada guardado',
  `ip_hash`     CHAR(64) NULL,
  `created_at`  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_planos_token` (`token_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Pedidos de presupuesto enviados desde el diseñador (etapa 3).
-- Es la copia de la app: el PDF se arma con estos datos y desde acá se manda al
-- sistema principal (con reintentos). `clave` es la clave de idempotencia que manda
-- el navegador: si el mismo envío llega dos veces, se devuelve el mismo pedido.
CREATE TABLE IF NOT EXISTS `pedidos` (
  `id`             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `clave`          CHAR(36) NOT NULL COMMENT 'Clave de idempotencia (UUID del navegador)',
  `numero`         VARCHAR(20) NULL COMMENT 'Número público: W-000123',
  `plano_id`       INT UNSIGNED NOT NULL,
  `plano_version`  INT UNSIGNED NOT NULL,
  `plano_url`      VARCHAR(255) NOT NULL COMMENT 'Enlace para abrir el plano (lleva el token)',
  `nombre`         VARCHAR(120) NOT NULL,
  `telefono`       VARCHAR(30)  NOT NULL,
  `gym`            VARCHAR(120) NOT NULL,
  `comentario`     VARCHAR(500) NULL,
  `factura`        TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = con factura (suma IVA)',
  `iva_pct`        DECIMAL(5,2) NOT NULL,
  `items`          MEDIUMTEXT NOT NULL COMMENT 'JSON: [{product_id, codigo, nombre, cant, precio_unit, subtotal}]',
  `neto`           DECIMAL(12,2) NOT NULL,
  `iva`            DECIMAL(12,2) NOT NULL,
  `total`          DECIMAL(12,2) NOT NULL,
  `moneda`         CHAR(3) NOT NULL DEFAULT 'ARS',
  `vence`          DATE NOT NULL,
  `pdf_token`      CHAR(32) NOT NULL COMMENT 'Nombre secreto del PDF (enlace para WhatsApp)',
  `erp_estado`     ENUM('pendiente','enviado','error') NOT NULL DEFAULT 'pendiente',
  `erp_id`         INT NULL COMMENT 'disenador_pedidos.id en el sistema principal',
  `erp_intentos`   INT UNSIGNED NOT NULL DEFAULT 0,
  `erp_error`      VARCHAR(255) NULL,
  `erp_enviado_at` DATETIME NULL,
  `ip_hash`        CHAR(64) NULL,
  `created_at`     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_pedidos_clave` (`clave`),
  UNIQUE KEY `uq_pedidos_pdf` (`pdf_token`),
  KEY `idx_pedidos_erp` (`erp_estado`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
