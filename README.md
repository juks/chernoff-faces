# chernoff-faces

[Chernoff faces](https://en.wikipedia.org/wiki/Chernoff_face) as an SVG
component: metrics come in, a face goes out. The face moves smoothly from one
state to the next. There are five drawing styles, each with three variants.
The package has no dependencies and ships as one ES module. MIT licence.

![Styles and variants](examples/gallery.png)

## How it works

1. **The source.** It sends a state: metrics with values. The format is in
   [`schema/state.schema.json`](schema/state.schema.json). The source knows
   nothing about faces.
2. **The mapping.** Rules in your settings, not in code, turn each metric into
   one face parameter between 0 and 1.
3. **The core.** It keeps the parameters and moves between them with easing.
   Continuous parameters never jump. Switches (glasses, spots) flip halfway.
4. **The renderer.** It paints the shared geometry in its style. A feature a
   style cannot show is skipped; nothing breaks.

```js
import { Face, renderer, fromSse } from "chernoff-faces";

const face = new Face({
  renderer: renderer("color", "warm"),
  look: { gender: "female", age: "adult", seed: 7 },
  mapping: {
    mouth_curve: { metric: "quality_index", domain: [40, 90] },
    fatigue: { metric: "open_tasks", domain: [0, 60], curve: "sqrt", smoothing: 0.3 },
    brow_knit: { metric: "failed_runs", domain: [0, 20], curve: "log" },
    glasses: { metric: "alerts", values: { ok: null, warn: "light", critical: "dark" } },
    acne: { metric: "open_bugs", domain: [0, 30] },
  },
  tooltips: true,
}).mount(document.querySelector("#face"));

fromSse("/status/events", (state) => face.update(state.metrics));
```

Without a browser, `renderToString(renderer, params, look)` returns the SVG
as a string. Use it for tests, server pages and images.

## Parameters

All continuous parameters are numbers from 0 to 1. Each has a neutral value
(see `PARAMS` in [`src/params.js`](src/params.js)).

| Parameter | 0 | 1 |
|---|---|---|
| `face_width` | narrow | wide |
| `brow_raise` | low | raised |
| `brow_slope` | inner ends down (anger) | inner ends up (worry) |
| `brow_knit` | apart | drawn together, a crease |
| `eye_open` | shut | wide open |
| `eye_size` | small | large |
| `pupil_x`, `pupil_y` | looks left / up | looks right / down |
| `mouth_curve` | corners down | corners up |
| `mouth_open` | closed | open |
| `mouth_width` | narrow | wide |
| `fatigue` | rested | heavy lids, bags |
| `flush` | pale | red cheeks (colour styles) |
| `hair`, `beard` | short / none | long / full (adult male only) |

The switches:

- `glasses`: `null`, or one of `light`, `dark`, `round`, `visor`, `half`.
  The metric behind it may have at most five values.
- `acne`: a count of spots, from 0 to 12.

The look (`gender`, `age`, `seed`) does not depend on the metrics. The seed
picks the skin and hair tones in the colour styles.

## Mapping rules

| Field | Meaning |
|---|---|
| `metric` | the metric code |
| `domain` | `[low, high]`; values outside it are clamped |
| `curve` | `linear` (default), `sqrt`, `log`, `square` |
| `invert` | flip the scale |
| `range` | `[from, to]`: the part of 0…1 to use |
| `smoothing` | 0…1: how much of the last target to keep |

`checkMapping` throws a `MappingError` for an unknown parameter or curve, an
empty domain, or glasses with more than five values.

## Styles

| Style | Variants | Notes |
|---|---|---|
| `line` | `clean`, `marker`, `fine` | Outline in one colour. |
| `color` | `warm`, `bold`, `duotone` | Fills; the seed picks skin and hair. |
| `sketch` | `pencil`, `pen`, `charcoal` | Hand-drawn look; the stroke is fixed per seed. |
| `pixel` | `mono`, `handheld`, `arcade` | The shared geometry on a 24-, 30- or 36-cell grid. The two coarse variants leave out the fine lines. |
| `sprite` | `rivet`, `bolt`, `pip` | Prepared frames; see below. |

### The sprite style

The face is one of a fixed set of frames. A frame is chosen by:

- gaze: left, ahead or right;
- wellbeing: five levels;
- reaction: none, pain, anger or laughter.

The mechanic follows the status-bar faces of old shooters. The characters and
their art are our own: Rivet the site engineer, Bolt the service robot and Pip
the young courier.

Limits:

- A small change of a metric may not change the frame.
- A change swaps one frame for another; it does not move smoothly.
- Hair, beard and gender come with the character.
- Glasses and spots show only as the sheet draws them.

### Writing a renderer

A renderer is an object with these fields:

```js
{
  style, variant, variants,
  capabilities,          // a Set of the parameters it can show
  render(params, look),  // returns { view, defs, body, regions, crisp? }
}
```

`params` is always the full, normalized set. `regions` maps a feature name to
its box `[x, y, w, h]`; the tooltips use it.

## Sources

- `fromObject(state, onState)`: a fixed state.
- `fromPolling(url, onState, { intervalMs })`: a JSON endpoint, polled with
  `If-None-Match`.
- `fromSse(url, onState, { onEvent })`: server-sent events. The `status`
  event carries a whole state; the `face.event` event carries one event.

Each returns `{ close() }`.

## Accessibility

- The face is an `<svg role="img">` with a label.
- Tooltips are off by default. When on, each feature with a metric behind it
  can take keyboard focus and explains that metric.
- With `prefers-reduced-motion`, the face changes without a transition.

## Development

```sh
npm test                               # node:test, no dependencies
python3 -m http.server 8000            # then open /examples/gallery.html
```

## Licence

MIT, see [LICENSE](LICENSE).
