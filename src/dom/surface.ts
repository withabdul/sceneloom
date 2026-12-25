import { type Canvas, createCanvas } from "@napi-rs/canvas";
import { SceneError } from "../errors.ts";
import { mapFont } from "../fonts/faces.ts";
import { host } from "./host.ts";
import { NodeBase } from "./node-base.ts";
import { StageNode } from "./node.ts";

type Context2D = ReturnType<Canvas["getContext"]>;

export interface GlSurface {
  context: object;
  width: number;
  height: number;
  snapshot(): Canvas;
}

type GlFactory = (width: number, height: number, attributes: Record<string, unknown>) => GlSurface;

export interface GpuSurface extends GlSurface {
  capture(): Promise<Canvas> | null;
  refresh(): Promise<void>;
}

const gpuSurfaces = new Set<GpuSurface>();
let gpuFactory: ((width: number, height: number) => GpuSurface) | null = null;

export const useGpu = (factory: (width: number, height: number) => GpuSurface): void => {
  gpuFactory = factory;
};

export const refreshSurfaces = async (): Promise<void> => {
  for (const surface of gpuSurfaces) await surface.refresh();
};

const NODE = Symbol("node");
const GL = Symbol("gl");
const OWN = new Set(["constructor", "canvas", "width", "height", "nodes", "elements", "flow", "naturalSize", "rereadStyles", "growPseudoElements", "copyStylesTo"]);
const FIELDS = ["opacity", "filter", "transformOrigin", "force3D"];

type Surface = Canvas & { [NODE]?: StageNode; [GL]?: GlSurface };

let glFactory: GlFactory | null = null;
let facadePrototype: object | null = null;

export const useGl = (factory: GlFactory): void => {
  glFactory = factory;
};

export const nodeOf = (target: unknown): StageNode | null =>
  target instanceof StageNode ? target : ((target as Surface | null)?.[NODE] ?? null);

export const facadeOf = (node: StageNode | null | undefined): StageNode | Canvas | null => node?.canvas ?? node ?? null;

let taking: Promise<Canvas>[] | null = null;
let given: Canvas[] | null = null;

export const drawableOf = (canvas: Canvas): Canvas => {
  const surface = (canvas as Surface)[GL];
  if (!surface) return canvas;
  if (gpuSurfaces.has(surface as GpuSurface)) {
    if (given) return given.shift() ?? surface.snapshot();
    const still = taking && (surface as GpuSurface).capture();
    if (still) taking!.push(still);
  }
  return surface.snapshot();
};

export const withGpuPictures = async (draw: () => void): Promise<void> => {
  taking = gpuSurfaces.size ? [] : null;
  try {
    draw();
    const pictures = taking;
    taking = null;
    if (!pictures?.length) return;
    given = await Promise.all(pictures);
    draw();
  } finally {
    taking = given = null;
  }
};

const NOTHING = createCanvas(1, 1);

const sourceOf = (picture: Canvas): unknown => {
  if ((picture as Surface)[GL]) return drawableOf(picture);
  const node = nodeOf(picture);
  return node && !node.canvas ? (node.snapshot ?? node.image ?? NOTHING) : picture;
};

const patchContext = (context: Context2D): void => {
  const prototype = Object.getPrototypeOf(context) as Context2D & { patched?: boolean };
  if (prototype.patched) return;
  const { drawImage, createPattern } = prototype;
  prototype.drawImage = function (this: Context2D, picture: Canvas, ...rest: number[]) {
    return (drawImage as Function).call(this, sourceOf(picture), ...rest);
  } as typeof drawImage;
  prototype.createPattern = function (this: Context2D, picture: Canvas, ...rest: unknown[]) {
    return (createPattern as Function).call(this, sourceOf(picture), ...rest);
  } as typeof createPattern;
  Object.assign(prototype, {
    drawElementImage(this: Context2D, element: unknown, x = 0, y = 0, width?: number, height?: number) {
      const node = nodeOf(element);
      if (node) host.paintElement(this, node, x, y, width, height);
      return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, is2D: true, isIdentity: true, toString: () => "matrix(1, 0, 0, 1, 0, 0)" };
    },
  });
  let owner: object | null = prototype;
  while (owner && !Object.getOwnPropertyDescriptor(owner, "font")) owner = Object.getPrototypeOf(owner);
  const font = owner && Object.getOwnPropertyDescriptor(owner, "font");
  if (font?.set) Object.defineProperty(prototype, "font", { configurable: true, get: font.get, set(this: Context2D, value: string) { font.set!.call(this, mapFont(value)); } });
  Object.defineProperty(prototype, "patched", { value: true });
};

