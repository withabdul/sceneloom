import type { StageNode } from "../dom/node.ts";
import { isVisibleAt, localTime } from "../paint/timing.ts";
import type { Project } from "../project.ts";
import { moveParts } from "../vector/motion.ts";
import { animatedValues } from "./animation.ts";

export const animate = (node: StageNode, time: number, keyframes: Project["keyframes"]): void => {
  if (!isVisibleAt(node, time)) return;
  if (node.vector && node.tag === "svg") moveParts(node.vector.parts, time - (node.timing?.start ?? 0), keyframes);
  const { animations } = node.css;
  if (animations.length || node.animations.length) {
    const values = new Map<string, string>();
    const clock = time - (node.timing?.start ?? 0);
    for (const spec of animations) {
      const frames = keyframes.get(spec.name);
      if (!frames) {
        if (spec.name === "none" || !spec.name) continue;
        node.fail(`@keyframes ${spec.name} is missing`);
      } else for (const [property, value] of animatedValues(spec, frames, clock, (name) => node.initialText(name))) values.set(property, value);
    }
    for (const animation of node.animations) for (const [property, value] of animation.values((name) => node.initialText(name))) values.set(property, value);
    node.applyAnimated(values);
  }
  const inner = localTime(node, time);
  for (const child of node.nodes) animate(child, inner, keyframes);
};
