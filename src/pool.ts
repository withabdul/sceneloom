import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { notice } from "./notices.ts";
import type { FrameJob, WorkerInput, WorkerMessage } from "./worker.ts";

export interface FrameWorker {
  ready: Promise<number>;
  draw(time: number, target: SharedArrayBuffer, offset: number): Promise<void>;
  close(): Promise<void>;
}

const CLOSE_PATIENCE = 300;
const NODE = process.versions.bun ? "node" : process.execPath;
const besideThis = (name: string): URL => new URL(`./${name}${path.extname(import.meta.url)}`, import.meta.url);

interface Waiter {
  resolve(): void;
  reject(error: Error): void;
}

const createWaiters = () => {
  const queue: Waiter[] = [];
  let broken: Error | null = null;
  return {
    wait: () => {
      const waiting = new Promise<void>((resolve, reject) => {
        if (broken) reject(broken);
        else queue.push({ resolve, reject });
      });
      waiting.catch(() => {});
      return waiting;
    },
    next: () => queue.shift()?.resolve(),
    skip: (error: Error) => queue.shift()?.reject(error),
    fail: (error: Error) => {
      broken ??= error;
      for (const { reject } of queue.splice(0)) reject(broken);
    },
  };
};

const readyAfter = (waiters: ReturnType<typeof createWaiters>, length: () => number): Promise<number> => {
  const ready = waiters.wait().then(length);
  ready.catch(() => {});
  return ready;
};

const spawnThread = (workerData: WorkerInput): FrameWorker => {
  const worker = new Worker(besideThis("worker"), { workerData });
  const waiters = createWaiters();
  let length = NaN;
  const ready = readyAfter(waiters, () => length);
  let closed = () => {};
  worker.on("message", (message: WorkerMessage) => {
    if (message.kind === "closed") closed();
    else if (message.kind === "notice") notice(message.message);
    else if (message.kind === "ready") {
      length = message.length;
      waiters.next();
    } else if (message.kind === "done") waiters.next();
    else if (message.fatal) waiters.fail(new Error(message.message));
    else waiters.skip(new Error(message.message));
  });
  worker.on("error", (error) => waiters.fail(error instanceof Error ? error : new Error(String(error))));
  return {
    ready,
    draw(time, target, offset) {
      const done = waiters.wait();
      worker.postMessage({ time, target, offset } satisfies FrameJob);
      return done;
    },
    async close() {
      await new Promise<void>((resolve) => {
        closed = resolve;
        setTimeout(resolve, CLOSE_PATIENCE);
        worker.postMessage("close");
      });
      await worker.terminate();
      waiters.fail(new Error("closed"));
    },
  };
};

const spawnNode = ({ directory, overrides = {} }: WorkerInput): FrameWorker => {
  const child = spawn(NODE, ["--disable-warning=ExperimentalWarning", fileURLToPath(besideThis("node-worker")), directory, JSON.stringify(overrides)], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const waiters = createWaiters();
  let length = NaN;
  const ready = readyAfter(waiters, () => length);
  const targets: { target: SharedArrayBuffer; offset: number }[] = [];
  const header = Buffer.alloc(5);
  let headerFilled = 0;
  let received = 0;
  let text: Buffer[] = [];
  let log = "";

  const finish = (kind: number) => {
    headerFilled = received = 0;
    if (kind === 3) notice(Buffer.concat(text).toString("utf8"));
    else if (kind === 0) waiters.fail(new Error(Buffer.concat(text).toString("utf8")));
    else {
      if (kind === 2) targets.shift();
      else length = Number(Buffer.concat(text).toString("utf8"));
      waiters.next();
    }
    text = [];
  };
  child.stdout.on("data", (chunk: Buffer) => {
    let position = 0;
    while (position < chunk.length || (headerFilled === 5 && received === header.readUInt32LE(1))) {
      if (headerFilled < 5) {
        const count = Math.min(5 - headerFilled, chunk.length - position);
        chunk.copy(header, headerFilled, position, position + count);
        headerFilled += count;
        position += count;
        if (headerFilled < 5) return;
      }
      const kind = header.readUInt8(0);
      const size = header.readUInt32LE(1);
      const part = chunk.subarray(position, position + size - received);
      if (kind === 2) new Uint8Array(targets[0]!.target, targets[0]!.offset + received, part.length).set(part);
      else text.push(Buffer.from(part));
      received += part.length;
      position += part.length;
      if (received < size) return;
      finish(kind);
    }
  });
  child.stderr.on("data", (chunk: Buffer) => {
    log = (log + chunk.toString("utf8")).slice(-4000);
  });
  child.on("error", () => waiters.fail(new Error("3D scenes need Node.js 24 or newer in PATH")));
  child.on("close", (code) => waiters.fail(new Error(log.trim() || `the Node renderer stopped with code ${code}`)));
  child.stdin.on("error", () => {});
  return {
    ready,
    draw(time, target, offset) {
      const done = waiters.wait();
      targets.push({ target, offset });
      child.stdin.write(`${time}\n`);
      return done;
    },
    async close() {
      waiters.fail(new Error("closed"));
      child.stdin.end();
      child.kill();
    },
  };
};

export const spawnWorker = ({ needsNode, directory, overrides }: WorkerInput & { needsNode: boolean }): FrameWorker => (needsNode ? spawnNode : spawnThread)({ directory, overrides });
