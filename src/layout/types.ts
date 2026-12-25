import { StageNode } from "../dom/node.ts";

export interface Extent {
  above: number;
  below: number;
}

export interface Flow {
  width: number;
  height: number;
  baseline: number | null;
  marginTop: number;
  marginBottom: number;
}

export interface Forced {
  width?: number;
  height?: number;
  item?: boolean;
}

export type Token =
  | { kind: "text"; owner: StageNode; text: string; space: boolean; soft?: boolean; width: number }
  | { kind: "edge"; owner: StageNode; start: boolean; width: number }
  | { kind: "box"; node: StageNode; width: number; extent: Extent }
  | { kind: "break" };
