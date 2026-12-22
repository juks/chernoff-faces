// Geometry of a face: parameters and appearance → a list of shapes in a
// 120 × 140 box. Every style draws the same shapes its own way (strokes,
// fills, a jittered pencil, pixels), so one move of the face is the same in
// every style.
//
// A shape: { feature, role, kind: "fill" | "stroke" | "both", points, closed,
//            width, clip?, id?, alpha? }
// `feature` names the part of the face (for tooltips), `role` the material
// (skin, ink, hair, iris…), which a style turns into a colour.

import { grows } from "./params.js";
import { rng } from "./random.js";

export const VIEW = Object.freeze({ width: 120, height: 140 });

/** Which parameters each feature shows: the core needs it for the tooltips. */
export const FEATURE_PARAMS = Object.freeze({
  brows: ["brow_raise", "brow_slope", "brow_knit"],
  eyes: ["eye_open", "eye_size", "pupil_x", "pupil_y", "fatigue"],
  mouth: ["mouth_curve", "mouth_open", "mouth_width"],
  face: ["face_width", "flush"],
  hair: ["hair"],
  beard: ["beard"],
  glasses: ["glasses"],
  acne: ["acne"],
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

/** The proportions of a face: where everything sits. */
export function layout(p, look) {
  const child = look.age === "child";
  const female = look.gender === "female";
  const cx = 60;
  const cy = child ? 76 : 72;
  const rx = (child ? 33 : 29) + (child ? 5 : 9) * p.face_width - (female ? 2 : 0);
  const ryTop = child ? 44 : 46;
  const ryBottom = child ? 38 : female ? 45 : 47;
  const square = child ? 2.1 : female ? 2.2 : 2.9;
  const eyeY = child ? cy + 2 : cy - 6;
  const eyeDx = (child ? 12 : 12.5) + 3 * p.face_width;
  const eyeRx = (child ? 7.5 : 5.8) + 2 * p.eye_size;
  const open = p.eye_open * (1 - 0.6 * p.fatigue);
  const eyeRy = Math.max(0.35, eyeRx * (female || child ? 0.68 : 0.6) * open);
  const noseY = child ? cy + 12 : cy + 15;
  const mouthY = child ? cy + 22 : cy + 27;
  const mouthW = (child ? 7 : 8.5) + 7 * p.mouth_width;
  return { child, female, cx, cy, rx, ryTop, ryBottom, square, eyeY, eyeDx, eyeRx, eyeRy, noseY, mouthY, mouthW };
}

function hairBack(L, p, look) {
  // Long hair falls behind the head: a woman's always, a man's when it grew long.
  const { cx, cy, rx, ryTop } = L;
  if (L.female && !L.child) {
    const pts = [
      ...ellipse(cx, cy - 2, rx + 6, ryTop + 5, 24, Math.PI, TAU),
      [cx + rx + 7, cy + 30],
      [cx + rx + 3, cy + 52],
      [cx + rx - 8, cy + 56],
      [cx - rx + 8, cy + 56],
      [cx - rx - 3, cy + 52],
      [cx - rx - 7, cy + 30],
    ];
    return [{ feature: "hair", role: "hair", kind: "both", points: pts, closed: true, width: 1.2 }];
  }
  if (grows(look) && p.hair > 0.55) {
    const len = (p.hair - 0.55) / 0.45;
    const y = cy + 4 + 40 * len;
    const pts = [
      ...ellipse(cx, cy - 2, rx + 4, ryTop + 4, 24, Math.PI, TAU),
      [cx + rx + 5, y],
      [cx + rx - 4, y + 4],
      [cx - rx + 4, y + 4],
      [cx - rx - 5, y],
    ];
    return [{ feature: "hair", role: "hair", kind: "both", points: pts, closed: true, width: 1.2 }];
  }
  return [];
}

function hairFront(L, p, look) {
  const { cx, cy, rx, ryTop } = L;
  const top = cy - ryTop;
  if (L.child) {
    // A rounded cap and a tuft.
    const cap = [...ellipse(cx, cy - 4, rx + 1.5, ryTop + 2.5, 24, Math.PI * 1.05, Math.PI * 1.95)];
    cap.push([cx + rx * 0.55, top + 16], [cx + 4, top + 11], [cx - 6, top + 15], [cx - rx * 0.6, top + 17]);
    const tuft = [[cx - 2, top + 1], [cx + 1, top - 7], [cx + 4, top - 1]];
    return [
      { feature: "hair", role: "hair", kind: "both", points: cap, closed: true, width: 1.2 },
      { feature: "hair", role: "hair", kind: "both", points: tuft, closed: true, width: 1.2 },
    ];
  }
  if (L.female) {
    // A side-swept fringe.
    const pts = [
      ...ellipse(cx, cy - 2, rx + 2.5, ryTop + 3, 24, Math.PI * 1.02, Math.PI * 1.98),
      [cx + rx - 2, top + 22],
      [cx + 8, top + 12],
      [cx - 10, top + 20],
      [cx - rx + 1, top + 28],
    ];
    // Two strands from the crown into the fringe, so the hair reads as hair.
    const strands = [
      quad([cx - 6, top + 1], [cx + 2, top + 5], [cx + 9, top + 12]),
      quad([cx - 2, top + 1], [cx + 10, top + 6], [cx + rx - 4, top + 19]),
    ];
    return [
      { feature: "hair", role: "hair", kind: "both", points: pts, closed: true, width: 1.2 },
      ...strands.map((points) => ({ feature: "hair", role: "ink_soft", kind: "stroke", points, closed: false, width: 0.8 })),
    ];
  }
  // A man's hair grows with the metric: from a short crop to a mop over the brow.
  const h = grows(look) ? p.hair : 0.3;
  const fringe = top + 9 + 10 * h;
  const side = cy - 18 + 26 * Math.min(1, h * 1.4);
  const pts = [
    ...ellipse(cx, cy - 2, rx + 1.5 + 2.5 * h, ryTop + 2 + 3 * h, 24, Math.PI, TAU),
    [cx + rx + 1 + 2 * h, side],
    [cx + rx - 3, side - 4],
    [cx + rx - 6, fringe + 2],
    [cx + 6, fringe - 2 + 2 * h],
    [cx - 8, fringe + 1],
    [cx - rx + 6, fringe + 3],
    [cx - rx + 3, side - 4],
    [cx - rx - 1 - 2 * h, side],
  ];
  return [{ feature: "hair", role: "hair", kind: "both", points: pts, closed: true, width: 1.2 }];
}

function eyes(L, p, look) {
  const out = [];
  const female = L.female;
  for (const side of [-1, 1]) {
    const ex = L.cx + side * L.eyeDx;
    const ey = L.eyeY;
    const rx = L.eyeRx;
    const ry = L.eyeRy;
    const id = `eye${side < 0 ? "L" : "R"}`;
    // An almond: the upper lid arches more than the lower.
    const upper = quad([ex - rx, ey], [ex, ey - 2 * ry], [ex + rx, ey]);
    const lower = quad([ex + rx, ey], [ex, ey + 1.5 * ry], [ex - rx, ey]).slice(1, -1);
    const white = [...upper, ...lower];
    out.push({ feature: "eyes", role: "eye_white", kind: "fill", points: white, closed: true, id });
    const irisR = Math.min(rx * 0.55, 4.2 + 1.2 * p.eye_size + (L.child ? 1 : 0));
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
    // Tiredness: a heavy fold over the lid and a bag under the eye.
    if (p.fatigue > 0.15) {
      out.push({ feature: "eyes", role: "ink_soft", kind: "stroke", points: quad([ex - rx * 0.9, ey - ry - 2], [ex, ey - ry - 4.5], [ex + rx * 0.9, ey - ry - 2]), closed: false, width: 0.8, alpha: Math.min(1, p.fatigue * 1.3) });
      out.push({ feature: "eyes", role: "bag", kind: "stroke", points: quad([ex - rx * 0.8, ey + ry + 2.5], [ex, ey + ry + 5 + 2 * p.fatigue], [ex + rx * 0.8, ey + ry + 2.5]), closed: false, width: 1, alpha: Math.min(1, p.fatigue * 1.2) });
    }
  }
  return out;
}

function brows(L, p) {
  const out = [];
  const len = 10 + 2 * p.face_width + (L.child ? -1 : 0);
  const base = L.eyeY - L.eyeRx * 0.62 - 6 - 7 * p.brow_raise;
  const slope = (p.brow_slope - 0.5) * 9;
  const knit = p.brow_knit;
  const width = L.female || L.child ? 1.8 : 2.8;
  for (const side of [-1, 1]) {
    const inner = [L.cx + side * (L.eyeDx - len * 0.45 - 2.5 * knit), base - slope + 2.5 * knit];
    const outer = [L.cx + side * (L.eyeDx + len * 0.55), base + (L.female ? 1.5 : 0.5)];
    const arch = L.female ? 3.5 : 1.6;
    const mid = [(inner[0] + outer[0]) / 2, Math.min(inner[1], outer[1]) - arch];
    out.push({ feature: "brows", role: "brow", kind: "stroke", points: quad(inner, mid, outer, 8), closed: false, width });
  }
  if (knit > 0.3) {
    const a = Math.min(1, (knit - 0.3) * 2);
    out.push({ feature: "brows", role: "ink_soft", kind: "stroke", points: [[L.cx - 1.4, base + 1], [L.cx - 1, base + 6]], closed: false, width: 0.8, alpha: a });
    out.push({ feature: "brows", role: "ink_soft", kind: "stroke", points: [[L.cx + 1.4, base + 1], [L.cx + 1, base + 6]], closed: false, width: 0.8, alpha: a });
  }
  return out;
}

function nose(L) {
  const { cx, eyeY, noseY } = L;
  const pts = [[cx - 0.5, eyeY + 6], [cx - 3.2, noseY], [cx + 0.5, noseY + 1.4], [cx + 3, noseY - 0.4]];
  return [{ feature: "face", role: "ink_soft", kind: "stroke", points: pts, closed: false, width: 1.1 }];
}

function mouth(L, p) {
  const { cx, mouthY, mouthW } = L;
  const c = (p.mouth_curve - 0.5) * 2;
  const lift = -c * 6;
  const left = [cx - mouthW, mouthY + lift];
  const right = [cx + mouthW, mouthY + lift];
  const upper = quad(left, [cx, mouthY - lift * 0.9 + c * 1.5], right, 14);
  const open = p.mouth_open;
  const out = [];
  if (open > 0.04) {
    const drop = 2 + 13 * open;
    const lower = quad(right, [cx, mouthY - lift * 0.9 + c * 1.5 + drop * 2], left, 14).slice(1, -1);
    out.push({ feature: "mouth", role: "mouth_inside", kind: "fill", points: [...upper, ...lower], closed: true });
    out.push({ feature: "mouth", role: "lips", kind: "stroke", points: [...upper, ...lower, upper[0]], closed: false, width: 1.6 });
  } else {
    out.push({ feature: "mouth", role: "lips", kind: "stroke", points: upper, closed: false, width: L.female ? 2.2 : 1.8 });
  }
  return out;
}

function cheeks(L, p) {
  if (p.flush <= 0.02) return [];
  const y = L.eyeY + L.eyeRx + 9;
  return [-1, 1].map((side) => ({
    feature: "face", role: "blush", kind: "fill", points: ellipse(L.cx + side * (L.eyeDx + 3), y, 6, 3.4, 16), closed: true, alpha: p.flush,
  }));
}

function beard(L, p, look) {
  if (!grows(look) || p.beard <= 0.05) return [];
  const { cx, cy, rx, ryBottom, mouthY } = L;
  const b = p.beard;
  if (b < 0.3) {
    // Stubble: a shade over the jaw.
    const pts = headOutline(cx, cy, rx, 46, ryBottom, L.square, 48).filter(([, y]) => y > mouthY - 12);
    return [{ feature: "beard", role: "stubble", kind: "fill", points: pts, closed: true, alpha: 0.25 + b * 1.6 }];
  }
  const grow = (b - 0.3) / 0.7;
  const under = 4 + 14 * grow;
  const jaw = headOutline(cx, cy, rx + 1, 46, ryBottom + under, L.square, 60).filter(([, y]) => y > cy + 2);
  jaw.sort((a, c) => a[0] - c[0]);
  const lipGap = [[cx + L.mouthW + 2, mouthY - 2], [cx, mouthY + 4], [cx - L.mouthW - 2, mouthY - 2]];
  const pts = [...jaw, ...lipGap];
  const out = [{ feature: "beard", role: "hair", kind: "both", points: pts, closed: true, width: 1.1 }];
  if (b > 0.45) {
    const m = 1 + 2.5 * grow;
    out.push({ feature: "beard", role: "hair", kind: "both", points: [[cx - L.mouthW - 2, mouthY - 1], [cx - 3, mouthY - 5 - m], [cx, mouthY - 3.5 - m * 0.6], [cx + 3, mouthY - 5 - m], [cx + L.mouthW + 2, mouthY - 1], [cx, mouthY - 2.5]], closed: true, width: 1 });
  }
  return out;
}

function glasses(L, p) {
  if (!p.glasses) return [];
  const { cx, eyeY, eyeDx, eyeRx } = L;
  const kind = p.glasses;
  const out = [];
  const lens = kind === "dark" || kind === "visor" ? "glass_dark" : "glass_light";
  if (kind === "visor") {
    const pts = [[cx - eyeDx - eyeRx - 5, eyeY - 6], [cx + eyeDx + eyeRx + 5, eyeY - 6], [cx + eyeDx + eyeRx + 3, eyeY + 6], [cx - eyeDx - eyeRx - 3, eyeY + 6]];
    return [{ feature: "glasses", role: lens, kind: "both", points: pts, closed: true, width: 1.6 }];
  }
  for (const side of [-1, 1]) {
    const ex = cx + side * eyeDx;
    const w = eyeRx + 3.4;
    let pts;
    if (kind === "round") pts = ellipse(ex, eyeY, w, w, 24).slice(0, -1);
    else if (kind === "half") pts = [[ex - w, eyeY - 1], [ex + w, eyeY - 1], [ex + w - 1, eyeY + 5.5], [ex - w + 1, eyeY + 5.5]];
    else pts = [[ex - w, eyeY - 6], [ex + w, eyeY - 6], [ex + w - 1, eyeY + 5.5], [ex - w + 1, eyeY + 5.5]];
    out.push({ feature: "glasses", role: lens, kind: "both", points: pts, closed: true, width: 1.5 });
  }
  const t = kind === "half" ? eyeY - 1 : eyeY - 3;
  out.push({ feature: "glasses", role: "frame", kind: "stroke", points: [[cx - eyeDx + eyeRx + 3.4, t], [cx, t - 1.5], [cx + eyeDx - eyeRx - 3.4, t]], closed: false, width: 1.5 });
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

/** All shapes of a face, back to front. */
export function shapes(p, look) {
  const L = layout(p, look);
  const head = headOutline(L.cx, L.cy, L.rx, L.ryTop, L.ryBottom, L.square);
  const ears = [-1, 1].map((side) => ({
    feature: "face", role: "skin", kind: "both", width: 1.4, closed: true,
    points: ellipse(L.cx + side * (L.rx - 0.5), L.eyeY + 6, 4.2, 7, 16),
  }));
  return [
    ...hairBack(L, p, look),
    ...ears,
    { feature: "face", role: "skin", kind: "both", points: head, closed: true, width: 1.8, id: "head" },
    ...cheeks(L, p),
    ...acne(L, p, look),
    ...beard(L, p, look),
    ...eyes(L, p, look),
    ...brows(L, p),
    ...nose(L),
    ...mouth(L, p),
    ...hairFront(L, p, look),
    ...glasses(L, p),
  ];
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
