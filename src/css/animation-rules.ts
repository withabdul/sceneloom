import { TIMING } from "./reader.ts";
import type { PropertyRule } from "./rules.ts";
import { unquote } from "./syntax.ts";
import { parseTime } from "../values.ts";

export const animationRules: Record<string, PropertyRule> = {
  animation: (read) => (read.style.animations = read.animations()),
  "animation-name": (read) => read.eachAnimation((spec, text) => (spec.name = unquote(text)), read.layers.length),
  "animation-duration": (read) => read.eachAnimation((spec, text) => (spec.duration = parseTime(text, read.fail))),
  "animation-delay": (read) => read.eachAnimation((spec, text) => (spec.delay = parseTime(text, read.fail))),
  "animation-timing-function": (read) => read.eachAnimation((spec, text) => (spec.easing = TIMING.test(text) ? text : read.fail())),
  "animation-iteration-count": (read) => read.eachAnimation((spec, text) => (spec.iterations = text === "infinite" ? Infinity : read.number(text))),
  "animation-direction": (read) => read.eachAnimation((spec, text) => (spec.direction = text)),
  "animation-fill-mode": (read) => read.eachAnimation((spec, text) => (spec.fill = text)),
  "animation-play-state": () => {},
};
