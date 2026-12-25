import { StageNode } from "../dom/node.ts";
import { parseLength, POSITION_KEYWORDS, resolve, splitTop, viewport } from "../values.ts";

export const positionIn = (text: string, room: { width: number; height: number }, size: { width: number; height: number }, node: StageNode): { x: number; y: number } => {
  const words = splitTop(text, " ");
  const vertical = /^(top|bottom)$/.test(words[0]!) || /^(left|right)$/.test(words[1] ?? "");
  const [x = "50%", y = "50%"] = vertical ? [words[1] ?? "50%", words[0]!] : words;
  const read = (word: string, slack: number) => resolve(parseLength(POSITION_KEYWORDS[word] ?? word, { fontSize: node.css.fontSize, viewport }, () => node.fail(`unsupported position "${text}"`)), slack);
  return { x: read(x, room.width - size.width), y: read(y, room.height - size.height) };
};
