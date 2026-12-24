// Life on top of the state: blinks, glances and yawns. It never changes what
// the face says, only adds small moves for a moment, and it is pure: time and
// chance come in from outside, so it is tested without timers. The face
// drives it (face.js) and draws only while something moves.
//
// The numbers follow measurements of people: about 12 blinks a minute at
// rest, a lid that closes in 76 ms and needs 440 ms to open, 97 % of it in the
// first 300; a jump of the eyes takes 30 ms; a yawn lasts 4–7 s. A tired face
// blinks more often and more slowly and yawns, a tense one stares: it blinks
// less, and its eyes dart about.

import { clamp01, PARAMS } from "./params.js";

/** Defaults. `blink` is blinks a minute of a calm face, 0 for none. */
export const LIFE_DEFAULTS = Object.freeze({ blink: 12, glance: true, yawn: true });

/** The rate stays within these, whatever the face feels: blinks a minute. */
export const BLINK_RANGE = Object.freeze([3, 30]);

const CLOSE_MS = 75;
const OPEN_MS = 440;
const OPEN_SEEN = 0.63; // the lid is 95 % up by then; the rest cannot be seen and is not worth its frames
const JUMP_MS = 30;
const CUT_MS = 250;
const YAWN_FROM = 0.5; // a face less tired than this does not yawn

const lerp = (a, b, k) => a + (b - a) * k;
const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Checks and completes the settings: `true` is the defaults, `false` turns life off. */
export function lifeSettings(o = false) {
  if (o === false || o === null) return null;
  const given = o === true ? {} : o;
  const known = [...Object.keys(LIFE_DEFAULTS), "random"];
  for (const key of Object.keys(given)) if (!known.includes(key)) throw new Error(`unknown life setting "${key}"; known: ${known.join(", ")}`);
  const s = { ...LIFE_DEFAULTS, random: Math.random, ...given };
  if (s.blink !== 0 && !(typeof s.blink === "number" && s.blink >= BLINK_RANGE[0] && s.blink <= BLINK_RANGE[1])) {
    throw new Error(`life.blink must be 0 or ${BLINK_RANGE.join("…")} blinks a minute, got ${s.blink}`);
  }
  for (const key of ["glance", "yawn"]) if (typeof s[key] !== "boolean") throw new Error(`life.${key} must be true or false, got ${s[key]}`);
  if (typeof s.random !== "function") throw new Error("life.random must be a function");
  return s;
}

/** How tired and how tense a face looks, 0…1 each: what its life follows. */
export function feeling(params) {
  const above = (name) => clamp01((params[name] - PARAMS[name].neutral) / (1 - PARAMS[name].neutral));
  return { tired: params.fatigue, tense: Math.max(above("brow_knit"), above("eye_open")) };
}

/** Blinks a minute for a feeling. */
export function blinkRate(rest, { tired, tense }) {
  const [least, most] = BLINK_RANGE;
  return Math.min(most, Math.max(least, rest * (1 + tired) * (1 - 0.7 * tense)));
}

export class Life {
  /** @param settings from lifeSettings(); @param now milliseconds */
  constructor(settings, now) {
    this.s = settings;
    this.feels = { tired: 0, tense: 0 };
    this.reset(now);
  }

