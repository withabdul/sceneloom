import { Path2D } from "@napi-rs/canvas";
import type { Element } from "domhandler";
import { numbersIn } from "../geometry/path.ts";

export const shapePath = (element: Element): Path2D | null => {
  const { attribs, name } = element;
  const read = (key: string) => numbersIn(attribs[key])[0] ?? 0;
  const path = new Path2D();
  if (name === "path") return new Path2D(attribs.d ?? "");
  if (name === "rect" || name === "image" || name === "foreignobject") path.roundRect(read("x"), read("y"), read("width"), read("height"), read("rx") || read("ry"));
  else if (name === "circle") path.ellipse(read("cx"), read("cy"), read("r"), read("r"), 0, 0, Math.PI * 2);
  else if (name === "ellipse") path.ellipse(read("cx"), read("cy"), read("rx"), read("ry"), 0, 0, Math.PI * 2);
  else if (name === "line") {
    path.moveTo(read("x1"), read("y1"));
    path.lineTo(read("x2"), read("y2"));
  } else if (name === "polyline" || name === "polygon") {
    const points = numbersIn(attribs.points);
    for (let index = 0; index + 1 < points.length; index += 2) path.lineTo(points[index]!, points[index + 1]!);
    if (name === "polygon") path.closePath();
  } else return null;
  return path;
};
