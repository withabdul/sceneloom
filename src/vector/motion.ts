import { Path2D } from "@napi-rs/canvas";
import { computeStyle } from "../css/computed.ts";
import type { Keyframe } from "../css/types.ts";
import { linesOf, pointAt } from "../geometry/path.ts";
import { animatedValues, easingOf, interpolate } from "../motion/animation.ts";
import type { VectorPart } from "./part.ts";

interface Moment {
  progress: number;
  round: number;
}

const COMMANDS = /^(animate|animatetransform|animatemotion|set)$/i;
const written = new WeakMap<VectorPart, Set<string>>();
const originals = new WeakMap<VectorPart, Map<string, string | null>>();

const seconds = (text: string | null, usual: number): number => {
  const [, amount = "", unit = "s"] = text?.trim().match(/^([+-]?[\d.]+)(ms|s|min|h)?$/) ?? [];
  if (amount) return Number(amount) * { ms: 0.001, s: 1, min: 60, h: 3600 }[unit as "s"]!;
  const clock = text?.trim().match(/^(?:(\d+):)?(\d+):([\d.]+)$/);
  return clock ? Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) : usual;
};

const momentOf = (command: VectorPart, time: number): Moment | null => {
  const read = (name: string) => command.getAttribute(name);
  const starts = (read("begin") ?? "0s").split(";").map((text) => seconds(text, NaN)).filter(Number.isFinite);
  const begin = starts.filter((start) => start <= time).at(-1);
  if (begin === undefined) return null;
  const length = seconds(read("dur"), Infinity);
  const repeats = read("repeatCount") === "indefinite" ? Infinity : Number(read("repeatCount") ?? 1);
  const total = Math.min(length * (read("repeatDur") && !read("repeatCount") ? Infinity : repeats), seconds(read("repeatDur"), Infinity));
  const elapsed = time - begin;
  if (elapsed >= total) {
    if (read("fill") !== "freeze") return null;
    const rounds = total / length;
    return Number.isInteger(rounds) ? { progress: 1, round: rounds - 1 } : { progress: rounds % 1, round: Math.floor(rounds) };
  }
  return Number.isFinite(length) ? { progress: (elapsed / length) % 1, round: Math.floor(elapsed / length) } : { progress: 0, round: 0 };
};

const add = (first: string, second: string, times = 1): string => {
  const numbers = second.match(/-?[\d.]+/g) ?? [];
  let index = 0;
  return first.replace(/-?[\d.]+/g, (value) => String(Number(value) + Number(numbers[index++] ?? 0) * times));
};

const valueAt = (command: VectorPart, base: string, { progress, round }: Moment): string => {
  const read = (name: string) => command.getAttribute(name);
  if (command.element.name === "set") return read("to") ?? base;
  const from = read("from") ?? base;
  const by = read("by");
  const stops = read("values")?.split(";").map((value) => value.trim()).filter(Boolean) ?? [from, read("to") ?? (by ? add(from, by) : from)];
  const mode = read("calcMode") ?? "linear";
  const discrete = mode === "discrete";
  const parts = Math.max(1, discrete ? stops.length : stops.length - 1);
  const times = read("keyTimes")?.split(";").map(Number) ?? stops.map((_, index) => index / parts);
  const at = Math.max(0, times.findLastIndex((stop) => stop <= progress + 1e-9));
  const next = Math.min(stops.length - 1, at + 1);
  const span = (times[next] ?? 1) - times[at]!;
  const spline = mode === "spline" ? read("keySplines")?.split(";")[at]?.trim().split(/[\s,]+/) : undefined;
  const linear = span > 0 ? (progress - times[at]!) / span : 0;
  const value = discrete ? stops[at]! : interpolate(stops[at]!, stops[next]!, spline ? easingOf(`cubic-bezier(${spline.join(",")})`)(linear) : linear);
  return read("accumulate") === "sum" && round ? add(value, stops.at(-1)!, round) : value;
};

const runCommand = (part: VectorPart, command: VectorPart, time: number): void => {
  const kind = command.element.name.toLowerCase();
  const name = kind === "animatetransform" || kind === "animatemotion" ? "transform" : command.getAttribute("attributeName");
  if (!name) return;
  const known = originals.get(part) ?? new Map<string, string | null>();
  originals.set(part, known);
  if (!known.has(name)) known.set(name, part.getAttribute(name));
  const original = known.get(name)!;
  const moment = momentOf(command, time);
  if (!moment) return original === null ? part.removeAttribute(name) : part.setAttribute(name, original);
  const sum = command.getAttribute("additive") === "sum" || kind === "animatemotion";
  const before = sum ? `${original ?? ""} ` : "";
  if (kind === "animatemotion") {
    const line = command.getAttribute("path") ?? `M${(command.getAttribute("values") ?? `${command.getAttribute("from") ?? "0,0"};${command.getAttribute("to") ?? "0,0"}`).split(";").join("L")}`;
    const points = linesOf(new Path2D(line));
    const { x, y, angle } = pointAt(points, moment.progress * (points.at(-1)?.at ?? 0));
    const turn = command.getAttribute("rotate");
    const degrees = turn?.startsWith("auto") ? (angle * 180) / Math.PI + (turn === "auto-reverse" ? 180 : 0) : Number(turn ?? 0);
    part.setAttribute("transform", `translate(${x} ${y}) rotate(${degrees}) ${original ?? ""}`);
  } else if (kind === "animatetransform") {
    const type = command.getAttribute("type") ?? "translate";
    part.setAttribute("transform", `${before}${type}(${valueAt(command, type === "scale" ? "1" : "0", moment)})`);
  } else part.setAttribute(name, valueAt(command, original ?? String(part.read(name)), moment));
};

const runStyles = (part: VectorPart, time: number, keyframes: Map<string, Keyframe[]>): void => {
  const declarations = part.animationStyles();
  const before = written.get(part);
  if (!declarations.length && !before) return;
  const values = new Map<string, string>();
  for (const spec of declarations.length ? computeStyle("g", null, declarations).animations : []) {
    const frames = keyframes.get(spec.name);
    if (frames) for (const [property, value] of animatedValues(spec, frames, time, (name) => part.settledText(name))) values.set(property, value);
  }
  for (const property of before ?? []) if (!values.has(property)) part.write(property, "");
  for (const [property, value] of values) part.write(property, value);
  written.set(part, new Set(values.keys()));
};

export const moveParts = (parts: readonly VectorPart[], time: number, keyframes: Map<string, Keyframe[]>): void => {
  for (const part of parts) {
    if (COMMANDS.test(part.element.name)) {
      const target = part.getAttribute("href") ?? part.getAttribute("xlink:href");
      const owner = target ? parts.find(({ element }) => element.attribs.id === target.slice(1)) : (part.parentNode as VectorPart | null);
      if (owner && "setAttribute" in owner && "read" in owner) runCommand(owner, part, time);
    } else runStyles(part, time, keyframes);
  }
};
