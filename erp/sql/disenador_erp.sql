-- =============================================================================
-- disenador_erp.sql — Tablas NUEVAS en la base del sistema principal para el
-- diseñador de gimnasios. No modifica ninguna tabla existente.
--
-- Idempotente: se puede ejecutar más de una vez (CREATE TABLE IF NOT EXISTS).
-- En phpMyAdmin: seleccionar la base, pestaña SQL, pegar y ejecutar.
-- =============================================================================

-- Medidas y archivos de cada máquina terminada (products.tipo = 'PT').
-- Una fila por producto; si no hay fila, la máquina tiene "medidas pendientes".
CREATE TABLE IF NOT EXISTS `product_medidas` (
  `product_id`     INT NOT NULL,
  `ancho_cm`       INT UNSIGNED NULL COMMENT 'Frente de la máquina (eje X del plano)',
  `largo_cm`       INT UNSIGNED NULL COMMENT 'Profundidad (eje Y del plano)',
  `alto_cm`        INT UNSIGNED NULL,
  `espacio_uso_cm` INT UNSIGNED NOT NULL DEFAULT 60 COMMENT 'Espacio libre alrededor para usarla',
  `categoria`      VARCHAR(60) NULL,
  `foto_archivo`   VARCHAR(120) NULL COMMENT 'Nombre en storage/disenador/',
  `modelo_archivo` VARCHAR(120) NULL COMMENT 'Modelo .glb en storage/disenador/',
  `updated_by`     INT NULL COMMENT 'users.id',
  `updated_at`     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`product_id`),
  CONSTRAINT `fk_pmed_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- Etapa 3: pedidos de presupuesto que llegan desde el diseñador web.
-- Entran como PENDIENTE a la bandeja "Diseñador web → Pedidos web". Al aceptarlos,
-- un usuario del sistema elige o crea el cliente y se genera un presupuesto
-- normal (orders.estado = 'PRESUPUESTO'). No se toca ninguna tabla existente
-- hasta que alguien acepta.
-- `clave` es la clave de idempotencia que manda el diseñador: si el mismo pedido
-- llega dos veces (reintentos), no se duplica.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `disenador_pedidos` (
  `id`            INT NOT NULL AUTO_INCREMENT,
  `clave`         CHAR(36) NOT NULL COMMENT 'Clave de idempotencia del diseñador',
  `numero_web`    VARCHAR(20) NOT NULL COMMENT 'Número que ve el cliente (W-000123)',
  `nombre`        VARCHAR(120) NOT NULL,
  `telefono`      VARCHAR(30)  NOT NULL,
  `gym`           VARCHAR(120) NOT NULL,
  `comentario`    VARCHAR(500) NULL,
  `factura`       TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = pidió factura (con IVA)',
  `iva_pct`       DECIMAL(5,2) NOT NULL,
  `neto`          DECIMAL(12,2) NOT NULL COMMENT 'Total sin IVA cotizado al cliente',
  `iva`           DECIMAL(12,2) NOT NULL,
  `total`         DECIMAL(12,2) NOT NULL,
  `vence`         DATE NOT NULL COMMENT 'Vigencia del presupuesto enviado',
  `pdf_url`       VARCHAR(255) NULL,
  `plano_url`     VARCHAR(255) NULL,
  `estado`        ENUM('PENDIENTE','ACEPTADO','RECHAZADO') NOT NULL DEFAULT 'PENDIENTE',
  `order_id`      INT NULL COMMENT 'orders.id creado al aceptar',
  `customer_id`   INT NULL COMMENT 'customers.id asignado al aceptar',
  `resuelto_por`  INT NULL COMMENT 'users.id que aceptó o rechazó',
  `resuelto_at`   DATETIME NULL,
  `motivo`        VARCHAR(255) NULL COMMENT 'Motivo del rechazo',
  `created_at`    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_dped_clave` (`clave`),
  KEY `idx_dped_estado` (`estado`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `disenador_pedido_items` (
  `id`           INT NOT NULL AUTO_INCREMENT,
  `pedido_id`    INT NOT NULL,
  `product_id`   INT NOT NULL COMMENT 'products.id (PT)',
  `codigo`       VARCHAR(50)  NOT NULL COMMENT 'Copia al momento del pedido',
  `nombre`       VARCHAR(150) NOT NULL,
  `cant`         DECIMAL(12,3) NOT NULL,
  `precio_unit`  DECIMAL(12,2) NOT NULL COMMENT 'Precio sin IVA cotizado al cliente',
  `subtotal`     DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_dpi_pedido` (`pedido_id`),
  CONSTRAINT `fk_dpi_pedido` FOREIGN KEY (`pedido_id`) REFERENCES `disenador_pedidos` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
