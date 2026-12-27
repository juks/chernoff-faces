// Geometry of a face: parameters and appearance → a list of shapes in a
// 120 × 140 box. Every style draws the same shapes its own way (strokes,
// fills, a jittered pencil, pixels), so one move of the face is the same in
// every style.
//
// A shape: { feature, role, kind: "fill" | "stroke" | "both", points, closed,
//            width, clip?, id?, alpha?, tone?, weight?, keep? }
// `feature` names the part of the face (for tooltips), `role` the material
// (skin, ink, hair, iris…), which a style turns into a colour. `tone` (0–2)
// varies the colour of a hair; `weight` (0–1) tells a style how strong a
// mass is; `keep` marks the lines a coarse style must not drop.

import { grows } from "./params.js";
import { noise1, rng } from "./random.js";

export const VIEW = Object.freeze({ width: 120, height: 140 });

/** Which parameters each feature shows: the core needs it for the tooltips. */
export const FEATURE_PARAMS = Object.freeze({
  brows: ["brow_raise", "brow_slope", "brow_knit"],
  eyes: ["eye_open", "eye_size", "eye_shift", "eye_uneven", "pupil_x", "pupil_y", "fatigue"],
  mouth: ["mouth_curve", "mouth_open", "mouth_width"],
  face: ["face_width", "flush"],
  hair: ["hair", "hair_messy"],
  beard: ["beard"],
  glasses: ["glasses"],
  acne: ["acne"],
  bruises: ["bruises"],
});

const TAU = Math.PI * 2;

function ellipse(cx, cy, rx, ry, n = 28, from = 0, to = TAU) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}

function quad(p0, c, p1, n = 12) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    pts.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
  }
  return pts;
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// The head: the top is half an ellipse, the jaw a superellipse whose exponent
// sets how square it is (a man's jaw is squarer, a child's round).
function headOutline(cx, cy, rx, ryTop, ryBottom, square, n = 48) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n;
    const c = Math.cos(a);
    const s = Math.sin(a);
    if (s < 0) {
      pts.push([cx + rx * c, cy + ryTop * s]);
    } else {
      const e = 2 / square;
      pts.push([cx + rx * Math.sign(c) * Math.pow(Math.abs(c), e), cy + ryBottom * Math.pow(s, e)]);
    }
  }
  return pts;
}

/**
 * A point-in-polygon test for many points against one polygon: the edges are
 * bucketed by height once, so a test walks only the edges at its y. The
 * answer is the same as the even–odd test over all edges.
 */
export function insideTest(points) {
  const n = points.length;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [, y] of points) {
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const band = Math.max(0.5, (y1 - y0) / 64);
  const count = Math.max(1, Math.ceil((y1 - y0) / band) + 1);
  const buckets = Array.from({ length: count }, () => []);
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi === yj) continue;
    const from = Math.floor((Math.min(yi, yj) - y0) / band);
    const to = Math.floor((Math.max(yi, yj) - y0) / band);
    const edge = [xi, yi, xj, yj];
    for (let b = from; b <= to; b++) buckets[b].push(edge);
  }
  return (x, y) => {
    if (!(y >= y0 && y <= y1)) return false;
    let hit = false;
    for (const [xi, yi, xj, yj] of buckets[Math.floor((y - y0) / band)]) {
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
}

function bbox(points) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/** A polyline resampled to n points evenly spaced along its length. */
function resample(points, n) {
  const seg = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    seg.push(d);
    total += d;
  }
  if (!total) return points.slice();
  const out = [];
  let i = 0;
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1);
    while (i < seg.length - 1 && acc + seg[i] < target) acc += seg[i++];
    const f = seg[i] ? Math.min(1, (target - acc) / seg[i]) : 0;
    const a = points[i];
    const b = points[i + 1];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

// ---- Tousled hair ---------------------------------------------------------
//
// `hair_messy` is a metric like any other, so a messy head must change
// smoothly with it: the tufts sit at seeded places and only their height
// follows the value, and stray hairs fade in one by one.

/**
 * A hair contour with tufts: each point moves away from `center` (or along
 * `dir`) by seeded triangular tufts scaled by `amount`; the ends stay put so
 * the contour still meets the rest of the hair.
 */
function tousle(points, { amount, seed, size, center, dir, count = 9, soft = false }) {
  if (amount <= 0.002) return points;
  const pts = resample(points, Math.max(points.length, soft ? 120 : 72));
  const r = rng(seed);
  const tufts = Array.from({ length: count }, () => ({ at: r(), width: 0.03 + 0.05 * r(), height: 0.4 + 0.6 * r() }));
  const frizz = noise1(seed + 7);
  const volume = noise1(seed + 17);
  const n = pts.length;
  return pts.map(([x, y], i) => {
    const t = i / (n - 1);
    let k = 0;
    if (soft) {
      // Uncombed rather than tousled: an uneven, fluffy volume with fine
      // frizz along the edge, and no spikes.
      k = 0.7 * (0.5 + 0.5 * volume(t * 6)) + 0.28 * frizz(t * 70);
    } else {
      for (const tf of tufts) k = Math.max(k, tf.height * Math.max(0, 1 - Math.abs(t - tf.at) / tf.width));
      k += 0.22 * frizz(t * 26);
    }
    const taper = Math.min(1, Math.sin(Math.PI * t) * 2.5);
    const d = amount * size * k * taper;
    let ux;
    let uy;
    if (dir) {
      [ux, uy] = dir;
    } else {
      const dx = x - center[0];
      const dy = y - center[1];
      const l = Math.hypot(dx, dy) || 1;
      ux = dx / l;
      uy = dy / l;
    }
    return [x + ux * d, y + uy * d];
  });
}

/** Stray hairs sticking out of a contour; they fade in as `amount` grows. */
function strays(contour, { amount, seed, center, count, length, from = 0.06, to = 0.94, inward = 2.5 }) {
  if (amount <= 0.02) return [];
  const r = rng(seed + 91);
  const out = [];
  for (let i = 0; i < count; i++) {
    const threshold = r();
    const t = from + (to - from) * r();
    const turn = (r() - 0.5) * 1.3;
    const grow = 0.55 + 0.7 * r();
    const curl = r() - 0.5;
    const alpha = smoothstep(threshold * 0.85, threshold * 0.85 + 0.15, amount);
    if (alpha <= 0) continue;
    const [x, y] = contour[Math.round(t * (contour.length - 1))];
    const dx = x - center[0];
    const dy = y - center[1];
    const l = Math.hypot(dx, dy) || 1;
    const a = Math.atan2(dy, dx) + turn;
    const len = length * grow * (0.45 + 0.55 * amount);
    const start = [x - (dx / l) * inward, y - (dy / l) * inward];
    const end = [x + Math.cos(a) * len, y + Math.sin(a) * len];
    const bend = curl * len * 0.9;
    const mid = [(start[0] + end[0]) / 2 - Math.sin(a) * bend, (start[1] + end[1]) / 2 + Math.cos(a) * bend];
    out.push({ feature: "hair", role: "hair_stray", kind: "stroke", points: quad(start, mid, end, 6), closed: false, width: 0.9, alpha });
  }
  return out;
}

