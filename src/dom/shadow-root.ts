import type { StageNode } from "./node.ts";

export const createShadowRoot = (host: StageNode, nodeOf: (value: unknown) => StageNode | null, create: (tag: string) => StageNode) => {
  const firstOwn = host.elements[0] ?? null;
  const placed = new Set<StageNode>();
  const add = (child: unknown) => {
    const node = nodeOf(child);
    if (node?.tag === "slot") return child;
    host.insertBefore(child, firstOwn?.parent === host ? firstOwn : null);
    if (node) placed.add(node);
    return child;
  };
  const clear = () => {
    for (const node of placed) node.remove();
    placed.clear();
  };
  const all = (selector: string) => host.querySelectorAll(selector).filter((found) => {
    for (let node = nodeOf(found); node; node = node.parent) if (placed.has(node)) return true;
    return false;
  });
  const root = {
    nodeType: 11,
    mode: "open",
    host: host as unknown,
    get childNodes() { return [...placed]; },
    get children() { return [...placed]; },
    appendChild: add,
    append: (...children: unknown[]) => children.forEach(add),
    removeChild: (child: unknown) => {
      const node = nodeOf(child);
      node?.remove();
      if (node) placed.delete(node);
      return child;
    },
    replaceChildren: (...children: unknown[]) => {
      clear();
      children.forEach(add);
    },
    set innerHTML(text: string) {
      clear();
      const holder = create("div");
      holder.innerHTML = text;
      for (const child of [...holder.elements]) add(child);
    },
    querySelectorAll: all,
    querySelector: (selector: string) => all(selector)[0] ?? null,
    getElementById: (id: string) => all(`[id="${id}"]`)[0] ?? null,
    addEventListener() {},
    removeEventListener() {},
  };
  return root;
};
