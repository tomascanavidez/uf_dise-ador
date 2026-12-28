# Puesta en producción del diseñador de gimnasios

Esta guía instala el diseñador en DonWeb Ferozo **sin SSH**. Los archivos se publican con **GitHub Actions**, que los sube por FTPS. Lo demás se hace una sola vez a mano:

- phpMyAdmin (tablas nuevas),
- el panel de Ferozo (subdominio, SSL, cron, límites de PHP),
- un cliente FTPS (FileZilla u otro), solo para crear los dos archivos de configuración.

Hay **dos repositorios**, cada uno con su propio deploy manual:

| Repositorio | Qué publica | Workflow |
|---|---|---|
| **Diseñador** (este) | `app/` fuera de la web y el sitio público del subdominio | `.github/workflows/deploy.yml` → "Deploy diseñador" |
| **ERP** | el sistema principal completo, con los cambios del diseñador | `.github/workflows/deploy.yml` → "Deploy ERP" (lo agrega `tools/aplicar_en_erp.sh`) |

Los dos workflows **solo corren a mano**, tienen un modo **probar** (se conecta y lista lo que subiría, sin cambiar nada) y nunca suben ni pisan credenciales, `storage/` ni las bases.

El sistema principal (el ERP) ya está en producción y en uso. La instalación **no modifica ninguna tabla existente**: el ERP recibe tres tablas nuevas, algunos archivos nuevos y dos ediciones chicas en archivos que ya existen.

> Tiempo estimado: 1 a 2 horas. Conviene hacerlo en un horario de poco uso del ERP.
> Los pasos 1 a 3 son en el ERP y los pasos 4 a 6, en el diseñador. Se pueden hacer en ese orden sin cortar el servicio.

---

## 0. Antes de empezar

### 0.1 Copias de seguridad (obligatorio)

1. **Base del ERP.** En phpMyAdmin, elegí la base del ERP → **Exportar** → método rápido, formato SQL. Guardá el archivo en tu PC.
2. **Archivos del ERP que se van a editar.** Bajalos por FTPS y guardalos con la fecha en el nombre:
   - `views/partials/navbar.php`
   - `public/producto_ver.php`

### 0.2 Datos que tenés que tener a mano

Completá esta tabla antes de empezar.

| Dato | Ejemplo | El tuyo |
|---|---|---|
| Carpeta del ERP en el hosting (donde están `app/`, `public/` y `.env`) | `/home/USUARIO/public_html/erp` | |
| Dirección del ERP (la que abre `public/`) | `https://erp.universalfitness.com.ar` | |
| Subdominio del diseñador | `https://disenador.universalfitness.com.ar` | |
| Carpeta web del subdominio (la crea Ferozo al dar de alta el subdominio) | `/home/USUARIO/public_html/disenador` | |
| Carpeta para `app/` del diseñador, **fuera de la web** | `/home/USUARIO/disenador_app` | |
| Comando PHP de los cron de Ferozo (figura en el panel, en "Cron") | `/usr/bin/php` o `php74` | |

Si la carpeta web del ERP es la raíz del proyecto y no `public/`, avisá antes de seguir. El ERP lo tolera porque su `.htaccess` protege los archivos sensibles, pero cambian algunas rutas de esta guía.

### 0.3 Los dos repositorios en GitHub

- Diseñador: https://github.com/tomascanavidez/uf_dise-ador
- ERP: https://github.com/tomascanavidez/uf_gestionv2

Los dos son **públicos**: cualquiera puede leer su contenido. Por eso las credenciales van **solo** en los Secrets de GitHub y en los archivos de configuración del servidor, y nunca en el código. Los dos workflows fallan si alguien commitea una por error.

**Repositorio del ERP**

