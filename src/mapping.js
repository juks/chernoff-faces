// The layer «metric → face»: which metric drives which feature, and how. It
// lives in the settings, not in the code: what a Chernoff face says depends on
// which metric got which feature, so that choice must be easy to change.
//
// A mapping is an object; each key is what the metric moves, each value the
// rule. The key is one of:
//   - an expression (EFFECTS): mood, anger, alarm, tiredness, neglect — one
//     metric moves several features together, in the right directions;
//   - a parameter (PARAMS): one feature, for fine control;
//   - glasses: a metric of at most five values, each with its kind of glasses;
//   - acne: a count of spots.
//
// A rule: { metric, domain: [a, b], curve, range: [from, to], invert, smoothing }.
// The metric's value at `a` gives 0, at `b` gives 1 — write the domain in the
// direction you mean: [0, 5] for an error rate, [90, 40] for a quality index
// where low is bad.
//
// A key may take a list of rules instead of one: several metrics speak for one
// feature, and the one that moves it furthest is heard.

import { clamp01, GLASSES, MAX_ACNE, MAX_GLASSES_VALUES, PARAM_NAMES, PARAMS } from "./params.js";

const curves = {
  linear: (t) => t,
  sqrt: (t) => Math.sqrt(t),
  log: (t) => Math.log1p(9 * t) / Math.log(10),
  square: (t) => t * t,
};

/**
 * Expressions: how far each parameter moves from neutral when the rule gives
 * 1. `rest` is the value with no effect: 0 for one-sided expressions; `mood`
 * rests at 0.5 and goes from sad (`low`, at 0) to glad (`high`, at 1).
 * Expressions add up; a rule for the parameter itself wins over them.
 * `mutes` names an expression whose glad half (`high`) fades as this one
 * grows: a frightened face does not smile.
 */
export const EFFECTS = Object.freeze({
  mood: {
    rest: 0.5,
    low: { mouth_curve: -0.5, brow_slope: 0.3, eye_open: -0.1 },
    high: { mouth_curve: 0.45, mouth_width: 0.2 },
    doc: "0 sad, 0.5 calm, 1 glad",
  },
  anger: {
    rest: 0,
    high: { brow_slope: -0.4, brow_knit: 0.8, brow_raise: -0.15, mouth_curve: -0.2 },
    doc: "a frown: brows down and drawn together, the mouth tight",
  },
  alarm: {
    rest: 0,
    high: { brow_raise: 0.6, eye_open: 0.25, mouth_open: 0.6, brow_slope: 0.3, mouth_curve: -0.35 },
    mutes: "mood",
    doc: "fright: brows up, eyes wide, the mouth round and open, never a smile",
  },
  tiredness: {
    rest: 0,
    high: { fatigue: 1, eye_open: -0.2, mouth_curve: -0.1 },
    doc: "heavy lids, bags under the eyes, the corners of the mouth down",
  },
  neglect: {
    rest: 0,
    high: { beard: 1, hair: 0.7, hair_messy: 0.35 },
    doc: "time without care: hair and beard grow (adult male), hair gets messy",
  },
});

export class MappingError extends Error {}

const KEYS = [...Object.keys(EFFECTS), ...PARAM_NAMES, "glasses", "acne"];

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

function hint(name, known) {
  const best = known
    .map((k) => [k, k.startsWith(name) || name.startsWith(k) ? 1 : distance(name, k)])
    .sort((x, y) => x[1] - y[1])[0];
  return best && best[1] <= Math.max(2, name.length / 3) ? `; did you mean "${best[0]}"?` : `; known: ${known.join(", ")}`;
}

/** The rules of a mapping as [key, rule] pairs; a list of rules gives a pair each. */
export function allRules(mapping) {
  return Object.entries(mapping).flatMap(([key, given]) => [given].flat().map((rule) => [key, rule]));
}

/** Checks a mapping and returns it frozen; throws MappingError on a bad rule. */
export function checkMapping(mapping = {}) {
  for (const [key, given] of Object.entries(mapping)) {
    if (!KEYS.includes(key)) throw new MappingError(`unknown key "${key}"${hint(key, KEYS)}`);
    if (Array.isArray(given) && given.length === 0) throw new MappingError(`${key}: the list of rules is empty`);
    if (Array.isArray(given) && key === "glasses") throw new MappingError("glasses: one rule only, its values have no order");
  }
  for (const [key, rule] of allRules(mapping)) {
    if (!rule || typeof rule.metric !== "string" || rule.metric === "") {
      throw new MappingError(`${key}: a rule needs a metric code`);
    }
    if (key === "glasses") {
      const values = rule.values ?? {};
      const keys = Object.keys(values);
      if (keys.length === 0) throw new MappingError("glasses: values are required");
      if (keys.length > MAX_GLASSES_VALUES) {
        throw new MappingError(`glasses: at most ${MAX_GLASSES_VALUES} values, got ${keys.length}`);
      }
      for (const [value, kind] of Object.entries(values)) {
        if (kind !== null && !GLASSES.includes(kind)) {
          throw new MappingError(`glasses: unknown kind "${kind}" for "${value}"${hint(String(kind), GLASSES)}`);
        }
      }
      continue;
    }
    if (rule.curve !== undefined && !(rule.curve in curves)) {
      throw new MappingError(`${key}: unknown curve "${rule.curve}"${hint(String(rule.curve), Object.keys(curves))}`);
    }
    for (const field of ["domain", "range"]) {
      if (rule[field] === undefined) continue;
      const [a, b] = rule[field];
      if (!(rule[field].length === 2 && Number.isFinite(a) && Number.isFinite(b) && a !== b)) {
        throw new MappingError(`${key}: ${field} must be two different numbers`);
      }
    }
  }
  return Object.freeze({ ...mapping });
}