/** Long thin hairs floating out of uncombed hair, each a loose S-curve; they fade in one by one. */
function flyaways(contour, { amount, seed, center, count, length, inward = 3 }) {
  if (amount <= 0.02) return [];
  const r = rng(seed + 57);
  const out = [];
  for (let i = 0; i < count; i++) {
    const threshold = r();
    const t = 0.05 + 0.9 * r();
    const turn = (r() - 0.5) * 1.4;
    const grow = 0.6 + 0.8 * r();
    const wave = (r() < 0.5 ? -1 : 1) * (0.5 + r());
    const alpha = smoothstep(threshold * 0.85, threshold * 0.85 + 0.15, amount);
    if (alpha <= 0) continue;
    const [x, y] = contour[Math.round(t * (contour.length - 1))];
    const dx = x - center[0];
    const dy = y - center[1];
    const l = Math.hypot(dx, dy) || 1;
    const a = Math.atan2(dy, dx) + turn;
    const len = length * grow * (0.4 + 0.6 * amount);
    const start = [x - (dx / l) * inward, y - (dy / l) * inward];
    const mid = [x + Math.cos(a) * len * 0.5, y + Math.sin(a) * len * 0.5];
    const end = [x + Math.cos(a) * len, y + Math.sin(a) * len];
    const nx = -Math.sin(a) * wave * len * 0.22;
    const ny = Math.cos(a) * wave * len * 0.22;
    const c1 = [(start[0] + mid[0]) / 2 + nx, (start[1] + mid[1]) / 2 + ny];
    const c2 = [(mid[0] + end[0]) / 2 - nx, (mid[1] + end[1]) / 2 - ny];
    out.push({ feature: "hair", role: "hair_stray", kind: "stroke", points: [...quad(start, c1, mid, 6), ...quad(mid, c2, end, 6).slice(1)], closed: false, width: 0.6, alpha });
  }
  return out;
}

/**
 * Hairs filling a region: a seeded grid of roots; a root shows when the
 * density passes its threshold (fading in, so nothing pops), and grows along
 * `angle(x, y)` to `length`.
 */
function hairs(region, o) {
  const [x0, y0, x1, y1] = bbox(region);
  const inside = insideTest(region);
  const r = rng(o.seed);
  const out = [];
  const s = o.spacing;
  let row = 0;
  for (let y = y0 + s * 0.4; y < y1; y += s * 0.87, row++) {
    for (let x = x0 + (row % 2 ? s * 0.5 : 0); x < x1; x += s) {
      const px = x + (r() - 0.5) * s * 0.9;
      const py = y + (r() - 0.5) * s * 0.9;
      const threshold = r();
      const spread = r() - 0.5;
      const grow = 0.6 + 0.8 * r();
      const curl = r() - 0.5;
      const tone = Math.floor(r() * 3);
      if (threshold > o.density + 0.05 || !inside(px, py)) continue;
      const alpha = smoothstep(threshold, threshold + 0.05, o.density);
      if (alpha <= 0) continue;
      const a = o.angle(px, py) + spread * o.spread;
      const len = o.length * grow;
      const end = [px + Math.cos(a) * len, py + Math.sin(a) * len];
      const bend = curl * o.curl * len;
      const mid = [(px + end[0]) / 2 - Math.sin(a) * bend, (py + end[1]) / 2 + Math.cos(a) * bend];
      const points = len < 0.9 ? [[px, py], end] : [[px, py], mid, end];
      out.push({ feature: o.feature, role: o.role, kind: "stroke", points, closed: false, width: o.width, alpha, tone });
    }
  }
  return out;
}

// ---- Proportions ----------------------------------------------------------

// The most eye_shift and eye_uneven can do: how far one eye goes up and the
// other down, and the share of its size that one gains and the other loses.
// Small on purpose, as on a living face: more looks like a broken picture.
const EYE_RISE = 1.5;
const EYE_GROW = 0.12;

/** The proportions of a face: where everything sits. */
export function layout(p, look) {
  const child = look.age === "child";
  const female = look.gender === "female";
  const cx = 60;
  const cy = child ? 74 : 70;
  const rx = (child ? 32 : 28) + (child ? 5 : 9) * p.face_width - (female ? 2 : 0);
  const ryTop = child ? 42 : 44;
  const ryBottom = child ? 37 : female ? 44 : 46;
  const square = child ? 2.1 : female ? 2.2 : 2.9;
  const eyeY = child ? cy + 2 : cy - 6;
  const eyeDx = (child ? 12 : 12.5) + 3 * p.face_width;
  const eyeRx = (child ? 7.5 : 5.8) + 2 * p.eye_size;
  const open = p.eye_open * (1 - 0.6 * p.fatigue);
  const eyeRy = Math.max(0.35, eyeRx * (female || child ? 0.68 : 0.6) * open);
  const noseY = child ? cy + 12 : cy + 15;
  const mouthY = child ? cy + 22 : cy + 27;
  const mouthW = (child ? 7 : 8.5) + 7 * p.mouth_width;
  const top = cy - ryTop;
  // The side that was hit first; the plaster goes on the other cheek.
  const hurt = rng(look.seed * 521 + 3)() < 0.5 ? -1 : 1;
  // The eye that is higher, or larger, when the two are not the same.
  const odd = rng(look.seed * 347 + 11)() < 0.5 ? -1 : 1;
  // Each eye by its side, -1 or 1: `k` is its size against an equal pair. The
  // brow and the bruise of an eye go where the eye goes, glasses do not.
  const eye = (side) => {
    const sign = side === odd ? 1 : -1;
    const k = 1 + sign * EYE_GROW * p.eye_uneven;
    return { x: cx + side * eyeDx, y: eyeY - sign * EYE_RISE * p.eye_shift, rx: eyeRx * k, ry: Math.max(0.35, eyeRy * k), k };
  };
  const eyeAt = { [-1]: eye(-1), 1: eye(1) };
  return { child, female, cx, cy, rx, ryTop, ryBottom, square, eyeY, eyeDx, eyeRx, eyeAt, noseY, mouthY, mouthW, top, hurt };
}

/** Half the width of the head at height y (0 above the crown or below the chin). */
function headHalf(L, y) {
  if (y <= L.cy) {
    const k = (L.cy - y) / L.ryTop;
    return k >= 1 ? 0 : L.rx * Math.sqrt(1 - k * k);
  }
  const e = 2 / L.square;
  const k = (y - L.cy) / L.ryBottom;
  if (k >= 1) return 0;
  const s = Math.pow(k, 1 / e);
  return L.rx * Math.pow(Math.sqrt(1 - s * s), e);
}

