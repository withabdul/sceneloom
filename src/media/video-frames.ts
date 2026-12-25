import { createCanvas, ImageData } from "@napi-rs/canvas";
import type { StageNode } from "../dom/node.ts";
import { isVisibleAt, localTime } from "../paint/timing.ts";
import type { Project } from "../project.ts";
import { sourceTimeAt } from "../sound/automation.ts";
import { openVideo, type VideoReader } from "./video.ts";

export const createVideoFrames = (project: Project) => {
  const shown = new Map<StageNode, number>();
  const readers = new Map<StageNode, VideoReader>();
  const refresh = async (node: StageNode, time: number): Promise<void> => {
    if (!isVisibleAt(node, time) || node.css.display === "none") return;
    if (node.video) {
      const { info, offset, rate, loop } = node.video;
      let moment = node.timing ? offset + sourceTimeAt(rate, time - node.timing.start) : node.tag === "img" ? time : node.moment;
      if (loop && moment >= info.duration) moment = offset + ((moment - offset) % (info.duration - offset));
      const reader = readers.get(node) ?? openVideo(info, project);
      readers.set(node, reader);
      const known = shown.get(node) === moment;
      const pixels = known ? null : await reader.frameAt(moment);
      shown.set(node, moment);
      node.moment = moment;
      if (known) return;
      if (!pixels) node.fail("no video frame could be read");
      else {
        node.snapshot ??= createCanvas(reader.width, reader.height);
        node.snapshot.getContext("2d").putImageData(new ImageData(pixels, reader.width, reader.height), 0, 0);
      }
    }
    const inner = localTime(node, time);
    for (const child of node.nodes) await refresh(child, inner);
  };
  return {
    refresh,
    close: (): void => {
      for (const reader of readers.values()) reader.close();
    },
  };
};
