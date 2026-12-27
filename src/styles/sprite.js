// The sprite mode: the face is one of a fixed set of frames, picked by a
// discrete state — gaze (left / ahead / right) × wellbeing (5 levels) ×
// reaction (none / pain / anger / laughter). The mechanic follows the old
// status-bar faces of shooters; the characters and their art are our own.
//
// Limits (also in the README): poses are discrete, so a small move of a
// metric may not change the frame; a change is a swap of frames (the face
// can crossfade them), not a smooth move; hair, beard, glasses and spots
// show only where the sheet has a layer for them; gender and age are the
// character's own.
//
// The sheet is built once per character from its own pixel shapes and
// cached by frame key, so a page pays for each frame once.

import { VIEW } from "../geometry.js";
import { gridToSvg, outline, rasterize } from "./raster.js";

const COLS = 32;
const BOX = { width: VIEW.width, height: VIEW.width };

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const oval = (cx, cy, rx, ry, n = 20) => Array.from({ length: n }, (_, i) => {
  const a = (Math.PI * 2 * i) / n;
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
});
const arc = (cx, cy, rx, ry, from, to, n = 12) => Array.from({ length: n + 1 }, (_, i) => {
  const a = from + ((to - from) * i) / n;
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
});

/**
 * The discrete state of a frame from continuous parameters. `state` is what
 * the face says without its life (life.js): a blink of a worried face is a
 * blink, not pain.
 */
export function frameState(shown, state = shown) {
  const p = state;
  const gaze = shown.pupil_x < 0.36 ? "left" : shown.pupil_x > 0.64 ? "right" : "ahead";
  const good = 0.55 * p.mouth_curve + 0.25 * (1 - p.brow_knit) + 0.2 * (1 - p.fatigue);
  const level = Math.max(0, Math.min(4, Math.floor(good * 5)));
  let reaction = "none";
  if (p.mouth_open > 0.45 && p.mouth_curve > 0.7) reaction = "laugh";
  else if (p.brow_slope < 0.3 && p.brow_knit > 0.5) reaction = "anger";
  else if (p.eye_open < 0.3 && p.brow_slope > 0.6) reaction = "pain";
  if (shown.mouth_open - state.mouth_open > 0.3) reaction = "yawn";
  const out = { gaze, level, reaction, glasses: p.glasses, acne: Math.min(6, p.acne), bruises: beaten(p.bruises) };
  if (shown.eye_open < 0.4 * state.eye_open) out.shut = true;
  // Unequal eyes, two steps to each side: + is for the right one, higher or larger.
  const shift = steps(p.eye_shift);
  const balance = steps(p.eye_balance);
  if (shift) out.shift = shift;
  if (balance) out.balance = balance;
  return out;
}

/** Marks of a beating by steps: a black eye, a crossed plaster, the second eye, the second plaster. */
const beaten = (b) => [0.08, 0.3, 0.6, 0.78].filter((from) => b >= from).length;

const steps = (v) => Math.round((v - 0.5) * 4) || 0;

const CELL = VIEW.width / COLS;

/**
 * The eye of this side in a pair of unequal ones. The lower eye goes down by a
 * cell a step: above there is a brow and a hat. One eye grows at the first
 * step, the other shrinks at the second.
 */
function eyeOf(s, side) {
  const balance = side * (s.balance ?? 0);
  return { drop: Math.max(0, -side * (s.shift ?? 0)) * CELL, size: balance >= 1 ? 1 : balance <= -2 ? -1 : 0 };
}

const gx = { left: -3, ahead: 0, right: 3 };

// Half the width and height of the white of an eye: smaller, as drawn, larger.
const WHITE = { [-1]: [4.5, 3.5], 0: [7, 5], 1: [9.5, 7.5] };

