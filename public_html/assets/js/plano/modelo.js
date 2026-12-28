// Modelo del plano: creación, operaciones y avisos. Todo en centímetros.
// Es el mismo JSON que se guarda en el servidor y que usará la vista 3D.
import { esquinas, caja, areaFirmada, seSuperponen, rectDentro, dist, redondear } from './geom.js';

export const TAM_PENDIENTE = { ancho: 100, largo: 100 }; // tamaño provisorio si faltan medidas

export const nuevoId = (pref) => pref + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const clonar = (o) => JSON.parse(JSON.stringify(o));

/** Un piso rectangular vacío. */
export function planoRectangular(ancho, largo, alto = 300, nombre = 'Planta baja') {
  return {
    id: nuevoId('p'), nombre,
    salon: { puntos: [[0, 0], [ancho, 0], [ancho, largo], [0, largo]], espesor: 15, alto },
    aberturas: [], columnas: [], maquinas: [], elementos: [],
  };
}

/**
 * Documento completo (versión 2): { version: 2, unidad: 'cm', pisos: [piso, ...] }.
 * Cada piso: { id, nombre, salon, aberturas, columnas, maquinas, elementos }.
 */
export function documentoNuevo(ancho, largo, alto = 300) {
  return { version: 2, unidad: 'cm', pisos: [planoRectangular(ancho, largo, alto)] };
}

/** Convierte un plano viejo (versión 1, un solo salón) al formato con pisos. */
export function migrar(d) {
  if (!d) return d;
  if (!Array.isArray(d.pisos)) {
    const { salon, aberturas, columnas, maquinas, elementos } = d;
    d = { version: 2, unidad: 'cm', pisos: [{ id: 'p0', nombre: 'Planta baja', salon, aberturas, columnas, maquinas, elementos }] };
  }
  for (const p of d.pisos) for (const k of ['aberturas', 'columnas', 'maquinas', 'elementos']) p[k] = p[k] || [];
  return d;
}

/** Agrega un piso con la misma forma, columnas y escaleras que el piso `desde`. Devuelve su índice. */
export function agregarPiso(doc, desde) {
  const base = doc.pisos[desde];
  const p = {
    id: nuevoId('p'), nombre: 'Piso ' + doc.pisos.length,
    salon: clonar(base.salon), aberturas: [], maquinas: [],
    columnas: base.columnas.map((c) => ({ ...clonar(c), id: nuevoId('c') })),
    elementos: base.elementos.filter((e) => ELEMENTOS[e.tipo]?.grupo === 'escalera').map((e) => ({ ...clonar(e), id: nuevoId('e') })),
  };
  doc.pisos.splice(desde + 1, 0, p);
  return desde + 1;
}

export const SEPARACION_PISOS = 400; // cm entre un piso y el siguiente cuando se dibujan uno al lado del otro

/** Corrimiento en x de cada piso para dibujarlos de izquierda a derecha sin que se pisen. */
export function ubicacionPisos(pisos) {
  const T = [];
  let derecha = null;
  pisos.forEach((p, j) => {
    const b = cajaSalon(p);
    T[j] = j === 0 ? 0 : derecha + SEPARACION_PISOS - b.x;
    derecha = T[j] + b.x + b.w;
  });
  return T;
}