/** Metrics as a map code → metric, from an array or an object. */
export function metricIndex(metrics) {
  if (metrics instanceof Map) return metrics;
  if (Array.isArray(metrics)) return new Map(metrics.map((m) => [m.code, m]));
  return new Map(Object.entries(metrics ?? {}).map(([code, m]) => [code, m !== null && typeof m === "object" ? { code, ...m } : { code, value: m }]));
}

/** One rule applied to one metric value: a number 0…1. */
export function scale(rule, value) {
  const [lo, hi] = rule.domain ?? [0, 1];
  let t = clamp01((Number(value) - lo) / (hi - lo));
  t = (curves[rule.curve ?? "linear"])(t);
  if (rule.invert) t = 1 - t;
  const [a, b] = rule.range ?? [0, 1];
  return clamp01(a + (b - a) * t);
}

/** How far an expression at t moves each parameter from neutral. */
function offsets(effect, t) {
  const out = {};
  if (t >= effect.rest) {
    const k = effect.rest < 1 ? (t - effect.rest) / (1 - effect.rest) : 0;
    for (const [param, d] of Object.entries(effect.high ?? {})) out[param] = d * k;
  } else {
    const k = (effect.rest - t) / effect.rest;
    for (const [param, d] of Object.entries(effect.low ?? {})) out[param] = d * k;
  }
  return out;
}

/**
 * Parameters from metrics. Only what a rule with a present metric drives is
 * returned; the rest keeps whatever the face has. Pass every metric known so
 * far (Face does), so expressions sharing a parameter add up every time.
 */
export function apply(mapping, metrics) {
  const index = metricIndex(metrics);
  const out = {};
  const shift = {};
  const muted = mutes(mapping, index);
  for (const [key, given] of Object.entries(mapping)) {
    if (key === "glasses") {
      const metric = index.get(given.metric);
      const value = String(metric?.level ?? metric?.value);
      if (metric && value in given.values) out.glasses = given.values[value];
      continue;
    }
    const rules = [given].flat();
    if (key === "acne") {
      const spots = rules.map((rule) => [rule, reading({ ...rule, range: [0, 1] }, index)]).filter(([, t]) => t !== null);
      if (spots.length > 0) out.acne = Math.max(...spots.map(([rule, t]) => Math.round(t * (rule.max ?? MAX_ACNE))));
      continue;
    }
    const t = furthest(rules.map((rule) => reading(rule, index)), EFFECTS[key]?.rest ?? PARAMS[key].neutral);
    if (t === null) continue;
    if (key in EFFECTS) {
      const k = t > EFFECTS[key].rest ? 1 - (muted[key] ?? 0) : 1;
      for (const [param, d] of Object.entries(offsets(EFFECTS[key], t))) shift[param] = (shift[param] ?? 0) + k * d;
    } else {
      out[key] = t;
    }
  }
  for (const [param, d] of Object.entries(shift)) {
    if (!(param in out)) out[param] = clamp01(PARAMS[param].neutral + d);
  }
  return out;
}

/** What a rule makes of its metric now, 0…1; null without a number. */
function reading(rule, index) {
  const value = index.get(rule.metric)?.value;
  if (value === undefined || value === null || !Number.isFinite(Number(value))) return null;
  return scale(rule, value);
}

/** The reading furthest from rest; the first of equals. */
function furthest(readings, rest) {
  return readings.reduce((best, t) => (t !== null && (best === null || Math.abs(t - rest) > Math.abs(best - rest)) ? t : best), null);
}

/** How much of an expression's glad half others take away: all of it when they are half way. */
function mutes(mapping, index) {
  const out = {};
  for (const [key, rule] of allRules(mapping)) {
    const target = EFFECTS[key]?.mutes;
    const t = target ? reading(rule, index) : null;
    if (t === null) continue;
    out[target] = Math.max(out[target] ?? 0, Math.min(1, 2 * t));
  }
  return out;
}

/** The mapping keys that move a parameter: its own rule and expressions. */
export function drivers(mapping, param) {
  return Object.keys(mapping).filter((key) => key === param || (key in EFFECTS && (param in (EFFECTS[key].high ?? {}) || param in (EFFECTS[key].low ?? {}))));
}

/** Exponential smoothing of a new target against the last one: the strongest smoothing of the rules behind each parameter. */
export function smooth(mapping, last, next) {
  const out = { ...next };
  for (const [param, value] of Object.entries(next)) {
    const k = Math.max(0, ...drivers(mapping, param).flatMap((key) => [mapping[key]].flat().map((rule) => rule.smoothing ?? 0)));
    if (k > 0 && typeof value === "number" && typeof last?.[param] === "number") {
      out[param] = last[param] + (1 - k) * (value - last[param]);
    }
  }
  return out;
}

/** Which metrics stand behind a parameter (for the tooltips). */
export function sources(mapping, param) {
  return [...new Set(drivers(mapping, param).flatMap((key) => [mapping[key]].flat().map((rule) => rule.metric)))];
}
