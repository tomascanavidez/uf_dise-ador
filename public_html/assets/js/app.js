// Arranque de la app: une catálogo, editor 2D, historial y guardado.
import { sesion, catalogo as cargarCatalogo } from './api.js';
import { crearCatalogo } from './catalogo.js';
import { esc } from './formato.js';
import {
  documentoNuevo, migrar, agregarPiso, ubicacionPisos, clonar, calcularAvisos, agregarMaquina, agregarAbertura, agregarColumna,
  agregarElemento, ELEMENTOS, rectangular, redimensionarRect, borrarEsquina, cajaSalon, paredes, formaL,
} from './plano/modelo.js';
import { crearHistorial } from './plano/historial.js';
import { crearEditor } from './plano/editor.js';
import { crearPanelProps } from './plano/props.js';
import { crearPresupuesto } from './presupuesto.js';
import { crearGuardado, misPlanos, ultimoLocal, abrirPorToken, localPorClave, quitarDeEsteEquipo } from './plano/guardado.js';

const $ = (id) => document.getElementById(id);
const oc = (id) => bootstrap.Offcanvas.getOrCreateInstance($(id));
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const fmt = (n, dec = 2) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: dec });

let doc = null;      // documento completo: { version: 2, pisos: [...] }
let actual = 0;      // índice del piso que se está editando
let plano = null;    // = doc.pisos[actual]; el editor y el panel trabajan siempre sobre un piso
function usarDoc(d) {
  doc = d;
  actual = Math.max(0, Math.min(actual, doc.pisos.length - 1));
  plano = doc.pisos[actual];
}
let cat = new Map();
let avisos = { lista: [], estado: new Map() };
let paso = Number(localStorage.getItem('ufg.paso') ?? 10);
const historial = crearHistorial();

// --- Aviso flotante ------------------------------------------------------------
let tAviso;
function avisar(texto, ms = 3500) {
  const el = $('avisoFlotante');
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(tAviso);
  tAviso = setTimeout(() => { el.hidden = true; }, ms);
}

// --- Guardado ------------------------------------------------------------------
const TEXTO_ESTADO = {
  guardando: 'Guardando…', guardado: 'Guardado', pendiente: 'Guardado en este equipo',
  'sin-conexion': 'Sin conexión · guardado en este equipo', conflicto: 'Conflicto de versiones', error: 'No se pudo guardar',
};
const guardado = crearGuardado({
  alEstado(estado, extra) {
    if (estado === 'token') { ponerTokenEnUrl(extra); return; }
    const el = $('estadoGuardado');
    el.textContent = TEXTO_ESTADO[estado] ?? '';
    el.classList.toggle('error', estado === 'error' || estado === 'conflicto');
    if (estado === 'error' && extra) avisar(extra, 6000);
  },
  async alConflicto() {
    const traer = confirm('Este plano se modificó en otro dispositivo.\n\nAceptar: traer la versión guardada (se pierden los cambios de este equipo).\nCancelar: guardar lo de este equipo como un plano nuevo.');
    if (traer) {
      try { const d = await guardado.usarServidor(); usarDoc(migrar(d.datos)); historial.limpiar(); refrescar(); }
      catch (e) { avisar(e.message); }
    } else {
      const d = guardado.comoCopia();
      $('nombrePlano').textContent = d.nombre;
      quitarTokenDeUrl();
    }
  },
});

function ponerTokenEnUrl(token) {
  const u = new URL(location.href);
  u.searchParams.set('p', token);
  history.replaceState(null, '', u);
}
function quitarTokenDeUrl() {
  const u = new URL(location.href);
  u.searchParams.delete('p');
  history.replaceState(null, '', u);
}

// --- Editor y panel de propiedades ---------------------------------------------
const editor = crearEditor($('lienzo'), {
  plano: () => plano,
  catalogo: () => cat,
  aplicar,
  alSeleccionar(s) { props.render(s); $('btnBorrarEsquina').hidden = s?.tipo !== 'vertice'; },
  estadoTemporal: (p) => calcularAvisos(p, cat).estado,
  pisos: () => (doc ? { lista: doc.pisos, actual } : null),
  alCambiarPiso: (j) => cambiarPiso(j),
});
editor.setPaso(paso);
const props = crearPanelProps($('panelProps'), {
  plano: () => plano, catalogo: () => cat, aplicar, avisar,
  seleccionar: (s) => editor.seleccionar(s),
});

