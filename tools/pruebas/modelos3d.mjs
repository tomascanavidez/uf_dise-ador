// Prueba de modelos 3D (.glb): se suben en el sistema principal y el diseñador los muestra en 3D.
// Uso: node modelos3d.mjs [URL diseñador] [URL sistema principal]   (CAPTURAS=/carpeta)
// Usa SOLO las bases locales de prueba y deja las medidas como estaban.
import { chromium, devices } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const BASE = process.argv[2] || 'http://127.0.0.1/dev/ufgest-3d/public_html/';
const ERP = process.argv[3] || 'http://127.0.0.1/dev/ufgest-3d/erp_local/public/';
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FALLA ') + m); if (!c) fallas++; };
const sql = (q) => execFileSync('/opt/lampp/bin/mysql', ['-u', 'root', '-N', '-B', 'ufg_erp_local', '-e', q], { encoding: 'utf8' }).trim();
const syncToken = execFileSync('/opt/lampp/bin/php', ['-r', "echo (require '/opt/lampp/htdocs/dev/ufgest-3d/app/config.php')['sync_token'];"], { encoding: 'utf8' });
const sincronizar = () => fetch(BASE + 'api/sync', { method: 'POST', headers: { 'X-Sync-Token': syncToken } }).then((r) => r.json());
execFileSync('/opt/lampp/bin/mysql', ['-u', 'root', 'ufg_disenador', '-e', 'DELETE FROM limites']);
const dir = mkdtempSync(join(tmpdir(), 'glb-'));
execFileSync('python3', [join(dirname(fileURLToPath(import.meta.url)), 'generar_glb.py'), dir]);

// Dos máquinas sin modelo: A con medidas (100 × 200 × 180), B sin medidas.
const [A, B] = sql("SELECT p.id FROM products p LEFT JOIN product_medidas m ON m.product_id=p.id WHERE p.tipo='PT' AND p.activo=1 AND m.modelo_archivo IS NULL ORDER BY p.nombre LIMIT 2").split('\n');
const copia = sql(`SELECT CONCAT_WS('|', product_id, IFNULL(ancho_cm,'N'), IFNULL(largo_cm,'N'), IFNULL(alto_cm,'N'), IFNULL(espacio_uso_cm,'N'), IFNULL(categoria,'N'), IFNULL(foto_archivo,'N')) FROM product_medidas WHERE product_id IN (${A},${B})`);
const [codA, codB] = [A, B].map((i) => sql(`SELECT codigo FROM products WHERE id=${i}`));
const nombreA = sql(`SELECT nombre FROM products WHERE id=${A}`);
const v = (x) => (x === 'N' ? 'NULL' : `'${x}'`);
const restaurar = () => {
  sql(`DELETE FROM product_medidas WHERE product_id IN (${A},${B})`);
  for (const l of copia.split('\n').filter(Boolean)) {
    const [p, an, la, al, es, ca, fo] = l.split('|');
    sql(`INSERT INTO product_medidas (product_id, ancho_cm, largo_cm, alto_cm, espacio_uso_cm, categoria, foto_archivo) VALUES (${p},${v(an)},${v(la)},${v(al)},${v(es)},${v(ca)},${v(fo)})`);
  }
};
sql(`UPDATE product_medidas SET ancho_cm=NULL, largo_cm=NULL, alto_cm=NULL WHERE product_id=${B}`);

