import { parentPort, workerData } from "node:worker_threads";
import { onNotice, reportRejections } from "./notices.ts";
import { readProject } from "./project.ts";
import { openStage } from "./stage.ts";

export interface WorkerInput {
  directory: string;
  overrides?: Record<string, unknown>;
}

export interface FrameJob {
  time: number;
  target: SharedArrayBuffer;
  offset: number;
}

export type WorkerMessage = { kind: "done" } | { kind: "ready"; length: number } | { kind: "notice"; message: string } | { kind: "closed" } | { kind: "error"; message: string; fatal: boolean };

const port = parentPort!;
const { directory, overrides } = workerData as WorkerInput;
const send = (message: WorkerMessage) => port.postMessage(message);
const report = (error: unknown, fatal: boolean) => send({ kind: "error", message: error instanceof Error ? error.message : String(error), fatal });

reportRejections();
onNotice((message) => send({ kind: "notice", message }));

try {
  const project = readProject(directory, overrides);
  const stage = await openStage(project);
  let previous = Promise.resolve();
  port.on("message", (job: FrameJob | "close") => {
    if (job === "close") {
      stage.close();
      return send({ kind: "closed" });
    }
    const { time, target, offset } = job;
    previous = previous.then(async () => {
      await stage.draw(time);
      const pixels = stage.canvas.data();
      new Uint8Array(target, offset, pixels.length).set(pixels);
      send({ kind: "done" });
    }).catch((error) => report(error, false));
  });
  send({ kind: "ready", length: stage.length });
} catch (error) {
  report(error, true);
}
