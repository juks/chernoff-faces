// The vector styles: Line, Color and Sketch. Each has three variants; a
// variant is a palette and a pen, the geometry is shared.

import { shapes, regions, VIEW } from "../geometry.js";
import { PARAM_NAMES } from "../params.js";
import { noise1 } from "../random.js";
import { drawShapes, smoothPath } from "../svg.js";

const ALL = new Set([...PARAM_NAMES, "glasses", "acne"]);

// Skin and hair tones a colour variant picks from by the face's seed.
const SKINS = ["#f3cfb3", "#e0ac86", "#c68a64", "#8d5a3b", "#f6dcc8"];
const HAIRS = ["#3b2a22", "#6b4a2f", "#1f1d1c", "#a8683a", "#d9b679"];

const pick = (list, seed, salt) => list[(seed * 31 + salt) % list.length];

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
        return { fill: v.paper, stroke: v.ink, width: w, edge: "none" };
      case "hair":
        return { fill: v.hairFill, stroke: v.ink, width: w };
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
      case "stubble":
        return { fill: v.ink, opacity: 0.12 };
      case "acne":
        return { fill: "none", edge: v.ink, width: 0.6 };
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
  duotone: { ink: "#22324d", edge: "#22324d", duo: "#3d5a80", skin: "#f6e3d3", irises: ["#3d5a80"], lips: "#3d5a80", inside: "#22324d", glass: "#22324d", blush: "#ee6c4d", outline: 0.8 },
};

function colorStyle(variant, look) {
  const v = COLOR[variant] ?? COLOR.warm;
  const skin = v.skin ?? pick(SKINS, look.seed, look.age === "child" ? 4 : 0);
  const hair = v.duo ?? pick(HAIRS, look.seed, look.gender === "female" ? 3 : 1);
  const iris = v.irises[look.seed % v.irises.length];
  return (s) => {
    const w = s.width ?? 1;
    const outlined = (fill) => ({ fill, stroke: v.outline ? v.edge : "none", width: w * (v.outline || 1) });
    switch (s.role) {
      case "skin":
        return outlined(skin);
      case "hair":
        return outlined(hair);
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
        return { stroke: v.lips, width: w * 1.2 };
      case "brow":
        return { stroke: v.duo ?? hair, width: w };
      case "glass_dark":
        return { fill: v.glass, stroke: v.ink, width: w, opacity: 0.95 };
      case "glass_light":
        return { fill: "#bfe3f2", stroke: v.ink, width: w, opacity: 0.6 };
      case "frame":
        return { stroke: v.ink, width: w };
      case "blush":
        return { fill: v.blush, opacity: 0.55 };
      case "stubble":
        return { fill: hair, opacity: 0.35 };
      case "acne":
        return { fill: "#d9534f" };
      case "bag":
        return { stroke: "#8a6a5a", width: w, opacity: 0.6 };
      case "ink_soft":
        return { stroke: v.ink, width: w, opacity: 0.6 };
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

function jitter(points, seed, amp, pass) {
  const nx = noise1(seed * 13 + pass * 101);
  const ny = noise1(seed * 29 + pass * 211 + 7);
  return points.map(([x, y], i) => [x + nx(i * 0.7 + x * 0.05) * amp, y + ny(i * 0.7 + y * 0.05) * amp]);
}

function sketchShapes(list, v, look) {
  const out = [];
  list.forEach((s, k) => {
    const seed = look.seed * 1009 + k * 17;
    const fill = s.role === "hair" ? v.shade * 1.6 : s.role === "pupil" || s.role === "mouth_inside" || s.role === "glass_dark" ? 0.85 : s.role === "stubble" || s.role === "blush" ? v.shade : 0;
    const base = s.role === "skin" || s.role === "eye_white";
    if (base || fill > 0) {
      out.push({ ...s, kind: "fill", sketch: { fill: base ? "#ffffff" : v.ink, opacity: base ? 1 : fill * (s.alpha ?? 1) } });
    }
    if (s.kind === "fill" && !(s.role === "iris" || s.role === "acne")) return;
    for (let pass = 0; pass < v.passes; pass++) {
      out.push({ ...s, kind: "stroke", sketch: { pts: jitter(s.points, seed, v.wobble, pass), opacity: v.opacity * (s.alpha ?? 1) } });
    }
  });
  return out;
}

function sketchStyle(variant) {
  const v = SKETCH[variant] ?? SKETCH.pencil;
  return (s) => {
    if (s.role === "glint") return null;
    if (s.kind === "fill") return { fill: s.sketch?.fill ?? "#ffffff", opacity: s.sketch?.opacity ?? 1 };
    const w = (s.width ?? 1) * v.width * (s.role === "brow" ? 1.2 : 1);
    return { stroke: v.ink, width: w, opacity: s.sketch?.opacity ?? 1, path: smoothPath(s.sketch?.pts ?? s.points, s.closed) };
  };
}

let counter = 0;

/** A vector renderer: `style` is "line" | "color" | "sketch", `variant` one of its three. */
export function vectorRenderer(style, variant) {
  const variants = { line: LINE, color: COLOR, sketch: SKETCH }[style];
  if (!variants) throw new Error(`unknown vector style ${style}`);
  const name = variant in variants ? variant : Object.keys(variants)[0];
  return {
    style,
    variant: name,
    variants: Object.keys(variants),
    capabilities: style === "line" || style === "sketch" ? new Set([...ALL].filter((p) => p !== "flush")) : ALL,
    render(params, look) {
      const uid = `cf${++counter}`;
      let list = shapes(params, look);
      let paint;
      if (style === "line") paint = lineStyle(name);
      else if (style === "color") paint = colorStyle(name, look);
      else {
        list = sketchShapes(list, SKETCH[name], look);
        paint = sketchStyle(name);
      }
      const { defs, body } = drawShapes(list, paint, uid);
      return { view: VIEW, defs, body, regions: regions(shapes(params, look)) };
    },
  };
}