/** Centra un punto en la parte del plano que no tapa el panel de propiedades. */
function centrarVisible(x, y) {
  const panel = $('panelProps');
  if (panel.hidden) { editor.centrarEn(x, y); return; }
  const r = panel.getBoundingClientRect();
  const abajo = r.width >= window.innerWidth * 0.9;
  editor.centrarEn(x, y, abajo ? 0 : r.width / 2, abajo ? r.height / 2 : 0);
}
function centrarElemento(sel) {
  if (!sel) return;
  if (sel.tipo === 'abertura') {
    const a = plano.aberturas.find((e) => e.id === sel.id);
    const pa = a && paredes(plano)[a.pared];
    if (pa) {
      const t = (a.desde + a.ancho / 2) / pa.largo;
      centrarVisible(pa.a[0] + (pa.b[0] - pa.a[0]) * t, pa.a[1] + (pa.b[1] - pa.a[1]) * t);
    }
    return;
  }
  const o = ({ maquina: plano.maquinas, columna: plano.columnas, elemento: plano.elementos }[sel.tipo] || []).find((e) => e.id === sel.id);
  if (o) centrarVisible(o.x, o.y);
}

/** Aplica un cambio al piso actual: copia, historial, redibujo y guardado. */
function aplicar(fn) { aplicarDoc((d) => fn(d.pisos[actual])); }

/** Aplica un cambio a todo el documento (agregar o borrar pisos, nombres). */
function aplicarDoc(fn) {
  if (!doc) return;
  const antes = doc, nuevo = clonar(doc);
  fn(nuevo);
  if (JSON.stringify(nuevo) === JSON.stringify(antes)) { refrescar(); return; }
  historial.registrar(antes);
  usarDoc(nuevo);
  refrescar();
  guardado.cambio(doc);
}

// --- Pisos -----------------------------------------------------------------------
function cambiarPiso(j) {
  if (!doc.pisos[j] || j === actual) return;
  const T = ubicacionPisos(doc.pisos);
  editor.seleccionar(null, false);
  editor.desplazar(T[j] - T[actual]); // los pisos no saltan en la pantalla
  actual = j;
  plano = doc.pisos[actual];
  refrescar();
}
let firmaPisos = '';
function pintarPisos() {
  const firma = JSON.stringify([actual, doc.pisos.map((p) => p.nombre)]);
  if (firma === firmaPisos) return;
  firmaPisos = firma;
  $('barraPisos').innerHTML = doc.pisos.map((p, j) => (j === actual
    ? `<div class="dropdown"><button type="button" class="chip-piso activo" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Piso actual: ${esc(p.nombre)}. Opciones">
         <i class="bi bi-layers-fill"></i> ${esc(p.nombre)} <i class="bi bi-chevron-down small"></i></button>
       <ul class="dropdown-menu menu-tactil">
         <li><button class="dropdown-item" type="button" data-piso-acc="renombrar"><i class="bi bi-pencil"></i> Cambiar nombre</button></li>
         ${doc.pisos.length > 1 ? '<li><button class="dropdown-item text-danger" type="button" data-piso-acc="borrar"><i class="bi bi-trash"></i> Borrar este piso</button></li>' : ''}
       </ul></div>`
    : `<button type="button" class="chip-piso" data-piso="${j}">${esc(p.nombre)}</button>`)).join('')
    + '<button type="button" class="chip-piso agregar" data-piso-acc="agregar" aria-label="Agregar un piso"><i class="bi bi-plus-lg"></i> Piso</button>';
}
$('barraPisos').addEventListener('click', (e) => {
  const b = e.target.closest('[data-piso], [data-piso-acc]');
  if (!b) return;
  if (b.dataset.piso) return cambiarPiso(Number(b.dataset.piso));
  const acc = b.dataset.pisoAcc;
  if (acc === 'agregar') {
    if (doc.pisos.length >= 10) { avisar('Se pueden cargar hasta 10 pisos.'); return; }
    let nuevo = 0;
    aplicarDoc((d) => { nuevo = agregarPiso(d, actual); });
    cambiarPiso(nuevo);
    editor.encuadrar();
    avisar('Piso agregado con la misma forma, columnas y escaleras. La forma se cambia desde “Salón”.', 5000);
  } else if (acc === 'renombrar') {
    const n = prompt('Nombre del piso', plano.nombre);
    if (n === null) return;
    const nombre = n.trim().slice(0, 40) || plano.nombre;
    aplicarDoc((d) => { d.pisos[actual].nombre = nombre; });
  } else if (acc === 'borrar') {
    const cant = plano.maquinas.length + plano.elementos.length;
    if (!confirm(`¿Borrar “${plano.nombre}”${cant ? ` y lo que tiene adentro (${cant} elementos)` : ''}? Se puede deshacer.`)) return;
    const borrar = actual;
    editor.seleccionar(null, false);
    actual = Math.max(0, borrar - 1);
    aplicarDoc((d) => { d.pisos.splice(borrar, 1); });
    editor.encuadrar();
  }
});

