// The face component: metrics in, a drawn face out. It owns the state (the
// parameters now and the target), the transitions between them, the layer
// «metric → parameter» and the optional tooltips; the drawing itself is the
// renderer's.

import { FEATURE_PARAMS } from "./geometry.js";
import { feeling, Life, lifeSettings } from "./life.js";
import { allRules, apply, checkMapping, drivers, metricIndex, smooth } from "./mapping.js";
import { appearance, normalize } from "./params.js";
import { Damper, reactionOffsets, reactionSettings } from "./reactions.js";
import { renderer as byName } from "./renderers.js";
import { escapeXml } from "./svg.js";
import { easings, transition } from "./transition.js";

// A renderer that can only draw the whole face draws its life at this pace at most.
const WHOLE_FRAME_MS = 45;
const SVG_NS = "http://www.w3.org/2000/svg";

/** Whether a metric says anything: a number, a word for the glasses, or a level. */
function hasValue({ value, level }) {
  if (typeof value === "number") return Number.isFinite(value);
  return (value ?? level ?? null) !== null;
}

/** Draws one parameter set to an SVG string (no DOM needed: tests and servers). */
export function renderToString(renderer, params, look = {}, { title } = {}) {
  const r = renderer.render(normalize(params), appearance(look));
  const crisp = r.crisp ? ' shape-rendering="crispEdges"' : "";
  const label = title ? `<title>${escapeXml(title)}</title>` : "";
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${r.view.width} ${r.view.height}"${crisp} role="img">${label}<defs>${r.defs}</defs>${r.body}</svg>`;
}

export class Face {
  /**
   * @param {object} o
   * @param {string} [o.style]   "line" (default), "color", "sketch", "pixel" or "sprite"
   * @param {string} [o.variant] one of the style's variants; the first by default
   * @param {object} [o.renderer] a renderer object instead of style and variant (your own one)
   * @param {object} [o.mapping] what each metric moves: expressions or parameters (mapping.js)
   * @param {object} [o.look]    { gender, age, seed }
   * @param {object} [o.params]  starting parameters
   * @param {boolean} [o.tooltips] hints over the features, off by default
   * @param {number} [o.transitionMs] how long a change of state takes
   * @param {string} [o.label]   accessible name of the face
   * @param {object|false} [o.reactions] reactions to events and their damper (reactions.js); false turns them off
   * @param {object|boolean} [o.life] blinks, glances and yawns (life.js); off by default, true for the defaults
   * @param {() => number} [o.clock] milliseconds now, Date.now by default (tests)
   */
  constructor({ style = "line", variant, renderer, mapping = {}, look = {}, params = {}, tooltips = false, transitionMs = 900, label = "Chernoff face", reactions = {}, life = false, clock = Date.now }) {
    if (renderer && !renderer.render) throw new Error("a renderer needs a render() method");
    this.renderer = renderer ?? byName(style, variant);
    this.mapping = checkMapping(mapping);
    this.look = appearance(look);
    this.params = normalize(params);
    this.target = this.params;
    this.metrics = new Map(); // the last known values
    this.absent = new Set(); // metrics whose last value did not come
    this.tooltips = Boolean(tooltips);
    this.transitionMs = transitionMs;
    this.label = label;
    this.reactions = reactionSettings(reactions);
    this.damper = this.reactions && new Damper(this.reactions);
    this.reaction = null; // offsets on top of the target while a reaction plays
    this.lifeSettings = lifeSettings(life);
    this.html = null;
    this.live = null; // the group a renderer can redraw alone
    this.life = null; // only while the face is awake: mounted, on screen, in a visible tab
    this.seen = true;
    this.timers = new Set();
    this.clock = clock;
    this.motion = null;
    this.frame = 0;
    this.el = null;
  }

