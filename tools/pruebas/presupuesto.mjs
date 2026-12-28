// Prueba completa del presupuesto: el cliente lo pide desde el celular y el sistema principal lo acepta.
// Uso: node presupuesto.mjs [URL diseñador] [URL sistema principal]
// Usa SOLO las bases locales de prueba.
import { chromium, devices } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const BASE = process.argv[2] || 'http://127.0.0.1/dev/ufgest-3d/public_html/';
const ERP = process.argv[3] || 'http://127.0.0.1/dev/ufgest-3d/erp_local/public/';
const SALIDA = process.env.SALIDA || '/tmp';
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FALLA ') + m); if (!c) fallas++; };
const sql = (db, q) => execFileSync('/opt/lampp/bin/mysql', ['-u', 'root', '-N', '-B', db, '-e', q], { encoding: 'utf8' }).trim();
sql('ufg_disenador', 'DELETE FROM limites');
const sufijo = String(Date.now()).slice(-7);
const tel = '387 ' + sufijo;                       // datos únicos: el cliente no existe en el sistema principal
const cliente = 'Ana Prueba ' + sufijo, gym = 'Gym Norte ' + sufijo;

const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true });
const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['Pixel 5'].userAgent });
const page = await ctx.newPage();
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.locator('#nuevoNombre').fill(gym);
await page.locator('#formNuevo button[type=submit]').tap(); await page.waitForTimeout(600);

// Sin máquinas: avisa
await page.locator('#btnPresupuesto').tap(); await page.waitForSelector('#panelPresupuesto.show');
ok(await page.isVisible('#presMensaje') && /no hay máquinas/i.test(await page.textContent('#presMensaje')), 'sin máquinas avisa que hay que agregarlas');
await page.locator('#panelPresupuesto .btn-close').tap(); await page.waitForTimeout(400);

const agregarMaquina = async (n) => {
  await page.locator('[data-bs-target="#panelCatalogo"]').tap(); await page.waitForSelector('#panelCatalogo.show');
  await page.locator('.item-maquina').nth(n).tap(); await page.waitForTimeout(300);
  await page.locator('#btnAgregar').tap(); await page.waitForTimeout(500);
};
await agregarMaquina(0); await agregarMaquina(0); await agregarMaquina(1);
await page.locator('[data-bs-target="#panelAgregar"]').tap(); await page.waitForSelector('#panelAgregar.show');
await page.locator('[data-elemento="matafuegos"]').tap(); await page.waitForTimeout(400);
await page.locator('[data-piso-acc="agregar"]').tap(); await page.waitForTimeout(500);
await agregarMaquina(2);
const vistaAntes = await page.evaluate(() => { const s = Konva.stages[0]; return [s.x(), s.y(), s.scaleX(), s.width()]; });

await page.locator('#btnPresupuesto').tap(); await page.waitForSelector('#panelPresupuesto.show');
await page.waitForSelector('#presForm:not([hidden])', { timeout: 15000 });
const items = await page.locator('#presItems li').count();
ok(items === 3, `lista 3 máquinas distintas de los 2 pisos (${items})`);
ok((await page.locator('#presItems li').first().textContent()).includes('2×') || (await page.textContent('#presItems')).includes('2×'), 'agrupa la máquina repetida (2×)');
ok(!(await page.textContent('#presItems')).toLowerCase().includes('matafuego'), 'el matafuegos no se cotiza');
const neto = await page.textContent('#presNeto'), total0 = await page.textContent('#presTotal');
ok(neto === total0 && !(await page.isVisible('#presIva')), `sin factura: total = neto (${total0})`);
await page.locator('label[for=presFactura]').tap(); await page.waitForTimeout(900);
const total1 = await page.textContent('#presTotal');
ok(await page.isVisible('#presIva') && total1 !== total0, `con factura suma IVA: ${total1}`);
ok((await page.inputValue('#presGym')) === gym, 'propone el nombre del plano como gimnasio');
await page.screenshot({ path: SALIDA + '/pres_form.png' });

