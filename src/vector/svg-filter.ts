import { type Canvas, createCanvas, ImageData, type SKRSContext2D } from "@napi-rs/canvas";
import { notice } from "../notices.ts";
import { canvasColor } from "../values.ts";
import type { VectorPart } from "./part.ts";

interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Scene extends Area {
  box: { width: number; height: number };
}

const TO_LINEAR = Uint8ClampedArray.from({ length: 256 }, (_, index) => {
  const value = index / 255;
  return 255 * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
});
const TO_SRGB = Uint8ClampedArray.from({ length: 256 }, (_, index) => {
  const value = index / 255;
  return 255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
});

const numbersIn = (text: string | null): number[] => (text ?? "").split(/[\s,]+/).filter(Boolean).map(Number);
const numberIn = (part: VectorPart, name: string, fallback: number): number => numbersIn(part.getAttribute(name))[0] ?? fallback;
const childrenOf = (part: VectorPart): VectorPart[] => part.querySelectorAll("*").filter((child) => child.parentNode === part);

const blank = ({ width, height }: Area): Canvas => createCanvas(width, height);
const pixelsOf = (canvas: Canvas): Uint8ClampedArray => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
const canvasOf = (pixels: Uint8ClampedArray, { width, height }: Area): Canvas => {
  const canvas = createCanvas(width, height);
  canvas.getContext("2d").putImageData(new ImageData(pixels, width, height), 0, 0);
  return canvas;
};

const converted = (canvas: Canvas, table: Uint8ClampedArray): Canvas => {
  const pixels = pixelsOf(canvas);
  for (let at = 0; at < pixels.length; at += 4) for (let channel = 0; channel < 3; channel++) pixels[at + channel] = table[pixels[at + channel]!]!;
  return canvasOf(pixels, { left: 0, top: 0, width: canvas.width, height: canvas.height });
};

const drawn = (area: Area, draw: (context: SKRSContext2D) => void): Canvas => {
  const canvas = blank(area);
  draw(canvas.getContext("2d"));
  return canvas;
};

const LATTICE = 256;
const PERLIN = 4096;

const latticeOf = (firstSeed: number) => {
  let seed = Math.trunc(firstSeed);
  if (seed <= 0) seed = -(seed % 2147483646) + 1;
  if (seed > 2147483646) seed = 2147483646;
  const next = () => {
    seed = 16807 * (seed % 127773) - 2836 * Math.trunc(seed / 127773);
    if (seed <= 0) seed += 2147483647;
    return seed;
  };
  const order = new Uint16Array(LATTICE * 2 + 2);
  const slopes = Array.from({ length: 4 }, () => new Float64Array((LATTICE * 2 + 2) * 2));
  for (const slope of slopes) {
    for (let index = 0; index < LATTICE; index++) {
      order[index] = index;
      const x = ((next() % (LATTICE * 2)) - LATTICE) / LATTICE;
      const y = ((next() % (LATTICE * 2)) - LATTICE) / LATTICE;
      const length = Math.hypot(x, y) || 1;
      slope[index * 2] = x / length;
      slope[index * 2 + 1] = y / length;
    }
  }
  for (let index = LATTICE - 1; index > 0; index--) {
    const other = next() % LATTICE;
    [order[index], order[other]] = [order[other]!, order[index]!];
  }
  for (let index = 0; index < LATTICE + 2; index++) {
    order[LATTICE + index] = order[index]!;
    for (const slope of slopes) {
      slope[(LATTICE + index) * 2] = slope[index * 2]!;
      slope[(LATTICE + index) * 2 + 1] = slope[index * 2 + 1]!;
    }
  }
  return { order, slopes };
};

const eased = (value: number): number => value * value * (3 - 2 * value);

