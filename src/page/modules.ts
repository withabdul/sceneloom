import { type Canvas, type Image, loadImage } from "@napi-rs/canvas";
import { resolveObjectURL } from "node:buffer";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { host } from "../dom/host.ts";
import { createElement } from "../dom/node.ts";
import { facadeOf } from "../dom/surface.ts";
import { SceneError } from "../errors.ts";
import { notice } from "../notices.ts";
import type { Project, SceneScript } from "../project.ts";
import { cached, REMOTE } from "../remote.ts";
import { locate, withoutPageOrigin } from "../scene/files.ts";
import type { ScriptRunner } from "../stage.ts";
import { PageRequest } from "./request.ts";

const THREE_BUILD = /\/three(?:@[\w.^~-]+)?\/build\/three(?:\.module|\.core)?(?:\.min)?\.js/;
const THREE_WEBGPU = /\/three(?:@[\w.^~-]+)?\/build\/three\.(webgpu|tsl)/;
const THREE_ADDON = /\/three(?:@[\w.^~-]+)?\/(?:examples\/jsm|addons)\/(.*)$/;
const ENGINE = import.meta.url;
const DOT_LOTTIE = "sceneloom:dotlottie";
const THREE_SOURCE = /\/node_modules\/three\/build\//;
const UUID_RANDOM = "Math.random() * 0xffffffff";

type ImageFacade = Canvas & { src: string; onload: ((event: unknown) => void) | null; onerror: ((event: unknown) => void) | null };

const mapped = (specifier: string, imports: Record<string, string>): string => {
  if (imports[specifier]) return imports[specifier];
  const prefix = Object.keys(imports).filter((key) => key.endsWith("/") && specifier.startsWith(key)).sort((a, b) => b.length - a.length)[0];
  return prefix ? imports[prefix] + specifier.slice(prefix.length) : specifier;
};

const localThree = (given: string): string => {
  if (REMOTE.test(given)) return given;
  const specifier = given;
  const gpu = specifier.match(THREE_WEBGPU)?.[1];
  if (gpu) return `three/${gpu}`;
  if (THREE_BUILD.test(specifier)) return "three";
  const addon = specifier.match(THREE_ADDON)?.[1];
  return addon ? `three/addons/${addon.replace(/[?#].*$/, "")}` : specifier;
};

const origins = new Map<string, string>();

