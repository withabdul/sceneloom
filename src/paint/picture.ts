import { createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import { StageNode } from "../dom/node.ts";
import { positionIn } from "../layout/position.ts";
import type { LottiePlayer } from "../page/lottie.ts";
import { resolve } from "../values.ts";
import { drawSmooth, fitted, type Picture } from "./background.ts";
import { addShape, grown, insetsOf, SIDES } from "./shapes.ts";

export const paintPicture = (context: SKRSContext2D, node: StageNode, picture: Picture): void => {
  const { css, box } = node;
  const edge = insetsOf(css);
  const pad = (side: (typeof SIDES)[number]) => edge[side] + resolve(css.padding[side], box.width);
  const area = { x: pad("left"), y: pad("top"), width: box.width - pad("left") - pad("right"), height: box.height - pad("top") - pad("bottom") };
  if (node.spill) {
    const { spill } = node;
    context.drawImage(picture, area.x - area.width * spill, area.y - area.height * spill, area.width * (1 + spill * 2), area.height * (1 + spill * 2));
    return;
  }
  const natural = node.naturalSize ?? picture;
  if (css.objectFit === "fill") {
    const rounded = css.borderRadius.flat().some(({ px, percent }) => px || percent);
    if (rounded) {
      context.save();
      context.beginPath();
      addShape(context, node, grown(node, 0), 0);
      context.clip();
    }
    if (node.image || node.video) drawSmooth(context, picture, area);
    else context.drawImage(picture, area.x, area.y, area.width, area.height);
    if (rounded) context.restore();
    return;
  }
  const size = fitted(css.objectFit, natural, area);
  const place = positionIn(css.objectPosition, area, size, node);
  context.save();
  context.beginPath();
  addShape(context, node, grown(node, 0), 0);
  context.clip();
  context.beginPath();
  context.rect(area.x, area.y, area.width, area.height);
  context.clip();
  drawSmooth(context, picture, { x: area.x + place.x, y: area.y + place.y, ...size });
  context.restore();
};

export const paintPlayer = (context: SKRSContext2D, { box }: StageNode, { animation, frame, stretch }: LottiePlayer): void => {
  const size = fitted(stretch ? "fill" : "contain", animation, box);
  const { a, b, c, d } = context.getTransform();
  const detail = Math.min(Math.max(1, Math.hypot(a, b), Math.hypot(c, d)), 4096 / Math.max(size.width, size.height, 1));
  const [width, height] = [Math.ceil(size.width * detail), Math.ceil(size.height * detail)];
  if (width < 1 || height < 1) return;
  const canvas = createCanvas(width, height);
  animation.seekFrame(frame);
  animation.render(canvas.getContext("2d"), { x: 0, y: 0, width, height });
  context.drawImage(canvas, (box.width - size.width) / 2, (box.height - size.height) / 2, size.width, size.height);
};
