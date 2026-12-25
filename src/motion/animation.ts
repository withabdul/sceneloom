import type { AnimationSpec, Keyframe } from "../css/types.ts";
import { SceneError } from "../errors.ts";
import { parseColor, splitTop } from "../values.ts";

const NAMED: Record<string, [number, number, number, number]> = {
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};
const COLOR = /#[\da-f]{3,8}\b|(?:rgba?|hsla?|oklch|oklab)\([^)]*\)/gi;
const NUMBER_UNIT = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(px|%|deg|rad|turn|rem|em|vw|vh)?/gi;
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;

const bezier = ([x1, y1, x2, y2]: number[]) => (progress: number): number => {
  if (progress <= 0 || progress >= 1) return Math.max(0, Math.min(1, progress));
  const curve = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 40; step++) {
    const middle = (low + high) / 2;
    if (curve(x1!, x2!, middle) < progress) low = middle;
    else high = middle;
  }
  return curve(y1!, y2!, (low + high) / 2);
};

const piecewise = (text: string): ((progress: number) => number) => {
  const stops = splitTop(text, ",").flatMap((part) => {
    const [value, ...places] = part.trim().split(/\s+/);
    return (places.length ? places : [null]).map((place) => ({ value: Number(value), at: place === null ? null : parseFloat(place) / 100 }));
  });
  stops[0]!.at ??= 0;
  stops.at(-1)!.at ??= 1;
  stops.forEach((stop, index) => {
    if (stop.at !== null) return;
    const after = stops.findIndex((other, at) => at > index && other.at !== null);
    stop.at = stops[index - 1]!.at! + (stops[after]!.at! - stops[index - 1]!.at!) / (after - index + 1);
  });
  return (progress) => {
    const next = Math.max(1, stops.findIndex(({ at }) => at! >= progress));
    const [from, to] = [stops[next - 1]!, stops[next] ?? stops.at(-1)!];
    return from.value + (to.value - from.value) * (to.at! > from.at! ? (progress - from.at!) / (to.at! - from.at!) : 1);
  };
};

export const easingOf = (text: string): ((progress: number) => number) => {
  if (text === "linear") return (progress) => progress;
  if (text === "step-start") return () => 1;
  if (text === "step-end") return (progress) => (progress >= 1 ? 1 : 0);
  const steps = text.match(/^steps\(\s*(\d+)\s*(?:,\s*([\w-]+))?\)$/);
  if (steps) {
    const count = Number(steps[1]);
    const start = /start/.test(steps[2] ?? "") ? 1 : 0;
    return (progress) => Math.min(1, (Math.floor(progress * count + 1e-9) + (progress >= 1 ? 0 : start)) / count);
  }
  const listed = text.match(/^linear\((.*)\)$/);
  if (listed) return piecewise(listed[1]!);
  const custom = text.match(/^cubic-bezier\((.*)\)$/);
  return bezier(custom ? custom[1]!.split(",").map(Number) : NAMED[text]!);
};

const identityOf = (text: string): string =>
  text.replace(/([\w-]+)\(([^)]*)\)/g, (_, name: string, args: string) => {
    const unit = /^(scale|brightness|contrast|saturate|opacity)/.test(name) ? "1" : "0";
    return `${name}(${args.replace(COLOR, "rgba(0,0,0,0)").replace(NUMBER, unit)})`;
  });

const withRgb = (text: string): string => text.replace(COLOR, (match) => {
  const color = parseColor(match);
  return color ? `rgba(${color.join(",")})` : match;
});

const padFunctions = (shorter: string, longer: string): string => {
  const [short, long] = [splitTop(shorter, " "), splitTop(longer, " ")];
  const nameOf = (call: string | undefined) => call?.match(/^([\w-]+)\(/)?.[1];
  const matches = long.length > short.length && short.every((call, index) => nameOf(call) && nameOf(call) === nameOf(long[index]));
  return matches ? [...short, ...long.slice(short.length).map(identityOf)].join(" ") : shorter;
};

export const interpolate = (first: string, last: string, progress: number): string => {
  if (progress <= 0) return first;
  if (progress >= 1) return last;
  const from = padFunctions(first, last);
  const to = padFunctions(last, first);
  const start = withRgb(from === "none" ? identityOf(to) : from);
  const end = withRgb(to === "none" ? identityOf(from) : to);
  const a = start.match(NUMBER) ?? [];
  const b = end.match(NUMBER) ?? [];
  const shape = (text: string) => text.replace(NUMBER, "").replace(/px|%|deg|rad|turn|rem|em|vw|vh|\s/g, "");
  if (a.length !== b.length || shape(start) !== shape(end)) {
    if (/(translate|rotate|scale|skew)/.test(from + to)) throw new SceneError("css", `cannot animate from "${from}" to "${to}"; use the same transform functions in every keyframe`);
    return progress < 0.5 ? from : to;
  }
  const units = (text: string) => [...text.matchAll(NUMBER_UNIT)].map((match) => match[1] ?? "");
  const startUnits = units(start);
  let index = 0;
  return end.replace(NUMBER_UNIT, (_, unit: string) => {
    const other = startUnits[index] ?? "";
    const [from, to] = [Number(a[index]), Number(b[index])];
    index++;
    const value = Number((from + (to - from) * progress).toFixed(5));
    if (!unit || !other || unit === other) return `${value}${unit || other}`;
    return `calc(${from * (1 - progress)}${other} + ${to * progress}${unit})`;
  });
};

export const animatedValues = (spec: AnimationSpec, frames: Keyframe[], time: number, base: (property: string) => string): Map<string, string> => {
  const values = new Map<string, string>();
  const elapsed = time - spec.delay;
  const total = spec.duration * spec.iterations;
  if (elapsed < 0 && !/backwards|both/.test(spec.fill)) return values;
  if (elapsed >= total && !/forwards|both/.test(spec.fill)) return values;
  const position = spec.duration ? Math.max(0, Math.min(elapsed, total)) / spec.duration : elapsed < 0 ? 0 : spec.iterations;
  const ended = elapsed >= total && Number.isInteger(position) && position > 0;
  const iteration = ended ? position - 1 : Math.floor(position);
  const within = ended ? 1 : position - iteration;
  const odd = iteration % 2 === 1;
  const backwards = spec.direction === "reverse" || (spec.direction === "alternate" && odd) || (spec.direction === "alternate-reverse" && !odd);
  const progress = easingOf(spec.overall ?? "linear")(backwards ? 1 - within : within);

  const properties = new Set(frames.flatMap((frame) => [...frame.values.keys()]));
  properties.delete("animation-timing-function");
  for (const property of properties) {
    const stops = frames.filter((frame) => frame.values.has(property)).map((frame) => ({ offset: frame.offset, value: frame.values.get(property)!, easing: frame.values.get("animation-timing-function") ?? spec.easing }));
    if (stops[0]!.offset > 0) stops.unshift({ offset: 0, value: base(property), easing: spec.easing });
    if (stops.at(-1)!.offset < 1) stops.push({ offset: 1, value: base(property), easing: spec.easing });
    const next = Math.max(1, stops.findIndex((stop) => stop.offset >= progress));
    const from = stops[next - 1]!;
    const to = stops[next] ?? from;
    const span = to.offset - from.offset;
    values.set(property, interpolate(from.value, to.value, span ? easingOf(from.easing)((progress - from.offset) / span) : 1));
  }
  return values;
};
