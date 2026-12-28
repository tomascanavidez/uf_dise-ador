// Geometría 2D en centímetros. Puntos como [x, y].
const EPS = 0.5; // medio centímetro de tolerancia: apoyar contra la pared o contra otra máquina no es superponer

export const rad = (g) => (g * Math.PI) / 180;
export const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Esquinas de un rectángulo de centro (cx, cy), ancho w (eje x), largo l (eje y), rotado rot grados. */
export function esquinas(cx, cy, w, l, rot = 0) {
  const c = Math.cos(rad(rot)), s = Math.sin(rad(rot));
  const hw = w / 2, hl = l / 2;
  return [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}

export function caja(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Área con signo: positiva si los puntos van en sentido horario (con y hacia abajo). */
export function areaFirmada(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function puntoEnPoligono([x, y], poly) {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

/** ¿Los segmentos ab y cd se cruzan (sin contar los extremos que se tocan)? */
export function segmentosCruzan(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

/** Separating Axis Theorem para dos polígonos convexos. Tocarse no cuenta como superponer. */
export function seSuperponen(A, B) {
  for (const poly of [A, B]) {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
      const nx = p2[1] - p1[1], ny = p1[0] - p2[0];
      const len = Math.hypot(nx, ny) || 1;
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const [x, y] of A) { const p = (x * nx + y * ny) / len; minA = Math.min(minA, p); maxA = Math.max(maxA, p); }
      for (const [x, y] of B) { const p = (x * nx + y * ny) / len; minB = Math.min(minB, p); maxB = Math.max(maxB, p); }
      if (maxA - EPS <= minB || maxB - EPS <= minA) return false;
    }
  }
  return true;
}

/** ¿El rectángulo (4 esquinas) queda completamente dentro del polígono del salón? */
export function rectDentro(rect, poly) {
  // Se achica medio centímetro hacia el centro para que apoyar contra la pared valga.
  const cx = rect.reduce((s, p) => s + p[0], 0) / 4, cy = rect.reduce((s, p) => s + p[1], 0) / 4;
  const r = rect.map(([x, y]) => {
    const d = Math.hypot(x - cx, y - cy) || 1;
    return [x - ((x - cx) / d) * EPS * 2, y - ((y - cy) / d) * EPS * 2];
  });
  if (!r.every((p) => puntoEnPoligono(p, poly))) return false;
  // Una esquina del salón metida dentro del rectángulo (salón en L).
  if (poly.some((p) => puntoEnPoligono(p, r))) return false;
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < poly.length; j++) {
      if (segmentosCruzan(r[i], r[(i + 1) % 4], poly[j], poly[(j + 1) % poly.length])) return false;
    }
  }
  return true;
}

/** Proyección de p sobre el segmento ab: t (0..largo) y distancia. */
export function proyectar(p, a, b) {
  const L = dist(a, b) || 1;
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  const t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
  const tc = Math.max(0, Math.min(L, t));
  const q = [a[0] + ux * tc, a[1] + uy * tc];
  return { t: tc, d: dist(p, q), punto: q };
}

export const redondear = (v, paso) => (paso > 0 ? Math.round(v / paso) * paso : Math.round(v * 10) / 10);
