import type { Element } from "domhandler";
import { parseInline } from "../css/sheet.ts";
import type { Declaration } from "../css/types.ts";

const MONOSPACE = "font-family:monospace;font-size:0.8125em";
const FIELD = "display:inline-block;box-sizing:border-box;border:2px solid #767676;background-color:#ffffff;color:#000000;font-family:Arial;font-size:13.3333px;font-weight:400;letter-spacing:normal;text-align:start;line-height:normal";

const STYLES: Record<string, string> = {
  mark: "background-color:#ffff00;color:#000000",
  small: "font-size:0.8333em",
  sub: "font-size:0.8333em",
  sup: "font-size:0.8333em",
  code: MONOSPACE,
  kbd: MONOSPACE,
  samp: MONOSPACE,
  tt: MONOSPACE,
  pre: `display:block;white-space:pre;margin:1em 0;${MONOSPACE}`,
  hr: "display:block;box-sizing:border-box;border:1px solid #808080;margin:0.5em 0;overflow:hidden;height:2px",
  ul: "padding-left:40px;list-style-type:disc",
  ol: "padding-left:40px;list-style-type:decimal",
  menu: "display:block;margin:1em 0;padding-left:40px;list-style-type:disc",
  li: "display:list-item",
  blockquote: "margin-left:40px;margin-right:40px",
  figure: "margin:1em 40px",
  dl: "display:block;margin:1em 0",
  dt: "display:block",
  dd: "display:block;margin-left:40px",
  address: "display:block;font-style:italic",
  center: "display:block;text-align:center",
  details: "display:block",
  summary: "display:block",
  fieldset: "display:block;border:2px solid #c0c0c0;margin:0 2px;padding:0.35em 0.75em 0.625em",
  legend: "display:block;padding:0 2px",
  form: "display:block",
  hgroup: "display:block",
  search: "display:block",
  dialog: "display:none",
  cite: "font-style:italic",
  dfn: "font-style:italic",
  var: "font-style:italic",
  ins: "text-decoration:underline",
  strike: "text-decoration:line-through",
  big: "font-size:1.2em",
  table: "display:table;border-spacing:2px;text-indent:0",
  caption: "display:table-caption;text-align:center",
  thead: "display:table-header-group",
  tbody: "display:table-row-group",
  tfoot: "display:table-footer-group",
  tr: "display:table-row",
  td: "display:table-cell;padding:1px",
  th: "display:table-cell;padding:1px;font-weight:700;text-align:center",
  button: `${FIELD};background-color:#efefef;border-radius:3px;padding:1px 6px;text-align:center`,
  textarea: `${FIELD};border-width:1px;padding:2px;white-space:pre-wrap;font-family:monospace;width:182px;height:36px`,
  select: `${FIELD};border-width:1px;border-radius:3px;padding:0 20px 0 4px;white-space:nowrap`,
  option: "display:none",
  input: `${FIELD};padding:1px 2px;width:153px;white-space:pre;overflow:hidden`,
  progress: "display:inline-block;width:10em;height:1em;vertical-align:-0.2em;border-radius:0.5em;background-color:#efefef;overflow:hidden",
  meter: "display:inline-block;width:5em;height:1em;vertical-align:-0.2em;border-radius:0.5em;background-color:#efefef;overflow:hidden",
};

const INPUTS: Record<string, string> = {
  hidden: "display:none",
  button: STYLES.button!,
  submit: STYLES.button!,
  reset: STYLES.button!,
  checkbox: "width:13px;height:13px;margin:3px 3px 3px 4px;padding:0;border-width:1px;border-radius:2px",
  radio: "width:13px;height:13px;margin:3px 3px 0 5px;padding:0;border-width:1px;border-radius:50%",
  range: "width:129px;height:16px;border:none;padding:0;margin:2px;background-color:transparent",
  color: "width:50px;height:27px;padding:1px 2px;border-width:1px",
};
const CHECKED: Record<string, string> = {
  checkbox: "background-color:#0075ff;border-color:#0075ff",
  radio: "border-color:#0075ff;background-image:radial-gradient(circle,#0075ff 3.5px,#ffffff 4px)",
};
const LINK = "color:#0000ee;text-decoration:underline";
const NESTED_BULLETS = ["disc", "circle", "square"];

