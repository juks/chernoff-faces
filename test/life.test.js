import assert from "node:assert/strict";
import { test } from "node:test";

import { appearance, BLINK_RANGE, blinkRate, Face, feeling, Life, lifeSettings, neutral, normalize, renderer } from "../src/index.js";
import { PARAM_NAMES } from "../src/params.js";
import { frameState } from "../src/styles/sprite.js";
import { rng } from "../src/random.js";

const CALM = { tired: 0, tense: 0 };
const settings = (o = {}, seed = 7) => lifeSettings({ random: rng(seed), ...o });

/** Runs a life for `ms` in steps of a frame; calls back on every frame. */
function live(o, feels, ms, each = () => {}, seed = 7) {
  const life = new Life(settings(o, seed), 0);
  const seen = { blinks: [], yawns: [], jumps: 0, places: [] };
  let [blink, yawn, jump] = [null, null, null];
  for (let now = 0; now <= ms; now += 16) {
    life.advance(now, feels);
    if (life.blink && life.blink !== blink) seen.blinks.push({ ...life.blink });
    if (life.yawn && life.yawn !== yawn) seen.yawns.push({ ...life.yawn });
    if (life.jump && life.jump !== jump) {
      seen.jumps += 1;
      seen.places.push(life.jump.to);
    }
    [blink, yawn, jump] = [life.blink, life.yawn, life.jump];
    each(life, now);
  }
  return seen;
}

test("life is off unless asked for, and its settings are checked", () => {
  assert.equal(lifeSettings(), null);
  assert.equal(lifeSettings(false), null);
  assert.equal(lifeSettings(true).blink, 12);
  assert.throws(() => lifeSettings({ blnk: 3 }), /unknown life setting "blnk"/);
  assert.throws(() => lifeSettings({ blink: 90 }), /life\.blink/);
  assert.throws(() => lifeSettings({ blink: NaN }), /life\.blink/);
  assert.throws(() => lifeSettings({ yawn: 1 }), /life\.yawn/);
  assert.equal(new Face({}).lifeSettings, null);
});

test("a calm face blinks about 12 times a minute, unevenly", () => {
  const { blinks } = live({}, CALM, 20 * 60_000);
  const rate = blinks.length / 20;
  assert.ok(rate > 10 && rate < 14, `rate ${rate}`);
  const gaps = blinks.slice(1).map((b, i) => b.start - blinks[i].start);
  assert.ok(Math.min(...gaps) >= 1900 && Math.max(...gaps) <= 8100, `gaps ${Math.min(...gaps)}…${Math.max(...gaps)}`);
  assert.ok(Math.max(...gaps) - Math.min(...gaps) > 4000, "no metronome");
});

test("a tired face blinks more, a tense one less, always within the range", () => {
  const rest = blinkRate(12, CALM);
  assert.ok(blinkRate(12, { tired: 1, tense: 0 }) > rest);
  assert.ok(blinkRate(12, { tired: 0, tense: 1 }) < rest);
  for (const b of [3, 12, 30]) {
    for (const tired of [0, 0.5, 1]) {
      for (const tense of [0, 0.5, 1]) {
        const r = blinkRate(b, { tired, tense });
        assert.ok(r >= BLINK_RANGE[0] && r <= BLINK_RANGE[1], `${b} ${tired} ${tense}: ${r}`);
      }
    }
  }
});

test("the lid falls faster than it rises, and slower on a tired face", () => {
  const { blinks } = live({}, CALM, 60_000);
  for (const b of blinks) {
    assert.equal(b.close, 75);
    assert.equal(b.open, 440);
  }
  const life = new Life(settings(), 0);
  life.blink = { start: 0, close: 75, hold: 0, open: 440, end: 515 };
  assert.equal(life.lid(0), 0);
  assert.equal(life.lid(75), 1);
  assert.ok(life.lid(75 + 300) < 0.04, "97 % open after 300 ms");
  assert.equal(life.lid(515), 0);
  const b = blinks[0];
  const end = new Life(settings(), 0);
  end.blink = b;
  assert.ok(end.lid(b.end) <= 0.055, "what is cut off cannot be seen");
  const tired = live({}, { tired: 1, tense: 0 }, 60_000).blinks[0];
  assert.ok(tired.close > 75 && tired.open > 440);
});

