interface Container {
  id?: string;
  contains(other: unknown): boolean;
}

type Method = (...args: unknown[]) => unknown;
type Library = Record<string | symbol, unknown> & { utils: Record<string | symbol, unknown> };

const TWEENS = ["to", "from", "fromTo", "set"];

const bound = (target: object, name: string | symbol): unknown => {
  const value = Reflect.get(target, name, target);
  return typeof value === "function" ? value.bind(target) : value;
};

export const scopeTo = (root: Container, document: object, gsap: object | undefined) => {
  const page = document as { querySelectorAll(selector: string): ArrayLike<unknown>; getElementById(id: string): unknown };
  const findAll = (selector: string) => Object.assign(Array.from(page.querySelectorAll(selector)).filter((node) => root.contains(node)), { item(this: unknown[], index: number) { return this[index] ?? null; } });
  const findById = (id: string) => {
    const found = page.getElementById(id);
    return found && root.contains(found) ? found : (findAll(`[id="${String(id).replace(/["\\]/g, "\\$&")}"]`)[0] ?? null);
  };
  const queries: Record<string | symbol, unknown> = { querySelectorAll: findAll, querySelector: (selector: string) => findAll(selector)[0] ?? null, getElementById: findById };
  const scopedDocument = new Proxy(document, { get: (target, name) => queries[name] ?? bound(target, name) });

  const resolved = (target: unknown): unknown => {
    if (typeof target !== "string" && !Array.isArray(target)) return target;
    const found = Array.isArray(target) ? target.flatMap((item) => (typeof item === "string" ? findAll(item) : [item])) : [...findAll(target)];
    return found.length ? found : Object.assign([], { toString: () => String(target) });
  };
  const aimed = (owner: object, name: string): Method => (target, ...rest) => (Reflect.get(owner, name, owner) as Method).call(owner, resolved(target), ...rest);
  const scopeTimeline = (timeline: Record<string, unknown>): unknown => {
    for (const name of TWEENS) {
      const original = timeline[name] as Method;
      timeline[name] = (target: unknown, ...rest: unknown[]) => original.call(timeline, resolved(target), ...rest);
    }
    return timeline;
  };
  if (!gsap) return { document: scopedDocument, gsap };
  const library = gsap as Library;
  const utils = new Proxy(library.utils, { get: (target, name) => (name === "toArray" ? aimed(target, "toArray") : bound(target, name)) });
  const scopedGsap = new Proxy(library, {
    get: (target, name) => {
      if (name === "timeline") return (...args: unknown[]) => scopeTimeline((target.timeline as Method)(...args) as Record<string, unknown>);
      if (name === "utils") return utils;
      return typeof name === "string" && TWEENS.includes(name) ? aimed(target, name) : bound(target, name);
    },
  });
  return { document: scopedDocument, gsap: scopedGsap };
};
