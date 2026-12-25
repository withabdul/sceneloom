import { measureText } from "./text-metrics.ts";
import { holdsTogether, isContent, isSpace } from "./tokens.ts";
import type { Token } from "./types.ts";

export const breakLines = (tokens: Token[], roomOn: (line: number) => number, wraps: boolean): Token[][] => {
  const lines: Token[][] = [[]];
  let width = 0;
  let unit: Token[] = [];
  let starts: Token[] = [];
  let last: Token | null = null;
  const place = (items: Token[]) => {
    lines.at(-1)!.push(...items);
    for (const item of items) if (item.kind !== "break") width += item.width;
  };
  const flush = () => {
    if (!unit.length) return;
    const wide = unit.reduce((sum, item) => sum + (item.kind === "break" ? 0 : item.width), 0);
    if (wraps && lines.at(-1)!.some(isContent) && width + wide > roomOn(lines.length - 1) + 0.01) {
      lines.push([]);
      width = 0;
    }
    place(unit);
    unit = [];
  };
  for (const token of tokens) {
    if (token.kind === "break") {
      flush();
      lines.push([]);
      width = 0;
      last = null;
    } else if (token.kind === "edge") {
      if (token.start) starts.push(token);
      else if (starts.length) starts.push(token);
      else if (unit.length) unit.push(token);
      else place([token]);
    } else if (isSpace(token) && !holdsTogether(token)) {
      flush();
      place(starts);
      starts = [];
      if (lines.at(-1)!.some(isContent)) place([token]);
      last = token;
    } else {
      const boundary = !last || last.kind === "box" || token.kind === "box" || (isSpace(last) && !holdsTogether(last)) || (token.kind === "text" && token.soft);
      if (boundary) flush();
      unit.push(...starts, token);
      starts = [];
      last = token;
    }
  }
  flush();
  place(starts);
  for (const line of lines) {
    const end = line.findLastIndex(isContent);
    if (end >= 0 && isSpace(line[end]!)) line.splice(end, 1);
  }
  return lines;
};

export const mergeText = (line: Token[]): Exclude<Token, { kind: "break" }>[] => {
  const merged: Exclude<Token, { kind: "break" }>[] = [];
  for (const token of line) {
    if (token.kind === "break") continue;
    const previous = merged.at(-1);
    if (token.kind === "text" && previous?.kind === "text" && previous.owner === token.owner) {
      previous.text += token.text;
      previous.width = measureText(previous.text, previous.owner.css);
    } else {
      merged.push({ ...token });
    }
  }
  return merged;
};
