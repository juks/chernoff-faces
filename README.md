# chernoff-faces

A face that shows how a system is doing. Give it metrics, and it draws an SVG
face that moves smoothly from one state to the next. Four characters, five
drawing styles with three variants each. One ES module, no dependencies, MIT
licence.

![One metric, the error rate, rises from 0 to 5%: men, women, a boy and a sprite character in five styles go from calm or glad to worried or frightened](examples/title.png)

One metric rises from left to right; each row is another character and style.

## Why a face

In 1973 the statistician Herman Chernoff proposed drawing a set of numbers as
a cartoon face ([Chernoff face](https://en.wikipedia.org/wiki/Chernoff_face)).
In his paper, *The Use of Faces to Represent Points in k-Dimensional Space
Graphically*, up to 18 numbers set the features: the curve of the mouth, the
size of the eyes, the slant of the brows. The idea rests on how well people
read faces. A glance takes in the whole face, and a small change in it stands
out. The method has since been tried wherever one person has to watch many
readings at once, up to the
[operating parameters of a nuclear reactor](https://ceur-ws.org/Vol-3027/paper42.pdf).

Today the problem is everywhere. Even a small service exports more metrics
than anyone can keep in view: error rates, latency, queues, builds, open bugs,
sales. A dashboard gives each one its own chart, and the reader has to put the
picture together. A face does that part for the reader: a frown, heavy eyelids or
messy hair say where to look before any chart does.

## What it can show

Anything a number describes. The face does not talk to monitoring systems
itself: a small source on your server collects the numbers and sends them in
[one simple format](schema/state.schema.json).

| Where the numbers come from | Metrics, for example |
|---|---|
| Prometheus and anything that speaks PromQL (VictoriaMetrics, Thanos) | error rate, p95 latency, queue depth, saturation, restarting pods |
| Logs: Loki, ClickHouse, Elasticsearch | errors per minute, new kinds of errors |
| Zabbix, Datadog, New Relic, CloudWatch | host load, free disk, alerts by severity |
| Sentry | unresolved issues, crash-free sessions |
| GitHub, GitLab, Jira | open tasks and bugs, failed CI runs, pull requests waiting for review |
| Your own database | orders, sign-ups, payments, revenue against plan |
| Uptime checks | availability, days until a certificate expires |

A source for Prometheus fits in a few lines (the metric names are examples):

```js
const QUERIES = {
  error_rate: 'sum(rate(http_requests_total{code=~"5.."}[5m])) / sum(rate(http_requests_total[5m])) * 100',
  latency_p95: "histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))",
  queue: "sum(job_queue_depth)",
};

export async function state(prometheus) {
  const metrics = [];
  for (const [code, query] of Object.entries(QUERIES)) {
    const reply = await fetch(`${prometheus}/api/v1/query?query=${encodeURIComponent(query)}`);
    const value = (await reply.json()).data?.result?.[0]?.value?.[1];
    metrics.push({ code, value: value === undefined ? null : Number(value) });
  }
  return { at: new Date().toISOString(), metrics };
}
```

Serve that state as JSON or as server-sent events, and the face picks it up
(see [Feeding the face](#feeding-the-face)).

## Examples

### A day of one project

Nine moments of a made-up day, drawn by the same rules for the man and the
woman in the Line style. The metrics over each face are the ones that set its
state.

```js
mapping: {
  mood: { metric: "quality_index", domain: [40, 90] },
  tiredness: { metric: "open_tasks", domain: [0, 60], curve: "sqrt" },
  anger: { metric: "failed_runs", domain: [0, 20], curve: "log" },
  alarm: { metric: "error_rate", domain: [0, 5] },
  neglect: { metric: "hours_on_shift", domain: [0, 16] },
  hair_messy: { metric: "queue", domain: [0, 200] },
  acne: { metric: "open_bugs", domain: [0, 30] },
  glasses: { metric: "alerts", values: { ok: null, warn: "light", critical: "dark" } },
}
```

![A day of one project: the man](examples/day-man.png)

![A day of one project: the woman](examples/day-woman.png)

`neglect` grows hair and a beard, so `hours_on_shift` shows on the man only.

### Ten metrics, three states

Each row is one metric on one rule, at the bottom, the middle and the top of
its range, for the man and the woman in the Color style, variant `duotone`.
Everything else stays calm, so the row shows that rule alone.

```js
mapping: {
  face_width: { metric: "memory_used", domain: [0, 100] },
  glasses: { metric: "alerts", values: { ok: null, warn: "light", critical: "dark" } },
  neglect: { metric: "hours_since_deploy", domain: [0, 72] },
  hair_messy: { metric: "queue_length", domain: [0, 200] },
  alarm: { metric: "error_rate", domain: [0, 5] },
  acne: { metric: "open_bugs", domain: [0, 30] },
  anger: { metric: "failed_runs", domain: [0, 20] },
  mood: { metric: "quality_index", domain: [40, 90] },
  tiredness: { metric: "open_tasks", domain: [0, 60] },
  flush: { metric: "cpu_temperature", domain: [40, 90] },
}
```

![Ten metrics, three states each, in Color duotone](examples/states-duotone.png)

How the ten were picked:

1. 23 candidates were drawn: every expression, parameter and switch, each on
   a made-up metric.
2. For each one, the change between its three faces was measured in pixels,
   colour included, on both characters; the weaker of the two counted.
3. Rules that mostly repeat a stronger one were left out: `mouth_open` is a
   part of `alarm`, and `mouth_curve` a part of `mood`.
4. Two of the measured ten, `eye_size` and `brow_raise`, were hard to see at
   this size. Spots and cheeks took their place: they are small, but plain in
   colour, and a measure by area undervalues them.

The man at 72 hours without a release shows the heaviest beard: `neglect`
at its top gives a full beard and long, messy hair. The woman's face shows
only the messy hair. `hair` and `beard` alone change the
man only, so they are not in the sheet.

## How it works

1. **The source** sends a state: metrics with their values. It knows nothing
   about faces.
2. **The mapping** turns each metric into an expression or a feature of the
   face. It is plain data in your settings, not code.
3. **The core** keeps the face's parameters and eases from one state to the
   next. Continuous features never jump; glasses and spots switch halfway.
4. **The renderer** draws the shared geometry in its style. A feature the
   style cannot show is left out, and nothing breaks.

```js
import { Face, fromSse } from "chernoff-faces";

const face = new Face({
  style: "line",
  variant: "clean",
  look: { gender: "male", age: "adult", seed: 7 },
  mapping: {
    mood: { metric: "quality_index", domain: [40, 90] },
    alarm: { metric: "error_rate", domain: [0, 5] },
    glasses: { metric: "alerts", values: { ok: null, warn: "light", critical: "dark" } },
  },
  tooltips: true,
}).mount(document.querySelector("#face"));

fromSse("/status/events", (state) => face.update(state.metrics));
```

All the options are plain data, so they can live in a JSON settings file. A
state may carry only some metrics; the face remembers the others.

Without a browser, `renderToString(renderer(style, variant), params, look)`
returns the SVG as a string, for tests, server pages and images.

## Settings

### Rules

Each key of `mapping` names what a metric moves:

- an **expression** — several features at once, in the right directions;
- a **parameter** — one feature, for fine control;
- `glasses` — a metric with at most five values, each with its kind of glasses;
- `acne` — a count of spots.

| Field | Meaning |
|---|---|
| `metric` | the metric code |
| `domain` | `[a, b]`: the value at `a` gives 0, at `b` gives 1; outside, it is clamped |
| `curve` | `linear` (default), `sqrt`, `log` or `square` |
| `range` | `[from, to]`: the part of 0…1 to use |
| `smoothing` | 0…1: how much of the last target to keep on each update |
| `values` | for `glasses`: metric value → kind of glasses, or `null` for none |
| `max` | for `acne`: spots at the top of the domain (default 12) |

Write the domain in the direction you mean: `[0, 5]` for an error rate,
`[90, 40]` for a quality index where lower is worse. (`invert: true` flips the
scale too.)

`checkMapping` throws a `MappingError` for an unknown key, curve or kind of
glasses, with a hint (`unknown key "mouth"; did you mean "mouth_curve"?`), an
empty domain, or glasses with more than five values.

### Expressions

| Expression | 0 | 1 |
|---|---|---|
| `mood` | sad (0.5 is calm) | glad |
| `anger` | calm | a frown: brows down and drawn together, the mouth tight |
| `alarm` | calm | fright: brows up, eyes wide, the mouth round and open; it also takes the smile of `mood` away |
| `tiredness` | rested | heavy eyelids, bags under the eyes, corners of the mouth down |
| `neglect` | groomed | hair and beard grown (adult male), hair messy |

Expressions that share a feature add up. A rule for the feature itself wins
over them. The exact moves are in `EFFECTS` in
[`src/mapping.js`](src/mapping.js).

### Parameters

All continuous parameters run from 0 to 1, each with a neutral value (`PARAMS`
in [`src/params.js`](src/params.js)).

| Parameter | 0 | 1 |
|---|---|---|
| `face_width` | narrow | wide |
| `brow_raise` | low | raised |
| `brow_slope` | inner ends down (anger) | inner ends up (worry) |
| `brow_knit` | apart | drawn together, with a crease |
| `eye_open` | shut | wide open |
| `eye_size` | small | large |
| `pupil_x`, `pupil_y` | looks left / up | looks right / down |
| `mouth_curve` | corners down | corners up |
| `mouth_open` | closed | open: a laugh when the corners are well up, a round mouth of fright otherwise |
| `mouth_width` | narrow | wide |
| `fatigue` | rested | heavy eyelids, bags |
| `flush` | pale | red cheeks (colour styles) |
| `hair_messy` | neat | tufts and stray hairs; uncombed, fluffy hair on women and girls |
| `hair`, `beard` | short / none | long / full (adult male only) |

The switches:

- `glasses`: `null`, or one of `light`, `dark`, `round`, `visor`, `half`.
- `acne`: a count of spots, from 0 to 12.

The look (`gender`, `age`, `seed`) does not depend on the metrics. The seed
picks the skin and hair colours in the colour styles.

## Styles

![Four characters in every style and variant](examples/characters.png)

| Style | Variants | Notes |
|---|---|---|
| `line` | `clean`, `marker`, `fine` | Ink on paper; hair and beards are drawn hair by hair. |
| `color` | `warm`, `bold`, `duotone` | Flat colour; the seed picks skin and hair. |
| `sketch` | `pencil`, `pen`, `charcoal` | Hand-drawn; the wobble is fixed by the seed. |
| `pixel` | `mono`, `handheld`, `arcade` | The shared geometry on a 24-, 30- or 36-cell grid; the two coarse variants leave out fine lines. |
| `sprite` | `rivet`, `bolt`, `pip` | Ready-made frames; see below. |

A frame takes 3–7 ms to draw in the vector and pixel styles and under 2 ms in
the sprite style (median on a small desktop PC, Node 20).

### The sprite style

The face is one of a fixed set of frames, chosen by:

- gaze: left, ahead or right;
- wellbeing: five levels;
- reaction: none, pain, anger or laughter.

The mechanic follows the status-bar faces of old shooters. The characters and
their art are our own: Rivet the site engineer, Bolt the service robot and Pip
the young courier.

Limits:

- A small change in a metric may not change the frame.
- Frames swap; they do not morph.
- Hair, beard and gender come with the character.
- Glasses and spots show only as the sheet draws them.

### Writing a renderer

Pass your own renderer as `new Face({ renderer })`. It is an object:

```js
{
  style, variant, variants,
  capabilities,          // a Set of the parameters it can show
  render(params, look, state),  // returns { view, defs, body, regions, crisp?, live? }
}
```

`params` is always the full, normalized set: what to draw now. `state` is the
same without blinks, glances and yawns (see [Life](#life)); a renderer that
picks a frame by the mood should pick it by `state`. `regions` maps a feature
name to its box `[x, y, w, h]`; the tooltips use it.

`live` is optional and makes life cheap. Put the eyes, the brows and the mouth
into one `<g data-live="">` in `body` and return `live(params)`, the inside of
that group for other parameters: a blink then redraws the group and nothing
else.

## Feeding the face

- `fromObject(state, onState)`: a fixed state.
- `fromPolling(url, onState, { intervalMs })`: a JSON endpoint, polled with
  `If-None-Match`.
- `fromSse(url, onState, { onEvent })`: server-sent events. A `status` event
  carries a whole state; a `face.event` event carries one event, for
  `face.react` (see below).

Each returns `{ close() }`.

## Reactions to events

The state says how things are; an event says that something has just
happened: a task closed, an urgent bug came in. `face.react(event)` answers
an event with a short expression on top of the state, then the face returns
to the state:

```js
const face = new Face({ mapping, reactions: { hold: 2500 } });
fromSse("/status/events", (state) => face.update(state.metrics), {
  onEvent: (event) => face.react(event),
});
face.react({ kind: "task.done", valence: 0.6, at: "2026-12-22T15:30:00Z", label: "Task closed" });
```

An event is `{ kind, valence, at, label }`. `valence` runs from −1 (bad
news) to 1 (good news): a positive one makes the face glad for a moment, a
negative one makes it wince, in proportion. `at` and `label` are optional.

### Against flapping

Real streams are noisy: a counter goes up and down, a batch of tasks closes
in one minute, a reconnect replays old events. A face that twitches at each
of them tells nothing, so every event passes a damper first:

- **Too frequent.** Two reactions are at least `gap` apart. Events that
  come in between are pooled, and when the gap is over the pool plays once,
  with the valences added up: a burst of good news makes one broad smile,
  while good and bad news together cancel out.
- **Close repetitions.** An event whose subject came less than `repeat` ago
  is dropped. The subject is the kind up to its last dot, so `quality.up`
  and `quality.down` are one subject: a value swinging around a threshold
  shows once.
- **Old news.** An event older than `stale` (by its `at`) is dropped.
- **Small news.** An event, or a pooled sum, weaker than `threshold` shows
  nothing.

`react` returns what became of the event: `shown`, `pooled`, `repeat`,
`stale`, `weak`, `invalid` or `off`.

### Reaction settings

All times are in milliseconds.

| Setting | Default | Meaning |
|---|---|---|
| `hold` | 2500 | How long a reaction stays on the face. |
| `gap` | 10000 | The shortest time between two reactions. |
| `repeat` | 120000 | The same subject again within this time is ignored. |
| `stale` | 60000 | Events older than this are ignored. |
| `threshold` | 0.3 | The weakest valence that shows, 0…1. |
| `effects` | see below | Parameter offsets per unit of valence: `{ glad, hurt }`. |
| `subject` | kind up to its last dot | `(kind) => string`: which kinds count as one. |
| `onShow` | — | Called with `{ kind, valence, label, count? }` when a reaction plays; use it, say, for a polite live region. |

`reactions: false` turns reactions off. An unknown setting or parameter
name throws, as in the mapping. The default `effects`:

```js
{
  glad: { mouth_curve: 0.45, mouth_width: 0.15, eye_open: -0.1, brow_raise: 0.1 },
  hurt: { brow_raise: 0.45, brow_knit: 0.3, eye_open: 0.25, mouth_open: 0.45, mouth_curve: -0.3 },
}
```

A reaction never changes the state: `update` keeps working while one plays,
and the face returns to the newest state. The damper is exported as
`Damper` if you need the same filtering elsewhere.

## Life

A face that never blinks looks like a picture. With `life` on, it blinks,
glances aside and, when tired, yawns:

```js
new Face({ mapping, life: true });
new Face({ mapping, life: { blink: 15, yawn: false } });
```

Life is off by default. It carries no data: it moves the eyes, the brows and
the mouth for a moment and always comes back to the state. How often it does
so follows the face:

| Move | Calm face | Tired face | Tense face |
|---|---|---|---|
| Blink | about 12 a minute, 2–8 s apart | more often and slower | less often: it stares |
| Glance | aside and back, every 9 s or so | the same | darts about, every 2–3 s |
| Yawn | never | 4–7 s long, every minute or two, from `fatigue` 0.5 | never by itself |

Tired is the parameter `fatigue`; tense is a knitted brow or eyes wider than
usual. Now and then a tired or a tense face also screws its eyes up. The
timing follows measurements of people: a lid falls in 75 ms and takes over
300 ms to rise, and the pauses are uneven.

| Setting | Default | Meaning |
|---|---|---|
| `blink` | 12 | Blinks a minute of a calm face, 3…30; 0 for none. The real rate stays within 3…30 too. |
| `glance` | `true` | Glances aside. |
| `yawn` | `true` | Yawns of a tired face. |
| `random` | `Math.random` | Where chance comes from; pass a seeded function to repeat a run. |

`face.yawn()` makes it yawn now; it returns `false` while life is off or asleep.

An event wins over a yawn: a [reaction](#reactions-to-events) cuts it short,
and no yawn starts into one.

Between moves nothing is drawn, there is only a timer. Life stops in a hidden
tab, for a face scrolled out of view and under `prefers-reduced-motion`; when
it starts again, nothing is made up for. The styles Line, Color and Sketch
redraw only the eyes, the brows and the mouth; Pixel draws the whole face, so
think twice before you bring dozens of large Pixel faces to life. Sprite swaps
frames: eyes shut, a glance, a yawn.

`examples/life.html` shows it, with sliders for tiredness and tension.

## Accessibility

- The face is an `<svg role="img">` with a label.
- Tooltips are off by default. When on, every feature with a metric behind it
  takes keyboard focus and names that metric and its value.
- With `prefers-reduced-motion`, the face changes without a transition and
  has no life; reactions still show, without the in-between frames.

## Development

```sh
npm test                               # node:test, no dependencies
python3 -m http.server 8000            # then open /examples/gallery.html or life.html
node examples/sheets.mjs /tmp/sheets   # the README pictures as HTML pages
```

The PNGs in `examples/` are screenshots of those pages at twice the pixel
density, reduced to a short palette.

## Licence

MIT, see [LICENSE](LICENSE).