/** Hairline points above the middle of the head kept `inset` inside its edge, so no gap opens at the temples. */
function inHead(L, pts, inset = 1.5) {
  return pts.map(([x, y]) => {
    if (y >= L.cy) return [x, y];
    const lim = Math.max(0, headHalf(L, y) - inset);
    return [L.cx + Math.max(-lim, Math.min(lim, x - L.cx)), y];
  });
}

/**
 * Where the mouth is: corners, the curve's control point, how far it drops
 * open. `laugh` is the shape of an open mouth: 1 a bowl under a smile, 0 the
 * round mouth of fright; only corners well up make a laugh.
 */
function mouthGeometry(L, p) {
  const { cx, mouthY, mouthW } = L;
  const c = (p.mouth_curve - 0.5) * 2;
  const lift = -c * 6;
  const left = [cx - mouthW, mouthY + lift];
  const right = [cx + mouthW, mouthY + lift];
  const ctrl = [cx, mouthY - lift * 0.9 + c * 1.5];
  const open = p.mouth_open > 0.04;
  const drop = open ? 2 + 13 * p.mouth_open : 0;
  const laugh = smoothstep(0.35, 0.8, c);
  // The lowest point of the lips, closed or open.
  const bottom = 0.5 * (mouthY + lift) + 0.5 * ctrl[1] + drop;
  return { c, lift, left, right, ctrl, open, drop, laugh, bottom };
}

// ---- Body -----------------------------------------------------------------

function body(L) {
  const { cx, cy, rx, ryBottom } = L;
  const chin = cy + ryBottom;
  const nw = rx * (L.child ? 0.4 : L.female ? 0.36 : 0.45);
  const shoulder = Math.min(VIEW.height - 6, chin + (L.child ? 12 : 11));
  const neck = [[cx - nw, cy + ryBottom * 0.4], [cx + nw, cy + ryBottom * 0.4], [cx + nw + 0.6, shoulder + 3], [cx - nw - 0.6, shoulder + 3]];
  const sw = rx + (L.child ? 16 : 22);
  const shirt = [
    [cx - sw, VIEW.height + 3],
    [cx - sw + 0.5, shoulder + 10],
    ...quad([cx - sw + 3, shoulder + 5], [cx - nw - 9, shoulder - 1], [cx - nw - 1, shoulder - 0.5], 6),
    ...quad([cx - nw, shoulder], [cx, shoulder + 7], [cx + nw, shoulder], 8).slice(1, -1),
    ...quad([cx + nw + 1, shoulder - 0.5], [cx + nw + 9, shoulder - 1], [cx + sw - 3, shoulder + 5], 6),
    [cx + sw - 0.5, shoulder + 10],
    [cx + sw, VIEW.height + 3],
  ];
  return [
    { feature: "body", role: "skin", kind: "both", points: neck, closed: true, width: 1.4 },
    { feature: "body", role: "cloth", kind: "both", points: shirt, closed: true, width: 1.4 },
  ];
}

// ---- Hair -----------------------------------------------------------------
//
// Hair is a tone under many strands, like the beard. A man's hair follows the
// `hair` metric from a buzz cut to hair on the shoulders, and long hair is a
// little shaggy by itself; `hair_messy` tousles any hair on top of that.

/** How far a man's hair has grown past the ears: 0 short … 1 on the shoulders. */
const longness = (h) => smoothstep(0.45, 1, h);

/** How tousled the hair is: the metric, plus the shag long hair has by itself. */
function shag(L, p, look) {
  const own = L.child || L.female || !grows(look) ? 0 : 0.45 * longness(p.hair);
  return 1 - (1 - p.hair_messy) * (1 - own);
}

/** Strands over a hair region, combed away from `from` and falling lower down. */
function strands(L, region, { seed, from, length, density, messy, fall = 0.7, spacing = 2.3 }) {
  const down = Math.PI / 2;
  return hairs(region, {
    seed, spacing, density, length, width: 0.6,
    spread: 0.3 + 1.1 * messy, curl: 0.12 + 0.45 * messy,
    feature: "hair", role: "strand",
    angle: (x, y) => {
      let a = Math.atan2(y - from[1], x - from[0]);
      if (a < -down) a += TAU;
      const w = fall * smoothstep(L.top + 4, L.cy + 12, y);
      return a + (down - a) * w;
    },
  });
}

function hairBack(L, p, look) {
  // Long hair falls behind the head: a woman's always, a man's when it grew
  // long, a girl's in two bunches.
  const { cx, cy, rx, ryTop, top } = L;
  const messy = shag(L, p, look);
  const seed = look.seed * 131 + 5;
  if (L.child && L.female) {
    return [-1, 1].flatMap((side) => {
      const bx = cx + side * (rx + 5);
      const bunch = tousle(ellipse(bx, cy - 6, 6, 10, 20), { amount: messy, seed: seed + side, size: 3, center: [bx, cy - 6], soft: true });
      return [
        { feature: "hair", role: "hair", kind: "both", points: bunch, closed: true, width: 1.2 },
        ...strands(L, bunch, { seed: seed + 7 + side, from: [cx + side * (rx + 1), cy - 14], length: 4, density: 0.45, messy, fall: 0.3, spacing: 2 }),
        { feature: "hair", role: "cloth", kind: "both", points: ellipse(cx + side * (rx + 0.5), cy - 12, 2.6, 2.6, 12), closed: true, width: 1 },
      ];
    });
  }
  let pts;
  let length;
  if (L.female && !L.child) {
    const outer = [
      ...ellipse(cx, cy - 2, rx + 6.5, ryTop + 5, 28, Math.PI * 0.94, Math.PI * 2.06),
      [cx + rx + 8.5, cy + 20],
      [cx + rx + 8, cy + 38],
      [cx + rx + 5, cy + 52],
    ];
    pts = [
      ...tousle(outer, { amount: messy, seed, size: 5, center: [cx, cy + 4], soft: true }),
      [cx + rx + 0.5, cy + 59],
      [cx + rx - 5, cy + 54],
      [cx + rx * 0.35, cy + 51],
      [cx - rx * 0.35, cy + 51],
      [cx - rx + 5, cy + 54],
      [cx - rx - 0.5, cy + 59],
      [cx - rx - 5, cy + 52],
      [cx - rx - 8, cy + 38],
      [cx - rx - 8.5, cy + 20],
    ];
    length = 9;
  } else if (grows(look) && p.hair > 0.55) {
    // Grown past the collar: it hangs behind the neck, the ends uneven.
    const len = (p.hair - 0.55) / 0.45;
    const y = cy + 6 + 44 * len;
    const side = rx + 5 + 3 * len;
    const outer = [...ellipse(cx, cy - 2, rx + 4, ryTop + 4, 24, Math.PI, TAU), [cx + side, cy + 8], [cx + side + 1.2, (cy + 8 + y) / 2], [cx + side - 0.5, y - 4]];
    const ends = tousle([[cx + side - 1, y - 2], [cx + rx * 0.4, y + 3], [cx - rx * 0.4, y + 3], [cx - side + 1, y - 2]], { amount: 0.6 + 0.4 * messy, seed: seed + 9, size: 7, dir: [0, 1], count: 10 });
    pts = [...tousle(outer, { amount: messy, seed, size: 4.5, center: [cx, cy], count: 10 }), ...ends, [cx - side + 0.5, y - 4], [cx - side - 1.2, (cy + 8 + y) / 2], [cx - side, cy + 8]];
    length = 6 + 5 * len;
  } else {
    return [];
  }
  return [
    { feature: "hair", role: "hair", kind: "both", points: pts, closed: true, width: 1.2 },
    ...strands(L, pts, { seed: seed + 3, from: [cx, top - 30], length, density: 0.4, messy, fall: 0.9, spacing: 2.6 }),
  ];
}

