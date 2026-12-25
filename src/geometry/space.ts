import { createCanvas, ImageData, type Canvas, type SKRSContext2D } from "@napi-rs/canvas";
import type { Matrix } from "./matrix.ts";

export type Matrix4 = number[];

export const identity4 = (): Matrix4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export const multiply4 = (a: Matrix4, b: Matrix4): Matrix4 => {
  const result = new Array<number>(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      result[column * 4 + row] = a[row]! * b[column * 4]! + a[4 + row]! * b[column * 4 + 1]! + a[8 + row]! * b[column * 4 + 2]! + a[12 + row]! * b[column * 4 + 3]!;
    }
  }
  return result;
};

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

export const translate4 = (x: number, y: number, z: number): Matrix4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const scale4 = (x: number, y: number, z: number): Matrix4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
export const flat4 = ([a, b, c, d, e, f]: Matrix): Matrix4 => [a, b, 0, 0, c, d, 0, 0, 0, 0, 1, 0, e, f, 0, 1];
export const perspective4 = (distance: number): Matrix4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, distance > 0 ? -1 / distance : 0, 0, 0, 0, 1];

export const rotate4 = (x: number, y: number, z: number, degrees: number): Matrix4 => {
  const length = Math.hypot(x, y, z) || 1;
  const [ux, uy, uz] = [x / length, y / length, z / length];
  const [sin, cos] = [Math.sin(radians(degrees)), Math.cos(radians(degrees))];
  const rest = 1 - cos;
  return [
    ux * ux * rest + cos, ux * uy * rest + uz * sin, ux * uz * rest - uy * sin, 0,
    ux * uy * rest - uz * sin, uy * uy * rest + cos, uy * uz * rest + ux * sin, 0,
    ux * uz * rest + uy * sin, uy * uz * rest - ux * sin, uz * uz * rest + cos, 0,
    0, 0, 0, 1,
  ];
};

export const affineOf = (m: Matrix4): Matrix | null => (Math.abs(m[3]!) + Math.abs(m[7]!) < 1e-9 ? [m[0]! / m[15]!, m[1]! / m[15]!, m[4]! / m[15]!, m[5]! / m[15]!, m[12]! / m[15]!, m[13]! / m[15]!] : null);

export const project = (m: Matrix4, x: number, y: number): { x: number; y: number; z: number; w: number } => {
  const w = m[3]! * x + m[7]! * y + m[15]!;
  const safe = w > 1e-5 ? w : 1e-5;
  return { x: (m[0]! * x + m[4]! * y + m[12]!) / safe, y: (m[1]! * x + m[5]! * y + m[13]!) / safe, z: (m[2]! * x + m[6]! * y + m[14]!) / safe, w };
};

export const facesAway = (m: Matrix4, width: number, height: number): boolean => {
  const [a, b, c] = [project(m, 0, 0), project(m, width || 1, 0), project(m, 0, height || 1)];
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0;
};

const clipCorners = (m: Matrix4, corners: [number, number][]): { x: number; y: number }[] => {
  const near = 0.02;
  const result: { x: number; y: number }[] = [];
  corners.forEach(([x, y], index) => {
    const [nextX, nextY] = corners[(index + 1) % corners.length]!;
    const [here, next] = [project(m, x, y).w, project(m, nextX, nextY).w];
    if (here >= near) result.push(project(m, x, y));
    if (here >= near !== next >= near) {
      const share = (near - here) / (next - here);
      result.push(project(m, x + (nextX - x) * share, y + (nextY - y) * share));
    }
  });
  return result;
};

export const detailOf = (m: Matrix4, corners: [number, number][]): number => {
  const centre = corners.reduce(([sumX, sumY], [x, y]) => [sumX + x / corners.length, sumY + y / corners.length] as [number, number], [0, 0] as [number, number]);
  const samples = [centre, ...corners].map(([x, y]) => {
    const [from, right, down] = [project(m, x, y), project(m, x + 1, y), project(m, x, y + 1)];
    return from.w > 0.05 ? Math.max(Math.hypot(right.x - from.x, right.y - from.y), Math.hypot(down.x - from.x, down.y - from.y)) : 1;
  });
  return Math.min(3, Math.max(0.1, ...samples));
};

