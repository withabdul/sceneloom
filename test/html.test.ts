import { afterAll, beforeAll, expect, test } from "bun:test";
import path from "node:path";
import { parseStyleSheet } from "../src/css/sheet.ts";
import type { StageNode } from "../src/dom/node.ts";
import { PageRequest } from "../src/page/request.ts";
import { readProject } from "../src/project.ts";
import { openStage, type Stage } from "../src/stage.ts";
import { attachRoot, parseVectors, partsIn } from "../src/vector/tree.ts";

let stage: Stage;
const nodes = new Map<string, StageNode>();
const box = (id: string) => nodes.get(id)!.box;
const pixel = (x: number, y: number): number[] => [...stage.canvas.getContext("2d").getImageData(x, y, 1, 1).data.slice(0, 3)];
const RED = [255, 0, 0];
const WHITE = [255, 255, 255];

beforeAll(async () => {
  const project = readProject(path.join(import.meta.dir, "html"));
  stage = await openStage(project);
  const collect = (node: StageNode): void => {
    if (node.id) nodes.set(node.id, node);
    node.nodes.forEach(collect);
  };
  collect(project.root);
  await stage.draw(1);
});
afterAll(() => stage.close());

test("table cells share columns and span them", () => {
  expect([box("a").width, box("b").x, box("wide").width, box("table").height]).toEqual([40, 40, 100, 50]);
});

test("text flows beside a float and then below it", () => {
  const { runs } = nodes.get("beside")!;
  expect([runs[0]!.x, runs[1]!.x, runs[2]!.x]).toEqual([50, 50, 0]);
});

test("columns share the content", () => {
  expect([box("first").x, box("second").x, box("second").y, box("columns").height]).toEqual([0, 110, 0, 40]);
});

test("vertical text is taller than wide", () => {
  expect(box("vertical").width).toBe(20);
  expect(box("vertical").height).toBeGreaterThan(80);
});

test("list items have a bullet before the text", () => {
  const left = Array.from({ length: 38 }, (_, x) => Array.from({ length: 40 }, (_, y) => pixel(x, 100 + y))).flat();
  expect(left.some(([red, green]) => red === 255 && green === 0)).toBe(true);
});

test("a progress bar shows its value", () => {
  expect([pixel(225, 110), pixel(275, 110)]).toEqual([[0, 117, 255], [239, 239, 239]]);
});

test("SMIL and CSS animations move shapes inside an svg", async () => {
  await stage.draw(1);
  expect([pixel(10, 220), pixel(60, 220), pixel(210, 220), pixel(260, 220)]).toEqual([WHITE, RED, WHITE, [0, 0, 255]]);
  await stage.draw(0);
  expect([pixel(10, 220), pixel(60, 220), pixel(210, 220)]).toEqual([RED, WHITE, [0, 0, 255]]);
});

test("a registered custom property animates", async () => {
  await stage.draw(1);
  expect([pixel(500, 250), pixel(440, 250)]).toEqual([[0, 255, 0], [0, 0, 0]]);
});

test("svg markers, text opacity, and paint order are drawn", async () => {
  await stage.draw(1);
  expect([pixel(610, 220), pixel(570, 222), pixel(565, 250), pixel(700, 235), pixel(700, 224)]).toEqual([[0, 255, 0], WHITE, WHITE, [255, 255, 0], [0, 0, 255]]);
});

test("a page can read a local file at once", () => {
  const request = new PageRequest();
  request.open("GET", "./index.html", false);
  PageRequest.readNow = () => new TextEncoder().encode("isi");
  request.send();
  expect([request.status, request.responseText]).toEqual([200, "isi"]);
});

test("removing a class inside an svg removes its style", () => {
  const root = parseVectors('<svg><g class="on"><path/></g></svg>')!;
  const rules = parseStyleSheet(".on path { fill: red }", "test", 0).rules;
  attachRoot(root.element, { source: "test", sheet: { rules, variables: new Map() }, textStyle: () => ({ family: "Inter", weight: "400", style: "normal", spacing: 0 }), changed() {}, facade: () => null, place: () => [1, 0, 0, 1, 0, 0] });
  const [group, shape] = partsIn(root.element);
  expect(shape!.effective().get("fill")).toBe("red");
  group!.removeAttribute("class");
  expect(shape!.effective().get("fill")).toBeUndefined();
});