/** Hair on the head: its tone, strands and, when tousled, tufts and strays. */
function scalp(L, p, look, { outer, hairline, from, length, density, fall, strayLength, center, ragged = 0 }) {
  const messy = shag(L, p, look);
  const seed = look.seed * 977 + 11;
  // A woman's or a girl's hair gets uncombed (fluffy, with flyaway hairs and
  // loose locks on the face); a man's or a boy's gets tousled (tufts, strays).
  const soft = L.female;
  const tousled = tousle(outer, { amount: messy, seed, size: L.child ? 4.5 : 5.5, center, count: 11, soft });
  // Locks fall over the forehead when the hair is a mess; long hair has
  // uneven ends of its own.
  const fringe = tousle(hairline, { amount: 1 - (1 - messy) * (1 - ragged), seed: seed + 3, size: 3.2, dir: [0, 1], count: 6 + Math.round(6 * ragged), soft });
  const region = [...tousled, ...fringe];
  const loose = soft
    ? [
        ...flyaways(tousled, { amount: messy, seed, center, count: 14, length: strayLength * 1.5 }),
        ...flyaways(fringe, { amount: messy, seed: seed + 1, center: [L.cx, L.top - 40], count: 3, length: strayLength * 1.9, inward: 2 }),
      ]
    : [
        ...strays(tousled, { amount: messy, seed, center, count: 9, length: strayLength }),
        ...strays(fringe, { amount: messy, seed: seed + 1, center: [L.cx, L.top - 20], count: 4, length: strayLength * 0.8, inward: 1.5 }),
      ];
  return [
    { feature: "hair", role: "hair", kind: "both", points: region, closed: true, width: 1.2 },
    ...strands(L, region, { seed: seed + 13, from, length, density, messy, fall }),
    ...loose,
  ];
}

function hairFront(L, p, look) {
  const { cx, cy, rx, ryTop, top } = L;
  if (L.child) {
    // A rounded crop with short jagged bangs and a cowlick.
    const outer = ellipse(cx, cy - 3, rx + 1.8, ryTop + 2.5, 28, Math.PI, TAU);
    const hairline = [[cx + rx + 1.4, cy - 1], [cx + rx - 2.6, cy - 2], [cx + rx - 3.6, top + 24]];
    const n = 8;
    for (let i = 0; i <= n; i++) {
      const x = cx + rx - 6 - (i * 2 * (rx - 6)) / n;
      hairline.push([x, top + (i % 2 ? 16 : 20.5) + (L.female ? 1.5 : 0)]);
    }
    hairline.push([cx - rx + 3.6, top + 24], [cx - rx + 2.6, cy - 2], [cx - rx - 1.4, cy - 1]);
    const out = scalp(L, p, look, {
      outer,
      hairline: inHead(L, hairline, 1.2),
      from: [cx + 1, top + 3],
      length: 2.8,
      density: 0.45,
      fall: 0.4,
      strayLength: 6,
      center: [cx, cy - 6],
    });
    const curl = [[cx - 2, top - 0.5], [cx - 1.5, top - 5], [cx + 2.5, top - 8], [cx + 1.6, top - 3.5], [cx + 2.2, top - 0.5]];
    out.push({ feature: "hair", role: "hair", kind: "both", points: curl, closed: true, width: 1.1 });
    return out;
  }
  if (L.female) {
    // A side parting; the long side sweeps over the brow and frames the cheek.
    const outer = [...ellipse(cx, cy - 2, rx + 3, ryTop + 3.5, 28, Math.PI, TAU), [cx + rx + 3.2, cy + 6], [cx + rx + 2, cy + 22]];
    const hairline = inHead(L, [
      [cx + rx - 1, cy + 30],
      [cx + rx - 3.6, cy + 14],
      [cx + rx - 4.6, cy - 2],
      [cx + rx - 6, top + 27],
      ...quad([cx + rx - 8, top + 22], [cx + 6, top + 19], [cx - 6, top + 7.5], 8),
      [cx - 7.5, top + 5],
      ...quad([cx - 9, top + 7.5], [cx - rx + 6, top + 12], [cx - rx + 4.5, top + 26], 8),
      [cx - rx + 3.4, cy - 2],
      [cx - rx + 2.6, cy + 12],
      [cx - rx - 0.5, cy + 20],
      [cx - rx - 3.2, cy + 5],
    ]);
    return scalp(L, p, look, { outer, hairline, from: [cx - 7.5, top + 5], length: 6.5, density: 0.4, fall: 0.75, strayLength: 9, center: [cx, cy + 2], ragged: 0.25 });
  }
  // A man's hair grows with the metric: a buzz cut, a crop, a mop over the
  // brow, then over the ears to the jaw (and behind, to the collar).
  const h = grows(look) ? p.hair : 0.3;
  const long = longness(h);
  const sideOut = 0.4 + 1.8 * h + 2.5 * long;
  const ory = ryTop + 1.5 + 4.5 * h;
  const sb0 = L.eyeY + 2;
  const sb = sb0 + 26 * long;
  const fringe = top + 14 + 10 * h;
  const corner = top + 12 + 2 * h;
  const sweep = 7 * h;
  const edge = (y) => headHalf(L, y);
  const hang = (y) => Math.max(edge(Math.min(y, cy)), rx * 0.94) + sideOut;
  const sideYs = long > 0.01 ? [0.25, 0.5, 0.75, 1].map((k) => cy - 1 + (sb - (cy - 1)) * k) : [];
  const outer = [
    ...sideYs.slice().reverse().map((y) => [cx - hang(y), y]),
    ...ellipse(cx, cy - 1, rx + sideOut, ory, 32, Math.PI, TAU),
    ...sideYs.map((y) => [cx + hang(y), y]),
  ];
  const inset = 3.4 + 2.2 * long;
  const innerYs = long > 0.01 ? [sb, (sb + sb0) / 2] : [sb];
  const innerR = [
    ...innerYs.map((y) => [cx + edge(y) - inset, y + 0.6]),
    [cx + edge(sb0 - 9) - 3.2, sb0 - 9],
    [cx + edge(corner + 6) - 3.6, corner + 6],
  ];
  const innerL = innerR.map(([x, y]) => [2 * cx - x, y]).reverse();
  // The side hair ends in a point, not a cut.
  const tip = (side) => [cx + side * ((hang(sb) + edge(sb) - inset) / 2 + 1), sb + 1 + 6 * long];
  const hairline = inHead(L, [
    [cx + hang(sb) - 0.3, sb - 2 * long],
    tip(1),
    ...innerR.map(([x, y], i) => (i === 0 ? [x, y - 2 * long] : [x, y])),
    ...quad([cx + edge(corner) - 4.5, corner], [cx - 2 - sweep, fringe + 3 + sweep * 0.8], [cx - edge(corner) + 4.5, corner], 16),
    ...innerL.map(([x, y], i, a) => (i === a.length - 1 ? [x, y - 2 * long] : [x, y])),
    tip(-1),
    [cx - hang(sb) + 0.3, sb - 2 * long],
  ], 1.2);
  // The parting sits left of the middle; the strands comb away from it.
  const part = cx - rx * 0.32;
  return scalp(L, p, look, {
    outer,
    hairline,
    from: [part, top + 3],
    length: 1.1 + 6.5 * h,
    density: 0.32 + 0.12 * h,
    fall: 0.55 + 0.35 * long,
    strayLength: 5 + 5 * h,
    center: [cx, cy - 2],
    ragged: 0.7 * long,
  });
}

