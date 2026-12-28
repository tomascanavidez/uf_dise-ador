// Panel "Presupuesto": cotiza en el servidor, junta los datos de contacto y crea el pedido.
// Los precios los calcula SIEMPRE el servidor con el plano guardado; acá solo se muestran.
import { cotizar, pedidoCrear, ErrorApi } from './api.js';
import { esc, pesos } from './formato.js';

const $ = (id) => document.getElementById(id);
const CONTACTO = 'ufg.contacto';

/** UUID v4. crypto.randomUUID solo existe en HTTPS: en la red local de prueba se arma a mano. */
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const leer = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const escribir = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio */ } };

/**
 * @param {object} o
 * @param {object} o.guardado      módulo de guardado (doc, enviarAhora)
 * @param {() => object} o.documento  documento actual (todos los pisos)
 * @param {() => {titulo:string, data:string}[]} o.capturas  imágenes del plano, una por piso
 */
export function crearPresupuesto({ guardado, documento, capturas }) {
  const panel = bootstrap.Offcanvas.getOrCreateInstance($('panelPresupuesto'));
  let cot = null, ocupado = false, pedidoListo = null;

  const ver = (que) => {
    $('presCargando').hidden = que !== 'cargando';
    $('presForm').hidden = que !== 'form';
    $('presListo').hidden = que !== 'listo';
  };
  const mensaje = (texto, tipo = 'warning') => {
    $('presMensaje').hidden = !texto;
    $('presMensaje').className = `alert alert-${tipo} py-2 small`;
    $('presMensaje').innerHTML = texto || '';
  };
  const cargando = (texto) => { $('presCargandoTxt').textContent = texto; ver('cargando'); };

  /** Guarda ya lo pendiente y devuelve {token, version}, o lanza un error entendible. */
  async function planoAlDia() {
    await guardado.enviarAhora();
    const d = guardado.doc;
    if (!d?.token || d.pendiente) {
      throw new Error(navigator.onLine
        ? 'No se pudo guardar el plano en el servidor. Probá de nuevo en un momento.'
        : 'Estás sin conexión. Cuando vuelva la señal, probá de nuevo.');
    }
    return { token: d.token, version: d.version };
  }

  function pintar() {
    const f = cot.factura;
    $('presItems').innerHTML = cot.items.map((i) => `
      <li><span class="cant">${i.cant}×</span>
        <span class="nom">${esc(i.nombre)}<small>${esc(i.codigo)} · ${pesos(i.precio_unit)} c/u</small></span>
        <span class="sub">${pesos(i.subtotal)}</span></li>`).join('');
    $('presIvaPct').textContent = String(cot.iva_pct).replace('.', ',');
    $('presVigencia').textContent = cot.vigencia_dias;
    $('presNeto').textContent = pesos(cot.neto);
    $('presIva').textContent = pesos(cot.iva);
    document.querySelectorAll('.fila-iva').forEach((e) => { e.hidden = !f; });
    $('presTotal').textContent = pesos(cot.total);
    $('presFactura').checked = f;
  }

  async function recotizar(factura) {
    const { token } = await planoAlDia();
    cot = await cotizar(token, factura);
    if (cot.faltantes.length) {
      mensaje('Hay máquinas del plano que ya no están en el catálogo. Sacalas del plano para poder pedir el presupuesto.', 'danger');
    }
    pintar();
  }

  async function abrir() {
    const d = documento();
    if (!d) return;
    const n = d.pisos.reduce((t, p) => t + p.maquinas.length, 0);
    mensaje('');
    $('presError').hidden = true;
    panel.show();
    if (!n) {
      ver('none');
      mensaje('Todavía no hay máquinas en el plano. Agregalas desde <b>Máquinas</b> y volvé a tocar <b>Cotizar</b>.', 'info');
      return;
    }
    // Si el plano no cambió desde el último pedido, muestra ese pedido otra vez.
    if (pedidoListo && pedidoListo.version === guardado.doc?.version && pedidoListo.token === guardado.doc?.token && !guardado.doc?.pendiente) {
      mostrarListo(pedidoListo.r); return;
    }
    cargando('Calculando…');
    const c = leer(CONTACTO, {});
    const llenar = (id, v) => { if (!$(id).value) $(id).value = v || ''; };
    llenar('presNombre', c.nombre);
    llenar('presTelefono', c.telefono);
    llenar('presGym', c.gym || guardado.doc?.nombre);
    try {
      await recotizar(c.factura === true);
      ver('form');
    } catch (e) {
      ver('none');
      mensaje(esc(e.message), 'danger');
    }
  }

  function mostrarListo(r) {
    $('presNumero').textContent = r.numero;
    $('presListoTotal').textContent = pesos(r.total);
    $('presVence').textContent = new Date(r.vence + 'T12:00:00').toLocaleDateString('es-AR');
    $('presWhatsapp').href = r.whatsapp;
    $('presPdf').href = r.pdf_url;
    mensaje('');
    ver('listo');
  }

  $('presFactura').addEventListener('change', async () => {
    if (ocupado) return;
    ocupado = true; $('presEnviar').disabled = true;
    try { await recotizar($('presFactura').checked); }
    catch (e) { $('presError').textContent = e.message; $('presError').hidden = false; $('presFactura').checked = !$('presFactura').checked; }
    finally { ocupado = false; $('presEnviar').disabled = false; }
  });

  $('presForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (ocupado) return;
    const datos = {
      nombre: $('presNombre').value.trim(), telefono: $('presTelefono').value.trim(),
      gym: $('presGym').value.trim(), comentario: $('presComentario').value.trim(), factura: $('presFactura').checked,
    };
    const error = (t, campo) => { $('presError').textContent = t; $('presError').hidden = false; if (campo) $(campo).focus(); };
    if (datos.nombre.length < 2) return error('Completá tu nombre.', 'presNombre');
    if (datos.telefono.replace(/\D/g, '').length < 8) return error('Escribí tu teléfono con código de área (ej.: 387 4123456).', 'presTelefono');
    if (datos.gym.length < 2) return error('Completá el nombre del gimnasio.', 'presGym');
    $('presError').hidden = true;
    escribir(CONTACTO, { nombre: datos.nombre, telefono: datos.telefono, gym: datos.gym, factura: datos.factura });

    ocupado = true; $('presEnviar').disabled = true;
    const boton = $('presEnviar').innerHTML;
    $('presEnviar').innerHTML = '<span class="spinner-border spinner-border-sm"></span> Enviando…';
    try {
      for (let intento = 0; intento < 2; intento++) {
        const { token, version } = await planoAlDia();
        // Misma clave para el mismo envío (doble toque, reintento sin señal): el servidor no duplica.
        const firma = JSON.stringify([token, version, datos]);
        let p = leer('ufg.pedido.envio', null);
        if (!p || p.firma !== firma) { p = { firma, clave: uuid() }; escribir('ufg.pedido.envio', p); }
        let imagenes = [];
        try { imagenes = capturas(); } catch { /* el PDF sale igual, sin la imagen */ }
        try {
          const r = await pedidoCrear({ ...datos, clave: p.clave, token, version, imagenes });
          pedidoListo = { token, version, r };
          mostrarListo(r);
          return;
        } catch (e) {
          // El plano se guardó de nuevo justo en el medio: se reintenta una vez con la versión nueva.
          if (e instanceof ErrorApi && e.estado === 409 && intento === 0) continue;
          throw e;
        }
      }
    } catch (e) {
      error(e.message);
    } finally {
      ocupado = false; $('presEnviar').disabled = false; $('presEnviar').innerHTML = boton;
    }
  });

  $('presOtro').addEventListener('click', () => panel.hide());

  return { abrir };
}