function existe(s) {
  if (!s) return true;
  if (s.tipo === 'vertice') return s.indice < plano.salon.puntos.length;
  const l = { maquina: plano.maquinas, columna: plano.columnas, abertura: plano.aberturas, elemento: plano.elementos }[s.tipo];
  return !!l?.some((o) => o.id === s.id);
}

/** Avisos de todos los pisos (con el nombre del piso adelante si hay más de uno). */
function calcularTodo() {
  const lista = [];
  let estado = new Map();
  doc.pisos.forEach((p, j) => {
    const r = calcularAvisos(p, cat);
    if (j === actual) estado = r.estado;
    const pref = doc.pisos.length > 1 ? p.nombre + ': ' : '';
    for (const a of r.lista) lista.push({ ...a, texto: pref + a.texto, piso: j });
  });
  const orden = { error: 0, aviso: 1, info: 2 };
  lista.sort((a, b) => orden[a.nivel] - orden[b.nivel] || (a.piso === actual ? -1 : 0) - (b.piso === actual ? -1 : 0));
  return { lista, estado };
}

function refrescar() {
  avisos = calcularTodo();
  pintarPisos();
  if (!existe(editor.seleccion)) editor.seleccionar(null, false);
  editor.render(avisos.estado);
  props.render(editor.seleccion);
  pintarAvisos();
  $('btnDeshacer').disabled = !historial.puedeDeshacer;
  $('btnRehacer').disabled = !historial.puedeRehacer;
}

function deshacer() {
  const p = historial.deshacer(doc);
  if (p) { usarDoc(p); refrescar(); guardado.cambio(doc); }
}
function rehacer() {
  const p = historial.rehacer(doc);
  if (p) { usarDoc(p); refrescar(); guardado.cambio(doc); }
}
$('btnDeshacer').addEventListener('click', deshacer);
$('btnRehacer').addEventListener('click', rehacer);
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select') || !$('vista3d').hidden) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? rehacer() : deshacer(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); rehacer(); }
});

// Safari de iPhone ignora touch-action para el zoom de página: se frena acá.
['gesturestart', 'gesturechange'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));

$('btnZoomMas').addEventListener('click', () => editor.zoom(1.3));
$('btnZoomMenos').addEventListener('click', () => editor.zoom(1 / 1.3));
$('btnEncuadrar').addEventListener('click', () => editor.encuadrar());

// --- Avisos --------------------------------------------------------------------
function pintarAvisos() {
  const serios = avisos.lista.filter((a) => a.nivel !== 'info');
  $('btnAvisos').hidden = avisos.lista.length === 0;
  $('nAvisos').textContent = serios.length || '';
  $('nAvisos').hidden = serios.length === 0;
  const icono = { error: 'bi-x-octagon-fill text-danger', aviso: 'bi-exclamation-triangle-fill text-warning', info: 'bi-info-circle text-secondary' };
  $('listaAvisos').innerHTML = avisos.lista.length
    ? avisos.lista.map((a, i) => `<li><button type="button" class="item-aviso" data-i="${i}"><i class="bi ${icono[a.nivel]}"></i><span>${esc(a.texto)}</span></button></li>`).join('')
    : '<li class="text-secondary py-3">No hay avisos. ¡Todo en orden!</li>';
}
$('btnAvisos').addEventListener('click', () => oc('panelAvisos').show());
$('listaAvisos').addEventListener('click', (e) => {
  const b = e.target.closest('[data-i]');
  if (!b) return;
  const a = avisos.lista[Number(b.dataset.i)];
  oc('panelAvisos').hide();
  if (!a?.sel) return;
  if (a.piso !== actual) cambiarPiso(a.piso);
  editor.seleccionar(a.sel);
  centrarElemento(a.sel);
});

