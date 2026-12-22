// SVG helpers shared by the vector styles.

const f = (n) => Math.round(n * 100) / 100;

/** A smooth path through the points (Catmull–Rom as cubic Béziers). */
export function smoothPath(points, closed) {
  const n = points.length;
  if (n === 0) return "";
  if (n < 3) return `M${points.map(([x, y]) => `${f(x)} ${f(y)}`).join("L")}${closed ? "Z" : ""}`;
  const at = (i) => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/** A straight polyline path. */
export function polyPath(points, closed) {
  return `M${points.map(([x, y]) => `${f(x)} ${f(y)}`).join("L")}${closed ? "Z" : ""}`;
}

export function escapeXml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/**
 * Shapes → SVG elements with clip paths for the irises. `paint(shape)`
 * returns { fill, stroke, width, opacity, path? } or null to skip a shape.
 */
export function drawShapes(list, paint, uid) {
  const defs = [];
  const body = [];
  const ids = new Map();
  for (const s of list) {
    if (s.id) {
      const id = `${uid}-${s.id}`;
      ids.set(s.id, id);
      defs.push(`<clipPath id="${id}"><path d="${polyPath(s.points, true)}"/></clipPath>`);
    }
  }
  for (const s of list) {
    const p = paint(s);
    if (!p) continue;
    const d = p.path ?? (s.role === "lips" || s.role === "brow" ? smoothPath(s.points, s.closed) : smoothPath(s.points, s.closed));
    const attrs = [
      `d="${d}"`,
      `fill="${s.kind === "stroke" ? "none" : (p.fill ?? "none")}"`,
      s.kind === "fill" ? `stroke="${p.edge ?? "none"}"` : `stroke="${p.stroke ?? "none"}"`,
      `stroke-width="${f(p.width ?? s.width ?? 1)}"`,
      'stroke-linecap="round" stroke-linejoin="round"',
    ];
    const opacity = (s.alpha ?? 1) * (p.opacity ?? 1);
    if (opacity < 1) attrs.push(`opacity="${f(opacity)}"`);
    if (s.clip && ids.has(s.clip)) attrs.push(`clip-path="url(#${ids.get(s.clip)})"`);
    body.push(`<path data-feature="${s.feature}" ${attrs.join(" ")}/>`);
  }
  return { defs: defs.join(""), body: body.join("") };
}