  #pick(from, to) {
    return from + (to - from) * this.s.random();
  }

  /** Drops what plays and plans anew: after a hidden tab nothing is made up for. */
  reset(now) {
    this.blink = null;
    this.yawn = null;
    this.look = { x: 0, y: 0 };
    this.jump = null;
    this.left = 0; // places still to look at before the eyes come back
    this.nextBlink = this.s.blink > 0 ? now + this.#blinkGap() : Infinity;
    this.nextGlance = this.s.glance ? now + this.#glanceGap() : Infinity;
    this.nextYawn = this.s.yawn ? now + this.#yawnGap() : Infinity;
  }

  // Uneven on purpose: people are no metronomes. 2–8 s for a calm face.
  #blinkGap() {
    return (60_000 / blinkRate(this.s.blink, this.feels)) * this.#pick(0.4, 1.6);
  }

  #glanceGap() {
    return lerp(9000, 2500, this.feels.tense) * this.#pick(0.5, 1.5);
  }

  #yawnGap() {
    const more = clamp01((this.feels.tired - YAWN_FROM) / (1 - YAWN_FROM));
    return lerp(150_000, 60_000, more) * this.#pick(0.6, 1.4);
  }

  /**
   * Brings life up to `now`: ends what is over, starts what is due.
   * `busy` — the face shows a reaction: no yawning into it.
   */
  advance(now, feels, busy = false) {
    this.feels = feels;
    if (this.blink && now >= this.blink.end) this.blink = null;
    if (this.jump && now >= this.jump.start + JUMP_MS) {
      this.look = this.jump.to;
      this.jump = null;
    }
    if (this.yawn && now >= this.yawn.end) this.yawn = null;

    if (now >= this.nextYawn) {
      if (feels.tired >= YAWN_FROM && !busy) this.yawnNow(now);
      else this.nextYawn = now + this.#yawnGap();
    }
    if (now >= this.nextBlink) {
      // Now and then a tired or a tense face screws its eyes up for a moment.
      const tight = this.s.random() < 0.15 * Math.max(feels.tired, feels.tense);
      const close = CLOSE_MS * (1 + feels.tired);
      const hold = tight ? this.#pick(250, 600) : 0;
      const open = OPEN_MS * (1 + 0.5 * feels.tired);
      this.blink = { start: now, close, hold, open, tight, end: now + close + hold + open * OPEN_SEEN };
      this.nextBlink = Math.max(this.blink.end + 100, now + this.#blinkGap());
    }
    if (now >= this.nextGlance) this.#glance(now);
  }

  // A calm face looks aside once and back; a tense one looks at several places.
  #glance(now) {
    const { tense } = this.feels;
    const away = this.look.x !== 0 || this.look.y !== 0;
    if (!away) this.left = 1 + Math.floor(this.#pick(0, 1 + 3 * tense));
    let to = { x: 0, y: 0 };
    if (this.left > 0) {
      const side = this.look.x > 0 ? -1 : this.look.x < 0 ? 1 : this.s.random() < 0.5 ? -1 : 1;
      to = { x: side * this.#pick(0.2, 0.35), y: this.#pick(-0.12, 0.12) };
      this.left -= 1;
      this.nextGlance = now + JUMP_MS + this.#pick(300, lerp(3000, 900, tense));
    } else {
      this.nextGlance = now + JUMP_MS + this.#glanceGap();
    }
    this.jump = { start: now, from: this.look, to };
  }

  /** Yawns now, whatever the chance says; not into another yawn. */
  yawnNow(now) {
    if (this.yawn) return;
    const length = this.#pick(4000, 7000);
    this.blink = null;
    this.yawn = { start: now, length, end: now + length, cut: Infinity };
    // The eyes are shut in a yawn anyway: the next blink comes after it.
    this.nextBlink = Math.max(this.nextBlink, this.yawn.end + 500);
    this.nextYawn = this.yawn.end + this.#yawnGap();
  }

  /** An event is on: a yawn stops at once, but not in one frame. */
  hush(now) {
    if (!this.yawn || this.yawn.cut !== Infinity) return;
    this.yawn.cut = now;
    this.yawn.end = Math.min(this.yawn.end, now + CUT_MS);
  }

  /** Whether the face has to be drawn frame by frame now. */
  moving() {
    return Boolean(this.blink || this.jump || this.yawn);
  }

  /** How long a frame may stand: quick moves need every other frame of the screen, slow ones fewer. */
  frameMs(now) {
    const opening = this.blink && now > this.blink.start + this.blink.close + this.blink.hold;
    return this.jump || (this.blink && !(opening && this.lid(now) < 0.5)) ? 30 : 45;
  }

  /** When something starts next. */
  due() {
    return Math.min(this.nextBlink, this.nextGlance, this.nextYawn);
  }

  /** How far the lids are down, 0…1: a fast fall, a rise that is quick at first. */
  lid(now) {
    const b = this.blink;
    if (!b) return 0;
    const t = now - b.start;
    if (t <= 0) return 0;
    if (t < b.close) return t / b.close;
    if (t < b.close + b.hold) return 1;
    return Math.pow(1 - clamp01((t - b.close - b.hold) / b.open), 3);
  }

  /** How far a yawn is open, 0…1: breathe in, hold, let go; slow at both ends. */
  gape(now) {
    const y = this.yawn;
    if (!y) return 0;
    const at = (t) => {
      const k = clamp01((t - y.start) / y.length);
      return k < 0.45 ? inOut(k / 0.45) : k < 0.6 ? 1 : inOut((1 - k) / 0.4);
    };
    if (now < y.cut) return at(now);
    return at(y.cut) * (1 - clamp01((now - y.cut) / CUT_MS));
  }

  /** The parameters to draw at `now` for a state. */
  apply(params, now) {
    if (!this.moving() && this.look.x === 0 && this.look.y === 0) return params;
    const out = { ...params };
    const g = this.gape(now);
    if (g > 0) {
      const to = { mouth_open: 1, mouth_curve: 0.4, mouth_width: 0.45, eye_open: 0.04, brow_raise: 0.75, brow_slope: 0.6 };
      for (const [name, value] of Object.entries(to)) out[name] = lerp(out[name], value, g);
    }
    const j = this.jump ? clamp01((now - this.jump.start) / JUMP_MS) : 1;
    const from = this.jump ? this.jump.from : this.look;
    const to = this.jump ? this.jump.to : this.look;
    out.pupil_x = clamp01(out.pupil_x + lerp(from.x, to.x, j));
    out.pupil_y = clamp01(out.pupil_y + lerp(from.y, to.y, j));
    const lid = this.lid(now);
    if (lid > 0) {
      out.eye_open *= 1 - lid;
      if (this.blink.tight) {
        out.brow_raise = clamp01(out.brow_raise - 0.2 * lid);
        out.brow_knit = clamp01(out.brow_knit + 0.4 * lid);
      }
    }
    return out;
  }
}
