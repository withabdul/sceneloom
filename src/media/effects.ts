import { readFileSync } from "node:fs";
import vm from "node:vm";
import type { Project } from "../project.ts";

interface Grading {
  refresh(): number;
  redraw(): number;
  waitForActiveLuts(): Promise<number>;
}

interface Library {
  createColorGradingRuntime(): Grading;
  initVfx(root: unknown, fps: number): unknown[];
  paintVfx(time: number, options: { engineMode: boolean }): void;
}

export interface Effects {
  paint(time: number): Promise<void>;
}

const LIBRARY = new URL("../../vendor/hyperframes-effects/effects.js", import.meta.url);

export const openEffects = (project: Project): Effects | null => {
  const { graded, chained } = project.effects;
  if (!graded && !chained) return null;
  vm.runInThisContext(readFileSync(LIBRARY, "utf8"), { filename: "hyperframes-effects" });
  const library = (globalThis as unknown as { __hfEffects: Library }).__hfEffects;
  const page = globalThis as unknown as { document: { body: { querySelectorAll(selector: string): unknown[] } } };
  const grading = graded ? library.createColorGradingRuntime() : null;
  let chains = "";
  return {
    async paint(time) {
      grading?.refresh();
      await grading?.waitForActiveLuts();
      grading?.redraw();
      if (!chained) return;
      const hosts = page.document.body.querySelectorAll("[data-vfx-chain]") as { getAttribute(name: string): string }[];
      const found = hosts.map((host) => host.getAttribute("data-vfx-chain")).join("\n");
      if (found !== chains) library.initVfx(page.document.body, project.fps);
      chains = found;
      library.paintVfx(time, { engineMode: true });
    },
  };
};