  /** Puts the face into an element; returns the face. */
  mount(el) {
    this.el = el;
    const svg = el.ownerDocument.createElementNS(SVG_NS, "svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", this.label);
    svg.style.display = "block";
    svg.style.width = "100%";
    svg.style.height = "100%";
    svg.style.overflow = "visible";
    this.svg = svg;
    this.art = el.ownerDocument.createElementNS(SVG_NS, "g");
    svg.append(this.art);
    el.append(svg);
    if (this.tooltips) this.#tips();
    this.#draw();
    if (this.lifeSettings) this.#watch();
    return this;
  }

  /**
   * New metrics: the face moves to the state they mean. A state may carry
   * only some metrics; the others keep their last values. So does a metric
   * that comes without a value: the face holds what it knew, and missing()
   * names the metric.
   */
  update(metrics) {
    for (const [code, m] of metricIndex(metrics)) {
      if (hasValue(m)) {
        this.metrics.set(code, m);
        this.absent.delete(code);
      } else this.absent.add(code);
    }
    const next = normalize({ ...this.target, ...smooth(this.mapping, this.target, apply(this.mapping, this.metrics)) });
    this.set(next);
  }

  /**
   * The metrics of the mapping the face knows nothing of now: they never
   * came, or came without a value last time. While the list is not empty the
   * face is not the whole truth, and the page should say so.
   */
  missing() {
    const codes = new Set(allRules(this.mapping).map(([, rule]) => rule.metric));
    return [...codes].filter((code) => this.absent.has(code) || !this.metrics.has(code));
  }

  /** Moves to a parameter set (partial is fine); `immediate` skips the transition. */
  set(params, { immediate = false } = {}) {
    this.target = normalize({ ...this.target, ...params });
    this.#go(this.transitionMs, immediate);
  }

