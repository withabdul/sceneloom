#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Preset } from "./media/encoder.ts";
import { fetchFonts, missingFontMessage } from "./fonts/font-store.ts";
import { onNotice } from "./notices.ts";
import { spawnWorker } from "./pool.ts";
import { readProject, type Project } from "./project.ts";
import { defaultWorkers, render } from "./render.ts";
import { serveLocal } from "./serve.ts";

const USAGE = `sceneloom render <project> [-o file.mp4] [--start s] [--end s] [--fps n] [--workers n] [--quality | --publish | --draft]
sceneloom frame <project> <seconds> [-o file.png]
sceneloom preview <project> [--port n]
every command also takes --variables '{"title":"Hello"}' or --variables file.json`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    output: { type: "string", short: "o" },
    start: { type: "string" },
    end: { type: "string" },
    fps: { type: "string" },
    port: { type: "string" },
    variables: { type: "string" },
    workers: { type: "string", short: "w" },
    quality: { type: "boolean" },
    publish: { type: "boolean" },
    draft: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
});

const numeric = (name: "start" | "end" | "fps" | "workers" | "port"): number | undefined => {
  const text = values[name];
  if (text === undefined) return undefined;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0 || ((name === "fps" || name === "workers") && value === 0)) throw new Error(`--${name} needs a positive number`);
  if ((name === "workers" || name === "port") && !Number.isInteger(value)) throw new Error(`--${name} needs a whole number`);
  return value;
};

const presetOf = (): Preset => {
  const chosen = (["quality", "publish", "draft"] as const).filter((name) => values[name]);
  if (chosen.length > 1) throw new Error(`choose one of --${chosen.join(", --")}`);
  return chosen[0] ?? "quality";
};

const overrides = ((): Record<string, unknown> => {
  if (!values.variables) return {};
  const text = values.variables.trim();
  return JSON.parse(text.startsWith("{") ? text : readFileSync(text, "utf8"));
})();

const warn = (message: string): void => console.error(`warning: ${message}`);

const prepareFonts = async (project: Project): Promise<void> => {
  for (const family of (await fetchFonts(project)).missing) warn(missingFontMessage(family));
};

const runRender = async (directory: string): Promise<void> => {
  const preset = presetOf();
  const suffix = preset === "quality" ? "" : `-${preset}`;
  const output = path.resolve(values.output ?? path.join("renders", `${path.basename(directory)}${suffix}.mp4`));
  const began = performance.now();
  const result = await render({
    directory,
    overrides,
    output,
    workers: numeric("workers"),
    start: numeric("start"),
    end: numeric("end"),
    fps: numeric("fps"),
    preset,
    onWarning: warn,
    onProgress: (done, total) => {
      if (process.stderr.isTTY) process.stderr.write(`\r${done}/${total}`);
    },
  });
  const seconds = (performance.now() - began) / 1000;
  if (process.stderr.isTTY) process.stderr.write("\r");
  console.log(`${output}\n${result.frames} frames, ${result.duration.toFixed(2)}s video, rendered in ${seconds.toFixed(2)}s with ${result.workers} workers`);
};

const runFrame = async (directory: string, time: number): Promise<void> => {
  if (!Number.isFinite(time) || time < 0) throw new Error("frame needs a time in seconds");
  const output = path.resolve(values.output ?? path.join("renders", `${path.basename(directory)}-${time}.png`));
  const project = readProject(directory, overrides);
  await prepareFonts(project);
  const pixels = new SharedArrayBuffer(project.width * project.height * 4);
  const worker = spawnWorker(project);
  await worker.ready;
  await worker.draw(time, pixels, 0);
  const { createCanvas, ImageData } = await import("@napi-rs/canvas");
  const canvas = createCanvas(project.width, project.height);
  canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(new Uint8Array(pixels)), project.width, project.height), 0, 0);
  mkdirSync(path.dirname(output), { recursive: true });
  writeFileSync(output, canvas.toBuffer("image/png"));
  await worker.close();
  console.log(output);
};

const runPreview = async (directory: string): Promise<void> => {
  await prepareFonts(readProject(directory, overrides));
  const { openPreview } = await import("./preview.ts");
  const preview = openPreview(directory, numeric("workers") ?? defaultWorkers(), overrides);
  const server = await serveLocal(numeric("port") ?? 4300, preview.handle);
  console.log(`http://localhost:${server.port}  (Ctrl+C to stop)`);
  await new Promise<void>((resolve) => process.once("SIGINT", resolve));
  await server.stop();
  await preview.close();
};

const needFfmpeg = (): void => {
  for (const tool of ["ffmpeg", "ffprobe"]) if (spawnSync(tool, ["-version"], { windowsHide: true }).error) throw new Error(`${tool} was not found in PATH; install FFmpeg from https://ffmpeg.org/download.html`);
};

const main = async (): Promise<void> => {
  const [command, project, time] = positionals;
  if (values.help || !command || !project) return console.log(USAGE);
  const directory = path.resolve(project);
  needFfmpeg();
  if (command === "render") return runRender(directory);
  if (command === "frame") return runFrame(directory, Number(time));
  if (command === "preview") return runPreview(directory);
  throw new Error(`unknown command ${command}\n${USAGE}`);
};

onNotice(warn);

try {
  await main();
  process.exit(0);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
