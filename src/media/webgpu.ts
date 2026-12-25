import { createCanvas, ImageData, type Canvas } from "@napi-rs/canvas";
import { drawableOf, type GpuSurface } from "../dom/surface.ts";
import { loadNative } from "../native.ts";

const { create, globals } = loadNative<typeof import("webgpu")>("webgpu");

interface CopySource {
  source: Canvas & { data?: Uint8ClampedArray };
  origin?: number[] | { x?: number; y?: number };
  flipY?: boolean;
}

const half = new Uint16Array(256);

const toHalf = (value: number): number => {
  if (value <= 0) return 0;
  if (value >= 1) return 0x3c00;
  const exponent = Math.floor(Math.log2(value));
  return exponent < -14 ? Math.round(value * 2 ** 24) : ((exponent + 15) << 10) | Math.round((value / 2 ** exponent - 1) * 1024);
};

const pixelsOf = ({ source, origin, flipY }: CopySource, width: number, height: number, premultiplied: boolean): Uint8ClampedArray => {
  const [x, y] = Array.isArray(origin) ? [origin[0] ?? 0, origin[1] ?? 0] : [origin?.x ?? 0, origin?.y ?? 0];
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  if (source.data && typeof source.data !== "function") context.putImageData(new ImageData(new Uint8ClampedArray(source.data), source.width, source.height), -x, -y);
  else context.drawImage(drawableOf(source), -x, -y);
  const { data } = context.getImageData(0, 0, width, height);
  if (premultiplied) for (let at = 0; at < data.length; at += 4) for (let channel = 0; channel < 3; channel++) data[at + channel] = (data[at + channel]! * data[at + 3]!) / 255;
  if (!flipY) return data;
  const flipped = new Uint8ClampedArray(data.length);
  for (let row = 0; row < height; row++) flipped.set(data.subarray(row * width * 4, (row + 1) * width * 4), (height - 1 - row) * width * 4);
  return flipped;
};

const patchQueue = (queue: GPUQueue): void => {
  const prototype = Object.getPrototypeOf(queue) as GPUQueue & { patched?: boolean };
  if (prototype.patched) return;
  Object.defineProperty(prototype, "patched", { value: true });
  for (let value = 0; value < 256; value++) half[value] = toHalf(value / 255);
  prototype.copyExternalImageToTexture = function (this: GPUQueue, from, to, size) {
    const [width = 1, height = 1] = Symbol.iterator in Object(size) ? [...(size as Iterable<number>)] : [(size as GPUExtent3DDict).width, (size as GPUExtent3DDict).height ?? 1];
    const data = pixelsOf(from as unknown as CopySource, width, height, Boolean(to.premultipliedAlpha));
    const { format } = to.texture;
    if (format.startsWith("bgra")) for (let at = 0; at < data.length; at += 4) [data[at], data[at + 2]] = [data[at + 2]!, data[at]!];
    const wide = format === "rgba16float";
    const bytes = wide ? Uint16Array.from(data, (value) => half[value]!) : data;
    this.writeTexture({ texture: to.texture, mipLevel: to.mipLevel ?? 0, origin: to.origin ?? [0, 0, 0] }, bytes as never, { bytesPerRow: width * (wide ? 8 : 4), rowsPerImage: height }, [width, height]);
  } as GPUQueue["copyExternalImageToTexture"];
};

export const installGpu = (): void => {
  const gpu = create([]);
  const request = gpu.requestAdapter.bind(gpu);
  gpu.requestAdapter = async (options) => {
    const adapter = await request(options);
    if (!adapter) return adapter;
    const open = adapter.requestDevice.bind(adapter);
    adapter.requestDevice = async (descriptor) => {
      const device = await open(descriptor);
      patchQueue(device.queue);
      return device;
    };
    return adapter;
  };
  Object.assign(globalThis, globals);
  const base = globalThis.navigator ?? {};
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { gpu, userAgent: base.userAgent ?? "sceneloom", language: "en-US", languages: ["en-US"], platform: base.platform ?? "", hardwareConcurrency: 4, maxTouchPoints: 0 } });
};

export const createGpuSurface = (firstWidth: number, firstHeight: number): GpuSurface => {
  let [width, height] = [firstWidth, firstHeight];
  let settings: GPUCanvasConfiguration | null = null;
  let texture: GPUTexture | null = null;
  let picture = createCanvas(Math.max(1, width), Math.max(1, height));
  let changed = false;
  const forget = () => {
    texture = null;
  };
  const context = {
    canvas: null as unknown,
    configure(next: GPUCanvasConfiguration) {
      settings = next;
      forget();
    },
    unconfigure() {
      settings = null;
      forget();
    },
    getConfiguration: () => settings,
    getCurrentTexture() {
      if (!settings) throw new Error("the WebGPU canvas is not configured");
      texture ??= settings.device.createTexture({ size: [Math.max(1, width), Math.max(1, height)], format: settings.format, viewFormats: settings.viewFormats, usage: (settings.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) | GPUTextureUsage.COPY_SRC });
      changed = true;
      return texture;
    },
  };
  const read = async (from: GPUTexture, { device, format, alphaMode }: GPUCanvasConfiguration): Promise<Canvas> => {
    const [wide, tall] = [from.width, from.height];
    const float = format === "rgba16float";
    const stride = Math.ceil((wide * (float ? 8 : 4)) / 256) * 256;
    const buffer = device.createBuffer({ size: stride * tall, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: from }, { buffer, bytesPerRow: stride }, [wide, tall]);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const mapped = buffer.getMappedRange();
    const pixels = new Uint8ClampedArray(wide * tall * 4);
    const swap = format.startsWith("bgra");
    if (float) {
      const source = new Float16Array(mapped);
      for (let row = 0; row < tall; row++) for (let at = 0; at < wide * 4; at++) pixels[row * wide * 4 + at] = source[(row * stride) / 2 + at]! * 255;
    } else {
      const source = new Uint8Array(mapped);
      for (let row = 0; row < tall; row++) pixels.set(source.subarray(row * stride, row * stride + wide * 4), row * wide * 4);
    }
    const solid = alphaMode !== "premultiplied";
    for (let at = 0; at < pixels.length; at += 4) {
      if (swap) [pixels[at], pixels[at + 2]] = [pixels[at + 2]!, pixels[at]!];
      const alpha = pixels[at + 3]!;
      if (solid) pixels[at + 3] = 255;
      else if (alpha && alpha < 255) for (let channel = 0; channel < 3; channel++) pixels[at + channel] = (pixels[at + channel]! * 255) / alpha;
    }
    buffer.unmap();
    buffer.destroy();
    const still = createCanvas(wide, tall);
    still.getContext("2d").putImageData(new ImageData(pixels, wide, tall), 0, 0);
    return still;
  };
  return {
    context,
    capture: () => (texture && settings ? read(texture, settings) : null),
    get width() { return width; },
    set width(value) { width = Number(value); forget(); },
    get height() { return height; },
    set height(value) { height = Number(value); forget(); },
    snapshot: () => picture,
    async refresh() {
      if (!changed || !texture || !settings) return;
      changed = false;
      picture = await read(texture, settings);
    },
  };
};
