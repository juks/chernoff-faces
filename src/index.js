export { Face, renderToString } from "./face.js";
export { fromObject, fromPolling, fromSse } from "./adapters.js";
export { BLINK_RANGE, blinkRate, feeling, Life, LIFE_DEFAULTS, lifeSettings } from "./life.js";
export { Damper, REACTION_DEFAULTS, REACTION_EFFECTS, reactionSettings, subjectOf } from "./reactions.js";
export { apply, checkMapping, EFFECTS, MappingError, scale } from "./mapping.js";
export { appearance, GLASSES, MAX_ACNE, MAX_GLASSES_VALUES, neutral, normalize, PARAMS, SWITCHES } from "./params.js";
export { FEATURE_PARAMS, shapes, VIEW } from "./geometry.js";
export { between, easings, transition } from "./transition.js";
export { vectorRenderer } from "./styles/vector.js";
export { pixelRenderer } from "./styles/pixel.js";
export { spriteRenderer, frameState } from "./styles/sprite.js";

export { renderer, STYLES } from "./renderers.js";