export const drawWarped = (context: SKRSContext2D, source: Canvas, corners: [number, number][], matrix: Matrix4, detail: number): void => {
  const outline = clipCorners(matrix, corners);
  if (outline.length < 3) return;
  const target = context.canvas;
  const left = Math.max(0, Math.floor(Math.min(...outline.map(({ x }) => x))) - 1);
  const top = Math.max(0, Math.floor(Math.min(...outline.map(({ y }) => y))) - 1);
  const right = Math.min(target.width, Math.ceil(Math.max(...outline.map(({ x }) => x))) + 1);
  const bottom = Math.min(target.height, Math.ceil(Math.max(...outline.map(({ y }) => y))) + 1);
  const [width, height] = [right - left, bottom - top];
  if (width <= 0 || height <= 0) return;
  const [originX, originY] = corners[0]!;
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = [matrix[0]!, matrix[4]!, matrix[12]!, matrix[1]!, matrix[5]!, matrix[13]!, matrix[3]!, matrix[7]!, matrix[15]!];
  const determinant = h0 * (h4 * h8 - h5 * h7) - h1 * (h3 * h8 - h5 * h6) + h2 * (h3 * h7 - h4 * h6);
  if (Math.abs(determinant) < 1e-9) return;
  const i0 = (h4 * h8 - h5 * h7) / determinant, i1 = (h2 * h7 - h1 * h8) / determinant, i2 = (h1 * h5 - h2 * h4) / determinant;
  const i3 = (h5 * h6 - h3 * h8) / determinant, i4 = (h0 * h8 - h2 * h6) / determinant, i5 = (h2 * h3 - h0 * h5) / determinant;
  const i6 = (h3 * h7 - h4 * h6) / determinant, i7 = (h1 * h6 - h0 * h7) / determinant, i8 = (h0 * h4 - h1 * h3) / determinant;
  const pixels = source.data();
  const [wide, tall] = [source.width, source.height];
  const output = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const y = top + row + 0.5;
    for (let column = 0; column < width; column++) {
      const x = left + column + 0.5;
      const w = i6 * x + i7 * y + i8;
      if (w <= 0) continue;
      const u = ((i0 * x + i1 * y + i2) / w - originX) * detail - 0.5;
      const v = ((i3 * x + i4 * y + i5) / w - originY) * detail - 0.5;
      if (u <= -1 || v <= -1 || u >= wide || v >= tall) continue;
      const u0 = Math.floor(u), v0 = Math.floor(v);
      const fu = u - u0, fv = v - v0;
      let red = 0, green = 0, blue = 0, alpha = 0;
      for (let corner = 0; corner < 4; corner++) {
        const px = u0 + (corner & 1), py = v0 + (corner >> 1);
        if (px < 0 || py < 0 || px >= wide || py >= tall) continue;
        const weight = (corner & 1 ? fu : 1 - fu) * (corner >> 1 ? fv : 1 - fv);
        const at = (py * wide + px) * 4;
        red += pixels[at]! * weight;
        green += pixels[at + 1]! * weight;
        blue += pixels[at + 2]! * weight;
        alpha += pixels[at + 3]! * weight;
      }
      if (alpha <= 0) continue;
      const at = (row * width + column) * 4;
      output[at] = (red * 255) / alpha;
      output[at + 1] = (green * 255) / alpha;
      output[at + 2] = (blue * 255) / alpha;
      output[at + 3] = alpha;
    }
  }
  const warped = createCanvas(width, height);
  warped.getContext("2d").putImageData(new ImageData(output, width, height), 0, 0);
  context.save();
  context.resetTransform();
  context.drawImage(warped, left, top);
  context.restore();
};
