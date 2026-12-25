export interface LanePoint {
  t: number;
  v: number;
  curve?: number;
  viaX?: number;
  viaY?: number;
}

export type Rate = number | LanePoint[];

const STEPS = 48;

const inside = (value: number): number => Math.min(0.999, Math.max(0.001, value));

const shapeThrough = (x: number, viaX: number, viaY: number): number => {
  const pull = (via: number) => (via > 0.5 ? (via - 0.5) / (0.999 - via) : via < 0.5 ? (0.5 - via) / (via - 0.001) : 0);
  const weight = Math.min(1e6, Math.max(1, pull(viaX), pull(viaY)));
  const controlX = viaX + (viaX - 0.5) / weight;
  const controlY = viaY + (viaY - 0.5) / weight;
  const spread = 2 - 2 * weight;
  const a = x * spread - 1 + 2 * weight * controlX;
  const b = -x * spread - 2 * weight * controlX;
  const root = Math.sqrt(Math.max(0, b * b - 4 * a * x));
  const answers = Math.abs(a) < 1e-12 ? [Math.abs(b) < 1e-12 ? x : -x / b] : [(-b + root) / (2 * a), (-b - root) / (2 * a)];
  const t = Math.min(1, Math.max(0, answers.find((value) => value >= -1e-9 && value <= 1 + 1e-9) ?? x));
  const rest = 1 - t;
  const bottom = rest * rest + 2 * weight * t * rest + t * t;
  return bottom > 0 ? (2 * weight * controlY * t * rest + t * t) / bottom : x;
};

const shape = (x: number, { curve, viaX, viaY }: LanePoint): number => {
  if (viaX !== undefined && viaY !== undefined && Math.abs(inside(viaX) - inside(viaY)) >= 1e-6) return shapeThrough(x, inside(viaX), inside(viaY));
  return curve ? x ** (2 ** (2 * curve)) : x;
};

export const laneOf = (text: string | undefined, target: string): LanePoint[] | null => {
  if (!text) return null;
  const { lanes = [] } = JSON.parse(text) as { lanes?: { target: string; points: LanePoint[] }[] };
  const points = lanes.find((lane) => lane.target === target)?.points;
  return points?.length ? [...points].sort((a, b) => a.t - b.t) : null;
};

export const laneValue = (points: LanePoint[], time: number, scale: "linear" | "log" = "linear"): number => {
  const next = points.findIndex(({ t }) => t > time);
  if (next === 0) return points[0]!.v;
  if (next < 0) return points.at(-1)!.v;
  const [from, to] = [points[next - 1]!, points[next]!];
  const share = shape((time - from.t) / (to.t - from.t), from);
  return scale === "log" && from.v > 0 && to.v > 0 ? from.v * (to.v / from.v) ** share : from.v + (to.v - from.v) * share;
};

export const laneSteps = (points: LanePoint[]): number[] => {
  const times = [0];
  points.forEach(({ t }, index) => {
    const from = Math.max(0, points[index - 1]?.t ?? t);
    for (let step = 1; step <= STEPS; step++) {
      const time = from + ((t - (points[index - 1]?.t ?? t)) * step) / STEPS;
      if (time > times.at(-1)!) times.push(time);
    }
  });
  return times;
};

const travelled = new WeakMap<LanePoint[], { times: number[]; sources: number[] }>();

const travelOf = (points: LanePoint[]) => {
  const known = travelled.get(points);
  if (known) return known;
  const times = laneSteps(points);
  const sources = [0];
  for (let index = 1; index < times.length; index++) {
    const mean = (laneValue(points, times[index - 1]!, "log") + laneValue(points, times[index]!, "log")) / 2;
    sources.push(sources[index - 1]! + mean * (times[index]! - times[index - 1]!));
  }
  const travel = { times, sources };
  travelled.set(points, travel);
  return travel;
};

const follow = (from: number[], to: number[], value: number, before: number, after: number): number => {
  if (value <= 0) return value * before;
  if (value >= from.at(-1)!) return to.at(-1)! + (value - from.at(-1)!) * after;
  const next = from.findIndex((entry) => entry > value);
  return to[next - 1]! + ((to[next]! - to[next - 1]!) * (value - from[next - 1]!)) / (from[next]! - from[next - 1]!);
};

export const sourceTimeAt = (rate: Rate, time: number): number => {
  if (typeof rate === "number") return time * rate;
  const { times, sources } = travelOf(rate);
  return follow(times, sources, time, rate[0]!.v, rate.at(-1)!.v);
};

export const timeAtSource = (rate: Rate, source: number): number => {
  if (typeof rate === "number") return source / rate;
  const { times, sources } = travelOf(rate);
  return follow(sources, times, source, 1 / rate[0]!.v, 1 / rate.at(-1)!.v);
};