test("only a tired face yawns: 4–7 s, rarely, with its eyes shut at the peak", () => {
  assert.equal(live({}, CALM, 30 * 60_000).yawns.length, 0);
  let peak = 0;
  let shut = 1;
  const { yawns } = live({}, { tired: 0.9, tense: 0 }, 30 * 60_000, (life, now) => {
    const g = life.gape(now);
    if (g <= peak) return;
    peak = g;
    shut = life.apply(neutral(), now).eye_open;
  });
  assert.ok(yawns.length >= 10 && yawns.length <= 50, `${yawns.length} in half an hour`);
  for (const y of yawns) assert.ok(y.length >= 4000 && y.length <= 7000);
  assert.ok(peak > 0.99 && shut < 0.1);
  assert.equal(live({ yawn: false }, { tired: 1, tense: 0 }, 30 * 60_000).yawns.length, 0);
});

test("a yawn does not start into a reaction and gives way to one smoothly", () => {
  const life = new Life(settings(), 0);
  life.nextYawn = 100;
  life.advance(100, { tired: 1, tense: 0 }, true);
  assert.equal(life.yawn, null);
  life.nextYawn = 200;
  life.advance(200, { tired: 1, tense: 0 });
  const { length } = life.yawn;
  const at = 200 + length / 2;
  const before = life.gape(at);
  life.hush(at);
  assert.ok(Math.abs(life.gape(at) - before) < 1e-9, "no jump");
  assert.ok(life.gape(at + 125) < before && life.gape(at + 125) > 0);
  assert.equal(life.gape(at + 250), 0);
  life.advance(at + 260, { tired: 1, tense: 0 });
  assert.equal(life.yawn, null);
});

test("the eyes always come back, and a tense face looks about more", () => {
  const calm = live({ blink: 0 }, CALM, 10 * 60_000);
  const tense = live({ blink: 0 }, { tired: 0, tense: 1 }, 10 * 60_000);
  assert.ok(tense.jumps > 2 * calm.jumps, `${tense.jumps} and ${calm.jumps}`);
  assert.ok(calm.places.filter((p) => p.x === 0 && p.y === 0).length >= calm.jumps / 3);
  for (const p of [...calm.places, ...tense.places]) assert.ok(Math.abs(p.x) <= 0.35 && Math.abs(p.y) <= 0.12);
  assert.equal(live({ glance: false }, { tired: 0, tense: 1 }, 60_000).jumps, 0);
});

test("life moves only eyes, brows and mouth, stays valid and leaves the state alone", () => {
  const state = Object.freeze(normalize({ fatigue: 0.8, brow_knit: 0.7, pupil_x: 0.95, eye_open: 1 }));
  const free = new Set(["pupil_x", "pupil_y", "eye_open", "brow_raise", "brow_knit", "brow_slope", "mouth_open", "mouth_curve", "mouth_width"]);
  live({}, feeling(state), 10 * 60_000, (life, now) => {
    const p = life.apply(state, now);
    for (const name of PARAM_NAMES) {
      assert.ok(p[name] >= 0 && p[name] <= 1, `${name} ${p[name]}`);
      if (!free.has(name)) assert.equal(p[name], state[name], name);
    }
    if (!life.moving() && life.look.x === 0) assert.equal(p, state);
  });
});

test("the same seed lives the same life", () => {
  assert.deepEqual(live({}, CALM, 60_000, undefined, 3), live({}, CALM, 60_000, undefined, 3));
  assert.notDeepEqual(live({}, CALM, 60_000, undefined, 3), live({}, CALM, 60_000, undefined, 4));
});

test("a sprite blinks without looking hurt", () => {
  const worried = normalize({ brow_slope: 0.9, eye_open: 0.7 });
  const blink = { ...worried, eye_open: 0 };
  assert.equal(frameState(worried, worried).shut, undefined);
  assert.deepEqual(frameState(blink, worried), { ...frameState(worried), shut: true });
  assert.equal(frameState({ ...worried, mouth_open: 1, eye_open: 0 }, worried).reaction, "yawn");
});

// ---- The face in a page: a virtual clock and the little of a DOM it needs ----

