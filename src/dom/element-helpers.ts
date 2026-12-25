import type { Element } from "domhandler";

export const classListOf = (read: () => string, write: (value: string) => void) => {
  const names = () => new Set(read().split(/\s+/).filter(Boolean));
  const update = (change: (set: Set<string>) => void) => {
    const set = names();
    change(set);
    write([...set].join(" "));
  };
  return {
    contains: (name: string) => names().has(name),
    add: (...added: string[]) => update((set) => added.forEach((name) => set.add(name))),
    remove: (...removed: string[]) => update((set) => removed.forEach((name) => set.delete(name))),
    toggle: (name: string, force = !names().has(name)) => update((set) => (force ? set.add(name) : set.delete(name))),
  };
};

export const datasetOf = (element: Element, kebab: (name: string) => string, write: (name: string, value: unknown) => void): Record<string, string | undefined> =>
  new Proxy({}, {
    get: (_, name) => element.attribs[`data-${kebab(String(name))}`],
    set: (_, name, value) => {
      write(`data-${kebab(String(name))}`, value);
      return true;
    },
  });

export const eachInlineDeclaration = (text: string, write: (property: string, value: string) => void): void => {
  for (const part of text.split(";")) {
    const [property, ...rest] = part.split(":");
    if (rest.length) write(property!.trim(), rest.join(":").trim());
  }
};
