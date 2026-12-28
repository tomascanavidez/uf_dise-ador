<?php
require (require __DIR__ . '/_app.php') . '/src/bootstrap.php';
$empresa = config('empresa.nombre') ?: 'Universal Fitness Salta';
$v = '20261228k'; // versión de los assets, para evitar caché vieja al actualizar
?><!doctype html>
<html lang="es-AR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#111827">
  <title>Diseñá tu gimnasio · <?= e($empresa) ?></title>
  <link rel="stylesheet" href="lib/bootstrap/bootstrap.min.css">
  <link rel="stylesheet" href="lib/bootstrap-icons/bootstrap-icons.min.css">
  <link rel="stylesheet" href="assets/css/app.css?v=<?= $v ?>">
</head>
<body>
  <header class="barra-superior">
    <button id="btnMenu" class="btn-icono" type="button" aria-label="Mis planos y opciones"><i class="bi bi-list"></i></button>
    <button id="btnNombre" class="titulo-plano" type="button" aria-label="Cambiar el nombre del plano">
      <span id="nombrePlano"><?= e($empresa) ?></span>
      <small id="estadoGuardado" class="estado-guardado"></small>
    </button>
    <button id="btnAvisos" class="btn-icono" type="button" aria-label="Avisos del plano" hidden>
      <i class="bi bi-exclamation-triangle-fill"></i><span id="nAvisos" class="badge-avisos"></span>
    </button>
    <button id="btnPresupuesto" class="btn-presupuesto" type="button" aria-label="Pedir presupuesto"><i class="bi bi-receipt"></i><span>Cotizar</span></button>
  </header>

  <main id="lienzo" class="lienzo" aria-label="Plano del gimnasio"></main>

  <div id="barraPisos" class="barra-pisos" role="toolbar" aria-label="Pisos"></div>

  <div class="controles-vista" aria-label="Vista">
    <button id="btnZoomMas" class="btn-flotante" type="button" aria-label="Acercar"><i class="bi bi-plus-lg"></i></button>
    <button id="btnZoomMenos" class="btn-flotante" type="button" aria-label="Alejar"><i class="bi bi-dash-lg"></i></button>
    <button id="btnEncuadrar" class="btn-flotante" type="button" aria-label="Ver todo el salón"><i class="bi bi-arrows-fullscreen"></i></button>
    <button id="btn3D" class="btn-flotante btn-3d" type="button" aria-label="Ver en 3D">3D</button>
  </div>

  <!-- Vista 3D (el motor se descarga recién al abrirla) -->
  <section id="vista3d" class="vista3d" hidden aria-label="Vista 3D">
    <header class="barra-3d">
      <button id="btnCerrar3D" class="btn btn-light btn-tactil" type="button"><i class="bi bi-arrow-left"></i> Plano</button>
      <b class="flex-grow-1">Vista 3D</b>
      <select id="selPisos3D" class="form-select w-auto" aria-label="Pisos a mostrar" hidden></select>
    </header>
    <div id="lienzo3D" class="lienzo3d"></div>
    <div class="controles-3d" aria-label="Vista 3D">
      <button id="btnParedes3D" class="btn-flotante" type="button" aria-pressed="false" aria-label="Paredes bajas para ver adentro" title="Paredes bajas"><i class="bi bi-bricks"></i></button>
      <button id="btnArriba3D" class="btn-flotante" type="button" aria-label="Ver desde arriba" title="Desde arriba"><i class="bi bi-arrow-down-square"></i></button>
      <button id="btnEncuadrar3D" class="btn-flotante" type="button" aria-label="Ver todo" title="Ver todo"><i class="bi bi-arrows-fullscreen"></i></button>
    </div>
    <div id="ayuda3D" class="ayuda-3d">Un dedo: girar · Dos dedos: acercar y mover · Tocá una máquina para ver su nombre</div>
    <div id="fotos3D" class="fotos-3d" hidden></div>
    <div id="carga3D" class="carga-3d" hidden>
      <div class="spinner-border text-primary mb-3" role="status"></div>
      <div id="textoCarga3D" class="mb-2">Cargando…</div>
      <div class="progress w-100" style="max-width:260px;height:8px"><div id="barraCarga3D" class="progress-bar" style="width:0%"></div></div>
    </div>
    <div id="error3D" class="carga-3d" hidden>
      <i class="bi bi-exclamation-triangle text-warning fs-1 mb-2"></i>
      <p id="textoError3D" class="text-center px-4"></p>
      <button id="btnError3D" class="btn btn-primary btn-tactil" type="button">Volver al plano</button>
    </div>
  </section>

  <div id="bannerParedes" class="banner-paredes" hidden>
    <span class="small">Arrastrá una <b>esquina</b> <i class="bi bi-circle"></i> para moverla o el <b class="text-success">+</b> para sacar una esquina nueva. Arrastrá una <b>pared</b> para correrla; con <b>doble toque</b> sobre la pared agregás una esquina ahí.</span>
    <div class="d-flex gap-2">
      <button id="btnBorrarEsquina" class="btn btn-outline-danger btn-sm btn-tactil" type="button" hidden><i class="bi bi-trash"></i> Esquina</button>
      <button id="btnParedesListo" class="btn btn-primary btn-sm btn-tactil" type="button">Listo</button>
    </div>
  </div>

  <section id="panelProps" class="panel-props" hidden aria-live="polite"></section>

  <nav class="barra-inferior" aria-label="Acciones">
    <button class="btn-barra" type="button" data-bs-toggle="offcanvas" data-bs-target="#panelCatalogo">
      <i class="bi bi-collection"></i><span>Máquinas</span>
    </button>
    <button class="btn-barra" type="button" data-bs-toggle="offcanvas" data-bs-target="#panelAgregar">
      <i class="bi bi-plus-square"></i><span>Agregar</span>
    </button>
    <button class="btn-barra" type="button" data-bs-toggle="offcanvas" data-bs-target="#panelSalon">
      <i class="bi bi-bounding-box"></i><span>Salón</span>
    </button>
    <button id="btnDeshacer" class="btn-barra" type="button" disabled><i class="bi bi-arrow-counterclockwise"></i><span>Deshacer</span></button>
    <button id="btnRehacer" class="btn-barra" type="button" disabled><i class="bi bi-arrow-clockwise"></i><span>Rehacer</span></button>
  </nav>

  <!-- Catálogo -->
  <section class="offcanvas offcanvas-bottom panel-inferior" tabindex="-1" id="panelCatalogo" aria-labelledby="tituloCatalogo">
    <div class="offcanvas-header pb-2">
      <h2 class="offcanvas-title h5" id="tituloCatalogo">Máquinas</h2>
      <button type="button" class="btn-close btn-tactil-cerrar" data-bs-dismiss="offcanvas" aria-label="Cerrar"></button>
    </div>
    <div class="px-3 pb-2 filtros">
      <div class="input-group mb-2">
        <span class="input-group-text"><i class="bi bi-search"></i></span>
        <input id="buscar" type="search" class="form-control form-control-lg" placeholder="Nombre o código" autocomplete="off" enterkeyhint="search">
      </div>
      <div id="chipsCategorias" class="chips" role="group" aria-label="Categorías"></div>
      <div class="d-flex gap-2 align-items-center mt-2">
        <div class="form-check form-switch m-0 flex-grow-1">
          <input class="form-check-input" type="checkbox" id="soloMedidas">
          <label class="form-check-label small" for="soloMedidas">Solo con medidas</label>
        </div>
        <select id="orden" class="form-select form-select-sm w-auto" aria-label="Ordenar">
          <option value="nombre">A → Z</option>
          <option value="precio_asc">Precio menor</option>
          <option value="precio_desc">Precio mayor</option>
        </select>
      </div>
      <div id="contador" class="small text-secondary mt-2" aria-live="polite"></div>
    </div>
    <div class="offcanvas-body pt-0">
      <ul id="listaMaquinas" class="lista-maquinas"></ul>
    </div>
  </section>

  <!-- Agregar elementos -->
  <section class="offcanvas offcanvas-bottom panel-inferior panel-detalle" tabindex="-1" id="panelAgregar" aria-labelledby="tituloAgregar">
    <div class="offcanvas-header pb-2">
      <h2 class="offcanvas-title h5" id="tituloAgregar">Agregar</h2>
      <button type="button" class="btn-close btn-tactil-cerrar" data-bs-dismiss="offcanvas" aria-label="Cerrar"></button>
    </div>
    <div class="offcanvas-body pt-0">
      <h3 class="titulo-seccion">En las paredes</h3>
      <div class="grilla-agregar">
        <button type="button" class="tile-agregar" data-agregar="puerta"><i class="bi bi-door-open"></i><span>Puerta</span></button>
        <button type="button" class="tile-agregar" data-agregar="ventana"><i class="bi bi-window"></i><span>Ventana</span></button>
        <button type="button" class="tile-agregar" data-agregar="espejo"><i class="bi bi-square-half" style="color:#0284c7"></i><span>Espejo (por metro)</span></button>
        <button type="button" class="tile-agregar" data-agregar="columna"><i class="bi bi-square-fill"></i><span>Columna</span></button>
      </div>
      <div id="seccionesElementos"></div>
    </div>
  </section>

  <!-- Detalle de máquina -->
  <section class="offcanvas offcanvas-bottom panel-inferior panel-detalle" tabindex="-1" id="panelMaquina" aria-labelledby="tituloMaquina">
    <div class="offcanvas-header pb-2">
      <h2 class="offcanvas-title h5" id="tituloMaquina"></h2>
      <button type="button" class="btn-close btn-tactil-cerrar" data-bs-dismiss="offcanvas" aria-label="Cerrar"></button>
    </div>
    <div class="offcanvas-body pt-0" id="detalleMaquina"></div>
  </section>

  <!-- Salón -->
  <section class="offcanvas offcanvas-bottom panel-inferior panel-detalle" tabindex="-1" id="panelSalon" aria-labelledby="tituloSalon">
    <div class="offcanvas-header pb-2">
      <h2 class="offcanvas-title h5" id="tituloSalon">Salón</h2>
      <button type="button" class="btn-close btn-tactil-cerrar" data-bs-dismiss="offcanvas" aria-label="Cerrar"></button>
    </div>
    <div class="offcanvas-body pt-0">
      <form id="formSalon" novalidate>
        <div id="salonRect" class="row g-2 mb-2">
          <div class="col-6">
            <label class="form-label small mb-1" for="salonAncho">Ancho (m)</label>
            <input id="salonAncho" class="form-control form-control-lg" inputmode="decimal" autocomplete="off">
          </div>
          <div class="col-6">
            <label class="form-label small mb-1" for="salonLargo">Largo (m)</label>
            <input id="salonLargo" class="form-control form-control-lg" inputmode="decimal" autocomplete="off">
          </div>
        </div>
        <p id="salonNoRect" class="small text-secondary" hidden>El salón tiene una forma personalizada. Cambiá las medidas moviendo las esquinas.</p>
        <div class="row g-2 mb-3">
          <div class="col-6">
            <label class="form-label small mb-1" for="salonAlto">Alto del techo (m)</label>
            <input id="salonAlto" class="form-control form-control-lg" inputmode="decimal" autocomplete="off">
          </div>
          <div class="col-6">
            <label class="form-label small mb-1" for="salonEspesor">Espesor de pared (cm)</label>
            <input id="salonEspesor" class="form-control form-control-lg" inputmode="numeric" autocomplete="off">
          </div>
        </div>
        <div id="salonError" class="alert alert-danger py-2 small" hidden></div>
        <button class="btn btn-primary w-100 btn-tactil mb-2" type="submit">Aplicar medidas</button>
      </form>
      <button id="btnFormaL" class="btn btn-outline-secondary w-100 btn-tactil mb-2" type="button"><i class="bi bi-bounding-box-circles"></i> Forma en L</button>
      <button id="btnEditarParedes" class="btn btn-outline-secondary w-100 btn-tactil mb-2" type="button"><i class="bi bi-vector-pen"></i> Cambiar la forma (paredes y esquinas)</button>
      <button id="btnVolverRect" class="btn btn-outline-secondary w-100 btn-tactil mb-2" type="button" hidden><i class="bi bi-square"></i> Volver a rectangular</button>
    </div>
  </section>

  <!-- Avisos -->
  <section class="offcanvas offcanvas-bottom panel-inferior panel-detalle" tabindex="-1" id="panelAvisos" aria-labelledby="tituloAvisos">
    <div class="offcanvas-header pb-2">
      <h2 class="offcanvas-title h5" id="tituloAvisos">Avisos del plano</h2>
      <button type="button" class="btn-close btn-tactil-cerrar" data-bs-dismiss="offcanvas" aria-label="Cerrar"></button>
    </div>
    <div class="offcanvas-body pt-0"><ul id="listaAvisos" class="list-unstyled m-0"></ul></div>
  </section>

  <!-- Presupuesto -->
  <section class="offcanvas offcanvas-bottom panel-inferior panel-detalle" tabindex="-1" id="panelPresupuesto" aria-labelledby="tituloPresupuesto">
    <div class="offcanvas-header pb-2">
      <h2 class="offcanvas-title h5" id="tituloPresupuesto">Presupuesto</h2>
      <button type="button" class="btn-close btn-tactil-cerrar" data-bs-dismiss="offcanvas" aria-label="Cerrar"></button>
    </div>
    <div class="offcanvas-body pt-0">
      <div id="presCargando" class="text-center py-5"><div class="spinner-border text-primary" role="status"></div><div class="mt-2 small text-secondary" id="presCargandoTxt">Calculando…</div></div>
      <div id="presMensaje" class="alert py-2 small" hidden></div>

      <form id="presForm" novalidate hidden>
        <ul id="presItems" class="list-unstyled lista-pres mb-2"></ul>
        <div class="form-check form-switch mb-2">
          <input class="form-check-input" type="checkbox" role="switch" id="presFactura">
          <label class="form-check-label" for="presFactura">Necesito factura <span class="text-secondary small">(suma IVA <span id="presIvaPct">21</span>%)</span></label>
        </div>
        <dl class="totales-pres mb-2">
          <dt>Subtotal sin IVA</dt><dd id="presNeto"></dd>
          <dt class="fila-iva">IVA</dt><dd class="fila-iva" id="presIva"></dd>
          <dt class="total">Total</dt><dd class="total" id="presTotal"></dd>
        </dl>
        <p class="small text-secondary mb-3">Se cotizan solo las máquinas, de todos los pisos. Espejos, escaleras, baños y elementos de seguridad son de referencia. Válido por <span id="presVigencia">15</span> días.</p>

        <h3 class="h6 mb-2">Tus datos</h3>
        <label class="form-label small mb-1" for="presNombre">Nombre y apellido</label>
        <input id="presNombre" class="form-control form-control-lg mb-2" maxlength="120" autocomplete="name" required>
        <label class="form-label small mb-1" for="presTelefono">Teléfono (WhatsApp)</label>
        <input id="presTelefono" class="form-control form-control-lg mb-2" maxlength="30" inputmode="tel" autocomplete="tel" placeholder="387 4123456" required>
        <label class="form-label small mb-1" for="presGym">Nombre del gimnasio</label>
        <input id="presGym" class="form-control form-control-lg mb-2" maxlength="120" autocomplete="organization" required>
        <label class="form-label small mb-1" for="presComentario">Comentario <span class="text-secondary">(opcional)</span></label>
        <textarea id="presComentario" class="form-control mb-3" rows="2" maxlength="500" placeholder="Ej.: fecha de apertura, colores, consultas"></textarea>
        <div id="presError" class="alert alert-danger py-2 small" hidden></div>
        <button id="presEnviar" class="btn btn-primary w-100 btn-tactil mb-2" type="submit">Pedir presupuesto</button>
      </form>

      <div id="presListo" class="text-center py-2" hidden>
        <i class="bi bi-check-circle-fill text-success" style="font-size:3rem"></i>
        <h3 class="h5 mt-2 mb-1">Presupuesto <span id="presNumero"></span></h3>
        <div class="fs-4 fw-semibold mb-1" id="presListoTotal"></div>
        <p class="small text-secondary mb-3">Válido hasta el <span id="presVence"></span>. Mandanos el mensaje por WhatsApp para que un asesor te contacte.</p>
        <a id="presWhatsapp" class="btn btn-success w-100 btn-tactil mb-2" target="_blank" rel="noopener"><i class="bi bi-whatsapp"></i> Enviar por WhatsApp</a>
        <a id="presPdf" class="btn btn-outline-secondary w-100 btn-tactil mb-2" target="_blank" rel="noopener"><i class="bi bi-file-earmark-pdf"></i> Ver o descargar el PDF</a>
        <button id="presOtro" class="btn btn-link w-100" type="button">Volver al plano</button>
      </div>
    </div>
  </section>

  <!-- Mis planos y opciones -->
  <section class="offcanvas offcanvas-start panel-lateral" tabindex="-1" id="panelMenu" aria-labelledby="tituloMenu">
    <div class="offcanvas-header">
      <h2 class="offcanvas-title h5" id="tituloMenu">Mis planos</h2>
      <button type="button" class="btn-close btn-tactil-cerrar" data-bs-dismiss="offcanvas" aria-label="Cerrar"></button>
    </div>
    <div class="offcanvas-body pt-0">
      <button id="btnNuevoPlano" class="btn btn-primary w-100 btn-tactil mb-2" type="button"><i class="bi bi-plus-lg"></i> Nuevo plano</button>
      <button id="btnReiniciar" class="btn btn-outline-danger w-100 btn-tactil mb-3" type="button"><i class="bi bi-arrow-counterclockwise"></i> Reiniciar este plano</button>
      <ul id="listaPlanos" class="list-unstyled mb-3"></ul>
      <div class="d-grid gap-2 mb-3">
        <button id="btnCompartir" class="btn btn-outline-secondary btn-tactil" type="button"><i class="bi bi-link-45deg"></i> Enlace para retomar este plano</button>
      </div>
      <label class="form-label small mb-1" for="selPaso">Ajustar a la cuadrícula</label>
      <select id="selPaso" class="form-select form-select-lg mb-3">
        <option value="0">Sin ajuste</option>
        <option value="1">Cada 1 cm</option>
        <option value="5">Cada 5 cm</option>
        <option value="10" selected>Cada 10 cm</option>
        <option value="25">Cada 25 cm</option>
        <option value="50">Cada 50 cm</option>
      </select>
      <p class="small text-secondary">Los planos se guardan solos en este equipo y en nuestro servidor. Con el enlace podés abrirlos desde otro celular o computadora.</p>
    </div>
  </section>

  <!-- Nuevo plano -->
  <div class="modal fade" id="modalNuevo" tabindex="-1" aria-labelledby="tituloNuevo" data-bs-backdrop="static">
    <div class="modal-dialog modal-fullscreen-sm-down modal-dialog-centered">
      <form class="modal-content" id="formNuevo" novalidate>
        <div class="modal-header">
          <h2 class="modal-title h5" id="tituloNuevo">Empezá tu plano</h2>
          <button type="button" class="btn-close btn-tactil-cerrar" data-bs-dismiss="modal" aria-label="Cerrar" id="cerrarNuevo"></button>
        </div>
        <div class="modal-body">
          <p id="textoNuevo" class="small text-secondary">Indicá las medidas interiores del salón. Después podés cambiar la forma, agregar puertas, ventanas y columnas.</p>
          <div id="avisoReiniciar" class="alert alert-warning py-2 small" hidden>
            Se borra todo lo del plano (pisos, máquinas, puertas y elementos) y queda solo un salón vacío con estas medidas.
            Si te arrepentís, tocá <b>Deshacer</b>.
          </div>
          <label class="form-label small mb-1" for="nuevoNombre">Nombre del plano</label>
          <input id="nuevoNombre" class="form-control form-control-lg mb-3" maxlength="80" placeholder="Mi gimnasio" autocomplete="off">
          <div class="row g-2 mb-3">
            <div class="col-6">
              <label class="form-label small mb-1" for="nuevoAncho">Ancho (m)</label>
              <input id="nuevoAncho" class="form-control form-control-lg" inputmode="decimal" value="10" autocomplete="off">
            </div>
            <div class="col-6">
              <label class="form-label small mb-1" for="nuevoLargo">Largo (m)</label>
              <input id="nuevoLargo" class="form-control form-control-lg" inputmode="decimal" value="8" autocomplete="off">
            </div>
          </div>
          <label class="form-label small mb-1" for="nuevoAlto">Alto del techo (m)</label>
          <input id="nuevoAlto" class="form-control form-control-lg" inputmode="decimal" value="3" autocomplete="off">
          <div id="nuevoError" class="alert alert-danger py-2 small mt-3 mb-0" hidden></div>
          <div id="nuevoRecientes" class="mt-4" hidden>
            <div class="small fw-semibold mb-2">O seguí con uno guardado</div>
            <ul class="list-unstyled m-0" id="listaRecientes"></ul>
          </div>
        </div>
        <div class="modal-footer">
          <button id="btnCrearPlano" class="btn btn-primary w-100 btn-tactil" type="submit">Crear plano</button>
        </div>
      </form>
    </div>
  </div>

  <div id="avisoFlotante" class="aviso-flotante" role="status" aria-live="polite" hidden></div>

  <script src="lib/bootstrap/bootstrap.bundle.min.js"></script>
  <script src="lib/konva/konva.min.js"></script>
  <script type="importmap">{ "imports": { "three": "./lib/three/three.module.min.js", "three/addons/": "./lib/three/addons/" } }</script>
  <script type="module" src="assets/js/app.js?v=<?= $v ?>"></script>
</body>
</html>