const installImports = (project: Project, inline: Map<string, string>): void => {
  registerHooks({
    resolve(specifier, context, next) {
      if (inline.has(specifier)) return { url: specifier, format: "module", shortCircuit: true };
      const origin = origins.get(context.parentURL ?? "");
      const absolute = REMOTE.test(specifier) ? specifier : origin && /^[./]/.test(specifier) ? new URL(specifier, origin).href : null;
      if (absolute) {
        const url = pathToFileURL(cached(absolute, "scene")).href;
        origins.set(url, absolute);
        return { url, format: "module", shortCircuit: true };
      }
      if (!context.parentURL?.startsWith("file:")) return next(specifier, context);
      const wanted = origin ? mapped(specifier, project.imports) : specifier;
      if (origin && REMOTE.test(wanted)) {
        const url = pathToFileURL(cached(wanted, "scene")).href;
        origins.set(url, wanted);
        return { url, format: "module", shortCircuit: true };
      }
      if (origin && /^(three|gsap)(\/|$)/.test(wanted)) return next(wanted === "gsap" ? "gsap/gsap-core" : wanted, { ...context, parentURL: ENGINE });
      const parent = fileURLToPath(context.parentURL.replace(/[?#].*$/, ""));
      const local = path.relative(project.directory, parent);
      const isScene = !local.startsWith("..") && !path.isAbsolute(local) && !local.includes("node_modules");
      if (!isScene) return next(specifier, context);
      if (/dotlottie-web/.test(specifier)) return { url: DOT_LOTTIE, format: "module", shortCircuit: true };
      const target = localThree(mapped(specifier, project.imports));
      if (target === "three" || target.startsWith("three/") || /^gsap(\/|$)/.test(target)) return next(target === "gsap" ? "gsap/gsap-core" : target === "gsap/SplitText" ? `./split-text${path.extname(ENGINE)}` : target, { ...context, parentURL: ENGINE });
      if (REMOTE.test(target)) {
        const url = pathToFileURL(cached(target, local)).href;
        origins.set(url, target);
        return { url, format: "module", shortCircuit: true };
      }
      if (/^[./]/.test(target)) {
        const file = path.resolve(path.dirname(parent), target);
        const url = existsSync(file) ? file : locate(project.directory, local, target.replace(/^\//, ""));
        return { url: pathToFileURL(url).href, format: "module", shortCircuit: true };
      }
      return next(target, context);
    },
    load(url, context, next) {
      const source = inline.get(url);
      if (source !== undefined) return { format: "module", source, shortCircuit: true };
      const loaded = next(url, context);
      if (!THREE_SOURCE.test(url) || !loaded.source) return loaded;
      return { ...loaded, source: Buffer.from(loaded.source as Uint8Array).toString("utf8").replaceAll(UUID_RANDOM, "globalThis.__uuidRandom() * 0xffffffff") };
    },
  });
};

export const createScriptRunner = (project: Project): ScriptRunner => {
  const inline = new Map<string, string>();
  const pending = new Set<Promise<unknown>>();
  let failure: unknown = null;
  let count = 0;
  inline.set(DOT_LOTTIE, "export const DotLottie = globalThis.DotLottie;");
  installImports(project, inline);

  const track = <T>(work: Promise<T>): Promise<T> => {
    pending.add(work);
    const done = () => void pending.delete(work);
    work.then(done, done);
    return work;
  };

  const readNow = (address: string): Buffer => {
    const reference = withoutPageOrigin(address);
    if (reference.startsWith("file:")) return readFileSync(fileURLToPath(reference));
    if (REMOTE.test(reference)) return readFileSync(cached(reference, "scene"));
    return readFileSync(locate(project.directory, "index.html", reference.replace(/^\//, "")));
  };

  const read = async (address: string): Promise<Buffer> => {
    const reference = withoutPageOrigin(address);
    if (reference.startsWith("blob:")) {
      const blob = resolveObjectURL(reference);
      if (!blob) throw new SceneError("scene", "this blob URL no longer exists");
      return Buffer.from(await blob.arrayBuffer());
    }
    if (reference.startsWith("data:")) return Buffer.from(await (await nativeFetch(reference)).arrayBuffer());
    return readNow(reference);
  };
  PageRequest.readNow = readNow;

  const open = async (bytes: Buffer): Promise<Canvas | Image> => {
    const foreign = bytes.includes("<foreignObject") ? await host.drawForeign(bytes.toString("utf8")) : null;
    return foreign ?? loadImage(bytes);
  };

  const createImage = (): ImageFacade => {
    const image = facadeOf(createElement("canvas", "script")) as ImageFacade;
    const listeners = { load: new Set<Function>(), error: new Set<Function>() };
    let address = "";
    let complete = false;
    const emit = (type: "load" | "error", detail?: unknown) => {
      const event = { type, target: image, error: detail };
      for (const listener of [...listeners[type]]) listener.call(image, event);
      (type === "load" ? image.onload : image.onerror)?.call(image, event);
    };
    Object.defineProperties(image, {
      onload: { value: null, writable: true },
      onerror: { value: null, writable: true },
      complete: { get: () => complete },
      naturalWidth: { get: () => image.width },
      naturalHeight: { get: () => image.height },
      addEventListener: { value: (type: "load" | "error", listener: Function) => listeners[type]?.add(listener) },
      removeEventListener: { value: (type: "load" | "error", listener: Function) => listeners[type]?.delete(listener) },
      decode: { value: () => Promise.all(pending) },
      src: {
        get: () => address,
        set: (value: string) => {
          address = value;
          complete = false;
          track(read(value).then(open).then((loaded) => {
            image.width = loaded.width;
            image.height = loaded.height;
            image.getContext("2d").drawImage(loaded, 0, 0);
            complete = true;
            emit("load");
          })).catch((error) => {
            notice((error as Error).message.slice(0, 200));
            emit("error", error);
          });
        },
      },
    });
    return image;
  };

  const nativeFetch = globalThis.fetch;
  const NativeRequest = globalThis.Request;
  const { createElement: createNode, createElementNS: createVectorNode } = document as unknown as { createElement: (tag: string) => unknown; createElementNS: (space: string, tag: string) => unknown };
  const create = (tag: string) => (tag.toLowerCase() === "img" ? createImage() : createNode(tag));
  Object.assign(document, { createElement: create, createElementNS: (space: string, tag: string) => (tag.toLowerCase() === "img" ? createImage() : createVectorNode(space, tag)) });
  let uuidSeed = 1;
  Object.assign(globalThis, {
    __uuidRandom: () => {
      uuidSeed = (Math.imul(uuidSeed, 1664525) + 1013904223) >>> 0;
      return uuidSeed / 2 ** 32;
    },
    Image: function () {
      return createImage();
    },
    Request: class {
      url: string;
      constructor(input: string | Request) {
        this.url = typeof input === "string" ? input : input.url;
      }
    },
    fetch: (input: string | URL | Request) => {
      const address = typeof input === "string" ? input : input instanceof NativeRequest || "url" in input ? (input as Request).url : input.href;
      return track(read(address).then((bytes) => new Response(new Uint8Array(bytes), { status: 200, headers: { "content-length": String(bytes.length) } })).catch((error) => {
        notice((error as Error).message.slice(0, 200));
        throw error;
      }));
    },
  });

  return {
    async run({ kind, code, file, source }: SceneScript) {
      if (kind === "three") {
        (globalThis as { THREE?: unknown }).THREE = { ...(await import("three")) };
        return;
      }
      const url = `${pathToFileURL(file).href}?scene=${++count}`;
      inline.set(url, code ?? "");
      try {
        await import(url);
      } catch (error) {
        throw error instanceof SceneError ? error : new SceneError(source, error instanceof Error ? error.message : typeof error === "object" ? ((error as { message?: string; type?: string; error?: Error })?.message ?? (error as { error?: Error })?.error?.message ?? JSON.stringify(error)) : String(error));
      }
    },
    async settle() {
      for (let quiet = 0; quiet < 3; quiet++) {
        await new Promise((resolve) => setImmediate(resolve));
        if (pending.size) {
          await Promise.allSettled(pending);
          quiet = -1;
        }
        if (failure) throw failure;
      }
    },
  };
};