// Validación del lado del navegador
await page.locator('#presNombre').fill(cliente);
await page.locator('#presTelefono').fill('123');
await page.locator('#presEnviar').tap(); await page.waitForTimeout(300);
ok(await page.isVisible('#presError') && /teléfono/.test(await page.textContent('#presError')), 'pide un teléfono válido');
await page.locator('#presTelefono').fill(tel);
await page.locator('#presComentario').fill('Abrimos en marzo');
// Doble toque: un solo pedido
await page.locator('#presEnviar').tap(); await page.locator('#presEnviar').tap().catch(() => {});
await page.waitForSelector('#presListo:not([hidden])', { timeout: 20000 });
const numero = await page.textContent('#presNumero');
ok(/^W-\d{6}$/.test(numero), 'pedido creado: ' + numero);
ok(sql('ufg_disenador', `SELECT COUNT(*) FROM pedidos WHERE telefono='${tel}'`) === '1', 'doble toque: un solo pedido en la base');
ok((await page.textContent('#presListoTotal')) === total1, 'el total confirmado coincide con el mostrado');
const wa = await page.getAttribute('#presWhatsapp', 'href');
ok(wa.startsWith('https://wa.me/5493872515438?text=') && decodeURIComponent(wa).includes(numero), 'botón de WhatsApp al número de la empresa con el número de pedido');
const vistaDespues = await page.evaluate(() => { const s = Konva.stages[0]; return [s.x(), s.y(), s.scaleX(), s.width()]; });
ok(JSON.stringify(vistaAntes) === JSON.stringify(vistaDespues), 'la vista del plano queda igual después de capturar las imágenes');
await page.screenshot({ path: SALIDA + '/pres_listo.png' });
const pdfUrl = await page.getAttribute('#presPdf', 'href');
const pdf = await (await ctx.request.get(pdfUrl)).body();
writeFileSync(SALIDA + '/pres.pdf', pdf);
const imgs = execFileSync('pdfimages', ['-list', SALIDA + '/pres.pdf'], { encoding: 'utf8' }).trim().split('\n').length - 2;
ok(pdf.subarray(0, 5).toString() === '%PDF-' && imgs === 2, `PDF con una imagen del plano por piso (${imgs})`);
// Reabrir sin cambios muestra el mismo pedido
await page.locator('#presOtro').tap(); await page.waitForTimeout(400);
await page.locator('#btnPresupuesto').tap(); await page.waitForTimeout(800);
ok(await page.isVisible('#presListo') && (await page.textContent('#presNumero')) === numero, 'si el plano no cambió, reabrir muestra el mismo pedido');
ok(!errores.length, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''));

// --- Sistema principal: bandeja ----------------------------------------------
const erp = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
erp.on('pageerror', (e) => errores.push('ERP: ' + e.message));
await erp.goto(ERP + 'login.php');
await erp.fill('input[name=email]', 'prueba@local.test'); await erp.fill('input[name=password]', 'prueba123');
await Promise.all([erp.waitForNavigation(), erp.click('button:has-text("Entrar")')]);
await erp.goto(ERP + 'disenador_pedidos.php');
ok(await erp.isVisible('h5:has-text("Pedidos web")') && await erp.isVisible(`text=${numero}`), 'el pedido aparece en Pendientes');
ok(await erp.locator('a[href*="disenador_pedidos.php"]').count() > 0, 'el menú tiene "Pedidos web"');
await erp.click(`text=${numero}`);
ok(await erp.isVisible('text=Abrimos en marzo') && await erp.isVisible('text=Con factura'), 'el detalle muestra el comentario y que pidió factura');
ok(await erp.isChecked('#modoNuevo'), 'sin clientes parecidos propone cliente nuevo');
const csrfErp = await erp.inputValue('input[name=_csrf] >> nth=0');
await erp.fill('input[name=n_cuit]', '20-12345678-9');
await Promise.all([erp.waitForNavigation(), erp.click('button:has-text("Aceptar y crear presupuesto")')]);
ok(await erp.isVisible('text=Pedido aceptado'), 'aceptado: ' + (await erp.locator('.alert').first().textContent()).trim().replace(/\s+/g, ' '));
await erp.screenshot({ path: SALIDA + '/erp_aceptado.png', fullPage: true });
const [oid, cid, uid] = sql('ufg_erp_local', `SELECT order_id, customer_id, resuelto_por FROM disenador_pedidos WHERE numero_web='${numero}'`).split('\t');
const o = sql('ufg_erp_local', `SELECT o.estado, o.created_by, o.incluye_iva, o.total_neto, o.saldo, (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id), o.observaciones LIKE '%[Diseñador web]%${numero}%' FROM orders o WHERE o.id=${oid}`).split('\t');
const usuario = sql('ufg_erp_local', "SELECT id FROM users WHERE email='prueba@local.test'");
ok(o[0] === 'PRESUPUESTO' && o[1] === usuario && uid === usuario, `presupuesto #${oid} en estado PRESUPUESTO, created_by = usuario que aceptó`);
ok(o[2] === '1' && o[5] === '3' && o[6] === '1', 'con IVA, 3 renglones y la marca del diseñador en observaciones');
const tot = Number(total1.replace(/[^\d,]/g, '').replace(',', '.'));
ok(Math.abs(Number(o[4]) - tot) < 0.01, `saldo del presupuesto = total que vio el cliente (${o[4]})`);
ok(sql('ufg_erp_local', `SELECT CONCAT(nombre,'|',telefono,'|',cuit_dni) FROM customers WHERE id=${cid}`) === `${cliente}|${tel}|20-12345678-9`, 'cliente nuevo creado con los datos');
await erp.click('text=Abrir presupuesto');
ok(erp.url().includes('pedido_editar.php?order_id=' + oid), 'el enlace abre el presupuesto en el sistema principal');

