<?php
/**
 * disenador_pedidos.php — Bandeja de pedidos que llegan desde el diseñador web.
 * Archivo NUEVO del sistema principal.
 *
 * Cada pedido entra PENDIENTE. Al aceptarlo se elige un cliente existente o se
 * crea uno nuevo, y se genera un presupuesto normal (orders.estado='PRESUPUESTO',
 * created_by = usuario que acepta) con los precios que se le cotizaron al cliente.
 */
require_once __DIR__ . '/../app/auth.php';
require_login();
require_once __DIR__ . '/../app/disenador.php';

$puede = check_role(...DISENADOR_ROLES_PEDIDOS);
$h = function ($v) { return htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8'); };
$plata = function ($n) { return '$ ' . number_format((float)$n, 2, ',', '.'); };
$fecha = function ($f) { return $f ? date('d/m/Y H:i', strtotime($f)) : ''; };

// --- POST: aceptar / rechazar -------------------------------------------------
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    csrf_verify();
    $id = (int)($_POST['pedido_id'] ?? 0);
    try {
        if (!$puede) throw new InvalidArgumentException('Tu rol no permite aceptar ni rechazar pedidos web.');
        $uid = (int)(user()['id'] ?? 0);
        if (($_POST['action'] ?? '') === 'aceptar') {
            $modo = $_POST['cliente_modo'] ?? '';
            $cid = $modo === 'existente' ? (int)($_POST['customer_id'] ?? 0) : 0;
            if ($modo === 'existente' && $cid <= 0) throw new InvalidArgumentException('Elegí un cliente de la lista o marcá "Cliente nuevo".');
            if ($modo !== 'existente' && $modo !== 'nuevo') throw new InvalidArgumentException('Elegí un cliente existente o uno nuevo.');
            $nuevo = $modo === 'nuevo' ? [
                'nombre' => $_POST['n_nombre'] ?? '', 'gym' => $_POST['n_gym'] ?? '', 'telefono' => $_POST['n_telefono'] ?? '',
                'cuit_dni' => $_POST['n_cuit'] ?? '', 'email' => $_POST['n_email'] ?? '', 'condicion_iva' => $_POST['n_iva'] ?? '',
            ] : null;
            $order = disenador_pedido_aceptar($id, $cid, $nuevo, $uid);
            $_SESSION['dped_flash'] = ['ok', "Pedido aceptado. Se creó el presupuesto #$order.", $order];
        } elseif (($_POST['action'] ?? '') === 'rechazar') {
            disenador_pedido_rechazar($id, (string)($_POST['motivo'] ?? ''), $uid);
            $_SESSION['dped_flash'] = ['ok', 'Pedido rechazado.', null];
        }
    } catch (PDOException $e) {
        error_log('[disenador_pedidos] ' . $e->getMessage());
        $_SESSION['dped_flash'] = ['err', 'Error de base de datos. Revisá el log del servidor.', null];
    } catch (InvalidArgumentException | RuntimeException $e) {
        $_SESSION['dped_flash'] = ['err', $e->getMessage(), null];
    } catch (Throwable $e) {
        error_log('[disenador_pedidos] ' . $e->getMessage());
        $_SESSION['dped_flash'] = ['err', 'No se pudo completar la operación. Revisá el log del servidor.', null];
    }
    header('Location: ' . url('disenador_pedidos.php?id=' . $id));
    exit;
}

$flash = $_SESSION['dped_flash'] ?? null;
unset($_SESSION['dped_flash']);