const noiseAt = ({ order, slopes }: ReturnType<typeof latticeOf>, x: number, y: number, into: Float64Array): void => {
  const [across, down] = [x + PERLIN, y + PERLIN];
  const [wholeX, wholeY] = [Math.floor(across), Math.floor(down)];
  const [x0, y0] = [across - wholeX, down - wholeY];
  const [x1, y1] = [x0 - 1, y0 - 1];
  const [left, right] = [order[wholeX & 255]!, order[(wholeX + 1) & 255]!];
  const [low, high] = [wholeY & 255, (wholeY + 1) & 255];
  const [a, b, c, d] = [order[left + low]! * 2, order[right + low]! * 2, order[left + high]! * 2, order[right + high]! * 2];
  const [mixX, mixY] = [eased(x0), eased(y0)];
  for (let channel = 0; channel < 4; channel++) {
    const slope = slopes[channel]!;
    const topLeft = x0 * slope[a]! + y0 * slope[a + 1]!;
    const topRight = x1 * slope[b]! + y0 * slope[b + 1]!;
    const bottomLeft = x0 * slope[c]! + y1 * slope[c + 1]!;
    const bottomRight = x1 * slope[d]! + y1 * slope[d + 1]!;
    const upper = topLeft + mixX * (topRight - topLeft);
    into[channel] = upper + mixY * (bottomLeft + mixX * (bottomRight - bottomLeft) - upper);
  }
};

const noises = new Map<string, Canvas>();

const turbulence = (part: VectorPart, area: Area): Canvas => {
  const [frequencyX = 0, frequencyY = frequencyX] = numbersIn(part.getAttribute("baseFrequency"));
  const octaves = Math.min(10, numberIn(part, "numOctaves", 1));
  const seed = numberIn(part, "seed", 0);
  const fractal = part.getAttribute("type") === "fractalNoise";
  const key = [frequencyX, frequencyY, octaves, seed, fractal, area.left, area.top, area.width, area.height].join();
  const known = noises.get(key);
  if (known) return known;
  const lattice = latticeOf(seed);
  const pixels = new Uint8ClampedArray(area.width * area.height * 4);
  const [noise, sum] = [new Float64Array(4), new Float64Array(4)];
  for (let row = 0, at = 0; row < area.height; row++) {
    for (let column = 0; column < area.width; column++, at += 4) {
      let [x, y, share] = [(column + area.left) * frequencyX, (row + area.top) * frequencyY, 1];
      sum.fill(0);
      for (let octave = 0; octave < octaves; octave++, x *= 2, y *= 2, share /= 2) {
        noiseAt(lattice, x, y, noise);
        for (let channel = 0; channel < 4; channel++) sum[channel]! += (fractal ? noise[channel]! : Math.abs(noise[channel]!)) * share;
      }
      for (let channel = 0; channel < 4; channel++) pixels[at + channel] = (fractal ? (sum[channel]! + 1) / 2 : sum[channel]!) * 255;
    }
  }
  if (noises.size > 8) noises.delete(noises.keys().next().value!);
  const canvas = canvasOf(pixels, area);
  noises.set(key, canvas);
  return canvas;
};

const matrixOf = (type: string, values: number[]): number[] | null => {
  if (type === "saturate") {
    const s = values[0] ?? 1;
    return [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0, 0, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0, 0, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0, 0, 0, 0, 0, 1, 0];
  }
  if (type === "hueRotate") {
    const angle = ((values[0] ?? 0) * Math.PI) / 180;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    return [
      0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0, 0,
      0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0, 0,
      0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0, 0,
      0, 0, 0, 1, 0,
    ];
  }
  if (type === "luminanceToAlpha") return [...Array(15).fill(0), 0.2126, 0.7152, 0.0722, 0, 0];
  return values.length === 20 ? values : null;
};

const recolour = (source: Canvas, matrix: number[], area: Area): Canvas => {
  const pixels = pixelsOf(source);
  for (let at = 0; at < pixels.length; at += 4) {
    const [r, g, b, a] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!, pixels[at + 3]!];
    for (let row = 0; row < 4; row++) {
      const start = row * 5;
      pixels[at + row] = matrix[start]! * r + matrix[start + 1]! * g + matrix[start + 2]! * b + matrix[start + 3]! * a + matrix[start + 4]! * 255;
    }
  }
  return canvasOf(pixels, area);
};

