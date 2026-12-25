import type { StageNode } from "./node.ts";

const PLACEHOLDER = "#757575";
const LABELS: Record<string, string> = { submit: "Submit", reset: "Reset" };
const WITHOUT_TEXT = /^(checkbox|radio|range|color|hidden|image|file)$/;

export interface FormText {
  text: string;
  color: string | null;
}

export const formTextOf = (node: StageNode): FormText | null => {
  const { attribs } = node.element;
  if (node.tag === "input") {
    const type = (attribs.type ?? "text").toLowerCase();
    if (WITHOUT_TEXT.test(type)) return null;
    const value = attribs.value ?? LABELS[type] ?? "";
    if (value) return { text: type === "password" ? "•".repeat(value.length) : value, color: null };
    return attribs.placeholder ? { text: attribs.placeholder, color: PLACEHOLDER } : null;
  }
  if (node.tag === "textarea") return attribs.placeholder && !node.contents.some((child) => typeof child === "string" && child) ? { text: attribs.placeholder, color: PLACEHOLDER } : null;
  if (node.tag !== "select") return null;
  const options = node.elements.flatMap((child) => (child.tag === "optgroup" ? child.elements : [child])).filter(({ tag }) => tag === "option");
  const chosen = options.find(({ element }) => element.attribs.selected !== undefined) ?? options[0];
  return chosen ? { text: chosen.contents.filter((child) => typeof child === "string").join("").trim(), color: null } : null;
};
