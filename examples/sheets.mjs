// The pictures in the README, as static HTML pages: every character in every
// style, and a day of one project as seen by the man and the woman in the
// Line style. Usage:
//
//   node examples/sheets.mjs <out-dir>
//
// writes title.html, characters.html, day-man.html, day-woman.html and
// states-duotone.html; the PNGs in this folder are screenshots of their
// <main> at twice the pixel density.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { apply, checkMapping, neutral, renderer, renderToString, STYLES } from "../src/index.js";

const out = process.argv[2];
if (!out) {
  console.error("usage: node examples/sheets.mjs <out-dir>");
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const page = (width, body) => `<!doctype html><meta charset="utf-8">
<style>
body { margin: 0; background: #ffffff; }
main { display: grid; grid-template-columns: repeat(var(--cols), ${width}px); gap: 6px; padding: 8px; width: max-content; font: 12px system-ui, sans-serif; color: #1f2328; }
figure { margin: 0; position: relative; text-align: center; }
figure svg { display: block; width: ${width}px; height: ${Math.round((width * 140) / 120)}px; background: #f6f8fa; }
figcaption { padding: 4px 0 2px; }
.metrics { position: absolute; left: 7px; top: 6px; text-align: left; font-size: 11px; line-height: 14px; color: #57606a; text-shadow: 0 0 2px #f6f8fa, 0 0 2px #f6f8fa, 0 0 3px #f6f8fa; }
.metrics b { font-weight: 600; color: #1f2328; }
</style>
${body}`;

const figure = (svg, caption, overlay = "") => `<figure>${svg}${overlay}<figcaption>${caption}</figcaption></figure>`;

// ---- Every character in every style ---------------------------------------

const CHARACTERS = [
  ["man", { gender: "male", age: "adult", seed: 5 }],
  ["woman", { gender: "female", age: "adult", seed: 2 }],
  ["boy", { gender: "male", age: "child", seed: 4 }],
  ["girl", { gender: "female", age: "child", seed: 3 }],
];
const calm = { ...neutral(), mouth_curve: 0.66 };

const cells = [];
for (const style of STYLES.filter((s) => s !== "sprite")) {
  const variants = renderer(style).variants;
  // Adults in the first row, children in the second, three variants across.
  for (const pair of [CHARACTERS.slice(0, 2), CHARACTERS.slice(2)]) {
    for (const variant of variants) {
      for (const [name, look] of pair) cells.push(figure(renderToString(renderer(style, variant), calm, look), `${name} · ${style} ${variant}`));
    }
  }
}
// The sprite characters are drawn frames of their own, one per variant.
for (const variant of renderer("sprite").variants) cells.push(figure(renderToString(renderer("sprite", variant), calm, {}), `${variant} · sprite`));
writeFileSync(join(out, "characters.html"), page(150, `<main style="--cols: 6">${cells.join("")}</main>`));

// ---- A day of one project -------------------------------------------------

/** The rules of the example: the same as in the README. */
export const MAPPING = {
  mood: { metric: "quality_index", domain: [40, 90] },
  tiredness: { metric: "open_tasks", domain: [0, 60], curve: "sqrt" },
  anger: { metric: "failed_runs", domain: [0, 20], curve: "log" },
  alarm: { metric: "error_rate", domain: [0, 5] },
  neglect: { metric: "hours_on_shift", domain: [0, 16] },
  hair_messy: { metric: "queue", domain: [0, 200] },
  acne: { metric: "open_bugs", domain: [0, 30] },
  glasses: { metric: "alerts", values: { ok: null, warn: "light", critical: "dark" } },
};

const UNITS = { error_rate: "%", hours_on_shift: " h" };

// Each state: its time, all metrics, and the ones that make it what it is.
const DAY = [
  ["9:00 AM", { quality_index: 88, open_tasks: 4, failed_runs: 0, alerts: "ok", open_bugs: 0, queue: 6, hours_on_shift: 0, error_rate: 0.1 }, ["quality_index", "open_tasks", "queue"]],
  ["10:30 AM", { quality_index: 80, open_tasks: 14, failed_runs: 1, alerts: "ok", open_bugs: 2, queue: 80, hours_on_shift: 1.5, error_rate: 0.3 }, ["queue", "open_tasks"]],
  ["12:00 PM", { quality_index: 93, open_tasks: 10, failed_runs: 0, alerts: "ok", open_bugs: 1, queue: 15, hours_on_shift: 3, error_rate: 0.1 }, ["quality_index", "failed_runs"]],
  ["1:30 PM", { quality_index: 62, open_tasks: 18, failed_runs: 9, alerts: "ok", open_bugs: 4, queue: 60, hours_on_shift: 4.5, error_rate: 0.8 }, ["failed_runs", "quality_index"]],
  ["3:00 PM", { quality_index: 45, open_tasks: 24, failed_runs: 12, alerts: "critical", open_bugs: 8, queue: 190, hours_on_shift: 6, error_rate: 4.5 }, ["alerts", "error_rate", "queue"]],
  ["4:30 PM", { quality_index: 64, open_tasks: 28, failed_runs: 3, alerts: "warn", open_bugs: 12, queue: 90, hours_on_shift: 7.5, error_rate: 0.9 }, ["alerts", "error_rate", "open_bugs"]],
  ["6:00 PM", { quality_index: 74, open_tasks: 40, failed_runs: 1, alerts: "ok", open_bugs: 18, queue: 30, hours_on_shift: 9, error_rate: 0.3 }, ["open_tasks", "open_bugs"]],
  ["9:30 PM", { quality_index: 66, open_tasks: 50, failed_runs: 2, alerts: "ok", open_bugs: 20, queue: 25, hours_on_shift: 12.5, error_rate: 0.3 }, ["open_tasks", "hours_on_shift", "quality_index"]],
  ["2:00 AM", { quality_index: 52, open_tasks: 60, failed_runs: 5, alerts: "warn", open_bugs: 24, queue: 150, hours_on_shift: 17, error_rate: 1.6 }, ["hours_on_shift", "open_tasks", "queue", "alerts"]],
];

const line = renderer("line", "clean");
for (const [name, look, beardless] of [["man", CHARACTERS[0][1], false], ["woman", CHARACTERS[1][1], true]]) {
  const figures = DAY.map(([time, metrics, shown]) => {
    const params = { ...neutral(), ...apply(checkMapping(MAPPING), metrics) };
    // hours_on_shift grows hair and beard: a woman's face does not show it.
    const labels = shown
      .filter((code) => !(beardless && code === "hours_on_shift"))
      .map((code) => `<div>${code} <b>${metrics[code]}${UNITS[code] ?? ""}</b></div>`)
      .join("");
    return figure(renderToString(line, params, look, { title: `${name} at ${time}` }), time, `<div class="metrics">${labels}</div>`);
  });
  writeFileSync(join(out, `day-${name}.html`), page(280, `<main style="--cols: 3">${figures.join("")}</main>`));
}

// ---- Ten metrics, three states each ----------------------------------------
//
// The ten rules that change the face most visibly, picked by an experiment
// over 23 candidates (every expression, parameter and switch on a made-up
// metric): the faces were drawn at three values for the man and the woman,
// the change measured in pixels (colour counts), and rules that repeat a
// stronger one (mouth_open is a part of alarm) left out. Of the ten measured,
// two (eye_size, brow_raise) were barely readable at the size of the README
// and gave way to spots and cheeks: small but plain in colour, which a
// measure by area undervalues.

export const STATES = [
  ["face_width", "memory_used", "%", { domain: [0, 100] }, [0, 50, 100]],
  ["glasses", "alerts", "", { values: { ok: null, warn: "light", critical: "dark" } }, ["ok", "warn", "critical"]],
  ["neglect", "hours_since_deploy", " h", { domain: [0, 72] }, [0, 36, 72]],
  ["hair_messy", "queue_length", "", { domain: [0, 200] }, [0, 100, 200]],
  ["alarm", "error_rate", "%", { domain: [0, 5] }, [0, 2.5, 5]],
  ["acne", "open_bugs", "", { domain: [0, 30] }, [0, 15, 30]],
  ["anger", "failed_runs", "", { domain: [0, 20] }, [0, 10, 20]],
  ["mood", "quality_index", "", { domain: [40, 90] }, [40, 65, 90]],
  ["tiredness", "open_tasks", "", { domain: [0, 60] }, [0, 30, 60]],
  ["flush", "cpu_temperature", " °C", { domain: [40, 90] }, [40, 65, 90]],
];

const duotone = renderer("color", "duotone");
const rest = { ...neutral(), mouth_curve: 0.6 };
const rows = STATES.map(([key, metric, unit, rule, values]) => {
  const mapping = checkMapping({ [key]: { metric, ...rule } });
  const faces = [["man", CHARACTERS[0][1]], ["woman", CHARACTERS[1][1]]].flatMap(([name, look]) =>
    values.map((v) => {
      const params = { ...rest, ...apply(mapping, { [metric]: v }) };
      return figure(renderToString(duotone, params, look, { title: `${name}, ${metric} ${v}${unit}` }), `${name} · <b>${v}${unit}</b>`);
    }),
  );
  return `<h3><b>${metric}</b> → ${key}</h3>${faces.join("")}`;
});
writeFileSync(
  join(out, "states-duotone.html"),
  page(120, `<style>h3 { grid-column: 1 / -1; margin: 10px 0 0; font: 12px system-ui, sans-serif; color: #57606a; } h3 b { color: #1f2328; } figcaption b { font-weight: 600; }</style><main style="--cols: 6">${rows.join("")}</main>`),
);

// ---- The title: one metric rises, every style shows it ----------------------

const RATES = [0, 1, 1.7, 2.5, 3.5, 5];

// Who, how they are drawn, and the rest of the state: quality sets the mood.
const TITLE = [
  ["Man", "man", "color", "duotone", { quality_index: 65 }],
  ["Woman", "woman", "color", "duotone", { quality_index: 65 }],
  ["Man, glad", "man", "color", "duotone", { quality_index: 90 }],
  ["Woman, glad", "woman", "line", "clean", { quality_index: 90 }],
  ["Man, unshaven, sad", "man", "line", "clean", { quality_index: 40, hours_since_deploy: 43 }],
  ["Man", "man", "pixel", "mono", { quality_index: 65 }],
  ["Boy", "boy", "sketch", "pencil", { quality_index: 65 }],
  ["Rivet, an engineer", null, "sprite", "rivet", { quality_index: 90 }],
];
const titleRules = checkMapping({
  mood: { metric: "quality_index", domain: [40, 90] },
  alarm: { metric: "error_rate", domain: [0, 5] },
  neglect: { metric: "hours_since_deploy", domain: [0, 72] },
});
const looks = Object.fromEntries(CHARACTERS);
const capital = (s) => s[0].toUpperCase() + s.slice(1);
const titleRows = TITLE.map(([who, character, style, variant, state]) => {
  const drawn = renderer(style, variant);
  if (drawn.variant !== variant) throw new Error(`no variant ${variant} in ${style}`);
  const faces = RATES.map((error_rate) => {
    const params = { ...neutral(), ...apply(titleRules, { ...state, error_rate }) };
    return `<figure>${renderToString(drawn, params, looks[character] ?? {}, { title: `${who}, error rate ${error_rate}%` })}</figure>`;
  });
  return `<div class="who"><b>${who}</b><span>${capital(style)} · ${variant}</span></div>${faces.join("")}`;
});
const titleHead = `<div class="who"><span>error_rate</span></div>${RATES.map((r) => `<div class="rate">${r}%</div>`).join("")}`;
writeFileSync(
  join(out, "title.html"),
  page(130, `<style>main { grid-template-columns: 150px repeat(6, 130px); align-items: center; } .who { display: flex; flex-direction: column; gap: 3px; padding-left: 6px; font-size: 14px; } .who b { font-weight: 600; } .who span { color: #57606a; font-size: 13px; } .rate { text-align: center; font-size: 14px; font-weight: 600; padding: 2px 0; }</style><main>${titleHead}${titleRows.join("")}</main>`),
);
