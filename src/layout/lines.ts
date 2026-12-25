import { StageNode } from "../dom/node.ts";
import type { StageChild } from "../dom/types.ts";
import { resolve } from "../values.ts";
import { NOTHING_TAKEN, type Surroundings } from "./block.ts";
import { edgesOf, margin } from "./boxes.ts";
import { breakLines, mergeText } from "./line-break.ts";
import { extentOf, measureText, metricsOf } from "./text-metrics.ts";
import { cutLine, shiftOf, splitLong, tokenize } from "./tokens.ts";
import type { Extent, Flow, Token } from "./types.ts";

export const layoutLines = (container: StageNode, children: StageChild[], origin: { x: number; y: number }, available: number, tall: number | null, floats?: Surroundings): Flow => {
  const tokens: Token[] = [];
  tokenize(children, container, available, tall, tokens);
  const { css } = container;
  const strut = extentOf(css);
  const base = Number.isFinite(available) ? available : 0;
  let y = origin.y;
  let widest = 0;
  let baseline: number | null = null;
  const wraps = !/^(nowrap|pre)$/.test(css.whiteSpace);
  const step = strut.above + strut.below;
  const taken = (line: number) => (floats?.field.boxes.length ? { left: floats.field.left(floats.top + step * line, floats.top + step * (line + 1)), right: floats.field.right(floats.top + step * line, floats.top + step * (line + 1)) } : NOTHING_TAKEN);
  const broken = breakLines(wraps ? splitLong(tokens, available) : tokens, (line) => available - taken(line).left - taken(line).right, wraps);
  const justified = css.textAlign === "justify" ? broken.map((_, index) => index < broken.length - 1) : [];
  let lines = broken.map(mergeText);
  if (css.lineClamp && lines.length > css.lineClamp) {
    lines = lines.slice(0, css.lineClamp);
    lines.push(cutLine(lines.pop()!, available, true));
  } else if (css.textOverflow === "ellipsis" && css.overflow === "hidden" && Number.isFinite(available)) lines = lines.map((line) => cutLine(line, available, false));
  const spans = new Map<StageNode, { left: number; top: number; right: number; bottom: number }>();
  const cover = (from: StageNode | null, left: number, top: number, right: number, bottom: number) => {
    for (let owner = from; owner && owner !== container; owner = owner.parent) {
      const known = spans.get(owner);
      spans.set(owner, known ? { left: Math.min(known.left, left), top: Math.min(known.top, top), right: Math.max(known.right, right), bottom: Math.max(known.bottom, bottom) } : { left, top, right, bottom });
    }
  };
  const shiftFor = (first: StageNode, extent: Extent | null): number => {
    let shift = 0;
    for (let owner: StageNode | null = first; owner && owner !== container; owner = owner.parent) {
      if (owner.css.verticalAlign !== "baseline") shift += shiftOf(owner.css, extent ?? extentOf(owner.css), owner.parent!.css);
    }
    return shift;
  };
  const open = new Map<StageNode, number>();
  const pieces = new Map<StageNode, { left: number; top: number; right: number; bottom: number }[]>();
  const placed: { owner: StageNode; at: { x: number; y?: number; baseline?: number } }[] = [];
  const closePiece = (owner: StageNode, right: number, line: number) => {
    const { ascent, descent } = metricsOf(owner.css);
    const edges = edgesOf(owner.css, base);
    const level = line + shiftFor(owner, null);
    const found = pieces.get(owner) ?? [];
    found.push({ left: open.get(owner)!, top: level - ascent - edges.top, right, bottom: level + descent + edges.bottom });
    pieces.set(owner, found);
  };
  const indent = resolve(css.textIndent, base);
  for (const [row, line] of lines.entries()) {
    if (!line.length && lines.length === 1) break;
    const beside = taken(row);
    const shifts = line.map((token) => (token.kind === "box" ? shiftFor(token.node, token.extent) : shiftFor(token.owner, null)));
    const extents = line.map((token, index) => {
      const { above, below } = token.kind === "box" ? token.extent : extentOf(token.owner.css);
      return shifts[index] ? { above: above - shifts[index]!, below: below + shifts[index]! } : { above, below };
    });
    const above = Math.max(strut.above, ...extents.map((extent) => extent.above));
    const below = Math.max(strut.below, ...extents.map((extent) => extent.below));
    const width = line.reduce((sum, token) => sum + token.width, 0);
    const slack = Number.isFinite(available) ? Math.max(0, available - beside.left - beside.right - width) : 0;
    const spaces = justified[row] ? line.reduce((count, token) => count + (token.kind === "text" ? token.text.split(" ").length - 1 : 0), 0) : 0;
    const stretch = spaces ? slack / spaces : 0;
    let x = origin.x + beside.left + (css.textAlign === "center" ? slack / 2 : css.textAlign === "right" || css.textAlign === (css.rtl ? "start" : "end") ? slack : 0) + (line === lines[0] ? indent : 0);
    baseline = y + above;
    for (const owner of open.keys()) open.set(owner, x);
    for (const [index, token] of line.entries()) {
      const level = baseline + shifts[index]!;
      if (token.kind === "edge") {
        const { left, right } = token.owner.css.margin;
        if (token.start) open.set(token.owner, x + margin(left, base));
        else {
          closePiece(token.owner, x + token.width - margin(right, base), baseline);
          open.delete(token.owner);
        }
      } else if (token.kind === "box") {
        if (token.node.parent !== container) placed.push({ owner: token.node.parent!, at: token.node.box });
        token.node.box.x = x + margin(token.node.css.margin.left, base);
        token.node.box.y = level - token.extent.above + margin(token.node.css.margin.top, base);
        token.node.inlineBox = null;
        cover(token.node.parent, x, level - token.extent.above, x + token.width, level + token.extent.below);
      } else {
        const { ascent, descent } = metricsOf(token.owner.css);
        if (stretch && token.text.includes(" ")) {
          for (const word of token.text.split(/(?<= )/)) {
            const run = { text: word, x, baseline: level, width: measureText(word, token.owner.css), ...metricsOf(token.owner.css) };
            token.owner.runs.push(run);
            if (token.owner !== container) placed.push({ owner: token.owner, at: run });
            x += run.width + (word.endsWith(" ") ? stretch : 0);
          }
          continue;
        }
        cover(token.owner, x, level - ascent, x + token.width, level + descent);
        const run = { text: token.text, x, baseline: level, width: token.width, ...metricsOf(token.owner.css) };
        token.owner.runs.push(run);
        if (token.owner !== container) placed.push({ owner: token.owner, at: run });
      }
      x += token.width;
    }
    for (const owner of open.keys()) closePiece(owner, x, baseline);
    widest = Math.max(widest, width);
    y += above + below;
  }
  const originOf = (from: StageNode | null): { x: number; y: number } => {
    const origin = { x: 0, y: 0 };
    for (let owner = from; owner && owner !== container; owner = owner.parent) {
      origin.x += owner.box.x;
      origin.y += owner.box.y;
    }
    return origin;
  };
  const depthOf = (node: StageNode): number => (node === container || !node.parent ? 0 : 1 + depthOf(node.parent));
  for (const [owner, parts] of [...pieces].sort(([a], [b]) => depthOf(a) - depthOf(b))) {
    const [left, top] = [Math.min(...parts.map((part) => part.left)), Math.min(...parts.map((part) => part.top))];
    const around = originOf(owner.parent);
    owner.box = { x: left - around.x, y: top - around.y, width: Math.max(...parts.map((part) => part.right)) - left, height: Math.max(...parts.map((part) => part.bottom)) - top };
    owner.fragments = parts.map((part) => ({ x: part.left - left, y: part.top - top, width: part.right - part.left, height: part.bottom - part.top }));
  }
  if (pieces.size) for (const { owner, at } of placed) {
    const { x, y: down } = originOf(owner);
    at.x -= x;
    if (at.y !== undefined) at.y -= down;
    if (at.baseline !== undefined) at.baseline -= down;
  }
  for (const [owner, { left, top, right, bottom }] of spans) {
    const around = originOf(owner.parent);
    owner.inlineBox = pieces.has(owner) ? null : { x: left - around.x, y: top - around.y, width: right - left, height: bottom - top };
  }
  return { width: widest, height: y - origin.y, baseline, marginTop: 0, marginBottom: 0 };
};
