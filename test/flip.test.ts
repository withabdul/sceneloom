import { expect, test } from "bun:test";
import path from "node:path";
import { readProject } from "../src/project.ts";
import { openStage } from "../src/stage.ts";

test("Flip moves an element from its old place to its new place", async () => {
  const stage = await openStage(readProject(path.join(import.meta.dir, "flip")));
  const reddest = async (time: number): Promise<number> => {
    await stage.draw(time);
    const { data } = stage.canvas.getContext("2d").getImageData(0, 10, 200, 1);
    return Array.from({ length: 200 }, (_, x) => x).findIndex((x) => data[x * 4 + 1] === 0);
  };
  expect([await reddest(0), await reddest(1), await reddest(2)]).toEqual([0, 90, 180]);
  await stage.close();
});