// --- Elementos fijos: escaleras, baños, vestuarios y seguridad --------------------
// bloquea: ocupa lugar en el piso (no se le puede poner una máquina encima).
// medidas: 'rect' ancho y largo editables; 'diametro' uno solo; null tamaño fijo (símbolo).
export const ELEMENTOS = {
  escalera_recta:    { nombre: 'Escalera recta', cual: 'la escalera', grupo: 'escalera', icono: 'bi-ladder', ancho: 100, largo: 300, medidas: 'rect', bloquea: true },
  escalera_caracol:  { nombre: 'Escalera caracol', cual: 'la escalera caracol', grupo: 'escalera', icono: 'bi-arrow-repeat', ancho: 160, largo: 160, medidas: 'diametro', bloquea: true },
  bano:              { nombre: 'Baño', cual: 'el baño', grupo: 'sala', icono: 'bi-badge-wc', ancho: 150, largo: 200, medidas: 'rect', bloquea: true },
  vestuario:         { nombre: 'Vestuario', cual: 'el vestuario', grupo: 'sala', icono: 'bi-person-standing', ancho: 300, largo: 400, medidas: 'rect', bloquea: true },
  matafuegos:        { nombre: 'Matafuegos', cual: 'el matafuegos', grupo: 'seguridad', icono: 'bi-fire', glifo: '\uf7f6', color: '#dc2626', ancho: 30, largo: 30 },
  boca_incendio:     { nombre: 'Boca de incendio', cual: 'la boca de incendio', grupo: 'seguridad', icono: 'bi-droplet-fill', glifo: '\uf30b', color: '#b91c1c', ancho: 70, largo: 30 },
  botiquin:          { nombre: 'Botiquín', cual: 'el botiquín', grupo: 'seguridad', icono: 'bi-bandaid-fill', glifo: '\uf680', color: '#15803d', ancho: 40, largo: 20 },
  dea:               { nombre: 'Desfibrilador (DEA)', cual: 'el desfibrilador', grupo: 'seguridad', icono: 'bi-heart-pulse-fill', glifo: '\uf76e', color: '#15803d', ancho: 45, largo: 25 },
  luz_emergencia:    { nombre: 'Luz de emergencia', cual: 'la luz de emergencia', grupo: 'seguridad', icono: 'bi-lightbulb-fill', glifo: '\uf468', color: '#ca8a04', ancho: 40, largo: 15 },
  salida_emergencia: { nombre: 'Salida de emergencia', cual: 'el cartel de salida', grupo: 'seguridad', icono: 'bi-person-walking', glifo: '\uf8fa', color: '#15803d', ancho: 40, largo: 15 },
};
export const huellaElemento = (e) => esquinas(e.x, e.y, e.ancho, e.largo, e.rot);

/** Busca en espiral, cerca de (x, y), un lugar libre para un rectángulo de ancho × largo. */
function lugarLibre(plano, catalogo, ancho, largo, x, y, paso) {
  const libre = (mx, my) => {
    const h = esquinas(mx, my, ancho, largo, 0);
    if (!rectDentro(h, plano.salon.puntos)) return false;
    return !plano.maquinas.some((o) => seSuperponen(h, huellaMaquina(o, medidas(o, catalogo))))
      && !plano.columnas.some((c) => seSuperponen(h, huellaColumna(c)))
      && !(plano.elementos || []).some((e) => seSuperponen(h, ELEMENTOS[e.tipo]?.grupo === 'seguridad'
        ? esquinas(e.x, e.y, Math.max(e.ancho, 90), Math.max(e.largo, 90), 0) : huellaElemento(e)));
  };
  const salto = Math.max(25, paso);
  for (let r = 0; r <= 1500; r += salto) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / salto);
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n;
      const cx = redondear(x + r * Math.cos(a), paso), cy = redondear(y + r * Math.sin(a), paso);
      if (libre(cx, cy)) return [cx, cy];
    }
  }
  return [redondear(x, paso), redondear(y, paso)];
}

export function agregarElemento(plano, tipo, catalogo, x, y, paso = 10) {
  const t = ELEMENTOS[tipo];
  // Los de seguridad se ven con un símbolo más grande que el objeto: se busca lugar para el símbolo.
  const reserva = t.grupo === 'seguridad' ? 90 : 0;
  const [ex, ey] = lugarLibre(plano, catalogo, Math.max(t.ancho, reserva), Math.max(t.largo, reserva), x, y, paso);
  const e = { id: nuevoId('e'), tipo, x: ex, y: ey, rot: 0, ancho: t.ancho, largo: t.largo };
  plano.elementos.push(e);
  return e.id;
}

/** Si es un rectángulo con esquina en (0,0), devuelve {ancho, largo}. */
export function rectangular(plano) {
  const p = plano.salon.puntos;
  if (p.length !== 4) return null;
  const [a, b, c, d] = p;
  if (a[0] === 0 && a[1] === 0 && b[1] === 0 && c[0] === b[0] && d[0] === 0 && d[1] === c[1] && b[0] > 0 && c[1] > 0) {
    return { ancho: b[0], largo: c[1] };
  }
  return null;
}

export function paredes(plano) {
  const p = plano.salon.puntos;
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    return { i, a, b, largo: dist(a, b) };
  });
}

/** Normal unitaria hacia afuera del salón para la pared i. */
export function normalAfuera(plano, i) {
  const p = plano.salon.puntos;
  const a = p[i], b = p[(i + 1) % p.length];
  const L = dist(a, b) || 1;
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  // Con y hacia abajo, área positiva = sentido horario: el exterior queda a la izquierda.
  const s = areaFirmada(p) > 0 ? 1 : -1;
  return [uy * s, -ux * s];
}

