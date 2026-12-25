import { StageNode } from "../dom/node.ts";

const TIME_EPSILON = 1e-6;

export const isVisibleAt = (node: StageNode, time: number): boolean =>
  !node.timing || (time >= node.timing.start - TIME_EPSILON && time < node.timing.start + node.timing.duration - TIME_EPSILON);

export const localTime = (node: StageNode, time: number): number =>
  node.compositionId && node.timing ? (node.timing.offset ?? 0) + Math.max(0, time - node.timing.start) * (node.timing.rate ?? 1) : time;

export const isShown = (node: StageNode, time: number): boolean => node.css.display !== "none" && isVisibleAt(node, time);
