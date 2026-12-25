import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { render } from "../src/render.ts";

const folder = mkdtempSync(path.join(tmpdir(), "sceneloom-"));
const pictureHash = async (file: string) => (await Bun.$`ffmpeg -v error -i ${file} -map 0:v -f md5 -`.text()).trim();

test("the number of workers does not change the video", async () => {
  const hashes: string[] = [];
  for (const workers of [1, 3]) {
    const output = path.join(folder, `${workers}.mp4`);
    expect(await render({ directory: path.join(import.meta.dir, "fixture"), output, workers, preset: "draft" })).toMatchObject({ frames: 60, workers });
    hashes.push(await pictureHash(output));
  }
  expect(hashes[0]).toBe(hashes[1]!);
}, 30_000);

test("a missing project stops the render", async () => {
  await expect(render({ directory: path.join(import.meta.dir, "nothing"), output: path.join(folder, "x.mp4") })).rejects.toThrow("index.html");
  rmSync(folder, { recursive: true, force: true });
}, 10_000);
