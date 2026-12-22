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
- A state may carry only some metrics; the face remembers the others.
- Hair and beards drawn hair by hair; `hair_messy`: tufts on men and boys,
  uncombed fluffy hair on women and girls; the hair edge is faint.
- Styles: Line, Color, Sketch, Pixel and Sprite, three variants each.
- Sources: fixed object, polling with ETag, server-sent events.
- Optional tooltips over the features, keyboard reachable.
- Reactions to events: `face.react(event)` shows a short glad or hurt
  expression; an anti-flap damper pools frequent events, drops close
  repetitions of a subject, old and weak events.
- README title image: one metric rising across characters and styles.
- Example gallery of every style and variant; README pictures from
  `examples/sheets.mjs`, including ten metrics in three states each in Color
  duotone, picked by an experiment over 23 candidates.
