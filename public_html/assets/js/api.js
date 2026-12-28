// Cliente de la API del diseñador. Rutas relativas: funciona en subcarpetas.
const BASE = new URL('api/', document.baseURI);
let csrf = null;

export class ErrorApi extends Error {
  constructor(mensaje, estado) { super(mensaje); this.estado = estado; }
}

async function pedir(ruta, { metodo = 'GET', datos, cabeceras = {}, reintento = true } = {}) {
  const opciones = { method: metodo, headers: { Accept: 'application/json', ...cabeceras }, credentials: 'same-origin' };
  if (metodo !== 'GET') {
    if (!csrf) await sesion();
    opciones.headers['X-CSRF-Token'] = csrf;
    if (datos !== undefined) {
      opciones.headers['Content-Type'] = 'application/json';
      opciones.body = JSON.stringify(datos);
    }
  }
  let r;
  try {
    r = await fetch(new URL(ruta, BASE), opciones);
  } catch {
    throw new ErrorApi('Sin conexión. Revisá la señal e intentá de nuevo.', 0);
  }
  if (r.status === 304) return { noModificado: true };
  const json = await r.json().catch(() => ({}));
  // Sesión vencida (token CSRF viejo): se renueva y se reintenta una vez.
  if (r.status === 403 && metodo !== 'GET' && reintento) {
    await sesion();
    return pedir(ruta, { metodo, datos, cabeceras, reintento: false });
  }
  if (!r.ok) throw new ErrorApi(json.error || `Error ${r.status}`, r.status);
  return json;
}

export async function sesion() {
  const s = await pedir('sesion');
  csrf = s.csrf;
  return s;
}

/** Catálogo con caché local: si no hay señal, usa la última copia. */
export async function catalogo() {
  const CLAVE = 'ufg.catalogo.v1';
  let guardado = null;
  try { guardado = JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch { /* copia dañada */ }
  try {
    const cab = guardado?.version ? { 'If-None-Match': `"${guardado.version}"` } : {};
    const r = await pedir('catalogo', { cabeceras: cab });
    if (r.noModificado && guardado) return { ...guardado, desdeCache: false };
    try { localStorage.setItem(CLAVE, JSON.stringify(r)); } catch { /* sin espacio */ }
    return r;
  } catch (e) {
    if (guardado) return { ...guardado, desdeCache: true };
    throw e;
  }
}

export const planoCrear = (datos) => pedir('planos', { metodo: 'POST', datos });
export const planoObtener = (token) => pedir('planos/' + encodeURIComponent(token));
export const planoGuardar = (token, datos) => pedir('planos/' + encodeURIComponent(token), { metodo: 'PUT', datos });
export const cotizar = (token, factura) => pedir('cotizar', { metodo: 'POST', datos: { token, factura } });
export const pedidoCrear = (datos) => pedir('pedidos', { metodo: 'POST', datos });
