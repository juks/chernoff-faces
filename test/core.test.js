import assert from "node:assert/strict";
import { test } from "node:test";

import {
  apply,
  between,
  checkMapping,
  EFFECTS,
  Face,
  GLASSES,
  MappingError,
  MAX_ACNE,
  neutral,
  normalize,
  PARAMS,
  REACTION_EFFECTS,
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

test("hair and beard grow on an adult man only; others skip them quietly", () => {
  const moved = (look, key) => {
    const drawn = (value) => JSON.stringify(shapes({ ...neutral(), [key]: value }, look));
    return drawn(0) !== drawn(1);
  };
  for (const key of ["hair", "beard"]) {
    assert.ok(moved({ gender: "male", age: "adult", seed: 5 }, key), `man: ${key}`);
    assert.ok(!moved({ gender: "female", age: "adult", seed: 2 }, key), `woman: ${key}`);
    assert.ok(!moved({ gender: "male", age: "child", seed: 4 }, key), `boy: ${key}`);
    assert.ok(!moved({ gender: "female", age: "child", seed: 3 }, key), `girl: ${key}`);
  }
});

test("spots have an upper limit", () => {
  assert.equal(normalize({ acne: 999 }).acne, MAX_ACNE);
  assert.equal(apply(checkMapping({ acne: { metric: "bugs", domain: [0, 10] } }), { bugs: 1e6 }).acne, MAX_ACNE);
  assert.equal(apply(checkMapping({ acne: { metric: "bugs", domain: [0, 10], max: 5 } }), { bugs: 1e6 }).acne, 5);
});

test("several metrics may speak for one feature: the furthest is heard", () => {
  const mapping = checkMapping({
    alarm: [{ metric: "urgent", domain: [0, 3] }, { metric: "errors", domain: [0, 5] }],
    acne: [{ metric: "bugs", domain: [0, 10], max: 4 }, { metric: "flaky", domain: [0, 10] }],
    face_width: [{ metric: "slow", domain: [0, 1], range: [0.5, 1] }, { metric: "thin", domain: [0, 1], range: [0.5, 0] }],
  });
  const alone = (metric, value, domain) => apply(checkMapping({ alarm: { metric, domain } }), { [metric]: value }).mouth_open;
  assert.equal(apply(mapping, { urgent: 1, errors: 5 }).mouth_open, alone("errors", 5, [0, 5]));
  assert.equal(apply(mapping, { urgent: 3, errors: 1 }).mouth_open, alone("urgent", 3, [0, 3]));
  assert.equal(apply(mapping, { urgent: 1, errors: null }).mouth_open, alone("urgent", 1, [0, 3]), "the other one is silent");
  assert.equal(apply(mapping, { bugs: 10, flaky: 5 }).acne, 6);
  assert.equal(apply(mapping, { slow: 0.2, thin: 0.6 }).face_width, 0.2, "furthest from neutral, not largest");
  assert.deepEqual(apply(mapping, {}), {});

  const face = new Face({ mapping });
  face.update({ urgent: 1 });
  assert.deepEqual(face.missing(), ["errors", "bugs", "flaky", "slow", "thin"]);
  assert.deepEqual(face.explain("mouth").map((e) => [e.key, e.code, e.value]), [["alarm", "urgent", 1], ["alarm", "errors", undefined]]);
  assert.throws(() => checkMapping({ alarm: [] }), /empty/);
  assert.throws(() => checkMapping({ glasses: [{ metric: "a", values: { ok: null } }] }), /one rule only/);
  assert.throws(() => checkMapping({ alarm: [{ metric: "a" }, { metric: "b", curve: "lin" }] }), /unknown curve/);
});

test("bad rules are refused", () => {
  assert.throws(() => checkMapping({ nose_length: { metric: "m" } }), MappingError);
  assert.throws(() => checkMapping({ fatigue: { metric: "" } }), MappingError);
  assert.throws(() => checkMapping({ fatigue: { metric: "m", domain: [3, 3] } }), MappingError);
  assert.throws(() => checkMapping({ fatigue: { metric: "m", curve: "cubic" } }), MappingError);
});

test("expressions move several features together and add up", () => {
  const mapping = checkMapping({
    mood: { metric: "quality", domain: [40, 90] },
    anger: { metric: "failed", domain: [0, 20] },
  });
  const calm = apply(mapping, { quality: 65, failed: 0 });
  for (const [name, value] of Object.entries(calm)) assert.ok(Math.abs(value - PARAMS[name].neutral) < 1e-9, name);
  const glad = apply(mapping, { quality: 90, failed: 0 });
  assert.ok(Math.abs(glad.mouth_curve - (PARAMS.mouth_curve.neutral + EFFECTS.mood.high.mouth_curve)) < 1e-9);
  const sad = apply(mapping, { quality: 40, failed: 0 });
  assert.ok(sad.mouth_curve < PARAMS.mouth_curve.neutral && sad.brow_slope > PARAMS.brow_slope.neutral);
  const both = apply(mapping, { quality: 90, failed: 20 });
  assert.ok(Math.abs(both.mouth_curve - (glad.mouth_curve + EFFECTS.anger.high.mouth_curve)) < 1e-9);
  assert.ok(both.brow_knit > 0.8 && both.brow_slope < PARAMS.brow_slope.neutral);
  // A rule for the parameter itself wins over the expressions.
  const own = apply(checkMapping({ ...mapping, mouth_curve: { metric: "smile" } }), { quality: 90, failed: 20, smile: 0.1 });
  assert.equal(own.mouth_curve, 0.1);
});

/** The open mouth of a face: its widest row, 0 at the top of the mouth … 1 at the bottom. */
function widestRow(params, look = { gender: "male", age: "adult", seed: 5 }) {
  const { points } = shapes({ ...neutral(), ...params }, look).find((s) => s.role === "mouth_inside");
  const ys = points.map(([, y]) => y);
  const left = points.reduce((a, b) => (b[0] < a[0] ? b : a));
  return (left[1] - Math.min(...ys)) / (Math.max(...ys) - Math.min(...ys));
}

test("alarm never reads as a smile", () => {
  const mapping = checkMapping({
    mood: { metric: "quality", domain: [40, 90] },
    alarm: { metric: "error_rate", domain: [0, 5] },
  });
  for (const quality of [40, 65, 90]) {
    let last = Infinity;
    for (let error_rate = 0; error_rate <= 5; error_rate += 0.25) {
      const p = apply(mapping, { quality, error_rate });
      assert.ok(p.mouth_curve <= last + 1e-9, `quality ${quality}: the corners rise at ${error_rate}`);
      last = p.mouth_curve;
      // Once the mouth is plainly open it is round, not a bowl under a smile.
      if (p.mouth_open > 0.15) assert.ok(widestRow(p) > 0.3, `quality ${quality}: a laugh at ${error_rate}`);
    }
  }
  assert.ok(widestRow({ mouth_curve: 0.95, mouth_open: 0.6 }) < 0.1, "a laugh is still a laugh");
  // The hurt reaction opens the mouth too, even on a glad face.
  const hurt = apply(mapping, { quality: 90, error_rate: 0 });
  const e = REACTION_EFFECTS.hurt;
  assert.ok(widestRow({ mouth_curve: hurt.mouth_curve + e.mouth_curve, mouth_open: e.mouth_open }) > 0.3);
});

test("a domain written from high to low flips the scale", () => {
  assert.equal(scale({ domain: [90, 40] }, 40), 1);
  assert.equal(scale({ domain: [90, 40] }, 90), 0);
  assert.equal(scale({ domain: [0, 10], range: [1, 0.5] }, 10), 0.5);
});

test("a mistyped name gets a hint", () => {
  assert.throws(() => checkMapping({ mouth: { metric: "m" } }), /did you mean "mouth_curve"/);
  assert.throws(() => checkMapping({ angre: { metric: "m" } }), /did you mean "anger"/);
  assert.throws(() => checkMapping({ fatigue: { metric: "m", curve: "sqr" } }), /did you mean "sqrt"/);
  assert.throws(() => renderer("lines"), /unknown style "lines"/);
});

test("a face takes its style by name and remembers metrics between states", () => {
  const face = new Face({
    style: "pixel",
    variant: "arcade",
    mapping: { mood: { metric: "quality", domain: [40, 90] }, anger: { metric: "failed", domain: [0, 20] } },
  });
  assert.equal(face.renderer.style, "pixel");
  assert.equal(face.renderer.variant, "arcade");
  assert.equal(new Face({}).renderer.style, "line");
  face.update({ quality: 90 });
  face.update({ failed: 20 });
  const expected = PARAMS.mouth_curve.neutral + EFFECTS.mood.high.mouth_curve + EFFECTS.anger.high.mouth_curve;
  assert.ok(Math.abs(face.target.mouth_curve - expected) < 1e-9);
  assert.deepEqual(face.explain("mouth").map((e) => e.code).sort(), ["failed", "quality"]);
});

test("a metric that stops coming holds the face and is named", () => {
  const mapping = { anger: { metric: "runs", domain: [0, 10] }, alarm: { metric: "errors", domain: [0, 5] }, glasses: { metric: "alerts", values: { ok: null, warn: "light" } } };
  const face = new Face({ mapping });
  assert.deepEqual(face.missing(), ["runs", "errors", "alerts"], "nothing has come yet");
  face.update({ runs: 0, errors: 5, alerts: "warn" });
  assert.deepEqual(face.missing(), []);
  const frightened = face.target;

  for (const nothing of [null, undefined, NaN, { value: null }]) {
    face.update({ runs: 0, errors: nothing, alerts: null });
    assert.deepEqual(face.target, frightened, "no half-calm face");
    assert.deepEqual(face.missing(), ["errors", "alerts"]);
  }
  assert.equal(face.explain("mouth").find((e) => e.code === "errors").value, undefined);

  face.update({ errors: 0, alerts: "ok" });
  assert.deepEqual(face.missing(), []);
  assert.ok(face.target.mouth_open < frightened.mouth_open);
  assert.equal(face.target.glasses, null);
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

// ---- Marks of a beating ---------------------------------------------------

const MAN = { gender: "male", age: "adult", seed: 5 };
const beaten = (bruises, look = MAN, extra = {}) => shapes(normalize({ bruises, ...extra }), look).filter((s) => s.feature === "bruises");
const count = (list, role) => list.filter((s) => s.role === role).length;

test("bruises follow incidents of a week, or days without one", () => {
  const week = checkMapping({ bruises: { metric: "incidents_week", domain: [0, 5] } });
  assert.deepEqual([0, 2, 5, 9].map((n) => apply(week, { incidents_week: n }).bruises), [0, 0.4, 1, 1]);
  const days = checkMapping({ bruises: { metric: "days_without_incident", domain: [14, 0] } });
  assert.deepEqual([30, 14, 7, 0].map((n) => apply(days, { days_without_incident: n }).bruises), [0, 0, 0.5, 1]);
});

test("bruises add up: one black eye, a plaster, the second eye, the second plaster", () => {
  assert.deepEqual(beaten(0), []);
  const steps = [0.1, 0.4, 0.65, 1].map((b) => beaten(b)).map((l) => [count(l, "bruise_core"), count(l, "plaster") / 2]);
  assert.deepEqual(steps, [[1, 0], [1, 1], [2, 1], [2, 2]]);
  // The first eye only gets darker.
  const dark = [0.05, 0.1, 0.2, 0.4, 0.6].map((b) => beaten(b).find((s) => s.role === "bruise_core").alpha);
  assert.deepEqual(dark, [...dark].sort((a, b) => a - b));
  assert.equal(new Set(dark).size, dark.length);
});

test("a plaster is on the cheek that was not hit, clear of the black eye", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const l = beaten(0.4, { ...MAN, seed });
    const eye = l.find((s) => s.role === "bruise_core").points;
    const strip = l.find((s) => s.role === "plaster").points;
    assert.ok(eye[0][0] < 60 !== strip[0][0] < 60, `seed ${seed}`);
    const all = beaten(1, { ...MAN, seed });
    const low = Math.max(...all.filter((s) => s.role === "bruise_core").flatMap((s) => s.points.map(([, y]) => y)));
    assert.ok(Math.min(...strip.map(([, y]) => y)) > low - 2, `seed ${seed}`);
  }
});

test("a child gets plasters, never a black eye or a swollen one", () => {
  for (const gender of ["male", "female"]) {
    for (let seed = 1; seed <= 6; seed++) {
      const look = { gender, age: "child", seed };
      for (const b of [0.1, 0.3, 0.5, 0.8, 1]) {
        const l = beaten(b, look);
        assert.ok(l.every((s) => s.role.startsWith("plaster")), `${gender} ${seed} at ${b}`);
      }
      assert.equal(count(beaten(1, look), "plaster"), 4);
      const eyes = (b) => shapes(normalize({ bruises: b }), look).filter((s) => s.feature === "eyes");
      assert.deepEqual(eyes(1), eyes(0));
    }
  }
  // Pip, the young courier, too: no marks around the eyes, at any mood.
  const pip = renderer("sprite", "pip");
  for (const mouth_curve of [0, 0.5, 1]) {
    for (const bruises of [0, 0.1, 0.5, 1]) {
      const { body } = pip.render(normalize({ bruises, mouth_curve, fatigue: 1 - mouth_curve, brow_knit: 1 - mouth_curve }), {});
      assert.ok(!/#6f4a8c|#8a6aa0|#a8848f/.test(body), `pip at ${bruises}, mood ${mouth_curve}`);
    }
  }
});

test("a black eye shows below dark glasses", () => {
  const l = shapes(normalize({ bruises: 0.4, glasses: "dark" }), MAN);
  const bottom = (role) => Math.max(...l.filter((s) => s.role === role).flatMap((s) => s.points.map(([, y]) => y)));
  assert.ok(bottom("bruise_core") > bottom("glass_dark") + 2);
});

test("every style shows every step of bruises", () => {
  for (const style of STYLES) {
    for (const variant of renderer(style).variants) {
      const r = renderer(style, variant);
      // Clip ids differ from render to render.
      const draw = (bruises) => renderToString(r, normalize({ bruises }), MAN).replace(/cf\d+/g, "");
      assert.equal(new Set([0, 0.25, 0.4, 0.65, 1].map(draw)).size, variant === "pip" ? 3 : 5, `${style} ${variant}`);
    }
  }
});

// ---- Unequal eyes ----------------------------------------------------------

const CHILD = { gender: "female", age: "child", seed: 3 };
const ofSide = (list, role, side) => list.filter((s) => s.role === role).map((s) => {
  const xs = s.points.map(([x]) => x);
  const ys = s.points.map(([, y]) => y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), left: Math.min(...xs), right: Math.max(...xs) };
}).find((b) => (b.x < 60 ? -1 : 1) === side);

test("eyes are level and equal until something is badly wrong", () => {
  for (const look of [MAN, CHILD]) {
    const l = shapes(normalize({}), look);
    const [a, b] = [-1, 1].map((side) => ofSide(l, "eye_white", side));
    assert.ok(Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.w - b.w) < 1e-9);
  }
  const never = checkMapping({ eye_shift: { metric: "corrupted_records", domain: [0, 1] }, eye_uneven: { metric: "failed_backups", domain: [0, 1] } });
  const at = (n) => apply(never, { corrupted_records: n, failed_backups: n });
  assert.deepEqual([0, 1, 7].map((n) => [at(n).eye_shift, at(n).eye_uneven]), [[0, 0], [1, 1], [1, 1]]);
});

