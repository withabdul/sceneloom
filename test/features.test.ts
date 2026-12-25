import { GlobalFonts } from "@napi-rs/canvas";
import { beforeAll, expect, test } from "bun:test";
import path from "node:path";
import { StageNode, walk } from "../src/dom/node.ts";
import { missingFonts } from "../src/fonts/fonts.ts";
import { readProject } from "../src/project.ts";
import { openStage, type Stage } from "../src/stage.ts";

let stage: Stage;
const nodes = new Map<string, StageNode>();
const box = (id: string) => nodes.get(id)!.box;
const pixel = (x: number, y: number): number[] => [...stage.canvas.getContext("2d").getImageData(x, y, 1, 1).data.slice(0, 3)];

beforeAll(async () => {
  const project = readProject(path.join(import.meta.dir, "features"));
  stage = await openStage(project);
  walk(project.root, (node) => nodes.set(node.id, node));
  await stage.draw(1);
});

test("flex row spreads and centres items", () => {
  expect(box("middle")).toEqual({ x: 130, y: 20, width: 40, height: 20 });
  expect(box("last").x).toBe(260);
});

test("flex-grow shares the free space after the gap", () => {
  expect(box("double").width).toBeCloseTo((290 * 2) / 3, 1);
});

test("flex column centres text inside a border", () => {
  const { x, width } = box("label");
  expect(x + width / 2).toBeCloseTo(60, 0);
});

test("grid uses fractions, spans, and implicit rows", () => {
  expect(box("wide").width).toBeCloseTo(105, 1);
  expect(box("fourth")).toMatchObject({ x: 0, y: 35 });
});

test("img follows object-fit, border-radius, and its own ratio", () => {
  expect(pixel(360, 70)).toEqual([255, 0, 0]);
  expect(pixel(420, 70)).toEqual([0, 255, 0]);
  expect(pixel(342, 22)).toEqual([255, 255, 255]);
  expect(pixel(510, 30)).toEqual([204, 204, 204]);
  expect(box("vector").height).toBe(100);
  expect(pixel(630, 70)).toEqual([0, 0, 255]);
});

test("inline svg uses currentColor", () => {
  expect(pixel(765, 40)).toEqual([255, 0, 255]);
});

test("gradients interpolate", () => {
  expect(pixel(440, 170)[0]).toBeWithin(120, 136);
  expect(pixel(610, 170)).toEqual([255, 255, 0]);
  expect(pixel(565, 145)).toEqual([0, 51, 0]);
});

test("transform uses percent, rotation, and origin", () => {
  expect(pixel(310, 300)).toEqual([170, 0, 170]);
  expect(pixel(330, 250)).toEqual([255, 255, 255]);
});

test("box shadow falls outside and inside", () => {
  expect(pixel(730, 195)[0]).toBeLessThan(200);
  expect(pixel(701, 170)).toEqual([255, 0, 0]);
  expect(pixel(730, 170)).toEqual([255, 255, 255]);
});

test("borders keep a colour for each side", () => {
  expect(pixel(585, 260)).toEqual([255, 0, 0]);
  expect(pixel(640, 295)).toEqual([0, 0, 255]);
  expect(pixel(640, 260)).toEqual([255, 255, 255]);
});

test("clip-path and mix-blend-mode apply", () => {
  expect(pixel(462, 242)).toEqual([255, 255, 255]);
  expect(pixel(500, 280)).toEqual([17, 0, 0]);
});

test("keyframes follow time with delay and fill", async () => {
  await stage.draw(0.2);
  expect(pixel(25, 340)).toEqual([0, 136, 255]);
  await stage.draw(1);
  expect(pixel(25, 340)).toEqual([255, 255, 255]);
  expect(pixel(75, 340)).toEqual([128, 136, 128]);
  await stage.draw(1.9);
  expect(pixel(125, 340)).toEqual([255, 136, 0]);
});

test("GSAP mixes percent and pixels", async () => {
  await stage.draw(0.5);
  expect(nodes.get("percent")!.x).toBe("-50%");
  expect(box("stretch").width).toBe(200);
  await stage.draw(1);
  expect(box("stretch").width).toBe(400);
});

test("GSAP moves elements and plain objects by plain numbers", async () => {
  await stage.draw(0.5);
  const mover = nodes.get("mover")!;
  expect(mover.x).toBe(50);
  expect(mover.y).toBe(10);
  expect(mover.rotation).toBe(45);
  expect(mover.box.x).toBe(300);
  expect(Number(mover.dataset.plain)).toBe(5);
});

test("GSAP animates shapes inside an svg", async () => {
  await stage.draw(1);
  expect(pixel(720, 550)).toEqual([0, 0, 170]);
  expect(pixel(680, 550)).toEqual([255, 255, 255]);
  await stage.draw(0.5);
  expect(pixel(690, 590)).toEqual([0, 170, 0]);
  expect(pixel(740, 590)).toEqual([255, 255, 255]);
});

test("white-space: pre keeps spaces and lines", () => {
  const { runs } = nodes.get("kept")!;
  expect(runs.map(({ text }) => text)).toEqual(["a  b", "c"]);
});

test("scripts create elements with classes and variables", () => {
  expect(pixel(770, 570)).toEqual([0, 255, 255]);
});

test("missing fonts are listed", () => {
  const project = readProject(path.join(import.meta.dir, "features"));
  project.families = [GlobalFonts.families[0]!.family, "No Such Font"];
  expect(missingFonts(project)).toEqual(["No Such Font"]);
});
