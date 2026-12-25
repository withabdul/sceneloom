import type { AnimationSpec, Keyframe } from "../css/types.ts";
import { animatedValues } from "./animation.ts";
import { filmTime } from "./film-clock.ts";

export type AnimationFrames = Record<string, unknown>[] | Record<string, unknown>;

export interface AnimationTiming {
  duration?: number | string;
  delay?: number;
  iterations?: number;
  direction?: string;
  fill?: string;
  easing?: string;
}

const NOTES = new Set(["offset", "computedOffset", "easing", "composite"]);

const byFrame = (frames: AnimationFrames): Record<string, unknown>[] => {
  if (Array.isArray(frames)) return frames;
  const rows = Object.entries(frames).filter(([name]) => !NOTES.has(name)).flatMap(([name, value]) => {
    const values = Array.isArray(value) ? value : [value];
    return values.map((entry, index) => ({ offset: values.length > 1 ? index / (values.length - 1) : 1, [name]: entry }));
  });
  const easings = [frames.easing ?? "linear"].flat();
  return rows.sort((a, b) => Number(a.offset) - Number(b.offset)).map((row, index) => ({ easing: easings[index % easings.length], ...row }));
};

const offsetsOf = (rows: Record<string, unknown>[]): number[] => {
  const offsets = rows.map(({ offset }) => (offset === undefined || offset === null ? null : Number(offset)));
  if (offsets.length === 1) return [offsets[0] ?? 1];
  offsets[0] ??= 0;
  offsets[offsets.length - 1] ??= 1;
  return offsets.map((offset, index) => {
    if (offset !== null) return offset;
    const before = offsets.findLastIndex((value, at) => at < index && value !== null);
    const after = offsets.findIndex((value, at) => at > index && value !== null);
    return offsets[before]! + ((offsets[after]! - offsets[before]!) * (index - before)) / (after - before);
  });
};

export class WebAnimation {
  readonly #spec: AnimationSpec;
  readonly #frames: Keyframe[];
  #began = filmTime();
  #held: number | null = null;
  #live = true;
  playbackRate = 1;
  onfinish: (() => void) | null = null;
  oncancel: (() => void) | null = null;
  readonly ready = Promise.resolve(this);
  readonly finished = Promise.resolve(this);
  readonly effect: { target: unknown; getComputedTiming(): object; getTiming(): object };

  constructor(target: unknown, frames: AnimationFrames, timing: number | AnimationTiming, nameOf: (property: string) => string) {
    const options = typeof timing === "number" ? { duration: timing } : timing;
    const rows = byFrame(frames);
    const offsets = offsetsOf(rows);
    this.#frames = rows.map((row, index) => ({
      offset: offsets[index]!,
      values: new Map([...Object.entries(row).filter(([name]) => !NOTES.has(name)).map(([name, value]) => [nameOf(name), String(value)] as const), ["animation-timing-function", String(row.easing ?? "linear")] as const]),
    }));
    this.#spec = {
      name: "",
      duration: (Number(options.duration) || 0) / 1000,
      delay: (options.delay ?? 0) / 1000,
      easing: "linear",
      overall: options.easing ?? "linear",
      iterations: options.iterations ?? 1,
      direction: options.direction ?? "normal",
      fill: options.fill === "auto" ? "none" : (options.fill ?? "none"),
    };
    const summary = { ...options, duration: this.#spec.duration * 1000, endTime: this.#length() };
    this.effect = { target, getComputedTiming: () => summary, getTiming: () => summary };
  }

  #length(): number { return (this.#spec.delay + this.#spec.duration * this.#spec.iterations) * 1000; }

  get currentTime(): number { return this.#held ?? Math.max(0, filmTime() - this.#began) * this.playbackRate; }
  set currentTime(value: number) {
    if (this.#held !== null) this.#held = Number(value) || 0;
    else this.#began = filmTime() - (Number(value) || 0) / this.playbackRate;
  }
  get startTime(): number { return this.#began; }
  set startTime(value: number) { this.#began = Number(value) || 0; }
  get playState(): string { return !this.#live ? "idle" : this.#held !== null ? "paused" : this.currentTime >= this.#length() ? "finished" : "running"; }

  play(): void {
    const at = this.currentTime;
    this.#live = true;
    this.#held = null;
    this.currentTime = at >= this.#length() ? 0 : at;
  }
  pause(): void { this.#held = this.currentTime; }
  finish(): void { this.currentTime = this.#length(); }
  reverse(): void { this.#spec.direction = this.#spec.direction === "reverse" ? "normal" : "reverse"; }
  cancel(): void { this.#live = false; }
  commitStyles(): void {}
  persist(): void {}
  updatePlaybackRate(rate: number): void { this.playbackRate = rate; }
  addEventListener(): void {}
  removeEventListener(): void {}

  values(base: (property: string) => string): Map<string, string> {
    return this.#live ? animatedValues(this.#spec, this.#frames, this.currentTime / 1000, base) : new Map();
  }
}
