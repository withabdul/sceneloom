import { AlignContent, AlignItems, AlignSelf, BoxSizing, type Dimension, Display, FlexDirection, FlexWrap, GridAutoFlow, type GridPlacement, type GridTemplateComponent, JustifyContent, Style, TaffyTree, type TrackSizingFunction } from "taffy-layout";
import { computeStyle } from "../css/computed.ts";
import type { Alignment, Placement, Size, Track, TrackEdge } from "../css/types.ts";
import { createElement, StageNode } from "../dom/node.ts";
import { type Length, resolve } from "../values.ts";
import { BLANK, edgesOf, isFlowing, NARROWEST } from "./boxes.ts";
import { layoutSized } from "./sized.ts";
import type { Flow } from "./types.ts";

let measured = new WeakMap<StageNode, Map<string, { width: number; height: number }>>();

export const forgetMeasured = (): void => void (measured = new WeakMap());
const keyOf = (name: string): string => name.replace(/(^|-)(\w)/g, (_, __, letter: string) => letter.toUpperCase());
const alignment = <T>(values: Record<string, unknown>, name: Alignment | null): T | undefined => (name ? (values[keyOf(name)] as T) : undefined);

const dimension = (length: Length, base: number | null): number | `${number}%` =>
  length.choose ? resolve(length, base ?? 0) :
  !length.percent ? length.px : !length.px ? `${length.percent}%` : resolve(length, base ?? 0);

const trackEdge = (edge: TrackEdge, base: number | null): TrackSizingFunction["max"] =>
  typeof edge === "string" ? edge : "fr" in edge ? `${edge.fr}fr` : dimension(edge, base);

const tracksOf = (tracks: Track[], base: number | null): GridTemplateComponent[] => {
  const sizing = ({ min, max }: { min: TrackEdge; max: TrackEdge }) => ({ min: trackEdge(min, base), max: trackEdge(max, base) }) as TrackSizingFunction;
  return tracks.map((track) => ("repeat" in track ? { count: track.repeat, tracks: track.tracks.map(sizing) } : sizing(track)));
};

const placementOf = ([start, end]: [Placement, Placement]): { start: GridPlacement; end: GridPlacement } => {
  const read = (value: Placement): GridPlacement => (value === "auto" ? "auto" : "line" in value ? value.line : { span: value.span });
  return { start: read(start), end: read(end) };
};

const itemsOf = (node: StageNode): StageNode[] => {
  node.anonymous = [];
  const items = node.flow.flatMap((child) => {
    if (typeof child !== "string") return isFlowing(child) ? [child] : [];
    if (BLANK.test(child)) return [];
    const wrapper = createElement("div", node.source);
    wrapper.css = computeStyle("div", node.css, []);
    wrapper.parent = node;
    wrapper.contents = [child];
    node.anonymous.push(wrapper);
    return [wrapper];
  });
  return items.sort((a, b) => a.css.order - b.css.order);
};

const itemStyle = (item: StageNode, width: number | null, height: number | null, inGrid: boolean): Style => {
  const { css } = item;
  const edges = edgesOf(css, width ?? 0);
  const natural = item.naturalSize;
  const outer = css.boxSizing === "border-box" ? { width: 0, height: 0 } : { width: edges.horizontal, height: edges.vertical };
  const sized = (size: Size, base: number | null, extra: number): Dimension => {
    if (typeof size === "string") return "auto";
    const value = extra && base !== null && !inGrid ? resolve(size, base) : dimension(size, base);
    return typeof value === "number" ? value + extra : value;
  };
  const limited = (size: Length | null, base: number | null, extra: number): Dimension => (size ? sized(size, base, extra) : "auto");
  const side = (length: Length | null) => (length ? dimension(length, width) : "auto");
  const style = new Style();
  style.boxSizing = BoxSizing.BorderBox;
  style.display = Display.Block;
  style.width = sized(css.width, width, outer.width);
  style.height = sized(css.height, height, outer.height);
  if (css.minWidth) style.minWidth = limited(css.minWidth, width, outer.width);
  if (css.minHeight) style.minHeight = limited(css.minHeight, height, outer.height);
  if (css.overflow === "hidden") {
    if (!css.minWidth) style.minWidth = 0;
    if (!css.minHeight) style.minHeight = 0;
  }
  style.maxWidth = limited(css.maxWidth, width, outer.width);
  style.maxHeight = limited(css.maxHeight, height, outer.height);
  style.margin = { top: side(css.margin.top), right: side(css.margin.right), bottom: side(css.margin.bottom), left: side(css.margin.left) };
  style.flexGrow = css.flexGrow;
  style.flexShrink = css.flexShrink;
  style.flexBasis = sized(css.flexBasis, width, outer.width);
  style.alignSelf = alignment<AlignSelf>(AlignSelf, css.alignSelf);
  style.justifySelf = alignment<AlignSelf>(AlignSelf, css.justifySelf);
  style.gridColumn = placementOf(css.gridColumn);
  style.gridRow = placementOf(css.gridRow);
  const ratio = css.aspectRatio ?? (natural ? natural.width / natural.height : null);
  if (ratio) style.aspectRatio = ratio;
  if (natural) style.itemIsReplaced = true;
  return style;
};