// --- Agregar elementos -----------------------------------------------------------
function agregarDesdeCatalogo(m) {
  const c = editor.centroVista();
  let id = null;
  aplicar((p) => { id = agregarMaquina(p, m, cat, c.x, c.y, paso || 10); });
  oc('panelCatalogo').hide();
  editor.seleccionar({ tipo: 'maquina', id });
  centrarElemento({ tipo: 'maquina', id });
  avisar(`Agregada: ${m.nombre}`);
}
// Panel "Agregar": las secciones de elementos salen de ELEMENTOS (una sola lista para todo).
const SECCIONES = [['escalera', 'Escaleras'], ['sala', 'Baños y vestuarios'], ['seguridad', 'Seguridad']];
$('seccionesElementos').innerHTML = SECCIONES.map(([g, titulo]) => `
  <h3 class="titulo-seccion">${titulo}</h3>
  <div class="grilla-agregar">${Object.entries(ELEMENTOS).filter(([, t]) => t.grupo === g).map(([tipo, t]) => `
    <button type="button" class="tile-agregar" data-elemento="${tipo}"><i class="bi ${t.icono}" ${t.color ? `style="color:${t.color}"` : ''}></i><span>${esc(t.nombre)}</span></button>`).join('')}
  </div>`).join('');
$('panelAgregar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-agregar], [data-elemento]');
  if (!b) return;
  oc('panelAgregar').hide();
  const c = editor.centroVista();
  let id = null, sel;
  if (b.dataset.elemento) {
    aplicar((p) => { id = agregarElemento(p, b.dataset.elemento, cat, c.x, c.y, paso || 10); });
    sel = { tipo: 'elemento', id };
  } else if (b.dataset.agregar === 'columna') {
    aplicar((p) => { id = agregarColumna(p, c.x, c.y); });
    sel = { tipo: 'columna', id };
  } else {
    aplicar((p) => { id = agregarAbertura(p, b.dataset.agregar); });
    sel = { tipo: 'abertura', id };
  }
  editor.seleccionar(sel);
  centrarElemento(sel);
});

// --- Salón ---------------------------------------------------------------------
$('panelSalon').addEventListener('show.bs.offcanvas', () => {
  const r = rectangular(plano);
  $('salonRect').hidden = !r;
  $('salonNoRect').hidden = !!r;
  $('btnVolverRect').hidden = !!r;
  $('btnFormaL').hidden = !r;
  if (r) { $('salonAncho').value = fmt(r.ancho / 100); $('salonLargo').value = fmt(r.largo / 100); }
  $('salonAlto').value = fmt(plano.salon.alto / 100);
  $('salonEspesor').value = plano.salon.espesor;
  $('salonError').hidden = true;
  $('tituloSalon').textContent = doc.pisos.length > 1 ? `Salón · ${plano.nombre}` : 'Salón';
});
$('formSalon').addEventListener('submit', (e) => {
  e.preventDefault();
  const r = rectangular(plano);
  const ancho = num($('salonAncho').value), largo = num($('salonLargo').value);
  const alto = num($('salonAlto').value), espesor = num($('salonEspesor').value);
  const err = (r && (!(ancho >= 1 && ancho <= 100) || !(largo >= 1 && largo <= 100))) ? 'El ancho y el largo deben estar entre 1 y 100 m.'
    : !(alto >= 1.5 && alto <= 20) ? 'El alto debe estar entre 1,5 y 20 m.'
    : !(espesor >= 5 && espesor <= 100) ? 'El espesor de pared debe estar entre 5 y 100 cm.' : null;
  if (err) { $('salonError').textContent = err; $('salonError').hidden = false; return; }
  aplicar((p) => {
    if (r) redimensionarRect(p, Math.round(ancho * 100), Math.round(largo * 100));
    p.salon.alto = Math.round(alto * 100);
    p.salon.espesor = Math.round(espesor);
  });
  oc('panelSalon').hide();
  editor.encuadrar();
});
function entrarModoParedes() {
  oc('panelSalon').hide();
  editor.seleccionar(null, false);
  editor.setModoParedes(true);
  $('bannerParedes').hidden = false;
  $('barraPisos').hidden = true;
  // El salón se acomoda arriba del cartel de instrucciones.
  const r = $('bannerParedes').getBoundingClientRect(), l = $('lienzo').getBoundingClientRect();
  editor.encuadrar(Math.max(0, l.bottom - r.top + 8));
}
$('btnEditarParedes').addEventListener('click', entrarModoParedes);
$('btnFormaL').addEventListener('click', () => {
  aplicar((p) => formaL(p));
  entrarModoParedes();
  avisar('Listo. Arrastrá las paredes del recorte para ajustar las medidas.', 5000);
});
$('btnParedesListo').addEventListener('click', () => {
  editor.setModoParedes(false);
  $('bannerParedes').hidden = true;
  $('btnBorrarEsquina').hidden = true;
  $('barraPisos').hidden = false;
});
$('btnBorrarEsquina').addEventListener('click', () => {
  const s = editor.seleccion;
  if (s?.tipo !== 'vertice') return;
  if (plano.salon.puntos.length <= 3) { avisar('El salón necesita al menos 3 esquinas.'); return; }
  editor.seleccionar(null, false);
  aplicar((p) => borrarEsquina(p, s.indice));
});
$('btnVolverRect').addEventListener('click', () => {
  aplicar((p) => {
    const b = cajaSalon(p);
    // Se lleva todo para que la esquina superior izquierda quede en (0, 0).
    for (const o of [...p.maquinas, ...p.columnas, ...p.elementos]) { o.x -= b.x; o.y -= b.y; }
    redimensionarRect(p, Math.round(b.w), Math.round(b.h));
  });
  oc('panelSalon').hide();
  editor.encuadrar();
});

