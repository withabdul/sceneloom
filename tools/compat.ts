import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cached } from "../src/remote.ts";

interface Result {
  name: string;
  error: string | null;
  warnings: string[];
  likeness?: number | null;
}

interface Case {
  name: string;
  directory: string;
  time: number;
  reference: string | null;
}

const [corpus, filter = "", limitText = "9999"] = process.argv.slice(2);
if (!corpus) throw new Error("usage: bun tools/compat.ts <hyperframes checkout> [name filter] [limit]");
const WORK = path.resolve("renders/compat");
const DOWNLOADS = path.resolve("renders/downloads");
const ENGINE = path.join(WORK, "engine");
const PARALLEL = 4;
const PATIENCE = 150_000;
const MOUNTED = process.env.MOUNTED === "1";

const attribute = (html: string, name: string): number | null => {
  const value = Number(html.match(new RegExp(`data-${name}=["']([\\d.]+)["']`))?.[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
};

const asOverlay = (html: string): string => {
  const staged = html
    .replace("background: transparent", "background: #1a1a2e")
    .replace(/bottom:\s*\d+px;\s*\n(\s*)left:\s*50%;\s*\n(\s*)transform:\s*translateX\(-50%\)/, "top: 50%;\n$1left: 50%;\n$2transform: translate(-50%, -50%)");
  return /margin-top:\s*-[3-9]\d\dpx/.test(staged) ? staged.replace(/(<body[^>]*>)/, "$1\n<style>body { transform: scale(0.55); transform-origin: center center; }</style>") : staged;
};

const stageItem = (kind: string, name: string): Case | null => {
  const source = path.join(corpus, "registry", kind, name);
  const manifest = path.join(source, "registry-item.json");
  if (!existsSync(manifest)) return null;
  const item = JSON.parse(readFileSync(manifest, "utf8"));
  const directory = path.join(WORK, `${kind}-${name}`);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const demo = ["index.html", "demo.html"].find((file) => existsSync(path.join(source, file)));
  if (demo) {
    cpSync(source, directory, { recursive: true });
    if (demo !== "index.html") cpSync(path.join(source, demo), path.join(directory, "index.html"));
  }
  for (const file of item.files ?? []) {
    const beside = path.join(source, file.path);
    let from = beside;
    if (!existsSync(beside) && file.url) {
      try {
        from = cached(file.url, name, DOWNLOADS);
      } catch {
        continue;
      }
    }
    if (!existsSync(from)) continue;
    for (const place of new Set([file.path, file.target ?? file.path])) cpSync(from, path.join(directory, place), { recursive: true });
  }
  const index = path.join(directory, "index.html");
  if (!demo) {
    const main = item.files.find((file: { type: string }) => file.type === "hyperframes:composition");
    if (!main) return null;
    const html = readFileSync(path.join(source, main.path), "utf8");
    const { width = 1920, height = 1080 } = item.dimensions ?? {};
    const duration = item.duration ?? attribute(html, "duration") ?? 5;
    const tags: string[] = item.tags ?? [];
    const standsAlone = !MOUNTED && html.replace(/<template\b[\s\S]*?<\/template>/gi, "").includes("__timelines");
    if (standsAlone) writeFileSync(index, tags.includes("social") ? asOverlay(html) : html);
    const id = html.match(/data-composition-id=["']([^"']+)["']/)?.[1] ?? name;
    const background = tags.some((tag) => tag === "social" || tag === "overlay") ? "#1a1a2e" : "#ffffff";
    if (!standsAlone) writeFileSync(index, `<!doctype html><html><head><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script></head><body style="margin:0;background:${background}"><div data-composition-id="compat" data-start="0" data-duration="${duration}" data-width="${width}" data-height="${height}"><div data-composition-id="${id}" data-composition-src="${main.target ?? main.path}" data-start="0" data-duration="${duration}" data-width="${width}" data-height="${height}"></div></div></body></html>`);
  }
  const duration = item.duration ?? attribute(readFileSync(index, "utf8"), "duration") ?? 4;
  return { name: `${kind}-${name}`, directory, time: Math.round(duration * 0.6 * 24) / 24, reference: item.preview?.video ?? null };
};

const run = ({ name, directory, time }: Case): Promise<Result> =>
  new Promise((resolve) => {
    const child = spawn("bun", [path.join(ENGINE, "cli.ts"), "frame", directory, String(time), "-o", path.join(WORK, "frames", `${name}.png`)], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let log = "";
    const timer = setTimeout(() => {
      log += "\ntimeout";
      child.kill();
    }, PATIENCE);
    child.stderr.on("data", (chunk) => (log += chunk));
    child.on("close", (code) => {
      clearTimeout(timer);
      const all = log.split("\n").map((line) => line.trim()).filter(Boolean);
      const lines = all.filter((line) => !line.startsWith("warning:"));
      resolve({ name, warnings: all.filter((line) => line.startsWith("warning:")), error: code === 0 ? null : (lines.at(-1) ?? `exit ${code}`).slice(0, 300) });
    });
  });

const output = (command: string, args: string[]): Promise<string> =>
  new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let text = "";
    child.stderr.on("data", (chunk) => (text += chunk));
    child.on("close", () => resolve(text));
    child.on("error", () => resolve(""));
  });

const compare = async ({ name, time, reference }: Case): Promise<number | null> => {
  if (!reference) return null;
  let video: string;
  try {
    video = cached(reference, name, DOWNLOADS);
  } catch {
    return null;
  }
  const frame = path.join(WORK, "frames", `${name}.png`);
  const log = await output("ffmpeg", ["-hide_banner", "-ss", String(Math.max(0, time - 0.01)), "-i", video, "-i", frame, "-filter_complex", `[0:v]trim=end_frame=1,scale=640:360,format=yuv420p,split[a][c];[1:v]scale=640:360,format=yuv420p,split[b][d];[a][b]ssim,nullsink;[c][d]hstack[pair]`, "-map", "[pair]", "-frames:v", "1", "-y", path.join(WORK, "pairs", `${name}.png`)]);
  const score = Number(log.match(/All:([\d.]+)/)?.[1]);
  return Number.isFinite(score) ? score : null;
};

mkdirSync(path.join(WORK, "pairs"), { recursive: true });
mkdirSync(path.join(WORK, "frames"), { recursive: true });
rmSync(ENGINE, { recursive: true, force: true });
cpSync("src", ENGINE, { recursive: true });
cpSync(path.resolve("vendor"), path.join(WORK, "vendor"), { recursive: true });
const cases = ["examples", "blocks", "components"]
  .flatMap((kind) => readdirSync(path.join(corpus, "registry", kind)).map((name) => ({ kind, name })))
  .filter(({ kind, name }) => new RegExp(filter).test(`${kind}-${name}`))
  .map(({ kind, name }) => stageItem(kind, name))
  .filter((item) => item !== null)
  .slice(0, Number(limitText));
const results: Result[] = [];
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  for (let item = cases.shift(); item; item = cases.shift()) {
    const result = await run(item);
    if (!result.error) result.likeness = await compare(item);
    results.push(result);
  }
}));
const failed = results.filter(({ error }) => error);
const report = failed.sort((a, b) => a.error!.localeCompare(b.error!)).map(({ name, error }) => `${name}\t${error}`).join("\n");
writeFileSync(path.join(WORK, `report${filter ? `-${filter.replace(/\W+/g, "_").slice(0, 40)}` : ""}.txt`), report);
writeFileSync(path.join(WORK, `warnings${filter ? "-part" : ""}.txt`), results.flatMap(({ name, warnings }) => warnings.map((warning) => `${name}\t${warning.slice(9)}`)).join("\n"));
const clean = results.filter(({ error, warnings }) => !error && !warnings.length).length;
const scored = results.filter((item): item is Result & { likeness: number } => typeof item.likeness === "number").sort((a, b) => a.likeness - b.likeness);
writeFileSync(path.join(WORK, `likeness${filter ? "-part" : ""}.txt`), scored.map(({ name, likeness }) => `${likeness.toFixed(3)}\t${name}`).join("\n"));
if (scored.length) console.log(`compared with Chromium: ${scored.length}, 0.98 or more: ${scored.filter(({ likeness }) => likeness >= 0.98).length}, 0.95 or more: ${scored.filter(({ likeness }) => likeness >= 0.95).length}, median ${scored[Math.floor(scored.length / 2)]!.likeness.toFixed(3)}`);
console.log(`${results.length} scenes: ${clean} complete, ${results.length - failed.length - clean} drawn with warnings, ${failed.length} failed`);
process.exit(0);
