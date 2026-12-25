import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { Project } from "../project.ts";

const STORE = path.join(homedir(), ".sceneloom", "fonts");
const SHARED = path.join(homedir(), ".cache", "hyperframes", "fonts");
const SERVICE = "https://fonts.googleapis.com/css2";
const PATIENCE = 15_000;

const folderOf = (family: string): string => path.join(STORE, family.toLowerCase().replace(/[^a-z0-9]+/g, "-"));

export const storedFonts = (family: string, faces?: Set<string>): { family: string; file: string }[] => {
  const folder = folderOf(family);
  const names = existsSync(folder) ? readdirSync(folder).filter((name) => /\.(ttf|otf|woff2?)$/.test(name)) : [];
  const requested = names.filter((name) => faces?.has(path.parse(name).name));
  return (requested.length ? requested : names).map((name) => ({ family, file: path.join(folder, name) }));
};

const download = async (family: string, weight: string, italic: boolean): Promise<boolean> => {
  const axes = italic ? `:ital,wght@1,${weight}` : `:wght@${weight}`;
  const sheet = await fetch(`${SERVICE}?family=${encodeURIComponent(family).replaceAll("%20", "+")}${axes}`, { signal: AbortSignal.timeout(PATIENCE), headers: { "user-agent": "Mozilla/4.0" } });
  if (sheet.status === 400 && existsSync(folderOf(family))) writeFileSync(path.join(folderOf(family), `${weight}${italic ? "-italic" : ""}.none`), "");
  if (!sheet.ok) return false;
  const address = (await sheet.text()).match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/)?.[1];
  if (!address) return false;
  const font = await fetch(address, { signal: AbortSignal.timeout(PATIENCE) });
  if (!font.ok) return false;
  mkdirSync(folderOf(family), { recursive: true });
  writeFileSync(path.join(folderOf(family), `${weight}${italic ? "-italic" : ""}.ttf`), new Uint8Array(await font.arrayBuffer()));
  return true;
};

const borrow = (family: string): boolean => {
  const folder = folderOf(family);
  const shared = path.join(SHARED, path.basename(folder));
  if (!existsSync(shared)) return false;
  cpSync(shared, folder, { recursive: true });
  return storedFonts(family).length > 0;
};

const lacking = (family: string, project: Project): { weight: string; italic: boolean }[] => {
  const folder = folderOf(family);
  const names = new Set(existsSync(folder) ? readdirSync(folder) : []);
  if (names.size && ![...names].some((name) => /^[1-9]00(-italic)?\.(ttf|none)$/.test(name))) return [];
  const requested = [...(project.fontFaces.get(family.toLowerCase()) ?? [])].map((face) => ({ weight: face.slice(0, 3), italic: face.endsWith("-italic") }));
  const used = project.fontWeights.flatMap((weight) => [{ weight, italic: false }, ...(project.usesItalic ? [{ weight, italic: true }] : [])]);
  return (requested.length ? requested : used).filter(({ weight, italic }) => {
    const name = `${weight}${italic ? "-italic" : ""}`;
    return !names.has(`${name}.ttf`) && !names.has(`${name}.none`);
  });
};

export const fetchFonts = async (project: Project): Promise<{ added: string[]; missing: string[] }> => {
  const result = { added: [] as string[], missing: [] as string[] };
  const declared = new Set(project.fonts.map(({ family }) => family.toLowerCase()));
  if (project.families.every((family) => declared.has(family.toLowerCase()) && lacking(family, project).length === 0)) return result;
  const { missingFonts } = await import("./fonts.ts");
  const missing = new Set(missingFonts(project));
  for (const family of project.families) {
    const stored = storedFonts(family).length > 0;
    if (!missing.has(family) && !stored) continue;
    const absent = lacking(family, project);
    if (!absent.length) continue;
    const found = (await Promise.allSettled(absent.map(({ weight, italic }) => download(family, weight, italic)))).some((outcome) => outcome.status === "fulfilled" && outcome.value);
    if (stored) {
      if (found) result.added.push(family);
      continue;
    }
    result[found || borrow(family) ? "added" : "missing"].push(family);
  }
  return result;
};

export const missingFontMessage = (family: string): string => `font "${family}" was not found here or on Google Fonts, so another font is used; add an @font-face with a local file`;
