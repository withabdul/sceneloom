import { Path2D, type SKRSContext2D } from "@napi-rs/canvas";
import { StageNode } from "../dom/node.ts";
import { multiply } from "../geometry/matrix.ts";
import { positionIn } from "../layout/position.ts";
import { notice } from "../notices.ts";
import { parseCall, parseLength, resolve, splitTop, viewport } from "../values.ts";
import { VectorPart } from "../vector/part.ts";

export const clipTo = (context: SKRSContext2D, node: StageNode, text: string): void => {
  const { box, css } = node;
  const fail = () => node.fail(`unsupported clip-path "${text}"`);
  const shape = text.replace(/\s*\b(border|padding|content|margin|view|fill|stroke)-box\b\s*/g, "");
  if (!shape) return;
  const call = parseCall(shape) ?? fail();
  if (call.name === "url") {
    const found = document.getElementById(call.args.replace(/["'#]/g, "")) as unknown;
    if (!(found instanceof VectorPart)) return notice(`${node.source}: clip-path not found: ${text}`);
    const relative = found.getAttribute("clipPathUnits") === "objectBoundingBox";
    const outline = new Path2D();
    for (const part of found.querySelectorAll("*")) {
      const path = part.path();
      if (!path) continue;
      const [a, b, c, d, e, f] = relative ? multiply([box.width, 0, 0, box.height, 0, 0], part.matrix()) : part.matrix();
      outline.addPath(path, { a, b, c, d, e, f } as DOMMatrix);
    }
    return context.clip(outline);
  }
  const read = (word: string, base: number) => (/^-?[\d.]+(e-?\d+)?$/.test(word) ? Number(word) : resolve(parseLength(word, { fontSize: css.fontSize, viewport }, fail), base));
  if (call.name === "path") return context.clip(new Path2D(call.args.replace(/^["']|["']$/g, "")));
  context.beginPath();
  if (call.name === "inset") {
    const [offsets = "", round] = call.args.split(/\s*\bround\s+/);
    const [top = "0", right = top, bottom = top, left = right] = splitTop(offsets, " ");
    const [x, y] = [read(left, box.width), read(top, box.height)];
    const width = Math.max(0, box.width - x - read(right, box.width));
    const height = Math.max(0, box.height - y - read(bottom, box.height));
    context.roundRect(x, y, width, height, round ? splitTop(round, " ").map((word) => read(word, Math.min(width, height))) : 0);
  } else if (call.name === "polygon") {
    for (const point of splitTop(call.args.replace(/^(nonzero|evenodd)\s*,/, ""), ",")) {
      const [x = "0", y = "0"] = splitTop(point, " ");
      context.lineTo(read(x, box.width), read(y, box.height));
    }
    context.closePath();
  } else if (call.name === "circle" || call.name === "ellipse") {
    const [sizes = "", at = "center"] = call.args.split(/\s*\bat\s+/);
    const center = positionIn(at, box, { width: 0, height: 0 }, node);
    const [first, second = first] = splitTop(sizes, " ");
    const closest = Math.min(center.x, center.y, box.width - center.x, box.height - center.y);
    const farthest = Math.max(center.x, center.y, box.width - center.x, box.height - center.y);
    const radius = (word: string | undefined, base: number) => Math.max(0, !word || word === "closest-side" ? closest : word === "farthest-side" ? farthest : read(word, base));
    const diagonal = Math.hypot(box.width, box.height) / Math.SQRT2;
    const circle = call.name === "circle";
    context.ellipse(center.x, center.y, radius(first, circle ? diagonal : box.width), radius(circle ? first : second, circle ? diagonal : box.height), 0, 0, Math.PI * 2);
  } else fail();
  context.clip();
};
