import { loadTaffy } from "taffy-layout";
import { StageNode } from "../dom/node.ts";
import { placeDescendants } from "./absolute.ts";
import { forgetMeasured } from "./flex-grid.ts";
import { layoutSized } from "./sized.ts";

export const prepareLayout = async (): Promise<void> => {
  await loadTaffy();
};

export const layoutRoot = (root: StageNode, width: number, height: number): void => {
  forgetMeasured();
  layoutSized(root, width, height, false, { width, height });
  placeDescendants(root, root, root);
};
