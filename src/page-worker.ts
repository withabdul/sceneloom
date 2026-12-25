import { resolveObjectURL } from "node:buffer";
import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";
import { notice } from "./notices.ts";

type Listener = (event: { type: string; data?: unknown; message?: string }) => void;

const PRELUDE = `
const { parentPort, workerData } = require("node:worker_threads");
const { createCanvas, ImageData, Path2D } = require(workerData.canvas);
const listeners = new Set();
Object.assign(globalThis, {
  self: globalThis,
  onmessage: null,
  postMessage: (data, transfer) => parentPort.postMessage(data, Array.isArray(transfer) ? transfer : transfer?.transfer),
  addEventListener: (type, listener) => type === "message" && listeners.add(listener),
  removeEventListener: (type, listener) => listeners.delete(listener),
  close: () => process.exit(0),
  location: { href: workerData.address, origin: "http://localhost", protocol: "http:" },
  WorkerGlobalScope: Object,
  ImageData,
  Path2D,
  OffscreenCanvas: function (width, height) { return createCanvas(width, height); },
});
parentPort.on("message", (data) => {
  const event = { type: "message", data, target: globalThis };
  globalThis.onmessage?.(event);
  for (const listener of listeners) listener(event);
});
(0, eval)(workerData.code);
`;

export class PageWorker {
  onmessage: Listener | null = null;
  onerror: Listener | null = null;
  readonly #listeners = new Map<string, Set<Listener>>();
  readonly #waiting: [unknown, unknown][] = [];
  #worker: Worker | null = null;
  #ended = false;

  constructor(address: string | URL) {
    void this.#open(String(address)).catch((error) => notice(`worker: ${(error as Error).message}`));
  }

  async #open(address: string): Promise<void> {
    const code = address.startsWith("blob:") ? await resolveObjectURL(address)!.text() : await (await fetch(address)).text();
    if (this.#ended) return;
    const worker = new Worker(PRELUDE, { eval: true, workerData: { code, address, canvas: createRequire(import.meta.url).resolve("@napi-rs/canvas") } });
    worker.unref();
    worker.on("message", (data) => this.#emit("message", { data }));
    worker.on("error", (error) => {
      notice(`worker: ${(error as Error).message}`);
      this.#emit("error", { message: (error as Error).message });
    });
    this.#worker = worker;
    for (const [data, transfer] of this.#waiting.splice(0)) this.postMessage(data, transfer);
  }

  #emit(type: "message" | "error", detail: object): void {
    const event = { type, target: this, ...detail };
    this[`on${type}`]?.(event);
    for (const listener of this.#listeners.get(type) ?? []) listener(event);
  }

  postMessage(data: unknown, transfer?: unknown): void {
    if (!this.#worker) return void this.#waiting.push([data, transfer]);
    this.#worker.postMessage(data, (Array.isArray(transfer) ? transfer : (transfer as { transfer?: unknown[] } | undefined)?.transfer) as []);
  }

  addEventListener(type: string, listener: Listener): void {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void { this.#listeners.get(type)?.delete(listener); }

  terminate(): void {
    this.#ended = true;
    void this.#worker?.terminate();
  }
}