  /**
   * One event ({ kind, valence -1…1, at, label }): a short glad or hurt
   * expression on top of the state, through the anti-flap damper. Returns
   * what became of the event: shown, pooled, repeat, stale, weak, invalid
   * or off.
   */
  react(event) {
    if (!this.damper) return "off";
    const now = this.clock();
    const r = this.damper.offer(event, now);
    if (r.show) this.#play(r.show);
    if (r.verdict === "pooled" && !this.pending) {
      this.pending = true;
      this.#later(r.due - now, () => {
        this.pending = false;
        const show = this.damper.flush(this.clock());
        if (show) this.#play(show);
      });
    }
    return r.verdict;
  }

  /** Yawns now; false when the face has no life at the moment (life.js). */
  yawn() {
    if (!this.life) return false;
    this.life.yawnNow(performance.now());
    if (!this.frame) this.frame = requestAnimationFrame((t) => this.#step(t));
    return true;
  }

  #play(show) {
    this.reaction = reactionOffsets(this.reactions.effects, show.valence);
    const ease = Math.min(this.transitionMs, 400);
    this.life?.hush(performance.now());
    this.#go(ease);
    this.reactions.onShow?.(show);
    clearTimeout(this.release);
    this.timers.delete(this.release);
    this.release = this.#later(this.reactions.hold, () => {
      this.reaction = null;
      this.#go(ease);
    });
  }

  #later(ms, fn) {
    const id = setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, Math.max(0, ms));
    this.timers.add(id);
    return id;
  }

  /** What the face shows: the target, plus a reaction while one plays. */
  #shown() {
    if (!this.reaction) return this.target;
    const out = { ...this.target };
    for (const [param, d] of Object.entries(this.reaction)) out[param] = (out[param] ?? 0) + d;
    return normalize(out);
  }

  #go(ms, immediate = false) {
    const to = this.#shown();
    if (immediate || !this.el || ms <= 0 || this.#still()) {
      this.motion = null;
      this.params = to;
      this.#draw();
      return;
    }
    const now = performance.now();
    this.motion = transition(this.motion ? this.motion.at(now) : this.params, to, now, ms, easings.inOut);
    if (!this.frame) this.frame = requestAnimationFrame((t) => this.#step(t));
  }

  /** Changes the look (gender, age, seed) and redraws. */
  setLook(look) {
    this.look = appearance({ ...this.look, ...look });
    this.#draw();
  }

  destroy() {
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.unwatch?.();
    this.unwatch = null;
    this.life = null;
    this.live = null;
    this.html = null; // the next mount() draws anew
    this.svg?.remove();
    this.tip?.remove();
    this.el = null;
  }

  /**
   * Which metrics drive a feature, with their values: what a tooltip says.
   * One entry per rule: `key` is what the rule moves (an expression or a
   * parameter), `code` its metric. A metric that is missing now has no value
   * here, whatever the face still holds.
   */
  explain(feature) {
    const keys = new Set((FEATURE_PARAMS[feature] ?? []).flatMap((param) => drivers(this.mapping, param)));
    return [...keys].flatMap((key) => [this.mapping[key]].flat().map((rule) => [key, rule.metric])).map(([key, code]) => {
      const m = this.absent.has(code) ? { label: this.metrics.get(code)?.label } : this.metrics.get(code);
      return { key, code, label: m?.label ?? code, value: m?.value, unit: m?.unit, level: m?.level };
    });
  }

  // Life goes on only where somebody sees it: not in a hidden tab, not for a
  // face scrolled away, not under less motion.
  #watch() {
    const doc = this.el.ownerDocument;
    const wake = () => this.#wake();
    const off = [];
    doc.addEventListener("visibilitychange", wake);
    off.push(() => doc.removeEventListener("visibilitychange", wake));
    if (typeof matchMedia === "function") {
      const query = matchMedia("(prefers-reduced-motion: reduce)");
      query.addEventListener?.("change", wake);
      off.push(() => query.removeEventListener?.("change", wake));
    }
    if (typeof IntersectionObserver === "function") {
      this.seen = false; // the observer tells at once
      const observer = new IntersectionObserver((entries) => {
        this.seen = entries.at(-1).isIntersecting;
        this.#wake();
      });
      observer.observe(this.el);
      off.push(() => observer.disconnect());
    }
    this.unwatch = () => off.forEach((f) => f());
    this.#wake();
  }

  #wake() {
    const awake = Boolean(this.el) && this.seen && !this.el.ownerDocument.hidden && !this.#still();
    if (awake === Boolean(this.life)) return;
    if (awake) {
      this.life = new Life(this.lifeSettings, performance.now());
      if (this.live) this.live.group.style.willChange = "transform";
      this.#plan();
      return;
    }
    clearTimeout(this.beat);
    this.timers.delete(this.beat);
    this.life = null;
    if (!this.motion) this.#draw(); // the plain state, not a half-shut eye
  }

  // Nothing is drawn until the next blink, glance or yawn: a timer, not a loop.
  #plan() {
    clearTimeout(this.beat);
    this.timers.delete(this.beat);
    if (!this.life) return;
    this.beat = this.#later(this.life.due() - performance.now(), () => {
      if (!this.frame) this.frame = requestAnimationFrame((t) => this.#step(t));
    });
  }

  #still() {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  #step(now) {
    this.frame = 0;
    const moved = Boolean(this.motion);
    if (moved) {
      this.params = this.motion.at(now);
      if (this.motion.done(now)) {
        this.params = this.motion.to;
        this.motion = null;
      }
    }
    const lived = this.life && !moved;
    this.life?.advance(now, feeling(this.target), Boolean(this.reaction));
    const more = Boolean(this.motion || this.life?.moving());
    // Life alone needs little: the middle layer of a renderer that has one,
    // else a whole drawing. Its last frame always comes: the plain state.
    const early = lived && more && now - this.drawnAt < (this.live ? this.life.frameMs(now) : WHOLE_FRAME_MS);
    if (lived && this.live && !early) {
      this.drawnAt = now;
      this.live.group.innerHTML = this.live.draw(this.life.apply(this.params, now));
      this.html = null; // what stands is no longer the last whole drawing
    } else if (!early) this.#draw(now);
    if (more) this.frame = requestAnimationFrame((t) => this.#step(t));
    else this.#plan();
  }

  #draw(now = performance.now()) {
    if (!this.svg) return;
    this.drawnAt = now;
    const shown = this.life ? this.life.apply(this.params, now) : this.params;
    const r = this.renderer.render(shown, this.look, this.params);
    this.svg.setAttribute("viewBox", `0 0 ${r.view.width} ${r.view.height}`);
    if (r.crisp) this.svg.setAttribute("shape-rendering", "crispEdges");
    const html = `<defs>${r.defs}</defs>${r.body}`;
    if (html === this.html) return; // a sprite between two frames of its sheet
    this.html = html;
    this.art.innerHTML = html;
    const group = r.live && this.art.querySelector("[data-live]");
    this.live = group ? { group, draw: r.live } : null;
    // A layer of its own: a blink does not repaint hundreds of hairs.
    if (group && this.life) group.style.willChange = "transform";
    this.regions = r.regions;
    if (this.hits) this.#placeHits();
  }

  // Tooltips: an invisible, focusable box over each feature that has a
  // metric behind it; the boxes stay between redraws, so focus survives.
  #tips() {
    const doc = this.el.ownerDocument;
    this.hits = doc.createElementNS(SVG_NS, "g");
    this.svg.append(this.hits);
    const tip = doc.createElement("div");
    tip.setAttribute("role", "tooltip");
    tip.className = "chernoff-tip";
    tip.hidden = true;
    Object.assign(tip.style, { position: "absolute", zIndex: "10", pointerEvents: "none", font: "12px/1.4 system-ui, sans-serif", background: "#1f2328", color: "#fff", padding: "6px 8px", borderRadius: "4px", maxWidth: "260px" });
    this.el.style.position ||= "relative";
    this.el.append(tip);
    this.tip = tip;
  }

  #placeHits() {
    const doc = this.el.ownerDocument;
    const wanted = Object.entries(this.regions ?? {}).filter(([f]) => this.explain(f).length > 0);
    const have = new Map([...this.hits.children].map((n) => [n.dataset.feature, n]));
    for (const [feature, [x, y, w, h]] of wanted) {
      let box = have.get(feature);
      if (!box) {
        box = doc.createElementNS(SVG_NS, "rect");
        box.dataset.feature = feature;
        box.setAttribute("tabindex", "0");
        box.setAttribute("fill", "transparent");
        box.setAttribute("aria-label", feature);
        const show = () => this.#show(feature, box);
        const hide = () => {
          this.tip.hidden = true;
        };
        box.addEventListener("pointerenter", show);
        box.addEventListener("focus", show);
        box.addEventListener("pointerleave", hide);
        box.addEventListener("blur", hide);
        this.hits.append(box);
      }
      have.delete(feature);
      box.setAttribute("x", x - 2);
      box.setAttribute("y", y - 2);
      box.setAttribute("width", w + 4);
      box.setAttribute("height", h + 4);
    }
    for (const old of have.values()) old.remove();
  }

  #show(feature, box) {
    const lines = this.explain(feature).map((e) => {
      const value = e.value === undefined ? "—" : `${e.value}${e.unit ? ` ${e.unit}` : ""}`;
      const level = e.level ? ` · ${e.level}` : "";
      return `<div><b>${escapeXml(e.label)}</b>: ${escapeXml(value)}${escapeXml(level)} → ${escapeXml(e.key)}</div>`;
    });
    this.tip.innerHTML = `<div>${escapeXml(feature)}</div>${lines.join("")}`;
    const host = this.el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    this.tip.style.left = `${b.left - host.left}px`;
    this.tip.style.top = `${b.bottom - host.top + 4}px`;
    this.tip.hidden = false;
  }
}
