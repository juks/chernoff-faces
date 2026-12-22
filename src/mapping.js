// The layer «metric → parameter»: which metric drives which feature, and how.
// It lives in the settings, not in the code (the result of a Chernoff face
// depends on the assignment of features, so the assignment must be easy to
// change).
//
// A rule for a continuous parameter:
//   { metric: "quality_index", domain: [40, 90], curve: "linear" | "log" | "sqrt",
//     invert: false, range: [0, 1], smoothing: 0.3 }
// A rule for glasses (a discrete metric, at most five values):
//   { metric: "alerts", values: { ok: null, warn: "light", crit: "dark" } }
// A rule for acne (a count):
//   { metric: "bugs", domain: [0, 20] }

import { clamp01, GLASSES, MAX_ACNE, MAX_GLASSES_VALUES, PARAM_NAMES } from "./params.js";

const curves = {
  linear: (t) => t,
  sqrt: (t) => Math.sqrt(t),
  log: (t) => Math.log1p(9 * t) / Math.log(10),
  square: (t) => t * t,
};

export class MappingError extends Error {}

/** Checks a mapping and returns it frozen; throws MappingError on a bad rule. */
export function checkMapping(mapping = {}) {
  for (const [param, rule] of Object.entries(mapping)) {
    if (!rule || typeof rule.metric !== "string" || rule.metric === "") {
      throw new MappingError(`${param}: a rule needs a metric code`);
    }
    if (param === "glasses") {
      const values = rule.values ?? {};
      const keys = Object.keys(values);
      if (keys.length === 0) throw new MappingError("glasses: values are required");
      if (keys.length > MAX_GLASSES_VALUES) {
        throw new MappingError(`glasses: at most ${MAX_GLASSES_VALUES} values, got ${keys.length}`);
      }
      for (const [key, kind] of Object.entries(values)) {
        if (kind !== null && !GLASSES.includes(kind)) {
          throw new MappingError(`glasses: unknown kind "${kind}" for "${key}"`);
        }
      }
      continue;
    }
    if (param !== "acne" && !PARAM_NAMES.includes(param)) {
      throw new MappingError(`unknown parameter "${param}"`);
    }
    if (rule.curve !== undefined && !(rule.curve in curves)) {
      throw new MappingError(`${param}: unknown curve "${rule.curve}"`);
    }
    const [lo, hi] = rule.domain ?? [0, 1];
    if (!(Number.isFinite(lo) && Number.isFinite(hi) && lo !== hi)) {
      throw new MappingError(`${param}: domain must be two different numbers`);
    }
  }
  return Object.freeze({ ...mapping });
}

/** Metrics as a map code → metric, from an array or an object. */
export function metricIndex(metrics) {
  if (Array.isArray(metrics)) return new Map(metrics.map((m) => [m.code, m]));
  return new Map(Object.entries(metrics ?? {}).map(([code, m]) => [code, typeof m === "object" ? { code, ...m } : { code, value: m }]));
}

/** One rule applied to one metric: a value 0…1 for a parameter. */
export function scale(rule, value) {
  const [lo, hi] = rule.domain ?? [0, 1];
  let t = clamp01((Number(value) - lo) / (hi - lo));
  t = (curves[rule.curve ?? "linear"])(t);
  if (rule.invert) t = 1 - t;
  const [a, b] = rule.range ?? [0, 1];
  return clamp01(a + (b - a) * t);
}

/**
 * Parameters from metrics. Only the parameters with a rule and a present
 * metric are returned; the others keep whatever the face has.
 */
export function apply(mapping, metrics) {
  const index = metricIndex(metrics);
  const out = {};
  for (const [param, rule] of Object.entries(mapping)) {
    const metric = index.get(rule.metric);
    if (!metric) continue;
    if (param === "glasses") {
      const key = String(metric.level ?? metric.value);
      if (key in rule.values) out.glasses = rule.values[key];
      continue;
    }
    if (metric.value === null || metric.value === undefined || !Number.isFinite(Number(metric.value))) continue;
    if (param === "acne") {
      out.acne = Math.round(scale({ ...rule, range: [0, 1] }, metric.value) * (rule.max ?? MAX_ACNE));
      continue;
    }
    out[param] = scale(rule, metric.value);
  }
  return out;
}

/** Exponential smoothing of a new target against the last one, per rule. */
export function smooth(mapping, last, next) {
  const out = { ...next };
  for (const [param, value] of Object.entries(next)) {
    const k = mapping[param]?.smoothing ?? 0;
    if (k > 0 && typeof value === "number" && typeof last?.[param] === "number") {
      out[param] = last[param] + (1 - k) * (value - last[param]);
    }
  }
  return out;
}

/** Which metrics stand behind a parameter (for the tooltips). */
export function sources(mapping, param) {
  const rule = mapping[param];
  return rule ? [rule.metric] : [];
}
