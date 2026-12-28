// Panel inferior con las acciones del elemento seleccionado: mover de a pasos,
// rotar, duplicar, borrar y cargar medidas escribiendo el número.
import { medidas, huellaMaquina, huellaElemento, cajaSalon, paredes, duplicar, borrar, ajustarAberturas, ELEMENTOS } from './modelo.js';
import { caja } from './geom.js';
import { esc } from '../formato.js';

const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const r1 = (n) => Math.round(n * 10) / 10;
const fmt = (n) => String(r1(n)).replace('.', ',');

export function crearPanelProps(el, { plano, catalogo, aplicar, seleccionar, avisar }) {
  let pasoMov = 10;
  let sel = null;

  function render(s) {
    sel = s;
    const p = plano();
    const obj = !s ? null
      : s.tipo === 'maquina' ? p.maquinas.find((m) => m.id === s.id)
      : s.tipo === 'columna' ? p.columnas.find((c) => c.id === s.id)
      : s.tipo === 'abertura' ? p.aberturas.find((a) => a.id === s.id)
      : s.tipo === 'elemento' ? p.elementos.find((e) => e.id === s.id) : null;
    if (!obj) { el.hidden = true; document.body.classList.remove('con-props'); el.innerHTML = ''; return; }
    el.hidden = false;
    document.body.classList.add('con-props');
    if (s.tipo === 'maquina') htmlMaquina(p, obj);
    else if (s.tipo === 'columna') htmlColumna(p, obj);
    else if (s.tipo === 'elemento') htmlElemento(p, obj);
    else htmlAbertura(p, obj);
  }

  const titulo = (icono, texto) => `<div class="props-titulo"><i class="bi ${icono}"></i><b>${esc(texto)}</b>
    <button type="button" class="btn-close btn-tactil-cerrar" data-acc="cerrar" aria-label="Quitar selección"></button></div>`;
  const flechas = (soloHorizontal = false) => soloHorizontal
    ? `<button class="btn btn-light" data-acc="mov" data-dx="-1" data-dy="0" aria-label="Mover hacia el inicio de la pared"><i class="bi bi-arrow-left"></i></button>
       <button class="btn btn-light" data-acc="mov" data-dx="1" data-dy="0" aria-label="Mover hacia el final de la pared"><i class="bi bi-arrow-right"></i></button>`
    : `<button class="btn btn-light" data-acc="mov" data-dx="-1" data-dy="0" aria-label="Mover a la izquierda"><i class="bi bi-arrow-left"></i></button>
       <button class="btn btn-light" data-acc="mov" data-dx="0" data-dy="-1" aria-label="Mover hacia arriba"><i class="bi bi-arrow-up"></i></button>
       <button class="btn btn-light" data-acc="mov" data-dx="0" data-dy="1" aria-label="Mover hacia abajo"><i class="bi bi-arrow-down"></i></button>
       <button class="btn btn-light" data-acc="mov" data-dx="1" data-dy="0" aria-label="Mover a la derecha"><i class="bi bi-arrow-right"></i></button>`;
  const pasos = () => [1, 10, 50].map((v) =>
    `<button class="btn btn-paso ${v === pasoMov ? 'btn-dark' : 'btn-outline-secondary'}" data-acc="paso" data-v="${v}" aria-pressed="${v === pasoMov}">${v} cm</button>`).join('');
  const campo = (id, etiqueta, valor) => `<div><label for="${id}">${etiqueta}</label>
    <input id="${id}" data-campo="${id}" class="form-control" inputmode="decimal" value="${fmt(valor)}" autocomplete="off"></div>`;

  /** Posición como distancia al borde izquierdo y superior del salón (más intuitivo que el centro). */
  function posicion(p, huella) {
    const b = cajaSalon(p), h = caja(huella);
    return { izq: h.x - b.x, arr: h.y - b.y, w: h.w, h: h.h, bx: b.x, by: b.y };
  }

  function htmlMaquina(p, m) {
    const med = medidas(m, catalogo());
    const nombre = catalogo().get(m.maquinaId)?.nombre ?? 'Máquina';
    const pos = posicion(p, huellaMaquina(m, med));
    el.innerHTML = titulo('bi-box', nombre) + `
      <div class="props-fila">${flechas()}
        <button class="btn btn-light" data-acc="rot" data-v="-15" aria-label="Rotar 15 grados a la izquierda"><i class="bi bi-arrow-counterclockwise"></i><small>15°</small></button>
        <button class="btn btn-light" data-acc="rot" data-v="15" aria-label="Rotar 15 grados a la derecha"><i class="bi bi-arrow-clockwise"></i><small>15°</small></button>
      </div>
      <div class="props-fila">${pasos()}
        <button class="btn btn-light" data-acc="rot" data-v="90" aria-label="Rotar 90 grados"><small>90°</small></button>
        <button class="btn btn-light" data-acc="dup" aria-label="Duplicar"><i class="bi bi-copy"></i></button>
        <button class="btn btn-light text-danger" data-acc="borrar" aria-label="Borrar"><i class="bi bi-trash"></i></button>
      </div>
      <div class="props-campos">
        ${campo('izq', 'Desde la izquierda (cm)', pos.izq)}${campo('arr', 'Desde arriba (cm)', pos.arr)}${campo('rot', 'Giro (°)', m.rot)}
      </div>
      ${med.pendiente ? '<div class="small text-warning-emphasis mt-2"><i class="bi bi-rulers"></i> Medidas pendientes: tamaño aproximado de 1 × 1 m.</div>'
        : `<div class="small text-secondary mt-2">${med.ancho} × ${med.largo} cm · espacio de uso ${med.espacio} cm</div>`}`;
  }

  function htmlColumna(p, c) {
    const pos = posicion(p, [[c.x - c.ancho / 2, c.y - c.largo / 2], [c.x + c.ancho / 2, c.y + c.largo / 2]]);
    el.innerHTML = titulo('bi-square-fill', 'Columna') + `
      <div class="props-fila">${flechas()}</div>
      <div class="props-fila">${pasos()}
        <button class="btn btn-light" data-acc="dup" aria-label="Duplicar"><i class="bi bi-copy"></i></button>
        <button class="btn btn-light text-danger" data-acc="borrar" aria-label="Borrar"><i class="bi bi-trash"></i></button>
      </div>
      <div class="props-campos" style="grid-template-columns:repeat(2,1fr)">
        ${campo('izq', 'Desde la izquierda (cm)', pos.izq)}${campo('arr', 'Desde arriba (cm)', pos.arr)}
        ${campo('cancho', 'Ancho (cm)', c.ancho)}${campo('clargo', 'Largo (cm)', c.largo)}
      </div>`;
  }

  function htmlElemento(p, e) {
    const t = ELEMENTOS[e.tipo];
    const pos = posicion(p, huellaElemento(e));
    const tam = t.medidas === 'rect' ? campo('eancho', 'Ancho (cm)', e.ancho) + campo('elargo', 'Largo (cm)', e.largo)
      : t.medidas === 'diametro' ? campo('ediam', 'Diámetro (cm)', e.ancho) : '';
    el.innerHTML = titulo(t.icono, t.nombre) + `
      <div class="props-fila">${flechas()}
        <button class="btn btn-light" data-acc="rot" data-v="-15" aria-label="Rotar 15 grados a la izquierda"><i class="bi bi-arrow-counterclockwise"></i><small>15°</small></button>
        <button class="btn btn-light" data-acc="rot" data-v="15" aria-label="Rotar 15 grados a la derecha"><i class="bi bi-arrow-clockwise"></i><small>15°</small></button>
      </div>
      <div class="props-fila">${pasos()}
        <button class="btn btn-light" data-acc="rot" data-v="90" aria-label="Rotar 90 grados"><small>90°</small></button>
        <button class="btn btn-light" data-acc="dup" aria-label="Duplicar"><i class="bi bi-copy"></i></button>
        <button class="btn btn-light text-danger" data-acc="borrar" aria-label="Borrar"><i class="bi bi-trash"></i></button>
      </div>
      <div class="props-campos">
        ${campo('izq', 'Desde la izquierda (cm)', pos.izq)}${campo('arr', 'Desde arriba (cm)', pos.arr)}${campo('rot', 'Giro (°)', e.rot)}${tam}
      </div>
      ${t.grupo === 'escalera' ? '<div class="small text-secondary mt-2">Al agregar un piso, las escaleras se copian en el mismo lugar.</div>' : ''}
      ${t.grupo === 'sala' ? '<div class="small text-secondary mt-2">La puerta queda del lado de arriba; girala con los botones de giro.</div>' : ''}`;
  }

  function htmlAbertura(p, a) {
    const pa = paredes(p)[a.pared];
    const esPuerta = a.tipo === 'puerta', esEspejo = a.tipo === 'espejo';
    const nombre = esPuerta ? 'Puerta' : esEspejo ? 'Espejo' : 'Ventana';
    el.innerHTML = titulo(esPuerta ? 'bi-door-open' : esEspejo ? 'bi-square-half' : 'bi-window', nombre) + `
      <div class="props-fila">${flechas(true)}
        <button class="btn btn-light" data-acc="pared" data-v="-1" aria-label="Pasar a la pared anterior"><i class="bi bi-skip-backward"></i><small> Pared</small></button>
        <button class="btn btn-light" data-acc="pared" data-v="1" aria-label="Pasar a la pared siguiente"><small>Pared </small><i class="bi bi-skip-forward"></i></button>
      </div>
      <div class="props-fila">${pasos()}
        ${esPuerta ? '<button class="btn btn-light" data-acc="invertir" aria-label="Invertir el lado de apertura"><i class="bi bi-symmetry-vertical"></i></button>' : ''}
        <button class="btn btn-light text-danger" data-acc="borrar" aria-label="Borrar"><i class="bi bi-trash"></i></button>
      </div>
      <div class="props-campos" style="grid-template-columns:repeat(2,1fr)">
        ${campo('aancho', esEspejo ? 'Largo (cm)' : 'Ancho (cm)', a.ancho)}${campo('adesde', 'Desde la esquina (cm)', a.desde)}
      </div>
      <div class="small text-secondary mt-2">${esEspejo ? `<b>${fmt(a.ancho / 100)} m</b> de espejo · ` : ''}Pared de ${fmt(pa.largo / 100)} m</div>`;
  }

  // --- Acciones -------------------------------------------------------------
  const objDe = (p) => ({ maquina: p.maquinas, columna: p.columnas, abertura: p.aberturas, elemento: p.elementos }[sel.tipo]).find((o) => o.id === sel.id);

  el.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-acc]');
    if (!b || !sel) return;
    const acc = b.dataset.acc, v = Number(b.dataset.v);
    if (acc === 'cerrar') return seleccionar(null);
    if (acc === 'paso') { pasoMov = v; return render(sel); }
    if (acc === 'borrar') { const t = sel.tipo, id = sel.id; seleccionar(null); return aplicar((p) => borrar(p, t, id)); }
    if (acc === 'dup') {
      let nuevo = null;
      aplicar((p) => { nuevo = duplicar(p, sel.tipo, sel.id); });
      if (nuevo) seleccionar({ tipo: sel.tipo, id: nuevo });
      return;
    }
    aplicar((p) => {
      const o = objDe(p);
      if (!o) return;
      if (acc === 'mov') {
        if (sel.tipo === 'abertura') {
          const L = paredes(p)[o.pared].largo;
          o.desde = Math.max(0, Math.min(L - o.ancho, o.desde + Number(b.dataset.dx) * pasoMov));
        } else { o.x += Number(b.dataset.dx) * pasoMov; o.y += Number(b.dataset.dy) * pasoMov; }
      }
      if (acc === 'rot') o.rot = (((o.rot + v) % 360) + 360) % 360;
      if (acc === 'invertir') o.abre = o.abre < 0 ? 1 : -1;
      if (acc === 'pared') { const n = p.salon.puntos.length; o.pared = (o.pared + v + n) % n; ajustarAberturas(p); }
    });
  });

  el.addEventListener('change', (ev) => {
    const inp = ev.target.closest('[data-campo]');
    if (!inp || !sel) return;
    const v = num(inp.value), c = inp.dataset.campo;
    if (v === null) { avisar('Escribí un número.'); return render(sel); }
    aplicar((p) => {
      const o = objDe(p);
      if (!o) return;
      if (c === 'izq' || c === 'arr') {
        const huella = sel.tipo === 'maquina' ? huellaMaquina(o, medidas(o, catalogo()))
          : sel.tipo === 'elemento' ? huellaElemento(o)
          : [[o.x - o.ancho / 2, o.y - o.largo / 2], [o.x + o.ancho / 2, o.y + o.largo / 2]];
        const pos = posicion(p, huella);
        if (c === 'izq') o.x = r1(pos.bx + v + pos.w / 2);
        else o.y = r1(pos.by + v + pos.h / 2);
      }
      if (c === 'rot') o.rot = r1(((v % 360) + 360) % 360);
      if (c === 'cancho') o.ancho = Math.max(5, Math.min(500, r1(v)));
      if (c === 'clargo') o.largo = Math.max(5, Math.min(500, r1(v)));
      if (c === 'eancho') o.ancho = Math.max(20, Math.min(2000, r1(v)));
      if (c === 'elargo') o.largo = Math.max(20, Math.min(2000, r1(v)));
      if (c === 'ediam') o.ancho = o.largo = Math.max(80, Math.min(600, r1(v)));
      if (c === 'aancho') { o.ancho = Math.max(30, r1(v)); ajustarAberturas(p); }
      if (c === 'adesde') { o.desde = Math.max(0, r1(v)); ajustarAberturas(p); }
    });
  });

  return { render };
}