test("eye_shift lifts one eye a little above the other, its brow too", () => {
  for (const look of [MAN, CHILD]) {
    for (const role of ["eye_white", "pupil", "brow"]) {
      const gaps = [0, 0.5, 1].map((eye_shift) => {
        const l = shapes(normalize({ eye_shift }), look);
        return Math.abs(ofSide(l, role, -1).y - ofSide(l, role, 1).y);
      });
      // Seen, but as on a living face: units of a box 140 high.
      assert.ok(gaps[0] < 1e-9 && gaps[1] > 1 && gaps[2] > 2.5 && gaps[2] < 3.5, `${role}: ${gaps}`);
    }
  }
});

test("eye_uneven makes one eye a little larger, and it stays on its half of the face", () => {
  for (const look of [MAN, CHILD]) {
    for (const eye_size of [0, 0.5, 1]) {
      for (const face_width of [0, 1]) {
        const l = shapes(normalize({ eye_uneven: 1, eye_size, face_width }), look);
        const [a, b] = [-1, 1].map((side) => ofSide(l, "eye_white", side));
        const ratio = Math.max(a.w, b.w) / Math.min(a.w, b.w);
        assert.ok(ratio > 1.2 && ratio < 1.35, `${ratio}`);
        assert.ok(a.right < 60 && b.left > 60);
      }
    }
  }
});