const takesElements = (context: object) => Object.fromEntries((["texImage2D", "texSubImage2D"] as const).map((name) => {
  const upload = (context as Record<string, Function>)[name]!.bind(context);
  return [name, (...values: unknown[]) => {
    const node = nodeOf(values.at(-1));
    return upload(...(node && !node.canvas ? [...values.slice(0, -1), node.snapshot ?? node.image ?? NOTHING] : values));
  }];
}));

const nodeMembers = (): Map<string, PropertyDescriptor> => {
  const members = new Map<string, PropertyDescriptor>();
  const beyond = Object.getPrototypeOf(NodeBase.prototype);
  for (let holder: object = StageNode.prototype; holder !== beyond; holder = Object.getPrototypeOf(holder)) {
    for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(holder))) if (!members.has(name)) members.set(name, descriptor);
  }
  return members;
};

const buildPrototype = (sample: Canvas): object => {
  const native = Object.getPrototypeOf(sample) as Canvas;
  const prototype = Object.create(native);
  const members = nodeMembers();
  for (const name of [...members.keys(), ...FIELDS]) {
    if (OWN.has(name) || name in native) continue;
    const method = typeof members.get(name)?.value === "function";
    Object.defineProperty(prototype, name, {
      configurable: true,
      get(this: Surface) {
        const node = this[NODE] as unknown as Record<string, unknown>;
        return method ? (node[name] as Function).bind(node) : node[name];
      },
      set(this: Surface, value: unknown) {
        (this[NODE] as unknown as Record<string, unknown>)[name] = value;
      },
    });
  }
  prototype.getContext = function (this: Surface, kind: string, attributes: Record<string, unknown> = {}) {
    if (kind === "2d") {
      const context = native.getContext.call(this, "2d", attributes);
      patchContext(context);
      return context;
    }
    if (this[GL]) return this[GL].context;
    if (kind !== "webgl2" && kind !== "webgl" && kind !== "experimental-webgl" && !(kind === "webgpu" && gpuFactory)) return null;
    if (!glFactory && kind !== "webgpu") throw new SceneError(this[NODE]?.source ?? "scene", "WebGL needs the Node renderer; load Three.js with a <script> tag so sceneloom can detect it");
    const surface = kind === "webgpu" ? gpuFactory!(this.width, this.height) : glFactory!(this.width, this.height, attributes);
    if (kind === "webgpu") {
      gpuSurfaces.add(surface as GpuSurface);
      Object.assign(surface.context, { canvas: this });
    }
    this[GL] = surface;
    for (const side of ["width", "height"] as const) {
      Object.defineProperty(this, side, { get: () => surface[side], set: (value: number) => (surface[side] = value) });
    }
    if (kind !== "webgpu") Object.assign(surface.context, takesElements(surface.context), {
      texElementImage2D(this: { texImage2D: Function }, target: number, level: number, internal: number, format: number, type: number, element: unknown) {
        const node = nodeOf(element);
        if (!node) return;
        host.ensureLayout();
        const still = createCanvas(Math.max(1, Math.round(node.box.width)), Math.max(1, Math.round(node.box.height)));
        host.paintElement(still.getContext("2d"), node, 0, 0);
        this.texImage2D(target, level, internal, format, type, still);
      },
    });
    return surface.context;
  };
  return prototype;
};

export const createSurface = (width: number, height: number, node: StageNode): Canvas => {
  const canvas = createCanvas(width, height) as Surface;
  facadePrototype ??= buildPrototype(canvas);
  Object.setPrototypeOf(canvas, facadePrototype);
  Object.defineProperty(canvas, NODE, { value: node });
  return canvas;
};
