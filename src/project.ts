import { Element, isTag, isText, Text } from "domhandler";
import path from "node:path";
import type { Keyframes, Rule } from "./css/types.ts";
import { StageNode } from "./dom/node.ts";
import { SceneError } from "./errors.ts";
import type { FontFile } from "./fonts/faces.ts";
import { storedFonts } from "./fonts/font-store.ts";
import { project } from "./geometry/space.ts";
import { probeVideo } from "./media/video.ts";
import { notice } from "./notices.ts";
import { REMOTE } from "./remote.ts";
import { createCollector } from "./scene/collect.ts";
import { elementsOf, lengthOf, numberOf } from "./scene/elements.ts";
import { findFile, locate } from "./scene/files.ts";
import { compositionRoot, type Markup, readMarkup, STRUCTURAL } from "./scene/markup.ts";
import { pinsOf } from "./scene/pins.ts";
import { addSound, type Clock, rateOf, startOf } from "./scene/sounds.ts";
import { type LanePoint, type Rate, timeAtSource } from "./sound/automation.ts";
import { viewport } from "./values.ts";

export interface AudioTrack {
  file: string;
  start: number;
  duration: number;
  offset: number;
  volume: number | LanePoint[];
  fadeIn: number;
  fadeOut: number;
  rate: Rate;
  loop: boolean;
  chain?: string;
  automation?: string;
  group?: string;
}

interface SoundGroup {
  volume: number;
  hidden: boolean;
  chain?: string;
  automation?: string;
}

export interface SceneScript {
  source: string;
  code: string | null;
  kind: "classic" | "module" | "three" | "gsap" | "lottie";
  file: string;
}

export interface Composition {
  id: string;
  innerId: string | null;
  root: StageNode;
  scripts: SceneScript[];
  variables: Record<string, unknown>;
}

export interface Project {
  directory: string;
  width: number;
  height: number;
  duration: number;
  measured: boolean;
  fps: number;
  background: string;
  body: StageNode | null;
  root: StageNode;
  main: Composition;
  scenes: Map<StageNode, Composition>;
  audio: AudioTrack[];
  fonts: FontFile[];
  families: string[];
  fontWeights: string[];
  fontFaces: Map<string, Set<string>>;
  usesItalic: boolean;
  images: Map<string, string>;
  keyframes: Keyframes;
  imports: Record<string, string>;
  variables: Record<string, unknown>;
  overrides: Record<string, unknown>;
  loose: Map<string, StageNode>;
  templates: StageNode[];
  standIns: Map<string, string>;
  needsNode: boolean;
  effects: { graded: boolean; chained: boolean };
  soundGroups: Map<string, SoundGroup>;
  soundChain?: string;
  needsGpu: boolean;
}

export const settleLength = (project: Project, timeline: number): void => {
  if (!project.measured) return;
  const known = [project.duration, timeline].filter(Number.isFinite);
  if (!known.length || Math.max(...known) <= 0) throw new SceneError("index.html", "the video length is not known; add data-duration to the main element");
  project.duration = Math.max(...known);
  project.measured = false;
  for (const track of project.audio) track.duration = Math.min(track.duration, project.duration - track.start);
};

const sparingMountedRoot = (rules: Rule[], id: string | undefined): Rule[] => {
  if (!id) return rules;
  const owned = new RegExp(`#${id.replace(/[^\w-]/g, "\\$&")}(?![\\w-])(?=[^\\s>+~,]*(?:\\s*>|\\s*$))`, "g");
  return rules.map((rule) => (rule.selector.includes(`#${id}`) ? { ...rule, selector: rule.selector.replace(owned, "$&:not([data-mounted-root])") } : rule));
};

const declareVariables = (scope: Map<string, string>, initial: Map<string, string>, values: Record<string, unknown>): void => {
  for (const [name, value] of initial) if (!scope.has(name)) scope.set(name, value);
  for (const [id, value] of Object.entries(values)) {
    const text = value !== null && typeof value === "object" ? (value as { name?: unknown }).name : value;
    if (/^(string|number|boolean)$/.test(typeof text)) scope.set(`--${id}`, String(text).replace(/[;{}<>\r\n]/g, ""));
  }
};

