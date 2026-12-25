import { expect, test } from "bun:test";
import path from "node:path";
import { readProject } from "../src/project.ts";
import { openStage } from "../src/stage.ts";

test("a nested composition moves only its own elements", async () => {
  const stage = await openStage(readProject(path.join(import.meta.dir, "scopes")));
  await stage.draw(1);
  const pixel = (x: number): number[] => [...stage.canvas.getContext("2d").getImageData(x, 10, 1, 1).data.slice(0, 3)];
  expect([pixel(10), pixel(60), pixel(110), pixel(160)]).toEqual([[255, 255, 255], [255, 0, 0], [0, 0, 255], [255, 255, 255]]);
  expect((globalThis as unknown as { count: number }).count).toBe(1);
  await stage.close();
});
