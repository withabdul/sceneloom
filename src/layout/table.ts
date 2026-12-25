import { isOutOfFlow } from "../css/properties.ts";
import type { StageNode } from "../dom/node.ts";
import { resolve } from "../values.ts";
import type { Flow } from "./types.ts";

type Measure = (node: StageNode, available: number, height: number | null, shrink: boolean, forced?: { width?: number; height?: number }) => Flow;

interface Cell {
  node: StageNode;
  row: number;
  column: number;
  columns: number;
  rows: number;
  minimum: number;
  maximum: number;
}

interface Row {
  node: StageNode;
  group: StageNode | null;
}

const NARROW = 1e-7;
const GROUP_ORDER: Record<string, number> = { "table-header-group": 0, "table-footer-group": 2 };

const shown = (node: StageNode): StageNode[] => node.elements.filter(({ css }) => css.display !== "none" && !isOutOfFlow(css));
const sum = (values: number[], from = 0, to = values.length): number => values.slice(from, to).reduce((total, value) => total + value, 0);
const spanOf = (node: StageNode, name: string): number => Math.max(1, Math.trunc(Number(node.element.attribs[name] ?? 1)) || 1);

const rowsOf = (table: StageNode): Row[] => {
  const parts = shown(table).filter(({ css }) => css.display !== "table-caption");
  return parts
    .toSorted((a, b) => (GROUP_ORDER[a.css.display] ?? 1) - (GROUP_ORDER[b.css.display] ?? 1))
    .flatMap((part): Row[] => (part.css.display === "table-row" ? [{ node: part, group: null }] : shown(part).map((node) => ({ node, group: part }))));
};

const cellsOf = (rows: Row[]): Cell[] => {
  const taken = new Set<string>();
  return rows.flatMap(({ node }, row) => {
    let column = 0;
    return shown(node).map((cell) => {
      while (taken.has(`${row}:${column}`)) column++;
      const [columns, height] = [spanOf(cell, "colspan"), Math.min(spanOf(cell, "rowspan"), rows.length - row)];
      for (let down = 0; down < height; down++) for (let across = 0; across < columns; across++) taken.add(`${row + down}:${column + across}`);
      const placed = { node: cell, row, column, columns, rows: height, minimum: 0, maximum: 0 };
      column += columns;
      return placed;
    });
  });
};

const spread = (cells: Cell[], count: number, side: "minimum" | "maximum", spacing: number): number[] => {
  const widths = Array.from({ length: count }, () => 0);
  for (const cell of cells.toSorted((a, b) => a.columns - b.columns)) {
    const missing = cell[side] - sum(widths, cell.column, cell.column + cell.columns) - spacing * (cell.columns - 1);
    if (missing > 0) for (let index = 0; index < cell.columns; index++) widths[cell.column + index]! += missing / cell.columns;
  }
  return widths;
};

const share = (room: number, minimum: number[], maximum: number[]): number[] => {
  const [least, most] = [sum(minimum), sum(maximum)];
  if (!Number.isFinite(room)) return maximum;
  if (room <= least) return minimum;
  if (room >= most) return maximum.map((width) => width + (room - most) * (most ? width / most : 1 / maximum.length));
  return minimum.map((width, index) => width + ((room - least) * (maximum[index]! - width)) / (most - least));
};

export const lower = (cell: StageNode, distance: number): void => {
  if (!distance) return;
  for (const run of cell.runs) run.baseline += distance;
  for (const child of [...cell.nodes, ...cell.anonymous]) child.box.y += distance;
};

export const layoutTable = (table: StageNode, edges: { left: number; top: number }, available: number, measure: Measure): Flow => {
  table.runs = [];
  table.fragments = [];
  table.anonymous = [];
  const rows = rowsOf(table);
  const cells = cellsOf(rows);
  const count = Math.max(0, ...cells.map(({ column, columns }) => column + columns));
  const joined = table.css.borderCollapse;
  const spacing = joined ? -Math.max(0, ...cells.map(({ node: { css } }) => (css.border.left.style === "none" ? 0 : css.border.left.width))) : table.css.borderSpacing;
  const rim = joined ? 0 : spacing;
  const gaps = spacing * Math.max(0, count - 1) + rim * 2;
  for (const cell of cells) {
    const { width } = cell.node.css;
    cell.minimum = measure(cell.node, NARROW, null, true, typeof width === "object" ? undefined : {}).width;
    cell.maximum = Math.max(cell.minimum, typeof width === "object" && width.percent ? (Number.isFinite(available) ? resolve(width, available) : cell.minimum) : measure(cell.node, Infinity, null, true).width);
  }
  const fixed = table.css.tableLayout === "fixed" && Number.isFinite(available);
  const first = cells.filter(({ row }) => !fixed || row === 0);
  const [minimum, maximum] = [spread(first, count, "minimum", spacing), spread(first, count, "maximum", spacing)];
  const widths = fixed ? Array.from({ length: count }, () => (available - gaps) / count) : share(available - gaps, minimum, maximum);

  const heights = rows.map(({ node }) => (typeof node.css.height === "object" ? node.css.height.px : 0));
  const natural = new Map<Cell, number>();
  for (const cell of cells.toSorted((a, b) => a.rows - b.rows)) {
    const width = sum(widths, cell.column, cell.column + cell.columns) + spacing * (cell.columns - 1);
    measure(cell.node, width, null, true, { width });
    const { height } = cell.node.box;
    natural.set(cell, height);
    const missing = height - sum(heights, cell.row, cell.row + cell.rows) - spacing * (cell.rows - 1);
    if (missing > 0) heights[cell.row + cell.rows - 1]! += missing;
  }

  const width = sum(widths) + gaps;
  let top = edges.top;
  for (const caption of shown(table).filter(({ css }) => css.display === "table-caption")) {
    measure(caption, width, null, false);
    caption.box.x = edges.left;
    caption.box.y = top;
    top += caption.box.height;
  }
  const lefts = widths.map((_, index) => rim + sum(widths, 0, index) + spacing * index);
  const tops = heights.map((_, index) => top + rim + sum(heights, 0, index) + spacing * index);
  for (const group of new Set(rows.map((row) => row.group))) {
    if (!group) continue;
    const members = rows.flatMap((row, index) => (row.group === group ? [index] : []));
    const start = tops[members[0]!]!;
    group.box = { x: edges.left, y: start, width, height: tops[members.at(-1)!]! + heights[members.at(-1)!]! - start };
  }
  rows.forEach(({ node, group }, index) => {
    node.box = { x: group ? 0 : edges.left, y: tops[index]! - (group?.box.y ?? 0), width, height: heights[index]! };
  });
  for (const cell of cells) {
    const height = sum(heights, cell.row, cell.row + cell.rows) + spacing * (cell.rows - 1);
    const slack = height - natural.get(cell)!;
    const align = cell.node.css.verticalAlign;
    lower(cell.node, align === "top" || align === "baseline" ? 0 : align === "bottom" ? slack : slack / 2);
    Object.assign(cell.node.box, { x: lefts[cell.column]!, y: 0, height });
  }
  const height = top - edges.top + sum(heights) + spacing * Math.max(0, rows.length - 1) + rim * 2;
  return { width, height, baseline: null, marginTop: 0, marginBottom: 0 };
};
