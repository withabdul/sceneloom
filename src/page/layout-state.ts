import { fitContainers, StageNode } from "../dom/node.ts";
import { layoutRoot } from "../layout/layout.ts";
import type { Project } from "../project.ts";

export const createStageLayout = (project: Project) => {
  let stale = true;
  return {
    invalidate: () => void (stale = true),
    ensure: (): void => {
      StageNode.settle();
      if (!stale) return;
      stale = false;
      layoutRoot(project.root, project.width, project.height);
      for (let pass = 0; pass < 3 && fitContainers(project.root); pass++) layoutRoot(project.root, project.width, project.height);
    },
  };
};