test("the seed decides which eye stands out", () => {
  const sides = Array.from({ length: 12 }, (_, seed) => {
    const l = shapes(normalize({ eye_shift: 1 }), { ...MAN, seed });
    return Math.sign(ofSide(l, "eye_white", -1).y - ofSide(l, "eye_white", 1).y);
  });
  assert.deepEqual(new Set(sides), new Set([-1, 1]));
});

test("a black eye goes with its eye", () => {
  for (const params of [{ eye_shift: 1 }, { eye_uneven: 1 }]) {
    const l = shapes(normalize({ bruises: 1, ...params }), MAN);
    for (const side of [-1, 1]) {
      const [eye, mark] = ["eye_white", "bruise_core"].map((role) => ofSide(l, role, side));
      assert.ok(mark.left < eye.left && mark.right > eye.right && mark.y > eye.y, JSON.stringify(params));
    }
  }
});

const EYES = [{ eye_shift: 1 }, { eye_uneven: 1 }, { eye_shift: 1, eye_uneven: 1 }, { eye_size: 0 }, { eye_size: 1 }, { eye_open: 0 }, { eye_open: 1, eye_size: 1, eye_shift: 1, eye_uneven: 1 }, { pupil_x: 0, fatigue: 1 }];

test("glasses do not depend on the eyes behind them", () => {
  for (const look of [MAN, CHILD]) {
    for (const glasses of GLASSES) {
      const draw = (p) => shapes(normalize({ glasses, ...p }), look).filter((s) => s.feature === "glasses");
      const straight = draw({});
      for (const p of EYES) assert.deepEqual(draw(p), straight, `${glasses} ${JSON.stringify(p)}`);
      // Both sides mirror each other.
      const xs = straight.flatMap((s) => s.points.map(([x]) => x));
      assert.ok(Math.abs(Math.min(...xs) + Math.max(...xs) - 120) < 1e-9);
    }
  }
  // The sheets of Sprite: the cells of a lens stay where they are.
  for (const [variant, colors] of [["rivet", ["#20242b", "#cfe8f2"]], ["pip", ["#20242b", "#d7eef6"]]]) {
    const r = renderer("sprite", variant);
    for (const glasses of GLASSES) {
      const lens = (p) => r.render(normalize({ glasses, ...p }), {}).body.match(/<[^>]+>/g).filter((tag) => colors.some((c) => tag.includes(c)));
      assert.ok(lens({}).length > 0);
      for (const p of EYES.slice(0, 3)) assert.deepEqual(lens(p), lens({}), `${variant} ${glasses}`);
    }
  }
});

