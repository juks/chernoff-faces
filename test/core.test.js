import assert from "node:assert/strict";
import { test } from "node:test";

import {
  apply,
  between,
  checkMapping,
  GLASSES,
  MappingError,
  MAX_ACNE,
  neutral,
  normalize,
  PARAMS,
  renderer,
  renderToString,
  scale,
  shapes,
  STYLES,
  transition,
} from "../src/index.js";
import { rng } from "../src/random.js";

const LOOKS = [
  { gender: "male", age: "adult", seed: 1 },
  { gender: "female", age: "adult", seed: 2 },
  { gender: "male", age: "child", seed: 3 },
];

function randomParams(r) {
  const p = {};
  for (const name of Object.keys(PARAMS)) p[name] = r();
  p.glasses = r() < 0.5 ? null : GLASSES[Math.floor(r() * GLASSES.length)];
  p.acne = Math.floor(r() * (MAX_ACNE + 1));
  return p;
}

test("normalize keeps every parameter in 0…1 and drops unknown keys", () => {
  const p = normalize({ face_width: 7, brow_raise: -3, eye_open: NaN, nonsense: 1, glasses: "monocle", acne: 99 });
  for (const name of Object.keys(PARAMS)) assert.ok(p[name] >= 0 && p[name] <= 1, name);
  assert.equal(p.face_width, 1);
  assert.equal(p.brow_raise, 0);
  assert.equal(p.eye_open, 0);
  assert.equal(p.glasses, null);
  assert.equal(p.acne, MAX_ACNE);
  assert.ok(!("nonsense" in p));
});

test("mapping turns metrics into parameters within 0…1", () => {
  const mapping = checkMapping({
    mouth_curve: { metric: "quality", domain: [40, 90] },
    fatigue: { metric: "load", domain: [0, 10], curve: "sqrt" },
    brow_knit: { metric: "errors", domain: [0, 50], curve: "log" },
    eye_open: { metric: "load", domain: [0, 10], invert: true, range: [0.2, 1] },
    acne: { metric: "bugs", domain: [0, 20] },
    glasses: { metric: "alerts", values: { ok: null, warn: "light", crit: "dark" } },
  });
  const p = apply(mapping, [
    { code: "quality", value: 130 },
    { code: "load", value: 2.5 },
    { code: "errors", value: -4 },
    { code: "bugs", value: 10 },
    { code: "alerts", level: "warn" },
  ]);
  assert.equal(p.mouth_curve, 1);
  assert.equal(p.fatigue, 0.5);
  assert.equal(p.brow_knit, 0);
  assert.ok(Math.abs(p.eye_open - (0.2 + 0.8 * 0.75)) < 1e-9);
  assert.equal(p.acne, MAX_ACNE / 2);
  assert.equal(p.glasses, "light");
});

test("a metric without a value leaves its parameter alone", () => {
  const mapping = checkMapping({ mouth_curve: { metric: "quality", domain: [0, 100] } });
  assert.deepEqual(apply(mapping, [{ code: "quality", value: null }]), {});
  assert.deepEqual(apply(mapping, []), {});
});

test("glasses take at most five values", () => {
  const values = { a: "light", b: "dark", c: "round", d: "visor", e: "half" };
  assert.doesNotThrow(() => checkMapping({ glasses: { metric: "m", values } }));
  assert.throws(() => checkMapping({ glasses: { metric: "m", values: { ...values, f: null } } }), MappingError);
  assert.throws(() => checkMapping({ glasses: { metric: "m", values: { a: "monocle" } } }), MappingError);
});

test("bad rules are refused", () => {
  assert.throws(() => checkMapping({ nose_length: { metric: "m" } }), MappingError);
  assert.throws(() => checkMapping({ fatigue: { metric: "" } }), MappingError);
  assert.throws(() => checkMapping({ fatigue: { metric: "m", domain: [3, 3] } }), MappingError);
  assert.throws(() => checkMapping({ fatigue: { metric: "m", curve: "cubic" } }), MappingError);
});

