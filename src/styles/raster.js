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

function nearSegment(x0, y0, x1, y1, x, y, r) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len));
  const ex = x0 + t * dx - x;
  const ey = y0 + t * dy - y;
  return ex * ex + ey * ey <= r * r;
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
  // Which cell centres a clip shape covers, worked out once per clip.
  const masks = new Map();
  const maskOf = (id) => {
    if (!masks.has(id)) {
      const pts = clips.get(id);
      const m = new Uint8Array(rows * cols);
      for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) m[row * cols + col] = inside(pts, (col + 0.5) * cell, (row + 0.5) * cell) ? 1 : 0;
      masks.set(id, m);
    }
    return masks.get(id);
  };
  for (const s of list) {
    const p = paint(s);
    if (!p) continue;
    if ((s.alpha ?? 1) < 0.3) continue;
    const r = Math.max(((s.width ?? 1) / 2), minStroke * cell);
    const mask = s.clip && clips.has(s.clip) ? maskOf(s.clip) : null;
    const pts = s.points;
    const n = pts.length;
    if (s.kind !== "stroke" && p.fill && s.closed) {
      // Even–odd fill row by row: a centre is inside when an odd number of
      // edge crossings lie to its right (the same rule as inside()).
      let y0 = Infinity, y1 = -Infinity;
      for (const [, y] of pts) {
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      const r0 = Math.max(0, Math.floor(y0 / cell));
      const r1 = Math.min(rows - 1, Math.ceil(y1 / cell));
      for (let row = r0; row <= r1; row++) {
        const y = (row + 0.5) * cell;
        const xs = [];
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const [xi, yi] = pts[i];
          const [xj, yj] = pts[j];
          if (yi > y !== yj > y) xs.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
        }
        if (xs.length < 2) continue;
        xs.sort((a, b) => a - b);
        const c0 = Math.max(0, Math.floor(xs[0] / cell));
        const c1 = Math.min(cols - 1, Math.ceil(xs[xs.length - 1] / cell));
        let k = 0;
        for (let col = c0; col <= c1; col++) {
          const x = (col + 0.5) * cell;
          while (k < xs.length && xs[k] <= x) k++;
          if ((xs.length - k) % 2 === 1 && (!mask || mask[row * cols + col])) grid[row][col] = p.fill;
        }
      }
    }
    if (s.kind !== "fill" && p.stroke) {
      // A stroke marks every centre within r of one of its segments.
      const last = s.closed ? n : n - 1;
      for (let i = 0; i < last; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % n];
        const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - r) / cell));
        const c1 = Math.min(cols - 1, Math.ceil((Math.max(ax, bx) + r) / cell));
        const r0 = Math.max(0, Math.floor((Math.min(ay, by) - r) / cell));
        const r1 = Math.min(rows - 1, Math.ceil((Math.max(ay, by) + r) / cell));
        for (let row = r0; row <= r1; row++) {
          for (let col = c0; col <= c1; col++) {
            if (mask && !mask[row * cols + col]) continue;
            if (nearSegment(ax, ay, bx, by, (col + 0.5) * cell, (row + 0.5) * cell, r)) grid[row][col] = p.stroke;
          }
        }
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