test("an eye does not stick out above a dark lens", () => {
  const wide = { eye_open: 1, eye_size: 1, eye_shift: 1, eye_uneven: 1 };
  for (const look of [MAN, { ...MAN, gender: "female" }, CHILD]) {
    for (const glasses of ["dark", "visor"]) {
      const l = shapes(normalize({ glasses, ...wide }), look);
      const top = (list) => Math.min(...list.flatMap((s) => s.points.map(([, y]) => y)));
      assert.ok(top(l.filter((s) => s.role === "eye_white")) > top(l.filter((s) => s.role === "glass_dark")), glasses);
    }
  }
});

test("every style shows unequal eyes", () => {
  for (const style of STYLES) {
    for (const variant of renderer(style).variants) {
      const r = renderer(style, variant);
      assert.ok(r.capabilities.has("eye_shift") && r.capabilities.has("eye_uneven"));
      const draw = (p) => renderToString(r, normalize(p), MAN).replace(/cf\d+/g, "");
      const seen = new Set([{}, ...EYES.slice(0, 3)].map(draw));
      assert.equal(seen.size, 4, `${style} ${variant}`);
      for (const glasses of GLASSES) assert.ok(EYES.every((p) => !/NaN|undefined/.test(draw({ glasses, ...p }))));
    }
  }
});

