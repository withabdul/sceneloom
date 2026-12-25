import type { Element } from "domhandler";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { SceneScript } from "../project.ts";
import { REMOTE } from "../remote.ts";
import { textOf } from "./elements.ts";
import { locate } from "./files.ts";

const GSAP_CORE = /(^|\/)gsap(-[\d.]+)?(\.min)?\.js$/;
const GSAP_PLUGIN = /\/gsap(@[\w.-]+)?\/(dist\/)?([A-Z]\w+)(\.min)?\.js$/;
const LOTTIE = /\blottie(_\w+)?(\.min)?\.js$/;
export const THREE_GLOBAL = /\/three(\.js)?(@[\w.-]+|\/[\w.-]+)?\/(build\/)?three(\.min)?\.js$/;

export const readScript = (element: Element, directory: string, source: string): SceneScript => {
  const { src, type } = element.attribs;
  const kind = type === "module" ? "module" : "classic";
  const file = path.join(directory, source);
  if (!src) return { source, code: textOf(element), kind, file };
  if (GSAP_CORE.test(src)) return { source: src, code: null, kind: "classic", file };
  const plugin = src.match(GSAP_PLUGIN)?.[3];
  if (plugin) return { source: src, code: plugin, kind: "gsap", file };
  if (LOTTIE.test(src)) return { source: src, code: null, kind: "lottie", file };
  if (THREE_GLOBAL.test(src) && !REMOTE.test(src)) return { source: src, code: null, kind: "three", file };
  const located = locate(directory, source, src);
  return { source: src, code: readFileSync(located, "utf8"), kind, file: located };
};
