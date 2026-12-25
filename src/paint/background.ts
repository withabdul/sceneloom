import type { Canvas, Image, SKRSContext2D } from "@napi-rs/canvas";
import type { ImageLayers } from "../css/types.ts";
import { host } from "../dom/host.ts";
import { StageNode } from "../dom/node.ts";
import { positionIn } from "../layout/position.ts";
import { canvasColor, parseLength, resolve, splitTop, viewport } from "../values.ts";
import { fillGradient } from "./gradient.ts";
import { addShape, grown, insetsOf, type Rect } from "./shapes.ts";

export type Picture = Canvas | Image;

export const fitted = (mode: string, natural: { width: number; height: number }, room: { width: number; height: number }): { width: number; height: number } => {
  const contain = Math.min(room.width / natural.width, room.height / natural.height);
  const cover = Math.max(room.width / natural.width, room.height / natural.height);
  const scale = { contain, cover, none: 1, "scale-down": Math.min(1, contain) }[mode];
  return scale === undefined ? { width: room.width, height: room.height } : { width: natural.width * scale, height: natural.height * scale };
};

export const drawSmooth = (context: SKRSContext2D, picture: Picture, { x, y, width, height }: Rect): void => {
  const quality = context.imageSmoothingQuality;
  context.imageSmoothingQuality = picture.width > width ? "medium" : "high";
  context.drawImage(picture, x, y, width, height);
  context.imageSmoothingQuality = quality;
};

export const paintImageLayer = (context: SKRSContext2D, node: StageNode, layers: ImageLayers, index: number, area: Rect): void => {
  const { css } = node;
  const text = layers.images[index]!;
  const pick = (list: string[]) => list[index % list.length]!;
  const url = text.match(/^url\(\s*["']?(.*?)["']?\s*\)$/)?.[1];
  const image = url === undefined ? null : host.imageFor(url, node);
  const natural = image ?? area;
  const size = pick(layers.sizes);
  let tile = { width: natural.width, height: natural.height };
  if (size === "cover" || size === "contain") tile = fitted(size, natural, area);
  else if (size !== "auto") {
    const [wide = "auto", tall = "auto"] = splitTop(size, " ");
    const fail = () => node.fail(`unsupported background-size "${size}"`);
    const read = (word: string, base: number) => (word === "auto" ? null : resolve(parseLength(word, { fontSize: css.fontSize, viewport }, fail), base));
    const width = read(wide, area.width);
    const height = read(tall, area.height);
    const ratio = image ? image.width / image.height : null;
    tile = {
      width: width ?? (height !== null && ratio ? height * ratio : natural.width),
      height: height ?? (width !== null && ratio ? width / ratio : natural.height),
    };
  }
  if (tile.width < 0.5 || tile.height < 0.5) return;
  const start = positionIn(pick(layers.positions), area, tile, node);
  const repeat = pick(layers.repeats);
  const across = repeat === "repeat" || repeat === "repeat-x";
  const down = repeat === "repeat" || repeat === "repeat-y";
  const insets = insetsOf(css);
  const right = area.width + insets.right;
  const bottom = area.height + insets.bottom;
  const firstX = across ? start.x - Math.ceil((start.x + insets.left) / tile.width) * tile.width : start.x;
  const firstY = down ? start.y - Math.ceil((start.y + insets.top) / tile.height) * tile.height : start.y;
  for (let y = firstY; y < bottom; y += tile.height) {
    for (let x = firstX; x < right; x += tile.width) {
      const rect = { x: area.x + x, y: area.y + y, ...tile };
      if (image) drawSmooth(context, image.picture, rect);
      else fillGradient(context, text, rect, node);
      if (!across) break;
    }
    if (!down) break;
  }
};

export const paintBackground = (context: SKRSContext2D, node: StageNode): void => {
  const { css } = node;
  if (css.backgroundColor) {
    context.beginPath();
    addShape(context, node, grown(node, 0), 0);
    context.fillStyle = canvasColor(css.backgroundColor);
    context.fill();
  }
  if (!css.backgroundImage.length) return;
  const { top, right, bottom, left } = insetsOf(css);
  const area = { x: left, y: top, width: node.box.width - left - right, height: node.box.height - top - bottom };
  context.save();
  context.beginPath();
  addShape(context, node, grown(node, 0), 0);
  context.clip();
  const layers = { images: css.backgroundImage, sizes: css.backgroundSize, positions: css.backgroundPosition, repeats: css.backgroundRepeat };
  for (let index = css.backgroundImage.length - 1; index >= 0; index--) paintImageLayer(context, node, layers, index, area);
  context.restore();
};
