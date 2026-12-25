import type { CanvasGradient, SKRSContext2D } from "@napi-rs/canvas";
import { StageNode } from "../dom/node.ts";
import { positionIn } from "../layout/position.ts";
import { canvasColor, parseAngle, parseCall, parseColor, parseLength, resolve, type Rgba, splitTop, viewport } from "../values.ts";
import type { Rect } from "./shapes.ts";

interface Stop {
  color: string;
  at: number | null;
}

const stopsOf = (parts: string[], length: number, angular: boolean, node: StageNode, fail: () => never): [number, string][] => {
  const stops = parts.flatMap((part): Stop[] => {
    const words = splitTop(part, " ");
    const color = words[0]!;
    const positions = words.slice(1).map((word) => {
      if (angular && !word.endsWith("%")) return parseAngle(word, fail) / 360;
      return resolve(parseLength(word, { fontSize: node.css.fontSize, viewport }, fail), length) / (length || 1);
    });
    return positions.length ? positions.map((at) => ({ color, at })) : [{ color, at: null }];
  });
  if (stops.length < 2) fail();
  stops[0]!.at ??= 0;
  stops.at(-1)!.at ??= 1;
  let highest = 0;
  for (const stop of stops) if (stop.at !== null) highest = stop.at = Math.max(highest, stop.at);
  for (let index = 0; index < stops.length; index++) {
    if (stops[index]!.at !== null) continue;
    const next = stops.findIndex((stop, at) => at > index && stop.at !== null);
    const before = stops[index - 1]!.at!;
    stops[index]!.at = before + (stops[next]!.at! - before) / (next - index + 1);
  }
  const colors = stops.map(({ color }) => (/^currentcolor$/i.test(color) ? node.css.color : color));
  const css = (rgba: Rgba, alpha: number) => `rgba(${rgba.slice(0, 3).map((channel) => Math.round(channel)).join(",")},${alpha})`;
  return stops.flatMap(({ at }, index): [number, string][] => {
    const color = parseColor(colors[index]!);
    if (!color || color[3]) return [[at!, canvasColor(colors[index]!)]];
    const neighbours = [colors[index - 1], colors[index + 1]].filter((name) => name !== undefined).map((name) => parseColor(name));
    return neighbours.map((neighbour) => [at!, css(neighbour ?? color, 0)]);
  });
};

const blendAt = ([fromAt, from]: [number, string], [toAt, to]: [number, string], at: number): string => {
  const [a, b] = [parseColor(from), parseColor(to)];
  if (!a || !b || toAt === fromAt) return to;
  const share = (at - fromAt) / (toAt - fromAt);
  const mixed = a.map((value, index) => value + (b[index]! - value) * share);
  return `rgba(${mixed.slice(0, 3).map(Math.round).join(",")},${mixed[3]})`;
};

const withinTurn = (stops: [number, string][], end = 1): [number, string][] => {
  if (stops[0]![0] >= 0 && stops.at(-1)![0] <= end) return stops;
  const result: [number, string][] = [];
  stops.forEach((stop, index) => {
    const previous = stops[index - 1];
    if (previous) for (const edge of [0, end]) if (previous[0] < edge && stop[0] > edge) result.push([edge, blendAt(previous, stop, edge)]);
    if (stop[0] >= 0 && stop[0] <= end) result.push(stop);
  });
  return result.length ? result.sort((a, b) => a[0] - b[0]) : [[0, stops.at(-1)![1]]];
};

const repeated = (stops: [number, string][]): [number, string][] => {
  const first = stops[0]![0];
  const period = stops.at(-1)![0] - first;
  if (period <= 1 / 4000) return stops;
  const result: [number, string][] = [];
  for (let turn = -Math.ceil(first / period); first + turn * period < 1; turn++) for (const [at, color] of stops) result.push([at + turn * period, color]);
  return withinTurn(result);
};