// Shared pieces of a human character's face; positions are in the 120 × 120 box.
function humanFace(s, c, opts) {
  const out = [];
  // Black eyes lie under the eyes; a young face gets none.
  for (const side of opts.young ? [] : [1, -1].slice(0, s.bruises >= 3 ? 2 : s.bruises >= 1 ? 1 : 0)) {
    const dark = s.bruises >= 2 && side === 1 ? "bruise" : "bruise_light";
    const eyeY = opts.eyeY + eyeOf(s, side).drop;
    out.push({ role: dark, kind: "fill", closed: true, points: rect(60 + side * 17 - 10, eyeY - 4, 20, 12) });
    out.push({ role: dark, kind: "fill", closed: true, points: rect(60 + side * 17 - 7, eyeY + 7, 14, 5) });
  }
  const shut = s.shut || s.reaction === "yawn" || s.reaction === "pain" || (s.reaction === "laugh" && s.level >= 3);
  for (const side of [-1, 1]) {
    const ex = 60 + side * 17;
    const { drop, size } = eyeOf(s, side);
    const eyeY = opts.eyeY + drop;
    if (shut) {
      out.push({ role: "ink", kind: "stroke", width: 3.2, closed: false, points: arc(ex, eyeY + (s.reaction === "laugh" ? 3 : 0), 7 + 2.5 * size, 4, s.reaction === "laugh" ? Math.PI : 0, s.reaction === "laugh" ? Math.PI * 2 : Math.PI) });
    } else {
      out.push({ role: "white", kind: "fill", closed: true, points: rect(ex - WHITE[size][0], eyeY - WHITE[size][1], 2 * WHITE[size][0], 2 * WHITE[size][1]) });
      out.push({ role: "iris", kind: "fill", closed: true, points: size < 0 ? rect(ex - 2 + gx[s.gaze] * 0.6, eyeY - 2, 4, 4) : rect(ex - 3 + gx[s.gaze], eyeY - 4, 7, 8) });
    }
    // Brows: anger pulls the inner ends down, worry up.
    const tilt = s.reaction === "anger" ? 5 : s.level <= 1 ? -4 : 0;
    out.push({ role: "brow", kind: "stroke", width: 3.6, closed: false, points: [[ex - side * 8, eyeY - 10 + tilt], [ex + side * 9, eyeY - 12]] });
  }
  const my = opts.mouthY;
  if (s.reaction === "laugh") {
    out.push({ role: "mouth", kind: "both", width: 2, closed: true, points: [...arc(60, my - 2, 13, 11, 0, Math.PI, 10)] });
    out.push({ role: "teeth", kind: "fill", closed: true, points: rect(50, my - 2, 20, 4) });
  } else if (s.reaction === "yawn") {
    out.push({ role: "mouth", kind: "both", width: 2, closed: true, points: oval(60, my + 1, 8, 10) });
  } else if (s.reaction === "anger") {
    out.push({ role: "mouth", kind: "fill", closed: true, points: rect(48, my - 3, 24, 7) });
    out.push({ role: "teeth", kind: "fill", closed: true, points: rect(50, my - 2, 20, 2.5) });
  } else if (s.reaction === "pain") {
    out.push({ role: "mouth", kind: "fill", closed: true, points: oval(60, my + 1, 6, 7) });
  } else {
    // Wellbeing bends the mouth from a frown (0) to a grin (4).
    const bend = (s.level - 2) * 3.5;
    out.push({ role: "ink", kind: "stroke", width: 3.2, closed: false, points: [[46, my - bend], [53, my + bend * 0.3], [60, my + bend * 0.6], [67, my + bend * 0.3], [74, my - bend]] });
  }
  return out;
}

/** A cross of plaster, five cells of the sheet. */
function cross(x, y) {
  const [col, row] = [x, y].map((v) => Math.floor(v / CELL));
  return [[0, 0], [-1, -1], [1, 1], [1, -1], [-1, 1]].map(([dx, dy]) => ({ role: "plaster", kind: "fill", closed: true, points: rect((col + dx) * CELL, (row + dy) * CELL, CELL, CELL) }));
}

const crosses = (s, cheek, head) => [...(s.bruises >= 2 ? cross(...cheek) : []), ...(s.bruises >= 4 ? cross(...head) : [])];

