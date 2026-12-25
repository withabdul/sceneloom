import type { SKRSContext2D } from "@napi-rs/canvas";
import { useFont } from "../css/font.ts";
import { StageNode } from "../dom/node.ts";
import type { TextRun } from "../dom/types.ts";
import { canvasColor } from "../values.ts";

const UPRIGHT = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;

const fillUpright = (context: SKRSContext2D, { text, x, baseline, ascent, descent }: TextRun): void => {
  const middle = baseline - (ascent - descent) / 2;
  let left = x;
  for (const letter of text) {
    const { width } = context.measureText(letter);
    if (UPRIGHT.test(letter)) {
      context.save();
      context.translate(left + width / 2, middle);
      context.rotate(-Math.PI / 2);
      context.fillText(letter, -width / 2, baseline - middle);
      context.restore();
    } else context.fillText(letter, left, baseline);
    left += width;
  }
};

export const paintRuns = (context: SKRSContext2D, node: StageNode, color: string): void => {
  if (!node.runs.length) return;
  const { css } = node;
  useFont(context, css);
  context.textBaseline = "alphabetic";
  if (css.rtl) Object.assign(context, { direction: "rtl", textAlign: "left" });
  context.fillStyle = canvasColor(color);
  const write = () => {
    for (const run of node.runs) {
      if (css.writing === "down" && UPRIGHT.test(run.text)) fillUpright(context, run);
      else context.fillText(run.text, run.x, run.baseline);
    }
  };
  for (const { x, y, blur, color: shade } of [...css.textShadow].reverse()) {
    context.save();
    context.translate(x, y);
    if (blur) context.filter = `blur(${blur / 2}px)`;
    context.fillStyle = canvasColor(shade);
    write();
    context.restore();
  }
  write();
  if (css.textStroke.width) {
    context.strokeStyle = canvasColor(css.textStroke.color ?? css.color);
    context.lineWidth = css.textStroke.width;
    context.lineJoin = "miter";
    for (const run of node.runs) context.strokeText(run.text, run.x, run.baseline);
  }
  const thick = Math.max(1, css.fontSize / 14);
  for (const [word, place] of [["underline", 0.12], ["line-through", -0.28], ["overline", -0.88]] as const) {
    if (!css.textDecoration.includes(word)) continue;
    for (const run of node.runs) context.fillRect(run.x, run.baseline + css.fontSize * place, run.width, thick);
  }
};