// ---- Eyes, brows, nose, mouth --------------------------------------------

/** Glasses that hide the eyes, and how far their upper edge is above the middle. */
const isDark = (kind) => kind === "dark" || kind === "visor";
const LENS_TOP = 6;

function eyes(L, p) {
  const out = [];
  const female = L.female;
  for (const side of [-1, 1]) {
    const { x: ex, y: ey, rx, k } = L.eyeAt[side];
    // Behind dark glass no lid may stick out above the lens.
    const room = isDark(p.glasses) ? LENS_TOP - 0.8 - (L.eyeY - ey) : Infinity;
    const ry = Math.max(0.35, Math.min(room, L.eyeAt[side].ry * (1 - swelling(L, p, side))));
    const id = `eye${side < 0 ? "L" : "R"}`;
    // An almond: the upper lid arches more than the lower.
    const upper = quad([ex - rx, ey], [ex, ey - 2 * ry], [ex + rx, ey]);
    const lower = quad([ex + rx, ey], [ex, ey + 1.5 * ry], [ex - rx, ey]).slice(1, -1);
    const white = [...upper, ...lower];
    out.push({ feature: "eyes", role: "eye_white", kind: "fill", points: white, closed: true, id });
    const irisR = Math.min(rx * 0.55, (4.2 + 1.2 * p.eye_size + (L.child ? 1 : 0)) * k);
    const px = ex + (p.pupil_x - 0.5) * 2 * (rx - irisR * 0.8);
    const py = ey + (p.pupil_y - 0.5) * 2 * Math.max(0.5, ry * 0.5);
    out.push({ feature: "eyes", role: "iris", kind: "fill", points: ellipse(px, py, irisR, irisR, 20), closed: true, clip: id });
    out.push({ feature: "eyes", role: "pupil", kind: "fill", points: ellipse(px, py, irisR * 0.48, irisR * 0.48, 14), closed: true, clip: id });
    out.push({ feature: "eyes", role: "glint", kind: "fill", points: ellipse(px + irisR * 0.35, py - irisR * 0.35, irisR * 0.18, irisR * 0.18, 8), closed: true, clip: id });
    out.push({ feature: "eyes", role: "ink", kind: "stroke", points: upper, closed: false, width: 1.6 });
    out.push({ feature: "eyes", role: "ink_soft", kind: "stroke", points: quad([ex + rx, ey], [ex, ey + 1.5 * ry], [ex - rx, ey]), closed: false, width: 0.7 });
    if (female && !L.child) {
      const o = side > 0 ? upper.at(-1) : upper[0];
      out.push({ feature: "eyes", role: "ink", kind: "stroke", points: [o, [o[0] + side * 2.6, o[1] - 2.2]], closed: false, width: 1.1 });
      out.push({ feature: "eyes", role: "ink", kind: "stroke", points: [[o[0] - side * 1.5, o[1] - 1.2], [o[0] + side * 0.8, o[1] - 3.4]], closed: false, width: 1 });
    }
    if (p.fatigue > 0.15) {
      // Tiredness: a heavy fold over the lid and a bag under the eye.
      out.push({ feature: "eyes", role: "ink_soft", kind: "stroke", points: quad([ex - rx * 0.9, ey - ry - 2], [ex, ey - ry - 4.5], [ex + rx * 0.9, ey - ry - 2]), closed: false, width: 0.8, alpha: Math.min(1, p.fatigue * 1.3) });
      out.push({ feature: "eyes", role: "bag", kind: "stroke", points: quad([ex - rx * 0.8, ey + ry + 2.5], [ex, ey + ry + 5 + 2 * p.fatigue], [ex + rx * 0.8, ey + ry + 2.5]), closed: false, width: 1, alpha: Math.min(1, p.fatigue * 1.2) });
    } else if (!L.child && !isDark(p.glasses)) {
      // The crease of the upper lid.
      out.push({ feature: "eyes", role: "ink_soft", kind: "stroke", points: quad([ex - rx * 0.75, ey - ry * 0.5 - 1.6], [ex + side * 0.6, ey - 2 * ry - 3], [ex + rx * 0.9, ey - ry * 0.5 - 1.4]), closed: false, width: 0.6, alpha: 0.55 });
    }
  }
  return out;
}

function brows(L, p) {
  const out = [];
  const len = 10 + 2 * p.face_width + (L.child ? -1 : 0);
  const baseOf = (side) => L.eyeAt[side].y - L.eyeAt[side].rx * 0.62 - 6 - 7 * p.brow_raise;
  const slope = (p.brow_slope - 0.5) * 9;
  const knit = p.brow_knit;
  const thick = L.female || L.child ? 2.1 : 3.3;
  for (const side of [-1, 1]) {
    const base = baseOf(side);
    const inner = [L.cx + side * (L.eyeDx - len * 0.45 - 2.5 * knit), base - slope + 2.5 * knit];
    const outer = [L.cx + side * (L.eyeDx + len * 0.55), base + (L.female ? 1.5 : 0.5)];
    const arch = L.female ? 3.5 : 1.6;
    const mid = [(inner[0] + outer[0]) / 2, Math.min(inner[1], outer[1]) - arch];
    // A brow is thick at its head and thins to the tail.
    const line = quad(inner, mid, outer, 12);
    const up = [];
    const down = [];
    line.forEach(([x, y], i) => {
      const a = line[Math.max(0, i - 1)];
      const b = line[Math.min(line.length - 1, i + 1)];
      const tx = b[0] - a[0];
      const ty = b[1] - a[1];
      const l = Math.hypot(tx, ty) || 1;
      const u = i / (line.length - 1);
      const t = (thick * (1.05 - 0.7 * u * u)) / 2;
      up.push([x + (ty / l) * t, y - (tx / l) * t]);
      down.push([x - (ty / l) * t, y + (tx / l) * t]);
    });
    out.push({ feature: "brows", role: "brow", kind: "both", points: [...up, ...down.reverse()], closed: true, width: 0.5 });
  }
  if (knit > 0.3) {
    const a = Math.min(1, (knit - 0.3) * 2);
    const base = (baseOf(-1) + baseOf(1)) / 2;
    out.push({ feature: "brows", role: "ink_soft", kind: "stroke", points: [[L.cx - 1.4, base + 1], [L.cx - 1, base + 6]], closed: false, width: 0.8, alpha: a });
    out.push({ feature: "brows", role: "ink_soft", kind: "stroke", points: [[L.cx + 1.4, base + 1], [L.cx + 1, base + 6]], closed: false, width: 0.8, alpha: a });
  }
  return out;
}

