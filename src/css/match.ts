import { compile } from "css-select";
import type { Element } from "domhandler";
import { parseInline } from "./sheet.ts";
import type { Declaration, Pseudo, Rule } from "./types.ts";

const UNDEFINED = "--undefined--";
const testers = new Map<string, (element: Element) => boolean>();
const never = (): boolean => false;
const SCOPE_MARK = "data-query-scope";

export const withScope = <T>(root: Element, selector: string, search: (selector: string) => T): T => {
  if (!selector.includes(":scope")) return search(selector);
  root.attribs[SCOPE_MARK] = "";
  try {
    return search(selector.replaceAll(":scope", `[${SCOPE_MARK}]`));
  } finally {
    delete root.attribs[SCOPE_MARK];
  }
};

export const matches = (element: Element, selector: string): boolean => {
  let test = testers.get(selector);
  if (!test) {
    try {
      test = compile(selector, { cacheResults: false }) as (element: Element) => boolean;
    } catch {
      test = never;
    }
    testers.set(selector, test);
  }
  return test(element);
};

let structure = 0;

const matched = new WeakMap<Element, Map<string, { structure: number; rules: Rule[]; count: number; declarations: Declaration[] }>>();
export const structureChanged = (): void => void structure++;

const matchedFor = (element: Element, rules: Rule[], pseudo: Pseudo | null): Declaration[] => {
  let known = matched.get(element);
  if (!known) matched.set(element, (known = new Map()));
  const key = pseudo ?? "";
  const found = known.get(key);
  if (found && found.structure === structure && found.rules === rules && found.count === rules.length) return found.declarations;
  const declarations = rules
    .filter((rule) => rule.pseudo === pseudo && matches(element, rule.selector))
    .sort((a, b) => a.specificity - b.specificity || a.order - b.order)
    .flatMap((rule) => rule.declarations);
  known.set(key, { structure, rules, count: rules.length, declarations });
  return declarations;
};

export const resolveVariables = (value: string, variables: Map<string, string>): string => {
  let text = value;
  for (let depth = 0; text.includes("var(") && depth < 16; depth++) {
    text = text.replace(/var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)/g, (_, name: string, fallback?: string) => {
      const found = variables.get(name) ?? fallback?.trim();
      return found ?? UNDEFINED;
    });
  }
  return text;
};

export const declarationsFor = (element: Element, rules: Rule[], variables: Map<string, string>, source: string, pseudo: Pseudo | null = null, forced: Declaration[] = []): Declaration[] => {
  const matching = matchedFor(element, rules, pseudo);
  const inline = pseudo ? [] : parseInline(element.attribs.style ?? "", source);
  const isStrong = ({ important }: Declaration) => important === true;
  const declarations = [...matching.filter((item) => !isStrong(item)), ...inline.filter((item) => !isStrong(item)), ...forced.map((item) => ({ ...item })), ...matching.filter(isStrong), ...inline.filter(isStrong)];
  for (const { property, value } of declarations) if (property.startsWith("--")) variables.set(property, value);
  return declarations
    .filter(({ property }) => !property.startsWith("--"))
    .map((declaration) => ({ ...declaration, value: resolveVariables(declaration.value, variables) }))
    .filter(({ value }) => !value.includes(UNDEFINED));
};
