// Prueba: el catálogo del diseñador refleja en vivo los cambios del sistema principal,
// también en una pestaña que ya estaba abierta. Uso: node catalogo_vivo.mjs [URL]
// Usa SOLO la base local de prueba (ufg_erp_local) y deja todo como estaba.
import { chromium, devices } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const BASE = process.argv[2] || 'http://127.0.0.1/dev/ufgest-3d/public_html/';
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FALLA ') + m); if (!c) fallas++; };
const sql = (q) => execFileSync('/opt/lampp/bin/mysql', ['-u', 'root', '-N', '-B', 'ufg_erp_local', '-e', q], { encoding: 'utf8' }).trim();
const syncToken = execFileSync('/opt/lampp/bin/php', ['-r', "echo (require '/opt/lampp/htdocs/dev/ufgest-3d/app/config.php')['sync_token'];"], { encoding: 'utf8' });
const sincronizar = () => fetch(BASE + 'api/sync', { method: 'POST', headers: { 'X-Sync-Token': syncToken } }).then((r) => r.json());
execFileSync('/opt/lampp/bin/mysql', ['-u', 'root', 'ufg_disenador', '-e', 'DELETE FROM limites']);

// La máquina sin medidas que queda primera en la lista
const [id, precio] = sql("SELECT p.id, p.precio_std FROM products p LEFT JOIN product_medidas m ON m.product_id=p.id WHERE p.tipo='PT' AND p.activo=1 AND m.ancho_cm IS NULL ORDER BY p.nombre LIMIT 1").split('\t');
const teniaFila = sql(`SELECT COUNT(*) FROM product_medidas WHERE product_id=${id}`) === '1';
const restaurar = () => {
  sql(`UPDATE products SET precio_std=${precio} WHERE id=${id}`);
  sql(teniaFila ? `UPDATE product_medidas SET ancho_cm=NULL, largo_cm=NULL WHERE product_id=${id}` : `DELETE FROM product_medidas WHERE product_id=${id}`);
};
await sincronizar();

const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true });
const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['Pixel 5'].userAgent });
const page = await ctx.newPage();
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
await page.clock.install();
try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.locator('#nuevoNombre').fill('Gym vivo');
  await page.locator('#formNuevo button[type=submit]').tap(); await page.waitForTimeout(600);
  await page.locator('[data-bs-target="#panelCatalogo"]').tap(); await page.waitForSelector('#panelCatalogo.show');
  const precioEn = () => page.locator(`.item-maquina[data-id="${id}"]`).textContent();
  const antes = await precioEn();
  await page.locator(`.item-maquina[data-id="${id}"]`).tap(); await page.waitForTimeout(300);
  await page.locator('#btnAgregar').tap(); await page.waitForTimeout(500);
  const avisoPend = () => page.evaluate(() => document.getElementById('listaAvisos').textContent);
  await page.locator('#btnAvisos').tap().catch(() => {}); await page.waitForTimeout(300);
  ok(/medidas/i.test(await avisoPend()), 'al principio la máquina tiene las medidas pendientes');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // Cambia en el sistema principal: precio y medidas
  sql(`UPDATE products SET precio_std=precio_std+12345 WHERE id=${id}`);
  sql(teniaFila ? `UPDATE product_medidas SET ancho_cm=120, largo_cm=200 WHERE product_id=${id}`
                : `INSERT INTO product_medidas (product_id, ancho_cm, largo_cm) VALUES (${id}, 120, 200)`);
  const s = await sincronizar();
  ok(s.ok, '"Actualizar ya en el diseñador" responde OK');
  // La pestaña abierta se entera sola a los 3 minutos
  await page.clock.fastForward('03:05'); await page.waitForTimeout(1500);
  await page.locator('[data-bs-target="#panelCatalogo"]').tap(); await page.waitForSelector('#panelCatalogo.show');
  const despues = await precioEn();
  ok(despues !== antes && despues.replace(/\D/g, '').includes(String(Math.round(+precio + 12345))), `la lista abierta muestra el precio nuevo sin recargar la página (${despues.match(/\$\s?[\d.]+/)?.[0]})`);
  ok(/120\s*×\s*200/.test(despues), 'y las medidas nuevas');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const avisos = await avisoPend();
  ok(!/medidas pendientes/i.test(avisos), 'el plano dejó de avisar "medidas pendientes"');
  const tam = await page.evaluate(() => { const r = Konva.stages[0].findOne('.maquina')?.getClientRect({ skipStroke: true }); return r && Math.round(r.width / Konva.stages[0].scaleX()); });
  // El bloque incluye el espacio de uso (60 cm por lado): 120 + 2 × 60 = 240 (antes 100 + 120 = 220).
  ok(tam >= 235 && tam <= 245, `la máquina se dibuja con el ancho nuevo (${tam} cm con el espacio de uso)`);
  ok(!errores.length, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''));
} finally {
  restaurar();
  await sincronizar();
  await b.close();
}
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO OK');
process.exit(fallas ? 1 : 0);
