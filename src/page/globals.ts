import type { LooseTimeline } from "../motion/timelines.ts";

interface SceneGlobals {
  __hf_page_composite_pending?: boolean;
  __hf_page_composite_prepare?: () => unknown;
  __hf_page_composite_resolve?: () => unknown;
  window: unknown;
  document: unknown;
  gsap: unknown;
  innerWidth: number;
  innerHeight: number;
  devicePixelRatio: number;
  getComputedStyle: unknown;
  requestAnimationFrame: unknown;
  cancelAnimationFrame: unknown;
  addEventListener: unknown;
  removeEventListener: unknown;
  dispatchEvent: unknown;
  __timelines: Record<string, LooseTimeline>;
  __hyperframes: object;
  __hfAnime: { seek?(milliseconds: number): void }[];
  __hf: { seek?(time: number): void; buildReady: Record<string, Promise<unknown>> };
}

export type Listener = (event: { type: string; detail?: unknown }) => void;

export const globals = globalThis as unknown as SceneGlobals;
