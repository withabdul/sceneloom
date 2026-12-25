import type { ChildNode, Document, Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseInline, parseStyleSheet } from "../css/sheet.ts";
import type { Declaration, FontFace, Keyframes, Rule } from "../css/types.ts";
import { SceneError } from "../errors.ts";
import { mediaSeconds } from "../media/video.ts";
import { resolveRelativeStarts } from "../motion/relative-time.ts";
import type { SceneScript } from "../project.ts";
import { REMOTE } from "../remote.ts";
import { elementsOf, lengthOf, numberOf, textOf, urlsIn } from "./elements.ts";
import { locate, sourceFolders } from "./files.ts";
import { readScript } from "./script.ts";

export interface Markup {
  source: string;
  body: ChildNode[];
  elements: Element[];
  rules: Rule[];
  fonts: FontFace[];
  scripts: SceneScript[];
  urls: string[];
  keyframes: Keyframes;
  imports: Record<string, string>;
  styles: Declaration[];
  initial: Map<string, string>;
  variables: Record<string, unknown>;
  families: string[];
  weights: string[];
  faces: Map<string, Set<string>>;
}

const GOOGLE_FONTS = /^(https?:)?\/\/fonts\.googleapis\.com\/css/;
const IMAGE_LENGTH = 3;
export const STRUCTURAL = new Set(["style", "script", "link", "meta", "title", "head", "template", "audio"]);

const wholeDocument = (text: string): string =>
  /^\s*(<!doctype\s+html|<html)/i.test(text) ? text : `<html><head><style>*{margin:0;padding:0;box-sizing:border-box}body{overflow:hidden;background:#000;font-family:"Inter",sans-serif}</style></head><body>${text}</body></html>`;

export const readMarkup = (directory: string, source: string, firstOrder: number): Markup => {
  sourceFolders.add(path.dirname(source));
  const text = readFileSync(path.join(directory, source), "utf8");
  const document: Document = parseDocument(source === "index.html" ? wholeDocument(text) : text);
  const inTemplate = (element: Element): boolean => {
    for (let above = element.parent; above; above = above.parent) if ((above as Element).name === "template") return true;
    return false;
  };
  const standsAlone = elementsOf(document.children).some((element) => element.name !== "html" && element.attribs["data-composition-id"] !== undefined && !inTemplate(element));
  const template = standsAlone ? undefined : elementsOf(document.children).find((element) => element.name === "template");
  const body = template ? template.children : document.children;
  const markup: Markup = { source, body, elements: elementsOf(document.children), rules: [], fonts: [], scripts: [], urls: [], keyframes: new Map(), imports: {}, styles: [], initial: new Map(), variables: {}, families: [], weights: [], faces: new Map() };
  resolveRelativeStarts(markup.elements, source, (element) => mediaLength(element, directory, source));
  for (const element of markup.elements) {
    const declared = element.attribs["data-composition-variables"];
    if (declared) for (const variable of JSON.parse(declared)) if (variable.default !== undefined) markup.variables[variable.id] = variable.default;
  }
  const requestFonts = (address: string) => {
    for (const request of new URL(address.replace(/^\/\//, "https://")).searchParams.getAll("family").flatMap((value) => value.split("|"))) {
      const [family = "", axes = ""] = request.split(":");
      markup.families.push(family.trim());
      markup.weights.push(...(axes.match(/\b[1-9]00\b/g) ?? []));
      const faces = requestedFaces(axes);
      if (faces) markup.faces.set(family.trim().toLowerCase(), new Set([...(markup.faces.get(family.trim().toLowerCase()) ?? []), ...faces]));
    }
  };
  const addLinked = (address: string, origin: string) => {
    if (GOOGLE_FONTS.test(address)) requestFonts(address);
    else addSheet(readFileSync(locate(directory, origin, address), "utf8"), address);
  };
  const addSheet = (text: string, origin: string) => {
    const placed = REMOTE.test(origin) ? text.replace(/url\(\s*(["']?)(?!data:|#|https?:|\/\/)([^"')]+)\1\s*\)/g, (_, quote: string, reference: string) => `url(${quote}${new URL(reference, new URL(origin, "https://localhost"))}${quote})`) : text;
    const sheet = parseStyleSheet(placed, origin, firstOrder + markup.rules.length);
    for (const address of sheet.imports) addLinked(address, origin);
    for (const [name, value] of sheet.initial) markup.initial.set(name, value);
    markup.rules.push(...sheet.rules);
    markup.styles.push(...sheet.rules.flatMap((rule) => rule.declarations));
    markup.fonts.push(...sheet.fonts);
    for (const [name, frames] of sheet.keyframes) markup.keyframes.set(name, frames);
    markup.urls.push(...sheet.rules.flatMap((rule) => rule.declarations.flatMap(({ value }) => urlsIn(value))));
  };
  for (const element of elementsOf(body)) {
    markup.urls.push(...urlsIn(element.attribs.style ?? ""));
    markup.styles.push(...parseInline(element.attribs.style ?? "", source));
    if (element.name === "img" && element.attribs.src) markup.urls.push(element.attribs.src);
    if (element.name === "style") addSheet(textOf(element), source);
    else if (element.name === "script" && element.attribs.type === "importmap") Object.assign(markup.imports, JSON.parse(textOf(element)).imports);
    else if (element.name === "script" && element.attribs.type && !/^(module|text\/javascript|application\/javascript)$/.test(element.attribs.type)) continue;
    else if (element.name === "script") markup.scripts.push(readScript(element, directory, source));
    else if (element.name === "link" && element.attribs.rel === "stylesheet") {
      const { href = "" } = element.attribs;
      addLinked(href, source);
    }
  }
  return markup;
};

const mediaLength = (element: Element, directory: string, source: string): number => {
  const usual = (): number => {
    const { src, "data-composition-src": page } = element.attribs;
    if (element.name === "img") return IMAGE_LENGTH;
    if (page) return numberOf(compositionRoot(readMarkup(directory, page, 0)), "data-duration", page, Infinity);
    if (!/^(video|audio)$/.test(element.name) || !src) return Infinity;
    return (mediaSeconds(locate(directory, source, src)) - numberOf(element, "data-media-start", source, 0)) / numberOf(element, "data-playback-rate", source, 1);
  };
  return lengthOf(element, source, Infinity) < Infinity ? lengthOf(element, source, Infinity) : usual();
};

const requestedFaces = (axes: string): string[] | null => {
  const [, names = "", tuples = ""] = axes.match(/^([\w,]+)@([\d.,;]+)$/) ?? [];
  const order = names.split(",");
  if (!order.includes("wght") || tuples.includes("..")) return null;
  return tuples.split(";").map((tuple) => {
    const values = tuple.split(",");
    return `${values[order.indexOf("wght")]}${values[order.indexOf("ital")] === "1" ? "-italic" : ""}`;
  });
};

export const compositionRoot = (markup: Markup): Element => {
  const root = elementsOf(markup.body).find((element) => element.name !== "html" && element.attribs["data-composition-id"]);
  if (root) return root;
  const body = elementsOf(markup.body).find((element) => element.name === "body") ?? elementsOf(markup.body).find((element) => !STRUCTURAL.has(element.name) && element.name !== "html");
  if (!body) throw new SceneError(markup.source, "the page has no elements");
  return body;
};