// ---- Glasses on a coarse grid ------------------------------------------------

/** The cells of a Pixel face: at(row, col) is a colour or null. */
const cellsOf = (variant, params, look) => {
  const cols = { mono: 24, handheld: 30, arcade: 36 }[variant];
  const cell = 120 / cols;
  const grid = [];
  for (const [, x, y, w, fill] of renderer("pixel", variant).render(normalize(params), look).body.matchAll(/data-feature="face" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="[\d.]+" fill="([^"]+)"/g)) {
    for (let i = 0; i < Math.round(w / cell); i++) (grid[Math.round(y / cell)] ??= [])[Math.round(x / cell) + i] = fill;
  }
  return { cols, grid };
};
const PEOPLE = [MAN, { ...MAN, gender: "female" }, { ...MAN, age: "child" }, CHILD];

test("Pixel: two lenses stay two, only a visor is one band", () => {
  const dark = { mono: "#1b1b1b", handheld: "#1f2b1a", arcade: "#2d1b2e" };
  for (const variant of Object.keys(dark)) {
    for (const look of PEOPLE) {
      for (const face_width of [0, 0.5, 1]) {
        // Rows of ink all the way between the middles of the lenses.
        const bands = (glasses) => {
          const { cols, grid } = cellsOf(variant, { glasses, face_width }, look);
          const half = Math.round(cols / 12);
          return grid.slice(0, Math.floor(grid.length * 0.62)).map((row) => Array.from({ length: 2 * half }, (_, i) => row[cols / 2 - half + i]).every((c) => c === dark[variant]));
        };
        // Below its bridge a pair has a gap where a visor has none.
        const count = (glasses) => bands(glasses).filter(Boolean).length;
        assert.ok(count("dark") < count("visor"), `${variant} ${JSON.stringify(look)} at ${face_width}`);
      }
    }
  }
});

