import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { LottieAnimation } from "@napi-rs/canvas";
import { SceneError } from "../errors.ts";
import type { StageNode } from "../dom/node.ts";
import { nodeOf } from "../dom/surface.ts";

export interface LottiePlayer {
  readonly animation: LottieAnimation;
  readonly stretch: boolean;
  frame: number;
}

interface Options {
  container?: unknown;
  canvas?: unknown;
  path?: string;
  src?: string;
  data?: unknown;
  animationData?: unknown;
  loop?: boolean | number;
  rendererSettings?: { preserveAspectRatio?: string };
}

type Listener = (event: { type: string }) => void;

const END_OF_DIRECTORY = 0x06054b50;

const unpack = (archive: Buffer, wanted: RegExp): string | null => {
  let end = archive.length - 22;
  while (end >= 0 && archive.readUInt32LE(end) !== END_OF_DIRECTORY) end--;
  if (end < 0) return null;
  let entry = archive.readUInt32LE(end + 16);
  for (let count = archive.readUInt16LE(end + 10); count > 0; count--) {
    const [name, extra, comment] = [archive.readUInt16LE(entry + 28), archive.readUInt16LE(entry + 30), archive.readUInt16LE(entry + 32)];
    if (wanted.test(archive.toString("utf8", entry + 46, entry + 46 + name))) {
      const local = archive.readUInt32LE(entry + 42);
      const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
      const body = archive.subarray(start, start + archive.readUInt32LE(entry + 20));
      return (archive.readUInt16LE(entry + 10) ? inflateRawSync(body) : body).toString("utf8");
    }
    entry += 46 + name + extra + comment;
  }
  return null;
};

export const createLottie = (find: (reference: string) => string) => {
  const items: Item[] = [];

  const open = ({ path, src, data, animationData }: Options): LottieAnimation => {
    const reference = path ?? src;
    const inline = animationData ?? data;
    try {
      if (inline !== undefined) return LottieAnimation.loadFromData(typeof inline === "string" ? inline : JSON.stringify(inline));
      if (!reference) throw new Error("needs path or animationData");
      const file = find(reference);
      if (!/\.lottie$/i.test(file)) return LottieAnimation.loadFromFile(file);
      const json = unpack(readFileSync(file), /^(animations|a)\/.*\.json$/);
      if (!json) throw new Error("no animation inside");
      return LottieAnimation.loadFromData(json);
    } catch (error) {
      throw error instanceof SceneError ? error : new SceneError(reference ?? "lottie", `cannot load this Lottie file: ${error instanceof Error ? error.message : error}`);
    }
  };

  class Item {
    readonly node: StageNode;
    readonly player: LottiePlayer;
    readonly isLoaded = true;
    loop: boolean;

    constructor(options: Options, loop: boolean) {
      const node = nodeOf(options.container ?? options.canvas);
      if (!node) throw new SceneError("lottie", "the container was not found");
      this.node = node;
      this.loop = Boolean(options.loop ?? loop);
      this.player = { animation: open(options), frame: 0, stretch: options.rendererSettings?.preserveAspectRatio === "none" };
      node.players.push(this.player);
      items.push(this);
    }

    get totalFrames(): number { return this.player.animation.frames; }
    get frameRate(): number { return this.player.animation.fps; }
    get duration(): number { return this.player.animation.duration; }
    get currentFrame(): number { return this.player.frame; }

    follow(time: number): void {
      const frame = time * this.frameRate;
      this.player.frame = this.loop && this.totalFrames > 0 ? frame % this.totalFrames : Math.min(frame, Math.max(0, this.totalFrames - 1));
    }
    getDuration(inFrames = false): number { return inFrames ? this.totalFrames : this.duration; }
    addEventListener(type: string, listener: Listener): void {
      if (/^(DOMLoaded|data_ready|loaded_images|config_ready|load|ready)$/.test(type)) queueMicrotask(() => listener({ type }));
    }
    removeEventListener(): void {}
    goToAndStop(): void {}
    goToAndPlay(): void {}
    setFrame(): void {}
    play(): void {}
    pause(): void {}
    stop(): void {}
    resize(): void {}
    setSpeed(speed: number): void {
      if (speed !== 1) throw new SceneError("lottie", "setSpeed is not supported");
    }
    destroy(): void {
      items.splice(items.indexOf(this), 1);
      this.node.players.splice(this.node.players.indexOf(this.player), 1);
    }
  }

  return {
    items,
    library: {
      loadAnimation: (options: Options) => new Item(options, true),
      getRegisteredAnimations: () => [...items],
      setQuality() {},
      destroy: () => [...items].forEach((item) => item.destroy()),
    },
    DotLottie: class extends Item {
      static setWasmUrl(): void {}
      constructor(options: Options) {
        super(options, false);
      }
    },
  };
};
