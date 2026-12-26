// The Pixel style: the shared geometry on a coarse grid with a short palette.
// Three variants differ in grid size and palette depth.

import { insideTest, regions, shapes, VIEW } from "../geometry.js";
import { PARAM_NAMES } from "../params.js";
import { gridToSvg, rasterize } from "./raster.js";

const PIXEL = {
  // 1-bit: ink on paper, 24 cells across.
  mono: { cols: 24, low: true, colors: { paper: "#f4f1e8", ink: "#1b1b1b", skin: "#f4f1e8", hair: "#1b1b1b", iris: "#1b1b1b", lips: "#1b1b1b", inside: "#1b1b1b", glass: "#1b1b1b", soft: "#1b1b1b", blush: null, acne: "#1b1b1b", cloth: "#f4f1e8", bruise: "#1b1b1b", bruiseEdge: null, plaster: "#1b1b1b", plasterGap: "#f4f1e8", hairEdge: "#1b1b1b" } },
  // Four greens of an old handheld, 30 cells.
  handheld: { cols: 30, low: true, colors: { paper: "#c4cfa1", ink: "#1f2b1a", skin: "#8b9c6a", hair: "#1f2b1a", iris: "#1f2b1a", lips: "#1f2b1a", inside: "#1f2b1a", glass: "#1f2b1a", soft: "#4d5c3a", blush: "#4d5c3a", acne: "#4d5c3a", cloth: "#4d5c3a", bruise: "#4d5c3a", bruiseEdge: null, plaster: "#c4cfa1", hairEdge: "#1f2b1a" } },
  // Eight colours, 36 cells.
  arcade: { cols: 36, colors: { paper: null, ink: "#2d1b2e", skin: "#f0b58a", hair: "#7a3e2e", iris: "#3b7dd8", lips: "#c4423f", inside: "#5a1f2a", glass: "#2d1b2e", soft: "#b7805c", blush: "#e8796a", acne: "#c4423f", cloth: "#3b6e8f", bruise: "#6b3f86", bruiseEdge: "#a98a4a", plaster: "#fff0cf", hairEdge: "#56291f" } },
};

function paintFor(c, low) {
  return (s) => {
    switch (s.role) {
      case "cloth":
        return { fill: c.cloth, stroke: c.ink };
      case "beard_mass":
        // A grid has no room for single hairs: the beard is its mass; light
        // stubble shows only where there is a colour for it.
        if ((s.weight ?? 1) >= 0.3) return { fill: c.hair, stroke: c.ink };
        return low ? null : { fill: c.soft };
      case "beard_hair":
      case "strand":
        return null;
      case "hair_stray":
        return (s.alpha ?? 1) > 0.5 ? { stroke: c.hair } : null;
      case "lip_fill":
        return low ? null : { fill: c.lips };
      case "skin":
        return { fill: c.skin, stroke: c.ink };
      case "hair":
        // Edged with a darker tone of the hair, not with the ink.
        return { fill: c.hair, stroke: c.hairEdge };
      case "eye_white":
        return { fill: c.paper ?? "#ffffff" };
      case "iris":
        return { fill: c.iris };
      case "pupil":
        return { fill: c.ink };
      case "glint":
        return null;
      case "mouth_inside":
        return { fill: c.inside };
      case "lips":
        return { stroke: c.lips };
      case "glass_dark":
        return { fill: c.glass, stroke: c.ink };
      case "glass_light":
        return { stroke: c.ink };
      case "blush":
        return c.blush ? { fill: c.blush } : null;
      case "stubble":
        return { fill: c.soft };
      case "acne":
        return { fill: c.acne };
      case "bruise":
        return c.bruiseEdge ? { fill: c.bruiseEdge } : null;
      case "bruise_core":
        return { fill: c.bruise };
      case "bruise_line":
      case "plaster_line":
        return null;
      case "plaster":
        return s.at ? { fill: c.plaster } : null;
      case "plaster_gap":
        return c.plasterGap ? { fill: c.plasterGap } : null;
      case "ink_soft":
      case "bag":
        return { stroke: c.soft };
      default:
        return { stroke: c.ink, fill: c.ink };
    }
  };
}

const cellShape = (s, cell, col, row) => ({ ...s, kind: "fill", closed: true, points: [[col, row], [col + 1, row], [col + 1, row + 1], [col, row + 1]].map(([x, y]) => [x * cell, y * cell]) });

/**
 * What a grid cannot take from the vector shapes. A plaster becomes a cross of
 * five cells, with paper between them where ink on hair would be lost. On one
 * bit of colour a black eye becomes a checkerboard, or it would swallow the eye.
 */
function toCells(list, cell, dither) {
  return list.flatMap((s) => {
    if (s.role === "plaster" && s.at) {
      const [col, row] = s.at.map((v) => Math.floor(v / cell));
      return [
        ...[[0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dy]) => cellShape({ ...s, role: "plaster_gap" }, cell, col + dx, row + dy)),
        ...[[0, 0], [-1, -1], [1, 1], [1, -1], [-1, 1]].map(([dx, dy]) => cellShape(s, cell, col + dx, row + dy)),
      ];
    }
    if (s.role === "bruise_core" && dither) {
      const has = insideTest(s.points);
      const out = [];
      for (let row = 0; row * cell < VIEW.height; row++) {
        for (let col = row % 2; col * cell < VIEW.width; col += 2) if (has((col + 0.5) * cell, (row + 0.5) * cell)) out.push(cellShape(s, cell, col, row));
      }
      return out;
    }
    return [s];
  });
}

export function pixelRenderer(variant) {
  const name = variant in PIXEL ? variant : "mono";
  const v = PIXEL[name];
  return {
    style: "pixel",
    variant: name,
    variants: Object.keys(PIXEL),
    // Small moves vanish between cells: the eyes and the mouth still read.
    capabilities: new Set([...PARAM_NAMES, "glasses", "acne"]),
    render(params, look, state) {
      const all = shapes(params, look, state);
      // On a coarse grid the fine lines (lower lids, folds, creases, bags) only
      // smear the eyes; the low variants leave them out.
      const list = v.low ? all.filter((s) => s.role !== "bag" && !(s.role === "ink_soft" && !s.keep)) : all;
      const raster = rasterize(toCells(list, VIEW.width / v.cols, name === "mono"), VIEW, v.cols, paintFor(v.colors, v.low), name === "mono" ? 0.45 : 0.5);
      const bg = v.colors.paper ? `<rect width="${VIEW.width}" height="${VIEW.height}" fill="${v.colors.paper}" opacity="0"/>` : "";
      return { view: VIEW, defs: "", body: bg + gridToSvg(raster), regions: regions(all), crisp: true };
    },
  };
}
