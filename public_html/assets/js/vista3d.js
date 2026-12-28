// Vista 3D del plano. Se carga solo cuando se abre (import dinámico): no pesa en el 2D.
// Usa el mismo JSON del plano (cm). En 3D: 1 unidad = 1 m; x = x del plano, z = y del plano, y hacia arriba.
// Las máquinas sin modelo 3D son cajas con sus medidas y la foto en el frente.
// Las que tienen modelo (.glb cargado en el sistema principal) se muestran primero como caja
// y se reemplazan por el modelo cuando termina de bajar (el cargador se pide solo si hace falta).
// Convención del modelo: glTF estándar (Y arriba, metros, frente mirando a +Z).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { paredes, normalAfuera, medidas, ELEMENTOS, calcularAvisos } from './plano/modelo.js';
import { areaFirmada } from './plano/geom.js';

const M = (cm) => cm / 100;
const ALTO_PENDIENTE = 120;      // cm, alto provisorio de una máquina sin medidas
const LOSA = 0.2;                // m, espesor entre pisos
const SEPARACION_TODOS = 1.6;    // m extra entre pisos al ver todos (vista despiezada: se ve adentro)
const PUERTA = 2.1, ANTEPECHO = 1.0, DINTEL_VENTANA = 2.1; // m

export function crearVista3D(contenedor, { alTocar, alProgreso } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5)); // limita el costo en celulares
  renderer.setSize(contenedor.clientWidth, contenedor.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  contenedor.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e9edf2');
  const camera = new THREE.PerspectiveCamera(50, contenedor.clientWidth / contenedor.clientHeight, 0.05, 500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = Math.PI / 2 - 0.04; // no meterse debajo del piso
  controls.minDistance = 0.8;
  controls.maxDistance = 250;
  controls.screenSpacePanning = true;

  scene.add(new THREE.HemisphereLight('#ffffff', '#b8b0a2', 2.2));
  const sol = new THREE.DirectionalLight('#ffffff', 1.6);
  sol.position.set(-6, 14, 9);
  scene.add(sol);

  let contenido = null;           // THREE.Group con todo el plano
  let caja = new THREE.Box3();
  let tocables = [];
  const texturas = new Map();     // url → THREE.Texture (se reutilizan entre aperturas)
  let modelos = new Map();        // url → Promise<gltf> (en este armado; el navegador guarda el archivo)
  let cargador = null;            // Promise del módulo GLTFLoader (se baja una sola vez)
  let entorno = null;             // reflejos para los materiales de los modelos
  let pedido = 0;

  // Dibuja solo cuando algo cambia (ahorra batería).
  let pendiente = false;
  const dibujar = () => { if (pendiente) return; pendiente = true; requestAnimationFrame(() => { pendiente = false; renderer.render(scene, camera); }); };
  controls.addEventListener('change', dibujar);

  new ResizeObserver(() => {
    const w = contenedor.clientWidth, h = contenedor.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dibujar();
  }).observe(contenedor);

  // --- Materiales ----------------------------------------------------------------------
  const mat = {
    pared: new THREE.MeshLambertMaterial({ color: '#f1f2f4' }),
    columna: new THREE.MeshLambertMaterial({ color: '#9ca3af' }),
    losa: new THREE.MeshLambertMaterial({ color: '#cfd4da' }),
    maquina: new THREE.MeshLambertMaterial({ color: '#4b5563' }),
    maquinaError: new THREE.MeshLambertMaterial({ color: '#dc2626' }),
    pendiente: new THREE.MeshLambertMaterial({ color: '#f59e0b', transparent: true, opacity: 0.75 }),
    maquinaErrorVidrio: new THREE.MeshLambertMaterial({ color: '#dc2626', transparent: true, opacity: 0.3, depthWrite: false }),
    puerta: new THREE.MeshLambertMaterial({ color: '#b07a45' }),
    vidrio: new THREE.MeshLambertMaterial({ color: '#93c5fd', transparent: true, opacity: 0.35, depthWrite: false }),
    espejo: new THREE.MeshPhongMaterial({ color: '#dbeafe', specular: '#ffffff', shininess: 140, emissive: '#1e3a5f', emissiveIntensity: 0.15 }),
    escalon: new THREE.MeshLambertMaterial({ color: '#d6d3d1' }),
    baranda: new THREE.MeshLambertMaterial({ color: '#57534e' }),
    sala: new THREE.MeshLambertMaterial({ color: '#cffafe' }),
    salaPiso: new THREE.MeshLambertMaterial({ color: '#a5f3fc' }),
    borde: new THREE.LineBasicMaterial({ color: '#1f2937', transparent: true, opacity: 0.35 }),
  };
  const texturaPiso = (() => {
    // Baldosas de 50 cm: dan idea de escala.
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#d9d2c5'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#c4bba9'; g.lineWidth = 2;
    g.strokeRect(0, 0, 64, 64); g.strokeRect(64, 64, 64, 64); g.strokeRect(64, 0, 64, 64); g.strokeRect(0, 64, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const matPiso = new THREE.MeshLambertMaterial({ map: texturaPiso });

  // --- Ayudantes -------------------------------------------------------------------------
  const geos = [];   // geometrías creadas en este armado (se liberan al rearmar)
  const mats = [];   // materiales creados en este armado
  function caja3(w, h, d, material, bordes = true) {
    const g = new THREE.BoxGeometry(w, h, d);
    geos.push(g);
    const m = new THREE.Mesh(g, material);
    if (bordes) {
      const e = new THREE.EdgesGeometry(g);
      geos.push(e);
      m.add(new THREE.LineSegments(e, mat.borde));
    }
    return m;
  }
  /** Coloca un objeto en el punto del plano (x, y en cm) a la altura h (m), girado rot grados como en el 2D. */
  function ubicar(o, x, y, h, rot = 0) {
    o.position.set(M(x), h, M(y));
    o.rotation.y = (-rot * Math.PI) / 180;
    return o;
  }

  function cartel(texto, color = '#111827', fondo = 'rgba(255,255,255,.92)') {
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    const fs = 40;
    g.font = `600 ${fs}px system-ui, sans-serif`;
    const w = Math.ceil(g.measureText(texto).width) + 32;
    c.width = w; c.height = fs + 24;
    g.font = `600 ${fs}px system-ui, sans-serif`;
    g.fillStyle = fondo; g.beginPath(); g.roundRect(0, 0, w, c.height, 14); g.fill();
    g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(texto, 16, c.height / 2 + 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.SpriteMaterial({ map: t });
    mats.push(m);
    const s = new THREE.Sprite(m);
    const alto = 0.32;
    s.scale.set((alto * w) / c.height, alto, 1);
    s.userData.textura = t;
    return s;
  }

  // --- Foto en el frente de la máquina -------------------------------------------------------
  /** Devuelve una textura con la foto "contenida" (sin deformar) en un rectángulo de proporción w:h. */
  function texturaFoto(url, w, h, alListo) {
    const clave = `${url}|${Math.round((w / h) * 20)}`;
    const ya = texturas.get(clave);
    if (ya) {
      if (ya.listo !== null) queueMicrotask(() => alListo?.(ya.listo)); else ya.esperando.push(alListo);
      return ya.t;
    }
    const c = document.createElement('canvas');
    const k = 256 / Math.max(w, h);
    c.width = Math.max(16, Math.round(w * k)); c.height = Math.max(16, Math.round(h * k));
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const reg = { t, listo: null, esperando: [alListo] };
    texturas.set(clave, reg);
    const fin = (bien) => { reg.listo = bien; reg.esperando.splice(0).forEach((f) => f?.(bien)); };
    const img = new Image();
    img.onload = () => {
      const r = Math.min(c.width / img.width, c.height / img.height);
      const iw = img.width * r, ih = img.height * r;
      g.drawImage(img, (c.width - iw) / 2, (c.height - ih) / 2, iw, ih);
      t.needsUpdate = true;
      fin(true);
    };
    img.onerror = () => fin(false);
    img.src = url;
    return t;
  }

  // --- Armado del salón ----------------------------------------------------------------------
  function armarPiso(p, cat, base, opc) {
    const g = new THREE.Group();
    const pts = p.salon.puntos, esp = M(p.salon.espesor);
    const altoReal = M(p.salon.alto);
    const alto = opc.paredesBajas ? Math.min(1, altoReal) : altoReal;
    const sentido = Math.sign(areaFirmada(pts)) || 1;

    // Piso (baldosas) y losa debajo.
    const forma = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(M(x), -M(y))));
    const gPiso = new THREE.ShapeGeometry(forma); geos.push(gPiso);
    const piso = new THREE.Mesh(gPiso, matPiso);
    piso.rotation.x = -Math.PI / 2;
    piso.position.y = 0.002;
    texturaPiso.repeat.set(1, 1);
    g.add(piso);
    const gLosa = new THREE.ExtrudeGeometry(forma, { depth: LOSA, bevelEnabled: false }); geos.push(gLosa);
    const losa = new THREE.Mesh(gLosa, mat.losa);
    losa.rotation.x = -Math.PI / 2;
    losa.position.y = -LOSA;
    g.add(losa);

    // Paredes: cada una en tramos, dejando los huecos de puertas y ventanas.
    const n = pts.length;
    const convexa = (k) => {
      const a = pts[(k - 1 + n) % n], b = pts[k], c = pts[(k + 1) % n];
      const cruz = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      return Math.sign(cruz) === sentido;
    };
    for (const w of paredes(p)) {
      if (w.largo < 1) continue;
      const L = M(w.largo);
      const ux = (w.b[0] - w.a[0]) / w.largo, uy = (w.b[1] - w.a[1]) / w.largo;
      const [nx, ny] = normalAfuera(p, w.i);
      // En las esquinas de afuera la pared se alarga para cerrar el ángulo.
      const ext0 = convexa(w.i) ? esp : 0, ext1 = convexa((w.i + 1) % n) ? esp : 0;
      const huecos = p.aberturas.filter((a) => a.pared === w.i && a.tipo !== 'espejo')
        .map((a) => ({ a, s0: M(a.desde), s1: M(a.desde + a.ancho), y0: a.tipo === 'puerta' ? 0 : Math.min(ANTEPECHO, altoReal - 0.3), y1: Math.min(a.tipo === 'puerta' ? PUERTA : DINTEL_VENTANA, altoReal - 0.05) }))
        .sort((x, y) => x.s0 - y.s0);
      const tramos = [];
      let s = -ext0;
      for (const h of huecos) {
        if (h.s0 > s) tramos.push([s, h.s0, 0, alto]);
        if (h.y0 > 0) tramos.push([h.s0, h.s1, 0, Math.min(h.y0, alto)]);
        if (h.y1 < alto) tramos.push([h.s0, h.s1, h.y1, alto]);
        s = Math.max(s, h.s1);
      }
      if (L + ext1 > s) tramos.push([s, L + ext1, 0, alto]);
      const ang = Math.atan2(uy, ux);
      for (const [s0, s1, y0, y1] of tramos) {
        if (s1 - s0 < 0.005 || y1 - y0 < 0.005) continue;
        const m = caja3(s1 - s0, y1 - y0, esp, mat.pared);
        const sm = (s0 + s1) / 2;
        m.position.set(M(w.a[0]) + ux * sm + nx * esp / 2, (y0 + y1) / 2, M(w.a[1]) + uy * sm + ny * esp / 2);
        m.rotation.y = -ang;
        g.add(m);
      }
      // Puertas (hoja abierta hacia adentro), ventanas (vidrio) y espejos (sobre la cara interior).
      for (const a of p.aberturas.filter((x) => x.pared === w.i)) {
        const A = M(a.ancho), d0 = M(a.desde);
        const px = (t, off = 0) => [M(w.a[0]) + ux * t + nx * off, M(w.a[1]) + uy * t + ny * off];
        if (a.tipo === 'puerta') {
          const hoja = caja3(A, Math.min(PUERTA, altoReal) - 0.02, 0.04, mat.puerta);
          const t0 = a.abre < 0 ? d0 + A : d0;          // bisagra
          const [hx, hz] = px(t0);
          const piv = new THREE.Group();
          piv.position.set(hx, 0, hz);
          // Gira 80° hacia adentro: dirección = rotar (u) hacia -n.
          const dir = new THREE.Vector2(-nx, -ny).multiplyScalar(Math.cos(0.17)).add(new THREE.Vector2(ux, uy).multiplyScalar((a.abre < 0 ? -1 : 1) * Math.sin(0.17)));
          piv.rotation.y = -Math.atan2(dir.y, dir.x);
          hoja.position.set(A / 2, (Math.min(PUERTA, altoReal) - 0.02) / 2, 0);
          piv.add(hoja);
          g.add(piv);
        } else if (a.tipo === 'ventana') {
          const h = huecos.find((x) => x.a === a);
          if (!h || h.y1 <= h.y0) continue;
          const v = caja3(A, h.y1 - h.y0, 0.02, mat.vidrio, false);
          const [vx, vz] = px(d0 + A / 2, esp / 2);
          v.position.set(vx, (h.y0 + h.y1) / 2, vz);
          v.rotation.y = -ang;
          g.add(v);
        } else if (a.tipo === 'espejo') {
          const y0 = 0.3, y1 = Math.min(2.1, altoReal - 0.1);
          const e = caja3(A, y1 - y0, 0.02, mat.espejo);
          const [ex, ez] = px(d0 + A / 2, -0.012);
          e.position.set(ex, (y0 + y1) / 2, ez);
          e.rotation.y = -ang;
          e.userData.nombre = `Espejo de ${(a.ancho / 100).toLocaleString('es-AR')} m`;
          tocables.push(e);
          g.add(e);
        }
      }
    }

    for (const c of p.columnas) g.add(ubicar(caja3(M(c.ancho), altoReal, M(c.largo), mat.columna), c.x, c.y, altoReal / 2));

    // Máquinas: caja con sus medidas; la foto va en el frente (el lado de arriba en el 2D).
    const estado = calcularAvisos(p, cat).estado;
    for (const m of p.maquinas) {
      const c = cat.get(m.maquinaId);
      const med = medidas(m, cat);
      const w = M(med.ancho), l = M(med.largo), h = M(c?.alto_cm || ALTO_PENDIENTE);
      const cuerpo = estado.get(m.id) === 'error' ? mat.maquinaError : med.pendiente ? mat.pendiente : mat.maquina;
      let materiales = cuerpo;
      if (c?.foto && !med.pendiente) {
        const frente = new THREE.MeshLambertMaterial({ map: texturaFoto(c.foto, med.ancho, h * 100, opc.alFoto) });
        mats.push(frente);
        opc.fotos.n++;
        // Orden de caras de BoxGeometry: +x, -x, +y, -y, +z, -z. El frente es -z (arriba en el 2D).
        materiales = [cuerpo, cuerpo, cuerpo, cuerpo, cuerpo, frente];
      }
      const caja = caja3(w, h, l, materiales);
      ubicar(caja, m.x, m.y, h / 2, m.rot);
      caja.userData.nombre = (c?.nombre ?? `Máquina ${m.maquinaId}`) + (med.pendiente ? ' (medidas pendientes)' : '');
      tocables.push(caja);
      g.add(caja);
      if (c?.modelo) {
        opc.modelos.push({ url: c.modelo, caja, grupo: g, m, w, l, h: c.alto_cm ? h : null, pendiente: med.pendiente, error: estado.get(m.id) === 'error' });
        opc.fotos.n++;
      }
      if (med.pendiente) {
        const s = cartel('Medidas pendientes', '#92400e', 'rgba(254,243,199,.95)');
        s.position.set(M(m.x), h + 0.3, M(m.y));
        g.add(s);
      }
    }

    for (const e of p.elementos) g.add(elemento3D(e, altoReal, opc.ultimo));
    g.position.y = base;
    return g;
  }

  /** Escaleras, baños, vestuarios y elementos de seguridad. */
  function elemento3D(e, altoPiso, ultimoPiso) {
    const t = ELEMENTOS[e.tipo];
    const g = new THREE.Group();
    const w = M(e.ancho), l = M(e.largo);
    if (t?.grupo === 'escalera' && ultimoPiso) {
      // En el último piso la escalera es la que llega desde abajo: se ve el hueco con baranda.
      const hueco = new THREE.MeshBasicMaterial({ color: '#3f3f46' }); mats.push(hueco);
      if (e.tipo === 'escalera_caracol') {
        const gc = new THREE.CircleGeometry(w / 2, 32); geos.push(gc);
        const c = new THREE.Mesh(gc, hueco); c.rotation.x = -Math.PI / 2; c.position.y = 0.006; g.add(c);
        const ga = new THREE.TorusGeometry(w / 2, 0.025, 6, 40, Math.PI * 1.6); geos.push(ga);
        const b = new THREE.Mesh(ga, mat.baranda); b.rotation.x = -Math.PI / 2; b.position.y = 0.95; g.add(b);
      } else {
        const p0 = caja3(w, 0.01, l, hueco, false); p0.position.y = 0.006; g.add(p0);
        // Baranda en tres lados (el frente queda libre: por ahí se llega).
        for (const [bw, bx, bz] of [[w, 0, l / 2], [0.04, -w / 2, 0], [0.04, w / 2, 0]]) {
          const b = caja3(bw === w ? w : 0.04, 0.04, bw === w ? 0.04 : l, mat.baranda, false);
          b.position.set(bx, 0.95, bz); g.add(b);
        }
      }
      g.traverse((o) => { if (o.isMesh) { o.userData.nombre = `${t.nombre} (llega desde el piso de abajo)`; tocables.push(o); } });
      return ubicar(g, e.x, e.y, 0, e.rot);
    }
    if (e.tipo === 'escalera_recta') {
      // Sube hacia el frente (el lado de arriba en el 2D), hasta el piso de arriba.
      const total = altoPiso + LOSA, n = Math.max(3, Math.round(total / 0.18)), paso = l / n, sube = total / n;
      for (let i = 0; i < n; i++) {
        const esc = caja3(w, sube * (i + 1), paso, mat.escalon);
        esc.position.set(0, (sube * (i + 1)) / 2, l / 2 - paso * (i + 0.5));
        g.add(esc);
      }
      for (const lado of [-1, 1]) {
        const b = caja3(0.04, 0.04, Math.hypot(l, total), mat.baranda, false);
        b.position.set((lado * w) / 2, total / 2 + 0.9, 0);
        b.rotation.x = Math.atan2(total, l);
        g.add(b);
      }
    } else if (e.tipo === 'escalera_caracol') {
      const R = w / 2, total = altoPiso + LOSA, n = Math.max(8, Math.round(total / 0.2)), sube = total / n;
      const gPoste = new THREE.CylinderGeometry(0.06, 0.06, total, 12); geos.push(gPoste);
      const poste = new THREE.Mesh(gPoste, mat.baranda);
      poste.position.y = total / 2;
      g.add(poste);
      for (let i = 0; i < n; i++) {
        const esc = caja3(R, 0.05, Math.min(0.32, R * 0.6), mat.escalon);
        const piv = new THREE.Group();
        piv.rotation.y = -(i * Math.PI * 2) / 13;
        esc.position.set(R / 2, sube * (i + 1) - 0.025, 0);
        piv.add(esc);
        g.add(piv);
      }
    } else if (t?.grupo === 'sala') {
      // Paredes bajas de 2,2 m con la puerta en el frente, piso de otro color y cartel.
      const h = Math.min(2.2, altoPiso), gr = 0.08, hoja = Math.min(0.8, w - 0.3);
      const pisoS = caja3(w, 0.01, l, mat.salaPiso, false); pisoS.position.y = 0.006; g.add(pisoS);
      const pared = (pw, px, pz, rotY) => { const m = caja3(pw, h, gr, mat.sala); m.position.set(px, h / 2, pz); m.rotation.y = rotY; g.add(m); };
      pared(w, 0, l / 2, 0);                                  // fondo
      pared(l, -w / 2, 0, Math.PI / 2); pared(l, w / 2, 0, Math.PI / 2); // costados
      const x0 = -w / 2 + 0.15;                               // frente con hueco de puerta
      if (hoja >= 0.4) {
        pared(0.15, -w / 2 + 0.075, -l / 2, 0);
        const resto = w - 0.15 - hoja;
        if (resto > 0.01) pared(resto, x0 + hoja + resto / 2, -l / 2, 0);
      } else pared(w, 0, -l / 2, 0);
      const s = cartel(t.nombre, '#164e63');
      s.position.set(0, h + 0.35, 0);
      g.add(s);
    } else if (t?.grupo === 'seguridad') {
      const color = new THREE.MeshLambertMaterial({ color: t.color }); mats.push(color);
      const alturas = { matafuegos: 0.3, boca_incendio: 1.1, botiquin: 1.5, dea: 1.3, luz_emergencia: 2.2, salida_emergencia: 2.2 };
      let obj;
      if (e.tipo === 'matafuegos') {
        const gc = new THREE.CylinderGeometry(0.09, 0.09, 0.6, 16); geos.push(gc);
        obj = new THREE.Mesh(gc, color);
      } else {
        obj = caja3(w, e.tipo === 'boca_incendio' ? 0.7 : 0.3, Math.max(0.08, l), color);
      }
      obj.position.y = Math.min(alturas[e.tipo] ?? 1, altoPiso - 0.2);
      g.add(obj);
      const s = cartel(t.nombre, '#ffffff', t.color);
      s.scale.multiplyScalar(0.7);
      s.position.y = obj.position.y + 0.45;
      g.add(s);
    }
    g.traverse((o) => { if (o.isMesh) { o.userData.nombre = t?.nombre ?? 'Elemento'; tocables.push(o); } });
    return ubicar(g, e.x, e.y, 0, e.rot);
  }

  // --- Modelos 3D ------------------------------------------------------------------------------
  function cargarModelo(url) {
    if (!cargador) {
      cargador = import('three/addons/GLTFLoader.js').then(({ GLTFLoader, RoomEnvironment }) => {
        if (!entorno) {
          const pm = new THREE.PMREMGenerator(renderer);
          entorno = pm.fromScene(new RoomEnvironment(), 0.04).texture;
          pm.dispose();
        }
        return new GLTFLoader();
      });
      cargador.catch(() => { cargador = null; });
    }
    if (!modelos.has(url)) modelos.set(url, cargador.then((l) => l.loadAsync(url)));
    return modelos.get(url);
  }

  /** Reemplaza la caja provisoria por el modelo, escalado para entrar en las medidas de la máquina. */
  function ponerModelo(x, gltf) {
    const modelo = gltf.scene.clone(true);
    modelo.rotation.y = Math.PI;           // el frente glTF (+Z) pasa al frente del plano (-Z)
    const envoltura = new THREE.Group();
    envoltura.add(modelo);
    const t = new THREE.Box3().setFromObject(envoltura).getSize(new THREE.Vector3());
    if (!(t.x > 0 && t.y > 0 && t.z > 0)) throw new Error('modelo vacío');
    let k;
    if (!x.pendiente) {
      // Mantiene las proporciones del modelo y lo hace entrar en ancho × largo (× alto si está cargado).
      k = Math.min(x.w / t.x, x.l / t.z, x.h ? x.h / t.y : Infinity);
    } else {
      // Sin medidas: tamaño real del modelo, salvo que sea absurdo (otra unidad).
      const mayor = Math.max(t.x, t.y, t.z);
      k = mayor > 0.2 && mayor < 8 ? 1 : 1.2 / mayor;
    }
    modelo.scale.setScalar(k);
    const b = new THREE.Box3().setFromObject(envoltura), centro = b.getCenter(new THREE.Vector3());
    modelo.position.set(-centro.x, -b.min.y, -centro.z);   // centrado y apoyado en el piso
    modelo.traverse((o) => {
      if (!o.isMesh) return;
      for (const mt of [].concat(o.material)) if (mt && 'envMap' in mt && !mt.envMap) { mt.envMap = entorno; mt.envMapIntensity = 0.8; mt.needsUpdate = true; }
    });
    const c = x.caja;
    envoltura.position.set(c.position.x, 0, c.position.z);
    envoltura.rotation.y = c.rotation.y;
    envoltura.userData.nombre = c.userData.nombre;
    envoltura.userData.modelo = true;
    x.grupo.add(envoltura);
    if (x.error) {
      // Superpuesta con otra cosa: se marca con una caja roja transparente.
      c.material = mat.maquinaErrorVidrio;
      c.children.forEach((e) => { e.visible = false; });
    } else {
      x.grupo.remove(c);
      tocables.splice(tocables.indexOf(c), 1);
    }
    tocables.push(envoltura);
  }

  function cargarModelos(lista, id, alListo) {
    for (const x of lista) {
      cargarModelo(x.url)
        .then((gltf) => { if (id === pedido) ponerModelo(x, gltf); })
        .catch((e) => { console.warn('Modelo 3D no disponible, se deja la caja:', x.url, e?.message || e); })
        .finally(() => { if (id === pedido) alListo(); });
    }
  }

  /** Libera lo que crearon los modelos (geometrías, materiales y texturas propias). */
  function liberarModelos() {
    const viejos = modelos;
    modelos = new Map();
    viejos.forEach((p) => p.then((gltf) => gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry?.dispose();
      for (const mt of [].concat(o.material)) {
        if (!mt) continue;
        for (const v of Object.values(mt)) if (v && v.isTexture) v.dispose();
        mt.dispose();
      }
    })).catch(() => {}));
  }

  function liberar() {
    if (!contenido) return;
    liberarModelos();
    scene.remove(contenido);
    contenido.traverse((o) => { if (o.isSprite) o.userData.textura?.dispose(); });
    geos.splice(0).forEach((g) => g.dispose());
    mats.splice(0).forEach((m) => m.dispose());
    contenido = null;
    tocables = [];
  }

  // --- Tocar una máquina o elemento muestra su nombre ------------------------------------------
  const ray = new THREE.Raycaster();
  let abajo = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { abajo = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!abajo || Math.hypot(e.clientX - abajo.x, e.clientY - abajo.y) > 6) return;
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(tocables, true)[0];   // los modelos tienen piezas adentro
    let o = hit?.object;
    while (o && !o.userData.nombre) o = o.parent;
    if (o) alTocar?.(o.userData.nombre);
  });

  // --- API -----------------------------------------------------------------------------------
  let ultimo = null;
  /**
   * Arma la escena. opciones: { pisos: 'actual' | 'todos', paredesBajas: bool }.
   * Si mantenerVista es true, no mueve la cámara (al cambiar opciones).
   */
  function mostrar(doc, actual, cat, opciones = {}, mantenerVista = false) {
    ultimo = { doc, actual, cat, opciones };
    const id = ++pedido;
    liberar();
    contenido = new THREE.Group();
    const fotos = { n: 0, listas: 0 };
    const alFoto = () => {
      if (id !== pedido) return;
      fotos.listas++;
      alProgreso?.(fotos.listas, fotos.n);
      dibujar();
    };
    const opc = { ...opciones, fotos, alFoto, modelos: [] };
    let base = 0;
    doc.pisos.forEach((p, j) => {
      if (opciones.pisos !== 'todos' && j !== actual) { base += M(p.salon.alto) + LOSA; return; }
      opc.ultimo = j === doc.pisos.length - 1 && j > 0;
      contenido.add(armarPiso(p, cat, opciones.pisos === 'todos' ? base : 0, opc));
      base += M(p.salon.alto) + LOSA + (opciones.pisos === 'todos' ? SEPARACION_TODOS : 0);
    });
    scene.add(contenido);
    caja = new THREE.Box3().setFromObject(contenido);
    alProgreso?.(fotos.listas, fotos.n);
    if (!mantenerVista) encuadrar();
    dibujar();
    if (opc.modelos.length) cargarModelos(opc.modelos, id, alFoto);
  }

  /** Vista en diagonal desde el frente (el lado de abajo del plano), viendo todo. */
  function encuadrar(desdeArriba = false) {
    const centro = caja.getCenter(new THREE.Vector3()), tam = caja.getSize(new THREE.Vector3());
    const radio = Math.max(2, tam.length() / 2);
    // Se usa el ángulo de visión más chico (en celular vertical es el horizontal).
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const dist = (radio / Math.sin(Math.min(vfov, hfov) / 2)) * 1.12;
    const dir = desdeArriba ? new THREE.Vector3(0, 1, 0.02) : new THREE.Vector3(-0.35, 0.75, 1);
    dir.normalize();
    controls.target.copy(centro);
    camera.position.copy(centro).addScaledVector(dir, dist * (desdeArriba ? 0.85 : 0.8));
    camera.near = Math.max(0.05, dist / 500); camera.far = dist * 20;
    camera.updateProjectionMatrix();
    controls.update();
    dibujar();
  }

  return {
    mostrar,
    actualizar(opciones) { if (ultimo) mostrar(ultimo.doc, ultimo.actual, ultimo.cat, { ...ultimo.opciones, ...opciones }, true); },
    encuadrar: () => encuadrar(false),
    desdeArriba: () => encuadrar(true),
    liberar,
    /** Para pruebas: cantidad de objetos y si la escena se dibujó. */
    info: () => {
      const conModelo = [];
      contenido?.traverse((o) => {
        if (!o.userData.modelo) return;
        // Tamaño sin la rotación de la máquina, y hacia dónde queda la pieza "frente" (si la tiene).
        const r = o.rotation.y; o.rotation.y = 0; o.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(o), centro = b.getCenter(new THREE.Vector3());
        let frente = null;
        o.traverse((x) => { if (x.isMesh && [].concat(x.material).some((mt) => mt?.name === 'frente')) frente = x; });
        let lado = null;
        if (frente) {
          const bf = new THREE.Box3();
          frente.geometry.computeBoundingBox();
          // Solo el grupo de índices de la pieza: se usa el centro de la caja del primitivo.
          bf.copy(frente.geometry.boundingBox).applyMatrix4(frente.matrixWorld);
          lado = Math.round((bf.getCenter(new THREE.Vector3()).z - centro.z) * 100);
        }
        o.rotation.y = r; o.updateMatrixWorld(true);
        conModelo.push({ nombre: o.userData.nombre, tam: b.getSize(new THREE.Vector3()).toArray().map((v) => Math.round(v * 100)), frenteZ: lado, apoyado: Math.round(b.min.y * 100) });
      });
      return { objetos: contenido ? contenido.children.length : 0, tocables: tocables.length, render: renderer.info.render, caja: caja.getSize(new THREE.Vector3()).toArray(), modelos: conModelo };
    },
    escena: scene,
    camara: camera,
  };
}
