import { SceneError } from "../errors.ts";
import { parseAngle, parseCalls, parseColor, parseLength, splitTop, viewport } from "../values.ts";

const filterNames = new Map<string, string>();

export const filterReference = (value: string, color: string): string => {
  if (!filterNames.has(value)) filterNames.set(value, `sceneloom-filter-${filterNames.size}`);
  filterColors.set(value, color);
  return `url(#${filterNames.get(value)})`;
};
const filterColors = new Map<string, string>();

export const filterDefinitions = (markup: string): string => {
  let definitions = "";
  for (const [value, name] of filterNames) {
    if (!markup.includes(`url(#${name})`)) continue;
    let steps = "";
    let input = "SourceGraphic";
    const fail = () => {
      throw new SceneError("svg", `unsupported filter "${value}"`);
    };
    const length = (word: string) => parseLength(/^-?[\d.]+$/.test(word) ? `${word}px` : word, { fontSize: 16, viewport }, fail).px;
    parseCalls(value, fail).forEach(({ name: kind, args }, index) => {
      const result = `step${index}`;
      const amount = args.endsWith("%") ? parseFloat(args) / 100 : parseFloat(args || "1");
      const matrix = (values: number[]) => `<feColorMatrix in="${input}" type="matrix" values="${values.join(" ")}" result="${result}"/>`;
      const linear = (slope: number, intercept: number) => matrix([slope, 0, 0, 0, intercept, 0, slope, 0, 0, intercept, 0, 0, slope, 0, intercept, 0, 0, 0, 1, 0]);
      if (kind === "blur") steps += `<feGaussianBlur in="${input}" stdDeviation="${length(args || "0px")}" result="${result}"/>`;
      else if (kind === "drop-shadow") {
        const words = splitTop(args, " ");
        const shade = words.find((word) => !/^-?[\d.]/.test(word) && !/^calc/.test(word)) ?? filterColors.get(value)!;
        const [x = 0, y = 0, radius = 0] = words.filter((word) => word !== shade).map(length);
        const [red, green, blue, alpha] = parseColor(shade) ?? [0, 0, 0, 1];
        steps += `<feGaussianBlur in="${input}" stdDeviation="${radius}" result="${result}a"/><feOffset in="${result}a" dx="${x}" dy="${y}" result="${result}b"/><feColorMatrix in="${result}b" type="matrix" values="0 0 0 0 ${red / 255} 0 0 0 0 ${green / 255} 0 0 0 0 ${blue / 255} 0 0 0 ${alpha} 0" result="${result}c"/><feMerge result="${result}"><feMergeNode in="${result}c"/><feMergeNode in="${input}"/></feMerge>`;
      } else if (kind === "brightness") steps += linear(amount, 0);
      else if (kind === "contrast") steps += linear(amount, 0.5 - amount / 2);
      else if (kind === "invert") steps += linear(1 - 2 * amount, amount);
      else if (kind === "opacity") steps += matrix([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, amount, 0]);
      else if (kind === "saturate" || kind === "grayscale") steps += `<feColorMatrix in="${input}" type="saturate" values="${kind === "saturate" ? amount : 1 - amount}" result="${result}"/>`;
      else if (kind === "hue-rotate") steps += `<feColorMatrix in="${input}" type="hueRotate" values="${parseAngle(args || "0deg", fail)}" result="${result}"/>`;
      else return;
      input = result;
    });
    definitions += `<filter id="${name}" x="-100%" y="-100%" width="300%" height="300%" color-interpolation-filters="sRGB">${steps}</filter>`;
  }
  return definitions && `<defs>${definitions}</defs>`;
};