// --- Nombre del plano -------------------------------------------------------------
$('btnNombre').addEventListener('click', () => {
  if (!guardado.doc) return;
  const n = prompt('Nombre del plano', guardado.doc.nombre);
  if (n === null) return;
  const nombre = n.trim().slice(0, 80) || 'Mi gimnasio';
  $('nombrePlano').textContent = nombre;
  guardado.cambio(doc, nombre);
});

// --- Abrir, crear y listar planos ---------------------------------------------------
function abrirDoc(guardadoDoc) {
  guardadoDoc.datos = migrar(guardadoDoc.datos); // los planos viejos (un solo salón) pasan a "Planta baja"
  actual = 0;
  usarDoc(guardadoDoc.datos);
  historial.limpiar();
  editor.setModoParedes(false);
  $('bannerParedes').hidden = true;
  $('barraPisos').hidden = false;
  editor.seleccionar(null, false);
  guardado.abrir(guardadoDoc);
  $('nombrePlano').textContent = guardadoDoc.nombre;
  if (guardadoDoc.token) ponerTokenEnUrl(guardadoDoc.token); else quitarTokenDeUrl();
  refrescar();
  editor.encuadrar();
}

async function abrirGuardado(item) {
  try {
    const doc = item.token ? await abrirPorToken(item.token) : localPorClave(item.clave);
    if (!doc) throw new Error('No se encontró el plano en este equipo.');
    abrirDoc(doc);
  } catch (e) { avisar(e.message); }
}

