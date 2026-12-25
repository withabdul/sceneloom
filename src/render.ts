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
const FRAME_MEMORY = 256 * 1024 * 1024;
const LONGEST_RUN = 8;

const runLengthFor = (frameSize: number, workers: number): number =>
  Math.min(LONGEST_RUN, Math.max(2, Math.floor(FRAME_MEMORY / frameSize / (workers + 1))));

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
  const runLength = runLengthFor(size, workers.length);
  const slotCount = runLength * (workers.length + 1);
  const frames = new SharedArrayBuffer(size * slotCount);
  const sound = await mixSound(project);
  const encoder = startEncoder({ ...project, audio: sound.tracks }, { output: options.output, fps, from, to: from + total / fps, preset: options.preset ?? "quality" });

  const waitingForRoom = new Set<() => void>();
  const roomFor = async (frame: number): Promise<void> => {
    while (frame >= written + slotCount) await new Promise<void>((resolve) => waitingForRoom.add(resolve));
  };
  const announceRoom = () => {
    const waiting = [...waitingForRoom];
    waitingForRoom.clear();
    for (const resume of waiting) resume();
  };

  const finished = new Set<number>();
  let next = 0;
  let written = 0;
  let writing = Promise.resolve();
  const flush = async (): Promise<void> => {
    while (finished.delete(written)) {
      await encoder.write(Buffer.from(frames, (written % slotCount) * size, size));
      written++;
      options.onProgress?.(written, total);
      announceRoom();
    }
  };
  let fail: (error: unknown) => void = () => {};
  const broken = new Promise<never>((_, reject) => (fail = reject));
  broken.catch(() => {});
  const work = async (worker: FrameWorker): Promise<void> => {
    await worker.ready;
    while (next < total) {
      const first = next;
      const end = (next = Math.min(total, first + runLength));
      for (let frame = first; frame < end; frame++) {
        await roomFor(frame);
        await worker.draw(from + frame / fps, frames, (frame % slotCount) * size);
        finished.add(frame);
        writing = writing.then(flush);
        writing.catch(fail);
      }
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