const displace = (source: Canvas, map: Canvas, part: VectorPart, area: Area): Canvas => {
  const scale = numberIn(part, "scale", 0);
  const channelOf = (name: string) => Math.max(0, "RGBA".indexOf(part.getAttribute(name) ?? "A"));
  const [horizontal, vertical] = [channelOf("xChannelSelector"), channelOf("yChannelSelector")];
  const [from, shifts, to] = [pixelsOf(source), pixelsOf(map), new Uint8ClampedArray(area.width * area.height * 4)];
  for (let y = 0, at = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++, at += 4) {
      const column = Math.round(x + scale * (shifts[at + horizontal]! / 255 - 0.5));
      const row = Math.round(y + scale * (shifts[at + vertical]! / 255 - 0.5));
      if (column < 0 || row < 0 || column >= area.width || row >= area.height) continue;
      const taken = (row * area.width + column) * 4;
      for (let channel = 0; channel < 4; channel++) to[at + channel] = from[taken + channel]!;
    }
  }
  return canvasOf(to, area);
};

const arithmetic = (first: Canvas, second: Canvas, part: VectorPart, area: Area): Canvas => {
  const [k1, k2, k3, k4] = ["k1", "k2", "k3", "k4"].map((name) => numberIn(part, name, 0)) as [number, number, number, number];
  const [a, b] = [pixelsOf(first), pixelsOf(second)];
  for (let at = 0; at < a.length; at += 4) {
    const [coverA, coverB] = [a[at + 3]! / 255, b[at + 3]! / 255];
    const mix = (x: number, y: number) => Math.min(1, Math.max(0, k1 * x * y + k2 * x + k3 * y + k4));
    const cover = mix(coverA, coverB);
    for (let channel = 0; channel < 3; channel++) a[at + channel] = cover ? (mix((a[at + channel]! / 255) * coverA, (b[at + channel]! / 255) * coverB) / cover) * 255 : 0;
    a[at + 3] = cover * 255;
  }
  return canvasOf(a, area);
};

const transfer = (source: Canvas, part: VectorPart, area: Area): Canvas => {
  const pixels = pixelsOf(source);
  const curves = [..."RGBA"].map((letter) => {
    const rule = childrenOf(part).find((child) => child.tagName.toLowerCase() === `fefunc${letter.toLowerCase()}`);
    const table = numbersIn(rule?.getAttribute("tableValues") ?? null);
    const type = rule?.getAttribute("type") ?? "identity";
    return Uint8ClampedArray.from({ length: 256 }, (_, index) => {
      const value = index / 255;
      if (type === "linear") return 255 * (numberIn(rule!, "slope", 1) * value + numberIn(rule!, "intercept", 0));
      if (type === "gamma") return 255 * (numberIn(rule!, "amplitude", 1) * value ** numberIn(rule!, "exponent", 1) + numberIn(rule!, "offset", 0));
      if (type === "discrete" && table.length) return 255 * table[Math.min(table.length - 1, Math.floor(value * table.length))]!;
      if (type === "table" && table.length) {
        const place = value * (table.length - 1);
        const start = Math.min(table.length - 1, Math.floor(place));
        return 255 * (table[start]! + (place - start) * ((table[start + 1] ?? table[start]!) - table[start]!));
      }
      return index;
    });
  });
  for (let at = 0; at < pixels.length; at++) pixels[at] = curves[at % 4]![pixels[at]!]!;
  return canvasOf(pixels, area);
};

const morph = (source: Canvas, part: VectorPart, area: Area): Canvas => {
  const [acrossRadius = 0, downRadius = acrossRadius] = numbersIn(part.getAttribute("radius")).map(Math.round);
  const pick = part.getAttribute("operator") === "dilate" ? Math.max : Math.min;
  const sweep = (from: Uint8ClampedArray, radius: number, step: number, length: number, positionOf: (index: number) => number) => {
    const to = new Uint8ClampedArray(from.length);
    for (let index = 0; index < from.length / 4; index++) {
      const position = positionOf(index);
      for (let channel = 0; channel < 4; channel++) {
        let value = from[index * 4 + channel]!;
        for (let offset = -radius; offset <= radius; offset++) value = pick(value, position + offset < 0 || position + offset >= length ? 0 : from[(index + offset * step) * 4 + channel]!);
        to[index * 4 + channel] = value;
      }
    }
    return to;
  };
  const wide = sweep(pixelsOf(source), acrossRadius, 1, area.width, (index) => index % area.width);
  return canvasOf(sweep(wide, downRadius, area.width, area.height, (index) => Math.floor(index / area.width)), area);
};

