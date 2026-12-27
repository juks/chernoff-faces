# Changelog

## 0.1.0 — unreleased

- Core: normalized parameters, metric → face mapping, transitions with easing.
- Settings are plain data: `new Face({ style, variant, mapping })`.
- Expressions in the mapping: `mood`, `anger`, `alarm`, `tiredness`, `neglect`
  move several features at once; they add up, a rule for the feature wins.
- An open mouth is a laugh only when its corners are well up; otherwise it is
  round. `alarm` turns the corners down and mutes the smile of `mood`: a high
  error rate used to look like laughter.
- A domain written from high to low flips the scale; mistyped names get a hint.
- A state may carry only some metrics; the face remembers the others. A metric
  that comes without a value holds the face too (it used to calm half of it),
  and `face.missing()` names it.
- A key of the mapping may take a list of rules: several metrics for one
  feature, the one furthest from calm is heard.
- `bruises`: black eyes from faint to swollen and crossed plasters, for
  incidents of a week or days without one. Children get only the plasters.
- `eye_shift` and `eye_uneven`: one eye a little above the other, one eye a
  little larger, for metrics where anything but zero is a critical anomaly.
  The brow and the bruise go with their eye.
- Glasses sit straight and keep their size whatever the eyes behind them do,
  and a wide eye does not stick out above a dark lens.
- Glasses in Pixel: `mono` draws them cell by cell, apart from hair and brows;
  in the other variants the two lenses never run into one band.
- Hair and beards drawn hair by hair; `hair_messy`: tufts on men and boys,
  uncombed fluffy hair on women and girls; the hair edge is faint.
- Styles: Line, Color, Sketch, Pixel and Sprite, three variants each.
- Sources: fixed object, polling with ETag, server-sent events.
- Optional tooltips over the features, keyboard reachable.
- Reactions to events: `face.react(event)` shows a short glad or hurt
  expression; an anti-flap damper pools frequent events, drops close
  repetitions of a subject, old and weak events.
- Life, off by default: `life: true` makes a face blink, glance aside and yawn
  when tired, at the pace of people and of its mood. It stops in a hidden tab,
  out of view and under reduced motion, and redraws only the eyes, the brows
  and the mouth.
- Renderers get the state without life as a third argument and may return
  `live` to redraw that part alone.
- README title image: one metric rising across characters and styles.
- `examples/day.html` plays the day of the README; quick start, options,
  methods and a real binding in the README.
- Example gallery of every style and variant; README pictures from
  `examples/sheets.mjs`, including ten metrics in three states each in Color
  duotone, picked by an experiment over 23 candidates.
