// Prueba de la vista 3D (WebGL por software en Chrome sin pantalla).
// Uso: node vista3d.mjs [URL]   (CAPTURAS=/carpeta para guardar capturas)
import { chromium, devices } from 'playwright-core';
const BASE = process.argv[2] || 'http://127.0.0.1/dev/ufgest-3d/public_html/';
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FALLA ') + m); if (!c) fallas++; };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function prueba(nombre, opciones, celular) {
  console.log('--- ' + nombre);
  const ctx = await b.newContext(opciones);
  const page = await ctx.newPage();
  const errores = [], pedidos = [];
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  page.on('request', (r) => pedidos.push(r.url()));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('#modalNuevo.show');
  await page.locator('#formNuevo button[type=submit]').click();
  await page.waitForTimeout(500);
  const tocar = (sel) => (celular ? page.locator(sel).tap() : page.locator(sel).click());
  async function agregar(sel) {
    await tocar('[data-bs-target="#panelAgregar"]'); await page.waitForSelector('#panelAgregar.show');
    await tocar(sel); await page.waitForTimeout(400);
  }
  ok(!pedidos.some((u) => u.includes('three')), 'el motor 3D no se descarga al abrir la app (carga diferida)');

  // Contenido: máquina con foto, máquina sin medidas, puerta, ventana, espejo, escaleras, baño, matafuegos, columna, 2 pisos.
  for (const id of [125, null]) {
    await tocar('[data-bs-target="#panelCatalogo"]'); await page.waitForSelector('#panelCatalogo.show');
    const item = id ? `.item-maquina[data-id="${id}"]` : '.item-maquina >> nth=1';
    await page.locator(item).scrollIntoViewIfNeeded(); await tocar(item); await page.waitForTimeout(300);
    await tocar('#btnAgregar'); await page.waitForTimeout(400);
  }
  for (const s of ['[data-agregar="puerta"]', '[data-agregar="ventana"]', '[data-agregar="espejo"]', '[data-agregar="columna"]',
    '[data-elemento="escalera_recta"]', '[data-elemento="escalera_caracol"]', '[data-elemento="bano"]', '[data-elemento="matafuegos"]']) await agregar(s);
  await tocar('[data-piso-acc="agregar"]'); await page.waitForTimeout(400);
  await tocar('.chip-piso[data-piso="0"]'); await page.waitForTimeout(300);

  // Abrir 3D
  await tocar('#btn3D');
  await page.waitForFunction(() => document.getElementById('carga3D').hidden && !document.getElementById('vista3d').hidden, null, { timeout: 30000 });
  ok(pedidos.some((u) => u.includes('three.module.min.js')), 'al tocar "3D" se descarga el motor');
  ok(await page.isHidden('#error3D'), 'sin mensaje de error (WebGL disponible)');
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => {
    const c = document.querySelector('#lienzo3D canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    return { w: c.width, h: c.height, cssW: c.clientWidth, dpr: devicePixelRatio, gl: !!gl };
  });
  ok(info.cssW > 300 && info.w <= Math.ceil(info.cssW * Math.min(info.dpr, 1.5)) + 1, `lienzo 3D a pantalla completa, resolución limitada (${info.w}px para ${info.cssW}px CSS, dpr ${info.dpr})`);
  const capturaVacia = await page.locator('#lienzo3D').screenshot();
  ok(capturaVacia.length > 15000, `la escena se dibuja (captura de ${Math.round(capturaVacia.length / 1024)} KB)`);
  await page.waitForFunction(() => document.getElementById('fotos3D').hidden, null, { timeout: 10000 }).catch(() => {});
  ok(await page.isHidden('#fotos3D'), 'la foto de la máquina se cargó');
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/3d_${celular ? 'celular' : 'pc'}.png` });

  // Tocar la máquina con foto → muestra su nombre

  await tocar('#btnArriba3D'); await page.waitForTimeout(500);
  // Desde arriba se busca la máquina tocando puntos de una grilla hasta que aparezca su nombre.
  const r = await page.locator('#lienzo3D').boundingBox();
  let visto = '';
  for (let gy = 0.15; gy <= 0.9 && !visto.includes('APERTURA'); gy += 0.05) {
    for (let gx = 0.1; gx <= 0.9 && !visto.includes('APERTURA'); gx += 0.05) {
      if (celular) await page.touchscreen.tap(r.x + r.width * gx, r.y + r.height * gy); else await page.mouse.click(r.x + r.width * gx, r.y + r.height * gy);
      visto = (await page.locator('#avisoFlotante').isVisible()) ? await page.textContent('#avisoFlotante') : '';
    }
  }
  ok(visto.includes('APERTURA POSTERIOR'), `tocar una máquina muestra su nombre (“${visto}”)`);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/3d_arriba_${celular ? 'celular' : 'pc'}.png` });

  // Paredes bajas y todos los pisos
  await tocar('#btnEncuadrar3D'); await page.waitForTimeout(300);
  await tocar('#btnParedes3D'); await page.waitForTimeout(400);
  ok((await page.getAttribute('#btnParedes3D', 'aria-pressed')) === 'true', 'botón de paredes bajas');
  ok(await page.isVisible('#selPisos3D'), 'con dos pisos aparece el selector de pisos');
  await page.selectOption('#selPisos3D', 'todos'); await page.waitForTimeout(500);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/3d_todos_${celular ? 'celular' : 'pc'}.png` });

  // Gestos: arrastrar no debe mover la página ni dar errores
  if (celular) {
    const cdp = await ctx.newCDPSession(page);
    const t = (pts, type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    await t([[cx, cy]], 'touchStart'); for (let i = 1; i <= 8; i++) await t([[cx + i * 10, cy]], 'touchMove'); await t([], 'touchEnd');
    await t([[cx - 30, cy], [cx + 30, cy]], 'touchStart'); for (let i = 1; i <= 8; i++) await t([[cx - 30 - i * 8, cy], [cx + 30 + i * 8, cy]], 'touchMove'); await t([], 'touchEnd');
  } else {
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.down(); await page.mouse.move(r.x + r.width / 2 + 120, r.y + r.height / 2 + 30, { steps: 8 }); await page.mouse.up();
    await page.mouse.wheel(0, -300);
  }
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => window.scrollY === 0 && document.documentElement.scrollLeft === 0), 'girar y acercar no mueven la página');

  // Volver al plano y reabrir (rearma la escena)
  await tocar('#btnCerrar3D'); await page.waitForTimeout(300);
  ok(await page.isHidden('#vista3d'), 'botón "Plano" vuelve al 2D');
  await tocar('#btn3D');
  await page.waitForFunction(() => document.getElementById('carga3D').hidden, null, { timeout: 15000 });
  ok(await page.isVisible('#vista3d') && await page.isHidden('#error3D'), 'se puede volver a abrir');
  await tocar('#btnCerrar3D');
  ok(errores.length === 0, 'sin errores de JavaScript ' + errores.join(' | '));
  await ctx.close();
}

// Equipo sin WebGL: debe avisar y no romperse.
{
  console.log('--- Sin WebGL');
  const ctx = await b.newContext({ viewport: { width: 360, height: 740 } });
  await ctx.addInitScript(() => { HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, { apply: (f, t, a) => (/webgl/.test(a[0]) ? null : Reflect.apply(f, t, a)) }); });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.locator('#formNuevo button[type=submit]').click(); await page.waitForTimeout(400);
  await page.locator('#btn3D').click(); await page.waitForTimeout(400);
  ok(await page.isVisible('#error3D') && (await page.textContent('#textoError3D')).includes('WebGL'), 'muestra el aviso de WebGL');
  await page.locator('#btnError3D').click();
  ok(await page.isHidden('#vista3d'), 'y vuelve al plano');
  await ctx.close();
}
await prueba('Computadora', { viewport: { width: 1280, height: 800 } }, false);
await prueba('Celular', { viewport: { width: 360, height: 740 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: devices['Pixel 5'].userAgent }, true);
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK');
await b.close();
process.exit(fallas ? 1 : 0);
