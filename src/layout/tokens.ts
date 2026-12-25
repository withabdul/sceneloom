import { isOutOfFlow } from "../css/properties.ts";
import type { ComputedStyle } from "../css/types.ts";
import { StageNode } from "../dom/node.ts";
import type { StageChild } from "../dom/types.ts";
import { BLANK, edgesOf, isFlowing, margin } from "./boxes.ts";
import { layoutSized } from "./sized.ts";
import { measureText, metricsOf, transformText } from "./text-metrics.ts";
import type { Extent, Token } from "./types.ts";

const boxToken = (child: StageNode, available: number, tall: number | null): Token => {
  const flow = layoutSized(child, available, tall, true);
  const base = Number.isFinite(available) ? available : 0;
  const { css } = child;
  const bottom = margin(css.margin.bottom, base);
  const baseline = flow.baseline ?? child.box.height + bottom;
  return {
    kind: "box",
    node: child,
    width: margin(css.margin.left, base) + child.box.width + margin(css.margin.right, base),
    extent: { above: baseline + margin(css.margin.top, base), below: child.box.height - baseline + bottom },
  };
};

export const shiftOf = (css: ComputedStyle, extent: Extent, parent: ComputedStyle): number => {
  const { ascent, descent } = metricsOf(parent);
  switch (css.verticalAlign) {
    case "baseline": return 0;
    case "middle": return (extent.above - extent.below) / 2 - parent.fontSize * 0.26;
    case "sub": return parent.fontSize * 0.2;
    case "super": return -parent.fontSize * 0.34;
    case "text-top":
    case "top": return extent.above - ascent;
    case "text-bottom":
    case "bottom": return descent - extent.below;
    default: return -parseFloat(css.verticalAlign);
  }
};

const SOFT_BREAKS = /(?<=[\p{L}\p{N}][-\u2010])(?=\p{L})|(?<=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\u3001\u3002])(?=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}])/u;

const splitsAcrossLines = (node: StageNode): boolean =>
  !node.naturalSize && !node.canvas && !node.vector && node.flow.every((child) => typeof child === "string" || (!isOutOfFlow(child.css) && (child.css.display === "inline" ? splitsAcrossLines(child) : child.css.display.startsWith("inline") || child.css.display === "none")));

const sideWidth = (css: ComputedStyle, side: "left" | "right", base: number): number => edgesOf(css, base)[side] + margin(css.margin[side], base);

export const tokenize = (children: StageChild[], owner: StageNode, available: number, tall: number | null, tokens: Token[]): void => {
  for (const child of children) {
    if (typeof child === "string") {
      const { whiteSpace } = owner.css;
      const keepsLines = whiteSpace.startsWith("pre");
      const keepsSpaces = whiteSpace === "pre" || whiteSpace === "pre-wrap";
      let soft = false;
      for (const part of child.split(keepsLines ? /(\r?\n|[ \t]+)/ : /([ \t\r\n]+)/)) {
        if (!part) continue;
        if (keepsLines && part.endsWith("\n")) {
          tokens.push({ kind: "break" });
          continue;
        }
        if (keepsSpaces && BLANK.test(part)) {
          soft = whiteSpace === "pre-wrap";
          const text = part.replaceAll("\t", "        ");
          tokens.push({ kind: "text", owner, text, space: false, width: measureText(text, owner.css) });
          continue;
        }
        const space = BLANK.test(part);
        const previous = tokens.findLast(isContent);
        if (space && (!previous || previous.kind === "break" || (previous.kind === "text" && previous.space))) continue;
        const pieces = space ? [" "] : transformText(part, owner.css).split(SOFT_BREAKS);
        let whole = "";
        let taken = 0;
        for (const [index, text] of pieces.entries()) {
          whole += text;
          const reach = measureText(whole, owner.css);
          tokens.push({ kind: "text", owner, text, space, soft: soft || index > 0, width: reach - taken });
          taken = reach;
        }
        soft = false;
      }
    } else if (!isFlowing(child)) {
      continue;
    } else if (child.tag === "br") {
      tokens.push({ kind: "break" });
    } else if (child.css.display === "inline") {
      const { css } = child;
      const spaced = [css.margin, css.padding].some((sides) => Object.values(sides).some((side) => side && (side.px || side.percent)));
      const decorated = spaced || css.backgroundColor || css.backgroundImage.length || css.backgroundClip === "text" || css.boxShadow.length || Object.values(css.border).some((side) => side.style !== "none");
      if (decorated && !splitsAcrossLines(child)) {
        tokens.push(boxToken(child, available, tall));
        continue;
      }
      child.runs = [];
      child.fragments = [];
      child.box = { x: 0, y: 0, width: 0, height: 0 };
      const base = Number.isFinite(available) ? available : 0;
      if (decorated) tokens.push({ kind: "edge", owner: child, start: true, width: sideWidth(css, "left", base) });
      tokenize(child.flow, child, available, tall, tokens);
      if (decorated) tokens.push({ kind: "edge", owner: child, start: false, width: sideWidth(css, "right", base) });
    } else {
      tokens.push(boxToken(child, available, tall));
    }
  }
};

export const splitLong = (tokens: Token[], available: number): Token[] =>
  tokens.flatMap((token): Token[] => {
    if (token.kind !== "text" || token.space || token.width <= available || !token.owner.css.wrapAnywhere || available <= 0) return [token];
    const pieces: Token[] = [];
    let text = "";
    for (const char of token.text) {
      if (text && measureText(text + char, token.owner.css) > available) {
        pieces.push({ ...token, text, width: measureText(text, token.owner.css) }, { kind: "break" });
        text = "";
      }
      text += char;
    }
    return [...pieces, { ...token, text, width: measureText(text, token.owner.css) }];
  });

export const cutLine = (line: Exclude<Token, { kind: "break" }>[], available: number, always: boolean): Exclude<Token, { kind: "break" }>[] => {
  const total = line.reduce((sum, token) => sum + token.width, 0);
  if (!always && total <= available + 0.01) return line;
  const kept = [...line];
  let width = total;
  while (kept.length) {
    const last = kept.at(-1)!;
    width -= last.width;
    if (last.kind === "text") {
      const letters = [...last.text];
      while (letters.length) {
        const text = `${letters.join("").trimEnd()}…`;
        const size = measureText(text, last.owner.css);
        if (width + size <= available + 0.01) {
          kept[kept.length - 1] = { ...last, text, width: size };
          return kept;
        }
        letters.pop();
      }
    }
    if (kept.length === 1) break;
    kept.pop();
  }
  return kept;
};

export const isSpace = (token: Token): boolean => token.kind === "text" && token.space;
export const isContent = (token: Token): boolean => token.kind !== "edge";
export const holdsTogether = (token: Token): boolean => token.kind === "text" && /^(nowrap|pre)$/.test(token.owner.css.whiteSpace);
