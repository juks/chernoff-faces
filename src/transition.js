// Transitions between two parameter sets: every continuous parameter moves
// along an easing curve, so a face never jumps; switches change at the
// middle of the way.

import { PARAM_NAMES } from "./params.js";

export const easings = Object.freeze({
  linear: (t) => t,
  // Slow at both ends: what a face does when nothing hurries it.
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: (t) => 1 - Math.pow(1 - t, 3),
});

/** The parameters at progress t (0…1) from `from` to `to`. */
export function between(from, to, t, easing = easings.inOut) {
  const k = easing(Math.min(1, Math.max(0, t)));
  const out = { ...to };
  for (const name of PARAM_NAMES) out[name] = from[name] + (to[name] - from[name]) * k;
  if (t < 0.5) {
    out.glasses = from.glasses;
    out.acne = from.acne;
  }
  return out;
}

/** A transition in time: `at(now)` gives the parameters, `done(now)` says when it ends. */
export function transition(from, to, startMs, durationMs, easing = easings.inOut) {
  const length = Math.max(1, durationMs);
  return {
    at: (now) => between(from, to, (now - startMs) / length, easing),
    done: (now) => now - startMs >= length,
    to,
  };
}
