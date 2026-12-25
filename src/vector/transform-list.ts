import { around, IDENTITY, type Matrix, multiply, rotation, skew } from "../geometry/matrix.ts";
import { numbersIn } from "../geometry/path.ts";
import { type Fail, parseAngle, parseCalls, splitTop } from "../values.ts";

export const parseTransformList = (text: string, fail: Fail, boxOf: () => { width: number; height: number }): Matrix => {
  if (!text || text === "none") return IDENTITY;
  return parseCalls(text.trim().replace(/\)\s*,?\s*/g, ") ").trim(), fail).reduce<Matrix>((matrix, { name, args }) => {
    const css = splitTop(args, ",");
    const angle = (index: number) => (/[a-z]/i.test(css[index] ?? "") ? parseAngle(css[index]!, fail) : (numbersIn(args)[index] ?? 0));
    const size = (index: number, side: "width" | "height") => ((css[index] ?? "").endsWith("%") ? (parseFloat(css[index]!) / 100) * boxOf()[side] : (numbersIn(args)[index] ?? 0));
    const [a = 0, b, c] = numbersIn(args);
    switch (name) {
      case "translate":
      case "translate3d": return multiply(matrix, [1, 0, 0, 1, size(0, "width"), size(1, "height")]);
      case "translatex": return multiply(matrix, [1, 0, 0, 1, size(0, "width"), 0]);
      case "translatey": return multiply(matrix, [1, 0, 0, 1, 0, size(0, "height")]);
      case "translatez": return matrix;
      case "scale": return multiply(matrix, [a, 0, 0, b ?? a, 0, 0]);
      case "scalex": return multiply(matrix, [a, 0, 0, 1, 0, 0]);
      case "scaley": return multiply(matrix, [1, 0, 0, a, 0, 0]);
      case "rotate":
      case "rotatez": return multiply(matrix, around(rotation(angle(0)), b ?? 0, c ?? 0));
      case "skewx": return multiply(matrix, skew(angle(0), 0));
      case "skewy": return multiply(matrix, skew(0, angle(0)));
      case "matrix": return multiply(matrix, numbersIn(args) as Matrix);
      default: return fail();
    }
  }, IDENTITY);
};