export function medidas(maq, catalogo) {
  const c = catalogo.get(maq.maquinaId);
  if (c && c.ancho_cm && c.largo_cm) return { ancho: c.ancho_cm, largo: c.largo_cm, espacio: c.espacio_uso_cm ?? 60, pendiente: false };
  return { ...TAM_PENDIENTE, espacio: c?.espacio_uso_cm ?? 60, pendiente: true };
}

export const huellaMaquina = (m, med) => esquinas(m.x, m.y, med.ancho, med.largo, m.rot);
export const zonaUso = (m, med) => esquinas(m.x, m.y, med.ancho + 2 * med.espacio, med.largo + 2 * med.espacio, m.rot);
export const huellaColumna = (c) => esquinas(c.x, c.y, c.ancho, c.largo, 0);

/** Zona libre delante de una puerta (cuadrado del ancho de la hoja, hacia adentro). */
export function zonaPuerta(plano, ab) {
  const pa = paredes(plano)[ab.pared];
  if (!pa) return null;
  const ux = (pa.b[0] - pa.a[0]) / pa.largo, uy = (pa.b[1] - pa.a[1]) / pa.largo;
  const [nx, ny] = normalAfuera(plano, ab.pared);
  const p0 = [pa.a[0] + ux * ab.desde, pa.a[1] + uy * ab.desde];
  const p1 = [p0[0] + ux * ab.ancho, p0[1] + uy * ab.ancho];
  return [p0, p1, [p1[0] - nx * ab.ancho, p1[1] - ny * ab.ancho], [p0[0] - nx * ab.ancho, p0[1] - ny * ab.ancho]];
}

// --- Operaciones (mutan el plano recibido; el llamador trabaja sobre un clon) ---

/** Agrega una máquina cerca de (x, y), buscando un lugar libre en espiral. Devuelve el id. */
export function agregarMaquina(plano, catItem, catalogo, x, y, paso = 10) {
  const m = { id: nuevoId('m'), maquinaId: catItem.id, x: 0, y: 0, rot: 0 };
  const med = medidas(m, catalogo);
  [m.x, m.y] = lugarLibre(plano, catalogo, med.ancho, med.largo, x, y, paso);
  plano.maquinas.push(m);
  return m.id;
}

export function duplicar(plano, tipo, id, desplazamiento = 50) {
  const lista = { maquina: plano.maquinas, columna: plano.columnas, elemento: plano.elementos }[tipo];
  const o = lista?.find((e) => e.id === id);
  if (!o) return null;
  const n = { ...clonar(o), id: nuevoId(tipo[0]), x: o.x + desplazamiento, y: o.y + desplazamiento };
  lista.push(n);
  return n.id;
}

export function borrar(plano, tipo, id) {
  const clave = { maquina: 'maquinas', columna: 'columnas', abertura: 'aberturas', elemento: 'elementos' }[tipo];
  plano[clave] = plano[clave].filter((e) => e.id !== id);
}

export function agregarColumna(plano, x, y) {
  const c = { id: nuevoId('c'), x: Math.round(x), y: Math.round(y), ancho: 30, largo: 30 };
  plano.columnas.push(c);
  return c.id;
}

/**
 * Agrega una puerta, ventana o espejo en la pared más larga (o la indicada), centrada.
 * El espejo va pegado a la cara interior de la pared (no la corta) y se mide en metros lineales.
 */
export function agregarAbertura(plano, tipo, pared = null) {
  const ps = paredes(plano);
  const pa = pared != null ? ps[pared] : ps.reduce((a, b) => (b.largo > a.largo ? b : a));
  const ancho = Math.min({ puerta: 90, ventana: 120, espejo: 200 }[tipo], Math.max(30, pa.largo - 10));
  // Si ya hay aberturas en esa pared, busca un hueco.
  const ocupadas = plano.aberturas.filter((x) => x.pared === pa.i).map((x) => [x.desde, x.desde + x.ancho]);
  let desde = Math.max(0, Math.round((pa.largo - ancho) / 2));
  const choca = (d) => ocupadas.some(([s, e]) => d < e && d + ancho > s);
  for (let off = 0; choca(desde) && off < pa.largo; off += 10) {
    const izq = desde - off, der = desde + off;
    if (der + ancho <= pa.largo && !choca(der)) { desde = der; break; }
    if (izq >= 0 && !choca(izq)) { desde = izq; break; }
  }
  const a = { id: nuevoId('a'), tipo, pared: pa.i, desde, ancho, abre: 1 };
  plano.aberturas.push(a);
  return a.id;
}

