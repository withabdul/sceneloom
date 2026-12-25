import type { Image } from "@napi-rs/canvas";
import { StageNode, walk } from "../dom/node.ts";
import type { Vector } from "../dom/types.ts";
import { probeVideo } from "../media/video.ts";
import { notice } from "../notices.ts";
import type { Picture } from "../paint/background.ts";
import type { Project } from "../project.ts";
import { isVector } from "./pictures.ts";

const MOVING_PICTURE = /\.(gif|apng)([?#]|$)/i;

export const attachStaticMedia = (project: Project, pictures: Map<string, Picture | Vector>): void => {
  walk(project.root, (node) => {
    if (node.tag === "img") {
      const picture = pictures.get(node.element.attribs.src ?? "");
      if (!picture) {
        if (node.element.attribs.src) notice(`${node.source}: image not found: ${node.element.attribs.src.slice(0, 100)}`);
      } else if (isVector(picture)) node.vector = picture;
      else node.image = picture as Image;
      const moving = MOVING_PICTURE.test(node.element.attribs.src ?? "") && project.images.get(node.element.attribs.src!);
      if (moving) {
        const info = probeVideo(moving, node.source);
        if (info.duration * info.rate > 1.5) node.video = { info, offset: 0, rate: 1, loop: true };
      }
    }
    if (node.vector) StageNode.vectors.add(node);
    for (const side of ["width", "height"] as const) {
      const size = node.element.attribs[side];
      if (/^(img|svg|video)$/.test(node.tag) && size && /^[\d.]+%?$/.test(size)) {
        node.pinned = { before: [...(node.pinned?.before ?? []), { property: side, value: size.endsWith("%") ? size : `${size}px`, source: node.source }], after: node.pinned?.after ?? [] };
        node.compute();
      }
    }
  });
};
