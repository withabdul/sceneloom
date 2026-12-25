import path from "node:path";
import { GlobalFonts } from "@napi-rs/canvas";
import { canonicalFont, isGenericFont } from "./font-aliases.ts";
import { splitTop } from "../values.ts";

export interface FontFile {
  family: string;
  file: string;
  weight?: string;
  style?: string;
}

interface Face {
  alias: string;
  from: number;
  to: number;
  italic: boolean;
}

const NAMED: Record<string, number> = { normal: 400, bold: 700, lighter: 300, bolder: 700 };
const faces = new Map<string, Face[]>();
const aliases = new Map<string, string>();
const chosen = new Map<string, { family: string; variable: boolean }>();
const mapped = new Map<string, string>();

const nameOf = (family: string): string => family.trim().replace(/^["']|["']$/g, "").toLowerCase();
const weightOf = (weight: string): number => NAMED[weight] ?? (Number(weight) || 400);

export const registerFace = ({ family, file, weight, style }: FontFile): boolean => {
  const key = `${nameOf(family)}|${file}|${weight ?? ""}|${style ?? ""}`;
  if (aliases.has(key)) return true;
  const alias = `sceneloom-face-${aliases.size}`;
  if (!GlobalFonts.registerFromPath(file, alias)) return false;
  if (!canonicalFont(family) && !isGenericFont(family)) GlobalFonts.registerFromPath(file, family);
  aliases.set(key, alias);
  const own = GlobalFonts.families.find((item) => item.family === alias)?.styles[0];
  const [from, to] = (weight ?? path.basename(file).match(/^([1-9]00)\b/)?.[1] ?? String(own?.weight ?? 400)).trim().split(/\s+/).map(weightOf);
  const face = { alias, from: from!, to: to ?? from!, italic: style ? /italic|oblique/.test(style) : /italic/i.test(path.basename(file)) || own?.style === "italic" };
  faces.set(nameOf(family), [...(faces.get(nameOf(family)) ?? []), face]);
  chosen.clear();
  mapped.clear();
  return true;
};

const distanceOf = (face: Face, wanted: number): number => {
  if (wanted >= face.from && wanted <= face.to) return 0;
  const nearest = wanted < face.from ? face.from : face.to;
  const gap = Math.abs(nearest - wanted);
  if (wanted >= 400 && wanted <= 500) return nearest > wanted && nearest <= 500 ? gap : nearest < wanted ? 1000 + gap : 2000 + gap;
  return (wanted < 400 ? nearest < wanted : nearest > wanted) ? gap : 1000 + gap;
};

export const faceFor = (families: string, weight: string, style: string): { family: string; variable: boolean } => {
  if (!faces.size) return { family: families, variable: false };
  const key = `${weight}|${style}|${families}`;
  const known = chosen.get(key);
  if (known) return known;
  const wanted = weightOf(weight);
  const italic = /italic|oblique/.test(style);
  let variable = false;
  const family = splitTop(families, ",").map((name, index) => {
    const options = index && isGenericFont(nameOf(name)) ? undefined : faces.get(nameOf(name));
    if (!options) return name.trim();
    const best = [...options].sort((a, b) => Number(a.italic !== italic) - Number(b.italic !== italic) || distanceOf(a, wanted) - distanceOf(b, wanted))[0]!;
    variable ||= best.to > best.from;
    return best.alias;
  }).join(", ");
  const result = { family, variable };
  chosen.set(key, result);
  return result;
};

const SHORTHAND = /^((?:(?!\d*\.?\d+(?:px|pt|em|rem|%))\S+\s+)*)(\d*\.?\d+(?:px|pt|em|rem|%)(?:\s*\/\s*\S+)?)\s+(.+)$/;

export const mapFont = (font: string): string => {
  if (!faces.size) return font;
  const known = mapped.get(font);
  if (known !== undefined) return known;
  const [, words = "", size, families] = font.trim().match(SHORTHAND) ?? [];
  const weight = words.match(/\b([1-9]\d{0,2}|1000|bold|bolder|lighter)\b/)?.[1] ?? "400";
  const result = size && families ? `${words}${size} ${faceFor(families, weight, words).family}` : font;
  mapped.set(font, result);
  return result;
};
