// Reactions to one-off events: a short expression on top of the state, with
// a damper against flapping. The damper is pure (time comes in as an
// argument), so it is tested without timers; the face drives it.

import { PARAMS } from "./params.js";

/** Defaults; every time is in milliseconds. */
export const REACTION_DEFAULTS = Object.freeze({
  hold: 2500, // how long a reaction stays on the face
  gap: 10_000, // at least this long between two reactions; events in between are pooled
  repeat: 120_000, // the same subject again within this time is ignored
  stale: 60_000, // an event older than this (by its `at`) is ignored
  threshold: 0.3, // a valence (single or pooled) weaker than this shows nothing
});

/** What a reaction does to the face, per unit of valence. */
export const REACTION_EFFECTS = Object.freeze({
  glad: Object.freeze({ mouth_curve: 0.45, mouth_width: 0.15, eye_open: -0.1, brow_raise: 0.1 }),
  hurt: Object.freeze({ brow_raise: 0.45, brow_knit: 0.3, eye_open: 0.25, mouth_open: 0.45, mouth_curve: -0.3 }),
});

/** `quality` for `quality.up` and `quality.down`: the kind up to its last dot. */
export function subjectOf(kind) {
  const s = String(kind ?? "");
  const dot = s.lastIndexOf(".");
  return dot > 0 ? s.slice(0, dot) : s;
}

function moment(at, now) {
  if (at === undefined || at === null || at === "") return now;
  const t = typeof at === "number" ? at : Date.parse(at);
  return Number.isFinite(t) ? t : now;
}

function positive(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error(`reactions.${name} must be a number ≥ 0, got ${value}`);
  return value;
}

/** Checks and completes the reaction settings; `false` turns reactions off. */
export function reactionSettings(o = {}) {
  if (o === false) return null;
  const known = new Set([...Object.keys(REACTION_DEFAULTS), "effects", "subject", "onShow"]);
  for (const key of Object.keys(o)) if (!known.has(key)) throw new Error(`unknown reactions setting "${key}"; known: ${[...known].join(", ")}`);
  const s = { ...REACTION_DEFAULTS, ...o };
  for (const key of Object.keys(REACTION_DEFAULTS)) positive(s[key], key);
  if (s.threshold > 1) throw new Error(`reactions.threshold must be at most 1, got ${s.threshold}`);
  s.effects = { glad: { ...REACTION_EFFECTS.glad, ...o.effects?.glad }, hurt: { ...REACTION_EFFECTS.hurt, ...o.effects?.hurt } };
  for (const [side, table] of Object.entries(s.effects)) {
    for (const [param, d] of Object.entries(table)) {
      if (!(param in PARAMS)) throw new Error(`reactions.effects.${side}: unknown parameter "${param}"`);
      if (typeof d !== "number" || !Number.isFinite(d)) throw new Error(`reactions.effects.${side}.${param} must be a number`);
    }
  }
  s.subject = o.subject ?? subjectOf;
  return s;
}

/**
 * The anti-flap damper. `offer(event, now)` says what happens to one event:
 * - `shown`: it plays now (`show` carries it);
 * - `pooled`: a reaction played less than `gap` ago; the event joins the pool
 *   and `flush(now)` plays the pool's sum once the gap is over;
 * - `repeat`: its subject came less than `repeat` ago (a value swinging up and
 *   down, or the same event again);
 * - `stale`: older than `stale` (a replay after a reconnect);
 * - `weak`: its valence is below `threshold`;
 * - `invalid`: no kind or no numeric valence.
 */
export class Damper {
  constructor(settings) {
    this.s = settings;
    this.lastShown = -Infinity;
    this.seen = new Map(); // subject → time it was last accepted
    this.pool = null;
  }

  offer(event, now) {
    const valence = Number(event?.valence);
    if (!event?.kind || !Number.isFinite(valence)) return { verdict: "invalid" };
    if (now - moment(event.at, now) > this.s.stale) return { verdict: "stale" };
    if (Math.abs(valence) < this.s.threshold) return { verdict: "weak" };
    const subject = this.s.subject(event.kind);
    if (now - (this.seen.get(subject) ?? -Infinity) < this.s.repeat) return { verdict: "repeat" };
    this.seen.set(subject, now);
    for (const [key, at] of this.seen) if (now - at >= this.s.repeat) this.seen.delete(key);
    const one = { kind: event.kind, valence: Math.max(-1, Math.min(1, valence)), label: event.label };
    if (!this.pool && now - this.lastShown >= this.s.gap) {
      this.lastShown = now;
      return { verdict: "shown", show: one };
    }
    this.pool ??= { sum: 0, events: [] };
    this.pool.sum += one.valence;
    this.pool.events.push(one);
    return { verdict: "pooled", due: this.lastShown + this.s.gap };
  }

  /** Plays the pool if the gap is over: their valences add up, so opposite events cancel. */
  flush(now) {
    if (!this.pool || now - this.lastShown < this.s.gap) return null;
    const { sum, events } = this.pool;
    this.pool = null;
    const valence = Math.max(-1, Math.min(1, sum));
    if (Math.abs(valence) < this.s.threshold) return null;
    const lead = events.filter((e) => Math.sign(e.valence) === Math.sign(valence)).sort((a, b) => Math.abs(b.valence) - Math.abs(a.valence))[0];
    this.lastShown = now;
    return { kind: lead.kind, valence, label: lead.label, count: events.length };
  }
}

/** The parameter offsets of a reaction with this valence. */
export function reactionOffsets(effects, valence) {
  const [table, w] = valence >= 0 ? [effects.glad, valence] : [effects.hurt, -valence];
  return Object.fromEntries(Object.entries(table).map(([param, d]) => [param, d * w]));
}
