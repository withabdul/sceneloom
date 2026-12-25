import { afterAll, beforeAll, expect, test } from "bun:test";
import path from "node:path";
import { type Project, readProject, settleLength } from "../src/project.ts";
import { openStage, type Stage } from "../src/stage.ts";

let project: Project;
let stage: Stage;
const pixel = (x: number): number[] => [...stage.canvas.getContext("2d").getImageData(x, 10, 1, 1).data.slice(0, 3)];
const EMPTY = [255, 255, 255];

beforeAll(async () => {
  project = readProject(path.join(import.meta.dir, "timing"));
  stage = await openStage(project);
});
afterAll(() => stage.close());

test("the timeline gives the length when none is written", () => {
  expect(project.measured).toBe(true);
  settleLength(project, stage.length);
  expect(project.duration).toBe(4);
});

test("clips can start relative to the end of another clip", async () => {
  await stage.draw(1.4);
  expect([pixel(10), pixel(30), pixel(50)]).toEqual([EMPTY, EMPTY, EMPTY]);
  await stage.draw(2.2);
  expect([pixel(10), pixel(30), pixel(50)]).toEqual([EMPTY, [0, 255, 0], [0, 0, 255]]);
  await stage.draw(2.6);
  expect([pixel(30), pixel(50)]).toEqual([EMPTY, [0, 0, 255]]);
});

test("a hidden clip is not drawn", async () => {
  await stage.draw(1);
  expect(pixel(70)).toEqual(EMPTY);
});

test("a custom property written inline can be animated", async () => {
  await stage.draw(2);
  expect(Math.abs(pixel(90)[2]! - 128)).toBeLessThan(3);
});
