import { layout, measureLineStats, measureNaturalWidth, prepare, prepareWithSegments } from "@chenglou/pretext";
import type { StageNode } from "../dom/node.ts";
import { isVisibleAt, localTime } from "../paint/timing.ts";
import type { Project } from "../project.ts";

interface FrameSource {
  element: unknown;
  ready?: Promise<unknown>;
  sourceRange?: { start: number; duration: number; fps: number };
  render(time: number, signal: AbortSignal): unknown;
  dispose?(): void;
}

const LINE_HEIGHT = 1.2;
const FITTING = { maxWidth: 1600, baseFontSize: 78, minFontSize: 42, fontWeight: 900, fontFamily: "Outfit", step: 2 };

const fitTextFontSize = (text: string, options: Partial<typeof FITTING> = {}): { fontSize: number; fits: boolean } => {
  const { maxWidth, baseFontSize, minFontSize, fontWeight, fontFamily, step } = { ...FITTING, ...options };
  for (let size = baseFontSize; ; size = Math.max(minFontSize, size - step)) {
    const { lineCount } = layout(prepare(text, `${fontWeight} ${size}px ${fontFamily}`), maxWidth, size * LINE_HEIGHT);
    if (lineCount <= 1) return { fontSize: size, fits: true };
    if (size <= minFontSize) return { fontSize: minFontSize, fits: false };
  }
};

export const createPageHelpers = (project: Project, nodeOf: (target: unknown) => StageNode | null) => {
  const sources = new Set<FrameSource>();
  const { signal } = new AbortController();
  return {
    api: {
      assetUrl: (address: string) => new URL(address, "http://localhost/index.html").href,
      fitTextFontSize,
      pretext: { prepare, layout, prepareWithSegments, measureLineStats, measureNaturalWidth },
      getDuration: () => project.duration,
      getVariables: () => ({ ...project.variables }),
      registerFrameSource: (source: FrameSource) => {
        sources.add(source);
        return () => {
          if (sources.delete(source)) source.dispose?.();
        };
      },
    },
    hasSources: () => sources.size > 0,
    waits: () => [...sources].map(({ ready }) => ready),
    async drawSources(time: number): Promise<void> {
      for (const source of sources) {
        const node = nodeOf(source.element);
        const path: StageNode[] = [];
        for (let above = node; above; above = above.parent) path.unshift(above);
        let clock = time;
        const visible = path.every((step) => {
          const shown = isVisibleAt(step, clock);
          clock = localTime(step, clock);
          return shown;
        });
        if (!node || !visible) continue;
        const { start = 0, duration = Infinity, fps = 30 } = source.sourceRange ?? {};
        await source.render(start + Math.min(clock, duration - 1 / fps), signal);
      }
    },
  };
};