/** Acomoda las aberturas que quedaron fuera del largo de su pared. */
export function ajustarAberturas(plano) {
  const ps = paredes(plano);
  plano.aberturas = plano.aberturas.filter((a) => ps[a.pared] && ps[a.pared].largo >= 30);
  for (const a of plano.aberturas) {
    const L = ps[a.pared].largo;
    a.ancho = Math.min(a.ancho, Math.floor(L));
    a.desde = Math.max(0, Math.min(a.desde, L - a.ancho));
  }
}

export function redimensionarRect(plano, ancho, largo) {
  plano.salon.puntos = [[0, 0], [ancho, 0], [ancho, largo], [0, largo]];
  ajustarAberturas(plano);
}

/** Parte la pared i en el punto p (agrega una esquina). */
export function insertarEsquina(plano, i, p) {
  const ps = paredes(plano);
  const largoA = dist(ps[i].a, p);
  plano.salon.puntos.splice(i + 1, 0, p);
  for (const a of plano.aberturas) {
    if (a.pared > i) a.pared++;
    else if (a.pared === i && a.desde >= largoA) { a.pared = i + 1; a.desde -= largoA; }
  }
  ajustarAberturas(plano);
}

/** Quita la esquina k (une las dos paredes que llegan a ella). */
export function borrarEsquina(plano, k) {
  const n = plano.salon.puntos.length;
  if (n <= 3) return false;
  const ps = paredes(plano);
  const prev = (k - 1 + n) % n;
  const largoPrev = ps[prev].largo;
  plano.salon.puntos.splice(k, 1);
  for (const a of plano.aberturas) {
    if (a.pared === k) { a.pared = prev; a.desde += largoPrev; }
    if (a.pared > k) a.pared--;
  }
  ajustarAberturas(plano);
  return true;
}

// --- Avisos ---------------------------------------------------------------

/**
 * Devuelve { lista: [{nivel, texto, sel}], estado: Map(id → 'error'|'aviso') }.
 * error = superposición o fuera del salón; aviso = espacio de uso o puerta bloqueada.
 */