export const fillGradient = (context: SKRSContext2D, text: string, area: Rect, node: StageNode): void => {
  const fail = () => node.fail(`unsupported background "${text}"`);
  const call = parseCall(text) ?? fail();
  const repeating = call.name.startsWith("repeating-");
  call.name = call.name.replace(/^repeating-/, "");
  const parts = splitTop(call.args, ",");
  if (!/^(#|rgb|hsl|okl|color)/i.test(parts[0]!)) parts[0] = parts[0]!.replace(/\s*\bin\s+(oklab|oklch|srgb|srgb-linear|lab|lch|hsl)(\s+(shorter|longer)\s+hue)?\s*/, " ").trim();
  if (!parts[0]) parts.shift();
  const { x, y, width, height } = area;
  const paint = (create: (from: number, to: number) => CanvasGradient, given: [number, string][]) => {
    const stops = repeating ? repeated(given) : given;
    const from = Math.min(0, stops[0]![0]);
    const to = Math.max(1, stops.at(-1)![0]);
    const gradient = create(from, to);
    for (const [at, color] of stops) gradient.addColorStop(Math.min(1, Math.max(0, (at - from) / (to - from))), color);
    context.fillStyle = gradient;
  };
  const isColorStop = (part: string) => /^(#|rgb|hsl|okl|color|transparent|currentcolor)/i.test(part) || (/^[a-z]+(\s|$)/i.test(part) && !/^(to|from|at|circle|ellipse|closest|farthest)\b/.test(part));

  if (call.name === "linear-gradient") {
    const direction = isColorStop(parts[0]!) ? "180deg" : parts.shift()!;
    let angle: number;
    if (direction.startsWith("to ")) {
      const vertical = direction.includes("top") ? -1 : direction.includes("bottom") ? 1 : 0;
      const horizontal = direction.includes("left") ? -1 : direction.includes("right") ? 1 : 0;
      angle = vertical && horizontal ? Math.atan2(horizontal * height, -vertical * width) : Math.atan2(horizontal, -vertical);
    } else angle = (parseAngle(direction, fail) * Math.PI) / 180;
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    const length = Math.abs(width * sin) + Math.abs(height * cos);
    const [centerX, centerY] = [x + width / 2, y + height / 2];
    const along = (at: number): [number, number] => (at === 0 ? [centerX - (sin * length) / 2, centerY + (cos * length) / 2] : at === 1 ? [centerX + (sin * length) / 2, centerY - (cos * length) / 2] : [centerX + sin * length * (at - 0.5), centerY - cos * length * (at - 0.5)]);
    paint((from, to) => context.createLinearGradient(...along(from), ...along(to)), stopsOf(parts, length, false, node, fail));
    context.fillRect(x, y, width, height);
    return;
  }

  const shape = isColorStop(parts[0]!) ? "" : parts.shift()!;
  const [before = "", at = "center"] = shape.split(/\bat\s+/);
  const center = positionIn(at.trim(), area, { width: 0, height: 0 }, node);
  if (call.name === "conic-gradient") {
    const from = before.match(/from\s+(\S+)/)?.[1];
    paint(() => context.createConicGradient(((from ? parseAngle(from, fail) : 0) * Math.PI) / 180 - Math.PI / 2, x + center.x, y + center.y), withinTurn(stopsOf(parts, 1, true, node, fail)));
    context.fillRect(x, y, width, height);
    return;
  }
  if (call.name !== "radial-gradient") fail();
  const words = splitTop(before, " ");
  const extent = words.find((word) => /^(closest|farthest)-/.test(word)) ?? "farthest-corner";
  const sizes = words.filter((word) => /^[\d.]/.test(word));
  const pick = extent.startsWith("closest") ? Math.min : Math.max;
  const sideX = pick(Math.abs(center.x), Math.abs(width - center.x));
  const sideY = pick(Math.abs(center.y), Math.abs(height - center.y));
  const circle = words.includes("circle") || (sizes.length === 1 && !words.includes("ellipse"));
  let radiusX: number;
  let radiusY: number;
  if (sizes.length) {
    const read = (word: string, base: number) => resolve(parseLength(word, { fontSize: node.css.fontSize, viewport }, fail), base);
    radiusX = read(sizes[0]!, width);
    radiusY = sizes[1] ? read(sizes[1], height) : radiusX;
  } else if (circle) radiusX = radiusY = extent.endsWith("side") ? pick(sideX, sideY) : Math.hypot(sideX, sideY);
  else [radiusX, radiusY] = extent.endsWith("side") ? [sideX, sideY] : [sideX * Math.SQRT2, sideY * Math.SQRT2];
  radiusX = Math.max(radiusX, 0.01);
  radiusY = Math.max(radiusY, 0.01);
  const ratio = radiusY / radiusX;
  context.save();
  context.beginPath();
  context.rect(x, y, width, height);
  context.clip();
  context.translate(x + center.x, y + center.y);
  context.scale(1, ratio);
  paint((_, to) => context.createRadialGradient(0, 0, 0, 0, 0, radiusX * to), withinTurn(stopsOf(parts, radiusX, false, node, fail), Infinity));
  context.fillRect(-center.x, -center.y / ratio, width, height / ratio);
  context.restore();
};
