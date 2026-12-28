// Prueba de la API de presupuestos (sin navegador). Uso: node pedidos_api.mjs [URL]
// Usa SOLO las bases locales de prueba (ufg_disenador / ufg_erp_local).
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const BASE = (process.argv[2] || 'http://127.0.0.1/dev/ufgest-3d/public_html/') + 'api/';
const MYSQL = process.env.MYSQL || '/opt/lampp/bin/mysql';
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FALLA ') + m); if (!c) fallas++; };
const sql = (db, q) => execFileSync(MYSQL, ['-u', 'root', '-N', '-B', db, '-e', q], { encoding: 'utf8' }).trim();

sql('ufg_disenador', 'DELETE FROM limites');
let cookie = '', csrf = '';
async function api(ruta, metodo = 'GET', datos) {
  const h = { Accept: 'application/json', Cookie: cookie };
  if (metodo !== 'GET') { h['X-CSRF-Token'] = csrf; h['Content-Type'] = 'application/json'; }
  const r = await fetch(BASE + ruta, { method: metodo, headers: h, body: datos ? JSON.stringify(datos) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const tipo = r.headers.get('content-type') || '';
  return { estado: r.status, tipo, json: tipo.includes('json') ? await r.json() : null, bin: tipo.includes('pdf') ? Buffer.from(await r.arrayBuffer()) : null };
}
csrf = (await api('sesion')).json.csrf;

// Las máquinas salen del sistema principal (base local de prueba), no de una copia del diseñador.
const [a, b] = sql('ufg_erp_local', "SELECT id, precio_std FROM products WHERE tipo='PT' AND activo=1 AND precio_std>0 ORDER BY codigo LIMIT 2").split('\n').map((l) => l.split('\t'));
const syncToken = execFileSync('/opt/lampp/bin/php', ['-r', "echo (require '/opt/lampp/htdocs/dev/ufgest-3d/app/config.php')['sync_token'];"], { encoding: 'utf8' });
const sincronizar = () => fetch(BASE + 'sync', { method: 'POST', headers: { 'X-Sync-Token': syncToken } }).then((r) => r.json());
const sala = { puntos: [[0, 0], [800, 0], [800, 600], [0, 600]], espesor: 15, alto: 300 };
const piso = (id, maqs) => ({ id, nombre: id === 'p1' ? 'Planta baja' : 'Piso 1', salon: sala, aberturas: [], columnas: [], maquinas: maqs, elementos: [] });
const datos = { version: 2, unidad: 'cm', pisos: [
  piso('p1', [{ id: 'm1', maquinaId: +a[0], x: 100, y: 100, rot: 0 }, { id: 'm2', maquinaId: +a[0], x: 300, y: 100, rot: 0 }]),
  piso('p2', [{ id: 'm3', maquinaId: +b[0], x: 100, y: 100, rot: 0 }]),
] };
datos.pisos[0].elementos.push({ id: 'e1', tipo: 'matafuegos', x: 700, y: 500, rot: 0, ancho: 30, largo: 30 });
const pl = await api('planos', 'POST', { nombre: 'Prueba pedidos', datos });
ok(pl.estado === 201, 'plano creado');

// Cotización: 2 × A + 1 × B, el matafuegos no cuenta
const netoEsp = Math.round((2 * a[1] + 1 * b[1]) * 100) / 100;
const c1 = await api('cotizar', 'POST', { token: pl.json.token, factura: false });
ok(c1.estado === 200 && c1.json.items.length === 2 && c1.json.neto === netoEsp && c1.json.total === netoEsp && c1.json.iva === 0,
  `cotiza sin factura: neto ${c1.json?.neto} = total (esperado ${netoEsp})`);
const c2 = await api('cotizar', 'POST', { token: pl.json.token, factura: true });
ok(c2.json.iva === Math.round(netoEsp * 21) / 100 && c2.json.total === Math.round(netoEsp * 121) / 100, `con factura suma IVA 21 %: total ${c2.json.total}`);
ok(c2.json.items.find((i) => i.product_id === +a[0]).cant === 2, 'agrupa la misma máquina de dos lugares (cant 2)');

// --- En vivo: un cambio en el sistema principal se ve en el diseñador ---
const fs0 = await import('node:fs');
const precioOriginal = a[1];
try {
  const cat0 = await api('catalogo');
  ok(cat0.estado === 200 && cat0.json.maquinas.find((m) => m.id === +a[0])?.precio_neto === +a[1], 'el catálogo muestra el precio actual del sistema principal');
  sql('ufg_erp_local', `UPDATE products SET precio_std = precio_std + 1000 WHERE id = ${a[0]}`);
  const cv = await api('cotizar', 'POST', { token: pl.json.token, factura: false });
  ok(cv.json.items.find((i) => i.product_id === +a[0]).precio_unit === +a[1] + 1000, 'el presupuesto usa el precio nuevo al instante (sin esperar)');
  const cat1 = await api('catalogo');
  ok(cat1.json.maquinas.find((m) => m.id === +a[0]).precio_neto === +a[1] + 1000, 'y el catálogo también (el presupuesto ya lo había consultado)');
  sql('ufg_erp_local', `UPDATE products SET precio_std = ${precioOriginal} WHERE id = ${a[0]}`);
  const cat2 = await api('catalogo');
  ok(cat2.json.maquinas.find((m) => m.id === +a[0]).precio_neto === +a[1] + 1000, 'el catálogo se retiene hasta 60 s (no consulta en cada toque)');
  const s = await sincronizar();
  const cat3 = await api('catalogo');
  ok(s.ok && cat3.json.maquinas.find((m) => m.id === +a[0]).precio_neto === +a[1] && cat3.json.version !== cat2.json.version,
    '"Sincronizar ahora" del sistema principal lo actualiza en el momento (y cambia la versión)');
  const conFoto = cat3.json.maquinas.find((m) => m.miniatura);
  if (conFoto) {
    const r = await fetch(new URL(conFoto.miniatura, BASE.replace(/api\/$/, '')));
    ok(r.status === 200 && r.headers.get('content-type') === 'image/jpeg' && /immutable/.test(r.headers.get('cache-control')), 'las fotos se sirven desde el sistema principal (' + conFoto.miniatura + ')');
  } else ok(true, 'ninguna máquina tiene foto en la base de prueba (se omite)');
  ok((await fetch(BASE + 'media/foto-1-000000000000.jpg')).status === 404, 'no sirve archivos que el catálogo no nombra');
  ok((await fetch(BASE + 'media/..%2Fconfig.php')).status === 404, 'no permite salir de la carpeta de fotos');
} finally {
  sql('ufg_erp_local', `UPDATE products SET precio_std = ${precioOriginal} WHERE id = ${a[0]}`);
}

// Validaciones
const clave = randomUUID();
const pedido = { clave, token: pl.json.token, version: pl.json.version, factura: true, nombre: 'Juan Pérez', telefono: '387 4123456', gym: 'Gym <b>Prueba</b> & Co', comentario: 'Entrega en marzo' };
let r = await api('pedidos', 'POST', { ...pedido, telefono: '12' });
ok(r.estado === 400 && /teléfono/.test(r.json.error), 'rechaza teléfono inválido: ' + r.json.error);
r = await api('pedidos', 'POST', { ...pedido, version: 99 });
ok(r.estado === 409, 'rechaza si la versión del plano no coincide (409)');
r = await api('pedidos', 'POST', { ...pedido, clave: 'no-es-uuid' });
ok(r.estado === 400, 'rechaza clave inválida');
const vacio = await api('planos', 'POST', { nombre: 'Vacío', datos: { version: 2, unidad: 'cm', pisos: [piso('p1', [])] } });
r = await api('pedidos', 'POST', { ...pedido, clave: randomUUID(), token: vacio.json.token, version: vacio.json.version });
ok(r.estado === 422, 'rechaza un plano sin máquinas (422)');
const sinCsrf = await fetch(BASE + 'pedidos', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(pedido) });
ok(sinCsrf.status === 403, 'sin token CSRF → 403');

// Alta e idempotencia
const p1 = await api('pedidos', 'POST', pedido);
ok(p1.estado === 201 && /^W-\d{6}$/.test(p1.json.numero) && p1.json.total === c2.json.total, `pedido creado ${p1.json.numero} total ${p1.json.total}`);
ok(p1.json.whatsapp.startsWith('https://wa.me/5493872515438?text=') && decodeURIComponent(p1.json.whatsapp).includes(p1.json.numero) && decodeURIComponent(p1.json.whatsapp).includes(p1.json.pdf_url),
  'enlace de WhatsApp al número de la empresa con número de pedido y PDF');
const p2 = await api('pedidos', 'POST', pedido);
ok(p2.estado === 200 && p2.json.repetido && p2.json.numero === p1.json.numero, 'reenvío con la misma clave: mismo pedido (200, sin duplicar)');
ok(sql('ufg_disenador', `SELECT COUNT(*) FROM pedidos WHERE clave='${clave}'`) === '1', 'una sola fila en la base del diseñador');

// PDF
const tok = p1.json.pdf_url.split('/').pop();
const pdf = await api('presupuesto/' + tok);
ok(pdf.estado === 200 && pdf.tipo === 'application/pdf' && pdf.bin.subarray(0, 5).toString() === '%PDF-', `PDF disponible (${Math.round(pdf.bin.length / 1024)} KB)`);
const otro = await api('presupuesto/' + 'f'.repeat(32));
ok(otro.estado === 404, 'token de PDF inexistente → 404');
if (process.env.PDF_SALIDA) (await import('node:fs')).writeFileSync(process.env.PDF_SALIDA, pdf.bin);

// Llegó al sistema principal
const [estado, erpId] = sql('ufg_disenador', `SELECT erp_estado, erp_id FROM pedidos WHERE clave='${clave}'`).split('\t');
ok(estado === 'enviado' && +erpId > 0, `enviado al sistema principal (disenador_pedidos.id ${erpId})`);
const erp = sql('ufg_erp_local', `SELECT estado, numero_web, neto, total, (SELECT COUNT(*) FROM disenador_pedido_items i WHERE i.pedido_id=d.id) FROM disenador_pedidos d WHERE clave='${clave}'`).split('\t');
ok(erp[0] === 'PENDIENTE' && erp[1] === p1.json.numero && +erp[2] === netoEsp && +erp[3] === c2.json.total && erp[4] === '2', 'en la bandeja del sistema principal: PENDIENTE, mismos importes, 2 ítems');

// Sistema principal caído → queda pendiente y el reintento lo manda
const cfg = '/opt/lampp/htdocs/dev/ufgest-3d/app/config.php';
const fs = await import('node:fs');
const original = fs.readFileSync(cfg, 'utf8');
try {
  fs.writeFileSync(cfg, original.replace('/erp_local/public/integracion', '/no_existe/integracion'));
  const clave2 = randomUUID();
  const p3 = await api('pedidos', 'POST', { ...pedido, clave: clave2, factura: false });
  ok(p3.estado === 201 && p3.json.total === netoEsp, 'con el sistema principal caído el cliente igual recibe su presupuesto (con los últimos precios leídos)');
  const cc = await api('catalogo');
  ok(cc.estado === 200 && cc.json.maquinas.length > 0, 'y el catálogo sigue funcionando con la última respuesta');
  ok(sql('ufg_disenador', `SELECT erp_estado FROM pedidos WHERE clave='${clave2}'`) === 'pendiente', 'queda pendiente de envío');
  fs.writeFileSync(cfg, original);
  const salida = execFileSync('/opt/lampp/bin/php', ['/opt/lampp/htdocs/dev/ufgest-3d/app/scripts/reenviar_pedidos.php'], { encoding: 'utf8' });
  ok(/Enviados: [1-9]/.test(salida) && sql('ufg_disenador', `SELECT erp_estado FROM pedidos WHERE clave='${clave2}'`) === 'enviado', 'el script de reintento lo envía: ' + salida.trim().split('\n')[0]);
  ok(sql('ufg_erp_local', `SELECT COUNT(*) FROM disenador_pedidos WHERE clave='${clave2}'`) === '1', 'y llega una sola vez al sistema principal');
} finally {
  fs.writeFileSync(cfg, original);
}

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO OK');
process.exit(fallas ? 1 : 0);
