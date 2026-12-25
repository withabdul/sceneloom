import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const WEBGL = /["'`](?:experimental-)?webgl2?["'`]|\bTHREE\b/;
const EFFECTS = /data-(color-grading|vfx-chain)/;
export const LOADS = /\bfetch\s*\(|\bnew Image\b|XMLHttpRequest|\bd3\.(json|csv|tsv|text|xml)\s*\(/;
export const WEBGPU = /navigator\.gpu|["'`]webgpu["'`]|three\.webgpu|three\/(webgpu|tsl)|WebGPURenderer/;

export const looksLikeWebgl = (directory: string): boolean =>
  ["index.html", ...["compositions", "assets"].flatMap((folder) => {
    const location = path.join(directory, folder);
    return existsSync(location) ? readdirSync(location).filter((name) => /\.(html|js)$/.test(name)).map((name) => path.join(folder, name)) : [];
  })].some((file) => {
    const location = path.join(directory, file);
    if (!existsSync(location)) return false;
    const text = readFileSync(location, "utf8");
    return EFFECTS.test(text) || WEBGL.test(text) || LOADS.test(text) || WEBGPU.test(text) || text.includes("data-requires-webgpu") || /<script[^>]+type=["']module/.test(text);
  });
