// The face component: metrics in, a drawn face out. It owns the state (the
// parameters now and the target), the transitions between them, the layer
// «metric → parameter» and the optional tooltips; the drawing itself is the
// renderer's.

import { FEATURE_PARAMS } from "./geometry.js";
import { apply, checkMapping, metricIndex, smooth, sources } from "./mapping.js";
import { appearance, normalize } from "./params.js";
import { escapeXml } from "./svg.js";
import { easings, transition } from "./transition.js";

const SVG_NS = "http://www.w3.org/2000/svg";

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
   * @param {object} o.renderer  a renderer (vectorRenderer, pixelRenderer, spriteRenderer)
   * @param {object} [o.mapping] metric → parameter rules (mapping.js)
   * @param {object} [o.look]    { gender, age, seed }
   * @param {object} [o.params]  starting parameters
   * @param {boolean} [o.tooltips] hints over the features, off by default
   * @param {number} [o.transitionMs] how long a change of state takes
   * @param {string} [o.label]   accessible name of the face
   */
  constructor({ renderer, mapping = {}, look = {}, params = {}, tooltips = false, transitionMs = 900, label = "Chernoff face" }) {
    if (!renderer?.render) throw new Error("a renderer is required");
    this.renderer = renderer;
    this.mapping = checkMapping(mapping);
    this.look = appearance(look);
    this.params = normalize(params);
    this.target = this.params;
    this.metrics = new Map();
    this.tooltips = Boolean(tooltips);
    this.transitionMs = transitionMs;
    this.label = label;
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
    return this;
  }

  /** New metrics: the face moves to the state they mean. */
  update(metrics) {
    for (const [code, m] of metricIndex(metrics)) this.metrics.set(code, m);
    const next = normalize({ ...this.target, ...smooth(this.mapping, this.target, apply(this.mapping, metrics)) });
    this.set(next);
  }

  /** Moves to a parameter set (partial is fine); `immediate` skips the transition. */
  set(params, { immediate = false } = {}) {
    const to = normalize({ ...this.target, ...params });
    this.target = to;
    if (immediate || !this.el || this.transitionMs <= 0 || this.#still()) {
      this.motion = null;
      this.params = to;
      this.#draw();
      return;
    }
    const now = performance.now();
    this.motion = transition(this.motion ? this.motion.at(now) : this.params, to, now, this.transitionMs, easings.inOut);
    if (!this.frame) this.frame = requestAnimationFrame((t) => this.#step(t));
  }

  /** Changes the look (gender, age, seed) and redraws. */
  setLook(look) {
    this.look = appearance({ ...this.look, ...look });
    this.#draw();
  }

  destroy() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.svg?.remove();
    this.tip?.remove();
    this.el = null;
  }

  /** Which metrics drive a feature, with their values: what a tooltip says. */
  explain(feature) {
    const out = [];
    for (const param of FEATURE_PARAMS[feature] ?? []) {
      for (const code of sources(this.mapping, param)) {
        const m = this.metrics.get(code);
        out.push({ param, code, label: m?.label ?? code, value: m?.value, unit: m?.unit, level: m?.level });
      }
    }
    return out;
  }

  #still() {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  #step(now) {
    this.frame = 0;
    if (!this.motion) return;
    this.params = this.motion.at(now);
    const done = this.motion.done(now);
    if (done) {
      this.params = this.motion.to;
      this.motion = null;
    }
    this.#draw();
    if (!done) this.frame = requestAnimationFrame((t) => this.#step(t));
  }

  #draw() {
    if (!this.svg) return;
    const r = this.renderer.render(this.params, this.look);
    this.svg.setAttribute("viewBox", `0 0 ${r.view.width} ${r.view.height}`);
    if (r.crisp) this.svg.setAttribute("shape-rendering", "crispEdges");
    this.art.innerHTML = `<defs>${r.defs}</defs>${r.body}`;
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
      return `<div><b>${escapeXml(e.label)}</b>: ${escapeXml(value)}${escapeXml(level)} → ${escapeXml(e.param)}</div>`;
    });
    this.tip.innerHTML = `<div>${escapeXml(feature)}</div>${lines.join("")}`;
    const host = this.el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    this.tip.style.left = `${b.left - host.left}px`;
    this.tip.style.top = `${b.bottom - host.top + 4}px`;
    this.tip.hidden = false;
  }
}
