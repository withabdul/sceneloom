import { createCanvas } from "@napi-rs/canvas";

export interface Length {
  px: number;
  percent: number;
  choose?: { name: string; items: Length[] };
}

export type Fail = () => never;

export interface LengthContext {
  fontSize: number;
  viewport: { width: number; height: number };
  container?: { width: number; height: number };
}

export const ROOT_FONT_SIZE = 16;
export const POSITION_KEYWORDS: Record<string, string> = { left: "0%", top: "0%", center: "50%", right: "100%", bottom: "100%" };
export const viewport = { width: 1920, height: 1080 };
export const containerUse = { seen: false };
export const ZERO: Length = { px: 0, percent: 0 };

export const px = (value: number): Length => ({ px: value, percent: 0 });
export const resolve = (length: Length, base: number): number => {
  if (!length.choose) return length.px + (length.percent ? (length.percent / 100) * base : 0);
  const [first = 0, second = 0, third = 0] = length.choose.items.map((item) => resolve(item, base));
  if (length.choose.name === "min") return Math.min(...length.choose.items.map((item) => resolve(item, base)));
  if (length.choose.name === "max") return Math.max(...length.choose.items.map((item) => resolve(item, base)));
  return Math.max(first, Math.min(second, third));
};

export const splitTop = (text: string, separator: "," | " " | "/"): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    const splits = !depth && (separator === " " ? /\s/.test(char) : char === separator);
    if (splits) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
};

export const parseCall = (text: string): { name: string; args: string } | null => {
  const match = text.match(/^([\w-]+)\((.*)\)$/s);
  return match ? { name: match[1]!.toLowerCase(), args: match[2]!.trim() } : null;
};

export const parseCalls = (text: string, fail: Fail): { name: string; args: string }[] =>
  text === "none" || !text ? [] : splitTop(text.replace(/\)\s*(?=[a-zA-Z])/g, ") "), " ").map((part) => parseCall(part) ?? fail());

const unitLength = (text: string, context: LengthContext, fail: Fail): Length | number => {
  const match = text.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i);
  if (!match) return fail();
  const amount = Number(match[1]);
  if (match[2]!.startsWith("cq")) containerUse.seen = true;
  switch (match[2]!.toLowerCase()) {
    case "": return amount;
    case "px": return px(amount);
    case "%": return { px: 0, percent: amount };
    case "em": return px(amount * context.fontSize);
    case "rem": return px(amount * ROOT_FONT_SIZE);
    case "vw": return px((amount / 100) * context.viewport.width);
    case "vh": return px((amount / 100) * context.viewport.height);
    case "vmin": return px((amount / 100) * Math.min(context.viewport.width, context.viewport.height));
    case "vmax": return px((amount / 100) * Math.max(context.viewport.width, context.viewport.height));
    case "ch": return px(amount * context.fontSize * 0.5);
    case "ex": return px(amount * context.fontSize * 0.5);
    case "pt": return px((amount * 4) / 3);
    case "in": return px(amount * 96);
    case "cm": return px((amount * 96) / 2.54);
    case "mm": return px((amount * 96) / 25.4);
    case "dvw":
    case "svw":
    case "lvw": return px((amount / 100) * context.viewport.width);
    case "dvh":
    case "svh":
    case "lvh": return px((amount / 100) * context.viewport.height);
    case "cqw":
    case "cqi": return px((amount / 100) * (context.container ?? context.viewport).width);
    case "cqh":
    case "cqb": return px((amount / 100) * (context.container ?? context.viewport).height);
    case "cqmin": return px((amount / 100) * Math.min((context.container ?? context.viewport).width, (context.container ?? context.viewport).height));
    case "cqmax": return px((amount / 100) * Math.max((context.container ?? context.viewport).width, (context.container ?? context.viewport).height));
    case "deg": return amount;
    default: return fail();
  }
};

