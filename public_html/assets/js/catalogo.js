// Panel de catálogo: búsqueda, filtros y detalle. El filtrado es local (son pocas
// máquinas) para que responda al instante y funcione sin señal.
import { pesos, medidasTexto, esc, normalizar } from './formato.js';

export function crearCatalogo({ maquinas, ivaPct, alElegir }) {
  const $ = (id) => document.getElementById(id);
  const lista = $('listaMaquinas');
  const buscar = $('buscar');
  const chips = $('chipsCategorias');
  const soloMedidas = $('soloMedidas');
  const orden = $('orden');
  const contador = $('contador');
  const panelDetalle = bootstrap.Offcanvas.getOrCreateInstance($('panelMaquina'));
  let categoria = '';

  let items = [];
  /** Carga (o recarga, si cambió en el sistema principal) la lista de máquinas. */
  function cargar(nuevas) {
    maquinas = nuevas;
    // Índice de búsqueda sin acentos.
    items = maquinas.map((m) => ({ m, clave: normalizar(`${m.nombre} ${m.codigo}`) }));
    const categorias = [...new Set(maquinas.map((m) => m.categoria).filter(Boolean))].sort();
    if (categoria && !categorias.includes(categoria)) categoria = '';
    chips.innerHTML = ['', ...categorias].map((c) =>
      `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="${c === categoria}">${c ? esc(c) : 'Todas'}</button>`
    ).join('');
    chips.hidden = categorias.length === 0;
  }
  cargar(maquinas);
  chips.addEventListener('click', (ev) => {
    const b = ev.target.closest('.chip');
    if (!b) return;
    categoria = b.dataset.cat;
    chips.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    pintar();
  });

  let espera;
  buscar.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(pintar, 120); });
  soloMedidas.addEventListener('change', pintar);
  orden.addEventListener('change', pintar);

  function filtrar() {
    const q = normalizar(buscar.value.trim());
    const palabras = q.split(/\s+/).filter(Boolean);
    let r = items.filter(({ m, clave }) =>
      (!categoria || m.categoria === categoria) &&
      (!soloMedidas.checked || !m.medidas_pendientes) &&
      palabras.every((p) => clave.includes(p))
    ).map((x) => x.m);
    const o = orden.value;
    if (o === 'precio_asc') r.sort((a, b) => a.precio_neto - b.precio_neto);
    else if (o === 'precio_desc') r.sort((a, b) => b.precio_neto - a.precio_neto);
    else r.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return r;
  }

  function miniatura(m) {
    return m.miniatura
      ? `<img class="miniatura" src="${esc(m.miniatura)}" alt="" width="56" height="56" loading="lazy" decoding="async">`
      : '<span class="miniatura"><i class="bi bi-image"></i></span>';
  }

  function pintar() {
    const r = filtrar();
    contador.textContent = r.length === 1 ? '1 máquina' : `${r.length} máquinas`;
    if (!r.length) {
      lista.innerHTML = '<li class="text-center text-secondary py-5">No hay máquinas con esos filtros.</li>';
      return;
    }
    lista.innerHTML = r.map((m) => {
      const med = medidasTexto(m);
      return `<li><button type="button" class="item-maquina" data-id="${m.id}">
        ${miniatura(m)}
        <span class="item-texto">
          <span class="item-nombre d-block">${esc(m.nombre)}</span>
          <span class="item-sub d-block">${esc(m.codigo)} · ${med ? esc(med) : '<span class="badge badge-pendiente">Medidas pendientes</span>'}</span>
        </span>
        <span class="item-precio">${pesos(m.precio_neto)}<small>+ IVA</small></span>
      </button></li>`;
    }).join('');
  }

  lista.addEventListener('click', (ev) => {
    const b = ev.target.closest('.item-maquina');
    if (b) mostrarDetalle(maquinas.find((m) => m.id === Number(b.dataset.id)));
  });

  function mostrarDetalle(m) {
    if (!m) return;
    $('tituloMaquina').textContent = m.nombre;
    const conIva = Math.round(m.precio_neto * (1 + ivaPct / 100) * 100) / 100;
    const foto = m.foto
      ? `<img class="foto-detalle" src="${esc(m.foto)}" alt="${esc(m.nombre)}" decoding="async">`
      : '<div class="foto-vacia"><i class="bi bi-image"></i><span>Sin foto</span></div>';
    const medidas = m.medidas_pendientes
      ? `<div class="alert alert-warning py-2 small mb-0"><i class="bi bi-rulers"></i> <b>Medidas pendientes.</b>
           En el plano se va a ver con un tamaño aproximado hasta que las carguemos.</div>`
      : `<div class="medidas">
           <div><b>${m.ancho_cm}</b><span>ancho cm</span></div>
           <div><b>${m.largo_cm}</b><span>largo cm</span></div>
           <div><b>${m.alto_cm ?? '—'}</b><span>alto cm</span></div>
         </div>
         <p class="small text-secondary mt-2 mb-0">Espacio de uso recomendado alrededor: ${m.espacio_uso_cm} cm.</p>`;
    $('detalleMaquina').innerHTML = `
      ${foto}
      <div class="d-flex justify-content-between align-items-start mt-3">
        <div class="small text-secondary">${esc(m.codigo)}${m.categoria ? ' · ' + esc(m.categoria) : ''}</div>
        <div class="text-end">
          <div class="fs-5 fw-semibold">${pesos(m.precio_neto)} <small class="fs-6 fw-normal text-secondary">+ IVA</small></div>
          <div class="small text-secondary">${pesos(conIva)} con IVA (${String(ivaPct).replace('.', ',')} %)</div>
        </div>
      </div>
      <div class="mt-3">${medidas}</div>
      ${m.video_url ? `<a class="btn btn-outline-secondary w-100 btn-tactil mt-3" href="${esc(m.video_url)}" target="_blank" rel="noopener"><i class="bi bi-play-circle"></i> Ver video</a>` : ''}
      <button type="button" class="btn btn-primary w-100 btn-tactil mt-2 mb-2" id="btnAgregar">
        <i class="bi bi-plus-lg"></i> Agregar al plano
      </button>`;
    $('btnAgregar').addEventListener('click', () => { panelDetalle.hide(); alElegir?.(m); });
    panelDetalle.show();
  }

  pintar();
  return { pintar, actualizar(nuevas) { cargar(nuevas); pintar(); } };
}
