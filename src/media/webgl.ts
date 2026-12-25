import { createCanvas, ImageData, type Canvas } from "@napi-rs/canvas";
import type { GlSurface } from "../dom/surface.ts";
import { loadNative } from "../native.ts";

const PIXELS = { rgba: 0x1908, byte: 0x1401, framebuffer: 0x8d40, readFramebuffer: 0x8ca8, packBuffer: 0x88eb, readBinding: 0x8caa, packBinding: 0x88ed };

const contexts = new WeakSet<object>();


class SceneContext {
  static [Symbol.hasInstance](value: unknown): boolean { return typeof value === "object" && value !== null && contexts.has(value); }
}
Object.defineProperty(globalThis, "WebGL2RenderingContext", { value: SceneContext, writable: true, configurable: true });

Object.defineProperty(SceneContext, "name", { value: "WebGL2RenderingContext" });

export const createGlSurface = (width: number, height: number, attributes: Record<string, unknown>): GlSurface => {
  const canvas = loadNative<typeof import("gl")>("gl").createCanvas(width, height);
  const context = canvas.getContext("webgl2", { ...attributes, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
  if (!context) throw new Error("cannot open a WebGL2 context on this computer");
  contexts.add(context);
  Object.defineProperty(context, "constructor", { value: SceneContext, configurable: true });
  for (const holder of [context, Object.getPrototypeOf(context)]) for (const [name, value] of Object.entries(Object.getOwnPropertyDescriptors(holder))) {
    if (/^[A-Z][A-Z0-9_]+$/.test(name) && typeof value.value === "number" && !(name in SceneContext)) Object.defineProperty(SceneContext, name, { value: value.value });
  }
  const premultiplied = attributes.premultipliedAlpha !== false;
  let copy: Canvas | null = null;
  let pixels = new Uint8Array(0);

  const snapshot = (): Canvas => {
    const [wide, tall] = [canvas.width, canvas.height];
    const size = wide * tall * 4;
    if (pixels.length !== size) pixels = new Uint8Array(size);
    if (!copy || copy.width !== wide || copy.height !== tall) copy = createCanvas(wide, tall);
    const framebuffer = context.getParameter(PIXELS.readBinding);
    const buffer = context.getParameter(PIXELS.packBinding);
    if (framebuffer) context.bindFramebuffer(PIXELS.readFramebuffer, null);
    if (buffer) context.bindBuffer(PIXELS.packBuffer, null);
    context.readPixels(0, 0, wide, tall, PIXELS.rgba, PIXELS.byte, pixels);
    if (framebuffer) context.bindFramebuffer(PIXELS.readFramebuffer, framebuffer);
    if (buffer) context.bindBuffer(PIXELS.packBuffer, buffer);

    const upright = new Uint8ClampedArray(size);
    const stride = wide * 4;
    for (let row = 0; row < tall; row++) upright.set(pixels.subarray(row * stride, (row + 1) * stride), (tall - 1 - row) * stride);
    if (premultiplied) {
      for (let index = 3; index < size; index += 4) {
        const alpha = upright[index]!;
        if (alpha === 255 || alpha === 0) continue;
        const scale = 255 / alpha;
        upright[index - 3] = upright[index - 3]! * scale;
        upright[index - 2] = upright[index - 2]! * scale;
        upright[index - 1] = upright[index - 1]! * scale;
      }
    }
    copy.getContext("2d").putImageData(new ImageData(upright, wide, tall), 0, 0);
    return copy;
  };

  return {
    context,
    snapshot,
    get width() { return canvas.width; },
    set width(value) { canvas.width = value; },
    get height() { return canvas.height; },
    set height(value) { canvas.height = value; },
  };
};