const modalNuevo = bootstrap.Modal.getOrCreateInstance($('modalNuevo'));
let reiniciando = false; // el mismo formulario sirve para crear un plano o para reiniciar el actual
function mostrarNuevo(obligatorio = false, reiniciar = false) {
  reiniciando = reiniciar;
  $('tituloNuevo').textContent = reiniciar ? 'Reiniciar el plano' : 'Empezá tu plano';
  $('textoNuevo').hidden = reiniciar;
  $('avisoReiniciar').hidden = !reiniciar;
  $('btnCrearPlano').textContent = reiniciar ? 'Reiniciar' : 'Crear plano';
  $('btnCrearPlano').classList.toggle('btn-danger', reiniciar);
  $('btnCrearPlano').classList.toggle('btn-primary', !reiniciar);
  if (reiniciar) {
    // Se proponen las medidas actuales de la planta baja.
    const b = cajaSalon(doc.pisos[0]);
    $('nuevoNombre').value = guardado.doc?.nombre ?? '';
    $('nuevoAncho').value = fmt(b.w / 100); $('nuevoLargo').value = fmt(b.h / 100);
    $('nuevoAlto').value = fmt(doc.pisos[0].salon.alto / 100);
  }
  $('cerrarNuevo').hidden = obligatorio;
  $('nuevoError').hidden = true;
  const recientes = obligatorio ? misPlanos() : [];
  $('nuevoRecientes').hidden = recientes.length === 0;
  $('listaRecientes').innerHTML = recientes.slice(0, 5).map((p) =>
    `<li><button type="button" class="btn btn-outline-secondary w-100 btn-tactil mb-2 text-start" data-clave="${esc(p.clave)}">${esc(p.nombre)}</button></li>`).join('');
  modalNuevo.show();
}
$('listaRecientes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-clave]');
  if (!b) return;
  const item = misPlanos().find((p) => p.clave === b.dataset.clave);
  modalNuevo.hide();
  if (item) abrirGuardado(item);
});
$('formNuevo').addEventListener('submit', (e) => {
  e.preventDefault();
  const ancho = num($('nuevoAncho').value), largo = num($('nuevoLargo').value), alto = num($('nuevoAlto').value);
  const err = !(ancho >= 1 && ancho <= 100) || !(largo >= 1 && largo <= 100) ? 'El ancho y el largo deben estar entre 1 y 100 m.'
    : !(alto >= 1.5 && alto <= 20) ? 'El alto debe estar entre 1,5 y 20 m.' : null;
  if (err) { $('nuevoError').textContent = err; $('nuevoError').hidden = false; return; }
  const nombre = $('nuevoNombre').value.trim().slice(0, 80) || 'Mi gimnasio';
  modalNuevo.hide();
  if (reiniciando && doc) {
    // Mismo plano (mismo enlace), contenido nuevo. Se puede deshacer.
    editor.setModoParedes(false);
    $('bannerParedes').hidden = true;
    $('barraPisos').hidden = false;
    editor.seleccionar(null, false);
    const nuevo = documentoNuevo(Math.round(ancho * 100), Math.round(largo * 100), Math.round(alto * 100));
    actual = 0;
    aplicarDoc((d) => { d.pisos = nuevo.pisos; });
    if (nombre !== guardado.doc?.nombre) { $('nombrePlano').textContent = nombre; guardado.cambio(doc, nombre); }
    editor.encuadrar();
    avisar('Plano reiniciado. Si te arrepentís, tocá “Deshacer”.', 5000);
    return;
  }
  abrirDoc({ nombre, datos: documentoNuevo(Math.round(ancho * 100), Math.round(largo * 100), Math.round(alto * 100)), pendiente: true });
  avisar('Plano creado. Agregá máquinas desde “Máquinas”.');
});

function pintarMenu() {
  const actual = guardado.doc?.clave;
  const lista = misPlanos();
  $('listaPlanos').innerHTML = lista.length ? lista.map((p) => `
    <li class="item-plano ${p.clave === actual ? 'actual' : ''}">
      <button type="button" data-abrir="${esc(p.clave)}">${esc(p.nombre)}
        <small>${p.actualizado ? new Date(p.actualizado).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : ''}${p.token ? '' : ' · solo en este equipo'}</small></button>
      <button type="button" class="btn btn-light btn-tactil-cerrar" data-quitar="${esc(p.clave)}" aria-label="Quitar ${esc(p.nombre)} de este equipo"><i class="bi bi-trash"></i></button>
    </li>`).join('') : '<li class="small text-secondary">Todavía no hay planos guardados.</li>';
}
$('btnMenu').addEventListener('click', () => { pintarMenu(); oc('panelMenu').show(); });
$('listaPlanos').addEventListener('click', (e) => {
  const abrir = e.target.closest('[data-abrir]'), quitar = e.target.closest('[data-quitar]');
  if (abrir) {
    const item = misPlanos().find((p) => p.clave === abrir.dataset.abrir);
    oc('panelMenu').hide();
    if (item && item.clave !== guardado.doc?.clave) abrirGuardado(item);
  } else if (quitar) {
    const item = misPlanos().find((p) => p.clave === quitar.dataset.quitar);
    if (!item) return;
    const msj = item.token ? `¿Quitar “${item.nombre}” de este equipo? Lo vas a poder abrir de nuevo con su enlace.`
      : `“${item.nombre}” todavía no se guardó en el servidor. Si lo quitás, se pierde. ¿Quitarlo igual?`;
    if (!confirm(msj)) return;
    quitarDeEsteEquipo(item.clave);
    if (item.clave === guardado.doc?.clave) { oc('panelMenu').hide(); doc = plano = null; mostrarNuevo(true); }
    else pintarMenu();
  }
});
$('btnNuevoPlano').addEventListener('click', () => { oc('panelMenu').hide(); mostrarNuevo(false); });
$('btnReiniciar').addEventListener('click', () => { if (!doc) return; oc('panelMenu').hide(); mostrarNuevo(false, true); });
$('btnCompartir').addEventListener('click', async () => {
  const token = guardado.doc?.token;
  if (!token) { avisar('El plano todavía no se guardó en el servidor. Revisá la conexión y probá en unos segundos.'); return; }
  const url = new URL(location.pathname + '?p=' + token, location.origin).href;
  try {
    if (navigator.share) { await navigator.share({ title: guardado.doc.nombre, text: 'Mi plano de gimnasio', url }); return; }
    await navigator.clipboard.writeText(url);
    avisar('Enlace copiado. Guardalo para retomar el plano desde otro equipo.');
  } catch {
    prompt('Copiá este enlace para retomar el plano:', url);
  }
});
$('selPaso').value = String(paso);
$('selPaso').addEventListener('change', () => {
  paso = Number($('selPaso').value);
  localStorage.setItem('ufg.paso', String(paso));
  editor.setPaso(paso);
});

