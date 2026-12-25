import type { StageNode } from "../dom/node.ts";
import { hasDepth } from "../geometry/transform.ts";

interface Raised {
  node: StageNode;
  through: StageNode[];
}

const isItem = (node: StageNode): boolean => /flex|grid/.test(node.parent?.css.display ?? "");
const isLayered = (node: StageNode): boolean => node.css.zIndex !== null && (node.css.position !== "static" || isItem(node));
const isTurned = ({ parts }: StageNode): boolean => [parts.x, parts.y].some(({ px, percent }) => px !== 0 || percent !== 0) || parts.rotation !== 0 || parts.scaleX !== 1 || parts.scaleY !== 1;

export const levelOf = (node: StageNode): number => (isLayered(node) ? node.css.zIndex! : 0);

export const startsContext = (node: StageNode): boolean => {
  const { css } = node;
  return (
    !node.parent || node.parent.tag === "canvas" || isLayered(node) || css.isolated || css.position === "fixed" || Number(node.animated.get("opacity") ?? node.opacity) < 1 ||
    css.mixBlendMode !== "normal" || css.transform !== "none" || css.translate !== "none" || css.rotate !== "none" || css.scale !== "none" || node.animated.has("transform") || isTurned(node) || hasDepth(node) ||
    String(node.animated.get("filter") ?? node.filter ?? "none") !== "none" || css.backdropFilter !== "none" || css.clipPath !== "none" || css.mask.images.length > 0 || css.perspective !== null || css.transformStyle === "preserve-3d" || node.parent.css.transformStyle === "preserve-3d"
  );
};

const keepsOwnLayers = (node: StageNode): boolean => "_gsap" in node || node.tag === "canvas" || node.compositionId !== null || startsContext(node);

export const isRaised = (node: StageNode): boolean => isLayered(node) && node.css.zIndex !== 0 && !!node.parent && !keepsOwnLayers(node.parent);

export const raisedIn = (node: StageNode, through: StageNode[] = []): Raised[] =>
  node.nodes.flatMap((child): Raised[] => {
    if (through.length && isRaised(child)) return [{ node: child, through }];
    return keepsOwnLayers(child) || child.css.display === "none" ? [] : raisedIn(child, [...through, child]);
  });

export const blendsInside = (node: StageNode): boolean =>
  node.nodes.some((child) => child.css.display !== "none" && (child.css.mixBlendMode !== "normal" || (!startsContext(child) && blendsInside(child))));