1. **Bajá por FTPS la carpeta completa del ERP** desde el servidor a tu PC: el repositorio tiene que ser una copia exacta de producción, así la primera publicación no pisa nada con una versión distinta. No uses el fork.
2. **Armá el repositorio** desde este proyecto:

   ```bash
   bash tools/armar_repo_erp.sh /carpeta/bajada/del/servidor /carpeta/del/repo-nuevo
   ```

   - **Qué deja afuera:** `.env`, `integracion.config.php`, los archivos de `storage/` (comprobantes, fotos), los volcados de la base (como `a0011086_erp_mvp_fulldb.sql`, que tiene **datos de clientes**), los `error_log` y los backups.
   - **Si encuentra una contraseña escrita en el código, frena sin commitear.** En el fork pasa con `app/db.php`, que tiene la contraseña de la base como valor por defecto. Hay que sacarla (la real viene de `.env`) y **cambiar esa contraseña en Ferozo**, porque estuvo en el fork.
   - **Cómo queda el repositorio:** `main` es la copia de producción y la rama `disenador` suma los cambios del diseñador (aplicados con `tools/aplicar_en_erp.sh`). No hace push.
3. **Subilo y revisá:**

   ```bash
   cd /carpeta/del/repo-nuevo
   git remote add origin git@github.com:tomascanavidez/uf_gestionv2.git
   git push -u origin main disenador
   ```

   En GitHub, abrí un *pull request* de `disenador` a `main`, revisalo y unilo.

**Repositorio del diseñador**

Es este proyecto. El `.gitignore` ya deja afuera `referencia/`, `erp_local/`, `app/config.php`, `app/storage/`, `app/vendor/` (lo instala el workflow) y `dist/`.

**Environment y Secrets (en cada repositorio)**

En **Settings → Environments → New environment**, creá uno llamado `produccion`. En **Required reviewers**, poné tu usuario: así cada publicación espera tu aprobación. En ese environment cargá los Secrets:

| Secret | Diseñador | ERP | Ejemplo |
|---|---|---|---|
| `FTP_SERVIDOR` | ✓ | ✓ | `ftp.universalfitness.com.ar` |
| `FTP_USUARIO` | ✓ | ✓ | usuario FTP de Ferozo |
| `FTP_CLAVE` | ✓ | ✓ | clave FTP |
| `FTP_DIR_WEB` | ✓ | | `/public_html/disenador/` (carpeta web del subdominio, **vista desde el FTP**, con `/` final) |
| `FTP_DIR_APP` | ✓ | | `/disenador_app/` (carpeta de `app/`, vista desde el FTP) |
| `RUTA_APP` | opcional | | `/home/USUARIO/disenador_app` (ruta **absoluta** de `app/` en el servidor; solo si no queda al lado de la carpeta web) |
| `FTP_DIR_ERP` | | ✓ | `/public_html/erp/` (donde están `app/`, `public/` y `.env`) |

Las rutas "vistas desde el FTP" son las que ves al conectarte con FileZilla y suelen empezar en la carpeta del usuario. `RUTA_APP` es la ruta completa del disco que usa PHP: figura en el panel de Ferozo.

**Cómo se corre un deploy**

En GitHub: **Actions** → elegí el workflow → **Run workflow** → modo:
- **probar**: se conecta y muestra en el log qué archivos subiría. Usalo siempre primero.
- **publicar**: sube solo lo que cambió.

Si la primera prueba falla al conectar por TLS, avisá: algunos hostings usan un certificado FTP a nombre del servidor y no del dominio, y se resuelve con una opción del workflow.

> **Alternativa sin GitHub:** `bash tools/armar_paquete.sh` deja en `dist/` lo mismo que publica el workflow, para subirlo a mano por FTPS. Para el ERP, el paquete trae en `dist/erp/` los archivos nuevos; las dos ediciones se hacen a mano como se explica en los pasos 2.2 y 2.3.

### 0.4 Dos claves (tokens) nuevas

El diseñador y el ERP se identifican entre sí con dos claves largas. Generalas en tu PC, una por vez:

```bash
/opt/lampp/bin/php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
```

- **TOKEN_INTEGRACION**: el diseñador lo usa para leer el catálogo y mandar pedidos al ERP.
- **TOKEN_SYNC**: el ERP lo usa para el botón "Actualizar ya en el diseñador".

Guardalas en un gestor de contraseñas. No las mandes por chat ni por mail.

---

## 1. ERP: tablas nuevas

