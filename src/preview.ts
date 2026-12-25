import { readFileSync, watch, type FSWatcher } from "node:fs";
import path from "node:path";
import { createCanvas, ImageData } from "@napi-rs/canvas";
import { spawnWorker, type FrameWorker } from "./pool.ts";
import { readProject, settleLength, type Project, type AudioTrack } from "./project.ts";
import { mixSound, type Sound } from "./sound/mix.ts";

export interface Preview {
  handle(request: Request): Promise<Response>;
  close(): Promise<void>;
}

interface Session {
  sound: Promise<Sound>;
  project: Project;
  workers: FrameWorker[];
  busy: Set<FrameWorker>;
  waiting: ((worker: FrameWorker) => void)[];
}

const PAGE = new URL("./preview.html", import.meta.url);
const WATCHED = /\.(html|css|js|json|png|jpe?g|webp|svg|gif|avif|mp3|wav|m4a|ogg|woff2?|ttf|otf|glb|gltf|bin|hdr)$/i;
const LONGEST_SIDE = 1920;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const openPreview = (directory: string, workerCount: number, overrides: Record<string, unknown> = {}): Preview => {
  let session: Session | null = null;
  let failure = "";
  let version = 1;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<ReadableStreamDefaultController<string>>();

  const start = () => {
    failure = "";
    try {
      const project = readProject(directory, overrides);
      const workers = Array.from({ length: project.needsNode ? 1 : workerCount }, () => spawnWorker(project));
      const settled = project.measured ? workers[0]!.ready.then((length) => settleLength(project, length)) : Promise.resolve();
      const sound = settled.then(() => mixSound(project));
      sound.catch(() => {});
      session = { project, sound, workers, busy: new Set(), waiting: [] };
    } catch (error) {
      session = null;
      failure = message(error);
    }
  };
  const release = async (old: Session | null) => {
    await Promise.all(old?.workers.map((worker) => worker.close()) ?? []);
    (await old?.sound.catch(() => null))?.close();
  };
  const restart = async () => {
    const old = session;
    start();
    version++;
    for (const listener of listeners) listener.enqueue(`data: ${version}\n\n`);
    await release(old);
  };
  start();

  const watcher: FSWatcher = watch(directory, { recursive: true }, (_, file) => {
    if (!file || !WATCHED.test(file) || /(^|[\\/])(node_modules|renders|\.git)[\\/]/.test(file)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void restart(), 150);
  });

  const borrow = (current: Session): Promise<FrameWorker> => {
    const idle = current.workers.find((worker) => !current.busy.has(worker));
    if (!idle) return new Promise((resolve) => current.waiting.push(resolve));
    current.busy.add(idle);
    return Promise.resolve(idle);
  };
  const giveBack = (current: Session, worker: FrameWorker) => {
    const next = current.waiting.shift();
    if (next) next(worker);
    else current.busy.delete(worker);
  };

  const drawFrame = async (current: Session, time: number, scale: number): Promise<Uint8Array<ArrayBuffer>> => {
    const { width, height } = current.project;
    const pixels = new SharedArrayBuffer(width * height * 4);
    const worker = await borrow(current);
    try {
      await worker.ready;
      await worker.draw(time, pixels, 0);
    } finally {
      giveBack(current, worker);
    }
    const full = createCanvas(width, height);
    full.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(new Uint8Array(pixels)), width, height), 0, 0);
    const ratio = Math.min(scale, LONGEST_SIDE / Math.max(width, height), 1);
    if (ratio === 1) return new Uint8Array(await full.encode("jpeg", 90));
    const small = createCanvas(Math.round(width * ratio), Math.round(height * ratio));
    const context = small.getContext("2d");
    context.imageSmoothingQuality = "medium";
    context.drawImage(full, 0, 0, small.width, small.height);
    return new Uint8Array(await small.encode("jpeg", 85));
  };

  const describe = ({ project }: Session, tracks: AudioTrack[]) => ({
    version,
    name: path.basename(directory),
    width: project.width,
    height: project.height,
    duration: project.duration,
    fps: project.fps,
    clips: [...project.scenes].map(([node, { id }]) => ({ id: node.id || id, start: node.timing?.start ?? 0, duration: Math.min(node.timing?.duration ?? project.duration, project.duration - (node.timing?.start ?? 0)) })),
    audio: tracks.map(({ file, ...track }, index) => ({ ...track, name: path.basename(file), url: `/audio/${index}` })),
  });

  const problem = (text: string, status: number) => Response.json({ error: text }, { status });

  return {
    async handle(request) {
      const url = new URL(request.url);
      if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) return problem("preview is local only", 403);
      if (url.pathname === "/") return new Response(readFileSync(PAGE), { headers: { "content-type": "text/html; charset=utf-8" } });
      if (url.pathname === "/events") {
        let own: ReadableStreamDefaultController<string>;
        const stream = new ReadableStream<string>({
          start: (controller) => {
            own = controller;
            listeners.add(own);
            own.enqueue(`data: ${version}\n\n`);
          },
          cancel: () => void listeners.delete(own),
        });
        return new Response(stream.pipeThrough(new TextEncoderStream()), { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
      }
      if (!session) return problem(failure, 422);
      if (url.pathname === "/project") {
        try {
          return Response.json(describe(session, (await session.sound).tracks));
        } catch (error) {
          return problem(message(error), 422);
        }
      }
      if (url.pathname === "/frame") {
        const time = Number(url.searchParams.get("time"));
        const scale = Number(url.searchParams.get("scale") ?? 1);
        if (!Number.isFinite(time) || time < 0 || !(scale > 0)) return problem("frame needs time and scale", 400);
        try {
          return new Response(await drawFrame(session, time, scale), { headers: { "content-type": "image/jpeg", "cache-control": "no-store" } });
        } catch (error) {
          return problem(message(error), 422);
        }
      }
      const track = (await session.sound).tracks[Number(url.pathname.match(/^\/audio\/(\d+)$/)?.[1])];
      return track ? new Response(new Uint8Array(readFileSync(track.file))) : problem("not found", 404);
    },
    async close() {
      watcher.close();
      if (timer) clearTimeout(timer);
      for (const listener of listeners) listener.close();
      await release(session);
    },
  };
};