const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  // --- Sistema principal: subir los modelos ---------------------------------------
  const erp = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  await erp.goto(ERP + 'login.php');
  await erp.fill('input[name=email]', 'prueba@local.test'); await erp.fill('input[name=password]', 'prueba123');
  await Promise.all([erp.waitForNavigation(), erp.click('button:has-text("Entrar")')]);
  const subir = async (codigo, archivo, medidas) => {
    await erp.goto(ERP + 'disenador_maquinas.php?q=' + encodeURIComponent(codigo));
    const f = erp.locator('form:has(input[name=modelo])').first();
    if (medidas) { await f.locator('input[name=ancho_cm]').fill(medidas[0]); await f.locator('input[name=largo_cm]').fill(medidas[1]); await f.locator('input[name=alto_cm]').fill(medidas[2]); }
    await f.locator('input[name=modelo]').setInputFiles(join(dir, archivo));
    await Promise.all([erp.waitForNavigation(), f.locator('button:has-text("Guardar medidas")').click()]);
    return (await erp.locator('.alert').first().textContent().catch(() => '')).trim().replace(/\s+/g, ' ');
  };
  let r = await subir(codA, 'draco.glb', ['100', '200', '180']);
  ok(/Draco/.test(r) && sql(`SELECT IFNULL((SELECT modelo_archivo FROM product_medidas WHERE product_id=${A}),'-')`) === '-', 'rechaza un modelo con compresión Draco: ' + r);
  r = await subir(codA, 'externo.glb', ['100', '200', '180']);
  ok(/archivos aparte/.test(r), 'rechaza un modelo con archivos aparte: ' + r);
  r = await subir(codA, 'no_glb.glb', ['100', '200', '180']);
  ok(/no es un modelo/.test(r), 'rechaza un archivo que no es .glb: ' + r);
  r = await subir(codA, 'maquina.glb', ['100', '200', '180']);
  const modeloA = sql(`SELECT IFNULL((SELECT modelo_archivo FROM product_medidas WHERE product_id=${A}),'-')`);
  ok(/Medidas guardadas/.test(r) && /^modelo-\d+-[a-f0-9]{12}\.glb$/.test(modeloA), 'acepta un .glb válido: ' + modeloA);
  ok(await erp.locator(`#m${A} .badge:has-text("3D")`).count() === 1, 'el listado marca la máquina con "3D"');
  ok(await erp.locator(`#m${A} a:has-text("Bajar el actual")`).count() === 1, 'se puede bajar el modelo actual');
  r = await subir(codB, 'maquina_cm.glb', null);
  ok(/Medidas guardadas/.test(r), 'B: modelo en centímetros aceptado (sin medidas cargadas)');
  await erp.goto(ERP + 'disenador_maquinas.php?f=con_modelo');
  ok(await erp.locator(`#m${A}`).count() === 1 && await erp.locator(`#m${B}`).count() === 1, 'el filtro "Con modelo 3D" las lista');
  ok((await sincronizar()).ok, 'el diseñador toma los modelos nuevos');

  // --- Diseñador: vista 3D en el celular ----------------------------------------
  const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['Pixel 5'].userAgent });
  const page = await ctx.newPage();
  const errores = [], pedidos = [];
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  page.on('request', (q) => pedidos.push(q.url()));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.locator('#formNuevo button[type=submit]').tap(); await page.waitForTimeout(500);
  for (const id of [A, B]) {
    await page.locator('[data-bs-target="#panelCatalogo"]').tap(); await page.waitForSelector('#panelCatalogo.show');
    const it = page.locator(`.item-maquina[data-id="${id}"]`);
    await it.scrollIntoViewIfNeeded(); await it.tap(); await page.waitForTimeout(300);
    await page.locator('#btnAgregar').tap(); await page.waitForTimeout(400);
  }
  ok(!pedidos.some((u) => u.includes('GLTFLoader')), 'el cargador de modelos no se baja en el 2D');
  await page.locator('#btn3D').tap();
  await page.waitForFunction(() => document.getElementById('lienzo3D').vista?.info().modelos.length === 2, null, { timeout: 30000 }).catch(() => {});
  const info = await page.evaluate(() => document.getElementById('lienzo3D').vista.info());
  ok(info.modelos.length === 2, `las dos máquinas se ven con su modelo (${info.modelos.length})`);
  ok(pedidos.filter((u) => u.includes('GLTFLoader.js')).length === 1, 'el cargador se baja una sola vez, al abrir el 3D');
  const ma = info.modelos.find((m) => m.nombre.startsWith(nombreA)), mb = info.modelos.find((m) => m !== ma);
  // Modelo 0,80 × 1,60 × 1,428 m (con la placa); medidas 100 × 200 × 180 → escala 1,125 (limita el alto).
  const cerca = (a, e) => Math.abs(a - e) <= 2;
  ok(ma && cerca(ma.tam[0], 90) && cerca(ma.tam[1], 180) && cerca(ma.tam[2], 161), `A entra en sus medidas sin deformarse: ${ma?.tam.join(' × ')} cm (esperado 90 × 180 × 161)`);
  ok(ma && ma.frenteZ < 0, `el frente del modelo (+Z en glTF) queda del lado de la foto (-Z): ${ma?.frenteZ} cm`);
  ok(ma && ma.apoyado === 0, 'apoyado en el piso');
  ok(mb && Math.max(...mb.tam) <= 121 && Math.max(...mb.tam) >= 119, `B (en centímetros, sin medidas) se achica a un tamaño razonable: ${mb?.tam.join(' × ')} cm`);
  await page.waitForFunction(() => document.getElementById('fotos3D').hidden, null, { timeout: 10000 }).catch(() => {});
  ok(await page.isHidden('#fotos3D'), 'termina el indicador "Cargando fotos y modelos"');
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/3d_modelos.png` });

  // Tocar el modelo muestra el nombre
  const punto = await page.evaluate(() => {
    const vista = document.getElementById('lienzo3D').vista;
    let o = null; vista.escena.traverse((x) => { if (x.userData.modelo && !o) o = x; });
    const p = o.position.clone(); o.getWorldPosition(p); p.y += 0.6; p.project(vista.camara);
    const r = document.querySelector('#lienzo3D canvas').getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height, nombre: o.userData.nombre };
  });
  await page.touchscreen.tap(punto.x, punto.y); await page.waitForTimeout(500);
  ok((await page.textContent('#avisoFlotante')).includes(punto.nombre.split(' (')[0]), 'tocar el modelo muestra el nombre de la máquina');

  // Quitar el modelo en el sistema principal → vuelve a ser caja
  await erp.goto(ERP + 'disenador_maquinas.php?q=' + encodeURIComponent(codA));
  await erp.check(`#qm${A}`);
  await Promise.all([erp.waitForNavigation(), erp.locator(`#m${A} button:has-text("Guardar medidas")`).click()]);
  ok(sql(`SELECT IFNULL((SELECT modelo_archivo FROM product_medidas WHERE product_id=${A}),'-')`) === '-', 'quitar el modelo en el sistema principal');
  ok(!(await fetch(ERP.replace('public/', '') + 'storage/disenador/' + modeloA)).ok, 'el archivo del modelo no queda accesible por web');
  ok(!errores.length, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''));
} finally {
  restaurar();
  // los .glb subidos en la prueba se borran
  execFileSync('bash', ['-c', `rm -f /opt/lampp/htdocs/dev/ufgest-3d/erp_local/storage/disenador/modelo-${A}-*.glb /opt/lampp/htdocs/dev/ufgest-3d/erp_local/storage/disenador/modelo-${B}-*.glb`]);
  await sincronizar();
  await b.close();
}
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO OK');
process.exit(fallas ? 1 : 0);
