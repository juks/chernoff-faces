// Face parameters: the state of a face as normalized numbers 0…1 plus a few
// switches. The core computes them and their transitions; a renderer only
// draws them. Every renderer receives the full set and declares which ones it
// can show (`capabilities`), so a feature missing in a style breaks nothing.

/** Continuous parameters, 0…1, with their neutral value and meaning. */
export const PARAMS = Object.freeze({
  face_width: { neutral: 0.5, doc: "width of the face: 0 narrow, 1 wide" },
  brow_raise: { neutral: 0.4, doc: "height of the brows: 0 low, 1 raised (surprise)" },
  brow_slope: { neutral: 0.5, doc: "inner ends of the brows: 0 down (anger), 0.5 flat, 1 up (worry)" },
  brow_knit: { neutral: 0.1, doc: "brows drawn together, a crease between them: 0 none, 1 strong" },
  eye_open: { neutral: 0.75, doc: "how open the eyes are: 0 shut, 1 wide" },
  eye_size: { neutral: 0.5, doc: "size of the eyes" },
  eye_shift: { neutral: 0.5, doc: "one eye above the other: 0 the left one is higher, 0.5 level, 1 the right one is higher" },
  eye_balance: { neutral: 0.5, doc: "one eye larger than the other: 0 the left one, 0.5 equal, 1 the right one" },
  pupil_x: { neutral: 0.5, doc: "gaze: 0 left, 0.5 ahead, 1 right" },
  pupil_y: { neutral: 0.5, doc: "gaze: 0 up, 0.5 ahead, 1 down" },
  mouth_curve: { neutral: 0.55, doc: "corners of the mouth: 0 down (sad), 0.5 straight, 1 up (smile)" },
  mouth_open: { neutral: 0, doc: "how open the mouth is" },
  mouth_width: { neutral: 0.5, doc: "width of the mouth" },
  fatigue: { neutral: 0, doc: "tiredness: heavy lids and bags under the eyes" },
  flush: { neutral: 0, doc: "colour of the cheeks (styles with colour)" },
  hair: { neutral: 0.3, doc: "length of the hair (adult male only; others keep their own)" },
  hair_messy: { neutral: 0, doc: "how tousled the hair is: 0 neat, 1 a mess of tufts and stray hairs (any face)" },
  beard: { neutral: 0, doc: "beard from stubble to full (adult male only)" },
  bruises: { neutral: 0, doc: "marks of a beating: black eyes (adults only) and crossed plasters, 0 none, 1 battered" },
});

/** Discrete switches: glasses (one of at most five kinds) and acne (a count). */
export const SWITCHES = Object.freeze({
  glasses: { neutral: null, doc: "kind of glasses or null; a discrete metric of at most five values" },
  acne: { neutral: 0, doc: "number of spots, 0…maxAcne" },
});

export const GLASSES = Object.freeze(["light", "dark", "round", "visor", "half"]);
export const MAX_GLASSES_VALUES = 5;
export const MAX_ACNE = 12;

export const PARAM_NAMES = Object.freeze(Object.keys(PARAMS));
export const ALL_NAMES = Object.freeze([...PARAM_NAMES, ...Object.keys(SWITCHES)]);

export const clamp01 = (x) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/** The neutral face. */
export function neutral() {
  const out = {};
  for (const [name, spec] of Object.entries(PARAMS)) out[name] = spec.neutral;
  for (const [name, spec] of Object.entries(SWITCHES)) out[name] = spec.neutral;
  return out;
}

/**
 * A full, valid parameter set from a partial one: unknown keys are dropped,
 * numbers are clamped to 0…1, the switches are checked.
 */
export function normalize(partial = {}) {
  const out = neutral();
  for (const name of PARAM_NAMES) {
    if (name in partial) out[name] = clamp01(Number(partial[name]));
  }
  if ("glasses" in partial) {
    const g = partial.glasses;
    out.glasses = g === null || g === undefined || g === "none" ? null : GLASSES.includes(g) ? g : null;
  }
  if ("acne" in partial) out.acne = Math.max(0, Math.min(MAX_ACNE, Math.round(Number(partial.acne) || 0)));
  return out;
}

/** How a person looks, apart from the metrics. */
export function appearance(partial = {}) {
  const gender = partial.gender === "female" ? "female" : "male";
  const age = partial.age === "child" ? "child" : "adult";
  const seed = Number.isInteger(partial.seed) ? partial.seed >>> 0 : 1;
  return { gender, age, seed };
}

/** Hair and beard follow a metric only on an adult male face; elsewhere a quiet skip. */
export function grows(look) {
  return look.gender === "male" && look.age === "adult";
}
