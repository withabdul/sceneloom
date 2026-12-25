import type { PropertyRule } from "./rules.ts";
import { isColor } from "./syntax.ts";
import type { Corners } from "./types.ts";
import { splitTop, type Length } from "../values.ts";

const REPEAT = /^(no-repeat|repeat|repeat-x|repeat-y)$/;
const UNPOSITIONED = /^((border|padding|content)-box|text|fixed|scroll|local)$/;
const BLEND_MODES = new Set(["normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"]);

const mask: PropertyRule = (read) => {
  const { style, value, layers } = read;
  style.mask = { images: [], sizes: [], positions: [], repeats: [] };
  style.maskComposite = "add";
  if (value === "none") return;
  for (const layer of layers) {
    const [before = "", after = ""] = splitTop(layer, "/");
    const position: string[] = [];
    const sizes: string[] = [];
    let image = "";
    let repeat = "repeat";
    splitTop(before, " ").concat("/", splitTop(after, " ")).reduce((list, word) => {
      if (word === "/") return sizes;
      if (/^(url|[\w-]*gradient)\(/.test(word)) image = word;
      else if (/^(no-repeat|repeat|repeat-x|repeat-y|space|round)$/.test(word)) repeat = word;
      else if (/^(add|subtract|intersect|exclude|xor|source-in|source-over)$/.test(word)) style.maskComposite = word;
      else if (/^(alpha|luminance|match-source)$/.test(word)) style.maskMode = word;
      else if (!/-box$/.test(word)) list.push(word);
      return list;
    }, position);
    if (!image) continue;
    style.mask.images.push(image);
    style.mask.positions.push(position.join(" ") || "0% 0%");
    style.mask.sizes.push(sizes.join(" ") || "auto");
    style.mask.repeats.push(repeat);
  }
};

const background: PropertyRule = (read) => {
  const { style, value, layers } = read;
  if (layers.length === 1 && (isColor(value) || value === "none")) {
    style.backgroundColor = value === "none" || value === "transparent" ? null : read.color();
    style.backgroundImage = [];
    return;
  }
  style.backgroundColor = null;
  style.backgroundImage = [];
  style.backgroundPosition = [];
  style.backgroundSize = [];
  style.backgroundRepeat = [];
  for (const layer of layers) {
    const [before = "", after = ""] = splitTop(layer, "/");
    const position: string[] = [];
    let image: string | null = null;
    let repeat = "repeat";
    const keep = (word: string): boolean => {
      if (isColor(word)) style.backgroundColor = read.color(word);
      else if (REPEAT.test(word)) repeat = word;
      else if (UNPOSITIONED.test(word)) style.backgroundClip = word === "text" ? "text" : style.backgroundClip;
      else return true;
      return false;
    };
    for (const word of splitTop(before, " ")) {
      if (/^(url|[\w-]*gradient)\(/.test(word)) image = word;
      else if (keep(word)) position.push(word);
    }
    const trailing = splitTop(after, " ").filter(keep);
    if (!image) continue;
    style.backgroundImage.push(image);
    style.backgroundPosition.push(position.join(" ") || "0% 0%");
    style.backgroundSize.push(trailing.join(" ") || "auto");
    style.backgroundRepeat.push(repeat);
  }
};

const backgroundAxis: PropertyRule = (read, property) => {
  const { style, layers } = read;
  const axis = property.endsWith("x") ? 0 : 1;
  style.backgroundPosition = Array.from({ length: Math.max(layers.length, style.backgroundPosition.length) }, (_, index) => {
    const current = splitTop(style.backgroundPosition[index % style.backgroundPosition.length]!, " ");
    const pair = [current[0] ?? "0%", current[1] ?? "50%"];
    pair[axis] = layers[index % layers.length]!;
    return pair.join(" ");
  });
};

const backgroundClip: PropertyRule = (read) => {
  read.style.backgroundClip = read.layers.includes("text") ? "text" : "border-box";
};

const borderRadius: PropertyRule = (read) => {
  const [across = "", down = across] = splitTop(read.value, "/");
  const corners = (text: string): Length[] => {
    const [topLeft = "", topRight = topLeft, bottomRight = topLeft, bottomLeft = topRight] = splitTop(text, " ");
    return [topLeft, topRight, bottomRight, bottomLeft].map((word) => read.length(word));
  };
  const vertical = corners(down);
  read.style.borderRadius = corners(across).map((horizontal, index) => [horizontal, vertical[index]!]) as Corners;
};

const cornerRadius: PropertyRule = (read, property) => {
  const { words, style } = read;
  const index = ["top-left", "top-right", "bottom-right", "bottom-left"].findIndex((corner) => property.includes(corner));
  style.borderRadius = style.borderRadius.map((radius, at) => (at === index ? [read.length(words[0]!), read.length(words[1] ?? words[0]!)] : radius)) as Corners;
};

const backdropFilter: PropertyRule = (read) => (read.style.backdropFilter = read.value);
const maskImage: PropertyRule = (read) => (read.style.mask = { ...read.style.mask, images: read.value === "none" ? [] : read.layers });
const maskSize: PropertyRule = (read) => (read.style.mask = { ...read.style.mask, sizes: read.layers });
const maskPosition: PropertyRule = (read) => (read.style.mask = { ...read.style.mask, positions: read.layers });
const maskRepeat: PropertyRule = (read) => (read.style.mask = { ...read.style.mask, repeats: read.layers });
const maskMode: PropertyRule = (read) => (read.style.maskMode = read.value);
const maskComposite: PropertyRule = (read) => (read.style.maskComposite = read.layers[0]!);
const backfaceVisibility: PropertyRule = (read) => (read.style.backfaceVisibility = read.choice("visible", "hidden"));
const filter: PropertyRule = (read) => (read.style.filter = read.value);
const clipPath: PropertyRule = (read) => (read.style.clipPath = read.value);

export const paintRules: Record<string, PropertyRule> = {
  "backdrop-filter": backdropFilter,
  "-webkit-backdrop-filter": backdropFilter,
  mask,
  "-webkit-mask": mask,
  "mask-image": maskImage,
  "-webkit-mask-image": maskImage,
  "mask-size": maskSize,
  "-webkit-mask-size": maskSize,
  "mask-position": maskPosition,
  "-webkit-mask-position": maskPosition,
  "mask-repeat": maskRepeat,
  "-webkit-mask-repeat": maskRepeat,
  "mask-mode": maskMode,
  "-webkit-mask-mode": maskMode,
  "-webkit-mask-source-type": maskMode,
  "mask-composite": maskComposite,
  "-webkit-mask-composite": maskComposite,
  perspective: (read) => (read.style.perspective = read.value === "none" ? null : read.absolute()),
  "perspective-origin": (read) => (read.style.perspectiveOrigin = read.value),
  "transform-style": (read) => (read.style.transformStyle = read.choice("flat", "preserve-3d")),
  "backface-visibility": backfaceVisibility,
  "-webkit-backface-visibility": backfaceVisibility,
  translate: (read) => (read.style.translate = read.value),
  rotate: (read) => (read.style.rotate = read.value),
  scale: (read) => (read.style.scale = read.value),
  "offset-path": (read) => (read.style.offsetPath = read.value),
  "offset-distance": (read) => (read.style.offsetDistance = read.length()),
  "offset-rotate": (read) => (read.style.offsetRotate = read.value),
  opacity: (read) => (read.style.opacity = read.number()),
  filter,
  "-webkit-filter": filter,
  transform: (read) => (read.style.transform = read.value),
  "transform-origin": (read) => (read.style.transformOrigin = read.value),
  "clip-path": clipPath,
  "-webkit-clip-path": clipPath,
  "mix-blend-mode": (read) => (read.style.mixBlendMode = read.value === "plus-lighter" ? "lighter" : BLEND_MODES.has(read.value) ? read.value : read.fail()),
  background,
  "background-color": (read) => (read.style.backgroundColor = read.value === "transparent" ? null : read.color()),
  "background-image": (read) => (read.style.backgroundImage = read.value === "none" ? [] : read.layers),
  "background-size": (read) => (read.style.backgroundSize = read.layers),
  "background-position": (read) => (read.style.backgroundPosition = read.layers),
  "background-position-x": backgroundAxis,
  "background-position-y": backgroundAxis,
  "background-repeat": (read) => (read.style.backgroundRepeat = read.layers),
  "background-clip": backgroundClip,
  "-webkit-background-clip": backgroundClip,
  "border-radius": borderRadius,
  "border-top-left-radius": cornerRadius,
  "border-top-right-radius": cornerRadius,
  "border-bottom-right-radius": cornerRadius,
  "border-bottom-left-radius": cornerRadius,
  "box-shadow": (read) => (read.style.boxShadow = read.shadows()),
  "object-fit": (read) => (read.style.objectFit = read.choice("fill", "contain", "cover", "none", "scale-down")),
  "object-position": (read) => (read.style.objectPosition = read.value),
};