// Wellbeing marks, our own: a sweat drop, then a plaster, then a bruise (not
// on a young face).
function wear(s, { cx = 60, young = false } = {}) {
  const out = [];
  const [left, right] = [-1, 1].map((side) => eyeOf(s, side).drop);
  if (s.level <= 3) out.push({ role: "sweat", kind: "fill", closed: true, points: [[cx + 31, 50], [cx + 35, 58], [cx + 31, 62], [cx + 27, 58]] });
  if (s.level <= 2) out.push({ role: "bag", kind: "stroke", width: 2.4, closed: false, points: [[cx - 25, 62 + left], [cx - 11, 63 + left]] }, { role: "bag", kind: "stroke", width: 2.4, closed: false, points: [[cx + 11, 63 + right], [cx + 25, 62 + right]] });
  if (s.level <= 1 && s.bruises < 2) out.push({ role: "plaster", kind: "both", width: 1.5, closed: true, points: [[cx - 32, 80], [cx - 18, 74], [cx - 15, 80], [cx - 29, 86]] });
  if (s.level === 0 && !young) out.push({ role: "bruise", kind: "fill", closed: true, points: oval(cx + 22, 74, 7, 5) });
  return out;
}

function glassesLayer(s, eyeY) {
  if (!s.glasses) return [];
  const dark = s.glasses === "dark" || s.glasses === "visor";
  const lens = dark ? "lens_dark" : "lens_light";
  const [left, right] = [-1, 1].map((side) => ({ y: eyeY + eyeOf(s, side).drop, more: 2.5 * eyeOf(s, side).size }));
  if (s.glasses === "visor") return [{ role: lens, kind: "both", width: 2, closed: true, points: [[36, left.y - 7 - left.more], [84, right.y - 7 - right.more], [84, right.y + 7 + right.more], [36, left.y + 7 + left.more]] }];
  const glass = (x, { y, more }) => ({ role: lens, kind: "both", width: 2.5, closed: true, points: s.glasses === "round" ? oval(x, y, 10 + more, 9 + more) : rect(x - 10 - more, y - 7 - more, 20 + 2 * more, 14 + 2 * more) });
  return [
    glass(43, left),
    glass(77, right),
    { role: "ink", kind: "stroke", width: 2.5, closed: false, points: [[53 + left.more, left.y - 3], [67 - right.more, right.y - 3]] },
  ];
}

function spots(s) {
  const at = [[38, 74], [84, 70], [70, 30], [44, 86], [80, 84], [52, 28]];
  return at.slice(0, s.acne).map(([x, y]) => ({ role: "spot", kind: "fill", closed: true, points: oval(x, y, 2.4, 2.4, 8) }));
}

// Rivet: a site engineer in an orange hard hat.
function rivet(s) {
  const eyeY = 56;
  return [
    { role: "skin", kind: "fill", closed: true, points: [...arc(60, 52, 34, 32, Math.PI, Math.PI * 2), [94, 70], [88, 92], [74, 104], [46, 104], [32, 92], [26, 70]] },
    { role: "skin_dark", kind: "fill", closed: true, points: [[26, 70], [32, 92], [46, 104], [40, 88], [34, 70]] },
    { role: "ear", kind: "fill", closed: true, points: oval(24, 60, 5, 8) },
    { role: "ear", kind: "fill", closed: true, points: oval(96, 60, 5, 8) },
    { role: "stubble", kind: "fill", closed: true, points: [[34, 82], [46, 100], [74, 100], [86, 82], [76, 92], [44, 92]] },
    ...humanFace(s, null, { eyeY, mouthY: 84 }),
    { role: "hat", kind: "fill", closed: true, points: [...arc(60, 36, 36, 26, Math.PI, Math.PI * 2), [100, 38], [100, 44], [20, 44], [20, 38]] },
    { role: "hat_band", kind: "fill", closed: true, points: rect(54, 10, 12, 30) },
    { role: "hat_dark", kind: "fill", closed: true, points: rect(18, 40, 84, 5) },
    ...wear(s),
    ...crosses(s, [36, 80], [40, 26]),
    ...glassesLayer(s, eyeY),
    ...spots(s),
  ];
}