export const layoutContainer = (node: StageNode, available: number, availableHeight: number | null): Flow => {
  const { css } = node;
  const edges = edgesOf(css, available);
  const narrowest = available <= NARROWEST;
  const width = Number.isFinite(available) && !narrowest ? available : null;
  node.runs = [];
  node.fragments = [];
  const items = itemsOf(node);
  const tree = new TaffyTree();
  tree.disableRounding();
  const style = new Style();
  style.boxSizing = BoxSizing.BorderBox;
  style.display = css.display.includes("grid") ? Display.Grid : Display.Flex;
  if (width !== null) style.width = width;
  if (availableHeight !== null) style.height = availableHeight;
  else if (css.minHeight) style.minHeight = Math.max(0, resolve(css.minHeight, 0) - (css.boxSizing === "border-box" ? edges.vertical : 0));
  const along = css.rtl && css.flexDirection.startsWith("row") ? (css.flexDirection === "row" ? "row-reverse" : "row") : css.flexDirection;
  style.flexDirection = FlexDirection[keyOf(along) as "Row"];
  style.flexWrap = { nowrap: FlexWrap.NoWrap, wrap: FlexWrap.Wrap, "wrap-reverse": FlexWrap.WrapReverse }[css.flexWrap];
  style.justifyContent = alignment<JustifyContent>(JustifyContent, css.justifyContent);
  style.alignContent = alignment<AlignContent>(AlignContent, css.alignContent);
  style.alignItems = alignment<AlignItems>(AlignItems, css.alignItems);
  style.justifyItems = alignment<AlignItems>(AlignItems, css.justifyItems);
  style.gap = { width: dimension(css.columnGap, width), height: dimension(css.rowGap, availableHeight) };
  if (style.display === Display.Grid) {
    style.gridTemplateColumns = tracksOf(css.gridTemplateColumns, width);
    style.gridTemplateRows = tracksOf(css.gridTemplateRows, availableHeight);
    style.gridAutoColumns = tracksOf(css.gridAutoColumns, width) as TrackSizingFunction[];
    style.gridAutoRows = tracksOf(css.gridAutoRows, availableHeight) as TrackSizingFunction[];
    const dense = css.gridAutoFlow.includes("dense") ? "Dense" : "";
    style.gridAutoFlow = GridAutoFlow[`${css.gridAutoFlow.includes("column") ? "Column" : "Row"}${dense}` as "Row"];
  }
  const leaves = items.map((item) => {
    const leaf = itemStyle(item, width, availableHeight, css.display.includes("grid"));
    const id = tree.newLeafWithContext(leaf, item);
    leaf.free();
    return id;
  });
  const root = tree.newWithChildren(style, leaves);
  style.free();
  tree.computeLayoutWithMeasure(root, { width: width ?? (narrowest ? "min-content" : "max-content"), height: availableHeight ?? "max-content" }, (known, room, _, item: StageNode | undefined, leaf) => {
    leaf.free();
    if (!item) return { width: 0, height: 0 };
    const space = known.width ?? (room.width === "max-content" ? Infinity : room.width === "min-content" ? NARROWEST : room.width);
    let sizes = measured.get(item);
    if (!sizes) measured.set(item, (sizes = new Map()));
    const key = `${space}|${known.width}|${known.height}`;
    let size = sizes.get(key);
    if (!size) {
      layoutSized(item, space, null, true, { width: known.width, height: known.height, item: true });
      sizes.set(key, (size = { width: item.box.width, height: item.box.height }));
    }
    return size;
  });
  let baseline: number | null = null;
  leaves.forEach((id, index) => {
    const item = items[index]!;
    const layout = tree.getLayout(id);
    const flow = layoutSized(item, layout.width, layout.height, true, { width: layout.width, height: layout.height, item: true });
    item.box.x = edges.left + layout.x;
    item.box.y = edges.top + layout.y;
    baseline ??= flow.baseline === null ? null : item.box.y + flow.baseline;
    layout.free();
  });
  const total = tree.getLayout(root);
  const flow = { width: total.width, height: total.height, baseline, marginTop: 0, marginBottom: 0 };
  total.free();
  tree.free();
  return flow;
};