const smear = (source: Canvas, part: VectorPart, area: Area): Canvas => {
  const [across = 0, down = across] = numbersIn(part.getAttribute("stdDeviation"));
  if (across <= 0 && down <= 0) return source;
  if (across === down) return drawn(area, (context) => {
    context.filter = `blur(${across}px)`;
    context.drawImage(source, 0, 0);
  });
  const along = (pixels: Uint8ClampedArray, deviation: number, step: number, count: number, lines: number, lineStep: number): Uint8ClampedArray => {
    if (deviation <= 0) return pixels;
    const size = Math.max(1, Math.floor((deviation * 3 * Math.sqrt(2 * Math.PI)) / 4 + 0.5));
    let from = Float32Array.from(pixels, (value, index) => (index % 4 === 3 ? value : (value * pixels[index - (index % 4) + 3]!) / 255));
    for (const lead of size % 2 ? [(size - 1) / 2, (size - 1) / 2, (size - 1) / 2] : [size / 2, size / 2 - 1, size / 2]) {
      const to = new Float32Array(from.length);
      for (let line = 0; line < lines; line++) for (let channel = 0; channel < 4; channel++) {
        const start = line * lineStep * 4 + channel;
        let sum = 0;
        for (let index = -lead; index < size - lead; index++) if (index >= 0 && index < count) sum += from[start + index * step * 4]!;
        for (let index = 0; index < count; index++) {
          to[start + index * step * 4] = sum / size;
          const [leaves, enters] = [index - lead, index - lead + size];
          if (leaves >= 0) sum -= from[start + leaves * step * 4]!;
          if (enters < count) sum += from[start + enters * step * 4]!;
        }
      }
      from = to;
    }
    return Uint8ClampedArray.from(from, (value, index) => {
      const cover = from[index - (index % 4) + 3]!;
      return index % 4 === 3 ? value : cover > 0 ? (value * 255) / cover : 0;
    });
  };
  return canvasOf(along(along(pixelsOf(source), across, 1, area.width, area.height, area.width), down, area.width, area.height, area.width, 1), area);
};

const COMPOSITES: Record<string, GlobalCompositeOperation> = { over: "source-over", in: "source-in", out: "source-out", atop: "source-atop", xor: "xor", lighter: "lighter" };

const combined = (over: Canvas, under: Canvas, operation: GlobalCompositeOperation, area: Area): Canvas =>
  drawn(area, (context) => {
    context.drawImage(under, 0, 0);
    context.globalCompositeOperation = operation;
    context.drawImage(over, 0, 0);
  });

const floodOf = (part: VectorPart, area: Area): Canvas =>
  drawn(area, (context) => {
    const styled = (name: string) => (part.style[name] as string) || part.getAttribute(name);
    context.globalAlpha = Number(styled("flood-opacity") ?? 1);
    context.fillStyle = canvasColor(styled("flood-color") ?? "black");
    context.fillRect(0, 0, area.width, area.height);
  });

const regionOf = (filter: VectorPart, { left, top, box }: Scene): Area => {
  const relative = filter.getAttribute("filterUnits") !== "userSpaceOnUse";
  const read = (name: string, size: number, fallback: number) => {
    const text = filter.getAttribute(name);
    if (text === null) return fallback * size;
    return text.trim().endsWith("%") ? (parseFloat(text) / 100) * size : parseFloat(text) * (relative ? size : 1);
  };
  return { left: read("x", box.width, -0.1) - left, top: read("y", box.height, -0.1) - top, width: read("width", box.width, 1.2), height: read("height", box.height, 1.2) };
};

