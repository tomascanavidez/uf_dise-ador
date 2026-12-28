// Editor 2D sobre Konva. Coordenadas del mundo en cm; la vista (zoom y desplazamiento)
// se aplica al Stage. Gestos: un dedo arrastra la máquina (o el plano si se toca el piso),
// dos dedos hacen zoom y desplazamiento. En computadora, rueda del mouse = zoom.
import { paredes, normalAfuera, medidas, cajaSalon, insertarEsquina, borrarEsquina, ajustarAberturas, ELEMENTOS, ubicacionPisos } from './modelo.js';
import { proyectar, redondear } from './geom.js';

const COLOR = {
  normal: { fill: '#dbeafe', stroke: '#1d4ed8' },
  aviso:  { fill: '#fef3c7', stroke: '#d97706' },
  error:  { fill: '#fee2e2', stroke: '#dc2626' },
};
const SEL = '#2563eb';
const ESCALA_MIN = 0.03, ESCALA_MAX = 5;
const metros = (cm) => ((cm / 100) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' m';

export function crearEditor(contenedor, opts) {
  // opts: plano(), catalogo(), aplicar(fn, etiqueta), alSeleccionar(sel), estadoTemporal(planoTemp) → Map, alVista()
  Konva.pixelRatio = Math.min(window.devicePixelRatio || 1, 2); // limita el costo en pantallas de alta densidad
  Konva.dragDistance = 5;          // un toque no inicia un arrastre
  Konva.hitOnDragEnabled = true;   // necesario para detectar el segundo dedo durante un arrastre

  const stage = new Konva.Stage({ container: contenedor, width: contenedor.clientWidth, height: contenedor.clientHeight, draggable: true });
  const capaGrilla = new Konva.Layer({ listening: false });
  const capaPlano = new Konva.Layer();
  const capaUI = new Konva.Layer();
  stage.add(capaGrilla, capaPlano, capaUI);

  let sel = null, modoParedes = false, paso = 10, estado = new Map(), capturando = false;
  const nodosMaq = new Map(), nodosEl = new Map();
  let arrastre = null;           // { nodo, original, cancelado }
  let lineasMuro = [];           // para redibujar en vivo al mover una esquina
  const esc = () => stage.scaleX();

  // --- Cuadrícula con medidas (se dibuja solo lo visible) ---------------------
  capaGrilla.add(new Konva.Shape({
    sceneFunc(ctx) {
      const s = esc(), W = stage.width(), H = stage.height();
      const x0 = -stage.x() / s, y0 = -stage.y() / s, x1 = x0 + W / s, y1 = y0 + H / s;
      const c = ctx._context;
      const lineas = (step, color, ancho) => {
        c.beginPath(); c.strokeStyle = color; c.lineWidth = ancho / s;
        for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) { c.moveTo(x, y0); c.lineTo(x, y1); }
        for (let y = Math.floor(y0 / step) * step; y <= y1; y += step) { c.moveTo(x0, y); c.lineTo(x1, y); }
        c.stroke();
      };
      const menores = [10, 25, 50, 100, 250, 500, 1000];
      const menor = menores.find((v) => v * s >= 10) ?? 1000;
      const mayor = [100, 500, 1000, 5000].find((v) => v * s >= 60 && v > menor) ?? 5000;
      lineas(menor, '#e2e6ec', 1);
      lineas(mayor, '#c3cad5', 1);
      c.fillStyle = '#6b7280';
      c.font = `${11 / s}px system-ui, sans-serif`;
      for (let x = Math.ceil(x0 / mayor) * mayor; x <= x1; x += mayor) c.fillText(metros(x).replace(',00', ''), x + 3 / s, y0 + 13 / s);
      for (let y = Math.ceil(y0 / mayor) * mayor; y <= y1; y += mayor) if (y !== 0) c.fillText(metros(y).replace(',00', ''), x0 + 3 / s, y - 3 / s);
    },
  }));

  // --- Elementos de tamaño fijo en pantalla (cotas, manijas) -------------------
  /** sep: separación en cm (espesor de pared); px: separación extra en píxeles de pantalla. */
  function fijo(nodo, wx, wy, nx = 0, ny = 0, sep = 0, px = 16) {
    nodo.setAttrs({ name: (nodo.name() + ' fija').trim(), ancla: { wx, wy, nx, ny, sep, px } });
    posFija(nodo);
    return nodo;
  }
  function posFija(n) {
    const a = n.getAttr('ancla'), s = esc();
    n.scale({ x: 1 / s, y: 1 / s });
    n.position({ x: a.wx + a.nx * (a.sep + a.px / s), y: a.wy + a.ny * (a.sep + a.px / s) });
  }
  /** Si dos cotas se pisan (p. ej. en la esquina de adentro de una L), aleja una de su pared. */
  function separarCotas() {
    const ls = capaUI.find('.cota');
    ls.forEach((l) => { l.getAttr('ancla').px = l.getAttr('ancla').px0; posFija(l); });
    const pisa = (a, b) => a.x < b.x + b.width + 2 && b.x < a.x + a.width + 2 && a.y < b.y + b.height + 2 && b.y < a.y + a.height + 2;
    for (let vuelta = 0; vuelta < 10; vuelta++) {
      let movio = false;
      for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
        if (!pisa(ls[i].getClientRect(), ls[j].getClientRect())) continue;
        ls[j].getAttr('ancla').px += 8; posFija(ls[j]); movio = true;
      }
      if (!movio) break;
    }
  }
  function vistaCambio() {
    if (modoParedes) dibujarManijas();
    capaUI.find('.fija').forEach(posFija);
    separarCotas();
    const s = esc();
    capaPlano.find('.etiqueta').forEach((t) => t.visible(t.fontSize() * s >= 6));
    capaPlano.find('.simbolo').forEach((n) => n.scale({ x: 1 / s, y: 1 / s }));
    capaGrilla.batchDraw(); capaUI.batchDraw(); capaPlano.batchDraw();
    opts.alVista?.();
  }

  // --- Render completo desde el JSON ---------------------------------------------
  function render(nuevoEstado) {
    if (nuevoEstado) estado = nuevoEstado;
    if (arrastre) return; // no destruir nodos en medio de un arrastre
    const plano = opts.plano(), cat = opts.catalogo();
    capaPlano.destroyChildren(); capaUI.destroyChildren(); nodosMaq.clear(); nodosEl.clear(); capaManijas = null;
    if (!modoParedes) stage.container().style.cursor = '';
    const pts = plano.salon.puntos.flat(), esp = plano.salon.espesor;

    // Los otros pisos, atenuados a los costados (el activo siempre queda en su lugar).
    const pisos = opts.pisos?.();
    if (pisos && pisos.lista.length > 1 && !capturando) {
      const T = ubicacionPisos(pisos.lista), ta = T[pisos.actual];
      pisos.lista.forEach((p, j) => {
        if (j !== pisos.actual) capaPlano.add(pisoFantasma(p, T[j] - ta, j, cat));
        capaUI.add(tituloPiso(p, T[j] - ta, j, j === pisos.actual));
      });
    }

    // Muro: trazo de doble espesor centrado en el borde interior; el piso blanco tapa la mitad de adentro.
    const muro = new Konva.Line({ points: pts, closed: true, stroke: '#374151', strokeWidth: esp * 2, lineJoin: 'miter', name: 'fondo' });
    const piso = new Konva.Line({ points: pts, closed: true, fill: '#ffffff', name: 'fondo' });
    lineasMuro = [muro, piso];
    capaPlano.add(muro, piso);

    for (const a of plano.aberturas) capaPlano.add(nodoAbertura(plano, a));
    for (const c of plano.columnas) capaPlano.add(nodoColumna(c));
    for (const e of plano.elementos || []) capaPlano.add(nodoElemento(e));
    for (const m of plano.maquinas) capaPlano.add(nodoMaquina(m, cat));
    // Lo seleccionado arriba de todo.
    if (sel) capaPlano.findOne('#' + sel.id)?.moveToTop();

    // En modo paredes las cotas las dibuja dibujarManijas (se actualizan en vivo).
    if (!modoParedes) for (const p of paredes(plano)) capaUI.add(cota(plano, p));
    vistaCambio();
  }

  function cota(plano, p) {
    const [nx, ny] = normalAfuera(plano, p.i);
    const lbl = new Konva.Label({ listening: false, name: 'cota' });
    lbl.add(new Konva.Tag({ fill: 'rgba(255,255,255,.9)', cornerRadius: 3 }));
    lbl.add(new Konva.Text({ text: metros(p.largo), fontSize: 12, padding: 3, fill: '#111827', fontFamily: 'system-ui, sans-serif' }));
    lbl.offset({ x: lbl.width() / 2, y: lbl.height() / 2 });
    // La medida sigue la dirección de la pared (como en un plano), siempre legible.
    let ang = (Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]) * 180) / Math.PI;
    if (ang > 90) ang -= 180; else if (ang <= -90) ang += 180;
    lbl.rotation(ang);
    const px = 8 + lbl.height() / 2 + (modoParedes ? 18 : 0); // no pisa la pared ni el "+" del medio
    fijo(lbl, (p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2, nx, ny, plano.salon.espesor, px);
    lbl.getAttr('ancla').px0 = px;
    return lbl;
  }

  function colorDe(id, seleccionado) {
    const c = COLOR[estado.get(id) || 'normal'];
    return { fill: c.fill, stroke: seleccionado ? SEL : c.stroke, ancho: seleccionado ? 3 : 1.5 };
  }

  function nodoMaquina(m, cat) {
    const med = medidas(m, cat), w = med.ancho, l = med.largo;
    const esSel = sel?.tipo === 'maquina' && sel.id === m.id;
    const col = colorDe(m.id, esSel);
    const g = new Konva.Group({ id: m.id, name: 'maquina', x: m.x, y: m.y, rotation: m.rot, draggable: !modoParedes, listening: !modoParedes });
    if (esSel && med.espacio > 0) {
      g.add(new Konva.Rect({ x: -w / 2 - med.espacio, y: -l / 2 - med.espacio, width: w + 2 * med.espacio, height: l + 2 * med.espacio,
        stroke: '#60a5fa', strokeWidth: 1.5, dash: [8, 6], strokeScaleEnabled: false, listening: false, cornerRadius: 4 }));
    }
    const cuerpo = new Konva.Rect({ x: -w / 2, y: -l / 2, width: w, height: l, fill: col.fill, stroke: col.stroke, strokeWidth: col.ancho,
      strokeScaleEnabled: false, dash: med.pendiente ? [6, 4] : null, cornerRadius: 3 });
    // Línea gruesa = frente de la máquina.
    const frente = new Konva.Line({ points: [-w / 2 + 3, -l / 2 + 3, w / 2 - 3, -l / 2 + 3], stroke: col.stroke, strokeWidth: 3, strokeScaleEnabled: false, listening: false });
    const r = ((m.rot % 180) + 180) % 180, vertical = r > 45 && r < 135;
    const tw = (vertical ? l : w) - 6, th = (vertical ? w : l) - 6;
    const nombre = cat.get(m.maquinaId)?.nombre ?? `Máquina ${m.maquinaId}`;
    const fs = Math.max(7, Math.min(24, Math.min(w, l) * 0.15));
    const txt = new Konva.Text({ text: nombre + (med.pendiente ? '\n(medidas pendientes)' : ''), width: tw, height: th, offsetX: tw / 2, offsetY: th / 2,
      rotation: -m.rot, fontSize: fs, fontStyle: '600', fontFamily: 'system-ui, sans-serif', fill: '#111827', align: 'center', verticalAlign: 'middle',
      ellipsis: true, listening: false, name: 'etiqueta' });
    g.add(cuerpo, frente, txt);
    nodosMaq.set(m.id, { cuerpo, frente });

    g.on('tap click', (e) => { e.cancelBubble = true; seleccionar({ tipo: 'maquina', id: m.id }); });
    g.on('dragstart', () => {
      arrastre = { nodo: g, original: { x: m.x, y: m.y }, cancelado: false };
      g.moveToTop();
      if (!esSel) { sel = { tipo: 'maquina', id: m.id }; opts.alSeleccionar(sel); cuerpo.stroke(SEL); cuerpo.strokeWidth(3); }
    });
    g.on('dragmove', () => {
      if (arrastre?.cancelado) return;
      g.position({ x: redondear(g.x(), paso), y: redondear(g.y(), paso) });
      colorearEnVivo(m.id, g.x(), g.y());
    });
    g.on('dragend', () => terminarArrastre((p) => {
      const mm = p.maquinas.find((e) => e.id === m.id);
      if (mm) { mm.x = g.x(); mm.y = g.y(); }
    }, g.x() !== m.x || g.y() !== m.y));
    return g;
  }

  function nodoColumna(c) {
    const esSel = sel?.tipo === 'columna' && sel.id === c.id;
    const col = estado.get(c.id) === 'error' ? COLOR.error.stroke : '#4b5563';
    const r = new Konva.Rect({ id: c.id, name: 'columna', x: c.x, y: c.y, width: c.ancho, height: c.largo, offsetX: c.ancho / 2, offsetY: c.largo / 2,
      fill: '#6b7280', stroke: esSel ? SEL : col, strokeWidth: esSel ? 3 : 1.5, strokeScaleEnabled: false, draggable: !modoParedes, listening: !modoParedes });
    r.on('tap click', (e) => { e.cancelBubble = true; seleccionar({ tipo: 'columna', id: c.id }); });
    r.on('dragstart', () => { arrastre = { nodo: r, original: { x: c.x, y: c.y }, cancelado: false }; });
    r.on('dragmove', () => { if (!arrastre?.cancelado) r.position({ x: redondear(r.x(), paso), y: redondear(r.y(), paso) }); });
    r.on('dragend', () => terminarArrastre((p) => {
      const cc = p.columnas.find((e) => e.id === c.id);
      if (cc) { cc.x = r.x(); cc.y = r.y(); }
    }, r.x() !== c.x || r.y() !== c.y));
    return r;
  }

  function nodoAbertura(plano, a) {
    const pa = paredes(plano)[a.pared];
    if (!pa) return new Konva.Group();
    const ux = (pa.b[0] - pa.a[0]) / pa.largo, uy = (pa.b[1] - pa.a[1]) / pa.largo;
    const [nx, ny] = normalAfuera(plano, a.pared);
    const s = nx * -uy + ny * ux > 0 ? 1 : -1; // +y local (rotado) apunta afuera si s = 1
    const esp = plano.salon.espesor, esSel = sel?.id === a.id;
    const g = new Konva.Group({ id: a.id, name: 'abertura', x: pa.a[0] + ux * a.desde, y: pa.a[1] + uy * a.desde,
      rotation: (Math.atan2(uy, ux) * 180) / Math.PI, draggable: !modoParedes, listening: !modoParedes });
    // Zona para tocarla con el dedo (más grande que el dibujo).
    g.add(new Konva.Rect({ x: 0, y: s > 0 ? -30 : -esp, width: a.ancho, height: esp + 30, fill: 'transparent' }));
    if (a.tipo !== 'espejo') g.add(new Konva.Rect({ x: 0, y: s > 0 ? 0 : -esp, width: a.ancho, height: esp, fill: '#ffffff',
      stroke: esSel ? SEL : '#374151', strokeWidth: esSel ? 3 : 1, strokeScaleEnabled: false }));
    if (a.tipo === 'espejo') {
      // El espejo no corta la pared: va pegado a su cara interior.
      g.add(new Konva.Rect({ x: 0, y: s > 0 ? -7 : 0, width: a.ancho, height: 7, fill: '#bae6fd',
        stroke: esSel ? SEL : '#0284c7', strokeWidth: esSel ? 3 : 1.5, strokeScaleEnabled: false, listening: false }));
    } else if (a.tipo === 'ventana') {
      g.add(new Konva.Line({ points: [0, (s * esp) / 2, a.ancho, (s * esp) / 2], stroke: '#0284c7', strokeWidth: 2, strokeScaleEnabled: false, listening: false }));
    } else {
      const hoja = new Konva.Group(a.abre < 0 ? { x: a.ancho, scaleX: -1, listening: false } : { listening: false });
      hoja.add(new Konva.Line({ points: [0, 0, 0, -s * a.ancho], stroke: '#374151', strokeWidth: 2, strokeScaleEnabled: false }));
      hoja.add(new Konva.Shape({
        stroke: '#9ca3af', strokeWidth: 1, dash: [6, 6], strokeScaleEnabled: false,
        sceneFunc(ctx, sh) { ctx.beginPath(); s > 0 ? ctx.arc(0, 0, a.ancho, -Math.PI / 2, 0) : ctx.arc(0, 0, a.ancho, 0, Math.PI / 2); ctx.strokeShape(sh); },
      }));
      g.add(hoja);
    }
    const desdeDe = (absPos) => {
      const w = stage.getAbsoluteTransform().copy().invert().point(absPos);
      return Math.max(0, Math.min(pa.largo - a.ancho, redondear(proyectar([w.x, w.y], pa.a, pa.b).t, paso || 1)));
    };
    g.dragBoundFunc((pos) => {
      const d = desdeDe(pos);
      return stage.getAbsoluteTransform().point({ x: pa.a[0] + ux * d, y: pa.a[1] + uy * d });
    });
    g.on('tap click', (e) => { e.cancelBubble = true; seleccionar({ tipo: 'abertura', id: a.id }); });
    g.on('dragstart', () => { arrastre = { nodo: g, original: { x: g.x(), y: g.y() }, cancelado: false }; });
    g.on('dragend', () => {
      const d = desdeDe(g.getAbsolutePosition());
      terminarArrastre((p) => { const aa = p.aberturas.find((e) => e.id === a.id); if (aa) aa.desde = d; }, d !== a.desde);
    });
    return g;
  }

  function terminarArrastre(fn, cambio) {
    const a = arrastre;
    arrastre = null;
    if (!a || a.cancelado || !cambio) { render(); return; }
    opts.aplicar(fn);
  }

  let rafColor = 0;
  function colorearEnVivo(id, x, y) {
    if (rafColor) return;
    rafColor = requestAnimationFrame(() => {
      rafColor = 0;
      const tmp = JSON.parse(JSON.stringify(opts.plano()));
      const mm = tmp.maquinas.find((e) => e.id === id) || tmp.elementos?.find((e) => e.id === id);
      if (mm) { mm.x = x; mm.y = y; }
      const est = opts.estadoTemporal(tmp);
      for (const [mid, { cuerpo, frente }] of nodosMaq) {
        const c = COLOR[est.get(mid) || 'normal'];
        cuerpo.fill(c.fill); frente.stroke(c.stroke);
        if (!(sel?.id === mid)) cuerpo.stroke(c.stroke);
      }
      for (const [eid, { cuerpo, color }] of nodosEl) cuerpo.stroke(color(est.get(eid), sel?.id === eid));
      capaPlano.batchDraw();
    });
  }

  // --- Elementos fijos: escaleras, baños, vestuarios y seguridad ------------------------
  const ICONOS = "'bootstrap-icons'";
  const GLIFO = { bano: '\uf16f', vestuario: '\uf8f9' };
  const fino = { strokeScaleEnabled: false, listening: false };

  function dibujoEscaleraRecta(g, w, l) {
    const huella = 28; // profundidad de cada escalón
    for (let y = -l / 2 + huella; y < l / 2 - 1; y += huella) g.add(new Konva.Line({ points: [-w / 2, y, w / 2, y], stroke: '#9ca3af', strokeWidth: 1, ...fino }));
    const punta = Math.min(30, w * 0.3);
    g.add(new Konva.Arrow({ points: [0, l / 2 - 12, 0, -l / 2 + 12], stroke: '#2563eb', fill: '#2563eb', strokeWidth: 2, pointerLength: punta, pointerWidth: punta, ...fino }));
    g.add(new Konva.Text({ text: 'SUBE', x: -w / 2, y: l / 2 - 12 - Math.min(18, w * 0.16) - 4, width: w, align: 'center', fontSize: Math.min(18, w * 0.16),
      fontStyle: 'bold', fill: '#2563eb', fontFamily: 'system-ui, sans-serif', listening: false, name: 'etiqueta' }));
  }

  function dibujoEscaleraCaracol(g, w) {
    const R = w / 2, r = Math.max(8, R * 0.12);
    for (let a = 0; a < 360; a += 30) {
      const t = (a * Math.PI) / 180;
      g.add(new Konva.Line({ points: [Math.cos(t) * r, Math.sin(t) * r, Math.cos(t) * R, Math.sin(t) * R], stroke: '#9ca3af', strokeWidth: 1, ...fino }));
    }
    g.add(new Konva.Circle({ radius: r, fill: '#6b7280', listening: false }));
    const pts = [];
    for (let a = 100; a >= -200; a -= 15) { const t = (a * Math.PI) / 180; pts.push(Math.cos(t) * R * 0.65, Math.sin(t) * R * 0.65); }
    const punta = Math.min(24, R * 0.3);
    g.add(new Konva.Arrow({ points: pts, tension: 0.4, stroke: '#2563eb', fill: '#2563eb', strokeWidth: 2, pointerLength: punta, pointerWidth: punta, ...fino }));
  }

  function dibujoSala(g, e, w, l) {
    // Puerta en el frente (lado de arriba sin girar), con la hoja hacia adentro.
    const hoja = Math.min(80, w - 30);
    if (hoja >= 40) {
      const x0 = -w / 2 + 15;
      g.add(new Konva.Rect({ x: x0, y: -l / 2 - 6, width: hoja, height: 12, fill: '#ffffff', listening: false }));
      g.add(new Konva.Line({ points: [x0, -l / 2, x0, -l / 2 + hoja], stroke: '#0e7490', strokeWidth: 2, ...fino }));
      g.add(new Konva.Shape({ stroke: '#67e8f9', strokeWidth: 1, dash: [5, 5], ...fino,
        sceneFunc(ctx, sh) { ctx.beginPath(); ctx.arc(x0, -l / 2, hoja, 0, Math.PI / 2); ctx.strokeShape(sh); } }));
    }
    const tam = Math.min(60, w * 0.3, l * 0.3), fs = Math.max(8, Math.min(26, w * 0.13));
    const caja = new Konva.Group({ rotation: -e.rot, listening: false });
    caja.add(new Konva.Text({ text: GLIFO[e.tipo], fontFamily: ICONOS, fontSize: tam, fill: '#0e7490', width: 200, offsetX: 100, offsetY: tam * 0.75, align: 'center' }));
    caja.add(new Konva.Text({ text: ELEMENTOS[e.tipo].nombre, fontSize: fs, fontStyle: '600', fill: '#164e63', fontFamily: 'system-ui, sans-serif',
      width: 300, offsetX: 150, y: tam * 0.35, align: 'center', name: 'etiqueta' }));
    g.add(caja);
  }

  function nodoElemento(e) {
    const t = ELEMENTOS[e.tipo];
    if (!t) return new Konva.Group();
    const esSel = sel?.tipo === 'elemento' && sel.id === e.id;
    const est = estado.get(e.id);
    const w = e.ancho, l = e.largo;
    const g = new Konva.Group({ id: e.id, name: 'elemento', x: e.x, y: e.y, rotation: e.rot, draggable: !modoParedes, listening: !modoParedes });
    let cuerpo, base;
    if (t.grupo === 'seguridad') {
      // Símbolo de tamaño fijo en pantalla (el objeto real es chico); abajo, su huella real.
      base = '#ffffff';
      g.add(new Konva.Rect({ x: -w / 2, y: -l / 2, width: w, height: l, fill: t.color, opacity: 0.35, listening: false }));
      const simbolo = new Konva.Group({ name: 'simbolo', rotation: -e.rot });
      cuerpo = new Konva.Rect({ x: -15, y: -15, width: 30, height: 30, cornerRadius: 8, fill: t.color, stroke: base, strokeWidth: 2 });
      simbolo.add(cuerpo, new Konva.Text({ text: t.glifo, fontFamily: ICONOS, fontSize: 17, fill: '#fff', width: 30, height: 30, x: -15, y: -15,
        align: 'center', verticalAlign: 'middle', listening: false }));
      g.add(simbolo);
    } else if (e.tipo === 'escalera_caracol') {
      base = '#374151';
      cuerpo = new Konva.Circle({ radius: w / 2, fill: '#f9fafb', stroke: base, strokeWidth: 1.5, strokeScaleEnabled: false });
      g.add(cuerpo);
      dibujoEscaleraCaracol(g, w);
    } else if (t.grupo === 'escalera') {
      base = '#374151';
      cuerpo = new Konva.Rect({ x: -w / 2, y: -l / 2, width: w, height: l, fill: '#f9fafb', stroke: base, strokeWidth: 1.5, strokeScaleEnabled: false });
      g.add(cuerpo);
      dibujoEscaleraRecta(g, w, l);
    } else {
      base = '#0e7490';
      cuerpo = new Konva.Rect({ x: -w / 2, y: -l / 2, width: w, height: l, fill: '#ecfeff', stroke: base, strokeWidth: 8 });
      g.add(cuerpo);
      dibujoSala(g, e, w, l);
    }
    const color = (est2, selec) => (selec ? SEL : est2 ? COLOR[est2].stroke : base);
    cuerpo.stroke(color(est, esSel));
    if (esSel && t.grupo !== 'sala') cuerpo.strokeWidth(3);
    nodosEl.set(e.id, { cuerpo, color });

    g.on('tap click', (ev) => { ev.cancelBubble = true; seleccionar({ tipo: 'elemento', id: e.id }); });
    g.on('dragstart', () => {
      arrastre = { nodo: g, original: { x: e.x, y: e.y }, cancelado: false };
      g.moveToTop();
      if (!esSel) { sel = { tipo: 'elemento', id: e.id }; opts.alSeleccionar(sel); cuerpo.stroke(SEL); }
    });
    g.on('dragmove', () => {
      if (arrastre?.cancelado) return;
      g.position({ x: redondear(g.x(), paso), y: redondear(g.y(), paso) });
      colorearEnVivo(e.id, g.x(), g.y());
    });
    g.on('dragend', () => terminarArrastre((p) => {
      const ee = p.elementos.find((o) => o.id === e.id);
      if (ee) { ee.x = g.x(); ee.y = g.y(); }
    }, g.x() !== e.x || g.y() !== e.y));
    return g;
  }

  // --- Otros pisos: se dibujan atenuados al costado; tocarlos cambia de piso ------------
  function pisoFantasma(p, dx, j, cat) {
    const g = new Konva.Group({ x: dx, opacity: 0.4, listening: !modoParedes, name: 'fantasma' });
    const pts = p.salon.puntos.flat();
    g.add(new Konva.Line({ points: pts, closed: true, stroke: '#374151', strokeWidth: p.salon.espesor * 2, lineJoin: 'miter' }));
    g.add(new Konva.Line({ points: pts, closed: true, fill: '#ffffff' }));
    const caja = (x, y, w, l, rot, fill) => g.add(new Konva.Rect({ x, y, width: w, height: l, offsetX: w / 2, offsetY: l / 2, rotation: rot, fill,
      stroke: '#6b7280', strokeWidth: 1, strokeScaleEnabled: false }));
    for (const c of p.columnas) caja(c.x, c.y, c.ancho, c.largo, 0, '#6b7280');
    for (const e of p.elementos) caja(e.x, e.y, e.ancho, e.largo, e.rot, ELEMENTOS[e.tipo]?.color ?? '#e5e7eb');
    for (const m of p.maquinas) { const med = medidas(m, cat); caja(m.x, m.y, med.ancho, med.largo, m.rot, '#dbeafe'); }
    g.on('tap click', (ev) => { ev.cancelBubble = true; opts.alCambiarPiso?.(j); });
    g.on('mouseenter', () => { stage.container().style.cursor = 'pointer'; g.opacity(0.6); capaPlano.batchDraw(); });
    g.on('mouseleave', () => { stage.container().style.cursor = ''; g.opacity(0.4); capaPlano.batchDraw(); });
    return g;
  }

  function tituloPiso(p, dx, j, activo) {
    const b = cajaSalon(p);
    const lbl = new Konva.Label({ name: 'titulo-piso', listening: !activo && !modoParedes });
    lbl.add(new Konva.Tag({ fill: activo ? '#111827' : '#ffffff', stroke: activo ? null : '#9ca3af', strokeWidth: 1, cornerRadius: 6 }));
    lbl.add(new Konva.Text({ text: (activo ? '' : '\u2197 ') + p.nombre + (activo ? '' : ' · tocá para editar'), fontSize: 13, fontStyle: 'bold', padding: 6,
      fill: activo ? '#ffffff' : '#374151', fontFamily: 'system-ui, sans-serif' }));
    lbl.offset({ x: 0, y: lbl.height() });
    lbl.on('tap click', (ev) => { ev.cancelBubble = true; opts.alCambiarPiso?.(j); });
    return fijo(lbl, b.x + dx, b.y, 0, -1, p.salon.espesor, 44);
  }

  // --- Modo paredes: mover esquinas, agregar esquinas y correr paredes ----------------
  // No se usa el "arrastrable" de Konva: qué se tocó se decide con la geometría, en píxeles
  // de pantalla, con zonas generosas y una prioridad fija: esquina > "+" > pared > mover el plano.
  // Así un clic o un dedo un poco corrido igual agarra la esquina en vez de arrastrar la vista.
  const R_ESQ = 22, R_MAS = 18, R_PARED = 18, MIN_MAS = 140, IMAN = 10; // px; MIN_MAS: largo mínimo en pantalla para mostrar el "+" sin tapar la pared
  let capaManijas = null, gesto = null, hover = null, ultimoToque = null;
  const punteros = new Set();

  const aPantalla = (x, y) => ({ x: x * esc() + stage.x(), y: y * esc() + stage.y() });
  const conPuntos = (plano, puntos) => ({ ...plano, salon: { ...plano.salon, puntos } });
  const dibujarMuro = (puntos) => { lineasMuro.forEach((l) => l.points(puntos.flat())); capaPlano.batchDraw(); };
  const planoVisible = () => (gesto?.temp ? conPuntos(opts.plano(), gesto.temp) : opts.plano());

  /** Centro del "+" de la pared w: en el medio, sobre el muro. */
  function centroMas(plano, w) {
    const [nx, ny] = normalAfuera(plano, w.i), e = plano.salon.espesor / 2;
    return [(w.a[0] + w.b[0]) / 2 + nx * e, (w.a[1] + w.b[1]) / 2 + ny * e];
  }

  /** Qué hay debajo del punto p (píxeles relativos al lienzo). */
  function buscar(plano, p) {
    const s = esc(), esp = plano.salon.espesor * s;
    let mejor = null;
    const probar = (d, r, cand) => { if (d <= r && (!mejor || d < mejor.d)) mejor = { ...cand, d }; };
    plano.salon.puntos.forEach((q, k) => { const v = aPantalla(...q); probar(Math.hypot(v.x - p.x, v.y - p.y), R_ESQ, { tipo: 'esquina', k }); });
    if (mejor) return mejor;
    for (const w of paredes(plano)) {
      if (w.largo * s < MIN_MAS) continue;
      const c = aPantalla(...centroMas(plano, w));
      probar(Math.hypot(c.x - p.x, c.y - p.y), R_MAS, { tipo: 'mas', i: w.i });
    }
    if (mejor) return mejor;
    for (const w of paredes(plano)) {
      const a = aPantalla(...w.a), b = aPantalla(...w.b), L = w.largo * s;
      if (L < 1) continue;
      const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L);
      if (t < 0 || t > 1) continue;
      const [nx, ny] = normalAfuera(plano, w.i);
      const h = (p.x - a.x) * nx + (p.y - a.y) * ny; // distancia hacia afuera desde el borde interior
      if (h < -R_PARED || h > esp + R_PARED) continue;
      probar(Math.abs(h - esp / 2), esp / 2 + R_PARED, { tipo: 'pared', i: w.i, t });
    }
    return mejor;
  }

  /** Redondea a la grilla y "pega" a la misma x o y de las esquinas vecinas (ángulos rectos fáciles). */
  function alinear([x, y], vecinos) {
    const P = paso || 1, tol = Math.min(IMAN / esc(), P * 1.5); // con poco zoom el imán no debe tragarse medidas
    x = redondear(x, P); y = redondear(y, P);
    for (const v of vecinos) { if (Math.abs(x - v[0]) <= tol) x = v[0]; if (Math.abs(y - v[1]) <= tol) y = v[1]; }
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  }

  function dibujarManijas() {
    capaManijas?.destroy();
    capaManijas = null;
    if (!modoParedes) return;
    const plano = planoVisible(), s = esc(), esp = plano.salon.espesor;
    const g = new Konva.Group({ listening: false });
    const activo = gesto?.movido ? gesto : hover;
    for (const w of paredes(plano)) {
      const [nx, ny] = normalAfuera(plano, w.i);
      const marcada = activo?.tipo === 'pared' && activo.i === w.i;
      g.add(new Konva.Line({ points: [w.a[0] + nx * esp / 2, w.a[1] + ny * esp / 2, w.b[0] + nx * esp / 2, w.b[1] + ny * esp / 2],
        stroke: SEL, opacity: marcada ? 0.6 : 0.22, strokeWidth: Math.max(esp, 10 / s) }));
      g.add(cota(plano, w));
      if (w.largo * s >= MIN_MAS && !(gesto?.movido && gesto.tipo !== 'vista')) {
        const [cx, cy] = centroMas(plano, w), sobre = activo?.tipo === 'mas' && activo.i === w.i;
        const mas = new Konva.Group();
        mas.add(new Konva.Circle({ radius: sobre ? 14 : 12, fill: '#16a34a', stroke: '#fff', strokeWidth: 2 }));
        mas.add(new Konva.Line({ points: [-6, 0, 6, 0], stroke: '#fff', strokeWidth: 2.5, lineCap: 'round' }));
        mas.add(new Konva.Line({ points: [0, -6, 0, 6], stroke: '#fff', strokeWidth: 2.5, lineCap: 'round' }));
        g.add(fijo(mas, cx, cy));
      }
    }
    plano.salon.puntos.forEach((q, k) => {
      const esSel = sel?.tipo === 'vertice' && sel.indice === k;
      const sobre = (activo?.tipo === 'esquina' && activo.k === k) || (gesto?.movido && gesto.tipo === 'mas' && k === gesto.i + 1);
      g.add(fijo(new Konva.Circle({ radius: esSel || sobre ? 14 : 11, fill: esSel ? SEL : '#fff', stroke: SEL, strokeWidth: 3 }), q[0], q[1]));
    });
    capaManijas = g;
    capaUI.add(g);
  }

  const posLocal = (ev) => { const r = contenedor.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };

  function cancelarGesto() {
    if (!gesto) return;
    const g = gesto; gesto = null;
    if (g.temp) { dibujarMuro(g.puntos); }
    dibujarManijas(); capaUI.batchDraw();
  }

  contenedor.addEventListener('pointerdown', (ev) => {
    if (!modoParedes || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    punteros.add(ev.pointerId);
    if (punteros.size > 1) { cancelarGesto(); return; } // dos dedos: zoom (lo resuelve el touchmove)
    ev.preventDefault();
    const plano = opts.plano(), p = posLocal(ev);
    const h = buscar(plano, p);
    gesto = { ...(h || { tipo: 'vista' }), id: ev.pointerId, inicio: p, vista: stage.position(), puntos: plano.salon.puntos.map((q) => [...q]),
      n: h?.tipo === 'pared' ? normalAfuera(plano, h.i) : null, movido: false, temp: null };
  });

  window.addEventListener('pointermove', (ev) => {
    if (!modoParedes) return;
    const p = posLocal(ev);
    if (!gesto) {
      if (ev.pointerType !== 'mouse') return;
      const h = ev.target.closest?.('.konvajs-content') ? buscar(opts.plano(), p) : null;
      const clave = h ? h.tipo + (h.k ?? h.i) : '';
      if (clave !== (hover ? hover.tipo + (hover.k ?? hover.i) : '')) {
        hover = h;
        const n = h?.tipo === 'pared' ? normalAfuera(opts.plano(), h.i) : null;
        stage.container().style.cursor = !h ? 'grab' : h.tipo === 'esquina' ? 'move' : h.tipo === 'mas' ? 'copy'
          : Math.abs(n[0]) > Math.abs(n[1]) ? 'ew-resize' : 'ns-resize';
        dibujarManijas(); capaUI.batchDraw();
      }
      return;
    }
    if (ev.pointerId !== gesto.id || punteros.size > 1) return;
    if (!gesto.movido && Math.hypot(p.x - gesto.inicio.x, p.y - gesto.inicio.y) < 6) return;
    gesto.movido = true;
    const s = esc(), dx = (p.x - gesto.inicio.x) / s, dy = (p.y - gesto.inicio.y) / s;
    const pts = gesto.puntos, n = pts.length;
    if (gesto.tipo === 'vista') {
      stage.container().style.cursor = 'grabbing';
      stage.position({ x: gesto.vista.x + p.x - gesto.inicio.x, y: gesto.vista.y + p.y - gesto.inicio.y });
      vistaCambio();
      return;
    }
    if (gesto.tipo === 'esquina') {
      const k = gesto.k;
      const q = alinear([pts[k][0] + dx, pts[k][1] + dy], [pts[(k - 1 + n) % n], pts[(k + 1) % n]]);
      gesto.temp = pts.map((r, i) => (i === k ? q : r));
    } else if (gesto.tipo === 'mas') {
      const i = gesto.i, a = pts[i], b = pts[(i + 1) % n];
      const q = alinear([(a[0] + b[0]) / 2 + dx, (a[1] + b[1]) / 2 + dy], [a, b]);
      gesto.temp = [...pts.slice(0, i + 1), q, ...pts.slice(i + 1)];
    } else {
      const [nx, ny] = gesto.n, i = gesto.i, d = redondear(dx * nx + dy * ny, paso || 1);
      gesto.temp = pts.map((r, k) => (k === i || k === (i + 1) % n ? [Math.round((r[0] + nx * d) * 10) / 10, Math.round((r[1] + ny * d) * 10) / 10] : r));
    }
    dibujarMuro(gesto.temp);
    dibujarManijas(); capaUI.batchDraw();
  });

  function soltar(ev) {
    punteros.delete(ev.pointerId);
    if (!gesto || ev.pointerId !== gesto.id) return;
    if (ev.type === 'pointercancel') { cancelarGesto(); return; }
    const g = gesto; gesto = null;
    stage.container().style.cursor = hover ? stage.container().style.cursor : '';
    if (!g.movido) return tocar(g, posLocal(ev));
    if (g.tipo === 'vista') { dibujarManijas(); capaUI.batchDraw(); return; }
    const t = g.temp;
    if (!t || JSON.stringify(t) === JSON.stringify(g.puntos)) { render(); return; }
    if (g.tipo === 'esquina') {
      const k = g.k, n = t.length, cerca = (j) => Math.hypot(t[k][0] - t[j][0], t[k][1] - t[j][1]) < 1;
      if (n > 3 && (cerca((k - 1 + n) % n) || cerca((k + 1) % n))) {
        // Soltar una esquina encima de la vecina la borra.
        sel = null; opts.alSeleccionar(sel);
        opts.aplicar((pl) => borrarEsquina(pl, k));
        return;
      }
      sel = { tipo: 'vertice', id: 'v' + k, indice: k };
      opts.aplicar((pl) => { pl.salon.puntos[k] = t[k]; ajustarAberturas(pl); });
    } else if (g.tipo === 'mas') {
      sel = { tipo: 'vertice', id: 'v' + (g.i + 1), indice: g.i + 1 };
      opts.aplicar((pl) => insertarEsquina(pl, g.i, t[g.i + 1]));
    } else {
      opts.aplicar((pl) => { pl.salon.puntos = t; ajustarAberturas(pl); });
    }
    opts.alSeleccionar(sel);
  }
  window.addEventListener('pointerup', soltar);
  window.addEventListener('pointercancel', soltar);

  /** Toque sin arrastrar: esquina = seleccionarla; "+" = esquina nueva en el medio;
   *  doble toque (o doble clic) sobre una pared = esquina nueva en ese lugar. */
  function tocar(g, p) {
    const ahora = Date.now(), plano = opts.plano();
    const doble = ultimoToque && ahora - ultimoToque.t < 400 && Math.hypot(p.x - ultimoToque.p.x, p.y - ultimoToque.p.y) < 30;
    ultimoToque = { t: ahora, p };
    if (g.tipo === 'esquina') {
      const ya = sel?.tipo === 'vertice' && sel.indice === g.k;
      seleccionar(ya ? null : { tipo: 'vertice', id: 'v' + g.k, indice: g.k });
    } else if (g.tipo === 'mas' || (g.tipo === 'pared' && doble)) {
      const w = paredes(plano)[g.i];
      const t = g.tipo === 'mas' ? 0.5 : g.t;
      const q = [redondear(w.a[0] + (w.b[0] - w.a[0]) * t, 1), redondear(w.a[1] + (w.b[1] - w.a[1]) * t, 1)];
      ultimoToque = null;
      sel = { tipo: 'vertice', id: 'v' + (g.i + 1), indice: g.i + 1 };
      opts.aplicar((pl) => insertarEsquina(pl, g.i, q));
      opts.alSeleccionar(sel);
    } else if (g.tipo === 'vista' && sel) {
      seleccionar(null);
    }
  }

  // --- Selección ------------------------------------------------------------------
  function seleccionar(s, redibujar = true) {
    sel = s;
    opts.alSeleccionar(sel);
    if (redibujar) render();
  }
  stage.on('tap click', (e) => {
    if (modoParedes) return; // en modo paredes los toques los resuelve tocar()
    if (e.target === stage || e.target.hasName('fondo')) { if (sel) seleccionar(null); }
  });

  // --- Vista: desplazamiento, zoom con rueda y con dos dedos ---------------------------
  stage.on('dragmove', (e) => { if (e.target === stage) vistaCambio(); });
  const limitar = (v) => Math.max(ESCALA_MIN, Math.min(ESCALA_MAX, v));
  function zoomEn(p, factor) {
    const s = esc(), ns = limitar(s * factor);
    const w = { x: (p.x - stage.x()) / s, y: (p.y - stage.y()) / s };
    stage.scale({ x: ns, y: ns });
    stage.position({ x: p.x - w.x * ns, y: p.y - w.y * ns });
    vistaCambio();
  }
  stage.on('wheel', (e) => {
    e.evt.preventDefault();
    zoomEn(stage.getPointerPosition(), e.evt.deltaY > 0 ? 1 / 1.12 : 1.12);
  });

  let pinch = null;
  stage.on('touchmove', (e) => {
    const t = e.evt.touches;
    if (!t || t.length < 2) return;
    e.evt.preventDefault();
    // El segundo dedo cancela cualquier arrastre en curso y vuelve el elemento a su lugar.
    if (arrastre && !arrastre.cancelado) {
      const a = arrastre;            // stopDrag() dispara dragend en el acto y limpia `arrastre`
      a.cancelado = true;
      a.nodo.position(a.original);
      a.nodo.stopDrag();
    }
    if (stage.isDragging()) stage.stopDrag();
    const r = contenedor.getBoundingClientRect();
    const p1 = { x: t[0].clientX - r.left, y: t[0].clientY - r.top }, p2 = { x: t[1].clientX - r.left, y: t[1].clientY - r.top };
    const centro = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (!pinch) { pinch = { centro, d }; return; }
    const s = esc(), ns = limitar((s * d) / pinch.d);
    const w = { x: (pinch.centro.x - stage.x()) / s, y: (pinch.centro.y - stage.y()) / s };
    stage.scale({ x: ns, y: ns });
    stage.position({ x: centro.x - w.x * ns, y: centro.y - w.y * ns });
    pinch = { centro, d };
    vistaCambio();
  });
  stage.on('touchend touchcancel', (e) => {
    if (!e.evt.touches || e.evt.touches.length < 2) pinch = null;
  });

  /** Muestra todo el salón. libreAbajo: píxeles tapados por un panel en la parte de abajo. */
  function encuadrar(libreAbajo = 0) {
    const plano = opts.plano();
    const b = cajaSalon(plano), m = plano.salon.espesor + 20;
    // Márgenes en píxeles: arriba quedan las pestañas de pisos (y el título del piso si hay varios).
    const padX = 68, arriba = 64 + ((opts.pisos?.().lista.length > 1) ? 34 : 0), abajo = 40;
    const W = stage.width(), H = Math.max(160, stage.height() - libreAbajo);
    const s = limitar(Math.min((W - 2 * padX) / (b.w + 2 * m), (H - arriba - abajo) / (b.h + 2 * m)));
    stage.scale({ x: s, y: s });
    stage.position({ x: W / 2 - (b.x + b.w / 2) * s, y: arriba + (H - arriba - abajo) / 2 - (b.y + b.h / 2) * s });
    vistaCambio();
  }

  function centroVista() {
    const s = esc();
    return { x: (stage.width() / 2 - stage.x()) / s, y: (stage.height() / 2 - stage.y()) / s };
  }

  /** Centra (x, y). dx/dy corren el centro para dejar libre lo que tapa un panel. */
  function centrarEn(x, y, dx = 0, dy = 0) {
    const s = esc();
    stage.position({ x: stage.width() / 2 - dx - x * s, y: stage.height() / 2 - dy - y * s });
    vistaCambio();
  }

  function redimensionar() {
    const c = centroVista();
    stage.size({ width: contenedor.clientWidth, height: contenedor.clientHeight });
    centrarEn(c.x, c.y);
  }
  new ResizeObserver(() => redimensionar()).observe(contenedor);
  // Los símbolos usan la fuente de íconos: al terminar de cargarla se redibuja.
  document.fonts?.load("17px 'bootstrap-icons'").then(() => { if (opts.plano()) render(); }).catch(() => {});

  /**
   * Imagen JPEG (data URI) del piso actual solo, encuadrado y sin selección,
   * para el PDF del presupuesto. Deja la vista exactamente como estaba.
   */
  function capturar({ ancho = 1600, alto = 1100, calidad = 0.82 } = {}) {
    const antes = { sel, modoParedes, size: stage.size(), pos: stage.position(), esc: esc() };
    capturando = true; sel = null; modoParedes = false;
    try {
      stage.size({ width: ancho, height: alto });
      render();
      const plano = opts.plano();
      const b = cajaSalon(plano), m = plano.salon.espesor + 20, pad = 70;
      const s = limitar(Math.min((ancho - 2 * pad) / (b.w + 2 * m), (alto - 2 * pad) / (b.h + 2 * m)));
      stage.scale({ x: s, y: s });
      stage.position({ x: ancho / 2 - (b.x + b.w / 2) * s, y: alto / 2 - (b.y + b.h / 2) * s });
      vistaCambio();
      const c = stage.toCanvas({ pixelRatio: 1 });
      const lienzo = document.createElement('canvas');
      lienzo.width = ancho; lienzo.height = alto;
      const ctx = lienzo.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, ancho, alto);
      ctx.drawImage(c, 0, 0, ancho, alto);
      return lienzo.toDataURL('image/jpeg', calidad);
    } finally {
      capturando = false; sel = antes.sel; modoParedes = antes.modoParedes;
      stage.size(antes.size);
      stage.scale({ x: antes.esc, y: antes.esc });
      stage.position(antes.pos);
      render();
    }
  }

  return {
    render,
    capturar,
    seleccionar,
    get seleccion() { return sel; },
    encuadrar,
    zoom: (f) => zoomEn({ x: stage.width() / 2, y: stage.height() / 2 }, f),
    centroVista,
    centrarEn,
    setModoParedes(v) {
      modoParedes = v; gesto = null; hover = null; punteros.clear();
      stage.draggable(!v); // en modo paredes el plano se mueve desde el manejo propio de punteros
      stage.container().style.cursor = v ? 'grab' : '';
      if (!v && sel?.tipo === 'vertice') sel = null;
      render();
    },
    get modoParedes() { return modoParedes; },
    setPaso(v) { paso = v; },
    /** Corre la vista dx cm (al cambiar de piso, para que los pisos no salten en la pantalla). */
    desplazar(dx) { stage.x(stage.x() + dx * esc()); vistaCambio(); },
    stage,
  };
}