const parsed = new Map<string, Declaration[]>();

const declared = (text: string): Declaration[] => {
  let known = parsed.get(text);
  if (!known) parsed.set(text, (known = parseInline(text, "browser")));
  return known;
};

const bulletOf = (element: Element): string => {
  let depth = 0;
  for (let above = element.parent as Element | null; above; above = above.parent as Element | null) if (above.name === "ul" || above.name === "ol") depth++;
  return NESTED_BULLETS[Math.min(2, depth)]!;
};

const tableStyle = ({ name, attribs, parent }: Element): string => {
  const parts: string[] = [];
  const length = (value: string) => (/^[\d.]+$/.test(value) ? `${value}px` : value);
  if (attribs.bgcolor) parts.push(`background-color:${attribs.bgcolor}`);
  if (attribs.align) parts.push(`text-align:${attribs.align}`);
  if (attribs.width) parts.push(`width:${length(attribs.width)}`);
  if (attribs.height) parts.push(`height:${length(attribs.height)}`);
  if (name === "table") {
    if (attribs.border && attribs.border !== "0") parts.push(`border:${length(attribs.border)} solid #808080`);
    if (attribs.cellspacing) parts.push(`border-spacing:${length(attribs.cellspacing)}`);
  } else if (name === "td" || name === "th") {
    let table = parent as Element | null;
    while (table && table.name !== "table") table = table.parent as Element | null;
    if (table?.attribs.border && table.attribs.border !== "0") parts.push("border:1px solid #808080");
    if (table?.attribs.cellpadding) parts.push(`padding:${length(table.attribs.cellpadding)}`);
  }
  return parts.join(";");
};

const barStyle = ({ name, attribs }: Element): string => {
  const [least, most] = [Number(attribs.min ?? 0), Number(attribs.max ?? (name === "input" ? 100 : 1))];
  const value = attribs.value === undefined ? (name === "input" ? (least + most) / 2 : least) : Number(attribs.value);
  const share = Math.max(0, Math.min(100, ((value - least) / (most - least || 1)) * 100));
  if (name !== "input") return `background-image:linear-gradient(90deg,${name === "meter" ? "#107c10" : "#0075ff"} ${share}%,transparent ${share}%)`;
  const track = `linear-gradient(90deg,#0075ff ${share}%,#efefef ${share}%)`;
  return `background-image:radial-gradient(circle at calc(8px + (100% - 16px) * ${share / 100}) 50%,#0075ff 7.5px,transparent 8px),${track};background-size:100% 100%,100% 6px;background-position:0 0,0 50%;background-repeat:no-repeat`;
};

const TABLE_PARTS = /^(table|thead|tbody|tfoot|tr|td|th)$/;

export const browserDefaults = (element: Element): Declaration[] => {
  const { name, attribs } = element;
  const own = STYLES[name];
  if (name === "a") return attribs.href === undefined ? [] : declared(LINK);
  if (!own) return [];
  if (name === "ul") return [...declared(own), ...declared(`list-style-type:${bulletOf(element)}`)];
  if (name === "progress" || name === "meter") return [...declared(own), ...declared(barStyle(element))];
  if (name === "input") {
    const type = (attribs.type ?? "text").toLowerCase();
    if (type === "range") return [...declared(own), ...declared(INPUTS.range!), ...declared(barStyle(element))];
    return [...declared(own), ...declared(INPUTS[type] ?? ""), ...declared(attribs.checked === undefined ? "" : (CHECKED[type] ?? ""))];
  }
  return TABLE_PARTS.test(name) ? [...declared(own), ...declared(tableStyle(element))] : declared(own);
};