$id = (int)($_GET['id'] ?? 0);
$tablaOk = true;
try {
    $pedido = $id ? disenador_pedido($id) : null;
    $estadoFiltro = in_array($_GET['estado'] ?? '', ['PENDIENTE', 'ACEPTADO', 'RECHAZADO'], true) ? $_GET['estado'] : 'PENDIENTE';
    $conteo = db()->query("SELECT estado, COUNT(*) n FROM disenador_pedidos GROUP BY estado")->fetchAll(PDO::FETCH_KEY_PAIR);
    $lista = [];
    if (!$pedido) {
        $st = db()->prepare("SELECT d.*, (SELECT COUNT(*) FROM disenador_pedido_items i WHERE i.pedido_id = d.id) n_items,
                                    (SELECT SUM(i.cant) FROM disenador_pedido_items i WHERE i.pedido_id = d.id) n_maquinas, u.nombre AS resolvio
                             FROM disenador_pedidos d LEFT JOIN users u ON u.id = d.resuelto_por
                             WHERE d.estado = ? ORDER BY d.created_at " . ($estadoFiltro === 'PENDIENTE' ? 'ASC' : 'DESC') . " LIMIT 200");
        $st->execute([$estadoFiltro]);
        $lista = $st->fetchAll(PDO::FETCH_ASSOC);
    }
} catch (PDOException $e) {
    $tablaOk = false; $pedido = null; $lista = []; $conteo = []; $estadoFiltro = 'PENDIENTE';
}
$buscar = trim((string)($_GET['buscar'] ?? ''));
$parecidos = $pedido && $pedido['estado'] === 'PENDIENTE' ? disenador_clientes_parecidos($pedido) : [];
$encontrados = $pedido && $buscar !== '' ? disenador_buscar_clientes($buscar) : [];
$wa = function ($tel) { $d = preg_replace('/\D/', '', (string)$tel); return $d ? 'https://wa.me/' . (strpos($d, '54') === 0 ? $d : '549' . ltrim($d, '0')) : ''; };

include __DIR__ . '/../views/partials/header.php';
include __DIR__ . '/../views/partials/navbar.php';
?>
<div class="container py-4" style="max-width: 980px">
  <?php if ($flash): ?>
    <div class="alert alert-<?= $flash[0] === 'ok' ? 'success' : 'danger' ?> d-flex justify-content-between align-items-center gap-2">
      <span><?= $h($flash[1]) ?></span>
      <?php if (!empty($flash[2])): ?>
        <a class="btn btn-sm btn-success" href="<?= $h(url('pedido_editar.php?order_id=' . (int)$flash[2])) ?>">Abrir presupuesto</a>
      <?php endif; ?>
    </div>
  <?php endif; ?>
  <?php if (!$tablaOk): ?>
    <div class="alert alert-warning">Faltan las tablas de pedidos web: ejecutá <code>sql/disenador_erp.sql</code> en phpMyAdmin.</div>
  <?php endif; ?>

<?php if ($pedido): $p = $pedido; ?>
  <a href="<?= $h(url('disenador_pedidos.php?estado=' . $p['estado'])) ?>" class="btn btn-link px-0 mb-2">&larr; Pedidos web</a>
  <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
    <div>
      <h5 class="mb-1">Pedido web <?= $h($p['numero_web']) ?> · <?= $h($p['gym']) ?></h5>
      <small class="text-muted">Recibido el <?= $h($fecha($p['created_at'])) ?> · válido hasta el <?= $h(date('d/m/Y', strtotime($p['vence']))) ?></small>
    </div>
    <?php $badge = ['PENDIENTE' => 'warning', 'ACEPTADO' => 'success', 'RECHAZADO' => 'secondary'][$p['estado']]; ?>
    <span class="badge text-bg-<?= $badge ?> fs-6"><?= $h(ucfirst(strtolower($p['estado']))) ?></span>
  </div>

  <div class="row g-3 mb-3">
    <div class="col-md-6">
      <div class="card h-100"><div class="card-body">
        <div class="fw-semibold mb-2">Cliente (lo que escribió en la web)</div>
        <div><?= $h($p['nombre']) ?></div>
        <div><?= $h($p['gym']) ?></div>
        <div>Tel. <?= $h($p['telefono']) ?>
          <?php if ($wa($p['telefono'])): ?><a class="btn btn-sm btn-outline-success ms-2" target="_blank" rel="noopener" href="<?= $h($wa($p['telefono'])) ?>">WhatsApp</a><?php endif; ?></div>
        <?php if ($p['comentario']): ?><div class="mt-2 small"><b>Comentario:</b> <?= nl2br($h($p['comentario'])) ?></div><?php endif; ?>
      </div></div>
    </div>
    <div class="col-md-6">
      <div class="card h-100"><div class="card-body">
        <div class="fw-semibold mb-2">Presupuesto enviado</div>
        <div><?= $p['factura'] ? 'Con factura (IVA ' . $h(rtrim(rtrim($p['iva_pct'], '0'), '.')) . '%)' : 'Sin factura' ?></div>
        <div>Neto <?= $h($plata($p['neto'])) ?><?= $p['factura'] ? ' + IVA ' . $h($plata($p['iva'])) : '' ?></div>
        <div class="fs-5 fw-semibold">Total <?= $h($plata($p['total'])) ?></div>
        <div class="d-flex gap-2 mt-2">
          <?php if ($p['pdf_url']): ?><a class="btn btn-sm btn-outline-secondary" target="_blank" rel="noopener" href="<?= $h($p['pdf_url']) ?>">Ver PDF</a><?php endif; ?>
          <?php if ($p['plano_url']): ?><a class="btn btn-sm btn-outline-secondary" target="_blank" rel="noopener" href="<?= $h($p['plano_url']) ?>">Abrir plano</a><?php endif; ?>
        </div>
      </div></div>
    </div>
  </div>

  <div class="table-responsive mb-3">
    <table class="table table-sm align-middle">
      <thead><tr><th>Código</th><th>Máquina</th><th class="text-end">Cant.</th><th class="text-end">Precio cotizado</th><th class="text-end">Subtotal</th></tr></thead>
      <tbody>
      <?php $cambios = 0; foreach ($p['items'] as $i):
          $dif = $i['precio_actual'] !== null && abs((float)$i['precio_actual'] - (float)$i['precio_unit']) >= 0.01;
          $cambios += $dif ? 1 : 0; ?>
        <tr>
          <td><?= $h($i['codigo']) ?></td>
          <td><?= $h($i['nombre']) ?><?php if ((string)$i['producto_activo'] === '0'): ?> <span class="badge text-bg-secondary">inactivo</span><?php endif; ?></td>
          <td class="text-end"><?= $h(rtrim(rtrim(number_format((float)$i['cant'], 3, ',', '.'), '0'), ',')) ?></td>
          <td class="text-end"><?= $h($plata($i['precio_unit'])) ?>
            <?php if ($dif): ?><div class="small text-warning-emphasis">lista hoy: <?= $h($plata($i['precio_actual'])) ?></div><?php endif; ?></td>
          <td class="text-end"><?= $h($plata($i['subtotal'])) ?></td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
    <?php if ($cambios): ?>
      <div class="alert alert-warning py-2 small">Hay <?= $cambios ?> precio(s) distinto(s) al de lista actual. Al aceptar se usan los <b>precios cotizados</b>; si hace falta, ajustalos después en el presupuesto.</div>
    <?php endif; ?>
  </div>

  <?php if ($p['estado'] === 'ACEPTADO'): ?>
    <div class="alert alert-success">Aceptado el <?= $h($fecha($p['resuelto_at'])) ?>.
      <a href="<?= $h(url('pedido_editar.php?order_id=' . (int)$p['order_id'])) ?>">Abrir presupuesto #<?= (int)$p['order_id'] ?></a></div>
  <?php elseif ($p['estado'] === 'RECHAZADO'): ?>
    <div class="alert alert-secondary">Rechazado el <?= $h($fecha($p['resuelto_at'])) ?><?= $p['motivo'] ? ': ' . $h($p['motivo']) : '.' ?></div>
  <?php elseif (!$puede): ?>
    <div class="alert alert-info">Solo los roles <?= $h(implode(' y ', DISENADOR_ROLES_PEDIDOS)) ?> pueden aceptar o rechazar pedidos web.</div>
  <?php else: ?>
    <div class="card mb-3"><div class="card-body">
      <h6 class="mb-3">Aceptar y crear el presupuesto</h6>
      <form method="get" class="d-flex gap-2 mb-3">
        <input type="hidden" name="id" value="<?= (int)$p['id'] ?>">
        <input name="buscar" class="form-control" placeholder="Buscar otro cliente: nombre, gimnasio, teléfono o CUIT" value="<?= $h($buscar) ?>">
        <button class="btn btn-outline-primary">Buscar</button>
      </form>
      <form method="post">
        <?= csrf_field() ?>
        <input type="hidden" name="action" value="aceptar">
        <input type="hidden" name="pedido_id" value="<?= (int)$p['id'] ?>">
        <?php $opciones = $encontrados ?: $parecidos; ?>
        <div class="fw-semibold small mb-1"><?= $encontrados ? 'Resultados de la búsqueda' : ($parecidos ? 'Clientes parecidos (por teléfono, nombre o gimnasio)' : 'No hay clientes parecidos') ?></div>
        <div class="list-group mb-3">
          <?php foreach ($opciones as $c): ?>
            <label class="list-group-item d-flex gap-2 align-items-center">
              <input class="form-check-input mt-0" type="radio" name="customer_id" value="<?= (int)$c['id'] ?>" onchange="document.getElementById('modoExistente').checked = true">
              <span><b><?= $h($c['nombre']) ?></b><?= $c['gym'] ? ' · ' . $h($c['gym']) : '' ?>
                <small class="text-muted"><?= $c['telefono'] ? ' · ' . $h($c['telefono']) : '' ?><?= $c['cuit_dni'] ? ' · ' . $h($c['cuit_dni']) : '' ?></small></span>
            </label>
          <?php endforeach; ?>
        </div>
        <div class="form-check mb-2">
          <input class="form-check-input" type="radio" name="cliente_modo" id="modoExistente" value="existente" <?= $opciones ? '' : 'disabled' ?>>
          <label class="form-check-label" for="modoExistente">Usar el cliente marcado en la lista</label>
        </div>
        <div class="form-check mb-2">
          <input class="form-check-input" type="radio" name="cliente_modo" id="modoNuevo" value="nuevo" <?= $opciones ? '' : 'checked' ?>>
          <label class="form-check-label" for="modoNuevo">Cliente nuevo</label>
        </div>
        <div class="row g-2 mb-3 ps-4">
          <div class="col-md-6"><label class="form-label small mb-0">Nombre *</label><input name="n_nombre" class="form-control" maxlength="150" value="<?= $h($p['nombre']) ?>"></div>
          <div class="col-md-6"><label class="form-label small mb-0">Gimnasio</label><input name="n_gym" class="form-control" maxlength="150" value="<?= $h($p['gym']) ?>"></div>
          <div class="col-md-4"><label class="form-label small mb-0">Teléfono</label><input name="n_telefono" class="form-control" maxlength="30" value="<?= $h($p['telefono']) ?>"></div>
          <div class="col-md-4"><label class="form-label small mb-0">CUIT / DNI</label><input name="n_cuit" class="form-control" maxlength="20"></div>
          <div class="col-md-4"><label class="form-label small mb-0">Email</label><input name="n_email" type="email" class="form-control" maxlength="120"></div>
          <div class="col-md-6"><label class="form-label small mb-0">Condición de IVA</label><input name="n_iva" class="form-control" maxlength="50"></div>
        </div>
        <button class="btn btn-success">Aceptar y crear presupuesto</button>
      </form>
    </div></div>

    <form method="post" class="card"><div class="card-body d-flex flex-wrap gap-2 align-items-end">
      <?= csrf_field() ?>
      <input type="hidden" name="action" value="rechazar">
      <input type="hidden" name="pedido_id" value="<?= (int)$p['id'] ?>">
      <div class="flex-grow-1"><label class="form-label small mb-0">Motivo del rechazo (opcional, uso interno)</label>
        <input name="motivo" class="form-control" maxlength="255" placeholder="Ej.: duplicado, datos falsos"></div>
      <button class="btn btn-outline-danger" onclick="return confirm('¿Rechazar este pedido web?')">Rechazar</button>
    </div></form>
  <?php endif; ?>

<?php else: ?>
  <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
    <h5 class="mb-0">Diseñador web · Pedidos web</h5>
    <?php $cfg = disenador_config(); if (!empty($cfg['app_url'])): ?>
      <a class="btn btn-outline-secondary" href="<?= $h($cfg['app_url']) ?>" target="_blank" rel="noopener">Abrir diseñador</a>
    <?php endif; ?>
  </div>
  <ul class="nav nav-tabs mb-3">
    <?php foreach (['PENDIENTE' => 'Pendientes', 'ACEPTADO' => 'Aceptados', 'RECHAZADO' => 'Rechazados'] as $k => $t): ?>
      <li class="nav-item"><a class="nav-link <?= $estadoFiltro === $k ? 'active' : '' ?>" href="<?= $h(url('disenador_pedidos.php?estado=' . $k)) ?>">
        <?= $t ?> <span class="badge text-bg-<?= $k === 'PENDIENTE' ? 'warning' : 'light' ?>"><?= (int)($conteo[$k] ?? 0) ?></span></a></li>
    <?php endforeach; ?>
  </ul>
  <?php if (!$lista): ?>
    <p class="text-muted py-4 text-center">No hay pedidos <?= $h(strtolower($estadoFiltro === 'PENDIENTE' ? 'pendientes' : ($estadoFiltro === 'ACEPTADO' ? 'aceptados' : 'rechazados'))) ?>.</p>
  <?php endif; ?>
  <div class="list-group">
    <?php foreach ($lista as $r): ?>
      <a class="list-group-item list-group-item-action" href="<?= $h(url('disenador_pedidos.php?id=' . (int)$r['id'])) ?>">
        <div class="d-flex justify-content-between gap-2">
          <div><b><?= $h($r['numero_web']) ?></b> · <?= $h($r['gym']) ?> <small class="text-muted">· <?= $h($r['nombre']) ?> · <?= $h($r['telefono']) ?></small></div>
          <div class="text-nowrap fw-semibold"><?= $h($plata($r['total'])) ?></div>
        </div>
        <small class="text-muted"><?= $h($fecha($r['created_at'])) ?> · <?= (int)$r['n_maquinas'] ?> máquina(s) · <?= $r['factura'] ? 'con factura' : 'sin factura' ?>
          <?= $r['resolvio'] ? ' · ' . $h(strtolower($r['estado'])) . ' por ' . $h($r['resolvio']) : '' ?></small>
      </a>
    <?php endforeach; ?>
  </div>
<?php endif; ?>
</div>
<?php include __DIR__ . '/../views/partials/footer.php'; ?>
