import { isOutOfFlow } from "../css/properties.ts";
import type { StageNode } from "../dom/node.ts";
import type { TextRun } from "../dom/types.ts";

interface Atom {
  top: number;
  bottom: number;
  move: (x: number, y: number) => void;
}

interface Piece {
  top: number;
  bottom: number;
  atoms: Atom[];
}

const isApart = (node: StageNode): boolean => node.css.display === "none" || isOutOfFlow(node.css);
const isWhole = (node: StageNode): boolean => node.css.display !== "block" && node.css.display !== "inline" || (!node.runs.length && !node.nodes.length) || node.css.unbroken;

const atomsOf = (node: StageNode, offset: number, lineOf: (node: StageNode, run: TextRun) => [number, number]): Atom[] => [
  ...node.runs.map((run) => {
    const [top, bottom] = lineOf(node, run);
    return { top: offset + top, bottom: offset + bottom, move: (x: number, y: number) => { run.x += x; run.baseline += y; } };
  }),
  ...node.nodes.filter((child) => !isApart(child)).flatMap((child): Atom[] => {
    const top = offset + child.box.y;
    const inner = isWhole(child) ? [] : atomsOf(child, top, lineOf);
    const shift = (x: number, y: number) => { child.box.x += x; child.box.y += y; };
    return inner.length > 1 ? inner : [{ top, bottom: top + child.box.height, move: shift }];
  }),
];

const piecesOf = (atoms: Atom[]): Piece[] => {
  const pieces: Piece[] = [];
  for (const atom of atoms.toSorted((a, b) => a.top - b.top)) {
    const last = pieces.at(-1);
    if (last && atom.top < last.bottom - 0.5) {
      last.bottom = Math.max(last.bottom, atom.bottom);
      last.atoms.push(atom);
    } else pieces.push({ top: atom.top, bottom: atom.bottom, atoms: [atom] });
  }
  return pieces;
};

const fill = (pieces: Piece[], height: number): Piece[][] => {
  const columns: Piece[][] = [];
  for (const piece of pieces) {
    const column = columns.at(-1);
    if (column && piece.bottom - column[0]!.top <= height + 0.01) column.push(piece);
    else columns.push([piece]);
  }
  return columns;
};

const heightOf = (columns: Piece[][]): number => Math.max(0, ...columns.map((column) => column.at(-1)!.bottom - column[0]!.top));

export const columnsFor = (node: StageNode, available: number, gap: number): { count: number; width: number } | null => {
  const { columnCount, columnWidth } = node.css;
  if ((!columnCount && !columnWidth) || !Number.isFinite(available)) return null;
  const fitting = columnWidth ? Math.max(1, Math.floor((available + gap) / (columnWidth + gap))) : Infinity;
  const count = Math.min(columnCount ?? Infinity, fitting);
  return { count, width: Math.max(0, (available - gap * (count - 1)) / count) };
};

export const flowIntoColumns = (node: StageNode, top: number, height: number | null, count: number, step: number, lineOf: (node: StageNode, run: TextRun) => [number, number]): number => {
  const pieces = piecesOf(atomsOf(node, 0, lineOf));
  if (!pieces.length) return 0;
  const candidates = pieces.flatMap((from, index) => pieces.slice(index).map((to) => to.bottom - from.top)).toSorted((a, b) => a - b);
  let [low, high] = [0, candidates.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (fill(pieces, candidates[middle]!).length <= count) high = middle;
    else low = middle + 1;
  }
  const columns = fill(pieces, height === null ? candidates[low]! : Math.min(height, candidates[low]!));
  columns.forEach((column, index) => {
    const lift = index ? top - column[0]!.top : 0;
    for (const { atoms } of column) for (const { move } of atoms) move(index * step, lift);
  });
  return heightOf(columns);
};
