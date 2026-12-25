import { type Canvas, createCanvas, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import { parseStyleSheet } from "../css/sheet.ts";
import { useHost } from "../dom/host.ts";
import { createElement, StageNode } from "../dom/node.ts";
import { createSurface, facadeOf, nodeOf, withGpuPictures } from "../dom/surface.ts";
import type { Vector } from "../dom/types.ts";
import { matrixOf } from "../geometry/transform.ts";
import { probeVideo } from "../media/video.ts";
import { notice } from "../notices.ts";
import type { Picture } from "../paint/background.ts";
import { paintNode } from "../paint/node.ts";
import type { Project } from "../project.ts";
import { locate } from "../scene/files.ts";
import { createDocument, exposed } from "./document.ts";
import { createStageLayout } from "./layout-state.ts";
import { isVector, loadPicture } from "./pictures.ts";
import { createStills } from "./stills.ts";

interface HostParts {
  project: Project;
  pictures: Map<string, Picture | Vector>;
  stills: ReturnType<typeof createStills>;
  layout: ReturnType<typeof createStageLayout>;
  select: ReturnType<typeof createDocument>;
  refreshVectors: () => Promise<void>;
  clock: () => number;
}

export const connectHost = ({ project, pictures, stills, layout, select, refreshVectors, clock }: HostParts) => {
  const repaints = new Set<StageNode>();
  const firePaints = async (): Promise<void> => {
    for (let round = 0; round < 8 && repaints.size; round++) {
      const nodes = [...repaints];
      repaints.clear();
      layout.ensure();
      await settleImages();
      if (StageNode.vectors.size) await refreshVectors();
      await withGpuPictures(() => nodes.forEach((node) => node.dispatchEvent({ type: "paint" })));
      await Promise.resolve();
    }
  };
  const drawForeign = async (text: string): Promise<Canvas | null> => {
    const [, opening = "", inside = ""] = text.match(/<svg\b([^>]*)>[\s\S]*?<foreignObject\b[^>]*>([\s\S]*)<\/foreignObject>/i) ?? [];
    if (!inside) return null;
    const side = (name: string) => Number(opening.match(new RegExp(`\\b${name}="([\\d.]+)`))?.[1] ?? 0);
    const [width, height] = [side("width"), side("height")];
    if (!width || !height) return null;
    const holder = createElement("div", "script");
    holder.setAttribute("style", `position:absolute;left:0;top:0;width:${width}px;height:${height}px`);
    holder.innerHTML = inside;
    project.root.insertBefore(holder, null);
    for (const node of holder.querySelectorAll("img") as { decode(): Promise<void> }[]) await node.decode();
    layout.invalidate();
    layout.ensure();
    const picture = createCanvas(width, height);
    paintNode(picture.getContext("2d"), holder, clock());
    holder.remove();
    return picture;
  };
  const openPicture = async (src: string, file: string): Promise<Picture | Vector> => {
    const text = /^data:image\/svg/.test(src) ? await (await fetch(src)).text() : "";
    return (text.includes("foreignObject") && (await drawForeign(text))) || loadPicture(src, file);
  };
  useHost({
    invalidateLayout: layout.invalidate,
    ensureLayout: layout.ensure,
    createCanvas: createSurface,
    imageFor: stills.imageFor,
    drawForeign,
    paintElement: (target, node, x, y, width = node.box.width, height = node.box.height) => {
      layout.ensure();
      const pen = target as SKRSContext2D;
      const origin = node.box;
      pen.save();
      pen.translate(x, y);
      if (origin.width && origin.height) pen.scale(width / origin.width, height / origin.height);
      pen.translate(-origin.x, -origin.y);
      paintNode(pen, node, clock());
      pen.restore();
    },
    requestPaint: (node) => void repaints.add(node),
    matrixOf,
    addStyles: (text, rules) => {
      const sheet = parseStyleSheet(text, "script", 1_000_000 + rules.length);
      rules.push(...sheet.rules);
      for (const [name, frames] of sheet.keyframes) project.keyframes.set(name, frames);
      if (project.root.css) project.root.refresh();
    },
    facadeOf,
    nodeOf,
    select,
    part: exposed,
    load: (node) => {
      const { src = "" } = node.element.attribs;
      if (node.tag === "video") {
        node.video = { info: probeVideo(locate(project.directory, node.source === "script" ? "index.html" : node.source, src), node.source), offset: 0, rate: 1, loop: false };
        layout.invalidate();
        for (const type of ["loadedmetadata", "loadeddata", "canplay", "canplaythrough"]) queueMicrotask(() => node.dispatchEvent({ type }));
        return;
      }
      const known = pictures.get(src);
      const accept = (picture: Picture | Vector) => {
        if (isVector(picture)) {
          node.vector = picture;
          StageNode.vectors.add(node);
        } else node.image = picture as Image;
        layout.invalidate();
        node.loading = false;
        node.dispatchEvent({ type: "load" });
      };
      if (known) return accept(known);
      node.loading = true;
      loading.push(Promise.resolve().then(() => openPicture(src, src.startsWith("data:") ? src : locate(project.directory, node.source, src))).then((picture) => {
        pictures.set(src, picture);
        accept(picture);
      }).catch((error) => {
        node.loading = false;
        notice((error as Error).message.slice(0, 200));
        node.dispatchEvent({ type: "error" });
      }));
    },
  });
  const loading: Promise<unknown>[] = [];
  const settleImages = async (): Promise<void> => {
    while (loading.length) await Promise.all(loading.splice(0));
  };
  return { firePaints, settleImages };
};