export const readProject = (directory: string, overrides: Record<string, unknown> = {}): Project => {
  const index = readMarkup(directory, "index.html", 0);
  const elements = elementsOf(index.body);
  const rootElement = compositionRoot(index);
  const width = numberOf(rootElement, "data-width", index.source, 1920);
  const height = numberOf(rootElement, "data-height", index.source, 1080);
  Object.assign(viewport, { width, height });
  const variables = Object.assign(index.variables, overrides);
  const furthestEnd = (): number => {
    const ends = elements.filter((element) => element !== rootElement && element.attribs["data-duration"]).map((element) => (Number(element.attribs["data-start"]) || 0) + Number(element.attribs["data-duration"]));
    return Math.max(0, ...ends.filter(Number.isFinite)) || Infinity;
  };

  const project: Project = {
    directory,
    width,
    height,
    duration: numberOf(rootElement, "data-duration", index.source, furthestEnd()),
    measured: !Number.isFinite(Number(rootElement.attribs["data-duration"] ?? NaN)),
    fps: numberOf(rootElement, "data-fps", index.source, 30),
    background: "#ffffff",
    body: null,
    root: null!,
    main: null!,
    scenes: new Map(),
    audio: [],
    fonts: [],
    families: [],
    fontWeights: ["400", "700"],
    fontFaces: new Map(),
    usesItalic: false,
    images: new Map(),
    keyframes: new Map(),
    imports: {},
    variables,
    overrides,
    loose: new Map(),
    templates: [],
    standIns: new Map(),
    needsNode: false,
    effects: { graded: false, chained: false },
    soundGroups: new Map(),
    soundChain: rootElement.attribs["data-fx-chain"],
    needsGpu: false,
  };

  const found = (source: string, reference: string): string | null => findFile(directory, source, reference);
  const { fonts, collect } = createCollector(project, found);
  const keepLoose = (list: Element[], source: string) => {
    for (const element of list) {
      if (!element.attribs.id || !STRUCTURAL.has(element.name)) continue;
      const node = new StageNode(element, source, { rules: [], variables: new Map() });
      node.contents = element.children.flatMap((child) => (isText(child) ? [child.data] : []));
      node.compute();
      node.attached = false;
      project.loose.set(element.attribs.id, node);
    }
  };
  collect(index);
  keepLoose(elements, index.source);

  const build = (element: Element, parent: StageNode | null, markup: Markup, rules: Rule[], inherited: Map<string, string>, depth: number, clock: Clock): StageNode => {
    const scope = new Map(inherited);
    const node = new StageNode(element, markup.source, { rules, variables: scope });
    node.parent = parent;
    if (!parent) node.ancestor = project.body?.css ?? null;
    node.compositionId = element.attribs["data-composition-id"] ?? null;
    if (parent && element.attribs["data-start"] !== undefined) {
      node.timing = { start: numberOf(element, "data-start", markup.source), duration: lengthOf(element, markup.source, Infinity) };
      if (node.compositionId) node.timing = { ...node.timing, offset: numberOf(element, "data-playback-start", markup.source, numberOf(element, "data-media-start", markup.source, 0)), rate: numberOf(element, "data-playback-rate", markup.source, 1) };
    }
    const textVariable = element.attribs["data-var-text"];
    if (textVariable && markup.variables[textVariable] !== undefined) element.children = [new Text(String(markup.variables[textVariable]))];
    const sourceVariable = element.attribs["data-var-src"];
    if (sourceVariable && markup.variables[sourceVariable]) {
      element.attribs.src = String(markup.variables[sourceVariable]);
      if (element.name === "img" && !project.images.has(element.attribs.src)) project.images.set(element.attribs.src, locate(directory, markup.source, element.attribs.src));
    }
    const reference = element.attribs["data-composition-src"];
    node.pinned = pinsOf(element, markup.source, width, height);
    node.compute();

    if (reference) {
      if (depth > 8) throw new SceneError(markup.source, "compositions are nested too deeply");
      const inner = readMarkup(directory, reference, 100_000 * (depth + 1));
      collect(inner);
      const box = compositionRoot(inner);
      for (const rule of inner.rules) if (/^(html|body|:root)$/i.test(rule.selector.trim()) && !/^(html|body)$/.test(box.name)) {
        box.attribs["data-composition-box"] = reference;
        rule.selector = `[data-composition-box="${reference}"]`;
      }
      keepLoose(inner.elements, inner.source);
      const values = { ...inner.variables, ...JSON.parse(element.attribs["data-variable-values"] ?? "{}") };
      declareVariables(scope, inner.initial, values);
      if (box.attribs["data-composition-id"]) box.attribs["data-mounted-root"] = "";
      const root = build(box, node, { ...inner, variables: values }, [...sparingMountedRoot(index.rules, box.attribs.id), ...inner.rules], scope, depth + 1, { start: clock.start + (node.timing?.start ?? 0) - (node.timing?.offset ?? 0), from: clock.start + (node.timing?.start ?? 0), end: Math.min(clock.end, clock.start + (node.timing?.start ?? 0) + (node.timing?.duration ?? Infinity)) });
      const innerId = root.compositionId;
      root.compositionId = null;
      root.timing = null;
      node.link(root);
      project.scenes.set(node, { id: node.compositionId!, innerId, root: node, scripts: inner.scripts, variables: values });
      return node;
    }
    if (element.name === "iframe") {
      const { src = "" } = element.attribs;
      if (!src || REMOTE.test(src)) {
        if (src) notice(`${markup.source}: <iframe> pages from the internet are not drawn: ${src}`);
        return node;
      }
      const inner = readMarkup(directory, path.relative(directory, locate(directory, markup.source, src)).replaceAll("\\", "/"), 100_000 * (depth + 1));
      collect(inner);
      const page = inner.elements.find((candidate) => candidate.name === "body");
      const box = new Element("div", { ...page?.attribs, "data-page-box": src }, page?.children ?? inner.body);
      const rules = inner.rules.map((rule) => ({ ...rule, selector: rule.selector.split(",").map((part) => part.trim().replace(/^(html\s+body|html\s*>\s*body|html|body|:root)(?![\w-])/i, `[data-page-box="${src}"]`)).join(", ") }));
      const root = build(box, node, inner, rules, new Map(), depth + 1, clock);
      node.link(root);
      project.scenes.set(node, { id: node.compositionId ?? `frame-${project.scenes.size}`, innerId: root.compositionId, root: node, scripts: inner.scripts, variables: {} });
      return node;
    }
    if (element.name === "video") {
      const { muted, loop, src } = element.attribs;
      const reference = src ?? elementsOf(element.children).find((child) => child.name === "source")?.attribs.src;
      if (!reference) return node;
      const file = found(markup.source, reference);
      if (!file) return node;
      const info = probeVideo(file, markup.source);
      const clip = { info, offset: numberOf(element, "data-media-start", markup.source, 0), rate: rateOf(element, markup.source), loop: loop !== undefined };
      node.video = clip;
      const natural = loop === undefined ? timeAtSource(clip.rate, info.duration - clip.offset) : Infinity;
      node.timing = { start: startOf(element, markup.source, clock), duration: lengthOf(element, markup.source, natural) };
      if (info.hasAudio && (muted === undefined || element.attribs["data-has-audio"] === "true")) addSound(project.audio, element, info.file, markup.source, clock, node.timing.duration, clip.loop);
      return node;
    }
    if (element.name === "svg") {
      node.becomeVector();
      return node;
    }

    for (const child of element.children) {
      if (isText(child)) node.link(child.data);
      else if (isTag(child) && child.name === "audio") {
        const file = child.attribs.src ? found(markup.source, child.attribs.src) : null;
        if (file) addSound(project.audio, child, file, markup.source, clock, lengthOf(child, markup.source, project.duration), child.attribs.loop !== undefined);
      } else if (isTag(child) && (child.name === "template" || !STRUCTURAL.has(child.name))) node.link(build(child, node, markup, rules, scope, depth, clock));
    }
    return node;
  };

  const scope = new Map<string, string>();
  declareVariables(scope, index.initial, variables);
  for (const name of ["html", "body"]) {
    const element = elements.find((candidate) => candidate.name === name);
    if (!element) continue;
    const node = new StageNode(element, index.source, { rules: index.rules, variables: scope });
    node.ancestor = project.body?.css ?? null;
    node.compute();
    node.box = { x: 0, y: 0, width, height };
    project.background = node.css.backgroundColor ?? project.background;
    project.body = node;
  }
  project.root = build(rootElement, null, index, index.rules, scope, 0, { start: 0, end: project.duration });
  const inRoot = new Set(elementsOf(rootElement.children));
  project.templates = elements.filter((element) => element.name === "template" && !inRoot.has(element)).map((element) => build(element, null, index, index.rules, scope, 0, { start: 0, end: 0 }));
  project.main = { id: project.root.compositionId ?? "main", innerId: null, root: project.root, scripts: index.scripts, variables };
  project.fonts = [...fonts.values()];
  const declared = new Set(project.fonts.map(({ family }) => family.toLowerCase()));
  for (const family of project.families) if (!declared.has(family.toLowerCase())) project.fonts.push(...storedFonts(family, project.fontFaces.get(family.toLowerCase())));
  for (const [name, canonical] of project.standIns) {
    if (declared.has(name.toLowerCase())) continue;
    project.fonts.push(...project.fonts.filter(({ family }) => family.toLowerCase() === canonical.toLowerCase()).map((font) => ({ ...font, family: name })));
  }
  return project;
};