function nose(L) {
  const { cx, eyeY, noseY } = L;
  const w = L.child ? 3.6 : 5;
  // The wings and the tip in one stroke; a light line down one side of the bridge.
  const base = [[cx - w, noseY - 2.4], [cx - w + 0.6, noseY + 0.4], [cx - w * 0.45, noseY + 1.3], [cx, noseY + 2], [cx + w * 0.45, noseY + 1.3], [cx + w - 0.6, noseY + 0.4], [cx + w, noseY - 2.4]];
  const out = [{ feature: "face", role: "ink_soft", kind: "stroke", points: base, closed: false, width: 1.1, keep: true }];
  if (!L.child) {
    out.push({ feature: "face", role: "ink_soft", kind: "stroke", points: quad([cx - 1.6, eyeY + 5], [cx - 2.4, eyeY + 13], [cx - w + 0.8, noseY - 3.4], 8), closed: false, width: 0.8, alpha: 0.7 });
  }
  return out;
}

function mouth(L, p, beardy) {
  const { cx } = L;
  const m = mouthGeometry(L, p);
  let upper = quad(m.left, m.ctrl, m.right, 14);
  const out = [];
  if (m.open) {
    const bowl = quad(m.right, [cx, m.ctrl[1] + m.drop * 2], m.left, 14);
    // The round mouth: narrower the wider it opens, the lips part both ways,
    // the sides hang when the corners are down.
    const half = L.mouthW * (1 - 0.42 * smoothstep(0.04, 0.45, p.mouth_open));
    const midY = 0.5 * m.left[1] + 0.5 * m.ctrl[1] + 0.35 * m.drop;
    const sag = Math.max(0, m.lift) * 0.5;
    const round = (i, side) => {
      const a = (Math.PI * i) / 14;
      const k = Math.cos(a);
      return [cx - side * half * k, midY - side * 0.65 * m.drop * Math.sin(a) + sag * k * k];
    };
    const blend = (pts, side) => pts.map(([x, y], i) => {
      const [rx, ry] = round(i, side);
      return [rx + (x - rx) * m.laugh, ry + (y - ry) * m.laugh];
    });
    const lower = blend(bowl, -1).slice(1, -1);
    upper = blend(upper, 1);
    out.push({ feature: "mouth", role: "mouth_inside", kind: "fill", points: [...upper, ...lower], closed: true });
    out.push({ feature: "mouth", role: "lips", kind: "stroke", points: [...upper, ...lower, upper[0]], closed: false, width: 1.6 });
  } else {
    // Lips: a filled upper lip with a bow and a fuller lower lip (colour styles),
    // the line between them, and a light stroke under the lower lip.
    const full = L.female ? 1.35 : 1;
    const midY = 0.5 * m.left[1] + 0.5 * m.ctrl[1];
    const top = [m.left, [cx - L.mouthW * 0.45, midY - 2.3 * full], [cx, midY - 1.3 * full], [cx + L.mouthW * 0.45, midY - 2.3 * full], m.right];
    const under = quad(m.right, [cx, m.ctrl[1] + 6.5 * full], m.left, 12).slice(1, -1);
    out.push({ feature: "mouth", role: "lip_fill", kind: "fill", points: [...top, ...upper.slice(1, -1).reverse()], closed: true });
    out.push({ feature: "mouth", role: "lip_fill", kind: "fill", points: [...upper, ...under], closed: true, alpha: 0.85 });
    out.push({ feature: "mouth", role: "lips", kind: "stroke", points: upper, closed: false, width: L.female ? 2 : 1.7 });
    if (!L.child) {
      const ly = m.bottom + 4.2 * full;
      out.push({ feature: "mouth", role: "ink_soft", kind: "stroke", points: quad([cx - L.mouthW * 0.35, ly - 0.6], [cx, ly + 1], [cx + L.mouthW * 0.35, ly - 0.6], 6), closed: false, width: 0.7, alpha: 0.6 });
    }
  }
  // Smile lines from the nose wings to the mouth corners, when the smile is broad.
  if (!L.child && !beardy && m.c > 0.35) {
    const a = Math.min(1, (m.c - 0.35) * 2.2);
    for (const side of [-1, 1]) {
      const corner = side < 0 ? m.left : m.right;
      out.push({ feature: "mouth", role: "ink_soft", kind: "stroke", points: quad([cx + side * 7, L.noseY - 1], [corner[0] + side * 4.5, (L.noseY + corner[1]) / 2], [corner[0] + side * 2, corner[1] + 2.5], 6), closed: false, width: 0.7, alpha: a * 0.7 });
    }
  }
  return out;
}

function cheeks(L, p) {
  if (p.flush <= 0.02) return [];
  return [-1, 1].map((side) => ({
    feature: "face", role: "blush", kind: "fill", points: ellipse(L.cx + side * (L.eyeDx + 3), L.eyeAt[side].y + L.eyeAt[side].rx + 9, 6, 3.4, 16), closed: true, alpha: p.flush,
  }));
}

function ears(L) {
  const ey = L.eyeY + 6;
  return [-1, 1].flatMap((side) => {
    const ex = L.cx + side * (L.rx - 0.5);
    return [
      { feature: "face", role: "skin", kind: "both", width: 1.4, closed: true, points: ellipse(ex, ey, 4.4, 7.2, 18) },
      { feature: "face", role: "ink_soft", kind: "stroke", width: 0.8, closed: false, alpha: 0.8, points: quad([ex + side * 0.6, ey - 4.6], [ex + side * 3.6, ey + 0.4], [ex + side * 0.4, ey + 4]) },
    ];
  });
}

// ---- Beard: hairs, not a patch ------------------------------------------
//
// The beard is drawn as many hairs on a seeded grid: stubble is short
// dashes, a beard long strokes that run down and out from the chin, the
// moustache strokes run out from the middle of the lip. More beard means
// more and longer hairs and a wider area, never a jump.

