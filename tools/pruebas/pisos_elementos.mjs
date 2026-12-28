// Prueba de pisos, escaleras, espejos, baños/vestuarios y elementos de seguridad.
// Uso: node pisos_elementos.mjs [URL]   (CAPTURAS=/carpeta para guardar capturas)
import { chromium, devices } from 'playwright-core';
const BASE = process.argv[2] || 'http://127.0.0.1/dev/ufgest-3d/public_html/';
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FALLA ') + m); if (!c) fallas++; };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true });

async function prueba(nombre, opciones, celular) {
  console.log('--- ' + nombre);
  const ctx = await b.newContext(opciones);
  const page = await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Primer piso' : undefined));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('#modalNuevo.show');
  await page.locator('#formNuevo button[type=submit]').click();
  await page.waitForTimeout(600);
  const docu = () => page.evaluate(() => { const k = JSON.parse(localStorage.getItem('ufg.plano.actual')); return JSON.parse(localStorage.getItem('ufg.plano.' + k)); });
  const piso = async (i = 0) => (await docu()).datos.pisos[i];
  const tocar = (sel) => (celular ? page.locator(sel).tap() : page.locator(sel).click());
  async function agregar(sel) {
    await tocar('[data-bs-target="#panelAgregar"]');
    await page.waitForSelector('#panelAgregar.show');
    await tocar(sel);
    await page.waitForTimeout(500);
  }

  ok((await docu()).datos.version === 2 && (await piso()).nombre === 'Planta baja', 'plano nuevo en formato con pisos ("Planta baja")');

  // Elementos
  await agregar('[data-elemento="escalera_recta"]');
  let p = await piso();
  ok(p.elementos.length === 1 && p.elementos[0].tipo === 'escalera_recta' && p.elementos[0].ancho === 100 && p.elementos[0].largo === 300, 'agregar escalera recta (100 × 300 cm)');
  ok((await page.textContent('#panelProps')).includes('Escalera recta'), 'queda seleccionada con su panel');
  await page.fill('#elargo', '360'); await page.locator('#elargo').dispatchEvent('change'); await page.waitForTimeout(200);
  ok((await piso()).elementos[0].largo === 360, 'cambiar el largo de la escalera escribiendo');
  await agregar('[data-elemento="escalera_caracol"]');
  await agregar('[data-elemento="bano"]');
  await agregar('[data-elemento="vestuario"]');
  for (const t of ['matafuegos', 'boca_incendio', 'botiquin', 'dea', 'luz_emergencia', 'salida_emergencia']) await agregar(`[data-elemento="${t}"]`);
  p = await piso();
  ok(p.elementos.length === 10, `agregar caracol, baño, vestuario y 6 de seguridad (${p.elementos.map((e) => e.tipo).join(', ')})`);
  const cajas = await page.evaluate(() => Konva.stages[0].find('.elemento').map((n) => ({ r: n.getClientRect(), simbolo: !!n.findOne('.simbolo') })));
  ok(cajas.length === 10 && cajas.every(({ r, simbolo }) => r.width > 0 && (!simbolo || (r.width >= 28 && r.height >= 28))),
    'todos se dibujan; los de seguridad con un símbolo de al menos 28 px aunque el objeto real sea chico');
  ok(!(await page.textContent('#listaAvisos')).includes('fuera del salón'), 'ninguno queda fuera del salón ni encimado al agregarlo');

  // Espejo
  await agregar('[data-agregar="espejo"]');
  p = await piso();
  const esp = p.aberturas.find((a) => a.tipo === 'espejo');
  ok(esp && esp.ancho === 200, 'agregar espejo de 2 m sobre la pared');
  ok((await page.textContent('#panelProps')).includes('2 m de espejo'), 'el panel muestra los metros de espejo');

  // Arrastrar la escalera
  const esc0 = (await piso()).elementos[0];
  const c = await page.evaluate((id) => { const n = Konva.stages[0].findOne('#' + id); const r = n.getClientRect(); const l = document.getElementById('lienzo').getBoundingClientRect(); return { x: r.x + r.width / 2 + l.left, y: r.y + r.height / 2 + l.top, s: Konva.stages[0].scaleX() }; }, esc0.id);
  await tocar('#panelProps [data-acc="cerrar"]');
  if (!celular) {
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 50 * c.s, c.y, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(300);
    ok((await piso()).elementos[0].x === esc0.x + 50, 'arrastrar la escalera con el mouse');
  }

  // Máquina encima de la escalera → error
  await tocar('[data-bs-target="#panelCatalogo"]'); await page.waitForSelector('#panelCatalogo.show');
  await tocar('.item-maquina >> nth=0'); await page.waitForTimeout(300); await tocar('#btnAgregar'); await page.waitForTimeout(600);
  const e0 = (await piso()).elementos[0];
  // Se lleva la máquina encima de la escalera escribiendo la posición.
  await page.fill('#izq', String(Math.max(0, e0.x - 50))); await page.locator('#izq').dispatchEvent('change');
  await page.fill('#arr', String(Math.max(0, e0.y - 50))); await page.locator('#arr').dispatchEvent('change');
  await page.waitForTimeout(300);
  ok((await page.textContent('#listaAvisos')).includes('se superpone con la escalera'), 'aviso: máquina encima de la escalera');

  // Pisos
  await tocar('[data-piso-acc="agregar"]'); await page.waitForTimeout(600);
  let d = (await docu()).datos;
  ok(d.pisos.length === 2 && d.pisos[1].nombre === 'Piso 1', 'agregar piso → "Piso 1"');
  ok(d.pisos[1].elementos.length === 2 && d.pisos[1].elementos.every((e) => e.tipo.startsWith('escalera')) && d.pisos[1].maquinas.length === 0,
    'el piso nuevo copia la forma y las escaleras, sin máquinas');
  ok(JSON.stringify(d.pisos[1].salon) === JSON.stringify(d.pisos[0].salon), 'misma forma de salón');
  ok((await page.textContent('.chip-piso.activo')).includes('Piso 1'), 'queda activo el piso nuevo');
  ok(await page.evaluate(() => Konva.stages[0].find('.fantasma').length === 1), 'la planta baja se ve atenuada al costado');
  const ids = d.pisos.flatMap((pp) => [pp.id, ...pp.elementos.map((e) => e.id), ...pp.columnas.map((e) => e.id)]);
  ok(new Set(ids).size === ids.length, 'sin identificadores repetidos entre pisos');

  // Tocar el piso fantasma cambia de piso, sin que la vista salte
  const fant = await page.evaluate(() => { const n = Konva.stages[0].findOne('.fantasma'); const r = n.getClientRect(); const l = document.getElementById('lienzo').getBoundingClientRect(); return { x: r.x + r.width / 2 + l.left, y: r.y + r.height / 2 + l.top, rx: r.x }; });
  if (fant.x > 0 && fant.x < (opciones.viewport.width - 70)) {
    if (celular) await page.touchscreen.tap(fant.x, fant.y); else await page.mouse.click(fant.x, fant.y);
  } else {
    await tocar('.chip-piso[data-piso="0"]');
  }
  await page.waitForTimeout(400);
  ok((await page.textContent('.chip-piso.activo')).includes('Planta baja'), 'volver a la planta baja (tocando el piso de al lado o su pestaña)');
  const xActivo = await page.evaluate(() => Konva.stages[0].findOne('.fondo').getClientRect().x);
  ok(Math.abs(xActivo - fant.rx) < 2, `la planta baja queda en el mismo lugar de la pantalla al pasar a editarla (${fant.rx.toFixed(1)} → ${xActivo.toFixed(1)})`);

  // Avisos con nombre del piso
  ok((await page.textContent('#listaAvisos')).includes('Planta baja:'), 'los avisos dicen de qué piso son');

  // Renombrar (prompt → "Primer piso") y deshacer el agregado
  await tocar('.chip-piso[data-piso="1"]'); await page.waitForTimeout(300);
  await tocar('.chip-piso.activo'); await page.waitForTimeout(200);
  await tocar('[data-piso-acc="renombrar"]'); await page.waitForTimeout(300);
  ok((await docu()).datos.pisos[1].nombre === 'Primer piso', 'cambiar el nombre del piso');
  await tocar('#btnDeshacer'); await tocar('#btnDeshacer'); await page.waitForTimeout(300);
  ok((await docu()).datos.pisos.length === 1 && (await page.textContent('.chip-piso.activo')).includes('Planta baja'), 'deshacer quita el piso agregado');
  await tocar('#btnRehacer'); await page.waitForTimeout(300);
  ok((await docu()).datos.pisos.length === 2, 'rehacer lo vuelve a poner');

  // Guardado en el servidor y recarga
  await page.waitForFunction(() => document.getElementById('estadoGuardado').textContent === 'Guardado', null, { timeout: 10000 }).catch(() => {});
  const token = (await docu()).token;
  const srv = await page.evaluate(async (t) => (await (await fetch('api/planos/' + t)).json()), token);
  ok(srv.datos?.pisos?.length === 2 && srv.datos.pisos[0].elementos.length === 10 && srv.datos.pisos[0].aberturas.some((a) => a.tipo === 'espejo'),
    'el servidor guarda los dos pisos con sus elementos y el espejo');
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(800);
  ok((await page.locator('.chip-piso[data-piso], .chip-piso.activo').count()) === 2, 'al recargar siguen los dos pisos');

  if (process.env.CAPTURAS) {
    await page.screenshot({ path: `${process.env.CAPTURAS}/pisos_${celular ? 'celular' : 'pc'}.png` });
    await tocar('[data-bs-target="#panelAgregar"]'); await page.waitForSelector('#panelAgregar.show'); await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.CAPTURAS}/agregar_${celular ? 'celular' : 'pc'}.png` });
  }
  ok(errores.length === 0, 'sin errores de JavaScript ' + errores.join(' | '));
  await ctx.close();
}

await prueba('Computadora', { viewport: { width: 1280, height: 800 } }, false);
await prueba('Celular', { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['Pixel 5'].userAgent }, true);
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK');
await b.close();
process.exit(fallas ? 1 : 0);