function world(t, { reduced = false } = {}) {
  const saved = {};
  const put = (name, value) => {
    saved[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  let now = 0;
  let id = 0;
  const jobs = new Map();
  const media = { matches: reduced, on: new Set(), addEventListener: (_, f) => media.on.add(f), removeEventListener: (_, f) => media.on.delete(f) };
  const observers = new Set();
  put("performance", { now: () => now });
  put("setTimeout", (fn, ms) => (jobs.set(++id, { at: now + ms, fn }), id));
  put("clearTimeout", (k) => jobs.delete(k));
  put("requestAnimationFrame", (fn) => (jobs.set(++id, { at: now + 16, fn, frame: true }), id));
  put("cancelAnimationFrame", (k) => jobs.delete(k));
  put("matchMedia", () => media);
  put("IntersectionObserver", class {
    constructor(fn) {
      this.fn = fn;
    }
    observe() {
      observers.add(this);
      this.fn([{ isIntersecting: true }]);
    }
    disconnect() {
      observers.delete(this);
    }
  });
  t.after(() => {
    for (const [name, d] of Object.entries(saved)) d ? Object.defineProperty(globalThis, name, d) : delete globalThis[name];
  });
  const doc = { hidden: false, on: new Set(), addEventListener: (_, f) => doc.on.add(f), removeEventListener: (_, f) => doc.on.delete(f) };
  const group = { innerHTML: "", style: {} };
  doc.createElementNS = () => ({ style: {}, setAttribute() {}, append() {}, remove() {}, querySelector: () => group });
  const w = {
    jobs, doc, media, observers, group,
    drawn: 0,
    host: { ownerDocument: doc, append() {}, style: {} },
    run(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...jobs].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > end) break;
        jobs.delete(next[0]);
        now = Math.max(now, next[1].at);
        next[1].fn(now);
      }
      now = end;
    },
    hide(v) {
      doc.hidden = v;
      for (const f of doc.on) f();
    },
    scroll(v) {
      for (const o of observers) o.fn([{ isIntersecting: v }]);
    },
  };
  const last = {};
  w.last = last;
  w.renderer = {
    render(params) {
      w.drawn += 1;
      last.params = params;
      return { view: { width: 1, height: 1 }, defs: "", body: String(w.drawn), regions: {} };
    },
  };
  return w;
}

test("between moves nothing is drawn: one timer, no frames", (t) => {
  const w = world(t);
  const face = new Face({ renderer: w.renderer, life: { glance: false, yawn: false, random: rng(5) } }).mount(w.host);
  w.run(1500);
  assert.equal(w.drawn, 1, "only the first drawing");
  assert.equal(w.jobs.size, 1);
  assert.ok(![...w.jobs.values()].some((j) => j.frame));
  w.drawn = 0;
  w.run(5 * 60_000);
  const frames = w.drawn / 5;
  assert.ok(frames > 12 * 5 && frames < 14 * 12, `${frames} whole drawings a minute`);
  face.destroy();
  assert.equal(w.jobs.size, 0);
  assert.equal(w.doc.on.size + w.media.on.size + w.observers.size, 0, "no listeners left");
});

test("a face without life has no timers at all", (t) => {
  const w = world(t);
  new Face({ renderer: w.renderer }).mount(w.host);
  w.run(60_000);
  assert.equal(w.drawn, 1);
  assert.equal(w.jobs.size, 0);
});

for (const [name, sleep, wake] of [
  ["a hidden tab", (w) => w.hide(true), (w) => w.hide(false)],
  ["a face scrolled away", (w) => w.scroll(false), (w) => w.scroll(true)],
  ["less motion", (w) => { w.media.matches = true; w.media.on.forEach((f) => f()); }, (w) => { w.media.matches = false; w.media.on.forEach((f) => f()); }],
]) {
  test(`${name} stops life at the plain state, and nothing is made up for later`, (t) => {
    const w = world(t);
    const face = new Face({ renderer: w.renderer, life: { random: rng(5) } }).mount(w.host);
    while (!(face.life.blink && face.life.lid(performance.now()) > 0.5)) w.run(16);
    sleep(w);
    assert.equal(w.last.params, face.params, "the eye is not left half shut");
    w.run(100);
    w.drawn = 0;
    w.run(10 * 60_000);
    assert.equal(w.drawn, 0);
    assert.equal(w.jobs.size, 0);
    wake(w);
    w.run(1000);
    assert.equal(w.drawn, 0, "no burst after waking");
    w.run(60_000);
    assert.ok(w.drawn > 0, "life goes on");
    face.destroy();
  });
}