test("Pixel mono: all kinds of glasses differ, clear of the hair above", () => {
  for (const look of PEOPLE) {
    for (const face_width of [0, 0.5, 1]) {
      const grids = [null, ...GLASSES].map((glasses) => cellsOf("mono", { glasses, face_width }, look).grid);
      assert.equal(new Set(grids.map((g) => JSON.stringify(g))).size, 6);
      const top = look.age === "child" ? 14 : 12;
      const [light, black] = [grids[1 + GLASSES.indexOf("light")], grids[1 + GLASSES.indexOf("dark")]];
      const row = (g, r) => g[r].slice(7, 17).map((c) => (c === "#1b1b1b" ? "#" : ".")).join("");
      assert.deepEqual([-1, 0, 1, 2].map((r) => row(light, top + r)), ["..........", "####..####", "#..####..#", "####..####"]);
      assert.deepEqual([-1, 0, 1, 2].map((r) => row(black, top + r)), ["..........", "####..####", "##########", "####..####"]);
      // A half is flat above and round below, at the eyes: lower it is a moustache.
      const half = grids[1 + GLASSES.indexOf("half")];
      assert.deepEqual([-1, 0, 1, 2].map((r) => row(half, top + r)), ["..........", "##########", "#..#..#..#", ".##....##."]);
    }
  }
});