function beardArea(L, p, b, spread = 1) {
  const { cx, cy, rx, ryBottom, mouthY, noseY } = L;
  const m = mouthGeometry(L, p);
  const sb = L.eyeY + 7;
  const margin = 4.2 - 1.6 * b;
  const clearY = m.bottom + margin;
  const cornerL = [m.left[0] - 2.4, m.left[1] - 0.5];
  const cornerR = [m.right[0] + 2.4, m.right[1] - 0.5];
  const clear = quad(cornerR, [cx, 2 * clearY - cornerR[1]], cornerL, 10);
  const cheekCtrl = (side) => [cx + side * (rx - 5), mouthY - 9 - 7 * b];
  const cheekL = quad(cornerL, cheekCtrl(-1), [cx - rx + 0.6, sb], 8).slice(1);
  const cheekR = quad([cx + rx - 0.6, sb], cheekCtrl(1), cornerR, 8).slice(0, -1);
  const jaw = headOutline(cx, cy, rx + 0.4 + 3 * b * spread, 46, ryBottom + 0.5 + 15 * b * spread, L.square, 64)
    .filter(([, y]) => y > sb)
    .reverse();
  const chin = [...clear, ...cheekL, ...jaw, ...cheekR];
  // The moustache: from the nose to the upper lip, drooping past the corners as it grows.
  const lip = quad(m.left, m.ctrl, m.right, 12).map(([x, y]) => [x, y - 1.2]);
  const thick = 2.6 + 6.5 * b;
  const droop = 3.5 * b;
  const endL = [m.left[0] - 1.5 - 1.5 * b, m.left[1] + droop];
  const endR = [m.right[0] + 1.5 + 1.5 * b, m.right[1] + droop];
  const midY = Math.max(noseY + 3.2, 0.5 * m.left[1] + 0.5 * m.ctrl[1] - 1.2 - thick);
  const lipTop = [
    ...quad(endL, [cx - L.mouthW * 0.7, midY + 0.5], [cx - 2.6, midY], 6),
    [cx, midY + 0.9],
    ...quad([cx + 2.6, midY], [cx + L.mouthW * 0.7, midY + 0.5], endR, 6),
  ];
  const moustache = [...lipTop, ...lip.reverse()];
  return { chin, moustache, sb };
}

function beard(L, p, look) {
  if (!grows(look) || p.beard <= 0.02) return [];
  const b = p.beard;
  const { chin, moustache } = beardArea(L, p, b);
  // The tone sits a little inside the hairs, so their ends make the edge.
  const mass = beardArea(L, p, b, 0.55);
  const seed = look.seed * 613 + 29;
  const length = 0.7 + 7.8 * Math.pow(b, 1.25);
  const density = b < 0.3 ? 0.55 * Math.pow(b / 0.3, 0.8) : 0.55 - 0.12 * ((b - 0.3) / 0.7);
  const width = b < 0.3 ? 0.75 : 0.6;
  const out = [];
  // A soft tone under the hairs, for the styles that colour it.
  out.push({ feature: "beard", role: "beard_mass", kind: "fill", points: mass.chin, closed: true, weight: b });
  out.push({ feature: "beard", role: "beard_mass", kind: "fill", points: mass.moustache, closed: true, weight: b });
  out.push(...hairs(chin, {
    seed, spacing: 1.85, density, length, width, spread: 0.42, curl: 0.16 + 0.1 * b, feature: "beard", role: "beard_hair",
    angle: (x) => Math.PI / 2 + ((x - L.cx) / L.rx) * 0.6,
  }));
  out.push(...hairs(moustache, {
    seed: seed + 1, spacing: 1.4, density: Math.min(0.65, density * 1.15), length: 0.6 + 3.8 * Math.pow(b, 1.1), width, spread: 0.35, curl: 0.2,
    feature: "beard", role: "beard_hair",
    angle: (x) => (x < L.cx ? Math.PI / 2 + 0.95 : Math.PI / 2 - 0.95),
  }));
  return out;
}

// ---- Glasses and spots ----------------------------------------------------

/**
 * Glasses are a thing of their own: they sit straight and keep their size
 * whatever the eyes behind them do. Only the width of the face moves the lenses.
 */
function glasses(L, p) {
  if (!p.glasses) return [];
  const { cx, eyeY: y, eyeDx } = L;
  const kind = p.glasses;
  const out = [];
  const lens = isDark(kind) ? "glass_dark" : "glass_light";
  // Half the width of a lens: room for the largest eye.
  const w = L.child ? 11.9 : 10.2;
  if (kind === "visor") {
    const [upper, lower] = [eyeDx + w + 1.6, eyeDx + w - 0.4];
    const pts = [[cx - upper, y - LENS_TOP], [cx + upper, y - LENS_TOP], [cx + lower, y + 6], [cx - lower, y + 6]];
    return [{ feature: "glasses", role: lens, kind: "both", points: pts, closed: true, width: 1.6, at: [cx, y] }];
  }
  for (const x of [cx - eyeDx, cx + eyeDx]) {
    let pts;
    if (kind === "round") pts = ellipse(x, y, w, w, 24).slice(0, -1);
    else if (kind === "half") pts = [[x - w, y - 1], [x + w, y - 1], [x + w - 1, y + 5.5], [x - w + 1, y + 5.5]];
    else pts = [[x - w, y - LENS_TOP], [x + w, y - LENS_TOP], [x + w - 1, y + 5.5], [x - w + 1, y + 5.5]];
    // `at`: a coarse style draws its own glasses there.
    out.push({ feature: "glasses", role: lens, kind: "both", points: pts, closed: true, width: 1.5, at: [x, y] });
  }
  const t = kind === "half" ? y - 1 : y - 3;
  out.push({ feature: "glasses", role: "frame", kind: "stroke", points: [[cx - eyeDx + w, t], [cx, t - 1.5], [cx + eyeDx - w, t]], closed: false, width: 1.5 });
  return out;
}

function acne(L, p, look) {
  if (!p.acne) return [];
  const r = rng(look.seed * 7919 + 17);
  const out = [];
  for (let i = 0; i < p.acne; i++) {
    // Cheeks, chin and forehead, never on the eyes or the mouth.
    const zone = i % 4;
    let x;
    let y;
    if (zone < 2) {
      x = L.cx + (zone === 0 ? -1 : 1) * (L.eyeDx + 2 + r() * 8);
      y = L.eyeY + L.eyeRx + 6 + r() * 10;
    } else if (zone === 2) {
      x = L.cx - 10 + r() * 20;
      y = L.eyeY - 22 - r() * 8;
    } else {
      x = L.cx - 7 + r() * 14;
      y = L.mouthY + 9 + r() * 5;
    }
    out.push({ feature: "acne", role: "acne", kind: "fill", points: ellipse(x, y, 1.3, 1.3, 8), closed: true });
  }
  return out;
}

