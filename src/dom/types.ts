import type { Canvas, Image } from "@napi-rs/canvas";
import type { Rule } from "../css/types.ts";
import type { Matrix } from "../geometry/matrix.ts";
import type { VideoInfo } from "../media/video.ts";
import type { Rate } from "../sound/automation.ts";
import type { VectorPart } from "../vector/part.ts";
import type { StageNode } from "./node.ts";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextRun {
  text: string;
  x: number;
  baseline: number;
  width: number;
  ascent: number;
  descent: number;
}

export interface Timing {
  start: number;
  duration: number;
  offset?: number;
  rate?: number;
}

export interface Sheet {
  rules: Rule[];
  variables: Map<string, string>;
}

export interface VectorRequest {
  wide: number;
  tall: number;
  color: string;
  detail: number;
  spill: number;
  attributes?: Record<string, string>;
}

export interface Vector {
  markup(request: VectorRequest): string;
  readonly width: number;
  readonly height: number;
  revision: number;
  readonly parts: VectorPart[];
}

export interface Still {
  picture: Canvas | Image;
  width: number;
  height: number;
}

export interface VideoClip {
  info: VideoInfo;
  offset: number;
  rate: Rate;
  loop: boolean;
}

export interface StageHost {
  invalidateLayout(): void;
  ensureLayout(): void;
  createCanvas(width: number, height: number, node: StageNode): Canvas;
  imageFor(url: string, node: StageNode): Still;
  facadeOf(node: StageNode | null | undefined): StageNode | Canvas | null;
  nodeOf(target: unknown): StageNode | null;
  select(root: StageNode, selector: string): (StageNode | VectorPart)[];
  part(target: StageNode | VectorPart | undefined): unknown;
  load(node: StageNode): void;
  addStyles(text: string, rules: Rule[]): void;
  requestPaint(node: StageNode): void;
  matrixOf(node: StageNode): Matrix;
  drawForeign(svg: string): Promise<Canvas | null>;
  paintElement(context: object, node: StageNode, x: number, y: number, width?: number, height?: number): void;
}

export type StageChild = StageNode | string;
export type Tweenable = number | string;
