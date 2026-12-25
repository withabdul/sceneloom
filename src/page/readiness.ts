type Waitable = object;

const settled = new WeakSet<Waitable>();

const onLoad = (map: { loaded(): boolean; on(type: string, done: () => void): void }): Promise<void> => new Promise((resolve) => (map.loaded() ? resolve() : map.on("load", resolve)));

const WAITS: Record<string, (instance: any) => PromiseLike<unknown>> = {
  __hfLeaflet: (map) => new Promise<void>((resolve) => map.whenReady(resolve)),
  __hfMaplibre: onLoad,
  __hfMapbox: onLoad,
  __hfGoogleMaps: (map) => new Promise<void>((resolve) => {
    const handle = map.addListener("tilesloaded", () => {
      handle.remove();
      resolve();
    });
  }),
};

export const libraryWaits = (globals: Record<string, unknown>): PromiseLike<unknown>[] =>
  Object.entries(WAITS).flatMap(([name, wait]) => {
    const instances = globals[name];
    if (!Array.isArray(instances)) return [];
    return instances.filter((instance) => !settled.has(instance)).map((instance) => {
      settled.add(instance);
      return wait(instance);
    });
  });
