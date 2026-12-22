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

// Single hairs: a beard or a head of hair is hundreds of them.
export const FINE_ROLES = new Set(["strand", "beard_hair", "hair_stray"]);

const g = (n) => Math.round(n * 10) / 10;

/**
 * A short hair: a line, or one quadratic curve through its middle point. A
 * tenth of a unit is finer than a pixel at any size the face is shown.
 */
export function hairPath(points) {
  const n = points.length;
  if (n === 2) return `M${g(points[0][0])} ${g(points[0][1])}L${g(points[1][0])} ${g(points[1][1])}`;
  if (n !== 3) return smoothPath(points, false);
  const [[x0, y0], [x1, y1], [x2, y2]] = points;
  return `M${g(x0)} ${g(y0)}Q${g(2 * x1 - (x0 + x2) / 2)} ${g(2 * y1 - (y0 + y2) / 2)} ${g(x2)} ${g(y2)}`;
}

/**
 * Shapes → SVG elements with clip paths for the irises. `paint(shape)`
 * returns { fill, stroke, width, opacity, strokeOpacity?, path? } or null to
 * skip a shape.
 *
 * A shape painted with only a fill or only a stroke carries its opacity as
 * fill- or stroke-opacity. Such neighbours that differ only in colour, width
 * and outline share one group: the group holds the common attributes, each
 * path is still painted on its own, so overlapping hairs darken as before.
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
  let run = null;
  const flush = () => {
    if (!run) return;
    if (run.paths.length === 1) {
      body.push(`<path data-feature="${run.feature}" ${run.attrs} stroke="${run.stroke}" stroke-width="${run.width}" d="${run.paths[0].d}"/>`);
    } else {
      const children = run.paths.map((c) => {
        const own = (c.stroke !== run.stroke ? ` stroke="${c.stroke}"` : "") + (c.width !== run.width ? ` stroke-width="${c.width}"` : "");
        return `<path${own} d="${c.d}"/>`;
      });
      body.push(`<g data-feature="${run.feature}" ${run.attrs} stroke="${run.stroke}" stroke-width="${run.width}">${children.join("")}</g>`);
    }
    run = null;
  };
  for (const s of list) {
    const p = paint(s);
    if (!p) continue;
    const d = p.path ?? (FINE_ROLES.has(s.role) ? hairPath(s.points) : smoothPath(s.points, s.closed));
    const fill = s.kind === "stroke" ? "none" : (p.fill ?? "none");
    const stroke = s.kind === "fill" ? (p.edge ?? "none") : (p.stroke ?? "none");
    const width = f(p.width ?? s.width ?? 1);
    const opacity = (s.alpha ?? 1) * (p.opacity ?? 1);
    const strokeOpacity = p.strokeOpacity ?? 1;
    const attrs = [`fill="${fill}"`, 'stroke-linecap="round" stroke-linejoin="round"'];
    let groups = true;
    if (fill === "none") {
      if (opacity * strokeOpacity < 1) attrs.push(`stroke-opacity="${f(opacity * strokeOpacity)}"`);
    } else if (stroke === "none") {
      if (opacity < 1) attrs.push(`fill-opacity="${f(opacity)}"`);
    } else {
      // A fill under a stroke: only a whole-element opacity keeps the stroke
      // from showing the fill through it.
      groups = false;
      if (opacity < 1) attrs.push(`opacity="${f(opacity)}"`);
      if (strokeOpacity < 1) attrs.push(`stroke-opacity="${f(strokeOpacity)}"`);
    }
    if (s.clip && ids.has(s.clip)) attrs.push(`clip-path="url(#${ids.get(s.clip)})"`);
    const key = attrs.join(" ");
    if (!groups) {
      flush();
      body.push(`<path data-feature="${s.feature}" ${key} stroke="${stroke}" stroke-width="${width}" d="${d}"/>`);
      continue;
    }
    if (run && (run.attrs !== key || run.feature !== s.feature)) flush();
    if (!run) run = { feature: s.feature, attrs: key, stroke, width, paths: [] };
    run.paths.push({ d, stroke, width });
  }
  flush();
  return { defs: defs.join(""), body: body.join("") };
}
