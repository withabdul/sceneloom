import { Path2D } from "@napi-rs/canvas";
import { isOutOfFlow } from "../css/properties.ts";
import type { StageNode } from "../dom/node.ts";
import { type Fail, type Length, parseAngle, parseCalls, parseLength, parseNumber, POSITION_KEYWORDS, resolve, splitTop, viewport, ZERO } from "../values.ts";
import { IDENTITY, type Matrix, multiply, rotation, skew } from "./matrix.ts";
import { linesOf, pointAt } from "./path.ts";
import { affineOf, flat4, identity4, type Matrix4, multiply4, perspective4, project, rotate4, scale4, translate4 } from "./space.ts";

export interface TransformParts {
  x: Length;
  y: Length;
  rotation: number;
  skewX: number;
  skewY: number;
  scaleX: number;
  scaleY: number;
  rotationX: number;
  rotationY: number;
  z: number;
  perspective: number;
}

export const flatParts = (): TransformParts => ({ x: ZERO, y: ZERO, rotation: 0, skewX: 0, skewY: 0, scaleX: 1, scaleY: 1, rotationX: 0, rotationY: 0, z: 0, perspective: 0 });

const DEPTH = /(3d\(|rotate[xy]\(|translatez\(|scalez\(|perspective\()/i;

const STAGES = ["translate", "rotate", "skew", "scale"];

interface Operation {
  stage: string;
  lengths: [Length, Length];
  numbers: number[];
}

const operationsOf = (text: string, fontSize: number, fail: Fail): Operation[] =>
  parseCalls(text, fail).map(({ name, args }) => {
    const parts = splitTop(args, ",");
    const length = (part: string | undefined) => (part === undefined ? ZERO : parseLength(part, { fontSize, viewport }, fail));
    const number = (part: string | undefined, fallback: number) => (part === undefined ? fallback : parseNumber(part, fail));
    const angle = (part: string | undefined) => (part === undefined ? 0 : parseAngle(part, fail));
    const flat = (part: string | undefined) => (part === undefined || parseFloat(part) === 0 ? null : fail());
    const none: [Length, Length] = [ZERO, ZERO];
    switch (name) {
      case "translate": return { stage: "translate", lengths: [length(parts[0]), length(parts[1])], numbers: [] };
      case "translate3d": flat(parts[2]); return { stage: "translate", lengths: [length(parts[0]), length(parts[1])], numbers: [] };
      case "translatex": return { stage: "translate", lengths: [length(parts[0]), ZERO], numbers: [] };
      case "translatey": return { stage: "translate", lengths: [ZERO, length(parts[0])], numbers: [] };
      case "translatez": flat(parts[0]); return { stage: "translate", lengths: none, numbers: [] };
      case "rotate":
      case "rotatez": return { stage: "rotate", lengths: none, numbers: [angle(parts[0])] };
      case "scale":
      case "scale3d": return { stage: "scale", lengths: none, numbers: [number(parts[0], 1), number(parts[1] ?? parts[0], 1)] };
      case "scalex": return { stage: "scale", lengths: none, numbers: [number(parts[0], 1), 1] };
      case "scaley": return { stage: "scale", lengths: none, numbers: [1, number(parts[0], 1)] };
      case "skew": return { stage: "skew", lengths: none, numbers: [angle(parts[0]), angle(parts[1])] };
      case "skewx": return { stage: "skew", lengths: none, numbers: [angle(parts[0]), 0] };
      case "skewy": return { stage: "skew", lengths: none, numbers: [0, angle(parts[0])] };
      case "matrix": return { stage: "matrix", lengths: none, numbers: parts.map((part) => number(part, 0)) };
      default: return fail();
    }
  });

const FLAT_3D = /^(?!.*(rotate[xy3]|perspective|matrix3d|scalez|scale3d))(?!.*translate(z\(\s*-?(?!0(px)?\s*\))|3d\([^,]*,[^,]*,\s*-?(?!0(px)?\s*\))))/i;

const degrees = (radians: number): number => (radians * 180) / Math.PI;

const flattened = (text: string, fontSize: number, fail: Fail): TransformParts | null => {
  let matrix = IDENTITY;
  for (const { stage, lengths, numbers } of operationsOf(text, fontSize, fail)) {
    const [first = 0, second = 0] = numbers;
    if (stage === "translate") {
      if (lengths[0].percent || lengths[1].percent) return null;
      matrix = multiply(matrix, [1, 0, 0, 1, lengths[0].px, lengths[1].px]);
    } else matrix = multiply(matrix, stage === "rotate" ? rotation(first) : stage === "skew" ? skew(first, second) : stage === "scale" ? [first, 0, 0, second, 0, 0] : (numbers as Matrix));
  }
  const [a, b, c, d, x, y] = matrix;
  const scaleX = Math.hypot(a, b);
  const scaleY = scaleX ? (a * d - b * c) / scaleX : Math.hypot(c, d);
  const shear = scaleX && scaleY ? (a * c + b * d) / scaleX / scaleY : 0;
  return { ...flatParts(), x: { px: x, percent: 0 }, y: { px: y, percent: 0 }, rotation: scaleX ? degrees(Math.atan2(b, a)) : 0, skewX: degrees(Math.atan(shear)), scaleX, scaleY };
};

export const decompose = (text: string, fontSize: number, fail: Fail): TransformParts | null => {
  const parts = flatParts();
  if (DEPTH.test(text) && !FLAT_3D.test(text)) return null;
  let reached = 0;
  for (const { stage, lengths, numbers } of operationsOf(text, fontSize, fail)) {
    const position = STAGES.indexOf(stage);
    if (position < reached || (position === reached && stage === "skew" && (parts.skewX || parts.skewY))) return flattened(text, fontSize, fail);
    reached = position;
    if (stage === "translate") {
      parts.x = { px: parts.x.px + lengths[0].px, percent: parts.x.percent + lengths[0].percent };
      parts.y = { px: parts.y.px + lengths[1].px, percent: parts.y.percent + lengths[1].percent };
    } else if (stage === "rotate") parts.rotation += numbers[0]!;
    else if (stage === "skew") [parts.skewX = 0, parts.skewY = 0] = numbers;
    else {
      parts.scaleX *= numbers[0]!;
      parts.scaleY *= numbers[1]!;
    }
  }
  return parts;
};

const matrixFromText = (text: string, node: StageNode): Matrix =>
  operationsOf(text, node.css.fontSize, () => node.fail(`unsupported transform "${text}"`)).reduce<Matrix>((matrix, { stage, lengths, numbers }) => {
    const [first = 0, second = 0] = numbers;
    if (stage === "translate") return multiply(matrix, [1, 0, 0, 1, resolve(lengths[0], node.box.width), resolve(lengths[1], node.box.height)]);
    if (stage === "rotate") return multiply(matrix, rotation(first));
    if (stage === "skew") return multiply(matrix, skew(first, second));
    if (stage === "scale") return multiply(matrix, [first, 0, 0, second, 0, 0]);
    return multiply(matrix, numbers as Matrix);
  }, IDENTITY);

const operation4 = ({ name, args }: { name: string; args: string }, node: StageNode, fail: Fail): Matrix4 => {
  const list = splitTop(args, ",");
  const length = (index: number, base: number) => (list[index] === undefined ? 0 : resolve(parseLength(list[index]!, { fontSize: node.css.fontSize, viewport }, fail), base));
  const number = (index: number, fallback: number) => (list[index] === undefined ? fallback : parseNumber(list[index]!, fail));
  const angle = (index: number) => parseAngle(list[index] ?? "0deg", fail);
  const { width, height } = node.box;
  switch (name) {
    case "translate3d": return translate4(length(0, width), length(1, height), length(2, 0));
    case "translatez": return translate4(0, 0, length(0, 0));
    case "rotatex": return rotate4(1, 0, 0, angle(0));
    case "rotatey": return rotate4(0, 1, 0, angle(0));
    case "rotate3d": return rotate4(number(0, 0), number(1, 0), number(2, 1), angle(3));
    case "scale3d": return scale4(number(0, 1), number(1, 1), number(2, 1));
    case "scalez": return scale4(1, 1, number(0, 1));
    case "perspective": return args === "none" ? identity4() : perspective4(length(0, 0));
    case "matrix3d": return list.map((_, index) => number(index, 0));
    default: return flat4(matrixFromText(`${name}(${args})`, node));
  }
};

const matrix4FromText = (text: string, node: StageNode): Matrix4 => {
  const fail = () => node.fail(`unsupported transform "${text}"`);
  return parseCalls(text, fail).reduce((matrix, call) => multiply4(matrix, operation4(call, node, fail)), identity4());
};

const textOf = (node: StageNode): string => node.animated.get("transform") ?? node.baseTransform;

export const hasDepth = (node: StageNode): boolean => {
  const { rotationX, rotationY, z } = node.parts;
  return rotationX !== 0 || rotationY !== 0 || z !== 0 || DEPTH.test(textOf(node)) || DEPTH.test(node.css.rotate) || /^[xy]\s/.test(node.css.rotate) || splitTop(node.css.translate, " ").length > 2;
};

const single = (node: StageNode): Matrix | null => {
  const { translate, rotate, scale, offsetPath } = node.css;
  if (translate === "none" && rotate === "none" && scale === "none" && offsetPath === "none") return null;
  const fail = () => node.fail(`unsupported transform "${translate} ${rotate} ${scale}"`);
  let matrix = IDENTITY;
  if (translate !== "none") {
    const [x = "0", y = "0"] = splitTop(translate, " ");
    const read = (word: string, base: number) => resolve(parseLength(word, { fontSize: node.css.fontSize, viewport }, fail), base);
    matrix = multiply(matrix, [1, 0, 0, 1, read(x, node.box.width), read(y, node.box.height)]);
  }
  if (rotate !== "none" && /^(z\s+)?[-\d.]+[a-z]+$/.test(rotate)) matrix = multiply(matrix, rotation(parseAngle(rotate.replace(/^z\s+/, ""), fail)));
  if (scale !== "none") {
    const [x = "1", y = x] = splitTop(scale, " ");
    matrix = multiply(matrix, [parseNumber(x, fail), 0, 0, parseNumber(y, fail), 0, 0]);
  }
  const path = offsetPath.match(/^path\(\s*["'](.*)["']\s*\)$/s)?.[1];
  if (path) {
    const points = linesOf(new Path2D(path));
    const { x, y, angle } = pointAt(points, resolve(node.css.offsetDistance, points.at(-1)?.at ?? 0));
    matrix = multiply(matrix, [1, 0, 0, 1, x - node.box.width / 2, y - node.box.height / 2]);
    const extra = parseFloat(node.css.offsetRotate.replace(/auto|reverse/g, "")) || 0;
    matrix = multiply(matrix, rotation((node.css.offsetRotate.includes("auto") ? (angle * 180) / Math.PI : 0) + extra));
  }
  return matrix;
};

export const matrix4Of = (node: StageNode): Matrix4 => {
  if (!hasDepth(node)) return flat4(matrixOf(node));
  const { parts } = node;
  const [originX, originY] = originOf(node);
  const depth = splitTop(node.transformOrigin, " ")[2];
  const originZ = depth ? parseFloat(depth) || 0 : 0;
  const own = single(node);
  let inner = own ? flat4(own) : identity4();
  const turn = node.css.rotate.match(/^([xy])\s+(\S+)$/);
  if (turn) inner = multiply4(inner, rotate4(turn[1] === "x" ? 1 : 0, turn[1] === "y" ? 1 : 0, 0, parseAngle(turn[2]!, () => node.fail("unsupported rotate"))));
  const animated = node.animated.get("transform");
  if (animated !== undefined) inner = multiply4(inner, matrix4FromText(animated, node));
  else {
    if (parts.perspective) inner = multiply4(inner, perspective4(parts.perspective));
    inner = multiply4(inner, translate4(resolve(parts.x, node.box.width), resolve(parts.y, node.box.height), parts.z));
    if (parts.rotation) inner = multiply4(inner, rotate4(0, 0, 1, parts.rotation));
    if (parts.rotationY) inner = multiply4(inner, rotate4(0, 1, 0, parts.rotationY));
    if (parts.rotationX) inner = multiply4(inner, rotate4(1, 0, 0, parts.rotationX));
    if (parts.skewX || parts.skewY) inner = multiply4(inner, flat4(skew(parts.skewX, parts.skewY)));
    if (parts.scaleX !== 1 || parts.scaleY !== 1) inner = multiply4(inner, scale4(parts.scaleX, parts.scaleY, 1));
    if (node.baseTransform !== "none") inner = multiply4(inner, matrix4FromText(node.baseTransform, node));
  }
  const placed = translate4(node.box.x + node.offset.x + originX, node.box.y + node.offset.y + originY, originZ);
  return multiply4(placed, multiply4(inner, translate4(-originX, -originY, -originZ)));
};

export const perspectiveOf = (parent: StageNode | null): Matrix4 | null => {
  if (!parent?.css.perspective) return null;
  const { width, height } = parent.box;
  const [x = "50%", y = "50%"] = splitTop(parent.css.perspectiveOrigin, " ").map((word) => POSITION_KEYWORDS[word] ?? word);
  const read = (word: string, base: number) => resolve(parseLength(word, { fontSize: parent.css.fontSize, viewport }, () => parent.fail("unsupported perspective-origin")), base);
  const [centreX, centreY] = [read(x, width), read(y, height)];
  return multiply4(translate4(centreX, centreY, 0), multiply4(perspective4(parent.css.perspective), translate4(-centreX, -centreY, 0)));
};

const originOf = (node: StageNode): [number, number] => {
  const words = splitTop(node.transformOrigin, " ");
  const vertical = /^(top|bottom)$/.test(words[0]!) || /^(left|right)$/.test(words[1] ?? "");
  const [x = "50%", y = "50%"] = vertical ? [words[1] ?? "50%", words[0]!] : words;
  const read = (text: string, base: number) => resolve(parseLength(POSITION_KEYWORDS[text] ?? (/^-?[\d.]+$/.test(text) ? `${text}px` : text), { fontSize: node.css.fontSize, viewport }, () => node.fail(`unsupported transform-origin "${node.transformOrigin}"`)), base);
  return [read(x, node.box.width), read(y, node.box.height)];
};

export const isTurned = ({ css, parent }: StageNode): boolean => css.writing !== "across" && css.display !== "inline" && (!parent || parent.css.writing === "across" || isOutOfFlow(css));

export const turnOf = ({ css, box }: StageNode): Matrix => (css.writing === "up" ? [0, -1, 1, 0, 0, box.height] : [0, 1, -1, 0, box.width, 0]);

export const matrixOf = (node: StageNode): Matrix => {
  const { parent } = node;
  const own = placedMatrix(node);
  return node.css.writing !== "across" && parent && isTurned(parent) && !isTurned(node) ? multiply(turnOf(parent), own) : own;
};

const placedMatrix = (node: StageNode): Matrix => {
  if (hasDepth(node)) {
    const view = perspectiveOf(node.parent);
    const full = view ? multiply4(view, matrix4Of(node)) : matrix4Of(node);
    const flat = affineOf(full);
    if (flat) return flat;
    const { width, height } = node.box;
    const [from, right, down] = [project(full, 0, 0), project(full, width || 1, 0), project(full, 0, height || 1)];
    return [(right.x - from.x) / (width || 1), (right.y - from.y) / (width || 1), (down.x - from.x) / (height || 1), (down.y - from.y) / (height || 1), from.x, from.y];
  }
  const left = node.box.x + node.offset.x;
  const top = node.box.y + node.offset.y;
  const animated = node.animated.get("transform");
  const { parts } = node;
  const moved: Matrix = [1, 0, 0, 1, left, top];
  const [originX, originY] = originOf(node);
  let inner: Matrix;
  if (animated !== undefined) inner = matrixFromText(animated, node);
  else {
    inner = [1, 0, 0, 1, resolve(parts.x, node.box.width), resolve(parts.y, node.box.height)];
    if (parts.rotation) inner = multiply(inner, rotation(parts.rotation));
    if (parts.skewX || parts.skewY) inner = multiply(inner, skew(parts.skewX, parts.skewY));
    if (parts.scaleX !== 1 || parts.scaleY !== 1) inner = multiply(inner, [parts.scaleX, 0, 0, parts.scaleY, 0, 0]);
    if (node.baseTransform !== "none") inner = multiply(inner, matrixFromText(node.baseTransform, node));
  }
  const own = single(node);
  if (own) inner = multiply(own, inner);
  return multiply(multiply(moved, [1, 0, 0, 1, originX, originY]), multiply(inner, [1, 0, 0, 1, -originX, -originY]));
};
