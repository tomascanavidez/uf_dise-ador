// Guardado automático: copia local inmediata (localStorage) y envío al servidor
// unos segundos después de cada cambio. Si no hay señal, queda pendiente y se
// reintenta al volver la conexión o al reabrir la app.
import { planoCrear, planoGuardar, planoObtener, ErrorApi } from '../api.js';

const LISTA = 'ufg.planos.v1';      // [{ token|null, clave, nombre, actualizado }]
const ACTUAL = 'ufg.plano.actual';  // clave local del plano abierto
const ESPERA_MS = 2500;

const leer = (k, def = null) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
const escribir = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const misPlanos = () => leer(LISTA, []).sort((a, b) => (b.actualizado || '').localeCompare(a.actualizado || ''));

export function quitarDeEsteEquipo(clave) {
  escribir(LISTA, leer(LISTA, []).filter((p) => p.clave !== clave));
  localStorage.removeItem('ufg.plano.' + clave);
  if (localStorage.getItem(ACTUAL) === JSON.stringify(clave)) localStorage.removeItem(ACTUAL);
}

export function crearGuardado({ alEstado, alConflicto }) {
  // doc = { clave, token, version, nombre, datos, pendiente, actualizado }
  let doc = null, temporizador = 0, enviando = null;

  const persistirLocal = () => {
    doc.actualizado = new Date().toISOString();
    const ok = escribir('ufg.plano.' + doc.clave, doc);
    const lista = leer(LISTA, []).filter((p) => p.clave !== doc.clave);
    lista.push({ clave: doc.clave, token: doc.token, nombre: doc.nombre, actualizado: doc.actualizado });
    escribir(LISTA, lista);
    escribir(ACTUAL, doc.clave);
    if (!ok) alEstado('error', 'No hay espacio en el navegador para guardar la copia local.');
  };

  async function enviar() {
    clearTimeout(temporizador);
    if (!doc || !doc.pendiente) return;
    if (enviando) { await enviando; if (doc.pendiente) return enviar(); return; }
    if (!navigator.onLine) { alEstado('sin-conexion'); return; }
    alEstado('guardando');
    const datos = doc.datos, enviado = JSON.stringify(datos);
    enviando = (async () => {
      try {
        if (!doc.token) {
          const r = await planoCrear({ nombre: doc.nombre, datos });
          doc.token = r.token; doc.version = r.version;
          alEstado('token', r.token);
        } else {
          const r = await planoGuardar(doc.token, { nombre: doc.nombre, datos, version: doc.version });
          doc.version = r.version;
        }
        // Si hubo cambios mientras se enviaba, sigue pendiente.
        doc.pendiente = JSON.stringify(doc.datos) !== enviado;
        persistirLocal();
        alEstado(doc.pendiente ? 'pendiente' : 'guardado');
      } catch (e) {
        if (e instanceof ErrorApi && e.estado === 409) { alEstado('conflicto'); alConflicto?.(); }
        else if (e instanceof ErrorApi && e.estado === 0) alEstado('sin-conexion');
        else if (e instanceof ErrorApi && e.estado === 404) { doc.token = null; doc.version = 0; persistirLocal(); alEstado('pendiente'); }
        else alEstado('error', e.message);
      } finally {
        enviando = null;
      }
    })();
    await enviando;
    if (doc?.pendiente && navigator.onLine) temporizador = setTimeout(enviar, ESPERA_MS * 4);
  }

  window.addEventListener('online', () => enviar());
  // Al cerrar o pasar a segundo plano: copia local garantizada e intento de envío.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && doc?.pendiente) enviar(); });

  return {
    get doc() { return doc; },
    /** Abre un documento (nuevo o existente) sin marcarlo como cambiado. */
    abrir(nuevo) {
      doc = { pendiente: false, version: 0, token: null, ...nuevo };
      if (!doc.clave) doc.clave = doc.token || ('local-' + Math.random().toString(36).slice(2, 10));
      persistirLocal();
      alEstado(doc.pendiente ? 'pendiente' : (doc.token ? 'guardado' : 'pendiente'));
      if (doc.pendiente || !doc.token) { doc.pendiente = true; enviar(); }
    },
    /** Registra un cambio: copia local ya, servidor en unos segundos. */
    cambio(datos, nombre) {
      if (!doc) return;
      doc.datos = datos;
      if (nombre != null) doc.nombre = nombre;
      doc.pendiente = true;
      persistirLocal();
      alEstado('pendiente');
      clearTimeout(temporizador);
      temporizador = setTimeout(enviar, ESPERA_MS);
    },
    enviarAhora: enviar,
    /** Conflicto: descarta lo local y trae la versión del servidor. */
    async usarServidor() {
      const r = await planoObtener(doc.token);
      doc = { ...doc, datos: r.datos, nombre: r.nombre, version: r.version, pendiente: false };
      persistirLocal();
      alEstado('guardado');
      return doc;
    },
    /** Conflicto: guarda lo local como un plano nuevo. */
    comoCopia() {
      doc = { ...doc, clave: 'local-' + Math.random().toString(36).slice(2, 10), token: null, version: 0, nombre: doc.nombre + ' (copia)', pendiente: true };
      persistirLocal();
      enviar();
      return doc;
    },
  };
}

/** Recupera el plano abierto la última vez en este equipo, si hay. */
export function ultimoLocal() {
  const clave = leer(ACTUAL);
  return clave ? leer('ufg.plano.' + clave) : null;
}

export const localPorClave = (clave) => leer('ufg.plano.' + clave);

/**
 * Abre un plano por su token (enlace para retomar). Si en este equipo hay una
 * copia local con cambios sin enviar, se prefiere esa.
 */
export async function abrirPorToken(token) {
  const local = leer('ufg.plano.' + token);
  try {
    const r = await planoObtener(token);
    if (local?.pendiente && local.version === r.version) return local;
    return { clave: token, token, version: r.version, nombre: r.nombre, datos: r.datos, pendiente: false };
  } catch (e) {
    if (local) return local;
    throw e;
  }
}
