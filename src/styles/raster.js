// Shapes onto a pixel grid: the Pixel style and the sprite frames are both
// drawn this way. The topmost shape covering a cell's centre gives its colour.

function inside(points, x, y) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function nearLine(points, x, y, r, closed) {
  const n = points.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len));
    const ex = x0 + t * dx - x;
    const ey = y0 + t * dy - y;
    if (ex * ex + ey * ey <= r * r) return true;
  }
  return false;
}

/**
 * A grid of colours (null = empty) `cols` wide over a box. `paint(shape)`
 * returns { fill, stroke } colours (or null to skip); a stroke is at least
 * `minStroke` cells thick so thin lines survive large pixels.
 */
export function rasterize(list, box, cols, paint, minStroke = 0.5) {
  const cell = box.width / cols;
  const rows = Math.round(box.height / cell);
  const grid = Array.from({ length: rows }, () => Array(cols).fill(null));
  const clips = new Map(list.filter((s) => s.id).map((s) => [s.id, s.points]));
  for (const s of list) {
    const p = paint(s);
    if (!p) continue;
    if ((s.alpha ?? 1) < 0.3 && s.role !== "stubble") continue;
    const r = Math.max(((s.width ?? 1) / 2), minStroke * cell);
    // Only the cells under the shape's box (plus the stroke) can change.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of s.points) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    const c0 = Math.max(0, Math.floor((x0 - r) / cell));
    const c1 = Math.min(cols - 1, Math.ceil((x1 + r) / cell));
    const r0 = Math.max(0, Math.floor((y0 - r) / cell));
    const r1 = Math.min(rows - 1, Math.ceil((y1 + r) / cell));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const x = (col + 0.5) * cell;
        const y = (row + 0.5) * cell;
        if (s.clip && clips.has(s.clip) && !inside(clips.get(s.clip), x, y)) continue;
        if (s.kind !== "stroke" && p.fill && s.closed && inside(s.points, x, y)) grid[row][col] = p.fill;
        if (s.kind !== "fill" && p.stroke && nearLine(s.points, x, y, r, s.closed)) grid[row][col] = p.stroke;
      }
    }
  }
  return { grid, cell, rows, cols };
}

/** A grid as SVG rects, runs of one colour merged per row. */
export function gridToSvg({ grid, cell }, feature = "face") {
  const out = [];
  grid.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === c) end++;
      if (c) out.push(`<rect data-feature="${feature}" x="${+(x * cell).toFixed(2)}" y="${+(y * cell).toFixed(2)}" width="${+((end - x) * cell + 0.02).toFixed(2)}" height="${+(cell + 0.02).toFixed(2)}" fill="${c}"/>`);
      x = end;
    }
  });
  return out.join("");
}

/** A one-cell outline of `ink` around everything drawn (the sprite look). */
export function outline(raster, ink) {
  const { grid, rows, cols } = raster;
  const out = grid.map((row) => row.slice());
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (grid[y][x]) continue;
      const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => grid[y + dy]?.[x + dx]);
      if (n) out[y][x] = ink;
    }
  }
  return { ...raster, grid: out };
}
