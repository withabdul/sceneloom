import { createCanvas } from "@napi-rs/canvas";
import type { Still, Vector } from "../dom/types.ts";
import { notice } from "../notices.ts";
import type { Picture } from "../paint/background.ts";
import type { Project } from "../project.ts";
import { locate } from "../scene/files.ts";
import { isVector, loadPicture, rasterize } from "./pictures.ts";

export const BLANK: Still = { width: 1, height: 1, picture: createCanvas(1, 1) };

export const createStills = (project: Project, pictures: Map<string, Picture | Vector>) => {
  const flat = new Map<string, Still>();
  const wanted = new Set<string>();
  const flatten = async (url: string, picture: Picture | Vector): Promise<void> => {
    const { width, height } = picture;
    const detail = Math.min(4, 4096 / Math.max(width, height));
    flat.set(url, { width, height, picture: isVector(picture) ? await rasterize(picture, { wide: width, tall: height, color: "#000000", detail, spill: 0 }) : picture });
  };
  const prepare = async (): Promise<void> => {
    for (const [url, picture] of pictures) await flatten(url, picture);
  };
  const loadWanted = async (): Promise<boolean> => {
    const urls = [...wanted];
    wanted.clear();
    for (const url of urls) {
      try {
        const file = url.startsWith("data:") ? url : locate(project.directory, "index.html", url);
        await flatten(url, pictures.get(url) ?? (await loadPicture(url, file)));
      } catch (error) {
        notice((error as Error).message.slice(0, 200));
        flat.set(url, BLANK);
      }
    }
    return urls.length > 0;
  };
  const imageFor = (url: string): Still => {
    const still = flat.get(url);
    if (!still) wanted.add(url);
    return still ?? BLANK;
  };
  return { wanted, prepare, loadWanted, imageFor };
};