// Bolt: a service robot with a visor; its "eyes" are two lamps behind it.
function bolt(s) {
  const eyeY = 54;
  // A beaten robot: a crack over one lamp, tape, then the lamp goes dim.
  const lamp = s.reaction === "anger" ? "lamp_hot" : s.level <= 1 ? "lamp_low" : "lamp";
  const lampH = s.shut || s.reaction === "pain" || s.reaction === "yawn" ? 2 : s.reaction === "laugh" ? 4 : 8;
  const out = [
    // Wide enough to cover a cell centre: a thinner line on x = 60 falls between two cells.
    { role: "antenna", kind: "stroke", width: 5, closed: false, points: [[60, 26], [60, 8]] },
    { role: s.level <= 1 ? "lamp_low" : "lamp", kind: "fill", closed: true, points: oval(60, 6, 5, 5, 10) },
    { role: "metal", kind: "fill", closed: true, points: [[26, 22], [94, 22], [100, 30], [100, 96], [92, 106], [28, 106], [20, 96], [20, 30]] },
    { role: "metal_dark", kind: "fill", closed: true, points: [[20, 82], [100, 82], [100, 96], [92, 106], [28, 106], [20, 96]] },
    { role: "bolt", kind: "fill", closed: true, points: oval(28, 30, 3, 3, 8) },
    { role: "bolt", kind: "fill", closed: true, points: oval(92, 30, 3, 3, 8) },
    { role: "visor", kind: "fill", closed: true, points: rect(30, eyeY - 12, 60, 24) },
  ];
  for (const side of [-1, 1]) {
    const { drop, size } = eyeOf(s, side);
    const w = 10 + 5 * size;
    const h = lampH > 4 ? lampH + 4 * size : lampH;
    out.push({ role: s.bruises >= 3 && side === 1 ? "lamp_low" : lamp, kind: "fill", closed: true, points: rect(60 + side * 15 - w / 2 + gx[s.gaze] * 1.5, eyeY + drop - h / 2, w, h) });
  }
  // The mouth is a row of lit segments in a dark slot: wellbeing bends the
  // row, laughter opens it, pain breaks it into a zigzag, anger lights it hot.
  out.push({ role: "visor", kind: "fill", closed: true, points: rect(34, 82, 52, 18) });
  const bend = (s.level - 2) * 2.5;
  const tall = s.reaction === "laugh" ? 9 : s.reaction === "yawn" ? 13 : 4;
  const segment = s.reaction === "anger" ? "lamp_hot" : s.level <= 1 ? "lamp_low" : "lamp";
  for (let i = 0; i < 5; i++) {
    const x = 37 + i * 9.5;
    let lift = Math.abs(i - 2) === 2 ? bend : Math.abs(i - 2) === 1 ? bend * 0.4 : 0;
    if (s.reaction === "laugh") lift = 0;
    if (s.reaction === "pain") lift = i % 2 ? 3 : -3;
    out.push({ role: segment, kind: "fill", closed: true, points: rect(x, 91 - lift - tall / 2, 7, tall) });
  }
  if (s.bruises >= 1) out.push({ role: "crack", kind: "stroke", width: 2, closed: false, points: [[72, eyeY - 12], [78, eyeY - 4], [74, eyeY + 2], [82, eyeY + 12]] });
  out.push(...crosses(s, [30, 74], [86, 32]));
  if (s.level <= 2) out.push({ role: "rust", kind: "fill", closed: true, points: oval(86, 72, 6, 4) });
  if (s.level <= 1) out.push({ role: "crack", kind: "stroke", width: 2, closed: false, points: [[34, 24], [40, 34], [36, 40], [42, 46]] });
  if (s.level === 0) out.push({ role: "smoke", kind: "fill", closed: true, points: oval(96, 14, 7, 5) });
  return out;
}

// Pip: a young courier in a green knit hat and a scarf.
function pip(s) {
  const eyeY = 62;
  return [
    { role: "scarf", kind: "fill", closed: true, points: [[30, 96], [90, 96], [94, 112], [26, 112]] },
    { role: "skin", kind: "fill", closed: true, points: oval(60, 66, 34, 36, 28) },
    { role: "ear", kind: "fill", closed: true, points: oval(26, 66, 5, 7) },
    { role: "ear", kind: "fill", closed: true, points: oval(94, 66, 5, 7) },
    { role: "freckle", kind: "fill", closed: true, points: oval(40, 78, 2, 2, 6) },
    { role: "freckle", kind: "fill", closed: true, points: oval(80, 78, 2, 2, 6) },
    ...humanFace(s, null, { eyeY, mouthY: 86, young: true }),
    { role: "hat", kind: "fill", closed: true, points: [...arc(60, 46, 36, 30, Math.PI, Math.PI * 2), [96, 50], [24, 50]] },
    { role: "hat_dark", kind: "fill", closed: true, points: rect(22, 42, 76, 9) },
    { role: "pompom", kind: "fill", closed: true, points: oval(60, 14, 7, 6, 12) },
    ...wear(s, { young: true }),
    ...crosses(s, [38, 84], [40, 30]),
    ...glassesLayer(s, eyeY),
    ...spots(s),
  ];
}

