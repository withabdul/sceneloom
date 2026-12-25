import { mkdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { fetchFonts, missingFontMessage } from "./fonts/font-store.ts";
import { type Preset, startEncoder } from "./media/encoder.ts";
import { type FrameWorker, spawnWorker } from "./pool.ts";
import { type Project, readProject, settleLength } from "./project.ts";
import { looksLikeWebgl } from "./scene/needs.ts";
import { mixSound } from "./sound/mix.ts";

interface RenderOptions {
  directory: string;
  overrides?: Record<string, unknown>;
  output: string;
  start?: number;
  end?: number;
  fps?: number;
  workers?: number;
  preset?: Preset;
  onWarning?: (message: string) => void;
  onProgress?: (done: number, total: number) => void;
}

interface RenderResult {
  frames: number;
  duration: number;
  workers: number;
}

const NODE_WORKERS = 2;

export const defaultWorkers = (): number => Math.max(1, Math.min(3, Math.floor(availableParallelism() / 2)));

const closeAll = (workers: FrameWorker[]): Promise<unknown> => Promise.all(workers.map((worker) => worker.close()));

export const render = async (options: RenderOptions): Promise<RenderResult> => {
  const { overrides = {} } = options;
  const spawnAll = (needsNode: boolean) => Array.from({ length: options.workers ?? (needsNode ? NODE_WORKERS : defaultWorkers()) }, () => spawnWorker({ needsNode, directory: options.directory, overrides }));
  const guess = looksLikeWebgl(options.directory);
  let workers = spawnAll(guess);
  try {
    const project = readProject(options.directory, overrides);
    const { added, missing } = await fetchFonts(project);
    for (const family of missing) options.onWarning?.(missingFontMessage(family));
    if (project.needsNode !== guess || added.length) {
      await closeAll(workers);
      workers = spawnAll(project.needsNode);
    }
    if (project.measured) settleLength(project, await workers[0]!.ready);
    return await renderWith(project, workers, options);
  } finally {
    await closeAll(workers);
  }
};

const renderWith = async (project: Project, workers: FrameWorker[], options: RenderOptions): Promise<RenderResult> => {
  const fps = options.fps ?? project.fps;
  const from = options.start ?? 0;
  const to = Math.min(options.end ?? project.duration, project.duration);
  const total = Math.round((to - from) * fps);
  if (from < 0 || total < 1) throw new Error(`nothing to render between ${from}s and ${to}s`);

  mkdirSync(path.dirname(options.output), { recursive: true });
  const size = project.width * project.height * 4;
  const slotCount = workers.length * 2;
  const frames = new SharedArrayBuffer(size * slotCount);
  const sound = await mixSound(project);
  const encoder = startEncoder({ ...project, audio: sound.tracks }, { output: options.output, fps, from, to: from + total / fps, preset: options.preset ?? "quality" });

  const free = Array.from({ length: slotCount }, (_, slot) => slot);
  const waitingForSlot: ((slot: number) => void)[] = [];
  const release = (slot: number) => {
    const waiting = waitingForSlot.shift();
    if (waiting) waiting(slot);
    else free.push(slot);
  };
  const takeSlot = (): Promise<number> => (free.length ? Promise.resolve(free.pop()!) : new Promise((resolve) => waitingForSlot.push(resolve)));

  const finished = new Map<number, number>();
  let next = 0;
  let written = 0;
  let writing = Promise.resolve();
  const flush = async (): Promise<void> => {
    while (finished.has(written)) {
      const slot = finished.get(written)!;
      finished.delete(written);
      await encoder.write(Buffer.from(frames, slot * size, size));
      written++;
      options.onProgress?.(written, total);
      release(slot);
    }
  };
  let fail: (error: unknown) => void = () => {};
  const broken = new Promise<never>((_, reject) => (fail = reject));
  broken.catch(() => {});
  const work = async (worker: FrameWorker): Promise<void> => {
    await worker.ready;
    while (next < total) {
      const slot = await takeSlot();
      if (next >= total) return release(slot);
      const frame = next++;
      await worker.draw(from + frame / fps, frames, slot * size);
      finished.set(frame, slot);
      writing = writing.then(flush);
      writing.catch(fail);
    }
  };

  try {
    await Promise.race([Promise.all(workers.map(work)), broken]);
    await writing;
    await encoder.finish();
  } catch (error) {
    encoder.abort();
    throw error;
  } finally {
    sound.close();
  }
  return { frames: total, duration: total / fps, workers: workers.length };
};
