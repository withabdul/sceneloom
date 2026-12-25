import { parseFont, unquote } from "../css/syntax.ts";
import type { FontFile } from "../fonts/faces.ts";
import { canonicalFont, genericFont } from "../fonts/font-aliases.ts";
import { notice } from "../notices.ts";
import type { Project } from "../project.ts";
import { splitTop } from "../values.ts";
import type { Markup } from "./markup.ts";
import { LOADS, WEBGL, WEBGPU } from "./needs.ts";
import { THREE_GLOBAL } from "./script.ts";

const GENERIC = /^(helvetica( neue)?|arial( black)?|menlo|monaco|consolas|courier( new)?|times( new roman)?|georgia|sf (mono|pro.*)|sfmono-regular|iowan old style|palatino.*|segoe ui.*|apple color emoji|noto color emoji|cambria|charter|avenir.*|futura|lucida.*|verdana|tahoma|impact|math|emoji|fangsong|serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[\w-]+|inherit|initial|unset|-apple-system|blinkmacsystemfont)$/i;

export const createCollector = (project: Project, found: (source: string, reference: string) => string | null) => {
  const fonts = new Map<string, FontFile>();
  const customValues = new Map<string, string[]>();
  const familyLists = (value: string, depth = 0): string[] => {
    const found = value.match(/^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)/);
    if (!found || depth > 6) return [value];
    return [...(customValues.get(found[1]!) ?? []), ...(found[2] ? [found[2].trim()] : [])].flatMap((item) => familyLists(item, depth + 1));
  };

  const collectFiles = (markup: Markup) => {
    for (const { property, value } of markup.styles) if (property.startsWith("--")) customValues.set(property, [...(customValues.get(property) ?? []), value.trim()]);
    for (const { family, url, weight, style } of markup.fonts) {
      const file = found(markup.source, url);
      if (file) fonts.set(`${family}:${weight}:${style}:${file}`, { family, file, weight, style });
    }
    for (const url of markup.urls) {
      if (url.startsWith("#")) continue;
      const file = url.startsWith("data:") ? url : found(markup.source, url);
      const existing = project.images.get(url);
      if (existing && file && existing !== file) notice(`${markup.source}: "${url}" points to two different files; use a path from the project folder`);
      else if (file) project.images.set(url, file);
    }
  };

  const collectFamilies = (markup: Markup) => {
    const styles = markup.styles.flatMap((style) => (style.property === "font-family" ? familyLists(style.value).map((value) => ({ ...style, value })) : [style]));
    for (const { property, value } of styles) {
      const list = property === "font-family" || property.startsWith("--") && /^["'][^"']+["']\s*(,|$)/.test(value) ? value : property === "font" ? (parseFont(value)?.family ?? "") : "";
      const family = unquote(list.split(",")[0]!);
      for (const [index, name] of splitTop(list, ",").map((item) => unquote(item.trim())).entries()) {
        const canonical = canonicalFont(name) ?? (index === 0 ? genericFont(name) : null);
        if (!canonical) continue;
        project.standIns.set(name, canonical);
        if (!project.families.includes(canonical)) project.families.push(canonical);
      }
      if (family && !canonicalFont(family) && !GENERIC.test(family) && !family.startsWith("var(") && !project.families.includes(family)) project.families.push(family);
      const weight = property === "font-weight" ? value : property === "font" ? value.match(/\b[1-9]00\b/)?.[0] : undefined;
      if (weight && /^[1-9]00$/.test(weight) && !project.fontWeights.includes(weight)) project.fontWeights.push(weight);
      project.usesItalic ||= /^font(-style)?$/.test(property) && value.includes("italic");
    }
  };

  const collect = (markup: Markup) => {
    collectFiles(markup);
    for (const [name, frames] of markup.keyframes) project.keyframes.set(name, frames);
    Object.assign(project.imports, markup.imports);
    for (const family of markup.families) if (!project.families.includes(family)) project.families.push(family);
    for (const [family, faces] of markup.faces) project.fontFaces.set(family, new Set([...(project.fontFaces.get(family) ?? []), ...faces]));
    for (const weight of markup.weights) if (!project.fontWeights.includes(weight)) project.fontWeights.push(weight);
    collectFamilies(markup);
    for (const { name, attribs } of markup.elements) if (name === "hf-audio-group" && attribs.id) {
      project.soundGroups.set(attribs.id, { volume: Number(attribs["data-volume"] ?? 1), hidden: attribs["data-hidden"] !== undefined, chain: attribs["data-fx-chain"], automation: attribs["data-automation"] });
    }
    const marked = (name: string) => markup.elements.some(({ attribs }) => attribs[name] !== undefined) || markup.scripts.some(({ code }) => code?.includes(name));
    project.effects.graded ||= marked("data-color-grading");
    project.effects.chained ||= marked("data-vfx-chain");
    project.needsNode ||= project.effects.graded || project.effects.chained;
    project.needsGpu ||= markup.scripts.some(({ code }) => WEBGPU.test(code ?? "")) || Object.values(markup.imports).some((address) => WEBGPU.test(address));
    project.needsNode ||= project.needsGpu || markup.scripts.some(({ kind, code, source }) => kind === "module" || kind === "three" || THREE_GLOBAL.test(source) || WEBGL.test(code ?? "") || LOADS.test(code ?? ""));
  };
  return { fonts, collect };
};
