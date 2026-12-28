// Prueba del modo paredes con mouse (computadora) y con el dedo (celular).
// Uso: npm install && node paredes.mjs [URL]  — necesita Google Chrome instalado.
import { chromium, devices } from 'playwright-core';
const BASE = process.argv[2] || 'http://127.0.0.1/dev/ufgest-3d/public_html/';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FALLA ') + m); if (!c) fallas++; };
const b = await chromium.launch({ executablePath: CHROME, headless: true });

async function prueba(nombre, opciones, usarDedo) {
  console.log('--- ' + nombre);
  const ctx = await b.newContext(opciones);
  const page = await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('#modalNuevo.show');
  await page.locator('#formNuevo button[type=submit]').click();
  await page.waitForTimeout(600);

  const pts = () => page.evaluate(() => { const k = JSON.parse(localStorage.getItem('ufg.plano.actual')); return JSON.parse(localStorage.getItem('ufg.plano.' + k)).datos.pisos[0].salon.puntos; });
  const vista = () => page.evaluate(() => ({ x: Konva.stages[0].x(), y: Konva.stages[0].y() }));
  const escala = () => page.evaluate(() => Konva.stages[0].scaleX());
  /** Punto del mundo (cm) → píxeles de la página. */
  const enPantalla = (x, y) => page.evaluate(([x, y]) => {
    const st = Konva.stages[0], c = document.getElementById('lienzo').getBoundingClientRect();
    return { x: x * st.scaleX() + st.x() + c.left, y: y * st.scaleY() + st.y() + c.top };
  }, [x, y]);
  const toque = (pts, type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  async function arrastrar(p, dx, dy) {
    if (usarDedo) {
      await toque([[p.x, p.y]], 'touchStart');
      for (let i = 1; i <= 10; i++) { await toque([[p.x + (dx * i) / 10, p.y + (dy * i) / 10]], 'touchMove'); await page.waitForTimeout(16); }
      await toque([], 'touchEnd');
    } else {
      await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + dx, p.y + dy, { steps: 10 }); await page.mouse.up();
    }
    await page.waitForTimeout(300);
  }
  async function tocar(p) {
    if (usarDedo) { await toque([[p.x, p.y]], 'touchStart'); await toque([], 'touchEnd'); } else await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(80);
  }

  // Forma en L con un botón.
  await page.locator('[data-bs-target="#panelSalon"]').click();
  await page.waitForSelector('#panelSalon.show');
  await page.locator('#btnFormaL').click();
  await page.waitForTimeout(700);
  let p = await pts();
  ok(JSON.stringify(p) === JSON.stringify([[0, 0], [1000, 0], [1000, 400], [500, 400], [500, 800], [0, 800]]), 'botón "Forma en L" arma la L de 10 × 8 m');
  ok(await page.isVisible('#bannerParedes'), 'queda en modo de edición de paredes');
  const s = await escala(), v0 = await vista();
  const iguales = (a, b) => a.x === b.x && a.y === b.y;

  // Pared del recorte (500,400)-(500,800): se agarra 10 px afuera de la línea, a un tercio.
  let q = await enPantalla(500, 520); // fuera de las zonas de las esquinas
  await arrastrar({ x: q.x + 10, y: q.y }, -100 * s, 37);
  p = await pts();
  ok(p[3][0] === 400 && p[4][0] === 400 && p[3][1] === 400 && p[4][1] === 800, `pared agarrada 10 px al costado se corre en paralelo 100 cm (${JSON.stringify([p[3], p[4]])})`);
  ok(iguales(await vista(), v0), 'arrastrar la pared no mueve la pantalla');

  // "+" de la pared de arriba (en el medio, sobre el muro), agarrado 14 px corrido: la esquina sigue al puntero.
  q = await enPantalla(500, -10);
  await arrastrar({ x: q.x + 14, y: q.y - 6 }, 0, 60 * s);
  p = await pts();
  ok(p.length === 7 && p[1][0] === 500 && p[1][1] === 60, `arrastrar el + crea una esquina que sigue al puntero (${JSON.stringify(p[1])})`);
  ok(iguales(await vista(), v0), 'arrastrar el + no mueve la pantalla');
  ok(await page.isVisible('#btnBorrarEsquina'), 'la esquina nueva queda seleccionada');
  await page.locator('#btnBorrarEsquina').click();
  await page.waitForTimeout(300);
  ok((await pts()).length === 6, 'botón "Borrar esquina"');

  // Esquina (1000,400) agarrada 18 px corrida en diagonal.
  q = await enPantalla(1000, 400);
  await arrastrar({ x: q.x + 13, y: q.y - 12 }, 50 * s, 0);
  p = await pts();
  ok(p[2][0] === 1050 && p[2][1] === 400, `esquina agarrada 18 px corrida se mueve (${JSON.stringify(p[2])})`);
  ok(iguales(await vista(), v0), 'mover la esquina no mueve la pantalla');

  // Imán: una esquina soltada cerca de la línea de su vecina queda alineada.
  q = await enPantalla(1050, 400);
  await arrastrar(q, -45 * s, 0); // queda en 1005 → se alinea con (1000,0)
  p = await pts();
  ok(p[2][0] === 1000, `imán: la esquina se alinea con la vecina (${JSON.stringify(p[2])})`);

  // Un toque en el + agrega la esquina en el medio.
  q = await enPantalla(500, -10);
  await tocar(q); await page.waitForTimeout(400);
  p = await pts();
  ok(p.length === 7 && p[1][0] === 500 && p[1][1] === 0, 'un toque en el + agrega una esquina en el medio');

  // Soltar una esquina encima de la vecina la borra.
  q = await enPantalla(500, 0);
  await arrastrar(q, -250 * s, 0); // la lleva a (250,0): todavía no
  await arrastrar(await enPantalla(250, 0), -250 * s, 0); // encima de (0,0)
  ok((await pts()).length === 6, 'soltar una esquina sobre la vecina la borra');

  // Doble toque sobre una pared agrega una esquina en ese lugar.
  q = await enPantalla(0, 300);
  await tocar({ x: q.x - 5, y: q.y }); await tocar({ x: q.x - 5, y: q.y }); await page.waitForTimeout(400);
  p = await pts();
  ok(p.length === 7 && JSON.stringify(p).includes('[0,300]'), `doble toque en la pared agrega una esquina ahí (${JSON.stringify(p)})`);

  // Arrastrar en el piso, lejos de todo, mueve la vista.
  q = await enPantalla(250, 200);
  await arrastrar(q, 40, 30);
  const v3 = await vista();
  ok(Math.abs(v3.x - v0.x - 40) < 1 && Math.abs(v3.y - v0.y - 30) < 1, 'arrastrar el piso mueve la vista');

  // Dos dedos: zoom sin tocar las paredes.
  if (usarDedo) {
    const antes = JSON.stringify(await pts()), s0 = await escala();
    const c = await enPantalla(500, 0); // empieza encima de una pared
    await toque([[c.x - 20, c.y], [c.x + 20, c.y]], 'touchStart');
    for (let i = 1; i <= 8; i++) { await toque([[c.x - 20 - i * 8, c.y], [c.x + 20 + i * 8, c.y]], 'touchMove'); await page.waitForTimeout(16); }
    await toque([], 'touchEnd'); await page.waitForTimeout(300);
    ok((await escala()) > s0 * 1.5 && JSON.stringify(await pts()) === antes, 'pellizco con dos dedos hace zoom y no toca las paredes');
  }

  // Deshacer.
  const n = (await pts()).length;
  await page.locator('#btnParedesListo').click();
  await page.locator('#btnDeshacer').click();
  ok((await pts()).length === n - 1, 'deshacer');

  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/paredes_${usarDedo ? 'celular' : 'pc'}.png` });
  ok(errores.length === 0, 'sin errores de JavaScript ' + errores.join(' | '));
  await ctx.close();
}

await prueba('Computadora con mouse', { viewport: { width: 1280, height: 800 } }, false);
await prueba('Computadora con pantalla escalada (125 %)', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.25 }, false);
await prueba('Celular con el dedo', { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['Pixel 5'].userAgent }, true);
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK');
await b.close();
process.exit(fallas ? 1 : 0);