test("less motion from the start: no life", (t) => {
  const w = world(t, { reduced: true });
  const face = new Face({ renderer: w.renderer, life: true }).mount(w.host);
  w.run(10 * 60_000);
  assert.equal(face.life, null);
  assert.equal(w.drawn, 1);
});

test("the state moves on under a blink, and the face ends exactly on it", (t) => {
  const w = world(t);
  const face = new Face({ renderer: w.renderer, life: { random: rng(5) }, mapping: { mood: { metric: "m", domain: [0, 10] } } }).mount(w.host);
  while (!face.life.blink) w.run(16);
  face.update({ m: 10 });
  w.run(1500);
  assert.equal(face.motion, null);
  assert.deepEqual(face.params, face.target);
  assert.ok(face.params.mouth_curve > 0.9);
  face.destroy();
});

test("a blink redraws only the live layer, and leaves what the state says", (t) => {
  const w = world(t);
  const calls = [];
  const plain = w.renderer.render;
  w.renderer.render = (params, ...rest) => ({ ...plain(params, ...rest), live: (p) => (calls.push(p), `eye ${p.eye_open}`) });
  const face = new Face({ renderer: w.renderer, life: { glance: false, yawn: false, random: rng(5) } }).mount(w.host);
  w.run(60_000);
  assert.equal(w.drawn, 1, "the whole face is drawn once");
  assert.ok(calls.length > 12 * 6 && calls.length < 14 * 12, `${calls.length}`);
  while (face.life.moving()) w.run(16);
  assert.equal(w.group.innerHTML, `eye ${face.params.eye_open}`);
  face.update({});
  w.run(1500);
  assert.ok(w.drawn > 1, "a change of state draws all of it");
  face.destroy();
});

test("the live layer drawn alone is what the whole drawing has", () => {
  const uids = (s) => s.replace(/cf\d+/g, "cf");
  const state = normalize({ beard: 0.5, hair: 0.6, fatigue: 0.5, mouth_curve: 0.7 });
  const shut = { ...state, eye_open: 0 };
  for (const style of ["line", "color", "sketch"]) {
    const whole = renderer(style).render(state, appearance({ seed: 7 }));
    const other = renderer(style).render(shut, appearance({ seed: 7 }), state);
    const inside = (r) => uids(r.body).match(/<g data-live="">(.*)$/)[1];
    assert.ok(inside(whole).startsWith(uids(whole.live(state))), style);
    assert.ok(inside(other).startsWith(uids(whole.live(shut))), style);
    const back = (r) => uids(r.body).split('<g data-live="">')[0];
    assert.equal(back(whole), back(other), `${style}: hair and beard stay`);
  }
});

test("a yawn on demand works once at a time and only while life goes on", (t) => {
  const w = world(t);
  const face = new Face({ renderer: w.renderer, life: { random: rng(5) } }).mount(w.host);
  assert.equal(face.yawn(), true);
  const { yawn } = face.life;
  w.run(1000);
  face.yawn();
  assert.equal(face.life.yawn, yawn, "one yawn at a time");
  w.run(8000);
  assert.equal(face.life.yawn, null);
  w.hide(true);
  assert.equal(face.yawn(), false);
  assert.equal(new Face({}).yawn(), false);
  face.destroy();
});

test("a face mounted again is drawn again, also in the styles that repeat a drawing", (t) => {
  for (const [style, variant] of [["line", "clean"], ["pixel", "mono"], ["sprite", "rivet"]]) {
    const w = world(t);
    const made = [];
    const create = w.doc.createElementNS;
    w.doc.createElementNS = (...a) => (made.push(create(...a)), made.at(-1));
    const face = new Face({ style, variant, life: true }).mount(w.host);
    face.destroy();
    made.length = 0;
    face.mount(w.host);
    assert.ok(made.some((e) => e.innerHTML?.length > 500), `${style}: nothing drawn`);
    face.destroy();
  }
});
