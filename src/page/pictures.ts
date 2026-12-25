import { type Canvas, createCanvas, type Image, loadImage } from "@napi-rs/canvas";
import { readFileSync } from "node:fs";
import type { Vector, VectorRequest } from "../dom/types.ts";
import { SceneError } from "../errors.ts";
import type { Project } from "../project.ts";
import { parseVector } from "../vector/vector.ts";

export type Picture = Canvas | Image;

export const loadPicture = async (url: string, file: string): Promise<Picture | Vector> => {
  const bytes = file.startsWith("data:") ? Buffer.from(await (await fetch(file)).arrayBuffer()) : readFileSync(file);
  const start = bytes.subarray(0, 512).toString("latin1");
  const vector = /<svg|<\?xml|<!DOCTYPE svg|^\s*<!--/i.test(start) ? parseVector(bytes.toString("utf8")) : null;
  return vector ?? loadImage(bytes).catch(() => {
    throw new SceneError(url.slice(0, 100), "cannot read this image");
  });
};

export const loadPictures = async (project: Project): Promise<Map<string, Picture | Vector>> => {
  const pictures = new Map<string, Picture | Vector>();
  await Promise.all([...project.images].map(async ([url, file]) => pictures.set(url, await loadPicture(url, file))));
  return pictures;
};

export const isVector = (picture: Picture | Vector): picture is Vector => "markup" in picture;

export const rasterize = async (vector: Vector, request: VectorRequest): Promise<Canvas> => {
  const factor = (1 + request.spill * 2) * request.detail;
  const canvas = createCanvas(Math.max(1, Math.round(request.wide * factor)), Math.max(1, Math.round(request.tall * factor)));
  const image = await loadImage(Buffer.from(vector.markup(request)));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
};
