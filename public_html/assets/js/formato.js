// Formatos en español de Argentina.
const pesos0 = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const pesos2 = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 });

export const pesos = (n) => (Number.isInteger(n) ? pesos0 : pesos2).format(n);

/** "120 × 80 × 150 cm", o null si faltan medidas. */
export function medidasTexto(m) {
  if (!m.ancho_cm || !m.largo_cm) return null;
  return [m.ancho_cm, m.largo_cm, m.alto_cm].filter(Boolean).join(' × ') + ' cm';
}

/** Escapa texto para insertarlo en HTML. */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Compara sin acentos ni mayúsculas. */
export const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