const CHARACTERS = {
  rivet: {
    build: rivet,
    palette: { skin: "#e7b08a", skin_dark: "#c98e68", ear: "#d99c76", stubble: "#b78d6f", white: "#fbf7ef", iris: "#2f5f8a", brow: "#4a2f20", ink: "#2b1d14", mouth: "#5a2020", teeth: "#fbf7ef", hat: "#f08a24", hat_band: "#ffd166", hat_dark: "#b85f12", sweat: "#8ecae6", bag: "#a7735a", plaster: "#fff1d6", bruise: "#6f4a8c", bruise_light: "#a8848f", lens_dark: "#20242b", lens_light: "#cfe8f2", spot: "#d0453f" },
  },
  bolt: {
    build: bolt,
    palette: { metal: "#9aa7b4", metal_dark: "#6f7c89", bolt: "#4c5661", visor: "#1d2a33", lamp: "#4fd1c5", lamp_low: "#2c7a73", lamp_hot: "#ff7a45", grille: "#38434d", antenna: "#4c5661", plaster: "#f2ead2", rust: "#b5652e", crack: "#8fa3b0", smoke: "#c9cdd1", ink: "#1d2a33", lens_dark: "#0e1318", lens_light: "#cfe8f2", spot: "#b5652e" },
  },
  pip: {
    build: pip,
    palette: { skin: "#f3c9a6", ear: "#e7b38d", freckle: "#c98a5e", white: "#ffffff", iris: "#3a7d44", brow: "#7a4a2a", ink: "#3a2416", mouth: "#6b2a2a", teeth: "#ffffff", hat: "#3a9d5d", hat_dark: "#2a7445", pompom: "#e9f5db", scarf: "#e76f51", sweat: "#8ecae6", bag: "#c99a7a", plaster: "#fff4e0", bruise: "#8a6aa0", lens_dark: "#20242b", lens_light: "#d7eef6", spot: "#d0453f" },
  },
};

export function spriteRenderer(variant) {
  const name = variant in CHARACTERS ? variant : "rivet";
  const ch = CHARACTERS[name];
  const cache = new Map();
  return {
    style: "sprite",
    variant: name,
    variants: Object.keys(CHARACTERS),
    capabilities: new Set(["pupil_x", "mouth_curve", "mouth_open", "brow_knit", "brow_slope", "eye_open", "eye_shift", "eye_balance", "fatigue", "glasses", "acne", "bruises"]),
    frameState,
    render(params, look, state) {
      const s = frameState(params, state);
      const key = `${s.gaze}.${s.level}.${s.reaction}.${s.glasses ?? "-"}.${s.acne}.${s.bruises}${s.shut ? ".shut" : ""}${s.shift ? `.shift${s.shift}` : ""}${s.balance ? `.balance${s.balance}` : ""}`;
      let body = cache.get(key);
      if (!body) {
        const list = ch.build(s);
        const paint = (shape) => {
          const color = ch.palette[shape.role];
          if (!color) return null;
          return shape.kind === "stroke" ? { stroke: color } : { fill: color, stroke: shape.kind === "both" ? ch.palette.ink : null };
        };
        const raster = outline(rasterize(list, BOX, COLS, paint, 0.45), ch.palette.ink);
        body = gridToSvg(raster);
        cache.set(key, body);
      }
      const regions = { eyes: [28, 40, 64, 30 + Math.abs(s.shift ?? 0) * CELL], mouth: [40, 76, 40, 22] };
      if (s.glasses) regions.glasses = [30, 44, 60, 22 + Math.abs(s.shift ?? 0) * CELL];
      return { view: { width: BOX.width, height: BOX.height }, defs: "", body, regions, crisp: true, frame: key };
    },
  };
}
