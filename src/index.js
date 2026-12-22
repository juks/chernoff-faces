export { Face, renderToString } from "./face.js";
export { fromObject, fromPolling, fromSse } from "./adapters.js";
export { apply, checkMapping, MappingError, scale } from "./mapping.js";
export { appearance, GLASSES, MAX_ACNE, MAX_GLASSES_VALUES, neutral, normalize, PARAMS, SWITCHES } from "./params.js";
export { FEATURE_PARAMS, shapes, VIEW } from "./geometry.js";
export { between, easings, transition } from "./transition.js";
export { vectorRenderer } from "./styles/vector.js";
export { pixelRenderer } from "./styles/pixel.js";
export { spriteRenderer, frameState } from "./styles/sprite.js";

import { pixelRenderer } from "./styles/pixel.js";
import { spriteRenderer } from "./styles/sprite.js";
import { vectorRenderer } from "./styles/vector.js";

/** A renderer by style name: "line" | "color" | "sketch" | "pixel" | "sprite". */
export function renderer(style, variant) {
  if (style === "pixel") return pixelRenderer(variant);
  if (style === "sprite") return spriteRenderer(variant);
  return vectorRenderer(style, variant);
}

export const STYLES = Object.freeze(["line", "color", "sketch", "pixel", "sprite"]);
