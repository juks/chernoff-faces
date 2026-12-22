// A renderer by name, so settings can choose the style with two strings.

import { pixelRenderer } from "./styles/pixel.js";
import { spriteRenderer } from "./styles/sprite.js";
import { vectorRenderer } from "./styles/vector.js";

export const STYLES = Object.freeze(["line", "color", "sketch", "pixel", "sprite"]);

/** A renderer by style name: "line" | "color" | "sketch" | "pixel" | "sprite"; an unknown variant falls back to the style's first. */
export function renderer(style, variant) {
  if (!STYLES.includes(style)) throw new Error(`unknown style "${style}"; known: ${STYLES.join(", ")}`);
  if (style === "pixel") return pixelRenderer(variant);
  if (style === "sprite") return spriteRenderer(variant);
  return vectorRenderer(style, variant);
}
