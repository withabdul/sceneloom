import type { StageNode } from "../dom/node.ts";
import { matrixOf } from "../geometry/transform.ts";
import { multiply, type Matrix } from "../geometry/matrix.ts";

export interface Shutter {
  open: number;
  length: number;
  samples: number | null;
}

type Pose = Map<StageNode, number[]>;

const FEWEST_SAMPLES = 32;
const MOST_SAMPLES = 64;
const PIXELS_PER_SAMPLE = 2;
const SMALLEST_MOVE = 1.5;
const STILL: Matrix = [1, 0, 0, 1, 0, 0];

const between = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

export const shutterOf = ({ element: { attribs } }: StageNode, fps: number): Shutter | null => {
  if (attribs["data-motion-blur"] !== "on") return null;
  const number = (name: string, usual: number) => {
    const value = Number(attribs[`data-motion-blur-${name}`] ?? NaN);
    return Number.isFinite(value) ? value : usual;
  };
  const angle = between(number("shutter", 240), 0, 720);
  const phase = between(number("phase", -angle / 2), -360, 360);
  const samples = number("samples", NaN);
  return angle ? { open: phase / 360 / fps, length: angle / 360 / fps, samples: Number.isNaN(samples) ? null : Math.round(between(samples, 2, MOST_SAMPLES)) } : null;
};

export const poseOf = (root: StageNode): Pose => {
  const pose: Pose = new Map();
  const visit = (node: StageNode, above: Matrix): void => {
    if (node.css.display === "none" || node.css.opacity === 0 || node.element.attribs["data-motion-blur"] === "off") return;
    const matrix = multiply(above, matrixOf(node));
    const { width, height } = node.box;
    pose.set(node, [[0, 0], [width, 0], [0, height], [width, height]].flatMap(([x = 0, y = 0]) => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]]));
    for (const child of node.nodes) visit(child, matrix);
  };
  visit(root, STILL);
  return pose;
};

export const samplesFor = (shutter: Shutter, before: Pose, after: Pose): number => {
  let furthest = 0;
  for (const [node, points] of after) {
    const old = before.get(node);
    if (old) points.forEach((value, index) => (furthest = Math.max(furthest, Math.abs(value - old[index]!))));
  }
  if (furthest < SMALLEST_MOVE) return 1;
  return shutter.samples ?? Math.round(between(furthest / PIXELS_PER_SAMPLE, FEWEST_SAMPLES, MOST_SAMPLES));
};

export const createExposure = (size: number) => {
  const sums = new Uint16Array(size);
  let count = 0;
  return {
    add(pixels: Uint8Array): void {
      for (let index = 0; index < size; index++) sums[index]! += pixels[index]!;
      count++;
    },
    develop(): Uint8ClampedArray<ArrayBuffer> {
      const picture = new Uint8ClampedArray(size);
      for (let index = 0; index < size; index++) picture[index] = sums[index]! / count;
      sums.fill(0);
      count = 0;
      return picture;
    },
  };
};