test("scale respects domain, curve, inversion and range", () => {
  assert.equal(scale({ domain: [0, 10] }, 5), 0.5);
  assert.equal(scale({ domain: [0, 10], invert: true }, 2), 0.8);
  assert.equal(scale({ domain: [0, 4], curve: "square" }, 2), 0.25);
  assert.equal(scale({ domain: [0, 10], range: [0.5, 1] }, 10), 1);
});

test("a transition moves without jumps and ends on the target", () => {
  const r = rng(42);
  for (let round = 0; round < 20; round++) {
    const from = normalize(randomParams(r));
    const to = normalize(randomParams(r));
    const steps = 120;
    let prev = from;
    for (let i = 1; i <= steps; i++) {
      const p = between(from, to, i / steps);
      for (const name of Object.keys(PARAMS)) {
        // The cubic in-out easing is steepest in the middle, three times the linear slope.
        const limit = (3 * Math.abs(to[name] - from[name])) / steps + 1e-9;
        assert.ok(Math.abs(p[name] - prev[name]) <= limit, `${name} jumped at step ${i}`);
      }
      prev = p;
    }
    assert.deepEqual(between(from, to, 1), to);
  }
});

test("switches change at the middle of a transition", () => {
  const from = normalize({ glasses: null, acne: 0 });
  const to = normalize({ glasses: "dark", acne: 5 });
  assert.equal(between(from, to, 0.49).glasses, null);
  assert.equal(between(from, to, 0.5).glasses, "dark");
  const t = transition(from, to, 1000, 500);
  assert.equal(t.done(1499), false);
  assert.equal(t.done(1500), true);
  assert.equal(t.at(1250).acne, 5);
});

test("geometry stays inside the box for any parameters", () => {
  const r = rng(7);
  for (let i = 0; i < 200; i++) {
    const p = normalize(randomParams(r));
    for (const look of LOOKS) {
      for (const s of shapes(p, look)) {
        for (const [x, y] of s.points) {
          assert.ok(Number.isFinite(x) && Number.isFinite(y), `${s.feature} has a bad point`);
          assert.ok(x > -20 && x < 140 && y > -20 && y < 160, `${s.feature} leaves the box: ${x},${y}`);
        }
      }
    }
  }
});

test("every style and variant draws the full parameter set", () => {
  const r = rng(11);
  const sets = [neutral(), ...Array.from({ length: 12 }, () => normalize(randomParams(r)))];
  for (const style of STYLES) {
    const first = renderer(style);
    assert.equal(first.variants.length, 3, `${style} has three variants`);
    for (const variant of first.variants) {
      const rd = renderer(style, variant);
      assert.equal(rd.variant, variant);
      assert.ok(rd.capabilities instanceof Set);
      for (const p of sets) {
        for (const look of LOOKS) {
          const out = rd.render(p, look);
          assert.ok(out.view.width > 0 && out.view.height > 0);
          assert.equal(typeof out.body, "string");
          assert.ok(out.body.length > 100, `${style}/${variant} drew nothing`);
          assert.ok(!/NaN|undefined/.test(out.body), `${style}/${variant} drew NaN`);
          assert.equal(typeof out.regions, "object");
        }
      }
    }
  }
});

test("a stub renderer is enough for the core", () => {
  const seen = [];
  const stub = {
    style: "stub",
    variant: "one",
    variants: ["one"],
    capabilities: new Set(),
    render(params) {
      seen.push(params);
      return { view: { width: 10, height: 10 }, defs: "", body: "<g/>", regions: {} };
    },
  };
  const svg = renderToString(stub, { mouth_curve: 2 }, {}, { title: "a <face>" });
  assert.match(svg, /^<svg /);
  assert.match(svg, /<title>a &lt;face&gt;<\/title>/);
  assert.equal(seen[0].mouth_curve, 1);
  for (const name of Object.keys(PARAMS)) assert.ok(name in seen[0]);
});
