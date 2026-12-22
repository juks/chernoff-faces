import assert from "node:assert/strict";
import { test } from "node:test";

import { Damper, Face, REACTION_DEFAULTS, reactionSettings, subjectOf } from "../src/index.js";

const s = reactionSettings({});
const ev = (kind, valence, extra = {}) => ({ kind, valence, ...extra });

test("subject is the kind up to its last dot", () => {
  assert.equal(subjectOf("quality.up"), "quality");
  assert.equal(subjectOf("quality.down"), "quality");
  assert.equal(subjectOf("deploy"), "deploy");
});

test("the first event plays at once, the next within the gap is pooled", () => {
  const d = new Damper(s);
  assert.equal(d.offer(ev("task.done", 0.6), 0).verdict, "shown");
  const r = d.offer(ev("bug.opened", -0.9), 1000);
  assert.equal(r.verdict, "pooled");
  assert.equal(r.due, REACTION_DEFAULTS.gap);
  assert.equal(d.flush(5000), null, "not before the gap is over");
  const show = d.flush(REACTION_DEFAULTS.gap);
  assert.equal(show.kind, "bug.opened");
  assert.equal(show.valence, -0.9);
});

test("a value swinging up and down shows once", () => {
  const d = new Damper(s);
  assert.equal(d.offer(ev("quality.up", 0.7), 0).verdict, "shown");
  assert.equal(d.offer(ev("quality.down", -0.7), 30_000).verdict, "repeat");
  assert.equal(d.offer(ev("quality.up", 0.7), 60_000).verdict, "repeat");
  assert.equal(d.offer(ev("quality.down", -0.7), REACTION_DEFAULTS.repeat).verdict, "shown");
});

test("the same event again is ignored until the repeat time is over", () => {
  const d = new Damper(s);
  for (let t = 0; t < 100_000; t += 5000) d.offer(ev("task.done", 0.6), t);
  assert.equal(d.flush(200_000), null, "nothing was pooled: every repeat was dropped");
  assert.equal(d.offer(ev("task.done", 0.6), 200_000).verdict, "shown");
});

test("opposite events in one pool cancel out", () => {
  const d = new Damper(s);
  d.offer(ev("deploy.done", 0.5), 0);
  d.offer(ev("task.done", 0.6), 1000);
  d.offer(ev("bug.opened", -0.6), 2000);
  assert.equal(d.flush(REACTION_DEFAULTS.gap), null);
});

test("a burst plays once, with the sum capped at 1", () => {
  const d = new Damper(s);
  d.offer(ev("a.x", 0.5), 0);
  for (const k of ["b.x", "c.x", "d.x"]) d.offer(ev(k, 0.6), 1000);
  const show = d.flush(REACTION_DEFAULTS.gap);
  assert.equal(show.valence, 1);
  assert.equal(show.count, 3);
});

test("stale, weak and invalid events are dropped", () => {
  const d = new Damper(s);
  const now = Date.parse("2026-12-22T12:00:00Z");
  assert.equal(d.offer(ev("task.done", 0.6, { at: "2026-12-22T11:58:00Z" }), now).verdict, "stale");
  assert.equal(d.offer(ev("task.done", 0.1), now).verdict, "weak");
  assert.equal(d.offer({ kind: "task.done" }, now).verdict, "invalid");
  assert.equal(d.offer(ev("task.done", 0.6, { at: "2026-12-22T11:59:30Z" }), now).verdict, "shown");
});

test("settings are checked", () => {
  assert.throws(() => reactionSettings({ hodl: 1 }), /unknown reactions setting "hodl"/);
  assert.throws(() => reactionSettings({ gap: -1 }), /gap must be a number/);
  assert.throws(() => reactionSettings({ threshold: 2 }), /at most 1/);
  assert.throws(() => reactionSettings({ effects: { glad: { smile: 1 } } }), /unknown parameter "smile"/);
  assert.equal(reactionSettings(false), null);
});

test("a face shows a reaction for `hold` and then returns to its state", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const shown = [];
  const face = new Face({ clock: () => now, reactions: { hold: 2000, onShow: (r) => shown.push(r.kind) } });
  const calm = face.params.mouth_curve;
  assert.equal(face.react(ev("task.done", 0.6)), "shown");
  assert.ok(face.params.mouth_curve > calm, "smiles");
  assert.equal(face.target.mouth_curve, calm, "the state itself is untouched");
  now = 1000;
  assert.equal(face.react(ev("urgent.opened", -0.9)), "pooled");
  t.mock.timers.tick(2000);
  assert.equal(face.params.mouth_curve, calm, "back after hold");
  now = REACTION_DEFAULTS.gap;
  t.mock.timers.tick(REACTION_DEFAULTS.gap - 2000);
  assert.ok(face.params.mouth_curve < calm, "the pooled event plays after the gap");
  assert.deepEqual(shown, ["task.done", "urgent.opened"]);
  face.destroy();
});

test("reactions: false turns them off", () => {
  const face = new Face({ reactions: false });
  assert.equal(face.react(ev("task.done", 0.6)), "off");
});
