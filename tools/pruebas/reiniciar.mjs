// Prueba del botón "Reiniciar este plano". Uso: node reiniciar.mjs [URL]
import { chromium, devices } from 'playwright-core';
const BASE = process.argv[2] || 'http://127.0.0.1/dev/ufgest-3d/public_html/';
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FALLA ') + m); if (!c) fallas++; };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true });
const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['Pixel 5'].userAgent });
const page = await ctx.newPage();
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.locator('#nuevoNombre').fill('Gym Prueba');
await page.locator('#formNuevo button[type=submit]').tap(); await page.waitForTimeout(600);
const docu = () => page.evaluate(() => { const k = JSON.parse(localStorage.getItem('ufg.plano.actual')); return JSON.parse(localStorage.getItem('ufg.plano.' + k)); });
// Contenido: escalera, máquina y un segundo piso
await page.locator('[data-bs-target="#panelAgregar"]').tap(); await page.waitForSelector('#panelAgregar.show');
await page.locator('[data-elemento="escalera_recta"]').tap(); await page.waitForTimeout(400);
await page.locator('[data-bs-target="#panelCatalogo"]').tap(); await page.waitForSelector('#panelCatalogo.show');
await page.locator('.item-maquina').first().tap(); await page.waitForTimeout(300); await page.locator('#btnAgregar').tap(); await page.waitForTimeout(500);
await page.locator('[data-piso-acc="agregar"]').tap(); await page.waitForTimeout(500);
await page.waitForFunction(() => document.getElementById('estadoGuardado').textContent === 'Guardado', null, { timeout: 10000 }).catch(() => {});
const antes = await docu();
ok(antes.datos.pisos.length === 2 && antes.token, 'plano con 2 pisos, máquina y escalera, guardado en el servidor');

await page.locator('#btnMenu').tap(); await page.waitForSelector('#panelMenu.show');
await page.locator('#btnReiniciar').tap(); await page.waitForSelector('#modalNuevo.show'); await page.waitForTimeout(300);
ok((await page.textContent('#tituloNuevo')) === 'Reiniciar el plano' && await page.isVisible('#avisoReiniciar'), 'se abre el formulario en modo "Reiniciar" con la advertencia');
ok((await page.inputValue('#nuevoAncho')) === '10' && (await page.inputValue('#nuevoLargo')) === '8' && (await page.inputValue('#nuevoNombre')) === 'Gym Prueba',
  'propone las medidas y el nombre actuales');
await page.locator('#nuevoAncho').fill('12');
await page.locator('#formNuevo button[type=submit]').tap(); await page.waitForTimeout(600);
const d = await docu();
const p = d.datos.pisos;
ok(p.length === 1 && p[0].maquinas.length === 0 && p[0].elementos.length === 0 && p[0].salon.puntos[1][0] === 1200, 'queda un solo piso vacío de 12 × 8 m');
ok(d.token === antes.token && d.nombre === 'Gym Prueba', 'mismo plano: conserva el enlace y el nombre');
ok((await page.locator('.chip-piso.activo').textContent()).includes('Planta baja'), 'vuelve a la planta baja');
await page.locator('#btnDeshacer').tap(); await page.waitForTimeout(400);
const u = (await docu()).datos.pisos;
ok(u.length === 2 && u[0].maquinas.length === 1 && u[0].elementos.length === 1, 'deshacer recupera todo lo anterior');
// El formulario de "Nuevo plano" vuelve a su texto normal
await page.locator('#btnMenu').tap(); await page.waitForSelector('#panelMenu.show');
await page.locator('#btnNuevoPlano').tap(); await page.waitForSelector('#modalNuevo.show'); await page.waitForTimeout(300);
ok((await page.textContent('#tituloNuevo')) === 'Empezá tu plano' && !(await page.isVisible('#avisoReiniciar')), '"Nuevo plano" sigue funcionando como antes');
if (process.env.CAPTURAS) {
  await page.locator('#cerrarNuevo').tap(); await page.waitForTimeout(400);
  await page.locator('#btnMenu').tap(); await page.waitForSelector('#panelMenu.show'); await page.locator('#btnReiniciar').tap(); await page.waitForTimeout(600);
  await page.screenshot({ path: process.env.CAPTURAS + '/reiniciar.png' });
}
ok(errores.length === 0, 'sin errores de JavaScript ' + errores.join(' | '));
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK');
await b.close();
process.exit(fallas ? 1 : 0);
