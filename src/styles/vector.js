// The vector styles: Line, Color and Sketch. Each has three variants; a
// variant is a palette and a pen, the geometry is shared.

import { layers, liveShapes, regions, VIEW } from "../geometry.js";
import { PARAM_NAMES } from "../params.js";
import { rng } from "../random.js";
import { drawShapes, FINE_ROLES, hairPath, smoothPath } from "../svg.js";

const ALL = new Set([...PARAM_NAMES, "glasses", "acne"]);

// Skin, hair and clothes a colour variant picks from by the face's seed.
const SKINS = ["#f3cfb3", "#e0ac86", "#c68a64", "#8d5a3b", "#f6dcc8"];
const HAIRS = ["#3b2a22", "#6b4a2f", "#1f1d1c", "#a8683a", "#d9b679"];
const CLOTHES = ["#4f6d8a", "#7a5a7e", "#4f7d5c", "#a86f4c", "#5f6472"];

const pick = (list, seed, salt) => list[(seed * 31 + salt) % list.length];

/** Mixes two #rrggbb colours: k = 0 gives a, 1 gives b. */
function mix(a, b, k) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((x, i) => Math.round(x + (pb[i] - x) * k).toString(16).padStart(2, "0")).join("")}`;
}

const luma = (c) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

/** Three tones of a hair colour, so a beard of many hairs has depth. */
function hairTones(hair) {
  const dark = luma(hair) < 70;
  return dark
    ? [mix(hair, "#ffffff", 0.08), mix(hair, "#ffffff", 0.2), mix(hair, "#000000", 0.3)]
    : [hair, mix(hair, "#000000", 0.25), mix(hair, "#ffffff", 0.18)];
}

const LINE = {
  clean: { ink: "#1f2328", paper: "#ffffff", pen: 1, hairFill: "#ffffff", irisRing: true },
  marker: { ink: "#111111", paper: "#ffffff", pen: 1.8, hairFill: "#111111", irisRing: false },
  fine: { ink: "#3a3f45", paper: "#ffffff", pen: 0.65, hairFill: "#ffffff", irisRing: true, hatch: true },
};

function lineStyle(variant) {
  const v = LINE[variant] ?? LINE.clean;
  return (s) => {
    const w = (s.width ?? 1) * v.pen;
    switch (s.role) {
      case "skin":
      case "eye_white":
      case "cloth":
        return { fill: v.paper, stroke: v.ink, width: w, edge: "none" };
      case "hair":
        // The strands draw the hair; its edge is a faint line, just enough to
        // close the shape on white paper.
        return { fill: v.hairFill, stroke: v.ink, width: w * 0.7, strokeOpacity: v.hairFill === v.paper ? 0.22 : 1 };
      case "strand":
        return v.hairFill === v.paper ? { stroke: v.ink, width: w * 0.8, opacity: 0.55 } : { stroke: v.paper, width: w * 0.5, opacity: 0.5 };
      case "hair_stray":
        return { stroke: v.ink, width: Math.max(0.55, w * 0.75) };
      case "beard_hair":
        // Hairs stay fine with a thick pen: the marker beard is many lines, not a blot.
        return { stroke: v.ink, width: (s.width ?? 0.6) * Math.min(1.25, v.pen), opacity: 0.85 };
      case "beard_mass": {
        // Paper under a grown beard hides the jaw line; stubble lets it show.
        const k = Math.min(1, Math.max(0, ((s.weight ?? 1) - 0.28) / 0.2));
        return k > 0 ? { fill: v.hairFill, opacity: k } : null;
      }
      case "lip_fill":
        return null;
      case "brow":
        return { fill: v.ink, stroke: v.ink, width: w };
      case "iris":
        return v.irisRing ? { fill: v.paper, edge: v.ink, width: 0.9 * v.pen } : null;
      case "pupil":
        return { fill: v.ink };
      case "glint":
        return { fill: v.paper };
      case "mouth_inside":
        return { fill: v.ink, opacity: 0.85 };
      case "glass_dark":
        return { fill: v.ink, stroke: v.ink, width: w };
      case "glass_light":
        return { fill: "none", stroke: v.ink, width: w };
      case "blush":
        return { fill: v.ink, opacity: 0.12 };
      case "acne":
        return { fill: "none", edge: v.ink, width: 0.6 };
      case "bruise":
        return { fill: v.ink, opacity: 0.1 };
      case "bruise_core":
        return { fill: v.ink, opacity: 0.3 };
      case "bruise_line":
        return { stroke: v.ink, width: Math.min(0.9, w), opacity: 0.6 };
      case "plaster":
        return { fill: v.paper, stroke: v.ink, width: w };
      case "plaster_line":
        return { stroke: v.ink, width: w, opacity: 0.7 };
      case "ink_soft":
      case "bag":
        return { stroke: v.ink, width: w * 0.9, opacity: 0.75 };
      default:
        return { fill: v.paper, stroke: v.ink, width: w };
    }
  };
}

const COLOR = {
  warm: { ink: "#3b2b25", edge: "none", irises: ["#4a7a8c", "#6b8e4e", "#7a5230"], lips: "#c46a5f", inside: "#5c2a2a", glass: "#2b3440", blush: "#e8857a", outline: 0 },
  bold: { ink: "#1d1b26", edge: "#1d1b26", irises: ["#2a9d8f", "#3a5ba0", "#8a5a2b"], lips: "#d64550", inside: "#3a1020", glass: "#14161c", blush: "#ff7b8a", outline: 1 },
  duotone: { ink: "#22324d", edge: "#22324d", duo: "#3d5a80", skin: "#f6e3d3", cloth: "#98c1d9", irises: ["#3d5a80"], lips: "#3d5a80", inside: "#22324d", glass: "#22324d", blush: "#ee6c4d", outline: 0.8 },
};

function colorStyle(variant, look) {
  const v = COLOR[variant] ?? COLOR.warm;
  const skin = v.skin ?? pick(SKINS, look.seed, look.age === "child" ? 4 : 0);
  const hair = v.duo ?? pick(HAIRS, look.seed, look.gender === "female" ? 3 : 1);
  const cloth = v.cloth ?? pick(CLOTHES, look.seed, 2);
  const iris = v.irises[look.seed % v.irises.length];
  const tones = hairTones(hair);
  const brow = mix(hair, "#000000", 0.2);
  const strand = luma(hair) < 70 ? mix(hair, "#ffffff", 0.22) : mix(hair, "#000000", 0.28);
  const female = look.gender === "female";
  return (s) => {
    const w = s.width ?? 1;
    const outlined = (fill) => ({ fill, stroke: v.outline ? v.edge : "none", width: w * (v.outline || 1) });
    switch (s.role) {
      case "skin":
        return outlined(skin);
      case "cloth":
        return outlined(cloth);
      case "hair":
        // No ink around the hair: the outlined variants edge it with a
        // slightly darker tone of its own colour.
        return { fill: hair, stroke: v.outline ? mix(hair, v.edge, 0.3) : "none", width: w * 0.7 };
      case "strand":
        return { stroke: tones[(s.tone ?? 0) % 3] === hair ? strand : tones[s.tone ?? 0], width: w * 1.2, opacity: 0.9 };
      case "hair_stray":
        return { stroke: hair, width: w * 1.05 };
      case "beard_hair":
        return { stroke: tones[s.tone ?? 0], width: w * 1.3 };
      case "beard_mass": {
        // A tone under the hairs once it is a beard, not stubble; opaque, so
        // the jaw line of an outlined variant does not show through.
        const k = Math.min(1, Math.max(0, ((s.weight ?? 1) - 0.25) / 0.5));
        return k > 0 ? { fill: mix(skin, hair, 0.85 * k) } : null;
      }
      case "eye_white":
        return { fill: "#ffffff" };
      case "iris":
        return { fill: iris };
      case "pupil":
        return { fill: v.ink };
      case "glint":
        return { fill: "#ffffff" };
      case "mouth_inside":
        return { fill: v.inside };
      case "lips":
        return { stroke: v.lips, width: w * 1.1 };
      case "lip_fill":
        return { fill: v.lips, opacity: female ? 0.8 : 0.35 };
      case "brow":
        return { fill: v.duo ?? brow, stroke: v.duo ?? brow, width: w };
      case "glass_dark":
        return { fill: v.glass, stroke: v.ink, width: w, opacity: 0.95 };
      case "glass_light":
        return { fill: "#bfe3f2", stroke: v.ink, width: w, opacity: 0.6 };
      case "frame":
        return { stroke: v.ink, width: w };
      case "blush":
        return { fill: v.blush, opacity: 0.55 };
      case "acne":
        return { fill: "#d9534f" };
      case "bruise":
        return { fill: v.duo ?? "#8f8a3c", opacity: v.duo ? 0.22 : 0.4 };
      case "bruise_core":
        return { fill: v.duo ?? "#5a3372", opacity: v.duo ? 0.6 : 0.62 };
      case "bruise_line":
        return null;
      case "plaster":
        return { fill: v.duo ? "#ffffff" : "#fbe3bd", stroke: v.duo ? v.ink : "#a9774a", width: w * 0.8 };
      case "plaster_line":
        return { stroke: v.duo ? v.ink : "#a9774a", width: w, opacity: 0.8 };
      case "bag":
        return { stroke: "#8a6a5a", width: w, opacity: 0.6 };
      case "ink_soft":
        return { stroke: v.ink, width: w, opacity: 0.55 };
      default:
        return { stroke: v.ink, width: w };
    }
  };
}

const SKETCH = {
  pencil: { ink: "#3d3d3d", passes: 2, wobble: 0.9, opacity: 0.7, width: 0.9, shade: 0.18 },
  pen: { ink: "#1c2541", passes: 1, wobble: 0.55, opacity: 0.95, width: 1.05, shade: 0.12, hatch: true },
  charcoal: { ink: "#2a2a2a", passes: 3, wobble: 1.4, opacity: 0.45, width: 1.8, shade: 0.3 },
};

// One table of smooth noise for every wobble; a stroke reads it from its own
// seeded offset, so a face wobbles the same way on every render.
const WAVE = (() => {
  const r = rng(9173);
  return Float64Array.from({ length: 256 }, () => r() * 2 - 1);
})();

function wave(t) {
  const i = Math.floor(t);
  const f = t - i;
  const a = WAVE[i & 255];
  return a + (WAVE[(i + 1) & 255] - a) * f * f * (3 - 2 * f);
}

function jitter(points, seed, amp, pass) {
  const ox = rng(seed * 13 + pass * 101)() * 256;
  const oy = rng(seed * 29 + pass * 211 + 7)() * 256;
  return points.map(([x, y], i) => [x + wave(ox + i * 0.7 + x * 0.05) * amp, y + wave(oy + i * 0.7 + y * 0.05) * amp]);
}

// How much shade a role gets in the Sketch style (0: none).
function sketchShade(s, v) {
  switch (s.role) {
    case "hair":
      return v.shade * 1.6;
    case "brow":
      return 0.75;
    case "pupil":
    case "mouth_inside":
    case "glass_dark":
      return 0.85;
    case "blush":
      return v.shade;
    case "bruise":
      return v.shade * 0.7;
    case "bruise_core":
      return v.shade * 1.8;
    case "beard_mass":
      return v.shade * 1.2 * Math.min(1, Math.max(0, ((s.weight ?? 1) - 0.25) / 0.6));
    default:
      return 0;
  }
}

// `from` is the place of the list's first shape in the whole face: a shape
// wobbles by its place, the same whether the face is drawn whole or in part.
function sketchShapes(list, v, look, from) {
  const out = [];
  list.forEach((s, k) => {
    const seed = look.seed * 1009 + (from + k) * 17;
    const fill = sketchShade(s, v);
    const base = s.role === "skin" || s.role === "eye_white" || s.role === "cloth" || s.role === "plaster";
    if (s.role === "hair") out.push({ ...s, kind: "fill", sketch: { fill: "#ffffff", opacity: 1 } });
    if (s.role === "beard_mass") {
      const k = Math.min(1, Math.max(0, ((s.weight ?? 1) - 0.28) / 0.2));
      if (k > 0) out.push({ ...s, kind: "fill", sketch: { fill: "#ffffff", opacity: k } });
    }
    if (base || fill > 0) {
      out.push({ ...s, kind: "fill", sketch: { fill: base ? "#ffffff" : v.ink, opacity: base ? 1 : fill * (s.alpha ?? 1) } });
    }
    if (s.kind === "fill" && !(s.role === "iris" || s.role === "acne")) return;
    // A hair is one quick stroke; outlines get the style's passes. The edge
    // of the hair mass is one faint pass: the shade and strands draw it.
    const fine = FINE_ROLES.has(s.role);
    const faint = s.role === "hair";
    const passes = fine || faint ? 1 : v.passes;
    const wobble = s.role === "hair_stray" ? v.wobble : fine ? v.wobble * 0.35 : v.wobble;
    const opacity = v.opacity * (s.alpha ?? 1) * (faint ? 0.3 : 1);
    for (let pass = 0; pass < passes; pass++) {
      out.push({ ...s, kind: "stroke", sketch: { pts: jitter(s.points, seed, wobble, pass), opacity } });
    }
  });
  return out;
}

function sketchStyle(variant) {
  const v = SKETCH[variant] ?? SKETCH.pencil;
  return (s) => {
    if (s.role === "glint" || s.role === "lip_fill") return null;
    if (s.kind === "fill") return { fill: s.sketch?.fill ?? "#ffffff", opacity: s.sketch?.opacity ?? 1 };
    const hairline = FINE_ROLES.has(s.role);
    const w = hairline ? Math.min(0.9, (s.width ?? 0.6) * v.width) : (s.width ?? 1) * v.width * (s.role === "hair" ? 0.7 : 1);
    const pts = s.sketch?.pts ?? s.points;
    return { stroke: v.ink, width: w, opacity: s.sketch?.opacity ?? 1, path: hairline ? hairPath(pts) : smoothPath(pts, s.closed) };
  };
}

let counter = 0;

/** A vector renderer: `style` is "line" | "color" | "sketch", `variant` one of its three. */
export function vectorRenderer(style, variant) {
  const variants = { line: LINE, color: COLOR, sketch: SKETCH }[style];
  if (!variants) throw new Error(`unknown vector style ${style}`);
  const name = variant in variants ? variant : Object.keys(variants)[0];
  const draw = (list, look, uid, from) => {
    if (style === "line") return drawShapes(list, lineStyle(name), uid);
    if (style === "color") return drawShapes(list, colorStyle(name, look), uid);
    return drawShapes(sketchShapes(list, SKETCH[name], look, from), sketchStyle(name), uid);
  };
  return {
    style,
    variant: name,
    variants: Object.keys(variants),
    capabilities: style === "line" || style === "sketch" ? new Set([...ALL].filter((p) => p !== "flush")) : ALL,
    render(params, look, state = params) {
      const uid = `cf${++counter}`;
      const { back, live, front } = layers(params, look, state);
      const behind = back.length;
      const usual = state === params ? live.length : liveShapes(state, look).length;
      const a = draw(back, look, uid, 0);
      const b = draw(live, look, uid, behind);
      const c = draw(front, look, uid, behind + usual);
      return {
        view: VIEW,
        defs: a.defs + c.defs,
        body: `${a.body}<g data-live="">${b.defs}${b.body}</g>${c.body}`,
        regions: regions([...back, ...live, ...front]),
        // The inside of the data-live group for other parameters: all that a
        // blink, a glance or a yawn has to redraw.
        live(moved) {
          const part = draw(liveShapes(moved, look), look, `cf${++counter}`, behind);
          return part.defs + part.body;
        },
      };
    },
  };
}
