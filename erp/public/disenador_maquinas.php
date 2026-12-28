<?php
/**
 * disenador_maquinas.php — Medidas, foto y categoría de las máquinas terminadas
 * para el diseñador de gimnasios. El diseñador lee estos datos en vivo (tarda hasta un
 * minuto en verlos); el botón "Actualizar ya en el diseñador" lo hace al instante.
 * Archivo NUEVO del sistema principal.
 */
require_once __DIR__ . '/../app/auth.php';
require_login();
require_once __DIR__ . '/../app/disenador.php';

const DISENADOR_ROLES_EDICION = ['ADMIN', 'PRODUCCION', 'DEPOSITO', 'VENTAS'];

// --- Ver miniatura, foto o modelo (solo usuarios logueados) --------------------
if (isset($_GET['ver'])) {
    $ruta = disenador_ruta_archivo((string)$_GET['ver']);
    if (!$ruta) { http_response_code(404); exit; }
    if (substr($ruta, -4) === '.glb') {
        header('Content-Type: model/gltf-binary');
        header('Content-Disposition: attachment; filename="' . basename($ruta) . '"');
    } else {
        header('Content-Type: image/jpeg');
    }
    header('Content-Length: ' . filesize($ruta));
    header('Cache-Control: private, max-age=86400');
    readfile($ruta);
    exit;
}

$puedeEditar = check_role(...DISENADOR_ROLES_EDICION);

// --- POST ---------------------------------------------------------------------
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    csrf_verify();
    $action = $_POST['action'] ?? '';
    $volver = (string)($_POST['volver'] ?? 'disenador_maquinas.php');
    // Solo rutas locales de este sistema.
    if (!preg_match('~^(disenador_maquinas\.php|producto_ver\.php)(\?[A-Za-z0-9_=&%.+-]*)?$~', $volver)) {
        $volver = 'disenador_maquinas.php';
    }
    try {
        if (!$puedeEditar) throw new RuntimeException('Tu rol no permite modificar las medidas.');
        if ($action === 'guardar') {
            $pid = (int)($_POST['product_id'] ?? 0);
            $_SESSION['disenador_flash'] = ['ok', disenador_guardar_desde_post($pid, $_POST, $_FILES, (int)(user()['id'] ?? 0))];
            $volver .= (strpos($volver, '?') === false ? '?' : '&') . 'p=' . $pid;
            $volver .= strpos($volver, 'producto_ver') === 0 ? '#disenador' : '#m' . $pid;
        } elseif ($action === 'sync') {
            $r = disenador_disparar_sync();
            $_SESSION['disenador_flash'] = !empty($r['ok'])
                ? ['ok', sprintf('Listo: el diseñador ya muestra los datos actuales (%d máquinas).', $r['total'] ?? 0)]
                : ['err', $r['error'] ?? 'El diseñador no respondió.'];
        }
    } catch (InvalidArgumentException $e) {
        $_SESSION['disenador_flash'] = ['err', $e->getMessage()];
    } catch (Throwable $e) {
        error_log('[disenador] ' . $e->getMessage());
        $_SESSION['disenador_flash'] = ['err', 'No se pudo guardar. Revisá el log del servidor.'];
    }
    header('Location: ' . url($volver));
    exit;
}

$flash = $_SESSION['disenador_flash'] ?? null;
unset($_SESSION['disenador_flash']);

// --- Listado ------------------------------------------------------------------
$filtro = $_GET['f'] ?? 'todas';
$q = trim((string)($_GET['q'] ?? ''));
$where = ["p.tipo = 'PT'", "p.activo = 1"];
$params = [];
if ($q !== '') { $where[] = '(p.codigo LIKE ? OR p.nombre LIKE ?)'; $params[] = "%$q%"; $params[] = "%$q%"; }
if ($filtro === 'pendientes') $where[] = '(m.ancho_cm IS NULL OR m.largo_cm IS NULL)';
if ($filtro === 'sin_foto') $where[] = 'm.foto_archivo IS NULL';
if ($filtro === 'con_modelo') $where[] = 'm.modelo_archivo IS NOT NULL';

