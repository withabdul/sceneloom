import { beforeAll, expect, test } from "bun:test";
import path from "node:path";
import { StageNode, walk } from "../src/dom/node.ts";
import { type Project, readProject } from "../src/project.ts";
import { openStage, type Stage } from "../src/stage.ts";

let project: Project;
let stage: Stage;
const nodes = new Map<string, StageNode>();

const pixel = (x: number, y: number): number[] => [...stage.canvas.getContext("2d").getImageData(x, y, 1, 1).data.slice(0, 3)];
const snapshot = async (time: number): Promise<string> => {
  await stage.draw(time);
  return Bun.hash(stage.canvas.data()).toString();
};

beforeAll(async () => {
  project = readProject(path.join(import.meta.dir, "fixture"));
  stage = await openStage(project);
  walk(project.root, (node) => nodes.set(node.id, node));
});

test("a scene is visible only inside its time range", async () => {
  await stage.draw(0.5);
  expect(pixel(30, 160)).toEqual([0, 0, 255]);
  await stage.draw(1);
  expect(pixel(30, 160)).toEqual([255, 0, 0]);
});

test("canvas time is local to the scene", async () => {
  await stage.draw(1.25);
  expect(pixel(210, 50)).toEqual([255, 255, 255]);
  expect(pixel(250, 50)).toEqual([0, 0, 0]);
});

test("GSAP opacity blends over the background", async () => {
  await stage.draw(1.75);
  const [red, , blue] = pixel(30, 160);
  expect(red).toBeWithin(126, 130);
  expect(blue).toBeWithin(125, 130);
});

test("frames do not depend on the order they are drawn", async () => {
  const forward: string[] = [];
  for (const time of [1.1, 1.6, 1.9]) forward.push(await snapshot(time));
  const backward: string[] = [];
  for (const time of [1.9, 1.6, 1.1]) backward.unshift(await snapshot(time));
  expect(backward).toEqual(forward);
});

test("absolute boxes resolve bottom and percent height", async () => {
  expect(nodes.get("panel")!.box).toEqual({ x: 20, y: 80, width: 100, height: 90 });
});

test("text wraps and stays centred", async () => {
  const { runs, box } = nodes.get("wrapped")!;
  expect(runs.length).toBeGreaterThan(1);
  expect(box.height).toBeCloseTo(runs.length * 30);
  for (const run of runs) expect(run.x + run.width / 2).toBeCloseTo(60);
});

test("inline blocks share the text baseline", async () => {
  const word = nodes.get("word")!;
  expect(word.box.y + word.runs[0]!.baseline).toBeCloseTo(nodes.get("mixed")!.runs[0]!.baseline);
});

test("Math.random repeats for the same frame", async () => {
  await stage.draw(1);
  const first = [Math.random(), Math.random()];
  await stage.draw(2);
  await stage.draw(1);
  expect([Math.random(), Math.random()]).toEqual(first);
});