1. En phpMyAdmin, elegí la base del ERP y abrí la pestaña **SQL**.
2. Pegá el contenido de `dist/erp/sql/disenador_erp.sql` y tocá **Continuar**.

Esto crea `product_medidas`, `disenador_pedidos` y `disenador_pedido_items`. Solo usa `CREATE TABLE IF NOT EXISTS`, así que se puede ejecutar de nuevo sin riesgo.

3. **Revisá que los presupuestos se puedan guardar.** En la misma pestaña SQL, ejecutá:

   ```sql
   SHOW COLUMNS FROM orders LIKE 'estado';
   ```

   En la columna `Type` tiene que aparecer `'PRESUPUESTO'`. Si no aparece, **pará y avisá**. La bandeja de pedidos web crea presupuestos con ese estado y, sin él, no deja aceptar pedidos (muestra un error, no rompe nada).

---

## 2. ERP: archivos nuevos y dos ediciones

### 2.1 Publicar los archivos nuevos y las dos ediciones

**Con GitHub:** después de unir la rama del paso 0.3 a `main`, corré **Deploy ERP** en modo **probar**. La lista de archivos tiene que ser solo la de abajo, más `navbar.php`, `producto_ver.php` y `.gitignore`. Si aparecen muchos más, el repositorio no es igual a producción: **no publiques** y revisá. Si está bien, corré de nuevo en modo **publicar**. Con eso quedan hechos los pasos 2.1, 2.2 y 2.3.

**Sin GitHub:** subí el contenido de `dist/erp/` a la carpeta del ERP, respetando las carpetas:

```
app/disenador.php
public/disenador_maquinas.php
public/disenador_pedidos.php
public/integracion/_comun.php
public/integracion/archivo.php
public/integracion/catalogo.php
public/integracion/pedidos.php
```

Ninguno existe en el ERP: no se pisa nada. No subas las carpetas `sql/` ni `parches/`, ni `integracion.config.example.php`: son material de referencia.

### 2.2 Editar `views/partials/navbar.php` (menú "Diseñador web"), solo sin GitHub

Abrí el archivo que bajaste en el paso 0.1. Buscá la línea del ítem **Diseñador**:

```php
  ['label' => 'Diseñador', 'href' => url('diseñador.php'), 'roles' => ['ADMIN','PRODUCCION','DEPOSITO','RRHH','LECTURA','CAJA','VENTAS']],
```

Pegá **justo debajo** de esa línea:

```php
  // Diseñador web de gimnasios (app externa conectada por /integracion)
  [
    'label' => 'Diseñador web',
    'id'    => 'navDisenadorWeb',
    'roles' => ['ADMIN','PRODUCCION','DEPOSITO','VENTAS'],
    'items' => [
      ['label' => 'Pedidos web', 'href' => url('disenador_pedidos.php'), 'roles' => ['ADMIN','VENTAS']],
      ['label' => 'Medidas de máquinas', 'href' => url('disenador_maquinas.php'), 'roles' => ['ADMIN','PRODUCCION','DEPOSITO','VENTAS']],
    ]
  ],
```

Guardá el archivo y subilo.

> Si la versión de producción no coincide con la del fork (por ejemplo, no encontrás esa línea), compará con `dist/erp/parches/01_navbar.patch`. El bloque va dentro de la lista de ítems del menú, después del ítem "Diseñador".

### 2.3 Editar `public/producto_ver.php` (medidas en la ficha del producto), solo sin GitHub

Al final del archivo, buscá estas líneas:

```php
</div>
<?php include __DIR__ . '/../views/partials/footer.php'; ?>
```

Pegá **antes** del `</div>` final:

```php
  <?php if ($id > 0 && $row['tipo'] === 'PT') { require_once __DIR__ . '/../app/disenador.php'; disenador_ficha_render($id); } ?>
```

Esto muestra el bloque "Medidas para el diseñador de gimnasios" solo en los productos terminados. Guardá y subí. La referencia es `dist/erp/parches/02_producto_ver.patch`.

### 2.4 Configuración de la integración