// ---- Marks of a beating ---------------------------------------------------
//
// `bruises` grows in steps that overlap, so every value differs from the next
// and nothing pops: a black eye that darkens, a crossed plaster on the other
// cheek, the second black eye while the first swells, a plaster on the
// forehead. A child's face never gets a black eye, only the plasters.

/** How black the eye on this side is, 0…1. */
function blackEye(L, p, side) {
  if (L.child) return 0;
  return side === L.hurt ? smoothstep(-0.12, 0.6, p.bruises) * (p.bruises > 0 ? 1 : 0) : 0.85 * smoothstep(0.48, 0.95, p.bruises);
}

/** How far the lids of the eye on this side have swollen shut, 0…0.6. */
function swelling(L, p, side) {
  return L.child || side !== L.hurt ? 0 : 0.6 * smoothstep(0.4, 1, p.bruises);
}

function blackEyes(L, p) {
  const out = [];
  for (const side of [-1, 1]) {
    const k = blackEye(L, p, side);
    if (k <= 0.01) continue;
    const { x: ex, y: ey } = L.eyeAt[side];
    const rx = L.eyeAt[side].rx + 1.5 + 2 * k;
    const low = 7 + 4.5 * k;
    // A yellowing edge all round the eye, and the dark of it below, where
    // blood settles: it shows under a pair of glasses too.
    const edge = [...ellipse(ex, ey + 1, rx + 1.2, 5.5 + 2.5 * k, 14, Math.PI, TAU), ...ellipse(ex, ey + 1, rx + 1.2, low + 1.2, 14, 0, Math.PI).slice(1, -1)];
    const core = [...quad([ex - rx, ey - 0.5], [ex, ey + 3], [ex + rx, ey - 0.5], 10), ...ellipse(ex, ey, rx, low, 14, 0, Math.PI).slice(1, -1)];
    out.push({ feature: "bruises", role: "bruise", kind: "fill", points: edge, closed: true, alpha: k });
    out.push({ feature: "bruises", role: "bruise_core", kind: "fill", points: core, closed: true, alpha: k });
    // Hatching, for the styles without colour.
    for (let i = 0; i < 5; i++) {
      const x = ex + (i - 2) * rx * 0.36;
      const drop = Math.sqrt(1 - ((i - 2) * 0.36) ** 2);
      out.push({ feature: "bruises", role: "bruise_line", kind: "stroke", points: [[x + 1.2, ey + 3.6 * drop + 1], [x - 0.6, ey + low * drop - 0.4]], closed: false, width: 0.8, alpha: k });
    }
  }
  return out;
}

/** A strip of plaster: a bar with round ends. */
function strip(x, y, angle, length, width) {
  const r = width / 2;
  const h = length / 2 - r;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const bar = [...ellipse(h, 0, r, r, 6, -Math.PI / 2, Math.PI / 2), [0, r], ...ellipse(-h, 0, r, r, 6, Math.PI / 2, (3 * Math.PI) / 2), [0, -r]];
  return bar.map(([a, b]) => [x + a * c - b * s, y + a * s + b * c]);
}

function crossedPlaster(x, y, tilt, size, alpha) {
  const shape = (role, kind, points, closed, width) => ({ feature: "bruises", role, kind, points, closed, width, alpha });
  const over = tilt + Math.PI / 4;
  const [c, s] = [Math.cos(over), Math.sin(over)];
  const w = size * 0.29;
  // The edges of the pad across the upper strip.
  const seam = (d) => [[x + d * c + 0.36 * w * s, y + d * s - 0.36 * w * c], [x + d * c - 0.36 * w * s, y + d * s + 0.36 * w * c]];
  return [
    // `at`: a coarse style draws its own cross there.
    { ...shape("plaster", "both", strip(x, y, tilt - Math.PI / 4, size, w), true, 1), at: [x, y] },
    shape("plaster", "both", strip(x, y, over, size, w), true, 1),
    shape("plaster_line", "stroke", seam(-w * 0.62), false, 0.7),
    shape("plaster_line", "stroke", seam(w * 0.62), false, 0.7),
  ];
}

function plasters(L, p) {
  const out = [];
  const cheek = smoothstep(0.24, 0.36, p.bruises);
  const forehead = smoothstep(0.7, 0.82, p.bruises);
  const size = L.child ? 13.5 : 16;
  if (cheek > 0) out.push(...crossedPlaster(L.cx - L.hurt * (L.eyeDx + 2.5), Math.max(L.eyeY, L.eyeAt[-L.hurt].y) + (L.child ? 15 : 20), -0.16 * L.hurt, size, cheek));
  if (forehead > 0) out.push(...crossedPlaster(L.cx + L.hurt * 7, L.eyeY - (L.child ? 20 : 21), 0.2 * L.hurt, size, forehead));
  return out;
}

/**
 * The shapes of a face in three layers, from back to front. The middle one
 * holds all that life moves (life.js): the eyes, the brows, the nose between
 * them and the mouth. `p` is what the face shows now, `state` the same without
 * life: hair and beard, hundreds of shapes, stay where the state has them.
 */
export function layers(p, look, state = p) {
  const L = layout(state, look);
  const head = headOutline(L.cx, L.cy, L.rx, L.ryTop, L.ryBottom, L.square);
  return {
    back: [
      ...hairBack(L, state, look),
      ...body(L),
      ...ears(L),
      { feature: "face", role: "skin", kind: "both", points: head, closed: true, width: 1.8, id: "head" },
      ...cheeks(L, state),
      ...blackEyes(L, state),
      ...acne(L, state, look),
      ...beard(L, state, look),
    ],
    live: liveShapes(p, look),
    front: [...hairFront(L, state, look), ...plasters(L, state), ...glasses(L, state)],
  };
}

/** The middle layer alone: a blink redraws nothing else. */
export function liveShapes(p, look) {
  const L = layout(p, look);
  return [...eyes(L, p), ...brows(L, p), ...nose(L), ...mouth(L, p, grows(look) && p.beard >= 0.3)];
}

/** All shapes of a face, from back to front. */
export function shapes(p, look, state = p) {
  const { back, live, front } = layers(p, look, state);
  return [...back, ...live, ...front];
}

/** Bounding boxes of the features, for the tooltips: { feature: [x, y, w, h] }. */
export function regions(list) {
  const boxes = {};
  for (const s of list) {
    for (const [x, y] of s.points) {
      const b = (boxes[s.feature] ??= [x, y, x, y]);
      b[0] = Math.min(b[0], x);
      b[1] = Math.min(b[1], y);
      b[2] = Math.max(b[2], x);
      b[3] = Math.max(b[3], y);
    }
  }
  const out = {};
  for (const [f, [x0, y0, x1, y1]] of Object.entries(boxes)) out[f] = [x0, y0, x1 - x0, y1 - y0];
  return out;
}