export function calcularAvisos(plano, catalogo) {
  const lista = [];
  const estado = new Map();
  const marcar = (id, nivel) => { if (estado.get(id) !== 'error') estado.set(id, nivel); };
  const poly = plano.salon.puntos;
  const nombre = (m) => catalogo.get(m.maquinaId)?.nombre ?? `Máquina ${m.maquinaId}`;

  const ms = plano.maquinas.map((m) => {
    const med = medidas(m, catalogo);
    return { m, med, h: huellaMaquina(m, med), u: zonaUso(m, med) };
  });
  const cols = plano.columnas.map((c) => ({ c, h: huellaColumna(c) }));
  const els = (plano.elementos || []).map((e) => ({ e, t: ELEMENTOS[e.tipo] ?? { nombre: 'Elemento', cual: 'un elemento' }, h: huellaElemento(e) }));
  const bloques = els.filter((x) => x.t.bloquea);
  const Mayus = (t) => t[0].toUpperCase() + t.slice(1);
  const puertas = plano.aberturas.filter((a) => a.tipo === 'puerta').map((a) => ({ a, z: zonaPuerta(plano, a) })).filter((x) => x.z);

  for (const { c, h } of cols) {
    if (!rectDentro(h, poly)) { marcar(c.id, 'error'); lista.push({ nivel: 'error', texto: 'Hay una columna fuera del salón.', sel: { tipo: 'columna', id: c.id } }); }
  }

  for (let i = 0; i < els.length; i++) {
    const { e, t, h } = els[i], sel = { tipo: 'elemento', id: e.id };
    if (!rectDentro(h, poly)) { marcar(e.id, 'error'); lista.push({ nivel: 'error', texto: `${Mayus(t.cual)} queda fuera del salón.`, sel }); }
    if (!t.bloquea) continue;
    for (let j = i + 1; j < els.length; j++) {
      if (els[j].t.bloquea && seSuperponen(h, els[j].h)) {
        marcar(e.id, 'error'); marcar(els[j].e.id, 'error');
        lista.push({ nivel: 'error', texto: `${Mayus(t.cual)} se superpone con ${els[j].t.cual}.`, sel });
      }
    }
    if (cols.some((c) => seSuperponen(h, c.h))) { marcar(e.id, 'error'); lista.push({ nivel: 'error', texto: `${Mayus(t.cual)} choca con una columna.`, sel }); }
    if (puertas.some(({ z }) => seSuperponen(h, z))) { marcar(e.id, 'aviso'); lista.push({ nivel: 'aviso', texto: `${Mayus(t.cual)} bloquea una puerta.`, sel }); }
  }

  for (let i = 0; i < ms.length; i++) {
    const A = ms[i];
    const sel = { tipo: 'maquina', id: A.m.id };
    if (A.med.pendiente) lista.push({ nivel: 'info', texto: `${nombre(A.m)}: medidas pendientes, se muestra con un tamaño aproximado.`, sel });
    if (!rectDentro(A.h, poly)) {
      marcar(A.m.id, 'error');
      lista.push({ nivel: 'error', texto: `${nombre(A.m)} queda fuera del salón.`, sel });
    }
    for (let j = i + 1; j < ms.length; j++) {
      const B = ms[j];
      if (seSuperponen(A.h, B.h)) {
        marcar(A.m.id, 'error'); marcar(B.m.id, 'error');
        lista.push({ nivel: 'error', texto: `${nombre(A.m)} se superpone con ${nombre(B.m)}.`, sel });
      }
    }
    for (const { c, h } of cols) {
      if (seSuperponen(A.h, h)) { marcar(A.m.id, 'error'); lista.push({ nivel: 'error', texto: `${nombre(A.m)} choca con una columna.`, sel }); }
    }
    for (const { e, t, h } of els) {
      if (!seSuperponen(A.h, h)) continue;
      if (t.bloquea) {
        marcar(A.m.id, 'error'); marcar(e.id, 'error');
        lista.push({ nivel: 'error', texto: `${nombre(A.m)} se superpone con ${t.cual}.`, sel });
      } else {
        marcar(A.m.id, 'aviso'); marcar(e.id, 'aviso');
        lista.push({ nivel: 'aviso', texto: `${nombre(A.m)} tapa ${t.cual}: tiene que quedar a mano.`, sel });
      }
    }
    // Espacio de uso: no debe pisar otras máquinas, columnas ni salir del salón.
    if (A.med.espacio > 0) {
      const choca = ms.some((B, j) => j !== i && seSuperponen(A.u, B.h)) || cols.some(({ h }) => seSuperponen(A.u, h))
        || bloques.some(({ h }) => seSuperponen(A.u, h));
      const sale = !rectDentro(A.u, poly);
      if ((choca || sale) && estado.get(A.m.id) !== 'error') {
        marcar(A.m.id, 'aviso');
        lista.push({ nivel: 'aviso', texto: `${nombre(A.m)} no tiene el espacio de uso recomendado (${A.med.espacio} cm alrededor).`, sel });
      }
    }
    for (const { a, z } of puertas) {
      if (seSuperponen(A.h, z)) {
        marcar(A.m.id, 'aviso');
        lista.push({ nivel: 'aviso', texto: `${nombre(A.m)} bloquea una puerta.`, sel });
      }
    }
  }
  if (ms.length && !els.some((x) => x.e.tipo === 'matafuegos')) {
    lista.push({ nivel: 'info', texto: 'Recomendado: agregá al menos un matafuegos (Agregar → Seguridad).', sel: null });
  }
  const orden = { error: 0, aviso: 1, info: 2 };
  lista.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
  return { lista, estado };
}

/** Caja que encierra el salón, para encuadrar la vista. */
export const cajaSalon = (plano) => caja(plano.salon.puntos);

/**
 * Convierte un salón rectangular en L recortando la esquina inferior derecha
 * (la mitad del ancho por la mitad del largo). Después se ajusta arrastrando paredes.
 * Paredes antes: 0 arriba, 1 derecha, 2 abajo, 3 izquierda.
 * Paredes después: 0 arriba, 1 derecha (corta), 2 y 3 el recorte, 4 abajo (corta), 5 izquierda.
 */
export function formaL(plano) {
  const r = rectangular(plano);
  if (!r) return false;
  const w = r.ancho, l = r.largo;
  const cx = Math.round(w / 2 / 10) * 10, cy = Math.round(l / 2 / 10) * 10;
  plano.salon.puntos = [[0, 0], [w, 0], [w, cy], [cx, cy], [cx, l], [0, l]];
  for (const a of plano.aberturas) {
    if (a.pared === 2) { a.pared = 4; a.desde -= (w - cx); }   // la pared de abajo ahora empieza en cx
    else if (a.pared === 3) a.pared = 5;
  }
  // Las aberturas que quedaron en la parte recortada se eliminan.
  plano.aberturas = plano.aberturas.filter((a) => a.desde >= 0);
  ajustarAberturas(plano);
  return true;
}
