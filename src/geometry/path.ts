import type { Path2D } from "@napi-rs/canvas";

interface PathPoint {
  x: number;
  y: number;
  at: number;
  jump: boolean;
}

export const numbersIn = (text: string | undefined): number[] => (text?.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number);

const segments = (path: Path2D): { command: string; values: number[] }[] =>
  [...path.toSVGString().matchAll(/([MLHVQCZ])([^MLHVQCZ]*)/gi)].map((match) => ({ command: match[1]!.toUpperCase(), values: numbersIn(match[2]) }));

export const linesOf = (path: Path2D): PathPoint[] => {
  const points: PathPoint[] = [];
  let [x, y, startX, startY, total] = [0, 0, 0, 0, 0];
  const move = (nextX: number, nextY: number) => {
    total += Math.hypot(nextX - x, nextY - y);
    [x, y] = [nextX, nextY];
    points.push({ x, y, at: total, jump: false });
  };
  for (const { command, values: v } of segments(path)) {
    if (command === "M") {
      [x, y, startX, startY] = [v[0]!, v[1]!, v[0]!, v[1]!];
      points.push({ x, y, at: total, jump: true });
    } else if (command === "Z") move(startX, startY);
    else if (command === "H") move(v[0]!, y);
    else if (command === "V") move(x, v[0]!);
    else {
      const curve = [x, y, ...v];
      for (let step = 1; step <= 64; step++) {
        let level = curve;
        while (level.length > 2) level = level.slice(0, -2).map((value, index) => value + (level[index + 2]! - value) * (step / 64));
        move(level[0]!, level[1]!);
      }
    }
  }
  return points;
};

export const pointAt = (points: PathPoint[], distance: number): { x: number; y: number; angle: number } => {
  const target = Math.max(0, Math.min(distance, points.at(-1)?.at ?? 0));
  const index = Math.max(0, points.findIndex((point) => !point.jump && point.at >= target));
  const end = points[index] ?? { x: 0, y: 0, at: 0, jump: false };
  const start = points[index - 1] ?? end;
  const share = end.at > start.at ? (target - start.at) / (end.at - start.at) : 0;
  return { x: start.x + (end.x - start.x) * share, y: start.y + (end.y - start.y) * share, angle: Math.atan2(end.y - start.y, end.x - start.x) };
};

export interface Corner {
  x: number;
  y: number;
  before: number | null;
  after: number | null;
}

export const cornersOf = (path: Path2D): Corner[] => {
  const corners: Corner[] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  const towards = (points: number[], fromX: number, fromY: number): number | null => {
    for (let index = 0; index + 1 < points.length; index += 2) {
      const [across, down] = [points[index]! - fromX, points[index + 1]! - fromY];
      if (Math.hypot(across, down) > 1e-6) return Math.atan2(down, across);
    }
    return null;
  };
  for (const { command, values } of segments(path)) {
    const line = command === "H" ? [values[0]!, y] : command === "V" ? [x, values[0]!] : command === "Z" ? [startX, startY] : values;
    const [endX = x, endY = y] = line.slice(-2);
    if (command === "M") {
      [startX, startY] = [endX, endY];
      corners.push({ x: endX, y: endY, before: null, after: null });
    } else {
      const leaving = towards(line, x, y);
      if (leaving === null) continue;
      const pairs = Array.from({ length: line.length / 2 }, (_, index) => line.slice(index * 2, index * 2 + 2));
      const backwards = towards([...pairs.slice(0, -1).reverse(), [x, y]].flat(), endX, endY);
      if (corners.length) corners.at(-1)!.after = leaving;
      corners.push({ x: endX, y: endY, before: backwards === null ? null : backwards + Math.PI, after: null });
    }
    [x, y] = [endX, endY];
  }
  return corners;
};