// --- Vista 3D (carga diferida) ------------------------------------------------------------
const MOTOR_3D = 'lib/three/three.module.min.js';
const TAM_MOTOR_3D = 761000; // bytes aprox., para el progreso si el servidor no informa el tamaño
let vista3d = null;
const opciones3D = { pisos: 'actual', paredesBajas: false };

function hayWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch { return false; }
}
function carga3D(texto, fraccion) {
  $('carga3D').hidden = texto === null;
  if (texto === null) return;
  $('textoCarga3D').textContent = texto;
  $('barraCarga3D').style.width = Math.round(Math.max(0, Math.min(1, fraccion)) * 100) + '%';
}
function error3D(texto) {
  carga3D(null);
  $('textoError3D').textContent = texto;
  $('error3D').hidden = false;
}
/** Descarga el motor 3D mostrando el avance; después el import() lo toma de la caché. */
async function descargarConProgreso(url, total, alAvance) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const largo = Number(r.headers.get('Content-Length')) || total;
  if (!r.body?.getReader) { await r.arrayBuffer(); return; }
  const lector = r.body.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    n += value.length;
    alAvance(Math.min(0.99, n / largo));
  }
}
function pintarFotos3D(listas, total) {
  $('fotos3D').hidden = !total || listas >= total;
  $('fotos3D').textContent = `Cargando fotos y modelos ${listas}/${total}…`;
}

async function abrir3D() {
  if (!doc) return;
  if (editor.modoParedes) $('btnParedesListo').click();
  editor.seleccionar(null, false);
  $('vista3d').hidden = false;
  $('avisoFlotante').hidden = true;
  document.body.classList.add('en-3d');
  $('error3D').hidden = true;
  $('ayuda3D').classList.remove('oculta');
  setTimeout(() => $('ayuda3D').classList.add('oculta'), 6000);
  if (!hayWebGL()) {
    error3D('Este equipo o navegador no puede mostrar la vista 3D (WebGL desactivado). Podés seguir usando el plano 2D, o probar con Chrome, Firefox o Safari actualizados.');
    return;
  }
  // Selector de pisos (solo si hay más de uno).
  const sel = $('selPisos3D');
  sel.hidden = doc.pisos.length < 2;
  sel.innerHTML = `<option value="actual">Solo ${esc(plano.nombre)}</option><option value="todos">Todos los pisos</option>`;
  sel.value = opciones3D.pisos;
  if (!vista3d) {
    carga3D('Descargando el motor 3D…', 0);
    try {
      await descargarConProgreso(MOTOR_3D, TAM_MOTOR_3D, (f) => carga3D('Descargando el motor 3D…', f * 0.9));
      carga3D('Preparando la vista…', 0.95);
      const { crearVista3D } = await import('./vista3d.js');
      vista3d = crearVista3D($('lienzo3D'), { alTocar: (t) => avisar(t, 2500), alProgreso: pintarFotos3D });
      $('lienzo3D').vista = vista3d; // para las pruebas automáticas (info de la escena)
      $('lienzo3D').querySelector('canvas').addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        error3D('La vista 3D se detuvo porque el equipo se quedó sin memoria gráfica. Volvé al plano y abrila de nuevo.');
      });
    } catch (e) {
      console.error(e);
      error3D('No se pudo cargar la vista 3D. Revisá la conexión y probá de nuevo.');
      return;
    }
  }
  carga3D('Armando el salón…', 1);
  await new Promise((r) => requestAnimationFrame(() => r()));
  try {
    vista3d.mostrar(doc, actual, cat, opciones3D);
    carga3D(null);
  } catch (e) {
    console.error(e);
    error3D('No se pudo armar la vista 3D de este plano.');
  }
}
function cerrar3D() {
  $('vista3d').hidden = true;
  document.body.classList.remove('en-3d');
  vista3d?.liberar(); // libera memoria gráfica; se vuelve a armar al abrir
}
$('btn3D').addEventListener('click', abrir3D);
$('btnCerrar3D').addEventListener('click', cerrar3D);
$('btnError3D').addEventListener('click', cerrar3D);
$('btnEncuadrar3D').addEventListener('click', () => vista3d?.encuadrar());
$('btnArriba3D').addEventListener('click', () => vista3d?.desdeArriba());
$('btnParedes3D').addEventListener('click', () => {
  opciones3D.paredesBajas = !opciones3D.paredesBajas;
  $('btnParedes3D').setAttribute('aria-pressed', String(opciones3D.paredesBajas));
  vista3d?.actualizar({ paredesBajas: opciones3D.paredesBajas });
});
$('selPisos3D').addEventListener('change', () => {
  opciones3D.pisos = $('selPisos3D').value;
  vista3d?.mostrar(doc, actual, cat, opciones3D);
});
$('lienzo3D').addEventListener('pointerdown', () => $('ayuda3D').classList.add('oculta'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('vista3d').hidden) cerrar3D(); });

