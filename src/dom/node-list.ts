class NodeArray<T> extends Array<T> {
  static override get [Symbol.species](): ArrayConstructor { return Array; }
  item(index: number): T | null { return this[index] ?? null; }
}

export const nodeList = <T>(items: Iterable<T>): T[] => {
  const list = new NodeArray<T>();
  for (const item of items) list.push(item);
  return list;
};
