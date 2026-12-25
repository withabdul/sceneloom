export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const union = (a: Bounds, b: Bounds): Bounds => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
});

export const cornerPoints = ({ left, top, right, bottom }: Bounds): [number, number][] => [[left, top], [right, top], [right, bottom], [left, bottom]];

export const boundsOfPoints = (points: (readonly [number, number])[]): Bounds => ({
  left: Math.min(...points.map(([x]) => x)),
  top: Math.min(...points.map(([, y]) => y)),
  right: Math.max(...points.map(([x]) => x)),
  bottom: Math.max(...points.map(([, y]) => y)),
});

export const clientRect = (points: (readonly [number, number])[]) => {
  const { left, top, right, bottom } = boundsOfPoints(points);
  return { x: left, y: top, left, top, width: right - left, height: bottom - top, right, bottom };
};
