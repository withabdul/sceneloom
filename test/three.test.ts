import { afterAll, beforeAll, expect, test } from "bun:test";
import path from "node:path";
import { spawnWorker, type FrameWorker } from "../src/pool.ts";

const [width, height] = [320, 180];
const frame = new SharedArrayBuffer(width * height * 4);
let worker: FrameWorker;
const pixel = (x: number, y: number): number[] => [...new Uint8Array(frame, (y * width + x) * 4, 3)];

beforeAll(async () => {
  worker = spawnWorker({ needsNode: true, directory: path.join(import.meta.dir, "three") });
  await worker.ready;
}, 20_000);

afterAll(() => worker.close());

test("Three.js draws upright on a transparent canvas with a loaded texture", async () => {
  await worker.draw(0, frame, 0);
  expect(pixel(40, 40)).toEqual([255, 0, 0]);
  expect(pixel(80, 40)).toEqual([0, 255, 0]);
  expect(pixel(160, 130)).toEqual([0, 128, 255]);
  expect(pixel(160, 50)).toEqual([255, 255, 255]);
  expect(pixel(295, 25)).toEqual([255, 0, 255]);
});

test("GSAP moves a mesh", async () => {
  await worker.draw(1, frame, 0);
  expect(pixel(260, 130)).toEqual([0, 128, 255]);
  expect(pixel(160, 130)).toEqual([255, 255, 255]);
});

test("a .lottie file plays on its canvas", async () => {
  await worker.draw(0.5, frame, 0);
  expect(pixel(285, 85)).toEqual([255, 0, 0]);
  expect(pixel(268, 85)).toEqual([255, 255, 255]);
});

test("a scene error reaches the caller", async () => {
  const broken = spawnWorker({ needsNode: true, directory: path.join(import.meta.dir, "missing") });
  await expect(broken.ready).rejects.toThrow("index.html");
});