// Segundo pedido del mismo cliente → aparece como parecido; tercero → se rechaza
await page.locator('#presOtro').tap(); await page.waitForTimeout(300);
await agregarMaquina(0);
await page.locator('#btnPresupuesto').tap(); await page.waitForSelector('#presForm:not([hidden])', { timeout: 15000 });
ok((await page.inputValue('#presTelefono')) === tel, 'recuerda los datos de contacto');
await page.locator('#presEnviar').tap(); await page.waitForSelector('#presListo:not([hidden])', { timeout: 20000 });
const numero2 = await page.textContent('#presNumero');
ok(numero2 !== numero, 'plano cambiado → pedido nuevo ' + numero2);
await erp.goto(ERP + 'disenador_pedidos.php'); await erp.click(`text=${numero2}`);
ok(await erp.locator(`input[name=customer_id][value="${cid}"]`).count() === 1, 'propone el cliente existente (mismo teléfono)');
await erp.check(`input[name=customer_id][value="${cid}"]`);
ok(await erp.isChecked('#modoExistente'), 'al marcarlo elige "cliente existente"');
await Promise.all([erp.waitForNavigation(), erp.click('button:has-text("Aceptar y crear presupuesto")')]);
const cid2 = sql('ufg_erp_local', `SELECT customer_id FROM disenador_pedidos WHERE numero_web='${numero2}'`);
ok(cid2 === cid && sql('ufg_erp_local', `SELECT COUNT(*) FROM customers WHERE telefono='${tel}'`) === '1', 'segundo presupuesto al mismo cliente, sin duplicarlo');

await page.locator('#presOtro').tap(); await page.waitForTimeout(300);
await agregarMaquina(1);
await page.locator('#btnPresupuesto').tap(); await page.waitForSelector('#presForm:not([hidden])', { timeout: 15000 });
await page.locator('#presEnviar').tap(); await page.waitForSelector('#presListo:not([hidden])', { timeout: 20000 });
const numero3 = await page.textContent('#presNumero');
await erp.goto(ERP + 'disenador_pedidos.php'); await erp.click(`text=${numero3}`);
await erp.fill('input[name=motivo]', 'Duplicado');
erp.once('dialog', (d) => d.accept());
await Promise.all([erp.waitForNavigation(), erp.click('button:has-text("Rechazar")')]);
ok(sql('ufg_erp_local', `SELECT CONCAT(estado,'|',motivo,'|',IFNULL(order_id,'-')) FROM disenador_pedidos WHERE numero_web='${numero3}'`) === 'RECHAZADO|Duplicado|-', 'rechazado con motivo y sin crear presupuesto');
// Un POST repetido sobre un pedido ya resuelto no crea otro presupuesto
const antes = sql('ufg_erp_local', 'SELECT COUNT(*) FROM orders');
await erp.goto(ERP + 'disenador_pedidos.php?estado=ACEPTADO');
ok(await erp.isVisible(`text=${numero}`) && await erp.isVisible(`text=${numero2}`), 'la pestaña Aceptados los lista');
const id1 = sql('ufg_erp_local', `SELECT id FROM disenador_pedidos WHERE numero_web='${numero}'`);
await erp.goto(ERP + `disenador_pedidos.php?id=${id1}`);
ok(!(await erp.isVisible('button:has-text("Aceptar y crear presupuesto")')), 'un pedido aceptado ya no muestra el botón de aceptar');
// Reenvío del formulario (p. ej. "atrás" + reenviar): lo frena el servidor
await erp.evaluate(({ id, cid, c }) => {
  const f = document.createElement('form'); f.method = 'post'; f.action = 'disenador_pedidos.php';

  for (const [k, v] of Object.entries({ _csrf: c, action: 'aceptar', pedido_id: id, cliente_modo: 'existente', customer_id: cid })) {
    const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.append(i);
  }
  document.body.append(f); f.submit();
}, { id: id1, cid, c: csrfErp });
await erp.waitForLoadState('load');
ok(/ya fue aceptado/.test(await erp.locator('.alert-danger').first().textContent().catch(() => '')), 'aceptar dos veces el mismo pedido: lo rechaza ("ya fue aceptado")');
ok(sql('ufg_erp_local', 'SELECT COUNT(*) FROM orders') === antes, 'no se crearon presupuestos de más');
ok(!errores.length, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''));

await b.close();
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO OK');
process.exit(fallas ? 1 : 0);