// --- Presupuesto -------------------------------------------------------------------
/** Una imagen por piso (máx. 4) para el PDF. La vista del editor queda como estaba. */
function capturasPlano() {
  if (!doc) return [];
  const antes = actual, lista = [];
  try {
    doc.pisos.slice(0, 4).forEach((p, j) => {
      actual = j; plano = p;
      lista.push({ titulo: doc.pisos.length > 1 ? p.nombre : '', data: editor.capturar({ ancho: 1400, alto: 980 }) });
    });
  } finally {
    actual = antes; plano = doc.pisos[actual];
    editor.render();
  }
  return lista;
}
const presupuesto = crearPresupuesto({ guardado, documento: () => doc, capturas: capturasPlano });
$('btnPresupuesto').addEventListener('click', () => {
  $('avisoFlotante').hidden = true;
  document.querySelectorAll('.offcanvas.show').forEach((e) => { if (e.id !== 'panelPresupuesto') bootstrap.Offcanvas.getInstance(e)?.hide(); });
  presupuesto.abrir();
});

// --- Catálogo al día -------------------------------------------------------------------
// El catálogo sale en vivo del sistema principal. Con la app abierta se vuelve a preguntar
// cada tanto (si no cambió, el servidor responde 304 sin datos) y al volver a la pestaña.
let catalogoUI = null, versionCatalogo = null, ultimaRevision = Date.now();
async function revisarCatalogo() {
  if (!catalogoUI || !navigator.onLine || document.visibilityState !== 'visible') return;
  ultimaRevision = Date.now();
  try {
    const c = await cargarCatalogo();
    if (c.desdeCache || c.version === versionCatalogo) return;
    versionCatalogo = c.version;
    cat = new Map(c.maquinas.map((m) => [m.id, m]));
    catalogoUI.actualizar(c.maquinas);
    if (doc) refrescar();   // medidas, fotos y avisos nuevos en el plano
  } catch { /* sin señal: se reintenta en la próxima vuelta */ }
}
setInterval(revisarCatalogo, 3 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (Date.now() - ultimaRevision > 60 * 1000) revisarCatalogo(); });

// --- Inicio --------------------------------------------------------------------------
async function iniciar() {
  let ivaPct = 21;
  try { ivaPct = (await sesion()).iva_pct; } catch { /* sin señal */ }
  try {
    const c = await cargarCatalogo();
    if (c.desdeCache) avisar('Sin conexión: se usa el último catálogo descargado.');
    cat = new Map(c.maquinas.map((m) => [m.id, m]));
    versionCatalogo = c.version;
    catalogoUI = crearCatalogo({ maquinas: c.maquinas, ivaPct, alElegir: agregarDesdeCatalogo });
  } catch (e) {
    $('listaMaquinas').innerHTML = `<li class="text-center text-danger py-5">${esc(e.message)}</li>`;
  }

  const token = new URL(location.href).searchParams.get('p');
  if (token && /^[a-f0-9]{32}$/.test(token)) {
    try { abrirDoc(await abrirPorToken(token)); return; }
    catch (e) { avisar('No se pudo abrir el plano del enlace: ' + e.message, 6000); quitarTokenDeUrl(); }
  }
  const ultimo = ultimoLocal();
  if (ultimo?.datos) { abrirDoc(ultimo); return; }
  mostrarNuevo(true);
}

iniciar();
