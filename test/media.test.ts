import { afterAll, beforeAll, expect, test } from "bun:test";
import path from "node:path";
import { StageNode, walk } from "../src/dom/node.ts";
import { audioArguments } from "../src/media/encoder.ts";
import { type Project, readProject } from "../src/project.ts";
import { openStage, type Stage } from "../src/stage.ts";

let project: Project;
let stage: Stage;
const nodes = new Map<string, StageNode>();
const pixel = (x: number, y: number): number[] => [...stage.canvas.getContext("2d").getImageData(x, y, 1, 1).data.slice(0, 3)];
const near = (actual: number[], wanted: number[]) => actual.forEach((value, index) => expect(Math.abs(value - wanted[index]!)).toBeLessThan(6));

beforeAll(async () => {
  project = readProject(path.join(import.meta.dir, "media"));
  stage = await openStage(project);
  walk(project.root, (node) => nodes.set(node.id, node));
});
afterAll(() => stage.close());

test("video frames change exactly on time, forwards and backwards", async () => {
  for (const [time, color] of [[14 / 30, [255, 0, 0]], [15 / 30, [0, 255, 0]], [29 / 30, [0, 255, 0]], [1, [0, 0, 255]], [0.2, [255, 0, 0]]] as const) {
    await stage.draw(time);
    near(pixel(100, 50), [...color]);
  }
});

test("a video disappears after its own length", async () => {
  await stage.draw(1.6);
  near(pixel(100, 50), [255, 255, 255]);
});

test("data-media-start trims a video and its default fit is contain", async () => {
  await stage.draw(1.1);
  near(pixel(300, 50), [0, 255, 0]);
  near(pixel(204, 50), [255, 255, 255]);
});

test("only the video with sound adds audio", () => {
  expect(project.audio).toMatchObject([{ start: 1, duration: 1, offset: 0.5 }]);
});

test("audio speed and loops reach ffmpeg", () => {
  const command = audioArguments([{ ...project.audio[0]!, rate: 0.25, loop: true }], 0, 2, "draft").join(" ");
  expect(command).toContain("atrim=0.5:0.75");
  expect(command).toContain("atempo=0.5,atempo=0.5");
  expect(command).toContain("-stream_loop -1");
});

test("Lottie follows time inside its container and loops", async () => {
  await stage.draw(0.5);
  near(pixel(450, 50), [255, 0, 0]);
  near(pixel(425, 50), [255, 255, 255]);
  await stage.draw(1.5);
  near(pixel(450, 50), [255, 0, 0]);
});

test("::before and ::after add styled content without entering the DOM", async () => {
  await stage.draw(0);
  const quote = nodes.get("quote")!;
  expect(quote.before!.css.content).toBe("“Ibu ");
  expect(quote.textContent).toBe("pulang");
  expect(quote.children).toHaveLength(0);
  expect(quote.after!.box).toMatchObject({ height: 6, width: quote.box.width });
  near(pixel(60, 160), [0, 170, 0]);
});

test("SplitText makes lines, words, and characters", () => {
  expect((globalThis as unknown as { splitCounts: number[] }).splitCounts).toEqual([3, 4, 16]);
  expect(nodes.get("split")!.textContent.replace(/\s+/g, " ").trim()).toBe("satu dua tiga empat");
});

test("GSAP plugins animate", async () => {
  await stage.draw(0.5);
  expect(nodes.get("typed")!.textContent).toBe("halo ");
  near(pixel(280, 130), [0, 170, 0]);
  near(pixel(330, 130), [255, 255, 255]);
  near(pixel(280, 180), [170, 0, 0]);
  expect(Number(nodes.get("runner")!.x)).toBeCloseTo(100, 0);
  expect(Number(nodes.get("ball")!.x)).toBeCloseTo(50, 0);
  expect(Number(nodes.get("eased")!.x)).toBeCloseTo(50, 0);
});