$tablaOk = true;
try {
    $st = db()->prepare("SELECT p.id, p.codigo, p.nombre, p.precio_std, m.*
                         FROM products p LEFT JOIN product_medidas m ON m.product_id = p.id
                         WHERE " . implode(' AND ', $where) . " ORDER BY p.codigo");
    $st->execute($params);
    $rows = $st->fetchAll(PDO::FETCH_ASSOC);
    $tot = db()->query("SELECT COUNT(*) total, SUM(m.ancho_cm IS NULL OR m.largo_cm IS NULL) pend
                        FROM products p LEFT JOIN product_medidas m ON m.product_id = p.id
                        WHERE p.tipo='PT' AND p.activo=1")->fetch(PDO::FETCH_ASSOC);
} catch (PDOException $e) {
    $tablaOk = false; $rows = []; $tot = ['total' => 0, 'pend' => 0];
}
$h = function ($v) { return htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8'); };
$cfg = disenador_config();

include __DIR__ . '/../views/partials/header.php';
include __DIR__ . '/../views/partials/navbar.php';
?>
<div class="container py-4">
  <div class="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
    <div>
      <h5 class="mb-0">Diseñador web · Medidas de máquinas</h5>
      <small class="text-muted"><?= (int)$tot['total'] ?> máquinas activas · <?= (int)$tot['pend'] ?> con medidas pendientes</small>
    </div>
    <div class="d-flex gap-2">
      <?php if (!empty($cfg['app_url'])): ?>
        <a class="btn btn-outline-secondary" href="<?= $h($cfg['app_url']) ?>" target="_blank" rel="noopener">Abrir diseñador</a>
      <?php endif; ?>
      <?php if ($puedeEditar): ?>
      <form method="post" class="m-0">
        <?= csrf_field() ?>
        <input type="hidden" name="action" value="sync">
        <button class="btn btn-success"><i class="bi bi-arrow-repeat"></i> Actualizar ya en el diseñador</button>
      </form>
      <?php endif; ?>
    </div>
  </div>

  <?php if ($flash): ?>
    <div class="alert alert-<?= $flash[0] === 'ok' ? 'success' : 'danger' ?>"><?= $h($flash[1]) ?></div>
  <?php endif; ?>
  <?php if (!$tablaOk): ?>
    <div class="alert alert-warning">Falta crear la tabla <code>product_medidas</code>: ejecutá <code>sql/disenador_erp.sql</code> en phpMyAdmin.</div>
  <?php endif; ?>

  <form class="row g-2 mb-3" method="get">
    <div class="col-12 col-md-6"><input name="q" class="form-control" placeholder="Buscar por código o nombre" value="<?= $h($q) ?>"></div>
    <div class="col-8 col-md-4">
      <select name="f" class="form-select" onchange="this.form.submit()">
        <option value="todas" <?= $filtro === 'todas' ? 'selected' : '' ?>>Todas</option>
        <option value="pendientes" <?= $filtro === 'pendientes' ? 'selected' : '' ?>>Medidas pendientes</option>
        <option value="sin_foto" <?= $filtro === 'sin_foto' ? 'selected' : '' ?>>Sin foto</option>
        <option value="con_modelo" <?= $filtro === 'con_modelo' ? 'selected' : '' ?>>Con modelo 3D</option>
      </select>
    </div>
    <div class="col-4 col-md-2 d-grid"><button class="btn btn-outline-primary">Filtrar</button></div>
  </form>

  <?php foreach ($rows as $r):
      $m = $r; $m['product_id'] = (int)$r['id'];
      if ($m['espacio_uso_cm'] === null) $m['espacio_uso_cm'] = DISENADOR_ESPACIO_DEFECTO;
      $pend = disenador_medidas_pendientes($m); ?>
    <div class="card shadow-sm mb-3" id="m<?= (int)$r['id'] ?>">
      <div class="card-body">
        <div class="d-flex justify-content-between align-items-start mb-2 gap-2">
          <div>
            <a href="<?= $h(url('producto_ver.php?id=' . (int)$r['id'])) ?>" class="fw-semibold text-decoration-none"><?= $h($r['codigo']) ?></a>
            <?= $h($r['nombre']) ?>
          </div>
          <div class="text-nowrap">
          <?php if ($r['modelo_archivo']): ?><span class="badge text-bg-info">3D</span><?php endif; ?>
          <?php if ($pend): ?><span class="badge text-bg-warning">Medidas pendientes</span>
          <?php else: ?><span class="badge text-bg-success"><?= (int)$r['ancho_cm'] ?> × <?= (int)$r['largo_cm'] ?><?= $r['alto_cm'] ? ' × ' . (int)$r['alto_cm'] : '' ?> cm</span><?php endif; ?>
          </div>
        </div>
        <?php if ($puedeEditar) disenador_form_medidas($m, 'disenador_maquinas.php?' . http_build_query(['f' => $filtro, 'q' => $q]), $h); ?>
      </div>
    </div>
  <?php endforeach; ?>
  <?php if ($tablaOk && !$rows): ?><p class="text-muted">No hay máquinas con ese filtro.</p><?php endif; ?>
</div>
<?php include __DIR__ . '/../views/partials/footer.php'; ?>