const MATH = /^(calc|min|max|clamp|abs|round|mod|rem|sin|cos|tan|sqrt|pow|sign|hypot)\(/i;

const calculate = (text: string, context: LengthContext, fail: Fail): Length | number => {
  const tokens = text.match(/[a-z]+\(|[(),*/]|[+-](?=[\s(])|[+-]?[\d.]+(?:e[+-]?\d+)?[a-z%]*|pi\b|(?:nearest|up|down|to-zero)\b/gi) ?? [];
  let index = 0;
  const combine = (a: Length | number, b: Length | number, sign: number): Length | number => {
    if (typeof a === "number" && typeof b === "number") return a + sign * b;
    if (typeof a === "number" || typeof b === "number") return fail();
    return { px: a.px + sign * b.px, percent: a.percent + sign * b.percent };
  };
  const scale = (value: Length | number, factor: number): Length | number =>
    typeof value === "number" ? value * factor : { px: value.px * factor, percent: value.percent * factor };
  const call = (name: string): Length | number => {
    const mode = name === "round" && /^(nearest|up|down|to-zero)$/i.test(tokens[index] ?? "") ? tokens[index++]!.toLowerCase() : "nearest";
    if (tokens[index] === ",") index++;
    const args = [sum()];
    while (tokens[index] === ",") {
      index++;
      args.push(sum());
    }
    if (tokens[index++] !== ")") return fail();
    const lengths = args.some((arg) => typeof arg !== "number");
    if (lengths && args.some((arg) => typeof arg !== "number" && arg.percent) && args.some((arg) => typeof arg === "number" || arg.px || arg.choose)) {
      if (!/^(min|max|clamp)$/.test(name)) return fail();
      return { px: 0, percent: 100, choose: { name, items: args.map((arg) => (typeof arg === "number" ? px(arg) : arg)) } };
    }
    const percent = args.some((arg) => typeof arg !== "number" && arg.percent !== 0);
    const values = args.map((arg) => (typeof arg === "number" ? arg : percent ? arg.percent : arg.px));
    const [first = 0, second = 1, third = 0] = values;
    const wrap = (value: number): Length | number => (!lengths ? value : percent ? { px: 0, percent: value } : px(value));
    switch (name) {
      case "min": return wrap(Math.min(...values));
      case "max": return wrap(Math.max(...values));
      case "clamp": return wrap(Math.max(first, Math.min(second, third)));
      case "abs": return wrap(Math.abs(first));
      case "mod": return wrap(first - second * Math.floor(first / second));
      case "rem": return wrap(first % second);
      case "round": return wrap({ nearest: Math.round, up: Math.ceil, down: Math.floor, "to-zero": Math.trunc }[mode as "up"](first / second) * second);
      case "hypot": return wrap(Math.hypot(...values));
      case "sign": return Math.sign(first);
      case "sqrt": return Math.sqrt(first);
      case "pow": return first ** second;
      case "sin": return Math.sin(first);
      case "cos": return Math.cos(first);
      case "tan": return Math.tan(first);
      default: return fail();
    }
  };
  const factor = (): Length | number => {
    const token = tokens[index++];
    if (token === undefined) return fail();
    if (token === "(" || token.toLowerCase() === "calc(") {
      const value = sum();
      if (tokens[index++] !== ")") return fail();
      return value;
    }
    if (token.toLowerCase() === "pi") return Math.PI;
    if (token.endsWith("(")) return call(token.slice(0, -1).toLowerCase());
    return unitLength(token, context, fail);
  };
  const product = (): Length | number => {
    let value = factor();
    while (tokens[index] === "*" || tokens[index] === "/") {
      const divide = tokens[index++] === "/";
      const other = factor();
      if (divide) value = typeof other === "number" ? scale(value, 1 / other) : fail();
      else if (typeof other === "number") value = scale(value, other);
      else value = typeof value === "number" ? scale(other, value) : fail();
    }
    return value;
  };
  const sum = (): Length | number => {
    let value = product();
    while (tokens[index] === "+" || tokens[index] === "-") {
      const sign = tokens[index++] === "-" ? -1 : 1;
      value = combine(value, product(), sign);
    }
    return value;
  };
  const value = sum();
  return index === tokens.length ? value : fail();
};

export const parseLength = (text: string, context: LengthContext, fail: Fail): Length => {
  const value = MATH.test(text) ? calculate(text, context, fail) : unitLength(text, context, fail);
  if (typeof value !== "number") return value;
  return value === 0 ? ZERO : fail();
};

export const parseAngle = (text: string, fail: Fail): number => {
  if (MATH.test(text)) return parseNumber(text, fail);
  const match = text.match(/^([+-]?[\d.]+(?:e[+-]?\d+)?)(deg|rad|turn|grad)?$/i);
  if (!match) return fail();
  const amount = Number(match[1]);
  if (!match[2] && amount) return fail();
  return amount * { deg: 1, rad: 180 / Math.PI, turn: 360, grad: 0.9 }[(match[2] ?? "deg").toLowerCase() as "deg"];
};

const PLAIN: LengthContext = { fontSize: 16, viewport: { width: 0, height: 0 } };

export const parseNumber = (text: string, fail: Fail): number => {
  if (MATH.test(text)) {
    const result = calculate(text, PLAIN, fail);
    return typeof result === "number" ? result : fail();
  }
  const value = text.endsWith("%") ? Number(text.slice(0, -1)) / 100 : Number(text);
  return text.trim() && Number.isFinite(value) ? value : fail();
};

export const parseTime = (text: string, fail: Fail): number => {
  const match = text.match(/^([+-]?[\d.]+)(ms|s)$/i);
  return match ? Number(match[1]) / (match[2]!.toLowerCase() === "ms" ? 1000 : 1) : fail();
};

const clampByte = (value: number): number => Math.max(0, Math.min(255, Math.round(value)));

const fromLinear = (value: number): number => 255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * Math.max(value, 0) ** (1 / 2.4) - 0.055);

const oklabToRgb = (lightness: number, a: number, b: number): [number, number, number] => {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
};

const hslToRgb = (hue: number, saturation: number, lightness: number): [number, number, number] => {
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12;
    return 255 * (lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [channel(0), channel(8), channel(4)];
};

export type Rgba = [red: number, green: number, blue: number, alpha: number];

const probe = createCanvas(1, 1).getContext("2d");

const namedColor = (name: string): Rgba | null => {
  probe.fillStyle = "#010203";
  probe.fillStyle = name;
  const found = String(probe.fillStyle);
  return found === "#010203" || !found.startsWith("#") ? null : parseColor(found);
};

const toLinear = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);

const rgbToOklab = ([red, green, blue]: Rgba): [number, number, number] => {
  const [r, g, b] = [toLinear(red), toLinear(green), toLinear(blue)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

const mixColors = (args: string): Rgba | null => {
  const [method = "", ...sides] = splitTop(args, ",");
  const space = method.replace(/^in\s+/, "").split(/\s+/)[0]!;
  if (sides.length !== 2) return null;
  const read = sides.map((side) => {
    const words = splitTop(side, " ");
    const share = words.find((word) => /^[\d.]+%$/.test(word));
    return { color: parseColor(words.find((word) => word !== share) ?? ""), share: share === undefined ? null : parseFloat(share) / 100 };
  });
  const [first, second] = read;
  if (!first?.color || !second?.color) return null;
  let p = first.share ?? (second.share === null ? 0.5 : 1 - second.share);
  let q = second.share ?? 1 - p;
  const total = p + q;
  if (!total) return null;
  p /= total;
  q /= total;
  const alpha = first.color[3] * p + second.color[3] * q;
  const blend = (a: number[], b: number[]): [number, number, number] =>
    [0, 1, 2].map((index) => (alpha ? (a[index]! * first.color![3] * p + b[index]! * second.color![3] * q) / alpha : 0)) as [number, number, number];
  const strength = alpha * Math.min(total, 1);
  if (space === "srgb") return [...blend(first.color, second.color), strength];
  if (space === "srgb-linear") return [...(blend(first.color.map(toLinear), second.color.map(toLinear)).map(fromLinear) as [number, number, number]), strength];
  if (space === "oklab" || space === "lab") return [...oklabToRgb(...blend(rgbToOklab(first.color), rgbToOklab(second.color))), strength];
  if (space !== "oklch" && space !== "lch") return null;
  const polar = (color: Rgba) => {
    const [lightness, a, b] = rgbToOklab(color);
    return { lightness, chroma: Math.hypot(a, b), hue: Math.atan2(b, a) };
  };
  const [from, to] = [polar(first.color), polar(second.color)];
  const start = from.chroma < 1e-4 ? to.hue : from.hue;
  const turn = to.chroma < 1e-4 ? 0 : ((to.hue - start + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const [lightness, chroma] = blend([from.lightness, from.chroma, 0], [to.lightness, to.chroma, 0]);
  return [...oklabToRgb(lightness, chroma * Math.cos(start + turn * q), chroma * Math.sin(start + turn * q)), strength];
};

export const parseColor = (text: string): Rgba | null => {
  if (text === "transparent") return [0, 0, 0, 0];
  if (/^#[\da-f]+$/i.test(text)) {
    const digits = text.length <= 5 ? [...text.slice(1)].map((digit) => digit + digit).join("") : text.slice(1);
    const [red = 0, green = 0, blue = 0, alpha = 255] = (digits.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
    return [red, green, blue, alpha / 255];
  }
  const call = parseCall(text);
  if (!call) return /^[a-z]+$/i.test(text) ? namedColor(text) : null;
  if (call.name === "color-mix") return mixColors(call.args);
  const parts = call.args.replaceAll(",", " ").replace("/", " ").split(/\s+/).filter(Boolean);
  const amount = (index: number, whole: number): number => {
    const part = parts[index] ?? String(whole);
    return part === "none" ? 0 : part.endsWith("%") ? (parseFloat(part) / 100) * whole : parseFloat(part);
  };
  const alpha = amount(3, 1);
  const hue = (index: number): number => ((amount(index, 360) % 360) + 360) % 360;
  switch (call.name) {
    case "rgb":
    case "rgba": return [amount(0, 255), amount(1, 255), amount(2, 255), alpha];
    case "hsl":
    case "hsla": return [...hslToRgb(hue(0), parseFloat(parts[1]!) / 100, parseFloat(parts[2]!) / 100), alpha];
    case "oklab": return [...oklabToRgb(amount(0, 1), amount(1, 0.4), amount(2, 0.4)), alpha];
    case "oklch": {
      const angle = (hue(2) * Math.PI) / 180;
      const chroma = amount(1, 0.4);
      return [...oklabToRgb(amount(0, 1), chroma * Math.cos(angle), chroma * Math.sin(angle)), alpha];
    }
    default: return null;
  }
};

export const computedColor = (text: string | null): string => {
  const [red, green, blue, alpha] = (text && parseColor(text)) || [0, 0, 0, 0];
  const channels = [red, green, blue].map(Math.round).join(", ");
  return alpha >= 1 ? `rgb(${channels})` : `rgba(${channels}, ${Number(alpha.toFixed(3))})`;
};

export const canvasColor = (text: string): string => {
  const color = parseColor(text);
  return color ? `rgba(${clampByte(color[0])},${clampByte(color[1])},${clampByte(color[2])},${color[3]})` : text;
};
