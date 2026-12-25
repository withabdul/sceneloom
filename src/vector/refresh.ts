import { StageNode } from "../dom/node.ts";
import { matrixOf } from "../geometry/transform.ts";
import { rasterize } from "../page/pictures.ts";

export const createVectorRefresh = (root: StageNode) => {
  const drawn = new WeakMap<StageNode, string>();
  const refreshVectors = async (): Promise<void> => {
    for (const node of StageNode.vectors) {
      let top: StageNode = node;
      while (top.parent) top = top.parent;
      if (top !== root) continue;
      let scale = 1;
      let visible = node.css.display !== "none";
      for (let current: StageNode | null = node; current; current = current.parent) {
        const [a, b, c, d] = matrixOf(current);
        scale *= Math.max(Math.hypot(a, b), Math.hypot(c, d));
        visible &&= current.css.display !== "none";
      }
      const { width, height } = node.box;
      node.spill = node.tag === "svg" && node.css.overflow === "visible" ? 1 : 0;
      if (!visible || width < 0.5 || height < 0.5 || !scale) continue;
      const detail = Math.min(2 ** Math.max(0, Math.ceil(Math.log2(scale) - 0.01)), 4096 / (Math.max(width, height) * (1 + node.spill * 2)));
      const vector = node.vector!;
      const cover = Math.max(width / vector.width, height / vector.height);
      const size = node.tag === "svg" ? { width, height } : { width: vector.width * cover, height: vector.height * cover };
      const attributes = node.tag === "svg" ? node.vectorAttributes() : {};
      const key = `${size.width}x${size.height}x${detail}|${node.css.color}|${vector.revision}|${JSON.stringify(attributes)}`;
      if (drawn.get(node) === key) continue;
      node.snapshot = await rasterize(vector, { wide: size.width, tall: size.height, color: node.css.color, detail, spill: node.spill, attributes });
      drawn.set(node, key);
    }
  };
  return refreshVectors;
};