1. En tu PC, copiá `dist/erp/integracion.config.example.php` como `integracion.config.php` y completalo:

   ```php
   return [
       'token'               => 'TOKEN_INTEGRACION',
       'permitir_http_local' => false,                       // SIEMPRE false en el hosting
       'app_sync_url'        => 'https://SUBDOMINIO-DISEÑADOR/api/sync',
       'app_sync_token'      => 'TOKEN_SYNC',
       'app_url'             => 'https://SUBDOMINIO-DISEÑADOR/',
   ];
   ```

2. Subilo a la **raíz del ERP**, al lado de `.env` y **fuera** de `public/`.

### 2.5 Carpeta de fotos y modelos

En la raíz del ERP, creá la carpeta `storage/disenador/` y dale permisos de escritura (755 o 775 desde el cliente FTP). El ERP le agrega solo un `.htaccess` que impide abrirla desde la web.

### 2.6 Límite de subida para los modelos 3D

Los modelos `.glb` pueden pesar hasta 15 MB. En el panel de Ferozo, configuración de PHP del dominio del ERP, poné:

- `upload_max_filesize` ≥ **16M**
- `post_max_size` ≥ **20M**

Si queda más bajo, todo sigue funcionando: el formulario muestra el máximo real y rechaza los archivos más grandes con un mensaje claro.

### 2.7 Probar el ERP

1. Entrá al ERP con un usuario ADMIN. Tiene que aparecer el menú **Diseñador web**, con **Pedidos web** y **Medidas de máquinas**.
2. Abrí **Medidas de máquinas**. Lista las máquinas terminadas; las que todavía no tienen datos aparecen con "Medidas pendientes".
3. Abrí la ficha de un producto terminado: abajo tiene que aparecer el bloque de medidas.
4. Abrí `https://DIRECCIÓN-ERP/integracion/catalogo.php` en el navegador. Tiene que responder `{"error":"Token inválido."}`. Eso es lo correcto: sin token no entrega datos.

---

## 3. Diseñador: base de datos propia

1. En Ferozo, creá una **base nueva** y un usuario para el diseñador. No uses la base del ERP.
2. En phpMyAdmin, elegí esa base → **SQL** → pegá `dist/disenador/app/sql/schema.sql` → **Continuar**.
   Se crean `limites`, `planos` y `pedidos`.

El diseñador **no copia** datos del ERP. Las máquinas, los precios, las medidas, las fotos y los modelos los lee en vivo de la API del ERP. Su base guarda solo los planos de los clientes y los pedidos de presupuesto.

---

## 4. Diseñador: archivos

1. **Publicar.** Corré **Deploy diseñador** en modo **probar**, revisá la lista y después corrélo en modo **publicar**. El workflow:
   - instala Dompdf;
   - revisa el código con PHP 7.4, la versión del hosting;
   - sube `app/` a `FTP_DIR_APP` (unos 11 MB la primera vez) y el sitio público a `FTP_DIR_WEB`;
   - si cargaste `RUTA_APP`, escribe `_app.php` con esa ruta.

   *Sin GitHub:* subí `dist/disenador/app/` a la carpeta fuera de la web y el **contenido** de `dist/disenador/public_html/` a la carpeta web del subdominio. Si `app/` no quedó al lado de la carpeta web, editá `_app.php` y poné la ruta real (`return '/home/USUARIO/disenador_app';`).
2. **Comprobar.** En la carpeta web tienen que quedar `index.php`, `_app.php`, `.htaccess`, `api/`, `assets/`, `lib/` y `version.txt`, con el commit publicado.
3. **`config.php`.** El workflow nunca sube ni pisa `config.php` ni `storage/`: se crean una sola vez a mano (paso 4.1).

4. **Permisos.** `app/storage/` y todas sus subcarpetas (`logs`, `cache`, `media`, `presupuestos`, `dompdf`) tienen que tener permiso de escritura: 755, o 775 si con 755 no alcanza.

### 4.1 `config.php`

En tu PC, copiá `app/config.example.php` como `config.php`, completalo y subilo a `app/`, al lado de `config.example.php`:

```php
'db' => ['host' => 'localhost', 'name' => 'BASE_DISEÑADOR', 'user' => 'USUARIO_DISEÑADOR', 'pass' => '...'],
'erp' => [
    'url'            => 'https://DIRECCIÓN-ERP/integracion',   // sin barra final
    'token'          => 'TOKEN_INTEGRACION',
    'verificar_ssl'  => true,
    'timeout'        => 25,
    'cache_segundos' => 60,
],
'sync_token' => 'TOKEN_SYNC',
'empresa' => ['nombre' => 'Universal Fitness Salta', 'whatsapp' => '5493872515438'],
'presupuesto' => ['vigencia_dias' => 15, 'iva_pct' => 21.0],
'app' => [
    'url'          => 'https://SUBDOMINIO-DISEÑADOR/',        // con barra final
    'debug'        => false,                                  // SIEMPRE false en el hosting
    'zona_horaria' => 'America/Argentina/Buenos_Aires',
],
```

### 4.2 HTTPS del subdominio

En Ferozo, activá el certificado SSL (Let's Encrypt) del subdominio. El `.htaccess` del diseñador redirige a HTTPS por su cuenta.

---

## 5. Tarea programada (cron)

Si el ERP no responde en el momento en que un cliente pide un presupuesto, el cliente igual recibe su PDF y su enlace de WhatsApp. El pedido queda pendiente para mandarlo al ERP más tarde.

En el panel de Ferozo → **Cron**, agregá una tarea **cada 15 minutos**:

```
php /home/USUARIO/disenador_app/scripts/reenviar_pedidos.php
```

Usá el comando PHP que indica el panel (tabla 0.2) y la ruta real de `app/`. Es la **única** tarea programada: el catálogo no necesita cron porque se lee en vivo.

---

## 6. Verificación final

Seguí la lista en orden. Si algo falla, mirá la sección 8.

1. **Conexión.** En el ERP, abrí **Diseñador web → Medidas de máquinas** → **Actualizar ya en el diseñador**. Tiene que decir "Listo: el diseñador ya muestra los datos actuales (N máquinas)".
2. **Catálogo.** Abrí el subdominio en el celular, creá un plano y tocá **Máquinas**. Aparecen las máquinas del ERP con sus precios sin IVA.
3. **En vivo.** Cargá en el ERP las medidas y la foto de una máquina y tocá "Actualizar ya". En el diseñador, la máquina se dibuja con su tamaño real y su foto. Sin el botón, el cambio aparece solo en menos de un minuto.
4. **3D.** Tocá **3D**. La primera vez descarga unos 200 KB y muestra el salón.
5. **Modelo 3D (opcional).** Subí un `.glb` en una máquina desde el ERP. En la vista 3D, la caja se reemplaza por el modelo.
6. **Presupuesto.** Tocá **Cotizar**, completá los datos con tu propio teléfono y enviá. Tiene que:
   - mostrar el número W-…, el total y los botones de WhatsApp y PDF;
   - abrir el PDF con los datos, las máquinas y la imagen del plano;
   - abrir WhatsApp hacia +54 9 3872 51-5438 con el mensaje armado.
7. **Bandeja del ERP.** En **Diseñador web → Pedidos web** aparece el pedido como pendiente. Aceptalo con "Cliente nuevo" y se crea un presupuesto normal en estado PRESUPUESTO. Revisalo en **Presupuestos**.
8. **Limpieza.** Borrá el presupuesto y el cliente de prueba desde el ERP, como hacés con cualquier otro.
9. **Cron.** Al día siguiente, revisá en el panel de Ferozo que la tarea haya corrido sin errores.

---

## 7. Actualizaciones futuras y vuelta atrás

### Publicar una versión nueva

1. Hacé merge a `main` en el repositorio que corresponda.
2. Corré su workflow: primero **probar**, después **publicar**. Se sube solo lo que cambió y nunca se tocan `config.php`, `.env`, `integracion.config.php` ni `storage/`.
3. Si cambió `schema.sql` (diseñador) o `sql/disenador_erp.sql` (ERP), ejecutalo de nuevo en phpMyAdmin. Los dos son idempotentes.

Los navegadores toman la versión nueva al recargar: el código se revalida en cada carga y `index.php` lleva un número de versión.

### Volver atrás

- **Versión anterior.** En el repositorio, hacé `git revert` del commit que trajo el problema y volvé a correr el workflow en modo **publicar**.
- **Diseñador entero.** Basta con borrar el subdominio o vaciar su carpeta. No afecta al ERP.
- **Ediciones del ERP.** Subí las copias del paso 0.1 de `navbar.php` y `producto_ver.php`.
- **Archivos nuevos del ERP.** Se pueden dejar: sin el menú nadie llega a ellos y la API exige token. Para sacarlos, borrá los de la lista del paso 2.1 e `integracion.config.php`.
- **Tablas nuevas.** Se pueden dejar; no las usa nada del ERP original. Si querés borrarlas, primero exportalas, porque tienen los pedidos web y las medidas cargadas:

  ```sql
  DROP TABLE disenador_pedido_items; DROP TABLE disenador_pedidos; DROP TABLE product_medidas;
  ```

---

## 8. Problemas frecuentes

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| El workflow falla en "Subir" con un error de conexión o TLS | El hosting bloquea las IPs de GitHub, o el certificado FTP no coincide con el nombre del servidor | Probar con `FTP_SERVIDOR` igual al nombre que muestra el panel para FTP. Si es el certificado, avisar para habilitar la opción en el workflow |
| El modo "probar" del ERP lista cientos de archivos | El repositorio no es igual a lo que hay en el servidor | No publicar. Rearmar el repositorio desde los archivos bajados del servidor (paso 0.3) |
| El diseñador muestra "Falta app/config.php" | `_app.php` no apunta a `app/`, o falta `config.php` | Revisar los pasos 4.1 y 4.3 |
| "No se pudo leer el catálogo del sistema principal" | `erp.url` mal escrita, o los tokens no coinciden | Probar el paso 2.7.4. La URL no lleva barra final y `token` es igual en los dos archivos de configuración |
| El ERP responde 403 "Se requiere HTTPS" | `erp.url` empieza con `http://` | Usar `https://` |
| "Actualizar ya en el diseñador" da error | `app_sync_url` o `app_sync_token` mal cargados en `integracion.config.php` | `app_sync_token` tiene que ser igual a `sync_token` del diseñador |
| El PDF no se genera (error al pedir presupuesto) | `app/storage/presupuestos` o `app/storage/dompdf` sin permiso de escritura | Permisos 775 (paso 4.4) |
| No aparecen las fotos | `app/storage/media` sin permiso de escritura | Permisos 775 |
| Los pedidos no llegan a la bandeja | El ERP no respondía; quedan pendientes | Esperar el cron o ejecutarlo a mano desde el panel. Los motivos quedan en `app/storage/logs/app.log` |
| "El modelo supera el máximo que acepta el servidor" | Límites de PHP del ERP bajos | Paso 2.6 |
| "El modelo usa compresión que el diseñador no puede leer" | Modelo exportado con Draco o Meshopt | Exportar de nuevo sin compresión (en Blender: glTF Binary, sin "Compression") |

Los errores del diseñador quedan en `app/storage/logs/app.log` y `php.log`. Bajalos por FTPS para revisarlos.

---

## Anexo: cómo preparar un modelo 3D

- **Formato.** `.glb` (glTF 2.0 binario), con las texturas incluidas dentro del archivo.
- **Unidades y orientación.** Metros, con Y hacia arriba. El **frente** de la máquina (donde se para el usuario) mira a **+Z**; es la convención de glTF y lo que exporta Blender por defecto con "+Y Up".
- **Tamaño.** No hace falta que sea exacto: el diseñador lo escala para que entre en el ancho × largo × alto cargados en el ERP, sin deformarlo. Si la máquina no tiene medidas, usa el tamaño del modelo.
- **Peso.** Hasta 15 MB. Para el celular conviene menos de 3 MB: menos de 50.000 triángulos y texturas de 1024 px como máximo.