export const filterReach = (filter: VectorPart, box: Scene["box"]): { left: number; top: number; right: number; bottom: number } => {
  const { left, top, width, height } = regionOf(filter, { left: 0, top: 0, width: 0, height: 0, box });
  return { left, top, right: left + width, bottom: top + height };
};

export const applySvgFilter = (source: Canvas, filter: VectorPart, scene: Scene): Canvas => {
  const area: Area = { left: scene.left, top: scene.top, width: source.width, height: source.height };
  const results = new Map<string, { canvas: Canvas; linear: boolean }>([["SourceGraphic", { canvas: source, linear: false }]]);
  let last = results.get("SourceGraphic")!;
  for (const part of childrenOf(filter)) {
    const kind = part.tagName.toLowerCase();
    const space = part.getAttribute("color-interpolation-filters") ?? filter.getAttribute("color-interpolation-filters");
    const linear = space !== "sRGB";
    const input = (name = "in", from = part): Canvas => {
      const wanted = from.getAttribute(name);
      if (wanted === "SourceAlpha") return recolour(source, [...Array(15).fill(0), 0, 0, 0, 1, 0], area);
      const found = (wanted && results.get(wanted)) || last;
      return found.linear === linear ? found.canvas : converted(found.canvas, linear ? TO_LINEAR : TO_SRGB);
    };
    const values = numbersIn(part.getAttribute("values"));
    let canvas: Canvas;
    if (kind === "feturbulence") canvas = turbulence(part, area);
    else if (kind === "fegaussianblur") canvas = smear(input(), part, area);
    else if (kind === "fecolormatrix") {
      const matrix = matrixOf(part.getAttribute("type") ?? "matrix", values);
      canvas = matrix ? recolour(input(), matrix, area) : input();
    } else if (kind === "fedisplacementmap") canvas = displace(input(), input("in2"), part, area);
    else if (kind === "fecomposite") {
      const operator = part.getAttribute("operator") ?? "over";
      canvas = operator === "arithmetic" ? arithmetic(input(), input("in2"), part, area) : combined(input(), input("in2"), COMPOSITES[operator] ?? "source-over", area);
    } else if (kind === "feblend") {
      const mode = part.getAttribute("mode") ?? "normal";
      canvas = combined(input(), input("in2"), (mode === "normal" ? "source-over" : mode) as GlobalCompositeOperation, area);
    } else if (kind === "femerge") canvas = childrenOf(part).reduce((under, item) => combined(input("in", item), under, "source-over", area), blank(area));
    else if (kind === "feflood") canvas = linear ? converted(floodOf(part, area), TO_LINEAR) : floodOf(part, area);
    else if (kind === "feoffset") canvas = drawn(area, (context) => context.drawImage(input(), numberIn(part, "dx", 0), numberIn(part, "dy", 0)));
    else if (kind === "fecomponenttransfer") canvas = transfer(input(), part, area);
    else if (kind === "femorphology") canvas = morph(input(), part, area);
    else if (kind === "fedropshadow") {
      const [across = 2, down = across] = numbersIn(part.getAttribute("stdDeviation"));
      const colour = linear ? converted(floodOf(part, area), TO_LINEAR) : floodOf(part, area);
      const shape = drawn(area, (context) => {
        context.filter = `blur(${(across + down) / 2}px)`;
        context.drawImage(input(), numberIn(part, "dx", 2), numberIn(part, "dy", 2));
      });
      canvas = combined(input(), combined(colour, shape, "source-in", area), "source-over", area);
    } else {
      notice(`filter step not drawn: <${part.tagName}>`);
      continue;
    }
    last = { canvas, linear };
    const name = part.getAttribute("result");
    if (name) results.set(name, last);
  }
  const finished = last.linear ? converted(last.canvas, TO_SRGB) : last.canvas;
  const region = regionOf(filter, scene);
  return drawn(area, (context) => {
    context.beginPath();
    context.rect(region.left, region.top, region.width, region.height);
    context.clip();
    context.drawImage(finished, 0, 0);
  });
};
