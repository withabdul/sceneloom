import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const [corpus, filter = "."] = process.argv.slice(2);
if (!corpus) throw new Error("usage: bun tools/goldens.ts <hyperframes checkout> [name filter]");
const TESTS = path.join(corpus, "packages/producer/tests");
const WORK = path.resolve("renders/goldens");
const ENGINE = path.join(WORK, ".engine");
const SAMPLES = [0.2, 0.5, 0.8];
const LARGEST = 30e6;
const PARALLEL = 4;
const PATIENCE = 60_000;

const run = (command: string, args: string[]): Promise<{ code: number | null; log: string }> =>
  new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let log = "";
    const timer = setTimeout(() => {
      log += "\ntimeout";
      child.kill();
    }, PATIENCE);
    child.stderr.on("data", (chunk) => (log += chunk));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, log });
    });
  });

const revision = async (): Promise<string> => new Response(Bun.spawn(["git", "-C", corpus, "rev-parse", "HEAD"]).stdout).text().then((text) => text.trim());

const pointedSize = (file: string): number | null => {
  if (statSync(file).size > 300) return null;
  const text = readFileSync(file, "latin1");
  return text.startsWith("version https://git-lfs") ? Number(text.match(/size (\d+)/)![1]) : null;
};

const filesIn = (directory: string): string[] =>
  readdirSync(directory, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));

const fetchPointer = async (file: string, relative: string, commit: string): Promise<boolean> => {
  const size = pointedSize(file);
  if (size === null) return true;
  if (size > LARGEST) return false;
  const response = await fetch(`https://media.githubusercontent.com/media/heygen-com/hyperframes/${commit}/packages/producer/tests/${relative.replaceAll("\\", "/")}`);
  if (!response.ok) return false;
  writeFileSync(file, new Uint8Array(await response.arrayBuffer()));
  return true;
};

const prepare = async (name: string, commit: string): Promise<boolean> => {
  const target = path.join(WORK, name);
  if (!existsSync(target)) for (const part of ["src", "output/output.mp4", "meta.json"]) if (existsSync(path.join(TESTS, name, part))) cpSync(path.join(TESTS, name, part), path.join(target, part), { recursive: true });
  const golden = path.join(target, "output/output.mp4");
  if (!existsSync(golden) || !existsSync(path.join(target, "src/index.html"))) return false;
  for (const file of filesIn(target)) if (!(await fetchPointer(file, path.relative(WORK, file), commit)) && file === golden) return false;
  return true;
};

const lengthOf = async (video: string): Promise<number> => {
  const probe = Bun.spawn(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video]);
  return Number(await new Response(probe.stdout).text());
};

const measure = async (name: string): Promise<{ name: string; scores: number[]; problem: string }> => {
  const directory = path.join(WORK, name);
  const golden = path.join(directory, "output/output.mp4");
  const length = await lengthOf(golden);
  const { fps = 30, variables = {} } = JSON.parse(readFileSync(path.join(directory, "meta.json"), "utf8")).renderConfig ?? {};
  const scores: number[] = [];
  let problem = "";
  for (const [index, share] of SAMPLES.entries()) {
    const time = Math.round(length * share * fps) / fps;
    const frame = path.join(WORK, ".frames", `${name}-${index}.png`);
    const drawn = await run("bun", [path.join(ENGINE, "cli.ts"), "frame", path.join(directory, "src"), String(time), "-o", frame, "--variables", JSON.stringify(variables)]);
    const lines = drawn.log.split("\n").map((line) => line.trim()).filter(Boolean);
    problem ||= (drawn.code === 0 ? lines.find((line) => line.startsWith("warning:")) : `FAILED ${lines.filter((line) => !line.startsWith("warning:")).at(-1)}`) ?? "";
    if (drawn.code !== 0) break;
    const { log } = await run("ffmpeg", ["-hide_banner", "-ss", String(Math.max(0, time - 0.01)), "-i", golden, "-i", frame, "-filter_complex", "[0:v]trim=end_frame=1,scale=640:360,format=yuv420p,split[a][c];[1:v]scale=640:360,format=yuv420p,split[b][d];[a][b]ssim,nullsink;[c][d]hstack[pair]", "-map", "[pair]", "-frames:v", "1", "-y", path.join(WORK, ".pairs", `${name}-${index}.png`)]);
    scores.push(Number(log.match(/All:([\d.]+)/)?.[1] ?? 0));
  }
  return { name, scores, problem };
};

for (const folder of [".frames", ".pairs"]) mkdirSync(path.join(WORK, folder), { recursive: true });
rmSync(ENGINE, { recursive: true, force: true });
cpSync("src", ENGINE, { recursive: true });
cpSync("vendor", path.resolve(ENGINE, "../vendor"), { recursive: true });
const commit = await revision();
const names = readdirSync(TESTS, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !/^(hdr|fixtures$|distributed$|perf$|parity$)/.test(entry.name) && new RegExp(filter).test(entry.name)).map((entry) => entry.name);
const results: Awaited<ReturnType<typeof measure>>[] = [];
const skipped: string[] = [];
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  for (let name = names.shift(); name; name = names.shift()) {
    if (await prepare(name, commit)) results.push(await measure(name));
    else skipped.push(name);
  }
}));
const lowest = ({ scores }: { scores: number[] }) => Math.min(...scores, scores.length < SAMPLES.length ? 0 : 1);
results.sort((a, b) => lowest(a) - lowest(b));
const report = results.map((result) => `${lowest(result).toFixed(3)}\t${result.name}\t${result.scores.map((score) => score.toFixed(3)).join(" ")}\t${result.problem.slice(0, 160)}`).join("\n");
if (filter === ".") writeFileSync(path.join(WORK, "report.txt"), report);
console.log(report);
console.log(`${results.length} projects, 0.95 or more: ${results.filter((result) => lowest(result) >= 0.95).length}, skipped: ${skipped.join(" ")}`);
process.exit(0);
